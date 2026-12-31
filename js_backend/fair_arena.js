import { _build_fighter_object } from "./rpc_economy_shops.js";
import { simulateQuickPvpTeams } from "./multiplayer_store.js";

// Danh sách tướng mặc định khi thiếu cấu hình
export const DEFAULT_IDS = [12011002, 12011003, 12011004, 12012005, 12013005, 12012004];
export const OLD_DEFAULT_IDS = [12011004, 12012005, 12013005, 12011003, 12012004, 12011002];

export function upgradeDefault(st) {
  if (!st || st.Arranged || !st.FairpvpFormationInfo) return false;
  const info = st.FairpvpFormationInfo;
  for (let i = 0; i < 6; i++) {
    if (Number(info[`Formation${i + 1}`]) !== OLD_DEFAULT_IDS[i]) {
      return false;
    }
  }
  for (let i = 0; i < 6; i++) {
    info[`Formation${i + 1}`] = DEFAULT_IDS[i];
  }
  return true;
}

// Chuẩn hóa 6 tướng theo đội hình người chơi, lấp chỗ trống nếu thiếu
export function fairIds(info, allowed = [], npc = {}) {
  const allowSet = new Set((allowed || []).map(Number));
  const picked = [];
  const pickedSet = new Set();

  for (let i = 1; i <= 6; i++) {
    const id = Number(info?.[`Formation${i}`]);
    if (id && allowSet.has(id) && npc[String(id)] && !pickedSet.has(id)) {
      picked.push(id);
      pickedSet.add(id);
    } else {
      picked.push(null);
    }
  }

  const pool = [...DEFAULT_IDS, ...(allowed || [])].map(Number);
  let poolIdx = 0;
  for (let i = 0; i < 6; i++) {
    if (picked[i] == null) {
      while (poolIdx < pool.length) {
        const cand = pool[poolIdx++];
        if (cand && npc[String(cand)] && !pickedSet.has(cand)) {
          picked[i] = cand;
          pickedSet.add(cand);
          break;
        }
      }
    }
  }
  return picked;
}

// Chọn ngẫu nhiên 6 tướng hợp lệ không trùng cho đối thủ bot
export function randomIds(allowed = [], npc = {}, rnd = Math.random) {
  const valid = (allowed || []).map(Number).filter(id => id && npc && npc[String(id)]);
  const unique = Array.from(new Set(valid));

  // Trộn danh sách tướng hợp lệ
  for (let i = unique.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [unique[i], unique[j]] = [unique[j], unique[i]];
  }

  const chosen = unique.slice(0, 6);
  if (chosen.length < 6) {
    const fakeInfo = {};
    chosen.forEach((id, idx) => {
      fakeInfo[`Formation${idx + 1}`] = id;
    });
    return fairIds(fakeInfo, allowed, npc);
  }
  return chosen;
}

// Tính tỉ lệ tăng thuộc tính theo số tướng cùng phe (1,2,3)
export function campBonus(ids = [], models = {}, campTbl = {}) {
  const counts = { 1: 0, 2: 0, 3: 0 };
  for (const id of ids) {
    const m = models?.[id] || models?.[String(id)];
    const race = Number(m?.raceID);
    if (race === 1 || race === 2 || race === 3) {
      counts[race] = (counts[race] || 0) + 1;
    }
  }
  const maxCount = Math.max(0, counts[1], counts[2], counts[3]);
  if (maxCount < 3) return 0;
  const n = Math.min(maxCount, 5);
  return Number(campTbl?.[String(n)]?.allAttrR || 0) / 10000;
}

// Dựng cấu trúc trận đấu chuẩn công bằng và dự đoán kết quả
export function buildFairFight(myIds, foeIds, { models, npc, camp, rnd = Math.random }) {
  const myK = 1 + campBonus(myIds, models, camp);
  const foeK = 1 + campBonus(foeIds, models, camp);

  let myTotalFsp = 0;
  let myTotalFap = 0;
  const myHeroes = myIds.map((id, idx) => {
    const slot = idx + 1;
    const r = npc?.[String(id)] || {};
    const hp = Math.trunc(Number(r.HP || 0) * myK);
    const ap = Math.trunc(Number(r.AP || 0) * myK);
    const def = Math.trunc(Number(r.DEF || 0) * myK);
    const fsp = Number(r.FSP || 0);
    const fap = Number(r.FAP || 0);
    myTotalFsp += fsp * myK;
    myTotalFap += fap * myK;
    return _build_fighter_object(models, id, hp, ap, def, fsp, slot, Number(r.Lv || 1), {
      isEnemy: false,
      step: Number(r.step || 0),
      prop: r,
      heroId: `fair_${slot}`,
    });
  });

  let foeTotalFsp = 0;
  let foeTotalFap = 0;
  const foeHeroes = foeIds.map((id, idx) => {
    const slot = idx + 7;
    const r = npc?.[String(id)] || {};
    const hp = Math.trunc(Number(r.HP || 0) * foeK);
    const ap = Math.trunc(Number(r.AP || 0) * foeK);
    const def = Math.trunc(Number(r.DEF || 0) * foeK);
    const fsp = Number(r.FSP || 0);
    const fap = Number(r.FAP || 0);
    foeTotalFsp += fsp * foeK;
    foeTotalFap += fap * foeK;
    return _build_fighter_object(models, id, hp, ap, def, fsp, slot, Number(r.Lv || 1), {
      isEnemy: true,
      step: Number(r.step || 0),
      prop: r,
      heroId: `fair_${slot}`,
    });
  });

  const myFsp = Math.round(myTotalFsp);
  const myFap = Math.round(myTotalFap);
  const foeFsp = Math.round(foeTotalFsp);
  const foeFap = Math.round(foeTotalFap);

  // Dự đoán kết quả phòng khi máy chủ không phản hồi chấm điểm
  const w = simulateQuickPvpTeams(myHeroes, foeHeroes, myFsp, foeFsp, myFap, foeFap, {}) ? 1 : 0;
  const heroes12 = [...myHeroes, ...foeHeroes];
  const randNum = Math.floor(rnd() * 2147483647) + 1;

  return {
    FightResult: w,
    IsWin: w,
    IsWinFight: w,
    Win: w === 1,
    Star: w ? 3 : 0,
    EnemyList: foeHeroes,
    ClientHeros: heroes12,
    FightObjs: [
      {
        Heros: heroes12,
        TeamData: [
          { Fsp: myFsp, Fap: myFap },
          { Fsp: foeFsp, Fap: foeFap },
        ],
        CombatRounds: 30,
        RandNum: randNum,
        IsPVP: true,
        StableRand: 1,
        Pets: [],
      },
    ],
  };
}

// Ghép đối thủ có điểm số gần nhất
export function pickNear(list, myScore, selfId, rnd = Math.random, n = 5) {
  if (!Array.isArray(list)) return null;
  const filtered = list.filter(item => item && String(item.PlayerId) !== String(selfId));
  if (filtered.length === 0) return null;

  const scoreVal = Number(myScore || 0);
  const getScore = x => Number(x.Score ?? x.Point ?? 0);
  filtered.sort((a, b) => Math.abs(getScore(a) - scoreVal) - Math.abs(getScore(b) - scoreVal));

  const pool = filtered.slice(0, n);
  const pickedIdx = Math.floor(rnd() * pool.length);
  return pool[pickedIdx] || null;
}
