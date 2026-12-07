/**
 * InuYasha Official Web Portal Backend API
 * Zero external dependencies — reuses existing SQLite/Turso, SDK auth,
 * Admin Engine (events, notices, giftcodes, rankings), and VietQR HMAC SSO.
 */

import {
  HERO_MODELS,
  EQUIP_MODELS,
  hashPwFastAsync,
  verifyPwAsync,
  nowTs,
} from "./runtime_env.js";
import { handleSdkRequest } from "./server_init_helpers.js";
import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import * as vietqr from "./vietqr_engine.js";

const OVERVIEW_CACHE_TTL_MS = 60_000;
const _overviewCache = new Map();

function cleanStr(v, maxLen = 128) {
  return String(v ?? "")
    .replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "")
    .trim()
    .slice(0, maxLen);
}

function parseDateTimeToSec(str) {
  const s = String(str || "").trim();
  if (!s) return 0;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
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
  const serverId = Math.max(0, mp.safeInt(opts.serverId, 0));
  const lbLimit = Math.max(1, Math.min(20, mp.safeInt(opts.limit, 10)));
  const cacheKey = `${serverId}:${lbLimit}:${version}`;
  const nowMs = Date.now();
  const hit = _overviewCache.get(cacheKey);
  if (hit && nowMs - hit.ts < OVERVIEW_CACHE_TTL_MS) {
    return hit.data;
  }

  const nowSec = nowTs();
  const rawServers = admin_engine.getAdminServers(conn) || [];
  const servers = rawServers.map((s) => {
    const maint = admin_engine.getServerMaintenanceInfo(conn, s.id);
    const statusNum = Number(s.status ?? 1);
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
      isHot: Boolean(s.isHot || statusNum === 3 || statusNum === 1),
      maintenance: Boolean(maint?.maintenance),
      maintenanceMsg: maint?.maintenance ? String(maint.message || "Máy chủ đang bảo trì") : "",
      apiUrl: String(s.apiUrl || s.url || ""),
    };
  });

  // Real players count + leaderboards (single lightweight query)
  const serverNameMap = new Map(servers.map((s) => [s.id, s.name]));
  const rows = conn
    .execute(
      serverId > 0
        ? "SELECT player_id, player_name, server_id, lv, vip, fap, last_login_time FROM players WHERE server_id = ?"
        : "SELECT player_id, player_name, server_id, lv, vip, fap, last_login_time FROM players",
      serverId > 0 ? [serverId] : []
    )
    .fetchall();

  const realPlayers = [];
  let activeRecent = 0;
  const recentCutoff = nowSec - 1800; // active in last 30 mins
  for (const r of rows) {
    const pid = String(r.player_id || "");
    if (!pid || mp.isBotPlayerId(pid)) continue;
    const pname = String(r.player_name || "").trim();
    if (!pname) continue;
    const lastLogin = mp.safeInt(r.last_login_time, 0);
    if (lastLogin >= recentCutoff) activeRecent += 1;
    const sid = mp.safeInt(r.server_id, 1);
    realPlayers.push({
      playerId: pid,
      playerName: pname,
      serverId: sid,
      serverName: serverNameMap.get(sid) || `S${sid}`,
      lv: mp.safeInt(r.lv, 1),
      vip: mp.safeInt(r.vip, 0),
      fap: mp.safeInt(r.fap, 0),
    });
  }

  const byFap = realPlayers
    .slice()
    .sort((a, b) => (b.fap - a.fap) || (b.lv - a.lv) || (b.vip - a.vip))
    .slice(0, lbLimit)
    .map((p, idx) => ({ rank: idx + 1, ...p }));

  const byLv = realPlayers
    .slice()
    .sort((a, b) => (b.lv - a.lv) || (b.fap - a.fap) || (b.vip - a.vip))
    .slice(0, lbLimit)
    .map((p, idx) => ({ rank: idx + 1, ...p }));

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

  // Notices (latest 10)
  const rawNotices = admin_engine.getAdminNotices(conn) || [];
  const notices = rawNotices.slice(0, 10).map((n, idx) => ({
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
      totalPlayers: realPlayers.length,
      activeRecent,
      totalServers: servers.length,
    },
    servers,
    events: events.slice(0, 12),
    notices,
    leaderboard: {
      fap: byFap,
      lv: byLv,
    },
  };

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
  return {
    accountId: aid,
    account: String(row?.account_key || ""),
    email: String(extra?.email || ""),
    phone: String(row?.phone || extra?.phone || ""),
    createdAt: mp.safeInt(row?.created_at, 0),
    lastLoginAt: mp.safeInt(row?.last_login_at, 0),
    updatedAt: mp.safeInt(extra?.updatedAt, 0),
  };
}

export function listAccountCharacters(conn, accountId) {
  const aid = String(accountId || "").trim();
  if (!aid) return [];
  const servers = admin_engine.getAdminServers(conn) || [];
  const serverNameMap = new Map(servers.map((s) => [mp.safeInt(s.id, 1), String(s.name || `S${s.id}`)]));
  const players = conn
    .execute(
      `SELECT player_id, player_name, server_id, lv, vip, fap, diamond, gold, head_image_id, last_login_time
         FROM players
        WHERE account_id = ?
        ORDER BY server_id ASC, lv DESC`,
      [aid]
    )
    .fetchall();

  return players.map((p) => {
    const pid = String(p.player_id);
    const sid = mp.safeInt(p.server_id, 1);
    const cs = mp.loadSharedState(conn, pid, "player_charge_events", () => ({
      FirstUsedProducts: [],
      VipEXP: 0,
    }));
    const mc = mp.loadSharedState(conn, pid, "event_card", () => ({ Cards: {} }));
    return {
      playerId: pid,
      playerName: String(p.player_name || "Chiến Binh"),
      serverId: sid,
      serverName: serverNameMap.get(sid) || `S${sid}`,
      lv: mp.safeInt(p.lv, 1),
      vip: mp.safeInt(p.vip, 0),
      vipExp: mp.safeInt(cs?.VipEXP, 0),
      fap: mp.safeInt(p.fap, 0),
      diamond: mp.safeInt(p.diamond, 0),
      gold: mp.safeInt(p.gold, 0),
      headImageId: mp.safeInt(p.head_image_id, 12011004),
      lastLoginTime: mp.safeInt(p.last_login_time, 0),
      firstUsedProducts: Array.isArray(cs?.FirstUsedProducts) ? cs.FirstUsedProducts : [],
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
  const s = cleanStr(phone, 24).replace(/[\s.-]/g, "");
  if (!/^(\+?84|0)\d{8,10}$/.test(s)) {
    return { ok: false, error: "Số điện thoại không hợp lệ (ví dụ: 09xxxxxxxx)!" };
  }
  return { ok: true, value: s };
}

export async function portalRegister(reqDb, body = {}) {
  const acc = cleanStr(body.account || body.username, 32).toLowerCase();
  const pwd = cleanStr(body.password || body.pwd, 64);
  if (!acc || acc.length < 4 || acc.length > 24 || !/^[a-z0-9_.-]+$/.test(acc)) {
    return {
      status: 400,
      data: {
        ok: false,
        error: "Tên tài khoản phải từ 4–24 ký tự (chỉ gồm chữ cái, số, _, ., -).",
      },
    };
  }
  if (!pwd || pwd.length < 6 || pwd.length > 32) {
    return {
      status: 400,
      data: { ok: false, error: "Mật khẩu phải từ 6–32 ký tự!" },
    };
  }
  const emailCheck = validateEmail(body.email);
  if (!emailCheck.ok) return { status: 400, data: { ok: false, error: emailCheck.error } };
  const phoneCheck = validatePhone(body.phone);
  if (!phoneCheck.ok) return { status: 400, data: { ok: false, error: phoneCheck.error } };

  const regRes = await handleSdkRequest(
    reqDb.dbManager,
    "register",
    { account: acc, pwd, phone: phoneCheck.value },
    ""
  );
  const d = regRes?.data || {};
  if (d?.State !== 1 || !d?.Result?.UserID) {
    let msg = d?.Message || "Đăng ký thất bại!";
    if (d?.State === -1110006) msg = "Tên tài khoản này đã có người sử dụng!";
    return { status: 400, data: { ok: false, error: msg } };
  }

  const accountId = String(d.Result.UserID);
  if (emailCheck.value || phoneCheck.value) {
    mp.saveSharedState(reqDb.conn, `acct:${accountId}`, "portal_profile", {
      email: emailCheck.value,
      phone: phoneCheck.value,
      updatedAt: nowTs(),
    });
  }
  const profile = getAccountProfile(reqDb.conn, accountId);
  const payToken = vietqr.signPayToken({ accountId, accountKey: acc });
  const payConfig = vietqr.getPublicPaymentConfig(reqDb.conn);
  return {
    status: 200,
    mutated: true,
    data: {
      ok: true,
      accountId,
      account: acc,
      profile,
      payToken,
      characters: [],
      config: payConfig,
    },
  };
}

export async function portalLogin(reqDb, body = {}) {
  const acc = cleanStr(body.account || body.username, 32);
  const pwd = cleanStr(body.password || body.pwd, 64);
  if (!acc || !pwd) {
    return {
      status: 400,
      data: { ok: false, error: "Vui lòng nhập đầy đủ tài khoản và mật khẩu!" },
    };
  }

  const loginRes = await handleSdkRequest(reqDb.dbManager, "login", { account: acc, pwd }, "");
  const d = loginRes?.data || {};
  if (d?.State !== 1 || !d?.Result?.UserID) {
    let msg = "Sai tài khoản hoặc mật khẩu!";
    if (d?.State === -1110001) msg = "Tài khoản chưa tồn tại trên máy chủ này!";
    return { status: 401, data: { ok: false, error: msg } };
  }

  const accountId = String(d.Result.UserID);
  const profile = getAccountProfile(reqDb.conn, accountId);
  const characters = listAccountCharacters(reqDb.conn, accountId);
  const payToken = vietqr.signPayToken({ accountId, accountKey: profile.account || acc.toLowerCase() });
  const payConfig = vietqr.getPublicPaymentConfig(reqDb.conn);

  return {
    status: 200,
    data: {
      ok: true,
      accountId,
      account: profile.account || acc,
      profile,
      payToken,
      characters,
      config: payConfig,
    },
  };
}

export function portalGetMe(conn, tok) {
  if (!tok || !tok.accountId) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  const profile = getAccountProfile(conn, tok.accountId);
  if (!profile.account) {
    return { status: 404, data: { ok: false, error: "Không tìm thấy tài khoản!" } };
  }
  const characters = listAccountCharacters(conn, tok.accountId);
  const payConfig = vietqr.getPublicPaymentConfig(conn);
  return {
    status: 200,
    data: {
      ok: true,
      accountId: profile.accountId,
      account: profile.account,
      profile,
      characters,
      config: payConfig,
    },
  };
}

export async function portalChangePassword(conn, tok, body = {}) {
  if (!tok || !tok.accountId) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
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

  const row = conn
    .execute("SELECT account_id, account_key, pw_salt, pw_hash FROM accounts WHERE account_id = ? LIMIT 1", [
      String(tok.accountId),
    ])
    .fetchone();
  if (!row) {
    return { status: 404, data: { ok: false, error: "Không tìm thấy tài khoản!" } };
  }

  const validOld = await verifyPwAsync(oldPassword, row.pw_salt, row.pw_hash);
  if (!validOld) {
    return { status: 400, data: { ok: false, error: "Mật khẩu hiện tại không chính xác!" } };
  }

  const [newSalt, newHash] = await hashPwFastAsync(newPassword);
  conn.execute("UPDATE accounts SET pw_salt = ?, pw_hash = ? WHERE account_id = ?", [
    newSalt,
    newHash,
    String(tok.accountId),
  ]);
  conn.commit();
  return {
    status: 200,
    mutated: true,
    data: { ok: true, message: "Đổi mật khẩu thành công!" },
  };
}

export function portalUpdateProfile(conn, tok, body = {}) {
  if (!tok || !tok.accountId) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
  }
  const row = conn
    .execute("SELECT account_id, phone FROM accounts WHERE account_id = ? LIMIT 1", [String(tok.accountId)])
    .fetchone();
  if (!row) {
    return { status: 404, data: { ok: false, error: "Không tìm thấy tài khoản!" } };
  }

  const current = getAccountProfile(conn, tok.accountId);
  const nextEmailRaw = body.email !== undefined ? body.email : current.email;
  const nextPhoneRaw = body.phone !== undefined ? body.phone : current.phone;

  const emailCheck = validateEmail(nextEmailRaw);
  if (!emailCheck.ok) return { status: 400, data: { ok: false, error: emailCheck.error } };
  const phoneCheck = validatePhone(nextPhoneRaw);
  if (!phoneCheck.ok) return { status: 400, data: { ok: false, error: phoneCheck.error } };

  conn.execute("UPDATE accounts SET phone = ? WHERE account_id = ?", [phoneCheck.value, String(tok.accountId)]);
  mp.saveSharedState(conn, `acct:${tok.accountId}`, "portal_profile", {
    email: emailCheck.value,
    phone: phoneCheck.value,
    updatedAt: nowTs(),
  });
  conn.commit();

  return {
    status: 200,
    mutated: true,
    data: {
      ok: true,
      message: "Cập nhật thông tin bảo mật thành công!",
      profile: getAccountProfile(conn, tok.accountId),
    },
  };
}

export function portalRedeemGiftcode(conn, tok, body = {}) {
  if (!tok || !tok.accountId) {
    return { status: 401, data: { ok: false, error: "Phiên đăng nhập đã hết hạn!" } };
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
  if (!ownerRow || String(ownerRow.account_id) !== String(tok.accountId)) {
    return { status: 403, data: { ok: false, error: "Nhân vật không thuộc tài khoản đang đăng nhập!" } };
  }

  const res = admin_engine.redeemGiftCode(conn, playerId, code, { HERO_MODELS, EQUIP_MODELS });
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
      title: String(res.giftcode?.title || code),
      playerName: String(ownerRow.player_name || "Chiến Binh"),
      serverId: mp.safeInt(ownerRow.server_id, 1),
      rewards,
      message: `Đổi Giftcode ${code} thành công! Quà đã được cộng thẳng vào nhân vật ${ownerRow.player_name || playerId}.`,
    },
  };
}
