// Integration requires rpc_progression_part1.js and apk_story_fap_engine.js.
// Both modules are absent from the current checkout, so end-to-end execution
// could not be verified.

import * as part1 from "./rpc_progression_part1.js";
import { handle_progression_part1 } from "./rpc_progression_part1.js";
import { nowTs, uuid4, HERO_MODELS, EQUIP_MODELS } from "./runtime_env.js";
import { nextNumericEntityId } from "./seq_id.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as bot_players_engine from "./bot_players_engine.js";
import {
  load_feature_state,
  save_feature_state,
  spend_currency,
  spend_resource_str,
  grant_reward_list,
  hydrate_reward_groups,
  hydrateGemObject,
  hydrateWarfarespiritObject,
  MAX_ENTITIES_PER_KIND,
  maxNonStackableEntitiesInReward,
  check_bag_capacity_for_rewards,
  ok,
  err,
  rank_fixtures,
} from "./rpc_common.js";
import { renameDiamond } from "./shop_catalog.js";
import {
  normStackNum,
  EXP_TREASURE_BASE_EXP,
  isExpTreasureModelId,
  foldExpBookStacks,
  grantStackedEntity,
  splitStackForSingleUse,
  consumeStackedEntity,
  consumeStackedEntityBatch,
  emitAvatarEntityDelta,
  serializeTreasureRow,
  mergeAvatarEntity,
} from "./entity_stack_helper.js";

const {
  arg,
  _int,
  _dict,
  _list,
  _state,
  _save,
  _player_dict,
  _columns,
  _full_init,
  _avatar,
  _goods_snapshot,
  _goods_change,
  _all_goods_list,
  _treasure_list,
  _grant,
  _treasure_grant,
  _resource_groups,
  _reward_result,
  _player_goods_count,
  _set_player_field,
  _list_args,
  _selected_item,
} = part1;

const EMPTY_ID = "00000000-0000-0000-0000-000000000000";
const emptyState = () => ({});
const emptyGem = () => ({ Id: EMPTY_ID, ModelId: 0 });

function isDict(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function get(record, key, fallback) {
  return Object.hasOwn(record, key) ? record[key] : fallback;
}

function asString(value) {
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  return String(value);
}

function hasColumns(columns, ...names) {
  return names.every((name) => columns.has(name));
}

export function handle_progression_rpc(conn, player_id, key, data, ctx) {
  data = _list_args(data);
  ctx = _dict(ctx);
  key = (key || "").toLowerCase();
  const separator = key.indexOf(".");
  const module = separator < 0 ? key : key.slice(0, separator);
  const method = separator < 0 ? "" : key.slice(separator + 1);
  const avatar = ["player.getplayerinfo", "player.avatarinfo"].includes(key)
    ? _avatar(conn, player_id, ctx)
    : {};

  const res1 = handle_progression_part1(
    conn, player_id, key.toLowerCase(), data, ctx, module, method, avatar,
  );
  if (res1 !== null && res1 !== undefined) return res1;

  if (key === "goods.getgoods") {
    return ok({
      GoodsInfo: _all_goods_list(conn, player_id),
      WarfarespiritInfo: _list(_state(conn, player_id, "warfarespirit", emptyState).Items),
    }, avatar);
  }

  if (key === "goods.goodssell") {
    let entityId = "";
    let model_id = 0;
    let rawCount = 1;
    // BagScene.lua:3121 sends {data.Id, data.GoodsModelId, count}
    if (Array.isArray(data) && data.length >= 3) {
      entityId = String(data[0] ?? "").trim();
      model_id = _int(data[1], 0);
      rawCount = _int(data[2], 1);
    } else if (Array.isArray(data) && data.length === 2) {
      model_id = _int(data[0], 0);
      rawCount = _int(data[1], 1);
    } else {
      const item = _selected_item(data);
      entityId = String(get(item, "Id", "") ?? "").trim();
      model_id = _int(get(item, "GoodsModelId", arg(data, 0, 0)), 0);
      rawCount = _int(get(item, "Num", arg(data, 1, 1)), 1);
    }
    const owned = model_id > 0 ? _player_goods_count(conn, player_id, model_id) : 0;
    const count = Math.max(1, Math.min(owned, Math.min(9000000000000000, rawCount)));
    if (model_id <= 0 || owned <= 0 || rawCount <= 0) {
      return err("Vật phẩm không đủ để bán");
    }
    // Always resolve sell price authoritatively from GoodsModel config (never trust client SellPrice)
    let unitPrice = 100;
    try {
      const gRow = apk_config_engine._model_row("GoodsModel.json", model_id);
      const cfgPrice = _int(gRow?.sellNum ?? gRow?.SellNum ?? 0, 0);
      if (cfgPrice > 0) unitPrice = cfgPrice;
    } catch {}
    const totalGoldGain = Math.min(9000000000000000, Math.max(1, unitPrice * count));
    const goods = _goods_change(conn, player_id, ctx, model_id, -count);
    conn.execute(
      "UPDATE players SET gold = MIN(9000000000000000, gold + ?) WHERE player_id = ?",
      [totalGoldGain, player_id],
    );
    const newGold = get(_player_dict(conn, player_id), "gold", 0);
    avatar.Gold = newGold;
    avatar.GoodsInfo = goods;
    const rewardGroup = { PlayerAttr: [{ ResourceTypeSub: 1112, ModelId: 0, Num: totalGoldGain }] };
    return ok({
      Gold: newGold,
      BaseGetGameResourceList: [rewardGroup],
      GoodsInfo: _goods_snapshot(conn, player_id, ctx),
    }, avatar);
  }

  if (key === "goods.goodsuseforboxchoice") {
    // BagScene.lua sends {data.Id, data.GoodsModelId, selectedModelId, cnt}
    if (Array.isArray(data) && data.length >= 2 && (typeof data[1] === "number" || /^\d+$/.test(String(data[1] ?? "")))) {
      const entityId = String(data[0] ?? "");
      const boxModelId = _int(data[1], 0);
      const selectedModelId = _int(data[2], 0);
      const rawCnt = Number(data[3]);
      const count = Math.max(1, Math.min(9000000000000000, Number.isFinite(rawCnt) ? Math.trunc(rawCnt) : _int(data[3], 1)));
      if (boxModelId <= 0) return err("Thiếu mã rương vật phẩm");

      const rows = conn.execute(
        "SELECT id, num, category FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
        [player_id, boxModelId],
      ).fetchall();
      const totalOwned = rows.reduce((sum, r) => sum + _int(r.num ?? r[1], 0), 0);
      if (totalOwned < count) {
        return err("Số lượng vật phẩm không đủ");
      }

      const reward = apk_config_engine.resolve_choice_box_reward(boxModelId, selectedModelId, count);
      const bagCheck = check_bag_capacity_for_rewards(conn, player_id, [reward]);
      if (!bagCheck.ok) return err(bagCheck.error);

      let remainToDeduct = count;
      const updatedBoxInfo = {};
      const updateGoods = ctx?.upsert_player_goods;

      if (entityId) {
        const targetRow = rows.find(r => String(r.id ?? r[0]) === entityId);
        if (targetRow) {
          const tNum = _int(targetRow.num ?? targetRow[1], 0);
          const tCat = String(targetRow.category ?? targetRow[2] ?? "props");
          const take = Math.min(tNum, remainToDeduct);
          if (take > 0) {
            const resGoods = updateGoods ? updateGoods(conn, player_id, tCat, boxModelId, -take) : [];
            updatedBoxInfo[boxModelId] = resGoods;
            remainToDeduct -= take;
          }
        }
      }

      for (const row of rows) {
        if (remainToDeduct <= 0) break;
        const rId = String(row.id ?? row[0]);
        if (entityId && rId === entityId) continue;
        const rNum = _int(row.num ?? row[1], 0);
        const rCat = String(row.category ?? row[2] ?? "props");
        const take = Math.min(rNum, remainToDeduct);
        if (take > 0) {
          const resGoods = updateGoods ? updateGoods(conn, player_id, rCat, boxModelId, -take) : [];
          updatedBoxInfo[boxModelId] = resGoods;
          remainToDeduct -= take;
        }
      }

      const granted = grant_reward_list(conn, player_id, [reward], ctx) ?? {};
      granted.GoodsInfo = { ...(granted.GoodsInfo ?? {}), ...updatedBoxInfo };
      return ok({ BaseGetGameResourceList: hydrate_reward_groups([reward], granted), UsedCount: count, RequestedCount: count }, granted);
    }

    return err("Tham số mở rương tự chọn không hợp lệ");
  }

  if (key === "hero.testfor_createhero") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const value = arg(data, 0, {});
    const model_id = _int(get(_dict(value), "HeroModelId", isDict(value) ? 0 : value));
    if (model_id <= 0) return err("Mã tướng không hợp lệ");
    const granted = _grant(conn, player_id, ctx, "Hero", { HeroModelId: model_id, Num: 1 });
    return ok({ HeroInfo: get(granted, "HeroInfo", []) }, granted);
  }

  if (module === "lianti" && ["lianti", "onekeylianti", "onekeyfivelvlianti"].includes(method)) {
    const state = _state(conn, player_id, "lianti", emptyState);
    const value = arg(data, 0, {});
    const item = _dict(value);
    const rawTarget = asString(get(item, "HeroId", get(item, "SlotId", isDict(value) ? "" : value))).trim();
    const levels = _dict(state.Levels);

    // Resolve hero row whether client sent slotId (1..6, e.g. Lianti / OneKeyFiveLvLianti) or heroId (UUID, e.g. OneKeyLianti)
    let heroRow = null;
    if (rawTarget) {
      heroRow = conn.execute(
        "SELECT id, lianti_lv FROM player_heroes WHERE id = ? AND player_id = ?",
        [rawTarget, player_id],
      ).fetchone();
      if (!heroRow && /^\d+$/.test(rawTarget)) {
        const slotRow = conn.execute(
          "SELECT hero_id FROM player_slots WHERE slot_id = ? AND player_id = ?",
          [_int(rawTarget, 1), player_id],
        ).fetchone();
        const hid = slotRow ? asString(slotRow.hero_id ?? slotRow[0] ?? "") : "";
        if (hid) {
          heroRow = conn.execute(
            "SELECT id, lianti_lv FROM player_heroes WHERE id = ? AND player_id = ?",
            [hid, player_id],
          ).fetchone();
        }
      }
    }

    if (!heroRow) {
      return err("Không tìm thấy tướng để Luyện Thể");
    }
    const heroId = asString(heroRow.id ?? heroRow[0]);
    const dbLiantiLv = _int(heroRow.lianti_lv ?? heroRow[1], 0);
    const prevLv = Math.max(dbLiantiLv, _int(get(levels, heroId, 0), 0));
    if (prevLv >= 100) {
      return err("Luyện Thể đã đạt cấp tối đa");
    }
    const step = method === "onekeyfivelvlianti" ? 5 : 1;
    const reqGoodsMid = _int(Array.isArray(data) && data.length >= 2 ? data[1] : get(item, "GoodsModelId", 0), 0);
    if (!temp_unlimited_config.is_unlimited() && (method !== "onekeyfivelvlianti" || reqGoodsMid > 0)) {
      const rows = apk_config_engine._load_items("LiantiLiantishiexpRelation.json");
      const allowedSet = new Set(Object.values(rows || {}).map((row) => _int(row.goodsModelId, 0)));
      if (reqGoodsMid <= 0 || !allowedSet.has(reqGoodsMid)) {
        return err("Nguyên liệu Luyện Thể không hợp lệ");
      }
    }
    const expList = Array.isArray(data) && Array.isArray(data[2]) ? data[2] : null;
    const pillNeed = method === "onekeylianti" && expList ? Math.max(1, Math.min(500, expList.length)) : step;
    let goodsSpent = 0;
    let goldSpent = 0;
    if (reqGoodsMid > 0) {
      const goodsBefore = _player_goods_count(conn, player_id, reqGoodsMid);
      if (goodsBefore < pillNeed) {
        return err("Nguyên liệu Luyện Thể không đủ");
      }
      avatar.GoodsInfo = _goods_change(conn, player_id, ctx, reqGoodsMid, -pillNeed);
      goodsSpent = Math.max(0, goodsBefore - _player_goods_count(conn, player_id, reqGoodsMid));
    } else if (method === "onekeyfivelvlianti") {
      const goldCost = step * 50000;
      const [okGold, goldAv] = spend_currency(conn, player_id, "gold", goldCost);
      if (!okGold) return err("Không đủ Vàng để Luyện Thể");
      Object.assign(avatar, goldAv);
      if (!temp_unlimited_config.is_unlimited()) goldSpent = goldCost;
    }
    const nextLv = Math.min(100, prevLv + step);
    splitStackForSingleUse(conn, player_id, "Hero", heroId, { avatar });

    conn.execute(
      "UPDATE player_heroes SET lianti_lv = ? WHERE id = ? AND player_id = ?",
      [nextLv, heroId, player_id],
    );
    levels[heroId] = nextLv;
    if (rawTarget && rawTarget !== heroId) levels[rawTarget] = nextLv;
    state.Levels = levels;
    if (goodsSpent > 0 || goldSpent > 0) {
      const spent = _dict(state.Spent);
      const heroSpent = spent[heroId] ?? { levels: 0, gold: 0, goods: {} };
      heroSpent.levels += nextLv - prevLv;
      heroSpent.gold += goldSpent;
      if (goodsSpent > 0) {
        heroSpent.goods[reqGoodsMid] = (heroSpent.goods[reqGoodsMid] ?? 0) + goodsSpent;
      }
      spent[heroId] = heroSpent;
      state.Spent = spent;
    }
    _save(conn, player_id, "lianti", state);

    let slotInfoOut = null;
    if (typeof ctx.recalc_player_slots === "function") {
      const [slots, fap] = ctx.recalc_player_slots(conn, player_id, {
        onlyChanged: true,
        targetHeroId: heroId,
      });
      avatar.SlotInfo = slots;
      avatar.FAP = fap;
      slotInfoOut = slots;
    }

    const info = {
      Id: heroId,
      HeroId: heroId,
      LiantiLv: nextLv,
      LvUpExp: 130,
      LianTiNodeExp: 0,
      LianTiNodeId: 1,
    };
    return ok({ LiantiInfo: info, SlotInfo: slotInfoOut ?? info, HeroInfo: info }, avatar);
  }

  if (key === "newwraith.lvup") {
    const state = _state(conn, player_id, "newwraith", emptyState);
    const inc = Math.max(1, _int(arg(data, 0, 1), 1));
    if (inc > 10) {
      return err("Mức tăng cấp Oan Hồn không hợp lệ!");
    }
    const costGold = inc * 5000;
    let spendAv = {};
    if (!temp_unlimited_config.is_unlimited()) {
      const [okSpend, sAv] = spend_currency(conn, player_id, "gold", costGold);
      if (!okSpend) {
        return err("Không đủ Vàng để nâng cấp Oan Hồn!");
      }
      spendAv = sAv || {};
    }
    state.Lv = _int(state.Lv) + inc;
    _save(conn, player_id, "newwraith", state);
    return ok({ WraithInfo: { Lv: state.Lv }, Lv: state.Lv }, { ...spendAv, ...avatar });
  }

  if (module === "pet" && [
    "testadd", "testaddpetgameresource", "petlvup", "petcolorup", "petinherit",
    "learnpetbook", "commitlearnpetbook", "orderpetskill", "gemcompose",
  ].includes(method)) {
    if ((method === "testadd" || method === "testaddpetgameresource") && process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const state = _state(conn, player_id, "pet", emptyState);
    const pets = _list(state.Pets);
    const resources = _dict(state.Resources);
    const value = arg(data, 0, {});
    const item = _dict(value);
    const default_id = typeof value === "string" && value.length > 0 ? value : "1";
    const pet_id = asString(get(item, "Id", get(item, "PetId", default_id)));
    let pet = pets.find((entry) => asString(get(_dict(entry), "Id", null)) === pet_id);

    if (method === "testadd") {
      pet = {
        Id: pet_id,
        PetModelId: _int(get(item, "PetModelId", isDict(value) ? 0 : value)),
        Lv: 1,
        Color: 1,
        SkillList: [],
      };
      pets.push(pet);
    } else if (method === "testaddpetgameresource") {
      const resource_id = asString(get(item, "ResourceTypeSub", get(item, "ModelId", 0)));
      Object.defineProperty(resources, resource_id, {
        value: _int(get(resources, resource_id, 0)) + Math.max(1, _int(get(item, "Num", 1))),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      if (pet == null) {
        return err("Linh thú không tồn tại");
      }
      if (method === "petlvup") {
        pet.Lv = Math.min(100, _int(get(pet, "Lv", 1)) + 1);
      } else if (method === "petcolorup") {
        pet.Color = Math.min(10, _int(get(pet, "Color", 1)) + 1);
      } else if (["learnpetbook", "commitlearnpetbook"].includes(method)) {
        const skill_id = _int(get(item, "SkillId", get(item, "PetSkillId", 1)), 1);
        const skills = _list(pet.SkillList);
        if (method === "commitlearnpetbook" && !skills.includes(skill_id)) {
          skills.push(skill_id);
        }
        pet.SkillList = skills;
      } else if (method === "orderpetskill") {
        // Client (PetMainScene:requestSortSkill) gửi {petId, {skillId...}}: danh sách kỹ năng chủ động theo thứ tự mới.
        // Lưu vào pet.SkillOrder để lúc vào trận (BuffList) server xếp đúng thứ tự thi triển.
        const sortList = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : null;
        if (sortList) {
          const order = [];
          for (const sid of sortList) {
            const n = _int(sid, 0);
            if (n > 0 && !order.includes(n)) order.push(n);
          }
          pet.SkillOrder = order;
        } else {
          const skills = _list(pet.SkillList);
          const ordered = get(item, "SkillList", skills);
          if (!Array.isArray(ordered) || ordered.length !== skills.length) {
            return err("Thứ tự kỹ năng linh thú không hợp lệ");
          }
          const counts = new Map();
          for (const skill of skills) counts.set(skill, (counts.get(skill) || 0) + 1);
          for (const skill of ordered) {
            if (!counts.get(skill)) return err("Thứ tự kỹ năng linh thú không hợp lệ");
            counts.set(skill, counts.get(skill) - 1);
          }
          pet.SkillList = ordered;
        }
      } else if (method === "petinherit") {
        // PetMainScene.lua:2174 sends {petId, devourPetId}
        const devourId = asString(Array.isArray(data) && data.length >= 2 ? data[1] : get(item, "InheritId", "")).trim();
        if (!devourId || devourId === pet_id) {
          return err("Linh thú kế thừa không hợp lệ");
        }
        const devourIdx = pets.findIndex((entry) => asString(get(_dict(entry), "Id", null)) === devourId);
        if (devourIdx < 0) {
          return err("Không tìm thấy linh thú tiêu hao");
        }
        const slotPets = _state(conn, player_id, "slot_pets", emptyState);
        const equippedPetIds = new Set(Object.values(slotPets).map((v) => asString(isDict(v) ? v.Id : v)));
        const formation = _state(conn, player_id, "pet_formation", { Formation: [] }).Formation || [];
        const inFormation = equippedPetIds.has(devourId) ||
          (Array.isArray(formation) && formation.some((f) => asString(f?.PetId ?? f) === devourId)) ||
          _int(pets[devourIdx].IsCombat, 0) === 1;
        if (inFormation) {
          return err("Linh thú đang xuất trận, không thể dùng làm nguyên liệu kế thừa");
        }
        const devourPet = pets[devourIdx];
        pet.Lv = Math.min(100, Math.max(_int(pet.Lv, 1), _int(devourPet.Lv, 1)));
        pet.InheritNum = _int(pet.InheritNum, 0) + 1;
        if (_int(devourPet.Layer, 0) > _int(pet.Layer, 0)) {
          pet.Layer = devourPet.Layer;
          pet.TotalNum = devourPet.TotalNum;
          pet.CanUseTalNum = devourPet.CanUseTalNum;
          pet.TalentInfoList = devourPet.TalentInfoList;
        }
        pets.splice(devourIdx, 1);
        avatar.DeletePetIds = [devourId];
      } else if (method === "gemcompose") {
        resources.GemComposeCount = _int(resources.GemComposeCount) + 1;
      }
    }

    state.Pets = pets;
    state.Resources = resources;
    _save(conn, player_id, "pet", state);
    const pet_fields = _dict(pet);
    const result = {
      ...pet_fields,
      PetInfo: Object.keys(pet_fields).length > 0 ? pet : pets,
      BaseGetGameResourceList: [],
    };
    if (["learnpetbook", "petinherit"].includes(method)) {
      result.ExchangeSkillId = _int(item.ExchangeSkillId);
      result.GetedSkillId = _int(item.SkillId);
    }
    if (method.endsWith("colorup") || method.endsWith("gemcompose")) {
      result.ConsumeList = [];
    }
    if (["testadd", "testaddpetgameresource"].includes(method)) {
      result.WarfarespiritInfo = _list(_state(conn, player_id, "warfarespirit", emptyState).Items);
    }
    return ok(result, avatar);
  }

  if (["player.getplayerinfo", "player.avatarinfo"].includes(key)) {
    const info = _full_init(conn, player_id, ctx).PlayerInfo;
    if (key === "player.avatarinfo" && isDict(info)) {
      // Đồng bộ nền của client chỉ áp dụng phần Avatar, nên phải trả các chỉ số có thể đổi ngoài game
      // (nạp web, admin chỉnh VIP, hồi thể lực) để VIP/EXP VIP/KC không bị cũ.
      const sync = {};
      for (const k of ["Vip", "VipEXP", "Diamond", "VIT", "STA", "VITNextRecoverTime", "STANextRecoverTime", "STAMaxNum"]) {
        if (info[k] !== undefined && info[k] !== null) sync[k] = info[k];
      }
      return ok(info, sync);
    }
    return ok(isDict(info) ? info : _avatar(conn, player_id, ctx));
  }

  if (key === "player.alterplayername") {
    const value = arg(data, 0, "");
    const nameValue = isDict(value) ? get(value, "PlayerName", get(value, "Name", "")) : value;
    if (nameValue !== null && typeof nameValue === "object") {
      return err("Tên người chơi không hợp lệ");
    }
    const rawName = asString(nameValue);
    const name = rawName
      .replace(/[\p{Cf}\u2028\u2029]+/gu, "")
      .replace(/[\p{Zs}]+/gu, (m) => (m.includes(" ") ? " " : ""))
      .trim();
    if (!name || name.length > 24) {
      return err("Tên nhân vật phải từ 1 đến 24 ký tự hợp lệ");
    }

    const selector = _int(arg(data, 1, 0), 0);
    const paymentAvatar = {};
    if (!temp_unlimited_config.is_unlimited()) {
      const hasCard = _player_goods_count(conn, player_id, 16050002) >= 1;
      const useCard = selector === 2 ? true : (selector === 3 ? false : hasCard);
      if (useCard) {
        if (!hasCard) {
          return err("Không đủ Thẻ Đổi Tên!");
        }
        const rem = _goods_change(conn, player_id, ctx, 16050002, -1, "props");
        if (Array.isArray(rem)) {
          paymentAvatar.GoodsInfo = { 16050002: rem };
        }
      } else {
        const [paid, spendAv] = spend_currency(conn, player_id, "diamond", renameDiamond());
        if (!paid) {
          return err(`Không đủ ${renameDiamond()} Kim Cương để đổi tên!`);
        }
        if (isDict(spendAv)) Object.assign(paymentAvatar, spendAv);
      }
    }

    _set_player_field(conn, player_id, "player_name", name);
    return ok({ PlayerName: name }, Object.assign({ PlayerName: name }, paymentAvatar));
  }

  if (key === "player.alterplayerheadid") {
    const value = arg(data, 0, 0);
    const head_id = isDict(value) ? get(value, "HeadImageId", 0) : value;
    if (!Number.isSafeInteger(head_id) || head_id <= 0) {
      return err("Ảnh đại diện không hợp lệ");
    }
    const current_head_id = _player_dict(conn, player_id).head_image_id;
    if (head_id !== current_head_id) {
      const owned_hero = conn.execute(
        "SELECT 1 FROM player_heroes WHERE player_id = ? AND hero_model_id = ? LIMIT 1",
        [player_id, head_id],
      ).fetchone();
      if (!owned_hero) return err("Ảnh đại diện không hợp lệ");
    }
    _set_player_field(conn, player_id, "head_image_id", head_id);
    return ok({}, { HeadImageId: head_id });
  }

  if (key === "player.getrandnamelist") {
    return ok({
      Female: ["Kagome", "Kikyo", "Sango", "Rin", "Kanna"],
      Male: ["Inuyasha", "Miroku", "Sesshomaru", "Shippo", "Koga"],
    });
  }

  if (key === "player.addstarcount") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") return err("Test RPC không được phép ở môi trường production!");
    const state = _state(conn, player_id, "player", emptyState);
    state.StarCount = _int(state.StarCount) + Math.max(1, _int(arg(data, 0, 1), 1));
    _save(conn, player_id, "player", state);
    return ok({ StarCount: state.StarCount }, avatar);
  }

  if (["player.test_addresource", "player.test_addall"].includes(key)) {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Test RPC không được phép ở môi trường production!");
    }
    const attr_id = _int(arg(data, 0, 1111), 1111);
    const amount = Math.max(0, _int(arg(data, 1, 1000), 1000));
    const ids = key.endsWith("test_addall")
      ? [1102, 1103, 1111, 1112, 1115, 1116, 1117]
      : [attr_id];
    const groups = [{ PlayerAttr: ids.map((id) => ({ ResourceTypeSub: id, Num: amount })) }];
    const updated = grant_reward_list(conn, player_id, groups, ctx);
    Object.assign(updated, _avatar(conn, player_id, ctx));
    return ok({}, updated);
  }

  if (["reborninfo.reborngoodscompose", "reborninfo.reborngoodsrefine"].includes(key)) {
    const avatar = {};
    const modelId = _int(arg(data, 0, 0), 0);
    const num = Math.max(1, Math.min(1_000_000_000, _int(arg(data, 1, 1), 1)));
    if (modelId <= 0) {
      return err("Vật phẩm chuyển sinh không hợp lệ!");
    }
    const rgTable = apk_config_engine._load_items("RebornGoodsModel.json") || {};
    const cfg = rgTable[String(modelId)] || rgTable[modelId] || null;
    const isUnlim = temp_unlimited_config.is_unlimited();
    let reward = {};

    if (method === "reborngoodscompose") {
      const compoundUseStr = String(cfg?.compoundUse || "").trim();
      if (!cfg || !compoundUseStr || compoundUseStr === "0") {
        return err("Vật phẩm này không thể hợp thành!");
      }
      const mats = compoundUseStr
        .split("||")
        .map((p) => p.trim().split(",").map((v) => _int(v, 0)))
        .filter((a) => a.length >= 3 && a[2] > 0);
      if (mats.length === 0) {
        return err("Công thức hợp thành không hợp lệ!");
      }
      if (!isUnlim) {
        for (const [rts, mId, cnt] of mats) {
          if (rts === 1112) {
            const p = _player_dict(conn, player_id);
            if (_int(p?.gold, 0) < cnt) return err("Không đủ Vàng để hợp thành!");
          } else if (rts === 1111) {
            const p = _player_dict(conn, player_id);
            if (_int(p?.diamond, 0) < cnt) return err("Không đủ Kim Cương để hợp thành!");
          } else if (mId > 0) {
            if (_player_goods_count(conn, player_id, mId) < cnt) {
              return err("Không đủ nguyên liệu để hợp thành!");
            }
          }
        }
        const changedRebornGoods = {};
        const changedPropGoods = {};
        for (const [rts, mId, cnt] of mats) {
          if (rts === 1112) {
            const [okG, avG] = spend_currency(conn, player_id, "gold", cnt);
            if (!okG) return err("Không đủ Vàng để hợp thành!");
            if (isDict(avG)) Object.assign(avatar, avG);
          } else if (rts === 1111) {
            const [okD, avD] = spend_currency(conn, player_id, "diamond", cnt);
            if (!okD) return err("Không đủ Kim Cương để hợp thành!");
            if (isDict(avD)) Object.assign(avatar, avD);
          } else if (mId > 0) {
            const cat = (rts === 2701 || (mId >= 27010000 && mId < 27020000)) ? "reborn_goods" : "props";
            const rem = _goods_change(conn, player_id, ctx, mId, -cnt, cat);
            if (Array.isArray(rem)) {
              if (cat === "reborn_goods") changedRebornGoods[mId] = rem.map((r) => ({ ...r, ModelId: mId, GoodsModelId: mId }));
              else changedPropGoods[mId] = rem;
            }
          }
        }
        if (Object.keys(changedRebornGoods).length > 0) {
          avatar.RebornGoodsList = Object.assign(avatar.RebornGoodsList || {}, changedRebornGoods);
        }
        if (Object.keys(changedPropGoods).length > 0) {
          avatar.GoodsInfo = Object.assign(avatar.GoodsInfo || {}, changedPropGoods);
        }
      }
      reward = {
        Goods: [{ ResourceTypeSub: 2701, GoodsModelId: modelId, ModelId: modelId, Num: 1, Count: 1 }],
      };
    } else if (method === "reborngoodsrefine") {
      if (!cfg) {
        return err("Không tìm thấy nguyên liệu chuyển sinh!");
      }
      if (!isUnlim) {
        const owned = _player_goods_count(conn, player_id, modelId);
        if (owned < num) {
          return err("Không đủ nguyên liệu để phân giải!");
        }
        const cat = (modelId >= 27010000 && modelId < 27020000) ? "reborn_goods" : "props";
        const rem = _goods_change(conn, player_id, ctx, modelId, -num, cat);
        if (Array.isArray(rem)) {
          if (cat === "reborn_goods") {
            avatar.RebornGoodsList = Object.assign(avatar.RebornGoodsList || {}, {
              [modelId]: rem.map((r) => ({ ...r, ModelId: modelId, GoodsModelId: modelId })),
            });
          } else {
            avatar.GoodsInfo = Object.assign(avatar.GoodsInfo || {}, { [modelId]: rem });
          }
        }
      }
      const outputStr = String(cfg.output || "1128,0,5").trim();
      const [outRts, outSubId, outBase] = outputStr.split(",").map((v) => _int(v, 0));
      const perUnit = Math.max(1, outBase || 5);
      const totalAmount = Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, Math.floor(perUnit * num)));
      const rts = outRts || 1128;
      reward = rts === 1128
        ? { PlayerAttr: [{ ResourceTypeSub: 1128, Num: totalAmount }] }
        : { Goods: [{ ResourceTypeSub: rts, GoodsModelId: outSubId, ModelId: outSubId, Num: totalAmount, Count: totalAmount }] };
    }

    const grantedAvatar = Object.keys(reward).length > 0 ? grant_reward_list(conn, player_id, [reward], ctx) : {};
    const mergedRebornGoods = {
      ...(isDict(avatar.RebornGoodsList) ? avatar.RebornGoodsList : {}),
      ...(isDict(grantedAvatar?.RebornGoodsList) ? grantedAvatar.RebornGoodsList : {}),
    };
    const mergedGoodsInfo = {
      ...(isDict(avatar.GoodsInfo) ? avatar.GoodsInfo : {}),
      ...(isDict(grantedAvatar?.GoodsInfo) ? grantedAvatar.GoodsInfo : {}),
    };
    Object.assign(avatar, grantedAvatar || {});
    if (Object.keys(mergedRebornGoods).length > 0) avatar.RebornGoodsList = mergedRebornGoods;
    if (Object.keys(mergedGoodsInfo).length > 0) avatar.GoodsInfo = mergedGoodsInfo;
    return ok({
      BaseGetGameResourceList: Object.keys(reward).length > 0 ? [reward] : [],
    }, avatar);
  }

  if (module === "rebornshop" && [
    "getinfo", "refreshtgoodslist", "rebornshopbuygoods", "givereborncoin", "givereborngoods",
  ].includes(method)) {
    const state = _state(conn, player_id, "rebornshop", emptyState);
    const wallet = _state(conn, player_id, "v600_wallet", emptyState);
    const nowSec = Math.floor(Date.now() / 1000);
    let goods = _list(state.RebornShopGoodsData);
    let coin = Math.max(_int(wallet.RebornCoin, 0), _int(state.RebornCoin, 0));
    if (temp_unlimited_config.is_unlimited()) {
      coin = Math.max(coin, temp_unlimited_config.UNLIMITED_CURRENCY);
    }
    const buildShopGoods = () => {
      const guaranteed = [
        { SellResourceTypeSub: 2701, SellGoodsModelId: 27010101, SellNum: 5, BuyNum: 25 }, // Trúc Xanh
        { SellResourceTypeSub: 2701, SellGoodsModelId: 27010102, SellNum: 5, BuyNum: 25 }, // Lôi Diệp
        { SellResourceTypeSub: 2701, SellGoodsModelId: 27010103, SellNum: 5, BuyNum: 25 }, // Thiên Thạch
        { SellResourceTypeSub: 2701, SellGoodsModelId: 27010104, SellNum: 5, BuyNum: 25 }, // Cỏ Ma
      ];
      const rolledRaw = _list(apk_full_parity_engine.roll_reborn_shop_list(8));
      const extras = [];
      for (const r of rolledRaw) {
        const mid = _int(_dict(r).GoodsModelId, 0);
        if (mid <= 0 || guaranteed.some((g) => g.SellGoodsModelId === mid)) continue;
        extras.push({
          SellResourceTypeSub: mid >= 27010000 && mid < 27020000 ? 2701 : _int(_dict(r).ResourceTypeSub, 1605),
          SellGoodsModelId: mid,
          SellNum: Math.max(1, _int(_dict(r).Count ?? _dict(r).SellNum, 2)),
          BuyNum: Math.max(20, _int(_dict(r).Price, 50)),
        });
        if (extras.length >= 4) break;
      }
      const fallbackExtras = [
        { SellResourceTypeSub: 2701, SellGoodsModelId: 27010301, SellNum: 3, BuyNum: 40 }, // Hương Mộc
        { SellResourceTypeSub: 2701, SellGoodsModelId: 27010302, SellNum: 3, BuyNum: 40 }, // Rượu Thuốc
        { SellResourceTypeSub: 2701, SellGoodsModelId: 27010303, SellNum: 3, BuyNum: 40 }, // Cửa Sắc
        { SellResourceTypeSub: 1605, SellGoodsModelId: 16050065, SellNum: 50, BuyNum: 50 }, // Đan Chuyển Sinh
      ];
      while (extras.length < 4) extras.push(fallbackExtras[extras.length]);
      return [...guaranteed, ...extras].map((it, idx) => ({
        Id: idx + 1,
        SellResourceTypeSub: it.SellResourceTypeSub,
        SellGoodsModelId: it.SellGoodsModelId,
        SellNum: it.SellNum,
        BuyResourceTypeSub: 1128,
        BuyGoodsModelId: 0,
        BuyNum: it.BuyNum,
        IsSell: 0,
      }));
    };

    const value = arg(data, 0, {});
    const item = _dict(value);
    let rewardList = [];
    const hasInvalidFallback = goods.some((g) => _int(g?.SellGoodsModelId, 0) === 27010201);
    const rebornCfg = _dict(apk_config_engine._load_items("RebornConfig.json")?.[0]);
    const freeRefreshMax = Math.max(0, _int(rebornCfg.freeRefreshMax, 2));
    const freeRefreshCD = Math.max(1, _int(rebornCfg.freeRefreshCD, 7200));
    const lastFreshDate = _int(state.LastFreshDate, 0);
    const isExpired = lastFreshDate <= nowSec;
    const shouldRejectBuy = method === "rebornshopbuygoods" && isExpired && lastFreshDate > 0 && goods.length > 0;
    const shouldRebuildGoods = method === "refreshtgoodslist" || goods.length === 0 || !goods[0]?.SellGoodsModelId || hasInvalidFallback;

    if (method === "givereborncoin" || method === "givereborngoods") {
      if (process.env.INU_ALLOW_TEST_RPC !== "1") {
        return err("Test RPC không được phép ở môi trường production!");
      }
    }

    const elapsedCycles = isExpired && lastFreshDate > 0
      ? Math.floor((nowSec - lastFreshDate) / freeRefreshCD) + 1
      : 0;
    const unlimited = temp_unlimited_config.is_unlimited();
    let freeCount = unlimited
      ? freeRefreshMax
      : Math.min(freeRefreshMax, Math.max(0, _int(state.FreeCount, freeRefreshMax)) + elapsedCycles);

    if (method === "refreshtgoodslist") {
      const rawPayType = arg(data, 0, null);
      if (![1, 2, 3, "1", "2", "3"].includes(rawPayType)) {
        return err("Kiểu làm mới không hợp lệ");
      }
      if (!isExpired) {
        const payType = Number(rawPayType);
        if (payType === 1) {
          if (freeCount <= 0 && !unlimited) return err("Đã hết lượt làm mới miễn phí");
          if (!unlimited) freeCount -= 1;
        } else if (payType === 2) {
          const refreshRes = String(rebornCfg.refreshUseResource || "1605,16050010,1");
          const [okSpend, spentAv, spendErr] = spend_resource_str(conn, player_id, refreshRes, ctx);
          if (!okSpend) return err(spendErr || "Không đủ Lệnh Làm Mới");
          Object.assign(avatar, spentAv);
        } else {
          const refreshDiamond = Math.max(1, _int(rebornCfg.refreshUseDiamond, 20));
          const [okSpend, spentAv] = spend_currency(conn, player_id, "diamond", refreshDiamond);
          if (!okSpend) return err("Kim Cương không đủ");
          Object.assign(avatar, spentAv);
        }
      }
    }

    state.FreeCount = freeCount;
    if (isExpired || shouldRebuildGoods) {
      goods = buildShopGoods();
      if (isExpired) {
        state.LastFreshDate = elapsedCycles > 0
          ? lastFreshDate + elapsedCycles * freeRefreshCD
          : nowSec + freeRefreshCD;
      }
      if (isExpired && method === "rebornshopbuygoods") {
        state.RebornShopGoodsData = goods;
        _save(conn, player_id, "rebornshop", state);
        if (shouldRejectBuy) {
          return err("Shop Chuyển Sinh đã làm mới, vui lòng tải lại danh sách!");
        }
      }
    }
    if (!shouldRebuildGoods && method === "givereborncoin") {
      const addCoin = Math.max(0, _int(get(item, "Num", isDict(value) ? 1 : value), 1));
      coin = Math.min(Number.MAX_SAFE_INTEGER, coin + addCoin);
    } else if (!shouldRebuildGoods && method === "givereborngoods") {
      const model_id = _int(get(item, "GoodsModelId", 27010101), 27010101);
      const qty = Math.max(1, Math.min(1_000_000, _int(get(item, "Num", 1), 1)));
      const rts = model_id >= 27010000 && model_id < 27020000 ? 2701 : 1605;
      const rw = { Goods: [{ ResourceTypeSub: rts, GoodsModelId: model_id, ModelId: model_id, Num: qty, Count: qty }] };
      Object.assign(avatar, grant_reward_list(conn, player_id, [rw], ctx) || {});
      rewardList = rts === 2701
        ? [{ RebornGoods: [{ ResourceTypeSub: 2701, ModelId: model_id, Num: qty }] }]
        : [rw];
    }
    if (method === "rebornshopbuygoods") {
      const goods_id = _int(get(item, "Id", isDict(value) ? 0 : value), 0);
      const row = goods.find((entry) => _int(_dict(entry).Id) === goods_id);
      if (!isDict(row) || Object.keys(row).length === 0) {
        return err("Không tìm thấy vật phẩm trong Shop Chuyển Sinh!");
      }
      if (_int(row.IsSell, 0) !== 0) {
        return err("Vật phẩm này đã được mua rồi!");
      }
      const price = Math.max(0, _int(row.BuyNum, 25));
      if (!temp_unlimited_config.is_unlimited() && coin < price) {
        return err("Không đủ Linh Tinh Chuyển Sinh!");
      }
      if (!temp_unlimited_config.is_unlimited()) {
        coin = Math.max(0, coin - price);
      }
      row.IsSell = 1;
      const mid = _int(row.SellGoodsModelId, 27010101);
      const rts = _int(row.SellResourceTypeSub, mid >= 27010000 && mid < 27020000 ? 2701 : 1605);
      const qty = Math.max(1, _int(row.SellNum, 1));
      const rw = { Goods: [{ ResourceTypeSub: rts, GoodsModelId: mid, ModelId: mid, Num: qty, Count: qty }] };
      Object.assign(avatar, grant_reward_list(conn, player_id, [rw], ctx) || {});
      rewardList = rts === 2701
        ? [{ RebornGoods: [{ ResourceTypeSub: 2701, ModelId: mid, Num: qty }] }]
        : [rw];
    }
    state.RebornShopGoodsData = goods;
    state.RebornCoin = coin;
    wallet.RebornCoin = coin;
    avatar.RebornCoin = coin;
    _save(conn, player_id, "v600_wallet", wallet);
    _save(conn, player_id, "rebornshop", state);
    return ok({
      RebornShopGoodsData: goods,
      GoodsList: goods,
      RebornCoin: coin,
      FreeCount: state.FreeCount,
      FreeRefreshMax: freeRefreshMax,
      DiamondCount: 0,
      LastRefreshTime: nowSec,
      LastFreshDate: state.LastFreshDate,
      BaseGetGameResourceList: rewardList,
    }, avatar);
  }

  if (key === "slot.mateinfocombat") {
    const slot_id = Math.max(1, _int(arg(data, 0, 1), 1));
    const raw_hero_id = asString(arg(data, 1, "") || "").trim();
    let hero_id = EMPTY_ID;
    let hero_model_id = 0;
    if (raw_hero_id.length > 0 && raw_hero_id !== EMPTY_ID) {
      const row = conn.execute(
        "SELECT hero_model_id FROM player_heroes WHERE id = ? AND player_id = ?",
        [raw_hero_id, player_id],
      ).fetchone();
      if (row != null) {
        hero_id = raw_hero_id;
        hero_model_id = _int(row.hero_model_id ?? row[0], 0);
        splitStackForSingleUse(conn, player_id, "Hero", hero_id, { avatar });
      }
    }

    const mate_state = _dict(_state(conn, player_id, "mate_slots", emptyState));
    if (hero_model_id > 0) {
      for (const [id, entry] of Object.entries(mate_state)) {
        if (isDict(entry) && entry.HeroId === hero_id && id !== String(slot_id)) {
          entry.HeroId = EMPTY_ID;
          entry.HeroModelId = 0;
        }
      }
    }
    mate_state[slot_id] = { SlotId: slot_id, HeroId: hero_id, HeroModelId: hero_model_id };
    _save(conn, player_id, "mate_slots", mate_state);

    const mates = Object.values(mate_state)
      .filter((entry) => isDict(entry) && _int(entry.SlotId) >= 1)
      .sort((left, right) => _int(left.SlotId) - _int(right.SlotId));
    if (typeof ctx.recalc_player_slots === "function") {
      const [slots, fap] = ctx.recalc_player_slots(conn, player_id);
      avatar.SlotInfo = slots;
      avatar.FAP = fap;
    }
    return ok({ MateInfo: mates }, avatar);
  }

  if (module === "slot" && ["gemcombat", "gemonekeycombat", "gemonekeyunload"].includes(method)) {
    const slot_id = _int(arg(data, 0, 1), 1);
    const gems_state = _state(conn, player_id, "gems", () => ({ GemInfo: [] }));
    const gem_list = _list(gems_state.GemInfo);
    const gem_by_id = new Map();
    for (const gem of gem_list) {
      if (isDict(gem) && gem.Id) {
        gem_by_id.set(asString(gem.Id), gem);
      }
    }

    const slot_gems = _state(conn, player_id, "slot_gems", emptyState);
    let current = slot_gems[slot_id];
    if (!Array.isArray(current) || current.length !== 6) {
      const existing = Array.isArray(current) ? current : [];
      current = Array.from({ length: 6 }, (_, idx) => (existing[idx] && isDict(existing[idx]) ? existing[idx] : emptyGem()));
      slot_gems[slot_id] = current;
    }

    let gemsStateDirty = false;
    if (method === "gemcombat") {
      const position = Math.max(1, Math.min(6, _int(arg(data, 1, 1), 1))) - 1;
      const gem_id = asString(arg(data, 2, "") || "").trim();
      if (gem_id.length === 0 || gem_id === EMPTY_ID) {
        current[position] = emptyGem();
      } else if (gem_by_id.has(gem_id)) {
        const spRes = splitStackForSingleUse(conn, player_id, "Gem", gem_id, {
          stateObj: gems_state,
          autoSave: false,
          avatar,
        });
        if (spRes.split) gemsStateDirty = true;
        for (const entries of Object.values(slot_gems)) {
          if (!Array.isArray(entries)) continue;
          for (const [index, gem] of entries.entries()) {
            if (isDict(gem) && asString(get(gem, "Id", null)) === gem_id) {
              entries[index] = emptyGem();
            }
          }
        }
        current[position] = hydrateGemObject(_int(gem_by_id.get(gem_id).ModelId), gem_id, 1);
      } else {
        return err("Không tìm thấy Đá trong kho — hãy tải lại game hoặc mở túi Đá mới");
      }
    } else if (method === "gemonekeyunload") {
      for (let index = 0; index < current.length; index += 1) {
        current[index] = emptyGem();
      }
    } else {
      for (let type = 1; type <= 6; type += 1) {
        const used = new Set();
        for (const entries of Object.values(slot_gems)) {
          if (!Array.isArray(entries)) continue;
          for (const gem of entries) {
            if (isDict(gem) && gem.Id && gem.Id !== EMPTY_ID) {
              used.add(asString(gem.Id));
            }
          }
        }

        const equipped = _dict(current[type - 1]);
        const equipped_model = _int(equipped.ModelId);
        let best_level = equipped.Id === EMPTY_ID ? 0 : ((equipped_model % 100) + 100) % 100;
        let best = null;
        for (const gem of gem_list) {
          if (!isDict(gem)) continue;
          const id = asString(gem.Id || "");
          const model = _int(gem.ModelId);
          const gem_type = ((Math.floor(model / 1000) % 10) + 10) % 10;
          if (id.length === 0 || used.has(id) || gem_type !== type) continue;

          const level = ((model % 100) + 100) % 100;
          if (level > best_level) {
            best_level = level;
            best = hydrateGemObject(model, id, 1);
          }
        }
        if (best !== null) {
          const spRes = splitStackForSingleUse(conn, player_id, "Gem", best.Id, {
            stateObj: gems_state,
            autoSave: false,
            avatar,
          });
          if (spRes.split) gemsStateDirty = true;
          current[type - 1] = best;
        }
      }
    }

    if (gemsStateDirty) {
      _save(conn, player_id, "gems", gems_state);
    }
    _save(conn, player_id, "slot_gems", slot_gems);
    if (typeof ctx.recalc_player_slots === "function") {
      const [slots, fap] = ctx.recalc_player_slots(conn, player_id);
      return ok({ SlotInfo: slots }, { ...avatar, SlotInfo: slots, FAP: fap });
    }
    const slots = ctx.build_slot_info(conn, player_id);
    return ok({ SlotInfo: slots }, { ...avatar, SlotInfo: slots });
  }

  if (module === "slot" && method === "newwraithcombat") {
    const state = _state(conn, player_id, "slot", emptyState);
    const slots = _list(state.Slots);
    const value = arg(data, 0, {});
    const item = _dict(value);
    const slot_id = asString(get(item, "SlotId", get(item, "Id", isDict(value) ? "1" : value)));
    let slot = slots.find((entry) => asString(get(_dict(entry), "Id", null)) === slot_id);
    if (slot == null) {
      slot = { Id: slot_id };
      slots.push(slot);
    }
    slot.WraithInfo = get(item, "WraithInfo", get(item, "ModelId", value));
    state.Slots = slots;
    _save(conn, player_id, "slot", state);
    return ok({ SlotInfo: slot, FormationInfo: slots }, avatar);
  }

  if (module === "treasure" && [
    "givetreasure", "treasurecompose", "treasurelvup", "treasurelvupmax", "treasurestepup", "treasurestepupmax", "equipcompose",
  ].includes(method)) {
    const value = arg(data, 0, {});
    if (
      ["treasurelvup", "treasurelvupmax", "treasurestepup", "treasurestepupmax"].includes(method) &&
      typeof value !== "string" && typeof value !== "number"
    ) {
      return err("ID bảo vật không hợp lệ");
    }
    const item = _dict(value);
    const isTestAllowed = Boolean(process.env.INU_ALLOW_TEST_RPC === "1" || temp_unlimited_config.is_unlimited());
    if (method === "givetreasure") {
      if (!isTestAllowed) {
        return err("Tính năng không khả dụng ở chế độ thường");
      }
      const model_id = _int(get(item, "TreasureModelId", isDict(value) ? 0 : value));
      const granted = _treasure_grant(conn, player_id, model_id);
      return ok({ TreasureInfo: granted.TreasureInfo }, granted);
    }
    if (method === "treasurecompose") {
      if (!isTestAllowed) {
        return err("Vui lòng ghép bảo vật qua mục Mảnh Bảo Vật");
      }
      const granted = _treasure_grant(conn, player_id, _int(item.TreasureModelId));
      return ok({
        ConsumeList: [],
        BaseGetGameResourceList: [],
        TreasureInfo: granted.TreasureInfo,
      }, granted);
    }

    const treasure_id = get(item, "Id", arg(data, 0, ""));
    const columns = _columns(conn, "player_treasures");
    if (method === "equipcompose") {
      return ok({
        Base: { TreasureInfo: _treasure_list(conn, player_id) },
        ConsumeList: [],
      }, avatar);
    }

    const hero_models = ctx.HERO_MODELS ?? HERO_MODELS;
    const equip_models = ctx.EQUIP_MODELS ?? EQUIP_MODELS;
    const build_slot_info = ctx.build_slot_info;
    const models = _dict(apk_config_engine._load_items("TreasureModel.json"));
    foldExpBookStacks(conn, player_id, { avatar });
    const treasure = conn.execute(
      "SELECT * FROM player_treasures WHERE id=? AND player_id=?",
      [treasure_id, player_id],
    ).fetchone();
    if (!treasure) return err("Không tìm thấy bảo vật");

    const model_id = _int(treasure.treasure_model_id);
    if (isExpTreasureModelId(model_id)) {
      return err("Sách/Ngựa EXP chỉ dùng làm nguyên liệu, không thể nâng cấp");
    }
    const model = get(models, String(model_id), {});
    const material_ids = [];
    for (const material of _list(arg(data, 1, []))) {
      if (isDict(material) && material.Id) {
        material_ids.push(asString(material.Id));
      } else if (typeof material === "string" && material.length > 0) {
        material_ids.push(material);
      }
    }
    const consume_material_one = (id) => {
      const cRes = consumeStackedEntity(conn, player_id, "Treasure", id, 1, { avatar });
      return cRes;
    };

    let exp = _int(treasure.exp);
    let level = _int(treasure.lv);
    let step = _int(treasure.step);
    let gold;
    let lvup_consumed_ids = null;
    let lvup_updated_treasures = null;
    let stale_removed = 0;

    if (method === "treasurelvup") {
      const exp_ratio = Number(model.expR || 0.5);
      const model_max_lv = _int(model.maxLV || 100);
      const player = conn.execute("SELECT lv, gold FROM players WHERE player_id=?", [player_id]).fetchone();
      const player_lv = Math.max(1, _int(player?.lv, 1));
      const max_level = Math.min(model_max_lv, player_lv);
      const relations = _list(apk_config_engine._load_items("TreasureLvRelation.json"));
      let target_max_exp = 0;
      for (const relation of relations) {
        if (isDict(relation) && _int(relation.LV) === max_level) {
          target_max_exp = Math.trunc(Number(get(relation, "baseExpTotal", 0)) * exp_ratio);
          break;
        }
      }
      if (target_max_exp <= 0 && relations.length > 0) {
        const lastRel = relations[relations.length - 1];
        if (isDict(lastRel)) {
          target_max_exp = Math.trunc(Number(get(lastRel, "baseExpTotal", 0)) * exp_ratio);
        }
      }

      let gained_exp = 0;
      lvup_consumed_ids = [];
      lvup_updated_treasures = [];
      const matQtyById = new Map();
      for (const id of material_ids) {
        if (id && id !== treasure_id) matQtyById.set(id, (matQtyById.get(id) || 0) + 1);
      }

      // Pass 1 (read-only): compute exact planned EXP and ops so insufficient Gold NEVER destroys materials.
      const plannedOps = [];
      const missing_ids = [];
      let planned_exp = 0;
      for (const [id, reqQty] of matQtyById.entries()) {
        const material = conn.execute(
          "SELECT treasure_model_id, exp, stack_num FROM player_treasures WHERE id=? AND player_id=?",
          [id, player_id],
        ).fetchone();
        if (!material) {
          missing_ids.push(id);
          continue;
        }
        const mat_model_id = _int(material.treasure_model_id);
        const material_model = get(models, String(mat_model_id), {});
        const mat_base = Math.max(1, _int(get(material_model, "baseExp", 1000)));
        const mat_extra = Math.max(0, _int(material.exp));
        const mat_total = mat_base + mat_extra;
        const avail_stack = Math.max(1, _int(material.stack_num, 1));
        const is_stacked_exp = _int(material_model.maxLV || 0) === 0 && mat_extra > 0;
        if (is_stacked_exp && target_max_exp > 0) {
          const need = Math.max(0, target_max_exp - (exp + planned_exp));
          if (need <= 0) continue;
          const used = Math.min(mat_total, need);
          const rem = mat_total - used;
          planned_exp += used;
          if (rem >= mat_base) {
            plannedOps.push({ kind: "partial_exp", id, mat_model_id, new_mat_exp: rem - mat_base, expGain: used });
          } else {
            plannedOps.push({ kind: "consume_one_exp", id, expGain: used });
          }
        } else {
          const takeQty = Math.min(avail_stack, Math.max(1, reqQty));
          planned_exp += mat_total * takeQty;
          plannedOps.push({ kind: "consume_stack", id, reqQty, mat_total });
        }
      }
      for (const id of missing_ids) {
        emitAvatarEntityDelta(avatar, "Treasure", null, { deletedId: id });
      }
      if (missing_ids.length > 0) {
        // the client's stack counts are as old as its ids: resend the folded stacks and EXP books
        const expIds = Object.keys(EXP_TREASURE_BASE_EXP).map(Number);
        const expPlaceholders = expIds.map(() => "?").join(",");
        const stacks = conn.execute(
          `SELECT * FROM player_treasures WHERE player_id=? AND (stack_num > 1 OR treasure_model_id IN (${expPlaceholders}))`,
          [player_id, ...expIds],
        ).fetchall();
        for (const row of stacks) emitAvatarEntityDelta(avatar, "Treasure", serializeTreasureRow(row));
      }
      stale_removed = missing_ids.length;

      if (planned_exp <= 0 && material_ids.length === 0) {
        if (!isTestAllowed) {
          return err("Vui lòng chọn bảo vật nguyên liệu");
        }
        planned_exp = Math.max(1000, _int(get(item, "EXP", get(item, "Num", 1)), 1) * 1000);
      }

      if (level >= max_level) {
        return err("Bảo Vật đã đạt cấp tối đa!");
      }
      const current_gold = _int(player?.gold);
      if (!temp_unlimited_config.is_unlimited() && planned_exp > 0 && current_gold < planned_exp) {
        return err("Không đủ Vàng để cường hóa Bảo Vật!");
      }

      // Pass 2: execute validated material consumption.
      for (const op of plannedOps) {
        if (op.kind === "partial_exp") {
          conn.execute(
            "UPDATE player_treasures SET exp=? WHERE id=? AND player_id=?",
            [op.new_mat_exp, op.id, player_id],
          );
          const updatedMat = {
            Id: op.id,
            TreasureModelId: op.mat_model_id,
            Lv: 0,
            Step: 0,
            EXP: op.new_mat_exp,
            Num: 1,
          };
          lvup_updated_treasures.push(updatedMat);
          mergeAvatarEntity(avatar, "TreasureInfo", updatedMat, "Id");
          gained_exp += op.expGain;
        } else if (op.kind === "consume_one_exp") {
          consumeStackedEntity(conn, player_id, "Treasure", op.id, 1, { avatar });
          lvup_consumed_ids.push(op.id);
          gained_exp += op.expGain;
        } else if (op.kind === "consume_stack") {
          const cRes = consumeStackedEntity(conn, player_id, "Treasure", op.id, op.reqQty, { avatar });
          if (cRes.ok && cRes.consumed > 0) {
            gained_exp += op.mat_total * cRes.consumed;
            if (cRes.depleted) lvup_consumed_ids.push(op.id);
            else if (cRes.updatedObj) lvup_updated_treasures.push(cRes.updatedObj);
          }
        }
      }
      if (gained_exp <= 0 && material_ids.length === 0 && isTestAllowed) {
        gained_exp = planned_exp;
      }
      if (gained_exp > 0) {
        splitStackForSingleUse(conn, player_id, "Treasure", treasure_id, { avatar, emitTarget: false });
      }
      exp += gained_exp;
      for (const relation of relations) {
        if (isDict(relation) && Math.trunc(Number(get(relation, "baseExpTotal", 0)) * exp_ratio) <= exp) {
          level = Math.max(level, Math.min(max_level, _int(relation.LV)));
        }
      }
      if (hasColumns(columns, "exp", "lv", "id", "player_id")) {
        conn.execute(
          "UPDATE player_treasures SET exp=?, lv=? WHERE id=? AND player_id=?",
          [exp, level, treasure_id, player_id],
        );
      }

      gold = temp_unlimited_config.is_unlimited()
        ? Math.max(current_gold, temp_unlimited_config.UNLIMITED_CURRENCY)
        : Math.max(0, current_gold - gained_exp);
      conn.execute("UPDATE players SET gold=? WHERE player_id=?", [gold, player_id]);
    } else if (method === "treasurelvupmax") {
      const old_level = level;
      const exp_ratio = Number(model.expR || 0.5);
      const model_max_lv = _int(model.maxLV || 0);
      const player = conn.execute("SELECT lv, gold FROM players WHERE player_id=?", [player_id]).fetchone();
      const player_lv = Math.max(1, _int(player?.lv, 1));
      let cur_gold = _int(player?.gold);
      const max_level = Math.min(model_max_lv, player_lv);
      const isUnlimited = temp_unlimited_config.is_unlimited();

      if (model_max_lv <= 0 || exp_ratio <= 0) {
        return ok({
          Id: treasure_id, TreasureModelId: model_id, Lv: level, Step: step, EXP: exp,
          LevelsGained: 0, OldLv: old_level, ConsumedTreasureIds: [], Reason: "cannot_lvup",
        }, avatar);
      }
      if (level >= max_level) {
        return ok({
          Id: treasure_id, TreasureModelId: model_id, Lv: level, Step: step, EXP: exp,
          LevelsGained: 0, OldLv: old_level, ConsumedTreasureIds: [], Reason: "max",
        }, avatar);
      }

      const relations = _list(apk_config_engine._load_items("TreasureLvRelation.json"))
        .filter((r) => isDict(r) && _int(r.LV) > 0)
        .sort((a, b) => _int(a.LV) - _int(b.LV));

      let target_max_exp = 0;
      for (const r of relations) {
        if (_int(r.LV) === max_level) {
          target_max_exp = Math.trunc(Number(get(r, "baseExpTotal", 0)) * exp_ratio);
          break;
        }
      }
      if (target_max_exp <= 0 && relations.length > 0) {
        const last = relations[relations.length - 1];
        target_max_exp = Math.trunc(Number(get(last, "baseExpTotal", 0)) * exp_ratio);
      }

      // Protect all equipped treasures in player_slots
      const equipped_ids = new Set();
      for (const srow of conn.execute(
        "SELECT book_id, horse_id FROM player_slots WHERE player_id=?",
        [player_id],
      ).fetchall()) {
        if (srow?.book_id) equipped_ids.add(String(srow.book_id));
        if (srow?.horse_id) equipped_ids.add(String(srow.horse_id));
      }

      const quality_models = _dict(apk_config_engine._load_items("QualityModel.json"));
      const target_type = _int(model.typeID || 0);

      // Collect eligible unequipped fodder of same typeID:
      // Priority 1: EXP treasures (maxLV == 0), higher quality / stacked EXP first
      // Priority 2: Clean Green/Blue treasures (colorLV < 4, lv == 0, step == 0, exp == 0), higher quality first
      const fodder = [];
      for (const tr of conn.execute(
        "SELECT id, treasure_model_id, lv, step, exp, stack_num FROM player_treasures WHERE player_id=? AND id != ?",
        [player_id, treasure_id],
      ).fetchall()) {
        const tid = String(tr.id);
        if (equipped_ids.has(tid)) continue;
        const tr_model_id = _int(tr.treasure_model_id);
        const tm = get(models, String(tr_model_id), null);
        if (!tm || _int(tm.typeID) !== target_type) continue;
        const is_exp = _int(tm.maxLV || 0) === 0;
        const q = _int(tm.quality || 0);
        const color_lv = _int(get(quality_models, String(q), {}).colorLV || 0);
        if (!is_exp) {
          if (color_lv >= 4) continue;
          if (_int(tr.step) !== 0 || _int(tr.lv) !== 0) continue;
        }
        const base_exp = Math.max(1, _int(get(tm, "baseExp", 1000)));
        const extra_exp = Math.max(0, _int(tr.exp));
        const gain = base_exp + extra_exp;
        const stackNum = is_exp ? 1 : normStackNum(tr.stack_num, 1);
        if (gain > 0) {
          fodder.push({ id: tid, model_id: tr_model_id, is_exp, quality: q, base_exp, extra_exp, gain, stackNum });
        }
      }

      fodder.sort((a, b) => {
        if (a.is_exp !== b.is_exp) return a.is_exp ? -1 : 1;
        if (a.quality !== b.quality) return b.quality - a.quality;
        if (a.extra_exp !== b.extra_exp) return b.extra_exp - a.extra_exp;
        return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
      });

      const consumed_qty_by_id = new Map();
      const updated_treasures = [];
      let total_gained = 0;
      let partial_units_used = 0;
      let stop_reason = fodder.length === 0 ? "no_material" : "max";

      for (const f of fodder) {
        const need = target_max_exp > 0 ? Math.max(0, target_max_exp - (exp + total_gained)) : f.gain;
        if (target_max_exp > 0 && need <= 0) {
          break;
        }
        if (f.is_exp && f.extra_exp > 0) {
          // Partial consumption of condensed/stacked EXP treasure so leftover EXP is never lost
          const maxAffordable = isUnlimited ? need : Math.min(need, cur_gold);
          if (!isUnlimited && maxAffordable <= 0) {
            stop_reason = "no_gold";
            break;
          }
          const take = Math.min(f.gain, maxAffordable);
          if (take <= 0) break;
          const rem = f.gain - take;
          total_gained += take;
          if (!isUnlimited) {
            cur_gold = Math.max(0, cur_gold - take);
          }
          if (rem >= f.base_exp) {
            const new_row_exp = rem - f.base_exp;
            conn.execute(
              "UPDATE player_treasures SET exp=? WHERE id=? AND player_id=?",
              [new_row_exp, f.id, player_id],
            );
            const updatedObj = {
              Id: f.id,
              TreasureModelId: f.model_id,
              Lv: 0,
              Step: 0,
              EXP: new_row_exp,
              Num: 1,
            };
            updated_treasures.push(updatedObj);
            mergeAvatarEntity(avatar, "TreasureInfo", updatedObj, "Id");
            partial_units_used += Math.max(1, Math.ceil(take / f.base_exp));
          } else {
            consumed_qty_by_id.set(f.id, 1);
          }
        } else {
          // Stacked normal fodder: take exact units needed (O(1) math, never loops per unit)
          const unitsNeed = target_max_exp > 0 ? Math.max(1, Math.ceil(need / f.gain)) : f.stackNum;
          const unitsAfford = isUnlimited ? f.stackNum : Math.floor(cur_gold / f.gain);
          if (!isUnlimited && unitsAfford <= 0) {
            stop_reason = "no_gold";
            continue;
          }
          const takeUnits = Math.min(f.stackNum, unitsNeed, unitsAfford);
          if (takeUnits <= 0) continue;
          consumed_qty_by_id.set(f.id, (consumed_qty_by_id.get(f.id) || 0) + takeUnits);
          const addExp = f.gain * takeUnits;
          total_gained += addExp;
          partial_units_used += takeUnits;
          if (!isUnlimited) {
            cur_gold = Math.max(0, cur_gold - addExp);
          }
        }
      }

      // In Unlimited Mode, allow reaching max_level seamlessly even if bag has no fodder left
      if (isUnlimited && target_max_exp > exp + total_gained) {
        total_gained = Math.max(total_gained, target_max_exp - exp);
      }

      if (total_gained <= 0 && consumed_qty_by_id.size === 0 && updated_treasures.length === 0) {
        return ok({
          Id: treasure_id, TreasureModelId: model_id, Lv: level, Step: step, EXP: exp, Num: normStackNum(treasure.stack_num, 1),
          LevelsGained: 0, OldLv: old_level, ConsumedTreasureIds: [], UpdatedTreasures: [], Reason: stop_reason,
        }, avatar);
      }

      const cBatch = consumeStackedEntityBatch(conn, player_id, "Treasure", consumed_qty_by_id, { avatar });
      for (const uo of cBatch.updatedObjs) updated_treasures.push(uo);
      splitStackForSingleUse(conn, player_id, "Treasure", treasure_id, { avatar, emitTarget: false });

      exp += total_gained;
      for (const relation of relations) {
        if (Math.trunc(Number(get(relation, "baseExpTotal", 0)) * exp_ratio) <= exp) {
          level = Math.max(level, Math.min(max_level, _int(relation.LV)));
        }
      }

      if (hasColumns(columns, "exp", "lv", "id", "player_id")) {
        conn.execute(
          "UPDATE player_treasures SET exp=?, lv=? WHERE id=? AND player_id=?",
          [exp, level, treasure_id, player_id],
        );
      }

      gold = isUnlimited
        ? Math.max(cur_gold, temp_unlimited_config.UNLIMITED_CURRENCY)
        : cur_gold;
      conn.execute("UPDATE players SET gold=? WHERE player_id=?", [gold, player_id]);

      const targetObj = { Id: treasure_id, TreasureModelId: model_id, Lv: level, Step: step, EXP: exp, Num: 1 };
      mergeAvatarEntity(avatar, "TreasureInfo", targetObj, "Id");

      const [slots, fap] = apk_story_fap_engine.recalc_player_slots_apk(
        conn, player_id, hero_models, equip_models, build_slot_info,
        { onlyChanged: true, targetTreasureId: treasure_id },
      );
      avatar.Gold = gold;
      avatar.SlotInfo = slots;
      avatar.FAP = fap;
      return ok({
        Id: treasure_id,
        TreasureModelId: model_id,
        Lv: level,
        Step: step,
        EXP: exp,
        Num: 1,
        LevelsGained: Math.max(0, level - old_level),
        OldLv: old_level,
        ConsumedTreasureIds: cBatch.depletedIds,
        UpdatedTreasures: updated_treasures,
        ConsumedCount: partial_units_used,
        ExpGained: total_gained,
      }, avatar);
    } else if (method === "treasurestepupmax") {
      const use_dup_card = Boolean(_int(arg(data, 1, 0)));
      const max_step = _int(model.maxStep || 0);
      const old_step = step;
      const value_level = _int(model.valueLv || 1);
      const relations = _dict(apk_config_engine._load_items("TreasureStepRelation.json"));

      const player = conn.execute("SELECT gold FROM players WHERE player_id=?", [player_id]).fetchone();
      let cur_gold = _int(player?.gold);

      // Protect equipped treasures from ever being consumed
      const equipped_ids = new Set();
      for (const srow of conn.execute(
        "SELECT book_id, horse_id FROM player_slots WHERE player_id=?",
        [player_id],
      ).fetchall()) {
        if (srow?.book_id) equipped_ids.add(String(srow.book_id));
        if (srow?.horse_id) equipped_ids.add(String(srow.horse_id));
      }

      // Pool of clean unequipped duplicate treasures (stack-aware)
      const dup_pool = [];
      let total_dup_avail = 0;
      if (use_dup_card) {
        for (const tr of conn.execute(
          "SELECT id, lv, step, exp, stack_num FROM player_treasures WHERE player_id=? AND treasure_model_id=? AND id != ? ORDER BY lv ASC, step ASC, exp ASC, id ASC",
          [player_id, model_id, treasure_id],
        ).fetchall()) {
          const tid = String(tr.id);
          if (!equipped_ids.has(tid) && _int(tr.step) === 0 && _int(tr.lv) === 0 && _int(tr.exp) === 0) {
            const cnt = normStackNum(tr.stack_num, 1);
            dup_pool.push({ id: tid, rem: cnt });
            total_dup_avail += cnt;
          }
        }
      }

      // Map of available prop counts in player_goods (e.g., Tinh Hoa Stone 16050020)
      const prop_counts = new Map();
      for (const gr of conn.execute(
        "SELECT goods_model_id, SUM(num) AS total_num FROM player_goods WHERE player_id=? AND category='props' GROUP BY goods_model_id",
        [player_id],
      ).fetchall()) {
        prop_counts.set(_int(gr.goods_model_id), _int(gr.total_num));
      }

      let dup_cursor = 0;
      const consumed_treasure_qty = new Map();
      const spent_props = new Map();
      let steps_done = 0;
      let stop_reason = "max";
      let need_lv = 0;

      while (max_step > 0 && step < max_step) {
        const relation = get(relations, String(value_level * 1000 + step), null);
        if (!relation) {
          stop_reason = "max";
          break;
        }
        const req_lv = _int(relation.needLv ?? relation.needLV ?? 0);
        if (level < req_lv) {
          stop_reason = "need_lv";
          need_lv = req_lv;
          break;
        }

        let step_gold = 0;
        const req_props = new Map();
        for (const part of asString(relation.upUseExtraStr || "").split("||")) {
          const fields = part.split(",").map((field) => field.trim());
          if (fields.length >= 3 && fields[0] === "1112") {
            step_gold += Math.max(0, _int(fields[2]));
          } else if (fields.length >= 3 && fields[0] === "1605") {
            const mid = _int(fields[1]);
            const amt = Math.max(0, _int(fields[2]));
            if (mid > 0 && amt > 0) {
              req_props.set(mid, Math.min(Number.MAX_SAFE_INTEGER, (req_props.get(mid) || 0) + amt));
            }
          }
        }

        if (cur_gold < step_gold && !temp_unlimited_config.is_unlimited()) {
          stop_reason = "no_gold";
          break;
        }

        if (!use_dup_card) {
          for (const part of asString(relation.upUseBaseSubStr || "").split("||")) {
            const fields = part.split(",").map((field) => field.trim());
            if (fields.length >= 3) {
              const mid = _int(fields[1]);
              const amt = Math.max(0, _int(fields[2]));
              if (mid > 0 && amt > 0) {
                req_props.set(mid, Math.min(Number.MAX_SAFE_INTEGER, (req_props.get(mid) || 0) + amt));
              }
            }
          }
        }
        const isUnlimited = temp_unlimited_config.is_unlimited();
        if (!isUnlimited && [...req_props].some(([mid, amt]) => (prop_counts.get(mid) || 0) < amt)) {
          stop_reason = "no_material";
          break;
        }

        if (use_dup_card) {
          const req_cards = Math.max(0, _int(relation.upUseBaseCardNum || 0));
          if (total_dup_avail < req_cards) {
            stop_reason = "no_material";
            break;
          }
          let need = req_cards;
          while (need > 0 && dup_cursor < dup_pool.length) {
            const slot = dup_pool[dup_cursor];
            if (slot.rem <= 0) {
              dup_cursor += 1;
              continue;
            }
            const take = Math.min(slot.rem, need);
            slot.rem -= take;
            need -= take;
            consumed_treasure_qty.set(slot.id, (consumed_treasure_qty.get(slot.id) || 0) + take);
            if (slot.rem <= 0) dup_cursor += 1;
          }
          total_dup_avail -= req_cards;
        }
        for (const [mid, amt] of req_props.entries()) {
          if (!isUnlimited) {
            prop_counts.set(mid, prop_counts.get(mid) - amt);
          }
          spent_props.set(mid, Math.min(Number.MAX_SAFE_INTEGER, (spent_props.get(mid) || 0) + amt));
        }

        if (!temp_unlimited_config.is_unlimited()) {
          cur_gold = Math.max(0, cur_gold - step_gold);
        }
        step += 1;
        steps_done += 1;
      }

      if (steps_done <= 0) {
        return ok({
          Id: treasure_id,
          TreasureModelId: model_id,
          Lv: level,
          Step: step,
          EXP: exp,
          Num: normStackNum(treasure.stack_num, 1),
          StepsDone: 0,
          OldStep: old_step,
          Reason: stop_reason,
          NeedLv: need_lv,
          ConsumedTreasureIds: [],
        }, avatar);
      }

      const cBatch = consumeStackedEntityBatch(conn, player_id, "Treasure", consumed_treasure_qty, { avatar });
      splitStackForSingleUse(conn, player_id, "Treasure", treasure_id, { avatar, emitTarget: false });

      gold = temp_unlimited_config.is_unlimited()
        ? Math.max(cur_gold, temp_unlimited_config.UNLIMITED_CURRENCY)
        : cur_gold;
      conn.execute("UPDATE players SET gold=? WHERE player_id=?", [gold, player_id]);

      if (spent_props.size > 0 && typeof ctx?.upsert_player_goods === "function") {
        const goods_avatar = {};
        for (const [mid, amt] of spent_props.entries()) {
          const delta = temp_unlimited_config.is_unlimited() ? 0 : -amt;
          goods_avatar[mid] = ctx.upsert_player_goods(conn, player_id, "props", mid, delta);
        }
        avatar.GoodsInfo = goods_avatar;
      }

      if (hasColumns(columns, "step", "id", "player_id")) {
        conn.execute(
          "UPDATE player_treasures SET step=? WHERE id=? AND player_id=?",
          [step, treasure_id, player_id],
        );
      }

      const targetObj = { Id: treasure_id, TreasureModelId: model_id, Lv: level, Step: step, EXP: exp, Num: 1 };
      mergeAvatarEntity(avatar, "TreasureInfo", targetObj, "Id");

      const [slots, fap] = apk_story_fap_engine.recalc_player_slots_apk(
        conn, player_id, hero_models, equip_models, build_slot_info,
        { onlyChanged: true, targetTreasureId: treasure_id },
      );
      avatar.Gold = gold;
      avatar.SlotInfo = slots;
      avatar.FAP = fap;
      return ok({
        Id: treasure_id,
        TreasureModelId: model_id,
        Lv: level,
        Step: step,
        EXP: exp,
        Num: 1,
        StepsDone: steps_done,
        OldStep: old_step,
        ConsumedTreasureIds: cBatch.depletedIds,
      }, avatar);
    } else {
      const max_step_single = _int(model.maxStep || 0);
      if (max_step_single > 0 && step >= max_step_single) {
        return err("Bảo vật đã đạt bậc tiến cấp tối đa!");
      }
      const value_level = _int(model.valueLv || 1);
      const relations = _dict(apk_config_engine._load_items("TreasureStepRelation.json"));
      const relation = get(relations, String(value_level * 1000 + step), null);
      if (!relation) {
        return err("Bảo vật đã đạt bậc tiến cấp tối đa!");
      }
      const req_lv_single = _int(relation.needLv ?? relation.needLV ?? 0);
      if (level < req_lv_single) {
        return err(`Cần cường hóa Bảo Vật đạt cấp ${req_lv_single} trước khi tiến bậc!`);
      }
      let cost_gold = 0;
      const req_props_single = new Map();
      for (const part of asString(relation.upUseExtraStr || "").split("||")) {
        const fields = part.split(",").map((field) => field.trim());
        if (fields.length >= 3) {
          const amt = Math.max(0, _int(fields[2]));
          if (amt <= 0) continue;
          if (fields[0] === "1112") cost_gold += amt;
          else if (fields[0] === "1605") {
            const pmid = _int(fields[1]);
            if (pmid > 0) req_props_single.set(pmid, (req_props_single.get(pmid) || 0) + amt);
          }
        }
      }
      const player = conn.execute("SELECT gold FROM players WHERE player_id=?", [player_id]).fetchone();
      const cur_gold_tstep = _int(player?.gold);
      const isUnlimStep = temp_unlimited_config.is_unlimited();
      if (!isUnlimStep && cur_gold_tstep < cost_gold) {
        return err("Không đủ Vàng để tiến bậc Bảo Vật!");
      }
      const validated_material_ids = [];
      if (!isUnlimStep) {
        // Quy ước client (TreasureExtraLayer): tham số thứ 3 = 1 → dùng THẺ cùng tên thay thế;
        // = 0 → dùng Đá Tinh Hoa (nguyên liệu chính). Trước đây server hiểu ngược nên chọn đá lại đòi thẻ.
        const useCards = arg(data, 2, false) === true || _int(arg(data, 2, 0)) === 1;
        if (!useCards) {
          for (const part of asString(relation.upUseBaseSubStr || "").split("||")) {
            const fields = part.split(",").map((field) => field.trim());
            if (fields.length >= 3 && fields[0] === "1605") {
              const pmid = _int(fields[1]);
              const amt = Math.max(0, _int(fields[2]));
              if (pmid > 0 && amt > 0) req_props_single.set(pmid, (req_props_single.get(pmid) || 0) + amt);
            }
          }
        } else {
          const needCards = _int(relation.upUseBaseCardNum, 0);
          const equippedIds = new Set();
          for (const slot of conn.execute("SELECT book_id, horse_id FROM player_slots WHERE player_id=?", [player_id]).fetchall()) {
            equippedIds.add(asString(slot.book_id ?? slot[0] ?? ""));
            equippedIds.add(asString(slot.horse_id ?? slot[1] ?? ""));
          }
          for (const id of material_ids) {
            if (!id || id === treasure_id || equippedIds.has(asString(id))) continue;
            const row = conn.execute(
              "SELECT id, treasure_model_id, lv, step FROM player_treasures WHERE id=? AND player_id=?",
              [id, player_id],
            ).fetchone();
            if (row && _int(row.treasure_model_id ?? row[1]) === model_id
              && _int(row.lv ?? row[2], -1) === 0 && _int(row.step ?? row[3], -1) === 0) {
              validated_material_ids.push(id);
            }
          }
          if (validated_material_ids.length < needCards) {
            return err("Không đủ nguyên liệu để tiến bậc Bảo Vật!");
          }
        }
      }
      if (!isUnlimStep && req_props_single.size > 0) {
        for (const [pmid, needQty] of req_props_single.entries()) {
          const gr = conn.execute(
            "SELECT COALESCE(SUM(num), 0) AS total_num FROM player_goods WHERE player_id=? AND category='props' AND goods_model_id=?",
            [player_id, pmid],
          ).fetchone();
          if (_int(gr?.total_num, 0) < needQty) {
            return err("Không đủ nguyên liệu để tiến bậc Bảo Vật!");
          }
        }
      }
      for (const id of isUnlimStep ? material_ids : validated_material_ids) {
        if (id && id !== treasure_id) consume_material_one(id);
      }
      splitStackForSingleUse(conn, player_id, "Treasure", treasure_id, { avatar, emitTarget: false });

      if (!isUnlimStep && req_props_single.size > 0 && typeof ctx?.upsert_player_goods === "function") {
        const gAv = {};
        for (const [pmid, needQty] of req_props_single.entries()) {
          gAv[pmid] = ctx.upsert_player_goods(conn, player_id, "props", pmid, -needQty);
        }
        avatar.GoodsInfo = { ...(avatar.GoodsInfo || {}), ...gAv };
      }

      gold = isUnlimStep
        ? Math.max(cur_gold_tstep, temp_unlimited_config.UNLIMITED_CURRENCY)
        : Math.max(0, cur_gold_tstep - cost_gold);
      conn.execute("UPDATE players SET gold=? WHERE player_id=?", [gold, player_id]);

      step += 1;
      if (hasColumns(columns, "step", "id", "player_id")) {
        conn.execute(
          "UPDATE player_treasures SET step=? WHERE id=? AND player_id=?",
          [step, treasure_id, player_id],
        );
      }
    }

    const [slots, fap] = apk_story_fap_engine.recalc_player_slots_apk(
      conn, player_id, hero_models, equip_models, build_slot_info,
      { onlyChanged: true, targetTreasureId: treasure_id },
    );
    avatar.Gold = gold;
    avatar.SlotInfo = slots;
    avatar.FAP = fap;
    const retVal = { Id: treasure_id, TreasureModelId: model_id, Lv: level, Step: step, EXP: exp, Num: 1 };
    mergeAvatarEntity(avatar, "TreasureInfo", retVal, "Id");
    if (lvup_consumed_ids !== null) retVal.ConsumedTreasureIds = lvup_consumed_ids;
    if (lvup_updated_treasures !== null && lvup_updated_treasures.length > 0) {
      retVal.UpdatedTreasures = lvup_updated_treasures;
    }
    if (stale_removed > 0) retVal.StaleRemoved = stale_removed;
    return ok(retVal, avatar);
  }

  if (key === "treasuredebris.givetreasuredebris") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") return err("Test RPC không được phép ở môi trường production!");
    const item = _selected_item(data);
    const model_id = _int(get(item, "GoodsModelId", arg(data, 0, 15040101)));
    const count = Math.max(1, _int(get(item, "Num", 1), 1));
    const debris = bot_players_engine.grant_treasure_debris(conn, player_id, model_id, count);
    const debris_map = bot_players_engine.get_treasure_debris_avatar_map(conn, player_id, [model_id]);
    return ok({ TreasureDebrisInfo: debris }, { TreasureDebrisInfo: debris_map });
  }

  if (key === "treasuredebris.treasuredebriscompose") {
    const item = _selected_item(data);
    const model_id = _int(get(item, "TreasureModelId", get(item, "GoodsModelId", arg(data, 0, 0))));
    const debris_id = _int(get(item, "DebrisModelId", model_id));
    const shards = bot_players_engine.resolve_treasure_debris_shards(model_id)
      .map((shard) => _int(get(_dict(shard), "ID", shard)))
      .filter((id) => id > 0);

    const owned = new Map();
    for (const shard of bot_players_engine.get_treasure_debris_list(conn, player_id)) {
      const id = _int(get(shard, "TreasureDebrisModelId", get(shard, "GoodsModelId", 0)));
      owned.set(id, _int(shard.Num));
    }
    if (shards.length > 0 && shards.every((id) => (owned.get(id) ?? 0) >= 1)) {
      bot_players_engine.get_treasure_debris_list(conn, player_id);
      for (const id of shards) bot_players_engine.grant_treasure_debris(conn, player_id, id, -1);

      const granted = _treasure_grant(conn, player_id, model_id);
      granted.TreasureDebrisInfo = bot_players_engine.get_treasure_debris_avatar_map(
        conn, player_id, shards,
      );
      const grantedTreasures = (granted.TreasureInfo || []).filter((t) => Number(t?.Num) > 0);
      return ok({
        IsTreasureDebrisNotEnough: 1,
        BaseGetGameResourceList: [{ Treasure: grantedTreasures }],
        TreasureInfo: granted.TreasureInfo,
      }, granted);
    }
    return ok({ IsTreasureDebrisNotEnough: 0, TreasureInfo: [] }, avatar);
  }

  if (key === "treasureloot.treasuredebristargetlist") {
    const treasure_id = _int(arg(data, 0, 0));
    const debris_id = _int(arg(data, 1, 0));
    const targets = bot_players_engine.get_treasure_loot_targets(conn, player_id, treasure_id, debris_id);
    return ok({ TreasureLootTeamInfo: targets });
  }

  if (module === "treasureloot" && ["treasureloot", "treasurelootforcount"].includes(method)) {
    const target_id = asString(arg(data, 0, ""));
    const treasure_id = _int(arg(data, 1, 0));
    const debris_id = _int(arg(data, 2, 0));
    const by_count = method === "treasurelootforcount";
    const count = by_count ? Math.max(1, _int(arg(data, 3, 5), 5)) : 1;
    const [value, updated_avatar] = bot_players_engine.perform_treasure_loot(
      conn, player_id, target_id, treasure_id, debris_id, ctx, count, by_count ? "count" : "single",
    );
    if (value && value.__error) {
      return err(value.__error);
    }
    return ok(value, updated_avatar);
  }

  if (key === "treasureloot.treasurelootforonekey") {
    const treasure_id = _int(arg(data, 0, 0));
    const [value, updated_avatar] = bot_players_engine.perform_treasure_loot(
      conn, player_id, "", treasure_id, 0, ctx, 3, "onekey",
    );
    if (value && value.__error) {
      return err(value.__error);
    }
    return ok(value, updated_avatar);
  }

  if ([
    "treasurelootprotect.gettreasurelootprotectinfo",
    "treasurelootprotect.treasurelootprotect",
  ].includes(key)) {
    const state = _state(conn, player_id, "treasurelootprotect", emptyState);
    if (key.endsWith("treasurelootprotect")) {
      const cfg = Object.values(apk_config_engine._load_items("TreasureLootConfig.json") || {})[0] || {};
      let avatar = {};
      if (!temp_unlimited_config.is_unlimited()) {
        const [paidResource, resourceAvatar] = spend_resource_str(
          conn, player_id, String(cfg.protectUseResource || "1605,16050004,1"), ctx
        );
        if (paidResource) {
          avatar = resourceAvatar;
        } else {
          const [paidDiamond, diamondAvatar] = spend_currency(
            conn, player_id, "diamond", Number(cfg.protectUseDiamond) || 20
          );
          if (!paidDiamond) return err("Không đủ vật phẩm hoặc Kim Cương để bật miễn chiến");
          avatar = diamondAvatar;
        }
      }
      state.EndTime = Math.max(nowTs(), _int(state.EndTime)) + (Number(cfg.perProtectTime) || 7200);
      _save(conn, player_id, "treasurelootprotect", state);
      return ok({ EndTime: _int(state.EndTime) }, avatar);
    }
    return ok({ EndTime: _int(state.EndTime) });
  }

  if (module === "warfarespirit" && ["addspirittest", "spiritlvup", "spiritlvupmax", "spiritsell"].includes(method)) {
    if (method === "addspirittest" && process.env.INU_ALLOW_TEST_RPC !== "1") return err("Test RPC không được phép ở môi trường production!");
    const state = _state(conn, player_id, "warfarespirit", emptyState);
    let spirits = _list(state.Items).map((entry) =>
      hydrateWarfarespiritObject(entry?.ModelId ?? entry?.WarfarespiritModelId, entry, entry?.Id || nextNumericEntityId("8")),
    );
    const value = arg(data, 0, {});
    const item = _dict(value);
    const raw_id = typeof value === "string" && value.length > 0 ? value : get(item, "Id", nextNumericEntityId("8"));
    const spirit_id = asString(raw_id);
    let spirit = spirits.find((entry) => asString(entry.Id) === spirit_id);

    let wsModels = {};
    let wsLvRelRaw = [];
    try { wsModels = apk_config_engine._load_items("WarfarespiritModel.json") || {}; } catch {}
    try { wsLvRelRaw = apk_config_engine._load_items("WarfarespiritLvRelation.json") || []; } catch {}
    const getColorLvTable = (colorLv) => {
      if (Array.isArray(wsLvRelRaw)) {
        return wsLvRelRaw.find((tbl) => _int(tbl?.["0"]?.colorLV ?? tbl?.[0]?.colorLV, 0) === colorLv)
          || wsLvRelRaw[Math.max(0, colorLv - 1)]
          || null;
      }
      return wsLvRelRaw[String(colorLv)] || wsLvRelRaw[colorLv] || null;
    };

    if (method === "addspirittest") {
      const mid = _int(typeof value === "number" ? value : get(item, "WarfarespiritModelId", get(item, "ModelId", 25020101)), 25020101);
      const cnt = Math.max(1, _int(arg(data, 1, 1), 1));
      state.Items = spirits;
      _save(conn, player_id, "warfarespirit", state);
      const granted = grantStackedEntity(conn, player_id, "WarfareSpirit", mid, cnt, { avatar });
      const fresh = _state(conn, player_id, "warfarespirit", emptyState);
      spirits = _list(fresh.Items);
      spirit = granted.item || spirits[spirits.length - 1];
    } else if (method === "spiritlvup") {
      if (spirit == null) {
        return err("Không tìm thấy Linh Châu cần nâng cấp");
      }
      const wfState = _state(conn, player_id, "v600_warfare", emptyState);
      const equippedIds = new Set();
      if (wfState && isDict(wfState.SlotSpirits)) {
        for (const arr of Object.values(wfState.SlotSpirits)) {
          if (!Array.isArray(arr)) continue;
          for (const sid of arr) {
            if (sid && String(sid) !== EMPTY_ID) equippedIds.add(String(sid));
          }
        }
      }

      state.Items = spirits;
      const rawFodder = arg(data, 1, []);
      const fodderList = Array.isArray(rawFodder) ? rawFodder.map((x) => asString(x)).filter(Boolean) : [];
      const fodderQtyById = new Map();
      for (const fid of fodderList) {
        if (!fid || fid === spirit_id || equippedIds.has(fid)) continue;
        fodderQtyById.set(fid, (fodderQtyById.get(fid) || 0) + 1);
      }
      let gainedExp = 0;
      for (const [fid, qty] of fodderQtyById.entries()) {
        const cRes = consumeStackedEntity(conn, player_id, "WarfareSpirit", fid, qty, {
          stateObj: state,
          autoSave: false,
          avatar,
        });
        if (cRes.ok && cRes.consumed > 0 && cRes.item) {
          const fMid = _int(cRes.item.ModelId ?? cRes.item.WarfarespiritModelId, 0);
          const fCfg = wsModels[String(fMid)] || wsModels[fMid] || {};
          const baseExp = Math.max(1, _int(fCfg.EXP, 200));
          const curFodderExp = Math.max(0, _int(cRes.item.Exp ?? cRes.item.EXP, 0));
          gainedExp += Math.max(curFodderExp, baseExp) * cRes.consumed;
        }
      }
      spirits = state.Items;

      if (gainedExp > 0) {
        splitStackForSingleUse(conn, player_id, "WarfareSpirit", spirit_id, {
          stateObj: state,
          autoSave: false,
          avatar,
          emitTarget: false,
        });
      }

      const sMid = _int(spirit.ModelId ?? spirit.WarfarespiritModelId, 25020101);
      const sCfg = wsModels[String(sMid)] || wsModels[sMid] || {};
      const colorLv = Math.max(1, _int(sCfg.colorLV, 1));
      const lvTbl = getColorLvTable(colorLv);

      let curExp = Math.max(0, _int(spirit.Exp ?? spirit.EXP, 0));
      let curLv = Math.max(0, _int(spirit.Lv, 0));
      if (lvTbl) {
        const lvRows = Object.values(lvTbl)
          .filter((r) => isDict(r))
          .sort((a, b) => _int(a.LV, 0) - _int(b.LV, 0));
        const maxRow = lvRows[lvRows.length - 1];
        const curLvRow = lvTbl[String(curLv)] || lvTbl[curLv];
        if (curLvRow && curExp < _int(curLvRow.EXPTotal, 0)) {
          curExp = _int(curLvRow.EXPTotal, 0);
        }
        let nextExp = curExp + gainedExp;
        if (maxRow && _int(maxRow.EXPTotal, 0) > 0) {
          nextExp = Math.min(nextExp, _int(maxRow.EXPTotal, 0));
        }
        let nextLv = curLv;
        for (const r of lvRows) {
          if (nextExp >= _int(r.EXPTotal, 0)) {
            nextLv = Math.max(nextLv, _int(r.LV, 0));
          }
        }
        spirit.Lv = nextLv;
        spirit.Exp = nextExp;
        spirit.EXP = nextExp;
      } else {
        spirit.Lv = curLv + (gainedExp > 0 ? 1 : 0);
        spirit.Exp = curExp + gainedExp;
        spirit.EXP = spirit.Exp;
      }
      spirit.ModelId = sMid;
      spirit.WarfarespiritModelId = sMid;
      if (gainedExp > 0) spirit.Num = 1;
      mergeAvatarEntity(avatar, "WarfarespiritInfo", spirit, "Id");

      state.Items = spirits;
      _save(conn, player_id, "warfarespirit", state);
      if (equippedIds.has(spirit_id) && typeof ctx.recalc_player_slots === "function") {
        const [slots, fap] = ctx.recalc_player_slots(conn, player_id, { onlyChanged: true });
        avatar.SlotInfo = slots;
        avatar.FAP = fap;
      }
      return ok(
        {
          Id: spirit.Id,
          ModelId: sMid,
          WarfarespiritModelId: sMid,
          Lv: spirit.Lv,
          Exp: spirit.Exp,
          EXP: spirit.EXP,
          Num: normStackNum(spirit.Num, 1),
          WarfarespiritInfo: spirits,
        },
        avatar,
      );
    } else if (method === "spiritlvupmax") {
      if (spirit == null) {
        return err("Không tìm thấy Linh Châu cần nâng cấp");
      }
      const wfState = _state(conn, player_id, "v600_warfare", emptyState);
      const equippedIds = new Set();
      if (wfState && isDict(wfState.SlotSpirits)) {
        for (const arr of Object.values(wfState.SlotSpirits)) {
          if (!Array.isArray(arr)) continue;
          for (const sid of arr) {
            if (sid && String(sid) !== EMPTY_ID) equippedIds.add(String(sid));
          }
        }
      }

      const sMid = _int(spirit.ModelId ?? spirit.WarfarespiritModelId, 25020101);
      const sCfg = wsModels[String(sMid)] || wsModels[sMid] || {};
      const colorLv = Math.max(1, _int(sCfg.colorLV, 1));
      const lvTbl = getColorLvTable(colorLv);
      const lvRows = lvTbl
        ? Object.values(lvTbl).filter((r) => isDict(r)).sort((a, b) => _int(a.LV, 0) - _int(b.LV, 0))
        : [];
      const maxRow = lvRows[lvRows.length - 1] || null;
      const maxLv = maxRow ? _int(maxRow.LV, 10) : 10;
      const maxExp = maxRow ? _int(maxRow.EXPTotal, 999999999) : 999999999;

      let curExp = Math.max(0, _int(spirit.Exp ?? spirit.EXP, 0));
      let curLv = Math.max(0, _int(spirit.Lv, 0));
      const curLvRow = lvTbl ? (lvTbl[String(curLv)] || lvTbl[curLv]) : null;
      if (curLvRow && curExp < _int(curLvRow.EXPTotal, 0)) {
        curExp = _int(curLvRow.EXPTotal, 0);
      }
      if (curLv >= maxLv) {
        return err("Linh Châu đã đạt cấp tối đa!");
      }

      state.Items = spirits;
      let depletedIds = [];
      if (temp_unlimited_config.is_unlimited()) {
        curLv = maxLv;
        curExp = Math.max(curExp, maxExp);
      } else {
        const fodderCandidates = spirits
          .filter((e) => e && asString(e.Id) !== spirit_id && !equippedIds.has(asString(e.Id)))
          .map((e) => {
            const fMid = _int(e.ModelId ?? e.WarfarespiritModelId, 0);
            const fCfg = wsModels[String(fMid)] || wsModels[fMid] || {};
            const baseExp = Math.max(1, _int(fCfg.EXP, 200));
            const fExp = Math.max(0, _int(e.Exp ?? e.EXP, 0));
            return {
              id: asString(e.Id),
              isExpType: _int(fCfg.typeID, 0) === 16 ? 1 : 0,
              colorLV: _int(fCfg.colorLV, 1),
              gain: Math.max(fExp, baseExp),
              stackNum: normStackNum(e.Num, 1),
            };
          })
          .sort((a, b) => (b.isExpType - a.isExpType) || (a.colorLV - b.colorLV) || (a.gain - b.gain));

        const consumeQtyById = new Map();
        let gainedExp = 0;
        for (const f of fodderCandidates) {
          const needExp = maxExp - (curExp + gainedExp);
          if (needExp <= 0) break;
          const unitsNeed = Math.max(1, Math.ceil(needExp / f.gain));
          const takeUnits = Math.min(f.stackNum, unitsNeed);
          consumeQtyById.set(f.id, takeUnits);
          gainedExp += f.gain * takeUnits;
        }
        if (consumeQtyById.size === 0) {
          return err("Không có Linh Châu dư để nâng cấp");
        }
        const cBatch = consumeStackedEntityBatch(conn, player_id, "WarfareSpirit", consumeQtyById, {
          stateObj: state,
          autoSave: false,
          avatar,
        });
        depletedIds = cBatch.depletedIds;
        spirits = state.Items;
        curExp = Math.min(maxExp, curExp + gainedExp);
        for (const r of lvRows) {
          if (curExp >= _int(r.EXPTotal, 0)) {
            curLv = Math.max(curLv, _int(r.LV, 0));
          }
        }
      }

      splitStackForSingleUse(conn, player_id, "WarfareSpirit", spirit_id, {
        stateObj: state,
        autoSave: false,
        avatar,
        emitTarget: false,
      });
      spirit.Lv = curLv;
      spirit.Exp = curExp;
      spirit.EXP = curExp;
      spirit.ModelId = sMid;
      spirit.WarfarespiritModelId = sMid;
      spirit.Num = 1;
      mergeAvatarEntity(avatar, "WarfarespiritInfo", spirit, "Id");

      state.Items = spirits;
      _save(conn, player_id, "warfarespirit", state);
      if (equippedIds.has(spirit_id) && typeof ctx.recalc_player_slots === "function") {
        const [slots, fap] = ctx.recalc_player_slots(conn, player_id, { onlyChanged: true });
        avatar.SlotInfo = slots;
        avatar.FAP = fap;
      }
      return ok(
        {
          Id: spirit.Id,
          ModelId: sMid,
          WarfarespiritModelId: sMid,
          Lv: spirit.Lv,
          Exp: spirit.Exp,
          EXP: spirit.EXP,
          Num: 1,
          ConsumedIds: depletedIds,
          WarfarespiritInfo: spirits,
        },
        avatar,
      );
    } else {
      const wfState = _state(conn, player_id, "v600_warfare", emptyState);
      const equippedIds = new Set();
      if (wfState && isDict(wfState.SlotSpirits)) {
        for (const arr of Object.values(wfState.SlotSpirits)) {
          if (!Array.isArray(arr)) continue;
          for (const sid of arr) {
            if (sid && String(sid) !== EMPTY_ID) equippedIds.add(String(sid));
          }
        }
      }
      state.Items = spirits;
      const sellIdList = Array.isArray(value)
        ? value.map((x) => asString(x)).filter(Boolean)
        : [spirit_id];
      const explicitSellCount = Math.max(1, Math.min(9000000000000000, _int(arg(data, 1, 1), 1)));
      const sellQtyById = new Map();
      if (sellIdList.length === 1 && explicitSellCount > 1) {
        const sid = sellIdList[0];
        if (sid && !equippedIds.has(sid)) {
          sellQtyById.set(sid, explicitSellCount);
        }
      } else {
        for (const sid of sellIdList) {
          if (!sid || equippedIds.has(sid)) continue;
          sellQtyById.set(sid, (sellQtyById.get(sid) || 0) + 1);
        }
      }
      let sellGold = 0;
      for (const [sid, qty] of sellQtyById.entries()) {
        const cRes = consumeStackedEntity(conn, player_id, "WarfareSpirit", sid, qty, {
          stateObj: state,
          autoSave: false,
          avatar,
        });
        if (cRes.ok && cRes.consumed > 0 && cRes.item) {
          const mCfg = wsModels[String(cRes.item.ModelId)] || wsModels[cRes.item.ModelId] || {};
          const priceParts = String(mCfg.price || "1112,0,1000").split(",");
          sellGold += Math.max(0, _int(priceParts[2], 1000)) * cRes.consumed;
        }
      }
      spirits = state.Items;
      spirit = null;
      if (sellGold > 0) {
        const goldAv = grant_reward_list(conn, player_id, [{ PlayerAttr: [{ ResourceTypeSub: 1112, Num: sellGold }] }], ctx);
        Object.assign(avatar, goldAv || {});
      }
    }

    state.Items = spirits;
    _save(conn, player_id, "warfarespirit", state);
    const result = { Id: spirit_id, WarfarespiritInfo: spirits };
    if (isDict(spirit)) {
      result.ModelId = spirit.ModelId;
      result.WarfarespiritModelId = spirit.WarfarespiritModelId;
      result.Lv = spirit.Lv;
      result.Exp = spirit.Exp;
      result.EXP = spirit.EXP;
    }
    if (method === "spiritsell") {
      result.BattleInfo = {};
      result.GoodsModelId = 0;
    }
    return ok(result, avatar);
  }

  if (key === "wraithfood.test") {
    return ok({
      WarfarespiritInfo: _list(_state(conn, player_id, "warfarespirit", emptyState).Items),
    });
  }

  return null;
}
