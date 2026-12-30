// Sự kiện nhân thưởng (4413, 4414, 4415, 4420) và sự kiện rơi đồ hạn giờ (4431, 4433)
import * as admin_engine from "./admin_engine.js";
import { rewardTable } from "./event_rewards.js";
import { parse_resource_str_to_reward } from "./rpc_common.js";

// Hệ số nhân đang chạy, không có sự kiện thì là 1. Kim Khố (4415) ghi theo phần trăm: 150 = 1,5 lần
export function welfareTimes(conn, moduleSub) {
  const ref = Number(admin_engine.getWelfareRefNum(conn, moduleSub));
  if (!Number.isFinite(ref) || ref <= 0) return 1;
  return Math.max(1, moduleSub === 4415 ? ref / 100 : ref);
}

export function timesNum(num, times) {
  return Math.min(9e15, Math.floor((Number(num) || 0) * times + 1e-6));
}

// Nhân một loại tiền trong danh sách quà (sửa thẳng vào danh sách) để số hiện ra và số nhận bằng nhau
export function scaleAttr(groups, type, times) {
  if (times === 1) return groups;
  for (const group of groups || []) {
    if (!Array.isArray(group?.PlayerAttr)) continue;
    for (const entry of group.PlayerAttr) {
      if (Number(entry?.ResourceTypeSub) !== type) continue;
      const total = timesNum(entry.Num ?? entry.Count, times);
      entry.Num = total;
      if ("Count" in entry) entry.Count = total;
    }
  }
  return groups;
}

// Bảng rơi đồ đang chạy của 4431 (Yêu Vương) hoặc 4433 (Ải Thường); không có sự kiện thì rỗng
export function activeDrops(conn, moduleSub) {
  const now = Math.floor(Date.now() / 1000);
  const list = admin_engine.getActiveTimedActivityOpenInfo(conn)?.[String(moduleSub)];
  if (!Array.isArray(list) || !list.some((it) => Number(it?.EndDate) > now)) return [];
  return rewardTable(conn, admin_engine.DROP_TABLE_BY_SUB[moduleSub], {});
}

// Tung từng dòng trong bảng, mỗi trận một lần; trả về nhóm quà hoặc null
export function rollDrops(rows, fights = 1, rand = Math.random) {
  const parts = [];
  for (const row of rows || []) {
    let hits = 0;
    for (let i = 0; i < fights; i += 1) if (rand() * 100 < row.Rate) hits += 1;
    if (hits > 0) for (const one of String(row.GetResource).split("||")) {
      const [sub, model, num] = one.split(",");
      parts.push(`${sub},${model},${Number(num) * hits}`);
    }
  }
  const reward = parts.length > 0 ? parse_resource_str_to_reward(parts.join("||")) : null;
  return reward?.Goods?.length > 0 ? { Goods: reward.Goods } : null;
}
