/**
 * Smart Bag Compactor — Universal Stack Folder (Cách 3, Lossless)
 *
 * Instead of destroying excess duplicate Lv.0/1 spares, folds duplicate unequipped
 * fresh rows of the same ModelId into a SINGLE stacked row (`stack_num` / `Num`),
 * preserving 100% of player items while collapsing legacy bloated bags to O(distinct models).
 *
 * STRICT SAFETY INVARIANTS:
 * 1. NEVER touches ANY equipped or slot/metadata-referenced item across all 9 kinds.
 * 2. NEVER touches ANY upgraded / invested item (lv > 1, step > 0, exp > 0, lianti_lv > 0, etc.).
 * 3. Preserves exact total quantity (`sum(stack_num)` / `sum(Num)` clamped under 9e15).
 * 4. Keeps `preserveIds` unmerged if requested by caller.
 */

import {
  MAX_STACK_NUM,
  EXP_TREASURE_MODEL_IDS,
  getProtectedEntitySets,
  normStackNum,
  safeAddStack,
  toInt,
  isExpTreasureModelId,
  mergeExpBooks,
  isFreshHeroRow,
  isFreshEquipRow,
  isFreshTreasureRow,
  isFreshPetObj,
  isFreshGemObj,
  isFreshWarfareSpiritObj,
  isFreshZhenjueObj,
  isFreshChipObj,
  isFreshGodindiaBigObj,
  isFreshGodindiaSmallObj,
  emitAvatarEntityDelta,
  serializeHeroRowBasic,
  serializeEquipRow,
  serializeTreasureRow,
} from "./entity_stack_helper.js";

const SQL_IN_CHUNK = 400;

export const BAG_COMPACT_LIMITS = Object.freeze({
  heroes: { perModel: 1, maxTotal: 400, heroCoinEach: 0, goldEach: 0 },
  equips: { perModel: 1, maxTotal: 300, goldEach: 0 },
  treasures: { perModel: 1, maxTotal: 300, goldEach: 0 },
  gems: { perModel: 1, maxTotal: 350, goldPerLv: 0 },
  godindiaBig: { perModel: 1, maxTotal: 120, goldEach: 0 },
  godindiaSmall: { perModel: 1, maxTotal: 250, goldEach: 0 },
  warfarespirit: { perModel: 1, maxTotal: 250, goldEach: 0 },
  zhenjue: { perModel: 1, maxTotal: 200, goldEach: 0 },
  pet: { perModel: 1, maxTotal: 150, goldEach: 0 },
  chip: { perModel: 1, maxTotal: 200, goldEach: 0 },
});

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function saveFeatureRaw(conn, playerId, feature, obj) {
  conn.execute(
    `INSERT INTO player_feature_state (player_id, feature, data_json)
     VALUES (?, ?, ?)
     ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
    [playerId, feature, JSON.stringify(obj)]
  );
}

function deleteIdsInChunks(conn, tableName, playerId, ids) {
  if (!ids.length) return;
  for (let i = 0; i < ids.length; i += SQL_IN_CHUNK) {
    const chunk = ids.slice(i, i + SQL_IN_CHUNK);
    const ph = chunk.map(() => "?").join(", ");
    conn.execute(`DELETE FROM "${tableName}" WHERE player_id = ? AND id IN (${ph})`, [playerId, ...chunk]);
  }
}

/**
 * Losslessly folds duplicate fresh unequipped JSON items sharing the same `getKey(item)`
 * into the first item's `Num`.
 */
function foldJsonDuplicates(items, { isFresh, getKey, preserveSet, idField = "Id" }) {
  if (!Array.isArray(items) || items.length <= 1) {
    return { kept: items || [], foldedCount: 0 };
  }
  const kept = [];
  const primaryByKey = new Map();
  const deleteIds = [];
  const updated = new Set();

  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const id = String(it[idField] ?? it.Id ?? "");
    const itemNum = normStackNum(it.Num, 1);
    if ((preserveSet && preserveSet.has(id)) || !isFresh(it)) {
      if (it.Num === undefined) it.Num = itemNum;
      kept.push(it);
      continue;
    }
    const key = getKey(it);
    const primary = primaryByKey.get(key);
    if (primary) {
      const oldNum = normStackNum(primary.Num, 1);
      primary.Num = safeAddStack(oldNum, itemNum);
      if (primary.Num > oldNum) updated.add(primary);
      deleteIds.push(id);
    } else {
      it.Num = itemNum;
      primaryByKey.set(key, it);
      kept.push(it);
    }
  }
  return { kept, foldedCount: deleteIds.length, deleteIds, updated };
}

function emitFoldedJsonDeltas(avatar, kind, { kept, deleteIds, updated }) {
  if (!avatar) return;
  if (kind === "GodindiaBig" || kind === "GodindiaSmall") {
    emitAvatarEntityDelta(avatar, kind, null, { fullGodindiaList: kept });
  }
  for (const obj of updated) emitAvatarEntityDelta(avatar, kind, obj);
  for (const deletedId of deleteIds) emitAvatarEntityDelta(avatar, kind, null, { deletedId });
}

/**
 * Losslessly folds duplicate fresh unequipped SQL rows into 1 stacked row per key.
 */
function foldSqlDuplicates(conn, pid, tableName, rows, { isFresh, getKey, preserveSet, avatar, kind, serialize }) {
  if (!Array.isArray(rows) || rows.length <= 1) return 0;
  const primaryByKey = new Map();
  const deleteIds = [];
  const updates = new Map();

  for (const r of rows) {
    const id = String(r.id ?? r[0] ?? "");
    if (!id || (preserveSet && preserveSet.has(id)) || !isFresh(r)) continue;
    const key = getKey(r);
    const rNum = normStackNum(r.stack_num, 1);
    const primary = primaryByKey.get(key);
    if (primary) {
      primary.total = Math.min(MAX_STACK_NUM, safeAddStack(primary.total, rNum));
      updates.set(primary.id, primary);
      deleteIds.push(id);
    } else {
      primaryByKey.set(key, { id, total: rNum, row: r });
    }
  }

  if (deleteIds.length === 0) return 0;
  for (const [keepId, { total }] of updates) {
    conn.execute(`UPDATE "${tableName}" SET stack_num = ? WHERE id = ? AND player_id = ?`, [total, keepId, pid]);
  }
  deleteIdsInChunks(conn, tableName, pid, deleteIds);
  if (avatar) {
    for (const { total, row } of updates.values()) {
      if (total > normStackNum(row.stack_num, 1)) {
        emitAvatarEntityDelta(avatar, kind, serialize({ ...row, stack_num: total }));
      }
    }
    for (const deletedId of deleteIds) emitAvatarEntityDelta(avatar, kind, null, { deletedId });
  }
  return deleteIds.length;
}

/**
 * Lossless stack folding for a single player in local SQLite.
 * Returns `{ changed, removed, heroCoinAdded: 0, goldAdded: 0 }`.
 */
export function compactPlayerBags(conn, playerId, { preserveIds = null, forceCheck = false, avatar = null } = {}) {
  const pid = String(playerId || "").trim();
  if (!pid || pid.startsWith("__")) {
    return { changed: false, removed: {}, heroCoinAdded: 0, goldAdded: 0 };
  }

  const preserveSet = preserveIds instanceof Set
    ? preserveIds
    : (Array.isArray(preserveIds) ? new Set(preserveIds.map(String)) : null);

  let expBooksChanged = false;
  const expIds = [...EXP_TREASURE_MODEL_IDS];
  if (expIds.length > 0) {
    const ph = expIds.map(() => "?").join(",");
    const expStats = conn
      .execute(
        `SELECT treasure_model_id, COUNT(*) AS cnt, MAX(stack_num) AS max_stack
         FROM player_treasures
         WHERE player_id = ? AND treasure_model_id IN (${ph})
         GROUP BY treasure_model_id
         HAVING COUNT(*) > 1 OR MAX(stack_num) > 1`,
        [pid, ...expIds]
      )
      .fetchall();
    for (const s of expStats) {
      const mid = toInt(s.treasure_model_id, 0);
      const beforeRows = conn
        .execute(
          `SELECT id, exp, stack_num FROM player_treasures
           WHERE player_id = ? AND treasure_model_id = ?`,
          [pid, mid]
        )
        .fetchall();
      const res = mergeExpBooks(conn, pid, { modelId: mid, avatar });
      if (res) {
        if (res.deletedIds.length > 0) {
          expBooksChanged = true;
        } else {
          const prev = beforeRows.find((r) => String(r.id) === res.item.Id);
          if (prev && (normStackNum(prev.stack_num, 1) !== 1 || toInt(prev.exp, 0) !== toInt(res.item.EXP, 0))) {
            expBooksChanged = true;
          }
        }
      }
    }
  }

  // Ultra-fast pre-check: count rows / feature lengths
  const heroCnt = toInt(conn.execute("SELECT COUNT(*) AS c FROM player_heroes WHERE player_id = ?", [pid]).fetchone()?.c, 0);
  const equipCnt = toInt(conn.execute("SELECT COUNT(*) AS c FROM player_equips WHERE player_id = ?", [pid]).fetchone()?.c, 0);
  const treasCnt = toInt(conn.execute("SELECT COUNT(*) AS c FROM player_treasures WHERE player_id = ?", [pid]).fetchone()?.c, 0);

  const featureRows = conn
    .execute(
      `SELECT feature, data_json
       FROM player_feature_state
       WHERE player_id = ?
         AND feature IN ('gems', 'v600_godindia', 'warfarespirit', 'v600_zhenjue', 'pet', 'v600_chips')`,
      [pid]
    )
    .fetchall();
  const featRawMap = new Map();
  for (const r of featureRows) {
    featRawMap.set(String(r.feature ?? r[0] ?? ""), String(r.data_json ?? r[1] ?? ""));
  }

  const needHeroes = heroCnt > 12 || (forceCheck && heroCnt > 1);
  const needEquips = equipCnt > 12 || (forceCheck && equipCnt > 1);
  const needTreasures = treasCnt > 12 || (forceCheck && treasCnt > 1);
  const needGems = (featRawMap.get("gems")?.length || 0) > 1500 || (forceCheck && featRawMap.has("gems"));
  const needGodIndia = (featRawMap.get("v600_godindia")?.length || 0) > 1500 || (forceCheck && featRawMap.has("v600_godindia"));
  const needWs = (featRawMap.get("warfarespirit")?.length || 0) > 1500 || (forceCheck && featRawMap.has("warfarespirit"));
  const needZj = (featRawMap.get("v600_zhenjue")?.length || 0) > 1500 || (forceCheck && featRawMap.has("v600_zhenjue"));
  const needPet = (featRawMap.get("pet")?.length || 0) > 1500 || (forceCheck && featRawMap.has("pet"));
  const needChip = (featRawMap.get("v600_chips")?.length || 0) > 1500 || (forceCheck && featRawMap.has("v600_chips"));

  if (!needHeroes && !needEquips && !needTreasures && !needGems && !needGodIndia && !needWs && !needZj && !needPet && !needChip) {
    return { changed: expBooksChanged, removed: {}, heroCoinAdded: 0, goldAdded: 0 };
  }

  const prot = getProtectedEntitySets(conn, pid);
  const removed = {};

  if (needHeroes) {
    const heroes = conn
      .execute(`SELECT ${avatar ? "*" : "id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, stack_num"} FROM player_heroes WHERE player_id = ?`, [pid])
      .fetchall();
    const folded = foldSqlDuplicates(conn, pid, "player_heroes", heroes, {
      isFresh: (h) => isFreshHeroRow(h, prot.Hero),
      getKey: (h) => String(toInt(h.hero_model_id, 0)),
      preserveSet,
      avatar,
      kind: "Hero",
      serialize: serializeHeroRowBasic,
    });
    if (folded > 0) removed.heroes = folded;
  }

  if (needEquips) {
    const equips = conn
      .execute(`SELECT ${avatar ? "*" : "id, equip_model_id, lv, step, gold, stack_num"} FROM player_equips WHERE player_id = ?`, [pid])
      .fetchall();
    const folded = foldSqlDuplicates(conn, pid, "player_equips", equips, {
      isFresh: (e) => isFreshEquipRow(e, prot.Equip),
      getKey: (e) => String(toInt(e.equip_model_id, 0)),
      preserveSet,
      avatar,
      kind: "Equip",
      serialize: serializeEquipRow,
    });
    if (folded > 0) removed.equips = folded;
  }

  if (needTreasures) {
    const treasures = conn
      .execute(`SELECT ${avatar ? "*" : "id, treasure_model_id, lv, step, exp, stack_num"} FROM player_treasures WHERE player_id = ?`, [pid])
      .fetchall();
    const folded = foldSqlDuplicates(conn, pid, "player_treasures", treasures, {
      isFresh: (t) => !isExpTreasureModelId(t.treasure_model_id) && isFreshTreasureRow(t, prot.Treasure),
      getKey: (t) => String(toInt(t.treasure_model_id, 0)),
      preserveSet,
      avatar,
      kind: "Treasure",
      serialize: serializeTreasureRow,
    });
    if (folded > 0) removed.treasures = folded;
  }

  if (needGems && featRawMap.has("gems")) {
    const st = safeJsonParse(featRawMap.get("gems"), null);
    if (st && Array.isArray(st.GemInfo) && st.GemInfo.length > 1) {
      const folded = foldJsonDuplicates(st.GemInfo, {
        isFresh: (g) => isFreshGemObj(g, prot.Gem),
        getKey: (g) => String(toInt(g.ModelId ?? g.GemModelId, 0)),
        preserveSet,
      });
      if (folded.foldedCount > 0) {
        st.GemInfo = folded.kept;
        saveFeatureRaw(conn, pid, "gems", st);
        emitFoldedJsonDeltas(avatar, "Gem", folded);
        removed.gems = folded.foldedCount;
      }
    }
  }

  if (needGodIndia && featRawMap.has("v600_godindia")) {
    const st = safeJsonParse(featRawMap.get("v600_godindia"), null);
    if (st) {
      const big = foldJsonDuplicates(st.Big, {
        isFresh: (b) => isFreshGodindiaBigObj(b, prot.GodindiaBig),
        getKey: (b) => String(toInt(b.ModelId, 0)),
        preserveSet,
      });
      const small = foldJsonDuplicates(st.Small, {
        isFresh: (sm) => isFreshGodindiaSmallObj(sm, prot.GodindiaSmall),
        getKey: (sm) => `${toInt(sm.ModelId, 0)}:${toInt(sm.UpAttrR, 10000)}`,
        preserveSet,
      });
      if (big.foldedCount > 0 || small.foldedCount > 0) {
        if (big.foldedCount > 0) st.Big = big.kept;
        if (small.foldedCount > 0) st.Small = small.kept;
        saveFeatureRaw(conn, pid, "v600_godindia", st);
        if (big.foldedCount > 0) {
          emitFoldedJsonDeltas(avatar, "GodindiaBig", big);
          removed.godindiaBig = big.foldedCount;
        }
        if (small.foldedCount > 0) {
          emitFoldedJsonDeltas(avatar, "GodindiaSmall", small);
          removed.godindiaSmall = small.foldedCount;
        }
      }
    }
  }

  if (needWs && featRawMap.has("warfarespirit")) {
    const st = safeJsonParse(featRawMap.get("warfarespirit"), null);
    if (st && Array.isArray(st.Items) && st.Items.length > 1) {
      const folded = foldJsonDuplicates(st.Items, {
        isFresh: (sp) => isFreshWarfareSpiritObj(sp, prot.WarfareSpirit),
        getKey: (sp) => String(toInt(sp.ModelId ?? sp.WarfarespiritModelId, 0)),
        preserveSet,
      });
      if (folded.foldedCount > 0) {
        st.Items = folded.kept;
        saveFeatureRaw(conn, pid, "warfarespirit", st);
        emitFoldedJsonDeltas(avatar, "WarfareSpirit", folded);
        removed.warfarespirit = folded.foldedCount;
      }
    }
  }

  if (needZj && featRawMap.has("v600_zhenjue")) {
    const st = safeJsonParse(featRawMap.get("v600_zhenjue"), null);
    if (st && Array.isArray(st.Items) && st.Items.length > 1) {
      const folded = foldJsonDuplicates(st.Items, {
        isFresh: (z) => isFreshZhenjueObj(z, prot.Zhenjue),
        getKey: (z) => String(toInt(z.ModelId, 0)),
        preserveSet,
      });
      if (folded.foldedCount > 0) {
        st.Items = folded.kept;
        saveFeatureRaw(conn, pid, "v600_zhenjue", st);
        emitFoldedJsonDeltas(avatar, "Zhenjue", folded);
        removed.zhenjue = folded.foldedCount;
      }
    }
  }

  if (needPet && featRawMap.has("pet")) {
    const st = safeJsonParse(featRawMap.get("pet"), null);
    if (st && Array.isArray(st.Pets) && st.Pets.length > 1) {
      const folded = foldJsonDuplicates(st.Pets, {
        isFresh: (p) => isFreshPetObj(p, prot.Pet),
        getKey: (p) => String(toInt(p.ModelId, 0)),
        preserveSet,
      });
      if (folded.foldedCount > 0) {
        st.Pets = folded.kept;
        saveFeatureRaw(conn, pid, "pet", st);
        emitFoldedJsonDeltas(avatar, "Pet", folded);
        removed.pet = folded.foldedCount;
      }
    }
  }

  if (needChip && featRawMap.has("v600_chips")) {
    const st = safeJsonParse(featRawMap.get("v600_chips"), null);
    if (st && Array.isArray(st.Chips) && st.Chips.length > 1) {
      const folded = foldJsonDuplicates(st.Chips, {
        isFresh: (c) => isFreshChipObj(c, prot.Chip),
        getKey: (c) => String(toInt(c.ChipModelId ?? c.ModelId, 0)),
        preserveSet,
        idField: "ChipId",
      });
      if (folded.foldedCount > 0) {
        st.Chips = folded.kept;
        saveFeatureRaw(conn, pid, "v600_chips", st);
        emitFoldedJsonDeltas(avatar, "Chip", folded);
        removed.chip = folded.foldedCount;
      }
    }
  }

  const changed = expBooksChanged || Object.keys(removed).length > 0;
  return { changed, removed, heroCoinAdded: 0, goldAdded: 0 };
}
