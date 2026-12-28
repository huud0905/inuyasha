import crypto from "node:crypto";
import * as mp from "./multiplayer_store.js";
import { ok, err, load_feature_state, save_feature_state, parse_resource_str_to_reward, check_bag_capacity_for_rewards, grant_reward_list, hydrate_reward_groups } from "./rpc_common.js";
import { rewardTable } from "./event_rewards.js";
import { vnDay } from "./login_event.js";

export const INVITE_MODULE = 2708;
export const MAX_FRIENDS = 10;
const MAX_SAME_NET = 2;
const NEW_DAYS = 7;
const NEW_MAX_LV = 40;
const SCOPE = "__invite__";

export const REASONS = {
  2: "Không tìm thấy người mời",
  3: "Trùng tài khoản với người mời",
  4: "Trùng máy với người mời",
  5: "Người mời đã đủ bạn",
  6: "Quá nhiều bạn chung một mạng",
  7: "Máy này đã có người chơi khác"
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

// Lấy thông tin vết của người chơi
export function traces(conn, playerId) {
  let a = "";
  try {
    const pRow = conn.execute(
      `SELECT a.account_id, a.account_key, a.created_at FROM players p JOIN accounts a ON a.account_id = p.account_id WHERE p.player_id = ?`,
      [playerId]
    ).fetchone();
    if (pRow) {
      const key = (pRow.account_key != null && String(pRow.account_key).trim() !== "") ? String(pRow.account_key).trim().toLowerCase() : String(pRow.account_id);
      a = hash("acc", key);
    }
  } catch {}

  const gList = [];
  const iList = [];
  try {
    const rows = conn.execute(
      `SELECT device AS v, MAX(id) AS m FROM access_log WHERE player_id = ? AND ts >= ? AND device <> '' GROUP BY device ORDER BY m DESC LIMIT 20`,
      [playerId, Math.floor(Date.now() / 1000) - 60 * 86400]
    ).fetchall();
    for (const r of rows) {
      const dv = r.v ?? r[0];
      if (dv) gList.push(hash("dev", dv));
    }
  } catch {}

  try {
    const rows = conn.execute(
      `SELECT ip AS v, MAX(id) AS m FROM access_log WHERE player_id = ? AND ts >= ? AND ip <> '' GROUP BY ip ORDER BY m DESC LIMIT 20`,
      [playerId, Math.floor(Date.now() / 1000) - 60 * 86400]
    ).fetchall();
    for (const r of rows) {
      const iv = r.v ?? r[1];
      if (iv) iList.push(hash("ip", iv));
    }
  } catch {}

  return { a, g: gList, i: iList };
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

export function peers(conn) {
  return mp.loadSharedState(conn, SCOPE, "invite_peers", () => ({}));
}

export function savePeers(conn, state) {
  mp.saveSharedState(conn, SCOPE, "invite_peers", state);
}

// Tính số ngày đăng nhập hợp lệ của khách
export function guestDays(conn, guestId, bindTime) {
  try {
    const tracker = load_feature_state(conn, guestId, "login_tracker", () => ({ Days: [] }));
    const daysArr = Array.isArray(tracker.Days) ? tracker.Days : [];
    const minDay = vnDay(bindTime);
    let count = 0;
    for (const d of daysArr) {
      if (Number(d) >= minDay) count++;
    }
    return count;
  } catch {
    return 0;
  }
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
        a: entry.A,
        g: entry.G,
        i: entry.I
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
  const open = candidates(conn, selfId).filter((c) => serverOf(c.h) === selfId && (J[c.p]?.H !== c.h || J[c.p].R === 0 || J[c.p].R === 2));
  return [...new Set(open.map((c) => c.h))];
}

// Đánh giá tất cả các lời mời
export function judgeAll(conn, selfId, nowSec) {
  const bk = book(conn);
  const jd = judged(conn);
  let changed = false;

  const verdictOf = (c) => (jd.J[c.p]?.H === c.h ? jd.J[c.p].R : 0);
  const hostTrace = (id) => {
    if (!hostTrace._cache) hostTrace._cache = new Map();
    if (hostTrace._cache.has(id)) return hostTrace._cache.get(id);
    const t = traces(conn, id);
    hostTrace._cache.set(id, t);
    return t;
  };
  const share = (a, b) => Array.isArray(a) && Array.isArray(b) && a.some((v) => b.includes(v));

  const allCands = candidates(conn, selfId).filter((c) => serverOf(c.h) === selfId);
  const accepted = allCands.filter((c) => verdictOf(c) === 1);

  let usedDevicesCache = null;
  const usedDevices = () => {
    if (usedDevicesCache) return usedDevicesCache;
    usedDevicesCache = new Map();
    const rows = conn.execute(
      `SELECT DISTINCT device, player_id FROM access_log WHERE device <> '' AND player_id <> '' AND ts >= ? AND ts < ?`,
      [nowSec - 60 * 86400, nowSec - NEW_DAYS * 86400]
    ).fetchall();
    for (const r of rows) {
      const dev = r.device ?? r[0];
      const pId = r.player_id ?? r[1];
      const hashKey = hash("dev", dev);
      if (!usedDevicesCache.has(hashKey)) usedDevicesCache.set(hashKey, new Set());
      usedDevicesCache.get(hashKey).add(pId);
    }
    return usedDevicesCache;
  };

  for (const c of allCands) {
    const cur = verdictOf(c);
    if (cur >= 3) continue;

    const hostRow = conn.execute(`SELECT player_id FROM players WHERE player_id = ?`, [c.h]).fetchone();
    let next = 1;
    if (!hostRow) {
      next = cur === 1 ? 1 : 2;
    } else {
      const h = hostTrace(c.h);
      if (c.a && c.a === h.a) {
        next = 3;
      } else if (share(c.g, h.g)) {
        next = 4;
      } else if (cur === 1) {
        next = 1;
      } else if (
        accepted.some((o) => o.p !== c.p && ((c.a && o.a === c.a) || share(o.g, c.g))) ||
        (Array.isArray(c.g) && c.g.some((dv) => {
          const s = usedDevices().get(dv);
          return s && Array.from(s).some((otherP) => otherP !== c.p);
        }))
      ) {
        next = 7;
      } else {
        const sameHostAccepted = accepted.filter((o) => o.h === c.h).length;
        if (sameHostAccepted >= MAX_FRIENDS) {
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
      jd.J[c.p] = { H: c.h, R: next };
      changed = true;
    }
    if (next === 1 && cur !== 1) accepted.push(c);
  }

  if (changed) {
    jd.V += 1;
    saveJudged(conn, jd);
  }

  let bookChanged = false;
  for (const [guestId, entry] of Object.entries(bk.B)) {
    if (entry.S === selfId) {
      const jInfo = jd.J[guestId];
      const targetR = jInfo && jInfo.H === entry.H ? jInfo.R : 0;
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
    const pDays = guestDays(conn, guestId, entry.T);
    const tInfo = traces(conn, guestId);

    const oldN = entry.N;
    const oldL = entry.L;
    const oldD = entry.D;
    const oldA = entry.A;
    const oldG = JSON.stringify(entry.G);
    const oldI = JSON.stringify(entry.I);

    entry.N = pName;
    entry.L = pLv;
    entry.D = pDays;
    entry.A = tInfo.a;
    entry.G = tInfo.g;
    entry.I = tInfo.i;

    if (
      oldN !== entry.N ||
      oldL !== entry.L ||
      oldD !== entry.D ||
      oldA !== entry.A ||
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

// Xuất thông tin mời mọc
export function exportInvites(conn, selfId, forServer, known) {
  const bk = book(conn);
  const jd = judged(conn);
  const v = `${bk.V}.${jd.V}`;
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
        a: entry.A,
        g: entry.G,
        i: entry.I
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
      verdicts[guestId] = [jInfo.R, hName];
    }
  }

  return { ok: true, serverId: selfId, v, guests, verdicts };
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
        a: String(g.a || ""),
        g: Array.isArray(g.g) ? g.g.slice(0, 20).map(String) : [],
        i: Array.isArray(g.i) ? g.i.slice(0, 20).map(String) : []
      });
    }
  }

  pObj[sid] = { V: payload.v || "", L: cleanedGuests };
  savePeers(conn, pObj);

  if (payload.verdicts && typeof payload.verdicts === "object") {
    const bk = book(conn);
    let bkChanged = false;
    for (const [guestId, vArr] of Object.entries(payload.verdicts)) {
      const entry = bk.B[guestId];
      if (entry && entry.S === sid && Array.isArray(vArr)) {
        const rawR = Number(vArr[0] || 0);
        const newR = rawR >= 0 && rawR <= 7 ? rawR : 0;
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
  return st;
}

function reached(step, lv, days) {
  return lv >= step.Lv && days >= step.Days;
}

// Chấm đỏ thông báo
export function inviteRedDot(conn, selfId, playerId) {
  try {
    const myState = mine(conn, playerId);
    const stList = steps(conn);
    // Kiểm tra phía guest
    const bk = book(conn);
    const myEntry = bk.B[playerId];
    if (myEntry && myEntry.R === 1) {
      const pRow = conn.execute(`SELECT lv FROM players WHERE player_id = ?`, [playerId]).fetchone();
      const curLv = pRow ? Number(pRow.lv ?? pRow[0] ?? 0) : 0;
      const curDays = guestDays(conn, playerId, myEntry.T);
      for (const st of stList) {
        if (reached(st, curLv, curDays)) {
          if (!myState.G.includes(st.Id)) return 1;
        }
      }
    }
    // Kiểm tra phía host
    const fList = friendsOf(conn, selfId, playerId);
    for (const f of fList) {
      const claimed = myState.H[f.p] || [];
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
    const bk = book(conn);
    if (bk.B[playerId]) {
      delete bk.B[playerId];
      bk.V += 1;
      saveBook(conn, bk);
    }
  } catch (e) {
    console.warn(e);
  }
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

export function handle_invite_rpc(conn, player_id, key, args, ctx) {
  if (typeof key !== "string" || !key.startsWith("invite.")) return null;
  if (!player_id) return err("Chưa đăng nhập");

  const selfId = serverOf(player_id);
  const now = Math.floor(Date.now() / 1000);

  const canBind = (entry) => {
    if (entry && entry.R !== 2) return false;
    try {
      const pRow = conn.execute(
        `SELECT p.lv AS lv, a.created_at AS t FROM players p JOIN accounts a ON a.account_id = p.account_id WHERE p.player_id = ?`,
        [player_id]
      ).fetchone();
      if (pRow) {
        const lv = Number(pRow.lv ?? pRow[0] ?? 0);
        const t = Number(pRow.t ?? pRow[1] ?? 0);
        if (now - t < NEW_DAYS * 86400 && lv <= NEW_MAX_LV) {
          return true;
        }
      }
    } catch {}
    return false;
  };

  const oldDevice = () => {
    try {
      const devRows = conn.execute(
        `SELECT DISTINCT device FROM access_log WHERE player_id = ? AND device <> ''`,
        [player_id]
      ).fetchall();
      for (const dr of devRows) {
        const device = dr.device ?? dr[0];
        if (!device) continue;
        const hit = conn.execute(
          `SELECT 1 FROM access_log WHERE device = ? AND player_id <> ? AND player_id <> '' AND ts < ? LIMIT 1`,
          [device, player_id, now - NEW_DAYS * 86400]
        ).fetchone();
        if (hit) return true;
      }
    } catch {}
    return false;
  };

  const info = () => {
    const bk = book(conn);
    const entry = bk.B[player_id];
    let myLv = 0;
    let myDays = 0;
    let boundInfo = null;

    if (entry) {
      if (entry.R !== 2) {
        const pRow = conn.execute(`SELECT lv FROM players WHERE player_id = ?`, [player_id]).fetchone();
        myLv = pRow ? Number(pRow.lv ?? pRow[0] ?? 0) : 0;
        myDays = guestDays(conn, player_id, entry.T);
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

    const fList = friendsOf(conn, selfId, player_id).map((f) => ({
      Id: f.p,
      Name: f.n,
      Server: serverOf(f.p),
      Lv: f.l,
      Days: f.d,
      Got: Array.isArray(mState.H[f.p]) ? mState.H[f.p] : []
    }));

    return {
      Code: codeOf(player_id),
      Max: MAX_FRIENDS,
      CanBind: canBind(entry) ? 1 : 0,
      Bound: boundInfo,
      MyLv: myLv,
      MyDays: myDays,
      GuestGot: Array.isArray(mState.G) ? mState.G : [],
      Steps: stList,
      Friends: fList
    };
  };

  if (key === "invite.getinfo") {
    return ok(info());
  }

  if (key === "invite.bind") {
    const codeArg = String(args?.[0] ?? "");
    const parsed = parseCode(codeArg);
    if (!parsed || parsed.server < 1 || parsed.server > 9) return err("Mã mời không đúng");
    if (parsed.playerId === player_id) return err("Không nhập được mã của chính mình");

    const bk = book(conn);
    const existingEntry = bk.B[player_id];
    if (existingEntry && existingEntry.R !== 2) {
      return err("Bạn đã nhập mã mời rồi");
    }

    if (!canBind(existingEntry)) {
      return err("Chỉ người mới tạo nhân vật trong 7 ngày và chưa quá cấp 40 mới nhập được mã");
    }

    if (oldDevice()) {
      return err("Máy này đã có nhân vật khác chơi từ trước, không nhập mã mời được");
    }

    const hostServer = parsed.server;
    const hostId = parsed.playerId;
    const hostRow = conn.execute(`SELECT player_id, player_name FROM players WHERE player_id = ?`, [hostId]).fetchone();
    if (hostServer === selfId && !hostRow) {
      return err("Mã mời không đúng");
    }

    const hostName = hostRow ? (hostRow.player_name ?? hostRow[1] ?? "") : "";
    const tInfo = traces(conn, player_id);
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
      A: tInfo.a,
      G: tInfo.g,
      I: tInfo.i,
      R: 0,
      M: hostName
    };
    bk.V += 1;
    saveBook(conn, bk);

    if (hostServer === selfId) {
      judgeAll(conn, selfId, now);
    }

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
    const curDays = guestDays(conn, player_id, entry.T);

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
