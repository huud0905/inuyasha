#include "AppDelegate.h"

#include "core/IPlatform.h"
#include "core/LuaCompatBindings.h"
#include "core/NativeNetBridge.h"
#include "core/OtaUpdater.h"
#include "core/Spine21Binding.h"
#include "base/StencilStateManager.h"

#include <algorithm>
#include <fstream>
#include <string>
#include <vector>

#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#if __has_include("main.h")
#include "main.h"
#define INU_HAS_WIN32_MAIN_H 1
#endif
#endif

#if __has_include("audio/AudioEngine.h")
#include "audio/AudioEngine.h"
#define INU_HAS_AUDIO_ENGINE 1
#else
#define INU_HAS_AUDIO_ENGINE 0
#endif

#if __has_include("scripting/lua-bindings/manual/LuaEngine.h")
#include "scripting/lua-bindings/manual/LuaEngine.h"
#elif __has_include("lua-bindings/manual/LuaEngine.h")
#include "lua-bindings/manual/LuaEngine.h"
#elif __has_include("lua/LuaEngine.h")
#include "lua/LuaEngine.h"
#else
#include "LuaEngine.h"
#endif

#if __has_include("lua-bindings/manual/ui/axlua_ui_manual.hpp")
#include "lua-bindings/manual/network/axlua_network_manual.h"
#include "lua-bindings/manual/cocostudio/axlua_cocostudio_manual.hpp"
#include "lua-bindings/manual/extension/axlua_extension_manual.h"
#include "lua-bindings/manual/ui/axlua_ui_manual.hpp"
#include "lua-bindings/manual/audioengine/axlua_audioengine_manual.h"
#define INU_HAS_AXMOL_LUA_EXT_MODULES 1
#elif __has_include("scripting/lua-bindings/manual/ui/axlua_ui_manual.hpp")
#include "scripting/lua-bindings/manual/network/axlua_network_manual.h"
#include "scripting/lua-bindings/manual/cocostudio/axlua_cocostudio_manual.hpp"
#include "scripting/lua-bindings/manual/extension/axlua_extension_manual.h"
#include "scripting/lua-bindings/manual/ui/axlua_ui_manual.hpp"
#include "scripting/lua-bindings/manual/audioengine/axlua_audioengine_manual.h"
#define INU_HAS_AXMOL_LUA_EXT_MODULES 1
#else
#define INU_HAS_AXMOL_LUA_EXT_MODULES 0
#endif

USING_NS_AX;

namespace {

constexpr float kDesignWidth = 1136.0f;
constexpr float kDesignHeight = 640.0f;
constexpr float kDesktopWindowWidth = 1280.0f;
constexpr float kDesktopWindowHeight = 720.0f;
constexpr const char* kNativePumpKey = "__inuyasha_native_pump";
constexpr const char* kOtaBootKey = "__inuyasha_ota_boot";

#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
bool g_isFullscreen = false;
constexpr float kDesktopExactFitMinAspect = 14.0f / 9.0f;
constexpr float kDesktopExactFitMaxAspect = 24.0f / 9.0f;

ResolutionPolicy chooseDesktopFitPolicy(float frameWidth, float frameHeight) {
    if (frameWidth <= 0.0f || frameHeight <= 0.0f) {
        return ResolutionPolicy::EXACT_FIT;
    }
    const float aspect = frameWidth / frameHeight;
    return (aspect >= kDesktopExactFitMinAspect && aspect <= kDesktopExactFitMaxAspect)
        ? ResolutionPolicy::EXACT_FIT
        : ResolutionPolicy::SHOW_ALL;
}
#endif

std::string normalizeTrailingSlash(std::string p) {
    std::replace(p.begin(), p.end(), '\\', '/');
    if (!p.empty() && p.back() != '/') {
        p.push_back('/');
    }
    return p;
}

std::string getExecutableDirUtf8() {
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32)
    wchar_t buf[MAX_PATH * 4] = {};
    DWORD len = GetModuleFileNameW(nullptr, buf, static_cast<DWORD>(std::size(buf)));
    if (len > 0 && len < std::size(buf)) {
        std::wstring wpath(buf, len);
        size_t pos = wpath.find_last_of(L"\\/");
        if (pos != std::wstring::npos) {
            wpath = wpath.substr(0, pos + 1);
            int utf8Len = WideCharToMultiByte(CP_UTF8, 0, wpath.data(), static_cast<int>(wpath.size()), nullptr, 0, nullptr, nullptr);
            if (utf8Len > 0) {
                std::string out(static_cast<size_t>(utf8Len), '\0');
                WideCharToMultiByte(CP_UTF8, 0, wpath.data(), static_cast<int>(wpath.size()), out.data(), utf8Len, nullptr, nullptr);
                return normalizeTrailingSlash(out);
            }
        }
    }
#endif
    return {};
}

void appendBootLog(const std::string& line) {
    AXLOGI("[InuYashaNative] {}", line);
    auto* fu = FileUtils::getInstance();
    if (!fu) return;
    const std::string logPath = fu->getWritablePath() + "inuyasha_boot.log";
    std::ofstream ofs(logPath, std::ios::out | std::ios::app);
    if (ofs.is_open()) {
        ofs << "[AppDelegate] " << line << "\n";
    }
}

void showFatalBootAlert(const std::string& message) {
    appendBootLog("FATAL: " + message);
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32)
    int wlen = MultiByteToWideChar(CP_UTF8, 0, message.data(), static_cast<int>(message.size()), nullptr, 0);
    std::wstring wmsg(wlen > 0 ? static_cast<size_t>(wlen) : 0, L'\0');
    if (wlen > 0) {
        MultiByteToWideChar(CP_UTF8, 0, message.data(), static_cast<int>(message.size()), wmsg.data(), wlen);
    }
    MessageBoxW(nullptr, wmsg.c_str(), L"InuYasha - Startup Error", MB_OK | MB_ICONERROR);
#endif
}

}  // namespace

AppDelegate::AppDelegate() = default;

AppDelegate::~AppDelegate() {
    auto* director = Director::getInstance();
    if (director && director->getScheduler()) {
        if (m_nativePumpScheduled) {
            director->getScheduler()->unschedule(kNativePumpKey, this);
            m_nativePumpScheduled = false;
        }
        if (m_otaBootScheduled) {
            director->getScheduler()->unschedule(kOtaBootKey, this);
            m_otaBootScheduled = false;
        }
    }

    inuyasha::OtaUpdater::getInstance()->cancel();
    inuyasha::shutdownOtaUpdaterLua();
    inuyasha::spine21::shutdownSpine21Lua();
    inuyasha::OtaUpdater::destroyInstance();
    inuyasha::NativeNetBridge::getInstance()->shutdown();
    inuyasha::flushAsyncFileWrites();
    inuyasha::shutdownLuaCompatBindings();

#if INU_HAS_AUDIO_ENGINE
    AudioEngine::end();
#endif

    inuyasha::NativeNetBridge::destroyInstance();
    inuyasha::IPlatform::destroyInstance();
}

void AppDelegate::initGLContextAttrs() {
    GLContextAttrs glContextAttrs = {8, 8, 8, 8, 24, 8, 0};
    RenderView::setGLContextAttrs(glContextAttrs);
}

void AppDelegate::configureResolution(Director* director, RenderView* renderView) {
    const auto frameSize = renderView->getFrameSize();
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
    // Desktop: fit snugly inside windowed, maximized, and F11 fullscreen frames with ZERO top/bottom clipping
    const ResolutionPolicy policy = chooseDesktopFitPolicy(frameSize.width, frameSize.height);
    renderView->setDesignResolutionSize(kDesignWidth, kDesignHeight, policy);
#else
    const float frameAspect = (frameSize.height > 0.0f)
        ? (frameSize.width / frameSize.height)
        : (kDesignWidth / kDesignHeight);
    const float designAspect = kDesignWidth / kDesignHeight;

    // Preserve full 1136x640 landscape gameplay area with zero black bars or UI clipping
    const ResolutionPolicy policy = (frameAspect >= designAspect)
        ? ResolutionPolicy::FIXED_HEIGHT
        : ResolutionPolicy::FIXED_WIDTH;
    renderView->setDesignResolutionSize(kDesignWidth, kDesignHeight, policy);
#endif
    director->setContentScaleFactor(1.0f);
}

void AppDelegate::syncDesktopResolutionPolicy(float frameWidth, float frameHeight) {
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
    if (frameWidth <= 0.0f || frameHeight <= 0.0f) return;
    auto* director = Director::getInstance();
    if (!director) return;
    auto* renderView = director->getRenderView();
    if (!renderView) return;

    const auto curFrame = renderView->getFrameSize();
    if (std::abs(curFrame.width - frameWidth) > 0.5f ||
        std::abs(curFrame.height - frameHeight) > 0.5f) {
        renderView->setFrameSize(frameWidth, frameHeight);
    }

    auto designSize = renderView->getDesignResolutionSize();
    if (designSize.width <= 0.0f || designSize.height <= 0.0f) {
        designSize.width = kDesignWidth;
        designSize.height = kDesignHeight;
    }
    const ResolutionPolicy policy = chooseDesktopFitPolicy(frameWidth, frameHeight);
    renderView->setDesignResolutionSize(designSize.width, designSize.height, policy);
    director->setViewport();
#else
    (void)frameWidth;
    (void)frameHeight;
#endif
}

void AppDelegate::configureSearchPaths() {
    auto* platform = inuyasha::IPlatform::getInstance();
    auto* fileUtils = FileUtils::getInstance();

    const std::string overlayRoot = normalizeTrailingSlash(platform->getOtaOverlayPath());
    std::string bundledRoot;
#if (AX_TARGET_PLATFORM == AX_PLATFORM_ANDROID)
    bundledRoot = "assets/";
#elif (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32)
    bundledRoot = getExecutableDirUtf8();
    if (bundledRoot.empty()) {
        bundledRoot = normalizeTrailingSlash(fileUtils->getDefaultResourceRootPath());
    }
#else
    bundledRoot = normalizeTrailingSlash(fileUtils->getDefaultResourceRootPath());
#endif
    appendBootLog("bundledRoot=" + bundledRoot + " overlayRoot=" + overlayRoot);

    // Ensure writable OTA overlay directories exist
    if (!overlayRoot.empty()) {
        fileUtils->createDirectory(overlayRoot);
        fileUtils->createDirectory(overlayRoot + "src_override/");
        fileUtils->createDirectory(overlayRoot + "src/");
        fileUtils->createDirectory(overlayRoot + "res/");
    }

    // Configure differential OTA updater & immediately apply search path priority:
    //   ota_overlay/{src_override,src,res} (only when active) BEFORE bundled Content/{src_override,src,res}
    inuyasha::OtaConfig otaCfg;
    otaCfg.manifestUrl = "https://play.khuyendaxoa.com/public/app_manifest.json";
    otaCfg.assetBaseUrl = "https://play.khuyendaxoa.com/";
    otaCfg.codeBaseUrl = "https://play.khuyendaxoa.com/";
    otaCfg.resCdnBaseUrl = "https://inuyasha-web.huud09052009.workers.dev/";
    otaCfg.bundledContentDir = bundledRoot;
#if (AX_TARGET_PLATFORM == AX_PLATFORM_ANDROID)
    otaCfg.bundledManifestPath = "assets/app_manifest.json";
#else
    otaCfg.bundledManifestPath = bundledRoot + "Content/app_manifest.json";
#endif
    otaCfg.overlayRootDir = overlayRoot;
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
    otaCfg.maxConcurrentDownloads = 6;
#else
    otaCfg.maxConcurrentDownloads = 4;
#endif
    otaCfg.onlyNativeAssets = true;

    auto* ota = inuyasha::OtaUpdater::getInstance();
    ota->configure(otaCfg);
    ota->applySearchPaths();
}

void AppDelegate::toggleDesktopFullscreen() {
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) && defined(INU_HAS_WIN32_MAIN_H)
    // Single source of truth on Win32: borderless fullscreen managed by proj.win32/main.cpp
    inuyasha::win32::ToggleFullscreen();
#elif (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
    auto* director = Director::getInstance();
    auto* renderView = director ? dynamic_cast<RenderViewImpl*>(director->getRenderView()) : nullptr;
    if (!renderView) return;
    g_isFullscreen = !g_isFullscreen;
    if (g_isFullscreen) {
        renderView->setFullscreen();
    } else {
        renderView->setWindowed(static_cast<int>(kDesktopWindowWidth),
                                static_cast<int>(kDesktopWindowHeight));
    }
    const auto fs = renderView->getFrameSize();
    syncDesktopResolutionPolicy(fs.width, fs.height);
#endif
}

void AppDelegate::installNativeInputHandlers(Director* director) {
    auto* dispatcher = director->getEventDispatcher();
    if (!dispatcher) return;

    auto* keyListener = EventListenerKeyboard::create();
    keyListener->onKeyReleased = [](EventKeyboard::KeyCode keyCode, Event*) {
        if (keyCode == EventKeyboard::KeyCode::KEY_F11) {
#if !((AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) && defined(INU_HAS_WIN32_MAIN_H))
            AppDelegate::toggleDesktopFullscreen();
#endif
        } else if (keyCode == EventKeyboard::KeyCode::KEY_BACK ||
                   keyCode == EventKeyboard::KeyCode::KEY_ESCAPE) {
            inuyasha::dispatchLifecycleEvent("KeyBack");
        }
    };
    dispatcher->addEventListenerWithFixedPriority(keyListener, 1);
}

// Lấy truy cập vào biến private s_layer của StencilStateManager qua đặc tả mẫu friend hợp chuẩn C++
template <int* Layer>
struct StencilLayerAccess {
    friend int& stencilLayer() { return *Layer; }
};
int& stencilLayer();
template struct StencilLayerAccess<&ax::StencilStateManager::s_layer>;

// Cài đặt bộ bảo vệ stencil để tự động sửa lỗi kẹt lớp stencil trước mỗi khung hình vẽ
static void installStencilGuard(Director* director) {
    if (!director) return;
    auto* dispatcher = director->getEventDispatcher();
    if (!dispatcher) return;

    dispatcher->addCustomEventListener(Director::EVENT_BEFORE_DRAW, [](EventCustom*) {
        if (stencilLayer() != -1) {
            static int resetCount = 0;
            if (resetCount < 5) {
                resetCount++;
                appendBootLog("Stencil layer was " + std::to_string(stencilLayer()) + ", reset to -1");
            }
            stencilLayer() = -1;
        }
    });
}

void AppDelegate::startNativePump(Director* director) {
    if (m_nativePumpScheduled || !director || !director->getScheduler()) return;
    director->getScheduler()->schedule(
        [](float dt) {
            inuyasha::IPlatform::getInstance()->pumpMainThreadCallbacks();
            inuyasha::OtaUpdater::getInstance()->tick(dt);
            inuyasha::NativeNetBridge::getInstance()->tick(dt);
        },
        this, 0.0f, false, kNativePumpKey);
    m_nativePumpScheduled = true;
}

bool AppDelegate::applicationDidFinishLaunching() {
    auto* director = Director::getInstance();
    auto* renderView = director->getRenderView();
    if (!renderView) {
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
        float initW = kDesktopWindowWidth;
        float initH = kDesktopWindowHeight;
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) && defined(INU_HAS_WIN32_MAIN_H)
        int fittedW = static_cast<int>(kDesktopWindowWidth);
        int fittedH = static_cast<int>(kDesktopWindowHeight);
        inuyasha::win32::ComputeInitialClientSize(fittedW, fittedH);
        initW = static_cast<float>(fittedW);
        initH = static_cast<float>(fittedH);
#endif
        renderView = RenderViewImpl::createWithRect(
            "InuYasha",
            Rect(0, 0, initW, initH),
            1.0f,
            true);
#else
        renderView = RenderViewImpl::create("InuYasha");
#endif
        director->setRenderView(renderView);
    }
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) && defined(INU_HAS_WIN32_MAIN_H)
    inuyasha::win32::AttachCurrentThreadGameWindow();
#endif

    director->setStatsDisplay(false);
    director->setAnimationInterval(1.0f / 60.0f);
    configureResolution(director, renderView);

    // 1. Initialize platform + network backend URL + OTA search path priority
    auto* platform = inuyasha::IPlatform::getInstance();
    auto* netBridge = inuyasha::NativeNetBridge::getInstance();
    netBridge->setBackendBaseUrl(platform->getBackendBaseUrl());
    netBridge->initializeOnMainThread();
    configureSearchPaths();

    // 2. Initialize Axmol LuaEngine & Lua module search paths
    auto* engine = LuaEngine::getInstance();
    ScriptEngineManager::getInstance()->setScriptEngine(engine);

    auto* stack = engine->getLuaStack();
    lua_State* L = stack ? stack->getLuaState() : nullptr;
    if (!L) {
        AXLOGE("[InuYashaNative] Failed to initialize Axmol LuaEngine state");
        return false;
    }

    // LuaStack::addSearchPath prepends to package.path, so iterate from lowest to highest priority
    // to guarantee src_override/ ALWAYS precedes src/ (e.g. src_override/cocos/init.lua before src/cocos/init.lua).
    std::vector<std::string> luaSearchPaths;
    auto pushLuaPath = [&luaSearchPaths](const std::string& dir) {
        if (dir.empty()) return;
        std::string clean = dir;
        while (!clean.empty() && clean.back() == '/') {
            clean.pop_back();
        }
        if (clean.empty()) return;
        if (std::find(luaSearchPaths.begin(), luaSearchPaths.end(), clean) == luaSearchPaths.end()) {
            luaSearchPaths.push_back(clean);
        }
    };
    const std::string overlayRoot = normalizeTrailingSlash(platform->getOtaOverlayPath());
    if (!overlayRoot.empty()) {
        pushLuaPath(overlayRoot + "src_override");
    }
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32)
    const std::string exeDir = getExecutableDirUtf8();
    if (!exeDir.empty()) {
        pushLuaPath(exeDir + "src_override");
        pushLuaPath(exeDir + "Content/src_override");
    }
#elif (AX_TARGET_PLATFORM == AX_PLATFORM_IOS)
    const std::string resRoot = normalizeTrailingSlash(FileUtils::getInstance()->getDefaultResourceRootPath());
    if (!resRoot.empty()) {
        pushLuaPath(resRoot + "src_override");
        pushLuaPath(resRoot + "Content/src_override");
    }
#elif (AX_TARGET_PLATFORM == AX_PLATFORM_ANDROID)
    pushLuaPath("assets/src_override");
#endif
    pushLuaPath("src_override");
    pushLuaPath("Content/src_override");

    if (!overlayRoot.empty()) {
        pushLuaPath(overlayRoot + "src");
    }
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32)
    if (!exeDir.empty()) {
        pushLuaPath(exeDir + "src");
        pushLuaPath(exeDir + "Content/src");
    }
#elif (AX_TARGET_PLATFORM == AX_PLATFORM_IOS)
    if (!resRoot.empty()) {
        pushLuaPath(resRoot + "src");
        pushLuaPath(resRoot + "Content/src");
    }
#elif (AX_TARGET_PLATFORM == AX_PLATFORM_ANDROID)
    pushLuaPath("assets/src");
#endif
    pushLuaPath("src");
    pushLuaPath("Content/src");

    for (auto it = luaSearchPaths.rbegin(); it != luaSearchPaths.rend(); ++it) {
        stack->addSearchPath(it->c_str());
    }

    // 3. Register Axmol built-in Lua modules (axui.*, axext.*, ccs.*, AudioEngine, network)
    //    WITHOUT FairyGUI (since AX_ENABLE_EXT_SPINE=OFF and libfairygui GLoader3D references Spine 4.x),
    //    then wire InuYasha native C++->Lua bindings (Spine 2.1.27, NativeNetBridge, OtaUpdater, IPlatform)
#if INU_HAS_AXMOL_LUA_EXT_MODULES
    register_network_module(L);
    register_cocostudio_module(L);
    register_ui_module(L);
    register_extension_module(L);
    register_audioengine_module(L);
#endif
    inuyasha::registerAllNativeLuaBindings(L);

    // 4. Start per-frame native callback pump & desktop/mobile key handlers
    installNativeInputHandlers(director);
    startNativePump(director);
    installStencilGuard(director);

    // 5. Fallback safety OTA check 8s after boot ONLY if BootLoadingScene has not already
    //    started or finished the mandatory pre-login OTA check (avoids duplicate worker runs)
    if (director->getScheduler() && !m_otaBootScheduled) {
        m_otaBootScheduled = true;
        director->getScheduler()->schedule(
            [this](float) {
                if (auto* dir = Director::getInstance(); dir && dir->getScheduler()) {
                    dir->getScheduler()->unschedule(kOtaBootKey, this);
                }
                m_otaBootScheduled = false;
                auto* ota = inuyasha::OtaUpdater::getInstance();
                if (!ota || ota->isRunning() || ota->getProgress().state != inuyasha::OtaState::Idle) {
                    return;
                }
                ota->checkAndUpdateAsync(
                    nullptr,
                    [](bool updated, const inuyasha::OtaProgress& prog) {
                        if (updated) {
                            appendBootLog("OTA overlay updated to " + prog.remoteVersion +
                                          " (" + std::to_string(prog.completedFiles) + " files)");
                        } else {
                            appendBootLog("OTA check finished: version=" + prog.localVersion +
                                          " state=" + std::to_string(static_cast<int>(prog.state)));
                        }
                    });
            },
            this, 0.0f, 0u, 8.0f, false, kOtaBootKey);
    }

    // 6. Boot Lua entry point (resolves `src_override/main.lua` -> `src/main.lua`)
    auto* fu = FileUtils::getInstance();
    std::string entryScript = "src_override/main.lua";
    if (!fu->isFileExist(entryScript)) {
        entryScript = "main.lua";
    }
    const std::string resolvedEntry = fu->fullPathForFilename(entryScript);
    appendBootLog("Executing Lua entry: " + entryScript + " -> " + resolvedEntry);

    if (resolvedEntry.empty() && !fu->isFileExist(entryScript)) {
        showFatalBootAlert(
            "Khong tim thay thu muc Content/src_override/main.lua!\n"
            "Vui long giai nen day du file ZIP hoac cai dat bang file InuYasha-Windows-Setup.exe.\n"
            "Log: " + fu->getWritablePath() + "inuyasha_boot.log");
        return false;
    }

    if (engine->executeScriptFile(entryScript.c_str()) != 0) {
        showFatalBootAlert(
            "Khoi dong Lua that bai (" + entryScript + ").\n"
            "Xem chi tiet tai: " + fu->getWritablePath() + "inuyasha_boot.log");
        return false;
    }

    appendBootLog("applicationDidFinishLaunching OK");
    return true;
}

void AppDelegate::applicationDidEnterBackground() {
    inuyasha::flushAsyncFileWrites();
    Director::getInstance()->stopAnimation();
#if INU_HAS_AUDIO_ENGINE
    AudioEngine::pauseAll();
#endif
    inuyasha::dispatchLifecycleEvent("applicationDidEnterBackground");
}

void AppDelegate::applicationWillEnterForeground() {
    Director::getInstance()->startAnimation();
#if INU_HAS_AUDIO_ENGINE
    AudioEngine::resumeAll();
#endif
    inuyasha::dispatchLifecycleEvent("applicationWillEnterForeground");
}
