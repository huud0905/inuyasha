#pragma once

#include <cstdint>
#include <functional>
#include <memory>
#include <string>
#include <unordered_map>

struct lua_State;

namespace inuyasha {

struct HttpRequestOptions {
    std::string method = "POST";
    std::string url;
    std::string body;
    std::unordered_map<std::string, std::string> headers;
    int timeoutSec = 20;
    bool dispatchOnWorkerThread = false;
};

struct HttpResponseData {
    int statusCode = 0;
    bool succeeded = false;
    std::string body;
    std::string errorMessage;
    std::unordered_map<std::string, std::string> headers;
};

using HttpCallback = std::function<void(const HttpResponseData&)>;

/**
 * WebSocket event codes matching InuYasha's ChatMng.lua / SocketMng.lua:
 *   MSG_TYPE_SOCKET_OPEN            = 1
 *   MSG_TYPE_RECEIVE_NEW_MESSAGE    = 2
 *   MSG_TYPE_SOCKET_ERROR           = 3
 *   MSG_TYPE_SOCKET_CLOSE           = 4
 *   MSG_TYPE_SOCKET_RECONNECT_OPEN  = 6
 *   MSG_TYPE_SOCKET_RECONNECT_ERROR = 7
 */
enum class WsEventType : int {
    None = 0,
    Open = 1,
    Message = 2,
    Error = 3,
    Close = 4,
    ReconnectOpen = 6,
    ReconnectError = 7
};

struct WsEvent {
    WsEventType type = WsEventType::None;
    int64_t msgId = 0;
    std::string payload;
};

/**
 * Native HTTP & WebSocket network bridge contract.
 * Implementation owned by @codex-fanout in Source/network/NativeNetBridge.cpp.
 *
 * Connects to:
 *   - HTTP:      https://inuyasha-web.huud09052009.workers.dev (/api/rpc, /api/sdk/*, /api/serverlist)
 *   - WebSocket: wss://inuyasha-web.huud09052009.workers.dev/api/chat
 *                wss://inuyasha-web.huud09052009.workers.dev/api/goddomain
 */
class NativeNetBridge {
public:
    static NativeNetBridge* getInstance();
    static void destroyInstance();

    void setBackendBaseUrl(const std::string& baseUrl);
    std::string getBackendBaseUrl() const;

    /**
     * Rewrites legacy InuYasha URLs (e.g. moqikaka.com, relative /api/*, /client.aspx,
     * /API/ServerList_Client.ashx) to the configured Cloudflare Workers backend URL.
     */
    std::string rewriteUrl(const std::string& rawUrl) const;

    // --- Asynchronous HTTP client ---
    void sendHttpRequest(const HttpRequestOptions& options, HttpCallback callback);

    void postRpc(const std::string& jsonBody, HttpCallback callback);
    void postSdk(const std::string& endpointPath, const std::string& jsonBody, HttpCallback callback);
    void fetchServerList(const std::string& queryOrBody, HttpCallback callback);

    // --- Asynchronous WebSocket client (backing ChatMng.lua & GodDomain SocketMng.lua) ---
    // `channel`: "chat" -> wss://<base>/api/chat, "goddomain" -> wss://<base>/api/goddomain,
    //            or an explicit ws:// / wss:// URL.
    // Returns positive socketId (>0) on success, 0 on failure.
    int wsConnect(const std::string& host, int port, const std::string& channel);
    bool wsSend(int socketId, const std::string& payload);
    bool wsReconnect(int socketId);
    void wsClose(int socketId);
    bool wsPollEvent(int socketId, WsEvent& outEvent);

    /** Must be called once on the Axmol main thread before background OTA/network traffic starts. */
    void initializeOnMainThread();

    /** Pump main-thread HTTP/WS callbacks (called each frame by AppDelegate). */
    void tick(float dt);

    void shutdown();

private:
    NativeNetBridge();
    ~NativeNetBridge();
    NativeNetBridge(const NativeNetBridge&) = delete;
    NativeNetBridge& operator=(const NativeNetBridge&) = delete;

    struct Impl;
    std::shared_ptr<Impl> m_impl;
};

/**
 * Mã thiết bị ẩn danh gửi kèm request tới backend game (header X-Inu-Device, tham số _dev của WebSocket).
 * Băm từ IPlatform::getDeviceUUID(); không bao giờ gửi UUID gốc. Trả về chuỗi rỗng nếu chưa có UUID.
 */
std::string nativeDeviceTag();

/**
 * Registers into Lua:
 *   - Global table `NativeNet` (setBaseUrl, getBaseUrl, rewriteUrl, httpRequest,
 *     postRpc, postSdk, fetchServerList, wsConnect, wsSend, wsReconnect, wsClose, wsPoll)
 *   - Global host-compatible functions:
 *     `__host_ws_connect`, `__host_ws_send`, `__host_ws_reconnect`,
 *     `__host_ws_close`, `__host_ws_poll`
 *   - Global `SocketListener` and `SocketManager` classes if not already present.
 */
int registerNativeNetBridgeLua(lua_State* L);

}  // namespace inuyasha
