#if defined(_WIN32)

#include "WinSelfUpdater.h"
#include "main.h"

#include <winhttp.h>
#include <shellapi.h>
#include <bcrypt.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cwchar>
#include <iterator>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#ifdef _MSC_VER
#pragma comment(lib, "winhttp.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "bcrypt.lib")
#endif

#define INU_VER_STR_IMPL(x) #x
#define INU_VER_STR(x) INU_VER_STR_IMPL(x)
#ifdef INU_NATIVE_VERSION_RAW
#define INU_NATIVE_VERSION INU_VER_STR(INU_NATIVE_VERSION_RAW)
#elif !defined(INU_NATIVE_VERSION)
#define INU_NATIVE_VERSION "1.3.6.0"
#endif

namespace inuyasha::win32 {
namespace {

constexpr const wchar_t* kReleaseManifestHosts[] = {
    L"s1.khuyendaxoa.com",
    L"play.khuyendaxoa.com",
    L"inuyasha-server.onrender.com",
};
constexpr const wchar_t* kReleaseManifestPathPrefix = L"/public/native_release.json";
constexpr const wchar_t* kPromptTitle = L"InuYasha - C\u1EADp nh\u1EADt phi\u00EAn b\u1EA3n m\u1EDBi";
constexpr uint64_t kMaxManifestBytes = 256ULL * 1024ULL;           // 256 KiB
constexpr uint64_t kMaxDownloadBytes = 640ULL * 1024ULL * 1024ULL; // 640 MiB safety cap
constexpr int kInitialDelayMs = 5000;

std::atomic<bool> g_started{false};
std::atomic<bool> g_stopRequested{false};
std::atomic<bool> g_promptOpen{false};
std::thread g_workerThread;

std::mutex g_activeHandlesMutex;

std::mutex g_pendingMutex;
std::wstring g_pendingPackagePath;
std::wstring g_pendingAppDir;
std::wstring g_pendingExeName;
std::wstring g_pendingTempDir;
bool g_pendingUseInnoSetup{false};
HINTERNET g_activeSession = nullptr;
HINTERNET g_activeConnect = nullptr;
HINTERNET g_activeRequest = nullptr;

struct SemVer {
    uint64_t major = 0;
    uint64_t minor = 0;
    uint64_t patch = 0;
    uint64_t build = 0;
    bool valid = false;
};

struct Win32ReleaseInfo {
    std::string version;
    std::string displayVersion;
    std::string setupUrl;
    std::string setupSha256;
    std::string portableUrl;
    std::string portableSha256;
    std::string notes;
};

std::wstring Utf8ToWide(const std::string& utf8) {
    if (utf8.empty()) return {};
    const int needed = MultiByteToWideChar(
        CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), nullptr, 0);
    if (needed <= 0) return {};
    std::wstring out(static_cast<size_t>(needed), L'\0');
    MultiByteToWideChar(
        CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), out.data(), needed);
    return out;
}

std::string ToLowerAscii(std::string s) {
    for (char& c : s) {
        if (c >= 'A' && c <= 'Z') {
            c = static_cast<char>(c - 'A' + 'a');
        }
    }
    return s;
}

bool IsValidSha256Hex(const std::string& s) {
    if (s.size() != 64) return false;
    for (unsigned char c : s) {
        if (!std::isxdigit(c)) return false;
    }
    return true;
}

bool StartsWithHttps(const std::string& url) {
    if (url.size() < 9) return false;
    const std::string prefix = ToLowerAscii(url.substr(0, 8));
    return prefix == "https://";
}

SemVer ParseSemVer(const std::string& raw) {
    SemVer v{};
    size_t i = 0;
    while (i < raw.size() && std::isspace(static_cast<unsigned char>(raw[i]))) ++i;
    if (i < raw.size() && (raw[i] == 'v' || raw[i] == 'V')) ++i;
    if (i >= raw.size() || !std::isdigit(static_cast<unsigned char>(raw[i]))) {
        return v;
    }

    uint64_t parts[4] = {0, 0, 0, 0};
    int partIdx = 0;
    while (i < raw.size() && partIdx < 4) {
        if (!std::isdigit(static_cast<unsigned char>(raw[i]))) break;
        uint64_t val = 0;
        while (i < raw.size() && std::isdigit(static_cast<unsigned char>(raw[i]))) {
            const uint64_t digit = static_cast<uint64_t>(raw[i] - '0');
            if (val < 1000000000000ULL) {
                val = val * 10ULL + digit;
            }
            ++i;
        }
        parts[partIdx++] = val;
        if (i < raw.size() && raw[i] == '.') {
            ++i;
        } else {
            break;
        }
    }

    v.major = parts[0];
    v.minor = parts[1];
    v.patch = parts[2];
    v.build = parts[3];
    v.valid = (partIdx >= 2);
    return v;
}

bool IsRemoteNewer(const SemVer& remote, const SemVer& local) {
    if (!remote.valid || !local.valid) return false;
    if (remote.major != local.major) return remote.major > local.major;
    if (remote.minor != local.minor) return remote.minor > local.minor;
    if (remote.patch != local.patch) return remote.patch > local.patch;
    return remote.build > local.build;
}

// Minimal, safe JSON helpers (no third-party dependencies).
void SkipJsonWhitespace(const std::string& json, size_t& pos) {
    while (pos < json.size()) {
        const char c = json[pos];
        if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
            ++pos;
        } else {
            break;
        }
    }
}

bool ParseJsonStringAt(const std::string& json, size_t& pos, std::string& out) {
    out.clear();
    if (pos >= json.size() || json[pos] != '"') return false;
    ++pos;
    while (pos < json.size()) {
        char c = json[pos++];
        if (c == '"') {
            return true;
        }
        if (c == '\\') {
            if (pos >= json.size()) return false;
            char esc = json[pos++];
            switch (esc) {
                case '"': out.push_back('"'); break;
                case '\\': out.push_back('\\'); break;
                case '/': out.push_back('/'); break;
                case 'b': out.push_back('\b'); break;
                case 'f': out.push_back('\f'); break;
                case 'n': out.push_back('\n'); break;
                case 'r': out.push_back('\r'); break;
                case 't': out.push_back('\t'); break;
                case 'u': {
                    if (pos + 4 > json.size()) return false;
                    uint32_t cp = 0;
                    for (int k = 0; k < 4; ++k) {
                        char hc = json[pos++];
                        cp <<= 4;
                        if (hc >= '0' && hc <= '9') cp |= static_cast<uint32_t>(hc - '0');
                        else if (hc >= 'a' && hc <= 'f') cp |= static_cast<uint32_t>(hc - 'a' + 10);
                        else if (hc >= 'A' && hc <= 'F') cp |= static_cast<uint32_t>(hc - 'A' + 10);
                        else return false;
                    }
                    // Encode BMP codepoint as UTF-8
                    if (cp < 0x80) {
                        out.push_back(static_cast<char>(cp));
                    } else if (cp < 0x800) {
                        out.push_back(static_cast<char>(0xC0 | (cp >> 6)));
                        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
                    } else {
                        out.push_back(static_cast<char>(0xE0 | (cp >> 12)));
                        out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
                        out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
                    }
                    break;
                }
                default:
                    out.push_back(esc);
                    break;
            }
        } else {
            out.push_back(c);
        }
    }
    return false;
}

bool SkipJsonValue(const std::string& json, size_t& pos);

bool SkipJsonContainer(const std::string& json, size_t& pos, char openCh, char closeCh) {
    if (pos >= json.size() || json[pos] != openCh) return false;
    int depth = 0;
    bool inStr = false;
    while (pos < json.size()) {
        char c = json[pos++];
        if (inStr) {
            if (c == '\\') {
                if (pos < json.size()) ++pos;
            } else if (c == '"') {
                inStr = false;
            }
            continue;
        }
        if (c == '"') {
            inStr = true;
        } else if (c == openCh) {
            ++depth;
        } else if (c == closeCh) {
            --depth;
            if (depth == 0) return true;
        }
    }
    return false;
}

bool SkipJsonValue(const std::string& json, size_t& pos) {
    SkipJsonWhitespace(json, pos);
    if (pos >= json.size()) return false;
    const char c = json[pos];
    if (c == '"') {
        std::string ignored;
        return ParseJsonStringAt(json, pos, ignored);
    }
    if (c == '{') return SkipJsonContainer(json, pos, '{', '}');
    if (c == '[') return SkipJsonContainer(json, pos, '[', ']');
    while (pos < json.size()) {
        const char ch = json[pos];
        if (ch == ',' || ch == '}' || ch == ']' || ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n') {
            return true;
        }
        ++pos;
    }
    return true;
}

// Extracts the JSON substring for a top-level object property (e.g. "win32": { ... }).
bool ExtractJsonObjectSlice(const std::string& json, const std::string& targetKey, std::string& outObj) {
    outObj.clear();
    size_t pos = 0;
    SkipJsonWhitespace(json, pos);
    if (pos >= json.size() || json[pos] != '{') return false;
    ++pos;

    while (pos < json.size()) {
        SkipJsonWhitespace(json, pos);
        if (pos >= json.size() || json[pos] == '}') return false;
        if (json[pos] == ',') {
            ++pos;
            continue;
        }
        std::string key;
        if (!ParseJsonStringAt(json, pos, key)) return false;
        SkipJsonWhitespace(json, pos);
        if (pos >= json.size() || json[pos] != ':') return false;
        ++pos;
        SkipJsonWhitespace(json, pos);

        if (key == targetKey && pos < json.size() && json[pos] == '{') {
            const size_t start = pos;
            if (!SkipJsonContainer(json, pos, '{', '}')) return false;
            outObj = json.substr(start, pos - start);
            return true;
        }
        if (!SkipJsonValue(json, pos)) return false;
    }
    return false;
}

bool ParseWin32ReleaseManifest(const std::string& json, Win32ReleaseInfo& out) {
    std::string winObj;
    if (!ExtractJsonObjectSlice(json, "win32", winObj)) {
        return false;
    }

    size_t pos = 0;
    SkipJsonWhitespace(winObj, pos);
    if (pos >= winObj.size() || winObj[pos] != '{') return false;
    ++pos;

    while (pos < winObj.size()) {
        SkipJsonWhitespace(winObj, pos);
        if (pos >= winObj.size() || winObj[pos] == '}') break;
        if (winObj[pos] == ',') {
            ++pos;
            continue;
        }
        std::string key;
        if (!ParseJsonStringAt(winObj, pos, key)) return false;
        SkipJsonWhitespace(winObj, pos);
        if (pos >= winObj.size() || winObj[pos] != ':') return false;
        ++pos;
        SkipJsonWhitespace(winObj, pos);

        if (pos < winObj.size() && winObj[pos] == '"') {
            std::string val;
            if (!ParseJsonStringAt(winObj, pos, val)) return false;
            if (key == "version") out.version = std::move(val);
            else if (key == "displayVersion") out.displayVersion = std::move(val);
            else if (key == "setupUrl") out.setupUrl = std::move(val);
            else if (key == "setupSha256") out.setupSha256 = ToLowerAscii(std::move(val));
            else if (key == "portableUrl") out.portableUrl = std::move(val);
            else if (key == "portableSha256") out.portableSha256 = ToLowerAscii(std::move(val));
            else if (key == "notes") out.notes = std::move(val);
        } else {
            if (!SkipJsonValue(winObj, pos)) return false;
        }
    }

    return !out.version.empty();
}

void RegisterActiveHandles(HINTERNET hSession, HINTERNET hConnect, HINTERNET hRequest) {
    std::lock_guard<std::mutex> lock(g_activeHandlesMutex);
    g_activeSession = hSession;
    g_activeConnect = hConnect;
    g_activeRequest = hRequest;
}

void CloseActiveHandlesLocked() {
    if (g_activeRequest) {
        WinHttpCloseHandle(g_activeRequest);
        g_activeRequest = nullptr;
    }
    if (g_activeConnect) {
        WinHttpCloseHandle(g_activeConnect);
        g_activeConnect = nullptr;
    }
    if (g_activeSession) {
        WinHttpCloseHandle(g_activeSession);
        g_activeSession = nullptr;
    }
}

void ClearAndCloseActiveHandles() {
    std::lock_guard<std::mutex> lock(g_activeHandlesMutex);
    CloseActiveHandlesLocked();
}

HINTERNET OpenWinHttpSession() {
    const wchar_t* ua = L"InuYashaNativeUpdater/1.0";
    HINTERNET hSession = WinHttpOpen(
        ua,
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_NO_PROXY_NAME,
        WINHTTP_NO_PROXY_BYPASS,
        0);
    if (!hSession) {
        hSession = WinHttpOpen(
            ua,
            WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
            WINHTTP_NO_PROXY_NAME,
            WINHTTP_NO_PROXY_BYPASS,
            0);
    }
    if (hSession) {
        WinHttpSetTimeouts(hSession, 10000, 10000, 15000, 30000);
#ifdef WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3
        DWORD protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2 | WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_3;
        if (!WinHttpSetOption(hSession, WINHTTP_OPTION_SECURE_PROTOCOLS, &protocols, sizeof(protocols))) {
            protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
            WinHttpSetOption(hSession, WINHTTP_OPTION_SECURE_PROTOCOLS, &protocols, sizeof(protocols));
        }
#else
        DWORD protocols = WINHTTP_FLAG_SECURE_PROTOCOL_TLS1_2;
        WinHttpSetOption(hSession, WINHTTP_OPTION_SECURE_PROTOCOLS, &protocols, sizeof(protocols));
#endif
    }
    return hSession;
}

struct ParsedHttpsUrl {
    std::wstring host;
    std::wstring pathAndQuery;
    INTERNET_PORT port = INTERNET_DEFAULT_HTTPS_PORT;
    bool valid = false;
};

ParsedHttpsUrl ParseHttpsUrl(const std::string& urlUtf8) {
    ParsedHttpsUrl res{};
    if (!StartsWithHttps(urlUtf8)) return res;

    std::wstring wide = Utf8ToWide(urlUtf8);
    if (wide.empty()) return res;

    URL_COMPONENTSW uc{};
    uc.dwStructSize = sizeof(uc);
    uc.dwHostNameLength = static_cast<DWORD>(-1);
    uc.dwUrlPathLength = static_cast<DWORD>(-1);
    uc.dwExtraInfoLength = static_cast<DWORD>(-1);

    if (!WinHttpCrackUrl(wide.c_str(), static_cast<DWORD>(wide.size()), 0, &uc)) {
        return res;
    }
    if (uc.nScheme != INTERNET_SCHEME_HTTPS || !uc.lpszHostName || uc.dwHostNameLength == 0) {
        return res;
    }

    res.host.assign(uc.lpszHostName, uc.dwHostNameLength);
    res.port = uc.nPort ? uc.nPort : INTERNET_DEFAULT_HTTPS_PORT;
    if (uc.lpszUrlPath && uc.dwUrlPathLength > 0) {
        res.pathAndQuery.assign(uc.lpszUrlPath, uc.dwUrlPathLength);
    } else {
        res.pathAndQuery = L"/";
    }
    if (uc.lpszExtraInfo && uc.dwExtraInfoLength > 0) {
        res.pathAndQuery.append(uc.lpszExtraInfo, uc.dwExtraInfoLength);
    }
    res.valid = true;
    return res;
}

bool HttpGetToString(const std::wstring& host, INTERNET_PORT port, const std::wstring& path, std::string& outBody) {
    outBody.clear();
    if (g_stopRequested.load()) return false;

    HINTERNET hSession = OpenWinHttpSession();
    if (!hSession) return false;
    RegisterActiveHandles(hSession, nullptr, nullptr);

    HINTERNET hConnect = WinHttpConnect(hSession, host.c_str(), port, 0);
    if (!hConnect) {
        ClearAndCloseActiveHandles();
        return false;
    }
    RegisterActiveHandles(hSession, hConnect, nullptr);

    HINTERNET hRequest = WinHttpOpenRequest(
        hConnect,
        L"GET",
        path.c_str(),
        nullptr,
        WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES,
        WINHTTP_FLAG_SECURE);
    if (!hRequest) {
        ClearAndCloseActiveHandles();
        return false;
    }
    RegisterActiveHandles(hSession, hConnect, hRequest);

    DWORD redirectPolicy = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP;
    WinHttpSetOption(hRequest, WINHTTP_OPTION_REDIRECT_POLICY, &redirectPolicy, sizeof(redirectPolicy));

    const wchar_t* headers = L"Cache-Control: no-cache\r\nPragma: no-cache\r\n";
    BOOL ok = WinHttpSendRequest(
        hRequest,
        headers,
        static_cast<DWORD>(-1L),
        WINHTTP_NO_REQUEST_DATA,
        0,
        0,
        0);
    if (!ok || g_stopRequested.load()) {
        ClearAndCloseActiveHandles();
        return false;
    }

    ok = WinHttpReceiveResponse(hRequest, nullptr);
    if (!ok || g_stopRequested.load()) {
        ClearAndCloseActiveHandles();
        return false;
    }

    DWORD statusCode = 0;
    DWORD statusSize = sizeof(statusCode);
    if (!WinHttpQueryHeaders(
            hRequest,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            WINHTTP_HEADER_NAME_BY_INDEX,
            &statusCode,
            &statusSize,
            WINHTTP_NO_HEADER_INDEX) ||
        statusCode != 200) {
        ClearAndCloseActiveHandles();
        return false;
    }

    std::array<char, 8192> buf{};
    for (;;) {
        if (g_stopRequested.load()) {
            ClearAndCloseActiveHandles();
            return false;
        }
        DWORD avail = 0;
        if (!WinHttpQueryDataAvailable(hRequest, &avail)) {
            ClearAndCloseActiveHandles();
            return false;
        }
        if (avail == 0) break;

        while (avail > 0) {
            if (g_stopRequested.load()) {
                ClearAndCloseActiveHandles();
                return false;
            }
            const DWORD toRead = static_cast<DWORD>(std::min<DWORD>(avail, static_cast<DWORD>(buf.size())));
            DWORD readNow = 0;
            if (!WinHttpReadData(hRequest, buf.data(), toRead, &readNow)) {
                ClearAndCloseActiveHandles();
                return false;
            }
            if (readNow == 0) break;
            if (outBody.size() + readNow > kMaxManifestBytes) {
                ClearAndCloseActiveHandles();
                return false;
            }
            outBody.append(buf.data(), readNow);
            avail -= readNow;
        }
    }

    ClearAndCloseActiveHandles();
    return !outBody.empty();
}

bool HttpDownloadToFile(const std::string& urlUtf8, const std::wstring& destPartPath) {
    if (g_stopRequested.load()) return false;
    ParsedHttpsUrl parsed = ParseHttpsUrl(urlUtf8);
    if (!parsed.valid) return false;

    HINTERNET hSession = OpenWinHttpSession();
    if (!hSession) return false;
    // Allow longer receive timeout for large binary downloads (up to 60s per chunk).
    WinHttpSetTimeouts(hSession, 15000, 15000, 30000, 60000);
    RegisterActiveHandles(hSession, nullptr, nullptr);

    HINTERNET hConnect = WinHttpConnect(hSession, parsed.host.c_str(), parsed.port, 0);
    if (!hConnect) {
        ClearAndCloseActiveHandles();
        return false;
    }
    RegisterActiveHandles(hSession, hConnect, nullptr);

    HINTERNET hRequest = WinHttpOpenRequest(
        hConnect,
        L"GET",
        parsed.pathAndQuery.c_str(),
        nullptr,
        WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES,
        WINHTTP_FLAG_SECURE);
    if (!hRequest) {
        ClearAndCloseActiveHandles();
        return false;
    }
    RegisterActiveHandles(hSession, hConnect, hRequest);

    DWORD redirectPolicy = WINHTTP_OPTION_REDIRECT_POLICY_DISALLOW_HTTPS_TO_HTTP;
    WinHttpSetOption(hRequest, WINHTTP_OPTION_REDIRECT_POLICY, &redirectPolicy, sizeof(redirectPolicy));

    BOOL ok = WinHttpSendRequest(
        hRequest,
        WINHTTP_NO_ADDITIONAL_HEADERS,
        0,
        WINHTTP_NO_REQUEST_DATA,
        0,
        0,
        0);
    if (!ok || g_stopRequested.load()) {
        ClearAndCloseActiveHandles();
        return false;
    }

    ok = WinHttpReceiveResponse(hRequest, nullptr);
    if (!ok || g_stopRequested.load()) {
        ClearAndCloseActiveHandles();
        return false;
    }

    DWORD statusCode = 0;
    DWORD statusSize = sizeof(statusCode);
    if (!WinHttpQueryHeaders(
            hRequest,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            WINHTTP_HEADER_NAME_BY_INDEX,
            &statusCode,
            &statusSize,
            WINHTTP_NO_HEADER_INDEX) ||
        statusCode != 200) {
        ClearAndCloseActiveHandles();
        return false;
    }

    HANDLE hFile = CreateFileW(
        destPartPath.c_str(),
        GENERIC_WRITE,
        0,
        nullptr,
        CREATE_ALWAYS,
        FILE_ATTRIBUTE_NORMAL,
        nullptr);
    if (hFile == INVALID_HANDLE_VALUE) {
        ClearAndCloseActiveHandles();
        return false;
    }

    std::vector<char> buf(64 * 1024);
    uint64_t totalWritten = 0;
    bool downloadOk = true;

    for (;;) {
        if (g_stopRequested.load()) {
            downloadOk = false;
            break;
        }
        DWORD avail = 0;
        if (!WinHttpQueryDataAvailable(hRequest, &avail)) {
            downloadOk = false;
            break;
        }
        if (avail == 0) break;

        while (avail > 0) {
            if (g_stopRequested.load()) {
                downloadOk = false;
                break;
            }
            const DWORD toRead = static_cast<DWORD>(std::min<DWORD>(avail, static_cast<DWORD>(buf.size())));
            DWORD readNow = 0;
            if (!WinHttpReadData(hRequest, buf.data(), toRead, &readNow)) {
                downloadOk = false;
                break;
            }
            if (readNow == 0) break;

            totalWritten += readNow;
            if (totalWritten > kMaxDownloadBytes) {
                downloadOk = false;
                break;
            }

            DWORD writtenNow = 0;
            if (!WriteFile(hFile, buf.data(), readNow, &writtenNow, nullptr) || writtenNow != readNow) {
                downloadOk = false;
                break;
            }
            avail -= readNow;
        }
        if (!downloadOk) break;
    }

    FlushFileBuffers(hFile);
    CloseHandle(hFile);
    ClearAndCloseActiveHandles();

    if (!downloadOk || totalWritten == 0) {
        DeleteFileW(destPartPath.c_str());
        return false;
    }
    return true;
}

bool ComputeFileSha256Hex(const std::wstring& filePath, std::string& outHex) {
    outHex.clear();
    HANDLE hFile = CreateFileW(
        filePath.c_str(),
        GENERIC_READ,
        FILE_SHARE_READ,
        nullptr,
        OPEN_EXISTING,
        FILE_FLAG_SEQUENTIAL_SCAN,
        nullptr);
    if (hFile == INVALID_HANDLE_VALUE) return false;

    BCRYPT_ALG_HANDLE hAlg = nullptr;
    BCRYPT_HASH_HANDLE hHash = nullptr;
    std::vector<BYTE> hashObject;
    std::vector<BYTE> hashValue;
    bool success = false;

    do {
        if (BCryptOpenAlgorithmProvider(&hAlg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) < 0) break;

        DWORD objLen = 0;
        DWORD cbData = 0;
        if (BCryptGetProperty(hAlg, BCRYPT_OBJECT_LENGTH, reinterpret_cast<PUCHAR>(&objLen), sizeof(objLen), &cbData, 0) < 0) break;

        DWORD hashLen = 0;
        if (BCryptGetProperty(hAlg, BCRYPT_HASH_LENGTH, reinterpret_cast<PUCHAR>(&hashLen), sizeof(hashLen), &cbData, 0) < 0) break;
        if (hashLen != 32) break;

        hashObject.resize(objLen);
        hashValue.resize(hashLen);

        if (BCryptCreateHash(hAlg, &hHash, hashObject.data(), objLen, nullptr, 0, 0) < 0) break;

        std::vector<BYTE> readBuf(64 * 1024);
        bool readFailed = false;
        for (;;) {
            if (g_stopRequested.load()) {
                readFailed = true;
                break;
            }
            DWORD bytesRead = 0;
            if (!ReadFile(hFile, readBuf.data(), static_cast<DWORD>(readBuf.size()), &bytesRead, nullptr)) {
                readFailed = true;
                break;
            }
            if (bytesRead == 0) break;
            if (BCryptHashData(hHash, readBuf.data(), bytesRead, 0) < 0) {
                readFailed = true;
                break;
            }
        }
        if (readFailed) break;

        if (BCryptFinishHash(hHash, hashValue.data(), hashLen, 0) < 0) break;

        static const char kHex[] = "0123456789abcdef";
        outHex.reserve(64);
        for (BYTE b : hashValue) {
            outHex.push_back(kHex[(b >> 4) & 0xF]);
            outHex.push_back(kHex[b & 0xF]);
        }
        success = true;
    } while (false);

    if (hHash) BCryptDestroyHash(hHash);
    if (hAlg) BCryptCloseAlgorithmProvider(hAlg, 0);
    CloseHandle(hFile);
    return success;
}

bool FileExistsW(const std::wstring& path) {
    const DWORD attrs = GetFileAttributesW(path.c_str());
    return (attrs != INVALID_FILE_ATTRIBUTES) && ((attrs & FILE_ATTRIBUTE_DIRECTORY) == 0);
}

std::wstring GetExePathW() {
    std::wstring buf(MAX_PATH * 4, L'\0');
    const DWORD len = GetModuleFileNameW(nullptr, buf.data(), static_cast<DWORD>(buf.size()));
    if (len == 0 || len >= buf.size()) return {};
    buf.resize(len);
    return buf;
}

std::wstring GetParentDirW(const std::wstring& path) {
    const size_t slash = path.find_last_of(L"\\/");
    if (slash == std::wstring::npos) return {};
    return path.substr(0, slash);
}

std::wstring GetFileNameW(const std::wstring& path) {
    const size_t slash = path.find_last_of(L"\\/");
    if (slash == std::wstring::npos) return path;
    return path.substr(slash + 1);
}

std::wstring GetUpdateTempDirW() {
    wchar_t tmp[MAX_PATH * 2] = {};
    const DWORD len = GetTempPathW(static_cast<DWORD>(std::size(tmp)), tmp);
    if (len == 0 || len >= std::size(tmp)) return {};
    std::wstring dir(tmp, len);
    while (!dir.empty() && (dir.back() == L'\\' || dir.back() == L'/')) {
        dir.pop_back();
    }
    dir += L"\\InuYashaUpdate";
    CreateDirectoryW(dir.c_str(), nullptr);
    return dir;
}

std::wstring SanitizeVersionForFileName(const std::string& ver) {
    std::wstring out;
    for (unsigned char c : ver) {
        if (std::isalnum(c) || c == '.' || c == '-' || c == '_') {
            out.push_back(static_cast<wchar_t>(c));
        } else {
            out.push_back(L'_');
        }
    }
    if (out.empty()) out = L"latest";
    return out;
}

void RequestCleanGameExit() {
    HWND hwnd = GetGameWindowHandle();
    if (hwnd && IsWindow(hwnd)) {
        PostMessageW(hwnd, WM_CLOSE, 0, 0);
    }
    // Give Axmol/GLFW up to 4 seconds to tear down cleanly, then terminate so
    // the installer/updater script never hits a locked InuYasha.exe handle.
    std::this_thread::sleep_for(std::chrono::milliseconds(4000));
    ExitProcess(0);
}

bool LaunchInnoSetupUpdate(const std::wstring& setupPath, const std::wstring& workingDir, bool onExit = false) {
    // /SILENT shows a small progress bar without wizard prompts;
    // /CLOSEAPPLICATIONS closes any lingering process; /NORESTART prevents reboot;
    // installer.iss [Run] with skipifnotsilent automatically relaunches InuYasha.exe.
    const wchar_t* params = onExit
        ? L"/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /NOLAUNCH"
        : L"/SILENT /CLOSEAPPLICATIONS /NORESTART";
    HINSTANCE res = ShellExecuteW(
        nullptr,
        L"open",
        setupPath.c_str(),
        params,
        workingDir.c_str(),
        SW_SHOWNORMAL);
    return reinterpret_cast<INT_PTR>(res) > 32;
}

bool LaunchPortableZipUpdate(
    const std::wstring& zipPath,
    const std::wstring& appDir,
    const std::wstring& exeName,
    const std::wstring& tempDir,
    bool onExit = false) {
    const std::wstring scriptPath = tempDir + L"\\apply_portable_update.ps1";

    // Write UTF-8 with BOM so Windows PowerShell 5.1 reads Unicode paths safely.
    const char* scriptBody =
        "param(\r\n"
        "  [int]$TargetPid,\r\n"
        "  [string]$ZipPath,\r\n"
        "  [string]$AppDir,\r\n"
        "  [string]$ExeName,\r\n"
        "  [int]$NoRelaunch = 0\r\n"
        ")\r\n"
        "$ErrorActionPreference = 'Stop'\r\n"
        "for ($i = 0; $i -lt 60; $i++) {\r\n"
        "  $p = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue\r\n"
        "  if (-not $p) { break }\r\n"
        "  Start-Sleep -Milliseconds 250\r\n"
        "}\r\n"
        "$still = Get-Process -Id $TargetPid -ErrorAction SilentlyContinue\r\n"
        "if ($still) {\r\n"
        "  try { Stop-Process -Id $TargetPid -Force -ErrorAction SilentlyContinue } catch {}\r\n"
        "  Start-Sleep -Milliseconds 500\r\n"
        "}\r\n"
        "$extractDir = Join-Path ([System.IO.Path]::GetDirectoryName($ZipPath)) ('extract_' + $TargetPid)\r\n"
        "if (Test-Path -LiteralPath $extractDir) { Remove-Item -LiteralPath $extractDir -Recurse -Force -ErrorAction SilentlyContinue }\r\n"
        "Expand-Archive -LiteralPath $ZipPath -DestinationPath $extractDir -Force\r\n"
        "$srcRoot = $extractDir\r\n"
        "$exeHit = Get-ChildItem -LiteralPath $extractDir -Recurse -Filter $ExeName -File -ErrorAction SilentlyContinue | Select-Object -First 1\r\n"
        "if ($exeHit) { $srcRoot = $exeHit.Directory.FullName }\r\n"
        "for ($attempt = 0; $attempt -lt 6; $attempt++) {\r\n"
        "  try {\r\n"
        "    Copy-Item -Path (Join-Path $srcRoot '*') -Destination $AppDir -Recurse -Force\r\n"
        "    break\r\n"
        "  } catch {\r\n"
        "    if ($attempt -eq 5) { throw }\r\n"
        "    Start-Sleep -Milliseconds 700\r\n"
        "  }\r\n"
        "}\r\n"
        "try { Remove-Item -LiteralPath $extractDir -Recurse -Force -ErrorAction SilentlyContinue } catch {}\r\n"
        "$targetExe = Join-Path $AppDir $ExeName\r\n"
        "if ($NoRelaunch -eq 0 -and (Test-Path -LiteralPath $targetExe)) {\r\n"
        "  Start-Process -FilePath $targetExe -WorkingDirectory $AppDir\r\n"
        "}\r\n";

    HANDLE hFile = CreateFileW(
        scriptPath.c_str(),
        GENERIC_WRITE,
        0,
        nullptr,
        CREATE_ALWAYS,
        FILE_ATTRIBUTE_NORMAL,
        nullptr);
    if (hFile == INVALID_HANDLE_VALUE) return false;

    const unsigned char utf8Bom[3] = {0xEF, 0xBB, 0xBF};
    DWORD written = 0;
    BOOL wOk = WriteFile(hFile, utf8Bom, 3, &written, nullptr);
    const DWORD bodyLen = static_cast<DWORD>(std::strlen(scriptBody));
    if (wOk) {
        wOk = WriteFile(hFile, scriptBody, bodyLen, &written, nullptr);
    }
    CloseHandle(hFile);
    if (!wOk) return false;

    std::wstring cmd =
        L"powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"" +
        scriptPath + L"\" -TargetPid " + std::to_wstring(GetCurrentProcessId()) +
        L" -ZipPath \"" + zipPath + L"\"" +
        L" -AppDir \"" + appDir + L"\"" +
        L" -ExeName \"" + exeName + L"\"";
    if (onExit) {
        cmd += L" -NoRelaunch 1";
    }

    std::vector<wchar_t> cmdBuf(cmd.begin(), cmd.end());
    cmdBuf.push_back(L'\0');

    STARTUPINFOW si{};
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi{};

    BOOL created = CreateProcessW(
        nullptr,
        cmdBuf.data(),
        nullptr,
        nullptr,
        FALSE,
        CREATE_NO_WINDOW | DETACHED_PROCESS,
        nullptr,
        tempDir.c_str(),
        &si,
        &pi);
    if (!created) return false;

    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return true;
}

void UpdateWorkerMain() {
    try {
        // Sleep in small slices so shutdown cancels instantly.
        const int sliceMs = 200;
        for (int elapsed = 0; elapsed < kInitialDelayMs; elapsed += sliceMs) {
            if (g_stopRequested.load()) return;
            std::this_thread::sleep_for(std::chrono::milliseconds(sliceMs));
        }
        if (g_stopRequested.load()) return;

        // 1. Fetch release manifest with cache-busting query string.
        std::wstring manifestPath = std::wstring(kReleaseManifestPathPrefix) +
                                    L"?t=" + std::to_wstring(GetTickCount64());
        std::string manifestJson;
        Win32ReleaseInfo rel{};
        bool manifestFound = false;
        for (const wchar_t* host : kReleaseManifestHosts) {
            if (g_stopRequested.load()) return;
            std::string attemptJson;
            Win32ReleaseInfo attemptRel{};
            if (HttpGetToString(host, INTERNET_DEFAULT_HTTPS_PORT, manifestPath, attemptJson) &&
                    ParseWin32ReleaseManifest(attemptJson, attemptRel)) {
                manifestJson = std::move(attemptJson);
                rel = std::move(attemptRel);
                manifestFound = true;
                break;
            }
        }
        if (!manifestFound) {
            return;
        }
        if (g_stopRequested.load()) return;

        // 2. Compare semantic version (strictly upgrade-only).
        const SemVer localVer = ParseSemVer(GetNativeClientVersion());
        const SemVer remoteVer = ParseSemVer(rel.version);
        if (!IsRemoteNewer(remoteVer, localVer)) {
            return;
        }

        // 3. Determine installation mode: Inno Setup (unins000.exe present) vs Portable ZIP.
        const std::wstring exePath = GetExePathW();
        const std::wstring appDir = GetParentDirW(exePath);
        const std::wstring exeName = GetFileNameW(exePath);
        if (exePath.empty() || appDir.empty() || exeName.empty()) return;

        const bool hasUninstaller = FileExistsW(appDir + L"\\unins000.exe");
        const bool hasSetupArtifact = StartsWithHttps(rel.setupUrl) && IsValidSha256Hex(rel.setupSha256);
        const bool hasPortableArtifact = StartsWithHttps(rel.portableUrl) && IsValidSha256Hex(rel.portableSha256);

        bool useInnoSetup = false;
        std::string downloadUrl;
        std::string expectedSha256;

        if (hasUninstaller && hasSetupArtifact) {
            useInnoSetup = true;
            downloadUrl = rel.setupUrl;
            expectedSha256 = rel.setupSha256;
        } else if (!hasUninstaller && hasPortableArtifact) {
            useInnoSetup = false;
            downloadUrl = rel.portableUrl;
            expectedSha256 = rel.portableSha256;
        } else if (hasSetupArtifact) {
            useInnoSetup = true;
            downloadUrl = rel.setupUrl;
            expectedSha256 = rel.setupSha256;
        } else if (hasPortableArtifact) {
            useInnoSetup = false;
            downloadUrl = rel.portableUrl;
            expectedSha256 = rel.portableSha256;
        } else {
            return;
        }

        // 4. Download silently to %TEMP%\InuYashaUpdate\ and verify SHA-256.
        const std::wstring tempDir = GetUpdateTempDirW();
        if (tempDir.empty()) return;

        const std::wstring safeVer = SanitizeVersionForFileName(rel.version);
        const std::wstring ext = useInnoSetup ? L".exe" : L".zip";
        const std::wstring finalPath = tempDir + L"\\InuYasha_update_" + safeVer + ext;
        const std::wstring partPath = finalPath + L".part";

        bool alreadyVerified = false;
        if (FileExistsW(finalPath)) {
            std::string existingHash;
            if (ComputeFileSha256Hex(finalPath, existingHash) && existingHash == expectedSha256) {
                alreadyVerified = true;
            } else {
                DeleteFileW(finalPath.c_str());
            }
        }

        if (!alreadyVerified) {
            if (!HttpDownloadToFile(downloadUrl, partPath)) {
                return;
            }
            if (g_stopRequested.load()) {
                DeleteFileW(partPath.c_str());
                return;
            }
            std::string actualHash;
            if (!ComputeFileSha256Hex(partPath, actualHash) || actualHash != expectedSha256) {
                DeleteFileW(partPath.c_str());
                return;
            }
            if (!MoveFileExW(partPath.c_str(), finalPath.c_str(), MOVEFILE_REPLACE_EXISTING)) {
                DeleteFileW(partPath.c_str());
                return;
            }
        }

        {
            std::lock_guard<std::mutex> lock(g_pendingMutex);
            g_pendingPackagePath = finalPath;
            g_pendingAppDir = appDir;
            g_pendingExeName = exeName;
            g_pendingTempDir = tempDir;
            g_pendingUseInnoSetup = useInnoSetup;
        }

        if (g_stopRequested.load()) return;

        // 5. Prompt the user once the verified package is ready on disk.
        const std::string shownVer = rel.displayVersion.empty() ? rel.version : rel.displayVersion;
        std::wstring msg =
            L"\u0110\u00E3 t\u1EA3i s\u1EB5n phi\u00EAn b\u1EA3n m\u1EDBi InuYasha v" +
            Utf8ToWide(shownVer) + L" (build " + Utf8ToWide(rel.version) + L").\n";
        if (!rel.notes.empty()) {
            msg += L"\nN\u1ED9i dung c\u1EADp nh\u1EADt:\n" + Utf8ToWide(rel.notes) + L"\n";
        }
        msg += L"\nB\u1EA1n c\u00F3 mu\u1ED1n c\u00E0i \u0111\u1EB7t v\u00E0 kh\u1EDFi \u0111\u1ED9ng l\u1EA1i game ngay b\u00E2y gi\u1EDD kh\u00F4ng?\n"
               L"(Ch\u1ECDn \"No\" \u0111\u1EC3 ti\u1EBFp t\u1EE5c ch\u01A1i; b\u1EA3n c\u1EADp nh\u1EADt s\u1EBD t\u1EF1 \u0111\u1ED9ng c\u00E0i \u0111\u1EB7t khi b\u1EA1n tho\u00E1t game.)";

        // Pass nullptr owner HWND to avoid cross-thread input queue deadlocks.
        g_promptOpen.store(true);
        const int choice = MessageBoxW(
            nullptr,
            msg.c_str(),
            kPromptTitle,
            MB_YESNO | MB_ICONINFORMATION | MB_TOPMOST | MB_SETFOREGROUND);
        g_promptOpen.store(false);

        if (choice != IDYES || g_stopRequested.load()) {
            return;
        }

        {
            std::lock_guard<std::mutex> lock(g_pendingMutex);
            g_pendingPackagePath.clear();
            g_pendingAppDir.clear();
            g_pendingExeName.clear();
            g_pendingTempDir.clear();
            g_pendingUseInnoSetup = false;
        }

        // 6. Launch installer / portable updater and exit cleanly.
        bool launched = false;
        if (useInnoSetup) {
            launched = LaunchInnoSetupUpdate(finalPath, tempDir, false);
        } else {
            launched = LaunchPortableZipUpdate(finalPath, appDir, exeName, tempDir, false);
        }

        if (launched) {
            RequestCleanGameExit();
        }
    } catch (...) {
        // Never allow background updater exceptions to terminate the game.
        ClearAndCloseActiveHandles();
    }
}

}  // namespace

const char* GetNativeClientVersion() {
    return INU_NATIVE_VERSION;
}

void StartBackgroundUpdateCheck(LPCWSTR lpCmdLine) {
    if (lpCmdLine && wcsstr(lpCmdLine, L"--no-self-update") != nullptr) {
        return;
    }
    bool expected = false;
    if (!g_started.compare_exchange_strong(expected, true)) {
        return;
    }
    g_stopRequested.store(false);
    g_workerThread = std::thread(UpdateWorkerMain);
}

void StopBackgroundUpdateCheck() {
    if (!g_started.load()) return;
    g_stopRequested.store(true);
    ClearAndCloseActiveHandles();
    if (g_promptOpen.load()) {
        HWND hDlg = FindWindowW(L"#32770", kPromptTitle);
        if (hDlg) {
            PostMessageW(hDlg, WM_COMMAND, MAKEWPARAM(IDNO, BN_CLICKED), 0);
        }
    }
    if (g_workerThread.joinable()) {
        if (g_workerThread.get_id() != std::this_thread::get_id()) {
            HANDLE hThread = static_cast<HANDLE>(g_workerThread.native_handle());
            if (hThread && WaitForSingleObject(hThread, 2500) == WAIT_OBJECT_0) {
                g_workerThread.join();
            } else {
                g_workerThread.detach();
            }
        }
    }

    std::wstring pendingPackagePath;
    std::wstring pendingAppDir;
    std::wstring pendingExeName;
    std::wstring pendingTempDir;
    bool pendingUseInno = false;
    {
        std::lock_guard<std::mutex> lock(g_pendingMutex);
        pendingPackagePath = std::move(g_pendingPackagePath);
        pendingAppDir = std::move(g_pendingAppDir);
        pendingExeName = std::move(g_pendingExeName);
        pendingTempDir = std::move(g_pendingTempDir);
        pendingUseInno = g_pendingUseInnoSetup;
        g_pendingPackagePath.clear();
        g_pendingAppDir.clear();
        g_pendingExeName.clear();
        g_pendingTempDir.clear();
        g_pendingUseInnoSetup = false;
    }

    if (!pendingPackagePath.empty()) {
        if (pendingUseInno) {
            LaunchInnoSetupUpdate(pendingPackagePath, pendingTempDir, true);
        } else {
            LaunchPortableZipUpdate(pendingPackagePath, pendingAppDir, pendingExeName, pendingTempDir, true);
        }
    }

    g_started.store(false);
}

}  // namespace inuyasha::win32

#endif  // defined(_WIN32)
