// Tiến độ các mốc quà cũ (SuccessTarget), dùng chung cho màn Thành Tích và chấm đỏ.
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_config_engine from "./apk_config_engine.js";
import { EQUIP_MODELS } from "./runtime_env.js";
import { computeEquipArtifactInfo } from "./server_init_helpers.js";

function _int(value, defaultValue = 0) {
  try {
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return defaultValue;
    }
    return Math.trunc(num);
  } catch {
    return defaultValue;
  }
}

function _player_level(conn, player_id) {
  try {
    const row = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
    return row ? _int(row[0]) : 1;
  } catch {
    return 1;
  }
}

// Trả về hàm tính tiến độ của từng mục tiêu
export function success_target_progress(conn, player_id, loginDays) {
  const pRowSt = conn.execute("SELECT lv, fap, star_count, tower_count, star_id FROM players WHERE player_id = ?", [player_id]).fetchone();
  const pLv = Math.max(1, _int(pRowSt?.lv ?? pRowSt?.[0], _player_level(conn, player_id)));
  const pFap = Math.max(0, _int(pRowSt?.fap ?? pRowSt?.[1], 0));
  const pStars = Math.max(0, _int(pRowSt?.star_count ?? pRowSt?.[2], 0));
  // Ngộ Đạo (target 9): số lần đã Ngộ Đạo = star_id (star_count là điểm sao còn lại, bị trừ khi tiêu)
  const pLightenCount = Math.max(0, _int(pRowSt?.star_id ?? pRowSt?.[4], 0));

  const chRow = conn.execute(
    "SELECT COALESCE(MAX(chapter_id), 10) FROM player_chapters WHERE player_id = ? AND chapter_id >= 11 AND chapter_id < 100 AND star_count > 0",
    [player_id]
  ).fetchone();
  const maxClearedCh = Math.max(0, _int(chRow?.[0], 10) - 10);
  const eliteRow = conn.execute(
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ? LIMIT 1",
    [player_id, "elite_battle"]
  ).fetchone();
  let maxEliteCh = 0;
  try {
    const rawElite = eliteRow?.data_json ?? eliteRow?.[0];
    const eliteState = typeof rawElite === "string" ? JSON.parse(rawElite) : rawElite;
    for (const n of Array.isArray(eliteState?.NodeList) ? eliteState.NodeList : []) {
      if (_int(n?.Flag, 0) >= 2) {
        maxEliteCh = Math.max(maxEliteCh, _int(n?.NodeModelId, 10) - 10);
      }
    }
  } catch {}

  // Aggregate real player progression metrics from DB tables & feature states
  const equipRows = conn.execute("SELECT id, equip_model_id, lv, step FROM player_equips WHERE player_id = ?", [player_id]).fetchall();
  const heroRows = conn.execute("SELECT id, lv, step, lianti_lv FROM player_heroes WHERE player_id = ?", [player_id]).fetchall();
  const slotRows = conn.execute("SELECT hero_id FROM player_slots WHERE player_id = ?", [player_id]).fetchall();
  const heroById = new Map(heroRows.map((h) => [String(h.id ?? h[0]), { lv: _int(h.lv ?? h[1], 1), step: _int(h.step ?? h[2], 0), lianti: _int(h.lianti_lv ?? h[3], 0) }]));
  const slottedHeroIds = slotRows.map((s) => String(s.hero_id ?? s[0] ?? "")).filter(Boolean);
  const slottedHeroes = slottedHeroIds.map((id) => heroById.get(id)).filter(Boolean);
  const totalSlotHeroLv = slottedHeroes.reduce((acc, h) => acc + h.lv, 0);
  const treasureCount = _int(conn.execute("SELECT COUNT(*) FROM player_treasures WHERE player_id = ?", [player_id]).fetchone()?.[0], 0);

  const equipStepRows = apk_config_engine._load_items("EquipStepRelation.json") || {};
  let totalEquipStep = 0;
  const equipPinjis = [];
  const eqRowsForArtifact = [];
  for (const eq of equipRows) {
    const eid = eq.id ?? eq[0];
    const mid = _int(eq.equip_model_id ?? eq[1], 0);
    const estep = _int(eq.step ?? eq[3], 0);
    totalEquipStep += estep;
    // Phẩm cấp (pinji) = itemLv gốc + itemLv bậc tiến giai
    const baseItemLv = _int(EQUIP_MODELS?.[mid]?.itemLv, 0);
    const stepTbl = equipStepRows[String(mid)];
    const stepRow = stepTbl && typeof stepTbl === "object" ? stepTbl[String(estep)] : null;
    equipPinjis.push(baseItemLv + _int(stepRow?.itemLv, 0));
    eqRowsForArtifact.push({ id: eid, equip_model_id: mid, step: estep });
  }
  // Gọi lười Tiến Giai Đại Sư cho mốc 37..41 (tránh vòng lặp import)
  let artifactInfoCache = null;
  const getArtifactLv = (partKey) => {
    if (artifactInfoCache === null) {
      try {
        artifactInfoCache = computeEquipArtifactInfo(conn, player_id, { eqRows: eqRowsForArtifact }) || {};
      } catch {
        artifactInfoCache = {};
      }
    }
    if (partKey === "max") {
      return Math.max(
        _int(artifactInfoCache["1"]?.Lv, 0),
        _int(artifactInfoCache["2"]?.Lv, 0),
        _int(artifactInfoCache["3"]?.Lv, 0),
        _int(artifactInfoCache["4"]?.Lv, 0)
      );
    }
    return _int(artifactInfoCache[partKey]?.Lv, 0);
  };

  const readFeatJson = (featName) => {
    const r = conn.execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ? LIMIT 1", [player_id, featName]).fetchone();
    if (!r?.[0]) return {};
    try { return JSON.parse(r[0]) || {}; } catch { return {}; }
  };
  const recJson = readFeatJson("hero_recruit");
  const totalRecruitPulls = _int(recJson.TotalPulls, 0);
  const xhzwJson = readFeatJson("xhzw");
  const lifeAlterCount = Math.max(_int(xhzwJson.LifeAlterCount, 0), _int(xhzwJson.TotalAlterCount, 0));
  const lifeBestIntegral = Math.max(_int(xhzwJson.LifeBestIntegral, 0), _int(xhzwJson.Integral, 0));
  const pvpJson = readFeatJson("pvp");
  const pvpFightCount = Math.max(_int(pvpJson.FightCount, 0), _int(pvpJson.TotalFights, 0), _int(pvpJson.WinCount, 0));
  const pvpWinCount = Math.max(_int(pvpJson.WinCount, 0), _int(pvpJson.TotalWins, 0));
  const bddJson = readFeatJson("bddinfo");
  const bddInfoJ = (bddJson.Info && typeof bddJson.Info === "object") ? bddJson.Info : {};
  const bddStars = Math.max(_int(bddJson.TotalStar, 0), _int(bddJson.HistoryMaxStar, 0), _int(bddJson.StarCount, 0), _int(bddInfoJ.MaxStarCount, 0), _int(bddInfoJ.StarCount, 0), _int(bddJson._WeekStars, 0));
  const zcsfJson = readFeatJson("zcsf");
  const zcsfTotal = Math.max(_int(zcsfJson.TotalZcNum, 0), _int(zcsfJson.ZcNum, 0));
  const bossJson = { ...readFeatJson("boss"), ...readFeatJson("boss_battle") };
  const bossFights = Math.max(_int(bossJson.FightCount, 0), _int(bossJson.TotalFights, 0));
  const bossScore = Math.max(_int(bossJson.Score, 0), _int(bossJson.TotalScore, 0), _int(bossJson.BattleInfo?.JiFen, 0));
  const exploreJson = readFeatJson("explore");
  const exploreCount = Math.max(_int(exploreJson.TotalCount, 0), _int(exploreJson.ExploreCount, 0), _int(exploreJson.TotalExplore, 0));
  const mystRefreshCount = (conn.execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature LIKE 'mystery!_%' ESCAPE '!'", [player_id]).fetchall() || []).reduce((sum, r) => { try { return sum + Math.max(0, _int((JSON.parse(r.data_json ?? r[0]) || {}).Revision, 0)); } catch { return sum; } }, 0);
  const dailyJson = readFeatJson("daily_tasks");
  const dailyProg = dailyJson.Progress || {};
  const teamDungeonCount = Math.max(_int(dailyProg["18"], 0), _int(readFeatJson("teambattle").TotalFights, 0), _int(readFeatJson("team_battle").FightCount, 0));
  const xxbzJson = readFeatJson("xxbz");
  const xxbzMaxHurt = Math.max(_int(xxbzJson.MaxHurt, 0), ...(Array.isArray(xxbzJson.XxbzList) ? xxbzJson.XxbzList.map((b) => _int(b?.HighestHurt, 0)) : [0]));
  const secretTreasureFights = Math.max(_int(xxbzJson.TotalFights, 0), _int(readFeatJson("secret_treasure").FightCount, 0), _int(dailyProg["20"], 0));
  const secretTreasureMaxDmg = Math.max(xxbzMaxHurt, _int(readFeatJson("secret_treasure").MaxDamage, 0));
  const potionJson = readFeatJson("potion_use");
  const potionStaUse = Math.max(0, _int(potionJson.Sta, 0));
  const potionVitUse = Math.max(0, _int(potionJson.Vit, 0));

  const computeProgress = (tid, taskObj) => {
    const conds = apk_full_parity_engine.get_success_target_conditions(tid);
    let reachedNum = _int(taskObj?.Num, 0);
    let maxSeq = 0;

    // Special 2-condition targets (cond1 = required count, cond2 = required level/step)
    if (tid === 5) {
      // Trùm Cường Hóa: cond1 equips at Lv >= cond2
      const seqCounts = {}, sat = new Set();
      for (const c of conds) {
        const reqLv = Math.max(1, _int(c.cond2, 1));
        const cnt = equipRows.filter((e) => _int(e.lv ?? e[2], 1) >= reqLv).length;
        seqCounts[String(c.sequence)] = cnt;
        if (cnt >= c.cond1) { maxSeq = Math.max(maxSeq, c.sequence); sat.add(c.sequence); }
        reachedNum = Math.max(reachedNum, cnt);
      }
      return { reachedNum, maxSeq, seqCounts, sat };
    }
    if (tid === 6) {
      // Cao Thủ Đột Phá: cond1 slotted heroes at step >= cond2
      const seqCounts = {}, sat = new Set();
      for (const c of conds) {
        const reqStep = Math.max(0, _int(c.cond2, 1));
        const cnt = slottedHeroes.filter((h) => h.step >= reqStep).length;
        seqCounts[String(c.sequence)] = cnt;
        if (cnt >= c.cond1) { maxSeq = Math.max(maxSeq, c.sequence); sat.add(c.sequence); }
        reachedNum = Math.max(reachedNum, cnt);
      }
      return { reachedNum, maxSeq, seqCounts, sat };
    }
    if (tid === 19) {
      // Tăng Cấp Tr.Bị (modelID 4918): 4 trang bị có phẩm cấp >= cond1
      const seqCounts = {}, sat = new Set();
      for (const c of conds) {
        const cnt = equipPinjis.filter((p) => p >= c.cond1).length;
        seqCounts[String(c.sequence)] = cnt;
        if (cnt >= 4) { maxSeq = Math.max(maxSeq, c.sequence); sat.add(c.sequence); }
        reachedNum = Math.max(reachedNum, cnt);
      }
      return { reachedNum, maxSeq, seqCounts, sat };
    }
    if (tid === 29) {
      // Tướng Chính Cam đạt Lv cond2 (cond1 count)
      const seqCounts = {}, sat = new Set();
      for (const c of conds) {
        const reqLv = Math.max(1, _int(c.cond2, c.cond1));
        const cnt = slottedHeroes.filter((h) => h.lv >= reqLv).length;
        seqCounts[String(c.sequence)] = cnt;
        if (cnt >= Math.max(1, c.cond1)) { maxSeq = Math.max(maxSeq, c.sequence); sat.add(c.sequence); }
        reachedNum = Math.max(reachedNum, cnt);
      }
      return { reachedNum, maxSeq, seqCounts, sat };
    }

    if (tid === 1) reachedNum = Math.max(reachedNum, maxClearedCh);
    else if (tid === 2) reachedNum = Math.max(reachedNum, pLv);
    else if (tid === 3) reachedNum = Math.max(reachedNum, loginDays);
    else if (tid === 4) reachedNum = Math.max(reachedNum, totalRecruitPulls);
    else if (tid === 7 || tid === 8) reachedNum = Math.max(reachedNum, slottedHeroes.length);
    else if (tid === 9) reachedNum = Math.max(reachedNum, pLightenCount);
    else if (tid === 10) reachedNum = Math.max(reachedNum, treasureCount);
    else if (tid === 11) reachedNum = Math.max(reachedNum, pvpFightCount);
    else if (tid === 13) reachedNum = Math.max(reachedNum, pvpWinCount);
    else if (tid === 14) reachedNum = Math.max(reachedNum, maxEliteCh);
    else if (tid === 15) reachedNum = Math.max(reachedNum, totalSlotHeroLv);
    else if (tid === 16) reachedNum = Math.max(reachedNum, mystRefreshCount);
    else if (tid === 17) reachedNum = Math.max(reachedNum, bossFights);
    else if (tid === 18) reachedNum = Math.max(reachedNum, bddStars);
    else if (tid === 22) reachedNum = Math.max(reachedNum, lifeAlterCount);
    else if (tid === 32) reachedNum = Math.max(reachedNum, lifeBestIntegral);
    else if (tid === 23) reachedNum = Math.max(reachedNum, potionStaUse);
    else if (tid === 24) reachedNum = Math.max(reachedNum, potionVitUse);
    else if (tid === 25) reachedNum = Math.max(reachedNum, zcsfTotal);
    else if (tid === 26) reachedNum = Math.max(reachedNum, secretTreasureFights);
    else if (tid === 27) reachedNum = Math.max(reachedNum, teamDungeonCount);
    else if (tid === 31) reachedNum = Math.max(reachedNum, pFap);
    else if (tid === 33) reachedNum = Math.max(reachedNum, secretTreasureMaxDmg);
    else if (tid === 34) reachedNum = Math.max(reachedNum, totalEquipStep);
    else if (tid === 35) reachedNum = Math.max(reachedNum, bossScore);
    else if (tid === 36) reachedNum = Math.max(reachedNum, exploreCount);
    else if (tid === 37) reachedNum = Math.max(reachedNum, getArtifactLv("1"));
    else if (tid === 38) reachedNum = Math.max(reachedNum, getArtifactLv("2"));
    else if (tid === 39) reachedNum = Math.max(reachedNum, getArtifactLv("3"));
    else if (tid === 40) reachedNum = Math.max(reachedNum, getArtifactLv("4"));
    else if (tid === 41) reachedNum = Math.max(reachedNum, getArtifactLv("max"));

    for (const c of conds) {
      if (reachedNum >= c.cond1) maxSeq = Math.max(maxSeq, c.sequence);
    }
    return { reachedNum, maxSeq };
  };
  return computeProgress;
}

// Bộ nhớ 60 giây của chấm đỏ Quà Thành Tích cũ; nhận quà xong thì xoá
export const oldSuccessRedDotCache = new Map(); // playerId -> { at, val }

// Kiểm tra xem thành tích/mốc quà cũ có phần quà nào đạt nhưng chưa nhận hay không
export function success_target_claimable(progress, targetIds, claimedMap) {
  if (!progress || !Array.isArray(targetIds)) return false;
  for (const tid of targetIds) {
    const conds = apk_full_parity_engine.get_success_target_conditions(tid);
    if (!conds || conds.length === 0) continue;
    const { reachedNum, sat } = progress(tid, null);
    const claimed = Array.isArray(claimedMap?.[String(tid)]) ? claimedMap[String(tid)] : [];
    for (const c of conds) {
      const reached = sat ? sat.has(c.sequence) : reachedNum >= c.cond1;
      if (reached && !claimed.includes(c.sequence)) {
        return true;
      }
    }
  }
  return false;
}
