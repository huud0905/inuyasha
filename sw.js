const ASSETS_CACHE = "inu-assets-v20";
const CODE_CACHE = "inu-code-v877";
const VFX_BUILD_TAG = "v=20261201r130";
const SKIN_SKILL_TAG = "v=20261205r270";
const SKIN_SKILL_RE = /\/public\/res\/ui\/zj_(?:29\d{2}|90\d{2})\.png(?:\?|$)/i;

function isApiPath(pathname) {
  const p = pathname.toLowerCase();
  return (
    p.startsWith("/api/") ||
    p.startsWith("/sdk/") ||
    p === "/client.aspx" ||
    p.endsWith("/client.aspx") ||
    p.startsWith("/quicksdkserverlist")
  );
}

function isImmutableAssetPath(pathname) {
  const p = pathname.toLowerCase();
  if (p === "/public/res/res_index.json") return false;
  return p.startsWith("/public/res/");
}

self.addEventListener("install", (event) => {
  // Never force-hijack an open AFK gameplay tab mid-session;
  // BootLoadingScene explicitly sends { type: "SKIP_WAITING" } when ready to update.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== ASSETS_CACHE && k !== CODE_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(async () => {
        try {
          const assetCache = await caches.open(ASSETS_CACHE);
          const reqs = await assetCache.keys();
          const stale = reqs.filter((req) => {
            const href = req.url || "";
            const lower = href.toLowerCase();
            if (lower.includes("/public/libs/spine21.js")) return true;
            if (
              (lower.includes("/public/res/animation/effect_") ||
                lower.includes("/public/res/animation/effcet_")) &&
              !href.includes(VFX_BUILD_TAG)
            ) {
              return true;
            }
            if (SKIN_SKILL_RE.test(lower) && !href.includes(SKIN_SKILL_TAG)) {
              return true;
            }
            return false;
          });
          await Promise.all(stale.map((req) => assetCache.delete(req)));
        } catch {}
      })
      .then(() => self.clients.claim())
  );
});

async function fetchForAssetCache(urlHref, isCrossOrigin) {
  const req = isCrossOrigin
    ? new Request(urlHref, { mode: "cors", credentials: "omit" })
    : new Request(urlHref, { credentials: "same-origin" });
  return fetch(req);
}

async function cacheFirstAsset(request) {
  const url = new URL(request.url);
  const cache = await caches.open(ASSETS_CACHE);
  const cached = await cache.match(url.href);
  if (cached) return cached;

  const isCrossOrigin = url.origin !== self.location.origin;
  const networkRes = await fetchForAssetCache(url.href, isCrossOrigin);
  if (networkRes && networkRes.ok && networkRes.type !== "opaque") {
    cache.put(url.href, networkRes.clone()).catch(() => {});
  }
  return networkRes;
}

async function cacheFirstCode(request) {
  const cache = await caches.open(CODE_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  // Bypass browser HTTP disk cache on new CODE_CACHE miss so bumped releases never ingest stale bytes
  let networkRes;
  try {
    networkRes = await fetch(new Request(request, { cache: "no-store" }));
  } catch {
    networkRes = await fetch(request);
  }
  if (networkRes && networkRes.ok) {
    cache.put(request, networkRes.clone()).catch(() => {});
  }
  return networkRes;
}

const PAGE_ENTRY = new Map([
  ["/", "portal"],
  ["/index.html", "portal"],
  ["/trang-chu", "portal"],
  ["/trang-chu/", "portal"],
  ["/trang-chu/index.html", "portal"],
  ["/tai-khoan", "portal"],
  ["/tai-khoan/", "portal"],
  ["/tai-khoan/index.html", "portal"],
  ["/su-kien", "portal"],
  ["/su-kien/", "portal"],
  ["/su-kien/index.html", "portal"],
  ["/bang-xep-hang", "portal"],
  ["/bang-xep-hang/", "portal"],
  ["/bang-xep-hang/index.html", "portal"],
  ["/huong-dan", "portal"],
  ["/huong-dan/", "portal"],
  ["/huong-dan/index.html", "portal"],
  ["/dua-top", "portal"],
  ["/dua-top/", "portal"],
  ["/dua-top/index.html", "portal"],
  ["/dieu-khoan", "portal"],
  ["/dieu-khoan/", "portal"],
  ["/dieu-khoan/index.html", "portal"],
  ["/tai-game", "portal"],
  ["/tai-game/", "portal"],
  ["/tai-game/index.html", "portal"],
  ["/play", "game"],
  ["/play.html", "game"],
  ["/nap", "payment"],
  ["/nap.html", "payment"],
  ["/adnim", "admin"],
  ["/adnim.html", "admin"],
]);

async function networkFirstPage(request, entry) {
  const marker = `<meta name="inu-entry" content="${entry}">`;
  const cache = await caches.open(CODE_CACHE);
  try {
    const reqUrl = new URL(request.url);
    // Cloudflare Pages Clean URLs returns HTTP 308 for /*.html -> /*.
    // Follow redirects inside SW and materialize a fresh non-redirected Response
    // so iOS Safari/WebKit never aborts navigation with "Response served by service worker has redirections".
    const fetchUrl =
      (reqUrl.origin === "https://inuyasha-game.pages.dev" || reqUrl.origin === "https://inuyasha.pages.dev" || reqUrl.origin === "https://khuyendaxoa.com" || reqUrl.origin === "https://play.khuyendaxoa.com") &&
      reqUrl.pathname.endsWith(".html")
        ? reqUrl.origin + (reqUrl.pathname === "/index.html" ? "/" : reqUrl.pathname.slice(0, -5)) + reqUrl.search
        : request.url;
    const networkRes = await fetch(fetchUrl, {
      cache: "no-store",
      redirect: "follow",
      credentials: "same-origin",
    });
    if (networkRes && (networkRes.status >= 500 || networkRes.status === 404)) {
      return (await cache.match(request)) || (await caches.match(request)) || networkRes;
    }
    if (!networkRes || !networkRes.ok) return networkRes;
    const ct = (networkRes.headers.get("content-type") || "").toLowerCase();
    const htmlText = await networkRes.text();
    if (!ct.includes("text/html") || !htmlText.includes(marker)) {
      return new Response("Unexpected page response. Retry shortly.", { status: 503 });
    }
    const cleanHeaders = new Headers(networkRes.headers);
    cleanHeaders.delete("content-encoding");
    cleanHeaders.delete("content-length");
    const cleanRes = new Response(htmlText, {
      status: 200,
      statusText: "OK",
      headers: cleanHeaders,
    });
    cache.put(request, cleanRes.clone()).catch(() => {});
    return cleanRes;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    return Response.error();
  }
}

async function networkFirstCode(request) {
  const cache = await caches.open(CODE_CACHE);
  try {
    const networkRes = await fetch(request);
    if (networkRes && networkRes.ok) {
      cache.put(request, networkRes.clone()).catch(() => {});
    }
    return networkRes;
  } catch {
    const cached = (await cache.match(request)) || (await caches.match(request));
    if (cached) return cached;
    return Response.error();
  }
}

async function staleWhileRevalidateCode(request) {
  const cache = await caches.open(CODE_CACHE);
  const cached = await cache.match(request);
  const fetchPromise = fetch(request)
    .then((networkRes) => {
      if (networkRes && networkRes.ok) {
        cache.put(request, networkRes.clone()).catch(() => {});
      }
      return networkRes;
    })
    .catch(() => cached);
  return cached || fetchPromise;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (isApiPath(url.pathname)) return;
  if (url.pathname === "/sw.js") return;

  const pageEntry = PAGE_ENTRY.get(url.pathname);
  if (url.origin === self.location.origin && pageEntry) {
    event.respondWith(networkFirstPage(req, pageEntry));
    return;
  }

  if (isImmutableAssetPath(url.pathname)) {
    event.respondWith(cacheFirstAsset(req));
    return;
  }

  if (
    url.origin === self.location.origin ||
    url.origin === "https://inuyasha-game.pages.dev" ||
    url.origin === "https://inuyasha.pages.dev" ||
    url.origin === "https://khuyendaxoa.com" ||
    url.origin === "https://play.khuyendaxoa.com"
  ) {
    if (url.pathname === "/manifest.json") {
      event.respondWith(networkFirstCode(req));
      return;
    }
    if (
      url.pathname.startsWith("/src/") ||
      url.pathname.startsWith("/public/src/") ||
      url.pathname.startsWith("/public/libs/")
    ) {
      // Cache-first inside versioned CODE_CACHE: downloads once per release instead of re-fetching ~49MB on every reload
      event.respondWith(cacheFirstCode(req));
      return;
    }
  }
});

let precacheRunning = false;

async function runPrecache(urls, client) {
  if (precacheRunning) return;
  precacheRunning = true;
  try {
    const cache = await caches.open(ASSETS_CACHE);
    const unique = Array.from(new Set(urls.filter(Boolean)));
    const total = unique.length;
    let done = 0;
    let failed = 0;

    const existingKeys = new Set((await cache.keys()).map((r) => r.url));
    const pending = [];
    for (const u of unique) {
      if (existingKeys.has(u)) {
        done += 1;
      } else {
        pending.push(u);
      }
    }

    const notify = (finished = false) => {
      if (!client) return;
      client.postMessage({
        type: "PRECACHE_PROGRESS",
        done,
        total,
        failed,
        finished,
      });
    };

    notify(pending.length === 0);
    if (pending.length === 0) return;

    const CONCURRENCY = 4;
    let idx = 0;
    let lastReport = Date.now();

    async function worker() {
      while (idx < pending.length) {
        const myIdx = idx++;
        const targetUrl = pending[myIdx];
        try {
          const u = new URL(targetUrl);
          const res = await fetchForAssetCache(u.href, u.origin !== self.location.origin);
          if (res && res.ok && res.type !== "opaque") {
            await cache.put(u.href, res);
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
        done += 1;
        const now = Date.now();
        if (now - lastReport > 350 || done === total) {
          lastReport = now;
          notify(done === total);
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    notify(true);
  } finally {
    precacheRunning = false;
  }
}

self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "SKIP_WAITING") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (msg.type === "PRECACHE_URLS" && Array.isArray(msg.urls)) {
    event.waitUntil(runPrecache(msg.urls, event.source));
  }
});
