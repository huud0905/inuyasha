import crypto from "node:crypto";
import * as mp from "./multiplayer_store.js";
import * as accessLog from "./access_log.js";
import { ok, err, load_feature_state, save_feature_state, parse_resource_str_to_reward, check_bag_capacity_for_rewards, grant_reward_list, hydrate_reward_groups } from "./rpc_common.js";
import { rewardTable } from "./event_rewards.js";
import { vnDay } from "./login_event.js";
import { paidTotalVndInWindow } from "./first_charge.js";

export const INVITE_MODULE = 2708;
export const MAX_FRIENDS = 30; // mỗi tài khoản, gộp cả ba máy chủ
const MAX_SAME_NET = 2;
const NEW_HOURS = 24;
const SETTLE = 3600; // hai máy chủ duyệt cùng lúc có thể dư bạn, trong giờ đầu còn trả lại chỗ
const NEW_MAX_LV = 40;
const SCOPE = "__invite__";
const GONE = 10; // nhân vật đã xoá, chỉ còn giữ dấu
const CROSS = 11; // người mời đã nhập mã của mình trước, hai người không nhập mã của nhau được
const DAY_START_WAIT = 180; // người vừa thoát còn hiện online khoảng hai phút, nên ba phút đầu ngày chưa ghi

// Đợt Mời Bạn: 0h 29/12/2026 đến hết 31/1/2027 giờ Việt Nam
export const INVITE_FROM = Number(process.env.INU_INVITE_FROM) || Math.floor(Date.parse("2026-12-29T00:00:00+07:00") / 1000);
export const INVITE_TO = Number(process.env.INU_INVITE_TO) || Math.floor(Date.parse("2027-02-01T00:00:00+07:00") / 1000);

// Kiểm tra đang trong đợt Mời Bạn
export function inviteOn(now = Math.floor(Date.now() / 1000)) {
  return now >= INVITE_FROM && now < INVITE_TO;
}

// Lấy chuỗi ngày/tháng/năm giờ VN không có số 0 ở đầu
function vnDate(sec) {
  const d = new Date((sec + 25200) * 1000);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}
export const REASONS = {
  2: "Không tìm thấy người mời",
  3: "Trùng tài khoản với người mời",
  4: "Trùng máy với người mời",
  5: "Người mời đã đủ bạn",
  6: "Quá nhiều bạn chung một mạng",
  7: "Máy này đã có người chơi khác",
  8: "Tài khoản này đã chơi từ trước, không phải người mới",
  9: "Tài khoản này đã nhập mã ở nhân vật khác",
  11: "Người này đã nhập mã của bạn rồi"
};

// Trả về mã mời từ playerId
export function codeOf(playerId) {
  const s = String(playerId);
  if (s.length !== 15) return "";
  const server = Number(s.slice(0, 3));
  if (isNaN(server) || server > 9) return "";
  const num = Number(s.slice(3));
  if (isNaN(num)) return "";
  const body = String(server) + String(num).padStart(3, "0");
  const check = String((Number(body) * 37) % 97).padStart(2, "0");
  return body + check;
}

// Phân tích mã mời
export function parseCode(text) {
  if (typeof text !== "string" && typeof text !== "number") return null;
  const textStr = String(text ?? "");
  if (textStr.startsWith("0")) return null;
  const digits = textStr.replace(/\D/g, "");
  if (digits.length < 6 || digits.length > 14) return null;
  const checkStr = digits.slice(-2);
  const body = digits.slice(0, -2);
  const numBody = Number(body);
  if (isNaN(numBody)) return null;
  const expectedCheck = String((numBody * 37) % 97).padStart(2, "0");
  if (checkStr !== expectedCheck) return null;

  const server = Number(body[0]);
  const restNum = Number(body.slice(1));
  if (isNaN(server) || isNaN(restNum)) return null;
  const playerId = String(server).padStart(3, "0") + String(restNum).padStart(12, "0");
  return { server, playerId };
}

// Lấy số server từ playerId
export function serverOf(playerId) {
  const s = String(playerId);
  if (s.length !== 15) return 0;
  const n = Number(s.slice(0, 3));
  return isNaN(n) ? 0 : n;
}

// Hàm băm dữ liệu vết
function hash(kind, value) {
  if (!value) return "";
  const h = crypto.createHash("sha256").update(`inu-invite:${kind}:${value}`).digest("hex");
  return h.slice(0, 16);
}

// Một hộp thư viết được nhiều kiểu: phần sau dấu + bị bỏ qua, Gmail bỏ qua cả dấu chấm. Quy về một kiểu để không lập nhiều tài khoản từ một hộp thư
function mailbox(key) {
  const s = String(key || "").trim().toLowerCase();
  const at = s.lastIndexOf("@");
  if (at <= 0) return s;
  let name = s.slice(0, at);
  const host = s.slice(at + 1);
  const plus = name.indexOf("+");
  if (plus >= 0) name = name.slice(0, plus);
  const realHost = host === "googlemail.com" ? "gmail.com" : host;
  if (realHost === "gmail.com") name = name.replace(/\./g, "");
  if (!name) return s;
  return `${name}@${realHost}`;
}

// Hai dấu vết có phải cùng một tài khoản không (u dùng khi máy chủ kia chỉ ghi số tài khoản, chưa ghi email)
const sameOwner = (x, y) => Boolean(x.a && y.a) && (x.a === y.a || x.a === y.u || x.u === y.a);

// Lấy các tài khoản trên máy chủ này thuộc về cùng một người
async function accountsLike(src, key, uid, chars) {
  const box = mailbox(key);
  const ids = [];
  const keys = [key, key.toLowerCase()];
  if (uid) keys.push("sso_" + uid);
  if (/^sso_\d+$/.test(key)) ids.push(key.slice(4));
  let where = `a.account_key IN (?, ?)`;
  const params = [keys[0], keys[1]];
  if (uid) {
    where += ` OR a.account_key = ?`;
    params.push("sso_" + uid);
  }
  if (ids.length > 0) {
    where += ` OR a.account_id = ?`;
    params.push(ids[0]);
  }
  if (box.includes("@")) {
    const host = box.slice(box.lastIndexOf("@") + 1);
    where += ` OR a.account_key LIKE ?`;
    params.push(box[0] + "%@" + (host === "gmail.com" ? "g%mail.com" : host));
  }
  const sql = `SELECT a.account_id, a.account_key, a.created_at, EXISTS (SELECT 1 FROM ${chars} s WHERE s.account_id = a.account_id AND s.is_new_player = 0) AS played FROM accounts a WHERE ${where}`;
  const rows = await accessLog.readRows(src, sql, params);
  return rows
    .map((r) => ({
      id: String(r.account_id ?? r[0] ?? ""),
      key: String(r.account_key ?? r[1] ?? "").trim(),
      t: Number(r.created_at ?? r[2] ?? 0) || 0,
      played: Number(r.played ?? r[3] ?? 0) === 1
    }))
    .filter((r) => keys.includes(r.key) || ids.includes(r.id) || (r.key && mailbox(r.key) === box));
}

// Dấu vết từng người: tài khoản, máy, mạng. Nhật ký truy cập chỉ có đủ ở Turso nên phải đọc trước rồi giữ lại.
const TRACE_TTL = 6 * 3600;
const traceCache = new Map(); // playerId -> { k, a, q, g, i, at }

function keep(t, live) {
  for (const dev of (live.dev || [])) {
    if (!t.q.includes(dev)) {
      t.q.push(dev);
      t.g.push(hash("dev", dev));
    }
  }
  for (const ip of (live.ip || [])) {
    const hip = hash("ip", ip);
    if (!t.i.includes(hip)) {
      t.i.push(hip);
    }
  }
  if (t.q.length > 40) {
    t.q = t.q.slice(-40);
    t.g = t.g.slice(-40);
  }
  if (t.i.length > 40) {
    t.i = t.i.slice(-40);
  }
}

export function traces(playerId) {
  const t = traceCache.get(playerId) || null;
  if (t) keep(t, accessLog.liveTrace(playerId));
  return t;
}

export async function loadTrace(src, conn, playerId, nowSec) {
  const cached = traces(playerId);
  if (cached && nowSec - cached.at < TRACE_TTL) {
    return cached;
  }
  const p = conn.execute("SELECT account_id FROM players WHERE player_id = ?", [playerId]).fetchone();
  if (!p) return cached || null;
  const accId = String(p.account_id ?? p[0] ?? "");
  let acc = conn.execute("SELECT account_key FROM accounts WHERE account_id = ?", [accId]).fetchone();
  if (!acc) {
    const remoteAccs = await accessLog.readRows(src, "SELECT account_key FROM accounts WHERE account_id = ?", [accId]);
    acc = remoteAccs[0];
  }
  if (!acc) return cached || null;
  const k = String(acc.account_key ?? acc[0] ?? "").trim();
  const t = { id: accId, k, a: hash("acc", mailbox(k || accId)), u: hash("acc", "sso_" + accId), q: [], g: [], i: [], at: nowSec };
  const found = await accessLog.playerTraces(src, playerId, nowSec - 60 * 86400);
  keep(t, found);
  if (cached) {
    keep(t, { dev: cached.q, ip: [] });
    for (const iv of cached.i) {
      if (!t.i.includes(iv)) t.i.push(iv);
    }
  }
  traceCache.set(playerId, t);
  return t;
}

function book(conn) {
  return mp.loadSharedState(conn, SCOPE, "invite_book", () => ({ V: 0, B: {} }));
}

function saveBook(conn, state) {
  mp.saveSharedState(conn, SCOPE, "invite_book", state);
}

function judged(conn) {
  return mp.loadSharedState(conn, SCOPE, "invite_judged", () => ({ V: 0, J: {} }));
}

function saveJudged(conn, state) {
  mp.saveSharedState(conn, SCOPE, "invite_judged", state);
}

// Kết quả đã xét của một lời mời; CROSS chỉ tính cho đúng lần nhập đó
const resultOf = (j, h, t) => (j && j.H === h && (j.R !== CROSS || j.T === t) ? j.R : 0);

// Chủ của nhân vật: dấu đã ghi lúc xét, dấu vết đã nạp, hoặc đọc thẳng bảng tài khoản
function ownerOf(conn, jd, playerId) {
  const t = traceCache.get(playerId) || jd.O?.[playerId];
  if (t) return { a: t.a, u: t.u };
  const row = conn.execute(`SELECT a.account_id AS i, a.account_key AS k FROM players p JOIN accounts a ON a.account_id = p.account_id WHERE p.player_id = ?`, [playerId]).fetchone();
  if (!row) return null;
  const id = String(row.i ?? row[0] ?? "");
  const k = String(row.k ?? row[1] ?? "").trim();
  return { a: hash("acc", mailbox(k || id)), u: hash("acc", "sso_" + id) };
}

// Bạn đang chiếm chỗ của từng người mời ở máy chủ này: đã được tính, hoặc người mời đã nhận quà của bạn ấy (kể cả khi bạn ấy xoá nhân vật)
function slotsHere(conn, selfId, jd) {
  const out = new Map();
  const list = candidates(conn, selfId).filter((c) => serverOf(c.h) === selfId);
  for (const h of new Set([...Object.keys(jd.O || {}), ...list.map((c) => c.h)])) {
    const m = new Map();
    const own = mine(conn, h);
    for (const [p, got] of [...Object.entries(own.H), ...Object.entries(own.Q)]) {
      if (Array.isArray(got) && got.length > 0) m.set(p, Number(jd.J[p]?.T) || 0);
    }
    out.set(h, m);
  }
  for (const c of list) {
    if (resultOf(jd.J[c.p], c.h, c.t) === 1) out.get(c.h).set(c.p, c.t || 0);
  }
  return out;
}

// Mọi bạn đang chiếm chỗ của cùng một chủ, gộp các nhân vật trên cả ba máy chủ: mã nhân vật bạn mới -> giờ nhập
function slotsOfOwner(conn, jd, here, who) {
  const all = new Map();
  const add = (list) => {
    for (const [p, t] of list) all.set(p, t);
  };
  for (const [h, m] of here) {
    const o = jd.O?.[h];
    if (o && sameOwner(o, who)) add(m);
  }
  for (const peer of Object.values(peers(conn))) {
    for (const r of Array.isArray(peer?.H) ? peer.H : []) {
      if (sameOwner(r, who)) add(r.s);
    }
  }
  return all;
}

export function peers(conn) {
  return mp.loadSharedState(conn, SCOPE, "invite_peers", () => ({}));
}

export function savePeers(conn, state) {
  mp.saveSharedState(conn, SCOPE, "invite_peers", state);
}

// Đếm số ngày online khác nhau từ entry.O và login_tracker từ ngày nhập mã
export function guestDays(conn, guestId, entry) {
  const minDay = vnDay(entry.T);
  const set = new Set();
  if (Array.isArray(entry.O)) {
    for (const d of entry.O) {
      const num = Number(d);
      if (num >= minDay) set.add(num);
    }
  }
  try {
    const tracker = load_feature_state(conn, guestId, "login_tracker", () => ({ Days: [] }));
    const daysArr = Array.isArray(tracker.Days) ? tracker.Days : [];
    for (const d of daysArr) {
      const num = Number(d);
      if (num >= minDay) set.add(num);
    }
  } catch {}
  return set.size;
}

// Ghi ngày chơi cho người mới đang online, kể cả người ở lại qua 0h không đăng nhập lại
export function noteOnline(conn, onlineIds, nowSec) {
  if ((nowSec + 25200) % 86400 < DAY_START_WAIT) return;
  const bk = book(conn);
  const today = vnDay(nowSec);
  let changed = false;
  for (const [guestId, entry] of Object.entries(bk.B)) {
    if (entry.X || (entry.R !== 0 && entry.R !== 1)) continue;
    if (!onlineIds.has(guestId)) continue;
    const arr = Array.isArray(entry.O) ? entry.O : [];
    if (!arr.includes(today)) {
      entry.O = [...arr, today].slice(-62);
      changed = true;
    }
  }
  if (changed) {
    saveBook(conn, bk);
  }
}

// Tổng tiền bạn mới đã nạp kể từ lúc nhập mã, cộng dồn mọi đơn đã thanh toán
function guestPaid(conn, guestId, entry) {
  const st = mp.loadSharedState(conn, guestId, "player_charge_events", () => null);
  return st ? paidTotalVndInWindow(st, Number(entry.T) || 0, Number.MAX_SAFE_INTEGER) : 0;
}

// Lấy danh sách ứng viên khách cho server hiện tại
export function candidates(conn, selfId) {
  const bk = book(conn);
  const list = [];
  for (const [guestId, entry] of Object.entries(bk.B)) {
    if (entry.S === selfId) {
      list.push({
        p: guestId,
        h: entry.H,
        n: entry.N,
        l: entry.L,
        d: entry.D,
        y: entry.Y || 0,
        t: entry.T,
        a: entry.A,
        u: entry.U,
        g: entry.G,
        i: entry.I,
        z: entry.Z ? 1 : 0,
        x: entry.X || 0
      });
    }
  }
  const pObj = peers(conn);
  for (const sId of Object.keys(pObj)) {
    const peerData = pObj[sId];
    if (peerData && Array.isArray(peerData.L)) {
      for (const rec of peerData.L) {
        list.push(rec);
      }
    }
  }
  return list;
}

// Người mời của các lời mời chưa xét xong
export function pendingHosts(conn, selfId) {
  const J = judged(conn).J;
  const open = candidates(conn, selfId).filter((c) => serverOf(c.h) === selfId && (resultOf(J[c.p], c.h, c.t) === 0 || resultOf(J[c.p], c.h, c.t) === 2));
  return [...new Set(open.map((c) => c.h))];
}

// Người mời ở máy chủ này còn bạn đang tính
export function hostsHere(conn, selfId) {
  const allC = candidates(conn, selfId);
  const jd = judged(conn);
  const setH = new Set();
  for (const c of allC) {
    if (serverOf(c.h) === selfId) {
      const r = resultOf(jd.J[c.p], c.h, c.t);
      if (r < 3) setH.add(c.h);
    }
  }
  return [...setH];
}

// Lời mời của chính người mời đang trỏ ngược về người này (đang chờ, đã tính hoặc đang tìm lại người mời)
function crossOf(bk, c) {
  const own = bk.B[c.h];
  return own && own.H === c.p && !own.X && (own.R === 0 || own.R === 1 || own.R === 2) ? own : null;
}

// Đánh giá tất cả các lời mời
export function judgeAll(conn, selfId, nowSec) {
  const bk = book(conn);
  const jd = judged(conn);
  let changed = false;

  const verdictOf = (c) => resultOf(jd.J[c.p], c.h, c.t);
  const hostTrace = (id) => traces(id);
  const share = (a, b) => Array.isArray(a) && Array.isArray(b) && a.some((v) => b.includes(v));

  const allCands = candidates(conn, selfId).filter((c) => serverOf(c.h) === selfId);
  const accepted = allCands.filter((c) => verdictOf(c) === 1);
  if (!jd.O) jd.O = {};
  // ghi chủ của từng người mời để ba máy chủ gộp được số bạn của cùng một tài khoản
  for (const hid of new Set(allCands.map((c) => c.h))) {
    const tr = traces(hid);
    if (!tr || (jd.O[hid]?.a === tr.a && jd.O[hid]?.u === tr.u)) continue;
    if (!conn.execute(`SELECT player_id FROM players WHERE player_id = ?`, [hid]).fetchone()) continue;
    jd.O[hid] = { a: tr.a, u: tr.u };
    changed = true;
  }
  const here = slotsHere(conn, selfId, jd);

  for (const c of allCands) {
    const cur = verdictOf(c);
    if (cur >= 3) continue;

    const own = cur === 1 ? null : crossOf(bk, c);
    if (own && !c.t) continue; // chưa biết giờ nhập của bên kia thì để lượt sau
    const hostRow = conn.execute(`SELECT player_id FROM players WHERE player_id = ?`, [c.h]).fetchone();
    let next = 1;
    if (c.x) {
      next = c.x;
    } else if (!hostRow) {
      next = cur === 1 ? 1 : 2;
    } else if (own && (own.R === 1 || own.T < c.t || (own.T === c.t && c.h < c.p))) {
      next = CROSS; // người mời đã nhập mã của người này trước
    } else {
      const h = hostTrace(c.h);
      if (!h || (!c.z && cur !== 1)) {
        continue;
      } else if (sameOwner(c, h)) {
        next = 3;
      } else if (serverOf(c.p) === serverOf(c.h) && share(c.g, h.g)) {
        next = 4;
      } else if (cur === 1) {
        next = 1;
        const paid = mine(conn, c.h);
        if (c.t && nowSec - c.t < SETTLE && !paid.H[c.p]?.length && !paid.Q[c.p]?.length) {
          // các máy chủ duyệt cùng lúc nên dư bạn: giữ những người nhập sớm nhất, ai đứng sau thì trả lại chỗ
          const before = [...slotsOfOwner(conn, jd, here, h)].filter(([p, at]) => p !== c.p && (at < c.t || (at === c.t && p < c.p)));
          if (before.length >= MAX_FRIENDS) next = 5;
        }
      } else if (
        accepted.some((o) => o.p !== c.p && (sameOwner(c, o) || (serverOf(o.p) === serverOf(c.p) && share(o.g, c.g))))
      ) {
        next = 7;
      } else {
        // Bạn đã cho quà rồi thì vẫn chiếm một chỗ, kể cả khi họ xoá nhân vật; nếu không sẽ mời quá giới hạn
        const taken = slotsOfOwner(conn, jd, here, h);
        taken.delete(c.p);
        if (taken.size >= MAX_FRIENDS) {
          next = 5;
        } else if (
          share(c.i, h.i) &&
          accepted.filter((o) => o.h === c.h && share(o.i, h.i)).length >= MAX_SAME_NET
        ) {
          next = 6;
        } else {
          next = 1;
        }
      }
    }

    const hasJudgedEntry = jd.J[c.p] && jd.J[c.p].H === c.h;
    if (next !== cur || !hasJudgedEntry) {
      jd.J[c.p] = { H: c.h, R: next, T: c.t || 0 };
      changed = true;
    }
    if (next === 1 && cur !== 1) {
      accepted.push(c);
      here.get(c.h)?.set(c.p, c.t || 0);
    } else if (next !== 1 && cur === 1) {
      accepted.splice(accepted.indexOf(c), 1);
      here.get(c.h)?.delete(c.p);
    }
  }

  if (changed) {
    jd.V += 1;
    saveJudged(conn, jd);
  }

  let bookChanged = false;
  for (const [guestId, entry] of Object.entries(bk.B)) {
    if (entry.S === selfId) {
      if (entry.X) continue;
      const jInfo = jd.J[guestId];
      const targetR = resultOf(jInfo, entry.H, entry.T);
      let hostName = entry.M;
      if (entry.H) {
        const hRow = conn.execute(`SELECT player_name FROM players WHERE player_id = ?`, [entry.H]).fetchone();
        if (hRow) hostName = hRow.player_name ?? hRow[0] ?? entry.M;
      }
      if (entry.R !== targetR || entry.M !== hostName) {
        entry.R = targetR;
        entry.M = hostName;
        bookChanged = true;
      }
    }
  }

  if (bookChanged) {
    bk.V += 1;
    saveBook(conn, bk);
  }
}

// Làm mới thông tin khách
export function refreshGuests(conn, nowSec) {
  const bk = book(conn);
  let changed = false;

  for (const [guestId, entry] of Object.entries(bk.B)) {
    if (entry.R !== 0 && entry.R !== 1) continue;
    const pRow = conn.execute(`SELECT player_name, lv FROM players WHERE player_id = ?`, [guestId]).fetchone();
    if (!pRow) continue;

    const pName = pRow.player_name ?? pRow[0] ?? "";
    const pLv = Number(pRow.lv ?? pRow[1] ?? 0);
    const pDays = guestDays(conn, guestId, entry);
    const pPaid = guestPaid(conn, guestId, entry);
    const tInfo = traces(guestId);

    const oldN = entry.N;
    const oldL = entry.L;
    const oldD = entry.D;
    const oldY = entry.Y || 0;
    const oldA = entry.A;
    const oldU = entry.U;
    const oldG = JSON.stringify(entry.G);
    const oldI = JSON.stringify(entry.I);

    entry.N = pName;
    entry.L = pLv;
    entry.D = pDays;
    entry.Y = pPaid;
    if (tInfo) {
      entry.A = tInfo.a;
      entry.U = tInfo.u;
      entry.G = tInfo.g.slice(-20);
      entry.I = tInfo.i.slice(-20);
    }

    if (
      oldN !== entry.N ||
      oldL !== entry.L ||
      oldD !== entry.D ||
      oldY !== entry.Y ||
      oldA !== entry.A ||
      oldU !== entry.U ||
      oldG !== JSON.stringify(entry.G) ||
      oldI !== JSON.stringify(entry.I)
    ) {
      changed = true;
    }
  }

  if (changed) {
    bk.V += 1;
    saveBook(conn, bk);
  }
}

// Người mới còn đang tính
export function openGuests(conn) {
  const bk = book(conn);
  const ids = [];
  for (const [guestId, entry] of Object.entries(bk.B)) {
    if (!entry.X && (entry.R === 0 || entry.R === 1)) {
      ids.push(guestId);
    }
  }
  return ids;
}

const signOf = (t) => t.a + ":" + [...t.g].sort().join(",");

// Chỉ kiểm tra người đang chờ duyệt; bạn đã nhận thì đổi máy không xét lại, chỉ loại khi dính tới người mời
export function needCheck(conn, nowSec) {
  const bk = book(conn);
  const res = [];
  for (const [p, entry] of Object.entries(bk.B)) {
    if (entry.X || entry.R !== 0) continue;
    const t = traces(p);
    if (t && t.q && t.q.length > 0) {
      const s = signOf(t);
      if (s !== entry.Z) {
        res.push({ p, k: t.k, u: t.id, a: t.a, g: t.g, d: t.q, t: entry.T, s });
      }
    }
  }
  return res;
}

// Tài khoản và máy của người mới có dùng được không: 0 là được, khác 0 là mã lý do từ chối
export async function checkHere(src, conn, ask, home) {
  const p = String(ask.p || "");
  const k = String(ask.k || "");
  const a = String(ask.a || "");
  const u = String(ask.u || "");
  const g = Array.isArray(ask.g) ? ask.g.map(String).filter(Boolean).slice(0, 40) : [];
  const d = Array.isArray(ask.d) ? ask.d.map(String).filter(Boolean).slice(0, 40) : [];
  const t = Math.trunc(Number(ask.t) || 0);
  if (!p || t <= 0) throw new Error("bad ask");

  // Chỉ tính là "đã chơi" khi có nhân vật tạo xong; người mới đăng ký mà chưa tạo nhân vật vẫn là người mới
  const chars = src.turso ? "player_snapshots" : "players";
  const own = k ? await accountsLike(src, k, u, chars) : [];
  // tài khoản của người này trên máy chủ này, kể cả khi đã đổi email
  const ids = new Set(own.map((r) => hash("acc", "sso_" + r.id)));
  const bk = book(conn);
  for (const [id, e] of Object.entries(bk.B)) {
    if (id === p || e.X || (e.R !== 0 && e.R !== 1 && e.R !== GONE)) continue;
    const before = e.T < t || (e.T === t && id < p);
    if (((a && e.A === a) || ids.has(e.U)) && (before || e.R === 1)) return 9;
    if (!before) continue;
    if ((!e.A || !e.G?.length) && Date.now() / 1000 - e.T < 600) {
      // người nhập trước chưa có dấu vết thì để bên hỏi chờ lượt sau, tránh nhập ba mã cùng lúc
      throw new Error("chưa nạp xong dấu vết");
    }
    if (home && Array.isArray(e.G) && e.G.some((v) => g.includes(v))) return 7;
  }

  for (const r of own) {
    if (home && r.id === u) continue;
    if (r.played && r.t <= t - NEW_HOURS * 3600) return 8;
  }

  if (home && d.length > 0) {
    const placeholders = d.map(() => "?").join(",");
    const rows = await accessLog.readRows(
      src,
      `SELECT player_id FROM access_log WHERE device IN (${placeholders}) AND ts < ? AND player_id <> '' AND player_id <> ? AND player_id NOT IN (SELECT player_id FROM ${chars} WHERE is_new_player = 1) LIMIT 1`,
      [...d, t - NEW_HOURS * 3600, p]
    );
    if (rows && rows.length > 0) return 7;
  }

  return 0;
}

// Ghi kết quả xác nhận
export function applyChecks(conn, results) {
  const bk = book(conn);
  let changed = false;
  for (const res of results) {
    const entry = bk.B[res.p];
    if (entry && !entry.X) {
      const code = Number(res.code || 0);
      const s = String(res.s || "");
      if (code > 0) {
        entry.X = code;
        entry.R = code;
        changed = true;
      } else if (s && entry.Z !== s) {
        entry.Z = s;
        changed = true;
      }
    }
  }
  if (changed) {
    bk.V += 1;
    saveBook(conn, bk);
  }
}

// Xuất thông tin mời mọc
export function exportInvites(conn, selfId, forServer, known) {
  const bk = book(conn);
  const jd = judged(conn);
  // chỗ đã chiếm của từng người mời ở đây, để máy kia gộp theo tài khoản
  const hosts = [];
  for (const [h, m] of slotsHere(conn, selfId, jd)) {
    const o = jd.O?.[h];
    if (o && m.size > 0) hosts.push({ a: o.a, u: o.u, s: [...m] });
  }
  const mark = crypto.createHash("sha256").update(JSON.stringify(hosts)).digest("hex").slice(0, 8);
  const v = `${bk.V}.${jd.V}.${mark}`;
  if (known === v) {
    return { ok: true, serverId: selfId, v, same: true };
  }

  const guests = [];
  for (const [guestId, entry] of Object.entries(bk.B)) {
    if (entry.S === forServer) {
      guests.push({
        p: guestId,
        h: entry.H,
        n: entry.N,
        l: entry.L,
        d: entry.D,
        y: entry.Y || 0,
        t: entry.T,
        a: entry.A,
        u: entry.U,
        g: entry.G,
        i: entry.I,
        z: entry.Z ? 1 : 0,
        x: entry.X || 0
      });
    }
  }

  const verdicts = {};
  for (const [guestId, jInfo] of Object.entries(jd.J)) {
    if (serverOf(guestId) === forServer) {
      let hName = "";
      if (jInfo.H) {
        const hRow = conn.execute(`SELECT player_name FROM players WHERE player_id = ?`, [jInfo.H]).fetchone();
        if (hRow) hName = hRow.player_name ?? hRow[0] ?? "";
      }
      verdicts[guestId] = [jInfo.R, hName, jInfo.H, jInfo.T || 0];
    }
  }

  return { ok: true, serverId: selfId, v, guests, verdicts, hosts };
}

export function peerVersion(conn, serverId) {
  const pObj = peers(conn);
  const pData = pObj[serverId];
  return pData && typeof pData.V === "string" ? pData.V : "";
}

// Lưu dữ liệu peer nhận được
export function setPeer(conn, serverId, payload) {
  if (!payload || payload.ok !== true || payload.same || Number(payload.serverId) !== Number(serverId)) return;
  const sid = Number(serverId);
  const pObj = peers(conn);

  const cleanedGuests = [];
  if (Array.isArray(payload.guests)) {
    for (const g of payload.guests) {
      if (cleanedGuests.length >= 5000) break;
      if (!g || serverOf(g.p) !== sid) continue;
      cleanedGuests.push({
        p: String(g.p),
        h: String(g.h || ""),
        n: String(g.n || "").slice(0, 40),
        l: Math.max(0, Math.trunc(Number(g.l) || 0)),
        d: Math.max(0, Math.trunc(Number(g.d) || 0)),
        y: Math.max(0, Math.trunc(Number(g.y) || 0)),
        t: Math.max(0, Math.trunc(Number(g.t) || 0)),
        a: String(g.a || ""),
        u: String(g.u || ""),
        g: Array.isArray(g.g) ? g.g.slice(0, 20).map(String) : [],
        i: Array.isArray(g.i) ? g.i.slice(0, 20).map(String) : [],
        z: g.z ? 1 : 0,
        x: [7, 8, 9].includes(Number(g.x)) ? Number(g.x) : 0
      });
    }
  }

  const cleanedHosts = [];
  for (const r of (Array.isArray(payload.hosts) ? payload.hosts : []).slice(0, 5000)) {
    const s = (Array.isArray(r?.s) ? r.s : [])
      .slice(0, 100)
      .filter((x) => Array.isArray(x) && x[0])
      .map((x) => [String(x[0]), Math.max(0, Math.trunc(Number(x[1]) || 0))]);
    if (r?.a && s.length > 0) cleanedHosts.push({ a: String(r.a), u: String(r.u || ""), s });
  }
  pObj[sid] = { V: payload.v || "", L: cleanedGuests, H: cleanedHosts };
  savePeers(conn, pObj);

  if (payload.verdicts && typeof payload.verdicts === "object") {
    const bk = book(conn);
    let bkChanged = false;
    for (const [guestId, vArr] of Object.entries(payload.verdicts)) {
      const entry = bk.B[guestId];
      // kết quả của mã nhập lần trước thì bỏ qua
      if (entry && !entry.X && entry.S === sid && Array.isArray(vArr) && vArr[2] === entry.H) {
        const rawR = Number(vArr[0] || 0);
        const newR = rawR === CROSS ? (Number(vArr[3]) === entry.T ? CROSS : 0) : rawR >= 0 && rawR <= 9 ? rawR : 0;
        const newM = String(vArr[1] || "");
        if (entry.R !== newR || entry.M !== newM) {
          entry.R = newR;
          entry.M = newM;
          bkChanged = true;
        }
      }
    }
    if (bkChanged) {
      bk.V += 1;
      saveBook(conn, bk);
    }
  }
}

// Danh sách bạn bè hợp lệ của host
export function friendsOf(conn, selfId, hostId) {
  const allC = candidates(conn, selfId);
  const jd = judged(conn);
  const valid = [];
  for (const c of allC) {
    if (c.h === hostId) {
      const jInfo = jd.J[c.p];
      if (jInfo && jInfo.R === 1) {
        valid.push(c);
      }
    }
  }
  valid.sort((a, b) => b.l - a.l);
  return valid.slice(0, MAX_FRIENDS);
}

function steps(conn) {
  const rows = rewardTable(conn, "invite.gifts", {});
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({
    Id: Number(r.Id ?? r.id ?? 0),
    Lv: Number(r.Lv ?? r.lv ?? 0),
    Days: Number(r.Days ?? r.days ?? 0),
    Host: String(r.Host ?? r.host ?? ""),
    Guest: String(r.Guest ?? r.guest ?? "")
  }));
}

// Các mốc quà khi bạn mới nạp tiền
function paySteps(conn) {
  const rows = rewardTable(conn, "invite.pay", {});
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r) => ({ Id: Number(r.Id ?? 0), Vnd: Number(r.Vnd ?? 0), Host: String(r.Host ?? ""), Guest: String(r.Guest ?? "") }))
    .filter((r) => r.Vnd > 0);
}

export function toList(text) {
  if (typeof text !== "string" || !text.trim()) return [];
  const list = [];
  const parts = text.split("||");
  for (const p of parts) {
    const seg = p.split(",");
    if (seg.length >= 3) {
      list.push({
        ResourceTypeSub: Number(seg[0]),
        ModelId: Number(seg[1]),
        Count: Number(seg[2])
      });
    }
  }
  return list;
}

function mine(conn, playerId) {
  const st = load_feature_state(conn, playerId, "invite_me", () => ({ H: {}, G: [] }));
  if (!st.H || typeof st.H !== "object" || Array.isArray(st.H)) {
    st.H = {};
  }
  if (!Array.isArray(st.G)) {
    st.G = [];
  }
  if (!st.Q || typeof st.Q !== "object" || Array.isArray(st.Q)) {
    st.Q = {};
  }
  if (!Array.isArray(st.P)) {
    st.P = [];
  }
  return st;
}

// Ghi giờ tạo nhân vật, hạn nhập mã tính từ đây
export function markBorn(conn, playerId, nowSec) {
  try {
    const st = mine(conn, playerId);
    st.B = Math.trunc(nowSec);
    save_feature_state(conn, playerId, "invite_me", st);
  } catch (e) {
    console.warn("[Mời Bạn] Không ghi được giờ tạo nhân vật:", e?.message || e);
  }
}

function reached(step, lv, days) {
  return lv >= step.Lv && days >= step.Days;
}

// Chấm đỏ thông báo
export function inviteRedDot(conn, selfId, playerId) {
  try {
    if (!inviteOn()) return 0;
    const myState = mine(conn, playerId);
    const stList = steps(conn);
    // Kiểm tra phía guest
    const bk = book(conn);
    const myEntry = bk.B[playerId];
    if (myEntry && myEntry.R === 1) {
      const pRow = conn.execute(`SELECT lv FROM players WHERE player_id = ?`, [playerId]).fetchone();
      const curLv = pRow ? Number(pRow.lv ?? pRow[0] ?? 0) : 0;
      const curDays = guestDays(conn, playerId, myEntry);
      for (const st of stList) {
        if (reached(st, curLv, curDays)) {
          if (!myState.G.includes(st.Id)) return 1;
        }
      }
    }
    const payList = paySteps(conn);
    if (myEntry && myEntry.R === 1) {
      const paid = guestPaid(conn, playerId, myEntry);
      if (payList.some((st) => paid >= st.Vnd && !myState.P.includes(st.Id))) return 1;
    }
    // Kiểm tra phía host
    const fList = friendsOf(conn, selfId, playerId);
    for (const f of fList) {
      const claimed = myState.H[f.p] || [];
      const paidGot = myState.Q[f.p] || [];
      if (payList.some((st) => f.y >= st.Vnd && !paidGot.includes(st.Id))) return 1;
      for (const st of stList) {
        if (reached(st, f.l, f.d)) {
          if (!claimed.includes(st.Id)) return 1;
        }
      }
    }
    return 0;
  } catch (e) {
    console.warn("[Mời Bạn] Chấm đỏ lỗi:", e?.message || e);
    return 0;
  }
}

// Xóa nhân vật mời
export function dropPlayerInvite(conn, playerId) {
  try {
    const jd = judged(conn);
    if (jd.O?.[playerId]) {
      delete jd.O[playerId]; // người mời xoá nhân vật thì bạn của nhân vật đó không chiếm chỗ của tài khoản nữa
      jd.V += 1;
      saveJudged(conn, jd);
    }
    const bk = book(conn);
    const old = bk.B[playerId];
    if (old) {
      // giữ dấu tài khoản và máy để xoá nhân vật rồi tạo lại không được tính thêm lần nữa
      if (!old.X && (old.R === 0 || old.R === 1)) bk.B[playerId] = { H: "", S: 0, T: old.T, N: "", L: 0, D: 0, A: old.A, U: old.U, G: old.G, I: [], R: GONE, M: "", Z: "", X: 0 };
      else delete bk.B[playerId];
      bk.V += 1;
      saveBook(conn, bk);
    }
  } catch (e) {
    console.warn(e);
  }
}

// Không tìm thấy người mời, người mời đủ bạn, quá nhiều bạn chung mạng, nhập mã của nhau: chưa được tính cho ai nên trong 24 giờ đầu được nhập mã khác
const RETRY = new Set([2, 4, 5, 6, 7, CROSS]);

// Từ chối mã của máy chủ không có thật hoặc thiếu apiUrl; S1 luôn tồn tại vì server.js có địa chỉ dự phòng
function serverKnown(conn, id, selfId) {
  if (id === selfId || id === 1) return true;
  const state = mp.loadSharedState(conn, "__global__", "admin_servers", () => ({}));
  const list = Array.isArray(state) ? state : Array.isArray(state?.list) ? state.list : [];
  return list.some((s) => Number(s?.id || s?.ServerID) === id && String(s?.apiUrl || "").trim());
}

// Xử lý các yêu cầu RPC invite
// Kiểm túi, ghi đã nhận rồi mới phát quà
function give(conn, playerId, text, ctx, claim) {
  const group = parse_resource_str_to_reward(text);
  const groups = group ? [group] : [];
  const bag = check_bag_capacity_for_rewards(conn, playerId, groups);
  if (!bag || !bag.ok) return { error: (bag && bag.error) || "Túi đồ đã đầy" };
  claim();
  const avatar = grant_reward_list(conn, playerId, groups, ctx) || {};
  return { list: hydrate_reward_groups(groups, avatar), avatar };
}

export function adminInvites(conn, selfId) {
  const bk = book(conn);
  const rows = [];
  const hostIds = new Set();

  for (const c of candidates(conn, selfId)) {
    if (c.h && serverOf(c.h) === selfId) {
      hostIds.add(c.h);
    }
  }

  for (const [guestId, entry] of Object.entries(bk.B || {})) {
    if (serverOf(guestId) !== selfId || !entry || !entry.H) continue;
    if (serverOf(entry.H) === selfId) {
      hostIds.add(entry.H);
    }
    const pRow = conn.execute(`SELECT player_name, lv FROM players WHERE player_id = ?`, [guestId]).fetchone();
    let name = entry.N;
    let lv = entry.L;
    if (pRow) {
      const n = pRow.player_name ?? pRow[0];
      if (n) name = n;
      const l = pRow.lv ?? pRow[1];
      if (l != null) lv = l;
    }
    const gMine = mine(conn, guestId);
    rows.push({
      guest: guestId,
      name,
      lv,
      days: guestDays(conn, guestId, entry),
      paid: guestPaid(conn, guestId, entry),
      time: entry.T,
      host: entry.H,
      // lời mời bị loại không lưu tên người mời; người mời ở máy này thì tra tên tại chỗ
      hostName: entry.M || String(conn.execute(`SELECT player_name FROM players WHERE player_id = ?`, [entry.H]).fetchone()?.player_name || ""),
      hostServer: entry.S,
      state: entry.R,
      reason: REASONS[entry.R] || "",
      guestGot: gMine.G,
      guestPayGot: gMine.P
    });
  }

  const claims = {};
  for (const h of hostIds) {
    const m = mine(conn, h);
    if (m.H && typeof m.H === "object") {
      for (const [gId, arr] of Object.entries(m.H)) {
        if (!claims[gId]) claims[gId] = { lv: [], pay: [] };
        if (Array.isArray(arr)) claims[gId].lv.push(...arr);
      }
    }
    if (m.Q && typeof m.Q === "object") {
      for (const [gId, arr] of Object.entries(m.Q)) {
        if (!claims[gId]) claims[gId] = { lv: [], pay: [] };
        if (Array.isArray(arr)) claims[gId].pay.push(...arr);
      }
    }
  }

  return {
    ok: true,
    serverId: selfId,
    max: MAX_FRIENDS,
    from: INVITE_FROM,
    to: INVITE_TO,
    rows,
    claims
  };
}

export function handle_invite_rpc(conn, player_id, key, args, ctx) {
  if (typeof key !== "string" || !key.startsWith("invite.")) return null;
  if (!player_id) return err("Chưa đăng nhập");

  const selfId = serverOf(player_id);
  const now = Math.floor(Date.now() / 1000);

  const canBind = (entry) => {
    if (entry && !RETRY.has(entry.R)) return false;
    try {
      const pRow = conn.execute(
        `SELECT p.lv AS lv, a.created_at AS t FROM players p JOIN accounts a ON a.account_id = p.account_id WHERE p.player_id = ?`,
        [player_id]
      ).fetchone();
      if (pRow) {
        const lv = Number(pRow.lv ?? pRow[0] ?? 0);
        const t = Number(mine(conn, player_id).B) || Number(pRow.t ?? pRow[1] ?? 0);
        if (now - t < NEW_HOURS * 3600 && lv <= NEW_MAX_LV) {
          return true;
        }
      }
    } catch {}
    return false;
  };

  const info = () => {
    const bk = book(conn);
    const entry = bk.B[player_id];
    let myLv = 0;
    let myDays = 0;
    let myPaid = 0;
    let boundInfo = null;

    if (entry) {
      if (entry.R !== 2) {
        const pRow = conn.execute(`SELECT lv FROM players WHERE player_id = ?`, [player_id]).fetchone();
        myLv = pRow ? Number(pRow.lv ?? pRow[0] ?? 0) : 0;
        myDays = guestDays(conn, player_id, entry);
        myPaid = guestPaid(conn, player_id, entry);
      }
      boundInfo = {
        Name: entry.M || "",
        Server: entry.S,
        State: entry.R,
        Reason: REASONS[entry.R] || ""
      };
    }

    const mState = mine(conn, player_id);
    const stList = steps(conn).map((st) => ({
      Id: st.Id,
      Lv: st.Lv,
      Days: st.Days,
      Host: toList(st.Host),
      Guest: toList(st.Guest)
    }));

    const payList = paySteps(conn);
    const fList = friendsOf(conn, selfId, player_id).map((f) => ({
      Id: f.p,
      Name: f.n,
      Server: serverOf(f.p),
      Lv: f.l,
      Days: f.d,
      Got: Array.isArray(mState.H[f.p]) ? mState.H[f.p] : [],
      Pay: payList.filter((st) => f.y >= st.Vnd).map((st) => st.Id), // chỉ báo mốc đã đạt, không lộ số tiền bạn đã nạp
      PayGot: Array.isArray(mState.Q[f.p]) ? mState.Q[f.p] : []
    }));

    // bạn đã mời bằng nhân vật khác của cùng tài khoản
    const jd = judged(conn);
    const who = ownerOf(conn, jd, player_id);
    const here = slotsHere(conn, selfId, jd);
    const others = who ? slotsOfOwner(conn, jd, here, who) : new Map();
    for (const p of here.get(player_id)?.keys() || []) others.delete(p);

    return {
      Code: codeOf(player_id),
      Other: others.size,
      Max: MAX_FRIENDS,
      Period: `${vnDate(INVITE_FROM)} đến hết ${vnDate(INVITE_TO - 1)}`,
      CanBind: canBind(entry) ? 1 : 0,
      Bound: boundInfo,
      MyLv: myLv,
      MyDays: myDays,
      GuestGot: Array.isArray(mState.G) ? mState.G : [],
      Steps: stList,
      PaySteps: payList.map((st) => ({ Id: st.Id, Vnd: st.Vnd, Host: toList(st.Host), Guest: toList(st.Guest) })),
      MyPaid: myPaid,
      PayGot: mState.P,
      Friends: fList
    };
  };

  if (key === "invite.getinfo") {
    return ok(info());
  }

  if (key === "invite.bind") {
    const parsed = parseCode(args?.[0]);
    if (!parsed || !serverKnown(conn, parsed.server, selfId)) return err("Mã mời không đúng");
    if (parsed.playerId === player_id) return err("Không nhập được mã của chính mình");

    const bk = book(conn);
    const existingEntry = bk.B[player_id];
    if (existingEntry && !RETRY.has(existingEntry.R)) {
      return err("Bạn đã nhập mã mời rồi");
    }

    if (!canBind(existingEntry)) {
      return err("Chỉ nhập được mã trong 24 giờ đầu sau khi tạo nhân vật và khi chưa quá cấp 40");
    }

    const accRow = conn.execute(`SELECT a.account_key AS k FROM players p JOIN accounts a ON a.account_id = p.account_id WHERE p.player_id = ?`, [player_id]).fetchone();
    const accKey = accRow ? String(accRow.k ?? accRow[0] ?? "") : "";
    if (accKey.startsWith("guest_")) return err("Bạn đăng ký tài khoản bằng email rồi mới nhập mã được"); // tài khoản khách không cần email, lập bao nhiêu cũng được

    const hostServer = parsed.server;
    const hostId = parsed.playerId;
    // người kia đã nhập mã của mình thì không nhập ngược lại
    const J = judged(conn).J;
    const crossed = candidates(conn, selfId).some((c) => c.p === hostId && c.h === player_id && !c.x && resultOf(J[c.p], c.h, c.t) < 3);
    if (crossed) return err("Người này đã nhập mã của bạn rồi, bạn nhập mã của người khác nhé");
    const hostRow = conn.execute(`SELECT player_id, player_name FROM players WHERE player_id = ?`, [hostId]).fetchone();
    if (hostServer === selfId && !hostRow) {
      return err("Mã mời không đúng");
    }

    const hostName = hostRow ? (hostRow.player_name ?? hostRow[1] ?? "") : "";
    const tInfo = traces(player_id);
    const pRowSelf = conn.execute(`SELECT player_name, lv FROM players WHERE player_id = ?`, [player_id]).fetchone();
    const pName = pRowSelf ? (pRowSelf.player_name ?? pRowSelf[0] ?? "") : "";
    const pLv = pRowSelf ? Number(pRowSelf.lv ?? pRowSelf[1] ?? 0) : 0;

    bk.B[player_id] = {
      H: hostId,
      S: hostServer,
      T: now,
      N: pName,
      L: pLv,
      D: 0,
      O: [vnDay(now)],
      A: tInfo ? tInfo.a : "",
      U: tInfo ? tInfo.u : "",
      G: tInfo ? tInfo.g.slice(-20) : [],
      I: tInfo ? tInfo.i.slice(-20) : [],
      R: 0,
      M: hostName,
      Z: "",
      X: 0
    };
    bk.V += 1;
    saveBook(conn, bk);

    return ok(info());
  }

  if (key === "invite.draw") {
    const guestId = args && args[0] ? String(args[0]) : "";
    const stepId = Number.isSafeInteger(args?.[1]) ? Number(args[1]) : 0;

    const fList = friendsOf(conn, selfId, player_id);
    const friend = fList.find((f) => f.p === guestId);
    if (!friend) return err("Không tìm thấy người bạn này");

    const stList = steps(conn);
    const step = stList.find((s) => s.Id === stepId);
    if (!step) return err("Bạn của bạn chưa đạt mốc này");

    if (!reached(step, friend.l, friend.d)) {
      return err("Bạn của bạn chưa đạt mốc này");
    }

    const mState = mine(conn, player_id);
    if (!Array.isArray(mState.H[guestId])) mState.H[guestId] = [];
    if (mState.H[guestId].includes(stepId)) {
      return err("Bạn đã nhận phần này rồi");
    }

    const got = give(conn, player_id, step.Host, ctx, () => {
      mState.H[guestId].push(stepId);
      save_feature_state(conn, player_id, "invite_me", mState);
    });
    if (got.error) return err(got.error);
    return ok({ ...info(), BaseGetGameResourceList: got.list }, { ...got.avatar, RedDotInfo: { ...(got.avatar.RedDotInfo || {}), [INVITE_MODULE]: inviteRedDot(conn, selfId, player_id) } });
  }

  // người mời nhận quà khi bạn mới nạp đủ mốc
  if (key === "invite.drawpay") {
    const guestId = args && args[0] ? String(args[0]) : "";
    const stepId = Number.isSafeInteger(args?.[1]) ? Number(args[1]) : 0;
    const friend = friendsOf(conn, selfId, player_id).find((f) => f.p === guestId);
    if (!friend) return err("Không tìm thấy người bạn này");
    const step = paySteps(conn).find((s) => s.Id === stepId);
    if (!step || !(friend.y >= step.Vnd)) return err("Bạn của bạn chưa nạp đủ mốc này");

    const mState = mine(conn, player_id);
    if (!Array.isArray(mState.Q[guestId])) mState.Q[guestId] = [];
    if (mState.Q[guestId].includes(stepId)) return err("Bạn đã nhận phần này rồi");

    const got = give(conn, player_id, step.Host, ctx, () => {
      mState.Q[guestId].push(stepId);
      save_feature_state(conn, player_id, "invite_me", mState);
    });
    if (got.error) return err(got.error);
    return ok({ ...info(), BaseGetGameResourceList: got.list }, { ...got.avatar, RedDotInfo: { ...(got.avatar.RedDotInfo || {}), [INVITE_MODULE]: inviteRedDot(conn, selfId, player_id) } });
  }

  // bạn mới nhận quà khi tự mình nạp đủ mốc
  if (key === "invite.drawpayguest") {
    const stepId = Number.isSafeInteger(args?.[0]) ? Number(args[0]) : 0;
    const entry = book(conn).B[player_id];
    if (!entry) return err("Bạn chưa nhập mã mời");
    if (entry.R !== 1) return err(REASONS[entry.R] || "Lời mời đang được xác nhận, bạn đợi khoảng một phút");
    const step = paySteps(conn).find((s) => s.Id === stepId);
    if (!step || guestPaid(conn, player_id, entry) < step.Vnd) return err("Bạn chưa nạp đủ mốc này");

    const mState = mine(conn, player_id);
    if (mState.P.includes(stepId)) return err("Bạn đã nhận phần này rồi");

    const got = give(conn, player_id, step.Guest, ctx, () => {
      mState.P.push(stepId);
      save_feature_state(conn, player_id, "invite_me", mState);
    });
    if (got.error) return err(got.error);
    return ok({ ...info(), BaseGetGameResourceList: got.list }, { ...got.avatar, RedDotInfo: { ...(got.avatar.RedDotInfo || {}), [INVITE_MODULE]: inviteRedDot(conn, selfId, player_id) } });
  }

  if (key === "invite.drawguest") {
    const stepId = Number.isSafeInteger(args?.[0]) ? Number(args[0]) : 0;

    const bk = book(conn);
    const entry = bk.B[player_id];
    if (!entry) {
      return err("Bạn chưa nhập mã mời");
    }
    if (entry.R !== 1) {
      const rCode = entry.R;
      return err(REASONS[rCode] || "Lời mời đang được xác nhận, bạn đợi khoảng một phút");
    }

    const pRow = conn.execute(`SELECT lv FROM players WHERE player_id = ?`, [player_id]).fetchone();
    const curLv = pRow ? Number(pRow.lv ?? pRow[0] ?? 0) : 0;
    const curDays = guestDays(conn, player_id, entry);

    const stList = steps(conn);
    const step = stList.find((s) => s.Id === stepId);
    if (!step || !reached(step, curLv, curDays)) {
      return err("Bạn chưa đạt mốc này");
    }

    const mState = mine(conn, player_id);
    if (!Array.isArray(mState.G)) mState.G = [];
    if (mState.G.includes(stepId)) {
      return err("Bạn đã nhận phần này rồi");
    }

    const got = give(conn, player_id, step.Guest, ctx, () => {
      mState.G.push(stepId);
      save_feature_state(conn, player_id, "invite_me", mState);
    });
    if (got.error) return err(got.error);
    return ok({ ...info(), BaseGetGameResourceList: got.list }, { ...got.avatar, RedDotInfo: { ...(got.avatar.RedDotInfo || {}), [INVITE_MODULE]: inviteRedDot(conn, selfId, player_id) } });
  }

  return null;
}
