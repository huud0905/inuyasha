import {
  load_feature_state,
  save_feature_state,
  parse_resource_str_to_reward,
  check_bag_capacity_for_rewards,
  grant_reward_list,
  hydrate_reward_groups,
  ok,
  err,
} from "./rpc_common.js";
import { rewardTable } from "./event_rewards.js";
import { nowTs } from "./runtime_env.js";
import { feature2027On } from "./feature_2027.js";

// Hằng số sự kiện người chơi trở lại
const AWAY_SEC = 14 * 86400;
const NEED_LV = 30;
const AGAIN_SEC = 60 * 86400;
const WINDOW_SEC = 14 * 86400;
const DAYS = 7;
const COMEBACK_RED_ID = "7703";
const FEATURE = "comeback";

// Tính ngày theo giờ VN (UTC+7)
function vnDay(now) {
  return Math.floor((now + 25200) / 86400);
}

// Tải trạng thái tính năng comeback
function loadState(conn, playerId) {
  const st = load_feature_state(conn, playerId, FEATURE, () => ({}));
  if (!st || typeof st !== "object") {
    return { At: 0, Back: 0, Claims: 0, LastDay: -1 };
  }
  return {
    At: Number(st.At) || 0,
    Back: Number(st.Back) || 0,
    Claims: Number(st.Claims) || 0,
    LastDay: typeof st.LastDay === "number" ? st.LastDay : -1,
  };
}

// Ghi nhận sự kiện đăng nhập lại sau thời gian rời game
export function noteReturn(conn, playerRow, now = nowTs()) {
  try {
    if (!feature2027On(now)) return false;
    if (!playerRow) return false;
    const lv = Number(playerRow.lv);
    if (isNaN(lv) || lv < NEED_LV) return false;
    const last = Number(playerRow.last_login_time);
    if (!last || last <= 0) return false;
    if (now - last < AWAY_SEC) return false;

    const playerId = playerRow.player_id;
    if (!playerId) return false;

    // Phiên treo lâu ngày: vẫn đang chơi thì không tính là quay lại
    const tracker = load_feature_state(conn, playerId, "login_tracker", () => ({})) || {};
    if (Number(tracker.LastDay) > 0 && vnDay(now) - Number(tracker.LastDay) < 14) return false;

    const state = loadState(conn, playerId);
    if (state.At !== 0 && now - state.At < AGAIN_SEC) return false;

    const newState = { At: now, Back: 0, Claims: 0, LastDay: -1 };
    save_feature_state(conn, playerId, FEATURE, newState);
    return true;
  } catch {
    return false;
  }
}

// Kiểm tra sự kiện comeback còn hiệu lực hay không
export function comebackActive(state, now) {
  if (!state || !(state.At > 0)) return false;
  if (now >= state.At + WINDOW_SEC) return false;
  if (state.Back === 1 && state.Claims >= DAYS) return false;
  return true;
}

// Trạng thái chấm đỏ của sự kiện
export function comebackRedDot(conn, playerId, now = nowTs()) {
  try {
    if (!feature2027On(now)) return 0;
    const state = loadState(conn, playerId);
    if (!comebackActive(state, now)) return 0;
    const today = vnDay(now);
    if (state.Back === 0 || (state.Claims < DAYS && state.LastDay !== today)) {
      return 1;
    }
    return -1;
  } catch {
    return 0;
  }
}

// Xử lý RPC sự kiện comeback
export function handle_comeback_rpc(conn, player_id, key, args, ctx) {
  if (typeof key !== "string" || !key.startsWith("oldplayer.")) return null;
  if (!player_id) return err("Chưa đăng nhập");

  const now = nowTs();
  const table = rewardTable(conn, "comeback.gifts");
  const state = loadState(conn, player_id);

  if (!feature2027On(now) || !comebackActive(state, now)) {
    if (key === "oldplayer.getinfo") {
      return ok({
        Config: [],
        OldPlayerInfo: {
          IsOldPlayer: false,
          CurrentDay: 1,
          OpenDay: 0,
          BackTime: 0,
          EndTime: 0,
          IsReceiveBackReward: true,
          IsReceiveDailyReward: true,
        },
      });
    }
    return err("Bạn không có quà quay lại");
  }

  const today = vnDay(now);

  const getRewardStr = (day) => {
    if (!Array.isArray(table)) return "";
    const row = table.find((r) => Number(r.Day) === day);
    return row && typeof row.Reward === "string" ? row.Reward : "";
  };

  const buildInfo = () => {
    const cur = state.LastDay === today ? state.Claims : Math.min(DAYS, state.Claims + 1);
    return {
      IsOldPlayer: true,
      CurrentDay: Math.max(1, cur),
      OpenDay: DAYS,
      BackTime: state.At,
      EndTime: state.At + WINDOW_SEC,
      IsReceiveBackReward: state.Back === 1,
      IsReceiveDailyReward: state.Claims >= DAYS || state.LastDay === today,
    };
  };

  if (key === "oldplayer.getinfo") {
    const config = [];
    const day0Str = getRewardStr(0);
    for (let d = 1; d <= DAYS; d++) {
      config.push({ Days: d, RewardType: 1, Reward: day0Str });
      config.push({ Days: d, RewardType: 2, Reward: getRewardStr(d) });
    }
    const red = comebackRedDot(conn, player_id, now);
    return ok(
      {
        Config: config,
        OldPlayerInfo: buildInfo(),
      },
      {
        RedDotInfo: { [COMEBACK_RED_ID]: red },
      }
    );
  }

  if (key === "oldplayer.receivebackreward") {
    if (state.Back === 1) {
      return err("Quà trở về đã nhận rồi");
    }
    const rewardStr = getRewardStr(0);
    const group = parse_resource_str_to_reward(rewardStr);
    const groups = group ? [group] : [];
    const bagCheck = check_bag_capacity_for_rewards(conn, player_id, groups);
    if (!bagCheck || !bagCheck.ok) {
      return err((bagCheck && bagCheck.error) || "Túi đồ đã đầy");
    }
    state.Back = 1;
    save_feature_state(conn, player_id, FEATURE, state);
    const avatar = grant_reward_list(conn, player_id, groups, ctx) || {};
    const hydrated = hydrate_reward_groups(groups, avatar);
    const red = comebackRedDot(conn, player_id, now);
    return ok(
      {
        BaseGetGameResourceList: hydrated,
        OldPlayerInfo: buildInfo(),
      },
      {
        ...avatar,
        RedDotInfo: {
          ...(avatar.RedDotInfo || {}),
          [COMEBACK_RED_ID]: red,
        },
      }
    );
  }

  if (key === "oldplayer.receivedailyreward") {
    if (state.Claims >= DAYS) {
      return err("Bạn đã nhận đủ 7 ngày quà");
    }
    if (state.LastDay === today) {
      return err("Hôm nay bạn đã nhận quà rồi, mai quay lại nhé");
    }
    const nextDay = state.Claims + 1;
    const rewardStr = getRewardStr(nextDay);
    const group = parse_resource_str_to_reward(rewardStr);
    const groups = group ? [group] : [];
    const bagCheck = check_bag_capacity_for_rewards(conn, player_id, groups);
    if (!bagCheck || !bagCheck.ok) {
      return err((bagCheck && bagCheck.error) || "Túi đồ đã đầy");
    }
    state.Claims += 1;
    state.LastDay = today;
    save_feature_state(conn, player_id, FEATURE, state);
    const avatar = grant_reward_list(conn, player_id, groups, ctx) || {};
    const hydrated = hydrate_reward_groups(groups, avatar);
    const red = comebackRedDot(conn, player_id, now);
    return ok(
      {
        BaseGetGameResourceList: hydrated,
        OldPlayerInfo: buildInfo(),
      },
      {
        ...avatar,
        RedDotInfo: {
          ...(avatar.RedDotInfo || {}),
          [COMEBACK_RED_ID]: red,
        },
      }
    );
  }

  return err("Yêu cầu không hợp lệ");
}
