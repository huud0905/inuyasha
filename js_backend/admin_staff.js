// Tài khoản quản trị phụ (đăng nhập bằng tài khoản/mật khẩu, quyền hạn giới hạn).
// Admin token (ADMIN_SECRET) vẫn là quyền cao nhất. Tài khoản phụ dùng token ký HMAC bằng chính ADMIN_SECRET,
// gửi qua header X-Admin-Key dạng "staff.<payload>.<chữ ký>" nên toàn bộ client admin cũ chạy không cần đổi.
import crypto from "node:crypto";
import * as mp from "./multiplayer_store.js";

const FEATURE = "admin_staff";
const TOKEN_PREFIX = "staff.";
const TOKEN_TTL_SEC = 12 * 3600;
const MAX_ACCOUNTS = 50;

// Các tab admin mà tài khoản phụ có thể được cấp. Tab "servers" và "system" chỉ dành cho Admin token.
export const STAFF_TABS = {
  overview: { label: "Tổng Quan" },
  "player-stats": { label: "Số Liệu Người Chơi (có doanh thu)" },
  events: { label: "Sự Kiện" },
  eventrewards: { label: "Quà Sự Kiện / Đua Top" },
  rewards: { label: "Thư & Phát Quà" },
  giftcodes: { label: "Giftcode" },
  notices: { label: "Thông Báo & Loa" },
  modules: { label: "Bật/Tắt Tính Năng" },
  players: { label: "Người Chơi" },
  "guilds-rank": { label: "Công Hội & Bảng Xếp Hạng" },
  charges: { label: "Nạp & Doanh Thu" },
  "audit-backup": { label: "Nhật Ký Quản Trị & Sao Lưu (chỉ xem)" },
  "acc-history": { label: "Lịch Sử Acc" },
  "error-log": { label: "Nhật Ký Lỗi" },
  "db-inspector": { label: "Soi Database" },
};

// Route (sub của /api/admin/) được phép theo từng tab. Mục không có ở đây (server-reset, system, servers, host, ai, mail-config,
// payment-config, restart, turso, snapshot, backup/import, audit/clear, qa-accounts POST, staff...) chỉ Admin token dùng được.
const TAB_ROUTES = {
  overview: [["GET", "metrics"], ["GET", "chat/history"]],
  "player-stats": [["GET", "player-stats"], ["GET", "invites"]],
  events: [["*", "events"], ["*", "events/copy"], ["*", "events/restore-use"], ["*", "events/phase-rewards"], ["GET", "catalog"]],
  eventrewards: [["*", "events/rewards"], ["*", "events/rewards/copy"], ["*", "events/phase-rewards"], ["*", "events/toprank"],
    ["*", "events/restore-use"], ["*", "events/copy"], ["GET", "catalog"]],
  rewards: [["POST", "reward/preview"], ["POST", "reward/send"], ["POST", "reward/delete"], ["POST", "email/send"], ["GET", "catalog"], ["GET", "players"]],
  giftcodes: [["*", "giftcodes"], ["POST", "giftcodes/reset-usage"], ["GET", "catalog"]],
  notices: [["*", "notices"], ["POST", "broadcast"], ["GET", "chat/history"], ["POST", "chat/clear"], ["*", "chat/moderation"],
    ["POST", "chat/mute"], ["POST", "chat/unmute"]],
  modules: [["*", "modules"]],
  players: [["GET", "players"], ["GET", "player/summary"], ["POST", "player/reset-password"], ["POST", "player/change-email"],
    ["POST", "player/update"], ["POST", "player/vip"], ["POST", "player/ban"], ["POST", "player/clear-intro"], ["POST", "player/delete"], ["POST", "player/delete-batch"],
    ["GET", "accounts/keys"], ["POST", "accounts/sync-keys"], ["GET", "catalog"]],
  "guilds-rank": [["GET", "guilds"], ["POST", "guild/rename"], ["POST", "guild/disband"], ["GET", "rankings"], ["POST", "rankings/reward"],
    ["*", "events/toprank"], ["GET", "catalog"]],
  charges: [["GET", "charges"], ["GET", "charges/sales"], ["POST", "charges/reconcile"], ["POST", "charges/revoke"], ["POST", "charges/month-cards"], ["POST", "charges/delete"]],
  "audit-backup": [["GET", "audit"], ["GET", "backup/export"], ["GET", "qa-accounts"]],
  "acc-history": [["GET", "history"], ["GET", "resource-ledger"], ["GET", "refund-ledger"], ["GET", "access-log"], ["GET", "linked-accounts"]],
  "error-log": [["GET", "error-log"], ["POST", "error-log/seen"]],
  "db-inspector": [["GET", "db-inspector"]],
};

// Luôn được phép với mọi tài khoản phụ (giao diện cần để tải trang).
const ALWAYS = [["GET", "dashboard"], ["GET", "staff/me"]];

function loadState(conn) {
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, () => ({ accounts: [] }));
  return { accounts: Array.isArray(st?.accounts) ? st.accounts : [] };
}
function saveState(conn, st) {
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, st);
}

function normUsername(u) {
  return String(u || "").trim().toLowerCase();
}
function validateUsername(u) {
  if (!/^[a-z0-9._-]{3,32}$/.test(u)) throw new Error("Tên đăng nhập 3–32 ký tự: chữ thường, số, . _ -");
}
function validatePassword(p) {
  if (typeof p !== "string" || p.length < 8 || p.length > 128) throw new Error("Mật khẩu phải từ 8 đến 128 ký tự");
}

function hashPassword(password, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), Buffer.from(salt, "hex"), 32).toString("hex");
  return { salt, hash };
}
function safeEqualHex(a, b) {
  const ba = Buffer.from(String(a), "hex");
  const bb = Buffer.from(String(b), "hex");
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

function sanitizePerms(perms) {
  const tabs = [];
  for (const t of Array.isArray(perms?.tabs) ? perms.tabs : []) {
    if (Object.prototype.hasOwnProperty.call(STAFF_TABS, t) && !tabs.includes(t)) tabs.push(t);
  }
  return { tabs, rewardTestOnly: perms?.rewardTestOnly !== false };
}

function publicAccount(a) {
  return {
    username: a.username,
    note: a.note || "",
    enabled: a.enabled !== false,
    createdAt: a.createdAt || 0,
    lastLoginAt: a.lastLoginAt || 0,
    perms: sanitizePerms(a.perms),
  };
}

// ---- Quản lý (chỉ Admin token) ----
export function listStaff(conn) {
  return {
    accounts: loadState(conn).accounts.map(publicAccount),
    tabs: Object.entries(STAFF_TABS).map(([id, v]) => ({ id, label: v.label })),
  };
}

export function manageStaff(conn, body) {
  const action = String(body?.action || "");
  const st = loadState(conn);
  const username = normUsername(body?.username);
  const now = Math.floor(Date.now() / 1000);
  const find = () => st.accounts.find((a) => a.username === username);

  if (action === "create") {
    validateUsername(username);
    validatePassword(body?.password);
    if (find()) throw new Error("Tên đăng nhập đã tồn tại");
    if (st.accounts.length >= MAX_ACCOUNTS) throw new Error("Đã đạt số tài khoản tối đa");
    const { salt, hash } = hashPassword(body.password);
    st.accounts.push({
      username, salt, hash, note: String(body.note || "").slice(0, 120), enabled: true, createdAt: now, revokedBefore: 0,
      perms: sanitizePerms(body.perms),
    });
  } else if (action === "update") {
    const acc = find();
    if (!acc) throw new Error("Không tìm thấy tài khoản");
    if (body.perms !== undefined) acc.perms = sanitizePerms(body.perms);
    if (body.note !== undefined) acc.note = String(body.note || "").slice(0, 120);
    if (body.enabled !== undefined) {
      acc.enabled = Boolean(body.enabled);
      if (!acc.enabled) acc.revokedBefore = Date.now();
    }
    if (body.password) {
      validatePassword(body.password);
      const { salt, hash } = hashPassword(body.password);
      acc.salt = salt;
      acc.hash = hash;
      acc.revokedBefore = Date.now();
    }
  } else if (action === "delete") {
    const idx = st.accounts.findIndex((a) => a.username === username);
    if (idx < 0) throw new Error("Không tìm thấy tài khoản");
    st.accounts.splice(idx, 1);
  } else if (action === "revoke") {
    const acc = find();
    if (!acc) throw new Error("Không tìm thấy tài khoản");
    acc.revokedBefore = Date.now();
  } else if (action === "export") {
    return { accounts: st.accounts.map((a) => ({ ...a })), exported: st.accounts.length };
  } else if (action === "import") {
    const incoming = Array.isArray(body?.accounts) ? body.accounts : [];
    let added = 0;
    let updated = 0;
    for (const a of incoming) {
      if (!a || typeof a !== "object") continue;
      const u = normUsername(a.username);
      if (!u || typeof a.salt !== "string" || !a.salt || typeof a.hash !== "string" || !a.hash) continue;
      const existing = st.accounts.find((x) => x.username === u);
      const nextPerms = sanitizePerms(a.perms);
      const nextNote = String(a.note || "").slice(0, 120);
      const nextEnabled = a.enabled !== false;
      const nextRevoked = Math.max(0, Number(a.revokedBefore) || 0);
      if (existing) {
        existing.salt = a.salt;
        existing.hash = a.hash;
        existing.perms = nextPerms;
        existing.note = nextNote;
        existing.enabled = nextEnabled;
        existing.revokedBefore = Math.max(Number(existing.revokedBefore) || 0, nextRevoked);
        if (!existing.createdAt) existing.createdAt = Number(a.createdAt) || now;
        updated += 1;
      } else {
        if (st.accounts.length >= MAX_ACCOUNTS) continue;
        st.accounts.push({
          username: u,
          salt: a.salt,
          hash: a.hash,
          note: nextNote,
          enabled: nextEnabled,
          createdAt: Number(a.createdAt) || now,
          revokedBefore: nextRevoked,
          perms: nextPerms,
        });
        added += 1;
      }
    }
    saveState(conn, st);
    return { accounts: st.accounts.map(publicAccount), added, updated };
  } else {
    throw new Error("Hành động không hợp lệ");
  }
  saveState(conn, st);
  return { accounts: st.accounts.map(publicAccount) };
}

// ---- Đăng nhập / xác thực ----
function sign(payloadB64, secret) {
  return crypto.createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

const failMap = new Map(); // key -> {count, until}
const failByUser = new Map(); // username -> {count, until}

function throttleKey(ip, username) {
  return `${ip}|${username}`;
}
function trimFailMap(map) {
  const now = Date.now();
  for (const [key, entry] of map) {
    if (entry.until > 0 && ((entry.until <= now && entry.count === 0) || entry.until < now)) {
      map.delete(key);
    }
  }
  while (map.size > 500) {
    map.delete(map.keys().next().value);
  }
}
export function loginStaff(conn, { username, password, ip = "" }, secret) {
  const u = normUsername(username);
  const key = throttleKey(ip, u);
  const timestamp = Date.now();
  const f = failMap.get(key);
  const userF = failByUser.get(u);
  const locked = [f, userF].find((entry) => entry && entry.until > timestamp);
  if (locked) {
    const phut = Math.max(1, Math.ceil((locked.until - timestamp) / 60000));
    throw new Error(`Đăng nhập sai quá nhiều lần, hãy chờ khoảng ${phut} phút rồi thử lại`);
  }
  const st = loadState(conn);
  const acc = st.accounts.find((a) => a.username === u);
  let ok = false;
  if (acc && acc.enabled !== false && typeof password === "string") {
    try {
      ok = safeEqualHex(hashPassword(password, acc.salt).hash, acc.hash);
    } catch {
      ok = false;
    }
  } else {
    // Làm tương đương thời gian để không lộ tài khoản nào tồn tại
    try { hashPassword(String(password || ""), "00".repeat(16)); } catch {}
  }
  if (!ok) {
    const failureNow = Date.now();
    const cur = failMap.get(key) || { count: 0, until: 0 };
    if (cur.until > 0 && cur.until <= failureNow) cur.until = 0;
    cur.count += 1;
    if (cur.count >= 5) { cur.until = failureNow + 5 * 60 * 1000; cur.count = 0; }
    failMap.set(key, cur);
    const userCur = failByUser.get(u) || { count: 0, until: 0 };
    if (userCur.until > 0 && userCur.until <= failureNow) userCur.until = 0;
    userCur.count += 1;
    if (userCur.count >= 10) { userCur.until = failureNow + 5 * 60 * 1000; userCur.count = 0; }
    failByUser.set(u, userCur);
    trimFailMap(failMap);
    trimFailMap(failByUser);
    throw new Error("Sai tên đăng nhập hoặc mật khẩu");
  }
  failMap.delete(key);
  failByUser.delete(u);
  const now = Math.floor(Date.now() / 1000);
  acc.lastLoginAt = now;
  saveState(conn, st);
  const payload = Buffer.from(JSON.stringify({ u: acc.username, iat: Date.now(), exp: now + TOKEN_TTL_SEC })).toString("base64url");
  return {
    token: `${TOKEN_PREFIX}${payload}.${sign(payload, secret)}`,
    username: acc.username,
    perms: sanitizePerms(acc.perms),
    expiresAt: now + TOKEN_TTL_SEC,
  };
}

export function isStaffToken(key) {
  return String(key || "").startsWith(TOKEN_PREFIX);
}

// Trả về tài khoản (còn hiệu lực) hoặc null
export function verifyStaffToken(conn, token, secret) {
  try {
    const raw = String(token || "").slice(TOKEN_PREFIX.length);
    const dot = raw.lastIndexOf(".");
    if (dot < 0) return null;
    const payloadB64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expect = sign(payloadB64, secret);
    if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
    const p = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    const now = Math.floor(Date.now() / 1000);
    if (!p?.u || !(p.exp > now)) return null;
    const acc = loadState(conn).accounts.find((a) => a.username === p.u);
    if (!acc || acc.enabled === false) return null;
    if (Number(acc.revokedBefore || 0) >= Number(p.iat || 0)) return null;
    return { username: acc.username, perms: sanitizePerms(acc.perms) };
  } catch {
    return null;
  }
}

// ---- Phân quyền ----
function routeMatches(list, sub, method) {
  return list.some(([m, s]) => s === sub && (m === "*" || m === method));
}

export function staffRouteAllowed(staff, sub, method) {
  const m = String(method || "GET").toUpperCase();
  if (routeMatches(ALWAYS, sub, m)) return true;
  for (const tab of staff.perms.tabs) {
    if (routeMatches(TAB_ROUTES[tab] || [], sub, m)) return true;
  }
  return false;
}

function isQa(pid) {
  return mp.isQaPlayerId(String(pid || "").trim());
}

// Kiểm tra sâu theo nội dung. Trả về chuỗi lỗi hoặc "" nếu hợp lệ.
export function staffBodyCheck(staff, sub, method, body) {
  if (!staff.perms.rewardTestOnly) return "";
  if (sub === "reward/send" || sub === "reward/preview" || sub === "email/send") {
    const target = String(body?.target || "").trim();
    if (!target || !isQa(target)) {
      return "Tài khoản này chỉ được gửi cho tài khoản test (QA) đã cấu hình ở tab Nhật Ký & Backup, không gửi người chơi thật / toàn máy chủ.";
    }
  }
  if (sub === "reward/delete") {
    return "Tài khoản giới hạn không được xóa chiến dịch phát quà toàn máy chủ.";
  }
  return "";
}

// Lọc dữ liệu trả về cho tài khoản phụ (không lộ danh sách người chơi thật khi không cần)
export function staffSanitizeResponse(staff, sub, method, data) {
  if (!data || typeof data !== "object") return data;
  const tabs = new Set(staff.perms.tabs);
  const fullPlayers = tabs.has("players") || (tabs.has("rewards") && !staff.perms.rewardTestOnly);
  const filterPlayers = (arr) => {
    if (!Array.isArray(arr)) return arr;
    if (fullPlayers) return arr;
    if (tabs.has("rewards")) return arr.filter((p) => isQa(p?.player_id ?? p?.playerId));
    return [];
  };
  if (sub === "players" && method === "GET") return { ...data, players: filterPlayers(data.players) };
  if (sub === "dashboard" && method === "GET" && data.data && typeof data.data === "object") {
    const d = { ...data.data, players: filterPlayers(data.data.players) };
    if (!tabs.has("overview") && !tabs.has("notices")) d.chatHistory = [];
    // Chỉ trả phần dữ liệu thuộc các tab được cấp
    if (!tabs.has("charges")) { d.chargeOrders = []; d.chargeSummary = {}; }
    if (!tabs.has("audit-backup")) d.auditLogs = [];
    if (!tabs.has("giftcodes")) d.giftcodes = [];
    if (!tabs.has("guilds-rank")) d.guilds = [];
    if (!tabs.has("notices")) { d.notices = []; d.chatModeration = { muted: {} }; }
    if (!tabs.has("rewards")) d.campaigns = [];
    if (!tabs.has("events") && !tabs.has("eventrewards")) { d.events = []; d.activeTimedActivityOpenInfo = {}; }
    return { ...data, data: d };
  }
  return data;
}
