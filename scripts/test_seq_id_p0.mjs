import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

assert.ok(process.argv[2], "Usage: node scripts/test_seq_id_p0.mjs <repo-root>");
const root = pathToFileURL(resolve(process.argv[2]) + "/");
const { NodeSqliteDB, SqlCursor } = await import(new URL("js_backend/db_adapter.js", root));
const { nextSeqId, raiseSeqFloor, resetSeqCountersForConn } = await import(
  new URL("js_backend/seq_id.js", root)
);
const { GLOBAL_SCOPE, loadSharedState } = await import(
  new URL("js_backend/multiplayer_store.js", root)
);

const db = new NodeSqliteDB(":memory:");
const conn = db.getConnection();

try {
  conn.exec(`
    CREATE TABLE player_heroes (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL
    );
    CREATE TABLE player_feature_state (
      player_id TEXT NOT NULL,
      feature TEXT NOT NULL,
      data_json TEXT NOT NULL,
      PRIMARY KEY (player_id, feature)
    );
    CREATE TABLE hwm_writes (n INTEGER NOT NULL);
    INSERT INTO hwm_writes VALUES (0);
  `);

  for (const operation of ["INSERT", "UPDATE"]) {
    conn.exec(`
      CREATE TRIGGER count_hwm_${operation.toLowerCase()}
      AFTER ${operation} ON player_feature_state
      WHEN NEW.feature = 'seq_high_water_mark'
      BEGIN
        UPDATE hwm_writes SET n = n + 1;
      END;
    `);
  }

  function insertHero(source, id, playerId) {
    source.execute("INSERT INTO player_heroes (id, player_id) VALUES (?, ?)", [id, playerId]);
  }

  function allocateHero(source, playerId) {
    const id = nextSeqId(source, "hero");
    insertHero(source, id, playerId);
    return id;
  }

  const writeCount = () => Number(conn.execute("SELECT n FROM hwm_writes").fetchone().n);

  insertHero(conn, "10000005", "seed");
  for (let n = 19_000_001; n <= 19_000_006; n += 1) {
    insertHero(conn, String(n), "fixture");
  }
  conn.commit();

  const ids = [];
  const uniqueFailures = [];
  const attempts = [
    [conn, "battle"],
    [conn.cursor(), "recruit"],
    [conn.cursor(), "recruit"],
    [conn, "battle"],
    [conn, "battle"],
    [conn, "battle"],
  ];

  for (const [source, playerId] of attempts) {
    try {
      ids.push(allocateHero(source, playerId));
    } catch (error) {
      if (!/UNIQUE constraint failed: player_heroes\.id/.test(error.message)) throw error;
      uniqueFailures.push(error.message);
    }
  }
  assert.deepEqual(uniqueFailures, []);
  assert.deepEqual(ids, [
    "10000006", "10000007", "10000008",
    "10000009", "10000010", "10000011",
  ]);
  assert.equal(writeCount(), 1);

  // A raw cursor wrapped through two backing layers raises the handle's floor.
  const rawCursor = new SqlCursor(conn._sharedConn);
  const nested = { _backing: { _backing: rawCursor } };
  raiseSeqFloor(nested, "hero", "10000500");
  raiseSeqFloor(conn.cursor(), "hero", "10000499");
  raiseSeqFloor(conn, "hero", "19000006");

  // An explicit insert just above the floor must be skipped by the PK probe.
  insertHero(conn, "10000501", "explicit");
  for (let block = 0; block < 2; block += 1) {
    const before = writeCount();
    for (let i = 0; i < 100; i += 1) {
      const source = i % 2 === 0 ? conn : conn.cursor();
      assert.equal(allocateHero(source, "block-test"), String(10_000_502 + block * 100 + i));
    }
    assert.equal(writeCount() - before, 1, "100 consecutive allocations use one reservation write");
  }
  conn.commit();

  const { hero: reserved } = loadSharedState(conn, GLOBAL_SCOPE, "seq_high_water_mark", () => ({}));
  assert.equal(reserved, 10_000_701);
  conn.execute("DELETE FROM player_heroes WHERE player_id = ?", ["block-test"]);
  conn.commit();
  resetSeqCountersForConn(conn.cursor());
  assert.equal(allocateHero(conn, "after-eviction"), "10000702");

  const plain = { execute: (sql, params) => conn.execute(sql, params) };
  let plainId;
  assert.doesNotThrow(() => { plainId = nextSeqId(plain, "hero"); });
  assert.match(plainId, /^\d{8}$/);
  assert.ok(Number(plainId) > 10_000_000 && Number(plainId) <= 18_999_999);
  assert.doesNotThrow(() => resetSeqCountersForConn(plain));

  resetSeqCountersForConn(conn);
  const floor = 10_010_000;
  raiseSeqFloor(conn, "hero", floor);
  raiseSeqFloor(conn.cursor(), "hero", floor - 1);
  assert.equal(Number(nextSeqId(conn.cursor(), "hero")), floor + 1);

  console.log("PASS: interleaving, collision probe, shared floor, and high-water reservations");
} finally {
  db.close();
}
