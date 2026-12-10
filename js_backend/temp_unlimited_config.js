import { getEnvVar, loadItems, uuid4 } from "./runtime_env.js";
import { nextSeqId } from "./seq_id.js";
import * as admin_engine from "./admin_engine.js";
import * as mp from "./multiplayer_store.js";

export const UNLIMITED_MODE = getEnvVar("INU_UNLIMITED_MODE", "0") !== "0";
export const RED_HERO_RECRUIT_ENABLED = getEnvVar("INU_RED_RECRUIT", "1") !== "0";

export const UNLIMITED_CURRENCY = 999_999_999;
export const UNLIMITED_STAMINA = 99_999;
export const UNLIMITED_ITEM_FLOOR = 99_999;
export const UNLIMITED_BAG_SIZE = 999_999_999;

export const STARTER_UNLIMITED_GOODS = Object.freeze([
  16050003,
  16050001,
  16050002,
  16050004,
  16050010,
  16050016,
  16050020,
  16050062, // Huy Chương Xếp Hạng (CrossServerShop)
  16050065,
  16050072, // Thẻ Chuyển Sinh NVC
  16050090,
  16050107, // Đá Yêu Khí (Yêu Hóa)
  16050108, // Đá Tinh Phách Cam (Tăng Phẩm Thần Khí)
  16050109, // Đá Tinh Phách Hồng (Tăng Phẩm Thần Khí)
  16050110, // Đá Tinh Phách Đỏ (Tăng Phẩm Thần Khí)
  16050111, // Đá Tinh Phách Màu Vàng (Tăng Phẩm Thần Khí)
  16050114, // Đan Tài Chất (Thăng Đỏ NVC lên Tư chất 18)
  16030003,
  16030006,
  16030008,
  16040005,
  16060005,
]);

// Toàn bộ 28 vật liệu Chuyển Sinh (RebornGoodsModel.lua, category = 'reborn_goods', subtype = 2701)
export const STARTER_UNLIMITED_REBORN_GOODS = Object.freeze([
  27010101, 27010102, 27010103, 27010104,
  27010301, 27010302, 27010303, 27010304,
  27010601, 27010602, 27010603, 27010604,
  27011001, 27011002, 27011003, 27011004,
  27011501, 27011502, 27011503, 27011504,
  27012001, 27012002, 27012003, 27012004,
  27012301, 27012302, 27012303, 27012304,
]);

const BREAKTHROUGH_FODDER_TREASURES = [14010501, 14010502, 14020501, 14020502];
const EXP_FODDER_TREASURES = [14011304, 14021304];
const RED_HERO_FALLBACK = [
  12011002,
  12011003,
  12011004,
  12012003,
  12012004,
  12012005,
  12013003,
  12013004,
  12013005,
];

let heroModelCache = null;
let starterShardsCache = null;
let unlimitedDebrisIdsCache = null;

function getUnlimitedPetAndDemonDebrisIds() {
  if (unlimitedDebrisIdsCache !== null) return unlimitedDebrisIdsCache;
  const petDebris = [];
  const demonFashionDebris = [];
  try {
    const items = loadItems("GoodsModel.json");
    if (items && typeof items === "object") {
      for (const key of Object.keys(items)) {
        const id = Number(key);
        if (!Number.isInteger(id)) continue;
        if (id >= 15070000 && id < 15080000) petDebris.push(id);
        else if (id >= 15080000 && id < 15090000) demonFashionDebris.push(id);
      }
    }
  } catch {
    // fallback if GoodsModel.json unavailable
  }
  petDebris.sort((a, b) => a - b);
  demonFashionDebris.sort((a, b) => a - b);
  unlimitedDebrisIdsCache = { petDebris, demonFashionDebris };
  return unlimitedDebrisIdsCache;
}

export function is_unlimited() {
  const cfg = admin_engine.getCachedSystemConfig();
  return cfg && cfg.unlimitedMode !== undefined ? Boolean(cfg.unlimitedMode) : UNLIMITED_MODE;
}

export function is_red_recruit_enabled() {
  const cfg = admin_engine.getCachedSystemConfig();
  return cfg && cfg.redRecruitEnabled !== undefined ? Boolean(cfg.redRecruitEnabled) : RED_HERO_RECRUIT_ENABLED;
}

export function get_timed_activity_open_info(now_ts = null, conn = null) {
  if (conn) {
    return admin_engine.getActiveTimedActivityOpenInfo(conn, now_ts);
  }
  return admin_engine.getCachedTimedActivityOpenInfo();
}

const _unlimitedEnsuredAt = new Map();
const UNLIMITED_ENSURE_TTL_MS = 300_000;

export function clearUnlimitedEnsureCache(player_id = null) {
  if (!player_id) {
    _unlimitedEnsuredAt.clear();
    return;
  }
  const suffix = `:${String(player_id)}`;
  for (const k of _unlimitedEnsuredAt.keys()) {
    if (k.endsWith(suffix)) _unlimitedEnsuredAt.delete(k);
  }
}

export function ensure_player_unlimited(conn, player_id) {
  if (!is_unlimited() || !player_id) return;
  const sysVer = typeof admin_engine.getSystemConfigVersion === "function" ? admin_engine.getSystemConfigVersion() : 0;
  const cacheKey = `${mp.getGlobalResetEpoch()}:${sysVer}:${String(player_id)}`;
  const nowMs = Date.now();
  const prevMs = _unlimitedEnsuredAt.get(cacheKey) || 0;
  if (nowMs - prevMs < UNLIMITED_ENSURE_TTL_MS) return;
  if (_unlimitedEnsuredAt.size >= 5000) {
    _unlimitedEnsuredAt.clear();
  }
  _unlimitedEnsuredAt.set(cacheKey, nowMs);

  const pRow = conn.execute(
    `SELECT is_new_player, gold, diamond, hero_exp, hero_coin, pvp_coin, credit, vit, vit_max, sta, sta_max
     FROM players WHERE player_id = ?`,
    [player_id]
  ).fetchone();
  if (!pRow) return;

  const needsPlayerUpdate =
    Number(pRow.gold ?? pRow[1] ?? 0) < UNLIMITED_CURRENCY ||
    Number(pRow.diamond ?? pRow[2] ?? 0) < UNLIMITED_CURRENCY ||
    Number(pRow.hero_exp ?? pRow[3] ?? 0) < UNLIMITED_CURRENCY ||
    Number(pRow.hero_coin ?? pRow[4] ?? 0) < UNLIMITED_CURRENCY ||
    Number(pRow.pvp_coin ?? pRow[5] ?? 0) < UNLIMITED_CURRENCY ||
    Number(pRow.credit ?? pRow[6] ?? 0) < UNLIMITED_CURRENCY ||
    Number(pRow.vit ?? pRow[7] ?? 0) < UNLIMITED_STAMINA ||
    Number(pRow.vit_max ?? pRow[8] ?? 0) < UNLIMITED_STAMINA ||
    Number(pRow.sta ?? pRow[9] ?? 0) < UNLIMITED_STAMINA ||
    Number(pRow.sta_max ?? pRow[10] ?? 0) < UNLIMITED_STAMINA;

  if (needsPlayerUpdate) {
    conn.execute(
      `
      UPDATE players
      SET gold = MAX(COALESCE(gold, 0), ?),
          diamond = MAX(COALESCE(diamond, 0), ?),
          hero_exp = MAX(COALESCE(hero_exp, 0), ?),
          hero_coin = MAX(COALESCE(hero_coin, 0), ?),
          pvp_coin = MAX(COALESCE(pvp_coin, 0), ?),
          credit = MAX(COALESCE(credit, 0), ?),
          vit = MAX(COALESCE(vit, 0), ?),
          vit_max = MAX(COALESCE(vit_max, 0), ?),
          sta = MAX(COALESCE(sta, 0), ?),
          sta_max = MAX(COALESCE(sta_max, 0), ?)
      WHERE player_id = ?
      `,
      [
        UNLIMITED_CURRENCY,
        UNLIMITED_CURRENCY,
        UNLIMITED_CURRENCY,
        UNLIMITED_CURRENCY,
        UNLIMITED_CURRENCY,
        UNLIMITED_CURRENCY,
        UNLIMITED_STAMINA,
        UNLIMITED_STAMINA,
        UNLIMITED_STAMINA,
        UNLIMITED_STAMINA,
        player_id,
      ],
    );
  }

  const existing = conn.execute(
    `
    SELECT goods_model_id, SUM(num) AS total_num
    FROM player_goods
    WHERE player_id = ? AND category = 'props'
    GROUP BY goods_model_id
    `,
    [player_id],
  ).fetchall();
  const goods = new Map(
    existing.map((row) => [
      Number(row.goods_model_id ?? row[0]),
      Math.trunc(Number(row.total_num ?? row[1] ?? 0)),
    ]),
  );

  const propsInserts = [];
  const propsUpdates = [];
  for (const modelId of STARTER_UNLIMITED_GOODS) {
    if (!goods.has(modelId)) {
      propsInserts.push([player_id, nextSeqId(conn, "goods"), modelId, UNLIMITED_ITEM_FLOOR]);
    } else if (goods.get(modelId) < UNLIMITED_ITEM_FLOOR) {
      propsUpdates.push([UNLIMITED_ITEM_FLOOR, player_id, modelId]);
    }
  }
  if (propsInserts.length > 0) {
    conn.executemany(
      "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, 'props', ?, ?)",
      propsInserts
    );
  }
  if (propsUpdates.length > 0) {
    conn.executemany(
      "UPDATE player_goods SET num = ? WHERE player_id = ? AND category = 'props' AND goods_model_id = ?",
      propsUpdates
    );
  }

  const existingReborn = conn.execute(
    `
    SELECT goods_model_id, SUM(num) AS total_num
    FROM player_goods
    WHERE player_id = ? AND category = 'reborn_goods'
    GROUP BY goods_model_id
    `,
    [player_id],
  ).fetchall();
  const rebornGoods = new Map(
    existingReborn.map((row) => [
      Number(row.goods_model_id ?? row[0]),
      Math.trunc(Number(row.total_num ?? row[1] ?? 0)),
    ]),
  );

  const rebornInserts = [];
  const rebornUpdates = [];
  for (const modelId of STARTER_UNLIMITED_REBORN_GOODS) {
    if (!rebornGoods.has(modelId)) {
      rebornInserts.push([player_id, nextSeqId(conn, "goods"), modelId, UNLIMITED_ITEM_FLOOR]);
    } else if (rebornGoods.get(modelId) < UNLIMITED_ITEM_FLOOR) {
      rebornUpdates.push([UNLIMITED_ITEM_FLOOR, player_id, modelId]);
    }
  }
  if (rebornInserts.length > 0) {
    conn.executemany(
      "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, 'reborn_goods', ?, ?)",
      rebornInserts
    );
  }
  if (rebornUpdates.length > 0) {
    conn.executemany(
      "UPDATE player_goods SET num = ? WHERE player_id = ? AND category = 'reborn_goods' AND goods_model_id = ?",
      rebornUpdates
    );
  }

  // Seed Pet debris (1507xxxx -> 'pet_debris') & DemonFashion debris (1508xxxx -> 'demon_fashion_debris')
  // under their exact client-checked player_goods categories
  const { petDebris, demonFashionDebris } = getUnlimitedPetAndDemonDebrisIds();
  for (const [cat, idList] of [
    ["pet_debris", petDebris],
    ["demon_fashion_debris", demonFashionDebris],
  ]) {
    if (!idList.length) continue;
    const catRows = conn.execute(
      "SELECT goods_model_id, SUM(num) AS total_num FROM player_goods WHERE player_id = ? AND category = ? GROUP BY goods_model_id",
      [player_id, cat],
    ).fetchall();
    const catMap = new Map(
      catRows.map((row) => [
        Number(row.goods_model_id ?? row[0]),
        Math.trunc(Number(row.total_num ?? row[1] ?? 0)),
      ]),
    );
    const catInserts = [];
    const catUpdates = [];
    for (const modelId of idList) {
      if (!catMap.has(modelId)) {
        catInserts.push([player_id, nextSeqId(conn, "goods"), cat, modelId, UNLIMITED_ITEM_FLOOR]);
      } else if (catMap.get(modelId) < UNLIMITED_ITEM_FLOOR) {
        catUpdates.push([UNLIMITED_ITEM_FLOOR, player_id, cat, modelId]);
      }
    }
    if (catInserts.length > 0) {
      conn.executemany(
        "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, ?, ?, ?)",
        catInserts
      );
    }
    if (catUpdates.length > 0) {
      conn.executemany(
        "UPDATE player_goods SET num = ? WHERE player_id = ? AND category = ? AND goods_model_id = ?",
        catUpdates
      );
    }
  }

  seedUnlimitedTreasuresAndDebris(conn, player_id, integerOrNull(pRow.is_new_player ?? pRow[0]));

  // Ensure at least 6 GodindiaBig ("Cổ Đại Khắc Dấu") so all 6 formation slots can equip one
  try {
    const giRow = conn
      .execute(
        "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'v600_godindia'",
        [player_id],
      )
      .fetchone();
    let giState = { Big: [], Small: [], SlotBig: {}, EquipSmall: {} };
    if (giRow) {
      const rawJson = giRow.data_json ?? giRow[0];
      if (rawJson) {
        try {
          const parsed = JSON.parse(rawJson);
          if (parsed && typeof parsed === "object") giState = parsed;
        } catch {}
      }
    }
    if (!Array.isArray(giState.Big)) giState.Big = [];
    if (!Array.isArray(giState.Small)) giState.Small = [];
    if (!giState.SlotBig || typeof giState.SlotBig !== "object") giState.SlotBig = {};
    if (!giState.EquipSmall || typeof giState.EquipSmall !== "object") giState.EquipSmall = {};
    if (giState.Big.length < 6) {
      const need = 6 - giState.Big.length;
      for (let i = 0; i < need; i += 1) {
        giState.Big.push({
          Id: nextSeqId(conn, "goods"),
          ModelId: 30000008,
          Num: 1,
          Lv: 1,
          Exp: 0,
          TalIDStr: "1001",
        });
      }
      conn.execute(
        `
        INSERT INTO player_feature_state (player_id, feature, data_json)
        VALUES (?, 'v600_godindia', ?)
        ON CONFLICT (player_id, feature)
        DO UPDATE SET data_json = excluded.data_json
        `,
        [player_id, JSON.stringify(giState)],
      );
    }
  } catch {}
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function integerOrNull(value) {
  if (typeof value === "string") {
    const text = value.trim();
    if (!/^[+-]?\d(?:_?\d)*$/.test(text)) return null;
    value = Number(text.replace(/_/g, ""));
  } else if (typeof value === "boolean") {
    value = Number(value);
  }

  return Number.isFinite(value) ? Math.trunc(value) : null;
}

function starterTreasureShards() {
  if (starterShardsCache !== null) return starterShardsCache;

  let items;
  try {
    items = loadItems("TreasureDebrisModel.json");
  } catch {
    return [];
  }

  const rows = Array.isArray(items) ? items : isRecord(items) ? Object.values(items) : [];
  const firstByTreasure = new Map();

  for (const row of rows) {
    if (!isRecord(row)) continue;

    const treasureId = integerOrNull(row.treasureModelID || 0);
    const debrisId = integerOrNull(row.ID || 0);
    if (treasureId === null || debrisId === null) {
      throw new TypeError("Invalid integer ID in TreasureDebrisModel.json");
    }
    if (treasureId <= 0 || debrisId <= 0) continue;

    const firstId = firstByTreasure.get(treasureId);
    if (firstId === undefined || debrisId < firstId) {
      firstByTreasure.set(treasureId, debrisId);
    }
  }

  starterShardsCache = [...firstByTreasure.values()].sort((a, b) => a - b);
  return starterShardsCache;
}

function seedUnlimitedTreasuresAndDebris(conn, playerId, isNewPlayerVal = null) {
  let isNewPlayer = isNewPlayerVal;
  if (isNewPlayer === null) {
    const newRow = conn.execute(
      "SELECT is_new_player FROM players WHERE player_id = ?",
      [playerId],
    ).fetchone();
    isNewPlayer = newRow == null ? null : integerOrNull(newRow.is_new_player ?? newRow[0]);
  }
  if (isNewPlayer !== 0) return;

  const debrisRows = conn.execute(
    "SELECT goods_model_id, num FROM player_goods WHERE player_id = ? AND category = 'treasure_debris'",
    [playerId],
  ).fetchall();
  const ownedDebris = new Map(
    debrisRows.map((row) => [
      Number(row.goods_model_id ?? row[0]),
      Math.trunc(Number(row.num ?? row[1] ?? 0)),
    ]),
  );

  const debrisInserts = [];
  for (const shardId of starterTreasureShards()) {
    if (shardId === 15040102 || shardId === 15040103) continue;
    if ((ownedDebris.get(shardId) ?? 0) <= 0) {
      debrisInserts.push([playerId, nextSeqId(conn, "goods"), shardId]);
    }
  }
  if (debrisInserts.length > 0) {
    conn.executemany(
      "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, 'treasure_debris', ?, 1)",
      debrisInserts
    );
  }

  replenish_breakthrough_fodder_treasures(conn, playerId, true);
}

export function replenish_breakthrough_fodder_treasures(conn, playerId, includeExpFodder = false) {
  if (!is_unlimited() || !playerId) return [];

  const equippedIds = new Set();
  const slots = conn.execute(
    "SELECT book_id, horse_id FROM player_slots WHERE player_id = ?",
    [playerId],
  ).fetchall();
  for (const slot of slots) {
    for (const id of [slot.book_id ?? slot[0], slot.horse_id ?? slot[1]]) {
      if (id) equippedIds.add(String(id));
    }
  }

  const treasureRows = conn.execute(
    "SELECT id, treasure_model_id, lv, step FROM player_treasures WHERE player_id = ?",
    [playerId],
  ).fetchall();
  const unequippedCounts = new Map();

  for (const row of treasureRows) {
    const id = String(row.id ?? row[0] ?? "");
    const modelId = Number(row.treasure_model_id ?? row[1] ?? 0);
    const level = integerOrNull(row.lv ?? row[2] ?? 0);
    const step = integerOrNull(row.step ?? row[3] ?? 0);
    if (id && !equippedIds.has(id) && level === 0 && step === 0) {
      unequippedCounts.set(modelId, (unequippedCounts.get(modelId) ?? 0) + 1);
    }
  }

  const batches = [[BREAKTHROUGH_FODDER_TREASURES, 10]];
  if (includeExpFodder) batches.push([EXP_FODDER_TREASURES, 1]);

  const treasureInserts = [];
  const addedTreasures = [];
  for (const [modelIds, floor] of batches) {
    for (const modelId of modelIds) {
      const missing = Math.max(0, floor - (unequippedCounts.get(modelId) ?? 0));
      for (let index = 0; index < missing; index += 1) {
        const newId = nextSeqId(conn, "treasure");
        treasureInserts.push([newId, playerId, modelId]);
        addedTreasures.push({
          Id: newId,
          TreasureModelId: modelId,
          Lv: 0,
          Step: 0,
          EXP: 0,
        });
      }
    }
  }
  if (treasureInserts.length > 0) {
    conn.executemany(
      "INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp) VALUES (?, ?, ?, 0, 0, 0)",
      treasureInserts
    );
  }
  return addedTreasures;
}

function loadHeroModels() {
  if (heroModelCache !== null) return heroModelCache;

  let models;
  try {
    models = loadItems("HeroModel.json");
  } catch {
    return null;
  }

  if (isRecord(models) || Array.isArray(models)) heroModelCache = models;
  return heroModelCache;
}

function heroRows(heroModels) {
  const models = heroModels ?? loadHeroModels();
  if (Array.isArray(models)) return models.filter(isRecord);
  if (!isRecord(models)) return [];

  for (const key of ["items", "data", "Data", "list", "List", "HeroModel", "heroModel"]) {
    const collection = models[key];
    if (Array.isArray(collection)) return collection.filter(isRecord);
    if (isRecord(collection)) return Object.values(collection).filter(isRecord);
  }

  return Object.values(models).filter(isRecord);
}

function field(row, ...names) {
  for (const name of names) {
    if (Object.hasOwn(row, name)) return row[name];
  }
  return null;
}

function heroId(row) {
  return integerOrNull(field(row, "id", "ID", "modelId", "modelID", "heroModelId", "HeroModelId"));
}

function heroQuality(row) {
  return integerOrNull(field(row, "quality", "Quality"));
}

function isPlayable(row) {
  const specialType = field(row, "specialType", "SpecialType");
  return integerOrNull(specialType || 0) === 0;
}

export function get_red_hero_pool(hero_models = null) {
  const ids = new Set();
  for (const row of heroRows(hero_models)) {
    if (heroQuality(row) !== 18 || !isPlayable(row)) continue;
    const id = heroId(row);
    if (id !== null) ids.add(id);
  }

  return ids.size > 0 ? [...ids].sort((a, b) => a - b) : [...RED_HERO_FALLBACK];
}

function qualityPools(heroModels) {
  const pools = { 13: new Set(), 15: new Set(), 18: new Set() };
  for (const row of heroRows(heroModels)) {
    const quality = heroQuality(row);
    const id = heroId(row);
    if (Object.hasOwn(pools, quality) && id !== null && isPlayable(row)) {
      pools[quality].add(id);
    }
  }

  const result = Object.fromEntries(
    Object.entries(pools).map(([quality, ids]) => [quality, [...ids].sort((a, b) => a - b)]),
  );
  if (result[18].length === 0) result[18] = get_red_hero_pool(heroModels);
  return result;
}

export function roll_red_hero_batch(
  conn,
  player_id,
  count,
  make_hero_fn,
  recent_ids = null,
  guaranteed_high = false,
) {
  const models = loadHeroModels();
  const pools = qualityPools(models);
  const previous = Array.from(recent_ids ?? []);
  const recent = new Set(previous.slice(-8));
  const seenInBatch = new Set();
  const heroes = [];

  if (count <= 0) return [heroes, previous.slice(-12)];

  const weights = { 18: 65, 15: 25, 13: 10 };
  const availableByQuality = Object.fromEntries(
    Object.entries(pools).map(([quality, ids]) => [
      quality,
      ids.filter((id) => !recent.has(id)),
    ]),
  );

  function choose(quality = null) {
    const qualities = quality === null ? [18, 15, 13] : [quality];
    let source = availableByQuality;
    let eligible = qualities.filter((q) => source[q].some((id) => !seenInBatch.has(id)));

    if (eligible.length === 0) {
      source = pools;
      eligible = qualities.filter((q) => source[q].some((id) => !seenInBatch.has(id)));
    }
    if (eligible.length === 0) {
      eligible = qualities.filter((q) => source[q].length > 0);
    }
    if (eligible.length === 0) return RED_HERO_FALLBACK[0];

    const totalWeight = eligible.reduce((total, q) => total + weights[q], 0);
    let roll = Math.random() * totalWeight;
    let selectedQuality = eligible[eligible.length - 1];
    for (const q of eligible) {
      roll -= weights[q];
      if (roll < 0) {
        selectedQuality = q;
        break;
      }
    }

    const ids = source[selectedQuality];
    const unseen = ids.filter((id) => !seenInBatch.has(id));
    const candidates = unseen.length > 0 ? unseen : ids;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  let redRolled = false;
  for (let index = 0; index < count; index += 1) {
    const forceRed = (guaranteed_high || count >= 10) && index === count - 1 && !redRolled;
    const modelId = choose(forceRed ? 18 : null);
    heroes.push(make_hero_fn(conn.cursor(), player_id, modelId, 1, 0));
    seenInBatch.add(modelId);
    if (pools[18].includes(modelId)) redRolled = true;
  }

  return [heroes, [...previous, ...seenInBatch].slice(-12)];
}
