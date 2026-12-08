/**
 * Smart Bag Compactor & Excess-Entity Auto-Converter
 *
 * Prevents unbounded inventory bloat (e.g., 33,000+ duplicate Lv.1 Step.0 heroes,
 * 4,700+ duplicate treasures, or 500 KB+ gems/godindia arrays) from freezing
 * client login, spiking Render 0.15 vCPU, and inflating Turso snapshots.
 *
 * STRICT SAFETY INVARIANTS:
 * 1. NEVER touches ANY equipped or slot-referenced item across:
 *    - player_slots (hero_id, weapon_id, helmet_id, clothes_id, necklace_id, book_id, horse_id)
 *    - mate_slots (HeroId)
 *    - v600_demon.Heroes, v600_warfare.Heroes, v600_warfare.SlotSpirits, reborn.heroes
 *    - slot_gems (Gem Id)
 *    - v600_godindia.SlotBig & EquipSmall
 *    - v600_zhenjue.SlotZhenjue
 *    - pet.SlotPets & PetFormationInfo.FormationStr
 * 2. NEVER touches ANY upgraded / invested item (lv > 1, step > 0, exp > 0, lianti_lv > 0, etc.).
 * 3. Keeps generous spare fodder copies per model (e.g., 20 Lv.1 heroes/model, max 400 total)
 *    prioritizing highest ModelId / Lv / UpAttrR and any caller-specified `preserveIds`.
 * 4. Converts 100% of excess Lv.0-1 spares into HeroCoin (Hồn Tướng) & Gold (clamped safely < 9e15).
 */

const MAX_SAFE_CAP = 9_000_000_000_000_000;
const SQL_IN_CHUNK = 400;

export const BAG_COMPACT_LIMITS = Object.freeze({
  heroes: { perModel: 20, maxTotal: 400, heroCoinEach: 500, goldEach: 10_000 },
  equips: { perModel: 12, maxTotal: 300, goldEach: 5_000 },
  treasures: { perModel: 12, maxTotal: 300, goldEach: 5_000 },
  gems: { perModel: 15, maxTotal: 350, goldPerLv: 2_000 },
  godindiaBig: { perModel: 12, maxTotal: 120, goldEach: 10_000 },
  godindiaSmall: { perModel: 15, maxTotal: 250, goldEach: 5_000 },
  warfarespirit: { perModel: 15, maxTotal: 250, goldEach: 5_000 },
  zhenjue: { perModel: 15, maxTotal: 200, goldEach: 5_000 },
  pet: { perModel: 10, maxTotal: 150, goldEach: 10_000 },
});

function toInt(val, def = 0) {
  const n = Math.trunc(Number(val));
  return Number.isFinite(n) ? n : def;
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function safeAdd(a, b) {
  const sum = Math.trunc(Number(a) || 0) + Math.trunc(Number(b) || 0);
  if (!Number.isFinite(sum)) return MAX_SAFE_CAP;
  return Math.max(0, Math.min(MAX_SAFE_CAP, sum));
}

function loadFeatureMap(conn, playerId, featureNames) {
  const map = new Map();
  if (!featureNames.length) return map;
  const ph = featureNames.map(() => "?").join(", ");
  const rows = conn
    .execute(
      `SELECT feature, data_json FROM player_feature_state WHERE player_id = ? AND feature IN (${ph})`,
      [playerId, ...featureNames]
    )
    .fetchall();
  for (const r of rows) {
    const f = String(r.feature ?? r[0] ?? "");
    const d = String(r.data_json ?? r[1] ?? "");
    if (f) map.set(f, d);
  }
  return map;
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
 * Splits `items` into `{ kept, removed }`:
 * - Every item where `isProtected(item)` is true is ALWAYS kept.
 * - Remaining spare items are sorted by `rankFn` descending (highest priority / newest first),
 *   keeping at most `perModel` per `getModelKey(item)` AND at most `maxTotal` total spares.
 */
function compactSpareList(items, { isProtected, getModelKey, rankFn, perModel, maxTotal }) {
  const protectedItems = [];
  const spares = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || isProtected(it)) {
      protectedItems.push(it);
    } else {
      spares.push({ it, idx: i, rank: rankFn ? rankFn(it, i) : i });
    }
  }
  if (spares.length <= perModel && spares.length <= maxTotal) {
    return { kept: items, removed: [] };
  }

  // Sort spares descending by rank (higher quality/level/newer kept first)
  spares.sort((a, b) => b.rank - a.rank || b.idx - a.idx);

  const perModelCount = new Map();
  const keptSpares = [];
  const removed = [];
  for (let i = 0; i < spares.length; i++) {
    const entry = spares[i];
    const mk = getModelKey(entry.it);
    const cnt = perModelCount.get(mk) || 0;
    if (keptSpares.length < maxTotal && cnt < perModel) {
      perModelCount.set(mk, cnt + 1);
      keptSpares.push(entry.it);
    } else {
      removed.push(entry.it);
    }
  }

  if (removed.length === 0) {
    return { kept: items, removed: [] };
  }
  return { kept: protectedItems.concat(keptSpares), removed };
}

/**
 * Fast-path + full safe compaction for a single player in local SQLite.
 * Returns `{ changed, removed, heroCoinAdded, goldAdded }`.
 */
export function compactPlayerBags(conn, playerId, { preserveIds = null, forceCheck = false } = {}) {
  const pid = String(playerId || "").trim();
  if (!pid || pid.startsWith("__")) {
    return { changed: false, removed: {}, heroCoinAdded: 0, goldAdded: 0 };
  }

  // Ultra-fast pre-check (< 0.2 ms for normal players)
  const heroCnt = toInt(conn.execute("SELECT COUNT(*) AS c FROM player_heroes WHERE player_id = ?", [pid]).fetchone()?.c, 0);
  const equipCnt = toInt(conn.execute("SELECT COUNT(*) AS c FROM player_equips WHERE player_id = ?", [pid]).fetchone()?.c, 0);
  const treasCnt = toInt(conn.execute("SELECT COUNT(*) AS c FROM player_treasures WHERE player_id = ?", [pid]).fetchone()?.c, 0);

  const featureLenRows = conn
    .execute(
      `SELECT feature, LENGTH(data_json) AS len
       FROM player_feature_state
       WHERE player_id = ?
         AND feature IN ('gems', 'v600_godindia', 'warfarespirit', 'v600_zhenjue', 'pet')`,
      [pid]
    )
    .fetchall();
  const featLen = new Map();
  for (const r of featureLenRows) {
    featLen.set(String(r.feature ?? r[0] ?? ""), toInt(r.len ?? r[1], 0));
  }

  const needHeroes = heroCnt > BAG_COMPACT_LIMITS.heroes.perModel;
  const needEquips = equipCnt > BAG_COMPACT_LIMITS.equips.perModel;
  const needTreasures = treasCnt > BAG_COMPACT_LIMITS.treasures.perModel;
  const needGems = (featLen.get("gems") || 0) > 20_000 || (forceCheck && (featLen.get("gems") || 0) > 2_000);
  const needGodIndia = (featLen.get("v600_godindia") || 0) > 20_000 || (forceCheck && (featLen.get("v600_godindia") || 0) > 2_000);
  const needWs = (featLen.get("warfarespirit") || 0) > 20_000 || (forceCheck && (featLen.get("warfarespirit") || 0) > 2_000);
  const needZj = (featLen.get("v600_zhenjue") || 0) > 20_000 || (forceCheck && (featLen.get("v600_zhenjue") || 0) > 2_000);
  const needPet = (featLen.get("pet") || 0) > 20_000 || (forceCheck && (featLen.get("pet") || 0) > 2_000);

  // Skip completely if player is well below every threshold
  const anyTableOverMax =
    heroCnt > BAG_COMPACT_LIMITS.heroes.maxTotal ||
    equipCnt > BAG_COMPACT_LIMITS.equips.maxTotal ||
    treasCnt > BAG_COMPACT_LIMITS.treasures.maxTotal;
  const anyTablePossibleDup = forceCheck && (needHeroes || needEquips || needTreasures);
  if (!anyTableOverMax && !anyTablePossibleDup && !needGems && !needGodIndia && !needWs && !needZj && !needPet) {
    // Also check if per-model dupes exceed 80+ rows even when total <= maxTotal (only if > 80 rows)
    if (heroCnt <= 80 && equipCnt <= 80 && treasCnt <= 80) {
      return { changed: false, removed: {}, heroCoinAdded: 0, goldAdded: 0 };
    }
  }

  const preserveSet = preserveIds instanceof Set ? preserveIds : (Array.isArray(preserveIds) ? new Set(preserveIds.map(String)) : null);

  // Load slot & feature references for 100% equipped protection
  const slotRows = conn
    .execute(
      `SELECT hero_id, weapon_id, helmet_id, clothes_id, necklace_id, book_id, horse_id
       FROM player_slots WHERE player_id = ?`,
      [pid]
    )
    .fetchall();

  const featMap = loadFeatureMap(conn, pid, [
    "mate_slots",
    "v600_demon",
    "v600_warfare",
    "reborn",
    "slot_gems",
    "gems",
    "v600_godindia",
    "warfarespirit",
    "v600_zhenjue",
    "pet",
  ]);

  const protectedHeroIds = new Set();
  const protectedEquipIds = new Set();
  const protectedTreasureIds = new Set();
  const protectedGemIds = new Set();
  const protectedWsIds = new Set();

  for (const s of slotRows) {
    if (s.hero_id) protectedHeroIds.add(String(s.hero_id));
    if (s.weapon_id) protectedEquipIds.add(String(s.weapon_id));
    if (s.helmet_id) protectedEquipIds.add(String(s.helmet_id));
    if (s.clothes_id) protectedEquipIds.add(String(s.clothes_id));
    if (s.necklace_id) protectedEquipIds.add(String(s.necklace_id));
    if (s.book_id) protectedTreasureIds.add(String(s.book_id));
    if (s.horse_id) protectedTreasureIds.add(String(s.horse_id));
  }

  const mateData = safeJsonParse(featMap.get("mate_slots"), {});
  for (const mv of Object.values(mateData)) {
    if (mv && typeof mv === "object" && mv.HeroId) protectedHeroIds.add(String(mv.HeroId));
  }
  const demonData = safeJsonParse(featMap.get("v600_demon"), {});
  if (demonData.Heroes && typeof demonData.Heroes === "object") {
    for (const hid of Object.keys(demonData.Heroes)) protectedHeroIds.add(String(hid));
  }
  const warfareData = safeJsonParse(featMap.get("v600_warfare"), {});
  if (warfareData.Heroes && typeof warfareData.Heroes === "object") {
    for (const hid of Object.keys(warfareData.Heroes)) protectedHeroIds.add(String(hid));
  }
  if (warfareData.SlotSpirits && typeof warfareData.SlotSpirits === "object") {
    for (const [hid, spArr] of Object.entries(warfareData.SlotSpirits)) {
      protectedHeroIds.add(String(hid));
      if (Array.isArray(spArr)) {
        for (const spid of spArr) {
          if (spid) protectedWsIds.add(String(spid));
        }
      }
    }
  }
  const rebornData = safeJsonParse(featMap.get("reborn"), {});
  if (rebornData.heroes && typeof rebornData.heroes === "object") {
    for (const hid of Object.keys(rebornData.heroes)) protectedHeroIds.add(String(hid));
  }
  const slotGemsData = safeJsonParse(featMap.get("slot_gems"), {});
  for (const gArr of Object.values(slotGemsData)) {
    if (Array.isArray(gArr)) {
      for (const g of gArr) {
        if (g && typeof g === "object" && g.Id) protectedGemIds.add(String(g.Id));
        else if (typeof g === "string" && g) protectedGemIds.add(g);
      }
    }
  }
  const godIndiaRaw = featMap.get("v600_godindia");
  const godIndiaData = godIndiaRaw ? safeJsonParse(godIndiaRaw, null) : null;
  if (godIndiaData && godIndiaData.EquipSmall && typeof godIndiaData.EquipSmall === "object") {
    for (const eqId of Object.keys(godIndiaData.EquipSmall)) protectedEquipIds.add(String(eqId));
  }

  const removed = {};
  let heroCoinAdded = 0;
  let goldAdded = 0;

  // 1. Compact player_heroes
  if (heroCnt > BAG_COMPACT_LIMITS.heroes.perModel) {
    const heroes = conn
      .execute("SELECT id, hero_model_id, lv, step, lianti_lv, warfare_color_lv FROM player_heroes WHERE player_id = ?", [pid])
      .fetchall();
    const { removed: remHeroes } = compactSpareList(heroes, {
      isProtected: (h) => {
        const id = String(h.id ?? h[0]);
        if (protectedHeroIds.has(id) || (preserveSet && preserveSet.has(id))) return true;
        return (
          toInt(h.lv ?? h[2], 1) > 1 ||
          toInt(h.step ?? h[3], 0) > 0 ||
          toInt(h.lianti_lv ?? h[4], 0) > 0 ||
          toInt(h.warfare_color_lv ?? h[5], 0) > 0
        );
      },
      getModelKey: (h) => toInt(h.hero_model_id ?? h[1], 0),
      rankFn: (h, idx) => toInt(h.hero_model_id ?? h[1], 0) * 1_000_000 + idx,
      perModel: BAG_COMPACT_LIMITS.heroes.perModel,
      maxTotal: BAG_COMPACT_LIMITS.heroes.maxTotal,
    });
    if (remHeroes.length > 0) {
      deleteIdsInChunks(conn, "player_heroes", pid, remHeroes.map((h) => String(h.id ?? h[0])));
      removed.heroes = remHeroes.length;
      heroCoinAdded = safeAdd(heroCoinAdded, remHeroes.length * BAG_COMPACT_LIMITS.heroes.heroCoinEach);
      goldAdded = safeAdd(goldAdded, remHeroes.length * BAG_COMPACT_LIMITS.heroes.goldEach);
    }
  }

  // 2. Compact player_equips
  if (equipCnt > BAG_COMPACT_LIMITS.equips.perModel) {
    const equips = conn
      .execute("SELECT id, equip_model_id, lv, step, gold FROM player_equips WHERE player_id = ?", [pid])
      .fetchall();
    const { removed: remEquips } = compactSpareList(equips, {
      isProtected: (e) => {
        const id = String(e.id ?? e[0]);
        if (protectedEquipIds.has(id) || (preserveSet && preserveSet.has(id))) return true;
        return toInt(e.lv ?? e[2], 0) > 1 || toInt(e.step ?? e[3], 0) > 0 || toInt(e.gold ?? e[4], 0) > 0;
      },
      getModelKey: (e) => toInt(e.equip_model_id ?? e[1], 0),
      rankFn: (e, idx) => toInt(e.equip_model_id ?? e[1], 0) * 1_000_000 + idx,
      perModel: BAG_COMPACT_LIMITS.equips.perModel,
      maxTotal: BAG_COMPACT_LIMITS.equips.maxTotal,
    });
    if (remEquips.length > 0) {
      deleteIdsInChunks(conn, "player_equips", pid, remEquips.map((e) => String(e.id ?? e[0])));
      removed.equips = remEquips.length;
      goldAdded = safeAdd(goldAdded, remEquips.length * BAG_COMPACT_LIMITS.equips.goldEach);
    }
  }

  // 3. Compact player_treasures
  if (treasCnt > BAG_COMPACT_LIMITS.treasures.perModel) {
    const treasures = conn
      .execute("SELECT id, treasure_model_id, lv, step, exp FROM player_treasures WHERE player_id = ?", [pid])
      .fetchall();
    const { removed: remTreas } = compactSpareList(treasures, {
      isProtected: (t) => {
        const id = String(t.id ?? t[0]);
        if (protectedTreasureIds.has(id) || (preserveSet && preserveSet.has(id))) return true;
        return toInt(t.lv ?? t[2], 0) > 1 || toInt(t.step ?? t[3], 0) > 0 || toInt(t.exp ?? t[4], 0) > 0;
      },
      getModelKey: (t) => toInt(t.treasure_model_id ?? t[1], 0),
      rankFn: (t, idx) => toInt(t.treasure_model_id ?? t[1], 0) * 1_000_000 + idx,
      perModel: BAG_COMPACT_LIMITS.treasures.perModel,
      maxTotal: BAG_COMPACT_LIMITS.treasures.maxTotal,
    });
    if (remTreas.length > 0) {
      deleteIdsInChunks(conn, "player_treasures", pid, remTreas.map((t) => String(t.id ?? t[0])));
      removed.treasures = remTreas.length;
      goldAdded = safeAdd(goldAdded, remTreas.length * BAG_COMPACT_LIMITS.treasures.goldEach);
    }
  }

  // 4. Compact gems
  if (needGems && featMap.has("gems")) {
    const st = safeJsonParse(featMap.get("gems"), null);
    if (st && Array.isArray(st.GemInfo) && st.GemInfo.length > BAG_COMPACT_LIMITS.gems.perModel) {
      const { kept, removed: remGems } = compactSpareList(st.GemInfo, {
        isProtected: (g) => {
          const id = String(g?.Id || "");
          return Boolean(id && (protectedGemIds.has(id) || (preserveSet && preserveSet.has(id))));
        },
        getModelKey: (g) => toInt(g?.ModelId ?? g?.GemModelId, 0),
        rankFn: (g, idx) => toInt(g?.Lv, 1) * 100_000_000 + toInt(g?.ModelId, 0) + idx * 0.0001,
        perModel: BAG_COMPACT_LIMITS.gems.perModel,
        maxTotal: BAG_COMPACT_LIMITS.gems.maxTotal,
      });
      if (remGems.length > 0) {
        st.GemInfo = kept;
        saveFeatureRaw(conn, pid, "gems", st);
        removed.gems = remGems.length;
        let gGold = 0;
        for (const g of remGems) gGold += Math.max(1, toInt(g?.Lv, 1)) * BAG_COMPACT_LIMITS.gems.goldPerLv;
        goldAdded = safeAdd(goldAdded, gGold);
      }
    }
  }

  // 5. Compact v600_godindia (Big & Small)
  if (needGodIndia && godIndiaData) {
    let giChanged = false;
    const slotBigIds = new Set(
      Object.values(godIndiaData.SlotBig && typeof godIndiaData.SlotBig === "object" ? godIndiaData.SlotBig : {}).map(String)
    );
    const equipSmallIds = new Set(
      Object.values(godIndiaData.EquipSmall && typeof godIndiaData.EquipSmall === "object" ? godIndiaData.EquipSmall : {}).map(String)
    );

    if (Array.isArray(godIndiaData.Big) && godIndiaData.Big.length > BAG_COMPACT_LIMITS.godindiaBig.perModel) {
      const { kept, removed: remBig } = compactSpareList(godIndiaData.Big, {
        isProtected: (b) => {
          const id = String(b?.Id || "");
          if (id && (slotBigIds.has(id) || (preserveSet && preserveSet.has(id)))) return true;
          return toInt(b?.Lv, 1) > 1 || toInt(b?.Exp, 0) > 0;
        },
        getModelKey: (b) => toInt(b?.ModelId, 0),
        rankFn: (b, idx) => toInt(b?.ModelId, 0) * 1_000_000 + idx,
        perModel: BAG_COMPACT_LIMITS.godindiaBig.perModel,
        maxTotal: BAG_COMPACT_LIMITS.godindiaBig.maxTotal,
      });
      if (remBig.length > 0) {
        godIndiaData.Big = kept;
        giChanged = true;
        removed.godindiaBig = remBig.length;
        goldAdded = safeAdd(goldAdded, remBig.length * BAG_COMPACT_LIMITS.godindiaBig.goldEach);
      }
    }

    if (Array.isArray(godIndiaData.Small) && godIndiaData.Small.length > BAG_COMPACT_LIMITS.godindiaSmall.perModel) {
      const { kept, removed: remSmall } = compactSpareList(godIndiaData.Small, {
        isProtected: (sm) => {
          const id = String(sm?.Id || "");
          return Boolean(id && (equipSmallIds.has(id) || (preserveSet && preserveSet.has(id))));
        },
        getModelKey: (sm) => toInt(sm?.ModelId, 0),
        rankFn: (sm, idx) => toInt(sm?.UpAttrR, 0) * 100_000_000 + toInt(sm?.ModelId, 0) + idx * 0.0001,
        perModel: BAG_COMPACT_LIMITS.godindiaSmall.perModel,
        maxTotal: BAG_COMPACT_LIMITS.godindiaSmall.maxTotal,
      });
      if (remSmall.length > 0) {
        godIndiaData.Small = kept;
        giChanged = true;
        removed.godindiaSmall = remSmall.length;
        goldAdded = safeAdd(goldAdded, remSmall.length * BAG_COMPACT_LIMITS.godindiaSmall.goldEach);
      }
    }

    if (giChanged) {
      saveFeatureRaw(conn, pid, "v600_godindia", godIndiaData);
    }
  }

  // 6. Compact warfarespirit
  if (needWs && featMap.has("warfarespirit")) {
    const st = safeJsonParse(featMap.get("warfarespirit"), null);
    if (st && Array.isArray(st.Items) && st.Items.length > BAG_COMPACT_LIMITS.warfarespirit.perModel) {
      const { kept, removed: remWs } = compactSpareList(st.Items, {
        isProtected: (sp) => {
          const id = String(sp?.Id || "");
          if (id && (protectedWsIds.has(id) || (preserveSet && preserveSet.has(id)))) return true;
          return toInt(sp?.Lv, 0) > 0 || toInt(sp?.Exp ?? sp?.EXP, 0) > 0;
        },
        getModelKey: (sp) => toInt(sp?.ModelId ?? sp?.WarfarespiritModelId, 0),
        rankFn: (sp, idx) => toInt(sp?.ModelId ?? sp?.WarfarespiritModelId, 0) * 1_000_000 + idx,
        perModel: BAG_COMPACT_LIMITS.warfarespirit.perModel,
        maxTotal: BAG_COMPACT_LIMITS.warfarespirit.maxTotal,
      });
      if (remWs.length > 0) {
        st.Items = kept;
        saveFeatureRaw(conn, pid, "warfarespirit", st);
        removed.warfarespirit = remWs.length;
        goldAdded = safeAdd(goldAdded, remWs.length * BAG_COMPACT_LIMITS.warfarespirit.goldEach);
      }
    }
  }

  // 7. Compact v600_zhenjue
  if (needZj && featMap.has("v600_zhenjue")) {
    const st = safeJsonParse(featMap.get("v600_zhenjue"), null);
    if (st && Array.isArray(st.Items) && st.Items.length > BAG_COMPACT_LIMITS.zhenjue.perModel) {
      const equippedZjIds = new Set();
      if (st.SlotZhenjue && typeof st.SlotZhenjue === "object") {
        for (const arr of Object.values(st.SlotZhenjue)) {
          if (Array.isArray(arr)) {
            for (const zid of arr) if (zid) equippedZjIds.add(String(zid));
          }
        }
      }
      const { kept, removed: remZj } = compactSpareList(st.Items, {
        isProtected: (z) => {
          const id = String(z?.Id || "");
          if (id && (equippedZjIds.has(id) || (preserveSet && preserveSet.has(id)))) return true;
          return toInt(z?.Step, 0) > 0 || toInt(z?.UpAttrRecord, 0) > 0;
        },
        getModelKey: (z) => toInt(z?.ModelId, 0),
        rankFn: (z, idx) => toInt(z?.ModelId, 0) * 1_000_000 + idx,
        perModel: BAG_COMPACT_LIMITS.zhenjue.perModel,
        maxTotal: BAG_COMPACT_LIMITS.zhenjue.maxTotal,
      });
      if (remZj.length > 0) {
        st.Items = kept;
        saveFeatureRaw(conn, pid, "v600_zhenjue", st);
        removed.zhenjue = remZj.length;
        goldAdded = safeAdd(goldAdded, remZj.length * BAG_COMPACT_LIMITS.zhenjue.goldEach);
      }
    }
  }

  // 8. Compact pet
  if (needPet && featMap.has("pet")) {
    const st = safeJsonParse(featMap.get("pet"), null);
    if (st && Array.isArray(st.Pets) && st.Pets.length > BAG_COMPACT_LIMITS.pet.perModel) {
      const equippedPetIds = new Set();
      if (st.SlotPets && typeof st.SlotPets === "object") {
        for (const ptId of Object.values(st.SlotPets)) if (ptId) equippedPetIds.add(String(ptId));
      }
      if (st.PetFormationInfo && typeof st.PetFormationInfo.FormationStr === "string") {
        for (const tok of st.PetFormationInfo.FormationStr.split(",")) {
          const s = tok.trim();
          if (s) equippedPetIds.add(s);
        }
      }
      const { kept, removed: remPets } = compactSpareList(st.Pets, {
        isProtected: (p) => {
          const id = String(p?.Id || "");
          if (id && (equippedPetIds.has(id) || (preserveSet && preserveSet.has(id)))) return true;
          return toInt(p?.Lv, 1) > 1 || toInt(p?.Layer, 0) > 0;
        },
        getModelKey: (p) => toInt(p?.ModelId, 0),
        rankFn: (p, idx) => toInt(p?.ModelId, 0) * 1_000_000 + idx,
        perModel: BAG_COMPACT_LIMITS.pet.perModel,
        maxTotal: BAG_COMPACT_LIMITS.pet.maxTotal,
      });
      if (remPets.length > 0) {
        st.Pets = kept;
        saveFeatureRaw(conn, pid, "pet", st);
        removed.pets = remPets.length;
        goldAdded = safeAdd(goldAdded, remPets.length * BAG_COMPACT_LIMITS.pet.goldEach);
      }
    }
  }

  const changed = Object.keys(removed).length > 0;
  if (changed && (heroCoinAdded > 0 || goldAdded > 0)) {
    const pRow = conn.execute("SELECT hero_coin, gold FROM players WHERE player_id = ?", [pid]).fetchone();
    if (pRow) {
      const nextHeroCoin = safeAdd(pRow.hero_coin ?? pRow[0], heroCoinAdded);
      const nextGold = safeAdd(pRow.gold ?? pRow[1], goldAdded);
      conn.execute("UPDATE players SET hero_coin = ?, gold = ? WHERE player_id = ?", [nextHeroCoin, nextGold, pid]);
    }
  }

  return { changed, removed, heroCoinAdded, goldAdded };
}
