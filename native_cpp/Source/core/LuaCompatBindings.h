#pragma once

#include <cstdint>
#include <string>

struct lua_State;

namespace inuyasha {

/**
 * Registers all InuYasha C++ -> Lua compatibility bindings into the Axmol Lua VM:
 *   - `IPlatform` singleton (all 27 InuYasha SDK/platform methods)
 *   - `MQHandlerHelper` lifecycle event dispatcher (`applicationDidEnterBackground`,
 *     `applicationWillEnterForeground`, `KeyBack`, `closeTopLayerOrDestroyApp`)
 *   - `md5Core` (global + package.loaded/preload), `MD5`, `crypto` (Base64 + MD5)
 *   - `cjson` (uses Axmol/LuaJIT cjson if present, else C++17 RFC 8259 fallback)
 *   - `bit` (uses LuaJIT bit if present, else C++ 32-bit fallback)
 *   - `CommunicationDataEncodeClass`, `CZlibCompress`, `UnzipFile`, `LoadingWait`
 *   - `__native_set_node_gray` + `cc.GLProgram` / `cc.GLProgramCache` greyscale compat
 *   - `__host_md5`, `__host_b64_encode`, `__host_b64_decode`, `__host_now_ms`, `__host_log`
 */
int registerLuaCompatBindings(lua_State* L);

/**
 * Master entry point called by AppDelegate after Axmol's LuaEngine is created.
 * Registers:
 *   1. registerLuaCompatBindings(L)
 *   2. registerOtaUpdaterLua(L)
 *   3. registerNativeNetBridgeLua(L)
 *   4. spine21::registerSpine21Lua(L)
 */
int registerAllNativeLuaBindings(lua_State* L);

/**
 * Dispatches native lifecycle events ("applicationDidEnterBackground",
 * "applicationWillEnterForeground", "KeyBack", "closeTopLayerOrDestroyApp")
 * to handlers registered via `MQHandlerHelper:getInstance():addEventHandler(...)`.
 */
void dispatchLifecycleEvent(const std::string& eventName);
void dispatchLifecycleEvent(lua_State* L, const std::string& eventName);

/** Cleans up cached Lua state references and flushes pending async file writes before VM teardown. */
void shutdownLuaCompatBindings();
void flushAsyncFileWrites();
int getNativeGraphicsQualityTier(); // 0 = low (30fps), 1 = medium (45fps), 2 = high (60fps)

// Pure C++ cryptographic & encoding helpers shared across core modules
std::string md5Raw(const uint8_t* data, size_t len);
std::string md5Hex(const uint8_t* data, size_t len);
std::string base64Encode(const uint8_t* data, size_t len);
std::string base64Decode(const std::string& encoded);

}  // namespace inuyasha
