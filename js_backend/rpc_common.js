import { getR25Config, uuid4 } from "./runtime_env.js";
import { nextSeqId, nextNumericEntityId } from "./seq_id.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as bot_players_engine from "./bot_players_engine.js";
import { compactPlayerBags } from "./bag_compactor.js";

export const R25_CONFIG = getR25Config();

export const SHOP_GOODS = [
  [16030006, 20, 11],
  [16030008, 40, 21],
  [16030003, 5, 12],
  [16040005, 10, 10],
  [16050016, 50, -1],
  [16050002, 100, -1],
].map(([modelId, price, maxNum]) => ({
  GoodsModelId: modelId,
  SellTypeId: 1111,
  CurrPrice: price,
  MaxNum: maxNum,
  Num: 0,
}));

export const SHOP_GIFTS = [
  [16010001, 148, 18],
  [16010002, 248, 58],
  [16010003, 488, 98],
  [16010004, 938, 198],
  [16010005, 1488, 298],
  [16010006, 1988, 498],
].map(([modelId, initialPrice, currentPrice]) => ({
  GoodsModelId: modelId,
  SellTypeId: 1111,
  InitPrice: initialPrice,
  CurrPrice: currentPrice,
  MaxNum: 1,
  Num: 0,
}));

export const MOCK_GUILD = {
  Id: "10000000-0000-0000-0000-000000000001",
  Name: "Khuyển Dạ Xoa",
  Lv: 3,
  LeaderName: "Huyền Thoại",
  MemberCount: 15,
  Declaration: "Chào mừng thành viên mới!",
  IsAutoApply: 1,
  FapLimit: 0,
  GuildFundTotal: 10000,
  GuildFundWeek: 2000,
  RandNum: 1,
};

const RANK_OPPONENTS = [
  ["Kagome", 12011005, 40, 15840, "East Village"],
  ["Sango", 12011007, 38, 14920, "Demon Slayers"],
  ["Kikyo", 12011003, 41, 14210, "Sacred Shrine"],
  ["Miroku", 12011006, 36, 13675, "East Village"],
  ["Shippo", 12011009, 35, 12860, ""],
  ["Inuyasha", 12011004, 34, 11750, ""],
];

const CURRENCY_AVATAR_KEYS = {
  gold: ["Gold"],
  diamond: ["Diamond"],
  pvp_coin: ["PVPCoin", "PvpCoin"],
  hero_coin: ["HeroCoin"],
  credit: ["Credit"],
  vit: ["VIT"],
  sta: ["STA"],
};

const ATTR_COLUMNS = new Map([
  [1102, "vit"],
  [1103, "sta"],
  [1111, "diamond"],
  [1112, "gold"],
  [1113, "credit"],
  [1114, "credit"],
  [1115, "pvp_coin"],
  [1116, "hero_coin"],
  [1117, "hero_exp"],
]);

export const RESOURCETYPE = Object.freeze({
  eChip: 28,
  eDemonFashion: 29,
  eGodIndia: 30,
});

export const RESOURCETYPE_SUB = Object.freeze({
  eHeroDebris: 1501,
  eEquipmentDebris: 1502,
  eBookDebris: 1503,
  eHorseDebris: 1504,
  eNewZhenJueDebris: 1506,
  ePetDebris: 1507,
  eDemonFashionDebris: 1508,
  ePet: 2401,
  eRebornGoods: 2701,
  eChip: 2801,
  eDemonFashion: 2901,
  eGodIndiaBig: 3000,
  eGodIndiaSmall: 3001,
});

const ATTR_AVATAR_KEYS = { ...CURRENCY_AVATAR_KEYS, hero_exp: ["HeroEXP"] };
const FEATURE_ATTR_SUB_MAP = new Map([
  [1123, "PetCoin"],
  [1124, "PetEXP"],
  [1127, "GodDomainGlory"],
  [1128, "RebornCoin"],
  [2403, "PetEXP"],
  [2404, "PetCoin"],
  [2602, "GodDomainGlory"],
  [2702, "RebornCoin"],
]);
const REWARD_KINDS = new Set([
  "PlayerAttr",
  "Goods",
  "TreasureDebris",
  "RebornGoods",
  "Equip",
  "Treasure",
  "Hero",
  "Pet",
  "Gem",
  "WarfareSpirit",
  "WarfarespiritInfo",
  "Zhenjue",
  "Fashion",
  "Chip",
  "DemonFashion",
  "GodindiaBig",
  "GodindiaSmall",
]);

export function rank_fixtures() {
  return RANK_OPPONENTS.map(([name, modelId, level, fap, guild], index) => {
    const rank = index + 1;
    const opponentId = `25000000-0000-0000-0000-${String(rank).padStart(12, "0")}`;
    return {
      Id: opponentId,
      PlayerId: opponentId,
      Name: name,
      HeadImageId: modelId,
      Lv: level,
      FAP: fap,
      Guild: guild,
      GuildName: guild,
      Rank: rank,
      FashionModelId: 0,
      PraiseNum: 12 - index,
      ServerName: "Hòa Bình S1",
      SlotHeroModelIdList: [modelId, 12011005, 12012005].map((heroModelId, slotIndex) => ({
        Id: `00000000-0000-0000-0000-${String(slotIndex + 1).padStart(12, "0")}`,
        HeroModelId: heroModelId,
      })),
    };
  });
}

export function mystery_stock(tier, level, revision = 0) {
  return apk_config_engine.build_mystery_shop_stock(tier, level, revision);
}

export function load_feature_state(conn, player_id, feature, default_factory) {
  const row = conn.execute(
    `
    SELECT data_json
    FROM player_feature_state
    WHERE player_id = ? AND feature = ?
    `,
    [player_id, feature],
  ).fetchone();
  return row == null ? default_factory() : JSON.parse(row[0]);
}

export function save_feature_state(conn, player_id, feature, state) {
  const jsonStr = JSON.stringify(state);
  const existing = conn.execute(
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ?",
    [player_id, feature],
  ).fetchone();
  const prevJson = existing == null ? null : (existing.data_json ?? existing[0]);
  if (prevJson === jsonStr) return false;
  conn.execute(
    `
    INSERT INTO player_feature_state (player_id, feature, data_json)
    VALUES (?, ?, ?)
    ON CONFLICT (player_id, feature)
    DO UPDATE SET data_json = excluded.data_json
    `,
    [player_id, feature, jsonStr],
  );
  return true;
}

export function spend_currency(conn, player_id, field_col, amount) {
  if (!Object.hasOwn(CURRENCY_AVATAR_KEYS, field_col) || amount < 0) {
    return [false, {}];
  }
  const keys = CURRENCY_AVATAR_KEYS[field_col];

  if (temp_unlimited_config.is_unlimited()) {
    const val = field_col === "vit" || field_col === "sta"
      ? temp_unlimited_config.UNLIMITED_STAMINA
      : temp_unlimited_config.UNLIMITED_CURRENCY;
    conn.execute(
      `UPDATE players SET ${field_col} = ? WHERE player_id = ?`,
      [val, player_id],
    );
    if (field_col === "diamond" && amount > 0 && typeof conn === "object" && conn !== null) {
      conn.__dailyDiamondSpent = (conn.__dailyDiamondSpent || 0) + Math.trunc(Number(amount));
    }
    return [true, Object.fromEntries(keys.map((k) => [k, val]))];
  }

  const rows = conn.execute(
    `
    UPDATE players
    SET ${field_col} = ${field_col} - ?
    WHERE player_id = ? AND ${field_col} >= ?
    RETURNING ${field_col}
    `,
    [amount, player_id, amount],
  ).fetchall();
  if (rows.length === 0) return [false, {}];

  if (field_col === "diamond" && amount > 0 && typeof conn === "object" && conn !== null) {
    conn.__dailyDiamondSpent = (conn.__dailyDiamondSpent || 0) + Math.trunc(Number(amount));
  }

  const val = rows[0][0];
  return [true, Object.fromEntries(keys.map((k) => [k, val]))];
}

export function get_wallet_balance(conn, player_id, field) {
  const wallet = load_feature_state(conn, player_id, "v600_wallet", () => ({}));
  if (temp_unlimited_config.is_unlimited()) {
    return Math.max(temp_unlimited_config.UNLIMITED_CURRENCY, goodsInteger(wallet[field]));
  }
  return Math.max(0, goodsInteger(wallet[field]));
}

export function spend_wallet(conn, player_id, field, amount) {
  const cost = Math.max(0, goodsInteger(amount));
  const wallet = load_feature_state(conn, player_id, "v600_wallet", () => ({}));
  if (temp_unlimited_config.is_unlimited()) {
    const val = Math.max(temp_unlimited_config.UNLIMITED_CURRENCY, goodsInteger(wallet[field]));
    wallet[field] = val;
    save_feature_state(conn, player_id, "v600_wallet", wallet);
    return [true, { [field]: val }];
  }
  const cur = Math.max(0, goodsInteger(wallet[field]));
  if (cur < cost) return [false, {}];
  const next = cur - cost;
  wallet[field] = next;
  save_feature_state(conn, player_id, "v600_wallet", wallet);
  return [true, { [field]: next }];
}

function inferGoodsCategory(modelIdInt, subType = 0) {
  if (subType === RESOURCETYPE_SUB.eRebornGoods || (modelIdInt >= 27010000 && modelIdInt < 27020000)) return "reborn_goods";
  if (subType === RESOURCETYPE_SUB.eDemonFashionDebris || (modelIdInt >= 15080000 && modelIdInt < 15090000)) return "demon_fashion_debris";
  if (subType === RESOURCETYPE_SUB.ePetDebris || (modelIdInt >= 15070000 && modelIdInt < 15080000)) return "pet_debris";
  if (subType === RESOURCETYPE_SUB.eNewZhenJueDebris || subType === 1505 || (modelIdInt >= 15050000 && modelIdInt < 15070000)) return "zhenjue_debris";
  if (subType === RESOURCETYPE_SUB.eHeroDebris || (modelIdInt >= 15010000 && modelIdInt < 15020000)) return "hero_debris";
  if (subType === RESOURCETYPE_SUB.eEquipmentDebris || (modelIdInt >= 15020000 && modelIdInt < 15030000)) return "equip_debris";
  return "props";
}

export function get_goods_qty(conn, player_id, model_id, category = null) {
  const mid = goodsInteger(model_id);
  if (mid <= 0) return 0;
  if (category) {
    const row = conn
      .execute(
        "SELECT COALESCE(SUM(num), 0) AS total FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
        [player_id, category, mid],
      )
      .fetchone();
    return goodsInteger(row ? (row.total ?? row[0]) : 0);
  }
  const row = conn
    .execute(
      "SELECT COALESCE(SUM(num), 0) AS total FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
      [player_id, mid],
    )
    .fetchone();
  return goodsInteger(row ? (row.total ?? row[0]) : 0);
}

export function spend_goods(conn, player_id, model_id, amount, ctx = null, subType = 0) {
  const mid = goodsInteger(model_id);
  const cost = Math.max(0, goodsInteger(amount));
  if (mid <= 0 || cost <= 0) return [true, {}];
  if (temp_unlimited_config.is_unlimited()) {
    return [true, {}];
  }
  const rows = conn
    .execute(
      "SELECT category, num FROM player_goods WHERE player_id = ? AND goods_model_id = ? ORDER BY num DESC",
      [player_id, mid],
    )
    .fetchall();
  const total = rows.reduce((sum, r) => sum + Math.max(0, goodsInteger(r.num ?? r[1])), 0);
  if (total < cost) return [false, {}];

  let remaining = cost;
  const avatar = {};
  const upsert = ctx?.upsert_player_goods;
  for (const r of rows) {
    if (remaining <= 0) break;
    const cat = String(r.category ?? r[0] ?? inferGoodsCategory(mid, subType));
    const have = Math.max(0, goodsInteger(r.num ?? r[1]));
    const take = Math.min(have, remaining);
    if (take <= 0) continue;
    remaining -= take;
    if (typeof upsert === "function") {
      const updatedList = upsert(conn, player_id, cat, mid, -take);
      if (cat === "reborn_goods") {
        (avatar.RebornGoodsList ??= {})[String(mid)] = updatedList;
      } else if (cat === "demon_fashion_debris") {
        (avatar.DemonFashionDebris ??= {})[String(mid)] = updatedList;
      } else if (cat === "zhenjue_debris" || cat === "fashion_debris") {
        (avatar.GoodsZhenjueDebrisInfo ??= {})[String(mid)] = updatedList;
      } else {
        (avatar.GoodsInfo ??= {})[String(mid)] = updatedList;
      }
    } else {
      const nextNum = have - take;
      if (nextNum <= 0) {
        conn.execute(
          "DELETE FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
          [player_id, cat, mid],
        );
      } else {
        conn.execute(
          "UPDATE player_goods SET num = ? WHERE player_id = ? AND category = ? AND goods_model_id = ?",
          [nextNum, player_id, cat, mid],
        );
      }
    }
  }
  return [true, avatar];
}

export function parse_resource_str(resStr) {
  const out = [];
  if (!resStr || typeof resStr !== "string") return out;
  for (const chunk of resStr.split("||")) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(",").map((p) => p.trim());
    if (parts.length < 3) continue;
    const sub = goodsInteger(parts[0]);
    const modelId = goodsInteger(parts[1]);
    const num = goodsInteger(parts[2]);
    if (sub > 0 && num > 0) out.push({ sub, modelId, num });
  }
  return out;
}

export function parse_resource_str_to_reward(resStr, mult = 1) {
  const reward = {};
  const scale = Math.min(MAX_SAFE_GRANT_NUM, Math.max(1, goodsInteger(mult)));
  for (const entry of parse_resource_str(resStr)) {
    const num = safeMulCap(entry.num, scale, MAX_SAFE_GRANT_NUM);
    if (num <= 0) continue;
    const sub = entry.sub;
    const mid = entry.modelId;
    if (ATTR_COLUMNS.has(sub) || FEATURE_ATTR_SUB_MAP.has(sub) || sub === 1101) {
      (reward.PlayerAttr ??= []).push({ ResourceTypeSub: sub, ModelId: 0, Num: num, Count: num });
    } else if (sub === RESOURCETYPE_SUB.eChip || (mid >= 28010000 && mid < 28020000)) {
      (reward.Chip ??= []).push({ ResourceTypeSub: RESOURCETYPE_SUB.eChip, ChipModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if (sub === RESOURCETYPE_SUB.eDemonFashion || (mid >= 29010000 && mid < 29020000)) {
      (reward.DemonFashion ??= []).push({ ResourceTypeSub: RESOURCETYPE_SUB.eDemonFashion, ModelId: mid, Num: num, Count: num });
    } else if (sub === RESOURCETYPE_SUB.eGodIndiaBig || (mid >= 30000000 && mid < 30010000)) {
      (reward.GodindiaBig ??= []).push({ ResourceTypeSub: RESOURCETYPE_SUB.eGodIndiaBig, ModelId: mid, Num: num, Count: num });
    } else if (sub === RESOURCETYPE_SUB.eGodIndiaSmall || (mid >= 30010000 && mid < 30020000)) {
      (reward.GodindiaSmall ??= []).push({ ResourceTypeSub: RESOURCETYPE_SUB.eGodIndiaSmall, ModelId: mid, Num: num, Count: num });
    } else if (sub === RESOURCETYPE_SUB.ePet || (mid >= 24010000 && mid < 24020000)) {
      (reward.Pet ??= []).push({ ResourceTypeSub: RESOURCETYPE_SUB.ePet, ModelId: mid, Num: num, Count: num });
    } else if (sub === RESOURCETYPE_SUB.eRebornGoods || (mid >= 27010000 && mid < 27020000)) {
      (reward.RebornGoods ??= []).push({ ResourceTypeSub: RESOURCETYPE_SUB.eRebornGoods, RebornGoodsModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if (sub === 1201 || (mid >= 12010000 && mid < 12020000)) {
      (reward.Hero ??= []).push({ ResourceTypeSub: 1201, HeroModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if ((sub >= 1301 && sub <= 1304) || (mid >= 13010000 && mid < 13050000)) {
      (reward.Equip ??= []).push({ ResourceTypeSub: sub, EquipModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if ((sub >= 1401 && sub <= 1402) || (mid >= 14010000 && mid < 14030000)) {
      (reward.Treasure ??= []).push({ ResourceTypeSub: sub, TreasureModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if (sub === 1801 || (mid >= 18010000 && mid < 18020000)) {
      (reward.Zhenjue ??= []).push({ ResourceTypeSub: 1801, ZhenjueModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if (sub === 1901 || (mid >= 19010000 && mid < 19020000)) {
      (reward.Fashion ??= []).push({ ResourceTypeSub: 1901, FashionModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if (sub === 2000 || (mid >= 20000000 && mid < 20010000)) {
      (reward.Gem ??= []).push({ ResourceTypeSub: 2000, GemModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if (sub === 2502 || (mid >= 25020000 && mid < 25030000)) {
      (reward.WarfarespiritInfo ??= []).push({ ResourceTypeSub: 2502, WarfarespiritModelId: mid, ModelId: mid, Num: num, Count: num });
    } else if (mid > 0) {
      (reward.Goods ??= []).push({ ResourceTypeSub: sub, GoodsModelId: mid, ModelId: mid, Num: num, Count: num });
    }
  }
  return reward;
}

const RESOURCE_ERR_LABELS = {
  gold: "Vàng",
  diamond: "Kim Cương",
  pvp_coin: "Xu Đấu Trường",
  hero_coin: "Hồn Tướng",
  credit: "Cống Hiến Bang",
  vit: "Thể Lực",
  sta: "Tinh Lực",
  PetCoin: "Xu Sủng Vật",
  PetEXP: "Kinh Nghiệm Sủng Vật",
  GodDomainGlory: "Vinh Dự Thần Vực",
  RebornCoin: "Xu Chuyển Sinh",
};

export function spend_resource_str(conn, player_id, resStr, ctx = null, mult = 1) {
  const entries = parse_resource_str(resStr);
  if (entries.length === 0) return [true, {}, ""];
  if (temp_unlimited_config.is_unlimited()) {
    return [true, {}, ""];
  }
  const scale = Math.max(1, goodsInteger(mult));
  if (scale > MAX_SAFE_GRANT_NUM) {
    return [false, {}, "Số lượng giao dịch vượt quá giới hạn an toàn"];
  }

  // Pass 1: validate ALL balances before deducting anything (atomic all-or-nothing)
  const pRow = conn.execute("SELECT * FROM players WHERE player_id = ?", [player_id]).fetchone();
  const wallet = load_feature_state(conn, player_id, "v600_wallet", () => ({}));
  const needCol = new Map();
  const needWallet = new Map();
  const needGoods = new Map();

  for (const e of entries) {
    const qty = safeExactMul(e.num, scale);
    if (qty > MAX_SAFE_GRANT_NUM) {
      return [false, {}, "Số lượng giao dịch vượt quá giới hạn an toàn"];
    }
    const col = ATTR_COLUMNS.get(e.sub);
    if (col && Object.hasOwn(CURRENCY_AVATAR_KEYS, col)) {
      const prev = needCol.get(col) || 0;
      if (qty > MAX_SAFE_GRANT_NUM - prev) {
        return [false, {}, "Số lượng giao dịch vượt quá giới hạn an toàn"];
      }
      needCol.set(col, prev + qty);
      continue;
    }
    const wKey = FEATURE_ATTR_SUB_MAP.get(e.sub);
    if (wKey) {
      const prev = needWallet.get(wKey) || 0;
      if (qty > MAX_SAFE_GRANT_NUM - prev) {
        return [false, {}, "Số lượng giao dịch vượt quá giới hạn an toàn"];
      }
      needWallet.set(wKey, prev + qty);
      continue;
    }
    if (e.modelId > 0) {
      const prev = needGoods.get(e.modelId) || { qty: 0, sub: e.sub };
      if (qty > MAX_SAFE_GRANT_NUM - prev.qty) {
        return [false, {}, "Số lượng giao dịch vượt quá giới hạn an toàn"];
      }
      prev.qty += qty;
      needGoods.set(e.modelId, prev);
    }
  }

  for (const [col, qty] of needCol.entries()) {
    const have = goodsInteger(pRow ? pRow[col] : 0);
    if (have < qty) {
      return [false, {}, `Không đủ ${RESOURCE_ERR_LABELS[col] || col}`];
    }
  }
  for (const [wKey, qty] of needWallet.entries()) {
    const have = Math.max(0, goodsInteger(wallet[wKey]));
    if (have < qty) {
      return [false, {}, `Không đủ ${RESOURCE_ERR_LABELS[wKey] || wKey}`];
    }
  }
  for (const [mid, info] of needGoods.entries()) {
    const have = get_goods_qty(conn, player_id, mid);
    if (have < info.qty) {
      return [false, {}, `Không đủ nguyên liệu (${mid})`];
    }
  }

  // Pass 2: deduct everything and collect avatar diff
  const avatar = {};
  for (const [col, qty] of needCol.entries()) {
    const [okSpend, av] = spend_currency(conn, player_id, col, qty);
    if (!okSpend) return [false, {}, `Không đủ ${RESOURCE_ERR_LABELS[col] || col}`];
    Object.assign(avatar, av);
  }
  for (const [wKey, qty] of needWallet.entries()) {
    const [okSpend, av] = spend_wallet(conn, player_id, wKey, qty);
    if (!okSpend) return [false, {}, `Không đủ ${RESOURCE_ERR_LABELS[wKey] || wKey}`];
    Object.assign(avatar, av);
  }
  for (const [mid, info] of needGoods.entries()) {
    const [okSpend, av] = spend_goods(conn, player_id, mid, info.qty, ctx, info.sub);
    if (!okSpend) return [false, {}, `Không đủ nguyên liệu (${mid})`];
    if (av.GoodsInfo) {
      avatar.GoodsInfo = { ...(avatar.GoodsInfo || {}), ...av.GoodsInfo };
    }
    if (av.RebornGoodsList) {
      avatar.RebornGoodsList = { ...(avatar.RebornGoodsList || {}), ...av.RebornGoodsList };
    }
    if (av.DemonFashionDebris) {
      avatar.DemonFashionDebris = { ...(avatar.DemonFashionDebris || {}), ...av.DemonFashionDebris };
    }
    if (av.GoodsZhenjueDebrisInfo) {
      avatar.GoodsZhenjueDebrisInfo = { ...(avatar.GoodsZhenjueDebrisInfo || {}), ...av.GoodsZhenjueDebrisInfo };
    }
  }
  return [true, avatar, ""];
}

function goodsInteger(value) {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "string") {
    const text = value.trim();
    if (!/^[+-]?\d(?:_?\d)*$/.test(text)) {
      return 0;
    }
    value = Number(text.replace(/_/g, ""));
  } else if (typeof value === "boolean") {
    value = Number(value);
  }
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.trunc(value);
}

const MAX_SAFE_GRANT_NUM = 9000000000000000; // 9e15 (safe up to 10^15 without IEEE-754 overflow)
export const MAX_ENTITIES_PER_KIND = 500; // Total non-stackable entity rows per kind per RPC (supports opening 100-500 hero/equip boxes at once)

function safeExactMul(a, b) {
  const x = Math.max(0, goodsInteger(a));
  const y = Math.max(0, goodsInteger(b));
  if (x === 0 || y === 0) return 0;
  if (x > MAX_SAFE_GRANT_NUM || y > MAX_SAFE_GRANT_NUM) return MAX_SAFE_GRANT_NUM + 1;
  const prod = BigInt(x) * BigInt(y);
  return prod > BigInt(MAX_SAFE_GRANT_NUM) ? MAX_SAFE_GRANT_NUM + 1 : Number(prod);
}

function safeMulCap(a, b, cap = MAX_SAFE_GRANT_NUM) {
  const x = Math.max(0, goodsInteger(a));
  const y = Math.max(0, goodsInteger(b));
  if (x === 0 || y === 0) return 0;
  if (x >= cap || y >= cap) return cap;
  const prod = BigInt(x) * BigInt(y);
  return prod >= BigInt(cap) ? cap : Number(prod);
}

function safeAddCap(a, b, cap = MAX_SAFE_GRANT_NUM) {
  const x = Math.max(0, goodsInteger(a));
  const y = Math.max(0, goodsInteger(b));
  if (x >= cap || y >= cap) return cap;
  return x >= cap - y ? cap : x + y;
}

// All 4 EXP Treasures (maxLV == 0 in TreasureModel.json): condensed O(1) into 1 stacked row per modelId
export const EXP_TREASURE_BASE_EXP = Object.freeze({
  14010803: 10000, // Sách Bạc EXP
  14011304: 40000, // Sách Vàng EXP
  14020803: 10000, // Ngựa Bạc EXP
  14021304: 40000, // Ngựa Vàng EXP
});

export function isExpTreasureModel(modelId) {
  const mid = goodsInteger(modelId);
  return Object.prototype.hasOwnProperty.call(EXP_TREASURE_BASE_EXP, mid);
}

export const BAG_BASE_SIZES = Object.freeze({
  1: 40,  // VP (Props)
  2: 200, // Mảnh Tướng
  3: 200, // Mảnh Trang Bị
  4: 500, // Trang Bị & Bảo Vật
  5: 500, // Tướng
  6: 200, // Ngọc / Đá
  7: 100, // Yêu Hồn / Trận Quyết
  8: 100, // Mảnh Yêu Hồn
  9: 200, // Sủng Vật
  12: 500, // Linh Châu (Warfarespirit)
});

const BAG_DISPLAY_NAMES = Object.freeze({
  4: "Trang Bị & Bảo Vật",
  5: "Tướng",
  6: "Ngọc",
  7: "Yêu Hồn",
  9: "Sủng Vật",
  12: "Linh Châu",
});

export function get_player_bag_limit(conn, player_id, bagModelId) {
  if (temp_unlimited_config.is_unlimited()) {
    return temp_unlimited_config.UNLIMITED_BAG_SIZE;
  }
  const bid = goodsInteger(bagModelId);
  const baseSize = BAG_BASE_SIZES[bid] ?? 200;
  let expandNum = 0;
  try {
    const bagState = load_feature_state(conn, player_id, "bag", () => ({}));
    const rawExp = bagState?.Expands?.[String(bid)] ?? bagState?.Expands?.[bid] ?? 0;
    expandNum = Math.max(0, goodsInteger(rawExp));
  } catch {
    expandNum = 0;
  }
  return safeAddCap(baseSize, safeMulCap(expandNum, 5));
}

/**
 * Checks whether player's non-stackable bags have enough capacity for reward_groups.
 * - When Unlimited Mode is ON: bags are infinite -> always returns { ok: true }.
 * - When Unlimited Mode is OFF: checks Equip/Treasure (4), Hero (5), Gem (6), Zhenjue (7), Pet (9), Warfarespirit (12)
 *   and rejects BEFORE claiming/consuming so the player never loses items.
 */
export function check_bag_capacity_for_rewards(conn, player_id, reward_groups) {
  if (temp_unlimited_config.is_unlimited()) {
    return { ok: true, error: "" };
  }
  if (!Array.isArray(reward_groups) || reward_groups.length === 0) {
    return { ok: true, error: "" };
  }

  const incomingByBag = new Map();
  const addIncoming = (bagId, count) => {
    if (count <= 0) return;
    const prev = incomingByBag.get(bagId) || 0;
    incomingByBag.set(bagId, safeAddCap(prev, count, MAX_SAFE_GRANT_NUM));
  };

  for (const group of reward_groups) {
    if (!group || typeof group !== "object") continue;
    for (const [kind, entries] of Object.entries(group)) {
      let fixedBagId = 0;
      if (kind === "Equip" || kind === "Treasure") fixedBagId = 4;
      else if (kind === "Hero") fixedBagId = 5;
      else if (kind === "Gem") fixedBagId = 6;
      else if (kind === "Zhenjue") fixedBagId = 7;
      else if (kind === "Pet") fixedBagId = 9;
      else if (kind === "WarfarespiritInfo" || kind === "WarfareSpirit") fixedBagId = 12;
      else if (kind !== "Goods") continue;

      const list = Array.isArray(entries) ? entries : (entries && typeof entries === "object" ? [entries] : []);
      for (const entry of list) {
        if (!entry || typeof entry !== "object") continue;
        let bagId = fixedBagId;
        if (kind === "Goods") {
          const rts = goodsInteger(entry.ResourceTypeSub);
          const mid = goodsInteger(entry.GoodsModelId ?? entry.ModelId);
          if (rts === 2000 || (mid >= 20000000 && mid < 20010000)) bagId = 6;
          else if (rts === 2502 || (mid >= 25020000 && mid < 25030000)) bagId = 12;
          else continue;
        }
        const rawNum = Number(entry.Num ?? entry.Count ?? 1);
        if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
        if (kind === "Treasure" && isExpTreasureModel(entry.TreasureModelId ?? entry.ModelId)) {
          addIncoming(bagId, 1);
        } else {
          addIncoming(bagId, Math.min(MAX_SAFE_GRANT_NUM, Math.trunc(rawNum)));
        }
      }
    }
  }

  if (incomingByBag.size === 0) {
    return { ok: true, error: "" };
  }

  for (const [bagId, incoming] of incomingByBag.entries()) {
    const limit = get_player_bag_limit(conn, player_id, bagId);
    let used = 0;
    if (bagId === 4) {
      const eqRow = conn.execute("SELECT COUNT(*) AS cnt FROM player_equips WHERE player_id = ?", [player_id]).fetchone();
      const trRow = conn.execute("SELECT COUNT(*) AS cnt FROM player_treasures WHERE player_id = ?", [player_id]).fetchone();
      used = Math.max(0, goodsInteger(eqRow?.cnt ?? eqRow?.[0])) + Math.max(0, goodsInteger(trRow?.cnt ?? trRow?.[0]));
    } else if (bagId === 5) {
      const hRow = conn.execute("SELECT COUNT(*) AS cnt FROM player_heroes WHERE player_id = ?", [player_id]).fetchone();
      used = Math.max(0, goodsInteger(hRow?.cnt ?? hRow?.[0]));
    } else if (bagId === 6) {
      const st = load_feature_state(conn, player_id, "gems", () => ({ GemInfo: [] }));
      used = Array.isArray(st?.GemInfo) ? st.GemInfo.length : 0;
    } else if (bagId === 7) {
      const st = load_feature_state(conn, player_id, "v600_zhenjue", () => ({ Items: [] }));
      used = Array.isArray(st?.Items) ? st.Items.length : 0;
    } else if (bagId === 9) {
      const st = load_feature_state(conn, player_id, "pet", () => ({ Pets: [] }));
      used = Array.isArray(st?.Pets) ? st.Pets.length : 0;
    } else if (bagId === 12) {
      const st = load_feature_state(conn, player_id, "warfarespirit", () => ({ Items: [] }));
      used = Array.isArray(st?.Items) ? st.Items.length : 0;
    }

    if (used + incoming > limit) {
      const free = Math.max(0, limit - used);
      const bagName = BAG_DISPLAY_NAMES[bagId] || "đồ";
      return {
        ok: false,
        bagModelId: bagId,
        used,
        limit,
        incoming,
        free,
        error: `Túi ${bagName} không đủ chỗ chứa (cần ${incoming.toLocaleString("en-US")} ô, còn trống ${free}/${limit} ô). Vui lòng dọn túi hoặc mở rộng trước khi nhận!`,
      };
    }
  }

  return { ok: true, error: "" };
}

export function hydrateGemObject(modelId, id = null) {
  const mid = goodsInteger(modelId) || 20001001;
  const gemType = ((Math.floor(mid / 1000) % 10) + 10) % 10 || 1;
  const lv = ((mid % 100) + 100) % 100 || 1;
  return {
    Id: id ? String(id) : nextNumericEntityId("5"),
    ModelId: mid,
    Lv: lv,
    Limit: gemType,
    GemType: gemType,
  };
}

export function hydrateWarfarespiritObject(modelId, entry = null, id = null) {
  const mid = goodsInteger(modelId ?? entry?.WarfarespiritModelId ?? entry?.ModelId) || 25020001;
  const lv = Math.max(0, goodsInteger(entry?.Lv ?? 0));
  const expVal = Math.max(0, goodsInteger(entry?.Exp ?? entry?.EXP ?? 0));
  return {
    Id: id ? String(id) : nextNumericEntityId("8"),
    WarfarespiritModelId: mid,
    ModelId: mid,
    Lv: lv,
    Exp: expVal,
    EXP: expVal,
  };
}

const NON_STACKABLE_ENTITY_KINDS = new Set([
  "Hero",
  "Equip",
  "Treasure",
  "Pet",
  "Gem",
  "WarfareSpirit",
  "WarfarespiritInfo",
  "Zhenjue",
  "Chip",
  "GodindiaBig",
  "GodindiaSmall",
]);

export function maxNonStackableEntitiesInReward(reward) {
  if (!reward || typeof reward !== "object") return 0;
  const totalsByKind = new Map();
  const addKindTotal = (k, amount) => {
    totalsByKind.set(k, safeAddCap(totalsByKind.get(k) || 0, amount, MAX_SAFE_GRANT_NUM));
  };
  for (const [kind, entries] of Object.entries(reward)) {
    const isEntityKind = NON_STACKABLE_ENTITY_KINDS.has(kind);
    if (!isEntityKind && kind !== "Goods") continue;
    const list = Array.isArray(entries) ? entries : (entries && typeof entries === "object" ? [entries] : []);
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      let canonicalKind = kind;
      if (kind === "Goods") {
        const rts = goodsInteger(entry.ResourceTypeSub);
        const mid = goodsInteger(entry.GoodsModelId ?? entry.ModelId);
        if (rts === 2000 || (mid >= 20000000 && mid < 20010000)) canonicalKind = "Gem";
        else if (rts === 2502 || (mid >= 25020000 && mid < 25030000)) canonicalKind = "WarfareSpirit";
        else continue;
      } else if (kind === "WarfarespiritInfo") {
        canonicalKind = "WarfareSpirit";
      }
      if (canonicalKind === "Treasure" && isExpTreasureModel(entry?.TreasureModelId ?? entry?.ModelId)) {
        // EXP Treasures condense O(1) into 1 stacked row per modelId, so they do not hit the 500-row cap
        continue;
      }
      const raw = Number(entry?.Num ?? entry?.Count ?? 1);
      if (Number.isFinite(raw) && raw > 0) {
        addKindTotal(canonicalKind, Math.min(MAX_SAFE_GRANT_NUM, Math.trunc(raw)));
      }
    }
  }
  let maxKindCount = 0;
  for (const v of totalsByKind.values()) {
    if (v > maxKindCount) maxKindCount = v;
  }
  return maxKindCount;
}

export function grant_reward_list(conn, player_id, reward_groups, ctx) {
  const avatar = {};
  // Batch feature-state cache so granting 20+ items only parses & writes each JSON state ONCE
  const stateCache = new Map();
  const dirtyStates = new Set();
  const kindEntityBudget = new Map();
  let fashionModelSet = null;

  const allocEntityCount = (kindKey, requestedNum, entriesLen, perEntryCap = MAX_ENTITIES_PER_KIND, totalKindRequested = 0) => {
    const used = kindEntityBudget.get(kindKey) || 0;
    const remaining = Math.max(0, MAX_ENTITIES_PER_KIND - used);
    if (remaining <= 0) return 0;
    const needFairShare = entriesLen > 1 && totalKindRequested > remaining;
    const fairShare = needFairShare ? Math.max(1, Math.floor(remaining / entriesLen)) : perEntryCap;
    const granted = Math.min(requestedNum, perEntryCap, fairShare, remaining);
    kindEntityBudget.set(kindKey, used + granted);
    return granted;
  };

  const getCachedState = (key, factory) => {
    if (!stateCache.has(key)) {
      stateCache.set(key, load_feature_state(conn, player_id, key, factory));
    }
    return stateCache.get(key);
  };
  const markDirty = (key) => dirtyStates.add(key);

  for (const group of reward_groups) {
    if (!group || typeof group !== "object") continue;
    for (const [kind, entries] of Object.entries(group)) {
      if (!REWARD_KINDS.has(kind)) continue;
      const rewardEntries = entries !== null && typeof entries === "object" && !Array.isArray(entries)
        ? [entries]
        : entries;
      if (!Array.isArray(rewardEntries)) continue;
      let totalKindRequested = 0;
      for (const e of rewardEntries) {
        const rn = Number(e?.Num ?? e?.Count ?? 1);
        if (Number.isFinite(rn) && rn > 0) {
          totalKindRequested = safeAddCap(totalKindRequested, Math.min(MAX_SAFE_GRANT_NUM, Math.trunc(rn)));
        }
      }

      for (const entry of rewardEntries) {
        const rawNum = Number(entry.Num ?? entry.Count ?? 1);
        if (!Number.isFinite(rawNum) || rawNum <= 0) continue;
        const num = Math.min(MAX_SAFE_GRANT_NUM, Math.trunc(rawNum));

        switch (kind) {
          case "PlayerAttr": {
            const resourceType = entry.ResourceTypeSub;
            if (resourceType === 1101) {
              Object.assign(avatar, ctx.check_level_up(conn, player_id, num) ?? {});
              break;
            }

            const column = ATTR_COLUMNS.get(resourceType);
            if (column === undefined) {
              const featAttrKey = FEATURE_ATTR_SUB_MAP.get(resourceType);
              if (featAttrKey) {
                const wallet = getCachedState("v600_wallet", () => ({}));
                const curVal = temp_unlimited_config.is_unlimited()
                  ? Math.max(temp_unlimited_config.UNLIMITED_CURRENCY, goodsInteger(wallet[featAttrKey]))
                  : goodsInteger(wallet[featAttrKey]);
                const nextVal = Math.min(MAX_SAFE_GRANT_NUM, Math.max(0, curVal + num));
                wallet[featAttrKey] = nextVal;
                markDirty("v600_wallet");
                avatar[featAttrKey] = nextVal;
              }
              break;
            }

            const rows = conn.execute(
              `
              UPDATE players
              SET ${column} = MIN(${MAX_SAFE_GRANT_NUM}, ${column} + ?)
              WHERE player_id = ?
              RETURNING ${column}
              `,
              [num, player_id],
            ).fetchall();
            if (rows.length > 0) {
              const keys = ATTR_AVATAR_KEYS[column];
              const val = rows[0][0];
              Object.assign(avatar, Object.fromEntries(keys.map((k) => [k, val])));
            }
            break;
          }

          case "TreasureDebris": {
            const modelIdInt = goodsInteger(entry.TreasureDebrisModelId ?? entry.GoodsModelId ?? entry.ModelId);
            if (modelIdInt <= 0) break;
            bot_players_engine.grant_treasure_debris(conn, player_id, modelIdInt, num);
            Object.assign(
              (avatar.TreasureDebrisInfo ??= {}),
              bot_players_engine.get_treasure_debris_avatar_map(conn, player_id, [modelIdInt]),
            );
            break;
          }

          case "RebornGoods": {
            const modelIdInt = goodsInteger(entry.RebornGoodsModelId ?? entry.ModelId ?? entry.GoodsModelId);
            if (modelIdInt <= 0) break;
            const updatedList = ctx.upsert_player_goods(conn, player_id, "reborn_goods", modelIdInt, num);
            const mapped = (Array.isArray(updatedList) ? updatedList : []).map((row) => ({
              ...row,
              ModelId: modelIdInt,
              GoodsModelId: modelIdInt,
            }));
            const rbMap = (avatar.RebornGoodsList ??= {});
            rbMap[String(modelIdInt)] = mapped;
            break;
          }

          case "Goods": {
            const modelId = entry.GoodsModelId ?? entry.ModelId ?? null;
            const resourceType = goodsInteger(entry.ResourceTypeSub);
            const modelIdInt = goodsInteger(modelId);

            if (
              resourceType === 2000 ||
              (modelIdInt >= 20000000 && modelIdInt < 20010000)
            ) {
              const gemsState = getCachedState("gems", () => ({ GemInfo: [] }));
              if (!Array.isArray(gemsState.GemInfo)) gemsState.GemInfo = [];
              const safeNum = allocEntityCount("Gem", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
              for (let index = 0; index < safeNum; index += 1) {
                const gemObj = hydrateGemObject(modelIdInt);
                gemsState.GemInfo.push(gemObj);
                (avatar.GemInfo ??= []).push(gemObj);
              }
              markDirty("gems");
            } else if (
              resourceType === 2502 ||
              (modelIdInt >= 25020000 && modelIdInt < 25030000)
            ) {
              const wsState = getCachedState("warfarespirit", () => ({ Items: [] }));
              if (!Array.isArray(wsState.Items)) wsState.Items = [];
              const safeNum = allocEntityCount("WarfareSpirit", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
              for (let index = 0; index < safeNum; index += 1) {
                const wsObj = hydrateWarfarespiritObject(modelIdInt, entry);
                wsState.Items.push(wsObj);
                (avatar.WarfarespiritInfo ??= []).push(wsObj);
              }
              markDirty("warfarespirit");
            } else if (
              resourceType === 1503 ||
              resourceType === 1504 ||
              (modelIdInt >= 15030000 && modelIdInt < 15050000)
            ) {
              bot_players_engine.grant_treasure_debris(conn, player_id, modelIdInt, num);
              Object.assign(
                (avatar.TreasureDebrisInfo ??= {}),
                bot_players_engine.get_treasure_debris_avatar_map(conn, player_id, [modelIdInt]),
              );
            } else if (
              resourceType === RESOURCETYPE_SUB.eRebornGoods ||
              (modelIdInt >= 27010000 && modelIdInt < 27020000)
            ) {
              const updatedList = ctx.upsert_player_goods(conn, player_id, "reborn_goods", modelIdInt, num);
              const mapped = (Array.isArray(updatedList) ? updatedList : []).map((row) => ({
                ...row,
                ModelId: modelIdInt,
                GoodsModelId: modelIdInt,
              }));
              const rbMap = (avatar.RebornGoodsList ??= {});
              rbMap[String(modelIdInt)] = mapped;
            } else if (
              resourceType === RESOURCETYPE_SUB.eDemonFashionDebris ||
              (modelIdInt >= 15080000 && modelIdInt < 15090000)
            ) {
              const updatedList = ctx.upsert_player_goods(conn, player_id, "demon_fashion_debris", modelIdInt, num);
              const dfMap = (avatar.DemonFashionDebris ??= {});
              dfMap[String(modelIdInt)] = updatedList;
            } else if (
              resourceType === 1505 ||
              resourceType === RESOURCETYPE_SUB.eNewZhenJueDebris ||
              (modelIdInt >= 15050000 && modelIdInt < 15070000)
            ) {
              const updatedList = ctx.upsert_player_goods(conn, player_id, "zhenjue_debris", modelIdInt, num);
              const zjMap = (avatar.GoodsZhenjueDebrisInfo ??= {});
              zjMap[String(modelIdInt)] = updatedList;
            } else {
              let category = "props";
              if (resourceType === RESOURCETYPE_SUB.eHeroDebris || (modelIdInt >= 15010000 && modelIdInt < 15020000)) {
                category = "hero_debris";
              } else if (resourceType === RESOURCETYPE_SUB.eEquipmentDebris || (modelIdInt >= 15020000 && modelIdInt < 15030000)) {
                category = "equip_debris";
              } else if (resourceType === RESOURCETYPE_SUB.ePetDebris || (modelIdInt >= 15070000 && modelIdInt < 15080000)) {
                category = "pet_debris";
              }
              const updatedList = ctx.upsert_player_goods(conn, player_id, category, modelId, num);
              const goodsKey = modelId === null ? "None" : String(modelId);
              const goodsInfo = (avatar.GoodsInfo ??= {});
              Object.defineProperty(goodsInfo, goodsKey, {
                value: updatedList,
                enumerable: true,
                configurable: true,
                writable: true,
              });
              if (category === "pet_debris") {
                const petDebrisMap = (avatar.GoodsPetDebrisInfo ??= {});
                Object.defineProperty(petDebrisMap, goodsKey, {
                  value: updatedList,
                  enumerable: true,
                  configurable: true,
                  writable: true,
                });
              }
            }
            break;
          }

          case "Equip": {
            const modelId = entry.EquipModelId ?? entry.ModelId ?? null;
            const safeNum = allocEntityCount("Equip", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
            for (let index = 0; index < safeNum; index += 1) {
              const itemId = nextSeqId(conn, "equip");
              conn.execute(
                `
                INSERT INTO player_equips (
                    id, player_id, equip_model_id, lv, step,
                    gold, ap_extra, hp_extra, def_extra
                )
                VALUES (?, ?, ?, 0, 0, 0, 0, 0, 0)
                `,
                [itemId, player_id, modelId],
              );
              (avatar.EquipInfo ??= []).push({
                Id: itemId,
                EquipModelId: modelId,
                Lv: 0,
                Step: 0,
                Gold: 0,
                APExtra: 0,
                HPExtra: 0,
                DEFExtra: 0,
              });
            }
            break;
          }

          case "Treasure": {
            const modelId = entry.TreasureModelId ?? entry.ModelId ?? null;
            const mid = goodsInteger(modelId);
            if (isExpTreasureModel(mid)) {
              const baseExp = EXP_TREASURE_BASE_EXP[mid];
              const addedExp = safeMulCap(num, baseExp, MAX_SAFE_GRANT_NUM);
              const existingRow = conn.execute(
                "SELECT id, exp FROM player_treasures WHERE player_id = ? AND treasure_model_id = ? ORDER BY exp DESC LIMIT 1",
                [player_id, mid],
              ).fetchone();
              const trList = (avatar.TreasureInfo ??= []);
              if (existingRow) {
                const existingId = String(existingRow.id ?? existingRow[0]);
                const existingExp = Math.max(0, goodsInteger(existingRow.exp ?? existingRow[1]));
                const newExp = Math.min(MAX_SAFE_GRANT_NUM, existingExp + addedExp);
                conn.execute(
                  "UPDATE player_treasures SET exp = ? WHERE id = ? AND player_id = ?",
                  [newExp, existingId, player_id],
                );
                const updatedObj = {
                  Id: existingId,
                  TreasureModelId: mid,
                  Lv: 0,
                  Step: 0,
                  EXP: newExp,
                };
                const prevIdx = trList.findIndex((t) => t && String(t.Id) === existingId);
                if (prevIdx >= 0) {
                  trList[prevIdx] = updatedObj;
                } else {
                  trList.push(updatedObj);
                }
              } else {
                const itemId = nextSeqId(conn, "treasure");
                const initExp = Math.max(0, Math.min(MAX_SAFE_GRANT_NUM, addedExp - baseExp));
                conn.execute(
                  `
                  INSERT INTO player_treasures (
                      id, player_id, treasure_model_id, lv, step, exp
                  )
                  VALUES (?, ?, ?, 0, 0, ?)
                  `,
                  [itemId, player_id, mid, initExp],
                );
                trList.push({
                  Id: itemId,
                  TreasureModelId: mid,
                  Lv: 0,
                  Step: 0,
                  EXP: initExp,
                });
              }
              break;
            }
            const safeNum = allocEntityCount("Treasure", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
            for (let index = 0; index < safeNum; index += 1) {
              const itemId = nextSeqId(conn, "treasure");
              conn.execute(
                `
                INSERT INTO player_treasures (
                    id, player_id, treasure_model_id, lv, step, exp
                )
                VALUES (?, ?, ?, 0, 0, 0)
                `,
                [itemId, player_id, modelId],
              );
              (avatar.TreasureInfo ??= []).push({
                Id: itemId,
                TreasureModelId: modelId,
                Lv: 0,
                Step: 0,
                EXP: 0,
              });
            }
            break;
          }

          case "Hero": {
            const modelId = entry.HeroModelId ?? entry.ModelId ?? null;
            const safeNum = allocEntityCount("Hero", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
            for (let index = 0; index < safeNum; index += 1) {
              const hero = ctx.make_hero_row(conn.cursor(), player_id, modelId, 1, 0);
              (avatar.HeroInfo ??= []).push(hero);
            }
            break;
          }

          case "Pet": {
            const modelId = goodsInteger(entry.ModelId ?? entry.PetModelId ?? 24010101) || 24010101;
            const petState = getCachedState("pet", () => ({
              Pets: [],
              PetFormationInfo: { FormationStr: "1,2,3,4,5,6" },
              MigratedToPet2: true,
            }));
            if (!Array.isArray(petState.Pets)) petState.Pets = [];
            const safeNum = allocEntityCount("Pet", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
            for (let index = 0; index < safeNum; index += 1) {
              const petObj = {
                Id: (safeNum === 1 && entry.Id) ? entry.Id : nextNumericEntityId("6"),
                ModelId: modelId,
                Lv: Math.max(1, goodsInteger(entry.Lv ?? 1)),
                Layer: goodsInteger(entry.Layer ?? 0),
                CanUseTalNum: goodsInteger(entry.CanUseTalNum ?? 0),
                TotalNum: goodsInteger(entry.TotalNum ?? 0),
                BuffId: goodsInteger(entry.BuffId ?? 0),
                TalentInfoList: Array.isArray(entry.TalentInfoList) ? entry.TalentInfoList : [],
              };
              petState.Pets.push(petObj);
              (avatar.AddPet ??= []).push(petObj);
            }
            markDirty("pet");
            break;
          }

          case "Gem": {
            const modelId = goodsInteger(entry.ModelId ?? entry.GemModelId ?? 20001001) || 20001001;
            const gemsState = getCachedState("gems", () => ({ GemInfo: [] }));
            if (!Array.isArray(gemsState.GemInfo)) gemsState.GemInfo = [];
            const safeNum = allocEntityCount("Gem", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
            for (let index = 0; index < safeNum; index += 1) {
              const gemObj = hydrateGemObject(modelId);
              gemsState.GemInfo.push(gemObj);
              (avatar.GemInfo ??= []).push(gemObj);
            }
            markDirty("gems");
            break;
          }

          case "WarfarespiritInfo":
          case "WarfareSpirit": {
            const modelId = goodsInteger(entry.WarfarespiritModelId ?? entry.ModelId ?? 25020001) || 25020001;
            const wsState = getCachedState("warfarespirit", () => ({ Items: [] }));
            if (!Array.isArray(wsState.Items)) wsState.Items = [];
            const safeNum = allocEntityCount("WarfareSpirit", num, rewardEntries.length, MAX_ENTITIES_PER_KIND, totalKindRequested);
            for (let index = 0; index < safeNum; index += 1) {
              const wsObj = hydrateWarfarespiritObject(modelId, entry);
              wsState.Items.push(wsObj);
              (avatar.WarfarespiritInfo ??= []).push(wsObj);
            }
            markDirty("warfarespirit");
            break;
          }

          case "Zhenjue": {
            const modelId = goodsInteger(entry.ModelId ?? entry.ZhenjueModelId ?? 18010101) || 18010101;
            const zjState = getCachedState("v600_zhenjue", () => ({ Items: [] }));
            if (!Array.isArray(zjState.Items)) zjState.Items = [];
            const maxPerEntry = rewardEntries.length > 5 ? 6 : 25;
            const safeNum = allocEntityCount("Zhenjue", num, rewardEntries.length, maxPerEntry, totalKindRequested);
            for (let index = 0; index < safeNum; index += 1) {
              const zjObj = {
                Id: (safeNum === 1 && entry.Id) ? entry.Id : nextNumericEntityId("7"),
                ModelId: modelId,
                Step: goodsInteger(entry.Step ?? 0),
                UpAttrRecord: goodsInteger(entry.UpAttrRecord ?? 0),
                UpAttrData: entry.UpAttrData || {},
                UpAttrDataTemp: entry.UpAttrDataTemp || {},
              };
              zjState.Items.push(zjObj);
              (avatar.ZhenjueInfo ??= []).push(zjObj);
            }
            markDirty("v600_zhenjue");
            break;
          }

          case "Fashion": {
            const modelId = goodsInteger(entry.ModelId ?? entry.FashionModelId ?? 19010001) || 19010001;
            const fState = getCachedState("fashion", () => ({ FashionInfo: [] }));
            if (!Array.isArray(fState.FashionInfo)) fState.FashionInfo = [];
            if (!fashionModelSet) {
              fashionModelSet = new Set(fState.FashionInfo.map((f) => goodsInteger(f?.ModelId)));
            }
            if (!fashionModelSet.has(modelId)) {
              const fObj = {
                Id: entry.Id || nextNumericEntityId("87"),
                ModelId: modelId,
                FashionModelId: modelId,
                ResourceTypeSub: 1901,
                Num: 1,
                Step: goodsInteger(entry.Step ?? 0),
              };
              fState.FashionInfo.push(fObj);
              fashionModelSet.add(modelId);
              (avatar.FashionInfo ??= []).push(fObj);
              markDirty("fashion");
            }
            break;
          }

          case "Chip": {
            const modelId = goodsInteger(entry.ChipModelId ?? entry.ModelId ?? 28010001) || 28010001;
            const chipState = getCachedState("v600_chips", () => ({ Chips: [] }));
            if (!Array.isArray(chipState.Chips)) chipState.Chips = [];
            const safeNum = allocEntityCount("Chip", num, rewardEntries.length);
            for (let index = 0; index < safeNum; index += 1) {
              const chipObj = {
                ChipId: (safeNum === 1 && (entry.ChipId || entry.Id)) ? (entry.ChipId || entry.Id) : nextNumericEntityId("85"),
                ChipModelId: modelId,
                ChipLv: Math.max(1, goodsInteger(entry.ChipLv ?? entry.Lv ?? 1)),
                Lv: Math.max(1, goodsInteger(entry.ChipLv ?? entry.Lv ?? 1)),
                ChipExp: goodsInteger(entry.ChipExp ?? 0),
                MountModelId: goodsInteger(entry.MountModelId ?? 0),
              };
              chipState.Chips.push(chipObj);
              (avatar.ChipInfo ??= []).push(chipObj);
            }
            markDirty("v600_chips");
            break;
          }

          case "DemonFashion": {
            const modelId = goodsInteger(entry.ModelId ?? entry.DemonFashionModelId ?? 29010001) || 29010001;
            const dfState = getCachedState("v600_demon_fashions", () => ({ Items: [] }));
            if (!Array.isArray(dfState.Items)) dfState.Items = [];
            const safeNum = allocEntityCount("DemonFashion", num, rewardEntries.length, 10);
            for (let index = 0; index < safeNum; index += 1) {
              const dfObj = {
                FashionId: (safeNum === 1 && (entry.FashionId || entry.Id)) ? (entry.FashionId || entry.Id) : nextNumericEntityId("87"),
                ModelId: modelId,
              };
              dfState.Items.push(dfObj);
              (avatar.DemonFashion ??= []).push(dfObj);
            }
            markDirty("v600_demon_fashions");
            break;
          }

          case "GodindiaBig": {
            const modelId = goodsInteger(entry.ModelId ?? 30000004) || 30000004;
            const giState = getCachedState("v600_godindia", () => ({ Big: [], Small: [] }));
            if (!Array.isArray(giState.Big)) giState.Big = [];
            const safeNum = allocEntityCount("GodindiaBig", num, rewardEntries.length);
            for (let index = 0; index < safeNum; index += 1) {
              const bigObj = {
                Id: (safeNum === 1 && entry.Id) ? entry.Id : nextNumericEntityId("86"),
                ModelId: modelId,
                Lv: Math.max(1, goodsInteger(entry.Lv ?? 1)),
                Exp: goodsInteger(entry.Exp ?? 0),
                TalIDStr: String(entry.TalIDStr || ""),
                TalList: Array.isArray(entry.TalList) ? entry.TalList : [],
                ResetTalList: Array.isArray(entry.ResetTalList) ? entry.ResetTalList : [],
              };
              giState.Big.push(bigObj);
            }
            avatar.GodindiaBig = [...giState.Big];
            markDirty("v600_godindia");
            break;
          }

          case "GodindiaSmall": {
            const modelId = goodsInteger(entry.ModelId ?? 30011001) || 30011001;
            const giState = getCachedState("v600_godindia", () => ({ Big: [], Small: [] }));
            if (!Array.isArray(giState.Small)) giState.Small = [];
            const safeNum = allocEntityCount("GodindiaSmall", num, rewardEntries.length);
            for (let index = 0; index < safeNum; index += 1) {
              const smallObj = {
                Id: (safeNum === 1 && entry.Id) ? entry.Id : nextNumericEntityId("86"),
                ModelId: modelId,
                UpAttrR: goodsInteger(entry.UpAttrR ?? 10000),
              };
              giState.Small.push(smallObj);
            }
            avatar.GodindiaSmall = [...giState.Small];
            markDirty("v600_godindia");
            break;
          }
        }
      }
    }
  }

  for (const key of dirtyStates) {
    save_feature_state(conn, player_id, key, stateCache.get(key));
  }

  // Prevent unbounded bag growth when non-stackable entities are granted repeatedly
  if (kindEntityBudget.size > 0) {
    try {
      const preserveIds = new Set();
      for (const field of ["HeroInfo", "EquipInfo", "TreasureInfo", "GemInfo", "WarfarespiritInfo", "ZhenjueInfo", "AddPet"]) {
        if (Array.isArray(avatar[field])) {
          for (const it of avatar[field]) {
            if (it && it.Id) preserveIds.add(String(it.Id));
          }
        }
      }
      const comp = compactPlayerBags(conn, player_id, { preserveIds });
      if (comp && comp.changed) {
        if (comp.heroCoinAdded > 0 || comp.goldAdded > 0) {
          const pRow = conn.execute("SELECT hero_coin, gold FROM players WHERE player_id = ?", [player_id]).fetchone();
          if (pRow) {
            if (comp.heroCoinAdded > 0) avatar.HeroCoin = pRow.hero_coin ?? pRow[0];
            if (comp.goldAdded > 0) avatar.Gold = pRow.gold ?? pRow[1];
          }
        }
        if (comp.removed.godindiaBig || comp.removed.godindiaSmall) {
          const giFresh = load_feature_state(conn, player_id, "v600_godindia", () => ({ Big: [], Small: [] }));
          if (comp.removed.godindiaBig) avatar.GodindiaBig = Array.isArray(giFresh.Big) ? giFresh.Big : [];
          if (comp.removed.godindiaSmall) avatar.GodindiaSmall = Array.isArray(giFresh.Small) ? giFresh.Small : [];
        }
      }
    } catch {
      // Never fail reward grant on compaction error
    }
  }

  return avatar;
}

export function hydrate_reward_groups(groups, avatar) {
  if (!Array.isArray(groups) || groups.length === 0 || !avatar || typeof avatar !== "object") {
    return Array.isArray(groups) ? groups : [];
  }
  const getEntityModelId = (obj) =>
    goodsInteger(
      obj?.HeroModelId ??
        obj?.EquipModelId ??
        obj?.TreasureModelId ??
        obj?.ChipModelId ??
        obj?.WarfarespiritModelId ??
        obj?.GemModelId ??
        obj?.ZhenjueModelId ??
        obj?.FashionModelId ??
        obj?.DemonFashionModelId ??
        obj?.PetModelId ??
        obj?.ModelId ??
        0,
    );

  const summarizeDisplayEntities = (rawList, maxCards = 24) => {
    if (!Array.isArray(rawList) || rawList.length <= 12) return rawList;
    const byModel = new Map();
    for (const obj of rawList) {
      if (!obj || typeof obj !== "object") continue;
      const mid = getEntityModelId(obj);
      const key = String(mid);
      const itemNum = Math.min(MAX_SAFE_GRANT_NUM, Math.max(1, goodsInteger(obj.Num ?? obj.Count ?? 1)));
      const prev = byModel.get(key);
      if (prev) {
        prev.Num = safeAddCap(prev.Num || 1, itemNum, MAX_SAFE_GRANT_NUM);
        prev.Count = prev.Num;
      } else {
        byModel.set(key, { ...obj, Num: itemNum, Count: itemNum });
      }
    }
    return [...byModel.values()].slice(0, maxCards);
  };

  const outGroups = groups.map((g) => (g && typeof g === "object" ? { ...g } : g));
  const useAddPet = Array.isArray(avatar.AddPet) && avatar.AddPet.length > 0 && !Array.isArray(avatar.PetInfo);
  const kindBindings = [
    ["Hero", "HeroInfo", false],
    ["Equip", "EquipInfo", false],
    ["Treasure", "TreasureInfo", false],
    ["Zhenjue", "ZhenjueInfo", false],
    ["Chip", "ChipInfo", false],
    ["DemonFashion", "DemonFashion", false],
    ["Gem", "GemInfo", false],
    ["WarfareSpirit", "WarfarespiritInfo", false],
    ["WarfarespiritInfo", "WarfarespiritInfo", false],
    ["Fashion", "FashionInfo", false],
    ["Pet", useAddPet ? "AddPet" : "PetInfo", !useAddPet],
    ["GodindiaBig", "GodindiaBig", true],
    ["GodindiaSmall", "GodindiaSmall", true],
  ];

  // Group bindings by shared avatarKey so aliases (e.g. WarfareSpirit & WarfarespiritInfo) share one pool
  const byAvatarKey = new Map();
  for (const [ek, ak, isTailFull] of kindBindings) {
    if (!byAvatarKey.has(ak)) byAvatarKey.set(ak, { ak, isTailFull, eks: [] });
    byAvatarKey.get(ak).eks.push(ek);
  }

  for (const { ak, isTailFull, eks } of byAvatarKey.values()) {
    const rawPool = avatar[ak];
    if (!Array.isArray(rawPool) || rawPool.length === 0) continue;

    const matches = [];
    for (let gi = 0; gi < outGroups.length; gi += 1) {
      const grp = outGroups[gi];
      if (!grp || typeof grp !== "object") continue;
      for (const ek of eks) {
        if (!(ek in grp)) continue;
        const reqList = Array.isArray(grp[ek]) ? grp[ek] : (grp[ek] && typeof grp[ek] === "object" ? [grp[ek]] : []);
        matches.push({ gi, ek, reqList });
      }
    }
    if (matches.length === 0) continue;

    let poolSlice = rawPool;
    if (isTailFull) {
      let totalReqAll = 0;
      for (const m of matches) {
        for (const r of m.reqList) {
          const rn = Math.min(MAX_ENTITIES_PER_KIND, Math.max(1, goodsInteger(r?.Num ?? r?.Count ?? 1)));
          totalReqAll = Math.min(MAX_ENTITIES_PER_KIND, totalReqAll + rn);
        }
      }
      if (totalReqAll <= 0) continue;
      poolSlice = rawPool.slice(-Math.min(rawPool.length, totalReqAll));
    }

    if (matches.length === 1) {
      const { gi, ek, reqList } = matches[0];
      if (ek === "Treasure") {
        const expTreasureReqNum = new Map();
        for (const req of reqList) {
          const mid = goodsInteger(req?.TreasureModelId ?? req?.ModelId);
          if (isExpTreasureModel(mid)) {
            const rn = Math.max(1, goodsInteger(req?.Num ?? req?.Count ?? 1));
            expTreasureReqNum.set(mid, safeAddCap(expTreasureReqNum.get(mid) || 0, rn, MAX_SAFE_GRANT_NUM));
          }
        }
        const hydrated = summarizeDisplayEntities(poolSlice);
        outGroups[gi][ek] = expTreasureReqNum.size > 0
          ? hydrated.map((item) => {
              const mid = goodsInteger(item?.TreasureModelId ?? item?.ModelId);
              const reqNum = expTreasureReqNum.get(mid);
              return reqNum && reqNum > 1 ? { ...item, Num: reqNum, Count: reqNum } : item;
            })
          : hydrated;
      } else {
        outGroups[gi][ek] = summarizeDisplayEntities(poolSlice);
      }
      continue;
    }

    // Multiple groups reference this avatar pool: partition entities accurately per group
    const expTreasureByMid = new Map();
    const normalEntries = [];
    for (const item of poolSlice) {
      if (!item || typeof item !== "object") continue;
      const mid = getEntityModelId(item);
      if (ak === "TreasureInfo" && isExpTreasureModel(mid)) {
        expTreasureByMid.set(mid, item);
      } else {
        normalEntries.push({ item, mid, used: false });
      }
    }

    const queuesByMid = new Map();
    for (const entry of normalEntries) {
      if (!queuesByMid.has(entry.mid)) queuesByMid.set(entry.mid, []);
      queuesByMid.get(entry.mid).push(entry);
    }

    const allocations = matches.map((m) => {
      const items = [];
      const expSeenInGroup = new Map();
      let deficit = 0;

      for (const req of m.reqList) {
        const reqNum = Math.min(MAX_SAFE_GRANT_NUM, Math.max(1, goodsInteger(req?.Num ?? req?.Count ?? 1)));
        const reqMid = getEntityModelId(req);

        if (m.ek === "Treasure" && isExpTreasureModel(reqMid)) {
          const prevExp = expSeenInGroup.get(reqMid);
          if (prevExp) {
            prevExp.Num = safeAddCap(prevExp.Num, reqNum, MAX_SAFE_GRANT_NUM);
            prevExp.Count = prevExp.Num;
          } else {
            const tpl = expTreasureByMid.get(reqMid);
            if (tpl) {
              const obj = { ...tpl, Num: reqNum, Count: reqNum };
              expSeenInGroup.set(reqMid, obj);
              items.push(obj);
            }
          }
          continue;
        }

        const wantCount = Math.min(MAX_ENTITIES_PER_KIND, reqNum);
        let taken = 0;
        if (reqMid > 0 && queuesByMid.has(reqMid)) {
          const q = queuesByMid.get(reqMid);
          while (q.length > 0 && taken < wantCount) {
            const cand = q.shift();
            if (cand && !cand.used) {
              cand.used = true;
              items.push(cand.item);
              taken += 1;
            }
          }
        }
        if (taken < wantCount) {
          deficit += wantCount - taken;
        }
      }
      return { match: m, items, deficit };
    });

    // Fallback pass for unmatched/wildcard ModelId entries without stealing matched groups' items
    let unusedCursor = 0;
    for (const alloc of allocations) {
      while (alloc.deficit > 0 && unusedCursor < normalEntries.length) {
        const cand = normalEntries[unusedCursor++];
        if (!cand.used) {
          cand.used = true;
          alloc.items.push(cand.item);
          alloc.deficit -= 1;
        }
      }
      if (alloc.items.length > 0) {
        outGroups[alloc.match.gi][alloc.match.ek] = summarizeDisplayEntities(alloc.items);
      }
    }
  }
  return outGroups;
}

export function ok(value, avatar = null, msg = "Thành công") {
  const hasAvatar = Array.isArray(avatar)
    ? avatar.length > 0
    : avatar !== null && typeof avatar === "object"
      ? Object.keys(avatar).length > 0
      : Boolean(avatar);
  return [0, value, hasAvatar ? avatar : {}, msg];
}

export function err(msg = "Thao tác thất bại", value = null, status = -1) {
  return [status, value ?? {}, {}, msg];
}
