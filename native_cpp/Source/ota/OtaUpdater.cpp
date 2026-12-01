#include "core/OtaUpdater.h"
#include "core/IPlatform.h"
#include "core/NativeNetBridge.h"

#include "axmol.h"
#include "rapidjson/document.h"
#include "rapidjson/stringbuffer.h"
#include "rapidjson/writer.h"

extern "C" {
#include "lua.h"
#include "lauxlib.h"
}

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <future>
#include <iomanip>
#include <mutex>
#include <sstream>
#include <thread>
#include <unordered_map>
#include <vector>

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

std::string mapKeyToOverlayPath(const std::string& key, const std::string& overlayDir) {
    std::string normOverlay = normalizeDir(overlayDir);
    if (key.rfind("public/src/", 0) == 0) {
        return normOverlay + "src/" + key.substr(11);
    }
    if (key.rfind("public/src_override/", 0) == 0) {
        return normOverlay + "src_override/" + key.substr(20);
    }
    if (key.rfind("native_cpp/Content/src_override/", 0) == 0) {
        return normOverlay + "src_override/" + key.substr(32);
    }
    if (key.rfind("public/res/", 0) == 0) {
        return normOverlay + "res/" + key.substr(11);
    }
    return normOverlay + key;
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

bool atomicWriteFile(const std::string& targetPath, const char* data, size_t size) {
    std::error_code ec;
    const std::filesystem::path dst(targetPath);
    const std::filesystem::path parent = dst.parent_path();
    if (!parent.empty()) {
        std::filesystem::create_directories(parent, ec);
    }

    const std::string tmpPath = targetPath + ".tmp";
    {
        std::ofstream out(tmpPath, std::ios::binary | std::ios::trunc);
        if (!out.is_open()) return false;
        if (data && size > 0) {
            out.write(data, static_cast<std::streamsize>(size));
        }
        out.flush();
        if (!out.good()) {
            out.close();
            std::filesystem::remove(tmpPath, ec);
            return false;
        }
    }

    std::filesystem::rename(tmpPath, dst, ec);
    if (ec) {
        // Windows fallback when destination already exists
        std::error_code rmEc;
        std::filesystem::remove(dst, rmEc);
        ec.clear();
        std::filesystem::rename(tmpPath, dst, ec);
        if (ec) {
            std::filesystem::remove(tmpPath, rmEc);
            return false;
        }
    }
    return true;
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
            promise.set_value(res);
        }
    }
};

bool fetchHttpSyncFromWorker(const HttpRequestOptions& opts,
                             int waitTimeoutSec,
                             const std::atomic<bool>& cancelled,
                             HttpResponseData& outResp) {
    auto state = std::make_shared<HttpPromiseState>();
    auto fut = state->promise.get_future();

    NativeNetBridge::getInstance()->sendHttpRequest(opts, [state](const HttpResponseData& res) {
        state->resolve(res);
    });

    const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(std::max(1, waitTimeoutSec));
    while (std::chrono::steady_clock::now() < deadline) {
        if (cancelled.load()) {
            return false;
        }
        if (fut.wait_for(std::chrono::milliseconds(100)) == std::future_status::ready) {
            outResp = fut.get();
            return true;
        }
    }
    return false;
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

    // Seed local version from overlay ota_manifest.json or bundled app_manifest.json if available
    if (m_impl->progress.localVersion.empty()) {
        std::string ver;
        std::unordered_map<std::string, std::string> dummy;
        const std::string overlayManifest = m_impl->config.overlayRootDir + "ota_manifest.json";
        std::error_code ec;
        if (!m_impl->config.overlayRootDir.empty() && std::filesystem::exists(overlayManifest, ec)) {
            std::ifstream f(overlayManifest, std::ios::binary);
            if (f.is_open()) {
                std::string content((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
                if (parseManifestJson(content, ver, dummy) && !ver.empty()) {
                    m_impl->progress.localVersion = ver;
                }
            }
        }
        if (m_impl->progress.localVersion.empty() && !m_impl->config.bundledManifestPath.empty()) {
            auto* fu = ax::FileUtils::getInstance();
            if (fu && fu->isFileExist(m_impl->config.bundledManifestPath)) {
                std::string content = fu->getStringFromFile(m_impl->config.bundledManifestPath);
                if (parseManifestJson(content, ver, dummy) && !ver.empty()) {
                    m_impl->progress.localVersion = ver;
                }
            }
        }
    }
}

const OtaConfig& OtaUpdater::getConfig() const {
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
    std::ifstream file(filePath, std::ios::binary);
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
}

void OtaUpdater::applySearchPaths() {
    std::string overlayDir;
    std::string bundledDir;
    {
        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
        overlayDir = normalizeDir(m_impl->config.overlayRootDir);
        bundledDir = normalizeDir(m_impl->config.bundledContentDir);
    }

    auto* fileUtils = ax::FileUtils::getInstance();
    if (!fileUtils) return;

    if (bundledDir.empty()) {
        bundledDir = normalizeDir(fileUtils->getDefaultResourceRootPath());
    }

    // Strict priority: ALL src_override dirs BEFORE ANY src dirs, then res dirs, then roots
    std::vector<std::string> rawPriority;
    if (!overlayDir.empty()) {
        rawPriority.push_back(overlayDir + "src_override/");
    }
    if (!bundledDir.empty()) {
        rawPriority.push_back(bundledDir + "src_override/");
        rawPriority.push_back(bundledDir + "Content/src_override/");
        rawPriority.push_back(bundledDir + "Resources/Content/src_override/");
    }
    rawPriority.push_back("src_override/");

    if (!overlayDir.empty()) {
        rawPriority.push_back(overlayDir + "src/");
    }
    if (!bundledDir.empty()) {
        rawPriority.push_back(bundledDir + "src/");
        rawPriority.push_back(bundledDir + "Content/src/");
        rawPriority.push_back(bundledDir + "Resources/Content/src/");
    }
    rawPriority.push_back("src/");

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

    if (!overlayDir.empty()) {
        pushResWithSubdirs(overlayDir + "res/", true);
    }
    if (!bundledDir.empty()) {
        const bool isAndroidAssets = (bundledDir == "assets/" || bundledDir.rfind("assets/", 0) == 0);
        pushResWithSubdirs(bundledDir + "res/", !isAndroidAssets);
        if (!isAndroidAssets) {
            pushResWithSubdirs(bundledDir + "Content/res/", true);
            pushResWithSubdirs(bundledDir + "Resources/Content/res/", true);
        }
    }
    pushResWithSubdirs("res/", false);

    if (!overlayDir.empty()) {
        rawPriority.push_back(overlayDir);
    }
    if (!bundledDir.empty()) {
        rawPriority.push_back(bundledDir);
    }

    std::vector<std::string> finalPaths;
    for (const auto& path : rawPriority) {
        std::string norm = normalizeDir(path);
        if (!norm.empty() && std::find(finalPaths.begin(), finalPaths.end(), norm) == finalPaths.end()) {
            finalPaths.push_back(norm);
        }
    }

    fileUtils->setSearchPaths(finalPaths);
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

    // Snapshot config and read bundled manifest on the main thread (FileUtils is main-thread safe,
    // including Android APK assets/ bundled manifest).
    OtaConfig cfg;
    {
        std::lock_guard<std::mutex> lock(m_impl->stateMutex);
        cfg = m_impl->config;
        m_impl->progress = OtaProgress();
        m_impl->progress.state = OtaState::CheckingManifest;
    }

    std::string bundledManifestJson;
    if (!cfg.bundledManifestPath.empty()) {
        auto* fu = ax::FileUtils::getInstance();
        if (fu && fu->isFileExist(cfg.bundledManifestPath)) {
            bundledManifestJson = fu->getStringFromFile(cfg.bundledManifestPath);
        }
    }

    if (m_impl->workerThread.joinable()) {
        m_impl->workerThread.join();
    }

    m_impl->workerThread = std::thread(
        [this, cfg = std::move(cfg), bundledManifestJson = std::move(bundledManifestJson),
         onProgress = std::move(onProgress), onComplete = std::move(onComplete)]() {
            auto finish = [this, &onComplete](bool updated, OtaState finalState, const std::string& errMsg) {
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
                    m_impl->enqueueCallback([onComplete, updated, finalProg = std::move(finalProg)]() {
                        onComplete(updated, finalProg);
                    });
                }
            };

            m_impl->postProgress(onProgress);

            // 1. Fetch remote app_manifest.json
            HttpRequestOptions reqOptions;
            reqOptions.method = "GET";
            reqOptions.url = cfg.manifestUrl;
            reqOptions.timeoutSec = cfg.requestTimeoutSec;

            HttpResponseData httpResp;
            if (!fetchHttpSyncFromWorker(reqOptions, cfg.requestTimeoutSec + 5, m_impl->cancelled, httpResp)) {
                finish(false, OtaState::Failed,
                       m_impl->cancelled.load() ? "OTA update cancelled" : "Manifest fetch timed out");
                return;
            }

            if (!httpResp.succeeded || httpResp.statusCode != 200 || httpResp.body.empty()) {
                finish(false, OtaState::Failed,
                       "Manifest fetch failed (HTTP " + std::to_string(httpResp.statusCode) + "): " + httpResp.errorMessage);
                return;
            }

            std::string remoteVersion = "r0";
            std::unordered_map<std::string, std::string> remoteHashes;
            if (!parseManifestJson(httpResp.body, remoteVersion, remoteHashes)) {
                finish(false, OtaState::Failed, "Invalid JSON in remote app_manifest.json");
                return;
            }

            // 2. Build baseline hashes: bundled app_manifest.json + overlay ota_manifest.json
            std::string localVersion = "r0";
            std::unordered_map<std::string, std::string> baselineHashes;
            if (!bundledManifestJson.empty()) {
                parseManifestJson(bundledManifestJson, localVersion, baselineHashes);
            }

            std::unordered_map<std::string, std::string> overlayHashes;
            const std::string overlayDir = normalizeDir(cfg.overlayRootDir);
            const std::string overlayManifestPath = overlayDir + "ota_manifest.json";
            std::error_code ec;
            if (!overlayDir.empty() && std::filesystem::exists(overlayManifestPath, ec)) {
                std::ifstream f(overlayManifestPath, std::ios::binary);
                if (f.is_open()) {
                    std::string content((std::istreambuf_iterator<char>(f)), std::istreambuf_iterator<char>());
                    std::string overlayVer;
                    if (parseManifestJson(content, overlayVer, overlayHashes)) {
                        if (!overlayVer.empty()) {
                            localVersion = overlayVer;
                        }
                        for (const auto& [k, v] : overlayHashes) {
                            baselineHashes[k] = v;
                        }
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

            // 3. Diff remote manifest against baseline + physical overlay files
            struct DownloadTask {
                std::string key;
                std::string expectedHash;
                std::string dstPath;
                std::string downloadUrl;
            };

            std::vector<DownloadTask> downloadTasks;
            std::unordered_map<std::string, std::string> updatedOverlayHashes = overlayHashes;
            const std::string baseUrl = normalizeDir(cfg.assetBaseUrl);

            for (const auto& [key, remoteHash] : remoteHashes) {
                if (isNativeAssetFiltered(key, cfg.onlyNativeAssets)) {
                    continue;
                }

                const std::string dstPath = mapKeyToOverlayPath(key, overlayDir);

                // If overlay manifest already has this exact hash and file exists on disk, skip
                auto ovIt = overlayHashes.find(key);
                if (ovIt != overlayHashes.end() && ovIt->second == remoteHash &&
                    std::filesystem::exists(dstPath, ec)) {
                    continue;
                }

                // If bundled manifest already has this exact hash and no stale overlay file shadows it, skip
                auto baseIt = baselineHashes.find(key);
                if (baseIt != baselineHashes.end() && baseIt->second == remoteHash &&
                    ovIt == overlayHashes.end() && !std::filesystem::exists(dstPath, ec)) {
                    continue;
                }

                // If physical file already exists in overlay with matching SHA-256 prefix, record & skip
                if (std::filesystem::exists(dstPath, ec)) {
                    const std::string diskHash = sha256FileHex(dstPath);
                    if (!diskHash.empty() && diskHash.rfind(remoteHash, 0) == 0) {
                        updatedOverlayHashes[key] = remoteHash;
                        continue;
                    }
                }

                downloadTasks.push_back({key, remoteHash, dstPath, baseUrl + key});
            }

            {
                std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                m_impl->progress.totalFiles = downloadTasks.size();
                m_impl->progress.completedFiles = 0;
                m_impl->progress.failedFiles = 0;
            }
            m_impl->postProgress(onProgress);

            if (downloadTasks.empty()) {
                if (!overlayDir.empty() && remoteVersion != localVersion) {
                    writeManifestFile(overlayManifestPath, remoteVersion, updatedOverlayHashes);
                }
                m_impl->enqueueCallback([this]() { applySearchPaths(); });
                {
                    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                    m_impl->progress.localVersion = remoteVersion;
                }
                finish(false, OtaState::UpToDate, "");
                return;
            }

            // 4. Concurrent bounded download worker pool
            const int maxConcurrent = std::clamp(cfg.maxConcurrentDownloads, 1, 16);
            std::atomic<size_t> nextIdx{0};
            std::mutex hashesMutex;
            std::vector<std::thread> workers;
            workers.reserve(static_cast<size_t>(maxConcurrent));

            for (int w = 0; w < maxConcurrent; ++w) {
                workers.emplace_back([this, &cfg, &nextIdx, &downloadTasks, &updatedOverlayHashes,
                                      &hashesMutex, &onProgress]() {
                    while (!m_impl->cancelled.load()) {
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

                        // Verify 12-hex SHA-256 prefix before replacing overlay file
                        const std::string computedHash = sha256Hex(
                            reinterpret_cast<const uint8_t*>(dlResp.body.data()), dlResp.body.size());
                        if (!task.expectedHash.empty() && computedHash.rfind(task.expectedHash, 0) != 0) {
                            {
                                std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                m_impl->progress.failedFiles++;
                            }
                            m_impl->postProgress(onProgress);
                            continue;
                        }

                        if (!atomicWriteFile(task.dstPath, dlResp.body.data(), dlResp.body.size())) {
                            {
                                std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                                m_impl->progress.failedFiles++;
                            }
                            m_impl->postProgress(onProgress);
                            continue;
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
                });
            }

            for (auto& worker : workers) {
                if (worker.joinable()) {
                    worker.join();
                }
            }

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
                if (!overlayDir.empty()) {
                    writeManifestFile(overlayManifestPath, remoteVersion, updatedOverlayHashes);
                }
                m_impl->enqueueCallback([this]() { applySearchPaths(); });
                {
                    std::lock_guard<std::mutex> lock(m_impl->stateMutex);
                    m_impl->progress.localVersion = remoteVersion;
                }
                finish(completedCount > 0, OtaState::Completed, "");
            } else {
                // Persist partial progress hashes so next retry skips already-verified files
                if (!overlayDir.empty() && completedCount > 0) {
                    writeManifestFile(overlayManifestPath, localVersion, updatedOverlayHashes);
                }
                finish(false, OtaState::Failed,
                       m_impl->cancelled.load()
                           ? "OTA update cancelled"
                           : ("Failed to download " + std::to_string(failedCount) + " file(s)"));
            }
        });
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
        if (cb) cb();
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

int registerOtaUpdaterLua(lua_State* L) {
    if (!L) return 0;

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

        auto refs = std::make_shared<std::pair<int, int>>(progressRef, completeRef);

        OtaProgressCallback progCb;
        if (progressRef != LUA_NOREF) {
            progCb = [L, refs](const OtaProgress& p) {
                if (refs->first == LUA_NOREF) return;
                lua_rawgeti(L, LUA_REGISTRYINDEX, refs->first);
                if (lua_isfunction(L, -1)) {
                    pushOtaProgressTable(L, p);
                    if (lua_pcall(L, 1, 0, 0) != 0) {
                        lua_pop(L, 1);
                    }
                } else {
                    lua_pop(L, 1);
                }
            };
        }

        OtaCompletionCallback doneCb = [L, refs](bool updated, const OtaProgress& p) {
            if (refs->second != LUA_NOREF) {
                lua_rawgeti(L, LUA_REGISTRYINDEX, refs->second);
                if (lua_isfunction(L, -1)) {
                    lua_pushboolean(L, updated ? 1 : 0);
                    pushOtaProgressTable(L, p);
                    if (lua_pcall(L, 2, 0, 0) != 0) {
                        lua_pop(L, 1);
                    }
                } else {
                    lua_pop(L, 1);
                }
            }
            if (refs->first != LUA_NOREF) {
                luaL_unref(L, LUA_REGISTRYINDEX, refs->first);
                refs->first = LUA_NOREF;
            }
            if (refs->second != LUA_NOREF) {
                luaL_unref(L, LUA_REGISTRYINDEX, refs->second);
                refs->second = LUA_NOREF;
            }
        };

        OtaUpdater::getInstance()->checkAndUpdateAsync(std::move(progCb), std::move(doneCb));
        return 0;
    };
    lua_pushcfunction(L, l_checkAndUpdate);
    lua_setfield(L, -2, "checkAndUpdate");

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

    lua_setglobal(L, "OtaUpdater");
    return 0;
}

}  // namespace inuyasha
