import { simulateQuickPvpTeams } from "./multiplayer_store.js";

const isUnit = (u) => Boolean(u && typeof u === "object" && Object.keys(u).length > 0);

export function pickOpponent(conn, playerId, myFap, minLv, rnd = Math.random) {
  const fap = Math.max(1, Number(myFap) || 1);
  const lv = Math.max(1, Number(minLv) || 1);
  const pid = String(playerId);
  const cols = "player_id, player_name, lv, fap, head_image_id, fashion_model_id, server_id";
  const low = conn.execute(
    `SELECT ${cols} FROM players WHERE player_id <> ? AND lv >= ? AND fap > 0 AND fap <= ? ORDER BY fap DESC LIMIT 5`,
    [pid, lv, fap],
  ).fetchall();
  const high = conn.execute(
    `SELECT ${cols} FROM players WHERE player_id <> ? AND lv >= ? AND fap > 0 AND fap > ? ORDER BY fap ASC LIMIT 5`,
    [pid, lv, fap],
  ).fetchall();
  const pool = [...low, ...high];
  if (pool.length === 0) return null;

  // Ưu tiên đối thủ vừa sức để tránh chênh lệch quá lớn
  const near = pool.filter((r) => {
    const rf = Number(r.fap || 0);
    return rf >= fap * 0.7 && rf <= fap * 1.3;
  });
  if (near.length > 0) {
    const idx = Math.min(near.length - 1, Math.max(0, Math.floor(rnd() * near.length)));
    return near[idx];
  }

  let best = pool[0];
  let bestDiff = Math.abs(Number(best.fap || 0) - fap);
  for (let i = 1; i < pool.length; i++) {
    const d = Math.abs(Number(pool[i].fap || 0) - fap);
    if (d < bestDiff) {
      best = pool[i];
      bestDiff = d;
    }
  }
  return best;
}

export function validFormation(list, attrs) {
  if (!Array.isArray(list) || list.length !== 9) return false;
  const seen = new Set();
  for (const v of list) {
    if (!Number.isInteger(v) || v < 1 || v > 9 || seen.has(v)) return false;
    seen.add(v);
  }
  // Nhân vật chính (1) bắt buộc nằm trong 6 ô ra trận
  if (!list.slice(0, 6).includes(1)) return false;
  const owned = new Set(
    (Array.isArray(attrs) ? attrs : [])
      .map((a) => Number(a?.Formation))
      .filter((f) => f >= 7 && f <= 9),
  );
  for (let i = 0; i < 6; i++) {
    if (list[i] >= 7 && !owned.has(list[i])) return false;
  }
  return true;
}

export function arrangeFight(fight, formation, attrs) {
  const obj = fight?.FightObjs?.[0];
  if (!obj || !Array.isArray(obj.Heros)) return fight;
  const list = Array.from({ length: 9 }, (_, i) => Number(formation?.[`Formation${i + 1}`]));
  if (!validFormation(list, attrs)) return fight;

  const origHeros = Array.from({ length: 12 }, (_, i) => obj.Heros[i] || {});
  const origPets = Array.isArray(obj.Pets) ? obj.Pets : [];
  const hasPets = origPets.length > 0;
  const newMyHeros = [];
  const newMyPets = [];

  for (let pos = 1; pos <= 6; pos++) {
    const idx = list[pos - 1];
    if (idx <= 6) {
      const h = origHeros[idx - 1];
      newMyHeros.push(isUnit(h) ? { ...h, SlotId: pos } : {});
      if (hasPets) {
        const pt = origPets[idx - 1];
        newMyPets.push(isUnit(pt) ? { ...pt } : {});
      }
    } else {
      const fighter = (Array.isArray(attrs) ? attrs : []).find((a) => Number(a?.Formation) === idx)?.Fighter;
      newMyHeros.push(isUnit(fighter) ? { ...fighter, SlotId: pos } : {});
      if (hasPets) newMyPets.push({});
    }
  }

  // Tránh đội hình trống khiến trận không thể chạy
  if (!newMyHeros.some(isUnit)) return fight;

  obj.Heros = [...newMyHeros, ...origHeros.slice(6, 12)];
  if (hasPets) {
    obj.Pets = [...newMyPets, ...Array.from({ length: 6 }, (_, i) => origPets[6 + i] || {})];
  } else {
    obj.Pets = [];
  }
  fight.ClientHeros = obj.Heros;
  if (Array.isArray(obj.TeamData) && obj.TeamData[0]) {
    obj.TeamData[0].Fsp = newMyHeros.reduce((sum, h) => sum + (isUnit(h) ? Number(h.FSP || 0) : 0), 0);
  }
  return fight;
}

export function decayFactor(mapCfg, occupyTime, now) {
  const buckleTime = Math.max(1, Number(mapCfg?.buckleTime || 1));
  const buckleAttrR = Math.max(0, Number(mapCfg?.buckleAttrR || 0));
  const buckleAttrMinR = Math.max(0, Math.min(10000, Number(mapCfg?.buckleAttrMinR ?? 10000)));
  const elapsed = Math.max(0, Number(now || 0) - Number(occupyTime || 0));
  const steps = Math.floor(elapsed / buckleTime);
  const ratio = Math.max(10000 - steps * buckleAttrR, buckleAttrMinR) / 10000;
  return Math.min(1, Math.max(0, ratio));
}

export function weakenFoe(fight, k) {
  const obj = fight?.FightObjs?.[0];
  if (!obj || !Array.isArray(obj.Heros)) return fight;
  const factor = Math.max(0, Number(k ?? 1));
  for (let i = 6; i < 12; i++) {
    const h = obj.Heros[i];
    if (!isUnit(h)) continue;
    h.HP = Math.max(1, Math.trunc(Number(h.HP || 1) * factor));
    h.MaxHP = Math.max(1, Math.trunc(Number(h.MaxHP || h.HP || 1) * factor));
    h.TotalHp = Math.max(1, Math.trunc(Number(h.TotalHp || h.MaxHP || 1) * factor));
    h.AP = Math.max(1, Math.trunc(Number(h.AP || 1) * factor));
    h.DEF = Math.max(1, Math.trunc(Number(h.DEF || 1) * factor));
  }
  fight.EnemyList = obj.Heros.slice(6, 12).filter(isUnit);
  fight.ClientHeros = obj.Heros;
  return fight;
}

export function sealFight(fight) {
  const obj = fight?.FightObjs?.[0];
  if (!obj) return 0;
  // Đồng bộ seed ngẫu nhiên giữa máy chủ và client
  obj.StableRand = 1;
  obj.CombatRounds = 30;
  const heros = Array.isArray(obj.Heros) ? obj.Heros : [];
  const td = Array.isArray(obj.TeamData) ? obj.TeamData : [{}, {}];
  const isWin = simulateQuickPvpTeams(
    heros.slice(0, 6),
    heros.slice(6, 12),
    Number(td[0]?.Fsp || 0),
    Number(td[1]?.Fsp || 0),
    Number(td[0]?.Fap || 0),
    Number(td[1]?.Fap || 0),
    {},
  );
  const win = isWin ? 1 : 0;

  fight.FightResult = win;
  fight.Win = isWin;
  fight.IsWin = win;
  fight.IsWinFight = win;
  fight.Star = isWin ? 3 : 0;
  return win;
}

export function lootOf(fight, limitTbl, minQuality) {
  const obj = fight?.FightObjs?.[0];
  if (!obj || !Array.isArray(obj.Heros)) return [];
  const minQ = Number(minQuality || 0);
  const out = [];
  for (let i = 0; i < 6; i++) {
    const h = obj.Heros[6 + i];
    if (!isUnit(h)) continue;
    const modelId = Number(h.HeroModelId || 0);
    if (modelId <= 0) continue;
    if (Number(h.Quality || 0) < minQ) continue;
    if (limitTbl && limitTbl[String(modelId)]) continue;
    out.push({
      Formation: -(i + 1),
      HeroModelId: modelId,
      Step: Number(h.Step || 0),
      Lv: Number(h.Lv || 1),
      // bỏ tên chủ cũ để trận đấu hiện tên tướng
      Fighter: { ...h, NpcName: "" },
    });
  }
  return out;
}

export function publicAttrs(attrs) {
  return (Array.isArray(attrs) ? attrs : []).map(({ Fighter, ...rest }) => rest);
}

export function pointsOf(shared, mapId, total, isValid) {
  const key = String(mapId);
  const raw = Array.isArray(shared?.Maps?.[key]) ? shared.Maps[key] : [];
  const list = raw.filter((pt) => {
    if (!pt || !isValid(pt.PlayerId)) return false;
    const pid = Number(pt.PointId);
    return Number.isInteger(pid) && pid >= 0 && pid < total;
  });
  if (shared && shared.Maps) {
    shared.Maps[key] = list;
  }
  return list;
}

export function pointView(list) {
  return (Array.isArray(list) ? list : []).map((pt) => ({
    ...pt,
    TurritoryTime: Number(pt.OccupyTime || 0),
    AddPrestige: 50,
    FashionModelId: pt.FashionModelId || 0,
  }));
}

export function settleMatch(info, mapItems, win) {
  const cfg = mapItems?.[String(info.MapId)] || {};
  const need = Math.max(1, Number(cfg.upLvStarsNum || 5));
  if (win) {
    info.WinNum = Number(info.WinNum || 0) + 1;
    info.Prestige = Number(info.Prestige || 0) + Number(cfg.prestige || 80);
    info.Star = Number(info.Star || 0) + 1;
    if (info.Star >= need) {
      if (mapItems?.[String(info.MapId + 1)]) {
        info.MapId += 1;
        info.Star = 0;
      } else {
        info.Star = need;
      }
    }
  } else if (cfg.isDropLv === true) {
    const curStar = Number(info.Star || 0);
    if (curStar > 0) {
      info.Star = curStar - 1;
    } else if (mapItems?.[String(info.MapId - 1)]) {
      info.MapId -= 1;
      const lowerNeed = Math.max(1, Number(mapItems[String(info.MapId)]?.upLvStarsNum || 5));
      info.Star = lowerNeed - 1;
    }
  }
  info.Lv = info.MapId;
  return info;
}
