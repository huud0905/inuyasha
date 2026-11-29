import { getR25Config, uuid4 } from "./runtime_env.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as bot_players_engine from "./bot_players_engine.js";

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
  ["Sango", 12011004, 38, 14920, "Demon Slayers"],
  ["Kikyo", 12011003, 41, 14210, "Sacred Shrine"],
  ["Miroku", 12011002, 36, 13675, "East Village"],
  ["Shippo", 12011009, 35, 12860, ""],
  ["Inuyasha", 12010001, 34, 11750, ""],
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
  [1114, "credit"],
  [1115, "pvp_coin"],
  [1116, "hero_coin"],
  [1117, "hero_exp"],
]);

const ATTR_AVATAR_KEYS = { ...CURRENCY_AVATAR_KEYS, hero_exp: ["HeroEXP"] };
const REWARD_KINDS = new Set(["PlayerAttr", "Goods", "Equip", "Treasure", "Hero"]);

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
  conn.execute(
    `
    INSERT INTO player_feature_state (player_id, feature, data_json)
    VALUES (?, ?, ?)
    ON CONFLICT (player_id, feature)
    DO UPDATE SET data_json = excluded.data_json
    `,
    [player_id, feature, JSON.stringify(state)],
  );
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

  const val = rows[0][0];
  return [true, Object.fromEntries(keys.map((k) => [k, val]))];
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

export function grant_reward_list(conn, player_id, reward_groups, ctx) {
  const avatar = {};

  for (const group of reward_groups) {
    for (const [kind, entries] of Object.entries(group)) {
      if (!REWARD_KINDS.has(kind)) continue;
      const rewardEntries = entries !== null && typeof entries === "object" && !Array.isArray(entries)
        ? [entries]
        : entries;

      for (const entry of rewardEntries) {
        const num = entry.Num ?? entry.Count ?? 1;
        if (num <= 0) continue;

        switch (kind) {
          case "PlayerAttr": {
            const resourceType = entry.ResourceTypeSub;
            if (resourceType === 1101) {
              Object.assign(avatar, ctx.check_level_up(conn, player_id, num) ?? {});
              break;
            }

            const column = ATTR_COLUMNS.get(resourceType);
            if (column === undefined) break;

            const rows = conn.execute(
              `
              UPDATE players
              SET ${column} = ${column} + ?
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

          case "Goods": {
            const modelId = entry.GoodsModelId ?? entry.ModelId ?? null;
            const resourceType = goodsInteger(entry.ResourceTypeSub);
            const modelIdInt = goodsInteger(modelId);

            if (
              resourceType === 1503 ||
              resourceType === 1504 ||
              (modelIdInt >= 15030000 && modelIdInt < 15050000)
            ) {
              bot_players_engine.grant_treasure_debris(conn, player_id, modelIdInt, num);
              Object.assign(
                (avatar.TreasureDebrisInfo ??= {}),
                bot_players_engine.get_treasure_debris_avatar_map(conn, player_id, [modelIdInt]),
              );
            } else {
              const category = resourceType === 1501 ? "hero_debris" : "props";
              const updatedList = ctx.upsert_player_goods(conn, player_id, category, modelId, num);
              const goodsInfo = (avatar.GoodsInfo ??= {});
              Object.defineProperty(goodsInfo, modelId === null ? "None" : String(modelId), {
                value: updatedList,
                enumerable: true,
                configurable: true,
                writable: true,
              });
            }
            break;
          }

          case "Equip": {
            const modelId = entry.EquipModelId ?? entry.ModelId ?? null;
            for (let index = 0; index < num; index += 1) {
              const itemId = uuid4();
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
            for (let index = 0; index < num; index += 1) {
              const itemId = uuid4();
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
            for (let index = 0; index < num; index += 1) {
              const hero = ctx.make_hero_row(conn.cursor(), player_id, modelId, 1, 0);
              (avatar.HeroInfo ??= []).push(hero);
            }
            break;
          }
        }
      }
    }
  }

  return avatar;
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
