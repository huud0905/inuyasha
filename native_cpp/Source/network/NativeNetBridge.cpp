#include "core/NativeNetBridge.h"
#include "core/IPlatform.h"

#include "axmol.h"
#include "network/HttpClient.h"
#include "network/WebSocket.h"
#include "zlib.h"

extern "C" {
#include "lua.h"
#include "lauxlib.h"
}

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace inuyasha {

namespace {

std::string toUpperAscii(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::toupper(c));
    });
    return s;
}

std::string toLowerAscii(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return s;
}

std::string httpToWsOrigin(const std::string& origin) {
    if (origin.rfind("https://", 0) == 0) {
        return "wss://" + origin.substr(8);
    }
    if (origin.rfind("http://", 0) == 0) {
        return "ws://" + origin.substr(7);
    }
    return origin;
}

void pushHttpResponseTable(lua_State* L, const HttpResponseData& resp) {
    lua_newtable(L);
    lua_pushinteger(L, resp.statusCode);
    lua_setfield(L, -2, "statusCode");
    lua_pushinteger(L, resp.statusCode);
    lua_setfield(L, -2, "status");
    lua_pushboolean(L, resp.succeeded ? 1 : 0);
    lua_setfield(L, -2, "succeeded");
    lua_pushlstring(L, resp.body.data(), resp.body.size());
    lua_setfield(L, -2, "body");
    lua_pushlstring(L, resp.body.data(), resp.body.size());
    lua_setfield(L, -2, "response");
    lua_pushlstring(L, resp.errorMessage.data(), resp.errorMessage.size());
    lua_setfield(L, -2, "errorMessage");

    lua_newtable(L);
    for (const auto& [k, v] : resp.headers) {
        lua_pushlstring(L, v.data(), v.size());
        lua_setfield(L, -2, k.c_str());
    }
    lua_setfield(L, -2, "headers");
}

lua_State* resolveMainLuaThread(lua_State* L) {
    if (!L) return nullptr;
#ifdef LUA_RIDX_MAINTHREAD
    lua_rawgeti(L, LUA_REGISTRYINDEX, LUA_RIDX_MAINTHREAD);
    lua_State* mainL = lua_tothread(L, -1);
    lua_pop(L, 1);
    if (mainL) return mainL;
#endif
    return L;
}

bool isApprovedBackendHost(const std::string& hostRaw) {
    const std::string h = toLowerAscii(hostRaw);
    if (h.empty()) return false;
    if (h == "localhost" || h == "127.0.0.1") return true;
    constexpr const char* kSuffix = ".onrender.com";
    if (h.size() > std::strlen(kSuffix) &&
        h.compare(h.size() - std::strlen(kSuffix), std::strlen(kSuffix), kSuffix) == 0 &&
        h.rfind("inuyasha-server", 0) == 0) {
        return true;
    }
    return false;
}

void invokeLuaHttpCallback(lua_State* L, int cbRef, const HttpResponseData& resp) {
    if (!L || cbRef == LUA_NOREF) return;
    lua_rawgeti(L, LUA_REGISTRYINDEX, cbRef);
    luaL_unref(L, LUA_REGISTRYINDEX, cbRef);
    if (lua_isfunction(L, -1)) {
        pushHttpResponseTable(L, resp);
        if (lua_pcall(L, 1, 0, 0) != 0) {
            const char* err = lua_tostring(L, -1);
            AXLOGE("[NativeNetBridge] Lua HTTP callback error: %s", err ? err : "(unknown)");
            lua_pop(L, 1);
        }
    } else {
        lua_pop(L, 1);
    }
}

void copyResponseHeaders(const ax::network::HttpResponse::ResponseHeaderMap& rawHeaders,
                         std::unordered_map<std::string, std::string>& outHeaders) {
    for (const auto& [key, val] : rawHeaders) {
        outHeaders[key] = val;
    }
}

bool hasHeaderCaseInsensitive(const std::unordered_map<std::string, std::string>& headers,
                              std::string_view keyLower) {
    for (const auto& [k, _] : headers) {
        if (k.size() == keyLower.size() && toLowerAscii(k) == keyLower) {
            return true;
        }
    }
    return false;
}

std::string getHeaderValueCaseInsensitive(const std::unordered_map<std::string, std::string>& headers,
                                          std::string_view keyLower) {
    for (const auto& [k, v] : headers) {
        if (k.size() == keyLower.size() && toLowerAscii(k) == keyLower) {
            return v;
        }
    }
    return {};
}

bool looksLikeJsonBody(std::string_view body) noexcept {
    for (char ch : body) {
        if (ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n') continue;
        return (ch == '{' || ch == '[');
    }
    return false;
}

bool isGzipPayload(const char* data, size_t len) noexcept {
    if (!data || len < 18) return false;
    const auto* bytes = reinterpret_cast<const unsigned char*>(data);
    return bytes[0] == 0x1f && bytes[1] == 0x8b && bytes[2] == 0x08;
}

bool gunzipSafe(const std::string& compressed, std::string& outDecompressed, std::string& outError) {
    if (!isGzipPayload(compressed.data(), compressed.size())) {
        outError = "Invalid gzip header";
        return false;
    }

    z_stream zs{};
    if (inflateInit2(&zs, 16 + MAX_WBITS) != Z_OK) {
        outError = "zlib inflateInit2 failed";
        return false;
    }

    struct ZStreamGuard {
        z_stream* s;
        ~ZStreamGuard() { inflateEnd(s); }
    } guard{&zs};

    zs.next_in = reinterpret_cast<Bytef*>(const_cast<char*>(compressed.data()));
    zs.avail_in = static_cast<uInt>(compressed.size());

    constexpr size_t kMaxInflatedBytes = 32u * 1024u * 1024u;
    constexpr size_t kChunkSize = 16384;
    char outBuf[kChunkSize];

    outDecompressed.clear();
    outDecompressed.reserve(std::min(kMaxInflatedBytes, compressed.size() * 4u));

    int ret = Z_OK;
    for (;;) {
        zs.next_out = reinterpret_cast<Bytef*>(outBuf);
        zs.avail_out = static_cast<uInt>(kChunkSize);

        ret = inflate(&zs, Z_NO_FLUSH);
        if (ret != Z_OK && ret != Z_STREAM_END) {
            outError = "zlib inflate failed (code=" + std::to_string(ret) + ")";
            outDecompressed.clear();
            return false;
        }

        const size_t produced = kChunkSize - static_cast<size_t>(zs.avail_out);
        if (produced > 0) {
            if (outDecompressed.size() + produced > kMaxInflatedBytes) {
                outError = "gzip response exceeded max inflated size";
                outDecompressed.clear();
                return false;
            }
            outDecompressed.append(outBuf, produced);
        }

        if (ret == Z_STREAM_END) {
            if (zs.avail_in == 0) {
                break;
            }
            if (!isGzipPayload(reinterpret_cast<const char*>(zs.next_in), static_cast<size_t>(zs.avail_in))) {
                outError = "Trailing non-gzip bytes after gzip stream";
                outDecompressed.clear();
                return false;
            }
            if (inflateReset(&zs) != Z_OK) {
                outError = "zlib inflateReset failed";
                outDecompressed.clear();
                return false;
            }
        } else if (zs.avail_in == 0 && produced == 0) {
            outError = "Truncated gzip stream";
            outDecompressed.clear();
            return false;
        }
    }

    return true;
}

}  // namespace

struct SocketEntry : public ax::network::WebSocket::Delegate {
    int socketId = 0;
    std::string url;
    ax::network::WebSocket* ws = nullptr;
    std::atomic<ax::network::WebSocket*> activeWs{nullptr};
    std::deque<WsEvent> eventQueue;
    std::mutex queueMutex;
    std::atomic<bool> isReconnecting{false};
    std::atomic<bool> closedByClient{false};

    SocketEntry(int id, std::string u) : socketId(id), url(std::move(u)) {}

    ~SocketEntry() override {
        closeSync();
    }

    void closeSync() {
        closedByClient.store(true);
        activeWs.store(nullptr);
        if (ws) {
            ws->close();
            delete ws;
            ws = nullptr;
        }
    }

    void onOpen(ax::network::WebSocket* sender) override {
        if (closedByClient.load() || sender != activeWs.load()) return;
        std::lock_guard<std::mutex> lock(queueMutex);
        WsEvent evt;
        evt.type = isReconnecting.exchange(false) ? WsEventType::ReconnectOpen : WsEventType::Open;
        evt.msgId = 0;
        eventQueue.push_back(std::move(evt));
    }

    void onMessage(ax::network::WebSocket* sender, const ax::network::WebSocket::Data& data) override {
        if (closedByClient.load() || sender != activeWs.load()) return;
        std::lock_guard<std::mutex> lock(queueMutex);
        WsEvent evt;
        evt.type = WsEventType::Message;
        evt.msgId = 0;
        if (data.bytes && data.len > 0) {
            evt.payload.assign(data.bytes, static_cast<size_t>(data.len));
        }
        eventQueue.push_back(std::move(evt));
    }

    void onClose(ax::network::WebSocket* sender, uint16_t /*code*/, std::string_view /*reason*/) override {
        if (closedByClient.load() || sender != activeWs.load()) return;
        std::lock_guard<std::mutex> lock(queueMutex);
        WsEvent evt;
        evt.type = WsEventType::Close;
        evt.msgId = 0;
        eventQueue.push_back(std::move(evt));
    }

    void onError(ax::network::WebSocket* sender, const ax::network::WebSocket::ErrorCode& error) override {
        if (closedByClient.load() || sender != activeWs.load()) return;
        std::lock_guard<std::mutex> lock(queueMutex);
        WsEvent evt;
        evt.type = isReconnecting.exchange(false) ? WsEventType::ReconnectError : WsEventType::Error;
        evt.msgId = static_cast<int64_t>(error);
        evt.payload = "WebSocket error code: " + std::to_string(static_cast<int>(error));
        eventQueue.push_back(std::move(evt));
    }
};

struct NativeNetBridge::Impl {
    mutable std::mutex configMutex;
    std::string backendBaseUrl = "https://inuyasha-server.onrender.com";
    std::atomic<int> nextSocketId{1};
    std::atomic<bool> shuttingDown{false};

    std::mutex socketMutex;
    std::unordered_map<int, std::unique_ptr<SocketEntry>> sockets;

    std::mutex callbackMutex;
    std::vector<std::function<void()>> mainThreadCallbacks;

    Impl() {
        if (auto* platform = IPlatform::getInstance()) {
            std::string url = platform->getBackendBaseUrl();
            if (!url.empty()) {
                backendBaseUrl = std::move(url);
            }
        }
        while (!backendBaseUrl.empty() && backendBaseUrl.back() == '/') {
            backendBaseUrl.pop_back();
        }
    }

    void enqueueCallback(std::function<void()> fn) {
        if (!fn || shuttingDown.load()) return;
        std::lock_guard<std::mutex> lock(callbackMutex);
        mainThreadCallbacks.push_back(std::move(fn));
    }
};

static NativeNetBridge* s_netBridgeInstance = nullptr;

NativeNetBridge* NativeNetBridge::getInstance() {
    if (!s_netBridgeInstance) {
        s_netBridgeInstance = new NativeNetBridge();
    }
    return s_netBridgeInstance;
}

void NativeNetBridge::destroyInstance() {
    if (s_netBridgeInstance) {
        delete s_netBridgeInstance;
        s_netBridgeInstance = nullptr;
    }
}

NativeNetBridge::NativeNetBridge() : m_impl(std::make_shared<Impl>()) {}

NativeNetBridge::~NativeNetBridge() {
    shutdown();
}

void NativeNetBridge::setBackendBaseUrl(const std::string& baseUrl) {
    std::string url = baseUrl;
    while (!url.empty() && url.back() == '/') {
        url.pop_back();
    }
    std::lock_guard<std::mutex> lock(m_impl->configMutex);
    m_impl->backendBaseUrl = std::move(url);
}

std::string NativeNetBridge::getBackendBaseUrl() const {
    std::lock_guard<std::mutex> lock(m_impl->configMutex);
    return m_impl->backendBaseUrl;
}

std::string NativeNetBridge::rewriteUrl(const std::string& rawUrl) const {
    const std::string base = getBackendBaseUrl();
    if (rawUrl.empty()) return base;

    if (rawUrl.rfind(base, 0) == 0) {
        return rawUrl;
    }

    const std::string lower = toLowerAscii(rawUrl);
    const bool isLegacyHost =
        (lower.find("moqikaka.com") != std::string::npos ||
         lower.find("127.0.0.1") != std::string::npos ||
         lower.find("localhost") != std::string::npos ||
         (lower.find("workers.dev") != std::string::npos && lower.find("/public/res/") == std::string::npos));

    auto rewriteLegacyPath = [&](const std::string& pathAndQuery) -> std::string {
        const std::string lp = toLowerAscii(pathAndQuery);
        if (lp.rfind("/client.aspx", 0) == 0) {
            return base + "/api/rpc" + pathAndQuery.substr(12);
        }
        if (lp.rfind("/api/serverlist_client.ashx", 0) == 0) {
            return base + "/api/serverlist" + pathAndQuery.substr(27);
        }
        if (!pathAndQuery.empty() && pathAndQuery.front() == '/') {
            return base + pathAndQuery;
        }
        return base + "/" + pathAndQuery;
    };

    if (lower.rfind("http://", 0) == 0 || lower.rfind("https://", 0) == 0) {
        if (isLegacyHost) {
            size_t schemeEnd = rawUrl.find("://");
            size_t pathStart = rawUrl.find('/', schemeEnd + 3);
            std::string path = (pathStart != std::string::npos) ? rawUrl.substr(pathStart) : "/";
            return rewriteLegacyPath(path);
        }
        return rawUrl;
    }

    if (lower.rfind("ws://", 0) == 0 || lower.rfind("wss://", 0) == 0) {
        if (isLegacyHost) {
            size_t schemeEnd = rawUrl.find("://");
            size_t pathStart = rawUrl.find('/', schemeEnd + 3);
            std::string path = (pathStart != std::string::npos) ? rawUrl.substr(pathStart) : "/";
            return httpToWsOrigin(base) + path;
        }
        return rawUrl;
    }

    return rewriteLegacyPath(rawUrl);
}

void NativeNetBridge::sendHttpRequest(const HttpRequestOptions& options, HttpCallback callback) {
    if (m_impl->shuttingDown.load()) {
        if (callback) {
            HttpResponseData err;
            err.succeeded = false;
            err.errorMessage = "NativeNetBridge is shutting down";
            callback(err);
        }
        return;
    }

    auto* req = new ax::network::HttpRequest();
    const std::string targetUrl = rewriteUrl(options.url);
    req->setUrl(targetUrl);

    const std::string method = toUpperAscii(options.method.empty() ? "POST" : options.method);
    if (method == "GET") {
        req->setRequestType(ax::network::HttpRequest::Type::GET);
    } else if (method == "PUT") {
        req->setRequestType(ax::network::HttpRequest::Type::PUT);
    } else if (method == "DELETE") {
        req->setRequestType(ax::network::HttpRequest::Type::DELETE);
    } else {
        req->setRequestType(ax::network::HttpRequest::Type::POST);
    }

    if (!options.body.empty()) {
        req->setRequestData(options.body.data(), options.body.size());
    }

    std::vector<std::string> headers;
    headers.reserve(options.headers.size() + 4);
    for (const auto& [k, v] : options.headers) {
        headers.push_back(k + ": " + v);
    }

    if (!hasHeaderCaseInsensitive(options.headers, "user-agent")) {
        headers.emplace_back("User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) InuYasha/1.3");
    }
    if (!hasHeaderCaseInsensitive(options.headers, "accept-encoding")) {
        headers.emplace_back("Accept-Encoding: gzip");
    }
    if ((method == "POST" || method == "PUT") && !options.body.empty() &&
        !hasHeaderCaseInsensitive(options.headers, "content-type")) {
        if (looksLikeJsonBody(options.body)) {
            headers.emplace_back("Content-Type: application/json");
        } else {
            headers.emplace_back("Content-Type: application/x-www-form-urlencoded;charset=UTF-8");
        }
    }
    if (!headers.empty()) {
        req->setHeaders(headers);
    }

    auto* client = ax::network::HttpClient::getInstance();
    const int readTimeout = (options.timeoutSec > 0) ? std::clamp(options.timeoutSec, 5, 60) : 30;
    const int connectTimeout = std::min(15, readTimeout);
    client->setTimeoutForConnect(connectTimeout);
    client->setTimeoutForRead(readTimeout);

    std::weak_ptr<Impl> weakImpl = m_impl;
    req->setResponseCallback([weakImpl, callback = std::move(callback)](
                                 ax::network::HttpClient* /*httpClient*/,
                                 ax::network::HttpResponse* response) {
        auto impl = weakImpl.lock();
        if (!impl || impl->shuttingDown.load()) {
            return;
        }
        HttpResponseData data;
        if (!response) {
            data.succeeded = false;
            data.statusCode = 0;
            data.errorMessage = "Null HTTP response";
        } else {
            data.succeeded = response->isSucceed();
            data.statusCode = static_cast<int>(response->getResponseCode());
            if (!data.succeeded) {
                data.errorMessage = "HTTP error (status=" + std::to_string(data.statusCode) +
                                    ", internal=" + std::to_string(response->getInternalCode()) + ")";
            }
            copyResponseHeaders(response->getResponseHeaders(), data.headers);
            if (auto* buffer = response->getResponseData(); buffer && !buffer->empty()) {
                data.body.assign(buffer->data(), buffer->size());

                const std::string contentEncoding =
                    toLowerAscii(getHeaderValueCaseInsensitive(data.headers, "content-encoding"));
                const bool headerSaysGzip = (contentEncoding.find("gzip") != std::string::npos);
                const bool magicIsGzip = isGzipPayload(data.body.data(), data.body.size());

                if (magicIsGzip && (headerSaysGzip || contentEncoding.empty())) {
                    std::string inflated;
                    std::string gzErr;
                    if (gunzipSafe(data.body, inflated, gzErr)) {
                        data.body = std::move(inflated);
                        for (auto it = data.headers.begin(); it != data.headers.end(); ) {
                            const std::string lowKey = toLowerAscii(it->first);
                            if (lowKey == "content-encoding" || lowKey == "content-length") {
                                it = data.headers.erase(it);
                            } else {
                                ++it;
                            }
                        }
                        data.headers["Content-Length"] = std::to_string(data.body.size());
                    } else if (headerSaysGzip) {
                        data.succeeded = false;
                        data.errorMessage = "Gzip decompression error: " + gzErr;
                    }
                }
            }
        }

        impl->enqueueCallback([callback, data = std::move(data)]() {
            if (callback) callback(data);
        });
    });

    client->send(req);
    req->release();
}

void NativeNetBridge::postRpc(const std::string& jsonBody, HttpCallback callback) {
    HttpRequestOptions opts;
    opts.method = "POST";
    opts.url = "/api/rpc";
    opts.body = jsonBody;
    opts.headers["Content-Type"] = "application/json";
    sendHttpRequest(opts, std::move(callback));
}

void NativeNetBridge::postSdk(const std::string& endpointPath, const std::string& jsonBody, HttpCallback callback) {
    HttpRequestOptions opts;
    opts.method = "POST";
    opts.url = endpointPath;
    opts.body = jsonBody;
    opts.headers["Content-Type"] = "application/json";
    sendHttpRequest(opts, std::move(callback));
}

void NativeNetBridge::fetchServerList(const std::string& queryOrBody, HttpCallback callback) {
    HttpRequestOptions opts;
    if (!queryOrBody.empty() && looksLikeJsonBody(queryOrBody)) {
        opts.method = "POST";
        opts.url = "/api/serverlist";
        opts.body = queryOrBody;
        opts.headers["Content-Type"] = "application/json";
    } else {
        opts.method = "GET";
        opts.url = "/api/serverlist" + (queryOrBody.empty() ? "" : "?" + queryOrBody);
    }
    sendHttpRequest(opts, std::move(callback));
}

int NativeNetBridge::wsConnect(const std::string& host, int port, const std::string& channel) {
    if (m_impl->shuttingDown.load()) return 0;

    std::string wsUrl;
    const std::string lowerChan = toLowerAscii(channel);
    const std::string wsBaseOrigin = isApprovedBackendHost(host)
        ? ("wss://" + host + (port > 0 && port != 443 && port != 80 ? ":" + std::to_string(port) : ""))
        : httpToWsOrigin(getBackendBaseUrl());
    if (lowerChan == "chat") {
        wsUrl = wsBaseOrigin + "/api/chat";
    } else if (lowerChan == "goddomain") {
        wsUrl = wsBaseOrigin + "/api/goddomain";
    } else if (lowerChan.rfind("ws://", 0) == 0 || lowerChan.rfind("wss://", 0) == 0) {
        wsUrl = rewriteUrl(channel);
    } else if (!host.empty()) {
        std::string raw = "wss://" + host + (port > 0 ? ":" + std::to_string(port) : "") +
                          (channel.empty() ? "" : (channel.front() == '/' ? channel : "/" + channel));
        wsUrl = rewriteUrl(raw);
    } else {
        wsUrl = httpToWsOrigin(rewriteUrl(channel));
    }

    wsUrl = httpToWsOrigin(wsUrl);

    const int id = m_impl->nextSocketId.fetch_add(1);
    auto entry = std::make_unique<SocketEntry>(id, wsUrl);
    entry->ws = new ax::network::WebSocket();
    entry->activeWs.store(entry->ws);

    if (!entry->ws->open(entry.get(), wsUrl)) {
        entry->activeWs.store(nullptr);
        delete entry->ws;
        entry->ws = nullptr;
        return 0;
    }

    std::lock_guard<std::mutex> lock(m_impl->socketMutex);
    m_impl->sockets[id] = std::move(entry);
    return id;
}

bool NativeNetBridge::wsSend(int socketId, const std::string& payload) {
    std::lock_guard<std::mutex> lock(m_impl->socketMutex);
    auto it = m_impl->sockets.find(socketId);
    if (it != m_impl->sockets.end() && it->second && it->second->ws) {
        if (it->second->ws->getReadyState() == ax::network::WebSocket::State::OPEN) {
            it->second->ws->send(payload);
            return true;
        }
    }
    return false;
}

bool NativeNetBridge::wsReconnect(int socketId) {
    std::lock_guard<std::mutex> lock(m_impl->socketMutex);
    auto it = m_impl->sockets.find(socketId);
    if (it == m_impl->sockets.end() || !it->second) {
        return false;
    }

    auto& entry = it->second;
    entry->closeSync();
    {
        std::lock_guard<std::mutex> qLock(entry->queueMutex);
        entry->eventQueue.clear();
    }
    entry->closedByClient.store(false);
    entry->isReconnecting.store(true);
    entry->ws = new ax::network::WebSocket();
    entry->activeWs.store(entry->ws);
    if (entry->ws->open(entry.get(), entry->url)) {
        return true;
    }
    entry->activeWs.store(nullptr);
    delete entry->ws;
    entry->ws = nullptr;
    entry->isReconnecting.store(false);
    return false;
}

void NativeNetBridge::wsClose(int socketId) {
    std::unique_ptr<SocketEntry> toDestroy;
    {
        std::lock_guard<std::mutex> lock(m_impl->socketMutex);
        auto it = m_impl->sockets.find(socketId);
        if (it != m_impl->sockets.end()) {
            toDestroy = std::move(it->second);
            m_impl->sockets.erase(it);
        }
    }
    if (toDestroy) {
        toDestroy->closeSync();
    }
}

bool NativeNetBridge::wsPollEvent(int socketId, WsEvent& outEvent) {
    std::lock_guard<std::mutex> lock(m_impl->socketMutex);
    auto it = m_impl->sockets.find(socketId);
    if (it != m_impl->sockets.end() && it->second) {
        std::lock_guard<std::mutex> qLock(it->second->queueMutex);
        if (!it->second->eventQueue.empty()) {
            outEvent = std::move(it->second->eventQueue.front());
            it->second->eventQueue.pop_front();
            return true;
        }
    }
    return false;
}

void NativeNetBridge::tick(float /*dt*/) {
    std::vector<std::function<void()>> callbacks;
    {
        std::lock_guard<std::mutex> lock(m_impl->callbackMutex);
        callbacks.swap(m_impl->mainThreadCallbacks);
    }
    for (auto& cb : callbacks) {
        if (cb) cb();
    }
}

void NativeNetBridge::shutdown() {
    m_impl->shuttingDown.store(true);
    std::unordered_map<int, std::unique_ptr<SocketEntry>> toClose;
    {
        std::lock_guard<std::mutex> lock(m_impl->socketMutex);
        toClose.swap(m_impl->sockets);
    }
    for (auto& [id, entry] : toClose) {
        if (entry) {
            entry->closeSync();
        }
    }
    {
        std::lock_guard<std::mutex> lock(m_impl->callbackMutex);
        m_impl->mainThreadCallbacks.clear();
    }
}

int registerNativeNetBridgeLua(lua_State* L) {
    if (!L) return 0;

    // 1. Global table `NativeNet`
    lua_newtable(L);

    lua_CFunction l_setBaseUrl = [](lua_State* L) -> int {
        const char* url = luaL_checkstring(L, 1);
        NativeNetBridge::getInstance()->setBackendBaseUrl(url);
        return 0;
    };
    lua_pushcfunction(L, l_setBaseUrl);
    lua_setfield(L, -2, "setBaseUrl");

    lua_CFunction l_getBaseUrl = [](lua_State* L) -> int {
        const std::string base = NativeNetBridge::getInstance()->getBackendBaseUrl();
        lua_pushlstring(L, base.data(), base.size());
        return 1;
    };
    lua_pushcfunction(L, l_getBaseUrl);
    lua_setfield(L, -2, "getBaseUrl");

    lua_CFunction l_rewriteUrl = [](lua_State* L) -> int {
        const char* raw = luaL_checkstring(L, 1);
        const std::string out = NativeNetBridge::getInstance()->rewriteUrl(raw);
        lua_pushlstring(L, out.data(), out.size());
        return 1;
    };
    lua_pushcfunction(L, l_rewriteUrl);
    lua_setfield(L, -2, "rewriteUrl");

    // NativeNet.httpRequest(optsTable, callbackFn)
    lua_CFunction l_httpRequest = [](lua_State* L) -> int {
        luaL_checktype(L, 1, LUA_TTABLE);
        HttpRequestOptions opts;

        lua_getfield(L, 1, "method");
        if (lua_isstring(L, -1)) opts.method = lua_tostring(L, -1);
        lua_pop(L, 1);

        lua_getfield(L, 1, "url");
        if (lua_isstring(L, -1)) opts.url = lua_tostring(L, -1);
        lua_pop(L, 1);

        lua_getfield(L, 1, "body");
        if (lua_isstring(L, -1)) {
            size_t len = 0;
            const char* s = lua_tolstring(L, -1, &len);
            if (s) opts.body.assign(s, len);
        }
        lua_pop(L, 1);

        lua_getfield(L, 1, "timeout");
        if (lua_isnumber(L, -1)) {
            opts.timeoutSec = static_cast<int>(lua_tointeger(L, -1));
        }
        lua_pop(L, 1);

        lua_getfield(L, 1, "timeoutSec");
        if (lua_isnumber(L, -1)) {
            opts.timeoutSec = static_cast<int>(lua_tointeger(L, -1));
        }
        lua_pop(L, 1);

        lua_getfield(L, 1, "headers");
        if (lua_istable(L, -1)) {
            lua_pushnil(L);
            while (lua_next(L, -2) != 0) {
                if (lua_type(L, -2) == LUA_TSTRING && lua_isstring(L, -1)) {
                    opts.headers[lua_tostring(L, -2)] = lua_tostring(L, -1);
                }
                lua_pop(L, 1);
            }
        }
        lua_pop(L, 1);

        lua_State* mainL = resolveMainLuaThread(L);
        int cbRef = LUA_NOREF;
        if (lua_isfunction(L, 2)) {
            lua_pushvalue(L, 2);
            cbRef = luaL_ref(L, LUA_REGISTRYINDEX);
        }

        NativeNetBridge::getInstance()->sendHttpRequest(opts, [mainL, cbRef](const HttpResponseData& resp) {
            invokeLuaHttpCallback(mainL, cbRef, resp);
        });
        return 0;
    };
    lua_pushcfunction(L, l_httpRequest);
    lua_setfield(L, -2, "httpRequest");

    // NativeNet.postRpc(jsonBody, callbackFn)
    lua_CFunction l_postRpc = [](lua_State* L) -> int {
        size_t len = 0;
        const char* body = luaL_optlstring(L, 1, "", &len);
        lua_State* mainL = resolveMainLuaThread(L);
        int cbRef = LUA_NOREF;
        if (lua_isfunction(L, 2)) {
            lua_pushvalue(L, 2);
            cbRef = luaL_ref(L, LUA_REGISTRYINDEX);
        }
        NativeNetBridge::getInstance()->postRpc(
            std::string(body, len),
            [mainL, cbRef](const HttpResponseData& resp) { invokeLuaHttpCallback(mainL, cbRef, resp); });
        return 0;
    };
    lua_pushcfunction(L, l_postRpc);
    lua_setfield(L, -2, "postRpc");

    // NativeNet.postSdk(endpointPath, jsonBody, callbackFn)
    lua_CFunction l_postSdk = [](lua_State* L) -> int {
        const char* endpoint = luaL_checkstring(L, 1);
        size_t len = 0;
        const char* body = luaL_optlstring(L, 2, "", &len);
        lua_State* mainL = resolveMainLuaThread(L);
        int cbRef = LUA_NOREF;
        if (lua_isfunction(L, 3)) {
            lua_pushvalue(L, 3);
            cbRef = luaL_ref(L, LUA_REGISTRYINDEX);
        }
        NativeNetBridge::getInstance()->postSdk(
            endpoint,
            std::string(body, len),
            [mainL, cbRef](const HttpResponseData& resp) { invokeLuaHttpCallback(mainL, cbRef, resp); });
        return 0;
    };
    lua_pushcfunction(L, l_postSdk);
    lua_setfield(L, -2, "postSdk");

    // NativeNet.fetchServerList(queryOrBody, callbackFn)
    lua_CFunction l_fetchServerList = [](lua_State* L) -> int {
        size_t len = 0;
        const char* q = luaL_optlstring(L, 1, "", &len);
        lua_State* mainL = resolveMainLuaThread(L);
        int cbRef = LUA_NOREF;
        if (lua_isfunction(L, 2)) {
            lua_pushvalue(L, 2);
            cbRef = luaL_ref(L, LUA_REGISTRYINDEX);
        }
        NativeNetBridge::getInstance()->fetchServerList(
            std::string(q, len),
            [mainL, cbRef](const HttpResponseData& resp) { invokeLuaHttpCallback(mainL, cbRef, resp); });
        return 0;
    };
    lua_pushcfunction(L, l_fetchServerList);
    lua_setfield(L, -2, "fetchServerList");

    auto l_wsConnect = [](lua_State* L) -> int {
        const char* host = luaL_optstring(L, 1, "");
        int port = static_cast<int>(luaL_optinteger(L, 2, 0));
        const char* channel = luaL_optstring(L, 3, "");
        int id = NativeNetBridge::getInstance()->wsConnect(host, port, channel);
        lua_pushinteger(L, id);
        return 1;
    };

    auto l_wsSend = [](lua_State* L) -> int {
        int id = static_cast<int>(luaL_checkinteger(L, 1));
        size_t len = 0;
        const char* payload = luaL_checklstring(L, 2, &len);
        bool ok = NativeNetBridge::getInstance()->wsSend(id, std::string(payload, len));
        lua_pushboolean(L, ok ? 1 : 0);
        return 1;
    };

    auto l_wsReconnect = [](lua_State* L) -> int {
        int id = static_cast<int>(luaL_checkinteger(L, 1));
        lua_pushboolean(L, NativeNetBridge::getInstance()->wsReconnect(id) ? 1 : 0);
        return 1;
    };

    auto l_wsClose = [](lua_State* L) -> int {
        int id = static_cast<int>(luaL_checkinteger(L, 1));
        NativeNetBridge::getInstance()->wsClose(id);
        return 0;
    };

    // Return order: (eventType, payload, msgId) matching native_boot_compat.lua:1708
    auto l_wsPoll = [](lua_State* L) -> int {
        int id = static_cast<int>(luaL_checkinteger(L, 1));
        WsEvent evt;
        if (NativeNetBridge::getInstance()->wsPollEvent(id, evt)) {
            lua_pushinteger(L, static_cast<lua_Integer>(evt.type));
            lua_pushlstring(L, evt.payload.data(), evt.payload.size());
            lua_pushinteger(L, static_cast<lua_Integer>(evt.msgId));
            return 3;
        }
        lua_pushnil(L);
        return 1;
    };

    lua_pushcfunction(L, l_wsConnect);
    lua_setfield(L, -2, "wsConnect");
    lua_pushcfunction(L, l_wsSend);
    lua_setfield(L, -2, "wsSend");
    lua_pushcfunction(L, l_wsReconnect);
    lua_setfield(L, -2, "wsReconnect");
    lua_pushcfunction(L, l_wsClose);
    lua_setfield(L, -2, "wsClose");
    lua_pushcfunction(L, l_wsPoll);
    lua_setfield(L, -2, "wsPoll");

    lua_setglobal(L, "NativeNet");

    // 2. Host-compatible global WebSocket functions
    lua_pushcfunction(L, l_wsConnect);
    lua_setglobal(L, "__host_ws_connect");
    lua_pushcfunction(L, l_wsSend);
    lua_setglobal(L, "__host_ws_send");
    lua_pushcfunction(L, l_wsReconnect);
    lua_setglobal(L, "__host_ws_reconnect");
    lua_pushcfunction(L, l_wsClose);
    lua_setglobal(L, "__host_ws_close");
    lua_pushcfunction(L, l_wsPoll);
    lua_setglobal(L, "__host_ws_poll");

    // 3. Global socket event constants (leave full SocketListener/SocketManager class wiring to native_boot_compat.lua)
    static const char* kWsConstantsLua = R"(
        MSG_TYPE_SOCKET_OPEN            = MSG_TYPE_SOCKET_OPEN            or 1
        MSG_TYPE_RECEIVE_NEW_MESSAGE    = MSG_TYPE_RECEIVE_NEW_MESSAGE    or 2
        MSG_TYPE_SOCKET_ERROR           = MSG_TYPE_SOCKET_ERROR           or 3
        MSG_TYPE_SOCKET_CLOSE           = MSG_TYPE_SOCKET_CLOSE           or 4
        MSG_TYPE_SOCKET_RECONNECT_OPEN  = MSG_TYPE_SOCKET_RECONNECT_OPEN  or 6
        MSG_TYPE_SOCKET_RECONNECT_ERROR = MSG_TYPE_SOCKET_RECONNECT_ERROR or 7
    )";
    if (luaL_dostring(L, kWsConstantsLua) != 0) {
        lua_pop(L, 1);
    }

    return 0;
}

}  // namespace inuyasha
