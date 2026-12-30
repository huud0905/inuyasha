/**
 * PvP, Leaderboard, Lighten Star, and Glory RPCs (ported from rpc_pvp_social.py lines 1-995).
 */

import crypto from "node:crypto";
import { nowTs, uuid4 } from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import { settleFight, stabilize } from "./fight_replay.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import {
  R25_CONFIG,
  check_bag_capacity_for_rewards,
  err,
  grant_reward_list,
  load_feature_state,
  ok,
  parse_resource_str_to_reward,
  rank_fixtures,
  save_feature_state,
  spend_currency,
} from "./rpc_common.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";
import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import * as rules from "./pvp_inter_rules.js";
import { timesNum, welfareTimes } from "./event_effects.js";
import { mergeAvatarDiff, mergeAvatars } from "./avatar_merge.js";

function _isPlainObject(val) {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

export const _PVP_CURRENT_REWARD = [
  { ResourceTypeSub: 1115, ModelId: 0, Num: 200, Count: 200 },
  { ResourceTypeSub: 1112, ModelId: 0, Num: 5000, Count: 5000 },
];

export function _safe_int(val, defaultVal = 0) {
  if (val === null || val === undefined || typeof val === "object") {
    return defaultVal;
  }
  if (typeof val === "boolean") {
    return val ? 1 : 0;
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? Math.trunc(val) : defaultVal;
  }
  if (typeof val === "string") {
    const s = val.trim();
    if (!/^[+-]?\d+$/.test(s)) {
      return defaultVal;
    }
    const n = Number.parseInt(s, 10);
    return Number.isFinite(n) ? n : defaultVal;
  }
  return defaultVal;
}

export function _arg(data, idx, defaultVal = null) {
  if (Array.isArray(data) && idx >= 0 && idx < data.length) {
    return data[idx];
  }
  return defaultVal;
}

export function _fetch_player(conn, player_id) {
  const cur = conn.execute("SELECT * FROM players WHERE player_id = ?", [player_id]);
  const row = cur.fetchone();
  if (row == null) {
    return {
      player_id,
      name: `Player_${player_id}`,
      lv: 1,
      fap: 10000,
      gold: 0,
      diamond: 0,
      pvp_coin: 0,
      star_id: 0,
      star_count: 0,
      head_image_id: 12010001,
      fashion_model_id: 0,
    };
  }
  if (Array.isArray(row)) {
    const cols = (cur.description || []).map((d) => d[0]);
    if (cols.length > 0) {
      const obj = {};
      for (let i = 0; i < cols.length; i++) {
        obj[cols[i]] = row[i];
      }
      return obj;
    }
    return { player_id };
  }
  if (typeof row === "object") {
    return { ...row };
  }
  return { player_id };
}

export function _slot_entry_model_id(entry, defaultVal = 12010001) {
  const raw = _isPlainObject(entry) ? (entry.HeroModelId || entry.ModelId) : entry;
  return _safe_int(raw, defaultVal);
}

export function _slot_hero_models(slots) {
  const models = [];
  const list = Array.isArray(slots) ? slots : [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!_isPlainObject(s)) {
      continue;
    }
    const mid = _safe_int(s.ModelId || s.HeroModelId || 0);
    if (mid > 0) {
      models.push({ Id: String(s.HeroId || `slot_${i + 1}`), HeroModelId: mid });
    }
  }
  return models;
}

export function _round32g_rank_strings(row, fallbackServerId = 1) {
  const sName = row.ServerName || mp.getServerName(row.ServerId ?? fallbackServerId);
  row.ServerName = sName;
  row.Zone = row.Zone || sName;
  row.Guild = String(row.Guild ?? row.GuildName ?? "");
  row.GuildName = String(row.GuildName ?? row.Guild ?? "");
  row.Name = String(row.Name || "");
  return row;
}

export function _build_self_rank_row(conn, player_id, rank, ctx) {
  const player = _fetch_player(conn, player_id);
  const sid = _safe_int(player.server_id, 1);
  const sMeta = mp.getLiveServerMeta(conn, sid);
  const sName = sMeta.ServerName;
  const sShort = sMeta.ShortName || `S${sid}`;
  const { guild } = mp.getPlayerGuild(conn, player_id, sid);
  const gName = guild ? String(guild.Name || "") : "";
  const gId = guild ? String(guild.Id || "") : "";
  const build_slot_info = ctx && ctx.build_slot_info;
  const slots = typeof build_slot_info === "function" ? build_slot_info(conn, player_id) : [];
  const hero_models = _slot_hero_models(slots);
  const slot_head_id = hero_models.length > 0 ? _slot_entry_model_id(hero_models[0]) : 12010001;
  const head_id = _safe_int(player.head_image_id || slot_head_id);
  return _round32g_rank_strings({
    PlayerId: String(player_id),
    Name: player.player_name || player.name || `Player_${player_id}`,
    Lv: _safe_int(player.lv, 1),
    Exp: _safe_int(player.exp, 0),
    Vip: _safe_int(player.vip, 0),
    VIP: _safe_int(player.vip, 0),
    FAP: _safe_int(player.fap, 10000),
    TowerCount: _safe_int(player.tower_count, 0),
    StarCount: _safe_int(player.star_count, 0),
    Rank: rank,
    HeadImageId: head_id,
    FashionModelId: _safe_int(player.fashion_model_id, 0),
    StarId: _safe_int(player.star_id, 0),
    ServerId: sid,
    ServerName: sName,
    ServerShort: sShort,
    Zone: sName,
    Guild: gName,
    GuildName: gName,
    GuildId: gId,
    SlotHeroModelIdList: hero_models,
    IfAllowRank: 0,
    IsSelf: 1,
  }, sid);
}

let _NORMALIZED_FIXTURES_CACHE = null;

export function _normalize_fixtures() {
  if (_NORMALIZED_FIXTURES_CACHE) return _NORMALIZED_FIXTURES_CACHE;
  const raw = rank_fixtures() || [];
  const rows = [];
  for (let i = 0; i < raw.length; i++) {
    const idx = i + 1;
    const item = raw[i];
    const row = _isPlainObject(item) ? structuredClone(item) : {};
    if (row.PlayerId === undefined) row.PlayerId = `npc_${idx}`;
    if (row.Name === undefined) row.Name = `Đối thủ ${idx}`;
    if (row.Lv === undefined) row.Lv = Math.max(10, 60 - idx * 3);
    if (row.FAP === undefined) row.FAP = Math.max(5000, 120000 - idx * 8000);
    if (row.Rank === undefined) row.Rank = idx;
    if (row.HeadImageId === undefined) row.HeadImageId = 12010001;
    if (row.FashionModelId === undefined) row.FashionModelId = 0;
    if (row.StarId === undefined) row.StarId = 0;
    if (row.SlotHeroModelIdList === undefined) {
      row.SlotHeroModelIdList = [{ Id: "npc_slot_1", HeroModelId: 12010001 }];
    }
    const models = row.SlotHeroModelIdList;
    if (Array.isArray(models)) {
      for (let j = 0; j < models.length; j++) {
        const mid = models[j];
        if (typeof mid === "number" && Number.isInteger(mid)) {
          models[j] = { Id: `npc_${idx}_${j + 1}`, HeroModelId: mid };
        }
      }
    }
    rows.push(_round32g_rank_strings(row));
  }
  _NORMALIZED_FIXTURES_CACHE = rows;
  return rows;
}

// ---------------------------------------------------------------------------
// 1. PvP / Arena / PvPShop / GDDH
// ---------------------------------------------------------------------------

function _pvp_utc7_day(ts = nowTs()) {
  return Math.floor((ts + 7 * 3600) / 86400);
}

function _normalize_pvp_shop_info(rawShop, now = nowTs()) {
  const catalog = apk_full_parity_engine.get_pvp_shop_catalog();
  const today = _pvp_utc7_day(now);
  const existingByShopId = new Map();
  let changed = false;
  if (Array.isArray(rawShop) && rawShop.length > 0) {
    for (const entry of rawShop) {
      if (!entry || typeof entry !== "object") continue;
      const sid = _safe_int(entry.ShopId || entry.Id || entry.ID, 0);
      if (sid > 0) existingByShopId.set(sid, entry);
      else changed = true;
    }
  } else {
    changed = true;
  }

  if (catalog.length > 0) {
    const out = catalog.map((cat) => {
      const prev = existingByShopId.get(cat.ShopId);
      const prevDay = _safe_int(prev?.LastBuyDay, today);
      const dailyReset = prev && prevDay !== today;
      if (!prev || prev.ShopId !== cat.ShopId || prev.NeedPVPCoin !== cat.NeedPVPCoin || prev.TypeId !== cat.TypeId || dailyReset) {
        changed = true;
      }
      return {
        ...cat,
        BuyNum: dailyReset ? 0 : Math.max(0, _safe_int(prev?.BuyNum, 0)),
        BuyTotalNum: Math.max(0, _safe_int(prev?.BuyTotalNum, 0)),
        LastBuyDay: today,
      };
    });
    return { list: out, changed };
  }

  const raw_shop = (R25_CONFIG && R25_CONFIG.arenaShop) || [];
  let raw_items = _isPlainObject(raw_shop) ? Object.values(raw_shop) : (Array.isArray(raw_shop) ? raw_shop : []);
  const fallback = raw_items.map((entry, i) => {
    const idx = i + 1;
    const item = _isPlainObject(entry) ? { ...entry } : { Id: idx, ModelId: _safe_int(entry, 16050001) };
    const sid = _safe_int(item.ShopId || item.Id || item.ID, idx);
    const price = _safe_int(item.NeedPVPCoin ?? item.Price ?? item.Cost ?? item.PVPCoin, 100);
    const tid = _safe_int(item.TypeId ?? item.ResourceTypeSub, 1605);
    return {
      ...item,
      Id: sid,
      ShopId: sid,
      TypeId: tid,
      ResourceTypeSub: tid,
      ModelId: _safe_int(item.ModelId || item.GoodsModelId, 16050001),
      Num: Math.max(1, _safe_int(item.Num ?? item.Count, 1)),
      Count: Math.max(1, _safe_int(item.Count ?? item.Num, 1)),
      Price: price,
      NeedPVPCoin: price,
      BuyNum: _safe_int(item.BuyNum, 0),
      BuyTotalNum: _safe_int(item.BuyTotalNum, 0),
      PerMaxNum: _safe_int(item.PerMaxNum, 0),
      TotalMaxNum: _safe_int(item.TotalMaxNum, 0),
      NeedRank: _safe_int(item.NeedRank, 0),
      NeedStep: _safe_int(item.NeedStep, 1),
      LastBuyDay: today,
    };
  });
  return { list: fallback, changed: true };
}

export function _seed_pvp_shop() {
  return _normalize_pvp_shop_info([], nowTs()).list;
}

function _build_arena_current_reward(step, rank, playerLv) {
  const row = apk_full_parity_engine.get_pvp_rank_reward_row(step, rank);
  if (!row) {
    return [
      { ResourceTypeSub: 1115, ModelId: 0, Num: 0, Count: 0 },
      { ResourceTypeSub: 1112, ModelId: 0, Num: 0, Count: 0 },
    ];
  }
  const coin = Math.max(0, _safe_int(row.PVPCoin, 200));
  const rawGold = Math.max(0, _safe_int(row.rawGold, 100));
  const lv = Math.max(1, _safe_int(playerLv, 1));
  const gold = Math.min(Number.MAX_SAFE_INTEGER, rawGold * lv);
  return [
    { ResourceTypeSub: 1115, ModelId: 0, Num: coin, Count: coin },
    { ResourceTypeSub: 1112, ModelId: 0, Num: gold, Count: gold },
  ];
}

function _next_arena_reward_window(now) {
  const DAY = 86400;
  const TARGET_OFFSET_UTC = 15 * 3600; // 22:00 UTC+7
  const dayStart = Math.floor(now / DAY) * DAY;
  let start = dayStart + TARGET_OFFSET_UTC;
  if (start <= now) start += DAY;
  // End < Start prevents the client lockout check (currTime >= Start && currTime <= End)
  // from ever blocking Arena challenges while keeping the countdown to 22:00 working.
  return { RewardTimeStart: start, RewardTimeEnd: start - 1 };
}

export function _default_pvp_state() {
  const now = nowTs();
  const rewardWindow = _next_arena_reward_window(now);
  const opponents = _normalize_fixtures().map((fx) => ({ ...fx }));
  const used_ranks = new Set();
  for (const opp of opponents) {
    let r = _safe_int(opp.Rank, 1);
    if (r === 7 || used_ranks.has(r)) {
      let maxRank = 7;
      for (const u of used_ranks) {
        if (u > maxRank) maxRank = u;
      }
      r = maxRank + 1;
    }
    opp.Rank = r;
    used_ranks.add(r);
  }
  return {
    Rank: 7,
    RankAssigned: false,
    HistoryMaxRank: 7,
    HistoryMaxStep: 1,
    RefreshDate: now,
    RewardTimeStart: rewardWindow.RewardTimeStart,
    RewardTimeEnd: rewardWindow.RewardTimeEnd,
    PVPShopInfo: _seed_pvp_shop(),
    opponents,
  };
}

export function _build_arena_view(conn, player_id, state, ctx) {
  const player = _fetch_player(conn, player_id);
  const sid = _safe_int(player.server_id, 1);
  const my_rank = Math.max(1, _safe_int(state.Rank, 7));
  const my_step = Math.max(1, Math.min(5, _safe_int(state.HistoryMaxStep, 1)));
  const self_row = _build_self_rank_row(conn, player_id, my_rank, ctx);

  // Merge real players on the same server first, then pad with stored/bot opponents
  const realPeers = mp.listRealPlayers(conn, { serverId: sid, excludePlayerId: player_id, limit: 25 });
  const mergedMap = new Map();
  const usedRanks = new Set([my_rank]);
  let nextRank = 1;
  const allocRank = (preferred) => {
    let r = _safe_int(preferred, 0);
    if (r > 0 && !usedRanks.has(r)) {
      usedRanks.add(r);
      return r;
    }
    while (usedRanks.has(nextRank)) nextRank += 1;
    usedRanks.add(nextRank);
    return nextRank++;
  };

  const peerPvpRanks = new Map();
  const peerIds = realPeers.map((p) => String(p.PlayerId || "")).filter(Boolean);
  if (peerIds.length > 0 && conn) {
    try {
      const ph = peerIds.map(() => "?").join(",");
      const pfsRows = conn
        .execute(
          `SELECT player_id, data_json FROM player_feature_state WHERE feature = 'pvp' AND player_id IN (${ph})`,
          peerIds
        )
        .fetchall();
      for (const pr of pfsRows) {
        try {
          const parsed = JSON.parse(pr.data_json || "{}");
          const rk = _safe_int(parsed?.Rank, 0);
          if (rk > 0) peerPvpRanks.set(String(pr.player_id), rk);
        } catch {}
      }
    } catch {}
  }

  const pool = [];
  for (const peer of realPeers) {
    const pid = String(peer.PlayerId);
    const preferredRank = peerPvpRanks.get(pid) || 0;
    if (preferredRank > 0 && !usedRanks.has(preferredRank)) {
      usedRanks.add(preferredRank);
      mergedMap.set(pid, {
        ...peer,
        Rank: preferredRank,
        IfAllowRank: my_rank === 1 || preferredRank < my_rank ? 1 : 0,
        IsSelf: 0,
      });
    } else {
      pool.push({
        pid,
        fap: _safe_int(peer.FAP, 1),
        make: (r) => ({
          ...peer,
          Rank: r,
          IfAllowRank: my_rank === 1 || r < my_rank ? 1 : 0,
          IsSelf: 0,
        }),
      });
    }
  }

  for (const opp of state.opponents || []) {
    const pid = String(opp.PlayerId || "");
    if (!pid || pid === String(player_id) || mergedMap.has(pid) || pool.some((entry) => entry.pid === pid)) continue;
    const row = _round32g_rank_strings({ ...opp }, sid);
    pool.push({
      pid,
      fap: _safe_int(row.FAP, 1),
      make: (r) => {
        row.Rank = r;
        row.IfAllowRank = my_rank === 1 || r < my_rank ? 1 : 0;
        row.IsSelf = 0;
        return row;
      },
    });
  }

  const myFap = Math.max(1, _safe_int(self_row.FAP, 1));
  const freeAbove = [];
  for (let r = 1; r < my_rank; r += 1) {
    if (!usedRanks.has(r)) freeAbove.push(r);
  }

  const chosen = [...pool]
    .sort((a, b) =>
      Math.abs(Math.log(Math.max(1, a.fap) / myFap)) -
      Math.abs(Math.log(Math.max(1, b.fap) / myFap))
    )
    .slice(0, freeAbove.length)
    .sort((a, b) => b.fap - a.fap);

  for (let i = 0; i < chosen.length; i += 1) {
    const { pid, make } = chosen[i];
    const r = freeAbove[i];
    usedRanks.add(r);
    mergedMap.set(pid, make(r));
  }

  const chosenEntries = new Set(chosen);
  const remaining = pool.filter((entry) => !chosenEntries.has(entry)).sort((a, b) => b.fap - a.fap);
  for (const { pid, make } of remaining) {
    const r = allocRank(0);
    mergedMap.set(pid, make(r));
  }

  const rank_list = Array.from(mergedMap.values());
  rank_list.push(self_row);
  rank_list.sort((a, b) => _safe_int(a.Rank, 999999) - _safe_int(b.Rank, 999999));

  const now = nowTs();
  const rewardWindow = _next_arena_reward_window(now);
  const shopNorm = _normalize_pvp_shop_info(state.PVPShopInfo, now);
  return {
    Rank: my_rank,
    HistoryMaxStep: my_step,
    HistoryMaxRank: Math.max(1, Math.min(my_rank, _safe_int(state.HistoryMaxRank, my_rank))),
    RefreshDate: _safe_int(state.RefreshDate, now),
    RewardTimeStart: rewardWindow.RewardTimeStart,
    RewardTimeEnd: rewardWindow.RewardTimeEnd,
    PVPShopInfo: shopNorm.list,
    PVPCoin: _safe_int(player.pvp_coin, 0),
    CurrentReward: _build_arena_current_reward(my_step, my_rank, _safe_int(player.lv, 1)),
    RankList: rank_list,
  };
}

function settleArenaDaily(conn, now) {
  const slot = Math.floor((now + 9 * 3600) / 86400);
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "arena_rank_settled", () => ({ Slot: 0 }));
  if (Number(st.Slot) >= slot) return;
  st.Slot = slot;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "arena_rank_settled", st);

  const rows = conn.execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'pvp'").fetchall();
  let attempted = 0;
  for (const { player_id, data_json } of rows) {
    if (attempted >= 500) break;
    try {
      const state = JSON.parse(data_json);
      if (!state || state.RankAssigned === false) continue;
      const rank = typeof state.Rank === "string" ? Number(state.Rank) : state.Rank;
      if (!Number.isSafeInteger(rank) || rank <= 0) continue;

      const player = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
      if (!player) continue;

      const step = Math.max(1, Math.min(5, _safe_int(state.HistoryMaxStep, 1)));
      const resources = _build_arena_current_reward(step, rank, player.lv)
        .filter(({ Num }) => Num > 0)
        .map(({ ResourceTypeSub, Num }) => ({ ResourceTypeSub, ModelId: 0, Count: Num }));
      if (resources.length === 0) continue;

      attempted += 1;
      admin_engine.sendRewardMail(conn, {
        target: String(player_id),
        title: "Quà Xếp Hạng Đấu Trường",
        content: `Phần thưởng xếp hạng đấu trường hôm nay (hạng ${rank}).`,
        resources,
      });
    } catch (error) {
      console.error("settleArenaDaily player failed", player_id, error);
    }
  }
}

function _reconcile_pvp_last_fight(conn, player_id, state, ctx, finalWin) {
  const lf = state.lastFight;
  settleFight(conn, player_id, "pvp", lf, finalWin === 1);
  const serverWin = _safe_int(lf.serverWin, 0);
  let av = {};
  let outRewards = undefined;

  if (finalWin !== serverWin) {
    const targetPid = String(lf.targetId || "");
    const targetRank = Math.max(1, _safe_int(lf.targetRank, 0));
    const myRankBefore = _safe_int(lf.myRankBefore, 0);
    const step = Math.max(1, Math.min(5, _safe_int(lf.step, _safe_int(state.HistoryMaxStep, 1))));

    if (finalWin === 1) {
      const oldMaxRank = Math.max(1, _safe_int(state.HistoryMaxRank, myRankBefore || _safe_int(state.Rank, 7)));
      let firstRankExtras = [];
      if (myRankBefore > 0 && targetRank > 0 && targetRank < myRankBefore && _safe_int(state.Rank, 0) === myRankBefore) {
        state.Rank = targetRank;
        for (const opp of state.opponents || []) {
          if (String(opp.PlayerId) === targetPid) {
            opp.Rank = myRankBefore;
          }
        }
        if (targetPid && !mp.isBotPlayerId(targetPid)) {
          const peerState = load_feature_state(conn, targetPid, "pvp", _default_pvp_state);
          if (_safe_int(peerState.Rank, 0) === targetRank) {
            peerState.Rank = myRankBefore;
            save_feature_state(conn, targetPid, "pvp", peerState);
          }
        }
        if (targetRank < oldMaxRank) {
          state.HistoryMaxRank = targetRank;
          firstRankExtras = apk_full_parity_engine.get_pvp_first_rank_rewards_delta(oldMaxRank, step, targetRank);
        }
      }
      state.WinCount = (Number(state.WinCount) || 0) + 1;
      lf.serverWin = 1;
      lf.synced = true;
      save_feature_state(conn, player_id, "pvp", state);

      // Hệ số Danh Vọng lấy lúc vào trận, sự kiện hết giữa chừng vẫn trả đúng số đã hứa
      const prestige = Math.max(1, Number(lf.prestigeTimes) || 1);
      const diffRewardGroup = {
        PlayerAttr: [
          { ResourceTypeSub: 1112, ModelId: 0, Num: 1000, Count: 1000 },
          { ResourceTypeSub: 1115, ModelId: 0, Num: timesNum(250, prestige) - timesNum(100, prestige), Count: timesNum(250, prestige) - timesNum(100, prestige) },
          ...firstRankExtras,
        ],
        Goods: [{ ResourceTypeSub: 1605, ModelId: 16050001, GoodsModelId: 16050001, Num: 1, Count: 1 }],
      };
      av = grant_reward_list(conn, player_id, [diffRewardGroup], ctx) || {};
      outRewards = [
        {
          PlayerAttr: [
            { ResourceTypeSub: 1112, ModelId: 0, Num: 1500, Count: 1500 },
            { ResourceTypeSub: 1115, ModelId: 0, Num: timesNum(250, prestige), Count: timesNum(250, prestige) },
            ...firstRankExtras,
          ],
          Goods: [{ ResourceTypeSub: 1605, ModelId: 16050001, GoodsModelId: 16050001, Num: 1, Count: 1 }],
        },
      ];
      return { av, outRewards };
    } else {
      if (myRankBefore > 0 && targetRank > 0 && targetRank < myRankBefore && _safe_int(state.Rank, 0) === targetRank) {
        state.Rank = myRankBefore;
        for (const opp of state.opponents || []) {
          if (String(opp.PlayerId) === targetPid) {
            opp.Rank = targetRank;
          }
        }
        if (targetPid && !mp.isBotPlayerId(targetPid)) {
          const peerState = load_feature_state(conn, targetPid, "pvp", _default_pvp_state);
          if (_safe_int(peerState.Rank, 0) === myRankBefore) {
            peerState.Rank = targetRank;
            save_feature_state(conn, targetPid, "pvp", peerState);
          }
        }
      }
      state.WinCount = Math.max(0, (Number(state.WinCount) || 0) - 1);
      lf.serverWin = 0;
    }
  }

  lf.synced = true;
  save_feature_state(conn, player_id, "pvp", state);
  return { av, outRewards };
}

export function _handle_pvp(conn, player_id, key, data, ctx) {
  const now = nowTs();
  try {
    settleArenaDaily(conn, now);
  } catch (error) {
    console.error("settleArenaDaily failed", error);
  }
  const state = load_feature_state(conn, player_id, "pvp", _default_pvp_state);
  if (state.RankAssigned === false) {
    try {
      const agg = conn.execute("SELECT MAX(CAST(json_extract(data_json,'$.Rank') AS INTEGER)) AS m, COUNT(*) AS c FROM player_feature_state WHERE feature = 'pvp' AND player_id != ?", [player_id]).fetchone();
      const m = _safe_int(agg?.m, 0);
      const c = _safe_int(agg?.c, 0);
      const newRank = Math.max(m, c) + 1;
      state.Rank = newRank;
      state.HistoryMaxRank = newRank;
    } catch {}
    state.RankAssigned = true;
    save_feature_state(conn, player_id, "pvp", state);
  }
  const shopNorm = _normalize_pvp_shop_info(state.PVPShopInfo, now);
  if (shopNorm.changed) {
    state.PVPShopInfo = shopNorm.list;
    save_feature_state(conn, player_id, "pvp", state);
  } else {
    state.PVPShopInfo = shopNorm.list;
  }

  if (key === "pvp.getpvpinfo") {
    return ok(_build_arena_view(conn, player_id, state, ctx));
  }

  if (key === "pvp.refresh") {
    const refreshCd = temp_unlimited_config.is_unlimited() ? 0 : 10;
    if (_safe_int(state.RefreshDate, 0) > now + 2) {
      return err("Đang trong thời gian hồi làm mới");
    }
    state.RefreshDate = now + refreshCd;
    if (!Array.isArray(state.opponents) || state.opponents.length === 0) {
      state.opponents = _normalize_fixtures().map((fx) => ({ ...fx }));
    }
    save_feature_state(conn, player_id, "pvp", state);
    return ok(_build_arena_view(conn, player_id, state, ctx));
  }

  if (key === "pvp.pvpfight") {
    if (state.lastFight && !state.lastFight.synced) {
      const prevV = globalThis.__INU_PVP_JUDGE__?.verdict(player_id, "pvp") ?? null;
      const prevServerWin = _safe_int(state.lastFight.serverWin, 0);
      if (prevV !== null && prevV !== prevServerWin) {
        _reconcile_pvp_last_fight(conn, player_id, state, ctx, prevV);
      }
    }
    const opp_id = _arg(data, 0);
    const req_rank = _safe_int(_arg(data, 1), 0);
    const my_rank = Math.max(1, _safe_int(state.Rank, 7));
    const my_step = Math.max(1, Math.min(5, _safe_int(state.HistoryMaxStep, 1)));

    const arena_before = _build_arena_view(conn, player_id, state, ctx);
    let target_opp = null;
    if (opp_id !== null && opp_id !== undefined && String(opp_id).trim() !== "") {
      for (const opp of arena_before.RankList || []) {
        if (String(opp.PlayerId) === String(player_id)) continue;
        if (String(opp.PlayerId) === String(opp_id)) {
          target_opp = opp;
          break;
        }
      }
    }
    if (!target_opp && req_rank > 0) {
      for (const opp of arena_before.RankList || []) {
        if (String(opp.PlayerId) === String(player_id)) continue;
        if (_safe_int(opp.Rank) === req_rank) {
          target_opp = opp;
          break;
        }
      }
    }
    if (!target_opp || String(target_opp.PlayerId) === String(player_id)) {
      return err("Không tìm thấy đối thủ hợp lệ để khiêu chiến");
    }

    const staCost = apk_full_parity_engine.get_pvp_sta_cost();
    const [staOk, staAv] = spend_currency(conn, player_id, "sta", staCost);
    if (!staOk) {
      return err("Không đủ Thể lực/Tinh lực để khiêu chiến");
    }

    // Authoritative opponent rank always comes from server target_opp, never forged req_rank
    const opp_rank = Math.max(1, _safe_int(target_opp.Rank, my_rank));
    const target_pid = String(target_opp.PlayerId);
    const fight_payload = mp.buildRealOpponentFightInfo(
      conn,
      player_id,
      target_pid,
      ctx,
      target_opp?.HeadImageId ?? 12011005,
      target_opp?.FAP ?? 30000,
      "pvp",
      target_opp
    );
    stabilize(fight_payload, data);
    const isWin = fight_payload.IsWinFight === 1;
    const winInt = isWin ? 1 : 0;

    const oldMaxRank = Math.max(1, _safe_int(state.HistoryMaxRank, my_rank));
    let firstRankExtras = [];
    if (isWin && opp_rank > 0 && opp_rank < my_rank) {
      state.Rank = opp_rank;
      for (const opp of state.opponents || []) {
        if (String(opp.PlayerId) === target_pid) {
          opp.Rank = my_rank;
        }
      }
      if (target_pid && !mp.isBotPlayerId(target_pid)) {
        const peerState = load_feature_state(conn, target_pid, "pvp", _default_pvp_state);
        peerState.Rank = my_rank;
        save_feature_state(conn, target_pid, "pvp", peerState);
      }
      if (opp_rank < oldMaxRank) {
        state.HistoryMaxRank = opp_rank;
        firstRankExtras = apk_full_parity_engine.get_pvp_first_rank_rewards_delta(oldMaxRank, my_step, opp_rank);
      }
    }

    if (target_pid && target_pid !== String(player_id)) {
      mp.recordEnemyAttack(conn, player_id, target_pid, "pvp");
    }

    const prestigeTimes = welfareTimes(conn, 4413); // Phúc Lợi Đấu Trường
    const prestigeGain = timesNum(isWin ? 250 : 100, prestigeTimes);
    state.lastFight = {
      prestigeTimes,
      fightId: uuid4(),
      targetId: target_pid,
      targetRank: opp_rank,
      targetName: String(target_opp.Name ?? target_opp.PlayerName ?? ""),
      myRankBefore: my_rank,
      step: my_step,
      serverWin: winInt,
      synced: false,
      ts: now,
    };

    state.TotalFights = (Number(state.TotalFights) || 0) + 1;
    if (isWin) state.WinCount = (Number(state.WinCount) || 0) + 1;
    save_feature_state(conn, player_id, "pvp", state);
    globalThis.__INU_PVP_JUDGE__?.start(player_id, "pvp", fight_payload, winInt);

    const playerAttrs = [
      { ResourceTypeSub: 1112, ModelId: 0, Num: isWin ? 1500 : 500, Count: isWin ? 1500 : 500 },
      { ResourceTypeSub: 1115, ModelId: 0, Num: prestigeGain, Count: prestigeGain },
      ...firstRankExtras,
    ];
    const reward_group = {
      PlayerAttr: playerAttrs,
      Goods: isWin
        ? [{ ResourceTypeSub: 1605, ModelId: 16050001, GoodsModelId: 16050001, Num: 1, Count: 1 }]
        : [],
    };
    const avGrant = grant_reward_list(conn, player_id, [reward_group], ctx) || {};
    const av = mergeAvatars(staAv || {}, avGrant || {});

    const arena_view = arena_before;
    const playerAfter = _fetch_player(conn, player_id);
    if (isWin && opp_rank > 0 && opp_rank < my_rank) {
      arena_view.Rank = state.Rank;
      arena_view.HistoryMaxRank = state.HistoryMaxRank;
      arena_view.CurrentReward = _build_arena_current_reward(my_step, state.Rank, _safe_int(playerAfter.lv, 1));
      for (const row of arena_view.RankList || []) {
        const rpid = String(row.PlayerId || "");
        if (rpid === String(player_id)) {
          row.Rank = opp_rank;
          row.IfAllowRank = 0;
        } else if (rpid === target_pid) {
          row.Rank = my_rank;
        }
        row.IfAllowRank = rpid !== String(player_id) && (state.Rank === 1 || _safe_int(row.Rank, 999999) < state.Rank) ? 1 : 0;
      }
      arena_view.RankList.sort((a, b) => _safe_int(a.Rank, 999999) - _safe_int(b.Rank, 999999));
    }
    if (av.PVPCoin !== undefined) arena_view.PVPCoin = av.PVPCoin;
    return ok(
      {
        ...arena_view,
        FightToken: state.lastFight.fightId,
        FightResult: winInt,
        IsWin: winInt,
        IsWinFight: winInt,
        Win: isWin,
        FightInfo: fight_payload,
        BaseGetGameResourceList: [reward_group],
      },
      av
    );
  }

  if (key === "pvp.pvpfightsync") {
    const reqTargetId = String(_arg(data, 0, "") || "");
    const actualWin = _safe_int(_arg(data, 2, 0), 0) === 1;
    const reqFightToken = String(_arg(data, 3, "") || "");
    const lf = state.lastFight;
    const serverWin = lf ? _safe_int(lf.serverWin, 0) : 0;
    const v = globalThis.__INU_PVP_JUDGE__?.verdict(player_id, "pvp") ?? null;
    let finalWin = serverWin;
    let rejectedWin = false;
    let av = {};
    let outRewards = undefined;
    const age = lf ? now - _safe_int(lf.ts, 0) : -1;
    const tokenOk = !reqFightToken || !lf?.fightId || String(lf.fightId) === reqFightToken;

    if (
      lf &&
      !lf.synced &&
      tokenOk &&
      age >= 0 &&
      age <= 600 &&
      reqTargetId &&
      String(lf.targetId) === reqTargetId
    ) {
      finalWin = v === null ? serverWin : v;
      if (finalWin !== serverWin) {
        const rec = _reconcile_pvp_last_fight(conn, player_id, state, ctx, finalWin);
        av = rec.av;
        outRewards = rec.outRewards;
      } else {
        lf.synced = true;
        save_feature_state(conn, player_id, "pvp", state);
      }
      rejectedWin = actualWin && finalWin === 0;
    }
    const arena_view = _build_arena_view(conn, player_id, state, ctx);
    if (av.PVPCoin !== undefined) arena_view.PVPCoin = av.PVPCoin;
    return ok(
      {
        ...arena_view,
        FightResult: finalWin,
        IsWin: finalWin,
        IsWinFight: finalWin,
        Win: finalWin === 1,
        BaseGetGameResourceList: outRewards,
        ...(rejectedWin ? { ServerVerified: "Lose" } : {}),
      },
      av
    );
  }

  if (key === "pvp.pvpfightforonekey") {
    const targetId = String(_arg(data, 0, "") || "");
    const targetRank = _safe_int(_arg(data, 1, 0), 0);
    const myRank = Math.max(1, _safe_int(state.Rank, 7));
    const arenaCheck = _build_arena_view(conn, player_id, state, ctx);
    const validList = Array.isArray(arenaCheck?.RankList) ? arenaCheck.RankList : [];
    let matchedTarget = validList.find(
      (r) => (targetId && String(r.PlayerId) === targetId) || (targetRank > 0 && _safe_int(r.Rank, 0) === targetRank)
    );
    if (!matchedTarget && !targetId && targetRank <= 0) {
      const others = validList.filter((r) => String(r.PlayerId) !== String(player_id));
      const lower = others.filter((r) => _safe_int(r.Rank, 0) > myRank).sort((a, b) => _safe_int(a.Rank, 0) - _safe_int(b.Rank, 0));
      matchedTarget = lower[0] || others[0] || null;
    }
    // Client (ArenaHomeScene:requestOneKeyChallenge) gửi {} và danh sách chỉ chứa đối thủ hạng cao hơn,
    // nên không bắt buộc có mục tiêu: nếu client chỉ định mục tiêu thì mới kiểm tra nó không phải chính mình.
    if (matchedTarget && String(matchedTarget.PlayerId) === String(player_id)) {
      return err("Đối thủ không tồn tại hoặc không hợp lệ!");
    }
    const staCost = apk_full_parity_engine.get_pvp_sta_cost() * 5;
    const [staOk, staAv] = spend_currency(conn, player_id, "sta", staCost);
    if (!staOk) {
      return err("Không đủ Thể lực/Tinh lực để càn quét 5 lần");
    }
    const sweepPrestige = timesNum(1250, welfareTimes(conn, 4413));
    const reward_group = {
      PlayerAttr: [
        { ResourceTypeSub: 1112, ModelId: 0, Num: 7500, Count: 7500 },
        { ResourceTypeSub: 1115, ModelId: 0, Num: sweepPrestige, Count: sweepPrestige },
      ],
      Goods: [{ ResourceTypeSub: 1605, ModelId: 16050001, GoodsModelId: 16050001, Num: 5, Count: 5 }],
    };
    const avGrant = grant_reward_list(conn, player_id, [reward_group], ctx) || {};
    const av = mergeAvatars(staAv || {}, avGrant || {});
    const arena_view = _build_arena_view(conn, player_id, state, ctx);
    return ok(
      {
        ...arena_view,
        TargetId: targetId || undefined,
        FightCount: 5,
        BaseGetGameResourceList: [reward_group],
      },
      av
    );
  }

  if (key === "pvp.getpvptopranklist") {
    const arena_view = _build_arena_view(conn, player_id, state, ctx);
    const myStep = Math.max(1, Math.min(5, _safe_int(state.HistoryMaxStep, 1)));
    const stepTitles = ["", "Tân Binh", "Tinh Anh", "Cao Thủ", "Tông Sư", "Chí Tôn"];
    const stepFapBase = [0, 25000, 65000, 140000, 280000, 520000];
    const topRankList = [1, 2, 3, 4, 5].map((step) => {
      if (step === myStep) {
        return { Step: step, RankList: arena_view.RankList };
      }
      const rows = (arena_view.RankList || []).slice(0, 10).map((row, idx) => ({
        ...row,
        PlayerId: `pvp_step${step}_npc_${idx + 1}`,
        Name: `${stepTitles[step]} #${idx + 1}`,
        Rank: idx + 1,
        Step: step,
        FAP: Math.max(10000, stepFapBase[step] - idx * Math.floor(stepFapBase[step] * 0.06)),
        Lv: Math.min(120, 25 + step * 15 - Math.floor(idx / 2)),
        IsSelf: 0,
        IfAllowRank: 0,
      }));
      return { Step: step, RankList: rows };
    });
    return ok({
      RankList: arena_view.RankList,
      TopRankList: topRankList,
    });
  }

  if (key === "pvpshop.pvpshopbuy") {
    const shop_id = _safe_int(_arg(data, 0), 0);
    const count = _safe_int(_arg(data, 1), 1);
    if (shop_id <= 0 || count <= 0 || count > 9999) {
      return err("Tham số đổi thưởng không hợp lệ");
    }
    const shop_list = state.PVPShopInfo || [];
    let target_item = null;
    for (const entry of shop_list) {
      const eid = _safe_int(entry.ShopId || entry.Id || entry.ID, 0);
      if (eid === shop_id) {
        target_item = entry;
        break;
      }
    }
    if (target_item === null) {
      return err("Vật phẩm không tồn tại trong cửa hàng");
    }

    const myStep = Math.max(1, _safe_int(state.HistoryMaxStep, 1));
    const myMaxRank = Math.max(1, _safe_int(state.HistoryMaxRank, _safe_int(state.Rank, 10000)));
    const needStep = _safe_int(target_item.NeedStep, 1);
    const needRank = _safe_int(target_item.NeedRank, 0);
    if (myStep < needStep) {
      return err(`Cần đạt bậc ${needStep} Đấu Trường để đổi vật phẩm này`);
    }
    if (needRank > 0 && myStep === needStep && myMaxRank > needRank) {
      return err(`Cần đạt hạng cao nhất ${needRank} để đổi vật phẩm này`);
    }

    const perMax = _safe_int(target_item.PerMaxNum, 0);
    const totalMax = _safe_int(target_item.TotalMaxNum, 0);
    const curDaily = _safe_int(target_item.BuyNum, 0);
    const curTotal = _safe_int(target_item.BuyTotalNum, 0);
    if (perMax > 0 && curDaily + count > perMax) {
      return err("Đã đạt giới hạn đổi hôm nay");
    }
    if (totalMax > 0 && curTotal + count > totalMax) {
      return err("Đã đạt giới hạn tổng số lần đổi");
    }

    const rawPrice = target_item.NeedPVPCoin ?? target_item.Price ?? target_item.Cost ?? target_item.PVPCoin ?? 100;
    const unit_cost = Math.max(0, _safe_int(rawPrice, 100));
    const total_cost = unit_cost * count;
    if (!Number.isSafeInteger(total_cost)) {
      return err("Số lượng đổi vượt quá giới hạn an toàn");
    }

    const model_id = _safe_int(target_item.ModelId || target_item.GoodsModelId || 16050001, 16050001);
    const item_num = Math.max(1, _safe_int(target_item.Num || target_item.Count, 1)) * count;
    const res_sub = _safe_int(
      target_item.TypeId ?? target_item.ResourceTypeSub ?? (model_id >= 10000 ? Math.floor(model_id / 10000) : 1605),
      1605
    );
    const reward_group = parse_resource_str_to_reward(`${res_sub},${model_id},${item_num}`);
    const capCheck = check_bag_capacity_for_rewards(conn, player_id, [reward_group]);
    if (capCheck && !capCheck.ok) return err(capCheck.error || "Túi đồ đã đầy");

    let av_spend = {};
    if (total_cost > 0) {
      const [success, spendRes] = spend_currency(conn, player_id, "pvp_coin", total_cost);
      av_spend = spendRes || {};
      if (!success) {
        return err("Không đủ điểm đấu trường");
      }
    }

    target_item.BuyNum = curDaily + count;
    target_item.BuyTotalNum = curTotal + count;
    target_item.LastBuyDay = _pvp_utc7_day(now);
    save_feature_state(conn, player_id, "pvp", state);

    const av_grant = grant_reward_list(conn, player_id, [reward_group], ctx) || {};
    const av = mergeAvatars(av_spend || {}, av_grant || {});
    return ok(
      {
        PVPShopInfo: shop_list,
        BaseGetGameResourceList: [reward_group],
      },
      av
    );
  }

  return null;
}

// ---------------------------------------------------------------------------
// 2. Leaderboard & Formations
// ---------------------------------------------------------------------------

export function _default_leaderboard_state() {
  return { praised_types: [], praise_day: 0 };
}

function _load_leaderboard_praises(conn) {
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
  return _isPlainObject(raw) ? raw : {};
}

function _get_leaderboard_praise_day() {
  return _pvp_utc7_day(nowTs());
}

function _normalize_leaderboard_scope(rank_type, rawScope) {
  const s = String(rawScope ?? "").trim().toLowerCase();
  if (s === "friends" || s === "friend" || s === "2") return "friends";
  if (rank_type === 3) return "cross";
  if (rawScope === true || rawScope === 1 || s === "cross" || s === "1" || s === "true" || s === "all") {
    return "cross";
  }
  return "server";
}

function _is_cross_server_scope(rank_type, rawScope) {
  return _normalize_leaderboard_scope(rank_type, rawScope) === "cross";
}

function _build_guild_leaderboard_rows(conn, player_id, { crossServer = false, friendsOnly = false, targetServerId = 0 } = {}) {
  const player = _fetch_player(conn, player_id);
  const mySid = _safe_int(player.server_id, 1);
  const viewSid = !crossServer && !friendsOnly && targetServerId > 0 ? targetServerId : mySid;
  const liveServers = mp.getLiveServers(conn);
  const scanAll = crossServer || friendsOnly;
  const serverIds = scanAll
    ? [...new Set([mySid, ...liveServers.map((s) => s.ServerID)])]
    : [viewSid];

  let friendSet = null;
  if (friendsOnly) {
    const inbox = mp.loadFriendInbox(conn, player_id);
    friendSet = new Set([String(player_id), ...((inbox && Array.isArray(inbox.friendIds)) ? inbox.friendIds.map(String) : [])]);
  }

  const allPlayerRows = conn
    .execute(
      scanAll
        ? "SELECT player_id, player_name, server_id, lv, vip, fap, head_image_id, fashion_model_id FROM players WHERE is_new_player = 0"
        : "SELECT player_id, player_name, server_id, lv, vip, fap, head_image_id, fashion_model_id FROM players WHERE is_new_player = 0 AND server_id = ?",
      scanAll ? [] : [viewSid]
    )
    .fetchall();
  const playerById = new Map();
  for (const r of allPlayerRows) {
    if (mp.isHostedGuestPlayerId(r.player_id) || mp.isQaPlayerId(r.player_id)) continue;
    playerById.set(String(r.player_id), r);
  }

  const praises = _load_leaderboard_praises(conn);
  const rows = [];
  let myGuildId = "";
  for (const sid of serverIds) {
    const sMeta = mp.getLiveServerMeta(conn, sid);
    const reg = mp.loadGuildRegistry(conn, sid);
    if (sid === mySid) {
      myGuildId = String(reg.memberToGuild[String(player_id)] || "");
    }
    const membersByGuild = new Map();
    for (const [mpid, gid] of Object.entries(reg.memberToGuild || {})) {
      const gKey = String(gid || "");
      if (!gKey) continue;
      let arr = membersByGuild.get(gKey);
      if (!arr) {
        arr = [];
        membersByGuild.set(gKey, arr);
      }
      arr.push(String(mpid));
    }
    for (const [gid, g] of Object.entries(reg.guilds || {})) {
      if (!g || typeof g !== "object") continue;
      const memberPids = membersByGuild.get(gid) || [];
      if (friendSet) {
        const leaderCheck = String(g.LeaderId || g.LeaderPlayerId || "");
        const hasFriend =
          (leaderCheck && friendSet.has(leaderCheck)) ||
          memberPids.some((mpid) => friendSet.has(String(mpid)));
        if (!hasFriend) continue;
      }
      let totalFap = 0;
      let leaderRow = null;
      const leaderId = String(g.LeaderId || g.LeaderPlayerId || "");
      if (leaderId && playerById.has(leaderId)) {
        leaderRow = playerById.get(leaderId);
      }
      for (const mpid of memberPids) {
        const pr = playerById.get(mpid);
        if (!pr) continue;
        totalFap += Math.max(0, _safe_int(pr.fap, 0));
        if (!leaderRow || _safe_int(pr.fap, 0) > _safe_int(leaderRow.fap, 0)) {
          if (!leaderId || mpid === leaderId) leaderRow = pr;
        }
      }
      if (!leaderRow && memberPids.length > 0) {
        leaderRow = playerById.get(memberPids[0]) || null;
      }
      const memberCount = Math.max(memberPids.length, _safe_int(g.MemberCount, 0));
      const guildLv = Math.max(1, _safe_int(g.Lv, 1));
      const guildFund = Math.max(0, _safe_int(g.GuildFundTotal ?? g.Fund, 0));
      const displayFap = totalFap > 0 ? totalFap : guildLv * 50000 + memberCount * 10000;
      const lpid = leaderRow ? String(leaderRow.player_id) : (leaderId || String(player_id));
      const praiseKey = `guild:${sid}:${gid}`;
      rows.push({
        Id: gid,
        GuildId: gid,
        PlayerId: lpid,
        IsGuildRow: 1,
        Name: String(g.Name || `Công Hội ${gid.slice(0, 6)}`),
        GuildName: String(g.Name || `Công Hội ${gid.slice(0, 6)}`),
        Guild: String(g.Name || ""),
        LeaderName: String(leaderRow?.player_name || g.LeaderName || "Hội Trưởng"),
        Lv: guildLv,
        GuildLv: guildLv,
        MemberCount: memberCount,
        GuildFund: guildFund,
        FAP: displayFap,
        Vip: _safe_int(leaderRow?.vip, 0),
        HeadImageId: _safe_int(leaderRow?.head_image_id, 12010001),
        FashionModelId: _safe_int(leaderRow?.fashion_model_id, 0),
        ServerId: sid,
        ServerName: sMeta.ServerName,
        ServerShort: sMeta.ShortName || `S${sid}`,
        Zone: sMeta.ServerName,
        PraiseKey: praiseKey,
        PraiseNum: _safe_int(praises[praiseKey], _safe_int(praises[lpid], 0)),
        IsSelf: sid === mySid && myGuildId && gid === myGuildId ? 1 : 0,
      });
    }
  }

  rows.sort(
    (a, b) =>
      _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0) ||
      _safe_int(b.GuildLv, 0) - _safe_int(a.GuildLv, 0) ||
      _safe_int(b.MemberCount, 0) - _safe_int(a.MemberCount, 0)
  );
  let myRankRow = null;
  for (let i = 0; i < rows.length; i++) {
    rows[i].Rank = i + 1;
    if (rows[i].IsSelf === 1) myRankRow = rows[i];
  }
  const topRows = rows.slice(0, 50);
  return { rows: topRows, myRankRow, totalCount: rows.length };
}

function _compare_inter_rows(a, b) { const pick = (r) => ({ rate: _safe_int(r.Rate, 0), fights: _safe_int(r.InterFights, 0), fap: _safe_int(r.FAP, 0), pid: String(r.PlayerId || r.Id || "") }); return rules.compareInterRank(pick(a), pick(b)); }
export function sort_and_rank_leaderboard_rows(rows, rank_type, myPlayerId = "") {
  const list = Array.isArray(rows) ? rows : [];
  const rt = _safe_int(rank_type, 1);
  if (rt === 2) {
    list.sort(
      (a, b) =>
        _safe_int(b.Lv, 0) - _safe_int(a.Lv, 0) ||
        _safe_int(b.Exp, 0) - _safe_int(a.Exp, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rt === 3) {
    list.sort(_compare_inter_rows);
  } else if (rt === 4) {
    list.sort(
      (a, b) =>
        _safe_int(b.TopHeroFAP, 0) - _safe_int(a.TopHeroFAP, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rt === 5) {
    list.sort(
      (a, b) =>
        _safe_int(b.TotalFund, 0) - _safe_int(a.TotalFund, 0) ||
        _safe_int(b.Vip, 0) - _safe_int(a.Vip, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rt === 6) {
    list.sort(
      (a, b) =>
        _safe_int(b.CultivateScore, 0) - _safe_int(a.CultivateScore, 0) ||
        _safe_int(b.TotalStep, 0) - _safe_int(a.TotalStep, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rt === 7) {
    list.sort(
      (a, b) =>
        _safe_int(b.TowerCount, 0) - _safe_int(a.TowerCount, 0) ||
        _safe_int(b.UnchartedPrestige, 0) - _safe_int(a.UnchartedPrestige, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rt === 8) {
    list.sort(
      (a, b) =>
        _safe_int(b.StarCount, 0) - _safe_int(a.StarCount, 0) ||
        _safe_int(b.Lv, 0) - _safe_int(a.Lv, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rt === 9) {
    list.sort(
      (a, b) =>
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0) ||
        _safe_int(b.GuildLv ?? b.Lv, 0) - _safe_int(a.GuildLv ?? a.Lv, 0) ||
        _safe_int(b.MemberCount, 0) - _safe_int(a.MemberCount, 0)
    );
  } else if (rt === 10) {
    list.sort(
      (a, b) =>
        _safe_int(b.PraiseNum, 0) - _safe_int(a.PraiseNum, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else {
    list.sort((a, b) => _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0));
  }

  let myRankRow = null;
  const myPidStr = String(myPlayerId || "");
  for (let i = 0; i < list.length; i++) {
    list[i].Rank = i + 1;
    list[i].Id = String(list[i].Id || list[i].PlayerId || "");
    if (rt === 3 && rules.isV2(nowTs())) list[i].TierName = rules.tierInfo(_safe_int(list[i].PVPInterLv, 1), _safe_int(list[i].Rate, 120), i + 1).TierName;
    if (myPidStr && String(list[i].PlayerId || "") === myPidStr) {
      myRankRow = list[i];
    }
  }
  return { rows: list.slice(0, 50), myRankRow, totalCount: list.length };
}

export function _build_leaderboard_rows(
  conn,
  player_id,
  rank_type,
  ctx,
  { crossServer = false, friendsOnly = false, targetServerId = 0, withMeta = false, noFallbackBots = false, localOnly = false } = {}
) {
  const hasSelf = Boolean(player_id && String(player_id).trim() !== "");
  const player = hasSelf ? _fetch_player(conn, player_id) : { server_id: targetServerId || 1 };
  const mySid = _safe_int(player.server_id, targetServerId || 1);
  const isFriends = Boolean(friendsOnly);
  const isCross = !isFriends && Boolean(crossServer || rank_type === 3);
  const viewSid = !isCross && !isFriends && targetServerId > 0 ? targetServerId : mySid;

  if (rank_type === 9) {
    const gRes = _build_guild_leaderboard_rows(conn, player_id, {
      crossServer: isCross,
      friendsOnly: isFriends,
      targetServerId: viewSid,
    });
    if (withMeta) return gRes;
    return gRes.rows;
  }

  let friendSet = null;
  if (isFriends && hasSelf) {
    const inbox = mp.loadFriendInbox(conn, player_id);
    friendSet = new Set([String(player_id), ...((inbox && Array.isArray(inbox.friendIds)) ? inbox.friendIds.map(String) : [])]);
  }

  const realRows = mp.listRealPlayers(conn, {
    serverId: isCross || isFriends ? null : viewSid,
    excludePlayerId: hasSelf ? player_id : null,
    limit: 200,
    includeRemote: !localOnly,
  });

  const seen = new Set();
  const combined = [];
  if (hasSelf && (isCross || isFriends || viewSid === mySid)) {
    const pvp_state = load_feature_state(conn, player_id, "pvp", _default_pvp_state);
    const my_rank = _safe_int(pvp_state.Rank, 7);
    const self_row = _build_self_rank_row(conn, player_id, my_rank, ctx);
    seen.add(String(player_id));
    combined.push(self_row);
  }
  for (const r of realRows) {
    const pid = String(r.PlayerId);
    if (seen.has(pid)) continue;
    if (friendSet && !friendSet.has(pid)) continue;
    seen.add(pid);
    combined.push(r);
  }
  // Only append fallback NPC fixtures on normal server/cross boards if fewer than 10 players (never on Friends or Peer snapshot queries)
  const PAD_LEADERBOARD_WITH_BOTS = false;
  if (PAD_LEADERBOARD_WITH_BOTS && !isFriends && !noFallbackBots && combined.length < 10) {
    const viewSrvMeta = mp.getLiveServerMeta(conn, viewSid);
    for (const fx of _normalize_fixtures()) {
      if (combined.length >= 15) break;
      const pid = String(fx.PlayerId);
      if (seen.has(pid)) continue;
      seen.add(pid);
      combined.push({
        ...fx,
        ServerId: viewSid,
        ServerName: viewSrvMeta.ServerName,
        ServerShort: viewSrvMeta.ShortName || `S${viewSid}`,
        Zone: viewSrvMeta.ServerName,
        IsBot: 1,
      });
    }
  }

  const sid = viewSid;

  const praises = _load_leaderboard_praises(conn);
  const realPids = combined
    .map((r) => String(r.PlayerId || ""))
    .filter((pid) => pid && !mp.isBotPlayerId(pid) && !pid.startsWith("npc_"));

  // Hydrate persistent PraiseNum on all rows
  for (const r of combined) {
    const pid = String(r.PlayerId || "");
    r.PraiseNum = _safe_int(praises[pid], 0);
    if (!r.ServerShort) {
      const rSid = _safe_int(r.ServerId, sid);
      r.ServerShort = mp.getLiveServerMeta(conn, rSid).ShortName || `S${rSid}`;
    }
  }

  if (rank_type === 2) {
    // Cấp Độ
    combined.sort(
      (a, b) =>
        _safe_int(b.Lv, 0) - _safe_int(a.Lv, 0) ||
        _safe_int(b.Exp, 0) - _safe_int(a.Exp, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rank_type === 3) {
    // PvP Liên Server
    const pInterMap = new Map();
    if (realPids.length > 0 && conn) {
      try {
        const ph = realPids.map(() => "?").join(",");
        const pfsRows = conn
          .execute(
            `SELECT player_id, data_json FROM player_feature_state WHERE feature = 'pvp_inter' AND player_id IN (${ph})`,
            realPids
          )
          .fetchall();
        for (const pr of pfsRows) {
          try {
            const parsed = JSON.parse(pr.data_json || "{}");
            if (parsed?.PVPinterInfo) pInterMap.set(String(pr.player_id), parsed.PVPinterInfo);
          } catch {}
        }
      } catch {}
    }
    for (const r of combined) {
      const rawPi = pInterMap.get(String(r.PlayerId || ""));
      const pi = rules.isV2(nowTs()) ? rules.effectiveInfo(rawPi, nowTs()) : rawPi;
      let lv = _safe_int(pi?.Lv, 1);
      if (lv === 100) lv = 8;
      else if (lv > 20) lv -= 20;
      lv = Math.max(1, Math.min(8, lv));
      const rate = _safe_int(pi?.Rate, 120);
      const total = Math.max(0, _safe_int(pi?.TotalCount, 0));
      const wins = Math.max(0, _safe_int(pi?.WinCount, 0));
      r.InterFights = total;
      r.PVPInterLv = lv;
      r.Rate = rate;
      r.Score = rate;
      r.WinRate = total > 0 ? Math.round((wins * 100) / total) : _safe_int(r.WinRate, 50);
    }
    combined.sort(_compare_inter_rows);
  } else if (rank_type === 4) {
    // Tướng Mạnh Nhất: ưu tiên slot FAP thực tế từ player_slots, kết hợp player_heroes
    const topSlotMap = new Map();
    const heroCountMap = new Map();
    const heroFallbackMap = new Map();
    if (realPids.length > 0 && conn) {
      try {
        const ph = realPids.map(() => "?").join(",");
        const sRows = conn
          .execute(
            `SELECT player_id, hero_model_id, fap FROM player_slots
             WHERE player_id IN (${ph}) AND COALESCE(hero_model_id, 0) > 0`,
            realPids
          )
          .fetchall();
        for (const sr of sRows) {
          const rpid = String(sr.player_id ?? sr[0] ?? "");
          const hmid = _safe_int(sr.hero_model_id ?? sr[1], 0);
          const sfap = _safe_int(sr.fap ?? sr[2], 0);
          const prev = topSlotMap.get(rpid);
          if (!prev || sfap > prev.fap) {
            topSlotMap.set(rpid, { modelId: hmid, fap: sfap });
          }
        }
        const hRows = conn
          .execute(
            `SELECT player_id, COUNT(*) AS cnt, MAX(hp + ap * 4 + def * 3) AS top_p
             FROM player_heroes WHERE player_id IN (${ph}) GROUP BY player_id`,
            realPids
          )
          .fetchall();
        for (const hRow of hRows) {
          const rpid = String(hRow.player_id ?? hRow[0] ?? "");
          heroCountMap.set(rpid, _safe_int(hRow.cnt ?? hRow[1], 0));
          heroFallbackMap.set(rpid, _safe_int(hRow.top_p ?? hRow[2], 0));
        }
      } catch {}
    }
    for (const row of combined) {
      const pid = String(row.PlayerId || "");
      const slotBest = topSlotMap.get(pid);
      const fallbackScore = heroFallbackMap.get(pid) || Math.floor(_safe_int(row.FAP, 0) / Math.max(1, (row.SlotHeroModelIdList || []).length));
      row.TopHeroFAP = slotBest && slotBest.fap > 0 ? slotBest.fap : fallbackScore;
      row.TopHeroModelId = (slotBest && slotBest.modelId > 0) ? slotBest.modelId : _safe_int(row.HeadImageId, 12010001);
      row.HeroCount = heroCountMap.get(pid) || (row.SlotHeroModelIdList || []).length;
    }
    combined.sort(
      (a, b) =>
        _safe_int(b.TopHeroFAP, 0) - _safe_int(a.TopHeroFAP, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rank_type === 5) {
    // Lì Xì: tổng quỹ đã phát từ shared_redbags (theo server hoặc toàn cụm)
    const fundMap = new Map();
    const liveServers = mp.getLiveServers(conn);
    const sids = isCross ? [...new Set([sid, ...liveServers.map((s) => s.ServerID)])] : [sid];
    for (const scanSid of sids) {
      try {
        const rbState = mp.loadSharedRedBags(conn, scanSid);
        const bags = Array.isArray(rbState?.bags) ? rbState.bags : (Array.isArray(rbState?.Bags) ? rbState.Bags : []);
        for (const b of bags) {
          const ownerPid = String(b?.PlayerId || b?.SenderId || b?.FromId || "");
          const amount = Math.max(0, _safe_int(b?.TotalFund ?? b?.TotalDiamond ?? b?.Amount ?? b?.Num, 0));
          if (ownerPid && amount > 0) {
            fundMap.set(ownerPid, (fundMap.get(ownerPid) || 0) + amount);
          }
        }
        const totals = rbState?.senderTotals || rbState?.SenderTotals;
        if (_isPlainObject(totals)) {
          for (const [ownerPid, val] of Object.entries(totals)) {
            const amt = Math.max(0, _safe_int(val, 0));
            if (amt > (fundMap.get(ownerPid) || 0)) fundMap.set(ownerPid, amt);
          }
        }
      } catch {}
    }
    for (const r of combined) {
      const pid = String(r.PlayerId || "");
      r.TotalFund = fundMap.get(pid) || 0;
    }
    combined.sort(
      (a, b) =>
        _safe_int(b.TotalFund, 0) - _safe_int(a.TotalFund, 0) ||
        _safe_int(b.Vip, 0) - _safe_int(a.Vip, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rank_type === 6) {
    // Bồi Dưỡng: tổng Step top 6 tướng + Reborn + Yêu Hóa + Kết Giới
    const stepSumMap = new Map();
    const featStatsMap = new Map();
    if (realPids.length > 0 && conn) {
      try {
        const ph = realPids.map(() => "?").join(",");
        const hRows = conn
          .execute(
            `SELECT player_id, step FROM player_heroes WHERE player_id IN (${ph}) AND step > 0 ORDER BY player_id ASC, step DESC`,
            realPids
          )
          .fetchall();
        const cntPerPid = new Map();
        for (const hr of hRows) {
          const rpid = String(hr.player_id ?? hr[0] ?? "");
          const c = cntPerPid.get(rpid) || 0;
          if (c < 6) {
            cntPerPid.set(rpid, c + 1);
            stepSumMap.set(rpid, (stepSumMap.get(rpid) || 0) + _safe_int(hr.step ?? hr[1], 0));
          }
        }
        const fRows = conn
          .execute(
            `SELECT player_id, feature, data_json FROM player_feature_state
             WHERE player_id IN (${ph}) AND feature IN ('reborn', 'v600_demon', 'v600_warfare')`,
            realPids
          )
          .fetchall();
        for (const fr of fRows) {
          const rpid = String(fr.player_id ?? fr[0] ?? "");
          const feat = String(fr.feature ?? fr[1] ?? "");
          let cur = featStatsMap.get(rpid);
          if (!cur) {
            cur = { reborn: 0, demon: 0, warfare: 0 };
            featStatsMap.set(rpid, cur);
          }
          try {
            const parsed = JSON.parse(fr.data_json ?? fr[2] ?? "{}");
            if (feat === "reborn" && _isPlainObject(parsed?.heroes)) {
              for (const h of Object.values(parsed.heroes)) {
                const rid = _safe_int(h?.RebornId, 0);
                if (rid >= 1000) cur.reborn += rid % 1000;
              }
            } else if (feat === "v600_demon" && _isPlainObject(parsed?.Heroes)) {
              for (const h of Object.values(parsed.Heroes)) {
                cur.demon += Math.max(0, _safe_int(h?.DemonLv, 0));
              }
            } else if (feat === "v600_warfare" && _isPlainObject(parsed?.Heroes)) {
              for (const h of Object.values(parsed.Heroes)) {
                cur.warfare += Math.max(0, _safe_int(h?.WarfareLv, 0));
              }
            }
          } catch {}
        }
      } catch {}
    }
    for (const r of combined) {
      const pid = String(r.PlayerId || "");
      const tStep = stepSumMap.get(pid) || 0;
      const fs = featStatsMap.get(pid) || { reborn: 0, demon: 0, warfare: 0 };
      r.TotalStep = tStep;
      r.TotalReborn = fs.reborn;
      r.TotalDemonLv = fs.demon;
      r.TotalWarfareLv = fs.warfare;
      r.CultivateScore = tStep + fs.reborn * 10 + fs.demon * 5 + fs.warfare * 2;
    }
    combined.sort(
      (a, b) =>
        _safe_int(b.CultivateScore, 0) - _safe_int(a.CultivateScore, 0) ||
        _safe_int(b.TotalStep, 0) - _safe_int(a.TotalStep, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rank_type === 7) {
    // Leo Tháp: tháp cũ không còn lối vào, số tầng lấy từ Mộ Thần Binh (tầng 11 trong dữ liệu = tầng 1)
    const bddMap = new Map();
    if (realPids.length > 0 && conn) {
      try {
        const ph = realPids.map(() => "?").join(",");
        const fRows = conn
          .execute(
            `SELECT player_id,
                    json_extract(data_json,'$.Info.CurrFloor') AS cf,
                    json_extract(data_json,'$.Info.MaxThreeFloor') AS mf,
                    json_extract(data_json,'$.Info.MaxStarCount') AS ms,
                    json_extract(data_json,'$.Info.StarCount') AS sc
             FROM player_feature_state WHERE feature = 'bddinfo' AND player_id IN (${ph})`,
            realPids
          )
          .fetchall();
        for (const fr of fRows) {
          const pid = String(fr.player_id ?? fr[0] ?? "");
          const curr = _safe_int(fr.cf ?? fr[1], 0);
          const maxThree = _safe_int(fr.mf ?? fr[2], 0);
          const maxStar = _safe_int(fr.ms ?? fr[3], 0);
          const star = _safe_int(fr.sc ?? fr[4], 0);
          const tCount = Math.max(0, Math.max(curr - 1, maxThree) - 10);
          const tStars = Math.max(maxStar, star);
          bddMap.set(pid, { tCount, tStars });
        }
      } catch {}
    }
    for (const r of combined) {
      const pid = String(r.PlayerId || "");
      const info = bddMap.get(pid) || { tCount: 0, tStars: 0 };
      r.TowerCount = info.tCount;
      r.TowerStars = info.tStars;
    }
    combined.sort(
      (a, b) =>
        _safe_int(b.TowerCount, 0) - _safe_int(a.TowerCount, 0) ||
        _safe_int(b.TowerStars, 0) - _safe_int(a.TowerStars, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rank_type === 8) {
    // Tổng Sao Vượt Ải
    const chapterStarMap = new Map();
    if (realPids.length > 0 && conn) {
      try {
        const ph = realPids.map(() => "?").join(",");
        const cRows = conn
          .execute(
            `SELECT player_id, COALESCE(SUM(star_count), 0) AS total_stars
             FROM player_chapters WHERE player_id IN (${ph}) GROUP BY player_id`,
            realPids
          )
          .fetchall();
        for (const cr of cRows) {
          chapterStarMap.set(String(cr.player_id ?? cr[0] ?? ""), _safe_int(cr.total_stars ?? cr[1], 0));
        }
      } catch {}
    }
    for (const r of combined) {
      const pid = String(r.PlayerId || "");
      r.StarCount = Math.max(_safe_int(r.StarCount, 0), chapterStarMap.get(pid) || 0);
    }
    combined.sort(
      (a, b) =>
        _safe_int(b.StarCount, 0) - _safe_int(a.StarCount, 0) ||
        _safe_int(b.Lv, 0) - _safe_int(a.Lv, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else if (rank_type === 10) {
    // Nhân Khí (Lượt Thích thực tế)
    combined.sort(
      (a, b) =>
        _safe_int(b.PraiseNum, 0) - _safe_int(a.PraiseNum, 0) ||
        _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0)
    );
  } else {
    // Mặc định (1): Chiến Lực
    combined.sort((a, b) => _safe_int(b.FAP, 0) - _safe_int(a.FAP, 0));
  }

  let myRankRow = null;
  for (let i = 0; i < combined.length; i++) {
    combined[i].Rank = i + 1;
    combined[i].Id = String(combined[i].Id || combined[i].PlayerId || "");
    if (rank_type === 3 && rules.isV2(nowTs())) combined[i].TierName = rules.tierInfo(_safe_int(combined[i].PVPInterLv, 1), _safe_int(combined[i].Rate, 120), i + 1).TierName;
    if (String(combined[i].PlayerId) === String(player_id)) {
      myRankRow = combined[i];
    }
  }
  const topRows = combined.slice(0, 50);
  if (withMeta) {
    return { rows: topRows, myRankRow, totalCount: combined.length };
  }
  return topRows;
}

const EMPTY_UUID = "00000000-0000-0000-0000-000000000000";

export function _build_remote_formation(conn, player_id, target_id, ctx) {
  let rawTarget = target_id;
  if (rawTarget && typeof rawTarget === "object") {
    rawTarget = rawTarget.PlayerId ?? rawTarget.playerId ?? rawTarget.Id ?? rawTarget.id ?? "";
  }
  const target_str =
    rawTarget !== null && rawTarget !== undefined && String(rawTarget).trim() !== ""
      ? String(rawTarget).trim()
      : String(player_id);
  const build_slot_info = ctx && ctx.build_slot_info;

  const _minStarIdForSlots = (occupiedCount) => {
    if (occupiedCount >= 6) return 28;
    if (occupiedCount >= 5) return 18;
    if (occupiedCount >= 4) return 8;
    return 0;
  };

  const _buildSyntheticSlotProp = (fapPer, lv) => {
    const fap = Math.max(1000, _safe_int(fapPer, 10000));
    const hp = fap * 10;
    const ap = fap * 2;
    const def = fap;
    const fsp = Math.max(100, 120 + Math.max(1, lv) * 8);
    return {
      FAP: fap,
      FSP: fsp,
      SPD: fsp,
      HP: hp,
      AP: ap,
      DEF: def,
      RP: 50,
      AP1: 0,
      APR1: 0,
      AP2: ap,
      APR2: 0,
      APAdd: 0,
      APHero: 0,
      APHeroR: 0,
      DEF1: 0,
      DEFR1: 0,
      DEF2: def,
      DEFR2: 0,
      DEFAdd: 0,
      DEFHero: 0,
      DEFHeroR: 0,
      HP1: 0,
      HPR1: 0,
      HP2: hp,
      HPR2: 0,
      HPAdd: 0,
      HPHero: 0,
      HPHeroR: 0,
      APToHPHeroR: 0,
      HIT: 10000,
      DOD: 0,
      CRI: 500,
      TEN: 0,
    };
  };

  const cur = conn.execute("SELECT * FROM players WHERE player_id = ?", [target_str]);
  const db_row = cur.fetchone();
  if (db_row != null || target_str === String(player_id)) {
    const player = _fetch_player(conn, target_str);
    const playerLv = Math.max(1, _safe_int(player.lv, 1));
    const rawSlots = typeof build_slot_info === "function" ? build_slot_info(conn, target_str) : [];

    // Hydrate each slot with slot.Hero (required by PlayerFormationLayer.lua when mIsMyself == false:
    // left hero list L895, center card L1066/1069, right hero detail L1547)
    const heroRows = conn
      .execute("SELECT * FROM player_heroes WHERE player_id = ?", [target_str])
      .fetchall();
    const heroById = new Map();
    const heroByModel = new Map();
    for (const h of heroRows) {
      heroById.set(String(h.id), h);
      const midKey = _safe_int(h.hero_model_id, 0);
      if (midKey > 0) {
        const prev = heroByModel.get(midKey);
        if (
          !prev ||
          _safe_int(h.step, 0) > _safe_int(prev.step, 0) ||
          (_safe_int(h.step, 0) === _safe_int(prev.step, 0) && _safe_int(h.lv, 0) > _safe_int(prev.lv, 0))
        ) {
          heroByModel.set(midKey, h);
        }
      }
    }
    const demonState = load_feature_state(conn, target_str, "v600_demon", () => ({})) || {};
    const demonHeroes = demonState.Heroes && typeof demonState.Heroes === "object" ? demonState.Heroes : {};
    const warfareState = load_feature_state(conn, target_str, "v600_warfare", () => ({})) || {};
    const warfareHeroes = warfareState.Heroes && typeof warfareState.Heroes === "object" ? warfareState.Heroes : {};
    const rebornState = load_feature_state(conn, target_str, "reborn", () => ({ heroes: {} })) || { heroes: {} };
    const rebornHeroes = rebornState.heroes && typeof rebornState.heroes === "object" ? rebornState.heroes : {};
    const pvpInterState = load_feature_state(conn, target_str, "pvp_inter", () => null);
    const pvpInterLv = Math.max(0, _safe_int(pvpInterState?.PVPinterInfo?.Lv, 0));

    let occupiedCount = 0;
    const slots = rawSlots.map((slot, idx) => {
      const hid = String(slot?.HeroId || "");
      const hmid = _safe_int(slot?.HeroModelId, 0);
      if (!hid || hid === EMPTY_UUID || hmid <= 0) {
        return slot;
      }
      occupiedCount += 1;
      const slotId = _safe_int(slot?.SlotId, idx + 1);
      const h = heroById.get(hid) || heroByModel.get(hmid) || null;
      const dMeta = demonHeroes[hid] || {};
      const wfMeta = warfareHeroes[hid] || {};
      const rbMeta = rebornHeroes[hid] || null;
      const rawSteps = Array.isArray(rbMeta?.RebornStepInfo) ? rbMeta.RebornStepInfo : [];
      const rebornStepInfo = Array.from({ length: 4 }, (_, i) => {
        const f = rawSteps.find((s) => _safe_int(s?.Num, 0) === i + 1);
        return { Num: i + 1, Status: _safe_int(f?.Status, 0) ? 1 : 0 };
      });
      let skills = [{ id: hmid * 10 + 1, level: 1 }];
      if (h?.skills_json) {
        try {
          const parsed = JSON.parse(h.skills_json);
          if (Array.isArray(parsed) && parsed.length > 0) skills = parsed;
        } catch {
          // keep default
        }
      }
      const rawHeroLv = h ? _safe_int(h.lv, 0) : 0;
      const heroLv = slotId === 1
        ? Math.max(1, rawHeroLv, playerLv)
        : Math.max(1, rawHeroLv > 0 ? rawHeroLv : playerLv);
      let heroStep = h ? Math.max(0, _safe_int(h.step, 0)) : 0;
      if (heroStep <= 0) {
        const slotFsp = _safe_int(slot?.Property?.FSP ?? slot?.FSP, 0);
        if (slotFsp > 0) {
          heroStep = apk_story_fap_engine.infer_hero_step_from_slot_fsp(hmid, slotFsp, ctx?.HERO_MODELS);
        }
      }
      const heroObj = {
        Id: hid,
        HeroModelId: hmid,
        Lv: heroLv,
        Step: heroStep,
        LiantiLv: h ? _safe_int(h.lianti_lv, 0) : 0,
        WarfareColorLv: Math.max(_safe_int(h?.warfare_color_lv, 0), _safe_int(wfMeta.WarfareColorLv, 0)),
        WarfareLv: _safe_int(wfMeta.WarfareLv, 0),
        RebornId: _safe_int(rbMeta?.RebornId, 0),
        RebornStepInfo: rebornStepInfo,
        DemonLv: Math.min(20, Math.max(0, _safe_int(dMeta.DemonLv, 0))),
        DemonBuffId: _safe_int(dMeta.DemonBuffId, 0),
        DemonBuff: Array.isArray(dMeta.DemonBuff) ? dMeta.DemonBuff.join(",") : String(dMeta.DemonBuff || ""),
        DemonFashion: String(dMeta.DemonFashion || EMPTY_UUID),
        DemonFashionModelId: _safe_int(dMeta.DemonFashionModelId, 0),
        HP: h ? _safe_int(h.hp, 1000) : _safe_int(slot?.Property?.HP, 1000),
        AP: h ? _safe_int(h.ap, 200) : _safe_int(slot?.Property?.AP, 200),
        DEF: h ? _safe_int(h.def, 100) : _safe_int(slot?.Property?.DEF, 100),
        skills,
      };
      const hydratedPet =
        slot?.Pet && typeof slot.Pet === "object" && Object.keys(slot.Pet).length > 0
          ? { ...slot.Pet, Lv: Math.max(1, _safe_int(slot.Pet.Lv, 1)) }
          : slot?.Pet;
      return {
        ...slot,
        Lv: heroLv,
        Step: heroStep,
        Pet: hydratedPet,
        Hero: heroObj,
      };
    });

    // Hydrate MateInfos from mate_slots feature state
    let mateInfos = [];
    const rawMates = load_feature_state(conn, target_str, "mate_slots", () => null);
    if (rawMates && typeof rawMates === "object" && !Array.isArray(rawMates)) {
      mateInfos = Object.values(rawMates)
        .filter((v) => v && typeof v === "object" && v.SlotId !== undefined && v.SlotId !== null)
        .map((v) => ({
          SlotId: _safe_int(v.SlotId, 0),
          HeroId: String(v.HeroId || EMPTY_UUID),
          HeroModelId: _safe_int(v.HeroModelId, 0),
        }))
        .sort((a, b) => a.SlotId - b.SlotId);
    }

    while (slots.length < 6) {
      const nextIdx = slots.length + 1;
      slots.push({ SlotId: nextIdx, HeroId: EMPTY_UUID, HeroModelId: 0, ModelId: 0 });
    }
    const hero_models = _slot_hero_models(slots);
    const effectiveStarId = Math.max(_safe_int(player.star_id, 0), _minStarIdForSlots(occupiedCount));
    const slotHeadId = hero_models.length > 0 ? _slot_entry_model_id(hero_models[0]) : 12010001;
    const playerHeadId = _safe_int(player.head_image_id, 0);
    return {
      PlayerInfo: {
        PlayerId: String(player.player_id || target_str),
        Name: player.player_name || player.name || `Player_${target_str}`,
        Lv: playerLv,
        Vip: _safe_int(player.vip, 0),
        FAP: _safe_int(player.fap, 10000),
        StarId: effectiveStarId,
        FashionModelId: _safe_int(player.fashion_model_id, 0),
        PVPInterLv: pvpInterLv,
        HeadImageId: playerHeadId > 0 ? playerHeadId : slotHeadId,
      },
      SlotInfos: slots,
      MateInfos: mateInfos,
      SkillInfos: [],
      CombatPet: null,
    };
  }

  let fixture = null;
  for (const row of _normalize_fixtures()) {
    if (String(row.PlayerId) === target_str) {
      fixture = row;
      break;
    }
  }
  if (fixture === null) {
    const fixtures = _normalize_fixtures();
    fixture =
      fixtures.length > 0
        ? fixtures[0]
        : {
            PlayerId: target_str,
            Name: `Player_${target_str}`,
            Lv: 50,
            FAP: 80000,
            StarId: 0,
            FashionModelId: 0,
            SlotHeroModelIdList: [12010001],
          };
  }

  const fixtureLv = Math.max(1, _safe_int(fixture.Lv, 50));
  let slot_infos;
  if (Array.isArray(fixture.SlotInfos) && fixture.SlotInfos.length > 0) {
    const fallbackFapPer = Math.max(
      1000,
      Math.floor(_safe_int(fixture.FAP, 50000) / Math.max(1, fixture.SlotInfos.length))
    );
    slot_infos = structuredClone(fixture.SlotInfos).map((s, i) => {
      const hmid = _safe_int(s?.HeroModelId ?? s?.ModelId ?? s?.Hero?.HeroModelId, 12010001);
      const hid = String(s?.HeroId || s?.Hero?.Id || `${target_str}_h${i + 1}`);
      const slotLv = Math.max(1, _safe_int(s?.Hero?.Lv ?? s?.Lv, fixtureLv));
      const slotStep = Math.max(0, _safe_int(s?.Hero?.Step ?? s?.Step, 5));
      const fapPer = Math.max(1000, _safe_int(s?.FAP ?? s?.Property?.FAP, fallbackFapPer));
      const prop = s?.Property && typeof s.Property === "object" ? s.Property : _buildSyntheticSlotProp(fapPer, slotLv);
      return {
        ...s,
        SlotId: _safe_int(s?.SlotId, i + 1),
        HeroId: hid,
        HeroModelId: hmid,
        ModelId: hmid,
        Lv: slotLv,
        Step: slotStep,
        FAP: fapPer,
        Property: prop,
        Hero: {
          Id: hid,
          HeroModelId: hmid,
          Step: slotStep,
          LiantiLv: 0,
          WarfareColorLv: 0,
          WarfareLv: 0,
          RebornId: 0,
          RebornStepInfo: [
            { Num: 1, Status: 0 },
            { Num: 2, Status: 0 },
            { Num: 3, Status: 0 },
            { Num: 4, Status: 0 },
          ],
          DemonLv: 0,
          DemonBuffId: 0,
          DemonBuff: "",
          DemonFashion: EMPTY_UUID,
          DemonFashionModelId: 0,
          HP: prop.HP,
          AP: prop.AP,
          DEF: prop.DEF,
          skills: [{ id: hmid * 10 + 1, level: 1 }],
          ...(s?.Hero && typeof s.Hero === "object" ? s.Hero : {}),
          Lv: slotLv,
        },
      };
    });
  } else {
    const models =
      Array.isArray(fixture.SlotHeroModelIdList) && fixture.SlotHeroModelIdList.length > 0
        ? fixture.SlotHeroModelIdList
        : [12010001];
    const fap_per = Math.max(
      1000,
      Math.floor(_safe_int(fixture.FAP, 50000) / Math.max(1, models.length))
    );
    slot_infos = models.map((mid, i) => {
      const hmid = _slot_entry_model_id(mid);
      const hid = `${target_str}_h${i + 1}`;
      const prop = _buildSyntheticSlotProp(fap_per, fixtureLv);
      return {
        SlotId: i + 1,
        HeroId: hid,
        HeroModelId: hmid,
        ModelId: hmid,
        Lv: fixtureLv,
        Step: 5,
        FAP: fap_per,
        Property: prop,
        Hero: {
          Id: hid,
          HeroModelId: hmid,
          Lv: fixtureLv,
          Step: 5,
          LiantiLv: 0,
          WarfareColorLv: 0,
          WarfareLv: 0,
          RebornId: 0,
          RebornStepInfo: [
            { Num: 1, Status: 0 },
            { Num: 2, Status: 0 },
            { Num: 3, Status: 0 },
            { Num: 4, Status: 0 },
          ],
          DemonLv: 0,
          DemonBuffId: 0,
          DemonBuff: "",
          DemonFashion: EMPTY_UUID,
          DemonFashionModelId: 0,
          HP: prop.HP,
          AP: prop.AP,
          DEF: prop.DEF,
          skills: [{ id: hmid * 10 + 1, level: 1 }],
        },
        EquipInfos: [],
      };
    });
  }

  return {
    PlayerInfo: {
      PlayerId: String(fixture.PlayerId || target_str),
      Name: fixture.Name || `Player_${target_str}`,
      Lv: fixtureLv,
      Vip: _safe_int(fixture.Vip ?? fixture.VIP, 0),
      FAP: _safe_int(fixture.FAP, 50000),
      StarId: Math.max(_safe_int(fixture.StarId, 0), _minStarIdForSlots(slot_infos.length)),
      FashionModelId: _safe_int(fixture.FashionModelId, 0),
      PVPInterLv: 1,
      HeadImageId: _safe_int(fixture.HeadImageId, 12010001),
    },
    SlotInfos: slot_infos,
    MateInfos: [],
    SkillInfos: [],
  };
}

export function _handle_leaderboard(conn, player_id, key, data, ctx) {
  if (key === "leaderboard.ranklist") {
    const rank_type = _safe_int(_arg(data, 0), 1);
    const scopeStr = _normalize_leaderboard_scope(rank_type, _arg(data, 1, ""));
    const crossServer = scopeStr === "cross";
    const friendsOnly = scopeStr === "friends";
    const reqTargetSid = _safe_int(_arg(data, 2, 0), 0);
    const pRow = _fetch_player(conn, player_id);
    const mySid = _safe_int(pRow.server_id, 1);
    const activeSid = !crossServer && !friendsOnly && reqTargetSid > 0 ? reqTargetSid : mySid;

    const today = _get_leaderboard_praise_day();
    const lb_state = load_feature_state(conn, player_id, "leaderboard", _default_leaderboard_state);
    const praisedList = _safe_int(lb_state.praise_day, 0) === today
      ? (lb_state.praised_types || []).map((x) => String(x))
      : [];
    const praiseKey = `${rank_type}:${scopeStr}`;
    const is_praised = praisedList.includes(praiseKey) || praisedList.includes(String(rank_type));

    const { rows, myRankRow, totalCount } = _build_leaderboard_rows(conn, player_id, rank_type, ctx, {
      crossServer,
      friendsOnly,
      targetServerId: activeSid,
      withMeta: true,
    });
    const myMeta = mp.getLiveServerMeta(conn, mySid);
    const activeMeta = mp.getLiveServerMeta(conn, activeSid);
    const servers = mp.getLiveServers(conn);
    return ok({
      RankList: rows,
      MyRank: myRankRow || null,
      IsPraise: is_praised,
      Scope: scopeStr,
      ServerId: mySid,
      ServerName: myMeta.ServerName,
      ServerShort: myMeta.ShortName || `S${mySid}`,
      ActiveServerId: activeSid,
      ActiveServerName: activeMeta.ServerName,
      ActiveServerShort: activeMeta.ShortName || `S${activeSid}`,
      Servers: servers,
      TotalCount: totalCount,
    });
  }

  if (key === "leaderboard.praise") {
    const rawRankType = _arg(data, 0);
    const rank_type = _safe_int(rawRankType, 0);
    if (
      rank_type < 1 || rank_type > 10 ||
      (typeof rawRankType !== "string" && !Number.isInteger(rawRankType))
    ) {
      return err("Loại bảng xếp hạng không hợp lệ");
    }
    const rank = Math.max(1, _safe_int(_arg(data, 1), 1));
    const explicitTarget = String(_arg(data, 2, "") || "").trim();
    const scopeStr = _normalize_leaderboard_scope(rank_type, _arg(data, 3, ""));
    const crossServer = scopeStr === "cross";
    const friendsOnly = scopeStr === "friends";
    const today = _get_leaderboard_praise_day();
    const lb_state = load_feature_state(conn, player_id, "leaderboard", _default_leaderboard_state);
    const praised = _safe_int(lb_state.praise_day, 0) === today
      ? (lb_state.praised_types || []).map((x) => String(x))
      : [];
    const praiseKey = `${rank_type}:${scopeStr}`;
    if (praised.includes(praiseKey) || praised.includes(String(rank_type))) {
      return err("Hôm nay bạn đã chúc phúc bảng xếp hạng này rồi");
    }

    let targetKey = explicitTarget;
    if (!targetKey) {
      const rows = _build_leaderboard_rows(conn, player_id, rank_type, ctx, { crossServer, friendsOnly });
      const targetRow = rows[rank - 1] || rows[0];
      targetKey = String(targetRow?.PraiseKey || targetRow?.PlayerId || "");
    }
    if (!targetKey && !temp_unlimited_config.is_unlimited()) {
      return err("Không tìm thấy đối tượng chúc phúc");
    }
    if (targetKey === String(player_id)) {
      return err("Không thể tự thích chính mình, hãy chọn người khác.");
    }
    let nextPraiseNum = 1;
    if (targetKey) {
      const praises = _load_leaderboard_praises(conn);
      nextPraiseNum = _safe_int(praises[targetKey], 0) + 1;
      praises[targetKey] = nextPraiseNum;
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", praises);
    }

    praised.push(praiseKey);
    lb_state.praise_day = today;
    lb_state.praised_types = praised;
    save_feature_state(conn, player_id, "leaderboard", lb_state);

    const reward_group = {
      PlayerAttr: [{ ResourceTypeSub: 1112, ModelId: 0, Num: 10000, Count: 10000 }],
    };
    const av = grant_reward_list(conn, player_id, [reward_group], ctx);
    return ok(
      {
        IsPraise: true,
        Rank: rank,
        TargetId: targetKey,
        PraiseNum: nextPraiseNum,
        BaseGetGameResourceList: [reward_group],
      },
      av
    );
  }

  if (
    key === "leaderboard.formation" ||
    key === "pvpinter.getslotformations" ||
    key === "slot.slotformations"
  ) {
    let target_id = _arg(data, 0, player_id);
    if (key === "leaderboard.formation" && Array.isArray(data) && data.length >= 2) {
      const explicitTarget = String(_arg(data, 2, "") || "").trim();
      if (explicitTarget) {
        target_id = explicitTarget;
      } else {
        const rank_type = _safe_int(_arg(data, 0), 1);
        const rank_idx = Math.max(1, _safe_int(_arg(data, 1), 1));
        const crossServer = _is_cross_server_scope(rank_type, _arg(data, 3, ""));
        const rows = _build_leaderboard_rows(conn, player_id, rank_type, ctx, { crossServer });
        const targetRow = rows[rank_idx - 1] || rows[0];
        if (targetRow && targetRow.PlayerId) {
          target_id = targetRow.PlayerId;
        }
      }
    }
    return ok(_build_remote_formation(conn, player_id, target_id, ctx));
  }

  if (key === "pvpinter.getpvpintertoprank") {
    const page = Math.max(0, _safe_int(_arg(data, 0), 0));
    const pageSize = 10;
    const enriched = _build_leaderboard_rows(conn, player_id, 3, ctx, { crossServer: true });
    const totalPage = Math.max(1, Math.ceil(enriched.length / pageSize));
    const clampedPage = Math.min(page, totalPage - 1);
    const paged = enriched.slice(clampedPage * pageSize, (clampedPage + 1) * pageSize);
    return ok({ PVPinterTopRank: paged, TotalPage: totalPage });
  }

  if (key === "slotformation.getformation") {
    const formation_map = _normalize_slot_formation(
      load_feature_state(conn, player_id, "slot_formation", _default_slot_formation)
    );
    return ok({ SlotFormationInfo: formation_map });
  }

  if (key === "slotformation.change") {
    const formation_map = _normalize_slot_formation(data);
    save_feature_state(conn, player_id, "slot_formation", formation_map);
    return ok({ SlotFormationInfo: formation_map });
  }

  return null;
}

export function _default_slot_formation() {
  const res = {};
  for (let i = 1; i <= 6; i++) {
    res[`Formation${i}`] = i;
  }
  return res;
}

export function _normalize_slot_formation(raw) {
  if (Array.isArray(raw) && raw.length === 1 && (Array.isArray(raw[0]) || _isPlainObject(raw[0]))) {
    raw = raw[0];
  }
  let seq;
  if (_isPlainObject(raw)) {
    if (
      "SlotFormationInfo" in raw &&
      (Array.isArray(raw.SlotFormationInfo) || _isPlainObject(raw.SlotFormationInfo))
    ) {
      return _normalize_slot_formation(raw.SlotFormationInfo);
    }
    seq = [];
    for (let i = 1; i <= 6; i++) {
      seq.push(raw[`Formation${i}`]);
    }
  } else if (Array.isArray(raw)) {
    seq = raw.slice(0, 6);
  } else {
    return _default_slot_formation();
  }

  const picked = [];
  const used = new Set();
  for (const item of seq) {
    const val = _safe_int(item, 0);
    if (val >= 1 && val <= 6 && !used.has(val)) {
      picked.push(val);
      used.add(val);
    } else {
      picked.push(null);
    }
  }

  const missing = [];
  for (let i = 1; i <= 6; i++) {
    if (!used.has(i)) {
      missing.push(i);
    }
  }
  let mIdx = 0;
  const result_vals = picked.map((v) => (v !== null ? v : missing[mIdx++]));
  while (result_vals.length < 6) {
    result_vals.push(missing[mIdx++]);
  }
  const out = {};
  for (let i = 1; i <= 6; i++) {
    out[`Formation${i}`] = result_vals[i - 1];
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. Lighten Star (lightenstar.*)
// ---------------------------------------------------------------------------

export function _default_lighten_star_state() {
  return { AddValueInfo: [] };
}

export function _get_stars_config() {
  const steps = apk_story_fap_engine.get_attrtree_steps();
  if (Array.isArray(steps) && steps.length > 0) {
    return steps;
  }
  return (R25_CONFIG && R25_CONFIG.stars) || [];
}

export function _reconcile_player_stars(conn, player_id, star_id, current_star_count) {
  const row = conn
    .execute(
      "SELECT COALESCE(SUM(star_count), 0) FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND flag = 2",
      [player_id]
    )
    .fetchone();
  let total_earned = 0;
  if (row != null) {
    total_earned = _safe_int(Array.isArray(row) ? row[0] : Object.values(row)[0], 0);
  }

  const stars = _get_stars_config();
  let total_spent = 0;
  const limit = Math.min(star_id + 1, stars.length);
  for (let i = 1; i < limit; i++) {
    if (Array.isArray(stars[i]) && stars[i].length >= 2) {
      total_spent += _safe_int(stars[i][1], 0);
    }
  }
  // Add extended steps cost (O(1))
  if (star_id >= stars.length) {
    const extended_first = apk_story_fap_engine.get_attrtree_extended_step(stars.length);
    if (extended_first && Array.isArray(extended_first) && extended_first.length >= 2) {
      const extended_cost = _safe_int(extended_first[1], 0);
      const extended_count = star_id - stars.length + 1;
      total_spent += extended_cost * extended_count;
    }
  }
  const expected_avail = Math.max(0, total_earned - total_spent);

  if (current_star_count < expected_avail) {
    conn.execute("UPDATE players SET star_count = ? WHERE player_id = ?", [
      expected_avail,
      player_id,
    ]);
    return expected_avail;
  }
  return current_star_count;
}

export function _handle_lightenstar(conn, player_id, key, data, ctx) {
  let player = _fetch_player(conn, player_id);
  const star_id = _safe_int(player.star_id, 0);
  let star_count = _safe_int(player.star_count, 0);
  star_count = _reconcile_player_stars(conn, player_id, star_id, star_count);
  const state = load_feature_state(conn, player_id, "lighten_star", _default_lighten_star_state);

  let add_value_info = [];
  for (const entry of state.AddValueInfo || []) {
    if (!entry) continue;
    if ("FightAttr" in entry) {
      add_value_info.push(entry);
    } else if (entry.AddAttrNum) {
      add_value_info.push({
        FightAttr: entry.AddAttrEnumId,
        SlotId: (star_id % 6) + 1,
        AddValue: entry.AddAttrNum ?? 0,
      });
    }
  }

  if (key === "lightenstar.getlightenstarinfo") {
    const [changed] = apk_story_fap_engine.sync_protagonist_for_star_id(
      conn,
      player_id,
      star_id,
      ctx && ctx.HERO_MODELS
    );
    const avatar = {};
    if (changed && ctx && typeof ctx.recalc_player_slots === "function") {
      const [slots, total_fap] = ctx.recalc_player_slots(conn, player_id);
      const refreshed = _fetch_player(conn, player_id);
      avatar.SlotInfo = slots;
      avatar.FAP = total_fap;
      avatar.HeadImageId = _safe_int(refreshed.head_image_id, 0);
    }
    return ok(
      {
        StarId: star_id,
        StarCount: star_count,
        AddValueInfo: structuredClone(add_value_info),
      },
      Object.keys(avatar).length > 0 ? avatar : null
    );
  }

  if (key === "lightenstar.lightenstar" || key === "lightenstar.lightenstarforonekey") {
    const stars = _get_stars_config();
    const is_one_key = key === "lightenstar.lightenstarforonekey";
    const max_steps = is_one_key ? 10 : 1;
    const stop_milestones = apk_story_fap_engine.get_attrtree_milestone_stop_ids();

    const lv = _safe_int(player.lv, 1);
    let cur_id = star_id;
    let cur_stars = star_count;
    let upgraded = 0;
    const av_total = {};

    const combined = new Map();
    for (const entry of add_value_info) {
      const sId = _safe_int(entry.SlotId, 0);
      const fAttr = _safe_int(entry.FightAttr, 0);
      const k = `${sId}:${fAttr}`;
      const prev = combined.get(k);
      const val = _safe_int(entry.AddValue, 0);
      if (prev) prev.AddValue += val;
      else combined.set(k, { SlotId: sId, FightAttr: fAttr, AddValue: val });
    }

    for (let step = 0; step < max_steps; step++) {
      const next_index = cur_id + 1;
      let next_cfg = null;
      if (next_index >= 0 && next_index < stars.length) {
        next_cfg = stars[next_index];
      } else if (next_index >= stars.length) {
        next_cfg = apk_story_fap_engine.get_attrtree_extended_step(next_index);
      }
      if (!Array.isArray(next_cfg) || next_cfg.length !== 4) {
        if (upgraded === 0) {
          return err("Đã đạt cấp sao tối đa");
        }
        break;
      }
      const [need_lv, need_star, need_gold, attrs] = next_cfg;
      if (lv < need_lv) {
        if (upgraded === 0) {
          return err("Không đủ cấp độ");
        }
        break;
      }
      if (cur_stars < need_star) {
        if (upgraded === 0) {
          return err("Không đủ điểm sao");
        }
        break;
      }
      if (need_gold > 0) {
        const [paid, av_gold] = spend_currency(conn, player_id, "gold", need_gold);
        if (!paid) {
          if (upgraded === 0) {
            return err("Không đủ Bạc");
          }
          break;
        }
        mergeAvatarDiff(av_total, av_gold || {});
      }

      cur_stars -= need_star;
      cur_id += 1;
      for (const [attr_id, value] of attrs) {
        const sId = (cur_id % 6) + 1;
        const fAttr = _safe_int(attr_id, 0);
        const k = `${sId}:${fAttr}`;
        const prev = combined.get(k);
        const val = _safe_int(value, 0);
        if (prev) {
          prev.AddValue += val;
        } else {
          combined.set(k, { SlotId: sId, FightAttr: fAttr, AddValue: val });
        }
      }
      upgraded += 1;
      if (is_one_key) {
        const hitStop =
          stop_milestones instanceof Set
            ? stop_milestones.has(cur_id)
            : Array.isArray(stop_milestones) && stop_milestones.includes(cur_id);
        if (hitStop) {
          break;
        }
      }
    }
    add_value_info = Array.from(combined.values()).sort(
      (a, b) => a.SlotId - b.SlotId || a.FightAttr - b.FightAttr
    );

    conn.execute("UPDATE players SET star_id = ?, star_count = ? WHERE player_id = ?", [
      cur_id,
      cur_stars,
      player_id,
    ]);
    state.AddValueInfo = add_value_info;
    save_feature_state(conn, player_id, "lighten_star", state);
    const [proto_changed] = apk_story_fap_engine.sync_protagonist_for_star_id(
      conn,
      player_id,
      cur_id,
      ctx && ctx.HERO_MODELS
    );

    const recalc_fn = ctx && ctx.recalc_player_slots;
    let slots = null;
    let total_fap = null;
    if (typeof recalc_fn === "function") {
      [slots, total_fap] = recalc_fn(conn, player_id);
    } else if (ctx && typeof ctx.build_slot_info === "function") {
      [slots, total_fap] = apk_story_fap_engine.recalc_player_slots_apk(
        conn,
        player_id,
        ctx.HERO_MODELS || {},
        ctx.EQUIP_MODELS || {},
        ctx.build_slot_info
      );
    }

    player = _fetch_player(conn, player_id);
    av_total.StarId = cur_id;
    av_total.StarCount = cur_stars;
    av_total.HeadImageId = _safe_int(player.head_image_id, 0);
    av_total.FAP = _safe_int(total_fap !== null && total_fap !== undefined ? total_fap : player.fap, 0);
    if (Array.isArray(slots) && slots.length > 0) {
      av_total.SlotInfo = slots;
    }

    if (proto_changed) {
      const hero_cols = [
        "id",
        "hero_model_id",
        "lv",
        "step",
        "lianti_lv",
        "warfare_color_lv",
        "hp",
        "ap",
        "def",
        "skills_json",
      ];
      const hero_rows = conn
        .execute(
          "SELECT id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, hp, ap, def, skills_json FROM player_heroes WHERE player_id = ?",
          [player_id]
        )
        .fetchall();
      const proto_ids = apk_story_fap_engine.ALL_PROTAGONIST_MODEL_IDS;
      const proto_heroes = [];
      for (const raw of hero_rows || []) {
        let hr;
        if (Array.isArray(raw)) {
          hr = {};
          for (let i = 0; i < hero_cols.length; i++) {
            hr[hero_cols[i]] = raw[i];
          }
        } else {
          hr = { ...raw };
        }
        const hmid = _safe_int(hr.hero_model_id, 0);
        const isProto =
          proto_ids instanceof Set
            ? proto_ids.has(hmid)
            : Array.isArray(proto_ids) && proto_ids.includes(hmid);
        if (!isProto) {
          continue;
        }
        let skills = null;
        if (hr.skills_json) {
          try {
            skills = JSON.parse(hr.skills_json);
          } catch (_e) {
            skills = null;
          }
        }
        if (!skills || (Array.isArray(skills) && skills.length === 0)) {
          skills = [{ id: hmid * 10 + 1, level: 1 }];
        }
        proto_heroes.push({
          Id: hr.id,
          HeroModelId: hmid,
          Lv: _safe_int(hr.lv, 1),
          Step: _safe_int(hr.step, 0),
          LiantiLv: _safe_int(hr.lianti_lv, 0),
          WarfareColorLv: _safe_int(hr.warfare_color_lv, 0),
          HP: _safe_int(hr.hp, 0),
          AP: _safe_int(hr.ap, 0),
          DEF: _safe_int(hr.def, 0),
          skills,
        });
      }
      if (proto_heroes.length > 0) {
        av_total.HeroInfo = proto_heroes;
      }
    }

    return ok(
      {
        StarId: cur_id,
        StarCount: cur_stars,
        AddValueInfo: structuredClone(add_value_info),
      },
      av_total
    );
  }

  return null;
}

// ---------------------------------------------------------------------------
// 4. Glory / ShrineScene (glory.*)
// ---------------------------------------------------------------------------

let _GLORY_TYPE_CONFIG_CACHE = null;
let _GLORY_LV_RELATION_CACHE = null;

export function _get_glory_configs() {
  if (_GLORY_TYPE_CONFIG_CACHE === null) {
    const raw_types = apk_config_engine._load_items("GloryTypeModel.json");
    const rows = _isPlainObject(raw_types) ? Object.values(raw_types) : raw_types;
    const tmap = {};
    for (const row of rows || []) {
      if (_isPlainObject(row)) {
        const tid = _safe_int(row.ID, 0);
        if (tid > 0) {
          tmap[tid] = {
            enum_id: _safe_int(row.addAttrEnumID, 432),
            add_value: _safe_int(row.addValue, 100),
          };
        }
      }
    }
    _GLORY_TYPE_CONFIG_CACHE =
      Object.keys(tmap).length > 0
        ? tmap
        : {
            1: { enum_id: 432, add_value: 100 },
            2: { enum_id: 431, add_value: 15 },
            3: { enum_id: 433, add_value: 5 },
          };
  }
  if (_GLORY_LV_RELATION_CACHE === null) {
    const raw_lvs = apk_config_engine._load_items("GloryLvRelation.json");
    const rows = _isPlainObject(raw_lvs) ? Object.values(raw_lvs) : raw_lvs;
    const lmap = {};
    for (const row of rows || []) {
      if (_isPlainObject(row)) {
        const lv = _safe_int(row.LV, -1);
        if (lv >= 0) {
          lmap[lv] = {
            exp_total: _safe_int(row.EXPTotal, 0),
            min_odds: _safe_int(row.upOddsMin, 0),
            max_odds: _safe_int(row.upOddsMax, 0),
          };
        }
      }
    }
    _GLORY_LV_RELATION_CACHE =
      Object.keys(lmap).length > 0
        ? lmap
        : { 0: { exp_total: 0, min_odds: 3200, max_odds: 4800 } };
  }
  return [_GLORY_TYPE_CONFIG_CACHE, _GLORY_LV_RELATION_CACHE];
}

export function _default_glory_state() {
  return {
    GloryInfo: [
      { TypeId: 1, Lv: 0, EXP: 0, CritOdds: 0 },
      { TypeId: 2, Lv: 0, EXP: 0, CritOdds: 0 },
      { TypeId: 3, Lv: 0, EXP: 0, CritOdds: 0 },
    ],
    AddAttrInfo: [
      { AddAttrEnumId: 432, AddAttrNum: 0 }, // HP (TypeId=1)
      { AddAttrEnumId: 431, AddAttrNum: 0 }, // ATK (TypeId=2)
      { AddAttrEnumId: 433, AddAttrNum: 0 }, // DEF (TypeId=3)
    ],
    ExtraSTA: 0,
  };
}

export function _glory_crit_odds(lv, exp, lv_map) {
  const keys = Object.keys(lv_map || {}).map(Number);
  const max_lv = keys.length > 0 ? Math.max(...keys) : 200;
  if (lv >= max_lv || !(lv + 1 in lv_map)) {
    return 0;
  }
  const cur_base = (lv_map[lv] && lv_map[lv].exp_total) || 0;
  const next_base = lv_map[lv + 1].exp_total;
  const need = Math.max(1, next_base - cur_base);
  const surplus = Math.max(0, exp - cur_base);
  const ratio = Math.min(1.0, surplus / need);
  const min_odds = lv_map[lv].min_odds;
  const max_odds = lv_map[lv].max_odds;
  return Math.round(min_odds + (max_odds - min_odds) * ratio);
}

export function _normalize_glory_state(state) {
  const [, lv_map] = _get_glory_configs();
  const keys = Object.keys(lv_map || {}).map(Number);
  const max_lv = keys.length > 0 ? Math.max(...keys) : 200;
  const by_id = {};
  for (const entry of state.GloryInfo || []) {
    if (!_isPlainObject(entry)) {
      continue;
    }
    const tid = _safe_int(entry.TypeId, 0);
    if ((tid === 1 || tid === 2 || tid === 3) && !(tid in by_id)) {
      const lv = Math.max(0, Math.min(max_lv, _safe_int(entry.Lv, 0)));
      const base_exp = (lv_map[lv] && lv_map[lv].exp_total) || 0;
      const next_exp = (lv_map[lv + 1] && lv_map[lv + 1].exp_total) ?? base_exp;
      const raw_exp = _safe_int(entry.EXP, 0);
      let exp = Math.max(raw_exp, base_exp);
      if (lv < max_lv && next_exp > base_exp && exp >= next_exp) {
        exp = base_exp;
      }
      by_id[tid] = {
        TypeId: tid,
        Lv: lv,
        EXP: exp,
        CritOdds: _glory_crit_odds(lv, exp, lv_map),
      };
    }
  }
  for (const tid of [1, 2, 3]) {
    if (!(tid in by_id)) {
      by_id[tid] = {
        TypeId: tid,
        Lv: 0,
        EXP: 0,
        CritOdds: _glory_crit_odds(0, 0, lv_map),
      };
    }
  }
  state.GloryInfo = [by_id[1], by_id[2], by_id[3]];
  _recompute_glory_attrs(state);
  return state;
}

export function _recompute_glory_attrs(state) {
  const [type_map] = _get_glory_configs();
  const lv_by_type = {};
  for (const item of state.GloryInfo || []) {
    if (_isPlainObject(item)) {
      lv_by_type[_safe_int(item.TypeId, 0)] = _safe_int(item.Lv, 0);
    }
  }
  const hp_add = (lv_by_type[1] || 0) * type_map[1].add_value;
  const ap_add = (lv_by_type[2] || 0) * type_map[2].add_value;
  const def_add = (lv_by_type[3] || 0) * type_map[3].add_value;
  const total_lv = (lv_by_type[1] || 0) + (lv_by_type[2] || 0) + (lv_by_type[3] || 0);
  // Must preserve [432=HP, 431=ATK, 433=DEF] order expected by ShrineScene:updateLayer()
  state.AddAttrInfo = [
    { AddAttrEnumId: 432, AddAttrNum: hp_add },
    { AddAttrEnumId: 431, AddAttrNum: ap_add },
    { AddAttrEnumId: 433, AddAttrNum: def_add },
  ];
  state.ExtraSTA = Math.floor(total_lv / 10);
}

export function _glory_item_meta(goods_model_id) {
  let quality = 0;
  let exp = 100;
  if (goods_model_id > 0) {
    const gm = apk_config_engine._load_items("GoodsModel.json");
    const row = _isPlainObject(gm) ? gm[goods_model_id] || gm[String(goods_model_id)] : null;
    if (_isPlainObject(row)) {
      quality = _safe_int(row.quality, 0);
      const out = _safe_int(row.outputNum, 0);
      if (out > 0) {
        exp = out;
      }
    }
  }
  return { quality, exp };
}

export function _glory_item_exp(goods_model_id) {
  return _glory_item_meta(goods_model_id).exp;
}

function _sync_glory_goods_avatar(cur, player_id, avatar, touched_gmids) {
  if (!touched_gmids || touched_gmids.size === 0) return;
  if (!avatar.GoodsInfo) avatar.GoodsInfo = {};
  for (const gmid of touched_gmids) {
    const remRows = cur
      .execute(
        "SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0",
        [player_id, gmid]
      )
      .fetchall();
    avatar.GoodsInfo[String(gmid)] = (remRows || []).map((r) => ({
      Id: Array.isArray(r) ? r[0] : r.id,
      GoodsModelId: _safe_int(Array.isArray(r) ? r[1] : r.goods_model_id, gmid),
      Num: _safe_int(Array.isArray(r) ? r[2] : r.num, 0),
    }));
  }
}

function _consume_glory_diploma_stones(cur, player_id, target_exp_need, avatar) {
  const rawRows = cur
    .execute(
      "SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND goods_model_id >= 16040000 AND goods_model_id < 16050000 AND num > 0",
      [player_id]
    )
    .fetchall();
  const stacks = (rawRows || [])
    .map((r) => {
      const id = Array.isArray(r) ? r[0] : r.id;
      const gmid = _safe_int(Array.isArray(r) ? r[1] : r.goods_model_id, 0);
      const num = _safe_int(Array.isArray(r) ? r[2] : r.num, 0);
      const meta = _glory_item_meta(gmid);
      return { id, gmid, num, quality: meta.quality, unitExp: Math.max(1, meta.exp) };
    })
    .filter((s) => s.gmid > 0 && s.num > 0);

  if (stacks.length === 0) {
    return { ok: false, expGain: 0, usedCount: 0 };
  }

  // Consume lower-quality / lower-exp stones first (matching ShrineScene UI sort order)
  stacks.sort((a, b) => a.quality - b.quality || a.unitExp - b.unitExp || a.gmid - b.gmid);

  let remaining = Math.max(1, Math.trunc(Number(target_exp_need) || 0));
  let expGain = 0;
  let usedCount = 0;
  const touchedGmids = new Set();

  for (const s of stacks) {
    if (remaining <= 0) break;
    const neededQty = Math.ceil(remaining / s.unitExp);
    const take = Math.min(s.num, Math.max(1, neededQty));
    const newNum = s.num - take;
    if (newNum <= 0) {
      cur.execute("DELETE FROM player_goods WHERE id = ?", [s.id]);
    } else {
      cur.execute("UPDATE player_goods SET num = ? WHERE id = ?", [newNum, s.id]);
    }
    const gained = take * s.unitExp;
    expGain += gained;
    remaining -= gained;
    usedCount += take;
    touchedGmids.add(s.gmid);
  }

  _sync_glory_goods_avatar(cur, player_id, avatar, touchedGmids);
  return { ok: usedCount > 0, expGain, usedCount };
}

export function _handle_glory(conn, player_id, key, data, ctx) {
  const raw = load_feature_state(conn, player_id, "glory", _default_glory_state);
  const state = _normalize_glory_state(raw);

  if (key === "glory.getglorydata") {
    return ok(structuredClone(state));
  }

  if (
    key === "glory.glorylvup" ||
    key === "glory.glorylvupforonekey" ||
    key === "glory.glorylvupformax"
  ) {
    const [type_map, lv_map] = _get_glory_configs();
    const keys = Object.keys(lv_map || {}).map(Number);
    const max_lv = keys.length > 0 ? Math.max(...keys) : 200;
    let type_id = _safe_int(_arg(data, 0), 2);
    if (type_id !== 1 && type_id !== 2 && type_id !== 3) {
      type_id = 2;
    }
    const target = state.GloryInfo.find((e) => _safe_int(e.TypeId) === type_id);
    const old_lv = _safe_int(target.Lv, 0);
    if (old_lv >= max_lv) {
      return err("Đá đã đạt cấp tối đa!");
    }

    const unlimited = Boolean(temp_unlimited_config.is_unlimited());
    const goods_model_id = _safe_int(_arg(data, 1), 0);
    const item_guid = String(_arg(data, 2, "") || "");
    const avatar = {};
    const cur = conn.cursor();
    const base_cur_exp = (lv_map[old_lv] && lv_map[old_lv].exp_total) || 0;
    const cur_exp_clamped = Math.max(_safe_int(target.EXP, 0), base_cur_exp);

    let exp_gain = 0;
    if (key === "glory.glorylvup") {
      exp_gain = _glory_item_exp(goods_model_id);
      if (!unlimited) {
        let row = null;
        if (item_guid) {
          row = cur
            .execute("SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND id = ? AND num > 0", [
              player_id,
              item_guid,
            ])
            .fetchone();
        }
        if (row == null && goods_model_id > 0) {
          row = cur
            .execute(
              "SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0",
              [player_id, goods_model_id]
            )
            .fetchone();
        }
        if (row == null) {
          return err("Không đủ Đá Vinh Dự!");
        }
        const rowId = Array.isArray(row) ? row[0] : row.id;
        const rowGmid = Array.isArray(row) ? row[1] : row.goods_model_id;
        const rowNum = Array.isArray(row) ? row[2] : row.num;
        const cur_num = _safe_int(rowNum, 0);
        const gmid = _safe_int(rowGmid, goods_model_id);
        if (cur_num <= 0) {
          return err("Không đủ Đá Vinh Dự!");
        }
        exp_gain = _glory_item_exp(gmid);
        const new_num = cur_num - 1;
        if (new_num <= 0) {
          cur.execute("DELETE FROM player_goods WHERE id = ?", [rowId]);
        } else {
          cur.execute("UPDATE player_goods SET num = ? WHERE id = ?", [new_num, rowId]);
        }
        _sync_glory_goods_avatar(cur, player_id, avatar, new Set([gmid]));
      }
    } else if (key === "glory.glorylvupforonekey") {
      const next_base = (lv_map[old_lv + 1] && lv_map[old_lv + 1].exp_total) ?? base_cur_exp + 100;
      const needed = Math.max(1, next_base - cur_exp_clamped);
      if (unlimited) {
        exp_gain = needed;
      } else {
        const consumed = _consume_glory_diploma_stones(cur, player_id, needed, avatar);
        if (!consumed.ok || consumed.expGain <= 0) {
          return err("Không đủ Đá để tăng cấp!");
        }
        exp_gain = consumed.expGain;
      }
    } else {
      // glory.glorylvupformax: upgrade selected stone to max_lv (or as high as available stones allow)
      const max_exp = (lv_map[max_lv] && lv_map[max_lv].exp_total) ?? base_cur_exp;
      const neededToMax = Math.max(1, max_exp - cur_exp_clamped);
      if (unlimited) {
        exp_gain = neededToMax;
      } else {
        const consumed = _consume_glory_diploma_stones(cur, player_id, neededToMax, avatar);
        if (!consumed.ok || consumed.expGain <= 0) {
          return err("Không đủ Đá để tăng cấp!");
        }
        exp_gain = consumed.expGain;
      }
    }

    let new_exp = cur_exp_clamped + exp_gain;
    let new_lv = old_lv;
    while (new_lv < max_lv && new_lv + 1 in lv_map && new_exp >= lv_map[new_lv + 1].exp_total) {
      new_lv += 1;
    }
    if (new_lv >= max_lv) {
      new_lv = max_lv;
      new_exp = (lv_map[max_lv] && lv_map[max_lv].exp_total) ?? new_exp;
    }

    target.Lv = new_lv;
    target.EXP = new_exp;
    target.CritOdds = _glory_crit_odds(new_lv, new_exp, lv_map);

    _recompute_glory_attrs(state);
    save_feature_state(conn, player_id, "glory", state);

    if (ctx && typeof ctx.recalc_player_slots === "function") {
      const [slots, total_fap] = ctx.recalc_player_slots(conn, player_id);
      avatar.SlotInfo = slots;
      avatar.FAP = total_fap;
    }

    const attr_enum_id = type_map[type_id].enum_id;
    const new_attr_num = new_lv * type_map[type_id].add_value;
    const changed_attrs =
      new_lv > old_lv ? [{ AddAttrEnumId: attr_enum_id, AddAttrNum: new_attr_num }] : [];

    return ok(
      {
        TypeId: target.TypeId,
        Lv: target.Lv,
        EXP: target.EXP,
        CritOdds: target.CritOdds,
        ExtraSTA: state.ExtraSTA,
        AddAttrInfo: changed_attrs,
        GloryInfo: structuredClone(state.GloryInfo),
      },
      avatar
    );
  }

  return null;
}
