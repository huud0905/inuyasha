#include "AppDelegate.h"

#include "core/IPlatform.h"
#include "core/LuaCompatBindings.h"
#include "core/NativeNetBridge.h"
#include "core/OtaUpdater.h"

#include <algorithm>
#include <string>
#include <vector>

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

USING_NS_AX;

namespace {

constexpr float kDesignWidth = 1136.0f;
constexpr float kDesignHeight = 640.0f;
constexpr float kDesktopWindowWidth = 1280.0f;
constexpr float kDesktopWindowHeight = 720.0f;
constexpr const char* kNativePumpKey = "__inuyasha_native_pump";

#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
    (AX_TARGET_PLATFORM == AX_PLATFORM_LINUX)
bool g_isFullscreen = false;
#endif

std::string normalizeTrailingSlash(std::string p) {
    std::replace(p.begin(), p.end(), '\\', '/');
    if (!p.empty() && p.back() != '/') {
        p.push_back('/');
    }
    return p;
}

}  // namespace

AppDelegate::AppDelegate() = default;

AppDelegate::~AppDelegate() {
    auto* director = Director::getInstance();
    if (m_nativePumpScheduled && director && director->getScheduler()) {
        director->getScheduler()->unschedule(kNativePumpKey, this);
        m_nativePumpScheduled = false;
    }

    inuyasha::OtaUpdater::getInstance()->cancel();
    inuyasha::NativeNetBridge::getInstance()->shutdown();
    inuyasha::shutdownLuaCompatBindings();

#if INU_HAS_AUDIO_ENGINE
    AudioEngine::end();
#endif

    inuyasha::OtaUpdater::destroyInstance();
    inuyasha::NativeNetBridge::destroyInstance();
    inuyasha::IPlatform::destroyInstance();
}

void AppDelegate::initGLContextAttrs() {
    GLContextAttrs glContextAttrs = {8, 8, 8, 8, 24, 8, 0};
    RenderView::setGLContextAttrs(glContextAttrs);
}

void AppDelegate::configureResolution(Director* director, RenderView* renderView) {
    const auto frameSize = renderView->getFrameSize();
    const float frameAspect = (frameSize.height > 0.0f)
        ? (frameSize.width / frameSize.height)
        : (kDesignWidth / kDesignHeight);
    const float designAspect = kDesignWidth / kDesignHeight;

    // Preserve full 1136x640 landscape gameplay area with zero black bars or UI clipping
    const ResolutionPolicy policy = (frameAspect >= designAspect)
        ? ResolutionPolicy::FIXED_HEIGHT
        : ResolutionPolicy::FIXED_WIDTH;
    renderView->setDesignResolutionSize(kDesignWidth, kDesignHeight, policy);
    director->setContentScaleFactor(1.0f);
}

void AppDelegate::configureSearchPaths() {
    auto* platform = inuyasha::IPlatform::getInstance();
    auto* fileUtils = FileUtils::getInstance();

    const std::string overlayRoot = normalizeTrailingSlash(platform->getOtaOverlayPath());
    std::string bundledRoot;
#if (AX_TARGET_PLATFORM == AX_PLATFORM_ANDROID)
    bundledRoot = "assets/";
#else
    bundledRoot = normalizeTrailingSlash(fileUtils->getDefaultResourceRootPath());
#endif

    // Ensure writable OTA overlay directories exist
    if (!overlayRoot.empty()) {
        fileUtils->createDirectory(overlayRoot);
        fileUtils->createDirectory(overlayRoot + "src_override/");
        fileUtils->createDirectory(overlayRoot + "src/");
        fileUtils->createDirectory(overlayRoot + "res/");
    }

    // Configure differential OTA updater & immediately apply search path priority:
    //   ota_overlay/{src_override,src,res,.} BEFORE bundled Content/{src_override,src,res,.}
    inuyasha::OtaConfig otaCfg;
    otaCfg.manifestUrl = platform->getBackendBaseUrl() + "/public/app_manifest.json";
    otaCfg.assetBaseUrl = platform->getBackendBaseUrl() + "/";
    otaCfg.bundledContentDir = bundledRoot;
    otaCfg.bundledManifestPath = bundledRoot + "app_manifest.json";
    otaCfg.overlayRootDir = overlayRoot;
    otaCfg.onlyNativeAssets = true;

    auto* ota = inuyasha::OtaUpdater::getInstance();
    ota->configure(otaCfg);
    ota->applySearchPaths();

    // Defensive baseline search paths in case OTA manifest hasn't run yet
    std::vector<std::string> paths;
    auto pushUnique = [&paths](const std::string& dir) {
        if (dir.empty()) return;
        if (std::find(paths.begin(), paths.end(), dir) == paths.end()) {
            paths.push_back(dir);
        }
    };

    if (!overlayRoot.empty()) {
        pushUnique(overlayRoot + "src_override/");
        pushUnique(overlayRoot + "src/");
        pushUnique(overlayRoot + "res/");
        pushUnique(overlayRoot);
    }
    pushUnique(bundledRoot + "src_override/");
    pushUnique(bundledRoot + "src/");
    pushUnique(bundledRoot + "res/");
    pushUnique(bundledRoot + "Content/src_override/");
    pushUnique(bundledRoot + "Content/src/");
    pushUnique(bundledRoot + "Content/res/");
    pushUnique(bundledRoot + "Resources/Content/src_override/");
    pushUnique(bundledRoot + "Resources/Content/src/");
    pushUnique(bundledRoot + "Resources/Content/res/");
    pushUnique(bundledRoot);
    pushUnique("src_override/");
    pushUnique("src/");
    pushUnique("res/");

    fileUtils->setSearchPaths(paths);
}

void AppDelegate::toggleDesktopFullscreen() {
#if (AX_TARGET_PLATFORM == AX_PLATFORM_WIN32) || (AX_TARGET_PLATFORM == AX_PLATFORM_MAC) || \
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
#endif
}

void AppDelegate::installNativeInputHandlers(Director* director) {
    auto* dispatcher = director->getEventDispatcher();
    if (!dispatcher) return;

    auto* keyListener = EventListenerKeyboard::create();
    keyListener->onKeyReleased = [](EventKeyboard::KeyCode keyCode, Event*) {
        if (keyCode == EventKeyboard::KeyCode::KEY_F11) {
            AppDelegate::toggleDesktopFullscreen();
        } else if (keyCode == EventKeyboard::KeyCode::KEY_BACK ||
                   keyCode == EventKeyboard::KeyCode::KEY_ESCAPE) {
            inuyasha::dispatchLifecycleEvent("KeyBack");
        }
    };
    dispatcher->addEventListenerWithFixedPriority(keyListener, 1);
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
        renderView = RenderViewImpl::createWithRect(
            "InuYasha Native",
            Rect(0, 0, kDesktopWindowWidth, kDesktopWindowHeight),
            1.0f,
            true);
#else
        renderView = RenderViewImpl::create("InuYasha Native");
#endif
        director->setRenderView(renderView);
    }

    director->setStatsDisplay(false);
    director->setAnimationInterval(1.0f / 60.0f);
    configureResolution(director, renderView);

    // 1. Initialize platform + network backend URL + OTA search path priority
    auto* platform = inuyasha::IPlatform::getInstance();
    inuyasha::NativeNetBridge::getInstance()->setBackendBaseUrl(platform->getBackendBaseUrl());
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

    const std::string overlayRoot = normalizeTrailingSlash(platform->getOtaOverlayPath());
    if (!overlayRoot.empty()) {
        stack->addSearchPath((overlayRoot + "src_override").c_str());
        stack->addSearchPath((overlayRoot + "src").c_str());
    }
    stack->addSearchPath("src_override");
    stack->addSearchPath("src");

    // 3. Wire all InuYasha native C++->Lua bindings BEFORE running main.lua:
    //    IPlatform, MQHandlerHelper, cjson, bit, crypto/MD5, cc.GLProgram greyscale,
    //    OtaUpdater, NativeNetBridge (HTTP/WebSocket), Spine 2.1.27 (sp.SkeletonAnimation)
    inuyasha::registerAllNativeLuaBindings(L);

    // 4. Start per-frame native callback pump & desktop/mobile key handlers
    installNativeInputHandlers(director);
    startNativePump(director);

    // 5. Kick off non-blocking background differential OTA update check
    inuyasha::OtaUpdater::getInstance()->checkAndUpdateAsync(
        nullptr,
        [](bool updated, const inuyasha::OtaProgress& prog) {
            if (updated) {
                AXLOGI("[InuYashaNative] OTA overlay updated to version {} ({} files)",
                       prog.remoteVersion, prog.completedFiles);
                inuyasha::OtaUpdater::getInstance()->applySearchPaths();
            }
        });

    // 6. Boot Lua entry point (resolves `src_override/main.lua` -> `src/main.lua`)
    if (engine->executeScriptFile("main.lua") != 0) {
        AXLOGE("[InuYashaNative] Failed to execute main.lua");
        return false;
    }

    return true;
}

void AppDelegate::applicationDidEnterBackground() {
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
