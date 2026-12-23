import * as rules from "./pvp_inter_rules.js";
import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import { recordError } from "./error_log.js";
import { recordHistory } from "./player_history.js";

export const MIN_FIGHTS = 100;
export const SETTLE_DELAY = 1800;
export const PEER_WAIT = 72 * 3600;
export const GREAT_LV = 6;
export const GREAT_RATE = 3500;

export const TOP_REWARDS = [
  { from: 1, to: 1, kc: 70000, gold: 40000000, dan: 2000, manh: 200 },
  { from: 2, to: 2, kc: 50000, gold: 35000000, dan: 1800, manh: 150 },
  { from: 3, to: 3, kc: 40000, gold: 30000000, dan: 1500, manh: 120 },
  { from: 4, to: 10, kc: 30000, gold: 25000000, dan: 1200, manh: 100 },
  { from: 11, to: 20, kc: 25000, gold: 20000000, dan: 1000, manh: 80 },
  { from: 21, to: 30, kc: 20000, gold: 18000000, dan: 800, manh: 60 },
  { from: 31, to: 40, kc: 16000, gold: 16000000, dan: 700, manh: 50 },
  { from: 41, to: 50, kc: 13000, gold: 14000000, dan: 600, manh: 40 }
];

export const TIER_REWARDS = {
  1: [
    { kc: 300, gold: 1000000, dan: 20, manh: 0 },
    { kc: 400, gold: 1500000, dan: 30, manh: 0 },
    { kc: 500, gold: 2000000, dan: 40, manh: 0 }
  ],
  2: [
    { kc: 700, gold: 2500000, dan: 60, manh: 0 },
    { kc: 900, gold: 3000000, dan: 80, manh: 0 },
    { kc: 1100, gold: 3500000, dan: 100, manh: 0 }
  ],
  3: [
    { kc: 1500, gold: 4000000, dan: 120, manh: 0 },
    { kc: 1800, gold: 4500000, dan: 140, manh: 0 },
    { kc: 2200, gold: 5000000, dan: 160, manh: 0 }
  ],
  4: [
    { kc: 3000, gold: 6000000, dan: 200, manh: 0 },
    { kc: 3500, gold: 6500000, dan: 220, manh: 0 },
    { kc: 4000, gold: 7000000, dan: 240, manh: 0 },
    { kc: 4500, gold: 7500000, dan: 260, manh: 0 }
  ],
  5: [
    { kc: 5500, gold: 8000000, dan: 300, manh: 10 },
    { kc: 6500, gold: 9000000, dan: 350, manh: 15 },
    { kc: 7500, gold: 10000000, dan: 400, manh: 20 },
    { kc: 8500, gold: 11000000, dan: 450, manh: 25 },
    { kc: 10000, gold: 12000000, dan: 500, manh: 30 }
  ]
};

function resourcesOf(r) {
  const list = [];
  if (r.kc > 0) list.push({ ResourceTypeSub: 1111, ModelId: 0, Count: r.kc });
  if (r.gold > 0) list.push({ ResourceTypeSub: 1112, ModelId: 0, Count: r.gold });
  if (r.dan > 0) list.push({ ResourceTypeSub: 1605, ModelId: 16050065, Count: r.dan });
  if (r.manh > 0) list.push({ ResourceTypeSub: 1606, ModelId: 16061119, Count: r.manh });
  return list;
}

export function rewardFor(lv, rate, rank) {
  const cLv = Math.max(1, Math.min(6, Number(lv) || 1));
  const cRate = Number(rate) || 0;
  const cRank = Number(rank) || 0;

  if (cLv >= GREAT_LV) {
    if (cRank >= 1 && cRank <= 50) {
      let matched = TOP_REWARDS[TOP_REWARDS.length - 1];
      for (const entry of TOP_REWARDS) {
        if (cRank >= entry.from && cRank <= entry.to) {
          matched = entry;
          break;
        }
      }
      const tInfo = rules.tierInfo(GREAT_LV, cRate, cRank);
      return { tierName: tInfo.TierName, resources: resourcesOf(matched) };
    } else {
      const tier5List = TIER_REWARDS[5];
      const lastTier5 = tier5List[tier5List.length - 1];
      const tInfo = rules.tierInfo(GREAT_LV, cRate, 999);
      return { tierName: tInfo.TierName, resources: resourcesOf(lastTier5) };
    }
  } else {
    const tInfo = rules.tierInfo(cLv, cRate, cRank);
    const sub = Math.max(1, tInfo.Sub);
    const tierList = TIER_REWARDS[cLv] || TIER_REWARDS[1];
    const entry = tierList[sub - 1] || tierList[tierList.length - 1];
    return { tierName: tInfo.TierName, resources: resourcesOf(entry) };
  }
}

export function dueSeason(now) {
  const cur = rules.seasonInfo(now);
  if (!cur.SeasonId) return null;
  if (now < cur.BeginDate + SETTLE_DELAY) return null;
  const prev = rules.seasonInfo(cur.BeginDate - 1);
  if (!prev.SeasonId) return null;
  return { SeasonId: prev.SeasonId, EndDate: prev.EndDate };
}

export function hasSeasonEnded(seasonId, now) {
  const cur = rules.seasonInfo(now);
  if (!cur.SeasonId) return false;
  const sId = Number(seasonId);
  const curId = Number(cur.SeasonId);
  return Number.isInteger(sId) && sId > 0 && sId < curId;
}

export function seasonResult(info, seasonId) {
  if (!info) return null;
  const targetSeason = Number(seasonId);
  let src = null;

  if (Number(info.ArenaSeason) === targetSeason) {
    src = info;
  } else if (info.LastSeason && Number(info.LastSeason.SeasonId) === targetSeason) {
    src = info.LastSeason;
  }

  if (!src) return null;

  const rawLv = Number(src.Lv) || Number(src.Level) || 1;
  const lv = Math.max(1, Math.min(6, rawLv));
  const rate = Math.max(0, Number(src.Rate) || Number(src.Score) || 0);
  const fights = Number(src.TotalCount) || 0;

  return { lv, rate, fights };
}

export function listSeasonPlayers(conn, seasonId) {
  const rows = conn.execute(
    "SELECT f.player_id, f.data_json, p.player_name, p.server_id FROM player_feature_state f JOIN players p ON p.player_id = f.player_id WHERE f.feature = 'pvp_inter'",
    []
  ).fetchall();

  const results = [];
  for (const row of rows) {
    const playerId = String(row.player_id);
    if (mp.isBotPlayerId(playerId) || mp.isHostedGuestPlayerId(playerId) || mp.isQaPlayerId(playerId)) {
      continue;
    }

    let data = null;
    try {
      data = typeof row.data_json === "string" ? JSON.parse(row.data_json) : row.data_json;
    } catch (err) {
      recordError({
        kind: "sot_thuong",
        playerId,
        source: "Liên Server",
        message: "Dữ liệu đấu trường hỏng",
        detail: { error: err?.message }
      });
      continue;
    }

    const pvpInfo = data?.PVPinterInfo;
    const res = seasonResult(pvpInfo, seasonId);
    if (!res || res.fights <= 0) continue;

    results.push({
      playerId,
      name: row.player_name || "",
      serverId: Number(row.server_id) || 0,
      lv: res.lv,
      rate: res.rate,
      fights: res.fights
    });
  }

  return results;
}

export function greatPlayers(players) {
  const filtered = [];
  if (!Array.isArray(players)) return filtered;

  for (const p of players) {
    if (Number(p.lv) >= GREAT_LV && Number(p.rate) >= GREAT_RATE) {
      filtered.push({
        playerId: p.playerId,
        name: p.name,
        serverId: p.serverId,
        rate: p.rate,
        fights: p.fights
      });
    }
  }

  filtered.sort((a, b) => rules.compareInterRank({ rate: a.rate, fights: a.fights, pid: a.playerId }, { rate: b.rate, fights: b.fights, pid: b.playerId }));

  return filtered.slice(0, 60).map(p => ({
    playerId: p.playerId,
    name: p.name,
    serverId: p.serverId,
    rate: p.rate,
    fights: p.fights
  }));
}

export function mergeRanks(lists) {
  const all = [];
  if (Array.isArray(lists)) {
    for (const list of lists) {
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item && item.playerId && typeof item.rate === 'number') {
            all.push(item);
          }
        }
      }
    }
  }

  all.sort((a, b) => rules.compareInterRank({ rate: a.rate, fights: a.fights, pid: a.playerId }, { rate: b.rate, fights: b.fights, pid: b.playerId }));

  const seen = new Set();
  const unique = [];
  for (const item of all) {
    if (!seen.has(item.playerId)) {
      seen.add(item.playerId);
      unique.push(item);
    }
  }

  const ranks = new Map();
  unique.forEach((item, index) => {
    ranks.set(item.playerId, index + 1);
  });

  const top = unique.slice(0, 50).map((item, index) => ({
    ...item,
    rank: index + 1
  }));

  return { ranks, top };
}

const SEASON_SCOPE = "__pvp_inter_season__";
const SEASON_FEATURE = "settle";

export function isSeasonSettled(conn, seasonId) {
  const state = mp.loadSharedState(conn, SEASON_SCOPE, SEASON_FEATURE, () => ({ seasons: {} }));
  const s = state?.seasons?.[String(seasonId)];
  return !!(s && s.done);
}

// Lúc bắt đầu chờ máy chủ khác; 0 khi chưa chờ.
export function waitingSince(conn, seasonId) {
  const state = mp.loadSharedState(conn, SEASON_SCOPE, SEASON_FEATURE, () => ({ seasons: {} }));
  const s = state?.seasons?.[String(seasonId)];
  return Number(s?.since) || 0;
}

const mailErrorTracker = new Set();

export function settleSeason(conn, now, { seasonId, peerTops, allLoaded, missing = [] }) {
  const sKey = String(seasonId);
  const state = mp.loadSharedState(conn, SEASON_SCOPE, SEASON_FEATURE, () => ({ seasons: {} }));
  if (!state.seasons) state.seasons = {};

  if (!state.seasons[sKey]) {
    state.seasons[sKey] = { done: false, doneAt: 0, paid: 0, top: [], missing: [] };
  }

  const seasonState = state.seasons[sKey];
  if (seasonState.done) {
    return { done: true, paid: 0, waiting: 0, failed: 0 };
  }

  const players = listSeasonPlayers(conn, seasonId);
  const own = greatPlayers(players);

  let merged = null;
  if (Array.isArray(peerTops)) {
    merged = mergeRanks([own, ...peerTops]);
  }

  let paid = 0;
  let sent = 0;
  let waiting = 0;
  let failed = 0;

  for (const p of players) {
    if (p.fights < MIN_FIGHTS) continue;

    const marker = mp.loadSharedState(conn, p.playerId, "pvp_inter_season", () => ({ Paid: {} }));
    if (!marker.Paid) marker.Paid = {};

    if (marker.Paid[sKey]) {
      paid++;
      continue;
    }

    let rank = 0;
    if (p.lv >= GREAT_LV && p.rate >= GREAT_RATE) {
      if (merged === null || allLoaded !== true) {
        waiting++;
        continue;
      }
      rank = merged.ranks.get(p.playerId) || 0;
    }

    const { tierName, resources } = rewardFor(p.lv, p.rate, rank);

    try {
      admin_engine.sendRewardMail(conn, {
        target: p.playerId,
        mode: "add",
        title: `Quà mùa Đấu Liên Server - ${tierName}`,
        content: `Mùa giải đã kết thúc. Bạn đạt ${tierName}${rank > 0 && rank <= 50 ? ` (hạng ${rank} toàn máy chủ)` : ""} với ${p.rate} điểm sau ${p.fights} trận. Quà đã vào Khu Quà.`,
        resources
      });

      marker.Paid[sKey] = {
        at: now,
        lv: p.lv,
        rate: p.rate,
        fights: p.fights,
        rank,
        tier: tierName
      };

      const sortedKeys = Object.keys(marker.Paid).sort((a, b) => Number(b) - Number(a));
      if (sortedKeys.length > 6) {
        const keep = new Set(sortedKeys.slice(0, 6));
        for (const k of sortedKeys) {
          if (!keep.has(k)) delete marker.Paid[k];
        }
      }

      mp.saveSharedState(conn, p.playerId, "pvp_inter_season", marker);

      try {
        recordHistory(p.playerId, {
          c: "qua",
          s: "pvpinter:season",
          n: { mua: seasonId, bac: tierName, hang: rank, diem: p.rate, tran: p.fights }
        });
      } catch (_) {}

      paid++;
      sent++;
    } catch (err) {
      failed++;
      console.warn(`[PVPInterSeason] Lỗi gửi quà cho ${p.playerId}:`, err);
      const errKey = `${sKey}_${p.playerId}`;
      if (!mailErrorTracker.has(errKey)) {
        mailErrorTracker.add(errKey);
        recordError({
          kind: "sot_thuong",
          playerId: p.playerId,
          source: "Liên Server",
          message: "Không gửi được quà mùa",
          detail: { mua: seasonId, bac: tierName, hang: rank, loi: err?.message }
        });
      }
    }
  }

  const isDone = failed === 0 && waiting === 0 && allLoaded === true && merged !== null;

  if (isDone) {
    seasonState.done = true;
    seasonState.doneAt = now;
    seasonState.paid = paid;
    seasonState.top = merged.top;
    seasonState.missing = Array.isArray(missing) ? missing : [];
  } else {
    seasonState.paid = paid;
    if (!seasonState.since) seasonState.since = now;
  }

  const allSeasonKeys = Object.keys(state.seasons).sort((a, b) => Number(b) - Number(a));
  if (allSeasonKeys.length > 6) {
    const keepSeasons = new Set(allSeasonKeys.slice(0, 6));
    for (const k of allSeasonKeys) {
      if (!keepSeasons.has(k)) delete state.seasons[k];
    }
  }

  mp.saveSharedState(conn, SEASON_SCOPE, SEASON_FEATURE, state);

  return { done: isDone, paid: sent, waiting, failed };
}
