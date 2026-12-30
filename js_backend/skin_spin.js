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

function skinModel(id) {
  const file = id < 29000000 ? "FashionModel.json" : "DemonFashionModel.json";
  return apk_config_engine._load_items(file)?.[String(id)] ?? null;
}

// Trúng skin đã có thì đổi thành mảnh, đúng mức phân giải của skin đó
function shardOf(id) {
  const res = String(skinModel(id)?.decompose ?? "");
  return SHARD_RES.test(res) ? res : "";
}

// Các dòng dùng được trong bảng; dòng sai mã, trùng hoặc không đổi ra mảnh được thì bỏ
function readPool(conn) {
  const rows = rewardTable(conn, POOL_KEY, {});
  const seen = new Set();
  const pool = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const res = String(row?.Res ?? "");
    const tier = Number(row?.Tier);
    const weight = Math.floor(Number(row?.Weight));
    if (!SKIN_RES.test(res) || !Number.isInteger(tier) || tier < 1 || tier > TIER_COUNT) continue;
    if (!(weight > 0 && weight <= 1_000_000)) continue;
    const id = Number(res.split(",")[1]);
    if (seen.has(id) || !shardOf(id)) continue;
    seen.add(id);
    pool.push({ id, tier, weight });
  }
  return pool;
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

function totalWeight(pool) {
  return pool.reduce((sum, row) => sum + row.weight, 0);
}

function drawOne(pool, total) {
  let r = randomInt(total);
  for (const row of pool) {
    r -= row.weight;
    if (r < 0) return row.id;
  }
  return pool[pool.length - 1].id;
}

function ownedSkins(conn, playerId) {
  const fashion = load_feature_state(conn, playerId, "fashion", () => ({}));
  const demon = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({}));
  const owned = new Set();
  for (const f of Array.isArray(fashion?.FashionInfo) ? fashion.FashionInfo : []) {
    owned.add(Number(f?.ModelId ?? f?.FashionModelId ?? f));
  }
  for (const f of Array.isArray(demon?.Items) ? demon.Items : []) owned.add(Number(f?.ModelId));
  return owned;
}

function isOpen(conn) {
  const list = (getActiveTimedActivityOpenInfo(conn) || {})[String(SKIN_SPIN_EVENT)];
  return Array.isArray(list) && list.length > 0;
}

function info(conn) {
  const pool = readPool(conn);
  const total = totalWeight(pool);
  const prices = readPrices(conn);
  return {
    Open: isOpen(conn) && total > 0 && prices[1] > 0 && prices[10] > 0,
    EndDate: getActiveEventEndTime(conn, { moduleSubs: [SKIN_SPIN_EVENT] }, 0),
    Price1: prices[1] ?? 0,
    Price10: prices[10] ?? 0,
    // Tỉ lệ (%) của từng skin, client cộng lại theo bậc
    Pool: pool.map((row) => ({ Id: row.id, Tier: row.tier, Rate: Math.round((row.weight * 1e6) / total) / 1e4 })),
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
    const total = totalWeight(pool);
    const price = readPrices(conn)[times];
    if (total <= 0 || !price) return err("Vòng Quay Skin đang được cập nhật, thử lại sau");
    // Giá đổi trong lúc người chơi đang mở màn thì không trừ theo giá họ chưa thấy
    if (Number(list[1]) !== price) return err("Giá vừa thay đổi, hãy mở lại Vòng Quay Skin");

    const owned = ownedSkins(conn, player_id);
    const results = [];
    const shards = new Map();
    const parts = [];
    for (let i = 0; i < times; i += 1) {
      const id = drawOne(pool, total);
      if (owned.has(id)) {
        const [type, model, num] = shardOf(id).split(",").map(Number);
        const old = shards.get(model);
        shards.set(model, { type, num: (old?.num ?? 0) + num });
        results.push({ Id: id, Shard: num });
      } else {
        owned.add(id); // quay 10 lần trúng cùng một skin hai lần thì lần sau ra mảnh
        parts.push(`${id < 29000000 ? 1901 : 2901},${id},1`);
        results.push({ Id: id, Shard: 0 });
      }
    }
    for (const [model, s] of shards) parts.push(`${s.type},${model},${s.num}`);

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
