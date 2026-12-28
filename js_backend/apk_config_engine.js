import { loadCfg, loadItems, nowTs, uuid4 } from "./runtime_env.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import { equipLvCostSum } from "./equip_lv_cost.js";
import * as admin_engine from "./admin_engine.js";
import { recordRefundLedger } from "./refund_ledger.js";
import { petHooks } from "./pet_talent_hook.js";
import { petSkillBooksOf } from "./pet_skills.js";
import { demon_rebirth_reset } from "./rpc_v600_features.js";
import { getInvestRecord, clearInvestRecord } from "./resource_ledger.js";
import {
  err,
  grant_reward_list,
  hydrate_reward_groups,
  load_feature_state,
  ok,
  save_feature_state,
  spend_currency,
} from "./rpc_common.js";
import {
  normStackNum,
  grantStackedEntity,
  splitStackForSingleUse,
  consumeStackedEntity,
  aggregateConsumeQuantities,
  mergeAvatarEntity,
  emitAvatarEntityDelta,
  isExpTreasureModelId,
} from "./entity_stack_helper.js";
import {
  normalizeHeroRebornId,
  resolveHeroRebornClassId,
} from "./runtime_env.js";
import { mergeAvatarDiff, mergeAvatars } from "./avatar_merge.js";

export { grant_reward_list };

// Helper Random and Clone Utilities
function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randChoice(arr) {
  if (!arr || arr.length === 0) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

function weightedChoice(items, weights) {
  if (!items || items.length === 0) return null;
  let total = 0;
  for (let i = 0; i < weights.length; i++) {
    total += weights[i];
  }
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r < 0) return items[i];
  }
  return items[items.length - 1];
}

function deepClone(obj) {
  if (obj === null || typeof obj !== "object") return obj;
  if (typeof structuredClone === "function") {
    return structuredClone(obj);
  }
  return JSON.parse(JSON.stringify(obj));
}

class SeededRandom {
  constructor(seed) {
    this.s = seed >>> 0;
  }
  random() {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

function getRowVal(row, colName, colIdx, defaultVal = null) {
  if (!row) return defaultVal;
  if (row[colName] !== undefined && row[colName] !== null) return row[colName];
  if (row[colIdx] !== undefined && row[colIdx] !== null) return row[colIdx];
  return defaultVal;
}

export function _load_cfg(filename) {
  return loadCfg(filename);
}

export function _load_items(filename) {
  return loadItems(filename);
}

export function _arg(data, idx, defaultVal = null) {
  if (Array.isArray(data)) {
    return data.length > idx ? data[idx] : defaultVal;
  }
  if (data && typeof data === "object") {
    const aliases = {
      0: ["rtype", "Type", "IdList", "ids", "Id"],
      1: ["is_free", "IsFree"],
    };
    const keys = aliases[idx] || [];
    for (const key of keys) {
      if (key in data && data[key] !== undefined && data[key] !== null) {
        return data[key];
      }
    }
  }
  return defaultVal;
}

const MAX_SAFE_REWARD = 9000000000000000; // 9e15 (safely handles 10^15 without IEEE-754 precision loss)

function safeRewardInt(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_SAFE_REWARD, Math.trunc(n));
}

function safeAddReward(a, b) {
  const na = safeRewardInt(a);
  const nb = safeRewardInt(b);
  const sum = na + nb;
  return sum >= MAX_SAFE_REWARD ? MAX_SAFE_REWARD : sum;
}

function safeMulReward(a, b) {
  const na = safeRewardInt(a);
  const nb = safeRewardInt(b);
  if (na === 0 || nb === 0) return 0;
  if (na > Math.floor(MAX_SAFE_REWARD / nb)) return MAX_SAFE_REWARD;
  return na * nb;
}

function _normalSample() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Exact O(K) multinomial sampler for arbitrarily large totalCount (up to 9e15).
 * For small N (<= 200), uses O(N log K) prefix-sum binary search.
 * For large N (> 200), uses sequential conditional Binomial normal-approximation
 * in O(K) so sum(counts) === totalCount ALWAYS in <0.05ms even at N = 10^15.
 */
function sampleMultinomialCounts(weights, totalCount) {
  const K = weights.length;
  const counts = new Array(K).fill(0);
  const N = safeRewardInt(totalCount);
  if (K === 0 || N <= 0) return counts;
  if (K === 1) {
    counts[0] = N;
    return counts;
  }

  let totalW = 0;
  let lastPositiveIdx = -1;
  const prefix = new Array(K);
  for (let i = 0; i < K; i++) {
    const w = Math.max(0, Number(weights[i]) || 0);
    if (w > 0) lastPositiveIdx = i;
    totalW += w;
    prefix[i] = totalW;
  }
  if (totalW <= 0 || lastPositiveIdx < 0) {
    counts[0] = N;
    return counts;
  }

  if (N <= 200) {
    for (let r = 0; r < N; r++) {
      const pick = Math.random() * totalW;
      let lo = 0;
      let hi = K - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (pick < prefix[mid]) hi = mid;
        else lo = mid + 1;
      }
      counts[lo] += 1;
    }
    return counts;
  }

  // O(K) analytical multinomial via conditional Binomial(remN, p_i / remW)
  let remN = N;
  let remW = totalW;
  for (let i = 0; i < lastPositiveIdx && remN > 0 && remW > 0; i++) {
    const w = Math.max(0, Number(weights[i]) || 0);
    if (w <= 0) continue;
    const p = Math.min(1, w / remW);
    remW -= w;
    if (p >= 1) {
      counts[i] = remN;
      remN = 0;
      break;
    }
    const mean = remN * p;
    const std = Math.sqrt(remN * p * (1 - p));
    const draw = Math.max(0, Math.min(remN, Math.round(mean + _normalSample() * std)));
    counts[i] = draw;
    remN -= draw;
  }
  if (remN > 0) {
    counts[lastPositiveIdx] += remN;
  }
  return counts;
}

export function parse_resource_str(res_str) {
  const result = {};
  if (!res_str) return result;

  const parts = String(res_str).split("||");
  for (const part of parts) {
    const fields = part.split(",");
    if (fields.length < 3) continue;

    const rtypeRaw = parseInt(fields[0].trim(), 10);
    const mid = parseInt(fields[1].trim(), 10);
    const numRaw = Number(fields[2].trim());
    const num = Number.isFinite(numRaw) ? Math.min(MAX_SAFE_REWARD, Math.trunc(numRaw)) : NaN;

    if (isNaN(rtypeRaw) || isNaN(mid) || isNaN(num)) continue;

    let rtype = rtypeRaw;
    const entry = { Num: num };
    let kind = null;

    if (
      (rtype >= 1101 && rtype <= 1199) ||
      rtype === 2403 ||
      rtype === 2404 ||
      rtype === 2602 ||
      rtype === 2702
    ) {
      kind = "PlayerAttr";
      entry.ResourceTypeSub = rtype;
    } else if (rtype === 1201) {
      kind = "Hero";
      Object.assign(entry, { ResourceTypeSub: rtype, HeroModelId: mid, ModelId: mid });
    } else if (rtype >= 1301 && rtype <= 1304) {
      kind = "Equip";
      Object.assign(entry, { ResourceTypeSub: rtype, EquipModelId: mid, ModelId: mid });
    } else if (rtype >= 1401 && rtype <= 1402) {
      kind = "Treasure";
      Object.assign(entry, { ResourceTypeSub: rtype, TreasureModelId: mid, ModelId: mid });
    } else if (rtype >= 1500 && rtype <= 1699) {
      kind = "Goods";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        GoodsModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 1801) {
      kind = "Zhenjue";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        ZhenjueModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 1901) {
      kind = "Fashion";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        FashionModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 2000) {
      kind = "Gem";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        GemModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 2401) {
      kind = "Pet";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        PetModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 2502) {
      kind = "WarfarespiritInfo";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        WarfarespiritModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 2701) {
      kind = "RebornGoods";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        RebornGoodsModelId: mid,
        GoodsModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 2801) {
      kind = "Chip";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        ChipModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 2901) {
      kind = "DemonFashion";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        DemonFashionModelId: mid,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 3000) {
      kind = "GodindiaBig";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        ModelId: mid,
        Count: num,
      });
    } else if (rtype === 3001) {
      kind = "GodindiaSmall";
      Object.assign(entry, {
        ResourceTypeSub: rtype,
        ModelId: mid,
        Count: num,
      });
    }

    if (kind !== null) {
      if (!result[kind]) result[kind] = [];
      result[kind].push(entry);
    }
  }
  return result;
}

export function merge_reward_dict(dst, src) {
  if (!dst) dst = {};
  if (!src) return dst;

  for (const [kind, rawEntries] of Object.entries(src)) {
    let entries = Array.isArray(rawEntries)
      ? rawEntries
      : rawEntries && typeof rawEntries === "object"
      ? [rawEntries]
      : [];
    if (!entries || entries.length === 0) continue;

    if (kind === "PlayerAttr") {
      if (!dst[kind]) dst[kind] = [];
      const by_type = new Map();
      for (const entry of dst[kind]) {
        if (entry && entry.ResourceTypeSub !== undefined) {
          by_type.set(entry.ResourceTypeSub, entry);
        }
      }
      for (const entry of entries) {
        const resource_type = entry.ResourceTypeSub;
        if (by_type.has(resource_type)) {
          const target = by_type.get(resource_type);
          target.Num = safeAddReward(target.Num || 0, entry.Num || 0);
        } else {
          const cloned = deepClone(entry);
          cloned.Num = safeRewardInt(cloned.Num || 0);
          dst[kind].push(cloned);
          by_type.set(resource_type, cloned);
        }
      }
    } else if (kind === "Goods") {
      if (!dst[kind]) dst[kind] = [];
      const by_key = new Map();
      for (const entry of dst[kind]) {
        const key = `${entry.ResourceTypeSub}_${entry.GoodsModelId}`;
        by_key.set(key, entry);
      }
      for (const entry of entries) {
        const key = `${entry.ResourceTypeSub}_${entry.GoodsModelId}`;
        if (by_key.has(key)) {
          const target = by_key.get(key);
          target.Num = safeAddReward(target.Num || 0, entry.Num || 0);
          if ("Count" in target || "Count" in entry) {
            target.Count = safeAddReward(
              target.Count || 0,
              entry.Count !== undefined ? entry.Count : entry.Num || 0
            );
          }
        } else {
          const cloned = deepClone(entry);
          cloned.Num = safeRewardInt(cloned.Num ?? cloned.Count ?? 0);
          if ("Count" in cloned) cloned.Count = cloned.Num;
          dst[kind].push(cloned);
          by_key.set(key, cloned);
        }
      }
    } else {
      if (!dst[kind]) dst[kind] = [];
      const by_model = new Map();
      const getModelKey = (e) => {
        if (!e || typeof e !== "object") return "";
        const m =
          e.ModelId ??
          e.GoodsModelId ??
          e.HeroModelId ??
          e.EquipModelId ??
          e.TreasureModelId ??
          e.TreasureDebrisModelId ??
          e.RebornGoodsModelId ??
          e.ZhenjueModelId ??
          e.PetModelId ??
          e.FashionModelId ??
          e.ChipModelId ??
          e.DemonFashionModelId ??
          e.GemModelId ??
          e.WarfarespiritModelId ??
          0;
        return `${e.ResourceTypeSub ?? 0}_${m}`;
      };
      for (const existing of dst[kind]) {
        const mk = getModelKey(existing);
        if (mk) by_model.set(mk, existing);
      }
      for (const item of entries) {
        const mk = getModelKey(item);
        if (mk && by_model.has(mk)) {
          const target = by_model.get(mk);
          const addN = safeRewardInt(item.Num ?? item.Count ?? 1);
          const curN = safeRewardInt(target.Num ?? target.Count ?? 1);
          const nextN = safeAddReward(curN, addN);
          target.Num = nextN;
          if ("Count" in target || "Count" in item) target.Count = nextN;
        } else {
          const cloned = deepClone(item);
          const curN = safeRewardInt(cloned.Num ?? cloned.Count ?? 1);
          cloned.Num = curN;
          if ("Count" in cloned) cloned.Count = curN;
          dst[kind].push(cloned);
          if (mk) by_model.set(mk, cloned);
        }
      }
    }
  }

  for (const kind of Object.keys(dst)) {
    if (Array.isArray(dst[kind]) && dst[kind].length === 0) {
      delete dst[kind];
    }
  }
  return dst;
}

export function _cfg_rows(filename) {
  const data = _load_items(filename);
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return data;
  }
  if (Array.isArray(data)) {
    const res = {};
    for (let index = 0; index < data.length; index++) {
      const row = data[index];
      if (row && typeof row === "object" && !Array.isArray(row)) {
        const key = String(
          row.id !== undefined ? row.id : row.Id !== undefined ? row.Id : index
        );
        res[key] = row;
      }
    }
    return res;
  }
  return {};
}

export function _row_value(row, keys, defaultVal = null) {
  if (!row || typeof row !== "object") return defaultVal;
  const keyList = Array.isArray(keys) ? keys : [keys];
  for (const key of keyList) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      return row[key];
    }
  }
  return defaultVal;
}

export function _resource_value(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const result = {};
    for (const [key, rawEntries] of Object.entries(value)) {
      let entries = rawEntries;
      if (entries && typeof entries === "object" && !Array.isArray(entries)) {
        entries = [entries];
      }
      result[key] = Array.isArray(entries) ? deepClone(entries) : [];
    }
    return result;
  }
  if (Array.isArray(value)) {
    const result = {};
    for (const item of value) {
      if (item && typeof item === "object") {
        let kind = null;
        if ("ResourceTypeSub" in item && ("GoodsModelId" in item || "Count" in item)) {
          kind = "Goods";
        } else if ("ResourceTypeSub" in item) {
          kind = "PlayerAttr";
        } else if ("HeroModelId" in item) {
          kind = "Hero";
        } else if ("EquipModelId" in item) {
          kind = "Equip";
        } else if ("TreasureModelId" in item) {
          kind = "Treasure";
        } else {
          continue;
        }
        if (!result[kind]) result[kind] = [];
        result[kind].push(deepClone(item));
      }
    }
    return result;
  }
  return typeof value === "string" ? parse_resource_str(value) : {};
}

export function _model_row(filename, model_id) {
  const rows = _cfg_rows(filename);
  if (!rows) return {};
  const strId = String(model_id);
  if (strId in rows && rows[strId] !== undefined) return rows[strId];
  if (model_id in rows && rows[model_id] !== undefined) return rows[model_id];
  return {};
}

export function _playable_heroes() {
  const rows = _cfg_rows("HeroModel.json");
  const res = {};
  for (const [key, row] of Object.entries(rows)) {
    if (row && typeof row === "object") {
      const specialType = parseInt(
        _row_value(row, ["specialType", "SpecialType"], 0) || 0,
        10
      );
      const raceID = parseInt(
        _row_value(row, ["raceID", "RaceID"], 0) || 0,
        10
      );
      const quality = parseInt(
        _row_value(row, ["quality", "Quality"], 0) || 0,
        10
      );
      if (
        specialType === 0 &&
        ([1, 2, 3].includes(raceID) || quality === 18)
      ) {
        res[parseInt(key, 10)] = row;
      }
    }
  }
  return res;
}

export function _hero_quality(hmid) {
  const row = _model_row("HeroModel.json", hmid);
  return parseInt(_row_value(row, ["quality", "Quality"], 0) || 0, 10);
}

export function _tier_models(recruit_model, playable, quality = null, ids = null) {
  const out = [];
  const seen = new Set();
  const idList = ids || [];
  for (const value of idList) {
    const hmid = parseInt(value, 10);
    if (isNaN(hmid)) continue;
    const row = playable[hmid];
    if (
      row &&
      (quality === null ||
        parseInt(_row_value(row, ["quality", "Quality"], 0) || 0, 10) === quality)
    ) {
      if (!seen.has(hmid)) {
        seen.add(hmid);
        out.push(hmid);
      }
    }
  }
  return out;
}

export function _hero_recent_ids(state) {
  const values = (state && state.RecentHeroIds) || [];
  const res = [];
  for (const value of values) {
    const s = String(value).replace(/^-/, "");
    if (/^\d+$/.test(s)) {
      res.push(parseInt(value, 10));
    }
  }
  return res;
}

export function _choose_hero(pool, batch_seen_ids, state) {
  if (!pool || pool.length === 0) return null;
  const recent = new Set(_hero_recent_ids(state));
  let candidates = pool.filter(
    (hmid) => !batch_seen_ids.has(hmid) && !recent.has(hmid)
  );
  if (candidates.length === 0) {
    candidates = pool.filter((hmid) => !batch_seen_ids.has(hmid));
  }
  if (candidates.length === 0) {
    candidates = Array.from(pool);
  }
  const chosen = randChoice(candidates);
  batch_seen_ids.add(chosen);
  const currentRecent = Array.from(state.RecentHeroIds || []);
  currentRecent.push(chosen);
  state.RecentHeroIds = currentRecent.slice(-12);
  return chosen;
}

export function _tier_pick(tiers, weights) {
  const activePools = [];
  const activeWeights = [];
  for (let i = 0; i < tiers.length; i++) {
    const pool = tiers[i];
    const weight = weights[i];
    if (pool && pool.length > 0 && weight > 0) {
      activePools.push(pool);
      activeWeights.push(weight);
    }
  }
  if (activePools.length === 0) return null;
  return weightedChoice(activePools, activeWeights);
}

export function get_recruit_info(conn, player_id) {
  const state = load_feature_state(
    conn,
    player_id,
    "hero_recruit",
    () => ({
      OutZiCount: 9,
      MidAlreadyUseResource: false,
      HigAlreadyUseResource: false,
      CooledType2: 0,
      CooledType3: 0,
      TotalPulls: 0,
    })
  );
  const cooled_2 = temp_unlimited_config.is_unlimited()
    ? 0
    : parseInt(state.CooledType2 || 0, 10);
  const cooled_3 = temp_unlimited_config.is_unlimited()
    ? 0
    : parseInt(state.CooledType3 || 0, 10);
  return {
    OutZiCount: parseInt(
      state.OutZiCount !== undefined ? state.OutZiCount : 9,
      10
    ),
    CooledInfo: [
      { Type: 2, CooledTime: cooled_2 },
      { Type: 3, CooledTime: cooled_3 },
    ],
    MidAlreadyUseResource: Boolean(state.MidAlreadyUseResource),
    HigAlreadyUseResource: Boolean(state.HigAlreadyUseResource),
  };
}

export function perform_hero_recruit(conn, player_id, data, ctx) {
  const recruit_rows = _cfg_rows("HeroRecruitModel.json");
  const playable = _playable_heroes();
  const state = load_feature_state(
    conn,
    player_id,
    "hero_recruit",
    () => ({
      OutZiCount: 9,
      MidAlreadyUseResource: false,
      HigAlreadyUseResource: false,
      CooledType2: 0,
      CooledType3: 0,
      TotalPulls: 0,
    })
  );

  const rawRtype = typeof data === "object" && !Array.isArray(data)
    ? (data.rtype !== undefined ? data.rtype : (data.Type !== undefined ? data.Type : 1))
    : _arg(data, 0, 1);
  const rtype = parseInt(rawRtype, 10);

  const rawIsFree = typeof data === "object" && !Array.isArray(data)
    ? (data.is_free !== undefined ? data.is_free : (data.IsFree !== undefined ? data.IsFree : 0))
    : _arg(data, 1, 0);
  const is_free = rawIsFree === true || rawIsFree === "true" || parseInt(rawIsFree, 10) === 1;

  const now = nowTs();
  const welfarePrice = (dbConn, base) => {
    const baseNum = Number(base);
    if (!Number.isFinite(baseNum) || baseNum <= 0) return base;
    const pct = admin_engine.getWelfareRefNum(dbConn, 4417, now);
    if (typeof pct === "number" && Number.isFinite(pct) && pct >= 1 && pct <= 100) {
      return Math.max(1, Math.ceil((baseNum * pct) / 100));
    }
    return baseNum;
  };
  const banner = [1, 10].includes(rtype) ? 1 : rtype === 2 ? 2 : 3;
  const recruit = recruit_rows[String(banner)] || {};
  let ids = _row_value(recruit, ["outShowAll", "OutShowAll"], []);
  if (typeof ids === "string") {
    ids = ids
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  ids = Array.isArray(ids) ? ids : [];
  const count = [10, 30].includes(rtype) ? 10 : 1;

  const countRow = conn
    .execute("SELECT COALESCE(SUM(stack_num), 0) FROM player_heroes WHERE player_id = ?", [
      player_id,
    ])
    .fetchone();
  const hero_cnt = parseInt(
    countRow
      ? countRow[0] !== undefined
        ? countRow[0]
        : Object.values(countRow)[0]
      : 0,
    10
  ) || 0;

  let cooled_tick = temp_unlimited_config.is_unlimited()
    ? 0
    : banner === 2
      ? parseInt(state.CooledType2 || 0, 10)
      : banner === 3
        ? parseInt(state.CooledType3 || 0, 10)
        : 0;
  const hero_ids = [];
  const reward_entry = {};
  const avatar = {};
  const batch_seen = new Set();

  function tier_pool(quality) {
    return _tier_models(recruit, playable, quality, ids);
  }

  function pull_hero(pool) {
    const hmid = _choose_hero(pool, batch_seen, state);
    if (hmid !== null && hmid !== undefined) {
      hero_ids.push(hmid);
      const granted = grantStackedEntity(conn, player_id, "Hero", hmid, 1, { avatar });
      const cardObj = granted.item
        ? { ...granted.item, Num: 1 }
        : ctx.make_hero_row(conn.cursor(), player_id, hmid, 1, 0);
      if (!reward_entry.Hero) reward_entry.Hero = [];
      reward_entry.Hero.push(cardObj);
    }
    return hmid;
  }

  if (banner === 1) {
    const qualities = [3, 6, 10, 13];
    let pools = qualities.map((q) => tier_pool(q));
    if (!pools.some((p) => p && p.length > 0)) {
      pools = qualities.map((q) =>
        Object.entries(playable)
          .filter(
            ([, row]) =>
              parseInt(_row_value(row, ["quality", "Quality"], 0) || 0, 10) === q
          )
          .map(([hmid]) => parseInt(hmid, 10))
      );
    }
    if ([1, 10].includes(rtype)) {
      if (ids.length === 0) {
        return err("Cấu hình chiêu mộ không tồn tại");
      }
      if (hero_cnt > 1) {
        const ownedRow = conn
          .execute(
            "SELECT COALESCE(SUM(num), 0) FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = 16050003",
            [player_id]
          )
          .fetchone();
        const owned = parseInt(
          ownedRow
            ? ownedRow[0] !== undefined
              ? ownedRow[0]
              : Object.values(ownedRow)[0]
            : 0,
          10
        ) || 0;
        if (owned < count && !temp_unlimited_config.is_unlimited()) {
          return err("Không đủ Bùa Triệu Hồi");
        }
        const updated = ctx.upsert_player_goods(
          conn,
          player_id,
          "props",
          16050003,
          -count
        );
        if (!avatar.GoodsInfo) avatar.GoodsInfo = {};
        avatar.GoodsInfo["16050003"] = updated;
      } else {
        const ownedRow = conn
          .execute(
            "SELECT COALESCE(SUM(num), 0) FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = 16050003",
            [player_id]
          )
          .fetchone();
        const owned = parseInt(
          ownedRow
            ? ownedRow[0] !== undefined
              ? ownedRow[0]
              : Object.values(ownedRow)[0]
            : 0,
          10
        ) || 0;
        if (owned >= count) {
          const updated = ctx.upsert_player_goods(
            conn,
            player_id,
            "props",
            16050003,
            -count
          );
          if (!avatar.GoodsInfo) avatar.GoodsInfo = {};
          avatar.GoodsInfo["16050003"] = updated;
        }
      }
      const weights = [45, 35, 17, 3];
      for (let index = 0; index < count; index++) {
        let tier = weightedChoice(qualities, weights);
        if (
          index === count - 1 &&
          count === 10 &&
          !hero_ids.some((h) => _hero_quality(h) >= 10)
        ) {
          tier = randChoice([10, 13]);
        }
        let pool = pools[qualities.indexOf(tier)];
        if (!pool || pool.length === 0) {
          pool = Object.entries(playable)
            .filter(
              ([, row]) =>
                parseInt(_row_value(row, ["quality", "Quality"], 0) || 0, 10) === tier
            )
            .map(([hmid]) => parseInt(hmid, 10));
        }
        if (!pool || pool.length === 0) {
          pool = pools.flat();
        }
        pull_hero(pool);
      }
    }
  } else if (banner === 2) {
    const qualities = [6, 10, 13];
    const pools = qualities.map((q) => tier_pool(q));
    const free =
      is_free &&
      (temp_unlimited_config.is_unlimited() ||
        now >= parseInt(state.CooledType2 || 0, 10));
    if (free) {
      state.CooledType2 = temp_unlimited_config.is_unlimited()
        ? 0
        : now + 1380 * 60;
      cooled_tick = state.CooledType2;
    } else {
      if (hero_cnt > 1) {
        const [success, spent_avatar] = spend_currency(conn, player_id, "diamond", welfarePrice(conn, 80));
        if (!success) {
          return err("Kim cương không đủ");
        }
        mergeAvatarDiff(avatar, spent_avatar);
      } else {
        const [success, spent_avatar] = spend_currency(conn, player_id, "diamond", welfarePrice(conn, 80));
        if (success) {
          mergeAvatarDiff(avatar, spent_avatar);
        }
      }
      let guaranteed = null;
      if (!state.MidAlreadyUseResource) {
        state.MidAlreadyUseResource = true;
        guaranteed = 10;
      }
      for (let index = 0; index < count; index++) {
        const tier =
          index === 0 && guaranteed !== null
            ? guaranteed
            : weightedChoice(qualities, [52, 38, 10]);
        let pool = pools[qualities.indexOf(tier)];
        if (!pool || pool.length === 0) {
          pool = Object.entries(playable)
            .filter(
              ([, row]) =>
                parseInt(_row_value(row, ["quality", "Quality"], 0) || 0, 10) === tier
            )
            .map(([hmid]) => parseInt(hmid, 10));
        }
        if (!pool || pool.length === 0) {
          pool = pools.flat();
        }
        pull_hero(pool);
      }
    }
    if (free) {
      const tier = weightedChoice(qualities, [52, 38, 10]);
      let pool = pools[qualities.indexOf(tier)];
      if (!pool || pool.length === 0) {
        pool = Object.entries(playable)
          .filter(
            ([, row]) =>
              parseInt(_row_value(row, ["quality", "Quality"], 0) || 0, 10) === tier
          )
          .map(([hmid]) => parseInt(hmid, 10));
      }
      if (!pool || pool.length === 0) {
        pool = pools.flat();
      }
      pull_hero(pool);
    }
  } else {
    // Banner 3 (Linh Hồn): authentic APK pool Tím ~ Cam (quality 10, 13, 15 — no Red 18)
    const qualities = [10, 13, 15];
    const pools = qualities.map((q) => tier_pool(q));
    const free =
      rtype === 3 &&
      is_free &&
      (temp_unlimited_config.is_unlimited() ||
        now >= parseInt(state.CooledType3 || 0, 10));
    if (free) {
      state.CooledType3 = temp_unlimited_config.is_unlimited()
        ? 0
        : now + 2820 * 60;
      cooled_tick = state.CooledType3;
    } else {
      const amount = rtype === 3 ? 280 : 2680;
      if (hero_cnt > 1) {
        const [success, spent_avatar] = spend_currency(conn, player_id, "diamond", welfarePrice(conn, amount));
        if (!success) {
          return err("Kim cương không đủ");
        }
        mergeAvatarDiff(avatar, spent_avatar);
      } else {
        const [success, spent_avatar] = spend_currency(conn, player_id, "diamond", welfarePrice(conn, amount));
        if (success) {
          mergeAvatarDiff(avatar, spent_avatar);
        }
      }
    }
    const weights = [68, 22, 10];
    for (let index = 0; index < count; index++) {
      let guarantee = false;
      if (!state.HigAlreadyUseResource) {
        guarantee = true;
        state.HigAlreadyUseResource = true;
        state.OutZiCount = 9;
      } else {
        state.OutZiCount = parseInt(state.OutZiCount !== undefined ? state.OutZiCount : 9, 10) - 1;
        if (state.OutZiCount <= 0) {
          guarantee = true;
          state.OutZiCount = 9;
        }
      }
      if (
        count === 10 &&
        index === count - 1 &&
        !hero_ids.some((h) => _hero_quality(h) >= 13)
      ) {
        guarantee = true;
      }
      const tier = guarantee
        ? weightedChoice([13, 15], [70, 30])
        : weightedChoice(qualities, weights);
      let pool = pools[qualities.indexOf(tier)];
      if (!pool || pool.length === 0) {
        pool = Object.entries(playable)
          .filter(
            ([, row]) =>
              parseInt(_row_value(row, ["quality", "Quality"], 0) || 0, 10) === tier
          )
          .map(([hmid]) => parseInt(hmid, 10));
      }
      if ((!pool || pool.length === 0) && guarantee) {
        pool = [...(pools[1] || []), ...(pools[2] || [])];
      }
      if (!pool || pool.length === 0) {
        pool = pools.flat();
      }
      pull_hero(pool);
    }
  }

  if (hero_ids.length > 0 && (!avatar.HeroInfo || avatar.HeroInfo.length === 0)) {
    avatar.HeroInfo = [...(reward_entry.Hero || [])];
  }
  if (banner === 3) {
    const extra = parse_resource_str(`1600,16060005,${count}`);
    if (!reward_entry.Goods) reward_entry.Goods = [];
    reward_entry.Goods.push({
      ResourceTypeSub: 1600,
      GoodsModelId: 16060005,
      ModelId: 16060005,
      Num: count,
      Count: count,
    });
    const extra_avatar = grant_reward_list(conn, player_id, [extra], ctx);
    if (!avatar.GoodsInfo) avatar.GoodsInfo = {};
    Object.assign(avatar.GoodsInfo, extra_avatar.GoodsInfo || {});
    for (const [key, value] of Object.entries(extra_avatar)) {
      if (key !== "GoodsInfo") {
        avatar[key] = value;
      }
    }
  }

  state.TotalPulls = parseInt(state.TotalPulls || 0, 10) + hero_ids.length;
  save_feature_state(conn, player_id, "hero_recruit", state);

  const payload = {
    BaseGetGameResourceList: [reward_entry],
    CooledTick: cooled_tick,
    OutZiCount: state.OutZiCount,
    MidAlreadyUseResource: Boolean(state.MidAlreadyUseResource),
    HigAlreadyUseResource: Boolean(state.HigAlreadyUseResource),
  };
  return ok(payload, avatar);
}

export function _slot_item_ids(conn, player_id, columns) {
  const selected = new Set();
  const rows =
    conn
      .execute(
        "SELECT " + columns.join(", ") + " FROM player_slots WHERE player_id = ?",
        [player_id]
      )
      .fetchall() || [];
  for (const row of rows) {
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      const val = getRowVal(row, col, i);
      if (val !== null && val !== undefined && val !== "") {
        selected.add(String(val));
      }
    }
  }
  return selected;
}

export function _relation_refund(filename, keys, value) {
  const rows = _cfg_rows(filename);
  const row = rows[String(value)] || rows[value] || {};
  if (!row || Object.keys(row).length === 0) return {};
  const resource = _row_value(row, keys, "");
  return _resource_value(resource);
}

export function _grant_merged(conn, player_id, reward, ctx) {
  const merged = {};
  merge_reward_dict(merged, reward);
  const avatar =
    Object.keys(merged).length > 0
      ? grant_reward_list(conn, player_id, [merged], ctx)
      : {};
  if (avatar && Object.keys(avatar).length > 0) {
    const hydrated = hydrate_reward_groups([merged], avatar)[0];
    return [hydrated || merged, avatar];
  }
  return [merged, avatar];
}

export function _equipped_ids(conn, player_id) {
  const columns = [
    "hero_id",
    "weapon_id",
    "helmet_id",
    "clothes_id",
    "necklace_id",
    "book_id",
    "horse_id",
  ];
  try {
    return _slot_item_ids(conn, player_id, columns);
  } catch (e) {
    return new Set();
  }
}

function scale_reward_dict(src, mult) {
  const m = Math.max(0, Math.floor(Number(mult) || 0));
  if (!src || typeof src !== "object" || m <= 0) return {};
  if (m === 1) return src;
  const MAX_SAFE = 9e15;
  const out = {};
  for (const [kind, rawEntries] of Object.entries(src)) {
    const entries = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];
    out[kind] = entries.map((e) => {
      if (!e || typeof e !== "object") return e;
      const copy = { ...e };
      if ("Num" in copy) copy.Num = Math.min(MAX_SAFE, Math.max(0, Math.floor((Number(copy.Num) || 0) * m)));
      else if ("Count" in copy) copy.Count = Math.min(MAX_SAFE, Math.max(0, Math.floor((Number(copy.Count) || 0) * m)));
      else copy.Num = m;
      return copy;
    });
  }
  return out;
}

export function perform_hero_refine(conn, player_id, data, ctx) {
  let ids =
    Array.isArray(data) && data.length > 0 && Array.isArray(data[0])
      ? data[0]
      : Array.isArray(data)
      ? data
      : data && typeof data === "object"
      ? data.IdList || data.ids || data.Id || []
      : [];
  if (!Array.isArray(ids)) {
    ids = [ids];
  }
  const equipped = _equipped_ids(conn, player_id);
  const reward = {};
  const consumeAvatar = {};
  const qtyById = aggregateConsumeQuantities(ids);

  for (const [item_id, reqQty] of qtyById.entries()) {
    if (equipped.has(item_id)) continue;
    const cRes = consumeStackedEntity(conn, player_id, "Hero", item_id, reqQty, { avatar: consumeAvatar });
    if (!cRes.ok || cRes.consumed <= 0 || !cRes.row) {
      if (!cRes.ok && !_get_owned_row(conn, "player_heroes", player_id, item_id, ["id"])) {
        emitAvatarEntityDelta(consumeAvatar, "Hero", null, { deletedId: item_id });
      }
      continue;
    }

    const row = cRes.row;
    const hmid = parseInt(getRowVal(row, "hero_model_id", 1), 10);
    const lv = parseInt(getRowVal(row, "lv", 2), 10);
    const step = parseInt(getRowVal(row, "step", 3), 10);
    const model = _model_row("HeroModel.json", hmid);

    const baseOut = _resource_value(
      _row_value(model, ["outputResource", "OutputResource"], "")
    );
    merge_reward_dict(reward, scale_reward_dict(baseOut, cRes.consumed));

    if (lv > 1) {
      const value_lv = parseInt(
        _row_value(model, ["valueLv", "ValueLv"], 10) || 10,
        10
      );
      const exp_total = get_hero_exp_total(value_lv, lv);
      if (exp_total > 0) {
        const hero_config = _load_items("HeroConfig.json");
        let gold_r = 10000;
        if (Array.isArray(hero_config) && hero_config.length > 0) {
          gold_r = parseInt(hero_config[0].LVUpUseGoldR || 10000, 10);
        }
        merge_reward_dict(
          reward,
          parse_resource_str(
            `1117,0,${exp_total}||1112,0,${Math.round(
              (exp_total * gold_r) / 10000
            )}`
          )
        );
      }
    }

    if (step > 0) {
      const step_class = parseInt(
        _row_value(
          model,
          ["stepUpClassID", "stepClass", "StepClass"],
          hmid
        ) || hmid,
        10
      );
      const relation = _cfg_rows("HeroStepRelation.json");
      for (let s = 0; s < step; s++) {
        const step_row = relation[String(step_class * 1000 + s)] || {};
        merge_reward_dict(
          reward,
          parse_resource_str(step_row.upUse || "")
        );
        const use_num = parseInt(step_row.useNum || 0, 10);
        if (use_num > 0) {
          merge_reward_dict(reward, {
            Hero: [
              { HeroModelId: hmid, ModelId: hmid, Num: use_num },
            ],
          });
        }
      }
    }

    const rbKey = String(item_id);
    const rebornState = load_feature_state(conn, player_id, "reborn", () => ({}));
    if (
      rebornState &&
      typeof rebornState.heroes === "object" &&
      rebornState.heroes &&
      Object.prototype.hasOwnProperty.call(rebornState.heroes, rbKey)
    ) {
      merge_reward_dict(
        reward,
        _hero_reborn_refund(conn, player_id, item_id, hmid, model)
      );
      delete rebornState.heroes[rbKey];
      save_feature_state(conn, player_id, "reborn", rebornState);
    }
  }

  const [merged, grantAvatar] = _grant_merged(conn, player_id, reward, ctx);
  const finalAvatar = mergeAvatars(consumeAvatar, grantAvatar);
  if (Array.isArray(consumeAvatar.HeroInfo)) {
    finalAvatar.HeroInfo = [...consumeAvatar.HeroInfo];
    for (const h of Array.isArray(grantAvatar.HeroInfo) ? grantAvatar.HeroInfo : []) {
      mergeAvatarEntity(finalAvatar, "HeroInfo", h, "Id");
    }
  }
  return ok({ BaseGetGameResourceList: [merged] }, finalAvatar);
}

export function perform_treasure_refine(conn, player_id, data, ctx) {
  let ids =
    Array.isArray(data) && data.length > 0 && Array.isArray(data[0])
      ? data[0]
      : Array.isArray(data)
      ? data
      : data && typeof data === "object"
      ? data.IdList || data.ids || data.Id || []
      : [];
  if (!Array.isArray(ids)) {
    ids = [ids];
  }
  const equipped = _equipped_ids(conn, player_id);
  const reward = {};
  const consumeAvatar = {};
  const qtyById = aggregateConsumeQuantities(ids);
  const expBookIds = new Set();
  for (const item_id of qtyById.keys()) {
    const preRow = _get_owned_row(conn, "player_treasures", player_id, item_id, [
      "id",
      "treasure_model_id",
    ]);
    if (preRow && isExpTreasureModelId(parseInt(getRowVal(preRow, "treasure_model_id", 1), 10))) {
      expBookIds.add(item_id);
    }
  }
  if (qtyById.size > 0 && expBookIds.size === qtyById.size) {
    return err("Sách/Ngựa EXP không thể phân giải");
  }
  let consumedTotal = 0;

  for (const [item_id, reqQty] of qtyById.entries()) {
    if (equipped.has(item_id) || expBookIds.has(item_id)) continue;
    const cRes = consumeStackedEntity(conn, player_id, "Treasure", item_id, reqQty, { avatar: consumeAvatar });
    if (!cRes.ok || cRes.consumed <= 0 || !cRes.row) {
      if (!cRes.ok && !_get_owned_row(conn, "player_treasures", player_id, item_id, ["id"])) {
        emitAvatarEntityDelta(consumeAvatar, "Treasure", null, { deletedId: item_id });
      }
      continue;
    }
    consumedTotal += cRes.consumed;

    const row = cRes.row;
    const tmid = parseInt(getRowVal(row, "treasure_model_id", 1), 10);
    const lv = parseInt(getRowVal(row, "lv", 2), 10);
    const step = parseInt(getRowVal(row, "step", 3), 10);
    const exp = Math.max(0, parseInt(getRowVal(row, "exp", 4), 10) || 0);
    const model = _model_row("TreasureModel.json", tmid);

    const base_out = _resource_value(
      _row_value(model, ["outputResource", "OutputResource"], "")
    );
    if (Object.keys(base_out).length > 0) {
      merge_reward_dict(reward, scale_reward_dict(base_out, cRes.consumed));
    } else if (lv === 0 && step === 0) {
      const q = parseInt(_row_value(model, ["quality"], 3) || 3, 10);
      const goldUnit = Math.max(1000, q * 200);
      merge_reward_dict(
        reward,
        parse_resource_str(`1112,0,${Math.min(9e15, goldUnit * cRes.consumed)}`)
      );
    }

    if (lv > 0 || step > 0 || exp > 0) {
      const id = String(row.id ?? item_id);
      const invRec = getInvestRecord(conn, player_id, "Treasure", id);
      merge_reward_dict(
        reward,
        _treasure_refund(
          tmid,
          lv,
          step,
          model,
          exp,
          _treasure_card_steps(tmid, step, model, invRec)
        )
      );
      if (invRec) {
        for (const [m, n] of Object.entries(invRec.mats || {})) {
          if (n > 0) {
            const matId = parseInt(m, 10);
            merge_reward_dict(reward, {
              Treasure: [{ TreasureModelId: matId, ModelId: matId, Num: n }],
            });
          }
        }
        clearInvestRecord(conn, player_id, "Treasure", id);
      }
    }
  }

  if (consumedTotal > 0 && Object.keys(reward).length === 0) {
    merge_reward_dict(reward, parse_resource_str(`1112,0,${consumedTotal * 1000}`));
  }
  const [merged, grantAvatar] = _grant_merged(conn, player_id, reward, ctx);
  const finalAvatar = mergeAvatars(consumeAvatar, grantAvatar);
  if (Array.isArray(consumeAvatar.TreasureInfo)) {
    finalAvatar.TreasureInfo = [...consumeAvatar.TreasureInfo];
    for (const t of Array.isArray(grantAvatar.TreasureInfo) ? grantAvatar.TreasureInfo : []) {
      mergeAvatarEntity(finalAvatar, "TreasureInfo", t, "Id");
    }
  }
  return ok({ BaseGetGameResourceList: [merged] }, finalAvatar);
}

export function perform_equip_refine(conn, player_id, data, ctx) {
  let ids =
    Array.isArray(data) && data.length > 0 && Array.isArray(data[0])
      ? data[0]
      : Array.isArray(data)
      ? data
      : data && typeof data === "object"
      ? data.IdList || data.ids || data.Id || []
      : [];
  if (!Array.isArray(ids)) {
    ids = [ids];
  }
  const equipped = _equipped_ids(conn, player_id);
  const reward = {};
  const consumeAvatar = {};
  const qtyById = aggregateConsumeQuantities(ids);

  for (const [item_id, reqQty] of qtyById.entries()) {
    if (equipped.has(item_id)) continue;
    const cRes = consumeStackedEntity(conn, player_id, "Equip", item_id, reqQty, { avatar: consumeAvatar });
    if (!cRes.ok || cRes.consumed <= 0 || !cRes.row) {
      if (!cRes.ok && !_get_owned_row(conn, "player_equips", player_id, item_id, ["id"])) {
        emitAvatarEntityDelta(consumeAvatar, "Equip", null, { deletedId: item_id });
      }
      continue;
    }

    const gold = parseInt(getRowVal(cRes.row, "gold", 1) || 0, 10);
    merge_reward_dict(reward, parse_resource_str(`1112,0,${gold + cRes.consumed * 1000}`));
  }

  const [merged, grantAvatar] = _grant_merged(conn, player_id, reward, ctx);
  const finalAvatar = mergeAvatars(consumeAvatar, grantAvatar);
  if (Array.isArray(consumeAvatar.EquipInfo)) {
    finalAvatar.EquipInfo = [...consumeAvatar.EquipInfo];
    for (const e of Array.isArray(grantAvatar.EquipInfo) ? grantAvatar.EquipInfo : []) {
      mergeAvatarEntity(finalAvatar, "EquipInfo", e, "Id");
    }
  }
  return ok({ BaseGetGameResourceList: [merged] }, finalAvatar);
}

export function _rebirth_cost(filename, quality, step, kind) {
  const rows = _load_items(filename);
  if (kind === "hero") {
    const candidates = Array.isArray(rows)
      ? rows
      : rows && typeof rows === "object"
      ? rows.list || []
      : [];
    for (const item of candidates) {
      if (!item || typeof item !== "object") continue;
      const values = Object.values(item);
      const first = values.length > 0 && typeof values[0] === "object" ? values[0] : {};
      if (parseInt(first.quality !== undefined ? first.quality : -1, 10) === quality) {
        const clampedStep = item[String(step)] ? step : Math.min(step, 20);
        const step_row = item[String(clampedStep)] || {};
        if (step_row && typeof step_row === "object") {
          return parseInt(step_row.useDiamond || 0, 10);
        }
      }
    }
    return 0;
  }
  const row =
    rows && typeof rows === "object" ? rows[String(quality)] || {} : {};
  const value =
    row && typeof row === "object" ? row[String(step)] || {} : {};
  return parseInt(value.useDiamond || 0, 10);
}

export function _relation_by_level(filename, level) {
  return _relation_refund(
    filename,
    [
      "outputResource",
      "OutputResource",
      "useResource",
      "UseResource",
      "resource",
      "Resource",
    ],
    level
  );
}

export function _get_owned_row(conn, table, player_id, item_id, fields) {
  const sql = `SELECT ${fields.join(", ")} FROM ${table} WHERE player_id = ? AND id = ?`;
  return conn.execute(sql, [player_id, item_id]).fetchone();
}

export function _parse_skills(model) {
  let skills = _row_value(
    model,
    ["skills", "Skills", "skill", "Skill"],
    []
  );
  if (typeof skills === "string") {
    try {
      skills = JSON.parse(skills);
    } catch (e) {
      skills = [];
    }
  }
  return Array.isArray(skills) ? deepClone(skills) : [];
}

export function get_hero_exp_total(value_lv, lv) {
  const safeLv = Math.max(1, Math.trunc(Number(lv) || 1));
  const valLv = Math.trunc(Number(value_lv) || 3);
  const rows = _cfg_rows("HeroLvRelation.json") || {};
  if (safeLv > 120) {
    const base120 = rows[String(valLv * 1000 + 120)];
    const base119 = rows[String(valLv * 1000 + 119)];
    const exp120 = base120 ? Math.trunc(Number(base120.EXPTotal) || 0) : 6034415;
    const baseDelta =
      base120 && base119
        ? Math.max(10000, exp120 - Math.trunc(Number(base119.EXPTotal) || 0))
        : 200000;
    return Math.min(9000000000000000, exp120 + (safeLv - 120) * baseDelta);
  }
  const exact = rows[String(valLv * 1000 + safeLv)];
  if (exact && exact.EXPTotal !== undefined) {
    return Math.max(0, Math.trunc(Number(exact.EXPTotal) || 0));
  }
  return 0;
}

export function _hero_refund(hmid, lv, step, model) {
  const reward = {};
  if (lv > 1) {
    const value_lv = parseInt(
      _row_value(model, ["valueLv", "ValueLv"], 10) || 10,
      10
    );
    const exp_total = get_hero_exp_total(value_lv, lv);
    if (exp_total > 0) {
      const config = _load_items("HeroConfig.json");
      let gold_r = 10000;
      if (Array.isArray(config) && config.length > 0) {
        gold_r = parseInt(config[0].LVUpUseGoldR || 10000, 10);
      }
      merge_reward_dict(
        reward,
        parse_resource_str(
          `1117,0,${exp_total}||1112,0,${Math.round(
            (exp_total * gold_r) / 10000
          )}`
        )
      );
    }
  }
  if (step > 0) {
    const step_class = parseInt(
      _row_value(
        model,
        ["stepUpClassID", "stepClass", "StepClass"],
        hmid
      ) || hmid,
      10
    );
    const rows = _cfg_rows("HeroStepRelation.json");
    for (let s = 0; s < step; s++) {
      const relation = rows[String(step_class * 1000 + s)] || {};
      merge_reward_dict(
        reward,
        parse_resource_str(relation.upUse || "")
      );
      const use_num = parseInt(relation.useNum || 0, 10);
      if (use_num > 0) {
        merge_reward_dict(reward, {
          Hero: [{ HeroModelId: hmid, ModelId: hmid, Num: use_num }],
        });
      }
    }
  }
  return reward;
}

export function _hero_reborn_refund(conn, player_id, hero_id, hmid, model) {
  if (temp_unlimited_config.is_unlimited()) return {};
  const state = load_feature_state(conn, player_id, "reborn", () => ({}));
  const heroes =
    state && typeof state.heroes === "object" && state.heroes
      ? state.heroes
      : null;
  const key = String(hero_id);
  if (!heroes || !Object.prototype.hasOwnProperty.call(heroes, key)) {
    return {};
  }
  const entry = heroes[key];
  if (!entry || typeof entry !== "object") {
    return {};
  }

  const baseId = resolveHeroRebornClassId(model) * 1000;
  const rawCurId = parseInt(entry.RebornId || 0, 10) || 0;
  const curId = normalizeHeroRebornId(model, rawCurId);
  if (curId < baseId) {
    return {};
  }

  const rbModels = _load_items("RebornLvModel.json") || {};
  const rbSlots = _load_items("RebornSlotRelation.json") || {};
  const getSlotListForId = (rbId) => {
    const raw = rbSlots[String(rbId)] || rbSlots[rbId];
    if (!raw) return [];
    return Array.isArray(raw) ? raw : Object.values(raw);
  };

  const heroMid = parseInt(hmid || 0, 10) || 0;
  const isMainHero =
    parseInt(_row_value(model, ["specialType", "SpecialType"], 0) || 0, 10) ===
    255;
  const reward = {};

  const maxTierEnd = Math.min(curId, baseId + 999);
  for (let t = baseId; t < maxTierEnd; t++) {
    const cfg = rbModels[String(t)] || rbModels[t];
    if (cfg) {
      if (cfg.useStr) {
        merge_reward_dict(reward, parse_resource_str(String(cfg.useStr)));
      }
      const useSame = isMainHero
        ? 0
        : Math.max(0, parseInt(cfg.useSameHeroNum || 0, 10) || 0);
      if (useSame > 0 && heroMid > 0) {
        merge_reward_dict(reward, {
          Hero: [{ HeroModelId: heroMid, ModelId: heroMid, Num: useSame }],
        });
      }
    }
    for (const sc of getSlotListForId(t)) {
      const useMid = parseInt(sc?.useModelID || 0, 10) || 0;
      if (useMid > 0) {
        merge_reward_dict(reward, parse_resource_str(`2701,${useMid},1`));
      }
    }
  }

  const stepInfo = Array.isArray(entry.RebornStepInfo)
    ? entry.RebornStepInfo
    : [];
  if (stepInfo.length > 0 && curId - baseId < 1000) {
    const curSlots = getSlotListForId(curId);
    const seenNums = new Set();
    for (const st of stepInfo) {
      if (parseInt(st?.Status || 0, 10) !== 1) continue;
      const num = parseInt(st?.Num || 0, 10) || 0;
      if (num <= 0 || seenNums.has(num)) continue;
      seenNums.add(num);
      const sc = curSlots.find(
        (x) => (parseInt(x?.num || 0, 10) || 0) === num
      );
      const useMid = parseInt(sc?.useModelID || 0, 10) || 0;
      if (useMid > 0) {
        merge_reward_dict(reward, parse_resource_str(`2701,${useMid},1`));
      }
    }
  }

  return reward;
}

// Xác định các bậc tiến bậc đã trả bằng thẻ (sổ mới + suy luận bậc cũ).
export function _treasure_card_steps(tmid, step, model, invRec) {
  const out = new Set();
  if (!invRec || step <= 0) return out;
  if (Array.isArray(invRec.cardSteps)) {
    for (const s of invRec.cardSteps) {
      if (Number.isInteger(s) && s >= 0 && s < step) out.add(s);
    }
  }
  const quality = parseInt(_row_value(model, ["quality", "Quality"], 0) || 0, 10);
  const typeId = parseInt(_row_value(model, ["typeID", "typeId", "TypeID", "TypeId"], 0) || 0, 10);
  let sameMats = 0;
  if (model && invRec.mats && typeof invRec.mats === "object") {
    for (const [m, n] of Object.entries(invRec.mats)) {
      const cnt = Number(n) || 0;
      if (cnt <= 0) continue;
      const matModel = _model_row("TreasureModel.json", parseInt(m, 10));
      if (!matModel) continue;
      const mq = parseInt(_row_value(matModel, ["quality", "Quality"], 0) || 0, 10);
      const mt = parseInt(_row_value(matModel, ["typeID", "typeId", "TypeID", "TypeId"], 0) || 0, 10);
      if (mq === quality && mt === typeId) sameMats += cnt;
    }
  }
  let budget = sameMats - (Number(invRec.cardMats) || 0);
  if (budget > 0) {
    const value_lv = parseInt(
      _row_value(model, ["valueLv", "valueLV", "ValueLV"], tmid) || tmid,
      10
    );
    const rows = _cfg_rows("TreasureStepRelation.json");
    for (let s = 0; s < step; s++) {
      if (out.has(s)) continue;
      const relation = rows[String(value_lv * 1000 + s)] || {};
      const need = parseInt(relation.upUseBaseCardNum || 0, 10) || 0;
      if (need > 0 && need <= budget) {
        out.add(s);
        budget -= need;
      } else if (need > 0) {
        break;
      }
    }
  }
  return out;
}

export function _treasure_refund(tmid, lv, step, model, spentExp = null, cardSteps = null) {
  const reward = {};
  // Cường hóa Bảo Vật trừ đúng bằng EXP nhận được và cộng dồn vào cột exp, nên hoàn đúng cột exp
  // (trước đây hoàn theo baseExpTotal, cao hơn thực chi ~2 lần vì bỏ qua hệ số expR).
  if (spentExp !== null && Number.isFinite(spentExp)) {
    if (spentExp > 0) merge_reward_dict(reward, parse_resource_str(`1112,0,${Math.trunc(spentExp)}`));
  } else if (lv > 0) {
    const rows = _load_items("TreasureLvRelation.json");
    let relation = null;
    if (Array.isArray(rows) && rows.length > 0) {
      relation = rows.find((item) => item && parseInt(item.LV, 10) === lv) || null;
      if (!relation) {
        // Clamp to highest available LV row when lv > max table entry
        let maxRow = null;
        let maxLv = -1;
        for (const item of rows) {
          const rLv = item ? parseInt(item.LV, 10) : -1;
          if (rLv > maxLv) {
            maxLv = rLv;
            maxRow = item;
          }
        }
        relation = maxRow;
      }
    }
    if (relation) {
      merge_reward_dict(
        reward,
        parse_resource_str(
          `1112,0,${parseInt(relation.baseExpTotal || 0, 10)}`
        )
      );
    }
  }
  if (step > 0) {
    const value_lv = parseInt(
      _row_value(model, ["valueLv", "valueLV", "ValueLV"], tmid) || tmid,
      10
    );
    const rows = _cfg_rows("TreasureStepRelation.json");
    const paidByCard = cardSteps instanceof Set ? cardSteps : null;
    for (let s = 0; s < step; s++) {
      const relation = rows[String(value_lv * 1000 + s)] || {};
      // Không hoàn đá cho bậc đã trả bằng thẻ; không bao giờ sinh thẻ theo công thức.
      if (!paidByCard || !paidByCard.has(s)) {
        merge_reward_dict(
          reward,
          parse_resource_str(relation.upUseBaseSubStr || "")
        );
      }
      merge_reward_dict(
        reward,
        parse_resource_str(relation.upUseExtraStr || "")
      );
    }
  }
  return reward;
}

export function _equip_refund(emid, lv, step) {
  const reward = {};
  const lv_rows = _load_items("EquipLvUpuseRelation.json");
  if (Array.isArray(lv_rows)) {
    for (const item of lv_rows) {
      if (!item || typeof item !== "object") continue;
      const values = Object.values(item);
      const first = values.length > 0 && typeof values[0] === "object" ? values[0] : {};
      const targetColor = parseInt(
        _row_value(_model_row("EquipModel.json", emid), ["colorLV", "ColorLV"], -1) || -1,
        10
      );
      const firstColor = parseInt(
        first.colorLV !== undefined ? first.colorLV : (first.ColorLV !== undefined ? first.ColorLV : -1),
        10
      );
      if (firstColor !== targetColor) {
        continue;
      }
      const safeLv = Math.max(0, lv);
      const total = equipLvCostSum(item, 0, safeLv);
      if (total > 0) {
        merge_reward_dict(reward, parse_resource_str(`1112,0,${total}`));
      }
      break;
    }
  }
  const step_rows = _cfg_rows("EquipStepRelation.json");
  const relation = step_rows[String(emid)] || {};
  let total = 0;
  for (let level = 0; level < step; level++) {
    const levelRow = relation[String(level)] || {};
    total += parseInt(levelRow.stepUpUseNum || 0, 10);
  }
  if (total > 0) {
    merge_reward_dict(reward, parse_resource_str(`1112,0,${total}`));
  }
  return reward;
}

export function perform_hero_rebirth(conn, player_id, data, ctx) {
  const item_id = String(
    Array.isArray(data) && data.length > 0
      ? data[0]
      : data && typeof data === "object"
      ? data.Id || data.id || ""
      : data
  );
  const row = _get_owned_row(conn, "player_heroes", player_id, item_id, [
    "id",
    "hero_model_id",
    "lv",
    "step",
    "warfare_color_lv",
  ]);
  if (!row) {
    return err("Tướng không tồn tại");
  }
  const equipped = _equipped_ids(conn, player_id);
  if (equipped.has(item_id)) {
    return err("Tướng đang ra trận không thể hoàn trả");
  }

  const hmid = parseInt(getRowVal(row, "hero_model_id", 1), 10);
  const lv = parseInt(getRowVal(row, "lv", 2), 10);
  const step = parseInt(getRowVal(row, "step", 3), 10);
  const model = _model_row("HeroModel.json", hmid);
  const quality = parseInt(
    _row_value(model, ["quality", "Quality"], 0) || 0,
    10
  );
  const cost = _rebirth_cost("HeroRebirthRelation.json", quality, step, "hero");

  let avatar = {};
  if (cost > 0) {
    const [success, spent_avatar] = spend_currency(conn, player_id, "diamond", cost);
    if (!success) {
      return err("Không đủ Kim Cương");
    }
    avatar = spent_avatar;
  }

  splitStackForSingleUse(conn, player_id, "Hero", item_id, { avatar, emitTarget: false });

  const hp =
    hmid === 12011005
      ? 5000
      : parseInt(_row_value(model, ["HPBase", "hpBase"], 0) || 0, 10);
  const ap =
    hmid === 12011005
      ? 1200
      : parseInt(_row_value(model, ["APBase", "apBase"], 0) || 0, 10);
  const defense =
    hmid === 12011005
      ? 400
      : parseInt(_row_value(model, ["DEFBase", "defBase"], 0) || 0, 10);
  const skills = _parse_skills(model);

  conn.execute(
    "UPDATE player_heroes SET lv = 1, step = 0, hp = ?, ap = ?, def = ? WHERE id = ? AND player_id = ?",
    [hp, ap, defense, item_id, player_id]
  );

  const reward = _hero_refund(hmid, lv, step, model);
  for (const demonRefund of demon_rebirth_reset(conn, player_id, item_id, hmid)) {
    merge_reward_dict(reward, demonRefund);
  }
  const liantiState = load_feature_state(conn, player_id, "lianti", () => ({}));
  const liantiSpent = liantiState.Spent?.[item_id];
  if (liantiSpent) {
    const liantiRow = conn.execute(
      "UPDATE player_heroes SET lianti_lv = MAX(0, COALESCE(lianti_lv, 0) - ?) WHERE id = ? AND player_id = ? RETURNING lianti_lv",
      [liantiSpent.levels, item_id, player_id]
    ).fetchone();
    liantiState.Levels ??= {};
    liantiState.Levels[item_id] = Number(getRowVal(liantiRow, "lianti_lv", 0, 0));

    if (liantiSpent.gold > 0) {
      merge_reward_dict(reward, parse_resource_str(`1112,0,${liantiSpent.gold}`));
    }
    for (const [modelId, count] of Object.entries(liantiSpent.goods)) {
      merge_reward_dict(reward, parse_resource_str(`1605,${modelId},${count}`));
    }
  }

  const rebornState = load_feature_state(conn, player_id, "reborn", () => ({}));
  const hasRebornEntry = Boolean(
    rebornState &&
      typeof rebornState.heroes === "object" &&
      rebornState.heroes &&
      Object.prototype.hasOwnProperty.call(rebornState.heroes, item_id)
  );
  const rebornBaseId = resolveHeroRebornClassId(model) * 1000;
  const oldRebornId = hasRebornEntry
    ? normalizeHeroRebornId(
        model,
        parseInt(rebornState.heroes[item_id]?.RebornId || 0, 10) || 0
      )
    : 0;
  if (hasRebornEntry) {
    merge_reward_dict(
      reward,
      _hero_reborn_refund(conn, player_id, item_id, hmid, model)
    );
  }

  const [merged, grant_avatar] = _grant_merged(conn, player_id, reward, ctx);
  if (liantiSpent) {
    delete liantiState.Spent[item_id];
    save_feature_state(conn, player_id, "lianti", liantiState);
  }
  const resetRebornStepInfo = Array.from({ length: 4 }, (_, i) => ({
    Num: i + 1,
    Status: 0,
  }));
  if (hasRebornEntry) {
    rebornState.heroes[item_id] = {
      HeroId: item_id,
      RebornId: rebornBaseId,
      RebornStepInfo: resetRebornStepInfo,
    };
    save_feature_state(conn, player_id, "reborn", rebornState);
  }
  const prevHeroInfo = Array.isArray(avatar.HeroInfo) ? [...avatar.HeroInfo] : [];
  mergeAvatarDiff(avatar, grant_avatar);
  if (prevHeroInfo.length > 0) {
    const combined = [...prevHeroInfo];
    for (const h of Array.isArray(grant_avatar.HeroInfo) ? grant_avatar.HeroInfo : []) {
      mergeAvatarEntity({ HeroInfo: combined }, "HeroInfo", h, "Id");
    }
    avatar.HeroInfo = combined;
  }

  const updatedRow = _get_owned_row(conn, "player_heroes", player_id, item_id, ["stack_num", "lianti_lv"]);
  const updated = {
    Id: item_id,
    HeroModelId: hmid,
    Lv: 1,
    Step: 0,
    DemonLv: 0,
    DemonBuff: "",
    LiantiLv: updatedRow ? parseInt(getRowVal(updatedRow, "lianti_lv", 1, 0) || 0, 10) : 0,
    WarfareColorLv: parseInt(getRowVal(row, "warfare_color_lv", 4, 0) || 0, 10),
    RebornId: rebornBaseId,
    RebornStepInfo: resetRebornStepInfo,
    HP: hp,
    AP: ap,
    DEF: defense,
    Num: updatedRow ? normStackNum(getRowVal(updatedRow, "stack_num", 0), 1) : 0,
    skills: skills,
  };
  mergeAvatarEntity(avatar, "HeroInfo", updated, "Id");
  recordRefundLedger(conn, player_id, {
    kind: "hero",
    op: "rebirth",
    entityId: item_id,
    modelId: hmid,
    before: { lv, step, warfareColorLv: updated.WarfareColorLv, rebornId: oldRebornId },
    charged: { diamond: cost },
    refunded: merged,
  });
  return ok({ HeroInfo: updated, BaseGetGameResourceList: [merged] }, avatar);
}

export function perform_treasure_rebirth(conn, player_id, data, ctx) {
  const item_id = String(
    Array.isArray(data) && data.length > 0
      ? data[0]
      : data && typeof data === "object"
      ? data.Id || data.id || ""
      : data
  );
  const row = _get_owned_row(conn, "player_treasures", player_id, item_id, [
    "id",
    "treasure_model_id",
    "lv",
    "step",
    "exp",
  ]);
  if (!row) {
    return err("Bảo vật không tồn tại");
  }

  const tmid = parseInt(getRowVal(row, "treasure_model_id", 1), 10);
  if (isExpTreasureModelId(tmid)) {
    return err("Sách/Ngựa EXP không thể trọng sinh");
  }
  const lv = parseInt(getRowVal(row, "lv", 2), 10);
  const step = parseInt(getRowVal(row, "step", 3), 10);
  const model = _model_row("TreasureModel.json", tmid);
  const quality = parseInt(
    _row_value(model, ["quality", "Quality"], 0) || 0,
    10
  );
  const cost = _rebirth_cost("TreasureRebirthRelation.json", quality, step, "treasure");

  let avatar = {};
  if (cost > 0) {
    const [success, spent_avatar] = spend_currency(conn, player_id, "diamond", cost);
    if (!success) {
      return err("Không đủ Kim Cương");
    }
    avatar = spent_avatar;
  }

  splitStackForSingleUse(conn, player_id, "Treasure", item_id, { avatar, emitTarget: false });

  conn.execute(
    "UPDATE player_treasures SET lv = 0, step = 0, exp = 0 WHERE id = ? AND player_id = ?",
    [item_id, player_id]
  );

  // Có sổ đầu tư: trả đúng các bảo vật nguyên liệu đã tiêu hao (kể cả bản ghi cũ).
  const invRec = getInvestRecord(conn, player_id, "Treasure", item_id);
  const matList = invRec ? Object.entries(invRec.mats || {}).filter(([, n]) => n > 0) : [];
  const exp = Math.max(0, parseInt(getRowVal(row, "exp", 4), 10) || 0);
  const reward = _treasure_refund(
    tmid,
    lv,
    step,
    model,
    exp,
    _treasure_card_steps(tmid, step, model, invRec)
  );
  let covered = 0;
  for (const [m, n] of matList) {
    const matId = parseInt(m, 10);
    merge_reward_dict(reward, { Treasure: [{ TreasureModelId: matId, ModelId: matId, Num: n }] });
    const matModel = _model_row("TreasureModel.json", matId);
    const baseExp = matModel
      ? parseInt(_row_value(matModel, ["baseExp", "BaseExp", "baseEXP", "BaseEXP"], 0) || 0, 10) || 0
      : 0;
    covered += n * baseExp;
  }
  const maxLv = parseInt(_row_value(model, ["maxLV", "maxLv", "MaxLV", "MaxLv"], 0) || 0, 10);
  const typeId = parseInt(_row_value(model, ["typeID", "typeId", "TypeID", "TypeId"], 0) || 0, 10);
  const fodderIds =
    typeId === 1401 ? [14011304, 14010803] :
    typeId === 1402 ? [14021304, 14020803] :
    null;
  const remainingExp = Math.max(0, exp - covered);
  if (maxLv > 0 && fodderIds && remainingExp >= 10000) {
    const big = Math.floor(remainingExp / 40000);
    const small = Math.floor((remainingExp % 40000) / 10000);
    if (big > 0) {
      merge_reward_dict(reward, { Treasure: [{ TreasureModelId: fodderIds[0], ModelId: fodderIds[0], Num: big }] });
    }
    if (small > 0) {
      merge_reward_dict(reward, { Treasure: [{ TreasureModelId: fodderIds[1], ModelId: fodderIds[1], Num: small }] });
    }
  }
  if (invRec) clearInvestRecord(conn, player_id, "Treasure", item_id);
  const [merged, grant_avatar] = _grant_merged(conn, player_id, reward, ctx);
  const prevTrInfo = Array.isArray(avatar.TreasureInfo) ? [...avatar.TreasureInfo] : [];
  mergeAvatarDiff(avatar, grant_avatar);
  if (prevTrInfo.length > 0) {
    const combined = [...prevTrInfo];
    for (const t of Array.isArray(grant_avatar.TreasureInfo) ? grant_avatar.TreasureInfo : []) {
      mergeAvatarEntity({ TreasureInfo: combined }, "TreasureInfo", t, "Id");
    }
    avatar.TreasureInfo = combined;
  }

  const updatedRow = _get_owned_row(conn, "player_treasures", player_id, item_id, ["stack_num"]);
  const updated = {
    Id: item_id,
    TreasureModelId: tmid,
    Lv: 0,
    Step: 0,
    EXP: 0,
    Num: updatedRow ? normStackNum(getRowVal(updatedRow, "stack_num", 0), 1) : 0,
  };
  mergeAvatarEntity(avatar, "TreasureInfo", updated, "Id");
  recordRefundLedger(conn, player_id, {
    kind: "treasure",
    op: "rebirth",
    entityId: item_id,
    modelId: tmid,
    before: { lv, step, exp: parseInt(getRowVal(row, "exp", 4, 0) || 0, 10) },
    charged: { diamond: cost },
    refunded: merged,
  });
  return ok({ TreasureInfo: updated, BaseGetGameResourceList: [merged] }, avatar);
}

export function perform_equip_rebirth(conn, player_id, data, ctx) {
  const item_id = String(
    Array.isArray(data) && data.length > 0
      ? data[0]
      : data && typeof data === "object"
      ? data.Id || data.id || ""
      : data
  );
  const row = _get_owned_row(conn, "player_equips", player_id, item_id, [
    "id",
    "equip_model_id",
    "lv",
    "step",
    "gold",
    "ap_extra",
    "hp_extra",
    "def_extra",
  ]);
  if (!row) {
    return err("Trang bị không tồn tại");
  }

  const emid = parseInt(getRowVal(row, "equip_model_id", 1), 10);
  const lv = parseInt(getRowVal(row, "lv", 2), 10);
  const step = parseInt(getRowVal(row, "step", 3), 10);
  const model = _model_row("EquipModel.json", emid);
  const quality = parseInt(
    _row_value(model, ["quality", "Quality"], 0) || 0,
    10
  );
  const cost = _rebirth_cost("EquipRebirthRelation.json", quality, step, "equip");

  let avatar = {};
  if (cost > 0) {
    const [success, spent_avatar] = spend_currency(conn, player_id, "diamond", cost);
    if (!success) {
      return err("Không đủ Kim Cương");
    }
    avatar = spent_avatar;
  }

  splitStackForSingleUse(conn, player_id, "Equip", item_id, { avatar, emitTarget: false });

  conn.execute(
    "UPDATE player_equips SET lv = 0, step = 0, gold = 0 WHERE id = ? AND player_id = ?",
    [item_id, player_id]
  );

  const reward = _equip_refund(emid, lv, step);
  let restored_emid = emid;
  let merge_entries = [];
  try {
    const merge_log = load_feature_state(conn, player_id, "equip_merge_log", () => ({}));
    const entries = merge_log[item_id];
    if (Array.isArray(entries) && entries.length > 0) {
      delete merge_log[item_id];
      save_feature_state(conn, player_id, "equip_merge_log", merge_log);
      merge_entries = entries;
    }
  } catch {
    // Lỗi lịch sử không chặn hoàn trả cấp và bậc.
  }

  if (merge_entries.length > 0) {
    const total_gold = merge_entries.reduce((sum, entry) => sum + entry.gold, 0);
    if (total_gold > 0) {
      merge_reward_dict(reward, parse_resource_str(`1112,0,${total_gold}`));
    }
    for (const { mat } of merge_entries) {
      if (mat) {
        (reward.Equip ??= []).push({ EquipModelId: mat.model, ModelId: mat.model, Num: 1 });
      }
    }
    restored_emid = merge_entries[0].from;
    conn.execute(
      "UPDATE player_equips SET equip_model_id = ? WHERE id = ? AND player_id = ?",
      [restored_emid, item_id, player_id]
    );
  }

  let stepMaterials = 0;
  let loggedSteps = 0;
  try {
    const step_log = load_feature_state(conn, player_id, "equip_step_log", () => ({}));
    const entries = step_log[item_id];
    if (Array.isArray(entries) && entries.length > 0) {
      const materials = [];
      let entrySteps = 0;
      for (const entry of entries) {
        entrySteps += entry?.steps || 0;
        for (const { model, count } of entry?.mats || []) {
          materials.push({ EquipModelId: model, ModelId: model, Num: count });
        }
      }
      delete step_log[item_id];
      save_feature_state(conn, player_id, "equip_step_log", step_log);

      // Vàng của nguyên liệu đã được trả lúc tiến bậc.
      (reward.Equip ??= []).push(...materials);
      stepMaterials = materials.length;
      loggedSteps = entrySteps;
    }
  } catch {
    // Lỗi lịch sử không chặn hoàn trả cấp và bậc.
  }

  const missing = Math.max(0, step - loggedSteps);
  const isUnlimited =
    typeof temp_unlimited_config !== "undefined" &&
    typeof temp_unlimited_config?.is_unlimited === "function" &&
    temp_unlimited_config.is_unlimited();
  if (missing > 0 && !isUnlimited) {
    (reward.Equip ??= []).push({ EquipModelId: emid, ModelId: emid, Num: missing });
    stepMaterials += missing;
  }

  const [merged, grant_avatar] = _grant_merged(conn, player_id, reward, ctx);
  const prevEqInfo = Array.isArray(avatar.EquipInfo) ? [...avatar.EquipInfo] : [];
  mergeAvatarDiff(avatar, grant_avatar);
  if (prevEqInfo.length > 0) {
    const combined = [...prevEqInfo];
    for (const e of Array.isArray(grant_avatar.EquipInfo) ? grant_avatar.EquipInfo : []) {
      mergeAvatarEntity({ EquipInfo: combined }, "EquipInfo", e, "Id");
    }
    avatar.EquipInfo = combined;
  }

  const updatedRow = _get_owned_row(conn, "player_equips", player_id, item_id, ["stack_num"]);
  const updated = {
    Id: item_id,
    EquipModelId: restored_emid,
    Lv: 0,
    Step: 0,
    Gold: 0,
    APExtra: parseInt(getRowVal(row, "ap_extra", 5, 0) || 0, 10),
    HPExtra: parseInt(getRowVal(row, "hp_extra", 6, 0) || 0, 10),
    DEFExtra: parseInt(getRowVal(row, "def_extra", 7, 0) || 0, 10),
    Num: updatedRow ? normStackNum(getRowVal(updatedRow, "stack_num", 0), 1) : 0,
  };
  mergeAvatarEntity(avatar, "EquipInfo", updated, "Id");
  recordRefundLedger(conn, player_id, {
    kind: "equip",
    op: "rebirth",
    entityId: item_id,
    modelId: emid,
    before: { lv, step },
    charged: { diamond: cost },
    refunded: merged,
    restoredModel: restored_emid,
    stepMaterials,
  });
  return ok({ EquipInfo: updated, BaseGetGameResourceList: [merged] }, avatar);
}

export function perform_pet_rebirth(conn, player_id, data, ctx) {
  const state = load_feature_state(conn, player_id, "pet", () => ({}));
  const pet_id = String(
    Array.isArray(data) && data.length > 0
      ? data[0]
      : data && typeof data === "object"
      ? data.Id || data.id || ""
      : data
  );
  const pets = state.Pets || state.pets || [];
  state.Pets = pets;
  const pet = pets.find(
    (item) => String(item.Id !== undefined ? item.Id : item.id || "") === pet_id
  );
  if (!pet) {
    return err("Linh thú không tồn tại");
  }

  const lv = parseInt(pet.Lv !== undefined ? pet.Lv : pet.lv || 1, 10);
  const step = parseInt(pet.Step !== undefined ? pet.Step : pet.step || 0, 10);
  const before = { lv, step, inheritNum: Number(pet.InheritNum ?? 0) };
  const reward = {};

  if (lv > 1) {
    const clampedLv = Math.min(lv, 100);
    const lvRefund = _relation_by_level("PetLvRelation.json", clampedLv);
    merge_reward_dict(reward, lvRefund);
    // Support v600 PetLvRelation.json schema ({ LV, baseExpTotal }) with Lv > max clamping
    try {
      const petLvItems = _load_items("PetLvRelation.json");
      let row = null;
      if (Array.isArray(petLvItems) && petLvItems.length > 0) {
        row = petLvItems.find((r) => r && !Array.isArray(r) && Number(r.LV ?? r.lv ?? r.petLv) === lv)
          || petLvItems[Math.min(lv, petLvItems.length) - 1]
          || petLvItems[petLvItems.length - 1];
      } else if (petLvItems && typeof petLvItems === "object") {
        const keys = Object.keys(petLvItems).map((k) => parseInt(k, 10)).filter(Number.isFinite);
        const maxK = keys.length > 0 ? Math.max(...keys) : 100;
        const effLv = Math.min(lv, maxK);
        row = petLvItems[String(effLv)] || petLvItems[effLv] || null;
      }
      if (row && typeof row === "object" && !Array.isArray(row)) {
        const baseExp = parseInt(row.baseExpTotal ?? row.EXPTotal ?? 0, 10) || 0;
        if (baseExp > 0) {
          merge_reward_dict(reward, {
            PlayerAttr: [{ ResourceTypeSub: 2403, ModelId: 0, Num: baseExp }],
          });
        }
      }
    } catch {
      // ignore fallback errors
    }
  }
  if (step > 0) {
    try {
      merge_reward_dict(reward, _relation_by_level("PetStepRelation.json", step));
    } catch {
      // PetStepRelation table is optional in v600 configs
    }
  }

  // Trùng sinh xóa Thiên Phú: hoàn đúng Nội Đan + vàng đã tiêu khi kích hoạt (như Tẩy Thiên Phú).
  if (petHooks.talentRefund && Array.isArray(pet.TalentInfoList) && pet.TalentInfoList.length > 0) {
    try {
      const talentStr = petHooks.talentRefund(pet.TalentInfoList, pet.ModelId);
      if (talentStr) merge_reward_dict(reward, parse_resource_str(talentStr));
    } catch {
      // Lỗi tính hoàn Thiên Phú không chặn trùng sinh.
    }
  }

  // Hoàn trả sách kỹ năng bị động trước khi reset pet.
  for (const [bookId, n] of Object.entries(petSkillBooksOf(pet))) {
    merge_reward_dict(reward, {
      Goods: [{ ResourceTypeSub: 1614, GoodsModelId: Number(bookId), ModelId: Number(bookId), Num: n, Count: n }],
    });
  }

  const splitAvatar = {};
  splitStackForSingleUse(conn, player_id, "Pet", pet_id, {
    stateObj: state,
    autoSave: false,
    avatar: splitAvatar,
    emitTarget: false,
  });

  pet.Lv = 1;
  pet.Step = 0;
  pet.InheritNum = 0;
  pet.Num = 1;
  pet.SkillSlots = [];
  if (Array.isArray(pet.TalentInfoList)) {
    pet.Layer = 0;
    pet.CanUseTalNum = 0;
    pet.TotalNum = 0;
    pet.BuffId = 0;
    pet.TalentInfoList = [];
  }
  delete pet.lv;
  delete pet.step;
  save_feature_state(conn, player_id, "pet", state);

  const [merged, grantAvatar] = _grant_merged(conn, player_id, reward, ctx);
  const avatar = mergeAvatars(splitAvatar, grantAvatar);
  mergeAvatarEntity(avatar, "ModPet", pet, "Id");
  recordRefundLedger(conn, player_id, {
    kind: "pet",
    op: "rebirth",
    entityId: pet_id,
    modelId: Number(pet.PetModelId ?? pet.ModelId ?? 0),
    before,
    charged: { diamond: 0 },
    refunded: merged,
  });

  return ok({ PetInfo: pet, BaseGetGameResourceList: [merged] }, avatar);
}

export function build_mystery_shop_stock(tier, level, revision = 0) {
  const shop_type = tier === "normal" ? 0 : 1;
  const config = _load_items("MysteryshopConfig.json");
  const fixed_rows = _load_items("MysteryshopFixedRelation.json") || [];
  const odds_rows =
    _load_items(
      shop_type === 0
        ? "MysteryshopOddsPseudoRelation.json"
        : "MysteryshopVipOddsRelation.json"
    ) || [];

  const seed = (revision + 1) * 10007 + shop_type * 997 + parseInt(level, 10) * 13;
  const rng = new SeededRandom(seed);

  function resource_values(value) {
    if (typeof value === "string") {
      const parts = value
        .split(",")
        .slice(0, 3)
        .map((x) => parseInt(x.trim(), 10) || 0);
      while (parts.length < 3) parts.push(0);
      return [parts[0], parts[1], parts[2]];
    }
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return [
        parseInt(
          _row_value(
            value,
            ["ResourceTypeSub", "resourceTypeSub", "type"],
            0
          ) || 0,
          10
        ),
        parseInt(
          _row_value(
            value,
            ["GoodsModelId", "GoodsModelID", "modelId", "ModelId"],
            0
          ) || 0,
          10
        ),
        parseInt(
          _row_value(value, ["Num", "num", "Count", "count"], 0) || 0,
          10
        ),
      ];
    }
    if (Array.isArray(value)) {
      const values = [...value, 0, 0, 0];
      return [
        parseInt(values[0] || 0, 10),
        parseInt(values[1] || 0, 10),
        parseInt(values[2] || 0, 10),
      ];
    }
    return [0, 0, 0];
  }

  function slot(row) {
    const sell = _row_value(row, [
      "outResource",
      "OutResource",
      "sellResource",
      "SellResource",
    ]);
    const buy = _row_value(row, [
      "useResource",
      "UseResource",
      "buyResource",
      "BuyResource",
    ]);
    const [s_t, s_m, s_n] = resource_values(sell);
    const [b_t, b_m, b_n] = resource_values(buy);
    return [s_t, s_m, s_n, b_t, b_m, b_n];
  }

  const selected = [];
  const seen = new Set();
  const fixedList = Array.isArray(fixed_rows)
    ? fixed_rows
    : Object.values(fixed_rows);

  // Giữ vị trí đầu tiên của mỗi nhóm và chọn dòng đủ điều kiện có needLv cao nhất, ưu tiên dòng sau khi bằng nhau.
  const fixedByKey = new Map();
  for (const row of fixedList) {
    const needLv = parseInt(row.needLv || 1, 10);
    if (
      needLv <= parseInt(level, 10) &&
      parseInt(row.shopType || 0, 10) === shop_type
    ) {
      const values = slot(row);
      const key = `${values[0]}_${values[1]}_${values[3]}_${values[4]}`;
      const previous = fixedByKey.get(key);
      if (!previous || needLv >= previous.needLv) {
        fixedByKey.set(key, { needLv, values });
      }
      seen.add(key);
    }
  }
  for (const { values } of fixedByKey.values()) {
    selected.push(values);
  }

  const eligible = [];
  const oddsList = Array.isArray(odds_rows)
    ? odds_rows
    : Object.values(odds_rows);

  for (const row of oddsList) {
    if (parseInt(row.shopType !== undefined ? row.shopType : shop_type, 10) !== shop_type) {
      continue;
    }
    const values = slot(row);
    const key = `${values[0]}_${values[1]}_${values[3]}_${values[4]}`;
    if (seen.has(key)) continue;
    const weight = parseFloat(
      _row_value(row, ["odds", "weight", "Odds", "Weight"], 0) || 0
    );
    if (weight > 0) {
      eligible.push({ values, key, weight });
    }
  }

  while (selected.length < 8 && eligible.length > 0) {
    const total_weight = eligible.reduce((acc, item) => acc + item.weight, 0);
    let pick = rng.random() * total_weight;
    let chosen_index = eligible.length - 1;
    for (let index = 0; index < eligible.length; index++) {
      pick -= eligible[index].weight;
      if (pick < 0) {
        chosen_index = index;
        break;
      }
    }
    const item = eligible.splice(chosen_index, 1)[0];
    selected.push(item.values);
    seen.add(item.key);
  }

  const result = [];
  const top8 = selected.slice(0, 8);
  for (let idx = 0; idx < top8.length; idx++) {
    const [s_t, s_m, s_n, b_t, b_m, b_n] = top8[idx];
    result.push({
      Id: revision * 1000 + idx + 1,
      SellResourceTypeSub: s_t,
      SellGoodsModelId: s_m,
      SellNum: s_n,
      BuyResourceTypeSub: b_t,
      BuyGoodsModelId: b_m,
      BuyNum: b_n,
      BuyCount: 0,
      IsSell: 0,
    });
  }
  return result;
}

let _goodsOutputIndexCache = null;

function _getGoodsOutputRowsByOdds(odds_code, fallbackModelId = 0) {
  const output_rows = _load_items("GoodsOutputRelation.json");
  if (!output_rows) return [];
  if (!Array.isArray(output_rows) && typeof output_rows === "object") {
    const rows =
      output_rows[String(odds_code)] ||
      (fallbackModelId ? output_rows[String(fallbackModelId)] : null) ||
      [];
    return Array.isArray(rows) ? rows : [rows];
  }
  if (Array.isArray(output_rows)) {
    if (!_goodsOutputIndexCache) {
      _goodsOutputIndexCache = new Map();
      for (const row of output_rows) {
        const code = parseInt(row.goodsOutputOddsCode || row.oddsCode || 0, 10);
        if (!code) continue;
        let bucket = _goodsOutputIndexCache.get(code);
        if (!bucket) {
          bucket = [];
          _goodsOutputIndexCache.set(code, bucket);
        }
        bucket.push(row);
      }
    }
    return (
      _goodsOutputIndexCache.get(odds_code) ||
      (fallbackModelId ? _goodsOutputIndexCache.get(fallbackModelId) : null) ||
      []
    );
  }
  return [];
}

/** Deterministic worst-case non-stackable entities possible from 1 use (prevents random-drop 99,999 opens losing chests). */
export function get_goods_max_nonstackable_per_use(model_id, countFn) {
  const goods_models = _load_items("GoodsModel.json");
  const goods = goods_models[String(model_id)] || goods_models[model_id] || {};
  const output_type = parseInt(goods.outputTypeID || 0, 10);
  const output_model = parseInt(goods.outputModelID || 0, 10);
  const output_num = parseInt(goods.outputNum || 0, 10);
  if (output_type > 0 && output_num > 0) {
    return countFn(parse_resource_str(`${output_type},${output_model},${output_num}`));
  }
  const odds_code = parseInt(goods.goodsOutputOddsCode || 0, 10);
  if (odds_code > 0) {
    const matching = _getGoodsOutputRowsByOdds(odds_code);
    let fixedSum = 0;
    let maxOddsSingle = 0;
    for (const row of matching) {
      const qty = parseInt(row.outputNum || 0, 10);
      if (qty <= 0) continue;
      const rObj = parse_resource_str(`${row.outputTypeID || 0},${row.outputModelID || 0},${qty}`);
      const cnt = countFn(rObj);
      if (cnt <= 0) continue;
      const omin = parseInt(row.oddsMin || 0, 10);
      const omax = parseInt(row.oddsMax || 0, 10);
      if (omin === 0 && omax === 0) fixedSum += cnt;
      else if (cnt > maxOddsSingle) maxOddsSingle = cnt;
    }
    return fixedSum + maxOddsSingle;
  }
  return 0;
}

export function resolve_goods_use_rewards(model_id, count) {
  const goods_models = _load_items("GoodsModel.json");
  const strModelId = String(model_id);
  const goods = goods_models[strModelId] || goods_models[model_id] || {};
  const output_type = parseInt(goods.outputTypeID || 0, 10);
  const output_model = parseInt(goods.outputModelID || 0, 10);
  const output_num = parseInt(goods.outputNum || 0, 10);
  const type_id = parseInt(goods.typeID || Math.floor(Number(model_id) / 10000), 10);
  const max_num = parseInt(goods.maxNum || 0, 10);

  if (output_type > 0 && output_num > 0) {
    const isDebrisCompound =
      [1501, 1502, 1505, 1506, 1507, 1508, 1607].includes(type_id) &&
      max_num > 1 &&
      max_num < 9999;
    const units = isDebrisCompound ? Math.max(1, Math.floor(safeRewardInt(count) / max_num)) : safeRewardInt(count);
    return parse_resource_str(
      `${output_type},${output_model},${safeMulReward(output_num, units)}`
    );
  }

  const odds_code = parseInt(goods.goodsOutputOddsCode || 0, 10);
  if (odds_code > 0) {
    const matching = _getGoodsOutputRowsByOdds(odds_code);

    let rewards = {};
    const totalCount = safeRewardInt(count);
    if (totalCount <= 0 || matching.length === 0) return rewards;

    // Partition matching rows ONCE (O(M)) instead of repeating inside the loop
    const fixed_rows = [];
    const odds_rows_for_box = [];
    let max_odds = 0;
    for (const row of matching) {
      const odds_min = parseInt(row.oddsMin || 0, 10);
      const odds_max = parseInt(row.oddsMax || 0, 10);
      if (odds_max > max_odds) max_odds = odds_max;
      if (odds_min === 0 && odds_max === 0) {
        fixed_rows.push(row);
      } else {
        const w = Math.max(1, odds_max - odds_min + 1);
        odds_rows_for_box.push({ row, weight: w });
      }
    }

    // O(1) exact multiplication for fixed drops (supports 10^14+ instantaneously)
    for (const row of fixed_rows) {
      const qty = safeMulReward(row.outputNum || 0, totalCount);
      if (qty > 0) {
        rewards = merge_reward_dict(
          rewards,
          parse_resource_str(`${row.outputTypeID || 0},${row.outputModelID || 0},${qty}`)
        );
      }
    }

    // O(K) multinomial sampling for weighted drops (supports 10^14+ in <0.05ms!)
    if (odds_rows_for_box.length > 0) {
      let coveredW = 0;
      const weights = odds_rows_for_box.map((item) => {
        coveredW += item.weight;
        return item.weight;
      });
      const denom = Math.max(max_odds || 10000, coveredW);
      const missW = Math.max(0, denom - coveredW);
      if (missW > 0) weights.push(missW);

      const draws = sampleMultinomialCounts(weights, totalCount);
      for (let i = 0; i < odds_rows_for_box.length; i++) {
        const hits = draws[i];
        if (hits <= 0) continue;
        const chosen = odds_rows_for_box[i].row;
        const qty = safeMulReward(chosen.outputNum || 0, hits);
        if (qty > 0) {
          rewards = merge_reward_dict(
            rewards,
            parse_resource_str(`${chosen.outputTypeID || 0},${chosen.outputModelID || 0},${qty}`)
          );
        }
      }
    }
    return rewards;
  }

  const safeCnt = safeRewardInt(count);
  let rewards = parse_resource_str(`1112,0,${safeMulReward(1000, safeCnt)}`);
  rewards = merge_reward_dict(
    rewards,
    parse_resource_str(`1117,0,${safeMulReward(200, safeCnt)}`)
  );
  if (model_id === 16030006) {
    rewards = merge_reward_dict(
      rewards,
      parse_resource_str(`1102,0,${safeMulReward(25, safeCnt)}`)
    );
  } else if (model_id === 16030008) {
    rewards = merge_reward_dict(
      rewards,
      parse_resource_str(`1103,0,${safeMulReward(10, safeCnt)}`)
    );
  }
  return rewards;
}

export function resolve_choice_box_reward(box_model_id, selected_model_id, count = 1) {
  const goods_models = _load_items("GoodsModel.json");
  const box = goods_models[String(box_model_id)] || goods_models[box_model_id] || {};
  const odds_code = parseInt(box.goodsOutputOddsCode || box_model_id || 0, 10);
  const selId = parseInt(selected_model_id || 0, 10);
  const cnt = Math.max(1, safeRewardInt(count || 1));

  const matching = _getGoodsOutputRowsByOdds(odds_code, parseInt(box_model_id || 0, 10));

  let chosen = null;
  if (selId > 0 && matching.length > 0) {
    chosen =
      matching.find((r) => parseInt(r.outputModelID || 0, 10) === selId) ||
      matching.find((r) => parseInt(r.ID || 0, 10) === selId) ||
      null;
  }
  if (!chosen && matching.length > 0) {
    chosen = matching[0];
  }

  if (chosen) {
    const outType = parseInt(chosen.outputTypeID || 0, 10);
    const outModel = parseInt(chosen.outputModelID || selId || 0, 10);
    const outNum = Math.max(1, parseInt(chosen.outputNum || 1, 10));
    if (outType > 0) {
      return parse_resource_str(`${outType},${outModel},${safeMulReward(outNum, cnt)}`);
    }
  }

  if (selId > 0) {
    const inferredType = Math.floor(selId / 10000);
    if (inferredType >= 1100) {
      return parse_resource_str(`${inferredType},${selId},${cnt}`);
    }
  }
  return parse_resource_str(`1112,0,${safeMulReward(10000, cnt)}`);
}

export function roll_explore_rewards(player_lv, runs) {
  const base_rows = _load_items("ExploreBaseAwardsRelation.json") || [];
  const reward_models = _load_items("ExploreRewardModel.json") || [];
  const drop_text_rows = _load_items("ExploreDropTextRelation.json") || [];

  const lv = Math.max(1, Math.min(120, parseInt(player_lv, 10)));
  const baseList = Array.isArray(base_rows)
    ? base_rows
    : Object.values(base_rows);
  const base =
    baseList.find((row) => parseInt(row.playerLV || 0, 10) === lv) || {};

  const drop_gold = parseInt(base.dropGold || 0, 10);
  const drop_exp = parseInt(base.dropExp || 0, 10);
  let drop_hero_exp = parseInt(base.dropHeroExp || 0, 10);
  if (drop_hero_exp <= 0) {
    drop_hero_exp = Math.max(100, lv * 25);
  }

  let merged_reward = {};
  let total_gold = 0;
  let total_hexp = 0;
  let total_exp = 0;
  let last_reward_model_id = 0;
  let last_drop_text_id = 0;

  const rewardModelList = Array.isArray(reward_models)
    ? reward_models
    : Object.values(reward_models);
  const dropTextList = Array.isArray(drop_text_rows)
    ? drop_text_rows
    : Object.values(drop_text_rows);

  const loopRuns = safeRewardInt(runs);
  if (loopRuns <= 0) {
    return [merged_reward, 0, 0, 0, 0, 0];
  }

  // O(K) multinomial aggregation across explore tiers (instant even for runs = 10^14!)
  const weights = [];
  let coveredW = 0;
  for (const row of rewardModelList) {
    const lo = parseInt(row.oddsMin || 0, 10);
    const hi = parseInt(row.oddsMax || 0, 10);
    const w = hi >= lo && hi > 0 ? hi - lo + 1 : 0;
    weights.push(w);
    coveredW += w;
  }
  const missW = Math.max(0, 10000 - coveredW);
  if (missW > 0) weights.push(missW);

  const draws = sampleMultinomialCounts(weights, loopRuns);
  let totalMult = 0;
  let bonusHits = 0;

  for (let i = 0; i < rewardModelList.length; i++) {
    const hits = draws[i];
    if (hits <= 0) continue;
    const chosen = rewardModelList[i];
    const rowId = parseInt(
      chosen.ID !== undefined ? chosen.ID : chosen.Id !== undefined ? chosen.Id : chosen.id || 0,
      10
    );
    last_reward_model_id = rowId;
    const multiple = Math.max(1, parseInt(chosen.bonusMultiple || 1, 10));
    totalMult = Math.min(MAX_SAFE_REWARD, totalMult + safeMulReward(multiple, hits));
    const reward_id = parseInt(
      chosen.rewardId !== undefined
        ? chosen.rewardId
        : chosen.RewardId !== undefined
        ? chosen.RewardId
        : rowId,
      10
    );
    if (reward_id === 2) {
      bonusHits = Math.min(MAX_SAFE_REWARD, bonusHits + hits);
    }
  }
  if (missW > 0 && draws[rewardModelList.length] > 0) {
    totalMult = Math.min(MAX_SAFE_REWARD, totalMult + draws[rewardModelList.length]);
  }

  total_gold = safeMulReward(drop_gold, totalMult);
  total_exp = safeMulReward(drop_exp, totalMult);
  total_hexp = safeMulReward(drop_hero_exp, totalMult);

  if (total_gold > 0) merged_reward = merge_reward_dict(merged_reward, parse_resource_str(`1112,0,${total_gold}`));
  if (total_exp > 0) merged_reward = merge_reward_dict(merged_reward, parse_resource_str(`1101,0,${total_exp}`));
  if (total_hexp > 0) merged_reward = merge_reward_dict(merged_reward, parse_resource_str(`1117,0,${total_hexp}`));

  if (bonusHits > 0) {
    const bDraws = sampleMultinomialCounts([1, 1, 1], bonusHits);
    if (bDraws[0] > 0) merged_reward = merge_reward_dict(merged_reward, parse_resource_str(`1605,16050001,${bDraws[0]}`));
    if (bDraws[1] > 0) merged_reward = merge_reward_dict(merged_reward, parse_resource_str(`1605,16050002,${bDraws[1]}`));
    if (bDraws[2] > 0) merged_reward = merge_reward_dict(merged_reward, parse_resource_str(`1111,0,${safeMulReward(10, bDraws[2])}`));
  }

  if (dropTextList.length > 0) {
    const selected_text = randChoice(dropTextList);
    last_drop_text_id = parseInt(
      selected_text.ID !== undefined
        ? selected_text.ID
        : selected_text.Id !== undefined
        ? selected_text.Id
        : selected_text.id || 1,
      10
    );
  }

  return [
    merged_reward,
    last_reward_model_id,
    last_drop_text_id,
    total_gold,
    total_hexp,
    total_exp,
  ];
}

export function roll_call_equip(count, pity_count) {
  const odds_rows = _load_items("CallequipOutoddsBRelation.json") || [];
  const config_rows = _load_items("CallequipConfig.json") || [];
  const config = Array.isArray(config_rows)
    ? config_rows[0] || {}
    : config_rows;
  const sure_interval = parseInt(config.sureOutLvFourInterval || 9, 10);
  const equip_model_ids = [];
  let current_pity = parseInt(pity_count, 10);

  const oddsList = Array.isArray(odds_rows)
    ? odds_rows
    : Object.values(odds_rows);
  if (oddsList.length === 0) return [[], current_pity];

  // Precompute pools & weights ONCE (eliminates O(count * M) inner filter/map)
  const pityEligible = oddsList.filter((row) => parseInt(row.colorLV || 0, 10) >= 4);
  const pityWeights = pityEligible.map((item) => Math.max(1, parseFloat(item.odds || 0)));
  const allWeights = oddsList.map((item) => Math.max(1, parseFloat(item.odds || 0)));
  const loopCount = Math.min(200, Math.max(0, parseInt(count, 10) || 0));

  for (let i = 0; i < loopCount; i++) {
    if (current_pity <= 0) {
      if (pityEligible.length === 0) {
        return [[], current_pity];
      }
      const row = weightedChoice(pityEligible, pityWeights);
      equip_model_ids.push(parseInt(row.modelID || 0, 10));
      current_pity = sure_interval;
      continue;
    }

    const row = weightedChoice(oddsList, allWeights);
    equip_model_ids.push(parseInt(row.modelID || 0, 10));
    current_pity -= 1;
  }

  return [equip_model_ids, current_pity];
}
