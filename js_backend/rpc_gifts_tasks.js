import { defaultRewardCenter, firstChargeDone, syncFirstChargeGifts } from "./first_charge.js";
import { nowTs, uuid4 } from "./runtime_env.js";
import { getPaymentConfig } from "./vietqr_engine.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as admin_engine from "./admin_engine.js";
import * as noel_lamps from "./noel_lamps.js";
import { addBattlePassCredit, recordBattlePassProgress } from "./battle_pass.js"; // Chiến Lệnh
import { careState } from "./kc_bonus.js";
import {
  check_bag_capacity_for_rewards,
  err,
  grant_reward_list,
  hydrate_reward_groups,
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
    SendPlayerId: "90000000",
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
    if (!Number(entry.ResourceTypeSub)) {
      const rawMid = entry.ModelId ?? entry.EquipModelId ?? entry.TreasureModelId ?? entry.HeroModelId ?? 0;
      const mid = Number.isFinite(Number(rawMid)) ? Math.trunc(Number(rawMid)) : 0;
      if (mid >= 10000000 && mid <= 99999999) {
        // Suy ra ResourceTypeSub từ modelId 8 chữ số khi bị thiếu hoặc bằng 0
        const derived = Math.floor(mid / 10000);
        if (derived === 1201 || (derived >= 1301 && derived <= 1304) || derived === 1401 || derived === 1402) {
          entry.ResourceTypeSub = derived;
        }
      }
    }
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
    } else if (resource_type === 1503 || resource_type === 1504 || (Number(entry.ModelId) >= 15030000 && Number(entry.ModelId) < 15050000)) {
      category = "TreasureDebris";
      entry.TreasureDebrisModelId = entry.TreasureDebrisModelId ?? entry.ModelId ?? 0;
      entry.GoodsModelId = entry.GoodsModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 1801) {
      category = "Zhenjue";
      entry.ZhenjueModelId = entry.ZhenjueModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 1901) {
      category = "Fashion";
      entry.FashionModelId = entry.FashionModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 2000 || (Number(entry.ModelId) >= 20000000 && Number(entry.ModelId) < 20010000)) {
      category = "Gem";
      entry.GemModelId = entry.GemModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 2401) {
      category = "Pet";
      entry.PetModelId = entry.PetModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 2403 || resource_type === 2404 || resource_type === 2602 || resource_type === 2702) {
      category = "PlayerAttr";
    } else if (resource_type === 2502 || (Number(entry.ModelId) >= 25020000 && Number(entry.ModelId) < 25030000)) {
      category = "WarfarespiritInfo";
      entry.WarfarespiritModelId = entry.WarfarespiritModelId ?? entry.ModelId ?? 0;
    } else if (resource_type === 2701 || (Number(entry.ModelId) >= 27010000 && Number(entry.ModelId) < 27020000)) {
      category = "RebornGoods";
      entry.RebornGoodsModelId = entry.RebornGoodsModelId ?? entry.ModelId ?? 0;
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
  const bagCheck = check_bag_capacity_for_rewards(conn, player_id, grouped);
  if (!bagCheck.ok) {
    return err(bagCheck.error);
  }
  const avatar = _grant(conn, player_id, grouped, ctx);
  response.BaseGetGameResourceList = hydrate_reward_groups(grouped, avatar);
  save_feature_state(conn, player_id, feature, state);
  return ok(response, avatar);
}

function _player_level(conn, player_id) {
  const row = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
  return row ? Math.max(1, Number(row[0] ?? row.lv ?? 1)) : 1;
}

function _daily_day_index(now = nowTs()) {
  // Use UTC+7 (Vietnam midnight) for daily reset consistency
  return Math.floor((Number(now || nowTs()) + 25200) / 86400);
}

function _normalize_daily_state(conn, player_id, now = nowTs()) {
  const feature = "daily_tasks";
  const day = _daily_day_index(now);
  const pLv = _player_level(conn, player_id);
  let state = load_feature_state(
    conn,
    player_id,
    feature,
    () => apk_story_fap_engine.build_daily_tasks_for_level(day, pLv)
  );
  let dirty = false;

  if (!state || typeof state !== "object" || Number(state.Day) !== day) {
    state = apk_story_fap_engine.build_daily_tasks_for_level(day, pLv);
    dirty = true;
  }

  const existingTasks = Array.isArray(state.TasksInfo) ? state.TasksInfo : [];
  if (existingTasks.length === 0 || (state.RewardInfo ?? []).length < 5) {
    const template = apk_story_fap_engine.build_daily_tasks_for_level(day, pLv);
    const templateTasks = Array.isArray(template.TasksInfo) ? template.TasksInfo : [];
    const oldById = new Map();
    for (const row of existingTasks) {
      if (row && row.Id !== undefined) oldById.set(Number(row.Id), row);
    }
    for (const task of templateTasks) {
      const old = oldById.get(Number(task.Id));
      if (old) {
        const oldNum = Math.max(0, Number(old.Num ?? old.ReachedNum ?? 0));
        const need = Math.max(1, Number(task.NeedReachedNum ?? old.NeedReachedNum ?? 1));
        task.Num = Math.min(need, oldNum);
        task.ReachedNum = task.Num;
        task.Status = Number(old.Status ?? 0);
        task.CanDrawCredit = Boolean(old.CanDrawCredit);
      }
    }
    const oldChests = new Map();
    for (const row of state.RewardInfo ?? []) {
      if (row && (row.Id !== undefined || row.NeedCredit !== undefined)) {
        oldChests.set(Number(row.NeedCredit ?? row.Id), row);
      }
    }
    for (const chest of template.RewardInfo ?? []) {
      const old = oldChests.get(Number(chest.NeedCredit ?? chest.Id));
      if (old) {
        chest.Status = Number(old.Status ?? 0);
      }
    }
    template.TotalCredit = Math.max(0, Number(state.TotalCredit ?? 0));
    state = template;
    dirty = true;
  }

  let hasClaimable = false;
  for (const task of state.TasksInfo ?? []) {
    const need = Math.max(1, Number(task.NeedReachedNum ?? 1));
    let num = Math.max(0, Number(task.Num ?? task.ReachedNum ?? 0));
    if (num > need) num = need;
    if (Number(task.Num) !== num) {
      task.Num = num;
      dirty = true;
    }
    if (Number(task.ReachedNum) !== num) {
      task.ReachedNum = num;
      dirty = true;
    }

    const curStatus = Number(task.Status ?? 0);
    const curCanDraw = Boolean(task.CanDrawCredit);
    if (curStatus === 1 && !curCanDraw) {
      // Already claimed: keep completed + claimed
      if (task.Num < need) {
        task.Num = need;
        task.ReachedNum = need;
        dirty = true;
      }
    } else if (num >= need) {
      // Reached target and waiting for claim
      if (curStatus !== 1 || !curCanDraw) {
        task.Status = 1;
        task.CanDrawCredit = true;
        dirty = true;
      }
      hasClaimable = true;
    } else {
      // In progress (fixes legacy state where CanDrawCredit was erroneously initialized true at Num=0)
      if (curStatus !== 0 || curCanDraw) {
        task.Status = 0;
        task.CanDrawCredit = false;
        dirty = true;
      }
    }
  }

  state.TotalCredit = Math.max(0, Number(state.TotalCredit ?? 0));
  for (const chest of state.RewardInfo ?? []) {
    chest.NeedCredit ??= chest.Id;
    if (Number(chest.Status ?? 0) === 0 && state.TotalCredit >= Number(chest.NeedCredit ?? 0)) {
      chest.Status = 1;
      dirty = true;
    }
    if (Number(chest.Status ?? 0) === 1) {
      hasClaimable = true;
    }
  }

  if (dirty) {
    save_feature_state(conn, player_id, feature, state);
  }
  return { state, feature, pLv, hasClaimable };
}

function _sync_daily_explore_task(conn, player_id, feature, state, now) {
  // Bù tiến độ nhiệm vụ Tầm Ngọc (ID 17) theo số lượt thực tế trong ngày
  const day = _daily_day_index(now);
  const explore = load_feature_state(conn, player_id, "explore", () => ({}));
  if (!explore || Number(explore.LastDay) !== day) return;
  const dailyNum = Math.max(0, Math.trunc(Number(explore.DailyNum || 0)));
  if (dailyNum <= 0 || !Array.isArray(state?.TasksInfo)) return;
  const task = state.TasksInfo.find((t) => t && Number(t.Id) === 17);
  if (!task || Number(task.Status) !== 0 || dailyNum <= Number(task.Num || 0)) return;
  const need = Number(task.NeedReachedNum || 0);
  const next = need > 0 ? Math.min(need, dailyNum) : dailyNum;
  task.Num = next;
  task.ReachedNum = next;
  if (need > 0 && next >= need) {
    task.Status = 1;
    task.CanDrawCredit = true;
  }
  save_feature_state(conn, player_id, feature, state);
}

function _daily_rpc(conn, player_id, method, args, ctx, now) {
  const { state, feature, pLv } = _normalize_daily_state(conn, player_id, now);
  _sync_daily_explore_task(conn, player_id, feature, state, now);

  const buildValue = () => ({
    TasksInfo: state.TasksInfo,
    TotalCredit: state.TotalCredit,
    RewardInfo: state.RewardInfo,
    RPlayerLv: pLv,
  });

  if (method === "getdaliytaskinfo") {
    return ok(buildValue());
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
    const res = _claim(conn, player_id, feature, state, chest.ResourceList, ctx, buildValue());
    if (res[0] === 0) {
      const av = res[2] && typeof res[2] === "object" ? res[2] : {};
      const stillHasClaimable =
        state.TasksInfo.some((t) => Boolean(t.CanDrawCredit)) ||
        state.RewardInfo.some((c) => Number(c.Status ?? 0) === 1);
      av.RedDotInfo = { ...(av.RedDotInfo || {}), "3000": stillHasClaimable ? 1 : 0 };
      av.KcCare = careState(conn, player_id, now); // nhận đủ 5 rương thì hôm nay tính là một ngày chăm
      res[2] = av;
    }
    return res;
  }

  let tasks = [];
  let diamondCost = 0;
  if (method === "getcredit") {
    tasks = state.TasksInfo.filter(
      (task) =>
        task.Id === target_id &&
        (Boolean(task.CanDrawCredit) ||
          (Number(task.Status ?? 0) === 0 && Number(task.Num ?? 0) >= Number(task.NeedReachedNum ?? 1)))
    );
  } else if (method === "onekeydone") {
    tasks = state.TasksInfo.filter(
      (task) => task.Id === target_id && (Number(task.Status ?? 0) === 0 || Boolean(task.CanDrawCredit))
    );
    if (tasks.length > 0 && Number(tasks[0].Status ?? 0) === 0) {
      diamondCost = 10;
    }
  } else if (method === "onekeyalldone") {
    tasks = state.TasksInfo.filter(
      (task) => Number(task.Status ?? 0) === 0 || Boolean(task.CanDrawCredit)
    );
    if (tasks.some((task) => Number(task.Status ?? 0) === 0)) {
      diamondCost = 200;
    }
  }

  if (tasks.length === 0) {
    return err(UNAVAILABLE);
  }

  const resources = [];
  let credit = 0;
  for (const task of tasks) {
    const need = Math.max(1, Number(task.NeedReachedNum ?? 1));
    task.ReachedNum = need;
    task.Num = need;
    task.Status = 1;
    task.CanDrawCredit = false;
    resources.push(...(task.ResourceList ?? []));
    credit += Number(task.Credit ?? 0);
  }

  state.TotalCredit += credit;
  for (const chest of state.RewardInfo ?? []) {
    if (chest.Status === 0 && state.TotalCredit >= chest.NeedCredit) {
      chest.Status = 1;
    }
  }

  const rewardGroups = _group_resources(resources);
  const bagCheck = rewardGroups.length > 0 ? check_bag_capacity_for_rewards(conn, player_id, rewardGroups) : { ok: true };
  if (!bagCheck.ok) {
    return err(bagCheck.error || "Túi đồ đã đầy, không thể nhận thưởng nhiệm vụ!");
  }
  // Spend diamonds only AFTER every validation (bag capacity) has passed so a failed claim never costs the player.
  if (diamondCost > 0) {
    const [spentOk, spentAv] = spend_currency(conn, player_id, "diamond", diamondCost);
    if (!spentOk) {
      return err("Kim cương không đủ", spentAv);
    }
  }
  conn.execute("UPDATE players SET credit = COALESCE(credit, 0) + ? WHERE player_id = ?", [credit, player_id]);
  const res = _claim(conn, player_id, feature, state, resources, ctx, buildValue());
  if (res[0] === 0) addBattlePassCredit(conn, player_id, state.TotalCredit); // Điểm Chiến Lệnh: chỉ cộng khi đã nhận thành công
  const av = res[2] && typeof res[2] === "object" ? res[2] : {};
  const stillHasClaimable =
    state.TasksInfo.some((t) => Boolean(t.CanDrawCredit)) ||
    state.RewardInfo.some((c) => Number(c.Status ?? 0) === 1);
  av.RedDotInfo = { ...(av.RedDotInfo || {}), "3000": stillHasClaimable ? 1 : 0 };
  res[2] = av;
  return res;
}

const VIT_GOODS_IDS = new Set([16030006, 16030007]);
const STA_GOODS_IDS = new Set([16030008, 16030009]);

export function record_daily_task_progress(
  conn,
  player_id,
  rpc_key,
  req_data = [],
  rpc_val = null,
  diamond_spent = 0,
  now = nowTs()
) {
  if (!conn || !player_id || !rpc_key) return { updated: false, hasClaimable: false };
  const key = String(rpc_key).toLowerCase();
  if (
    key.startsWith("player.login") ||
    key === "player.newplayer" ||
    key === "player.getinitdata" ||
    key === "player.getinfo" ||
    key === "player.beat" ||
    key.startsWith("dailytaskinfo.get") ||
    key === "dailytaskinfo.drawreward"
  ) {
    return { updated: false, hasClaimable: false };
  }

  const args = Array.isArray(req_data) ? req_data : [];
  const val = rpc_val && typeof rpc_val === "object" ? rpc_val : {};
  const increments = new Map();
  const add = (taskId, delta = 1) => {
    const inc = Math.max(0, Math.trunc(Number(delta || 0)));
    if (inc > 0) {
      increments.set(taskId, (increments.get(taskId) || 0) + inc);
    }
  };

  // ID 1: 30 lần chiến Ải Thường
  if (key === "battle.fight" || key === "battle.hiautofight") {
    if (val.IsSuccess !== "False" && val.IsSuccess !== false) add(1, 1); // Xử lý chiến đấu hoặc auto chiến ải thường, không tin args
  } else if (key === "battle.confight") {
    const cnt = Math.max(1, Math.min(99, Math.trunc(Number(Array.isArray(val.ConFightResultList) && val.ConFightResultList.length > 0 ? val.ConFightResultList.length : (Array.isArray(val.BaseGetGameResourceList) && val.BaseGetGameResourceList.length > 0 ? val.BaseGetGameResourceList.length : 1)))));
    add(1, cnt); // Không tin client args, đếm dựa trên kết quả server
  } else if (key === "battle.onekeysweep") {
    add(1, Math.max(1, Math.trunc(Number(val.FightCount ?? 1)))); // Dùng FightCount từ server, không dùng args
  }

  // ID 2: 3 lần chiến Ải Tinh Anh
  if (key === "elitebattle.fight") {
    if (val.IsSuccess !== "False" && val.IsSuccess !== false && val.Replay !== true) add(2, 1); // Chỉ tính khi thành công và không phải replay
  } else if (key === "elitebattle.confight") {
    if (val.IsSuccess !== "False" && val.Replay !== true) {
      const cnt = Math.max(0, Math.min(99, Math.trunc(Number(val.FightCount) || 0)));
      if (cnt > 0) add(2, cnt);
    }
  }

  // ID 3: 5 lần Đoạt Bảo
  if (key === "treasureloot.treasureloot") {
    if (val.IfTargetCanLoot !== 0) add(3, 1);
  } else if (key === "treasureloot.treasurelootforcount") {
    const cnt = Array.isArray(val.ChoiceGameResource) && val.ChoiceGameResource.length > 0
      ? val.ChoiceGameResource.length
      : Math.max(1, Math.trunc(Number(args[1] ?? 5)));
    add(3, cnt);
  } else if (key === "treasureloot.treasurelootforonekey") {
    const cnt = Number(val.AttemptCount || val.TotalLootCount || (Array.isArray(val.ChoiceGameResource) ? val.ChoiceGameResource.length : 0) || 5);
    add(3, Math.max(1, Math.trunc(cnt)));
  }

  // ID 4: 1 lần thắp sao Ngộ Đạo
  if (
    key === "lightenstar.lightenstar" ||
    key === "lightenstar.lightenstarforonekey" ||
    key === "lightenstar.lighten"
  ) {
    add(4, 1);
  }

  // ID 5: 5 lần Quyết Đấu
  if (key === "pvp.pvpfight" || key === "pvp.fight") {
    add(5, 1);
  } else if (key === "pvp.pvpfightforonekey" || key === "pvp.confight") {
    add(5, Math.max(1, Math.trunc(Number(val.FightCount ?? val.Count ?? args[1] ?? 5))));
  }

  // ID 6: 3 lần Đấu Võ
  if (key === "gddh.rankwrestlerace" || key === "pvpinter.fightformatch" || key === "pvpinter.fightforuping") {
    add(6, 1);
  } else if (key === "gddh.onekeychallenge") {
    // Ưu tiên FightResultList, tiếp theo FightCount từ server, cuối cùng mặc định 3
    const serverCnt = Math.trunc(Number(val.FightCount || 0));
    const cnt = Array.isArray(val.FightResultList) && val.FightResultList.length > 0
      ? val.FightResultList.length
      : (serverCnt > 0 ? serverCnt : 3);
    add(6, cnt);
  }

  // ID 7: 4 lần khiêu chiến Yêu Vương
  if (key === "bossbattle.fight" || key === "crusadeinfo.fight") {
    add(7, 1);
  } else if (key === "bossbattle.confight") {
    add(7, Math.max(1, Math.trunc(Number(args[1] ?? 4))));
  }

  // ID 8: 5 lần Ước (GoddessKiss / Xhzw)
  if (key === "xhzw.xhzwturn") {
    add(8, 1);
  } else if (key === "xhzw.receiverewardforonekey") {
    add(8, Math.max(1, Math.trunc(Number(val.TurnCount ?? args[0] ?? 5))));
  }

  // ID 9: 1 lần khiêu chiến Kho Vàng (GGZJ)
  if (key === "ggzj.fight" || key === "ggzj.confight") {
    add(9, 1);
  }

  // ID 10: Cung cấp 1 Lính Thuê cho Công Hội
  if (key === "guild.guildshare" || key === "teambattleholdinfo.herohold") {
    add(10, 1);
  }

  // ID 11: Tặng Hoạt Lực cho 10 người bạn
  if (
    key === "friend.sendsta" ||
    key === "friend.sendandgetsta" ||
    key === "friend.givefriendsta" ||
    key === "friendmessage.sendfriendsta"
  ) {
    add(11, 1);
  } else if (key === "friend.batchsendfriendsta" || key === "friendmessage.batchsendfriendsta") {
    const cnt = Array.isArray(args[0]) ? args[0].length : 5;
    add(11, Math.max(1, cnt));
  } else if (key === "friend.batchreceiveandsendsta" || key === "friendmessage.batchreceiveandsendsta") {
    const cnt = Array.isArray(val.SendPlayerIds) ? val.SendPlayerIds.length : (Array.isArray(args[0]) ? args[0].length : 5);
    add(11, Math.max(1, cnt));
  } else if (
    key === "friend.onekeysendsta" ||
    key === "friend.onekeysendandgetsta" ||
    key === "friend.onekeygivesta"
  ) {
    add(11, 10);
  }

  // ID 12: 1 lần tăng cấp Điện Tứ Hồn
  if (key === "glory.glorylvup" || key === "glory.glorylvupforonekey" || key === "glory.glorylvupformax") {
    add(12, 1);
  }

  // ID 13 & ID 22: 5 lần mua Thể Lực / Hoạt Lực
  if (key === "shopgoods.buygoods") {
    const mid = Math.trunc(Number(val.GoodsModelId ?? args[0] ?? 0));
    const cnt = Math.max(1, Math.trunc(Number(args[1] ?? 1)));
    if (VIT_GOODS_IDS.has(mid)) add(13, cnt);
    if (STA_GOODS_IDS.has(mid)) add(22, cnt);
  }

  // ID 15: 1 lần xây dựng Công Hội
  if (
    key === "guild.guildbuild" ||
    key === "guild.guildbuildinglvup" ||
    key === "guild.guildcontribute"
  ) {
    add(15, 1);
  }

  // ID 16: 3 lần Chiêu Tài
  if (key === "zcsf.zc" || key === "timedmoneytree.shaketree" || key === "timedmoneytree.buy") {
    add(16, 1);
  }

  // ID 17: 40 lần Tầm Ngọc (Explore)
  if (key === "explore.explore") {
    add(17, 1);
  } else if (key === "explore.onekeyexplore") {
    // Chỉ đếm ExploreCount từ server, bỏ qua args client và mặc định 10
    const cnt = Math.trunc(Number(val.ExploreCount || 0));
    if (cnt > 0) add(17, cnt);
  }

  // ID 21: 1 lần khiêu chiến Mộ Thần Binh
  if (key === "bddinfo.fight" || key === "bddinfo.onekeythreestar" || key === "bddinfo.onekeymax") {
    add(21, 1);
  }

  // ID 23: Dùng 300 Kim Cương
  if (diamond_spent > 0) {
    add(23, diamond_spent);
  }

  // ID 24: 1 lần mua tại Shop Bí Ẩn (MysteryShop thường)
  if (key === "mysteryshop.mysteryshopbuygoods" || key === "mysteryshop.buygoods") {
    add(24, 1);
  }

  // ID 26: 1 lần mua tại Shop Giờ Vàng (Trader / Senior / SVIP MysteryShop)
  if (
    key === "traderinfo.buygoods" ||
    key === "mysteryshop.seniormysteryshopbuygoods" ||
    key === "mysteryshop.svipmysteryshopbuygoods" ||
    key === "mysteryshopsenior.mysteryshopbuygoods" ||
    key === "mysteryshopsvip.mysteryshopbuygoods"
  ) {
    add(26, 1);
  }

  // ID 27: 1 lần cường hóa Trang Bị (Equip / Treasure)
  if (
    key === "equip.equiplvupforcount" ||
    key === "equip.onekeyequiplvup" ||
    key === "equip.equipstepup" ||
    key === "equip.equipstepupmax" ||
    key === "equip.equipcolorleadup" ||
    key === "treasure.treasurelvup" ||
    key === "treasure.treasurelvupmax" ||
    key === "treasure.treasurestepup" ||
    key === "treasure.treasurestepupmax" ||
    key === "treasure.onekeytreasurelvup"
  ) {
    add(27, 1);
  }

  // ID 28: 1 lần tăng LV Tướng
  if (
    key === "hero.herolvup" ||
    key === "hero.herolvupmax" ||
    key === "hero.herostepup" ||
    key === "hero.herostepupmax" ||
    key === "newwraith.lvup"
  ) {
    add(28, 1);
  }

  // ID 30: 1 lần khiêu chiến Kho Báu Bí Ẩn (XXBZ / Uncharted)
  if (key === "xxbz.fight" || key === "uncharted.fight" || key === "uncharted.occupy") {
    add(30, 1);
  }

  // ID 34: 1 lần tham gia phụ bản Tổ Đội
  if (
    key === "teambattleinfo.fight" ||
    key === "teambattleinfo.fightformatch" ||
    key === "teamcopyinfo.fightformatch" ||
    key === "teamhuntinfo.fight" ||
    key === "teamhuntinfo.fightformatch" ||
    key === "teamhuntinfo.fightforhighmatch" ||
    key === "guildfb.fight"
  ) {
    add(34, 1);
  }

  if (increments.size > 0) {
    try { noel_lamps.recordNoelProgress(conn, player_id, increments, now); } catch { /* Noel không được làm hỏng nhiệm vụ ngày */ }
    recordBattlePassProgress(conn, player_id, increments, now); // Cập nhật tiến độ Chiến Lệnh
  }
  if (increments.size === 0) {
    return { updated: false, hasClaimable: false };
  }

  const { state, feature } = _normalize_daily_state(conn, player_id, now);
  let changed = false;
  let newlyCompleted = false;

  for (const task of state.TasksInfo ?? []) {
    const tid = Number(task.Id);
    const delta = increments.get(tid) || 0;
    if (delta <= 0 || Number(task.Status ?? 0) !== 0) continue;

    const need = Math.max(1, Number(task.NeedReachedNum ?? 1));
    const prev = Math.max(0, Number(task.Num ?? 0));
    const next = Math.min(need, prev + delta);
    if (next !== prev) {
      task.Num = next;
      task.ReachedNum = next;
      changed = true;
    }
    if (next >= need) {
      task.Status = 1;
      task.CanDrawCredit = true;
      changed = true;
      newlyCompleted = true;
    }
  }

  if (changed) {
    save_feature_state(conn, player_id, feature, state);
  }

  const hasClaimable =
    newlyCompleted ||
    (state.TasksInfo ?? []).some((t) => Boolean(t.CanDrawCredit)) ||
    (state.RewardInfo ?? []).some((c) => Number(c.Status ?? 0) === 1);

  return { updated: changed, hasClaimable };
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
    state.NeedReachedNum ??= 1;
    state.ResourceList = apk_story_fap_engine.reward_dict_to_flat_list(
      apk_story_fap_engine.get_online_reward_for_level(
        _player_level(conn, player_id),
        state.NeedReachedNum
      )
    );
    if (key === "onlinereward.onlinerewardinfo") {
      return ok({ OnlineRewardInfo: state });
    }
    if (
      state.CooledTime > now ||
      state.ResourceList.length === 0 ||
      !Number.isSafeInteger(state.NeedReachedNum) ||
      state.NeedReachedNum >= Number.MAX_SAFE_INTEGER
    ) {
      return err(UNAVAILABLE);
    }
    const resources = state.ResourceList;
    state.NeedReachedNum += 1;
    state.CooledTime = now + state.NeedReachedNum * 60;
    state.ResourceList = apk_story_fap_engine.reward_dict_to_flat_list(
      apk_story_fap_engine.get_online_reward_for_level(
        _player_level(conn, player_id),
        state.NeedReachedNum
      )
    );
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
    const chargeState = load_feature_state(conn, player_id, "player_charge_events", () => ({}));
    const info = syncFirstChargeGifts(conn, player_id, chargeState, getPaymentConfig(conn).pricesVnd);
    if (method === "chargeinfo") return ok(info, { IfCharge: firstChargeDone(info.DrawNums) ? 1 : 0 });

    const amount = _integer(args, 0);
    if (Object.hasOwn(info.TierPricesVnd, amount) && info.DrawNums.some((drawn) => Number(drawn) === amount)) {
      return err("Mốc quà này đã được xử lý.");
    }
    return err(UNAVAILABLE);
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
        if (!Array.isArray(task.DrawNumList)) task.DrawNumList = [];
        const drawn_list = task.DrawNumList;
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
    const modelId = _integer(args, 0);
    const row = rows[modelId];
    const threshold = _integer(args, 1);
    if (
      !row ||
      threshold === null ||
      !Number.isFinite(row.ReachedNum) ||
      threshold > row.ReachedNum ||
      row.DrawNumList.includes(threshold)
    ) {
      return err(UNAVAILABLE);
    }
    const matched = Array.isArray(row.RewardList)
      ? row.RewardList.find((r) => Number(r?.NeedReachedNum) === threshold)
      : undefined;
    if (!matched) {
      return err(UNAVAILABLE);
    }
    row.DrawNumList.push(threshold);
    let claimRewards = null;
    if (modelId !== LEVEL_TASK_ID && Array.isArray(matched.ResourceList) && matched.ResourceList.length > 0) {
      claimRewards = matched.ResourceList;
    }
    if (!claimRewards) {
      claimRewards = apk_story_fap_engine.reward_dict_to_flat_list(
        apk_story_fap_engine.get_early_task_reward_for_level(_player_level(conn, player_id), threshold)
      );
    }
    return _claim(
      conn,
      player_id,
      feature,
      state,
      claimRewards,
      ctx
    );
  }

  if (module === "reward" && ["rewars", "drawgiftbags"].includes(method)) {
    const feature = "reward_center";
    let rows = load_feature_state(conn, player_id, feature, () => defaultRewardCenter(now));
    if (!Array.isArray(rows)) {
      rows = [];
    }
    const merged = admin_engine.mergeGlobalRewardsForPlayer(conn, player_id, rows);
    if (merged.changed) {
      rows = merged.rows;
      save_feature_state(conn, player_id, feature, rows);
    }
    if (method === "rewars") {
      return ok(rows, { RedDotInfo: { "2400": rows.length > 0 ? 1 : 0 } });
    }
    const rawArg0 = args.length === 1 ? args[0] : null;
    if (
      (Array.isArray(rawArg0) && rawArg0.length === 0) ||
      (rawArg0 && typeof rawArg0 === "object" && !Array.isArray(rawArg0) && Object.keys(rawArg0).length === 0)
    ) {
      return err("Hiện không có phần quà nào để nhận", null, -1);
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
    if (status === 0) {
      avatar.RedDotInfo = { "2400": state.length > 0 ? 1 : 0 };
    }
    return [status, value, avatar, message];
  }


  if (module === "playeremail" && ["getemailsbypage", "deleteemail"].includes(method)) {
    const feature = "player_email";
    let rows = load_feature_state(conn, player_id, feature, () => [_welcome_mail(now)]);
    if (!Array.isArray(rows)) {
      rows = [];
    }
    const mergedEmails = admin_engine.mergeGlobalEmailsForPlayer(conn, player_id, rows);
    if (mergedEmails.changed) {
      rows = mergedEmails.rows;
      save_feature_state(conn, player_id, feature, rows);
    }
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
    if (
      (args.length !== 1 && args.length !== 2) ||
      args.some((arg, index) => typeof arg !== "string" || arg.length > (index === args.length - 1 ? 2000 : 128))
    ) {
      return err(INVALID_ARGS);
    }
    const question = args[args.length - 1].trim();
    if (!question) {
      return err(INVALID_ARGS);
    }
    history = history.slice(-99);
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


  return null;
}
