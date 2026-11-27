/**
 * Cloudflare Workers + Durable Objects SQLite entry point for InuYasha Web.
 * Compatible with `npx wrangler dev` and `npx wrangler deploy`.
 */

import {
  CloudflareSqlStorageConn,
  TursoHttpClient,
  TursoWriteRecorderConn,
} from "./js_backend/db_adapter.js";
import { setRuntimeEnv } from "./js_backend/runtime_env.js";
import {
  createSchemaTables,
  initDbSchema,
  handleSdkRequest,
  handleServerlistRequest,
} from "./js_backend/server_init_helpers.js";
import { handleRpcRequest } from "./js_backend/server_core.js";

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
  };
}

function jsonResponse(data, statusCode = 200) {
  return new Response(JSON.stringify(data), {
    status: statusCode,
    headers: {
      ...corsHeaders(),
      "Content-Type": "application/json; charset=utf-8",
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
        const { statusCode, data } = handleSdkRequest(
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
      if (env && env.GAME_DO) {
        const id = env.GAME_DO.idFromName("inuyasha-primary");
        const stub = env.GAME_DO.get(id);
        return stub.fetch(request);
      }
      return jsonResponse(
        { Status: -1, Msg: "Missing GAME_DO Durable Object binding", Message: "Missing GAME_DO binding" },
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
