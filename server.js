#!/usr/bin/env node
/**
 * InuYasha Web Standalone Node.js Backend & Static Server
 * Uses ONLY Node.js built-in modules (node:http, node:fs, node:path, node:os, node:sqlite).
 */

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  NodeSqliteDB,
  TursoHttpClient,
  TursoWriteRecorderConn,
} from "./js_backend/db_adapter.js";
import { setRuntimeEnv } from "./js_backend/runtime_env.js";
import {
  initDbSchema,
  handleSdkRequest,
  handleServerlistRequest,
} from "./js_backend/server_init_helpers.js";
import { handleRpcRequest } from "./js_backend/server_core.js";
import * as admin_engine from "./js_backend/admin_engine.js";
import { loadLocalTursoConfig, pullTursoToSqlite } from "./sync_turso.mjs";

const WEB_ROOT = path.dirname(fileURLToPath(import.meta.url));
const APP_VERSION = "r126";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".lua": "text/plain; charset=utf-8",
  ".luac": "application/octet-stream",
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
  ".mp4": "video/mp4",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".atlas": "text/plain; charset=utf-8",
  ".skel": "application/octet-stream",
  ".plist": "application/xml; charset=utf-8",
  ".fnt": "text/plain; charset=utf-8",
  ".tmx": "application/xml; charset=utf-8",
  ".wasm": "application/wasm",
  ".mobileconfig": "application/x-apple-aspen-config; charset=utf-8",
};

function isTailscaleCgnat(ip) {
  const parts = String(ip || "").split(".").map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function detectTailscaleIps() {
  const found = [];
  const addIp = (ip, requireCgnat = false) => {
    const clean = String(ip || "").trim();
    if (!clean || found.includes(clean)) return;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(clean)) {
      if (!requireCgnat || isTailscaleCgnat(clean)) found.push(clean);
    }
  };

  try {
    const out = execFileSync("tailscale", ["ip", "-4"], {
      encoding: "utf8",
      timeout: 2000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const line of out.split(/\r?\n/)) addIp(line, false);
  } catch {
    // tailscale CLI optional
  }

  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info.family === "IPv4" && !info.internal) {
        addIp(info.address, true);
      }
    }
  }
  return found;
}

function detectLanIp() {
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info.family === "IPv4" && !info.internal && !isTailscaleCgnat(info.address)) {
        return info.address;
      }
    }
  }
  return "";
}

function parseCliArgs(argv) {
  const opts = {
    host: "0.0.0.0",
    tailscale: false,
    port: 8089,
    db: path.join(WEB_ROOT, "data", "inuyasha.db"),
    initOnly: false,
    noTurso: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--host" && argv[i + 1]) {
      opts.host = argv[++i];
    } else if (arg === "--tailscale") {
      opts.tailscale = true;
    } else if (arg === "--port" && argv[i + 1]) {
      opts.port = parseInt(argv[++i], 10) || 8089;
    } else if (arg === "--db" && argv[i + 1]) {
      opts.db = path.resolve(argv[++i]);
    } else if (arg === "--init-only") {
      opts.initOnly = true;
    } else if (arg === "--no-turso") {
      opts.noTurso = true;
    }
  }
  return opts;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
  };
}

function sendJson(res, data, statusCode = 200) {
  const body = Buffer.from(JSON.stringify(data), "utf8");
  res.writeHead(statusCode, {
    ...corsHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": String(body.length),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function queryToDict(searchParams) {
  const out = {};
  for (const [k, v] of searchParams.entries()) {
    if (!(k in out)) out[k] = [];
    out[k].push(v);
  }
  return out;
}

function resolveRequestOrigin(req, fallbackOrigin) {
  const host = req.headers["host"];
  if (!host) return fallbackOrigin;
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim() || "http";
  return `${proto}://${host}`;
}

function handleStatic(req, res, urlPath) {
  if (urlPath === "/favicon.ico") {
    const fav = path.join(WEB_ROOT, "favicon.ico");
    if (!fs.existsSync(fav)) {
      res.writeHead(204, { ...corsHeaders(), "Content-Length": "0" });
      res.end();
      return;
    }
  }

  let cleanPath = urlPath === "/" ? "/index.html" : urlPath;
  try {
    cleanPath = decodeURIComponent(cleanPath);
  } catch {
    // keep raw
  }

  const isMobileConfig = cleanPath.toLowerCase() === "/inuyasha.mobileconfig"
    || cleanPath.toLowerCase() === "/public/inuyasha.mobileconfig";
  if (isMobileConfig) {
    cleanPath = "/public/inuyasha.mobileconfig";
  }

  const filePath = path.resolve(WEB_ROOT, cleanPath.replace(/^\/+/, ""));
  const rel = path.relative(WEB_ROOT, filePath);
  if (rel.startsWith("..") || path.isAbsolute(rel) || !fs.existsSync(filePath)) {
    res.writeHead(404, corsHeaders());
    res.end("File Not Found");
    return;
  }

  const stat = fs.statSync(filePath);
  if (stat.isDirectory()) {
    res.writeHead(404, corsHeaders());
    res.end("File Not Found");
    return;
  }

  if (cleanPath.toLowerCase() === "/index.html") {
    try {
      let content = fs.readFileSync(filePath, "utf8");
      const injectScript = "<script>window.__INU_BACKEND__ = true;</script>";
      const headIdx = content.toLowerCase().indexOf("<head>");
      if (headIdx >= 0) {
        content = content.slice(0, headIdx + 6) + injectScript + content.slice(headIdx + 6);
      } else {
        content = injectScript + content;
      }
      const buf = Buffer.from(content, "utf8");
      res.writeHead(200, {
        ...corsHeaders(),
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": String(buf.length),
        "Cache-Control": "no-store",
      });
      res.end(buf);
      return;
    } catch {
      // fallthrough to standard static serving
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const rangeHeader = req.headers["range"];
  if (rangeHeader) {
    const m = /^bytes=(\d+)-(\d*)/.exec(String(rangeHeader));
    if (m) {
      const start = parseInt(m[1], 10);
      const end = m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
      if (start >= stat.size) {
        res.writeHead(416, {
          ...corsHeaders(),
          "Content-Range": `bytes */${stat.size}`,
          "Content-Length": "0",
        });
        res.end();
        return;
      }
      const length = end - start + 1;
      res.writeHead(206, {
        ...corsHeaders(),
        "Content-Type": mime,
        "Content-Length": String(length),
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes",
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    ...corsHeaders(),
    "Content-Type": mime,
    "Content-Length": String(stat.size),
    "Accept-Ranges": "bytes",
    ...(isMobileConfig
      ? {
          "Content-Disposition": 'attachment; filename="InuYasha.mobileconfig"',
          "Cache-Control": "no-cache",
        }
      : {}),
  });
  fs.createReadStream(filePath).pipe(res);
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  setRuntimeEnv(process.env);

  const db = new NodeSqliteDB(opts.db);
  const initConn = db.getConnection();
  try {
    initDbSchema(initConn);
    initConn.commit();
  } finally {
    initConn.close();
  }

  let turso = null;
  if (!opts.noTurso) {
    const tursoCfg = loadLocalTursoConfig(WEB_ROOT);
    if (tursoCfg.url && tursoCfg.token) {
      turso = new TursoHttpClient(tursoCfg.url, tursoCfg.token);
      try {
        const synced = await pullTursoToSqlite(db, turso);
        const totalRows = Object.values(synced).reduce((a, b) => a + b, 0);
        console.log(`[InuYasha Web JS] Pulled ${totalRows} rows from Turso into ${opts.db}`);
      } catch (err) {
        console.warn("[InuYasha Web JS] Startup Turso pull failed, using local SQLite:", err?.message || err);
      }
    }
  }

  function makeRequestDb(baseConn) {
    if (!turso) {
      return {
        conn: baseConn,
        dbManager: db,
        flushWrites: async () => {},
        cleanup: () => baseConn.close(),
      };
    }
    const recConn = new TursoWriteRecorderConn(baseConn);
    const nonClosingConn = {
      execute: (sql, params) => recConn.execute(sql, params),
      executemany: (sql, seq) => recConn.executemany(sql, seq),
      exec: (sql) => recConn.exec(sql),
      cursor: () => recConn.cursor(),
      commit: () => recConn.commit(),
      rollback: () => recConn.rollback(),
      close: () => {},
    };
    return {
      conn: nonClosingConn,
      dbManager: { getConnection: () => nonClosingConn },
      flushWrites: async () => {
        const writes = recConn.drainWrites();
        if (writes.length > 0) {
          await turso.executeBatch(writes);
        }
      },
      cleanup: () => baseConn.close(),
    };
  }

  if (opts.initOnly) {
    console.log(`[InuYasha Web JS] Database initialized at ${opts.db}`);
    return;
  }

  const tailscaleIps = detectTailscaleIps();
  let bindHost = opts.host;
  if (opts.tailscale || opts.host.trim().toLowerCase() === "tailscale") {
    if (tailscaleIps.length === 0) {
      console.error("[InuYasha Web JS] Error: Tailscale IPv4 (100.x.y.z) not detected.");
      process.exit(1);
    }
    bindHost = tailscaleIps[0];
  }

  const fallbackOrigin =
    bindHost === "0.0.0.0" || bindHost === "::" || bindHost === ""
      ? tailscaleIps.length > 0
        ? `http://${tailscaleIps[0]}:${opts.port}`
        : `http://127.0.0.1:${opts.port}`
      : `http://${bindHost}:${opts.port}`;

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(200, corsHeaders());
        res.end();
        return;
      }

      const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
      const urlPath = parsedUrl.pathname;
      const pathLower = urlPath.toLowerCase();

      if (req.method === "POST") {
        const bodyStr = await readBody(req);

        if (
          pathLower === "/api/rpc" ||
          pathLower === "/client.aspx" ||
          pathLower.endsWith("/client.aspx")
        ) {
          const reqDb = makeRequestDb(db.getConnection());
          try {
            const { statusCode, data } = handleRpcRequest(reqDb.conn, bodyStr);
            await reqDb.flushWrites();
            return sendJson(res, data, statusCode);
          } finally {
            reqDb.cleanup();
          }
        }

        if (pathLower.startsWith("/api/sdk/") || pathLower.startsWith("/sdk/")) {
          const parts = pathLower.split("/").filter(Boolean);
          const action = parts[parts.length - 1] || "";
          const reqDb = makeRequestDb(db.getConnection());
          try {
            const { statusCode, data } = await handleSdkRequest(
              reqDb.dbManager,
              action,
              queryToDict(parsedUrl.searchParams),
              bodyStr
            );
            await reqDb.flushWrites();
            return sendJson(res, data, statusCode);
          } finally {
            reqDb.cleanup();
          }
        }

        if (
          pathLower === "/api/serverlist" ||
          pathLower === "/api/serverlist_client.ashx" ||
          pathLower.endsWith("serverlist_client.ashx") ||
          pathLower.startsWith("/quicksdkserverlist")
        ) {
          const origin = resolveRequestOrigin(req, fallbackOrigin);
          const { statusCode, data } = handleServerlistRequest(
            db,
            bodyStr,
            origin,
            queryToDict(parsedUrl.searchParams)
          );
          return sendJson(res, data, statusCode);
        }
      }

      if (req.method === "GET") {
        if (pathLower === "/api/health") {
          return sendJson(res, {
            ok: true,
            db: turso ? "sqlite+turso-sync" : "sqlite",
            version: APP_VERSION,
          });
        }

        if (pathLower === "/api/live-sync") {
          const payload = admin_engine.getLiveSyncPayload(db.getConnection(), "poll");
          return sendJson(res, { ok: true, ...payload });
        }

        if (
          pathLower === "/api/serverlist" ||
          pathLower === "/api/serverlist_client.ashx" ||
          pathLower.endsWith("serverlist_client.ashx") ||
          pathLower.startsWith("/quicksdkserverlist")
        ) {
          const origin = resolveRequestOrigin(req, fallbackOrigin);
          const { statusCode, data } = handleServerlistRequest(
            db,
            "",
            origin,
            queryToDict(parsedUrl.searchParams)
          );
          return sendJson(res, data, statusCode);
        }

        if (pathLower.startsWith("/api/sdk/") || pathLower.startsWith("/sdk/")) {
          const parts = pathLower.split("/").filter(Boolean);
          const action = parts[parts.length - 1] || "";
          const reqDb = makeRequestDb(db.getConnection());
          try {
            const { statusCode, data } = await handleSdkRequest(
              reqDb.dbManager,
              action,
              queryToDict(parsedUrl.searchParams),
              ""
            );
            await reqDb.flushWrites();
            return sendJson(res, data, statusCode);
          } finally {
            reqDb.cleanup();
          }
        }

        return handleStatic(req, res, urlPath);
      }

      res.writeHead(404, corsHeaders());
      res.end("Not Found");
    } catch (err) {
      console.error("[server.js] Error handling request:", err);
      sendJson(res, { Status: -1, Msg: String(err?.message || err), Message: String(err?.message || err) }, 500);
    }
  });

  server.listen(opts.port, bindHost, () => {
    console.log(`[InuYasha Web JS] Server listening on ${bindHost}:${opts.port} (DB: ${opts.db})`);
    if (bindHost === "0.0.0.0" || bindHost === "::" || bindHost === "") {
      console.log(`  - Local:     http://127.0.0.1:${opts.port}/`);
      if (tailscaleIps.length > 0) {
        for (const ip of tailscaleIps) {
          console.log(`  - Tailscale: http://${ip}:${opts.port}/`);
        }
      } else {
        console.log("  - Tailscale: (not detected)");
      }
      const lanIp = detectLanIp();
      if (lanIp) {
        console.log(`  - LAN:       http://${lanIp}:${opts.port}/`);
      }
    } else {
      console.log(`  - URL:       http://${bindHost}:${opts.port}/`);
    }
  });
}

main().catch((err) => {
  console.error("[server.js] Fatal startup error:", err);
  process.exit(1);
});
