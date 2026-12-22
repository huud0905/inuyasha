#!/usr/bin/env node
/**
 * Khoá thuê (js_backend/node_lease.js) và chốt chặn ghi của TursoHttpClient (js_backend/db_adapter.js):
 * mất kết nối thì tạm dừng rồi chạy tiếp, node khác đã giành khoá thì thoát mà không ghi gì.
 * Usage: node scripts/test_node_lease.mjs [repo_root]
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = path.resolve(process.argv[2] || ".");
const [{ createNodeLease }, { TursoHttpClient }] = await Promise.all([
  import(pathToFileURL(path.join(repoRoot, "js_backend", "node_lease.js")).href),
  import(pathToFileURL(path.join(repoRoot, "js_backend", "db_adapter.js")).href),
]);

const fakesByHost = new Map();

class FakeTurso {
  db = new DatabaseSync(":memory:");
  mode = "up";
  requests = 0;
  parked = [];
  lastBody = null;

  async handle(body, signal) {
    this.requests += 1;
    this.lastBody = body;

    if (this.mode === "down") {
      return {
        ok: false,
        status: 503,
        text: async () => "down",
      };
    }

    if (this.mode === "hang" || this.mode === "stall") {
      if (this.mode === "stall") this.parked.push(body);
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(signal.reason);
          return;
        }
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }

    return this.run(body);
  }

  async run(body) {
    const payload = JSON.parse(String(body));
    const results = (payload.requests || []).map((request) => {
      if (request.type === "close") {
        return { type: "ok", response: { type: "close" } };
      }

      if (request.type === "execute") {
        try {
          const result = this.runStatement(request.stmt);
          return { type: "ok", response: { type: "execute", result } };
        } catch (err) {
          return { type: "error", error: { message: err?.message || String(err) } };
        }
      }

      if (request.type === "batch") {
        const steps = request.batch?.steps || [];
        const step_results = Array(steps.length).fill(null);
        const step_errors = Array(steps.length).fill(null);

        for (let i = 0; i < steps.length; i += 1) {
          const step = steps[i];
          if (!this.conditionIsTrue(step.condition, step_results, step_errors)) continue;

          try {
            step_results[i] = this.runStatement(step.stmt);
          } catch (err) {
            step_errors[i] = { message: err?.message || String(err) };
          }
        }

        return {
          type: "ok",
          response: {
            type: "batch",
            result: { step_results, step_errors },
          },
        };
      }

      throw new Error(`Unsupported request type: ${request.type}`);
    });

    const answer = { results };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(answer),
    };
  }

  async runParked() {
    const bodies = this.parked.splice(0);
    const responses = [];
    for (const body of bodies) responses.push(await this.run(body));
    return responses;
  }

  conditionIsTrue(condition, stepResults, stepErrors) {
    if (condition == null) return true;

    switch (condition.type) {
      case "ok":
        return stepResults[condition.step] != null;
      case "error":
        return stepErrors[condition.step] != null;
      case "not":
        return !this.conditionIsTrue(condition.cond, stepResults, stepErrors);
      case "and":
        return (condition.conds || []).every((item) =>
          this.conditionIsTrue(item, stepResults, stepErrors)
        );
      case "or":
        return (condition.conds || []).some((item) =>
          this.conditionIsTrue(item, stepResults, stepErrors)
        );
      default:
        throw new Error(`Unsupported batch condition: ${condition.type}`);
    }
  }

  runStatement(statement) {
    const stmt = this.db.prepare(statement.sql);
    const args = (statement.args || []).map((arg) => {
      if (!arg || arg.type === "null") return null;
      if (arg.type === "integer" || arg.type === "float") return Number(arg.value);
      return arg.value ?? null;
    });
    const columns = stmt.columns();

    if (columns.length > 0) {
      const cols = columns.map((column) => ({ name: column.name }));
      const rows = stmt.all(...args).map((row) =>
        cols.map((column) => this.encodeCell(row[column.name]))
      );
      return { cols, rows, affected_row_count: 0 };
    }

    const result = stmt.run(...args);
    return {
      cols: [],
      rows: [],
      affected_row_count: Number(result.changes || 0),
    };
  }

  encodeCell(value) {
    if (value == null) return { type: "null" };
    if (typeof value === "bigint") value = Number(value);
    if (typeof value === "number" && Number.isInteger(value)) {
      return { type: "integer", value: String(value) };
    }
    if (typeof value === "number") return { type: "float", value: String(value) };
    return { type: "text", value: String(value) };
  }
}

function registerFake(host, fake) {
  fake.host = host.toLowerCase();
  fakesByHost.set(fake.host, fake);
  return fake;
}

globalThis.fetch = (url, init = {}) => {
  const host = new URL(typeof url === "string" ? url : url.url).hostname;
  const fake = fakesByHost.get(host);
  if (!fake) throw new Error(`No FakeTurso registered for ${host}`);
  return fake.handle(init.body, init.signal);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, ms, caseName) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const value = fn();
    if (value) return value;
    await sleep(20);
  }
  throw new Error(`${caseName}: timed out after ${ms} ms`);
}

function row(fake) {
  return fake.db.prepare("SELECT * FROM node_lease WHERE lease_key = ?").get("game-server");
}

function nowS(fake) {
  return Number(fake.db.prepare("SELECT strftime('%s','now') AS now_s").get().now_s);
}

function insertLease(fake, holder, epoch, expiresAt, priority = 1) {
  fake.db.prepare(`
    INSERT INTO node_lease (lease_key, holder, epoch, expires_at, acquired_at, priority)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run("game-server", holder, epoch, expiresAt, nowS(fake), priority);
}

async function makeNode(name, opts = {}, fake = new FakeTurso()) {
  const host = fake.host || `${name}.test`;
  registerFake(host, fake);

  const client = new TursoHttpClient(`https://${host}`, "token");
  const events = [];
  const lease = createNodeLease({
    turso: client,
    nodeId: "vps-s1",
    ttlSec: 3,
    heartbeatSec: 0.3,
    retrySec: 0.1,
    watchSec: 1,
    log: {},
    onSuspend: () => {
      events.push("suspend");
      client.abortInFlightWrites("paused");
    },
    onResume: () => events.push("resume"),
    onLost: (reason) => events.push(`lost:${reason}`),
    ...opts,
  });

  client.writeGuard = lease.writeGuard;
  await lease.init();
  return { fake, client, lease, events };
}

function takeoverStep(body) {
  const payload = JSON.parse(body);
  const batch = payload.requests.find((request) => request.type === "batch").batch;
  const step = batch.steps.find((item) => item.stmt?.sql?.startsWith("INSERT INTO node_lease"));
  assert.ok(step, "parked body should contain a node_lease INSERT");
  return { payload, step };
}

// Ngăn node cũ ghi tiếp khi Turso mất kết nối rồi hồi phục.
async function outageAndBack() {
  const node = await makeNode("outage");
  assert.equal((await node.lease.tryAcquire()).held, true);
  const epoch = row(node.fake).epoch;

  node.lease.startHeartbeat();
  assert.equal(node.lease.mayWrite(), true);
  node.fake.mode = "down";

  await waitFor(() => node.events.includes("suspend"), 6000, "outageAndBack");
  assert.equal(node.lease.mayWrite(), false);
  assert.equal(node.lease.snapshot().suspended, true);
  assert.equal(node.lease.snapshot().held, false);

  node.fake.mode = "up";
  await waitFor(() => node.events.includes("resume"), 6000, "outageAndBack");
  assert.equal(node.lease.mayWrite(), true);
  assert.equal(row(node.fake).epoch, epoch);
  assert.equal(node.events.some((event) => event.startsWith("lost:")), false);
}

// Ngăn heartbeat âm thầm nhận lại lease đã bị node khác đổi epoch.
async function takenWhileAway() {
  const variants = ["other", "released", "sameName"];
  await Promise.all(variants.map(async (variant) => {
    const node = await makeNode(`taken-${variant}`);
    assert.equal((await node.lease.tryAcquire()).held, true);
    node.lease.startHeartbeat();
    node.fake.mode = "down";

    await waitFor(() => node.events.includes("suspend"), 6000, `takenWhileAway:${variant}`);

    const before = row(node.fake);
    if (variant === "other") {
      node.fake.db.prepare(`
        UPDATE node_lease SET holder = ?, epoch = epoch + 1, expires_at = ?
        WHERE lease_key = ?
      `).run("render", nowS(node.fake) + 600, "game-server");
    } else if (variant === "released") {
      node.fake.db.prepare(`
        UPDATE node_lease SET holder = ?, epoch = epoch + 1, expires_at = 0
        WHERE lease_key = ?
      `).run("render", "game-server");
    } else {
      node.fake.db.prepare(`
        UPDATE node_lease SET epoch = epoch + 1 WHERE lease_key = ?
      `).run("game-server");
    }
    const remembered = row(node.fake);

    node.fake.mode = "up";
    await waitFor(
      () => node.events.some((event) => event.startsWith("lost:taken-by:")),
      6000,
      `takenWhileAway:${variant}`
    );

    assert.equal(node.events.includes("resume"), false);
    assert.notDeepEqual(remembered, before);
    assert.deepEqual(row(node.fake), remembered);
  }));
}

// Ngăn node treo ghi vô hạn khi Turso không trở lại.
async function waitsTooLong() {
  const node = await makeNode("wait-too-long", { maxSuspendSec: 1 });
  assert.equal((await node.lease.tryAcquire()).held, true);
  node.lease.startHeartbeat();
  node.fake.mode = "down";

  await waitFor(
    () => node.events.includes("lost:renew-failed"),
    6000,
    "waitsTooLong"
  );
}

// Ngăn tiến trình khởi động lại giữ chung epoch với tiến trình cũ.
async function restartRaisesEpoch() {
  const first = await makeNode("restart-first");
  assert.equal((await first.lease.tryAcquire()).epoch, 1);
  first.lease.startHeartbeat();

  const second = await makeNode("restart-second", {}, first.fake);
  const acquired = await second.lease.tryAcquire();
  assert.equal(acquired.held, true);
  assert.equal(acquired.epoch, 2);

  await waitFor(
    () => first.events.includes("lost:taken-by:vps-s1"),
    3000,
    "restartRaisesEpoch"
  );
}

// Ngăn node dự phòng cướp lease còn cơ hội được node cũ gia hạn.
async function standbyLeavesTimeToReturn() {
  const first = await makeNode("standby-first", {
    nodeId: "render",
    priority: 2,
    graceSec: 0,
  });
  insertLease(first.fake, "vps-s1", 5, nowS(first.fake) - 100);

  const before = row(first.fake);
  const firstTry = await first.lease.tryAcquire();
  assert.equal(firstTry.held, false);
  assert.deepEqual(row(first.fake), before);
  // Nhìn thêm lần nữa ngay sau đó vẫn chưa đủ: phải theo dõi hết watchSec.
  assert.equal((await first.lease.tryAcquire()).held, false);

  await sleep(1100);
  const afterWatch = await first.lease.tryAcquire();
  assert.equal(afterWatch.held, true);
  assert.equal(afterWatch.epoch, 6);

  const second = await makeNode("standby-down", {
    nodeId: "render",
    priority: 2,
    graceSec: 0,
  });
  insertLease(second.fake, "vps-s1", 5, nowS(second.fake) - 100);
  assert.equal((await second.lease.tryAcquire()).held, false);

  second.fake.mode = "down";
  await assert.rejects(() => second.lease.tryAcquire());
  await sleep(1100);
  second.fake.mode = "up";
  assert.equal((await second.lease.tryAcquire()).held, false);

  const third = await makeNode("standby-released", {
    nodeId: "render",
    priority: 2,
    graceSec: 0,
  });
  insertLease(third.fake, "vps-s1", 5, 0);
  assert.equal((await third.lease.tryAcquire()).held, true);
}

// Ngăn yêu cầu takeover bị kẹt rồi chiếm lease khi đã quá hạn xác thực.
async function stuckTakeoverIsVoid() {
  const node = await makeNode("stuck-takeover", {
    nodeId: "render",
    priority: 2,
    graceSec: 0,
  });
  insertLease(node.fake, "vps-s1", 5, nowS(node.fake) - 100);
  assert.equal((await node.lease.tryAcquire()).held, false);

  await sleep(1100);
  node.fake.mode = "stall";
  void node.lease.tryAcquire().catch(() => {});
  await waitFor(() => node.fake.parked.length > 0, 1000, "stuckTakeoverIsVoid");

  const parkedBody = node.fake.parked[0];
  const { payload, step } = takeoverStep(parkedBody);
  const limitIndex = step.stmt.args.length - 1;
  const currentNow = nowS(node.fake);

  const tooLate = JSON.parse(JSON.stringify(payload));
  const tooLateStep = tooLate.requests
    .find((request) => request.type === "batch")
    .batch.steps.find((item) => item.stmt?.sql?.startsWith("INSERT INTO node_lease"));
  tooLateStep.stmt.args[limitIndex] = { type: "integer", value: String(currentNow - 1) };
  await node.fake.run(JSON.stringify(tooLate));
  assert.equal(row(node.fake).holder, "vps-s1");

  const stillValid = JSON.parse(JSON.stringify(payload));
  const stillValidStep = stillValid.requests
    .find((request) => request.type === "batch")
    .batch.steps.find((item) => item.stmt?.sql?.startsWith("INSERT INTO node_lease"));
  stillValidStep.stmt.args[limitIndex] = { type: "integer", value: String(currentNow + 5) };
  await node.fake.run(JSON.stringify(stillValid));
  assert.equal(row(node.fake).holder, "render");
}

// Ngăn lệnh ghi vượt qua write gate trước gửi hoặc khi retry.
async function gate() {
  const fake = registerFake("gate.test", new FakeTurso());
  fake.db.exec("CREATE TABLE t (v TEXT)");

  let open = false;
  const client = new TursoHttpClient("https://gate.test", "token");
  client.writeGuard = {
    mayWrite: () => open,
    fence: () => null,
    onRejected() {},
  };

  const beforeBlocked = fake.requests;
  await assert.rejects(
    () => client.executeBatch([{ sql: "INSERT INTO t(v) VALUES (?)", params: ["blocked"] }]),
    (err) => err.writePaused === true
  );
  assert.equal(fake.requests, beforeBlocked);

  const selected = await client.executeBatch([{ sql: "SELECT COUNT(*) AS n FROM t", params: [] }]);
  assert.equal(selected[0].rows[0].n, 0);

  await client.executeBatch(
    [{ sql: "INSERT INTO t(v) VALUES (?)", params: ["lease-op"] }],
    { leaseOp: true }
  );
  assert.equal(fake.db.prepare("SELECT COUNT(*) AS n FROM t").get().n, 1);

  open = true;
  fake.mode = "down";
  const beforeRetry = fake.requests;
  const pending = client.executeBatch([
    { sql: "INSERT INTO t(v) VALUES (?)", params: ["retry"] },
  ]);
  await waitFor(() => fake.requests === beforeRetry + 1, 1000, "gate");
  open = false;

  await assert.rejects(pending, (err) => err.writePaused === true);
  assert.equal(fake.requests, beforeRetry + 1);
}

// Ngăn lệnh ghi treo tiếp sau khi mất quyền ghi.
async function abort() {
  const fake = registerFake("abort.test", new FakeTurso());
  fake.db.exec("CREATE TABLE t (v TEXT)");

  let open = true;
  const client = new TursoHttpClient("https://abort.test", "token");
  client.writeGuard = {
    mayWrite: () => open,
    fence: () => null,
    onRejected() {},
  };

  fake.mode = "hang";
  const pending = client.executeBatch([
    { sql: "INSERT INTO t(v) VALUES (?)", params: ["hang"] },
  ]);
  await waitFor(() => fake.requests === 1, 1000, "abort");

  open = false;
  assert.equal(client.abortInFlightWrites("x"), 1);

  const outcome = await Promise.race([
    pending.then(() => "resolved", () => "rejected"),
    sleep(3000).then(() => "timeout"),
  ]);
  assert.equal(outcome, "rejected");
}

// Ngăn request cũ ghi dữ liệu sau khi epoch đã đổi.
async function fence() {
  const node = await makeNode("fence", { ttlSec: 120, heartbeatSec: 60 });
  node.fake.db.exec("CREATE TABLE t (v TEXT)");
  assert.equal((await node.lease.tryAcquire()).held, true);
  node.lease.startHeartbeat();

  await waitFor(
    () => node.lease.snapshot().fence === "ready",
    3000,
    "fence"
  );

  const inserted = await node.client.executeBatch([
    { sql: "INSERT INTO t(v) VALUES (?)", params: ["a"] },
  ]);
  assert.equal(inserted.length, 1);

  const batch = await node.client.executeBatch([
    { sql: "INSERT INTO t(v) VALUES (?)", params: ["b"] },
    { sql: "SELECT COUNT(*) AS count FROM t", params: [] },
  ]);
  assert.equal(batch.length, 2);
  assert.equal(batch[1].rows[0].count, 2);

  node.fake.mode = "stall";
  void node.client.executeBatch([
    { sql: "INSERT INTO t(v) VALUES (?)", params: ["late"] },
  ]).catch(() => {});
  await waitFor(() => node.fake.parked.length > 0, 1000, "fence");

  node.fake.db.prepare(`
    UPDATE node_lease
    SET holder = ?, epoch = epoch + 1, expires_at = ?
    WHERE lease_key = ?
  `).run("other", nowS(node.fake) + 600, "game-server");
  node.fake.mode = "up";
  await node.fake.runParked();

  const valuesAfterLate = node.fake.db.prepare("SELECT v FROM t").all().map((item) => item.v);
  assert.equal(valuesAfterLate.includes("late"), false);

  await assert.rejects(
    () => node.client.executeBatch([
      { sql: "INSERT INTO t(v) VALUES (?)", params: ["x"] },
    ]),
    (err) => err.writePaused === true
  );
  const valuesAfterX = node.fake.db.prepare("SELECT v FROM t").all().map((item) => item.v);
  assert.equal(valuesAfterX.includes("x"), false);
  assert.equal(node.events.includes("lost:fenced"), true);
}

async function runCase(name, fn) {
  await fn();
  console.log(`ok: ${name}`);
}

async function main() {
  await Promise.all([
    runCase("outageAndBack", outageAndBack),
    runCase("takenWhileAway", takenWhileAway),
    runCase("waitsTooLong", waitsTooLong),
    runCase("restartRaisesEpoch", restartRaisesEpoch),
    runCase("standbyLeavesTimeToReturn", standbyLeavesTimeToReturn),
    runCase("stuckTakeoverIsVoid", stuckTakeoverIsVoid),
    runCase("gate", gate),
    runCase("abort", abort),
    runCase("fence", fence),
  ]);

  console.log("PASS test_node_lease");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
