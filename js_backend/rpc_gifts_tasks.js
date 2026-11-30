import { nowTs, uuid4 } from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as admin_engine from "./admin_engine.js";
import {
  err,
  grant_reward_list,
  load_feature_state,
  ok,
  save_feature_state,
  spend_currency,
} from "./rpc_common.js";

const DIAMOND = 1111;
const GOLD = 1112;
const GOODS = 1605;
const EXP = 1101;
const GIFT_GOODS_ID = 16050001;
const WELCOME_GIFT_ID = "10000000-0000-0000-0099-000000000001";
const WELCOME_MAIL_ID = "10000000-0000-0000-0099-000000000002";
const LEVEL_TASK_ID = 2623;

const DAILY_TASKS = [
  [1, 1, 10, 1000, 20],
  [2, 1, 20, 2000, 40],
  [3, 1, 30, 3000, 60],
];
const DAILY_CHESTS = [
  [20, 1],
  [40, 2],
  [60, 3],
];

const INVALID_ARGS = "Tham số không hợp lệ";
const UNAVAILABLE = "Phần thưởng chưa thể nhận";

function _resource(resource_type, count, model_id = 0) {
  return { ResourceTypeSub: resource_type, ModelId: model_id, Count: count };
}

function _welcome_resources() {
  return [
    _resource(DIAMOND, 50),
    _resource(GOLD, 10000),
    _resource(GOODS, 5, GIFT_GOODS_ID),
  ];
}

function _online_default(now) {
  return {
    CooledTime: now - 1,
    NeedReachedNum: 1,
    ResourceList: [_resource(GOODS, 10, GIFT_GOODS_ID), _resource(DIAMOND, 20)],
  };
}

function _daily_default(day) {
  return {
    Day: day,
    TotalCredit: 0,
    TasksInfo: DAILY_TASKS.map(([task_id, target, credit, gold, exp]) => ({
      Id: task_id,
      ReachedNum: 0,
      Num: 0,
      CanDrawCredit: false,
      NeedReachedNum: target,
      Credit: credit,
      Status: 0,
      ResourceList: [_resource(GOLD, gold), _resource(EXP, exp)],
    })),
    RewardInfo: DAILY_CHESTS.map(([credit, count]) => ({
      Id: credit,
      NeedCredit: credit,
      Status: 0,
      ResourceList: [_resource(GOODS, count, GIFT_GOODS_ID)],
    })),
  };
}

function _welcome_mail(now) {
  return {
    Id: WELCOME_MAIL_ID,
    Type: 1,
    SubModuleId: 0,
    IsFriend: 0,
    HeadImageId: 12011005,
    FashionModelId: 0,
    SendPlayerId: "00000000-0000-4000-8000-000000010001",
    SendPlayerName: "Hệ Thống",
    Subject: "Chào mừng tân thủ",
    Content: "Chúc bạn chơi game vui vẻ!",
    SendTime: now,
  };
}

function _integer(args, index, minimum = 1) {
  if (index >= args.length) {
    return null;
  }
  const value = args[index];
  if (typeof value === "number" && Number.isInteger(value) && value >= minimum) {
    return value;
  }
  return null;
}

function _id_list(args) {
  if (args.length !== 1 || !Array.isArray(args[0])) {
    return null;
  }
  if (args[0].some((value) => typeof value !== "string" || value === "")) {
    return null;
  }
  return new Set(args[0]);
}

function _group_resources(resources) {
  const group = {};
  for (const resource of resources) {
    const entry = { ...resource };
    let count = entry.Count;
    if (count === undefined) {
      count = entry.Num;
    }
    entry.Count = count;
    entry.Num = count;
    const resource_type = entry.ResourceTypeSub;
    let category;
    if (resource_type === 1201) {
      category = "Hero";
      entry.HeroModelId = entry.HeroModelId ?? entry.ModelId ?? 0;
    } else if (resource_type >= 1301 && resource_type <= 1304) {
      category = "Equip";
      entry.EquipModelId = entry.EquipModelId ?? entry.ModelId ?? 0;
    } else if (resource_type >= 1401 && resource_type <= 1402) {
      category = "Treasure";
      entry.TreasureModelId = entry.TreasureModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 1801) {
      category = "Zhenjue";
      entry.ZhenjueModelId = entry.ZhenjueModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 1901) {
      category = "Fashion";
      entry.FashionModelId = entry.FashionModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 2401) {
      category = "Pet";
      entry.PetModelId = entry.PetModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 2403 || resource_type === 2404) {
      category = "PlayerAttr";
    } else if (resource_type === 2801) {
      category = "Chip";
      entry.ChipModelId = entry.ChipModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 2901) {
      category = "DemonFashion";
      entry.DemonFashionModelId = entry.DemonFashionModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 3000) {
      category = "GodindiaBig";
    } else if (resource_type === 3001) {
      category = "GodindiaSmall";
    } else if (resource_type >= 1500) {
      category = "Goods";
      if (entry.ModelId === undefined) entry.ModelId = 0;
      entry.GoodsModelId = entry.GoodsModelId ?? entry.ModelId ?? 0;
    } else {
      category = "PlayerAttr";
    }
    if (!group[category]) group[category] = [];
    group[category].push(entry);
  }
  return Object.keys(group).length > 0 ? [group] : [];
}

function _grant(conn, player_id, groups, ctx) {
  return grant_reward_list(conn, player_id, groups, ctx);
}

function _claim(conn, player_id, feature, state, resources, ctx, value = null) {
  const response = { ...(value ?? {}) };
  const grouped = _group_resources(resources);
  const avatar = _grant(conn, player_id, grouped, ctx);
  if (grouped.length > 0 && typeof avatar === "object" && avatar !== null) {
    for (const [ek, ak] of [
      ["Hero", "HeroInfo"],
      ["Equip", "EquipInfo"],
      ["Treasure", "TreasureInfo"],
    ]) {
      if (ek in grouped[0] && ak in avatar) {
        grouped[0][ek] = avatar[ak];
      }
    }
  }
  response.BaseGetGameResourceList = grouped;
  save_feature_state(conn, player_id, feature, state);
  return ok(response, avatar);
}

function _player_level(conn, player_id) {
  const row = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
  return row ? Number(row[0] ?? 0) : 0;
}

function _daily_rpc(conn, player_id, method, args, ctx, now) {
  const feature = "daily_tasks";
  const day = Math.floor(now / 86400);
  let state = load_feature_state(
    conn,
    player_id,
    feature,
    () => apk_story_fap_engine.build_daily_tasks_for_level(day, _player_level(conn, player_id))
  );
  if (state.Day !== day) {
    state = apk_story_fap_engine.build_daily_tasks_for_level(day, _player_level(conn, player_id));
    save_feature_state(conn, player_id, feature, state);
  }
  if ((state.TasksInfo ?? []).length < 5 || (state.RewardInfo ?? []).length < 5) {
    const upgraded = apk_story_fap_engine.build_daily_tasks_for_level(day, _player_level(conn, player_id));
    const old_tasks = {};
    for (const row of state.TasksInfo ?? []) {
      old_tasks[row.Id] = row;
    }
    for (const task of upgraded.TasksInfo ?? []) {
      const old = old_tasks[task.Id];
      if (old) {
        Object.assign(task, old);
      }
    }
    const old_chests = {};
    for (const row of state.RewardInfo ?? []) {
      old_chests[row.Id] = row;
    }
    for (const chest of upgraded.RewardInfo ?? []) {
      const old = old_chests[chest.Id];
      if (old) {
        Object.assign(chest, old);
      }
    }
    upgraded.TotalCredit = state.TotalCredit ?? upgraded.TotalCredit;
    state = upgraded;
    save_feature_state(conn, player_id, feature, state);
  }

  for (const task of state.TasksInfo ?? []) {
    if ("ReachedNum" in task && (task.Num ?? 0) === 0) {
      task.Num = Number(task.ReachedNum);
    }
    task.CanDrawCredit = task.Status === 0 && Number(task.Num ?? 0) >= Number(task.NeedReachedNum ?? 1);
  }
  for (const chest of state.RewardInfo ?? []) {
    chest.NeedCredit ??= chest.Id;
  }

  const value = {};
  for (const name of ["TasksInfo", "TotalCredit", "RewardInfo"]) {
    value[name] = state[name];
  }
  if (method === "getdaliytaskinfo") {
    return ok(value);
  }

  const target_id = _integer(args, 0);
  if (method !== "onekeyalldone" && target_id === null) {
    return err(INVALID_ARGS);
  }

  if (method === "drawreward") {
    const chest = state.RewardInfo.find((row) => row.NeedCredit === target_id || row.Id === target_id) ?? null;
    if (!chest || chest.Status !== 1) {
      return err(UNAVAILABLE);
    }
    chest.Status = 2;
    return _claim(conn, player_id, feature, state, chest.ResourceList, ctx, value);
  }

  const tasks = state.TasksInfo.filter(
    (task) =>
      task.Status === 0 &&
      (method === "onekeyalldone" || task.Id === target_id) &&
      (method !== "getcredit" || task.CanDrawCredit)
  );
  if (tasks.length === 0) {
    return err(UNAVAILABLE);
  }

  const resources = [];
  let credit = 0;
  for (const task of tasks) {
    const claiming_credit = task.Status === 0;
    task.ReachedNum = task.NeedReachedNum;
    task.Num = task.ReachedNum;
    if (claiming_credit) {
      task.Status = 1;
      task.CanDrawCredit = false;
      resources.push(...(task.ResourceList ?? []));
    } else {
      task.Status = 2;
      task.CanDrawCredit = false;
    }
    credit += task.Credit;
  }

  state.TotalCredit += credit;
  value.TotalCredit = state.TotalCredit;
  for (const chest of state.RewardInfo ?? []) {
    if (chest.Status === 0 && state.TotalCredit >= chest.NeedCredit) {
      chest.Status = 1;
    }
  }

  conn.execute("UPDATE players SET credit = COALESCE(credit, 0) + ? WHERE player_id = ?", [credit, player_id]);
  return _claim(conn, player_id, feature, state, resources, ctx, value);
}

export function handle_gifts_rpc(conn, player_id, key, data, ctx = null) {
  key = key.toLowerCase();
  const args = Array.isArray(data) ? data : [];
  const now = nowTs();

  if (key === "onlinereward.onlinerewardinfo" || key === "onlinereward.drawonlinereward") {
    const feature = "online_reward";
    let state = load_feature_state(
      conn,
      player_id,
      feature,
      () => _online_default(now)
    );
    state.ResourceList = apk_story_fap_engine.reward_dict_to_flat_list(
      apk_story_fap_engine.get_online_reward_for_level(
        _player_level(conn, player_id),
        state.NeedReachedNum ?? 1
      )
    );
    if (key === "onlinereward.onlinerewardinfo") {
      return ok({ OnlineRewardInfo: state });
    }
    if (state.CooledTime > now) {
      return err(UNAVAILABLE);
    }
    const resources = state.ResourceList;
    state.NeedReachedNum += 1;
    state.CooledTime = now + state.NeedReachedNum * 60;
    return _claim(
      conn,
      player_id,
      feature,
      state,
      resources,
      ctx,
      { OnlineRewardInfo: state }
    );
  }

  const dotIndex = key.indexOf(".");
  const module = dotIndex === -1 ? key : key.slice(0, dotIndex);
  const method = dotIndex === -1 ? "" : key.slice(dotIndex + 1);

  if (module === "dailytaskinfo" && ["getdaliytaskinfo", "getcredit", "onekeydone", "onekeyalldone", "drawreward"].includes(method)) {
    return _daily_rpc(conn, player_id, method, args, ctx, now);
  }

  if (module === "giftlogin" && ["signinfo", "drawgiftbox"].includes(method)) {
    const feature = "gift_login";
    let state = load_feature_state(
      conn,
      player_id,
      feature,
      () => ({
        GiftList: [...Array(7)].map((_, i) => ({ Id: i + 1, Status: i + 1 === 1 ? 1 : 0 })),
      })
    );
    if (method === "signinfo") {
      return ok({ GiftList: state.GiftList });
    }
    const day = _integer(args, 0);
    const row = state.GiftList.find((r) => r.Id === day) ?? null;
    if (!row || row.Status !== 1) {
      return err(UNAVAILABLE);
    }
    row.Status = 2;
    return _claim(
      conn,
      player_id,
      feature,
      state,
      apk_story_fap_engine.reward_dict_to_flat_list(apk_story_fap_engine.get_login_gift_reward(day)),
      ctx
    );
  }

  if (module === "giftlv" && ["lvgiftbags", "drawgiftbags"].includes(method)) {
    const feature = "lv_gifts";
    let state = load_feature_state(conn, player_id, feature, () => ({ Bags: [] }));
    let claimed_levels = state.Claimed ?? state.Bags ?? [];
    claimed_levels = claimed_levels.map((level) => Number(level));
    state.Claimed = claimed_levels;
    state.Bags = claimed_levels;
    if (method === "lvgiftbags") {
      return ok({
        Bags: apk_story_fap_engine.get_claimable_lv_bags(_player_level(conn, player_id), claimed_levels),
      });
    }
    const level = _integer(args, 0);
    const claimable = apk_story_fap_engine.get_claimable_lv_bags(_player_level(conn, player_id), claimed_levels);
    if (level === null || claimed_levels.includes(level) || !claimable.includes(level)) {
      return err(UNAVAILABLE);
    }
    claimed_levels.push(level);
    state.Claimed = claimed_levels;
    state.Bags = claimed_levels;
    return _claim(
      conn,
      player_id,
      feature,
      state,
      apk_story_fap_engine.reward_dict_to_flat_list(apk_story_fap_engine.get_lv_gift_reward(level)),
      ctx
    );
  }

  if (module === "playercharge" && ["chargeinfo", "drawchargebox"].includes(method)) {
    const feature = "player_charge";
    let state = load_feature_state(
      conn,
      player_id,
      feature,
      () => ({ ChargeNum: 0, DrawNums: [] })
    );
    if (method === "chargeinfo") {
      return ok({ ChargeNum: state.ChargeNum, DrawNums: state.DrawNums });
    }
    const amount = _integer(args, 0);
    if (amount === null || amount > state.ChargeNum || state.DrawNums.includes(amount)) {
      return err(UNAVAILABLE);
    }
    state.DrawNums.push(amount);
    const tierRewards = {
      6: [
        _resource(1606, 1, 16060019),
        _resource(1301, 1, 13010509),
        _resource(1304, 1, 13040509),
        _resource(1605, 500, 16050065),
        _resource(1603, 10, 16030008),
        _resource(1605, 1000, 16050001),
        _resource(1112, 1000000),
      ],
      30: [
        _resource(1606, 1, 16060008),
        _resource(1301, 1, 13010507),
        _resource(1302, 1, 13020507),
        _resource(1303, 1, 13030507),
        _resource(1304, 1, 13040507),
        _resource(1603, 10, 16030006),
        _resource(1112, 3000000),
      ],
      98: [
        _resource(1606, 1, 16060008),
        _resource(1606, 1, 16060009),
        _resource(1304, 1, 13040608),
        _resource(1301, 1, 13010608),
        _resource(1302, 1, 13020608),
        _resource(1303, 1, 13030608),
        _resource(1112, 3000000),
      ],
    };
    const rewards =
      tierRewards[amount] ??
      apk_full_parity_engine.resolve_charge_box_reward(_player_level(conn, player_id)) ??
      _welcome_resources();
    return _claim(
      conn,
      player_id,
      feature,
      state,
      rewards,
      ctx,
      { ChargeNum: state.ChargeNum, DrawNums: state.DrawNums }
    );
  }

  if (module === "earlytaskfinishrecord" && ["getearlytasklist", "drawearlytaskgift"].includes(method)) {
    const feature = "early_tasks";
    let state = load_feature_state(
      conn,
      player_id,
      feature,
      () => ({ drawn: [], Tasks: {} })
    );
    const lv_reached = _player_level(conn, player_id);
    const rows = {};
    rows[LEVEL_TASK_ID] = {
      EarlyTaskModelId: LEVEL_TASK_ID,
      ReachedNum: lv_reached,
      DrawNumList: state.drawn,
      RewardList: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((lv_req) => ({
        NeedReachedNum: lv_req,
        Status: state.drawn.includes(lv_req) ? 2 : lv_reached >= lv_req ? 1 : 0,
      })),
    };
    for (const [stored_id, task] of Object.entries(state.Tasks ?? {})) {
      const model_id = Number(stored_id);
      if (model_id !== LEVEL_TASK_ID) {
        const drawn_list = task.DrawNumList ?? [];
        const reached_num = task.ReachedNum;
        rows[model_id] = {
          EarlyTaskModelId: model_id,
          ReachedNum: reached_num,
          DrawNumList: drawn_list,
          RewardList: task.RewardList ?? [],
        };
      }
    }
    if (method === "getearlytasklist") {
      return ok({ EarlytaskList: Object.values(rows) });
    }
    const row = rows[_integer(args, 0)];
    const threshold = _integer(args, 1);
    if (!row || threshold === null || threshold > row.ReachedNum || row.DrawNumList.includes(threshold)) {
      return err(UNAVAILABLE);
    }
    row.DrawNumList.push(threshold);
    return _claim(
      conn,
      player_id,
      feature,
      state,
      apk_story_fap_engine.reward_dict_to_flat_list(
        apk_story_fap_engine.get_early_task_reward_for_level(_player_level(conn, player_id), threshold)
      ),
      ctx
    );
  }

  if (module === "reward" && ["rewars", "drawgiftbags"].includes(method)) {
    const feature = "reward_center";
    let rows = load_feature_state(
      conn,
      player_id,
      feature,
      () => [
        {
          Id: WELCOME_GIFT_ID,
          Title: "Quà Tân Thủ",
          Content: "Chào mừng đại hiệp gia nhập Khuyển Dạ Xoa!",
          SendTime: now,
          ResourceList: _welcome_resources(),
        },
      ]
    );
    const merged = admin_engine.mergeGlobalRewardsForPlayer(conn, player_id, rows);
    if (merged.changed) {
      rows = merged.rows;
      save_feature_state(conn, player_id, feature, rows);
    }
    if (method === "rewars") {
      return ok(rows);
    }
    const ids = _id_list(args);
    if (ids === null) {
      return err(INVALID_ARGS);
    }
    const claimed = rows.filter((row) => ids.has(row.Id));
    if (claimed.length === 0) {
      return err(UNAVAILABLE);
    }
    const remaining = rows.filter((row) => !ids.has(row.Id));
    const resources = claimed.flatMap((row) => row.ResourceList ?? []);
    const state = remaining;
    const [status, value, avatar, message] = _claim(conn, player_id, feature, state, resources, ctx);
    avatar.RedDotInfo = { "2400": state.length > 0 ? 1 : 0 };
    return [status, value, avatar, message];
  }

  if (key === "yiyuan.getinfo") {
    return ok({ EndTime: now + 1800, DrawEndTime: now + 3600 });
  }

  if (module === "playeremail" && ["getemailsbypage", "deleteemail"].includes(method)) {
    const feature = "player_email";
    let rows = load_feature_state(conn, player_id, feature, () => [_welcome_mail(now)]);
    if (method === "getemailsbypage") {
      const mail_type = args.length > 0 ? _integer(args, 0, 0) : 0;
      const page = args.length > 1 ? _integer(args, 1, 0) : 0;
      const size = args.length > 2 ? _integer(args, 2) : 10;
      if ([0, 1, 2].indexOf(mail_type) === -1 || page === null || size === null) {
        return err(INVALID_ARGS);
      }
      if (mail_type === 2) {
        return ok([]);
      }
      const matching = rows.filter((row) => mail_type === 0 || row.Type === mail_type);
      const start = page * size;
      return ok(matching.slice(start, start + size));
    }
    const ids = _id_list(args);
    if (ids === null) {
      return err(INVALID_ARGS);
    }
    const remaining = rows.filter((row) => !ids.has(row.Id));
    save_feature_state(conn, player_id, feature, remaining);
    return ok({});
  }

  if (module === "feedback" && ["gethistoryinfo", "send"].includes(method)) {
    const feature = "feedback";
    let history = load_feature_state(conn, player_id, feature, () => []);
    if (method === "gethistoryinfo") {
      return ok(history);
    }
    if ((args.length !== 1 && args.length !== 2) || args.some((arg) => typeof arg !== "string")) {
      return err(INVALID_ARGS);
    }
    const question = args[args.length - 1].trim();
    if (!question) {
      return err(INVALID_ARGS);
    }
    let player_name = ctx?.PlayerName ?? ctx?.player_name;
    if (typeof player_name !== "string" || !player_name) {
      player_name = args.length === 2 ? args[0].trim() : player_id;
    }
    const entry = {
      PlayerName: player_name,
      Question: question,
      HandlerName: "",
      Answer: "",
    };
    history.push(entry);
    save_feature_state(conn, player_id, feature, history);
    return ok(entry);
  }

  if (key === "traderinfo.getinfo") {
    return ok({ OpenDate: now + 3600 });
  }

  return null;
}
