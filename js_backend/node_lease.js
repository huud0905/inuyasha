import crypto from "node:crypto";
import os from "node:os";

/** Calculates default node priority from environment (1 = preferred, 2 = secondary). */
export function defaultPriority(env = process.env) {
  const p = Number(env?.INU_NODE_PRIORITY);
  return Number.isFinite(p) && p >= 1 ? p : env?.RENDER ? 2 : 1;
}

/** Generates default node ID using environment variables, hostname, and random hex. */
export function defaultNodeId(env = process.env, hostname) {
  if (env?.INU_NODE_ID) return env.INU_NODE_ID;
  const host = hostname || (typeof os !== "undefined" ? os.hostname() : "unknown");
  const prefix = env?.RENDER_SERVICE_NAME ? `render:${env.RENDER_SERVICE_NAME}` : `host:${host}`;
  const hex = crypto.randomBytes(3).toString("hex");
  return `${prefix}#${hex}`;
}

const DB_NOW = "CAST(strftime('%s','now') AS INTEGER)";
const SELECT_SQL = `SELECT holder, epoch, expires_at, priority AS holder_priority, want_holder, want_priority, want_at, ${DB_NOW} AS now_s FROM node_lease WHERE lease_key = ?`;
const EMPTY_VIEW = { holder: "", epoch: 0, expiresInSec: 0, holderPriority: 0 };

/** Creates a leader lease controller stored in Turso database. */
export function createNodeLease(opts = {}) {
  const {
    turso,
    nodeId,
    priority = 1,
    ttlSec = 30,
    heartbeatSec = 10,
    retrySec = 2,
    suspendSec = ttlSec - 2,
    maxSuspendSec = 7200,
    graceSec = priority > 1 ? 15 : 0,
    watchSec = 60,
    leaseKey = "game-server",
    fence = true,
    log = console,
    onSuspend = () => {},
    onResume = () => {},
    onLost = () => {},
    onHandoff = () => {},
    nowMs = () => Date.now(),
  } = opts;

  // idle: chưa giữ khoá (đang dự phòng hoặc đã trả khoá)
  // held: giữ khoá, được phục vụ và ghi
  // suspended: mất liên lạc với kho dữ liệu, ngừng ghi nhưng giữ nguyên bộ nhớ và tiếp tục thử gia hạn
  // lost: node khác đã giữ khoá hoặc đã chờ quá lâu, máy chủ phải thoát mà không ghi gì
  let state = "idle";
  let epoch = 0;
  let lastOkMs = null;
  let suspendedAtMs = null;
  let overdueTicks = 0;
  let beatTimer = null;
  let clockTimer = null;
  let beatInFlight = false;
  let handoffCalled = false;
  let lastFailLogMs = 0;
  let watchSinceMs = null;
  let dbOffsetMs = 0;
  let view = { ...EMPTY_VIEW };
  let fenceState = fence ? "unknown" : "off";

  function active() {
    return state === "held" || state === "suspended";
  }

  function readRow(res) {
    const row = res?.[1]?.rows?.[0];
    if (!row) {
      view = { ...EMPTY_VIEW };
      return null;
    }
    const holder = String(row.holder);
    const rowEpoch = Number(row.epoch);
    const nowS = Number(row.now_s);
    const expiresInSec = Number(row.expires_at) - nowS;
    const holderPriority = Number(row.holder_priority) || 0;
    dbOffsetMs = nowS * 1000 - nowMs();
    view = { holder, epoch: rowEpoch, expiresInSec, holderPriority };
    const handoffRequested = Boolean(
      holder === nodeId &&
      row.want_holder && String(row.want_holder) !== nodeId &&
      Number(row.want_priority) < priority &&
      row.want_at != null && nowS - Number(row.want_at) < 60
    );
    return { ...view, handoffRequested };
  }

  async function init() {
    const sql = `CREATE TABLE IF NOT EXISTS node_lease (
      lease_key TEXT PRIMARY KEY,
      holder TEXT NOT NULL,
      epoch INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      acquired_at INTEGER NOT NULL,
      priority INTEGER NOT NULL DEFAULT 1
    )`;
    await turso.executeBatch([{ sql, params: [] }], { leaseOp: true });
    for (const col of ["want_holder TEXT", "want_priority INTEGER", "want_at INTEGER"]) {
      try {
        await turso.executeBatch([{ sql: `ALTER TABLE node_lease ADD COLUMN ${col}`, params: [] }], { leaseOp: true });
      } catch (err) {
        if (!/duplicate column/i.test(String(err?.message || ""))) {
          log.error?.(`[NodeLease] add column ${col}: ${err.message}`);
        }
      }
    }
  }

  // Giành khoá: chỉ dùng lúc khởi động và khi đang dự phòng, không dùng để gia hạn.
  async function tryAcquire() {
    const sentMs = nowMs();
    const watched = watchSinceMs !== null && sentMs - watchSinceMs >= watchSec * 1000;
    // Quyền chiếm khoá chỉ có hiệu lực vài giây theo đồng hồ DB để yêu cầu bị kẹt gửi muộn không cướp nhầm.
    const takeoverUntil = watched ? Math.floor((sentMs + dbOffsetMs) / 1000) + 8 : 0;

    // Mỗi lần chiếm khoá đều tăng epoch để nhận diện được các lệnh ghi trễ của tiến trình cũ.
    // Khoá hết hạn mà chưa release có thể thuộc node đang tạm dừng giữ dữ liệu chưa lưu, nên node khác phải theo dõi liên tục đủ watchSec mới được chiếm; khoá đã release (expires_at = 0) thì lấy ngay.
    const upsertStmt = {
      sql: `INSERT INTO node_lease (lease_key, holder, epoch, expires_at, acquired_at, priority)
VALUES (?, ?, 1, ${DB_NOW} + ?, ${DB_NOW}, ?)
ON CONFLICT(lease_key) DO UPDATE SET
  holder = excluded.holder,
  epoch = node_lease.epoch + 1,
  acquired_at = CASE WHEN node_lease.holder = excluded.holder THEN node_lease.acquired_at ELSE excluded.acquired_at END,
  expires_at = excluded.expires_at,
  priority = excluded.priority,
  want_holder = CASE WHEN node_lease.holder = excluded.holder THEN node_lease.want_holder ELSE NULL END,
  want_priority = CASE WHEN node_lease.holder = excluded.holder THEN node_lease.want_priority ELSE NULL END,
  want_at = CASE WHEN node_lease.holder = excluded.holder THEN node_lease.want_at ELSE NULL END
WHERE node_lease.holder = excluded.holder
   OR node_lease.expires_at = 0
   OR (node_lease.expires_at + ? < ${DB_NOW} AND ${DB_NOW} <= ?)`,
      params: [leaseKey, nodeId, ttlSec, priority, graceSec, takeoverUntil],
    };

    const selectStmt = {
      sql: SELECT_SQL,
      params: [leaseKey],
    };

    let res;
    try {
      res = await turso.executeBatch([upsertStmt, selectStmt], { timeoutMs: 7000, retries: 1, leaseOp: true });
    } catch (err) {
      watchSinceMs = null;
      throw err;
    }

    if (watchSinceMs === null) watchSinceMs = nowMs();

    const row = readRow(res);
    if (!row) {
      return { held: false, holder: "", epoch: 0, expiresInSec: 0 };
    }

    const held = row.holder === nodeId;
    if (held) {
      epoch = Math.max(epoch, row.epoch);
      lastOkMs = sentMs;
    }

    return {
      held,
      holder: row.holder,
      epoch: row.epoch,
      expiresInSec: row.expiresInSec,
      handoffRequested: row.handoffRequested,
    };
  }

  // Gia hạn: chỉ thành công khi holder và epoch trong kho vẫn đúng của tiến trình này, nên không bao giờ giành lại khoá đã mất.
  async function renew() {
    const sentMs = nowMs();
    const updateStmt = {
      sql: `UPDATE node_lease SET expires_at = ${DB_NOW} + ?, priority = ? WHERE lease_key = ? AND holder = ? AND epoch = ?`,
      params: [ttlSec, priority, leaseKey, nodeId, epoch],
    };
    const selectStmt = {
      sql: SELECT_SQL,
      params: [leaseKey],
    };
    const res = await turso.executeBatch([updateStmt, selectStmt], {
      timeoutMs: state === "suspended" ? 5000 : 7000,
      retries: 1,
      leaseOp: true,
    });
    const row = readRow(res);
    if (!row) {
      return { held: false, holder: "", epoch: 0, handoffRequested: false };
    }
    const held = row.holder === nodeId && row.epoch === epoch;
    if (held) lastOkMs = sentMs;
    return {
      held,
      holder: row.holder,
      epoch: row.epoch,
      handoffRequested: row.handoffRequested,
    };
  }

  function declareLost(reason) {
    if (state === "lost") return;
    stop();
    state = "lost";
    onLost(reason);
  }

  function stop() {
    if (beatTimer) {
      clearTimeout(beatTimer);
      beatTimer = null;
    }
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
    overdueTicks = 0;
    if (state !== "lost") state = "idle";
    suspendedAtMs = null;
  }

  function suspend() {
    const now = nowMs();
    state = "suspended";
    suspendedAtMs = now;
    lastFailLogMs = now;
    const silentSec = lastOkMs !== null ? Math.round((now - lastOkMs) / 1000) : 0;
    log.error?.(`[NodeLease] Tạm dừng: ${silentSec} giây chưa gia hạn được khoá. Ngừng phục vụ, ngừng ghi, giữ nguyên dữ liệu trong bộ nhớ và tiếp tục thử lại.`);
    try {
      onSuspend({ silentSec });
    } catch (err) {
      log.error?.(`[NodeLease] onSuspend: ${err?.message || err}`);
    }
    // Thử lại ngay, không đợi hết nhịp đang chờ.
    if (state === "suspended" && !beatInFlight) scheduleBeat(0);
  }

  function resume() {
    const pausedSec = suspendedAtMs !== null ? Math.round((nowMs() - suspendedAtMs) / 1000) : 0;
    state = "held";
    suspendedAtMs = null;
    try {
      onResume({ pausedSec });
    } catch (err) {
      log.error?.(`[NodeLease] onResume: ${err?.message || err}`);
    }
  }

  function noteFailure(err) {
    if (state === "held") {
      log.error?.(`[NodeLease] heartbeat error: ${err?.message || err}`, err);
    } else if (state === "suspended") {
      const now = nowMs();
      if (now - lastFailLogMs >= 60_000) {
        lastFailLogMs = now;
        log.error?.(`[NodeLease] heartbeat error: ${err?.message || err}`, err);
      }
    }
  }

  function checkClock() {
    if (state === "held") {
      if (lastOkMs !== null && nowMs() - lastOkMs >= suspendSec * 1000) {
        // Chờ hai nhịp để tiến trình vừa bị đứng có một cơ hội gia hạn trước; mayWrite() đã chặn ghi trong lúc đó.
        overdueTicks += 1;
        if (overdueTicks >= 2) suspend();
      } else {
        overdueTicks = 0;
      }
    } else if (state === "suspended") {
      if (nowMs() - suspendedAtMs >= maxSuspendSec * 1000) {
        log.error?.(`[NodeLease] Đã chờ ${Math.round(maxSuspendSec / 60)} phút mà kho dữ liệu chưa trả lời lại, không chờ nữa.`);
        declareLost("renew-failed");
      }
    }
  }

  function scheduleBeat(sec) {
    if (beatTimer) {
      clearTimeout(beatTimer);
      beatTimer = null;
    }
    beatTimer = setTimeout(beat, sec * 1000);
    if (beatTimer.unref) beatTimer.unref();
  }

  function fenceStatement(ep) {
    return {
      sql: `INSERT INTO node_lease (lease_key, holder, epoch, expires_at, acquired_at)
SELECT 'fence', NULL, 0, 0, 0
WHERE NOT EXISTS (SELECT 1 FROM node_lease WHERE lease_key = ? AND holder = ? AND epoch = ?)`,
      params: [leaseKey, nodeId, ep],
    };
  }

  function isFenceRejection(message) {
    return /NOT NULL constraint failed: node_lease\.holder/i.test(String(message || ""));
  }

  // Chỉ dùng câu kiểm tra khoá sau khi thử trên chính kho dữ liệu này: đúng epoch phải qua, sai epoch phải bị từ chối.
  async function checkFence() {
    try {
      await turso.executeBatch([fenceStatement(epoch)], { timeoutMs: 5000, retries: 1, leaseOp: true });
    } catch (err) {
      if (err?.isSqlError && !err?.transientSql) {
        fenceState = "off";
        log.error?.(`[NodeLease] Kho dữ liệu không nhận câu kiểm tra khoá, tắt lớp bảo vệ phụ: ${err?.message || err}`);
      }
      return;
    }
    try {
      await turso.executeBatch([fenceStatement(-1)], { timeoutMs: 5000, retries: 1, leaseOp: true });
      fenceState = "off";
      log.error?.("[NodeLease] Kho dữ liệu không nhận câu kiểm tra khoá, tắt lớp bảo vệ phụ: epoch giả không bị từ chối");
    } catch (err) {
      if (isFenceRejection(err?.message)) {
        fenceState = "ready";
      } else if (err?.isSqlError && !err?.transientSql) {
        fenceState = "off";
        log.error?.(`[NodeLease] Kho dữ liệu không nhận câu kiểm tra khoá, tắt lớp bảo vệ phụ: ${err?.message || err}`);
      }
    }
  }

  async function beat() {
    if (beatInFlight || !active()) return;
    beatInFlight = true;
    let nextSec = retrySec;
    try {
      const res = await renew();
      if (!active()) return;
      if (!res.held) {
        declareLost(`taken-by:${res.holder || "không rõ"}`);
        return;
      }
      nextSec = heartbeatSec;
      overdueTicks = 0;
      if (state === "suspended") {
        resume();
      } else if (res.handoffRequested && !handoffCalled) {
        handoffCalled = true;
        // Giữ heartbeat tiếp tục chạy vì server còn đang lưu dữ liệu và chưa được mất khoá trước release().
        log.log?.("[NodeLease] Handoff requested by a higher-priority node.");
        onHandoff({ reason: "handoff-requested" });
      }
      if (active() && fenceState === "unknown") await checkFence();
    } catch (err) {
      if (active()) noteFailure(err);
    } finally {
      beatInFlight = false;
      if (active()) scheduleBeat(nextSec);
    }
  }

  function startHeartbeat() {
    if (state !== "idle") return;
    state = "held";
    overdueTicks = 0;
    handoffCalled = false;
    clockTimer = setInterval(checkClock, 1000);
    if (clockTimer.unref) clockTimer.unref();
    scheduleBeat(0);
  }

  function mayWrite() {
    // Tính trực tiếp từ đồng hồ mỗi lần gọi để luôn đúng ngay cả khi timer bị trễ.
    return state === "held" && lastOkMs !== null && nowMs() - lastOkMs < suspendSec * 1000;
  }

  const writeGuard = {
    mayWrite,
    fence: () => (fenceState === "ready" ? { ...fenceStatement(epoch), isRejection: isFenceRejection } : null),
    onRejected: () => declareLost("fenced"),
  };

  async function requestHandoff() {
    try {
      await turso.executeBatch([{
        sql: `UPDATE node_lease SET want_holder = ?, want_priority = ?, want_at = ${DB_NOW}
WHERE lease_key = ? AND holder <> ? AND priority > ?`,
        params: [nodeId, priority, leaseKey, nodeId, priority],
      }], { leaseOp: true });
      return true;
    } catch (err) {
      log.error?.(`[NodeLease] requestHandoff error: ${err.message}`);
      return false;
    }
  }

  async function release() {
    const ep = epoch;
    stop();
    try {
      await turso.executeBatch([{
        sql: "UPDATE node_lease SET expires_at = 0 WHERE lease_key = ? AND holder = ? AND epoch = ?",
        params: [leaseKey, nodeId, ep],
      }], { timeoutMs: 7000, retries: 2, leaseOp: true });
      return true;
    } catch (err) {
      log.error?.(`[NodeLease] release error: ${err.message}`, err);
      return false;
    }
  }

  function isHeld() {
    return state === "held";
  }

  function snapshot() {
    const out = {
      nodeId,
      priority,
      held: isHeld(),
      suspended: state === "suspended",
      holder: view.holder,
      epoch: view.epoch,
      expiresInSec: view.expiresInSec,
      lastOkAgoSec: lastOkMs !== null ? Math.round((nowMs() - lastOkMs) / 1000) : null,
      fence: fenceState,
    };
    if (state === "suspended") {
      out.suspendedForSec = suspendedAtMs !== null ? Math.round((nowMs() - suspendedAtMs) / 1000) : 0;
    }
    return out;
  }

  async function acquireBlocking({ pollSec = 10, onStandby, signal } = {}) {
    while (true) {
      if (signal?.aborted) {
        return { held: false, aborted: true };
      }
      try {
        const res = await tryAcquire();
        if (res.held) {
          startHeartbeat();
          return res;
        }
        if (view.holderPriority > priority) await requestHandoff();
        onStandby?.(snapshot());
      } catch (err) {
        log.error?.(`[NodeLease] acquireBlocking error: ${err.message}`, err);
      }

      if (signal?.aborted) {
        return { held: false, aborted: true };
      }

      await new Promise((resolve) => {
        const t = setTimeout(resolve, pollSec * 1000);
        if (t.unref) t.unref();
        if (signal) {
          const onAbort = () => {
            clearTimeout(t);
            resolve();
          };
          signal.addEventListener("abort", onAbort, { once: true });
        }
      });
    }
  }

  return {
    init,
    tryAcquire,
    release,
    startHeartbeat,
    stop,
    isHeld,
    mayWrite,
    writeGuard,
    snapshot,
    acquireBlocking,
  };
}
