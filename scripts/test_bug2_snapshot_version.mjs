#!/usr/bin/env node
/**
 * Verification test for Bug 2: silent lost-write on stale snapshot version.
 * Usage: node scripts/test_bug2_snapshot_version.mjs <repo_root>
 */
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { deflateRawSync } from "node:zlib";

const root = path.resolve(process.argv[2] || ".");
const storeMod = await import(
  pathToFileURL(path.join(root, "js_backend", "player_snapshot_store.js")).href
);
const { ClusterLoadBalancer } = await import(
  pathToFileURL(path.join(root, "js_backend", "cluster_load_balancer.js")).href
);
const {
  PlayerSnapshotCoordinator,
  PLAYER_SNAPSHOTS_TABLE_DDL,
  PLAYER_CHILD_TABLES,
  SNAPSHOT_UPSERT_SQL,
  serializePlayerSnapshotAsync,
  decodeSnapshotBlobSync,
} = storeMod;

// 1. Minimal fake Turso client backed by in-memory node:sqlite
const tursoDb = new DatabaseSync(":memory:");
tursoDb.exec(PLAYER_SNAPSHOTS_TABLE_DDL);

const executedSql = [];
const fakeTurso = {
  async executeBatch(stmts) {
    const results = [];
    for (const { sql, params = [] } of stmts) {
      const trimmed = String(sql || "").trim();
      executedSql.push(trimmed);
      const upper = trimmed.toUpperCase();
      const stmt = tursoDb.prepare(trimmed);
      if (upper.startsWith("SELECT") || /\bRETURNING\b/.test(upper)) {
        const rows = stmt.all(...params).map((r) => ({ ...r }));
        results.push({ rows });
      } else {
        const info = stmt.run(...params);
        results.push({ rows: [], changes: Number(info?.changes ?? 0) });
      }
    }
    return results;
  },
};

// 2. Minimal local RAM SQLite stub matching the connection shape read by flushPlayers
const localSqlite = new DatabaseSync(":memory:");
localSqlite.exec(`
  CREATE TABLE players (
    player_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL DEFAULT 'acc1',
    server_id INTEGER NOT NULL DEFAULT 2,
    player_name TEXT NOT NULL DEFAULT 'Tester',
    lv INTEGER NOT NULL DEFAULT 10,
    vip INTEGER NOT NULL DEFAULT 1,
    diamond INTEGER NOT NULL DEFAULT 100,
    fap INTEGER NOT NULL DEFAULT 5000,
    tower_count INTEGER NOT NULL DEFAULT 0,
    star_count INTEGER NOT NULL DEFAULT 0,
    head_image_id INTEGER NOT NULL DEFAULT 12011004,
    fashion_model_id INTEGER NOT NULL DEFAULT 0,
    is_new_player INTEGER NOT NULL DEFAULT 0
  );
`);
for (const tbl of PLAYER_CHILD_TABLES) {
  localSqlite.exec(`CREATE TABLE "${tbl}" (player_id TEXT NOT NULL)`);
}
localSqlite
  .prepare("INSERT INTO players (player_id, account_id, server_id, player_name, diamond) VALUES (?, ?, ?, ?, ?)")
  .run("p1", "acc1", 2, "Tester", 100);

const localDb = {
  getConnection() {
    return {
      execute(sql, params = []) {
        const rows = localSqlite.prepare(sql).all(...params).map((r) => ({ ...r }));
        return {
          fetchone: () => rows[0] || null,
          fetchall: () => rows,
        };
      },
      exec(sql) {
        localSqlite.exec(sql);
      },
      executemany(sql, rows) {
        const stmt = localSqlite.prepare(sql);
        for (const params of rows) stmt.run(...params);
      },
      close() {},
    };
  },
};

const loanedOut = new Set();
const store = new PlayerSnapshotCoordinator({
  db: localDb,
  turso: fakeTurso,
  withTursoWriteLock: (fn) => fn(),
  mode: "primary",
  nodeId: "home-s2",
  isLoanedOut: (pid) => loanedOut.has(pid),
});

try {
  const readTurso = (pid) => {
    const row = tursoDb
      .prepare("SELECT version, state_blob, state_hash FROM player_snapshots WHERE player_id = ?")
      .get(pid);
    assert.ok(row, "Expected snapshot row in Turso");
    const decoded = decodeSnapshotBlobSync(row.state_blob);
    return { version: row.version, stateHash: row.state_hash, diamond: decoded?.p?.diamond };
  };

  // Step 1: Home flushes v5 (diamond = 100) — happy path uses exactly 1 Turso statement
  store.flushedMeta.set("p1", { hash: "", version: 4, ownerNode: "home-s2", leaseUntil: 0 });
  store.markDirty("p1", { critical: true });
  executedSql.length = 0;
  const r5 = await store.flushPlayers(["p1"]);
  assert.equal(r5.ok, true);
  assert.equal(r5.flushed, 1);
  assert.equal(executedSql.length, 1, "Happy path must not add extra Turso round-trips");
  assert.equal(store.dirtyPlayers.has("p1"), false);
  assert.equal(store.flushedMeta.get("p1")?.version, 5);
  assert.equal(readTurso("p1").version, 5);
  assert.equal(readTurso("p1").diamond, 100);

  // Step 2: While loaned out, Home must skip flushing entirely
  loanedOut.add("p1");
  store.markDirty("p1", { critical: true });
  executedSql.length = 0;
  const rLoaned = await store.flushPlayers(["p1"]);
  assert.equal(rLoaned.ok, true);
  assert.equal(rLoaned.flushed, 0);
  assert.equal(rLoaned.skipped, 1);
  assert.equal(executedSql.length, 0);
  loanedOut.delete("p1");

  // Step 3: Worker direct-flushes v6 and v7 into Turso (Home flushedMeta stays behind at v5)
  const workerUpsertSql = `${SNAPSHOT_UPSERT_SQL.trimEnd().replace(/;$/, "")} RETURNING version`;
  const rConn = localDb.getConnection();
  try {
    for (const ver of [6, 7]) {
      const ser = await serializePlayerSnapshotAsync(rConn, "p1", {
        nextVersion: ver,
        ownerNode: "worker-vps",
        leaseUntil: Math.floor(Date.now() / 1000) + 180,
        force: true,
      });
      const ret = tursoDb.prepare(workerUpsertSql).all(...ser.params);
      assert.equal(ret.length, 1);
      assert.equal(ret[0].version, ver);
    }
  } finally {
    rConn.close();
  }
  assert.equal(readTurso("p1").version, 7);
  assert.equal(store.flushedMeta.get("p1")?.version, 5);

  // Step 4: Home applies local +1000 Kim Cuong credit (diamond = 1100); flush v6 is rejected
  localSqlite.prepare("UPDATE players SET diamond = diamond + 1000 WHERE player_id = ?").run("p1");
  store.markDirty("p1", { critical: true });
  executedSql.length = 0;
  const rReject = await store.flushPlayers(["p1"]);
  assert.equal(rReject.ok, false, "Stale reject must report ok=false");
  assert.equal(rReject.flushed, 0);
  assert.equal(store.stats.staleFlushRejects, 1);
  assert.equal(store.dirtyPlayers.has("p1"), true, "Player must stay dirty after stale reject");
  assert.equal(store.dirtyPlayers.get("p1")?.critical, true, "Player must stay critical for retry");
  assert.equal(store.flushedMeta.get("p1")?.version, 7, "flushedMeta.version must refresh from Turso");
  assert.equal(store.flushedMeta.get("p1")?.hash, "", "flushedMeta.hash must be cleared to force next serialize");
  assert.equal(executedSql.length, 2, "Stale reject must run 1 upsert + 1 batched SELECT without looping");
  assert.equal(readTurso("p1").version, 7);
  assert.equal(readTurso("p1").diamond, 100);

  // Step 5: Next flush succeeds with version >= 8 and Turso blob contains diamond = 1100
  executedSql.length = 0;
  const rRetry = await store.flushPlayers(["p1"]);
  assert.equal(rRetry.ok, true);
  assert.equal(rRetry.flushed, 1);
  assert.equal(executedSql.length, 1);
  assert.equal(store.dirtyPlayers.has("p1"), false);
  assert.ok(store.flushedMeta.get("p1")?.version >= 8);

  const finalRow = readTurso("p1");
  assert.ok(finalRow.version >= 8, `Expected version >= 8, got ${finalRow.version}`);
  assert.equal(finalRow.diamond, 1100, `Expected diamond=1100 in Turso blob, got ${finalRow.diamond}`);

  // Step 6: Verify raiseFlushedVersion monotonicity
  store.raiseFlushedVersion("p1", 6);
  assert.equal(store.flushedMeta.get("p1")?.version, finalRow.version);
  store.raiseFlushedVersion("p1", 12, { clearHash: true });
  assert.equal(store.flushedMeta.get("p1")?.version, 12);
  assert.equal(store.flushedMeta.get("p1")?.hash, "");

  console.log(`PASS: Home v5 -> worker v6/v7 -> credit rejected at v6 -> synced v7 -> flushed v${finalRow.version} (diamond=${finalRow.diamond})`);
} finally {
  store.stopTimer();
}

const pid = "p1";
const loan = { workerApiUrl: "https://worker.invalid", transferId: "transfer-1", version: 12 };
const recallLoanedPlayer = ClusterLoadBalancer.prototype.recallLoanedPlayer;
const stateBlob = deflateRawSync(
  JSON.stringify({ p: { player_id: pid, diamond: 1200 } })
).toString("base64");
const wrongPlayerBlob = deflateRawSync(
  JSON.stringify({ p: { player_id: "other-player" } })
).toString("base64");

async function checkRecall({
  reply,
  expected,
  expectedConnections = 0,
  expectVersionRaised = false,
  failHydration = false,
}) {
  const raisedVersions = [];
  const dirtyCalls = [];
  let opened = 0;
  let closed = 0;
  const fakeBalancer = {
    loanedOutGuests: new Map([[pid, loan]]),
    recallInFlight: new Map(),
    stats: { guestRecallsOut: 0 },
    signPeer: () => "test-signature",
    async fetchFn() {
      if (!reply) throw new Error("Worker unreachable");
      return { ok: true, json: async () => reply };
    },
    db: {
      getConnection() {
        opened++;
        const conn = localDb.getConnection();
        return {
          ...conn,
          exec(sql) {
            if (failHydration) throw new Error("Hydration transaction failed");
            conn.exec(sql);
          },
          close() {
            closed++;
            conn.close();
          },
        };
      },
    },
    snapshotStore: {
      isEnabled: () => true,
      raiseFlushedVersion: (...args) => raisedVersions.push(args),
      markDirty: (...args) => dirtyCalls.push(args),
    },
  };

  assert.deepEqual(await recallLoanedPlayer.call(fakeBalancer, pid), expected);
  assert.equal(fakeBalancer.loanedOutGuests.get(pid), expected.recalled ? undefined : loan);
  assert.equal(fakeBalancer.stats.guestRecallsOut, expected.recalled ? 1 : 0);
  assert.equal(fakeBalancer.recallInFlight.size, 0);
  assert.equal(opened, expectedConnections);
  assert.equal(closed, expectedConnections);

  if (expectVersionRaised) {
    assert.equal(raisedVersions.length, 1);
    const [[raisedPid, raisedVersion, options]] = raisedVersions;
    assert.equal(raisedPid, pid);
    assert.ok(raisedVersion >= loan.version);
    assert.deepEqual(options, { clearHash: true });
    assert.deepEqual(dirtyCalls, [[pid, { critical: true }]]);
  } else {
    assert.deepEqual(raisedVersions, []);
    assert.deepEqual(dirtyCalls, []);
  }
}

try {
  await checkRecall({
    expected: { recalled: false, syncedLatest: false, workerAck: false },
  });
  await checkRecall({
    reply: { ok: true, stateBlob, version: loan.version - 1 },
    expected: { recalled: false, syncedLatest: false, workerAck: true, reason: "stale_blob" },
  });
  await checkRecall({
    reply: { ok: true, stateBlob: wrongPlayerBlob, version: loan.version },
    expected: { recalled: false, syncedLatest: false, workerAck: true, reason: "hydrate_failed" },
    expectedConnections: 1,
  });
  await checkRecall({
    reply: { ok: true, stateBlob, version: loan.version },
    expected: { recalled: false, syncedLatest: false, workerAck: true, reason: "hydrate_failed" },
    expectedConnections: 1,
    failHydration: true,
  });
  await checkRecall({
    reply: { ok: true },
    expected: { recalled: true, syncedLatest: false, workerAck: true },
  });
  await checkRecall({
    reply: { ok: true, stateBlob, version: loan.version + 1 },
    expected: { recalled: true, syncedLatest: true, workerAck: true },
    expectedConnections: 1,
    expectVersionRaised: true,
  });
  assert.equal(localSqlite.prepare("SELECT diamond FROM players WHERE player_id = ?").get(pid).diamond, 1200);
  console.log("PASS: Recall lease retention, release, and snapshot version handling");
} finally {
  localSqlite.close();
  tursoDb.close();
}
