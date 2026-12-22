#include "core/OtaUpdater.h"
#include "core/IPlatform.h"
#include "core/LuaCompatBindings.h"
#include "core/NativeNetBridge.h"
#include "core/Spine21Binding.h"

#include "axmol.h"
#if __has_include("audio/AudioEngine.h")
#include "audio/AudioEngine.h"
#define INU_OTA_HAS_AUDIO_ENGINE 1
#else
#define INU_OTA_HAS_AUDIO_ENGINE 0
#endif
#include "rapidjson/document.h"
#include "rapidjson/stringbuffer.h"
#include "rapidjson/writer.h"

extern "C" {
#include "lua.h"
#include "lauxlib.h"
}

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <exception>
#include <filesystem>
#include <fstream>
#include <future>
#include <iomanip>
#include <mutex>
#include <sstream>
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

namespace inuyasha {

namespace {

// Self-contained FIPS 180-4 SHA-256 implementation (no external OpenSSL dependency)
class Sha256Impl {
public:
    Sha256Impl() { reset(); }

    void reset() {
        m_state[0] = 0x6a09e667u;
        m_state[1] = 0xbb67ae85u;
        m_state[2] = 0x3c6ef372u;
        m_state[3] = 0xa54ff53au;
        m_state[4] = 0x510e527fu;
        m_state[5] = 0x9b05688cu;
        m_state[6] = 0x1f83d9abu;
        m_state[7] = 0x5be0cd19u;
        m_count = 0;
    }

    void update(const uint8_t* data, size_t len) {
        if (!data || len == 0) return;
        size_t bufferIdx = static_cast<size_t>(m_count & 0x3fu);
        m_count += len;
        size_t dataIdx = 0;

        if (bufferIdx > 0) {
            size_t copyLen = std::min(len, static_cast<size_t>(64 - bufferIdx));
            std::memcpy(m_buffer + bufferIdx, data, copyLen);
            bufferIdx += copyLen;
            dataIdx += copyLen;
            if (bufferIdx == 64) {
                transform(m_buffer);
            }
        }

        while (dataIdx + 64 <= len) {
            transform(data + dataIdx);
            dataIdx += 64;
        }

        if (dataIdx < len) {
            std::memcpy(m_buffer, data + dataIdx, len - dataIdx);
        }
    }

    std::string finalHex() {
        uint8_t bits[8];
        uint64_t bitcount = m_count * 8;
        for (int i = 0; i < 8; ++i) {
            bits[i] = static_cast<uint8_t>((bitcount >> ((7 - i) * 8)) & 0xffu);
        }

        size_t bufferIdx = static_cast<size_t>(m_count & 0x3fu);
        uint8_t pad[64] = {0};
        pad[0] = 0x80u;

        if (bufferIdx < 56) {
            update(pad, 56 - bufferIdx);
        } else {
            update(pad, 64 - bufferIdx + 56);
        }
        update(bits, 8);

        std::ostringstream ss;
        ss << std::hex << std::setfill('0');
        for (int i = 0; i < 8; ++i) {
            ss << std::setw(8) << m_state[i];
        }
        return ss.str();
    }

private:
    static uint32_t rotr(uint32_t x, uint32_t n) { return (x >> n) | (x << (32 - n)); }
    static uint32_t choose(uint32_t e, uint32_t f, uint32_t g) { return (e & f) ^ (~e & g); }
    static uint32_t majority(uint32_t a, uint32_t b, uint32_t c) { return (a & b) ^ (a & c) ^ (b & c); }
    static uint32_t sig0(uint32_t x) { return rotr(x, 2) ^ rotr(x, 13) ^ rotr(x, 22); }
    static uint32_t sig1(uint32_t x) { return rotr(x, 6) ^ rotr(x, 11) ^ rotr(x, 25); }
    static uint32_t gamma0(uint32_t x) { return rotr(x, 7) ^ rotr(x, 18) ^ (x >> 3); }
    static uint32_t gamma1(uint32_t x) { return rotr(x, 17) ^ rotr(x, 19) ^ (x >> 10); }

    void transform(const uint8_t data[64]) {
        static constexpr uint32_t K[64] = {
            0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
            0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
            0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
            0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
            0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
            0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
            0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
            0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
        };

        uint32_t w[64];
        for (int i = 0; i < 16; ++i) {
            w[i] = (static_cast<uint32_t>(data[i * 4]) << 24) |
                   (static_cast<uint32_t>(data[i * 4 + 1]) << 16) |
                   (static_cast<uint32_t>(data[i * 4 + 2]) << 8) |
                   (static_cast<uint32_t>(data[i * 4 + 3]));
        }
        for (int i = 16; i < 64; ++i) {
            w[i] = gamma1(w[i - 2]) + w[i - 7] + gamma0(w[i - 15]) + w[i - 16];
        }

        uint32_t a = m_state[0];
        uint32_t b = m_state[1];
        uint32_t c = m_state[2];
        uint32_t d = m_state[3];
        uint32_t e = m_state[4];
        uint32_t f = m_state[5];
        uint32_t g = m_state[6];
        uint32_t h = m_state[7];

        for (int i = 0; i < 64; ++i) {
            uint32_t t1 = h + sig1(e) + choose(e, f, g) + K[i] + w[i];
            uint32_t t2 = sig0(a) + majority(a, b, c);
            h = g;
            g = f;
            f = e;
            e = d + t1;
            d = c;
            c = b;
            b = a;
            a = t1 + t2;
        }

        m_state[0] += a;
        m_state[1] += b;
        m_state[2] += c;
        m_state[3] += d;
        m_state[4] += e;
        m_state[5] += f;
        m_state[6] += g;
        m_state[7] += h;
    }

    uint32_t m_state[8]{};
    uint64_t m_count = 0;
    uint8_t m_buffer[64]{};
};

std::string normalizeDir(std::string path) {
    if (path.empty()) return "";
    std::replace(path.begin(), path.end(), '\\', '/');
    if (path.back() != '/') {
        path.push_back('/');
    }
    return path;
}

std::string toLowerAsciiCopy(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return s;
}

std::string resolveDownloadUrl4Layer(const std::string& key, const OtaConfig& cfg, const std::string& hashSuffix = "") {
    const std::string q = hashSuffix.empty() ? "" : ("?v=" + hashSuffix);
    if (key.rfind("public/res/", 0) == 0) {
        const std::string cdnBase = normalizeDir(
            cfg.resCdnBaseUrl.empty() ? "https://inuyasha-web.huud09052009.workers.dev/" : cfg.resCdnBaseUrl);
        return cdnBase + key + q;
    }
    if (key.rfind("public/src/", 0) == 0 ||
        key.rfind("public/src_override/", 0) == 0 ||
        key.rfind("native_cpp/Content/src_override/", 0) == 0) {
        const std::string codeBase = normalizeDir(
            cfg.codeBaseUrl.empty() ? "https://play.khuyendaxoa.com/" : cfg.codeBaseUrl);
        return codeBase + key + q;
    }
    const std::string fallback = normalizeDir(
        cfg.assetBaseUrl.empty() ? "https://play.khuyendaxoa.com/" : cfg.assetBaseUrl);
    return fallback + key + q;
}

bool isNativeAssetFiltered(const std::string& key, bool onlyNativeAssets) {
    if (!onlyNativeAssets) return false;

    if (key.rfind("public/src/", 0) == 0) {
        if (key == "public/src/lua_boot_bundle.json" ||
            key == "public/src/lua_manifest.json" ||
            key.rfind("public/src/chunks/", 0) == 0) {
            return true;
        }
        return false;
    }

    if (key.rfind("public/src_override/", 0) == 0 ||
        key.rfind("native_cpp/Content/src_override/", 0) == 0) {
        return false;
    }

    if (key.rfind("public/res/", 0) == 0) {
        return false;
    }

    return true;
}

bool safeU8Path(const std::string& utf8, std::filesystem::path& outPath) noexcept;

std::string mapKeyToOverlayPath(const std::string& key, const std::string& overlayDir) {
    if (key.empty() || key.find("..") != std::string::npos ||
        key.find('\\') != std::string::npos || key.find('\0') != std::string::npos ||
        key.front() == '/' ||
        (key.size() >= 2 && std::isalpha(static_cast<unsigned char>(key[0])) && key[1] == ':')) {
        return "";
    }
    std::string normOverlay = normalizeDir(overlayDir);
    if (normOverlay.empty()) return "";

    std::string relTarget;
    if (key.rfind("public/src/", 0) == 0) {
        relTarget = "src/" + key.substr(11);
    } else if (key.rfind("public/src_override/", 0) == 0) {
        relTarget = "src_override/" + key.substr(20);
    } else if (key.rfind("native_cpp/Content/src_override/", 0) == 0) {
        relTarget = "src_override/" + key.substr(32);
    } else if (key.rfind("public/res/", 0) == 0) {
        relTarget = "res/" + key.substr(11);
    } else {
        relTarget = key;
    }

    if (relTarget.empty() || relTarget.front() == '/' || relTarget.find("..") != std::string::npos) {
        return "";
    }

    std::filesystem::path baseFs;
    std::filesystem::path fullFs;
    const std::string candidate = normOverlay + relTarget;
    if (!safeU8Path(normOverlay, baseFs) || !safeU8Path(candidate, fullFs)) {
        return "";
    }
    const std::filesystem::path baseNorm = baseFs.lexically_normal();
    const std::filesystem::path fullNorm = fullFs.lexically_normal();
    auto bIt = baseNorm.begin();
    auto fIt = fullNorm.begin();
    for (; bIt != baseNorm.end(); ++bIt) {
        if (bIt->empty()) continue;
        if (fIt == fullNorm.end() || *fIt != *bIt) {
            return "";
        }
        ++fIt;
    }
    return candidate;
}

bool parseManifestJson(const std::string& jsonStr,
                       std::string& outVersion,
                       std::unordered_map<std::string, std::string>& outFiles) {
    if (jsonStr.empty()) return false;
    rapidjson::Document doc;
    if (doc.Parse(jsonStr.c_str(), jsonStr.size()).HasParseError() || !doc.IsObject()) {
        return false;
    }
    if (doc.HasMember("version") && doc["version"].IsString()) {
        outVersion = doc["version"].GetString();
    }
    if (doc.HasMember("files") && doc["files"].IsObject()) {
        const auto& filesObj = doc["files"];
        for (auto itr = filesObj.MemberBegin(); itr != filesObj.MemberEnd(); ++itr) {
            if (itr->name.IsString() && itr->value.IsString()) {
                outFiles[itr->name.GetString()] = itr->value.GetString();
            }
        }
    }
    return true;
}

bool safeU8Path(const std::string& utf8, std::filesystem::path& outPath) noexcept {
    if (utf8.empty()) return false;
    try {
        outPath = std::filesystem::u8path(utf8);
        return true;
    } catch (...) {
        return false;
    }
}

bool atomicReplaceFile(const std::filesystem::path& src, const std::filesystem::path& dst) noexcept {
    try {
        std::error_code ec;
        const auto parent = dst.parent_path();
        if (!parent.empty()) {
            std::filesystem::create_directories(parent, ec);
        }
#ifdef _WIN32
        return MoveFileExW(src.c_str(), dst.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != 0;
#else
        std::filesystem::rename(src, dst, ec);
        return !ec;
#endif
    } catch (...) {
        return false;
    }
}

bool atomicWriteFile(const std::string& targetPath, const char* data, size_t size) {
    try {
        std::error_code ec;
        std::filesystem::path dst;
        std::filesystem::path tmp;
        if (!safeU8Path(targetPath, dst) || !safeU8Path(targetPath + ".tmp", tmp)) {
            return false;
        }
        const auto parent = dst.parent_path();
        if (!parent.empty()) {
            std::filesystem::create_directories(parent, ec);
        }

        {
            std::ofstream out(tmp, std::ios::binary | std::ios::trunc);
            if (!out.is_open()) return false;
            if (data && size > 0) {
                out.write(data, static_cast<std::streamsize>(size));
            }
            out.flush();
            if (!out.good()) {
                out.close();
                std::filesystem::remove(tmp, ec);
                return false;
            }
        }

#ifdef _WIN32
        if (!MoveFileExW(tmp.c_str(), dst.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) {
            std::error_code rmEc;
            std::filesystem::remove(tmp, rmEc);
            return false;
        }
#else
        std::filesystem::rename(tmp, dst, ec);
        if (ec) {
            std::error_code rmEc;
            std::filesystem::remove(tmp, rmEc);
            return false;
        }
#endif
        return true;
    } catch (...) {
        return false;
    }
}

bool writeManifestFile(const std::string& path,
                       const std::string& version,
                       const std::unordered_map<std::string, std::string>& files) {
    rapidjson::StringBuffer sb;
    rapidjson::Writer<rapidjson::StringBuffer> writer(sb);
    writer.StartObject();
    writer.Key("version");
    writer.String(version.c_str(), static_cast<rapidjson::SizeType>(version.size()));
    writer.Key("files");
    writer.StartObject();
    for (const auto& [k, v] : files) {
        writer.Key(k.c_str(), static_cast<rapidjson::SizeType>(k.size()));
        writer.String(v.c_str(), static_cast<rapidjson::SizeType>(v.size()));
    }
    writer.EndObject();
    writer.EndObject();
    return atomicWriteFile(path, sb.GetString(), sb.GetSize());
}

// Safe promise wrapper so timed-out HTTP callbacks never touch destroyed memory
struct HttpPromiseState {
    std::promise<HttpResponseData> promise;
    std::atomic<bool> settled{false};

    void resolve(const HttpResponseData& res) {
        bool expected = false;
        if (settled.compare_exchange_strong(expected, true)) {
            try {
                promise.set_value(res);
            } catch (...) {
                try {
                    promise.set_exception(std::current_exception());
                } catch (...) {
                }
            }
        }
    }
};

static bool fetchHttpSyncOnce(const HttpRequestOptions& opts,
                              int waitTimeoutSec,
                              const std::atomic<bool>& cancelled,
                              HttpResponseData& outResp) {
    auto state = std::make_shared<HttpPromiseState>();
    auto fut = state->promise.get_future();

    HttpRequestOptions workerOpts = opts;
    workerOpts.dispatchOnWorkerThread = true;
    NativeNetBridge::getInstance()->sendHttpRequest(workerOpts, [state](const HttpResponseData& res) {
        state->resolve(res);
    });

    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(std::max(1, waitTimeoutSec));
    while (std::chrono::steady_clock::now() < deadline) {
        if (cancelled.load()) {
            return false;
        }
        if (fut.wait_for(std::chrono::milliseconds(100)) == std::future_status::ready) {
            try {
                outResp = fut.get();
                return true;
            } catch (...) {
                return false;
            }
        }
    }
    return false;
}

bool fetchHttpSyncFromWorker(const HttpRequestOptions& opts,
                             int waitTimeoutSec,
                             const std::atomic<bool>& cancelled,
                             HttpResponseData& outResp) {
    bool ok = fetchHttpSyncOnce(opts, waitTimeoutSec, cancelled, outResp);
    if (cancelled.load()) {
        return false;
    }

    const std::string primaryPrefix = "https://play.khuyendaxoa.com/";
    const auto usable = [](const HttpResponseData& resp) {
        return resp.statusCode == 304 || (resp.succeeded && resp.statusCode < 500);
    };
    if (opts.url.rfind(primaryPrefix, 0) == 0 && !usable(outResp)) {
        const std::string suffix = opts.url.substr(primaryPrefix.length());
        const char* fallbackPrefixes[] = {
            "https://inuyasha.pages.dev/",
            "https://inuyasha.onrender.com/"
        };
        for (const char* fallbackPrefix : fallbackPrefixes) {
            HttpRequestOptions fallbackOpts = opts;
            fallbackOpts.url = std::string(fallbackPrefix) + suffix;
            HttpResponseData fallbackResp;
            bool fallbackOk = fetchHttpSyncOnce(fallbackOpts, waitTimeoutSec, cancelled, fallbackResp);
            if (cancelled.load()) {
                return false;
            }
            if (fallbackOk && usable(fallbackResp)) {
                outResp = std::move(fallbackResp);
                return true;
            }
        }
    }
    return ok;
}

void pushOtaProgressTable(lua_State* L, const OtaProgress& p) {
    lua_newtable(L);
    lua_pushinteger(L, static_cast<lua_Integer>(p.state));
    lua_setfield(L, -2, "state");
    lua_pushlstring(L, p.localVersion.data(), p.localVersion.size());
    lua_setfield(L, -2, "localVersion");
    lua_pushlstring(L, p.remoteVersion.data(), p.remoteVersion.size());
    lua_setfield(L, -2, "remoteVersion");
    lua_pushinteger(L, static_cast<lua_Integer>(p.totalFiles));
    lua_setfield(L, -2, "totalFiles");
    lua_pushinteger(L, static_cast<lua_Integer>(p.completedFiles));
    lua_setfield(L, -2, "completedFiles");
    lua_pushinteger(L, static_cast<lua_Integer>(p.failedFiles));
    lua_setfield(L, -2, "failedFiles");
    lua_pushnumber(L, static_cast<lua_Number>(p.downloadedBytes));
    lua_setfield(L, -2, "downloadedBytes");
    lua_pushlstring(L, p.currentFile.data(), p.currentFile.size());
    lua_setfield(L, -2, "currentFile");
    lua_pushlstring(L, p.errorMessage.data(), p.errorMessage.size());
    lua_setfield(L, -2, "errorMessage");
}

}  // namespace

struct OtaUpdater::Impl {
    OtaConfig config;
    OtaProgress progress;
    std::atomic<bool> cancelled{false};
    std::atomic<bool> running{false};

    mutable std::mutex stateMutex;
    std::mutex queueMutex;
    std::vector<std::function<void()>> mainThreadQueue;
    std::thread workerThread;

    std::string cachedBundledManifestJson;
    std::string bundledVersion;
    std::unordered_map<std::string, std::string> bundledHashes;
    std::unordered_map<std::string, std::string> activeOverlayHashes;
    bool hasOverlaySrcOverride = false;
    bool hasOverlaySrc = false;
    bool hasOverlayRes = false;

    // O(1) case-insensitive module & asset path lookup tables (protected by stateMutex)
    std::unordered_map<std::string, std::string> luaModuleIndex;
    std::unordered_map<std::string, std::string> assetPathIndex;

    void rebuildFastIndicesLocked() {
        luaModuleIndex.clear();
        assetPathIndex.clear();
        hasOverlaySrcOverride = false;
        hasOverlaySrc = false;
        hasOverlayRes = false;

        for (const auto& [ovKey, _] : activeOverlayHashes) {
            if (ovKey.rfind("public/src_override/", 0) == 0 ||
                ovKey.rfind("native_cpp/Content/src_override/", 0) == 0) {
                hasOverlaySrcOverride = true;
            } else if (ovKey.rfind("public/src/", 0) == 0) {
                hasOverlaySrc = true;
            } else if (ovKey.rfind("public/res/", 0) == 0) {
                hasOverlayRes = true;
            }
        }

        luaModuleIndex.reserve(bundledHashes.size() / 4 + 64);
        assetPathIndex.reserve(bundledHashes.size() + 64);

        auto indexEntry = [this](const std::string& key, bool isOverridePriority) {
            if (isNativeAssetFiltered(key, true)) return;

            if (key.rfind("public/src/", 0) == 0 && key.size() > 15) {
                const std::string sub = key.substr(11); // e.g. "login/StartGameScene.lua"
                if (sub.size() > 4 && toLowerAsciiCopy(sub.substr(sub.size() - 4)) == ".lua") {
                    std::string mod = toLowerAsciiCopy(sub.substr(0, sub.size() - 4));
                    std::replace(mod.begin(), mod.end(), '/', '.');
                    if (isOverridePriority || luaModuleIndex.find(mod) == luaModuleIndex.end()) {
                        luaModuleIndex[mod] = "src/" + sub;
                    }
                    if (mod.size() > 5 && mod.substr(mod.size() - 5) == ".init") {
                        std::string pkgMod = mod.substr(0, mod.size() - 5);
                        if (isOverridePriority || luaModuleIndex.find(pkgMod) == luaModuleIndex.end()) {
                            luaModuleIndex[pkgMod] = "src/" + sub;
                        }
                    }
                }
            } else if ((key.rfind("public/src_override/", 0) == 0 ||
                        key.rfind("native_cpp/Content/src_override/", 0) == 0)) {
                const size_t prefixLen = (key.rfind("public/src_override/", 0) == 0) ? 20 : 32;
                if (key.size() > prefixLen + 4) {
                    const std::string sub = key.substr(prefixLen);
                    if (toLowerAsciiCopy(sub.substr(sub.size() - 4)) == ".lua") {
                        std::string mod = toLowerAsciiCopy(sub.substr(0, sub.size() - 4));
                        std::replace(mod.begin(), mod.end(), '/', '.');
                        luaModuleIndex[mod] = "src_override/" + sub;
                        if (mod.size() > 5 && mod.substr(mod.size() - 5) == ".init") {
                            luaModuleIndex[mod.substr(0, mod.size() - 5)] = "src_override/" + sub;
                        }
                    }
                }
            } else if (key.rfind("public/res/", 0) == 0 && key.size() > 11) {
                const std::string sub = key.substr(11); // e.g. "ui/c_7.png"
                const std::string fullRel = "res/" + sub;
                const std::string lowerSub = toLowerAsciiCopy(sub);
                const std::string lowerFull = "res/" + lowerSub;
                assetPathIndex[lowerFull] = fullRel;
                assetPathIndex[lowerSub] = fullRel;
                const size_t slash = lowerSub.find_last_of('/');
                if (slash != std::string::npos && slash + 1 < lowerSub.size()) {
                    const std::string baseName = lowerSub.substr(slash + 1);
                    if (isOverridePriority || assetPathIndex.find(baseName) == assetPathIndex.end()) {
                        assetPathIndex[baseName] = fullRel;
                    }
                }
            }
        };

        // 1. Seed all bundled entries first (public/src & public/res)
        for (const auto& [k, _] : bundledHashes) {
            if (k.rfind("public/src_override/", 0) != 0 &&
                k.rfind("native_cpp/Content/src_override/", 0) != 0) {
                indexEntry(k, false);
            }
        }
        // 2. Apply src_override entries with higher priority over src/
        for (const auto& [k, _] : bundledHashes) {
            if (k.rfind("public/src_override/", 0) == 0 ||
                k.rfind("native_cpp/Content/src_override/", 0) == 0) {
                indexEntry(k, true);
            }
        }
        // 3. Apply active OTA overlay entries on top
        for (const auto& [k, _] : activeOverlayHashes) {
            indexEntry(k, true);
        }
    }

    Impl() {
        if (auto* platform = IPlatform::getInstance()) {
            config.overlayRootDir = normalizeDir(platform->getOtaOverlayPath());
        }
    }

    ~Impl() {
        cancelled.store(true);
        if (workerThread.joinable()) {
            workerThread.join();
        }
    }

    void enqueueCallback(std::function<void()> fn) {
        if (!fn) return;
        std::lock_guard<std::mutex> lock(queueMutex);
        mainThreadQueue.push_back(std::move(fn));
    }

    void postProgress(const OtaProgressCallback& cb) {
        if (!cb) return;
        OtaProgress snap;
        {
            std::lock_guard<std::mutex> lock(stateMutex);
            snap = progress;
        }
        enqueueCallback([cb, snap = std::move(snap)]() { cb(snap); });
    }
};

static OtaUpdater* s_otaInstance = nullptr;

OtaUpdater* OtaUpdater::getInstance() {
    if (!s_otaInstance) {
        s_otaInstance = new OtaUpdater();
    }
    return s_otaInstance;
}

void OtaUpdater::destroyInstance() {
    if (s_otaInstance) {
        delete s_otaInstance;
        s_otaInstance = nullptr;
    }
}

OtaUpdater::OtaUpdater() : m_impl(std::make_unique<Impl>()) {}

OtaUpdater::~OtaUpdater() = default;

void OtaUpdater::configure(const OtaConfig& config) {
    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
    m_impl->config = config;
    m_impl->config.overlayRootDir = normalizeDir(m_impl->config.overlayRootDir);
    if (!m_impl->config.bundledContentDir.empty()) {
        m_impl->config.bundledContentDir = normalizeDir(m_impl->config.bundledContentDir);
    }

    // 1. Locate & parse bundled app_manifest.json (checks Content/app_manifest.json, assets/app_manifest.json, etc.)
    m_impl->cachedBundledManifestJson.clear();
    m_impl->bundledVersion.clear();
    m_impl->bundledHashes.clear();
    if (auto* fu = ax::FileUtils::getInstance()) {
        std::vector<std::string> candidates;
        if (!m_impl->config.bundledManifestPath.empty()) {
            candidates.push_back(m_impl->config.bundledManifestPath);
        }
        if (!m_impl->config.bundledContentDir.empty()) {
            candidates.push_back(m_impl->config.bundledContentDir + "Content/app_manifest.json");
            candidates.push_back(m_impl->config.bundledContentDir + "app_manifest.json");
            candidates.push_back(m_impl->config.bundledContentDir + "Resources/Content/app_manifest.json");
        }
        candidates.emplace_back("Content/app_manifest.json");
        candidates.emplace_back("assets/app_manifest.json");
        candidates.emplace_back("app_manifest.json");

        for (const auto& cand : candidates) {
            if (!cand.empty() && fu->isFileExist(cand)) {
                std::string content = fu->getStringFromFile(cand);
                std::string bVer;
                std::unordered_map<std::string, std::string> bHashes;
                if (!content.empty() && parseManifestJson(content, bVer, bHashes) && !bHashes.empty()) {
                    m_impl->config.bundledManifestPath = cand;
                    m_impl->cachedBundledManifestJson = std::move(content);
                    m_impl->bundledVersion = bVer;
                    m_impl->bundledHashes = std::move(bHashes);
                    break;
                }
            }
        }
    }

    // 2. Inspect overlay ota_manifest.json; immediately purge corrupt/partial "r0" overlays or stale files
    //    that duplicate bundled hashes so older OTA downloads NEVER shadow newer bundled files!
    m_impl->activeOverlayHashes.clear();
    std::string overlayVer;
    const std::string overlayDir = m_impl->config.overlayRootDir;
    const std::string overlayManifest = overlayDir + "ota_manifest.json";
    std::error_code ec;

    auto deleteEtagFile = [&overlayDir]() {
        if (overlayDir.empty()) return;
        std::error_code rmEc;
        std::filesystem::remove(std::filesystem::u8path(overlayDir + "ota_manifest.etag"), rmEc);
    };

    auto purgeOverlayAll = [&overlayDir, &deleteEtagFile]() {
        if (overlayDir.empty()) return;
        std::error_code rmEc;
        for (const char* sub : {"src_override", "src", "res"}) {
            std::filesystem::remove_all(std::filesystem::u8path(overlayDir + sub), rmEc);
            std::filesystem::create_directories(std::filesystem::u8path(overlayDir + sub), rmEc);
        }
        std::filesystem::remove(std::filesystem::u8path(overlayDir + "ota_manifest.json"), rmEc);
        deleteEtagFile();
    };

    if (!overlayDir.empty() && std::filesystem::exists(std::filesystem::u8path(overlayManifest), ec)) {
        std::ifstream f(std::filesystem::u8path(overlayManifest), std::ios::binary);
        std::string content;
        if (f.is_open()) {
            content.assign((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
        }
        std::unordered_map<std::string, std::string> parsedOv;
        if (!parseManifestJson(content, overlayVer, parsedOv) || overlayVer.empty() || overlayVer == "r0") {
            purgeOverlayAll();
            overlayVer.clear();
        } else {
            bool dirty = false;
            for (auto it = parsedOv.begin(); it != parsedOv.end();) {
                const std::string dstPath = mapKeyToOverlayPath(it->first, overlayDir);
                const auto bIt = m_impl->bundledHashes.find(it->first);
                if (bIt != m_impl->bundledHashes.end() && bIt->second == it->second) {
                    std::error_code rmEc;
                    std::filesystem::remove(std::filesystem::u8path(dstPath), rmEc);
                    it = parsedOv.erase(it);
                    dirty = true;
                } else if (!std::filesystem::exists(std::filesystem::u8path(dstPath), ec)) {
                    it = parsedOv.erase(it);
                    dirty = true;
                } else {
                    ++it;
                }
            }
            m_impl->activeOverlayHashes = std::move(parsedOv);
            if (dirty) {
                deleteEtagFile();
                writeManifestFile(overlayManifest, overlayVer, m_impl->activeOverlayHashes);
            }
        }
    } else if (!overlayDir.empty()) {
        // Ensure no untracked orphan files remain if ota_manifest.json is absent
        bool hasOrphans = false;
        for (const char* sub : {"src_override", "src", "res"}) {
            const auto p = std::filesystem::u8path(overlayDir + sub);
            if (std::filesystem::exists(p, ec) && !std::filesystem::is_empty(p, ec)) {
                hasOrphans = true;
                break;
            }
        }
        if (hasOrphans) {
            purgeOverlayAll();
        }
    }

    m_impl->progress.localVersion = !overlayVer.empty() ? overlayVer : m_impl->bundledVersion;
    m_impl->rebuildFastIndicesLocked();
}

OtaConfig OtaUpdater::getConfig() const {
    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
    return m_impl->config;
}

std::string OtaUpdater::sha256Hex(const uint8_t* data, size_t len) {
    Sha256Impl sha;
    if (data && len > 0) {
        sha.update(data, len);
    }
    return sha.finalHex();
}

std::string OtaUpdater::sha256FileHex(const std::string& filePath) {
    try {
        std::filesystem::path fsPath;
        if (!safeU8Path(filePath, fsPath)) return "";
        std::ifstream file(fsPath, std::ios::binary);
        if (!file.is_open()) return "";

        Sha256Impl sha;
        char buffer[65536];
        while (file.read(buffer, sizeof(buffer))) {
            sha.update(reinterpret_cast<const uint8_t*>(buffer), static_cast<size_t>(file.gcount()));
        }
        if (file.gcount() > 0) {
            sha.update(reinterpret_cast<const uint8_t*>(buffer), static_cast<size_t>(file.gcount()));
        }
        return sha.finalHex();
    } catch (...) {
        return "";
    }
}

void OtaUpdater::applySearchPaths() {
    std::string overlayDir;
    std::string bundledDir;
    bool ovSrcOverride = false;
    bool ovSrc = false;
    bool ovRes = false;
    {
        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
        overlayDir = normalizeDir(m_impl->config.overlayRootDir);
        bundledDir = normalizeDir(m_impl->config.bundledContentDir);
        ovSrcOverride = m_impl->hasOverlaySrcOverride;
        ovSrc = m_impl->hasOverlaySrc;
        ovRes = m_impl->hasOverlayRes;
    }

    auto* fileUtils = ax::FileUtils::getInstance();
    if (!fileUtils) return;

    if (bundledDir.empty()) {
        bundledDir = normalizeDir(fileUtils->getDefaultResourceRootPath());
    }

    const bool isAndroidAssets = (bundledDir == "assets/" || bundledDir.rfind("assets/", 0) == 0);

    // Keep FileUtils searchPaths compact: only mount overlay subtrees that actually hold active OTA files,
    // and filter desktop/iOS paths through isDirectoryExist so asset lookups never waste stat() syscalls!
    std::vector<std::string> rawPriority;
    auto pushDirIfPresent = [&rawPriority, fileUtils](const std::string& dir, bool checkExists) {
        if (dir.empty()) return;
        if (checkExists && !fileUtils->isDirectoryExist(dir)) return;
        rawPriority.push_back(dir);
    };

    if (!overlayDir.empty() && ovSrcOverride) {
        pushDirIfPresent(overlayDir + "src_override/", true);
    }
    if (!bundledDir.empty()) {
        pushDirIfPresent(bundledDir + "src_override/", !isAndroidAssets);
        if (!isAndroidAssets) {
            pushDirIfPresent(bundledDir + "Content/src_override/", true);
            pushDirIfPresent(bundledDir + "Resources/Content/src_override/", true);
        }
    }
    if (isAndroidAssets) {
        rawPriority.emplace_back("src_override/");
    }

    if (!overlayDir.empty() && ovSrc) {
        pushDirIfPresent(overlayDir + "src/", true);
    }
    if (!bundledDir.empty()) {
        pushDirIfPresent(bundledDir + "src/", !isAndroidAssets);
        if (!isAndroidAssets) {
            pushDirIfPresent(bundledDir + "Content/src/", true);
            pushDirIfPresent(bundledDir + "Resources/Content/src/", true);
        }
    }
    if (isAndroidAssets) {
        rawPriority.emplace_back("src/");
    }

    static constexpr const char* kResSubdirs[] = {
        "ui/", "animation/", "map/", "music/", "resManual/"
    };
    auto pushResWithSubdirs = [&rawPriority, fileUtils](const std::string& resBase, bool checkExists) {
        if (checkExists && !fileUtils->isDirectoryExist(resBase)) {
            return;
        }
        rawPriority.push_back(resBase);
        for (const char* sub : kResSubdirs) {
            const std::string subDir = resBase + sub;
            if (!checkExists || fileUtils->isDirectoryExist(subDir)) {
                rawPriority.push_back(subDir);
            }
        }
    };

    if (!overlayDir.empty() && ovRes) {
        pushResWithSubdirs(overlayDir + "res/", true);
    }
    if (!bundledDir.empty()) {
        pushResWithSubdirs(bundledDir + "res/", !isAndroidAssets);
        if (!isAndroidAssets) {
            pushResWithSubdirs(bundledDir + "Content/res/", true);
            pushResWithSubdirs(bundledDir + "Resources/Content/res/", true);
        }
    }
    if (isAndroidAssets) {
        pushResWithSubdirs("res/", false);
    }

    if (!overlayDir.empty() && (ovSrcOverride || ovSrc || ovRes)) {
        pushDirIfPresent(overlayDir, true);
    }
    if (!bundledDir.empty()) {
        pushDirIfPresent(bundledDir, !isAndroidAssets);
        if (!isAndroidAssets) {
            pushDirIfPresent(bundledDir + "Content/", true);
        }
    }

    std::vector<std::string> finalPaths;
    finalPaths.reserve(rawPriority.size());
    for (const auto& path : rawPriority) {
        std::string norm = normalizeDir(path);
        if (!norm.empty() && std::find(finalPaths.begin(), finalPaths.end(), norm) == finalPaths.end()) {
            finalPaths.push_back(std::move(norm));
        }
    }

    fileUtils->setSearchPaths(finalPaths);
    fileUtils->purgeCachedEntries();
}

void OtaUpdater::checkAndUpdateAsync(OtaProgressCallback onProgress, OtaCompletionCallback onComplete) {
    bool expected = false;
    if (!m_impl->running.compare_exchange_strong(expected, true)) {
        if (onComplete) {
            OtaProgress currentProg = getProgress();
            m_impl->enqueueCallback([onComplete, currentProg = std::move(currentProg)]() {
                onComplete(false, currentProg);
            });
        }
        return;
    }

    m_impl->cancelled.store(false);

    // Snapshot config and cached bundled manifest on the main thread
    OtaConfig cfg;
    std::string bundledManifestJson;
    {
        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
        cfg = m_impl->config;
        bundledManifestJson = m_impl->cachedBundledManifestJson;
        const std::string preservedLocalVer = m_impl->progress.localVersion;
        m_impl->progress = OtaProgress();
        m_impl->progress.localVersion = preservedLocalVer;
        m_impl->progress.state = OtaState::CheckingManifest;
    }

    if (bundledManifestJson.empty() && !cfg.bundledManifestPath.empty()) {
        auto* fu = ax::FileUtils::getInstance();
        if (fu && fu->isFileExist(cfg.bundledManifestPath)) {
            bundledManifestJson = fu->getStringFromFile(cfg.bundledManifestPath);
        }
    }

    if (m_impl->workerThread.joinable()) {
        m_impl->workerThread.join();
    }

    try {
        m_impl->workerThread = std::thread(
            [this, cfg = std::move(cfg), bundledManifestJson = std::move(bundledManifestJson),
             onProgress = std::move(onProgress), onComplete = std::move(onComplete)]() {
                bool finished = false;
                auto finish = [this, &onComplete, &finished](bool updated, OtaState finalState, const std::string& errMsg) {
                    if (finished) return;
                    finished = true;
                    // Transition state & apply FileUtils search paths ATOMICALLY on the main thread
                    // BEFORE signaling Completed/UpToDate and clearing `running`, so Lua never sees
                    // `state == Completed` while FileUtils still serves stale cached bundled paths.
                    if (m_impl->cancelled.load()) {
                        OtaProgress cancelProg;
                        {
                            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                            m_impl->progress.state = finalState;
                            if (!errMsg.empty()) {
                                m_impl->progress.errorMessage = errMsg;
                            } else if (m_impl->progress.errorMessage.empty()) {
                                m_impl->progress.errorMessage = "OTA update cancelled";
                            }
                            cancelProg = m_impl->progress;
                        }
                        m_impl->running.store(false);
                        if (onComplete) {
                            m_impl->enqueueCallback([onComplete, cancelProg = std::move(cancelProg)]() {
                                onComplete(false, cancelProg);
                            });
                        }
                        return;
                    }
                    m_impl->enqueueCallback([this, onComplete, updated, finalState, errMsg]() {
                        if (finalState == OtaState::Completed || (finalState == OtaState::UpToDate && updated)) {
                            applySearchPaths();
                        }
                        OtaProgress finalProg;
                        {
                            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                            m_impl->progress.state = finalState;
                            if (!errMsg.empty()) {
                                m_impl->progress.errorMessage = errMsg;
                            }
                            finalProg = m_impl->progress;
                        }
                        m_impl->running.store(false);
                        if (onComplete) {
                            onComplete(updated, finalProg);
                        }
                    });
                };

                try {
                    m_impl->postProgress(onProgress);

                    // 1. Fetch remote app_manifest.json (with conditional ETag / 304 fast-path)
                    const std::string earlyOverlayDir = normalizeDir(cfg.overlayRootDir);
                    const std::string etagPath = earlyOverlayDir.empty() ? "" : (earlyOverlayDir + "ota_manifest.etag");
                    const std::string earlyOvManifest = earlyOverlayDir.empty() ? "" : (earlyOverlayDir + "ota_manifest.json");
                    std::string savedEtag;
                    {
                        std::error_code etEc;
                        std::filesystem::path etFs;
                        std::filesystem::path ovFs;
                        if (safeU8Path(etagPath, etFs) &&
                            std::filesystem::exists(etFs, etEc) &&
                            (!safeU8Path(earlyOvManifest, ovFs) || std::filesystem::exists(ovFs, etEc) ||
                             !m_impl->bundledVersion.empty())) {
                            std::ifstream ef(etFs, std::ios::binary);
                            if (ef.is_open()) {
                                std::getline(ef, savedEtag);
                                while (!savedEtag.empty() && (savedEtag.back() == '\r' || savedEtag.back() == '\n' || savedEtag.back() == ' ')) {
                                    savedEtag.pop_back();
                                }
                            }
                        }
                    }

                    HttpRequestOptions reqOptions;
                    reqOptions.method = "GET";
                    reqOptions.url = cfg.manifestUrl;
                    reqOptions.timeoutSec = cfg.requestTimeoutSec;
                    if (!savedEtag.empty()) {
                        reqOptions.headers["If-None-Match"] = savedEtag;
                    }

                    HttpResponseData httpResp;
                    if (!fetchHttpSyncFromWorker(reqOptions, cfg.requestTimeoutSec + 5, m_impl->cancelled, httpResp)) {
                        finish(false, OtaState::Failed,
                               m_impl->cancelled.load() ? "OTA update cancelled" : "Manifest fetch timed out");
                        return;
                    }

                    if (httpResp.statusCode == 304) {
                        bool overlayIntact = true;
                        std::unordered_map<std::string, std::string> ovHashesSnap;
                        {
                            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                            ovHashesSnap = m_impl->activeOverlayHashes;
                        }
                        if (!earlyOverlayDir.empty() && !ovHashesSnap.empty()) {
                            std::error_code chkEc;
                            for (const auto& [okKey, expectedHash] : ovHashesSnap) {
                                const std::string chkPath = mapKeyToOverlayPath(okKey, earlyOverlayDir);
                                std::filesystem::path chkFs;
                                if (!safeU8Path(chkPath, chkFs) ||
                                    !std::filesystem::is_regular_file(chkFs, chkEc)) {
                                    overlayIntact = false;
                                    break;
                                }
                                if (!expectedHash.empty()) {
                                    const std::string diskHash = sha256FileHex(chkPath);
                                    if (diskHash.empty() || diskHash.rfind(expectedHash, 0) != 0) {
                                        overlayIntact = false;
                                        break;
                                    }
                                }
                            }
                        }
                        if (overlayIntact) {
                            std::string curVer;
                            {
                                std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                curVer = m_impl->progress.localVersion;
                                m_impl->progress.remoteVersion = curVer;
                            }
                            finish(false, OtaState::UpToDate, "");
                            return;
                        }
                        // Physical overlay file was missing/wiped despite cached ETag: clear stale ETag & re-fetch full manifest
                        if (!etagPath.empty()) {
                            std::filesystem::path rmEtFs;
                            if (safeU8Path(etagPath, rmEtFs)) {
                                std::error_code rmEtEc;
                                std::filesystem::remove(rmEtFs, rmEtEc);
                            }
                        }
                        reqOptions.headers.erase("If-None-Match");
                        httpResp = HttpResponseData();
                        if (!fetchHttpSyncFromWorker(reqOptions, cfg.requestTimeoutSec + 5, m_impl->cancelled, httpResp)) {
                            finish(false, OtaState::Failed,
                                   m_impl->cancelled.load() ? "OTA update cancelled" : "Manifest re-fetch timed out");
                            return;
                        }
                    }

                    if (!httpResp.succeeded || httpResp.statusCode != 200 || httpResp.body.empty()) {
                        finish(false, OtaState::Failed,
                               "Manifest fetch failed (HTTP " + std::to_string(httpResp.statusCode) + "): " + httpResp.errorMessage);
                        return;
                    }

                    std::string remoteEtag;
                    for (const auto& [hk, hv] : httpResp.headers) {
                        if (toLowerAsciiCopy(hk) == "etag" && !hv.empty()) {
                            remoteEtag = hv;
                            break;
                        }
                    }

                    std::string remoteVersion = "r0";
                    std::unordered_map<std::string, std::string> remoteHashes;
                    if (!parseManifestJson(httpResp.body, remoteVersion, remoteHashes)) {
                        finish(false, OtaState::Failed, "Invalid JSON in remote app_manifest.json");
                        return;
                    }

                    // 2. Build separate bundled baseline hashes vs overlay hashes (NEVER merge overlay into baseline!)
                    std::string bundledVer = "r0";
                    std::unordered_map<std::string, std::string> baselineHashes;
                    if (!bundledManifestJson.empty()) {
                        parseManifestJson(bundledManifestJson, bundledVer, baselineHashes);
                    }
                    std::string localVersion = bundledVer;

                    std::unordered_map<std::string, std::string> overlayHashes;
                    const std::string overlayDir = normalizeDir(cfg.overlayRootDir);
                    const std::string overlayManifestPath = overlayDir + "ota_manifest.json";
                    std::error_code ec;
                    std::filesystem::path overlayManifestFs;
                    if (!overlayDir.empty() && safeU8Path(overlayManifestPath, overlayManifestFs) &&
                        std::filesystem::exists(overlayManifestFs, ec)) {
                        std::ifstream f(overlayManifestFs, std::ios::binary);
                        if (f.is_open()) {
                            std::string content((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
                            std::string overlayVer;
                            if (parseManifestJson(content, overlayVer, overlayHashes) &&
                                !overlayVer.empty() && overlayVer != "r0") {
                                localVersion = overlayVer;
                            } else {
                                overlayHashes.clear();
                            }
                        }
                    }

                    {
                        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                        m_impl->progress.localVersion = localVersion;
                        m_impl->progress.remoteVersion = remoteVersion;
                        m_impl->progress.state = OtaState::Downloading;
                    }
                    m_impl->postProgress(onProgress);

                    // 3. Diff remote manifest against bundled baseline + physical overlay files
                    struct DownloadTask {
                        std::string key;
                        std::string expectedHash;
                        std::string dstPath;
                        std::string downloadUrl;
                    };

                    std::vector<DownloadTask> downloadTasks;
                    std::vector<std::string> pendingDeletes;
                    std::unordered_map<std::string, std::string> updatedOverlayHashes = overlayHashes;
                    bool overlayChanged = false;

                    // Defer obsolete overlay file deletions until ALL downloads succeed (prevents mixed releases!)
                    for (auto it = updatedOverlayHashes.begin(); it != updatedOverlayHashes.end(); ) {
                        if (remoteHashes.find(it->first) == remoteHashes.end()) {
                            const std::string delPath = mapKeyToOverlayPath(it->first, overlayDir);
                            if (!delPath.empty()) {
                                pendingDeletes.push_back(delPath);
                            }
                            it = updatedOverlayHashes.erase(it);
                            overlayChanged = true;
                        } else {
                            ++it;
                        }
                    }

                    for (const auto& [key, remoteHash] : remoteHashes) {
                        if (isNativeAssetFiltered(key, cfg.onlyNativeAssets)) {
                            continue;
                        }

                        const std::string dstPath = mapKeyToOverlayPath(key, overlayDir);
                        if (dstPath.empty()) {
                            continue;
                        }
                        std::filesystem::path dstFs;
                        if (!safeU8Path(dstPath, dstFs)) {
                            continue;
                        }

                        // If bundled Content/ already matches remoteHash, schedule stale overlay file for deletion on commit
                        auto baseIt = baselineHashes.find(key);
                        if (baseIt != baselineHashes.end() && baseIt->second == remoteHash) {
                            if (std::filesystem::exists(dstFs, ec)) {
                                pendingDeletes.push_back(dstPath);
                                overlayChanged = true;
                            }
                            if (updatedOverlayHashes.erase(key) > 0) {
                                overlayChanged = true;
                            }
                            continue;
                        }

                        // Verify physical file exists AND SHA-256 matches before skipping
                        if (std::filesystem::is_regular_file(dstFs, ec)) {
                            const std::string diskHash = sha256FileHex(dstPath);
                            if (!diskHash.empty() && diskHash.rfind(remoteHash, 0) == 0) {
                                auto ovIt = overlayHashes.find(key);
                                if (ovIt == overlayHashes.end() || ovIt->second != remoteHash) {
                                    updatedOverlayHashes[key] = remoteHash;
                                    overlayChanged = true;
                                }
                                continue;
                            }
                        }

                        downloadTasks.push_back({key, remoteHash, dstPath, resolveDownloadUrl4Layer(key, cfg, remoteHash)});
                    }

                    {
                        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                        m_impl->progress.totalFiles = downloadTasks.size();
                        m_impl->progress.completedFiles = 0;
                        m_impl->progress.failedFiles = 0;
                    }
                    m_impl->postProgress(onProgress);

                    auto applyPendingDeletes = [&pendingDeletes]() {
                        for (const auto& delPath : pendingDeletes) {
                            std::filesystem::path delFs;
                            if (safeU8Path(delPath, delFs)) {
                                std::error_code rmEc;
                                std::filesystem::remove(delFs, rmEc);
                            }
                        }
                    };

                    if (downloadTasks.empty()) {
                        applyPendingDeletes();
                        bool manifestSaved = true;
                        if (!overlayDir.empty() && (remoteVersion != localVersion || overlayChanged)) {
                            manifestSaved = writeManifestFile(overlayManifestPath, remoteVersion, updatedOverlayHashes);
                        }
                        if (!manifestSaved) {
                            finish(false, OtaState::Failed, "Failed to persist OTA manifest");
                            return;
                        }
                        if (!etagPath.empty() && !remoteEtag.empty() && remoteEtag != savedEtag) {
                            atomicWriteFile(etagPath, remoteEtag.data(), remoteEtag.size());
                        }
                        {
                            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                            m_impl->progress.localVersion = remoteVersion;
                            if (overlayChanged) {
                                m_impl->activeOverlayHashes = std::move(updatedOverlayHashes);
                                m_impl->rebuildFastIndicesLocked();
                            }
                        }
                        finish(overlayChanged, overlayChanged ? OtaState::Completed : OtaState::UpToDate, "");
                        return;
                    }

                    // 4. Concurrent bounded download worker pool (writes to *.ota_new staging files; atomic commit only on 100% success)
                    struct StagedFile {
                        std::string stagingPath;
                        std::string finalPath;
                    };
                    std::vector<StagedFile> stagedFiles;
                    std::mutex stagedMutex;

                    const int maxConcurrent = std::clamp(cfg.maxConcurrentDownloads, 1, 16);
                    std::atomic<size_t> nextIdx{0};
                    std::atomic<bool> poolStop{false};
                    std::mutex hashesMutex;
                    std::vector<std::thread> workers;
                    workers.reserve(static_cast<size_t>(maxConcurrent));

                    struct WorkerJoinGuard {
                        std::vector<std::thread>& threads;
                        std::atomic<bool>& stopFlag;
                        ~WorkerJoinGuard() {
                            stopFlag.store(true);
                            for (auto& t : threads) {
                                if (t.joinable()) {
                                    t.join();
                                }
                            }
                        }
                    } joinGuard{workers, poolStop};

                    auto runWorker = [this, &cfg, &nextIdx, &poolStop, &downloadTasks, &updatedOverlayHashes,
                                      &hashesMutex, &stagedFiles, &stagedMutex, &onProgress]() {
                        try {
                            while (!m_impl->cancelled.load() && !poolStop.load()) {
                                const size_t idx = nextIdx.fetch_add(1);
                                if (idx >= downloadTasks.size()) break;

                                const auto& task = downloadTasks[idx];
                                {
                                    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                    m_impl->progress.currentFile = task.key;
                                }

                                HttpRequestOptions dlReq;
                                dlReq.method = "GET";
                                dlReq.url = task.downloadUrl;
                                dlReq.timeoutSec = cfg.requestTimeoutSec;

                                HttpResponseData dlResp;
                                bool ok = fetchHttpSyncFromWorker(dlReq, cfg.requestTimeoutSec + 5, m_impl->cancelled, dlResp);
                                if (!ok || !dlResp.succeeded || dlResp.statusCode != 200) {
                                    {
                                        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                        m_impl->progress.failedFiles++;
                                    }
                                    m_impl->postProgress(onProgress);
                                    continue;
                                }

                                // Verify required SHA-256 hex prefix (>=12..64 hex chars) before writing staging file
                                bool hashOk = (task.expectedHash.size() >= 12 && task.expectedHash.size() <= 64);
                                if (hashOk) {
                                    for (char ch : task.expectedHash) {
                                        if (!std::isxdigit(static_cast<unsigned char>(ch))) {
                                            hashOk = false;
                                            break;
                                        }
                                    }
                                }
                                if (hashOk) {
                                    const std::string computedHash = sha256Hex(
                                        reinterpret_cast<const uint8_t*>(dlResp.body.data()), dlResp.body.size());
                                    std::string lowerExpected = task.expectedHash;
                                    std::transform(lowerExpected.begin(), lowerExpected.end(), lowerExpected.begin(),
                                                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
                                    hashOk = (computedHash.rfind(lowerExpected, 0) == 0);
                                }
                                if (!hashOk) {
                                    {
                                        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                        m_impl->progress.failedFiles++;
                                    }
                                    m_impl->postProgress(onProgress);
                                    continue;
                                }

                                const std::string stagingPath = task.dstPath + ".ota_new";
                                if (!atomicWriteFile(stagingPath, dlResp.body.data(), dlResp.body.size())) {
                                    {
                                        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                        m_impl->progress.failedFiles++;
                                    }
                                    m_impl->postProgress(onProgress);
                                    continue;
                                }

                                {
                                    std::lock_guard<std::mutex> sLock(stagedMutex);
                                    stagedFiles.push_back({stagingPath, task.dstPath});
                                }
                                {
                                    std::lock_guard<std::mutex> hLock(hashesMutex);
                                    updatedOverlayHashes[task.key] = task.expectedHash;
                                }
                                {
                                    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                    m_impl->progress.completedFiles++;
                                    m_impl->progress.downloadedBytes += static_cast<uint64_t>(dlResp.body.size());
                                }
                                m_impl->postProgress(onProgress);
                            }
                        } catch (const std::exception& e) {
                            AXLOGE("[OtaUpdater] download worker std::exception: {}", e.what());
                            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                            m_impl->progress.failedFiles++;
                        } catch (...) {
                            AXLOGE("[OtaUpdater] download worker unknown exception");
                            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                            m_impl->progress.failedFiles++;
                        }
                    };

                    for (int w = 0; w < maxConcurrent; ++w) {
                        try {
                            workers.emplace_back(runWorker);
                        } catch (...) {
                            break;
                        }
                    }
                    if (workers.empty()) {
                        // Run inline on coordinator thread if OS refused spawning extra worker threads
                        runWorker();
                    }

                    for (auto& worker : workers) {
                        if (worker.joinable()) {
                            worker.join();
                        }
                    }

                    auto cleanupStagedFiles = [&stagedFiles]() {
                        for (const auto& sf : stagedFiles) {
                            std::filesystem::path sFs;
                            if (safeU8Path(sf.stagingPath, sFs)) {
                                std::error_code rmEc;
                                std::filesystem::remove(sFs, rmEc);
                            }
                        }
                    };

                    size_t failedCount = 0;
                    size_t completedCount = 0;
                    {
                        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                        failedCount = m_impl->progress.failedFiles;
                        completedCount = m_impl->progress.completedFiles;
                        if (failedCount == 0 && !m_impl->cancelled.load()) {
                            m_impl->progress.state = OtaState::Applying;
                        }
                    }
                    m_impl->postProgress(onProgress);

                    if (failedCount == 0 && !m_impl->cancelled.load()) {
                        bool commitOk = true;
                        struct CommittedBackup {
                            std::filesystem::path dstFs;
                            std::filesystem::path bakFs;
                            bool hadOriginal = false;
                        };
                        std::vector<CommittedBackup> committedBackups;
                        committedBackups.reserve(stagedFiles.size());

                        for (const auto& sf : stagedFiles) {
                            std::filesystem::path srcFs, dstFs, bakFs;
                            if (!safeU8Path(sf.stagingPath, srcFs) || !safeU8Path(sf.finalPath, dstFs) ||
                                !safeU8Path(sf.finalPath + ".ota_bak", bakFs)) {
                                commitOk = false;
                                break;
                            }
                            std::error_code bakEc;
                            const bool existed = std::filesystem::exists(dstFs, bakEc) && !bakEc;
                            if (existed) {
                                std::filesystem::copy_file(
                                    dstFs, bakFs, std::filesystem::copy_options::overwrite_existing, bakEc);
                                if (bakEc) {
                                    commitOk = false;
                                    break;
                                }
                            }
                            if (!atomicReplaceFile(srcFs, dstFs)) {
                                if (existed) {
                                    std::error_code rmBakEc;
                                    std::filesystem::remove(bakFs, rmBakEc);
                                }
                                commitOk = false;
                                break;
                            }
                            committedBackups.push_back({dstFs, bakFs, existed});
                        }
                        auto rollbackCommittedFiles = [&committedBackups]() {
                            for (auto rIt = committedBackups.rbegin(); rIt != committedBackups.rend(); ++rIt) {
                                std::error_code rbEc;
                                if (rIt->hadOriginal) {
                                    atomicReplaceFile(rIt->bakFs, rIt->dstFs);
                                } else {
                                    std::filesystem::remove(rIt->dstFs, rbEc);
                                }
                                std::filesystem::remove(rIt->bakFs, rbEc);
                            }
                        };
                        if (!commitOk) {
                            // Roll back every file replaced in this batch so overlay never mixes old & new releases
                            rollbackCommittedFiles();
                            cleanupStagedFiles();
                            finish(false, OtaState::Failed, "Failed to commit staged OTA files (rolled back)");
                            return;
                        }
                        if (!overlayDir.empty() &&
                            !writeManifestFile(overlayManifestPath, remoteVersion, updatedOverlayHashes)) {
                            rollbackCommittedFiles();
                            cleanupStagedFiles();
                            finish(false, OtaState::Failed, "Failed to persist OTA manifest");
                            return;
                        }
                        for (const auto& cb : committedBackups) {
                            if (cb.hadOriginal) {
                                std::error_code rmEc;
                                std::filesystem::remove(cb.bakFs, rmEc);
                            }
                        }
                        applyPendingDeletes();
                        if (!overlayDir.empty()) {
                            if (!etagPath.empty() && !remoteEtag.empty()) {
                                atomicWriteFile(etagPath, remoteEtag.data(), remoteEtag.size());
                            }
                        }
                        {
                            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                            m_impl->activeOverlayHashes = std::move(updatedOverlayHashes);
                            m_impl->progress.localVersion = remoteVersion;
                            m_impl->rebuildFastIndicesLocked();
                        }
                        finish(completedCount > 0 || overlayChanged, OtaState::Completed, "");
                    } else {
                        // Rollback cleanly: delete all staged *.ota_new files and leave active overlay & manifest untouched!
                        cleanupStagedFiles();
                        finish(false, OtaState::Failed,
                               m_impl->cancelled.load()
                                   ? "OTA update cancelled"
                                   : ("Failed to download " + std::to_string(failedCount) + " file(s)"));
                    }
                } catch (const std::exception& e) {
                    AXLOGE("[OtaUpdater] coordinator std::exception: {}", e.what());
                    finish(false, OtaState::Failed, std::string("OTA exception: ") + e.what());
                } catch (...) {
                    AXLOGE("[OtaUpdater] coordinator unknown exception");
                    finish(false, OtaState::Failed, "OTA unknown exception");
                }
            });
    } catch (const std::exception& e) {
        AXLOGE("[OtaUpdater] failed to start worker thread: {}", e.what());
        OtaProgress failProg;
        {
            std::lock_guard<std::mutex> lock(m_impl->stateMutex);
            m_impl->progress.state = OtaState::Failed;
            m_impl->progress.errorMessage = std::string("Failed to start OTA thread: ") + e.what();
            failProg = m_impl->progress;
        }
        m_impl->running.store(false);
        if (onComplete) {
            m_impl->enqueueCallback([onComplete = std::move(onComplete), failProg = std::move(failProg)]() {
                onComplete(false, failProg);
            });
        }
    } catch (...) {
        m_impl->running.store(false);
    }
}

void OtaUpdater::cancel() {
    m_impl->cancelled.store(true);
}

void OtaUpdater::tick(float /*dt*/) {
    std::vector<std::function<void()>> callbacks;
    {
        std::lock_guard<std::mutex> lock(m_impl->queueMutex);
        callbacks.swap(m_impl->mainThreadQueue);
    }
    for (auto& cb : callbacks) {
        if (!cb) continue;
        try {
            cb();
        } catch (const std::exception& e) {
            AXLOGE("[OtaUpdater] tick callback std::exception: {}", e.what());
        } catch (...) {
            AXLOGE("[OtaUpdater] tick callback unknown exception");
        }
    }
}

OtaProgress OtaUpdater::getProgress() const {
    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
    return m_impl->progress;
}

bool OtaUpdater::isRunning() const {
    return m_impl->running.load();
}

std::string OtaUpdater::getCurrentVersion() const {
    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
    return m_impl->progress.localVersion.empty() ? "1.0.0" : m_impl->progress.localVersion;
}

std::string OtaUpdater::resolveLuaModulePath(const std::string& moduleName) const {
    if (moduleName.empty()) return {};
    std::string norm = toLowerAsciiCopy(moduleName);
    std::replace(norm.begin(), norm.end(), '/', '.');
    std::replace(norm.begin(), norm.end(), '\\', '.');
    if (norm.size() > 4 && norm.substr(norm.size() - 4) == ".lua") {
        norm.resize(norm.size() - 4);
    }
    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
    auto it = m_impl->luaModuleIndex.find(norm);
    return (it != m_impl->luaModuleIndex.end()) ? it->second : std::string{};
}

std::string OtaUpdater::resolveAssetPath(const std::string& assetName) const {
    if (assetName.empty()) return {};
    std::string norm = toLowerAsciiCopy(assetName);
    std::replace(norm.begin(), norm.end(), '\\', '/');
    while (!norm.empty() && norm.front() == '/') {
        norm.erase(norm.begin());
    }
    if (norm.rfind("public/res/", 0) == 0) {
        norm = "res/" + norm.substr(11);
    }
    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
    auto it = m_impl->assetPathIndex.find(norm);
    return (it != m_impl->assetPathIndex.end()) ? it->second : std::string{};
}

static std::atomic<bool> g_otaLuaAlive{false};
static std::atomic<bool> g_softRestartInFlight{false};
static int g_softRestartTargetTag = 0;

static lua_State* resolveOtaMainLuaThread(lua_State* L) {
    if (!L) return nullptr;
#ifdef LUA_RIDX_MAINTHREAD
    lua_rawgeti(L, LUA_REGISTRYINDEX, LUA_RIDX_MAINTHREAD);
    lua_State* mainL = lua_tothread(L, -1);
    lua_pop(L, 1);
    if (mainL) return mainL;
#endif
    return L;
}

void shutdownOtaUpdaterLua() {
    g_otaLuaAlive.store(false);
    g_softRestartInFlight.store(false);
    if (auto* dir = ax::Director::getInstance(); dir && dir->getScheduler()) {
        dir->getScheduler()->unschedule("__inuyasha_ota_soft_restart", &g_softRestartTargetTag);
    }
}

int registerOtaUpdaterLua(lua_State* L) {
    if (!L) return 0;
    g_otaLuaAlive.store(true);

    lua_CFunction l_resolveLuaModule = [](lua_State* L) -> int {
        size_t len = 0;
        const char* mod = luaL_optlstring(L, 1, "", &len);
        if (!mod || len == 0) {
            lua_pushnil(L);
            return 1;
        }
        const std::string rel = OtaUpdater::getInstance()->resolveLuaModulePath(std::string(mod, len));
        if (rel.empty()) {
            lua_pushnil(L);
        } else {
            lua_pushlstring(L, rel.data(), rel.size());
        }
        return 1;
    };

    lua_CFunction l_resolveAsset = [](lua_State* L) -> int {
        size_t len = 0;
        const char* name = luaL_optlstring(L, 1, "", &len);
        if (!name || len == 0) {
            lua_pushnil(L);
            return 1;
        }
        const std::string rel = OtaUpdater::getInstance()->resolveAssetPath(std::string(name, len));
        if (rel.empty()) {
            lua_pushnil(L);
        } else {
            lua_pushlstring(L, rel.data(), rel.size());
        }
        return 1;
    };

    lua_pushcfunction(L, l_resolveLuaModule);
    lua_setglobal(L, "__native_resolve_lua_module");
    lua_pushcfunction(L, l_resolveAsset);
    lua_setglobal(L, "__native_resolve_asset");

    lua_newtable(L);

    lua_CFunction l_checkAndUpdate = [](lua_State* L) -> int {
        int progressRef = LUA_NOREF;
        int completeRef = LUA_NOREF;
        if (lua_isfunction(L, 1)) {
            lua_pushvalue(L, 1);
            progressRef = luaL_ref(L, LUA_REGISTRYINDEX);
        }
        if (lua_isfunction(L, 2)) {
            lua_pushvalue(L, 2);
            completeRef = luaL_ref(L, LUA_REGISTRYINDEX);
        }

        lua_State* mainL = resolveOtaMainLuaThread(L);
        auto refs = std::make_shared<std::pair<int, int>>(progressRef, completeRef);

        OtaProgressCallback progCb;
        if (progressRef != LUA_NOREF) {
            progCb = [mainL, refs](const OtaProgress& p) {
                if (!g_otaLuaAlive.load() || !mainL || refs->first == LUA_NOREF) return;
                lua_rawgeti(mainL, LUA_REGISTRYINDEX, refs->first);
                if (lua_isfunction(mainL, -1)) {
                    pushOtaProgressTable(mainL, p);
                    if (lua_pcall(mainL, 1, 0, 0) != 0) {
                        lua_pop(mainL, 1);
                    }
                } else {
                    lua_pop(mainL, 1);
                }
            };
        }

        OtaCompletionCallback doneCb = [mainL, refs](bool updated, const OtaProgress& p) {
            if (!g_otaLuaAlive.load() || !mainL) {
                refs->first = LUA_NOREF;
                refs->second = LUA_NOREF;
                return;
            }
            if (refs->second != LUA_NOREF) {
                lua_rawgeti(mainL, LUA_REGISTRYINDEX, refs->second);
                if (lua_isfunction(mainL, -1)) {
                    lua_pushboolean(mainL, updated ? 1 : 0);
                    pushOtaProgressTable(mainL, p);
                    if (lua_pcall(mainL, 2, 0, 0) != 0) {
                        lua_pop(mainL, 1);
                    }
                } else {
                    lua_pop(mainL, 1);
                }
            }
            if (refs->first != LUA_NOREF) {
                luaL_unref(mainL, LUA_REGISTRYINDEX, refs->first);
                refs->first = LUA_NOREF;
            }
            if (refs->second != LUA_NOREF) {
                luaL_unref(mainL, LUA_REGISTRYINDEX, refs->second);
                refs->second = LUA_NOREF;
            }
        };

        OtaUpdater::getInstance()->checkAndUpdateAsync(std::move(progCb), std::move(doneCb));
        return 0;
    };
    lua_pushcfunction(L, l_checkAndUpdate);
    lua_setfield(L, -2, "checkAndUpdate");
    lua_pushcfunction(L, l_checkAndUpdate);
    lua_setfield(L, -2, "checkAndUpdateAsync");

    lua_CFunction l_getProgress = [](lua_State* L) -> int {
        pushOtaProgressTable(L, OtaUpdater::getInstance()->getProgress());
        return 1;
    };
    lua_pushcfunction(L, l_getProgress);
    lua_setfield(L, -2, "getProgress");

    lua_CFunction l_getCurrentVersion = [](lua_State* L) -> int {
        const std::string ver = OtaUpdater::getInstance()->getCurrentVersion();
        lua_pushlstring(L, ver.data(), ver.size());
        return 1;
    };
    lua_pushcfunction(L, l_getCurrentVersion);
    lua_setfield(L, -2, "getCurrentVersion");

    lua_CFunction l_isRunning = [](lua_State* L) -> int {
        lua_pushboolean(L, OtaUpdater::getInstance()->isRunning() ? 1 : 0);
        return 1;
    };
    lua_pushcfunction(L, l_isRunning);
    lua_setfield(L, -2, "isRunning");

    lua_CFunction l_cancel = [](lua_State* L) -> int {
        OtaUpdater::getInstance()->cancel();
        return 0;
    };
    lua_pushcfunction(L, l_cancel);
    lua_setfield(L, -2, "cancel");

    lua_CFunction l_applySearchPaths = [](lua_State* L) -> int {
        OtaUpdater::getInstance()->applySearchPaths();
        return 0;
    };
    lua_pushcfunction(L, l_applySearchPaths);
    lua_setfield(L, -2, "applySearchPaths");

    lua_CFunction l_purgeFileCache = [](lua_State* /*L*/) -> int {
        OtaUpdater::getInstance()->applySearchPaths();
        if (auto* fu = ax::FileUtils::getInstance()) {
            fu->purgeCachedEntries();
        }
        return 0;
    };
    lua_pushcfunction(L, l_purgeFileCache);
    lua_setfield(L, -2, "purgeFileCache");

    lua_CFunction l_softRestartGame = [](lua_State* L) -> int {
        size_t verLen = 0;
        const char* verStr = luaL_optlstring(L, 1, "", &verLen);
        std::string targetVer = (verStr && verLen > 0) ? std::string(verStr, verLen) : OtaUpdater::getInstance()->getCurrentVersion();
        lua_State* mainL = resolveOtaMainLuaThread(L);

        bool expected = false;
        if (!g_softRestartInFlight.compare_exchange_strong(expected, true)) {
            lua_pushboolean(L, 1);
            return 1;
        }

        auto* dir = ax::Director::getInstance();
        auto* sched = dir ? dir->getScheduler() : nullptr;
        if (!dir || !sched || !mainL) {
            g_softRestartInFlight.store(false);
            lua_pushboolean(L, 0);
            return 1;
        }

        // Frame-boundary Metal/GL-safe in-app soft reboot:
        //   Frame 1: unmount ALL active Lua scenes onto a pure C++ transition scene (zero Lua/Spine nodes).
        //   Frames 2..7: let Metal triple-buffered command queues & Axmol AutoreleasePool drain completely.
        //   Frame 8: purge FileUtils cache, refresh OTA search paths, evict unused Spine/SpriteFrame/Textures
        //            (NEVER Director::purgeCachedData() so outlined TTF FontAtlasCache stays 100% intact!),
        //            then invoke Lua `_G.__INU_EXECUTE_CLEAN_SOFT_REBOOT__(targetVer)`.
        struct SoftRestartState {
            int stage = 0; // 0 = popToRootScene if needed, 1 = replaceScene with pure C++ transition scene, 2 = drain 6 Metal frames & reload
            int frameCount = 0;
            std::string targetVer;
            lua_State* mainL = nullptr;
        };
        auto st = std::make_shared<SoftRestartState>();
        st->targetVer = std::move(targetVer);
        st->mainL = mainL;

        sched->unschedule("__inuyasha_ota_soft_restart", &g_softRestartTargetTag);
        sched->schedule(
            [st](float /*dt*/) {
                auto* director = ax::Director::getInstance();
                if (!director || !g_otaLuaAlive.load()) {
                    if (director && director->getScheduler()) {
                        director->getScheduler()->unschedule("__inuyasha_ota_soft_restart", &g_softRestartTargetTag);
                    }
                    g_softRestartInFlight.store(false);
                    return;
                }

                // Frame 0: if scene stack has nested pushed scenes, popToRootScene() on its OWN frame
                // (NEVER call popToRootScene() and replaceScene() in the same frame on Axmol 2.x!).
                if (st->stage == 0) {
                    st->stage = 1;
                    inuyasha::flushAsyncFileWrites();
#if INU_OTA_HAS_AUDIO_ENGINE
                    ax::AudioEngine::stopAll();
#endif
                    if (director->getRunningScene()) {
                        director->popToRootScene();
                        return;
                    }
                }

                if (st->stage == 1) {
                    st->stage = 2;
                    auto* transitionScene = ax::Scene::create();
                    if (transitionScene) {
                        const auto ws = director->getWinSize();
                        auto* bg = ax::LayerColor::create(ax::Color4B(10, 12, 20, 255), ws.width, ws.height);
                        if (bg) {
                            transitionScene->addChild(bg, 0);
                        }
                        const std::string statusText = st->targetVer.empty()
                            ? "Dang ap dung ban cap nhat moi..."
                            : ("Dang nap ban cap nhat " + st->targetVer + "...");
                        ax::Label* lbl = nullptr;
                        if (auto* fu = ax::FileUtils::getInstance(); fu && fu->isFileExist("UTMCAFETA.ttf")) {
                            const std::string vnText = st->targetVer.empty()
                                ? "Đang áp dụng bản cập nhật mới..."
                                : ("Đang nạp bản cập nhật " + st->targetVer + "...");
                            lbl = ax::Label::createWithTTF(vnText, "UTMCAFETA.ttf", 26.0f);
                        }
                        if (!lbl) {
                            lbl = ax::Label::createWithSystemFont(statusText, "Arial", 24.0f);
                        }
                        if (lbl) {
                            lbl->setTextColor(ax::Color4B(255, 232, 168, 255));
                            lbl->setPosition(ax::Vec2(ws.width * 0.5f, ws.height * 0.5f));
                            transitionScene->addChild(lbl, 1);
                        }
                        if (director->getRunningScene()) {
                            director->replaceScene(transitionScene);
                        } else {
                            director->runWithScene(transitionScene);
                        }
                    }
                    return;
                }

                st->frameCount++;
                if (st->frameCount < 6) {
                    return;
                }

                if (director->getScheduler()) {
                    director->getScheduler()->unschedule("__inuyasha_ota_soft_restart", &g_softRestartTargetTag);
                }

                // Force two full Lua GC cycles BEFORE evicting GPU caches so lingering Lua userdata
                // references drop C++ refcounts to 1 and stale textures/sprites actually free cleanly.
                lua_State* Lmain = st->mainL;
                if (Lmain && g_otaLuaAlive.load()) {
                    lua_gc(Lmain, LUA_GCCOLLECT, 0);
                    lua_gc(Lmain, LUA_GCCOLLECT, 0);
                }

                // Refresh OTA search paths & purge FileUtils path cache BEFORE clearing/reloading caches
                OtaUpdater::getInstance()->applySearchPaths();
                if (auto* fu = ax::FileUtils::getInstance()) {
                    fu->purgeCachedEntries();
                }

                // Safe cache eviction now that zero old Lua/Spine/Sprite nodes remain mounted.
                // CRITICAL: NEVER call director->purgeCachedData() (it wipes FontAtlasCache!).
                inuyasha::spine21::skeletonCacheClear();
                if (auto* sfc = ax::SpriteFrameCache::getInstance()) {
                    sfc->removeUnusedSpriteFrames();
                }
                if (auto* tc = director->getTextureCache()) {
                    tc->removeUnusedTextures();
                }

                g_softRestartInFlight.store(false);

                if (Lmain && g_otaLuaAlive.load()) {
                    lua_getglobal(Lmain, "__INU_EXECUTE_CLEAN_SOFT_REBOOT__");
                    if (lua_isfunction(Lmain, -1)) {
                        lua_pushlstring(Lmain, st->targetVer.data(), st->targetVer.size());
                        if (lua_pcall(Lmain, 1, 0, 0) != 0) {
                            const char* err = lua_tostring(Lmain, -1);
                            AXLOGE("[OtaUpdater] softRestartGame Lua callback error: {}", err ? err : "unknown");
                            lua_pop(Lmain, 1);
                        }
                    } else {
                        lua_pop(Lmain, 1);
                    }
                }
            },
            &g_softRestartTargetTag, 0.0f, false, "__inuyasha_ota_soft_restart");

        lua_pushboolean(L, 1);
        return 1;
    };
    lua_pushcfunction(L, l_softRestartGame);
    lua_setfield(L, -2, "softRestartGame");

    lua_pushcfunction(L, l_resolveLuaModule);
    lua_setfield(L, -2, "resolveLuaModule");

    lua_pushcfunction(L, l_resolveAsset);
    lua_setfield(L, -2, "resolveAsset");

    lua_pushvalue(L, -1);
    lua_setglobal(L, "InuOta");
    lua_setglobal(L, "OtaUpdater");
    return 0;
}

}  // namespace inuyasha
