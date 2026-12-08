/**
 * v600 Feature RPC Handlers (ported from com.heitao.qyckp.yqmb.guopan v600)
 * Covers all 12 v600 feature groups (~175 RPCs):
 *   1. Pet 2.0 + PetShop + TeamHunt
 *   2. Zhenjue StepUp / Rebirth / Refine / Extra / OneKeyCombat
 *   3. Demon (Yêu Hóa) + DemonFashion
 *   4. GodWeapon (Thần Khí)
 *   5. GodIndia (Thần Ấn Big & Small)
 *   6. UpRed (Main Thăng Đỏ 12010018/19) & MoveSoul (Di Hồn)
 *   7. DafuWeng (Millionaire) & New TimedActivity / Misc System RPCs
 *   8. GuildFB & GuildPVP (GuildWarfare)
 *   9. FairPVP (Vạn Cổ Đại Hội)
 *  10. Uncharted (Bí Cảnh)
 *  11. GodDomain (Thần Vực Tranh Bá) + GodDomainTeam + GoddomainChip
 *  12. SocketMng / Heartbeat compatibility (Player.Beat & GodDomain real-time RPCs)
 */

import { nowTs, uuid4, HERO_MODELS, EQUIP_MODELS, loadCfg, normalizeHeroRebornId, resolveHeroRebornClassId } from "./runtime_env.js";
import { compute_hero_base_stats } from "./apk_story_fap_engine.js";
import { nextNumericEntityId } from "./seq_id.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as mp from "./multiplayer_store.js";
import { _build_remote_formation } from "./rpc_pvp_social_part1.js";
import {
  load_feature_state,
  save_feature_state,
  spend_currency,
  spend_wallet,
  spend_goods,
  spend_resource_str,
  parse_resource_str_to_reward,
  grant_reward_list,
  ok,
  err,
  rank_fixtures,
  RESOURCETYPE_SUB,
} from "./rpc_common.js";
import { _round32g_fight_info } from "./rpc_economy_shops.js";
import { EMPTY_ENTITY_ID, V600_PET_MODEL_IDS, migratePlayerPetsV2 } from "./server_init_helpers.js";
import {
  normStackNum,
  grantStackedEntity,
  splitStackForSingleUse,
  consumeStackedEntity,
  consumeStackedEntityBatch,
  mergeAvatarEntity,
} from "./entity_stack_helper.js";

import {
  buildBattlePetsArray,
  get_treasure_debris_list,
  get_treasure_debris_avatar_map,
  grant_treasure_debris,
  resolve_treasure_debris_shards,
} from "./bot_players_engine.js";
export { buildBattlePetsArray };

let _v600PetSet = null;
function getV600PetSet() {
  if (!_v600PetSet) _v600PetSet = new Set(V600_PET_MODEL_IDS);
  return _v600PetSet;
}

// ============================================================================
// GENERIC RECURSIVE LUA TABLE PARSER FOR V600 CONFIGS (NODE + WORKERS)
// ============================================================================

const _LUA_CFG_CACHE = new Map();

function parseLuaValue(src, pos) {
  const len = src.length;
  const skipWs = () => {
    while (pos < len) {
      const ch = src[pos];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        pos += 1;
        continue;
      }
      if (ch === "-" && src[pos + 1] === "-") {
        while (pos < len && src[pos] !== "\n") pos += 1;
        continue;
      }
      break;
    }
  };

  skipWs();
  if (pos >= len) return [null, pos];
  const ch = src[pos];

  if (ch === "{") {
    pos += 1;
    const obj = {};
    const arr = [];
    let isArray = true;
    while (pos < len) {
      skipWs();
      if (pos >= len || src[pos] === "}") {
        if (src[pos] === "}") pos += 1;
        break;
      }
      let key = null;
      if (src[pos] === "[") {
        pos += 1;
        let kVal;
        [kVal, pos] = parseLuaValue(src, pos);
        skipWs();
        if (src[pos] === "]") pos += 1;
        skipWs();
        if (src[pos] === "=") pos += 1;
        key = String(kVal);
        isArray = false;
      } else {
        const savePos = pos;
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(src.slice(pos, pos + 80));
        if (m) {
          key = m[1];
          pos = savePos + m[0].length;
          isArray = false;
        }
      }
      let val;
      [val, pos] = parseLuaValue(src, pos);
      if (key !== null) {
        obj[key] = val;
      } else {
        arr.push(val);
        obj[String(arr.length)] = val;
      }
      skipWs();
      if (src[pos] === "," || src[pos] === ";") pos += 1;
    }
    return [isArray && arr.length > 0 ? arr : obj, pos];
  }

  if (ch === '"' || ch === "'") {
    const quote = ch;
    pos += 1;
    let out = "";
    while (pos < len && src[pos] !== quote) {
      if (src[pos] === "\\" && pos + 1 < len) {
        const nxt = src[pos + 1];
        if (nxt === "n") out += "\n";
        else if (nxt === "r") out += "\r";
        else if (nxt === "t") out += "\t";
        else out += nxt;
        pos += 2;
      } else {
        out += src[pos];
        pos += 1;
      }
    }
    if (src[pos] === quote) pos += 1;
    return [out, pos];
  }

  if (src.startsWith("true", pos) && !/[A-Za-z0-9_]/.test(src[pos + 4] || "")) return [true, pos + 4];
  if (src.startsWith("false", pos) && !/[A-Za-z0-9_]/.test(src[pos + 5] || "")) return [false, pos + 5];
  if (src.startsWith("nil", pos) && !/[A-Za-z0-9_]/.test(src[pos + 3] || "")) return [null, pos + 3];

  const nm = /^-?\d+(?:\.\d+)?/.exec(src.slice(pos, pos + 40));
  if (nm) {
    pos += nm[0].length;
    return [nm[0].includes(".") ? parseFloat(nm[0]) : parseInt(nm[0], 10), pos];
  }

  const idm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(pos, pos + 80));
  if (idm) {
    pos += idm[0].length;
    return [idm[0], pos];
  }

  return [null, pos + 1];
}

function getLuaCfg(filename) {
  if (_LUA_CFG_CACHE.has(filename)) return _LUA_CFG_CACHE.get(filename);
  let parsed = null;
  try {
    const raw = loadCfg(filename);
    if (typeof raw === "string") {
      const eq = raw.indexOf("=");
      if (eq >= 0) {
        const [tbl] = parseLuaValue(raw, eq + 1);
        if (tbl && typeof tbl === "object") parsed = tbl;
      }
    } else if (raw && typeof raw === "object") {
      parsed = raw;
    }
  } catch {
    parsed = null;
  }
  const safe = parsed || { items: {} };
  _LUA_CFG_CACHE.set(filename, safe);
  return safe;
}

function getLuaItems(filename) {
  const cfg = getLuaCfg(filename);
  return cfg && cfg.items ? cfg.items : {};
}

function getLuaSingleCfg(filename) {
  const items = getLuaItems(filename);
  if (Array.isArray(items)) return items[0] || {};
  return items["1"] || items[1] || {};
}

function mergeAvatarDiff(target, src) {
  if (!src || typeof src !== "object") return target;
  for (const [k, v] of Object.entries(src)) {
    if (
      (k === "GoodsInfo" || k === "RebornGoodsList" || k === "DemonFashionDebris" || k === "GoodsZhenjueDebrisInfo") &&
      v &&
      typeof v === "object" &&
      !Array.isArray(v)
    ) {
      target[k] = { ...(target[k] || {}), ...v };
    } else {
      target[k] = v;
    }
  }
  return target;
}

function rewardOrFallback(resStr, fallbackReward, mult = 1) {
  const parsed = parse_resource_str_to_reward(resStr, mult);
  if (parsed && Object.keys(parsed).length > 0) return parsed;
  return fallbackReward;
}

function arg(data, idx, fallback = undefined) {
  return Array.isArray(data) && idx >= 0 && idx < data.length && data[idx] !== undefined
    ? data[idx]
    : fallback;
}

function toInt(val, fallback = 0) {
  if (val === null || val === undefined || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function toStr(val, fallback = "") {
  if (val === null || val === undefined) return fallback;
  return String(val);
}

function parseJsonMaybe(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "object") return val;
  if (typeof val === "string") {
    const s = val.trim();
    if (!s) return fallback;
    try {
      return JSON.parse(s);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function isValidEntityId(id) {
  const s = String(id || "").trim();
  return Boolean(s && s !== "0" && s !== EMPTY_ENTITY_ID);
}

function parseIdList(raw) {
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === "object" && x ? String(x.Id || x.FashionId || x.ChipId || "") : String(x || ""))).filter(isValidEntityId);
  if (typeof raw === "string") {
    const parsed = parseJsonMaybe(raw, null);
    if (Array.isArray(parsed)) return parseIdList(parsed);
    if (raw.includes(",")) return raw.split(",").map((s) => s.trim()).filter(isValidEntityId);
    return isValidEntityId(raw) ? [raw.trim()] : [];
  }
  return [];
}

function getPlayerRow(conn, playerId) {
  return conn.execute("SELECT * FROM players WHERE player_id = ?", [playerId]).fetchone() || {
    player_id: playerId,
    player_name: "Chiến Binh",
    lv: 50,
    vip: 5,
    fap: 50000,
    gender: 1,
    head_image_id: 12010001,
    fashion_model_id: 0,
    gold: 100000,
    diamond: 9999,
    server_id: 1,
  };
}

function buildBasicReward(gold = 10000, modelId = 16050001, num = 5, subType = 1605) {
  return {
    PlayerAttr: [{ ResourceTypeSub: 1112, ModelId: 0, Num: gold, Count: gold }],
    Goods: [{ ResourceTypeSub: subType, GoodsModelId: modelId, ModelId: modelId, Num: num, Count: num }],
  };
}

function updateWallet(conn, playerId, field, delta) {
  const wallet = load_feature_state(conn, playerId, "v600_wallet", () => ({}));
  const base = temp_unlimited_config.is_unlimited()
    ? Math.max(temp_unlimited_config.UNLIMITED_CURRENCY, toInt(wallet[field], 0))
    : toInt(wallet[field], 0);
  const next = Math.max(0, base + toInt(delta, 0));
  wallet[field] = next;
  save_feature_state(conn, playerId, "v600_wallet", wallet);
  return next;
}

function getPlayerRankEntry(conn, playerId, rank = 1, score = 1000) {
  const p = getPlayerRow(conn, playerId);
  const { guild } = mp.getPlayerGuild(conn, playerId, p.server_id);
  const sName = `S${toInt(p.server_id, 1)} - Khuyển Dạ Xoa`;
  return {
    Rank: rank,
    PlayerId: playerId,
    Id: playerId,
    Name: String(p.player_name || "Chiến Binh"),
    PlayerName: String(p.player_name || "Chiến Binh"),
    Lv: toInt(p.lv, 50),
    Vip: toInt(p.vip, 0),
    FAP: toInt(p.fap, 50000),
    HeadImageId: toInt(p.head_image_id, 12010001),
    FashionModelId: toInt(p.fashion_model_id, 0),
    MountModelId: 26010001,
    GuildName: guild ? String(guild.Name || "") : "",
    ServerName: sName,
    Zone: sName,
    Point: score,
    Score: score,
    FightScore: score,
    Glory: score,
    Prestige: score,
    WinNum: Math.max(1, Math.floor(score / 100)),
    WinRatio: 0.85,
  };
}

function buildRankList(conn, playerId, myScore = 1500) {
  const me = getPlayerRankEntry(conn, playerId, 1, myScore);
  const bots = rank_fixtures().map((b, i) => ({
    Rank: i + 2,
    PlayerId: b.PlayerId,
    Id: b.Id,
    Name: b.Name,
    PlayerName: b.Name,
    Lv: b.Lv,
    Vip: 3,
    FAP: b.FAP,
    HeadImageId: b.HeadImageId,
    FashionModelId: b.FashionModelId || 0,
    MountModelId: 26010001 + (i % 5),
    GuildName: b.GuildName || "",
    ServerName: b.ServerName || "Hòa Bình S1",
    Zone: b.ServerName || "Hòa Bình S1",
    Point: Math.max(100, myScore - (i + 1) * 120),
    Score: Math.max(100, myScore - (i + 1) * 120),
    FightScore: Math.max(100, myScore - (i + 1) * 120),
    Glory: Math.max(100, myScore - (i + 1) * 120),
    Prestige: Math.max(100, myScore - (i + 1) * 120),
    WinNum: Math.max(1, 10 - i),
    WinRatio: Math.max(0.45, 0.78 - i * 0.05),
  }));
  return [me, ...bots];
}

function upsertSharedRank(conn, featureKey, playerId, score, extra = {}) {
  const board = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, featureKey, () => ({ Entries: {} }));
  if (!board.Entries || typeof board.Entries !== "object") board.Entries = {};
  const entry = getPlayerRankEntry(conn, playerId, 1, toInt(score, 0));
  if (extra.WinNum !== undefined) entry.WinNum = toInt(extra.WinNum, entry.WinNum);
  if (extra.WinRatio !== undefined) entry.WinRatio = Number(extra.WinRatio);
  if (extra.MountModelId !== undefined) entry.MountModelId = toInt(extra.MountModelId, entry.MountModelId);
  entry.UpdatedAt = nowTs();
  board.Entries[String(playerId)] = entry;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, featureKey, board);
  return board;
}

function buildSharedRankList(conn, featureKey, playerId, myScore, extra = {}) {
  const board = upsertSharedRank(conn, featureKey, playerId, myScore, extra);
  const realEntries = Object.values(board.Entries || {}).filter((e) => e && e.PlayerId);
  const seenIds = new Set(realEntries.map((e) => String(e.PlayerId)));
  const botBaseScore = Math.max(600, toInt(myScore, 1000) - 100);
  const botEntries = rank_fixtures()
    .filter((b) => !seenIds.has(String(b.PlayerId)))
    .map((b, i) => {
      const s = Math.max(100, botBaseScore - (i + 1) * 110);
      return {
        Rank: 0,
        PlayerId: b.PlayerId,
        Id: b.Id,
        Name: b.Name,
        PlayerName: b.Name,
        Lv: b.Lv,
        Vip: 3,
        FAP: b.FAP,
        HeadImageId: b.HeadImageId,
        FashionModelId: b.FashionModelId || 0,
        MountModelId: 26010001 + (i % 5),
        GuildName: b.GuildName || "",
        ServerName: b.ServerName || "Hòa Bình S1",
        Zone: b.ServerName || "Hòa Bình S1",
        Point: s,
        Score: s,
        FightScore: s,
        Glory: s,
        Prestige: s,
        WinNum: Math.max(1, 10 - i),
        WinRatio: Math.max(0.45, 0.78 - i * 0.05),
      };
    });

  const combined = [...realEntries, ...botEntries].sort((a, b) => {
    const ds = toInt(b.Score, 0) - toInt(a.Score, 0);
    if (ds !== 0) return ds;
    return toInt(b.FAP, 0) - toInt(a.FAP, 0);
  });
  let myRank = null;
  combined.forEach((row, idx) => {
    row.Rank = idx + 1;
    if (String(row.PlayerId) === String(playerId)) {
      myRank = { ...row };
    }
  });
  if (!myRank) myRank = getPlayerRankEntry(conn, playerId, combined.length + 1, myScore);
  return { list: combined, myRank };
}

// ============================================================================
// 1. PET 2.0 + PET SHOP + TEAMHUNT
// ============================================================================

const PET_SHOP_DEBRIS_POOL = [
  { ModelId: 15070601, Sub: 1507, Num: 5, Price: 200, SellType: 2404 }, // Amaterasu debris
  { ModelId: 15070602, Sub: 1507, Num: 5, Price: 200, SellType: 2404 },
  { ModelId: 15070501, Sub: 1507, Num: 10, Price: 120, SellType: 2404 },
  { ModelId: 15070401, Sub: 1507, Num: 10, Price: 80, SellType: 2404 },
  { ModelId: 16050096, Sub: 1605, Num: 200, Price: 50, SellType: 2404 },
  { ModelId: 16050002, Sub: 1605, Num: 10, Price: 60, SellType: 1111 },
  { ModelId: 15070605, Sub: 1507, Num: 5, Price: 200, SellType: 2404 },
  { ModelId: 15070606, Sub: 1507, Num: 5, Price: 200, SellType: 2404 },
];

function buildPetShopList(revision = 0) {
  return PET_SHOP_DEBRIS_POOL.map((row, idx) => {
    const pick = PET_SHOP_DEBRIS_POOL[(idx + revision) % PET_SHOP_DEBRIS_POOL.length];
    return {
      Id: idx + 1,
      GoodsModelId: pick.ModelId,
      ModelId: pick.ModelId,
      ResourceTypeSub: pick.Sub,
      Num: pick.Num,
      Count: pick.Num,
      OutResourceStr: `${pick.Sub},${pick.ModelId},${pick.Num}`,
      UseResourceStr: `${pick.SellType},0,${pick.Price}`,
      BuyResourceTypeSub: pick.SellType,
      SellTypeId: pick.SellType,
      BuyNum: pick.Price,
      CurrPrice: pick.Price,
      IfCanBuy: 1,
      IsSell: 0,
      BuyCount: 0,
    };
  });
}

function getEquippedSlotIdsForPet(petState, petId) {
  const pidStr = String(petId || "");
  if (!pidStr || !petState?.SlotPets || typeof petState.SlotPets !== "object") return [];
  const out = [];
  for (const [k, v] of Object.entries(petState.SlotPets)) {
    if (String(v) === pidStr) {
      const sid = toInt(k, 0);
      if (sid >= 1 && sid <= 6) out.push(sid);
    }
  }
  return out;
}

function applySlotRecalcForPet(ctx, conn, playerId, av, petState, petId) {
  if (typeof ctx?.recalc_player_slots !== "function") return;
  const equippedSlots = getEquippedSlotIdsForPet(petState, petId);
  if (equippedSlots.length === 0) return;
  const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, {
    onlyChanged: true,
    targetPetId: String(petId),
  });
  if (Array.isArray(slots) && slots.length > 0) {
    av.SlotInfo = slots;
  }
  if (Number.isFinite(totalFap)) {
    av.FAP = totalFap;
  }
}

function handlePet2(conn, playerId, method, data, ctx) {
  const petState = migratePlayerPetsV2(conn, playerId);
  if (!Array.isArray(petState.Pets)) petState.Pets = [];
  if (!petState.SlotPets || typeof petState.SlotPets !== "object") petState.SlotPets = {};
  if (!petState.PetFormationInfo || typeof petState.PetFormationInfo !== "object" || !petState.PetFormationInfo.FormationStr) {
    petState.PetFormationInfo = { FormationStr: "1,2,3,4,5,6" };
  }

  if (method === "testadd") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const rawMid = toInt(arg(data, 0, 24010601), 24010601);
    const modelId = getV600PetSet().has(rawMid) ? rawMid : 24010601;
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let lastPet = null;
    const createdList = [];
    for (let i = 0; i < count; i++) {
      lastPet = {
        Id: nextNumericEntityId("6"),
        ModelId: modelId,
        Lv: 1,
        Layer: 0,
        CanUseTalNum: 5,
        TotalNum: 5,
        BuffId: 0,
        TalentInfoList: [],
      };
      petState.Pets.push(lastPet);
      createdList.push(lastPet);
    }
    save_feature_state(conn, playerId, "pet", petState);
    return ok({ PetInfo: lastPet, Pets: createdList }, { AddPet: createdList });
  }

  if (method === "petlvup") {
    const petId = toStr(arg(data, 0, ""));
    let pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet && petState.Pets.length > 0) pet = petState.Pets[0];
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const petModels = getLuaItems("PetModel.lua");
    const petLvs = getLuaItems("PetLvRelation.lua");
    const pm = petModels[String(pet.ModelId)] || {};
    const lvMax = Math.max(40, toInt(pm.lvMax, 100));
    const curLv = Math.max(1, toInt(pet.Lv, 1));
    const addLv = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    const nextLv = Math.min(lvMax, curLv + addLv);
    const lvGain = Math.max(0, nextLv - curLv);
    if (lvGain <= 0) return err("Sủng Vật đã đạt cấp tối đa");

    const curBaseExp = toInt(petLvs[String(curLv)]?.baseExpTotal, (curLv - 1) * 500);
    const nextBaseExp = toInt(petLvs[String(nextLv)]?.baseExpTotal, curBaseExp + lvGain * 500);
    const expR = Number(pm.expR ?? 1);
    const expNeed = Math.max(100 * lvGain, Math.ceil(Math.max(0, nextBaseExp - curBaseExp) * expR));
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, `2403,0,${expNeed}`, ctx);
    if (!okSpend) return err(spendErr || "Không đủ Kinh Nghiệm Sủng Vật");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Lv = nextLv;
    pet.Num = 1;
    const perTalLv = Math.max(1, toInt(pm.perTalNumNeedLv, 1));
    const talMax = Math.max(0, toInt(pm.talTreeNumMax, 100));
    const prevEarned = Math.min(talMax, Math.floor(curLv / perTalLv));
    const nextEarned = Math.min(talMax, Math.floor(nextLv / perTalLv));
    const talGain = Math.max(lvGain > 0 && talMax > 0 && perTalLv <= 1 ? lvGain : 0, nextEarned - prevEarned);
    if (talGain > 0) {
      pet.TotalNum = Math.min(Math.max(talMax, toInt(pet.TotalNum, 0) + talGain), toInt(pet.TotalNum, 0) + talGain);
      pet.CanUseTalNum = toInt(pet.CanUseTalNum, 0) + talGain;
    }
    save_feature_state(conn, playerId, "pet", petState);
    const av = mergeAvatarDiff(splitAv, spendAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ ...pet, PetInfo: pet }, av);
  }

  if (method === "petlvupmax") {
    const petId = toStr(arg(data, 0, ""));
    let pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet && petState.Pets.length > 0) pet = petState.Pets[0];
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const petModels = getLuaItems("PetModel.lua");
    const petLvs = getLuaItems("PetLvRelation.lua");
    const pm = petModels[String(pet.ModelId)] || {};
    const modelMaxLv = Math.max(40, toInt(pm.lvMax, 100));
    const playerRow = getPlayerRow(conn, playerId);
    const playerLv = Math.max(1, toInt(playerRow?.lv, 1));
    const targetMaxLv = Math.min(modelMaxLv, playerLv);
    const curLv = Math.max(1, toInt(pet.Lv, 1));
    if (curLv >= targetMaxLv) {
      const reason = curLv >= modelMaxLv ? "max" : "player_lv";
      return ok({ ...pet, PetInfo: pet, LevelsGained: 0, OldLv: curLv, Reason: reason }, {});
    }

    const curBaseExp = toInt(petLvs[String(curLv)]?.baseExpTotal, (curLv - 1) * 500);
    const expR = Number(pm.expR ?? 1);
    const calcExpNeed = (lv) => {
      const gain = Math.max(0, lv - curLv);
      if (gain <= 0) return 0;
      const targetBaseExp = toInt(petLvs[String(lv)]?.baseExpTotal, curBaseExp + gain * 500);
      return Math.max(100 * gain, Math.ceil(Math.max(0, targetBaseExp - curBaseExp) * expR));
    };

    let nextLv = curLv;
    if (temp_unlimited_config.is_unlimited()) {
      nextLv = targetMaxLv;
    } else {
      const wallet = load_feature_state(conn, playerId, "v600_wallet", () => ({}));
      const havePetExp = Math.max(0, toInt(wallet.PetEXP, 0));
      let lo = curLv;
      let hi = targetMaxLv;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (calcExpNeed(mid) <= havePetExp) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      nextLv = lo;
    }

    const lvGain = Math.max(0, nextLv - curLv);
    if (lvGain <= 0) {
      return ok({ ...pet, PetInfo: pet, LevelsGained: 0, OldLv: curLv, Reason: "no_exp" }, {});
    }

    const expNeed = calcExpNeed(nextLv);
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, `2403,0,${expNeed}`, ctx);
    if (!okSpend) return err(spendErr || "Không đủ Kinh Nghiệm Sủng Vật");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Lv = nextLv;
    pet.Num = 1;
    const perTalLv = Math.max(1, toInt(pm.perTalNumNeedLv, 1));
    const talMax = Math.max(0, toInt(pm.talTreeNumMax, 100));
    const prevEarned = Math.min(talMax, Math.floor(curLv / perTalLv));
    const nextEarned = Math.min(talMax, Math.floor(nextLv / perTalLv));
    const talGain = Math.max(lvGain > 0 && talMax > 0 && perTalLv <= 1 ? lvGain : 0, nextEarned - prevEarned);
    if (talGain > 0) {
      pet.TotalNum = Math.min(Math.max(talMax, toInt(pet.TotalNum, 0) + talGain), toInt(pet.TotalNum, 0) + talGain);
      pet.CanUseTalNum = toInt(pet.CanUseTalNum, 0) + talGain;
    }
    save_feature_state(conn, playerId, "pet", petState);
    const av = mergeAvatarDiff(splitAv, spendAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({
      ...pet,
      PetInfo: pet,
      LevelsGained: lvGain,
      OldLv: curLv,
      Reason: nextLv >= targetMaxLv ? "max" : "no_exp",
    }, av);
  }

  if (method === "activetal") {
    const petId = toStr(arg(data, 0, ""));
    const talId = toInt(arg(data, 1, 0), 0);
    let pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet && petState.Pets.length > 0) pet = petState.Pets[0];
    if (!pet) return err("Không tìm thấy Sủng Vật");
    if (!Array.isArray(pet.TalentInfoList)) pet.TalentInfoList = [];

    const talModels = getLuaItems("PetTalTreeModel.lua");
    const talRow = talModels[String(talId)] || null;
    if (!temp_unlimited_config.is_unlimited() && toInt(pet.CanUseTalNum, 0) <= 0) {
      return err("Không đủ điểm Thiên Phú Sủng Vật");
    }
    let tal = pet.TalentInfoList.find((t) => toInt(t.TalentID, 0) === talId);
    const maxTalNum = toInt(talRow?.totalNum, 99);
    if (tal && maxTalNum > 0 && toInt(tal.TalentNum, 0) >= maxTalNum) {
      return err("Thiên Phú này đã đạt cấp tối đa");
    }
    const useStr = String(talRow?.perUseStr || "1605,16050096,50||1112,0,10000");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu kích hoạt Thiên Phú");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Num = 1;
    if (tal) {
      tal.TalentNum = toInt(tal.TalentNum, 0) + 1;
    } else if (talId > 0) {
      tal = { TalentID: talId, TalentName: String(talRow?.name || `Talent_${talId}`), TalentNum: 1 };
      pet.TalentInfoList.push(tal);
    }
    pet.TotalNum = Math.max(toInt(pet.TotalNum, 0), pet.TalentInfoList.reduce((s, t) => s + toInt(t.TalentNum, 0), 0));
    pet.CanUseTalNum = Math.max(0, toInt(pet.CanUseTalNum, 1) - 1);
    pet.Layer = Math.max(toInt(pet.Layer, 0), toInt(talRow?.layer, 0), pet.TalentInfoList.length);
    if (talRow?.ifActive) {
      const extraBuffs = getLuaItems("PetExtraBuffRelation.lua");
      const petBuffs = extraBuffs[String(pet.ModelId)] || {};
      const buffRow = petBuffs[String(talId)] || null;
      if (buffRow?.buffIDs) {
        pet.BuffId = String(buffRow.buffIDs);
      }
    }
    save_feature_state(conn, playerId, "pet", petState);
    const av = mergeAvatarDiff(splitAv, spendAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ PetInfo: pet, ConsumePetList: [] }, av);
  }

  if (method === "resettal") {
    const petId = toStr(arg(data, 0, ""));
    let pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet && petState.Pets.length > 0) pet = petState.Pets[0];
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const petModels = getLuaItems("PetModel.lua");
    const rebirthCfg = getLuaItems("PetRebirthRelation.lua");
    const pm = petModels[String(pet.ModelId)] || {};
    const quality = toInt(pm.quality, 10);
    const refunded = (pet.TalentInfoList || []).reduce((s, t) => s + toInt(t.TalentNum, 0), 0);
    const qMap = rebirthCfg[String(quality)] || {};
    const exactCost = toInt(qMap[String(refunded)]?.useDiamond, -1);
    const diamondCost = exactCost >= 0 ? exactCost : (refunded > 0 ? Math.min(2000, Math.max(100, refunded * 150)) : 0);
    let spendAv = {};
    if (diamondCost > 0) {
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", diamondCost);
      if (!okSpend) return err("Kim Cương không đủ để tẩy Thiên Phú Sủng Vật");
      spendAv = spent || {};
    }
    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Num = 1;
    pet.TalentInfoList = [];
    pet.Layer = 0;
    pet.BuffId = 0;
    pet.CanUseTalNum = Math.max(toInt(pet.TotalNum, 0), toInt(pet.CanUseTalNum, 0) + refunded);
    pet.TotalNum = pet.CanUseTalNum;
    save_feature_state(conn, playerId, "pet", petState);
    const reward = {
      PlayerAttr: [
        { ResourceTypeSub: 2404, Num: Math.max(50, refunded * 50) },
        { ResourceTypeSub: 1112, Num: Math.max(10000, refunded * 25000) },
      ],
      Goods: refunded > 0 ? [{ ResourceTypeSub: 1605, GoodsModelId: 16050096, ModelId: 16050096, Num: refunded * 100, Count: refunded * 100 }] : [],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, spendAv);
    mergeAvatarDiff(av, splitAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ PetInfo: pet, BaseGetGameResourceList: [reward] }, av);
  }

  if (method === "petcombat") {
    const rawSlotId = toInt(arg(data, 0, 1), 1);
    const petId = toStr(arg(data, 1, ""));
    const validPet = isValidEntityId(petId)
      ? petState.Pets.find((p) => String(p.Id) === petId) || null
      : null;
    if (isValidEntityId(petId) && !validPet) {
      return err("Không tìm thấy Sủng Vật");
    }
    const splitAv = {};
    if (validPet) {
      splitStackForSingleUse(conn, playerId, "Pet", validPet.Id, { stateObj: petState, autoSave: false, avatar: splitAv });
    }
    const affectedSlots = new Set();
    if (rawSlotId === 0) {
      petState.CombatPetId = validPet ? String(validPet.Id) : "";
    } else {
      const slotId = Math.max(1, Math.min(6, rawSlotId));
      affectedSlots.add(slotId);
      if (!validPet) {
        delete petState.SlotPets[String(slotId)];
      } else {
        for (const [k, v] of Object.entries(petState.SlotPets)) {
          if (String(v) === String(validPet.Id)) {
            const oldSid = toInt(k, 0);
            if (oldSid >= 1 && oldSid <= 6) affectedSlots.add(oldSid);
            delete petState.SlotPets[k];
          }
        }
        petState.SlotPets[String(slotId)] = String(validPet.Id);
      }
    }
    save_feature_state(conn, playerId, "pet", petState);
    const slotIds = [...affectedSlots];
    if (slotIds.length === 0) {
      return ok({ SlotInfo: [] }, splitAv);
    }
    if (typeof ctx?.recalc_player_slots === "function") {
      const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, { slotIds });
      return ok({ SlotInfo: slots }, { ...splitAv, SlotInfo: slots, FAP: totalFap });
    }
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId, slotIds) : [];
    return ok({ SlotInfo: slots }, { ...splitAv, SlotInfo: slots });
  }

  if (method === "petformationchange") {
    const rawList = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
    const seen = new Set();
    const out = [];
    for (const x of rawList) {
      const n = toInt(x, 0);
      if (n >= 1 && n <= 6 && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    for (let i = 1; i <= 6; i++) {
      if (!seen.has(i)) out.push(i);
    }
    const str = out.join(",");
    petState.PetFormationInfo = { FormationStr: str };
    save_feature_state(conn, playerId, "pet", petState);
    return ok({ PetFormationInfo: petState.PetFormationInfo }, { PetFormationInfo: petState.PetFormationInfo });
  }

  if (method === "petrefine") {
    const rawIds = parseIdList(arg(data, 0, []));
    const petAvatar = {};
    const cBatch = consumeStackedEntityBatch(conn, playerId, "Pet", rawIds, {
      stateObj: petState,
      autoSave: false,
      avatar: petAvatar,
    });
    const depletedSet = new Set(cBatch.depletedIds);
    const affectedSlots = [];
    for (const [k, v] of Object.entries(petState.SlotPets)) {
      if (depletedSet.has(String(v))) {
        const sid = toInt(k, 0);
        if (sid >= 1 && sid <= 6) affectedSlots.push(sid);
        delete petState.SlotPets[k];
      }
    }
    if (petState.CombatPetId && depletedSet.has(String(petState.CombatPetId))) {
      petState.CombatPetId = "";
    }
    save_feature_state(conn, playerId, "pet", petState);
    const petModels = getLuaItems("PetModel.lua");
    const rewards = [];
    for (const ce of cBatch.consumedEntries) {
      const pm = petModels[String(ce.item?.ModelId)] || {};
      for (let u = 0; u < ce.consumed; u++) {
        rewards.push(
          rewardOrFallback(pm.output, {
            PlayerAttr: [
              { ResourceTypeSub: 2404, Num: 200 },
              { ResourceTypeSub: 2403, Num: 300 },
            ],
          }),
        );
      }
    }
    const av = rewards.length > 0 ? (grant_reward_list(conn, playerId, rewards, ctx) || {}) : {};
    mergeAvatarDiff(av, petAvatar);
    if (affectedSlots.length > 0) {
      if (typeof ctx?.recalc_player_slots === "function") {
        const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, { slotIds: affectedSlots });
        av.SlotInfo = slots;
        av.FAP = totalFap;
      } else if (typeof ctx?.build_slot_info === "function") {
        av.SlotInfo = ctx.build_slot_info(conn, playerId, affectedSlots);
      }
    }
    return ok({ BaseGetGameResourceList: rewards }, av);
  }

  if (method === "petrebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const targetId = ids[0] || "";
    const pet = petState.Pets.find((p) => String(p.Id) === targetId);
    const petModels = getLuaItems("PetModel.lua");
    const petLvs = getLuaItems("PetLvRelation.lua");
    const rebirthCfg = getLuaItems("PetRebirthRelation.lua");
    let spendAv = {};
    const petDeltaAv = {};
    let grantedRebornDebris = false;
    const affectedSlots = [];
    const rewards = [];
    if (pet) {
      const pm = petModels[String(pet.ModelId)] || {};
      const quality = toInt(pm.quality, 10);
      const oldLv = Math.max(1, toInt(pet.Lv, 1));
      const usedTal = (pet.TalentInfoList || []).reduce((s, t) => s + toInt(t.TalentNum, 0), 0);
      const qMap = rebirthCfg[String(quality)] || {};
      const exactCost = toInt(qMap[String(usedTal)]?.useDiamond, -1);
      const diamondCost = exactCost >= 0 ? exactCost : (oldLv > 1 || usedTal > 0 ? 100 : 0);
      if (diamondCost > 0) {
        const [okSpend, spent] = spend_currency(conn, playerId, "diamond", diamondCost);
        if (!okSpend) return err("Kim Cương không đủ để trùng sinh Sủng Vật");
        spendAv = spent || {};
      }
      const baseExp = toInt(petLvs[String(oldLv)]?.baseExpTotal, Math.max(0, (oldLv - 1) * 500));
      const refundExp = Math.max(500, Math.ceil(baseExp * Number(pm.expR ?? 1)));
      rewards.push({
        PlayerAttr: [
          { ResourceTypeSub: 1112, Num: Math.max(20000, usedTal * 25000) },
          { ResourceTypeSub: 2403, Num: refundExp },
        ],
      });
      if (pm.rebornOutput && String(pm.rebornOutput) !== "0") {
        const rbOut = parse_resource_str_to_reward(String(pm.rebornOutput));
        if (Object.keys(rbOut).length > 0) {
          rewards.push(rbOut);
          grantedRebornDebris = true;
        }
      }
      if (grantedRebornDebris) {
        const cRes = consumeStackedEntity(conn, playerId, "Pet", pet.Id, 1, {
          stateObj: petState,
          autoSave: false,
          avatar: petDeltaAv,
        });
        if (cRes.depleted) {
          for (const [k, v] of Object.entries(petState.SlotPets)) {
            if (String(v) === String(pet.Id)) {
              const sid = toInt(k, 0);
              if (sid >= 1 && sid <= 6) affectedSlots.push(sid);
              delete petState.SlotPets[k];
            }
          }
          if (String(petState.CombatPetId || "") === String(pet.Id)) petState.CombatPetId = "";
        }
      } else {
        splitStackForSingleUse(conn, playerId, "Pet", pet.Id, {
          stateObj: petState,
          autoSave: false,
          avatar: petDeltaAv,
          emitTarget: false,
        });
        pet.Lv = 1;
        pet.Layer = 0;
        pet.CanUseTalNum = 0;
        pet.TotalNum = 0;
        pet.BuffId = 0;
        pet.TalentInfoList = [];
        pet.Num = 1;
        mergeAvatarEntity(petDeltaAv, "ModPet", pet, "Id");
        for (const [k, v] of Object.entries(petState.SlotPets)) {
          if (String(v) === String(pet.Id)) {
            const sid = toInt(k, 0);
            if (sid >= 1 && sid <= 6) affectedSlots.push(sid);
          }
        }
      }
      save_feature_state(conn, playerId, "pet", petState);
    } else {
      return err("Không tìm thấy Sủng Vật để trùng sinh");
    }
    const av = grant_reward_list(conn, playerId, rewards, ctx) || {};
    mergeAvatarDiff(av, spendAv);
    mergeAvatarDiff(av, petDeltaAv);
    if (affectedSlots.length > 0) {
      if (typeof ctx?.recalc_player_slots === "function") {
        const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, { slotIds: affectedSlots });
        av.SlotInfo = slots;
        av.FAP = totalFap;
      } else if (typeof ctx?.build_slot_info === "function") {
        av.SlotInfo = ctx.build_slot_info(conn, playerId, affectedSlots);
      }
    }
    return ok({ PetInfo: pet || null, BaseGetGameResourceList: rewards }, av);
  }

  return null;
}

function handlePetShop(conn, playerId, method, data, ctx) {
  const now = nowTs();
  const state = load_feature_state(conn, playerId, "v600_pet_shop", () => ({
    FreeCount: 5,
    RefreshCount: 0,
    MaxRefreshCount: 20,
    LastFreshDate: now + 7200,
    Revision: 0,
    PetShopGoodsList: buildPetShopList(0),
  }));
  if (temp_unlimited_config.is_unlimited()) {
    state.FreeCount = Math.max(99, toInt(state.FreeCount, 99));
  }
  if (
    !Array.isArray(state.PetShopGoodsList) ||
    state.PetShopGoodsList.length === 0 ||
    !state.PetShopGoodsList[0]?.OutResourceStr ||
    state.PetShopGoodsList.some((g) => toInt(g.SellTypeId, 0) === 1123) ||
    !state.PetShopGoodsList.some((g) => toInt(g.GoodsModelId, 0) === 16050096)
  ) {
    state.PetShopGoodsList = buildPetShopList(toInt(state.Revision, 0));
  }

  state.SurplusRefreshNum = Math.max(0, toInt(state.MaxRefreshCount, 20) - toInt(state.RefreshCount, 0));

  if (method === "getinfo") {
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    return ok(state);
  }

  if (method === "refreshtgoodslist") {
    const payType = toInt(arg(data, 0, 1), 1);
    const petCfg = getLuaSingleCfg("PetConfig.lua");
    const refreshRes = String(petCfg.refreshUseResource || "1605,16050010,1");
    const refreshDiamond = Math.max(1, toInt(petCfg.refreshUseDiamond, 20));
    let av = {};
    if (payType === 1) {
      if (state.FreeCount > 0) {
        state.FreeCount -= 1;
      } else {
        const [okSpend, spentAv, spendErr] = spend_resource_str(conn, playerId, refreshRes, ctx);
        if (!okSpend) return err(spendErr || "Đã hết lượt làm mới miễn phí");
        av = spentAv;
      }
    } else if (payType === 2) {
      const [okSpend, spentAv, spendErr] = spend_resource_str(conn, playerId, refreshRes, ctx);
      if (!okSpend) return err(spendErr || "Không đủ Lệnh Làm Mới");
      av = spentAv;
    } else if (payType === 3) {
      const [okSpend, spentAv] = spend_currency(conn, playerId, "diamond", refreshDiamond);
      if (!okSpend) return err("Kim Cương không đủ", spentAv);
      av = spentAv;
    }
    state.Revision = toInt(state.Revision, 0) + 1;
    state.RefreshCount = toInt(state.RefreshCount, 0) + 1;
    state.SurplusRefreshNum = Math.max(0, toInt(state.MaxRefreshCount, 20) - toInt(state.RefreshCount, 0));
    state.LastFreshDate = now + toInt(petCfg.freeRefreshCD, 7200);
    state.PetShopGoodsList = buildPetShopList(state.Revision);
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    return ok(state, av);
  }

  if (method === "petshopbuygoods") {
    const goodsId = toInt(arg(data, 0, 1), 1);
    const item = (state.PetShopGoodsList || []).find((g) => toInt(g.Id, 0) === goodsId);
    if (!item) return err("Không tìm thấy vật phẩm trong Cửa Hàng Sủng Vật");
    if (toInt(item.IsSell, 0) === 1) return err("Vật phẩm đã bán");

    const sellType = toInt(item.SellTypeId ?? item.BuyResourceTypeSub, 2404);
    const price = Math.max(0, toInt(item.BuyNum ?? item.CurrPrice, 0));
    let spendAv = {};
    if (price > 0) {
      if (sellType === 1111) {
        const [okSpend, spent] = spend_currency(conn, playerId, "diamond", price);
        if (!okSpend) return err("Không đủ Kim Cương", spent);
        spendAv = spent || {};
      } else if (sellType === 2404 || sellType === 1123) {
        const [okSpend, spent] = spend_wallet(conn, playerId, "PetCoin", price);
        if (!okSpend) return err("Không đủ Xu Sủng Vật");
        spendAv = spent || {};
      }
    }

    item.IsSell = 1;
    item.BuyCount = toInt(item.BuyCount, 0) + 1;
    const reward = {
      Goods: [{
        ResourceTypeSub: toInt(item.ResourceTypeSub, RESOURCETYPE_SUB.ePetDebris),
        GoodsModelId: toInt(item.GoodsModelId, 15070601),
        ModelId: toInt(item.GoodsModelId, 15070601),
        Num: toInt(item.Num, 5),
        Count: toInt(item.Num, 5),
      }],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, spendAv);
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    return ok({ BaseGetGameResourceList: [reward], PetShopGoodsList: state.PetShopGoodsList }, av);
  }
  return null;
}

const TEAMHUNT_PET_IDS = [24010601, 24010602, 24010603, 24010604, 24010605, 24010606, 24010607, 24010501];

function buildTeamHuntDefaultTargets() {
  return [
    { Id: 1, Name: "Yêu Lang Vương", Lv: 50, HeroModelId: 12011004, HeadImageId: 12011004, FashionModelId: 0, PVPInterLv: 1, ServerName: "S1 - Khuyển Dạ Xoa", ModelId: 24010401, FAP: 18000, FightOrder: 1 },
    { Id: 2, Name: "Bạch Hổ Thần", Lv: 55, HeroModelId: 12012005, HeadImageId: 12012005, FashionModelId: 0, PVPInterLv: 2, ServerName: "S1 - Khuyển Dạ Xoa", ModelId: 24010501, FAP: 26000, FightOrder: 2 },
    { Id: 3, Name: "Thiên Chiếu Hộ Vệ", Lv: 60, HeroModelId: 12013005, HeadImageId: 12013005, FashionModelId: 0, PVPInterLv: 3, ServerName: "S1 - Khuyển Dạ Xoa", ModelId: 24010601, FAP: 35000, FightOrder: 3 },
  ];
}

function buildTeamHuntDefaultBase() {
  return {
    FightCount: 5,
    BuyFightCount: 0,
    RefreshCount: 5,
    IsAllInviteFlg: 0,
    HuntInfo: {
      PetId: 24010601,
      Difficulty: 1,
      TargetInfo: buildTeamHuntDefaultTargets(),
    },
  };
}

function makeTeamHuntMember(conn, playerId, order = 1, isLeader = 1) {
  const p = getPlayerRow(conn, playerId);
  return {
    PlayerId: playerId,
    Name: String(p.player_name || "Chiến Binh"),
    Lv: toInt(p.lv, 50),
    FAP: toInt(p.fap, 50000),
    HeadImageId: toInt(p.head_image_id, 12010001),
    FashionModelId: toInt(p.fashion_model_id, 0),
    FightOrder: order,
    IsLeader: isLeader,
  };
}

function handleTeamHunt(conn, playerId, method, data, ctx) {
  const now = nowTs();
  const sid = mp.getPlayerServerId(conn, playerId);
  const pidStr = String(playerId);
  const p = getPlayerRow(conn, playerId);
  const state = load_feature_state(conn, playerId, "v600_teamhunt", () => ({
    Base: buildTeamHuntDefaultBase(),
    Team: [],
    TeamId: "",
    LastFight: null,
  }));
  if (!state.Base) state.Base = buildTeamHuntDefaultBase();
  if (!state.Base.HuntInfo || typeof state.Base.HuntInfo !== "object") {
    state.Base.HuntInfo = buildTeamHuntDefaultBase().HuntInfo;
  }
  if (!toInt(state.Base.HuntInfo.PetId, 0) || !TEAMHUNT_PET_IDS.includes(toInt(state.Base.HuntInfo.PetId, 0))) {
    state.Base.HuntInfo.PetId = 24010601;
  }
  if (!Array.isArray(state.Base.HuntInfo.TargetInfo) || state.Base.HuntInfo.TargetInfo.length === 0 || !state.Base.HuntInfo.TargetInfo[0]?.Lv) {
    state.Base.HuntInfo.TargetInfo = buildTeamHuntDefaultTargets();
  }
  if (!Array.isArray(state.Team)) state.Team = [];
  if (typeof state.TeamId !== "string") state.TeamId = toStr(state.TeamId, "");

  const loadSharedTeamHunt = () => {
    const sh = mp.loadSharedState(conn, mp.serverScope(sid), "shared_teamhunt", () => ({
      rooms: [],
      invitesByPlayer: {},
    }));
    if (!Array.isArray(sh.rooms)) sh.rooms = [];
    if (!sh.invitesByPlayer || typeof sh.invitesByPlayer !== "object") sh.invitesByPlayer = {};
    return sh;
  };

  if (method === "getinfo") {
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ Info: state.Base, TeamInfo: { TeamInfo: state.Team } });
  }

  if (method === "getmyteaminfo") {
    const val = { TeamsInfo: state.Team };
    if (state.LastFight) Object.assign(val, state.LastFight);
    return ok(val);
  }

  if (method === "creatteams" || method === "interteam") {
    const shared = loadSharedTeamHunt();
    const targetTeamId = method === "interteam" ? toStr(arg(data, 0, "")) : "";
    let joinedRoom = null;
    if (method === "interteam" && targetTeamId) {
      joinedRoom = shared.rooms.find((r) => String(r?.RoomId) === targetTeamId) || null;
      if (Array.isArray(shared.invitesByPlayer[pidStr])) {
        shared.invitesByPlayer[pidStr] = shared.invitesByPlayer[pidStr].filter(
          (inv) => String(inv?.TeamId ?? inv?.RoomId ?? "") !== targetTeamId,
        );
      }
    }
    if (joinedRoom && Array.isArray(joinedRoom.Members)) {
      if (!joinedRoom.Members.some((m) => String(m.PlayerId) === pidStr) && joinedRoom.Members.length < 3) {
        joinedRoom.Members.push(makeTeamHuntMember(conn, playerId, joinedRoom.Members.length + 1, 0));
      }
      state.TeamId = String(joinedRoom.RoomId);
      state.Team = joinedRoom.Members;
    } else {
      const teamId = targetTeamId || state.TeamId || nextNumericEntityId("89");
      state.TeamId = teamId;
      state.Team = [makeTeamHuntMember(conn, playerId, 1, 1)];
      const existingIdx = shared.rooms.findIndex((r) => String(r?.RoomId) === teamId);
      const roomObj = { RoomId: teamId, LeaderId: pidStr, Members: state.Team, UpdatedAt: now };
      if (existingIdx >= 0) shared.rooms[existingIdx] = roomObj;
      else shared.rooms.unshift(roomObj);
      if (shared.rooms.length > 50) shared.rooms = shared.rooms.slice(0, 50);
    }
    mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ TeamId: state.TeamId, TeamInfo: state.Team, TeamsInfo: state.Team });
  }

  if (method === "exitteam" || method === "dismissteam") {
    state.Team = [];
    state.LastFight = null;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({});
  }

  if (method === "kickoutteam") {
    const targetId = toStr(arg(data, 0, ""));
    state.Team = state.Team.filter((m) => String(m.PlayerId) !== targetId);
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ TeamInfo: state.Team });
  }

  if (method === "changefightorder") {
    state.Team.forEach((m, idx) => { m.FightOrder = idx + 1; });
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ TeamsInfo: { TeamInfo: state.Team } });
  }

  if (method === "bugfightcount") {
    const cnt = Math.max(1, toInt(arg(data, 0, 1), 1));
    const buyTbl = getLuaItems("TeamhuntBuyhunttimesRelation.lua");
    const curBought = toInt(state.Base.BuyFightCount, 0);
    let totalDiamond = 0;
    for (let i = 1; i <= cnt; i++) {
      const row = buyTbl[String(curBought + i)] || buyTbl[String(Math.min(8, curBought + i))];
      totalDiamond += Math.max(100, toInt(row?.useDiamond, (curBought + i) * 500));
    }
    const [okSpend, spendAv] = spend_currency(conn, playerId, "diamond", totalDiamond);
    if (!okSpend) return err("Kim Cương không đủ để mua lượt Săn Bắt");
    state.Base.FightCount = toInt(state.Base.FightCount, 0) + cnt;
    state.Base.BuyFightCount = curBought + cnt;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ FightCount: state.Base.FightCount, BuyFightCount: state.Base.BuyFightCount }, spendAv);
  }

  if (method === "refreshtamhunt") {
    const thCfg = getLuaSingleCfg("TeamhuntConfig.lua");
    let spendAv = {};
    if (toInt(state.Base.RefreshCount, 0) > 0) {
      state.Base.RefreshCount = toInt(state.Base.RefreshCount, 0) - 1;
    } else {
      const cost = Math.max(1, toInt(thCfg.refreshUseDiamond, 150));
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", cost);
      if (!okSpend) return err("Kim Cương không đủ để làm mới Săn Bắt");
      spendAv = spent || {};
    }
    const curIdx = Math.max(0, TEAMHUNT_PET_IDS.indexOf(toInt(state.Base.HuntInfo.PetId, 24010601)));
    state.Base.HuntInfo.PetId = TEAMHUNT_PET_IDS[(curIdx + 1) % TEAMHUNT_PET_IDS.length];
    state.Base.HuntInfo.Difficulty = ((toInt(state.Base.HuntInfo.Difficulty, 1)) % 3) + 1;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok(state.Base, spendAv);
  }

  if (method === "updateallinviteflag") {
    state.Base.IsAllInviteFlg = toInt(arg(data, 0, 0), 0) ? 1 : 0;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ IsAllInviteFlg: state.Base.IsAllInviteFlg });
  }

  if (method === "getfriendsorguildmembers") {
    const inbox = mp.loadFriendInbox(conn, playerId);
    const friendIds = (Array.isArray(inbox.friendIds) ? inbox.friendIds : []).map(String).filter((id) => id && id !== pidStr);
    const { guild } = mp.getPlayerGuild(conn, playerId, sid);
    const guildIds = (Array.isArray(guild?.Members) ? guild.Members : [])
      .map((m) => String(m?.PlayerId || ""))
      .filter((id) => id && id !== pidStr);
    const cardsMap = mp.getSocialPlayerCardsBatch(conn, [...friendIds, ...guildIds]);
    const bots = rank_fixtures();
    const friendList = friendIds.map((id) => cardsMap.get(id)).filter(Boolean);
    for (const b of bots.slice(0, 3)) {
      if (friendList.length >= 3) break;
      friendList.push(b);
    }
    const guildList = guildIds.map((id) => cardsMap.get(id)).filter(Boolean);
    for (const b of bots.slice(3, 6)) {
      if (guildList.length >= 3) break;
      guildList.push(b);
    }
    return ok({
      FriendPlayer: friendList,
      GuildPlayer: guildList,
    });
  }

  if (method === "getinviteinfo") {
    const shared = loadSharedTeamHunt();
    const rawList = Array.isArray(shared.invitesByPlayer[pidStr]) ? shared.invitesByPlayer[pidStr] : [];
    const validList = rawList.filter((inv) => inv && now - toInt(inv.Time, now) <= 1800);
    if (validList.length !== rawList.length) {
      shared.invitesByPlayer[pidStr] = validList;
      mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
    }
    return ok({ InviteInfo: validList });
  }

  if (["inviteall", "invitefriends", "invitefriendsforonekey"].includes(method)) {
    const shared = loadSharedTeamHunt();
    if (!state.TeamId) {
      state.TeamId = nextNumericEntityId("89");
    }
    if (state.Team.length === 0) {
      state.Team = [makeTeamHuntMember(conn, playerId, 1, 1)];
    }
    const existingIdx = shared.rooms.findIndex((r) => String(r?.RoomId) === String(state.TeamId));
    const roomObj = { RoomId: state.TeamId, LeaderId: pidStr, Members: state.Team, UpdatedAt: now };
    if (existingIdx >= 0) shared.rooms[existingIdx] = roomObj;
    else shared.rooms.unshift(roomObj);
    if (shared.rooms.length > 50) shared.rooms = shared.rooms.slice(0, 50);
    save_feature_state(conn, playerId, "v600_teamhunt", state);

    const inbox = mp.loadFriendInbox(conn, playerId);
    const friendIds = (Array.isArray(inbox.friendIds) ? inbox.friendIds : []).map(String);
    const friendSet = new Set(friendIds);
    const { guild } = mp.getPlayerGuild(conn, playerId, sid);
    const guildIds = (Array.isArray(guild?.Members) ? guild.Members : []).map((m) => String(m?.PlayerId || ""));

    const targetSet = new Set(parseIdList(arg(data, 0, [])));
    if (method === "invitefriendsforonekey" || (method === "invitefriends" && targetSet.size === 0)) {
      for (const fid of friendIds) if (fid) targetSet.add(fid);
      for (const gid of guildIds) if (gid) targetSet.add(gid);
    } else if (method === "inviteall") {
      for (const fid of friendIds) if (fid) targetSet.add(fid);
      for (const gid of guildIds) if (gid) targetSet.add(gid);
      const realPeers = mp.listRealPlayers(conn, { serverId: sid, excludePlayerId: playerId, limit: 30 });
      for (const rp of realPeers) {
        if (rp?.PlayerId) targetSet.add(String(rp.PlayerId));
      }
    }

    let invitedCount = 0;
    const petModelId = toInt(state.Base?.HuntInfo?.PetId, 24010601);
    for (const tid of targetSet) {
      if (!tid || tid === pidStr || mp.isBotPlayerId(tid)) continue;
      const curList = Array.isArray(shared.invitesByPlayer[tid]) ? shared.invitesByPlayer[tid] : [];
      const filtered = curList.filter(
        (inv) => inv && String(inv.LeaderId ?? inv.PlayerId) !== pidStr && now - toInt(inv.Time, now) <= 1800,
      );
      filtered.unshift({
        TeamId: state.TeamId,
        RoomId: state.TeamId,
        PlayerId: pidStr,
        LeaderId: pidStr,
        Name: String(p.player_name || "Chiến Binh"),
        LeaderName: String(p.player_name || "Chiến Binh"),
        Lv: toInt(p.lv, 50),
        FAP: toInt(p.fap, 50000),
        HeadImageId: toInt(p.head_image_id, 12010001),
        FashionModelId: toInt(p.fashion_model_id, 0),
        PVPInterLv: 0,
        PetModelId: petModelId,
        IsFriend: friendSet.has(tid) ? 1 : 0,
        IsTeamhuntHelp: 0,
        Time: now,
      });
      shared.invitesByPlayer[tid] = filtered.slice(0, 15);
      invitedCount += 1;
    }
    mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
    return ok({ Invited: invitedCount, TeamId: state.TeamId });
  }

  if (method === "testadd") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const amount = Math.max(1, toInt(arg(data, 1, 500), 500));
    const nextExp = updateWallet(conn, playerId, "PetEXP", amount);
    return ok({ PetEXP: nextExp }, { PetEXP: nextExp });
  }

  if (["fight", "fightformatch", "fightforhighmatch"].includes(method)) {
    const thCfg = getLuaSingleCfg("TeamhuntConfig.lua");
    let spendAv = {};
    if (!temp_unlimited_config.is_unlimited() && toInt(state.Base.FightCount, 0) <= 0) {
      return err("Đã hết lượt Săn Bắt Sủng Vật hôm nay");
    }
    if (method === "fightforhighmatch") {
      const matchDiamond = Math.max(1, toInt(thCfg.diamondMatch, 200));
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", matchDiamond);
      if (!okSpend) return err("Kim Cương không đủ để ghép đội cao cấp");
      spendAv = spent || {};
    }
    if (state.Team.length === 0) {
      state.Team = [makeTeamHuntMember(conn, playerId, 1, 1)];
    }
    const bots = rank_fixtures();
    while (state.Team.length < 3) {
      const b = bots[state.Team.length];
      state.Team.push({
        PlayerId: b.PlayerId,
        Name: b.Name,
        Lv: b.Lv,
        FAP: b.FAP,
        HeadImageId: b.HeadImageId,
        FashionModelId: 0,
        FightOrder: state.Team.length + 1,
        IsLeader: 0,
      });
    }
    const roundFight = _round32g_fight_info(conn, playerId, ctx, 12011004, 15000, false, false, "teamhunt", 1);
    const roundEntry = { ...roundFight, IsWinFight: 1 };
    const reward = {
      PlayerAttr: [
        { ResourceTypeSub: 2404, Num: 150 },
        { ResourceTypeSub: 2403, Num: 250 },
      ],
      Goods: [
        { ResourceTypeSub: RESOURCETYPE_SUB.ePetDebris, GoodsModelId: 15070601, ModelId: 15070601, Num: 3, Count: 3 },
        { ResourceTypeSub: 1605, GoodsModelId: 16050096, ModelId: 16050096, Num: 450, Count: 450 },
      ],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, spendAv);
    const fightPayload = {
      IsWin: 1,
      IsWinFight: true,
      FightInfo: [roundEntry, roundEntry, roundEntry],
      TargetCsHp: [10000, 0, 10000, 0, 10000, 0],
      TargetTotalHp: [10000, 10000, 10000, 10000, 10000, 10000],
      BaseGetGameResourceList: [reward],
    };
    state.Base.FightCount = Math.max(0, toInt(state.Base.FightCount, 5) - 1);
    state.LastFight = fightPayload;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    if (method === "fight") {
      return ok(fightPayload, av);
    }
    return ok({ TeamsInfo: state.Team, FightInfo: fightPayload, BaseGetGameResourceList: [reward] }, av);
  }

  return null;
}

// ============================================================================
// 2. ZHENJUE (YÊU HỒN) EXPANSION
// ============================================================================

function loadZhenjueState(conn, playerId) {
  const st = load_feature_state(conn, playerId, "v600_zhenjue", () => ({ Items: [], SlotZhenjue: {} }));
  if (!Array.isArray(st.Items)) st.Items = [];
  st.Items = st.Items.map((z) => ({
    ...z,
    Step: toInt(z?.Step, 0),
    UpAttrRecord: toInt(z?.UpAttrRecord, 0),
    UpAttrData: z?.UpAttrData && typeof z.UpAttrData === "object" ? z.UpAttrData : {},
    UpAttrDataTemp: z?.UpAttrDataTemp && typeof z.UpAttrDataTemp === "object" ? z.UpAttrDataTemp : {},
    Num: normStackNum(z?.Num, 1),
  }));
  if (!st.SlotZhenjue || typeof st.SlotZhenjue !== "object") st.SlotZhenjue = {};
  return st;
}

function handleZhenjue(conn, playerId, module, method, data, ctx) {
  const st = loadZhenjueState(conn, playerId);

  if (module === "zhenjue" && method === "testadd") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const modelId = toInt(arg(data, 0, 18010101), 18010101);
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let created = null;
    const createdList = [];
    for (let i = 0; i < count; i++) {
      created = { Id: nextNumericEntityId("7"), ModelId: modelId, Step: 0, UpAttrRecord: 0, UpAttrData: {}, TempUpAttrData: {} };
      st.Items.push(created);
      createdList.push(created);
    }
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    return ok({ ZhenjueInfo: created, Items: createdList }, { ZhenjueInfo: createdList });
  }

  if (module === "zhenjue" && method === "stepup") {
    const entityId = toStr(arg(data, 1, ""));
    const consumeIds = parseIdList(arg(data, 2, []));
    const itemsById = new Map();
    for (const z of st.Items) {
      if (z && z.Id !== undefined && z.Id !== null) {
        itemsById.set(String(z.Id), z);
      }
    }
    const target = entityId ? itemsById.get(entityId) : null;
    if (!target) {
      return err("Không tìm thấy Yêu Hồn để đột phá");
    }
    const nextStep = toInt(target.Step, 0) + 1;
    const stepTbl = getLuaItems("ZhenjueStepRelation.lua");
    const modelStepMap = stepTbl[String(target.ModelId)] || null;
    const stepRow = modelStepMap?.[String(nextStep)] || null;
    if (modelStepMap && !stepRow) {
      return err("Yêu Hồn đã đạt cấp đột phá tối đa");
    }
    const needDupes = Math.max(0, toInt(stepRow?.num, 0));

    const equippedZjIds = new Set();
    if (st.SlotZhenjue && typeof st.SlotZhenjue === "object") {
      for (const arr of Object.values(st.SlotZhenjue)) {
        if (!Array.isArray(arr)) continue;
        for (const zid of arr) {
          if (isValidEntityId(zid)) equippedZjIds.add(String(zid));
        }
      }
    }

    const targetIdStr = String(target.Id);
    const targetModelId = toInt(target.ModelId, 0);
    const consumeQtyById = new Map();
    let totalValidUnits = 0;
    for (const cid of consumeIds) {
      if (totalValidUnits >= needDupes) break;
      if (!cid || cid === targetIdStr || equippedZjIds.has(cid)) continue;
      const mat = itemsById.get(cid);
      if (!mat || toInt(mat.ModelId, 0) !== targetModelId) continue;
      const avail = normStackNum(mat.Num, 1) - (consumeQtyById.get(cid) || 0);
      if (avail <= 0) continue;
      const take = Math.min(avail, needDupes - totalValidUnits);
      consumeQtyById.set(cid, (consumeQtyById.get(cid) || 0) + take);
      totalValidUnits += take;
    }

    if (!temp_unlimited_config.is_unlimited() && needDupes > 0 && totalValidUnits < needDupes) {
      return err(`Cần ${needDupes} Yêu Hồn cùng loại để đột phá`);
    }
    const consumeStr = stepRow ? String(stepRow.consume || "") : "1112,0,50000";
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, consumeStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu đột phá Yêu Hồn");

    const zjAvatar = {};
    if (consumeQtyById.size > 0) {
      consumeStackedEntityBatch(conn, playerId, "Zhenjue", consumeQtyById, { stateObj: st, autoSave: false, avatar: zjAvatar });
    }
    splitStackForSingleUse(conn, playerId, "Zhenjue", targetIdStr, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
    target.Step = nextStep;
    target.UpAttrRecord = toInt(target.UpAttrRecord, 0);
    target.Num = 1;
    mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ ...zjAvatar, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(target, av);
  }

  if (module === "zhenjue" && method === "zhenjuerebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const target = st.Items.find((z) => String(z.Id) === ids[0]);
    if (!target) return err("Không tìm thấy Yêu Hồn để trùng sinh");
    let spendAv = {};
    const zjAvatar = {};
    const zjModels = getLuaItems("ZhenjueModel.lua");
    const rbTbl = getLuaItems("ZhenjueRebirthRelation.lua");
    const colorLv = toInt(zjModels[String(target.ModelId)]?.colorLV, 5);
    const useDiamond = Math.max(0, toInt(rbTbl[String(colorLv)]?.useDiamond, 0));
    if (useDiamond > 0) {
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", useDiamond);
      if (!okSpend) return err("Kim Cương không đủ để trùng sinh Yêu Hồn");
      spendAv = spent || {};
    }
    splitStackForSingleUse(conn, playerId, "Zhenjue", target.Id, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
    target.Step = 0;
    target.UpAttrRecord = 0;
    target.UpAttrData = {};
    target.TempUpAttrData = {};
    target.Num = 1;
    mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const reward = buildBasicReward(15000, 15060001, 5, RESOURCETYPE_SUB.eNewZhenJueDebris);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, spendAv);
    mergeAvatarDiff(av, zjAvatar);
    if (typeof ctx.recalc_player_slots === "function") {
      const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId);
      av.SlotInfo = slots;
      av.FAP = totalFap;
    }
    return ok({ ZhenjueInfo: target, BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "zhenjue" && method === "zhenjuerefine") {
    const rawIds = parseIdList(arg(data, 0, []));
    const equippedZjIds = new Set();
    for (const arr of Object.values(st.SlotZhenjue || {})) {
      if (Array.isArray(arr)) {
        for (const zid of arr) if (isValidEntityId(zid)) equippedZjIds.add(String(zid));
      }
    }
    const zjAvatar = {};
    const cBatch = consumeStackedEntityBatch(
      conn,
      playerId,
      "Zhenjue",
      rawIds.filter((id) => !equippedZjIds.has(String(id))),
      { stateObj: st, autoSave: false, avatar: zjAvatar },
    );
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const cnt = cBatch.totalConsumed;
    if (cnt <= 0) return err("Không có Yêu Hồn hợp lệ để phân giải");
    const reward = buildBasicReward(cnt * 10000, 15060001, cnt * 3, RESOURCETYPE_SUB.eNewZhenJueDebris);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, zjAvatar);
    return ok({ BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "zhenjueextra") {
    const entityId = toStr(arg(data, 0, ""));
    let target = st.Items.find((z) => String(z.Id) === entityId);
    if (!target) {
      return err("Không tìm thấy Yêu Hồn");
    }
    if (!target.UpAttrData || typeof target.UpAttrData !== "object") target.UpAttrData = {};
    if (!target.TempUpAttrData || typeof target.TempUpAttrData !== "object") target.TempUpAttrData = {};

    if (method === "getextrainfo") {
      return ok({ Zhenjue: target, ExtraCount: 0 });
    }
    if (method === "extra") {
      const washType = Math.max(1, Math.min(3, toInt(arg(data, 1, 1), 1)));
      const times = Math.max(1, Math.min(20, toInt(arg(data, 2, 1), 1)));
      const zjCfg = getLuaSingleCfg("ZhenjueConfig.lua");
      const costStr =
        washType === 3
          ? String(zjCfg.upAttrUse3 || "1605,16050094,1")
          : washType === 2
            ? String(zjCfg.upAttrUse2 || "1605,16050034,1||1111,0,5")
            : String(zjCfg.upAttrUse1 || "1605,16050034,1||1112,0,3000");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, costStr, ctx, times);
      if (!okSpend) return err(spendErr || "Không đủ nguyên liệu tẩy luyện Yêu Hồn");

      const zjAvatar = {};
      splitStackForSingleUse(conn, playerId, "Zhenjue", target.Id, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
      target.Num = 1;
      target.TempUpAttrData = {
        "201": toInt(target.UpAttrData["201"], 0) + 120 * times, // HP
        "202": toInt(target.UpAttrData["202"], 0) + 30 * times,  // AP
        "203": toInt(target.UpAttrData["203"], 0) + 15 * times,  // DEF
      };
      mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
      save_feature_state(conn, playerId, "v600_zhenjue", st);
      return ok({ Zhenjue: target }, mergeAvatarDiff(zjAvatar, spendAv));
    }
    if (method === "save") {
      const zjAvatar = {};
      if (Object.keys(target.TempUpAttrData).length > 0) {
        splitStackForSingleUse(conn, playerId, "Zhenjue", target.Id, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
        target.Num = 1;
        target.UpAttrData = { ...target.TempUpAttrData };
        target.TempUpAttrData = {};
        mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
      }
      save_feature_state(conn, playerId, "v600_zhenjue", st);
      const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
        ? ctx.recalc_player_slots(conn, playerId)
        : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
      return ok({ Zhenjue: target }, { ...zjAvatar, SlotInfo: slots, FAP: totalFap });
    }
  }

  if (module === "slot" && method === "onekeyzhenjuecombat") {
    const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
    const mapObj = parseJsonMaybe(arg(data, 1, "{}"), {});
    const arr = Array.isArray(st.SlotZhenjue[String(slotId)]) ? [...st.SlotZhenjue[String(slotId)]] : [];
    while (arr.length < 6) arr.push(EMPTY_ENTITY_ID);
    const entries = Array.isArray(mapObj)
      ? mapObj.map((zjId, idx) => [idx, zjId])
      : Object.entries(mapObj || {}).map(([subIdx, zjId]) => [toInt(subIdx, 1) - 1, zjId]);
    const zjAvatar = {};
    for (const [rawIdx, zjId] of entries) {
      const i = Math.max(0, Math.min(5, toInt(rawIdx, 0)));
      const newId = isValidEntityId(zjId) ? String(zjId) : EMPTY_ENTITY_ID;
      // Clear from any other slot/position if swapping an already-equipped Yêu Hồn
      if (newId !== EMPTY_ENTITY_ID) {
        splitStackForSingleUse(conn, playerId, "Zhenjue", newId, { stateObj: st, autoSave: false, avatar: zjAvatar });
        for (const [, otherArr] of Object.entries(st.SlotZhenjue || {})) {
          if (!Array.isArray(otherArr)) continue;
          for (let j = 0; j < otherArr.length; j++) {
            if (String(otherArr[j]) === newId) {
              otherArr[j] = EMPTY_ENTITY_ID;
            }
          }
        }
        for (let j = 0; j < arr.length; j++) {
          if (String(arr[j]) === newId) arr[j] = EMPTY_ENTITY_ID;
        }
      }
      arr[i] = newId;
    }
    st.SlotZhenjue[String(slotId)] = arr.slice(0, 6);
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { ...zjAvatar, SlotInfo: slots, FAP: totalFap });
  }

  return null;
}

// ============================================================================
// 3. DEMON (YÊU HÓA) + DEMON FASHION
// ============================================================================

function handleDemon(conn, playerId, method, data, ctx) {
  const demonState = load_feature_state(conn, playerId, "v600_demon", () => ({ Heroes: {} }));
  if (!demonState.Heroes || typeof demonState.Heroes !== "object") demonState.Heroes = {};

  if (method === "demonlvup") {
    const heroId = toStr(arg(data, 0, ""));
    const consumeIds = parseIdList(arg(data, 1, "[]")).filter((cid) => cid !== heroId);
    if (!heroId) return err("Thiếu ID tướng Yêu Hóa");
    const heroRow = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    const curDemonLv = Math.max(0, toInt(meta.DemonLv, 0));
    const hModel = heroRow ? (HERO_MODELS[heroRow.hero_model_id] || HERO_MODELS[String(heroRow.hero_model_id)] || {}) : {};
    const valueLv = toInt(hModel.valueLv, 15);
    const demonTbl = getLuaItems("DemonModel.lua");
    const demonMap = demonTbl[String(valueLv)] || demonTbl["15"] || {};
    const maxDemonLv = Object.keys(demonMap).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 20);
    if (curDemonLv >= maxDemonLv) {
      meta.DemonLv = maxDemonLv;
      demonState.Heroes[heroId] = meta;
      save_feature_state(conn, playerId, "v600_demon", demonState);
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }
    const nextDemonLv = curDemonLv + 1;
    const dRow = demonMap[String(nextDemonLv)] || null;
    if (!dRow) {
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }
    const needDupes = Math.max(0, toInt(dRow?.useNum, 0));
    const consumeQtyById = new Map();
    let totalAvailDupes = 0;
    for (const cid of consumeIds) {
      if (totalAvailDupes >= needDupes) break;
      const hr = conn.execute("SELECT id, stack_num FROM player_heroes WHERE id = ? AND player_id = ?", [cid, playerId]).fetchone();
      if (!hr) continue;
      const avail = normStackNum(hr.stack_num, 1) - (consumeQtyById.get(cid) || 0);
      if (avail <= 0) continue;
      const take = Math.min(avail, needDupes - totalAvailDupes);
      consumeQtyById.set(cid, (consumeQtyById.get(cid) || 0) + take);
      totalAvailDupes += take;
    }
    if (!temp_unlimited_config.is_unlimited() && needDupes > 0 && totalAvailDupes < needDupes) {
      return err(`Cần ${needDupes} thẻ Tướng cùng loại để Yêu Hóa`);
    }
    const useLvStr = String(dRow?.useLv || "1112,0,100000||1605,16050107,100");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useLvStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu Yêu Hóa");

    const demonAv = {};
    if (consumeQtyById.size > 0) {
      consumeStackedEntityBatch(conn, playerId, "Hero", consumeQtyById, { avatar: demonAv });
    }
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: demonAv });
    meta.DemonLv = nextDemonLv;
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...demonAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ HeroId: heroId, DemonLv: meta.DemonLv }, av);
  }

  if (method === "demonlvupmax") {
    const heroId = toStr(arg(data, 0, ""));
    if (!heroId) return err("Thiếu ID tướng Yêu Hóa");
    const heroRow = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!heroRow) return err("Không tìm thấy Tướng");
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    let curDemonLv = Math.max(0, toInt(meta.DemonLv, 0));
    const hModel = HERO_MODELS[heroRow.hero_model_id] || HERO_MODELS[String(heroRow.hero_model_id)] || {};
    const valueLv = toInt(hModel.valueLv, 15);
    const demonTbl = getLuaItems("DemonModel.lua");
    const demonMap = demonTbl[String(valueLv)] || demonTbl["15"] || {};
    const maxDemonLv = Object.keys(demonMap).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 20);
    if (curDemonLv >= maxDemonLv) {
      meta.DemonLv = maxDemonLv;
      demonState.Heroes[heroId] = meta;
      save_feature_state(conn, playerId, "v600_demon", demonState);
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }

    const isUnlimited = temp_unlimited_config.is_unlimited();
    const heroStep = Math.max(0, toInt(heroRow.step, 0));
    let dupePool = [];
    let totalDupesAvail = 0;
    if (!isUnlimited) {
      const protectedHeroIds = new Set([heroId]);
      for (const sr of conn.execute("SELECT hero_id FROM player_slots WHERE player_id = ?", [playerId]).fetchall() || []) {
        if (sr.hero_id) protectedHeroIds.add(String(sr.hero_id));
      }
      const mateState = load_feature_state(conn, playerId, "mate_slots", () => []);
      if (Array.isArray(mateState)) {
        for (const m of mateState) {
          if (m?.HeroId && String(m.HeroId) !== EMPTY_ENTITY_ID) protectedHeroIds.add(String(m.HeroId));
        }
      } else if (mateState && typeof mateState === "object") {
        for (const m of Object.values(mateState)) {
          if (m?.HeroId && String(m.HeroId) !== EMPTY_ENTITY_ID) protectedHeroIds.add(String(m.HeroId));
        }
      }
      const sameModelRows = conn.execute(
        "SELECT id, stack_num FROM player_heroes WHERE player_id = ? AND hero_model_id = ? ORDER BY lv ASC, step ASC, id ASC",
        [playerId, heroRow.hero_model_id]
      ).fetchall() || [];
      for (const r of sameModelRows) {
        const rid = String(r.id);
        if (protectedHeroIds.has(rid)) continue;
        const cnt = normStackNum(r.stack_num, 1);
        dupePool.push({ id: rid, rem: cnt });
        totalDupesAvail += cnt;
      }
    }

    let levelsDone = 0;
    let stopReason = "";
    let needStepVal = 0;
    let totalSpendAv = {};
    const demonAv = {};
    let dupeCursor = 0;
    const consumedHeroQty = new Map();

    while (curDemonLv < maxDemonLv) {
      const nextLv = curDemonLv + 1;
      const dRow = demonMap[String(nextLv)] || null;
      if (!dRow) break;
      const needHeroStep = Math.max(0, toInt(dRow.needHeroStep, 0));
      if (heroStep < needHeroStep) {
        stopReason = "need_step";
        needStepVal = needHeroStep;
        break;
      }
      const needDupes = Math.max(0, toInt(dRow.useNum, 0));
      if (!isUnlimited && needDupes > 0 && totalDupesAvail < needDupes) {
        stopReason = "no_dupes";
        break;
      }
      const useLvStr = String(dRow.useLv || "1112,0,100000||1605,16050107,100");
      const [okSpend, spendAv] = spend_resource_str(conn, playerId, useLvStr, ctx);
      if (!okSpend) {
        stopReason = "no_resource";
        break;
      }
      totalSpendAv = mergeAvatarDiff(totalSpendAv, spendAv);
      if (!isUnlimited && needDupes > 0) {
        let need = needDupes;
        while (need > 0 && dupeCursor < dupePool.length) {
          const slot = dupePool[dupeCursor];
          if (slot.rem <= 0) { dupeCursor += 1; continue; }
          const take = Math.min(slot.rem, need);
          slot.rem -= take;
          need -= take;
          consumedHeroQty.set(slot.id, (consumedHeroQty.get(slot.id) || 0) + take);
          if (slot.rem <= 0) dupeCursor += 1;
        }
        totalDupesAvail -= needDupes;
      }
      curDemonLv = nextLv;
      levelsDone += 1;
    }

    if (levelsDone === 0) {
      if (stopReason === "need_step") return err(`Cần Đột Phá +${needStepVal} mới có thể Yêu Hóa tiếp`);
      if (stopReason === "no_dupes") return err("Không đủ thẻ Tướng cùng loại để Yêu Hóa");
      if (stopReason === "no_resource") return err("Không đủ nguyên liệu Yêu Hóa");
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }

    const cBatch = consumeStackedEntityBatch(conn, playerId, "Hero", consumedHeroQty, { avatar: demonAv });
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: demonAv });
    meta.DemonLv = curDemonLv;
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...demonAv, SlotInfo: slots, FAP: totalFap }, totalSpendAv);
    return ok({ HeroId: heroId, DemonLv: meta.DemonLv, ConsumedHeroIds: cBatch.depletedIds, LevelsDone: levelsDone }, av);
  }

  if (method === "selectbuff") {
    const heroId = toStr(arg(data, 0, ""));
    const rawBuffs = arg(data, 1, "");
    let buffIds = [];
    if (Array.isArray(rawBuffs)) {
      buffIds = rawBuffs;
    } else if (rawBuffs && typeof rawBuffs === "object") {
      buffIds = Object.values(rawBuffs);
    } else if (typeof rawBuffs === "string") {
      const trimmed = rawBuffs.trim();
      if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        const parsed = parseJsonMaybe(trimmed, []);
        buffIds = Array.isArray(parsed) ? parsed : Object.values(parsed || {});
      } else if (trimmed) {
        buffIds = trimmed.split(",");
      }
    } else if (typeof rawBuffs === "number" && Number.isFinite(rawBuffs) && rawBuffs > 0) {
      buffIds = [rawBuffs];
    }
    const cleanIds = [...new Set(buffIds.map((x) => toInt(x, 0)).filter((n) => n > 0))];
    const buffStr = cleanIds.join(",");
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    meta.DemonBuff = buffStr;
    meta.DemonBuffId = cleanIds[0] || 0;
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : null;
    return ok({ BuffIds: buffStr }, slots ? { SlotInfo: slots } : null);
  }

  if (method === "fashion") {
    const heroId = toStr(arg(data, 0, ""));
    const fashionId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    const dfState = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({ Items: [] }));
    const found = (dfState.Items || []).find((f) => String(f.FashionId) === fashionId);
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    if (isValidEntityId(fashionId)) {
      if (!temp_unlimited_config.is_unlimited() && !found) {
        return err("Bạn chưa sở hữu Thời Trang Yêu Hóa này");
      }
      meta.DemonFashion = fashionId;
      meta.DemonFashionModelId = found ? toInt(found.ModelId, 29010001) : 29010001;
    } else {
      meta.DemonFashion = EMPTY_ENTITY_ID;
      meta.DemonFashionModelId = 0;
    }
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ FashionId: meta.DemonFashion, ModelId: meta.DemonFashionModelId }, { SlotInfo: slots, FAP: totalFap });
  }

  if (method === "fashiondecompose") {
    const delIds = new Set(parseIdList(arg(data, 0, [])));
    const dfState = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({ Items: [] }));
    const removed = (dfState.Items || []).filter((f) => delIds.has(String(f.FashionId)));
    dfState.Items = (dfState.Items || []).filter((f) => !delIds.has(String(f.FashionId)));
    save_feature_state(conn, playerId, "v600_demon_fashions", dfState);
    const dfModels = getLuaItems("DemonFashionModel.lua");
    const rewards = [];
    for (const f of removed) {
      const m = dfModels[String(f.ModelId)] || {};
      rewards.push(
        rewardOrFallback(
          m.decompose,
          buildBasicReward(20000, 15080001, 10, RESOURCETYPE_SUB.eDemonFashionDebris),
        ),
      );
    }
    if (rewards.length === 0) {
      rewards.push(buildBasicReward(20000, 15080001, 10, RESOURCETYPE_SUB.eDemonFashionDebris));
    }
    const av = grant_reward_list(conn, playerId, rewards, ctx) || {};
    av.DemonFashion = dfState.Items;
    return ok({ BaseGetGameResourceList: rewards }, av);
  }

  return null;
}

// ============================================================================
// 3B. WARFARE (KẾT GIỚI) & WARFARESPIRIT SLOT
// ============================================================================

function loadWarfareState(conn, playerId) {
  const st = load_feature_state(conn, playerId, "v600_warfare", () => ({ Heroes: {}, SlotSpirits: {} }));
  if (!st.Heroes || typeof st.Heroes !== "object") st.Heroes = {};
  if (!st.SlotSpirits || typeof st.SlotSpirits !== "object") st.SlotSpirits = {};
  return st;
}

function buildWarfareHeroDict(conn, playerId, heroRow, wfMeta) {
  const demonState = load_feature_state(conn, playerId, "v600_demon", () => ({ Heroes: {} }));
  const dMeta = (demonState?.Heroes && demonState.Heroes[String(heroRow.id)]) || {};
  const rebornState = load_feature_state(conn, playerId, "reborn", () => ({ heroes: {} }));
  const rbMeta = (rebornState?.heroes && rebornState.heroes[String(heroRow.id)]) || null;
  const hmid = toInt(heroRow.hero_model_id, 0);
  const hmCfg = HERO_MODELS[hmid] || HERO_MODELS[String(hmid)] || {};
  const rawRebornId = toInt(rbMeta?.RebornId, 0);
  const rebornId = normalizeHeroRebornId(hmCfg, rawRebornId);
  const rawSteps = Array.isArray(rbMeta?.RebornStepInfo) ? rbMeta.RebornStepInfo : [];
  const rebornStepInfo = Array.from({ length: 4 }, (_, i) => {
    const f = rawSteps.find((s) => toInt(s?.Num, 0) === i + 1);
    return { Num: i + 1, Status: toInt(f?.Status, 0) ? 1 : 0 };
  });
  const upRedState = toInt(hmCfg?.specialType, 0) === 255
    ? load_feature_state(conn, playerId, "v600_upred", () => ({ Step: 0 }))
    : null;
  let skills = [{ id: hmid * 10 + 1, level: 1 }];
  if (heroRow.skills_json) {
    try {
      const parsed = JSON.parse(heroRow.skills_json);
      if (Array.isArray(parsed) && parsed.length > 0) skills = parsed;
    } catch {}
  }
  return {
    Id: String(heroRow.id),
    HeroModelId: hmid,
    Lv: toInt(heroRow.lv, 1),
    Step: toInt(heroRow.step, 0),
    LiantiLv: toInt(heroRow.lianti_lv, 0),
    WarfareColorLv: Math.max(toInt(heroRow.warfare_color_lv, 0), toInt(wfMeta?.WarfareColorLv, 0)),
    WarfareLv: toInt(wfMeta?.WarfareLv, 0),
    UpRedStep: upRedState ? toInt(upRedState.Step, 0) : 0,
    RebornId: rebornId,
    RebornStepInfo: rebornStepInfo,
    DemonLv: Math.min(20, Math.max(0, toInt(dMeta.DemonLv, 0))),
    DemonBuffId: toInt(dMeta.DemonBuffId, 0),
    DemonBuff: Array.isArray(dMeta.DemonBuff) ? dMeta.DemonBuff.join(",") : toStr(dMeta.DemonBuff, ""),
    DemonFashion: toStr(dMeta.DemonFashion, EMPTY_ENTITY_ID) || EMPTY_ENTITY_ID,
    DemonFashionModelId: toInt(dMeta.DemonFashionModelId, 0),
    HP: toInt(heroRow.hp, 1000),
    AP: toInt(heroRow.ap, 200),
    DEF: toInt(heroRow.def, 100),
    Num: normStackNum(heroRow.stack_num, 1),
    skills,
  };
}

function handleWarfare(conn, playerId, module, method, data, ctx) {
  const wfState = loadWarfareState(conn, playerId);

  if (module === "warfare" && ["openwarfare", "lvup", "colorlvup", "lvupmax"].includes(method)) {
    const heroId = toStr(arg(data, 0, ""));
    if (!heroId) return err("Thiếu ID tướng Kết Giới");
    const heroRow = conn
      .execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId])
      .fetchone();
    if (!heroRow) return err("Không tìm thấy tướng để nâng Kết Giới");

    const hmid = toInt(heroRow.hero_model_id, 0);
    const hModel = HERO_MODELS[hmid] || HERO_MODELS[String(hmid)] || {};
    const warfareId = toInt(hModel.warfareID, 0);
    const wfModels = getLuaItems("WarfareModel.lua");
    const wfModel = wfModels[String(warfareId)] || null;
    const wfLvAll = getLuaItems("WarfareLvRelation.lua");
    const wfLvRel = wfLvAll[String(warfareId)] || {};

    const curMeta = wfState.Heroes[heroId] || {
      WarfareColorLv: toInt(heroRow.warfare_color_lv, 0),
      WarfareLv: 0,
    };
    const curColorLv = Math.max(toInt(heroRow.warfare_color_lv, 0), toInt(curMeta.WarfareColorLv, 0));
    const curLv = Math.max(0, toInt(curMeta.WarfareLv, 0));

    if (method === "lvupmax") {
      let loopColorLv = curColorLv;
      let loopLv = curLv;
      let stepsDone = 0;
      let stopReason = "max";
      let totalSpendAv = {};

      for (let guard = 0; guard < 200; guard++) {
        let stepColorLv = loopColorLv;
        let stepLv = loopLv;
        let stepCostStr = "";

        if (loopColorLv <= 0) {
          const initColor = Math.max(1, toInt(wfModel?.colorLV, 1));
          stepCostStr = toStr(wfLvRel[String(initColor)]?.["0"]?.LVUpUse, "1112,0,400000");
          stepColorLv = initColor;
          stepLv = 0;
        } else {
          const colorTbl = wfLvRel[String(loopColorLv)] || {};
          const nextRow = colorTbl[String(loopLv + 1)];
          if (nextRow) {
            stepCostStr = toStr(nextRow.LVUpUse, "1112,0,400000");
            stepLv = loopLv + 1;
          } else {
            const nextColorTbl = wfLvRel[String(loopColorLv + 1)];
            const nextColorRow = nextColorTbl && nextColorTbl["0"];
            if (nextColorRow) {
              stepCostStr = toStr(nextColorRow.LVUpUse, "1112,0,700000");
              stepColorLv = loopColorLv + 1;
              stepLv = 0;
            } else {
              stopReason = "max";
              break;
            }
          }
        }

        const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, stepCostStr, ctx);
        if (!okSpend) {
          stopReason = spendErr || "Không đủ nguyên liệu Kết Giới";
          break;
        }
        totalSpendAv = mergeAvatarDiff(totalSpendAv, spendAv);
        loopColorLv = stepColorLv;
        loopLv = stepLv;
        stepsDone++;
      }

      if (stepsDone === 0) {
        const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, curMeta);
        return ok({ Hero: heroDict, StepsDone: 0, Reason: stopReason });
      }

      const wfSplitAv = {};
      splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wfSplitAv, emitTarget: false });
      heroRow.stack_num = 1;
      const nextMeta = { WarfareColorLv: loopColorLv, WarfareLv: loopLv };
      wfState.Heroes[heroId] = nextMeta;
      save_feature_state(conn, playerId, "v600_warfare", wfState);
      if (loopColorLv !== toInt(heroRow.warfare_color_lv, 0)) {
        conn.execute(
          "UPDATE player_heroes SET warfare_color_lv = ? WHERE id = ? AND player_id = ?",
          [loopColorLv, heroId, playerId],
        );
        heroRow.warfare_color_lv = loopColorLv;
      }

      const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, nextMeta);
      mergeAvatarEntity(wfSplitAv, "HeroInfo", heroDict, "Id");
      const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
        ? ctx.recalc_player_slots(conn, playerId)
        : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
      const av = mergeAvatarDiff({ ...wfSplitAv, SlotInfo: slots, FAP: totalFap }, totalSpendAv);
      return ok({ Hero: heroDict, StepsDone: stepsDone, Reason: stopReason }, av);
    }

    let nextColorLv = curColorLv;
    let nextLv = curLv;
    let costStr = "";

    if (method === "openwarfare") {
      const initColor = Math.max(1, toInt(wfModel?.colorLV, 1));
      if (curColorLv >= initColor) {
        const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, curMeta);
        return ok({ Hero: heroDict });
      }
      costStr = toStr(wfLvRel[String(initColor)]?.["0"]?.LVUpUse, "1112,0,400000");
      nextColorLv = initColor;
      nextLv = 0;
    } else if (method === "lvup") {
      if (curColorLv <= 0) return err("Cần kích hoạt Kết Giới trước khi nâng cấp!");
      const colorTbl = wfLvRel[String(curColorLv)] || {};
      const nextRow = colorTbl[String(curLv + 1)];
      if (!nextRow) {
        return err("Kết Giới đã đạt cấp tối đa ở bậc này, hãy Tiến Bậc!");
      }
      costStr = toStr(nextRow.LVUpUse, "1112,0,400000");
      nextLv = curLv + 1;
    } else if (method === "colorlvup") {
      if (curColorLv <= 0) return err("Cần kích hoạt Kết Giới trước khi tiến bậc!");
      const targetColor = curColorLv + 1;
      const targetRow = wfLvRel[String(targetColor)]?.["0"];
      if (!targetRow) {
        return err("Kết Giới đã đạt phẩm cấp tối đa!");
      }
      costStr = toStr(targetRow.LVUpUse, "1112,0,700000");
      nextColorLv = targetColor;
      nextLv = 0;
    }

    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, costStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu Kết Giới");

    const wfSplitAv = {};
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wfSplitAv, emitTarget: false });
    heroRow.stack_num = 1;
    const nextMeta = { WarfareColorLv: nextColorLv, WarfareLv: nextLv };
    wfState.Heroes[heroId] = nextMeta;
    save_feature_state(conn, playerId, "v600_warfare", wfState);
    if (nextColorLv !== toInt(heroRow.warfare_color_lv, 0)) {
      conn.execute(
        "UPDATE player_heroes SET warfare_color_lv = ? WHERE id = ? AND player_id = ?",
        [nextColorLv, heroId, playerId],
      );
      heroRow.warfare_color_lv = nextColorLv;
    }

    const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, nextMeta);
    mergeAvatarEntity(wfSplitAv, "HeroInfo", heroDict, "Id");
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ ...wfSplitAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ Hero: heroDict }, av);
  }

  if (module === "warfarespiritslot" && ["spiritslotcombat", "spiritslotuncombat", "onekeycombat"].includes(method)) {
    const heroId = toStr(arg(data, 0, ""));
    if (!heroId) return err("Thiếu ID tướng");

    if (method === "onekeycombat") {
      const heroRow = conn.execute("SELECT warfare_color_lv FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
      if (!heroRow) return err("Không tìm thấy Tướng");
      const wfMeta = wfState.Heroes?.[heroId] || {};
      const colorLv = Math.max(toInt(heroRow.warfare_color_lv, 0), toInt(wfMeta.WarfareColorLv, 0));
      const unlockedSlots = Math.max(0, Math.min(6, colorLv - 1));
      if (unlockedSlots <= 0) {
        return err("Cần tiến cấp Kết Giới (Phẩm >= 2) mới mở ô Linh Châu!");
      }

      const wsState = load_feature_state(conn, playerId, "warfarespirit", () => ({ Items: [] }));
      const wsItems = Array.isArray(wsState.Items) ? wsState.Items : [];
      const wsModels = getLuaItems("WarfarespiritModel.lua");

      const otherEquippedIds = new Set();
      for (const [hidKey, arr] of Object.entries(wfState.SlotSpirits || {})) {
        if (String(hidKey) === heroId || !Array.isArray(arr)) continue;
        for (const sid of arr) {
          if (sid && String(sid) !== EMPTY_ENTITY_ID) otherEquippedIds.add(String(sid));
        }
      }
      const curHeroArr = Array.isArray(wfState.SlotSpirits[heroId]) ? wfState.SlotSpirits[heroId] : [];
      const curHeroSet = new Set(curHeroArr.map((x) => String(x || "")).filter((x) => x && x !== EMPTY_ENTITY_ID));

      const candidates = wsItems
        .filter((it) => {
          if (!it || !isValidEntityId(it.Id)) return false;
          if (otherEquippedIds.has(String(it.Id))) return false;
          const mid = toInt(it.ModelId ?? it.WarfarespiritModelId, 0);
          const cfg = wsModels[String(mid)] || wsModels[mid] || null;
          if (!cfg || toInt(cfg.typeID, 0) === 16) return false;
          return true;
        })
        .sort((a, b) => {
          const ma = wsModels[String(toInt(a.ModelId ?? a.WarfarespiritModelId, 0))] || {};
          const mb = wsModels[String(toInt(b.ModelId ?? b.WarfarespiritModelId, 0))] || {};
          const ca = toInt(ma.colorLV, 0);
          const cb = toInt(mb.colorLV, 0);
          if (cb !== ca) return cb - ca;
          const la = toInt(a.Lv, 0);
          const lb = toInt(b.Lv, 0);
          if (lb !== la) return lb - la;
          const ea = toInt(a.Exp ?? a.EXP, 0);
          const eb = toInt(b.Exp ?? b.EXP, 0);
          if (eb !== ea) return eb - ea;
          const onA = curHeroSet.has(String(a.Id)) ? 1 : 0;
          const onB = curHeroSet.has(String(b.Id)) ? 1 : 0;
          return onB - onA;
        });

      const pickedIds = [];
      const usedTypes = new Set();
      for (const it of candidates) {
        if (pickedIds.length >= unlockedSlots) break;
        const mid = toInt(it.ModelId ?? it.WarfarespiritModelId, 0);
        const typeId = toInt((wsModels[String(mid)] || wsModels[mid] || {}).typeID, 0);
        if (typeId > 0 && usedTypes.has(typeId)) continue;
        if (typeId > 0) usedTypes.add(typeId);
        pickedIds.push(String(it.Id));
      }

      if (pickedIds.length === 0) {
        return err("Không có Linh Châu phù hợp trong kho!");
      }

      const wsSplitAv = {};
      let wsSplitDirty = false;
      splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wsSplitAv });
      for (const pidSpirit of pickedIds) {
        const spRes = splitStackForSingleUse(conn, playerId, "WarfareSpirit", pidSpirit, {
          stateObj: wsState,
          autoSave: false,
          avatar: wsSplitAv,
        });
        if (spRes.split) wsSplitDirty = true;
      }
      if (wsSplitDirty) save_feature_state(conn, playerId, "warfarespirit", wsState);

      const nextArr = Array.from({ length: 6 }, (_, i) => (i < pickedIds.length ? pickedIds[i] : EMPTY_ENTITY_ID));
      wfState.SlotSpirits[heroId] = nextArr;
      save_feature_state(conn, playerId, "v600_warfare", wfState);
      const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
        ? ctx.recalc_player_slots(conn, playerId)
        : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
      return ok({ SlotInfo: slots, EquippedCount: pickedIds.length }, { ...wsSplitAv, SlotInfo: slots, FAP: totalFap });
    }

    const slotIdx = Math.max(1, Math.min(6, toInt(arg(data, 1, 1), 1))) - 1;
    const spiritId = toStr(arg(data, 2, EMPTY_ENTITY_ID));

    const arr = Array.isArray(wfState.SlotSpirits[heroId]) ? [...wfState.SlotSpirits[heroId]] : [];
    while (arr.length < 6) arr.push(EMPTY_ENTITY_ID);
    const wsSlotAv = {};

    if (method === "spiritslotcombat" && isValidEntityId(spiritId)) {
      const wsState = load_feature_state(conn, playerId, "warfarespirit", () => ({ Items: [] }));
      const wsItems = Array.isArray(wsState.Items) ? wsState.Items : [];
      const owned = wsItems.some((it) => it && String(it.Id) === spiritId);
      if (!owned) {
        return err("Không tìm thấy Linh Châu trong kho — hãy tải lại game");
      }
      splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wsSlotAv });
      const spRes = splitStackForSingleUse(conn, playerId, "WarfareSpirit", spiritId, {
        stateObj: wsState,
        autoSave: false,
        avatar: wsSlotAv,
      });
      if (spRes.split) save_feature_state(conn, playerId, "warfarespirit", wsState);
      for (const [, otherArr] of Object.entries(wfState.SlotSpirits || {})) {
        if (!Array.isArray(otherArr)) continue;
        for (let i = 0; i < otherArr.length; i++) {
          if (String(otherArr[i]) === spiritId) otherArr[i] = EMPTY_ENTITY_ID;
        }
      }
      for (let i = 0; i < arr.length; i++) {
        if (String(arr[i]) === spiritId) arr[i] = EMPTY_ENTITY_ID;
      }
      arr[slotIdx] = spiritId;
    } else {
      arr[slotIdx] = EMPTY_ENTITY_ID;
      if (isValidEntityId(spiritId)) {
        for (let i = 0; i < arr.length; i++) {
          if (String(arr[i]) === spiritId) arr[i] = EMPTY_ENTITY_ID;
        }
      }
    }

    wfState.SlotSpirits[heroId] = arr.slice(0, 6);
    save_feature_state(conn, playerId, "v600_warfare", wfState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { ...wsSlotAv, SlotInfo: slots, FAP: totalFap });
  }

  return null;
}

// ============================================================================
// 4. GODWEAPON (THẦN KHÍ)
// ============================================================================

function handleGodWeapon(conn, playerId, method, data, ctx) {
  const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
  const state = load_feature_state(conn, playerId, "v600_godweapon", () => ({ Slots: {} }));
  if (!state.Slots || typeof state.Slots !== "object") state.Slots = {};
  const gw = state.Slots[String(slotId)] || { SlotId: slotId, Lv: 0, UpNum: 0, TotalExp: 0, IsActive: 0 };

  if (method === "getinfo") {
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const av = {};
    if (typeof ctx.compute_equip_artifact_info === "function") {
      av.EquipArtifactInfo = ctx.compute_equip_artifact_info(conn, playerId);
    }
    return ok(gw, av);
  }

  if (method === "active") {
    gw.IsActive = 1;
    gw.Lv = Math.max(1, toInt(gw.Lv, 0));
    gw.TotalExp = Math.max(toInt(gw.TotalExp, 0), 30);
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = { SlotInfo: slots, FAP: totalFap };
    if (typeof ctx.compute_equip_artifact_info === "function") {
      av.EquipArtifactInfo = ctx.compute_equip_artifact_info(conn, playerId);
    }
    return ok(gw, av);
  }

  if (method === "lvup") {
    const consumeIds = parseIdList(arg(data, 1, []));
    const equipExpTbl = getLuaItems("GodweaponEquipGetexp.lua");
    const gwLvTbl = getLuaItems("GodweaponLvRelation.lua");
    const slotRows = conn.execute(
      "SELECT weapon_id, helmet_id, clothes_id, necklace_id FROM player_slots WHERE player_id = ?",
      [playerId]
    ).fetchall() || [];
    const equippedEquipIds = new Set();
    for (const s of slotRows) {
      for (const c of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
        if (s[c]) equippedEquipIds.add(String(s[c]));
      }
    }
    const reqQtyById = new Map();
    for (const eid of consumeIds) {
      const s = String(eid || "").trim();
      if (!s || equippedEquipIds.has(s)) continue;
      reqQtyById.set(s, (reqQtyById.get(s) || 0) + 1);
    }
    const foundEquips = [];
    let totalUnits = 0;
    for (const [eid, want] of reqQtyById.entries()) {
      const row = conn.execute("SELECT id, equip_model_id, stack_num FROM player_equips WHERE id = ? AND player_id = ?", [eid, playerId]).fetchone();
      if (row) {
        const take = Math.min(normStackNum(row.stack_num, 1), want);
        if (take > 0) {
          foundEquips.push({ id: String(row.id), equip_model_id: row.equip_model_id, qty: take });
          totalUnits += take;
        }
      }
    }
    if (!temp_unlimited_config.is_unlimited() && totalUnits === 0) {
      return err("Vui lòng chọn Trang Bị hợp lệ để nâng cấp Thần Khí");
    }
    let expGain = 0;
    for (const row of foundEquips) {
      const em = equipExpTbl[String(row.equip_model_id)] || {};
      expGain += Math.max(20, toInt(em.expMax ?? em.expMin, 30)) * row.qty;
    }
    if (expGain <= 0) expGain = Math.max(100, consumeIds.length * 30);

    const prevLv = Math.max(0, toInt(gw.Lv, 0));
    const nextTotalExp = toInt(gw.TotalExp, 0) + expGain;
    let nextLv = prevLv;
    let totalGoldNeed = 0;
    while (nextLv < 300) {
      const nextRow = gwLvTbl[String(nextLv + 1)];
      const needExp = toInt(nextRow?.lvUpNeedExp, (nextLv + 1) * 30);
      if (nextTotalExp < needExp) break;
      nextLv += 1;
      totalGoldNeed += Math.max(0, toInt(nextRow?.lvNeedGold, 20000));
    }
    if (totalGoldNeed <= 0) totalGoldNeed = Math.max(20000, totalUnits * 10000);
    const [okSpend, spendAv] = spend_currency(conn, playerId, "gold", totalGoldNeed);
    if (!okSpend) return err("Vàng không đủ để nâng cấp Thần Khí");

    const gwConsumeAv = {};
    const qtyMap = new Map(foundEquips.map((f) => [f.id, f.qty]));
    consumeStackedEntityBatch(conn, playerId, "Equip", qtyMap, { avatar: gwConsumeAv });
    gw.IsActive = 1;
    gw.TotalExp = nextTotalExp;
    gw.UpNum = toInt(gw.UpNum, 0) + Math.max(1, totalUnits || consumeIds.length);
    gw.Lv = Math.max(1, nextLv);
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...gwConsumeAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(gw, av);
  }

  if (method === "lvupmax") {
    const equipExpTbl = getLuaItems("GodweaponEquipGetexp.lua");
    const gwLvTbl = getLuaItems("GodweaponLvRelation.lua");
    const maxGwLv = Object.keys(gwLvTbl).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 300);
    const prevLv = Math.max(0, toInt(gw.Lv, 0));
    if (prevLv >= maxGwLv) {
      return err("Thần Khí đã đạt cấp tối đa!");
    }

    const isUnlimited = temp_unlimited_config.is_unlimited();
    let depletedIds = [];
    const gwConsumeAv = {};
    let nextTotalExp = toInt(gw.TotalExp, 0);
    let nextLv = prevLv;
    let totalGoldNeed = 0;
    let spendAv = {};

    if (isUnlimited) {
      const maxRow = gwLvTbl[String(maxGwLv)] || {};
      nextLv = maxGwLv;
      nextTotalExp = Math.max(nextTotalExp, toInt(maxRow.lvUpNeedExp, nextTotalExp + 1000));
      gw.UpNum = toInt(gw.UpNum, 0) + Math.max(1, maxGwLv - prevLv);
    } else {
      const slotRows = conn.execute(
        "SELECT weapon_id, helmet_id, clothes_id, necklace_id FROM player_slots WHERE player_id = ?",
        [playerId]
      ).fetchall() || [];
      const equippedEquipIds = new Set();
      for (const s of slotRows) {
        for (const c of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
          if (s[c]) equippedEquipIds.add(String(s[c]));
        }
      }
      const unequippedEquips = (conn.execute(
        "SELECT id, equip_model_id, stack_num FROM player_equips WHERE player_id = ? ORDER BY lv ASC, step ASC, id ASC",
        [playerId]
      ).fetchall() || []).filter((r) => !equippedEquipIds.has(String(r.id)));
      if (unequippedEquips.length === 0) {
        return err("Không có trang bị dư để nâng cấp Thần Khí");
      }

      const maxNeedExp = toInt(gwLvTbl[String(maxGwLv)]?.lvUpNeedExp, 999999999);
      const pRow = conn.execute("SELECT gold FROM players WHERE player_id = ?", [playerId]).fetchone();
      const playerGold = Math.max(0, toInt(pRow?.gold, 0));
      let simExp = nextTotalExp;
      let simLv = prevLv;
      let simGold = 0;
      let totalConsumedUnits = 0;
      const consumeQtyById = new Map();

      for (const eq of unequippedEquips) {
        if (simLv >= maxGwLv || simExp >= maxNeedExp) break;
        const em = equipExpTbl[String(eq.equip_model_id)] || {};
        const addExp = Math.max(20, toInt(em.expMax ?? em.expMin, 30));
        const stackCnt = normStackNum(eq.stack_num, 1);
        const maxNeededUnits = Math.max(1, Math.ceil(Math.max(0, maxNeedExp - simExp) / addExp));
        let takeLimit = Math.min(stackCnt, maxNeededUnits);
        // Binary search or step over levels (at most 300 levels -> O(log(takeLimit)) fast!)
        let unitsTaken = 0;
        for (let guard = 0; guard < 310 && unitsTaken < takeLimit; guard++) {
          if (simLv >= maxGwLv || simExp >= maxNeedExp) break;
          const nextRow = gwLvTbl[String(simLv + 1)];
          const needExpForNextLv = toInt(nextRow?.lvUpNeedExp, (simLv + 1) * 30);
          const remToNextLv = Math.max(1, needExpForNextLv - simExp);
          const unitsToLv = Math.min(takeLimit - unitsTaken, Math.max(1, Math.ceil(remToNextLv / addExp)));
          const tmpExp = simExp + unitsToLv * addExp;
          let tmpLv = simLv;
          let stepGold = 0;
          while (tmpLv < maxGwLv) {
            const nr = gwLvTbl[String(tmpLv + 1)];
            const ne = toInt(nr?.lvUpNeedExp, (tmpLv + 1) * 30);
            if (tmpExp < ne) break;
            tmpLv += 1;
            stepGold += Math.max(0, toInt(nr?.lvNeedGold, 20000));
          }
          const addGold = stepGold > 0 ? stepGold : (unitsToLv * 10000);
          if (simGold + addGold > playerGold) {
            // Try taking fewer units if we can't afford the jump
            if (unitsToLv > 1) {
              const singleGold = 10000;
              const canAfford = Math.min(unitsToLv - 1, Math.floor((playerGold - simGold) / singleGold));
              if (canAfford > 0) {
                simExp += canAfford * addExp;
                simGold += canAfford * singleGold;
                unitsTaken += canAfford;
              }
            }
            break;
          }
          simExp = tmpExp;
          simLv = tmpLv;
          simGold += addGold;
          unitsTaken += unitsToLv;
        }
        if (unitsTaken > 0) {
          consumeQtyById.set(String(eq.id), unitsTaken);
          totalConsumedUnits += unitsTaken;
        }
        if (simGold + 10000 > playerGold) break;
      }

      if (totalConsumedUnits === 0) {
        return err("Vàng không đủ hoặc không có trang bị phù hợp để nâng cấp Thần Khí");
      }
      totalGoldNeed = Math.max(20000, simGold);
      const [okSpend, sAv] = spend_currency(conn, playerId, "gold", totalGoldNeed);
      if (!okSpend) return err("Vàng không đủ để nâng cấp Thần Khí");
      spendAv = sAv;

      const cBatch = consumeStackedEntityBatch(conn, playerId, "Equip", consumeQtyById, { avatar: gwConsumeAv });
      depletedIds = cBatch.depletedIds;
      nextTotalExp = simExp;
      nextLv = simLv;
      gw.UpNum = toInt(gw.UpNum, 0) + totalConsumedUnits;
    }

    gw.IsActive = 1;
    gw.TotalExp = nextTotalExp;
    gw.Lv = Math.max(1, nextLv);
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...gwConsumeAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ ...gw, ConsumedEquipIds: depletedIds }, av);
  }

  return null;
}

// ============================================================================
// 5. GODINDIA (THẦN ẤN BIG & SMALL)
// ============================================================================

function loadGodIndiaState(conn, playerId) {
  const st = load_feature_state(conn, playerId, "v600_godindia", () => ({
    Big: [],
    Small: [],
    SlotBig: {},
    EquipSmall: {},
  }));
  if (!Array.isArray(st.Big)) st.Big = [];
  if (!Array.isArray(st.Small)) st.Small = [];
  if (!st.SlotBig || typeof st.SlotBig !== "object") st.SlotBig = {};
  if (!st.EquipSmall || typeof st.EquipSmall !== "object") st.EquipSmall = {};
  return st;
}

function handleGodIndia(conn, playerId, module, method, data, ctx) {
  const st = loadGodIndiaState(conn, playerId);

  if (module === "godindiabig" && method === "addgodindiabig") {
    const modelId = toInt(arg(data, 0, 30000004), 30000004);
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let created = null;
    for (let i = 0; i < count; i++) {
      created = { Id: nextNumericEntityId("86"), ModelId: modelId, Lv: 1, Exp: 0, TalIDStr: "1001" };
      st.Big.push(created);
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    return ok({ GodindiaBig: created }, { GodindiaBig: st.Big });
  }

  if (module === "godindiabig" && method === "addgodindiasmall") {
    const modelId = toInt(arg(data, 0, 30011001), 30011001);
    const count = Math.max(1, Math.min(20, toInt(arg(data, 1, 1), 1)));
    let created = null;
    for (let i = 0; i < count; i++) {
      created = { Id: nextNumericEntityId("86"), ModelId: modelId, UpAttrR: 10000 };
      st.Small.push(created);
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    return ok({ GodindiaSmall: created }, { GodindiaSmall: st.Small });
  }

  if (module === "godindiabig" && method === "lvup") {
    const bigId = toStr(arg(data, 0, ""));
    const rawSmallIds = parseIdList(arg(data, 1, []));
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");
    const equippedSmallIds = new Set(Object.values(st.EquipSmall || {}).map((v) => String(v || "")).filter(Boolean));
    const reqSmallQty = new Map();
    for (const sid of rawSmallIds) {
      if (!sid || equippedSmallIds.has(sid)) continue;
      reqSmallQty.set(sid, (reqSmallQty.get(sid) || 0) + 1);
    }
    let validSmallCount = 0;
    for (const [sid, qty] of reqSmallQty.entries()) {
      const sm = st.Small.find((s) => String(s.Id) === sid);
      if (sm) validSmallCount += Math.min(normStackNum(sm.Num, 1), qty);
    }
    if (!temp_unlimited_config.is_unlimited() && validSmallCount === 0) {
      return err("Vui lòng chọn Tiểu Thần Ấn làm nguyên liệu");
    }
    const goldCost = Math.max(5000, validSmallCount * 5000);
    const [okSpend, spendAv] = spend_currency(conn, playerId, "gold", goldCost);
    if (!okSpend) return err("Vàng không đủ để nâng cấp Đại Thần Ấn");

    const cBatch = consumeStackedEntityBatch(conn, playerId, "GodindiaSmall", reqSmallQty, { stateObj: st, autoSave: false });
    splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
    big.Num = 1;
    const expAdd = Math.max(300, cBatch.totalConsumed * 300);
    big.Exp = toInt(big.Exp, 0) + expAdd;
    const giLvTbl = getLuaItems("GodindiaBigLvRelation.lua");
    let nextLv = toInt(big.Lv, 1);
    while (nextLv < 60) {
      const nextRow = giLvTbl[String(nextLv + 1)];
      if (!nextRow || big.Exp < toInt(nextRow.expTotal, 999999999)) break;
      nextLv += 1;
    }
    big.Lv = Math.max(toInt(big.Lv, 1), nextLv);
    const curTals = String(big.TalIDStr || "").split(",").filter(Boolean);
    const wantTals = Math.min(5, Math.max(1, Math.floor(big.Lv / 2) + 1));
    while (curTals.length < wantTals) curTals.push(String(1001 + curTals.length));
    big.TalIDStr = curTals.join(",");
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ GodindiaBig: st.Big, GodindiaSmall: st.Small, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ GodindiaBig: big }, av);
  }

  if (module === "godindiabig" && method === "lvupmax") {
    const bigId = toStr(arg(data, 0, ""));
    const clientCapLv = toInt(arg(data, 1, 60), 60);
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");

    const giLvTbl = getLuaItems("GodindiaBigLvRelation.lua");
    const tblMaxLv = Object.keys(giLvTbl).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 60);
    const capLv = Math.max(1, Math.min(tblMaxLv, clientCapLv > 0 ? clientCapLv : tblMaxLv));
    const prevLv = Math.max(1, toInt(big.Lv, 1));
    if (prevLv >= capLv) {
      return err("Khắc Ấn đã đạt cấp tối đa hiện tại!");
    }

    const isUnlimited = temp_unlimited_config.is_unlimited();
    let depletedSmallIds = [];
    let spendAv = {};

    if (isUnlimited) {
      splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
      big.Num = 1;
      const capRow = giLvTbl[String(capLv)] || {};
      big.Lv = capLv;
      big.Exp = Math.max(toInt(big.Exp, 0), toInt(capRow.expTotal, toInt(big.Exp, 0)));
    } else {
      const equippedSmallIds = new Set(
        Object.values(st.EquipSmall || {}).map((v) => String(v || "")).filter(Boolean)
      );
      const unequippedSmalls = st.Small.filter((s) => !equippedSmallIds.has(String(s.Id)));
      if (unequippedSmalls.length === 0) {
        return err("Không có Thần Văn dư để nâng cấp");
      }
      const capExp = toInt(giLvTbl[String(capLv)]?.expTotal, 999999999);
      const pRow = conn.execute("SELECT gold FROM players WHERE player_id = ?", [playerId]).fetchone();
      const playerGold = Math.max(0, toInt(pRow?.gold, 0));
      const curExp = toInt(big.Exp, 0);
      const needUnitsByExp = Math.max(0, Math.ceil((capExp - curExp) / 300));
      const maxUnitsByGold = Math.floor(playerGold / 5000);
      let quota = Math.min(needUnitsByExp, maxUnitsByGold);
      const consumeQtyById = new Map();
      let totalTaken = 0;
      for (const sm of unequippedSmalls) {
        if (quota <= 0) break;
        const avail = normStackNum(sm.Num, 1);
        const take = Math.min(avail, quota);
        if (take > 0) {
          consumeQtyById.set(String(sm.Id), take);
          quota -= take;
          totalTaken += take;
        }
      }
      if (totalTaken === 0) {
        return err("Vàng không đủ hoặc không có Thần Văn phù hợp");
      }
      const goldCost = Math.max(5000, totalTaken * 5000);
      const [okSpend, sAv] = spend_currency(conn, playerId, "gold", goldCost);
      if (!okSpend) return err("Vàng không đủ để nâng cấp Đại Thần Ấn");
      spendAv = sAv;

      const cBatch = consumeStackedEntityBatch(conn, playerId, "GodindiaSmall", consumeQtyById, { stateObj: st, autoSave: false });
      depletedSmallIds = cBatch.depletedIds;
      splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
      big.Num = 1;
      big.Exp = curExp + totalTaken * 300;
      let nextLv = prevLv;
      while (nextLv < capLv) {
        const nextRow = giLvTbl[String(nextLv + 1)];
        if (!nextRow || big.Exp < toInt(nextRow.expTotal, 999999999)) break;
        nextLv += 1;
      }
      big.Lv = Math.max(prevLv, nextLv);
    }

    const curTals = String(big.TalIDStr || "").split(",").filter(Boolean);
    const wantTals = Math.min(5, Math.max(1, Math.floor(big.Lv / 2) + 1));
    while (curTals.length < wantTals) curTals.push(String(1001 + curTals.length));
    big.TalIDStr = curTals.join(",");
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ GodindiaBig: st.Big, GodindiaSmall: st.Small, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ GodindiaBig: big, ConsumedSmallIds: depletedSmallIds }, av);
  }

  if (module === "godindiabig" && method === "reset") {
    const bigId = toStr(arg(data, 0, ""));
    const rawConsumeIds = parseIdList(arg(data, 1, []));
    const lockTals = parseIdList(arg(data, 2, []));
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");
    const resetTbl = getLuaItems("GodindiaBigTalResetRelation.lua");
    const needDupes = Math.max(1, toInt(resetTbl[String(Math.min(4, lockTals.length))]?.use, 1));
    const slotBigSet = new Set(Object.values(st.SlotBig || {}).map(String));
    const consumeQtyById = new Map();
    let totalAvail = 0;
    for (const cid of rawConsumeIds) {
      if (totalAvail >= needDupes) break;
      if (!cid || cid === String(big.Id) || slotBigSet.has(cid)) continue;
      const mat = st.Big.find((b) => String(b.Id) === cid);
      if (!mat) continue;
      const avail = normStackNum(mat.Num, 1) - (consumeQtyById.get(cid) || 0);
      if (avail <= 0) continue;
      const take = Math.min(avail, needDupes - totalAvail);
      consumeQtyById.set(cid, (consumeQtyById.get(cid) || 0) + take);
      totalAvail += take;
    }
    if (!temp_unlimited_config.is_unlimited() && totalAvail < needDupes) {
      return err(`Cần ${needDupes} Đại Thần Ấn cùng loại để tẩy Thiên Phú`);
    }
    consumeStackedEntityBatch(conn, playerId, "GodindiaBig", consumeQtyById, { stateObj: st, autoSave: false });
    splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
    big.Num = 1;
    const curTals = String(big.TalIDStr || "1001").split(",").filter(Boolean);
    const base = 1001 + (nowTs() % 5);
    big.TalIDStr = curTals.map((_, idx) => String(base + idx)).join(",");
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ GodindiaBig: big }, { GodindiaBig: st.Big, SlotInfo: slots, FAP: totalFap });
  }

  if (module === "godindiabig" && method === "rebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const big = st.Big.find((b) => String(b.Id) === ids[0]);
    if (!big) return err("Không tìm thấy Đại Thần Ấn để trùng sinh");
    let spendAv = {};
    const giModels = getLuaItems("GodindiaBigModel.lua");
    const rbTbl = getLuaItems("GodindiaRebirthRelation.lua");
    const quality = toInt(giModels[String(big.ModelId)]?.quality, 10);
    const talCnt = Math.min(5, String(big.TalIDStr || "").split(",").filter(Boolean).length);
    const exactCost = toInt(rbTbl[String(quality)]?.[String(talCnt)]?.useDiamond, -1);
    const diamondCost = exactCost >= 0 ? exactCost : (talCnt > 0 ? talCnt * 400 : 100);
    if (diamondCost > 0) {
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", diamondCost);
      if (!okSpend) return err("Kim Cương không đủ để trùng sinh Đại Thần Ấn");
      spendAv = spent || {};
    }
    splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
    big.Lv = 1;
    big.Exp = 0;
    big.TalIDStr = "1001";
    big.Num = 1;
    save_feature_state(conn, playerId, "v600_godindia", st);
    const reward = {
      PlayerAttr: [{ ResourceTypeSub: 1112, Num: 25000 }],
      GodindiaSmall: [{ ModelId: 30011001, Num: 2 }],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, spendAv);
    av.GodindiaBig = st.Big;
    if (typeof ctx.recalc_player_slots === "function") {
      const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId);
      av.SlotInfo = slots;
      av.FAP = totalFap;
    }
    return ok({ GodindiaBig: big, BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "slot" && method === "godindiacombat") {
    const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
    const bigId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    if (!isValidEntityId(bigId)) {
      delete st.SlotBig[String(slotId)];
    } else {
      splitStackForSingleUse(conn, playerId, "GodindiaBig", bigId, { stateObj: st, autoSave: false });
      for (const [k, v] of Object.entries(st.SlotBig)) {
        if (String(v) === bigId) delete st.SlotBig[k];
      }
      st.SlotBig[String(slotId)] = bigId;
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { SlotInfo: slots, FAP: totalFap, GodindiaBig: st.Big });
  }

  if (module === "equip" && method === "godindiacombat") {
    const equipId = toStr(arg(data, 0, ""));
    const smallId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    const eqAv = {};
    if (!isValidEntityId(smallId)) {
      delete st.EquipSmall[equipId];
    } else {
      if (equipId) splitStackForSingleUse(conn, playerId, "Equip", equipId, { avatar: eqAv });
      splitStackForSingleUse(conn, playerId, "GodindiaSmall", smallId, { stateObj: st, autoSave: false });
      for (const [k, v] of Object.entries(st.EquipSmall)) {
        if (String(v) === smallId) delete st.EquipSmall[k];
      }
      st.EquipSmall[equipId] = smallId;
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { ...eqAv, SlotInfo: slots, FAP: totalFap, GodindiaSmall: st.Small });
  }

  return null;
}

// ============================================================================
// 6. UPRED (MAIN THĂNG ĐỎ 12010018/19) & MOVESOUL (DI HỒN)
// ============================================================================

function handleUpRedAndMoveSoul(conn, playerId, key, data, ctx) {
  if (key === "upred.stepup") {
    const upState = load_feature_state(conn, playerId, "v600_upred", () => ({ Step: 0 }));
    const curStep = toInt(upState.Step, 0);
    if (curStep >= 7) return err("Nhân vật chính đã đạt bậc Thăng Đỏ tối đa");
    const nextStep = curStep + 1;
    const upRedTbl = getLuaItems("UpRedModel.lua");
    const upRow = upRedTbl[String(nextStep)] || null;
    const useStr = String(upRow?.use || "1605,16050114,200||1112,0,500000");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu Thăng Đỏ");

    upState.Step = nextStep;
    save_feature_state(conn, playerId, "v600_upred", upState);

    const p = getPlayerRow(conn, playerId);
    const gender = toInt(p.gender, 1);
    // Find protagonist in slot 1 (or first hero with specialType == 255)
    const slot1 = conn.execute("SELECT hero_id, hero_model_id FROM player_slots WHERE player_id = ? AND slot_id = 1", [playerId]).fetchone();
    let protoRow = slot1?.hero_id
      ? conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [slot1.hero_id, playerId]).fetchone()
      : conn.execute("SELECT * FROM player_heroes WHERE player_id = ? ORDER BY rowid ASC LIMIT 1", [playerId]).fetchone();
    if (!protoRow) return err("Không tìm thấy nhân vật chính");

    const oldModelId = toInt(protoRow.hero_model_id, 12010001);
    let newModelId = oldModelId;
    if (nextStep >= 7) {
      const isBoy = [12010001, 12010009, 12010007, 12010002, 12010003, 12010018].includes(oldModelId)
        ? true
        : ([12010004, 12010010, 12010008, 12010005, 12010006, 12010019].includes(oldModelId)
            ? false
            : gender === 0);
      newModelId = isBoy ? 12010018 : 12010019;
    }
    const newHp = toInt(protoRow.hp, 5000) + 1500;
    const newAp = toInt(protoRow.ap, 1200) + 350;
    const newDef = toInt(protoRow.def, 400) + 150;
    conn.execute(
      "UPDATE player_heroes SET hero_model_id = ?, hp = ?, ap = ?, def = ? WHERE id = ? AND player_id = ?",
      [newModelId, newHp, newAp, newDef, protoRow.id, playerId]
    );
    conn.execute(
      "UPDATE player_slots SET hero_model_id = ? WHERE hero_id = ? AND player_id = ?",
      [newModelId, protoRow.id, playerId]
    );
    if (nextStep >= 7) {
      conn.execute("UPDATE players SET head_image_id = ? WHERE player_id = ?", [newModelId, playerId]);
    }
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const wfState = loadWarfareState(conn, playerId);
    const wfMeta = wfState.Heroes[String(protoRow.id)] || {};
    const heroVal = buildWarfareHeroDict(
      conn,
      playerId,
      { ...protoRow, hero_model_id: newModelId, hp: newHp, ap: newAp, def: newDef },
      wfMeta,
    );
    heroVal.UpRedStep = nextStep;
    const av = mergeAvatarDiff(
      { SlotInfo: slots, FAP: totalFap, HeadImageId: nextStep >= 7 ? newModelId : p.head_image_id },
      spendAv,
    );
    return ok(heroVal, av);
  }

  const pickClampedEntry = (tbl, key, defaultMax = 20) => {
    if (!tbl || typeof tbl !== "object") return null;
    const keys = Object.keys(tbl).map(Number).filter(Number.isFinite);
    const maxKey = keys.length > 0 ? Math.max(...keys) : defaultMax;
    const clamped = Math.min(Math.max(0, key), maxKey);
    return tbl[String(key)] || tbl[String(clamped)] || tbl[String(maxKey)] || tbl["0"] || null;
  };

  if (key === "hero.herochangemodelid") {
    const heroId = toStr(arg(data, 0, ""));
    const targetModelId = toInt(arg(data, 1, 0), 0);
    if (!heroId || targetModelId <= 0) return err("Tham số Di Hồn Tướng không hợp lệ");
    const h = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!h) return err("Không tìm thấy Tướng để Di Hồn");

    const curModelId = toInt(h.hero_model_id, 0);
    if (curModelId === targetModelId) return err("Không thể Di Hồn sang cùng một Tướng");
    const hm = HERO_MODELS[curModelId] || HERO_MODELS[String(curModelId)] || {};
    const targetHm = HERO_MODELS[targetModelId] || HERO_MODELS[String(targetModelId)] || null;
    if (!targetHm) return err("Không tìm thấy thông tin Tướng mục tiêu");
    if (toInt(hm.specialType, 0) === 255) return err("Nhân vật chính không thể Di Hồn");

    const translateTbl = getLuaItems("HeroChangeTranslateRelation.lua");
    const transRow = translateTbl[String(curModelId)] || null;
    if (transRow && transRow.changeHeroID) {
      const allowedIds = String(transRow.changeHeroID).split(",").map((x) => toInt(x.trim(), 0));
      if (!allowedIds.includes(targetModelId)) {
        return err("Tướng mục tiêu không nằm trong danh sách Di Hồn hợp lệ");
      }
    } else if (toInt(targetHm.quality, 0) !== toInt(hm.quality, 0) || toInt(targetHm.specialType, 0) !== 0) {
      return err("Chỉ có thể Di Hồn sang Tướng cùng tư chất");
    }

    const demonState = load_feature_state(conn, playerId, "v600_demon", () => ({ Heroes: {} }));
    const dMeta = (demonState?.Heroes && demonState.Heroes[heroId]) || {};
    if (toInt(dMeta.DemonFashionModelId, 0) !== 0) {
      return err("Đang mặc Thời Trang, không thể Di Hồn");
    }

    const quality = toInt(hm.quality, 13);
    const stepNum = Math.max(0, toInt(h.step, 0));
    const rebornState = load_feature_state(conn, playerId, "reborn", () => ({ heroes: {} }));
    const rbMeta = (rebornState?.heroes && rebornState.heroes[heroId]) || null;
    const rawRebornId = toInt(rbMeta?.RebornId, 0);
    const oldRebornId = normalizeHeroRebornId(hm, rawRebornId);
    let rebornNum = Math.max(0, toInt(h.lianti_lv, 0));
    if (oldRebornId > 0) {
      const rbTbl = getLuaItems("RebornLvModel.lua");
      const rbRow = rbTbl[String(oldRebornId)] || null;
      if (rbRow && rbRow.rebornNum !== undefined) {
        rebornNum = Math.max(0, toInt(rbRow.rebornNum, rebornNum));
      }
    }

    const hcTbl = getLuaItems("HeroChangeRelation.lua");
    const qTbl = hcTbl[String(quality)] || hcTbl["18"] || hcTbl["13"] || {};
    const sTbl = pickClampedEntry(qTbl, stepNum, 20) || {};
    const hcRow = pickClampedEntry(sTbl, rebornNum, 9) || hcTbl["13"]?.["0"]?.["0"] || null;
    const useStr = String(hcRow?.use || "1111,0,6000");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ tài nguyên Di Hồn Tướng");

    if (rbMeta && oldRebornId > 0) {
      const targetCls = resolveHeroRebornClassId(targetHm);
      const oldCls = Math.floor(oldRebornId / 1000);
      const offset = oldRebornId % 1000;
      if (targetCls > 0 && oldCls > 0 && targetCls !== oldCls && offset >= 0 && offset <= 99) {
        rbMeta.RebornId = targetCls * 1000 + offset;
        save_feature_state(conn, playerId, "reborn", rebornState);
      }
    }

    const moveHeroAv = {};
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: moveHeroAv, emitTarget: false });
    const [newHp, newAp, newDef] = compute_hero_base_stats(targetModelId, toInt(h.lv, 1), stepNum, HERO_MODELS);
    const newSkillsJson = JSON.stringify([{ id: targetModelId * 10 + 1, level: 1 }]);
    conn.execute(
      "UPDATE player_heroes SET hero_model_id = ?, hp = ?, ap = ?, def = ?, skills_json = ? WHERE id = ? AND player_id = ?",
      [targetModelId, newHp, newAp, newDef, newSkillsJson, heroId, playerId]
    );
    conn.execute("UPDATE player_slots SET hero_model_id = ? WHERE hero_id = ? AND player_id = ?", [targetModelId, heroId, playerId]);

    const updatedHeroRow = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const wfState = loadWarfareState(conn, playerId);
    const wfMeta = wfState.Heroes[heroId] || {};
    const updated = buildWarfareHeroDict(conn, playerId, updatedHeroRow || h, wfMeta);
    mergeAvatarEntity(moveHeroAv, "HeroInfo", updated, "Id");
    const av = mergeAvatarDiff({ ...moveHeroAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(updated, av);
  }

  if (key === "treasure.treasurechangemodelid") {
    const trId = toStr(arg(data, 0, ""));
    const targetModelId = toInt(arg(data, 1, 0), 0);
    if (!trId || targetModelId <= 0) return err("Tham số Di Hồn Bảo Vật không hợp lệ");
    const t = conn.execute("SELECT * FROM player_treasures WHERE id = ? AND player_id = ?", [trId, playerId]).fetchone();
    if (!t) return err("Không tìm thấy Bảo Vật để Di Hồn");

    const trModels = getLuaItems("TreasureModel.lua");
    const tm = trModels[String(t.treasure_model_id)] || {};
    const quality = toInt(tm.quality, 11);
    const stepNum = Math.max(0, toInt(t.step, 0));
    const tcTbl = getLuaItems("TreasureChangeRelation.lua");
    const qTbl = tcTbl[String(quality)] || tcTbl["11"] || {};
    const tcRow = pickClampedEntry(qTbl, stepNum, 20) || tcTbl["11"]?.["0"] || null;
    const useStr = String(tcRow?.use || "1111,0,300");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ tài nguyên Di Hồn Bảo Vật");

    const moveTrAv = {};
    splitStackForSingleUse(conn, playerId, "Treasure", trId, { avatar: moveTrAv, emitTarget: false });
    conn.execute("UPDATE player_treasures SET treasure_model_id = ? WHERE id = ? AND player_id = ?", [targetModelId, trId, playerId]);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const updated = {
      Id: t.id,
      TreasureModelId: targetModelId,
      Lv: toInt(t.lv, 1),
      Step: toInt(t.step, 0),
      EXP: toInt(t.exp, 0),
      Num: 1,
    };
    mergeAvatarEntity(moveTrAv, "TreasureInfo", updated, "Id");
    const av = mergeAvatarDiff({ ...moveTrAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(updated, av);
  }

  if (key === "treasuredebris.treasuredebriscomposeonekey") {
    const requestedId = toInt(arg(data, 0, 0), 0);
    const ownedRows = get_treasure_debris_list(conn, playerId);
    const owned = new Map();
    for (const row of ownedRows) {
      const did = toInt(row.TreasureDebrisModelId ?? row.GoodsModelId, 0);
      const qty = toInt(row.Num, 0);
      if (did > 0 && qty > 0) owned.set(did, (owned.get(did) || 0) + qty);
    }

    const candidateTreasureIds = [];
    if (requestedId > 0) {
      candidateTreasureIds.push(requestedId);
    } else {
      const debrisCfg = loadCfg("TreasureDebrisModel.json");
      const rawItems = debrisCfg && typeof debrisCfg === "object"
        ? (debrisCfg.items && typeof debrisCfg.items === "object" ? debrisCfg.items : debrisCfg)
        : {};
      const byDebrisId = new Map();
      const rows = Array.isArray(rawItems) ? rawItems : Object.values(rawItems);
      for (const r of rows) {
        if (!r || typeof r !== "object") continue;
        const did = toInt(r.ID ?? r.Id ?? r.id, 0);
        const tid = toInt(r.treasureModelID, 0);
        if (did > 0 && tid > 0) byDebrisId.set(did, tid);
      }
      const seenTids = new Set();
      for (const did of owned.keys()) {
        const tid = byDebrisId.get(did) || 0;
        if (tid > 0 && !seenTids.has(tid)) {
          seenTids.add(tid);
          candidateTreasureIds.push(tid);
        }
      }
    }

    const composedEntries = [];
    const touchedShards = new Set();
    let totalBudget = 50;

    for (const tid of candidateTreasureIds) {
      if (totalBudget <= 0) break;
      const shards = resolve_treasure_debris_shards(tid)
        .map((s) => toInt(s?.ID ?? s?.Id ?? s?.id ?? s, 0))
        .filter((id) => id > 0);
      if (shards.length === 0) continue;

      let maxSets = Infinity;
      for (const sid of shards) {
        maxSets = Math.min(maxSets, owned.get(sid) || 0);
      }
      if (!Number.isFinite(maxSets) || maxSets <= 0) continue;

      const composeCount = Math.min(maxSets, totalBudget);
      totalBudget -= composeCount;
      for (const sid of shards) {
        grant_treasure_debris(conn, playerId, sid, -composeCount);
        owned.set(sid, Math.max(0, (owned.get(sid) || 0) - composeCount));
        touchedShards.add(sid);
      }
      composedEntries.push({
        ResourceTypeSub: Math.floor(tid / 10000),
        TreasureModelId: tid,
        ModelId: tid,
        Num: composeCount,
      });
    }

    if (composedEntries.length === 0) {
      return err("Không đủ mảnh Bảo Vật để hợp thành");
    }

    const reward = { Treasure: composedEntries };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.TreasureDebrisInfo = get_treasure_debris_avatar_map(conn, playerId, Array.from(touchedShards));
    return ok(
      {
        IsTreasureDebrisNotEnough: 1,
        BaseGetGameResourceList: [{ Treasure: av.TreasureInfo || composedEntries }],
        TreasureInfo: av.TreasureInfo || [],
      },
      av,
    );
  }

  return null;
}

// ============================================================================
// 7. DAFUWENG (MILLIONAIRE) & TIMED ACTIVITY / MISC V600 RPCS
// ============================================================================

function handleTimedAndMisc(conn, playerId, key, data, ctx) {
  const now = nowTs();

  if (key.startsWith("timedmillionaire.")) {
    const method = key.split(".")[1];
    const actId = toInt(arg(data, 0, 1), 1);
    const st = load_feature_state(conn, playerId, "v600_millionaire", () => ({
      Info: {
        ActivityId: actId,
        LatticeNum: 1,
        CircleNum: 0,
        DiceNum: 10,
        RewardIdStr: "",
        EndDate: now + 7 * 86400,
      },
      ChargeMoney: 0,
      LatticeRelation: Array.from({ length: 24 }, (_, i) => ({
        Id: i + 1,
        LatticeNum: i + 1,
        Reward: "1112,0,10000",
      })),
      CircleRelation: [
        { Id: 1, CircleNum: 1, Reward: "1111,0,100" },
        { Id: 2, CircleNum: 3, Reward: "1111,0,300" },
        { Id: 3, CircleNum: 5, Reward: "1605,16050001,50" },
      ],
    }));

    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok(st);
    }
    if (method === "dice") {
      const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
      const milCfg = getLuaSingleCfg("MillionaireConfig.lua");
      const diceUseStr = String(milCfg.goodID || "1605,16050103,1");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, diceUseStr, ctx, count);
      if (!okSpend) return err(spendErr || "Không đủ Xúc Xắc Phú Ông");

      const milModel = getLuaItems("MillionaireModel.lua");
      const boardLen = Math.max(24, Object.keys(milModel).length || 28);
      const diceWeights = getLuaItems("MillionaireDiceRelation.lua");
      const weightRows = Array.isArray(diceWeights) ? diceWeights : Object.values(diceWeights || {});
      const steps = [];
      let cur = toInt(st.Info.LatticeNum, 1);
      const rewards = [];
      const totalW = weightRows.length >= 6
        ? weightRows.reduce((s, r) => s + Math.max(1, toInt(r?.weight, 1)), 0)
        : 0;
      const latticeMap = new Map();
      for (const l of st.LatticeRelation || []) {
        latticeMap.set(toInt(l?.LatticeNum ?? l?.Id, 0), l);
      }
      for (let i = 0; i < count; i++) {
        let roll = Math.floor(Math.random() * 6) + 1;
        if (totalW > 0) {
          let pick = Math.floor(Math.random() * totalW);
          for (const wr of weightRows) {
            pick -= Math.max(1, toInt(wr?.weight, 1));
            if (pick < 0) {
              roll = Math.max(1, Math.min(6, toInt(wr?.num, roll)));
              break;
            }
          }
        }
        steps.push(roll);
        cur += roll;
        if (cur > boardLen) {
          const laps = Math.floor((cur - 1) / boardLen);
          st.Info.CircleNum = toInt(st.Info.CircleNum, 0) + laps;
          cur = ((cur - 1) % boardLen) + 1;
        }
        const lat = latticeMap.get(((cur - 1) % 24) + 1);
        rewards.push(
          rewardOrFallback(lat?.Reward, buildBasicReward(15000, 16050001, 3, 1605)),
        );
      }
      st.Info.LatticeNum = cur;
      const av = grant_reward_list(conn, playerId, rewards, ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok({ Step: steps, Info: st.Info, BaseGetGameResourceList: rewards }, av);
    }
    if (method === "reward") {
      const rid = toInt(arg(data, 1, 1), 1);
      const cRel = (st.CircleRelation || []).find((c) => toInt(c.Id, 0) === rid || toInt(c.CircleNum, 0) === rid);
      if (!cRel) return err("Mốc thưởng vòng Đại Phú Ông không hợp lệ");
      const reqCircles = Math.max(1, toInt(cRel.CircleNum, 1));
      if (!temp_unlimited_config.is_unlimited() && toInt(st.Info.CircleNum, 0) < reqCircles) {
        return err(`Cần hoàn thành ${reqCircles} vòng để nhận thưởng này`);
      }
      const claimKey = String(toInt(cRel.Id, rid));
      const claimed = new Set(String(st.Info.RewardIdStr || "").split(",").filter(Boolean));
      if (claimed.has(claimKey) || claimed.has(String(rid))) return err("Phần thưởng vòng này đã nhận");
      claimed.add(claimKey);
      st.Info.RewardIdStr = [...claimed].join(",");
      const reward = rewardOrFallback(cRel.Reward, { PlayerAttr: [{ ResourceTypeSub: 1111, Num: 100 }] });
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("timedmountexchange.")) {
    const method = key.split(".")[1];
    const defaultMountExchange = () => [
      { ExchangeId: 1, Id: 1, BaseMountModelId: 26010001, TargetMountModelId: 26010002, Price: 100, Discount: 1, IsHaveTargetMount: 0, IsHaveBaseMount: 1, BuyCount: 0, MaxCount: 5 },
      { ExchangeId: 2, Id: 2, BaseMountModelId: 26010002, TargetMountModelId: 26010003, Price: 200, Discount: 1, IsHaveTargetMount: 0, IsHaveBaseMount: 0, BuyCount: 0, MaxCount: 5 },
      { ExchangeId: 3, Id: 3, BaseMountModelId: 26010003, TargetMountModelId: 26010004, Price: 400, Discount: 1, IsHaveTargetMount: 0, IsHaveBaseMount: 0, BuyCount: 0, MaxCount: 5 },
    ];
    const defaultChipBuy = () => [
      { BuyId: 1, Id: 1, Price: 50, Discount: 1, Reward: [{ ResourceTypeSub: 2801, ModelId: 28010001, Count: 1 }], BuyCount: 0, MaxCount: 10 },
      { BuyId: 2, Id: 2, Price: 80, Discount: 1, Reward: [{ ResourceTypeSub: 2801, ModelId: 28010002, Count: 1 }], BuyCount: 0, MaxCount: 10 },
    ];
    const st = load_feature_state(conn, playerId, "v600_mount_exchange", () => ({
      ActivityInfo: { ShowEndDate: now + 7 * 86400, Score: 0 },
      MountExchangeInfo: defaultMountExchange(),
      ChipBuyInfo: defaultChipBuy(),
    }));
    if (!st.ActivityInfo || typeof st.ActivityInfo !== "object") st.ActivityInfo = { ShowEndDate: now + 7 * 86400, Score: 0 };
    if (!toInt(st.ActivityInfo.ShowEndDate, 0)) st.ActivityInfo.ShowEndDate = toInt(st.ActivityInfo.EndDate, now + 7 * 86400);
    st.ActivityInfo.Score = Math.max(0, toInt(st.ActivityInfo.Score ?? st.ActivityInfo.TotalScore, 0));
    // Also read real mount ownership if stored in goddomain state
    const gdSt = load_feature_state(conn, playerId, "v600_goddomain", () => null);
    const ownedMounts = new Set(Array.isArray(gdSt?.MountList) ? gdSt.MountList.map((m) => toInt(m?.ModelId ?? m?.MountModelId ?? m, 0)) : [26010001]);
    if (!Array.isArray(st.MountExchangeInfo) || !st.MountExchangeInfo[0]?.TargetMountModelId) {
      st.MountExchangeInfo = defaultMountExchange();
    }
    st.MountExchangeInfo = st.MountExchangeInfo.map((m) => {
      const baseId = toInt(m.BaseMountModelId, 26010001);
      const tgtId = toInt(m.TargetMountModelId, 26010002);
      const exId = toInt(m.ExchangeId ?? m.Id, 1);
      return {
        ...m,
        ExchangeId: exId,
        Id: exId,
        BaseMountModelId: baseId,
        TargetMountModelId: tgtId,
        Price: Math.max(1, toInt(m.Price, 100)),
        Discount: Math.max(1, Number(m.Discount || 1)),
        IsHaveBaseMount: (ownedMounts.has(baseId) || temp_unlimited_config.is_unlimited()) ? 1 : toInt(m.IsHaveBaseMount, 0),
        IsHaveTargetMount: ownedMounts.has(tgtId) || toInt(m.BuyCount, 0) > 0 ? 1 : 0,
      };
    });
    if (!Array.isArray(st.ChipBuyInfo) || !Array.isArray(st.ChipBuyInfo[0]?.Reward)) {
      st.ChipBuyInfo = defaultChipBuy();
    }
    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok(st);
    }
    if (method === "buychip") {
      const id = toInt(arg(data, 0, 0), 0);
      const entry = st.ChipBuyInfo.find((c) => toInt(c.BuyId ?? c.Id, 0) === id);
      if (!entry) return err("Gói mua Chip không tồn tại");
      const maxCnt = Math.max(1, toInt(entry.MaxCount, 10));
      if (!temp_unlimited_config.is_unlimited() && toInt(entry.BuyCount, 0) >= maxCnt) {
        return err("Đã đạt giới hạn mua gói Chip này");
      }
      const scoreCost = Math.max(1, Math.round(toInt(entry.Price, 50) * Number(entry.Discount || 1)));
      if (!temp_unlimited_config.is_unlimited() && st.ActivityInfo.Score < scoreCost) {
        return err("Không đủ điểm tích lũy để mua");
      }
      if (!temp_unlimited_config.is_unlimited()) {
        st.ActivityInfo.Score -= scoreCost;
      }
      entry.BuyCount = toInt(entry.BuyCount, 0) + 1;
      const chipSpec = Array.isArray(entry.Reward) && entry.Reward[0] ? entry.Reward[0] : { ResourceTypeSub: 2801, ModelId: 28010001, Count: 1 };
      const reward = { Chip: [{ ChipModelId: chipSpec.ModelId || 28010001, Num: chipSpec.Count || 1 }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok({ ...st, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "exchange") {
      const id = toInt(arg(data, 0, 0), 0);
      const entry = st.MountExchangeInfo.find((m) => toInt(m.ExchangeId ?? m.Id, 0) === id);
      if (!entry) return err("Gói đổi tọa kỵ không tồn tại");
      if (entry.IsHaveTargetMount === 1) return err("Bạn đã sở hữu tọa kỵ này");
      if (!temp_unlimited_config.is_unlimited() && entry.IsHaveBaseMount === 0) return err("Bạn chưa có tọa kỵ điều kiện");
      const scoreCost = Math.max(1, Math.round(entry.Price * Number(entry.Discount || 1)));
      if (!temp_unlimited_config.is_unlimited() && st.ActivityInfo.Score < scoreCost) {
        return err("Không đủ điểm để đổi tọa kỵ");
      }
      if (!temp_unlimited_config.is_unlimited()) {
        st.ActivityInfo.Score -= scoreCost;
      }
      entry.BuyCount = toInt(entry.BuyCount, 0) + 1;
      entry.IsHaveTargetMount = 1;
      const nextGd = gdSt && typeof gdSt === "object" ? gdSt : { MountList: [{ ModelId: 26010001, Lv: 1 }] };
      if (!Array.isArray(nextGd.MountList)) nextGd.MountList = [];
      if (!nextGd.MountList.some((m) => toInt(m?.ModelId ?? m, 0) === entry.TargetMountModelId)) {
        nextGd.MountList.push({ ModelId: entry.TargetMountModelId, Lv: 1 });
        save_feature_state(conn, playerId, "v600_goddomain", nextGd);
      }
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok({ ActivityInfo: st.ActivityInfo, MountExchangeInfo: st.MountExchangeInfo });
    }
  }

  if (key.startsWith("timedscorenew.")) {
    const method = key.split(".")[1];
    const buildDefaultDailyRelation = () => {
      const tierTemplates = [
        { RankMin: 1, RankMax: 1, Reward: "1605,16050003,30" },
        { RankMin: 2, RankMax: 3, Reward: "1605,16050002,25" },
        { RankMin: 4, RankMax: 10, Reward: "1605,16050001,20" },
        { RankMin: 11, RankMax: 50, Reward: "1111,0,300" },
      ];
      const rel = {};
      for (let day = 1; day <= 7; day++) {
        rel[String(day)] = tierTemplates.map((t) => ({
          Days: day,
          RankMin: t.RankMin,
          RankMax: t.RankMax,
          Reward: t.Reward,
        }));
      }
      return rel;
    };
    const buildDefaultBoxRewards = () => {
      const boxTemplates = [
        { Num: 100, Reward: "1112,0,50000||1605,16050001,10" },
        { Num: 300, Reward: "1111,0,200||1605,16050001,20" },
        { Num: 600, Reward: "1111,0,500||1605,16050002,15" },
      ];
      const map = {};
      for (let day = 1; day <= 7; day++) {
        map[String(day)] = boxTemplates.map((b) => ({ Num: b.Num, Reward: b.Reward }));
      }
      return map;
    };
    const buildDefaultTotalRelation = () => [
      { RankMin: 1, RankMax: 1, Reward: "1111,0,2000||1605,16050003,50" },
      { RankMin: 2, RankMax: 3, Reward: "1111,0,1200||1605,16050002,35" },
      { RankMin: 4, RankMax: 10, Reward: "1111,0,800||1605,16050001,25" },
      { RankMin: 11, RankMax: 50, Reward: "1111,0,400||1605,16050001,15" },
      { RankMin: 51, RankMax: 100, Reward: "1111,0,200||1112,0,100000" },
    ];

    const st = load_feature_state(conn, playerId, "v600_score_new", () => ({
      Info: { Score: 500, DailyScore: 200, Reward: "", EndDate: now + 7 * 86400 },
      DailyRelation: buildDefaultDailyRelation(),
      Reward: buildDefaultBoxRewards(),
      Relation: buildDefaultTotalRelation(),
      DailyRank: [],
      Rank: [],
      MyRank: 1,
    }));

    // Normalize/migrate existing saved states so IntegralRankingScene.lua never hits nil RankMin/RankMax/Reward/MyRank
    if (!st.Info || typeof st.Info !== "object") {
      st.Info = { Score: 500, DailyScore: 200, Reward: "", EndDate: now + 7 * 86400 };
    }
    st.Info.Score = Math.max(0, toInt(st.Info.Score, 500));
    st.Info.DailyScore = Math.max(0, toInt(st.Info.DailyScore, 200));
    if (typeof st.Info.Reward !== "string") {
      const legacyDraw = Array.isArray(st.Info.DrawList)
        ? st.Info.DrawList.map((n) => toInt(n, 0)).filter((n) => n > 0)
        : [];
      st.Info.Reward = [...new Set(legacyDraw)].join(",");
    }
    st.Info.EndDate = toInt(st.Info.EndDate, 0) > now ? toInt(st.Info.EndDate, now + 7 * 86400) : now + 7 * 86400;

    const validDailyRelation =
      st.DailyRelation &&
      typeof st.DailyRelation === "object" &&
      !Array.isArray(st.DailyRelation) &&
      Object.keys(st.DailyRelation).length >= 7 &&
      Object.entries(st.DailyRelation).every(
        ([k, arr]) =>
          Array.isArray(arr) &&
          arr.length > 0 &&
          arr.every(
            (r) =>
              r &&
              Number.isFinite(Number(r.Days)) &&
              Number.isFinite(Number(r.RankMin)) &&
              Number.isFinite(Number(r.RankMax)) &&
              typeof r.Reward === "string" &&
              r.Reward.length > 0 &&
              String(r.Days) === String(k),
          ),
      );
    if (!validDailyRelation) {
      st.DailyRelation = buildDefaultDailyRelation();
    }

    const validBoxReward =
      st.Reward &&
      typeof st.Reward === "object" &&
      !Array.isArray(st.Reward) &&
      Object.keys(st.Reward).length >= 7 &&
      Object.values(st.Reward).every(
        (arr) =>
          Array.isArray(arr) &&
          arr.length > 0 &&
          arr.every((b) => b && Number.isFinite(Number(b.Num)) && typeof b.Reward === "string" && b.Reward.length > 0),
      );
    if (!validBoxReward) {
      st.Reward = buildDefaultBoxRewards();
    }

    const validTotalRelation =
      Array.isArray(st.Relation) &&
      st.Relation.length > 0 &&
      st.Relation.every(
        (r) =>
          r &&
          Number.isFinite(Number(r.RankMin)) &&
          Number.isFinite(Number(r.RankMax)) &&
          typeof r.Reward === "string" &&
          r.Reward.length > 0,
      );
    if (!validTotalRelation) {
      st.Relation = buildDefaultTotalRelation();
    }

    const { list: dailyRankList } = buildSharedRankList(conn, "shared_score_new_daily", playerId, st.Info.DailyScore);
    const { list: totalRankList, myRank } = buildSharedRankList(conn, "shared_score_new_total", playerId, st.Info.Score);
    st.DailyRank = dailyRankList;
    st.Rank = totalRankList;
    st.MyRank = toInt(typeof myRank === "object" && myRank !== null ? myRank.Rank : myRank, 0);

    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_score_new", st);
      return ok(st);
    }
    if (method === "getreward") {
      // IntegralRankingScene.lua:849 passes {mActivityId, num}
      const rawA0 = toInt(arg(data, 0, 1), 1);
      const day = rawA0 >= 1 && rawA0 <= 7 ? rawA0 : Math.max(1, Math.min(7, toInt(st.Info.Day, 1)));
      const num = toInt(arg(data, 1, 0), 0);
      const dayBoxes = st.Reward[String(day)] || st.Reward["1"] || [];
      const boxCfg = dayBoxes.find((b) => toInt(b.Num, 0) === num) || null;
      if (!boxCfg || num <= 0) {
        return err("Mốc thưởng tích điểm không hợp lệ");
      }
      if (!temp_unlimited_config.is_unlimited() && toInt(st.Info.Score, 0) < num && toInt(st.Info.DailyScore, 0) < num) {
        return err("Chưa đủ điểm tích lũy để nhận mốc thưởng này");
      }
      const claimed = new Set(String(st.Info.Reward || "").split(",").filter(Boolean));
      if (claimed.has(String(num))) return err("Phần thưởng mốc tích điểm này đã nhận");
      claimed.add(String(num));
      st.Info.Reward = [...claimed].join(",");
      const reward = rewardOrFallback(boxCfg.Reward, buildBasicReward(20000, 16050001, 10, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_score_new", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("timespalacetreasures.")) {
    const method = key.split(".")[1];
    const defaultPalaceCfg = () => [
      { ActivityId: 1, Id: 1, NeedCharge: 10, ChargeMoney: 10, BuyNum: 100, EndDate: now + 7 * 86400, IsReceive: 0, Reward: "1111,0,200", GetResource: "1111,0,200" },
      { ActivityId: 1, Id: 2, NeedCharge: 50, ChargeMoney: 50, BuyNum: 200, EndDate: now + 7 * 86400, IsReceive: 0, Reward: "1605,16050001,30", GetResource: "1605,16050001,30" },
    ];
    const st = load_feature_state(conn, playerId, "v600_palace_treasures", () => ({
      ChargeMoney: 0,
      Config: defaultPalaceCfg(),
    }));
    const chargeState = load_feature_state(conn, playerId, "timed_charge", () => ({ ChargeNum: 0 }));
    const realCharge = temp_unlimited_config.is_unlimited()
      ? Math.max(100, toInt(chargeState?.ChargeNum, 0))
      : toInt(chargeState?.ChargeNum, 0);
    st.ChargeMoney = realCharge;
    if (!Array.isArray(st.Config) || st.Config.length === 0) {
      st.Config = defaultPalaceCfg();
    }
    for (const cfg of st.Config) {
      const needVal = toInt(cfg.ChargeMoney ?? cfg.NeedCharge, 10);
      cfg.NeedCharge = needVal;
      cfg.ChargeMoney = needVal;
      cfg.BuyNum = Math.max(0, toInt(cfg.BuyNum, needVal * 10));
      const resStr = String(cfg.GetResource || cfg.Reward || "1111,0,200");
      cfg.Reward = resStr;
      cfg.GetResource = resStr;
      if (toInt(cfg.IsReceive, 0) !== 2) {
        cfg.IsReceive = realCharge >= needVal ? 1 : 0;
      }
      if (!toInt(cfg.EndDate, 0) || toInt(cfg.EndDate, 0) < now) cfg.EndDate = now + 7 * 86400;
    }
    if (method === "getinfo") return ok(st);
    if (method === "receive") {
      const id = toInt(arg(data, 1, 1), 1);
      const cfg = (st.Config || []).find((c) => toInt(c.Id, 0) === id);
      if (!cfg) return err("Gói kho báu không tồn tại");
      if (toInt(cfg.IsReceive, 0) === 2) return err("Bạn đã nhận phần thưởng này rồi");
      if (toInt(cfg.IsReceive, 0) !== 1) return err("Chưa đủ mốc nạp để nhận thưởng");
      const buyCost = Math.max(0, toInt(cfg.BuyNum, 0));
      let spendAv = {};
      if (buyCost > 0 && !temp_unlimited_config.is_unlimited()) {
        const [okSp, spAv] = spend_currency(conn, playerId, "diamond", buyCost);
        if (!okSp) return err(`Không đủ ${buyCost} Kim Cương để mua gói kho báu`);
        spendAv = spAv || {};
      }
      cfg.IsReceive = 2;
      const reward = rewardOrFallback(cfg.GetResource || cfg.Reward, buildBasicReward(30000, 16050001, 20, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_palace_treasures", st);
      return ok({ BaseGetGameResourceList: [reward], Config: st.Config }, av);
    }
  }

  if (key.startsWith("timedbuf.")) {
    const method = key.split(".")[1];
    const p = getPlayerRow(conn, playerId);
    const defaultRelation = () => [
      { BufId: 1, Online: 30, Reward: "1111,0,300||1112,0,100000||1605,16050001,10" },
      { BufId: 2, Online: 60, Reward: "1111,0,600||1112,0,200000||1605,16050002,15" },
      { BufId: 3, Online: 120, Reward: "1111,0,1200||1112,0,500000||1605,16050003,20" },
    ];
    const chargeVal = Math.max(100, toInt(p.vip, 0) * 100);
    const defaultInfo = () => [
      { Id: 1, Online: 30, Charge: chargeVal, RewardId: "" },
      { Id: 2, Online: 60, Charge: chargeVal, RewardId: "" },
      { Id: 3, Online: 120, Charge: chargeVal, RewardId: "" },
    ];
    const st = load_feature_state(conn, playerId, "v600_timed_buf", () => ({
      Info: defaultInfo(),
      Relation: defaultRelation(),
    }));

    // Normalize/migrate legacy object-shaped Info or missing Relation so ActiveFeedbackLayer.lua never crashes
    const validRelation =
      Array.isArray(st.Relation) &&
      st.Relation.length >= 3 &&
      [1, 2, 3].every((bid) =>
        st.Relation.some(
          (r) =>
            r &&
            toInt(r.BufId, 0) === bid &&
            toInt(r.Online, 0) > 0 &&
            typeof r.Reward === "string" &&
            r.Reward.length > 0,
        ),
      );
    if (!validRelation) {
      st.Relation = defaultRelation();
    }

    const legacyClaimed =
      !Array.isArray(st.Info) && st.Info && Array.isArray(st.Info.ClaimedIds)
        ? st.Info.ClaimedIds.map((x) => toInt(x, 0)).filter((x) => x >= 1 && x <= 3)
        : [];
    if (!Array.isArray(st.Info) || st.Info.length === 0) {
      st.Info = defaultInfo();
      if (legacyClaimed.length > 0) {
        st.Info[st.Info.length - 1].RewardId = [...new Set(legacyClaimed)].join(",");
      }
    } else {
      const minOnlineByDay = [30, 60, 120];
      st.Info = st.Info.slice(0, 3).map((entry, idx) => ({
        Id: idx + 1,
        Online: Math.max(minOnlineByDay[idx] || 30, toInt(entry?.Online, minOnlineByDay[idx] || 30)),
        Charge: Math.max(chargeVal, toInt(entry?.Charge, chargeVal)),
        RewardId: entry?.RewardId === null || entry?.RewardId === undefined ? "" : String(entry.RewardId),
      }));
    }

    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_timed_buf", st);
      return ok({ Info: st.Info, Relation: st.Relation });
    }
    if (method === "reward") {
      const rawA0 = toInt(arg(data, 0, 1), 1);
      const buffId = toInt(arg(data, 1, 0), 0);
      const relCfg = st.Relation.find((r) => toInt(r.BufId, 0) === buffId);
      if (!relCfg) {
        return err("Mốc thưởng năng động không hợp lệ");
      }
      const targetEntry = st.Info.find((entry) => toInt(entry.Id, 0) === rawA0) || st.Info[st.Info.length - 1];
      if (!temp_unlimited_config.is_unlimited() && toInt(targetEntry.Online, 0) < toInt(relCfg.Online, 0)) {
        return err("Chưa đủ thời gian online để nhận thưởng");
      }
      const existingIds = String(targetEntry.RewardId || "").split(",").filter(Boolean);
      if (existingIds.some((idStr) => toInt(idStr, 0) === buffId)) {
        return err("Phần thưởng năng động này đã nhận");
      }
      existingIds.push(String(buffId));
      targetEntry.RewardId = [...new Set(existingIds)].join(",");
      const reward = rewardOrFallback(relCfg.Reward, buildBasicReward(15000, 16050001, 5, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_timed_buf", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("wechatsign.")) {
    const method = key.split(".")[1];
    const vnDay = new Date((now + 25200) * 1000).getUTCDay();
    const weekday = vnDay === 0 ? 7 : vnDay;
    const defaultRel = [
      { Id: 1, Reward: "1111,0,100" },
      { Id: 2, Reward: "1112,0,50000" },
      { Id: 3, Reward: "1605,16050001,5" },
      { Id: 4, Reward: "1111,0,150" },
      { Id: 5, Reward: "1605,16050002,3" },
      { Id: 6, Reward: "1112,0,100000" },
      { Id: 7, Reward: "1111,0,300" },
    ];
    const st = load_feature_state(conn, playerId, "v600_wechat_sign", () => ({
      RewardOfWeek: "",
      LastWeekKey: "",
    }));
    if (Array.isArray(st.RewardOfWeek)) {
      const legacyNums = [];
      st.RewardOfWeek.forEach((v, idx) => {
        if (toInt(v, 0) > 0) legacyNums.push(idx + 1);
      });
      st.RewardOfWeek = legacyNums.join(",");
    }
    const rewardSet = new Set(String(st.RewardOfWeek || "").split(",").map((x) => toInt(x, 0)).filter((x) => x >= 1 && x <= 7));
    const canReward = !rewardSet.has(weekday);
    if (method === "getinfo") {
      return ok({
        IsBound: true,
        IsCanReward: canReward,
        RewardOfWeek: [...rewardSet].sort((a, b) => a - b).join(","),
        Relation: defaultRel,
      });
    }
    if (method === "reward") {
      if (!canReward) return err("Hôm nay bạn đã nhận quà điểm danh rồi");
      rewardSet.add(weekday);
      st.RewardOfWeek = [...rewardSet].sort((a, b) => a - b).join(",");
      const dayRel = defaultRel.find((r) => r.Id === weekday) || defaultRel[0];
      const reward = rewardOrFallback(dayRel.Reward, buildBasicReward(10000, 16050001, 5, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_wechat_sign", st);
      return ok({
        IsBound: true,
        IsCanReward: false,
        RewardOfWeek: st.RewardOfWeek,
        Relation: defaultRel,
        BaseGetGameResourceList: [reward],
      }, av);
    }
  }

  if (key === "customer.getinfo") {
    return ok({ Link: "" });
  }

  if (key === "svip.commitqq") {
    const qq = toStr(arg(data, 0, ""));
    const wallet = load_feature_state(conn, playerId, "v600_wallet", () => ({}));
    wallet.SvipState = 1;
    wallet.SvipContact = qq;
    save_feature_state(conn, playerId, "v600_wallet", wallet);
    return ok({ SvipState: 1 }, { SvipState: 1 });
  }

  if (key === "goods.goodsvoucherconfigitem") {
    const modelId = toInt(arg(data, 1, 0), 0);
    return ok({ GoodsModelId: modelId, Status: 2, Crdate: now, Value: 100 });
  }

  if (key === "bddinfo.onekeymax") {
    const p = getPlayerRow(conn, playerId);
    const reward = buildBasicReward(50000, 16050002, 10, 1605);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({
      Info: {
        StarCount: 30,
        MaxStarCount: 30,
        FAP: toInt(p.fap, 50000),
        MaxThreeFloor: 10,
        NodeInfo: [],
        ResetCount: 1,
        NeedReset: false,
        NeedDrawReward: false,
        NeedSelectBuff: false,
        BeforeFloorStarCount: 3,
        Feats: 500,
        CanUseStarCount: 10,
      },
      BuffInfo: [],
      BaseGetGameResourceList: [reward],
      BoxGetGameResourceList: [],
    }, av);
  }

  if (key === "gddh.onekeychallenge") {
    const reward = buildBasicReward(25000, 16050001, 5, 1605);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({ IntervalNum: 150, BaseGetGameResourceList: [reward] }, av);
  }

  if (key === "pvpinter.getslotformations" || key === "pvpinter.formation" || key === "slot.getslotformations") {
    const targetId = arg(data, 0, playerId);
    const formation = _build_remote_formation(conn, playerId, targetId, ctx) || {};
    const playerInfo = formation.PlayerInfo && typeof formation.PlayerInfo === "object"
      ? { ...formation.PlayerInfo, Vip: toInt(formation.PlayerInfo.Vip, 0) }
      : { PlayerId: String(targetId || playerId), Vip: 0, Lv: 1, FAP: 10000 };
    const safeFormation = { ...formation, PlayerInfo: playerInfo };
    return ok({
      ...safeFormation,
      Formation: safeFormation,
      Vip: playerInfo.Vip,
      SkillInfos: safeFormation.SkillInfos || [],
      CombatPet: safeFormation.CombatPet || null,
    });
  }

  if (key === "redbag.getranklist") {
    return ok(buildRankList(conn, playerId, 500));
  }

  if (key === "xhzw.xhzwalterluckforonekey") {
    const reward = buildBasicReward(20000, 16050001, 5, 1605);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({
      Integral: 1000,
      PerIntegral: 200,
      AlterCount: 5,
      TotalAlterCount: 20,
      LipNum: 10,
      BaseGetGameResourceList: [reward],
    }, av);
  }

  if (key === "player.beat") {
    return ok({ TimeTick: now });
  }

  return null;
}

// ============================================================================
// 8. GUILDFB & GUILDPVP (GUILD WARFARE)
// ============================================================================

function handleGuildV600(conn, playerId, key, data, ctx) {
  const p = getPlayerRow(conn, playerId);
  const { guild } = mp.getPlayerGuild(conn, playerId, p.server_id);
  const myGuildId = guild ? String(guild.Id) : "10000000-0000-0000-0000-000000000001";
  const myGuildName = guild ? String(guild.Name) : "Khuyển Dạ Xoa";

  if (key === "guild.buildreward") {
    const rewardId = toInt(arg(data, 0, 15), 15);
    const st = load_feature_state(conn, playerId, "v600_guild_build", () => ({ BuildReward: [] }));
    if (st.BuildReward.includes(rewardId)) return err("Quà xây dựng Bang Hội này đã nhận");
    const brTbl = getLuaItems("GuildBuildRewardRelation.lua");
    const brRow = brTbl[String(rewardId)] || Object.values(brTbl)[Math.max(0, rewardId - 1)] || null;
    st.BuildReward.push(rewardId);
    save_feature_state(conn, playerId, "v600_guild_build", st);
    const reward = rewardOrFallback(brRow?.reward, buildBasicReward(20000, 16050001, 5, 1605));
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({ BuildReward: st.BuildReward, BaseGetGameResourceList: [reward] }, av);
  }

  if (key === "guild.getguildmembers") {
    const list = [
      {
        Id: playerId,
        PlayerId: playerId,
        Name: String(p.player_name || "Chiến Binh"),
        Lv: toInt(p.lv, 50),
        FAP: toInt(p.fap, 50000),
        HeadImageId: toInt(p.head_image_id, 12010001),
        IsCanCombat: true,
      },
      ...rank_fixtures().map((b) => ({
        Id: b.PlayerId,
        PlayerId: b.PlayerId,
        Name: b.Name,
        Lv: b.Lv,
        FAP: b.FAP,
        HeadImageId: b.HeadImageId,
        IsCanCombat: true,
      })),
    ];
    return ok({ GuildMembersInfo: list });
  }

  if (key === "guild.updatename") {
    const newName = toStr(arg(data, 0, "")).trim();
    if (!newName) return err("Tên Bang Hội không hợp lệ");
    const st = load_feature_state(conn, playerId, "v600_guild_meta", () => ({}));
    st.Name = newName;
    save_feature_state(conn, playerId, "v600_guild_meta", st);
    return ok({ Name: newName }, { GuildName: newName });
  }

  if (key.startsWith("guildfb.")) {
    const method = key.split(".")[1];
    const st = load_feature_state(conn, playerId, "v600_guildfb", () => ({
      GuildFbInfo: {
        FightCount: 5,
        BuyCount: 0,
        Score: 100,
        FirstReward: [],
        ChapterReward: [],
      },
      GlobalGuildFbInfo: {
        ChapterId: 1,
        NodeList: [
          { NodeId: 101, HpPercent: 100, IsPass: 0 },
          { NodeId: 102, HpPercent: 100, IsPass: 0 },
          { NodeId: 103, HpPercent: 100, IsPass: 0 },
        ],
      },
      UsePointsList: [],
    }));

    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_guildfb", st);
      return ok({ GlobalGuildFbInfo: st.GlobalGuildFbInfo, GuildFbInfo: st.GuildFbInfo });
    }
    if (method === "buycount") {
      const times = Math.max(1, Math.min(10, toInt(arg(data, 0, 1), 1)));
      const buyTbl = getLuaItems("GuildFbFightnumBuyRelation.lua");
      const curBought = toInt(st.GuildFbInfo.BuyCount, 0);
      let diamondNeed = 0;
      for (let i = 1; i <= times; i++) {
        const row = buyTbl[String(curBought + i)] || buyTbl["2"];
        diamondNeed += Math.max(50, toInt(row?.useDiamond, (curBought + i) * 100));
      }
      const [okSpend, spendAv] = spend_currency(conn, playerId, "diamond", diamondNeed);
      if (!okSpend) return err("Kim Cương không đủ để mua lượt Phó Bản Bang");
      st.GuildFbInfo.FightCount = toInt(st.GuildFbInfo.FightCount, 0) + times;
      st.GuildFbInfo.BuyCount = curBought + times;
      save_feature_state(conn, playerId, "v600_guildfb", st);
      return ok({ GuildFbInfo: st.GuildFbInfo }, spendAv);
    }
    if (method === "getfightinfo") {
      const nodeId = toInt(arg(data, 1, 101), 101);
      const fightObj = _round32g_fight_info(conn, playerId, ctx, 12013005, 50000, false, true, "guildfb", nodeId);
      return ok(fightObj);
    }
    if (method === "fight") {
      const nodeId = toInt(arg(data, 1, 101), 101);
      st.GuildFbInfo.FightCount = Math.max(0, toInt(st.GuildFbInfo.FightCount, 5) - 1);
      st.GuildFbInfo.Score = toInt(st.GuildFbInfo.Score, 0) + 100;
      const node = (st.GlobalGuildFbInfo.NodeList || []).find((n) => toInt(n.NodeId, 0) === nodeId);
      if (node) {
        node.HpPercent = Math.max(0, toInt(node.HpPercent, 100) - 50);
        if (node.HpPercent === 0) node.IsPass = 1;
      }
      const reward = buildBasicReward(30000, 16050001, 5, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_guildfb", st);
      return ok({
        IsSuccess: "True",
        HurtValue: 25000,
        Points: 100,
        Damage: 25000,
        Score: st.GuildFbInfo.Score,
        GuildFbInfo: st.GuildFbInfo,
        GlobalGuildFbInfo: st.GlobalGuildFbInfo,
        BaseGetGameResourceList: [reward],
      }, av);
    }
    if (method === "reward") {
      const nodeId = toInt(arg(data, 0, 101), 101);
      const rewardType = toInt(arg(data, 1, 1), 1);
      const listKey = rewardType === 1 ? "FirstReward" : "ChapterReward";
      if (!Array.isArray(st.GuildFbInfo[listKey])) st.GuildFbInfo[listKey] = [];
      if (!st.GuildFbInfo[listKey].includes(nodeId)) st.GuildFbInfo[listKey].push(nodeId);
      const reward = buildBasicReward(40000, 16050002, 5, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_guildfb", st);
      return ok({ GuildFbInfo: st.GuildFbInfo, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getpointsrewardinfo") {
      return ok({ UsePointsList: st.UsePointsList || [], RewardList: [] });
    }
    if (method === "lotterypointsreward") {
      const score = toInt(arg(data, 0, 100), 100);
      if (!Array.isArray(st.UsePointsList)) st.UsePointsList = [];
      st.UsePointsList.push(score);
      const reward = buildBasicReward(25000, 16050001, 8, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_guildfb", st);
      return ok({ UsePointsList: st.UsePointsList, RewardIndex: 1, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("guildfbshopbuy.")) {
    const method = key.split(".")[1];
    const shopTbl = getLuaItems("GuildFbShopRelation.lua");
    const st = load_feature_state(conn, playerId, "v600_guildfb_shop", () => ({ Bought: {} }));
    if (!st.Bought || typeof st.Bought !== "object") st.Bought = {};
    const cfgRows = Object.values(shopTbl).filter((r) => r && toInt(r.ID, 0) > 0);
    const buildShopInfo = () =>
      cfgRows.length > 0
        ? cfgRows.map((r) => {
            const outParts = String(r.outResource || "1605,16050001,1").split(",");
            const useParts = String(r.use || "1605,16050095,10").split(",");
            const id = toInt(r.ID, 1);
            return {
              Id: id,
              GoodsModelId: toInt(outParts[1], 16050001),
              Num: toInt(st.Bought[String(id)], 0),
              MaxNum: toInt(r.dailyNum, 10),
              Price: toInt(useParts[2], 10),
              OutResource: String(r.outResource || ""),
              Use: String(r.use || ""),
            };
          })
        : [
            { Id: 1, GoodsModelId: 16050001, Num: toInt(st.Bought["1"], 0), MaxNum: 10, Price: 10, OutResource: "1605,16050001,1", Use: "1605,16050095,10" },
          ];
    if (method === "getguildfbshopbuylist") return ok({ GuildFbShopInfo: buildShopInfo() });
    if (method === "guildfbshopbuy") {
      const id = toInt(arg(data, 0, 1), 1);
      const count = Math.max(1, Math.min(50, toInt(arg(data, 1, 1), 1)));
      const list = buildShopInfo();
      const item = list.find((i) => toInt(i.Id, 0) === id) || list[0];
      if (!item) return err("Không tìm thấy vật phẩm Cửa Hàng Phó Bản Bang");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, item.Use || "1605,16050095,10", ctx, count);
      if (!okSpend) return err(spendErr || "Không đủ đạo cụ đổi Cửa Hàng Phó Bản Bang");

      st.Bought[String(item.Id)] = toInt(st.Bought[String(item.Id)], 0) + count;
      const reward = rewardOrFallback(
        item.OutResource,
        { Goods: [{ ResourceTypeSub: 1605, GoodsModelId: toInt(item.GoodsModelId, 16050001), ModelId: toInt(item.GoodsModelId, 16050001), Num: count, Count: count }] },
        count,
      );
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_guildfb_shop", st);
      return ok({ BaseGetGameResourceList: [reward], GuildFbShopInfo: buildShopInfo() }, av);
    }
  }

  if (key === "globalguildfbfullrank.getguildfbfullranklist") {
    return ok([
      { Rank: 1, GuildId: myGuildId, GuildName: myGuildName, Score: 5000, ChapterId: 3, ServerName: "S1" },
      { Rank: 2, GuildId: "guild-bot-2", GuildName: "Tây Quốc Yêu Tộc", Score: 4200, ChapterId: 2, ServerName: "S1" },
    ]);
  }

  if (key.startsWith("globalguildwarfarerank.") || key.startsWith("globalguildwarfareteam.") ||
      key.startsWith("guildwarfarebet.") || key.startsWith("guildwarfareinspireinfo.")) {
    const st = load_feature_state(conn, playerId, "v600_guildpvp", () => ({
      TeamList: [
        { ArmyType: 1, Members: [playerId] },
        { ArmyType: 2, Members: [] },
        { ArmyType: 3, Members: [] },
      ],
      TotalMoney: 0,
      BattleBetInfo: [],
      InspireList: [
        { ArmyType: 1, Lv: 0, BuffR: 0 },
        { ArmyType: 2, Lv: 0, BuffR: 0 },
        { ArmyType: 3, Lv: 0, BuffR: 0 },
      ],
    }));

    if (key === "globalguildwarfarerank.gettotalinfo") {
      const round = toInt(arg(data, 0, 1), 1);
      return ok({
        Round: round,
        IsBet: st.BattleBetInfo.length > 0,
        Result: [
          { BattleId: "gw-1", GuildId1: myGuildId, GuildName1: myGuildName, GuildId2: "guild-bot-2", GuildName2: "Tây Quốc Yêu Tộc", WinGuildId: myGuildId },
        ],
      });
    }
    if (key === "globalguildwarfarerank.getbattleinfo") {
      return ok({
        BattleId: "gw-1",
        GuildId1: myGuildId,
        GuildName1: myGuildName,
        GuildId2: "guild-bot-2",
        GuildName2: "Tây Quốc Yêu Tộc",
        WinGuildId: myGuildId,
      });
    }
    if (key === "globalguildwarfarerank.getbattledetail") {
      return ok(_round32g_fight_info(conn, playerId, ctx, 12012005, 25000, true, false, "guildpvp", 1));
    }
    if (key === "globalguildwarfarerank.getteaminfo") {
      return ok({ TeamList: st.TeamList });
    }
    if (key === "globalguildwarfarerank.getguildbattlerank") {
      return ok({
        Rank: [
          { Rank: 1, GuildId: myGuildId, GuildName: myGuildName, Score: 3200, ServerName: "S1" },
          { Rank: 2, GuildId: "guild-bot-2", GuildName: "Tây Quốc Yêu Tộc", Score: 2800, ServerName: "S1" },
        ],
      });
    }
    if (key === "globalguildwarfareteam.getguildbattleteam") {
      return ok({ GuildId: myGuildId, TeamList: st.TeamList });
    }
    if (key === "globalguildwarfareteam.alterguildbattleteam") {
      const teamInfo = parseJsonMaybe(arg(data, 1, null), null);
      if (Array.isArray(teamInfo)) st.TeamList = teamInfo;
      save_feature_state(conn, playerId, "v600_guildpvp", st);
      return ok({ GuildId: myGuildId, TeamList: st.TeamList });
    }
    if (key === "guildwarfarebet.getbetinfo") {
      return ok({ TotalMoney: st.TotalMoney, BattleBetInfo: st.BattleBetInfo });
    }
    if (key === "guildwarfarebet.bet") {
      const round = toInt(arg(data, 0, 1), 1);
      const guildId = toStr(arg(data, 1, myGuildId));
      const betMoney = 10000;
      const [okSpend, spendAv] = spend_currency(conn, playerId, "gold", betMoney);
      if (!okSpend) return err("Vàng không đủ để đặt cược Bang Chiến");
      st.TotalMoney = toInt(st.TotalMoney, 0) + betMoney;
      st.BattleBetInfo.push({ Round: round, GuildId: guildId, Money: betMoney });
      save_feature_state(conn, playerId, "v600_guildpvp", st);
      return ok({ TotalMoney: st.TotalMoney, BattleBetInfo: st.BattleBetInfo }, spendAv);
    }
    if (key === "guildwarfarebet.getbetnuminfo") {
      return ok({ GuildId1Num: 12, GuildId2Num: 8 });
    }
    if (key === "guildwarfareinspireinfo.getguildbattleinspireinfo") {
      return ok({ InspireList: st.InspireList });
    }
    if (key === "guildwarfareinspireinfo.guildbattleinspire") {
      const armyType = Math.max(1, Math.min(3, toInt(arg(data, 0, 1), 1)));
      const row = st.InspireList.find((r) => toInt(r.ArmyType, 0) === armyType);
      if (row && toInt(row.Lv, 0) >= 10) return err("Cổ vũ đã đạt cấp tối đa");
      const gwCfg = getLuaSingleCfg("GuildWarfareConfig.lua");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, String(gwCfg.spending || "1111,0,50"), ctx);
      if (!okSpend) return err(spendErr || "Kim Cương không đủ để Cổ Vũ");
      if (row) {
        row.Lv = Math.min(10, toInt(row.Lv, 0) + 1);
        row.BuffR = row.Lv * 1000;
      }
      save_feature_state(conn, playerId, "v600_guildpvp", st);
      return ok({ InspireList: st.InspireList }, spendAv);
    }
  }

  return null;
}

// ============================================================================
// 9. FAIRPVP (VẠN CỔ ĐẠI HỘI)
// ============================================================================

const FAIRPVP_REPLAY_CACHE = new Map();
const FAIRPVP_REPLAY_MAX = 100;
function cacheFairPvpReplay(fightId, fightJson) {
  if (!fightId || !fightJson) return;
  if (FAIRPVP_REPLAY_CACHE.has(fightId)) FAIRPVP_REPLAY_CACHE.delete(fightId);
  FAIRPVP_REPLAY_CACHE.set(fightId, fightJson);
  while (FAIRPVP_REPLAY_CACHE.size > FAIRPVP_REPLAY_MAX) {
    const oldest = FAIRPVP_REPLAY_CACHE.keys().next().value;
    FAIRPVP_REPLAY_CACHE.delete(oldest);
  }
}

function handleFairPvp(conn, playerId, module, method, data, ctx) {
  const now = nowTs();
  const defaultHeroPool = [
    12011004, 12012005, 12013005, 12011003, 12012004, 12011002,
    12012003, 12013003, 12013004, 12011005, 12011006, 12011007,
  ];
  const st = load_feature_state(conn, playerId, "v600_fairpvp", () => ({
    State: 0,
    FightCount: 10,
    ChallengeNum: 0,
    BuyCount: 0,
    WinNum: 0,
    Point: 1000,
    Rank: 1,
    RewardState: "",
    SeasonEndTime: now + 7 * 86400,
    HeroModelIdInfo: defaultHeroPool,
    FairpvpFormationInfo: {
      Formation1: 12011004,
      Formation2: 12012005,
      Formation3: 12013005,
      Formation4: 12011003,
      Formation5: 12012004,
      Formation6: 12011002,
      FashionModelId: 19010009,
    },
    Reports: [],
  }));
  if (st.ChallengeNum === undefined || st.ChallengeNum === null) st.ChallengeNum = 0;
  if (st.BuyCount === undefined || st.BuyCount === null) st.BuyCount = 0;
  const _fpCfg0 = getLuaSingleCfg("FairpvpConfig.lua");
  const _fpDefaultCnt = Math.max(1, toInt(_fpCfg0.challengeNum, 10));
  st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
  st.SeasonFightScore = toInt(st.Point, 1000);
  if (!Array.isArray(st.HeroModelIdInfo) || st.HeroModelIdInfo.length === 0) {
    st.HeroModelIdInfo = defaultHeroPool;
  }

  if (module === "fairpvp") {
    if (method === "getfairpvpdata") {
      const { myRank } = buildSharedRankList(conn, "v600_fairpvp_rank", playerId, st.Point, { WinNum: st.WinNum });
      st.Rank = myRank.Rank;
      st.SeasonFightScore = toInt(st.Point, 1000);
      st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok(st);
    }
    if (method === "buycount") {
      const cnt = Math.max(1, Math.min(20, toInt(arg(data, 0, 1), 1)));
      const fpCfg = getLuaSingleCfg("FairpvpConfig.lua");
      const [okSpend, spendAv, spendErr] = spend_resource_str(
        conn,
        playerId,
        String(fpCfg.addChallengeNum || "1111,0,500"),
        ctx,
        cnt,
      );
      if (!okSpend) return err(spendErr || "Kim Cương không đủ để mua lượt Vạn Cổ Đại Hội");
      st.BuyCount = toInt(st.BuyCount, 0) + cnt;
      st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ BuyCount: st.BuyCount, FightCount: st.FightCount }, spendAv);
    }
    if (method === "match") {
      if (!temp_unlimited_config.is_unlimited() && toInt(st.FightCount, 0) <= 0) {
        return err("Đã hết lượt khiêu chiến Vạn Cổ Đại Hội");
      }
      const fpCfg = getLuaSingleCfg("FairpvpConfig.lua");
      const winPts = Math.max(10, toInt(fpCfg.personalWinPoint, 35));
      const losePts = Math.abs(toInt(fpCfg.personalDefeatPoint, -10)) || 10;
      const fightId = nextNumericEntityId("88");
      const { list: sharedList } = buildSharedRankList(conn, "v600_fairpvp_rank", playerId, st.Point, { WinNum: st.WinNum });
      const opp = sharedList.find((e) => String(e.PlayerId) !== String(playerId)) || rank_fixtures()[0];
      const oppFap = Math.max(12000, toInt(opp?.FAP, 18000));
      const oppHead = toInt(opp?.HeadImageId, 12012005) || 12012005;
      const fightObj = _round32g_fight_info(conn, playerId, ctx, oppHead, oppFap, true, false, "fairpvp", 1);
      const isWin = toInt(fightObj?.IsWinFight, 1) === 1;
      const scoreChange = isWin ? winPts : -losePts;
      st.State = 0;
      if (isWin) st.WinNum = toInt(st.WinNum, 0) + 1;
      st.Point = Math.max(0, toInt(st.Point, 1000) + scoreChange);
      st.SeasonFightScore = st.Point;
      st.ChallengeNum = toInt(st.ChallengeNum, 0) + 1;
      st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
      const oppZone = String(opp?.ServerName || opp?.Zone || "S1");
      const oppScore = toInt(opp?.Score ?? opp?.Point, 200);
      const reportRow = {
        Id: fightId,
        FightId: fightId,
        BattleReportId: fightId,
        TargetId: opp.PlayerId,
        TargetName: opp.Name,
        TargetLv: toInt(opp.Lv, 50),
        TargetHeadImageId: oppHead,
        TargetFashionModelId: toInt(opp?.FashionModelId, 0),
        TargetZone: oppZone,
        TargetBeforeSeasonFightScore: oppScore,
        FAP: oppFap,
        FightResult: isWin ? 1 : 0,
        GameResult: isWin ? 1 : 0,
        IsWin: isWin ? 1 : 0,
        PointChange: scoreChange,
        ChangeScore: scoreChange,
        Time: now,
      };
      cacheFairPvpReplay(fightId, JSON.stringify(fightObj));
      st.Reports.unshift(reportRow);
      if (st.Reports.length > 20) st.Reports = st.Reports.slice(0, 20);
      // Strip any legacy persisted FightInfoJson blobs to keep player_snapshots lean
      st.Reports = st.Reports.map((r) => {
        if (!r || typeof r !== "object" || !("FightInfoJson" in r)) return r;
        const { FightInfoJson, ...rest } = r;
        return rest;
      });
      const { myRank } = buildSharedRankList(conn, "v600_fairpvp_rank", playerId, st.Point, { WinNum: st.WinNum });
      st.Rank = myRank.Rank;
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      const matchPushData = JSON.stringify({
        BattleReportId: fightId,
        TargetId: opp.PlayerId,
        TargetName: opp.Name,
        TargetLv: toInt(opp.Lv, 50),
        TargetHeadImageId: oppHead,
        TargetFashionModelId: toInt(opp?.FashionModelId, 0),
        TargetZone: oppZone,
        TargetBeforeSeasonFightScore: oppScore,
      });
      return ok({
        State: 2,
        FightId: fightId,
        BattleReportId: fightId,
        ChallengeNum: st.ChallengeNum,
        FightCount: st.FightCount,
        Point: st.Point,
        SeasonFightScore: st.SeasonFightScore,
        WinNum: st.WinNum,
        MatchPushData: matchPushData,
      });
    }
    if (method === "cancelmatch") {
      st.State = 0;
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ State: 0 });
    }
    if (method === "getfightinfo") {
      const reqFightId = toStr(arg(data, 0, ""));
      const saved = reqFightId
        ? (st.Reports || []).find((r) => String(r?.FightId || r?.BattleReportId || r?.Id || "") === reqFightId)
        : null;
      let fightJson = (reqFightId && FAIRPVP_REPLAY_CACHE.get(reqFightId)) || saved?.FightInfoJson || "";
      let gameResult = saved ? toInt(saved.GameResult ?? saved.FightResult, 1) : 1;
      let changeScore = saved ? toInt(saved.ChangeScore ?? saved.PointChange, 10) : 10;
      if (!fightJson) {
        const fightObj = _round32g_fight_info(conn, playerId, ctx, 12012005, 18000, true, false, "fairpvp", 1);
        fightJson = JSON.stringify(fightObj);
        gameResult = toInt(fightObj?.IsWinFight, 1);
      }
      return ok({
        FightInfo: fightJson,
        ChangeScore: changeScore,
        GameResult: gameResult,
        IsWinFight: gameResult,
      });
    }
    if (method === "getreportlist") {
      const safeReports = (st.Reports || []).map(({ FightInfoJson, ...rest }) => rest);
      return ok({ FightLog: safeReports, ReportList: safeReports });
    }
    if (method === "drawchallengereward") {
      const winNum = toInt(arg(data, 0, 1), 1);
      const claimed = new Set(String(st.RewardState || "").split(",").filter(Boolean));
      if (claimed.has(String(winNum))) return err("Rương thưởng thắng Vạn Cổ Đại Hội này đã nhận");
      claimed.add(String(winNum));
      st.RewardState = [...claimed].join(",");
      const boxTbl = getLuaItems("FairpvpBoxRelation.lua");
      const boxRow = boxTbl[String(winNum)] || null;
      const reward = rewardOrFallback(boxRow?.reward, buildBasicReward(25000, 16050001, 10, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ RewardState: st.RewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getfairpvpranktotalpage") {
      const { list, myRank } = buildSharedRankList(conn, "v600_fairpvp_rank", playerId, st.Point, { WinNum: st.WinNum });
      return ok({ MyRank: myRank, TotalPage: Math.max(1, Math.ceil(list.length / 20)) });
    }
    if (method === "getfairpvprankdata") {
      const { list } = buildSharedRankList(conn, "v600_fairpvp_rank", playerId, st.Point, { WinNum: st.WinNum });
      return ok({ RankInfo: list });
    }
    if (method === "getformationforrank") {
      const targetId = toStr(arg(data, 0, playerId));
      if (targetId && targetId !== playerId) {
        const targetSt = load_feature_state(conn, targetId, "v600_fairpvp", () => null);
        if (targetSt?.FairpvpFormationInfo) {
          return ok({ Formation: targetSt.FairpvpFormationInfo });
        }
      }
      return ok({ Formation: st.FairpvpFormationInfo });
    }
  }

  if (module === "fairpvpformation") {
    if (method === "changefairpvpformation") {
      const list = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
      for (let i = 0; i < Math.min(6, list.length); i++) {
        st.FairpvpFormationInfo[`Formation${i + 1}`] = toInt(list[i], st.FairpvpFormationInfo[`Formation${i + 1}`]);
      }
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ FairpvpFormationInfo: st.FairpvpFormationInfo });
    }
    if (method === "fairpvpformationcombat") {
      const slotId = Math.max(1, Math.min(7, toInt(arg(data, 0, 1), 1)));
      const modelId = toInt(arg(data, 1, 0), 0);
      if (slotId === 7 || modelId >= 19010000) {
        st.FairpvpFormationInfo.FashionModelId = modelId;
      } else {
        st.FairpvpFormationInfo[`Formation${slotId}`] = modelId;
      }
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ FairpvpFormationInfo: st.FairpvpFormationInfo });
    }
  }

  return null;
}

// ============================================================================
// 10. UNCHARTED (BÍ CẢNH)
// ============================================================================

function handleUncharted(conn, playerId, module, method, data, ctx) {
  const now = nowTs();
  const p = getPlayerRow(conn, playerId);
  const st = load_feature_state(conn, playerId, "v600_uncharted", () => ({
    Info: {
      MapId: 1,
      Status: 0,
      WinNum: 0,
      Star: 0,
      Lv: 1,
      Reward: "",
      Prestige: 1000,
      FightCount: 10,
      MaxFightCount: 10,
      EndTime: now + 7 * 86400,
    },
    Formation: {
      Formation1: 1, Formation2: 2, Formation3: 3,
      Formation4: 4, Formation5: 5, Formation6: 6,
      Formation7: 7, Formation8: 8, Formation9: 9,
    },
    Attribute: [],
    Territories: {
      "1": Array.from({ length: 6 }, (_, i) => ({
        PointId: i + 1,
        MapId: 1,
        PlayerId: i === 0 ? playerId : EMPTY_ENTITY_ID,
        PlayerName: i === 0 ? String(p.player_name || "Chiến Binh") : "",
        FAP: i === 0 ? toInt(p.fap, 50000) : 0,
        HeadImageId: i === 0 ? toInt(p.head_image_id, 12010001) : 0,
        OccupyTime: i === 0 ? now : 0,
        ProtectEndTime: i === 0 ? now + 30 : 0,
      })),
    },
    Reports: [],
    ShopBought: {},
  }));

  // Normalize/hydrate st.Info even on existing saved v600_uncharted states that lack Star/Lv/etc.
  if (!st.Info || typeof st.Info !== "object") st.Info = {};
  const mapItems = getLuaItems("UnchartedMapModel.lua");
  const reqMapId = toInt(st.Info.MapId, 1);
  const validMapId = mapItems[String(reqMapId)] ? reqMapId : 1;
  const mapCfg = mapItems[String(validMapId)] || {};
  const maxStars = Math.max(1, toInt(mapCfg.upLvStarsNum, 5));
  st.Info.MapId = validMapId;
  st.Info.Status = toInt(st.Info.Status, 0);
  st.Info.WinNum = Math.max(0, toInt(st.Info.WinNum, 0));
  st.Info.Star = Math.max(0, Math.min(maxStars, toInt(st.Info.Star, 0)));
  st.Info.Lv = Math.max(1, toInt(st.Info.Lv, validMapId));
  st.Info.Prestige = Math.max(0, toInt(st.Info.Prestige, 1000));
  st.Info.Reward = st.Info.Reward === null || st.Info.Reward === undefined ? "" : String(st.Info.Reward);
  st.Info.FightCount = Math.max(0, toInt(st.Info.FightCount, 10));
  st.Info.MaxFightCount = Math.max(1, toInt(st.Info.MaxFightCount, 10));
  st.Info.EndTime = toInt(st.Info.EndTime, 0) > now ? toInt(st.Info.EndTime, now + 7 * 86400) : now + 7 * 86400;
  if (!st.Formation || typeof st.Formation !== "object") {
    st.Formation = {
      Formation1: 1, Formation2: 2, Formation3: 3,
      Formation4: 4, Formation5: 5, Formation6: 6,
      Formation7: 7, Formation8: 8, Formation9: 9,
    };
  }
  if (!Array.isArray(st.Attribute)) st.Attribute = [];
  if (!Array.isArray(st.Reports)) st.Reports = [];
  if (!st.ShopBought || typeof st.ShopBought !== "object") st.ShopBought = {};

  const loadSharedTerritories = () => {
    const shared = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", () => ({ Maps: {} }));
    if (!shared.Maps || typeof shared.Maps !== "object") shared.Maps = {};
    return shared;
  };
  const ensureTerritoryMap = (shared, mapId) => {
    const keyMap = String(mapId);
    if (!Array.isArray(shared.Maps[keyMap]) || shared.Maps[keyMap].length === 0) {
      shared.Maps[keyMap] = Array.from({ length: 6 }, (_, i) => ({
        PointId: i + 1,
        MapId: mapId,
        PlayerId: EMPTY_ENTITY_ID,
        PlayerName: "",
        FAP: 0,
        HeadImageId: 0,
        OccupyTime: 0,
        ProtectEndTime: 0,
      }));
    }
    return shared.Maps[keyMap];
  };

  if (module === "unchartedshop") {
    const shopTbl = getLuaItems("UnchartedShopModel.lua");
    const cfgRows = Object.values(shopTbl).filter((r) => r && toInt(r.ID, 0) > 0);
    const buildGoodsList = () =>
      cfgRows.length > 0
        ? cfgRows.map((r) => {
            const id = toInt(r.ID, 1);
            const outP = String(r.sellingProps || "1605,16050001,1").split(",");
            const useP = String(r.use || "1605,16050115,1000").split(",");
            return {
              Id: id,
              GoodsModelId: toInt(outP[1], 16050001),
              Num: toInt(st.ShopBought[String(id)], 0),
              MaxNum: 20,
              Price: toInt(useP[2], 1000),
              SellingProps: String(r.sellingProps || ""),
              Use: String(r.use || ""),
            };
          })
        : [
            { Id: 1, GoodsModelId: 16050001, Num: toInt(st.ShopBought["1"], 0), MaxNum: 20, Price: 100, SellingProps: "1605,16050001,5", Use: "1605,16050115,100" },
          ];
    if (method === "unchartedshopgoodsinfo") {
      return ok({ GoodsList: buildGoodsList(), Prestige: st.Info.Prestige });
    }
    if (method === "unchartedshopbuygoods") {
      const itemId = toInt(arg(data, 0, 1), 1);
      const count = Math.max(1, Math.min(20, toInt(arg(data, 1, 1), 1)));
      const list = buildGoodsList();
      const pick = list.find((g) => g.Id === itemId) || list[0];
      if (!pick) return err("Không tìm thấy vật phẩm Cửa Hàng Bí Cảnh");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, pick.Use || "1605,16050115,100", ctx, count);
      if (!okSpend) return err(spendErr || "Không đủ điểm Bí Cảnh để đổi vật phẩm");

      st.ShopBought[String(pick.Id)] = toInt(st.ShopBought[String(pick.Id)], 0) + count;
      const reward = rewardOrFallback(
        pick.SellingProps,
        { Goods: [{ ResourceTypeSub: 1605, GoodsModelId: pick.GoodsModelId, ModelId: pick.GoodsModelId, Num: 5 * count, Count: 5 * count }] },
        count,
      );
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ BaseGetGameResourceList: [reward], GoodsList: buildGoodsList() }, av);
    }
  }

  if (module === "uncharted") {
    if (method === "getinfo") {
      upsertSharedRank(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({
        Status: toInt(st.Info?.Status, 0),
        Info: st.Info,
        Formation: st.Formation,
        Attribute: st.Attribute,
      });
    }
    if (method === "formation") {
      const list = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
      for (let i = 0; i < Math.min(9, list.length); i++) {
        st.Formation[`Formation${i + 1}`] = toInt(list[i], i + 1);
      }
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Formation: st.Formation });
    }
    if (method === "copy") {
      const heroModelId = toInt(arg(data, 0, 12011004), 12011004);
      const pos = Math.max(7, Math.min(9, toInt(arg(data, 1, 7), 7)));
      st.Attribute = (st.Attribute || []).filter((a) => toInt(a.Formation, 0) !== pos);
      st.Attribute.push({ Formation: pos, HeroModelId: heroModelId, Step: 5, Lv: toInt(p.lv, 50) });
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Formation: st.Formation, Attribute: st.Attribute });
    }
    if (method === "match") {
      const mapId = mapItems[String(toInt(arg(data, 0, st.Info.MapId || 1), 1))]
        ? toInt(arg(data, 0, st.Info.MapId || 1), 1)
        : st.Info.MapId;
      st.Info.MapId = mapId;
      st.Info.Status = 1;
      st.Info.WinNum = toInt(st.Info.WinNum, 0) + 1;
      const curMaxStars = Math.max(1, toInt(mapItems[String(mapId)]?.upLvStarsNum, 5));
      st.Info.Star = Math.min(curMaxStars, toInt(st.Info.Star, 0) + 1);
      st.Info.Prestige = toInt(st.Info.Prestige, 1000) + 100;
      const reportId = nextNumericEntityId("88");
      const { list: sharedList } = buildSharedRankList(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      const opp = sharedList.find((e) => String(e.PlayerId) !== String(playerId)) || rank_fixtures()[1];
      st.Reports.unshift({
        Id: reportId,
        BattleReportId: reportId,
        Type: 1,
        FightResult: 1,
        TargetId: opp.PlayerId,
        TargetName: opp.Name,
        TargetLv: opp.Lv,
        FAP: opp.FAP,
        Time: now,
      });
      if (st.Reports.length > 20) st.Reports = st.Reports.slice(0, 20);
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Status: 1, BattleReportId: reportId });
    }
    if (method === "cancelmatch") {
      st.Info.Status = 0;
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Status: 0 });
    }
    if (method === "reward") {
      const num = toInt(arg(data, 0, 1), 1);
      const claimed = new Set(String(st.Info.Reward || "").split(",").filter(Boolean));
      if (claimed.has(String(num))) return err("Phần thưởng lượt Bí Cảnh này đã nhận");
      claimed.add(String(num));
      st.Info.Reward = [...claimed].join(",");
      const numRewardTbl = getLuaItems("UnchartedNumRewardRelation.lua");
      const rRow = numRewardTbl[String(num)] || null;
      const reward = rewardOrFallback(rRow?.reward, buildBasicReward(30000, 16050115, 2000, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getterritory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      const shared = loadSharedTerritories();
      const list = ensureTerritoryMap(shared, mapId);
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", shared);
      return ok({ Territory: list });
    }
    if (method === "territory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      const pointId = toInt(arg(data, 1, 1), 1);
      const ucCfg = getLuaSingleCfg("UnchartedConfig.lua");
      const protectSec = Math.max(5, toInt(ucCfg.protectionTime, 30));
      const shared = loadSharedTerritories();
      const list = ensureTerritoryMap(shared, mapId);
      const pt = list.find((t) => toInt(t.PointId, 0) === pointId);
      if (pt) {
        if (
          isValidEntityId(pt.PlayerId) &&
          String(pt.PlayerId) !== String(playerId) &&
          toInt(pt.ProtectEndTime, 0) > now
        ) {
          return err("Lãnh địa đang trong thời gian bảo hộ");
        }
        // Release any other point previously held by this player on this map
        for (const other of list) {
          if (String(other.PlayerId) === String(playerId) && toInt(other.PointId, 0) !== pointId) {
            other.PlayerId = EMPTY_ENTITY_ID;
            other.PlayerName = "";
            other.FAP = 0;
            other.HeadImageId = 0;
            other.OccupyTime = 0;
            other.ProtectEndTime = 0;
          }
        }
        pt.PlayerId = playerId;
        pt.PlayerName = String(p.player_name || "Chiến Binh");
        pt.FAP = toInt(p.fap, 50000);
        pt.HeadImageId = toInt(p.head_image_id, 12010001);
        pt.OccupyTime = now;
        pt.ProtectEndTime = now + protectSec;
      }
      st.Info.Prestige = toInt(st.Info.Prestige, 1000) + 50;
      const reportId = nextNumericEntityId("88");
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", shared);
      upsertSharedRank(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Territory: list, BattleReportId: reportId });
    }
    if (method === "cancelterritory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      const pointId = toInt(arg(data, 1, 1), 1);
      const shared = loadSharedTerritories();
      const list = ensureTerritoryMap(shared, mapId);
      const pt = list.find((t) => toInt(t.PointId, 0) === pointId);
      if (pt && String(pt.PlayerId) === String(playerId)) {
        pt.PlayerId = EMPTY_ENTITY_ID;
        pt.PlayerName = "";
        pt.FAP = 0;
        pt.HeadImageId = 0;
        pt.OccupyTime = 0;
        pt.ProtectEndTime = 0;
      }
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", shared);
      return ok({ Territory: list });
    }
    if (method === "getfightinfo") {
      const fightObj = _round32g_fight_info(conn, playerId, ctx, 12013005, 22000, true, false, "uncharted", 1);
      return ok({ FightInfo: JSON.stringify(fightObj), GameResult: 1 });
    }
    if (method === "getreportlist") {
      return ok({ FightLog: st.Reports });
    }
    if (method === "getlayerterritoryrank") {
      const { list, myRank } = buildSharedRankList(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      return ok({ Rank: list, MyRank: myRank });
    }
    if (method === "getunchartedranktotalpage") {
      const { list, myRank } = buildSharedRankList(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      return ok({ MyRank: myRank, TotalPage: Math.max(1, Math.ceil(list.length / 20)) });
    }
    if (method === "getunchartedrankdata") {
      const { list } = buildSharedRankList(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      return ok({ UnchartedRankInfo: { Rank: list } });
    }
  }

  return null;
}

// ============================================================================
// 11. GODDOMAIN (THẦN VỰC TRANH BÁ) + TEAM + CHIPS (HTTP & SOCKET COMPATIBLE)
// ============================================================================

function buildDefaultGodDomainShopGoods() {
  return [
    { Index: 1, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050001, Count: 10 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 100 }], IfCanBuy: 1 },
    { Index: 2, Goods: [{ ResourceTypeSub: 1507, ModelId: 15070601, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 250 }], IfCanBuy: 1 },
    { Index: 3, Goods: [{ ResourceTypeSub: 1508, ModelId: 15080001, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 300 }], IfCanBuy: 1 },
    { Index: 4, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050002, Count: 10 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 150 }], IfCanBuy: 1 },
    { Index: 5, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050003, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 200 }], IfCanBuy: 1 },
    { Index: 6, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050065, Count: 20 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 200 }], IfCanBuy: 1 },
    { Index: 7, Goods: [{ ResourceTypeSub: 1507, ModelId: 15070605, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 250 }], IfCanBuy: 1 },
    { Index: 8, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050095, Count: 10 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 180 }], IfCanBuy: 1 },
  ];
}

function loadGodDomainState(conn, playerId) {
  const now = nowTs();
  const st = load_feature_state(conn, playerId, "v600_goddomain", () => ({
    GameModuleId: 1,
    State: 0,
    LeaderId: [],
    SessionState: 1,
    EndTime: now + 7 * 86400,
    FirstEnterRewardState: 0,
    HangUpResetTime: 0,
    PlaneModelId: 26010001,
    ModelId: 26010001,
    MountLv: 1,
    Mounts: [{ MountModelId: 26010001, Lv: 1 }],
    SlotInfo: [
      { SlotId: 1, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 },
      { SlotId: 2, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 },
    ],
    RewardState: "",
    ScoreRewardState: "",
    WinNum: 0,
    Score: 0,
    KillNum: 0,
    OccupyResNum: 0,
    Glory: 1000,
    CurrentPointId: 1,
    TeamInfo: null,
    ShopGoods: buildDefaultGodDomainShopGoods(),
  }));
  const pm = toInt(st.PlaneModelId, 0);
  if (pm < 26010001 || pm > 26010007) {
    st.PlaneModelId = 26010001;
    st.ModelId = 26010001;
  }
  if (toInt(st.MountLv, 0) < 1) st.MountLv = 1;
  if (toInt(st.MountLv, 1) > 10) st.MountLv = 10;
  if (!Array.isArray(st.SlotInfo)) st.SlotInfo = [];
  if (!Array.isArray(st.Mounts) || st.Mounts.length === 0 || toInt(st.Mounts[0]?.MountModelId, 0) < 26010001) {
    st.Mounts = [{ MountModelId: 26010001, Lv: st.MountLv }];
  }
  if (!Array.isArray(st.ShopGoods) || st.ShopGoods.length === 0 || !Array.isArray(st.ShopGoods[0]?.Goods)) {
    st.ShopGoods = buildDefaultGodDomainShopGoods();
  }
  if (st.TeamInfo && typeof st.TeamInfo === "object") {
    const members = Array.isArray(st.TeamInfo.TeamMember) ? st.TeamInfo.TeamMember
      : (Array.isArray(st.TeamInfo.Members) ? st.TeamInfo.Members : []);
    st.TeamInfo.TeamMember = members;
    st.TeamInfo.Members = members;
  }
  return st;
}

function handleGodDomain(conn, playerId, module, method, data, ctx) {
  const now = nowTs();
  const p = getPlayerRow(conn, playerId);
  const st = loadGodDomainState(conn, playerId);

  if (module === "goddomaintotal" && method === "getinfo") {
    save_feature_state(conn, playerId, "v600_goddomain", st);
    return ok({
      GameModuleId: st.GameModuleId,
      State: st.State,
      LeaderId: st.LeaderId,
      SessionState: st.SessionState,
      EndTime: st.EndTime,
      FirstEnterRewardState: st.FirstEnterRewardState,
      GameVersionUrl: "",
    });
  }

  if (module === "goddomainchip") {
    const chipState = load_feature_state(conn, playerId, "v600_chips", () => ({ Chips: [] }));
    if (!Array.isArray(chipState.Chips)) chipState.Chips = [];

    if (method === "addchipinfo") {
      const modelId = toInt(arg(data, 0, 28010001), 28010001);
      const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
      let created = null;
      for (let i = 0; i < count; i++) {
        created = { ChipId: nextNumericEntityId("85"), ChipModelId: modelId, ChipLv: 1, Lv: 1, ChipExp: 0, MountModelId: 0 };
        chipState.Chips.push(created);
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      return ok({ ChipInfo: created }, { ChipInfo: chipState.Chips });
    }

    if (method === "buygoddomainmountsolt") {
      const mountTbl = getLuaItems("GoddomainMountModel.lua");
      const mountRow = mountTbl[String(st.PlaneModelId)] || mountTbl["26010007"] || {};
      const maxSlots = Math.max(3, toInt(mountRow.slotMax, 3));
      if (st.SlotInfo.length >= maxSlots) {
        return err("Đã mở khóa tối đa số ô Yêu Đan");
      }
      const slotPriceTbl = getLuaItems("GoddomainSlotPriceRelation.lua");
      const buyIdx = Math.max(1, Math.min(3, st.SlotInfo.length));
      const priceRow = slotPriceTbl[String(buyIdx)] || slotPriceTbl["3"];
      const diamondPrice = Math.max(500, toInt(priceRow?.diamondPrice, 2000));
      const [okSpend, spendAv] = spend_currency(conn, playerId, "diamond", diamondPrice);
      if (!okSpend) return err("Kim Cương không đủ để mở khóa ô Yêu Đan");
      const nextSlotId = st.SlotInfo.length + 1;
      st.SlotInfo.push({ SlotId: nextSlotId, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 });
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo }, spendAv);
    }

    if (method === "goddomainmountinlaychip") {
      const chipId = toStr(arg(data, 0, EMPTY_ENTITY_ID));
      const slotIdx = toInt(arg(data, 1, 0), 0);
      if (slotIdx < 1 || slotIdx > st.SlotInfo.length) {
        return err("Ô Yêu Đan chưa được mở khóa");
      }
      const slot = st.SlotInfo.find((s) => toInt(s.SlotId, 0) === slotIdx);
      if (!slot) {
        return err("Ô Yêu Đan không tồn tại");
      }
      const chipModelTbl = getLuaItems("GoddomainChipModel.lua");
      let targetChip = null;
      if (isValidEntityId(chipId)) {
        targetChip = chipState.Chips.find((c) => String(c.ChipId) === chipId);
        if (!targetChip) return err("Không tìm thấy Yêu Đan trong túi");
        const cModel = chipModelTbl[String(targetChip.ChipModelId)] || {};
        if (toInt(cModel.stoneType, 1) === 0) {
          return err("Linh Đan kinh nghiệm không thể khảm lên Pháp Bảo");
        }
        // Prevent duplicate stoneType in another slot
        const targetType = toInt(cModel.stoneType, 0);
        if (targetType > 0) {
          const dupSlot = st.SlotInfo.find((s) => {
            if (toInt(s.SlotId, 0) === slotIdx || !isValidEntityId(s.ChipId)) return false;
            const otherModel = chipModelTbl[String(s.ChipModelId)] || {};
            return toInt(otherModel.stoneType, 0) === targetType;
          });
          if (dupSlot) return err("Không thể khảm 2 Yêu Đan cùng loại");
        }
      }
      // Clear previous owner chip mount flag
      if (isValidEntityId(slot.ChipId)) {
        const oldChip = chipState.Chips.find((c) => String(c.ChipId) === String(slot.ChipId));
        if (oldChip) oldChip.MountModelId = 0;
      }
      if (targetChip) {
        const chipInlayAv = {};
        splitStackForSingleUse(conn, playerId, "Chip", targetChip.ChipId, {
          stateObj: chipState,
          autoSave: false,
          avatar: chipInlayAv,
        });
        // If targetChip was mounted on another slot, detach it from that slot first
        for (const other of st.SlotInfo) {
          if (other !== slot && String(other.ChipId) === String(targetChip.ChipId)) {
            other.ChipId = EMPTY_ENTITY_ID;
            other.ChipModelId = 0;
            other.ChipLv = 1;
            other.ChipExp = 0;
          }
        }
        targetChip.MountModelId = st.PlaneModelId;
        targetChip.Num = 1;
        slot.ChipId = targetChip.ChipId;
        slot.ChipModelId = targetChip.ChipModelId;
        slot.ChipLv = Math.min(10, Math.max(1, toInt(targetChip.ChipLv, 1)));
        slot.ChipExp = toInt(targetChip.ChipExp, 0);
      } else {
        slot.ChipId = EMPTY_ENTITY_ID;
        slot.ChipModelId = 0;
        slot.ChipLv = 1;
        slot.ChipExp = 0;
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo }, { ChipInfo: chipState.Chips });
    }

    if (method === "goddomainchiplvup") {
      const chipId = toStr(arg(data, 0, ""));
      const rawCostIds = parseIdList(arg(data, 1, "[]")).filter((id) => id && String(id) !== chipId);
      const chip = chipState.Chips.find((c) => String(c.ChipId) === chipId);
      if (!chip) return err("Không tìm thấy Yêu Đan để nâng cấp");
      const chipModelTbl = getLuaItems("GoddomainChipModel.lua");
      const chipExpTbl = getLuaItems("GoddomainChipExpModel.lua");
      const targetModel = chipModelTbl[String(chip.ChipModelId)] || {};
      const maxLv = Math.max(1, Math.min(10, toInt(targetModel.maxLV, 10)));
      const curLv = Math.max(1, toInt(chip.ChipLv, 1));
      if (toInt(targetModel.maxLV, 10) === 0) {
        return err("Linh Đan kinh nghiệm không thể nâng cấp");
      }
      if (curLv >= maxLv) {
        return err("Yêu Đan đã đạt cấp tối đa");
      }
      const reqSacQty = new Map();
      for (const cid of rawCostIds) {
        if (!cid || cid === chipId) continue;
        const sac = chipState.Chips.find((c) => String(c.ChipId) === cid && toInt(c.MountModelId, 0) === 0);
        if (sac) reqSacQty.set(cid, (reqSacQty.get(cid) || 0) + 1);
      }
      if (reqSacQty.size === 0) {
        return err("Vui lòng chọn ít nhất 1 Yêu Đan nguyên liệu hợp lệ");
      }
      const chipLvAv = {};
      const cBatch = consumeStackedEntityBatch(conn, playerId, "Chip", reqSacQty, {
        stateObj: chipState,
        autoSave: false,
        avatar: chipLvAv,
      });
      if (cBatch.totalConsumed === 0) {
        return err("Vui lòng chọn ít nhất 1 Yêu Đan nguyên liệu hợp lệ");
      }
      let gainExp = 0;
      for (const ce of cBatch.consumedEntries) {
        const sacModel = chipModelTbl[String(ce.item?.ChipModelId)] || {};
        gainExp += (Math.max(6, toInt(sacModel.baseExp, 6)) + Math.max(0, toInt(ce.item?.ChipExp, 0))) * ce.consumed;
      }
      splitStackForSingleUse(conn, playerId, "Chip", chipId, {
        stateObj: chipState,
        autoSave: false,
        avatar: chipLvAv,
        emitTarget: false,
      });
      const upUseR = Math.max(1, toInt(targetModel.upUseR, 1));
      let nextExp = Math.max(0, toInt(chip.ChipExp, 0)) + gainExp;
      let nextLv = curLv;
      while (nextLv < maxLv) {
        const nextRow = chipExpTbl[String(nextLv + 1)];
        const needExp = Math.max(1, toInt(nextRow?.needExp, 999999) * upUseR);
        if (nextExp >= needExp) {
          nextLv += 1;
        } else {
          break;
        }
      }
      chip.ChipExp = nextExp;
      chip.ChipLv = nextLv;
      chip.Lv = chip.ChipLv;
      chip.Num = 1;
      mergeAvatarEntity(chipLvAv, "ChipInfo", chip, "ChipId");
      const slot = st.SlotInfo.find((s) => String(s.ChipId) === chipId);
      if (slot) {
        slot.ChipLv = chip.ChipLv;
        slot.ChipExp = chip.ChipExp;
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo, ChipInfo: chip, ConsumedChipIds: cBatch.depletedIds }, chipLvAv);
    }
  }

  if (module === "goddomainteam") {
    const pidStr = String(playerId);
    const loadGodDomainInvites = () => {
      const sh = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", () => ({
        invitesByPlayer: {},
        teamsById: {},
      }));
      if (!sh.invitesByPlayer || typeof sh.invitesByPlayer !== "object") sh.invitesByPlayer = {};
      if (!sh.teamsById || typeof sh.teamsById !== "object") sh.teamsById = {};
      return sh;
    };
    const mkTeam = (tid = nextNumericEntityId("89")) => {
      const m = [makeTeamHuntMember(conn, playerId, 1, 1)];
      return {
        TeamId: tid,
        LeaderId: playerId,
        TeamMember: m,
        Members: m,
        ChatText: [],
      };
    };
    if (method === "createteam") {
      st.State = 1;
      st.LeaderId = [{ LeaderId: playerId, GameModuleId: st.GameModuleId }];
      st.TeamInfo = mkTeam();
      const sh = loadGodDomainInvites();
      sh.teamsById[String(st.TeamInfo.TeamId)] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "getmyteaminfo") {
      const sh = loadGodDomainInvites();
      const tid = st.TeamInfo?.TeamId ? String(st.TeamInfo.TeamId) : "";
      if (tid && sh.teamsById[tid]?.TeamInfo) {
        st.TeamInfo = sh.teamsById[tid].TeamInfo;
        save_feature_state(conn, playerId, "v600_goddomain", st);
      } else if (!st.TeamInfo) {
        st.TeamInfo = mkTeam();
        sh.teamsById[String(st.TeamInfo.TeamId)] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };
        mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
        save_feature_state(conn, playerId, "v600_goddomain", st);
      }
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "dismissteam" || method === "exitteam") {
      const oldTeamId = st.TeamInfo?.TeamId ? String(st.TeamInfo.TeamId) : "";
      if (oldTeamId) {
        const sh = loadGodDomainInvites();
        if (sh.teamsById[oldTeamId]) {
          if (method === "dismissteam") {
            delete sh.teamsById[oldTeamId];
          } else if (Array.isArray(sh.teamsById[oldTeamId]?.TeamInfo?.TeamMember)) {
            sh.teamsById[oldTeamId].TeamInfo.TeamMember = sh.teamsById[oldTeamId].TeamInfo.TeamMember.filter(
              (m) => String(m.PlayerId) !== pidStr,
            );
            sh.teamsById[oldTeamId].TeamInfo.Members = sh.teamsById[oldTeamId].TeamInfo.TeamMember;
          }
          mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
        }
      }
      st.State = 0;
      st.LeaderId = [];
      st.TeamInfo = null;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({});
    }
    if (method === "enterteam") {
      st.State = 1;
      const targetTeamId = toStr(arg(data, 0, ""));
      const sh = loadGodDomainInvites();
      if (targetTeamId && Array.isArray(sh.invitesByPlayer[pidStr])) {
        sh.invitesByPlayer[pidStr] = sh.invitesByPlayer[pidStr].filter(
          (inv) => String(inv?.TeamId ?? "") !== targetTeamId,
        );
      }
      const storedTeamWrap = targetTeamId ? sh.teamsById[targetTeamId] : null;
      if (storedTeamWrap?.TeamInfo && Array.isArray(storedTeamWrap.TeamInfo.TeamMember)) {
        const members = storedTeamWrap.TeamInfo.TeamMember;
        if (!members.some((m) => String(m.PlayerId) === pidStr) && members.length < 3) {
          members.push(makeTeamHuntMember(conn, playerId, members.length + 1, 0));
        }
        storedTeamWrap.TeamInfo.Members = members;
        storedTeamWrap.UpdatedAt = now;
        st.TeamInfo = storedTeamWrap.TeamInfo;
      } else if (!st.TeamInfo) {
        st.TeamInfo = mkTeam(targetTeamId || nextNumericEntityId("89"));
        sh.teamsById[String(st.TeamInfo.TeamId)] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };
      }
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "kickoutteam") {
      const targetId = toStr(arg(data, 0, ""));
      if (st.TeamInfo && Array.isArray(st.TeamInfo.TeamMember)) {
        st.TeamInfo.TeamMember = st.TeamInfo.TeamMember.filter((m) => String(m.PlayerId) !== targetId);
        st.TeamInfo.Members = st.TeamInfo.TeamMember;
        const tid = st.TeamInfo.TeamId ? String(st.TeamInfo.TeamId) : "";
        if (tid) {
          const sh = loadGodDomainInvites();
          if (sh.teamsById[tid]?.TeamInfo) {
            sh.teamsById[tid].TeamInfo.TeamMember = st.TeamInfo.TeamMember;
            sh.teamsById[tid].TeamInfo.Members = st.TeamInfo.TeamMember;
            sh.teamsById[tid].UpdatedAt = now;
            mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
          }
        }
      }
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "chat") {
      const msg = toStr(arg(data, 0, "")).slice(0, 300);
      if (st.TeamInfo) {
        const sh = loadGodDomainInvites();
        const tid = st.TeamInfo.TeamId ? String(st.TeamInfo.TeamId) : "";
        const sharedTeam = tid && sh.teamsById[tid]?.TeamInfo ? sh.teamsById[tid].TeamInfo : st.TeamInfo;
        if (!Array.isArray(sharedTeam.ChatText)) sharedTeam.ChatText = [];
        sharedTeam.ChatText.push(JSON.stringify({ PlayerId: playerId, Name: p.player_name, Msg: msg, Time: now }));
        if (sharedTeam.ChatText.length > 30) sharedTeam.ChatText = sharedTeam.ChatText.slice(-30);
        st.TeamInfo = sharedTeam;
        if (tid) {
          sh.teamsById[tid] = { TeamInfo: sharedTeam, LeaderId: String(sharedTeam.LeaderId || pidStr), UpdatedAt: now };
          mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
        }
        save_feature_state(conn, playerId, "v600_goddomain", st);
      }
      return ok({});
    }
    if (method === "getfriendsorguildmembers") {
      const sid = toInt(p.server_id, mp.getPlayerServerId(conn, playerId));
      const inbox = mp.loadFriendInbox(conn, playerId);
      const friendIds = (Array.isArray(inbox.friendIds) ? inbox.friendIds : []).map(String).filter((id) => id && id !== pidStr);
      const { guild } = mp.getPlayerGuild(conn, playerId, sid);
      const guildIds = (Array.isArray(guild?.Members) ? guild.Members : [])
        .map((m) => String(m?.PlayerId || ""))
        .filter((id) => id && id !== pidStr);
      const cardsMap = mp.getSocialPlayerCardsBatch(conn, [...friendIds, ...guildIds]);
      const bots = rank_fixtures().map((b) => ({ ...b, State: 0 }));
      const friendList = friendIds.map((id) => cardsMap.get(id)).filter(Boolean).map((c) => ({ ...c, State: 0 }));
      for (const b of bots.slice(0, 3)) {
        if (friendList.length >= 3) break;
        friendList.push(b);
      }
      const guildList = guildIds.map((id) => cardsMap.get(id)).filter(Boolean).map((c) => ({ ...c, State: 0 }));
      for (const b of bots.slice(3, 6)) {
        if (guildList.length >= 3) break;
        guildList.push(b);
      }
      return ok({ FriendPlayer: friendList, GuildPlayer: guildList });
    }
    if (method === "getinviteinfo") {
      const sh = loadGodDomainInvites();
      const rawList = Array.isArray(sh.invitesByPlayer[pidStr]) ? sh.invitesByPlayer[pidStr] : [];
      const validList = rawList.filter((inv) => inv && now - toInt(inv.Time, now) <= 1800);
      if (validList.length !== rawList.length) {
        sh.invitesByPlayer[pidStr] = validList;
        mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      }
      const filterIds = parseIdList(arg(data, 0, []));
      if (filterIds.length > 0) {
        const filterSet = new Set(filterIds);
        const matched = validList.filter(
          (inv) =>
            filterSet.has(String(inv.InviteId || "")) ||
            filterSet.has(String(inv.TeamId || "")) ||
            filterSet.has(String(inv.PlayerId || "")),
        );
        if (matched.length > 0) {
          return ok({ InviteInfo: matched });
        }
      }
      return ok({ InviteInfo: validList });
    }
    if (method === "invitefriends") {
      const sh = loadGodDomainInvites();
      if (!st.TeamInfo) {
        st.State = 1;
        st.LeaderId = [{ LeaderId: playerId, GameModuleId: st.GameModuleId }];
        st.TeamInfo = mkTeam();
        save_feature_state(conn, playerId, "v600_goddomain", st);
      }
      const teamIdStr = String(st.TeamInfo.TeamId);
      sh.teamsById[teamIdStr] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };

      const inbox = mp.loadFriendInbox(conn, playerId);
      const friendSet = new Set((Array.isArray(inbox.friendIds) ? inbox.friendIds : []).map(String));
      const targetIds = parseIdList(arg(data, 0, []));
      let invitedCount = 0;
      for (const tid of targetIds) {
        if (!tid || tid === pidStr || mp.isBotPlayerId(tid)) continue;
        const curList = Array.isArray(sh.invitesByPlayer[tid]) ? sh.invitesByPlayer[tid] : [];
        const filtered = curList.filter(
          (inv) => inv && String(inv.PlayerId) !== pidStr && now - toInt(inv.Time, now) <= 1800,
        );
        const fapVal = toInt(p.fap, 50000);
        filtered.unshift({
          InviteId: nextNumericEntityId("89"),
          TeamId: teamIdStr,
          PlayerId: pidStr,
          LeaderId: pidStr,
          Name: String(p.player_name || "Chiến Binh"),
          HeadImageId: toInt(p.head_image_id, 12010001),
          FashionModelId: toInt(p.fashion_model_id, 0),
          PVPInterLv: 0,
          Fap: fapVal,
          FAP: fapVal,
          Lv: toInt(p.lv, 50),
          Relation: friendSet.has(tid) ? 2 : 1,
          Time: now,
        });
        sh.invitesByPlayer[tid] = filtered.slice(0, 15);
        invitedCount += 1;
      }
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      return ok({ Invited: invitedCount, TeamId: teamIdStr });
    }
    if (method === "relive") {
      const gdCfg = getLuaSingleCfg("GoddomainConfig.lua");
      const [okSpend, spendAv, spendErr] = spend_resource_str(
        conn,
        playerId,
        String(gdCfg.resurrectNeedResource || "1111,0,30"),
        ctx,
      );
      if (!okSpend) return err(spendErr || "Kim Cương không đủ để hồi sinh");
      return ok({}, spendAv);
    }
    if (method === "startmatch") {
      st.State = 2;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ State: 2, IP: "inuyasha-server.onrender.com:443" });
    }
    if (method === "cancelmatch" || method === "cancel") {
      st.State = st.TeamInfo ? 1 : 0;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ State: st.State });
    }
  }

  if (module === "goddomain") {
    if (method === "getgoddomaindata") {
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({
        State: st.State,
        IP: "inuyasha-server.onrender.com:443",
        LeaderId: st.LeaderId,
        HangUpResetTime: st.HangUpResetTime,
        MountInfo: st.PlaneModelId,
        PlaneModelId: st.PlaneModelId,
        ModelId: st.PlaneModelId,
        MountLv: st.MountLv,
        SlotInfo: st.SlotInfo,
        RewardState: st.RewardState || "",
        ScoreRewardState: st.ScoreRewardState || "",
        GainReward: st.ScoreRewardState || "",
        GainNum: toInt(st.Score, 0),
        ChallengeNum: toInt(st.Score, 0),
        WinNum: toInt(st.WinNum, 0),
        Score: toInt(st.Score, 0),
      });
    }
    if (method === "drawfirstenterreward") {
      if (toInt(st.FirstEnterRewardState, 0) === 1) {
        return err("Bạn đã nhận phần thưởng lần đầu vào Thần Vực rồi");
      }
      st.FirstEnterRewardState = 1;
      const gdCfg = getLuaSingleCfg("GoddomainConfig.lua");
      const reward = rewardOrFallback(gdCfg.newClientReward, {
        PlayerAttr: [{ ResourceTypeSub: 1127, Num: 500 }],
        Chip: [{ ChipModelId: 28010001, Num: 1 }],
      });
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getgoddomainmountdata") {
      return ok({ MountInfo: st.Mounts });
    }
    if (method === "goddomainmountcombat") {
      const mountModelId = toInt(arg(data, 0, 26010001), 26010001);
      st.PlaneModelId = (mountModelId >= 26010001 && mountModelId <= 26010007) ? mountModelId : 26010001;
      st.ModelId = st.PlaneModelId;
      if (!st.Mounts.some((m) => toInt(m.MountModelId, 0) === st.PlaneModelId)) {
        st.Mounts.push({ MountModelId: st.PlaneModelId, Lv: 1 });
      }
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PlaneModelId: st.PlaneModelId, ModelId: st.ModelId, MountLv: st.MountLv, SlotInfo: st.SlotInfo });
    }
    if (method === "goddomainplanelvup") {
      const mountTbl = getLuaItems("GoddomainMountModel.lua");
      const lvTbl = getLuaItems("GoddomainMountLvRelation.lua");
      const mountRow = mountTbl[String(st.PlaneModelId)] || mountTbl["26010001"] || {};
      const maxLv = Math.max(1, Math.min(10, toInt(mountRow.maxLevel, 5)));
      const curLv = Math.max(1, toInt(st.MountLv, 1));
      if (curLv >= maxLv) {
        return err("Pháp Bảo đã đạt cấp tối đa");
      }
      const lvRow = lvTbl[String(curLv)] || {};
      const costStr = String(lvRow.lvUpUseResource || "").replace(/\|\|\s*$/, "");
      let spendAv = {};
      if (costStr) {
        const [okSpend, spent, spendErr] = spend_resource_str(conn, playerId, costStr, ctx);
        if (!okSpend) return err(spendErr || "Không đủ tài nguyên nâng cấp Pháp Bảo");
        spendAv = spent || {};
      }
      st.MountLv = Math.min(maxLv, curLv + 1);
      const ownedMount = st.Mounts.find((m) => toInt(m.MountModelId, 0) === st.PlaneModelId);
      if (ownedMount) ownedMount.Lv = st.MountLv;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PlaneModelId: st.PlaneModelId, ModelId: st.ModelId, MountLv: st.MountLv, SlotInfo: st.SlotInfo }, spendAv);
    }
    if (method === "drawchallengereward") {
      const winNum = toInt(arg(data, 0, 1), 1);
      const claimed = new Set(String(st.RewardState || "").split(",").filter(Boolean));
      if (claimed.has(String(winNum))) return err("Phần thưởng thắng Thần Vực này đã nhận");
      claimed.add(String(winNum));
      st.RewardState = [...claimed].join(",");
      const gdCfg = getLuaSingleCfg("GoddomainConfig.lua");
      const reward = rewardOrFallback(gdCfg.boxGoods, { PlayerAttr: [{ ResourceTypeSub: 1127, Num: 200 }] });
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ RewardState: st.RewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "gainreward") {
      const gainNum = toInt(arg(data, 0, 30), 30);
      const claimed = new Set(String(st.ScoreRewardState || "").split(",").filter(Boolean));
      if (claimed.has(String(gainNum))) return err("Phần thưởng công tích này đã nhận");
      claimed.add(String(gainNum));
      st.ScoreRewardState = [...claimed].join(",");
      const gainTbl = getLuaItems("GoddomainGainRelation.lua");
      const gainRow = gainTbl[String(gainNum)] || null;
      const reward = rewardOrFallback(gainRow?.reward, { PlayerAttr: [{ ResourceTypeSub: 1127, Num: 300 }] });
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ RewardState: st.ScoreRewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getgoddomainranktotalpage") {
      const { list, myRank } = buildSharedRankList(conn, "v600_goddomain_rank", playerId, st.Glory, {
        WinNum: st.WinNum,
        MountModelId: st.PlaneModelId,
      });
      return ok({ MyRank: myRank, TotalPage: Math.max(1, Math.ceil(list.length / 20)) });
    }
    if (method === "getgoddomainrankdata") {
      const { list } = buildSharedRankList(conn, "v600_goddomain_rank", playerId, st.Glory, {
        WinNum: st.WinNum,
        MountModelId: st.PlaneModelId,
      });
      return ok({ GodDomainRankInfo: { Rank: list } });
    }
    if (method === "getgoddomainplayerrankdata") {
      // Lua calls GetGodDomainPlayerRankData({tag, PlayerId}); accept either 2-arg or 1-arg form
      const rawTarget = data.length >= 2 ? arg(data, 1, playerId) : arg(data, 0, playerId);
      const targetId = toStr(rawTarget) || playerId;
      const formation = _build_remote_formation(conn, playerId, targetId, ctx);
      return ok({ Formation: JSON.stringify(formation) });
    }
    const shopPayload = () => ({
      GoodsInfo: st.ShopGoods,
      RefreshUseResource: [{ ResourceTypeSub: 1605, ModelId: 16050010, Count: 1 }],
      RefreshUseDiamond: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 20 }],
    });
    if (method === "goddomainshopinfo") {
      return ok(shopPayload());
    }
    if (method === "refreshgoddomainshop") {
      const payType = toInt(arg(data, 0, 1), 1);
      const gdCfg = getLuaSingleCfg("GoddomainConfig.lua");
      const costStr =
        payType === 2
          ? String(gdCfg.refreshUseDiamond || "1111,0,20")
          : String(gdCfg.refreshUseResource || "1605,16050010,1");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, costStr, ctx);
      if (!okSpend) return err(spendErr || "Không đủ tài nguyên làm mới Cửa Hàng Thần Vực");
      st.ShopGoods = st.ShopGoods.map((g) => ({ ...g, IfCanBuy: 1 }));
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok(shopPayload(), spendAv);
    }
    if (method === "goddomainbuyshopgoods") {
      const idx = toInt(arg(data, 0, 1), 1);
      const item = st.ShopGoods.find((g) => toInt(g.Index, 0) === idx) || st.ShopGoods[0];
      if (!item) return err("Không tìm thấy vật phẩm Cửa Hàng Thần Vực");
      if (toInt(item.IfCanBuy, 1) === 0) return err("Vật phẩm đã bán");
      const consume0 = Array.isArray(item.Consume) && item.Consume[0] ? item.Consume[0] : { ResourceTypeSub: 1127, ModelId: 0, Count: 100 };
      const costCount = Math.max(0, toInt(consume0.Count, 100));
      let spendAv = {};
      if (costCount > 0) {
        const sub = toInt(consume0.ResourceTypeSub, 1127);
        if (sub === 1127 || sub === 2602) {
          const [okSpend, spent] = spend_wallet(conn, playerId, "GodDomainGlory", costCount);
          if (!okSpend) return err("Không đủ Vinh Dự Thần Vực");
          spendAv = spent || {};
        } else {
          const [okSpend, spent, spendErr] = spend_resource_str(conn, playerId, `${sub},${toInt(consume0.ModelId, 0)},${costCount}`, ctx);
          if (!okSpend) return err(spendErr || "Không đủ tài nguyên mua vật phẩm");
          spendAv = spent || {};
        }
      }
      item.IfCanBuy = 0;
      const g0 = Array.isArray(item?.Goods) && item.Goods[0] ? item.Goods[0] : { ResourceTypeSub: 1605, ModelId: 16050001, Count: 5 };
      const reward = { Goods: [{ ResourceTypeSub: toInt(g0.ResourceTypeSub, 1605), GoodsModelId: toInt(g0.ModelId, 16050001), ModelId: toInt(g0.ModelId, 16050001), Num: toInt(g0.Count, 5), Count: toInt(g0.Count, 5) }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ Index: idx, IfCanBuy: 0, BaseGetGameResourceList: [reward] }, av);
    }

    const loadSharedMap = () => {
      const m = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_map", () => ({ Points: {}, ActivePlayers: {} }));
      if (!m.Points || typeof m.Points !== "object") m.Points = {};
      if (!m.ActivePlayers || typeof m.ActivePlayers !== "object") m.ActivePlayers = {};
      return m;
    };

    // Real-time / SocketMng map RPCs (shared stronghold & player positions via DB)
    if (method === "enter") {
      st.State = 3;
      st.CurrentPointId = toInt(arg(data, 0, 1), 1);
      const mapState = loadSharedMap();
      mapState.ActivePlayers[String(playerId)] = {
        PlayerId: playerId,
        Name: String(p.player_name || "Chiến Binh"),
        PointId: st.CurrentPointId,
        MountModelId: st.PlaneModelId,
        UpdatedAt: now,
      };
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_map", mapState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PointId: st.CurrentPointId, State: 3, Strongholds: Object.values(mapState.Points) });
    }
    if (method === "move") {
      st.CurrentPointId = toInt(arg(data, 0, 1), 1);
      const mapState = loadSharedMap();
      mapState.ActivePlayers[String(playerId)] = {
        PlayerId: playerId,
        Name: String(p.player_name || "Chiến Binh"),
        PointId: st.CurrentPointId,
        MountModelId: st.PlaneModelId,
        UpdatedAt: now,
      };
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_map", mapState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PointId: st.CurrentPointId });
    }
    if (method === "occupy") {
      if (toInt(st.State, 0) !== 3) {
        return err("Chưa vào bản đồ chiến đấu Thần Vực");
      }
      const pointId = toInt(arg(data, 0, 0), 0);
      if (pointId < 2 || pointId > 6) {
        return err("Cứ điểm tài nguyên không hợp lệ");
      }
      const mapState = loadSharedMap();
      const existingPoint = mapState.Points[String(pointId)];
      if (existingPoint && String(existingPoint.OwnerPlayerId) === String(playerId) && now - toInt(existingPoint.OccupyTime, 0) < 30) {
        return err("Bạn đã chiếm lĩnh cứ điểm này rồi");
      }
      if (now - toInt(st.LastOccupyAt, 0) < 5) {
        return err("Thao tác chiếm cứ điểm quá nhanh");
      }
      st.LastOccupyAt = now;
      st.CurrentPointId = pointId;
      st.OccupyResNum = toInt(st.OccupyResNum, 0) + 1;
      st.Glory = toInt(st.Glory, 0) + 100;
      const nextGlory = updateWallet(conn, playerId, "GodDomainGlory", 100);
      mapState.Points[String(st.CurrentPointId)] = {
        PointId: st.CurrentPointId,
        OwnerPlayerId: playerId,
        OwnerName: String(p.player_name || "Chiến Binh"),
        ServerName: `S${toInt(p.server_id, 1)}`,
        OccupyTime: now,
      };
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_map", mapState);
      upsertSharedRank(conn, "v600_goddomain_rank", playerId, st.Glory, { WinNum: st.WinNum, MountModelId: st.PlaneModelId });
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok(
        {
          PointId: st.CurrentPointId,
          OccupyResNum: st.OccupyResNum,
          Glory: st.Glory,
          Strongholds: Object.values(mapState.Points),
        },
        { GodDomainGlory: nextGlory },
      );
    }
    if (method === "cancel" || method === "quit") {
      st.State = 0;
      const mapState = loadSharedMap();
      delete mapState.ActivePlayers[String(playerId)];
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_map", mapState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ State: 0 });
    }
    if (method === "fight") {
      if (toInt(st.State, 0) !== 3) {
        return err("Chưa vào bản đồ chiến đấu Thần Vực");
      }
      if (now - toInt(st.LastFightAt, 0) < 3) {
        return err("Đang hồi chiến đấu Thần Vực");
      }
      st.LastFightAt = now;
      const targetId = toStr(arg(data, 0, ""));
      const fightObj = targetId && !mp.isBotPlayerId(targetId)
        ? mp.buildRealOpponentFightInfo(conn, playerId, targetId, ctx, 12012005, 25000, "goddomain")
        : _round32g_fight_info(conn, playerId, ctx, 12012005, 25000, true, false, "goddomain", 1);
      const isWin = toInt(fightObj?.IsWinFight, 1) === 1;
      const gloryGain = isWin ? 120 : 40;
      if (isWin) {
        st.KillNum = toInt(st.KillNum, 0) + 1;
        st.WinNum = toInt(st.WinNum, 0) + 1;
        st.Score = toInt(st.Score, 0) + 150;
      }
      st.Glory = toInt(st.Glory, 0) + gloryGain;
      const nextGlory = updateWallet(conn, playerId, "GodDomainGlory", gloryGain);
      upsertSharedRank(conn, "v600_goddomain_rank", playerId, st.Glory, { WinNum: st.WinNum, MountModelId: st.PlaneModelId });
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ IsWin: isWin, KillNum: st.KillNum, Glory: st.Glory, FightInfo: fightObj }, { GodDomainGlory: nextGlory });
    }
    if (method === "skill") {
      const skillId = toInt(arg(data, 0, 1), 1);
      return ok({ SkillId: skillId, CooldownEndTime: now + 30 });
    }
    if (method === "chat") {
      return ok({ Message: toStr(arg(data, 0, "")).slice(0, 300), Time: now });
    }
    if (method === "viewbattleinfo") {
      const mapState = loadSharedMap();
      return ok({
        Name: String(p.player_name || "Chiến Binh"),
        ServerName: `S${toInt(p.server_id, 1)}`,
        Lv: toInt(p.lv, 50),
        KillNum: st.KillNum,
        OccupyResNum: st.OccupyResNum,
        Glory: st.Glory,
        Strongholds: Object.values(mapState.Points),
      });
    }
    if (method === "viewfightreport") {
      return ok({ FightInfo: _round32g_fight_info(conn, playerId, ctx, 12012005, 20000, true, false, "goddomain", 1) });
    }
    if (method === "viewmemberinfo") {
      const targetId = toStr(arg(data, 0, playerId)) || playerId;
      const targetRow = conn.execute("SELECT player_id FROM players WHERE player_id = ?", [targetId]).fetchone();
      const lookupId = targetRow ? targetId : playerId;
      const targetGd = lookupId === playerId ? st : loadGodDomainState(conn, lookupId);
      return ok(getPlayerRankEntry(conn, lookupId, 1, targetGd.Glory));
    }
  }

  return null;
}

// ============================================================================
// MAIN DISPATCHER
// ============================================================================

const PET2_METHODS = new Set([
  "activetal", "resettal", "petlvup", "petlvupmax", "petcombat",
  "petformationchange", "petrefine", "petrebirth", "testadd",
]);

export function handle_v600_features_rpc(conn, player_id, key, data, ctx = null) {
  ctx ??= {};
  data = Array.isArray(data) ? data : (data === null || data === undefined ? [] : [data]);
  const lowerKey = String(key || "").toLowerCase();
  const dot = lowerKey.indexOf(".");
  if (dot < 0) return null;
  const module = lowerKey.slice(0, dot);
  const method = lowerKey.slice(dot + 1);

  // 1. Pet 2.0 + PetShop + TeamHunt
  if ((module === "pet" && PET2_METHODS.has(method)) || (module === "slot" && method === "petcombat")) {
    return handlePet2(conn, player_id, method, data, ctx);
  }
  if (module === "petshop") {
    return handlePetShop(conn, player_id, method, data, ctx);
  }
  if (module === "teamhuntinfo") {
    return handleTeamHunt(conn, player_id, method, data, ctx);
  }

  // 2. Zhenjue expansion
  if (module === "zhenjue" || module === "zhenjueextra" || (module === "slot" && method === "onekeyzhenjuecombat")) {
    return handleZhenjue(conn, player_id, module, method, data, ctx);
  }

  // 3. Demon & DemonFashion
  if (module === "demon") {
    return handleDemon(conn, player_id, method, data, ctx);
  }

  // 3B. Warfare (Kết Giới) & WarfarespiritSlot
  if (module === "warfare" || module === "warfarespiritslot") {
    return handleWarfare(conn, player_id, module, method, data, ctx);
  }

  // 4. GodWeapon
  if (module === "godweapon") {
    return handleGodWeapon(conn, player_id, method, data, ctx);
  }

  // 5. GodIndia (Big & Small)
  if (module === "godindiabig" || ((module === "slot" || module === "equip") && method === "godindiacombat")) {
    return handleGodIndia(conn, player_id, module, method, data, ctx);
  }

  // 6. UpRed & MoveSoul
  if (["upred.stepup", "hero.herochangemodelid", "treasure.treasurechangemodelid", "treasuredebris.treasuredebriscomposeonekey"].includes(lowerKey)) {
    return handleUpRedAndMoveSoul(conn, player_id, lowerKey, data, ctx);
  }

  // 7. TimedActivity & Misc v600 RPCs
  const timedRes = handleTimedAndMisc(conn, player_id, lowerKey, data, ctx);
  if (timedRes !== null && timedRes !== undefined) return timedRes;

  // 8. GuildFB & GuildPVP
  if (
    ["guild.buildreward", "guild.getguildmembers", "guild.updatename", "globalguildfbfullrank.getguildfbfullranklist"].includes(lowerKey) ||
    module === "guildfb" ||
    module === "guildfbshopbuy" ||
    module === "globalguildwarfarerank" ||
    module === "globalguildwarfareteam" ||
    module === "guildwarfarebet" ||
    module === "guildwarfareinspireinfo"
  ) {
    return handleGuildV600(conn, player_id, lowerKey, data, ctx);
  }

  // 9. FairPVP
  if (module === "fairpvp" || module === "fairpvpformation") {
    return handleFairPvp(conn, player_id, module, method, data, ctx);
  }

  // 10. Uncharted
  if (module === "uncharted" || module === "unchartedshop") {
    return handleUncharted(conn, player_id, module, method, data, ctx);
  }

  // 11. GodDomain + Team + Chip
  if (module === "goddomain" || module === "goddomainteam" || module === "goddomaintotal" || module === "goddomainchip") {
    return handleGodDomain(conn, player_id, module, method, data, ctx);
  }

  return null;
}
