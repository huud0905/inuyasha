/**
 * Universal Stack & Split-on-Use Helper (Cách 3)
 *
 * Enables safe O(1) stacking for ALL 9 previously non-stackable entity kinds:
 *   SQL tables (column `stack_num INTEGER NOT NULL DEFAULT 1`, client field `Num`):
 *     - Hero          (`player_heroes`)
 *     - Equip         (`player_equips`)
 *     - Treasure      (`player_treasures`, excluding EXP treasures which condense via `exp`)
 *   JSON `player_feature_state` lists (field `Num` default 1):
 *     - Pet           (`pet.Pets[]`)
 *     - Gem           (`gems.GemInfo[]`)
 *     - WarfareSpirit (`warfarespirit.Items[]`)
 *     - Zhenjue       (`v600_zhenjue.Items[]`)
 *     - Chip          (`v600_chips.Chips[]`, id field `ChipId`)
 *     - GodindiaBig   (`v600_godindia.Big[]`)
 *     - GodindiaSmall (`v600_godindia.Small[]`)
 *
 * ZERO-DUPE INVARIANTS:
 * 1. Keep-ID Split-on-Use: `splitStackForSingleUse` keeps the clicked `entityId` at `Num = 1`
 *    and moves `Num - 1` into a spare stack (merged into an existing eligible fresh stack
 *    or a newly created spare ID), returning `spareObj` for `Avatar` sync.
 * 2. Safe Partial Consume: `consumeStackedEntity` decrements `Num -= qty` when `Num > qty`
 *    (emitting an update delta) and only DELETEs the row/object when `Num <= qty`
 *    (emitting a delete delta).
 * 3. Conservation: `target(1) + spare(N-1) === N` and `remaining + consumed === N` always.
 */

import { HERO_MODELS, normalizeHeroRebornId } from "./runtime_env.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import { nextSeqId, nextNumericEntityId } from "./seq_id.js";
import { clearLocalTableColumnsCache } from "./player_snapshot_store.js";
import { withZhenjueRefineDefaults } from "./zhenjue_refine_util.js";
import { ledgerRecord } from "./resource_ledger.js";

export const MAX_STACK_NUM = 9_000_000_000_000_000; // Safe below Number.MAX_SAFE_INTEGER (9.007e15)

export const EXP_TREASURE_BASE_EXP = Object.freeze({
  14010803: 10000,
  14011304: 40000,
  14020803: 10000,
  14021304: 40000,
});

export const EXP_TREASURE_MODEL_IDS = new Set(Object.keys(EXP_TREASURE_BASE_EXP).map(Number));

export function isExpTreasureModelId(modelId) {
  return EXP_TREASURE_MODEL_IDS.has(toInt(modelId, 0));
}

export function toInt(val, fallback = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : fallback;
}

export function normStackNum(val, fallback = 1) {
  const raw = Number(val);
  if (!Number.isFinite(raw)) return Math.max(1, toInt(fallback, 1));
  const n = Math.trunc(raw);
  if (n < 1) return Math.max(1, toInt(fallback, 1));
  return Math.min(MAX_STACK_NUM, n);
}

export function safeAddStack(a, b) {
  const sum = Math.trunc(Number(a) || 0) + Math.trunc(Number(b) || 0);
  if (!Number.isFinite(sum)) return MAX_STACK_NUM;
  return Math.max(0, Math.min(MAX_STACK_NUM, sum));
}

function safeJsonParse(raw, fallback) {
  if (raw && typeof raw === "object") return raw;
  if (!raw || typeof raw !== "string") return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function hasOwnEntries(obj) {
  return Boolean(obj && typeof obj === "object" && Object.keys(obj).length > 0);
}

/**
 * Ensures `stack_num INTEGER NOT NULL DEFAULT 1` exists on `player_heroes`,
 * `player_equips`, and `player_treasures`. Idempotent & safe on existing DBs.
 */
export function ensureStackNumColumns(conn) {
  const cursor = typeof conn?.cursor === "function" ? conn.cursor() : conn;
  const tables = ["player_heroes", "player_equips", "player_treasures"];
  let addedAny = false;
  for (const tbl of tables) {
    try {
      const cols = cursor.execute(`PRAGMA table_info("${tbl}")`).fetchall();
      const hasCol = cols.some((c) => String(c.name ?? c[1] ?? "").toLowerCase() === "stack_num");
      if (!hasCol) {
        cursor.execute(`ALTER TABLE "${tbl}" ADD COLUMN stack_num INTEGER NOT NULL DEFAULT 1`);
        addedAny = true;
      }
    } catch {
      // ignore if table does not exist yet or column already exists
    }
  }
  if (addedAny) {
    try {
      clearLocalTableColumnsCache();
    } catch {
      // non-fatal
    }
  }
  return addedAny;
}

function loadFeatureJson(conn, playerId, feature, fallbackFactory, stateCache = null) {
  if (stateCache instanceof Map && stateCache.has(feature)) {
    return stateCache.get(feature);
  }
  const row = conn
    .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ?", [playerId, feature])
    .fetchone();
  let obj;
  if (!row || !(row.data_json ?? row[0])) {
    obj = typeof fallbackFactory === "function" ? fallbackFactory() : { ...fallbackFactory };
  } else {
    obj = safeJsonParse(row.data_json ?? row[0], null);
    if (!obj || typeof obj !== "object") {
      obj = typeof fallbackFactory === "function" ? fallbackFactory() : { ...fallbackFactory };
    }
  }
  if (stateCache instanceof Map) {
    stateCache.set(feature, obj);
  }
  return obj;
}

function saveFeatureJson(conn, playerId, feature, obj, { stateCache = null, dirtyStates = null } = {}) {
  if (stateCache instanceof Map) {
    stateCache.set(feature, obj);
  }
  if (dirtyStates instanceof Set) {
    dirtyStates.add(feature);
    return;
  }
  conn.execute(
    `INSERT INTO player_feature_state (player_id, feature, data_json)
     VALUES (?, ?, ?)
     ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
    [playerId, feature, JSON.stringify(obj)]
  );
}

/**
 * Returns protected (equipped / slot-referenced / hero-metadata-referenced) ID sets
 * across all 9 entity kinds for a player.
 */
export function getProtectedEntitySets(conn, playerId, opts = {}) {
  const pid = String(playerId || "");
  const sets = {
    Hero: new Set(),
    Equip: new Set(),
    Treasure: new Set(),
    Pet: new Set(),
    Gem: new Set(),
    WarfareSpirit: new Set(),
    Zhenjue: new Set(),
    Chip: new Set(),
    GodindiaBig: new Set(),
    GodindiaSmall: new Set(),
  };
  if (!pid) return sets;

  const stateCache = opts.stateCache instanceof Map ? opts.stateCache : null;
  const onlyKinds = opts.kinds instanceof Set ? opts.kinds : null;
  const need = (k) => !onlyKinds || onlyKinds.has(k);

  if (need("Hero") || need("Equip") || need("Treasure")) {
    const slotRows = Array.isArray(opts.slotRows)
      ? opts.slotRows
      : conn
          .execute(
            `SELECT hero_id, weapon_id, helmet_id, clothes_id, necklace_id, book_id, horse_id
             FROM player_slots WHERE player_id = ?`,
            [pid]
          )
          .fetchall();
    for (const s of slotRows) {
      if (s.hero_id) sets.Hero.add(String(s.hero_id));
      if (s.weapon_id) sets.Equip.add(String(s.weapon_id));
      if (s.helmet_id) sets.Equip.add(String(s.helmet_id));
      if (s.clothes_id) sets.Equip.add(String(s.clothes_id));
      if (s.necklace_id) sets.Equip.add(String(s.necklace_id));
      if (s.book_id) sets.Treasure.add(String(s.book_id));
      if (s.horse_id) sets.Treasure.add(String(s.horse_id));
    }
  }

  if (need("Hero")) {
    const mateData = loadFeatureJson(conn, pid, "mate_slots", () => ({}), stateCache);
    if (Array.isArray(mateData)) {
      for (const mv of mateData) {
        if (mv && typeof mv === "object") {
          const hid = mv.HeroId ?? mv.hero_id ?? "";
          if (hid) sets.Hero.add(String(hid));
        }
      }
    } else if (mateData && typeof mateData === "object") {
      for (const mv of Object.values(mateData)) {
        if (mv && typeof mv === "object") {
          const hid = mv.HeroId ?? mv.hero_id ?? "";
          if (hid) sets.Hero.add(String(hid));
        } else if (typeof mv === "string" && mv) {
          sets.Hero.add(mv);
        }
      }
    }
    const demonData = loadFeatureJson(conn, pid, "v600_demon", () => ({}), stateCache);
    if (demonData?.Heroes && typeof demonData.Heroes === "object") {
      for (const [hid, meta] of Object.entries(demonData.Heroes)) {
        if (meta && typeof meta === "object" && (toInt(meta.DemonLv, 0) > 0 || toInt(meta.DemonBuffId, 0) > 0 || meta.DemonBuff || toInt(meta.DemonFashionModelId, 0) > 0)) {
          sets.Hero.add(String(hid));
        }
      }
    }
    const rebornData = loadFeatureJson(conn, pid, "reborn", () => ({}), stateCache);
    if (rebornData?.heroes && typeof rebornData.heroes === "object") {
      for (const [hid, meta] of Object.entries(rebornData.heroes)) {
        if (meta && typeof meta === "object" && (toInt(meta.RebornId, 0) > 0 || (Array.isArray(meta.RebornStepInfo) && meta.RebornStepInfo.some((s) => toInt(s?.Status, 0) > 0)))) {
          sets.Hero.add(String(hid));
        }
      }
    }
  }

  if (need("Hero") || need("WarfareSpirit")) {
    const wfData = loadFeatureJson(conn, pid, "v600_warfare", () => ({}), stateCache);
    if (wfData?.Heroes && typeof wfData.Heroes === "object") {
      for (const [hid, meta] of Object.entries(wfData.Heroes)) {
        if (meta && typeof meta === "object" && (toInt(meta.WarfareLv, 0) > 0 || toInt(meta.WarfareColorLv, 0) > 0)) {
          sets.Hero.add(String(hid));
        }
      }
    }
    if (wfData?.SlotSpirits && typeof wfData.SlotSpirits === "object") {
      for (const [hid, spArr] of Object.entries(wfData.SlotSpirits)) {
        if (Array.isArray(spArr) && spArr.some((x) => x && String(x) !== "00000000-0000-0000-0000-000000000000")) {
          sets.Hero.add(String(hid));
          for (const spid of spArr) {
            if (spid && String(spid) !== "00000000-0000-0000-0000-000000000000") {
              sets.WarfareSpirit.add(String(spid));
            }
          }
        }
      }
    }
  }

  if (need("Gem")) {
    const slotGems = loadFeatureJson(conn, pid, "slot_gems", () => ({}), stateCache);
    for (const gArr of Object.values(slotGems || {})) {
      if (!Array.isArray(gArr)) continue;
      for (const g of gArr) {
        if (g && typeof g === "object" && g.Id && String(g.Id) !== "00000000-0000-0000-0000-000000000000") {
          sets.Gem.add(String(g.Id));
        } else if (typeof g === "string" && g && g !== "00000000-0000-0000-0000-000000000000") {
          sets.Gem.add(g);
        }
      }
    }
  }

  if (need("Equip") || need("GodindiaBig") || need("GodindiaSmall")) {
    const gi = loadFeatureJson(conn, pid, "v600_godindia", () => ({ Big: [], Small: [] }), stateCache);
    if (gi?.SlotBig && typeof gi.SlotBig === "object") {
      for (const bid of Object.values(gi.SlotBig)) {
        if (bid) sets.GodindiaBig.add(String(bid));
      }
    }
    if (gi?.EquipSmall && typeof gi.EquipSmall === "object") {
      for (const [eqId, smId] of Object.entries(gi.EquipSmall)) {
        if (eqId && smId) {
          sets.Equip.add(String(eqId));
          sets.GodindiaSmall.add(String(smId));
        }
      }
    }
  }

  if (need("Zhenjue")) {
    const zj = loadFeatureJson(conn, pid, "v600_zhenjue", () => ({ Items: [] }), stateCache);
    if (zj?.SlotZhenjue && typeof zj.SlotZhenjue === "object") {
      for (const arr of Object.values(zj.SlotZhenjue)) {
        if (!Array.isArray(arr)) continue;
        for (const zid of arr) {
          if (zid && String(zid) !== "00000000-0000-0000-0000-000000000000") {
            sets.Zhenjue.add(String(zid));
          }
        }
      }
    }
  }

  if (need("Pet")) {
    const petSt = loadFeatureJson(conn, pid, "pet", () => ({ Pets: [] }), stateCache);
    if (petSt?.CombatPetId) sets.Pet.add(String(petSt.CombatPetId));
    if (petSt?.SlotPets && typeof petSt.SlotPets === "object") {
      for (const ptId of Object.values(petSt.SlotPets)) {
        if (ptId) sets.Pet.add(String(ptId));
      }
    }
    if (petSt?.PetFormationInfo && typeof petSt.PetFormationInfo.FormationStr === "string") {
      for (const tok of petSt.PetFormationInfo.FormationStr.split(",")) {
        const s = tok.trim();
        // FormationStr normally holds slot indices "1..6", but guard against pet IDs too
        if (s && s.length > 2) sets.Pet.add(s);
      }
    }
  }

  if (need("Chip")) {
    const chipSt = loadFeatureJson(conn, pid, "v600_chips", () => ({ Chips: [] }), stateCache);
    if (Array.isArray(chipSt?.Chips)) {
      for (const ch of chipSt.Chips) {
        if (ch && toInt(ch.MountModelId, 0) > 0 && (ch.ChipId || ch.Id)) {
          sets.Chip.add(String(ch.ChipId || ch.Id));
        }
      }
    }
  }

  return sets;
}

// ---------------------------------------------------------------------------
// Freshness / Stackability Predicates
// ---------------------------------------------------------------------------

export function isFreshHeroRow(row, protectedSet = null) {
  if (!row) return false;
  const id = String(row.id ?? row.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return (
    toInt(row.lv ?? row.Lv, 1) <= 1 &&
    toInt(row.step ?? row.Step, 0) === 0 &&
    toInt(row.lianti_lv ?? row.LiantiLv, 0) === 0 &&
    toInt(row.warfare_color_lv ?? row.WarfareColorLv, 0) === 0
  );
}

export function isFreshEquipRow(row, protectedSet = null) {
  if (!row) return false;
  const id = String(row.id ?? row.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return (
    toInt(row.lv ?? row.Lv, 0) === 0 &&
    toInt(row.step ?? row.Step, 0) === 0 &&
    toInt(row.gold ?? row.Gold, 0) === 0
  );
}

export function isFreshTreasureRow(row, protectedSet = null) {
  if (!row) return false;
  const mid = toInt(row.treasure_model_id ?? row.TreasureModelId, 0);
  if (isExpTreasureModelId(mid)) return false;
  const id = String(row.id ?? row.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return (
    toInt(row.lv ?? row.Lv, 0) === 0 &&
    toInt(row.step ?? row.Step, 0) === 0 &&
    toInt(row.exp ?? row.EXP, 0) === 0
  );
}

export function isFreshPetObj(obj, protectedSet = null) {
  if (!obj || typeof obj !== "object") return false;
  const id = String(obj.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return (
    toInt(obj.Lv, 1) <= 1 &&
    toInt(obj.Layer, 0) === 0 &&
    toInt(obj.TotalNum, 0) === 0 &&
    toInt(obj.CanUseTalNum, 0) === 0 &&
    toInt(obj.BuffId, 0) === 0 &&
    (!Array.isArray(obj.TalentInfoList) || obj.TalentInfoList.length === 0) &&
    (!Array.isArray(obj.SkillSlots) || obj.SkillSlots.every((v) => toInt(v, 0) === 0))
  );
}

export function isFreshGemObj(obj, protectedSet = null) {
  if (!obj || typeof obj !== "object") return false;
  const id = String(obj.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return true;
}

export function isFreshWarfareSpiritObj(obj, protectedSet = null) {
  if (!obj || typeof obj !== "object") return false;
  const id = String(obj.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return toInt(obj.Lv, 0) === 0 && toInt(obj.Exp ?? obj.EXP, 0) === 0;
}

export function isFreshZhenjueObj(obj, protectedSet = null) {
  if (!obj || typeof obj !== "object") return false;
  const id = String(obj.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return (
    toInt(obj.Step, 0) === 0 &&
    toInt(obj.UpAttrRecord, 0) === 0 &&
    !hasOwnEntries(obj.UpAttrData) &&
    !hasOwnEntries(obj.UpAttrDataTemp) &&
    !hasOwnEntries(obj.TempUpAttrData)
  );
}

export function isFreshChipObj(obj, protectedSet = null) {
  if (!obj || typeof obj !== "object") return false;
  const id = String(obj.ChipId ?? obj.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return (
    toInt(obj.ChipLv ?? obj.Lv, 1) <= 1 &&
    toInt(obj.ChipExp, 0) === 0 &&
    toInt(obj.MountModelId, 0) === 0
  );
}

export function isFreshGodindiaBigObj(obj, protectedSet = null) {
  if (!obj || typeof obj !== "object") return false;
  const id = String(obj.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return (
    toInt(obj.Lv, 1) <= 1 &&
    toInt(obj.Exp, 0) === 0 &&
    !String(obj.TalIDStr || "") &&
    (!Array.isArray(obj.TalList) || obj.TalList.length === 0) &&
    (!Array.isArray(obj.ResetTalList) || obj.ResetTalList.length === 0)
  );
}

export function isFreshGodindiaSmallObj(obj, protectedSet = null) {
  if (!obj || typeof obj !== "object") return false;
  const id = String(obj.Id ?? "");
  if (protectedSet && protectedSet.has(id)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Avatar Delta Merge Helpers
// ---------------------------------------------------------------------------

export function canonicalKind(rawKind) {
  const k = String(rawKind || "").trim();
  if (k === "WarfarespiritInfo" || k === "warfarespirit") return "WarfareSpirit";
  if (k === "hero") return "Hero";
  if (k === "equip") return "Equip";
  if (k === "treasure") return "Treasure";
  if (k === "pet") return "Pet";
  if (k === "gem") return "Gem";
  if (k === "zhenjue") return "Zhenjue";
  if (k === "chip") return "Chip";
  return k;
}

export function mergeAvatarEntity(avatar, avatarKey, obj, idField = "Id") {
  if (!avatar || typeof avatar !== "object" || !avatarKey || !obj) return;
  const list = (avatar[avatarKey] ??= []);
  if (!Array.isArray(list)) return;
  const id = String(obj[idField] ?? obj.Id ?? obj.ChipId ?? "");
  if (!id) {
    list.push(obj);
    return;
  }
  const idx = list.findIndex((x) => x && String(x[idField] ?? x.Id ?? x.ChipId ?? "") === id);
  if (idx >= 0) {
    list[idx] = obj;
  } else {
    list.push(obj);
  }
}

export function emitAvatarEntityDelta(avatar, kind, obj, { isNew = false, deletedId = null, fullGodindiaList = null } = {}) {
  if (!avatar || typeof avatar !== "object") return;
  const k = canonicalKind(kind);

  if (k === "Pet") {
    if (deletedId) {
      const delList = (avatar.DelPet ??= []);
      const sId = String(deletedId);
      if (!delList.includes(sId)) delList.push(sId);
      // Remove from AddPet/ModPet if present
      if (Array.isArray(avatar.AddPet)) avatar.AddPet = avatar.AddPet.filter((p) => String(p?.Id) !== sId);
      if (Array.isArray(avatar.ModPet)) avatar.ModPet = avatar.ModPet.filter((p) => String(p?.Id) !== sId);
    } else if (obj) {
      const key = isNew ? "AddPet" : "ModPet";
      // If already in AddPet and now modified in same RPC, update AddPet entry in-place
      if (key === "ModPet" && Array.isArray(avatar.AddPet)) {
        const sId = String(obj.Id ?? "");
        const idx = avatar.AddPet.findIndex((p) => p && String(p.Id) === sId);
        if (idx >= 0) {
          avatar.AddPet[idx] = obj;
          return;
        }
      }
      mergeAvatarEntity(avatar, key, obj, "Id");
    }
    return;
  }

  if (k === "GodindiaBig") {
    if (Array.isArray(fullGodindiaList)) {
      avatar.GodindiaBig = [...fullGodindiaList];
    } else if (deletedId) {
      mergeAvatarEntity(avatar, "GodindiaBig", { Id: String(deletedId), Num: 0 }, "Id");
    } else if (obj) {
      mergeAvatarEntity(avatar, "GodindiaBig", obj, "Id");
    }
    return;
  }

  if (k === "GodindiaSmall") {
    if (Array.isArray(fullGodindiaList)) {
      avatar.GodindiaSmall = [...fullGodindiaList];
    } else if (deletedId) {
      mergeAvatarEntity(avatar, "GodindiaSmall", { Id: String(deletedId), Num: 0 }, "Id");
    } else if (obj) {
      mergeAvatarEntity(avatar, "GodindiaSmall", obj, "Id");
    }
    return;
  }

  const keyMap = {
    Hero: ["HeroInfo", "Id"],
    Equip: ["EquipInfo", "Id"],
    Treasure: ["TreasureInfo", "Id"],
    Gem: ["GemInfo", "Id"],
    WarfareSpirit: ["WarfarespiritInfo", "Id"],
    Zhenjue: ["ZhenjueInfo", "Id"],
    Chip: ["ChipInfo", "ChipId"],
  };
  const pair = keyMap[k];
  if (!pair) return;
  const [avatarKey, idField] = pair;
  if (deletedId) {
    const marker = idField === "ChipId"
      ? { ChipId: String(deletedId), Id: String(deletedId), Num: 0 }
      : { Id: String(deletedId), Num: 0 };
    mergeAvatarEntity(avatar, avatarKey, marker, idField);
  } else if (obj) {
    mergeAvatarEntity(avatar, avatarKey, obj, idField);
  }
}

// ---------------------------------------------------------------------------
// Entity Row -> Client Dict Serializers
// ---------------------------------------------------------------------------

export function serializeHeroRowBasic(row) {
  const hmid = toInt(row.hero_model_id ?? row.HeroModelId, 0);
  const hmCfg = HERO_MODELS[hmid] || {};
  const rebornId = normalizeHeroRebornId(hmCfg, 0);
  const skills = typeof row.skills_json === "string"
    ? safeJsonParse(row.skills_json, [{ id: hmid * 10 + 1, level: 1 }])
    : (Array.isArray(row.skills) ? row.skills : [{ id: hmid * 10 + 1, level: 1 }]);
  return {
    Id: String(row.id ?? row.Id),
    HeroModelId: hmid,
    Lv: toInt(row.lv ?? row.Lv, 1),
    Step: toInt(row.step ?? row.Step, 0),
    LiantiLv: toInt(row.lianti_lv ?? row.LiantiLv, 0),
    WarfareColorLv: toInt(row.warfare_color_lv ?? row.WarfareColorLv, 0),
    WarfareLv: 0,
    UpRedStep: 0,
    RebornId: rebornId,
    RebornStepInfo: [
      { Num: 1, Status: 0 },
      { Num: 2, Status: 0 },
      { Num: 3, Status: 0 },
      { Num: 4, Status: 0 },
    ],
    DemonLv: 0,
    DemonBuffId: 0,
    DemonBuff: "",
    DemonFashion: "00000000-0000-0000-0000-000000000000",
    DemonFashionModelId: 0,
    HP: toInt(row.hp ?? row.HP, 700),
    AP: toInt(row.ap ?? row.AP, 100),
    DEF: toInt(row.def ?? row.DEF, 33),
    Num: normStackNum(row.stack_num ?? row.Num, 1),
    skills,
  };
}

export function serializeEquipRow(row) {
  return {
    Id: String(row.id ?? row.Id),
    EquipModelId: toInt(row.equip_model_id ?? row.EquipModelId, 0),
    Lv: toInt(row.lv ?? row.Lv, 0),
    Step: toInt(row.step ?? row.Step, 0),
    Gold: toInt(row.gold ?? row.Gold, 0),
    APExtra: toInt(row.ap_extra ?? row.APExtra, 0),
    HPExtra: toInt(row.hp_extra ?? row.HPExtra, 0),
    DEFExtra: toInt(row.def_extra ?? row.DEFExtra, 0),
    Num: normStackNum(row.stack_num ?? row.Num, 1),
  };
}

export function serializeTreasureRow(row) {
  const mid = toInt(row.treasure_model_id ?? row.TreasureModelId, 0);
  return {
    Id: String(row.id ?? row.Id),
    TreasureModelId: mid,
    Lv: toInt(row.lv ?? row.Lv, 0),
    Step: toInt(row.step ?? row.Step, 0),
    EXP: toInt(row.exp ?? row.EXP, 0),
    Num: isExpTreasureModelId(mid) ? 1 : normStackNum(row.stack_num ?? row.Num, 1),
  };
}

export function foldExpBookStacks(conn, playerId, { avatar = null } = {}) {
  const pid = String(playerId || "");
  if (!pid) return 0;
  const ids = [...EXP_TREASURE_MODEL_IDS];
  if (ids.length === 0) return 0;
  const ph = ids.map(() => "?").join(",");
  const rows = conn
    .execute(
      `SELECT * FROM player_treasures
       WHERE player_id = ? AND treasure_model_id IN (${ph}) AND stack_num > 1`,
      [pid, ...ids]
    )
    .fetchall();
  let folded = 0;
  for (const row of rows) {
    const mid = toInt(row.treasure_model_id, 0);
    const base = EXP_TREASURE_BASE_EXP[mid];
    if (!base) continue;
    const stackNum = normStackNum(row.stack_num, 1);
    if (stackNum <= 1) continue;
    const curExp = Math.max(0, toInt(row.exp, 0));
    const total = Math.min(MAX_STACK_NUM, stackNum * (base + curExp));
    const nextExp = Math.max(0, total - base);
    conn.execute(
      "UPDATE player_treasures SET exp = ?, stack_num = 1 WHERE id = ? AND player_id = ?",
      [nextExp, row.id, pid]
    );
    emitAvatarEntityDelta(
      avatar,
      "Treasure",
      serializeTreasureRow({ ...row, exp: nextExp, stack_num: 1 }),
      { isNew: false }
    );
    folded += 1;
  }
  return folded;
}

export function mergeExpBooks(conn, playerId, { modelId, addExp = 0, newRowId = null, avatar = null } = {}) {
  const pid = String(playerId || "");
  const mid = toInt(modelId, 0);
  if (!pid || !isExpTreasureModelId(mid)) return null;
  const base = EXP_TREASURE_BASE_EXP[mid];
  const extraExp = Math.max(0, Math.trunc(Number(addExp) || 0));
  const prot = getProtectedEntitySets(conn, pid, { kinds: new Set(["Treasure"]) }).Treasure;
  const rows = conn
    .execute(
      `SELECT * FROM player_treasures
       WHERE player_id = ? AND treasure_model_id = ? AND lv = 0 AND step = 0
       ORDER BY rowid ASC`,
      [pid, mid]
    )
    .fetchall();
  const candidates = rows.filter((r) => !prot.has(String(r.id)));

  let keeper = null;
  let keeperExp = -1;
  let total = extraExp;
  for (const r of candidates) {
    const rExp = Math.max(0, toInt(r.exp, 0));
    const rNum = normStackNum(r.stack_num, 1);
    total += rNum * (base + rExp);
    if (!keeper || rExp > keeperExp) {
      keeper = r;
      keeperExp = rExp;
    }
  }
  total = Math.min(MAX_STACK_NUM, total);
  if (total <= 0) return null;

  const nextExp = Math.max(0, total - base);

  if (!keeper) {
    const tid = newRowId ? String(newRowId) : nextSeqId(conn, "treasure");
    conn.execute(
      `INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp, stack_num)
       VALUES (?, ?, ?, 0, 0, ?, 1)`,
      [tid, pid, mid, nextExp]
    );
    const item = serializeTreasureRow({
      id: tid, treasure_model_id: mid, lv: 0, step: 0, exp: nextExp, stack_num: 1,
    });
    emitAvatarEntityDelta(avatar, "Treasure", item, { isNew: true });
    return { item, isNew: true, deletedIds: [] };
  }

  const deletedIds = [];
  for (const r of candidates) {
    if (String(r.id) !== String(keeper.id)) {
      const delId = String(r.id);
      conn.execute("DELETE FROM player_treasures WHERE id = ? AND player_id = ?", [r.id, pid]);
      deletedIds.push(delId);
      emitAvatarEntityDelta(avatar, "Treasure", null, { deletedId: delId });
    }
  }

  const keeperNum = normStackNum(keeper.stack_num, 1);
  if (deletedIds.length === 0 && keeperNum === 1 && extraExp === 0 && toInt(keeper.exp, 0) === nextExp) {
    return { item: serializeTreasureRow(keeper), isNew: false, deletedIds: [] };
  }

  conn.execute(
    "UPDATE player_treasures SET exp = ?, stack_num = 1 WHERE id = ? AND player_id = ?",
    [nextExp, keeper.id, pid]
  );
  const item = serializeTreasureRow({ ...keeper, exp: nextExp, stack_num: 1 });
  emitAvatarEntityDelta(avatar, "Treasure", item, { isNew: false });
  return { item, isNew: false, deletedIds };
}

function hydrateGemObj(modelId, num = 1, id = null) {
  const mid = toInt(modelId, 20001001) || 20001001;
  const gemType = ((Math.floor(mid / 1000) % 10) + 10) % 10 || 1;
  const lv = ((mid % 1000) + 1000) % 1000 || 1;
  return {
    Id: id ? String(id) : nextNumericEntityId("5"),
    ModelId: mid,
    Lv: lv,
    Limit: gemType,
    GemType: gemType,
    Num: normStackNum(num, 1),
  };
}

function hydrateWarfareSpiritObj(modelId, entry = null, num = 1, id = null) {
  const mid = toInt(modelId ?? entry?.WarfarespiritModelId ?? entry?.ModelId, 25020001) || 25020001;
  const lv = Math.max(0, toInt(entry?.Lv, 0));
  const expVal = Math.max(0, toInt(entry?.Exp ?? entry?.EXP, 0));
  return {
    Id: id ? String(id) : nextNumericEntityId("8"),
    WarfarespiritModelId: mid,
    ModelId: mid,
    Lv: lv,
    Exp: expVal,
    EXP: expVal,
    Num: normStackNum(num, 1),
  };
}

function computeHeroBaseStats(hmid, lv = 1) {
  const hm = HERO_MODELS[hmid] || {};
  if (hmid === 12011005) {
    return { hp: 5000, ap: 1200, df: 400 };
  }
  const effLv = apk_story_fap_engine.effective_hero_lv(lv);
  return {
    hp: Math.trunc(Number(hm.HPBase ?? 700) + Number(hm.HPUp ?? 70) * Math.max(0, effLv - 1)),
    ap: Math.trunc(Number(hm.APBase ?? 100) + Number(hm.APUp ?? 10) * Math.max(0, effLv - 1)),
    df: Math.trunc(Number(hm.DEFBase ?? 33) + Number(hm.DEFUp ?? 3) * Math.max(0, effLv - 1)),
  };
}

// ---------------------------------------------------------------------------
// 1. O(1) Stacked Grant
// ---------------------------------------------------------------------------

/**
 * Grants `qty` units of `kind` + `modelId` in O(1):
 * - Merges into an existing fresh unequipped stack of the same ModelId if one exists
 *   (and `entry` carries default fresh stats).
 * - Otherwise inserts 1 new row/object with `stack_num` / `Num = qty`.
 */
export function grantStackedEntity(conn, playerId, kind, modelId, qty = 1, opts = {}) {
  const k = canonicalKind(kind);
  const pid = String(playerId || "");
  const amount = Math.min(MAX_STACK_NUM, Math.max(1, toInt(qty, 1)));
  const entry = opts.entry && typeof opts.entry === "object" ? opts.entry : {};
  const stateCache = opts.stateCache instanceof Map ? opts.stateCache : null;
  const dirtyStates = opts.dirtyStates instanceof Set ? opts.dirtyStates : null;
  const excludeIds = opts.excludeIds instanceof Set ? opts.excludeIds : null;
  const avatar = opts.avatar && typeof opts.avatar === "object" ? opts.avatar : null;

  const protSet = opts.protectedSet instanceof Set
    ? opts.protectedSet
    : getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set([k]) })[k];

  const isExcluded = (id) => {
    const s = String(id || "");
    return Boolean((protSet && protSet.has(s)) || (excludeIds && excludeIds.has(s)));
  };

  switch (k) {
    case "Hero": {
      const mid = toInt(modelId, 0);
      const lv = Math.max(1, toInt(entry.Lv, 1));
      const step = Math.max(0, toInt(entry.Step, 0));
      const canMerge = lv === 1 && step === 0 && !entry.Id;
      if (canMerge) {
        const cands = conn
          .execute(
            `SELECT * FROM player_heroes
             WHERE player_id = ? AND hero_model_id = ? AND lv <= 1 AND step = 0 AND lianti_lv = 0 AND warfare_color_lv = 0
             ORDER BY rowid ASC`,
            [pid, mid]
          )
          .fetchall();
        const existing = cands.find((r) => !isExcluded(r.id));
        if (existing) {
          const nextNum = safeAddStack(normStackNum(existing.stack_num, 1), amount);
          conn.execute(
            "UPDATE player_heroes SET stack_num = ? WHERE id = ? AND player_id = ?",
            [nextNum, existing.id, pid]
          );
          const item = serializeHeroRowBasic({ ...existing, stack_num: nextNum });
          emitAvatarEntityDelta(avatar, "Hero", item, { isNew: false });
          return { item, isNew: false, id: item.Id, num: nextNum, avatarKey: "HeroInfo" };
        }
      }
      const hid = entry.Id ? String(entry.Id) : nextSeqId(conn, "hero");
      const { hp, ap, df } = computeHeroBaseStats(mid, lv);
      const skills = [{ id: mid * 10 + 1, level: 1 }];
      conn.execute(
        `INSERT INTO player_heroes (id, player_id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, hp, ap, def, skills_json, stack_num)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)`,
        [hid, pid, mid, lv, step, hp, ap, df, JSON.stringify(skills), amount]
      );
      const item = serializeHeroRowBasic({
        id: hid, hero_model_id: mid, lv, step, lianti_lv: 0, warfare_color_lv: 0, hp, ap, def: df, skills_json: JSON.stringify(skills), stack_num: amount,
      });
      emitAvatarEntityDelta(avatar, "Hero", item, { isNew: true });
      return { item, isNew: true, id: item.Id, num: amount, avatarKey: "HeroInfo" };
    }

    case "Equip": {
      const mid = toInt(modelId, 0);
      const lv = Math.max(0, toInt(entry.Lv, 0));
      const step = Math.max(0, toInt(entry.Step, 0));
      const gold = Math.max(0, toInt(entry.Gold, 0));
      const canMerge = lv === 0 && step === 0 && gold === 0 && !entry.Id;
      if (canMerge) {
        const cands = conn
          .execute(
            `SELECT * FROM player_equips
             WHERE player_id = ? AND equip_model_id = ? AND lv = 0 AND step = 0 AND gold = 0
             ORDER BY rowid ASC`,
            [pid, mid]
          )
          .fetchall();
        const existing = cands.find((r) => !isExcluded(r.id));
        if (existing) {
          const nextNum = safeAddStack(normStackNum(existing.stack_num, 1), amount);
          conn.execute(
            "UPDATE player_equips SET stack_num = ? WHERE id = ? AND player_id = ?",
            [nextNum, existing.id, pid]
          );
          const item = serializeEquipRow({ ...existing, stack_num: nextNum });
          emitAvatarEntityDelta(avatar, "Equip", item, { isNew: false });
          return { item, isNew: false, id: item.Id, num: nextNum, avatarKey: "EquipInfo" };
        }
      }
      const eid = entry.Id ? String(entry.Id) : nextSeqId(conn, "equip");
      const apExtra = toInt(entry.APExtra, 0);
      const hpExtra = toInt(entry.HPExtra, 0);
      const defExtra = toInt(entry.DEFExtra, 0);
      conn.execute(
        `INSERT INTO player_equips (id, player_id, equip_model_id, lv, step, gold, ap_extra, hp_extra, def_extra, stack_num)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [eid, pid, mid, lv, step, gold, apExtra, hpExtra, defExtra, amount]
      );
      const item = serializeEquipRow({
        id: eid, equip_model_id: mid, lv, step, gold, ap_extra: apExtra, hp_extra: hpExtra, def_extra: defExtra, stack_num: amount,
      });
      emitAvatarEntityDelta(avatar, "Equip", item, { isNew: true });
      return { item, isNew: true, id: item.Id, num: amount, avatarKey: "EquipInfo" };
    }

    case "Treasure": {
      const mid = toInt(modelId, 0);
      const lv = Math.max(0, toInt(entry.Lv, 0));
      const step = Math.max(0, toInt(entry.Step, 0));
      const exp = Math.max(0, toInt(entry.EXP ?? entry.Exp, 0));
      if (isExpTreasureModelId(mid) && lv === 0 && step === 0) {
        const base = EXP_TREASURE_BASE_EXP[mid];
        const addExp = Math.min(MAX_STACK_NUM, amount * (base + exp));
        if (entry.Id) {
          const tid = String(entry.Id);
          const rowExp = Math.max(0, addExp - base);
          conn.execute(
            `INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp, stack_num)
             VALUES (?, ?, ?, 0, 0, ?, 1)`,
            [tid, pid, mid, rowExp]
          );
          const item = serializeTreasureRow({
            id: tid, treasure_model_id: mid, lv: 0, step: 0, exp: rowExp, stack_num: 1,
          });
          emitAvatarEntityDelta(avatar, "Treasure", item, { isNew: true });
          return { item, isNew: true, id: item.Id, num: 1, avatarKey: "TreasureInfo" };
        }
        const merged = mergeExpBooks(conn, pid, { modelId: mid, addExp, avatar });
        return { item: merged.item, isNew: merged.isNew, id: merged.item.Id, num: 1, avatarKey: "TreasureInfo" };
      }
      const canMerge = !isExpTreasureModelId(mid) && lv === 0 && step === 0 && exp === 0 && !entry.Id;
      if (canMerge) {
        const cands = conn
          .execute(
            `SELECT * FROM player_treasures
             WHERE player_id = ? AND treasure_model_id = ? AND lv = 0 AND step = 0 AND exp = 0
             ORDER BY rowid ASC`,
            [pid, mid]
          )
          .fetchall();
        const existing = cands.find((r) => !isExcluded(r.id));
        if (existing) {
          const nextNum = safeAddStack(normStackNum(existing.stack_num, 1), amount);
          conn.execute(
            "UPDATE player_treasures SET stack_num = ? WHERE id = ? AND player_id = ?",
            [nextNum, existing.id, pid]
          );
          const item = serializeTreasureRow({ ...existing, stack_num: nextNum });
          emitAvatarEntityDelta(avatar, "Treasure", item, { isNew: false });
          return { item, isNew: false, id: item.Id, num: nextNum, avatarKey: "TreasureInfo" };
        }
      }
      const tid = entry.Id ? String(entry.Id) : nextSeqId(conn, "treasure");
      conn.execute(
        `INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp, stack_num)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [tid, pid, mid, lv, step, exp, isExpTreasureModelId(mid) ? 1 : amount]
      );
      const item = serializeTreasureRow({
        id: tid, treasure_model_id: mid, lv, step, exp, stack_num: isExpTreasureModelId(mid) ? 1 : amount,
      });
      emitAvatarEntityDelta(avatar, "Treasure", item, { isNew: true });
      return { item, isNew: true, id: item.Id, num: item.Num, avatarKey: "TreasureInfo" };
    }

    case "Pet": {
      const mid = toInt(modelId, 24010101) || 24010101;
      const petState = loadFeatureJson(conn, pid, "pet", () => ({
        Pets: [],
        PetFormationInfo: { FormationStr: "1,2,3,4,5,6" },
        MigratedToPet2: true,
      }), stateCache);
      if (!Array.isArray(petState.Pets)) petState.Pets = [];
      const lv = Math.max(1, toInt(entry.Lv, 1));
      const layer = toInt(entry.Layer, 0);
      const canUseTalNum = toInt(entry.CanUseTalNum, 0);
      const totalNum = toInt(entry.TotalNum, 0);
      const buffId = toInt(entry.BuffId, 0);
      const talList = Array.isArray(entry.TalentInfoList) ? entry.TalentInfoList : [];
      const isFreshGrant = lv === 1 && layer === 0 && canUseTalNum === 0 && totalNum === 0 && buffId === 0 && talList.length === 0 && !entry.Id;
      if (isFreshGrant) {
        const existing = petState.Pets.find(
          (p) => p && toInt(p.ModelId, 0) === mid && !isExcluded(p.Id) && isFreshPetObj(p, protSet)
        );
        if (existing) {
          existing.Num = safeAddStack(normStackNum(existing.Num, 1), amount);
          saveFeatureJson(conn, pid, "pet", petState, { stateCache, dirtyStates });
          emitAvatarEntityDelta(avatar, "Pet", existing, { isNew: false });
          return { item: existing, isNew: false, id: String(existing.Id), num: existing.Num, avatarKey: "ModPet" };
        }
      }
      const petObj = {
        Id: entry.Id ? String(entry.Id) : nextNumericEntityId("6"),
        ModelId: mid,
        Lv: lv,
        Layer: layer,
        CanUseTalNum: canUseTalNum,
        TotalNum: totalNum,
        BuffId: buffId,
        TalentInfoList: talList,
        Num: amount,
      };
      petState.Pets.push(petObj);
      saveFeatureJson(conn, pid, "pet", petState, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Pet", petObj, { isNew: true });
      return { item: petObj, isNew: true, id: String(petObj.Id), num: amount, avatarKey: "AddPet" };
    }

    case "Gem": {
      const mid = toInt(modelId, 20001001) || 20001001;
      const gemsState = loadFeatureJson(conn, pid, "gems", () => ({ GemInfo: [] }), stateCache);
      if (!Array.isArray(gemsState.GemInfo)) gemsState.GemInfo = [];
      if (!entry.Id) {
        const existing = gemsState.GemInfo.find(
          (g) => g && toInt(g.ModelId ?? g.GemModelId, 0) === mid && !isExcluded(g.Id)
        );
        if (existing) {
          existing.Num = safeAddStack(normStackNum(existing.Num, 1), amount);
          saveFeatureJson(conn, pid, "gems", gemsState, { stateCache, dirtyStates });
          emitAvatarEntityDelta(avatar, "Gem", existing, { isNew: false });
          return { item: existing, isNew: false, id: String(existing.Id), num: existing.Num, avatarKey: "GemInfo" };
        }
      }
      const gemObj = hydrateGemObj(mid, amount, entry.Id || null);
      gemsState.GemInfo.push(gemObj);
      saveFeatureJson(conn, pid, "gems", gemsState, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Gem", gemObj, { isNew: true });
      return { item: gemObj, isNew: true, id: String(gemObj.Id), num: amount, avatarKey: "GemInfo" };
    }

    case "WarfareSpirit": {
      const mid = toInt(modelId, 25020001) || 25020001;
      const wsState = loadFeatureJson(conn, pid, "warfarespirit", () => ({ Items: [] }), stateCache);
      if (!Array.isArray(wsState.Items)) wsState.Items = [];
      const lv = Math.max(0, toInt(entry.Lv, 0));
      const expVal = Math.max(0, toInt(entry.Exp ?? entry.EXP, 0));
      const isFreshGrant = lv === 0 && expVal === 0 && !entry.Id;
      if (isFreshGrant) {
        const existing = wsState.Items.find(
          (sp) => sp && toInt(sp.ModelId ?? sp.WarfarespiritModelId, 0) === mid && !isExcluded(sp.Id) && isFreshWarfareSpiritObj(sp, protSet)
        );
        if (existing) {
          existing.Num = safeAddStack(normStackNum(existing.Num, 1), amount);
          saveFeatureJson(conn, pid, "warfarespirit", wsState, { stateCache, dirtyStates });
          emitAvatarEntityDelta(avatar, "WarfareSpirit", existing, { isNew: false });
          return { item: existing, isNew: false, id: String(existing.Id), num: existing.Num, avatarKey: "WarfarespiritInfo" };
        }
      }
      const wsObj = hydrateWarfareSpiritObj(mid, entry, amount, entry.Id || null);
      wsState.Items.push(wsObj);
      saveFeatureJson(conn, pid, "warfarespirit", wsState, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "WarfareSpirit", wsObj, { isNew: true });
      return { item: wsObj, isNew: true, id: String(wsObj.Id), num: amount, avatarKey: "WarfarespiritInfo" };
    }

    case "Zhenjue": {
      const mid = toInt(modelId, 18010101) || 18010101;
      const zjState = loadFeatureJson(conn, pid, "v600_zhenjue", () => ({ Items: [] }), stateCache);
      if (!Array.isArray(zjState.Items)) zjState.Items = [];
      const step = toInt(entry.Step, 0);
      const upRec = toInt(entry.UpAttrRecord, 0);
      const upData = entry.UpAttrData && typeof entry.UpAttrData === "object" ? entry.UpAttrData : {};
      const upTmp = entry.UpAttrDataTemp && typeof entry.UpAttrDataTemp === "object" ? entry.UpAttrDataTemp : {};
      const isFreshGrant = step === 0 && upRec === 0 && !hasOwnEntries(upData) && !hasOwnEntries(upTmp) && !entry.Id;
      if (isFreshGrant) {
        const existing = zjState.Items.find(
          (z) => z && toInt(z.ModelId, 0) === mid && !isExcluded(z.Id) && isFreshZhenjueObj(z, protSet)
        );
        if (existing) {
          existing.Num = safeAddStack(normStackNum(existing.Num, 1), amount);
          saveFeatureJson(conn, pid, "v600_zhenjue", zjState, { stateCache, dirtyStates });
          emitAvatarEntityDelta(avatar, "Zhenjue", withZhenjueRefineDefaults(existing), { isNew: false });
          return { item: existing, isNew: false, id: String(existing.Id), num: existing.Num, avatarKey: "ZhenjueInfo" };
        }
      }
      const zjObj = {
        Id: entry.Id ? String(entry.Id) : nextNumericEntityId("7"),
        ModelId: mid,
        Step: step,
        UpAttrRecord: upRec,
        UpAttrData: upData,
        UpAttrDataTemp: upTmp,
        Num: amount,
      };
      zjState.Items.push(zjObj);
      saveFeatureJson(conn, pid, "v600_zhenjue", zjState, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Zhenjue", withZhenjueRefineDefaults(zjObj), { isNew: true });
      return { item: zjObj, isNew: true, id: String(zjObj.Id), num: amount, avatarKey: "ZhenjueInfo" };
    }

    case "Chip": {
      const mid = toInt(modelId, 28010001) || 28010001;
      const chipState = loadFeatureJson(conn, pid, "v600_chips", () => ({ Chips: [] }), stateCache);
      if (!Array.isArray(chipState.Chips)) chipState.Chips = [];
      const chipLv = Math.max(1, toInt(entry.ChipLv ?? entry.Lv, 1));
      const chipExp = toInt(entry.ChipExp, 0);
      const mountMid = toInt(entry.MountModelId, 0);
      const isFreshGrant = chipLv === 1 && chipExp === 0 && mountMid === 0 && !(entry.ChipId || entry.Id);
      if (isFreshGrant) {
        const existing = chipState.Chips.find(
          (c) => c && toInt(c.ChipModelId ?? c.ModelId, 0) === mid && !isExcluded(c.ChipId ?? c.Id) && isFreshChipObj(c, protSet)
        );
        if (existing) {
          existing.Num = safeAddStack(normStackNum(existing.Num, 1), amount);
          saveFeatureJson(conn, pid, "v600_chips", chipState, { stateCache, dirtyStates });
          emitAvatarEntityDelta(avatar, "Chip", existing, { isNew: false });
          return { item: existing, isNew: false, id: String(existing.ChipId ?? existing.Id), num: existing.Num, avatarKey: "ChipInfo" };
        }
      }
      const chipObj = {
        ChipId: (entry.ChipId || entry.Id) ? String(entry.ChipId || entry.Id) : nextNumericEntityId("85"),
        ChipModelId: mid,
        ChipLv: chipLv,
        Lv: chipLv,
        ChipExp: chipExp,
        MountModelId: mountMid,
        Num: amount,
      };
      chipState.Chips.push(chipObj);
      saveFeatureJson(conn, pid, "v600_chips", chipState, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Chip", chipObj, { isNew: true });
      return { item: chipObj, isNew: true, id: String(chipObj.ChipId), num: amount, avatarKey: "ChipInfo" };
    }

    case "GodindiaBig": {
      const mid = toInt(modelId, 30000004) || 30000004;
      const giState = loadFeatureJson(conn, pid, "v600_godindia", () => ({ Big: [], Small: [] }), stateCache);
      if (!Array.isArray(giState.Big)) giState.Big = [];
      const lv = Math.max(1, toInt(entry.Lv, 1));
      const exp = toInt(entry.Exp, 0);
      const talStr = String(entry.TalIDStr || "");
      const talList = Array.isArray(entry.TalList) ? entry.TalList : [];
      const resetTalList = Array.isArray(entry.ResetTalList) ? entry.ResetTalList : [];
      const isFreshGrant = lv === 1 && exp === 0 && !talStr && talList.length === 0 && resetTalList.length === 0 && !entry.Id;
      if (isFreshGrant) {
        const existing = giState.Big.find(
          (b) => b && toInt(b.ModelId, 0) === mid && !isExcluded(b.Id) && isFreshGodindiaBigObj(b, protSet)
        );
        if (existing) {
          existing.Num = safeAddStack(normStackNum(existing.Num, 1), amount);
          saveFeatureJson(conn, pid, "v600_godindia", giState, { stateCache, dirtyStates });
          emitAvatarEntityDelta(avatar, "GodindiaBig", existing, { isNew: false, fullGodindiaList: giState.Big });
          return { item: existing, isNew: false, id: String(existing.Id), num: existing.Num, avatarKey: "GodindiaBig" };
        }
      }
      const bigObj = {
        Id: entry.Id ? String(entry.Id) : nextNumericEntityId("86"),
        ModelId: mid,
        Lv: lv,
        Exp: exp,
        TalIDStr: talStr,
        TalList: talList,
        ResetTalList: resetTalList,
        Num: amount,
      };
      giState.Big.push(bigObj);
      saveFeatureJson(conn, pid, "v600_godindia", giState, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "GodindiaBig", bigObj, { isNew: true, fullGodindiaList: giState.Big });
      return { item: bigObj, isNew: true, id: String(bigObj.Id), num: amount, avatarKey: "GodindiaBig" };
    }

    case "GodindiaSmall": {
      const mid = toInt(modelId, 30011001) || 30011001;
      const upAttrR = toInt(entry.UpAttrR, 10000);
      const giState = loadFeatureJson(conn, pid, "v600_godindia", () => ({ Big: [], Small: [] }), stateCache);
      if (!Array.isArray(giState.Small)) giState.Small = [];
      if (!entry.Id) {
        const existing = giState.Small.find(
          (sm) => sm && toInt(sm.ModelId, 0) === mid && toInt(sm.UpAttrR, 10000) === upAttrR && !isExcluded(sm.Id)
        );
        if (existing) {
          existing.Num = safeAddStack(normStackNum(existing.Num, 1), amount);
          saveFeatureJson(conn, pid, "v600_godindia", giState, { stateCache, dirtyStates });
          emitAvatarEntityDelta(avatar, "GodindiaSmall", existing, { isNew: false, fullGodindiaList: giState.Small });
          return { item: existing, isNew: false, id: String(existing.Id), num: existing.Num, avatarKey: "GodindiaSmall" };
        }
      }
      const smallObj = {
        Id: entry.Id ? String(entry.Id) : nextNumericEntityId("86"),
        ModelId: mid,
        UpAttrR: upAttrR,
        Num: amount,
      };
      giState.Small.push(smallObj);
      saveFeatureJson(conn, pid, "v600_godindia", giState, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "GodindiaSmall", smallObj, { isNew: true, fullGodindiaList: giState.Small });
      return { item: smallObj, isNew: true, id: String(smallObj.Id), num: amount, avatarKey: "GodindiaSmall" };
    }

    default:
      return { item: null, isNew: false, id: "", num: 0, avatarKey: "" };
  }
}

// ---------------------------------------------------------------------------
// 2. Keep-ID Split-on-Use (Zero Dupe)
// ---------------------------------------------------------------------------

/**
 * Splits a stacked entity (`Num > 1`) BEFORE equipping / upgrading / mutating it:
 * - Keeps `entityId` at `Num = 1` (so the caller's subsequent UPDATE / slot bind works unchanged).
 * - Moves `Num - 1` into a spare stack (merged into another eligible unequipped stack of the
 *   same ModelId, or a newly allocated spare ID).
 * - If `opts.avatar` is provided, emits the spare stack delta into `opts.avatar`.
 * - For JSON entity kinds where caller already loaded `opts.stateObj`, mutates `opts.stateObj`
 *   in place (and only saves to DB if `opts.autoSave !== false` and no `dirtyStates` passed).
 */
export function splitStackForSingleUse(conn, playerId, kind, entityId, opts = {}) {
  const k = canonicalKind(kind);
  const pid = String(playerId || "");
  const targetId = String(entityId || "");
  if (!pid || !targetId) return { split: false, targetId, spareObj: null, avatarKey: "" };

  const avatar = opts.avatar && typeof opts.avatar === "object" ? opts.avatar : null;
  const excludeIds = new Set(opts.excludeIds ? [...opts.excludeIds].map(String) : []);
  excludeIds.add(targetId);

  const stateCache = opts.stateCache instanceof Map ? opts.stateCache : null;
  const dirtyStates = opts.dirtyStates instanceof Set ? opts.dirtyStates : null;
  const autoSave = opts.autoSave !== false;

  switch (k) {
    case "Hero": {
      const row = conn
        .execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [targetId, pid])
        .fetchone();
      if (!row) return { split: false, targetId, spareObj: null, avatarKey: "HeroInfo" };
      const curNum = normStackNum(row.stack_num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "HeroInfo" };

      const rem = curNum - 1;
      conn.execute("UPDATE player_heroes SET stack_num = 1 WHERE id = ? AND player_id = ?", [targetId, pid]);

      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["Hero"]) }).Hero;
      const mid = toInt(row.hero_model_id, 0);
      const isFresh = toInt(row.lv, 1) <= 1 && toInt(row.step, 0) === 0 && toInt(row.lianti_lv, 0) === 0 && toInt(row.warfare_color_lv, 0) === 0;
      let spareRow = null;
      if (isFresh) {
        const cands = conn
          .execute(
            `SELECT * FROM player_heroes
             WHERE player_id = ? AND hero_model_id = ? AND id != ? AND lv <= 1 AND step = 0 AND lianti_lv = 0 AND warfare_color_lv = 0
             ORDER BY rowid ASC`,
            [pid, mid, targetId]
          )
          .fetchall();
        spareRow = cands.find((r) => !protSet.has(String(r.id)) && !excludeIds.has(String(r.id))) || null;
      }

      let spareObj;
      let spareIsNew = false;
      if (spareRow) {
        const nextNum = safeAddStack(normStackNum(spareRow.stack_num, 1), rem);
        conn.execute("UPDATE player_heroes SET stack_num = ? WHERE id = ? AND player_id = ?", [nextNum, spareRow.id, pid]);
        spareObj = serializeHeroRowBasic({ ...spareRow, stack_num: nextNum });
      } else {
        spareIsNew = true;
        const spareId = nextSeqId(conn, "hero");
        conn.execute(
          `INSERT INTO player_heroes (id, player_id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, hp, ap, def, skills_json, stack_num)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [spareId, pid, mid, row.lv, row.step, row.lianti_lv, row.warfare_color_lv, row.hp, row.ap, row.def, row.skills_json, rem]
        );
        spareObj = serializeHeroRowBasic({ ...row, id: spareId, stack_num: rem });
      }
      if (opts.emitTarget !== false) {
        emitAvatarEntityDelta(avatar, "Hero", serializeHeroRowBasic({ ...row, stack_num: 1 }), { isNew: false });
      }
      emitAvatarEntityDelta(avatar, "Hero", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "HeroInfo" };
    }

    case "Equip": {
      const row = conn
        .execute("SELECT * FROM player_equips WHERE id = ? AND player_id = ?", [targetId, pid])
        .fetchone();
      if (!row) return { split: false, targetId, spareObj: null, avatarKey: "EquipInfo" };
      const curNum = normStackNum(row.stack_num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "EquipInfo" };

      const rem = curNum - 1;
      conn.execute("UPDATE player_equips SET stack_num = 1 WHERE id = ? AND player_id = ?", [targetId, pid]);

      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["Equip"]) }).Equip;
      const mid = toInt(row.equip_model_id, 0);
      const isFresh = toInt(row.lv, 0) === 0 && toInt(row.step, 0) === 0 && toInt(row.gold, 0) === 0;
      let spareRow = null;
      if (isFresh) {
        const cands = conn
          .execute(
            `SELECT * FROM player_equips
             WHERE player_id = ? AND equip_model_id = ? AND id != ? AND lv = 0 AND step = 0 AND gold = 0
             ORDER BY rowid ASC`,
            [pid, mid, targetId]
          )
          .fetchall();
        spareRow = cands.find((r) => !protSet.has(String(r.id)) && !excludeIds.has(String(r.id))) || null;
      }

      let spareObj;
      let spareIsNew = false;
      if (spareRow) {
        const nextNum = safeAddStack(normStackNum(spareRow.stack_num, 1), rem);
        conn.execute("UPDATE player_equips SET stack_num = ? WHERE id = ? AND player_id = ?", [nextNum, spareRow.id, pid]);
        spareObj = serializeEquipRow({ ...spareRow, stack_num: nextNum });
      } else {
        spareIsNew = true;
        const spareId = nextSeqId(conn, "equip");
        conn.execute(
          `INSERT INTO player_equips (id, player_id, equip_model_id, lv, step, gold, ap_extra, hp_extra, def_extra, stack_num)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [spareId, pid, mid, row.lv, row.step, row.gold, row.ap_extra, row.hp_extra, row.def_extra, rem]
        );
        spareObj = serializeEquipRow({ ...row, id: spareId, stack_num: rem });
      }
      if (opts.emitTarget !== false) {
        emitAvatarEntityDelta(avatar, "Equip", serializeEquipRow({ ...row, stack_num: 1 }), { isNew: false });
      }
      emitAvatarEntityDelta(avatar, "Equip", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "EquipInfo" };
    }

    case "Treasure": {
      const row = conn
        .execute("SELECT * FROM player_treasures WHERE id = ? AND player_id = ?", [targetId, pid])
        .fetchone();
      if (!row) return { split: false, targetId, spareObj: null, avatarKey: "TreasureInfo" };
      const mid = toInt(row.treasure_model_id, 0);
      if (isExpTreasureModelId(mid)) return { split: false, targetId, spareObj: null, avatarKey: "TreasureInfo" };
      const curNum = normStackNum(row.stack_num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "TreasureInfo" };

      const rem = curNum - 1;
      conn.execute("UPDATE player_treasures SET stack_num = 1 WHERE id = ? AND player_id = ?", [targetId, pid]);

      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["Treasure"]) }).Treasure;
      const isFresh = toInt(row.lv, 0) === 0 && toInt(row.step, 0) === 0 && toInt(row.exp, 0) === 0;
      let spareRow = null;
      if (isFresh) {
        const cands = conn
          .execute(
            `SELECT * FROM player_treasures
             WHERE player_id = ? AND treasure_model_id = ? AND id != ? AND lv = 0 AND step = 0 AND exp = 0
             ORDER BY rowid ASC`,
            [pid, mid, targetId]
          )
          .fetchall();
        spareRow = cands.find((r) => !protSet.has(String(r.id)) && !excludeIds.has(String(r.id))) || null;
      }

      let spareObj;
      let spareIsNew = false;
      if (spareRow) {
        const nextNum = safeAddStack(normStackNum(spareRow.stack_num, 1), rem);
        conn.execute("UPDATE player_treasures SET stack_num = ? WHERE id = ? AND player_id = ?", [nextNum, spareRow.id, pid]);
        spareObj = serializeTreasureRow({ ...spareRow, stack_num: nextNum });
      } else {
        spareIsNew = true;
        const spareId = nextSeqId(conn, "treasure");
        conn.execute(
          `INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp, stack_num)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [spareId, pid, mid, row.lv, row.step, row.exp, rem]
        );
        spareObj = serializeTreasureRow({ ...row, id: spareId, stack_num: rem });
      }
      if (opts.emitTarget !== false) {
        emitAvatarEntityDelta(avatar, "Treasure", serializeTreasureRow({ ...row, stack_num: 1 }), { isNew: false });
      }
      emitAvatarEntityDelta(avatar, "Treasure", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "TreasureInfo" };
    }

    case "Pet": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "pet", () => ({ Pets: [] }), stateCache);
      if (!Array.isArray(stateObj.Pets)) return { split: false, targetId, spareObj: null, avatarKey: "ModPet" };
      const target = stateObj.Pets.find((p) => p && String(p.Id) === targetId);
      if (!target) return { split: false, targetId, spareObj: null, avatarKey: "ModPet" };
      const curNum = normStackNum(target.Num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "ModPet" };

      const rem = curNum - 1;
      target.Num = 1;
      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["Pet"]) }).Pet;
      const mid = toInt(target.ModelId, 0);
      let spareObj = null;
      let spareIsNew = false;
      if (isFreshPetObj(target, null)) {
        spareObj = stateObj.Pets.find(
          (p) => p && String(p.Id) !== targetId && toInt(p.ModelId, 0) === mid && !protSet.has(String(p.Id)) && !excludeIds.has(String(p.Id)) && isFreshPetObj(p, protSet)
        ) || null;
      }
      if (spareObj) {
        spareObj.Num = safeAddStack(normStackNum(spareObj.Num, 1), rem);
      } else {
        spareIsNew = true;
        spareObj = {
          ...target,
          TalentInfoList: Array.isArray(target.TalentInfoList) ? target.TalentInfoList.map((t) => ({ ...t })) : [],
          Id: nextNumericEntityId("6"),
          Num: rem,
        };
        stateObj.Pets.push(spareObj);
      }
      if (autoSave) saveFeatureJson(conn, pid, "pet", stateObj, { stateCache, dirtyStates });
      if (opts.emitTarget !== false) emitAvatarEntityDelta(avatar, "Pet", target, { isNew: false });
      emitAvatarEntityDelta(avatar, "Pet", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: spareIsNew ? "AddPet" : "ModPet" };
    }

    case "Gem": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "gems", () => ({ GemInfo: [] }), stateCache);
      if (!Array.isArray(stateObj.GemInfo)) return { split: false, targetId, spareObj: null, avatarKey: "GemInfo" };
      const target = stateObj.GemInfo.find((g) => g && String(g.Id) === targetId);
      if (!target) return { split: false, targetId, spareObj: null, avatarKey: "GemInfo" };
      const curNum = normStackNum(target.Num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "GemInfo" };

      const rem = curNum - 1;
      target.Num = 1;
      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["Gem"]) }).Gem;
      const mid = toInt(target.ModelId ?? target.GemModelId, 0);
      let spareObj = stateObj.GemInfo.find(
        (g) => g && String(g.Id) !== targetId && toInt(g.ModelId ?? g.GemModelId, 0) === mid && !protSet.has(String(g.Id)) && !excludeIds.has(String(g.Id))
      ) || null;
      let spareIsNew = false;
      if (spareObj) {
        spareObj.Num = safeAddStack(normStackNum(spareObj.Num, 1), rem);
      } else {
        spareIsNew = true;
        spareObj = hydrateGemObj(mid, rem);
        stateObj.GemInfo.push(spareObj);
      }
      if (autoSave) saveFeatureJson(conn, pid, "gems", stateObj, { stateCache, dirtyStates });
      if (opts.emitTarget !== false) emitAvatarEntityDelta(avatar, "Gem", target, { isNew: false });
      emitAvatarEntityDelta(avatar, "Gem", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "GemInfo" };
    }

    case "WarfareSpirit": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "warfarespirit", () => ({ Items: [] }), stateCache);
      if (!Array.isArray(stateObj.Items)) return { split: false, targetId, spareObj: null, avatarKey: "WarfarespiritInfo" };
      const target = stateObj.Items.find((sp) => sp && String(sp.Id) === targetId);
      if (!target) return { split: false, targetId, spareObj: null, avatarKey: "WarfarespiritInfo" };
      const curNum = normStackNum(target.Num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "WarfarespiritInfo" };

      const rem = curNum - 1;
      target.Num = 1;
      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["WarfareSpirit"]) }).WarfareSpirit;
      const mid = toInt(target.ModelId ?? target.WarfarespiritModelId, 0);
      let spareObj = null;
      let spareIsNew = false;
      if (isFreshWarfareSpiritObj(target, null)) {
        spareObj = stateObj.Items.find(
          (sp) => sp && String(sp.Id) !== targetId && toInt(sp.ModelId ?? sp.WarfarespiritModelId, 0) === mid && !protSet.has(String(sp.Id)) && !excludeIds.has(String(sp.Id)) && isFreshWarfareSpiritObj(sp, protSet)
        ) || null;
      }
      if (spareObj) {
        spareObj.Num = safeAddStack(normStackNum(spareObj.Num, 1), rem);
      } else {
        spareIsNew = true;
        spareObj = hydrateWarfareSpiritObj(mid, target, rem);
        stateObj.Items.push(spareObj);
      }
      if (autoSave) saveFeatureJson(conn, pid, "warfarespirit", stateObj, { stateCache, dirtyStates });
      if (opts.emitTarget !== false) emitAvatarEntityDelta(avatar, "WarfareSpirit", target, { isNew: false });
      emitAvatarEntityDelta(avatar, "WarfareSpirit", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "WarfarespiritInfo" };
    }

    case "Zhenjue": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_zhenjue", () => ({ Items: [] }), stateCache);
      if (!Array.isArray(stateObj.Items)) return { split: false, targetId, spareObj: null, avatarKey: "ZhenjueInfo" };
      const target = stateObj.Items.find((z) => z && String(z.Id) === targetId);
      if (!target) return { split: false, targetId, spareObj: null, avatarKey: "ZhenjueInfo" };
      const curNum = normStackNum(target.Num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "ZhenjueInfo" };

      const rem = curNum - 1;
      target.Num = 1;
      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["Zhenjue"]) }).Zhenjue;
      const mid = toInt(target.ModelId, 0);
      let spareObj = null;
      let spareIsNew = false;
      if (isFreshZhenjueObj(target, null)) {
        spareObj = stateObj.Items.find(
          (z) => z && String(z.Id) !== targetId && toInt(z.ModelId, 0) === mid && !protSet.has(String(z.Id)) && !excludeIds.has(String(z.Id)) && isFreshZhenjueObj(z, protSet)
        ) || null;
      }
      if (spareObj) {
        spareObj.Num = safeAddStack(normStackNum(spareObj.Num, 1), rem);
      } else {
        spareIsNew = true;
        spareObj = {
          ...target,
          UpAttrData: target.UpAttrData ? { ...target.UpAttrData } : {},
          UpAttrDataTemp: target.UpAttrDataTemp ? { ...target.UpAttrDataTemp } : {},
          Id: nextNumericEntityId("7"),
          Num: rem,
        };
        stateObj.Items.push(spareObj);
      }
      if (autoSave) saveFeatureJson(conn, pid, "v600_zhenjue", stateObj, { stateCache, dirtyStates });
      if (opts.emitTarget !== false) emitAvatarEntityDelta(avatar, "Zhenjue", target, { isNew: false });
      emitAvatarEntityDelta(avatar, "Zhenjue", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "ZhenjueInfo" };
    }

    case "Chip": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_chips", () => ({ Chips: [] }), stateCache);
      if (!Array.isArray(stateObj.Chips)) return { split: false, targetId, spareObj: null, avatarKey: "ChipInfo" };
      const target = stateObj.Chips.find((c) => c && String(c.ChipId ?? c.Id) === targetId);
      if (!target) return { split: false, targetId, spareObj: null, avatarKey: "ChipInfo" };
      const curNum = normStackNum(target.Num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "ChipInfo" };

      const rem = curNum - 1;
      target.Num = 1;
      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["Chip"]) }).Chip;
      const mid = toInt(target.ChipModelId ?? target.ModelId, 0);
      let spareObj = null;
      let spareIsNew = false;
      if (isFreshChipObj(target, null)) {
        spareObj = stateObj.Chips.find(
          (c) => c && String(c.ChipId ?? c.Id) !== targetId && toInt(c.ChipModelId ?? c.ModelId, 0) === mid && !protSet.has(String(c.ChipId ?? c.Id)) && !excludeIds.has(String(c.ChipId ?? c.Id)) && isFreshChipObj(c, protSet)
        ) || null;
      }
      if (spareObj) {
        spareObj.Num = safeAddStack(normStackNum(spareObj.Num, 1), rem);
      } else {
        spareIsNew = true;
        spareObj = {
          ...target,
          ChipId: nextNumericEntityId("85"),
          MountModelId: 0,
          Num: rem,
        };
        stateObj.Chips.push(spareObj);
      }
      if (autoSave) saveFeatureJson(conn, pid, "v600_chips", stateObj, { stateCache, dirtyStates });
      if (opts.emitTarget !== false) emitAvatarEntityDelta(avatar, "Chip", target, { isNew: false });
      emitAvatarEntityDelta(avatar, "Chip", spareObj, { isNew: spareIsNew });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "ChipInfo" };
    }

    case "GodindiaBig": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_godindia", () => ({ Big: [], Small: [] }), stateCache);
      if (!Array.isArray(stateObj.Big)) return { split: false, targetId, spareObj: null, avatarKey: "GodindiaBig" };
      const target = stateObj.Big.find((b) => b && String(b.Id) === targetId);
      if (!target) return { split: false, targetId, spareObj: null, avatarKey: "GodindiaBig" };
      const curNum = normStackNum(target.Num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "GodindiaBig" };

      const rem = curNum - 1;
      target.Num = 1;
      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["GodindiaBig"]) }).GodindiaBig;
      const mid = toInt(target.ModelId, 0);
      let spareObj = null;
      let spareIsNew = false;
      if (isFreshGodindiaBigObj(target, null)) {
        spareObj = stateObj.Big.find(
          (b) => b && String(b.Id) !== targetId && toInt(b.ModelId, 0) === mid && !protSet.has(String(b.Id)) && !excludeIds.has(String(b.Id)) && isFreshGodindiaBigObj(b, protSet)
        ) || null;
      }
      if (spareObj) {
        spareObj.Num = safeAddStack(normStackNum(spareObj.Num, 1), rem);
      } else {
        spareIsNew = true;
        spareObj = {
          ...target,
          TalList: Array.isArray(target.TalList) ? [...target.TalList] : [],
          ResetTalList: Array.isArray(target.ResetTalList) ? [...target.ResetTalList] : [],
          Id: nextNumericEntityId("86"),
          Num: rem,
        };
        stateObj.Big.push(spareObj);
      }
      if (autoSave) saveFeatureJson(conn, pid, "v600_godindia", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "GodindiaBig", spareObj, { isNew: spareIsNew, fullGodindiaList: stateObj.Big });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "GodindiaBig" };
    }

    case "GodindiaSmall": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_godindia", () => ({ Big: [], Small: [] }), stateCache);
      if (!Array.isArray(stateObj.Small)) return { split: false, targetId, spareObj: null, avatarKey: "GodindiaSmall" };
      const target = stateObj.Small.find((sm) => sm && String(sm.Id) === targetId);
      if (!target) return { split: false, targetId, spareObj: null, avatarKey: "GodindiaSmall" };
      const curNum = normStackNum(target.Num, 1);
      if (curNum <= 1) return { split: false, targetId, spareObj: null, avatarKey: "GodindiaSmall" };

      const rem = curNum - 1;
      target.Num = 1;
      const protSet = getProtectedEntitySets(conn, pid, { stateCache, kinds: new Set(["GodindiaSmall"]) }).GodindiaSmall;
      const mid = toInt(target.ModelId, 0);
      const upR = toInt(target.UpAttrR, 10000);
      let spareObj = stateObj.Small.find(
        (sm) => sm && String(sm.Id) !== targetId && toInt(sm.ModelId, 0) === mid && toInt(sm.UpAttrR, 10000) === upR && !protSet.has(String(sm.Id)) && !excludeIds.has(String(sm.Id))
      ) || null;
      let spareIsNew = false;
      if (spareObj) {
        spareObj.Num = safeAddStack(normStackNum(spareObj.Num, 1), rem);
      } else {
        spareIsNew = true;
        spareObj = {
          ...target,
          Id: nextNumericEntityId("86"),
          Num: rem,
        };
        stateObj.Small.push(spareObj);
      }
      if (autoSave) saveFeatureJson(conn, pid, "v600_godindia", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "GodindiaSmall", spareObj, { isNew: spareIsNew, fullGodindiaList: stateObj.Small });
      return { split: true, targetId, spareObj, spareIsNew, avatarKey: "GodindiaSmall" };
    }

    default:
      return { split: false, targetId, spareObj: null, avatarKey: "" };
  }
}

// ---------------------------------------------------------------------------
// 3. Safe Partial / Full Consume (Zero Stack Wipe, Zero Dupe)
// ---------------------------------------------------------------------------

/**
 * Consumes `qty` units from `entityId` of `kind`:
 * - If `curNum > qty`: decrements `stack_num` / `Num -= qty`, DOES NOT DELETE, emits update delta.
 * - If `curNum <= qty`: deletes row/item, emits delete delta (`Num: 0` or `DelPet`).
 */
// Mọi lần tiêu hao/xóa thực thể (tướng, trang bị, bảo vật, sủng vật...) đều đi qua đây:
// ghi sổ cái kèm ID, model, cấp, bậc, vàng đã đầu tư ("bia mộ") để truy ngược khi cần.
export function consumeStackedEntity(conn, playerId, kind, entityId, qty = 1, opts = {}) {
  const res = consumeStackedEntityInner(conn, playerId, kind, entityId, qty, opts);
  try {
    if (res && res.ok && res.consumed > 0) {
      const src = res.row || res.item || {};
      const model = src.hero_model_id ?? src.equip_model_id ?? src.treasure_model_id ?? src.ModelId ?? src.GoodsModelId ?? "";
      ledgerRecord(conn, playerId, `ent:${canonicalKind(kind)}:${model}`, -res.consumed, res.remaining, {
        i: String(entityId),
        lv: src.lv ?? src.Lv ?? undefined,
        st: src.step ?? src.Step ?? undefined,
        g: src.gold ?? src.Gold ?? undefined,
        n: res.consumed,
        gone: res.depleted ? 1 : 0,
      });
    }
  } catch {
    // Sổ cái không được chặn nghiệp vụ.
  }
  return res;
}

function consumeStackedEntityInner(conn, playerId, kind, entityId, qty = 1, opts = {}) {
  const k = canonicalKind(kind);
  const pid = String(playerId || "");
  const targetId = String(entityId || "");
  const want = Math.min(MAX_STACK_NUM, Math.max(1, toInt(qty, 1)));
  const avatar = opts.avatar && typeof opts.avatar === "object" ? opts.avatar : null;
  const stateCache = opts.stateCache instanceof Map ? opts.stateCache : null;
  const dirtyStates = opts.dirtyStates instanceof Set ? opts.dirtyStates : null;
  const autoSave = opts.autoSave !== false;
  const clamp = opts.clampToAvailable !== false;

  if (!pid || !targetId) {
    return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
  }

  switch (k) {
    case "Hero": {
      const row = conn
        .execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [targetId, pid])
        .fetchone();
      if (!row) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const curNum = normStackNum(row.stack_num, 1);
      if (!clamp && curNum < want) {
        return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      }
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        conn.execute("UPDATE player_heroes SET stack_num = ? WHERE id = ? AND player_id = ?", [rem, targetId, pid]);
        const updatedObj = serializeHeroRowBasic({ ...row, stack_num: rem });
        emitAvatarEntityDelta(avatar, "Hero", updatedObj, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj, deletedId: null, row };
      }
      conn.execute("DELETE FROM player_heroes WHERE id = ? AND player_id = ?", [targetId, pid]);
      emitAvatarEntityDelta(avatar, "Hero", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, row };
    }

    case "Equip": {
      const row = conn
        .execute("SELECT * FROM player_equips WHERE id = ? AND player_id = ?", [targetId, pid])
        .fetchone();
      if (!row) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const curNum = normStackNum(row.stack_num, 1);
      if (!clamp && curNum < want) {
        return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      }
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        conn.execute("UPDATE player_equips SET stack_num = ? WHERE id = ? AND player_id = ?", [rem, targetId, pid]);
        const updatedObj = serializeEquipRow({ ...row, stack_num: rem });
        emitAvatarEntityDelta(avatar, "Equip", updatedObj, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj, deletedId: null, row };
      }
      conn.execute("DELETE FROM player_equips WHERE id = ? AND player_id = ?", [targetId, pid]);
      emitAvatarEntityDelta(avatar, "Equip", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, row };
    }

    case "Treasure": {
      const row = conn
        .execute("SELECT * FROM player_treasures WHERE id = ? AND player_id = ?", [targetId, pid])
        .fetchone();
      if (!row) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const curNum = normStackNum(row.stack_num, 1);
      if (!clamp && curNum < want) {
        return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      }
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        conn.execute("UPDATE player_treasures SET stack_num = ? WHERE id = ? AND player_id = ?", [rem, targetId, pid]);
        const updatedObj = serializeTreasureRow({ ...row, stack_num: rem });
        emitAvatarEntityDelta(avatar, "Treasure", updatedObj, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj, deletedId: null, row };
      }
      conn.execute("DELETE FROM player_treasures WHERE id = ? AND player_id = ?", [targetId, pid]);
      emitAvatarEntityDelta(avatar, "Treasure", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, row };
    }

    case "Pet": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "pet", () => ({ Pets: [] }), stateCache);
      if (!Array.isArray(stateObj.Pets)) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const idx = stateObj.Pets.findIndex((p) => p && String(p.Id) === targetId);
      if (idx < 0) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const item = stateObj.Pets[idx];
      const curNum = normStackNum(item.Num, 1);
      if (!clamp && curNum < want) return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        item.Num = rem;
        if (autoSave) saveFeatureJson(conn, pid, "pet", stateObj, { stateCache, dirtyStates });
        emitAvatarEntityDelta(avatar, "Pet", item, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj: item, deletedId: null, item };
      }
      stateObj.Pets.splice(idx, 1);
      if (autoSave) saveFeatureJson(conn, pid, "pet", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Pet", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, item };
    }

    case "Gem": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "gems", () => ({ GemInfo: [] }), stateCache);
      if (!Array.isArray(stateObj.GemInfo)) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const idx = stateObj.GemInfo.findIndex((g) => g && String(g.Id) === targetId);
      if (idx < 0) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const item = stateObj.GemInfo[idx];
      const curNum = normStackNum(item.Num, 1);
      if (!clamp && curNum < want) return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        item.Num = rem;
        if (autoSave) saveFeatureJson(conn, pid, "gems", stateObj, { stateCache, dirtyStates });
        emitAvatarEntityDelta(avatar, "Gem", item, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj: item, deletedId: null, item };
      }
      stateObj.GemInfo.splice(idx, 1);
      if (autoSave) saveFeatureJson(conn, pid, "gems", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Gem", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, item };
    }

    case "WarfareSpirit": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "warfarespirit", () => ({ Items: [] }), stateCache);
      if (!Array.isArray(stateObj.Items)) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const idx = stateObj.Items.findIndex((sp) => sp && String(sp.Id) === targetId);
      if (idx < 0) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const item = stateObj.Items[idx];
      const curNum = normStackNum(item.Num, 1);
      if (!clamp && curNum < want) return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        item.Num = rem;
        if (autoSave) saveFeatureJson(conn, pid, "warfarespirit", stateObj, { stateCache, dirtyStates });
        emitAvatarEntityDelta(avatar, "WarfareSpirit", item, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj: item, deletedId: null, item };
      }
      stateObj.Items.splice(idx, 1);
      if (autoSave) saveFeatureJson(conn, pid, "warfarespirit", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "WarfareSpirit", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, item };
    }

    case "Zhenjue": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_zhenjue", () => ({ Items: [] }), stateCache);
      if (!Array.isArray(stateObj.Items)) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const idx = stateObj.Items.findIndex((z) => z && String(z.Id) === targetId);
      if (idx < 0) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const item = stateObj.Items[idx];
      const curNum = normStackNum(item.Num, 1);
      if (!clamp && curNum < want) return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        item.Num = rem;
        if (autoSave) saveFeatureJson(conn, pid, "v600_zhenjue", stateObj, { stateCache, dirtyStates });
        emitAvatarEntityDelta(avatar, "Zhenjue", item, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj: item, deletedId: null, item };
      }
      stateObj.Items.splice(idx, 1);
      if (autoSave) saveFeatureJson(conn, pid, "v600_zhenjue", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Zhenjue", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, item };
    }

    case "Chip": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_chips", () => ({ Chips: [] }), stateCache);
      if (!Array.isArray(stateObj.Chips)) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const idx = stateObj.Chips.findIndex((c) => c && String(c.ChipId ?? c.Id) === targetId);
      if (idx < 0) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const item = stateObj.Chips[idx];
      const curNum = normStackNum(item.Num, 1);
      if (!clamp && curNum < want) return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        item.Num = rem;
        if (autoSave) saveFeatureJson(conn, pid, "v600_chips", stateObj, { stateCache, dirtyStates });
        emitAvatarEntityDelta(avatar, "Chip", item, { isNew: false });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj: item, deletedId: null, item };
      }
      stateObj.Chips.splice(idx, 1);
      if (autoSave) saveFeatureJson(conn, pid, "v600_chips", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "Chip", null, { deletedId: targetId });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, item };
    }

    case "GodindiaBig": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_godindia", () => ({ Big: [], Small: [] }), stateCache);
      if (!Array.isArray(stateObj.Big)) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const idx = stateObj.Big.findIndex((b) => b && String(b.Id) === targetId);
      if (idx < 0) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const item = stateObj.Big[idx];
      const curNum = normStackNum(item.Num, 1);
      if (!clamp && curNum < want) return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        item.Num = rem;
        if (autoSave) saveFeatureJson(conn, pid, "v600_godindia", stateObj, { stateCache, dirtyStates });
        emitAvatarEntityDelta(avatar, "GodindiaBig", item, { isNew: false, fullGodindiaList: stateObj.Big });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj: item, deletedId: null, item };
      }
      stateObj.Big.splice(idx, 1);
      if (autoSave) saveFeatureJson(conn, pid, "v600_godindia", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "GodindiaBig", null, { deletedId: targetId, fullGodindiaList: stateObj.Big });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, item };
    }

    case "GodindiaSmall": {
      const stateObj = opts.stateObj || loadFeatureJson(conn, pid, "v600_godindia", () => ({ Big: [], Small: [] }), stateCache);
      if (!Array.isArray(stateObj.Small)) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const idx = stateObj.Small.findIndex((sm) => sm && String(sm.Id) === targetId);
      if (idx < 0) return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
      const item = stateObj.Small[idx];
      const curNum = normStackNum(item.Num, 1);
      if (!clamp && curNum < want) return { ok: false, depleted: false, consumed: 0, remaining: curNum, updatedObj: null, deletedId: null };
      const take = Math.min(curNum, want);
      const rem = curNum - take;
      if (rem > 0) {
        item.Num = rem;
        if (autoSave) saveFeatureJson(conn, pid, "v600_godindia", stateObj, { stateCache, dirtyStates });
        emitAvatarEntityDelta(avatar, "GodindiaSmall", item, { isNew: false, fullGodindiaList: stateObj.Small });
        return { ok: true, depleted: false, consumed: take, remaining: rem, updatedObj: item, deletedId: null, item };
      }
      stateObj.Small.splice(idx, 1);
      if (autoSave) saveFeatureJson(conn, pid, "v600_godindia", stateObj, { stateCache, dirtyStates });
      emitAvatarEntityDelta(avatar, "GodindiaSmall", null, { deletedId: targetId, fullGodindiaList: stateObj.Small });
      return { ok: true, depleted: true, consumed: take, remaining: 0, updatedObj: null, deletedId: targetId, item };
    }

    default:
      return { ok: false, depleted: false, consumed: 0, remaining: 0, updatedObj: null, deletedId: null };
  }
}

/**
 * Aggregates duplicate IDs (from either string ID lists or `{ Id, Num/Qty }` objects)
 * into a Map<string, number>.
 */
export function aggregateConsumeQuantities(items) {
  const qtyById = new Map();
  if (!Array.isArray(items)) return qtyById;
  for (const raw of items) {
    if (raw === null || raw === undefined) continue;
    let id = "";
    let qty = 1;
    if (typeof raw === "object") {
      id = String(raw.Id ?? raw.id ?? raw.ChipId ?? "").trim();
      const q = toInt(raw.Num ?? raw.Qty ?? raw.Count ?? 1, 1);
      qty = Math.max(1, q);
    } else {
      id = String(raw).trim();
    }
    if (!id || id === "00000000-0000-0000-0000-000000000000") continue;
    qtyById.set(id, safeAddStack(qtyById.get(id) || 0, qty));
  }
  return qtyById;
}

/**
 * Consumes a batch of IDs/quantities for `kind` safely (aggregates duplicate IDs first).
 */
export function consumeStackedEntityBatch(conn, playerId, kind, items, opts = {}) {
  const qtyById = items instanceof Map ? items : aggregateConsumeQuantities(items);
  const depletedIds = [];
  const updatedObjs = [];
  const consumedEntries = [];
  let totalConsumed = 0;

  for (const [id, qty] of qtyById.entries()) {
    const res = consumeStackedEntity(conn, playerId, kind, id, qty, opts);
    if (res.ok && res.consumed > 0) {
      totalConsumed = safeAddStack(totalConsumed, res.consumed);
      consumedEntries.push({ id, consumed: res.consumed, depleted: res.depleted, row: res.row, item: res.item });
      if (res.depleted && res.deletedId) depletedIds.push(res.deletedId);
      if (res.updatedObj) updatedObjs.push(res.updatedObj);
    }
  }
  return { ok: true, totalConsumed, depletedIds, updatedObjs, consumedEntries };
}
