/**
 * InuYasha Official Web Portal Backend API
 * Zero external dependencies — reuses existing SQLite/Turso, SDK auth,
 * Admin Engine (events, notices, giftcodes, rankings), and VietQR HMAC SSO.
 */

import crypto from "node:crypto";
import {
  HERO_MODELS,
  EQUIP_MODELS,
  getEnvVar,
  hashPwFastAsync,
  verifyPwAsync,
  nowTs,
} from "./runtime_env.js";
import {
  handleSdkRequest,
  isValidEmailAddress,
  normalizePhoneVN,
  isValidLoginIdentifier,
  findAccountByIdentifier,
  upsertPlayerGoods,
  checkLevelUp,
  makeHeroRowAndDict,
  recalcPlayerSlots,
  buildSlotInfo,
  computeEquipArtifactInfo,
} from "./server_init_helpers.js";
import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import * as vietqr from "./vietqr_engine.js";
import { restoreFirstDoubleUsed, usedDoubleProducts, vipProgressVnd } from "./first_charge.js";
import { doublePhaseStart } from "./event_rewards.js";
import * as mailOtp from "./mail_otp_engine.js";

const OVERVIEW_CACHE_TTL_MS = 60_000;
const _PORTAL_CURRENCY_NAMES = {
  1101: "EXP Nhân Vật",
  1102: "Thể Lực",
  1103: "Hoạt Lực",
  1111: "Kim Cương",
  1112: "Vàng",
  1115: "Danh Vọng",
  1116: "Mảnh Hồn",
  1117: "Đá Hồn (EXP Tướng)",
};
const _portalRewardNameCache = new Map();

function portalRewardName(rts, modelId) {
  if (modelId <= 0) return _PORTAL_CURRENCY_NAMES[rts] || `Tài nguyên #${rts}`;

  const key = `${rts}:${modelId}`;
  if (_portalRewardNameCache.has(key)) return _portalRewardNameCache.get(key);

  const fallback = `Vật phẩm #${modelId}`;
  try {
    const hit = (admin_engine.getAdminCatalog("all", String(modelId), 10) || []).find((x) => Number(x.id) === Number(modelId));
    const name = hit?.name || fallback;
    _portalRewardNameCache.set(key, name);
    return name;
  } catch {
    return fallback;
  }
}

const _overviewCache = new Map();
const _emailChangeOtpInFlight = new Set();
const _deleteAccountInFlight = new Set();

function cleanStr(v, maxLen = 128) {
  return String(v ?? "")
    .replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "")
    .trim()
    .slice(0, maxLen);
}

function parseDateTimeToSec(str) {
  const s = String(str || "").trim();
  if (!s) return 0;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(s);
  if (!m) {
    const t = Date.parse(s);
    return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
  }
  const utcMs = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4] || 0) - 7,
    Number(m[5] || 0),
    Number(m[6] || 0)
  );
  return Math.floor(utcMs / 1000);
}

export function clearPortalOverviewCache() {
  _overviewCache.clear();
}

export function getPortalOverview(conn, opts = {}) {
  const version = String(opts.version || "");
  const rawServerId = Math.max(0, mp.safeInt(opts.serverId, 0));
  const lbLimit = Math.max(1, Math.min(20, mp.safeInt(opts.limit, 10)));
  const rawServers = admin_engine.getAdminServers(conn) || [];
  const hiddenServerIds = rawServers.filter((s) => s.hidden).map((s) => s.id);
  const validServerIds = new Set(rawServers.filter((s) => !s.hidden).map((s) => mp.safeInt(s?.id, 0)).filter((id) => id > 0));
  const serverId = rawServerId > 0 && validServerIds.has(rawServerId) ? rawServerId : 0;
  const cacheKey = `${serverId}:${lbLimit}:${hiddenServerIds.join(",")}:${version}`;
  const nowMs = Date.now();
  const hit = _overviewCache.get(cacheKey);
  if (hit && nowMs - hit.ts < OVERVIEW_CACHE_TTL_MS) {
    return hit.data;
  }

  const nowSec = nowTs();
  const servers = rawServers.filter((s) => !s.hidden).map((s) => {
    const maint = admin_engine.getServerMaintenanceInfo(conn, s.id);
    const rawStatus = String(s.status ?? "normal").trim().toLowerCase();
    let statusNum = 1;
    if (maint?.maintenance || rawStatus === "maintenance" || rawStatus === "0") statusNum = 0;
    else if (rawStatus === "new" || rawStatus === "2") statusNum = 2;
    else if (rawStatus === "hot" || rawStatus === "3") statusNum = 3;
    else if (rawStatus === "normal" || rawStatus === "1") statusNum = 1;
    else {
      const parsed = Number(s.status);
      statusNum = Number.isFinite(parsed) ? Math.trunc(parsed) : 1;
    }
    let statusLabel = "Đông Đúc";
    if (maint?.maintenance || statusNum === 0) statusLabel = "Bảo Trì";
    else if (statusNum === 2) statusLabel = "Mới Mở";
    else if (statusNum === 3) statusLabel = "Đề Cử";
    return {
      id: mp.safeInt(s.id, 1),
      name: String(s.name || `S${s.id}`),
      status: maint?.maintenance ? 0 : statusNum,
      statusLabel,
      isNew: Boolean(s.isNew || statusNum === 2),
      isHot: Boolean(s.isHot || statusNum === 3),
      maintenance: Boolean(maint?.maintenance),
      maintenanceMsg: maint?.maintenance ? String(maint.message || "Máy chủ đang bảo trì") : "",
      apiUrl: String(s.apiUrl || s.url || ""),
    };
  });

  // Real players count + leaderboards (bounded SQL ORDER BY + LIMIT to protect 0.1 vCPU)
  const serverNameMap = new Map(servers.map((s) => [s.id, s.name]));
  const recentCutoff = nowSec - 1800; // active in last 30 mins
  const nonBotClause =
    "player_name IS NOT NULL AND TRIM(player_name) != '' AND LOWER(player_id) NOT LIKE 'bot%' AND LOWER(player_id) NOT LIKE 'guest%'";
  const hiddenServerClause = hiddenServerIds.length
    ? ` AND (server_id IS NULL OR server_id NOT IN (${hiddenServerIds.map(() => "?").join(",")}))`
    : "";
  const whereClause = serverId > 0
    ? `WHERE server_id = ? AND ${nonBotClause}`
    : `WHERE ${nonBotClause}${hiddenServerClause}`;
  const baseParams = serverId > 0 ? [serverId] : hiddenServerIds;
  const fetchLimit = Math.min(200, lbLimit * 4 + 40);

  const countRow = conn
    .execute(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN last_login_time >= ? THEN 1 ELSE 0 END) AS active_cnt FROM players ${whereClause}`,
      [recentCutoff, ...baseParams]
    )
    .fetchone();
  let totalRealPlayers = mp.safeInt(countRow?.total, 0);
  let activeRecent = mp.safeInt(countRow?.active_cnt, 0);
  // Trừ nhân vật QA ẩn khỏi số đếm.
  const qaIdsForCount = mp.qaPlayerIdList();
  if (qaIdsForCount.length > 0) {
    const qaRows = conn
      .execute(`SELECT server_id, last_login_time FROM players WHERE player_id IN (${qaIdsForCount.map(() => "?").join(",")})`, qaIdsForCount)
      .fetchall();
    for (const r of qaRows) {
      const sid = mp.safeInt(r.server_id ?? r[0], 0);
      const inScope = serverId > 0 ? sid === serverId : !hiddenServerIds.includes(sid);
      if (!inScope) continue;
      totalRealPlayers = Math.max(0, totalRealPlayers - 1);
      if (mp.safeInt(r.last_login_time ?? r[1], 0) >= recentCutoff) activeRecent = Math.max(0, activeRecent - 1);
    }
  }

  const fapRows = conn
    .execute(
      `SELECT player_id, player_name, server_id, lv, vip, fap FROM players ${whereClause} ORDER BY fap DESC, lv DESC, vip DESC LIMIT ?`,
      [...baseParams, fetchLimit]
    )
    .fetchall();
  const lvRows = conn
    .execute(
      `SELECT player_id, player_name, server_id, lv, vip, fap FROM players ${whereClause} ORDER BY lv DESC, fap DESC, vip DESC LIMIT ?`,
      [...baseParams, fetchLimit]
    )
    .fetchall();

  const mapLeaderboard = (list) => {
    const out = [];
    for (const r of list) {
      const pid = String(r.player_id || "");
      if (!pid || mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid) || mp.isQaPlayerId(pid)) continue;
      const pname = String(r.player_name || "").trim();
      if (!pname) continue;
      const sid = mp.safeInt(r.server_id, 1);
      out.push({
        rank: out.length + 1,
        playerId: pid,
        playerName: pname,
        serverId: sid,
        serverName: serverNameMap.get(sid) || `S${sid}`,
        lv: mp.safeInt(r.lv, 1),
        vip: mp.safeInt(r.vip, 0),
        fap: mp.safeInt(r.fap, 0),
      });
      if (out.length >= lbLimit) break;
    }
    return out;
  };
  const byFap = mapLeaderboard(fapRows);
  const byLv = mapLeaderboard(lvRows);

  // Live & upcoming enabled events (sanitized)
  const rawEvents = admin_engine.getAdminEvents(conn) || [];
  const events = [];
  for (const ev of rawEvents) {
    if (!ev || ev.enabled === false) continue;
    const startSec = parseDateTimeToSec(ev.startDate);
    const endSec = parseDateTimeToSec(ev.endDate);
    if (endSec > 0 && nowSec > endSec) continue;
    const isUpcoming = startSec > 0 && nowSec < startSec;
    events.push({
      id: String(ev.id || `${ev.moduleSub || 0}-${ev.activityId || 0}`),
      name: String(ev.name || "Sự Kiện Đặc Sắc").slice(0, 120),
      moduleSub: mp.safeInt(ev.moduleSub, 0),
      startDate: String(ev.startDate || ""),
      endDate: String(ev.endDate || ""),
      permanent: Boolean(endSec >= 4000000000 || !ev.endDate),
      status: isUpcoming ? "upcoming" : "live",
      xssx: mp.safeInt(ev.xssx, 99),
    });
  }
  events.sort((a, b) => (a.status === b.status ? a.xssx - b.xssx : a.status === "live" ? -1 : 1));

  // Notices (latest 20)
  const rawNotices = mp.activeNotices(admin_engine.getAdminNotices(conn) || [], 0);
  const notices = rawNotices.slice(0, 20).map((n, idx) => ({
    id: mp.safeInt(n.Id ?? n.NoticeId, idx + 1),
    tag: String(n.TagName || n.tag || "Thông Báo").slice(0, 32),
    title: String(n.Title || n.title || "Thông Báo Hệ Thống").slice(0, 140),
    content: String(n.Content || n.content || "").slice(0, 4000),
    time: String(n.TimeStr || n.UpdateTime || n.CreateTime || ""),
  }));

  const data = {
    ok: true,
    version,
    generatedAt: nowSec,
    stats: {
      totalPlayers: totalRealPlayers,
      activeRecent,
      totalServers: servers.length,
    },
    servers,
    events: events.slice(0, 12),
    notices,
    giftcodes: admin_engine.getGiftCodes(conn)
      .filter((g) => {
        if (!g.enabled || !g.showHome || (g.maxUses > 0 && g.usedCount >= g.maxUses)) return false;
        const expiresAt = new Date(g.endDate.replace(" ", "T") + "+07:00").getTime();
        return Number.isNaN(expiresAt) || expiresAt > nowMs;
      })
      .slice(0, 6)
      .map((g) => ({
        code: g.code,
        name: g.name,
        minVip: Math.min(30, Math.max(0, mp.safeInt(g.minVip, 0))),
        rewards: g.rewards.map((r) => ({
          ResourceTypeSub: r.ResourceTypeSub,
          ModelId: r.ModelId,
          Num: r.Num ?? r.Count ?? 1,
          name: portalRewardName(r.ResourceTypeSub, r.ModelId),
        })),
        endDate: g.endDate,
        remaining: g.maxUses > 0 ? g.maxUses - g.usedCount : -1,
      })),
    leaderboard: {
      fap: byFap,
      lv: byLv,
    },
  };

  // Prune expired cache entries and cap map size to prevent unbounded growth
  if (_overviewCache.size >= 32) {
    for (const [k, v] of _overviewCache.entries()) {
      if (!v || nowMs - v.ts >= OVERVIEW_CACHE_TTL_MS) {
        _overviewCache.delete(k);
      }
    }
    while (_overviewCache.size >= 32) {
      const oldest = _overviewCache.keys().next().value;
      if (oldest === undefined) break;
      _overviewCache.delete(oldest);
    }
  }
  _overviewCache.set(cacheKey, { ts: nowMs, data });
  return data;
}

export function getAccountProfile(conn, accountId) {
  const aid = String(accountId || "").trim();
  if (!aid) return { accountId: "", account: "", email: "", phone: "", createdAt: 0, lastLoginAt: 0 };
  const row = conn
    .execute(
      "SELECT account_id, account_key, phone, created_at, last_login_at FROM accounts WHERE account_id = ? LIMIT 1",
      [aid]
    )
    .fetchone();
  const extra = mp.loadSharedState(conn, `acct:${aid}`, "portal_profile", () => ({
    email: "",
    phone: "",
    updatedAt: 0,
  }));
  const accKey = String(row?.account_key || "");
  const fallbackEmail = isValidEmailAddress(accKey) ? accKey.toLowerCase() : "";
  return {
    accountId: aid,
    account: accKey,
    email: String(extra?.email || fallbackEmail || ""),
    phone: normalizePhoneVN(row?.phone || extra?.phone || "") || String(row?.phone || extra?.phone || ""),
    createdAt: mp.safeInt(row?.created_at, 0),
    lastLoginAt: mp.safeInt(row?.last_login_at, 0),
    updatedAt: mp.safeInt(extra?.updatedAt, 0),
  };
}

export function getAccountSessionVersion(conn, accountId) {
  const aid = String(accountId || "").trim();
  if (!aid) return 0;
  const st = mp.loadSharedState(conn, `acct:${aid}`, "portal_session_ver", () => ({ v: 0 }));
  return Math.max(0, mp.safeInt(st?.v, 0));
}

export function bumpAccountSessionVersion(conn, accountIdOrIds) {
  const ids = [
    ...new Set(
      (Array.isArray(accountIdOrIds) ? accountIdOrIds : [accountIdOrIds])
        .map((x) => String(x || "").trim())
        .filter(Boolean)
    ),
  ];
  let nextVer = 1;
  const now = nowTs();
  for (const aid of ids) {
    const cur = getAccountSessionVersion(conn, aid);
    const v = cur + 1;
    if (v > nextVer) nextVer = v;
    mp.saveSharedState(conn, `acct:${aid}`, "portal_session_ver", { v, updatedAt: now });
  }
  return nextVer;
}

export function isPortalAccountDeleted(conn, accountId) {
  return Boolean(accountId && mp.loadSharedState(
    conn, mp.GLOBAL_SCOPE, `portal_deleted_account:${accountId}`, () => null
  )?.deletedAt);
}

export function isPayTokenSessionValid(conn, tok) {
  if (!tok || (!tok.accountId && !tok.accountKey)) return false;
  if (isPortalAccountDeleted(conn, tok.accountId)) return false;
  const matches = resolveAccountMatches(conn, {
    accountId: tok.accountId,
    accountKey: tok.accountKey,
  });
  const checkIds = matches.accountIds.length
    ? matches.accountIds
    : tok.accountId
      ? [String(tok.accountId)]
      : [];
  if (!checkIds.length) return false;
  const tokVer = Math.max(0, mp.safeInt(tok.sv, 0));
  for (const aid of checkIds) {
    const curVer = getAccountSessionVersion(conn, aid);
    if (curVer > tokVer) return false;
  }
  return true;
}

export function resolveAccountMatches(conn, { accountId = "", accountKey = "" } = {}) {
  const aid = String(accountId || "").trim();
  const akey = String(accountKey || "").trim();
  const rowMap = new Map();
  let matchedById = null;

  // Authoritative resolution: immutable account_id ALWAYS takes precedence over mutable account_key (email),
  // preventing old tokens from resolving to a DIFFERENT newly registered account after an email change!
  if (aid) {
    const byId = conn
      .execute(
        "SELECT account_id, account_key, phone, created_at, last_login_at FROM accounts WHERE account_id = ? LIMIT 1",
        [aid]
      )
      .fetchone();
    if (byId && byId.account_id) {
      matchedById = byId;
      rowMap.set(String(byId.account_id), byId);
      const idKey = String(byId.account_key || "").trim();
      if (idKey) {
        const siblings = conn
          .execute(
            "SELECT account_id, account_key, phone, created_at, last_login_at FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 5",
            [idKey]
          )
          .fetchall();
        for (const r of siblings) {
          if (r && r.account_id && !rowMap.has(String(r.account_id))) {
            rowMap.set(String(r.account_id), r);
          }
        }
      }
    }
  }

  // Fall back to the token key only when no local account matches the ID.
  if (!matchedById && akey) {
    const byKey = conn
      .execute(
        "SELECT account_id, account_key, phone, created_at, last_login_at FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 5",
        [akey]
      )
      .fetchall();
    for (const r of byKey) {
      if (r && r.account_id) rowMap.set(String(r.account_id), r);
    }
  }

  const rows = Array.from(rowMap.values());
  const primaryRow =
    matchedById ||
    rows.find((r) => akey && String(r.account_key || "").toLowerCase() === akey.toLowerCase()) ||
    rows[0] ||
    null;
  return {
    primaryRow,
    accountIds: rows.map((r) => String(r.account_id)),
  };
}

export function listAccountCharacters(conn, accountIdOrIds) {
  const rawList = Array.isArray(accountIdOrIds) ? accountIdOrIds : [accountIdOrIds];
  const ids = [...new Set(rawList.map((x) => String(x || "").trim()).filter(Boolean))];
  if (!ids.length) return [];
  const servers = admin_engine.getAdminServers(conn) || [];
  const serverNameMap = new Map(servers.map((s) => [mp.safeInt(s.id, 1), String(s.name || `S${s.id}`)]));
  const placeholders = ids.map(() => "?").join(",");
  const players = conn
    .execute(
      `SELECT player_id, player_name, server_id, lv, vip, fap, diamond, gold, head_image_id, last_login_time
         FROM players
        WHERE account_id IN (${placeholders})
        ORDER BY server_id ASC, lv DESC`,
      ids
    )
    .fetchall();

  const seenPid = new Set();
  return players
    .filter((p) => {
      const pid = String(p.player_id || "");
      if (!pid || seenPid.has(pid) || mp.isHostedGuestPlayerId(pid) || mp.isQaPlayerId(pid)) return false;
      seenPid.add(pid);
      return true;
    })
    .map((p) => {
    const pid = String(p.player_id);
    const sid = mp.safeInt(p.server_id, 1);
    const cs = mp.loadSharedState(conn, pid, "player_charge_events", () => ({
      FirstUsedProducts: [],
      VipEXP: 0,
    }));
    restoreFirstDoubleUsed(cs);
    const mc = mp.loadSharedState(conn, pid, "event_card", () => ({ Cards: {} }));
    return {
      playerId: pid,
      playerName: String(p.player_name || "Chiến Binh"),
      serverId: sid,
      serverName: serverNameMap.get(sid) || `S${sid}`,
      lv: mp.safeInt(p.lv, 1),
      vip: mp.safeInt(p.vip, 0),
      vipExp: vipProgressVnd(cs, p.vip),
      fap: mp.safeInt(p.fap, 0),
      diamond: mp.safeInt(p.diamond, 0),
      gold: mp.safeInt(p.gold, 0),
      headImageId: mp.safeInt(p.head_image_id, 12011004),
      lastLoginTime: mp.safeInt(p.last_login_time, 0),
      firstUsedProducts: [...usedDoubleProducts(cs, doublePhaseStart(conn))],
      monthCards: mc?.Cards || {},
    };
  });
}

function validateEmail(email) {
  if (!email) return { ok: true, value: "" };
  const s = cleanStr(email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) {
    return { ok: false, error: "Địa chỉ Email không hợp lệ!" };
  }
  return { ok: true, value: s };
}

function validatePhone(phone) {
  if (!phone) return { ok: true, value: "" };
  const norm = normalizePhoneVN(phone);
  if (!norm) {
    return { ok: false, error: "Số điện thoại không hợp lệ (ví dụ: 09xxxxxxxx)!" };
  }
  return { ok: true, value: norm };
}

function validateRegisterAccount(raw) {
  const acc = cleanStr(raw, 120).toLowerCase();
  if (!acc) {
    return { ok: false, error: "Vui lòng nhập Email (Gmail) hoặc Số điện thoại (không dùng tên nhân vật)!" };
  }
  if (isValidEmailAddress(acc)) {
    return { ok: true, value: acc };
  }
  const normPhone = normalizePhoneVN(acc);
  if (normPhone) {
    return { ok: true, value: normPhone };
  }
  return { ok: false, error: "Chỉ hỗ trợ đăng ký bằng Email (Gmail) hoặc Số điện thoại hợp lệ (không dùng tên nhân vật)!" };
}

export async function portalRegisterSendOtp(conn, body = {}) {
  const emailCheck = validateEmail(body.email || (isValidEmailAddress(body.account) ? body.account : ""));
  if (!emailCheck.ok || !emailCheck.value) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập đúng địa chỉ Email (Gmail) để nhận mã OTP!" } };
  }
  const existingEmail = findAccountByIdentifier(conn, emailCheck.value);
  if (existingEmail) {
    return { status: 400, data: { ok: false, error: "Địa chỉ Email này đã được đăng ký cho tài khoản khác!" } };
  }
  const res = await mailOtp.sendRegisterOtp(conn, { email: emailCheck.value, account: emailCheck.value });
  return {
    status: res.status || (res.ok ? 200 : 400),
    mutated: Boolean(res.mutated),
    data: res.ok
      ? {
          ok: true,
          cooldown: res.cooldownSec || 60,
          expiresInSec: res.expiresInSec || 300,
          message: res.message,
        }
      : { ok: false, error: res.error || "Không thể gửi mã OTP lúc này!" },
  };
}

export async function portalRegister(reqDb, body = {}) {
  const pwd = cleanStr(body.password || body.pwd, 64);
  if (!pwd || pwd.length < 6 || pwd.length > 32) {
    return {
      status: 400,
      data: { ok: false, error: "Mật khẩu phải từ 6–32 ký tự!" },
    };
  }
  const rawAccInput = cleanStr(body.account || body.username, 120).toLowerCase();
  const emailInput = body.email || (isValidEmailAddress(rawAccInput) ? rawAccInput : "");
  const emailCheck = validateEmail(emailInput);
  if (!emailCheck.ok) return { status: 400, data: { ok: false, error: emailCheck.error } };
  const phoneInput = body.phone || (!emailCheck.value && normalizePhoneVN(rawAccInput) ? rawAccInput : "");
  const phoneCheck = validatePhone(phoneInput);
  if (!phoneCheck.ok) return { status: 400, data: { ok: false, error: phoneCheck.error } };

  // Strict 2-way policy: account_key MUST be Email (Gmail) or normalized Phone (never plain username / character name)
  const acc = emailCheck.value || phoneCheck.value;
  if (!acc) {
    return {
      status: 400,
      data: { ok: false, error: "Chỉ hỗ trợ đăng ký bằng Email (Gmail) hoặc Số điện thoại (không dùng tên nhân vật)!" },
    };
  }
  const requireOtp = mailOtp.isRegisterOtpRequired(reqDb.conn);
  if (requireOtp && !emailCheck.value) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập Email (Gmail) để xác thực mã OTP khi đăng ký tài khoản!" } };
  }
  const otp = String(body.otp || body.code || "").replace(/\D+/g, "").trim();
  if (requireOtp && otp.length !== 6) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số đã gửi về Email!" } };
  }

  if (emailCheck.value && findAccountByIdentifier(reqDb.conn, emailCheck.value)) {
    return { status: 400, data: { ok: false, error: "Địa chỉ Email này đã được đăng ký!" } };
  }
  if (phoneCheck.value && findAccountByIdentifier(reqDb.conn, phoneCheck.value)) {
    return { status: 400, data: { ok: false, error: "Số điện thoại này đã được đăng ký!" } };
  }

  const regRes = await handleSdkRequest(
    reqDb.dbManager,
    "register",
    { account: acc, pwd, phone: phoneCheck.value, email: emailCheck.value, verify_email: emailCheck.value, otp },
    ""
  );
  const d = regRes?.data || {};
  if (d?.State !== 1 || !d?.Result?.UserID) {
    let msg = d?.Message || "Đăng ký thất bại!";
    if (d?.State === -1110006) msg = "Email hoặc Số điện thoại này đã có người sử dụng!";
    return { status: 400, data: { ok: false, error: msg } };
  }

  const accountId = String(d.Result.UserID);
  const finalAccKey = String(d?.Result?.AccountKey || acc).toLowerCase();
  if (emailCheck.value || phoneCheck.value) {
    mp.saveSharedState(reqDb.conn, `acct:${accountId}`, "portal_profile", {
      email: emailCheck.value,
      phone: phoneCheck.value,
      updatedAt: nowTs(),
    });
  }
  const profile = getAccountProfile(reqDb.conn, accountId);
  const sv = getAccountSessionVersion(reqDb.conn, accountId);
  const payToken = vietqr.signPayToken({ accountId, accountKey: finalAccKey, sv });
  const payConfig = vietqr.getPublicPaymentConfig(reqDb.conn);
  return {
    status: 200,
    mutated: true,
    data: {
      ok: true,
      accountId,
      account: finalAccKey,
      profile,
      payToken,
      characters: [],
      config: payConfig,
    },
  };
}

export async function portalLogin(reqDb, body = {}) {
  body ??= {};
  const acc = cleanStr(body.account || body.username || body.email || body.phone, 120);
  const pwd = cleanStr(body.password || body.pwd, 64);
  if (!acc || !pwd) {
    return {
      status: 400,
      data: { ok: false, error: "Vui lòng nhập đầy đủ Email/SĐT và mật khẩu!" },
    };
  }
  if (!isValidLoginIdentifier(acc)) {
    return {
      status: 400,
      data: { ok: false, error: "Vui lòng đăng nhập bằng Email (Gmail) hoặc Số điện thoại (không dùng tên nhân vật)!" },
    };
  }

  const loginRes = await handleSdkRequest(reqDb.dbManager, "login", { account: acc, pwd }, "");
  const d = loginRes?.data || {};
  if (d?.State !== 1 || !d?.Result?.UserID) {
    let msg = "Sai Email/SĐT hoặc mật khẩu!";
    if (d?.State === -1110001) msg = "Email hoặc Số điện thoại này chưa đăng ký trên máy chủ!";
    if (d?.State === -1110007 && d?.Message) msg = d.Message;
    return { status: 401, data: { ok: false, error: msg } };
  }

  const accountId = String(d.Result.UserID);
  const profile = getAccountProfile(reqDb.conn, accountId);
  const resolvedKey = profile.account || acc.toLowerCase();
  const matches = resolveAccountMatches(reqDb.conn, { accountId, accountKey: resolvedKey });
  const charIds = matches.accountIds.length ? matches.accountIds : [accountId];
  const characters = listAccountCharacters(reqDb.conn, charIds);
  const sv = getAccountSessionVersion(reqDb.conn, accountId);
  const payToken = vietqr.signPayToken({ accountId, accountKey: resolvedKey, sv });
  const payConfig = vietqr.getPublicPaymentConfig(reqDb.conn);

  return {
    status: 200,
    data: {
      ok: true,
      accountId,
      account: resolvedKey || acc,
      profile,
      payToken,
      characters,
      config: payConfig,
    },
  };
}

export function portalGetMe(conn, tok) {
  if (!tok || (!tok.accountId && !tok.accountKey)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hiệu lực do thay đổi bảo mật, vui lòng đăng nhập lại!" } };
  }
  const matches = resolveAccountMatches(conn, {
    accountId: tok.accountId,
    accountKey: tok.accountKey,
  });
  const payConfig = vietqr.getPublicPaymentConfig(conn);
  if (!matches.primaryRow) {
    // Valid cross-cluster signed token, but this account has not entered this cluster yet
    const accountId = String(tok.accountId || "");
    const publicAccountId = accountId.startsWith("ext:") ? "" : accountId;
    return {
      status: 200,
      data: {
        ok: true,
        accountExists: false,
        accountId: publicAccountId,
        account: String(tok.accountKey || ""),
        profile: {
          accountId: publicAccountId,
          account: String(tok.accountKey || ""),
          email: "",
          phone: "",
          createdAt: 0,
          lastLoginAt: 0,
          updatedAt: 0,
        },
        characters: [],
        config: payConfig,
      },
    };
  }
  const resolvedId = String(matches.primaryRow.account_id);
  const profile = getAccountProfile(conn, resolvedId);
  const characters = listAccountCharacters(conn, matches.accountIds);
  return {
    status: 200,
    data: {
      ok: true,
      accountExists: true,
      accountId: profile.accountId,
      account: profile.account || String(tok.accountKey || ""),
      profile,
      characters,
      config: payConfig,
    },
  };
}

export async function portalChangePassword(conn, tok, body = {}) {
  if (!tok || (!tok.accountId && !tok.accountKey)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã bị thu hồi do thay đổi bảo mật, vui lòng đăng nhập lại!" } };
  }
  const oldPassword = cleanStr(body.oldPassword || body.oldPwd, 64);
  const newPassword = cleanStr(body.newPassword || body.newPwd, 64);
  if (!oldPassword || !newPassword) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập đầy đủ mật khẩu cũ và mật khẩu mới!" } };
  }
  if (newPassword.length < 6 || newPassword.length > 32) {
    return { status: 400, data: { ok: false, error: "Mật khẩu mới phải từ 6–32 ký tự!" } };
  }
  if (oldPassword === newPassword) {
    return { status: 400, data: { ok: false, error: "Mật khẩu mới không được trùng với mật khẩu cũ!" } };
  }

  const matches = resolveAccountMatches(conn, { accountId: tok.accountId, accountKey: tok.accountKey });
  const targetId = matches.primaryRow ? String(matches.primaryRow.account_id) : String(tok.accountId || "");
  const row = conn
    .execute("SELECT account_id, account_key, pw_salt, pw_hash FROM accounts WHERE account_id = ? LIMIT 1", [
      targetId,
    ])
    .fetchone();
  if (!row) {
    return {
      status: 404,
      data: { ok: false, notFound: true, code: "ACCOUNT_NOT_ON_CLUSTER", error: "Tài khoản chưa tạo trên cụm máy chủ này!" },
    };
  }

  const validOld = await verifyPwAsync(oldPassword, row.pw_salt, row.pw_hash);
  if (!validOld) {
    return { status: 400, data: { ok: false, error: "Mật khẩu hiện tại không chính xác!" } };
  }

  const [newSalt, newHash] = await hashPwFastAsync(newPassword);
  const changedIds = matches.accountIds.length ? matches.accountIds : [targetId];
  for (const aid of changedIds) {
    conn.execute("UPDATE accounts SET pw_salt = ?, pw_hash = ? WHERE account_id = ?", [
      newSalt,
      newHash,
      aid,
    ]);
  }
  const nextSv = bumpAccountSessionVersion(conn, changedIds);
  conn.commit();
  const nextPayToken = vietqr.signPayToken({
    accountId: targetId,
    accountKey: String(row.account_key || tok.accountKey || ""),
    sv: nextSv,
  });
  return {
    status: 200,
    mutated: true,
    data: { ok: true, message: "Đổi mật khẩu thành công!", payToken: nextPayToken },
  };
}

export function portalUpdateProfile(conn, tok, body = {}) {
  if (!tok || (!tok.accountId && !tok.accountKey)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã bị thu hồi do thay đổi bảo mật, vui lòng đăng nhập lại!" } };
  }
  const matches = resolveAccountMatches(conn, { accountId: tok.accountId, accountKey: tok.accountKey });
  const targetId = matches.primaryRow ? String(matches.primaryRow.account_id) : String(tok.accountId || "");
  const row = conn
    .execute("SELECT account_id, phone FROM accounts WHERE account_id = ? LIMIT 1", [targetId])
    .fetchone();
  if (!row) {
    return {
      status: 404,
      data: { ok: false, notFound: true, code: "ACCOUNT_NOT_ON_CLUSTER", error: "Tài khoản chưa tạo trên cụm máy chủ này!" },
    };
  }

  const ownedIds = new Set(matches.accountIds.length ? matches.accountIds.map(String) : [targetId]);
  const current = getAccountProfile(conn, targetId);
  const currentEmailNorm = cleanStr(current.email, 120).toLowerCase();
  const nextEmailRaw = body.email !== undefined ? body.email : current.email;
  const nextPhoneRaw = body.phone !== undefined ? body.phone : current.phone;

  const emailCheck = validateEmail(nextEmailRaw);
  if (!emailCheck.ok) return { status: 400, data: { ok: false, error: emailCheck.error } };
  const phoneCheck = validatePhone(nextPhoneRaw);
  if (!phoneCheck.ok) return { status: 400, data: { ok: false, error: phoneCheck.error } };

  // Changing email to a new address MUST go through the OTP-verified Change Email endpoint
  if (body.email !== undefined && emailCheck.value !== currentEmailNorm) {
    return {
      status: 400,
      data: {
        ok: false,
        code: "USE_CHANGE_EMAIL_OTP",
        error: "Để đổi Email tài khoản, vui lòng dùng mục 'Đổi Email Tài Khoản' có xác thực mã OTP gửi về Email mới!",
      },
    };
  }

  if (phoneCheck.value) {
    const owner = findAccountByIdentifier(conn, phoneCheck.value);
    if (owner && !ownedIds.has(String(owner.account_id))) {
      return { status: 400, data: { ok: false, error: "Số điện thoại này đã liên kết với tài khoản khác!" } };
    }
  }

  const updatedAt = nowTs();
  for (const aid of ownedIds) {
    conn.execute("UPDATE accounts SET phone = ? WHERE account_id = ?", [phoneCheck.value, aid]);
    mp.saveSharedState(conn, `acct:${aid}`, "portal_profile", {
      email: currentEmailNorm,
      phone: phoneCheck.value,
      updatedAt,
    });
  }
  conn.commit();

  return {
    status: 200,
    mutated: true,
    data: {
      ok: true,
      message: "Cập nhật số điện thoại thành công!",
      profile: getAccountProfile(conn, targetId),
    },
  };
}

export async function portalChangeEmailSendOtp(conn, tok, body = {}) {
  if (!tok || (!tok.accountId && !tok.accountKey)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã bị thu hồi do thay đổi bảo mật, vui lòng đăng nhập lại!" } };
  }
  const matches = resolveAccountMatches(conn, { accountId: tok.accountId, accountKey: tok.accountKey });
  const targetId = matches.primaryRow ? String(matches.primaryRow.account_id) : String(tok.accountId || "");
  const row = conn
    .execute("SELECT account_id, account_key, phone FROM accounts WHERE account_id = ? LIMIT 1", [targetId])
    .fetchone();
  if (!row) {
    return {
      status: 404,
      data: { ok: false, notFound: true, code: "ACCOUNT_NOT_ON_CLUSTER", error: "Tài khoản chưa tạo trên cụm máy chủ này!" },
    };
  }

  const newEmailRaw = cleanStr(body.newEmail, 120).toLowerCase();
  const emailCheck = validateEmail(newEmailRaw);
  if (!emailCheck.ok || !emailCheck.value) {
    return { status: 400, data: { ok: false, error: emailCheck.error || "Vui lòng nhập địa chỉ Email mới hợp lệ!" } };
  }
  const newEmail = emailCheck.value;
  const curProfile = getAccountProfile(conn, targetId);
  const curEmail = cleanStr(curProfile.email || row.account_key, 120).toLowerCase();
  const needsOldOtp = isValidEmailAddress(curEmail);
  if (newEmail === curEmail && String(row.account_key || "").trim().toLowerCase() === newEmail) {
    return { status: 400, data: { ok: false, error: "Email mới trùng với Email hiện tại của tài khoản!" } };
  }

  const ownedIds = new Set(matches.accountIds.length ? matches.accountIds.map(String) : [targetId]);
  const dup = findAccountByIdentifier(conn, newEmail);
  if (dup && !ownedIds.has(String(dup.account_id))) {
    return { status: 400, data: { ok: false, error: "Địa chỉ Email mới này đã được sử dụng cho tài khoản khác!" } };
  }

  if (_emailChangeOtpInFlight.has(targetId)) {
    return { status: 429, data: { ok: false, error: "Mã OTP đang được gửi. Vui lòng thử lại sau!" } };
  }
  const now = nowTs();
  const prev = mp.loadSharedState(conn, `acct:${targetId}`, "email_change_otp", () => null);
  if (prev && prev.lastSentAt && now - Number(prev.lastSentAt) < 60) {
    const wait = 60 - (now - Number(prev.lastSentAt));
    return { status: 429, data: { ok: false, error: `Vui lòng đợi ${wait} giây trước khi gửi lại mã OTP!` } };
  }
  const sameHour = prev && prev.hourWindowStart && now - Number(prev.hourWindowStart) < 3600;
  if (sameHour && Number(prev.hourCount || 0) >= 8) {
    return { status: 429, data: { ok: false, error: "Bạn đã gửi OTP đổi Email quá nhiều lần trong 1 giờ. Vui lòng thử lại sau!" } };
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  let oldOtpCode = "";
  if (needsOldOtp) {
    do {
      oldOtpCode = String(crypto.randomInt(100000, 1000000));
    } while (oldOtpCode === otpCode);
  }
  const salt = crypto.randomBytes(12).toString("hex");
  const oldSalt = needsOldOtp ? crypto.randomBytes(12).toString("hex") : "";
  const account = String(row.account_key || curEmail || targetId);

  _emailChangeOtpInFlight.add(targetId);
  try {
    const sends = [mailOtp.sendOtpEmail(conn, {
      toEmail: newEmail, otpCode, purpose: "change_email", account,
    })];
    if (needsOldOtp) {
      sends.push(mailOtp.sendOtpEmail(conn, {
        toEmail: curEmail, otpCode: oldOtpCode, purpose: "change_email_old", account,
      }));
    }
    const results = await Promise.allSettled(sends);
    const failed = results.map((result, index) =>
      result.status !== "fulfilled" || !result.value?.ok
        ? (index === 0 ? "Email mới" : "Email hiện tại")
        : ""
    ).filter(Boolean);
    if (!isPayTokenSessionValid(conn, tok)) {
      return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hiệu lực!" } };
    }

    const sentNow = nowTs();
    mp.saveSharedState(conn, `acct:${targetId}`, "email_change_otp", {
      newEmail,
      oldEmail: needsOldOtp ? curEmail : "",
      salt,
      otpHash: sha256Hex(`${salt}:${otpCode}`),
      oldSalt,
      oldOtpHash: needsOldOtp ? sha256Hex(`${oldSalt}:${oldOtpCode}`) : "",
      expireAt: failed.length ? 0 : sentNow + 300,
      lastSentAt: sentNow,
      hourWindowStart: sameHour ? Number(prev.hourWindowStart) : sentNow,
      hourCount: sameHour ? Number(prev.hourCount || 0) + 1 : 1,
      attempts: 0,
      used: false,
    });
    conn.commit();

    if (failed.length) {
      return {
        status: 503,
        mutated: true,
        data: { ok: false, error: `Không thể gửi mã OTP tới ${failed.join(" và ")}!` },
      };
    }
    return {
      status: 200,
      mutated: true,
      data: {
        ok: true,
        needsOldOtp,
        cooldown: 60,
        message: needsOldOtp
          ? `Đã gửi hai mã OTP riêng đến ${maskEmail(newEmail)} và ${maskEmail(curEmail)}.`
          : `Đã gửi mã OTP 6 số đến ${maskEmail(newEmail)}.`,
      },
    };
  } finally {
    _emailChangeOtpInFlight.delete(targetId);
  }
}

export async function portalChangeEmailConfirm(conn, tok, body = {}) {
  if (!tok || (!tok.accountId && !tok.accountKey)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã bị thu hồi do thay đổi bảo mật, vui lòng đăng nhập lại!" } };
  }
  const matches = resolveAccountMatches(conn, { accountId: tok.accountId, accountKey: tok.accountKey });
  const targetId = matches.primaryRow ? String(matches.primaryRow.account_id) : String(tok.accountId || "");
  const row = conn
    .execute("SELECT account_id, account_key, pw_salt, pw_hash, phone FROM accounts WHERE account_id = ? LIMIT 1", [
      targetId,
    ])
    .fetchone();
  if (!row) {
    return {
      status: 404,
      data: { ok: false, notFound: true, code: "ACCOUNT_NOT_ON_CLUSTER", error: "Tài khoản chưa tạo trên cụm máy chủ này!" },
    };
  }

  const newEmailRaw = cleanStr(body.newEmail, 120).toLowerCase();
  const emailCheck = validateEmail(newEmailRaw);
  if (!emailCheck.ok || !emailCheck.value) {
    return { status: 400, data: { ok: false, error: emailCheck.error || "Địa chỉ Email mới không hợp lệ!" } };
  }
  const newEmail = emailCheck.value;
  const password = cleanStr(body.password, 64);
  if (!password) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập mật khẩu hiện tại để xác nhận đổi Email!" } };
  }

  const validPw = await verifyPwAsync(password, row.pw_salt, row.pw_hash);
  if (!validPw) {
    return { status: 400, data: { ok: false, error: "Mật khẩu hiện tại không chính xác!" } };
  }
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hiệu lực!" } };
  }

  const ownedIds = new Set(matches.accountIds.length ? matches.accountIds.map(String) : [targetId]);
  const dup = findAccountByIdentifier(conn, newEmail);
  if (dup && !ownedIds.has(String(dup.account_id))) {
    return { status: 400, data: { ok: false, error: "Địa chỉ Email mới này đã được sử dụng cho tài khoản khác!" } };
  }

  const oldAccountKey = String(row.account_key || "").trim().toLowerCase();
  const proofStr = cleanStr(body.emailChangeProof, 600);
  let verifiedByProof = false;
  if (proofStr) {
    const parsedProof = vietqr.verifyScopedToken("email_change_proof", proofStr);
    if (
      parsedProof &&
      String(parsedProof.newEmail || "").toLowerCase() === newEmail &&
      String(parsedProof.oldAccountKey || "").toLowerCase() === oldAccountKey
    ) {
      verifiedByProof = true;
    }
  }

  if (!verifiedByProof) {
    if (_emailChangeOtpInFlight.has(targetId)) {
      return { status: 429, data: { ok: false, error: "Mã OTP đang được gửi. Vui lòng thử lại sau!" } };
    }
    const code = String(body.otp ?? "");
    const oldCode = String(body.oldOtp ?? "");
    const currentEmail = cleanStr(getAccountProfile(conn, targetId).email || row.account_key, 120).toLowerCase();
    const needsOldOtp = isValidEmailAddress(currentEmail);
    if (!/^\d{6}$/.test(code) || (needsOldOtp && !/^\d{6}$/.test(oldCode))) {
      return { status: 400, data: { ok: false, error: "Vui lòng nhập đủ mã OTP 6 chữ số cho từng Email đã nhận mã!" } };
    }
    const st = mp.loadSharedState(conn, `acct:${targetId}`, "email_change_otp", () => null);
    if (!st || st.used || st.oldEmail !== (needsOldOtp ? currentEmail : "")) {
      return { status: 400, data: { ok: false, error: "Chưa có mã OTP hợp lệ hoặc mã đã được sử dụng. Vui lòng bấm Gửi Mã OTP!" } };
    }
    if (nowTs() > Number(st.expireAt || 0)) {
      return { status: 400, data: { ok: false, error: "Mã OTP đã hết hạn (5 phút), vui lòng bấm gửi mã mới!" } };
    }
    if (String(st.newEmail || "").toLowerCase() !== newEmail) {
      return { status: 400, data: { ok: false, error: "Email mới không khớp với Email đã nhận mã OTP!" } };
    }
    if (Number(st.attempts || 0) >= 5) {
      return { status: 400, data: { ok: false, error: "Bạn đã nhập sai OTP quá 5 lần, vui lòng gửi mã mới!" } };
    }
    const newOtpMatches = portalOtpMatches(code, st.salt, st.otpHash);
    const oldOtpMatches = !needsOldOtp || portalOtpMatches(oldCode, st.oldSalt, st.oldOtpHash);
    if (!newOtpMatches || !oldOtpMatches) {
      st.attempts = Number(st.attempts || 0) + 1;
      mp.saveSharedState(conn, `acct:${targetId}`, "email_change_otp", st);
      conn.commit();
      return { status: 400, mutated: true, data: { ok: false, error: `Mã OTP không chính xác! (Còn ${Math.max(0, 5 - st.attempts)} lần thử)` } };
    }
    st.used = true;
    st.usedAt = nowTs();
    mp.saveSharedState(conn, `acct:${targetId}`, "email_change_otp", st);
  }

  // Update primary account_key -> newEmail (frees old email completely!) & sync portal_profile.email
  const curProfile = getAccountProfile(conn, targetId);
  const keepPhone = cleanStr(curProfile.phone || row.phone || "", 24);
  const updatedAt = nowTs();

  conn.execute("UPDATE accounts SET account_key = ? WHERE account_id = ?", [newEmail, targetId]);
  const ownedArr = ownedIds.size ? Array.from(ownedIds) : [targetId];
  for (const aid of ownedArr) {
    mp.saveSharedState(conn, `acct:${aid}`, "portal_profile", {
      email: newEmail,
      phone: keepPhone,
      updatedAt,
    });
  }
  const nextSv = bumpAccountSessionVersion(conn, ownedArr);
  conn.commit();

  const nextPayToken = vietqr.signPayToken({ accountId: targetId, accountKey: newEmail, sv: nextSv });
  const emailChangeProof =
    proofStr && verifiedByProof
      ? proofStr
      : vietqr.signScopedToken("email_change_proof", { oldAccountKey, newEmail }, 180);

  return {
    status: 200,
    mutated: true,
    data: {
      ok: true,
      message: `Đã đổi Email tài khoản sang ${newEmail} thành công! Email cũ đã được giải phóng.`,
      accountId: targetId,
      account: newEmail,
      oldAccount: oldAccountKey,
      payToken: nextPayToken,
      emailChangeProof,
      profile: getAccountProfile(conn, targetId),
    },
  };
}

export function portalRedeemGiftcode(conn, tok, body = {}) {
  if (!tok || (!tok.accountId && !tok.accountKey)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã bị thu hồi do thay đổi bảo mật, vui lòng đăng nhập lại!" } };
  }
  const playerId = cleanStr(body.playerId, 64);
  const code = cleanStr(body.code, 64).toUpperCase();
  if (!playerId) {
    return { status: 400, data: { ok: false, error: "Vui lòng chọn nhân vật nhận quà!" } };
  }
  if (!code) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập mã Giftcode!" } };
  }

  const ownerRow = conn
    .execute("SELECT player_id, account_id, player_name, server_id FROM players WHERE player_id = ? LIMIT 1", [
      playerId,
    ])
    .fetchone();
  const matches = resolveAccountMatches(conn, { accountId: tok.accountId, accountKey: tok.accountKey });
  const allowedIds = new Set(matches.accountIds);
  if (!ownerRow || !allowedIds.has(String(ownerRow.account_id))) {
    return { status: 403, data: { ok: false, error: "Nhân vật không thuộc tài khoản đang đăng nhập!" } };
  }

  const res = admin_engine.redeemGiftCode(conn, playerId, code, {
    HERO_MODELS,
    EQUIP_MODELS,
    upsert_player_goods: upsertPlayerGoods,
    check_level_up: checkLevelUp,
    make_hero_row: makeHeroRowAndDict,
    recalc_player_slots: recalcPlayerSlots,
    build_slot_info: buildSlotInfo,
    compute_equip_artifact_info: computeEquipArtifactInfo,
  });
  if (!res || !res.ok) {
    return { status: 400, data: { ok: false, error: res?.error || "Không thể sử dụng mã Giftcode này!" } };
  }
  conn.commit();

  const rawRewards = Array.isArray(res.giftcode?.rewards) ? res.giftcode.rewards : [];
  const rewards = rawRewards.map((r) => {
    const rType = mp.safeInt(r.ResourceTypeSub ?? r.type, 0);
    const rId = mp.safeInt(r.ModelId ?? r.modelId ?? r.id, 0);
    const rNum = mp.safeInt(r.Count ?? r.Num ?? r.count ?? r.num, 1);
    return {
      type: rType,
      id: rId,
      num: rNum,
      name: String(r.Name || r.name || "").trim() || admin_engine.resolveResourceName(rType, rId),
    };
  });

  return {
    status: 200,
    mutated: true,
    data: {
      ok: true,
      code,
      title: String(res.giftcode?.name || res.giftcode?.title || code),
      playerName: String(ownerRow.player_name || "Chiến Binh"),
      serverId: mp.safeInt(ownerRow.server_id, 1),
      rewards,
      message: `Đổi Giftcode ${code} thành công! Quà đã được cộng thẳng vào nhân vật ${ownerRow.player_name || playerId}.`,
    },
  };
}

// ---------------------------------------------------------------------------
// Forgot Password (Rate-limited, Multi-Cluster Safe, Dual Email-OTP / Verified Recovery)
// ---------------------------------------------------------------------------

const FORGOT_RATE_WINDOW_MS = 15 * 60_000;
const FORGOT_RATE_MAX = 6;
const _forgotRateBuckets = new Map();

function portalOtpMatches(code, salt, hash) {
  const actual = Buffer.from(sha256Hex(`${salt}:${code}`), "utf8");
  const expected = Buffer.from(String(hash || ""), "utf8");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export async function portalDeleteAccountSendOtp(conn, tok) {
  if (!isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hiệu lực!" } };
  }
  const { primaryRow } = resolveAccountMatches(conn, tok);
  if (!primaryRow) {
    return { status: 404, data: { ok: false, code: "ACCOUNT_NOT_ON_CLUSTER", error: "Tài khoản chưa tạo trên cụm máy chủ này!" } };
  }

  const accountId = String(primaryRow.account_id);
  const accountKey = String(primaryRow.account_key).trim().toLowerCase();
  const email = cleanStr(getAccountProfile(conn, accountId).email, 120).toLowerCase();
  if (!isValidEmailAddress(email)) {
    return { status: 400, data: { ok: false, error: "Tài khoản chưa có Email hợp lệ. Vui lòng liên hệ quản trị viên để được hỗ trợ!" } };
  }
  if (_deleteAccountInFlight.has(accountKey)) {
    return { status: 429, data: { ok: false, error: "Yêu cầu xóa tài khoản đang được xử lý!" } };
  }

  const scope = `acct:${accountId}`;
  const now = nowTs();
  const prev = mp.loadSharedState(conn, scope, "delete_account_otp", () => null);
  if (prev?.lastSentAt && now - Number(prev.lastSentAt) < 60) {
    return { status: 429, data: { ok: false, error: `Vui lòng đợi ${60 - (now - Number(prev.lastSentAt))} giây trước khi gửi lại mã OTP!` } };
  }
  const sameHour = prev?.hourWindowStart && now - Number(prev.hourWindowStart) < 3600;
  if (sameHour && Number(prev.hourCount || 0) >= 8) {
    return { status: 429, data: { ok: false, error: "Bạn đã gửi OTP xóa tài khoản quá nhiều lần trong 1 giờ!" } };
  }

  _deleteAccountInFlight.add(accountKey);
  try {
    const otpCode = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(12).toString("hex");
    const sent = await mailOtp.sendOtpEmail(conn, {
      toEmail: email, otpCode, purpose: "delete_account", account: accountKey,
    }).catch(() => null);
    if (!isPayTokenSessionValid(conn, tok)) {
      return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hiệu lực!" } };
    }

    const sentNow = nowTs();
    mp.saveSharedState(conn, scope, "delete_account_otp", {
      accountKey,
      email,
      salt,
      otpHash: sha256Hex(`${salt}:${otpCode}`),
      expireAt: sent?.ok ? sentNow + 300 : 0,
      lastSentAt: sentNow,
      hourWindowStart: sameHour ? Number(prev.hourWindowStart) : sentNow,
      hourCount: sameHour ? Number(prev.hourCount || 0) + 1 : 1,
      attempts: 0,
    });
    conn.commit();
    if (!sent?.ok) {
      return { status: 503, mutated: true, data: { ok: false, error: "Không thể gửi mã OTP xóa tài khoản tới Email hiện tại!" } };
    }
    return {
      status: 200,
      mutated: true,
      data: { ok: true, cooldown: 60, message: `Đã gửi mã OTP xóa tài khoản đến ${maskEmail(email)}.` },
    };
  } finally {
    _deleteAccountInFlight.delete(accountKey);
  }
}

export async function portalDeleteAccountConfirm(conn, tok, body, preparePlayers) {
  const password = cleanStr(body.password, 64);
  if (!password || body.confirmText !== "XOA") {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập mật khẩu hiện tại và gõ XOA để xác nhận!" } };
  }

  const proofStr = cleanStr(body.deleteProof, 600);
  const proof = proofStr ? vietqr.verifyScopedToken("delete_account_proof", proofStr) : null;
  const proofKey = String(proof?.accountKey || "").trim().toLowerCase();
  if (proofStr && !proofKey) {
    return { status: 400, data: { ok: false, error: "Xác nhận xóa tài khoản không hợp lệ hoặc đã hết hạn!" } };
  }
  if (!proof && !tok) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }

  const notFound = {
    status: 404,
    data: { ok: false, code: "ACCOUNT_NOT_ON_CLUSTER", error: "Tài khoản chưa tạo trên cụm máy chủ này!" },
  };
  if (!proof && isPortalAccountDeleted(conn, tok.accountId)) return notFound;
  const { primaryRow } = resolveAccountMatches(conn, proof ? { accountKey: proofKey } : tok);
  if (!primaryRow) return notFound;
  if (!proof && !isPayTokenSessionValid(conn, tok)) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hiệu lực!" } };
  }

  const accountId = String(primaryRow.account_id);
  const accountKey = String(primaryRow.account_key).trim().toLowerCase();
  if (_deleteAccountInFlight.has(accountKey)) {
    return { status: 429, data: { ok: false, error: "Yêu cầu xóa tài khoản đang được xử lý!" } };
  }

  _deleteAccountInFlight.add(accountKey);
  try {
    const accountSql = "SELECT account_key, pw_salt, pw_hash FROM accounts WHERE account_id = ? LIMIT 1";
    const row = conn.execute(accountSql, [accountId]).fetchone();
    if (!row) return notFound;
    if (!(await verifyPwAsync(password, row.pw_salt, row.pw_hash))) {
      return { status: 400, data: { ok: false, error: "Mật khẩu hiện tại không chính xác!" } };
    }
    const scope = `acct:${accountId}`;
    let st;
    if (!proof) {
      const otp = String(body.otp ?? "");
      if (!/^\d{6}$/.test(otp)) {
        return { status: 400, data: { ok: false, error: "Vui lòng nhập mã OTP gồm 6 chữ số!" } };
      }
      st = mp.loadSharedState(conn, scope, "delete_account_otp", () => null);
      const email = cleanStr(getAccountProfile(conn, accountId).email, 120).toLowerCase();
      if (!st || st.accountKey !== accountKey || st.email !== email ||
          Number(st.expireAt || 0) <= nowTs() || Number(st.attempts || 0) >= 5) {
        return { status: 400, data: { ok: false, error: "Mã OTP không còn hiệu lực. Vui lòng gửi mã mới!" } };
      }
      if (!portalOtpMatches(otp, st.salt, st.otpHash)) {
        st.attempts = Number(st.attempts || 0) + 1;
        mp.saveSharedState(conn, scope, "delete_account_otp", st);
        conn.commit();
        return {
          status: 400,
          mutated: true,
          data: { ok: false, error: `Mã OTP không chính xác! (Còn ${5 - st.attempts} lần thử)` },
        };
      }
    }

    const accountIds = conn.execute(
      "SELECT account_id FROM accounts WHERE account_key = ? COLLATE NOCASE",
      [accountKey]
    ).fetchall().map((r) => String(r.account_id));
    if (!accountIds.includes(accountId)) return notFound;
    const prepared = await preparePlayers(accountIds);
    if (!prepared) {
      return { status: 503, data: { ok: false, error: "Chưa thể tải đầy đủ nhân vật của tài khoản. Vui lòng thử lại sau!" } };
    }

    const current = conn.execute(accountSql, [accountId]).fetchone();
    const currentIds = conn.execute(
      "SELECT account_id FROM accounts WHERE account_key = ? COLLATE NOCASE",
      [accountKey]
    ).fetchall().map((r) => String(r.account_id));
    if (!current || current.account_key !== row.account_key || current.pw_salt !== row.pw_salt ||
        current.pw_hash !== row.pw_hash || currentIds.length !== accountIds.length ||
        currentIds.some((aid) => !accountIds.includes(aid)) ||
        (!proof && (!isPayTokenSessionValid(conn, tok) ||
          cleanStr(getAccountProfile(conn, accountId).email, 120).toLowerCase() !== st.email))) {
      return { status: 409, data: { ok: false, error: "Thông tin tài khoản đã thay đổi. Vui lòng xác nhận lại!" } };
    }
    if (nowTs() >= Number(proof ? proof.exp : st.expireAt)) {
      return { status: 400, data: { ok: false, error: "Mã xác nhận đã hết hạn. Vui lòng xác nhận lại!" } };
    }

    const deleteProof = proofStr || vietqr.signScopedToken("delete_account_proof", { accountKey }, 180);
    const deletedPlayerIds = [];
    const remove = () => {
      conn.execute("SAVEPOINT portal_delete_account");
      try {
        for (const [pid, aid] of prepared) {
          const owner = conn.execute("SELECT account_id FROM players WHERE player_id = ?", [pid]).fetchone();
          if (String(owner?.account_id || "") !== aid) {
            throw new Error("Player changed after account deletion preparation");
          }
        }
        for (const aid of accountIds) {
          const players = conn.execute("SELECT player_id FROM players WHERE account_id = ?", [aid]).fetchall();
          if (players.some((player) => prepared.get(String(player.player_id)) !== aid)) {
            throw new Error("Player appeared after account deletion preparation");
          }
          if (players.length) {
            const result = admin_engine.deletePlayerAdmin(conn, {
              player_id: players[0].player_id,
              delete_account: true,
              delete_all_account_chars: true,
            });
            if (!result.deleted_account) throw new Error("Account still has players");
            deletedPlayerIds.push(...result.deleted_players.map((player) => String(player.player_id)));
          } else {
            conn.execute("DELETE FROM accounts WHERE account_id = ?", [aid]);
          }
          conn.execute("DELETE FROM sessions WHERE account_id = ?", [aid]);
          conn.execute("DELETE FROM player_feature_state WHERE player_id = ?", [`acct:${aid}`]);
          mp.saveSharedState(conn, mp.GLOBAL_SCOPE, `portal_deleted_account:${aid}`, { deletedAt: nowTs() });
        }
        admin_engine.appendAuditLog(conn, {
          action: "portal.delete_account",
          category: "players",
          summary: `Xóa tài khoản ${accountId} và ${deletedPlayerIds.length} nhân vật`,
          detail: { accountIds, deletedPlayerIds },
        });
        conn.execute("RELEASE SAVEPOINT portal_delete_account");
      } catch (err) {
        conn.execute("ROLLBACK TO SAVEPOINT portal_delete_account");
        conn.execute("RELEASE SAVEPOINT portal_delete_account");
        throw err;
      }
    };
    if (typeof conn.withWriteCheckpoint === "function") conn.withWriteCheckpoint(remove);
    else remove();
    conn.commit();

    return {
      status: 200,
      mutated: true,
      deletedPlayerIds,
      data: {
        ok: true,
        message: "Đã xóa vĩnh viễn tài khoản và toàn bộ nhân vật trên cụm máy chủ này!",
        deleteProof,
        deletedCharacters: deletedPlayerIds.length,
      },
    };
  } finally {
    _deleteAccountInFlight.delete(accountKey);
  }
}

function checkForgotRateLimit(key) {
  const k = String(key || "").toLowerCase();
  const now = Date.now();
  if (_forgotRateBuckets.size > 500) {
    for (const [bk, tsArr] of _forgotRateBuckets.entries()) {
      const fresh = tsArr.filter((ts) => now - ts < FORGOT_RATE_WINDOW_MS);
      if (fresh.length === 0) _forgotRateBuckets.delete(bk);
      else _forgotRateBuckets.set(bk, fresh);
    }
    if (_forgotRateBuckets.size > 2000) {
      const firstKey = _forgotRateBuckets.keys().next().value;
      if (firstKey !== undefined) _forgotRateBuckets.delete(firstKey);
    }
  }
  const arr = (_forgotRateBuckets.get(k) || []).filter((ts) => now - ts < FORGOT_RATE_WINDOW_MS);
  if (arr.length >= FORGOT_RATE_MAX) {
    _forgotRateBuckets.set(k, arr);
    return false;
  }
  arr.push(now);
  _forgotRateBuckets.set(k, arr);
  return true;
}

function normalizePhoneDigits(phone) {
  let s = cleanStr(phone, 24).replace(/[^\d+]/g, "");
  if (s.startsWith("+84")) s = "0" + s.slice(3);
  else if (s.startsWith("84") && s.length >= 10) s = "0" + s.slice(2);
  return s;
}

function sha256Hex(v) {
  return crypto.createHash("sha256").update(String(v)).digest("hex");
}

function maskEmail(email) {
  const [user, dom] = String(email || "").split("@");
  if (!user || !dom) return "***";
  const head = user.slice(0, Math.min(2, user.length));
  return `${head}***@${dom}`;
}

async function trySendOtpEmail(conn, { toEmail, account, otpCode }) {
  try {
    const r = await mailOtp.sendOtpEmail(conn, { toEmail, otpCode, purpose: "reset", account });
    if (r && r.ok) return { sent: true, provider: r.provider || "mail" };
  } catch {}
  return { sent: false, provider: "" };
}

export async function portalForgotPasswordRequest(conn, body = {}, opts = {}) {
  const acc = cleanStr(body.account || body.username, 120).toLowerCase();
  const contactRaw = cleanStr(body.contact || body.email || body.phone, 120);
  const clientIp = cleanStr(opts.clientIp || "", 80);

  if (!acc) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập tên tài khoản hoặc Email cần khôi phục!" } };
  }
  if (!contactRaw) {
    return { status: 400, data: { ok: false, error: "Vui lòng nhập Email đã liên kết để nhận mã OTP!" } };
  }
  if (clientIp && !checkForgotRateLimit(`ip:${clientIp}`)) {
    return {
      status: 429,
      data: { ok: false, error: "Bạn thao tác quá nhiều lần. Vui lòng thử lại sau 15 phút!" },
    };
  }
  if (!checkForgotRateLimit(`acc:${acc}:${clientIp || "any"}`)) {
    return {
      status: 429,
      data: { ok: false, error: "Bạn thao tác quá nhiều lần. Vui lòng thử lại sau 15 phút!" },
    };
  }

  const row = findAccountByIdentifier(conn, acc, { allowLegacyKey: true });
  if (!row) {
    return {
      status: 200,
      data: {
        ok: true,
        mode: "email_otp",
        message: "Nếu tài khoản và Email khớp hồ sơ bảo mật, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn.",
      },
    };
  }

  const accountId = String(row.account_id);
  const profile = getAccountProfile(conn, accountId);
  const boundEmail = cleanStr(profile.email, 120).toLowerCase();
  const boundPhone = normalizePhoneDigits(profile.phone || row.phone || "");

  if (!boundEmail && !boundPhone) {
    return {
      status: 400,
      data: {
        ok: false,
        code: "NO_RECOVERY_CONTACT",
        error: "Tài khoản này chưa liên kết Email bảo mật. Vui lòng liên hệ Admin để được cấp lại mật khẩu!",
      },
    };
  }

  const inputEmail = contactRaw.toLowerCase();
  const inputPhone = normalizePhoneDigits(contactRaw);
  const emailMatched = Boolean(boundEmail && inputEmail === boundEmail);
  const phoneMatched = Boolean(boundPhone && inputPhone && inputPhone === boundPhone);

  if (!emailMatched && !phoneMatched) {
    return {
      status: 400,
      data: { ok: false, error: "Email hoặc Số Điện Thoại không khớp với thông tin đã liên kết của tài khoản!" },
    };
  }

  // Security: ALWAYS require verified Email OTP (never issue unverified browser reset tokens using public character names)
  if (!boundEmail) {
    return {
      status: 400,
      data: {
        ok: false,
        code: "EMAIL_REQUIRED_FOR_SELF_RESET",
        error: "Tài khoản chưa gắn Email nhận mã OTP (không hỗ trợ tự đặt lại mật khẩu chỉ bằng SĐT). Vui lòng liên hệ Admin để xác minh!",
      },
    };
  }

  const now = nowTs();
  const sessionVersion = getAccountSessionVersion(conn, accountId);
  const otpCode = String(crypto.randomInt(100000, 1000000));
  const mailRes = await trySendOtpEmail(conn, { toEmail: boundEmail, account: row.account_key, otpCode });
  if (mailRes.sent) {
    mp.saveSharedState(conn, `acct:${accountId}`, "pw_reset_otp", {
      mode: "email_otp",
      sessionVersion,
      codeHash: sha256Hex(`${accountId}:${otpCode}`),
      expireAt: now + 600,
      attempts: 0,
      used: false,
    });
    conn.commit();
    return {
      status: 200,
      mutated: true,
      data: {
        ok: true,
        mode: "email_otp",
        account: String(row.account_key),
        maskedContact: maskEmail(boundEmail),
        expiresInSec: 600,
        message: `Đã gửi mã xác nhận 6 số tới ${maskEmail(boundEmail)}. Vui lòng kiểm tra hộp thư (kể cả Spam)!`,
      },
    };
  }
  return {
    status: 503,
    data: {
      ok: false,
      error: "Không thể gửi Email OTP lúc này. Vui lòng thử lại sau ít phút hoặc liên hệ Admin!",
    },
  };
}

export async function portalForgotPasswordConfirm(conn, body = {}) {
  const acc = cleanStr(body.account || body.username, 120).toLowerCase();
  const code = cleanStr(body.code || body.otp, 16);
  const newPassword = cleanStr(body.newPassword || body.password, 64);

  if (!acc) {
    return { status: 400, data: { ok: false, error: "Thiếu tên tài khoản!" } };
  }
  if (!newPassword || newPassword.length < 6 || newPassword.length > 32) {
    return { status: 400, data: { ok: false, error: "Mật khẩu mới phải từ 6–32 ký tự!" } };
  }

  const invalidOtp = { status: 400, data: { ok: false, error: "Mã khôi phục không hợp lệ hoặc đã hết hạn!" } };
  if (!/^\d{6}$/.test(code)) return invalidOtp;

  const row = findAccountByIdentifier(conn, acc, { allowLegacyKey: true });
  if (!row) return invalidOtp;

  const accountId = String(row.account_id);
  const scope = `acct:${accountId}`;
  const isActive = (otp) =>
    otp && !otp.used && otp.mode === "email_otp" &&
    otp.sessionVersion === getAccountSessionVersion(conn, accountId) &&
    nowTs() <= Number(otp.expireAt || 0) && Number(otp.attempts || 0) < 5;
  const state = mp.loadSharedState(conn, scope, "pw_reset_otp", () => null);
  if (!isActive(state)) return invalidOtp;

  if (sha256Hex(`${accountId}:${code}`) !== state.codeHash) {
    state.attempts = Number(state.attempts || 0) + 1;
    mp.saveSharedState(conn, scope, "pw_reset_otp", state);
    conn.commit();
    return { ...invalidOtp, mutated: true };
  }

  const [newSalt, newHash] = await hashPwFastAsync(newPassword);
  const current = mp.loadSharedState(conn, scope, "pw_reset_otp", () => null);
  if (!isActive(current) || current.codeHash !== state.codeHash || current.expireAt !== state.expireAt) {
    return invalidOtp;
  }

  conn.execute("UPDATE accounts SET pw_salt = ?, pw_hash = ? WHERE account_id = ?", [
    newSalt,
    newHash,
    accountId,
  ]);
  mp.saveSharedState(conn, scope, "pw_reset_otp", {
    mode: current.mode,
    used: true,
    usedAt: nowTs(),
  });
  bumpAccountSessionVersion(conn, [accountId]);
  conn.commit();

  return {
    status: 200,
    mutated: true,
    data: {
      ok: true,
      account: String(row.account_key),
      message: "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.",
    },
  };
}
