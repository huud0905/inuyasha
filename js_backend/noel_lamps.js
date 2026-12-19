import { nowTs } from "./runtime_env.js";
import * as admin_engine from "./admin_engine.js";
import { load_feature_state, save_feature_state } from "./rpc_common.js";

export const NOEL_MODULE_SUB = 4700;
const QA_NOEL_START = 1735689600; // 2025-01-01
const QA_NOEL_END = 4102444799; // 2099-12-31

const NOEL_STATE_FEATURE = "noel_lamps";
const MAX_COUNTER_TOTAL = 9e15;

export const NOEL_LAMPS = [
  { Id: 1, key: "login", dailyId: 0, need: 1, name: "Đèn Đăng Nhập", desc: "Đăng nhập trong thời gian sự kiện" },
  { Id: 2, key: "battle", dailyId: 1, need: 30, name: "Đèn Ải Thường", desc: "Chiến đấu Ải Thường 30 lần" },
  { Id: 3, key: "elite", dailyId: 2, need: 5, name: "Đèn Ải Tinh Anh", desc: "Chiến đấu Ải Tinh Anh 5 lần" },
  { Id: 4, key: "grab", dailyId: 3, need: 10, name: "Đèn Đoạt Bảo", desc: "Đoạt Bảo 10 lần" },
  { Id: 5, key: "duel", dailyId: 5, need: 10, name: "Đèn Quyết Đấu", desc: "Quyết Đấu 10 lần" },
  { Id: 6, key: "ggzj", dailyId: 9, need: 3, name: "Đèn Kho Vàng", desc: "Khiêu chiến Kho Vàng 3 lần" },
  { Id: 7, key: "boss", dailyId: 7, need: 8, name: "Đèn Yêu Vương", desc: "Khiêu chiến Yêu Vương 8 lần" },
  { Id: 8, key: "wish", dailyId: 16, need: 5, name: "Đèn Chiêu Tài", desc: "Chiêu Tài 5 lần" },
  { Id: 9, key: "spend", dailyId: 23, need: 1000, name: "Đèn Kim Cương", desc: "Tiêu 1.000 Kim Cương" },
  { Id: 10, key: "trader", dailyId: 26, need: 3, name: "Đèn Shop Giờ Vàng", desc: "Mua 3 lần ở Shop Giờ Vàng" },
];

const NOEL_TREE = {
  Id: 11,
  need: 10,
  name: "Cây Thông Rực Sáng",
  desc: "Thắp sáng đủ 10 đèn Noel",
};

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

    for (const lamp of NOEL_LAMPS) {
      if (!(lamp.dailyId > 0)) continue;
      const delta = Math.trunc(Number(increments.get(lamp.dailyId)));
      if (!Number.isFinite(delta) || delta <= 0) continue;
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
  } catch {
    return false;
  }
}

export function buildNoelTaskList(conn, playerId, rewards, nowSec = nowTs()) {
  const win = getNoelWindow(conn, nowSec);
  if (!win) return null;

  const { state } = loadOrResetState(conn, playerId, win.start);
  state.Counters.login = 1;

  const rewardMap = rewards && typeof rewards === "object" ? rewards : {};
  const claimedSet = new Set(state.Claimed.map((id) => Number(id)));
  let litCount = 0;

  const tasks = NOEL_LAMPS.map((lamp) => {
    const rawCounter = Math.max(0, Math.trunc(Number(state.Counters[lamp.key]) || 0));
    const doneNum = Math.min(lamp.need, rawCounter);
    if (doneNum >= lamp.need) {
      litCount += 1;
    }
    const status = claimedSet.has(lamp.Id) ? 2 : (doneNum >= lamp.need ? 1 : 0);
    return {
      Id: lamp.Id,
      TaskType: lamp.Id,
      Noel: true,
      Name: lamp.name,
      TasksDescription: lamp.desc,
      TasksReward: rewardMap[String(lamp.Id)] || "1111,0,30",
      ExpireTime: win.end,
      CompleteComplete: lamp.need,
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

  return { state, tasks, window: win };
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
