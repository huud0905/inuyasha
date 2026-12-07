const { app, BrowserWindow, Menu, shell, screen } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const REMOTE_API_BASE = "https://inuyasha-server.onrender.com";
const CODE_CDN_BASE = "https://inuyasha-game.pages.dev";
const CODE_CDN_FALLBACKS = [
  "https://inuyasha-game.pages.dev",
  "https://inuyasha.pages.dev",
  "https://inuyasha.onrender.com",
];
const ASSET_CDN_BASE = "https://inuyasha-web.huud09052009.workers.dev";
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".lua": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".plist": "application/xml; charset=utf-8",
  ".atlas": "text/plain; charset=utf-8",
  ".skel": "application/octet-stream",
  ".wasm": "application/wasm",
};

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let splashWindow = null;
let localServer = null;

function getBundledAssetsDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "game_assets");
  }
  const localPrepared = path.join(__dirname, "app_assets");
  if (fs.existsSync(path.join(localPrepared, "index.html"))) return localPrepared;
  return path.resolve(__dirname, "..", "..");
}

function getOtaOverlayDir() {
  return path.join(app.getPath("userData"), "ota_overlay");
}

function getOtaManifestPath() {
  return path.join(app.getPath("userData"), "ota_manifest.json");
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function updateSplash(msg, pct) {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  const safeMsg = JSON.stringify(String(msg || ""));
  const safePct = Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : -1;
  splashWindow.webContents
    .executeJavaScript(`window.__setSplash && window.__setSplash(${safeMsg}, ${safePct});`)
    .catch(() => {});
}

function parseVersionRev(ver) {
  const m = /^r(\d+)/i.exec(String(ver || "").trim());
  return m ? Number(m[1]) : 0;
}

async function fetchManifestWithTimeout(baseUrl, timeoutMs = 5000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/public/app_manifest.json?t=${Date.now()}`, {
      cache: "no-store",
      signal: ac.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || !json.files) return null;
    return { baseUrl, manifest: json, rev: parseVersionRev(json.version) };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function runDesktopOtaSync(bundledDir, expectedVersion = "") {
  const overlayDir = getOtaOverlayDir();
  fs.mkdirSync(overlayDir, { recursive: true });

  const bundledManifest = readJsonSafe(path.join(bundledDir, "public", "app_manifest.json")) || {
    version: "r127",
    files: {},
  };
  const savedOtaManifest = readJsonSafe(getOtaManifestPath()) || { version: bundledManifest.version, files: {} };
  const localHashes = { ...(bundledManifest.files || {}), ...(savedOtaManifest.files || {}) };

  updateSplash("Đang kiểm tra bản cập nhật mới từ máy chủ...", 5);

  const expectedRev = parseVersionRev(expectedVersion);
  let bestCandidate = await fetchManifestWithTimeout(CODE_CDN_BASE, 5000);
  const needFallback =
    !bestCandidate ||
    (expectedVersion && String(bestCandidate.manifest.version || "") !== expectedVersion && bestCandidate.rev < expectedRev);

  if (needFallback) {
    for (const fallbackBase of CODE_CDN_FALLBACKS) {
      if (fallbackBase === CODE_CDN_BASE) continue;
      const cand = await fetchManifestWithTimeout(fallbackBase, 5000);
      if (cand && (!bestCandidate || cand.rev > bestCandidate.rev)) {
        bestCandidate = cand;
        if (!expectedVersion || cand.rev >= expectedRev) break;
      }
    }
  }

  if (!bestCandidate || !bestCandidate.manifest || !bestCandidate.manifest.files) {
    updateSplash("Khởi động từ tài nguyên đã đóng gói...", 100);
    return { updated: 0, version: savedOtaManifest.version || bundledManifest.version };
  }

  const activeCodeBase = bestCandidate.baseUrl;
  const remoteManifest = bestCandidate.manifest;
  const remoteVersion = String(remoteManifest.version || bundledManifest.version);
  const changed = [];
  for (const [rel, hash] of Object.entries(remoteManifest.files)) {
    if (rel.startsWith("native_cpp/")) continue;
    if (localHashes[rel] !== hash) {
      changed.push([rel, hash]);
    }
  }

  if (changed.length === 0) {
    updateSplash(`Phiên bản mới nhất (${remoteVersion}). Đang vào game...`, 100);
    return { updated: 0, version: remoteVersion };
  }

  updateSplash(`Đang cập nhật ${remoteVersion} (0/${changed.length} tệp)...`, 10);
  const nextOtaFiles = { ...(savedOtaManifest.files || {}) };
  let done = 0;
  let idx = 0;
  const concurrency = 8;

  async function worker() {
    while (idx < changed.length) {
      const [rel, hash] = changed[idx++];
      const encodedRel = rel.split("/").map(encodeURIComponent).join("/");
      const fileBase = rel.startsWith("public/res/") ? ASSET_CDN_BASE : activeCodeBase;
      const url = `${fileBase}/${encodedRel}?v=${encodeURIComponent(remoteVersion)}`;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const resp = await fetch(url, { cache: "no-store" });
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            const dst = path.join(overlayDir, rel);
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            fs.writeFileSync(dst, buf);
            nextOtaFiles[rel] = hash;
            break;
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
      }
      done++;
      const pct = 10 + Math.round((done / changed.length) * 88);
      updateSplash(`Đang cập nhật ${remoteVersion} (${done}/${changed.length} tệp)...`, pct);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, changed.length) }, worker));
  fs.writeFileSync(
    getOtaManifestPath(),
    JSON.stringify({ version: remoteVersion, updatedAt: new Date().toISOString(), files: nextOtaFiles }),
    "utf8"
  );
  updateSplash(`Cập nhật ${remoteVersion} hoàn tất! Đang vào game...`, 100);
  return { updated: changed.length, version: remoteVersion };
}

function resolveAssetFile(bundledDir, overlayDir, rel) {
  for (const dir of [overlayDir, bundledDir]) {
    const file = path.join(dir, rel);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  }
  return null;
}

function startLocalAssetServer(bundledDir, overlayDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const urlObj = new URL(req.url || "/", "http://127.0.0.1");
        let pathname = decodeURIComponent(urlObj.pathname || "/");
        if (pathname === "/__electron_ota_sync" && req.method === "POST") {
          try {
            const targetVer = String(urlObj.searchParams.get("target") || "").trim();
            const syncRes = await runDesktopOtaSync(bundledDir, targetVer);
            if (mainWindow && !mainWindow.isDestroyed()) {
              try {
                await mainWindow.webContents.session.clearCache();
              } catch { /* ignore */ }
            }
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            res.end(JSON.stringify({ ok: true, updated: Number(syncRes?.updated || 0), version: String(syncRes?.version || "") }));
          } catch (syncErr) {
            res.writeHead(500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            res.end(JSON.stringify({ ok: false, error: String(syncErr?.message || syncErr) }));
          }
          return;
        }
        if (pathname === "/") pathname = "/index.html";
        const cleanRel = pathname.replace(/^\/+/, "").replace(/\.\.(\/|\\|$)/g, "");

        const targetFile = resolveAssetFile(bundledDir, overlayDir, cleanRel);

        if (!targetFile) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Not Found");
          return;
        }

        const ext = path.extname(targetFile).toLowerCase();
        const mime = MIME_TYPES[ext] || "application/octet-stream";

        if (cleanRel.toLowerCase() === "index.html" || cleanRel.toLowerCase() === "play.html") {
          let html = fs.readFileSync(targetFile, "utf8");
          const inject = `<script>window.__INU_NATIVE_APP__=true;window.__INU_ELECTRON__=true;window.__INU_PLATFORM__="windows";window.__INU_API_BASE__=${JSON.stringify(REMOTE_API_BASE)};</script>`;
          const headIdx = html.toLowerCase().indexOf("<head>");
          html = headIdx >= 0 ? html.slice(0, headIdx + 6) + inject + html.slice(headIdx + 6) : inject + html;
          res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
          res.end(html);
          return;
        }

        res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
        fs.createReadStream(targetFile).pipe(res);
      } catch (err) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(String(err && err.message ? err.message : err));
      }
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function createSplashWindow() {
  splashWindow = new BrowserWindow({
    width: 480,
    height: 250,
    frame: false,
    resizable: false,
    center: true,
    backgroundColor: "#0b0d14",
    icon: path.join(__dirname, "icon.png"),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });
  splashWindow.loadFile(path.join(__dirname, "splash.html"));
}

function createMainWindow(port, entry = "play.html") {
  Menu.setApplicationMenu(null);
  const DESIGN_ASPECT = 1136 / 640;
  let initW = 1280;
  let initH = 720;
  try {
    const wa = screen.getPrimaryDisplay().workAreaSize;
    const maxW = Math.max(854, Math.floor((wa.width - 24) * 0.92));
    const maxH = Math.max(480, Math.floor((wa.height - 48) * 0.92));
    initW = Math.min(initW, maxW);
    initH = Math.round(initW / DESIGN_ASPECT);
    if (initH > maxH) {
      initH = maxH;
      initW = Math.round(initH * DESIGN_ASPECT);
    }
  } catch {
    // fallback 1280x720
  }
  mainWindow = new BrowserWindow({
    width: initW,
    height: initH,
    useContentSize: true,
    center: true,
    minWidth: 854,
    minHeight: 480,
    title: "InuYasha — Khuyển Dạ Xoa",
    backgroundColor: "#000000",
    icon: path.join(__dirname, "icon.png"),
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type === "keyDown" && input.key === "F11") {
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    }
  });

  mainWindow.once("ready-to-show", () => {
    if (splashWindow && !splashWindow.isDestroyed()) {
      splashWindow.close();
      splashWindow = null;
    }
    mainWindow.show();
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/${entry}`);
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  createSplashWindow();
  const bundledDir = getBundledAssetsDir();
  const overlayDir = getOtaOverlayDir();

  try {
    let expectedVer = "";
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 3500);
      const hr = await fetch(`${REMOTE_API_BASE}/api/health?t=${Date.now()}`, { cache: "no-store", signal: ac.signal }).finally(() => clearTimeout(t));
      if (hr.ok) {
        const hj = await hr.json().catch(() => null);
        if (hj?.version) expectedVer = String(hj.version).trim();
      }
    } catch { /* ignore */ }
    await runDesktopOtaSync(bundledDir, expectedVer);
  } catch (err) {
    console.warn("[InuYasha Desktop] OTA sync warning:", err);
  }

  const { server, port } = await startLocalAssetServer(bundledDir, overlayDir);
  localServer = server;
  const entry = resolveAssetFile(bundledDir, overlayDir, "play.html") ? "play.html" : "index.html";
  createMainWindow(port, entry);
});

app.on("window-all-closed", () => {
  if (localServer) {
    try { localServer.close(); } catch {}
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});
