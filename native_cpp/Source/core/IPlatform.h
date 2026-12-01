#pragma once

#include <cstdint>
#include <functional>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace inuyasha {

/**
 * Shared cross-platform SDK & OS abstraction contract for the pure C++
 * InuYasha native client (Windows Win32, Android NDK, iOS Obj-C++).
 *
 * Ownership:
 * - Header & base helpers / singleton registry: @cpp-core-lua (Source/core/)
 * - Win32 implementation: @cpp-platform-win (Source/platform/win32/IPlatformWin32.cpp)
 * - Android implementation: @codex-fanout (Source/platform/android/IPlatformAndroid.cpp)
 * - iOS implementation: @codex-fanout (Source/platform/ios/IPlatformIOS.mm)
 *
 * Each platform translation unit MUST implement:
 *   inuyasha::IPlatform* inuyasha::createPlatformInstance();
 */
class IPlatform {
public:
    using PlatformCallback = std::function<void(const std::string& result)>;

    static IPlatform* getInstance();
    static void destroyInstance();

    virtual ~IPlatform() = default;

    // --- Configuration key-value store (matches InuYasha Lua getConfigItem/setConfigItems) ---
    // Default keys seeded by initDefaultConfig():
    //   Channel = "mqkk"
    //   Debug = "0"
    //   LogInfo = "0"
    //   GodModel = "0"
    //   PartnerID = "1"
    //   Version = "1"
    //   ClientVersion = "1.0.0"
    //   ProjectName = "Inuyasha"
    //   LoginKey = "1d7f0abf-7822-4c68-a18a-48522680cfdf"
    //   ManageCenter = "https://inuyasha-web.huud09052009.workers.dev/API/ServerList_Client.ashx"
    //   ReleaseDomain = "https://inuyasha-web.huud09052009.workers.dev/"
    //   DebugDomain = "https://inuyasha-web.huud09052009.workers.dev/"
    //   CanLogout = "true"
    //   UserCenter = "false"
    //   GameForum = "false"
    //   FangChenMi = "0"
    //   OldDevice = "0"
    //   ObbMain = ""
    virtual std::string getConfigItem(const std::string& key) const;
    virtual void setConfigItems(const std::string& pipeSeparatedPairs);

    // --- Writable storage & backend base URL ---
    // Must return an existing writable directory path normalized with a trailing '/'.
    // Examples:
    //   Win32:   "%LOCALAPPDATA%/InuYashaNative/"
    //   Android: "<context.getFilesDir()>/InuYashaNative/"
    //   iOS:     "<NSDocumentDirectory>/InuYashaNative/"
    virtual std::string getWritableRootPath() const = 0;

    // Defaults to getWritableRootPath() + "ota_overlay/"
    virtual std::string getOtaOverlayPath() const;

    // Defaults to "https://inuyasha-web.huud09052009.workers.dev"
    virtual std::string getBackendBaseUrl() const;

    // --- Device identification & hardware telemetry ---
    virtual std::string getDeviceUUID() const = 0;
    virtual std::string getDeviceMAC() const = 0;
    virtual std::string getDeviceIMEI() const = 0;
    virtual std::string getOSType() const = 0;     // "windows", "android", "ios"
    virtual std::string getOSVersion() const = 0;
    virtual bool isLowMemory() const;

    // --- Lifecycle & telemetry hooks called by InuYasha Lua ---
    virtual void onEnter();
    virtual void onExit();
    virtual void destroy();
    virtual void dump(const std::string& message);
    virtual void stepInfo(const std::string& step,
                          const std::string& subStep,
                          const std::string& extInfo);
    virtual void cpInfo(const std::string& jsonInfo);
    virtual void advertise();

    // --- Account & SDK hooks ---
    virtual void login(PlatformCallback callback = nullptr);
    virtual void logout();

    // --- Payment / Recharge hooks ---
    virtual bool isRechargeSupported() const;
    virtual void rechargeBegin();
    virtual void recharge(const std::string& orderJson, PlatformCallback callback);
    virtual void rechargeEnd();

    // --- OS Integration / Native UI ---
    virtual bool openUrl(const std::string& url) = 0;
    virtual bool copyWords(const std::string& text) = 0;
    virtual int openWebView(float x, float y, float w, float h, const std::string& urlOrHtml);
    virtual void closeWebView(int viewId);
    virtual void share(const std::string& contentJson, PlatformCallback callback);
    virtual void sdkModuleOpt(const std::string& moduleName);

    // --- Thread-safe main-thread callback queue (pumped each frame by AppDelegate) ---
    void enqueueMainThreadCallback(std::function<void()> fn);
    void pumpMainThreadCallbacks();

protected:
    IPlatform();
    void initDefaultConfig();
    void setConfigValue(const std::string& key, const std::string& value);

    mutable std::mutex m_configMutex;
    std::unordered_map<std::string, std::string> m_config;

private:
    std::mutex m_callbackMutex;
    std::vector<std::function<void()>> m_pendingCallbacks;
};

// Factory symbol implemented once per target OS:
//   - Source/platform/win32/IPlatformWin32.cpp
//   - Source/platform/android/IPlatformAndroid.cpp
//   - Source/platform/ios/IPlatformIOS.mm
IPlatform* createPlatformInstance();

}  // namespace inuyasha
