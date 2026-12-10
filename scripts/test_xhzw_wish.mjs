import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
assert.ok(root, "Usage: node scripts/test_xhzw_wish.mjs <repoRoot>");
const backend = name => pathToFileURL(resolve(root, "js_backend", name)).href;
process.env.INU_UNLIMITED_MODE = "0";

const { NodeSqliteDB } = await import(backend("db_adapter.js"));
const { createSchemaTables } = await import(backend("server_init_helpers.js"));
const { handle_social_rpc } = await import(backend("rpc_pvp_social.js"));
const { load_feature_state, save_feature_state } = await import(backend("rpc_common.js"));

const db = new NodeSqliteDB(":memory:");
const conn = db.getConnection();
createSchemaTables(conn);
const pid = "002000000000001";
const columns = conn.execute("PRAGMA table_info(players)").fetchall();
const names = columns
  .filter(row => (row.name ?? row[1]) === "player_id" ||
    ((row.notnull ?? row[3]) && (row.dflt_value ?? row[4]) == null))
  .map(row => row.name ?? row[1]);
conn.execute(
  `INSERT INTO players (${names.join(",")}) VALUES (${names.map(() => "?").join(",")})`,
  names.map(name => name === "player_id" ? pid : 0),
);
conn.execute("UPDATE players SET vip = 0 WHERE player_id = ?", [pid]);

const setBalances = (diamond, gold) => {
  conn.execute("UPDATE players SET diamond=?, gold=? WHERE player_id=?", [diamond, gold, pid]);
};
const balances = () => {
  const row = conn.execute("SELECT diamond, gold FROM players WHERE player_id = ?", [pid]).fetchone();
  return [row.diamond, row.gold];
};
const call = (method, args = []) => handle_social_rpc(conn, pid, `xhzw.${method}`, args, {});
const success = (method, args) => {
  const [status, value, , message] = call(method, args);
  assert.equal(status, 0, `${method}: ${message}`);
  return value;
};
const reject = (method, message, args) => {
  const [status, , , actualMessage] = call(method, args);
  assert.notEqual(status, 0, method);
  assert.equal(actualMessage, message, method);
};
const info = () => success("getxhzwinfo");
const saved = () => load_feature_state(conn, pid, "xhzw", () => assert.fail("Missing saved state"));
const save = state => save_feature_state(conn, pid, "xhzw", state);
const refresh = type => success("refreshxhzwrewardlist", [type]);
const assertChanged = (before, after) => assert.ok(before.XhzwRewardInfo.some((entry, index) =>
  entry.RewardStatus !== 2 && entry.RewardResource !== after.XhzwRewardInfo[index].RewardResource
));

const random = Math.random;
const now = Date.now;
Date.now = () => Date.UTC(2026, 0, 15, 12);
Math.random = () => 0;
try {
  setBalances(1000, 100000);
  const initial = info();
  assert.equal(initial.XhzwRewardInfo.length, 10);
  const marked = saved();
  marked.XhzwRewardInfo[0].RewardStatus = 2;
  const claimed = { ...marked.XhzwRewardInfo[0] };
  save(marked);

  const free = refresh(3);
  assert.equal(free.RewardRefreshCount, 1);
  assert.deepEqual(balances(), [1000, 100000]);
  assertChanged(marked, free);
  assert.deepEqual(free.XhzwRewardInfo[0], claimed);
  assert.deepEqual(info().XhzwRewardInfo, free.XhzwRewardInfo);

  setBalances(99, 100000);
  const beforeFailure = saved();
  reject("refreshxhzwrewardlist", "Không đủ Kim Cương", [1]);
  assert.deepEqual(saved(), beforeFailure);
  assert.deepEqual(balances(), [99, 100000]);

  setBalances(1000, 100000);
  const paid = refresh(1);
  assert.equal(paid.RewardRefreshCount, 2);
  assert.deepEqual(balances(), [900, 100000]);
  assertChanged(free, paid);
  assert.deepEqual(paid.XhzwRewardInfo[0], claimed);
  assert.deepEqual(info().XhzwRewardInfo, paid.XhzwRewardInfo);

  const beforeCap = saved();
  reject("refreshxhzwrewardlist", "Đã hết lượt làm mới hôm nay", [3]);
  assert.deepEqual(saved(), beforeCap);
  assert.deepEqual(balances(), [900, 100000]);

  reject("xhzwalterluck", "Hãy Ước trước khi Đổi Vận", [3]);
  success("xhzwturn");
  reject("xhzwturn", "Hãy nhận điểm (OK) trước khi Ước tiếp");
  for (let count = 1; count <= 5; count++) {
    assert.equal(success("xhzwalterluck", [3]).TotalAlterCount, count);
    assert.deepEqual(balances(), [900, 100000]);
  }
  reject("xhzwalterluck", "Đã đạt tối đa 6 lá", [3]);
  assert.deepEqual(balances(), [900, 100000]);
  success("xhzwalterlucklock");

  success("xhzwturn");
  assert.equal(success("xhzwalterluck", [1]).TotalAlterCount, 6);
  assert.deepEqual(balances(), [900, 20000]);
  success("xhzwalterlucklock");
  for (let turn = 3; turn <= 5; turn++) {
    assert.equal(success("xhzwturn").TurnCount, turn);
    success("xhzwalterlucklock");
  }
  reject("xhzwturn", "Hôm nay đã hết lượt Ước");

  const beforeReset = saved();
  save({ ...beforeReset, Day: beforeReset.Day - 1 });
  const reset = info();
  for (const field of ["TurnCount", "AlterCount", "TotalAlterCount", "RewardRefreshCount"]) {
    assert.equal(reset[field], 0, field);
  }
  assert.equal(reset.Day, beforeReset.Day);
  assert.equal(reset.Integral, beforeReset.Integral);
  assert.deepEqual(reset.XhzwRewardInfo, beforeReset.XhzwRewardInfo);
  assert.deepEqual(saved(), reset);

  assert.deepEqual(success("xhzwalterlucklock"), { ...reset, BaseGetGameResourceList: [] });
  assert.deepEqual(saved(), reset);
} finally {
  Math.random = random;
  Date.now = now;
}
console.log("PASS");
