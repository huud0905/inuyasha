import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import * as apk_config_engine from "./apk_config_engine.js";
import { recordError } from "./error_log.js";

const REGISTRY_FEATURE = "timed_recruit_runs";
const ENUM_IDS = [81, 82, 83, 84, 85, 86, 87];
const HISTORY_LIMIT = 40;
const SETTLE_GRACE_SEC = 120;

function normalizeNow(now) {
  return now == null ? Math.floor(Date.now() / 1000) : mp.safeInt(now, Math.floor(Date.now() / 1000));
}

function loadRegistry(conn, sid) {
  const reg = mp.loadSharedState(conn, mp.serverScope(sid), REGISTRY_FEATURE, () => ({
    runs: {},
    history: [],
  }));
  if (!reg || typeof reg !== "object") {
    return { runs: {}, history: [] };
  }
  if (!reg.runs || typeof reg.runs !== "object" || Array.isArray(reg.runs)) {
    reg.runs = {};
  }
  if (!Array.isArray(reg.history)) {
    reg.history = [];
  }
  return reg;
}

function saveRegistry(conn, sid, reg) {
  if (Array.isArray(reg.history) && reg.history.length > HISTORY_LIMIT) {
    reg.history = reg.history.slice(-HISTORY_LIMIT);
  }
  mp.saveSharedState(conn, mp.serverScope(sid), REGISTRY_FEATURE, reg);
}

function itemEnumId(it) {
  return mp.safeInt(it?.ExtraInfo?.ActivityEnumId ?? it?.ActivityId, 0);
}

function getActiveRecruitItems(conn, sid, nowSec) {
  const activeOpen = admin_engine.getActiveTimedActivityOpenInfo(conn, nowSec, sid);
  return Array.isArray(activeOpen?.["9300"]) ? activeOpen["9300"] : [];
}

function findActiveRecruitItem(conn, sid, enumId, nowSec) {
  const eid = mp.safeInt(enumId, 0);
  if (eid < 81 || eid > 87) return null;
  const list = getActiveRecruitItems(conn, sid, nowSec);
  return list.find((it) => itemEnumId(it) === eid) || null;
}

function parseResourceList(raw) {
  if (typeof raw !== "string" || !raw.trim()) return [];
  const out = [];
  for (const part of raw.split("||")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const segs = trimmed.split(",").map((s) => s.trim());
    if (segs.length < 3) continue;
    const ResourceTypeSub = mp.safeInt(segs[0], 0);
    const ModelId = mp.safeInt(segs[1], 0);
    const Count = mp.safeInt(segs[2], 0);
    if (ResourceTypeSub > 0 && Count > 0) {
      out.push({ ResourceTypeSub, ModelId, Count });
    }
  }
  return out;
}

function collectRewardTiers(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectRewardTiers(item, out);
    return out;
  }
  if (
    Object.prototype.hasOwnProperty.call(node, "rankMin") &&
    Object.prototype.hasOwnProperty.call(node, "rankMax") &&
    Object.prototype.hasOwnProperty.call(node, "resourceList")
  ) {
    out.push({
      rankMin: mp.safeInt(node.rankMin, 0),
      rankMax: mp.safeInt(node.rankMax, 0),
      resources: parseResourceList(node.resourceList),
    });
    return out;
  }
  for (const val of Object.values(node)) {
    collectRewardTiers(val, out);
  }
  return out;
}

function loadRewardTiers(enumId) {
  const eid = mp.safeInt(enumId, 0);
  const allItems = apk_config_engine._load_items("TimedRecruitRankrewardModel.json") || {};
  const root = allItems[String(eid)] ?? allItems[eid];
  return collectRewardTiers(root, []);
}

function findTierResources(tiers, rank) {
  for (const t of tiers) {
    if (rank >= t.rankMin && rank <= t.rankMax && t.resources.length > 0) {
      return t.resources;
    }
  }
  return null;
}

// Lấy hạn mức điểm tối thiểu để vào BXH chiêu mộ
export function recruitLimit(eid) {
  const items = apk_config_engine._load_items("TimedRecruitModel.json") || {};
  const row = items[String(eid)] ?? items[eid];
  const limit = mp.safeInt(row?.limitNum, 0);
  return limit > 0 ? limit : 1000;
}

export function boardKey(enumId, runId) {
  return `shared_timed_recruit_rank_${mp.safeInt(enumId, 81)}_r${mp.safeInt(runId, 0)}`;
}

export function ensureRun(conn, sid, enumId, now) {
  const serverId = mp.safeInt(sid, 0);
  const eid = mp.safeInt(enumId, 0);
  const nowSec = normalizeNow(now);
  if (eid < 81 || eid > 87) return null;

  const active = findActiveRecruitItem(conn, serverId, eid, nowSec);
  if (!active) return null;

  const activeStart = mp.safeInt(active.StartDate, nowSec);
  const activeEnd = mp.safeInt(active.EndDate, 0);
  const key = String(eid);

  let reg = loadRegistry(conn, serverId);
  const existing = reg.runs[key];

  if (existing) {
    const runEnd = mp.safeInt(existing.end, 0);
    if (nowSec <= runEnd || activeStart <= runEnd) {
      if (activeEnd !== runEnd) {
        existing.end = activeEnd;
        saveRegistry(conn, serverId, reg);
      }
      return existing;
    }
    settleRun(conn, serverId, eid, nowSec);
    reg = loadRegistry(conn, serverId);
  }

  const usedRunIds = new Set(
    reg.history
      .filter((h) => h && mp.safeInt(h.enumId, 0) === eid)
      .map((h) => mp.safeInt(h.runId, 0))
  );
  let runId = activeStart > 0 ? activeStart : nowSec;
  while (usedRunIds.has(runId)) {
    runId += 1;
  }

  const newRun = {
    runId,
    start: activeStart,
    end: activeEnd,
  };
  reg.runs[key] = newRun;
  saveRegistry(conn, serverId, reg);
  return newRun;
}

export function settleRun(conn, sid, enumId, now) {
  const serverId = mp.safeInt(sid, 0);
  const eid = mp.safeInt(enumId, 0);
  const nowSec = normalizeNow(now);
  if (eid < 81 || eid > 87) return { delivered: 0 };

  const key = String(eid);
  const reg = loadRegistry(conn, serverId);
  const run = reg.runs[key];
  if (!run) return { delivered: 0 };

  if (!run.paid || typeof run.paid !== "object" || Array.isArray(run.paid)) {
    run.paid = {};
  }

  const board = mp.loadSharedState(
    conn,
    mp.serverScope(serverId),
    boardKey(eid, run.runId),
    () => ({ scores: {} })
  );
  const scores = board && board.scores && typeof board.scores === "object" ? board.scores : {};

  const eligible = [];
  const limit = recruitLimit(eid);
  for (const [mapKey, raw] of Object.entries(scores)) {
    if (!raw || typeof raw !== "object") continue;
    const pid = String(raw.PlayerId || mapKey || "").trim();
    if (!pid) continue;
    const credit = mp.safeInt(raw.Credit, 0);
    // Chưa đủ điểm vào bảng xếp hạng thì không có quà hạng
    if (credit < limit) continue;
    if (mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid) || mp.isQaPlayerId(pid)) continue;
    if (!mp.getPlayerRow(conn, pid)) {
      recordError({ kind: "sot_thuong", playerId: pid, source: "Top Chiêu Mộ", message: "Không tìm thấy người chơi khi phát thưởng", detail: { diem: credit, dot: eid } });
      continue;
    }
    const reachedAt =
      raw.ReachedAt == null
        ? Number.MAX_SAFE_INTEGER
        : mp.safeInt(raw.ReachedAt, Number.MAX_SAFE_INTEGER);
    eligible.push({
      PlayerId: pid,
      Credit: credit,
      ReachedAt: reachedAt,
    });
  }

  eligible.sort(
    (a, b) =>
      b.Credit - a.Credit ||
      a.ReachedAt - b.ReachedAt ||
      (a.PlayerId < b.PlayerId ? -1 : a.PlayerId > b.PlayerId ? 1 : 0)
  );

  const tiers = loadRewardTiers(eid);
  for (let i = 0; i < eligible.length; i++) {
    const entry = eligible[i];
    const rank = i + 1;
    const resources = findTierResources(tiers, rank);
    if (!resources || resources.length === 0) continue;
    if (run.paid[entry.PlayerId]) continue;

    admin_engine.sendRewardMail(conn, {
      target: entry.PlayerId,
      title: `Quà Top Chiêu Mộ - Hạng ${rank}`,
      content: `Chúc mừng bạn đạt Hạng ${rank} sự kiện Chiêu Mộ Thần Tướng với ${entry.Credit} điểm!`,
      resources,
    });
    run.paid[entry.PlayerId] = 1;
    saveRegistry(conn, serverId, reg);
  }

  const delivered = Object.keys(run.paid).length;
  delete reg.runs[key];
  reg.history.push({
    enumId: eid,
    runId: run.runId,
    start: run.start,
    end: run.end,
    settledAt: nowSec,
    delivered,
  });
  saveRegistry(conn, serverId, reg);

  try {
    admin_engine.appendAuditLog(conn, {
      action: "recruit.toprank.settle",
      category: "rewards",
      summary: `Settled timed recruit S${serverId} enum ${eid} run ${run.runId}: ${delivered} rewarded`,
      detail: {
        serverId,
        enumId: eid,
        runId: run.runId,
        start: run.start,
        end: run.end,
        settledAt: nowSec,
        delivered,
      },
    });
  } catch (auditErr) {
    console.warn("[RecruitRuns] appendAuditLog error:", auditErr?.message || auditErr);
  }

  return { delivered };
}

export function hasDueRecruitRuns(conn, now) {
  const nowSec = normalizeNow(now);
  try {
    const rows = conn.execute("SELECT DISTINCT server_id FROM players").fetchall();
    const sids = [];
    const seenSid = new Set();
    for (const r of rows) {
      const sid = mp.safeInt(r?.server_id, 0);
      if (sid > 0 && !seenSid.has(sid)) {
        seenSid.add(sid);
        sids.push(sid);
      }
    }
    for (const sid of sids) {
      let activeEnumIds = new Set();
      try {
        const activeItems = getActiveRecruitItems(conn, sid, nowSec);
        for (const it of activeItems) {
          const eid = itemEnumId(it);
          if (eid >= 81 && eid <= 87) activeEnumIds.add(eid);
        }
      } catch (err) {
        continue;
      }
      const reg = loadRegistry(conn, sid);
      for (const [eidStr, run] of Object.entries(reg.runs)) {
        const eid = mp.safeInt(eidStr, 0);
        if (!run || eid < 81 || eid > 87) continue;
        if (activeEnumIds.has(eid)) continue;
        const runEnd = mp.safeInt(run.end, 0);
        if (nowSec > runEnd + SETTLE_GRACE_SEC) {
          return true;
        }
      }
    }
  } catch (error) {
    return false;
  }
  return false;
}

export function settleDueRuns(conn, now) {
  const nowSec = normalizeNow(now);
  const rows = conn.execute("SELECT DISTINCT server_id FROM players").fetchall();
  const sids = [];
  const seenSid = new Set();
  for (const r of rows) {
    const sid = mp.safeInt(r?.server_id, 0);
    if (sid > 0 && !seenSid.has(sid)) {
      seenSid.add(sid);
      sids.push(sid);
    }
  }

  for (const sid of sids) {
    let activeEnumIds = new Set();
    try {
      const activeItems = getActiveRecruitItems(conn, sid, nowSec);
      for (const it of activeItems) {
        const eid = itemEnumId(it);
        if (eid >= 81 && eid <= 87) activeEnumIds.add(eid);
      }
    } catch (err) {
      console.warn(`[RecruitRuns] getActiveRecruitItems failed S${sid}:`, err?.message || err);
      continue;
    }

    for (const eid of ENUM_IDS) {
      if (!activeEnumIds.has(eid)) continue;
      try {
        ensureRun(conn, sid, eid, nowSec);
      } catch (err) {
        console.warn(`[RecruitRuns] ensureRun failed S${sid} enum=${eid}:`, err?.message || err);
      }
    }

    const reg = loadRegistry(conn, sid);
    for (const [eidStr, run] of Object.entries(reg.runs)) {
      const eid = mp.safeInt(eidStr, 0);
      if (!run || eid < 81 || eid > 87) continue;
      if (activeEnumIds.has(eid)) continue;
      const runEnd = mp.safeInt(run.end, 0);
      if (nowSec > runEnd + SETTLE_GRACE_SEC) {
        try {
          settleRun(conn, sid, eid, nowSec);
        } catch (err) {
          console.warn(
            `[RecruitRuns] settleRun failed S${sid} enum=${eid} run=${run.runId}:`,
            err?.message || err
          );
        }
      }
    }
  }
}

export function rankingBoard(conn, sid, enumId) {
  const serverId = mp.safeInt(sid, 0);
  const eid = mp.safeInt(enumId, 0);
  if (eid < 81 || eid > 87) return null;

  const reg = loadRegistry(conn, serverId);
  const curRun = reg.runs[String(eid)];
  if (curRun && curRun.runId != null) {
    const board = mp.loadSharedState(
      conn,
      mp.serverScope(serverId),
      boardKey(eid, curRun.runId),
      () => ({ scores: {} })
    );
    const scores = board && board.scores && typeof board.scores === "object" ? board.scores : {};
    return { scores };
  }

  for (let i = reg.history.length - 1; i >= 0; i--) {
    const h = reg.history[i];
    if (h && mp.safeInt(h.enumId, 0) === eid && h.runId != null) {
      const board = mp.loadSharedState(
        conn,
        mp.serverScope(serverId),
        boardKey(eid, h.runId),
        () => ({ scores: {} })
      );
      const scores = board && board.scores && typeof board.scores === "object" ? board.scores : {};
      return { scores };
    }
  }

  return null;
}
