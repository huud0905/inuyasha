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
  const needsAllCombatants = /^(arena|pvp|pvpinter|gddh|rob|treasure|friend|guild|teambattle)\./i.test(protoLower);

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
    this._memDb = null;
    this._baseConn = null;
    this._tursoHydrated = false;
    this._tursoError = null;
    this._chatClients = new Map();
    this._chatHistory = { world: [], guild: {}, private: {} };
  }

  _getTursoClient() {
    const url = this.env?.TURSO_DATABASE_URL;
    const token = this.env?.TURSO_AUTH_TOKEN;
    if (!url || !token) return null;
    const client = new TursoHttpClient(url, token);
    return client.isConfigured() ? client : null;
  }

  async _ensureMemDb() {
    if (this._memDb && this._baseConn) return;
    const SQL = await getSqlJs();
    this._memDb = new SQL.Database(getBaseSchemaBytes());
    this._baseConn = new SqlJsConnection(this._memDb);

    const turso = this._getTursoClient();
    if (turso) {
      try {
        const resList = await turso.executeBatch(
          TURSO_TABLES.map((t) => ({ sql: `SELECT * FROM "${t}"`, params: [] }))
        );
        let hasAccounts = false;
        for (let i = 0; i < TURSO_TABLES.length; i++) {
          const table = TURSO_TABLES[i];
          const tableData = resList[i] || { cols: [], rows: [] };
          if (table === "accounts" && tableData.rows.length > 0) hasAccounts = true;
          insertTableRows(this._baseConn, table, tableData);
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
        }
        this._tursoHydrated = true;
        this._tursoError = null;
        return;
      } catch (err) {
        this._tursoError = String(err?.message || err);
        console.error("[worker.js DO] Turso hydration failed:", err);
      }
    }
    initDbSchema(this._baseConn);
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

  _handleChatUpgrade(request) {
    const upgradeHeader = request.headers.get("Upgrade") || "";
    if (upgradeHeader.toLowerCase() !== "websocket") {
      return jsonResponse({ ok: true, online: this._chatClients.size, endpoint: "/api/chat" });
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
    };
    this._chatClients.set(server, meta);

    const safeSend = (ws, obj) => {
      try {
        ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
      } catch {
        this._chatClients.delete(ws);
      }
    };

    const persistChat = (msgData) => {
      const ch = mp.safeInt(msgData.ChannelType, 1);
      if (ch === 1) {
        this._chatHistory.world.push(msgData);
        if (this._chatHistory.world.length > 60) this._chatHistory.world = this._chatHistory.world.slice(-60);
      } else if (ch === 2 && msgData.UnionId) {
        const gid = String(msgData.UnionId);
        if (!Array.isArray(this._chatHistory.guild[gid])) this._chatHistory.guild[gid] = [];
        this._chatHistory.guild[gid].push(msgData);
        if (this._chatHistory.guild[gid].length > 30) this._chatHistory.guild[gid] = this._chatHistory.guild[gid].slice(-30);
      } else if (ch === 3) {
        for (const pid of [String(msgData.FromId || ""), String(msgData.ToPlayerId || "")]) {
          if (!pid) continue;
          if (!Array.isArray(this._chatHistory.private[pid])) this._chatHistory.private[pid] = [];
          this._chatHistory.private[pid].push(msgData);
          if (this._chatHistory.private[pid].length > 30) this._chatHistory.private[pid] = this._chatHistory.private[pid].slice(-30);
        }
      }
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
      const cmdType = Number(packet?.CommandType || 0);
      const cmd = packet?.Command && typeof packet.Command === "object" ? packet.Command : {};

      if (cmdType === 1) {
        // Login
        meta.playerId = String(cmd.Id || meta.playerId || "");
        meta.name = String(cmd.Name || meta.name || "Chiến Binh");
        meta.serverId = mp.safeInt(cmd.ServerId, 1);
        meta.lv = mp.safeInt(cmd.Lv, 1);
        meta.vip = mp.safeInt(cmd.Vip, 0);
        meta.extraMsg = String(cmd.ExtraMsg || "");
        meta.unionId = this._normalizeUnionId(cmd.UnionId);

        // Replay recent in-memory chat history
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
        return;
      }

      if (cmdType === 4) {
        // UpdatePlayerInfo
        if (cmd.Name) meta.name = String(cmd.Name);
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
        // SendMessage
        const channel = mp.safeInt(cmd.ChannelType, 1);
        const text = String(cmd.Message || "").trim().slice(0, 500);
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
        const msgData = this._normalizeChatMsgData({
          ChannelType: channel,
          Message: text,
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
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 200, headers: corsHeaders() });
      }
      const url = new URL(request.url);
      const pathLower = url.pathname.toLowerCase();
      if (pathLower === "/api/chat" || pathLower === "/chat") {
        return this._handleChatUpgrade(request);
      }

      await this._ensureMemDb();
      const bodyStr = request.method === "POST" ? await request.text() : "";
      const turso = this._getTursoClient();
      const activeConn = turso && this._tursoHydrated ? new TursoWriteRecorderConn(this._baseConn) : this._baseConn;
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
            for (let i = 0; i < writes.length; i += 30) {
              await turso.executeBatch(writes.slice(i, i + 30));
            }
          }
        }
      };

      if (pathLower === "/api/health") {
        return jsonResponse({
          ok: true,
          db: this._tursoHydrated ? "turso-do-ram" : "do-ram",
          has_url: Boolean(this.env?.TURSO_DATABASE_URL),
          has_token: Boolean(this.env?.TURSO_AUTH_TOKEN),
          turso_error: this._tursoError || undefined,
          chat_online: this._chatClients.size,
          servers: mp.SERVERS.length,
          version: "r87",
        });
      }

      if (pathLower === "/api/live-sync" && request.method === "GET") {
        const payload = admin_engine.getLiveSyncPayload(conn, "poll");
        return jsonResponse({ ok: true, ...payload });
      }

      if (pathLower.startsWith("/api/admin/")) {
        const expectedSecret = String(this.env?.ADMIN_SECRET || "").trim();
        if (!expectedSecret) {
          return jsonResponse({ ok: false, error: "ADMIN_SECRET chưa được cấu hình trên Cloudflare Worker" }, 503);
        }
        const providedKey = String(request.headers.get("X-Admin-Key") || "").trim();
        let match = providedKey.length === expectedSecret.length;
        for (let i = 0; i < Math.max(providedKey.length, expectedSecret.length); i++) {
          if ((providedKey.charCodeAt(i) || 0) !== (expectedSecret.charCodeAt(i) || 0)) match = false;
        }
        if (!match) {
          return jsonResponse({ ok: false, error: "Sai mã bảo mật Admin (Unauthorized)" }, 401);
        }

        const conn = nonClosingDb.getConnection();
        const sub = pathLower.slice("/api/admin/".length);
        const body = bodyStr ? JSON.parse(bodyStr) : {};
        const rewardCtx = {
          upsert_player_goods: upsertPlayerGoods,
          check_level_up: checkLevelUp,
          make_hero_row: makeHeroRowAndDict,
        };

        if (sub === "dashboard" && request.method === "GET") {
          const dash = admin_engine.getAdminDashboard(conn, {
            chatOnline: this._chatClients.size,
            dbMode: this._tursoHydrated ? "turso-do-ram" : "do-ram",
            version: "r87",
          });
          dash.chatHistory = (this._chatHistory.world || []).slice(-60);
          return jsonResponse({ ok: true, data: dash });
        }
        if (sub === "system" && request.method === "POST") {
          const saved = admin_engine.saveSystemConfig(conn, body);
          await flushWrites();
          const pushed = this._broadcastLiveUpdate(conn, "system");
          return jsonResponse({ ok: true, systemConfig: saved, pushedOnline: pushed });
        }
        if (sub === "events" && request.method === "POST") {
          const saved = admin_engine.saveAdminEvents(conn, body.events ?? body.list ?? []);
          const active = admin_engine.getActiveTimedActivityOpenInfo(conn);
          await flushWrites();
          const pushed = this._broadcastLiveUpdate(conn, "events");
          return jsonResponse({ ok: true, events: saved, activeTimedActivityOpenInfo: active, pushedOnline: pushed });
        }
        if (sub === "modules" && request.method === "POST") {
          const saved = admin_engine.saveAdminModules(conn, body.modules ?? []);
          await flushWrites();
          const pushed = this._broadcastLiveUpdate(conn, "modules");
          return jsonResponse({ ok: true, modules: saved, pushedOnline: pushed });
        }
        if (sub === "notices" && request.method === "POST") {
          const saved = admin_engine.saveAdminNotices(conn, body.notices ?? body.list ?? []);
          await flushWrites();
          const pushed = this._broadcastLiveUpdate(conn, "notices");
          return jsonResponse({ ok: true, notices: saved, pushedOnline: pushed });
        }
        if (sub === "reward/send" && request.method === "POST") {
          const res = admin_engine.sendRewardMail(conn, body);
          await flushWrites();
          const pushed = this._broadcastLiveUpdate(conn, "reward");
          return jsonResponse({ ok: true, result: res, campaigns: admin_engine.getGlobalRewardCampaigns(conn), pushedOnline: pushed });
        }
        if (sub === "reward/delete" && request.method === "POST") {
          const campaigns = admin_engine.deleteGlobalRewardCampaign(conn, body.id);
          await flushWrites();
          return jsonResponse({ ok: true, campaigns });
        }
        if (sub === "email/send" && request.method === "POST") {
          const res = admin_engine.sendSystemEmail(conn, body);
          await flushWrites();
          const pushed = this._broadcastLiveUpdate(conn, "email");
          return jsonResponse({ ok: true, result: res, pushedOnline: pushed });
        }
        if (sub === "giftcodes" && request.method === "GET") {
          return jsonResponse({ ok: true, giftcodes: admin_engine.getGiftCodes(conn) });
        }
        if (sub === "giftcodes" && request.method === "POST") {
          const saved = admin_engine.saveGiftCodes(conn, body.giftcodes ?? body.list ?? []);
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
        if (sub === "player/ban" && request.method === "POST") {
          const res = admin_engine.setPlayerBan(conn, body);
          await flushWrites();
          return jsonResponse({ ok: true, result: res, players: admin_engine.listRealPlayers(conn, "") });
        }
        if (sub === "player/delete" && request.method === "POST") {
          const res = admin_engine.deletePlayerAdmin(conn, body);
          await flushWrites();
          return jsonResponse({ ok: true, result: res, players: admin_engine.listRealPlayers(conn, "") });
        }
        if (sub === "catalog" && request.method === "GET") {
          const kind = url.searchParams.get("kind") || "all";
          const q = url.searchParams.get("q") || "";
          const lim = Math.min(300, Math.max(20, Number(url.searchParams.get("limit")) || 250));
          return jsonResponse({ ok: true, items: admin_engine.searchCatalog(kind, q, lim) });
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
          if (this._chatHistory.world.length > 60) this._chatHistory.world = this._chatHistory.world.slice(-60);
          const envelope = JSON.stringify({ Code: 0, CommandType: 3, Data: msgData });
          let sent = 0;
          for (const [ws] of this._chatClients.entries()) {
            try { ws.send(envelope); sent++; } catch {}
          }
          return jsonResponse({ ok: true, sentOnline: sent, msg: msgData });
        }
        return jsonResponse({ ok: false, error: `Unknown admin route: ${sub}` }, 404);
      }

      if (
        request.method === "POST" &&
        (pathLower === "/api/rpc" ||
          pathLower === "/client.aspx" ||
          pathLower.endsWith("/client.aspx"))
      ) {
        const { statusCode, data } = handleRpcRequest(nonClosingDb.getConnection(), bodyStr);
        await flushWrites();
        return jsonResponse(data, statusCode, { "X-Inu-Cache": "TURSO-DO-RAM" });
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
        version: "r49",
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

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 200, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const pathLower = url.pathname.toLowerCase();
    const isApi =
      pathLower === "/api/health" ||
      pathLower === "/api/live-sync" ||
      pathLower.startsWith("/api/admin/") ||
      pathLower === "/api/chat" ||
      pathLower === "/chat" ||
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
        const id = env.GAME_DO.idFromName("inuyasha-ram-v26");
        const stub = env.GAME_DO.get(id);
        return stub.fetch(request);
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
      } else if (pathLower === "/sw.js" || pathLower === "/adnim.html" || pathLower === "/manifest.json") {
        headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
      }
      return new Response(assetRes.body, { status: assetRes.status, headers });
    }

    return new Response("Not Found", { status: 404, headers: corsHeaders() });
  },
};
