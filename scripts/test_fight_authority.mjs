import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

async function main() {
  assert.ok(process.argv[2], "Usage: node scripts/test_fight_authority.mjs <repoRoot>");
  const repoRoot = resolve(process.argv[2]);
  const backend = (file) => import(pathToFileURL(resolve(repoRoot, "js_backend", file)).href);
  process.env.INU_UNLIMITED_MODE = "0";
  globalThis.fetch = async () => { throw new Error("Unexpected fetch in fight authority test"); };

  const { NodeSqliteDB } = await backend("db_adapter.js");
  const { initDbSchema, buildSlotInfo } = await backend("server_init_helpers.js");
  const { handleRpcRequest } = await backend("server_core.js");
  const { buildTeamSideFighters } = await backend("rpc_economy_shops.js");
  const { HERO_MODELS } = await backend("runtime_env.js");

  const db = new NodeSqliteDB(":memory:");
  const conn = db.getConnection();
  initDbSchema(conn);
  const accountId = "900001";
  const token = "tok_qa_full_test_1";
  conn.execute(
    "INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at) VALUES (?, 'qa_tester', 's', 'h', '', ?, '', 0, 0)",
    [accountId, token]
  );
  conn.commit?.();

  let Session, PlayerId;
  async function rpc(ModuleName, MethodName, Data = []) {
    const res = handleRpcRequest(conn, { ModuleName, MethodName, Data, ServerId: 1, Session, PlayerId });
    const result = await res.data;
    assert.equal(result.Status, 0, `${ModuleName}.${MethodName}: ${result.Message ?? result.Msg}`);
    return result.Value;
  }
  ({ Session, PlayerId } = await rpc("Player", "Login", ["pc", "r", 1, "", JSON.stringify({ token }), accountId]));
  assert.ok(Session && PlayerId);

  const playerStats = () => conn.execute(
    "SELECT gold, vit, star_count FROM players WHERE player_id = ?", [PlayerId]
  ).fetchone();
  const nodeProgress = () => conn.execute(
    "SELECT flag, fight_count, star_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND chapter_id = 41 AND node_id = 4111",
    [PlayerId]
  ).fetchone();

  await rpc("Battle", "GetBattleInfo", [1, 1]);
  await rpc("Battle", "GetNodeList", [11]);
  const tutorial = await rpc("Battle", "Fight", [11, 1111, 1, true, "", false]);
  assert.ok(tutorial.IsSuccess && tutorial.IsSuccess !== "False");

  conn.execute("INSERT INTO player_chapters (player_id, chapter_id) VALUES (?, 41)", [PlayerId]);
  conn.commit?.();
  const beforeLoss = playerStats();
  const beforeNode = nodeProgress();
  const loss = await rpc("Battle", "Fight", [41, 4111, 1, true, "", false]);
  assert.equal(loss.IsSuccess, "False");
  assert.equal(loss.ServerVerified, "Lose");
  assert.deepEqual(playerStats(), beforeLoss);
  assert.deepEqual(nodeProgress(), beforeNode);

  // Same losing matchup, now with an existing one-star clear.
  conn.execute(
    "INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag, fight_count, star_count) VALUES (?, 'battle', 41, 4111, 2, 1, 1)",
    [PlayerId]
  );
  conn.commit?.();
  const sweep = await rpc("Battle", "HiAutoFight", [41, 4111, 1, true, "", false]);
  assert.ok(sweep.IsSuccess && sweep.IsSuccess !== "False");
  assert.equal(Number(nodeProgress().fight_count), 2);
  assert.equal(Number(nodeProgress().star_count), 1);

  const arena = await rpc("PVP", "GetPVPInfo");
  const target = arena.RankList.find((row) => Number(row.Rank) === 1 && String(row.PlayerId) !== String(PlayerId));
  assert.ok(target, "Missing rank-1 opponent");
  const fight = await rpc("PVP", "PVPFight", [target.PlayerId, target.Rank]);
  assert.ok(fight.FightToken);
  const serverWin = Number(fight.IsWinFight);
  assert.ok(serverWin === 0 || serverWin === 1);
  const beforeSync = playerStats();
  const sync = await rpc("PVP", "PVPFightSync", [target.PlayerId, target.Rank, 1 - serverWin, fight.FightToken]);
  assert.equal(sync.IsWinFight, serverWin);
  assert.equal(sync.Rank, fight.Rank);
  assert.deepEqual(playerStats(), beforeSync);
  if (serverWin === 0) assert.equal(sync.ServerVerified, "Lose");

  const info = await rpc("Xxbz", "GetInfo");
  const boxId = Number(info.XxbzInfo.CurrBoxId || 1);
  const { fighters } = buildTeamSideFighters(conn, PlayerId, { HERO_MODELS, build_slot_info: buildSlotInfo }, false);
  const cap = Math.max(30000, Math.trunc(1.5 * fighters.reduce((sum, fighter) => sum + fighter.AP * 1.55 * 1.5, 0) * 30));
  await rpc("Xxbz", "Fight", [boxId, true, "", 999999999, 0, false]);
  const saved = conn.execute(
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'xxbz'", [PlayerId]
  ).fetchone();
  const box = JSON.parse(saved.data_json).XxbzList.find((row) => Number(row.TreasureId ?? row.Id) === boxId);
  assert.ok(box.HighestHurt <= cap);
  assert.notEqual(box.HighestHurt, 999999999);
}

try {
  await main();
  console.log("PASS");
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}
