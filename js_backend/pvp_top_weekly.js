// Đấu trường Liên Server Top 32 hàng tuần: chốt kết quả bằng engine thật và lưu replay.
import { Worker } from "node:worker_threads";
import * as mp from "./multiplayer_store.js";
import { rank_fixtures } from "./rpc_common.js";

const VN_OFFSET_SEC = 7 * 3600;
const WEEK_SEC = 7 * 86400;
const BRACKET_FEATURE = "pvp_inter_top_bracket";
const FIGHT_FEATURE_PREFIX = "pvp_inter_top_fight_";
// Đổi cách chọn người hoặc cách chấm thì tăng số này: bảng tuần đang chạy được chấm lại một lần.
export const BRACKET_RULE = 2;

function _pack_top_is_win(rounds) {
  let played = 0;
  let wins = 0;
  for (let i = 0; i < rounds.length; i++) {
    played |= 1 << i;
    if (rounds[i]) wins |= 1 << i;
  }
  return ((wins << 16) | played) >>> 0;
}

function _deterministic_top_seed(keyStr) {
  let h = 2166136261 >>> 0;
  const s = String(keyStr || "top");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 2147483646) + 1;
}

function replayObj(fight, seed, allyName) {
  const out = {
    ...fight,
    CombatRounds: -1,
    IsPVP: true,
    RandNum: seed,
    StableRand: 1,
    AllyName: allyName,
  };
  if (allyName && fight && Array.isArray(fight.Heros)) {
    out.Heros = fight.Heros.map((h) => {
      if (!h || !(h.SlotId >= 1 && h.SlotId <= 6) || h.NpcName) return h;
      const id = h.HeroModelId;
      const isProtagonist =
        (id >= 12010001 && id <= 12010010) ||
        id === 12010014 ||
        id === 12010015 ||
        id === 12010018 ||
        id === 12010019;
      return isProtagonist ? { ...h, NpcName: allyName } : h;
    });
  }
  return out;
}

export function weekStart(nowSec) {
  const localSec = Math.floor(Number(nowSec) || 0) + VN_OFFSET_SEC;
  const dayIdx = Math.floor(localSec / 86400);
  const dow = (((dayIdx + 3) % 7) + 7) % 7;
  return (dayIdx - dow) * 86400 - VN_OFFSET_SEC;
}

export function listEntrants(conn) {
  const local = mp.listRealPlayers(conn, { serverId: null, limit: 32, includeRemote: false }) || [];
  const peers = mp.listCrossClusterPlayers({ limit: 5000 }) || [];
  const seen = new Set();
  const realPool = [];
  for (const p of [...local, ...peers]) {
    if (!p) continue;
    const pid = String(p.PlayerId || "");
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    if (Number(p.IsBot) === 1 || mp.isBotPlayerId(pid)) continue;
    realPool.push(p);
  }
  realPool.sort((a, b) => {
    const fapDiff = (Number(b.FAP) || 0) - (Number(a.FAP) || 0);
    if (fapDiff !== 0) return fapDiff;
    const idA = String(a.PlayerId || "");
    const idB = String(b.PlayerId || "");
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });
  const pool = realPool.slice(0, 32);
  const poolSeen = new Set(pool.map((p) => String(p.PlayerId)));
  for (const fx of rank_fixtures()) {
    const pid = String(fx.PlayerId || "");
    if (!pid || poolSeen.has(pid)) continue;
    poolSeen.add(pid);
    pool.push(fx);
  }
  while (pool.length < 32) {
    const idx = pool.length + 1;
    pool.push({
      PlayerId: `top_bot_${idx}`,
      Name: `Cao Thủ ${idx}`,
      HeadImageId: 12010001 + (idx % 6),
      ServerId: 1,
      Zone: "S1",
      GuildName: "Chiến Thần",
      FashionModelId: 0,
      FAP: Math.max(15000, 180000 - idx * 3500),
    });
  }
  const toSide = (p) => {
    const sName = p.Zone || p.ServerName || mp.getServerName(p.ServerId ?? 1);
    return {
      Id: String(p.PlayerId || ""),
      Name: String(p.Name || "Chiến Binh"),
      HeadImageId: Number(p.HeadImageId || 12010004) || 12010004,
      ServerId: Number(p.ServerId || 1) || 1,
      Zone: String(sName),
      GuildName: String(p.GuildName || p.Guild || ""),
      FashionModelId: Number(p.FashionModelId || 0) || 0,
      FAP: Math.max(1000, Number(p.FAP || 30000) || 30000),
    };
  };
  return pool.slice(0, 32).map(toSide);
}

export function needsBuild(conn, nowSec) {
  const stored = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, BRACKET_FEATURE, () => null);
  if (!stored || typeof stored !== "object" || !Array.isArray(stored.rows)) return true;
  if (stored.rule !== BRACKET_RULE) return true;
  return stored.week !== weekStart(nowSec);
}

export async function buildBracket({ nowSec, entrants, makeFight, runFight }) {
  const week = weekStart(nowSec);
  const battleTime = week + WEEK_SEC;
  const rows = [];
  const reports = {};
  const fights = [];
  const pairCache = new Map();
  let nextFightNo = 0;

  async function runRound(obj, label) {
    let res = await runFight({ FightObjs: [obj] });
    if (res === null || res === undefined) {
      res = await runFight({ FightObjs: [obj] });
    }
    if (res !== 0 && res !== 1) {
      throw new Error(`runFight could not decide ${label}: ${res}`);
    }
    return res;
  }

  async function resolvePair(a, b) {
    const pairKey = `${a.Id}__${b.Id}`;
    const cached = pairCache.get(pairKey);
    if (cached) return cached;

    const fightNo = ++nextFightNo;
    const rawFight = await makeFight(a, b);
    const { RandNum: _dropRand, ...fight } = rawFight || {};
    fights.push({ no: fightNo, week, allyName: a.Name, fight });

    const rounds = [];
    for (let k = 1; k <= 2; k++) {
      const seed = _deterministic_top_seed(`${week}_${a.Id}_${b.Id}_r${k}`);
      const w = await runRound(replayObj(fight, seed, a.Name), `${pairKey}_r${k}`);
      rounds.push({ seed, w });
    }
    if (rounds[0].w !== rounds[1].w) {
      const seed = _deterministic_top_seed(`${week}_${a.Id}_${b.Id}_r3`);
      const w = await runRound(replayObj(fight, seed, a.Name), `${pairKey}_r3`);
      rounds.push({ seed, w });
    }

    const entry = { fightNo, rounds };
    pairCache.set(pairKey, entry);
    return entry;
  }

  for (let g = 1; g <= 4; g++) {
    let seeded = entrants.slice(0, 32).map((_, i) => entrants[(i + (g - 1) * 4) % entrants.length]);
    for (const st of [32, 16, 8, 4, 2]) {
      const count = st / 2;
      const nextRound = [];
      for (let m = 0; m < count; m++) {
        const a = seeded[m * 2];
        const b = seeded[m * 2 + 1];
        const { fightNo, rounds } = await resolvePair(a, b);
        const rIds = [];
        const roundArr = [];
        for (let i = 0; i < rounds.length; i++) {
          const rid = `g${g}_s${st}_m${m + 1}_r${i + 1}`;
          const { seed, w } = rounds[i];
          rIds.push(rid);
          roundArr.push(w);
          reports[rid] = { f: fightNo, seed, w };
        }
        const totalWins = roundArr.reduce((acc, v) => acc + v, 0);
        const aWinsMatch = totalWins >= Math.ceil(roundArr.length / 2);
        const winner = aWinsMatch ? a : b;
        rows.push({
          GroupId: g,
          Strong: st,
          AttackerId: a.Id,
          AttackerName: a.Name,
          AttackerHeadImageId: a.HeadImageId,
          AttackerServerId: a.ServerId,
          AttackerZone: a.Zone,
          AttackerGuildName: a.GuildName,
          AttackerFashionModelId: a.FashionModelId,
          AttackerFAP: a.FAP,
          DefenderId: b.Id,
          DefenderName: b.Name,
          DefenderHeadImageId: b.HeadImageId,
          DefenderServerId: b.ServerId,
          DefenderZone: b.Zone,
          DefenderGuildName: b.GuildName,
          DefenderFashionModelId: b.FashionModelId,
          DefenderFAP: b.FAP,
          BattleReportId: rIds.join(","),
          IsWin: _pack_top_is_win(roundArr),
          BattleTime: battleTime,
          WinnerId: winner.Id,
        });
        nextRound.push(winner);
      }
      seeded = nextRound;
    }
    const champ = seeded[0];
    rows.push({
      GroupId: g,
      Strong: 1,
      AttackerId: champ.Id,
      AttackerName: champ.Name,
      AttackerHeadImageId: champ.HeadImageId,
      AttackerServerId: champ.ServerId,
      AttackerZone: champ.Zone,
      AttackerGuildName: champ.GuildName,
      AttackerFashionModelId: champ.FashionModelId,
      AttackerFAP: champ.FAP,
      DefenderId: champ.Id,
      DefenderName: champ.Name,
      DefenderHeadImageId: champ.HeadImageId,
      DefenderServerId: champ.ServerId,
      DefenderZone: champ.Zone,
      DefenderGuildName: champ.GuildName,
      DefenderFashionModelId: champ.FashionModelId,
      DefenderFAP: champ.FAP,
      BattleReportId: "",
      IsWin: _pack_top_is_win([1, 1]),
      BattleTime: battleTime,
      WinnerId: champ.Id,
    });
  }

  return {
    bracket: { week, rule: BRACKET_RULE, builtAt: nowSec, battleTime, rows, reports },
    fights,
  };
}

export function saveBracket(conn, built) {
  for (const item of built.fights || []) {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, `${FIGHT_FEATURE_PREFIX}${item.no}`, {
      week: item.week,
      allyName: item.allyName,
      fight: item.fight,
    });
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, BRACKET_FEATURE, built.bracket);
}

export function loadBracket(conn) {
  const stored = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, BRACKET_FEATURE, () => null);
  if (!stored || typeof stored !== "object" || !Array.isArray(stored.rows)) return null;
  const groups = new Map();
  const matchIndex = new Map();
  for (const row of stored.rows) {
    if (!row) continue;
    const g = Number(row.GroupId);
    const st = Number(row.Strong);
    let stages = groups.get(g);
    if (!stages) {
      stages = new Map();
      groups.set(g, stages);
    }
    let list = stages.get(st);
    if (!list) {
      list = [];
      stages.set(st, list);
    }
    list.push(row);
    if (row.BattleReportId) {
      for (const rid of String(row.BattleReportId).split(",")) {
        const id = rid.trim();
        if (id) matchIndex.set(id, row);
      }
    }
  }
  return {
    week: stored.week,
    battleTime: stored.battleTime,
    groups,
    matchIndex,
  };
}

export function loadReplay(conn, reportId) {
  if (!reportId) return null;
  const bracket = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, BRACKET_FEATURE, () => null);
  if (!bracket || typeof bracket !== "object" || !bracket.reports || typeof bracket.reports !== "object") {
    return null;
  }
  const rec = bracket.reports[String(reportId)];
  if (!rec) return null;
  const stored = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, `${FIGHT_FEATURE_PREFIX}${rec.f}`, () => null);
  if (!stored || typeof stored !== "object" || !stored.fight || stored.week !== bracket.week) {
    return null;
  }
  const w = rec.w ? 1 : 0;
  const obj = replayObj(stored.fight, rec.seed, stored.allyName);
  const heros = Array.isArray(obj.Heros) ? obj.Heros : [];
  return {
    FightResult: w,
    IsWin: w,
    IsWinFight: w,
    Win: w === 1,
    Star: w ? 3 : 0,
    EnemyList: heros.slice(6).filter((h) => h && Object.keys(h).length),
    ClientHeros: heros,
    FightObjs: [obj],
  };
}

export function localServerId(conn) {
  const node = /s([1-9])$/.exec(String(process.env.INU_NODE_ID || ""));
  if (node) return Number(node[1]);
  if (!conn || typeof conn.execute !== "function") return 1;
  try {
    const row = conn
      .execute(
        "SELECT server_id FROM players WHERE is_new_player = 0 GROUP BY server_id ORDER BY COUNT(*) DESC, server_id ASC LIMIT 1",
        [],
      )
      .fetchone();
    const sid = Number(row?.server_id);
    return Number.isInteger(sid) && sid > 0 ? sid : 1;
  } catch {
    return 1;
  }
}

export function exportBracket(conn, week) {
  const bracket = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, BRACKET_FEATURE, () => null);
  if (
    !bracket ||
    typeof bracket !== "object" ||
    bracket.week !== week ||
    bracket.rule !== BRACKET_RULE ||
    !Array.isArray(bracket.rows) ||
    !bracket.reports ||
    typeof bracket.reports !== "object"
  ) {
    return null;
  }
  const fightNos = new Set();
  for (const rec of Object.values(bracket.reports)) {
    if (!rec || typeof rec !== "object") return null;
    const no = rec.f;
    if (!Number.isInteger(no) || no <= 0) return null;
    fightNos.add(no);
  }
  const fights = [];
  for (const no of Array.from(fightNos).sort((a, b) => a - b)) {
    const stored = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, `${FIGHT_FEATURE_PREFIX}${no}`, () => null);
    if (
      !stored ||
      typeof stored !== "object" ||
      stored.week !== week ||
      !stored.fight ||
      typeof stored.fight !== "object"
    ) {
      return null;
    }
    fights.push({
      no,
      week: stored.week,
      allyName: stored.allyName,
      fight: stored.fight,
    });
  }
  return { bracket, fights };
}

export function importBracket(conn, data, week) {
  if (!data || typeof data !== "object") return false;
  const bracket = data.bracket;
  if (
    !bracket ||
    typeof bracket !== "object" ||
    bracket.week !== week ||
    bracket.rule !== BRACKET_RULE ||
    !Array.isArray(bracket.rows) ||
    bracket.rows.length === 0 ||
    !bracket.reports ||
    typeof bracket.reports !== "object" ||
    Array.isArray(bracket.reports)
  ) {
    return false;
  }
  if (!Array.isArray(data.fights)) return false;
  const fightByNo = new Map();
  for (const item of data.fights) {
    if (!item || typeof item !== "object") return false;
    if (!Number.isInteger(item.no) || item.no <= 0) return false;
    if (item.week !== week) return false;
    if (!item.fight || typeof item.fight !== "object" || Array.isArray(item.fight)) return false;
    fightByNo.set(item.no, item);
  }
  for (const rec of Object.values(bracket.reports)) {
    if (!rec || typeof rec !== "object" || !fightByNo.has(rec.f)) return false;
  }
  saveBracket(conn, data);
  return true;
}

export function createFightRunner({ timeoutMs = 60000 } = {}) {
  let worker = null;
  let closed = false;
  let nextId = 0;
  let queue = Promise.resolve();

  function ensureWorker() {
    if (!worker) {
      worker = new Worker(new URL("./xxbz_shadow_worker.cjs", import.meta.url), {
        resourceLimits: { maxOldGenerationSizeMb: 192 },
      });
      worker.unref();
    }
    return worker;
  }

  function runOne(fightInfo) {
    if (closed || !fightInfo || typeof fightInfo !== "object") return Promise.resolve(null);
    let w;
    try {
      w = ensureWorker();
    } catch {
      return Promise.resolve(null);
    }
    const id = ++nextId;
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;

      function cleanup() {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        w.off("message", onMessage);
        w.off("error", onError);
        w.off("exit", onExit);
      }

      function finish(val) {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(val);
      }

      function onMessage(msg) {
        if (!msg || msg.id !== id) return;
        finish(msg.ok && (msg.win === 0 || msg.win === 1) ? msg.win : null);
      }

      function onError() {
        if (worker === w) worker = null;
        Promise.resolve(w.terminate()).catch(() => {});
        finish(null);
      }

      function onExit() {
        if (worker === w) worker = null;
        finish(null);
      }

      w.on("message", onMessage);
      w.on("error", onError);
      w.on("exit", onExit);

      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          if (worker === w) worker = null;
          Promise.resolve(w.terminate()).catch(() => {});
          finish(null);
        }, timeoutMs);
      }

      try {
        w.postMessage({ id, kind: "pvp", variant: "web", fightInfo });
      } catch {
        finish(null);
      }
    });
  }

  return {
    run(fightInfo) {
      const job = queue.then(() => runOne(fightInfo));
      queue = job.catch(() => null);
      return job;
    },
    close() {
      closed = true;
      if (worker) {
        const w = worker;
        worker = null;
        Promise.resolve(w.terminate()).catch(() => {});
      }
    },
  };
}
