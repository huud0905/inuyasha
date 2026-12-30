import {
  _build_self_rank_row,
  _build_remote_formation,
  _handle_pvp,
  _handle_leaderboard,
  _handle_lightenstar,
  _handle_glory,
} from "./rpc_pvp_social_part1.js";
export { _build_self_rank_row, _build_remote_formation };
import { HERO_MODELS, normalizeHeroRebornId, nowTs, resolveHeroRebornClassId, uuid4 } from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import {
  err,
  get_goods_qty,
  grant_reward_list,
  load_feature_state,
  ok,
  parse_resource_str_to_reward,
  rank_fixtures,
  save_feature_state,
  spend_currency,
  spend_goods,
  MOCK_GUILD,
} from "./rpc_common.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";
import * as mp from "./multiplayer_store.js";
import { gddhRankOf, nextGddhSeasonEnd, rankedGddh, rankGddhGuilds } from "./gddh_board.js";
import { ledgerRecord } from "./resource_ledger.js";
import { handle_profile_rpc } from "./player_profile.js";
import { settleFight, stabilize } from "./fight_replay.js";
import { timesNum, welfareTimes } from "./event_effects.js";
import {
  aggregateConsumeQuantities,
  consumeStackedEntityBatch,
  normStackNum,
} from "./entity_stack_helper.js";
import { mergeAvatarDiff, mergeAvatars } from "./avatar_merge.js";

/**
 * Safe integer conversion.
 */
function _safe_int(val, defaultVal = 0) {
  if (val === null || val === undefined || val === "" || typeof val === "object") {
    return defaultVal;
  }
  if (typeof val === "boolean") {
    return val ? 1 : 0;
  }
  const n = Number(val);
  if (Number.isFinite(n)) {
    return Math.trunc(n);
  }
  const parsed = parseInt(String(val), 10);
  return Number.isFinite(parsed) ? parsed : defaultVal;
}

/**
 * Get argument from array by index.
 */
function _arg(data, idx, defaultVal = null) {
  if (Array.isArray(data) && idx >= 0 && idx < data.length) {
    return data[idx];
  }
  return defaultVal;
}

/**
 * Fetch player from database.
 */
function _fetch_player(conn, player_id) {
  const row = conn.execute("SELECT * FROM players WHERE player_id = ?", [player_id]).fetchone();
  if (!row) {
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
  return row;
}

/**
 * Extract model ID from slot entry.
 */
function _slot_entry_model_id(entry, defaultVal = 12010001) {
  if (typeof entry === "object" && entry !== null) {
    return _safe_int(entry.HeroModelId ?? entry.ModelId, defaultVal);
  }
  return _safe_int(entry, defaultVal);
}

/**
 * Convert slots to hero models array.
 */
function _slot_hero_models(slots) {
  const models = [];
  for (let idx = 0; idx < slots.length; idx++) {
    const s = slots[idx];
    if (!s || typeof s !== "object") continue;
    const mid = _safe_int(s.ModelId ?? s.HeroModelId ?? 0);
    if (mid > 0) {
      models.push({
        Id: String(s.HeroId ?? `slot_${idx + 1}`),
        HeroModelId: mid,
      });
    }
  }
  return models;
}

/**
 * Add server/zone/guild/name fields for round32g rank strings.
 */
function _round32g_rank_strings(row) {
  return {
    ...row,
    ServerName: "Hòa Bình S1",
    Zone: "Hòa Bình S1",
    Guild: "",
    GuildName: "",
    Name: String(row.Name ?? ""),
  };
}

/**
 * Normalize rank fixtures from rpc_common.
 */
function _normalize_fixtures() {
  const raw = rank_fixtures();
  const rows = [];
  for (let idx = 0; idx < raw.length; idx++) {
    const item = raw[idx];
    const row = { ...item };
    row.PlayerId = row.PlayerId ?? `npc_${idx + 1}`;
    row.Name = row.Name ?? `Đối thủ ${idx + 1}`;
    row.Lv = Math.max(10, 60 - idx * 3);
    row.FAP = Math.max(5000, 120000 - idx * 8000);
    row.Rank = row.Rank ?? (idx + 1);
    row.HeadImageId = row.HeadImageId ?? 12010001;
    row.FashionModelId = row.FashionModelId ?? 0;
    row.StarId = row.StarId ?? 0;
    const models = row.SlotHeroModelIdList ?? [12010001];
    if (Array.isArray(models)) {
      for (let i = 0; i < models.length; i++) {
        if (typeof models[i] === "number") {
          models[i] = { Id: `npc_${idx + 1}_${i + 1}`, HeroModelId: models[i] };
        }
      }
    }
    rows.push(_round32g_rank_strings(row));
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 5. Goddess Kiss / Xhzw (xhzw.*)
// ---------------------------------------------------------------------------

let _XHZW_CONFIG_CACHE = null;
let _XHZW_TOP_POOLS = null;

function _xhzw_top_pools() {
  if (_XHZW_TOP_POOLS === null) {
    const orange = [];
    const pink = [];
    const equipment = Object.entries(apk_config_engine._load_items("EquipModel.json") || {})
      .sort(([id_a], [id_b]) => Number(id_a) - Number(id_b));
    for (const [model_id, { colorLV, typeID }] of equipment) {
      if (typeID !== 1301 && typeID !== 1303) continue;
      if (colorLV === 5) orange.push(`${typeID},${model_id},1`);
      if (colorLV === 6) pink.push(`${typeID},${model_id},1`);
    }
    _XHZW_TOP_POOLS = [orange, pink];
  }
  return _XHZW_TOP_POOLS;
}

function _is_xhzw_top_resource(resource) {
  return _xhzw_top_pools().some(pool => pool.includes(resource));
}

function _pick_xhzw_top_resource(exclude) {
  const [orange, pink] = _xhzw_top_pools();
  const r = Math.random();
  const pool = pink.length > 0 && (r < 0.10 || orange.length === 0) ? pink : orange;
  if (pool.length === 0) throw new Error("Xhzw reward 10 has no eligible equipment");
  const candidates = pool.length > 1 && exclude !== undefined
    ? pool.filter(resource => resource !== exclude)
    : pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function _load_xhzw_configs() {
  if (_XHZW_CONFIG_CACHE === null) {
    const reward_items = apk_config_engine._load_items("XhzwRewardModel.json");
    const lip_items = apk_config_engine._load_items("XhzwLipRelation.json");
    const config_items = apk_config_engine._load_items("XhzwConfig.json");
    const rewards = Object.values(reward_items || {});
    const lips = Object.values(lip_items || {});
    const cfg_values = Object.values(config_items || {});
    const cfg = (cfg_values[0] && typeof cfg_values[0] === "object") ? cfg_values[0] : {};
    const reward_rows = rewards
      .filter(r => r && typeof r === "object")
      .sort((a, b) => _safe_int(a.ID, 0) - _safe_int(b.ID, 0))
      .slice(0, 10);
    const lip_integral = {};
    for (const row of lips) {
      if (!row || typeof row !== "object") continue;
      const id = _safe_int(row.ID ?? row.lipNum, 0);
      const integral = _safe_int(row.integral ?? row.Integral ?? row.perIntegral, 0);
      lip_integral[id] = integral;
    }
    const lip_weights = [];
    for (const row of lips) {
      if (!row || typeof row !== "object") continue;
      const lip = _safe_int(row.ID ?? row.lipNum, 0);
      const weight = Math.max(0, _safe_int(row.oddsWeight, 0));
      if (1 <= lip && lip <= 6) {
        lip_weights.push([lip, weight]);
      }
    }
    const reward_pools = reward_rows.map((row, index) => {
      if (index === 9) return _xhzw_top_pools().flat();
      const pool = new Set();
      for (const [source_index, source] of reward_rows.entries()) {
        const [type, model_id, count] = String(source.rewardResource ?? "").split(",").map(Number);
        const equipment = type === 1301 || type === 1303;
        if (Math.abs(index - source_index) > 2) continue;
        if (equipment) {
          pool.add(`${type},${model_id},1`);
        } else if (type === 1111 || type === 1112 || type === 1117) {
          const scaled = Math.round(count * row.needIntegral / source.needIntegral);
          const amount = type === 1111 ? scaled : Math.round(scaled / 1000) * 1000;
          pool.add(`${type},${model_id},${Math.max(1, amount)}`);
        }
      }
      return [...pool];
    });
    const refresh_prices = Object.values(apk_config_engine._load_items("XhzwRewardRefreshPriceRelation.json") || {})
      .sort((a, b) => _safe_int(a.num, 0) - _safe_int(b.num, 0));
    const vip_caps = new Map(Object.values(apk_config_engine._load_items("VipModel.json") || {})
      .map(row => [_safe_int(row.LV, 0), _safe_int(row.XHZWRewardRefreshMaxNum, 1)]));
    _XHZW_CONFIG_CACHE = [reward_rows, lip_integral, lip_weights, cfg, reward_pools, refresh_prices, vip_caps];
  }
  return _XHZW_CONFIG_CACHE;
}

function _default_xhzw_state() {
  const [reward_rows, , , cfg] = _load_xhzw_configs();
  const now = nowTs();
  return {
    Integral: 0,
    PerIntegral: 0,
    TurnCount: 0,
    LipNum: 0,
    AlterCount: 0,
    TotalAlterCount: 0,
    MaxFreeRefreshNum: _safe_int(cfg.maxFreeRefreshNum, 5),
    LastRefreshTime: now,
    IfOpenRefresh: 1,
    RewardRefreshCount: 0,
    XhzwRewardInfo: reward_rows.map(row => {
      const reward_id = _safe_int(row.ID, 0);
      const resource = String(row.rewardResource ?? "");
      return {
        RewardId: reward_id,
        RewardResource: reward_id === 10 && !_is_xhzw_top_resource(resource)
          ? _pick_xhzw_top_resource()
          : resource,
        RewardStatus: 3,
      };
    }),
  };
}

function _sync_xhzw_state(state) {
  const [reward_rows] = _load_xhzw_configs();
  const existing = state.XhzwRewardInfo || [];
  const by_id = {};
  for (const entry of existing) {
    if (entry && typeof entry === "object") {
      by_id[_safe_int(entry.RewardId, 0)] = entry;
    }
  }
  const integral = _safe_int(state.Integral, 0);
  const synced = [];
  let repaired_top_reward = false;
  for (const row of reward_rows) {
    const reward_id = _safe_int(row.ID, 0);
    const previous = by_id[reward_id] || {};
    let status = _safe_int(previous.RewardStatus, 3);
    if (reward_id === 10 && status === 2) {
      synced.push(previous);
      continue;
    }
    if (status === 0) status = 3;
    if (status === 3 && integral >= _safe_int(row.needIntegral, 0)) {
      status = 1;
    }
    const resource = previous.RewardResource;
    const valid_resource = typeof resource === "string" &&
      /^\s*0*[1-9]\d*\s*,\s*\d+\s*,\s*0*[1-9]\d*\s*$/.test(resource);
    let reward_resource = valid_resource ? resource : String(row.rewardResource ?? "");
    if (reward_id === 10 && !_is_xhzw_top_resource(by_id[reward_id] ? resource : reward_resource)) {
      reward_resource = _pick_xhzw_top_resource();
      repaired_top_reward = true;
    }
    synced.push({
      RewardId: reward_id,
      RewardResource: reward_resource,
      RewardStatus: status,
    });
  }
  state.XhzwRewardInfo = synced;
  state.MaxFreeRefreshNum = Math.max(5, _safe_int(state.MaxFreeRefreshNum, 5));
  return repaired_top_reward;
}

function _weighted_xhzw_lip(weights) {
  const valid = weights.filter(([lip, weight]) => 1 <= lip && lip <= 6 && weight > 0);
  if (valid.length === 0) {
    return Math.floor(Math.random() * 6) + 1;
  }
  const total = valid.reduce((sum, [, w]) => sum + w, 0);
  let target = Math.floor(Math.random() * total) + 1;
  for (const [lip, weight] of valid) {
    target -= weight;
    if (target <= 0) return lip;
  }
  return valid[valid.length - 1][0];
}

export function _handle_xhzw(conn, player_id, key, data, ctx) {
  const state = load_feature_state(conn, player_id, "xhzw", _default_xhzw_state);
  const now = nowTs();
  const day = Math.floor((now + 25200) / 86400);
  const reset = state.Day !== day;
  if (reset) {
    state.TurnCount = 0;
    state.AlterCount = 0;
    if (state.LifeAlterCount === undefined) {
      state.LifeAlterCount = _safe_int(state.TotalAlterCount, 0);
    }
    state.TotalAlterCount = 0;
    state.RewardRefreshCount = 0;
    state.Day = day;
    state.LastRefreshTime = now;
  }
  const repaired_top_reward = _sync_xhzw_state(state);
  if (reset || repaired_top_reward) save_feature_state(conn, player_id, "xhzw", state);
  const [, lip_integral, lip_weights, cfg, reward_pools, refresh_prices, vip_caps] = _load_xhzw_configs();
  const unlimited = temp_unlimited_config.is_unlimited();

  if (key === "xhzw.getxhzwinfo") {
    return ok(JSON.parse(JSON.stringify(state)));
  }

  if (key === "xhzw.xhzwturn") {
    if (!unlimited && _safe_int(state.TurnCount, 0) >= _safe_int(cfg.maxNum, 5)) {
      return err("Hôm nay đã hết lượt Ước");
    }
    if (_safe_int(state.LipNum, 0) > 0) return err("Hãy nhận điểm (OK) trước khi Ước tiếp");
    const lip = _weighted_xhzw_lip(lip_weights);
    state.TurnCount = _safe_int(state.TurnCount, 0) + 1;
    state.LipNum = lip;
    state.PerIntegral = lip_integral[lip] ?? 0;
    state.AlterCount = 0;
    state.LastRefreshTime = nowTs();
    save_feature_state(conn, player_id, "xhzw", state);
    return ok(JSON.parse(JSON.stringify(state)));
  }

  if (key === "xhzw.xhzwalterluck") {
    const old_lip = _safe_int(state.LipNum, 0);
    if (old_lip <= 0) return err("Hãy Ước trước khi Đổi Vận");
    if (old_lip >= 6) return err("Đã đạt tối đa 6 lá");
    let av = null;
    if (!unlimited && _safe_int(state.TotalAlterCount, 0) >= state.MaxFreeRefreshNum) {
      const [, item_id, item_cost] = String(cfg.refreshUseResource ?? "1605,16050012,1").split(",").map(Number);
      const [, , gold_cost] = String(cfg.refreshUse ?? "1112,0,80000").split(",").map(Number);
      const [used_item, item_avatar] = get_goods_qty(conn, player_id, item_id) >= item_cost
        ? spend_goods(conn, player_id, item_id, item_cost, ctx)
        : [false, null];
      if (used_item) {
        av = item_avatar;
      } else {
        const [paid, gold_avatar] = spend_currency(conn, player_id, "gold", gold_cost);
        if (!paid) return err("Không đủ Vàng");
        av = gold_avatar;
      }
    }
    const increment = Math.random() < 0.66 ? 1 : 2;
    const new_lip = Math.min(6, Math.max(1, old_lip) + increment);
    state.AlterCount = _safe_int(state.AlterCount, 0) + 1;
    const oldTotal = _safe_int(state.TotalAlterCount, 0);
    state.TotalAlterCount = oldTotal + 1;
    state.LifeAlterCount = _safe_int(state.LifeAlterCount, oldTotal) + 1; // cả đời, không xoá theo ngày
    state.LipNum = new_lip;
    state.PerIntegral = lip_integral[new_lip] ?? 0;
    save_feature_state(conn, player_id, "xhzw", state);
    return ok(
      {
        Integral: state.Integral,
        PerIntegral: state.PerIntegral,
        AlterCount: state.AlterCount,
        TotalAlterCount: state.TotalAlterCount,
        LipNum: state.LipNum,
      },
      av
    );
  }

  if (key === "xhzw.xhzwalterlucklock") {
    const lip = _safe_int(state.LipNum, 0);
    if (lip <= 0) return ok({ ...JSON.parse(JSON.stringify(state)), BaseGetGameResourceList: [] });
    const gained = lip_integral[lip] ?? Math.max(1, _safe_int(state.PerIntegral, 1));
    const newIntegral = _safe_int(state.Integral, 0) + gained;
    state.Integral = newIntegral;
    state.LifeBestIntegral = Math.max(_safe_int(state.LifeBestIntegral, 0), newIntegral);
    state.PerIntegral = 0;
    state.LipNum = 0;
    state.AlterCount = 0;
    state.LastRefreshTime = nowTs();
    _sync_xhzw_state(state);
    save_feature_state(conn, player_id, "xhzw", state);
    return ok({ ...JSON.parse(JSON.stringify(state)), BaseGetGameResourceList: [] });
  }

  if (key === "xhzw.refreshxhzwrewardlist") {
    const refresh_count = _safe_int(state.RewardRefreshCount, 0);
    let av = null;
    if (refresh_count > 0 && !unlimited) {
      const player = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
      const vip = _safe_int(player?.vip ?? player?.[0], 0);
      const cap = vip_caps.get(vip) ?? vip_caps.get(0) ?? 1;
      if (refresh_count > cap) return err("Đã hết lượt làm mới hôm nay");
      const price = refresh_prices.find(row => _safe_int(row.num, 0) === refresh_count) ?? refresh_prices.at(-1);
      const [paid, av_spend] = spend_currency(conn, player_id, "diamond", _safe_int(price?.diamond, 100));
      if (!paid) return err("Không đủ Kim Cương");
      av = av_spend;
    }
    state.RewardRefreshCount = refresh_count + 1;
    const rewards = state.XhzwRewardInfo || [];
    const all_claimed = rewards.length === 10 && rewards.every(
      e => e && typeof e === "object" && _safe_int(e.RewardStatus, 0) === 2
    );
    if (all_claimed) {
      state.Integral = 0;
      for (const entry of rewards) {
        entry.RewardStatus = 3;
      }
    }
    for (const [index, entry] of rewards.entries()) {
      if (_safe_int(entry.RewardStatus, 0) === 2) continue;
      if (index === 9) {
        entry.RewardResource = _pick_xhzw_top_resource(entry.RewardResource);
        continue;
      }
      const candidates = reward_pools[index].filter(resource => resource !== entry.RewardResource);
      if (candidates.length > 0) {
        entry.RewardResource = candidates[Math.floor(Math.random() * candidates.length)];
      }
    }
    save_feature_state(conn, player_id, "xhzw", state);
    return ok(
      {
        XhzwRewardInfo: JSON.parse(JSON.stringify(state.XhzwRewardInfo)),
        RewardRefreshCount: state.RewardRefreshCount,
        Integral: state.Integral,
      },
      av
    );
  }

  if (key === "xhzw.receiverewardforonekey") {
    _sync_xhzw_state(state);
    const reward_groups = [];
    for (const entry of state.XhzwRewardInfo || []) {
      if (_safe_int(entry.RewardStatus, 0) === 1) {
        const resource = apk_config_engine.parse_resource_str(entry.RewardResource);
        if (resource) reward_groups.push(resource);
        entry.RewardStatus = 2;
      }
    }
    let av = null;
    if (reward_groups.length > 0) {
      av = grant_reward_list(conn, player_id, reward_groups, ctx);
    }
    save_feature_state(conn, player_id, "xhzw", state);
    return ok(
      {
        XhzwRewardInfo: JSON.parse(JSON.stringify(state.XhzwRewardInfo)),
        Integral: state.Integral,
        BaseGetGameResourceList: reward_groups,
      },
      av
    );
  }

  return null;
}

// ---------------------------------------------------------------------------
// 6. Hero Reborn / RebirthLayer (reborninfo.*)
// ---------------------------------------------------------------------------

function _default_reborn_state() {
  return { heroes: {} };
}

function _hero_model_cfg_for_hero(conn, player_id, hero_id) {
  try {
    const row = conn
      .execute("SELECT hero_model_id FROM player_heroes WHERE player_id = ? AND id = ?", [player_id, hero_id])
      .fetchone();
    const mid = _safe_int(row?.hero_model_id ?? row?.[0], 0);
    return mid > 0 ? HERO_MODELS[mid] || HERO_MODELS[String(mid)] || null : null;
  } catch (_) {
    return null;
  }
}

function _base_reborn_id_for_hero(conn, player_id, hero_id) {
  const hm = _hero_model_cfg_for_hero(conn, player_id, hero_id);
  return resolveHeroRebornClassId(hm) * 1000;
}

function _get_hero_reborn(conn, player_id, state, hero_id) {
  const heroes = state.heroes || (state.heroes = {});
  const key = String(hero_id);
  const hm = _hero_model_cfg_for_hero(conn, player_id, hero_id);
  const baseId = resolveHeroRebornClassId(hm) * 1000;
  if (!Object.prototype.hasOwnProperty.call(heroes, key)) {
    heroes[key] = {
      HeroId: hero_id,
      RebornId: baseId,
      RebornStepInfo: Array.from({ length: 4 }, (_, i) => ({ Num: i + 1, Status: 0 })),
    };
  } else {
    const curId = _safe_int(heroes[key].RebornId, 0);
    const normId = normalizeHeroRebornId(hm, curId);
    if (normId !== curId) {
      heroes[key].RebornId = normId;
    }
    if (!Array.isArray(heroes[key].RebornStepInfo) || heroes[key].RebornStepInfo.length !== 4) {
      const prev = Array.isArray(heroes[key].RebornStepInfo) ? heroes[key].RebornStepInfo : [];
      heroes[key].RebornStepInfo = Array.from({ length: 4 }, (_, i) => {
        const found = prev.find((s) => _safe_int(s?.Num) === i + 1);
        return { Num: i + 1, Status: _safe_int(found?.Status, 0) ? 1 : 0 };
      });
    }
  }
  return heroes[key];
}

function _reborn_recalc_avatar(conn, player_id, ctx) {
  if (ctx && typeof ctx.recalc_player_slots === "function") {
    const [slots, total_fap] = ctx.recalc_player_slots(conn, player_id);
    return { SlotInfo: slots, FAP: total_fap };
  }
  return {};
}

export function _handle_reborninfo(conn, player_id, key, data, ctx) {
  // Hợp thành/tinh luyện vật phẩm chuyển sinh có tham số đầu là modelId, không phải ID tướng: để handler tiến trình xử lý.
  if (key === "reborninfo.reborngoodscompose" || key === "reborninfo.reborngoodsrefine") return null;
  const hero_id = _arg(data, 0, "");
  if (
    !((typeof hero_id === "string" && hero_id.trim()) || (typeof hero_id === "number" && Number.isFinite(hero_id))) ||
    ["__proto__", "constructor", "prototype"].includes(String(hero_id)) ||
    !conn.execute("SELECT 1 FROM player_heroes WHERE player_id = ? AND id = ?", [player_id, hero_id]).fetchone()
  ) {
    return err("Tướng không tồn tại");
  }
  const state = load_feature_state(conn, player_id, "reborn", _default_reborn_state);
  const hero_reborn = _get_hero_reborn(conn, player_id, state, hero_id);

  const singleSlot = key === "reborninfo.activate";
  const activateOnly = singleSlot || key === "reborninfo.composeandactivateforonekey";
  const singleStep = key === "reborninfo.reborn";
  if (activateOnly || singleStep || key === "reborninfo.rebornmax") {
    const slotId = singleSlot ? Number(_arg(data, 1)) : 0;
    if (singleSlot && (!Number.isInteger(slotId) || slotId < 1 || slotId > 4)) {
      return err("Ô chuyển sinh không hợp lệ");
    }
    const selectedDups = singleStep ? aggregateConsumeQuantities(_arg(data, 1, [])) : null;
    const baseId = _base_reborn_id_for_hero(conn, player_id, hero_id);
    let curId = _safe_int(hero_reborn.RebornId, baseId);
    if (curId < 1000) curId = baseId;

    const rbModels = apk_config_engine._load_items("RebornLvModel.json") || {};
    const rbSlots = apk_config_engine._load_items("RebornSlotRelation.json") || {};

    const heroRow = conn
      .execute("SELECT lv, hero_model_id FROM player_heroes WHERE player_id = ? AND id = ?", [player_id, hero_id])
      .fetchone();
    const heroLv = _safe_int(heroRow?.lv ?? heroRow?.[0], 1);
    const heroMid = _safe_int(heroRow?.hero_model_id ?? heroRow?.[1], 0);
    const hm = heroMid > 0 ? HERO_MODELS[heroMid] : null;
    const isMainHero = _safe_int(hm?.specialType, 0) === 255;
    const unlimited = temp_unlimited_config.is_unlimited();

    const pRow = conn.execute("SELECT gold FROM players WHERE player_id = ?", [player_id]).fetchone();
    let gold = Math.max(0, Number(pRow?.gold ?? pRow?.[0] ?? 0));

    const propCounts = new Map();
    const rebornGoodsCounts = new Map();
    if (!unlimited) {
      for (const gr of conn
        .execute(
          "SELECT category, goods_model_id, SUM(num) AS total_num FROM player_goods WHERE player_id = ? AND category IN ('props', 'reborn_goods') GROUP BY category, goods_model_id",
          [player_id]
        )
        .fetchall()) {
        const cat = String(gr.category ?? gr[0] ?? "");
        const mid = _safe_int(gr.goods_model_id ?? gr[1], 0);
        const total = Math.max(0, Number(gr.total_num ?? gr[2] ?? 0));
        if (mid <= 0) continue;
        if (cat === "reborn_goods") {
          rebornGoodsCounts.set(mid, (rebornGoodsCounts.get(mid) || 0) + total);
        } else {
          propCounts.set(mid, (propCounts.get(mid) || 0) + total);
        }
      }
    }

    // Collect protected hero IDs (deployed slots + mate slots + self)
    const protectedHeroes = new Set([String(hero_id)]);
    for (const dr of conn.execute("SELECT hero_id FROM player_slots WHERE player_id = ?", [player_id]).fetchall()) {
      const dhid = dr.hero_id !== undefined ? dr.hero_id : dr[0];
      if (dhid) protectedHeroes.add(String(dhid));
    }
    const mateRow = conn
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'mate_slots'", [player_id])
      .fetchone();
    const mateJson = mateRow?.data_json ?? mateRow?.[0];
    if (mateJson) {
      try {
        const mateObj = JSON.parse(mateJson);
        for (const mv of Object.values(mateObj || {})) {
          const mhid = mv?.HeroId ?? mv?.hero_id;
          if (mhid) protectedHeroes.add(String(mhid));
        }
      } catch (_) {}
    }

    // Collect clean duplicate hero cards (matches Lua checkHeroIsClean; Universal Stack aware)
    const cleanDupStacks = [];
    let totalCleanDups = 0;
    if (!activateOnly && !isMainHero && heroMid > 0) {
      const wfState = load_feature_state(conn, player_id, "v600_warfare", () => ({ Heroes: {} }));
      const dmState = load_feature_state(conn, player_id, "v600_demon", () => ({ Heroes: {} }));
      const wfHeroes = (wfState && typeof wfState.Heroes === "object" && wfState.Heroes) || {};
      const dmHeroes = (dmState && typeof dmState.Heroes === "object" && dmState.Heroes) || {};
      const rbHeroes = (state && typeof state.heroes === "object" && state.heroes) || {};
      for (const hr of conn
        .execute(
          "SELECT id, lv, step, lianti_lv, warfare_color_lv, stack_num FROM player_heroes WHERE player_id = ? AND hero_model_id = ? AND id != ?",
          [player_id, heroMid, hero_id]
        )
        .fetchall()) {
        const rid = String(hr.id ?? hr[0] ?? "");
        if (!rid || protectedHeroes.has(rid)) continue;
        const rLv = _safe_int(hr.lv ?? hr[1], 1);
        const rStep = _safe_int(hr.step ?? hr[2], 0);
        const rLianti = _safe_int(hr.lianti_lv ?? hr[3], 0);
        const rWfColor = _safe_int(hr.warfare_color_lv ?? hr[4], 0);
        const rStack = normStackNum(hr.stack_num ?? hr[5], 1);
        const rWfLv = _safe_int(wfHeroes[rid]?.WarfareLv, 0);
        const rDemon = _safe_int(dmHeroes[rid]?.DemonLv, 0);
        const rRebornRaw = _safe_int(rbHeroes[rid]?.RebornId, 0);
        const rRebornProg = rRebornRaw >= 1000 ? (rRebornRaw % 1000) : rRebornRaw;
        if (rLv <= 1 && rStep === 0 && rLianti === 0 && rWfColor === 0 && rWfLv === 0 && rDemon === 0 && rRebornProg === 0) {
          const remaining = selectedDups ? selectedDups.get(rid) || 0 : rStack;
          if (remaining > rStack) return err("Tướng tiêu hao không hợp lệ");
          if (remaining <= 0) continue;
          cleanDupStacks.push({ id: rid, remaining });
          totalCleanDups += remaining;
        }
      }
    }

    if (selectedDups && cleanDupStacks.length !== selectedDups.size) {
      return err("Tướng tiêu hao không hợp lệ");
    }

    const getSlotListForId = (rbId) => {
      const raw = rbSlots[String(rbId)] || rbSlots[rbId];
      if (!raw) return [];
      return Array.isArray(raw) ? raw : Object.values(raw);
    };

    let dupCursor = 0;
    let totalSpentGold = 0;
    const spentProps = new Map();
    const spentRebornGoods = new Map();
    const consumedHeroQtyMap = new Map();
    let stepsDone = 0;
    let activatedSlots = 0;
    let stopReason = "max";
    let needLv = 0;

    // Normalize current step statuses
    const curSteps = Array.from({ length: 4 }, (_, i) => {
      const found = (hero_reborn.RebornStepInfo || []).find((s) => _safe_int(s?.Num) === i + 1);
      return { Num: i + 1, Status: _safe_int(found?.Status, 0) ? 1 : 0 };
    });

    const maxSteps = activateOnly ? 0 : (singleStep ? 1 : 120);
    for (let guard = 0; guard < maxSteps; guard++) {
      const nextId = curId + 1;
      const curCfg = rbModels[String(curId)] || rbModels[curId];
      const nextCfg = rbModels[String(nextId)] || rbModels[nextId];
      if (!curCfg || !nextCfg) {
        stopReason = "max";
        break;
      }

      const reqLv = Math.max(0, _safe_int((singleStep ? nextCfg : curCfg).needLv, 0));
      if (heroLv < reqLv) {
        stopReason = "need_lv";
        needLv = reqLv;
        break;
      }

      if (singleStep && curSteps.some((st) => st.Status !== 1)) {
        return err("Chưa kích hoạt đủ ô chuyển sinh");
      }

      // 1) Required reborn_goods for any unactivated doll slots on curId
      const reqRebornGoods = new Map();
      const slotsCfg = getSlotListForId(curId);
      for (const st of curSteps) {
        if (st.Status === 1) continue;
        const sc = slotsCfg.find((x) => _safe_int(x?.num) === st.Num);
        const useMid = _safe_int(sc?.useModelID, 0);
        if (useMid > 0) {
          reqRebornGoods.set(useMid, (reqRebornGoods.get(useMid) || 0) + 1);
        }
      }

      // 2) Required Gold + props from curCfg.useStr
      let stepGold = 0;
      const reqProps = new Map();
      const useStr = String(curCfg.useStr || "");
      for (const part of useStr.split("||")) {
        const segs = part.split(",").map((s) => s.trim());
        if (segs.length < 3) continue;
        const rtype = _safe_int(segs[0], 0);
        const rmid = _safe_int(segs[1], 0);
        const amt = Math.max(0, _safe_int(segs[2], 0));
        if (amt <= 0) continue;
        if (rtype === 1112) {
          stepGold += amt;
        } else if (rmid > 0) {
          reqProps.set(rmid, (reqProps.get(rmid) || 0) + amt);
        }
      }

      // 3) Required clean duplicate heroes (ignored for main hero)
      const reqDups = isMainHero ? 0 : Math.max(0, _safe_int(curCfg.useSameHeroNum, 0));

      // Validate atomically before committing
      if (!unlimited && gold < stepGold) {
        stopReason = "no_gold";
        break;
      }
      let okGoods = true;
      if (!unlimited) {
        for (const [mid, amt] of reqRebornGoods.entries()) {
          if ((rebornGoodsCounts.get(mid) || 0) < amt) {
            okGoods = false;
            break;
          }
        }
      }
      if (!okGoods) {
        stopReason = "no_reborn_goods";
        break;
      }
      let okProps = true;
      if (!unlimited) {
        for (const [mid, amt] of reqProps.entries()) {
          if ((propCounts.get(mid) || 0) < amt) {
            okProps = false;
            break;
          }
        }
      }
      if (!okProps) {
        stopReason = "no_material";
        break;
      }
      if (totalCleanDups < reqDups || (singleStep && totalCleanDups !== reqDups)) {
        stopReason = "no_same_hero";
        break;
      }

      // Commit step in memory
      if (!unlimited) {
        gold = Math.max(0, gold - stepGold);
        totalSpentGold += stepGold;
        for (const [mid, amt] of reqRebornGoods.entries()) {
          rebornGoodsCounts.set(mid, Math.max(0, (rebornGoodsCounts.get(mid) || 0) - amt));
          spentRebornGoods.set(mid, (spentRebornGoods.get(mid) || 0) + amt);
        }
        for (const [mid, amt] of reqProps.entries()) {
          propCounts.set(mid, Math.max(0, (propCounts.get(mid) || 0) - amt));
          spentProps.set(mid, (spentProps.get(mid) || 0) + amt);
        }
      }
      let needDups = reqDups;
      while (needDups > 0 && dupCursor < cleanDupStacks.length) {
        const entry = cleanDupStacks[dupCursor];
        if (!entry || entry.remaining <= 0) {
          dupCursor++;
          continue;
        }
        const take = Math.min(needDups, entry.remaining);
        entry.remaining -= take;
        totalCleanDups -= take;
        needDups -= take;
        consumedHeroQtyMap.set(entry.id, (consumedHeroQtyMap.get(entry.id) || 0) + take);
        if (entry.remaining <= 0) dupCursor++;
      }

      curId = nextId;
      for (const st of curSteps) {
        st.Status = 0;
      }
      stepsDone++;
    }

    // Also activate any affordable unactivated doll slots on the final tier
    const finalSlotsCfg = singleStep ? [] : getSlotListForId(curId);
    for (const st of singleStep ? [] : curSteps) {
      if (st.Status === 1 || (singleSlot && st.Num !== slotId)) continue;
      const sc = finalSlotsCfg.find((x) => _safe_int(x?.num) === st.Num);
      const useMid = _safe_int(sc?.useModelID, 0);
      if (activateOnly && (!sc || useMid <= 0)) continue;
      if (unlimited || useMid <= 0 || (rebornGoodsCounts.get(useMid) || 0) >= 1) {
        if (!unlimited && useMid > 0) {
          rebornGoodsCounts.set(useMid, Math.max(0, (rebornGoodsCounts.get(useMid) || 0) - 1));
          spentRebornGoods.set(useMid, (spentRebornGoods.get(useMid) || 0) + 1);
        }
        st.Status = 1;
        activatedSlots++;
      }
    }

    if (stepsDone === 0 && activatedSlots === 0) {
      if (activateOnly) return err("Không có ô chuyển sinh có thể kích hoạt");
      if (singleStep) return err("Không đủ điều kiện chuyển sinh");
      return ok({
        ...JSON.parse(JSON.stringify(hero_reborn)),
        StepsDone: 0,
        ActivatedSlots: 0,
        ConsumedHeroIds: [],
        Reason: stopReason,
        NeedLv: needLv,
      });
    }

    const av = {};
    let depletedHeroIds = [];
    conn.execute("SAVEPOINT reborn_progress");
    try {
      if (!unlimited && totalSpentGold > 0) {
        const [goldOk, goldAv] = spend_currency(conn, player_id, "gold", totalSpentGold);
        if (!goldOk) throw new Error("Không đủ vàng");
        mergeAvatarDiff(av, goldAv);
      }
      if (!unlimited) {
        for (const [mid, amt] of spentProps.entries()) {
          const [goodsOk, gAv] = spend_goods(conn, player_id, mid, amt, ctx, 1605);
          if (!goodsOk) throw new Error("Không đủ nguyên liệu");
          if (gAv?.GoodsInfo) {
            av.GoodsInfo = { ...(av.GoodsInfo || {}), ...gAv.GoodsInfo };
          }
        }
        for (const [mid, amt] of spentRebornGoods.entries()) {
          const [goodsOk, gAv] = spend_goods(conn, player_id, mid, amt, ctx, 2701);
          if (!goodsOk) throw new Error("Không đủ nguyên liệu chuyển sinh");
          if (gAv?.RebornGoodsList) {
            av.RebornGoodsList = { ...(av.RebornGoodsList || {}), ...gAv.RebornGoodsList };
          }
        }
      }
      if (consumedHeroQtyMap.size > 0) {
        const batchRes = consumeStackedEntityBatch(conn, player_id, "Hero", consumedHeroQtyMap, { avatar: av });
        const expected = [...consumedHeroQtyMap.values()].reduce((sum, qty) => sum + qty, 0);
        if (batchRes.totalConsumed !== expected) throw new Error("Tướng tiêu hao không hợp lệ");
        depletedHeroIds = batchRes.depletedIds || [];
      }

      hero_reborn.RebornId = curId;
      hero_reborn.RebornStepInfo = curSteps;
      save_feature_state(conn, player_id, "reborn", state);
      conn.execute("RELEASE SAVEPOINT reborn_progress");
    } catch (_) {
      conn.execute("ROLLBACK TO SAVEPOINT reborn_progress");
      conn.execute("RELEASE SAVEPOINT reborn_progress");
      return err("Không thể hoàn tất chuyển sinh");
    }

    const slotAv = _reborn_recalc_avatar(conn, player_id, ctx);
    if (activateOnly || singleStep) return ok(JSON.parse(JSON.stringify(hero_reborn)), mergeAvatars(av, slotAv));
    mergeAvatarDiff(av, slotAv);

    return ok(
      {
        ...JSON.parse(JSON.stringify(hero_reborn)),
        StepsDone: stepsDone,
        ActivatedSlots: activatedSlots,
        ConsumedHeroIds: depletedHeroIds,
        Reason: stopReason,
        NeedLv: needLv,
      },
      av
    );
  }

  return null;
}

// ---------------------------------------------------------------------------
// 7. Guild & TeamBattle (guild.*, guildreward.*, teambattleinfo.*)
// ---------------------------------------------------------------------------

function _default_guild_state() {
  return {
    JoinedGuildId: null,
    AppliedIds: [],
    ClaimedRewards: [],
  };
}

function _guild_list_from_mock(applied_ids) {
  const raw = JSON.parse(JSON.stringify(MOCK_GUILD));
  let guilds = [];
  if (Array.isArray(raw)) {
    guilds = raw.filter(g => g && typeof g === "object");
  } else if (raw && typeof raw === "object") {
    if (Array.isArray(raw.GuildList)) {
      guilds = raw.GuildList.filter(g => g && typeof g === "object");
    } else if (Array.isArray(raw.GuildInfo)) {
      guilds = raw.GuildInfo.filter(g => g && typeof g === "object");
    } else if (raw.GuildInfo && typeof raw.GuildInfo === "object") {
      guilds = [raw.GuildInfo];
    } else {
      guilds = [raw];
    }
  }
  if (guilds.length === 0) {
    guilds = [{
      Id: 1,
      GuildId: 1,
      Name: "Khuyển Dạ Xoa",
      Lv: 5,
      MemberCount: 12,
      MaxMemberCount: 30,
      LeaderName: "InuYasha",
      Notice: "Chào mừng gia nhập bang hội!",
      FAP: 500000,
    }];
  }
  const applied_set = new Set(applied_ids.map(x => String(x)));
  for (let idx = 0; idx < guilds.length; idx++) {
    const g = guilds[idx];
    const gid = g.Id ?? g.GuildId ?? (idx + 1);
    g.Id = gid;
    g.GuildId = gid;
    g.IsApply = applied_set.has(String(gid)) ? 1 : 0;
  }
  return guilds;
}

function _project_guild_list(conn, reg, appliedSet) {
  const list = Object.values(reg.guilds || {}).map((g, idx) => {
    const gid = String(g.Id ?? g.GuildId ?? `guild-${idx + 1}`);
    const members = Array.isArray(g.Members) ? g.Members : [];
    const lv = Math.max(1, _safe_int(g.Lv, 1));
    const maxMembers = Math.max(20, 19 + lv);
    const memberCount = members.length > 0 ? members.length : Math.max(0, _safe_int(g.MemberCount, 1));
    const fundTotal = _safe_int(g.GuildFundTotal ?? g.Fund, 10000);
    const fundWeek = _safe_int(g.GuildFundWeek ?? g.Fund, Math.floor(fundTotal / 2));
    return {
      Id: gid,
      GuildId: gid,
      Name: String(g.Name || `Bang ${idx + 1}`),
      GuildName: String(g.Name || `Bang ${idx + 1}`),
      Lv: lv,
      MemberCount: memberCount,
      MaxMemberCount: maxMembers,
      LeaderId: String(g.LeaderId || ""),
      LeaderName: String(g.LeaderName || "Bang Chủ"),
      Notice: String(g.Notice || "Chào mừng gia nhập bang hội!"),
      Declaration: String(g.Declaration || "Đoàn kết là sức mạnh!"),
      IsApply: appliedSet.has(gid) ? 1 : 0,
      IsAutoApply: _safe_int(g.IsAutoApply ?? g.AutoApply, 1),
      FapLimit: _safe_int(g.FapLimit ?? g.FAPLimit, 0),
      FAP: _safe_int(g.FAP, 100000),
      Fund: fundTotal,
      GuildFund: _safe_int(g.GuildFund ?? g.Fund, fundTotal),
      GuildFundTotal: fundTotal,
      GuildFundWeek: fundWeek,
      Rank: idx + 1,
      RandNum: idx + 1,
    };
  });
  list.sort((a, b) => _safe_int(b.Lv, 1) - _safe_int(a.Lv, 1) || _safe_int(b.GuildFundTotal, 0) - _safe_int(a.GuildFundTotal, 0));
  list.forEach((g, i) => { g.Rank = i + 1; g.RandNum = i + 1; });
  return list;
}

function _paginate_guilds(arr, pageIndex, pageSize = 20) {
  const idx = Math.max(0, _safe_int(pageIndex, 0));
  const totalPage = Math.max(1, Math.ceil(arr.length / pageSize));
  const start = idx * pageSize;
  return {
    items: arr.slice(start, start + pageSize),
    totalPage,
  };
}

export function _handle_guild(conn, player_id, key, data, ctx) {
  const sid = mp.getPlayerServerId(conn, player_id);
  const reg = mp.loadGuildRegistry(conn, sid);
  const pidStr = String(player_id);
  const regGid = reg.memberToGuild?.[pidStr] || null;
  const activeGuild = regGid && reg.guilds && Object.hasOwn(reg.guilds, String(regGid))
    ? reg.guilds[String(regGid)]
    : null;

  if (key === "guild.getguildinfo") {
    if (!activeGuild) {
      try {
        const socialSt = load_feature_state(conn, player_id, "guild", _default_guild_state);
        if (socialSt.JoinedGuildId) {
          socialSt.JoinedGuildId = null;
          save_feature_state(conn, player_id, "guild", socialSt);
        }
      } catch {
        // ignore
      }
      return ok({
        GuildInfo: {},
        GuildBuildInfo: [],
        PlayerGuildInfo: {},
        GlobalGuildRedInfo: {},
        GlobalGuildNewsInfo: [],
        GuildMemberInfo: [],
        MemberList: [],
        GuildId: "00000000-0000-0000-0000-000000000000",
        IsHaveGuild: 0,
      });
    }

    const today = Math.floor((nowTs() + 25200) / 86400);
    const primary = activeGuild;
    const isNewDay = _safe_int(primary.BuildDay, -1) !== today;
    const baseLv = Math.max(1, _safe_int(primary.Lv, 1));
    const bMap = (primary.Buildings && typeof primary.Buildings === "object") ? primary.Buildings : {};
    const guildBuildInfo = [34004000, 34005000, 34006000, 34007000, 34008000].map((bid) => ({
      BuildingId: bid,
      Lv: Math.max(1, _safe_int(bMap[bid] ?? bMap[String(bid)], bid === 34004000 ? baseLv : 1)),
    }));
    const rawMembers = Array.isArray(primary.Members) ? primary.Members : [];
    const guildNameMap = new Map();
    for (const m of rawMembers) {
      const mpid = String(m?.PlayerId || m?.Id || "");
      if (mpid) guildNameMap.set(mpid, String(primary.Name || ""));
    }
    const cardsMap = mp.getSocialPlayerCardsBatch(conn, rawMembers.map((m) => m?.PlayerId || m?.Id), guildNameMap);
    const members = rawMembers.map((m) => {
      const mpid = String(m?.PlayerId || m?.Id || "");
      const live = cardsMap.get(mpid);
      const rawPost = _safe_int(m.PostId ?? m.Post, mpid === String(primary.LeaderId) ? 1 : 4);
      const postId = rawPost >= 34001001 && rawPost <= 34001004 ? rawPost : (34001000 + Math.max(1, Math.min(4, rawPost)));
      const base = live
        ? { ...m, Id: mpid, Name: live.Name, Lv: live.Lv, Vip: live.Vip, FAP: live.FAP, HeadImageId: live.HeadImageId, FashionModelId: live.FashionModelId, IsOnline: live.IsOnline, IsActive: Boolean(live.IsOnline) }
        : { ...m, Id: mpid, IsActive: false };
      return { ...base, PostId: postId, Post: postId - 34001000, FundTotal: _safe_int(m.FundTotal ?? m.Contribution, 0) };
    });
    const myMem = members.find((m) => String(m.PlayerId) === pidStr);
    const myPostId = myMem ? myMem.PostId : (String(primary.LeaderId) === pidStr ? 34001001 : 34001004);
    const gState = load_feature_state(conn, player_id, "guild_state", () => ({ Contribution: 0, ShareId: "" }));
    const canBuildToday = _safe_int(gState?.build_day, -1) === today ? 0 : 1;
    const claimedBuildRewards =
      _safe_int(gState?.build_reward_day, -1) === today && Array.isArray(gState?.build_rewards)
        ? gState.build_rewards
        : [];
    const shareDay = Math.floor((_safe_int(gState?.ShareTime, 0) + 25200) / 86400);
    const ifCanShare = (shareDay === today && gState?.ShareId) ? 0 : 1;
    const fundVal = _safe_int(primary.GuildFund ?? primary.Fund ?? primary.GuildFundTotal, 1000);
    const normalizedPrimary = {
      ...primary,
      Id: String(primary.Id ?? primary.GuildId),
      GuildId: String(primary.Id ?? primary.GuildId),
      Lv: guildBuildInfo[0].Lv,
      Fund: fundVal,
      GuildFund: fundVal,
      GuildFundTotal: Math.max(fundVal, _safe_int(primary.GuildFundTotal, fundVal)),
      GuildFundWeek: _safe_int(primary.GuildFundWeek, Math.min(fundVal, 1000)),
      MemberCount: Math.max(1, members.length || _safe_int(primary.MemberCount, 1)),
      MaxMemberCount: Math.max(20, 19 + guildBuildInfo[0].Lv),
      RandNum: Math.max(1, _safe_int(primary.RandNum ?? primary.Rank, 1)),
      BuildNum: isNewDay ? 0 : Math.max(0, _safe_int(primary.BuildNum, 0)),
      GuildBuildCount: isNewDay ? 0 : Math.max(0, _safe_int(primary.GuildBuildCount, 0)),
    };
    return ok({
      GuildInfo: normalizedPrimary,
      GuildBuildInfo: guildBuildInfo,
      PlayerGuildInfo: {
        GuildId: normalizedPrimary.Id,
        Post: myPostId - 34001000,
        PostId: myPostId,
        FundTotal: _safe_int(myMem?.FundTotal ?? gState?.Contribution, 0),
        IfCanShare: ifCanShare,
        IfCanBuildTime: canBuildToday,
        BuildReward: claimedBuildRewards,
      },
      GlobalGuildRedInfo: {
        ApplyList: Array.isArray(primary.ApplyList) && primary.ApplyList.length > 0 ? 1 : 0,
        BuildingLv: 0,
        PostLack: 0,
      },
      GlobalGuildNewsInfo: [],
      GuildMemberInfo: members,
      MemberList: members,
      GuildId: normalizedPrimary.Id,
      IsHaveGuild: 1,
    });
  }

  const state = load_feature_state(conn, player_id, "guild", _default_guild_state);
  const appliedSet = new Set((state.AppliedIds || []).map(String));
  for (const g of Object.values(reg.guilds || {})) {
    if (Array.isArray(g?.ApplyList) && g.ApplyList.some((a) => String(a?.PlayerId || a?.Id) === pidStr)) {
      appliedSet.add(String(g.Id || g.GuildId || ""));
    }
  }
  const guilds = _project_guild_list(conn, reg, appliedSet);
  const appliedGuildList = guilds.filter((g) => appliedSet.has(g.Id));

  if (key === "guild.getapplyguildinfo" || key === "guild.getapplyguildinfofornotfull") {
    if (activeGuild) {
      return err("Bạn đã gia nhập Công Hội", { GuildId: String(activeGuild.Id), IsHaveGuild: 1 }, -3404);
    }
    const pageIdx = _arg(data, 0, 0);
    const ignoreFull = Boolean(_arg(data, 1, false));
    let filtered = guilds;
    if (key === "guild.getapplyguildinfofornotfull" || ignoreFull) {
      filtered = guilds.filter((g) => _safe_int(g.MemberCount, 0) < _safe_int(g.MaxMemberCount, 20));
    }
    const paged = _paginate_guilds(filtered, pageIdx);
    return ok({
      GuildListInfo: paged.items,
      ApplyGuildListInfo: appliedGuildList,
      TotalPage: paged.totalPage,
      GuildInfo: paged.items,
      IsHaveGuild: 0,
    });
  }

  if (key === "guild.guildquery") {
    const query_name = String(_arg(data, 0, "") || "").trim().toLowerCase();
    const pageIdx = _arg(data, 1, 0);
    let matched = guilds;
    if (query_name) {
      matched = guilds.filter((g) =>
        String(g.Name ?? g.GuildName ?? "").toLowerCase().includes(query_name),
      );
    }
    const paged = _paginate_guilds(matched, pageIdx);
    return ok({
      GuildListInfo: paged.items,
      ApplyGuildListInfo: appliedGuildList,
      TotalPage: paged.totalPage,
      GuildInfo: paged.items,
      IsHaveGuild: activeGuild ? 1 : 0,
    });
  }

  if (key === "guild.getguildranklistforweek") {
    const pageIdx = _arg(data, 0, 0);
    const weekSorted = [...guilds].sort(
      (a, b) => _safe_int(b.GuildFundWeek, 0) - _safe_int(a.GuildFundWeek, 0)
        || _safe_int(b.GuildFundTotal, 0) - _safe_int(a.GuildFundTotal, 0)
        || _safe_int(b.Lv, 1) - _safe_int(a.Lv, 1),
    );
    weekSorted.forEach((g, i) => {
      g.Rank = i + 1;
      g.RandNum = i + 1;
    });
    const paged = _paginate_guilds(weekSorted, pageIdx);
    return ok({ GuildRankInfoForWeek: paged.items, TotalPage: paged.totalPage, GuildRankList: paged.items });
  }

  if (key === "guild.guildapply") {
    const rawGuildId = _arg(data, 0, null);
    const gidStr = typeof rawGuildId === "string" || typeof rawGuildId === "number" ? String(rawGuildId).trim() : "";
    if (["__proto__", "constructor", "prototype"].includes(gidStr)) return err("Công Hội không tồn tại");
    if (activeGuild) {
      return ok(
        { GuildInfo: activeGuild, GuildId: String(activeGuild.Id), IsApply: 1 },
        { GuildId: String(activeGuild.Id), GuildName: String(activeGuild.Name || ""), IsEnterGuild: 1 },
      );
    }
    const targetGuild = gidStr && reg.guilds && Object.hasOwn(reg.guilds, gidStr) ? reg.guilds[gidStr] : null;
    if (!targetGuild) return err("Công Hội không tồn tại");
    const canonicalGid = String(targetGuild.Id ?? targetGuild.GuildId ?? gidStr);

    const pCard = mp.toSocialPlayerCard(conn, player_id) || {
      PlayerId: pidStr,
      Name: `Player_${pidStr}`,
      Lv: 1,
      FAP: 1000,
      HeadImageId: 12010004,
    };
    const fapLimit = _safe_int(targetGuild.FapLimit ?? targetGuild.FAPLimit, 0);
    if (fapLimit > 0 && _safe_int(pCard.FAP, 0) < fapLimit) {
      return err(`Lực chiến chưa đủ (cần ${fapLimit})`);
    }
    if (!Array.isArray(targetGuild.Members)) targetGuild.Members = [];
    if (!Array.isArray(targetGuild.ApplyList)) targetGuild.ApplyList = [];
    const maxMembers = Math.max(20, 19 + Math.max(1, _safe_int(targetGuild.Lv, 1)));
    if (targetGuild.Members.length >= maxMembers) {
      return err("Công Hội đã đủ thành viên");
    }

    const applied = state.AppliedIds || (state.AppliedIds = []);
    if (_safe_int(targetGuild.IsAutoApply ?? targetGuild.AutoApply, 1) === 1) {
      if (!targetGuild.Members.some((m) => String(m.PlayerId || m.Id) === pidStr)) {
        targetGuild.Members.push({
          Id: pidStr,
          PlayerId: pidStr,
          Name: pCard.Name,
          Lv: pCard.Lv,
          FAP: pCard.FAP,
          HeadImageId: pCard.HeadImageId,
          Post: 4,
          PostId: 34001004,
          Contribution: 0,
          FundTotal: 0,
          JoinTime: nowTs(),
        });
      }
      targetGuild.MemberCount = Math.max(1, targetGuild.Members.length);
      for (const g of Object.values(reg.guilds || {})) {
        if (Array.isArray(g?.ApplyList)) {
          g.ApplyList = g.ApplyList.filter((a) => String(a?.PlayerId || a?.Id) !== pidStr);
        }
      }
      reg.memberToGuild[pidStr] = canonicalGid;
      state.JoinedGuildId = canonicalGid;
      state.AppliedIds = [];
      mp.saveGuildRegistry(conn, sid, reg);
      save_feature_state(conn, player_id, "guild", state);
      try {
        const gSt = load_feature_state(conn, player_id, "guild_state", () => ({}));
        gSt.joined = true;
        save_feature_state(conn, player_id, "guild_state", gSt);
      } catch {
        // ignore
      }
      return ok(
        {
          GuildInfo: targetGuild,
          GuildId: canonicalGid,
          IsApply: 1,
          AppliedIds: [],
        },
        {
          GuildId: canonicalGid,
          GuildName: String(targetGuild.Name || ""),
          IsEnterGuild: 1,
        },
      );
    }

    const alreadyPending = targetGuild.ApplyList.some((a) => String(a?.PlayerId || a?.Id) === pidStr);
    if (!alreadyPending && appliedSet.size >= 3) {
      return err("Chỉ được xin gia nhập tối đa 3 Công Hội cùng lúc");
    }

    if (!applied.some((x) => String(x) === canonicalGid)) {
      applied.push(canonicalGid);
    }
    if (!alreadyPending) {
      targetGuild.ApplyList.unshift({
        Id: pidStr,
        PlayerId: pidStr,
        Name: pCard.Name,
        Lv: pCard.Lv,
        FAP: pCard.FAP,
        HeadImageId: pCard.HeadImageId,
        ApplyTime: nowTs(),
        Crdate: nowTs(),
      });
      mp.saveGuildRegistry(conn, sid, reg);
    }
    save_feature_state(conn, player_id, "guild", state);
    const updatedAppliedSet = new Set(applied.map(String));
    updatedAppliedSet.add(canonicalGid);
    const nextAppliedGuildList = guilds.filter((g) => updatedAppliedSet.has(g.Id));
    return ok({
      GuildId: canonicalGid,
      IsApply: 1,
      AppliedIds: JSON.parse(JSON.stringify(applied)),
      ApplyGuildListInfo: nextAppliedGuildList,
    });
  }

  if (key === "teambattleinfo.getinviteinfo") {
    return ok({ InviteInfo: [], TeamBattleInviteInfo: [] });
  }

  return null;
}

// ---------------------------------------------------------------------------
// 8. Friends, Friend Messages & Enemies (friend.*, friendmessage.*, enemy.*)
// ---------------------------------------------------------------------------

function _fixture_to_social_player(row) {
  const hero_models = row.SlotHeroModelIdList || [12010001];
  return {
    PlayerId: String(row.PlayerId),
    Name: row.Name || "Hảo hữu",
    Lv: _safe_int(row.Lv, 30),
    FAP: _safe_int(row.FAP, 40000),
    HeadImageId: _safe_int(row.HeadImageId ?? _slot_entry_model_id(hero_models[0]), 12010001),
    FashionModelId: _safe_int(row.FashionModelId, 0),
    VIP: _safe_int(row.VIP, 0),
    Vip: _safe_int(row.VIP, 0),
    IsOnline: 1,
    LastLoginTime: nowTs(),
    IsSendSTA: 0,
    IsGetSTA: 0,
    IsReceiveSTA: 0,
    CanSendSTA: true,
    CanGetSTA: true,
    GuildName: "Khuyển Dạ Xoa",
  };
}

function _default_social_state() {
  const fixtures = _normalize_fixtures();
  const now = nowTs();
  const friends = fixtures.slice(0, 2).map(_fixture_to_social_player);
  const recommends = fixtures.slice(2, 6).map(_fixture_to_social_player);
  const enemies = fixtures.length > 0 ? [_fixture_to_social_player(fixtures[fixtures.length - 1])] : [];

  const messages = [];
  if (fixtures.length > 2) {
    const f_apply = _fixture_to_social_player(fixtures[2]);
    messages.push({
      Id: 1,
      Type: 1,
      SendPlayerId: f_apply.PlayerId,
      SendPlayerName: f_apply.Name,
      SendPlayerLv: f_apply.Lv,
      SendPlayerFAP: f_apply.FAP,
      HeadImageId: f_apply.HeadImageId,
      FashionModelId: f_apply.FashionModelId,
      Subject: "Lời mời kết bạn",
      Content: "Xin chào, kết bạn cùng phiêu lưu nhé!",
      SendTime: now - 600,
    });
  }
  if (friends.length > 0) {
    const f_msg = friends[0];
    messages.push({
      Id: 2,
      Type: 2,
      SendPlayerId: f_msg.PlayerId,
      SendPlayerName: f_msg.Name,
      SendPlayerLv: f_msg.Lv,
      SendPlayerFAP: f_msg.FAP,
      HeadImageId: f_msg.HeadImageId,
      FashionModelId: f_msg.FashionModelId,
      Subject: "Tin nhắn hảo hữu",
      Content: "Hôm nay đi phụ bản cùng mình không?",
      SendTime: now - 300,
    });
  }

  const sta_messages = friends.map((f, idx) => ({
    Id: 100 + idx,
    PlayerId: f.PlayerId,
    Name: f.Name,
    PlayerName: f.Name,
    Lv: f.Lv,
    FAP: f.FAP,
    HeadImageId: f.HeadImageId,
    FashionModelId: f.FashionModelId,
    SendTime: now - 120 * (idx + 1),
    STA: 2,
    IsGet: 0,
  }));

  return {
    friends,
    recommends,
    messages,
    sta_messages,
    enemies,
    applied: [],
    sent_messages: [],
    next_msg_id: 10,
  };
}

function _find_social_person(state, target_id) {
  for (const pool_name of ["friends", "recommends", "enemies"]) {
    for (const item of state[pool_name] || []) {
      if (String(item.PlayerId) === target_id) {
        return JSON.parse(JSON.stringify(item));
      }
    }
  }
  for (const f of _normalize_fixtures()) {
    if (String(f.PlayerId) === target_id) {
      return _fixture_to_social_player(f);
    }
  }
  return null;
}

// Chấm đỏ khi có lời mời kết bạn chờ trả lời (1700: nút Thư ngoài sảnh, 1902: thẻ Bạn bè trong Thư)
export function friendRedDot(conn, player_id) {
  const has = mp.loadFriendInbox(conn, player_id).applies.length > 0 ? 1 : 0;
  return { "1700": has, "1902": has };
}

export function _handle_friend_social(conn, player_id, key, data, ctx) {
  const state = load_feature_state(conn, player_id, "social", _default_social_state);
  const inbox = mp.loadFriendInbox(conn, player_id);
  const friends = state.friends || (state.friends = []);
  const recommends = state.recommends || (state.recommends = []);
  const messages = state.messages || (state.messages = []);
  const sta_messages = state.sta_messages || (state.sta_messages = []);

  const staDay = Math.floor((nowTs() + 25200) / 86400);
  if (state.StaDay !== staDay) {
    state.StaDay = staDay;
    state.StaSentIds = [];
    state.StaReceivedIds = [];
    for (const f of friends) {
      f.IsSendSTA = 0;
      f.IsGetSTA = 0;
      f.IsReceiveSTA = 0;
      f.CanSendSTA = true;
      f.CanGetSTA = true;
    }
  }
  const realFriendIds = new Set(inbox.friendIds.map(String));
  const fixtureIds = new Set(_normalize_fixtures().map((f) => String(f.PlayerId)));
  const sentStaIds = new Set(state.StaSentIds || []);
  const receivedStaIds = new Set(state.StaReceivedIds || []);
  const canSendSta = (id) => id !== String(player_id) &&
    (realFriendIds.has(id) || fixtureIds.has(id)) && !sentStaIds.has(id);

  // Merge real bidirectional friends from shared inbox
  const mergedFriendsMap = new Map();
  for (const realFid of inbox.friendIds) {
    const card = mp.toSocialPlayerCard(conn, realFid);
    if (card) {
      const localMatch = friends.find((f) => String(f.PlayerId) === String(realFid));
      if (localMatch) {
        card.IsSendSTA = _safe_int(localMatch.IsSendSTA, 0);
        card.IsGetSTA = _safe_int(localMatch.IsGetSTA, 0);
        card.IsReceiveSTA = _safe_int(localMatch.IsReceiveSTA, 0);
        card.CanSendSTA = !card.IsSendSTA;
        card.CanGetSTA = !card.IsGetSTA;
      }
      mergedFriendsMap.set(String(realFid), card);
    }
  }
  for (const f of friends) {
    const pid = String(f.PlayerId);
    if (!mergedFriendsMap.has(pid)) {
      const cloneF = JSON.parse(JSON.stringify(f));
      const sent = _safe_int(cloneF.IsSendSTA, 0) !== 0 || cloneF.CanSendSTA === false || cloneF.CanSendSTA === 0;
      cloneF.CanSendSTA = !sent;
      cloneF.CanGetSTA = !(_safe_int(cloneF.IsGetSTA, 0) !== 0 || cloneF.CanGetSTA === false || cloneF.CanGetSTA === 0);
      mergedFriendsMap.set(pid, cloneF);
    }
  }
  const mergedFriends = Array.from(mergedFriendsMap.values()).map((f) => {
    const id = String(f.PlayerId);
    const sent = sentStaIds.has(id) || _safe_int(f.IsSendSTA, 0) !== 0;
    const received = receivedStaIds.has(id) || _safe_int(f.IsGetSTA, 0) !== 0;
    return {
      ...f,
      IsSendSTA: sent ? 1 : 0,
      IsGetSTA: received ? 1 : 0,
      IsReceiveSTA: received ? 1 : 0,
      CanSendSTA: !sent && canSendSta(id),
      CanGetSTA: !received,
    };
  });
  const sendSta = (f) => {
    const id = String(f.PlayerId);
    mp.deliverFriendSta(conn, player_id, id, 5);
    sentStaIds.add(id);
    state.StaSentIds = [...sentStaIds];
    f.IsSendSTA = 1;
    f.CanSendSTA = false;
  };
  const markStaReceived = (ids) => {
    for (const id of ids) receivedStaIds.add(id);
    state.StaReceivedIds = [...receivedStaIds];
    for (const f of mergedFriends) {
      if (!ids.has(String(f.PlayerId))) continue;
      f.IsGetSTA = 1;
      f.IsReceiveSTA = 1;
      f.CanGetSTA = false;
    }
  };

  // Merge real incoming friend applies + real messages + real STA gifts
  const mergedMessages = [
    ...inbox.applies.map((a) => ({ ...a })),
    ...inbox.messages.map((m) => ({ ...m })),
    ...messages.map((m) => ({ ...m })),
  ];
  const mergedSta = [
    ...inbox.staGifts.map((s) => ({ ...s, PlayerName: s.PlayerName || s.Name || "Hảo hữu", Name: s.Name || s.PlayerName || "Hảo hữu" })),
    ...sta_messages.map((s) => ({ ...s, PlayerName: s.PlayerName || s.Name || "Hảo hữu", Name: s.Name || s.PlayerName || "Hảo hữu" })),
  ];

  // --- Friend list & discovery ---
  if (key === "friend.getfriendlist" || key === "friend.getallfriendinfo" || key === "friend.getfriendinfo") {
    return ok(mergedFriends);
  }

  if (key === "friend.getrecommendfriends" || key === "friend.getrecommendfriendlist" || key === "friend.recommendfriends") {
    const exclude_ids = new Set(mergedFriends.map(f => String(f.PlayerId)));
    exclude_ids.add(String(player_id));
    for (const app of inbox.applies || []) {
      if (app && app.SendPlayerId) exclude_ids.add(String(app.SendPlayerId));
    }
    const limit = Math.max(1, Math.min(20, _safe_int(_arg(data, 0), 10)));
    return ok(mp.recommendPlayers(conn, player_id, exclude_ids, limit));
  }

  if (key === "friend.searchfriend" || key === "friend.findfriend" || key === "friend.playersearch") {
    return ok(mp.searchPlayersByText(conn, player_id, String(_arg(data, 0, "") || "")));
  }

  if (key === "friend.deletefriend" || key === "friend.removefriend") {
    const target_id = String(_arg(data, 0, ""));
    state.friends = friends.filter(f => String(f.PlayerId) !== target_id);
    mp.unlinkFriendsBidirectional(conn, player_id, target_id);
    if (!mp.isBotPlayerId(target_id)) {
      const peer = load_feature_state(conn, target_id, "social", () => null);
      if (peer && Array.isArray(peer.friends)) {
        if (peer.friends.some(f => String(f.PlayerId) === String(player_id))) {
          peer.friends = peer.friends.filter(f => String(f.PlayerId) !== String(player_id));
          save_feature_state(conn, target_id, "social", peer);
        }
      }
    }
    save_feature_state(conn, player_id, "social", state);
    return ok({ PlayerId: target_id });
  }

  // --- Friend apply & response ---
  if (key === "friend.getfriendapplylist" || key === "friend.getapplylist") {
    const applies = mergedMessages.filter(m => _safe_int(m.Type) === 1);
    return ok(applies);
  }

  if (key === "friend.friendapplyresponse" || key === "friend.agreefriendapply" || key === "friend.refusefriendapply") {
    const target_id = String(_arg(data, 0, ""));
    let is_agree;
    if (key === "friend.agreefriendapply") is_agree = true;
    else if (key === "friend.refusefriendapply") is_agree = false;
    else is_agree = Boolean(_arg(data, 1, true));

    if (!target_id || target_id === String(player_id)) return err("Người chơi không hợp lệ");
    const hasPendingApply = (inbox.applies.some(m => String(m.SendPlayerId) === target_id) &&
      mp.toSocialPlayerCard(conn, target_id)) ||
      (fixtureIds.has(target_id) && messages.some(m => _safe_int(m.Type) === 1 && String(m.SendPlayerId) === target_id));
    if (is_agree && !hasPendingApply) return err("Không có lời mời kết bạn");

    state.messages = messages.filter(m =>
      !(_safe_int(m.Type) === 1 && String(m.SendPlayerId) === target_id)
    );
    inbox.applies = inbox.applies.filter(m => String(m.SendPlayerId) !== target_id);
    mp.saveFriendInbox(conn, player_id, inbox);

    if (is_agree && target_id) {
      mp.linkFriendsBidirectional(conn, player_id, target_id);
      if (!friends.some(f => String(f.PlayerId) === target_id)) {
        const person = mp.toSocialPlayerCard(conn, target_id) || _find_social_person(state, target_id) || {
          PlayerId: target_id,
          Name: `Player_${target_id}`,
          Lv: 30,
          FAP: 30000,
          HeadImageId: 12010001,
          FashionModelId: 0,
          VIP: 0,
          Vip: 0,
          IsOnline: 1,
          LastLoginTime: nowTs(),
          IsSendSTA: 0,
          IsGetSTA: 0,
          IsReceiveSTA: 0,
          CanSendSTA: 1,
          CanGetSTA: 1,
        };
        friends.push(person);
      }
      state.recommends = recommends.filter(r => String(r.PlayerId) !== target_id);
    }
    save_feature_state(conn, player_id, "social", state);
    return ok({ PlayerId: target_id, IsAgree: is_agree ? 1 : 0 }, { RedDotInfo: friendRedDot(conn, player_id) });
  }

  if (key === "friend.friendapply" || key === "friendmessage.friendapply") {
    const target_id = String(_arg(data, 0, ""));
    const msg_text = String(_arg(data, 1, "") || "").slice(0, 100);
    if (!target_id || target_id === String(player_id)) return err("Người chơi không hợp lệ");
    if (mp.isBotPlayerId(target_id) || fixtureIds.has(target_id)) {
      return err("Người chơi này không nhận lời mời kết bạn");
    }
    if (!mp.toSocialPlayerCard(conn, target_id)) return err("Không tìm thấy người chơi");
    if (inbox.friendIds && inbox.friendIds.includes(target_id)) return err("Hai bạn đã là bạn bè");

    const applied = state.applied || (state.applied = []);
    if (!applied.includes(target_id)) applied.push(target_id);

    // Người kia đã mời mình trước: thành bạn luôn
    if (inbox.applies.some((a) => String(a.SendPlayerId) === target_id)) {
      mp.linkFriendsBidirectional(conn, player_id, target_id);
      save_feature_state(conn, player_id, "social", state);
      return ok({ PlayerId: target_id, IsFriend: 1 }, { RedDotInfo: friendRedDot(conn, player_id) });
    }

    mp.deliverFriendApply(conn, player_id, target_id, msg_text);
    if (msg_text) {
      const sent = state.sent_messages || (state.sent_messages = []);
      sent.push({ ToPlayerId: target_id, Content: msg_text, SendTime: nowTs() });
    }
    save_feature_state(conn, player_id, "social", state);
    return ok({ PlayerId: target_id });
  }

  // --- Friend STA ---
  if (key === "friend.sendsta" || key === "friend.givefriendsta" || key === "friend.sendfriendsta" || key === "friendmessage.sendfriendsta") {
    const target_id = String(_arg(data, 0, ""));
    const friend = mergedFriends.find((f) => String(f.PlayerId) === target_id);
    if (!friend?.CanSendSTA) return err("Không thể gửi thể lực cho người chơi này");
    sendSta(friend);
    save_feature_state(conn, player_id, "social", state);
    return ok({ PlayerId: target_id, IsSendSTA: 1 });
  }

  if (key === "friend.receivesta" || key === "friend.getsta" || key === "friend.receivefriendsta" || key === "friendmessage.receivefriendsta") {
    const target_id = String(_arg(data, 0, ""));
    let gained = 0;
    const receivedFrom = new Set();
    for (const m of inbox.staGifts) {
      if (!target_id || String(m.PlayerId) === target_id || String(m.Id) === target_id) {
        const amount = _safe_int(m.STA, 5);
        if (_safe_int(m.IsGet) === 0 && amount > 0) {
          m.IsGet = 1;
          gained = Math.min(Number.MAX_SAFE_INTEGER, gained + amount);
          receivedFrom.add(String(m.PlayerId));
        }
      }
    }
    for (const m of sta_messages) {
      if (!target_id || String(m.PlayerId) === target_id || String(m.Id) === target_id) {
        const amount = _safe_int(m.STA, 2);
        if (_safe_int(m.IsGet) === 0 && amount > 0) {
          m.IsGet = 1;
          gained = Math.max(gained, amount);
          receivedFrom.add(String(m.PlayerId));
        }
      }
    }
    if (gained <= 0) return err("Không có thể lực để nhận");

    markStaReceived(receivedFrom);
    mp.saveFriendInbox(conn, player_id, inbox);
    save_feature_state(conn, player_id, "social", state);
    const actualGain = gained;
    const staAv = grant_reward_list(
      conn,
      player_id,
      [{ PlayerAttr: [{ ResourceTypeSub: 1103, ModelId: 0, Num: actualGain, Count: actualGain }] }],
      ctx
    );
    return ok({ PlayerId: target_id, GetSTA: actualGain }, staAv);
  }

  if (key === "friend.onekeysendsta" || key === "friend.onekeygivesta" ||
      key === "friend.batchsendfriendsta" || key === "friendmessage.batchsendfriendsta") {
    for (const f of mergedFriends) {
      if (f.CanSendSTA) sendSta(f);
    }
    save_feature_state(conn, player_id, "social", state);
    return ok(mergedFriends);
  }

  const sendAndReceive = key === "friend.onekeysendandgetsta" || key === "friend.sendandgetsta" ||
    key === "friend.batchreceiveandsendsta" || key === "friendmessage.batchreceiveandsendsta";
  if (sendAndReceive || key === "friend.onekeyreceivesta" || key === "friend.onekeygetsta") {
    if (sendAndReceive) {
      for (const f of mergedFriends) {
        if (f.CanSendSTA) sendSta(f);
      }
    }
    let total_sta = 0;
    const receivedFrom = new Set();
    for (const gifts of [inbox.staGifts, sta_messages]) {
      const defaultAmount = gifts === sta_messages ? 2 : 5;
      for (const m of gifts) {
        const amount = _safe_int(m.STA, defaultAmount);
        if (_safe_int(m.IsGet) !== 0 || amount <= 0) continue;
        m.IsGet = 1;
        total_sta = Math.min(Number.MAX_SAFE_INTEGER, total_sta + amount);
        receivedFrom.add(String(m.PlayerId));
      }
    }
    markStaReceived(receivedFrom);
    mp.saveFriendInbox(conn, player_id, inbox);
    save_feature_state(conn, player_id, "social", state);
    const staAv = total_sta > 0
      ? grant_reward_list(conn, player_id, [{ PlayerAttr: [{ ResourceTypeSub: 1103, ModelId: 0, Num: total_sta, Count: total_sta }] }], ctx)
      : {};
    return ok({ GetSTA: total_sta, FriendList: mergedFriends }, staAv);
  }

  // --- Friend messages ---
  if (key === "friendmessage.getfriendmessagebypage" || key === "friendmessage.getfriendmessage") {
    const page = Math.max(0, _safe_int(_arg(data, 0), 0));
    const page_size = Math.max(1, _safe_int(_arg(data, 1), 10));
    const start = page * page_size;
    return ok(mergedMessages.slice(start, start + page_size));
  }

  if (key === "friendmessage.sendfriendmessage") {
    const target_id = String(_arg(data, 0, ""));
    const text = String(_arg(data, 1, "") || "");
    const sent = state.sent_messages || (state.sent_messages = []);
    sent.push({ ToPlayerId: target_id, Content: text, SendTime: nowTs() });
    if (target_id) mp.deliverFriendMessage(conn, player_id, target_id, text);
    save_feature_state(conn, player_id, "social", state);
    return ok({ PlayerId: target_id });
  }

  if (key === "friendmessage.getfriendstamessages") {
    const ungot = mergedSta.filter((m) => _safe_int(m.IsGet, 0) === 0);
    return ok({
      STAData: ungot,
      STADrawLeftCount: ungot.length,
    });
  }

  if (key === "friendmessage.getstamessage" || key === "friendmessage.getfriendstamessage") {
    return ok(mergedSta);
  }

  if (key === "friendmessage.deletemessage" || key === "friendmessage.deletefriendmessage") {
    const msg_id = _safe_int(_arg(data, 0), -1);
    state.messages = messages.filter(m => _safe_int(m.Id) !== msg_id);
    inbox.messages = inbox.messages.filter(m => _safe_int(m.Id) !== msg_id);
    inbox.applies = inbox.applies.filter(m => _safe_int(m.Id) !== msg_id);
    mp.saveFriendInbox(conn, player_id, inbox);
    save_feature_state(conn, player_id, "social", state);
    return ok({ Id: msg_id });
  }

  if (key === "friend.batchfriendapply" || key === "friendmessage.batchfriendapply") {
    const rawList = _arg(data, 0, []);
    const list = (Array.isArray(rawList) ? rawList : [rawList]).map((x) => String(x || "")).filter(Boolean).slice(0, 50);
    const applied = state.applied || (state.applied = []);
    let sentCount = 0;
    for (const target_id of list) {
      if (!target_id || target_id === String(player_id)) continue;
      if (mp.isBotPlayerId(target_id) || fixtureIds.has(target_id)) continue;
      if (!mp.toSocialPlayerCard(conn, target_id)) continue;
      if (inbox.friendIds && inbox.friendIds.includes(target_id)) continue;

      if (!applied.includes(target_id)) applied.push(target_id);

      if (inbox.applies.some((a) => String(a.SendPlayerId) === target_id)) {
        mp.linkFriendsBidirectional(conn, player_id, target_id);
      } else {
        mp.deliverFriendApply(conn, player_id, target_id, "");
      }
      sentCount += 1;
    }
    save_feature_state(conn, player_id, "social", state);
    return ok({ SentCount: sentCount });
  }

  if (key === "friendmessage.onekeyagree" || key === "friendmessage.onekeyrefuse") {
    const agree = key !== "friendmessage.onekeyrefuse";
    const allApplies = [
      ...inbox.applies,
      ...messages.filter((m) => _safe_int(m.Type) === 1),
    ];
    const friendIdsSet = new Set(friends.map((f) => String(f.PlayerId)));
    for (const m of allApplies) {
      if (agree) {
        const tid = String(m.SendPlayerId);
        mp.linkFriendsBidirectional(conn, player_id, tid);
        if (!friendIdsSet.has(tid)) {
          friendIdsSet.add(tid);
          friends.push((m.SendPlayerName ? null : mp.toSocialPlayerCard(conn, tid)) || _find_social_person(state, tid) || {
            PlayerId: tid,
            Name: m.SendPlayerName || `Player_${tid}`,
            Lv: _safe_int(m.SendPlayerLv, 30),
            FAP: _safe_int(m.SendPlayerFAP, 30000),
            HeadImageId: _safe_int(m.HeadImageId, 12010001),
            FashionModelId: _safe_int(m.FashionModelId, 0),
            IsOnline: 1,
            IsSendSTA: 0,
            IsGetSTA: 0,
            IsReceiveSTA: 0,
            CanSendSTA: 1,
            CanGetSTA: 1,
          });
        }
      }
    }
    inbox.applies = [];
    mp.saveFriendInbox(conn, player_id, inbox);
    state.messages = messages.filter((m) => _safe_int(m.Type) !== 1);
    save_feature_state(conn, player_id, "social", state);
    return ok({ IsAgree: agree ? 1 : 0 });
  }

  // --- Shared Enemy list (populated by real PvP / Cross-Server / GDDH attacks) ---
  if (key === "enemy.getenemylist" || key === "enemy.getenemyinfo") {
    return ok(mp.loadPlayerEnemies(conn, player_id));
  }

  if (key === "enemy.deleteenemy") {
    const target_id = String(_arg(data, 0, ""));
    mp.deleteEnemy(conn, player_id, target_id);
    return ok({ PlayerId: target_id });
  }

  if (key === "enemy.addenemy") {
    const target_id = String(_arg(data, 0, ""));
    if (target_id) mp.addManualEnemy(conn, player_id, target_id);
    return ok({ PlayerId: target_id });
  }

  return null;
}

// ---------------------------------------------------------------------------
// GDDH (Round32G) Shop Catalog & Handler
// ---------------------------------------------------------------------------

export const _GDDH_SHOP_CATALOG = [
  [1, 1111, 0, 300, 100, 0, 0, 1, 1],
  [2, 1606, 16060005, 20, 400, 0, 0, 1, 1],
  [3, 1111, 0, 500, 100, 0, 0, 1, 1],
  [4, 1606, 16060005, 50, 1000, 0, 0, 1, 1],
  [5, 1111, 0, 800, 100, 0, 0, 1, 1],
  [6, 1606, 16060005, 80, 1600, 0, 0, 1, 1],
  [7, 1501, 15010002, 1, 100, 150, 0, 0, 1],
  [8, 1501, 15010009, 1, 100, 150, 0, 0, 1],
  [9, 1501, 15010018, 1, 100, 150, 0, 0, 1],
  [10, 1302, 13020404, 1, 400, 0, 0, 1, 1],
  [11, 1303, 13030404, 1, 700, 0, 0, 1, 1],
  [12, 1304, 13040404, 1, 900, 0, 0, 1, 1],
  [13, 1301, 13010404, 1, 1200, 0, 0, 1, 1],
  [14, 1501, 15010004, 1, 20, 30, 0, 0, 1],
  [15, 1501, 15010014, 1, 20, 30, 0, 0, 1],
  [16, 1501, 15010023, 1, 20, 30, 0, 0, 1],
];

const _GDDH_ATTACK_MILESTONES = [
  { id: 5, reward: "1607,16070002,5||1111,0,60||1605,16050090,30||2112,0,125" },
  { id: 15, reward: "1607,16070002,5||1111,0,90||1119,0,20||1605,16050090,30||2112,0,255" },
  { id: 25, reward: "1607,16070002,10||1111,0,150||1119,0,40||1605,16050090,40||2112,0,380" },
];

function _gddh_today_key(now) {
  return Math.floor((now + 7 * 3600) / 86400);
}

function _round32g_gddh_default(now) {
  return {
    IsApply: 0,
    IsInTruce: 0,
    BuyRankCount: 0,
    BuyRankDay: _gddh_today_key(now),
    LastRecoveTime: now,
    LastRefreshTime: now,
    GDDHCoin: 500,
    RankCount: 10,
    Rank: 7,
    GroupId: 1,
    Integral: 100,
    HistortRank: 7,
    PerRankCount: 0,
    ReceiveIdList: [],
    ClaimedRewardIds: [],
    DailyAttackDay: _gddh_today_key(now),
    DailyAttackCount: 0,
    DailyAttackRewarded: [],
  };
}

function _round32g_gddh_rows(conn, player_id, state, ctx, shuffle = false) {
  // Cross-server GDDH: pull REAL players across ALL servers (S1 + S2) first, then pad with bots
  const realPeers = mp.listRealPlayers(conn, { serverId: null, excludePlayerId: player_id, limit: shuffle ? 40 : 15 });
  const fixtures = _normalize_fixtures();
  const seen = new Set([String(player_id)]);
  const pool = [];
  const shuf = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  for (const p of (shuffle ? shuf(realPeers) : realPeers)) {
    const pid = String(p.PlayerId);
    if (seen.has(pid)) continue;
    seen.add(pid);
    pool.push({ ...p, _realPeer: true });
  }
  for (const fx of (shuffle ? shuf(fixtures) : fixtures)) {
    const pid = String(fx.PlayerId);
    if (seen.has(pid)) continue;
    seen.add(pid);
    pool.push({ ...fx });
  }
  const poolRows = pool.slice(0, 6);
  while (poolRows.length < 3) {
    const rank = poolRows.length + 1;
    poolRows.push(_round32g_rank_strings({
      PlayerId: `gddh_npc_${rank}`,
      Rank: rank,
      HeadImageId: 12010001,
      FashionModelId: 0,
      Lv: 35,
      Name: `Đối thủ ${rank}`,
      FAP: 10000,
    }));
  }
  for (let rank = 0; rank < poolRows.length; rank++) {
    const row = poolRows[rank];
    row.Rank = rank + 1;
    row.GroupId = state.GroupId;
    if (row._realPeer) {
      // Người chơi thật: dùng điểm Võ Đấu thật của họ (trước đây mọi người đều bị gán điểm giả theo thứ tự nên mỗi máy thấy một số khác nhau).
      let realIntegral = 0;
      try {
        const peerState = load_feature_state(conn, String(row.PlayerId), "gddh", () => ({}));
        realIntegral = _safe_int(peerState?.Integral, 0);
      } catch {}
      row.Integral = realIntegral > 0 ? realIntegral : 100;
    } else {
      row.Integral = Math.max(100, 300 - (rank + 1) * 15);
    }
    delete row._realPeer;
    row.HighValueMin = rank === 0 ? 1 : 0;
    row.HeadImageId = _safe_int(row.HeadImageId, 12010001);
    row.FashionModelId = _safe_int(row.FashionModelId, 0);
    row.Lv = _safe_int(row.Lv, 35);
    row.FAP = _safe_int(row.FAP, 10000);
    row.Guild = String(row.Guild ?? row.GuildName ?? "");
    row.GuildName = String(row.GuildName ?? row.Guild ?? "");
    row.ServerName = row.ServerName || mp.getServerName(row.ServerId ?? 1);
    row.Zone = row.Zone || row.ServerName;
  }
  const ranked = rankedGddh(conn, { playerId: String(player_id), integral: _safe_int(state.Integral, 100) });
  const selfRankObj = ranked.find(r => String(r.playerId) === String(player_id));
  state.Rank = selfRankObj ? selfRankObj.rank : ranked.length + 1;

  const own = _build_self_rank_row(conn, player_id, state.Rank, ctx);
  own.GroupId = state.GroupId;
  own.Integral = state.Integral;
  own.Rank = state.Rank;

  const mappedRows = ranked.slice(0, 50).map(r => ({
    Id: r.playerId,
    PlayerId: r.playerId,
    Name: r.playerName,
    Lv: r.lv,
    FAP: r.fap,
    HeadImageId: r.head,
    FashionModelId: r.fashion,
    ServerId: r.serverId,
    ServerName: mp.getServerName(r.serverId),
    Zone: mp.getServerName(r.serverId),
    Guild: r.guildName || "",
    GuildName: r.guildName || "",
    Integral: r.integral,
    Rank: r.rank
  }));

  const foundIndex = mappedRows.findIndex(r => String(r.PlayerId) === String(player_id));
  if (foundIndex !== -1) {
    mappedRows[foundIndex] = { ...own, Rank: mappedRows[foundIndex].Rank };
  } else {
    mappedRows.push({ ...own, Rank: state.Rank });
  }

  const groups = {};
  const labels = ["One", "Two", "Three", "Four"];
  for (let group = 1; group <= 4; group++) {
    groups[labels[group - 1]] = mappedRows.map(r => ({ ...r, GroupId: group }));
  }

  const guildRankList = rankGddhGuilds(ranked).map(g => ({
    IsSelfGuild: 0,
    Rank: g.rank,
    GuildName: g.guildName,
    Integral: g.score,
    LV: g.guildLv
  }));

  const { guild: myGuild } = mp.getPlayerGuild(conn, player_id);
  if (myGuild) {
    const existingGuild = guildRankList.find(g => String(g.GuildName) === String(myGuild.Name));
    if (!existingGuild) {
      guildRankList.push({
        IsSelfGuild: 1,
        Rank: guildRankList.length + 1,
        GuildName: myGuild.Name,
        Integral: 0,
        LV: myGuild.Lv
      });
    } else {
      existingGuild.IsSelfGuild = 1;
    }
  }
  groups.GuildInfo = guildRankList.filter((g, i) => i < 20 || g.IsSelfGuild);
  // WrestlePVP/WrestleRaceScene.lua positions exactly 3 challengers (tempPoint has 3 slots) with distinct ranks & HighValueMin
  const targets = poolRows.slice(0, 3).map((row, idx) => ({
    ...row,
    Rank: idx + 1,
    HighValueMin: idx === 0 ? 1 : 0,
  }));
  return [targets, groups];
}

function _reconcile_gddh_last_fight(conn, player_id, state, finalWin) {
  const lf = state.lastFight;
  const serverWin = lf.serverWin === 1 ? 1 : 0;
  if (finalWin !== serverWin) {
    const mult = lf.isFullPower ? 2 : 1;
    const oldAdd = (serverWin === 1 ? 10 : 5) * mult;
    const newAdd = (finalWin === 1 ? 10 : 5) * mult;
    state.Integral = _safe_int(state.Integral, 100) + (newAdd - oldAdd);
    const coinDelta = timesNum(lf.isFullPower ? 4 : 2, Math.max(1, Number(lf.coinTimes) || 1));
    state.Rank = gddhRankOf(conn, player_id, state.Integral);
    if (finalWin === 1) {
      state.HistortRank = Math.min(_safe_int(state.HistortRank, state.Rank), state.Rank);
      state.GDDHCoin = _safe_int(state.GDDHCoin, 0) + coinDelta;
      ledgerRecord(conn, player_id, "wallet:GDDHCoin", coinDelta, state.GDDHCoin);
    } else {
      state.HistortRank = _safe_int(lf.prevHistortRank, state.HistortRank);
      state.GDDHCoin = Math.max(0, _safe_int(state.GDDHCoin, 0) - coinDelta);
      ledgerRecord(conn, player_id, "wallet:GDDHCoin", -coinDelta, state.GDDHCoin);
    }
    lf.serverWin = finalWin;
  }
  settleFight(conn, player_id, "gddh", lf, finalWin === 1);
  lf.synced = true;
  save_feature_state(conn, player_id, "gddh", state);
}

export function _round32g_handle_gddh(conn, player_id, key, data, ctx) {
  if (key === "gddh.getwrestleracerevivelist") {
    return ok([]);
  }
  if (key === "gddhshop.getwrestleraceshopinfo") {
    const shop_state = load_feature_state(conn, player_id, "gddh_shop", () => ({ purchased: {}, purchased_daily: {}, purchased_season: {}, daily_day: 0 }));
    const todayKey = _gddh_today_key(nowTs());
    const dailyMap = (_safe_int(shop_state?.daily_day, 0) === todayKey && shop_state?.purchased_daily && typeof shop_state.purchased_daily === "object")
      ? shop_state.purchased_daily
      : {};
    const seasonMap = (shop_state?.purchased_season && typeof shop_state.purchased_season === "object")
      ? shop_state.purchased_season
      : (shop_state?.purchased || {});
    const purchased = (shop_state && typeof shop_state === "object" && shop_state.purchased) ? shop_state.purchased : {};
    const rows = [];
    for (const [sid, tid, mid, num, cost, per_max, season_max, total_max, need_lv] of _GDDH_SHOP_CATALOG) {
      const boughtTotal = _safe_int(purchased[String(sid)], 0);
      const boughtDaily = _safe_int(dailyMap[String(sid)], 0);
      const boughtSeason = _safe_int(seasonMap[String(sid)], boughtTotal);
      rows.push({
        Id: sid,
        ShopId: sid,
        TypeId: tid,
        ModelId: mid,
        Num: num,
        NeedLv: need_lv,
        NeedGDDHCoin: cost,
        PerMaxNum: per_max,
        BuyNum: per_max > 0 ? boughtDaily : 0,
        SeasonMaxNum: season_max,
        BuySeasonNum: season_max > 0 ? boughtSeason : 0,
        TotalMaxNum: total_max,
        BuyTotalNum: boughtTotal,
      });
    }
    return ok(rows);
  }

  const methods = new Set([
    "gddh.signupinfo",
    "gddh.getwrestleraceinfo",
    "gddh.refreshranklist",
    "gddh.refreshwrestleraceranklist",
    "gddh.applygroup",
    "gddh.buyrankcount",
    "gddh.rankwrestlerace",
    "gddh.fightsync",
    "gddh.receivereward",
  ]);
  if (!methods.has(key)) {
    return null;
  }

  const now = nowTs();
  const todayKeyNow = _gddh_today_key(now);
  const defaults = _round32g_gddh_default(now);
  let state = load_feature_state(conn, player_id, "gddh", () => ({}));
  state = { ...defaults, ...state };
  if (_safe_int(state.DailyAttackDay, 0) !== todayKeyNow) {
    state.DailyAttackDay = todayKeyNow;
    state.DailyAttackCount = 0;
    state.DailyAttackRewarded = [];
    state.ClaimedRewardIds = [];
  }
  if (_safe_int(state.BuyRankDay, 0) !== todayKeyNow) {
    state.BuyRankDay = todayKeyNow;
    state.BuyRankCount = 0;
  }
  if (!Array.isArray(state.ClaimedRewardIds)) state.ClaimedRewardIds = [];
  if (!Array.isArray(state.DailyAttackRewarded)) state.DailyAttackRewarded = [];
  // Recover RankCount naturally up to GddhConfig.attckNumMax (10) every 3600s
  const maxNaturalRankCount = 10;
  let curRankCount = _safe_int(state.RankCount, maxNaturalRankCount);
  if (curRankCount < maxNaturalRankCount) {
    const elapsed = Math.max(0, now - _safe_int(state.LastRecoveTime, now));
    const recovered = Math.floor(elapsed / 3600);
    if (recovered > 0) {
      curRankCount = Math.min(maxNaturalRankCount, curRankCount + recovered);
      state.LastRecoveTime = _safe_int(state.LastRecoveTime, now) + recovered * 3600;
    }
  }
  state.RankCount = temp_unlimited_config.is_unlimited() ? Math.max(curRankCount, 999) : curRankCount;
  state.PerRankCount = _safe_int(state.DailyAttackCount, 0);
  // ReceiveIdList = milestone IDs earned today that are still UNCLAIMED
  state.ReceiveIdList = _GDDH_ATTACK_MILESTONES
    .map((m) => m.id)
    .filter((id) => state.DailyAttackCount >= id && !state.ClaimedRewardIds.includes(id));
  if (temp_unlimited_config.is_unlimited()) {
    state.GDDHCoin = Math.max(_safe_int(state.GDDHCoin, 0), 999999);
  }

  if (key === "gddh.signupinfo") {
    return ok({
      IsSignUp: 1,
      Signup: 1,
      State: 1,
      SeasonId: 1,
      StartTime: now,
      EndTime: now + 604800,
      Rank: state.Rank,
      IsFirst: 0,
      IsJoin: state.IsApply,
      InitBeginDate: now - 7200,
      BeginDate: now - 3600,
      // Giữa EndRewardDate và EndDate game chặn thách đấu ("đang phát thưởng"): chỉ để 1 phút quanh giờ chốt mùa
      EndDate: Math.min(now + 86400, nextGddhSeasonEnd(now) + 60),
      EndRewardDate: nextGddhSeasonEnd(now),
    });
  }

  if (key === "gddh.applygroup") {
    const group = _safe_int(_arg(data, 0), state.GroupId);
    if (group < 1 || group > 4) return err("Invalid group");
    state.GroupId = group;
    state.IsApply = 1;
    save_feature_state(conn, player_id, "gddh", state);
    return ok({ GroupId: group });
  }

  if (key === "gddh.buyrankcount") {
    const count = _safe_int(_arg(data, 0, 1));
    if (count < 1 || count > 30) return err("Số lượt mua không hợp lệ (1-30)");
    const alreadyBought = _safe_int(state.BuyRankCount, 0);
    if (!temp_unlimited_config.is_unlimited() && alreadyBought + count > 30) {
      return err("Đã đạt giới hạn mua lượt hôm nay (tối đa 30 lần)");
    }
    let totalDiamond = 0;
    for (let i = 1; i <= count; i++) {
      const idx = alreadyBought + i;
      totalDiamond += idx <= 10 ? 75 : (idx <= 20 ? 150 : 225);
    }
    let spendAv = {};
    if (!temp_unlimited_config.is_unlimited() && totalDiamond > 0) {
      const [paid, av] = spend_currency(conn, player_id, "diamond", totalDiamond);
      if (!paid) return err("Không đủ Kim Cương để mua lượt Võ Đấu");
      spendAv = av || {};
    }
    state.BuyRankCount = alreadyBought + count;
    state.RankCount = _safe_int(state.RankCount, 0) + count;
    if (state.RankCount >= maxNaturalRankCount) state.LastRecoveTime = now;
    save_feature_state(conn, player_id, "gddh", state);
    return ok({
      BuyRankCount: state.BuyRankCount,
      RankCount: state.RankCount,
      LastRecoveTime: state.LastRecoveTime,
    }, spendAv);
  }

  if (key === "gddh.receivereward") {
    const reward_id = _safe_int(_arg(data, 0));
    const milestone = _GDDH_ATTACK_MILESTONES.find((m) => m.id === reward_id);
    if (!milestone) return err("Mốc phần thưởng Võ Đấu không hợp lệ");
    if (_safe_int(state.DailyAttackCount, 0) < reward_id) {
      return err(`Cần hoàn thành ${reward_id} lượt khiêu chiến hôm nay để nhận thưởng`);
    }
    if (state.ClaimedRewardIds.includes(reward_id)) {
      return err("Bạn đã nhận rương phần thưởng này hôm nay rồi");
    }
    state.ClaimedRewardIds.push(reward_id);
    state.ReceiveIdList = state.ReceiveIdList.filter((v) => _safe_int(v) !== reward_id);
    const pRow = _fetch_player(conn, player_id);
    const pLv = Math.max(1, _safe_int(pRow?.lv, 1));
    let gddhCoinGain = 0;
    const remainingParts = [];
    for (const part of milestone.reward.split("||")) {
      const segs = part.split(",");
      if (segs[0] === "1119") {
        const amt = _safe_int(segs[2], 0);
        if (amt > 0) gddhCoinGain += amt;
      } else if (segs[0] === "2112") {
        remainingParts.push(`1112,0,${_safe_int(segs[2], 0) * pLv}`);
      } else {
        remainingParts.push(part);
      }
    }
    const normalizedRewardStr = remainingParts.join("||");
    const parsedReward = normalizedRewardStr ? parse_resource_str_to_reward(normalizedRewardStr) : null;
    const rewards = parsedReward && Object.keys(parsedReward).length > 0
      ? [parsedReward]
      : (gddhCoinGain > 0 ? [] : [rpc_economy_shops._round32g_reward()]);
    const avatar = grant_reward_list(conn, player_id, rewards, ctx) || {};
    if (gddhCoinGain > 0) {
      state.GDDHCoin = _safe_int(state.GDDHCoin, 0) + gddhCoinGain;
      ledgerRecord(conn, player_id, "wallet:GDDHCoin", gddhCoinGain, state.GDDHCoin);
    }
    avatar.GDDHCoin = _safe_int(state.GDDHCoin, 0);
    save_feature_state(conn, player_id, "gddh", state);
    const displayRewards = gddhCoinGain > 0
      ? [...rewards, { PlayerAttr: [{ ResourceTypeSub: 1119, ModelId: 0, Num: gddhCoinGain, Count: gddhCoinGain }] }]
      : rewards;
    return ok({ BaseGetGameResourceList: displayRewards, ReceiveIdList: state.ReceiveIdList }, avatar);
  }

  if (key === "gddh.rankwrestlerace") {
    if (state.lastFight && !state.lastFight.synced) {
      const prevV = globalThis.__INU_PVP_JUDGE__?.verdict(player_id, "gddh") ?? null;
      const prevServerWin = state.lastFight.serverWin === 1 ? 1 : 0;
      if (prevV !== null && prevV !== prevServerWin) {
        _reconcile_gddh_last_fight(conn, player_id, state, prevV);
      }
    }
    const isFullPower = _safe_int(_arg(data, 2, 0)) === 1;
    const costRankCount = isFullPower ? 2 : 1;
    if (!temp_unlimited_config.is_unlimited() && _safe_int(state.RankCount, 0) < costRankCount) {
      return err("Không đủ lượt khiêu chiến Võ Đấu");
    }
    const [targets, initialRanks] = _round32g_gddh_rows(conn, player_id, state, ctx);
    const label = ["One", "Two", "Three", "Four"][Math.max(0, Math.min(3, _safe_int(state.GroupId, 1) - 1))];
    const target_id = String(_arg(data, 0));
    const target =
      targets.find(row => String(row.PlayerId) === target_id) ||
      (initialRanks[label] || []).find(row => String(row.PlayerId) === target_id && String(row.PlayerId) !== String(player_id));
    if (!target) return err("Unknown challenger");
    let staAv = {};
    if (!temp_unlimited_config.is_unlimited()) {
      const [staOk, av] = spend_currency(conn, player_id, "sta", 2);
      if (!staOk) return err("Không đủ Tinh lực để khiêu chiến Võ Đấu");
      staAv = av || {};
    }
    const fight = mp.buildRealOpponentFightInfo(
      conn,
      player_id,
      target_id,
      ctx,
      _safe_int(target.HeadImageId, 12011005),
      _safe_int(target.FAP, 30000),
      "gddh",
      target
    );
    stabilize(fight, data);
    const isWin = fight.IsWinFight === 1;
    const winInt = isWin ? 1 : 0;
    const baseIntegral = isWin ? 10 : 5;
    const addIntegral = isFullPower ? baseIntegral * 2 : baseIntegral;
    const prevIntegral = _safe_int(state.Integral, 100);
    const prevRank = state.Rank;
    const prevHistortRank = _safe_int(state.HistortRank, prevRank);
    if (!temp_unlimited_config.is_unlimited()) {
      if (state.RankCount >= maxNaturalRankCount &&
          state.RankCount - costRankCount < maxNaturalRankCount) {
        state.LastRecoveTime = now;
      }
      state.RankCount = Math.max(0, _safe_int(state.RankCount, 10) - costRankCount);
    }
    state.Integral = prevIntegral + addIntegral;
    state.Rank = gddhRankOf(conn, player_id, state.Integral);
    const coinTimes = welfareTimes(conn, 4414); // Phúc Lợi Đấu Võ
    if (isWin) {
      const coinGain = timesNum(isFullPower ? 4 : 2, coinTimes);
      state.HistortRank = Math.min(prevHistortRank, state.Rank);
      state.GDDHCoin = _safe_int(state.GDDHCoin, 0) + coinGain;
      ledgerRecord(conn, player_id, "wallet:GDDHCoin", coinGain, state.GDDHCoin);
    }

    // Track daily challenge-count milestones (GddhAttackRewardRelation: 5, 15, 25).
    state.DailyAttackCount = _safe_int(state.DailyAttackCount, 0) + 1;
    state.PerRankCount = state.DailyAttackCount;
    const newAttackMilestoneIds = [];
    for (const ms of _GDDH_ATTACK_MILESTONES) {
      if (state.DailyAttackCount >= ms.id && !state.DailyAttackRewarded.includes(ms.id)) {
        state.DailyAttackRewarded.push(ms.id);
        newAttackMilestoneIds.push(ms.id);
      }
    }
    state.ReceiveIdList = _GDDH_ATTACK_MILESTONES
      .map((m) => m.id)
      .filter((id) => state.DailyAttackCount >= id && !state.ClaimedRewardIds.includes(id));

    state.lastFight = {
      fightId: `${now}-${state.DailyAttackCount}`,
      targetId: target_id,
      targetRank: _safe_int(target.Rank, prevRank),
      targetName: String(target.Name ?? target.PlayerName ?? ""),
      prevRank,
      prevHistortRank,
      prevIntegral,
      isFullPower,
      coinTimes,
      serverWin: winInt,
      synced: false,
      ts: now,
    };
    save_feature_state(conn, player_id, "gddh", state);
    globalThis.__INU_PVP_JUDGE__?.start(player_id, "gddh", fight, winInt);
    const ranks = _round32g_gddh_rows(conn, player_id, state, ctx)[1];
    mp.recordEnemyAttack(conn, player_id, target_id, "gddh");
    const resp = {
      FightInfo: fight,
      IsWin: winInt,
      IsWinFight: winInt,
      FightResult: winInt,
      AddIntegral: addIntegral,
      RankCount: state.RankCount,
      PerRankCount: state.PerRankCount,
      ReceiveIdList: state.ReceiveIdList,
      Rank: state.Rank,
      Integral: state.Integral,
      GDDHCoin: state.GDDHCoin,
      GddhRankList: ranks[label],
      GddhRankTargetList: targets,
      LastRecoveTime: state.LastRecoveTime,
    };
    if (newAttackMilestoneIds.length > 0) {
      resp.IntegralRewardIdList = newAttackMilestoneIds;
    }
    return ok(resp, Object.keys(staAv).length > 0 ? staAv : null);
  }

  if (key === "gddh.fightsync") {
    const lf = state.lastFight;
    if (!lf) return err("Không có trận Võ Đấu để đồng bộ");
    const serverWin = lf.serverWin === 1 ? 1 : 0;
    const v = globalThis.__INU_PVP_JUDGE__?.verdict(player_id, "gddh") ?? null;
    const finalWin = lf.synced ? serverWin : (v === null ? serverWin : v);
    if (!lf.synced) {
      _reconcile_gddh_last_fight(conn, player_id, state, finalWin);
    }
    return ok({
      IsWin: finalWin,
      IsWinFight: finalWin,
      FightResult: finalWin,
      AddIntegral: (finalWin === 1 ? 10 : 5) * (lf.isFullPower ? 2 : 1),
      Rank: state.Rank,
      Integral: state.Integral,
      RankCount: state.RankCount,
    });
  }

  const [targets, ranks] = _round32g_gddh_rows(conn, player_id, state, ctx, key === "gddh.refreshwrestleraceranklist");
  if (key === "gddh.getwrestleraceinfo") {
    return ok({
      ...state,
      LastRefreshTime: now,
      GddhRankList: ranks,
      GddhRankTargetList: targets,
    });
  }

  state.LastRefreshTime = now;
  save_feature_state(conn, player_id, "gddh", state);
  return ok({ GddhRankTargetList: targets, LastRefreshTime: now });
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

export function handle_social_rpc(conn, player_id, key, data, ctx) {
  const norm_key = String(key || "").toLowerCase();
  const args = Array.isArray(data) ? data : (data === null || data === undefined ? [] : [data]);
  const context = ctx && typeof ctx === "object" ? ctx : {};

  if (norm_key.startsWith("profile.")) {
    return handle_profile_rpc(conn, player_id, norm_key, args, context);
  }
  if (norm_key.startsWith("gddh.") || norm_key.startsWith("gddhshop.")) {
    return _round32g_handle_gddh(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("pvp.") || norm_key.startsWith("pvpshop.")) {
    return _handle_pvp(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("leaderboard.") || norm_key.startsWith("pvpinter.") ||
      norm_key.startsWith("slot.") || norm_key.startsWith("slotformation.")) {
    return _handle_leaderboard(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("lightenstar.")) {
    return _handle_lightenstar(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("glory.")) {
    return _handle_glory(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("xhzw.")) {
    return _handle_xhzw(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("reborninfo.")) {
    return _handle_reborninfo(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("guild.") || norm_key.startsWith("guildreward.") || norm_key.startsWith("teambattleinfo.")) {
    return _handle_guild(conn, player_id, norm_key, args, context);
  }

  if (norm_key.startsWith("friend.") || norm_key.startsWith("friendmessage.") || norm_key.startsWith("enemy.")) {
    return _handle_friend_social(conn, player_id, norm_key, args, context);
  }

  return null;
}
