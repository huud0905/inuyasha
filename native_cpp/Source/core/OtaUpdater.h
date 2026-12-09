#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <memory>
#include <string>

struct lua_State;

namespace inuyasha {

enum class OtaState : int {
    Idle = 0,
    CheckingManifest = 1,
    Downloading = 2,
    Applying = 3,
    UpToDate = 4,
    Completed = 5,
    Failed = 6
};

/**
 * Configuration for differential OTA asset updates against
 * https://inuyasha-web.huud09052009.workers.dev/public/app_manifest.json
 *
 * Manifest JSON schema:
 * {
 *   "version": "r128",
 *   "generatedAt": "...",
 *   "fileCount": 9607,
 *   "totalBytes": 304181085,
 *   "files": {
 *     "public/src/main.lua": "<12-hex-sha256-prefix>",
 *     "public/res/UTMCAFETA.ttf": "<12-hex-sha256-prefix>",
 *     ...
 *   }
 * }
 *
 * When `onlyNativeAssets` is true, only entries starting with
 * "public/src/" (excluding web JSON bundles `lua_boot_bundle.json`,
 * `lua_manifest.json`, `chunks/`) and "public/res/" are synced into
 * `<overlayRootDir>/src/...` and `<overlayRootDir>/res/...`.
 */
struct OtaConfig {
    std::string manifestUrl = "https://inuyasha.onrender.com/public/app_manifest.json";
    std::string assetBaseUrl = "https://inuyasha.onrender.com/";
    std::string codeBaseUrl = "https://inuyasha.onrender.com/";
    std::string resCdnBaseUrl = "https://inuyasha-web.huud09052009.workers.dev/";
    std::string bundledContentDir;     // Bundled Content/ directory (empty -> Axmol default resource root)
    std::string bundledManifestPath;   // Bundled app_manifest.json path inside Content/
    std::string overlayRootDir;        // Writable ota_overlay/ directory (trailing '/')
    int maxConcurrentDownloads = 4;
    int connectTimeoutSec = 10;
    int requestTimeoutSec = 30;
    bool onlyNativeAssets = true;
};

struct OtaProgress {
    OtaState state = OtaState::Idle;
    std::string localVersion;
    std::string remoteVersion;
    size_t totalFiles = 0;
    size_t completedFiles = 0;
    size_t failedFiles = 0;
    uint64_t downloadedBytes = 0;
    std::string currentFile;
    std::string errorMessage;
};

using OtaProgressCallback = std::function<void(const OtaProgress&)>;
using OtaCompletionCallback = std::function<void(bool updated, const OtaProgress&)>;

/**
 * Differential OTA Updater contract.
 * Implementation owned by @codex-fanout in Source/ota/OtaUpdater.cpp.
 */
class OtaUpdater {
public:
    static OtaUpdater* getInstance();
    static void destroyInstance();

    void configure(const OtaConfig& config);
    OtaConfig getConfig() const;

    /**
     * Configures Axmol FileUtils search paths so OTA overlay files ALWAYS take
     * precedence over bundled Content/ assets:
     *   1. <overlayRootDir>/src_override/
     *   2. <overlayRootDir>/src/
     *   3. <overlayRootDir>/res/
     *   4. <overlayRootDir>/
     *   5. <bundledContentDir>/src_override/
     *   6. <bundledContentDir>/src/
     *   7. <bundledContentDir>/res/
     *   8. <bundledContentDir>/
     */
    void applySearchPaths();

    /**
     * Fetches remote app_manifest.json, compares hashes against local
     * ota_manifest.json + bundled app_manifest.json, downloads changed files
     * concurrently into <overlayRootDir>/, persists updated ota_manifest.json,
     * and refreshes FileUtils search paths.
     *
     * Callbacks are dispatched on the main thread when tick() runs.
     */
    void checkAndUpdateAsync(OtaProgressCallback onProgress = nullptr,
                             OtaCompletionCallback onComplete = nullptr);

    void cancel();

    /** Pump main-thread progress/completion callbacks (called each frame by AppDelegate). */
    void tick(float dt);

    OtaProgress getProgress() const;
    bool isRunning() const;
    std::string getCurrentVersion() const;

    /** O(1) case-insensitive Lua module -> exact relative script path resolver built from app_manifest.json. */
    std::string resolveLuaModulePath(const std::string& moduleName) const;

    /** O(1) case-insensitive asset filename/subpath -> exact relative res/ path resolver. */
    std::string resolveAssetPath(const std::string& assetName) const;

    /** Lowercase SHA-256 hex digest helpers (64 hex chars; prefix matches app_manifest.json). */
    static std::string sha256Hex(const uint8_t* data, size_t len);
    static std::string sha256FileHex(const std::string& filePath);

private:
    OtaUpdater();
    ~OtaUpdater();
    OtaUpdater(const OtaUpdater&) = delete;
    OtaUpdater& operator=(const OtaUpdater&) = delete;

    struct Impl;
    std::unique_ptr<Impl> m_impl;
};

/** Optional Lua binding helper exposing global `OtaUpdater` table to Lua. */
int registerOtaUpdaterLua(lua_State* L);
void shutdownOtaUpdaterLua();

}  // namespace inuyasha
