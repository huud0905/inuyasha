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

/** Creates a leader lease controller stored in Turso database. */
export function createNodeLease(opts = {}) {
  const {
    turso,
    nodeId,
    priority = 1,
    ttlSec = 30,
    heartbeatSec = 10,
    failStopSec = 20,
    graceSec = priority > 1 ? 15 : 0,
    leaseKey = "game-server",
    log = console,
    onLost = (reason) => {},
    nowMs = () => Date.now(),
  } = opts;

  let timer = null;
  let inFlight = false;
  let lastOkMs = null;
  let lostCalled = false;
  let lastHeld = false;
  let lastHolder = "";
  let lastEpoch = 0;
  let lastExpiresInSec = 0;

  /** Initializes table node_lease in a separate DDL execution batch. */
  async function init() {
    const sql = `CREATE TABLE IF NOT EXISTS node_lease (
      lease_key TEXT PRIMARY KEY,
      holder TEXT NOT NULL,
      epoch INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      acquired_at INTEGER NOT NULL,
      priority INTEGER NOT NULL DEFAULT 1
    )`;
    await turso.executeBatch([{ sql, params: [] }]);
  }

  /** Attempts to acquire or renew the leader lease atomically. */
  async function tryAcquire() {
    const upsertStmt = {
      sql: `INSERT INTO node_lease (lease_key, holder, epoch, expires_at, acquired_at, priority)
VALUES (?, ?, 1, CAST(strftime('%s','now') AS INTEGER) + ?, CAST(strftime('%s','now') AS INTEGER), ?)
ON CONFLICT(lease_key) DO UPDATE SET
  holder = excluded.holder,
  epoch = CASE WHEN node_lease.holder = excluded.holder THEN node_lease.epoch ELSE node_lease.epoch + 1 END,
  acquired_at = CASE WHEN node_lease.holder = excluded.holder THEN node_lease.acquired_at ELSE excluded.acquired_at END,
  expires_at = excluded.expires_at,
  priority = excluded.priority
WHERE node_lease.holder = excluded.holder OR node_lease.expires_at + ? < CAST(strftime('%s','now') AS INTEGER)`,
      params: [leaseKey, nodeId, ttlSec, priority, graceSec],
    };

    const selectStmt = {
      sql: `SELECT holder, epoch, expires_at, (CAST(strftime('%s','now') AS INTEGER)) AS now_s FROM node_lease WHERE lease_key = ?`,
      params: [leaseKey],
    };

    const res = await turso.executeBatch([upsertStmt, selectStmt]);
    const row = res?.[1]?.rows?.[0];
    if (!row) {
      lastHeld = false;
      return { held: false, holder: "", epoch: 0, expiresInSec: 0 };
    }

    const holder = String(row.holder);
    const epoch = Number(row.epoch);
    const expiresAt = Number(row.expires_at);
    const nowS = Number(row.now_s);
    const expiresInSec = expiresAt - nowS;
    const held = holder === nodeId;

    lastHeld = held;
    lastHolder = holder;
    lastEpoch = epoch;
    lastExpiresInSec = expiresInSec;

    if (held) {
      lastOkMs = nowMs();
      lostCalled = false;
    }

    return { held, holder, epoch, expiresInSec };
  }

  /** Releases the lease and stops heartbeat. */
  async function release() {
    stop();
    lastHeld = false;
    try {
      await turso.executeBatch([{
        sql: "UPDATE node_lease SET expires_at = 0 WHERE lease_key = ? AND holder = ?",
        params: [leaseKey, nodeId],
      }]);
      return true;
    } catch (err) {
      log.error?.(`[NodeLease] release error: ${err.message}`, err);
      return false;
    }
  }

  /** Stops the heartbeat timer. */
  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  /** Starts periodic lease renewal. */
  function startHeartbeat() {
    if (timer) return;
    timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await tryAcquire();
        if (!res.held) {
          stop();
          if (!lostCalled) {
            lostCalled = true;
            onLost(`taken-by:${res.holder}`);
          }
        }
      } catch (err) {
        log.error?.(`[NodeLease] heartbeat error: ${err.message}`, err);
        if (lastOkMs !== null && nowMs() - lastOkMs > failStopSec * 1000) {
          stop();
          if (!lostCalled) {
            lostCalled = true;
            onLost("renew-failed");
          }
        }
      } finally {
        inFlight = false;
      }
    }, heartbeatSec * 1000);
    if (timer.unref) timer.unref();
  }

  /** Returns true if the lease is held and loss has not been declared. */
  function isHeld() {
    return Boolean(lastHeld && !lostCalled);
  }

  /** Returns state snapshot for monitoring and health endpoints. */
  function snapshot() {
    const lastOkAgoSec = lastOkMs !== null ? Math.round((nowMs() - lastOkMs) / 1000) : null;
    return {
      nodeId,
      priority,
      held: isHeld(),
      holder: lastHolder,
      epoch: lastEpoch,
      expiresInSec: lastExpiresInSec,
      lastOkAgoSec,
    };
  }

  /** Loops tryAcquire until lease is acquired or signal aborted. */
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
    snapshot,
    acquireBlocking,
  };
}
