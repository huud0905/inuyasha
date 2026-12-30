import {
  load_feature_state,
  save_feature_state,
  parse_resource_str,
  parse_resource_str_to_reward,
  check_bag_capacity_for_rewards,
  grant_reward_list,
  hydrate_reward_groups,
  spend_currency,
  ok,
  err,
} from "./rpc_common.js";
import { rewardTable } from "./event_rewards.js";
import { defaultRewardCenter } from "./first_charge.js";
import { nextNumericEntityId } from "./seq_id.js";
import * as mp from "./multiplayer_store.js";
import { nowTs } from "./runtime_env.js";
import { randomInt } from "node:crypto";
import { BATTLE_PASS_PRODUCT, getPaymentConfig } from "./vietqr_engine.js";

const FEATURE = "battle_pass";
const MAX_LEVEL = 50;
const XP_PER_LEVEL = 150; // Người chơi hoàn thành tất cả NV hàng ngày (235 điểm/ngày) và mốc tuần 1-3 sẽ đạt cấp 50 vào cuối ngày 21.
const MAX_EXP = (MAX_LEVEL - 1) * XP_PER_LEVEL;
const SEASON_DAYS = 30;
const WEEK_XP = 170;
const LEVEL_PRICE_KC = 700; // Kim Cương cho XP_PER_LEVEL điểm
const MAX_BUY_LEVELS = 10;
const VN_OFFSET = 25200;
const DAY_SEC = 86400;
const DEFAULT_START = "2027-01-01";
const REWARD_TABLE_KEY = "battlepass.rewards";
// Quà Mảnh Thần đổi theo mùa: mùa 1 là A, mùa 2 là B, mùa 3 là C, rồi quay lại A. Trong bảng quà luôn ghi món A
const GOD_SHARD_ROTATION = [16060024, 16060025, 16060005];
// Sau cấp 50: cứ đủ BOX_EXP điểm được 1 rương bí ẩn. Chỉ người đã mở Cao Cấp mới có rương
const BOX_TABLE_KEY = "battlepass.box";
const BOX_VIP_TABLE_KEY = "battlepass.boxvip";
const BOX_EXP = 150;
const BOX_OPEN_MAX = 300; // số rương tối đa mở một lần

export const BATTLE_PASS_RED_ID = "12001";

// Nhiệm vụ tuần: mở dần theo ngày của mùa (7/7/7/9 ngày), tuần đã mở làm được tới hết mùa
const WEEKS = [
  { Week: 1, FromDay: 0, Quests: [
    { Id: 11, Name: "Đạt 100 điểm nhiệm vụ ngày trong 3 ngày", Need: 3, dailyId: 0 },
    { Id: 12, Name: "Đánh 150 lượt Ải Thường", Need: 150, dailyId: 1 },
    { Id: 13, Name: "Khiêu chiến Yêu Vương 15 lần", Need: 15, dailyId: 7 },
    { Id: 14, Name: "Quyết Đấu 20 lần", Need: 20, dailyId: 5 },
    { Id: 15, Name: "Đoạt Bảo 20 lần", Need: 20, dailyId: 3 },
  ] },
  { Week: 2, FromDay: 7, Quests: [
    { Id: 21, Name: "Đánh 250 lượt Ải Thường", Need: 250, dailyId: 1 },
    { Id: 22, Name: "Khiêu chiến Ải Tinh Anh 15 lần", Need: 15, dailyId: 2 },
    { Id: 23, Name: "Đấu Võ 15 lần", Need: 15, dailyId: 6 },
    { Id: 24, Name: "Khiêu chiến Mộ Thần Binh 7 lần", Need: 7, dailyId: 21 },
    { Id: 25, Name: "Ước 25 lần", Need: 25, dailyId: 8 },
  ] },
  { Week: 3, FromDay: 14, Quests: [
    { Id: 31, Name: "Đạt 100 điểm nhiệm vụ ngày trong 5 ngày", Need: 5, dailyId: 0 },
    { Id: 32, Name: "Đánh 300 lượt Ải Thường", Need: 300, dailyId: 1 },
    { Id: 33, Name: "Khiêu chiến Yêu Vương 20 lần", Need: 20, dailyId: 7 },
    { Id: 34, Name: "Tầm Ngọc 150 lần", Need: 150, dailyId: 17 },
    { Id: 35, Name: "Quyết Đấu 30 lần", Need: 30, dailyId: 5 },
  ] },
  { Week: 4, FromDay: 21, Quests: [
    { Id: 41, Name: "Đạt 100 điểm nhiệm vụ ngày trong 6 ngày", Need: 6, dailyId: 0 },
    { Id: 42, Name: "Đánh 400 lượt Ải Thường", Need: 400, dailyId: 1 },
    { Id: 43, Name: "Khiêu chiến Mộ Thần Binh 10 lần", Need: 10, dailyId: 21 },
    { Id: 44, Name: "Đoạt Bảo 40 lần", Need: 40, dailyId: 3 },
    { Id: 45, Name: "Khiêu chiến Ải Tinh Anh 25 lần", Need: 25, dailyId: 2 },
  ] },
];

// Ngày theo giờ Việt Nam (UTC+7)
function vnDay(now) {
  return Math.floor((now + VN_OFFSET) / DAY_SEC);
}

function openQuests(season, now) {
  const d = vnDay(now) - vnDay(season.StartTime);
  const list = [];
  for (const w of WEEKS) {
    if (w.FromDay <= d) {
      list.push(...w.Quests);
    }
  }
  return list;
}

function parseStartDay(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw || "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt.getTime() / (DAY_SEC * 1000);
}

function readConfig() {
  const startDay =
    parseStartDay(process.env.INU_BATTLE_PASS_START) ??
    parseStartDay(DEFAULT_START);
  return {
    enabled: process.env.INU_BATTLE_PASS !== "0", // bật sẵn, đặt INU_BATTLE_PASS=0 để tắt
    startDay,
  };
}

function clampExp(exp) {
  return Math.max(0, Math.min(MAX_EXP, Math.floor(Number(exp) || 0)));
}

function levelOf(exp) {
  return Math.min(MAX_LEVEL, 1 + Math.floor(Math.max(0, Number(exp) || 0) / XP_PER_LEVEL));
}

// Điểm vượt cấp 50 dồn vào Over để đổi rương
function addExp(state, delta) {
  const d = Math.floor(Number(delta) || 0);
  if (d <= 0) return false;
  const total = state.Exp + d;
  if (total > MAX_EXP) {
    state.Over += (total - MAX_EXP);
    state.Exp = MAX_EXP;
  } else {
    state.Exp = total;
  }
  return true;
}

function freshState(seasonId, now) {
  return {
    Season: seasonId,
    Exp: 0,
    Over: 0,
    BoxOpened: 0,
    Premium: false,
    Free: [],
    Prem: [],
    Day: vnDay(now),
    DayXp: 0,
    CreditDay: 0,
    Counts: {},
    Done: [],
  };
}

function normalizeState(raw) {
  return {
    Season: Number(raw.Season),
    Exp: clampExp(raw.Exp),
    Over: Math.max(0, Math.floor(Number(raw.Over) || 0)),
    BoxOpened: Math.max(0, Math.floor(Number(raw.BoxOpened) || 0)),
    Premium: Boolean(raw.Premium),
    Free: Array.isArray(raw.Free) ? raw.Free.map(Number).filter(Boolean) : [],
    Prem: Array.isArray(raw.Prem) ? raw.Prem.map(Number).filter(Boolean) : [],
    Day: Number(raw.Day) || 0,
    DayXp: Number(raw.DayXp) || 0,
    CreditDay: Number(raw.CreditDay) || 0,
    Counts: raw.Counts && typeof raw.Counts === "object" ? { ...raw.Counts } : {},
    Done: Array.isArray(raw.Done) ? raw.Done.map(Number).filter(Boolean) : [],
  };
}

// Gộp các vật phẩm trùng sub + modelId
function mergeResItems(resStrings) {
  const order = [];
  const byKey = new Map();
  for (const res of resStrings) {
    if (!res) continue;
    const parts = parse_resource_str(res);
    if (!Array.isArray(parts)) continue;
    for (const p of parts) {
      const sub = Number(p.sub);
      const modelId = Number.isFinite(Number(p.modelId)) ? Number(p.modelId) : 0;
      const num = Number(p.num);
      if (!Number.isFinite(sub) || sub <= 0 || !Number.isFinite(num) || num <= 0) continue;
      const key = `${sub}:${modelId}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.num += num;
      } else {
        const item = { sub, modelId, num };
        byKey.set(key, item);
        order.push(item);
      }
    }
  }
  return order;
}

function formatResItems(items) {
  return items.map((it) => `${it.sub},${it.modelId},${it.num}`).join("||");
}

function claimable(state, table) {
  const lvl = levelOf(state.Exp);
  const freeSet = new Set(state.Free);
  const premSet = new Set(state.Prem);
  const out = [];
  for (const row of Array.isArray(table) ? table : []) {
    const id = Number(row.Id);
    if (!id || id > lvl) continue;
    if (row.Free && !freeSet.has(id)) {
      out.push({ Id: id, lane: "Free", res: row.Free });
    }
    if (state.Premium && row.Premium && !premSet.has(id)) {
      out.push({ Id: id, lane: "Prem", res: row.Premium });
    }
  }
  return out;
}

// Bảng quà 50 cấp của một mùa
function seasonRewards(conn, seasonId) {
  const rows = rewardTable(conn, REWARD_TABLE_KEY, {});
  if (!Array.isArray(rows)) return [];
  const id = GOD_SHARD_ROTATION[Math.max(0, seasonId - 1) % GOD_SHARD_ROTATION.length];
  const swap = (res) => String(res || "").split(`1606,${GOD_SHARD_ROTATION[0]},`).join(`1606,${id},`);
  return rows.map((r) => ({ ...r, Free: swap(r.Free), Premium: swap(r.Premium) }));
}

// Rương chỉ dành cho Cao Cấp. Over vẫn cộng cho mọi người, mở Cao Cấp sau thì được tính lại
function boxesLeft(state) {
  if (!state.Premium) return 0;
  return Math.max(0, Math.floor(state.Over / BOX_EXP) - state.BoxOpened);
}

function boxPool(conn, premium) {
  const read = (key) => {
    const rows = rewardTable(conn, key, {});
    return (Array.isArray(rows) ? rows : []).filter((r) => r && r.Res && Math.floor(Number(r.Weight)) > 0);
  };
  const vip = premium ? read(BOX_VIP_TABLE_KEY) : [];
  return vip.length > 0 ? vip : read(BOX_TABLE_KEY);
}

function poolWeight(pool) {
  return pool.reduce((sum, r) => sum + Math.floor(Number(r.Weight)), 0);
}

function drawBox(pool) {
  let r = randomInt(poolWeight(pool));
  for (const row of pool) {
    r -= Math.floor(Number(row.Weight));
    if (r < 0) return row.Res;
  }
  return pool[pool.length - 1].Res;
}

function redValue(info) {
  return info.CanClaim > 0 || info.BoxCount > 0 ? 1 : -1;
}

// Gửi bù quà chưa nhận của mùa trước vào khu quà; rương chưa mở thì mở hộ
function flushOldSeasonRewards(conn, playerId, oldState, now) {
  const table = seasonRewards(conn, oldState.Season);
  const pending = claimable(oldState, table);
  const res = pending.map((p) => p.res);
  const boxes = Math.min(boxesLeft(oldState), 300);
  const pool = boxes > 0 ? boxPool(conn, oldState.Premium) : [];
  for (let i = 0; i < boxes && pool.length > 0; i += 1) res.push(drawBox(pool));
  const items = mergeResItems(res);
  if (items.length === 0) return;

  const loaded = mp.loadSharedState(conn, playerId, "reward_center", () =>
    defaultRewardCenter(now),
  );
  const rows = Array.isArray(loaded) ? loaded : defaultRewardCenter(now);
  rows.unshift({
    Id: nextNumericEntityId("88"),
    Title: `Quà Chiến Lệnh mùa ${oldState.Season}`,
    Content: "Quà chưa nhận của mùa trước đã được gửi vào khu quà.",
    SendTime: now,
    ResourceList: items.map((it) => ({
      ResourceTypeSub: it.sub,
      ModelId: it.modelId,
      Count: it.num,
    })),
  });
  mp.saveSharedState(conn, playerId, "reward_center", rows);
}

function loadState(conn, playerId, season, now) {
  const raw = load_feature_state(conn, playerId, FEATURE, () => ({ __fresh: true }));
  // Chưa có dữ liệu lưu: trả về trạng thái mới, không ghi DB
  if (!raw || raw.__fresh || !Number.isFinite(Number(raw.Season))) {
    return freshState(season.Id, now);
  }

  const prev = normalizeState(raw);
  if (prev.Season !== season.Id) {
    flushOldSeasonRewards(conn, playerId, prev, now);
    const next = freshState(season.Id, now);
    save_feature_state(conn, playerId, FEATURE, next);
    return next;
  }

  // Đặt lại bộ đếm ngày trong bộ nhớ, nơi gọi sẽ lưu khi có thay đổi
  const curDay = vnDay(now);
  if (prev.Day !== curDay) {
    prev.Day = curDay;
    prev.DayXp = 0;
  }
  return prev;
}

function finishWeekly(state, quests) {
  let changed = false;
  for (const q of quests) {
    const count = Number(state.Counts[q.Id]) || 0;
    if (count >= q.Need && !state.Done.includes(q.Id)) {
      state.Done.push(q.Id);
      addExp(state, WEEK_XP);
      changed = true;
    }
  }
  return changed;
}

function buildInfo(conn, playerId, state, season, table) {
  const level = levelOf(state.Exp);
  const levelExp = level >= MAX_LEVEL ? XP_PER_LEVEL : state.Exp - (level - 1) * XP_PER_LEVEL;
  const rows = Array.isArray(table) ? table : [];
  const canClaim = claimable(state, rows).length;
  const pool = boxPool(conn, true); // người chưa mở Cao Cấp cũng xem được trong rương có gì

  return {
    Enabled: true,
    SeasonId: season.Id,
    StartTime: season.StartTime,
    EndTime: season.EndTime,
    Level: level,
    Exp: state.Exp,
    LevelExp: levelExp,
    ExpPerLevel: XP_PER_LEVEL,
    MaxLevel: MAX_LEVEL,
    Premium: state.Premium,
    PriceVnd: getPaymentConfig(conn).pricesVnd[BATTLE_PASS_PRODUCT.ProductId],
    LevelPriceKc: LEVEL_PRICE_KC,
    ExpLeft: MAX_EXP - state.Exp,
    Weeks: WEEKS.map((w) => {
      const openTime = season.StartTime + w.FromDay * DAY_SEC;
      return {
        Week: w.Week,
        OpenTime: openTime,
        Open: nowTs() >= openTime,
        Quests: w.Quests.map((q) => ({
          Id: q.Id,
          Name: q.Name,
          Num: Math.min(q.Need, Number(state.Counts[q.Id]) || 0),
          Need: q.Need,
          Xp: WEEK_XP,
          Done: state.Done.includes(q.Id),
        })),
      };
    }),
    Rewards: rows.map((r) => ({
      Id: Number(r.Id),
      Free: r.Free || "",
      Premium: r.Premium || "",
    })),
    ClaimedFree: [...state.Free],
    ClaimedPremium: [...state.Prem],
    CanClaim: canClaim,
    BoxExp: state.Over % BOX_EXP,
    BoxNeed: BOX_EXP,
    BoxCount: boxesLeft(state),
    BoxOpened: state.BoxOpened,
    BoxPool: pool.map((r) => ({ Res: r.Res })),
  };
}

function grantClaims(conn, playerId, state, season, table, targets, ctx) {
  const merged = mergeResItems(targets.map((t) => t.res));
  if (merged.length === 0) {
    return err("Phần thưởng chưa thể nhận");
  }
  const group = parse_resource_str_to_reward(formatResItems(merged));
  const bagCheck = check_bag_capacity_for_rewards(conn, playerId, [group]);
  if (!bagCheck || !bagCheck.ok) {
    return err((bagCheck && bagCheck.error) || "Túi đồ đã đầy");
  }

  for (const t of targets) {
    const arr = t.lane === "Free" ? state.Free : state.Prem;
    if (!arr.includes(t.Id)) arr.push(t.Id);
  }
  // Trao quà trước, lưu dấu đã nhận sau, giống các quà khác của game
  const avatar = grant_reward_list(conn, playerId, [group], ctx) || {};
  save_feature_state(conn, playerId, FEATURE, state);

  const info = buildInfo(conn, playerId, state, season, table);
  avatar.RedDotInfo = {
    ...(avatar.RedDotInfo || {}),
    [BATTLE_PASS_RED_ID]: redValue(info),
  };

  return ok(
    {
      ...info,
      BaseGetGameResourceList: hydrate_reward_groups([group], avatar),
    },
    avatar,
  );
}

export function battlePassSeason(now = nowTs()) {
  const cfg = readConfig();
  if (!cfg.enabled) return null;
  const today = vnDay(now);
  if (today < cfg.startDay) return null;

  const idx = Math.floor((today - cfg.startDay) / SEASON_DAYS);
  const startDay = cfg.startDay + idx * SEASON_DAYS;
  return {
    Id: idx + 1,
    StartTime: startDay * DAY_SEC - VN_OFFSET,
    EndTime: (startDay + SEASON_DAYS) * DAY_SEC - VN_OFFSET,
  };
}

export function addBattlePassCredit(conn, playerId, totalCreditToday, now = nowTs()) {
  try {
    const season = battlePassSeason(now);
    if (!season || !playerId) return;

    const state = loadState(conn, playerId, season, now);
    const target = Math.max(0, Math.floor(Number(totalCreditToday) || 0));

    if (target > state.DayXp) {
      addExp(state, target - state.DayXp);
      state.DayXp = target;
    }

    const today = vnDay(now);
    if (target >= 100 && state.CreditDay !== today) {
      state.CreditDay = today;
      const quests = openQuests(season, now);
      for (const q of quests) {
        if (q.dailyId === 0) {
          const prev = Number(state.Counts[q.Id]) || 0;
          if (prev < q.Need) {
            state.Counts[q.Id] = prev + 1;
          }
        }
      }
    }

    finishWeekly(state, openQuests(season, now));
    save_feature_state(conn, playerId, FEATURE, state);
  } catch (e) {
    console.warn("[battle_pass] addBattlePassCredit error:", e);
  }
}

export function recordBattlePassProgress(conn, playerId, increments, now = nowTs()) {
  try {
    const season = battlePassSeason(now);
    if (!season || !playerId || !increments || typeof increments.get !== "function") return;

    const state = loadState(conn, playerId, season, now);
    let changed = false;
    const quests = openQuests(season, now);

    for (const q of quests) {
      if (q.dailyId <= 0) continue;
      const inc = Math.floor(Number(increments.get(q.dailyId)) || 0);
      if (inc <= 0) continue;
      const prev = Number(state.Counts[q.Id]) || 0;
      const next = Math.min(q.Need, prev + inc);
      if (next !== prev) {
        state.Counts[q.Id] = next;
        changed = true;
      }
    }

    if (finishWeekly(state, quests)) changed = true;
    if (changed) save_feature_state(conn, playerId, FEATURE, state);
  } catch (e) {
    console.warn("[battle_pass] recordBattlePassProgress error:", e);
  }
}

export function battlePassRedDot(conn, playerId, now = nowTs()) {
  try {
    const season = battlePassSeason(now);
    if (!season || !playerId) return null;
    const state = loadState(conn, playerId, season, now);
    const table = seasonRewards(conn, season.Id);
    return boxesLeft(state) > 0 || claimable(state, table).length > 0 ? 1 : -1;
  } catch {
    return null;
  }
}

// Map lưu trữ mã mùa đã báo cho từng player (playerId -> seasonId)
const bpSeasonNoticeMap = new Map();

// Báo mùa mới mở (hoặc vừa hết) một lần cho người đang chơi, khỏi phải đăng nhập lại
export function battlePassSeasonNotice(conn, playerId, now = nowTs()) {
  try {
    const seasonId = battlePassSeason(now)?.Id ?? 0;
    const lastSeasonId = bpSeasonNoticeMap.get(playerId);
    if (lastSeasonId === seasonId) {
      return null;
    }
    bpSeasonNoticeMap.set(playerId, seasonId);
    if (seasonId !== 0) {
      return battlePassRedDot(conn, playerId, now);
    } else {
      return lastSeasonId !== undefined && lastSeasonId !== 0 ? 0 : null;
    }
  } catch {
    return null;
  }
}

export function handle_battle_pass_rpc(conn, player_id, key, args, ctx) {
  if (typeof key !== "string" || !key.startsWith("battlepass.")) return null;
  if (!player_id) return err("Chưa đăng nhập");

  const now = nowTs();
  const season = battlePassSeason(now);
  if (!season) {
    if (key === "battlepass.getinfo") return ok({ Enabled: false });
    return err("Chiến Lệnh chưa mở");
  }

  const table = seasonRewards(conn, season.Id);
  const state = loadState(conn, player_id, season, now);

  if (key === "battlepass.getinfo") {
    const info = buildInfo(conn, player_id, state, season, table);
    return ok(info, {
      RedDotInfo: { [BATTLE_PASS_RED_ID]: redValue(info) },
    });
  }

  if (key === "battlepass.claim") {
    const arr = Array.isArray(args) ? args : [];
    const level = Number(arr[0]);
    const laneNum = Number(arr[1]);
    const lane = laneNum === 1 ? "Free" : laneNum === 2 ? "Prem" : null;
    if (!lane || !Number.isInteger(level)) {
      return err("Phần thưởng chưa thể nhận");
    }
    const target = claimable(state, table).find((c) => c.Id === level && c.lane === lane);
    if (!target) {
      return err("Phần thưởng chưa thể nhận");
    }
    return grantClaims(conn, player_id, state, season, table, [target], ctx);
  }

  if (key === "battlepass.claimall") {
    const targets = claimable(state, table);
    if (targets.length === 0) {
      return err("Phần thưởng chưa thể nhận");
    }
    return grantClaims(conn, player_id, state, season, table, targets, ctx);
  }

  // Mở rương bí ẩn: từng cái (openbox) hoặc tất cả (openallbox)
  if (key === "battlepass.openbox" || key === "battlepass.openallbox") {
    const left = boxesLeft(state);
    if (left <= 0) return err("Chưa có rương để mở");
    const pool = boxPool(conn, state.Premium);
    if (pool.length === 0) return err("Rương đang được cập nhật, thử lại sau");
    const count = key === "battlepass.openbox" ? 1 : Math.min(left, BOX_OPEN_MAX);
    const results = Array.from({ length: count }, () => drawBox(pool));
    // Món hiếm (cuối bảng) xếp trước
    const rank = new Map(pool.map((r, i) => [r.Res, i]));
    results.sort((a, b) => rank.get(b) - rank.get(a));
    const prize = formatResItems(mergeResItems(results));
    const group = parse_resource_str_to_reward(prize);
    const bagCheck = check_bag_capacity_for_rewards(conn, player_id, [group]);
    if (!bagCheck || !bagCheck.ok) return err((bagCheck && bagCheck.error) || "Túi đồ đã đầy");
    state.BoxOpened += count;
    const avatar = grant_reward_list(conn, player_id, [group], ctx) || {};
    save_feature_state(conn, player_id, FEATURE, state);
    const info = buildInfo(conn, player_id, state, season, table);
    avatar.RedDotInfo = { ...(avatar.RedDotInfo || {}), [BATTLE_PASS_RED_ID]: redValue(info) };
    return ok({ ...info, Prize: prize, Opened: count }, avatar);
  }

  // Mua điểm bằng Kim Cương, ai cũng mua được (không cần Cao Cấp)
  if (key === "battlepass.buyexp") {
    const levels = Number(Array.isArray(args) ? args[0] : NaN);
    if (!Number.isInteger(levels) || levels < 1 || levels > MAX_BUY_LEVELS) {
      return err("Số cấp muốn mua không hợp lệ");
    }
    const left = MAX_EXP - state.Exp;
    if (left <= 0) {
      return err("Bạn đã đạt cấp cao nhất");
    }
    const points = Math.min(levels * XP_PER_LEVEL, left);
    const cost = Math.ceil(points * LEVEL_PRICE_KC / XP_PER_LEVEL);
    const [paid, av] = spend_currency(conn, player_id, "diamond", cost);
    if (!paid) {
      return err("Không đủ Kim Cương");
    }
    addExp(state, points);
    save_feature_state(conn, player_id, FEATURE, state);
    const info = buildInfo(conn, player_id, state, season, table);
    return ok({ ...info, BoughtExp: points, CostKc: cost }, {
      ...av,
      RedDotInfo: { [BATTLE_PASS_RED_ID]: redValue(info) },
    });
  }

  return err("Yêu cầu không hợp lệ");
}

// Kiểm tra trạng thái cao cấp
export function battlePassPremiumStatus(conn, playerId, now = nowTs()) {
  const season = battlePassSeason(now);
  if (!season) return { season: 0, premium: false };
  const state = loadState(conn, playerId, season, now);
  return { season: season.Id, premium: state.Premium };
}

// Kích hoạt chiến lệnh cao cấp (chỉ engine thanh toán gọi)
export function activateBattlePassPremium(conn, playerId, now = nowTs()) {
  const season = battlePassSeason(now);
  if (!season) return { ok: false, season: 0 };
  const state = loadState(conn, playerId, season, now);
  if (state.Premium) return { ok: false, season: season.Id };
  state.Premium = true;
  save_feature_state(conn, playerId, FEATURE, state);
  const verifyState = loadState(conn, playerId, season, now);
  if (!verifyState.Premium) throw new Error("Không lưu được Chiến Lệnh Cao Cấp");
  return { ok: true, season: season.Id };
}

// Thu hồi chiến lệnh cao cấp
export function revokeBattlePassPremium(conn, playerId, seasonId, now = nowTs()) {
  const season = battlePassSeason(now);
  if (season && season.Id === seasonId) {
    const state = loadState(conn, playerId, season, now);
    if (state.Premium) {
      state.Premium = false;
      save_feature_state(conn, playerId, FEATURE, state);
      return true;
    }
  }
  return false;
}
