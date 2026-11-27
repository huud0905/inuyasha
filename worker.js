/**
 * Cloudflare Workers + Durable Objects SQLite entry point for InuYasha Web.
 * Compatible with `npx wrangler dev` and `npx wrangler deploy`.
 */

import initSqlJs from "./js_backend/sql-wasm-browser.js";
import sqlWasmModule from "./js_backend/sql-wasm-browser.wasm";
import {
  CloudflareSqlStorageConn,
  SqlJsConnection,
  TursoHttpClient,
  TursoWriteRecorderConn,
} from "./js_backend/db_adapter.js";
import { setRuntimeEnv } from "./js_backend/runtime_env.js";
import { getBaseSchemaBytes } from "./js_backend/base_schema_bytes.js";
import {
  initDbSchema,
  handleSdkRequest,
  handleSdkTursoRequest,
  handleServerlistRequest,
  handleServerlistTursoRequest,
} from "./js_backend/server_init_helpers.js";
import { handleRpcRequest } from "./js_backend/server_core.js";

let _sqlJsPromise = null;
function getSqlJs() {
  if (!_sqlJsPromise) {
    _sqlJsPromise = initSqlJs({
      instantiateWasm(imports, cb) {
        WebAssembly.instantiate(sqlWasmModule, imports).then((inst) => cb(inst));
        return {};
      },
    });
  }
  return _sqlJsPromise;
}

const PRIVATE_PLAYER_TABLES = [
  "player_goods",
  "player_guides",
  "player_battle_nodes",
  "player_chapters",
  "player_feature_state",
];

const COMBAT_SHARED_TABLES = [
  "player_heroes",
  "player_slots",
  "player_equips",
  "player_treasures",
];

const PLAYER_SCOPED_TABLES = [
  ...COMBAT_SHARED_TABLES,
  ...PRIVATE_PLAYER_TABLES,
];

const _warmPlayerCache = new Map();
const WARM_PLAYER_TTL_MS = 60000;
const MAX_WARM_CACHE_KEYS = 24;

let _warmCombatantsCache = null;
const WARM_COMBATANTS_TTL_MS = 30000;

function getWarmPlayerBytes(...keys) {
  const now = Date.now();
  for (const key of keys) {
    if (!key) continue;
    const entry = _warmPlayerCache.get(key);
    if (!entry) continue;
    if (now - entry.syncedAt > WARM_PLAYER_TTL_MS) {
      for (const k of entry.keys) _warmPlayerCache.delete(k);
      continue;
    }
    return entry.bytes;
  }
  return null;
}

function setWarmPlayerBytes(keys, bytes) {
  const uniqueKeys = Array.from(new Set((keys || []).map((k) => String(k || "").trim()).filter(Boolean)));
  if (uniqueKeys.length === 0 || !bytes) return;
  while (_warmPlayerCache.size + uniqueKeys.length > MAX_WARM_CACHE_KEYS) {
    const oldestKey = _warmPlayerCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldEntry = _warmPlayerCache.get(oldestKey);
    if (oldEntry?.keys) {
      for (const k of oldEntry.keys) _warmPlayerCache.delete(k);
    } else {
      _warmPlayerCache.delete(oldestKey);
    }
  }
  const entry = { bytes, syncedAt: Date.now(), keys: new Set(uniqueKeys) };
  for (const k of uniqueKeys) {
    _warmPlayerCache.set(k, entry);
  }
}

function invalidateWarmCache(keys) {
  for (const key of keys || []) {
    if (!key) continue;
    const entry = _warmPlayerCache.get(key);
    if (entry?.keys) {
      for (const k of entry.keys) _warmPlayerCache.delete(k);
    }
    _warmPlayerCache.delete(key);
  }
}

function parseRpcRoutingMeta(rpcMeta) {
  const rpcSid = String(rpcMeta?.Session || rpcMeta?.SessionId || "").trim();
  const rpcPlayerId = String(rpcMeta?.PlayerId || "").trim();
  const rpcProto =
    rpcMeta?.ModuleName && rpcMeta?.MethodName
      ? `${rpcMeta.ModuleName}.${rpcMeta.MethodName}`
      : String(rpcMeta?.Protocol || "").trim();
  const protoLower = rpcProto.toLowerCase();
  const isPlayerLogin = [
    "player.login",
    "player.login_fortest",
    "player.login_for_test",
    "login.login",
  ].includes(protoLower);
  const needsAllCombatants = /^(arena|pvp|rob|treasure)\./i.test(protoLower);

  const loginCands = [];
  if (isPlayerLogin) {
    const data = rpcMeta?.Data;
    const addCand = (val) => {
      const clean = String(val || "").trim();
      if (clean && !loginCands.includes(clean)) loginCands.push(clean);
    };
    if (Array.isArray(data)) {
      const loginInfo = data.length > 4 ? String(data[4] ?? "") : "";
      const userIdIn = data.length > 5 ? String(data[5] ?? "") : "";
      let token = userIdIn;
      if (loginInfo) {
        try {
          const lj = JSON.parse(loginInfo);
          token = lj && typeof lj === "object" && lj.sessionId ? String(lj.sessionId) : loginInfo;
        } catch {
          token = loginInfo;
        }
      }
      if (data.length === 1 && !loginInfo && !userIdIn) {
        token = String(data[0] ?? "");
      }
      addCand(token);
      addCand(userIdIn);
      addCand(loginInfo);
    } else if (data && typeof data === "object") {
      addCand(data.Token);
      addCand(data.UserID);
      addCand(data.Session);
      addCand(data.account);
    }
  }

  return {
    rpcSid,
    rpcPlayerId,
    rpcProto,
    protoLower,
    isPlayerLogin,
    needsAllCombatants,
    loginCands,
  };
}

function insertTableRows(conn, table, tableData) {
  if (!tableData?.cols?.length || !tableData?.rows?.length) return;
  const colList = tableData.cols.map((c) => `"${c}"`).join(", ");
  const placeholders = tableData.cols.map(() => "?").join(", ");
  const insertSql = `INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`;
  conn.executemany(
    insertSql,
    tableData.rows.map((r) => tableData.cols.map((c) => r[c]))
  );
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
    "Access-Control-Expose-Headers": "X-Inu-Cache",
  };
}

function jsonResponse(data, statusCode = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status: statusCode,
    headers: {
      ...corsHeaders(),
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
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

function resolveOrigin(request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") || url.host;
  const proto =
    (request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "") || "https")
      .split(",")[0]
      .trim();
  return `${proto}://${host}`;
}

const TURSO_TABLES = [
  "accounts",
  "sessions",
  "players",
  "player_heroes",
  "player_slots",
  "player_equips",
  "player_treasures",
  "player_goods",
  "player_guides",
  "player_battle_nodes",
  "player_chapters",
  "player_feature_state",
  "player_lv_relation",
];

export class InuYashaGameDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.conn = new CloudflareSqlStorageConn(ctx.storage.sql);
    this._initialized = false;
    this._tursoHydrated = false;
    this._tursoError = null;
  }

  _getTursoClient() {
    const url = this.env?.TURSO_DATABASE_URL;
    const token = this.env?.TURSO_AUTH_TOKEN;
    if (!url || !token) return null;
    const client = new TursoHttpClient(url, token);
    return client.isConfigured() ? client : null;
  }

  async _ensureInit() {
    if (this._initialized) return;
    createSchemaTables(this.conn);

    const turso = this._getTursoClient();
    if (turso && !this._tursoHydrated) {
      try {
        const resList = await turso.executeBatch(
          TURSO_TABLES.map((t) => ({ sql: `SELECT * FROM "${t}"`, params: [] }))
        );
        let hasAccounts = false;
        for (let i = 0; i < TURSO_TABLES.length; i++) {
          const table = TURSO_TABLES[i];
          const { cols, rows } = resList[i] || { cols: [], rows: [] };
          if (table === "accounts" && rows.length > 0) hasAccounts = true;
          if (!cols || cols.length === 0) continue;
          this.conn.execute(`DELETE FROM "${table}"`);
          if (rows.length > 0) {
            const colList = cols.map((c) => `"${c}"`).join(", ");
            const placeholders = cols.map(() => "?").join(", ");
            const insertSql = `INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`;
            this.conn.executemany(
              insertSql,
              rows.map((r) => cols.map((c) => r[c]))
            );
          }
        }
        this._tursoHydrated = true;
        this._tursoError = null;
        if (!hasAccounts) {
          const rec = new TursoWriteRecorderConn(this.conn);
          initDbSchema(rec);
          const writes = rec.drainWrites();
          if (writes.length > 0) {
            await turso.executeBatch(writes);
          }
        }
        this._initialized = true;
        return;
      } catch (err) {
        this._tursoError = String(err?.message || err);
        console.error("[worker.js] Turso hydration failed, falling back to DO SQLite:", err);
      }
    }

    initDbSchema(this.conn);
    this._initialized = true;
  }

  async fetch(request) {
    try {
      setRuntimeEnv(this.env);
      await this._ensureInit();

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 200, headers: corsHeaders() });
      }

      const url = new URL(request.url);
      const pathLower = url.pathname.toLowerCase();
      const bodyStr = request.method === "POST" ? await request.text() : "";

      const turso = this._getTursoClient();
      const activeConn = turso && this._tursoHydrated ? new TursoWriteRecorderConn(this.conn) : this.conn;
      const nonClosingDb = {
        getConnection: () => ({
          execute: (sql, params) => activeConn.execute(sql, params),
          executemany: (sql, seq) => activeConn.executemany(sql, seq),
          exec: (sql) => activeConn.exec(sql),
          cursor: () => activeConn.cursor(),
          commit: () => activeConn.commit(),
          rollback: () => activeConn.rollback(),
          close: () => {},
        }),
      };

      const flushWrites = async () => {
        if (turso && activeConn instanceof TursoWriteRecorderConn) {
          const writes = activeConn.drainWrites();
          if (writes.length > 0) {
            await turso.executeBatch(writes);
          }
        }
      };

      if (
        request.method === "POST" &&
        (pathLower === "/api/rpc" ||
          pathLower === "/client.aspx" ||
          pathLower.endsWith("/client.aspx"))
      ) {
        const { statusCode, data } = handleRpcRequest(nonClosingDb.getConnection(), bodyStr);
        await flushWrites();
        return jsonResponse(data, statusCode);
      }

      if (pathLower.startsWith("/api/sdk/") || pathLower.startsWith("/sdk/")) {
        const parts = pathLower.split("/").filter(Boolean);
        const action = parts[parts.length - 1] || "";
        const { statusCode, data } = await handleSdkRequest(
          nonClosingDb,
          action,
          queryToDict(url.searchParams),
          bodyStr
        );
        await flushWrites();
        return jsonResponse(data, statusCode);
      }

      if (pathLower === "/api/health") {
        return jsonResponse({
          ok: true,
          db: this._tursoHydrated ? "turso" : "sqlite",
          has_url: Boolean(this.env?.TURSO_DATABASE_URL),
          has_token: Boolean(this.env?.TURSO_AUTH_TOKEN),
          token_len: String(this.env?.TURSO_AUTH_TOKEN || "").trim().length,
          turso_error: this._tursoError || undefined,
          version: "r28",
        });
      }

      if (
        pathLower === "/api/serverlist" ||
        pathLower === "/api/serverlist_client.ashx" ||
        pathLower.endsWith("serverlist_client.ashx") ||
        pathLower.startsWith("/quicksdkserverlist")
      ) {
        const { statusCode, data } = handleServerlistRequest(
          nonClosingDb,
          bodyStr,
          resolveOrigin(request),
          queryToDict(url.searchParams)
        );
        await flushWrites();
        return jsonResponse(data, statusCode);
      }

      return new Response("Not Found", { status: 404, headers: corsHeaders() });
    } catch (err) {
      console.error("[worker.js DO] Error:", err);
      return jsonResponse(
        { Status: -1, Msg: String(err?.message || err), Message: String(err?.message || err) },
        500
      );
    }
  }
}

async function handleApiWithTursoStateless(request, env, ctx, pathLower, url) {
  let memDb = null;
  try {
    const turso = new TursoHttpClient(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
    if (pathLower === "/api/health") {
      return jsonResponse({
        ok: true,
        db: "turso-stateless",
        has_url: Boolean(env.TURSO_DATABASE_URL),
        has_token: Boolean(env.TURSO_AUTH_TOKEN),
        version: "r34",
      });
    }

    const bodyStr = request.method === "POST" ? await request.text() : "";
    const isRpc =
      request.method === "POST" &&
      (pathLower === "/api/rpc" ||
        pathLower === "/client.aspx" ||
        pathLower.endsWith("/client.aspx"));
    const isSdk = pathLower.startsWith("/api/sdk/") || pathLower.startsWith("/sdk/");
    const isServerlist =
      pathLower === "/api/serverlist" ||
      pathLower === "/api/serverlist_client.ashx" ||
      pathLower.endsWith("serverlist_client.ashx") ||
      pathLower.startsWith("/quicksdkserverlist");

    if (!isRpc && !isSdk && !isServerlist) {
      return new Response("Not Found", { status: 404, headers: corsHeaders() });
    }

    // Fast path: SDK & Serverlist run direct Turso HTTP queries with zero WASM/sql.js (~0.2ms CPU).
    if (isSdk) {
      const parts = pathLower.split("/").filter(Boolean);
      const action = parts[parts.length - 1] || "";
      const result = await handleSdkTursoRequest(
        turso,
        action,
        queryToDict(url.searchParams),
        bodyStr
      );
      return jsonResponse(result.data, result.statusCode);
    }

    if (isServerlist) {
      const result = await handleServerlistTursoRequest(
        turso,
        bodyStr,
        resolveOrigin(request),
        queryToDict(url.searchParams)
      );
      return jsonResponse(result.data, result.statusCode);
    }

    let rpcMeta = null;
    try {
      rpcMeta = JSON.parse(bodyStr);
    } catch {
      rpcMeta = null;
    }
    const {
      rpcSid,
      rpcPlayerId,
      isPlayerLogin,
      needsAllCombatants,
      loginCands,
    } = parseRpcRoutingMeta(rpcMeta);

    const SQL = await getSqlJs();
    const warmBytes =
      !isPlayerLogin && !needsAllCombatants ? getWarmPlayerBytes(rpcPlayerId, rpcSid) : null;

    let baseConn;
    let cacheStatus = "MISS";
    if (warmBytes) {
      cacheStatus = "HIT";
      memDb = new SQL.Database(warmBytes);
      baseConn = new SqlJsConnection(memDb);
    } else {
      const now = Date.now();
      const hasFreshCombatants =
        needsAllCombatants &&
        _warmCombatantsCache &&
        now - _warmCombatantsCache.syncedAt <= WARM_COMBATANTS_TTL_MS;

      const queries = [];
      const playerWhereSql = rpcPlayerId
        ? "player_id = ?"
        : "player_id IN (SELECT player_id FROM sessions WHERE session_id = ?)";
      const playerWhereParams = rpcPlayerId ? [rpcPlayerId] : [rpcSid];

      if (isPlayerLogin && loginCands.length > 0) {
        const ph = loginCands.map(() => "?").join(", ");
        const accWhere = `handoff_token IN (${ph}) OR account_id IN (${ph}) OR account_key IN (${ph})`;
        const accParams = [...loginCands, ...loginCands, ...loginCands];
        queries.push(
          { table: "accounts", sql: `SELECT * FROM "accounts" WHERE ${accWhere}`, params: accParams },
          { table: "players", sql: 'SELECT * FROM "players"', params: [] }
        );
        for (const table of PLAYER_SCOPED_TABLES) {
          queries.push({
            table,
            sql: `SELECT * FROM "${table}" WHERE player_id IN (SELECT player_id FROM players WHERE account_id IN (SELECT account_id FROM accounts WHERE ${accWhere}))`,
            params: accParams,
          });
        }
      } else if (rpcPlayerId || rpcSid) {
        if (rpcSid) {
          queries.push({
            table: "sessions",
            sql: 'SELECT * FROM "sessions" WHERE session_id = ?',
            params: [rpcSid],
          });
        }
        if (!hasFreshCombatants) {
          queries.push({ table: "players", sql: 'SELECT * FROM "players"', params: [] });
        }
        for (const table of PRIVATE_PLAYER_TABLES) {
          queries.push({
            table,
            sql: `SELECT * FROM "${table}" WHERE ${playerWhereSql}`,
            params: playerWhereParams,
          });
        }
        for (const table of COMBAT_SHARED_TABLES) {
          queries.push(
            needsAllCombatants && !hasFreshCombatants
              ? { table, sql: `SELECT * FROM "${table}"`, params: [] }
              : {
                  table,
                  sql: `SELECT * FROM "${table}" WHERE ${playerWhereSql}`,
                  params: playerWhereParams,
                }
          );
        }
      } else {
        queries.push(
          { table: "accounts", sql: 'SELECT * FROM "accounts"', params: [] },
          { table: "sessions", sql: 'SELECT * FROM "sessions"', params: [] },
          { table: "players", sql: 'SELECT * FROM "players"', params: [] }
        );
        for (const table of PLAYER_SCOPED_TABLES) {
          queries.push({ table, sql: `SELECT * FROM "${table}"`, params: [] });
        }
      }

      const resList = await turso.executeBatch(queries.map((q) => ({ sql: q.sql, params: q.params })));

      memDb = new SQL.Database(getBaseSchemaBytes());
      baseConn = new SqlJsConnection(memDb);

      if (hasFreshCombatants) {
        cacheStatus = "HIT-COMBAT";
        insertTableRows(baseConn, "players", _warmCombatantsCache.playersData);
        for (const table of COMBAT_SHARED_TABLES) {
          insertTableRows(baseConn, table, _warmCombatantsCache.shared[table]);
        }
      }

      let hasAccounts = false;
      let freshPlayersData = null;
      const freshShared = {};
      for (let i = 0; i < queries.length; i++) {
        const table = queries[i].table;
        const tableData = resList[i] || { cols: [], rows: [] };
        if (table === "accounts" && tableData.rows.length > 0) {
          hasAccounts = true;
        }
        if (needsAllCombatants && !hasFreshCombatants) {
          if (table === "players") freshPlayersData = tableData;
          if (COMBAT_SHARED_TABLES.includes(table)) freshShared[table] = tableData;
        }
        insertTableRows(baseConn, table, tableData);
      }

      if (needsAllCombatants && !hasFreshCombatants && freshPlayersData) {
        _warmCombatantsCache = {
          playersData: freshPlayersData,
          shared: freshShared,
          syncedAt: Date.now(),
        };
      }

      if (!rpcSid && !rpcPlayerId && !(isPlayerLogin && loginCands.length > 0) && !hasAccounts) {
        const initRec = new TursoWriteRecorderConn(baseConn);
        initDbSchema(initRec);
        const initWrites = initRec.drainWrites();
        if (initWrites.length > 0) {
          await turso.executeBatch(initWrites);
        }
      }
    }

    const recConn = new TursoWriteRecorderConn(baseConn);
    const nonClosingDb = {
      getConnection: () => ({
        execute: (sql, params) => recConn.execute(sql, params),
        executemany: (sql, seq) => recConn.executemany(sql, seq),
        exec: (sql) => recConn.exec(sql),
        cursor: () => recConn.cursor(),
        commit: () => recConn.commit(),
        rollback: () => recConn.rollback(),
        close: () => {},
      }),
    };

    const result = handleRpcRequest(nonClosingDb.getConnection(), bodyStr);

    const writes = recConn.drainWrites();
    if (
      writes.length > 0 &&
      writes.some((w) => /\b(players|player_heroes|player_slots|player_equips|player_treasures)\b/i.test(w.sql))
    ) {
      _warmCombatantsCache = null;
    }

    const resSid = String(
      result?.data?.Value?.Session ||
        result?.data?.ReturnValue?.Session ||
        result?.data?.Data?.Session ||
        result?.data?.Session ||
        ""
    ).trim();
    const resPlayerId = String(
      result?.data?.Value?.PlayerId ||
        result?.data?.ReturnValue?.PlayerId ||
        result?.data?.Data?.PlayerId ||
        ""
    ).trim();
    const cacheKeys = [rpcSid, rpcPlayerId, resSid, resPlayerId].filter(Boolean);

    if (cacheKeys.length > 0 && !needsAllCombatants) {
      setWarmPlayerBytes(cacheKeys, memDb.export());
    } else if (cacheKeys.length > 0 && needsAllCombatants && writes.length > 0) {
      invalidateWarmCache(cacheKeys);
    }

    if (writes.length > 0) {
      if (!isPlayerLogin && ctx && typeof ctx.waitUntil === "function") {
        ctx.waitUntil(
          turso.executeBatch(writes).catch((err) => {
            console.error("[worker.js] Async Turso write failed:", err);
            invalidateWarmCache(cacheKeys);
          })
        );
      } else {
        await turso.executeBatch(writes);
      }
    }

    return jsonResponse(result.data, result.statusCode, { "X-Inu-Cache": cacheStatus });
  } catch (err) {
    _sqlJsPromise = null;
    _warmPlayerCache.clear();
    _warmCombatantsCache = null;
    console.error("[worker.js Turso stateless] Error:", err);
    return jsonResponse(
      { Status: -1, Msg: String(err?.stack || err?.message || err), Message: String(err?.message || err) },
      500
    );
  } finally {
    try {
      if (memDb) memDb.close();
    } catch {
      // ignore
    }
  }
}

export default {
  async fetch(request, env, ctx) {
    setRuntimeEnv(env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 200, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const pathLower = url.pathname.toLowerCase();
    const isApi =
      pathLower === "/api/health" ||
      pathLower === "/api/rpc" ||
      pathLower === "/client.aspx" ||
      pathLower.endsWith("/client.aspx") ||
      pathLower.startsWith("/api/sdk/") ||
      pathLower.startsWith("/sdk/") ||
      pathLower === "/api/serverlist" ||
      pathLower === "/api/serverlist_client.ashx" ||
      pathLower.endsWith("serverlist_client.ashx") ||
      pathLower.startsWith("/quicksdkserverlist");

    if (isApi) {
      if (env?.TURSO_DATABASE_URL && env?.TURSO_AUTH_TOKEN) {
        return handleApiWithTursoStateless(request, env, ctx, pathLower, url);
      }
      if (env && env.GAME_DO) {
        const id = env.GAME_DO.idFromName("inuyasha-primary");
        const stub = env.GAME_DO.get(id);
        return stub.fetch(request);
      }
      return jsonResponse(
        { Status: -1, Msg: "Missing database configuration", Message: "Missing database configuration" },
        500
      );
    }

    if (env && env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (pathLower === "/" || pathLower === "/index.html") {
        const contentType = assetRes.headers.get("content-type") || "";
        if (assetRes.ok && contentType.includes("text/html")) {
          let html = await assetRes.text();
          const injectScript = "<script>window.__INU_BACKEND__ = true;</script>";
          const headIdx = html.toLowerCase().indexOf("<head>");
          if (headIdx >= 0) {
            html = html.slice(0, headIdx + 6) + injectScript + html.slice(headIdx + 6);
          } else {
            html = injectScript + html;
          }
          const headers = new Headers(assetRes.headers);
          headers.set("Cache-Control", "no-store");
          headers.delete("content-length");
          return new Response(html, { status: assetRes.status, headers });
        }
      }
      const headers = new Headers(assetRes.headers);
      for (const [k, v] of Object.entries(corsHeaders())) {
        headers.set(k, v);
      }
      if (
        pathLower.startsWith("/public/res/") ||
        pathLower.startsWith("/public/libs/") ||
        pathLower.startsWith("/public/src/")
      ) {
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
      } else if (pathLower === "/sw.js") {
        headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
      }
      return new Response(assetRes.body, { status: assetRes.status, headers });
    }

    return new Response("Not Found", { status: 404, headers: corsHeaders() });
  },
};
