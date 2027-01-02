#!/usr/bin/env node
/**
 * InuYasha Web Standalone Node.js Backend & Static Server
 * Uses ONLY Node.js built-in modules (node:http, node:fs, node:path, node:os, node:sqlite).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import zlib from "node:zlib";
import { execFileSync, execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  NodeSqliteDB,
  TursoHttpClient,
  TursoWriteRecorderConn,
} from "./js_backend/db_adapter.js";
import { setRuntimeEnv, hashPwFastAsync, nowTs, HERO_MODELS, EQUIP_MODELS } from "./js_backend/runtime_env.js";
import {
  initDbSchema,
  createSchemaTables,
  createReadableViews,
  ensureFullPlayerLvRelation,
  buildSlotInfo,
  handleSdkRequest,
  handleSdkTursoRequest,
  handleServerlistRequest,
  handleServerlistTursoRequest,
  extractServerlistCandidates,
  signPeerAccountQuery,
  isValidEmailAddress,
  normalizePhoneVN,
  getPhoneVariants,
  isValidLoginIdentifier,
  findAccountByIdentifier,
  recalcPlayerSlots,
  verifyClusterSsoToken,
} from "./js_backend/server_init_helpers.js";
import {
  _build_leaderboard_rows,
  sort_and_rank_leaderboard_rows,
  _build_remote_formation,
} from "./js_backend/rpc_pvp_social_part1.js";
import { migrateDbIdsToCleanNumeric, migratePlayerIdsToServer15Digit } from "./js_backend/seq_id.js";
import {
  handleRpcRequest,
  extractPlayerLoginCandidates,
  ensureStoryJudgeForClaim,
} from "./js_backend/server_core.js";
import { buildTeamSideFighters } from "./js_backend/rpc_economy_shops.js";
import { buildEnemySidePetsArray } from "./js_backend/bot_players_engine.js";
import * as mp from "./js_backend/multiplayer_store.js";
import * as arenaRules from "./js_backend/pvp_inter_rules.js";
import * as admin_engine from "./js_backend/admin_engine.js";
import { settle_timed_rank_event } from "./js_backend/rpc_events_activities.js";

const settleTimedRankEventHook = (ev, now, c) => settle_timed_rank_event(c, ev, now);
import * as toprank from "./js_backend/toprank_rewards.js";
import * as fairSeason from "./js_backend/fair_season.js";
import * as weekRewards from "./js_backend/week_rewards.js";
import { guildWarDue, openGuildWar } from "./js_backend/rpc_guild_pvp_team.js";
import { settleDueGddhRewards, isGddhSettleDue } from "./js_backend/gddh_rewards.js";
import { flushGddhBoard, gddhBoardMissing, rebuildGddhBoard } from "./js_backend/gddh_board.js";
import * as interSeason from "./js_backend/pvp_inter_season.js";
import * as pvpTop from "./js_backend/pvp_top_weekly.js";
import * as adminStaff from "./js_backend/admin_staff.js";
import * as giftValues from "./js_backend/gift_values.js";
import * as recruitRuns from "./js_backend/recruit_runs.js";
import * as refundLedger from "./js_backend/refund_ledger.js";
import * as resourceLedger from "./js_backend/resource_ledger.js";
import * as playerHistory from "./js_backend/player_history.js";
import * as accessLog from "./js_backend/access_log.js";
import { clientIpStats, getTrustedClientIp } from "./js_backend/client_ip.js";
import { overLimit, sendsOtp } from "./js_backend/auth_rate.js";
import * as errorLog from "./js_backend/error_log.js";
import { installConsoleJournal } from "./js_backend/console_journal.js";
import * as runState from "./js_backend/run_state.js";
import * as qaAccounts from "./js_backend/qa_accounts.js";
import * as xxbzShadow from "./js_backend/xxbz_shadow.js";
import * as pvpJudge from "./js_backend/pvp_judge.js";
import { ensureBddJudgeForClaim } from "./js_backend/rpc_pve_dungeons_part1.js";
import { ensureEliteJudgeForClaim } from "./js_backend/rpc_economy_shops.js";
import { pipeline } from "node:stream/promises";

function getRequestDeviceId(req, rpcInput) {
  try {
    let dev = "";
    if (rpcInput && typeof rpcInput === "object" && rpcInput.DeviceId) {
      dev = rpcInput.DeviceId;
    } else if (typeof rpcInput === "string" && rpcInput.trimStart().startsWith("{")) {
      try {
        const parsed = JSON.parse(rpcInput);
        if (parsed?.DeviceId) dev = parsed.DeviceId;
      } catch {}
    }
    if (!dev && req) {
      try {
        const u = new URL(req.url || "/", "http://x");
        dev = u.searchParams.get("_dev") || "";
      } catch {}
    }
    if (!dev && req?.headers) {
      dev = req.headers["x-inu-device"] || "";
    }
    return accessLog.sanitizeDeviceId(dev);
  } catch {
    return "";
  }
}

function isTrackedPlayer(pid) {
  return Boolean(pid) && !mp.isBotPlayerId(pid) && !mp.isQaPlayerId(pid);
}

// Ghi lịch sử các thao tác admin thành công (không GET, bỏ khóa nhạy cảm)
function recordAdminHistory(method, sub, body, resp) {
  try {
    if (method === "GET" || !resp || resp.status >= 400 || !resp.data?.ok) return;
    const s = String(sub || "");
    if (!/^(reward\/send|email\/send|rankings\/reward|charges\/|player\/|players\/)/.test(s)) return;
    const b = body && typeof body === "object" ? body : {};
    let pid = "*";
    for (const cand of [b.playerId, b.PlayerId, b.player_id, b.target]) {
      const v = String(cand ?? "").trim();
      if (/^\d{15}$/.test(v)) {
        pid = v;
        break;
      }
    }
    const cleanBody =
      JSON.stringify(b, (k, v) => (/key|token|pass|secret/i.test(k) ? undefined : v)) || "{}";
    playerHistory.recordHistory(pid, {
      c: s.startsWith("charges/") ? "nap" : "qua",
      s: `admin:${s}`,
      n: { body: cleanBody.slice(0, 2000) },
    });
  } catch {
    // bỏ qua
  }
}
import {
  applyServerReset, exportServerReset, importServerReset,
  pendingServerResetGift, previewServerReset, validateServerReset,
} from "./js_backend/server_reset.js";
import {
  EVENT_TABLES_BY_SUB,
  listRewardTables, saveRewardTable, resetRewardTable,
  listRewardSchedules, scheduleRewardTable, cancelRewardSchedule,
  listPhaseRewardTables, savePhaseRewardTable, resetPhaseRewardTable,
  copyPhaseRewards, clearPhaseRewards, listPhaseRewardKeys,
  copyServerRewardOverrides,
} from "./js_backend/event_rewards.js";
import { EVENT_REWARD_TABLES } from "./js_backend/event_reward_defaults.js";
import * as admin_ai from "./js_backend/admin_ai_engine.js";
import { answerGuideQuestion } from "./js_backend/guide_ai.js";
import { collectRawCounts as collectGuideStatsRaw } from "./js_backend/guide_stats.js";
import * as vietqr from "./js_backend/vietqr_engine.js";
import { restoreFirstDoubleUsed, usedDoubleProducts, vipProgressVnd } from "./js_backend/first_charge.js";
import { doublePhaseStart } from "./js_backend/event_rewards.js";
import * as portalApi from "./js_backend/portal_api.js";
import * as playerProgress from "./js_backend/player_progress.js";
import * as playerStatsMod from "./js_backend/player_stats.js";
import * as worldBoss from "./js_backend/world_boss.js";
import * as favorites from "./js_backend/favorites.js";
import * as invite from "./js_backend/invite.js";
import { pollPendingPayments } from "./js_backend/payment_poll.js";
import * as playerProfile from "./js_backend/player_profile.js";
import * as mailOtp from "./js_backend/mail_otp_engine.js";
import {
  PlayerSnapshotCoordinator,
  partitionWritesForSnapshot,
  verifyStatelessSession,
  hydratePlayerSnapshotSync,
  hydrateSingleLegacyPlayerFromTurso,
  ensureSnapshotTableLocal,
  loadSnapshotRuntimeConfig,
  saveSnapshotRuntimeConfig,
} from "./js_backend/player_snapshot_store.js";
import { ClusterLoadBalancer } from "./js_backend/cluster_load_balancer.js";
import { GodDomainWsEngine } from "./js_backend/goddomain_ws_engine.js";
import { DeployHandoffGate } from "./js_backend/deploy_handoff_gate.js";
import { ensureTursoIndexes, loadLocalTursoConfig, pullTursoToSqlite } from "./sync_turso.mjs";

const WEB_ROOT = path.dirname(fileURLToPath(import.meta.url));
import { createNodeLease, defaultNodeId, defaultPriority } from "./js_backend/node_lease.js";
import { proxyHttp, proxyUpgrade, resolveProxyTarget } from "./js_backend/standby_proxy.js";

const APP_VERSION = "r906";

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
    port: Number(process.env.PORT) || 8089,
    db: path.join(WEB_ROOT, "data", "inuyasha.db"),
    explicitDb: false,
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
      opts.port = parseInt(argv[++i], 10) || Number(process.env.PORT) || 8089;
    } else if (arg === "--db" && argv[i + 1]) {
      const rawDb = argv[++i];
      opts.explicitDb = true;
      opts.db = rawDb === ":memory:" ? ":memory:" : path.resolve(rawDb);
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
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, X-Admin-Key, X-Idempotency-Key, If-None-Match",
    "Access-Control-Expose-Headers": "X-Inu-Cache, X-Idempotency-Replayed, ETag",
    "Access-Control-Max-Age": "86400",
  };
}

const staticHotCache = new Map();
const MAX_STATIC_HOT_CACHE = 16;

function getHotStaticEntry(filePath, stat) {
  const key = `${filePath}|${stat.size}|${Math.trunc(stat.mtimeMs)}`;
  const hit = staticHotCache.get(key);
  if (hit) return Promise.resolve(hit);
  return new Promise((resolve, reject) => {
    fs.readFile(filePath, (readErr, raw) => {
      if (readErr) return reject(readErr);
      const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
      zlib.gzip(raw, { level: 1 }, (gzErr, gz) => {
        const entry = {
          etag,
          raw,
          gz: !gzErr && gz && gz.length < raw.length ? gz : null,
        };
        if (staticHotCache.size >= MAX_STATIC_HOT_CACHE) {
          const oldest = staticHotCache.keys().next().value;
          staticHotCache.delete(oldest);
        }
        staticHotCache.set(key, entry);
        resolve(entry);
      });
    });
  });
}

function sendJson(res, data, statusCode = 200, extraHeaders = {}) {
  const raw = Buffer.from(JSON.stringify(data), "utf8");
  const noStoreHeaders = {
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    Pragma: "no-cache",
  };
  const useGzip = Boolean(res._acceptsGzip) && raw.length >= 6144;
  if (!useGzip) {
    if (res.writableEnded) return;
    res.writeHead(statusCode, {
      ...corsHeaders(),
      ...noStoreHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(raw.length),
      ...extraHeaders,
    });
    res.end(raw);
    return;
  }
  // Async gzip level 1 on libuv threadpool: 4-5x less CPU than level 5 on Render 0.1 vCPU
  // while still compressing JSON payloads ~75-85%, preventing Linux CFS throttling stalls.
  zlib.gzip(raw, { level: 1 }, (err, compressed) => {
    if (res.writableEnded) return;
    const body = !err && compressed && compressed.length < raw.length ? compressed : raw;
    const isGz = body === compressed;
    res.writeHead(statusCode, {
      ...corsHeaders(),
      ...noStoreHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": String(body.length),
      ...(isGz ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
      ...extraHeaders,
    });
    res.end(body);
  });
}

// Minimal RFC 6455 WebSocket helper (zero npm dependencies)
function wsEncodeTextFrame(text) {
  const payload = Buffer.from(String(text), "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function wsEncodePongFrame(payload) {
  const p = payload && payload.length < 126 ? payload : Buffer.alloc(0);
  return Buffer.concat([Buffer.from([0x8a, p.length]), p]);
}

function wsDecodeFrames(buf) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buf.length) {
    const b0 = buf[offset];
    const b1 = buf[offset + 1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let pos = offset + 2;
    if (len === 126) {
      if (pos + 2 > buf.length) break;
      len = buf.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buf.length) break;
      len = Number(buf.readBigUInt64BE(pos));
      pos += 8;
    }
    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + len > buf.length) break;
    let payload = buf.subarray(pos + maskLen, pos + maskLen + len);
    if (masked) {
      const mask = buf.subarray(pos, pos + 4);
      const unmasked = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
      payload = unmasked;
    }
    frames.push({ opcode, payload });
    offset = pos + maskLen + len;
  }
  return { frames, remaining: buf.subarray(offset) };
}

function pruneChatHistory(hist) {
  const out = {
    world: Array.isArray(hist?.world) ? hist.world.slice(-60) : [],
    guild: {},
    private: {},
  };
  if (hist?.guild && typeof hist.guild === "object") {
    const guildEntries = Object.entries(hist.guild)
      .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
      .slice(-200);
    for (const [k, arr] of guildEntries) {
      out.guild[k] = arr.slice(-30);
    }
  }
  if (hist?.private && typeof hist.private === "object") {
    const privEntries = Object.entries(hist.private)
      .filter(([, arr]) => Array.isArray(arr) && arr.length > 0)
      .slice(-300);
    for (const [k, arr] of privEntries) {
      out.private[k] = arr.slice(-30);
    }
  }
  return out;
}

const CHAT_ZERO_UUID = "00000000-0000-0000-0000-000000000000";
const CHAT_MD5_SECRET = "7DE9DAA1-E87C-FF51-BCE3-15946DBE9462";
let _lastChatHistorySaveAt = 0;

function normalizeGuildChannelId(raw) {
  const s = String(raw || "").trim();
  if (!s || s === "0" || s === CHAT_ZERO_UUID) return "";
  return s;
}

function normalizeChatMsgData(raw) {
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
    From: { Id: fromId, Name: fromName, UnionId: unionId, Lv: lv, Vip: vip, ExtraMsg: extraMsg },
    ...(toPlayerId ? { To: { Id: toPlayerId, Name: String(d.To?.Name || "") } } : {}),
    FromId: fromId,
    FromName: fromName,
    ToPlayerId: toPlayerId,
    UnionId: unionId,
    ExtraMsg: extraMsg,
    Time: msgTime,
  };
}

function readBody(req, maxBytes = 2 * 1024 * 1024, destroyOnLimit = true) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let aborted = false;
    req.on("data", (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        chunks.length = 0;
        reject(Object.assign(new Error(`Payload too large (>${maxBytes} bytes)`), { status: 413 }));
        if (destroyOnLimit) {
          try { req.destroy(); } catch {}
        }
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!aborted) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", (err) => {
      if (!aborted) reject(err);
    });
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

const INDEX_HTML_STAT_TTL_MS = 2000;
const indexHtmlCache = {
  filePath: "",
  buf: null,
  mtimeMs: 0,
  size: 0,
  checkedAtMs: 0,
  inflight: null,
};

function buildInjectedIndexHtmlBuffer(content) {
  const injectScript = "<script>window.__INU_BACKEND__ = true;</script>";
  const headIdx = content.toLowerCase().indexOf("<head>");
  const injected =
    headIdx >= 0
      ? content.slice(0, headIdx + 6) + injectScript + content.slice(headIdx + 6)
      : injectScript + content;
  return Buffer.from(injected, "utf8");
}

async function getInjectedIndexHtmlBuffer(filePath) {
  const nowMs = Date.now();
  if (
    indexHtmlCache.buf &&
    indexHtmlCache.filePath === filePath &&
    nowMs - indexHtmlCache.checkedAtMs < INDEX_HTML_STAT_TTL_MS
  ) {
    return indexHtmlCache.buf;
  }
  if (indexHtmlCache.inflight) {
    return await indexHtmlCache.inflight;
  }
  indexHtmlCache.inflight = (async () => {
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.isDirectory()) return null;
      if (
        indexHtmlCache.buf &&
        indexHtmlCache.filePath === filePath &&
        indexHtmlCache.mtimeMs === stat.mtimeMs &&
        indexHtmlCache.size === stat.size
      ) {
        indexHtmlCache.checkedAtMs = Date.now();
        return indexHtmlCache.buf;
      }
      const content = await fs.promises.readFile(filePath, "utf8");
      const buf = buildInjectedIndexHtmlBuffer(content);
      indexHtmlCache.filePath = filePath;
      indexHtmlCache.buf = buf;
      indexHtmlCache.mtimeMs = stat.mtimeMs;
      indexHtmlCache.size = stat.size;
      indexHtmlCache.checkedAtMs = Date.now();
      return buf;
    } catch {
      return null;
    } finally {
      indexHtmlCache.inflight = null;
    }
  })();
  return await indexHtmlCache.inflight;
}

export function tursoWriteDedupeKey(w) {
  if (!w || typeof w.sql !== "string") return null;
  const norm = w.sql.replace(/\s+/g, " ").trim();
  const p = Array.isArray(w.params) ? w.params : [];
  // Full-row overwrite of player_feature_state (3-param OR 2-param with literal feature)
  const pfsIns3 = norm.match(
    /^(INSERT\s+OR\s+REPLACE\s+INTO|INSERT\s+INTO)\s+player_feature_state\s*\(\s*player_id\s*,\s*feature\s*,\s*data_json\s*\)\s+VALUES\s*\(\s*\?\s*,\s*\?\s*,\s*\?\s*\)(?:\s+(ON\s+CONFLICT\s*\(\s*player_id\s*,\s*feature\s*\)\s+DO\s+UPDATE\s+SET\s+data_json\s*=\s*excluded\.data_json))?$/i
  );
  if (pfsIns3 && p.length >= 3) {
    return {
      table: "player_feature_state",
      key: `pfs:${p[0]}:${p[1]}`,
      op: "insert",
      isUpsert: /^INSERT\s+OR\s+REPLACE/i.test(pfsIns3[1]) || Boolean(pfsIns3[2]),
      valIdx: 2,
    };
  }
  const pfsLitIns = norm.match(
    /^(INSERT\s+OR\s+REPLACE\s+INTO|INSERT\s+INTO)\s+player_feature_state\s*\(\s*player_id\s*,\s*feature\s*,\s*data_json\s*\)\s+VALUES\s*\(\s*\?\s*,\s*'([^']+)'\s*,\s*\?\s*\)(?:\s+(ON\s+CONFLICT\s*\(\s*player_id\s*,\s*feature\s*\)\s+DO\s+UPDATE\s+SET\s+data_json\s*=\s*excluded\.data_json))?$/i
  );
  if (pfsLitIns && p.length >= 2) {
    return {
      table: "player_feature_state",
      key: `pfs:${p[0]}:${pfsLitIns[2]}`,
      op: "insert",
      isUpsert: /^INSERT\s+OR\s+REPLACE/i.test(pfsLitIns[1]) || Boolean(pfsLitIns[3]),
      valIdx: 1,
    };
  }
  if (
    /^UPDATE\s+player_feature_state\s+SET\s+data_json\s*=\s*\?\s+WHERE\s+player_id\s*=\s*\?\s+AND\s+feature\s*=\s*\?$/i.test(norm) &&
    p.length >= 3
  ) {
    return { table: "player_feature_state", key: `pfs:${p[1]}:${p[2]}`, op: "update", valIdx: 0 };
  }
  const pfsLitUpd = norm.match(
    /^UPDATE\s+player_feature_state\s+SET\s+data_json\s*=\s*\?\s+WHERE\s+player_id\s*=\s*\?\s+AND\s+feature\s*=\s*'([^']+)'$/i
  );
  if (pfsLitUpd && p.length >= 2) {
    return { table: "player_feature_state", key: `pfs:${p[1]}:${pfsLitUpd[1]}`, op: "update", valIdx: 0 };
  }
  // Full-row overwrite of player_slots metrics/equipment by (player_id, slot_id)
  if (
    /^UPDATE\s+player_slots\s+SET\b/i.test(norm) &&
    /\bWHERE\s+player_id\s*=\s*\?\s+AND\s+slot_id\s*=\s*\?$/i.test(norm) &&
    !/[+-]\s*\?/.test(norm) &&
    p.length >= 2
  ) {
    return { table: "player_slots", key: `ps:${norm}:${p[p.length - 2]}:${p[p.length - 1]}`, op: "update" };
  }
  // Absolute-value UPDATE / full-row INSERT / UPSERT of player_goods (parameterized or literal category)
  if (
    /^UPDATE\s+player_goods\s+SET\s+num\s*=\s*\?\s+WHERE\s+player_id\s*=\s*\?\s+AND\s+category\s*=\s*\?\s+AND\s+goods_model_id\s*=\s*\?$/i.test(norm) &&
    p.length >= 4
  ) {
    return { table: "player_goods", key: `pg:${p[1]}:${p[2]}:${p[3]}`, op: "update", valIdx: 0 };
  }
  const pgLitUpd = norm.match(
    /^UPDATE\s+player_goods\s+SET\s+num\s*=\s*\?\s+WHERE\s+player_id\s*=\s*\?\s+AND\s+category\s*=\s*'([^']+)'\s+AND\s+goods_model_id\s*=\s*\?$/i
  );
  if (pgLitUpd && p.length >= 3) {
    return { table: "player_goods", key: `pg:${p[1]}:${pgLitUpd[1]}:${p[2]}`, op: "update", valIdx: 0 };
  }
  const pgIns5 = norm.match(
    /^(INSERT\s+OR\s+REPLACE\s+INTO|INSERT\s+INTO)\s+player_goods\s*\(\s*player_id\s*,\s*id\s*,\s*category\s*,\s*goods_model_id\s*,\s*num\s*\)\s+VALUES\s*\(\s*\?\s*,\s*\?\s*,\s*\?\s*,\s*\?\s*,\s*\?\s*\)(?:\s+(ON\s+CONFLICT\s*\(\s*player_id\s*,\s*category\s*,\s*goods_model_id\s*\)\s+DO\s+UPDATE\s+SET\s+num\s*=\s*excluded\.num))?$/i
  );
  if (pgIns5 && p.length >= 5) {
    return {
      table: "player_goods",
      key: `pg:${p[0]}:${p[2]}:${p[3]}`,
      op: "insert",
      isUpsert: /^INSERT\s+OR\s+REPLACE/i.test(pgIns5[1]) || Boolean(pgIns5[2]),
      valIdx: 4,
    };
  }
  const pgLitIns = norm.match(
    /^(INSERT\s+OR\s+REPLACE\s+INTO|INSERT\s+INTO)\s+player_goods\s*\(\s*player_id\s*,\s*id\s*,\s*category\s*,\s*goods_model_id\s*,\s*num\s*\)\s+VALUES\s*\(\s*\?\s*,\s*\?\s*,\s*'([^']+)'\s*,\s*\?\s*,\s*\?\s*\)(?:\s+(ON\s+CONFLICT\s*\(\s*player_id\s*,\s*category\s*,\s*goods_model_id\s*\)\s+DO\s+UPDATE\s+SET\s+num\s*=\s*excluded\.num))?$/i
  );
  if (pgLitIns && p.length >= 4) {
    return {
      table: "player_goods",
      key: `pg:${p[0]}:${pgLitIns[2]}:${p[2]}`,
      op: "insert",
      isUpsert: /^INSERT\s+OR\s+REPLACE/i.test(pgLitIns[1]) || Boolean(pgLitIns[3]),
      valIdx: 3,
    };
  }
  // Absolute-value UPDATE of player_battle_nodes by exact SQL template & PK
  if (
    /^UPDATE\s+player_battle_nodes\s+SET\b/i.test(norm) &&
    !/[+-]\s*\?/i.test(norm) &&
    p.length >= 3
  ) {
    if (/\bWHERE\s+player_id\s*=\s*\?\s+AND\s+mode\s*=\s*\?\s+AND\s+chapter_id\s*=\s*\?\s+AND\s+node_id\s*=\s*\?$/i.test(norm) && p.length >= 4) {
      return { table: "player_battle_nodes", key: `pbn:${norm}:${p[p.length - 4]}:${p[p.length - 3]}:${p[p.length - 2]}:${p[p.length - 1]}`, op: "update" };
    }
    const pbnLit = norm.match(/\bWHERE\s+player_id\s*=\s*\?\s+AND\s+mode\s*=\s*'([^']+)'\s+AND\s+chapter_id\s*=\s*\?\s+AND\s+node_id\s*=\s*\?$/i);
    if (pbnLit) {
      return { table: "player_battle_nodes", key: `pbn:${norm}:${p[p.length - 3]}:${pbnLit[1]}:${p[p.length - 2]}:${p[p.length - 1]}`, op: "update" };
    }
  }
  // Absolute-value UPDATE of players by exact SQL template & player_id (no +/-/COALESCE/MAX)
  if (
    /^UPDATE\s+players\s+SET\b/i.test(norm) &&
    /\bWHERE\s+player_id\s*=\s*\?$/i.test(norm) &&
    !/[+-]\s*\?|COALESCE|MAX\(/i.test(norm) &&
    p.length >= 1
  ) {
    return { table: "players", key: `pl:${norm}:${p[p.length - 1]}`, op: "update" };
  }
  // Absolute-value UPDATE of player_chapters by exact SQL template & (player_id, chapter_id)
  if (
    /^UPDATE\s+player_chapters\s+SET\b/i.test(norm) &&
    /\bWHERE\s+player_id\s*=\s*\?\s+AND\s+chapter_id\s*=\s*\?$/i.test(norm) &&
    !/[+-]\s*\?/i.test(norm) &&
    p.length >= 2
  ) {
    return { table: "player_chapters", key: `pc:${norm}:${p[p.length - 2]}:${p[p.length - 1]}`, op: "update" };
  }
  // Absolute-value UPDATE of player_heroes / player_equips / player_treasures by id
  if (
    /^UPDATE\s+(player_heroes|player_equips|player_treasures)\s+SET\b/i.test(norm) &&
    !/[+-]\s*\?/i.test(norm) &&
    p.length >= 1
  ) {
    const tbl = RegExp.$1.toLowerCase();
    if (/\bWHERE\s+id\s*=\s*\?(?:\s+AND\s+player_id\s*=\s*\?)?$/i.test(norm)) {
      const idIdx = /\bAND\s+player_id\s*=\s*\?$/i.test(norm) ? p.length - 2 : p.length - 1;
      return { table: tbl, key: `${tbl}:${norm}:${p[idIdx]}`, op: "update" };
    }
    if (/\bWHERE\s+player_id\s*=\s*\?\s+AND\s+id\s*=\s*\?$/i.test(norm) && p.length >= 2) {
      return { table: tbl, key: `${tbl}:${norm}:${p[p.length - 1]}`, op: "update" };
    }
  }
  return null;
}

export function compactTursoBatch(items) {
  if (!Array.isArray(items) || items.length <= 1) return items || [];
  const out = [];
  // key -> { idx, info } in `out`; invalidated if any DELETE/unknown barrier touches that table
  const lastEntryByKey = new Map();
  const keysByTable = new Map();

  const clearTable = (tbl) => {
    const set = keysByTable.get(tbl);
    if (!set) return;
    for (const k of set) lastEntryByKey.delete(k);
    set.clear();
  };

  for (const w of items) {
    const info = tursoWriteDedupeKey(w);
    if (info) {
      const prev = lastEntryByKey.get(info.key);
      if (prev !== undefined) {
        if (
          prev.info.op === "insert" &&
          info.op === "update" &&
          prev.info.valIdx !== undefined &&
          info.valIdx !== undefined
        ) {
          const prevStmt = out[prev.idx];
          const nextParams = Array.isArray(prevStmt?.params) ? [...prevStmt.params] : [];
          const newVal = Array.isArray(w?.params) ? w.params[info.valIdx] : undefined;
          if (newVal !== undefined) {
            nextParams[prev.info.valIdx] = newVal;
          }
          const merged = { sql: prevStmt.sql, params: nextParams };
          const maxRetry = Math.max(prevStmt?._retryCount || 0, w?._retryCount || 0);
          if (maxRetry > 0) merged._retryCount = maxRetry;
          out[prev.idx] = merged;
          continue;
        }
        if (prev.info.op === "update" && info.op === "insert" && !info.isUpsert) {
          clearTable(info.table);
          out.push(w);
          continue;
        }
        out[prev.idx] = null; // superseded by newer identical-key full overwrite / upsert
      }
      const idx = out.length;
      out.push(w);
      lastEntryByKey.set(info.key, { idx, info });
      let tSet = keysByTable.get(info.table);
      if (!tSet) {
        tSet = new Set();
        keysByTable.set(info.table, tSet);
      }
      tSet.add(info.key);
    } else {
      const sqlLower = String(w?.sql || "").toLowerCase();
      for (const tbl of ["player_feature_state", "player_slots", "player_goods", "players", "player_heroes", "player_equips", "player_treasures", "player_chapters", "player_battle_nodes"]) {
        if (sqlLower.includes(tbl)) clearTable(tbl);
      }
      out.push(w);
    }
  }
  return out.filter(Boolean);
}

function isServerOnlyPath(lowerPath) {
  if (lowerPath.includes("%2e%2e") || lowerPath.includes("\\")) return true;

  const segments = lowerPath.split("/").filter(Boolean);
  if (segments.some((segment) => segment.startsWith("."))) return true;
  if ([
    "js_backend", "scripts", "node_modules", "native_apps", "native_cpp",
    "docs", "functions", "dist_native", ".agent_tasks", ".git", ".github",
    "data", "__pycache__", "undefined",
  ].includes(segments[0])) return true;

  if (segments.length !== 1) return false;
  const rootFile = segments[0];
  if (rootFile === "sw.js" || rootFile === "manifest.json") return false;
  if (
    ["package.json", "package-lock.json", "wrangler.toml", "_headers"].includes(rootFile)
    || rootFile.startsWith("inuyasha_game.db")
  ) return true;
  return [
    ".js", ".mjs", ".cjs", ".py", ".toml", ".md", ".db", ".sqlite",
    ".key", ".env", ".lock", ".xlsx", ".xapk", ".log", ".txt",
  ].some((extension) => rootFile.endsWith(extension));
}

async function handleStatic(req, res, urlPath) {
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

  if (cleanPath === "/huong-dan" || cleanPath === "/huong-dan/") {
    cleanPath = "/huong-dan/index.html";
  }
  if (cleanPath === "/dua-top" || cleanPath === "/dua-top/") {
    cleanPath = "/dua-top/index.html";
  }
  if (cleanPath === "/dieu-khoan" || cleanPath === "/dieu-khoan/") {
    cleanPath = "/dieu-khoan/index.html";
  }

  const isMobileConfig = cleanPath.toLowerCase() === "/inuyasha.mobileconfig"
    || cleanPath.toLowerCase() === "/public/inuyasha.mobileconfig";
  if (isMobileConfig) {
    cleanPath = "/public/inuyasha.mobileconfig";
  }

  if (isServerOnlyPath(cleanPath.toLowerCase())) {
    res.writeHead(404, corsHeaders());
    res.end("File Not Found");
    return;
  }

  const filePath = path.resolve(WEB_ROOT, cleanPath.replace(/^\/+/, ""));
  const rel = path.relative(WEB_ROOT, filePath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    res.writeHead(404, corsHeaders());
    res.end("File Not Found");
    return;
  }

  if (cleanPath.toLowerCase() === "/index.html") {
    const buf = await getInjectedIndexHtmlBuffer(filePath);
    if (!buf) {
      res.writeHead(404, corsHeaders());
      res.end("File Not Found");
      return;
    }
    res.writeHead(200, {
      ...corsHeaders(),
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": String(buf.length),
      "Cache-Control": "no-store",
    });
    res.end(buf);
    return;
  }

  if (!fs.existsSync(filePath)) {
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

  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const inm = String(req.headers["if-none-match"] || "").trim();
  if (inm && inm === etag && !isMobileConfig && ext !== ".html" && ext !== ".htm") {
    res.writeHead(304, {
      ...corsHeaders(),
      ETag: etag,
      "Cache-Control": "no-cache",
    });
    res.end();
    return;
  }

  const isHotCacheable =
    (ext === ".json" || ext === ".lua" || ext === ".js") &&
    stat.size > 0 &&
    stat.size <= 4 * 1024 * 1024;
  if (isHotCacheable) {
    try {
      const entry = await getHotStaticEntry(filePath, stat);
      const useGz = Boolean(res._acceptsGzip) && Boolean(entry.gz);
      const body = useGz ? entry.gz : entry.raw;
      res.writeHead(200, {
        ...corsHeaders(),
        "Content-Type": mime,
        "Content-Length": String(body.length),
        ETag: entry.etag,
        "Cache-Control": "no-cache",
        ...(useGz ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" } : {}),
      });
      res.end(body);
      return;
    } catch {
      // fall through to stream
    }
  }

  res.writeHead(200, {
    ...corsHeaders(),
    "Content-Type": mime,
    "Content-Length": String(stat.size),
    "Accept-Ranges": "bytes",
    ETag: etag,
    ...(isMobileConfig
      ? {
          "Content-Disposition": 'attachment; filename="InuYasha.mobileconfig"',
          "Cache-Control": "no-cache",
        }
      : ext === ".html" || ext === ".htm"
      ? { "Cache-Control": "no-cache, no-store, must-revalidate" }
      : {}),
  });
  fs.createReadStream(filePath).pipe(res);
}

async function main() {
  installConsoleJournal();
  const opts = parseCliArgs(process.argv.slice(2));
  setRuntimeEnv(process.env);
  const localCfgPre = !opts.noTurso ? loadLocalTursoConfig(WEB_ROOT) : {};
  const hasTursoPre = Boolean(
    !opts.noTurso &&
    String(process.env.TURSO_DATABASE_URL || localCfgPre.url || "").trim() &&
    String(process.env.TURSO_AUTH_TOKEN || localCfgPre.token || "").trim()
  );

  // When running with Turso Cloud (and neither --db nor --init-only was explicitly requested),
  // keep runtime SQLite purely in RAM (:memory:) so pulled snapshots and RPC writes avoid disk/WAL I/O.
  if (hasTursoPre && !opts.explicitDb && !opts.initOnly) {
    opts.db = ":memory:";
  }

  if (opts.db !== ":memory:") {
    fs.mkdirSync(path.dirname(opts.db), { recursive: true });
  }
  const db = new NodeSqliteDB(opts.db);
  const initConn = db.getConnection();
  try {
    initDbSchema(initConn, { skipSeed: hasTursoPre });
    if (!hasTursoPre) {
      migrateDbIdsToCleanNumeric(initConn);
      migratePlayerIdsToServer15Digit(initConn);
    }
    createReadableViews(initConn);
    initConn.commit();
  } finally {
    initConn.close();
  }

  let turso = null;
  let tursoHydrated = false;
  let nodeLease = null;
  let leaseStandby = false;
  let leasePaused = false; // mất kết nối kho dữ liệu: ngừng phục vụ và ngừng ghi, giữ nguyên bộ nhớ
  let leasePauseSeq = 0; // số lần tạm dừng, để lần phục hồi cũ không mở lại máy chủ khi đã mất kết nối thêm lần nữa
  let tursoHydratedAtMs = 0;
  let tursoLastError = null;
  let tursoReadsBlocked = false;
  let tursoRehydrateInFlight = false;
  let tursoRehydrateTimer = null;
  let tursoRehydrateAttempts = 0;
  let shuttingDown = false;
  let resetting = false;
  let resetBusy = "";
  let resetBusySince = 0;
  let shutdownAcceptingWrites = true;
  let shutdownPromise = null;
  let inFlightOps = 0;
  const inFlightWaiters = [];
  function beginInFlightOp() {
    inFlightOps++;
  }
  function endInFlightOp() {
    if (inFlightOps > 0) inFlightOps--;
    if (inFlightOps === 0 && inFlightWaiters.length > 0) {
      while (inFlightWaiters.length > 0) {
        const resolve = inFlightWaiters.shift();
        if (typeof resolve === "function") resolve();
      }
    }
  }
  function waitForInFlightOps(timeoutMs = 5000) {
    if (inFlightOps <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      let timer = null;
      const done = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        resolve();
      };
      inFlightWaiters.push(done);
      timer = setTimeout(() => {
        const idx = inFlightWaiters.indexOf(done);
        if (idx >= 0) inFlightWaiters.splice(idx, 1);
        done();
      }, timeoutMs);
      if (typeof timer.unref === "function") timer.unref();
    });
  }
  const chatClients = new Map();
  // Báo tin riêng cho vài người đang mở game (mã tính năng 830x: đội Thành Trên Mây)
  let pushSeq = 0; // mã riêng từng tin, bản web bỏ tin trùng
  globalThis.__INU_PUSH__ = {
    online(pid) {
      const targetId = String(pid || "");
      for (const meta of chatClients.values()) {
        if (meta?.authenticated && String(meta?.playerId || "") === targetId) return true;
      }
      return false;
    },
    send(ids, moduleId, message = "") {
      if (!Array.isArray(ids) || ids.length === 0) return;
      const idSet = new Set(ids.map(String));
      const payload = wsEncodeTextFrame(JSON.stringify({ Code: 0, CommandType: 3, Data: { MsgId: `push-${Date.now()}-${++pushSeq}`, ChannelType: 4, Message: JSON.stringify({ Module: String(moduleId), Message: message }) } }));
      setTimeout(() => {
        // chờ dữ liệu ghi xong rồi mới báo
        for (const [sock, meta] of chatClients.entries()) {
          if (!meta?.authenticated || !meta?.playerId || !idSet.has(String(meta.playerId))) continue;
          try {
            if (sock && !sock.destroyed && sock.writable) {
              sock.write(payload);
            }
          } catch {
            chatClients.delete(sock);
          }
        }
      }, 80);
    }
  };
  // Hoisted above PlayerSnapshotCoordinator / tryHydrateFromTurso so startup hydration never hits TDZ
  const metricsHistory = [];
  let godDomainWs = null;
  let chatHistory = { world: [], guild: {}, private: {} };
  const playerLastSeenMap = new Map();
  const playerWsClosedMap = new Map();

  function markPlayerActivity(pid, ts = Math.floor(Date.now() / 1000)) {
    const id = String(pid || "").trim();
    if (!id || mp.isBotPlayerId(id) || mp.isQaPlayerId(id)) return;
    playerLastSeenMap.set(id, Math.max(playerLastSeenMap.get(id) || 0, ts));
  }

  function markPlayerWsDisconnect(pid) {
    const id = String(pid || "").trim();
    if (!id || mp.isBotPlayerId(id) || mp.isQaPlayerId(id)) return;
    const ts = Math.floor(Date.now() / 1000);
    playerLastSeenMap.set(id, ts);
    playerWsClosedMap.set(id, ts);
  }

  // Số kết nối chat không tính tài khoản QA ẩn.
  function realChatClientCount() {
    let n = 0;
    for (const meta of chatClients.values()) if (!mp.isQaPlayerId(meta?.playerId)) n += 1;
    return n;
  }

  function buildAdminPresenceSnapshot() {
    const nowSec = Math.floor(Date.now() / 1000);
    const onlinePlayerIds = new Set();
    for (const [sock, meta] of chatClients.entries()) {
      const lastRx = Number(meta?.lastRxAt || meta?.connectedAt || 0);
      if (!sock || sock.destroyed || !sock.writable || (lastRx > 0 && nowSec - lastRx > 120)) {
        chatClients.delete(sock);
        if (meta?.playerId) markPlayerWsDisconnect(meta.playerId);
        try { sock?.destroy(); } catch {}
        continue;
      }
      const pid = String(meta?.playerId || "").trim();
      if (pid && !mp.isBotPlayerId(pid) && !mp.isQaPlayerId(pid)) {
        onlinePlayerIds.add(pid);
        markPlayerActivity(pid, nowSec);
      }
    }
    for (const [pid, lastRpcTs] of playerLastSeenMap.entries()) {
      if (onlinePlayerIds.has(pid)) continue;
      const closedTs = playerWsClosedMap.get(pid) || 0;
      if (lastRpcTs > closedTs && nowSec - lastRpcTs <= 150) {
        onlinePlayerIds.add(pid);
      }
    }
    return { onlinePlayerIds, lastSeenMap: playerLastSeenMap, nowSec };
  }

  function isTursoQuotaBlockedError(msg) {
    const s = String(msg || "").toLowerCase();
    return (
      s.includes("reads are blocked") ||
      s.includes("read operations are forbidden") ||
      s.includes("upgrade your plan") ||
      s.includes("quota")
    );
  }

  function scheduleNextTursoHydrateRetry() {
    if (!turso || tursoHydrated || shuttingDown) return;
    if (tursoRehydrateTimer) {
      clearTimeout(tursoRehydrateTimer);
      tursoRehydrateTimer = null;
    }
    // Back off to 5 minutes when Turso plan quota blocks reads (avoid hammering Turso);
    // otherwise exponential backoff 10s -> 20s -> 40s -> 80s -> 120s.
    const delayMs = tursoReadsBlocked
      ? 300_000
      : Math.min(120_000, 10_000 * Math.pow(2, Math.min(4, tursoRehydrateAttempts)));
    tursoRehydrateTimer = setTimeout(() => {
      tursoRehydrateTimer = null;
      void tryHydrateFromTurso("bg-retry");
    }, delayMs);
    if (typeof tursoRehydrateTimer.unref === "function") tursoRehydrateTimer.unref();
  }

  function warmRuntimeCachesFromDb(conn) {
    // Invalidate all RAM global read caches so any early request served before
    // Turso hydration finished can NEVER keep DEFAULT_SYSTEM_CONFIG / empty events pinned.
    mp.invalidateGlobalStateCache();
    try {
      const liveSys = admin_engine.getSystemConfig(conn);
      admin_engine.getActiveTimedActivityOpenInfo(conn);
      admin_engine.getEffectiveModulesInfo(conn);
      admin_engine.bumpLiveSyncVersion();
      console.log(
        `[InuYasha Web JS] Loaded live SystemConfig (unlimitedMode=${Boolean(liveSys.unlimitedMode)}, redRecruit=${Boolean(liveSys.redRecruitEnabled)}, maint=${Boolean(liveSys.maintenanceMode)})`
      );
    } catch (cfgErr) {
      console.warn("[InuYasha Web JS] Warm admin cache warning:", cfgErr?.message || cfgErr);
    }
    try {
      chatHistory = pruneChatHistory(mp.loadChatHistory(conn));
    } catch {
      chatHistory = { world: [], guild: {}, private: {} };
    }
  }

  let snapshotStore = null;
  let deployGate = null;
  let clusterBalancer = null;
  let tursoWriteLockTail = Promise.resolve();
  function withTursoWriteLock(fn) {
    const run = tursoWriteLockTail.then(fn, fn);
    tursoWriteLockTail = run.catch(() => {});
    return run;
  }

  async function tryHydrateFromTurso(label = "startup") {
    if (!turso || tursoHydrated || tursoRehydrateInFlight || leaseStandby) return tursoHydrated;
    tursoRehydrateInFlight = true;
    try {
      const synced = await pullTursoToSqlite(db, turso, { snapshotStore });
      const totalRows = Object.values(synced).reduce((a, b) => a + b, 0);
      tursoHydrated = true;
      tursoHydratedAtMs = Date.now();
      tursoReadsBlocked = false;
      snapshotStore?.ensureTimer();
      if (turso && snapshotStore && snapshotStore.isEnabled() && !deployGate) {
        deployGate = new DeployHandoffGate({ turso, nodeId: snapshotStore.nodeId });
        void deployGate.start();
      }
      tursoRehydrateAttempts = 0;
      tursoLastError = null;
      if (tursoRehydrateTimer) {
        clearTimeout(tursoRehydrateTimer);
        tursoRehydrateTimer = null;
      }
      console.log(`[InuYasha Web JS] Pulled ${totalRows} rows from Turso (${label}) into ${opts.db} (keyset O(N))`);
      // Ensure secondary indexes exist directly on Turso Cloud so UPDATE/DELETE never do full-table scans.
      try {
        await ensureTursoIndexes(turso);
      } catch (idxErr) {
        console.warn("[InuYasha Web JS] Ensure Turso indexes warning:", idxErr?.message || idxErr);
      }
      if (shuttingDown) return false;
      const postConn = db.getConnection();
      try {
        // Static config table, local DDL, & views stay strictly in local RAM SQLite
        // (0 redundant Turso DDL writes per boot; Turso indexes are already verified above).
        createSchemaTables(postConn);
        ensureSnapshotTableLocal(postConn);
        ensureFullPlayerLvRelation(postConn);
        createReadableViews(postConn);
        warmRuntimeCachesFromDb(postConn);
        const _postHydrateWarm = setTimeout(() => {
          if (typeof triggerCrossClusterWarmup === "function") void triggerCrossClusterWarmup();
        }, 3000);
        if (typeof _postHydrateWarm.unref === "function") _postHydrateWarm.unref();
        const rec = new TursoWriteRecorderConn(postConn);
        initDbSchema(rec, { skipDdl: true, skipLvRelation: true });
        const nowSec = Math.floor(Date.now() / 1000);
        const hasExpiredSess = postConn.execute("SELECT 1 FROM sessions WHERE expires_at < ? LIMIT 1", [nowSec]).fetchone();
        if (hasExpiredSess) {
          if (snapshotStore && snapshotStore.isEnabled()) {
            postConn.execute("DELETE FROM sessions WHERE expires_at < ?", [nowSec]);
          } else {
            rec.execute("DELETE FROM sessions WHERE expires_at < ?", [nowSec]);
          }
        }
        let keepAccountIds = null;
        let shouldCleanup = true;
        if (turso) {
          try {
            const snapRes = await turso.executeBatch(
              [{ sql: "SELECT DISTINCT account_id FROM player_snapshots WHERE TRIM(COALESCE(player_name,'')) != ''", params: [] }],
              { timeoutMs: 15000, retries: 2 }
            );
            const snapRows = snapRes?.[0]?.rows || [];
            keepAccountIds = new Set();
            for (const r of snapRows) {
              const accId = String(r?.account_id ?? r?.[0] ?? "").trim();
              if (accId) keepAccountIds.add(accId);
            }
          } catch (err) {
            console.warn("[InuYasha Web JS] Failed to query keepAccountIds from Turso, skipping cleanupUnnamedAccounts:", err);
            shouldCleanup = false;
          }
        }
        if (shouldCleanup) {
          admin_engine.cleanupUnnamedAccounts(rec, keepAccountIds);
        }
        const migRes = migrateDbIdsToCleanNumeric(rec);
        const mig15Res = migratePlayerIdsToServer15Digit(rec);
        const writes = rec.drainWrites();
        for (let i = 0; i < writes.length; i += 80) {
          await turso.executeBatch(writes.slice(i, i + 80));
        }
        if (migRes && !migRes.skipped) {
          console.log(`[InuYasha Web JS] Clean ID migration applied & synced to Turso:`, JSON.stringify(migRes.stats || {}));
        }
        if (mig15Res && !mig15Res.skipped) {
          console.log(`[InuYasha Web JS] 15-digit Server PlayerId migration applied & synced to Turso:`, JSON.stringify(mig15Res));
        }
        if (writes.length > 0) {
          warmRuntimeCachesFromDb(postConn);
        }
      } catch (lvErr) {
        console.warn("[InuYasha Web JS] Post-pull sync warning:", lvErr?.message || lvErr);
      } finally {
        postConn.close();
      }
      return true;
    } catch (err) {
      tursoLastError = String(err?.message || err || "Unknown Turso pull error");
      tursoReadsBlocked = isTursoQuotaBlockedError(tursoLastError);
      tursoRehydrateAttempts++;
      console.warn(`[InuYasha Web JS] Turso pull (${label}) failed:`, tursoLastError);
      scheduleNextTursoHydrateRetry();
      return false;
    } finally {
      tursoRehydrateInFlight = false;
    }
  }

  xxbzShadow.install({ getTurso: () => turso });
  pvpJudge.install();
  if (!opts.noTurso) {
    const localCfg = loadLocalTursoConfig(WEB_ROOT);
    const tursoUrl = String(process.env.TURSO_DATABASE_URL || localCfg.url || "").trim();
    vietqr.setPayTokenOrigin(tursoUrl);
    const tursoToken = String(process.env.TURSO_AUTH_TOKEN || localCfg.token || "").trim();
    if (tursoUrl && tursoToken) {
      turso = new TursoHttpClient(tursoUrl, tursoToken);
      snapshotStore = new PlayerSnapshotCoordinator({
        db,
        turso,
        withTursoWriteLock,
        mode: process.env.INU_SNAPSHOT_MODE || "primary",
        flushIntervalMs: Number(process.env.INU_SNAPSHOT_FLUSH_MS || 120_000),
        idleFlushMs: Number(process.env.INU_SNAPSHOT_IDLE_MS || 45_000),
        getRuntimePressure: () => {
          let latest = {};
          try {
            latest = metricsHistory[metricsHistory.length - 1] || {};
          } catch { /* ignore */ }
          let activeOnline = 0;
          try {
            const presence = typeof buildAdminPresenceSnapshot === "function" ? buildAdminPresenceSnapshot() : null;
            activeOnline = presence?.onlinePlayerIds?.length || 0;
          } catch { /* ignore */ }
          let writeQuotaPct = 0;
          try {
            const cloudOk = tursoCloudState?.data?.ok ? tursoCloudState.data : null;
            if (cloudOk && cloudOk.rowsWritten > 0) {
              writeQuotaPct = (cloudOk.rowsWritten / 9_000_000) * 100;
            }
          } catch { /* ignore */ }
          return {
            activeOnline,
            cpuPct: Number(latest.cpuPct || 0),
            writeQuotaPct,
          };
        },
        getActiveOnlineIds: () => {
          const out = new Set();
          try {
            const presence = typeof buildAdminPresenceSnapshot === "function" ? buildAdminPresenceSnapshot() : null;
            for (const pid of presence?.onlinePlayerIds || []) out.add(String(pid));
          } catch { /* ignore */ }
          try {
            for (const meta of chatClients.values()) {
              if (meta?.playerId) out.add(String(meta.playerId));
            }
          } catch { /* ignore */ }
          return out;
        },
        isLoanedOut: (pid) => Boolean(clusterBalancer && clusterBalancer.loanedOutGuests.has(String(pid || "").trim())),
      });
      // Leader lease: only the node holding the lease for this Turso dataset may hydrate/serve/write.
      if (process.env.INU_LEASE !== "0") {
        nodeLease = createNodeLease({
          turso,
          nodeId: defaultNodeId(),
          priority: defaultPriority(),
          maxSuspendSec: Math.max(5, Number(process.env.INU_LEASE_PAUSE_MAX_SEC) || 7200),
          fence: process.env.INU_LEASE_FENCE !== "0",
          log: console,
          onSuspend: () => pauseForLostLease(),
          onResume: ({ pausedSec }) => void resumeAfterLeasePause(pausedSec),
          onLost: (reason) => {
            console.error(`[NodeLease] Lease lost (${reason}) — exiting immediately without flushing to protect data.`);
            runState.markAbnormalExit(`mất quyền ghi dữ liệu (${reason})`);
            process.exit(1);
          },
          onHandoff: () => {
            console.log("[NodeLease] Higher-priority node requested the lease — flushing, releasing and restarting as standby.");
            void gracefulShutdown("LEASE_HANDOFF");
          },
        });
        turso.writeGuard = nodeLease.writeGuard;
        let leaseRes = { held: false };
        try {
          await nodeLease.init();
          leaseRes = await Promise.race([
            nodeLease.tryAcquire(),
            new Promise((r) => setTimeout(() => r({ held: false, holder: "timeout" }), 15_000)),
          ]);
        } catch (e) {
          console.error("[NodeLease] initial acquire failed:", e?.message || e);
        }
        if (leaseRes.held) {
          nodeLease.startHeartbeat();
          runState.beginRunState({ dir: WEB_ROOT, nodeId: defaultNodeId() });
          console.log(`[NodeLease] Lease acquired (epoch ${leaseRes.epoch}) as ${nodeLease.snapshot().nodeId}`);
        } else {
          leaseStandby = true;
          console.warn(`[NodeLease] Standby: lease held by ${leaseRes.holder || "unknown"} — not serving this dataset.`);
          void (async () => {
            const got = await nodeLease.acquireBlocking({ pollSec: 10 });
            if (!got.held || shuttingDown) return;
            console.log(`[NodeLease] Lease taken over (epoch ${got.epoch}) — hydrating from Turso.`);
            leaseStandby = false;
            runState.beginRunState({ dir: WEB_ROOT, nodeId: defaultNodeId() });
            await tryHydrateFromTurso("lease-takeover");
            if (!tursoHydrated && !tursoRehydrateTimer) scheduleNextTursoHydrateRetry();
          })();
        }
      }
      // Wait up to 25s for initial Turso hydration before binding HTTP port so Render
      // starts fully hydrated while never timing out healthchecks on transient Turso issues.
      if (!leaseStandby) await Promise.race([
        tryHydrateFromTurso("startup"),
        new Promise((r) => setTimeout(r, 25_000)),
      ]);
      if (!tursoHydrated && !tursoRehydrateTimer && !leaseStandby) {
        console.error("[InuYasha Web JS] Turso hydration still pending — scheduling adaptive background retry.");
        scheduleNextTursoHydrateRetry();
      }
    }
  }

  if (!turso) {
    const c = db.getConnection();
    try {
      ensureSnapshotTableLocal(c);
      c.commit();
      warmRuntimeCachesFromDb(c);
    } finally {
      c.close();
    }
  }

  function wsSend(socket, obj) {
    try {
      const str = typeof obj === "string" ? obj : JSON.stringify(obj);
      socket.write(wsEncodeTextFrame(str));
    } catch {
      chatClients.delete(socket);
      try { socket.destroy(); } catch {}
    }
  }

  globalThis.__INU_REDBAG_BROADCAST__ = (info) => {
    try {
      const bagId = info.bagId;
      const channel = info.channel;
      const guildId = info.guildId || "";
      const playerId = info.playerId || "";
      const playerName = String(info.playerName || "").replace(/[{}]/g, "");
      const serverId = info.serverId || "";
      const amount = info.amount || 0;
      const count = info.count || 0;

      const innerMsg = JSON.stringify({
        Type: channel === 2 ? 3 : 1,
        Name: playerName,
        Quality: 5,
        Vip: 0,
        PVPInterLv: 0,
        RedBagId: bagId,
        Message: "{lt_11.png}",
      });

      const nowSec = Math.floor(Date.now() / 1000);
      const msgData = normalizeChatMsgData({
        ChannelType: 0,
        Message: innerMsg,
        FromId: playerId,
        FromName: playerName,
        UnionId: channel === 2 ? guildId : "",
        Lv: 1,
        Vip: 0,
        Time: nowSec,
      });
      msgData.ChannelType = 0;

      const envelopeBuf = wsEncodeTextFrame(
        JSON.stringify({ Code: 0, CommandType: 3, Data: msgData })
      );

      for (const [sock, targetMeta] of chatClients.entries()) {
        if (!targetMeta || !targetMeta.authenticated) continue;
        if (channel === 2) {
          if (!targetMeta.unionId || targetMeta.unionId !== guildId) continue;
        }
        try {
          sock.write(envelopeBuf);
        } catch {
          chatClients.delete(sock);
          try {
            sock.destroy();
          } catch {}
        }
      }
    } catch (err) {
      console.warn("[RedBagBroadcast] Error:", err);
    }
  };

  function broadcastLiveUpdate(conn, reason = "update") {
    admin_engine.bumpLiveSyncVersion();
    const payloadBySid = new Map();
    const encFor = (sid) => {
      let e = payloadBySid.get(sid);
      if (!e) {
        e = wsEncodeTextFrame(JSON.stringify({ Code: 0, CommandType: 99, Data: admin_engine.getLiveSyncPayload(conn, reason, sid) }));
        payloadBySid.set(sid, e);
      }
      return e;
    };
    let sent = 0;
    for (const [sock, meta] of chatClients.entries()) {
      try {
        sock.write(encFor(mp.safeInt(meta?.serverId, 1)));
        sent++;
      } catch {
        chatClients.delete(sock);
        try { sock.destroy(); } catch {}
      }
    }
    return sent;
  }

  // Coalesced + deduplicated background write-behind queue for Turso Cloud:
  // In-memory SQLite is already updated immediately, so gameplay RPCs return
  // without waiting for a ~70-150ms Singapore->Tokyo round-trip, while rapid
  // bursts coalesce into 1 HTTP batch and drop superseded full-row overwrites
  // (especially large player_feature_state.data_json blobs -> saves ~80-90% outbound BW).
  const tursoWriteQueue = [];
  let tursoFlushTimer = null;
  let tursoFlushInFlight = null;
  const TURSO_FLUSH_DEBOUNCE_MS = 15_000;
  const TURSO_FLUSH_MAX_QUEUE = 800;
  const TURSO_QUEUE_HARD_CAP = 8000;
  const tursoStats = {
    startedAt: Date.now(),
    noopSkipped: 0,
    queuedWrites: 0,
    compactedDropped: 0,
    flushedStatements: 0,
    flushedBatches: 0,
    directFlushedStatements: 0,
    droppedErrors: 0,
  };

  function isTransientTursoError(err) {
    const msg = String(err?.message || err || "").toLowerCase();
    if (!msg) return true;
    if (msg.includes("sqlite_busy") || msg.includes("database is locked") || msg.includes("table is locked")) return true;
    if (msg.includes("turso sql error")) return false;
    if (/turso http 4\d\d\b/.test(msg) && !msg.includes("429")) return false;
    return true;
  }

  function requeueTursoWritesFront(frontItems) {
    if (!Array.isArray(frontItems) || frontItems.length === 0) return;
    const total = frontItems.length + tursoWriteQueue.length;
    if (total <= TURSO_QUEUE_HARD_CAP) {
      tursoWriteQueue.unshift(...frontItems);
      return;
    }
    // Preserve older frontItems in order and trim excess from the end of newer queued writes if over hard cap
    const keepTail = Math.max(0, TURSO_QUEUE_HARD_CAP - frontItems.length);
    if (keepTail < tursoWriteQueue.length) {
      const dropped = tursoWriteQueue.length - keepTail;
      tursoWriteQueue.length = keepTail;
      tursoStats.droppedErrors += dropped;
      console.error(`[Turso] Bỏ ${dropped} lệnh ghi mới vì hàng chờ đầy (${TURSO_QUEUE_HARD_CAP})`);
    }
    const sliceFront = frontItems.slice(0, TURSO_QUEUE_HARD_CAP);
    if (sliceFront.length < frontItems.length) {
      tursoStats.droppedErrors += frontItems.length - sliceFront.length;
      console.error(`[Turso] Bỏ ${frontItems.length - sliceFront.length} lệnh ghi cũ vì hàng chờ đầy (${TURSO_QUEUE_HARD_CAP})`);
    }
    tursoWriteQueue.unshift(...sliceFront);
  }

  function scheduleTursoRetryTimer(delayMs = 2500) {
    if (shuttingDown || tursoFlushTimer || tursoWriteQueue.length === 0) return;
    tursoFlushTimer = setTimeout(() => {
      tursoFlushTimer = null;
      void drainTursoQueue();
    }, delayMs);
    if (typeof tursoFlushTimer.unref === "function") tursoFlushTimer.unref();
  }

  async function _drainTursoQueueLocked({ noRetryTimer = false } = {}) {
    if (!turso) return { ok: true, remaining: 0 };
    if (tursoFlushTimer) {
      clearTimeout(tursoFlushTimer);
      tursoFlushTimer = null;
    }
    const maxRetries = shuttingDown ? 12 : 240; // mất kết nối tạm thời: thử lại hơn 10 phút trước khi bỏ
    while (tursoWriteQueue.length > 0) {
      if (!turso.canWrite()) {
        // Chưa có lại khoá: giữ nguyên hàng chờ, không tính vào số lần thử.
        if (!noRetryTimer) scheduleTursoRetryTimer(2500);
        return { ok: false, remaining: tursoWriteQueue.length, paused: true };
      }
      const rawChunk = tursoWriteQueue.splice(0, 1600);
      const compacted = compactTursoBatch(rawChunk);
      if (rawChunk.length > compacted.length) {
        tursoStats.compactedDropped += rawChunk.length - compacted.length;
      }
      for (let i = 0; i < compacted.length; i += 120) {
        const initialBatch = compacted.slice(i, i + 120);
        const subQueue = [initialBatch];
        while (subQueue.length > 0) {
          const batch = subQueue.shift();
          try {
            await turso.executeBatch(batch);
            tursoStats.flushedStatements += batch.length;
            tursoStats.flushedBatches++;
          } catch (err) {
            let finalErr = err;
            if (isTransientTursoError(err)) {
              console.warn("[Turso] Batch flush failed, retrying once:", err?.message || err);
              try {
                await new Promise((r) => setTimeout(r, 250));
                await turso.executeBatch(batch);
                tursoStats.flushedStatements += batch.length;
                tursoStats.flushedBatches++;
                continue;
              } catch (err2) {
                finalErr = err2;
              }
            }
            if (!isTransientTursoError(finalErr)) {
              if (batch.length > 1) {
                const mid = Math.ceil(batch.length / 2);
                console.warn(
                  `[Turso] Non-transient SQL error on ${batch.length}-stmt batch, bisecting to isolate bad statement:`,
                  finalErr?.message || finalErr
                );
                subQueue.unshift(batch.slice(0, mid), batch.slice(mid));
                continue;
              }
              tursoStats.droppedErrors++;
              console.error(
                "[Turso] Dropping unrecoverable SQL statement:",
                batch[0]?.sql,
                finalErr?.message || finalErr
              );
              continue;
            }
            console.error("[Turso] Batch flush retry failed:", finalErr?.message || finalErr);
            const remainingSub = subQueue.flat();
            const remainingTail = compacted.slice(i + 120);
            const retryItems = [];
            for (const item of batch) {
              const tries = (item._retryCount || 0) + 1;
              if (tries <= maxRetries) {
                retryItems.push({ sql: item.sql, params: item.params, _retryCount: tries });
              } else {
                tursoStats.droppedErrors++;
                console.error(`[Turso] Bỏ lệnh ghi sau ${maxRetries} lần thử:`, String(item.sql || "").slice(0, 160), finalErr?.message || finalErr);
              }
            }
            const toRequeue = [...retryItems, ...remainingSub, ...remainingTail];
            requeueTursoWritesFront(toRequeue);
            if (!noRetryTimer && !shuttingDown && tursoWriteQueue.length > 0) {
              scheduleTursoRetryTimer(2500);
            }
            return { ok: false, remaining: tursoWriteQueue.length, error: finalErr };
          }
        }
      }
    }
    return { ok: true, remaining: 0 };
  }

  async function drainTursoQueue(opts = {}) {
    if (!turso) return { ok: true, remaining: 0 };
    if (tursoFlushInFlight) {
      const previous = await tursoFlushInFlight;
      if ((resetting || opts.requireComplete) && !previous.ok) return previous;
      if (tursoWriteQueue.length === 0) return { ok: true, remaining: 0 };
    }
    const drainPromise = withTursoWriteLock(() => _drainTursoQueueLocked(opts));
    tursoFlushInFlight = drainPromise;
    try {
      return await drainPromise;
    } finally {
      if (tursoFlushInFlight === drainPromise) {
        tursoFlushInFlight = null;
      }
    }
  }

  function scheduleTursoFlush(writes, immediate = false) {
    if (!turso || !Array.isArray(writes) || writes.length === 0) return;
    if (!shutdownAcceptingWrites) {
      console.error(`[Turso] Warning: ${writes.length} writes arrived after shutdown drain closed!`);
    }
    tursoStats.queuedWrites += writes.length;
    for (const w of writes) tursoWriteQueue.push(w);
    if (shuttingDown) {
      if (tursoFlushTimer) {
        clearTimeout(tursoFlushTimer);
        tursoFlushTimer = null;
      }
      if (immediate) void drainTursoQueue({ noRetryTimer: true });
      return;
    }
    if (immediate || tursoWriteQueue.length >= TURSO_FLUSH_MAX_QUEUE) {
      if (tursoFlushTimer) {
        clearTimeout(tursoFlushTimer);
        tursoFlushTimer = null;
      }
      void drainTursoQueue();
      return;
    }
    if (!tursoFlushTimer) {
      tursoFlushTimer = setTimeout(() => {
        tursoFlushTimer = null;
        void drainTursoQueue();
      }, TURSO_FLUSH_DEBOUNCE_MS);
      if (typeof tursoFlushTimer.unref === "function") tursoFlushTimer.unref();
    }
  }

  // Mất liên lạc với khoá: ngừng phục vụ và ngừng ghi ngay, không bỏ gì trong bộ nhớ.
  function pauseForLostLease() {
    leasePaused = true;
    leasePauseSeq++;
    if (snapshotStore) snapshotStore.writesPaused = true;
    turso.abortInFlightWrites("Turso dừng lệnh ghi đang gửi: máy chủ mất liên lạc với khoá");
    // Máy người chơi tự kết nối lại như sau một lần khởi động lại. Chép danh sách ra trước vì đóng kết nối nào thì nó tự rời Map.
    for (const sock of [...chatClients.keys()]) {
      try { sock.destroy(); } catch {}
    }
    if (godDomainWs?.clients) {
      for (const sock of [...godDomainWs.clients.keys()]) {
        try { sock.destroy(); } catch {}
      }
    }
  }

  // Có lại khoá: lưu hồ sơ và hàng chờ trước, xong mới nhận người chơi trở lại.
  async function resumeAfterLeasePause(pausedSec) {
    const seq = leasePauseSeq;
    if (snapshotStore) snapshotStore.writesPaused = false;
    if (shuttingDown || resetting) { leasePaused = false; return; } // luồng tắt máy hoặc đặt lại tự lưu phần của nó
    const unsaved = () => ({ players: snapshotStore?.dirtyPlayers.size || 0, writes: tursoWriteQueue.length });
    const before = unsaved();
    const save = (async () => {
      for (let pass = 0; pass < 5 && seq === leasePauseSeq; pass++) {
        if (pass > 0) await new Promise((r) => setTimeout(r, 1000));
        if (seq !== leasePauseSeq) return;
        await drainTursoQueue();
        if (snapshotStore?.isEnabled()) {
          await snapshotStore.flushPlayers([...snapshotStore.dirtyPlayers.keys()]);
        }
        const cur = unsaved();
        if (cur.players === 0 && cur.writes === 0) return;
      }
    })().catch((err) => console.error("[NodeLease] Lỗi khi lưu dữ liệu sau tạm dừng:", err?.message || err));
    // Kho dữ liệu trả lời quá chậm thì vẫn mở lại sau 30 giây, phần còn lại được ghi tiếp như ngày thường.
    let timer = null;
    await Promise.race([
      save,
      new Promise((r) => {
        timer = setTimeout(r, 30_000);
        if (typeof timer.unref === "function") timer.unref();
      }),
    ]);
    if (timer) clearTimeout(timer);
    if (seq !== leasePauseSeq) return; // lại mất kết nối trong lúc lưu, lần có khoá sau làm tiếp
    leasePaused = false;
    const left = unsaved();
    console.error(`[NodeLease] Phục hồi sau ${pausedSec} giây tạm dừng, vẫn giữ khoá: đã lưu ${Math.max(0, before.players - left.players)} hồ sơ và ${Math.max(0, before.writes - left.writes)} lệnh ghi, còn chờ ${left.players} hồ sơ và ${left.writes} lệnh ghi. Phục vụ lại.`);
  }

  // Short-lived RAM caches for cross-cluster leaderboard, formation & PvP bridge (0 Turso reads!)
  const peerLeaderboardCache = new Map(); // key -> { data, expiresAt }
  const peerFormationCache = new Map(); // key -> { data, expiresAt }
  const peerPvpFighterInFlight = new Map(); // playerId -> Promise
  let peerPvpRosterInFlight = null;
  let lastObservedSelfHost = String(process.env.RENDER_EXTERNAL_HOSTNAME || "").trim().toLowerCase();
  const PEER_LB_TTL_MS = 45_000;
  const PEER_FM_TTL_MS = 30_000;
  const PEER_PVP_ROSTER_TTL_MS = 45_000;
  const PEER_PVP_FIGHTER_TTL_MS = 60_000;
  const PEER_CACHE_MAX = 240;

  const CROSS_CLUSTER_PVP_RPCS = new Set([
    "pvpinter.getpvpinterinfo",
    "pvpinter.fightformatch",
    "pvpinter.fightforuping",
    "pvpinter.getpvpintertoprank",
    "pvpintertop.open",
    "pvpintertop.getowninfo",
    "pvpintertop.getbattlereport",
    "pvpintertop.getbattlecontent",
    "pvpintertop.bet",
    "gddh.getwrestleraceinfo",
    "gddh.refreshwrestleraceranklist",
    "gddh.rankwrestlerace",
    "gddh.onekeychallenge",
    "gddh.getwrestleracerank",
    "gddh.getwrestleracerevivelist",
  ]);

  function prunePeerCache(map) {
    if (map.size <= PEER_CACHE_MAX) return;
    const now = Date.now();
    for (const [k, v] of map.entries()) {
      if (v.expiresAt <= now) map.delete(k);
    }
    if (map.size > PEER_CACHE_MAX) map.clear();
  }

  // Ưu tiên gọi thẳng S1 khi S1 khỏe để tránh đi vòng qua backup Render chậm
  const S1_DIRECT_URL = String(process.env.INU_S1_DIRECT_URL || "https://s1.khuyendaxoa.com").trim().replace(/\/+$/, "");
  const S1_BACKUP_URL = String(process.env.INU_S1_BACKUP_URL || "https://inuyasha-server.onrender.com").trim().replace(/\/+$/, "");
  let s1DirectOk = false;
  let s1ProbeAt = 0;

  function s1PeerUrl() {
    try {
      if (Number(process.env.INU_SERVER_ID) === 1 || String(process.env.INU_NODE_ID || "").endsWith("-s1")) {
        return S1_BACKUP_URL;
      }
      const now = Date.now();
      if (now - s1ProbeAt >= 30000) {
        s1ProbeAt = now;
        fetchPeerJsonGlobal(S1_DIRECT_URL + "/api/health", {}, 4000)
          .then((result) => {
            s1DirectOk = result?.ok === true && result?.lease?.standby === false && result?.lease?.paused === false;
          })
          .catch(() => {
            s1DirectOk = false;
          });
      }
      return s1DirectOk ? S1_DIRECT_URL : S1_BACKUP_URL;
    } catch {
      return S1_BACKUP_URL;
    }
  }

  function getPeerClusterServers(conn, req) {
    const reqHost = String(req?.headers?.host || "").toLowerCase().split(":")[0];
    if (reqHost && !reqHost.startsWith("127.0.0.1") && !reqHost.startsWith("localhost")) {
      lastObservedSelfHost = reqHost;
    }
    const selfHost = reqHost || lastObservedSelfHost;
    const selfExt = String(process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "").toLowerCase();
    const out = [];
    const seen = new Set();
    try {
      for (const sv of admin_engine.getAdminServers(conn) || []) {
        const sid = Number(sv?.id || 0);
        if (sid <= 0) continue;
        let raw = String(sv?.apiUrl || "").trim().replace(/\/+$/, "");
        if (!raw && sid === 1) {
          raw = s1PeerUrl();
        }
        if (!raw || !/^https?:\/\//i.test(raw)) continue;
        const low = raw.toLowerCase();
        if (selfExt && low === selfExt) continue;
        if (selfHost && low.includes(`://${selfHost}`)) continue;
        const key = `${sid}:${low}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const sName = String(sv?.name || `S${sid}`).trim();
        const shortName = `S${sid}`;
        out.push({ serverId: sid, serverName: sName, shortName, apiUrl: raw });
      }
    } catch { /* ignore */ }
    return out;
  }

  function getBalancerPeers(conn, req) {
    const basePeers = getPeerClusterServers(conn, req);
    const reqHost = String(req?.headers?.host || "").toLowerCase().split(":")[0];
    const selfHost = reqHost || lastObservedSelfHost;
    const selfExt = String(process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "").toLowerCase();
    const seen = new Set(basePeers.map((p) => String(p.apiUrl || "").toLowerCase()));
    const out = [...basePeers];
    const srNodes = snapshotStore?.getRuntimeConfig?.()?.stickyRouting?.nodes || [];
    for (const n of srNodes) {
      const u = String(n?.url || "").trim().replace(/\/+$/, "");
      const low = u.toLowerCase();
      if (!u || !/^https?:\/\//i.test(u)) continue;
      if (seen.has(low)) continue;
      if (selfExt && low === selfExt) continue;
      if (selfHost && low.includes(`://${selfHost}`)) continue;
      seen.add(low);
      out.push({
        serverId: 0,
        serverName: String(n.id || "VPS"),
        shortName: String(n.id || "VPS"),
        apiUrl: u,
        isOverflowWorker: String(n.role || "").toLowerCase() === "overflow",
        maxLoad: Number(n.maxLoad || 0),
      });
    }
    return out;
  }

  async function ensureCrossClusterPvpRoster(conn, req, { force = false } = {}) {
    const peers = getPeerClusterServers(conn, req);
    if (peers.length === 0) return [];
    const now = Date.now();
    const stalePeers = force
      ? peers
      : peers.filter((p) => {
          const meta = mp.getCrossClusterRosterMeta(p.apiUrl);
          return !meta || now - meta.fetchedAt > PEER_PVP_ROSTER_TTL_MS;
        });
    if (stalePeers.length === 0) return peers;
    if (peerPvpRosterInFlight) {
      await peerPvpRosterInFlight;
      return peers;
    }
    const run = (async () => {
      const limit = 300;
      const sig = signPeerAccountQuery(`pvp_roster:${limit}`);
      await Promise.allSettled(
        stalePeers.map(async (p) => {
          const url = `${p.apiUrl}/api/internal/pvp/roster?limit=${limit}`;
          const res = await fetchPeerJsonGlobal(url, { "x-inu-peer-sig": sig }, 3500);
          if (res && res.ok && Array.isArray(res.players)) {
            mp.setCrossClusterPeerRoster(p.apiUrl, res.players, {
              serverId: p.serverId,
              serverName: p.serverName,
              shortName: p.shortName,
            });
          }
        })
      );
    })();
    peerPvpRosterInFlight = run;
    try {
      await run;
    } finally {
      if (peerPvpRosterInFlight === run) peerPvpRosterInFlight = null;
    }
    return peers;
  }

  async function fetchPeerPvpFighter(apiUrl, playerId, { force = false } = {}) {
    const pid = String(playerId || "").trim();
    const cleanApi = String(apiUrl || "").trim().replace(/\/+$/, "");
    if (!pid || !cleanApi) return null;
    if (!force && mp.isCrossClusterFighterFresh(pid, PEER_PVP_FIGHTER_TTL_MS)) {
      return mp.getCrossClusterFighter(pid);
    }
    const inflightKey = `${cleanApi}:${pid}`;
    const existing = peerPvpFighterInFlight.get(inflightKey);
    if (existing) return existing;
    const p = (async () => {
      const url = `${cleanApi}/api/internal/pvp/fighter?playerId=${encodeURIComponent(pid)}`;
      const sig = signPeerAccountQuery(`pvp_fighter:${pid}`);
      const res = await fetchPeerJsonGlobal(url, { "x-inu-peer-sig": sig }, 3500);
      if (res && res.ok && res.team && res.team.hasRealTeam) {
        const snap = {
          team: res.team,
          enemyPets6: Array.isArray(res.enemyPets6) ? res.enemyPets6 : [],
          apiUrl: cleanApi,
        };
        mp.setCrossClusterFighter(pid, snap);
        return snap;
      }
      return mp.getCrossClusterFighter(pid);
    })();
    peerPvpFighterInFlight.set(inflightKey, p);
    try {
      return await p;
    } finally {
      if (peerPvpFighterInFlight.get(inflightKey) === p) {
        peerPvpFighterInFlight.delete(inflightKey);
      }
    }
  }

  async function prepareCrossClusterPvpBeforeRpc(dbRef, req, rpcKey, rpcArgs, activePid, sessionId) {
    if (!CROSS_CLUSTER_PVP_RPCS.has(rpcKey)) return;
    const tmpConn = dbRef.getConnection();
    let resolvedPid = String(activePid || "").trim();
    let peers = [];
    let upingTargetIds = [];
    let ownFap = 0;
    let recentTargets = [];
    let localIds = new Set();
    try {
      if (!resolvedPid && sessionId) {
        const sRow = tmpConn.execute("SELECT player_id FROM sessions WHERE session_id = ? LIMIT 1", [String(sessionId)]).fetchone();
        if (sRow?.player_id) resolvedPid = String(sRow.player_id);
      }
      peers = await ensureCrossClusterPvpRoster(tmpConn, req);
      if (peers.length === 0) return;

      if (rpcKey === "pvpinter.fightformatch" && resolvedPid) {
        try {
          ownFap = Number(tmpConn.execute("SELECT fap FROM players WHERE player_id = ?", [resolvedPid]).fetchone()?.fap) || 0;
          localIds = new Set(tmpConn.execute("SELECT player_id FROM players").fetchall().map((r) => String(r.player_id)));
          const logRow = tmpConn
            .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'pvp_inter' LIMIT 1", [resolvedPid])
            .fetchone();
          const log = logRow?.data_json ? JSON.parse(logRow.data_json)?.PVPinterFightLog : null;
          if (Array.isArray(log)) recentTargets = log.slice(0, 10).map((e) => String(e?.TargetId || ""));
        } catch { /* ignore */ }
      }
      if (rpcKey === "pvpinter.fightforuping" && resolvedPid) {
        const reqTarget = String(rpcArgs?.[0] || "").trim();
        if (reqTarget) upingTargetIds.push(reqTarget);
        try {
          const stRow = tmpConn
            .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'pvp_inter' LIMIT 1", [resolvedPid])
            .fetchone();
          if (stRow?.data_json) {
            const st = JSON.parse(stRow.data_json);
            if (Array.isArray(st?.PVPinterUpingInfo)) {
              for (const slot of st.PVPinterUpingInfo) {
                if (Number(slot?.Status || 0) === 0 && slot?.TargetId) {
                  upingTargetIds.push(String(slot.TargetId));
                }
              }
            }
          }
        } catch { /* ignore */ }
      }
    } finally {
      tmpConn.close();
    }

    const targetsToFetch = [];
    const seenPid = new Set();
    const queueTarget = (pid, apiOverride = "") => {
      const cleanPid = String(pid || "").trim();
      if (!cleanPid || cleanPid === resolvedPid || seenPid.has(cleanPid)) return;
      if (mp.isCrossClusterFighterFresh(cleanPid, PEER_PVP_FIGHTER_TTL_MS)) return;
      const apiUrl = apiOverride || mp.getRemotePeerApiUrl(cleanPid);
      if (!apiUrl) return;
      seenPid.add(cleanPid);
      targetsToFetch.push({ pid: cleanPid, apiUrl });
    };

    if (rpcKey === "pvpinter.fightformatch") {
      // Nạp trước đội hình của những người gần sức nhất và chưa gặp gần đây.
      const recentSet = new Set(recentTargets);
      const gapOf = (p) => Math.abs((Number(p.FAP) || 0) - ownFap);
      const nearest = mp
        .listCrossClusterPlayers({ excludePlayerId: resolvedPid, limit: 1000 })
        .filter((p) => !localIds.has(String(p.PlayerId)))
        .sort((a, b) => Number(recentSet.has(String(a.PlayerId))) - Number(recentSet.has(String(b.PlayerId))) || gapOf(a) - gapOf(b))
        .slice(0, 8);
      for (const cand of nearest) queueTarget(cand.PlayerId, cand.RemoteApiUrl);
    } else if (rpcKey === "pvpinter.fightforuping") {
      for (const tid of upingTargetIds) queueTarget(tid);
      if (targetsToFetch.length === 0) {
        for (const cand of mp.listCrossClusterPlayers({ excludePlayerId: resolvedPid, limit: 6 }).slice(0, 2)) {
          queueTarget(cand.PlayerId, cand.RemoteApiUrl);
        }
      }
    } else if (rpcKey === "gddh.rankwrestlerace" || rpcKey === "gddh.onekeychallenge") {
      for (const arg of Array.isArray(rpcArgs) ? rpcArgs : []) {
        if (typeof arg === "string" || typeof arg === "number") {
          queueTarget(String(arg));
        }
      }
      if (targetsToFetch.length === 0) {
        for (const cand of mp.listCrossClusterPlayers({ excludePlayerId: resolvedPid, limit: 6 }).slice(0, 3)) {
          queueTarget(cand.PlayerId, cand.RemoteApiUrl);
        }
      }
    } else if (rpcKey === "pvpintertop.getbattlecontent") {
      for (const cand of mp.listCrossClusterPlayers({ excludePlayerId: null, limit: 16 }).slice(0, 4)) {
        queueTarget(cand.PlayerId, cand.RemoteApiUrl);
      }
    }

    if (targetsToFetch.length > 0) {
      await Promise.allSettled(targetsToFetch.map((t) => fetchPeerPvpFighter(t.apiUrl, t.pid)));
    }
  }

  // Gửi POST có chữ ký sang máy chủ khác trong cụm
  async function postPeerJsonGlobal(url, bodyText, headers = {}, timeoutMs = 4500) {
    if (!/^(https:\/\/|http:\/\/127\.)/i.test(url)) return null;
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const tm = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: bodyText,
        redirect: "error",
        signal: ctl ? ctl.signal : undefined,
      });
      if (!resp.ok) return null;
      return await resp.json().catch(() => null);
    } catch {
      return null;
    } finally {
      if (tm) clearTimeout(tm);
    }
  }

  async function fetchPeerJsonGlobal(url, headers = {}, timeoutMs = 4500) {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const tm = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(url, { headers, signal: ctl ? ctl.signal : undefined });
      if (!resp.ok) return null;
      return await resp.json().catch(() => null);
    } catch {
      return null;
    } finally {
      if (tm) clearTimeout(tm);
    }
  }

  async function fetchPeerLeaderboard(apiUrl, rankType, serverId) {
    const cacheKey = `${apiUrl}:${rankType}:${serverId}`;
    const cached = peerLeaderboardCache.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) return cached.data;
    const url = `${apiUrl}/api/internal/leaderboard?rankType=${encodeURIComponent(rankType)}&serverId=${encodeURIComponent(serverId)}`;
    const sig = signPeerAccountQuery(`lb:${rankType}:${serverId}`);
    const res = await fetchPeerJsonGlobal(url, { "x-inu-peer-sig": sig }, 4500);
    if (res && res.ok && Array.isArray(res.rows)) {
      prunePeerCache(peerLeaderboardCache);
      peerLeaderboardCache.set(cacheKey, { data: res, expiresAt: now + PEER_LB_TTL_MS });
      return res;
    }
    prunePeerCache(peerLeaderboardCache);
    peerLeaderboardCache.set(cacheKey, { data: null, expiresAt: now + 15_000 });
    return null;
  }

  async function fetchPeerFormation(apiUrl, playerId) {
    const cacheKey = `${apiUrl}:${playerId}`;
    const cached = peerFormationCache.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) return cached.data;
    const url = `${apiUrl}/api/internal/formation?playerId=${encodeURIComponent(playerId)}`;
    const sig = signPeerAccountQuery(`fm:${playerId}`);
    const res = await fetchPeerJsonGlobal(url, { "x-inu-peer-sig": sig }, 4500);
    if (res && res.ok && res.formation) {
      prunePeerCache(peerFormationCache);
      peerFormationCache.set(cacheKey, { data: res, expiresAt: now + PEER_FM_TTL_MS });
      return res;
    }
    return null;
  }

  function getOrderedPeerServers(conn, targetPid) {
    const self = Number(selfServerId(conn));
    const peers = getPeerClusterServers(conn, null).filter((p) => Number(p.serverId) !== self);
    const preferredSid = Number(invite.serverOf(targetPid)) || 0;
    if (preferredSid > 0) {
      peers.sort((a, b) => {
        const aPref = Number(a.serverId) === preferredSid ? 0 : 1;
        const bPref = Number(b.serverId) === preferredSid ? 0 : 1;
        return aPref - bPref;
      });
    }
    return peers;
  }

  async function fetchPeerProfile(conn, playerId) {
    const peers = getOrderedPeerServers(conn, playerId);
    const sig = signPeerAccountQuery(`profile:${playerId}`);
    for (const p of peers) {
      const url = `${p.apiUrl}/api/internal/profile?playerId=${encodeURIComponent(playerId)}`;
      const res = await fetchPeerJsonGlobal(url, { "x-inu-peer-sig": sig }, 4500).catch(() => null);
      if (res && res.ok && res.profile) {
        if (res.profile.Player) Object.assign(res.profile.Player, { ServerId: Number(p.serverId), ServerName: p.serverName });
        return res.profile;
      }
    }
    return null;
  }

  async function fetchPeerProfileLike(conn, playerId, fromId, day) {
    const peers = getOrderedPeerServers(conn, playerId);
    const dayStr = String(day);
    const sig = signPeerAccountQuery(`profile_like:${playerId}:${fromId}:${dayStr}`);
    for (const p of peers) {
      const url = `${p.apiUrl}/api/internal/profile/like?playerId=${encodeURIComponent(playerId)}&from=${encodeURIComponent(fromId)}&day=${encodeURIComponent(dayStr)}`;
      const res = await fetchPeerJsonGlobal(url, { "x-inu-peer-sig": sig }, 4500).catch(() => null);
      if (res && res.ok && Number.isFinite(Number(res.PraiseNum))) {
        return res;
      }
    }
    return null;
  }

  const seasonTopCache = new Map(); // seasonId -> { at, top }, kết quả mùa đã qua không đổi

  // Nạp đủ mọi người chơi của máy chủ này; chỉ trả true khi không thiếu ai.
  async function loadAllPlayersStrict() {
    if (!turso || !snapshotStore || !snapshotStore.isEnabled()) return true;
    try {
      const r = await snapshotStore.ensureAllPlayersLoaded();
      return r.ok === true;
    } catch {
      return false;
    }
  }

  // Danh sách Đại Yêu cuối mùa của một máy chủ khác; null khi chưa lấy được.
  async function fetchPeerSeasonTop(apiUrl, seasonId) {
    const res = await fetchPeerJsonGlobal(`${apiUrl}/api/internal/pvp/season?seasonId=${seasonId}`, { "x-inu-peer-sig": signPeerAccountQuery(`pvp_season:${seasonId}`) }, 20000);
    return res?.ok === true && Number(res.seasonId) === seasonId && Array.isArray(res.top) ? res.top : null;
  }

  // Bảng PvP Liên Server gộp thật của mọi máy chủ; focusPid là người cần biết hạng.
  async function buildMergedInterRanking(conn, req, focusPid) {
    const peers = getPeerClusterServers(conn, req);
    const lbCtx = { build_slot_info: buildSlotInfo, HERO_MODELS, EQUIP_MODELS };
    const localRes = _build_leaderboard_rows(conn, focusPid, 3, lbCtx, {
      crossServer: true,
      withMeta: true,
      noFallbackBots: true,
      localOnly: true,
    });
    const peerSettled = peers.length > 0 ? await Promise.allSettled(
      peers.map(async (p) => ({ peer: p, res: await fetchPeerLeaderboard(p.apiUrl, 3, p.serverId) }))
    ) : [];
    const merged = [];
    const seen = new Set();
    const pushRow = (r, fallbackPeer = null) => {
      if (!r || r.IsCrossCluster || Number(r.IsBot || 0) === 1) return;
      const pid = String(r.PlayerId || r.Id || "").trim();
      if (!pid || seen.has(pid)) return;
      seen.add(pid);
      const rSid = Number(r.ServerId || fallbackPeer?.serverId || 1);
      merged.push({
        ...r,
        ServerId: rSid,
        ServerName: r.ServerName || fallbackPeer?.serverName || `S${rSid}`,
        ServerShort: r.ServerShort || fallbackPeer?.shortName || `S${rSid}`,
        Zone: r.Zone || fallbackPeer?.serverName || `S${rSid}`,
      });
    };
    for (const r of localRes?.rows || []) pushRow(r, null);
    if (localRes?.myRankRow) pushRow(localRes.myRankRow, null);
    for (const st of peerSettled) {
      if (st.status !== "fulfilled" || !st.value?.res?.rows) continue;
      for (const r of st.value.res.rows) pushRow(r, st.value.peer);
    }
    return merged.length > 0 ? sort_and_rank_leaderboard_rows(merged, 3, focusPid) : null;
  }

  async function enrichCrossClusterLeaderboardRpc(conn, req, rpcKey, rpcArgs, data, activePid) {
    if (!data || Number(data.Status ?? 0) !== 0 || !data.Value) return;
    if (rpcKey === "leaderboard.ranklist") {
      const rankType = Number(rpcArgs?.[0] || 1) || 1;
      const scope = String(data.Value.Scope || "server").toLowerCase();
      const activeSid = Number(data.Value.ActiveServerId || 0) || 0;
      const peers = getPeerClusterServers(conn, req);
      if (peers.length === 0) return;

      if (scope === "server" && activeSid > 0) {
        const targetPeer = peers.find((p) => p.serverId === activeSid);
        if (!targetPeer) return;
        const peerRes = await fetchPeerLeaderboard(targetPeer.apiUrl, rankType, activeSid);
        if (peerRes && Array.isArray(peerRes.rows)) {
          const tagged = peerRes.rows.map((r) => ({
            ...r,
            ServerId: activeSid,
            ServerName: r.ServerName || targetPeer.serverName,
            ServerShort: r.ServerShort || targetPeer.shortName,
            Zone: r.Zone || targetPeer.serverName,
          }));
          const sorted = sort_and_rank_leaderboard_rows(tagged, rankType, activePid);
          data.Value.RankList = sorted.rows;
          data.Value.TotalCount = sorted.totalCount;
          data.Value.MyRank = sorted.myRankRow;
        }
        return;
      }

      if (scope === "cross") {
        const localReal = (Array.isArray(data.Value.RankList) ? data.Value.RankList : []).filter(
          (r) => r && Number(r.IsBot || 0) !== 1 && !r.IsCrossCluster && !String(r.PlayerId || "").startsWith("npc_")
        );
        const peerSettled = await Promise.allSettled(
          peers.map(async (p) => ({ peer: p, res: await fetchPeerLeaderboard(p.apiUrl, rankType, p.serverId) }))
        );
        const merged = [];
        const seen = new Set();
        const pushRow = (r, fallbackPeer = null) => {
          if (!r || r.IsCrossCluster || Number(r.IsBot || 0) === 1) return;
          const isGuild = Number(r.IsGuildRow || 0) === 1 || rankType === 9;
          const rSid = Number(r.ServerId || fallbackPeer?.serverId || 1);
          const dedupeKey = isGuild
            ? `g:${rSid}:${String(r.GuildId || r.Id || r.Name || "")}`
            : `p:${String(r.PlayerId || r.Id || "")}`;
          if (!dedupeKey || seen.has(dedupeKey)) return;
          seen.add(dedupeKey);
          merged.push({
            ...r,
            ServerId: rSid,
            ServerName: r.ServerName || fallbackPeer?.serverName || `S${rSid}`,
            ServerShort: r.ServerShort || fallbackPeer?.shortName || `S${rSid}`,
            Zone: r.Zone || fallbackPeer?.serverName || `S${rSid}`,
          });
        };
        for (const r of localReal) pushRow(r, null);
        // Hạng của chính mình luôn phải có mặt, kể cả khi ngoài top 50
        if (data.Value.MyRank && !data.Value.MyRank.IsGuildRow) pushRow(data.Value.MyRank, null);
        for (const st of peerSettled) {
          if (st.status !== "fulfilled" || !st.value?.res?.rows) continue;
          const { peer, res: pRes } = st.value;
          for (const r of pRes.rows) pushRow(r, peer);
        }
        if (merged.length > 0) {
          let sorted = null;
          if (clusterBalancer && clusterBalancer.getSelfLoadReport().tier !== "normal" && rankType === 1) {
            const offloadPeers = getBalancerPeers(conn, req);
            const off = await clusterBalancer.tryOffloadCompute(offloadPeers, "leaderboard_merge", {
              rows: merged,
              sortField: "FAP",
              secondaryField: "Lv",
              limit: 100,
              myPlayerId: activePid,
            });
            if (off && off.ok && Array.isArray(off.rows)) {
              sorted = { rows: off.rows, totalCount: off.totalCount || off.rows.length, myRankRow: off.myRank || null };
            }
          }
          if (!sorted) {
            sorted = sort_and_rank_leaderboard_rows(merged, rankType, activePid);
          }
          data.Value.RankList = sorted.rows;
          data.Value.TotalCount = sorted.totalCount;
          if (sorted.myRankRow) {
            data.Value.MyRank = sorted.myRankRow;
          }
        }
      }
      return;
    }

    if (rpcKey === "pvpinter.getpvpintertoprank") {
      const peers = getPeerClusterServers(conn, req);
      if (peers.length === 0) return;
      const page = Math.max(0, Number(rpcArgs?.[0] || 0) || 0);
      const pageSize = 10;
      const sorted = await buildMergedInterRanking(conn, req, activePid);
      if (sorted) {
        const allRows = sorted.rows || [];
        const totalPage = Math.max(1, Math.ceil(allRows.length / pageSize));
        const clampedPage = Math.min(page, totalPage - 1);
        data.Value.PVPinterTopRank = allRows.slice(clampedPage * pageSize, (clampedPage + 1) * pageSize);
        data.Value.TotalPage = totalPage;
      }
      return;
    }

    if (rpcKey === "pvpinter.getpvpinterinfo" || rpcKey === "profile.getinfo" || rpcKey === "profile.getplayer") {
      const focus = rpcKey === "profile.getplayer" ? String(rpcArgs?.[0] || "").trim() : String(activePid || "");
      const inter = data.Value.Ranks?.Inter;
      if (!focus || (rpcKey !== "pvpinter.getpvpinterinfo" && Number(inter?.Played || 0) !== 1)) return;
      const sorted = await buildMergedInterRanking(conn, req, focus);
      const rank = Number(sorted?.myRankRow?.Rank) || 0;
      if (rank <= 0) return;
      if (inter) inter.Rank = rank;
      else data.Value.Rank = rank;
      // Bậc nhỏ của Đại Yêu tính theo hạng gộp ba máy chủ
      if (arenaRules.isV2(Math.floor(Date.now() / 1000))) {
        if (inter) inter.TierName = arenaRules.tierInfo(inter.Dan, inter.Rate, rank).TierName;
        const own = inter ? null : data.Value.PVPinterInfo;
        if (own) {
          const tier = arenaRules.tierInfo(own.Lv, own.Rate, rank);
          data.Value.PVPinterInfo = { ...own, Sub: tier.Sub, TierName: tier.TierName, NextNeed: tier.NextNeed };
        }
      }
      return;
    }

    if (
      rpcKey === "leaderboard.formation" ||
      rpcKey === "pvpinter.getslotformations" ||
      rpcKey === "slot.slotformations"
    ) {
      let targetPid = String(
        rpcKey === "leaderboard.formation"
          ? (rpcArgs?.[2] || rpcArgs?.[1] || "")
          : (rpcArgs?.[0] || "")
      ).trim();
      if (rpcKey === "leaderboard.formation" && /^\d+$/.test(targetPid) && targetPid.length < 6) {
        targetPid = String(rpcArgs?.[2] || "").trim();
      }
      if (!targetPid || targetPid.startsWith("npc_")) return;
      const localExists = conn.execute("SELECT 1 FROM players WHERE player_id = ? LIMIT 1", [targetPid]).fetchone();
      if (localExists) return;
      const peers = getPeerClusterServers(conn, req);
      if (peers.length === 0) return;
      const ownerApi = mp.getRemotePeerApiUrl(targetPid);
      if (ownerApi) {
        const direct = await fetchPeerFormation(ownerApi, targetPid);
        if (direct?.ok && direct.formation) {
          data.Value = direct.formation;
          return;
        }
      }
      const settled = await Promise.allSettled(peers.map((p) => fetchPeerFormation(p.apiUrl, targetPid)));
      for (const st of settled) {
        if (st.status === "fulfilled" && st.value?.ok && st.value.formation) {
          data.Value = st.value.formation;
          return;
        }
      }
    }
  }

  // Admin idempotency & anti-duplicate cache (in-flight coalescing + completed replay)
  const adminIdempotencyCache = new Map(); // key -> { promise, response, expires }
  const ADMIN_IDEM_TTL_MS = 60_000;
  const ADMIN_FP_TTL_MS = 3_500;
  const ADMIN_IDEM_MAX_ENTRIES = 500;
  const ADMIN_FP_ROUTES = new Set(["reward/send", "email/send", "broadcast", "rankings/reward"]);

  // Gameplay RPC idempotency cache (deduplicates client transport retries on 502/503/network timeout)
  const rpcIdempotencyCache = new Map(); // key -> { promise, response, expires }
  const RPC_IDEM_TTL_MS = 45_000;
  const RPC_IDEM_MAX_ENTRIES = 2000;

  function pruneIdemMap(map, maxEntries) {
    const now = Date.now();
    for (const [k, v] of map.entries()) {
      if (!v.promise && v.expires <= now) map.delete(k);
    }
    if (map.size > maxEntries) {
      const evictable = [...map.entries()]
        .filter(([, v]) => !v.promise)
        .sort((a, b) => a[1].expires - b[1].expires);
      const excess = map.size - maxEntries;
      for (let i = 0; i < Math.min(excess, evictable.length); i++) {
        map.delete(evictable[i][0]);
      }
    }
  }

  function pruneAdminIdempotencyCache() {
    pruneIdemMap(adminIdempotencyCache, ADMIN_IDEM_MAX_ENTRIES);
    pruneIdemMap(rpcIdempotencyCache, RPC_IDEM_MAX_ENTRIES);
  }
  const _idemPruneTimer = setInterval(pruneAdminIdempotencyCache, 30_000);
  if (typeof _idemPruneTimer.unref === "function") _idemPruneTimer.unref();

  function resolveAdminIdempotency(sub, req, bodyStr) {
    const hdr = String(req.headers["x-idempotency-key"] || "").trim().slice(0, 120);
    if (hdr) {
      return { key: `hdr:${sub}:${hdr}`, ttlMs: ADMIN_IDEM_TTL_MS };
    }
    if (ADMIN_FP_ROUTES.has(sub)) {
      const hash = crypto
        .createHash("sha1")
        .update(String(bodyStr || ""))
        .digest("hex")
        .slice(0, 16);
      return { key: `fp:${sub}:${hash}`, ttlMs: ADMIN_FP_TTL_MS };
    }
    return null;
  }

  // Serialized direct flush for admin/auth writes: strictly serialized behind any pending
  // gameplay tursoWriteQueue drain via withTursoWriteLock so admin mutations NEVER race
  // ahead of older queued gameplay writes for the same DB, and returns explicit flush outcome.
  const activeAdminFlushes = new Set();
  async function flushAdminWritesFast(writes, timeoutMs = 6000) {
    if (!turso || !Array.isArray(writes) || writes.length === 0) {
      return { ok: true, flushed: true, timedOut: false, queuedForRetry: false, flushedCount: 0, remainingCount: 0 };
    }
    const compactedWrites = compactTursoBatch(writes);
    const totalCount = compactedWrites.length;
    let nextIdx = 0;

    const directFlush = withTursoWriteLock(async () => {
      try {
        if (tursoWriteQueue.length > 0) {
          const drainRes = await _drainTursoQueueLocked({ noRetryTimer: shuttingDown });
          if (!drainRes.ok || tursoWriteQueue.length > 0) {
            // Older gameplay mutations remain pending; preserve FIFO ordering by queuing behind them.
            tursoStats.queuedWrites += compactedWrites.length;
            for (const w of compactedWrites) tursoWriteQueue.push(w);
            if (!shuttingDown) {
              scheduleTursoRetryTimer(2500);
            }
            return {
              ok: false,
              flushed: false,
              timedOut: false,
              queuedForRetry: true,
              flushedCount: 0,
              remainingCount: totalCount,
            };
          }
        }
        while (nextIdx < totalCount) {
          const batch = compactedWrites.slice(nextIdx, nextIdx + 120);
          await turso.executeBatch(batch);
          tursoStats.directFlushedStatements += batch.length;
          tursoStats.flushedBatches++;
          nextIdx += batch.length;
        }
        return {
          ok: true,
          flushed: true,
          timedOut: false,
          queuedForRetry: false,
          flushedCount: nextIdx,
          remainingCount: 0,
        };
      } catch (err) {
        const remaining = compactedWrites.slice(nextIdx);
        console.warn(
          `[Turso] Admin fast flush failed (${remaining.length} writes queued for retry):`,
          err?.message || err
        );
        if (remaining.length > 0) {
          tursoStats.queuedWrites += remaining.length;
          requeueTursoWritesFront(remaining);
          if (!shuttingDown) {
            scheduleTursoRetryTimer(2500);
          }
        }
        return {
          ok: false,
          flushed: false,
          timedOut: false,
          queuedForRetry: remaining.length > 0,
          flushedCount: nextIdx,
          remainingCount: remaining.length,
        };
      }
    });

    activeAdminFlushes.add(directFlush);
    directFlush.finally(() => activeAdminFlushes.delete(directFlush));

    let timer = null;
    const TIMEOUT_SENTINEL = Symbol("timeout");
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve(TIMEOUT_SENTINEL), timeoutMs);
      if (typeof timer.unref === "function") timer.unref();
    });
    try {
      const winner = await Promise.race([directFlush, timeoutPromise]);
      if (winner === TIMEOUT_SENTINEL) {
        return {
          ok: false,
          flushed: false,
          timedOut: true,
          queuedForRetry: false,
          flushedCount: nextIdx,
          remainingCount: Math.max(0, totalCount - nextIdx),
        };
      }
      return winner;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function makeRequestDb(baseConn) {
    qaAccounts.qaRefresh(baseConn); // nạp bộ lọc tài khoản QA (tối đa 1 lần/phút)
    if (!turso || !tursoHydrated) {
      return {
        conn: baseConn,
        dbManager: db,
        hasWrites: () => false,
        flushWrites: async () => {
          baseConn.commit();
          return { ok: true, remaining: 0 };
        },
        flushWritesFast: async () => {
          baseConn.commit();
          return { ok: true, flushed: true, timedOut: false, queuedForRetry: false, flushedCount: 0, remainingCount: 0 };
        },
        flushWritesAsync: () => {
          baseConn.commit();
        },
        cleanup: () => baseConn.close(),
      };
    }
    const recConn = new TursoWriteRecorderConn(baseConn);
    const nonClosingConn = {
      _sharedConn: baseConn?._sharedConn || baseConn,
      execute: (sql, params) => recConn.execute(sql, params),
      executemany: (sql, seq) => recConn.executemany(sql, seq),
      exec: (sql) => recConn.exec(sql),
      cursor: () => recConn.cursor(),
      withWriteCheckpoint: (run) => recConn.withWriteCheckpoint(run),
      commit: () => recConn.commit(),
      rollback: () => recConn.rollback(),
      close: () => {},
    };
    return {
      conn: nonClosingConn,
      dbManager: { getConnection: () => nonClosingConn },
      hasWrites: () => recConn.pendingCount() > 0,
      flushWrites: async (ctxOpts = null) => {
        baseConn.commit();
        const writes = recConn.drainWrites();
        if (writes.length === 0) return { ok: true, remaining: 0 };
        if (ctxOpts?.deletedPlayerIds) {
          if (snapshotStore?.isEnabled()) {
            for (const pid of ctxOpts.deletedPlayerIds) snapshotStore.markDeleted(pid);
            while (ctxOpts.deletedPlayerIds.some((pid) => snapshotStore.inFlightFlushByPlayer.has(pid))) {
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
            for (const pid of ctxOpts.deletedPlayerIds) {
              writes.push({ sql: "DELETE FROM player_snapshots WHERE player_id = ?", params: [pid] });
            }
          }
          tursoStats.queuedWrites += writes.length;
          for (const w of writes) tursoWriteQueue.push(w);
          if (tursoFlushTimer) {
            clearTimeout(tursoFlushTimer);
            tursoFlushTimer = null;
          }
          return await drainTursoQueue();
        }
        if (snapshotStore && snapshotStore.isEnabled()) {
          const part = partitionWritesForSnapshot(writes, {
            conn: baseConn,
            contextPlayerId: ctxOpts?.playerId || "",
            singlePlayerContext: Boolean(ctxOpts?.singlePlayerContext),
          });
          if (part.deletedPlayerIds && part.deletedPlayerIds.size > 0) {
            for (const delPid of part.deletedPlayerIds) snapshotStore.markDeleted(delPid);
          }
          snapshotStore.recordPartitionStats({
            sessionWritesSkipped: part.sessionWritesSkipped,
            playerSqlCollapsed: part.playerSqlCollapsed,
            passthroughCount: part.passthroughWrites.length,
          });
          let sqlRes = { ok: true, remaining: 0 };
          const isGuestCtx = Boolean(
            clusterBalancer && ctxOpts?.playerId && clusterBalancer.isHostedGuest(ctxOpts.playerId)
          );
          if (part.passthroughWrites.length > 0 && !isGuestCtx) {
            tursoStats.queuedWrites += part.passthroughWrites.length;
            for (const w of part.passthroughWrites) tursoWriteQueue.push(w);
            if (tursoFlushTimer) {
              clearTimeout(tursoFlushTimer);
              tursoFlushTimer = null;
            }
            sqlRes = await drainTursoQueue();
          }
          if (part.dirtyPlayerIds.size > 0) {
            const localDirty = [];
            const guestDirty = [];
            for (const pid of part.dirtyPlayerIds) {
              if (clusterBalancer && clusterBalancer.isHostedGuest(pid)) {
                guestDirty.push(pid);
                clusterBalancer.markHostedGuestDirty(pid, { critical: false });
              } else {
                localDirty.push(pid);
                snapshotStore.markDirty(pid, { critical: true });
              }
            }
            let snapOk = true;
            if (localDirty.length > 0) {
              const snapRes = await snapshotStore.flushPlayers(localDirty, { force: false });
              snapOk = snapOk && Boolean(snapRes.ok);
            }
            if (guestDirty.length > 0) {
              const gResults = await Promise.all(
                guestDirty.map((pid) => clusterBalancer.syncHostedGuestBack(pid, { release: false, force: false }))
              );
              snapOk = snapOk && gResults.every((r) => r && r.ok);
            }
            return { ok: Boolean(sqlRes.ok && snapOk), remaining: sqlRes.remaining || 0 };
          }
          return sqlRes;
        }
        tursoStats.queuedWrites += writes.length;
        for (const w of writes) tursoWriteQueue.push(w);
        if (tursoFlushTimer) {
          clearTimeout(tursoFlushTimer);
          tursoFlushTimer = null;
        }
        return await drainTursoQueue();
      },
      flushWritesFast: async (timeoutMs = 6000, ctxOpts = null) => {
        baseConn.commit();
        const writes = recConn.drainWrites();
        if (writes.length === 0) {
          return { ok: true, flushed: true, timedOut: false, queuedForRetry: false, flushedCount: 0, remainingCount: 0 };
        }
        if (snapshotStore && snapshotStore.isEnabled()) {
          const part = partitionWritesForSnapshot(writes, {
            conn: baseConn,
            contextPlayerId: ctxOpts?.playerId || "",
            singlePlayerContext: Boolean(ctxOpts?.singlePlayerContext),
          });
          if (part.deletedPlayerIds && part.deletedPlayerIds.size > 0) {
            for (const delPid of part.deletedPlayerIds) snapshotStore.markDeleted(delPid);
          }
          snapshotStore.recordPartitionStats({
            sessionWritesSkipped: part.sessionWritesSkipped,
            playerSqlCollapsed: part.playerSqlCollapsed,
            passthroughCount: part.passthroughWrites.length,
          });
          let sqlRes = { ok: true, flushed: true, timedOut: false, queuedForRetry: false, flushedCount: 0, remainingCount: 0 };
          const isGuestCtx = Boolean(
            clusterBalancer && ctxOpts?.playerId && clusterBalancer.isHostedGuest(ctxOpts.playerId)
          );
          if (part.passthroughWrites.length > 0 && !isGuestCtx) {
            sqlRes = await flushAdminWritesFast(part.passthroughWrites, timeoutMs);
          }
          if (part.dirtyPlayerIds.size > 0) {
            const localDirty = [];
            const guestDirty = [];
            for (const pid of part.dirtyPlayerIds) {
              if (clusterBalancer && clusterBalancer.isHostedGuest(pid)) {
                guestDirty.push(pid);
                clusterBalancer.markHostedGuestDirty(pid, { critical: false });
              } else {
                localDirty.push(pid);
                snapshotStore.markDirty(pid, { critical: true });
              }
            }
            let snapOk = true;
            let snapFlushed = 0;
            if (localDirty.length > 0) {
              const snapRes = await snapshotStore.flushPlayers(localDirty, { force: false });
              snapOk = snapOk && Boolean(snapRes.ok);
              snapFlushed += snapRes.flushed || 0;
            }
            if (guestDirty.length > 0) {
              const gResults = await Promise.all(
                guestDirty.map((pid) => clusterBalancer.syncHostedGuestBack(pid, { release: false, force: false }))
              );
              snapOk = snapOk && gResults.every((r) => r && r.ok);
              snapFlushed += gResults.filter((r) => r && r.synced).length;
            }
            return {
              ...sqlRes,
              ok: Boolean(sqlRes.ok && snapOk),
              flushed: Boolean(sqlRes.flushed && snapOk),
              flushedCount: (sqlRes.flushedCount || 0) + snapFlushed,
            };
          }
          return sqlRes;
        }
        return await flushAdminWritesFast(writes, timeoutMs);
      },
      flushWritesAsync: (ctxOpts = null) => {
        baseConn.commit();
        const writes = recConn.drainWrites();
        if (writes.length === 0) return;
        if (snapshotStore && snapshotStore.isEnabled()) {
          const part = partitionWritesForSnapshot(writes, {
            conn: baseConn,
            contextPlayerId: ctxOpts?.playerId || "",
            singlePlayerContext: Boolean(ctxOpts?.singlePlayerContext),
          });
          if (part.deletedPlayerIds && part.deletedPlayerIds.size > 0) {
            for (const delPid of part.deletedPlayerIds) snapshotStore.markDeleted(delPid);
          }
          snapshotStore.recordPartitionStats({
            sessionWritesSkipped: part.sessionWritesSkipped,
            playerSqlCollapsed: part.playerSqlCollapsed,
            passthroughCount: part.passthroughWrites.length,
          });
          for (const pid of part.dirtyPlayerIds) {
            if (clusterBalancer && clusterBalancer.isHostedGuest(pid)) {
              clusterBalancer.markHostedGuestDirty(pid, { critical: false });
            } else {
              snapshotStore.markDirty(pid, { critical: false });
            }
          }
          const isGuestCtx = Boolean(
            clusterBalancer && ctxOpts?.playerId && clusterBalancer.isHostedGuest(ctxOpts.playerId)
          );
          if (part.passthroughWrites.length > 0 && !isGuestCtx) {
            scheduleTursoFlush(part.passthroughWrites, false);
          }
          return;
        }
        scheduleTursoFlush(writes, false);
      },
      cleanup: () => {
        tursoStats.noopSkipped += recConn.drainNoopSkipped();
        baseConn.close();
      },
    };
  }

  // Short-lived negative cache so bogus/unknown accounts or expired sessions
  // never trigger repeated Turso lookups (bounded to 2000 entries, 60s TTL).
  const tursoMissCache = new Map();
  const TURSO_MISS_TTL_MS = 60_000;
  function isTursoMissCached(key) {
    const exp = tursoMissCache.get(key);
    if (!exp) return false;
    if (Date.now() > exp) {
      tursoMissCache.delete(key);
      return false;
    }
    return true;
  }
  function markTursoMiss(key) {
    if (tursoMissCache.size > 2000) {
      const nowMs = Date.now();
      for (const [k, exp] of tursoMissCache.entries()) {
        if (exp <= nowMs) tursoMissCache.delete(k);
      }
      if (tursoMissCache.size > 2000) tursoMissCache.clear();
    }
    tursoMissCache.set(key, Date.now() + TURSO_MISS_TTL_MS);
  }

  async function hydrateAccountFromTursoIfMissing(cands = []) {
    if (!turso || !tursoHydrated || !Array.isArray(cands) || cands.length === 0) return false;
    const cleanCands = [...new Set(cands.map((v) => String(v || "").trim()).filter(Boolean))];
    if (cleanCands.length === 0) return false;

    const checkConn = db.getConnection();
    try {
      for (const cand of cleanCands) {
        const hit = checkConn
          .execute(
            "SELECT account_id FROM accounts WHERE handoff_token = ? OR account_id = ? OR LOWER(account_key) = LOWER(?) LIMIT 1",
            [cand, cand, cand]
          )
          .fetchone();
        if (hit) return false;
        if (findAccountByIdentifier(checkConn, cand)) return false;
      }
    } finally {
      checkConn.close();
    }

    const queryCands = cleanCands.filter((c) => !isTursoMissCached(`acc:${c.toLowerCase()}`));
    if (queryCands.length === 0) return false;

    try {
      // Route candidate lookup by format (handoff_token, account_id, email, or VN phone variants)
      const stmts = [];
      for (const cand of queryCands) {
        const phoneVars = getPhoneVariants(cand);
        const isPureDigits = /^\d+$/.test(cand);
        if (phoneVars.length > 0) {
          const ph = phoneVars.map(() => "?").join(", ");
          stmts.push({
            sql: `SELECT * FROM accounts WHERE account_key IN (${ph}) OR REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), ' ', ''), '-', ''), '.', '') IN (${ph}) LIMIT 1`,
            params: [...phoneVars, ...phoneVars],
          });
        } else if (isPureDigits && cand.length >= 14) {
          stmts.push({ sql: "SELECT * FROM accounts WHERE handoff_token = ? LIMIT 1", params: [cand] });
        } else if (isPureDigits) {
          stmts.push({ sql: "SELECT * FROM accounts WHERE account_id = ? LIMIT 1", params: [cand] });
          stmts.push({ sql: "SELECT * FROM accounts WHERE account_key = ? COLLATE NOCASE LIMIT 1", params: [cand] });
        } else {
          stmts.push({ sql: "SELECT * FROM accounts WHERE account_key = ? COLLATE NOCASE LIMIT 1", params: [cand] });
        }
      }
      const accResList = await turso.executeBatch(stmts, { timeoutMs: 8000, retries: 1 });
      let accFound = accResList.find((r) => r?.rows?.length > 0);
      let accRow = accFound?.rows?.[0];
      // Fallback: check portal_profile email/phone on Turso if not matched directly on accounts
      if (!accRow) {
        const hasEmailOrPhone = queryCands.some((c) => isValidLoginIdentifier(c));
        if (hasEmailOrPhone) {
          try {
            const [pRes] = await turso.executeBatch(
              [{ sql: "SELECT player_id, data_json FROM player_feature_state WHERE feature = 'portal_profile' AND player_id LIKE 'acct:%'", params: [] }],
              { timeoutMs: 8000, retries: 1 }
            );
            for (const pr of pRes?.rows || []) {
              const pid = String(pr?.player_id || "");
              if (!pid.startsWith("acct:")) continue;
              let obj = null;
              try { obj = JSON.parse(String(pr?.data_json || "{}")); } catch { obj = null; }
              if (!obj) continue;
              const pEmail = String(obj.email || "").trim().toLowerCase();
              const pPhone = normalizePhoneVN(obj.phone);
              const matched = queryCands.some((c) => {
                const low = c.toLowerCase();
                return (pEmail && low === pEmail) || (pPhone && normalizePhoneVN(c) === pPhone);
              });
              if (matched) {
                const [aRes] = await turso.executeBatch(
                  [{ sql: "SELECT * FROM accounts WHERE account_id = ? LIMIT 1", params: [pid.slice(5)] }],
                  { timeoutMs: 8000, retries: 1 }
                );
                if (aRes?.rows?.[0]) {
                  accFound = aRes;
                  accRow = aRes.rows[0];
                  // Also restore acct:<id> portal_profile locally right away
                  const pConn = db.getConnection();
                  try {
                    pConn.execute(
                      `INSERT OR REPLACE INTO player_feature_state (player_id, feature, data_json) VALUES (?, 'portal_profile', ?)`,
                      [pid, String(pr.data_json)]
                    );
                  } finally {
                    pConn.close();
                  }
                  break;
                }
              }
            }
          } catch { /* ignore */ }
        }
      }
      if (!accRow || !accRow.account_id) {
        for (const cand of queryCands) markTursoMiss(`acc:${cand.toLowerCase()}`);
        return false;
      }
      if (!accRow || !accRow.account_id) return false;

      const accCols = accFound.cols?.length ? accFound.cols : Object.keys(accRow);
      const accId = accRow.account_id;
      const [plRes] = await turso.executeBatch(
        [{ sql: "SELECT * FROM players WHERE account_id = ?", params: [accId] }],
        { timeoutMs: 8000, retries: 1 }
      );
      const playerRows = plRes?.rows || [];
      const playerCols = plRes?.cols?.length ? plRes.cols : (playerRows[0] ? Object.keys(playerRows[0]) : []);
      const playerIds = playerRows.map((p) => p.player_id).filter(Boolean);

      const childTables = [
        "sessions",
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
      const fetchedChildBatches = [];
      for (const pid of playerIds) {
        const resBatch = await turso.executeBatch(
          childTables.map((tbl) => ({
            sql: `SELECT * FROM "${tbl}" WHERE player_id = ?`,
            params: [pid],
          })),
          { timeoutMs: 10000, retries: 1 }
        );
        fetchedChildBatches.push(resBatch);
      }

      const wConn = db.getConnection();
      try {
        if (portalApi.isPortalAccountDeleted(wConn, accId)) return false;
        if (typeof wConn.begin === "function") wConn.begin();
        const insertRows = (tbl, cols, rows) => {
          if (!cols || cols.length === 0 || !rows || rows.length === 0) return;
          const colList = cols.map((c) => `"${c}"`).join(", ");
          const ph = cols.map(() => "?").join(", ");
          wConn.executemany(
            `INSERT OR REPLACE INTO "${tbl}" (${colList}) VALUES (${ph})`,
            rows.map((r) => cols.map((c) => r[c]))
          );
        };
        insertRows("accounts", accCols, [accRow]);
        insertRows("players", playerCols, playerRows);
        for (const resBatch of fetchedChildBatches) {
          for (let i = 0; i < childTables.length; i++) {
            const tblRes = resBatch?.[i];
            if (tblRes?.rows?.length) {
              const cols = tblRes.cols?.length ? tblRes.cols : Object.keys(tblRes.rows[0]);
              insertRows(childTables[i], cols, tblRes.rows);
            }
          }
        }
        if (typeof wConn.commit === "function") wConn.commit();
        console.log(`[Turso On-Demand] Hydrated account=${accId} (${playerIds.length} players) into RAM SQLite`);
        return true;
      } catch (wErr) {
        try {
          if (typeof wConn.rollback === "function") wConn.rollback();
        } catch {}
        throw wErr;
      } finally {
        wConn.close();
      }
    } catch (err) {
      console.warn("[Turso On-Demand] Lookup warning:", err?.message || err);
      return false;
    }
  }

  // 1 tài khoản = 1 thiết bị: phiên bị thay bằng đăng nhập mới hơn (expires_at lớn hơn) thì không còn hợp lệ.
  function isSessionSuperseded(conn, playerId, tokenExp) {
    const pid = String(playerId || "").trim();
    const exp = Number(tokenExp) || 0;
    if (!pid || exp <= 0 || mp.isQaPlayerId(pid)) return false;
    try {
      const r = conn.execute("SELECT MAX(expires_at) AS m FROM sessions WHERE player_id = ?", [pid]).fetchone();
      return Number(r?.m || 0) > exp;
    } catch {
      return false;
    }
  }

  async function hydrateSessionFromTursoIfMissing(sessionId) {
    const cleanSess = String(sessionId || "").trim();
    if (!turso || !tursoHydrated || !cleanSess) return false;
    const checkConn = db.getConnection();
    try {
      const hit = checkConn
        .execute("SELECT player_id FROM sessions WHERE session_id = ? LIMIT 1", [cleanSess])
        .fetchone();
      if (hit && hit.player_id) return false;
      // Fast path for stateless HMAC-signed tokens: 0 Turso reads & survives restarts cleanly!
      if (cleanSess.startsWith("inu1.")) {
        const sv = verifyStatelessSession(cleanSess);
        if (sv && !sv.expired && sv.player_id) {
          const pRow = checkConn
            .execute("SELECT player_id, account_id, server_id FROM players WHERE player_id = ? LIMIT 1", [sv.player_id])
            .fetchone();
          if (pRow && pRow.player_id) {
            checkConn.execute(
              "INSERT OR REPLACE INTO sessions VALUES (?, ?, ?, ?, ?, ?)",
              [cleanSess, String(pRow.account_id || sv.account_id), Number(pRow.server_id || sv.server_id), sv.player_id, Math.floor(Date.now() / 1000), sv.expires_at]
            );
            if (typeof checkConn.commit === "function") checkConn.commit();
            return true;
          }
        }
        return false;
      }
    } finally {
      checkConn.close();
    }
    if (isTursoMissCached(`sess:${cleanSess}`)) return false;
    try {
      const [sessRes] = await turso.executeBatch(
        [{ sql: "SELECT * FROM sessions WHERE session_id = ? LIMIT 1", params: [cleanSess] }],
        { timeoutMs: 6000, retries: 1 }
      );
      const sessRow = sessRes?.rows?.[0];
      if (!sessRow || !sessRow.account_id || !sessRow.player_id) {
        markTursoMiss(`sess:${cleanSess}`);
        return false;
      }
      await hydrateAccountFromTursoIfMissing([String(sessRow.account_id)]);
      const wConn = db.getConnection();
      try {
        if (portalApi.isPortalAccountDeleted(wConn, sessRow.account_id)) return false;
        const cols = sessRes.cols?.length ? sessRes.cols : Object.keys(sessRow);
        const colList = cols.map((c) => `"${c}"`).join(", ");
        const ph = cols.map(() => "?").join(", ");
        wConn.execute(
          `INSERT OR REPLACE INTO "sessions" (${colList}) VALUES (${ph})`,
          cols.map((c) => sessRow[c])
        );
        if (typeof wConn.commit === "function") wConn.commit();
        console.log(`[Turso On-Demand] Hydrated session for player=${sessRow.player_id} into RAM SQLite`);
        return true;
      } finally {
        wConn.close();
      }
    } catch (err) {
      console.warn("[Turso On-Demand] Session lookup warning:", err?.message || err);
      return false;
    }
  }

  // Post-deploy 90s catch-up guard: Render zero-downtime deploy starts the new instance
  // BEFORE sending SIGTERM to the old instance. The old instance's final Turso flush lands
  // a few seconds AFTER this instance finished initial pullFromTurso(). Refreshing each
  // reconnecting player ONCE from Turso on their first RPC within 90s of boot prevents
  // losing their last DemonLv / Equipment upgrades made right before the deploy!
  const serverBootMs = Date.now();
  const POST_DEPLOY_REFRESH_WINDOW_MS = 60_000;
  const mutatedPlayersSinceBoot = new Set();
  const bootRefreshedPlayers = new Set();
  const bootRefreshInFlight = new Map();

  function isWithinBootRefreshWindow() {
    const refMs = tursoHydratedAtMs > 0 ? tursoHydratedAtMs : serverBootMs;
    return Date.now() - refMs < POST_DEPLOY_REFRESH_WINDOW_MS;
  }

  async function refreshPlayerFromTursoOnceOnBoot(playerId) {
    const pid = String(playerId || "").trim();
    if (!turso || !tursoHydrated || !pid) return false;
    if (mutatedPlayersSinceBoot.has(pid) || bootRefreshedPlayers.has(pid)) return false;
    if (bootRefreshInFlight.has(pid)) return bootRefreshInFlight.get(pid);

    const p = (async () => {
      try {
        if (deployGate) await deployGate.waitOpen(12000);
        if (mutatedPlayersSinceBoot.has(pid)) {
          bootRefreshedPlayers.add(pid);
          return false;
        }

        // Fast path: 1 single row read from player_snapshots instead of 7 legacy tables!
        if (snapshotStore && snapshotStore.isEnabled()) {
          try {
            const [vRes] = await turso.executeBatch(
              [{ sql: "SELECT version FROM player_snapshots WHERE player_id = ? LIMIT 1", params: [pid] }],
              { timeoutMs: 6000, retries: 1 }
            );
            const vRow = vRes?.rows?.[0];
            if (vRow) {
              const tVer = Math.trunc(Number(vRow.version ?? vRow[0])) || 0;
              const localVer = snapshotStore.flushedMeta.get(pid)?.version || 0;
              if (snapshotStore.isLoadedInRam(pid) && localVer > 0 && tVer <= localVer) {
                bootRefreshedPlayers.add(pid);
                return false;
              }
              if (snapshotStore.dirtyPlayers.has(pid)) {
                console.warn(`[Turso Boot Catchup] CONFLICT player=${pid} local v${localVer} dirty, Turso v${tVer}; keeping local`);
                bootRefreshedPlayers.add(pid);
                return false;
              }
              const [snapRes] = await turso.executeBatch(
                [{ sql: "SELECT player_id, state_blob, state_hash, version, updated_at FROM player_snapshots WHERE player_id = ? LIMIT 1", params: [pid] }],
                { timeoutMs: 8000, retries: 1 }
              );
              if (mutatedPlayersSinceBoot.has(pid)) {
                bootRefreshedPlayers.add(pid);
                return false;
              }
              const snapRow = snapRes?.rows?.[0];
              if (snapRow && snapRow.state_blob) {
                const sConn = db.getConnection();
                try {
                  if (hydratePlayerSnapshotSync(sConn, snapRow, { useTransaction: true })) {
                    snapshotStore.recordHydratedMeta(snapRow.player_id, snapRow.state_hash, snapRow.version);
                    snapshotStore.markLoadedInRam(pid);
                    bootRefreshedPlayers.add(pid);
                    console.log(`[Turso Boot Catchup] Refreshed player=${pid} v${localVer}->v${tVer}`);
                    return true;
                  }
                } finally {
                  sConn.close();
                }
              }
              bootRefreshedPlayers.add(pid);
              return false;
            }
            // No snapshot row exists on Turso yet: safely hydrate full 10 legacy tables with pagination + transaction
            if (!snapshotStore.flushedMeta.has(pid)) {
              if (mutatedPlayersSinceBoot.has(pid)) {
                bootRefreshedPlayers.add(pid);
                return false;
              }
              const lConn = db.getConnection();
              try {
                const hRes = await hydrateSingleLegacyPlayerFromTurso(lConn, turso, pid, { useTransaction: true });
                if (hRes.ok) {
                  snapshotStore.markLoadedInRam(pid);
                  snapshotStore.markDirty(pid, { critical: false });
                  bootRefreshedPlayers.add(pid);
                  console.log(`[Turso Boot Catchup] Safely hydrated legacy player=${pid} (heroes=${hRes.heroCount})`);
                  return true;
                }
              } finally {
                lConn.close();
              }
            }
            bootRefreshedPlayers.add(pid);
            return false;
          } catch (snapBootErr) {
            // CRITICAL: NEVER fall back to overwriting RAM with stale legacy tables when snapshot primary lookup errors!
            console.warn(`[Turso Boot Catchup] Snapshot lookup skipped safely for player=${pid}:`, snapBootErr?.message || snapBootErr);
            return false;
          }
        }
        const tables = [
          "players",
          "player_heroes",
          "player_slots",
          "player_equips",
          "player_treasures",
          "player_goods",
          "player_feature_state",
        ];
        const resBatch = await turso.executeBatch(
          tables.map((tbl) => ({
            sql: `SELECT * FROM "${tbl}" WHERE player_id = ?`,
            params: [pid],
          })),
          { timeoutMs: 8000, retries: 1 }
        );
        const plRes = resBatch?.[0];
        if (!plRes?.rows?.length) {
          bootRefreshedPlayers.add(pid);
          return false;
        }
        // Re-check mutatedPlayersSinceBoot after await so we never overwrite a write that already happened on this instance
        if (mutatedPlayersSinceBoot.has(pid)) {
          bootRefreshedPlayers.add(pid);
          return false;
        }
        const wConn = db.getConnection();
        try {
          if (typeof wConn.begin === "function") wConn.begin();
          for (let i = 0; i < tables.length; i++) {
            const tbl = tables[i];
            const tblRes = resBatch?.[i];
            const rows = tblRes?.rows || [];
            if (tbl !== "players") {
              wConn.execute(`DELETE FROM "${tbl}" WHERE player_id = ?`, [pid]);
            }
            if (rows.length > 0) {
              const cols = tblRes.cols?.length ? tblRes.cols : Object.keys(rows[0]);
              const colList = cols.map((c) => `"${c}"`).join(", ");
              const ph = cols.map(() => "?").join(", ");
              wConn.executemany(
                `INSERT OR REPLACE INTO "${tbl}" (${colList}) VALUES (${ph})`,
                rows.map((r) => cols.map((c) => r[c]))
              );
            }
          }
          if (typeof wConn.commit === "function") wConn.commit();
          bootRefreshedPlayers.add(pid);
          console.log(`[Turso Boot Catchup] Refreshed player=${pid} latest state after deploy`);
          return true;
        } catch (wErr) {
          try { if (typeof wConn.rollback === "function") wConn.rollback(); } catch {}
          throw wErr;
        } finally {
          wConn.close();
        }
      } catch (err) {
        console.warn(`[Turso Boot Catchup] Warning for player=${pid}:`, err?.message || err);
        return false;
      } finally {
        bootRefreshInFlight.delete(pid);
      }
    })();
    bootRefreshInFlight.set(pid, p);
    return p;
  }

  if (opts.initOnly) {
    console.log(`[InuYasha Web JS] Database initialized at ${opts.db}`);
    return;
  }

  // Warm cached /index.html asynchronously so hot requests avoid sync disk reads
  void getInjectedIndexHtmlBuffer(path.join(WEB_ROOT, "index.html"));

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

  const clientErrorHits = new Map(); // giới hạn tốc độ /api/client-error theo IP
  const _settleDeferrals = new Map();
  const recent500s = [];
  function record500(rpcTag, errMsg, stackStr, playerId = "") {
    recent500s.push({
      at: new Date().toISOString(),
      rpc: String(rpcTag || ""),
      msg: String(errMsg || "").slice(0, 220),
      stack: String(stackStr || "").split("\n").slice(0, 3).join(" | ").slice(0, 260),
    });
    if (recent500s.length > 15) recent500s.shift();
    errorLog.recordError({
      kind: "may_chu",
      playerId: String(playerId || ""),
      source: String(rpcTag || ""),
      message: String(errMsg || ""),
      detail: { stack: String(stackStr || "").split("\n").slice(0, 5).join(" | ") }
    });
  }

  // ---- Lightweight Runtime Metrics (CPU %, RAM %, Event Loop Lag, Turso Sync) ----
  function detectContainerLimits() {
    let memLimitBytes = 0;
    for (const p of ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"]) {
      try {
        const raw = fs.readFileSync(p, "utf8").trim();
        if (raw && raw !== "max") {
          const val = Number(raw);
          if (Number.isFinite(val) && val > 0 && val < 64 * 1024 * 1024 * 1024) {
            memLimitBytes = val;
            break;
          }
        }
      } catch { /* ignore */ }
    }
    if (!memLimitBytes) {
      memLimitBytes = process.env.RENDER
        ? Number(process.env.RENDER_INSTANCE_MEMORY_MB || 512) * 1024 * 1024
        : os.totalmem();
    }

    let cpuCoresLimit = 0;
    try {
      const cpuMax = fs.readFileSync("/sys/fs/cgroup/cpu.max", "utf8").trim().split(/\s+/);
      if (cpuMax.length >= 2 && cpuMax[0] !== "max") {
        const quota = Number(cpuMax[0]);
        const period = Number(cpuMax[1]);
        if (quota > 0 && period > 0) cpuCoresLimit = quota / period;
      }
    } catch { /* ignore */ }
    if (!cpuCoresLimit) {
      try {
        const q = Number(fs.readFileSync("/sys/fs/cgroup/cpu/cpu.cfs_quota_us", "utf8").trim());
        const per = Number(fs.readFileSync("/sys/fs/cgroup/cpu/cpu.cfs_period_us", "utf8").trim());
        if (q > 0 && per > 0) cpuCoresLimit = q / per;
      } catch { /* ignore */ }
    }
    if (!cpuCoresLimit) {
      cpuCoresLimit = process.env.RENDER ? 0.1 : Math.max(1, os.cpus().length);
    }
    return { memLimitBytes, cpuCoresLimit };
  }

  const containerLimits = detectContainerLimits();
  const loopDelayMonitor = typeof monitorEventLoopDelay === "function" ? monitorEventLoopDelay({ resolution: 20 }) : null;
  if (loopDelayMonitor) loopDelayMonitor.enable();

  const METRICS_INTERVAL_MS = 10_000;
  const METRICS_MAX_HISTORY = 360; // 60 minutes @ 10s interval
  let totalHttpRequests = 0;
  let prevSampleCpu = process.cpuUsage();
  let prevSampleHrMs = Date.now();
  let prevSampleReqs = 0;
  let prevRowsRead = turso?.metrics?.rowsRead || 0;
  let prevRowsWritten = turso?.metrics?.rowsWritten || 0;

  function sampleRuntimeMetrics() {
    const nowMs = Date.now();
    const elapsedMs = Math.max(100, nowMs - prevSampleHrMs);
    const curCpu = process.cpuUsage();
    const dUser = Math.max(0, curCpu.user - prevSampleCpu.user);
    const dSys = Math.max(0, curCpu.system - prevSampleCpu.system);
    prevSampleCpu = curCpu;
    prevSampleHrMs = nowMs;

    const cpuUsedSec = (dUser + dSys) / 1e6;
    const cpuCapSec = (elapsedMs / 1000) * Math.max(0.05, containerLimits.cpuCoresLimit);
    const cpuPct = Math.min(100, Math.max(0, Number(((cpuUsedSec / cpuCapSec) * 100).toFixed(1))));

    const mem = process.memoryUsage();
    const rssMb = Number((mem.rss / (1024 * 1024)).toFixed(1));
    const heapUsedMb = Number((mem.heapUsed / (1024 * 1024)).toFixed(1));
    const memLimitMb = Number((containerLimits.memLimitBytes / (1024 * 1024)).toFixed(0));
    const memPct = Math.min(100, Math.max(0, Number(((mem.rss / containerLimits.memLimitBytes) * 100).toFixed(1))));

    let eventLoopLagMs = 0;
    if (loopDelayMonitor) {
      const p95 = Number(loopDelayMonitor.percentile(95)) || 0;
      eventLoopLagMs = Number((p95 / 1e6).toFixed(1));
      loopDelayMonitor.reset();
    }

    const reqDelta = totalHttpRequests - prevSampleReqs;
    prevSampleReqs = totalHttpRequests;
    const reqPerMin = Math.round((reqDelta / elapsedMs) * 60_000);

    const curRowsRead = turso?.metrics?.rowsRead || 0;
    const curRowsWritten = turso?.metrics?.rowsWritten || 0;
    const rowsReadDelta = Math.max(0, curRowsRead - prevRowsRead);
    const rowsWrittenDelta = Math.max(0, curRowsWritten - prevRowsWritten);
    prevRowsRead = curRowsRead;
    prevRowsWritten = curRowsWritten;

    const sample = {
      ts: nowMs,
      cpuPct,
      memPct,
      rssMb,
      heapUsedMb,
      memLimitMb,
      eventLoopLagMs,
      reqPerMin,
      rowsReadDelta,
      rowsWrittenDelta,
      queuePending: tursoWriteQueue.length,
    };
    metricsHistory.push(sample);
    if (metricsHistory.length > METRICS_MAX_HISTORY) {
      metricsHistory.shift();
    }
    return sample;
  }

  sampleRuntimeMetrics();
  const metricsTimer = setInterval(sampleRuntimeMetrics, METRICS_INTERVAL_MS);
  if (typeof metricsTimer.unref === "function") metricsTimer.unref();

  const isOverflowWorkerMode = /^(1|true|yes|on)$/i.test(String(process.env.INU_VPS_OVERFLOW_ONLY || ""));
  clusterBalancer = new ClusterLoadBalancer({
    db,
    snapshotStore,
    signPeer: signPeerAccountQuery,
    getSelfMetrics: () => {
      const latest = metricsHistory[metricsHistory.length - 1] || {};
      let activePlayersOnline = 0;
      try {
        const presence = typeof buildAdminPresenceSnapshot === "function" ? buildAdminPresenceSnapshot() : null;
        activePlayersOnline = presence?.onlinePlayerIds?.length || 0;
      } catch { /* ignore */ }
      return {
        cpuPct: latest.cpuPct || 0,
        memPct: latest.memPct || 0,
        eventLoopLagMs: latest.eventLoopLagMs || 0,
        reqPerMin: latest.reqPerMin || 0,
        activePlayersOnline,
      };
    },
    nodeId: snapshotStore?.nodeId || process.env.RENDER_INSTANCE_ID || process.env.HOSTNAME || "node-primary",
    enabled: String(process.env.INU_LOAD_SHARE_ENABLED ?? "1") !== "0",
    tierBThreshold: Number(process.env.INU_LOAD_TIER_B || 55),
    tierAThreshold: Number(process.env.INU_LOAD_TIER_A || 75),
    peerMaxLoad: Number(process.env.INU_LOAD_PEER_MAX || (isOverflowWorkerMode ? 80 : 50)),
    maxHostedGuests: Number(process.env.INU_MAX_GUEST_PLAYERS || (isOverflowWorkerMode ? 600 : 150)),
    guestSyncIntervalMs: Number(process.env.INU_GUEST_SYNC_SEC || 15) * 1000,
    guestIdleSyncMs: Math.min(15, Number(process.env.INU_GUEST_SYNC_SEC || 15)) * 1000,
    directTursoTargets: (() => {
      try {
        const raw = String(process.env.INU_TURSO_TARGETS_JSON || "").trim();
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch {
        return [];
      }
    })(),
  });
  if (snapshotStore?.getRuntimeConfig?.()?.overflowPolicy) {
    clusterBalancer.applyPolicy(snapshotStore.getRuntimeConfig().overflowPolicy);
  }
  mp.setHostedGuestChecker((pid) => Boolean(clusterBalancer && clusterBalancer.isHostedGuest(pid)));

  function resolveSelfPublicApiUrl(req) {
    const ext = String(process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "");
    if (ext && /^https?:\/\//i.test(ext)) return ext;
    const host = String(req?.headers?.host || lastObservedSelfHost || "").trim();
    if (!host || host.startsWith("127.0.0.1") || host.startsWith("localhost")) return "";
    const proto = String(req?.headers?.["x-forwarded-proto"] || "https").split(",")[0].trim() || "https";
    return `${proto}://${host}`;
  }

  let tursoCheckpointedRead = 0;
  let tursoCheckpointedWrite = 0;
  let tursoMetaMonth = new Date().toISOString().slice(0, 7);

  function syncTursoUsageSnapshot(conn, { force = false } = {}) {
    const tm = turso?.metrics || { rowsRead: 0, rowsWritten: 0 };
    const curMonth = new Date().toISOString().slice(0, 7);
    const curR = Number(tm.rowsRead || 0);
    const curW = Number(tm.rowsWritten || 0);
    if (tursoMetaMonth !== curMonth) {
      tursoMetaMonth = curMonth;
      tursoCheckpointedRead = curR;
      tursoCheckpointedWrite = curW;
      return false;
    }
    const dR = Math.max(0, curR - tursoCheckpointedRead);
    const dW = Math.max(0, curW - tursoCheckpointedWrite);
    if (!force && dR < 1000 && dW < 200) return false;
    if (dR > 0 || dW > 0 || force) {
      admin_engine.saveTursoMeta(conn, { addReads: dR, addWrites: dW });
      tursoCheckpointedRead = curR;
      tursoCheckpointedWrite = curW;
      return true;
    }
    return false;
  }

  const tursoUsageCkptTimer = setInterval(() => {
    if (!turso || !tursoHydrated || shuttingDown || leasePaused) return;
    const reqDb = makeRequestDb(db.getConnection());
    try {
      if (syncTursoUsageSnapshot(reqDb.conn)) {
        reqDb.flushWritesAsync();
      }
    } finally {
      reqDb.cleanup();
    }
  }, 30 * 60_000);

  // Đẩy lô lịch sử nhân vật và nhật ký truy cập mỗi 30s (+ quét phiên hết hạn)
  const playerHistoryFlushTimer = setInterval(() => {
    if (shuttingDown || leasePaused) return;
    if (turso && !tursoHydrated) return;
    playerHistory.flushHistory({ turso, getConn: () => db.getConnection() })
      .then((r) => { if (r?.ok === false) console.warn("[PlayerHistory] Chưa ghi được lịch sử hành động:", r.error || "không rõ"); })
      .catch(() => {});
    try { accessLog.sweepSessions(); } catch {}
    accessLog.flushAccessLog({ turso, getConn: () => db.getConnection() })
      .then((r) => { if (r?.ok === false) console.warn("[AccessLog] Chưa ghi được nhật ký truy cập:", r.error || "không rõ"); })
      .catch(() => {});
    errorLog.flushErrorLog({ turso, getConn: () => db.getConnection() }).catch(() => {});
  }, 30_000);
  playerHistoryFlushTimer.unref?.();
  // Ghi tiến độ Cấp/Lực Chiến theo ngày cho biểu đồ trang chủ (10 phút/lần, chạy lần đầu sau 90s)
  const runProgressSample = () => {
    if (shuttingDown || leasePaused) return;
    if (turso && !tursoHydrated) return;
    playerProgress.sampleProgress({ turso, getConn: () => db.getConnection() }).catch(() => {});
  };
  const playerProgressTimer = setInterval(runProgressSample, 10 * 60_000);
  playerProgressTimer.unref?.();
  setTimeout(runProgressSample, 90_000).unref?.();
  if (typeof tursoUsageCkptTimer.unref === "function") tursoUsageCkptTimer.unref();

  async function ensureAllPlayersForSettlement(label) {
    if (!turso || !snapshotStore || !snapshotStore.isEnabled()) return true;
    try {
      const r = await snapshotStore.ensureAllPlayersLoaded();
      if (r.ok) {
        if (r.loaded > 0) console.log(`[Settle] ${label}: đã nạp thêm ${r.loaded}/${r.total} người chơi trước khi phát thưởng`);
        _settleDeferrals.set(label, 0);
        return true;
      }
      const fails = (_settleDeferrals.get(label) || 0) + 1;
      _settleDeferrals.set(label, fails);
      console.warn(`[Settle] ${label} không nạp đủ người chơi (lần ${fails}):`, r.error || "unknown");
      errorLog.recordError({ kind: "sot_thuong", source: label, message: "Chưa nạp đủ người chơi, hoãn phát thưởng", detail: { tong: r.total, loi: r.error || "", thieu: r.failed.slice(0, 20) } });
      if (fails <= 5) return false;
      return true;
    } catch (err) {
      const fails = (_settleDeferrals.get(label) || 0) + 1;
      _settleDeferrals.set(label, fails);
      console.warn(`[Settle] ${label} lỗi nạp người chơi (lần ${fails}):`, err?.message || err);
      errorLog.recordError({ kind: "sot_thuong", source: label, message: "Chưa nạp đủ người chơi, ngoại lệ", detail: { loi: err?.message || String(err) } });
      if (fails <= 5) return false;
      return true;
    }
  }

  function hasExpiredRankEvent(conn) {
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const events = admin_engine.getAdminEvents(conn) || [];
      return events.some(ev => {
        if (!ev || !ev.enabled) return false;
        if (!admin_engine.RANK_PAYOUT_SUBS.has(Number(ev.moduleSub))) return false;
        const endSec = admin_engine.parseDateTimeToSec(ev.endDate);
        return endSec > 0 && endSec < nowSec;
      });
    } catch (err) {
      console.warn("[AdminEvents] Không kiểm tra được sự kiện hết hạn:", err);
      return false;
    }
  }

  let _expiredEventsPruneInFlight = false;
  const _expiredEventsPruneTimer = setInterval(async () => {
    if (_expiredEventsPruneInFlight || shuttingDown || leasePaused || resetting) return;
    if (turso && !tursoHydrated) return;
    _expiredEventsPruneInFlight = true;
    const reqDb = makeRequestDb(db.getConnection());
    try {
      const conn = reqDb.conn;
      if (hasExpiredRankEvent(conn) && !(await ensureAllPlayersForSettlement("Đua Top sự kiện"))) return;
      const pruned = admin_engine.pruneExpiredAdminEvents(conn, undefined, settleTimedRankEventHook);
      if (pruned.removed > 0) {
        await reqDb.flushWritesFast();
        broadcastLiveUpdate(conn, "events");
      }
    } catch (err) {
      console.warn("[AdminEvents] Auto-prune error:", err?.message || err);
    } finally {
      reqDb.cleanup();
      _expiredEventsPruneInFlight = false;
    }
  }, 60_000);
  if (typeof _expiredEventsPruneTimer.unref === "function") _expiredEventsPruneTimer.unref();

  let _toprankInFlight = false;
  async function runTopRankTick() {
    if (_toprankInFlight || shuttingDown || leasePaused || resetting) return;
    if (turso && !tursoHydrated) return;
    _toprankInFlight = true;
    let reqDb;
    try {
      reqDb = makeRequestDb(db.getConnection());
      const conn = reqDb.conn;
      const nowSec = Math.floor(Date.now() / 1000);
      const warSid = pvpTop.localServerId(conn);
      const warDue = guildWarDue(conn, warSid, nowSec);
      weekRewards.noteTop32(conn);
      if ((toprank.hasDueTopRankCampaigns(conn, nowSec) || isGddhSettleDue(conn, nowSec) || gddhBoardMissing(conn) || recruitRuns.hasDueRecruitRuns(conn, nowSec) || fairSeason.fairDue(conn, nowSec) || warDue || weekRewards.weekRewardsDue(conn, nowSec)) && !(await ensureAllPlayersForSettlement("Phát thưởng xếp hạng"))) return;
      if (shuttingDown || leasePaused || resetting) return;
      toprank.settleDueTopRankCampaigns(conn);
      try {
        settleDueGddhRewards(conn, Math.floor(Date.now() / 1000));
        // Bảng điểm Võ Đấu cho màn hình: dựng lần đầu khi đã nạp đủ người, sau đó lưu lại khi có thay đổi
        if (gddhBoardMissing(conn)) rebuildGddhBoard(conn);
        else flushGddhBoard(conn);
      } catch (gddhErr) {
        console.warn("[GDDH] Settle error:", gddhErr?.message || gddhErr);
      }
      try {
        recruitRuns.settleDueRuns(conn, Math.floor(Date.now() / 1000));
      } catch (recErr) {
        console.warn("[RecruitRuns] Settle due runs error:", recErr?.message || recErr);
      }
      // Chốt hạng tuần và gửi quà Vạn Cổ Đại Hội
      try {
        const sent = fairSeason.settleFairSeason(conn, nowSec);
        if (sent) console.log(`[FairPvp] Đã gửi ${sent} thư quà hạng tuần`);
      } catch (fairErr) {
        console.warn("[FairPvp] Settle error:", fairErr?.message || fairErr);
      }
      // Đánh các vòng Bang Chiến đã tới giờ, hết tuần thì chốt hạng
      try {
        if (warDue) openGuildWar(conn, warSid);
      } catch (warErr) {
        console.warn("[GuildWar] Settle error:", warErr?.message || warErr);
      }
      // Quà hạng tuần của Thành Trên Mây, Phó Bản Công Hội và Top 32
      const paid = weekRewards.settleWeekRewards(conn, warSid, nowSec);
      if (paid.god + paid.gfb + paid.top > 0) console.log(`[WeekRewards] Thành Trên Mây ${paid.god}, Phó Bản ${paid.gfb}, Top 32 ${paid.top} thư`);
      if (!turso || reqDb.hasWrites()) await reqDb.flushWritesFast();
    } catch (err) {
      console.warn("[TopRank] Weekly setup error:", err?.message || err);
    } finally {
      _toprankInFlight = false;
      reqDb?.cleanup();
    }
  }
  const _toprankTimer = setInterval(runTopRankTick, 60_000);
  if (typeof _toprankTimer.unref === "function") _toprankTimer.unref();

  // Chốt mùa Đấu Liên Server: chạy lại mỗi phút tới khi mọi người đã nhận quà
  let _interSeasonInFlight = false; let _interSeasonWarnAt = 0; let _interSeasonNextAt = 0;
  async function runInterSeasonTick() {
    if (_interSeasonInFlight || shuttingDown || leasePaused || resetting) return;
    if (turso && !tursoHydrated) return;
    if (Date.now() < _interSeasonNextAt) return;
    _interSeasonInFlight = true;
    let reqDb;
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const due = interSeason.dueSeason(nowSec);
      if (!due) return;
      reqDb = makeRequestDb(db.getConnection());
      const conn = reqDb.conn;
      if (interSeason.isSeasonSettled(conn, due.SeasonId)) return;
      const peers = getPeerClusterServers(conn, null);
      const tops = await Promise.all(peers.map((p) => fetchPeerSeasonTop(p.apiUrl, due.SeasonId)));
      const missing = peers.filter((_, i) => !tops[i]).map((p) => p.shortName);
      const waitFrom = interSeason.waitingSince(conn, due.SeasonId);
      const peersReady = missing.length === 0 || (waitFrom > 0 && nowSec >= waitFrom + interSeason.PEER_WAIT);
      // Nạp người chơi sau cùng: chờ máy khác lâu thì người nhàn rỗi có thể đã bị dọn khỏi bộ nhớ
      const allLoaded = await loadAllPlayersStrict();
      if (shuttingDown || leasePaused || resetting) return;
      const r = interSeason.settleSeason(conn, nowSec, {
        seasonId: due.SeasonId,
        peerTops: peersReady ? tops.filter(Boolean) : null,
        allLoaded,
        missing,
      });
      if (!r.done) _interSeasonNextAt = Date.now() + 300_000;
      if (r.paid > 0 || r.done) {
        console.log(`[Settle] Mùa Liên Server ${due.SeasonId}: gửi ${r.paid} quà, chờ ${r.waiting}, lỗi ${r.failed}, xong ${r.done}`);
      }
      if (!r.done && nowSec - _interSeasonWarnAt >= 3600) {
        _interSeasonWarnAt = nowSec;
        errorLog.recordError({
          kind: "sot_thuong",
          source: "Liên Server",
          message: "Chưa chốt xong quà mùa",
          detail: { mua: due.SeasonId, thieu_may_chu: missing, nap_du: allLoaded, cho: r.waiting, loi: r.failed },
        });
      }
      if (!turso || reqDb.hasWrites()) await reqDb.flushWritesFast();
    } catch (err) {
      _interSeasonNextAt = Date.now() + 60_000;
      console.warn("[Settle] Mùa Liên Server lỗi:", err?.message || err);
    } finally {
      _interSeasonInFlight = false;
      reqDb?.cleanup();
    }
  }
  function selfServerId(conn) {
    return (
      Number(process.env.INU_SERVER_ID) ||
      Number(process.env.INU_NODE_ID?.match(/-s(\d+)$/)?.[1]) ||
      Number(conn.execute("SELECT server_id FROM players GROUP BY server_id ORDER BY COUNT(*) DESC LIMIT 1").fetchone()?.server_id) ||
      1
    );
  }
  let _wbInFlight = false;
  let _wbNextAt = 0;
  let _wbWarnAt = 0;
  const WORLD_BOSS_PEER_WAIT = 6 * 3600;

  async function runWorldBossTick() {
    if (_wbInFlight || shuttingDown || leasePaused || resetting) return;
    if (turso && !tursoHydrated) return;
    if (Date.now() < _wbNextAt) return;
    _wbInFlight = true;
    let reqDb;
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const near = worldBoss.sessionNear(nowSec);
      const session = near.cur || (near.last && nowSec < near.last.end + 2 * 86400 ? near.last : null);
      if (!session) {
        _wbNextAt = Date.now() + 60_000;
        return;
      }
      reqDb = makeRequestDb(db.getConnection());
      const conn = reqDb.conn;
      if (session === near.last && worldBoss.isSettled(conn, session.id)) {
        _wbNextAt = Date.now() + 60_000;
        return;
      }
      if (session === near.cur && worldBoss.openSession(conn, session) && (!turso || reqDb.hasWrites())) await reqDb.flushWritesFast();
      const peers = getPeerClusterServers(conn, null);
      const payloads = await Promise.all(
        peers.map((p) =>
          fetchPeerJsonGlobal(
            `${p.apiUrl}/api/internal/worldboss?id=${session.id}`,
            { "x-inu-peer-sig": signPeerAccountQuery(`worldboss:${session.id}`) },
            8000
          ).catch(() => null)
        )
      );
      for (let i = 0; i < peers.length; i++) {
        const payload = payloads[i];
        if (payload && payload.ok === true && Number(payload.id) === session.id) {
          worldBoss.setPeer(peers[i].serverId, payload);
        }
      }
      if (session === near.cur) {
        _wbNextAt = Date.now() + 8_000;
        return;
      }
      if (nowSec < session.end + 300) {
        _wbNextAt = Date.now() + 20_000;
        return;
      }
      const missing = peers.filter((_, i) => !(payloads[i] && payloads[i].ok && payloads[i].closed === true)).map((p) => p.shortName);
      const waitFrom = worldBoss.waitingSince(conn, session.id);
      const peersReady = missing.length === 0 || (waitFrom > 0 && nowSec >= waitFrom + WORLD_BOSS_PEER_WAIT);
      const allLoaded = await loadAllPlayersStrict();
      if (shuttingDown || leasePaused || resetting) return;
      if (allLoaded) favorites.recountFavorites(conn); // đã nạp đủ người thì đếm lại lượt thích cho chắc
      const r = worldBoss.settleWorldBoss(conn, nowSec, {
        session,
        serverId: selfServerId(conn),
        peersReady,
        allLoaded,
        missing,
      });
      if (r.paid > 0 || r.done) {
        console.log(`[Settle] Đại Yêu Giáng Thế ${session.id}: gửi ${r.paid} quà, chờ ${r.waiting}, lỗi ${r.failed}, xong ${r.done}`);
      }
      if (!r.done) {
        _wbNextAt = Date.now() + 120_000;
        if (nowSec - _wbWarnAt >= 3600) {
          _wbWarnAt = nowSec;
          errorLog.recordError({
            kind: "sot_thuong",
            source: "Đại Yêu Giáng Thế",
            message: "Chưa trả xong quà boss chung",
            detail: { buoi: session.id, thieu_may_chu: missing, nap_du: allLoaded, loi: r.failed },
          });
        }
      }
      if (!turso || reqDb.hasWrites()) await reqDb.flushWritesFast();
    } catch (err) {
      _wbNextAt = Date.now() + 30_000;
      console.warn("[Settle] Đại Yêu Giáng Thế lỗi:", err?.message || err);
    } finally {
      _wbInFlight = false;
      reqDb?.cleanup();
    }
  }
  let _favInFlight = false;
  // Mỗi máy chủ tự giữ lượt thích của mình và cộng dồn số lượng của các máy chủ khác.
  async function runFavoriteTick() {
    if (_favInFlight || shuttingDown || leasePaused || resetting) return;
    if (turso && !tursoHydrated) return;
    _favInFlight = true;
    let reqDb;
    try {
      reqDb = makeRequestDb(db.getConnection());
      const conn = reqDb.conn;
      const self = selfServerId(conn);
      const peers = getPeerClusterServers(conn, null).filter((p) => Number(p.serverId) !== Number(self));
      const payloads = await Promise.all(
        peers.map((p) =>
          fetchPeerJsonGlobal(
            `${p.apiUrl}/api/internal/favorites?v=${favorites.peerVersion(conn, p.serverId)}`,
            { "x-inu-peer-sig": signPeerAccountQuery("favorites:counts") },
            5000
          ).catch(() => null)
        )
      );
      if (shuttingDown || leasePaused || resetting) return;
      for (let i = 0; i < peers.length; i++) {
        const payload = payloads[i];
        if (payload) {
          favorites.setPeer(conn, peers[i].serverId, payload);
        }
      }
      favorites.savePeers(conn, peers.map((p) => p.serverId));
      if (!turso || reqDb.hasWrites()) await reqDb.flushWritesFast();
    } catch (err) {
      console.warn("[Yêu Thích] Lấy số từ máy chủ khác lỗi:", err?.message || err);
    } finally {
      _favInFlight = false;
      reqDb?.cleanup();
    }
  }
  const _favoriteTimer = setInterval(runFavoriteTick, Number(process.env.INU_FAVORITE_TICK_MS) || 30_000);
  if (typeof _favoriteTimer.unref === "function") _favoriteTimer.unref();
  setTimeout(runFavoriteTick, 8_000).unref?.();

  let _inviteInFlight = false;
  // Đồng bộ mời bạn liên máy chủ
  async function runInviteTick() {
    if (_inviteInFlight || shuttingDown || leasePaused || resetting) return;
    if (turso && !tursoHydrated) return;
    _inviteInFlight = true;
    let reqDb;
    try {
      reqDb = makeRequestDb(db.getConnection());
      const conn = reqDb.conn;
      const self = selfServerId(conn);
      const nowSec = Math.floor(Date.now() / 1000);
      const src = { turso, getConn: () => db.getConnection() };
      for (const p of invite.openGuests(conn)) await invite.loadTrace(src, conn, p, nowSec).catch(() => null);
      if (shuttingDown || leasePaused || resetting) return;
      invite.noteOnline(conn, buildAdminPresenceSnapshot().onlinePlayerIds, nowSec);
      invite.refreshGuests(conn, nowSec);
      const peers = getPeerClusterServers(conn, null).filter((p) => Number(p.serverId) !== Number(self));
      // hỏi đủ mọi máy chủ: tài khoản và máy này có đúng là người mới không; máy nào chưa trả lời thì lần sau hỏi lại
      const checks = [];
      for (const ask of invite.needCheck(conn, nowSec)) {
        let code = await invite.checkHere(src, conn, ask, true).catch(() => -1);
        for (const p of peers) {
          if (code !== 0) break;
          const bodyText = JSON.stringify({ p: ask.p, k: ask.k, u: ask.u, a: ask.a, g: ask.g, d: ask.d, t: ask.t });
          const sig = signPeerAccountQuery(`invite_check:${crypto.createHash("sha256").update(bodyText).digest("hex")}`);
          const r = await postPeerJsonGlobal(`${p.apiUrl}/api/internal/invite-check`, bodyText, { "x-inu-peer-sig": sig }, 5000);
          code = r?.ok === true && Number.isInteger(r.code) ? r.code : -1;
        }
        if (code >= 0) checks.push({ p: ask.p, s: ask.s, code });
      }
      if (shuttingDown || leasePaused || resetting) return;
      if (checks.length) invite.applyChecks(conn, checks);
      const payloads = await Promise.all(
        peers.map((p) =>
          fetchPeerJsonGlobal(
            `${p.apiUrl}/api/internal/invites?s=${self}&v=${encodeURIComponent(invite.peerVersion(conn, p.serverId))}`,
            { "x-inu-peer-sig": signPeerAccountQuery(`invites:${self}`) },
            5000
          ).catch(() => null)
        )
      );
      if (shuttingDown || leasePaused || resetting) return;
      for (let i = 0; i < peers.length; i++) {
        const payload = payloads[i];
        if (payload) {
          invite.setPeer(conn, peers[i].serverId, payload);
        }
      }
      if (snapshotStore && snapshotStore.isEnabled()) {
        // người mời đang nghỉ thì nạp lại trước khi xét
        for (const h of invite.pendingHosts(conn, Number(self))) {
          await snapshotStore.ensurePlayerLoaded(h).catch(() => null);
        }
      }
      for (const h of invite.hostsHere(conn, Number(self))) await invite.loadTrace(src, conn, h, nowSec).catch(() => null);
      if (shuttingDown || leasePaused || resetting) return;
      invite.judgeAll(conn, Number(self), nowSec);
      if (!turso || reqDb.hasWrites()) await reqDb.flushWritesFast();
    } catch (err) {
      console.warn("[Mời Bạn] Đồng bộ lỗi:", err?.message || err);
    } finally {
      _inviteInFlight = false;
      reqDb?.cleanup();
    }
  }
  const _inviteTimer = setInterval(runInviteTick, Number(process.env.INU_INVITE_TICK_MS) || 30_000);
  if (typeof _inviteTimer.unref === "function") _inviteTimer.unref();
  setTimeout(runInviteTick, 12_000).unref?.();

  const _payPollState = new Map();
  let _payPollInFlight = false;

  async function runPaymentPollTick() {
    if (_payPollInFlight || shuttingDown || leasePaused || leaseStandby || resetting) return;
    if (turso && !tursoHydrated) return;
    _payPollInFlight = true;
    let reqDb;
    try {
      reqDb = makeRequestDb(db.getConnection());
      const conn = reqDb.conn;
      const cfg = vietqr.getPaymentConfig(conn);
      const hasSepay = Boolean(cfg.sepayApiToken);
      const hasPayos = Boolean(cfg.payosClientId && cfg.payosApiKey);
      if (!hasSepay && !hasPayos) return;

      async function preparePlayer(pid) {
        if (!pid || shuttingDown || leasePaused || resetting) return false;
        if (clusterBalancer && clusterBalancer.loanedOutGuests.has(pid)) {
          let recallRes = null;
          try {
            recallRes = await clusterBalancer.recallLoanedPlayer(pid);
          } catch (recallErr) {
            console.warn("[PaymentPoll] Recall loaned player error:", pid, recallErr?.message || recallErr);
          }
          if (recallRes?.recalled !== true) return false;
        }
        if (snapshotStore && snapshotStore.isEnabled()) {
          try {
            await snapshotStore.ensurePlayerLoaded(pid);
          } catch (err) {
            console.warn("[PaymentPoll] ensurePlayerLoaded error:", pid, err?.message || err);
            return false;
          }
        }
        return true;
      }

      await pollPendingPayments({
        conn,
        cfg,
        // Chỉ dò đơn tạo từ lúc có tính năng này: đơn cũ có thể đã được admin nạp bù bằng tay
        listPending: () => vietqr.listPollableOrders(conn).filter((o) => Number(o.CreatedAt) >= 1798544933),
        fulfill: async (options) => {
          if (shuttingDown || leasePaused || resetting) return { ok: false };
          const res = vietqr.fulfillChargeOrder(conn, options);
          // Ghi ngay, không chờ hết lượt dò
          await reqDb.flushWritesFast(4000);
          if (res?.ok && !res.alreadyConfirmed && !res.duplicateTx && !res.underpaid && !res.rejectedOrder) {
            console.log(`[VietQR] Tự dò ${options.provider}: đã cộng đơn ${options.payCode}`);
          }
          return res;
        },
        preparePlayer,
        now: Math.floor(Date.now() / 1000),
        state: _payPollState,
      });

      if (!turso || reqDb.hasWrites()) await reqDb.flushWritesFast();
    } catch (err) {
      console.warn("[PaymentPoll] Tick warning:", err?.message || err);
    } finally {
      _payPollInFlight = false;
      reqDb?.cleanup();
    }
  }

  const _payPollTimer = setInterval(runPaymentPollTick, Number(process.env.INU_PAY_POLL_MS) || 60000);
  if (typeof _payPollTimer.unref === "function") _payPollTimer.unref();

  const _worldBossTimer = setInterval(runWorldBossTick, 4_000);
  if (typeof _worldBossTimer.unref === "function") _worldBossTimer.unref();

  const _interSeasonTimer = setInterval(runInterSeasonTick, 60_000);
  if (typeof _interSeasonTimer.unref === "function") _interSeasonTimer.unref();
  setTimeout(runInterSeasonTick, 20_000).unref?.();

  let _pvpTopInFlight = false; let _pvpTopNextAt = 0; let _pvpTopWaitSince = 0;
  async function runPvpTopWeeklyTick() {
    if (_pvpTopInFlight || shuttingDown || leasePaused || resetting) return;
    if (turso && !tursoHydrated) return;
    if (Date.now() < _pvpTopNextAt) return;
    _pvpTopInFlight = true;
    const withDb = async (fn) => {
      const reqDb = makeRequestDb(db.getConnection());
      try {
        const r = await fn(reqDb.conn);
        if (!turso || reqDb.hasWrites()) await reqDb.flushWritesFast();
        return r;
      } finally {
        reqDb.cleanup();
      }
    };
    let runner;
    try {
      const startedAt = Date.now();
      const nowSec = Math.floor(startedAt / 1000);
      if (!(await withDb((c) => pvpTop.needsBuild(c, nowSec)))) return;
      const sid = await withDb((c) => pvpTop.localServerId(c));
      const week = pvpTop.weekStart(nowSec);
      if (sid !== 1) {
        const s1Peer = await withDb((c) =>
          getPeerClusterServers(c, null).find((p) => Number(p.serverId) === 1)
        );
        let copied = false;
        if (s1Peer?.apiUrl) {
          const url = `${s1Peer.apiUrl}/api/internal/pvp/top32?week=${week}`;
          const res = await fetchPeerJsonGlobal(
            url,
            { "x-inu-peer-sig": signPeerAccountQuery(`pvp_top32:${week}`) },
            30_000
          );
          if (shuttingDown || leasePaused || resetting) return;
          if (res?.ok === true) {
            copied = await withDb((c) => pvpTop.importBracket(c, res, week));
          }
        }
        if (copied) {
          _pvpTopWaitSince = 0;
          console.log("[Top32] Đã chép nhánh Top-32 từ S1");
          return;
        }
        _pvpTopWaitSince ||= nowSec;
        if (nowSec - _pvpTopWaitSince < 6 * 3600) {
          _pvpTopNextAt = Date.now() + 180_000;
          return;
        }
        console.warn("[Top32] Không chép được nhánh Top-32 từ S1 sau 6h, tự chốt cục bộ");
      }
      if (!(await loadAllPlayersStrict())) {
        _pvpTopNextAt = Date.now() + 300_000;
        return;
      }
      if (shuttingDown || leasePaused || resetting) return;
      let stalePeers = [];
      const entrants = await withDb(async (c) => {
        await ensureCrossClusterPvpRoster(c, null, { force: true });
        if (sid === 1) {
          const checkNow = Date.now();
          const remotePeers = getPeerClusterServers(c, null).filter(
            (p) => Number(p.serverId) !== 1
          );
          stalePeers = remotePeers
            .filter((p) => {
              const meta = mp.getCrossClusterRosterMeta(p.apiUrl);
              return !meta || !Number.isFinite(meta.fetchedAt) || checkNow - meta.fetchedAt > 120_000;
            })
            .map((p) => p.shortName || `S${p.serverId}`);
          if (stalePeers.length > 0) _pvpTopWaitSince ||= nowSec;
          if (stalePeers.length > 0 && nowSec - _pvpTopWaitSince < 6 * 3600) {
            return null;
          }
        }
        return pvpTop.listEntrants(c);
      });
      if (shuttingDown || leasePaused || resetting) return;
      if (!entrants) {
        _pvpTopNextAt = Date.now() + 180_000;
        return;
      }
      if (sid === 1 && stalePeers.length > 0) {
        console.warn(`[Top32] Quá 6h vẫn thiếu BXH liên cụm (${stalePeers.join(", ")}), vẫn chốt nhánh`);
      }
      for (const e of entrants) {
        const api = mp.getRemotePeerApiUrl(e.Id);
        if (!api) continue;
        const isRemote = await withDb((c) => !c.execute("SELECT 1 FROM players WHERE player_id = ?", [e.Id]).fetchone());
        if (!isRemote) continue;
        const snap = await fetchPeerPvpFighter(api, e.Id, { force: true });
        if (!snap) throw new Error("Chưa tải được đội của " + e.Name);
      }
      if (shuttingDown || leasePaused || resetting) return;
      const ctx = { build_slot_info: buildSlotInfo, HERO_MODELS, EQUIP_MODELS };
      const makeFight = (a, b) =>
        withDb((c) =>
          mp.buildRealOpponentFightInfo(
            c,
            a.Id,
            b.Id,
            ctx,
            b.HeadImageId || 12011005,
            b.FAP || 30000,
            "pvp_inter_top",
            { PlayerId: b.Id, Name: b.Name, HeadImageId: b.HeadImageId, FAP: b.FAP, Lv: 60 }
          ).FightObjs[0]
        );
      runner = pvpTop.createFightRunner();
      let fights = 0;
      const runFight = (fi) => {
        if (shuttingDown || leasePaused || resetting) return Promise.resolve(null);
        fights += 1;
        return runner.run(fi);
      };
      const built = await pvpTop.buildBracket({ nowSec, entrants, makeFight, runFight });
      if (shuttingDown || leasePaused || resetting) return;
      await withDb((c) => pvpTop.saveBracket(c, built));
      _pvpTopWaitSince = 0;
      const secs = Math.round((Date.now() - startedAt) / 1000);
      console.log(`[Top32] Đã chốt nhánh Top-32: ${fights} trận, ${secs}s`);
    } catch (err) {
      _pvpTopNextAt = Date.now() + 600_000;
      console.warn("[Top32] Lỗi chốt nhánh Top-32:", err?.message || err);
    } finally {
      runner?.close();
      _pvpTopInFlight = false;
    }
  }
  const _pvpTopTimer = setInterval(runPvpTopWeeklyTick, 60_000);
  if (typeof _pvpTopTimer.unref === "function") _pvpTopTimer.unref();
  setTimeout(runPvpTopWeeklyTick, 45_000).unref?.();

  const TURSO_CLOUD_TTL_MS = 60_000;
  const TURSO_CLOUD_ERR_TTL_MS = 15_000;
  const tursoCloudState = {
    key: "",
    data: null,
    resolvedOrgSlug: "",
    resolvedDbName: "",
    fetchedAt: 0,
    inFlight: null,
  };

  function getTursoPlatformConfig(meta) {
    const adminTok = admin_engine.normalizeTursoPlatformToken(meta?.platformApiToken || "");
    const envTok = admin_engine.normalizeTursoPlatformToken(process.env.TURSO_PLATFORM_TOKEN || process.env.TURSO_API_TOKEN || "");
    const token = adminTok || envTok;
    const tokenSource = adminTok ? "admin" : envTok ? "env" : "";
    const orgSlug = String(meta?.platformOrgSlug || process.env.TURSO_ORG || "").trim();
    const dbName = String(meta?.platformDbName || process.env.TURSO_DB_NAME || "").trim();
    return { token, tokenSource, orgSlug, dbName };
  }

  function decodeTursoJwtPayload(token) {
    try {
      const parts = String(token || "").split(".");
      if (parts.length !== 3) return null;
      const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
      const payload = JSON.parse(Buffer.from(b64 + pad, "base64").toString("utf8"));
      return payload && typeof payload === "object" ? payload : null;
    } catch {
      return null;
    }
  }

  function validateTursoPlatformTokenShape(token) {
    if (!token) return;
    if (/^(libsql|https?|wss?):\/\//i.test(token)) {
      throw new Error("Bạn đang dán URL Database thay vì Turso Platform API Token. Vào Turso Dashboard → API Tokens để lấy API Token.");
    }
    const parts = token.split(".");
    if (parts.length !== 3) {
      throw new Error("Token không đúng định dạng JWT của Turso Platform API Token (thiếu 3 phần header.payload.signature).");
    }
    const payload = decodeTursoJwtPayload(token);
    if (payload) {
      // Database tokens carry "a" ("rw"/"ro") or "p" (fine-grained DB permissions) without platform api token id format
      if (typeof payload.a === "string" || (payload.p && typeof payload.p === "object" && !Array.isArray(payload.p))) {
        throw new Error("Bạn đang dán nhầm Database Auth Token (dùng cho SQL). Hãy vào Turso Dashboard → Settings → API Tokens (hoặc chạy: turso auth api-tokens mint inuyasha-monitor) để tạo Platform API Token.");
      }
    }
  }

  async function fetchTursoPlatformJson(apiPath, token) {
    validateTursoPlatformTokenShape(token);
    const resp = await fetch(`https://api.turso.tech${apiPath}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined,
    });
    const text = await resp.text();
    let json = null;
    try { json = text ? JSON.parse(text) : {}; } catch { json = null; }
    if (!resp.ok) {
      const rawMsg = String((json && (json.error || json.message)) || `HTTP ${resp.status}`);
      if (/could not parse jwt id|invalid token|unauthorized/i.test(rawMsg)) {
        throw new Error(`Token không hợp lệ cho Turso Platform API (${rawMsg}). Đừng dùng Database Token; hãy vào app.turso.tech → Settings → API Tokens → Create Token (hoặc chạy: turso auth api-tokens mint inuyasha-monitor).`);
      }
      throw new Error(rawMsg);
    }
    return json || {};
  }

  function inferTursoCloudCandidates(token, preferredOrg, preferredDb, accountNote) {
    let tursoHost = "";
    try {
      if (turso?.pipelineUrl) tursoHost = new URL(turso.pipelineUrl).hostname.toLowerCase();
    } catch { /* ignore */ }
    const shortDb = String(turso?.dbName || "").toLowerCase();
    const payload = decodeTursoJwtPayload(token);

    const orgList = [];
    const addOrg = (v) => {
      const s = String(v || "").trim().toLowerCase();
      if (s && /^[a-z0-9][a-z0-9-]*$/i.test(s) && !orgList.includes(s)) orgList.push(s);
    };
    if (preferredOrg) addOrg(preferredOrg);
    if (payload) {
      addOrg(payload.org);
      addOrg(payload.organization);
      addOrg(payload.org_slug);
      addOrg(payload.orgSlug);
    }
    // Turso hostname / shortDb pattern: <dbName>-<orgSlug> (e.g. inuyasha-server-s3-huud09052009)
    const dbList = [];
    const addDb = (v) => {
      const s = String(v || "").trim().toLowerCase();
      if (s && !dbList.includes(s)) dbList.push(s);
    };
    if (preferredDb) addDb(preferredDb);
    const lastDash = shortDb.lastIndexOf("-");
    if (lastDash > 0 && lastDash < shortDb.length - 1) {
      addDb(shortDb.slice(0, lastDash));
      addOrg(shortDb.slice(lastDash + 1));
    }
    addDb(shortDb);
    const emailMatch = String(accountNote || "").match(/([a-z0-9][a-z0-9._-]*)@/i);
    if (emailMatch) {
      addOrg(emailMatch[1].replace(/[^a-z0-9-]/gi, ""));
    }
    return { tursoHost, shortDb, orgList, dbList };
  }

  function extractTursoUsageMetrics(usageRes, targetDbName = "") {
    const num = (obj, keys) => {
      if (!obj || typeof obj !== "object") return 0;
      for (const k of keys) {
        if (obj[k] !== undefined && obj[k] !== null && Number.isFinite(Number(obj[k]))) {
          return Math.max(0, Number(obj[k]));
        }
      }
      return 0;
    };
    const readBlock = (obj) => ({
      rowsRead: num(obj, ["rows_read", "rowsRead"]),
      rowsWritten: num(obj, ["rows_written", "rowsWritten"]),
      storageBytes: num(obj, ["storage_bytes", "storageBytes", "disk_usage_bytes"]),
      bytesSynced: num(obj, ["bytes_synced", "bytesSynced"]),
    });
    const sumMetrics = (a, b) => ({
      rowsRead: a.rowsRead + b.rowsRead,
      rowsWritten: a.rowsWritten + b.rowsWritten,
      storageBytes: a.storageBytes + b.storageBytes,
      bytesSynced: a.bytesSynced + b.bytesSynced,
    });
    const hasNonZero = (m) => m.rowsRead > 0 || m.rowsWritten > 0 || m.storageBytes > 0 || m.bytesSynced > 0;

    const candidates = [
      usageRes?.database?.total,
      usageRes?.total,
      usageRes?.database?.usage,
      usageRes?.usage,
      usageRes?.organization?.usage,
    ];
    for (const c of candidates) {
      const m = readBlock(c);
      if (hasNonZero(m)) return m;
    }
    const instances = usageRes?.database?.instances || usageRes?.instances;
    if (Array.isArray(instances) && instances.length > 0) {
      const summed = instances.reduce((acc, inst) => sumMetrics(acc, readBlock(inst?.usage || inst)), {
        rowsRead: 0, rowsWritten: 0, storageBytes: 0, bytesSynced: 0,
      });
      if (hasNonZero(summed)) return summed;
    }
    const orgDbs = usageRes?.databases || usageRes?.organization?.databases;
    if (Array.isArray(orgDbs) && orgDbs.length > 0) {
      const matched = targetDbName
        ? orgDbs.find((d) => String(d?.name || d?.Name || "").toLowerCase() === String(targetDbName).toLowerCase())
        : null;
      if (matched) {
        const m = readBlock(matched?.usage || matched?.total || matched);
        if (hasNonZero(m)) return m;
      }
      const summed = orgDbs.reduce((acc, d) => sumMetrics(acc, readBlock(d?.usage || d?.total || d)), {
        rowsRead: 0, rowsWritten: 0, storageBytes: 0, bytesSynced: 0,
      });
      if (hasNonZero(summed)) return summed;
    }
    return readBlock(candidates.find((c) => c && typeof c === "object") || {});
  }

  function buildTursoUsageWindows() {
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
    const tomorrow = new Date(now.getTime() + 86400_000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400_000);
    const fmt = (d) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
    return [
      `?from=${encodeURIComponent(fmt(monthStart))}&to=${encodeURIComponent(fmt(tomorrow))}`,
      "",
      `?from=${encodeURIComponent(fmt(thirtyDaysAgo))}&to=${encodeURIComponent(fmt(tomorrow))}`,
    ];
  }

  async function fetchBestTursoUsage(orgSlug, dbName, token) {
    const windows = buildTursoUsageWindows();
    let bestRes = null;
    let bestMetrics = { rowsRead: 0, rowsWritten: 0, storageBytes: 0, bytesSynced: 0 };
    let usedPath = "";

    for (const qs of windows) {
      const p = `/v1/organizations/${encodeURIComponent(orgSlug)}/databases/${encodeURIComponent(dbName)}/usage${qs}`;
      const res = await fetchTursoPlatformJson(p, token);
      const m = extractTursoUsageMetrics(res, dbName);
      if (!bestRes) {
        bestRes = res;
        bestMetrics = m;
        usedPath = p;
      }
      if (m.rowsRead > 0 || m.rowsWritten > 0 || m.storageBytes > 0) {
        return { usageRes: res, metrics: m, usedPath: p };
      }
    }

    // Also probe /v1/organizations/{org}/usage (org billing endpoint) when DB-level usage returns all zeroes
    try {
      const orgPath = `/v1/organizations/${encodeURIComponent(orgSlug)}/usage`;
      const orgUsageRes = await fetchTursoPlatformJson(orgPath, token);
      const om = extractTursoUsageMetrics(orgUsageRes, dbName);
      if (om.rowsRead > 0 || om.rowsWritten > 0 || om.storageBytes > 0) {
        return { usageRes: orgUsageRes, metrics: om, usedPath: orgPath };
      }
    } catch { /* group-scoped token may block org-level usage; ignore */ }

    return { usageRes: bestRes, metrics: bestMetrics, usedPath };
  }

  async function resolveTursoCloudTarget(token, preferredOrg, preferredDb, accountNote = "") {
    const { tursoHost, shortDb, orgList: inferredOrgs, dbList: inferredDbs } = inferTursoCloudCandidates(
      token,
      preferredOrg,
      preferredDb,
      accountNote
    );

    let orgCandidates = [];
    let isGroupScoped = false;
    if (preferredOrg) {
      orgCandidates = [preferredOrg];
    } else {
      try {
        const orgListRes = await fetchTursoPlatformJson("/v1/organizations", token);
        const rawOrgs = Array.isArray(orgListRes) ? orgListRes : (orgListRes.organizations || []);
        orgCandidates = rawOrgs.map((o) => String(o?.slug || o?.Slug || "").trim()).filter(Boolean);
      } catch (err) {
        const msg = String(err?.message || "");
        if (/group-scoped|org-level|forbidden|HTTP 403/i.test(msg)) {
          isGroupScoped = true;
          orgCandidates = inferredOrgs;
        } else {
          throw err;
        }
      }
    }
    if (orgCandidates.length === 0) {
      throw new Error(
        isGroupScoped
          ? "Token giới hạn nhóm (group-scoped): hãy điền 'Tên Org / Account' Turso vào ô bên cạnh (xem trong URL app.turso.tech/<tên-org>) hoặc tạo API Token không chọn Group."
          : "Không tìm thấy Organization nào từ Turso API Token này"
      );
    }

    if (preferredDb && preferredOrg) {
      return { orgSlug: preferredOrg, dbName: preferredDb, prefetchedUsage: null };
    }

    let lastErr = null;
    for (const org of orgCandidates) {
      let dbsRes = null;
      let dbListForbidden = false;
      try {
        dbsRes = await fetchTursoPlatformJson(`/v1/organizations/${encodeURIComponent(org)}/databases`, token);
      } catch (err) {
        lastErr = err;
        const msg = String(err?.message || "");
        if (/group-scoped|org-level|forbidden|HTTP 403|HTTP 404/i.test(msg)) {
          if (/group-scoped|org-level/i.test(msg)) isGroupScoped = true;
          dbListForbidden = true;
        } else {
          continue;
        }
      }

      if (dbsRes && !dbListForbidden) {
        const dbs = Array.isArray(dbsRes?.databases) ? dbsRes.databases : [];
        if (preferredDb) {
          const matchPref = dbs.find((d) => String(d?.Name || d?.name || "").toLowerCase() === preferredDb.toLowerCase());
          if (matchPref) return { orgSlug: org, dbName: String(matchPref.Name || matchPref.name), prefetchedUsage: null };
        }
        const matchHost = tursoHost
          ? dbs.find((d) => String(d?.Hostname || d?.hostname || "").toLowerCase() === tursoHost)
          : null;
        if (matchHost) return { orgSlug: org, dbName: String(matchHost.Name || matchHost.name), prefetchedUsage: null };

        const matchName = shortDb
          ? dbs.find((d) => {
              const dn = String(d?.Name || d?.name || "").toLowerCase();
              return dn && (shortDb === dn || shortDb.startsWith(dn + "-"));
            })
          : null;
        if (matchName) return { orgSlug: org, dbName: String(matchName.Name || matchName.name), prefetchedUsage: null };

        if (orgCandidates.length === 1 && dbs.length === 1) {
          const only = dbs[0];
          const nm = String(only?.Name || only?.name || "");
          if (nm) return { orgSlug: org, dbName: nm, prefetchedUsage: null };
        }
      }

      // Direct usage probe (works for group-scoped tokens when /databases list is blocked!)
      for (const dbCand of inferredDbs) {
        try {
          const qs = buildTursoUsageWindows()[0];
          const usageRes = await fetchTursoPlatformJson(
            `/v1/organizations/${encodeURIComponent(org)}/databases/${encodeURIComponent(dbCand)}/usage${qs}`,
            token
          );
          if (usageRes && (usageRes.database || usageRes.total || usageRes.uuid || usageRes.instances)) {
            return { orgSlug: org, dbName: dbCand, prefetchedUsage: usageRes };
          }
        } catch (uErr) {
          lastErr = uErr;
        }
      }
    }

    if (isGroupScoped) {
      throw new Error(
        `Group-scoped token không dò tự động được (đã thử org: ${orgCandidates.join(", ") || "?"}). Hãy nhập đúng Tên Org Turso (phần sau app.turso.tech/ trên trình duyệt) hoặc tạo API Token cấp Organization.`
      );
    }
    throw new Error(
      lastErr?.message ||
        `Không khớp được database "${turso?.dbName || "?"}" trong organization (${orgCandidates.join(", ")})`
    );
  }

  async function refreshTursoCloudUsage(conn, { force = false } = {}) {
    const meta = admin_engine.getTursoMeta(conn);
    const cfg = getTursoPlatformConfig(meta);
    if (!cfg.token) {
      tursoCloudState.key = "";
      tursoCloudState.data = null;
      tursoCloudState.resolvedOrgSlug = "";
      tursoCloudState.resolvedDbName = "";
      tursoCloudState.fetchedAt = 0;
      return null;
    }
    const cfgKey = `${cfg.token}|${cfg.orgSlug}|${cfg.dbName}`;
    if (tursoCloudState.key !== cfgKey) {
      tursoCloudState.key = cfgKey;
      tursoCloudState.data = null;
      tursoCloudState.resolvedOrgSlug = "";
      tursoCloudState.resolvedDbName = "";
      tursoCloudState.fetchedAt = 0;
    }
    const ageMs = Date.now() - tursoCloudState.fetchedAt;
    const ttl = tursoCloudState.data?.ok ? TURSO_CLOUD_TTL_MS : TURSO_CLOUD_ERR_TTL_MS;
    if (!force && tursoCloudState.data && ageMs < ttl) {
      return tursoCloudState.data;
    }
    if (tursoCloudState.inFlight) {
      return await tursoCloudState.inFlight;
    }

    const run = (async () => {
      try {
        let orgSlug = cfg.orgSlug || tursoCloudState.resolvedOrgSlug;
        let dbName = cfg.dbName || tursoCloudState.resolvedDbName;
        let usageRes = null;
        let metrics = null;
        let usedPath = "";
        if (!orgSlug || !dbName) {
          const target = await resolveTursoCloudTarget(cfg.token, cfg.orgSlug, cfg.dbName, meta?.accountNote || "");
          orgSlug = target.orgSlug;
          dbName = target.dbName;
          if (target.prefetchedUsage) {
            const pm = extractTursoUsageMetrics(target.prefetchedUsage, dbName);
            if (pm.rowsRead > 0 || pm.rowsWritten > 0 || pm.storageBytes > 0) {
              usageRes = target.prefetchedUsage;
              metrics = pm;
              usedPath = "prefetch";
            }
          }
        }
        if (!usageRes) {
          try {
            const fetched = await fetchBestTursoUsage(orgSlug, dbName, cfg.token);
            usageRes = fetched.usageRes;
            metrics = fetched.metrics;
            usedPath = fetched.usedPath;
          } catch (err) {
            if (tursoCloudState.resolvedOrgSlug || tursoCloudState.resolvedDbName) {
              const target = await resolveTursoCloudTarget(cfg.token, cfg.orgSlug, cfg.dbName, meta?.accountNote || "");
              orgSlug = target.orgSlug;
              dbName = target.dbName;
              const fetched = await fetchBestTursoUsage(orgSlug, dbName, cfg.token);
              usageRes = fetched.usageRes;
              metrics = fetched.metrics;
              usedPath = fetched.usedPath;
            } else {
              throw err;
            }
          }
        }
        const m = metrics || extractTursoUsageMetrics(usageRes, dbName);
        const storageBytes = m.storageBytes;
        const rawKeys = usageRes && typeof usageRes === "object" ? Object.keys(usageRes).join(",") : "";
        const dbKeys = usageRes?.database && typeof usageRes.database === "object" ? Object.keys(usageRes.database).join(",") : "";
        const cloudData = {
          ok: true,
          syncedAt: Date.now(),
          orgSlug,
          dbName,
          rowsRead: m.rowsRead,
          rowsWritten: m.rowsWritten,
          storageBytes,
          storageMb: Number((storageBytes / (1024 * 1024)).toFixed(2)),
          bytesSynced: m.bytesSynced,
          usedPath,
          rawKeys: `${rawKeys}${dbKeys ? `[${dbKeys}]` : ""}`,
          error: null,
        };
        tursoCloudState.resolvedOrgSlug = orgSlug;
        tursoCloudState.resolvedDbName = dbName;
        tursoCloudState.data = cloudData;
        tursoCloudState.fetchedAt = Date.now();
        return cloudData;
      } catch (err) {
        const errData = {
          ok: false,
          syncedAt: Date.now(),
          orgSlug: cfg.orgSlug || tursoCloudState.resolvedOrgSlug || "",
          dbName: cfg.dbName || tursoCloudState.resolvedDbName || "",
          error: String(err?.message || err || "Lỗi kết nối Turso Platform API"),
        };
        tursoCloudState.data = errData;
        tursoCloudState.fetchedAt = Date.now();
        return errData;
      } finally {
        tursoCloudState.inFlight = null;
      }
    })();

    tursoCloudState.inFlight = run;
    return await run;
  }

  const _cachedStaticHostSpecs = (() => {
    const cpus = os.cpus() || [];
    const totalMemMb = Math.round(os.totalmem() / (1024 * 1024));
    return {
      hostname: os.hostname(),
      osType: os.type(),
      osPlatform: process.platform,
      osRelease: os.release(),
      osArch: os.arch(),
      cpuModel: String(cpus[0]?.model || "Unknown CPU").trim(),
      cpuCores: cpus.length,
      cpuSpeedMhz: Number(cpus[0]?.speed || 0),
      hostRamTotalMb: totalMemMb,
      nodeVersion: process.version,
      pid: process.pid,
    };
  })();

  function buildHostSpecsSnapshot() {
    const mem = process.memoryUsage();
    const freeMb = Math.round(os.freemem() / (1024 * 1024));
    const totalMb = Math.max(1, _cachedStaticHostSpecs.hostRamTotalMb);
    const usedMb = Math.max(0, totalMb - freeMb);
    const hostedByServer = {};
    if (clusterBalancer && clusterBalancer.hostedGuests) {
      for (const g of clusterBalancer.hostedGuests.values()) {
        const k = `S${Number(g?.homeServerId || 1)}`;
        hostedByServer[k] = (hostedByServer[k] || 0) + 1;
      }
    }
    return {
      ..._cachedStaticHostSpecs,
      nodeId: snapshotStore?.nodeId || process.env.INU_NODE_ID || "",
      overflowWorkerMode: isOverflowWorkerMode,
      maxHostedGuests: clusterBalancer?.maxHostedGuests || 0,
      hostedGuestsByServer: hostedByServer,
      osUptimeSec: Math.floor(os.uptime()),
      hostRamFreeMb: freeMb,
      hostRamUsedMb: usedMb,
      hostRamPct: Number(((usedMb / totalMb) * 100).toFixed(1)),
      nodeRssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      nodeHeapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
      nodeHeapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
      nodeExternalMb: Number((mem.external / (1024 * 1024)).toFixed(1)),
      nodeArrayBuffersMb: Number(((mem.arrayBuffers || 0) / (1024 * 1024)).toFixed(1)),
      loadAvg: (os.loadavg() || []).map((v) => Number(Number(v || 0).toFixed(2))),
    };
  }

  function buildAdminMetricsPayload(conn) {
    const latest = metricsHistory[metricsHistory.length - 1] || sampleRuntimeMetrics();
    const uptimeSec = Math.max(1, Math.floor((Date.now() - tursoStats.startedAt) / 1000));
    let storageBytes = 0;
    try {
      const pc = conn.execute("PRAGMA page_count").fetchone();
      const ps = conn.execute("PRAGMA page_size").fetchone();
      const pages = Number(pc?.page_count ?? Object.values(pc || {})[0] ?? 0);
      const pageSize = Number(ps?.page_size ?? Object.values(ps || {})[0] ?? 4096);
      storageBytes = Math.max(0, pages * pageSize);
    } catch {
      try {
        storageBytes = fs.statSync(opts.db).size;
      } catch { /* ignore */ }
    }
    const presence = buildAdminPresenceSnapshot();
    const tm = turso?.metrics || { requests: 0, rowsRead: 0, rowsWritten: 0, bytesSynced: 0, lastSyncAt: 0 };
    const meta = admin_engine.getTursoMeta(conn);
    const platformCfg = getTursoPlatformConfig(meta);
    const curMonth = new Date().toISOString().slice(0, 7);
    if (tursoMetaMonth !== curMonth) {
      tursoMetaMonth = curMonth;
      tursoCheckpointedRead = Number(tm.rowsRead || 0);
      tursoCheckpointedWrite = Number(tm.rowsWritten || 0);
    }
    const deltaR = Math.max(0, Number(tm.rowsRead || 0) - tursoCheckpointedRead);
    const deltaW = Math.max(0, Number(tm.rowsWritten || 0) - tursoCheckpointedWrite);
    const cloudOk = tursoCloudState.data?.ok ? tursoCloudState.data : null;
    const monthlyRowsRead = cloudOk ? cloudOk.rowsRead : Math.max(0, Number(meta.readAccumulated || 0) + deltaR);
    const monthlyRowsWritten = cloudOk ? cloudOk.rowsWritten : Math.max(0, Number(meta.writeAccumulated || 0) + deltaW);
    const storageMb = cloudOk ? cloudOk.storageMb : Number((storageBytes / (1024 * 1024)).toFixed(2));
    return {
      ok: true,
      server: {
        version: APP_VERSION,
        uptimeSec,
        nodeVersion: process.version,
        platform: process.platform,
        renderService: process.env.RENDER_SERVICE_NAME || "",
        cpuCoresLimit: Number(containerLimits.cpuCoresLimit.toFixed(2)),
        memLimitMb: Math.round(containerLimits.memLimitBytes / (1024 * 1024)),
        rssMb: latest.rssMb,
        heapUsedMb: latest.heapUsedMb,
        cpuPct: latest.cpuPct,
        memPct: latest.memPct,
        eventLoopLagMs: latest.eventLoopLagMs,
        reqPerMin: latest.reqPerMin,
        totalRequests: totalHttpRequests,
        activePlayersOnline: presence.onlinePlayerIds.length,
        wsClients: realChatClientCount(),
        dbMode: turso ? (tursoHydrated ? "sqlite+turso-sync" : "sqlite-hydrating") : "sqlite",
      },
      turso: {
        configured: Boolean(turso),
        hydrated: Boolean(!turso || tursoHydrated),
        databaseName: turso?.dbName || path.basename(String(opts.db || "inuyasha.db")),
        rowsRead: tm.rowsRead,
        rowsWritten: tm.rowsWritten,
        bytesSynced: tm.bytesSynced,
        httpRequests: tm.requests,
        lastSyncAt: tm.lastSyncAt,
        lastError: tursoLastError || null,
        storageBytes,
        storageMb: Number((storageBytes / (1024 * 1024)).toFixed(2)),
        queuePending: tursoWriteQueue.length,
        flushDebounceMs: TURSO_FLUSH_DEBOUNCE_MS,
        ...tursoStats,
        ...(snapshotStore ? { snapshotStats: snapshotStore.getStats() } : {}),
      },
      tursoMeta: {
        accountNote: meta.accountNote || "",
        cycleMonth: meta.cycleMonth || curMonth,
        readLimit: meta.readLimit,
        writeLimit: meta.writeLimit,
        storageLimitMb: meta.storageLimitMb,
        monthlyRowsRead,
        monthlyRowsWritten,
        readRemaining: Math.max(0, meta.readLimit - monthlyRowsRead),
        writeRemaining: Math.max(0, meta.writeLimit - monthlyRowsWritten),
        storageRemainingMb: Number(Math.max(0, meta.storageLimitMb - storageMb).toFixed(2)),
        hasPlatformToken: Boolean(platformCfg.token),
        platformTokenSource: platformCfg.tokenSource,
        platformTokenMasked: admin_engine.maskSecretToken(platformCfg.token),
        platformOrgSlug: meta.platformOrgSlug || tursoCloudState.resolvedOrgSlug || platformCfg.orgSlug || "",
        platformDbName: meta.platformDbName || tursoCloudState.resolvedDbName || platformCfg.dbName || "",
        updatedAt: meta.updatedAt || 0,
      },
      tursoCloud: tursoCloudState.data || null,
      clusterBalancer: clusterBalancer ? clusterBalancer.getHealthStats() : null,
      hostSpecs: buildHostSpecsSnapshot(),
      history: metricsHistory,
    };
  }

  const server = http.createServer(async (req, res) => {
    totalHttpRequests++;
    res._acceptsGzip = /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));
    if (req.method === "OPTIONS") {
      res.writeHead(204, corsHeaders());
      res.end();
      return;
    }
    if (shuttingDown) {
      if (req.method === "HEAD") {
        res.writeHead(503, { ...corsHeaders(), Connection: "close", "Content-Type": "application/json; charset=utf-8" });
        res.end();
        return;
      }
      sendJson(
        res,
        { ok: false, Status: -1, Code: 503, Message: "Máy chủ đang khởi động lại, vui lòng thử lại sau!", error: "Server is shutting down" },
        503,
        { Connection: "close" }
      );
      return;
    }
    if (leasePaused && !/^\/api\/health(?:[?#]|$)/i.test(String(req.url || ""))) {
      sendJson(
        res,
        { ok: false, Status: -1, Code: 503, Message: "Máy chủ tạm dừng vì mất kết nối kho dữ liệu, sẽ tự chạy lại khi có kết nối. Vui lòng chờ ít phút!", error: "Máy chủ tạm dừng vì mất kết nối kho dữ liệu" },
        503,
        { Connection: "close" }
      );
      return;
    }
    if (leaseStandby && !/^\/api\/health(?:[?#]|$)/i.test(String(req.url || ""))) {
      const proxyTarget = process.env.INU_STANDBY_PROXY === "0" ? null : resolveProxyTarget(nodeLease?.snapshot().holder);
      if (proxyTarget) {
        proxyHttp(req, res, proxyTarget);
        return;
      }
      sendJson(
        res,
        { ok: false, Status: -1, Code: 503, Message: "Máy chủ dự phòng đang chờ, vui lòng thử lại!", error: "Standby node (lease held elsewhere)" },
        503,
        { Connection: "close" }
      );
      return;
    }
    beginInFlightOp();
    try {

      const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
      const urlPath = parsedUrl.pathname;
      const pathLower = urlPath.toLowerCase();

      // ---- ADMIN API (/api/admin/*) — Full parity with worker.js ----
      if (pathLower.startsWith("/api/admin/")) {
        const expectedSecret = String(process.env.ADMIN_SECRET || process.env.ADMIN_KEY || "").trim();
        if (!expectedSecret) {
          return sendJson(res, { ok: false, error: "ADMIN_SECRET / ADMIN_KEY chưa được cấu hình trên Render" }, 503);
        }
        // Đăng nhập tài khoản quản trị phụ (không cần Admin token)
        if (pathLower === "/api/admin/staff/login" && req.method === "POST") {
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, error: "Máy chủ đang khởi động, vui lòng thử lại sau vài giây" }, 503);
          }
          let loginBody = {};
          try { loginBody = JSON.parse((await readBody(req, 8 * 1024)) || "{}") || {}; } catch {
            return sendJson(res, { ok: false, error: "Payload JSON không hợp lệ!" }, 400);
          }
          const loginDb = makeRequestDb(db.getConnection());
          try {
            const ip = getTrustedClientIp(req);
            const result = adminStaff.loginStaff(loginDb.conn, { username: loginBody.username, password: loginBody.password, ip }, expectedSecret);
            await loginDb.flushWritesFast();
            return sendJson(res, { ok: true, ...result }, 200);
          } catch (error) {
            return sendJson(res, { ok: false, error: error?.message || "Đăng nhập thất bại" }, 401);
          } finally {
            loginDb.cleanup();
          }
        }
        const providedKey = String(req.headers["x-admin-key"] || "").trim();
        let match = providedKey.length === expectedSecret.length;
        for (let i = 0; i < Math.max(providedKey.length, expectedSecret.length); i++) {
          if ((providedKey.charCodeAt(i) || 0) !== (expectedSecret.charCodeAt(i) || 0)) match = false;
        }
        // Tài khoản quản trị phụ: token ký HMAC, quyền giới hạn theo tab
        let staffCtx = null;
        if (!match && adminStaff.isStaffToken(providedKey)) {
          const staffConn = db.getConnection();
          try {
            staffCtx = adminStaff.verifyStaffToken(staffConn, providedKey, expectedSecret);
          } finally {
            try { staffConn.close(); } catch {}
          }
          if (!staffCtx) {
            return sendJson(res, { ok: false, error: "Phiên tài khoản đã hết hạn hoặc bị thu hồi, vui lòng đăng nhập lại" }, 401);
          }
          match = true;
        }
        if (!match) {
          return sendJson(res, { ok: false, error: "Sai mã bảo mật Admin (Unauthorized)" }, 401);
        }
        if (turso && !tursoHydrated) {
          return sendJson(
            res,
            {
              ok: false,
              error: "Máy chủ đang khởi động và đồng bộ dữ liệu từ Turso, vui lòng đợi 5-10 giây rồi thử lại!",
            },
            503
          );
        }
        const sub = pathLower.slice("/api/admin/".length);
        if (staffCtx && !adminStaff.staffRouteAllowed(staffCtx, sub, req.method)) {
          return sendJson(res, { ok: false, error: "Tài khoản của bạn không có quyền với chức năng này" }, 403);
        }
        const resetExport = sub === "server-reset/export" && req.method === "GET";
        const resetImport = sub === "server-reset/import" && req.method === "POST";
        const resetMutation = req.method === "POST" &&
          (sub === "server-reset/execute" || sub === "server-reset/restore");
        const resetFailure = (message, error) => {
          const detail = String(error?.message ?? error)
            .replace(/\bBearer(?:['"]?\s*[:=]\s*['"]?|\s+)[^\s<>"',;]+/gi, "Bearer [đã ẩn]")
            .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token đã ẩn]")
            .replace(/(?:\b[a-z][a-z\d+.-]*:\/\/|\/\/|\bwww\.)[^\s<>"']+/gi, "[URL đã ẩn]")
            .slice(0, 300);
          return `${message}: ${detail}`;
        };

        if ((resetExport || resetImport || resetMutation) && (resetBusy || resetting || shuttingDown)) {
          const error = resetBusy
            ? `Máy chủ đang ${resetBusy} (đã ${Math.floor((Date.now() - resetBusySince) / 1000)} giây), đợi xong rồi thử lại`
            : "Máy chủ đang tắt, vui lòng thử lại sau";
          return sendJson(res, { ok: false, error }, 503);
        }

        if (resetExport || resetImport) {
          resetBusy = resetExport ? "tải file .db" : "nạp file .db";
          resetBusySince = Date.now();
          const isCancelled = () => resetExport && (res.closed || res.destroyed);
          let tempDir;
          let conn;
          try {
            const host = String(process.env.RENDER_EXTERNAL_HOSTNAME || os.hostname()).trim().toLowerCase();
            let upload;
            if (resetImport) {
              try {
                upload = JSON.parse(await readBody(req, 80 * 1024 * 1024, false));
              } catch (error) {
                if (error.status === 413) {
                  return sendJson(res, { ok: false, error: "Dung lượng yêu cầu vượt quá 80 MB" },
                    413, { Connection: "close" });
                }
                return sendJson(res, { ok: false, error: "Payload JSON không hợp lệ!" }, 400);
              }
              if (upload?.confirm !== "NAPFILE" || typeof upload.file !== "string" ||
                  upload.file.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(upload.file)) {
                return sendJson(res, { ok: false, error: "Cần confirm NAPFILE và file SQLite mã hóa base64" }, 400);
              }
            } else {
              try {
                const deadline = Date.now() + 30_000;
                while (snapshotStore?.flushing || snapshotStore?.inFlightFlushByPlayer.size) {
                  if (isCancelled()) return;
                  if (Date.now() >= deadline) throw new Error("Snapshot flush timed out");
                  await new Promise((resolve) => setTimeout(resolve, 50));
                }
                if (isCancelled()) return;
                const snapshots = await snapshotStore?.flushDue({ force: true });
                if (isCancelled()) return;
                if (snapshots && !snapshots.ok) throw new Error("Snapshot flush failed");

                const drained = await drainTursoQueue({ requireComplete: true });
                await tursoWriteLockTail;
                if (isCancelled()) return;
                if (!drained.ok || tursoWriteQueue.length || tursoStats.droppedErrors) {
                  throw new Error("Turso write queue is incomplete");
                }
              } catch (error) {
                if (isCancelled()) return;
                console.error("[ServerReset] Export flush failed", error);
                return sendJson(res, {
                  ok: false,
                  error: resetFailure("Chưa ghi đầy đủ snapshot hoặc hàng đợi Turso, vui lòng thử lại", error),
                }, 503);
              }
            }

            tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "inu-server-reset-"));
            const file = path.join(tempDir, "backup.db");
            conn = db.getConnection();
            if (resetImport) {
              fs.writeFileSync(file, Buffer.from(upload.file, "base64"));
              return sendJson(res, await importServerReset(
                conn, turso, file, host, admin_engine.formatVietnamTime
              ));
            }

            const createdAt = Math.floor(Date.now() / 1000);
            await exportServerReset(conn, turso, file, host, createdAt, isCancelled);
            if (isCancelled()) return;
            const stamp = admin_engine.formatVietnamTime(createdAt).slice(0, 16)
              .replace(/[-:]/g, "").replace(" ", "-");
            const filename = `inuyasha-${host.replace(/[^a-z0-9.-]/g, "_")}-${stamp}.db`;
            res.writeHead(200, {
              ...corsHeaders(),
              "Access-Control-Expose-Headers": "Content-Disposition",
              "Cache-Control": "no-store",
              "Content-Type": "application/octet-stream",
              "Content-Disposition": `attachment; filename="${filename}"`,
              "Content-Length": String(fs.statSync(file).size),
            });
            await pipeline(fs.createReadStream(file), res);
            return;
          } catch (error) {
            if (isCancelled()) return;
            console.error("[ServerReset] Backup transfer failed", error);
            if (res.headersSent || res.destroyed) {
              if (!res.destroyed) res.destroy(error);
              return;
            }
            return sendJson(res, {
              ok: false,
              error: resetFailure("Thao tác với file sao lưu thất bại", error),
            }, error.status || 500);
          } finally {
            try {
              conn?.close();
            } finally {
              try {
                if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3 });
              } catch (error) {
                console.error("[ServerReset] Could not remove temporary backup", error);
              } finally {
                resetBusy = "";
              }
            }
          }
        }

        let body = {};
        let bodyStr = "";
        if (req.method === "POST") {
          const maxAdminBytes =
            sub === "servers/import" || sub === "backup/restore" || sub === "backup/import" ? 25 * 1024 * 1024 : 2 * 1024 * 1024;
          if (resetMutation) {
            resetBusy = "reset/khôi phục";
            resetBusySince = Date.now();
          }
          try {
            bodyStr = await readBody(req, maxAdminBytes);
          } finally {
            if (resetMutation) resetBusy = "";
          }
          if (bodyStr) {
            try { body = JSON.parse(bodyStr); } catch {
              return sendJson(res, { ok: false, error: "Payload JSON không hợp lệ!" }, 400);
            }
            if (body === null) {
              return sendJson(res, { ok: false, error: "Payload JSON không hợp lệ!" }, 400);
            }
          }
        }

        if (sub.startsWith("server-reset/")) {
          const action = sub.slice("server-reset/".length);
          if (resetting || shuttingDown) {
            return sendJson(res, { ok: false, error: "Máy chủ đang bảo trì" }, 503);
          }
          if (action === "preview" && req.method === "GET") {
            const conn = db.getConnection();
            try {
              return sendJson(res, await previewServerReset(conn, turso));
            } catch (error) {
              console.error("[ServerReset] Preview failed", error);
              return sendJson(res, { ok: false, error: "Không đọc được dữ liệu reset" }, 500);
            } finally {
              conn.close();
            }
          }
          if (!["execute", "restore"].includes(action) || req.method !== "POST") {
            return sendJson(res, { ok: false, error: "Route reset không hợp lệ" }, 405);
          }
          try {
            validateServerReset(action, body);
          } catch (error) {
            return sendJson(res, { ok: false, error: error.message }, error.status);
          }
          if (!turso && opts.db === ":memory:") {
            return sendJson(res, { ok: false, error: "Cần SQLite trên đĩa để giữ backup sau khi khởi động lại" }, 503);
          }

          resetBusy = "reset/khôi phục";
          resetting = true;
          shuttingDown = true;
          const dropped = tursoStats.droppedErrors;
          const snapshotWasStopping = snapshotStore?.shuttingDown;
          const balancerWasStopping = clusterBalancer?.shuttingDown;
          if (snapshotStore) {
            snapshotStore.shuttingDown = true;
            snapshotStore.stopTimer();
          }
          if (clusterBalancer) {
            clusterBalancer.shuttingDown = true;
            clusterBalancer.stopGuestSyncTimer();
          }
          if (tursoFlushTimer) {
            clearTimeout(tursoFlushTimer);
            tursoFlushTimer = null;
          }

          let restart = false;
          let conn;
          try {
            const deadline = Date.now() + 30_000;
            const draining = drainTursoQueue({ noRetryTimer: true });
            // Keep the first drain result even if it finishes while requests are settling.
            void draining.catch(() => {});
            while (inFlightOps > 1 || activeAdminFlushes.size > 0 ||
                   snapshotStore?.flushing || snapshotStore?.evicting ||
                   snapshotStore?.inFlightLoads.size || snapshotStore?.inFlightFlushByPlayer.size ||
                   clusterBalancer?.guestSyncing || clusterBalancer?.guestSyncTails.size ||
                   tursoRehydrateInFlight || _autoUpdateState.inProgress) {
              if (Date.now() >= deadline) {
                throw Object.assign(new Error("Hết thời gian chờ tác vụ đang ghi"), { status: 503 });
              }
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
            const first = await draining;
            const last = await drainTursoQueue({ noRetryTimer: true });
            await tursoWriteLockTail;
            if (!first.ok || !last.ok || tursoWriteQueue.length || dropped || tursoStats.droppedErrors) {
              throw Object.assign(new Error("Turso write queue chưa được ghi đầy đủ"), { status: 503 });
            }

            godDomainWs?.shutdown();
            conn = db.getConnection();
            const result = await applyServerReset(conn, turso, action, body, {
              requireRestart: () => { restart = true; },
              appendAuditLog: admin_engine.appendAuditLog,
              formatVietnamTime: admin_engine.formatVietnamTime,
            });
            return sendJson(res, result, 200, { Connection: "close" });
          } catch (error) {
            console.error("[ServerReset] Operation failed", error);
            return sendJson(res, {
              ok: false,
              error: resetFailure("Thao tác reset thất bại", error),
            }, error.status || 500, { Connection: "close" });
          } finally {
            conn?.close();
            if (restart) {
              tursoWriteQueue.length = 0;
              snapshotStore?.dirtyPlayers.clear();
              clusterBalancer?.hostedGuests.clear();
              clusterBalancer?.loanedOutGuests.clear();

              let exitTimer;
              const exitAfterResponse = () => {
                if (exitTimer) return;
                // accounts.created_at is recorded in whole seconds.
                exitTimer = setTimeout(() => {
                  try {
                    if (!process.env.RENDER &&
                        !/^(1|true|yes|on)$/i.test(String(process.env.INU_SUPERVISED || ""))) {
                      const child = spawn(process.execPath, process.argv.slice(1), {
                        cwd: WEB_ROOT,
                        env: process.env,
                        detached: true,
                        stdio: "inherit",
                        windowsHide: true,
                      });
                      child.unref();
                    }
                  } finally {
                    process.exit(0);
                  }
                }, 1100);
              };
              if (res.writableFinished || res.destroyed) exitAfterResponse();
              else {
                res.once("finish", exitAfterResponse);
                res.once("close", exitAfterResponse);
              }
            } else {
              resetBusy = "";
              resetting = false;
              shuttingDown = false;
              if (snapshotStore) {
                snapshotStore.shuttingDown = snapshotWasStopping;
                snapshotStore.ensureTimer();
              }
              if (clusterBalancer) {
                clusterBalancer.shuttingDown = balancerWasStopping;
                clusterBalancer.ensureGuestSyncTimer();
              }
              scheduleTursoRetryTimer();
            }
          }
        }

        // Idempotency / duplicate-click guard for admin POST mutations
        const idemInfo = req.method === "POST" ? resolveAdminIdempotency(sub, req, bodyStr) : null;
        if (idemInfo) {
          const existing = adminIdempotencyCache.get(idemInfo.key);
          const nowMs = Date.now();
          if (existing) {
            if (existing.promise) {
              const resp = await existing.promise;
              return sendJson(res, resp.data, resp.status, { "X-Idempotency-Replayed": "in-flight" });
            }
            if (existing.response && existing.expires > nowMs) {
              return sendJson(res, existing.response.data, existing.response.status, { "X-Idempotency-Replayed": "cache" });
            }
            adminIdempotencyCache.delete(idemInfo.key);
          }
        }

        if (clusterBalancer && clusterBalancer.loanedOutGuests.size > 0) {
          const admPid = String(
            body?.playerId || body?.PlayerId || parsedUrl.searchParams.get("playerId") || ""
          ).trim();
          if (admPid && clusterBalancer.isLoanedOut(admPid)) {
            await clusterBalancer.recallLoanedPlayer(admPid).catch(() => {});
          }
        }

        const runAdminRoute = async () => {
          const reqDb = makeRequestDb(db.getConnection());
          try {
            const conn = reqDb.conn;
            const flushWrites = reqDb.flushWritesFast;
            qaAccounts.qaRefresh(conn);
            if (sub === "staff/me" && req.method === "GET") {
              return { status: 200, data: { ok: true, staff: staffCtx || null } };
            }
            if (sub === "staff") {
              if (staffCtx) return { status: 403, data: { ok: false, error: "Chỉ Admin token mới quản lý tài khoản phụ" } };
              if (req.method === "GET") return { status: 200, data: { ok: true, ...adminStaff.listStaff(conn) } };
              if (req.method === "POST") {
                try {
                  const result = adminStaff.manageStaff(conn, body);
                  admin_engine.appendAuditLog(conn, { action: `staff.${String(body?.action || "")}`, category: "system",
                    summary: `Tài khoản quản trị phụ: ${String(body?.action || "")} ${String(body?.username || "")}` });
                  await flushWrites();
                  return { status: 200, data: { ok: true, ...result } };
                } catch (error) {
                  return { status: 400, data: { ok: false, error: error?.message || String(error) } };
                }
              }
            }
            if (staffCtx) {
              const denied = adminStaff.staffBodyCheck(staffCtx, sub, req.method, body);
              if (denied) return { status: 403, data: { ok: false, error: denied } };
              if (req.method !== "GET") {
                try {
                  admin_engine.appendAuditLog(conn, { action: `staff.${sub}`, category: "staff",
                    summary: `[${staffCtx.username}] ${req.method} ${sub}${body?.target ? " -> " + String(body.target).slice(0, 40) : ""}` });
                } catch {}
              }
            }
            if (sub === "qa-accounts" && req.method === "GET") {
              return { status: 200, data: { ok: true, accounts: qaAccounts.listQaAccounts(conn) } };
            }
            if (sub === "qa-accounts" && req.method === "POST") {
              try {
                const action = String(body?.action || "");
                let result;
                if (action === "create") result = qaAccounts.createQaAccount(conn, { accountKey: body.accountKey, password: body.password, note: body.note });
                else if (action === "mark") result = qaAccounts.markQaAccount(conn, { accountKey: body.accountKey, note: body.note });
                else if (action === "unmark") result = qaAccounts.unmarkQaAccount(conn, body.accountId);
                else if (action === "grant") result = qaAccounts.grantQaKit(conn, String(body.playerId || ""), {
                  equips: body.equips !== false, heroes: body.heroes !== false, currency: body.currency !== false,
                });
                else return { status: 400, data: { ok: false, error: "Hành động không hợp lệ" } };
                admin_engine.appendAuditLog(conn, { action: `qa.${action}`, category: "players", summary: `Tài khoản QA: ${action}`,
                  detail: { accountKey: body.accountKey, accountId: body.accountId, playerId: body.playerId } });
                await flushWrites();
                return { status: 200, data: { ok: true, result } };
              } catch (error) {
                return { status: 400, data: { ok: false, error: error?.message || String(error) } };
              }
            }
            if (req.method !== "GET") resourceLedger.ledgerSetSource(conn, `admin:${req.method} ${sub}`);
            if (sub === "dashboard" && req.method === "GET") {
              const prunedEvents = admin_engine.pruneExpiredAdminEvents(conn, undefined, settleTimedRankEventHook);
              if (prunedEvents.removed > 0) {
                await flushWrites();
                broadcastLiveUpdate(conn, "events");
              }
              const presence = buildAdminPresenceSnapshot();
              const dash = admin_engine.getAdminDashboard(conn, {
                chatOnline: realChatClientCount(),
                onlinePlayerIds: presence.onlinePlayerIds,
                lastSeenMap: presence.lastSeenMap,
                serverNow: presence.nowSec,
                dbMode: tursoHydrated ? "render-turso" : "render-sqlite",
                version: APP_VERSION,
              });
              dash.chatHistory = (chatHistory.world || []).slice(-60);
              return { status: 200, data: { ok: true, data: dash } };
            }
            if (sub === "metrics" && req.method === "GET") {
              const forceCloud = parsedUrl.searchParams.get("forceCloud") === "1";
              const metaNow = admin_engine.getTursoMeta(conn);
              const pCfg = getTursoPlatformConfig(metaNow);
              if (pCfg.token) {
                if (forceCloud || !tursoCloudState.fetchedAt) {
                  await refreshTursoCloudUsage(conn, { force: forceCloud });
                } else {
                  const age = Date.now() - tursoCloudState.fetchedAt;
                  const ttl = tursoCloudState.data?.ok ? TURSO_CLOUD_TTL_MS : TURSO_CLOUD_ERR_TTL_MS;
                  if (age >= ttl) {
                    void refreshTursoCloudUsage(conn, { force: false });
                  }
                }
              }
              return { status: 200, data: buildAdminMetricsPayload(conn) };
            }
            if (sub === "turso/flush" && req.method === "POST") {
              await drainTursoQueue();
              if (snapshotStore && snapshotStore.isEnabled()) {
                await snapshotStore.flushDue({ force: true });
              }
              return { status: 200, data: buildAdminMetricsPayload(conn) };
            }
            if (sub === "snapshot/config" && req.method === "GET") {
              const cfg = snapshotStore ? snapshotStore.getRuntimeConfig() : loadSnapshotRuntimeConfig(conn);
              return {
                status: 200,
                data: {
                  ok: true,
                  config: cfg,
                  stats: snapshotStore ? snapshotStore.getStats() : null,
                },
              };
            }
            if (sub === "snapshot/config" && req.method === "POST") {
              const saved = saveSnapshotRuntimeConfig(conn, body || {});
              if (snapshotStore) {
                snapshotStore.applyRuntimeConfig(saved);
              }
              if (clusterBalancer && saved?.overflowPolicy) {
                clusterBalancer.applyPolicy(saved.overflowPolicy);
              }
              admin_engine.appendAuditLog(conn, {
                action: "snapshot.config",
                category: "system",
                summary: `Cập nhật Snapshot/LRU: Flush=${saved.flushMode === "manual" ? `Thủ công (${Math.round(saved.flushIntervalMs / 1000)}s)` : `Tự động (${Math.round(saved.autoMinFlushMs / 1000)}s-${Math.round(saved.autoMaxFlushMs / 1000)}s)`} · LazyLRU=${saved.lazyMode ? `BẬT (cap ${saved.maxRamPlayers})` : "TẮT"} · Sticky=${saved.stickyRouting?.enabled ? `BẬT (${saved.stickyRouting.nodes.length} node)` : "TẮT"}`,
                detail: saved,
              });
              await flushWrites();
              return { status: 200, data: { ok: true, config: saved, metrics: buildAdminMetricsPayload(conn) } };
            }
            if (sub === "snapshot/evict" && req.method === "POST") {
              const evictRes = snapshotStore
                ? await snapshotStore.evictIdlePlayers({ force: Boolean(body?.force) })
                : { evicted: 0, flushedBeforeEvict: 0 };
              return { status: 200, data: { ok: true, result: evictRes, metrics: buildAdminMetricsPayload(conn) } };
            }
            if (sub === "turso/meta" && req.method === "POST") {
              const tm = turso?.metrics || { rowsRead: 0, rowsWritten: 0 };
              if (body?.readUsedNow !== undefined && body?.readUsedNow !== null && body?.readUsedNow !== "") {
                tursoCheckpointedRead = Number(tm.rowsRead || 0);
              }
              if (body?.writeUsedNow !== undefined && body?.writeUsedNow !== null && body?.writeUsedNow !== "") {
                tursoCheckpointedWrite = Number(tm.rowsWritten || 0);
              }
              const saved = admin_engine.saveTursoMeta(conn, body || {});
              admin_engine.appendAuditLog(conn, {
                action: "turso.meta",
                category: "system",
                summary: `Cập nhật ghi chú/hạn mức Turso${saved.accountNote ? ` (${saved.accountNote.slice(0, 60)})` : ""}`,
                detail: {
                  ...saved,
                  platformApiToken: saved.platformApiToken ? admin_engine.maskSecretToken(saved.platformApiToken) : "",
                },
              });
              await flushWrites();
              const pCfg = getTursoPlatformConfig(saved);
              if (pCfg.token) {
                await refreshTursoCloudUsage(conn, { force: true });
              } else {
                tursoCloudState.key = "";
                tursoCloudState.data = null;
                tursoCloudState.fetchedAt = 0;
              }
              return { status: 200, data: buildAdminMetricsPayload(conn) };
            }
            if (sub === "system" && req.method === "POST") {
              const saved = admin_engine.saveSystemConfig(conn, body);
              admin_engine.appendAuditLog(conn, { action: "system.save", category: "system", summary: `Cập nhật cấu hình hệ thống (Bảo trì: ${saved.maintenanceMode ? "BẬT" : "TẮT"})`, detail: saved });
              await flushWrites();
              return { status: 200, data: { ok: true, systemConfig: saved, pushedOnline: broadcastLiveUpdate(conn, "system") } };
            }
            if (sub === "mail-config" && req.method === "GET") {
              const forceFresh = parsedUrl.searchParams.get("fresh") === "1";
              const config = await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh });
              return { status: 200, data: { ok: true, config } };
            }
            if (sub === "mail-config" && req.method === "POST") {
              let config = mailOtp.saveMailOtpConfig(conn, body || {});
              let cfSync = null;
              const shouldPushCf =
                !body?._skipCfSync &&
                (body?.syncToCloudflare === true || (body?.syncToCloudflare !== false && config.autoSyncCloudflare && config.cfApiConfigured));
              if (shouldPushCf && config.cfApiConfigured) {
                try {
                  cfSync = await mailOtp.syncMailConfigToCloudflarePages(conn, {
                    triggerRedeploy: body?.triggerRedeploy !== false,
                  });
                  config = await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh: false });
                } catch (cfErr) {
                  cfSync = { ok: false, error: String(cfErr?.message || cfErr) };
                }
              }
              admin_engine.appendAuditLog(conn, {
                action: "mail.config.save",
                category: "system",
                summary: `Cập nhật cấu hình Email OTP (Provider: ${config.provider}, Bắt buộc OTP ĐK: ${config.requireRegisterOtp ? "BẬT" : "TẮT"}${cfSync ? `, CF Sync: ${cfSync.ok ? "OK" : "LỖI"}` : ""})`,
              });
              await flushWrites();
              return { status: 200, data: { ok: true, config, cfSync } };
            }
            if (sub === "mail-sync-cf" && req.method === "POST") {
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
                const cfOk = Boolean(updatedCfg.cloudflareStatus?.ok || updatedCfg.cloudflareApiStatus?.ok);
                const message = cfOk
                  ? `Đã kéo trạng thái mới nhất từ Cloudflare Pages (${updatedCfg.readyProviders.join(" / ").toUpperCase() || "đã kết nối"})!`
                  : `Chưa đọc được biến từ Cloudflare Pages: ${updatedCfg.cloudflareStatus?.error || updatedCfg.cloudflareApiStatus?.error || "kiểm tra Relay Secret / API Token"}`;
                return {
                  status: cfOk ? 200 : 502,
                  data: {
                    ok: cfOk,
                    config: updatedCfg,
                    message,
                    ...(!cfOk ? { error: message } : {}),
                  },
                };
              }
              try {
                const syncRes = await mailOtp.syncMailConfigToCloudflarePages(conn, {
                  triggerRedeploy: body?.triggerRedeploy !== false,
                });
                if (!syncRes.ok) {
                  return { status: 400, data: { ok: false, error: syncRes.error || "Đồng bộ Cloudflare thất bại!", sync: syncRes } };
                }
                admin_engine.appendAuditLog(conn, {
                  action: "mail.sync.cloudflare",
                  category: "system",
                  summary: `Đồng bộ Email OTP -> Cloudflare Pages [${syncRes.project}] (${(syncRes.syncedVars || []).length} biến)`,
                });
                await flushWrites();
                const updatedCfg = await mailOtp.getAdminMailOtpConfigAsync(conn, { forceFresh: false });
                return { status: 200, data: { ok: true, sync: syncRes, config: updatedCfg, message: syncRes.message } };
              } catch (cfErr) {
                return { status: 400, data: { ok: false, error: String(cfErr?.message || cfErr) } };
              }
            }
            if (sub === "mail-test" && req.method === "POST") {
              const toEmail = String(body?.toEmail || body?.email || "").trim();
              if (!toEmail) return { status: 400, data: { ok: false, error: "Vui lòng nhập email nhận thử nghiệm!" } };
              try {
                const testRes = await mailOtp.sendTestOtpEmail(conn, toEmail);
                return { status: 200, data: { ok: true, ...testRes, message: `Đã gửi email test thành công qua ${String(testRes.provider || "").toUpperCase()} tới ${testRes.toEmail}!` } };
              } catch (mailErr) {
                return { status: 400, data: { ok: false, error: String(mailErr?.message || mailErr) } };
              }
            }
            if (sub === "restart" && req.method === "POST") {
              const reason = String(body?.reason || "Admin yêu cầu khởi động lại máy chủ").slice(0, 200);
              admin_engine.appendAuditLog(conn, {
                action: "server.restart",
                category: "system",
                summary: `Khởi động lại máy chủ (${reason})`,
                detail: { reason, version: APP_VERSION },
              });
              await flushWrites();
              setTimeout(() => {
                void gracefulShutdown("ADMIN_RESTART");
              }, 350);
              return {
                status: 200,
                data: {
                  ok: true,
                  restarting: true,
                  version: APP_VERSION,
                  message: "Đã lưu dữ liệu Turso và gửi lệnh khởi động lại máy chủ (dự kiến online lại sau ~10-20s).",
                },
              };
            }
            if (sub === "events" && req.method === "POST") {
              const saved = admin_engine.saveAdminEvents(conn, body.events ?? body.list ?? []);
              const active = admin_engine.getActiveTimedActivityOpenInfo(conn);
              admin_engine.appendAuditLog(conn, { action: "events.save", category: "events", summary: `Lưu cấu hình sự kiện (${saved.length} sự kiện)`, detail: { count: saved.length } });
              await flushWrites();
              return { status: 200, data: { ok: true, events: saved, activeTimedActivityOpenInfo: active, pushedOnline: broadcastLiveUpdate(conn, "events") } };
            }
            if (sub === "modules" && req.method === "POST") {
              const saved = admin_engine.saveAdminModules(conn, body.modules ?? []);
              admin_engine.appendAuditLog(conn, { action: "modules.save", category: "modules", summary: `Cập nhật cấu hình tính năng (${saved.length} mục)`, detail: { count: saved.length } });
              await flushWrites();
              return { status: 200, data: { ok: true, modules: saved, pushedOnline: broadcastLiveUpdate(conn, "modules") } };
            }
            if (sub === "notices" && req.method === "POST") {
              const saved = admin_engine.saveAdminNotices(conn, body.notices ?? body.list ?? []);
              admin_engine.appendAuditLog(conn, { action: "notices.save", category: "system", summary: `Lưu bảng tin thông báo (${saved.length} thông báo)`, detail: { count: saved.length } });
              await flushWrites();
              return { status: 200, data: { ok: true, notices: saved, pushedOnline: broadcastLiveUpdate(conn, "notices") } };
            }
            if (sub === "reward/preview" && req.method === "POST") {
              const preview = admin_engine.previewRewardImpact(conn, body);
              return { status: 200, data: { ok: true, preview } };
            }
            if (sub === "reward/send" && req.method === "POST") {
              const result = admin_engine.sendRewardMail(conn, body);
              admin_engine.appendAuditLog(conn, { action: "reward.send", category: "rewards", summary: `Phát quà "${String(body.title || "").slice(0, 60)}" -> ${String(body.target || "ALL")}`, detail: { target: body.target || "ALL", title: body.title || "", result } });
              await flushWrites();
              return { status: 200, data: { ok: true, result, campaigns: admin_engine.getGlobalRewardCampaigns(conn), pushedOnline: broadcastLiveUpdate(conn, "reward") } };
            }
            if (sub === "reward/delete" && req.method === "POST") {
              const campaigns = admin_engine.deleteGlobalRewardCampaign(conn, body.id);
              admin_engine.appendAuditLog(conn, { action: "reward.delete", category: "rewards", summary: `Xóa chiến dịch phát quà ID: ${String(body.id || "")}`, detail: { id: body.id } });
              await flushWrites();
              return { status: 200, data: { ok: true, campaigns } };
            }
            if (sub === "reward/recall" && req.method === "POST") {
              if (body?.target && snapshotStore) await snapshotStore.ensurePlayerLoaded(body.target);
              const result = admin_engine.removePlayerRewardsAdmin(conn, body);
              if (!result.dryRun && result.removed.length > 0) {
                admin_engine.appendAuditLog(conn, {
                  action: "reward.recall",
                  category: "rewards",
                  summary: `Thu hồi quà "${String(body.title || "").slice(0, 60)}" từ ${result.player_name} (${result.player_id})`,
                  detail: result,
                });
                await flushWrites();
              }
              return {
                status: 200,
                data: {
                  ok: true,
                  result,
                  pushedOnline: !result.dryRun && result.removed.length > 0 ? broadcastLiveUpdate(conn, "reward") : false,
                },
              };
            }
            if (sub === "email/send" && req.method === "POST") {
              const result = admin_engine.sendSystemEmail(conn, body);
              admin_engine.appendAuditLog(conn, { action: "email.send", category: "rewards", summary: `Gửi thư hệ thống "${String(body.title || "").slice(0, 60)}" -> ${String(body.target || "ALL")}`, detail: { target: body.target || "ALL", title: body.title || "", result } });
              await flushWrites();
              return { status: 200, data: { ok: true, result, pushedOnline: broadcastLiveUpdate(conn, "email") } };
            }
            if (sub === "gift-values" && req.method === "GET") {
              return { status: 200, data: { ok: true, ...giftValues.getGiftValues(conn) } };
            }
            if (sub === "gift-values" && req.method === "POST") {
              const saved = giftValues.saveGiftValues(conn, body ?? {});
              admin_engine.appendAuditLog(conn, { action: "gift_values.save", category: "rewards", summary: "Lưu bảng định giá quà (KC)", detail: { items: Object.keys(saved.items).length } });
              await flushWrites();
              return { status: 200, data: { ok: true, ...saved } };
            }
            if (sub === "giftcodes" && req.method === "GET") {
              return { status: 200, data: { ok: true, giftcodes: admin_engine.getGiftCodes(conn) } };
            }
            if (sub === "giftcodes" && req.method === "POST") {
              const saved = admin_engine.saveGiftCodes(conn, body.giftcodes ?? body.list ?? []);
              admin_engine.appendAuditLog(conn, { action: "giftcodes.save", category: "giftcodes", summary: `Lưu danh sách Giftcode (${saved.length} mã)`, detail: { count: saved.length } });
              await flushWrites();
              return { status: 200, data: { ok: true, giftcodes: saved } };
            }
            if (sub === "giftcodes/reset-usage" && req.method === "POST") {
              const target = body?.id || body?.code || "";
              const saved = admin_engine.resetGiftCodeUsage(conn, target);
              admin_engine.appendAuditLog(conn, { action: "giftcodes.reset_usage", category: "giftcodes", summary: `Reset lượt nhận Giftcode (${target || "ALL"})`, detail: { target } });
              await flushWrites();
              return { status: 200, data: { ok: true, giftcodes: saved } };
            }
            if (sub === "players" && req.method === "GET") {
              const presence = buildAdminPresenceSnapshot();
              const qRaw = String(parsedUrl.searchParams.get("q") || "").trim();
              const players = admin_engine.listRealPlayers(conn, qRaw, presence);

              // Merge offline LRU-evicted players from Turso player_snapshots summary columns (no state_blob read!)
              if (
                turso &&
                snapshotStore &&
                snapshotStore.isEnabled() &&
                (qRaw.length > 0 || (snapshotStore.stats.totalSnapshotsOnTurso || 0) > snapshotStore.loadedPlayers.size)
              ) {
                try {
                  const seenPids = new Set(players.map((p) => String(p.player_id || "")));
                  const qLow = qRaw.toLowerCase();
                  let snapRows = [];
                  if (qLow) {
                    const escLike = `%${qLow.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
                    const accMatches = conn
                      .execute(
                        "SELECT account_id FROM accounts WHERE LOWER(account_key) LIKE ? ESCAPE '\\' LIMIT 30",
                        [escLike]
                      )
                      .fetchall()
                      .map((r) => String(r.account_id || ""))
                      .filter(Boolean);
                    const conds = [
                      "LOWER(player_name) LIKE ? ESCAPE '\\'",
                      "LOWER(player_id) LIKE ? ESCAPE '\\'",
                      "LOWER(account_id) LIKE ? ESCAPE '\\'",
                    ];
                    const qParams = [escLike, escLike, escLike];
                    if (accMatches.length > 0) {
                      conds.push(`account_id IN (${accMatches.map(() => "?").join(", ")})`);
                      qParams.push(...accMatches);
                    }
                    const [tRes] = await turso.executeBatch(
                      [
                        {
                          sql: `SELECT player_id, account_id, server_id, player_name, lv, vip, fap, star_count, updated_at
                                FROM player_snapshots
                                WHERE TRIM(COALESCE(player_name, '')) != '' AND (${conds.join(" OR ")})
                                ORDER BY fap DESC, lv DESC LIMIT 100`,
                          params: qParams,
                        },
                      ],
                      { timeoutMs: 8000, retries: 1 }
                    );
                    snapRows = tRes?.rows || [];
                  } else {
                    const [tRes] = await turso.executeBatch(
                      [
                        {
                          sql: `SELECT player_id, account_id, server_id, player_name, lv, vip, fap, star_count, updated_at
                                FROM player_snapshots
                                WHERE TRIM(COALESCE(player_name, '')) != ''
                                ORDER BY fap DESC, lv DESC LIMIT 200`,
                          params: [],
                        },
                      ],
                      { timeoutMs: 8000, retries: 1 }
                    );
                    snapRows = tRes?.rows || [];
                  }

                  const missingRows = snapRows.filter((sr) => {
                    const pid = String(sr?.player_id || "");
                    return pid && !seenPids.has(pid) && !mp.isBotPlayerId(pid);
                  });
                  if (missingRows.length > 0) {
                    const accIds = [...new Set(missingRows.map((r) => String(r.account_id || "")).filter(Boolean))];
                    const accMap = new Map();
                    if (accIds.length > 0) {
                      const ph = accIds.map(() => "?").join(", ");
                      for (const ar of conn
                        .execute(`SELECT account_id, account_key, created_at, last_login_at FROM accounts WHERE account_id IN (${ph})`, accIds)
                        .fetchall()) {
                        accMap.set(String(ar.account_id), ar);
                      }
                    }
                    const banMap = admin_engine.getBannedPlayers(conn);
                    for (const sr of missingRows) {
                      const pid = String(sr.player_id);
                      const accId = String(sr.account_id || "");
                      const ar = accMap.get(accId);
                      const ban = banMap[pid] || null;
                      const upd = Math.max(0, Math.trunc(Number(sr.updated_at || 0)));
                      const accLast = Math.max(0, Math.trunc(Number(ar?.last_login_at || 0)));
                      const lastSeen = Math.max(upd, accLast);
                      players.push({
                        player_id: pid,
                        account_id: accId,
                        account_key: String(ar?.account_key || ""),
                        player_name: String(sr.player_name || "").trim(),
                        server_id: Math.max(1, Math.trunc(Number(sr.server_id || 1))),
                        lv: Math.max(1, Math.trunc(Number(sr.lv || 1))),
                        exp: 0,
                        vip: Math.max(0, Math.trunc(Number(sr.vip || 0))),
                        fap: Math.max(0, Math.trunc(Number(sr.fap || 0))),
                        diamond: 0,
                        gold: 0,
                        credit: 0,
                        hero_exp: 0,
                        hero_coin: 0,
                        pvp_coin: 0,
                        vit: 0,
                        sta: 0,
                        star_count: Math.max(0, Math.trunc(Number(sr.star_count || 0))),
                        max_chapter: 1,
                        hero_count: 0,
                        equip_count: 0,
                        created_at: Math.max(0, Math.trunc(Number(ar?.created_at || 0))),
                        last_login_at: lastSeen,
                        is_online: false,
                        last_seen_at: lastSeen,
                        banned: Boolean(ban),
                        ban_reason: ban?.reason || "",
                        chat_muted: false,
                        chat_mute_until: null,
                        chat_mute_reason: "",
                        archived_in_turso: true,
                      });
                    }
                    players.sort((a, b) => (b.fap - a.fap) || (b.lv - a.lv));
                  }
                } catch (tursoSearchErr) {
                  console.warn("[Admin] Offline Turso snapshot player search fallback:", tursoSearchErr?.message || tursoSearchErr);
                }
              }

              return {
                status: 200,
                data: {
                  ok: true,
                  server_now: presence.nowSec,
                  players: players.filter((p) => !snapshotStore?.deletedPlayers.has(String(p.player_id))),
                },
              };
            }
            if (sub === "snapshot/orphans" && req.method === "GET") {
              if (!turso) {
                return { status: 200, data: { ok: true, error: "no turso" } };
              }
              const batchRes = await turso.executeBatch([
                {
                  sql: "SELECT s.player_id, s.player_name, s.server_id, s.account_id, s.lv, s.fap FROM player_snapshots s WHERE TRIM(COALESCE(s.player_name,'')) != '' AND s.account_id != '' AND s.account_id NOT IN (SELECT account_id FROM accounts) ORDER BY s.fap DESC LIMIT 200",
                  params: [],
                },
                {
                  sql: "SELECT COUNT(*) AS c FROM player_snapshots WHERE TRIM(COALESCE(player_name,'')) != ''",
                  params: [],
                },
              ]);
              const rows = batchRes?.[0]?.rows || [];
              const countRow = batchRes?.[1]?.rows?.[0];
              const count = Number(countRow?.c ?? countRow?.[0] ?? 0);
              return {
                status: 200,
                data: {
                  ok: true,
                  orphans: rows,
                  orphan_count: rows.length,
                  total_named_snapshots: count,
                },
              };
            }
            if (sub === "snapshot/inspect" && req.method === "GET") {
              const pid = String(parsedUrl.searchParams.get("player_id") || "").trim();
              const report = { player_id: pid };
              try {
                const ramRow = conn.execute("SELECT COUNT(*) AS c FROM players WHERE player_id = ?", [pid]).fetchone();
                report.ram_players_count = Number(ramRow?.c || 0);
                report.in_ram = report.ram_players_count > 0;
              } catch (ramErr) { report.ram_error = String(ramErr?.message || ramErr); }
              if (!pid) { report.error = "missing player_id"; return { status: 200, data: { ok: true, report } }; }
              if (!turso) { report.error = "no turso"; return { status: 200, data: { ok: true, report } }; }
              try {
                const [metaRes, legRes] = await turso.executeBatch([
                  { sql: "SELECT player_id, account_id, server_id, player_name, length(state_blob) AS blob_len, state_hash, version, owner_node, lease_until, updated_at FROM player_snapshots WHERE player_id = ? LIMIT 1", params: [pid] },
                  { sql: "SELECT COUNT(*) AS c FROM players WHERE player_id = ?", params: [pid] },
                ], { timeoutMs: 8000, retries: 1 });
                const metaRow = metaRes?.rows?.[0] || null;
                report.snapshot_meta = metaRow;
                report.turso_legacy_count = Number(legRes?.rows?.[0]?.c || 0);
                if (metaRow) {
                  try {
                    const [blobRes] = await turso.executeBatch([{ sql: "SELECT state_blob FROM player_snapshots WHERE player_id = ? LIMIT 1", params: [pid] }], { timeoutMs: 10000, retries: 1 });
                    const stateBlob = blobRes?.rows?.[0]?.state_blob;
                    if (!stateBlob || typeof stateBlob !== "string") throw new Error("empty or non-string state_blob");
                    const jsonStr = zlib.inflateRawSync(Buffer.from(stateBlob, "base64")).toString("utf8");
                    const decoded = JSON.parse(jsonStr);
                    const computedHash = crypto.createHash("sha1").update(jsonStr).digest("hex").slice(0, 16);
                    const expectedHash = String(metaRow.state_hash || "").trim();
                    const childCounts = {};
                    if (decoded?.t && typeof decoded.t === "object") {
                      for (const [tbl, entry] of Object.entries(decoded.t)) {
                        childCounts[tbl] = Array.isArray(entry) ? entry.length : (Array.isArray(entry?.r) ? entry.r.length : typeof entry);
                      }
                    }
                    if (decoded?.pf && typeof decoded.pf === "object") childCounts.pf = Object.keys(decoded.pf).length;
                    if (decoded?.pfr && typeof decoded.pfr === "object") childCounts.pfr = Object.keys(decoded.pfr).length;
                    report.blob_check = {
                      decode_ok: true,
                      computed_hash: computedHash,
                      hash_match: expectedHash ? computedHash.toLowerCase() === expectedHash.toLowerCase() : null,
                      p_is_object: Boolean(decoded?.p && typeof decoded.p === "object" && !Array.isArray(decoded.p)),
                      top_keys: decoded && typeof decoded === "object" ? Object.keys(decoded) : [],
                      child_counts: childCounts,
                    };
                  } catch (blobErr) {
                    report.blob_check = { decode_ok: false, error: String(blobErr?.message || blobErr) };
                  }
                }
              } catch (tursoErr) {
                report.turso_error = String(tursoErr?.message || tursoErr);
              }
              try {
                if (snapshotStore && report.snapshot_meta?.account_id) {
                  snapshotStore._lastAccountHydrationError = null;
                  const n = await snapshotStore.ensureAccountPlayersLoaded(String(report.snapshot_meta.account_id), { serverId: report.snapshot_meta.server_id });
                  report.load_attempt = {
                    loaded: n,
                    error: snapshotStore._lastAccountHydrationError
                      ? String(snapshotStore._lastAccountHydrationError.error?.stack || snapshotStore._lastAccountHydrationError.error?.message || snapshotStore._lastAccountHydrationError.error).slice(0, 1500)
                      : null,
                  };
                  report.in_ram_after = Number(conn.execute("SELECT COUNT(*) AS c FROM players WHERE player_id = ?", [pid]).fetchone()?.c || 0) > 0;
                  const okDirect = await snapshotStore.ensurePlayerLoaded(pid);
                  report.direct_load = {
                    ok: okDirect,
                    in_ram: Number(conn.execute("SELECT COUNT(*) AS c FROM players WHERE player_id = ?", [pid]).fetchone()?.c || 0) > 0,
                    error: snapshotStore._lastPlayerLoadError || null,
                  };
                  try {
                    const accId = String(report.snapshot_meta?.account_id || "");
                    const email = String(parsedUrl.searchParams.get("email") || "").trim();
                    const lookupQueries = [
                      { sql: "SELECT account_id, account_key, phone, created_at, last_login_at FROM accounts WHERE account_id = ? LIMIT 3", params: [accId] },
                      ...(email ? [{ sql: "SELECT account_id, account_key, phone, created_at, last_login_at FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 3", params: [email] }] : []),
                      { sql: "SELECT COUNT(*) AS c FROM accounts", params: [] },
                    ];
                    const res = await turso.executeBatch(lookupQueries, { timeoutMs: 8000, retries: 1 });
                    report.account_lookup = {
                      by_id: res[0]?.rows || [],
                      by_email: email ? (res[1]?.rows || []) : [],
                      total_accounts_on_turso: Number(res[email ? 2 : 1]?.rows?.[0]?.c || 0),
                    };
                  } catch (e) {
                    report.account_lookup = { error: String(e?.message || e) };
                  }
                }
              } catch (e) {
                report.load_attempt = { error: String(e?.stack || e).slice(0, 1500) };
              }
              return { status: 200, data: { ok: true, report } };
            }
            if (sub === "db-inspector" && req.method === "GET") {
              const q = parsedUrl.searchParams.get("q") || parsedUrl.searchParams.get("player_id") || "";
              if (q && snapshotStore) await snapshotStore.ensurePlayerLoaded(q);
              return { status: 200, data: { ok: true, inspector: admin_engine.getDbOverviewAndPlayerInspector(conn, q) } };
            }
            if (sub === "player/summary" && req.method === "GET") {
              const presence = buildAdminPresenceSnapshot();
              const pid = parsedUrl.searchParams.get("player_id") || parsedUrl.searchParams.get("id") || "";
              if (pid && snapshotStore) await snapshotStore.ensurePlayerLoaded(pid);
              const summary = admin_engine.getPlayerSummaryAdmin(conn, pid, presence);
              return { status: 200, data: { ok: true, server_now: presence.nowSec, summary } };
            }
            if (sub === "accounts/keys" && req.method === "GET") {
              const rows = conn.execute("SELECT account_id, account_key FROM accounts WHERE account_key != '' AND account_key NOT GLOB 'sso_*'").fetchall();
              const map = {};
              for (const r of rows) {
                if (r.account_id && r.account_key) map[String(r.account_id)] = String(r.account_key);
              }
              return { status: 200, data: { ok: true, map } };
            }
            if (sub === "accounts/sync-keys" && req.method === "POST") {
              const mapObj = body?.map && typeof body.map === "object" ? body.map : {};
              let updated = 0;
              for (const [accId, rawKey] of Object.entries(mapObj)) {
                const id = String(accId || "").trim();
                const key = String(rawKey || "").trim();
                if (!id || !key || key.startsWith("sso_")) continue;
                const row = conn.execute("SELECT account_key FROM accounts WHERE account_id = ? LIMIT 1", [id]).fetchone();
                if (row && (!row.account_key || String(row.account_key).startsWith("sso_"))) {
                  conn.execute("UPDATE accounts SET account_key = ? WHERE account_id = ?", [key, id]);
                  updated++;
                }
              }
              if (updated > 0) await flushWrites();
              const presence = buildAdminPresenceSnapshot();
              return { status: 200, data: { ok: true, updated, server_now: presence.nowSec, players: admin_engine.listRealPlayers(conn, "", presence) } };
            }
            if (sub === "player/restore-account" && req.method === "POST") {
              const rsPid = String(body?.player_id || body?.playerId || "").trim();
              if (rsPid && snapshotStore) {
                try { await snapshotStore.ensurePlayerLoaded(rsPid); } catch (_err) {}
              }
              const result = await admin_engine.restorePlayerAccountAdmin(conn, body || {});
              admin_engine.appendAuditLog(conn, {
                action: "player.restore_account",
                category: "players",
                summary: `Khôi phục tài khoản ${result.account_id} (${result.account_key}) cho ${result.player_name}`,
                detail: result,
              });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "player/reset-password" && req.method === "POST") {
              const rpPid = String(body?.player_id || body?.playerId || "").trim();
              if (rpPid && snapshotStore) {
                try { await snapshotStore.ensurePlayerLoaded(rpPid); } catch (_err) {}
              }
              if (rpPid && turso && tursoHydrated) {
                const rpRow = conn.execute("SELECT account_id FROM players WHERE player_id = ?", [rpPid]).fetchone();
                const rpAcc = String(rpRow?.account_id || "").trim();
                if (rpAcc) await hydrateAccountFromTursoIfMissing([rpAcc]);
              }
              const result = await admin_engine.resetPlayerPasswordAdmin(conn, body);
              admin_engine.appendAuditLog(conn, {
                action: "player.reset_password",
                category: "players",
                summary: `Đặt lại mật khẩu cho ${result.player_name} (TK: ${result.account_key || result.account_id})`,
                detail: {
                  player_id: result.player_id,
                  player_name: result.player_name,
                  account_id: result.account_id,
                  account_key: result.account_key,
                  revoked_sessions: result.revoked_sessions,
                },
              });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "player/change-email" && req.method === "POST") {
              const pid = String(body?.player_id || body?.playerId || "").trim();
              if (pid && snapshotStore) {
                try { await snapshotStore.ensurePlayerLoaded(pid); } catch (_err) {}
              }
              const playerRow = pid ? conn.execute("SELECT account_id FROM players WHERE player_id = ?", [pid]).fetchone() : null;
              const playerAccountId = String(playerRow?.account_id || "").trim();
              if (turso && tursoHydrated) {
                const cands = [body?.old_account_key, body?.oldAccountKey, body?.new_email, body?.newEmail, body?.account_id, body?.accountId, playerAccountId]
                  .map((v) => String(v || "").trim())
                  .filter(Boolean);
                if (cands.length > 0) await hydrateAccountFromTursoIfMissing([...new Set(cands)]);
              }
              const result = admin_engine.changePlayerEmailAdmin(conn, body);
              if (!result.skipped) {
                admin_engine.appendAuditLog(conn, {
                  action: "player.change_email",
                  category: "players",
                  summary: `Đổi Email TK cho ${result.player_name}: ${result.old_account_key || result.account_id} -> ${result.account_key}`,
                  detail: result,
                });
                await flushWrites();
              }
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "player/update" && req.method === "POST") {
              return { status: 403, data: { ok: false, error: "Không được phép chỉnh sửa chỉ số người chơi! Chỉ hỗ trợ Cấm chơi hoặc Xóa." } };
            }
            if (sub === "player/vip" && req.method === "POST") {
              if (body?.player_id && snapshotStore) await snapshotStore.ensurePlayerLoaded(body.player_id);
              const result = admin_engine.setPlayerVipAdmin(conn, body);
              admin_engine.appendAuditLog(conn, {
                action: "player.vip",
                category: "players",
                summary: `Nâng VIP ${result.player_name}: VIP ${result.vipBefore} -> VIP ${result.vipAfter}`,
                detail: result,
              });
              await flushWrites();
              const presence = buildAdminPresenceSnapshot();
              return { status: 200, data: { ok: true, server_now: presence.nowSec, result, players: admin_engine.listRealPlayers(conn, "", presence) } };
            }
            if (sub === "player/revoke-items" && req.method === "POST") {
              if (body?.player_id && snapshotStore) await snapshotStore.ensurePlayerLoaded(body.player_id);
              const result = admin_engine.revokePlayerItemsAdmin(conn, body);
              // slot FAP/HP/AP phải tính lại vì có thể đã tháo trang bị khỏi ô
              try { recalcPlayerSlots(conn, result.player_id); } catch (e) { console.warn("[revoke-items] recalcPlayerSlots failed", e?.message || e); }
              if (typeof conn.commit === "function") conn.commit();
              admin_engine.appendAuditLog(conn, { action: "player.revoke_items", category: "players", summary: `Thu hồi vật phẩm vi phạm của ${result.player_name} (${result.player_id})`, detail: result });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "player/revoke-exploit" && req.method === "POST") {
              if (body?.player_id && snapshotStore) await snapshotStore.ensurePlayerLoaded(body.player_id);
              const result = admin_engine.revokeExploitAdmin(conn, body);
              try { recalcPlayerSlots(conn, result.player_id); } catch (e) { console.warn("[revoke-exploit] recalcPlayerSlots failed", e?.message || e); }
              if (typeof conn.commit === "function") conn.commit();
              admin_engine.appendAuditLog(conn, { action: "player.revoke_exploit", category: "players", summary: `Thu hồi tài nguyên gian lận của ${result.player_name} (${result.player_id})`, detail: result });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "player/clear-intro" && req.method === "POST") {
              if (body?.player_id && snapshotStore) await snapshotStore.ensurePlayerLoaded(body.player_id);
              const result = admin_engine.clearPlayerIntroAdmin(conn, body);
              admin_engine.appendAuditLog(conn, { action: "player.clear_intro", category: "players", summary: `Xoá giới thiệu của ${result.player_name} (${result.player_id})`, detail: result });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "player/ban" && req.method === "POST") {
              if (body?.player_id && snapshotStore) await snapshotStore.ensurePlayerLoaded(body.player_id);
              const result = admin_engine.setPlayerBan(conn, body);
              admin_engine.appendAuditLog(conn, { action: result.banned ? "player.ban" : "player.unban", category: "players", summary: `${result.banned ? "Cấm chơi" : "Gỡ cấm"} người chơi ${result.player_id}`, detail: result });
              await flushWrites();
              const presence = buildAdminPresenceSnapshot();
              return { status: 200, data: { ok: true, server_now: presence.nowSec, result, players: admin_engine.listRealPlayers(conn, "", presence) } };
            }
            if (sub === "player/delete" && req.method === "POST") {
              if (body?.player_id && snapshotStore) await snapshotStore.ensurePlayerLoaded(body.player_id);
              const result = admin_engine.deletePlayerAdmin(conn, body);
              admin_engine.appendAuditLog(conn, {
                action: "player.delete",
                category: "players",
                summary: `Xóa người chơi ${result.player_name} (${result.player_id}, S${result.server_id})${result.deleted_account ? " + xóa tài khoản" : ""}`,
                detail: result,
              });
              const deletedPlayerIds = result.deleted_players.map((p) => p.player_id);
              const flushed = await reqDb.flushWrites({ deletedPlayerIds });
              if (!flushed.ok || flushed.remaining) {
                return { status: 503, data: { ok: false, error: "Đã xóa người chơi trên máy chủ nhưng chưa hoàn tất đồng bộ Turso." } };
              }
              const presence = buildAdminPresenceSnapshot();
              const players = admin_engine.listRealPlayers(conn, "", presence)
                .filter((p) => !deletedPlayerIds.includes(p.player_id) && !snapshotStore?.deletedPlayers.has(String(p.player_id)));
              return { status: 200, data: { ok: true, server_now: presence.nowSec, result, players } };
            }
            if (sub === "player/delete-batch" && req.method === "POST") {
              const result = admin_engine.deletePlayersBatchAdmin(conn, body);
              admin_engine.appendAuditLog(conn, {
                action: "player.delete_batch",
                category: "players",
                summary: `Xóa hàng loạt ${result.deletedCount}/${result.requestedCount} người chơi${result.deletedAccountsCount ? ` (+${result.deletedAccountsCount} tài khoản)` : ""}`,
                detail: {
                  requestedCount: result.requestedCount,
                  deletedCount: result.deletedCount,
                  failedCount: result.failedCount,
                  deletedAccountsCount: result.deletedAccountsCount,
                  deletedIds: result.deleted.map((d) => d.player_id),
                },
              });
              const deletedPlayerIds = result.deleted.flatMap((d) => d.deleted_players.map((p) => p.player_id));
              const flushed = await reqDb.flushWrites({ deletedPlayerIds });
              if (!flushed.ok || flushed.remaining) {
                return { status: 503, data: { ok: false, error: "Đã xóa người chơi trên máy chủ nhưng chưa hoàn tất đồng bộ Turso." } };
              }
              const presence = buildAdminPresenceSnapshot();
              const players = admin_engine.listRealPlayers(conn, "", presence)
                .filter((p) => !deletedPlayerIds.includes(p.player_id) && !snapshotStore?.deletedPlayers.has(String(p.player_id)));
              return { status: 200, data: { ok: true, server_now: presence.nowSec, result, players } };
            }
            if (sub === "catalog" && req.method === "GET") {
              const kind = parsedUrl.searchParams.get("kind") || "all";
              const q = parsedUrl.searchParams.get("q") || "";
              const lim = Math.min(600, Math.max(20, Number(parsedUrl.searchParams.get("limit")) || 500));
              const items = admin_engine.searchCatalog(kind, q, lim);
              return { status: 200, data: { ok: true, total: items.length, items } };
            }
            if (sub === "resource-ledger" && req.method === "GET") {
              const playerId = parsedUrl.searchParams.get("playerId")?.trim()
                || parsedUrl.searchParams.get("q")?.trim();
              if (!playerId) {
                return { status: 400, data: { ok: false, error: "Thiếu playerId" } };
              }
              const days = Math.min(30, Math.max(1, Number(parsedUrl.searchParams.get("days")) || 7));
              return {
                status: 200,
                data: { ok: true, playerId, entries: resourceLedger.getResourceLedger(conn, playerId, days, 500) },
              };
            }
            if (sub === "history" && req.method === "GET") {
              const playerId = parsedUrl.searchParams.get("playerId")?.trim()
                || parsedUrl.searchParams.get("q")?.trim();
              if (!playerId) {
                return { status: 400, data: { ok: false, error: "Thiếu playerId" } };
              }
              const beforeId = Number(parsedUrl.searchParams.get("beforeId")) || 0;
              const limit = Number(parsedUrl.searchParams.get("limit")) || 100;
              const hist = await playerHistory.queryHistory({
                turso,
                getConn: () => db.getConnection(),
                playerId,
                beforeId,
                limit,
              });
              // Tra tên cho các ID mẫu 8 chữ số có trong danh sách sự kiện
              const names = {};
              try {
                const ids = new Set(JSON.stringify(hist.events || []).match(/\b\d{8}\b/g) || []);
                if (ids.size > 0) {
                  const cfgMod = await import("./js_backend/apk_config_engine.js");
                  const loadItems = cfgMod._load_items || cfgMod.default?._load_items;
                  if (typeof loadItems === "function") {
                    const files = ["HeroModel.json", "TreasureModel.json", "GoodsModel.json", "EquipModel.json"];
                    for (const file of files) {
                      const items = await loadItems(file);
                      if (!items || typeof items !== "object") continue;
                      for (const id of ids) {
                        if (names[id]) continue;
                        const entry = items[id] || items[Number(id)];
                        if (entry && entry.name) names[id] = String(entry.name);
                      }
                    }
                  }
                }
              } catch {}
              const labels = {};
              try {
                const { rpcLabel } = await import("./js_backend/rpc_labels.js");
                const { classifySource } = await import("./js_backend/player_history.js");
                for (const ev of hist.events || []) {
                  const s = String(ev?.s || "");
                  if (ev && (ev.c === "khac" || !ev.c)) {
                    const isRpcLike = /^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(s);
                    ev.c = classifySource(
                      isRpcLike ? "rpc:" + s : s,
                      Array.isArray(ev.r) && ev.r.length > 0,
                      isRpcLike ? s.slice(s.indexOf(".") + 1) : ""
                    );
                  }
                  if (s && !(s in labels)) labels[s] = rpcLabel(s);
                }
              } catch {}
              return {
                status: 200,
                data: { ok: true, playerId, ...hist, names, labels },
              };
            }
            if (sub === "player-stats" && req.method === "GET") {
              const result = await playerStatsMod.playerStats({ turso, getConn: () => db.getConnection(), days: Number(parsedUrl.searchParams.get("days")) || 30, fresh: parsedUrl.searchParams.get("fresh") === "1" });
              return { status: 200, data: result };
            }
            if (sub === "invites" && req.method === "GET") {
              const conn = db.getConnection();
              try {
                return { status: 200, data: invite.adminInvites(conn, selfServerId(conn)) };
              } finally {
                conn.close();
              }
            }
            if (sub === "favorites" && req.method === "GET") {
              const conn = db.getConnection();
              try {
                return { status: 200, data: { ok: true, serverId: selfServerId(conn), items: favorites.favoriteTop(conn, selfServerId(conn), 100) } };
              } finally {
                conn.close();
              }
            }
            if (sub === "error-log" && req.method === "GET") {
              const sp = parsedUrl.searchParams;
              const kind = sp.get("kind")?.trim() || "";
              const playerId = sp.get("playerId")?.trim() || "";
              const q = sp.get("q")?.trim() || "";
              const onlyUnseen = sp.get("unseen") === "1";
              const beforeId = Number(sp.get("beforeId")) || 0;
              const limit = Number(sp.get("limit")) || 200;
              const src = { turso, getConn: () => db.getConnection() };
              try {
                const [found, summary] = await Promise.all([
                  errorLog.queryErrorLog({ ...src, kind, playerId, q, onlyUnseen, beforeId, limit }),
                  beforeId > 0 ? Promise.resolve(null) : errorLog.errorLogSummary(src),
                ]);
                const names = {};
                const distinctPlayerIds = [...new Set(found.rows.map((r) => r.player_id).filter((id) => id != null && String(id).trim() !== ""))].slice(0, 300);
                if (distinctPlayerIds.length > 0) {
                  const pRows = conn.execute(`SELECT player_id, player_name FROM players WHERE player_id IN (${distinctPlayerIds.map(() => "?").join(",")})`, distinctPlayerIds).fetchall();
                  for (const row of pRows) {
                    names[String(row.player_id)] = String(row.player_name || "");
                  }
                }
                const itemNames = {};
                const itemIdsSet = new Set();
                const jsonStr = JSON.stringify(found.rows.map((r) => r.detail));
                const itemMatches = jsonStr.match(/\b\d{8}\b/g);
                if (itemMatches) {
                  for (const id of itemMatches) {
                    itemIdsSet.add(id);
                  }
                }
                if (itemIdsSet.size > 0) {
                  try {
                    const cfgMod = await import("./js_backend/apk_config_engine.js");
                    for (const file of ["HeroModel.json", "TreasureModel.json", "GoodsModel.json", "EquipModel.json"]) {
                      const items = cfgMod._load_items(file) || {};
                      for (const id of itemIdsSet) {
                        if (!itemNames[id]) {
                          const it = items[id] || items[Number(id)];
                          if (it?.name) {
                            itemNames[id] = String(it.name);
                          }
                        }
                      }
                    }
                  } catch {}
                }
                const labels = {};
                try {
                  const { rpcLabel } = await import("./js_backend/rpc_labels.js");
                  const distinctSources = [...new Set(found.rows.map((r) => r.source).filter(Boolean))];
                  for (const source of distinctSources) {
                    const clean = source.replace(/^rpc:/, "");
                    if (/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(clean)) {
                      labels[source] = rpcLabel(clean);
                    }
                  }
                } catch {}
                return { status: 200, data: { ok: true, rows: found.rows, nextBeforeId: found.nextBeforeId, summary, names, itemNames, labels } };
              } catch (elErr) {
                return { status: 500, data: { ok: false, error: `Không đọc được nhật ký lỗi: ${elErr?.message || elErr}` } };
              }
            }
            if (sub === "error-log/seen" && req.method === "POST") {
              const uptoId = Math.trunc(Number(body?.uptoId) || 0);
              if (uptoId <= 0) return { status: 400, data: { ok: false, error: "Thiếu mốc uptoId" } };
              try {
                await errorLog.markErrorsSeen({ turso, getConn: () => db.getConnection(), uptoId });
              } catch (elErr) {
                return { status: 500, data: { ok: false, error: `Không cập nhật được: ${elErr?.message || elErr}` } };
              }
              admin_engine.appendAuditLog(conn, { action: "error-log.seen", category: "system", summary: `Đánh dấu đã xem nhật ký lỗi tới #${uptoId}`, detail: { uptoId } });
              await flushWrites();
              return { status: 200, data: { ok: true } };
            }
            if (sub === "access-log" && req.method === "GET") {
              const playerId = parsedUrl.searchParams.get("playerId")?.trim()
                || parsedUrl.searchParams.get("q")?.trim()
                || "";
              let accountId = parsedUrl.searchParams.get("accountId")?.trim() || "";
              const ip = parsedUrl.searchParams.get("ip")?.trim() || "";
              const device = parsedUrl.searchParams.get("device")?.trim() || "";
              const beforeId = Number(parsedUrl.searchParams.get("beforeId")) || 0;
              const limit = Number(parsedUrl.searchParams.get("limit")) || 200;

              if (playerId && !accountId) {
                const row = conn.execute("SELECT account_id FROM players WHERE player_id = ?", [playerId]).fetchone();
                accountId = String(row?.account_id || "");
              }

              if (!playerId && !accountId && !ip && !device) {
                return { status: 400, data: { ok: false, error: "Thiếu playerId / accountId / ip / device" } };
              }

              const res = await accessLog.queryAccessLog({
                turso,
                getConn: () => db.getConnection(),
                playerId,
                accountId,
                ip,
                device,
                beforeId,
                limit,
              });

              return {
                status: 200,
                data: {
                  ok: true,
                  playerId,
                  accountId,
                  ...res,
                },
              };
            }
            if (sub === "linked-accounts" && req.method === "GET") {
              const playerId = parsedUrl.searchParams.get("playerId")?.trim()
                || parsedUrl.searchParams.get("q")?.trim()
                || "";
              if (!playerId) {
                return { status: 400, data: { ok: false, error: "Thiếu playerId" } };
              }

              const pRow = conn.execute("SELECT account_id, player_name FROM players WHERE player_id = ?", [playerId]).fetchone();
              const accountId = String(pRow?.account_id || "");
              const playerName = String(pRow?.player_name || "");

              const r = await accessLog.findLinkedAccounts({
                turso,
                getConn: () => db.getConnection(),
                playerId,
                accountId,
              });

              const targetPidSet = new Set();
              const targetAccSet = new Set();
              for (const item of r.sharedByIp || []) {
                if (item.player_id) targetPidSet.add(String(item.player_id));
                if (item.account_id) targetAccSet.add(String(item.account_id));
              }
              for (const item of r.sharedByDevice || []) {
                if (item.player_id) targetPidSet.add(String(item.player_id));
                if (item.account_id) targetAccSet.add(String(item.account_id));
              }

              const playersMap = {};
              const accountPlayersMap = {};

              const pids = [...targetPidSet];
              for (let i = 0; i < pids.length; i += 200) {
                const chunk = pids.slice(i, i + 200);
                if (!chunk.length) continue;
                const placeholders = chunk.map(() => "?").join(",");
                const rows = conn.execute(
                  `SELECT player_id, player_name, server_id, lv, vip, account_id FROM players WHERE player_id IN (${placeholders})`,
                  chunk,
                ).fetchall();
                for (const row of rows || []) {
                  playersMap[String(row.player_id)] = row;
                }
              }

              const accs = [...targetAccSet];
              for (let i = 0; i < accs.length; i += 200) {
                const chunk = accs.slice(i, i + 200);
                if (!chunk.length) continue;
                const placeholders = chunk.map(() => "?").join(",");
                const rows = conn.execute(
                  `SELECT player_id, player_name, server_id, lv, vip, account_id FROM players WHERE account_id IN (${placeholders})`,
                  chunk,
                ).fetchall();
                for (const row of rows || []) {
                  const aid = String(row.account_id || "");
                  if (!accountPlayersMap[aid]) accountPlayersMap[aid] = [];
                  accountPlayersMap[aid].push(row);
                }
              }

              return {
                status: 200,
                data: {
                  ok: true,
                  playerId,
                  accountId,
                  playerName,
                  ...r,
                  players: playersMap,
                  accountPlayers: accountPlayersMap,
                },
              };
            }
            if (sub === "xxbz-shadow" && req.method === "GET") {
              return { status: 200, data: await xxbzShadow.getReport(Number(parsedUrl.searchParams.get("limit")) || 100) };
            }
            if (sub === "refund-ledger" && req.method === "GET") {
              const playerId = parsedUrl.searchParams.get("playerId")?.trim()
                || parsedUrl.searchParams.get("q")?.trim();
              if (!playerId) {
                return { status: 400, data: { ok: false, error: "Thiếu playerId" } };
              }
              return {
                status: 200,
                data: { ok: true, playerId, entries: refundLedger.getRefundLedger(conn, playerId, 100) },
              };
            }
            if (sub === "events/toprank" && req.method === "GET") {
              const list = toprank.getTopRankCampaigns(conn).map(c => ({
                ...c,
                preview: c.status === "pending" ? toprank.computeTopRankings(conn, c, 10) : null,
              }));
              return {
                status: 200,
                data: {
                  ok: true,
                  serverId: admin_engine.getEventServerContext(),
                  defaultTiers: toprank.DEFAULT_TIERS,
                  campaigns: list,
                },
              };
            }
            if (sub === "events/toprank" && req.method === "POST") {
              try {
                const action = body?.action;
                let id = body?.id;
                let summary;
                switch (action) {
                  case "save":
                    id = toprank.saveTopRankCampaign(conn, body.campaign).id;
                    summary = `Lưu chiến dịch Đua Top ${id}`;
                    break;
                  case "delete":
                    toprank.deleteTopRankCampaign(conn, id);
                    summary = `Xóa chiến dịch Đua Top ${id}`;
                    break;
                  case "settle":
                    if (!(await ensureAllPlayersForSettlement("Kết toán Đua Top thủ công"))) throw new Error("Chưa nạp đủ người chơi, vui lòng bấm lại sau ít giây.");
                    toprank.settleTopRankCampaign(conn, id, undefined, { force: true });
                    summary = `Kết toán chiến dịch Đua Top ${id}`;
                    break;
                  default:
                    throw new Error("Thao tác Quà Đua Top không hợp lệ");
                }
                admin_engine.appendAuditLog(conn, {
                  action: "events.toprank." + action,
                  category: "events",
                  summary,
                  detail: { id },
                });
                await flushWrites();
                return { status: 200, data: { ok: true } };
              } catch (err) {
                return { status: 400, data: { ok: false, error: err.message } };
              }
            }
            if (sub === "events/reset-claims" && req.method === "POST") {
              try {
                const kinds = Array.isArray(body?.kinds) ? body.kinds : [];
                const epochs = admin_engine.resetEventClaimsAdmin(conn, kinds);
                admin_engine.appendAuditLog(conn, {
                  action: "events.reset_claims",
                  category: "events",
                  summary: "Reset cờ đã nhận quà sự kiện (giữ tiến độ): " + kinds.join(", "),
                  detail: { kinds, epochs },
                });
                await flushWrites();
                return { status: 200, data: { ok: true, epochs } };
              } catch (e) {
                return { status: 400, data: { ok: false, error: e.message } };
              }
            }
            if (sub === "events/restore-use" && req.method === "POST") {
              const rows = Array.isArray(body?.rows) ? body.rows : [];
              if (!rows.length || rows.length > 5000) {
                return { status: 400, data: { ok: false, error: "Danh sách rows phải từ 1 đến 5000 dòng" } };
              }
              let updated = 0;
              const skipped = [];
              // Đọc epoch reset một lần trước vòng lặp
              const useEpoch = Math.trunc(Number(admin_engine.getEventClaimEpochs(conn)?.use) || 0);
              for (const r of rows) {
                const pid = String(r?.playerId ?? "").trim();
                const useNum = Math.trunc(Number(r?.UseNum));
                const claimed = Array.isArray(r?.UseClaimed) ? r.UseClaimed.map((x) => Math.trunc(Number(x))).filter((x) => Number.isFinite(x)) : [];
                if (!pid || !Number.isFinite(useNum) || useNum < 0 || useNum > 9e15) {
                  skipped.push(pid || "?");
                  continue;
                }
                // Đảm bảo người chơi được tải vào RAM trước khi thao tác
                if (snapshotStore && !(await snapshotStore.ensurePlayerLoaded(pid))) {
                  skipped.push(pid);
                  continue;
                }
                const row = conn.execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'timed_charge'", [pid]).fetchone();
                const exists = conn.execute("SELECT 1 FROM players WHERE player_id = ?", [pid]).fetchone();
                if (!exists) {
                  skipped.push(pid);
                  continue;
                }
                let st = {};
                try { st = row ? JSON.parse(row[0] ?? row.data_json) : {}; } catch { st = {}; }
                // Kiểm tra trạng thái reset lười
                const resetPending = Math.trunc(Number(st.ClaimResetAt_use) || 0) < useEpoch;
                // chỉ nâng lên, không bao giờ hạ tiến độ hiện có; hợp nhất cờ đã nhận
                st.UseNum = Math.max(Math.trunc(Number(st.UseNum) || 0), useNum);
                const baseClaimed = resetPending ? [] : (Array.isArray(st.UseClaimed) ? st.UseClaimed : []);
                st.UseClaimed = [...new Set([...baseClaimed, ...claimed])];
                if (resetPending) {
                  st.ClaimResetAt_use = useEpoch;
                }
                conn.execute("INSERT INTO player_feature_state (player_id, feature, data_json) VALUES (?, 'timed_charge', ?) ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json", [pid, JSON.stringify(st)]);
                updated += 1;
              }
              admin_engine.appendAuditLog(conn, {
                action: "events.restore_use",
                category: "events",
                summary: `Khôi phục tiến độ Tích Tiêu cho ${updated} người chơi`,
                detail: { updated, skipped: skipped.length, playerIds: rows.length <= 20 ? rows.map((r) => String(r?.playerId ?? "")) : undefined },
              });
              await flushWrites();
              return { status: 200, data: { ok: true, updated, skipped } };
            }
            if (sub === "events/rewards" && req.method === "GET") {
              const sid = Math.max(0, Math.min(3, Number(parsedUrl.searchParams.get("serverId")) || 0));
              return { status: 200, data: {
                ok: true, tables: listRewardTables(conn, sid), schedules: listRewardSchedules(conn),
              } };
            }
            if (sub === "events/rewards" && req.method === "POST") {
              const { key, value, reset, at, cancelSchedule, serverId } = body ?? {};
              const sid = Math.max(0, Math.min(3, Number(serverId) || 0));
              let table;
              try {
                if (cancelSchedule !== undefined) {
                  const cancelled = cancelRewardSchedule(conn, cancelSchedule);
                  admin_engine.appendAuditLog(conn, {
                    action: "events.rewards.cancel_schedule",
                    category: "events",
                    summary: cancelled ? "Hủy hẹn áp dụng bảng thưởng" : "Lịch hẹn bảng thưởng không còn trong danh sách chờ",
                    detail: { id: cancelSchedule, cancelled },
                  });
                  await flushWrites();
                  return { status: 200, data: { ok: true } };
                }
                if (at !== undefined) {
                  const entry = scheduleRewardTable(conn, key, value, at, reset === true);
                  const label = EVENT_REWARD_TABLES[entry.key].label;
                  const time = new Date(entry.at * 1000).toLocaleString("vi-VN", {
                    timeZone: "Asia/Ho_Chi_Minh",
                  });
                  admin_engine.appendAuditLog(conn, {
                    action: "events.rewards.schedule",
                    category: "events",
                    summary: `Hẹn giờ áp dụng bảng thưởng ${label} lúc ${time} (giờ VN)`,
                    detail: { id: entry.id, key: entry.key, at: entry.at, reset: reset === true },
                  });
                  await flushWrites();
                  return { status: 200, data: { ok: true, scheduled: entry } };
                }
                table = reset === true
                  ? resetRewardTable(conn, key, sid)
                  : saveRewardTable(conn, key, value, sid);
              } catch (error) {
                if (!(error instanceof RangeError)) throw error;
                return { status: 400, data: { ok: false, error: error.message } };
              }
              admin_engine.appendAuditLog(conn, {
                action: reset === true ? "events.rewards.reset" : "events.rewards.save",
                category: "events",
                summary: `${reset === true ? "Đặt lại" : "Cập nhật"} bảng thưởng ${table.label}`,
                detail: { key: table.key, serverId: sid },
              });
              await flushWrites();
              return { status: 200, data: { ok: true, table } };
            }
            if (sub === "events/phase-rewards" && req.method === "GET") {
              const rawEventId = parsedUrl.searchParams.get("eventId");
              if (rawEventId === null || rawEventId.trim() === "") {
                return {
                  status: 200,
                  data: {
                    ok: true,
                    keysByEvent: listPhaseRewardKeys(conn),
                    tablesBySub: EVENT_TABLES_BY_SUB,
                  },
                };
              }
              const eventId = rawEventId.trim();
              const eventRow = admin_engine.getAdminEvents(conn).find((ev) => String(ev?.id || "") === eventId);
              if (!eventRow) {
                return { status: 400, data: { ok: false, error: `Không tìm thấy đợt sự kiện "${eventId}"` } };
              }
              const rawSid = parsedUrl.searchParams.get("serverId");
              let sid = Math.max(0, Math.min(3, Number(eventRow.serverId) || 0));
              if (rawSid !== null && rawSid !== "") {
                const parsedSid = Number(rawSid);
                if (!Number.isInteger(parsedSid) || parsedSid < 0 || parsedSid > 3) {
                  return { status: 400, data: { ok: false, error: "serverId không hợp lệ (chỉ hỗ trợ 0..3)" } };
                }
                sid = parsedSid;
              }
              const tables = listPhaseRewardTables(conn, eventRow, sid);
              return {
                status: 200,
                data: {
                  ok: true,
                  eventId,
                  tables,
                  tableKeys: tables.map((t) => t.key),
                },
              };
            }
            if (sub === "events/phase-rewards" && req.method === "POST") {
              const { eventId, key, value, reset, copyFrom, clear, serverId } = body ?? {};
              if (typeof eventId !== "string" || !eventId.trim()) {
                return { status: 400, data: { ok: false, error: "Thiếu mã đợt sự kiện (eventId)" } };
              }
              const eid = eventId.trim();
              const eventRow = admin_engine.getAdminEvents(conn).find((ev) => String(ev?.id || "") === eid);
              let sid = Math.max(0, Math.min(3, Number(eventRow?.serverId) || 0));
              if (serverId !== undefined && serverId !== null && serverId !== "") {
                const parsedSid = Number(serverId);
                if (!Number.isInteger(parsedSid) || parsedSid < 0 || parsedSid > 3) {
                  return { status: 400, data: { ok: false, error: "serverId không hợp lệ (chỉ hỗ trợ 0..3)" } };
                }
                sid = parsedSid;
              }
              try {
                if (copyFrom !== undefined) {
                  if (typeof copyFrom !== "string" || !copyFrom.trim()) {
                    return { status: 400, data: { ok: false, error: "Thiếu mã đợt nguồn (copyFrom)" } };
                  }
                  const copied = copyPhaseRewards(conn, copyFrom.trim(), eid);
                  admin_engine.appendAuditLog(conn, {
                    action: "events.phase_rewards.copy",
                    category: "events",
                    summary: `Sao chép ${copied} bảng quà theo đợt`,
                    detail: { fromEventId: copyFrom.trim(), toEventId: eid, copied },
                  });
                  await flushWrites();
                  return { status: 200, data: { ok: true, copied } };
                }
                if (clear === true) {
                  const cleared = clearPhaseRewards(conn, [eid]);
                  admin_engine.appendAuditLog(conn, {
                    action: "events.phase_rewards.clear",
                    category: "events",
                    summary: `Xóa toàn bộ quà riêng của đợt (${cleared} bảng)`,
                    detail: { eventId: eid, cleared },
                  });
                  await flushWrites();
                  return { status: 200, data: { ok: true, cleared } };
                }
                if (typeof key !== "string" || !key.trim()) {
                  return { status: 400, data: { ok: false, error: "Thiếu khóa bảng phần thưởng (key)" } };
                }
                if (reset === true) {
                  const table = resetPhaseRewardTable(conn, eid, key.trim(), sid);
                  admin_engine.appendAuditLog(conn, {
                    action: "events.phase_rewards.reset",
                    category: "events",
                    summary: `Đặt lại quà đợt ${table.label} về bảng chung`,
                    detail: { eventId: eid, key: table.key, serverId: sid },
                  });
                  await flushWrites();
                  return { status: 200, data: { ok: true, table } };
                }
                if (!eventRow) {
                  return { status: 400, data: { ok: false, error: `Không tìm thấy đợt sự kiện "${eid}"` } };
                }
                const allowedKeys = EVENT_TABLES_BY_SUB[Number(eventRow.moduleSub)] || [];
                if (!allowedKeys.includes(key.trim())) {
                  return { status: 400, data: { ok: false, error: "Bảng phần thưởng không thuộc loại sự kiện này" } };
                }
                const table = savePhaseRewardTable(conn, eid, key.trim(), value, sid);
                admin_engine.appendAuditLog(conn, {
                  action: "events.phase_rewards.save",
                  category: "events",
                  summary: `Cập nhật quà đợt ${table.label}`,
                  detail: { eventId: eid, key: table.key, serverId: sid },
                });
                await flushWrites();
                return { status: 200, data: { ok: true, table } };
              } catch (error) {
                return { status: 400, data: { ok: false, error: error?.message || "Lỗi xử lý quà theo đợt" } };
              }
            }
            if (sub === "events/copy" && req.method === "POST") {
              const { eventIds, toServerIds, mode: rawMode, splitGlobal: rawSplitGlobal } = body ?? {};
              const splitGlobal = Boolean(rawSplitGlobal);
              const mode = rawMode === undefined || rawMode === null || rawMode === "" ? "replace" : String(rawMode);
              if (mode !== "replace" && mode !== "append") {
                return { status: 400, data: { ok: false, error: "Chế độ sao chép phải là replace hoặc append" } };
              }
              if (!Array.isArray(eventIds) || eventIds.length === 0 || !eventIds.every((id) => typeof id === "string" && id.trim().length > 0)) {
                return { status: 400, data: { ok: false, error: "Danh sách sự kiện nguồn (eventIds) không hợp lệ" } };
              }
              const hasToServerIds = toServerIds !== undefined && toServerIds !== null;
              if (!splitGlobal && (!Array.isArray(toServerIds) || toServerIds.length === 0)) {
                return { status: 400, data: { ok: false, error: "Danh sách máy chủ đích (toServerIds) không hợp lệ" } };
              }
              if (hasToServerIds && !Array.isArray(toServerIds)) {
                return { status: 400, data: { ok: false, error: "Danh sách máy chủ đích (toServerIds) không hợp lệ" } };
              }
              const cleanToSids = [];
              for (const rawSid of (Array.isArray(toServerIds) ? toServerIds : [])) {
                const parsedSid = Number(rawSid);
                if (!Number.isInteger(parsedSid) || parsedSid < 0 || parsedSid > 3) {
                  return { status: 400, data: { ok: false, error: "Mã máy chủ đích không hợp lệ (chỉ hỗ trợ 0..3)" } };
                }
                if (!cleanToSids.includes(parsedSid)) cleanToSids.push(parsedSid);
              }
              const cleanEventIds = [...new Set(eventIds.map((id) => id.trim()))];
              try {
                const currentEvents = admin_engine.getAdminEvents(conn);
                const normalizedCurrent = admin_engine.normalizeEventPhases(currentEvents);
                const byId = new Map(normalizedCurrent.map((ev) => [String(ev.id), ev]));
                const srcCampaignIds = [];
                for (const id of cleanEventIds) {
                  const found = byId.get(id);
                  if (found && !srcCampaignIds.includes(found.campaignId)) {
                    srcCampaignIds.push(found.campaignId);
                  }
                }
                if (srcCampaignIds.length === 0) {
                  return { status: 400, data: { ok: false, error: "Không tìm thấy sự kiện nguồn để sao chép" } };
                }

                const srcGroups = [];
                for (const srcCid of srcCampaignIds) {
                  const srcPhases = normalizedCurrent.filter((ev) => ev.campaignId === srcCid);
                  if (!srcPhases.length) continue;
                  const srcHead = srcPhases[0];
                  if (srcHead.serverId === 0) {
                    if (!splitGlobal) {
                      return {
                        status: 400,
                        data: {
                          ok: false,
                          error: `Sự kiện "${srcHead.name}" đang đặt là "Mọi server" nên đã chạy sẵn ở tất cả máy chủ. Hãy tick "Tách riêng cho từng máy chủ" để tạo bản riêng cho mỗi máy chủ (sau đó mỗi máy chủ cấu hình quà khác nhau được), hoặc đổi ô Server của sự kiện thành "Chỉ Server N" rồi sao chép.`,
                        },
                      };
                    }
                  } else {
                    if (cleanToSids.includes(0)) {
                      return {
                        status: 400,
                        data: {
                          ok: false,
                          error: 'Muốn sự kiện chạy ở mọi máy chủ thì chỉ cần đổi ô Server của nó thành "Tất cả", không cần sao chép.',
                        },
                      };
                    }
                    if (cleanToSids.length === 0) {
                      return { status: 400, data: { ok: false, error: "Danh sách máy chủ đích (toServerIds) không hợp lệ" } };
                    }
                  }
                  srcGroups.push({ srcCid, srcPhases, srcHead });
                }

                let allSplitSids = [];
                if (srcGroups.some((g) => g.srcHead.serverId === 0)) {
                  const liveServers = mp.getLiveServers(conn);
                  const extracted = [...new Set(
                    (Array.isArray(liveServers) ? liveServers : [])
                      .map((s) => Number(s?.ServerID))
                      .filter((sid) => Number.isInteger(sid) && sid > 0)
                  )];
                  allSplitSids = extracted.length > 0 ? extracted : [1, 2, 3];
                }

                let nextList = normalizedCurrent.map((ev) => ({ ...ev }));
                const usedCampaignIds = new Set(nextList.map((ev) => ev.campaignId));
                const phaseCopyPairs = [];
                const splitSourceIds = [];
                let didSplit = false;
                let addedCount = 0;
                let seq = 0;
                const ts = Date.now();

                for (const { srcCid, srcPhases, srcHead } of srcGroups) {
                  const isGlobalSplit = srcHead.serverId === 0 && splitGlobal;
                  const targetSids = isGlobalSplit ? allSplitSids : cleanToSids;
                  if (isGlobalSplit) {
                    const origIdSet = new Set(srcPhases.map((ev) => ev.id));
                    nextList = nextList.filter((ev) => !origIdSet.has(ev.id));
                    usedCampaignIds.delete(srcCid);
                    for (const srcEv of srcPhases) {
                      splitSourceIds.push(srcEv.id);
                    }
                    didSplit = true;
                  }
                  for (const toSid of targetSids) {
                    if (!isGlobalSplit && toSid === srcHead.serverId) continue;
                    if (mode === "replace") {
                      nextList = nextList.filter((ev) => !(
                        ev.serverId === toSid &&
                        ev.moduleSub === srcHead.moduleSub &&
                        ev.activityEnumId === srcHead.activityEnumId
                      ));
                    }
                    const baseCid = `s${toSid}-${srcHead.moduleSub}-${srcHead.activityEnumId}`;
                    let newCid = baseCid;
                    if (mode === "append" && usedCampaignIds.has(newCid)) {
                      let suffix = 2;
                      while (usedCampaignIds.has(`${baseCid}-${suffix}`)) suffix += 1;
                      newCid = `${baseCid}-${suffix}`;
                    }
                    usedCampaignIds.add(newCid);
                    for (const srcEv of srcPhases) {
                      const rand = `${Math.random().toString(36).slice(2, 6)}${(seq++).toString(36)}`;
                      const newId = `evt-${srcEv.moduleSub}-${ts}-${rand}`;
                      nextList.push({
                        ...srcEv,
                        id: newId,
                        serverId: toSid,
                        campaignId: newCid,
                      });
                      phaseCopyPairs.push({ fromId: srcEv.id, toId: newId });
                      addedCount += 1;
                    }
                  }
                }

                if (addedCount === 0) {
                  return { status: 400, data: { ok: false, error: "Máy chủ đích trùng với máy chủ nguồn, không có đợt nào được sao chép" } };
                }

                const splitPhaseRewardBackup = new Map();
                if (splitSourceIds.length > 0) {
                  const prePhaseRewards = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_event_phase_rewards", () => ({}));
                  if (prePhaseRewards && typeof prePhaseRewards === "object" && !Array.isArray(prePhaseRewards)) {
                    for (const origId of splitSourceIds) {
                      if (Object.hasOwn(prePhaseRewards, origId) && prePhaseRewards[origId] && typeof prePhaseRewards[origId] === "object") {
                        splitPhaseRewardBackup.set(origId, structuredClone(prePhaseRewards[origId]));
                      }
                    }
                  }
                }

                const saved = admin_engine.saveAdminEvents(conn, nextList);
                const savedIds = new Set(saved.map((ev) => ev.id));
                let copiedRewardTables = 0;
                if (splitPhaseRewardBackup.size > 0) {
                  const curPhaseRewards = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_event_phase_rewards", () => ({}));
                  const restored = curPhaseRewards && typeof curPhaseRewards === "object" && !Array.isArray(curPhaseRewards)
                    ? { ...curPhaseRewards }
                    : {};
                  for (const [origId, rowMap] of splitPhaseRewardBackup.entries()) {
                    restored[origId] = rowMap;
                  }
                  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_event_phase_rewards", restored);
                }
                try {
                  for (const pair of phaseCopyPairs) {
                    if (savedIds.has(pair.toId)) {
                      copiedRewardTables += copyPhaseRewards(conn, pair.fromId, pair.toId);
                    }
                  }
                } finally {
                  if (splitSourceIds.length > 0) {
                    clearPhaseRewards(conn, splitSourceIds);
                  }
                }
                const active = admin_engine.getActiveTimedActivityOpenInfo(conn);
                admin_engine.appendAuditLog(conn, {
                  action: "events.copy",
                  category: "events",
                  summary: didSplit
                    ? `Tách & sao chép ${addedCount} đợt sự kiện sang ${allSplitSids.map((s) => `S${s}`).join(", ")} (${mode})`
                    : `Sao chép ${addedCount} đợt sự kiện sang ${cleanToSids.map((s) => (s === 0 ? "Chung" : `S${s}`)).join(", ")} (${mode})`,
                  detail: {
                    eventIds: cleanEventIds,
                    toServerIds: cleanToSids,
                    mode,
                    splitGlobal,
                    split: didSplit,
                    ...(didSplit ? { splitServers: allSplitSids } : {}),
                    added: addedCount,
                    copiedRewardTables,
                  },
                });
                await flushWrites();
                return {
                  status: 200,
                  data: {
                    ok: true,
                    events: saved,
                    added: addedCount,
                    ...(didSplit ? { split: true, splitServers: allSplitSids } : {}),
                    activeTimedActivityOpenInfo: active,
                    pushedOnline: broadcastLiveUpdate(conn, "events"),
                  },
                };
              } catch (error) {
                return { status: 400, data: { ok: false, error: error?.message || "Lỗi sao chép sự kiện" } };
              }
            }
            if (sub === "events/rewards/copy" && req.method === "POST") {
              const { fromServerId, toServerIds, keys } = body ?? {};
              const fromSid = Number(fromServerId);
              if (fromServerId === undefined || fromServerId === null || fromServerId === "" || !Number.isInteger(fromSid) || fromSid < 0 || fromSid > 3) {
                return { status: 400, data: { ok: false, error: "Mã máy chủ nguồn (fromServerId) không hợp lệ (chỉ hỗ trợ 0..3)" } };
              }
              if (!Array.isArray(toServerIds) || toServerIds.length === 0) {
                return { status: 400, data: { ok: false, error: "Danh sách máy chủ đích (toServerIds) không hợp lệ" } };
              }
              const cleanToSids = [];
              for (const rawSid of toServerIds) {
                const parsedSid = Number(rawSid);
                if (!Number.isInteger(parsedSid) || parsedSid < 0 || parsedSid > 3) {
                  return { status: 400, data: { ok: false, error: "Mã máy chủ đích không hợp lệ (chỉ hỗ trợ 0..3)" } };
                }
                if (!cleanToSids.includes(parsedSid)) cleanToSids.push(parsedSid);
              }
              if (keys !== undefined && keys !== null) {
                if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string" && k.trim().length > 0)) {
                  return { status: 400, data: { ok: false, error: "Danh sách bảng thưởng (keys) không hợp lệ" } };
                }
              }
              try {
                const result = copyServerRewardOverrides(conn, fromSid, cleanToSids, keys ?? null);
                admin_engine.appendAuditLog(conn, {
                  action: "events.rewards.copy",
                  category: "events",
                  summary: `Sao chép ${result.copied} bảng thưởng từ ${fromSid === 0 ? "Chung" : `S${fromSid}`} sang ${result.servers.map((s) => (s === 0 ? "Chung" : `S${s}`)).join(", ") || "không có"}`,
                  detail: { fromServerId: fromSid, toServerIds: result.servers, keys: keys ?? null, copied: result.copied, reset: result.reset },
                });
                await flushWrites();
                return { status: 200, data: { ok: true, copied: result.copied, reset: result.reset, servers: result.servers } };
              } catch (error) {
                return { status: 400, data: { ok: false, error: error?.message || "Lỗi sao chép bảng thưởng giữa máy chủ" } };
              }
            }
            if (sub === "chat/history" && req.method === "GET") {
              return { status: 200, data: { ok: true, online: realChatClientCount(), world: (chatHistory.world || []).slice(-60) } };
            }
            if (sub === "chat/clear" && req.method === "POST") {
              chatHistory.world = [];
              chatHistory = pruneChatHistory(chatHistory);
              mp.saveSharedState(conn, mp.CHAT_SCOPE, "chat_history", chatHistory);
              admin_engine.appendAuditLog(conn, { action: "chat.clear", category: "chat", summary: "Xóa lịch sử Chat Thế Giới", detail: { channel: "world" } });
              await flushWrites();
              return { status: 200, data: { ok: true, world: [] } };
            }
            if (sub === "broadcast" && req.method === "POST") {
              const text = typeof body.message === "string" ? body.message.trim().slice(0, 400) : "";
              if (!text) return { status: 400, data: { ok: false, error: "Nội dung loa không được trống" } };
              const senderName = String(body.senderName || "[Hệ Thống]").trim().slice(0, 40);
              const msgData = normalizeChatMsgData({
                ChannelType: 1, Message: text, FromId: "00000000-0000-0000-0000-000000000000",
                FromName: senderName, Lv: 100, Vip: 15, ServerId: mp.safeInt(body.serverId, 1),
                ServerName: "Hệ Thống", Time: Math.floor(Date.now() / 1000),
              });
              chatHistory.world.push(msgData);
              chatHistory = pruneChatHistory(chatHistory);
              mp.saveSharedState(conn, mp.CHAT_SCOPE, "chat_history", chatHistory);
              const envelope = JSON.stringify({ Code: 0, CommandType: 3, Data: msgData });
              let sent = 0;
              for (const [sock] of chatClients.entries()) { wsSend(sock, envelope); sent++; }
              admin_engine.appendAuditLog(conn, { action: "chat.broadcast", category: "chat", summary: `Phát loa hệ thống: "${text.slice(0, 80)}"`, detail: { senderName, message: text, sentOnline: sent } });
              await flushWrites();
              return { status: 200, data: { ok: true, sentOnline: sent, msg: msgData } };
            }
            if (sub === "servers" && req.method === "GET") {
              return { status: 200, data: { ok: true, servers: admin_engine.getAdminServers(conn) } };
            }
            if (sub === "servers" && req.method === "POST") {
              const list = Array.isArray(body) ? body : (body.servers ?? body.list ?? []);
              const saved = admin_engine.saveAdminServers(conn, list);
              admin_engine.appendAuditLog(conn, { action: "servers.save", category: "servers", summary: `Cập nhật danh sách máy chủ (${saved.length} máy chủ)`, detail: { count: saved.length } });
              await flushWrites();
              return { status: 200, data: { ok: true, servers: saved, pushedOnline: broadcastLiveUpdate(conn, "servers") } };
            }
            if (sub === "servers/merge" && req.method === "POST") {
              const result = admin_engine.mergeServerAdmin(conn, body || {});
              if (!result.dryRun) {
                admin_engine.appendAuditLog(conn, {
                  action: "servers.merge",
                  category: "servers",
                  summary: `Gộp máy chủ S${result.sourceServerId} → S${result.targetServerId} (chuyển ${result.movedCount} người chơi, ${result.mergedGuilds} bang hội)`,
                  detail: {
                    sourceServerId: result.sourceServerId,
                    targetServerId: result.targetServerId,
                    movedCount: result.movedCount,
                    keptTargetConflicts: result.keptTargetConflicts,
                    keptSourceConflicts: result.keptSourceConflicts,
                    mergedGuilds: result.mergedGuilds,
                  },
                });
                await flushWrites();
                return { status: 200, data: { ok: true, result, servers: result.servers, pushedOnline: broadcastLiveUpdate(conn, "servers") } };
              }
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "servers/export" && req.method === "GET") {
              const sid = Number(parsedUrl.searchParams.get("serverId") || 2);
              const offset = Number(parsedUrl.searchParams.get("offset") || 0);
              const limit = Number(parsedUrl.searchParams.get("limit") || 5);
              const bundle = admin_engine.exportServerDataAdmin(conn, sid, { offset, limit });
              return { status: 200, data: { ok: true, bundle } };
            }
            if (sub === "servers/import" && req.method === "POST") {
              const bundle = body?.bundle || body || {};
              const result = admin_engine.importServerDataAdmin(conn, bundle);
              admin_engine.appendAuditLog(conn, {
                action: "servers.import",
                category: "servers",
                summary: `Nhập dữ liệu S${result.serverId} (${result.importedAccounts} tài khoản, ${result.importedPlayers} nhân vật)`,
                detail: result,
              });
              // Full synchronous drain to Turso (never cut off at 6s on large hero/goods batches)
              await reqDb.flushWrites();
              return { status: 200, data: { ok: true, result, tursoQueueRemaining: tursoWriteQueue.length } };
            }
            if (sub === "servers/purge-local" && req.method === "POST") {
              const sid = Number(body?.serverId || 0);
              const result = admin_engine.purgeLocalServerPlayersAdmin(conn, sid);
              admin_engine.appendAuditLog(conn, {
                action: "servers.purge_local",
                category: "servers",
                summary: `Dọn ${result.purgedPlayers} nhân vật S${result.serverId} cũ khỏi DB cụm hiện tại (giữ nguyên tài khoản)`,
                detail: result,
              });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "audit" && req.method === "GET") {
              const logs = admin_engine.getAuditLogs(conn, {
                category: parsedUrl.searchParams.get("category") || "",
                q: parsedUrl.searchParams.get("q") || "",
                limit: Math.min(200, Math.max(1, Number(parsedUrl.searchParams.get("limit")) || 100)),
              });
              return { status: 200, data: { ok: true, logs } };
            }
            if (sub === "audit/clear" && req.method === "POST") {
              const result = admin_engine.clearAuditLogs(conn);
              await flushWrites();
              return { status: 200, data: { ok: true, result, logs: [] } };
            }
            if (sub === "chat/moderation" && req.method === "GET") {
              return { status: 200, data: { ok: true, moderation: admin_engine.getChatModeration(conn) } };
            }
            if (sub === "chat/moderation" && req.method === "POST") {
              const moderation = admin_engine.saveChatModeration(conn, body);
              admin_engine.appendAuditLog(conn, { action: "chat.moderation.save", category: "chat", summary: `Cập nhật lọc chat (${moderation.bannedWords.length} từ cấm)` });
              await flushWrites();
              return { status: 200, data: { ok: true, moderation } };
            }
            if (sub === "chat/mute" && req.method === "POST") {
              const result = admin_engine.mutePlayerChat(conn, body);
              admin_engine.appendAuditLog(conn, { action: "chat.mute", category: "chat", summary: `Cấm chat ${result.entry.playerName}` });
              await flushWrites();
              return { status: 200, data: { ok: true, result, moderation: result.moderation, players: admin_engine.listRealPlayers(conn, "") } };
            }
            if (sub === "chat/unmute" && req.method === "POST") {
              const result = admin_engine.unmutePlayerChat(conn, body);
              admin_engine.appendAuditLog(conn, { action: "chat.unmute", category: "chat", summary: `Gỡ cấm chat ${result.playerId}` });
              await flushWrites();
              return { status: 200, data: { ok: true, result, moderation: result.moderation, players: admin_engine.listRealPlayers(conn, "") } };
            }
            if (sub === "guilds" && req.method === "GET") {
              return { status: 200, data: { ok: true, guilds: admin_engine.listGuildsAdmin(conn, parsedUrl.searchParams.get("q") || "") } };
            }
            if (sub === "guild/rename" && req.method === "POST") {
              const result = admin_engine.renameGuildAdmin(conn, body);
              admin_engine.appendAuditLog(conn, { action: "guild.rename", category: "guilds", summary: `Đổi tên Công Hội -> ${result.name}` });
              await flushWrites();
              return { status: 200, data: { ok: true, result, guilds: admin_engine.listGuildsAdmin(conn, "") } };
            }
            if (sub === "guild/disband" && req.method === "POST") {
              const result = admin_engine.disbandGuildAdmin(conn, body);
              admin_engine.appendAuditLog(conn, { action: "guild.disband", category: "guilds", summary: `Giải tán Công Hội ${result.name}` });
              await flushWrites();
              return { status: 200, data: { ok: true, result, guilds: admin_engine.listGuildsAdmin(conn, "") } };
            }
            if (sub === "rankings" && req.method === "GET") {
              const kind = parsedUrl.searchParams.get("kind") || "fap";
              const enumId = Number(parsedUrl.searchParams.get("enumId")) || 81;
              const serverId = Number(parsedUrl.searchParams.get("serverId")) || 0;
              const limit = Math.min(200, Math.max(1, Number(parsedUrl.searchParams.get("limit")) || 50));
              return { status: 200, data: { ok: true, kind, enumId, serverId, rankings: admin_engine.getTopRankingsAdmin(conn, { kind, enumId, serverId, limit }) } };
            }
            if (sub === "rankings/reward" && req.method === "POST") {
              if (!(await ensureAllPlayersForSettlement("Phát thưởng Top thủ công"))) return { status: 503, data: { ok: false, error: "Chưa nạp đủ người chơi, vui lòng bấm lại sau ít giây." } };
              const result = admin_engine.distributeRankRewardsAdmin(conn, body);
              admin_engine.appendAuditLog(conn, { action: "rankings.reward", category: "rewards", summary: `Phát thưởng Top -> ${result.deliveredCount} người chơi` });
              await flushWrites();
              return { status: 200, data: { ok: true, result, pushedOnline: broadcastLiveUpdate(conn, "reward") } };
            }
            if (sub === "backup/export" && req.method === "GET") {
              return { status: 200, data: { ok: true, backup: admin_engine.exportAdminBackup(conn) } };
            }
            if (sub === "backup/import" && req.method === "POST") {
              const payload = body?.backup && typeof body.backup === "object" ? body.backup : body;
              const result = admin_engine.importAdminBackup(conn, payload);
              admin_engine.appendAuditLog(conn, { action: "backup.import", category: "backup", summary: `Khôi phục Backup JSON` });
              await flushWrites();
              return { status: 200, data: { ok: true, result, pushedOnline: broadcastLiveUpdate(conn, "sync") } };
            }
            if (sub === "charges/sales" && req.method === "GET") {
              return { status: 200, data: { ok: true, ...admin_engine.getChargeSalesAdmin(conn) } };
            }
            if (sub === "charges" && req.method === "GET") {
              return { status: 200, data: { ok: true, ...admin_engine.getChargeOrdersAdmin(conn, { q: parsedUrl.searchParams.get("q") || "", status: parsedUrl.searchParams.get("status") || "", limit: Math.min(300, Math.max(1, Number(parsedUrl.searchParams.get("limit")) || 100)) }) } };
            }
            if (sub === "charges/reconcile" && req.method === "POST") {
              const result = admin_engine.reconcileChargeOrderAdmin(conn, body);
              admin_engine.appendAuditLog(conn, { action: "charges.reconcile", category: "charges", summary: `Đối soát đơn nạp ${result.orderId}` });
              await flushWrites();
              return { status: 200, data: { ok: true, result, ...admin_engine.getChargeOrdersAdmin(conn, { limit: 100 }) } };
            }
            if (sub === "charges/revoke" && req.method === "POST") {
              const pid = String(body?.playerId || "").trim();
              if (pid && snapshotStore) await snapshotStore.ensurePlayerLoaded(pid);
              const result = admin_engine.revokeChargeOrderAdmin(conn, body || {});
              admin_engine.appendAuditLog(conn, {
                action: "charges.revoke",
                category: "charges",
                summary: `Thu hồi đơn nạp ${result.orderId} của ${result.playerName}`,
                detail: result,
              });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "charges/month-cards" && req.method === "POST") {
              const mode = body?.mode;
              const playerId = String(body?.playerId || "").trim();
              let result;
              if (mode === "grant") {
                if (playerId && snapshotStore) await snapshotStore.ensurePlayerLoaded(playerId);
                result = admin_engine.grantMonthCardAdmin(conn, { ...body, playerId });
              } else if (mode === "audit" || mode === "repair") {
                const orders = admin_engine.listMonthCardOrders(conn);
                if (snapshotStore) {
                  const ids = new Set(orders.map((order) => String(order.PlayerId || "").trim()));
                  for (const pid of ids) {
                    if (pid && (!playerId || pid === playerId)) await snapshotStore.ensurePlayerLoaded(pid);
                  }
                }
                result = admin_engine.auditMonthCardsAdmin(conn, { apply: mode === "repair", playerId });
              } else {
                return { status: 400, data: { ok: false, error: "Chế độ thẻ tháng không hợp lệ" } };
              }
              await flushWrites();
              return { status: 200, data: { ok: true, ...result } };
            }
            if (sub === "charges/delete" && req.method === "POST") {
              const result = admin_engine.deleteChargeOrdersAdmin(conn, body || {});
              admin_engine.appendAuditLog(conn, {
                action: "charges.delete",
                category: "charges",
                summary: `Xóa ${result.deleted} đơn nạp đã hủy, bỏ qua ${result.skipped} đơn`,
                detail: result,
              });
              await flushWrites();
              return { status: 200, data: { ok: true, result } };
            }
            if (sub === "payment-config" && req.method === "GET") {
              return { status: 200, data: { ok: true, config: vietqr.getAdminPaymentConfig(conn) } };
            }
            if (sub === "payment-config" && req.method === "POST") {
              const config = vietqr.savePaymentConfig(conn, body || {});
              admin_engine.appendAuditLog(conn, {
                action: "payment.config.save",
                category: "charges",
                summary: `Cập nhật VietQR (${config.provider.toUpperCase()} · ${config.bankCode} ${config.accountNo || "chưa gắn STK"})`,
                detail: { provider: config.provider, bankCode: config.bankCode, enabled: config.enabled, bonusPercent: config.bonusPercent },
              });
              await flushWrites();
              return { status: 200, data: { ok: true, config } };
            }
            if (sub === "payment-test-webhook" && req.method === "POST") {
              const code = String(body?.payCode || body?.orderId || "").trim();
              if (!code) return { status: 400, data: { ok: false, error: "Thiếu PayCode / OrderId để test!" } };
              const order = vietqr.findOrderByCodeOrId(conn, { orderId: code, payCode: code.toUpperCase() });
              if (!order) return { status: 404, data: { ok: false, error: `Không tìm thấy đơn ${code}` } };
              if (order.PlayerId && snapshotStore) {
                await snapshotStore.ensurePlayerLoaded(String(order.PlayerId));
              }
              const simProvider = String(body?.provider || "sepay").toLowerCase() === "payos" ? "payos" : "sepay";
              const resObj = vietqr.fulfillChargeOrder(conn, {
                orderId: order.OrderId,
                paidVnd: Number(body?.paidVnd ?? order.AmountVnd ?? 0),
                gatewayTxId: `TEST-${Date.now()}`,
                provider: simProvider,
                note: `Admin test webhook (${simProvider.toUpperCase()})`,
                manualByAdmin: false,
              });
              admin_engine.appendAuditLog(conn, {
                action: "payment.test_webhook",
                category: "charges",
                summary: `Test webhook ${simProvider.toUpperCase()} cho đơn ${order.PayCode || order.OrderId}`,
                detail: resObj,
              });
              await flushWrites();
              return { status: 200, data: { ok: true, result: resObj, ...admin_engine.getChargeOrdersAdmin(conn, { limit: 100 }) } };
            }
            // ---- REMOTE CODE UPDATE & 2-WAY PC VPS CONFIG BRIDGE (/api/admin/host/*) ----
            if (sub === "host/vps-config" && req.method === "GET") {
              const uiUrl = String(process.env.INU_VPS_UI_URL || "").trim().replace(/\/+$/, "");
              const uiTok = String(process.env.INU_VPS_UI_TOKEN || "").trim();
              if (!uiUrl || !uiTok) {
                return {
                  status: 200,
                  data: {
                    ok: true,
                    bridged: false,
                    message: "Node này không chạy qua app InuYasha PC VPS (vps_ui.mjs rev>=8) nên chỉ xem thông số runtime.",
                    config: {
                      mode: isOverflowWorkerMode ? "overflow" : "direct",
                      nodeId: String(process.env.INU_NODE_ID || "pc-vps"),
                      port: Number(process.env.PORT || 8089),
                      maxLoad: clusterBalancer?.peerMaxLoad ?? 80,
                      maxGuests: clusterBalancer?.maxHostedGuests ?? 600,
                      autoUpdate: _autoUpdateState.enabled,
                    },
                  },
                };
              }
              const ac = new AbortController();
              const t = setTimeout(() => ac.abort(), 8000);
              try {
                const r = await fetch(`${uiUrl}/ui/api/remote/state`, {
                  method: "GET",
                  headers: { "X-Vps-Ui-Token": uiTok },
                  signal: ac.signal,
                });
                const d = await r.json();
                return { status: r.ok ? 200 : r.status, data: d };
              } catch (e) {
                return { status: 502, data: { ok: false, error: `Không gọi được PC VPS UI bridge: ${String(e?.message || e)}` } };
              } finally {
                clearTimeout(t);
              }
            }
            if (sub === "host/vps-config" && req.method === "POST") {
              const uiUrl = String(process.env.INU_VPS_UI_URL || "").trim().replace(/\/+$/, "");
              const uiTok = String(process.env.INU_VPS_UI_TOKEN || "").trim();
              if (!uiUrl || !uiTok) {
                return { status: 400, data: { ok: false, error: "Node này chưa bật cầu nối 2 chiều với app PC VPS (cần vps_ui.mjs rev>=8)." } };
              }
              const ac = new AbortController();
              const t = setTimeout(() => ac.abort(), 15000);
              try {
                const r = await fetch(`${uiUrl}/ui/api/remote/config`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", "X-Vps-Ui-Token": uiTok },
                  body: JSON.stringify(body || {}),
                  signal: ac.signal,
                });
                const d = await r.json();
                if (r.ok && d?.ok && clusterBalancer) {
                  if (Number.isFinite(Number(d.config?.maxLoad))) {
                    clusterBalancer.peerMaxLoad = Math.max(20, Math.min(95, Number(d.config.maxLoad)));
                  }
                  if (Number.isFinite(Number(d.config?.maxGuests))) {
                    clusterBalancer.maxHostedGuests = Math.max(10, Math.min(10000, Number(d.config.maxGuests)));
                  }
                }
                admin_engine.appendAuditLog(conn, {
                  action: "host.vps_config.remote_save",
                  category: "system",
                  summary: `Sửa cấu hình PC VPS từ xa (node=${d?.config?.nodeId || "?"}, load=${d?.config?.maxLoad}%, guest=${d?.config?.maxGuests}, reload=${d?.reloadMode || "none"})`,
                  detail: { configVersion: d?.configVersion, reloadMode: d?.reloadMode, config: d?.config },
                });
                await flushWrites();
                return { status: r.ok ? 200 : r.status, data: d };
              } catch (e) {
                return { status: 502, data: { ok: false, error: `Lỗi đồng bộ cấu hình xuống PC VPS: ${String(e?.message || e)}` } };
              } finally {
                clearTimeout(t);
              }
            }
            if (sub === "host/vps-action" && req.method === "POST") {
              const uiUrl = String(process.env.INU_VPS_UI_URL || "").trim().replace(/\/+$/, "");
              const uiTok = String(process.env.INU_VPS_UI_TOKEN || "").trim();
              if (!uiUrl || !uiTok) {
                return { status: 400, data: { ok: false, error: "Node này chưa bật cầu nối 2 chiều với app PC VPS (cần vps_ui.mjs rev>=8)." } };
              }
              const ac = new AbortController();
              const t = setTimeout(() => ac.abort(), 20000);
              try {
                const r = await fetch(`${uiUrl}/ui/api/remote/action`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", "X-Vps-Ui-Token": uiTok },
                  body: JSON.stringify(body || {}),
                  signal: ac.signal,
                });
                const d = await r.json();
                admin_engine.appendAuditLog(conn, {
                  action: `host.vps_action.${String(body?.action || "unknown")}`,
                  category: "system",
                  summary: `Thực thi lệnh từ xa trên PC VPS: ${String(body?.action || "")}`,
                  detail: d,
                });
                await flushWrites();
                return { status: r.ok ? 200 : r.status, data: d };
              } catch (e) {
                return { status: 502, data: { ok: false, error: `Lỗi gửi lệnh xuống PC VPS: ${String(e?.message || e)}` } };
              } finally {
                clearTimeout(t);
              }
            }
            if (sub === "host/update-status" && req.method === "GET") {
              const st = await getHostUpdateStatus(parsedUrl.searchParams.get("fetch") !== "0");
              return { status: 200, data: { ok: true, ...st } };
            }
            if (sub === "host/update" && req.method === "POST") {
              const allowed = isOverflowWorkerMode || /^(1|true|yes|on)$/i.test(String(process.env.INU_REMOTE_UPDATE || ""));
              if (!allowed) {
                return { status: 403, data: { ok: false, error: "Node này không bật cập nhật từ xa (chỉ VPS Overflow hoặc node có INU_REMOTE_UPDATE=1). Render tự deploy qua git push." } };
              }
              const st = await getHostUpdateStatus(true);
              const restartOnly = body?.restartOnly === true;
              if (restartOnly) {
                const useSelfRespawn = !st.supervised;
                admin_engine.appendAuditLog(conn, {
                  action: "host.restart",
                  category: "system",
                  summary: `Khởi động lại VPS từ xa (${st.localCommit || APP_VERSION}, mode=${st.supervised ? "supervised" : "self-respawn"})`,
                  detail: { commit: st.localCommit, supervised: st.supervised },
                });
                await flushWrites();
                setTimeout(() => { void gracefulShutdown("REMOTE_RESTART", { respawn: useSelfRespawn }); }, 1200);
                return {
                  status: 200,
                  data: {
                    ok: true,
                    updated: false,
                    restarting: true,
                    from: st.localCommit,
                    to: st.localCommit,
                    message: st.supervised
                      ? "Đã gửi lệnh khởi động lại VPS (run_vps.bat tự bật lại sau ~3 giây)."
                      : "Đã gửi lệnh khởi động lại VPS (tự khởi chạy lại tiến trình Node sau ~2 giây).",
                  },
                };
              }
              if (!st.gitRepo) return { status: 400, data: { ok: false, error: "Thư mục VPS không phải git repo (cần git clone từ GitHub) nên không thể tự cập nhật.", status: st } };
              if (st.dirty) return { status: 409, data: { ok: false, error: `VPS có file code bị sửa cục bộ (${(st.dirtyFiles || []).slice(0, 5).join(", ")}), hủy cập nhật để an toàn. Hãy git stash/checkout trên VPS.`, status: st } };
              if (st.behind <= 0) return { status: 200, data: { ok: true, updated: false, message: "VPS đã là bản mới nhất.", status: st } };
              try {
                await runGitCmd(["merge", "--ff-only", `origin/${st.branch}`], 60000);
              } catch (mergeErr) {
                return { status: 500, data: { ok: false, error: `git merge thất bại: ${String(mergeErr?.message || mergeErr).slice(0, 300)}`, status: st } };
              }
              const after = await getHostUpdateStatus(false);
              const willRestart = body?.restart !== false;
              const useSelfRespawn = !st.supervised;
              admin_engine.appendAuditLog(conn, {
                action: "host.update",
                category: "system",
                summary: `Cập nhật code từ xa: ${st.localCommit} → ${after.localCommit} (${st.behind} commit)${willRestart ? " + tự khởi động lại" : ""}`,
                detail: { from: st.localCommit, to: after.localCommit, behind: st.behind, supervised: st.supervised, selfRespawn: useSelfRespawn },
              });
              await flushWrites();
              if (willRestart) {
                setTimeout(() => { void gracefulShutdown("REMOTE_UPDATE", { respawn: useSelfRespawn }); }, 1500);
              }
              return {
                status: 200,
                data: {
                  ok: true,
                  updated: true,
                  restarting: willRestart,
                  needsManualRestart: !willRestart,
                  from: st.localCommit,
                  to: after.localCommit,
                  message: willRestart
                    ? (st.supervised
                        ? "Đã tải code mới, VPS sẽ tự khởi động lại qua run_vps.bat sau ~3 giây."
                        : "Đã tải code mới, VPS đang tự khởi động lại tiến trình Node sau ~2 giây.")
                    : "Đã tải code mới thành công (chưa khởi động lại theo tùy chọn).",
                },
              };
            }
            // Đếm thô trang bị theo tướng của máy chủ NÀY (ẩn danh), cho S1 gộp cả cụm. Chỉ cục bộ, không gọi tiếp máy khác.
            if (sub === "guide-stats/raw" && req.method === "GET") {
              return { status: 200, data: { ok: true, raw: collectGuideStatsRaw(conn) } };
            }
            // ---- ADMIN AI ASSISTANT (/api/admin/ai/*) ----
            if (sub === "ai/internal-keys" && req.method === "GET") {
              if (String(req.headers["x-ai-hub-client"] || "").trim() !== "1") {
                return { status: 403, data: { ok: false, error: "Internal hub header required" } };
              }
              return {
                status: 200,
                data: {
                  ok: true,
                  bundle: admin_ai.getInternalHubBundle(conn),
                },
              };
            }
            if (sub === "ai/config" && req.method === "GET") {
              const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
              const reqProto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
              const selfOrigin = reqHost ? `${reqProto}://${reqHost}` : "";
              const cfg = await admin_ai.getPublicAiConfigAsync(conn, {
                selfOrigin,
                forceRefresh: parsedUrl.searchParams.get("refresh") === "1",
              });
              return {
                status: 200,
                data: {
                  ok: true,
                  config: cfg,
                  backupsCount: admin_ai.listAiBackups(conn, 30).length,
                },
              };
            }
            if (sub === "ai/config" && req.method === "POST") {
              const saved = admin_ai.saveAiConfig(conn, body || {});
              admin_engine.appendAuditLog(conn, {
                action: "ai.config.save",
                category: "ai",
                summary: `Cập nhật cấu hình Trợ Lý AI (mode=${saved.providerMode}, Gemini=${saved.geminiModel}, OR=${saved.openrouterModel})`,
                detail: {
                  providerMode: saved.providerMode,
                  geminiModel: saved.geminiModel,
                  openrouterModel: saved.openrouterModel,
                  geminiConfigured: saved.geminiConfigured,
                  openrouterConfigured: saved.openrouterConfigured,
                },
              });
              await flushWrites();
              return { status: 200, data: { ok: true, config: saved } };
            }
            if (sub === "ai/test" && req.method === "POST") {
              const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
              const reqProto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
              const selfOrigin = reqHost ? `${reqProto}://${reqHost}` : "";
              const results = await admin_ai.testAiConnections(conn, { selfOrigin });
              return { status: 200, data: { ok: true, results } };
            }
            if (sub === "ai/backups" && req.method === "GET") {
              const limit = Math.max(1, Math.min(30, Number(parsedUrl.searchParams.get("limit")) || 25));
              return { status: 200, data: { ok: true, backups: admin_ai.listAiBackups(conn, limit) } };
            }
            if (sub === "ai/chat" && req.method === "POST") {
              const presence = buildAdminPresenceSnapshot();
              const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
              const reqProto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
              const selfOrigin = reqHost ? `${reqProto}://${reqHost}` : "";
              const aiRuntimeCtx = {
                selfOrigin,
                chatOnline: realChatClientCount(),
                onlinePlayerIds: presence.onlinePlayerIds,
                lastSeenMap: presence.lastSeenMap,
                dbMode: tursoHydrated ? "render-turso" : "render-sqlite",
                version: APP_VERSION,
                ensurePlayerLoaded: async (pid) => {
                  if (snapshotStore && pid) {
                    await snapshotStore.ensurePlayerLoaded(String(pid));
                  }
                },
                getHealthSummary: () => ({
                  rssMb: Math.round(process.memoryUsage().rss / 1048576),
                  heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1048576),
                  tursoQueueLen: tursoWriteQueue.length,
                  clusterPeers: clusterBalancer ? clusterBalancer.peers?.size || 0 : 0,
                  snapshotHotCount: snapshotStore ? snapshotStore.hotPlayers?.size || 0 : 0,
                }),
                searchOfflinePlayers: async (queryStr, maxRows, seenSet) => {
                  if (!turso || !snapshotStore?.enabled || !queryStr) return [];
                  const q = `%${String(queryStr).trim()}%`;
                  const [tRes] = await turso.executeBatch(
                    [
                      {
                        sql: `SELECT player_id, account_id, server_id, player_name, lv, vip, fap, updated_at
                              FROM player_snapshots
                              WHERE player_id LIKE ? OR player_name LIKE ? OR account_id LIKE ?
                              ORDER BY fap DESC, lv DESC LIMIT ?`,
                        params: [q, q, q, Math.max(1, Math.min(20, maxRows || 10))],
                      },
                    ],
                    { timeoutMs: 6000, retries: 1 }
                  );
                  const out = [];
                  for (const sr of tRes?.rows || []) {
                    const pid = String(sr?.player_id || "");
                    if (!pid || seenSet.has(pid) || mp.isBotPlayerId(pid)) continue;
                    out.push({
                      player_id: pid,
                      player_name: String(sr.player_name || ""),
                      server_id: Math.max(1, Math.trunc(Number(sr.server_id || 1))),
                      lv: Math.max(1, Math.trunc(Number(sr.lv || 1))),
                      vip: Math.max(0, Math.trunc(Number(sr.vip || 0))),
                      fap: Math.max(0, Math.trunc(Number(sr.fap || 0))),
                      archived_in_turso: true,
                    });
                  }
                  return out;
                },
              };
              const chatResult = await admin_ai.runAdminAiChat(conn, body || {}, aiRuntimeCtx);
              return { status: 200, data: chatResult };
            }
            if (sub === "ai/confirm" && req.method === "POST") {
              const confirmRes = await admin_ai.confirmPendingAction(conn, body?.actionId, {
                ensurePlayerLoaded: async (pid) => {
                  if (snapshotStore && pid) {
                    await snapshotStore.ensurePlayerLoaded(String(pid));
                  }
                },
                flushWrites,
                broadcastChat: (text) => {
                  const msgData = normalizeChatMsgData({
                    ChannelType: 1,
                    Message: String(text || "").slice(0, 300),
                    FromId: "00000000-0000-0000-0000-000000000000",
                    FromName: "[Hệ Thống]",
                    Lv: 100,
                    Vip: 15,
                    ServerId: 1,
                    ServerName: "Hệ Thống",
                    Time: Math.floor(Date.now() / 1000),
                  });
                  chatHistory.world.push(msgData);
                  chatHistory = pruneChatHistory(chatHistory);
                  mp.saveSharedState(conn, mp.CHAT_SCOPE, "chat_history", chatHistory);
                  const envelope = JSON.stringify({ Code: 0, CommandType: 3, Data: msgData });
                  let sent = 0;
                  for (const [sock] of chatClients.entries()) {
                    wsSend(sock, envelope);
                    sent++;
                  }
                  return { sentOnline: sent, message: msgData.Message };
                },
              });
              if (["events", "notices", "system"].includes(confirmRes.refreshHint)) {
                broadcastLiveUpdate(conn, confirmRes.refreshHint);
              }
              return { status: 200, data: confirmRes };
            }
            if (sub === "ai/cancel" && req.method === "POST") {
              return { status: 200, data: admin_ai.cancelPendingAction(body?.actionId) };
            }
            if (sub === "ai/rollback" && req.method === "POST") {
              const rbRes = await admin_ai.rollbackAiBackup(conn, body?.backupId, {
                ensurePlayerLoaded: async (pid) => {
                  if (snapshotStore && pid) {
                    await snapshotStore.ensurePlayerLoaded(String(pid));
                  }
                },
                flushWrites,
              });
              broadcastLiveUpdate(conn, "ai_rollback");
              return { status: 200, data: rbRes };
            }
            return { status: 404, data: { ok: false, error: `Unknown admin route: ${sub}` } };
          } catch (adminErr) {
            return { status: 400, data: { ok: false, error: String(adminErr?.message || adminErr) } };
          } finally {
            reqDb.cleanup();
          }
        };

        if (idemInfo) {
          const execPromise = runAdminRoute();
          adminIdempotencyCache.set(idemInfo.key, {
            promise: execPromise,
            response: null,
            expires: Date.now() + idemInfo.ttlMs,
          });
          const resp = await execPromise;
          if (staffCtx && resp.status < 400) resp.data = adminStaff.staffSanitizeResponse(staffCtx, sub, req.method, resp.data);
          recordAdminHistory(req.method, sub, typeof body !== "undefined" ? body : null, resp);
          if (resp.status >= 400) {
            adminIdempotencyCache.delete(idemInfo.key);
          } else {
            adminIdempotencyCache.set(idemInfo.key, {
              promise: null,
              response: resp,
              expires: Date.now() + idemInfo.ttlMs,
            });
            if (adminIdempotencyCache.size > ADMIN_IDEM_MAX_ENTRIES) {
              pruneAdminIdempotencyCache();
            }
          }
          return sendJson(res, resp.data, resp.status);
        }

        const resp = await runAdminRoute();
        if (staffCtx && resp.status < 400) resp.data = adminStaff.staffSanitizeResponse(staffCtx, sub, req.method, resp.data);
        recordAdminHistory(req.method, sub, typeof body !== "undefined" ? body : null, resp);
        return sendJson(res, resp.data, resp.status);
      }

      const getPeerClusterApiUrls = (conn) => {
        const selfHost = String(req.headers.host || "").toLowerCase().split(":")[0];
        const selfExt = String(process.env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "").toLowerCase();
        const urls = [];
        const seen = new Set();
        try {
          for (const sv of admin_engine.getAdminServers(conn) || []) {
            const sid = Number(sv?.id || 0);
            let raw = String(sv?.apiUrl || "").trim().replace(/\/+$/, "");
            if (!raw && sid === 1) {
              raw = s1PeerUrl();
            }
            if (!raw || !/^https?:\/\//i.test(raw)) continue;
            const low = raw.toLowerCase();
            if (selfExt && low === selfExt) continue;
            if (selfHost && low.includes(`://${selfHost}`)) continue;
            if (!seen.has(low)) {
              seen.add(low);
              urls.push(raw);
            }
          }
        } catch { /* ignore */ }
        return urls;
      };

      const fetchPeerJson = async (url, headers = {}, timeoutMs = 4500) => {
        const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const tm = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
        try {
          const resp = await fetch(url, { headers, signal: ctl ? ctl.signal : undefined });
          if (!resp.ok) return null;
          return await resp.json().catch(() => null);
        } catch {
          return null;
        } finally {
          if (tm) clearTimeout(tm);
        }
      };

      const existsOnPeerClusters = async (conn, candidates, _peerSig) => {
        const accounts = [...new Set(candidates.map((value) => {
          const account = String(value ?? "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim().toLowerCase();
          return normalizePhoneVN(account) || account;
        }).filter(Boolean))];
        if (!accounts.length) return false;

        const queries = accounts.map((account) => ({ account, sig: signPeerAccountQuery(account) }));
        const peerSig = String(_peerSig || "").trim();
        if (/^[0-9a-f]{24}$/.test(peerSig) && queries.some(({ sig }) =>
          crypto.timingSafeEqual(Buffer.from(peerSig, "hex"), Buffer.from(sig, "hex"))
        )) {
          return false;
        }

        const results = await Promise.all(getPeerClusterApiUrls(conn).flatMap((peerBase) =>
          queries.map(async ({ account, sig }) => {
            const data = await fetchPeerJson(
              `${peerBase}/api/sdk/exists?account=${encodeURIComponent(account)}`,
              { "x-inu-peer-sig": sig }
            );
            return data?.State === 1 && Boolean(data?.Result?.AccountId);
          })
        ));
        return results.some(Boolean);
      };

      const fetchPeerPostJson = async (url, bodyObj, headers = {}, timeoutMs = 4500) => {
        if (!/^https:\/\//i.test(url)) return null;
        const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
        const tm = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
        try {
          const resp = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify(bodyObj || {}),
            redirect: "error",
            signal: ctl ? ctl.signal : undefined,
          });
          if (!resp.ok) return null;
          return await resp.json().catch(() => null);
        } catch {
          return null;
        } finally {
          if (tm) clearTimeout(tm);
        }
      };

      const mirrorAccountIntoLocalDb = async (conn, { accountId, accountKey, rawPwd, token = "", phone = "", email = "" }) => {
        const accId = String(accountId || "").trim();
        const normKey = String(accountKey || "").trim().toLowerCase();
        const normPhone = normalizePhoneVN(phone);
        const normEmail = isValidEmailAddress(email) ? String(email).trim().toLowerCase() : (isValidEmailAddress(normKey) ? normKey : "");
        if (!accId || !normKey) return false;
        const existing = conn
          .execute("SELECT account_id, phone FROM accounts WHERE account_id = ? OR LOWER(account_key) = LOWER(?) LIMIT 1", [accId, normKey])
          .fetchone();
        if (existing) {
          const targetAid = String(existing.account_id);
          if (normPhone && !normalizePhoneVN(existing.phone)) {
            conn.execute("UPDATE accounts SET phone = ? WHERE account_id = ?", [normPhone, targetAid]);
          }
          if (normEmail || normPhone) {
            const curProf = mp.loadSharedState(conn, `acct:${targetAid}`, "portal_profile", () => ({}));
            if ((!curProf.email && normEmail) || (!curProf.phone && normPhone)) {
              mp.saveSharedState(conn, `acct:${targetAid}`, "portal_profile", {
                email: curProf.email || normEmail,
                phone: curProf.phone || normPhone,
                updatedAt: nowTs(),
              });
            }
          }
          return false;
        }
        const secretPwd = rawPwd || crypto.randomBytes(16).toString("hex");
        const [salt, pwhash] = await hashPwFastAsync(secretPwd);
        const now = nowTs();
        conn.execute(
          `INSERT OR IGNORE INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)`,
          [accId, normKey, salt, pwhash, normPhone, String(token || ""), now, now]
        );
        if (normEmail || normPhone) {
          mp.saveSharedState(conn, `acct:${accId}`, "portal_profile", {
            email: normEmail,
            phone: normPhone,
            updatedAt: now,
          });
        }
        return true;
      };

      // Cross-cluster login verification & password sync:
      // Accounts provisioned on S2/S3 via in-game SSO (server_core.js sso_cluster) have pw_hash = '' (or stale hash
      // after password change on S1). Verify (account, password) securely against peer clusters (S1 primary) via
      // signed POST /api/internal/peer-verify-login, then sync the verified password hash onto matching local rows.
      const verifyAndSyncViaPeerClusters = async (reqDb, acc, pwd) => {
        const cleanAcc = String(acc || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
        const cleanPwd = String(pwd || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
        if (!cleanAcc || !cleanPwd) return null;
        const peerUrls = getPeerClusterApiUrls(reqDb.conn);
        if (!peerUrls.length) return null;
        const sig = signPeerAccountQuery(`peer_login:${cleanAcc.toLowerCase()}`);
        for (const peerBase of peerUrls) {
          const pData = await fetchPeerPostJson(
            `${peerBase}/api/internal/peer-verify-login`,
            { account: cleanAcc, password: cleanPwd },
            { "x-inu-peer-sig": sig },
            5000
          );
          if (!pData?.ok || !pData?.accountId) continue;

          const peerAccId = String(pData.accountId).trim();
          const normKey = String(pData.accountKey || cleanAcc).trim().toLowerCase();
          const [newSalt, newHash] = await hashPwFastAsync(cleanPwd);
          if (portalApi.isPortalAccountDeleted(reqDb.conn, peerAccId)) continue;
          const now = nowTs();

          const byKeyRows = reqDb.conn
            .execute("SELECT account_id, account_key FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 5", [normKey])
            .fetchall();
          const byIdRow = reqDb.conn
            .execute("SELECT account_id, account_key FROM accounts WHERE account_id = ? LIMIT 1", [peerAccId])
            .fetchone();

          const targetRows = new Map();
          for (const r of byKeyRows) {
            if (r?.account_id) targetRows.set(String(r.account_id), r);
          }
          if (byIdRow?.account_id) {
            const kLow = String(byIdRow.account_key || "").trim().toLowerCase();
            if (!kLow || kLow === normKey || kLow.startsWith("sso_")) {
              if (!targetRows.has(String(byIdRow.account_id))) {
                targetRows.set(String(byIdRow.account_id), byIdRow);
              }
            }
          }

          if (targetRows.size > 0) {
            const hasKeyOwner = byKeyRows.length > 0;
            const peerPhone = normalizePhoneVN(pData.phone || "");
            const peerEmail = isValidEmailAddress(pData.email) ? String(pData.email).trim().toLowerCase() : (isValidEmailAddress(normKey) ? normKey : "");
            for (const [aid, row] of targetRows.entries()) {
              const curKey = String(row.account_key || "").trim();
              const shouldRepairKey = !hasKeyOwner && (!curKey || curKey.toLowerCase().startsWith("sso_"));
              if (shouldRepairKey) {
                reqDb.conn.execute(
                  "UPDATE accounts SET account_key = ?, pw_salt = ?, pw_hash = ?, phone = COALESCE(NULLIF(phone, ''), ?), last_login_at = ? WHERE account_id = ?",
                  [normKey, newSalt, newHash, peerPhone, now, aid]
                );
              } else {
                reqDb.conn.execute(
                  "UPDATE accounts SET pw_salt = ?, pw_hash = ?, phone = COALESCE(NULLIF(phone, ''), ?), last_login_at = ? WHERE account_id = ?",
                  [newSalt, newHash, peerPhone, now, aid]
                );
              }
              if (peerEmail || peerPhone) {
                const curProf = mp.loadSharedState(reqDb.conn, `acct:${aid}`, "portal_profile", () => ({}));
                if ((!curProf.email && peerEmail) || (!curProf.phone && peerPhone)) {
                  mp.saveSharedState(reqDb.conn, `acct:${aid}`, "portal_profile", {
                    email: curProf.email || peerEmail,
                    phone: curProf.phone || peerPhone,
                    updatedAt: now,
                  });
                }
              }
            }
            reqDb.conn.commit();
            return { ok: true, accountId: byKeyRows[0]?.account_id || peerAccId, accountKey: normKey, token: String(pData.token || ""), mutated: true };
          }

          await mirrorAccountIntoLocalDb(reqDb.conn, {
            accountId: peerAccId,
            accountKey: normKey,
            rawPwd: cleanPwd,
            token: pData.token || "",
            phone: pData.phone || "",
            email: pData.email || "",
          });
          reqDb.conn.commit();
          return { ok: true, accountId: peerAccId, accountKey: normKey, token: String(pData.token || ""), mutated: true };
        }
        return null;
      };

      const handleSdkHttpRoute = async (action, queryDict, bodyStr) => {
        const qWithPeer = { ...queryDict, _peerSig: String(req.headers["x-inu-peer-sig"] || "") };
        if (
          (action === "register" || action === "register_otp_send") &&
          !(turso && !tursoHydrated && tursoReadsBlocked)
        ) {
          const params = Object.fromEntries(Object.entries(queryDict).map(([key, value]) =>
            [key, Array.isArray(value) ? value[0] : value]
          ));
          Object.assign(params, Object.fromEntries(new URLSearchParams(bodyStr)));
          const candidates = [
            params.account,
            params.email,
            params.phone,
            mailOtp.normalizeEmail(params.verify_email || params.email ||
              (action === "register_otp_send" ? params.account : "")),
          ];
          const conn = db.getConnection();
          let exists;
          try {
            exists = await existsOnPeerClusters(conn, candidates, qWithPeer._peerSig);
          } finally {
            conn.close();
          }
          if (exists) {
            return sendJson(res, { State: -1110006, Message: "Tài khoản đã tồn tại!" }, 200);
          }
        }
        if (turso && !tursoHydrated) {
          if (tursoReadsBlocked) {
            return sendJson(res, { code: 503, status: -1, msg: "Cơ sở dữ liệu đang bảo trì, vui lòng thử lại sau!" }, 503);
          }
          const { statusCode, data } = await handleSdkTursoRequest(turso, action, queryDict, bodyStr);
          return sendJson(res, data, statusCode);
        }
        const accCand = String(queryDict?.account || queryDict?.email || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
        // Indexed on-demand lookup on RAM cache-miss (handles Render zero-downtime deploy overlap; ~3 row reads, negative-cached 60s).
        if (turso && tursoHydrated && (action === "login" || action === "exists" || action === "otp_send" || action === "pwdfindback" || action === "otp_reset" || action === "register_otp_send" || action === "register")) {
          if (accCand) {
            await hydrateAccountFromTursoIfMissing([accCand]);
          }
        }
        const reqDb = makeRequestDb(db.getConnection());
        try {
          let { statusCode, data } = await handleSdkRequest(reqDb.dbManager, action, qWithPeer, bodyStr);
          // Peer-cluster account recovery: if account only exists on S1/S2/S3 (or local sso_cluster row has empty pw_hash), verify via peer and sync.
          const isPeerLookup = action === "login" || action === "exists" || action === "otp_send" || action === "pwdfindback";
          if (
            isPeerLookup &&
            accCand &&
            !qWithPeer._peerSig &&
            (data?.State === -1110001 || (action === "login" && data?.State === -1110005))
          ) {
            if (action === "login") {
              const pwdCand = String(queryDict?.pwd || queryDict?.password || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
              if (pwdCand) {
                const peerSynced = await verifyAndSyncViaPeerClusters(reqDb, accCand, pwdCand);
                if (peerSynced?.ok) {
                  const retryRes = await handleSdkRequest(reqDb.dbManager, action, qWithPeer, bodyStr);
                  statusCode = retryRes.statusCode;
                  data = retryRes.data;
                }
              }
            } else {
              const peerUrls = getPeerClusterApiUrls(reqDb.conn);
              for (const peerBase of peerUrls) {
                const pUrl = `${peerBase}/api/sdk/exists?account=${encodeURIComponent(accCand)}`;
                const pData = await fetchPeerJson(pUrl, { "x-inu-peer-sig": signPeerAccountQuery(accCand) });
                if (pData?.State === 1 && pData?.Result?.AccountId) {
                  await mirrorAccountIntoLocalDb(reqDb.conn, {
                    accountId: pData.Result.AccountId,
                    accountKey: pData.Result.AccountKey || accCand,
                    rawPwd: "",
                    token: "",
                    phone: pData.Result.Phone || "",
                    email: pData.Result.Email || "",
                  });
                  const retryRes = await handleSdkRequest(reqDb.dbManager, action, qWithPeer, bodyStr);
                  statusCode = retryRes.statusCode;
                  data = retryRes.data;
                  break;
                }
              }
            }
          }
          if (action === "login" && data?.State === 1 && snapshotStore) {
            try {
              const loginAccId = String(data?.Result?.AccountId || data?.Result?.AccountID || "").trim();
              if (loginAccId) {
                const peerLoads = {};
                if (clusterBalancer) {
                  const cbStats = typeof clusterBalancer.getHealthStats === "function" ? clusterBalancer.getHealthStats() : {};
                  peerLoads[snapshotStore.nodeId] = cbStats.selfLoadScore || 0;
                  const selfApiUrl = resolveSelfPublicApiUrl(req);
                  if (selfApiUrl) peerLoads[selfApiUrl] = cbStats.selfLoadScore || 0;
                  for (const [pUrl, pInfo] of clusterBalancer.peerLoadCache?.entries?.() || []) {
                    if (pInfo?.loadScore !== undefined) {
                      const cleanUrl = String(pUrl || "").replace(/\/+$/, "");
                      if (cleanUrl) peerLoads[cleanUrl] = pInfo.loadScore;
                      if (pInfo.nodeId) peerLoads[String(pInfo.nodeId)] = pInfo.loadScore;
                    }
                  }
                }
                const route = await snapshotStore.resolveStickyRoute({
                  accountId: loginAccId,
                  serverId: Number(queryDict?.serverId || 1) || 1,
                  peerLoads,
                });
                if (route?.routed) {
                  data.Result = {
                    ...(data.Result || {}),
                    DirectApiUrl: route.apiUrl,
                    SharedHubUrl: route.sharedHubUrl || "",
                    AssignedNodeId: route.nodeId,
                    LeaseUntil: route.leaseUntil || 0,
                  };
                }
              }
            } catch { /* non-fatal sticky route attachment */ }
          }
          if (action === "exists") {
            reqDb.flushWritesAsync();
          } else {
            await reqDb.flushWritesFast(2000);
          }
          try {
            if (action !== "exists") {
              let sdkAccId = String(data?.Result?.AccountId || data?.Result?.AccountID || "").trim();
              if (!sdkAccId && accCand) { try { sdkAccId = String(findAccountByIdentifier(reqDb.conn, accCand)?.account_id || ""); } catch {} }
              accessLog.recordAccess({ kind: "sdk_" + String(action || "").toLowerCase().slice(0, 30), accountId: sdkAccId, ip: getTrustedClientIp(req), device: getRequestDeviceId(req, null), ua: String(req.headers["user-agent"] || ""), ok: Number(data?.State) === 1, detail: { tai_khoan: accCand || undefined, ket_qua: data?.State, thong_bao: String(data?.Message || data?.Msg || "").slice(0, 120) || undefined } });
            }
          } catch {}
          return sendJson(res, data, statusCode);
        } finally {
          reqDb.cleanup();
        }
      };

      const handleServerlistHttpRoute = async (queryDict, bodyStr) => {
        const origin = resolveRequestOrigin(req, fallbackOrigin);
        let result;
        if (turso && !tursoHydrated) {
          if (tursoReadsBlocked) {
            return sendJson(res, { Status: -1, Code: 503, Message: "Cơ sở dữ liệu đang bảo trì, vui lòng thử lại sau!" }, 503);
          }
          result = await handleServerlistTursoRequest(turso, bodyStr, origin, queryDict);
        } else {
          result = handleServerlistRequest(db, bodyStr, origin, queryDict);
        }
        const { statusCode, data } = result;
        if (req.method === "GET" && statusCode === 200) {
          const etag = `W/"sl-${crypto.createHash("sha1").update(JSON.stringify(data)).digest("hex").slice(0, 16)}"`;
          if (String(req.headers["if-none-match"] || "").trim() === etag) {
            res.writeHead(304, {
              ...corsHeaders(),
              ETag: etag,
              "Cache-Control": "no-cache",
            });
            res.end();
            return;
          }
          return sendJson(res, data, statusCode, { ETag: etag, "Cache-Control": "no-cache" });
        }
        return sendJson(res, data, statusCode);
      };

      const authLimited = () => {
        const ip = getTrustedClientIp(req);
        return overLimit("auth:" + ip, 45, 15000) || (sendsOtp(pathLower) && overLimit("otp:" + ip, 20, 600000));
      };

      if (req.method === "POST") {
        const reqClientIp = getTrustedClientIp(req);
        if (
          pathLower.startsWith("/api/sdk/") ||
          pathLower.startsWith("/sdk/") ||
          pathLower.startsWith("/api/portal/") ||
          pathLower === "/api/pay/login"
        ) {
          if (authLimited()) {
            const msg = "Quá nhiều yêu cầu, vui lòng thử lại sau giây lát!";
            return sendJson(res, { ok: false, State: -1110014, Status: -1, Message: msg, error: msg }, 429);
          }
        }
        const bodyStr = await readBody(req);
        const isJsonScalar = (value) => value === null || typeof value !== "object";
        const scalarText = (value) => isJsonScalar(value) ? String(value || "") : "";
        const matchesPeerSignature = (sig, query) => {
          if (!/^[0-9a-f]{24}$/.test(sig)) return false;
          return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(signPeerAccountQuery(query), "hex"));
        };

        if (
          pathLower === "/api/rpc" ||
          pathLower === "/client.aspx" ||
          pathLower.endsWith("/client.aspx")
        ) {
          if (turso && !tursoHydrated) {
            return sendJson(
              res,
              { Status: -1, Code: 503, Message: "Máy chủ đang đồng bộ dữ liệu, vui lòng thử lại sau vài giây!" },
              503
            );
          }
          let isLoginRpc = false;
          let peekPlayerId = "";
          let peekRpcKey = "";
          let prePeekArgs = [];
          let prePeekSession = "";
          let rpcInput = bodyStr;
          if (bodyStr) {
            try {
              const peek = JSON.parse(bodyStr);
              if (![peek?.ModuleName, peek?.MethodName, peek?.Session, peek?.PlayerId, peek?.ServerId, peek?.ServerID].every(isJsonScalar)) {
                const message = "Tham số không hợp lệ";
                return sendJson(res, { Status: -1, Msg: message, Message: message }, 200);
              }
              const rpcKey = `${peek?.ModuleName || ""}.${peek?.MethodName || ""}`.toLowerCase();
              peekRpcKey = rpcKey;
              prePeekArgs = Array.isArray(peek?.Data) ? peek.Data : [];
              prePeekSession = scalarText(peek?.Session).trim();
              isLoginRpc = ["player.login", "player.login_fortest", "player.login_for_test"].includes(rpcKey);
              if (peek?.PlayerId && (isLoginRpc || (!prePeekSession && ["notice.getnoticelist", "player.getrandnamelist"].includes(rpcKey)))) {
                delete peek.PlayerId;
                rpcInput = peek;
              }
              if (isLoginRpc) {
                if (turso && tursoHydrated) {
                  const { cands } = extractPlayerLoginCandidates(peek?.Data);
                  if (cands.length > 0) {
                    await hydrateAccountFromTursoIfMissing(cands);
                  }
                  // B.1 Lazy-Load: ensure player snapshot for this account+server is loaded into local RAM SQLite
                  if (snapshotStore && snapshotStore.isEnabled()) {
                    const srvId = Number(peek?.ServerId || 1) || 1;
                    if (cands.length > 0) {
                      const accConn = db.getConnection();
                      let resolvedAccId = "";
                      const accIds = new Set();
                      try {
                        for (const cand of cands) {
                          const sso = verifyClusterSsoToken(cand);
                          const lookupVals = [cand];
                          if (sso) {
                            if (sso.handoffToken) lookupVals.push(sso.handoffToken);
                            if (sso.accountId) lookupVals.push(sso.accountId);
                            if (sso.accountKey) lookupVals.push(sso.accountKey);
                            if (sso.accountId) accIds.add(String(sso.accountId));
                          }
                          for (const val of lookupVals) {
                            if (!val) continue;
                            const acc = accConn.execute(
                              "SELECT account_id FROM accounts WHERE handoff_token = ? OR account_id = ? OR LOWER(account_key) = LOWER(?) LIMIT 1",
                              [val, val, val]
                            ).fetchone();
                            if (acc?.account_id) {
                              const foundAccId = String(acc.account_id);
                              accIds.add(foundAccId);
                              if (!resolvedAccId) {
                                resolvedAccId = foundAccId;
                              }
                            }
                          }
                        }
                      } finally {
                        accConn.close();
                      }
                      for (const accId of accIds) {
                        await snapshotStore.ensureAccountPlayersLoaded(accId, { serverId: srvId });
                        if (
                          snapshotStore._lastAccountHydrationError &&
                          snapshotStore._lastAccountHydrationError.accountId === accId &&
                          Date.now() - snapshotStore._lastAccountHydrationError.at < 10_000
                        ) {
                          return sendJson(
                            res,
                            { Status: -1, Code: 503, Message: "Máy chủ đang đồng bộ dữ liệu, vui lòng thử đăng nhập lại sau vài giây!" },
                            503
                          );
                        }
                      }

                      for (const accId of accIds) {
                        const checkConn = db.getConnection();
                        try {
                          const accRow = checkConn.execute(
                            "SELECT account_id FROM accounts WHERE account_id = ? LIMIT 1",
                            [accId]
                          ).fetchone();
                          if (accRow?.account_id) {
                            const pRow = checkConn.execute(
                              "SELECT 1 FROM players WHERE account_id = ? AND server_id = ? LIMIT 1",
                              [accId, srvId]
                            ).fetchone();
                            if (!pRow) {
                              let hasSnapshot = false;
                              try {
                                const [chk] = await turso.executeBatch([{ sql: "SELECT COUNT(*) AS c FROM player_snapshots WHERE account_id = ? AND server_id = ?", params: [accId, srvId] }], { timeoutMs: 8000, retries: 1 });
                                const countVal = Number(chk?.rows?.[0]?.[0] ?? chk?.rows?.[0]?.c ?? 0);
                                if (countVal > 0) {
                                  hasSnapshot = true;
                                }
                              } catch (tursoErr) {
                                console.warn(`[LoginGuard] Turso check failed for acc=${accId} srv=${srvId}:`, tursoErr?.message || tursoErr);
                                return sendJson(
                                  res,
                                  { Status: -1, Code: 503, Message: "Máy chủ đang đồng bộ dữ liệu, vui lòng thử đăng nhập lại sau vài giây!" },
                                  503
                                );
                              }

                              if (hasSnapshot) {
                                await snapshotStore.ensureAccountPlayersLoaded(accId, { serverId: srvId });
                                const retryPRow = checkConn.execute(
                                  "SELECT 1 FROM players WHERE account_id = ? AND server_id = ? LIMIT 1",
                                  [accId, srvId]
                                ).fetchone();
                                if (!retryPRow) {
                                  console.warn(`[LoginGuard] Account ${accId} missing player row on server ${srvId} after snapshot retry.`);
                                  return sendJson(
                                    res,
                                    { Status: -1, Code: 503, Message: "Máy chủ đang đồng bộ dữ liệu, vui lòng thử đăng nhập lại sau vài giây!" },
                                    503
                                  );
                                }
                              }
                            }
                          }
                        } finally {
                          checkConn.close();
                        }
                      }
                    }
                  }
                  {
                    let loginPid = "";
                    if (cands.length > 0) {
                      const lConn = db.getConnection();
                      try {
                        for (const cand of cands) {
                          const acc = lConn.execute(
                            "SELECT account_id FROM accounts WHERE handoff_token = ? OR account_id = ? OR LOWER(account_key) = LOWER(?) LIMIT 1",
                            [cand, cand, cand]
                          ).fetchone();
                          if (acc?.account_id) {
                            const srvId = Number(peek?.ServerId || 1) || 1;
                            const pRow = lConn.execute(
                              "SELECT player_id FROM players WHERE account_id = ? AND server_id = ? LIMIT 1",
                              [acc.account_id, srvId]
                            ).fetchone();
                            if (pRow?.player_id) {
                              loginPid = String(pRow.player_id);
                              break;
                            }
                          }
                        }
                      } finally {
                        lConn.close();
                      }
                    }
                    if (loginPid) {
                      peekPlayerId = loginPid;
                      await refreshPlayerFromTursoOnceOnBoot(loginPid);
                    }
                  }
                }
              } else {
                if (turso && tursoHydrated && peek?.Session) {
                  // PK lookup (1 row read on miss, 60s negative cache): prevents mid-game -1101 kicks across Render zero-downtime deploys!
                  await hydrateSessionFromTursoIfMissing(peek.Session);
                }
                if (!peekPlayerId && peek?.Session) {
                  const sessStr = String(peek.Session).trim();
                  if (sessStr.startsWith("inu1.")) {
                    try {
                      const verified = verifyStatelessSession(sessStr);
                      if (verified?.player_id) peekPlayerId = String(verified.player_id).trim();
                    } catch { /* ignore */ }
                  }
                  if (!peekPlayerId) {
                    const lzConn = db.getConnection();
                    try {
                      const sRow = lzConn.execute("SELECT player_id FROM sessions WHERE session_id = ? LIMIT 1", [sessStr]).fetchone();
                      if (sRow?.player_id) peekPlayerId = String(sRow.player_id);
                    } finally {
                      lzConn.close();
                    }
                  }
                }
                if (peekPlayerId && snapshotStore && snapshotStore.isEnabled()) {
                  await snapshotStore.ensurePlayerLoaded(peekPlayerId);
                }
                // Xem hồ sơ người khác: nạp dữ liệu người đó trước khi đọc.
                if (/^profile$/i.test(String(peek?.ModuleName || "")) && /^getplayer$/i.test(String(peek?.MethodName || "")) && snapshotStore && snapshotStore.isEnabled()) {
                  const viewPid = String((Array.isArray(peek?.Data) ? peek.Data[0] : "") || "").trim();
                  if (/^\d{6,20}$/.test(viewPid)) await snapshotStore.ensurePlayerLoaded(viewPid);
                }
                // Nhập mã mời: nạp người mời trước khi kiểm mã.
                if (/^invite$/i.test(String(peek?.ModuleName || "")) && /^bind$/i.test(String(peek?.MethodName || ""))) {
                  const host = invite.parseCode(Array.isArray(peek?.Data) ? peek.Data[0] : "");
                  if (host && snapshotStore && snapshotStore.isEnabled()) {
                    await snapshotStore.ensurePlayerLoaded(host.playerId).catch(() => null);
                  }
                  setTimeout(runInviteTick, 1500).unref?.();
                }
                if (peekPlayerId && turso && tursoHydrated) {
                  await refreshPlayerFromTursoOnceOnBoot(peekPlayerId);
                }
              }
            } catch {
              // ignore non-JSON body here; handleRpcRequest reports cleanly
            }
          }
          if (peekPlayerId && CROSS_CLUSTER_PVP_RPCS.has(peekRpcKey)) {
            try {
              await prepareCrossClusterPvpBeforeRpc(db, req, peekRpcKey, prePeekArgs, peekPlayerId, prePeekSession);
            } catch (pvpPeerErr) {
              console.warn("[CrossClusterPvP] Pre-sync warning:", pvpPeerErr?.message || pvpPeerErr);
            }
          }
          let wasRecalledHome = false;
          if (clusterBalancer && clusterBalancer.loanedOutGuests.size > 0) {
            if (!peekPlayerId && isLoginRpc && bodyStr) {
              try {
                const peekLogin = JSON.parse(bodyStr);
                const { cands } = extractPlayerLoginCandidates(peekLogin?.Data);
                if (cands.length > 0) {
                  const rcConn = db.getConnection();
                  try {
                    const srvId = Number(peekLogin?.ServerId || 1) || 1;
                    for (const cand of cands) {
                      const acc = rcConn
                        .execute(
                          "SELECT account_id FROM accounts WHERE handoff_token = ? OR account_id = ? OR LOWER(account_key) = LOWER(?) LIMIT 1",
                          [cand, cand, cand]
                        )
                        .fetchone();
                      if (acc?.account_id) {
                        const pRow = rcConn
                          .execute(
                            "SELECT player_id FROM players WHERE account_id = ? AND server_id = ? LIMIT 1",
                            [acc.account_id, srvId]
                          )
                          .fetchone();
                        if (pRow?.player_id) {
                          peekPlayerId = String(pRow.player_id).trim();
                          break;
                        }
                      }
                    }
                  } finally {
                    rcConn.close();
                  }
                }
              } catch { /* ignore */ }
            }
          }
          if (clusterBalancer && peekPlayerId && clusterBalancer.isLoanedOut(peekPlayerId)) {
            try {
              const rRes = await clusterBalancer.recallLoanedPlayer(peekPlayerId);
              if (rRes?.recalled !== true) {
                return sendJson(res, { success: false, retryable: true, message: "Player handoff in progress" }, 503);
              }
              wasRecalledHome = true;
            } catch (recallErr) {
              console.warn("[ClusterBalancer] Pre-RPC recall warning:", recallErr?.message || recallErr);
              return sendJson(res, { success: false, retryable: true, message: "Player handoff in progress" }, 503);
            }
          }
          const rpcIdemHdr = String(req.headers["x-idempotency-key"] || "").trim().slice(0, 120);
          const rpcIdemKey = rpcIdemHdr && peekPlayerId && prePeekSession && !isLoginRpc && peekRpcKey !== "player.newplayer"
            ? JSON.stringify(["rpc", peekPlayerId, crypto.createHash("sha256").update(prePeekSession).digest("hex"), peekRpcKey, rpcIdemHdr])
            : "";
          if (rpcIdemKey) {
            const existing = rpcIdempotencyCache.get(rpcIdemKey);
            if (existing) {
              if (existing.promise) {
                try {
                  const coalesced = await existing.promise;
                  if (coalesced) return sendJson(res, coalesced.data, coalesced.statusCode);
                } catch { /* fall through to fresh execution on upstream error */ }
              } else if (existing.response && existing.expires > Date.now()) {
                return sendJson(res, existing.response.data, existing.response.statusCode);
              } else {
                rpcIdempotencyCache.delete(rpcIdemKey);
              }
            }
          }
          let resolveRpcIdem = null;
          let rejectRpcIdem = null;
          let rpcIdemEntry = null;
          if (rpcIdemKey) {
            const p = new Promise((resolve, reject) => {
              resolveRpcIdem = resolve;
              rejectRpcIdem = reject;
            });
            // Prevent unhandledRejection if no duplicate request awaits this promise
            p.catch(() => {});
            rpcIdemEntry = { promise: p, response: null, expires: Date.now() + RPC_IDEM_TTL_MS };
            rpcIdempotencyCache.set(rpcIdemKey, rpcIdemEntry);
          }
          if (peekPlayerId) {
            if (peekRpcKey === "battle.fight") {
              const jConn = db.getConnection();
              try {
                ensureStoryJudgeForClaim(jConn, peekPlayerId, prePeekArgs);
              } catch {} finally {
                jConn.close();
              }
            } else if (peekRpcKey === "bddinfo.fight") {
              const jConn = db.getConnection();
              try {
                ensureBddJudgeForClaim(jConn, peekPlayerId, prePeekArgs, { HERO_MODELS });
              } catch {} finally {
                jConn.close();
              }
            } else if (peekRpcKey === "elitebattle.fight") {
              const jConn = db.getConnection();
              try {
                ensureEliteJudgeForClaim(jConn, peekPlayerId, prePeekArgs, { HERO_MODELS });
              } catch {} finally {
                jConn.close();
              }
            }
            await pvpJudge.beforeRpc(peekRpcKey, peekPlayerId, prePeekArgs);
          }
          const baseConn = db.getConnection();
          const reqDb = makeRequestDb(baseConn);
          try {
            if (typeof baseConn.begin === "function") baseConn.begin();
            const { statusCode, data, errorStack } = handleRpcRequest(reqDb.conn, rpcInput);
            if (statusCode >= 500) {
              if (typeof baseConn.rollback === "function") baseConn.rollback();
              if (rpcIdemKey) {
                rpcIdempotencyCache.delete(rpcIdemKey);
                if (resolveRpcIdem) resolveRpcIdem(null);
              }
              record500(peekRpcKey || pathLower, data?.Msg || data?.Message || "RPC 500", errorStack || "", peekPlayerId || "");
              return sendJson(res, data, statusCode);
            }
            if (typeof baseConn.commit === "function") baseConn.commit();
            const rpcSucceeded = statusCode < 400 && Number(data?.Status ?? 0) === 0;
            const activePid = isLoginRpc
              ? (rpcSucceeded ? String(data?.Value?.PlayerInfo?.PlayerId || data?.Value?.PlayerId || "").trim() : "")
              : (Number(data?.Status) === -1101 ? "" : peekPlayerId);
            if (activePid) {
              mutatedPlayersSinceBoot.add(activePid);
              if (rpcSucceeded) markPlayerActivity(activePid);
            }
            try {
              if (isTrackedPlayer(activePid)) {
                let idRow = null;
                if (isLoginRpc && rpcSucceeded) { try { idRow = reqDb.conn.execute("SELECT account_id, server_id FROM players WHERE player_id = ?", [activePid]).fetchone(); } catch {} }
                accessLog.touchPlayer({ playerId: activePid, accountId: String(idRow?.account_id || ""), serverId: Number(idRow?.server_id || 0), ip: reqClientIp, device: getRequestDeviceId(req, rpcInput), ua: String(req.headers["user-agent"] || ""), via: "http", rpc: peekRpcKey, isLogin: isLoginRpc, ok: rpcSucceeded });
              }
            } catch {}
            let peekRpcArgs = [];
            if (bodyStr) {
              try {
                const parsedArgs = JSON.parse(bodyStr);
                peekRpcArgs = Array.isArray(parsedArgs?.Data) ? parsedArgs.Data : [];
              } catch { /* ignore */ }
            }
            if (
              (peekRpcKey === "profile.getplayer" || peekRpcKey === "profile.like") &&
              data &&
              Number(data.Status ?? 0) !== 0
            ) {
              const rpcErrMsg = String(data.Message ?? data.Msg ?? "");
              const targetPid = String(peekRpcArgs?.[0] || "").trim();
              if (peekRpcKey === "profile.getplayer" && rpcErrMsg === playerProfile.REMOTE_GETPLAYER_ERR && targetPid) {
                try {
                  const peerProf = await fetchPeerProfile(reqDb.conn, targetPid);
                  if (peerProf) {
                    peerProf.Liked = activePid ? playerProfile.hasLikedToday(reqDb.conn, activePid, targetPid) : 0;
                    data.Status = 0;
                    if ("Message" in data) data.Message = "";
                    if ("Msg" in data) data.Msg = "";
                    data.Value = peerProf;
                  }
                } catch (pfErr) {
                  console.warn("[Profile] Cross-cluster getplayer warning:", pfErr?.message || pfErr);
                }
              } else if (
                peekRpcKey === "profile.like" &&
                rpcErrMsg === playerProfile.REMOTE_LIKE_ERR &&
                targetPid &&
                activePid &&
                targetPid !== activePid
              ) {
                try {
                  const check = playerProfile.checkCanLike(reqDb.conn, activePid, targetPid);
                  if (!check.ok) {
                    if ("Message" in data) data.Message = check.error;
                    else if ("Msg" in data) data.Msg = check.error;
                    else data.Message = check.error;
                  } else {
                    const peerLike = await fetchPeerProfileLike(reqDb.conn, targetPid, activePid, check.day);
                    if (peerLike) {
                      playerProfile.recordLike(reqDb.conn, activePid, targetPid, check.ownProfile, check.day);
                      data.Status = 0;
                      if ("Message" in data) data.Message = "";
                      if ("Msg" in data) data.Msg = "";
                      data.Value = { PraiseNum: Number(peerLike.PraiseNum), Liked: 1 };
                      if (typeof baseConn.commit === "function") baseConn.commit();
                      await reqDb.flushWritesFast(3000, { playerId: activePid, singlePlayerContext: true });
                    }
                  }
                } catch (plErr) {
                  console.warn("[Profile] Cross-cluster like warning:", plErr?.message || plErr);
                }
              }
            }
            if (
              peekRpcKey === "leaderboard.ranklist" ||
              peekRpcKey === "leaderboard.formation" ||
              peekRpcKey === "pvpinter.getpvpinterinfo" ||
              peekRpcKey === "profile.getinfo" ||
              peekRpcKey === "profile.getplayer" ||
              peekRpcKey === "pvpinter.getpvpintertoprank" ||
              peekRpcKey === "pvpinter.getslotformations" ||
              peekRpcKey === "slot.slotformations"
            ) {
              try {
                await enrichCrossClusterLeaderboardRpc(reqDb.conn, req, peekRpcKey, peekRpcArgs, data, activePid);
              } catch (lbErr) {
                console.warn("[LeaderBoard] Cross-cluster sync warning:", lbErr?.message || lbErr);
              }
            }
            if (peekRpcKey === "playercharge.createvietqrorder" && statusCode === 200 && Number(data?.Status) === 0 && data?.Value?.OrderId) {
              try {
                const enriched = await vietqr.attachPayOSLinkToOrder(reqDb.conn, data.Value.OrderId);
                if (enriched) data.Value = enriched;
              } catch (payosErr) {
                console.warn("[VietQR] PayOS enrich warning:", payosErr?.message || payosErr);
              }
            }
            const isCriticalChargeRpc =
              peekRpcKey === "playercharge.createvietqrorder" ||
              peekRpcKey === "playercharge.generateorderid" ||
              peekRpcKey === "cardinfo.generateorderid" ||
              peekRpcKey === "player.newplayer" ||
              peekRpcKey === "giftcode.usegiftcode";
            const flushCtx = { playerId: activePid, singlePlayerContext: true };
            if (isLoginRpc || isCriticalChargeRpc) {
              await reqDb.flushWritesFast(3000, flushCtx);
            } else {
              reqDb.flushWritesAsync(flushCtx);
            }
            if (clusterBalancer && activePid && clusterBalancer.isHostedGuest(activePid)) {
              clusterBalancer.touchHostedGuestActivity(activePid);
            }
            // 1 tài khoản = 1 thiết bị: đăng nhập mới thành công -> đá kết nối chat/WS của máy cũ (client hiện thông báo & về màn đăng nhập).
            if (isLoginRpc && statusCode === 200 && Number(data?.Status) === 0 && data?.Value?.PlayerId && !mp.isQaPlayerId(String(data.Value.PlayerId))) {
              try {
                const kickPid = String(data.Value.PlayerId);
                for (const [sock, m] of [...chatClients.entries()]) {
                  if (m && String(m.playerId || "") === kickPid) {
                    wsSend(sock, { Code: 1, Message: "LoginOnAnotherDevice", CommandType: 0 });
                    chatClients.delete(sock);
                    try { markPlayerWsDisconnect(kickPid); } catch {}
                    try { sock.end(); } catch {}
                  }
                }
              } catch (kickErr) {
                console.warn("[SingleDevice] kick warning:", kickErr?.message || kickErr);
              }
            }
            // Silent Tier A guest handoff on login ONLY when this server is truly overloaded (loadScore >= 75)
            // and an idle peer exists (loadScore <= 50). 100% invisible to players; client falls back cleanly.
            if (
              isLoginRpc &&
              clusterBalancer &&
              statusCode === 200 &&
              Number(data?.Status) === 0 &&
              data?.Value?.PlayerId &&
              data?.Value?.Session &&
              !clusterBalancer.isHostedGuest(data.Value.PlayerId) &&
              !pendingServerResetGift(baseConn, data.Value.PlayerId) &&
              clusterBalancer.getSelfLoadReport().tier === "tier_a"
            ) {
              try {
                const peers = getBalancerPeers(baseConn, req);
                const selfUrl = resolveSelfPublicApiUrl(req);
                if (peers.length > 0 && selfUrl) {
                  const loginPid = String(data.Value.PlayerId);
                  const pMeta = baseConn.execute("SELECT account_id, server_id FROM players WHERE player_id = ? LIMIT 1", [loginPid]).fetchone();
                  const sMeta = baseConn.execute("SELECT expires_at FROM sessions WHERE session_id = ? LIMIT 1", [String(data.Value.Session)]).fetchone();
                  const handoff = await clusterBalancer.maybeHandoffPlayerOnLogin({
                    conn: baseConn,
                    playerId: loginPid,
                    accountId: pMeta?.account_id || "",
                    serverId: Number(pMeta?.server_id || 1),
                    sessionToken: String(data.Value.Session),
                    sessionExpiresAt: Number(sMeta?.expires_at || Math.floor(Date.now() / 1000) + 86400 * 7),
                    peers,
                    selfApiUrl: selfUrl,
                  });
                  if (handoff && handoff.workerApiUrl) {
                    data.Value._rt = handoff.workerApiUrl;
                  }
                }
              } catch (hoErr) {
                console.warn("[ClusterBalancer] Silent handoff warning:", hoErr?.message || hoErr);
              }
            } else if (wasRecalledHome && data && typeof data === "object") {
              data._rt = "";
            }
            if (rpcIdemKey && rpcIdemEntry) {
              const stNum = Number(data?.Status ?? 0);
              const cacheable = statusCode === 200 && stNum !== -46 && stNum !== -1101;
              if (cacheable) {
                rpcIdemEntry.promise = null;
                rpcIdemEntry.response = { statusCode, data };
                rpcIdemEntry.expires = Date.now() + RPC_IDEM_TTL_MS;
                if (resolveRpcIdem) resolveRpcIdem(rpcIdemEntry.response);
              } else {
                rpcIdempotencyCache.delete(rpcIdemKey);
                if (resolveRpcIdem) resolveRpcIdem(null);
              }
            }
            return sendJson(res, data, statusCode);
          } catch (rpcErr) {
            if (typeof baseConn.rollback === "function") baseConn.rollback();
            if (rpcIdemKey) {
              rpcIdempotencyCache.delete(rpcIdemKey);
              if (rejectRpcIdem) rejectRpcIdem(rpcErr);
            }
            throw rpcErr;
          } finally {
            reqDb.cleanup();
          }
        }

        if (pathLower === "/api/internal/offload/compute") {
          let body = {};
          try { body = bodyStr ? JSON.parse(bodyStr) : {}; } catch { body = {}; }
          const taskName = scalarText(body?.task).trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!taskName || !matchesPeerSignature(sig, `offload:${taskName}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          const out = clusterBalancer
            ? await clusterBalancer.handleIncomingCompute(body)
            : { ok: false, error: "Balancer not ready" };
          return sendJson(res, out, out?.ok ? 200 : 400);
        }

        if (pathLower === "/api/internal/invite-check") {
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!matchesPeerSignature(sig, `invite_check:${crypto.createHash("sha256").update(bodyStr || "").digest("hex")}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if ((turso && !tursoHydrated) || leasePaused) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          const conn = db.getConnection();
          try {
            const code = await invite.checkHere({ turso, getConn: () => db.getConnection() }, conn, JSON.parse(bodyStr), false);
            return sendJson(res, { ok: true, code });
          } catch {
            return sendJson(res, { ok: false }, 503);
          } finally {
            conn.close();
          }
        }

        if (pathLower === "/api/internal/guest-acquire") {
          let body = {};
          try { body = bodyStr ? JSON.parse(bodyStr) : {}; } catch { body = {}; }
          const pid = scalarText(body?.playerId).trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!pid || !matchesPeerSignature(sig, `guest_acquire:${pid}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          const out = clusterBalancer
            ? clusterBalancer.acceptGuestAcquire(body)
            : { ok: false, error: "Balancer not ready" };
          return sendJson(res, out, out?.ok ? 200 : 503);
        }

        if (pathLower === "/api/internal/guest-sync") {
          let body = {};
          try { body = bodyStr ? JSON.parse(bodyStr) : {}; } catch { body = {}; }
          const pid = scalarText(body?.playerId).trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!pid || !matchesPeerSignature(sig, `guest_sync:${pid}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          const out = clusterBalancer
            ? clusterBalancer.acceptGuestSync(body)
            : { ok: false, error: "Balancer not ready" };
          return sendJson(res, out, out?.ok ? 200 : 400);
        }

        if (pathLower === "/api/internal/guest-recall") {
          let body = {};
          try { body = bodyStr ? JSON.parse(bodyStr) : {}; } catch { body = {}; }
          const pid = scalarText(body?.playerId).trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!pid || !matchesPeerSignature(sig, `guest_recall:${pid}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          const out = clusterBalancer
            ? await clusterBalancer.handleGuestRecall(body)
            : { ok: false, error: "Balancer not ready" };
          return sendJson(res, out, out?.ok ? 200 : 400);
        }

        if (pathLower === "/api/internal/peer-verify-login") {
          let body = {};
          try { body = bodyStr ? JSON.parse(bodyStr) : {}; } catch { body = {}; }
          const acc = scalarText(body?.account).replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
          const pwd = scalarText(body?.password).replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!acc || !pwd || !matchesPeerSignature(sig, `peer_login:${acc.toLowerCase()}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && tursoHydrated) {
            await hydrateAccountFromTursoIfMissing([acc]);
          }
          const reqDb = makeRequestDb(db.getConnection());
          try {
            const loginRes = await handleSdkRequest(reqDb.dbManager, "login", { account: acc, pwd }, "");
            const d = loginRes?.data || {};
            if (d?.State !== 1 || !d?.Result?.UserID) {
              return sendJson(res, { ok: false }, 401);
            }
            const aid = String(d.Result.UserID);
            const aRow = reqDb.conn
              .execute("SELECT account_key, phone FROM accounts WHERE account_id = ? LIMIT 1", [aid])
              .fetchone();
            const prof = mp.loadSharedState(reqDb.conn, `acct:${aid}`, "portal_profile", () => ({}));
            const aKey = String(aRow?.account_key || acc).trim().toLowerCase();
            const aPhone = normalizePhoneVN(aRow?.phone || prof?.phone || "");
            const aEmail = isValidEmailAddress(prof?.email)
              ? String(prof.email).trim().toLowerCase()
              : (isValidEmailAddress(aKey) ? aKey : "");
            return sendJson(res, {
              ok: true,
              accountId: aid,
              accountKey: aKey,
              phone: aPhone,
              email: aEmail,
              token: String(d.Result.Token || d.Result.Session || ""),
            }, 200);
          } finally {
            reqDb.cleanup();
          }
        }

        if (pathLower === "/api/pay/sepay-webhook") {
          let payload = {};
          try { payload = bodyStr ? JSON.parse(bodyStr) : {}; } catch { payload = {}; }
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) payload = {};
          const bodyDigest = crypto.createHash("sha256").update(bodyStr || "").digest("hex");
          const isPeerFwd = String(req.headers["x-inu-pay-fwd"] || "") === "1";
          const peerSig = String(req.headers["x-inu-peer-sig"] || "").trim();
          const trustedPeerFwd = isPeerFwd && matchesPeerSignature(peerSig, `sepay-v2:${bodyDigest}`);
          const reqDb = makeRequestDb(db.getConnection());
          try {
            const targetPid = vietqr.peekWebhookPlayerId(reqDb.conn, { provider: "sepay", body: payload });
            if (targetPid && clusterBalancer && clusterBalancer.loanedOutGuests.has(targetPid)) {
              let recallRes = null;
              try {
                recallRes = await clusterBalancer.recallLoanedPlayer(targetPid);
              } catch (recallErr) {
                console.warn("[SePay] Recall loaned player error:", targetPid, recallErr?.message || recallErr);
              }
              if (recallRes?.recalled !== true) {
                return sendJson(res, { success: false, retryable: true, message: "Player handoff in progress" }, 503);
              }
            }
            if (targetPid && snapshotStore) {
              await snapshotStore.ensurePlayerLoaded(targetPid);
            }
            const peers = trustedPeerFwd ? [] : getPeerClusterApiUrls(reqDb.conn);
            const out = vietqr.handleSePayWebhook(reqDb.conn, {
              headers: req.headers,
              body: payload,
              skipAuth: trustedPeerFwd,
              skipOrphanLog: trustedPeerFwd || peers.length > 0,
            });
            if (out.status === 200 && out.data?.matched === false && !trustedPeerFwd && peers.length > 0 && out.data?.payCode) {
              const fwdBody = JSON.stringify(payload);
              const fwdSig = signPeerAccountQuery(`sepay-v2:${crypto.createHash("sha256").update(fwdBody).digest("hex")}`);
              let anyPeerFailed = false;
              for (const peerBase of peers) {
                try {
                  const ctrl = new AbortController();
                  const timer = setTimeout(() => ctrl.abort(), 5000);
                  try {
                    const fwdRes = await fetch(`${peerBase}/api/pay/sepay-webhook`, {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "x-inu-pay-fwd": "1",
                        "x-inu-peer-sig": fwdSig,
                        ...(req.headers.authorization ? { Authorization: String(req.headers.authorization) } : {}),
                      },
                      body: fwdBody,
                      signal: ctrl.signal,
                    });
                    const fwdData = await fwdRes.json().catch(() => null);
                    if (fwdRes.ok && fwdData?.matched) {
                      return sendJson(res, { ...fwdData, forwardedTo: peerBase }, 200);
                    }
                    if (!fwdRes.ok || !fwdData) anyPeerFailed = true;
                  } finally {
                    clearTimeout(timer);
                  }
                } catch (fwdErr) {
                  anyPeerFailed = true;
                  console.warn("[SePay] Forward peer warning:", peerBase, fwdErr?.message || fwdErr);
                }
              }
              if (anyPeerFailed) {
                return sendJson(res, { success: false, retryable: true, message: "Peer cluster temporarily unavailable" }, 503);
              }
              vietqr.logOrphanSePayTransfer(reqDb.conn, { body: payload, payCode: out.data.payCode });
            } else if (out.status === 200 && out.data?.matched === false && !trustedPeerFwd && peers.length > 0 && !out.data?.payCode) {
              vietqr.logOrphanSePayTransfer(reqDb.conn, { body: payload, payCode: "" });
            }
            const flushRes = await reqDb.flushWritesFast(4000);
            if (flushRes && flushRes.ok === false && out.status === 200 && out.data?.matched) {
              return sendJson(res, { success: false, retryable: true, message: "Database flush retry required" }, 503);
            }
            return sendJson(res, out.data, out.status);
          } finally {
            reqDb.cleanup();
          }
        }

        if (pathLower === "/api/pay/payos-webhook") {
          let payload = {};
          try { payload = bodyStr ? JSON.parse(bodyStr) : {}; } catch { payload = {}; }
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) payload = {};
          const bodyDigest = crypto.createHash("sha256").update(bodyStr || "").digest("hex");
          const isPeerFwd = String(req.headers["x-inu-pay-fwd"] || "") === "1";
          const peerSig = String(req.headers["x-inu-peer-sig"] || "").trim();
          const trustedPeerFwd = isPeerFwd && matchesPeerSignature(peerSig, `payos-v2:${bodyDigest}`);
          const reqDb = makeRequestDb(db.getConnection());
          try {
            const targetPid = vietqr.peekWebhookPlayerId(reqDb.conn, { provider: "payos", body: payload });
            if (targetPid && clusterBalancer && clusterBalancer.loanedOutGuests.has(targetPid)) {
              let recallRes = null;
              try {
                recallRes = await clusterBalancer.recallLoanedPlayer(targetPid);
              } catch (recallErr) {
                console.warn("[PayOS] Recall loaned player error:", targetPid, recallErr?.message || recallErr);
              }
              if (recallRes?.recalled !== true) {
                return sendJson(res, { success: false, retryable: true, message: "Player handoff in progress" }, 503);
              }
            }
            if (targetPid && snapshotStore) {
              await snapshotStore.ensurePlayerLoaded(targetPid);
            }
            const peers = trustedPeerFwd ? [] : getPeerClusterApiUrls(reqDb.conn);
            const out = vietqr.handlePayOSWebhook(reqDb.conn, { body: payload, skipAuth: trustedPeerFwd });
            if (out.status === 200 && out.data?.matched === false && !out.data?.verified && !out.data?.ignored && !trustedPeerFwd && peers.length > 0) {
              const fwdBody = JSON.stringify(payload);
              const fwdSig = signPeerAccountQuery(`payos-v2:${crypto.createHash("sha256").update(fwdBody).digest("hex")}`);
              let anyPeerFailed = false;
              for (const peerBase of peers) {
                try {
                  const ctrl = new AbortController();
                  const timer = setTimeout(() => ctrl.abort(), 5000);
                  try {
                    const fwdRes = await fetch(`${peerBase}/api/pay/payos-webhook`, {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "x-inu-pay-fwd": "1",
                        "x-inu-peer-sig": fwdSig,
                      },
                      body: fwdBody,
                      signal: ctrl.signal,
                    });
                    const fwdData = await fwdRes.json().catch(() => null);
                    if (fwdRes.ok && fwdData?.matched) {
                      return sendJson(res, { ...fwdData, forwardedTo: peerBase }, 200);
                    }
                    if (!fwdRes.ok || !fwdData) anyPeerFailed = true;
                  } finally {
                    clearTimeout(timer);
                  }
                } catch (fwdErr) {
                  anyPeerFailed = true;
                  console.warn("[PayOS] Forward peer warning:", peerBase, fwdErr?.message || fwdErr);
                }
              }
              if (anyPeerFailed) {
                return sendJson(res, { success: false, retryable: true, message: "Peer cluster temporarily unavailable" }, 503);
              }
            }
            if (out.status === 200 && out.data?.matched === false && !out.data?.verified && !out.data?.ignored && !trustedPeerFwd) {
              vietqr.recordPayOSOrphanTransfer(reqDb.conn, payload);
            }
            const flushRes = await reqDb.flushWritesFast(4000);
            if (flushRes && flushRes.ok === false && out.status === 200 && (out.data?.matched || out.data?.notFound)) {
              return sendJson(res, { success: false, retryable: true, message: "Database flush retry required" }, 503);
            }
            return sendJson(res, out.data, out.status);
          } finally {
            reqDb.cleanup();
          }
        }

        if (pathLower === "/api/pay/login") {
          let payload = {};
          try { payload = bodyStr ? JSON.parse(bodyStr) : {}; } catch { payload = {}; }
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            return sendJson(res, { ok: false, error: "Payload yêu cầu phải là JSON object!" }, 400);
          }
          const acc = scalarText(payload.account || payload.username).replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
          const pwd = scalarText(payload.password || payload.pwd).replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
          if (!acc || !pwd) {
            return sendJson(res, { ok: false, error: "Vui lòng nhập đầy đủ tài khoản và mật khẩu!" }, 400);
          }
          if (turso && tursoHydrated) {
            await hydrateAccountFromTursoIfMissing([acc]);
          }
          const reqDb = makeRequestDb(db.getConnection());
          try {
            let loginRes = await handleSdkRequest(reqDb.dbManager, "login", { account: acc, pwd }, "");
            let d = loginRes?.data || {};
            let peerSynced = false;
            if (d?.State !== 1 || !d?.Result?.UserID) {
              const synced = await verifyAndSyncViaPeerClusters(reqDb, acc, pwd);
              if (synced?.ok) {
                peerSynced = true;
                loginRes = await handleSdkRequest(reqDb.dbManager, "login", { account: acc, pwd }, "");
                d = loginRes?.data || {};
              }
            }
            if (d?.State !== 1 || !d?.Result?.UserID) {
              return sendJson(res, { ok: false, error: d?.Message || "Sai tài khoản hoặc mật khẩu!" }, 401);
            }
            const accountId = String(d.Result.UserID);
            if (snapshotStore) await snapshotStore.ensureAccountPlayersLoaded(accountId);
            const profile = portalApi.getAccountProfile(reqDb.conn, accountId);
            const resolvedKey = profile.account || acc.toLowerCase();
            const matches = portalApi.resolveAccountMatches(reqDb.conn, { accountId, accountKey: resolvedKey });
            const characterAccountIds = matches.accountIds.length ? matches.accountIds : [accountId];
            if (snapshotStore) {
              for (const linkedId of new Set(characterAccountIds)) {
                if (linkedId !== accountId) await snapshotStore.ensureAccountPlayersLoaded(linkedId);
              }
            }
            const chars = portalApi.listAccountCharacters(
              reqDb.conn,
              characterAccountIds
            );
            const paySv = portalApi.getAccountSessionVersion(reqDb.conn, accountId);
            const payToken = vietqr.signPayToken({ accountId, accountKey: resolvedKey, sv: paySv });
            const payConfig = vietqr.getPublicPaymentConfig(reqDb.conn);
            if (peerSynced) {
              await reqDb.flushWritesFast(3000);
            }
            return sendJson(res, { ok: true, accountId, account: resolvedKey || acc, payToken, characters: chars, config: payConfig }, 200);
          } finally {
            reqDb.cleanup();
          }
        }

        if (pathLower === "/api/pay/create-order") {
          let payload = {};
          try { payload = bodyStr ? JSON.parse(bodyStr) : {}; } catch { payload = {}; }
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            return sendJson(res, { ok: false, error: "Payload yêu cầu phải là JSON object!" }, 400);
          }
          const authHdr = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
          const tokenStr = authHdr || scalarText(payload.payToken).trim();
          const tok = vietqr.verifyPayToken(tokenStr);
          if (!tok || !tok.accountId) {
            return sendJson(res, { ok: false, error: "Phiên đăng nhập nạp tiền đã hết hạn, vui lòng đăng nhập lại!" }, 401);
          }
          const pid = scalarText(payload.playerId).trim();
          if (!pid) return sendJson(res, { ok: false, error: "Vui lòng chọn nhân vật cần nạp!" }, 400);
          const reqDb = makeRequestDb(db.getConnection());
          try {
            if (!portalApi.isPayTokenSessionValid(reqDb.conn, tok)) {
              return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại!" }, 401);
            }
            if (snapshotStore) {
              await snapshotStore.ensurePlayerLoaded(pid);
              if (!portalApi.isPayTokenSessionValid(reqDb.conn, tok)) {
                return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại!" }, 401);
              }
            }
            const ownerRow = reqDb.conn
              .execute("SELECT player_id, account_id FROM players WHERE player_id = ? LIMIT 1", [pid])
              .fetchone();
            const payMatches = portalApi.resolveAccountMatches(reqDb.conn, { accountId: tok.accountId, accountKey: tok.accountKey });
            const allowedPayIds = new Set(payMatches.accountIds);
            if (tok.accountId) allowedPayIds.add(String(tok.accountId));
            if (!ownerRow || !allowedPayIds.has(String(ownerRow.account_id))) {
              return sendJson(res, { ok: false, error: "Nhân vật không thuộc tài khoản đang đăng nhập!" }, 403);
            }
            const order = await vietqr.createVietQROrder(reqDb.conn, {
              playerId: pid,
              productId: String(payload.productId || ""),
              cardId: Number(payload.cardId || 0),
              source: "web_nap",
            });
            await reqDb.flushWritesFast(4000);
            return sendJson(res, { ok: true, order }, 200);
          } catch (e) {
            return sendJson(res, { ok: false, error: String(e?.message || e) }, 400);
          } finally {
            reqDb.cleanup();
          }
        }

        // Lỗi từ máy người chơi gửi về (công khai, giới hạn tốc độ theo IP).
        if (pathLower === "/api/client-error") {
          if (req.method !== "POST" || !bodyStr || bodyStr.length > 16384) return sendJson(res, { ok: false }, 400);
          let ce;
          try { ce = JSON.parse(bodyStr); } catch { return sendJson(res, { ok: false }, 400); }
          const ceNow = Date.now();
          if (clientErrorHits.size > 5000) clientErrorHits.clear();
          let ceHit = clientErrorHits.get(reqClientIp);
          if (!ceHit || ceNow - ceHit.at > 60000) {
            ceHit = { at: ceNow, n: 0 };
            clientErrorHits.set(reqClientIp, ceHit);
          }
          ceHit.n += 1;
          if (ceHit.n > 20) return sendJson(res, { ok: true, skipped: true }, 200);
          const cePid = String(ce?.playerId || "");
          const errors = (Array.isArray(ce?.errors) ? ce.errors : []).slice(0, 5).map((e) => String(e ?? "").slice(0, 600));
          errorLog.recordClientErrors({
            playerId: /^\d{15}$/.test(cePid) ? cePid : "",
            serverId: 0,
            source: `web ${String(ce?.version || "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 12)}`.trim(),
            errors,
          });
          return sendJson(res, { ok: true }, 200);
        }

        // Trợ lý AI trang Hướng dẫn (công khai, có giới hạn tốc độ riêng; chỉ trả lời từ guide.json).
        if (pathLower === "/api/portal/guide-ask") {
          let gp = {};
          try { gp = bodyStr ? JSON.parse(bodyStr) : {}; } catch { return sendJson(res, { ok: false, error: "Dữ liệu JSON không hợp lệ!" }, 400); }
          if (!gp || typeof gp !== "object" || typeof gp.question !== "string") {
            return sendJson(res, { ok: false, error: "Bạn hãy nhập câu hỏi nhé." }, 400);
          }
          const gHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
          const gProto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
          const gConn = db.getConnection();
          try {
            const out = await answerGuideQuestion(gConn, {
              question: gp.question,
              ip: reqClientIp,
              selfOrigin: gHost ? `${gProto}://${gHost}` : "",
              statsOpts: {
                // Bỏ máy chủ chính mình theo số S (INU_NODE_ID=vps-sN): tránh S1 tự hỏi lại S1 qua URL khác rồi đếm 2 lần.
                peers: getPeerClusterServers(gConn, req).filter((pv) => {
                  const m = /s(\d+)$/i.exec(String(process.env.INU_NODE_ID || ""));
                  return !(m && Number(m[1]) === Number(pv.serverId));
                }),
                adminKey: String(process.env.ADMIN_SECRET || process.env.ADMIN_KEY || "").trim(),
              },
            });
            return sendJson(res, out.data, out.status);
          } catch (gErr) {
            console.warn("[GuideAI] error:", gErr?.message || gErr);
            return sendJson(res, { ok: false, error: "Trợ lý AI đang tạm gián đoạn. Bạn thử lại sau ít phút nhé." }, 502);
          } finally {
            gConn.close();
          }
        }

        if (
          pathLower === "/api/portal/register/send-otp" ||
          pathLower === "/api/portal/register" ||
          pathLower === "/api/portal/login" ||
          pathLower === "/api/portal/forgot-password/request" ||
          pathLower === "/api/portal/forgot-password/confirm" ||
          pathLower === "/api/portal/change-password" ||
          pathLower === "/api/portal/change-email/send-otp" ||
          pathLower === "/api/portal/change-email/confirm" ||
          pathLower === "/api/portal/delete-account/send-otp" ||
          pathLower === "/api/portal/delete-account/confirm" ||
          pathLower === "/api/portal/profile" ||
          pathLower === "/api/portal/redeem-giftcode"
        ) {
          let payload = {};
          if (bodyStr) {
            try {
              payload = JSON.parse(bodyStr);
            } catch {
              return sendJson(res, { ok: false, error: "Dữ liệu JSON không hợp lệ!" }, 400);
            }
          }
          if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
            return sendJson(res, { ok: false, error: "Payload yêu cầu phải là JSON object!" }, 400);
          }
          const scalarFields = ["account", "username", "email", "phone", "password", "pwd", "payToken", "newEmail", "playerId", "code"];
          if (pathLower === "/api/portal/change-email/confirm") {
            scalarFields.push("otp", "oldOtp", "emailChangeProof");
          } else if (pathLower === "/api/portal/delete-account/confirm") {
            scalarFields.push("otp", "confirmText", "deleteProof");
          }
          if (scalarFields.some((key) => !isJsonScalar(payload[key]))) {
            return sendJson(res, { ok: false, error: "Tham số không hợp lệ!" }, 400);
          }
          const authHdr = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
          const tokenStr = authHdr || String(payload.payToken || "").trim();

          if (
            pathLower === "/api/portal/login" ||
            pathLower === "/api/portal/register/send-otp" ||
            pathLower === "/api/portal/register" ||
            pathLower === "/api/portal/forgot-password/request" ||
            pathLower === "/api/portal/forgot-password/confirm"
          ) {
            const cands = [payload.account, payload.username, payload.email, payload.phone]
              .map((v) => String(v || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim())
              .filter(Boolean);
            if (cands.length > 0 && turso && tursoHydrated) {
              await hydrateAccountFromTursoIfMissing([...new Set(cands)]);
            }
          }

          const reqDb = makeRequestDb(db.getConnection());
          try {
            let out;
            if (pathLower === "/api/portal/register/send-otp" || pathLower === "/api/portal/register") {
              const candidates = [payload.account, payload.username, payload.email].map((value) =>
                String(value ?? "").replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "").trim().slice(0, 120)
              );
              candidates.push(payload.phone);
              if (await existsOnPeerClusters(reqDb.conn, candidates, req.headers["x-inu-peer-sig"])) {
                return sendJson(res, { ok: false, error: "Tài khoản đã tồn tại!" }, 400);
              }
            }
            if (pathLower === "/api/portal/register/send-otp") {
              out = await portalApi.portalRegisterSendOtp(reqDb.conn, payload);
            } else if (pathLower === "/api/portal/register") {
              out = await portalApi.portalRegister(reqDb, payload);
            } else if (pathLower === "/api/portal/login") {
              out = await portalApi.portalLogin(reqDb, payload);
              if (out?.status === 401) {
                const pAcc = String(payload.account || payload.username || payload.email || payload.phone || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
                const pPwd = String(payload.password || payload.pwd || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
                const synced = await verifyAndSyncViaPeerClusters(reqDb, pAcc, pPwd);
                if (synced?.ok) {
                  out = await portalApi.portalLogin(reqDb, payload);
                  if (out) out.mutated = true;
                }
              }
            } else if (pathLower === "/api/portal/forgot-password/request") {
              const clientIp = getTrustedClientIp(req);
              out = await portalApi.portalForgotPasswordRequest(reqDb.conn, payload, { clientIp });
            } else if (pathLower === "/api/portal/forgot-password/confirm") {
              out = await portalApi.portalForgotPasswordConfirm(reqDb.conn, payload);
            } else if (pathLower === "/api/portal/delete-account/confirm") {
              const tok = vietqr.verifyPayToken(tokenStr);
              const proof = vietqr.verifyScopedToken("delete_account_proof", payload.deleteProof);
              const accountKey = proof?.accountKey || tok?.accountKey;
              if (accountKey && turso && tursoHydrated) {
                await hydrateAccountFromTursoIfMissing([accountKey]);
              }
              out = await portalApi.portalDeleteAccountConfirm(reqDb.conn, tok, payload, async (accountIds) => {
                if (turso && !tursoHydrated) return null;
                const players = new Map();
                try {
                  for (const aid of accountIds) {
                    const localRows = reqDb.conn.execute(
                      "SELECT player_id FROM players WHERE account_id = ?", [aid]
                    ).fetchall();
                    for (const row of localRows) players.set(String(row.player_id), aid);

                    if (!turso) continue;
                    const tables = snapshotStore?.isEnabled() ? ["players", "player_snapshots"] : ["players"];
                    for (const table of tables) {
                      let after = "";
                      for (;;) {
                        const [page] = await turso.executeBatch([{
                          sql: `SELECT player_id FROM ${table}
                                WHERE account_id = ? AND player_id > ?
                                ORDER BY player_id LIMIT 100`,
                          params: [aid, after],
                        }], { timeoutMs: 10000, retries: 2 });
                        if (!Array.isArray(page?.rows)) return null;
                        for (const row of page.rows) {
                          const pid = String(row.player_id || "");
                          if (!pid || (players.has(pid) && players.get(pid) !== aid)) return null;
                          players.set(pid, aid);
                        }
                        if (page.rows.length < 100) break;
                        after = String(page.rows[page.rows.length - 1].player_id);
                      }
                    }
                  }

                  for (const [pid, aid] of players) {
                    if (snapshotStore?.isEnabled() && !(await snapshotStore.ensurePlayerLoaded(pid))) return null;
                    const owner = reqDb.conn.execute(
                      "SELECT account_id FROM players WHERE player_id = ? LIMIT 1", [pid]
                    ).fetchone();
                    if (String(owner?.account_id || "") !== aid) return null;
                    if (clusterBalancer?.isLoanedOut(pid)) {
                      const recall = await clusterBalancer.recallLoanedPlayer(pid);
                      if (recall?.recalled !== true) return null;
                      if (snapshotStore?.isEnabled() && !(await snapshotStore.ensurePlayerLoaded(pid))) return null;
                    }
                  }
                  return players;
                } catch (err) {
                  console.warn("[Portal] Delete account player preparation failed:", err?.message || err);
                  return null;
                }
              });
            } else {
              const tok = vietqr.verifyPayToken(tokenStr);
              if (!tok || !tok.accountId) {
                return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại!" }, 401);
              }
              if (turso && tursoHydrated) {
                const tokCands = [tok.accountKey, tok.accountId, payload?.newEmail, payload?.email]
                  .map((v) => String(v || "").trim())
                  .filter(Boolean);
                if (tokCands.length > 0) await hydrateAccountFromTursoIfMissing([...new Set(tokCands)]);
              }
              if (!portalApi.isPayTokenSessionValid(reqDb.conn, tok)) {
                return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hiệu lực do thay đổi bảo mật, vui lòng đăng nhập lại!" }, 401);
              }
              if (pathLower === "/api/portal/change-password") {
                out = await portalApi.portalChangePassword(reqDb.conn, tok, payload);
              } else if (pathLower === "/api/portal/change-email/send-otp") {
                out = await portalApi.portalChangeEmailSendOtp(reqDb.conn, tok, payload);
              } else if (pathLower === "/api/portal/change-email/confirm") {
                out = await portalApi.portalChangeEmailConfirm(reqDb.conn, tok, payload);
              } else if (pathLower === "/api/portal/delete-account/send-otp") {
                out = await portalApi.portalDeleteAccountSendOtp(reqDb.conn, tok);
              } else if (pathLower === "/api/portal/profile") {
                out = portalApi.portalUpdateProfile(reqDb.conn, tok, payload);
              } else {
                const redeemPid = String(payload.playerId ?? "").replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "").trim().slice(0, 64);
                if (redeemPid && snapshotStore) {
                  await snapshotStore.ensurePlayerLoaded(redeemPid);
                }
                if (redeemPid && clusterBalancer?.isLoanedOut(redeemPid)) {
                  const owner = reqDb.conn.execute("SELECT account_id FROM players WHERE player_id = ? LIMIT 1", [redeemPid]).fetchone();
                  const matches = portalApi.resolveAccountMatches(reqDb.conn, { accountId: tok.accountId, accountKey: tok.accountKey });
                  if (!owner || !matches.accountIds.includes(String(owner.account_id))) {
                    return sendJson(res, { ok: false, error: "Nhân vật không thuộc tài khoản đang đăng nhập!" }, 403);
                  }
                  if (!portalApi.isPayTokenSessionValid(reqDb.conn, tok)) {
                    return sendJson(res, { ok: false, error: "Phiên đăng nhập đã bị thu hồi do thay đổi bảo mật, vui lòng đăng nhập lại!" }, 401);
                  }
                  const recall = await clusterBalancer.recallLoanedPlayer(redeemPid).catch((err) => {
                    console.warn("[Portal] Giftcode recall warning:", err?.message || err);
                    return null;
                  });
                  if (recall?.recalled !== true) {
                    return sendJson(res, { ok: false, retryable: true, error: "Player handoff in progress" }, 503);
                  }
                  if (snapshotStore) {
                    await snapshotStore.ensurePlayerLoaded(redeemPid);
                  }
                }
                out = portalApi.portalRedeemGiftcode(reqDb.conn, tok, payload);
              }
            }
            if (out?.deletedPlayerIds) {
              const flushed = await reqDb.flushWrites({ deletedPlayerIds: out.deletedPlayerIds });
              if (!flushed.ok || flushed.remaining) {
                return sendJson(res, {
                  ok: false,
                  error: "Đã xóa tài khoản trên máy chủ nhưng chưa hoàn tất đồng bộ dữ liệu. Vui lòng liên hệ quản trị viên!",
                }, 503);
              }
            } else if (out?.mutated || pathLower === "/api/portal/register" || pathLower === "/api/portal/login") {
              await reqDb.flushWritesFast(4000);
            }
            return sendJson(res, out?.data || { ok: false, error: "Lỗi xử lý yêu cầu!" }, out?.status || 200);
          } catch (e) {
            console.error(`[Portal] ${pathLower} unhandled error:`, e?.stack || e);
            return sendJson(res, { ok: false, error: "Lỗi máy chủ nội bộ, vui lòng thử lại sau!" }, 500);
          } finally {
            reqDb.cleanup();
          }
        }

        if (pathLower.startsWith("/api/sdk/") || pathLower.startsWith("/sdk/")) {
          const parts = pathLower.split("/").filter(Boolean);
          const action = parts[parts.length - 1] || "";
          return await handleSdkHttpRoute(action, queryToDict(parsedUrl.searchParams), bodyStr);
        }

        if (
          pathLower === "/api/serverlist" ||
          pathLower === "/api/serverlist_client.ashx" ||
          pathLower.endsWith("serverlist_client.ashx") ||
          pathLower.startsWith("/quicksdkserverlist")
        ) {
          return await handleServerlistHttpRoute(queryToDict(parsedUrl.searchParams), bodyStr);
        }
      }

      if (req.method === "HEAD" && (pathLower === "/api/health" || pathLower === "/")) {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": "*",
        });
        return res.end();
      }

      if (req.method === "GET") {
        if (pathLower === "/api/health") {
          const uptimeSec = Math.max(1, Math.floor((Date.now() - tursoStats.startedAt) / 1000));
          return sendJson(res, {
            ok: true,
            db: turso ? (tursoHydrated ? "sqlite+turso-sync" : "sqlite-hydrating") : "sqlite",
            tursoHydrated: Boolean(!turso || tursoHydrated),
            ...(tursoLastError ? { tursoError: tursoLastError } : {}),
            version: APP_VERSION,
            // Đang tạm dừng cũng báo standby:true để bộ giám sát (từ khoá "standby":false) biết node này không phục vụ.
            ...(nodeLease ? { lease: { ...nodeLease.snapshot(), standby: leaseStandby || leasePaused, paused: leasePaused } } : {}),
            clientIp: clientIpStats(),
            uptimeSec,
            tursoStats: {
              ...tursoStats,
              queuePending: tursoWriteQueue.length,
              flushDebounceMs: TURSO_FLUSH_DEBOUNCE_MS,
            },
            ...(snapshotStore ? { snapshotStats: snapshotStore.getStats() } : {}),
            ...(deployGate ? { deployGate: deployGate.getStats() } : {}),
            ...(clusterBalancer ? { clusterBalancer: clusterBalancer.getHealthStats() } : {}),
            ...(isOverflowWorkerMode ? { overflowWorkerMode: true } : {}),
            hostSpecs: buildHostSpecsSnapshot(),
            crossClusterPvp: mp.getCrossClusterRosterStats(),
            ...(recent500s.length > 0 ? { recent500s: recent500s.slice(-5) } : {}),
          });
        }

        if (pathLower === "/api/cluster/route") {
          const accountId = String(parsedUrl.searchParams.get("accountId") || parsedUrl.searchParams.get("account_id") || "").trim();
          const playerId = String(parsedUrl.searchParams.get("playerId") || parsedUrl.searchParams.get("player_id") || "").trim();
          const serverId = Math.max(1, Number(parsedUrl.searchParams.get("serverId") || parsedUrl.searchParams.get("server_id") || 1) || 1);
          const peerLoads = {};
          if (clusterBalancer && snapshotStore) {
            const cbStats = typeof clusterBalancer.getHealthStats === "function" ? clusterBalancer.getHealthStats() : {};
            peerLoads[snapshotStore.nodeId] = cbStats.selfLoadScore || 0;
            const selfApiUrl = resolveSelfPublicApiUrl(req);
            if (selfApiUrl) peerLoads[selfApiUrl] = cbStats.selfLoadScore || 0;
            for (const [pUrl, pInfo] of clusterBalancer.peerLoadCache?.entries?.() || []) {
              if (pInfo?.loadScore !== undefined) {
                const cleanUrl = String(pUrl || "").replace(/\/+$/, "");
                if (cleanUrl) peerLoads[cleanUrl] = pInfo.loadScore;
                if (pInfo.nodeId) peerLoads[String(pInfo.nodeId)] = pInfo.loadScore;
              }
            }
          }
          const route = snapshotStore
            ? await snapshotStore.resolveStickyRoute({ accountId, playerId, serverId, peerLoads })
            : { enabled: false, routed: false };
          return sendJson(res, { ok: true, ...route }, 200);
        }

        const hasValidPeerSignature = (sig, query) => {
          if (!/^[0-9a-f]{24}$/.test(sig)) return false;
          return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(signPeerAccountQuery(query), "hex"));
        };

        if (pathLower === "/api/internal/load") {
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, "cluster_load")) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          return sendJson(res, clusterBalancer ? clusterBalancer.getSelfLoadReport() : { ok: false }, 200);
        }

        if (pathLower === "/api/internal/leaderboard") {
          const rankType = Math.max(1, Math.min(10, Number(parsedUrl.searchParams.get("rankType") || 1) || 1));
          const serverId = Math.max(0, Number(parsedUrl.searchParams.get("serverId") || 0) || 0);
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, `lb:${rankType}:${serverId}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          const lbConn = db.getConnection();
          try {
            const lbCtx = { build_slot_info: buildSlotInfo, HERO_MODELS, EQUIP_MODELS };
            const resObj = _build_leaderboard_rows(lbConn, "", rankType, lbCtx, {
              crossServer: serverId <= 0,
              targetServerId: serverId,
              withMeta: true,
              noFallbackBots: true,
              localOnly: true,
            });
            return sendJson(res, {
              ok: true,
              rankType,
              serverId,
              rows: resObj?.rows || [],
              totalCount: Number(resObj?.totalCount || 0),
            });
          } finally {
            lbConn.close();
          }
        }

        if (pathLower === "/api/internal/formation") {
          const targetPid = String(parsedUrl.searchParams.get("playerId") || "").trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!targetPid || !hasValidPeerSignature(sig, `fm:${targetPid}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          const fmConn = db.getConnection();
          try {
            if (clusterBalancer && clusterBalancer.isHostedGuest(targetPid)) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const exists = fmConn.execute("SELECT 1 FROM players WHERE player_id = ? LIMIT 1", [targetPid]).fetchone();
            if (!exists) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const fmCtx = { build_slot_info: buildSlotInfo, HERO_MODELS, EQUIP_MODELS };
            const formation = _build_remote_formation(fmConn, targetPid, targetPid, fmCtx);
            return sendJson(res, { ok: true, formation });
          } finally {
            fmConn.close();
          }
        }
        if (pathLower === "/api/internal/profile") {
          const targetPid = String(parsedUrl.searchParams.get("playerId") || "").trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!targetPid || !hasValidPeerSignature(sig, `profile:${targetPid}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, error: "Service Unavailable" }, 503);
          }
          const pConn = db.getConnection();
          try {
            if (clusterBalancer && clusterBalancer.isHostedGuest(targetPid)) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const exists = pConn.execute("SELECT 1 FROM players WHERE player_id = ? AND is_new_player = 0 LIMIT 1", [targetPid]).fetchone();
            if (!exists || mp.isQaPlayerId(targetPid)) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const pCtx = { build_slot_info: buildSlotInfo, HERO_MODELS, EQUIP_MODELS };
            const rpcRes = playerProfile.handle_profile_rpc(pConn, "", "profile.getplayer", [targetPid], pCtx);
            const [status, profile] = rpcRes || [];
            if (status !== 0 || !profile) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            return sendJson(res, { ok: true, profile });
          } finally {
            pConn.close();
          }
        }
        if (pathLower === "/api/internal/profile/like") {
          const targetPid = String(parsedUrl.searchParams.get("playerId") || "").trim();
          const fromPid = String(parsedUrl.searchParams.get("from") || "").trim();
          const dayRaw = String(parsedUrl.searchParams.get("day") || "").trim();
          const dayNum = Number(dayRaw);
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (
            !targetPid ||
            !fromPid ||
            !/^\d+$/.test(dayRaw) ||
            !Number.isInteger(dayNum) ||
            dayNum <= 0 ||
            !hasValidPeerSignature(sig, `profile_like:${targetPid}:${fromPid}:${dayRaw}`)
          ) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, error: "Service Unavailable" }, 503);
          }
          let likeReqDb;
          try {
            likeReqDb = makeRequestDb(db.getConnection());
            const likeConn = likeReqDb.conn;
            if (clusterBalancer && clusterBalancer.isHostedGuest(targetPid)) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const exists = likeConn.execute("SELECT 1 FROM players WHERE player_id = ? AND is_new_player = 0 LIMIT 1", [targetPid]).fetchone();
            if (!exists || mp.isQaPlayerId(targetPid)) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const likeRes = playerProfile.applyRemoteLike(likeConn, targetPid, fromPid, dayNum);
            if (!turso || likeReqDb.hasWrites()) {
              await likeReqDb.flushWritesFast();
            }
            return sendJson(res, { ok: true, PraiseNum: likeRes.PraiseNum });
          } finally {
            likeReqDb?.cleanup();
          }
        }

        if (pathLower === "/api/internal/pvp/roster") {
          const limit = Math.max(1, Math.min(300, Number(parsedUrl.searchParams.get("limit") || 50) || 50));
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, `pvp_roster:${limit}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          const pvpConn = db.getConnection();
          try {
            const localPlayers = mp
              .listRealPlayers(pvpConn, { serverId: null, limit, includeRemote: false })
              .filter((p) => p && Number(p.IsBot || 0) !== 1 && !mp.isBotPlayerId(p.PlayerId));
            return sendJson(res, {
              ok: true,
              count: localPlayers.length,
              players: localPlayers,
            });
          } finally {
            pvpConn.close();
          }
        }

        if (pathLower === "/api/internal/pvp/top32") {
          const week = Number(parsedUrl.searchParams.get("week") || 0);
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, `pvp_top32:${week}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          const conn = db.getConnection();
          try {
            const exported = week > 0 ? pvpTop.exportBracket(conn, week) : null;
            return sendJson(res, exported ? { ok: true, ...exported } : { ok: false });
          } finally {
            conn.close();
          }
        }

        if (pathLower === "/api/internal/favorites") {
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, "favorites:counts")) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          const conn = db.getConnection();
          try {
            return sendJson(res, favorites.exportCounts(conn, selfServerId(conn), Number(parsedUrl.searchParams.get("v")) || 0));
          } finally {
            conn.close();
          }
        }
        if (pathLower === "/api/internal/invites") {
          const forServer = Number(parsedUrl.searchParams.get("s")) || 0;
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, `invites:${forServer}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          const conn = db.getConnection();
          try {
            return sendJson(res, invite.exportInvites(conn, Number(selfServerId(conn)), forServer, parsedUrl.searchParams.get("v") || ""));
          } finally {
            conn.close();
          }
        }
        if (pathLower === "/api/internal/worldboss") {
          const sessionId = Number(parsedUrl.searchParams.get("id") || 0);
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, `worldboss:${sessionId}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          const conn = db.getConnection();
          try {
            return sendJson(res, worldBoss.exportSession(conn, sessionId, selfServerId(conn), Math.floor(Date.now() / 1000)));
          } finally {
            conn.close();
          }
        }
        if (pathLower === "/api/internal/pvp/season") {
          const seasonId = Number(parsedUrl.searchParams.get("seasonId") || 0);
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!hasValidPeerSignature(sig, `pvp_season:${seasonId}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          if (!interSeason.hasSeasonEnded(seasonId, Math.floor(Date.now() / 1000))) {
            return sendJson(res, { ok: false, notEnded: true });
          }
          const cachedTop = seasonTopCache.get(seasonId);
          if (cachedTop && Date.now() - cachedTop.at < 600_000) {
            return sendJson(res, { ok: true, seasonId, top: cachedTop.top });
          }
          if (!(await loadAllPlayersStrict())) {
            return sendJson(res, { ok: false, loading: true }, 503);
          }
          const conn = db.getConnection();
          try {
            const top = interSeason.greatPlayers(interSeason.listSeasonPlayers(conn, seasonId));
            if (seasonTopCache.size > 6) {
              const firstKey = seasonTopCache.keys().next().value;
              if (firstKey !== undefined) seasonTopCache.delete(firstKey);
            }
            seasonTopCache.set(seasonId, { at: Date.now(), top });
            return sendJson(res, {
              ok: true,
              seasonId,
              top,
            });
          } finally {
            conn.close();
          }
        }

        if (pathLower === "/api/internal/pvp/fighter") {
          const targetPid = String(parsedUrl.searchParams.get("playerId") || "").trim();
          const sig = String(req.headers["x-inu-peer-sig"] || "").trim();
          if (!targetPid || !hasValidPeerSignature(sig, `pvp_fighter:${targetPid}`)) {
            return sendJson(res, { ok: false, error: "Forbidden" }, 403);
          }
          if (turso && !tursoHydrated) {
            return sendJson(res, { ok: false, hydrating: true }, 503);
          }
          const pvpConn = db.getConnection();
          try {
            if (clusterBalancer && clusterBalancer.isHostedGuest(targetPid)) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const exists = pvpConn.execute("SELECT 1 FROM players WHERE player_id = ? LIMIT 1", [targetPid]).fetchone();
            if (!exists) {
              return sendJson(res, { ok: false, notFound: true }, 200);
            }
            const pvpCtx = { build_slot_info: buildSlotInfo, HERO_MODELS, EQUIP_MODELS };
            const team = buildTeamSideFighters(pvpConn, targetPid, pvpCtx, true);
            const enemyPets6 = team.hasRealTeam
              ? buildEnemySidePetsArray(pvpConn, targetPid, team.slots6)
              : [];
            return sendJson(res, {
              ok: true,
              playerId: targetPid,
              team,
              enemyPets6,
            });
          } finally {
            pvpConn.close();
          }
        }

        if (pathLower === "/api/pay/config") {
          const pConn = db.getConnection();
          try {
            return sendJson(res, { ok: true, config: vietqr.getPublicPaymentConfig(pConn) }, 200);
          } finally {
            pConn.close();
          }
        }

        if (pathLower.startsWith("/api/pay/order/")) {
          let code;
          try {
            code = decodeURIComponent(urlPath.slice("/api/pay/order/".length)).trim();
          } catch {
            return sendJson(res, { ok: false, error: "Mã đơn nạp không hợp lệ!" }, 400);
          }
          const authHdr = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
          const tokStr = authHdr || String(parsedUrl.searchParams.get("payToken") || "").trim();
          const tok = tokStr ? vietqr.verifyPayToken(tokStr) : null;
          const pConn = db.getConnection();
          try {
            // includePrivate only for a valid, non-revoked session whose account OWNS the order's player.
            let includePrivate = false;
            if (tok && tok.accountId && portalApi.isPayTokenSessionValid(pConn, tok)) {
              const rawOrder = vietqr.findOrderByCodeOrId(pConn, { orderId: code, payCode: code.toUpperCase() });
              if (rawOrder && rawOrder.PlayerId) {
                const ownerRow = pConn.execute("SELECT account_id FROM players WHERE player_id = ? LIMIT 1", [rawOrder.PlayerId]).fetchone();
                if (ownerRow) {
                  const matches = portalApi.resolveAccountMatches(pConn, { accountId: tok.accountId, accountKey: tok.accountKey });
                  const allowedIds = new Set(matches.accountIds);
                  allowedIds.add(String(tok.accountId));
                  includePrivate = allowedIds.has(String(ownerRow.account_id));
                }
              }
            }
            const order = vietqr.getPublicOrderStatus(pConn, code, { includePrivate });
            if (!order) return sendJson(res, { ok: false, error: "Không tìm thấy đơn nạp!" }, 404);
            return sendJson(res, { ok: true, order }, 200);
          } finally {
            pConn.close();
          }
        }

        if (pathLower === "/api/pay/history") {
          const authHdr = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
          const tokenStr = authHdr || String(parsedUrl.searchParams.get("payToken") || "").trim();
          const tok = vietqr.verifyPayToken(tokenStr);
          if (!tok || !tok.accountId) {
            return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hạn!" }, 401);
          }
          const pid = String(parsedUrl.searchParams.get("playerId") || "").trim();
          if (pid && snapshotStore) {
            await snapshotStore.ensurePlayerLoaded(pid);
          }
          if (turso && tursoHydrated) {
            const tokCands = [tok.accountKey, tok.accountId].map((v) => String(v || "").trim()).filter(Boolean);
            if (tokCands.length > 0) await hydrateAccountFromTursoIfMissing(tokCands);
          }
          const pConn = db.getConnection();
          try {
            if (!portalApi.isPayTokenSessionValid(pConn, tok)) {
              return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại!" }, 401);
            }
            const ownerRow = pid
              ? pConn.execute("SELECT player_id, account_id, diamond, vip FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone()
              : null;
            const histMatches = portalApi.resolveAccountMatches(pConn, { accountId: tok.accountId, accountKey: tok.accountKey });
            const allowedHistIds = new Set(histMatches.accountIds);
            if (tok.accountId) allowedHistIds.add(String(tok.accountId));
            if (!ownerRow || !allowedHistIds.has(String(ownerRow.account_id))) {
              return sendJson(res, { ok: false, error: "Không hợp lệ!" }, 403);
            }
            const history = vietqr.getPlayerChargeHistory(pConn, pid, 30);
            const cs = mp.loadSharedState(pConn, pid, "player_charge_events", () => ({ FirstUsedProducts: [], VipEXP: 0 }));
            restoreFirstDoubleUsed(cs);
            return sendJson(res, {
              ok: true,
              history,
              character: {
                playerId: pid,
                diamond: Number(ownerRow.diamond || 0),
                vip: Number(ownerRow.vip || 0),
                vipExp: vipProgressVnd(cs, ownerRow.vip),
                firstUsedProducts: [...usedDoubleProducts(cs, doublePhaseStart(pConn))],
              },
            }, 200);
          } finally {
            pConn.close();
          }
        }

        if (pathLower === "/api/portal/overview") {
          const pConn = db.getConnection();
          try {
            const sid = Number(parsedUrl.searchParams.get("serverId") || 0) || 0;
            const limit = Number(parsedUrl.searchParams.get("limit") || 10) || 10;
            const overview = portalApi.getPortalOverview(pConn, {
              version: Date.now() >= Date.UTC(2026, 11, 31, 17, 0, 0) ? `2.0.${Math.max(0, Number(APP_VERSION.replace('r','')) - 900)}` : APP_VERSION,
              serverId: sid,
              limit,
            });
            return sendJson(res, overview, 200);
          } finally {
            pConn.close();
          }
        }

        if (pathLower === "/api/portal/toprank") {
          const authHdr = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
          const tokenStr = authHdr || String(parsedUrl.searchParams.get("payToken") || "").trim();
          const tok = vietqr.verifyPayToken(tokenStr);
          if (tok?.accountId && turso && tursoHydrated) {
            const tokCands = [tok.accountKey, tok.accountId].map((v) => String(v || "").trim()).filter(Boolean);
            if (tokCands.length > 0) await hydrateAccountFromTursoIfMissing(tokCands);
          }

          const pConn = db.getConnection();
          try {
            if (tok?.accountId) {
              const out = portalApi.portalGetMe(pConn, tok);
              const characters = out.data?.characters;
              if (out.status === 200 && Array.isArray(characters) && characters.length) {
                const playerIds = characters.map((c) => ({ playerId: c.playerId, name: c.playerName }));
                return sendJson(res, toprank.getPublicTopRank(pConn, 10, playerIds), 200);
              }
            }
            return sendJson(res, toprank.getPublicTopRank(pConn, 10), 200);
          } finally {
            pConn.close();
          }
        }

        if (pathLower === "/api/portal/progress") {
          const authHdr = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
          const tokenStr = authHdr || String(parsedUrl.searchParams.get("payToken") || "").trim();
          const tok = vietqr.verifyPayToken(tokenStr);
          if (!tok || !tok.accountId) {
            return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hạn!" }, 401);
          }
          if (turso && tursoHydrated) {
            const tokCands = [tok.accountKey, tok.accountId].map((v) => String(v || "").trim()).filter(Boolean);
            if (tokCands.length > 0) await hydrateAccountFromTursoIfMissing(tokCands);
          }
          let out;
          const pConn = db.getConnection();
          try {
            out = portalApi.portalGetMe(pConn, tok);
          } finally {
            pConn.close();
          }
          if (!out || out.status !== 200) {
            return sendJson(res, out?.data || { ok: false, error: "Không tải được dữ liệu!" }, out?.status || 500);
          }
          const characters = Array.isArray(out.data?.characters) ? out.data.characters : [];
          const days = Number(parsedUrl.searchParams.get("days")) || 60;
          const historyMap = await playerProgress.queryProgress({
            turso,
            getConn: () => db.getConnection(),
            playerIds: characters.map((c) => c.playerId),
            days,
          });
          const today = playerProgress.vnDay(Date.now());
          const resultChars = characters.map((c) => {
            const stored = Array.isArray(historyMap[c.playerId]) ? historyMap[c.playerId] : [];
            const series = stored.map((pt) => ({
              day: Number(pt.day) || 0,
              lv: Number(pt.lv) || 0,
              fap: Number(pt.fap) || 0,
              vip: Number(pt.vip) || 0,
            }));
            const liveLv = Number(c.lv) || 0;
            const liveFap = Number(c.fap) || 0;
            const liveVip = Number(c.vip) || 0;
            if (series.length > 0 && series[series.length - 1].day === today) {
              series[series.length - 1] = { day: today, lv: liveLv, fap: liveFap, vip: liveVip };
            } else {
              series.push({ day: today, lv: liveLv, fap: liveFap, vip: liveVip });
            }
            return {
              playerId: c.playerId,
              playerName: c.playerName,
              serverId: c.serverId,
              lv: liveLv,
              fap: liveFap,
              vip: liveVip,
              series,
            };
          });
          return sendJson(res, { ok: true, today, characters: resultChars }, 200);
        }

        if (pathLower === "/api/portal/level-distribution") {
          const pConn = db.getConnection();
          try {
            const sid = Number(parsedUrl.searchParams.get("serverId") || 0) || 0;
            const hidden = (admin_engine.getAdminServers(pConn) || [])
              .filter((s) => s.hidden)
              .map((s) => mp.safeInt(s.id, 0));
            return sendJson(
              res,
              { ok: true, ...playerProgress.levelDistribution(pConn, { serverId: sid, hiddenServerIds: hidden }) },
              200
            );
          } finally {
            pConn.close();
          }
        }

        if (pathLower === "/api/portal/me") {
          const authHdr = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
          const tokenStr = authHdr || String(parsedUrl.searchParams.get("payToken") || "").trim();
          const tok = vietqr.verifyPayToken(tokenStr);
          if (!tok || !tok.accountId) {
            return sendJson(res, { ok: false, error: "Phiên đăng nhập đã hết hạn!" }, 401);
          }
          if (turso && tursoHydrated) {
            const tokCands = [tok.accountKey, tok.accountId].map((v) => String(v || "").trim()).filter(Boolean);
            if (tokCands.length > 0) await hydrateAccountFromTursoIfMissing(tokCands);
          }
          const pConn = db.getConnection();
          try {
            const out = portalApi.portalGetMe(pConn, tok);
            return sendJson(res, out.data, out.status);
          } finally {
            pConn.close();
          }
        }

        if (pathLower === "/api/live-sync") {
          const syncConn = db.getConnection();
          try {
            const pidQ = String(parsedUrl.searchParams.get("pid") || "").trim();
            let sidQ = 0;
            if (pidQ) {
              sidQ = mp.safeInt(mp.getPlayerServerId(syncConn, pidQ), 0);
            }
            const payload = admin_engine.getLiveSyncPayload(syncConn, "poll", sidQ);
            return sendJson(res, { ok: true, ...payload });
          } finally {
            syncConn.close();
          }
        }

        if (
          pathLower === "/api/serverlist" ||
          pathLower === "/api/serverlist_client.ashx" ||
          pathLower.endsWith("serverlist_client.ashx") ||
          pathLower.startsWith("/quicksdkserverlist")
        ) {
          return await handleServerlistHttpRoute(queryToDict(parsedUrl.searchParams), "");
        }

        if (pathLower.startsWith("/api/sdk/") || pathLower.startsWith("/sdk/")) {
          const parts = pathLower.split("/").filter(Boolean);
          const action = parts[parts.length - 1] || "";
          const query = queryToDict(parsedUrl.searchParams);
          const peerSig = typeof req.headers["x-inu-peer-sig"] === "string" ? req.headers["x-inu-peer-sig"] : "";
          const peerAccount = String(query.account || "");
          // Bỏ qua giới hạn cho tra cứu exists có chữ ký hợp lệ từ server cùng cụm.
          const trustedPeerExists =
            action === "exists" &&
            /^[0-9a-f]{24}$/.test(peerSig) &&
            crypto.timingSafeEqual(Buffer.from(peerSig, "hex"), Buffer.from(signPeerAccountQuery(peerAccount), "hex"));
          if (!trustedPeerExists && authLimited()) {
            const msg = "Quá nhiều yêu cầu, vui lòng thử lại sau giây lát!";
            // Client game chỉ đọc Message khi HTTP 200.
            return sendJson(res, { ok: false, State: -1110014, Status: -1, Message: msg, error: msg }, 200);
          }
          return await handleSdkHttpRoute(action, query, "");
        }

        return await handleStatic(req, res, urlPath);
      }

      res.writeHead(404, corsHeaders());
      res.end("Not Found");
    } catch (err) {
      let failPath = "";
      try {
        failPath = new URL(req.url || "/", "http://127.0.0.1").pathname.toLowerCase();
      } catch {
        failPath = String(req.url || "").split("?")[0];
      }

      const clientGone = req.aborted === true || (req.destroyed && !req.complete);
      if (clientGone) {
        try { res.destroy(); } catch {}
      } else {
        let failStatus = 500;
        if (err?.code === "ERR_INVALID_URL") {
          failStatus = 400;
        } else if (Number(err?.status) >= 400 && Number(err?.status) < 500) {
          failStatus = Number(err?.status);
        }

        if (failStatus === 500) {
          console.error("[server.js] Error handling request:", err);
          record500(failPath, err?.message || err, err?.stack || "");
        } else {
          console.warn(`[server.js] Bad request ${failStatus} ${failPath.slice(0, 120)}: ${err?.message || err}`);
        }

        try {
          if (!res.headersSent) {
            sendJson(res, { Status: -1, Msg: String(err?.message || err), Message: String(err?.message || err) }, failStatus);
          } else {
            try { res.end(); } catch {}
          }
        } catch {}
      }
    } finally {
      endInFlightOp();
    }
  });

  // Native WebSocket upgrade handler for /api/chat, /chat, /api/goddomain, /api/socket, /api/ws, /ws
  server.on("upgrade", (req, socket, head) => {
    if (leaseStandby) {
      const wsTarget = process.env.INU_STANDBY_PROXY === "0" ? null : resolveProxyTarget(nodeLease?.snapshot().holder);
      if (wsTarget) proxyUpgrade(req, socket, head, wsTarget);
      else { try { socket.destroy(); } catch {} }
      return;
    }
    if (shuttingDown || leasePaused) {
      socket.destroy();
      return;
    }
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathLower = parsedUrl.pathname.toLowerCase();
    const isWs =
      pathLower === "/api/chat" ||
      pathLower === "/chat" ||
      pathLower === "/api/goddomain" ||
      pathLower === "/api/socket" ||
      pathLower === "/api/ws" ||
      pathLower === "/ws";
    const key = req.headers["sec-websocket-key"];
    if (!isWs || !key) {
      socket.destroy();
      return;
    }
    const accept = crypto
      .createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const nowConnectedSec = Math.floor(Date.now() / 1000);
    if (!godDomainWs) {
      godDomainWs = new GodDomainWsEngine({
        db,
        wsSend,
        canRun: () => !shuttingDown && !leasePaused && !resetting && (!turso || tursoHydrated),
        withDb: (pid, fn) => {
          const baseConn = db.getConnection();
          const reqDb = makeRequestDb(baseConn);
          try {
            if (typeof baseConn.begin === "function") baseConn.begin();
            const out = fn(reqDb.conn);
            if (typeof baseConn.commit === "function") baseConn.commit();
            if (pid) mutatedPlayersSinceBoot.add(pid);
            reqDb.flushWritesAsync();
            return out;
          } catch (e) {
            try { if (typeof baseConn.rollback === "function") baseConn.rollback(); } catch {}
            throw e;
          } finally {
            reqDb.cleanup();
          }
        },
      });
    }
    const isGodDomainPath = pathLower.includes("goddomain") || pathLower.includes("socket") || pathLower.includes("ws");
    const meta = {
      playerId: "",
      sessionId: "",
      name: "Chiến Binh",
      unionId: "",
      serverId: 1,
      lv: 1,
      vip: 0,
      extraMsg: "",
      connectedAt: nowConnectedSec,
      lastRxAt: nowConnectedSec,
      isGodDomain: isGodDomainPath,
      closed: false,
      ip: getTrustedClientIp(req),
      ua: String(req.headers["user-agent"] || "").slice(0, 300),
      device: accessLog.sanitizeDeviceId(parsedUrl.searchParams.get("_dev") || parsedUrl.searchParams.get("dev") || ""),
    };
    if (isGodDomainPath) {
      godDomainWs.registerClient(socket, meta);
    } else {
      chatClients.set(socket, meta);
    }
    let rxBuf = Buffer.alloc(0);

    const MAX_WS_RX_BYTES = 256 * 1024;
    let pendingRxBytes = 0;
    meta._msgQueue = Promise.resolve();
    if (head.length) socket.unshift(head);
    socket.on("data", (chunk) => {
      if (shuttingDown || leasePaused || meta.closed || socket.destroyed) return;
      if (rxBuf.length + pendingRxBytes + chunk.length > MAX_WS_RX_BYTES) {
        socket.destroy();
        return;
      }
      pendingRxBytes += chunk.length;
      meta._msgQueue = meta._msgQueue.then(async () => {
        pendingRxBytes -= chunk.length;
        if (shuttingDown || leasePaused || meta.closed || socket.destroyed) return;
        beginInFlightOp();
        try {
        meta.lastRxAt = Math.floor(Date.now() / 1000);
        rxBuf = Buffer.concat([rxBuf, chunk]);
        const { frames, remaining } = wsDecodeFrames(rxBuf);
        rxBuf = remaining;
        for (const frame of frames) {
          if (frame.opcode === 0x08) {
            chatClients.delete(socket);
            godDomainWs.unregisterClient(socket);
            markPlayerWsDisconnect(meta.playerId);
            try { socket.end(); } catch {}
            return;
          }
          if (frame.opcode === 0x09) {
            if (meta.playerId) markPlayerActivity(meta.playerId, meta.lastRxAt);
            try { socket.write(wsEncodePongFrame(frame.payload)); } catch {}
            continue;
          }
          if (frame.opcode === 0x0A) {
            if (meta.playerId) markPlayerActivity(meta.playerId, meta.lastRxAt);
            continue;
          }
          if (frame.opcode !== 0x01) continue;
          const raw = frame.payload.toString("utf8").trim();
          if (!raw) {
            if (meta.playerId) markPlayerActivity(meta.playerId, meta.lastRxAt);
            try { socket.write(wsEncodePongFrame(Buffer.alloc(0))); } catch {}
            continue;
          }
          let packet;
          try { packet = JSON.parse(raw); } catch { continue; }
          if (!packet || typeof packet !== "object") continue;

          if (packet.ModuleName && packet.MethodName) {
            const modName = String(packet.ModuleName);
            const methName = String(packet.MethodName);
            const modLower = modName.toLowerCase();
            const methLower = methName.toLowerCase();
            const params = Array.isArray(packet.Parameters) ? packet.Parameters : (Array.isArray(packet.Data) ? packet.Data : []);
            const msgId = packet.Id ?? packet.Tag ?? packet.MessageId ?? 0;
            if (modLower === "player" && methLower === "login") {
              meta.isGodDomain = true;
              chatClients.delete(socket);
              godDomainWs.registerClient(socket, meta);
              const loginSess = String(packet.Session || packet.SessionId || params[1] || "").trim();
              const loginPid = String(params[0] || packet.PlayerId || meta.playerId || "").trim();
              let authedPid = "";
              if (loginSess) {
                const sConn = db.getConnection();
                try {
                  if (loginSess.startsWith("inu1.")) {
                    const sv = verifyStatelessSession(loginSess);
                    if (sv && !sv.expired && sv.player_id && (!loginPid || String(sv.player_id) === loginPid) && !isSessionSuperseded(sConn, sv.player_id, sv.expires_at)) {
                      authedPid = String(sv.player_id);
                    }
                  }
                  if (!authedPid) {
                    const sRow = sConn.execute("SELECT player_id FROM sessions WHERE session_id = ? LIMIT 1", [loginSess]).fetchone();
                    if (sRow && sRow.player_id && (!loginPid || String(sRow.player_id) === loginPid)) {
                      authedPid = String(sRow.player_id);
                    }
                  }
                  if (authedPid) {
                    const banMap = admin_engine.getBannedPlayers(sConn);
                    if (banMap && banMap[authedPid]) {
                      authedPid = "";
                    }
                  }
                } finally {
                  sConn.close();
                }
              }
              if (!authedPid) {
                wsSend(socket, { Code: -1, Status: -1, Id: msgId, ModuleName: modName, MethodName: methName, Message: "Unauthorized session" });
                try { socket.end(); } catch {}
                return;
              }
              meta.sessionId = loginSess;
              meta.playerId = authedPid;
              wsSend(socket, { Code: 0, Status: 0, Id: msgId, ModuleName: modName, MethodName: methName, Data: { PlayerId: meta.playerId, TimeTick: Math.floor(Date.now() / 1000) }, Value: { PlayerId: meta.playerId } });
              markPlayerActivity(meta.playerId);
              godDomainWs.onPlayerLogin(socket, meta);
              continue;
            }
            if (modLower === "player" && methLower === "beat") {
              const ts = Math.floor(Date.now() / 1000);
              markPlayerActivity(meta.playerId, ts);
              wsSend(socket, { Code: 0, Status: 0, Id: msgId, ModuleName: modName, MethodName: methName, Data: { TimeTick: ts }, Value: { TimeTick: ts } });
              continue;
            }
            if (shuttingDown || leasePaused) {
              wsSend(socket, { Code: -1, Status: -1, Id: msgId, ModuleName: modName, MethodName: methName, Message: "Server shutting down" });
              continue;
            }
            const wsTargetPid = String(meta.playerId || "").trim();
            if (clusterBalancer && wsTargetPid && clusterBalancer.isLoanedOut(wsTargetPid)) {
              await clusterBalancer.recallLoanedPlayer(wsTargetPid).catch(() => {});
            }
            const wsPeekPid = String(meta.playerId || packet.PlayerId || "");
            if (`${modLower}.${methLower}` === "battle.fight" && wsPeekPid) {
              const jConn = db.getConnection();
              try {
                ensureStoryJudgeForClaim(jConn, wsPeekPid, params);
              } catch {} finally {
                jConn.close();
              }
            } else if (`${modLower}.${methLower}` === "bddinfo.fight" && wsPeekPid) {
              const jConn = db.getConnection();
              try {
                ensureBddJudgeForClaim(jConn, wsPeekPid, params, { HERO_MODELS });
              } catch {} finally {
                jConn.close();
              }
            } else if (`${modLower}.${methLower}` === "elitebattle.fight" && wsPeekPid) {
              const jConn = db.getConnection();
              try {
                ensureEliteJudgeForClaim(jConn, wsPeekPid, params, { HERO_MODELS });
              } catch {} finally {
                jConn.close();
              }
            }
            if (`${modLower}.${methLower}` === "goddomain.fight" && wsPeekPid) {
              // Dựng trận và cho máy chấm chạy trước, rồi lệnh Fight mới lấy kết quả
              const pConn = db.getConnection();
              try {
                handleRpcRequest(pConn, {
                  ModuleName: "GodDomain", MethodName: "PrepareFight", Data: params, PlayerId: wsPeekPid,
                  Session: String(packet.Session || packet.SessionId || meta.sessionId || ""),
                });
              } finally {
                pConn.close();
              }
            }
            await pvpJudge.beforeRpc(
              `${modLower}.${methLower}`,
              wsPeekPid,
              params
            );
            const wsBaseConn = db.getConnection();
            const reqDb = makeRequestDb(wsBaseConn);
            try {
              if (typeof wsBaseConn.begin === "function") wsBaseConn.begin();
              const targetPid = String(meta.playerId || packet.PlayerId || "");
              const rpcOut = handleRpcRequest(reqDb.conn, {
                ModuleName: modName, MethodName: methName, Data: params,
                PlayerId: targetPid,
                Session: String(packet.Session || packet.SessionId || meta.sessionId || ""),
              });
              if ((rpcOut?.statusCode || 200) >= 500) {
                if (typeof wsBaseConn.rollback === "function") wsBaseConn.rollback();
                record500(`${modLower}.${methLower}`, rpcOut?.data?.Msg || rpcOut?.data?.Message || "RPC 500", rpcOut?.errorStack || "", targetPid);
              } else {
                if (typeof wsBaseConn.commit === "function") wsBaseConn.commit();
                if (targetPid) mutatedPlayersSinceBoot.add(targetPid);
                reqDb.flushWritesAsync();
              }
              const rpcData = rpcOut?.data || { Status: 0, Value: {} };
              try { const wsPid = String(meta.playerId || targetPid || "").trim(); if (isTrackedPlayer(wsPid) && Number(rpcData.Status ?? 0) !== -1101 && (rpcOut?.statusCode || 200) < 500) accessLog.touchPlayer({ playerId: wsPid, ip: meta.ip, device: meta.device, ua: meta.ua, via: "ws", rpc: `${modLower}.${methLower}`, isLogin: false, ok: Number(rpcData.Status ?? 0) === 0 }); } catch {}
              wsSend(socket, { ...rpcData, Code: Number(rpcData.Status ?? 0), Data: rpcData.Value ?? {}, Id: msgId, ModuleName: modName, MethodName: methName });
              if (modLower === "goddomain") {
                godDomainWs.onGodDomainRpc(socket, meta, methLower, params, rpcData);
              }
            } catch (e) {
              try { if (typeof wsBaseConn.rollback === "function") wsBaseConn.rollback(); } catch {}
              wsSend(socket, { Code: -1, Status: -1, Msg: String(e?.message || "Socket RPC Error"), Id: msgId, ModuleName: modName, MethodName: methName });
            } finally {
              reqDb.cleanup();
            }
            continue;
          }

          const cmd = mp.safeInt(packet.CommandType ?? packet.cmd, 0);
          const rawCmdPayload = packet.Data ?? packet.data ?? packet.Command ?? packet.command;
          const data = rawCmdPayload && typeof rawCmdPayload === "object" ? rawCmdPayload : {};
          if (cmd === 1) {
            const reqPid = String(data.PlayerId || data.Id || "").trim();
            const reqSess = String(data.Session || packet.Session || "").trim();
            const reqSign = String(data.Sign || "").trim().toLowerCase();
            const reqName = String(data.Name || data.PlayerName || "").trim();
            let authedPid = "";
            let pRow = null;
            let authGuildId = "";
            const authConn = db.getConnection();
            try {
              if (reqSess) {
                if (reqSess.startsWith("inu1.")) {
                  const sv = verifyStatelessSession(reqSess);
                  if (sv && !sv.expired && sv.player_id && (!reqPid || String(sv.player_id) === reqPid) && !isSessionSuperseded(authConn, sv.player_id, sv.expires_at)) {
                    authedPid = String(sv.player_id).trim();
                  }
                }
                if (!authedPid) {
                  const sRow = authConn.execute("SELECT player_id FROM sessions WHERE session_id = ? LIMIT 1", [reqSess]).fetchone();
                  if (sRow && sRow.player_id && (!reqPid || String(sRow.player_id) === reqPid)) {
                    authedPid = String(sRow.player_id).trim();
                  }
                }
              }
              if (!authedPid && !reqSess && reqPid && reqSign) {
                const row = authConn.execute(
                  "SELECT player_id, player_name, lv, vip, server_id FROM players WHERE player_id = ? LIMIT 1",
                  [reqPid]
                ).fetchone();
                if (row) {
                  const expectedSign = crypto
                    .createHash("md5")
                    .update(`${reqPid}-${reqName || row.player_name || ""}-${CHAT_MD5_SECRET}`)
                    .digest("hex");
                  if (reqSign === expectedSign) {
                    authedPid = String(row.player_id).trim();
                    pRow = row;
                  }
                }
              }
              if (authedPid && !pRow) {
                pRow = authConn.execute(
                  "SELECT player_id, player_name, lv, vip, server_id FROM players WHERE player_id = ? LIMIT 1",
                  [authedPid]
                ).fetchone();
              }
              if (authedPid && pRow) {
                const sid = mp.safeInt(pRow.server_id, mp.safeInt(data.ServerId, 1));
                const pg = mp.getPlayerGuild(authConn, authedPid, sid);
                authGuildId = normalizeGuildChannelId(pg?.guild?.Id || pg?.guild?.GuildId || "");
              }
            } finally {
              authConn.close();
            }
            if (!authedPid || !pRow) {
              meta.authenticated = false;
              wsSend(socket, { Code: -1, CommandType: 1, Message: "Xác thực Chat thất bại" });
              continue;
            }
            meta.authenticated = true;
            meta.playerId = authedPid;
            meta.name = String(pRow.player_name || reqName || "Chiến Binh");
            meta.unionId = authGuildId;
            meta.serverId = mp.safeInt(pRow.server_id, mp.safeInt(data.ServerId, 1));
            meta.lv = mp.safeInt(pRow.lv, mp.safeInt(data.Lv, 1));
            meta.vip = mp.safeInt(pRow.vip, mp.safeInt(data.Vip, 0));
            meta.extraMsg = String(data.ExtraMsg || "").slice(0, 2048);
            const histMsgs = [...(chatHistory.world || [])];
            if (meta.unionId && Array.isArray(chatHistory.guild[meta.unionId])) histMsgs.push(...chatHistory.guild[meta.unionId]);
            if (meta.playerId && Array.isArray(chatHistory.private[meta.playerId])) histMsgs.push(...chatHistory.private[meta.playerId]);
            markPlayerActivity(meta.playerId);
            try {
              if (meta.playerId && !mp.isBotPlayerId(meta.playerId) && !mp.isQaPlayerId(meta.playerId)) {
                accessLog.touchPlayer({
                  playerId: meta.playerId,
                  serverId: meta.serverId,
                  ip: meta.ip,
                  device: meta.device,
                  ua: meta.ua,
                  via: "chat",
                });
                accessLog.recordAccess({
                  kind: "chat_connect",
                  playerId: meta.playerId,
                  serverId: meta.serverId,
                  ip: meta.ip,
                  device: meta.device,
                  ua: meta.ua,
                });
              }
            } catch {}
            wsSend(socket, { Code: 0, CommandType: 1, Data: { OnlineCount: realChatClientCount(), History: histMsgs } });
          } else if (cmd === 2) {
            chatClients.delete(socket);
            markPlayerWsDisconnect(meta.playerId);
            try { socket.end(); } catch {}
            return;
          } else if (cmd === 4) {
            if (!meta.authenticated || !meta.playerId) continue;
            const uConn = db.getConnection();
            try {
              const pRow = uConn.execute("SELECT player_name, lv, vip, server_id FROM players WHERE player_id = ? LIMIT 1", [meta.playerId]).fetchone();
              if (pRow) {
                meta.name = String(pRow.player_name || meta.name);
                meta.lv = mp.safeInt(pRow.lv, meta.lv);
                meta.vip = mp.safeInt(pRow.vip, meta.vip);
                meta.serverId = mp.safeInt(pRow.server_id, meta.serverId);
              }
              const pg = mp.getPlayerGuild(uConn, meta.playerId, meta.serverId);
              meta.unionId = normalizeGuildChannelId(pg?.guild?.Id || pg?.guild?.GuildId || "");
            } finally {
              uConn.close();
            }
            if (data.ExtraMsg !== undefined) meta.extraMsg = String(data.ExtraMsg || "").slice(0, 2048);
            markPlayerActivity(meta.playerId);
          } else if (cmd === 3) {
            if (shuttingDown || leasePaused || !meta.authenticated || !meta.playerId) continue;
            const nowMs = Date.now();
            if (nowMs - (meta.lastChatSentAt || 0) < 1200) {
              wsSend(socket, { Code: -1, CommandType: 3, Message: "ChatTooFast" });
              continue;
            }
            meta.lastChatSentAt = nowMs;
            markPlayerActivity(meta.playerId);
            if (mp.isQaPlayerId(meta.playerId)) {
              wsSend(socket, { Code: -1, CommandType: 3, Message: "QA account cannot chat" });
              continue;
            }
            // Strip raw '{' / '}' from plain user chat text to prevent Cocos/PIXI RichText tag injection
            const rawCh = mp.safeInt(data.ChannelType, 1);
            const safeCh = (rawCh === 1 || rawCh === 2 || rawCh === 3) ? rawCh : 1;
            const rawText = String(data.Message ?? "").slice(0, 400);
            const sanitizedText = rawText.replace(/[{}]/g, "");
            if (!sanitizedText.trim()) continue;
            if (safeCh === 2 && !meta.unionId) {
              wsSend(socket, { Code: -1, CommandType: 3, Message: "NotInGuild" });
              continue;
            }
            const msgData = normalizeChatMsgData({
              ...data,
              ChannelType: safeCh,
              Message: sanitizedText,
              FromId: meta.playerId,
              FromName: meta.name,
              UnionId: safeCh === 2 ? meta.unionId : "",
              Lv: meta.lv,
              Vip: meta.vip,
              ExtraMsg: meta.extraMsg,
              From: {
                Id: meta.playerId,
                Name: meta.name,
                Lv: meta.lv,
                Vip: meta.vip,
                ExtraMsg: meta.extraMsg,
              },
            });
            const reqDb = makeRequestDb(db.getConnection());
            try {
              const check = admin_engine.checkChatAllowed(reqDb.conn, meta.playerId, msgData.Message);
              if (!check.allowed) {
                try {
                  playerHistory.recordHistory(meta.playerId, {
                    c: "chat",
                    s: "chat:bi_chan",
                    x: -1,
                    n: {
                      kenh: safeCh === 1 ? "Thế giới" : safeCh === 2 ? "Bang hội" : "Riêng",
                      noi_dung: msgData.Message,
                      ly_do: check.reason || check.code || "",
                    },
                  });
                } catch {}
                wsSend(socket, { Code: -1, CommandType: 3, Message: check.code || "PlayerIsInSilent", Reason: check.reason || "Tin nhắn bị chặn!" });
                continue;
              }
              if (check.filtered) msgData.Message = check.filteredMessage;
              if (safeCh === 1) chatHistory.world.push(msgData);
              else if (safeCh === 2 && meta.unionId) {
                chatHistory.guild[meta.unionId] = chatHistory.guild[meta.unionId] || [];
                chatHistory.guild[meta.unionId].push(msgData);
              } else if (safeCh === 3) {
                for (const pid of [meta.playerId, String(msgData.ToPlayerId || "")].filter(Boolean)) {
                  chatHistory.private[pid] = chatHistory.private[pid] || [];
                  chatHistory.private[pid].push(msgData);
                }
              }
              chatHistory = pruneChatHistory(chatHistory);
              try {
                const kenh = safeCh === 1 ? "Thế giới" : safeCh === 2 ? "Bang hội" : "Riêng";
                const toPid = String(msgData.ToPlayerId || "");
                playerHistory.recordHistory(meta.playerId, {
                  c: "chat",
                  s: safeCh === 3 ? "chat:gui_rieng" : (safeCh === 2 ? "chat:bang_hoi" : "chat:the_gioi"),
                  n: {
                    kenh,
                    noi_dung: msgData.Message,
                    ...(check.filtered ? { goc: sanitizedText } : {}),
                    ...(safeCh === 3 && toPid ? { toi: toPid } : {}),
                    ...(safeCh === 2 ? { bang: meta.unionId } : {}),
                  },
                });
                if (safeCh === 3 && toPid && toPid !== meta.playerId) {
                  playerHistory.recordHistory(toPid, {
                    c: "chat",
                    s: "chat:nhan_rieng",
                    n: {
                      kenh: "Riêng",
                      tu: meta.playerId,
                      ten: meta.name,
                      noi_dung: msgData.Message,
                    },
                  });
                }
              } catch {}
              // Throttle full chat_history DB persistence to at most once every 3s to protect 0.1 vCPU
              if (nowMs - _lastChatHistorySaveAt >= 3000) {
                _lastChatHistorySaveAt = nowMs;
                mp.saveSharedState(reqDb.conn, mp.CHAT_SCOPE, "chat_history", chatHistory);
                reqDb.flushWritesAsync();
              }
            } finally {
              reqDb.cleanup();
            }
            const envelopeBuf = wsEncodeTextFrame(JSON.stringify({ Code: 0, CommandType: 3, Data: msgData }));
            for (const [sock, targetMeta] of chatClients.entries()) {
              if (!targetMeta.authenticated) continue;
              const deliver =
                safeCh === 1 ||
                (safeCh === 2 && targetMeta.unionId && targetMeta.unionId === meta.unionId) ||
                (safeCh === 3 && (targetMeta.playerId === meta.playerId || targetMeta.playerId === msgData.ToPlayerId));
              if (deliver) {
                try { sock.write(envelopeBuf); } catch { chatClients.delete(sock); try { sock.destroy(); } catch {} }
              }
            }
          }
        }
      } catch (wsErr) {
        console.warn("[WS] Unhandled packet error:", wsErr?.message || wsErr);
      } finally {
        endInFlightOp();
      }
      }).catch((qErr) => {
        console.warn("[WS] Message queue error:", qErr?.message || qErr);
      });
    });

    socket.on("close", () => {
      try {
        if (meta.authenticated && meta.playerId && !meta.isGodDomain && !meta.__logClosed) {
          meta.__logClosed = true;
          accessLog.recordAccess({
            kind: "chat_disconnect",
            playerId: meta.playerId,
            serverId: meta.serverId,
            ip: meta.ip,
            device: meta.device,
            ua: meta.ua,
            detail: { ket_noi_phut: Math.round((Math.floor(Date.now() / 1000) - (meta.connectedAt || 0)) / 60) },
          });
        }
      } catch {}
      meta.closed = true;
      chatClients.delete(socket);
      godDomainWs.unregisterClient(socket);
      markPlayerWsDisconnect(meta.playerId);
    });
    socket.on("error", () => {
      try {
        if (meta.authenticated && meta.playerId && !meta.isGodDomain && !meta.__logClosed) {
          meta.__logClosed = true;
          accessLog.recordAccess({
            kind: "chat_disconnect",
            playerId: meta.playerId,
            serverId: meta.serverId,
            ip: meta.ip,
            device: meta.device,
            ua: meta.ua,
            detail: { ket_noi_phut: Math.round((Math.floor(Date.now() / 1000) - (meta.connectedAt || 0)) / 60) },
          });
        }
      } catch {}
      meta.closed = true;
      chatClients.delete(socket);
      godDomainWs.unregisterClient(socket);
      markPlayerWsDisconnect(meta.playerId);
    });
  });

  function runGitCmd(args, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      execFile(
        "git",
        args,
        { cwd: WEB_ROOT, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) reject(new Error(String(stderr || err.message || err).trim()));
          else resolve(String(stdout || "").trim());
        }
      );
    });
  }

  async function getHostUpdateStatus(doFetch = true) {
    const out = {
      gitRepo: false, branch: "main", localCommit: "", remoteCommit: "", behind: 0, dirty: false,
      supervised: /^(1|true|yes|on)$/i.test(String(process.env.INU_SUPERVISED || "")),
      remoteUpdateEnabled: isOverflowWorkerMode || /^(1|true|yes|on)$/i.test(String(process.env.INU_REMOTE_UPDATE || "")),
      version: APP_VERSION, error: "",
    };
    try {
      out.gitRepo = (await runGitCmd(["rev-parse", "--is-inside-work-tree"], 8000)) === "true";
      if (!out.gitRepo) return out;
      out.branch = (await runGitCmd(["rev-parse", "--abbrev-ref", "HEAD"], 8000)) || "main";
      if (doFetch) await runGitCmd(["fetch", "origin", out.branch], 40000);
      out.localCommit = await runGitCmd(["rev-parse", "--short", "HEAD"], 8000);
      out.remoteCommit = await runGitCmd(["rev-parse", "--short", `origin/${out.branch}`], 8000);
      out.behind = Number(await runGitCmd(["rev-list", "--count", `HEAD..origin/${out.branch}`], 8000)) || 0;
      const dirtyRaw = await runGitCmd(["status", "--porcelain", "--untracked-files=no"], 8000);
      out.dirtyFiles = dirtyRaw ? dirtyRaw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
      out.dirty = out.dirtyFiles.length > 0;
      out.autoUpdate = {
        enabled: _autoUpdateState.enabled,
        intervalSec: _autoUpdateState.intervalSec,
        lastCheckAt: _autoUpdateState.lastCheckAt,
        lastUpdatedAt: _autoUpdateState.lastUpdatedAt,
        lastError: _autoUpdateState.lastError,
      };
    } catch (e) {
      out.error = String(e?.message || e).slice(0, 300);
    }
    return out;
  }

  // Automatic background updater for Overflow VPS nodes (default ON, checks origin/main every 90s)
  const _autoUpdateEnabled =
    (isOverflowWorkerMode || /^(1|true|yes|on)$/i.test(String(process.env.INU_REMOTE_UPDATE || ""))) &&
    !/^(0|false|no|off)$/i.test(String(process.env.INU_AUTO_UPDATE ?? "1"));
  const _autoUpdateIntervalSec = Math.max(
    30,
    Math.min(3600, parseInt(process.env.INU_AUTO_UPDATE_SEC, 10) || 90)
  );
  const _autoUpdateState = {
    enabled: _autoUpdateEnabled,
    intervalSec: _autoUpdateIntervalSec,
    inProgress: false,
    lastCheckAt: 0,
    lastUpdatedAt: 0,
    lastError: "",
  };
  let _autoUpdateTimer = null;

  async function runOverflowAutoUpdateCycle() {
    if (!_autoUpdateState.enabled || _autoUpdateState.inProgress || shuttingDown || leasePaused) return;
    _autoUpdateState.inProgress = true;
    try {
      const st = await getHostUpdateStatus(true);
      _autoUpdateState.lastCheckAt = Date.now();
      if (!st.gitRepo || st.error) {
        _autoUpdateState.lastError = st.error || "";
        return;
      }
      if (st.dirty) {
        _autoUpdateState.lastError = `Bỏ qua auto-update do có file sửa cục bộ (${(st.dirtyFiles || []).slice(0, 3).join(", ")})`;
        return;
      }
      _autoUpdateState.lastError = "";
      if (st.behind <= 0) return;

      console.log(`[AutoUpdate] Phát hiện ${st.behind} commit mới (${st.localCommit} -> ${st.remoteCommit}). Đang tự động cập nhật...`);
      await runGitCmd(["merge", "--ff-only", `origin/${st.branch}`], 60000);
      const after = await getHostUpdateStatus(false);
      _autoUpdateState.lastUpdatedAt = Date.now();
      console.log(`[AutoUpdate] Đã cập nhật ${st.localCommit} -> ${after.localCommit}. Đang thu hồi khách và tự khởi động lại...`);
      try {
        const uConn = db.getConnection();
        admin_engine.appendAuditLog(uConn, {
          action: "host.auto_update",
          category: "system",
          summary: `VPS tự động cập nhật code: ${st.localCommit} → ${after.localCommit} (${st.behind} commit)`,
          detail: { from: st.localCommit, to: after.localCommit, behind: st.behind, supervised: st.supervised },
        });
      } catch {}
      setTimeout(() => {
        void gracefulShutdown("AUTO_UPDATE", { respawn: !st.supervised });
      }, 1500);
    } catch (err) {
      _autoUpdateState.lastError = String(err?.message || err).slice(0, 220);
      console.warn("[AutoUpdate] Check/update error:", _autoUpdateState.lastError);
    } finally {
      _autoUpdateState.inProgress = false;
    }
  }

  if (_autoUpdateState.enabled) {
    console.log(`[AutoUpdate] Enabled for VPS node (check every ${_autoUpdateIntervalSec}s)`);
    setTimeout(() => {
      void runOverflowAutoUpdateCycle();
      _autoUpdateTimer = setInterval(() => {
        void runOverflowAutoUpdateCycle();
      }, _autoUpdateIntervalSec * 1000);
      _autoUpdateTimer.unref?.();
    }, 25_000).unref?.();
  }

  async function gracefulShutdown(sig, opts = {}) {
    if (resetting) return;
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    const shutdownStartedMs = Date.now();
    shutdownPromise = (async () => {
      console.log(`[InuYasha Web JS] Received ${sig}, draining active requests and flushing pending Turso writes...`);
      try {
        if (godDomainWs) godDomainWs.shutdown();
        clearInterval(_idemPruneTimer);
        clearInterval(tursoUsageCkptTimer);
        clearInterval(_expiredEventsPruneTimer);
        if (_autoUpdateTimer) {
          clearInterval(_autoUpdateTimer);
          _autoUpdateTimer = null;
        }
        if (tursoRehydrateTimer) {
          clearTimeout(tursoRehydrateTimer);
          tursoRehydrateTimer = null;
        }
        if (tursoFlushTimer) {
          clearTimeout(tursoFlushTimer);
          tursoFlushTimer = null;
        }
        try { server.close(); } catch {}
        try { server.closeIdleConnections?.(); } catch {}
        await waitForInFlightOps(5000);
        for (const [sock] of chatClients.entries()) {
          try { sock.end(); } catch {}
        }
        chatClients.clear();
        // Tắt đúng lúc mất kết nối kho dữ liệu: chờ có lại khoá để lưu. Hết giờ thì thoát mà không ghi gì.
        if (leasePaused) {
          console.error("[NodeLease] Nhận lệnh tắt trong lúc tạm dừng: chờ tối đa khoảng 40 giây để có lại kho dữ liệu và lưu.");
          const leaseDeadline = shutdownStartedMs + 42_000;
          while (leasePaused && Date.now() < leaseDeadline) await new Promise((r) => setTimeout(r, 250));
          if (leasePaused) {
            console.error("[NodeLease] Kho dữ liệu chưa trả lời lại, tắt khi chưa lưu được phần mới nhất.");
            runState.markAbnormalExit("tắt trong lúc mất kết nối kho dữ liệu, chưa lưu được phần mới nhất");
            process.exit(1);
            return;
          }
        }

        if (turso && tursoHydrated) {
          const ckptReqDb = makeRequestDb(db.getConnection());
          try {
            if (syncTursoUsageSnapshot(ckptReqDb.conn, { force: true })) {
              await ckptReqDb.flushWritesFast(3000);
            }
          } catch {} finally {
            ckptReqDb.cleanup();
          }
        }

        if (activeAdminFlushes.size > 0) {
          await Promise.allSettled([...activeAdminFlushes]);
        }

        if (clusterBalancer) {
          try {
            const gShut = await clusterBalancer.flushAllHostedGuestsOnShutdown();
            if (gShut.released > 0) {
              console.log(`[ClusterBalancer] Shutdown released ${gShut.released} hosted guest(s) back to Home Node`);
            }
          } catch (gErr) {
            console.error("[ClusterBalancer] Shutdown guest release error:", gErr?.message || gErr);
          }
        }

        if (snapshotStore && snapshotStore.isEnabled()) {
          try {
            const snapShutdown = await snapshotStore.flushAllOnShutdown();
            console.log(
              `[InuYasha Web JS] Shutdown snapshot flush: flushed=${snapShutdown.flushed}, skipped=${snapShutdown.skipped}, ok=${snapShutdown.ok}`
            );
            if (snapShutdown.ok === false) {
              console.error("[InuYasha Web JS] Shutdown chưa lưu hết hồ sơ người chơi:", snapShutdown.error?.message || snapShutdown.error || "không rõ");
            }
          } catch (snapErr) {
            console.error("[InuYasha Web JS] Shutdown snapshot flush error:", snapErr?.message || snapErr);
          }
          if (deployGate) {
            try {
              await deployGate.markShutdown();
            } catch {}
          }
        }

        // Xả lịch sử nhân vật trước khi drain Turso (tối đa 5s)
        if (!turso || tursoHydrated) {
          try {
            accessLog.endAllSessions("Máy chủ khởi động lại");
          } catch {}
          try {
            let histTimeout = null;
            await Promise.race([
              Promise.all([
                playerHistory.flushHistory({ turso, getConn: () => db.getConnection() }),
                accessLog.flushAccessLog({ turso, getConn: () => db.getConnection() }),
                errorLog.flushErrorLog({ turso, getConn: () => db.getConnection() }),
              ]),
              new Promise((resolve) => {
                histTimeout = setTimeout(resolve, 5_000);
                histTimeout.unref?.();
              }),
            ]).finally(() => {
              if (histTimeout) clearTimeout(histTimeout);
            });
          } catch (histErr) {
            console.error("[InuYasha Web JS] Shutdown playerHistory flush error:", histErr?.message || histErr);
          }
        }

        // Thời hạn tắt thật: Render 30 giây, VPS 60 giây (systemd TimeoutStopSec). Phải xong trước mốc đó.
        const drainDeadline = process.env.RENDER
          ? Math.min(Date.now() + 18_000, shutdownStartedMs + 27_000)
          : shutdownStartedMs + 54_000;
        // Hồ sơ chưa lưu được cũng thử lại như hàng chờ, trừ người chơi đang do máy chủ khác giữ.
        const unsavedPlayers = () =>
          snapshotStore?.isEnabled() ? [...snapshotStore.dirtyPlayers.keys()].filter((pid) => !snapshotStore.isLoanedOut(pid)) : [];
        let attempt = 0;
        while (turso && (tursoWriteQueue.length > 0 || unsavedPlayers().length > 0)) {
          if (tursoFlushTimer) {
            clearTimeout(tursoFlushTimer);
            tursoFlushTimer = null;
          }
          await drainTursoQueue({ noRetryTimer: true });
          if (unsavedPlayers().length > 0) await snapshotStore.flushPlayers(unsavedPlayers(), { force: true, releaseLease: true });
          if (tursoWriteQueue.length === 0 && unsavedPlayers().length === 0) break;
          const remainingMs = drainDeadline - Date.now();
          if (remainingMs <= 0) break;
          attempt++;
          const backoffMs = Math.min(remainingMs, Math.min(2000, 300 * attempt));
          await new Promise((r) => setTimeout(r, backoffMs));
        }

        shutdownAcceptingWrites = false;
        if (tursoFlushTimer) {
          clearTimeout(tursoFlushTimer);
          tursoFlushTimer = null;
        }
        const unsavedCount = tursoWriteQueue.length + unsavedPlayers().length;
        if (nodeLease && unsavedCount === 0 && !leaseStandby && !leasePaused) {
          try { await nodeLease.release(); console.log("[NodeLease] Lease released after clean flush."); } catch {}
        }
        try { db.close?.(); } catch {}
        if (unsavedCount > 0 || leasePaused) {
          runState.markAbnormalExit(leasePaused ? "mất kết nối kho dữ liệu trong lúc tắt, chưa lưu được phần mới nhất" : `tắt khi còn ${unsavedCount} hồ sơ hoặc lệnh ghi chưa lưu`);
          console.error(`[InuYasha Web JS] Shutdown finished with ${unsavedCount} unsaved Turso writes remaining!`);
          process.exit(1);
          return;
        }
        runState.endRunState();
      } catch (err) {
        console.error("[InuYasha Web JS] Error during graceful shutdown:", err);
        runState.markAbnormalExit(`lỗi khi tắt máy chủ: ${err?.message || err}`);
        try { db.close?.(); } catch {}
        process.exit(1);
        return;
      }
      if (opts && opts.respawn) {
        try {
          console.log("[InuYasha Web JS] Self-respawning Node process after remote update/restart...");
          const child = spawn(process.execPath, process.argv.slice(1), {
            cwd: WEB_ROOT,
            env: process.env,
            detached: true,
            stdio: "inherit",
            windowsHide: true,
          });
          child.unref();
        } catch (spawnErr) {
          console.error("[InuYasha Web JS] Self-respawn failed:", spawnErr?.message || spawnErr);
        }
      }
      process.exit(0);
    })();
    return shutdownPromise;
  }
  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => {
    console.error("[Fatal-Guard] unhandledRejection:", reason?.stack || reason);
    errorLog.recordError({
      kind: "may_chu",
      source: "unhandledRejection",
      message: String(reason?.message || reason),
      detail: { stack: String(reason?.stack || "").split("\n").slice(0, 5).join(" | ") }
    });
  });

  let uncaughtExceptionTimes = [];
  let uncaughtExceptionShutdownStarted = false;
  process.on("uncaughtException", (err) => {
    console.error("[Fatal-Guard] uncaughtException:", err?.stack || err);
    errorLog.recordError({
      kind: "may_chu",
      source: "uncaughtException",
      message: String(err?.message || err),
      detail: { stack: String(err?.stack || "").split("\n").slice(0, 5).join(" | ") }
    });
    const now = Date.now();
    uncaughtExceptionTimes = uncaughtExceptionTimes.filter((at) => now - at < 60_000);
    uncaughtExceptionTimes.push(now);
    if (uncaughtExceptionTimes.length > 5 && !uncaughtExceptionShutdownStarted) {
      uncaughtExceptionShutdownStarted = true;
      void gracefulShutdown("uncaughtException");
    }
  });

  // Match/exceed Render & Cloudflare reverse-proxy keep-alive (60s) so Node.js never closes
  // a pooled socket at 5s while Render is sending a request (eliminates net::ERR_CONNECTION_CLOSED).
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;

  // Background cross-cluster PvP roster + ClusterLoadBalancer peer warmup (non-blocking, unref'd)
  async function triggerCrossClusterWarmup() {
    if (turso && !tursoHydrated) return;
    try {
      const wConn = db.getConnection();
      let discoveredPeers = [];
      try {
        discoveredPeers = getPeerClusterServers(wConn, null);
        await ensureCrossClusterPvpRoster(wConn, null);
      } finally {
        wConn.close();
      }
      // Auto-probe ClusterLoadBalancer peers (server_list S1/S2/S3 + any configured external VPS sticky/overflow nodes)
      if (clusterBalancer && clusterBalancer.enabled) {
        const wConn2 = db.getConnection();
        let loadPeers = [];
        try {
          loadPeers = getBalancerPeers(wConn2, null);
        } finally {
          wConn2.close();
        }
        if (loadPeers.length > 0) {
          await clusterBalancer.probePeers(loadPeers, { force: false });
        }
      }
    } catch { /* ignore transient startup network error */ }
  }
  const _pvpWarmupBoot = setTimeout(() => { void triggerCrossClusterWarmup(); }, 15_000);
  if (typeof _pvpWarmupBoot.unref === "function") _pvpWarmupBoot.unref();
  const _pvpWarmupInterval = setInterval(() => { void triggerCrossClusterWarmup(); }, 90_000);
  if (typeof _pvpWarmupInterval.unref === "function") _pvpWarmupInterval.unref();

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

const isDirectMain = Boolean(
  process.argv[1] &&
  (() => {
    try {
      return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
    } catch {
      return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
    }
  })()
);

if (isDirectMain) {
  main().catch((err) => {
    console.error("[server.js] Fatal startup error:", err);
    runState.markAbnormalExit(`không khởi động được: ${err?.message || err}`, { dir: WEB_ROOT, nodeId: defaultNodeId() });
    process.exit(1);
  });
}
