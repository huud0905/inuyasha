import { nowTs, uuid4, HERO_MODELS, EQUIP_MODELS } from "./runtime_env.js";
import { nextSeqId, nextNumericEntityId } from "./seq_id.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as bot_players_engine from "./bot_players_engine.js";
import {
  load_feature_state,
  save_feature_state,
  spend_currency,
  grant_reward_list,
  ok,
  err,
  rank_fixtures,
} from "./rpc_common.js";

export function arg(data, index, defaultValue = null) {
  try {
    if (Array.isArray(data) && index >= 0 && index < data.length) {
      const val = data[index];
      return val !== undefined ? val : defaultValue;
    }
    return defaultValue;
  } catch (_e) {
    return defaultValue;
  }
}

export function _int(value, defaultValue = 0) {
  try {
    const num = Number(value);
    return Number.isFinite(num) ? Math.trunc(num) : defaultValue;
  } catch (_e) {
    return defaultValue;
  }
}

export function _dict(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function _list(value) {
  return Array.isArray(value) ? value : [];
}

export function _state(conn, playerId, feature, defaultFactory = () => ({})) {
  return load_feature_state(conn, playerId, feature, defaultFactory);
}

export function _save(conn, playerId, feature, state) {
  save_feature_state(conn, playerId, feature, state);
}

export function _player_row(conn, playerId) {
  return conn.execute("SELECT * FROM players WHERE player_id = ?", [playerId]).fetchone();
}

export function _player_dict(conn, playerId) {
  const row = _player_row(conn, playerId);
  if (!row) {
    return {};
  }
  return { ...row };
}

export function _columns(conn, table) {
  try {
    const rows = conn.execute(`PRAGMA table_info(${table})`).fetchall();
    const cols = new Set();
    for (const r of rows) {
      if (Array.isArray(r)) {
        cols.add(r[1]);
      } else if (r && r.name !== undefined) {
        cols.add(r.name);
      }
    }
    return cols;
  } catch (_e) {
    return new Set();
  }
}

export function _full_init(conn, playerId, ctx) {
  const callback = (ctx ?? {}).get_player_full_init;
  if (typeof callback === "function") {
    try {
      const val = callback(conn, playerId);
      return _dict(val);
    } catch (_e1) {
      try {
        return _dict(callback(playerId));
      } catch (_e2) {
        // pass
      }
    }
  }
  const makeCb = (ctx ?? {}).make_player_full_init;
  if (typeof makeCb === "function") {
    try {
      return _dict(makeCb(conn, playerId));
    } catch (_e) {
      // pass
    }
  }
  return {};
}

export function _avatar(conn, playerId, ctx) {
  const full = _full_init(conn, playerId, ctx);
  if (full.PlayerInfo && typeof full.PlayerInfo === "object" && !Array.isArray(full.PlayerInfo)) {
    return { ...full.PlayerInfo };
  }
  if (full.AvatarInfo && typeof full.AvatarInfo === "object" && !Array.isArray(full.AvatarInfo)) {
    return { ...full.AvatarInfo };
  }
  const row = _player_dict(conn, playerId);
  const aliases = {
    player_name: "PlayerName",
    head_image_id: "HeadImageId",
    gold: "Gold",
    diamond: "Diamond",
    hero_exp: "HeroEXP",
    hero_coin: "HeroCoin",
    pvp_coin: "PVPCoin",
    vit: "VIT",
    sta: "STA",
    level: "Lv",
    fashion_model_id: "FashionModelId",
  };
  const result = {};
  for (const [k, v] of Object.entries(row)) {
    if (k in aliases) {
      result[aliases[k]] = v;
    }
  }
  if (!("EquipInfo" in result)) result.EquipInfo = [];
  if (!("TreasureInfo" in result)) result.TreasureInfo = [];
  if (!("HeroInfo" in result)) result.HeroInfo = [];
  return result;
}

export function _goods_rows(conn, playerId) {
  try {
    return conn.execute("SELECT * FROM player_goods WHERE player_id = ?", [playerId]).fetchall();
  } catch (_e) {
    return [];
  }
}

export function _goods_snapshot(conn, playerId, ctx) {
  const full = _full_init(conn, playerId, ctx);
  const av = _dict(full.PlayerInfo);
  if (av.GoodsInfo && typeof av.GoodsInfo === "object" && !Array.isArray(av.GoodsInfo)) {
    return { ...av.GoodsInfo };
  }
  const result = {};
  for (const row of _goods_rows(conn, playerId)) {
    const item = { ...row };
    const model = item.goods_model_id ?? item.model_id;
    if (model !== undefined && model !== null) {
      const k = String(model);
      if (!result[k]) result[k] = [];
      result[k].push(item);
    }
  }
  return result;
}

export function _goods_change(conn, playerId, ctx, modelId, amount, category = "props") {
  const callback = (ctx ?? {}).upsert_player_goods;
  if (typeof callback === "function") {
    try {
      return callback(conn, playerId, category, modelId, amount);
    } catch (_e) {
      return [];
    }
  }
  const columns = _columns(conn, "player_goods");
  const modelCol = ["goods_model_id", "model_id"].find((c) => columns.has(c)) ?? null;
  const countCol = ["num", "count", "goods_num"].find((c) => columns.has(c)) ?? null;
  const categoryCol = ["category", "goods_type"].find((c) => columns.has(c)) ?? null;
  if (!modelCol || !countCol) {
    return [];
  }
  let where = `player_id = ? AND ${modelCol} = ?`;
  const params = [playerId, modelId];
  if (categoryCol) {
    where += ` AND ${categoryCol} = ?`;
    params.push(category);
  }
  const found = conn.execute(
    `SELECT ${countCol} FROM player_goods WHERE ${where}`,
    params
  ).fetchone();
  if (found) {
    const currentVal = Array.isArray(found) ? found[0] : (found[countCol] ?? Object.values(found)[0]);
    const newCount = Math.max(0, _int(currentVal) + amount);
    conn.execute(`UPDATE player_goods SET ${countCol} = ? WHERE ${where}`, [newCount, ...params]);
  } else if (amount > 0) {
    const fields = ["player_id", modelCol, countCol];
    const vals = [playerId, modelId, amount];
    if (categoryCol) {
      fields.push(categoryCol);
      vals.push(category);
    }
    conn.execute(
      `INSERT INTO player_goods (${fields.join(", ")}) VALUES (${fields.map(() => "?").join(", ")})`,
      vals
    );
  }
  return _goods_snapshot(conn, playerId, ctx);
}

export function _all_goods_list(conn, playerId) {
  const result = [];
  for (const row of _goods_rows(conn, playerId)) {
    result.push({ ...row });
  }
  return result;
}

export function _equip_list(conn, playerId) {
  let rows = [];
  try {
    rows = conn.execute("SELECT * FROM player_equips WHERE player_id = ?", [playerId]).fetchall();
  } catch (_e) {
    return [];
  }
  const result = [];
  for (const row of rows) {
    const item = { ...row };
    result.push({
      Id: item.id,
      EquipModelId: item.equip_model_id,
      Lv: item.lv ?? 0,
      Step: item.step ?? 0,
      Gold: item.gold ?? 0,
      APExtra: item.ap_extra ?? 0,
      HPExtra: item.hp_extra ?? 0,
      DEFExtra: item.def_extra ?? 0,
    });
  }
  return result;
}

export function _treasure_list(conn, playerId) {
  let rows = [];
  try {
    rows = conn.execute("SELECT * FROM player_treasures WHERE player_id = ?", [playerId]).fetchall();
  } catch (_e) {
    return [];
  }
  const result = [];
  for (const row of rows) {
    const item = { ...row };
    result.push({
      Id: item.id,
      TreasureModelId: item.treasure_model_id,
      Lv: item.lv ?? 0,
      Step: item.step ?? 0,
      EXP: item.exp ?? 0,
    });
  }
  return result;
}

export function _grant(conn, playerId, ctx, kind, entry) {
  return grant_reward_list(conn, playerId, [{ [kind]: [entry] }], ctx);
}

export function _treasure_grant(conn, playerId, modelId, count = 1) {
  const av = { TreasureInfo: [] };
  const loopCount = Math.max(0, count);
  for (let i = 0; i < loopCount; i++) {
    const itemId = nextSeqId(conn, "treasure");
    conn.execute(
      `
      INSERT INTO player_treasures
        (id, player_id, treasure_model_id, lv, step, exp)
      VALUES (?, ?, ?, 0, 0, 0)
      `,
      [itemId, playerId, modelId]
    );
    av.TreasureInfo.push({
      Id: itemId,
      TreasureModelId: modelId,
      Lv: 0,
      Step: 0,
      EXP: 0,
    });
  }
  return av;
}

export function _resource_groups(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const key of ["RewardList", "BaseGetGameResourceList", "GoodsList", "Reward"]) {
      if (Array.isArray(value[key])) {
        return value[key];
      }
    }
    if (["PlayerAttr", "Goods", "Equip", "Treasure", "Hero"].some((k) => k in value)) {
      return [value];
    }
    return [];
  }
  if (Array.isArray(value)) {
    return value;
  }
  return [];
}

export function _reward_result(conn, playerId, ctx, value) {
  const groups = _resource_groups(value);
  if (groups.length === 0) {
    return {};
  }
  try {
    return grant_reward_list(conn, playerId, groups, ctx);
  } catch (_e) {
    return {};
  }
}

export function _time_tick(state) {
  return _int(state.TimeTick, Math.floor(nowTs()));
}

export function _call_equip_models(ctx) {
  let models = (ctx ?? {}).EQUIP_MODELS ?? EQUIP_MODELS ?? [];
  if (models && typeof models === "object" && !Array.isArray(models)) {
    models = Object.keys(models);
  }
  return _list(models);
}

export function _make_equip(conn, playerId, modelId) {
  const itemId = nextSeqId(conn, "equip");
  conn.execute(
    `
    INSERT INTO player_equips (
      id, player_id, equip_model_id, lv, step,
      gold, ap_extra, hp_extra, def_extra
    )
    VALUES (?, ?, ?, 0, 0, 0, 0, 0, 0)
    `,
    [itemId, playerId, modelId]
  );
  return {
    Id: itemId,
    EquipModelId: modelId,
    Lv: 0,
    Step: 0,
    Gold: 0,
    APExtra: 0,
    HPExtra: 0,
    DEFExtra: 0,
  };
}

export function _player_goods_count(conn, playerId, modelId) {
  const columns = _columns(conn, "player_goods");
  const modelCol = ["goods_model_id", "model_id"].find((c) => columns.has(c)) ?? null;
  const countCol = ["num", "count", "goods_num"].find((c) => columns.has(c)) ?? null;
  if (!modelCol || !countCol) {
    return 0;
  }
  const row = conn.execute(
    `SELECT COALESCE(SUM(${countCol}), 0) FROM player_goods WHERE player_id=? AND ${modelCol}=?`,
    [playerId, modelId]
  ).fetchone();
  if (!row) return 0;
  const val = Array.isArray(row) ? row[0] : Object.values(row)[0];
  return _int(val);
}

export function _set_player_field(conn, playerId, column, value) {
  if (!_columns(conn, "players").has(column)) {
    return false;
  }
  conn.execute(`UPDATE players SET ${column} = ? WHERE player_id = ?`, [value, playerId]);
  return true;
}

export function _list_args(data) {
  return Array.isArray(data) ? data : [];
}

export function _selected_item(data) {
  return _dict(arg(data, 0, {}));
}

export function handle_progression_part1(conn, playerId, key, data, ctx, module, method, avatar) {
  const dataList = _list_args(data);
  const context = _dict(ctx);
  const curAvatar = avatar && typeof avatar === "object" ? { ...avatar } : {};

  // Bag
  if (key === "bag.bagexpand") {
    const bagId = _int(arg(dataList, 0, 5), 5);
    const baseSizes = { 1: 40, 2: 200, 3: 200, 4: 100, 5: 100, 6: 100, 7: 20, 8: 30 };
    const baseSize = baseSizes[bagId] ?? 100;
    const state = _state(conn, playerId, "bag", () => ({ Expands: {} }));
    if (!state.Expands || typeof state.Expands !== "object") state.Expands = {};
    const expandNum = _int(state.Expands[String(bagId)] ?? 0);
    if (expandNum >= 20) {
      return err("Túi đồ đã đạt giới hạn mở rộng tối đa");
    }
    const price = Math.min(20, expandNum + 1) * 10;
    const [okSpend, spendAvatar] = spend_currency(conn, playerId, "diamond", price);
    if (!okSpend) {
      return err(_UNAVAILABLE);
    }
    const newExpandNum = expandNum + 1;
    state.Expands[String(bagId)] = newExpandNum;
    _save(conn, playerId, "bag", state);
    Object.assign(curAvatar, spendAvatar);
    const newSize = baseSize + newExpandNum * 5;
    return ok({ BagModelId: bagId, Size: newSize, ExpandNum: newExpandNum }, curAvatar);
  }

  // Call equip
  if (key === "callequip.getcallequipdata") {
    const state = _state(conn, playerId, "callequip", () => ({}));
    state.TimeTick = _time_tick(state);
    _save(conn, playerId, "callequip", state);
    return ok({ TimeTick: state.TimeTick });
  }

  if (key === "callequip.callequip") {
    const state = _state(conn, playerId, "callequip", () => ({}));
    const count = _int(arg(dataList, 0, 1)) === 10 ? 10 : 1;
    const [pulledModels, pityCount] = apk_config_engine.roll_call_equip(
      count,
      state.PityCount ?? 9
    );
    const pulledEquips = pulledModels.map((modelId) =>
      _make_equip(conn, playerId, modelId)
    );
    state.PityCount = pityCount;
    state.TimeTick = Math.floor(nowTs());
    _save(conn, playerId, "callequip", state);
    curAvatar.EquipInfo = pulledEquips;
    return ok(
      {
        BaseGetGameResourceList: [{ Equip: pulledEquips }],
        Equip: pulledEquips.length > 0 ? pulledEquips[0] : {},
        TimeTick: state.TimeTick,
      },
      curAvatar
    );
  }

  // Equip
  if (key === "equip.equiponekeycompose") {
    const equipModels = context.EQUIP_MODELS ?? EQUIP_MODELS ?? {};
    const equippedIds = new Set();
    const slotRows = conn.execute(
      "SELECT weapon_id, helmet_id, clothes_id, necklace_id, book_id, horse_id " +
      "FROM player_slots WHERE player_id = ?",
      [playerId]
    ).fetchall();
    for (const srow of slotRows) {
      for (const col of ["weapon_id", "helmet_id", "clothes_id", "necklace_id", "book_id", "horse_id"]) {
        const val = String(srow[col] ?? "").trim();
        if (val) {
          equippedIds.add(val);
        }
      }
    }

    const byColor = {};
    const equipRows = conn.execute(
      "SELECT id, equip_model_id, lv, step FROM player_equips WHERE player_id = ?",
      [playerId]
    ).fetchall();
    for (const erow of equipRows) {
      const eidStr = String(erow.id);
      if (equippedIds.has(eidStr) || _int(erow.step, 0) > 0) {
        continue;
      }
      const emid = _int(erow.equip_model_id, 0);
      const em = equipModels[emid] ?? equipModels[String(emid)] ?? {};
      const colorLv = _int(em.colorLV, 1);
      if (colorLv >= 1 && colorLv < 8) {
        const typeId = _int(em.typeID, 1301);
        const lv = _int(erow.lv, 0);
        if (!byColor[colorLv]) byColor[colorLv] = [];
        byColor[colorLv].push([typeId, lv, eidStr, emid]);
      }
    }

    const goldRow = _player_row(conn, playerId);
    let gold = goldRow ? _int(goldRow.gold, 0) : 0;
    const goldCosts = { 1: 1000, 2: 5000, 3: 10000, 4: 100000, 5: 200000, 6: 500000, 7: 1000000 };

    const consumeList = [];
    const createdEquips = [];
    let insufficientGold = false;

    const sortedColorLvs = Object.keys(byColor).map((x) => _int(x)).sort((a, b) => a - b);
    for (const colorLv of sortedColorLvs) {
      const items = byColor[colorLv];
      if (items.length < 5) {
        continue;
      }
      // Group same typeID items together first so 5-of-a-kind compose into same slot type
      items.sort((a, b) => {
        if (a[0] !== b[0]) return a[0] - b[0];
        if (a[1] !== b[1]) return a[1] - b[1];
        return a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0;
      });

      const byType = {};
      for (const item of items) {
        if (!byType[item[0]]) byType[item[0]] = [];
        byType[item[0]].push(item);
      }

      const batches = [];
      const leftovers = [];
      const sortedTids = Object.keys(byType).map((x) => _int(x)).sort((a, b) => a - b);
      for (const tid of sortedTids) {
        const tItems = byType[tid];
        let idx = 0;
        for (; idx + 4 < tItems.length; idx += 5) {
          batches.push(tItems.slice(idx, idx + 5));
        }
        for (; idx < tItems.length; idx += 1) {
          leftovers.push(tItems[idx]);
        }
      }
      leftovers.sort((a, b) => {
        if (a[1] !== b[1]) return a[1] - b[1];
        if (a[0] !== b[0]) return a[0] - b[0];
        return a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0;
      });
      for (let idx = 0; idx + 4 < leftovers.length; idx += 5) {
        batches.push(leftovers.slice(idx, idx + 5));
      }

      const cost = goldCosts[colorLv] ?? 1000;
      const targetColor = colorLv + 1;
      // Pre-compute best model per targetType ONCE per targetColor (O(M) instead of O(B * M log M))
      const bestModelByType = new Map();
      for (const [eid, em] of Object.entries(equipModels)) {
        if (_int(em.colorLV, 0) !== targetColor) continue;
        const tid = _int(em.typeID, 0);
        const prio = _int(em.equipGroupID, 0) > 0 ? 0 : 1;
        const eidInt = _int(eid, 0);
        const prev = bestModelByType.get(tid);
        if (!prev || prio < prev.prio || (prio === prev.prio && eidInt < prev.eidInt)) {
          bestModelByType.set(tid, { eidInt, prio });
        }
      }
      const isUnlimitedCompose = temp_unlimited_config.is_unlimited();
      for (const batch of batches) {
        if (!isUnlimitedCompose) {
          if (gold < cost) {
            insufficientGold = true;
            break;
          }
          gold -= cost;
        }
        const typeIds = new Set(batch.map((b) => b[0]));
        const targetType = typeIds.size === 1 ? Array.from(typeIds)[0] : 1304;
        let outEmid;
        if (targetType === 1304 && targetColor === 2 && (13040215 in equipModels || "13040215" in equipModels)) {
          outEmid = 13040215;
        } else {
          const best = bestModelByType.get(targetType);
          outEmid = best ? best.eidInt : (targetType === 1304 ? 13040215 : 13010215);
        }

        for (const [, , matId] of batch) {
          conn.execute("DELETE FROM player_equips WHERE id = ? AND player_id = ?", [matId, playerId]);
          consumeList.push(matId);
        }

        const newEqId = nextSeqId(conn, "equip");
        conn.execute(
          "INSERT INTO player_equips (id, player_id, equip_model_id, lv, step, gold, ap_extra, hp_extra, def_extra) " +
          "VALUES (?, ?, ?, 0, 0, 0, 0, 0, 0)",
          [newEqId, playerId, outEmid]
        );
        createdEquips.push({
          Id: newEqId,
          EquipModelId: outEmid,
          Lv: 0,
          Step: 0,
          Gold: 0,
          APExtra: 0,
          HPExtra: 0,
          DEFExtra: 0,
        });
      }
      if (insufficientGold) {
        break;
      }
    }

    if (consumeList.length === 0) {
      if (insufficientGold) {
        return err("Không đủ Vàng để hợp nhanh!");
      }
      return err("Không đủ 5 trang bị cùng phẩm chất để hợp nhanh!");
    }

    if (temp_unlimited_config.is_unlimited()) {
      gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
    }
    conn.execute("UPDATE players SET gold = ? WHERE player_id = ?", [gold, playerId]);
    if (typeof conn.commit === "function") {
      conn.commit();
    }
    const avatarOut = { ...curAvatar, Gold: gold, EquipInfo: createdEquips };
    const redDotFn = context.compute_red_dot_info;
    if (typeof redDotFn === "function") {
      const redDots = redDotFn(conn, playerId);
      if (!("1400" in redDots)) {
        redDots["1400"] = 0;
      }
      avatarOut.RedDotInfo = redDots;
    }

    return ok(
      {
        ConsumeList: consumeList,
        BaseGetGameResourceList: [{ Equip: createdEquips }],
        EquipInfo: createdEquips,
      },
      avatarOut
    );
  }

  if (key === "equip.giveequip") {
    let modelId = _int(arg(dataList, 0, 0));
    const arg0 = arg(dataList, 0);
    if (arg0 && typeof arg0 === "object" && !Array.isArray(arg0)) {
      modelId = _int(arg0.EquipModelId, 0);
    }
    const granted = _grant(conn, playerId, context, "Equip", { EquipModelId: modelId, Num: 1 });
    Object.assign(curAvatar, granted);
    return ok({ EquipInfo: curAvatar.EquipInfo || [] }, curAvatar);
  }

  // Fashion
  if (
    key === "fashion.getfashionfortest" ||
    key === "fashion.dressup" ||
    key === "fashion.stepup" ||
    key === "fashion.resolve"
  ) {
    const validFashionModels = apk_config_engine._load_items("FashionModel.json") || {};
    const isValidFashionModelId = (mid) => mid > 0 && Boolean(validFashionModels[String(mid)] || validFashionModels[mid]);
    const state = _state(conn, playerId, "fashion", () => ({}));
    // Strip any previously corrupted entries whose ModelId was accidentally set to an entity Id
    const owned = _list(state.FashionInfo).filter((entry) => {
      if (entry && typeof entry === "object") {
        const emid = _int(entry.ModelId ?? entry.FashionModelId, 0);
        return isValidFashionModelId(emid);
      }
      return isValidFashionModelId(_int(entry, 0));
    });
    const value = arg(dataList, 0, {});
    const item = _dict(value);
    const rawStr = typeof value === "string" ? value.trim() : (typeof value === "number" ? String(Math.trunc(value)) : "");
    const EMPTY_ENTITY_ID = "00000000-0000-0000-0000-000000000000";

    // Always match entity Id FIRST (FashionLayer sends { entityId } which is a numeric string like "8700001234"!)
    let targetObj = rawStr
      ? owned.find((entry) => entry && typeof entry === "object" && String(entry.Id || "") === rawStr)
      : null;

    let modelId = 0;
    if (targetObj && typeof targetObj === "object") {
      modelId = _int(targetObj.ModelId ?? targetObj.FashionModelId, 0);
    } else {
      const candMid = _int(item.FashionModelId ?? item.ModelId ?? (typeof value !== "object" ? value : 0), 0);
      if (isValidFashionModelId(candMid)) {
        modelId = candMid;
        targetObj = owned.find((entry) => {
          if (entry && typeof entry === "object") {
            return _int(entry.ModelId ?? entry.FashionModelId, 0) === modelId;
          }
          return _int(entry, 0) === modelId;
        }) || null;
      }
    }

    if (key.endsWith("getfashionfortest")) {
      if (isValidFashionModelId(modelId) && !targetObj) {
        targetObj = { Id: nextNumericEntityId("87"), ModelId: modelId, FashionModelId: modelId, Step: 0 };
        owned.push(targetObj);
      }
      state.FashionInfo = owned;
    } else if (key.endsWith("dressup")) {
      if (rawStr === EMPTY_ENTITY_ID || rawStr === "0" || !isValidFashionModelId(modelId)) {
        modelId = 0;
        state.DressModelId = 0;
      } else {
        state.DressModelId = modelId;
        if (!targetObj) {
          targetObj = { Id: nextNumericEntityId("87"), ModelId: modelId, FashionModelId: modelId, Step: 0 };
          owned.push(targetObj);
        }
      }
    } else if (key.endsWith("stepup")) {
      state.FashionStep = _int(state.FashionStep, 0) + 1;
      if (targetObj && typeof targetObj === "object") {
        targetObj.Step = _int(targetObj.Step, 0) + 1;
      }
    } else {
      const idx = owned.findIndex((entry) => {
        if (entry && typeof entry === "object") {
          return (rawStr && String(entry.Id || "") === rawStr)
            || (modelId > 0 && _int(entry.ModelId ?? entry.FashionModelId, 0) === modelId);
        }
        return modelId > 0 && _int(entry, 0) === modelId;
      });
      if (idx !== -1) {
        const removed = owned[idx];
        const remMid = removed && typeof removed === "object"
          ? _int(removed.ModelId ?? removed.FashionModelId, 0)
          : _int(removed, 0);
        owned.splice(idx, 1);
        if (_int(state.DressModelId, 0) === remMid) {
          state.DressModelId = 0;
        }
      }
      state.FashionInfo = owned;
    }
    if (!isValidFashionModelId(_int(state.DressModelId, 0))) {
      state.DressModelId = 0;
    }
    state.FashionInfo = owned;
    _save(conn, playerId, "fashion", state);
    if (key.endsWith("dressup")) {
      if (!_set_player_field(conn, playerId, "fashion_model_id", modelId)) {
        state.FashionModelId = modelId;
        _save(conn, playerId, "fashion", state);
      }
      curAvatar.FashionModelId = modelId;
    }
    const recalcSlots = (context ?? {}).recalc_player_slots;
    if (typeof recalcSlots === "function") {
      const [slots, totalFap] = recalcSlots(conn, playerId);
      curAvatar.SlotInfo = slots;
      curAvatar.FAP = totalFap;
    }
    curAvatar.FashionInfo = owned;
    curAvatar.DressModelId = _int(state.DressModelId, 0);
    return ok(
      {
        FashionInfo: key.endsWith("stepup") && targetObj && typeof targetObj === "object"
          ? targetObj
          : owned,
        DressModelId: curAvatar.DressModelId,
      },
      curAvatar
    );
  }

  // Gems
  if (key === "gem.gemcompose") {
    let rawIds = arg(dataList, 0, []);
    if (!Array.isArray(rawIds)) {
      rawIds = rawIds ? [rawIds] : [];
    }
    const gemIds = rawIds.map((x) => String(x).trim()).filter((x) => x.length > 0);
    const gemsState = _state(conn, playerId, "gems", () => ({ GemInfo: [] }));
    let gemList = _list(gemsState.GemInfo);
    const gemById = {};
    for (const g of gemList) {
      if (g && typeof g === "object" && g.Id) {
        gemById[String(g.Id)] = g;
      }
    }
    const slotGems = _state(conn, playerId, "slot_gems", () => ({}));

    const equippedIds = new Set();
    for (const arr of Object.values(slotGems)) {
      if (Array.isArray(arr)) {
        for (const g of arr) {
          if (g && typeof g === "object" && g.Id && g.Id !== "00000000-0000-0000-0000-000000000000") {
            equippedIds.add(String(g.Id));
          }
        }
      }
    }

    if (gemIds.length === 0) {
      return err("Không đủ nguyên liệu để tăng cấp đá");
    }

    const targetId = gemIds[gemIds.length - 1];
    const isEquippedUpgrade = equippedIds.has(targetId);
    let baseGem = gemById[targetId];
    if (!baseGem) {
      for (const gid of gemIds) {
        if (gemById[gid]) {
          baseGem = gemById[gid];
          break;
        }
      }
    }
    if (!baseGem) {
      return err("Không tìm thấy đá cần tăng cấp");
    }

    const curMid = _int(baseGem.ModelId, 20001001);
    const curLv = curMid % 100;
    if (curLv >= 15) {
      return err("Đá đã đạt cấp tối đa");
    }
    const nextMid = curMid + 1;

    if (isEquippedUpgrade) {
      const consumeIds = new Set(gemIds.slice(0, gemIds.length - 1));
      gemList = gemList.filter((g) => !consumeIds.has(String((g ?? {}).Id)));
      const nextType = ((Math.floor(nextMid / 1000) % 10) + 10) % 10 || 1;
      const nextLv = ((nextMid % 100) + 100) % 100 || 1;
      let upgraded = null;
      for (const g of gemList) {
        if (String((g ?? {}).Id) === targetId) {
          g.ModelId = nextMid;
          g.Lv = nextLv;
          g.Limit = nextType;
          g.GemType = nextType;
          upgraded = { ...g };
          break;
        }
      }
      if (upgraded === null) {
        upgraded = { Id: targetId, ModelId: nextMid, Lv: nextLv, Limit: nextType, GemType: nextType };
        gemList.push(upgraded);
      }
      for (const arr of Object.values(slotGems)) {
        if (Array.isArray(arr)) {
          for (const g of arr) {
            if (g && typeof g === "object" && String(g.Id) === targetId) {
              g.ModelId = nextMid;
              g.Lv = nextLv;
              g.Limit = nextType;
              g.GemType = nextType;
            }
          }
        }
      }
      gemsState.GemInfo = gemList;
      _save(conn, playerId, "gems", gemsState);
      _save(conn, playerId, "slot_gems", slotGems);

      const recalcSlots = (context ?? {}).recalc_player_slots;
      const buildSlotInfo = (context ?? {}).build_slot_info;
      let slots = [];
      let fap = null;
      if (typeof recalcSlots === "function") {
        [slots, fap] = recalcSlots(conn, playerId, { onlyChanged: true });
      } else if (typeof buildSlotInfo === "function") {
        slots = buildSlotInfo(conn, playerId);
      }
      const upgradeAvatar = { ...curAvatar, SlotInfo: slots, GemInfo: [upgraded] };
      if (fap !== null) upgradeAvatar.FAP = fap;
      return ok(
        {
          ConsumeList: Array.from(consumeIds),
          Gem: upgraded,
          GemInfo: gemList,
        },
        upgradeAvatar
      );
    } else {
      const consumeIds = new Set(gemIds);
      gemList = gemList.filter((g) => !consumeIds.has(String((g ?? {}).Id)));
      const nextType = ((Math.floor(nextMid / 1000) % 10) + 10) % 10 || 1;
      const nextLv = ((nextMid % 100) + 100) % 100 || 1;
      const newGem = { Id: nextNumericEntityId("5"), ModelId: nextMid, Lv: nextLv, Limit: nextType, GemType: nextType };
      gemList.push(newGem);
      gemsState.GemInfo = gemList;
      _save(conn, playerId, "gems", gemsState);
      return ok(
        {
          ConsumeList: Array.from(consumeIds),
          Gem: newGem,
          BaseGetGameResourceList: [{ Gem: [newGem] }],
          GemInfo: gemList,
        },
        curAvatar
      );
    }
  }

  if (key === "gem.gemonekeycompose") {
    const gemsState = _state(conn, playerId, "gems", () => ({ GemInfo: [] }));
    let gemList = _list(gemsState.GemInfo);
    const slotGems = _state(conn, playerId, "slot_gems", () => ({}));
    const equippedIds = new Set();
    for (const arr of Object.values(slotGems)) {
      if (Array.isArray(arr)) {
        for (const g of arr) {
          if (g && typeof g === "object" && g.Id && g.Id !== "00000000-0000-0000-0000-000000000000") {
            equippedIds.add(String(g.Id));
          }
        }
      }
    }

    const byModel = {};
    for (const g of gemList) {
      if (!g || typeof g !== "object") {
        continue;
      }
      const gid = String(g.Id ?? "");
      const mid = _int(g.ModelId, 0);
      if (gid && !equippedIds.has(gid) && mid > 0 && (mid % 100) < 15) {
        if (!byModel[mid]) byModel[mid] = [];
        byModel[mid].push(g);
      }
    }

    const consumeIds = [];
    const createdGems = [];
    const sortedMids = Object.keys(byModel).map((x) => _int(x)).sort((a, b) => a - b);
    for (const mid of sortedMids) {
      const bucket = byModel[mid];
      for (let idx = 0; idx + 3 < bucket.length; idx += 4) {
        consumeIds.push(
          String(bucket[idx].Id),
          String(bucket[idx + 1].Id),
          String(bucket[idx + 2].Id),
          String(bucket[idx + 3].Id)
        );
        const nextM = mid + 1;
        const nextT = ((Math.floor(nextM / 1000) % 10) + 10) % 10 || 1;
        const nextL = ((nextM % 100) + 100) % 100 || 1;
        createdGems.push({ Id: nextNumericEntityId("5"), ModelId: nextM, Lv: nextL, Limit: nextT, GemType: nextT });
      }
    }

    if (consumeIds.length === 0) {
      return err("Không đủ 4 đá cùng loại cùng cấp để hợp nhanh");
    }

    const consumeSet = new Set(consumeIds);
    gemList = gemList.filter((g) => !consumeSet.has(String((g ?? {}).Id)));
    gemList.push(...createdGems);
    gemsState.GemInfo = gemList;
    _save(conn, playerId, "gems", gemsState);
    return ok(
      {
        ConsumeList: consumeIds,
        BaseGetGameResourceList: [{ Gem: createdGems }],
        GemInfo: gemList,
      },
      curAvatar
    );
  }

  if (
    key === "gem.testadd" ||
    key === "gem.equiponekeycompose" ||
    key === "gem.treasurecompose"
  ) {
    if (key === "gem.testadd" && process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const state = _state(conn, playerId, "gem", () => ({}));
    const inventory = _dict(state.Inventory);
    const value = arg(dataList, 0, {});
    const item = _dict(value);
    const model = String(item.GemModelId ?? item.ModelId ?? (typeof value !== "object" ? value : 0));
    const count = Math.max(1, _int(item.Num ?? 1));
    let consume = [];
    if (key.endsWith("testadd")) {
      inventory[model] = _int(inventory[model], 0) + count;
    } else {
      inventory[model] = _int(inventory[model], 0) + 1;
      if (key.endsWith("gemcompose")) {
        inventory[model] = Math.max(0, inventory[model] - 3);
        const nextModel = _int(model) ? String(_int(model) + 1) : model;
        inventory[nextModel] = _int(inventory[nextModel], 0) + 1;
        consume = [{ GemModelId: _int(model), Num: 3 }];
      }
    }
    state.Inventory = inventory;
    _save(conn, playerId, "gem", state);
    const result = { ConsumeList: consume, GemInfo: inventory };
    if (key.endsWith("gemcompose")) {
      result.Gem = { GemModelId: _int(model), Num: 1 };
    }
    if (key.endsWith("testadd")) {
      result.WarfarespiritInfo = _list(
        _state(conn, playerId, "warfarespirit", () => ({})).Items ?? []
      );
    }
    if (key.endsWith("treasurecompose")) {
      result.BaseGetGameResourceList = [];
    }
    return ok(result, curAvatar);
  }

  return null;
}
