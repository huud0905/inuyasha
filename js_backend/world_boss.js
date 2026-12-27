import { ok, err, spend_currency } from "./rpc_common.js";
import { _round32g_fight_info } from "./rpc_economy_shops.js";
import { rewardTable } from "./event_rewards.js";
import { sendRewardMail } from "./admin_engine.js";
import * as mp from "./multiplayer_store.js";
import { nowTs } from "./runtime_env.js";
import { feature2027On } from "./feature_2027.js";
import { isPetSkillOpen, petSkillGiftStr } from "./pet_skills.js";
import { recordHistory } from "./player_history.js";
import { recordError } from "./error_log.js";

// Đại Yêu Giáng Thế: boss chung của mọi máy chủ
const DURATION = 60 * (Number(process.env.INU_WORLD_BOSS_MINUTES) || 30); // biến môi trường chỉ để thử
const SETTLE_DELAY = 300;
const REPORT_GRACE = 120;
const MAX_FIGHTS = 5;
const CHEER_KC = 200;
const CHEER_PCT = 20;
const NEED_LV = 27;
const MIN_KILL_FIGHTS = 3;
const MIN_HP = 5000000;
const BOSS_AP = 2000;
const BOSS_DEF = 1000;
const SCOPE = "__world_boss__";
const FEATURE = "state";

// Phân tích lịch mở Boss từ môi trường
const envSlotsStr = process.env.INU_WORLD_BOSS_SLOTS || "3@20:30,6@20:30,0@20:30";
const SLOTS = envSlotsStr.split(",").map(part => {
  const [dowStr, timeStr] = part.trim().split("@");
  const dow = Number(dowStr) || 0;
  const [hStr, mStr] = (timeStr || "00:00").split(":");
  const sec = (Number(hStr) || 0) * 3600 + (Number(mStr) || 0) * 60;
  return { dow, sec };
});

const BOSS_BY_DOW = { 3: 12015020, 6: 12015021, 0: 12015019 };
const BOSS_NAME = {
  12015019: "Yêu·Long Cốt Tinh",
  12015020: "Yêu·Kikyo",
  12015021: "Yêu·Sesshomaru"
};

// Hình và chiêu của từng boss, đúng như Boss Công Hội trong game
const BOSS_LOOK = {
  12015019: { LargePic: "hero_longgujing", NAId: 1001203, RAId: 1002203 },
  12015020: { LargePic: "hero_yulingjiegeng", NAId: 1001204, RAId: 1002204 },
  12015021: { LargePic: "hero_yaoquan", NAId: 1001205, RAId: 1002205 }
};

// Dữ liệu các máy chủ khác gửi sang
const peersMap = new Map();

export function setPeer(serverId, payload) {
  if (payload && payload.ok === true && payload.id) {
    peersMap.set(serverId, { ...payload, at: Date.now() });
  }
}

export function getPeers() {
  return peersMap;
}

export function peerFor(id) {
  const res = [];
  for (const [sId, p] of peersMap.entries()) {
    if (p && Number(p.id) === Number(id)) {
      res.push(p);
    }
  }
  return res;
}

// Tìm phiên trùm gần thời điểm hiện tại
export function sessionNear(now) {
  try {
    const todayNo = Math.floor((now + 25200) / 86400);
    const sessions = [];

    for (let dayNo = todayNo - 8; dayNo <= todayNo + 8; dayNo++) {
      const dow = (dayNo + 4) % 7;
      const dayStartSec = dayNo * 86400 - 25200;
      const d = new Date(dayNo * 86400 * 1000);
      const id = d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
      const bossId = BOSS_BY_DOW[dow] || 12015019;

      for (const slot of SLOTS) {
        if (slot.dow === dow) {
          const start = dayStartSec + slot.sec;
          const end = start + DURATION;
          if (feature2027On(start)) {
            sessions.push({ id, start, end, bossId });
          }
        }
      }
    }

    sessions.sort((a, b) => a.start - b.start);

    let cur = null;
    let last = null;
    let next = null;

    for (const s of sessions) {
      if (s.start <= now && now < s.end) {
        cur = s;
      }
      if (s.end <= now) {
        if (!last || s.end > last.end) {
          last = s;
        }
      }
      if (s.start > now) {
        if (!next || s.start < next.start) {
          next = s;
        }
      }
    }

    return { cur, last, next };
  } catch (e) {
    return { cur: null, last: null, next: null };
  }
}

// Khởi tạo HP mặc định dựa trên tổng chiến lực server
function firstHp(conn) {
  const curNow = nowTs();
  const cutoff = curNow - 3 * 86400;
  const rows = conn.execute("SELECT COALESCE(SUM(fap), 0) AS s FROM players WHERE last_login_time >= ?", [cutoff]).fetchall();
  const sum = Number(rows[0]?.s ?? rows[0]?.[0]) || 0;
  return Math.max(MIN_HP, Math.round(sum * 0.4));
}

// Đảm bảo dữ liệu phiên trùm tồn tại trong bộ nhớ dùng chung
export function ensureSession(conn, state, session) {
  if (!state.S) state.S = {};
  const sId = session.id;

  if (!state.S[sId]) {
    const knownIds = Object.keys(state.S)
      .map(Number)
      .filter(k => k < sId && (Number(state.S[k]?.Total) || 0) > 0);

    let hp = 0;
    if (knownIds.length > 0) {
      const maxPrevId = Math.max(...knownIds);
      const prevTotal = Number(state.S[maxPrevId].Total) || 0;
      hp = Math.max(MIN_HP, Math.round(prevTotal * 1.05));
    } else {
      hp = firstHp(conn);
    }

    state.S[sId] = {
      Hp: hp,
      P: {},
      Done: 0,
      Total: 0,
      Since: 0,
      Top: []
    };

    // Chỉ giữ 4 phiên mới nhất
    const allKeys = Object.keys(state.S).map(Number).sort((a, b) => b - a);
    if (allKeys.length > 4) {
      for (let i = 4; i < allKeys.length; i++) {
        delete state.S[allKeys[i]];
      }
    }
    mp.saveSharedState(conn, SCOPE, FEATURE, state);
  }

  return state.S[sId];
}

// Mở sổ của buổi đang diễn ra để mọi máy chủ cùng biết máu boss; trả true khi vừa tạo
export function openSession(conn, session) {
  const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
  if (state.S?.[session.id]) return false;
  ensureSession(conn, state, session);
  return true;
}

// Xuất thông tin phiên trùm cho server khác
export function exportSession(conn, id, serverId, now) {
  try {
    const sId = Number(id) || 0;
    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    const sData = state.S?.[sId];

    const yyyy = Math.floor(sId / 10000);
    const mm = Math.floor((sId % 10000) / 100);
    const dd = sId % 100;
    const dayStartSec = Math.floor(Date.UTC(yyyy, mm - 1, dd) / 1000) - 25200;
    const dow = (Math.floor((dayStartSec + 25200) / 86400) + 4) % 7;
    const matching = SLOTS.filter(s => s.dow === dow);
    let maxEnd = dayStartSec + DURATION;
    if (matching.length > 0) {
      maxEnd = Math.max(...matching.map(s => dayStartSec + s.sec + DURATION));
    }
    const closed = now >= maxEnd + 180;

    if (!sData) {
      return { ok: true, id: sId, serverId, hp: 0, closed, list: [] };
    }

    const hp = Number(sData.Hp) || 0;
    const playerIds = [];
    for (const pid of Object.keys(sData.P || {})) {
      const p = sData.P[pid];
      if ((Number(p?.N) || 0) > 0) {
        playerIds.push(pid);
      }
    }

    const pInfoMap = new Map();
    for (let i = 0; i < playerIds.length; i += 200) {
      const chunk = playerIds.slice(i, i + 200);
      if (chunk.length === 0) continue;
      const placeholders = chunk.map(() => "?").join(",");
      const rows = conn.execute(`SELECT player_id, player_name, lv FROM players WHERE player_id IN (${placeholders})`, chunk).fetchall();
      for (const r of rows) {
        const pid = String(r.player_id ?? r[0]);
        const name = String(r.player_name ?? r[1] ?? "");
        const lv = Number(r.lv ?? r[2]) || 0;
        pInfoMap.set(pid, { name, lv });
      }
    }

    const list = [];
    for (const pid of playerIds) {
      const p = sData.P[pid];
      const fights = Number(p?.N) || 0;
      const damage = Number(p?.D) || 0;
      if (fights > 0) {
        const info = pInfoMap.get(String(pid)) || { name: "", lv: 0 };
        list.push({
          p: pid,
          n: info.name,
          l: info.lv,
          s: serverId,
          d: damage,
          f: fights
        });
      }
    }

    list.sort((a, b) => b.d - a.d || String(a.p).localeCompare(String(b.p)));
    const trimmed = list.slice(0, 400);

    return { ok: true, id: sId, serverId, hp, closed, list: trimmed };
  } catch (e) {
    return { ok: false, id: Number(id) || 0, serverId, hp: 0, closed: true, list: [] };
  }
}

// Tổng hợp danh sách sát thương toàn bộ server
export function mergedList(conn, id, serverId, now) {
  try {
    const ownExport = exportSession(conn, id, serverId, now);
    const peers = peerFor(id);

    let hp = Number(ownExport.hp) || 0;
    if (Number(serverId) !== 1) {
      const s1Peer = peers.find(p => Number(p.serverId) === 1 && Number(p.hp) > 0);
      if (s1Peer) {
        hp = Number(s1Peer.hp) || 0;
      }
    }

    const pMap = new Map();
    for (const item of (ownExport.list || [])) {
      pMap.set(String(item.p), { ...item, p: item.p, d: Number(item.d) || 0, f: Number(item.f) || 0, s: item.s ?? serverId });
    }
    for (const peer of peers) {
      if (Array.isArray(peer.list)) {
        for (const item of peer.list) {
          if (!item || !item.p) continue;
          const pid = String(item.p);
          const d = Number(item.d) || 0;
          const existing = pMap.get(pid);
          if (!existing || d > existing.d) {
            pMap.set(pid, { ...item, p: item.p, d, f: Number(item.f) || 0, s: item.s ?? peer.serverId });
          }
        }
      }
    }

    const combined = Array.from(pMap.values());
    combined.sort((a, b) => b.d - a.d || String(a.p).localeCompare(String(b.p)));

    let total = 0;
    combined.forEach((row, idx) => {
      row.rank = idx + 1;
      total += Number(row.d) || 0;
    });

    return { rows: combined, total, hp };
  } catch (e) {
    return { rows: [], total: 0, hp: 0 };
  }
}

// Kiểm tra chấm đỏ Trùm Thế Giới
export function worldBossRedDot(conn, playerId, now = nowTs()) {
  try {
    const { cur } = sessionNear(now);
    if (!cur) return 0;

    const rows = conn.execute("SELECT lv FROM players WHERE player_id = ?", [playerId]).fetchall();
    if (!rows.length) return 0;
    const lv = Number(rows[0]?.lv ?? rows[0]?.[0]) || 0;
    if (lv < NEED_LV) return 0;

    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    const sData = state.S?.[cur.id];
    const fights = Number(sData?.P?.[playerId]?.N) || 0;
    return fights < MAX_FIGHTS ? 1 : 0;
  } catch (e) {
    return 0;
  }
}

const bossNoticeMap = new Map();

export function worldBossNotice(conn, playerId, now = nowTs()) {
  try {
    const id = sessionNear(now).cur?.id ?? 0;
    const last = bossNoticeMap.get(playerId);
    if (last === id) return null;
    if (bossNoticeMap.size > 20000) bossNoticeMap.clear();
    bossNoticeMap.set(playerId, id);
    if (id !== 0) {
      return worldBossRedDot(conn, playerId, now);
    } else {
      return last ? 0 : null;
    }
  } catch {
    return null;
  }
}

// Ghép danh sách vật phẩm phần thưởng
export function mergeResources(strings) {
  const map = new Map();
  for (const s of strings) {
    if (!s || typeof s !== "string") continue;
    const parts = s.split("||");
    for (const p of parts) {
      if (!p.trim()) continue;
      const [typeStr, modelStr, countStr] = p.split(",");
      const type = Number(typeStr) || 0;
      const model = Number(modelStr) || 0;
      const count = Number(countStr) || 0;
      const key = `${type}_${model}`;
      if (map.has(key)) {
        map.get(key).Count += count;
      } else {
        map.set(key, { ResourceTypeSub: type, ModelId: model, Count: count });
      }
    }
  }
  return Array.from(map.values());
}

// Hạng chung 1-3 thêm sách cấp V, 4-30 cấp IV; top 3 trong máy chủ thêm cấp IV. Ghép vào bảng để chữ hiện trên màn và quà gửi thư luôn giống nhau.
function withPetBooks(rows, start, topLv, nextLv) {
  if (!Array.isArray(rows) || !isPetSkillOpen(start)) return rows;
  const day = Math.floor((start + 25200) / 86400);
  return rows.map((r) => { const to = Number(r.To) || 0; const lv = to > 0 && to <= 3 ? topLv : to > 0 && to <= 30 ? nextLv : 0; const book = lv > 0 ? petSkillGiftStr(lv, day) : ""; return book ? { ...r, Reward: [book, r.Reward].filter(Boolean).join("||") } : r; });
}

// Lấy danh sách quà theo hạng và tiêu chí
export function giftFor(tables, { rank, localRank, fights, dead }) {
  const res = [];
  const basic = Array.isArray(tables.basic) ? tables.basic : [];
  const joinReward = basic.find(x => Number(x.Id) === 1)?.Reward || tables.Join || "";
  const killReward = basic.find(x => Number(x.Id) === 2)?.Reward || tables.Kill || "";

  if (fights > 0 && joinReward) {
    res.push(joinReward);
  }
  if (dead && fights >= MIN_KILL_FIGHTS && killReward) {
    res.push(killReward);
  }
  if (rank > 0 && Array.isArray(tables.rank)) {
    const rRow = tables.rank.find(r => Number(r.From) <= rank && rank <= Number(r.To));
    if (rRow?.Reward) res.push(rRow.Reward);
  }
  if (localRank > 0 && Array.isArray(tables.local)) {
    const lRow = tables.local.find(r => Number(r.From) <= localRank && localRank <= Number(r.To));
    if (lRow?.Reward) res.push(lRow.Reward);
  }
  return res;
}

export function isSettled(conn, id) {
  try {
    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    return Boolean(state.S?.[id]?.Done);
  } catch (e) {
    return false;
  }
}

export function waitingSince(conn, id) {
  try {
    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    return Number(state.S?.[id]?.Since) || 0;
  } catch (e) {
    return 0;
  }
}

// Quyết toán quà Trùm Thế Giới
export function settleWorldBoss(conn, now, { session, serverId, peersReady, allLoaded, missing }) {
  try {
    const id = session.id;
    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    const sData = state.S?.[id];

    if (!sData || sData.Done) {
      return { done: true, paid: 0 };
    }
    if (now < session.end + SETTLE_DELAY) {
      return { done: false, paid: 0 };
    }
    if (!sData.Paid) sData.Paid = {};

    if (!peersReady || !allLoaded) {
      if (!sData.Since) {
        sData.Since = now;
        mp.saveSharedState(conn, SCOPE, FEATURE, state);
      }
      let waiting = 0;
      for (const pId of Object.keys(sData.P || {})) {
        if ((Number(sData.P[pId]?.N) || 0) > 0) waiting++;
      }
      return { done: false, paid: 0, waiting };
    }

    const merged = mergedList(conn, id, serverId, now);
    const hp = merged.hp;
    const total = merged.total;
    const dead = total >= hp;

    const globalRankMap = new Map();
    merged.rows.forEach(r => globalRankMap.set(String(r.p), r.rank));

    const localRows = merged.rows.filter(r => String(r.s) === String(serverId));
    const localRankMap = new Map();
    localRows.forEach((r, idx) => localRankMap.set(String(r.p), idx + 1));

    const tables = {
      basic: rewardTable(conn, "worldboss.basic"),
      rank: withPetBooks(rewardTable(conn, "worldboss.rank"), session.start, 5, 4),
      local: withPetBooks(rewardTable(conn, "worldboss.local"), session.start, 4, 0)
    };

    const yyyy = Math.floor(id / 10000);
    const mm = String(Math.floor((id % 10000) / 100)).padStart(2, "0");
    const dd = String(id % 100).padStart(2, "0");
    const bossName = BOSS_NAME[session.bossId] || "Yêu·Long Cốt Tinh";
    const killText = dead ? "đã bị tiêu diệt" : "chưa bị tiêu diệt";

    let paid = 0;
    let failed = 0;

    for (const pId of Object.keys(sData.P || {})) {
      const p = sData.P[pId];
      if (!p || (Number(p.N) || 0) <= 0) continue;
      if (sData.Paid[pId]) {
        paid++;
        continue;
      }

      const rank = globalRankMap.get(String(pId)) || 0;
      const localRank = localRankMap.get(String(pId)) || 0;
      const ownDmg = Number(p.D) || 0;
      const resStrings = giftFor(tables, { rank, localRank, fights: Number(p.N) || 0, dead });
      const resources = mergeResources(resStrings);
      const content = `Buổi Đại Yêu Giáng Thế ngày ${dd}/${mm} (${bossName}) ${killText}. Bạn gây ${ownDmg.toLocaleString("vi-VN")} sát thương, hạng ${rank} toàn máy chủ, hạng ${localRank} trong máy chủ của bạn.`;

      try {
        sendRewardMail(conn, {
          target: pId,
          mode: "add",
          title: "Quà Đại Yêu Giáng Thế",
          content,
          resources
        });
        sData.Paid[pId] = 1;
        paid++;
        recordHistory(pId, {
          c: "qua",
          s: "worldboss:settle",
          n: { buoi: id, hang: rank, hang_rieng: localRank, sat_thuong: ownDmg }
        });
      } catch (errMail) {
        failed++;
        recordError({ kind: "sot_thuong", playerId: pId, source: "Đại Yêu Giáng Thế", message: "Không gửi được quà boss chung", detail: { buoi: id, hang: rank, loi: errMail?.message } });
      }
    }

    if (failed === 0) {
      sData.Done = 1;
      sData.Total = total;
      sData.Top = merged.rows.slice(0, 10).map(r => ({ n: r.n, s: r.s, d: r.d }));
      sData.Missing = missing;
    }

    mp.saveSharedState(conn, SCOPE, FEATURE, state);
    return { done: sData.Done === 1, paid, failed };
  } catch (e) {
    return { done: false, paid: 0, failed: 1 };
  }
}

// Xử lý RPC yêu cầu dịch vụ Trùm Thế Giới
export function handle_world_boss_rpc(conn, player_id, key, args, ctx) {
  if (!key || typeof key !== "string" || !key.startsWith("worldboss.")) {
    return null;
  }
  if (!player_id) {
    return err("Chưa đăng nhập");
  }

  const now = nowTs();
  if (!feature2027On(now)) {
    return err("Đại Yêu Giáng Thế chưa mở");
  }

  const serverId = mp.getPlayerServerId(conn, player_id);
  const { cur, last, next } = sessionNear(now);

  if (key === "worldboss.getinfo") {
    let shown = cur;
    if (!shown && last && now < last.end + 86400) {
      shown = last;
    }

    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    let hp = 0;
    let total = 0;
    let fightLeft = MAX_FIGHTS;
    let cheered = 0;
    let myDamage = 0;
    let myRank = 0;
    let myLocalRank = 0;
    let rankList = [];
    let localRankList = [];

    if (shown) {
      ensureSession(conn, state, shown);
      const sData = state.S[shown.id] || {};
      const merged = mergedList(conn, shown.id, serverId, now);
      hp = merged.hp || Number(sData.Hp) || 0; // máy chủ 1 quyết định máu boss
      total = sData.Done ? (Number(sData.Total) || 0) : merged.total;

      const pData = sData.P?.[player_id] || {};
      myDamage = Number(pData.D) || 0;
      const fightsUsed = Number(pData.N) || 0;
      fightLeft = Math.max(0, MAX_FIGHTS - fightsUsed);
      cheered = Number(pData.C) || 0;

      const gRow = merged.rows.find(r => String(r.p) === String(player_id));
      if (gRow) myRank = gRow.rank;

      const localRows = merged.rows.filter(r => String(r.s) === String(serverId));
      const lIndex = localRows.findIndex(r => String(r.p) === String(player_id));
      if (lIndex >= 0) myLocalRank = lIndex + 1;

      rankList = merged.rows.slice(0, 50).map(r => ({
        Rank: r.rank,
        Name: r.n,
        Lv: r.l,
        Zone: "S" + r.s,
        Damage: r.d
      }));

      localRankList = localRows.slice(0, 50).map((r, idx) => ({
        Rank: idx + 1,
        Name: r.n,
        Lv: r.l,
        Zone: "S" + r.s,
        Damage: r.d
      }));
    }

    const basicTable = rewardTable(conn, "worldboss.basic") || [];
    const joinReward = basicTable.find(x => Number(x.Id) === 1)?.Reward || "";
    const killReward = basicTable.find(x => Number(x.Id) === 2)?.Reward || "";

    const bossModelId = shown ? shown.bossId : (next ? next.bossId : 12015019);
    const bossName = BOSS_NAME[bossModelId] || "Yêu·Long Cốt Tinh";
    const red = worldBossRedDot(conn, player_id, now);
    const giftStart = shown ? shown.start : (next ? next.start : 0);

    return ok({
      Now: now,
      Open: cur ? 1 : 0,
      Id: shown ? shown.id : (next ? next.id : 0),
      StartTime: cur ? cur.start : (shown ? shown.start : (next ? next.start : 0)),
      EndTime: (cur || next) ? (cur || next).end : 0,
      NextStart: next ? next.start : 0,
      BossModelId: bossModelId,
      BossName: bossName,
      Hp: hp,
      Total: total,
      Dead: total >= hp && hp > 0 ? 1 : 0,
      MaxFight: MAX_FIGHTS,
      FightLeft: fightLeft,
      Cheered: cheered,
      CheerKC: CHEER_KC,
      CheerPct: CHEER_PCT,
      NeedLv: NEED_LV,
      MyDamage: myDamage,
      MyRank: myRank,
      MyLocalRank: myLocalRank,
      Rank: rankList,
      LocalRank: localRankList,
      Gifts: {
        Join: joinReward,
        Kill: killReward,
        Rank: withPetBooks(rewardTable(conn, "worldboss.rank"), giftStart, 5, 4),
        Local: withPetBooks(rewardTable(conn, "worldboss.local"), giftStart, 4, 0)
      }
    }, { RedDotInfo: { "12002": red } });
  }

  if (key === "worldboss.getfightinfo") {
    if (!cur) return err("Đại Yêu Giáng Thế chưa tới giờ");

    const pRows = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchall();
    const lv = Number(pRows[0]?.lv ?? pRows[0]?.[0]) || 0;
    if (lv < NEED_LV) return err("Cần đạt cấp 27");

    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    ensureSession(conn, state, cur);
    const sData = state.S[cur.id];
    if (!sData.P[player_id]) {
      sData.P[player_id] = { D: 0, N: 0, B: 0, C: 0 };
    }
    const pData = sData.P[player_id];
    const N = Number(pData.N) || 0;
    if (N >= MAX_FIGHTS) {
      return err("Bạn đã dùng hết 5 trận của buổi này");
    }

    if (!pData.F || pData.F.n !== N + 1) {
      pData.F = { n: N + 1, at: now };
    }
    mp.saveSharedState(conn, SCOPE, FEATURE, state);

    const hp = Number(sData.Hp) || MIN_HP;
    const fight = _round32g_fight_info(conn, player_id, ctx, cur.bossId, hp, false, true, "default", 1);
    const boss = fight.FightObjs[0].Heros[7];
    Object.assign(boss, BOSS_LOOK[cur.bossId], { NpcName: BOSS_NAME[cur.bossId], Quality: 15, RaceId: 0 });
    boss.AP = BOSS_AP;
    boss.DEF = BOSS_DEF;
    boss.HP = Math.trunc(hp);
    boss.MaxHP = Math.trunc(hp);
    boss.TotalHp = Math.trunc(hp);
    boss.IsBoss = true;
    fight.EnemyList[0] = boss;
    // Mỗi trận một dãy ngẫu nhiên riêng nhưng cố định, thoát ra vào lại không đổi được kết quả
    fight.FightObjs[0].RandNum = 1 + (cur.id * 7 + (N + 1) * 7919 + (Number(String(player_id).slice(-6)) || 0) * 31) % 9973;

    globalThis.__INU_PVP_JUDGE__?.startDamage?.(player_id, "wboss", fight);
    return ok({ FightInfo: fight });
  }

  if (key === "worldboss.fight") {
    let session = cur;
    if (!session && last && now < last.end + REPORT_GRACE) {
      session = last;
    }
    if (!session) {
      return err("Trận này đã được ghi nhận hoặc không còn hiệu lực");
    }

    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    const sData = state.S?.[session.id];
    const pData = sData?.P?.[player_id];
    const N = Number(pData?.N) || 0;

    if (!pData || !pData.F || pData.F.n !== N + 1) {
      return err("Trận này đã được ghi nhận hoặc không còn hiệu lực");
    }

    const claim = Math.max(0, Math.trunc(Number(args?.[2]) || 0));
    const judged = globalThis.__INU_PVP_JUDGE__?.damage?.(player_id, "wboss");

    let raw = 0;
    if (judged && typeof judged.value === "number") {
      raw = judged.value;
    } else {
      const fRows = conn.execute("SELECT fap FROM players WHERE player_id = ?", [player_id]).fetchall();
      const playerFap = Number(fRows[0]?.fap ?? fRows[0]?.[0]) || 0;
      raw = Math.min(claim, Math.max(20000, Math.trunc(playerFap * 0.3)));
    }

    const cheered = Boolean(pData.C);
    let dmg = Math.trunc(raw * (cheered ? 1 + CHEER_PCT / 100 : 1));
    dmg = Math.min(dmg, 9e12);

    pData.D = (Number(pData.D) || 0) + dmg;
    pData.N = N + 1;
    pData.B = Math.max(Number(pData.B) || 0, dmg);
    delete pData.F;

    mp.saveSharedState(conn, SCOPE, FEATURE, state);

    const merged = mergedList(conn, session.id, serverId, now);
    const hp = merged.hp || Number(sData.Hp) || 0;
    const fightLeft = Math.max(0, MAX_FIGHTS - pData.N);
    const red = worldBossRedDot(conn, player_id, now);

    return ok({
      BossInfo: {
        BossModelId: session.bossId,
        BossLv: 1,
        BossHp: Math.max(0, hp - merged.total),
        BossMaxHp: hp
      },
      HurtValue: dmg,
      Damage: dmg,
      MyDamage: pData.D,
      FightLeft: fightLeft,
      BaseGetGameResourceList: [],
      ExtraGetGameResource: {},
      IsSuccess: "True",
      Statu: 1
    }, { RedDotInfo: { "12002": red } });
  }

  if (key === "worldboss.cheer") {
    if (!cur) return err("Đại Yêu Giáng Thế chưa tới giờ");

    const pRows = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchall();
    const lv = Number(pRows[0]?.lv ?? pRows[0]?.[0]) || 0;
    if (lv < NEED_LV) return err("Cần đạt cấp 27");

    const state = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ S: {} }));
    ensureSession(conn, state, cur);
    const sData = state.S[cur.id];
    if (!sData.P[player_id]) {
      sData.P[player_id] = { D: 0, N: 0, B: 0, C: 0 };
    }
    const pData = sData.P[player_id];

    if (pData.C) {
      return err("Bạn đã cổ vũ buổi này rồi");
    }

    const [paid, av] = spend_currency(conn, player_id, "diamond", CHEER_KC);
    if (!paid) {
      return err("Không đủ 200 Kim Cương để cổ vũ");
    }

    pData.C = 1;
    mp.saveSharedState(conn, SCOPE, FEATURE, state);

    return ok({ Cheered: 1, CheerPct: CHEER_PCT }, av);
  }

  return null;
}
