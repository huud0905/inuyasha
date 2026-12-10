#include "core/LuaCompatBindings.h"

#include "core/IPlatform.h"
#include "core/NativeNetBridge.h"
#include "core/OtaUpdater.h"
#include "core/Spine21Binding.h"

#include <algorithm>
#include <array>
#include <atomic>
#include <cerrno>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <limits>
#include <locale>
#include <mutex>
#include <sstream>
#include <string>
#include <string_view>
#include <thread>
#include <unordered_map>
#include <vector>

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif

extern "C" {
#include "lauxlib.h"
#include "lua.h"
#include "lualib.h"
}

#if __has_include("axmol.h")
#include "axmol.h"
#define INU_HAS_AXMOL 1
#else
#define INU_HAS_AXMOL 0
#endif

#if __has_include("tolua++.h")
#include "tolua++.h"
#define INU_HAS_TOLUA 1
#elif __has_include("tolua/tolua++.h")
#include "tolua/tolua++.h"
#define INU_HAS_TOLUA 1
#else
#define INU_HAS_TOLUA 0
#endif

namespace inuyasha {

namespace {

// ============================================================================
// Global runtime state
// ============================================================================
std::mutex g_platformSingletonMutex;
IPlatform* g_platformInstance = nullptr;

std::mutex g_lifecycleMutex;
lua_State* g_cachedLuaState = nullptr;
std::unordered_map<std::string, int> g_lifecycleHandlerRefs;

int g_nextWebViewId = 1;
std::atomic<int> g_graphicsQualityTier{2}; // 0 = low (30 FPS), 1 = medium (45 FPS), 2 = high (60 FPS)

class AsyncFileWriteQueue {
public:
    static AsyncFileWriteQueue& instance() {
        static AsyncFileWriteQueue q;
        return q;
    }

    void enqueue(std::string path, std::string content) {
        if (path.empty()) return;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            if (m_shuttingDown) return;
            if (!m_workerStarted) {
                m_stop = false;
                m_workerStarted = true;
                try {
                    m_worker = std::thread([this]() { workerLoop(); });
                } catch (...) {
                    m_workerStarted = false;
                    // Fall back to best-effort inline write if OS denies spawning thread
                    writeAtomic(path, content);
                    return;
                }
            }
            m_pending[std::move(path)] = std::move(content);
        }
        m_cv.notify_one();
    }

    void flushSync() {
        std::unordered_map<std::string, std::string> batch;
        {
            std::unique_lock<std::mutex> lock(m_mutex);
            m_doneCv.wait_for(lock, std::chrono::milliseconds(250),
                              [this]() { return m_pending.empty() && !m_writing; });
            batch.swap(m_pending);
        }
        for (const auto& [path, data] : batch) {
            writeAtomic(path, data);
        }
    }

    void shutdown() {
        std::thread workerToJoin;
        {
            std::lock_guard<std::mutex> lock(m_mutex);
            m_shuttingDown = true;
            if (!m_workerStarted) return;
            m_stop = true;
            workerToJoin = std::move(m_worker);
            m_workerStarted = false;
        }
        m_cv.notify_all();
        if (workerToJoin.joinable()) {
            workerToJoin.join();
        }
    }

    ~AsyncFileWriteQueue() {
        shutdown();
    }

private:
    AsyncFileWriteQueue() = default;

    static void writeAtomic(const std::string& targetPath, const std::string& data) noexcept {
        try {
            std::error_code ec;
            const auto dst = std::filesystem::u8path(targetPath);
            const auto parent = dst.parent_path();
            if (!parent.empty()) {
                std::filesystem::create_directories(parent, ec);
            }
            const auto tmp = std::filesystem::u8path(targetPath + ".tmp");
            {
                std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
                if (!out.is_open()) return;
                if (!data.empty()) {
                    out.write(data.data(), static_cast<std::streamsize>(data.size()));
                }
                out.flush();
                if (!out.good()) {
                    out.close();
                    std::filesystem::remove(tmp, ec);
                    return;
                }
            }
#ifdef _WIN32
            if (!MoveFileExW(tmp.c_str(), dst.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
                std::error_code rmEc;
                std::filesystem::remove(tmp, rmEc);
            }
#else
            std::filesystem::rename(tmp, dst, ec);
            if (ec) {
                std::error_code rmEc;
                std::filesystem::remove(tmp, rmEc);
            }
#endif
        } catch (...) {
        }
    }

    void workerLoop() {
        while (true) {
            std::unordered_map<std::string, std::string> batch;
            {
                std::unique_lock<std::mutex> lock(m_mutex);
                m_cv.wait(lock, [this]() { return m_stop || !m_pending.empty(); });
                if (m_stop && m_pending.empty()) {
                    break;
                }
                batch.swap(m_pending);
                m_writing = true;
            }
            for (const auto& [path, data] : batch) {
                writeAtomic(path, data);
            }
            {
                std::lock_guard<std::mutex> lock(m_mutex);
                m_writing = false;
            }
            m_doneCv.notify_all();
        }
    }

    std::mutex m_mutex;
    std::condition_variable m_cv;
    std::condition_variable m_doneCv;
    std::unordered_map<std::string, std::string> m_pending;
    std::thread m_worker;
    bool m_workerStarted = false;
    bool m_shuttingDown = false;
    bool m_stop = false;
    bool m_writing = false;
};

void logNative(const std::string& msg) {
#if INU_HAS_AXMOL
    AXLOGI("[InuYashaNative] {}", msg);
#else
    std::fprintf(stderr, "[InuYashaNative] %s\n", msg.c_str());
#endif
}

std::string trimWhitespace(const std::string& input) {
    size_t start = 0;
    while (start < input.size() &&
           (input[start] == ' ' || input[start] == '\t' || input[start] == '\r' || input[start] == '\n')) {
        ++start;
    }
    size_t end = input.size();
    while (end > start &&
           (input[end - 1] == ' ' || input[end - 1] == '\t' || input[end - 1] == '\r' || input[end - 1] == '\n')) {
        --end;
    }
    return input.substr(start, end - start);
}

std::string normalizeDirTrailingSlash(std::string path) {
    std::replace(path.begin(), path.end(), '\\', '/');
    if (!path.empty() && path.back() != '/') {
        path.push_back('/');
    }
    return path;
}

// ============================================================================
// RFC 1321 MD5 implementation (zero external dependencies)
// ============================================================================
struct Md5Context {
    uint32_t state[4];
    uint64_t bitCount;
    uint8_t buffer[64];

    Md5Context() {
        state[0] = 0x67452301u;
        state[1] = 0xefcdab89u;
        state[2] = 0x98badcfeu;
        state[3] = 0x10325476u;
        bitCount = 0;
        std::memset(buffer, 0, sizeof(buffer));
    }

    static inline uint32_t rotl(uint32_t x, uint32_t n) {
        return (x << n) | (x >> (32u - n));
    }

    void transform(const uint8_t block[64]) {
        static constexpr uint32_t kS[64] = {
            7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
            5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
            4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
            6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
        };
        static constexpr uint32_t kK[64] = {
            0xd76aa478u, 0xe8c7b756u, 0x242070dbu, 0xc1bdceeeu,
            0xf57c0fafu, 0x4787c62au, 0xa8304613u, 0xfd469501u,
            0x698098d8u, 0x8b44f7afu, 0xffff5bb1u, 0x895cd7beu,
            0x6b901122u, 0xfd987193u, 0xa679438eu, 0x49b40821u,
            0xf61e2562u, 0xc040b340u, 0x265e5a51u, 0xe9b6c7aau,
            0xd62f105du, 0x02441453u, 0xd8a1e681u, 0xe7d3fbc8u,
            0x21e1cde6u, 0xc33707d6u, 0xf4d50d87u, 0x455a14edu,
            0xa9e3e905u, 0xfcefa3f8u, 0x676f02d9u, 0x8d2a4c8au,
            0xfffa3942u, 0x8771f681u, 0x6d9d6122u, 0xfde5380cu,
            0xa4beea44u, 0x4bdecfa9u, 0xf6bb4b60u, 0xbebfbc70u,
            0x289b7ec6u, 0xeaa127fau, 0xd4ef3085u, 0x04881d05u,
            0xd9d4d039u, 0xe6db99e5u, 0x1fa27cf8u, 0xc4ac5665u,
            0xf4292244u, 0x432aff97u, 0xab9423a7u, 0xfc93a039u,
            0x655b59c3u, 0x8f0ccc92u, 0xffeff47du, 0x85845dd1u,
            0x6fa87e4fu, 0xfe2ce6e0u, 0xa3014314u, 0x4e0811a1u,
            0xf7537e82u, 0xbd3af235u, 0x2ad7d2bbu, 0xeb86d391u
        };

        uint32_t M[16];
        for (int i = 0; i < 16; ++i) {
            M[i] = static_cast<uint32_t>(block[i * 4]) |
                   (static_cast<uint32_t>(block[i * 4 + 1]) << 8u) |
                   (static_cast<uint32_t>(block[i * 4 + 2]) << 16u) |
                   (static_cast<uint32_t>(block[i * 4 + 3]) << 24u);
        }

        uint32_t A = state[0];
        uint32_t B = state[1];
        uint32_t C = state[2];
        uint32_t D = state[3];

        for (uint32_t i = 0; i < 64; ++i) {
            uint32_t F = 0;
            uint32_t g = 0;
            if (i < 16) {
                F = (B & C) | ((~B) & D);
                g = i;
            } else if (i < 32) {
                F = (D & B) | ((~D) & C);
                g = (5u * i + 1u) % 16u;
            } else if (i < 48) {
                F = B ^ C ^ D;
                g = (3u * i + 5u) % 16u;
            } else {
                F = C ^ (B | (~D));
                g = (7u * i) % 16u;
            }
            const uint32_t tmp = D;
            D = C;
            C = B;
            B = B + rotl(A + F + kK[i] + M[g], kS[i]);
            A = tmp;
        }

        state[0] += A;
        state[1] += B;
        state[2] += C;
        state[3] += D;
    }

    void update(const uint8_t* data, size_t len) {
        size_t idx = static_cast<size_t>((bitCount >> 3u) & 63u);
        bitCount += static_cast<uint64_t>(len) << 3u;
        const size_t partLen = 64u - idx;
        size_t i = 0;

        if (len >= partLen) {
            std::memcpy(buffer + idx, data, partLen);
            transform(buffer);
            for (i = partLen; i + 63u < len; i += 64u) {
                transform(data + i);
            }
            idx = 0;
        }
        if (i < len) {
            std::memcpy(buffer + idx, data + i, len - i);
        }
    }

    void finalize(uint8_t digest[16]) {
        uint8_t bits[8];
        for (int i = 0; i < 8; ++i) {
            bits[i] = static_cast<uint8_t>((bitCount >> (i * 8)) & 0xffu);
        }
        const size_t idx = static_cast<size_t>((bitCount >> 3u) & 63u);
        const size_t padLen = (idx < 56u) ? (56u - idx) : (120u - idx);
        uint8_t padding[64] = {0x80u};
        update(padding, padLen);
        update(bits, 8);

        for (int i = 0; i < 4; ++i) {
            digest[i * 4 + 0] = static_cast<uint8_t>(state[i] & 0xffu);
            digest[i * 4 + 1] = static_cast<uint8_t>((state[i] >> 8u) & 0xffu);
            digest[i * 4 + 2] = static_cast<uint8_t>((state[i] >> 16u) & 0xffu);
            digest[i * 4 + 3] = static_cast<uint8_t>((state[i] >> 24u) & 0xffu);
        }
    }
};

// ============================================================================
// RFC 8259 JSON encoder / decoder fallback for `cjson`
// ============================================================================
class LuaJsonParser {
public:
    LuaJsonParser(lua_State* L, const char* data, size_t len)
        : m_L(L), m_data(data), m_len(len), m_pos(0) {}

    bool parse() {
        skipWs();
        if (!parseValue(0)) {
            return false;
        }
        skipWs();
        return m_pos == m_len;
    }

    const std::string& error() const { return m_error; }

private:
    lua_State* m_L;
    const char* m_data;
    size_t m_len;
    size_t m_pos;
    std::string m_error;

    void skipWs() {
        while (m_pos < m_len) {
            const char c = m_data[m_pos];
            if (c == ' ' || c == '\t' || c == '\r' || c == '\n') {
                ++m_pos;
            } else {
                break;
            }
        }
    }

    bool parseValue(int depth) {
        if (depth > 128) {
            m_error = "JSON nesting too deep";
            return false;
        }
        if (!lua_checkstack(m_L, 8)) {
            m_error = "Lua stack overflow";
            return false;
        }
        skipWs();
        if (m_pos >= m_len) {
            m_error = "Unexpected end of JSON";
            return false;
        }
        const char c = m_data[m_pos];
        if (c == '{') return parseObject(depth + 1);
        if (c == '[') return parseArray(depth + 1);
        if (c == '"') {
            std::string s;
            if (!parseString(s)) return false;
            lua_pushlstring(m_L, s.data(), s.size());
            return true;
        }
        if (c == 't' && m_pos + 4 <= m_len && std::memcmp(m_data + m_pos, "true", 4) == 0) {
            m_pos += 4;
            lua_pushboolean(m_L, 1);
            return true;
        }
        if (c == 'f' && m_pos + 5 <= m_len && std::memcmp(m_data + m_pos, "false", 5) == 0) {
            m_pos += 5;
            lua_pushboolean(m_L, 0);
            return true;
        }
        if (c == 'n' && m_pos + 4 <= m_len && std::memcmp(m_data + m_pos, "null", 4) == 0) {
            m_pos += 4;
            lua_pushnil(m_L);
            return true;
        }
        if (c == '-' || (c >= '0' && c <= '9')) {
            return parseNumber();
        }
        m_error = std::string("Unexpected character: ") + c;
        return false;
    }

    static void appendUtf8(std::string& out, uint32_t cp) {
        if (cp <= 0x7Fu) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7FFu) {
            out.push_back(static_cast<char>(0xC0u | (cp >> 6u)));
            out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
        } else if (cp <= 0xFFFFu) {
            out.push_back(static_cast<char>(0xE0u | (cp >> 12u)));
            out.push_back(static_cast<char>(0x80u | ((cp >> 6u) & 0x3Fu)));
            out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
        } else if (cp <= 0x10FFFFu) {
            out.push_back(static_cast<char>(0xF0u | (cp >> 18u)));
            out.push_back(static_cast<char>(0x80u | ((cp >> 12u) & 0x3Fu)));
            out.push_back(static_cast<char>(0x80u | ((cp >> 6u) & 0x3Fu)));
            out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
        }
    }

    bool parseHex4(uint32_t& outVal) {
        if (m_pos + 4 > m_len) {
            m_error = "Truncated \\u escape";
            return false;
        }
        uint32_t v = 0;
        for (int i = 0; i < 4; ++i) {
            const char c = m_data[m_pos++];
            v <<= 4u;
            if (c >= '0' && c <= '9') v |= static_cast<uint32_t>(c - '0');
            else if (c >= 'a' && c <= 'f') v |= static_cast<uint32_t>(10 + c - 'a');
            else if (c >= 'A' && c <= 'F') v |= static_cast<uint32_t>(10 + c - 'A');
            else {
                m_error = "Invalid hex digit in \\u escape";
                return false;
            }
        }
        outVal = v;
        return true;
    }

    bool parseString(std::string& out) {
        if (m_pos >= m_len || m_data[m_pos] != '"') {
            m_error = "Expected '\"'";
            return false;
        }
        ++m_pos;
        out.clear();
        while (m_pos < m_len) {
            const char c = m_data[m_pos++];
            if (c == '"') {
                return true;
            }
            if (c == '\\') {
                if (m_pos >= m_len) {
                    m_error = "Unterminated escape";
                    return false;
                }
                const char esc = m_data[m_pos++];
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
                        uint32_t cp = 0;
                        if (!parseHex4(cp)) return false;
                        if (cp >= 0xD800u && cp <= 0xDBFFu &&
                            m_pos + 2 <= m_len && m_data[m_pos] == '\\' && m_data[m_pos + 1] == 'u') {
                            m_pos += 2;
                            uint32_t low = 0;
                            if (!parseHex4(low)) return false;
                            if (low >= 0xDC00u && low <= 0xDFFFu) {
                                cp = 0x10000u + (((cp - 0xD800u) << 10u) | (low - 0xDC00u));
                            }
                        }
                        appendUtf8(out, cp);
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
        m_error = "Unterminated string";
        return false;
    }

    bool parseNumber() {
        const size_t start = m_pos;
        if (m_data[m_pos] == '-') ++m_pos;
        if (m_pos >= m_len || m_data[m_pos] < '0' || m_data[m_pos] > '9') {
            m_error = "Invalid number";
            return false;
        }
        while (m_pos < m_len && m_data[m_pos] >= '0' && m_data[m_pos] <= '9') ++m_pos;

        bool isIntegerToken = true;
        if (m_pos < m_len && m_data[m_pos] == '.') {
            isIntegerToken = false;
            ++m_pos;
            if (m_pos >= m_len || m_data[m_pos] < '0' || m_data[m_pos] > '9') {
                m_error = "Invalid number with trailing decimal point";
                return false;
            }
            while (m_pos < m_len && m_data[m_pos] >= '0' && m_data[m_pos] <= '9') ++m_pos;
        }
        if (m_pos < m_len && (m_data[m_pos] == 'e' || m_data[m_pos] == 'E')) {
            isIntegerToken = false;
            ++m_pos;
            if (m_pos < m_len && (m_data[m_pos] == '+' || m_data[m_pos] == '-')) ++m_pos;
            if (m_pos >= m_len || m_data[m_pos] < '0' || m_data[m_pos] > '9') {
                m_error = "Invalid number with truncated exponent";
                return false;
            }
            while (m_pos < m_len && m_data[m_pos] >= '0' && m_data[m_pos] <= '9') ++m_pos;
        }

        std::string token(m_data + start, m_pos - start);
        if (isIntegerToken) {
            char* endInt = nullptr;
            errno = 0;
            const long long iv = std::strtoll(token.c_str(), &endInt, 10);
            if (errno == 0 && endInt == token.c_str() + token.size() &&
                iv >= static_cast<long long>((std::numeric_limits<lua_Integer>::min)()) &&
                iv <= static_cast<long long>((std::numeric_limits<lua_Integer>::max)())) {
                lua_pushinteger(m_L, static_cast<lua_Integer>(iv));
                return true;
            }
        }

        char* endPtr = nullptr;
        const double val = std::strtod(token.c_str(), &endPtr);
        if (endPtr == token.c_str() || !std::isfinite(val)) {
            m_error = "Invalid number";
            return false;
        }
        lua_pushnumber(m_L, static_cast<lua_Number>(val));
        return true;
    }

    bool parseArray(int depth) {
        ++m_pos;  // skip '['
        lua_newtable(m_L);
        skipWs();
        if (m_pos < m_len && m_data[m_pos] == ']') {
            ++m_pos;
            return true;
        }
        int idx = 1;
        while (m_pos < m_len) {
            if (!parseValue(depth)) {
                lua_pop(m_L, 1);
                return false;
            }
            lua_rawseti(m_L, -2, idx++);
            skipWs();
            if (m_pos < m_len && m_data[m_pos] == ',') {
                ++m_pos;
                skipWs();
                continue;
            }
            if (m_pos < m_len && m_data[m_pos] == ']') {
                ++m_pos;
                return true;
            }
            m_error = "Expected ',' or ']' in JSON array";
            lua_pop(m_L, 1);
            return false;
        }
        m_error = "Unterminated JSON array";
        lua_pop(m_L, 1);
        return false;
    }

    bool parseObject(int depth) {
        ++m_pos;  // skip '{'
        lua_newtable(m_L);
        skipWs();
        if (m_pos < m_len && m_data[m_pos] == '}') {
            ++m_pos;
            return true;
        }
        while (m_pos < m_len) {
            skipWs();
            std::string key;
            if (!parseString(key)) {
                lua_pop(m_L, 1);
                return false;
            }
            skipWs();
            if (m_pos >= m_len || m_data[m_pos] != ':') {
                m_error = "Expected ':' after JSON key";
                lua_pop(m_L, 1);
                return false;
            }
            ++m_pos;
            lua_pushlstring(m_L, key.data(), key.size());
            if (!parseValue(depth)) {
                lua_pop(m_L, 2);
                return false;
            }
            lua_rawset(m_L, -3);
            skipWs();
            if (m_pos < m_len && m_data[m_pos] == ',') {
                ++m_pos;
                skipWs();
                continue;
            }
            if (m_pos < m_len && m_data[m_pos] == '}') {
                ++m_pos;
                return true;
            }
            m_error = "Expected ',' or '}' in JSON object";
            lua_pop(m_L, 1);
            return false;
        }
        m_error = "Unterminated JSON object";
        lua_pop(m_L, 1);
        return false;
    }
};

void jsonEscapeString(std::string& out, const char* data, size_t len) {
    out.push_back('"');
    for (size_t i = 0; i < len; ++i) {
        const unsigned char c = static_cast<unsigned char>(data[i]);
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20u) {
                    char buf[8];
                    std::snprintf(buf, sizeof(buf), "\\u%04x", static_cast<unsigned int>(c));
                    out += buf;
                } else {
                    out.push_back(static_cast<char>(c));
                }
                break;
        }
    }
    out.push_back('"');
}

void luaEncodeJsonValue(lua_State* L, int idx, std::string& out, int depth) {
    if (depth > 64 || !lua_checkstack(L, 8)) {
        out += "null";
        return;
    }
    if (idx < 0) {
        idx = lua_gettop(L) + idx + 1;
    }
    const int t = lua_type(L, idx);
    switch (t) {
        case LUA_TNIL:
            out += "null";
            return;
        case LUA_TBOOLEAN:
            out += lua_toboolean(L, idx) ? "true" : "false";
            return;
        case LUA_TNUMBER: {
            if (lua_isinteger(L, idx)) {
                char ibuf[64];
                std::snprintf(ibuf, sizeof(ibuf), "%lld", static_cast<long long>(lua_tointeger(L, idx)));
                out += ibuf;
                return;
            }
            const double num = static_cast<double>(lua_tonumber(L, idx));
            if (!std::isfinite(num)) {
                out += "null";
                return;
            }
            char buf[64];
            if (std::floor(num) == num && std::fabs(num) < 9007199254740992.0) {
                std::snprintf(buf, sizeof(buf), "%.0f", num);
            } else {
                std::snprintf(buf, sizeof(buf), "%.14g", num);
            }
            out += buf;
            return;
        }
        case LUA_TSTRING: {
            size_t len = 0;
            const char* s = lua_tolstring(L, idx, &len);
            jsonEscapeString(out, s ? s : "", len);
            return;
        }
        case LUA_TTABLE: {
            // Detect dense 1-based array vs object
            bool isArray = true;
            int maxIndex = 0;
            int count = 0;
            lua_pushnil(L);
            while (lua_next(L, idx) != 0) {
                ++count;
                if (lua_type(L, -2) == LUA_TNUMBER) {
                    const double k = static_cast<double>(lua_tonumber(L, -2));
                    if (k >= 1.0 && std::floor(k) == k && k <= 10000000.0) {
                        if (static_cast<int>(k) > maxIndex) maxIndex = static_cast<int>(k);
                    } else {
                        isArray = false;
                    }
                } else {
                    isArray = false;
                }
                lua_pop(L, 1);
            }
            if (count == 0) {
                out += "{}";
                return;
            }
            if (isArray && maxIndex == count) {
                out.push_back('[');
                for (int i = 1; i <= maxIndex; ++i) {
                    if (i > 1) out.push_back(',');
                    lua_rawgeti(L, idx, i);
                    luaEncodeJsonValue(L, -1, out, depth + 1);
                    lua_pop(L, 1);
                }
                out.push_back(']');
            } else {
                out.push_back('{');
                bool first = true;
                lua_pushnil(L);
                while (lua_next(L, idx) != 0) {
                    const int keyType = lua_type(L, -2);
                    const int valType = lua_type(L, -1);
                    if ((keyType == LUA_TSTRING || keyType == LUA_TNUMBER) &&
                        valType != LUA_TFUNCTION && valType != LUA_TUSERDATA && valType != LUA_TTHREAD) {
                        if (!first) out.push_back(',');
                        first = false;
                        if (keyType == LUA_TSTRING) {
                            size_t klen = 0;
                            const char* ks = lua_tolstring(L, -2, &klen);
                            jsonEscapeString(out, ks ? ks : "", klen);
                        } else {
                            char kbuf[64];
                            if (lua_isinteger(L, -2)) {
                                std::snprintf(kbuf, sizeof(kbuf), "%lld", static_cast<long long>(lua_tointeger(L, -2)));
                            } else {
                                const double kn = static_cast<double>(lua_tonumber(L, -2));
                                if (std::floor(kn) == kn && std::fabs(kn) < 9007199254740992.0) {
                                    std::snprintf(kbuf, sizeof(kbuf), "%.0f", kn);
                                } else {
                                    std::snprintf(kbuf, sizeof(kbuf), "%.14g", kn);
                                }
                            }
                            jsonEscapeString(out, kbuf, std::strlen(kbuf));
                        }
                        out.push_back(':');
                        luaEncodeJsonValue(L, -1, out, depth + 1);
                    }
                    lua_pop(L, 1);
                }
                out.push_back('}');
            }
            return;
        }
        default:
            out += "null";
            return;
    }
}

int l_cjson_encode(lua_State* L) {
    std::string out;
    out.reserve(256);
    if (lua_gettop(L) < 1) {
        out = "null";
    } else {
        luaEncodeJsonValue(L, 1, out, 0);
    }
    lua_pushlstring(L, out.data(), out.size());
    return 1;
}

int l_cjson_decode(lua_State* L) {
    size_t len = 0;
    const char* str = luaL_optlstring(L, 1, "", &len);
    if (!str || len == 0) {
        lua_pushnil(L);
        return 1;
    }
    {
        LuaJsonParser parser(L, str, len);
        if (parser.parse()) {
            return 1;
        }
        const std::string errCopy = parser.error();
        lua_pushfstring(L, "cjson.decode failed: %s", errCopy.c_str());
    }
    return lua_error(L);
}

// ============================================================================
// Lua 32-bit `bit` library fallback (when running without LuaJIT built-in bit)
// ============================================================================
uint32_t toUint32Arg(lua_State* L, int idx) {
    return static_cast<uint32_t>(static_cast<int64_t>(luaL_checknumber(L, idx)));
}

int l_bit_tobit(lua_State* L) {
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(toUint32Arg(L, 1))));
    return 1;
}
int l_bit_bnot(lua_State* L) {
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(~toUint32Arg(L, 1))));
    return 1;
}
int l_bit_band(lua_State* L) {
    uint32_t r = toUint32Arg(L, 1);
    const int n = lua_gettop(L);
    for (int i = 2; i <= n; ++i) r &= toUint32Arg(L, i);
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(r)));
    return 1;
}
int l_bit_bor(lua_State* L) {
    uint32_t r = toUint32Arg(L, 1);
    const int n = lua_gettop(L);
    for (int i = 2; i <= n; ++i) r |= toUint32Arg(L, i);
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(r)));
    return 1;
}
int l_bit_bxor(lua_State* L) {
    uint32_t r = toUint32Arg(L, 1);
    const int n = lua_gettop(L);
    for (int i = 2; i <= n; ++i) r ^= toUint32Arg(L, i);
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(r)));
    return 1;
}
int l_bit_lshift(lua_State* L) {
    const uint32_t v = toUint32Arg(L, 1);
    const uint32_t n = toUint32Arg(L, 2) & 31u;
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(v << n)));
    return 1;
}
int l_bit_rshift(lua_State* L) {
    const uint32_t v = toUint32Arg(L, 1);
    const uint32_t n = toUint32Arg(L, 2) & 31u;
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(v >> n)));
    return 1;
}
int l_bit_arshift(lua_State* L) {
    const int32_t v = static_cast<int32_t>(toUint32Arg(L, 1));
    const uint32_t n = toUint32Arg(L, 2) & 31u;
    lua_pushnumber(L, static_cast<lua_Number>(v >> n));
    return 1;
}
int l_bit_rol(lua_State* L) {
    const uint32_t v = toUint32Arg(L, 1);
    const uint32_t n = toUint32Arg(L, 2) & 31u;
    const uint32_t r = (n == 0) ? v : ((v << n) | (v >> (32u - n)));
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(r)));
    return 1;
}
int l_bit_ror(lua_State* L) {
    const uint32_t v = toUint32Arg(L, 1);
    const uint32_t n = toUint32Arg(L, 2) & 31u;
    const uint32_t r = (n == 0) ? v : ((v >> n) | (v << (32u - n)));
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(r)));
    return 1;
}
int l_bit_bswap(lua_State* L) {
    const uint32_t v = toUint32Arg(L, 1);
    const uint32_t r = ((v & 0x000000FFu) << 24u) |
                       ((v & 0x0000FF00u) << 8u) |
                       ((v & 0x00FF0000u) >> 8u) |
                       ((v & 0xFF000000u) >> 24u);
    lua_pushnumber(L, static_cast<lua_Number>(static_cast<int32_t>(r)));
    return 1;
}
int l_bit_tohex(lua_State* L) {
    const uint32_t v = toUint32Arg(L, 1);
    int digits = static_cast<int>(luaL_optinteger(L, 2, 8));
    const bool upper = digits < 0;
    if (upper) digits = -digits;
    if (digits < 1) digits = 1;
    if (digits > 8) digits = 8;
    const char* hex = upper ? "0123456789ABCDEF" : "0123456789abcdef";
    char buf[16];
    for (int i = digits - 1; i >= 0; --i) {
        buf[i] = hex[(v >> ((digits - 1 - i) * 4)) & 0xFu];
    }
    lua_pushlstring(L, buf, static_cast<size_t>(digits));
    return 1;
}

// ============================================================================
// Crypto / MD5 / Base64 / Host utility Lua bindings
// ============================================================================
int l_md5_sumhexa(lua_State* L) {
    size_t len = 0;
    const char* s = luaL_optlstring(L, 1, "", &len);
    const std::string hex = md5Hex(reinterpret_cast<const uint8_t*>(s), len);
    lua_pushlstring(L, hex.data(), hex.size());
    return 1;
}

int l_md5_sum(lua_State* L) {
    size_t len = 0;
    const char* s = luaL_optlstring(L, 1, "", &len);
    const std::string raw = md5Raw(reinterpret_cast<const uint8_t*>(s), len);
    lua_pushlstring(L, raw.data(), raw.size());
    return 1;
}

int l_crypto_md5(lua_State* L) {
    size_t len = 0;
    const char* s = luaL_optlstring(L, 1, "", &len);
    const bool isRaw = lua_toboolean(L, 2) != 0;
    const std::string out = isRaw
        ? md5Raw(reinterpret_cast<const uint8_t*>(s), len)
        : md5Hex(reinterpret_cast<const uint8_t*>(s), len);
    lua_pushlstring(L, out.data(), out.size());
    return 1;
}

int l_b64_encode(lua_State* L) {
    size_t len = 0;
    const char* s = luaL_optlstring(L, 1, "", &len);
    const std::string out = base64Encode(reinterpret_cast<const uint8_t*>(s), len);
    lua_pushlstring(L, out.data(), out.size());
    return 1;
}

int l_b64_decode(lua_State* L) {
    size_t len = 0;
    const char* s = luaL_optlstring(L, 1, "", &len);
    const std::string out = base64Decode(std::string(s, len));
    lua_pushlstring(L, out.data(), out.size());
    return 1;
}

int l_host_now_ms(lua_State* L) {
    const auto now = std::chrono::system_clock::now().time_since_epoch();
    const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now).count();
    lua_pushnumber(L, static_cast<lua_Number>(ms));
    return 1;
}

int l_host_log(lua_State* L) {
    const int n = lua_gettop(L);
    std::string combined;
    for (int i = 1; i <= n; ++i) {
        if (i > 1) combined.push_back(' ');
        size_t len = 0;
        const char* s = lua_tolstring(L, i, &len);
        if (s) {
            combined.append(s, len);
        } else {
            combined += luaL_typename(L, i);
        }
    }
    logNative(combined);
    return 0;
}

// ============================================================================
// IPlatform Lua bridge
// ============================================================================
// Helper to safely invoke a Lua callback ref on the main thread and unref it
IPlatform::PlatformCallback makeLuaCallbackBridge(lua_State* L, int argIndex) {
    if (!lua_isfunction(L, argIndex)) {
        return nullptr;
    }
    lua_pushvalue(L, argIndex);
    const int fnRef = luaL_ref(L, LUA_REGISTRYINDEX);
    return [fnRef](const std::string& result) {
        IPlatform::getInstance()->enqueueMainThreadCallback([fnRef, result]() {
            lua_State* state = nullptr;
            {
                std::lock_guard<std::mutex> lk(g_lifecycleMutex);
                state = g_cachedLuaState;
            }
            if (!state) return;
            lua_rawgeti(state, LUA_REGISTRYINDEX, fnRef);
            luaL_unref(state, LUA_REGISTRYINDEX, fnRef);
            if (!lua_isfunction(state, -1)) {
                lua_pop(state, 1);
                return;
            }
            lua_pushlstring(state, result.data(), result.size());
            if (lua_pcall(state, 1, 0, 0) != 0) {
                const char* err = lua_tostring(state, -1);
                logNative(std::string("[IPlatform callback error] ") + (err ? err : "unknown"));
                lua_pop(state, 1);
            }
        });
    };
}

int l_iplatform_getInstance(lua_State* L) {
    lua_getglobal(L, "IPlatform");
    return 1;
}

int l_iplatform_getConfigItem(lua_State* L) {
    const char* key = luaL_optstring(L, 2, "");
    const std::string val = IPlatform::getInstance()->getConfigItem(key ? key : "");
    lua_pushlstring(L, val.data(), val.size());
    return 1;
}

int l_iplatform_setConfigItems(lua_State* L) {
    const char* pairs = luaL_optstring(L, 2, "");
    IPlatform::getInstance()->setConfigItems(pairs ? pairs : "");
    return 0;
}

int l_iplatform_getWritableRootPath(lua_State* L) {
    const std::string p = IPlatform::getInstance()->getWritableRootPath();
    lua_pushlstring(L, p.data(), p.size());
    return 1;
}

int l_iplatform_getOtaOverlayPath(lua_State* L) {
    const std::string p = IPlatform::getInstance()->getOtaOverlayPath();
    lua_pushlstring(L, p.data(), p.size());
    return 1;
}

int l_iplatform_getBackendBaseUrl(lua_State* L) {
    const std::string u = IPlatform::getInstance()->getBackendBaseUrl();
    lua_pushlstring(L, u.data(), u.size());
    return 1;
}

int l_iplatform_getDeviceUUID(lua_State* L) {
    const std::string s = IPlatform::getInstance()->getDeviceUUID();
    lua_pushlstring(L, s.data(), s.size());
    return 1;
}

int l_iplatform_getDeviceMAC(lua_State* L) {
    const std::string s = IPlatform::getInstance()->getDeviceMAC();
    lua_pushlstring(L, s.data(), s.size());
    return 1;
}

int l_iplatform_getDeviceIMEI(lua_State* L) {
    const std::string s = IPlatform::getInstance()->getDeviceIMEI();
    lua_pushlstring(L, s.data(), s.size());
    return 1;
}

int l_iplatform_getOSType(lua_State* L) {
    const std::string s = IPlatform::getInstance()->getOSType();
    lua_pushlstring(L, s.data(), s.size());
    return 1;
}

int l_iplatform_getOSVersion(lua_State* L) {
    const std::string s = IPlatform::getInstance()->getOSVersion();
    lua_pushlstring(L, s.data(), s.size());
    return 1;
}

int l_iplatform_isLowMemory(lua_State* L) {
    lua_pushboolean(L, IPlatform::getInstance()->isLowMemory() ? 1 : 0);
    return 1;
}

int l_iplatform_onEnter(lua_State*) {
    IPlatform::getInstance()->onEnter();
    return 0;
}

int l_iplatform_onExit(lua_State*) {
    IPlatform::getInstance()->onExit();
    return 0;
}

int l_iplatform_destroy(lua_State*) {
    IPlatform::getInstance()->destroy();
    return 0;
}

int l_iplatform_dump(lua_State* L) {
    size_t len = 0;
    const char* msg = luaL_optlstring(L, 2, "", &len);
    IPlatform::getInstance()->dump(std::string(msg ? msg : "", len));
    return 0;
}

int l_iplatform_stepInfo(lua_State* L) {
    const char* step = luaL_optstring(L, 2, "");
    const char* subStep = luaL_optstring(L, 3, "");
    const char* extInfo = luaL_optstring(L, 4, "");
    IPlatform::getInstance()->stepInfo(step ? step : "", subStep ? subStep : "", extInfo ? extInfo : "");
    return 0;
}

int l_iplatform_cpInfo(lua_State* L) {
    size_t len = 0;
    const char* info = luaL_optlstring(L, 2, "", &len);
    IPlatform::getInstance()->cpInfo(std::string(info ? info : "", len));
    return 0;
}

int l_iplatform_advertise(lua_State*) {
    IPlatform::getInstance()->advertise();
    return 0;
}

int l_iplatform_login(lua_State* L) {
    auto cb = makeLuaCallbackBridge(L, 2);
    IPlatform::getInstance()->login(std::move(cb));
    return 0;
}

int l_iplatform_logout(lua_State*) {
    IPlatform::getInstance()->logout();
    return 0;
}

int l_iplatform_isRechargeSupported(lua_State* L) {
    lua_pushboolean(L, IPlatform::getInstance()->isRechargeSupported() ? 1 : 0);
    return 1;
}

int l_iplatform_rechargeBegin(lua_State*) {
    IPlatform::getInstance()->rechargeBegin();
    return 0;
}

int l_iplatform_recharge(lua_State* L) {
    size_t len = 0;
    const char* orderJson = luaL_optlstring(L, 2, "{}", &len);
    auto cb = makeLuaCallbackBridge(L, 3);
    IPlatform::getInstance()->recharge(std::string(orderJson ? orderJson : "{}", len), std::move(cb));
    return 0;
}

int l_iplatform_rechargeEnd(lua_State*) {
    IPlatform::getInstance()->rechargeEnd();
    return 0;
}

int l_iplatform_openUrl(lua_State* L) {
    const char* url = luaL_optstring(L, 2, "");
    lua_pushboolean(L, IPlatform::getInstance()->openUrl(url ? url : "") ? 1 : 0);
    return 1;
}

int l_iplatform_copyWords(lua_State* L) {
    size_t len = 0;
    const char* text = luaL_optlstring(L, 2, "", &len);
    lua_pushboolean(L, IPlatform::getInstance()->copyWords(std::string(text ? text : "", len)) ? 1 : 0);
    return 1;
}

int l_iplatform_openWebView(lua_State* L) {
    const float x = static_cast<float>(luaL_optnumber(L, 2, 0.0));
    const float y = static_cast<float>(luaL_optnumber(L, 3, 0.0));
    const float w = static_cast<float>(luaL_optnumber(L, 4, 0.0));
    const float h = static_cast<float>(luaL_optnumber(L, 5, 0.0));
    size_t len = 0;
    const char* content = luaL_optlstring(L, 6, "", &len);
    const int id = IPlatform::getInstance()->openWebView(
        x, y, w, h, std::string(content ? content : "", len));
    lua_pushinteger(L, id);
    return 1;
}

int l_iplatform_closeWebView(lua_State* L) {
    const int viewId = static_cast<int>(luaL_optinteger(L, 2, 0));
    IPlatform::getInstance()->closeWebView(viewId);
    return 0;
}

int l_iplatform_share(lua_State* L) {
    size_t len = 0;
    const char* contentJson = luaL_optlstring(L, 2, "{}", &len);
    auto cb = makeLuaCallbackBridge(L, 3);
    IPlatform::getInstance()->share(std::string(contentJson ? contentJson : "{}", len), std::move(cb));
    return 0;
}

int l_iplatform_sdkModuleOpt(lua_State* L) {
    const char* modName = luaL_optstring(L, 2, "");
    IPlatform::getInstance()->sdkModuleOpt(modName ? modName : "");
    return 0;
}

// ============================================================================
// MQHandlerHelper Lua bridge
// ============================================================================
int l_mqhandler_getInstance(lua_State* L) {
    lua_getglobal(L, "MQHandlerHelper");
    return 1;
}

int l_mqhandler_addEventHandler(lua_State* L) {
    const char* tag = luaL_optstring(L, 2, "LUASCRIPT");
    if (!lua_isfunction(L, 3)) {
        return 0;
    }
    lua_pushvalue(L, 3);
    const int ref = luaL_ref(L, LUA_REGISTRYINDEX);
    std::lock_guard<std::mutex> lk(g_lifecycleMutex);
    auto it = g_lifecycleHandlerRefs.find(tag);
    if (it != g_lifecycleHandlerRefs.end()) {
        luaL_unref(L, LUA_REGISTRYINDEX, it->second);
    }
    g_lifecycleHandlerRefs[tag] = ref;
    return 0;
}

int l_mqhandler_removeEventHandler(lua_State* L) {
    const char* tag = luaL_optstring(L, 2, "LUASCRIPT");
    std::lock_guard<std::mutex> lk(g_lifecycleMutex);
    auto it = g_lifecycleHandlerRefs.find(tag);
    if (it != g_lifecycleHandlerRefs.end()) {
        luaL_unref(L, LUA_REGISTRYINDEX, it->second);
        g_lifecycleHandlerRefs.erase(it);
    }
    return 0;
}

// ============================================================================
// Axmol 2.x GPU Greyscale shader bridge (`__native_set_node_gray`)
// ============================================================================
#if INU_HAS_AXMOL
void applyGrayStateRecursive(ax::Node* node, bool gray) {
    if (!node) return;
    if (auto* sprite = dynamic_cast<ax::Sprite*>(node)) {
#if __has_include("rhi/ProgramState.h")
        if (auto* pm = ax::ProgramManager::getInstance()) {
            const auto progType = gray
                ? ax::rhi::ProgramType::GRAY_SCALE
                : ax::rhi::ProgramType::POSITION_TEXTURE_COLOR;
            if (auto* prog = pm->getBuiltinProgram(progType)) {
                auto* state = new ax::ProgramState(prog);
                sprite->setProgramState(state);
                state->release();
            }
        }
#elif __has_include("renderer/backend/ProgramState.h")
        if (auto* pm = ax::ProgramManager::getInstance()) {
            const auto progType = gray
                ? ax::backend::ProgramType::GRAY_SCALE
                : ax::backend::ProgramType::POSITION_TEXTURE_COLOR;
            if (auto* prog = pm->getBuiltinProgram(progType)) {
                auto* state = new ax::backend::ProgramState(prog);
                sprite->setProgramState(state);
                state->release();
            }
        }
#else
        sprite->setColor(gray ? ax::Color3B(128, 128, 128) : ax::Color3B::WHITE);
#endif
    }
    for (auto* child : node->getChildren()) {
        applyGrayStateRecursive(child, gray);
    }
}
#endif

int l_native_set_node_gray(lua_State* L) {
    const bool gray = lua_toboolean(L, 2) != 0;
#if INU_HAS_AXMOL && INU_HAS_TOLUA
    if (lua_type(L, 1) == LUA_TUSERDATA) {
        tolua_Error ccErr{};
        tolua_Error axErr{};
        if (tolua_isusertype(L, 1, "cc.Node", 0, &ccErr) ||
            tolua_isusertype(L, 1, "ax.Node", 0, &axErr)) {
            auto* node = static_cast<ax::Node*>(tolua_tousertype(L, 1, nullptr));
            if (node) {
                applyGrayStateRecursive(node, gray);
                lua_pushboolean(L, 1);
                return 1;
            }
        }
    }
#else
    (void)gray;
#endif
    lua_pushboolean(L, 0);
    return 1;
}

// ============================================================================
// Axmol 2.x RenderView & Director C++->Lua bridge
// (Axmol 2.x Director.h marks getRenderView/setRenderView @lua NA, so Lua
//  cannot call sharedDirector:getOpenGLView() unless we bridge RenderView here.)
// ============================================================================
static void pushSizeTable(lua_State* L, float w, float h) {
    lua_newtable(L);
    lua_pushnumber(L, static_cast<lua_Number>(w));
    lua_setfield(L, -2, "width");
    lua_pushnumber(L, static_cast<lua_Number>(h));
    lua_setfield(L, -2, "height");
}

static void pushPointTable(lua_State* L, float x, float y) {
    lua_newtable(L);
    lua_pushnumber(L, static_cast<lua_Number>(x));
    lua_setfield(L, -2, "x");
    lua_pushnumber(L, static_cast<lua_Number>(y));
    lua_setfield(L, -2, "y");
}

int l_native_render_view_get_frame_size(lua_State* L) {
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        if (auto* rv = dir->getRenderView()) {
            const auto sz = rv->getFrameSize();
            pushSizeTable(L, sz.width, sz.height);
            return 1;
        }
        const auto ws = dir->getWinSize();
        pushSizeTable(L, ws.width, ws.height);
        return 1;
    }
#endif
    pushSizeTable(L, 1136.0f, 640.0f);
    return 1;
}

int l_native_render_view_get_design_size(lua_State* L) {
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        if (auto* rv = dir->getRenderView()) {
            const auto sz = rv->getDesignResolutionSize();
            pushSizeTable(L, sz.width, sz.height);
            return 1;
        }
        const auto ws = dir->getWinSize();
        pushSizeTable(L, ws.width, ws.height);
        return 1;
    }
#endif
    pushSizeTable(L, 1136.0f, 640.0f);
    return 1;
}

int l_native_render_view_set_design_size(lua_State* L) {
    const float w = static_cast<float>(luaL_optnumber(L, 1, 1136.0));
    const float h = static_cast<float>(luaL_optnumber(L, 2, 640.0));
    int policy = static_cast<int>(luaL_optinteger(L, 3, 1));
#if INU_HAS_AXMOL
    const bool validPolicy =
        policy >= static_cast<int>(::ResolutionPolicy::EXACT_FIT) &&
        policy <= static_cast<int>(::ResolutionPolicy::FIXED_WIDTH);
    if (w > 0.0f && h > 0.0f && validPolicy) {
        if (auto* dir = ax::Director::getInstance()) {
            if (auto* rv = dir->getRenderView()) {
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
                // Prevent NO_BORDER (1) from cropping top/bottom HUD when desktop window is maximized or resized.
                if (policy == static_cast<int>(::ResolutionPolicy::NO_BORDER)) {
                    const auto fs = rv->getFrameSize();
                    const float aspect = (fs.height > 0.0f) ? (fs.width / fs.height) : (w / h);
                    policy = (aspect >= 14.0f / 9.0f && aspect <= 24.0f / 9.0f)
                        ? static_cast<int>(::ResolutionPolicy::EXACT_FIT)
                        : static_cast<int>(::ResolutionPolicy::SHOW_ALL);
                }
#endif
                rv->setDesignResolutionSize(w, h, static_cast<::ResolutionPolicy>(policy));
                lua_pushboolean(L, 1);
                return 1;
            }
        }
    }
#else
    (void)w;
    (void)h;
    (void)policy;
#endif
    lua_pushboolean(L, 0);
    return 1;
}

int l_native_render_view_get_visible_size(lua_State* L) {
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        if (auto* rv = dir->getRenderView()) {
            const auto sz = rv->getVisibleSize();
            pushSizeTable(L, sz.width, sz.height);
            return 1;
        }
        const auto ws = dir->getVisibleSize();
        pushSizeTable(L, ws.width, ws.height);
        return 1;
    }
#endif
    pushSizeTable(L, 1136.0f, 640.0f);
    return 1;
}

int l_native_render_view_get_visible_origin(lua_State* L) {
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        if (auto* rv = dir->getRenderView()) {
            const auto pt = rv->getVisibleOrigin();
            pushPointTable(L, pt.x, pt.y);
            return 1;
        }
        const auto pt = dir->getVisibleOrigin();
        pushPointTable(L, pt.x, pt.y);
        return 1;
    }
#endif
    pushPointTable(L, 0.0f, 0.0f);
    return 1;
}

int l_native_render_view_get_scale(lua_State* L) {
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        if (auto* rv = dir->getRenderView()) {
            lua_pushnumber(L, static_cast<lua_Number>(rv->getScaleX()));
            lua_pushnumber(L, static_cast<lua_Number>(rv->getScaleY()));
            return 2;
        }
    }
#endif
    lua_pushnumber(L, 1.0);
    lua_pushnumber(L, 1.0);
    return 2;
}

int l_native_director_set_stats_display(lua_State* L) {
    const bool enabled = lua_toboolean(L, 1) != 0;
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        dir->setStatsDisplay(enabled);
    }
#else
    (void)enabled;
#endif
    return 0;
}

int l_native_director_get_safe_area_rect(lua_State* L) {
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        const auto r = dir->getSafeAreaRect();
        lua_newtable(L);
        lua_pushnumber(L, static_cast<lua_Number>(r.origin.x));
        lua_setfield(L, -2, "x");
        lua_pushnumber(L, static_cast<lua_Number>(r.origin.y));
        lua_setfield(L, -2, "y");
        lua_pushnumber(L, static_cast<lua_Number>(r.size.width));
        lua_setfield(L, -2, "width");
        lua_pushnumber(L, static_cast<lua_Number>(r.size.height));
        lua_setfield(L, -2, "height");
        return 1;
    }
#endif
    lua_newtable(L);
    lua_pushnumber(L, 0.0);
    lua_setfield(L, -2, "x");
    lua_pushnumber(L, 0.0);
    lua_setfield(L, -2, "y");
    lua_pushnumber(L, 1136.0);
    lua_setfield(L, -2, "width");
    lua_pushnumber(L, 640.0);
    lua_setfield(L, -2, "height");
    return 1;
}

int l_host_get_graphics_quality(lua_State* L) {
    const int tier = g_graphicsQualityTier.load(std::memory_order_relaxed);
    if (tier == 0) {
        lua_pushliteral(L, "low");
    } else if (tier == 1) {
        lua_pushliteral(L, "medium");
    } else if (tier == 3) {
        lua_pushliteral(L, "ultra");
    } else {
        lua_pushliteral(L, "high");
    }
    return 1;
}

int l_host_set_graphics_quality(lua_State* L) {
    const char* raw = luaL_optstring(L, 1, "high");
    std::string mode(raw ? raw : "high");
    std::transform(mode.begin(), mode.end(), mode.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });

    int tier = 2;
    double fps = 60.0;
    const char* norm = "high";
    if (mode == "low" || mode == "30" || mode == "0") {
        tier = 0;
        fps = 30.0;
        norm = "low";
    } else if (mode == "medium" || mode == "mid" || mode == "45" || mode == "1") {
        tier = 1;
        fps = 45.0;
        norm = "medium";
    } else if (mode == "ultra" || mode == "120" || mode == "3") {
        tier = 3;
        fps = 120.0;
        norm = "ultra";
    } else {
        tier = 2;
        fps = 60.0;
        norm = "high";
    }

    g_graphicsQualityTier.store(tier, std::memory_order_relaxed);
#if INU_HAS_AXMOL
    if (auto* dir = ax::Director::getInstance()) {
        dir->setAnimationInterval(1.0f / static_cast<float>(fps));
    }
#else
    (void)fps;
#endif
    lua_pushstring(L, norm);
    return 1;
}

int l_native_write_file_async(lua_State* L) {
    size_t pathLen = 0;
    const char* path = luaL_checklstring(L, 1, &pathLen);
    size_t dataLen = 0;
    const char* data = luaL_optlstring(L, 2, "", &dataLen);
    if (!path || pathLen == 0) {
        lua_pushboolean(L, 0);
        return 1;
    }
    AsyncFileWriteQueue::instance().enqueue(std::string(path, pathLen), std::string(data, dataLen));
    lua_pushboolean(L, 1);
    return 1;
}

// ============================================================================
// Lua bootstrap snippet installed after C functions are registered
// Wires: cc.GLProgram / cc.GLProgramCache greyscale compat, Node:setGray,
//        CommunicationDataEncodeClass, CZlibCompress, UnzipFile, LoadingWait,
//        launchStepInfo, Random, ByteToViewStr, json aliases.
// ============================================================================
constexpr const char* kLuaCompatBootstrap = R"LUA(
do
  -- Ensure global json table always uses 64-bit-integer-aware cjson
  if type(cjson) == "table" then
    _G.json = _G.json or {}
    _G.json.encode = cjson.encode
    _G.json.decode = cjson.decode
  end

  -- CommunicationDataEncodeClass compat (used by AccountManageEx / Login)
  if type(CommunicationDataEncodeClass) ~= "table" then
    CommunicationDataEncodeClass = {}
    CommunicationDataEncodeClass.__index = CommunicationDataEncodeClass
    function CommunicationDataEncodeClass:new()
      return setmetatable({ _key = "" }, self)
    end
    function CommunicationDataEncodeClass:SetKey(key)
      self._key = tostring(key or "")
    end
    function CommunicationDataEncodeClass:EncryptDataAndBase64(str, len)
      local s = tostring(str or "")
      if len and len > 0 then s = string.sub(s, 1, len) end
      return __host_b64_encode(s)
    end
    function CommunicationDataEncodeClass:DecryptDataWithBase64(str)
      local s = tostring(str or "")
      local trimmed = string.match(s, "^%s*(.-)%s*$") or ""
      if #trimmed >= 2 then
        local first = string.sub(trimmed, 1, 1)
        local last = string.sub(trimmed, -1)
        if (first == "{" and last == "}") or (first == "[" and last == "]") then
          return s
        end
      end
      return __host_b64_decode(s)
    end
  end

  -- CZlibCompress compat
  if type(CZlibCompress) ~= "table" then
    CZlibCompress = {}
    function CZlibCompress:compressFileAndBase64(path)
      if type(path) ~= "string" or path == "" then return "" end
      local f = io.open(path, "rb")
      if not f then return "" end
      local data = f:read("*a") or ""
      f:close()
      return __host_b64_encode(data)
    end
  end

  -- UnzipFile compat (native client uses differential OTA overlay instead of OBB zip)
  if type(UnzipFile) ~= "table" then
    UnzipFile = {}
    UnzipFile.__index = UnzipFile
    function UnzipFile:new(listener)
      local node = (cc and cc.Node and cc.Node.create) and cc.Node:create() or {}
      if type(node) == "table" then
        setmetatable(node, self)
      end
      node._listener = listener
      node.unzip = UnzipFile.unzip
      return node
    end
    function UnzipFile:unzip(src, dst)
      if type(self._listener) == "function" then
        pcall(self._listener, "unzipSuccess", 100, 100)
      end
    end
  end

  -- LoadingWait default stub (overridden once Common.LoadingWait is required)
  if type(LoadingWait) ~= "table" then
    LoadingWait = {}
    function LoadingWait:begin(...) end
    function LoadingWait:ends(...) end
  end

  -- Utility globals expected by original InuYasha Lua
  if type(launchStepInfo) ~= "function" then
    function launchStepInfo(step, subStep, extInfo)
      if IPlatform and IPlatform.getInstance then
        IPlatform:getInstance():stepInfo(tostring(step or ""), tostring(subStep or ""), tostring(extInfo or ""))
      end
    end
  end
  if type(Random) ~= "function" then
    function Random(minVal, maxVal)
      return math.random(tonumber(minVal) or 0, tonumber(maxVal) or 100)
    end
  end
  if type(ByteToViewStr) ~= "function" then
    function ByteToViewStr(bytes)
      local b = tonumber(bytes) or 0
      if b >= 1048576 then return string.format("%.2f MB", b / 1048576) end
      if b >= 1024 then return string.format("%.1f KB", b / 1024) end
      return string.format("%d B", b)
    end
  end

  -- Axmol 2.x cc.GLProgram / cc.GLProgramCache / Node:setGray greyscale compatibility
  cc = cc or {}
  if type(cc.GLProgram) ~= "table" then
    local _programs = {}
    local _defaultProg = { _name = "default", _isGray = false }
    local _progMt = {
      __index = {
        bindAttribLocation = function() end,
        link = function() return true end,
        updateUniforms = function() end,
        use = function() end,
        retain = function() end,
        release = function() end,
      }
    }
    local function _makeProgram(vert, frag)
      local f = tostring(frag or "")
      local isGray = (string.find(f, "0.299", 1, true) ~= nil) or (string.find(f, "gray", 1, true) ~= nil)
      return setmetatable({ _vert = vert, _frag = frag, _isGray = isGray }, _progMt)
    end
    cc.GLProgram = {
      create = function(a, b, c)
        if a == cc.GLProgram then return _makeProgram(b, c) end
        return _makeProgram(a, b)
      end,
      createWithByteArrays = function(a, b, c)
        if a == cc.GLProgram then return _makeProgram(b, c) end
        return _makeProgram(a, b)
      end,
      createWithFilenames = function(a, b, c)
        if a == cc.GLProgram then return _makeProgram(b, c) end
        return _makeProgram(a, b)
      end,
    }
    local _cacheInst = {
      getGLProgram = function(_, key) return _programs[key] end,
      addGLProgram = function(_, prog, key)
        if type(prog) == "table" then
          prog._name = key
          if type(key) == "string" and string.find(string.lower(key), "gray", 1, true) then
            prog._isGray = true
          end
        end
        _programs[key] = prog
      end,
    }
    cc.GLProgramCache = {
      getInstance = function() return _cacheInst end,
    }

    local function _patchNodeMeta(meta)
      if type(meta) ~= "table" then return end
      if type(meta.setGray) ~= "function" then
        function meta:setGray(enabled)
          local flag = (enabled == true)
          if type(__native_set_node_gray) == "function" then
            __native_set_node_gray(self, flag)
          end
          return self
        end
      end
      if type(meta.getGLProgram) ~= "function" then
        function meta:getGLProgram()
          return _defaultProg
        end
      end
      if type(meta.setGLProgram) ~= "function" then
        function meta:setGLProgram(prog)
          local isGray = (type(prog) == "table" and prog._isGray == true)
          if type(__native_set_node_gray) == "function" then
            __native_set_node_gray(self, isGray)
          end
          return self
        end
      end
      if type(meta.setGLProgramState) ~= "function" then
        function meta:setGLProgramState(st)
          if type(st) == "table" and type(st.getGLProgram) == "function" then
            return self:setGLProgram(st:getGLProgram())
          end
          return self
        end
      end
    end
    _patchNodeMeta(cc.Node)
    _patchNodeMeta(cc.Sprite)
    _patchNodeMeta(ax and ax.Node)
    _patchNodeMeta(ax and ax.Sprite)
  end
end
)LUA";

}  // namespace

// ============================================================================
// Pure C++ cryptographic & encoding utilities
// ============================================================================
std::string md5Raw(const uint8_t* data, size_t len) {
    Md5Context ctx;
    if (data && len > 0) {
        ctx.update(data, len);
    }
    uint8_t digest[16];
    ctx.finalize(digest);
    return std::string(reinterpret_cast<const char*>(digest), 16);
}

std::string md5Hex(const uint8_t* data, size_t len) {
    const std::string raw = md5Raw(data, len);
    static constexpr char kHex[] = "0123456789abcdef";
    std::string hex;
    hex.reserve(32);
    for (unsigned char b : raw) {
        hex.push_back(kHex[(b >> 4u) & 0x0Fu]);
        hex.push_back(kHex[b & 0x0Fu]);
    }
    return hex;
}

std::string base64Encode(const uint8_t* data, size_t len) {
    static constexpr char kTable[] =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    if (!data || len == 0) return {};
    std::string out;
    out.reserve(((len + 2u) / 3u) * 4u);
    for (size_t i = 0; i < len; i += 3u) {
        const uint32_t b0 = data[i];
        const uint32_t b1 = (i + 1u < len) ? data[i + 1u] : 0u;
        const uint32_t b2 = (i + 2u < len) ? data[i + 2u] : 0u;
        const uint32_t triple = (b0 << 16u) | (b1 << 8u) | b2;
        out.push_back(kTable[(triple >> 18u) & 0x3Fu]);
        out.push_back(kTable[(triple >> 12u) & 0x3Fu]);
        out.push_back((i + 1u < len) ? kTable[(triple >> 6u) & 0x3Fu] : '=');
        out.push_back((i + 2u < len) ? kTable[triple & 0x3Fu] : '=');
    }
    return out;
}

std::string base64Decode(const std::string& encoded) {
    static const std::array<int8_t, 256> kDecode = []() {
        std::array<int8_t, 256> tbl{};
        tbl.fill(-1);
        const char* chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for (int i = 0; i < 64; ++i) {
            tbl[static_cast<unsigned char>(chars[i])] = static_cast<int8_t>(i);
        }
        // URL-safe Base64 aliases
        tbl[static_cast<unsigned char>('-')] = 62;
        tbl[static_cast<unsigned char>('_')] = 63;
        return tbl;
    }();

    std::string out;
    out.reserve((encoded.size() * 3u) / 4u);
    uint32_t buf = 0;
    int bits = 0;
    for (unsigned char c : encoded) {
        if (c == '=') break;
        const int8_t val = kDecode[c];
        if (val < 0) continue;
        buf = (buf << 6u) | static_cast<uint32_t>(val);
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push_back(static_cast<char>((buf >> bits) & 0xFFu));
        }
    }
    return out;
}

// ============================================================================
// IPlatform base implementation
// ============================================================================
IPlatform* IPlatform::getInstance() {
    std::lock_guard<std::mutex> lk(g_platformSingletonMutex);
    if (!g_platformInstance) {
        g_platformInstance = createPlatformInstance();
    }
    return g_platformInstance;
}

void IPlatform::destroyInstance() {
    std::lock_guard<std::mutex> lk(g_platformSingletonMutex);
    delete g_platformInstance;
    g_platformInstance = nullptr;
}

IPlatform::IPlatform() {
    initDefaultConfig();
}

void IPlatform::initDefaultConfig() {
    std::lock_guard<std::mutex> lk(m_configMutex);
    m_config["Channel"] = "mqkk";
    m_config["Debug"] = "0";
    m_config["LogInfo"] = "0";
    m_config["GodModel"] = "0";
    m_config["PartnerID"] = "1";
    m_config["Version"] = "1";
    m_config["ClientVersion"] = "1.0.0";
    m_config["ProjectName"] = "Inuyasha";
    m_config["LoginKey"] = "1d7f0abf-7822-4c68-a18a-48522680cfdf";
    m_config["BackendBaseUrl"] = "https://inuyasha-server.onrender.com";
    m_config["ManageCenter"] = "https://inuyasha-server.onrender.com/api/serverlist";
    m_config["ReleaseDomain"] = "https://inuyasha-server.onrender.com/";
    m_config["DebugDomain"] = "https://inuyasha-server.onrender.com/";
    m_config["CanLogout"] = "true";
    m_config["UserCenter"] = "false";
    m_config["GameForum"] = "false";
    m_config["FangChenMi"] = "0";
    m_config["OldDevice"] = "0";
    m_config["ObbMain"] = "";
    m_config["LoginBackImage"] = "";
    m_config["LoginLogo"] = "";
    m_config["Product"] = "InuYashaNative";
    m_config["Model"] = "Desktop";
}

void IPlatform::setConfigValue(const std::string& key, const std::string& value) {
    std::lock_guard<std::mutex> lk(m_configMutex);
    m_config[key] = value;
}

std::string IPlatform::getConfigItem(const std::string& key) const {
    if (key == "OSVersion") {
        return getOSVersion();
    }
    std::lock_guard<std::mutex> lk(m_configMutex);
    auto it = m_config.find(key);
    return (it != m_config.end()) ? it->second : std::string();
}

void IPlatform::setConfigItems(const std::string& pipeSeparatedPairs) {
    std::lock_guard<std::mutex> lk(m_configMutex);
    size_t pos = 0;
    while (pos < pipeSeparatedPairs.size()) {
        size_t next = pipeSeparatedPairs.find('|', pos);
        if (next == std::string::npos) next = pipeSeparatedPairs.size();
        const std::string item = pipeSeparatedPairs.substr(pos, next - pos);
        const size_t eq = item.find('=');
        if (eq != std::string::npos) {
            const std::string k = trimWhitespace(item.substr(0, eq));
            const std::string v = trimWhitespace(item.substr(eq + 1));
            if (!k.empty()) {
                m_config[k] = v;
            }
        }
        pos = next + 1;
    }
}

std::string IPlatform::getOtaOverlayPath() const {
    return normalizeDirTrailingSlash(getWritableRootPath()) + "ota_overlay/";
}

std::string IPlatform::getBackendBaseUrl() const {
    const std::string configured = getConfigItem("BackendBaseUrl");
    if (!configured.empty()) return configured;
    return "https://inuyasha-server.onrender.com";
}

bool IPlatform::isLowMemory() const {
    return false;
}

void IPlatform::onEnter() {}
void IPlatform::onExit() {}
void IPlatform::destroy() {}

void IPlatform::dump(const std::string& message) {
    logNative(message);
}

void IPlatform::stepInfo(const std::string&, const std::string&, const std::string&) {}
void IPlatform::cpInfo(const std::string&) {}
void IPlatform::advertise() {}

void IPlatform::login(PlatformCallback callback) {
    if (callback) {
        enqueueMainThreadCallback([cb = std::move(callback)]() { cb("0"); });
    }
}

void IPlatform::logout() {}

bool IPlatform::isRechargeSupported() const {
    return true;
}

void IPlatform::rechargeBegin() {}

void IPlatform::recharge(const std::string& orderJson, PlatformCallback callback) {
    HttpRequestOptions opts;
    opts.method = "POST";
    opts.url = getBackendBaseUrl() + "/api/rpc";
    opts.body = orderJson;
    opts.headers["Content-Type"] = "application/json";
    NativeNetBridge::getInstance()->sendHttpRequest(
        opts,
        [cb = std::move(callback)](const HttpResponseData& resp) mutable {
            if (cb) {
                cb(resp.succeeded && resp.statusCode == 200 ? "0" : "Failed");
            }
        });
}

void IPlatform::rechargeEnd() {}

int IPlatform::openWebView(float, float, float, float, const std::string& urlOrHtml) {
    const int id = g_nextWebViewId++;
    if (urlOrHtml.rfind("http://", 0) == 0 || urlOrHtml.rfind("https://", 0) == 0) {
        openUrl(urlOrHtml);
    }
    return id;
}

void IPlatform::closeWebView(int) {}

void IPlatform::share(const std::string&, PlatformCallback callback) {
    if (callback) {
        enqueueMainThreadCallback(
            [cb = std::move(callback)]() { cb("{\"result\":\"success\",\"message\":0}"); });
    }
}

void IPlatform::sdkModuleOpt(const std::string& moduleName) {
    logNative("IPlatform::sdkModuleOpt(" + moduleName + ")");
}

void IPlatform::enqueueMainThreadCallback(std::function<void()> fn) {
    if (!fn) return;
    std::lock_guard<std::mutex> lk(m_callbackMutex);
    m_pendingCallbacks.push_back(std::move(fn));
}

void IPlatform::pumpMainThreadCallbacks() {
    std::vector<std::function<void()>> local;
    {
        std::lock_guard<std::mutex> lk(m_callbackMutex);
        if (m_pendingCallbacks.empty()) return;
        local.swap(m_pendingCallbacks);
    }
    for (auto& fn : local) {
        if (!fn) continue;
        try {
            fn();
        } catch (const std::exception& e) {
            logNative(std::string("[MainThreadCallback std::exception] ") + e.what());
        } catch (...) {
            logNative("[MainThreadCallback unknown exception]");
        }
    }
}

// ============================================================================
// Lifecycle dispatch to MQHandlerHelper Lua listeners
// ============================================================================
void dispatchLifecycleEvent(lua_State* L, const std::string& eventName) {
    if (!L) return;
    std::vector<int> refs;
    {
        std::lock_guard<std::mutex> lk(g_lifecycleMutex);
        refs.reserve(g_lifecycleHandlerRefs.size());
        for (const auto& kv : g_lifecycleHandlerRefs) {
            // ONLY dispatch app lifecycle events (applicationDidEnterBackground /
            // applicationWillEnterForeground / KeyBack) to the LUASCRIPT listener —
            // NEVER to LOGIN / LOGOUT / BINDING handlers!
            if (kv.first == "LUASCRIPT") {
                refs.push_back(kv.second);
            }
        }
    }
    for (int fnRef : refs) {
        lua_rawgeti(L, LUA_REGISTRYINDEX, fnRef);
        if (lua_isfunction(L, -1)) {
            lua_pushlstring(L, eventName.data(), eventName.size());
            if (lua_pcall(L, 1, 0, 0) != 0) {
                const char* err = lua_tostring(L, -1);
                logNative(std::string("[MQHandlerHelper error] ") + (err ? err : "unknown"));
                lua_pop(L, 1);
            }
        } else {
            lua_pop(L, 1);
        }
    }
}

void dispatchLifecycleEvent(const std::string& eventName) {
    lua_State* L = nullptr;
    {
        std::lock_guard<std::mutex> lk(g_lifecycleMutex);
        L = g_cachedLuaState;
    }
    dispatchLifecycleEvent(L, eventName);
}

void flushAsyncFileWrites() {
    AsyncFileWriteQueue::instance().flushSync();
}

int getNativeGraphicsQualityTier() {
    return g_graphicsQualityTier.load(std::memory_order_relaxed);
}

void shutdownLuaCompatBindings() {
    AsyncFileWriteQueue::instance().flushSync();
    AsyncFileWriteQueue::instance().shutdown();
    std::lock_guard<std::mutex> lk(g_lifecycleMutex);
    if (g_cachedLuaState) {
        for (const auto& kv : g_lifecycleHandlerRefs) {
            luaL_unref(g_cachedLuaState, LUA_REGISTRYINDEX, kv.second);
        }
    }
    g_lifecycleHandlerRefs.clear();
    g_cachedLuaState = nullptr;
}

// ============================================================================
// Registration helpers
// ============================================================================
namespace {

void registerPackageModule(lua_State* L, const char* modName, int tableIdx) {
    if (tableIdx < 0) tableIdx = lua_gettop(L) + tableIdx + 1;
    lua_getglobal(L, "package");
    if (lua_istable(L, -1)) {
        lua_getfield(L, -1, "loaded");
        if (lua_istable(L, -1)) {
            lua_pushvalue(L, tableIdx);
            lua_setfield(L, -2, modName);
        }
        lua_pop(L, 1);
    }
    lua_pop(L, 1);
}

void ensureCjson(lua_State* L) {
    // Reuse existing table if preloaded by Axmol, otherwise create a new one,
    // and ALWAYS install our 64-bit-integer-aware RFC 8259 encode/decode so
    // Lua 5.4 never turns integer DB IDs into "1.0" floats or loses 64-bit Gold precision.
    lua_getglobal(L, "cjson");
    if (!lua_istable(L, -1)) {
        lua_pop(L, 1);
        lua_getglobal(L, "require");
        bool gotTable = false;
        if (lua_isfunction(L, -1)) {
            lua_pushliteral(L, "cjson");
            if (lua_pcall(L, 1, 1, 0) == 0 && lua_istable(L, -1)) {
                gotTable = true;
            } else {
                lua_pop(L, 1);
            }
        } else {
            lua_pop(L, 1);
        }
        if (!gotTable) {
            lua_newtable(L);
        }
    }

    lua_pushcfunction(L, l_cjson_encode);
    lua_setfield(L, -2, "encode");
    lua_pushcfunction(L, l_cjson_decode);
    lua_setfield(L, -2, "decode");
    lua_getfield(L, -1, "null");
    if (lua_isnil(L, -1)) {
        lua_pop(L, 1);
        lua_pushlightuserdata(L, nullptr);
        lua_setfield(L, -2, "null");
    } else {
        lua_pop(L, 1);
    }
    registerPackageModule(L, "cjson", -1);
    lua_setglobal(L, "cjson");
}

void ensureBit(lua_State* L) {
    lua_getglobal(L, "bit");
    if (lua_istable(L, -1)) {
        registerPackageModule(L, "bit", -1);
        lua_pop(L, 1);
        return;
    }
    lua_pop(L, 1);

    lua_getglobal(L, "require");
    if (lua_isfunction(L, -1)) {
        lua_pushliteral(L, "bit");
        if (lua_pcall(L, 1, 1, 0) == 0 && lua_istable(L, -1)) {
            lua_pushvalue(L, -1);
            lua_setglobal(L, "bit");
            registerPackageModule(L, "bit", -1);
            lua_pop(L, 1);
            return;
        }
    }
    lua_pop(L, 1);

    static const luaL_Reg kBitFuncs[] = {
        {"tobit", l_bit_tobit},
        {"bnot", l_bit_bnot},
        {"band", l_bit_band},
        {"bor", l_bit_bor},
        {"bxor", l_bit_bxor},
        {"lshift", l_bit_lshift},
        {"rshift", l_bit_rshift},
        {"arshift", l_bit_arshift},
        {"rol", l_bit_rol},
        {"ror", l_bit_ror},
        {"bswap", l_bit_bswap},
        {"tohex", l_bit_tohex},
        {nullptr, nullptr}
    };
    lua_newtable(L);
    for (const luaL_Reg* r = kBitFuncs; r->name != nullptr; ++r) {
        lua_pushcfunction(L, r->func);
        lua_setfield(L, -2, r->name);
    }
    registerPackageModule(L, "bit", -1);
    lua_setglobal(L, "bit");
}

}  // namespace

int registerLuaCompatBindings(lua_State* L) {
    if (!L) return 0;

    {
        std::lock_guard<std::mutex> lk(g_lifecycleMutex);
        g_cachedLuaState = L;
    }

    // 1. Global host utilities
    lua_pushcfunction(L, l_md5_sumhexa);
    lua_setglobal(L, "__host_md5");
    lua_pushcfunction(L, l_b64_encode);
    lua_setglobal(L, "__host_b64_encode");
    lua_pushcfunction(L, l_b64_decode);
    lua_setglobal(L, "__host_b64_decode");
    lua_pushcfunction(L, l_host_now_ms);
    lua_setglobal(L, "__host_now_ms");
    lua_pushcfunction(L, l_host_log);
    lua_setglobal(L, "__host_log");
    lua_pushcfunction(L, l_native_set_node_gray);
    lua_setglobal(L, "__native_set_node_gray");
    lua_pushcfunction(L, l_native_render_view_get_frame_size);
    lua_setglobal(L, "__native_rv_get_frame_size");
    lua_pushcfunction(L, l_native_render_view_get_design_size);
    lua_setglobal(L, "__native_rv_get_design_size");
    lua_pushcfunction(L, l_native_render_view_set_design_size);
    lua_setglobal(L, "__native_rv_set_design_size");
    lua_pushcfunction(L, l_native_render_view_get_visible_size);
    lua_setglobal(L, "__native_rv_get_visible_size");
    lua_pushcfunction(L, l_native_render_view_get_visible_origin);
    lua_setglobal(L, "__native_rv_get_visible_origin");
    lua_pushcfunction(L, l_native_render_view_get_scale);
    lua_setglobal(L, "__native_rv_get_scale");
    lua_pushcfunction(L, l_native_director_set_stats_display);
    lua_setglobal(L, "__native_dir_set_stats");
    lua_pushcfunction(L, l_native_director_get_safe_area_rect);
    lua_setglobal(L, "__native_dir_get_safe_area_rect");
    lua_pushcfunction(L, l_host_get_graphics_quality);
    lua_setglobal(L, "__host_get_graphics_quality");
    lua_pushcfunction(L, l_host_set_graphics_quality);
    lua_setglobal(L, "__host_set_graphics_quality");
    lua_pushcfunction(L, l_native_write_file_async);
    lua_setglobal(L, "__native_write_file_async");

    // 2. MD5 / md5Core / crypto
    lua_newtable(L);
    lua_pushcfunction(L, l_md5_sumhexa);
    lua_setfield(L, -2, "sumhexa");
    lua_pushcfunction(L, l_md5_sum);
    lua_setfield(L, -2, "sum");
    lua_setglobal(L, "MD5");

    lua_newtable(L);
    lua_pushcfunction(L, l_md5_sum);
    lua_setfield(L, -2, "sum");
    lua_pushcfunction(L, l_md5_sumhexa);
    lua_setfield(L, -2, "sumhexa");
    registerPackageModule(L, "md5Core", -1);
    lua_setglobal(L, "md5Core");

    lua_newtable(L);
    lua_pushcfunction(L, l_b64_encode);
    lua_setfield(L, -2, "encodeBase64");
    lua_pushcfunction(L, l_b64_decode);
    lua_setfield(L, -2, "decodeBase64");
    lua_pushcfunction(L, l_crypto_md5);
    lua_setfield(L, -2, "md5");
    registerPackageModule(L, "crypto", -1);
    lua_setglobal(L, "crypto");

    // 3. cjson & bit
    ensureCjson(L);
    ensureBit(L);

    // 4. IPlatform singleton table
    static const luaL_Reg kIPlatformFuncs[] = {
        {"getInstance", l_iplatform_getInstance},
        {"getConfigItem", l_iplatform_getConfigItem},
        {"setConfigItems", l_iplatform_setConfigItems},
        {"getWritableRootPath", l_iplatform_getWritableRootPath},
        {"getOtaOverlayPath", l_iplatform_getOtaOverlayPath},
        {"getBackendBaseUrl", l_iplatform_getBackendBaseUrl},
        {"getDeviceUUID", l_iplatform_getDeviceUUID},
        {"getDeviceMAC", l_iplatform_getDeviceMAC},
        {"getDeviceIMEI", l_iplatform_getDeviceIMEI},
        {"getOSType", l_iplatform_getOSType},
        {"getOSVersion", l_iplatform_getOSVersion},
        {"isLowMemory", l_iplatform_isLowMemory},
        {"onEnter", l_iplatform_onEnter},
        {"onExit", l_iplatform_onExit},
        {"destroy", l_iplatform_destroy},
        {"dump", l_iplatform_dump},
        {"stepInfo", l_iplatform_stepInfo},
        {"cpInfo", l_iplatform_cpInfo},
        {"advertise", l_iplatform_advertise},
        {"login", l_iplatform_login},
        {"logout", l_iplatform_logout},
        {"isRechargeSupported", l_iplatform_isRechargeSupported},
        {"rechargeBegin", l_iplatform_rechargeBegin},
        {"recharge", l_iplatform_recharge},
        {"rechargeEnd", l_iplatform_rechargeEnd},
        {"openUrl", l_iplatform_openUrl},
        {"copyWords", l_iplatform_copyWords},
        {"openWebView", l_iplatform_openWebView},
        {"closeWebView", l_iplatform_closeWebView},
        {"share", l_iplatform_share},
        {"sdkModuleOpt", l_iplatform_sdkModuleOpt},
        {nullptr, nullptr}
    };
    lua_newtable(L);
    for (const luaL_Reg* r = kIPlatformFuncs; r->name != nullptr; ++r) {
        lua_pushcfunction(L, r->func);
        lua_setfield(L, -2, r->name);
    }
    lua_setglobal(L, "IPlatform");

    // 5. MQHandlerHelper lifecycle dispatcher
    lua_newtable(L);
    lua_pushcfunction(L, l_mqhandler_getInstance);
    lua_setfield(L, -2, "getInstance");
    lua_pushcfunction(L, l_mqhandler_addEventHandler);
    lua_setfield(L, -2, "addEventHandler");
    lua_pushcfunction(L, l_mqhandler_removeEventHandler);
    lua_setfield(L, -2, "removeEventHandler");
    lua_setglobal(L, "MQHandlerHelper");

    // 6. Execute Lua compatibility bootstrap snippet
    if (luaL_dostring(L, kLuaCompatBootstrap) != 0) {
        const char* err = lua_tostring(L, -1);
        logNative(std::string("[LuaCompatBootstrap error] ") + (err ? err : "unknown"));
        lua_pop(L, 1);
    }

    return 1;
}

int registerAllNativeLuaBindings(lua_State* L) {
    if (!L) return 0;
    registerLuaCompatBindings(L);
    registerOtaUpdaterLua(L);
    registerNativeNetBridgeLua(L);
    spine21::registerSpine21Lua(L);
    return 1;
}

}  // namespace inuyasha
