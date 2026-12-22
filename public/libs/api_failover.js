(function (g) {
    "use strict";
    if (g.__INU_API_FAILOVER__ || typeof g.fetch !== "function") return;

    // Các cặp máy chủ (VPS, Render)
    const PAIRS = [
        ["https://s1.khuyendaxoa.com", "https://inuyasha-server.onrender.com"],
        ["https://s2.khuyendaxoa.com", "https://inuyasha-server-2.onrender.com"],
        ["https://s3.khuyendaxoa.com", "https://inuyasha-server-s3.onrender.com"]
    ];

    // Xây dựng bản đồ ánh xạ origin -> [preferred, backup]
    const map = new Map();
    for (let i = 0; i < PAIRS.length; i++) {
        const pair = PAIRS[i];
        map.set(pair[0], pair);
        map.set(pair[1], pair);
    }

    const nativeFetch = g.fetch.bind(g);
    const NativeWS = g.WebSocket;
    const bad = new Map(); // origin -> true khi bị coi là chết
    const suspecting = new Set();
    const GATEWAY = new Set([502, 503, 504, 520, 521, 522, 523, 524]);

    // Kiểm tra nghi vấn origin
    function suspect(origin) {
        if (bad.has(origin) || suspecting.has(origin)) return;
        suspecting.add(origin);
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6000);
        nativeFetch(origin + "/api/serverlist", {
            signal: ctrl.signal,
            cache: "no-store"
        }).then(res => {
            clearTimeout(timer);
            if (!res.ok) markBad(origin);
            suspecting.delete(origin);
        }).catch(() => {
            clearTimeout(timer);
            markBad(origin);
            suspecting.delete(origin);
        });
    }

    // Đánh dấu origin là chết và lên lịch kiểm tra lại
    function markBad(origin) {
        if (bad.has(origin)) return;
        bad.set(origin, true);

        function check() {
            if (!bad.has(origin)) return;
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 8000);
            nativeFetch(origin + "/api/serverlist", {
                signal: ctrl.signal,
                cache: "no-store"
            }).then(res => {
                clearTimeout(timer);
                if (res.ok) {
                    bad.delete(origin);
                } else {
                    setTimeout(check, 30000);
                }
            }).catch(() => {
                clearTimeout(timer);
                setTimeout(check, 30000);
            });
        }
        setTimeout(check, 30000);
    }

    // Chọn origin tối ưu
    function pick(origin) {
        const pair = map.get(origin);
        if (!pair) return origin;
        if (!bad.has(pair[0])) return pair[0];
        if (!bad.has(pair[1])) return pair[1];
        return origin; // Cả hai cùng chết thì trả về origin được truyền vào
    }

    // Lấy origin còn lại trong cặp
    function other(origin) {
        const pair = map.get(origin);
        if (!pair) return origin;
        return pair[0] === origin ? pair[1] : pair[0];
    }

    // Thực hiện fetch kèm timeout và xử lý AbortController riêng
    function fetchOnce(url, init, timeoutMs) {
        if (!timeoutMs || timeoutMs <= 0) {
            return nativeFetch(url, init);
        }
        return new Promise((resolve, reject) => {
            const ctrl = new AbortController();
            let timedOut = false;
            const timer = setTimeout(() => {
                timedOut = true;
                const err = new Error("Request timeout");
                err.inuTimeout = true;
                ctrl.abort();
                reject(err);
            }, timeoutMs);

            let externalAborted = false;
            if (init && init.signal) {
                if (init.signal.aborted) {
                    clearTimeout(timer);
                    return reject(init.signal.reason);
                }
                init.signal.addEventListener("abort", () => {
                    externalAborted = true;
                    ctrl.abort();
                    clearTimeout(timer);
                    reject(init.signal.reason);
                }, { once: true });
            }

            const newInit = init ? Object.assign({}, init, { signal: ctrl.signal }) : { signal: ctrl.signal };

            nativeFetch(url, newInit).then(res => {
                clearTimeout(timer);
                if (!timedOut && !externalAborted) {
                    resolve(res);
                }
            }).catch(err => {
                clearTimeout(timer);
                if (!timedOut && !externalAborted) {
                    reject(err);
                }
            });
        });
    }

    // Bọc hàm fetch toàn cục
    function wrappedFetch(input, init) {
        let urlObj;
        if (typeof input === "string") {
            try {
                urlObj = new URL(input, g.location.href);
            } catch (e) {
                return nativeFetch(input, init);
            }
        } else if (input && typeof input.href === "string") {
            try {
                urlObj = new URL(input.href);
            } catch (e) {
                return nativeFetch(input, init);
            }
        } else {
            return nativeFetch(input, init);
        }

        const origin = urlObj.origin;
        if (!map.has(origin)) {
            return nativeFetch(input, init);
        }

        const p = urlObj.pathname.toLowerCase();
        const path = urlObj.pathname + urlObj.search;
        const method = (init && init.method || "GET").toUpperCase();
        const safe = method === "GET" || method === "HEAD" || p === "/api/serverlist" || p === "/api/client-error";

        // Lệnh game tự luân phiên giữa các địa chỉ, không được gửi về VPS bị treo
        const first = p === "/api/rpc" ? (!bad.has(origin) ? origin : pick(origin)) : pick(origin);
        const second = other(first);

        const isQuickPath = p === "/api/serverlist" || p === "/api/health" || p.indexOf("/api/sdk/") === 0;
        const timeoutMs = bad.has(second) ? 0 : (isQuickPath ? 6000 : 20000);
        const actualTimeout = safe ? timeoutMs : 0;

        let firstUrl = first + path;

        const startedAt = Date.now();
        return fetchOnce(firstUrl, init, actualTimeout).then(res => {
            if (GATEWAY.has(res.status)) {
                markBad(first);
                if (!safe) return res;
                let secondUrl = second + path;
                return fetchOnce(secondUrl, init, 0).then(res2 => {
                    if (GATEWAY.has(res2.status)) markBad(second);
                    return res2;
                }).catch(err2 => {
                    if (!(init && init.signal && init.signal.aborted)) markBad(second);
                    return res;
                });
            }
            return res;
        }).catch(err => {
            if (init && init.signal && init.signal.aborted) {
                if (Date.now() - startedAt >= 5000) suspect(first);
                throw err;
            }
            markBad(first);
            if (!safe) throw err;
            let secondUrl = second + path;
            return fetchOnce(secondUrl, init, 0).then(res2 => {
                if (GATEWAY.has(res2.status)) markBad(second);
                return res2;
            }).catch(err2 => {
                if (!(init && init.signal && init.signal.aborted)) markBad(second);
                throw err;
            });
        });
    }

    g.fetch = wrappedFetch;

    // Bọc WebSocket
    if (NativeWS) {
        function InuWebSocket(url, protocols) {
            let u = url;
            try {
                const parsed = new URL(url);
                if (parsed.protocol === "wss:" || parsed.protocol === "ws:") {
                    const httpOrigin = "https://" + parsed.host;
                    if (map.has(httpOrigin)) {
                        const targetHttp = pick(httpOrigin);
                        const targetHost = new URL(targetHttp).host;
                        parsed.host = targetHost;
                        u = parsed.href;
                    }
                }
            } catch (e) {
                u = url;
            }
            try {
                return protocols === undefined ? new NativeWS(u) : new NativeWS(u, protocols);
            } catch (e) {
                return protocols === undefined ? new NativeWS(url) : new NativeWS(url, protocols);
            }
        }
        InuWebSocket.prototype = NativeWS.prototype;
        InuWebSocket.CONNECTING = NativeWS.CONNECTING;
        InuWebSocket.OPEN = NativeWS.OPEN;
        InuWebSocket.CLOSING = NativeWS.CLOSING;
        InuWebSocket.CLOSED = NativeWS.CLOSED;
        g.WebSocket = InuWebSocket;
    }

    // Kiểm tra sơ bộ VPS đầu tiên khi tải trang
    const loc = g.location;
    if (loc && loc.hostname !== "localhost" && loc.hostname !== "127.0.0.1" && loc.protocol !== "file:") {
        suspect(PAIRS[0][0]);
    }

    g.__INU_API_FAILOVER__ = {
        pick,
        markBad,
        isBad: (o) => bad.has(o),
        pairs: PAIRS
    };

})(typeof window !== "undefined" ? window : globalThis);
