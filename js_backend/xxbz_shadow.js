import { Worker } from "node:worker_threads";

const SNAPSHOT_MAX = 400;
const SNAPSHOT_TTL_MS = 45 * 60 * 1000;
const QUEUE_MAX = 12;
const DATA_MAX_BYTES = 512 * 1024;
const INITIAL_DELAY_MS = 1500;
const INTER_JOB_PAUSE_MS = 3000;
const JOB_TIMEOUT_MS = 90_000;
const IDLE_TERMINATE_MS = 120_000;
const MAX_JOBS_PER_WORKER = 200;
const MEMORY_RECORDS_MAX = 500;
const UNFLUSHED_MAX = 500;
const FLUSH_INTERVAL_MS = 60_000;
const CLEANUP_INTERVAL_MS = 6 * 3600 * 1000;
const RETENTION_DAYS = 14;
const PERSIST_ERR_LOG_INTERVAL_MS = 10 * 60 * 1000;
const WORKER_MAX_OLD_GEN_MB = 128;

const CREATE_TABLE_SQL = `CREATE TABLE IF NOT EXISTS xxbz_shadow_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER,
  server TEXT,
  player_id TEXT,
  match INTEGER,
  rec TEXT
)`;

const snapshots = new Map();
const jobQueue = [];
const memoryRecords = [];
const unflushed = [];

const counters = {
  no_snapshot: 0,
  dropped: 0,
  timeout: 0,
  daily_cap: 0,
  worker_errors: 0,
  persist_errors: 0,
};

let dailyUtcDay = "";
let dailyCount = 0;

let worker = null;
let workerJobsDone = 0;
let running = false;
let pumpTimer = null;
let idleTimer = null;
let pendingCall = null;
let nextCallId = 1;

let getTursoFn = () => null;
let flushTimer = null;
let flushing = false;
let tableEnsured = false;
let lastCleanupMs = 0;
let lastPersistErrLogMs = 0;

function isDisabled() {
  return process.env.INU_XXBZ_SHADOW !== "1";
}

function getDailyCap() {
  const cap = Number(process.env.INU_XXBZ_SHADOW_DAILY || 1500);
  return Number.isFinite(cap) && cap >= 0 ? cap : 1500;
}

function currentUtcDay() {
  return new Date().toISOString().slice(0, 10);
}

function safeGetTurso() {
  try {
    const client = getTursoFn ? getTursoFn() : null;
    if (client && typeof client.executeBatch === "function") {
      return client;
    }
  } catch {
    // ignore
  }
  return null;
}

function logPersistError(err) {
  counters.persist_errors += 1;
  const now = Date.now();
  if (now - lastPersistErrLogMs >= PERSIST_ERR_LOG_INTERVAL_MS) {
    lastPersistErrLogMs = now;
    console.warn("[XxbzShadow] persist error:", err?.message || String(err));
  }
}

function pruneExpiredSnapshots(now) {
  for (const [k, v] of snapshots) {
    if (now - v.ts > SNAPSHOT_TTL_MS) {
      snapshots.delete(k);
    } else {
      break;
    }
  }
}

function clearIdleTimer() {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
}

function armIdleTimer() {
  clearIdleTimer();
  if (!worker) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (!running && worker) {
      terminateWorker();
    }
  }, IDLE_TERMINATE_MS);
  idleTimer.unref?.();
}

function terminateWorker() {
  clearIdleTimer();
  const w = worker;
  worker = null;
  workerJobsDone = 0;
  if (w) {
    try {
      w.removeAllListeners();
      w.terminate().catch(() => {});
    } catch {
      // ignore
    }
  }
}

function ensureWorker() {
  if (worker) return worker;
  const w = new Worker(new URL("./xxbz_shadow_worker.cjs", import.meta.url), {
    resourceLimits: { maxOldGenerationSizeMb: WORKER_MAX_OLD_GEN_MB },
  });
  w.unref();
  worker = w;
  workerJobsDone = 0;

  w.on("message", (msg) => {
    if (w !== worker) return;
    if (!pendingCall || !msg || msg.id !== pendingCall.id) return;
    const p = pendingCall;
    pendingCall = null;
    clearTimeout(p.timer);
    p.resolve(msg);
  });

  w.on("error", (err) => {
    if (w !== worker) return;
    counters.worker_errors += 1;
    const p = pendingCall;
    pendingCall = null;
    if (p) clearTimeout(p.timer);
    terminateWorker();
    if (p) p.reject(new Error(`worker error: ${err?.message || String(err)}`));
  });

  w.on("exit", (code) => {
    if (w !== worker) return;
    const p = pendingCall;
    pendingCall = null;
    if (p) clearTimeout(p.timer);
    clearIdleTimer();
    worker = null;
    workerJobsDone = 0;
    if (p) {
      counters.worker_errors += 1;
      p.reject(new Error(`worker exited with code ${code}`));
    }
  });

  return w;
}

function callWorker(payload, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (timeoutMs <= 0) {
      counters.timeout += 1;
      terminateWorker();
      reject(new Error("timeout"));
      return;
    }

    let w;
    try {
      w = ensureWorker();
    } catch (err) {
      counters.worker_errors += 1;
      terminateWorker();
      reject(err);
      return;
    }

    const id = nextCallId++;
    const timer = setTimeout(() => {
      if (pendingCall && pendingCall.id === id) {
        pendingCall = null;
        counters.timeout += 1;
        terminateWorker();
        reject(new Error("timeout"));
      }
    }, timeoutMs);
    timer.unref?.();

    pendingCall = { id, resolve, reject, timer };
    try {
      w.postMessage({ id, ...payload });
    } catch (err) {
      if (pendingCall && pendingCall.id === id) {
        pendingCall = null;
        clearTimeout(timer);
      }
      counters.worker_errors += 1;
      terminateWorker();
      reject(err);
    }
  });
}

function scheduleFlush() {
  if (flushTimer || flushing || unflushed.length === 0) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushToTurso().catch((err) => logPersistError(err));
  }, FLUSH_INTERVAL_MS);
  flushTimer.unref?.();
}

async function flushToTurso() {
  if (flushing || unflushed.length === 0) return;
  const turso = safeGetTurso();
  if (!turso) {
    scheduleFlush();
    return;
  }

  flushing = true;
  const batch = unflushed.slice();
  const nowMs = Date.now();
  const doCleanup = nowMs - lastCleanupMs >= CLEANUP_INTERVAL_MS;

  try {
    const stmts = [];
    if (!tableEnsured) {
      stmts.push({ sql: CREATE_TABLE_SQL, params: [] });
    }
    for (const r of batch) {
      stmts.push({
        sql: "INSERT INTO xxbz_shadow_log (ts, server, player_id, match, rec) VALUES (?, ?, ?, ?, ?)",
        params: [r.ts, r.server, r.playerId, r.match ? 1 : 0, JSON.stringify(r)],
      });
    }
    if (doCleanup) {
      const cutoffTs = Math.floor(nowMs / 1000) - RETENTION_DAYS * 86400;
      stmts.push({
        sql: "DELETE FROM xxbz_shadow_log WHERE ts < ?",
        params: [cutoffTs],
      });
    }

    await turso.executeBatch(stmts, { timeoutMs: 10_000, retries: 1 });
    tableEnsured = true;
    if (doCleanup) {
      lastCleanupMs = nowMs;
    }
    unflushed.splice(0, batch.length);
  } catch (err) {
    logPersistError(err);
  } finally {
    flushing = false;
    if (unflushed.length > 0) {
      scheduleFlush();
    }
  }
}

function recordResult(record) {
  memoryRecords.push(record);
  if (memoryRecords.length > MEMORY_RECORDS_MAX) {
    memoryRecords.splice(0, memoryRecords.length - MEMORY_RECORDS_MAX);
  }

  console.log("[XxbzShadow] " + JSON.stringify(record));

  if (safeGetTurso()) {
    unflushed.push(record);
    if (unflushed.length > UNFLUSHED_MAX) {
      unflushed.splice(0, unflushed.length - UNFLUSHED_MAX);
    }
    scheduleFlush();
  }
}

function schedulePump(delayMs) {
  if (running || pumpTimer || jobQueue.length === 0) return;
  pumpTimer = setTimeout(() => {
    pumpTimer = null;
    pumpNext().catch((err) => {
      console.warn("[XxbzShadow] pump error:", err?.message || String(err));
    });
  }, delayMs);
  pumpTimer.unref?.();
}

async function pumpNext() {
  if (running) return;
  const job = jobQueue.shift();
  if (!job) {
    if (worker) armIdleTimer();
    return;
  }

  running = true;
  clearIdleTimer();

  const startMs = Date.now();
  const deadline = startMs + JOB_TIMEOUT_MS;
  let chosen = null;
  let errorStr = "";

  try {
    const webRes = await callWorker(
      { fightInfo: job.fightInfo, data: job.data, variant: "web" },
      deadline - Date.now(),
    );

    if (!webRes || !webRes.ok) {
      errorStr = webRes && webRes.error ? String(webRes.error) : "worker returned failure";
    } else {
      chosen = webRes;
      if (webRes.serverDamage !== job.clientDamage) {
        // Bản web dự phòng và bản exe/apk có dãy số ngẫu nhiên riêng: thử lần lượt tới khi khớp.
        for (const variant of ["std", "native"]) {
          const remaining = deadline - Date.now();
          if (remaining <= 0) break;
          try {
            const altRes = await callWorker(
              { fightInfo: job.fightInfo, data: job.data, variant },
              remaining,
            );
            if (altRes && altRes.ok && altRes.serverDamage === job.clientDamage) {
              chosen = altRes;
              break;
            }
          } catch {
            // Giữ kết quả "web" hợp lệ nếu lần thử này lỗi hoặc quá giờ.
          }
        }
      }
    }
  } catch (err) {
    errorStr = err?.message || String(err);
  }

  try {
    const client = job.clientDamage;
    const computed = chosen ? Number(chosen.serverDamage) || 0 : 0;
    const hpDamage = chosen ? Number(chosen.hpDamage) || 0 : 0;
    const statDamage = chosen ? Number(chosen.statDamage) || 0 : 0;
    const diffPct = errorStr
      ? 0
      : Number((((client - computed) / Math.max(1, computed)) * 100).toFixed(2));

    const record = {
      ts: Math.floor(Date.now() / 1000),
      server: process.env.RENDER_SERVICE_NAME || "local",
      playerId: String(job.playerId),
      boxId: job.boxId,
      isSkip: Boolean(job.isSkip),
      client,
      computed,
      hpDamage,
      statDamage,
      diffPct,
      match: !errorStr && chosen !== null && computed === client,
      variant: chosen ? chosen.variant : "web",
      rounds: chosen ? Number(chosen.rounds) || 0 : 0,
      manualSkills: chosen ? Number(chosen.manualSkills) || 0 : 0,
      ms: Date.now() - startMs,
      error: errorStr || "",
    };

    recordResult(record);
  } catch (err) {
    console.warn("[XxbzShadow] recordResult error:", err?.message || String(err));
  } finally {
    if (worker) {
      workerJobsDone += 1;
      if (workerJobsDone >= MAX_JOBS_PER_WORKER) {
        terminateWorker();
      }
    }
    running = false;
    if (jobQueue.length > 0) {
      schedulePump(INTER_JOB_PAUSE_MS);
    } else if (worker) {
      armIdleTimer();
    }
  }
}

export function remember(playerId, boxId, fightInfo) {
  try {
    if (isDisabled() || !fightInfo) return;
    const now = Date.now();
    pruneExpiredSnapshots(now);
    const key = `${playerId}:${boxId}`;
    const copy = JSON.parse(JSON.stringify(fightInfo));
    if (snapshots.has(key)) {
      snapshots.delete(key);
    }
    snapshots.set(key, { fightInfo: copy, ts: now });
    while (snapshots.size > SNAPSHOT_MAX) {
      const oldestKey = snapshots.keys().next().value;
      snapshots.delete(oldestKey);
    }
  } catch (err) {
    console.warn("[XxbzShadow] remember error:", err?.message || String(err));
  }
}

export function submit(playerId, boxId, { clientDamage, data, isSkip } = {}) {
  try {
    if (isDisabled()) return;
    const now = Date.now();
    const key = `${playerId}:${boxId}`;
    const entry = snapshots.get(key);
    if (!entry || now - entry.ts > SNAPSHOT_TTL_MS) {
      if (entry) snapshots.delete(key);
      counters.no_snapshot += 1;
      return;
    }

    const today = currentUtcDay();
    if (today !== dailyUtcDay) {
      dailyUtcDay = today;
      dailyCount = 0;
    }
    if (dailyCount >= getDailyCap()) {
      counters.daily_cap += 1;
      return;
    }

    if (jobQueue.length >= QUEUE_MAX) {
      counters.dropped += 1;
      return;
    }

    let safeData = null;
    if (
      typeof data === "string" &&
      data.length > 0 &&
      data.length <= DATA_MAX_BYTES &&
      Buffer.byteLength(data, "utf8") <= DATA_MAX_BYTES
    ) {
      safeData = data;
    }

    dailyCount += 1;
    jobQueue.push({
      playerId: String(playerId),
      boxId,
      fightInfo: entry.fightInfo,
      clientDamage: Number(clientDamage) || 0,
      data: safeData,
      isSkip: Boolean(isSkip),
    });

    schedulePump(INITIAL_DELAY_MS);
  } catch (err) {
    console.warn("[XxbzShadow] submit error:", err?.message || String(err));
  }
}

export function install({ getTurso } = {}) {
  getTursoFn = typeof getTurso === "function" ? getTurso : () => null;
  globalThis.__INU_XXBZ_SHADOW__ = {
    remember(playerId, boxId, fightInfo) {
      try {
        remember(playerId, boxId, fightInfo);
      } catch (err) {
        console.warn("[XxbzShadow] remember hook error:", err?.message || String(err));
      }
    },
    submit(playerId, boxId, payload) {
      try {
        submit(playerId, boxId, payload);
      } catch (err) {
        console.warn("[XxbzShadow] submit hook error:", err?.message || String(err));
      }
    },
  };
}

export async function getReport(limit = 100) {
  const lim = Math.min(500, Math.max(1, Math.trunc(Number(limit) || 100)));
  let source = "memory";
  let allRecords = [];

  const turso = safeGetTurso();
  if (turso) {
    try {
      const pendingBefore = unflushed.slice();
      const stmts = [];
      if (!tableEnsured) {
        stmts.push({ sql: CREATE_TABLE_SQL, params: [] });
      }
      stmts.push({
        sql: "SELECT rec FROM xxbz_shadow_log ORDER BY id DESC LIMIT 2000",
        params: [],
      });
      const results = await turso.executeBatch(stmts, { timeoutMs: 10_000, retries: 1 });
      tableEnsured = true;
      const selectRes = results[results.length - 1];
      const rows = Array.isArray(selectRes?.rows) ? selectRes.rows : [];

      const dbRawSet = new Set();
      const dbRecords = [];
      for (const row of rows) {
        if (!row || typeof row.rec !== "string") continue;
        dbRawSet.add(row.rec);
        try {
          dbRecords.push(JSON.parse(row.rec));
        } catch {
          // ignore malformed row
        }
      }

      const mergedPending = [];
      const seenPending = new Set();
      const combinedPending = [...unflushed, ...pendingBefore];
      for (let i = combinedPending.length - 1; i >= 0; i--) {
        const rec = combinedPending[i];
        const raw = JSON.stringify(rec);
        if (dbRawSet.has(raw) || seenPending.has(raw)) continue;
        seenPending.add(raw);
        mergedPending.push(rec);
      }

      allRecords = [...mergedPending, ...dbRecords];
      source = "turso";
    } catch (err) {
      logPersistError(err);
      allRecords = memoryRecords.slice().reverse();
      source = "memory";
    }
  } else {
    allRecords = memoryRecords.slice().reverse();
    source = "memory";
  }

  let matched = 0;
  let mismatched = 0;
  let errors = 0;
  const mismatches = [];

  for (const r of allRecords) {
    if (!r || typeof r !== "object") continue;
    if (r.error) {
      errors += 1;
    } else if (r.match === true) {
      matched += 1;
    } else {
      mismatched += 1;
      if (mismatches.length < 50) {
        mismatches.push(r);
      }
    }
  }

  const total = matched + mismatched + errors;
  const evaluated = matched + mismatched;
  const matchRatePct = evaluated > 0 ? Number(((matched / evaluated) * 100).toFixed(2)) : 0;

  return {
    ok: true,
    summary: {
      total,
      matched,
      mismatched,
      errors,
      matchRatePct,
      counters: {
        ...counters,
        queue_len: jobQueue.length,
        unflushed: unflushed.length,
        snapshots: snapshots.size,
        daily_count: dailyUtcDay === currentUtcDay() ? dailyCount : 0,
      },
    },
    source,
    records: allRecords.slice(0, lim),
    mismatches,
  };
}
