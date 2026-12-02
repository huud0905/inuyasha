#pragma once

#include "axmol.h"

/**
 * Pure C++ Axmol 2.x Application Delegate for InuYasha Native Client
 * (Windows Win32, Android NDK, iOS — NO WebView).
 *
 * Bootstraps:
 *   1. Landscape 16:9 GL/RHI render view (design resolution 1136x640)
 *   2. Differential OTA overlay search-path priority (ota_overlay/ > Content/)
 *   3. Axmol LuaEngine + custom InuYasha C++->Lua bindings (IPlatform, Spine 2.1,
 *      NativeNetBridge, OtaUpdater, cjson, bit, crypto/MD5, greyscale shader compat)
 *   4. Per-frame native callback & network/OTA pump
 *   5. Executes `main.lua` (`src_override/main.lua` -> `src/main.lua`)
 */
class AppDelegate : private ax::Application {
public:
    AppDelegate();
    ~AppDelegate() override;

    void initGLContextAttrs() override;

    bool applicationDidFinishLaunching() override;
    void applicationDidEnterBackground() override;
    void applicationWillEnterForeground() override;

    static void toggleDesktopFullscreen();
    static void syncDesktopResolutionPolicy(float frameWidth, float frameHeight);

private:
    void configureSearchPaths();
    void configureResolution(ax::Director* director, ax::RenderView* renderView);
    void installNativeInputHandlers(ax::Director* director);
    void startNativePump(ax::Director* director);

    bool m_nativePumpScheduled = false;
    bool m_otaBootScheduled = false;
};
