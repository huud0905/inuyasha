#if defined(_WIN32)

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

// Winsock2 MUST precede windows.h / iphlpapi.h on Win32.
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <iphlpapi.h>
#include <objbase.h>
#include <shellapi.h>
#include <shlobj.h>
#include <winhttp.h>

#include "core/IPlatform.h"

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>
#include <thread>
#include <vector>

#ifdef _MSC_VER
#pragma comment(lib, "winhttp.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "ole32.lib")
#pragma comment(lib, "iphlpapi.lib")
#pragma comment(lib, "user32.lib")
#endif

namespace inuyasha {

std::string nativeDeviceTag();  // định nghĩa trong network/NativeNetBridge.cpp

namespace {

constexpr const char* kDefaultBackendBase = "https://inuyasha-server.onrender.com";
constexpr const wchar_t* kAppRegSubKey = L"Software\\InuYashaNative";
constexpr const wchar_t* kAppFolderName = L"InuYashaNative";

std::wstring Utf8ToWide(const std::string& utf8) {
    if (utf8.empty()) return {};
    const int len = MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), nullptr, 0);
    if (len <= 0) return {};
    std::wstring out(static_cast<size_t>(len), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), out.data(), len);
    return out;
}

std::string WideToUtf8(const std::wstring& wide) {
    if (wide.empty()) return {};
    const int len = WideCharToMultiByte(
        CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), nullptr, 0, nullptr, nullptr);
    if (len <= 0) return {};
    std::string out(static_cast<size_t>(len), '\0');
    WideCharToMultiByte(
        CP_UTF8, 0, wide.data(), static_cast<int>(wide.size()), out.data(), len, nullptr, nullptr);
    return out;
}

std::string NormalizeDirPath(std::string path) {
    std::replace(path.begin(), path.end(), '\\', '/');
    while (path.size() > 1 && path.back() == '/' && path[path.size() - 2] == '/') {
        path.pop_back();
    }
    if (!path.empty() && path.back() != '/') {
        path.push_back('/');
    }
    return path;
}

std::string JsonEscape(const std::string& input) {
    std::string out;
    out.reserve(input.size() + 8);
    for (unsigned char c : input) {
        switch (c) {
            case '\"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", static_cast<unsigned int>(c));
                    out += buf;
                } else {
                    out.push_back(static_cast<char>(c));
                }
                break;
        }
    }
    return out;
}

// Lightweight JSON string/number extractor for flat SDK & order payloads (no external JSON dependency).
std::string ExtractJsonString(const std::string& json, const std::string& key) {
    const std::string needle = "\"" + key + "\"";
    size_t pos = json.find(needle);
    if (pos == std::string::npos) return {};
    pos = json.find(':', pos + needle.size());
    if (pos == std::string::npos) return {};
    pos++;
    while (pos < json.size() && std::isspace(static_cast<unsigned char>(json[pos]))) pos++;
    if (pos >= json.size()) return {};

    if (json[pos] == '\"') {
        pos++;
        std::string out;
        while (pos < json.size()) {
            char ch = json[pos++];
            if (ch == '\\' && pos < json.size()) {
                char esc = json[pos++];
                switch (esc) {
                    case '\"': out.push_back('\"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/':  out.push_back('/');  break;
                    case 'n':  out.push_back('\n'); break;
                    case 'r':  out.push_back('\r'); break;
                    case 't':  out.push_back('\t'); break;
                    default:   out.push_back(esc);  break;
                }
            } else if (ch == '\"') {
                break;
            } else {
                out.push_back(ch);
            }
        }
        return out;
    }

    // Unquoted primitive (number/bool)
    size_t end = pos;
    while (end < json.size() && json[end] != ',' && json[end] != '}' &&
           json[end] != ']' && !std::isspace(static_cast<unsigned char>(json[end]))) {
        end++;
    }
    return json.substr(pos, end - pos);
}

int64_t ExtractJsonInt(const std::string& json, const std::string& key, int64_t fallback = 0) {
    const std::string val = ExtractJsonString(json, key);
    if (val.empty()) return fallback;
    char* endPtr = nullptr;
    const long long parsed = std::strtoll(val.c_str(), &endPtr, 10);
    if (endPtr == val.c_str()) return fallback;
    return static_cast<int64_t>(parsed);
}

std::string ReadRegistryStringW(HKEY root, const wchar_t* subKey, const wchar_t* valueName, REGSAM extraFlags = 0) {
    HKEY hKey = nullptr;
    if (RegOpenKeyExW(root, subKey, 0, KEY_READ | extraFlags, &hKey) != ERROR_SUCCESS) {
        return {};
    }
    DWORD type = 0;
    DWORD byteCount = 0;
    std::string result;
    if (RegQueryValueExW(hKey, valueName, nullptr, &type, nullptr, &byteCount) == ERROR_SUCCESS &&
        (type == REG_SZ || type == REG_EXPAND_SZ) && byteCount >= sizeof(wchar_t)) {
        std::wstring buf(byteCount / sizeof(wchar_t), L'\0');
        if (RegQueryValueExW(hKey, valueName, nullptr, &type,
                             reinterpret_cast<LPBYTE>(buf.data()), &byteCount) == ERROR_SUCCESS) {
            while (!buf.empty() && buf.back() == L'\0') buf.pop_back();
            result = WideToUtf8(buf);
        }
    }
    RegCloseKey(hKey);
    return result;
}

bool WriteRegistryStringW(HKEY root, const wchar_t* subKey, const wchar_t* valueName, const std::string& value) {
    HKEY hKey = nullptr;
    if (RegCreateKeyExW(root, subKey, 0, nullptr, 0, KEY_WRITE, nullptr, &hKey, nullptr) != ERROR_SUCCESS) {
        return false;
    }
    const std::wstring wide = Utf8ToWide(value);
    const DWORD byteCount = static_cast<DWORD>((wide.size() + 1) * sizeof(wchar_t));
    const LONG rc = RegSetValueExW(
        hKey, valueName, 0, REG_SZ, reinterpret_cast<const BYTE*>(wide.c_str()), byteCount);
    RegCloseKey(hKey);
    return rc == ERROR_SUCCESS;
}

std::string GenerateWin32Guid() {
    GUID guid{};
    if (SUCCEEDED(CoCreateGuid(&guid))) {
        char buf[64];
        std::snprintf(
            buf,
            sizeof(buf),
            "%08lx-%04x-%04x-%02x%02x-%02x%02x%02x%02x%02x%02x",
            static_cast<unsigned long>(guid.Data1),
            guid.Data2,
            guid.Data3,
            guid.Data4[0], guid.Data4[1],
            guid.Data4[2], guid.Data4[3], guid.Data4[4], guid.Data4[5], guid.Data4[6], guid.Data4[7]);
        return buf;
    }
    return "win32-inuyasha-default-device";
}

uint64_t Fnv1a64(const std::string& s) {
    uint64_t h = 14695981039346656037ULL;
    for (unsigned char c : s) {
        h ^= static_cast<uint64_t>(c);
        h *= 1099511628211ULL;
    }
    return h;
}

struct WinHttpHandle {
    HINTERNET handle = nullptr;
    WinHttpHandle() = default;
    explicit WinHttpHandle(HINTERNET h) : handle(h) {}
    ~WinHttpHandle() {
        if (handle) WinHttpCloseHandle(handle);
    }
    WinHttpHandle(const WinHttpHandle&) = delete;
    WinHttpHandle& operator=(const WinHttpHandle&) = delete;
    explicit operator bool() const { return handle != nullptr; }
};

struct SimpleHttpResult {
    int statusCode = 0;
    bool ok = false;
    std::string body;
    std::string error;
};

SimpleHttpResult WinHttpPostJson(const std::string& fullUrl, const std::string& jsonBody, int timeoutMs = 15000) {
    SimpleHttpResult res;
    const std::wstring wUrl = Utf8ToWide(fullUrl);
    if (wUrl.empty()) {
        res.error = "Empty URL";
        return res;
    }

    URL_COMPONENTSW uc{};
    uc.dwStructSize = sizeof(uc);
    wchar_t hostBuf[256] = {};
    wchar_t pathBuf[2048] = {};
    uc.lpszHostName = hostBuf;
    uc.dwHostNameLength = static_cast<DWORD>(std::size(hostBuf));
    uc.lpszUrlPath = pathBuf;
    uc.dwUrlPathLength = static_cast<DWORD>(std::size(pathBuf));

    if (!WinHttpCrackUrl(wUrl.c_str(), static_cast<DWORD>(wUrl.size()), 0, &uc)) {
        res.error = "WinHttpCrackUrl failed";
        return res;
    }

    WinHttpHandle hSession(WinHttpOpen(
        L"InuYashaNative-Win32/1.0",
        WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_NO_PROXY_NAME,
        WINHTTP_NO_PROXY_BYPASS,
        0));
    if (!hSession) {
        res.error = "WinHttpOpen failed";
        return res;
    }

    WinHttpSetTimeouts(hSession.handle, timeoutMs, timeoutMs, timeoutMs, timeoutMs);

    const std::wstring host(uc.lpszHostName, uc.dwHostNameLength);
    const std::wstring path(uc.lpszUrlPath, uc.dwUrlPathLength);
    WinHttpHandle hConnect(WinHttpConnect(hSession.handle, host.c_str(), uc.nPort, 0));
    if (!hConnect) {
        res.error = "WinHttpConnect failed";
        return res;
    }

    const DWORD flags = (uc.nScheme == INTERNET_SCHEME_HTTPS) ? WINHTTP_FLAG_SECURE : 0;
    WinHttpHandle hRequest(WinHttpOpenRequest(
        hConnect.handle,
        L"POST",
        path.empty() ? L"/" : path.c_str(),
        nullptr,
        WINHTTP_NO_REFERER,
        WINHTTP_DEFAULT_ACCEPT_TYPES,
        flags));
    if (!hRequest) {
        res.error = "WinHttpOpenRequest failed";
        return res;
    }

    constexpr size_t kMaxJsonBodyBytes = 4ULL * 1024ULL * 1024ULL;
    if (jsonBody.size() > kMaxJsonBodyBytes) {
        res.error = "Request body too large";
        return res;
    }

    std::wstring headerStr = L"Content-Type: application/json; charset=utf-8\r\nAccept: application/json\r\n";
    const std::string devTag = nativeDeviceTag();
    if (!devTag.empty()) headerStr += L"X-Inu-Device: " + Utf8ToWide(devTag) + L"\r\n";
    const wchar_t* headers = headerStr.c_str();
    BOOL sent = WinHttpSendRequest(
        hRequest.handle,
        headers,
        static_cast<DWORD>(wcslen(headers)),
        jsonBody.empty() ? WINHTTP_NO_REQUEST_DATA : const_cast<char*>(jsonBody.data()),
        static_cast<DWORD>(jsonBody.size()),
        static_cast<DWORD>(jsonBody.size()),
        0);
    if (!sent) {
        res.error = "WinHttpSendRequest failed";
        return res;
    }

    if (!WinHttpReceiveResponse(hRequest.handle, nullptr)) {
        res.error = "WinHttpReceiveResponse failed";
        return res;
    }

    DWORD statusCode = 0;
    DWORD statusSize = sizeof(statusCode);
    if (WinHttpQueryHeaders(
            hRequest.handle,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            WINHTTP_HEADER_NAME_BY_INDEX,
            &statusCode,
            &statusSize,
            WINHTTP_NO_HEADER_INDEX)) {
        res.statusCode = static_cast<int>(statusCode);
    }

    constexpr size_t kMaxResponseBodyBytes = 4ULL * 1024ULL * 1024ULL;
    for (;;) {
        DWORD avail = 0;
        if (!WinHttpQueryDataAvailable(hRequest.handle, &avail) || avail == 0) {
            break;
        }
        if (avail > kMaxResponseBodyBytes || res.body.size() + static_cast<size_t>(avail) > kMaxResponseBodyBytes) {
            res.ok = false;
            res.body.clear();
            res.error = "Response body too large";
            return res;
        }
        std::string chunk(avail, '\0');
        DWORD readBytes = 0;
        if (!WinHttpReadData(hRequest.handle, chunk.data(), avail, &readBytes) || readBytes == 0) {
            break;
        }
        chunk.resize(readBytes);
        res.body.append(chunk);
    }

    res.ok = (res.statusCode >= 200 && res.statusCode < 300);
    return res;
}

bool IsSafeHttpUrl(const std::string& url) {
    if (url.size() < 8) return false;
    std::string prefix = url.substr(0, 8);
    std::transform(prefix.begin(), prefix.end(), prefix.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return prefix.rfind("https://", 0) == 0 || prefix.rfind("http://", 0) == 0;
}

}  // namespace

class IPlatformWin32 final : public IPlatform {
public:
    IPlatformWin32() {
        m_writableRoot = resolveAndCreateWritableRoot();
        m_otaOverlayPath = ensureDirectory(m_writableRoot + "ota_overlay/");
        m_deviceUUID = resolveDeviceUUID();
        m_deviceMAC = resolveDeviceMAC(m_deviceUUID);
        m_deviceIMEI = deriveDeviceIMEI(m_deviceUUID);
        m_osVersion = resolveOSVersion();

        // Seed Win32-specific config fields matching LuaHostExtensions.js & LocalData.lua
        setConfigValue("OSType", "windows");
        setConfigValue("OSVersion", m_osVersion);
        setConfigValue("Product", "Windows");
        setConfigValue("Model", "DesktopPC");
        setConfigValue("DeviceUUID", m_deviceUUID);
        setConfigValue("ManageCenter", std::string(kDefaultBackendBase) + "/API/ServerList_Client.ashx");
        setConfigValue("ReleaseDomain", std::string(kDefaultBackendBase) + "/");
        setConfigValue("DebugDomain", std::string(kDefaultBackendBase) + "/");

        loadPersistedSession();
    }

    std::string getWritableRootPath() const override {
        return m_writableRoot;
    }

    std::string getOtaOverlayPath() const override {
        return m_otaOverlayPath;
    }

    std::string getBackendBaseUrl() const override {
        std::string domain = getConfigItem("BackendBaseUrl");
        if (domain.empty()) domain = getConfigItem("ReleaseDomain");
        if (domain.empty()) domain = kDefaultBackendBase;
        while (!domain.empty() && domain.back() == '/') {
            domain.pop_back();
        }
        return domain.empty() ? std::string(kDefaultBackendBase) : domain;
    }

    std::string getDeviceUUID() const override {
        return m_deviceUUID;
    }

    std::string getDeviceMAC() const override {
        return m_deviceMAC;
    }

    std::string getDeviceIMEI() const override {
        return m_deviceIMEI;
    }

    std::string getOSType() const override {
        return "windows";
    }

    std::string getOSVersion() const override {
        return m_osVersion;
    }

    bool isLowMemory() const override {
        MEMORYSTATUSEX mem{};
        mem.dwLength = sizeof(mem);
        if (!GlobalMemoryStatusEx(&mem)) return false;
        constexpr DWORDLONG kTwoGiB = 2ULL * 1024ULL * 1024ULL * 1024ULL;
        constexpr DWORDLONG kMinAvail = 256ULL * 1024ULL * 1024ULL;
        return mem.ullTotalPhys < kTwoGiB || mem.ullAvailPhys < kMinAvail;
    }

    void dump(const std::string& message) override {
        const std::string line = "[InuYasha][Win32] " + message + "\n";
        const std::wstring wline = Utf8ToWide(line);
        if (!wline.empty()) {
            OutputDebugStringW(wline.c_str());
        }
        std::fwrite(line.data(), 1, line.size(), stderr);
        std::fflush(stderr);
    }

    ~IPlatformWin32() override {
        if (m_alive) {
            m_alive->store(false);
        }
    }

    void login(PlatformCallback callback = nullptr) override {
        const std::string backend = getBackendBaseUrl();
        const std::string uuid = m_deviceUUID;
        const std::string channel = getConfigItem("Channel");
        const std::string partnerId = getConfigItem("PartnerID");
        std::string cachedToken;
        {
            std::lock_guard<std::mutex> lock(m_sessionMutex);
            cachedToken = m_sessionToken;
        }
        auto alive = m_alive;

        std::thread([this, alive, backend, uuid, channel, partnerId, cachedToken, callback = std::move(callback)]() {
            const std::string payload =
                std::string("{\"udid\":\"") + JsonEscape(uuid) +
                "\",\"platform\":\"windows\",\"channel\":\"" + JsonEscape(channel.empty() ? "mqkk" : channel) +
                "\",\"partnerId\":\"" + JsonEscape(partnerId.empty() ? "1" : partnerId) + "\"}";

            const SimpleHttpResult http = WinHttpPostJson(backend + "/api/sdk/default", payload);
            if (!alive || !alive->load()) return;

            std::string resultJson;
            std::string newUserId;
            std::string newToken;

            if (http.ok && !http.body.empty()) {
                resultJson = http.body;
                std::string token = ExtractJsonString(http.body, "Token");
                if (token.empty()) token = ExtractJsonString(http.body, "Session");
                std::string userId = ExtractJsonString(http.body, "UserID");
                if (userId.empty()) userId = token;
                if (!token.empty()) {
                    newUserId = userId;
                    newToken = token;
                }
            } else {
                // Fallback deterministic guest identity if offline during initial handshake
                const std::string fallbackToken = !cachedToken.empty() ? cachedToken : uuid;
                resultJson =
                    std::string("{\"State\":1,\"Message\":\"OfflineFallback\",\"Result\":{\"UserID\":\"") +
                    JsonEscape(fallbackToken) + "\",\"Token\":\"" + JsonEscape(fallbackToken) +
                    "\",\"Session\":\"" + JsonEscape(fallbackToken) + "\",\"PartnerId\":\"1\"}}";
            }

            enqueueMainThreadCallback([this, alive, newUserId, newToken, callback, resultJson]() {
                if (!alive || !alive->load()) return;
                if (!newToken.empty()) {
                    savePersistedSession(newUserId, newToken);
                }
                if (callback) {
                    callback(resultJson);
                }
            });
        }).detach();
    }

    void logout() override {
        {
            std::lock_guard<std::mutex> lock(m_sessionMutex);
            m_userId.clear();
            m_sessionToken.clear();
        }
        std::error_code ec;
        std::filesystem::remove(std::filesystem::path(Utf8ToWide(m_writableRoot + "session.json")), ec);
    }

    bool isRechargeSupported() const override {
        return true;
    }

    void recharge(const std::string& orderJson, PlatformCallback callback) override {
        std::string orderId = ExtractJsonString(orderJson, "OrderID");
        if (orderId.empty()) orderId = ExtractJsonString(orderJson, "OrderId");
        std::string productId = ExtractJsonString(orderJson, "ProductID");
        if (productId.empty()) productId = ExtractJsonString(orderJson, "ProductId");
        std::string productName = ExtractJsonString(orderJson, "ProductName");
        const int64_t price = ExtractJsonInt(orderJson, "Price", 0);
        const int64_t buyNum = ExtractJsonInt(orderJson, "BuyNum", 0);
        const int64_t presentNum = ExtractJsonInt(orderJson, "PresentNum", 0);
        int64_t isMonthCard = ExtractJsonInt(orderJson, "MothCard", -1);
        if (isMonthCard < 0) isMonthCard = ExtractJsonInt(orderJson, "MonthCard", 0);
        const std::string playerId = ExtractJsonString(orderJson, "PlayerID");

        if (productName.empty()) {
            productName = (isMonthCard == 1) ? "The Thang" : "Kim Cuong";
        }

        std::ostringstream msg;
        msg << "Goi san pham: " << productName << "\n";
        if (isMonthCard != 1 && buyNum > 0) {
            msg << "Kim Cuong nhan: " << buyNum;
            if (presentNum > 0) msg << " (+" << presentNum << " tang)";
            msg << "\n";
        }
        if (price > 0) {
            msg << "Menh gia: " << price << "\n";
        }
        if (!orderId.empty()) {
            msg << "Ma don: " << orderId << "\n";
        }
        msg << "\nXac nhan kich hoat don nap qua may chu InuYasha?";

        const std::wstring wTitle = L"InuYasha - X\u00E1c nh\u1EADn n\u1EA1p";
        const std::wstring wBody = Utf8ToWide(msg.str());
        const int choice = MessageBoxW(
            GetActiveWindow(),
            wBody.c_str(),
            wTitle.c_str(),
            MB_OKCANCEL | MB_ICONINFORMATION | MB_SETFOREGROUND);

        if (choice != IDOK) {
            if (callback) {
                enqueueMainThreadCallback([callback]() { callback("Failed"); });
            }
            return;
        }

        const std::string backend = getBackendBaseUrl();
        std::string sessionToken;
        {
            std::lock_guard<std::mutex> lock(m_sessionMutex);
            sessionToken = m_sessionToken;
        }

        auto alive = m_alive;
        std::thread([this, alive, backend, orderId, productId, price, buyNum, presentNum, isMonthCard,
                     playerId, sessionToken, callback = std::move(callback)]() {
            std::ostringstream rpc;
            rpc << "{"
                << "\"ModuleName\":\"PlayerCharge\","
                << "\"MethodName\":\"ConfirmOrder\","
                << "\"Data\":["
                << "\"" << JsonEscape(orderId) << "\","
                << "\"" << JsonEscape(productId) << "\","
                << price << ","
                << buyNum << ","
                << presentNum << ","
                << isMonthCard
                << "]";
            if (!playerId.empty()) {
                rpc << ",\"PlayerId\":\"" << JsonEscape(playerId) << "\"";
            }
            if (!sessionToken.empty()) {
                rpc << ",\"Session\":\"" << JsonEscape(sessionToken) << "\"";
            }
            rpc << "}";

            const SimpleHttpResult http = WinHttpPostJson(backend + "/api/rpc", rpc.str());
            if (!alive || !alive->load()) return;
            bool ok = http.ok;
            if (ok && !http.body.empty()) {
                const int64_t status = ExtractJsonInt(http.body, "Status", 0);
                if (status != 0) ok = false;
            }

            const std::string result = ok ? "0" : "Failed";
            if (callback) {
                enqueueMainThreadCallback([alive, callback, result]() {
                    if (alive && alive->load()) {
                        callback(result);
                    }
                });
            }
        }).detach();
    }

    bool openUrl(const std::string& url) override {
        if (!IsSafeHttpUrl(url)) {
            dump("openUrl blocked non-http(s) URL: " + url);
            return false;
        }
        const std::wstring wUrl = Utf8ToWide(url);
        const HINSTANCE rc = ShellExecuteW(nullptr, L"open", wUrl.c_str(), nullptr, nullptr, SW_SHOWNORMAL);
        return reinterpret_cast<intptr_t>(rc) > 32;
    }

    bool copyWords(const std::string& text) override {
        const std::wstring wide = Utf8ToWide(text);
        HWND owner = GetActiveWindow();
        if (!owner) owner = GetForegroundWindow();
        if (!OpenClipboard(owner)) return false;
        if (!EmptyClipboard()) {
            CloseClipboard();
            return false;
        }

        const size_t bytes = (wide.size() + 1) * sizeof(wchar_t);
        HGLOBAL hMem = GlobalAlloc(GMEM_MOVEABLE, bytes);
        if (!hMem) {
            CloseClipboard();
            return false;
        }

        void* dst = GlobalLock(hMem);
        if (dst) {
            std::memcpy(dst, wide.c_str(), bytes);
            GlobalUnlock(hMem);
            if (!SetClipboardData(CF_UNICODETEXT, hMem)) {
                GlobalFree(hMem);
                CloseClipboard();
                return false;
            }
        } else {
            GlobalFree(hMem);
            CloseClipboard();
            return false;
        }

        CloseClipboard();
        return true;
    }

    int openWebView(float /*x*/, float /*y*/, float /*w*/, float /*h*/, const std::string& urlOrHtml) override {
        const int id = ++m_nextWebViewId;
        if (IsSafeHttpUrl(urlOrHtml)) {
            openUrl(urlOrHtml);
        }
        return id;
    }

    void share(const std::string& contentJson, PlatformCallback callback) override {
        std::string shareText = ExtractJsonString(contentJson, "Text");
        std::string shareUrl = ExtractJsonString(contentJson, "Url");
        if (shareUrl.empty()) shareUrl = getBackendBaseUrl();
        if (shareText.empty()) shareText = "InuYasha - Khuyen Da Xoa";
        const bool copied = copyWords(shareText + " " + shareUrl);
        if (callback) {
            enqueueMainThreadCallback([callback, copied]() {
                callback(copied
                    ? "{\"result\":\"success\",\"message\":0}"
                    : "{\"result\":\"fail\",\"message\":\"Clipboard unavailable\"}");
            });
        }
    }

    void sdkModuleOpt(const std::string& moduleName) override {
        dump("sdkModuleOpt: " + moduleName);
        if (moduleName == "OfficialWebsite" || moduleName == "GameForum" || moduleName == "FanZone") {
            openUrl(getBackendBaseUrl());
        }
    }

private:
    static std::string ensureDirectory(const std::string& rawDir) {
        const std::string normalized = NormalizeDirPath(rawDir);
        std::error_code ec;
        std::filesystem::create_directories(std::filesystem::path(Utf8ToWide(normalized)), ec);
        return normalized;
    }

    static std::string resolveAndCreateWritableRoot() {
        std::wstring baseDir;
        PWSTR knownPath = nullptr;
        if (SUCCEEDED(SHGetKnownFolderPath(FOLDERID_LocalAppData, KF_FLAG_CREATE, nullptr, &knownPath)) &&
            knownPath) {
            baseDir = knownPath;
            CoTaskMemFree(knownPath);
        } else {
            wchar_t envBuf[MAX_PATH] = {};
            const DWORD envLen = GetEnvironmentVariableW(L"LOCALAPPDATA", envBuf, MAX_PATH);
            if (envLen > 0 && envLen < MAX_PATH) {
                baseDir.assign(envBuf, envLen);
            } else {
                wchar_t exeBuf[MAX_PATH] = {};
                if (GetModuleFileNameW(nullptr, exeBuf, MAX_PATH) > 0) {
                    baseDir = std::filesystem::path(exeBuf).parent_path().wstring();
                } else {
                    baseDir = L".";
                }
            }
        }

        const std::filesystem::path fullPath = std::filesystem::path(baseDir) / kAppFolderName;
        std::error_code ec;
        std::filesystem::create_directories(fullPath, ec);
        return NormalizeDirPath(WideToUtf8(fullPath.wstring()));
    }

    std::string resolveDeviceUUID() const {
        // 1. Primary: Windows MachineGuid (64-bit registry view)
        std::string guid = ReadRegistryStringW(
            HKEY_LOCAL_MACHINE,
            L"SOFTWARE\\Microsoft\\Cryptography",
            L"MachineGuid",
            KEY_WOW64_64KEY);
        if (!guid.empty()) return guid;

        // 2. Fallback: persisted per-user GUID in HKCU
        guid = ReadRegistryStringW(HKEY_CURRENT_USER, kAppRegSubKey, L"DeviceUUID");
        if (!guid.empty()) return guid;

        // 3. Fallback: persisted file in %LOCALAPPDATA%/InuYashaNative/device_uuid.txt
        const auto uuidFile = std::filesystem::path(Utf8ToWide(m_writableRoot + "device_uuid.txt"));
        {
            std::ifstream in(uuidFile);
            if (in && std::getline(in, guid) && !guid.empty()) {
                return guid;
            }
        }

        // 4. Generate and persist a new stable GUID
        guid = GenerateWin32Guid();
        WriteRegistryStringW(HKEY_CURRENT_USER, kAppRegSubKey, L"DeviceUUID", guid);
        {
            std::ofstream out(uuidFile, std::ios::trunc);
            if (out) out << guid;
        }
        return guid;
    }

    static std::string resolveDeviceMAC(const std::string& fallbackSeed) {
        ULONG bufLen = 16384;
        std::vector<BYTE> buffer(bufLen);
        auto* adapters = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buffer.data());

        ULONG rc = GetAdaptersAddresses(
            AF_UNSPEC,
            GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
            nullptr,
            adapters,
            &bufLen);
        if (rc == ERROR_BUFFER_OVERFLOW) {
            buffer.resize(bufLen);
            adapters = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buffer.data());
            rc = GetAdaptersAddresses(
                AF_UNSPEC,
                GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
                nullptr,
                adapters,
                &bufLen);
        }

        if (rc == NO_ERROR) {
            for (const IP_ADAPTER_ADDRESSES* cur = adapters; cur != nullptr; cur = cur->Next) {
                if (cur->IfType == IF_TYPE_SOFTWARE_LOOPBACK) continue;
                if (cur->PhysicalAddressLength != 6) continue;
                bool allZero = true;
                for (ULONG i = 0; i < 6; ++i) {
                    if (cur->PhysicalAddress[i] != 0) {
                        allZero = false;
                        break;
                    }
                }
                if (allZero) continue;

                char macBuf[32];
                std::snprintf(
                    macBuf,
                    sizeof(macBuf),
                    "%02X:%02X:%02X:%02X:%02X:%02X",
                    cur->PhysicalAddress[0],
                    cur->PhysicalAddress[1],
                    cur->PhysicalAddress[2],
                    cur->PhysicalAddress[3],
                    cur->PhysicalAddress[4],
                    cur->PhysicalAddress[5]);
                return macBuf;
            }
        }

        // Deterministic locally-administered MAC fallback from DeviceUUID
        const uint64_t h = Fnv1a64(fallbackSeed);
        char macBuf[32];
        std::snprintf(
            macBuf,
            sizeof(macBuf),
            "%02X:%02X:%02X:%02X:%02X:%02X",
            static_cast<unsigned>((h & 0xFE) | 0x02),
            static_cast<unsigned>((h >> 8) & 0xFF),
            static_cast<unsigned>((h >> 16) & 0xFF),
            static_cast<unsigned>((h >> 24) & 0xFF),
            static_cast<unsigned>((h >> 32) & 0xFF),
            static_cast<unsigned>((h >> 40) & 0xFF));
        return macBuf;
    }

    static std::string deriveDeviceIMEI(const std::string& uuid) {
        const uint64_t h = Fnv1a64("imei:" + uuid);
        const uint64_t num = (h % 900000000000000ULL) + 100000000000000ULL;
        return std::to_string(num);
    }

    static std::string resolveOSVersion() {
        using RtlGetVersionFn = LONG(WINAPI*)(OSVERSIONINFOW*);
        HMODULE hNtdll = GetModuleHandleW(L"ntdll.dll");
        if (hNtdll) {
            auto rtlGetVersion = reinterpret_cast<RtlGetVersionFn>(
                GetProcAddress(hNtdll, "RtlGetVersion"));
            if (rtlGetVersion) {
                OSVERSIONINFOW vi{};
                vi.dwOSVersionInfoSize = sizeof(vi);
                if (rtlGetVersion(&vi) == 0) {
                    char buf[64];
                    std::snprintf(
                        buf,
                        sizeof(buf),
                        "%lu.%lu.%lu",
                        static_cast<unsigned long>(vi.dwMajorVersion),
                        static_cast<unsigned long>(vi.dwMinorVersion),
                        static_cast<unsigned long>(vi.dwBuildNumber));
                    return buf;
                }
            }
        }

        const std::string build = ReadRegistryStringW(
            HKEY_LOCAL_MACHINE,
            L"SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion",
            L"CurrentBuildNumber",
            KEY_WOW64_64KEY);
        if (!build.empty()) {
            return "10.0." + build;
        }
        return "10.0.0";
    }

    void loadPersistedSession() {
        const auto sessionPath = std::filesystem::path(Utf8ToWide(m_writableRoot + "session.json"));
        std::ifstream in(sessionPath);
        if (!in) return;
        std::ostringstream ss;
        ss << in.rdbuf();
        const std::string raw = ss.str();
        const std::string token = ExtractJsonString(raw, "token");
        const std::string userId = ExtractJsonString(raw, "userId");
        if (!token.empty()) {
            std::lock_guard<std::mutex> lock(m_sessionMutex);
            m_sessionToken = token;
            m_userId = userId.empty() ? token : userId;
        }
    }

    void savePersistedSession(const std::string& userId, const std::string& token) {
        {
            std::lock_guard<std::mutex> lock(m_sessionMutex);
            m_userId = userId;
            m_sessionToken = token;
        }
        const auto sessionPath = std::filesystem::path(Utf8ToWide(m_writableRoot + "session.json"));
        std::ofstream out(sessionPath, std::ios::trunc);
        if (out) {
            out << "{\"userId\":\"" << JsonEscape(userId)
                << "\",\"token\":\"" << JsonEscape(token) << "\"}\n";
        }
    }

    std::string m_writableRoot;
    std::string m_otaOverlayPath;
    std::string m_deviceUUID;
    std::string m_deviceMAC;
    std::string m_deviceIMEI;
    std::string m_osVersion;

    std::mutex m_sessionMutex;
    std::string m_userId;
    std::string m_sessionToken;
    std::atomic<int> m_nextWebViewId{0};
    std::shared_ptr<std::atomic<bool>> m_alive{std::make_shared<std::atomic<bool>>(true)};
};

IPlatform* createPlatformInstance() {
    return new IPlatformWin32();
}

}  // namespace inuyasha

#endif  // defined(_WIN32)
