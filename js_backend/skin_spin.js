// Vòng Quay Skin: máy chủ bốc skin, trừ Kim Cương; mở và đóng theo lịch sự kiện 12100 trong adnim
import { randomInt } from "node:crypto";
import * as apk_config_engine from "./apk_config_engine.js";
import { getActiveEventEndTime, getActiveTimedActivityOpenInfo } from "./admin_engine.js";
import { rewardTable } from "./event_rewards.js";
import {
  check_bag_capacity_for_rewards,
  err,
  grant_reward_list,
  load_feature_state,
  ok,
  parse_resource_str_to_reward,
  spend_currency,
} from "./rpc_common.js";

export const SKIN_SPIN_EVENT = 12100;
const POOL_KEY = "skinspin.pool";
const PRICE_KEY = "skinspin.price";
const TIER_COUNT = 5;
const MAX_PRICE = 1_000_000_000;
const SKIN_RES = /^(1901,1901\d{4}|2901,2901\d{4}),1$/;
const SHARD_RES = /^(1607|1508),\1\d{4},[1-9]\d{0,5}$/;
const BAIT_RES = /^(1112,0|(16\d\d),\2\d{4}),[1-9]\d{0,8}$/;

function skinModel(id) {
  const file = id < 29000000 ? "FashionModel.json" : "DemonFashionModel.json";
  return apk_config_engine._load_items(file)?.[String(id)] ?? null;
}

// Mảnh của một skin: loại, mã và số mảnh nhận khi trùng (đúng mức phân giải của skin đó)
function shardOf(id) {
  const res = String(skinModel(id)?.decompose ?? "");
  if (!SHARD_RES.test(res)) return null;
  const [type, model, num] = res.split(",").map(Number);
  return { type, model, num };
}

// Bảng quà đã kiểm tra: đúng một skin và các quà mồi. Bảng không có skin dùng được thì coi như chưa mở
function readPool(conn) {
  const table = rewardTable(conn, POOL_KEY, {});
  const rows = (Array.isArray(table) ? table : []).filter((row) => {
    const tier = Number(row?.Tier);
    const weight = Number(row?.Weight);
    return Number.isInteger(tier) && tier >= 1 && tier <= TIER_COUNT && Number.isInteger(weight) && weight > 0 && weight <= 1_000_000;
  });
  const skinRow = rows.find((row) => SKIN_RES.test(row.Res) && shardOf(Number(row.Res.split(",")[1])));
  if (!skinRow) return null;
  const id = Number(skinRow.Res.split(",")[1]);
  const shard = shardOf(id);
  const list = [];
  for (const row of rows) {
    const res = String(row.Res);
    let out = null;
    if (row === skinRow) out = res;
    else if (SHARD_RES.test(res)) out = `${shard.type},${shard.model},${res.split(",")[2]}`;
    else if (BAIT_RES.test(res)) out = res;
    if (out) list.push({ res: out, tier: Number(row.Tier), weight: Number(row.Weight), skin: row === skinRow });
  }
  return { id, shard, list, total: list.reduce((sum, row) => sum + row.weight, 0) };
}

function readPrices(conn) {
  const rows = rewardTable(conn, PRICE_KEY, {});
  const prices = {};
  for (const row of Array.isArray(rows) ? rows : []) {
    const times = Number(row?.Times);
    const price = Number(row?.Price);
    if ((times === 1 || times === 10) && Number.isInteger(price) && price > 0 && price <= MAX_PRICE) {
      prices[times] = price;
    }
  }
  return prices;
}

function drawOne(pool) {
  let r = randomInt(pool.total);
  for (const row of pool.list) {
    r -= row.weight;
    if (r < 0) return row;
  }
  return pool.list[pool.list.length - 1];
}

function ownsSkin(conn, playerId, id) {
  if (id < 29000000) {
    const fashion = load_feature_state(conn, playerId, "fashion", () => ({}));
    return (Array.isArray(fashion?.FashionInfo) ? fashion.FashionInfo : [])
      .some((f) => Number(f?.ModelId ?? f?.FashionModelId ?? f) === id);
  }
  const demon = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({}));
  return (Array.isArray(demon?.Items) ? demon.Items : []).some((f) => Number(f?.ModelId) === id);
}

function isOpen(conn) {
  const list = (getActiveTimedActivityOpenInfo(conn) || {})[String(SKIN_SPIN_EVENT)];
  return Array.isArray(list) && list.length > 0;
}

function info(conn) {
  const pool = readPool(conn);
  const prices = readPrices(conn);
  return {
    Open: Boolean(isOpen(conn) && pool && prices[1] > 0 && prices[10] > 0),
    EndDate: getActiveEventEndTime(conn, { moduleSubs: [SKIN_SPIN_EVENT] }, 0),
    Price1: prices[1] ?? 0,
    Price10: prices[10] ?? 0,
    SkinId: pool?.id ?? 0,
    ShardId: pool?.shard.model ?? 0,
    // Tỉ lệ tính bằng %
    Pool: (pool?.list ?? []).map((row) => ({ Res: row.res, Tier: row.tier, Rate: Math.round((row.weight * 1e6) / pool.total) / 1e4 })),
  };
}

export function handle_skin_spin_rpc(conn, player_id, key, args, ctx) {
  if (typeof key !== "string" || !key.startsWith("skinspin.")) return null;
  if (!player_id) return err("Chưa đăng nhập");

  if (key === "skinspin.getinfo") return ok(info(conn));

  if (key === "skinspin.draw") {
    const list = Array.isArray(args) ? args : [];
    const times = Number(list[0]);
    if (times !== 1 && times !== 10) return err("Số lần quay không hợp lệ");
    if (!isOpen(conn)) return err("Vòng Quay Skin chưa mở hoặc đã kết thúc");
    const pool = readPool(conn);
    const price = readPrices(conn)[times];
    if (!pool || !price) return err("Vòng Quay Skin đang được cập nhật, thử lại sau");
    // Giá đổi trong lúc người chơi đang mở màn thì không trừ theo giá họ chưa thấy
    if (Number(list[1]) !== price) return err("Giá vừa thay đổi, hãy mở lại Vòng Quay Skin");

    let owned = ownsSkin(conn, player_id, pool.id);
    const results = [];
    const sums = new Map(); // "loại,mã" -> số lượng
    const add = (key, num) => sums.set(key, (sums.get(key) ?? 0) + num);
    for (let i = 0; i < times; i += 1) {
      const row = drawOne(pool);
      const [type, model, num] = row.res.split(",");
      let shard = 0;
      if (row.skin && owned) {
        shard = pool.shard.num; // đã có skin thì đổi thành mảnh
        add(`${pool.shard.type},${pool.shard.model}`, shard);
      } else {
        add(`${type},${model}`, Number(num));
        if (row.skin) owned = true;
      }
      results.push({ Res: row.res, Tier: row.tier, Shard: shard });
    }
    const parts = [...sums].map(([key, num]) => `${key},${num}`);

    const group = parse_resource_str_to_reward(parts.join("||"));
    const bag = check_bag_capacity_for_rewards(conn, player_id, [group]);
    if (!bag || !bag.ok) return err((bag && bag.error) || "Túi đồ đã đầy");
    const [paid, wallet] = spend_currency(conn, player_id, "diamond", price);
    if (!paid) return err("Không đủ Kim Cương");
    const avatar = grant_reward_list(conn, player_id, [group], ctx) || {};
    return ok({ Results: results, Cost: price }, { ...avatar, ...wallet });
  }

  return err("Yêu cầu không hợp lệ");
}
