/**
 * Universal Mobile OTA Updater for Capacitor (.apk / .ipa).
 * - Bundled assets live inside the APK / IPA (zero initial 272MB download).
 * - On launch, checks `${API_BASE}/public/app_manifest.json`.
 * - Downloads ONLY changed/added files into IndexedDB (`inu_ota_v1`) with a
 *   progress overlay, then intercepts fetch/XHR/Image/Audio to serve updated
 *   files from IndexedDB while unchanged files load straight from local bundle.
 */
(function () {
  if (!window.__INU_NATIVE_APP__ || window.__INU_PLATFORM__ === "windows") {
    window.__INU_OTA_READY__ = Promise.resolve({ mode: "skip" });
    return;
  }

  const API_BASE = String(window.__INU_API_BASE__ || "https://inuyasha-server.onrender.com").replace(/\/+$/, "");
  const CODE_CDN_BASE = "https://inuyasha.onrender.com";
  const CODE_CDN_FALLBACKS = [
    "https://inuyasha.onrender.com",
  ];
  const ASSET_CDN_BASE = "https://inuyasha-web.huud09052009.workers.dev";
  const DB_NAME = "inu_ota_v1";
  const STORE_FILES = "files";
  const STORE_META = "meta";

  const otaBlobUrls = new Map();
  const otaBlobMap = new Map();
  const otaAvailableKeys = new Set();
  const MAX_LRU_BLOB_URLS = 48;
  let activeOtaDb = null;
  let interceptorsInstalled = false;
  window.__INU_OTA_MAP__ = otaBlobUrls;

  function invalidateCachedAsset(rel) {
    otaBlobMap.delete(rel);
    if (otaBlobUrls.has(rel)) {
      const oldUrl = otaBlobUrls.get(rel);
      otaBlobUrls.delete(rel);
      if (oldUrl && typeof URL.revokeObjectURL === "function") {
        try { URL.revokeObjectURL(oldUrl); } catch {}
      }
    }
  }

  function touchLruBlobUrl(rel, blob) {
    if (otaBlobUrls.has(rel)) {
      const existing = otaBlobUrls.get(rel);
      otaBlobUrls.delete(rel);
      otaBlobUrls.set(rel, existing);
      return existing;
    }
    const url = URL.createObjectURL(blob);
    otaBlobUrls.set(rel, url);
    while (otaBlobUrls.size > MAX_LRU_BLOB_URLS) {
      const oldestKey = otaBlobUrls.keys().next().value;
      const oldestUrl = otaBlobUrls.get(oldestKey);
      otaBlobUrls.delete(oldestKey);
      if (oldestUrl && typeof URL.revokeObjectURL === "function") {
        try { URL.revokeObjectURL(oldestUrl); } catch {}
      }
    }
    return url;
  }

  function idbGetAllKeys(db, store) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const st = tx.objectStore(store);
      if (typeof st.getAllKeys === "function") {
        const req = st.getAllKeys();
        req.onsuccess = () => resolve((req.result || []).map(String));
        req.onerror = () => reject(req.error);
        return;
      }
      const out = [];
      const cur = st.openKeyCursor ? st.openKeyCursor() : st.openCursor();
      cur.onsuccess = (e) => {
        const c = e.target.result;
        if (c) {
          out.push(String(c.key));
          c.continue();
        } else {
          resolve(out);
        }
      };
      cur.onerror = () => reject(cur.error);
    });
  }

  function normPath(rawUrl) {
    if (typeof rawUrl !== "string") return "";
    let s = rawUrl.trim();
    if (!s || s.startsWith("data:") || s.startsWith("blob:") || s.startsWith("ws:") || s.startsWith("wss:")) return "";
    if (s.startsWith(API_BASE + "/")) return "";
    try {
      const u = new URL(s, location.href);
      if (u.origin !== location.origin && !s.startsWith("./") && !s.startsWith("public/") && !s.startsWith("src/")) {
        return "";
      }
      s = u.pathname.replace(/^\/+/, "");
    } catch {
      s = s.split("?")[0].split("#")[0].replace(/^\.\//, "").replace(/^\/+/, "");
    }
    return s;
  }

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_FILES)) db.createObjectStore(STORE_FILES);
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbGet(db, store, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function idbPut(db, store, key, val) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB write error"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  function idbDelete(db, store, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite");
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB delete error"));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    });
  }

  function idbGetAllEntries(db, store) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readonly");
      const st = tx.objectStore(store);
      const out = [];
      const cur = st.openCursor();
      cur.onsuccess = (e) => {
        const c = e.target.result;
        if (c) {
          out.push([String(c.key), c.value]);
          c.continue();
        } else {
          resolve(out);
        }
      };
      cur.onerror = () => reject(cur.error);
    });
  }

  function showOverlay(text, pct) {
    let el = document.getElementById("inu-ota-overlay");
    if (!el) {
      el = document.createElement("div");
      el.id = "inu-ota-overlay";
      el.style.cssText =
        "position:fixed;inset:0;z-index:999999;background:rgba(10,12,18,0.92);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#f8ead6;font-family:system-ui,-apple-system,sans-serif;padding:24px;";
      el.innerHTML =
        '<div style="font-size:20px;font-weight:700;margin-bottom:12px;color:#fbbf24;">InuYasha — Cập Nhật Tài Nguyên</div>' +
        '<div id="inu-ota-msg" style="font-size:14px;margin-bottom:14px;opacity:.92;">Đang kiểm tra phiên bản mới...</div>' +
        '<div style="width:min(360px,80vw);height:10px;background:#1f2937;border-radius:999px;overflow:hidden;border:1px solid #374151;">' +
        '<div id="inu-ota-bar" style="width:0%;height:100%;background:linear-gradient(90deg,#f59e0b,#ef4444);transition:width .15s;"></div></div>';
      document.body.appendChild(el);
    }
    const msgEl = document.getElementById("inu-ota-msg");
    const barEl = document.getElementById("inu-ota-bar");
    if (msgEl && text) msgEl.textContent = text;
    if (barEl && typeof pct === "number") barEl.style.width = Math.max(0, Math.min(100, pct)) + "%";
  }

  function hideOverlay() {
    const el = document.getElementById("inu-ota-overlay");
    if (el) el.remove();
  }

  function installInterceptors() {
    if (interceptorsInstalled) return;
    interceptorsInstalled = true;
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const raw = typeof input === "string" ? input : (input instanceof URL ? input.href : (input && input.url) || "");
      const rel = normPath(raw);
      if (rel && otaBlobMap.has(rel)) {
        const blob = otaBlobMap.get(rel);
        return Promise.resolve(
          new Response(blob, {
            status: 200,
            headers: { "Content-Type": blob.type || "application/octet-stream" },
          })
        );
      }
      if (rel && otaAvailableKeys.has(rel) && activeOtaDb) {
        return idbGet(activeOtaDb, STORE_FILES, rel)
          .then((blob) => {
            if (blob instanceof Blob) {
              return new Response(blob, {
                status: 200,
                headers: { "Content-Type": blob.type || "application/octet-stream" },
              });
            }
            return origFetch(input, init);
          })
          .catch(() => origFetch(input, init));
      }
      return origFetch(input, init);
    };

    const origXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      const args = Array.prototype.slice.call(arguments);
      const rel = normPath(String(url || ""));
      if (rel && otaBlobUrls.has(rel)) {
        args[1] = otaBlobUrls.get(rel);
      }
      return origXhrOpen.apply(this, args);
    };

    function patchSrc(proto) {
      const desc = Object.getOwnPropertyDescriptor(proto, "src");
      if (!desc || !desc.set || !desc.get) return;
      Object.defineProperty(proto, "src", {
        get: function () { return desc.get.call(this); },
        set: function (v) {
          const seq = (this.__inuOtaSrcSeq || 0) + 1;
          this.__inuOtaSrcSeq = seq;
          const rawStr = String(v || "");
          const rel = normPath(rawStr);
          if (rel && otaBlobUrls.has(rel)) {
            return desc.set.call(this, otaBlobUrls.get(rel));
          }
          if (rel && otaAvailableKeys.has(rel) && activeOtaDb) {
            const el = this;
            idbGet(activeOtaDb, STORE_FILES, rel)
              .then((blob) => {
                if (el.__inuOtaSrcSeq !== seq) return;
                if (blob instanceof Blob) {
                  desc.set.call(el, touchLruBlobUrl(rel, blob));
                } else {
                  desc.set.call(el, rawStr);
                }
              })
              .catch(() => {
                if (el.__inuOtaSrcSeq === seq) desc.set.call(el, rawStr);
              });
            return;
          }
          return desc.set.call(this, v);
        },
        configurable: true,
      });
    }
    if (typeof HTMLImageElement !== "undefined") patchSrc(HTMLImageElement.prototype);
    if (typeof HTMLAudioElement !== "undefined") patchSrc(HTMLAudioElement.prototype);
    if (typeof HTMLMediaElement !== "undefined") patchSrc(HTMLMediaElement.prototype);
  }

  function parseVersionRev(ver) {
    const m = /^r(\d+)/i.exec(String(ver || "").trim());
    return m ? Number(m[1]) : 0;
  }

  async function fetchRemoteManifest(baseUrl, timeoutMs) {
    const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
    try {
      const res = await fetch(baseUrl + "/public/app_manifest.json?t=" + Date.now(), {
        cache: "no-store",
        ...(ac ? { signal: ac.signal } : {}),
      });
      if (!res.ok) return null;
      const json = await res.json();
      if (!json || !json.files) return null;
      return { baseUrl, manifest: json, rev: parseVersionRev(json.version) };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function checkAndApplyOta(onProgress, useOverlay = false, expectedVersion = "") {
    let db = null;
    let remoteVersion = "";
    let bundledVersion = "r126";
    let srcChanged = false;
    let luaBootChanged = false;
    let updatedCount = 0;
    let totalFailedCount = 0;
    let activeCodeBase = CODE_CDN_BASE;
    try {
      db = await openDb();
      const [bundledManifest, cachedHashes] = await Promise.all([
        fetch("./public/app_manifest.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
        idbGet(db, STORE_META, "hashes").catch(() => ({})),
      ]);
      const localHashes = Object.assign({}, (bundledManifest && bundledManifest.files) || {}, cachedHashes || {});
      bundledVersion = (bundledManifest && bundledManifest.version) || "r126";
      const savedVer = await idbGet(db, STORE_META, "version").catch(() => "");
      const localVersion = String(savedVer || bundledVersion);

      if (typeof onProgress === "function") {
        onProgress({
          phase: "checking",
          percent: 15,
          message: "Đang kiểm tra phiên bản mới nhất...",
          localVersion,
          remoteVersion: "",
          done: 0,
          total: 0,
        });
      }

      const expectedRev = parseVersionRev(expectedVersion);
      let bestCand = await fetchRemoteManifest(API_BASE, 6000);
      const needFallback =
        !bestCand ||
        (expectedVersion && String(bestCand.manifest.version || "") !== expectedVersion && bestCand.rev < expectedRev);
      if (needFallback) {
        for (const fb of CODE_CDN_FALLBACKS) {
          if (fb === API_BASE) continue;
          const cand = await fetchRemoteManifest(fb, 6000);
          if (cand && (!bestCand || cand.rev > bestCand.rev)) {
            bestCand = cand;
            if (!expectedVersion || cand.rev >= expectedRev) break;
          }
        }
      }
      const remoteManifest = bestCand ? bestCand.manifest : null;
      activeCodeBase = CODE_CDN_BASE;

      if (remoteManifest && remoteManifest.files) {
        remoteVersion = String(remoteManifest.version || bundledVersion);
        const remoteRev = parseVersionRev(remoteVersion);
        const localRev = parseVersionRev(localVersion);
        const isDowngrade = remoteRev > 0 && localRev > 0 && remoteRev < localRev;
        const changed = [];
        if (!isDowngrade) {
          for (const [rel, hash] of Object.entries(remoteManifest.files)) {
            if (rel.startsWith("native_cpp/")) continue;
            if (localHashes[rel] !== hash) {
              changed.push([rel, hash]);
            }
          }
        } else {
          remoteVersion = localVersion;
        }
        if (changed.length > 0) {
          const msgStart = `Đang cập nhật phiên bản ${remoteVersion} (0/${changed.length} tệp)...`;
          if (useOverlay) showOverlay(msgStart, 2);
          if (typeof onProgress === "function") {
            onProgress({
              phase: "updating",
              percent: 5,
              message: msgStart,
              localVersion,
              remoteVersion,
              done: 0,
              total: changed.length,
            });
          }
          let done = 0;
          let failedCount = 0;
          const nextHashes = Object.assign({}, cachedHashes || {});
          const concurrency = 8;
          let idx = 0;
          async function worker() {
            while (idx < changed.length) {
              const [rel, hash] = changed[idx++];
              let fileOk = false;
              const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
              const timer = ac ? setTimeout(() => ac.abort(), 15000) : null;
              try {
                const fileBase = rel.startsWith("public/res/") ? ASSET_CDN_BASE : activeCodeBase;
                const encodedRel = rel.split("/").map(encodeURIComponent).join("/");
                const resp = await fetch(fileBase + "/" + encodedRel + "?v=" + encodeURIComponent(remoteVersion), {
                  cache: "no-store",
                  ...(ac ? { signal: ac.signal } : {}),
                });
                if (resp.ok) {
                  const buf = await resp.arrayBuffer();
                  const expectedPrefix = String(hash || "").trim().toLowerCase();
                  let hashVerified = true;
                  if (expectedPrefix && /^[a-f0-9]{8,64}$/.test(expectedPrefix) && globalThis.crypto && crypto.subtle && typeof crypto.subtle.digest === "function") {
                    try {
                      const digest = await crypto.subtle.digest("SHA-256", buf);
                      const actualHex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
                      if (!actualHex.startsWith(expectedPrefix)) {
                        hashVerified = false;
                      }
                    } catch {
                      // Allow fallback on environments where subtle.digest is unavailable
                    }
                  }
                  if (hashVerified) {
                    const mime = resp.headers.get("content-type") || "application/octet-stream";
                    const blob = new Blob([buf], { type: mime });
                    await idbPut(db, STORE_FILES, rel, blob);
                    invalidateCachedAsset(rel);
                    nextHashes[rel] = hash;
                    if (rel.startsWith("src/")) srcChanged = true;
                    if (rel.includes("lua_boot_bundle.json")) luaBootChanged = true;
                    updatedCount++;
                    fileOk = true;
                  }
                }
              } catch {
                // Retry next launch if a single asset fails
              } finally {
                if (timer) clearTimeout(timer);
              }
              if (!fileOk) failedCount++;
              done++;
              const pct = Math.max(5, Math.round((done / changed.length) * 100));
              const msg = `Đang cập nhật phiên bản ${remoteVersion} (${done}/${changed.length} tệp)...`;
              if (useOverlay) showOverlay(msg, pct);
              if (typeof onProgress === "function") {
                onProgress({
                  phase: "updating",
                  percent: pct,
                  message: msg,
                  localVersion,
                  remoteVersion,
                  done,
                  total: changed.length,
                });
              }
            }
          }
          await Promise.all(Array.from({ length: Math.min(concurrency, changed.length) }, worker));
          totalFailedCount = failedCount;
          await idbPut(db, STORE_META, "hashes", nextHashes);
          if (failedCount === 0) {
            await idbPut(db, STORE_META, "version", remoteVersion);
            // Prune obsolete overlay files removed from the new manifest
            try {
              const allStoredKeys = await idbGetAllKeys(db, STORE_FILES);
              const remoteFileMap = remoteManifest.files || {};
              let hashesPruned = false;
              for (const k of allStoredKeys) {
                if (!Object.prototype.hasOwnProperty.call(remoteFileMap, k)) {
                  await idbDelete(db, STORE_FILES, k);
                  invalidateCachedAsset(k);
                  delete nextHashes[k];
                  hashesPruned = true;
                }
              }
              if (hashesPruned) {
                await idbPut(db, STORE_META, "hashes", nextHashes);
              }
            } catch {}
          }
        }

        // Check if any JS module under src/ differs from the bundled app version
        const bundledFiles = (bundledManifest && bundledManifest.files) || {};
        for (const [rel, hash] of Object.entries(remoteManifest.files)) {
          if (rel.startsWith("src/") && bundledFiles[rel] !== hash) {
            srcChanged = true;
            break;
          }
        }
      }

      // Index OTA overlay keys WITHOUT loading every IndexedDB Blob into RAM at boot
      // (prevents iOS WKWebView Jetsam OOM spikes after large skin/chunk updates).
      // Only tiny core manifests stay hot in otaBlobMap; all other files load lazily from IndexedDB.
      activeOtaDb = db;
      const keys = await idbGetAllKeys(db, STORE_FILES);
      otaAvailableKeys.clear();
      for (const rel of keys) {
        otaAvailableKeys.add(rel);
      }
      const eagerKeys = keys.filter(
        (rel) =>
          rel === "public/res/res_index.json" ||
          rel === "public/src/spine_meta_index.json" ||
          rel === "public/libs/lua_polyfills.lua"
      );
      for (const rel of eagerKeys) {
        try {
          const blob = await idbGet(db, STORE_FILES, rel);
          if (blob instanceof Blob) {
            otaBlobMap.set(rel, blob);
          }
        } catch {}
      }
      if (otaAvailableKeys.size > 0) {
        installInterceptors();
      }
      if (useOverlay) hideOverlay();
      return {
        mode: "ota",
        remoteVersion: remoteVersion || bundledVersion,
        localVersion,
        codeBaseUrl: activeCodeBase,
        srcChanged,
        luaBootChanged,
        updatedCount,
        failedCount: totalFailedCount,
        offline: !remoteManifest,
        overlayCount: otaAvailableKeys.size,
      };
    } catch (e) {
      if (useOverlay) hideOverlay();
      return { mode: "fallback", error: String(e && e.message ? e.message : e) };
    }
  }

  let lastOtaPromise = null;
  let lastOtaResult = null;
  window.__INU_RUN_OTA_CHECK__ = (onProgress, expectedVersion) => {
    const expRev = parseVersionRev(expectedVersion);
    const cachedRev = parseVersionRev(lastOtaResult && lastOtaResult.remoteVersion);
    if (lastOtaResult && (!expRev || cachedRev >= expRev)) {
      return Promise.resolve(lastOtaResult);
    }
    if (lastOtaPromise && !expectedVersion) return lastOtaPromise;
    lastOtaPromise = checkAndApplyOta(onProgress, false, String(expectedVersion || "")).then((r) => {
      lastOtaResult = r;
      return r;
    });
    return lastOtaPromise;
  };
  let inFlightOtaPromise = null;
  window.__INU_FORCE_OTA_RECHECK__ = (onProgress, expectedVersion) => {
    if (inFlightOtaPromise) return inFlightOtaPromise;
    lastOtaResult = null;
    inFlightOtaPromise = checkAndApplyOta(onProgress, false, String(expectedVersion || ""))
      .then((r) => {
        lastOtaResult = r;
        return r;
      })
      .finally(() => {
        inFlightOtaPromise = null;
      });
    lastOtaPromise = inFlightOtaPromise;
    return inFlightOtaPromise;
  };
  lastOtaPromise = checkAndApplyOta(null, true).then((r) => {
    lastOtaResult = r;
    return r;
  });
  window.__INU_OTA_READY__ = lastOtaPromise;
})();
