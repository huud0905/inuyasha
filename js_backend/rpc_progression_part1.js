import { nowTs, uuid4, HERO_MODELS, EQUIP_MODELS } from "./runtime_env.js";
import { nextSeqId, nextNumericEntityId } from "./seq_id.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as admin_engine from "./admin_engine.js";
import * as bot_players_engine from "./bot_players_engine.js";
import {
  load_feature_state,
  save_feature_state,
  spend_currency,
  spend_resource_str,
  grant_reward_list,
  ok,
  err,
  rank_fixtures,
  BAG_BASE_SIZES,
  get_goods_qty,
} from "./rpc_common.js";
import {
  normStackNum,
  isExpTreasureModelId,
  grantStackedEntity,
  splitStackForSingleUse,
  consumeStackedEntity,
  consumeStackedEntityBatch,
  mergeAvatarEntity,
} from "./entity_stack_helper.js";
import { mergeAvatarDiff, mergeAvatars } from "./avatar_merge.js";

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
      Num: normStackNum(item.stack_num, 1),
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
      Num: isExpTreasureModelId(item.treasure_model_id) ? 1 : normStackNum(item.stack_num, 1),
    });
  }
  return result;
}

export function _grant(conn, playerId, ctx, kind, entry) {
  return grant_reward_list(conn, playerId, [{ [kind]: [entry] }], ctx);
}

export function _treasure_grant(conn, playerId, modelId, count = 1) {
  const av = { TreasureInfo: [] };
  const safeCount = Math.max(0, _int(count, 1));
  if (safeCount <= 0) return av;
  grantStackedEntity(conn, playerId, "Treasure", modelId, safeCount, { avatar: av });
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
    console.error("[_reward_result] grant_reward_list failed for", playerId, _e?.stack || _e);
    throw _e;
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
    const rawBagId = arg(dataList, 0, 5);
    const bagId = typeof rawBagId === "number" || typeof rawBagId === "string" ? Number(rawBagId) : NaN;
    if (!Number.isInteger(bagId) || !Object.hasOwn(BAG_BASE_SIZES, bagId)) {
      return err("ID túi đồ không hợp lệ");
    }
    const baseSize = BAG_BASE_SIZES[bagId];
    const state = _state(conn, playerId, "bag", () => ({ Expands: {} }));
    if (!state.Expands || typeof state.Expands !== "object") state.Expands = {};
    const expandNum = _int(state.Expands[String(bagId)] ?? 0);
    // Mở rộng túi không giới hạn; chỉ giữ ngưỡng an toàn tránh tràn số
    const MAX_BAG_EXPAND = 1_000_000;
    if (expandNum >= MAX_BAG_EXPAND) {
      return err("Túi đồ đã đạt giới hạn mở rộng tối đa");
    }
    // Hỗ trợ mở rộng hàng loạt: tham số thứ 2 mặc định là 1 nếu thiếu hoặc không hợp lệ
    const MAX_EXPAND_PER_REQUEST = 10000;
    const rawCount = arg(dataList, 1, 1);
    const parsedCount = Number(rawCount);
    const requestedCount = Number.isInteger(parsedCount) && parsedCount >= 1 ? parsedCount : 1;
    const count = Math.min(requestedCount, MAX_EXPAND_PER_REQUEST, MAX_BAG_EXPAND - expandNum);
    // Tính tổng chi phí mở rộng O(1) theo công thức đóng (tối đa 200 Kim Cương/lần từ lần 20 trở đi)
    const bagExpandPrice = (curExpand, n) => {
      const first = curExpand + 1;
      const last = curExpand + n;
      const cheapEnd = Math.min(last, 20);
      const cheap = first <= cheapEnd ? 10 * (first + cheapEnd) * (cheapEnd - first + 1) / 2 : 0;
      const expensive = Math.max(0, last - Math.max(curExpand, 20)) * 200;
      return cheap + expensive;
    };
    const price = bagExpandPrice(expandNum, count);
    const [okSpend, spendAvatar] = spend_currency(conn, playerId, "diamond", price);
    if (!okSpend) {
      return err("Không đủ Kim Cương để mở rộng túi đồ!");
    }
    const newExpandNum = expandNum + count;
    state.Expands[String(bagId)] = newExpandNum;
    _save(conn, playerId, "bag", state);
    mergeAvatarDiff(curAvatar, spendAvatar);
    const newSize = baseSize + newExpandNum * 5;
    return ok({ BagModelId: bagId, Size: newSize, ExpandNum: newExpandNum, Count: count }, curAvatar);
  }

  // Call equip
  if (key === "callequip.getcallequipdata" || key === "callequip.callequip") {
    const state = _state(conn, playerId, "callequip", () => ({}));
    const timeTick = Math.floor(nowTs());
    const callEquipInfo = () => ({
      LastFreeCallTime: _int(state.LastFreeCallTime, 0),
      IsFrist: state.PityCount == null ? 1 : 0,
      CallCount: Math.max(0, _int(state.PityCount, 9)),
      ColorLv: 4,
    });

    if (key === "callequip.getcallequipdata") {
      const info = callEquipInfo();
      return ok({ ...info, CallEquipInfo: info, TimeTick: timeTick });
    }

    const rawCount = arg(dataList, 0, 1);
    const rawConsume = arg(dataList, 1, 3);
    const requestedCount = typeof rawCount === "number" || typeof rawCount === "string" ? Number(rawCount) : NaN;
    const consume = typeof rawConsume === "number" || typeof rawConsume === "string" ? Number(rawConsume) : NaN;
    const count = [10, 20, 50].includes(requestedCount) ? requestedCount : 1;
    const isFree = count === 1 && consume === 1;
    if (!Number.isFinite(requestedCount) || (!isFree && consume !== 3)) {
      return err("Lượt triệu hồi trang bị không hợp lệ");
    }

    const unlimited = temp_unlimited_config.is_unlimited();
    if (isFree && !unlimited && timeTick < _int(state.LastFreeCallTime, 0)) {
      return err("Chưa đến thời gian triệu hồi trang bị miễn phí");
    }

    const [pulledModels, pityCount] = apk_config_engine.roll_call_equip(
      count,
      state.PityCount ?? 9
    );
    if (!Array.isArray(pulledModels) || pulledModels.length !== count) {
      return err("Không thể triệu hồi trang bị");
    }

    if (!isFree && !unlimited) {
      const configRows = apk_config_engine._load_items("CallequipConfig.json");
      const config = Array.isArray(configRows) ? configRows[0] : configRows;
      const basePrice = count >= 10
        ? _int(config?.tenTimesPrice, 1800) * (count / 10)
        : _int(config?.perPrice, 200);
      const rawPct = admin_engine.getWelfareRefNum(conn, 4416, timeTick);
      const percent = rawPct !== null ? Number(rawPct) : NaN;
      const clampedPct = Number.isFinite(percent) && percent > 0
        ? Math.min(100, Math.max(1, percent))
        : 0;
      const price = clampedPct > 0
        ? Math.max(1, Math.ceil(basePrice * clampedPct / 100))
        : basePrice;
      const [okSpend, spendAvatar] = spend_currency(conn, playerId, "diamond", price);
      if (!okSpend) {
        return err("Không đủ Kim Cương để triệu hồi trang bị!");
      }
      mergeAvatarDiff(curAvatar, spendAvatar);
    } else {
      curAvatar.Diamond = _int(_player_row(conn, playerId)?.diamond, 0);
    }

    const finalPulledModels = [...pulledModels];
    if (!unlimited) {
      const q = admin_engine.getWelfareRefNum(conn, 4419, timeTick);
      if (typeof q === "string" && q.trim()) {
        const qualityToColorLv = { 1: 1, 3: 2, 6: 3, 10: 4, 15: 5, 20: 6, 30: 7 };
        const critColors = new Set();
        for (const part of q.split(",")) {
          const qNum = Number(part.trim());
          if (Number.isFinite(qNum) && Object.prototype.hasOwnProperty.call(qualityToColorLv, qNum)) {
            critColors.add(qualityToColorLv[qNum]);
          }
        }
        if (critColors.size > 0) {
          const equipModels = context.EQUIP_MODELS ?? EQUIP_MODELS ?? {};
          for (const mid of pulledModels) {
            const colorLv = Number(equipModels[mid]?.colorLV);
            if (Number.isFinite(colorLv) && critColors.has(colorLv) && Math.random() < 0.25) {
              finalPulledModels.push(mid);
            }
          }
        }
      }
    }

    const pulledEquips = finalPulledModels.map((modelId) => {
      const granted = grantStackedEntity(conn, playerId, "Equip", modelId, 1, { avatar: curAvatar });
      return granted.item ? { ...granted.item, Num: 1 } : _make_equip(conn, playerId, modelId);
    });
    state.PityCount = pityCount;
    if (isFree) {
      state.LastFreeCallTime = timeTick + 86400;
    }
    state.TimeTick = timeTick;
    _save(conn, playerId, "callequip", state);
    const info = callEquipInfo();
    return ok(
      {
        BaseGetGameResourceList: [{ Equip: pulledEquips }],
        Equip: pulledEquips[0] || {},
        LastFreeCallTime: info.LastFreeCallTime,
        CallEquipInfo: info,
        TimeTick: timeTick,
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
      "SELECT id, equip_model_id, lv, step, gold, stack_num FROM player_equips WHERE player_id = ?",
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
        const rem = normStackNum(erow.stack_num, 1);
        if (!byColor[colorLv]) byColor[colorLv] = [];
        byColor[colorLv].push({ typeId, lv, id: eidStr, emid, rem });
      }
    }

    const goldRow = _player_row(conn, playerId);
    let gold = goldRow ? _int(goldRow.gold, 0) : 0;
    const goldCosts = { 1: 1000, 2: 5000, 3: 10000, 4: 100000, 5: 500000, 6: 5000000, 7: 10000000 };

    // Đếm Đá Song Sinh theo phẩm NGUYÊN LIỆU
    const stoneModelsByColor = { 4: 16050066, 5: 16050067, 6: 16050068, 7: 16050079 };
    const stoneCounts = new Map();
    for (const modelId of Object.values(stoneModelsByColor)) {
      stoneCounts.set(modelId, get_goods_qty(conn, playerId, modelId));
    }
    const usedStones = new Map();

    const consumeQtyById = new Map();
    const outCountsByEmid = new Map();
    let totalBatches = 0;
    let insufficientGold = false;

    const takeUnits = (pool, needCount, recordTypes = false) => {
      const takenTypeIds = recordTypes ? [] : undefined;
      let need = needCount;
      for (const entry of pool) {
        if (need <= 0) break;
        if (entry.rem <= 0) continue;
        const take = Math.min(entry.rem, need);
        entry.rem -= take;
        need -= take;
        consumeQtyById.set(entry.id, (consumeQtyById.get(entry.id) || 0) + take);
        if (takenTypeIds) {
          for (let i = 0; i < take; i++) takenTypeIds.push(entry.typeId);
        }
      }
      return takenTypeIds;
    };

    const sortedColorLvs = Object.keys(byColor).map((x) => _int(x)).sort((a, b) => a - b);
    for (const colorLv of sortedColorLvs) {
      const items = byColor[colorLv];
      const totalUnits = items.reduce((s, it) => s + it.rem, 0);
      if (totalUnits < 5) continue;

      items.sort((a, b) => (a.typeId - b.typeId) || (a.lv - b.lv) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

      const cost = goldCosts[colorLv] ?? 1000;
      const targetColor = colorLv + 1;
      const stoneModelId = stoneModelsByColor[colorLv];

      // Giống hợp thành lẻ: ngẫu nhiên giữa các món thuộc bộ (equipGroupID > 0) cùng loại/phẩm; không có bộ thì lấy mọi món
      const bestModelByType = new Map();
      for (const [eid, em] of Object.entries(equipModels)) {
        if (_int(em.colorLV, 0) !== targetColor) continue;
        const tid = _int(em.typeID, 0);
        const eidInt = _int(eid, 0);
        let entry = bestModelByType.get(tid);
        if (!entry) {
          entry = { sets: [], all: [] };
          bestModelByType.set(tid, entry);
        }
        entry.all.push(eidInt);
        if (_int(em.equipGroupID, 0) > 0) entry.sets.push(eidInt);
      }
      const poolForType = (targetType) => {
        if (targetType === 1304 && targetColor === 2 && (13040215 in equipModels || "13040215" in equipModels)) {
          return [13040215];
        }
        const entry = bestModelByType.get(targetType) || bestModelByType.values().next().value;
        if (!entry) return [];
        return entry.sets.length > 0 ? entry.sets : entry.all;
      };
      const resolveOutEmid = (targetType) => {
        const pool = poolForType(targetType);
        return pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
      };
      const isUnlimitedCompose = temp_unlimited_config.is_unlimited();

      // Chia `possible` mẻ cho các món: ngẫu nhiên từng mẻ (tối đa 2000), phần dư chia đều để giữ O(K)
      const addOutputs = (tid, possible) => {
        if (possible <= 0) return;
        let doubles = 0;
        if (isUnlimitedCompose) {
          doubles = possible;
        } else if (stoneModelId) {
          const avail = stoneCounts.get(stoneModelId) || 0;
          doubles = Math.min(possible, avail);
          stoneCounts.set(stoneModelId, avail - doubles);
          usedStones.set(stoneModelId, (usedStones.get(stoneModelId) || 0) + doubles);
        }

        const simCount = Math.min(possible, 2000);
        for (let i = 0; i < simCount; i++) {
          const emid = resolveOutEmid(tid);
          if (emid) {
            const outQty = i < doubles ? 2 : 1;
            outCountsByEmid.set(emid, (outCountsByEmid.get(emid) || 0) + outQty);
          }
        }
        const rem = possible - simCount;
        if (rem > 0) {
          const pool = poolForType(tid);
          if (pool.length > 0) {
            const base = Math.floor(rem / pool.length);
            const extra = rem % pool.length;
            if (base > 0) {
              for (const id of pool) outCountsByEmid.set(id, (outCountsByEmid.get(id) || 0) + base);
            }
            for (let i = 0; i < extra; i++) {
              const rId = pool[Math.floor(Math.random() * pool.length)];
              outCountsByEmid.set(rId, (outCountsByEmid.get(rId) || 0) + 1);
            }
            const bonus = Math.max(0, doubles - simCount);
            if (bonus > 0) {
              const bonusBase = Math.floor(bonus / pool.length);
              const bonusExtra = bonus % pool.length;
              if (bonusBase > 0) {
                for (const id of pool) outCountsByEmid.set(id, (outCountsByEmid.get(id) || 0) + bonusBase);
              }
              for (let i = 0; i < bonusExtra; i++) {
                const rId = pool[Math.floor(Math.random() * pool.length)];
                outCountsByEmid.set(rId, (outCountsByEmid.get(rId) || 0) + 1);
              }
            }
          }
        }
      };

      // 1) Same-typeId 5-of-a-kind batches in O(1) math per type
      const byType = new Map();
      for (const it of items) {
        if (!byType.has(it.typeId)) byType.set(it.typeId, []);
        byType.get(it.typeId).push(it);
      }
      for (const tid of [...byType.keys()].sort((a, b) => a - b)) {
        const pool = byType.get(tid);
        const avail = pool.reduce((s, x) => s + x.rem, 0);
        let possible = Math.floor(avail / 5);
        if (possible <= 0) continue;
        const outEmid = resolveOutEmid(tid);
        if (!outEmid) continue;
        if (!isUnlimitedCompose && cost > 0) {
          const affordable = Math.floor(gold / cost);
          if (affordable < possible) {
            possible = affordable;
            insufficientGold = true;
          }
          gold -= possible * cost;
        }
        if (possible > 0) {
          takeUnits(pool, possible * 5);
          addOutputs(tid, possible);
          totalBatches += possible;
        }
        if (insufficientGold) break;
      }
      if (insufficientGold) break;

      // 2) Mixed leftover batches
      const leftovers = items.filter((x) => x.rem > 0).sort((a, b) => (a.lv - b.lv) || (a.typeId - b.typeId));
      const leftoverUnits = leftovers.reduce((s, x) => s + x.rem, 0);
      const mixedPossible = bestModelByType.size > 0 ? Math.floor(leftoverUnits / 5) : 0;
      for (let b = 0; b < mixedPossible; b++) {
        if (!isUnlimitedCompose && cost > 0) {
          if (gold < cost) {
            insufficientGold = true;
            break;
          }
          gold -= cost;
        }
        const takenTypeIds = takeUnits(leftovers, 5, true);
        let chosenType = takenTypeIds[Math.floor(Math.random() * takenTypeIds.length)];
        if (!bestModelByType.has(chosenType)) {
          const eligibleTypeIds = Array.from(bestModelByType.keys());
          chosenType = eligibleTypeIds[Math.floor(Math.random() * eligibleTypeIds.length)];
        }
        const outEmid = resolveOutEmid(chosenType);
        let outQty = 1;
        if (isUnlimitedCompose) {
          outQty = 2;
        } else if (stoneModelId) {
          const avail = stoneCounts.get(stoneModelId) || 0;
          if (avail > 0) {
            outQty = 2;
            stoneCounts.set(stoneModelId, avail - 1);
            usedStones.set(stoneModelId, (usedStones.get(stoneModelId) || 0) + 1);
          }
        }
        outCountsByEmid.set(outEmid, (outCountsByEmid.get(outEmid) || 0) + outQty);
        totalBatches += 1;
      }
      if (insufficientGold) break;
    }

    if (totalBatches === 0) {
      if (insufficientGold) {
        return err("Không đủ Vàng để hợp nhanh!");
      }
      return err("Không đủ 5 trang bị cùng phẩm chất để hợp nhanh!");
    }

    const avatarOut = { ...curAvatar };

    // Trừ Đá Song Sinh trước khi trừ trang bị nguyên liệu
    if (!temp_unlimited_config.is_unlimited()) {
      for (const [stoneModelId, soDaDung] of usedStones.entries()) {
        if (soDaDung <= 0) continue;
        const [spOk, spAvatar, spMsg] = spend_resource_str(conn, playerId, `1605,${stoneModelId},1`, context, soDaDung);
        if (!spOk) {
          return err(spMsg || "Không đủ Đá Song Sinh");
        }
        mergeAvatarDiff(avatarOut, spAvatar);
      }
    }

    const cBatch = consumeStackedEntityBatch(conn, playerId, "Equip", consumeQtyById, { avatar: avatarOut });
    const consumedById = new Map((cBatch.consumedEntries || []).map(({ id, consumed }) => [id, consumed]));
    let refundGold = 0;
    for (const row of equipRows) {
      const id = String(row.id);
      if (equippedIds.has(id) || _int(row.step, 0) > 0) continue;
      const consumed = consumedById.get(id) ?? 0;
      if (consumed > 0) {
        const unitGold = Math.max(0, _int(row.gold, 0));
        refundGold = Math.min(Number.MAX_SAFE_INTEGER, refundGold + unitGold * consumed);
      }
    }
    gold = Math.min(Number.MAX_SAFE_INTEGER, gold + refundGold);
    const createdDisplay = [];
    for (const [outEmid, qty] of outCountsByEmid.entries()) {
      const granted = grantStackedEntity(conn, playerId, "Equip", outEmid, qty, { avatar: avatarOut });
      if (granted.item) {
        createdDisplay.push({ ...granted.item, Num: qty, Count: qty });
      }
    }

    if (temp_unlimited_config.is_unlimited()) {
      gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
    }
    conn.execute("UPDATE players SET gold = ? WHERE player_id = ?", [gold, playerId]);
    if (typeof conn.commit === "function") {
      conn.commit();
    }
    avatarOut.Gold = gold;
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
        ConsumeList: cBatch.depletedIds,
        BaseGetGameResourceList: [{ Equip: createdDisplay }],
        EquipInfo: createdDisplay,
      },
      avatarOut
    );
  }

  if (key === "equip.giveequip") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") return err("Test RPC không được phép ở môi trường production!");
    let modelId = _int(arg(dataList, 0, 0));
    const arg0 = arg(dataList, 0);
    if (arg0 && typeof arg0 === "object" && !Array.isArray(arg0)) {
      modelId = _int(arg0.EquipModelId, 0);
    }
    const granted = _grant(conn, playerId, context, "Equip", { EquipModelId: modelId, Num: 1 });
    mergeAvatarDiff(curAvatar, granted);
    return ok({ EquipInfo: curAvatar.EquipInfo || [] }, curAvatar);
  }

  // Fashion
  if (key === "fashion.getfashionfortest") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") return err("Test RPC không được phép ở môi trường production!");
  }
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

    let clearedDress = false;
    if (key.endsWith("getfashionfortest")) {
      if (isValidFashionModelId(modelId) && !targetObj) {
        targetObj = { Id: nextNumericEntityId("87"), ModelId: modelId, FashionModelId: modelId, Step: 0 };
        owned.push(targetObj);
      }
      state.FashionInfo = owned;
    } else if (key.endsWith("dressup")) {
      const isEmptyEntity = arg(dataList, 0) === null || (typeof value === "string" && rawStr === "");
      if (isEmptyEntity || rawStr === EMPTY_ENTITY_ID || rawStr === "0") {
        modelId = 0;
        state.DressModelId = 0;
      } else {
        if (!targetObj) return err("Chưa sở hữu thời trang này!");
        state.DressModelId = modelId;
      }
    } else if (key.endsWith("stepup")) {
      if (!targetObj || typeof targetObj !== "object") return err("Chưa sở hữu thời trang này!");
      const currentStep = _int(targetObj.Step, 0);
      const nextStep = currentStep + 1;
      const steps = apk_config_engine._load_items("FashionStepRelation.json")?.[modelId];
      const cost = steps?.[currentStep]?.stepUpUse;
      if (!steps?.[nextStep] || typeof cost !== "string" || !cost.trim()) {
        return err("Không thể tăng bậc thời trang!");
      }
      const [paid, spendAvatar, spendError] = spend_resource_str(conn, playerId, cost, context);
      if (!paid) return err(spendError);
      mergeAvatarDiff(curAvatar, spendAvatar);
      targetObj.Step = nextStep;
      state.FashionStep = nextStep;
    } else {
      const idx = owned.indexOf(targetObj);
      if (idx === -1) return err("Chưa sở hữu thời trang này!");
      owned.splice(idx, 1);
      if (_int(state.DressModelId, 0) === modelId) {
        state.DressModelId = 0;
        clearedDress = true;
      }
    }
    if (!isValidFashionModelId(_int(state.DressModelId, 0))) {
      state.DressModelId = 0;
    }
    state.FashionInfo = owned;
    _save(conn, playerId, "fashion", state);
    if (key.endsWith("dressup") || clearedDress) {
      const dressModelId = _int(state.DressModelId, 0);
      if (!_set_player_field(conn, playerId, "fashion_model_id", dressModelId)) {
        state.FashionModelId = dressModelId;
        _save(conn, playerId, "fashion", state);
      }
      curAvatar.FashionModelId = dressModelId;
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
  // Số đá (gồm đá đích) cần để hợp lên cấp của `row`: đọc từ "2000,<id đá cấp trước>,N" trong syntheticUse (mặc định 4).
  const gemComposeNeed = (row) => {
    for (const part of String(row?.syntheticUse ?? "").split("||")) {
      const segs = part.trim().split(",");
      if (segs.length >= 3 && Number(segs[0].trim()) === 2000) {
        const n = Math.trunc(Number(segs[2].trim()));
        if (Number.isSafeInteger(n) && n >= 2 && n <= 64) return n;
      }
    }
    return 4;
  };
  const gemComposeNextRow = (mid) => {
    const row = apk_config_engine._model_row("GemModel.json", mid + 1);
    return row && Number(row.ID) === mid + 1;
  };

  if (key === "gem.gemcompose") {
    const rawIds = arg(dataList, 0, []);
    if (!Array.isArray(rawIds) || rawIds.length < 2 || rawIds.length > 64) {
      return err("Danh sách đá để hợp không hợp lệ");
    }
    const gemIds = [];
    for (const rawId of rawIds) {
      const id = (typeof rawId === "string" || Number.isSafeInteger(rawId))
        ? String(rawId).trim()
        : "";
      if (!id || id === "00000000-0000-0000-0000-000000000000") {
        return err("ID đá không hợp lệ");
      }
      gemIds.push(id);
    }
    const gemsState = _state(conn, playerId, "gems", () => ({ GemInfo: [] }));
    let gemList = _list(gemsState.GemInfo);
    const gemById = Object.create(null);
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

    const targetId = gemIds[gemIds.length - 1];
    const isEquippedUpgrade = equippedIds.has(targetId);
    const baseGem = gemById[targetId];
    const curMid = Number(baseGem?.ModelId);
    if (!Number.isSafeInteger(curMid) || curMid <= 0) {
      return err("Không tìm thấy đá cần tăng cấp");
    }

    const nextMid = curMid + 1;
    const targetRow = apk_config_engine._model_row("GemModel.json", nextMid);
    if (!targetRow || Number(targetRow.ID) !== nextMid) {
      return err("Đá đã đạt cấp tối đa");
    }
    const needGems = gemComposeNeed(targetRow);
    if (gemIds.length !== needGems) {
      return err(`Cần đúng ${needGems} đá cùng loại cùng cấp để hợp`);
    }

    const consumeQtyById = new Map();
    for (const id of gemIds.slice(0, needGems - 1)) {
      if (equippedIds.has(id)) {
        return err("Không thể dùng đá đang trang bị làm nguyên liệu");
      }
      consumeQtyById.set(id, (consumeQtyById.get(id) ?? 0) + 1);
    }

    const requiredQtyById = new Map(consumeQtyById);
    requiredQtyById.set(targetId, (requiredQtyById.get(targetId) ?? 0) + 1);
    for (const [id, qty] of requiredQtyById.entries()) {
      const gem = gemById[id];
      const stackNum = normStackNum(gem?.Num, 1);
      if (!gem || Number(gem.ModelId) !== curMid || stackNum < qty) {
        return err(`Không đủ ${needGems} đá cùng loại cùng cấp để hợp`);
      }
    }

    let goldCost = 0;
    const syntheticUse = String(targetRow?.syntheticUse ?? "").trim();
    if (syntheticUse) {
      for (const part of syntheticUse.split("||")) {
        const segs = part.trim().split(",");
        if (segs.length >= 3 && Number(segs[0].trim()) === 1112) {
          const amt = Math.trunc(Number(segs[2].trim()));
          if (Number.isSafeInteger(amt) && amt > 0) {
            goldCost = amt;
            break;
          }
        }
      }
    }

    let goldAvatar = null;
    if (goldCost > 0) {
      const [paid, gAvatar] = spend_currency(conn, playerId, "gold", goldCost);
      if (!paid) {
        return err("Không đủ Vàng để hợp đá");
      }
      goldAvatar = gAvatar;
    }

    if (isEquippedUpgrade) {
      const upgradeAvatar = mergeAvatars(curAvatar, goldAvatar ?? {});
      gemsState.GemInfo = gemList;
      const cBatch = consumeStackedEntityBatch(conn, playerId, "Gem", consumeQtyById, {
        stateObj: gemsState,
        autoSave: false,
        avatar: upgradeAvatar,
      });
      splitStackForSingleUse(conn, playerId, "Gem", targetId, {
        stateObj: gemsState,
        autoSave: false,
        avatar: upgradeAvatar,
        emitTarget: false,
      });
      gemList = gemsState.GemInfo;
      const nextType = ((Math.floor(nextMid / 1000) % 10) + 10) % 10 || 1;
      const nextLv = ((nextMid % 1000) + 1000) % 1000 || 1;
      let upgraded = null;
      for (const g of gemList) {
        if (String((g ?? {}).Id) === targetId) {
          g.ModelId = nextMid;
          g.Lv = nextLv;
          g.Limit = nextType;
          g.GemType = nextType;
          g.Num = 1;
          upgraded = { ...g };
          break;
        }
      }
      if (upgraded === null) {
        upgraded = { Id: targetId, ModelId: nextMid, Lv: nextLv, Limit: nextType, GemType: nextType, Num: 1 };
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
      mergeAvatarEntity(upgradeAvatar, "GemInfo", upgraded, "Id");
      upgradeAvatar.SlotInfo = slots;
      if (fap !== null) upgradeAvatar.FAP = fap;
      return ok(
        {
          ConsumeList: cBatch.depletedIds,
          Gem: upgraded,
          GemInfo: gemList,
        },
        upgradeAvatar
      );
    } else {
      if (goldAvatar) mergeAvatarDiff(curAvatar, goldAvatar);
      // Đá Song Sinh đúng cấp đích: có trong túi thì tốn 1 viên và ra 2 đá, không có thì ra 1 như thường
      let outputQty = 1;
      const twinUse = String(targetRow.syntheticDoubleUse ?? "").trim();
      if (/^1605,\d+,1$/.test(twinUse)) {
        const [hasTwin, twinAvatar] = spend_resource_str(conn, playerId, twinUse, context);
        if (hasTwin) {
          outputQty = 2;
          mergeAvatarDiff(curAvatar, twinAvatar);
        }
      }
      gemsState.GemInfo = gemList;
      const cBatch = consumeStackedEntityBatch(conn, playerId, "Gem", requiredQtyById, {
        stateObj: gemsState,
        autoSave: false,
        avatar: curAvatar,
      });
      _save(conn, playerId, "gems", gemsState);
      const granted = grantStackedEntity(conn, playerId, "Gem", nextMid, outputQty, { avatar: curAvatar });
      const freshState = _state(conn, playerId, "gems", () => ({ GemInfo: [] }));
      const newGem = granted.item ? { ...granted.item, Num: outputQty, Count: outputQty } : { Id: nextNumericEntityId("5"), ModelId: nextMid, Lv: ((nextMid % 1000) + 1000) % 1000 || 1, Limit: ((Math.floor(nextMid / 1000) % 10) + 10) % 10 || 1, GemType: ((Math.floor(nextMid / 1000) % 10) + 10) % 10 || 1, Num: outputQty, Count: outputQty };
      return ok(
        {
          ConsumeList: cBatch.depletedIds,
          Gem: newGem,
          BaseGetGameResourceList: [{ Gem: [newGem] }],
          GemInfo: _list(freshState.GemInfo),
        },
        curAvatar
      );
    }
  }

  if (key === "gem.gemonekeycompose") {
    const gemsState = _state(conn, playerId, "gems", () => ({ GemInfo: [] }));
    const gemList = _list(gemsState.GemInfo);
    gemsState.GemInfo = gemList;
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

    const byModel = new Map();
    for (const g of gemList) {
      if (!g || typeof g !== "object") continue;
      const gid = String(g.Id ?? "");
      const mid = _int(g.ModelId, 0);
      if (gid && !equippedIds.has(gid) && mid > 0 && gemComposeNextRow(mid)) {
        if (!byModel.has(mid)) byModel.set(mid, []);
        byModel.get(mid).push({ id: gid, rem: normStackNum(g.Num, 1) });
      }
    }

    const getGemComposeGoldCost = (targetMid) => {
      const row = apk_config_engine._model_row("GemModel.json", targetMid);
      const s = String(row?.syntheticUse ?? "").trim();
      if (!s) return 0;
      for (const part of s.split("||")) {
        const segs = part.trim().split(",");
        if (segs.length >= 3 && Number(segs[0].trim()) === 1112) {
          const amt = Math.trunc(Number(segs[2].trim()));
          if (Number.isSafeInteger(amt) && amt > 0) return amt;
        }
      }
      return 0;
    };

    const isUnlimited = temp_unlimited_config.is_unlimited();
    let remainingGold = 0;
    if (!isUnlimited) {
      const goldRow = conn.execute("SELECT gold FROM players WHERE player_id = ?", [playerId]).fetchone();
      const rawGold = Math.floor(Number(goldRow?.[0] ?? 0));
      remainingGold = Number.isFinite(rawGold) && rawGold > 0
        ? Math.min(rawGold, Number.MAX_SAFE_INTEGER)
        : 0;
    }

    const consumeQtyById = new Map();
    const outCountByMid = new Map();
    let totalCombined = 0;
    let totalGoldCost = 0;
    let blockedByGold = false;

    for (const mid of [...byModel.keys()].sort((a, b) => a - b)) {
      const bucket = byModel.get(mid);
      const totalUnits = bucket.reduce((s, b) => s + b.rem, 0);
      const nextM = mid + 1;
      const needPer = gemComposeNeed(apk_config_engine._model_row("GemModel.json", nextM));
      const maxByStones = Math.floor(totalUnits / needPer);
      if (maxByStones <= 0) continue;
      const unitPrice = getGemComposeGoldCost(nextM);
      let combines = maxByStones;
      if (!isUnlimited && unitPrice > 0) {
        const maxByGold = Math.floor(remainingGold / unitPrice);
        combines = Math.min(maxByStones, maxByGold);
        if (combines <= 0) {
          blockedByGold = true;
          continue;
        }
      }
      if (unitPrice > 0) {
        const maxSafe = Math.floor((Number.MAX_SAFE_INTEGER - totalGoldCost) / unitPrice);
        if (combines > maxSafe) {
          combines = maxSafe;
        }
        if (combines <= 0) continue;
        const cost = combines * unitPrice;
        totalGoldCost += cost;
        if (!isUnlimited) {
          remainingGold -= cost;
        }
      }
      let need = combines * needPer;
      for (const b of bucket) {
        if (need <= 0) break;
        const take = Math.min(b.rem, need);
        b.rem -= take;
        need -= take;
        consumeQtyById.set(b.id, (consumeQtyById.get(b.id) || 0) + take);
      }
      outCountByMid.set(nextM, (outCountByMid.get(nextM) || 0) + combines);
      totalCombined += combines;
    }

    if (totalCombined === 0) {
      if (blockedByGold) {
        return err("Không đủ Vàng để hợp đá");
      }
      return err("Không đủ đá cùng loại cùng cấp để hợp nhanh");
    }

    if (totalGoldCost > 0) {
      const [paid, goldAvatar] = spend_currency(conn, playerId, "gold", totalGoldCost);
      if (!paid) {
        return err("Không đủ Vàng để hợp đá");
      }
      mergeAvatarDiff(curAvatar, goldAvatar);
    }

    const cBatch = consumeStackedEntityBatch(conn, playerId, "Gem", consumeQtyById, {
      stateObj: gemsState,
      autoSave: false,
      avatar: curAvatar,
    });
    _save(conn, playerId, "gems", gemsState);
    const createdDisplay = [];
    for (const [nextM, qty] of outCountByMid.entries()) {
      const granted = grantStackedEntity(conn, playerId, "Gem", nextM, qty, { avatar: curAvatar });
      if (granted.item) {
        createdDisplay.push({ ...granted.item, Num: qty, Count: qty });
      }
    }
    const freshState = _state(conn, playerId, "gems", () => ({ GemInfo: [] }));
    return ok(
      {
        ConsumeList: cBatch.depletedIds,
        BaseGetGameResourceList: [{ Gem: createdDisplay }],
        GemInfo: _list(freshState.GemInfo),
      },
      curAvatar
    );
  }

  if (key === "gem.equiponekeycompose" || key === "gem.treasurecompose") {
    return err("Tính năng hợp này chưa được hỗ trợ");
  }

  if (key === "gem.testadd") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const value = arg(dataList, 0, {});
    const item = _dict(value);
    const rawModel = item.GemModelId ?? item.ModelId ?? value;
    const model = typeof rawModel === "number" || typeof rawModel === "string" ? Number(rawModel) : NaN;
    if (!Number.isSafeInteger(model) || model <= 0) {
      return err("ID mẫu đá không hợp lệ");
    }
    const count = Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, _int(item.Num ?? 1)));
    const state = _state(conn, playerId, "gem", () => ({}));
    const inventory = _dict(state.Inventory);
    inventory[model] = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, _int(inventory[model], 0)) + count);
    state.Inventory = inventory;
    _save(conn, playerId, "gem", state);
    return ok({
      ConsumeList: [],
      GemInfo: inventory,
      WarfarespiritInfo: _list(
        _state(conn, playerId, "warfarespirit", () => ({})).Items ?? []
      ),
    }, curAvatar);
  }

  return null;
}
