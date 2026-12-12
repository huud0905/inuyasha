/**
 * Cloudflare Workers + Durable Objects SQLite entry point for InuYasha Web.
 * Compatible with `npx wrangler dev` and `npx wrangler deploy`.
 */

import initSqlJs from "./js_backend/sql-wasm-browser.js";
import sqlWasmModule from "./js_backend/sql-wasm-browser.wasm";
import {
  SqlJsConnection,
  TursoHttpClient,
  TursoWriteRecorderConn,
} from "./js_backend/db_adapter.js";
import { setRuntimeEnv } from "./js_backend/runtime_env.js";
import { getBaseSchemaBytes } from "./js_backend/base_schema_bytes.js";
import {
  initDbSchema,
  ensureFullPlayerLvRelation,
  handleSdkRequest,
  handleSdkTursoRequest,
  handleServerlistRequest,
  handleServerlistTursoRequest,
  upsertPlayerGoods,
  checkLevelUp,
  makeHeroRowAndDict,
} from "./js_backend/server_init_helpers.js";
import { handleRpcRequest } from "./js_backend/server_core.js";
import * as mp from "./js_backend/multiplayer_store.js";
import * as admin_engine from "./js_backend/admin_engine.js";
import * as mailOtp from "./js_backend/mail_otp_engine.js";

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
  const needsAllCombatants = /^(arena|pvp|pvpinter|gddh|rob|treasure|friend|guild|guildfb|globalguild|teambattle|teamhuntinfo|fairpvp|uncharted|goddomain)\./i.test(protoLower);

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
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, X-Admin-Key",
    "Access-Control-Expose-Headers": "X-Inu-Cache",
  };
}

function isAllowedAdminOrigin(originHeader, request) {
  if (!originHeader) return true;
  try {
    const reqOrigin = resolveOrigin(request);
    if (originHeader === reqOrigin) return true;
    const parsed = new URL(originHeader);
    const host = parsed.hostname.toLowerCase();
    return (
      host === "inuyasha-web.huud09052009.workers.dev" ||
      host === "inuyasha.onrender.com" ||
      host === "huud0905.github.io" ||
      host === "localhost" ||
      host === "127.0.0.1"
    );
  } catch {
    return false;
  }
}

function adminCorsHeaders(request) {
  const originHeader = request?.headers?.get("Origin") || "";
  const allowedOrigin = originHeader && isAllowedAdminOrigin(originHeader, request)
    ? originHeader
    : (request ? resolveOrigin(request) : "https://inuyasha-web.huud09052009.workers.dev");
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Admin-Key, X-Requested-With",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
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

function adminJsonResponse(request, data, statusCode = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status: statusCode,
    headers: {
      ...adminCorsHeaders(request),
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

const APP_VERSION = "r514";

const TURSO_CORE_TABLES = [
  "accounts",
  "sessions",
  "players",
  "player_lv_relation",
];

const TURSO_PLAYER_TABLES = [
  "player_heroes",
  "player_slots",
  "player_equips",
  "player_treasures",
  "player_goods",
  "player_guides",
  "player_battle_nodes",
  "player_chapters",
  "player_feature_state",
];

const TURSO_TABLES = [...TURSO_CORE_TABLES, ...TURSO_PLAYER_TABLES];

const CHAT_HISTORY_LIMITS = Object.freeze({
  world: 60,
  guildPerId: 30,
  guildMaxBuckets: 30,
  privatePerId: 30,
  privateMaxBuckets: 60,
});

function pruneChatHistory(hist) {
  const out = {
    world: Array.isArray(hist?.world) ? hist.world.slice(-CHAT_HISTORY_LIMITS.world) : [],
    guild: {},
    private: {},
  };
  if (hist?.guild && typeof hist.guild === "object") {
    const guildEntries = Object.entries(hist.guild)
      .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
      .map(([k, arr]) => [k, arr.slice(-CHAT_HISTORY_LIMITS.guildPerId)])
      .sort((a, b) => Number(b[1][b[1].length - 1]?.Time || 0) - Number(a[1][a[1].length - 1]?.Time || 0))
      .slice(0, CHAT_HISTORY_LIMITS.guildMaxBuckets);
    for (const [k, arr] of guildEntries) out.guild[k] = arr;
  }
  if (hist?.private && typeof hist.private === "object") {
    const privEntries = Object.entries(hist.private)
      .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
      .map(([k, arr]) => [k, arr.slice(-CHAT_HISTORY_LIMITS.privatePerId)])
      .sort((a, b) => Number(b[1][b[1].length - 1]?.Time || 0) - Number(a[1][a[1].length - 1]?.Time || 0))
      .slice(0, CHAT_HISTORY_LIMITS.privateMaxBuckets);
    for (const [k, arr] of privEntries) out.private[k] = arr;
  }
  return out;
}

const ADMIN_RATE_LIMIT = Object.freeze({
  windowMs: 60 * 1000,
  maxReqPerWindow: 120,
  failWindowMs: 5 * 60 * 1000,
  maxFailedAttempts: 8,
  lockoutMs: 5 * 60 * 1000,
});

const TURSO_HYDRATE_PAGE_SIZE = 2000;

export class InuYashaGameDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this._memDb = null;
    this._baseConn = null;
    this._tursoHydrated = false;
    this._tursoError = null;
    this._chatClients = new Map();
    this._chatHistory = { world: [], guild: {}, private: {} };
    this._adminRateMap = new Map();
    this._spSeq = 0;
    this._txChain = Promise.resolve();
  }

  _getClientIp(request) {
    const cfIp = String(request?.headers?.get("CF-Connecting-IP") || "").trim();
    if (cfIp) return cfIp;
    const xff = String(request?.headers?.get("X-Forwarded-For") || "").split(",")[0].trim();
    return xff || "unknown";
  }

  _getAdminRateEntry(ip, nowMs) {
    if (this._adminRateMap.size > 250) {
      for (const [k, v] of this._adminRateMap.entries()) {
        if (nowMs - v.windowStart > ADMIN_RATE_LIMIT.failWindowMs && nowMs > v.lockedUntil) {
          this._adminRateMap.delete(k);
        }
      }
    }
    let entry = this._adminRateMap.get(ip);
    if (!entry) {
      entry = {
        windowStart: nowMs,
        reqCount: 0,
        failWindowStart: nowMs,
        failCount: 0,
        lockedUntil: 0,
      };
      this._adminRateMap.set(ip, entry);
    }
    if (nowMs - entry.windowStart >= ADMIN_RATE_LIMIT.windowMs) {
      entry.windowStart = nowMs;
      entry.reqCount = 0;
    }
    if (nowMs - entry.failWindowStart >= ADMIN_RATE_LIMIT.failWindowMs) {
      entry.failWindowStart = nowMs;
      entry.failCount = 0;
    }
    return entry;
  }

  _checkAdminRateLimit(request) {
    const nowMs = Date.now();
    const ip = this._getClientIp(request);
    const entry = this._getAdminRateEntry(ip, nowMs);
    if (entry.lockedUntil > nowMs) {
      const retryAfter = Math.max(1, Math.ceil((entry.lockedUntil - nowMs) / 1000));
      return { blocked: true, retryAfter, reason: `Quá nhiều lần nhập sai mã Admin. Vui lòng thử lại sau ${retryAfter}s.` };
    }
    entry.reqCount += 1;
    if (entry.reqCount > ADMIN_RATE_LIMIT.maxReqPerWindow) {
      const retryAfter = Math.max(1, Math.ceil((entry.windowStart + ADMIN_RATE_LIMIT.windowMs - nowMs) / 1000));
      return { blocked: true, retryAfter, reason: `Quá nhiều yêu cầu Admin từ IP này. Thử lại sau ${retryAfter}s.` };
    }
    return { blocked: false, ip };
  }

  _recordAdminAuthResult(request, success) {
    const nowMs = Date.now();
    const ip = this._getClientIp(request);
    const entry = this._getAdminRateEntry(ip, nowMs);
    if (success) {
      entry.failCount = 0;
      entry.lockedUntil = 0;
      return;
    }
    entry.failCount += 1;
    if (entry.failCount >= ADMIN_RATE_LIMIT.maxFailedAttempts) {
      entry.lockedUntil = nowMs + ADMIN_RATE_LIMIT.lockoutMs;
    }
  }

  _enqueueTx(task) {
    const run = this._txChain.then(task, task);
    this._txChain = run.then(() => undefined, () => undefined);
    return run;
  }

  async _runWithTursoTx(fn, options = {}) {
    return this._enqueueTx(async () => {
      await this._ensureMemDb();
      if (options?.readOnly) {
        const roConn = {
          execute: (sql, params) => this._baseConn.execute(sql, params),
          executemany: (sql, seq) => this._baseConn.executemany(sql, seq),
          exec: (sql) => this._baseConn.exec(sql),
          cursor: () => this._baseConn.cursor(),
          commit: () => {},
          rollback: () => {},
          close: () => {},
        };
        return await fn(roConn, { getConnection: () => roConn });
      }
      const turso = this._getTursoClient();
      const useRec = Boolean(turso && this._tursoHydrated);
      const spName = `sp_do_${++this._spSeq}`;
      let savepointOpen = false;

      if (this._baseConn) {
        this._baseConn.exec(`SAVEPOINT ${spName}`);
        savepointOpen = true;
      }

      const activeConn = useRec ? new TursoWriteRecorderConn(this._baseConn) : this._baseConn;
      const nonClosingConn = {
        execute: (sql, params) => activeConn.execute(sql, params),
        executemany: (sql, seq) => activeConn.executemany(sql, seq),
        exec: (sql) => activeConn.exec(sql),
        cursor: () => activeConn.cursor(),
        commit: () => activeConn.commit(),
        rollback: () => activeConn.rollback(),
        close: () => {},
      };
      const nonClosingDb = { getConnection: () => nonClosingConn };

      let partialBatchesCommitted = 0;
      try {
        const result = await fn(nonClosingConn, nonClosingDb);
        if (useRec && activeConn instanceof TursoWriteRecorderConn) {
          const writes = activeConn.drainWrites();
          if (writes.length > 0) {
            for (let i = 0; i < writes.length; i += 30) {
              await turso.executeBatch(writes.slice(i, i + 30));
              partialBatchesCommitted += 1;
            }
          }
        }
        if (savepointOpen && this._baseConn) {
          this._baseConn.exec(`RELEASE SAVEPOINT ${spName}`);
          savepointOpen = false;
        }
        return result;
      } catch (err) {
        if (savepointOpen && this._baseConn) {
          try {
            this._baseConn.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
            this._baseConn.exec(`RELEASE SAVEPOINT ${spName}`);
          } catch (rbErr) {
            console.error("[worker.js DO] SAVEPOINT rollback error:", rbErr);
          }
          savepointOpen = false;
        }
        // If an earlier batch already succeeded on Turso before a later batch failed,
        // invalidate DO RAM cache so next request re-hydrates exact Turso ground truth.
        if (partialBatchesCommitted > 0) {
          this._tursoHydrated = false;
          this._memDb = null;
          this._baseConn = null;
        }
        throw err;
      }
    });
  }

  _getTursoClient() {
    const url = this.env?.TURSO_DATABASE_URL;
    const token = this.env?.TURSO_AUTH_TOKEN;
    if (!url || !token) return null;
    const client = new TursoHttpClient(url, token);
    return client.isConfigured() ? client : null;
  }

  async _hydrateTablePaginated(turso, table, pageSize = TURSO_HYDRATE_PAGE_SIZE) {
    let offset = 0;
    let totalRows = 0;
    while (true) {
      const [tableData] = await turso.executeBatch([
        { sql: `SELECT * FROM "${table}" LIMIT ? OFFSET ?`, params: [pageSize, offset] },
      ]);
      const data = tableData || { cols: [], rows: [] };
      if (data.rows.length > 0) {
        insertTableRows(this._baseConn, table, data);
        totalRows += data.rows.length;
      }
      if (data.rows.length < pageSize) break;
      offset += pageSize;
    }
    return totalRows;
  }

  async _ensureMemDb() {
    if (this._memDb && this._baseConn) return;
    const SQL = await getSqlJs();
    this._memDb = new SQL.Database(getBaseSchemaBytes());
    this._baseConn = new SqlJsConnection(this._memDb);

    const turso = this._getTursoClient();
    if (turso) {
      let lastErr = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (attempt > 0) {
            this._memDb = new SQL.Database(getBaseSchemaBytes());
            this._baseConn = new SqlJsConnection(this._memDb);
          }
          let hasAccounts = false;
          // Chunked hydration for core tables + paginated hydration for large player tables
          const coreRes = await turso.executeBatch(
            TURSO_CORE_TABLES.map((t) => ({ sql: `SELECT * FROM "${t}"`, params: [] }))
          );
          for (let i = 0; i < TURSO_CORE_TABLES.length; i++) {
            const table = TURSO_CORE_TABLES[i];
            const tableData = coreRes[i] || { cols: [], rows: [] };
            if (table === "accounts" && tableData.rows.length > 0) hasAccounts = true;
            insertTableRows(this._baseConn, table, tableData);
          }
          for (const table of TURSO_PLAYER_TABLES) {
            await this._hydrateTablePaginated(turso, table, TURSO_HYDRATE_PAGE_SIZE);
          }
          if (!hasAccounts) {
            const rec = new TursoWriteRecorderConn(this._baseConn);
            initDbSchema(rec);
            const writes = rec.drainWrites();
            if (writes.length > 0) {
              for (let i = 0; i < writes.length; i += 30) {
                await turso.executeBatch(writes.slice(i, i + 30));
              }
            }
          } else {
            try {
              const rec = new TursoWriteRecorderConn(this._baseConn);
              ensureFullPlayerLvRelation(rec);
              admin_engine.cleanupUnnamedAccounts(rec);
              const writes = rec.drainWrites();
              if (writes.length > 0) {
                for (let i = 0; i < writes.length; i += 30) {
                  await turso.executeBatch(writes.slice(i, i + 30));
                }
              }
            } catch (lvErr) {
              console.warn("[worker.js DO] ensureFullPlayerLvRelation sync warning:", lvErr);
            }
          }
          try {
            this._chatHistory = pruneChatHistory(mp.loadChatHistory(this._baseConn));
          } catch {
            this._chatHistory = { world: [], guild: {}, private: {} };
          }
          this._tursoHydrated = true;
          this._tursoError = null;
          return;
        } catch (err) {
          lastErr = err;
          this._tursoError = String(err?.message || err);
          console.error(`[worker.js DO] Turso hydration failed (attempt ${attempt + 1}):`, err);
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 250 * Math.pow(3, attempt)));
          }
        }
      }
      // Never fall back to an empty RAM DB when Turso is configured; reset so next request retries cleanly.
      this._memDb = null;
      this._baseConn = null;
      throw lastErr || new Error("Turso hydration failed");
    }
    initDbSchema(this._baseConn);
    try {
      this._chatHistory = pruneChatHistory(mp.loadChatHistory(this._baseConn));
    } catch {
      this._chatHistory = { world: [], guild: {}, private: {} };
    }
  }

  _normalizeUnionId(raw) {
    const val = raw && typeof raw === "object" ? String(raw.Id || raw.GuildId || "") : String(raw || "");
    if (val && val !== "00000000-0000-0000-0000-000000000000") return val;
    return "";
  }

  _normalizeChatMsgData(raw) {
    const d = raw && typeof raw === "object" ? { ...raw } : {};
    const fromId = String(d.From?.Id || d.FromId || "");
    const fromName = String(d.From?.Name || d.FromName || "Chiến Binh");
    const lv = mp.safeInt(d.From?.Lv ?? d.Lv, 1);
    const vip = mp.safeInt(d.From?.Vip ?? d.Vip, 0);
    const unionId = String(d.From?.UnionId || d.UnionId || "");
    let extraMsg = String(d.From?.ExtraMsg || d.ExtraMsg || "").trim();
    if (!extraMsg.startsWith("{")) {
      extraMsg = JSON.stringify({
        name: fromName,
        image: 12010004,
        quality: 13,
        fashionId: 0,
        PVPInterLv: 0,
        vip,
        lv,
        userId: fromId,
        ap: 10000,
      });
    }
    const toPlayerId = String(d.To?.Id || d.ToPlayerId || "");
    const chType = mp.safeInt(d.ChannelType, 1);
    const msgText = String(d.Message || "");
    const msgTime = mp.safeInt(d.Time, Math.floor(Date.now() / 1000));
    const msgId = String(d.MsgId || `${msgTime}|${chType}|${fromId}|${msgText.slice(0, 32)}`);
    return {
      ...d,
      MsgId: msgId,
      ChannelType: chType,
      Message: msgText,
      From: {
        Id: fromId,
        Name: fromName,
        UnionId: unionId,
        Lv: lv,
        Vip: vip,
        ExtraMsg: extraMsg,
      },
      ...(toPlayerId ? { To: { Id: toPlayerId, Name: String(d.To?.Name || "") } } : {}),
      FromId: fromId,
      FromName: fromName,
      ToPlayerId: toPlayerId,
      UnionId: unionId,
      ExtraMsg: extraMsg,
      Time: msgTime,
    };
  }

  _handleChatUpgrade(request, pathLower = "/api/chat") {
    const upgradeHeader = request.headers.get("Upgrade") || "";
    if (upgradeHeader.toLowerCase() !== "websocket") {
      return jsonResponse({ ok: true, online: this._chatClients.size, endpoint: pathLower, version: APP_VERSION });
    }

    const MAX_CHAT_SOCKETS = 2000;
    if (this._chatClients.size >= MAX_CHAT_SOCKETS) {
      return jsonResponse({ ok: false, error: "Chat server busy", code: "BUSY" }, 503);
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    const meta = {
      playerId: "",
      name: "Chiến Binh",
      unionId: "",
      serverId: 1,
      lv: 1,
      vip: 0,
      extraMsg: "",
      isGodDomain: pathLower.includes("goddomain") || pathLower.includes("socket") || pathLower.includes("ws"),
      channel: pathLower,
      authed: false,
    };
    this._chatClients.set(server, meta);

    const safeSend = (ws, obj) => {
      try {
        ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
      } catch {
        this._chatClients.delete(ws);
      }
    };

    const broadcastGodDomainPush = (infoName, infoPayload) => {
      const pushFrame = JSON.stringify({
        Code: 0,
        Data: { InfoName: infoName, Info: infoPayload },
      });
      for (const [ws, targetMeta] of this._chatClients.entries()) {
        if (targetMeta.isGodDomain) {
          safeSend(ws, pushFrame);
        }
      }
    };

    const persistChat = (msgData) => {
      const ch = mp.safeInt(msgData.ChannelType, 1);
      if (ch === 1) {
        this._chatHistory.world.push(msgData);
      } else if (ch === 2 && msgData.UnionId) {
        const gid = String(msgData.UnionId);
        if (!Array.isArray(this._chatHistory.guild[gid])) this._chatHistory.guild[gid] = [];
        this._chatHistory.guild[gid].push(msgData);
      } else if (ch === 3) {
        for (const pid of [String(msgData.FromId || ""), String(msgData.ToPlayerId || "")]) {
          if (!pid) continue;
          if (!Array.isArray(this._chatHistory.private[pid])) this._chatHistory.private[pid] = [];
          this._chatHistory.private[pid].push(msgData);
        }
      }
      this._chatHistory = pruneChatHistory(this._chatHistory);
      const snapshot = this._chatHistory;
      this._runWithTursoTx(async (txConn) => {
        mp.saveSharedState(txConn, mp.CHAT_SCOPE, "chat_history", snapshot);
      }).catch((err) => {
        console.warn("[worker.js DO] persistChat Turso sync warning:", err?.message || err);
      });
    };

    server.addEventListener("message", (event) => {
      const raw = typeof event.data === "string" ? event.data.trim() : "";
      if (!raw) return; // heartbeat
      let packet;
      try {
        packet = JSON.parse(raw);
      } catch {
        return;
      }
      // v600 SocketMng JSON-RPC pass-through (GodDomain / Player.Login / Player.Beat)
      // Always executes through _runWithTursoTx (TursoWriteRecorderConn + SAVEPOINT rollback + flushWrites)
      if (packet && typeof packet === "object" && packet.ModuleName && packet.MethodName) {
        const modName = String(packet.ModuleName);
        const methName = String(packet.MethodName);
        const modLower = modName.toLowerCase();
        const methLower = methName.toLowerCase();
        const params = Array.isArray(packet.Parameters)
          ? packet.Parameters
          : (Array.isArray(packet.Data) ? packet.Data : []);
        const msgId = packet.Id ?? packet.Tag ?? packet.MessageId ?? 0;

        if (modLower === "goddomain" || modLower === "goddomainteam" || modLower === "goddomaintotal") {
          meta.isGodDomain = true;
        }
        if (modLower === "player" && methLower === "login") {
          meta.isGodDomain = true;
          const loginPid = String(params[0] || packet.PlayerId || meta.playerId || "").trim();
          if (loginPid) meta.playerId = loginPid;
          safeSend(server, {
            Code: 0,
            Status: 0,
            Id: msgId,
            ModuleName: modName,
            MethodName: methName,
            Data: { PlayerId: meta.playerId, TimeTick: Math.floor(Date.now() / 1000) },
            Value: { PlayerId: meta.playerId },
          });
          return;
        }
        if (modLower === "player" && methLower === "beat") {
          const ts = Math.floor(Date.now() / 1000);
          safeSend(server, {
            Code: 0,
            Status: 0,
            Id: msgId,
            ModuleName: modName,
            MethodName: methName,
            Data: { TimeTick: ts },
            Value: { TimeTick: ts },
          });
          return;
        }

        const reqPlayerId = String(packet.PlayerId || meta.playerId || "");
        const reqSession = String(packet.Session || packet.SessionId || "");
        this._runWithTursoTx(async (txConn) => {
          return handleRpcRequest(txConn, {
            ModuleName: modName,
            MethodName: methName,
            Data: params,
            PlayerId: reqPlayerId,
            Session: reqSession,
          });
        })
          .then((rpcOut) => {
            const rpcData = rpcOut?.data || { Status: 0, Value: {} };
            const rpcStatus = Number(rpcData.Status ?? 0);
            const rpcVal = rpcData.Value ?? {};
            safeSend(server, {
              ...rpcData,
              Code: rpcStatus,
              Data: rpcVal,
              Id: msgId,
              ModuleName: modName,
              MethodName: methName,
            });
            // Broadcast real-time GodDomain push events to subscribed sockets
            if (rpcStatus === 0 && modLower === "goddomain") {
              if (methLower === "move") {
                broadcastGodDomainPush("MoveInfo", {
                  PlayerId: reqPlayerId,
                  PointId: mp.safeInt(params[0], 1),
                  ...(rpcVal?.MoveInfo || {}),
                });
              } else if (methLower === "occupy") {
                broadcastGodDomainPush("ResPointStatus", {
                  ResPointId: mp.safeInt(params[0], 1),
                  PlayerId: reqPlayerId,
                  ResPointStatus: 1,
                  ...(rpcVal?.ResPointStatus || rpcVal || {}),
                });
              } else if (methLower === "enter" || methLower === "quit") {
                broadcastGodDomainPush("PlayerEnterOrQuite", {
                  ResPointId: mp.safeInt(params[0], 1),
                  PlayerId: reqPlayerId,
                  IsEnter: methLower === "enter",
                });
              } else if (methLower === "chat") {
                broadcastGodDomainPush("ChatInfo", [
                  { Type: 1, PlayerId: reqPlayerId, Name: meta.name, Content: String(params[0] || "") },
                ]);
              } else if (methLower === "fight") {
                broadcastGodDomainPush("FightInfo", {
                  attackPlayerId: reqPlayerId,
                  targetPlayerId: String(params[0] || ""),
                  isWin: Boolean(rpcVal?.IsWin ?? rpcVal?.Win ?? true),
                });
              } else if (methLower === "skill") {
                broadcastGodDomainPush("SkillEffect", {
                  PlayerId: reqPlayerId,
                  SkillId: mp.safeInt(params[0], 0),
                  EffectInfo: [],
                });
              }
            }
          })
          .catch((e) => {
            safeSend(server, {
              Code: -1,
              Status: -1,
              Msg: String(e?.message || "Socket RPC Error"),
              Id: msgId,
              ModuleName: modName,
              MethodName: methName,
              Data: {},
              Value: {},
            });
          });
        return;
      }

      const cmdType = Number(packet?.CommandType || 0);
      const cmd = packet?.Command && typeof packet.Command === "object" ? packet.Command : {};

      if (cmdType === 1) {
        // Login: require valid playerId AND non-empty Session or 32-hex Sign (never accept bare Id alone)
        const rawId = String(cmd.Id || "").trim();
        const rawName = String(cmd.Name || "").trim();
        const rawSess = String(cmd.Session || packet?.Session || "").trim();
        const rawSign = String(cmd.Sign || "").trim();
        const isValidId = rawId !== "" && rawId.length <= 32 && /^[0-9a-zA-Z_\-]+$/.test(rawId);
        const hasCred = rawSess.length >= 8 || /^[0-9a-fA-F]{32}$/.test(rawSign);
        if (isValidId && hasCred) {
          meta.playerId = rawId;
          meta.name = rawName.slice(0, 32) || "Chiến Binh";
          meta.serverId = mp.safeInt(cmd.ServerId, 1);
          meta.lv = mp.safeInt(cmd.Lv, 1);
          meta.vip = mp.safeInt(cmd.Vip, 0);
          meta.extraMsg = String(cmd.ExtraMsg || "");
          meta.unionId = this._normalizeUnionId(cmd.UnionId);
          meta.authed = true;
        } else {
          meta.authed = false;
        }

        // Replay recent in-memory chat history (only if authed)
        if (meta.authed) {
          try {
            const hist = this._chatHistory;
            const replay = [];
            for (const m of (hist.world || []).slice(-15)) replay.push(m);
            if (meta.unionId && Array.isArray(hist.guild?.[meta.unionId])) {
              for (const m of hist.guild[meta.unionId].slice(-10)) replay.push(m);
            }
            if (meta.playerId && Array.isArray(hist.private?.[meta.playerId])) {
              for (const m of hist.private[meta.playerId].slice(-10)) replay.push(m);
            }
            replay.sort((a, b) => Number(a.Time || 0) - Number(b.Time || 0));
            for (const item of replay) {
              safeSend(server, { Code: 0, CommandType: 3, Data: this._normalizeChatMsgData(item) });
            }
          } catch {
            // ignore
          }
        }
        return;
      }

      if (cmdType === 4) {
        // UpdatePlayerInfo - require auth
        if (!meta.authed) return;
        if (cmd.Name) meta.name = String(cmd.Name).slice(0, 32);
        if (cmd.ExtraMsg !== undefined) meta.extraMsg = String(cmd.ExtraMsg || "");
        if (cmd.Lv !== undefined) meta.lv = mp.safeInt(cmd.Lv, meta.lv);
        if (cmd.Vip !== undefined) meta.vip = mp.safeInt(cmd.Vip, meta.vip);
        meta.unionId = this._normalizeUnionId(cmd.UnionId);
        return;
      }

      if (cmdType === 2) {
        // Logout
        this._chatClients.delete(server);
        try { server.close(1000, "logout"); } catch {}
        return;
      }

      if (cmdType === 3) {
        // SendMessage - require auth
        if (!meta.authed) return;
        const channel = mp.safeInt(cmd.ChannelType, 1);
        const text = String(cmd.Message || "").trim().slice(0, 300);
        if (!text) return;
        const toPlayerId = String(cmd.ToPlayerId || "");
        if (channel === 3 && toPlayerId && toPlayerId === meta.playerId) {
          safeSend(server, { Code: -1, CommandType: 3, Message: "CantSendMessageToSelf" });
          return;
        }
        const unionId = meta.unionId;
        if (channel === 2 && !unionId) {
          safeSend(server, { Code: -1, CommandType: 3, Message: "UnionIdError" });
          return;
        }
        let finalMessage = text;
        if (this._baseConn) {
          const modCheck = admin_engine.checkChatAllowed(this._baseConn, meta.playerId, text);
          if (!modCheck.allowed) {
            const noticeText = modCheck.reason || "Tin nhắn của bạn không được phép gửi!";
            const sysNotice = this._normalizeChatMsgData({
              ChannelType: channel,
              Message: `[Hệ Thống] ${noticeText}`,
              FromId: "00000000-0000-0000-0000-000000000000",
              FromName: "[Hệ Thống]",
              ToPlayerId: meta.playerId,
              UnionId: unionId,
              Lv: 100,
              Vip: 15,
              ServerId: meta.serverId,
              ServerName: "Hệ Thống",
              ExtraMsg: "",
              Time: Math.floor(Date.now() / 1000),
            });
            safeSend(server, {
              Code: 0,
              CommandType: 3,
              Blocked: true,
              BlockCode: modCheck.code || "blocked",
              Message: noticeText,
              Data: sysNotice,
            });
            return;
          }
          if (typeof modCheck.filteredMessage === "string" && modCheck.filteredMessage !== text) {
            finalMessage = modCheck.filteredMessage;
          }
        }
        const msgData = this._normalizeChatMsgData({
          ChannelType: channel,
          Message: finalMessage,
          FromId: meta.playerId,
          FromName: meta.name,
          ToPlayerId: toPlayerId,
          UnionId: unionId,
          Lv: meta.lv,
          Vip: meta.vip,
          ServerId: meta.serverId,
          ServerName: mp.getServerName(meta.serverId),
          ExtraMsg: meta.extraMsg,
          Time: Math.floor(Date.now() / 1000),
        });
        persistChat(msgData);
        const envelope = JSON.stringify({ Code: 0, CommandType: 3, Data: msgData });

        for (const [ws, targetMeta] of this._chatClients.entries()) {
          if (channel === 1) {
            safeSend(ws, envelope);
          } else if (channel === 2) {
            const targetUnion = targetMeta.unionId;
            if (targetUnion && targetUnion === unionId) {
              safeSend(ws, envelope);
            }
          } else if (channel === 3) {
            if (targetMeta.playerId === meta.playerId || (toPlayerId && targetMeta.playerId === toPlayerId)) {
              safeSend(ws, envelope);
            }
          }
        }
      }
    });

    server.addEventListener("close", () => {
      this._chatClients.delete(server);
    });
    server.addEventListener("error", () => {
      this._chatClients.delete(server);
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  _broadcastLiveUpdate(conn, reason = "sync") {
    admin_engine.bumpLiveSyncVersion();
    const payload = admin_engine.getLiveSyncPayload(conn, reason);
    const envelope = JSON.stringify({ Code: 0, CommandType: 99, Data: payload });
    let sent = 0;
    for (const [ws] of this._chatClients.entries()) {
      try {
        ws.send(envelope);
        sent++;
      } catch {
        // ignore closed sockets
      }
    }
    return sent;
  }

  async fetch(request) {
    try {
      setRuntimeEnv(this.env);
      const url = new URL(request.url);
      const pathLower = url.pathname.toLowerCase();
      if (request.method === "OPTIONS") {
        const hdrs = pathLower.startsWith("/api/admin/") ? adminCorsHeaders(request) : corsHeaders();
        return new Response(null, { status: 200, headers: hdrs });
      }
      if (
        pathLower === "/api/chat" ||
        pathLower === "/chat" ||
        pathLower === "/api/goddomain" ||
        pathLower === "/api/socket" ||
        pathLower === "/api/ws" ||
        pathLower === "/ws"
      ) {
        await this._ensureMemDb();
        return this._handleChatUpgrade(request, pathLower);
      }

      await this._ensureMemDb();
      const bodyStr = request.method === "POST" ? await request.text() : "";

      if (pathLower === "/api/health") {
        return jsonResponse({
          ok: true,
          db: this._tursoHydrated ? "turso-do-ram" : "do-ram",
          has_url: Boolean(this.env?.TURSO_DATABASE_URL),
          has_token: Boolean(this.env?.TURSO_AUTH_TOKEN),
          turso_error: this._tursoError || undefined,
          chat_online: this._chatClients.size,
          servers: admin_engine.getAdminServers(this._baseConn).length,
          version: APP_VERSION,
        });
      }

      if (pathLower === "/api/live-sync" && request.method === "GET") {
        const payload = admin_engine.getLiveSyncPayload(this._baseConn, "poll");
        return jsonResponse({ ok: true, ...payload });
      }

      if (pathLower.startsWith("/api/admin/")) {
        const withAdminHeaders = (resp) => {
          const hdrs = new Headers(resp.headers);
          for (const [k, v] of Object.entries(adminCorsHeaders(request))) {
            hdrs.set(k, v);
          }
          return new Response(resp.body, { status: resp.status, headers: hdrs });
        };

        const rl = this._checkAdminRateLimit(request);
        if (rl.blocked) {
          return adminJsonResponse(
            request,
            { ok: false, error: rl.reason },
            429,
            { "Retry-After": String(rl.retryAfter) }
          );
        }

        const expectedSecret = String(this.env?.ADMIN_SECRET || "").trim();
        if (!expectedSecret) {
          return adminJsonResponse(request, { ok: false, error: "ADMIN_SECRET chưa được cấu hình trên Cloudflare Worker" }, 503);
        }
        const providedKey = String(request.headers.get("X-Admin-Key") || "").trim();
        let match = providedKey.length === expectedSecret.length;
        for (let i = 0; i < Math.max(providedKey.length, expectedSecret.length); i++) {
          if ((providedKey.charCodeAt(i) || 0) !== (expectedSecret.charCodeAt(i) || 0)) match = false;
        }
        this._recordAdminAuthResult(request, match);
        if (!match) {
          return adminJsonResponse(request, { ok: false, error: "Sai mã bảo mật Admin (Unauthorized)" }, 401);
        }

        const sub = pathLower.slice("/api/admin/".length);
        let body = {};
        if (bodyStr) {
          try {
            body = JSON.parse(bodyStr);
          } catch {
            return adminJsonResponse(request, { ok: false, error: "Payload JSON không hợp lệ!" }, 400);
          }
        }

        try {
          const flushWrites = async () => {};
          const adminResp = await this._runWithTursoTx(async (conn) => {
            if (sub === "dashboard" && request.method === "GET") {
              const dash = admin_engine.getAdminDashboard(conn, {
                chatOnline: this._chatClients.size,
                dbMode: this._tursoHydrated ? "turso-do-ram" : "do-ram",
                version: APP_VERSION,
              });
              await flushWrites();
            dash.chatHistory = (this._chatHistory.world || []).slice(-60);
            return jsonResponse({ ok: true, data: dash });
          }
          if (sub === "system" && request.method === "POST") {
            const saved = admin_engine.saveSystemConfig(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "system.save",
              category: "system",
              summary: `Cập nhật cấu hình hệ thống (Bảo trì: ${saved.maintenanceMode ? "BẬT" : "TẮT"})`,
              detail: saved,
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "system");
            return jsonResponse({ ok: true, systemConfig: saved, pushedOnline: pushed });
          }
          if (sub === "events" && request.method === "POST") {
            const saved = admin_engine.saveAdminEvents(conn, body.events ?? body.list ?? []);
            const active = admin_engine.getActiveTimedActivityOpenInfo(conn);
            admin_engine.appendAuditLog(conn, {
              action: "events.save",
              category: "events",
              summary: `Lưu cấu hình sự kiện (${saved.length} sự kiện)`,
              detail: { count: saved.length },
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "events");
            return jsonResponse({ ok: true, events: saved, activeTimedActivityOpenInfo: active, pushedOnline: pushed });
          }
          if (sub === "modules" && request.method === "POST") {
            const saved = admin_engine.saveAdminModules(conn, body.modules ?? []);
            admin_engine.appendAuditLog(conn, {
              action: "modules.save",
              category: "modules",
              summary: `Cập nhật cấu hình tính năng (${saved.length} mục)`,
              detail: { count: saved.length },
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "modules");
            return jsonResponse({ ok: true, modules: saved, pushedOnline: pushed });
          }
          if (sub === "notices" && request.method === "POST") {
            const saved = admin_engine.saveAdminNotices(conn, body.notices ?? body.list ?? []);
            admin_engine.appendAuditLog(conn, {
              action: "notices.save",
              category: "system",
              summary: `Lưu bảng tin thông báo (${saved.length} thông báo)`,
              detail: { count: saved.length },
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "notices");
            return jsonResponse({ ok: true, notices: saved, pushedOnline: pushed });
          }
          if (sub === "reward/preview" && request.method === "POST") {
            const preview = admin_engine.previewRewardImpact(conn, body);
            return jsonResponse({ ok: true, preview });
          }
          if (sub === "reward/send" && request.method === "POST") {
            const res = admin_engine.sendRewardMail(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "reward.send",
              category: "rewards",
              summary: `Phát quà "${String(body.title || "").slice(0, 60)}" -> ${String(body.target || "ALL")}`,
              detail: { target: body.target || "ALL", title: body.title || "", result: res },
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "reward");
            return jsonResponse({ ok: true, result: res, campaigns: admin_engine.getGlobalRewardCampaigns(conn), pushedOnline: pushed });
          }
          if (sub === "reward/delete" && request.method === "POST") {
            const campaigns = admin_engine.deleteGlobalRewardCampaign(conn, body.id);
            admin_engine.appendAuditLog(conn, {
              action: "reward.delete",
              category: "rewards",
              summary: `Xóa chiến dịch phát quà ID: ${String(body.id || "")}`,
              detail: { id: body.id },
            });
            await flushWrites();
            return jsonResponse({ ok: true, campaigns });
          }
          if (sub === "email/send" && request.method === "POST") {
            const res = admin_engine.sendSystemEmail(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "email.send",
              category: "rewards",
              summary: `Gửi thư hệ thống "${String(body.title || "").slice(0, 60)}" -> ${String(body.target || "ALL")}`,
              detail: { target: body.target || "ALL", title: body.title || "", result: res },
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "email");
            return jsonResponse({ ok: true, result: res, pushedOnline: pushed });
          }
          if (sub === "mail-config" && request.method === "GET") {
            const forceFresh = url.searchParams.get("fresh") === "1";
            return jsonResponse({ ok: true, config: await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh }) });
          }
          if (sub === "mail-config" && request.method === "POST") {
            let config = mailOtp.saveMailOtpConfig(conn, body || {});
            let cfSync = null;
            const shouldPushCf =
              !body?._skipCfSync &&
              (body?.syncToCloudflare === true || (body?.syncToCloudflare !== false && config.autoSyncCloudflare && config.cfApiConfigured));
            if (shouldPushCf && config.cfApiConfigured) {
              try {
                cfSync = await mailOtp.syncMailConfigToCloudflarePages(conn, { triggerRedeploy: body?.triggerRedeploy !== false });
                config = await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh: false });
              } catch (cfErr) {
                cfSync = { ok: false, error: String(cfErr?.message || cfErr) };
              }
            }
            admin_engine.appendAuditLog(conn, {
              action: "mail.config.save",
              category: "system",
              summary: `Cập nhật cấu hình Email OTP (Provider: ${config.provider}, Bắt buộc OTP ĐK: ${config.requireRegisterOtp ? "BẬT" : "TẮT"})`,
            });
            await flushWrites();
            return jsonResponse({ ok: true, config, cfSync });
          }
          if (sub === "mail-sync-cf" && request.method === "POST") {
            const mode = String(body?.mode || "push").toLowerCase();
            if (mode === "pull") {
              const freshCfg = await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh: true });
              const patch = {};
              if (freshCfg.senderEmail) patch.senderEmail = freshCfg.senderEmail;
              if (freshCfg.senderName) patch.senderName = freshCfg.senderName;
              if (freshCfg.cfAccountId) patch.cfAccountId = freshCfg.cfAccountId;
              if (body?.useCloudflareOnly) {
                patch.clearLocalKeys = true;
                patch.provider = "auto";
              }
              if (Object.keys(patch).length > 0) {
                mailOtp.saveMailOtpConfig(conn, patch);
                await flushWrites();
              }
              const updatedCfg = await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh: true });
              return jsonResponse({ ok: true, config: updatedCfg, message: "Đã đồng bộ trạng thái từ Cloudflare Pages!" });
            }
            try {
              const syncRes = await mailOtp.syncMailConfigToCloudflarePages(conn, { triggerRedeploy: body?.triggerRedeploy !== false });
              if (!syncRes.ok) return jsonResponse({ ok: false, error: syncRes.error || "Đồng bộ Cloudflare thất bại!" }, 400);
              await flushWrites();
              const updatedCfg = await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh: false });
              return jsonResponse({ ok: true, sync: syncRes, config: updatedCfg, message: syncRes.message });
            } catch (cfErr) {
              return jsonResponse({ ok: false, error: String(cfErr?.message || cfErr) }, 400);
            }
          }
          if (sub === "mail-test" && request.method === "POST") {
            const toEmail = String(body?.toEmail || body?.email || "").trim();
            if (!toEmail) return jsonResponse({ ok: false, error: "Vui lòng nhập email nhận thử nghiệm!" }, 400);
            try {
              const testRes = await mailOtp.sendTestOtpEmail(conn, toEmail);
              return jsonResponse({ ok: true, ...testRes, message: `Đã gửi email test thành công qua ${String(testRes.provider || "").toUpperCase()} tới ${testRes.toEmail}!` });
            } catch (mailErr) {
              return jsonResponse({ ok: false, error: String(mailErr?.message || mailErr) }, 400);
            }
          }
          if (sub === "giftcodes" && request.method === "GET") {
            return jsonResponse({ ok: true, giftcodes: admin_engine.getGiftCodes(conn) });
          }
          if (sub === "giftcodes" && request.method === "POST") {
            const saved = admin_engine.saveGiftCodes(conn, body.giftcodes ?? body.list ?? []);
            admin_engine.appendAuditLog(conn, {
              action: "giftcodes.save",
              category: "giftcodes",
              summary: `Lưu danh sách Giftcode (${saved.length} mã)`,
              detail: { count: saved.length, codes: saved.map((g) => g.code).slice(0, 20) },
            });
            await flushWrites();
            return jsonResponse({ ok: true, giftcodes: saved });
          }
          if (sub === "players" && request.method === "GET") {
            const q = url.searchParams.get("q") || "";
            return jsonResponse({ ok: true, players: admin_engine.listRealPlayers(conn, q) });
          }
          if (sub === "player/update" && request.method === "POST") {
            return jsonResponse({ ok: false, error: "Không được phép chỉnh sửa chỉ số người chơi! Chỉ hỗ trợ Cấm chơi hoặc Xóa." }, 403);
          }
          if (sub === "player/summary" && request.method === "GET") {
            const pid = url.searchParams.get("player_id") || url.searchParams.get("id") || "";
            const summary = admin_engine.getPlayerSummaryAdmin(conn, pid);
            return jsonResponse({ ok: true, summary });
          }
          if (sub === "player/reset-password" && request.method === "POST") {
            const res = await admin_engine.resetPlayerPasswordAdmin(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "player.reset_password",
              category: "players",
              summary: `Đặt lại mật khẩu cho ${res.player_name} (TK: ${res.account_key || res.account_id})`,
              detail: {
                player_id: res.player_id,
                player_name: res.player_name,
                account_id: res.account_id,
                account_key: res.account_key,
                revoked_sessions: res.revoked_sessions,
              },
            });
            await flushWrites();
            return jsonResponse({ ok: true, result: res });
          }
          if (sub === "player/vip" && request.method === "POST") {
            const res = admin_engine.setPlayerVipAdmin(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "player.vip",
              category: "players",
              summary: `Nâng VIP ${res.player_name}: VIP ${res.vipBefore} -> VIP ${res.vipAfter}`,
              detail: res,
            });
            await flushWrites();
            return jsonResponse({ ok: true, result: res, players: admin_engine.listRealPlayers(conn, "") });
          }
          if (sub === "player/ban" && request.method === "POST") {
            const res = admin_engine.setPlayerBan(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: res.banned ? "player.ban" : "player.unban",
              category: "players",
              summary: `${res.banned ? "Cấm chơi" : "Gỡ cấm"} người chơi ${res.player_id}`,
              detail: { player_id: res.player_id, banned: res.banned, reason: res.reason },
            });
            await flushWrites();
            return jsonResponse({ ok: true, result: res, players: admin_engine.listRealPlayers(conn, "") });
          }
          if (sub === "player/delete" && request.method === "POST") {
            const res = admin_engine.deletePlayerAdmin(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "player.delete",
              category: "players",
              summary: `Xóa người chơi ${res.player_name} (${res.player_id}, S${res.server_id})${res.deleted_account ? " + xóa tài khoản" : ""}`,
              detail: res,
            });
            await flushWrites();
            return jsonResponse({ ok: true, result: res, players: admin_engine.listRealPlayers(conn, "") });
          }
          if (sub === "player/delete-batch" && request.method === "POST") {
            const res = admin_engine.deletePlayersBatchAdmin(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "player.delete_batch",
              category: "players",
              summary: `Xóa hàng loạt ${res.deletedCount}/${res.requestedCount} người chơi${res.deletedAccountsCount ? ` (+${res.deletedAccountsCount} tài khoản)` : ""}`,
              detail: {
                requestedCount: res.requestedCount,
                deletedCount: res.deletedCount,
                failedCount: res.failedCount,
                deletedAccountsCount: res.deletedAccountsCount,
                deletedIds: res.deleted.map((d) => d.player_id),
              },
            });
            await flushWrites();
            return jsonResponse({ ok: true, result: res, players: admin_engine.listRealPlayers(conn, "") });
          }
          if (sub === "catalog" && request.method === "GET") {
            const kind = url.searchParams.get("kind") || "all";
            const q = url.searchParams.get("q") || "";
            const lim = Math.min(600, Math.max(20, Number(url.searchParams.get("limit")) || 500));
            const items = admin_engine.searchCatalog(kind, q, lim);
            return jsonResponse({ ok: true, total: items.length, items });
          }
          if (sub === "chat/history" && request.method === "GET") {
            return jsonResponse({
              ok: true,
              online: this._chatClients.size,
              world: (this._chatHistory.world || []).slice(-60),
            });
          }
          if (sub === "chat/clear" && request.method === "POST") {
            this._chatHistory.world = [];
            this._chatHistory = pruneChatHistory(this._chatHistory);
            mp.saveSharedState(conn, mp.CHAT_SCOPE, "chat_history", this._chatHistory);
            admin_engine.appendAuditLog(conn, {
              action: "chat.clear",
              category: "chat",
              summary: "Xóa lịch sử Chat Thế Giới",
              detail: { channel: "world" },
            });
            await flushWrites();
            return jsonResponse({ ok: true, world: [] });
          }
          if (sub === "broadcast" && request.method === "POST") {
            const text = String(body.message || "").trim().slice(0, 400);
            if (!text) return jsonResponse({ ok: false, error: "Nội dung loa không được trống" }, 400);
            const senderName = String(body.senderName || "[Hệ Thống]").trim().slice(0, 40);
            const msgData = this._normalizeChatMsgData({
              ChannelType: 1,
              Message: text,
              FromId: "00000000-0000-0000-0000-000000000000",
              FromName: senderName,
              ToPlayerId: "",
              UnionId: "",
              Lv: 100,
              Vip: 15,
              ServerId: mp.safeInt(body.serverId, 1),
              ServerName: "Hệ Thống",
              ExtraMsg: "",
              Time: Math.floor(Date.now() / 1000),
            });
            this._chatHistory.world.push(msgData);
            this._chatHistory = pruneChatHistory(this._chatHistory);
            mp.saveSharedState(conn, mp.CHAT_SCOPE, "chat_history", this._chatHistory);
            const envelope = JSON.stringify({ Code: 0, CommandType: 3, Data: msgData });
            let sent = 0;
            for (const [ws] of this._chatClients.entries()) {
              try { ws.send(envelope); sent++; } catch {}
            }
            admin_engine.appendAuditLog(conn, {
              action: "chat.broadcast",
              category: "chat",
              summary: `Phát loa hệ thống: "${text.slice(0, 80)}"`,
              detail: { senderName, message: text, sentOnline: sent },
            });
            await flushWrites();
            return jsonResponse({ ok: true, sentOnline: sent, msg: msgData });
          }

          // --- 1. Server Manager ---
          if (sub === "servers" && request.method === "GET") {
            return jsonResponse({ ok: true, servers: admin_engine.getAdminServers(conn) });
          }
          if (sub === "servers" && request.method === "POST") {
            const list = Array.isArray(body) ? body : (body.servers ?? body.list ?? []);
            const saved = admin_engine.saveAdminServers(conn, list);
            admin_engine.appendAuditLog(conn, {
              action: "servers.save",
              category: "servers",
              summary: `Cập nhật danh sách máy chủ (${saved.length} máy chủ)`,
              detail: saved.map((s) => ({ id: s.id, name: s.name, status: s.status, maintenance: s.maintenance })),
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "servers");
            return jsonResponse({ ok: true, servers: saved, pushedOnline: pushed });
          }

          // --- 2. Audit Log ---
          if (sub === "audit" && request.method === "GET") {
            const category = url.searchParams.get("category") || "";
            const q = url.searchParams.get("q") || "";
            const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 100));
            const logs = admin_engine.getAuditLogs(conn, { category, q, limit });
            return jsonResponse({ ok: true, logs });
          }
          if (sub === "audit/clear" && request.method === "POST") {
            const res = admin_engine.clearAuditLogs(conn);
            await flushWrites();
            return jsonResponse({ ok: true, result: res, logs: [] });
          }

          // --- 3. Chat Moderation ---
          if (sub === "chat/moderation" && request.method === "GET") {
            const moderation = admin_engine.getChatModeration(conn);
            await flushWrites();
            return jsonResponse({ ok: true, moderation });
          }
          if (sub === "chat/moderation" && request.method === "POST") {
            const moderation = admin_engine.saveChatModeration(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "chat.moderation.save",
              category: "chat",
              summary: `Cập nhật lọc chat (${moderation.bannedWords.length} từ cấm, chế độ: ${moderation.filterMode})`,
              detail: { filterMode: moderation.filterMode, bannedWordsCount: moderation.bannedWords.length },
            });
            await flushWrites();
            return jsonResponse({ ok: true, moderation });
          }
          if (sub === "chat/mute" && request.method === "POST") {
            const res = admin_engine.mutePlayerChat(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "chat.mute",
              category: "chat",
              summary: `Cấm chat ${res.entry.playerName} (${res.entry.untilTs === 0 ? "vĩnh viễn" : `${Number(body.minutes) || 0} phút`})`,
              detail: res.entry,
            });
            await flushWrites();
            return jsonResponse({
              ok: true,
              result: res,
              moderation: res.moderation,
              players: admin_engine.listRealPlayers(conn, ""),
            });
          }
          if (sub === "chat/unmute" && request.method === "POST") {
            const res = admin_engine.unmutePlayerChat(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "chat.unmute",
              category: "chat",
              summary: `Gỡ cấm chat người chơi ${res.playerId}`,
              detail: { playerId: res.playerId, removed: res.removed },
            });
            await flushWrites();
            return jsonResponse({
              ok: true,
              result: res,
              moderation: res.moderation,
              players: admin_engine.listRealPlayers(conn, ""),
            });
          }

          // --- 4. Guild Management & Top Rankings ---
          if (sub === "guilds" && request.method === "GET") {
            const q = url.searchParams.get("q") || "";
            return jsonResponse({ ok: true, guilds: admin_engine.listGuildsAdmin(conn, q) });
          }
          if (sub === "guild/rename" && request.method === "POST") {
            const res = admin_engine.renameGuildAdmin(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "guild.rename",
              category: "guilds",
              summary: `Đổi tên Công Hội "${res.oldName}" -> "${res.name}" (S${res.serverId})`,
              detail: res,
            });
            await flushWrites();
            return jsonResponse({ ok: true, result: res, guilds: admin_engine.listGuildsAdmin(conn, "") });
          }
          if (sub === "guild/disband" && request.method === "POST") {
            const res = admin_engine.disbandGuildAdmin(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "guild.disband",
              category: "guilds",
              summary: `Giải tán Công Hội "${res.name}" (S${res.serverId}, ${res.removedMembers} thành viên)`,
              detail: res,
            });
            await flushWrites();
            return jsonResponse({ ok: true, result: res, guilds: admin_engine.listGuildsAdmin(conn, "") });
          }
          if (sub === "rankings" && request.method === "GET") {
            const kind = url.searchParams.get("kind") || "fap";
            const enumId = Number(url.searchParams.get("enumId")) || 81;
            const serverId = Number(url.searchParams.get("serverId")) || 0;
            const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));
            const rankings = admin_engine.getTopRankingsAdmin(conn, { kind, enumId, serverId, limit });
            return jsonResponse({ ok: true, kind, enumId, serverId, rankings });
          }
          if (sub === "rankings/reward" && request.method === "POST") {
            const res = admin_engine.distributeRankRewardsAdmin(conn, body);
            admin_engine.appendAuditLog(conn, {
              action: "rankings.reward",
              category: "rewards",
              summary: `Phát thưởng Top ${body.kind === "recruit" ? `KM Tướng (${body.enumId || 81})` : "Lực Chiến"} -> ${res.deliveredCount} người chơi`,
              detail: {
                kind: body.kind || "fap",
                enumId: body.enumId || 81,
                serverId: body.serverId || 0,
                deliveredCount: res.deliveredCount,
              },
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "reward");
            return jsonResponse({ ok: true, result: res, pushedOnline: pushed });
          }

          // --- 5. Backup & Restore JSON ---
          if (sub === "backup/export" && request.method === "GET") {
            const backup = admin_engine.exportAdminBackup(conn);
            return jsonResponse({ ok: true, backup });
          }
          if (sub === "backup/import" && request.method === "POST") {
            const payload = body?.backup && typeof body.backup === "object" ? body.backup : body;
            const res = admin_engine.importAdminBackup(conn, payload);
            admin_engine.appendAuditLog(conn, {
              action: "backup.import",
              category: "backup",
              summary: `Khôi phục Backup JSON (${res.restoredSections.join(", ")})`,
              detail: res,
            });
            await flushWrites();
            const pushed = this._broadcastLiveUpdate(conn, "sync");
            return jsonResponse({ ok: true, result: res, pushedOnline: pushed });
          }

            // --- 6. PlayerCharge Orders & Reconciliation ---
            if (sub === "charges" && request.method === "GET") {
              const q = url.searchParams.get("q") || "";
              const status = url.searchParams.get("status") || "";
              const limit = Math.min(300, Math.max(1, Number(url.searchParams.get("limit")) || 100));
              const res = admin_engine.getChargeOrdersAdmin(conn, { q, status, limit });
              return jsonResponse({ ok: true, ...res });
            }
            if (sub === "charges/reconcile" && request.method === "POST") {
              const res = admin_engine.reconcileChargeOrderAdmin(conn, body);
              admin_engine.appendAuditLog(conn, {
                action: "charges.reconcile",
                category: "charges",
                summary: `Đối soát đơn nạp ${res.orderId} (${res.action}) -> ${res.playerName || res.playerId}`,
                detail: res,
              });
              await flushWrites();
              return jsonResponse({ ok: true, result: res, ...admin_engine.getChargeOrdersAdmin(conn, { limit: 100 }) });
            }

            return jsonResponse({ ok: false, error: `Unknown admin route: ${sub}` }, 404);
          }, { readOnly: request.method === "GET" });
          return withAdminHeaders(adminResp);
        } catch (adminErr) {
          return adminJsonResponse(request, { ok: false, error: String(adminErr?.message || adminErr) }, 400);
        }
      }

      if (
        request.method === "POST" &&
        (pathLower === "/api/rpc" ||
          pathLower === "/client.aspx" ||
          pathLower.endsWith("/client.aspx"))
      ) {
        const { statusCode, data } = await this._runWithTursoTx(async (txConn) =>
          handleRpcRequest(txConn, bodyStr)
        );
        return jsonResponse(data, statusCode, { "X-Inu-Cache": "TURSO-DO-RAM" });
      }

      if (pathLower.startsWith("/api/sdk/") || pathLower.startsWith("/sdk/")) {
        const parts = pathLower.split("/").filter(Boolean);
        const action = parts[parts.length - 1] || "";
        const { statusCode, data } = await this._runWithTursoTx(async (_txConn, txDb) =>
          handleSdkRequest(txDb, action, queryToDict(url.searchParams), bodyStr)
        );
        return jsonResponse(data, statusCode);
      }

      if (
        pathLower === "/api/serverlist" ||
        pathLower === "/api/serverlist_client.ashx" ||
        pathLower.endsWith("serverlist_client.ashx") ||
        pathLower.startsWith("/quicksdkserverlist")
      ) {
        const { statusCode, data } = await this._runWithTursoTx(async (_txConn, txDb) =>
          handleServerlistRequest(txDb, bodyStr, resolveOrigin(request), queryToDict(url.searchParams))
        );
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
        version: APP_VERSION,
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
      queries.push({ table: "players", sql: 'SELECT * FROM "players"', params: [] });
      for (const table of PRIVATE_PLAYER_TABLES) {
        if (table === "player_feature_state") {
          queries.push({
            table,
            sql: `SELECT * FROM "player_feature_state" WHERE ${playerWhereSql} OR player_id LIKE '__%'`,
            params: playerWhereParams,
          });
        } else {
          queries.push({
            table,
            sql: `SELECT * FROM "${table}" WHERE ${playerWhereSql}`,
            params: playerWhereParams,
          });
        }
      }
      for (const table of COMBAT_SHARED_TABLES) {
        queries.push(
          needsAllCombatants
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
    const baseConn = new SqlJsConnection(memDb);

    let hasAccounts = false;
    for (let i = 0; i < queries.length; i++) {
      const table = queries[i].table;
      const tableData = resList[i] || { cols: [], rows: [] };
      if (table === "accounts" && tableData.rows.length > 0) {
        hasAccounts = true;
      }
      insertTableRows(baseConn, table, tableData);
    }

    if (!rpcSid && !rpcPlayerId && !(isPlayerLogin && loginCands.length > 0) && !hasAccounts) {
      const initRec = new TursoWriteRecorderConn(baseConn);
      initDbSchema(initRec);
      const initWrites = initRec.drainWrites();
      if (initWrites.length > 0) {
        await turso.executeBatch(initWrites);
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
    if (writes.length > 0) {
      await turso.executeBatch(writes);
    }

    return jsonResponse(result.data, result.statusCode, { "X-Inu-Cache": "STRONG" });
  } catch (err) {
    _sqlJsPromise = null;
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

    const url = new URL(request.url);
    const pathLower = url.pathname.toLowerCase();
    if (request.method === "OPTIONS") {
      const hdrs = pathLower.startsWith("/api/admin/") ? adminCorsHeaders(request) : corsHeaders();
      return new Response(null, { status: 200, headers: hdrs });
    }
    if (pathLower === "/api/mail-relay" && request.method === "POST") {
      const bodyStr = await request.text();
      const relaySecret = String(env?.MAIL_RELAY_SECRET || env?.ADMIN_SECRET || "").trim();
      const ts = request.headers.get("X-Inu-Relay-Ts") || "";
      const sig = request.headers.get("X-Inu-Relay-Sig") || "";
      if (!mailOtp.verifyRelaySignature(relaySecret, ts, bodyStr, sig)) {
        return jsonResponse({ ok: false, error: "Chữ ký Cloudflare Worker Mail Relay không hợp lệ!" }, 403);
      }
      try {
        const payload = bodyStr ? JSON.parse(bodyStr) : {};
        const r = await mailOtp.sendRawHtmlDirectFromEnv(payload);
        return jsonResponse({ ok: true, provider: r.provider }, 200);
      } catch (err) {
        return jsonResponse({ ok: false, error: String(err?.message || err) }, 502);
      }
    }
    const isApi =
      pathLower === "/api/health" ||
      pathLower === "/api/live-sync" ||
      pathLower.startsWith("/api/admin/") ||
      pathLower === "/api/chat" ||
      pathLower === "/chat" ||
      pathLower === "/api/goddomain" ||
      pathLower === "/api/socket" ||
      pathLower === "/api/ws" ||
      pathLower === "/ws" ||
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
      // Route SDK, Serverlist, RPC, Admin, Health & WebSocket Chat through the single authoritative DO
      // backed by Turso so newly registered accounts & handoff tokens are IMMEDIATELY visible to Player.Login
      // (prevents split-brain guest account creation on first login after register!).
      if (env && env.GAME_DO) {
        try {
          const id = env.GAME_DO.idFromName("inuyasha-ram-v58");
          const stub = env.GAME_DO.get(id);
          return await stub.fetch(request);
        } catch (err) {
          console.error("[worker.js] GAME_DO fetch error:", err);
          return jsonResponse(
            { Status: -1, Msg: String(err?.message || err || "DO Error"), Message: String(err?.message || err || "DO Error") },
            500
          );
        }
      }
      if (env?.TURSO_DATABASE_URL && env?.TURSO_AUTH_TOKEN) {
        return handleApiWithTursoStateless(request, env, ctx, pathLower, url);
      }
      return jsonResponse(
        { Status: -1, Msg: "Missing database configuration", Message: "Missing database configuration" },
        500
      );
    }

    if (env && env.ASSETS) {
      if (pathLower === "/inuyasha.mobileconfig" || pathLower === "/public/inuyasha.mobileconfig") {
        const cfgReq = new Request(new URL("/public/inuyasha.mobileconfig", request.url), request);
        const cfgRes = await env.ASSETS.fetch(cfgReq);
        const headers = new Headers(cfgRes.headers);
        headers.set("Content-Type", "application/x-apple-aspen-config; charset=utf-8");
        headers.set("Content-Disposition", 'attachment; filename="InuYasha.mobileconfig"');
        headers.set("Cache-Control", "no-cache");
        return new Response(cfgRes.body, { status: cfgRes.status, headers });
      }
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
        pathLower === "/public/app_manifest.json" ||
        pathLower === "/public/res/res_index.json" ||
        pathLower === "/public/src/lua_boot_bundle.json" ||
        pathLower === "/public/src/lua_manifest.json" ||
        pathLower.startsWith("/public/src/chunks/")
      ) {
        headers.set("Cache-Control", "no-cache, must-revalidate");
      } else if (
        pathLower.startsWith("/public/res/") ||
        pathLower.startsWith("/public/libs/") ||
        pathLower.startsWith("/public/src/")
      ) {
        headers.set("Cache-Control", "public, max-age=31536000, immutable");
      } else if (
        pathLower === "/" ||
        pathLower === "/index.html" ||
        pathLower === "/play" ||
        pathLower === "/play.html" ||
        pathLower === "/nap" ||
        pathLower === "/nap.html" ||
        pathLower === "/adnim" ||
        pathLower === "/adnim.html" ||
        pathLower === "/sw.js" ||
        pathLower === "/manifest.json"
      ) {
        headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
      }
      return new Response(assetRes.body, { status: assetRes.status, headers });
    }

    return new Response("Not Found", { status: 404, headers: corsHeaders() });
  },
};
