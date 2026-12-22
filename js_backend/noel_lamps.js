import { nowTs } from "./runtime_env.js";
import * as admin_engine from "./admin_engine.js";
import { load_feature_state, save_feature_state } from "./rpc_common.js";

export const NOEL_MODULE_SUB = 4700;
const QA_NOEL_START = 1735689600; // 2025-01-01
const QA_NOEL_END = 4102444799; // 2099-12-31

const NOEL_STATE_FEATURE = "noel_lamps";
const MAX_COUNTER_TOTAL = 9e15;

export const NOEL_LAMPS = [
  { Id: 1, key: "login", dailyId: 0, need: 8, name: "Đèn Đăng Nhập", desc: "Đăng nhập 8 ngày khác nhau" },
  { Id: 2, key: "battle", dailyId: 1, need: 120, name: "Đèn Ải Thường", desc: "Chiến đấu Ải Thường 120 lần" },
  { Id: 3, key: "elite", dailyId: 2, need: 20, name: "Đèn Ải Tinh Anh", desc: "Chiến đấu Ải Tinh Anh 20 lần" },
  { Id: 4, key: "grab", dailyId: 3, need: 50, name: "Đèn Đoạt Bảo", desc: "Đoạt Bảo 50 lần" },
  { Id: 5, key: "duel", dailyId: 5, need: 35, name: "Đèn Quyết Đấu", desc: "Quyết Đấu 35 lần" },
  { Id: 6, key: "ggzj", dailyId: 9, need: 24, name: "Đèn Kho Vàng", desc: "Khiêu chiến Kho Vàng 24 lần" },
  { Id: 7, key: "boss", dailyId: 7, need: 20, name: "Đèn Yêu Vương", desc: "Khiêu chiến Yêu Vương 20 lần" },
  { Id: 8, key: "wish", dailyId: 16, need: 18, name: "Đèn Chiêu Tài", desc: "Chiêu Tài 18 lần" },
  { Id: 9, key: "spend", dailyId: 23, need: 50000, name: "Đèn Kim Cương", desc: "Tiêu 50.000 Kim Cương" },
  { Id: 10, key: "trader", dailyId: 26, need: 5, name: "Đèn Shop Giờ Vàng", desc: "Mua ở Shop Giờ Vàng" },
];

export const NOEL_MILESTONES = [
  { Id: 12, key: "moc3", need: 3, name: "Mốc 3 Đèn", desc: "Thắp sáng 3 đèn Noel" },
  { Id: 13, key: "moc5", need: 5, name: "Mốc 5 Đèn", desc: "Thắp sáng 5 đèn Noel" },
  { Id: 14, key: "moc7", need: 7, name: "Mốc 7 Đèn", desc: "Thắp sáng 7 đèn Noel" },
];

const NOEL_TREE = {
  Id: 11,
  need: 10,
  name: "Cây Thông Rực Sáng",
  desc: "Thắp sáng đủ 10 đèn Noel",
};

function vnDay(sec) {
  return Math.floor((Number(sec) + 7 * 3600) / 86400);
}

function touchLoginDay(state, nowSec) {
  const day = vnDay(nowSec);
  if (Number(state.LoginDay) === day) return false;
  if (!state.Counters || typeof state.Counters !== "object") {
    state.Counters = {};
  }
  const old = Math.max(0, Math.trunc(Number(state.Counters.login) || 0));
  state.Counters.login = old + 1;
  state.LoginDay = day;
  return true;
}

function lampNeed(lamp, win) {
  if (lamp.key === "login" || lamp.key === "trader") {
    const eventDays = vnDay(win.end - 1) - vnDay(win.start) + 1;
    return Math.max(1, Math.min(lamp.need, eventDays - 3));
  }
  return lamp.need;
}

function lampDesc(lamp, need, boughtToday = false) {
  if (lamp.key === "login") {
    return `Đăng nhập ${need} ngày khác nhau`;
  }
  if (lamp.key === "trader") {
    if (boughtToday) {
      return `Mua ở Shop Giờ Vàng đủ ${need} ngày (hôm nay đã tính)`;
    }
    return `Mỗi ngày mua 1 lần ở Shop Giờ Vàng, đủ ${need} ngày`;
  }
  return lamp.desc;
}

function createDefaultState(start = 0) {
  return { Start: start, Counters: {}, Claimed: [] };
}

function loadOrResetState(conn, playerId, winStart) {
  let state = load_feature_state(conn, playerId, NOEL_STATE_FEATURE, () => createDefaultState(0));
  const prevStart = Number(state?.Start) || 0;
  let reset = false;
  if (!state || typeof state !== "object" || prevStart !== winStart) {
    state = createDefaultState(winStart);
    reset = prevStart !== 0;
  }
  if (!state.Counters || typeof state.Counters !== "object") {
    state.Counters = {};
  }
  if (!Array.isArray(state.Claimed)) {
    state.Claimed = [];
  }
  return { state, reset };
}

export function saveNoelState(conn, playerId, state) {
  save_feature_state(conn, playerId, NOEL_STATE_FEATURE, state);
}

export function getNoelWindow(conn, nowSec = nowTs()) {
  try {
    const ts = Number.isFinite(Number(nowSec)) ? Number(nowSec) : nowTs();
    const info = admin_engine.getActiveTimedActivityOpenInfo(conn);
    const list = Array.isArray(info?.[String(NOEL_MODULE_SUB)]) ? info[String(NOEL_MODULE_SUB)] : [];
    for (const entry of list) {
      if (!/noel|thắp\s*sáng/i.test(String(entry?.Name || ''))) continue;
      const start = Number(entry?.StartDate);
      const end = Number(entry?.EndDate);
      if (Number.isFinite(start) && start > 0 && Number.isFinite(end) && end > 0 && (ts >= start || admin_engine.isEventQaContext()) && ts < end) {
        return { start, end };
      }
    }
    if (admin_engine.isEventQaContext()) return { start: QA_NOEL_START, end: QA_NOEL_END };
    return null;
  } catch (_) {
    return null;
  }
}

export function recordNoelProgress(conn, playerId, increments, nowSec = nowTs()) {
  try {
    if (!conn || !playerId || !increments || typeof increments.get !== "function") {
      return false;
    }
    const win = getNoelWindow(conn, nowSec);
    if (!win) return false;

    const { state, reset } = loadOrResetState(conn, playerId, win.start);
    let changed = reset;

    if (touchLoginDay(state, nowSec)) {
      changed = true;
    }

    for (const lamp of NOEL_LAMPS) {
      if (!(lamp.dailyId > 0)) continue;
      let delta = Math.trunc(Number(increments.get(lamp.dailyId)));
      if (!Number.isFinite(delta) || delta <= 0) continue;
      if (lamp.key === "trader") {
        if (Number(state.TraderDay) === vnDay(nowSec)) continue;
        delta = 1;
        state.TraderDay = vnDay(nowSec);
        changed = true;
      }
      const cur = Math.max(0, Math.trunc(Number(state.Counters[lamp.key]) || 0));
      const cap = Math.min(MAX_COUNTER_TOTAL, lamp.need * 10);
      const next = Math.min(cap, Math.min(MAX_COUNTER_TOTAL, cur + delta));
      if (next !== cur) {
        state.Counters[lamp.key] = next;
        changed = true;
      }
    }

    if (changed) {
      save_feature_state(conn, playerId, NOEL_STATE_FEATURE, state);
    }
    return changed;
  } catch (err) {
    console.warn(`[NoelLamps] Không ghi được tiến độ đèn Noel cho ${playerId}:`, err);
    return false;
  }
}

export function buildNoelTaskList(conn, playerId, rewards, nowSec = nowTs()) {
  const win = getNoelWindow(conn, nowSec);
  if (!win) return null;

  const { state } = loadOrResetState(conn, playerId, win.start);
  const loginTouched = touchLoginDay(state, nowSec);
  const boughtToday = Number(state.TraderDay) === vnDay(nowSec);

  const rewardMap = rewards && typeof rewards === "object" ? rewards : {};
  const claimedSet = new Set(state.Claimed.map((id) => Number(id)));
  let litCount = 0;

  const tasks = NOEL_LAMPS.map((lamp) => {
    const need = lampNeed(lamp, win);
    const desc = lampDesc(lamp, need, boughtToday);
    const rawCounter = Math.max(0, Math.trunc(Number(state.Counters[lamp.key]) || 0));
    const doneNum = Math.min(need, rawCounter);
    if (doneNum >= need) {
      litCount += 1;
    }
    const status = claimedSet.has(lamp.Id) ? 2 : (doneNum >= need ? 1 : 0);
    return {
      Id: lamp.Id,
      TaskType: lamp.Id,
      Noel: true,
      Name: lamp.name,
      TasksDescription: desc,
      TasksReward: rewardMap[String(lamp.Id)] || "1111,0,30",
      ExpireTime: win.end,
      CompleteComplete: need,
      DoneNum: doneNum,
      status,
      IfDraw: status === 2,
    };
  });

  const treeDone = Math.min(NOEL_TREE.need, litCount);
  const treeStatus = claimedSet.has(NOEL_TREE.Id) ? 2 : (treeDone >= NOEL_TREE.need ? 1 : 0);
  tasks.push({
    Id: NOEL_TREE.Id,
    TaskType: NOEL_TREE.Id,
    Noel: true,
    Name: NOEL_TREE.name,
    TasksDescription: NOEL_TREE.desc,
    TasksReward: rewardMap[String(NOEL_TREE.Id)] || rewardMap.tree || "1111,0,30",
    ExpireTime: win.end,
    CompleteComplete: NOEL_TREE.need,
    DoneNum: treeDone,
    status: treeStatus,
    IfDraw: treeStatus === 2,
  });

  for (const ms of NOEL_MILESTONES) {
    const msDone = Math.min(ms.need, litCount);
    const msStatus = claimedSet.has(ms.Id) ? 2 : (msDone >= ms.need ? 1 : 0);
    tasks.push({
      Id: ms.Id,
      TaskType: ms.Id,
      Noel: true,
      Name: ms.name,
      TasksDescription: ms.desc,
      TasksReward: rewardMap[ms.key] || rewardMap[String(ms.Id)] || "1111,0,300",
      ExpireTime: win.end,
      CompleteComplete: ms.need,
      DoneNum: msDone,
      status: msStatus,
      IfDraw: msStatus === 2,
    });
  }

  return { state, tasks, window: win, loginTouched };
}

export function claimNoelTask(state, tasks, taskId) {
  const id = Number(taskId);
  const task = Array.isArray(tasks) ? tasks.find((t) => Number(t?.Id) === id) : null;
  if (!task) {
    return { ok: false, error: "Không tìm thấy đèn Noel này" };
  }
  if (!state || typeof state !== "object") {
    return { ok: false, error: "Trạng thái sự kiện không hợp lệ" };
  }
  if (!Array.isArray(state.Claimed)) {
    state.Claimed = [];
  }
  if (task.status === 2 || task.IfDraw || state.Claimed.some((x) => Number(x) === id)) {
    return { ok: false, error: "Đèn này đã nhận quà rồi" };
  }
  if (task.status !== 1 || Number(task.DoneNum) < Number(task.CompleteComplete)) {
    return { ok: false, error: "Chưa thắp sáng đèn này" };
  }
  task.status = 2;
  task.IfDraw = true;
  state.Claimed.push(id);
  return { ok: true, task };
}
