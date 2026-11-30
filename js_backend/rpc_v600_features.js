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

import { nowTs, uuid4, HERO_MODELS, EQUIP_MODELS, loadCfg, parseLuaItemsTable } from "./runtime_env.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as mp from "./multiplayer_store.js";
import {
  load_feature_state,
  save_feature_state,
  spend_currency,
  grant_reward_list,
  ok,
  err,
  rank_fixtures,
  RESOURCETYPE_SUB,
} from "./rpc_common.js";
import { _round32g_fight_info } from "./rpc_economy_shops.js";
import { EMPTY_ENTITY_ID, V600_PET_MODEL_IDS, migratePlayerPetsV2 } from "./server_init_helpers.js";

const V600_PET_SET = new Set(V600_PET_MODEL_IDS);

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

function handlePet2(conn, playerId, method, data, ctx) {
  const petState = migratePlayerPetsV2(conn, playerId);
  if (!Array.isArray(petState.Pets)) petState.Pets = [];
  if (!petState.SlotPets || typeof petState.SlotPets !== "object") petState.SlotPets = {};
  if (!petState.PetFormationInfo || typeof petState.PetFormationInfo !== "object") {
    petState.PetFormationInfo = { FormationStr: "" };
  }

  if (method === "testadd") {
    const rawMid = toInt(arg(data, 0, 24010601), 24010601);
    const modelId = V600_PET_SET.has(rawMid) ? rawMid : 24010601;
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let lastPet = null;
    for (let i = 0; i < count; i++) {
      lastPet = {
        Id: uuid4(),
        ModelId: modelId,
        Lv: 1,
        Layer: 0,
        CanUseTalNum: 5,
        TotalNum: 5,
        BuffId: 0,
        TalentInfoList: [],
      };
      petState.Pets.push(lastPet);
    }
    save_feature_state(conn, playerId, "pet", petState);
    return ok({ PetInfo: lastPet, Pets: petState.Pets }, { PetInfo: petState.Pets });
  }

  if (method === "petlvup") {
    const petId = toStr(arg(data, 0, ""));
    let pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet && petState.Pets.length > 0) pet = petState.Pets[0];
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const addLv = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    const nextLv = Math.min(100, toInt(pet.Lv, 1) + addLv);
    const lvGain = Math.max(0, nextLv - toInt(pet.Lv, 1));
    pet.Lv = nextLv;
    if (lvGain > 0) {
      pet.TotalNum = toInt(pet.TotalNum, 0) + lvGain;
      pet.CanUseTalNum = toInt(pet.CanUseTalNum, 0) + lvGain;
    }
    save_feature_state(conn, playerId, "pet", petState);
    const av = { PetInfo: petState.Pets };
    if (typeof ctx?.recalc_player_slots === "function") {
      const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId);
      av.SlotInfo = slots;
      av.FAP = totalFap;
    }
    return ok({ ...pet, PetInfo: pet }, av);
  }

  if (method === "activetal") {
    const petId = toStr(arg(data, 0, ""));
    const talId = toInt(arg(data, 1, 0), 0);
    let pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet && petState.Pets.length > 0) pet = petState.Pets[0];
    if (!pet) return err("Không tìm thấy Sủng Vật");
    if (!Array.isArray(pet.TalentInfoList)) pet.TalentInfoList = [];
    let tal = pet.TalentInfoList.find((t) => toInt(t.TalentID, 0) === talId);
    if (tal) {
      tal.TalentNum = toInt(tal.TalentNum, 0) + 1;
    } else if (talId > 0) {
      tal = { TalentID: talId, TalentName: `Talent_${talId}`, TalentNum: 1 };
      pet.TalentInfoList.push(tal);
    }
    pet.TotalNum = Math.max(toInt(pet.TotalNum, 0), pet.TalentInfoList.reduce((s, t) => s + toInt(t.TalentNum, 0), 0));
    pet.CanUseTalNum = Math.max(0, toInt(pet.CanUseTalNum, 1) - 1);
    pet.Layer = Math.max(toInt(pet.Layer, 0), pet.TalentInfoList.length);
    save_feature_state(conn, playerId, "pet", petState);
    return ok({ PetInfo: pet, ConsumePetList: [] }, { PetInfo: petState.Pets });
  }

  if (method === "resettal") {
    const petId = toStr(arg(data, 0, ""));
    let pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet && petState.Pets.length > 0) pet = petState.Pets[0];
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const refunded = (pet.TalentInfoList || []).reduce((s, t) => s + toInt(t.TalentNum, 0), 0);
    pet.TalentInfoList = [];
    pet.Layer = 0;
    pet.BuffId = 0;
    pet.CanUseTalNum = Math.max(toInt(pet.TotalNum, 0), toInt(pet.CanUseTalNum, 0) + refunded);
    pet.TotalNum = pet.CanUseTalNum;
    const reward = { PlayerAttr: [{ ResourceTypeSub: 2404, Num: Math.max(100, refunded * 50) }] };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    save_feature_state(conn, playerId, "pet", petState);
    av.PetInfo = petState.Pets;
    return ok({ PetInfo: pet, BaseGetGameResourceList: [reward] }, av);
  }

  if (method === "petcombat") {
    const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
    const petId = toStr(arg(data, 1, ""));
    if (!isValidEntityId(petId)) {
      delete petState.SlotPets[String(slotId)];
    } else {
      for (const [k, v] of Object.entries(petState.SlotPets)) {
        if (String(v) === petId) delete petState.SlotPets[k];
      }
      petState.SlotPets[String(slotId)] = petId;
    }
    save_feature_state(conn, playerId, "pet", petState);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
    return ok({ SlotInfo: slots, PetInfo: petState.Pets }, { SlotInfo: slots, PetInfo: petState.Pets });
  }

  if (method === "petformationchange") {
    const rawList = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
    const str = rawList.map((x) => toStr(x, "")).filter(Boolean).join(",");
    petState.PetFormationInfo = { FormationStr: str };
    save_feature_state(conn, playerId, "pet", petState);
    return ok({ PetFormationInfo: petState.PetFormationInfo }, { PetFormationInfo: petState.PetFormationInfo });
  }

  if (method === "petrefine") {
    const ids = new Set(parseIdList(arg(data, 0, [])));
    const removed = petState.Pets.filter((p) => ids.has(String(p.Id)));
    petState.Pets = petState.Pets.filter((p) => !ids.has(String(p.Id)));
    for (const [k, v] of Object.entries(petState.SlotPets)) {
      if (ids.has(String(v))) delete petState.SlotPets[k];
    }
    save_feature_state(conn, playerId, "pet", petState);
    const cnt = Math.max(1, removed.length);
    const reward = {
      PlayerAttr: [
        { ResourceTypeSub: 2404, Num: cnt * 200 },
        { ResourceTypeSub: 2403, Num: cnt * 300 },
      ],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.PetInfo = petState.Pets;
    return ok({ BaseGetGameResourceList: [reward], PetInfo: petState.Pets }, av);
  }

  if (method === "petrebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const targetId = ids[0] || "";
    const pet = petState.Pets.find((p) => String(p.Id) === targetId);
    if (pet) {
      pet.Lv = 1;
      pet.Layer = 0;
      pet.CanUseTalNum = 0;
      pet.TotalNum = 0;
      pet.BuffId = 0;
      pet.TalentInfoList = [];
      save_feature_state(conn, playerId, "pet", petState);
    }
    const reward = {
      PlayerAttr: [
        { ResourceTypeSub: 1112, Num: 20000 },
        { ResourceTypeSub: 2403, Num: 500 },
      ],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.PetInfo = petState.Pets;
    return ok({ PetInfo: pet || null, BaseGetGameResourceList: [reward] }, av);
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

  if (method === "getinfo") {
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    return ok(state);
  }

  if (method === "refreshtgoodslist") {
    const payType = toInt(arg(data, 0, 1), 1);
    let av = {};
    if (payType === 1 && state.FreeCount > 0) {
      state.FreeCount -= 1;
    } else if (payType === 3) {
      const [okSpend, spentAv] = spend_currency(conn, playerId, "diamond", 20);
      if (!okSpend) return err("Kim cương không đủ", spentAv);
      av = spentAv;
    }
    state.Revision = toInt(state.Revision, 0) + 1;
    state.RefreshCount = toInt(state.RefreshCount, 0) + 1;
    state.LastFreshDate = now + 7200;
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
    if (!temp_unlimited_config.is_unlimited() && price > 0) {
      if (sellType === 1111) {
        const [okSpend, spent] = spend_currency(conn, playerId, "diamond", price);
        if (!okSpend) return err("Không đủ Kim Cương", spent);
        spendAv = spent || {};
      } else if (sellType === 2404) {
        const wallet = load_feature_state(conn, playerId, "v600_wallet", () => ({}));
        const curCoin = toInt(wallet.PetCoin, 0);
        if (curCoin < price) return err("Không đủ Xu Sủng Vật");
        spendAv.PetCoin = updateWallet(conn, playerId, "PetCoin", -price);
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
    Object.assign(av, spendAv);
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
  const state = load_feature_state(conn, playerId, "v600_teamhunt", () => ({
    Base: buildTeamHuntDefaultBase(),
    Team: [],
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
    state.Team = [makeTeamHuntMember(conn, playerId, 1, 1)];
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ TeamInfo: state.Team, TeamsInfo: state.Team });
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
    state.Base.FightCount = toInt(state.Base.FightCount, 0) + cnt;
    state.Base.BuyFightCount = toInt(state.Base.BuyFightCount, 0) + cnt;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ FightCount: state.Base.FightCount, BuyFightCount: state.Base.BuyFightCount });
  }

  if (method === "refreshtamhunt") {
    state.Base.RefreshCount = Math.max(0, toInt(state.Base.RefreshCount, 5) - 1);
    const curIdx = Math.max(0, TEAMHUNT_PET_IDS.indexOf(toInt(state.Base.HuntInfo.PetId, 24010601)));
    state.Base.HuntInfo.PetId = TEAMHUNT_PET_IDS[(curIdx + 1) % TEAMHUNT_PET_IDS.length];
    state.Base.HuntInfo.Difficulty = ((toInt(state.Base.HuntInfo.Difficulty, 1)) % 3) + 1;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok(state.Base);
  }

  if (method === "updateallinviteflag") {
    state.Base.IsAllInviteFlg = toInt(arg(data, 0, 0), 0) ? 1 : 0;
    save_feature_state(conn, playerId, "v600_teamhunt", state);
    return ok({ IsAllInviteFlg: state.Base.IsAllInviteFlg });
  }

  if (method === "getfriendsorguildmembers") {
    const bots = rank_fixtures();
    return ok({
      FriendPlayer: bots.slice(0, 3),
      GuildPlayer: bots.slice(3, 6),
    });
  }

  if (method === "getinviteinfo") {
    return ok({ InviteInfo: [] });
  }

  if (["inviteall", "invitefriends", "invitefriendsforonekey"].includes(method)) {
    return ok({});
  }

  if (method === "testadd") {
    const amount = Math.max(1, toInt(arg(data, 1, 500), 500));
    const nextExp = updateWallet(conn, playerId, "PetEXP", amount);
    return ok({ PetEXP: nextExp }, { PetEXP: nextExp });
  }

  if (["fight", "fightformatch", "fightforhighmatch"].includes(method)) {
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
  if (!st.SlotZhenjue || typeof st.SlotZhenjue !== "object") st.SlotZhenjue = {};
  return st;
}

function handleZhenjue(conn, playerId, module, method, data, ctx) {
  const st = loadZhenjueState(conn, playerId);

  if (module === "zhenjue" && method === "testadd") {
    const modelId = toInt(arg(data, 0, 18010101), 18010101);
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let created = null;
    for (let i = 0; i < count; i++) {
      created = { Id: uuid4(), ModelId: modelId, Step: 0, UpAttrData: {}, TempUpAttrData: {} };
      st.Items.push(created);
    }
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    return ok({ ZhenjueInfo: created, Items: st.Items }, { ZhenjueInfo: st.Items });
  }

  if (module === "zhenjue" && method === "stepup") {
    const entityId = toStr(arg(data, 1, ""));
    const consumeIds = new Set(parseIdList(arg(data, 2, [])));
    let target = st.Items.find((z) => String(z.Id) === entityId);
    if (!target) {
      target = { Id: entityId || uuid4(), ModelId: 18010101, Step: 0, UpAttrData: {}, TempUpAttrData: {} };
      st.Items.push(target);
    }
    target.Step = toInt(target.Step, 0) + 1;
    st.Items = st.Items.filter((z) => String(z.Id) === String(target.Id) || !consumeIds.has(String(z.Id)));
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
    return ok(target, { ZhenjueInfo: st.Items, SlotInfo: slots });
  }

  if (module === "zhenjue" && method === "zhenjuerebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const target = st.Items.find((z) => String(z.Id) === ids[0]);
    if (target) {
      target.Step = 0;
      target.UpAttrData = {};
      target.TempUpAttrData = {};
      save_feature_state(conn, playerId, "v600_zhenjue", st);
    }
    const reward = buildBasicReward(15000, 15060001, 5, RESOURCETYPE_SUB.eNewZhenJueDebris);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.ZhenjueInfo = st.Items;
    return ok({ ZhenjueInfo: target || null, BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "zhenjue" && method === "zhenjuerefine") {
    const ids = new Set(parseIdList(arg(data, 0, [])));
    const before = st.Items.length;
    st.Items = st.Items.filter((z) => !ids.has(String(z.Id)));
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const cnt = Math.max(1, before - st.Items.length);
    const reward = buildBasicReward(cnt * 10000, 15060001, cnt * 3, RESOURCETYPE_SUB.eNewZhenJueDebris);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.ZhenjueInfo = st.Items;
    return ok({ BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "zhenjueextra") {
    const entityId = toStr(arg(data, 0, ""));
    let target = st.Items.find((z) => String(z.Id) === entityId);
    if (!target) {
      target = { Id: entityId || uuid4(), ModelId: 18010101, Step: 0, UpAttrData: {}, TempUpAttrData: {} };
      st.Items.push(target);
    }
    if (!target.UpAttrData || typeof target.UpAttrData !== "object") target.UpAttrData = {};
    if (!target.TempUpAttrData || typeof target.TempUpAttrData !== "object") target.TempUpAttrData = {};

    if (method === "getextrainfo") {
      save_feature_state(conn, playerId, "v600_zhenjue", st);
      return ok({ Zhenjue: target, ExtraCount: 0 });
    }
    if (method === "extra") {
      const times = Math.max(1, toInt(arg(data, 2, 1), 1));
      target.TempUpAttrData = {
        "201": toInt(target.UpAttrData["201"], 0) + 120 * times, // HP
        "202": toInt(target.UpAttrData["202"], 0) + 30 * times,  // AP
        "203": toInt(target.UpAttrData["203"], 0) + 15 * times,  // DEF
      };
      save_feature_state(conn, playerId, "v600_zhenjue", st);
      return ok({ Zhenjue: target });
    }
    if (method === "save") {
      if (Object.keys(target.TempUpAttrData).length > 0) {
        target.UpAttrData = { ...target.TempUpAttrData };
        target.TempUpAttrData = {};
      }
      save_feature_state(conn, playerId, "v600_zhenjue", st);
      const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
      return ok({ Zhenjue: target }, { SlotInfo: slots });
    }
  }

  if (module === "slot" && method === "onekeyzhenjuecombat") {
    const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
    const mapObj = parseJsonMaybe(arg(data, 1, "{}"), {});
    const arr = Array.isArray(st.SlotZhenjue[String(slotId)]) ? [...st.SlotZhenjue[String(slotId)]] : [];
    for (const [subIdx, zjId] of Object.entries(mapObj || {})) {
      const i = Math.max(0, toInt(subIdx, 1) - 1);
      arr[i] = isValidEntityId(zjId) ? String(zjId) : EMPTY_ENTITY_ID;
    }
    st.SlotZhenjue[String(slotId)] = arr;
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
    return ok({ SlotInfo: slots }, { SlotInfo: slots });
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
    const consumeIds = parseIdList(arg(data, 1, "[]"));
    if (!heroId) return err("Thiếu ID tướng Yêu Hóa");
    for (const cid of consumeIds) {
      if (cid !== heroId) {
        conn.execute("DELETE FROM player_heroes WHERE id = ? AND player_id = ?", [cid, playerId]);
      }
    }
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    meta.DemonLv = toInt(meta.DemonLv, 0) + 1;
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    return ok({ HeroId: heroId, DemonLv: meta.DemonLv }, { SlotInfo: slots, FAP: totalFap });
  }

  if (method === "selectbuff") {
    const heroId = toStr(arg(data, 0, ""));
    const rawBuffs = arg(data, 1, "");
    const buffStr = Array.isArray(rawBuffs) ? rawBuffs.map((x) => toStr(x)).filter(Boolean).join(",") : toStr(rawBuffs, "");
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    meta.DemonBuff = buffStr;
    meta.DemonBuffId = toInt(buffStr.split(",")[0], 0);
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    return ok({ BuffIds: buffStr });
  }

  if (method === "fashion") {
    const heroId = toStr(arg(data, 0, ""));
    const fashionId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    const dfState = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({ Items: [] }));
    const found = (dfState.Items || []).find((f) => String(f.FashionId) === fashionId);
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    if (isValidEntityId(fashionId)) {
      meta.DemonFashion = fashionId;
      meta.DemonFashionModelId = found ? toInt(found.ModelId, 29010001) : 29010001;
    } else {
      meta.DemonFashion = EMPTY_ENTITY_ID;
      meta.DemonFashionModelId = 0;
    }
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    return ok({ FashionId: meta.DemonFashion, ModelId: meta.DemonFashionModelId });
  }

  if (method === "fashiondecompose") {
    const delIds = new Set(parseIdList(arg(data, 0, [])));
    const dfState = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({ Items: [] }));
    const before = (dfState.Items || []).length;
    dfState.Items = (dfState.Items || []).filter((f) => !delIds.has(String(f.FashionId)));
    save_feature_state(conn, playerId, "v600_demon_fashions", dfState);
    const cnt = Math.max(1, before - dfState.Items.length);
    const reward = buildBasicReward(cnt * 20000, 15080001, cnt * 10, RESOURCETYPE_SUB.eDemonFashionDebris);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.DemonFashion = dfState.Items;
    return ok({ BaseGetGameResourceList: [reward] }, av);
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
    return ok(gw);
  }

  if (method === "active") {
    gw.IsActive = 1;
    gw.Lv = Math.max(1, toInt(gw.Lv, 0));
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    return ok(gw, { SlotInfo: slots, FAP: totalFap });
  }

  if (method === "lvup") {
    const consumeIds = parseIdList(arg(data, 1, []));
    for (const eid of consumeIds) {
      conn.execute("DELETE FROM player_equips WHERE id = ? AND player_id = ?", [eid, playerId]);
    }
    const expGain = Math.max(100, consumeIds.length * 250);
    gw.IsActive = 1;
    gw.TotalExp = toInt(gw.TotalExp, 0) + expGain;
    gw.UpNum = toInt(gw.UpNum, 0) + Math.max(1, consumeIds.length);
    gw.Lv = Math.max(1, Math.min(100, Math.floor(gw.TotalExp / 200) + 1));
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    return ok(gw, { SlotInfo: slots, FAP: totalFap });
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
      created = { Id: uuid4(), ModelId: modelId, Lv: 1, Exp: 0, TalIDStr: "1001" };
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
      created = { Id: uuid4(), ModelId: modelId, UpAttrR: 10000 };
      st.Small.push(created);
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    return ok({ GodindiaSmall: created }, { GodindiaSmall: st.Small });
  }

  if (module === "godindiabig" && method === "lvup") {
    const bigId = toStr(arg(data, 0, ""));
    const smallIds = new Set(parseIdList(arg(data, 1, [])));
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");
    st.Small = st.Small.filter((s) => !smallIds.has(String(s.Id)));
    const expAdd = Math.max(100, smallIds.size * 150);
    big.Exp = toInt(big.Exp, 0) + expAdd;
    big.Lv = Math.min(50, toInt(big.Lv, 1) + Math.max(1, Math.floor(expAdd / 150)));
    const curTals = String(big.TalIDStr || "").split(",").filter(Boolean);
    const wantTals = Math.min(5, Math.max(1, Math.floor(big.Lv / 2) + 1));
    while (curTals.length < wantTals) curTals.push(String(1001 + curTals.length));
    big.TalIDStr = curTals.join(",");
    save_feature_state(conn, playerId, "v600_godindia", st);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
    return ok({ GodindiaBig: big }, { GodindiaBig: st.Big, GodindiaSmall: st.Small, SlotInfo: slots });
  }

  if (module === "godindiabig" && method === "reset") {
    const bigId = toStr(arg(data, 0, ""));
    const consumeIds = new Set(parseIdList(arg(data, 1, [])));
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");
    st.Big = st.Big.filter((b) => String(b.Id) === String(big.Id) || !consumeIds.has(String(b.Id)));
    const curTals = String(big.TalIDStr || "1001").split(",").filter(Boolean);
    const base = 1001 + (nowTs() % 5);
    big.TalIDStr = curTals.map((_, idx) => String(base + idx)).join(",");
    save_feature_state(conn, playerId, "v600_godindia", st);
    return ok({ GodindiaBig: big }, { GodindiaBig: st.Big });
  }

  if (module === "godindiabig" && method === "rebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const big = st.Big.find((b) => String(b.Id) === ids[0]);
    if (big) {
      big.Lv = 1;
      big.Exp = 0;
      big.TalIDStr = "1001";
      save_feature_state(conn, playerId, "v600_godindia", st);
    }
    const reward = {
      PlayerAttr: [{ ResourceTypeSub: 1112, Num: 25000 }],
      GodindiaSmall: [{ ModelId: 30011001, Num: 2 }],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.GodindiaBig = st.Big;
    return ok({ GodindiaBig: big || null, BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "slot" && method === "godindiacombat") {
    const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
    const bigId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    if (!isValidEntityId(bigId)) {
      delete st.SlotBig[String(slotId)];
    } else {
      for (const [k, v] of Object.entries(st.SlotBig)) {
        if (String(v) === bigId) delete st.SlotBig[k];
      }
      st.SlotBig[String(slotId)] = bigId;
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
    return ok({ SlotInfo: slots }, { SlotInfo: slots, GodindiaBig: st.Big });
  }

  if (module === "equip" && method === "godindiacombat") {
    const equipId = toStr(arg(data, 0, ""));
    const smallId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    if (!isValidEntityId(smallId)) {
      delete st.EquipSmall[equipId];
    } else {
      for (const [k, v] of Object.entries(st.EquipSmall)) {
        if (String(v) === smallId) delete st.EquipSmall[k];
      }
      st.EquipSmall[equipId] = smallId;
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
    return ok({ SlotInfo: slots }, { SlotInfo: slots, GodindiaSmall: st.Small });
  }

  return null;
}

// ============================================================================
// 6. UPRED (MAIN THĂNG ĐỎ 12010018/19) & MOVESOUL (DI HỒN)
// ============================================================================

function handleUpRedAndMoveSoul(conn, playerId, key, data, ctx) {
  if (key === "upred.stepup") {
    const upState = load_feature_state(conn, playerId, "v600_upred", () => ({ Step: 0 }));
    const nextStep = Math.min(7, toInt(upState.Step, 0) + 1);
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

    let newModelId = toInt(protoRow.hero_model_id, 12010001);
    if (nextStep >= 7) {
      newModelId = gender === 0 ? 12010018 : 12010019;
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
    const heroVal = {
      Id: protoRow.id,
      HeroModelId: newModelId,
      Lv: toInt(protoRow.lv, 1),
      Step: toInt(protoRow.step, 0),
      LiantiLv: toInt(protoRow.lianti_lv, 0),
      WarfareColorLv: toInt(protoRow.warfare_color_lv, 0),
      UpRedStep: nextStep,
      HP: newHp,
      AP: newAp,
      DEF: newDef,
    };
    return ok(heroVal, { SlotInfo: slots, FAP: totalFap, HeadImageId: nextStep >= 7 ? newModelId : p.head_image_id });
  }

  if (key === "hero.herochangemodelid") {
    const heroId = toStr(arg(data, 0, ""));
    const targetModelId = toInt(arg(data, 1, 0), 0);
    if (!heroId || targetModelId <= 0) return err("Tham số Di Hồn Tướng không hợp lệ");
    const h = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!h) return err("Không tìm thấy Tướng để Di Hồn");
    conn.execute("UPDATE player_heroes SET hero_model_id = ? WHERE id = ? AND player_id = ?", [targetModelId, heroId, playerId]);
    conn.execute("UPDATE player_slots SET hero_model_id = ? WHERE hero_id = ? AND player_id = ?", [targetModelId, heroId, playerId]);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const updated = {
      Id: h.id,
      HeroModelId: targetModelId,
      Lv: toInt(h.lv, 1),
      Step: toInt(h.step, 0),
      LiantiLv: toInt(h.lianti_lv, 0),
      WarfareColorLv: toInt(h.warfare_color_lv, 0),
      HP: toInt(h.hp, 5000),
      AP: toInt(h.ap, 1200),
      DEF: toInt(h.def, 400),
    };
    return ok(updated, { SlotInfo: slots, FAP: totalFap });
  }

  if (key === "treasure.treasurechangemodelid") {
    const trId = toStr(arg(data, 0, ""));
    const targetModelId = toInt(arg(data, 1, 0), 0);
    if (!trId || targetModelId <= 0) return err("Tham số Di Hồn Bảo Vật không hợp lệ");
    const t = conn.execute("SELECT * FROM player_treasures WHERE id = ? AND player_id = ?", [trId, playerId]).fetchone();
    if (!t) return err("Không tìm thấy Bảo Vật để Di Hồn");
    conn.execute("UPDATE player_treasures SET treasure_model_id = ? WHERE id = ? AND player_id = ?", [targetModelId, trId, playerId]);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const updated = {
      Id: t.id,
      TreasureModelId: targetModelId,
      Lv: toInt(t.lv, 1),
      Step: toInt(t.step, 0),
      EXP: toInt(t.exp, 0),
    };
    return ok(updated, { SlotInfo: slots, FAP: totalFap });
  }

  if (key === "treasuredebris.treasuredebriscomposeonekey") {
    const trModelId = toInt(arg(data, 0, 14010501), 14010501);
    const reward = { Treasure: [{ TreasureModelId: trModelId, ModelId: trModelId, Num: 1 }] };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({ BaseGetGameResourceList: [reward] }, av);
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
      const steps = [];
      let cur = toInt(st.Info.LatticeNum, 1);
      for (let i = 0; i < count; i++) {
        const roll = ((now + i * 7 + cur) % 6) + 1;
        steps.push(roll);
        cur += roll;
        while (cur > 24) {
          cur -= 24;
          st.Info.CircleNum = toInt(st.Info.CircleNum, 0) + 1;
        }
      }
      st.Info.LatticeNum = cur;
      const reward = buildBasicReward(count * 15000, 16050001, count * 3, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok({ Step: steps, Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "reward") {
      const rid = toInt(arg(data, 1, 1), 1);
      const claimed = new Set(String(st.Info.RewardIdStr || "").split(",").filter(Boolean));
      claimed.add(String(rid));
      st.Info.RewardIdStr = [...claimed].join(",");
      const reward = { PlayerAttr: [{ ResourceTypeSub: 1111, Num: 100 * rid }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key === "timedmoneytree.buy") {
    const cnt = Math.max(1, toInt(arg(data, 0, 1), 1));
    const reward = { PlayerAttr: [{ ResourceTypeSub: 1112, Num: cnt * 50000 }] };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({ BaseGetGameResourceList: [reward] }, av);
  }

  if (key.startsWith("timedmountexchange.")) {
    const method = key.split(".")[1];
    const st = load_feature_state(conn, playerId, "v600_mount_exchange", () => ({
      ActivityInfo: { EndDate: now + 7 * 86400, TotalScore: 0 },
      MountExchangeInfo: [
        { Id: 1, MountModelId: 28010001, BuyCount: 0, MaxCount: 5 },
      ],
      ChipBuyInfo: [
        { Id: 1, ChipModelId: 28010001, BuyCount: 0, MaxCount: 10, Price: 100 },
      ],
    }));
    if (method === "getinfo") return ok(st);
    if (method === "buychip") {
      const id = toInt(arg(data, 0, 1), 1);
      const entry = st.ChipBuyInfo.find((c) => toInt(c.Id, 0) === id) || st.ChipBuyInfo[0];
      if (entry) entry.BuyCount = toInt(entry.BuyCount, 0) + 1;
      const reward = { Chip: [{ ChipModelId: entry?.ChipModelId || 28010001, Num: 1 }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok({ ...st, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "exchange") {
      const id = toInt(arg(data, 0, 1), 1);
      const entry = st.MountExchangeInfo.find((m) => toInt(m.Id, 0) === id) || st.MountExchangeInfo[0];
      if (entry) entry.BuyCount = toInt(entry.BuyCount, 0) + 1;
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok({ ActivityInfo: st.ActivityInfo, MountExchangeInfo: st.MountExchangeInfo });
    }
  }

  if (key.startsWith("timedscorenew.")) {
    const method = key.split(".")[1];
    const st = load_feature_state(conn, playerId, "v600_score_new", () => ({
      Info: { Score: 500, DailyScore: 200, DrawList: [], EndDate: now + 7 * 86400 },
      DailyRelation: { "1": [{ Num: 100, Reward: "1112,0,20000" }] },
      Relation: [{ Num: 500, Reward: "1111,0,100" }],
      DailyRank: buildRankList(conn, playerId, 500),
      Rank: buildRankList(conn, playerId, 1500),
      MyRank: getPlayerRankEntry(conn, playerId, 1, 1500),
    }));
    if (method === "getinfo") return ok(st);
    if (method === "getreward") {
      const num = toInt(arg(data, 1, 100), 100);
      if (!Array.isArray(st.Info.DrawList)) st.Info.DrawList = [];
      if (!st.Info.DrawList.includes(num)) st.Info.DrawList.push(num);
      const reward = buildBasicReward(20000, 16050001, 10, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_score_new", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("timespalacetreasures.")) {
    const method = key.split(".")[1];
    const st = load_feature_state(conn, playerId, "v600_palace_treasures", () => ({
      ChargeMoney: 100,
      Config: [
        { ActivityId: 1, Id: 1, NeedCharge: 10, EndDate: now + 7 * 86400, IsReceive: 1, Reward: "1111,0,200" },
        { ActivityId: 1, Id: 2, NeedCharge: 50, EndDate: now + 7 * 86400, IsReceive: 1, Reward: "1605,16050001,30" },
      ],
    }));
    if (method === "getinfo") return ok(st);
    if (method === "receive") {
      const id = toInt(arg(data, 1, 1), 1);
      const cfg = (st.Config || []).find((c) => toInt(c.Id, 0) === id);
      if (cfg) cfg.IsReceive = 2;
      const reward = buildBasicReward(30000, 16050001, 20, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_palace_treasures", st);
      return ok({ BaseGetGameResourceList: [reward], Config: st.Config }, av);
    }
  }

  if (key.startsWith("timedbuf.")) {
    const method = key.split(".")[1];
    const st = load_feature_state(conn, playerId, "v600_timed_buf", () => ({
      Info: { ActiveScore: 100, ClaimedIds: [], EndDate: now + 7 * 86400 },
    }));
    if (method === "getinfo") return ok(st);
    if (method === "reward") {
      const buffId = toInt(arg(data, 1, 1), 1);
      if (!st.Info.ClaimedIds.includes(buffId)) st.Info.ClaimedIds.push(buffId);
      const reward = buildBasicReward(15000, 16050001, 5, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_timed_buf", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("wechatsign.")) {
    const method = key.split(".")[1];
    const st = load_feature_state(conn, playerId, "v600_wechat_sign", () => ({
      RewardOfWeek: [1, 0, 0, 0, 0, 0, 0],
      IsCanReward: true,
    }));
    if (method === "getinfo") return ok(st);
    if (method === "reward") {
      st.IsCanReward = false;
      const reward = buildBasicReward(10000, 16050001, 5, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_wechat_sign", st);
      return ok({ RewardOfWeek: st.RewardOfWeek, IsCanReward: false, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key === "cardinfo.drawweeklyreward") {
    const cardId = toInt(arg(data, 0, 1), 1);
    const reward = { PlayerAttr: [{ ResourceTypeSub: 1111, Num: 300 }] };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({ CardInfo: [{ CardId: cardId, IsDrawWeekly: 1 }], BaseGetGameResourceList: [reward] }, av);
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

  if (key === "pvp.pvpfightforonekey") {
    const reward = buildBasicReward(20000, 16050001, 5, 1605);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({ BaseGetGameResourceList: [reward] }, av);
  }

  if (key === "pvpinter.rewardwinbox") {
    const winNum = toStr(arg(data, 0, "1"));
    const reward = buildBasicReward(30000, 16050001, 10, 1605);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    return ok({ PVPinterInfo: { WinBoxState: winNum }, BaseGetGameResourceList: [reward] }, av);
  }

  if (key === "pvpinter.formation" || key === "slot.getslotformations") {
    const full = typeof ctx.get_player_full_init === "function" ? ctx.get_player_full_init(conn, playerId) : {};
    return ok({
      Formation: {
        PlayerInfo: full.PlayerInfo || getPlayerRow(conn, playerId),
        SlotInfos: full.SlotInfo || [],
        CombatPet: (full.PetInfo || [])[0] || null,
      },
      Vip: toInt(full.PlayerInfo?.Vip, 0),
      SkillInfos: [],
      CombatPet: (full.PetInfo || [])[0] || null,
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
    const rewardId = toInt(arg(data, 0, 1), 1);
    const st = load_feature_state(conn, playerId, "v600_guild_build", () => ({ BuildReward: [] }));
    if (!st.BuildReward.includes(rewardId)) st.BuildReward.push(rewardId);
    save_feature_state(conn, playerId, "v600_guild_build", st);
    const reward = buildBasicReward(20000, 16050001, 5, 1605);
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
      const times = Math.max(1, toInt(arg(data, 0, 1), 1));
      st.GuildFbInfo.FightCount = toInt(st.GuildFbInfo.FightCount, 0) + times;
      st.GuildFbInfo.BuyCount = toInt(st.GuildFbInfo.BuyCount, 0) + times;
      save_feature_state(conn, playerId, "v600_guildfb", st);
      return ok({ GuildFbInfo: st.GuildFbInfo });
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
    const st = load_feature_state(conn, playerId, "v600_guildfb_shop", () => ({
      GuildFbShopInfo: [
        { Id: 1, GoodsModelId: 16050001, Num: 0, MaxNum: 10, Price: 100 },
        { Id: 2, GoodsModelId: 16050002, Num: 0, MaxNum: 10, Price: 150 },
        { Id: 3, GoodsModelId: 15070601, Num: 0, MaxNum: 5, Price: 300 },
      ],
    }));
    if (method === "getguildfbshopbuylist") return ok({ GuildFbShopInfo: st.GuildFbShopInfo });
    if (method === "guildfbshopbuy") {
      const id = toInt(arg(data, 0, 1), 1);
      const count = Math.max(1, toInt(arg(data, 1, 1), 1));
      const item = st.GuildFbShopInfo.find((i) => toInt(i.Id, 0) === id) || st.GuildFbShopInfo[0];
      if (item) item.Num = toInt(item.Num, 0) + count;
      const modelId = toInt(item?.GoodsModelId, 16050001);
      const subType = modelId >= 15070000 && modelId < 15080000 ? RESOURCETYPE_SUB.ePetDebris : 1605;
      const reward = { Goods: [{ ResourceTypeSub: subType, GoodsModelId: modelId, ModelId: modelId, Num: count, Count: count }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_guildfb_shop", st);
      return ok({ BaseGetGameResourceList: [reward], GuildFbShopInfo: st.GuildFbShopInfo }, av);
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
      st.TotalMoney = toInt(st.TotalMoney, 0) + 10000;
      st.BattleBetInfo.push({ Round: round, GuildId: guildId, Money: 10000 });
      save_feature_state(conn, playerId, "v600_guildpvp", st);
      return ok({ TotalMoney: st.TotalMoney, BattleBetInfo: st.BattleBetInfo });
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
      if (row) {
        row.Lv = Math.min(10, toInt(row.Lv, 0) + 1);
        row.BuffR = row.Lv * 1000;
      }
      save_feature_state(conn, playerId, "v600_guildpvp", st);
      return ok({ InspireList: st.InspireList });
    }
  }

  return null;
}

// ============================================================================
// 9. FAIRPVP (VẠN CỔ ĐẠI HỘI)
// ============================================================================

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
  if (!Array.isArray(st.HeroModelIdInfo) || st.HeroModelIdInfo.length === 0) {
    st.HeroModelIdInfo = defaultHeroPool;
  }

  if (module === "fairpvp") {
    if (method === "getfairpvpdata") {
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok(st);
    }
    if (method === "buycount") {
      const cnt = Math.max(1, toInt(arg(data, 0, 1), 1));
      st.BuyCount = toInt(st.BuyCount, 0) + cnt;
      st.FightCount = toInt(st.FightCount, 0) + cnt;
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ BuyCount: st.BuyCount, FightCount: st.FightCount });
    }
    if (method === "match") {
      st.State = 2;
      const fightId = uuid4();
      const bot = rank_fixtures()[0];
      st.WinNum = toInt(st.WinNum, 0) + 1;
      st.Point = toInt(st.Point, 1000) + 35;
      st.ChallengeNum = toInt(st.ChallengeNum, 0) + 1;
      st.FightCount = Math.max(0, toInt(st.FightCount, 10) - 1);
      st.Reports.unshift({
        Id: fightId,
        FightId: fightId,
        TargetId: bot.PlayerId,
        TargetName: bot.Name,
        TargetLv: bot.Lv,
        FAP: bot.FAP,
        FightResult: 1,
        PointChange: 35,
        Time: now,
      });
      if (st.Reports.length > 20) st.Reports = st.Reports.slice(0, 20);
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ State: 2, FightId: fightId, BattleReportId: fightId });
    }
    if (method === "cancelmatch") {
      st.State = 0;
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ State: 0 });
    }
    if (method === "getfightinfo") {
      const fightObj = _round32g_fight_info(conn, playerId, ctx, 12012005, 18000, true, false, "fairpvp", 1);
      return ok({ ...fightObj, GameResult: 1, IsWinFight: 1 });
    }
    if (method === "getreportlist") {
      return ok({ FightLog: st.Reports, ReportList: st.Reports });
    }
    if (method === "drawchallengereward") {
      const winNum = toInt(arg(data, 0, 1), 1);
      const claimed = new Set(String(st.RewardState || "").split(",").filter(Boolean));
      claimed.add(String(winNum));
      st.RewardState = [...claimed].join(",");
      const reward = buildBasicReward(25000, 16050001, 10, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ RewardState: st.RewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getfairpvpranktotalpage") {
      return ok({ MyRank: getPlayerRankEntry(conn, playerId, 1, st.Point), TotalPage: 1 });
    }
    if (method === "getfairpvprankdata") {
      return ok({ RankInfo: buildRankList(conn, playerId, st.Point) });
    }
    if (method === "getformationforrank") {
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

  if (module === "unchartedshop") {
    const goodsList = [
      { Id: 1, GoodsModelId: 16050001, Num: toInt(st.ShopBought["1"], 0), MaxNum: 20, Price: 100 },
      { Id: 2, GoodsModelId: 15070601, Num: toInt(st.ShopBought["2"], 0), MaxNum: 10, Price: 200 },
      { Id: 3, GoodsModelId: 15080001, Num: toInt(st.ShopBought["3"], 0), MaxNum: 10, Price: 250 },
    ];
    if (method === "unchartedshopgoodsinfo") {
      return ok({ GoodsList: goodsList, Prestige: st.Info.Prestige });
    }
    if (method === "unchartedshopbuygoods") {
      const itemId = toInt(arg(data, 0, 1), 1);
      st.ShopBought[String(itemId)] = toInt(st.ShopBought[String(itemId)], 0) + 1;
      const pick = goodsList.find((g) => g.Id === itemId) || goodsList[0];
      const subType = pick.GoodsModelId >= 15080000 ? RESOURCETYPE_SUB.eDemonFashionDebris
        : pick.GoodsModelId >= 15070000 ? RESOURCETYPE_SUB.ePetDebris : 1605;
      const reward = { Goods: [{ ResourceTypeSub: subType, GoodsModelId: pick.GoodsModelId, ModelId: pick.GoodsModelId, Num: 5, Count: 5 }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ BaseGetGameResourceList: [reward], GoodsList: goodsList }, av);
    }
  }

  if (module === "uncharted") {
    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Info: st.Info, Formation: st.Formation, Attribute: st.Attribute });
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
      const mapId = toInt(arg(data, 0, st.Info.MapId || 1), 1);
      st.Info.MapId = mapId;
      st.Info.Status = 1;
      st.Info.WinNum = toInt(st.Info.WinNum, 0) + 1;
      st.Info.Prestige = toInt(st.Info.Prestige, 1000) + 100;
      const reportId = uuid4();
      const bot = rank_fixtures()[1];
      st.Reports.unshift({
        Id: reportId,
        BattleReportId: reportId,
        Type: 1,
        FightResult: 1,
        TargetId: bot.PlayerId,
        TargetName: bot.Name,
        TargetLv: bot.Lv,
        FAP: bot.FAP,
        Time: now,
      });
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
      claimed.add(String(num));
      st.Info.Reward = [...claimed].join(",");
      const reward = buildBasicReward(30000, 16050001, 10, 1605);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getterritory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      const keyMap = String(mapId);
      if (!Array.isArray(st.Territories[keyMap])) {
        st.Territories[keyMap] = Array.from({ length: 6 }, (_, i) => ({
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
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Territory: st.Territories[keyMap] });
    }
    if (method === "territory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      const pointId = toInt(arg(data, 1, 1), 1);
      const keyMap = String(mapId);
      const list = st.Territories[keyMap] || [];
      const pt = list.find((t) => toInt(t.PointId, 0) === pointId);
      if (pt) {
        pt.PlayerId = playerId;
        pt.PlayerName = String(p.player_name || "Chiến Binh");
        pt.FAP = toInt(p.fap, 50000);
        pt.HeadImageId = toInt(p.head_image_id, 12010001);
        pt.OccupyTime = now;
        pt.ProtectEndTime = now + 30;
      }
      const reportId = uuid4();
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Territory: list, BattleReportId: reportId });
    }
    if (method === "cancelterritory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      const pointId = toInt(arg(data, 1, 1), 1);
      const list = st.Territories[String(mapId)] || [];
      const pt = list.find((t) => toInt(t.PointId, 0) === pointId);
      if (pt && String(pt.PlayerId) === playerId) {
        pt.PlayerId = EMPTY_ENTITY_ID;
        pt.PlayerName = "";
        pt.FAP = 0;
        pt.OccupyTime = 0;
        pt.ProtectEndTime = 0;
      }
      save_feature_state(conn, playerId, "v600_uncharted", st);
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
      return ok({ Rank: buildRankList(conn, playerId, st.Info.Prestige), MyRank: getPlayerRankEntry(conn, playerId, 1, st.Info.Prestige) });
    }
    if (method === "getunchartedranktotalpage") {
      return ok({ MyRank: getPlayerRankEntry(conn, playerId, 1, st.Info.Prestige), TotalPage: 1 });
    }
    if (method === "getunchartedrankdata") {
      return ok({ UnchartedRankInfo: { Rank: buildRankList(conn, playerId, st.Info.Prestige) } });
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
  if (pm < 26010001 || pm > 26010005) {
    st.PlaneModelId = 26010001;
    st.ModelId = 26010001;
  }
  if (toInt(st.MountLv, 0) < 1) st.MountLv = 1;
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
        created = { ChipId: uuid4(), ChipModelId: modelId, ChipLv: 1, Lv: 1, ChipExp: 0, MountModelId: 0 };
        chipState.Chips.push(created);
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      return ok({ ChipInfo: created }, { ChipInfo: chipState.Chips });
    }

    if (method === "buygoddomainmountsolt") {
      const nextSlotId = st.SlotInfo.length + 1;
      st.SlotInfo.push({ SlotId: nextSlotId, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 });
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo });
    }

    if (method === "goddomainmountinlaychip") {
      const chipId = toStr(arg(data, 0, EMPTY_ENTITY_ID));
      const slotIdx = Math.max(1, toInt(arg(data, 1, 1), 1));
      let slot = st.SlotInfo.find((s) => toInt(s.SlotId, 0) === slotIdx);
      if (!slot) {
        slot = { SlotId: slotIdx, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 };
        st.SlotInfo.push(slot);
      }
      // Clear previous owner chip mount flag
      if (isValidEntityId(slot.ChipId)) {
        const oldChip = chipState.Chips.find((c) => String(c.ChipId) === String(slot.ChipId));
        if (oldChip) oldChip.MountModelId = 0;
      }
      if (isValidEntityId(chipId)) {
        const chip = chipState.Chips.find((c) => String(c.ChipId) === chipId);
        if (chip) {
          chip.MountModelId = st.PlaneModelId;
          slot.ChipId = chip.ChipId;
          slot.ChipModelId = chip.ChipModelId;
          slot.ChipLv = chip.ChipLv;
          slot.ChipExp = chip.ChipExp;
        }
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
      const costIds = new Set(parseIdList(arg(data, 1, "[]")));
      const chip = chipState.Chips.find((c) => String(c.ChipId) === chipId);
      if (!chip) return err("Không tìm thấy Yêu Đan để nâng cấp");
      chipState.Chips = chipState.Chips.filter((c) => String(c.ChipId) === chipId || !costIds.has(String(c.ChipId)));
      chip.ChipExp = toInt(chip.ChipExp, 0) + Math.max(100, costIds.size * 150);
      chip.ChipLv = Math.min(30, toInt(chip.ChipLv, 1) + 1);
      chip.Lv = chip.ChipLv;
      const slot = st.SlotInfo.find((s) => String(s.ChipId) === chipId);
      if (slot) {
        slot.ChipLv = chip.ChipLv;
        slot.ChipExp = chip.ChipExp;
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo, ChipInfo: chip }, { ChipInfo: chipState.Chips });
    }
  }

  if (module === "goddomainteam") {
    const mkTeam = (tid = uuid4()) => {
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
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "getmyteaminfo") {
      if (!st.TeamInfo) {
        st.TeamInfo = mkTeam();
      }
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "dismissteam" || method === "exitteam") {
      st.State = 0;
      st.LeaderId = [];
      st.TeamInfo = null;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({});
    }
    if (method === "enterteam") {
      st.State = 1;
      if (!st.TeamInfo) {
        st.TeamInfo = mkTeam(toStr(arg(data, 0, uuid4())));
      }
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "kickoutteam") {
      const targetId = toStr(arg(data, 0, ""));
      if (st.TeamInfo && Array.isArray(st.TeamInfo.TeamMember)) {
        st.TeamInfo.TeamMember = st.TeamInfo.TeamMember.filter((m) => String(m.PlayerId) !== targetId);
        st.TeamInfo.Members = st.TeamInfo.TeamMember;
      }
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "chat") {
      const msg = toStr(arg(data, 0, "")).slice(0, 300);
      if (st.TeamInfo) {
        if (!Array.isArray(st.TeamInfo.ChatText)) st.TeamInfo.ChatText = [];
        st.TeamInfo.ChatText.push(JSON.stringify({ PlayerId: playerId, Name: p.player_name, Msg: msg, Time: now }));
        if (st.TeamInfo.ChatText.length > 30) st.TeamInfo.ChatText = st.TeamInfo.ChatText.slice(-30);
        save_feature_state(conn, playerId, "v600_goddomain", st);
      }
      return ok({});
    }
    if (method === "getfriendsorguildmembers") {
      const bots = rank_fixtures();
      return ok({ FriendPlayer: bots.slice(0, 3), GuildPlayer: bots.slice(3, 6) });
    }
    if (method === "getinviteinfo") {
      return ok({ InviteInfo: [] });
    }
    if (method === "invitefriends" || method === "relive") {
      return ok({});
    }
    if (method === "startmatch") {
      st.State = 2;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ State: 2 });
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
      st.FirstEnterRewardState = 1;
      const reward = {
        PlayerAttr: [{ ResourceTypeSub: 1127, Num: 500 }],
        Chip: [{ ChipModelId: 28010001, Num: 1 }],
      };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getgoddomainmountdata") {
      return ok({ MountInfo: st.Mounts });
    }
    if (method === "goddomainmountcombat") {
      const mountModelId = toInt(arg(data, 0, 26010001), 26010001);
      st.PlaneModelId = (mountModelId >= 26010001 && mountModelId <= 26010005) ? mountModelId : 26010001;
      st.ModelId = st.PlaneModelId;
      if (!st.Mounts.some((m) => toInt(m.MountModelId, 0) === st.PlaneModelId)) {
        st.Mounts.push({ MountModelId: st.PlaneModelId, Lv: 1 });
      }
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PlaneModelId: st.PlaneModelId, ModelId: st.ModelId, MountLv: st.MountLv, SlotInfo: st.SlotInfo });
    }
    if (method === "goddomainplanelvup") {
      st.MountLv = Math.min(100, toInt(st.MountLv, 1) + 1);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PlaneModelId: st.PlaneModelId, ModelId: st.ModelId, MountLv: st.MountLv, SlotInfo: st.SlotInfo });
    }
    if (method === "drawchallengereward") {
      const winNum = toInt(arg(data, 0, 1), 1);
      const claimed = new Set(String(st.RewardState || "").split(",").filter(Boolean));
      claimed.add(String(winNum));
      st.RewardState = [...claimed].join(",");
      const reward = { PlayerAttr: [{ ResourceTypeSub: 1127, Num: 200 }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ RewardState: st.RewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "gainreward") {
      const gainNum = toInt(arg(data, 0, 1), 1);
      const claimed = new Set(String(st.ScoreRewardState || "").split(",").filter(Boolean));
      claimed.add(String(gainNum));
      st.ScoreRewardState = [...claimed].join(",");
      const reward = { PlayerAttr: [{ ResourceTypeSub: 1127, Num: 300 }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ RewardState: st.ScoreRewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getgoddomainranktotalpage") {
      return ok({ MyRank: getPlayerRankEntry(conn, playerId, 1, st.Glory), TotalPage: 1 });
    }
    if (method === "getgoddomainrankdata") {
      return ok({ GodDomainRankInfo: { Rank: buildRankList(conn, playerId, st.Glory) } });
    }
    if (method === "getgoddomainplayerrankdata") {
      const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [];
      return ok({ Formation: JSON.stringify({ SlotInfos: slots, PlayerInfo: getPlayerRow(conn, playerId) }) });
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
      st.ShopGoods = st.ShopGoods.map((g) => ({ ...g, IfCanBuy: 1 }));
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok(shopPayload());
    }
    if (method === "goddomainbuyshopgoods") {
      const idx = toInt(arg(data, 0, 1), 1);
      const item = st.ShopGoods.find((g) => toInt(g.Index, 0) === idx) || st.ShopGoods[0];
      if (item) item.IfCanBuy = 0;
      const g0 = Array.isArray(item?.Goods) && item.Goods[0] ? item.Goods[0] : { ResourceTypeSub: 1605, ModelId: 16050001, Count: 5 };
      const reward = { Goods: [{ ResourceTypeSub: toInt(g0.ResourceTypeSub, 1605), GoodsModelId: toInt(g0.ModelId, 16050001), ModelId: toInt(g0.ModelId, 16050001), Num: toInt(g0.Count, 5), Count: toInt(g0.Count, 5) }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ Index: idx, IfCanBuy: 0, BaseGetGameResourceList: [reward] }, av);
    }

    // Real-time / SocketMng map RPCs (also work smoothly via HTTP poll!)
    if (method === "enter") {
      st.State = 3;
      st.CurrentPointId = toInt(arg(data, 0, 1), 1);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PointId: st.CurrentPointId, State: 3 });
    }
    if (method === "move") {
      st.CurrentPointId = toInt(arg(data, 0, 1), 1);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PointId: st.CurrentPointId });
    }
    if (method === "occupy") {
      st.CurrentPointId = toInt(arg(data, 0, 1), 1);
      st.OccupyResNum = toInt(st.OccupyResNum, 0) + 1;
      st.Glory = toInt(st.Glory, 0) + 100;
      const nextGlory = updateWallet(conn, playerId, "GodDomainGlory", 100);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PointId: st.CurrentPointId, OccupyResNum: st.OccupyResNum, Glory: st.Glory }, { GodDomainGlory: nextGlory });
    }
    if (method === "cancel" || method === "quit") {
      st.State = 0;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ State: 0 });
    }
    if (method === "fight") {
      st.KillNum = toInt(st.KillNum, 0) + 1;
      st.WinNum = toInt(st.WinNum, 0) + 1;
      st.Score = toInt(st.Score, 0) + 150;
      st.Glory = toInt(st.Glory, 0) + 120;
      const nextGlory = updateWallet(conn, playerId, "GodDomainGlory", 120);
      const fightObj = _round32g_fight_info(conn, playerId, ctx, 12012005, 20000, true, false, "goddomain", 1);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ IsWin: true, KillNum: st.KillNum, Glory: st.Glory, FightInfo: fightObj }, { GodDomainGlory: nextGlory });
    }
    if (method === "skill") {
      const skillId = toInt(arg(data, 0, 1), 1);
      return ok({ SkillId: skillId, CooldownEndTime: now + 30 });
    }
    if (method === "chat") {
      return ok({ Message: toStr(arg(data, 0, "")).slice(0, 300), Time: now });
    }
    if (method === "viewbattleinfo") {
      return ok({
        Name: String(p.player_name || "Chiến Binh"),
        ServerName: `S${toInt(p.server_id, 1)}`,
        Lv: toInt(p.lv, 50),
        KillNum: st.KillNum,
        OccupyResNum: st.OccupyResNum,
        Glory: st.Glory,
      });
    }
    if (method === "viewfightreport") {
      return ok({ FightInfo: _round32g_fight_info(conn, playerId, ctx, 12012005, 20000, true, false, "goddomain", 1) });
    }
    if (method === "viewmemberinfo") {
      const targetId = toStr(arg(data, 0, playerId));
      return ok(getPlayerRankEntry(conn, targetId === playerId ? playerId : playerId, 1, st.Glory));
    }
  }

  return null;
}

// ============================================================================
// MAIN DISPATCHER
// ============================================================================

const PET2_METHODS = new Set([
  "activetal", "resettal", "petlvup", "petcombat",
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
  if (module === "pet" && PET2_METHODS.has(method)) {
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

let _petModelLuaMap = null;
let _petTalTreeLuaMap = null;
function getPetModelsLua() {
  if (!_petModelLuaMap) {
    try { _petModelLuaMap = parseLuaItemsTable(loadCfg("PetModel.lua")); } catch { _petModelLuaMap = {}; }
  }
  return _petModelLuaMap;
}
function getPetTalTreeLua() {
  if (!_petTalTreeLuaMap) {
    try { _petTalTreeLuaMap = parseLuaItemsTable(loadCfg("PetTalTreeModel.lua")); } catch { _petTalTreeLuaMap = {}; }
  }
  return _petTalTreeLuaMap;
}

export function buildBattlePetsArray(conn, playerId) {
  const petState = migratePlayerPetsV2(conn, playerId);
  const slotPets = petState?.SlotPets && typeof petState.SlotPets === "object" ? petState.SlotPets : {};
  const petById = new Map((Array.isArray(petState?.Pets) ? petState.Pets : []).map((p) => [String(p.Id), p]));
  const hasAny = [1, 2, 3, 4, 5, 6].some((slotIdx) => petById.has(String(slotPets[String(slotIdx)] || "")));
  if (!hasAny) return [];

  const petModels = getPetModelsLua();
  const talModels = getPetTalTreeLua();
  const out = Array.from({ length: 12 }, () => ({}));
  for (let slotIdx = 1; slotIdx <= 6; slotIdx++) {
    const pet = petById.get(String(slotPets[String(slotIdx)] || ""));
    if (!pet) continue;
    const pm = petModels[String(pet.ModelId)] || petModels[pet.ModelId] || {};
    const lv = Math.max(1, toInt(pet.Lv, 1));
    const upR = Number(pm.upR ?? 0.1);
    const hp = Math.max(100, Math.round(Number(pm.HPBase ?? 1000) * (1 + (lv - 1) * upR)));
    const ap = Math.max(20, Math.round(Number(pm.APBase ?? 200) * (1 + (lv - 1) * upR)));
    const def = Math.max(10, Math.round(Number(pm.DEFBase ?? 100) * (1 + (lv - 1) * upR)));
    const buffIds = [];
    const baseBuff = toInt(pm.atkBuffID, 0);
    if (baseBuff > 0) buffIds.push(baseBuff);
    for (const tal of Array.isArray(pet.TalentInfoList) ? pet.TalentInfoList : []) {
      const tRow = talModels[String(tal.TalentID)] || talModels[tal.TalentID];
      const tBuff = toInt(tRow?.buffID, 0);
      if (tBuff > 0 && !buffIds.includes(tBuff)) buffIds.push(tBuff);
    }
    out[slotIdx - 1] = {
      Id: String(pet.Id),
      HeroModelId: toInt(pet.ModelId, 24010401),
      NpcName: String(pm.name || ""),
      Quality: toInt(pm.quality, 10),
      Lv: lv,
      Step: toInt(pet.Layer, 0),
      FormationId: slotIdx,
      HP: hp,
      TotalHp: hp,
      AP: ap,
      DEF: def,
      RP: 0,
      FSP: 0,
      HIT: 10000,
      DOD: 0,
      CRI: 0,
      TEN: 0,
      BLO: 0,
      BOG: 0,
      CRId: 0,
      TEND: 0,
      DAM: 0,
      CP: 0,
      BCP: 0,
      CPR: 0,
      BCPR: 0,
      DAMADD: 0,
      DAMCUT: 0,
      DAMADDR: 0,
      DAMCUTR: 0,
      RaceId: 0,
      NAId: 0,
      RAId: 0,
      BuffList: buffIds.join(","),
    };
  }
  return out;
}
