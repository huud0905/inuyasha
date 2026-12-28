import { rewardTable } from "./event_rewards.js";
import * as mp from "./multiplayer_store.js";
import { nowTs } from "./runtime_env.js";
import { nextNumericEntityId } from "./seq_id.js";

const DEFAULT_TIER_PRICES = { 6: 20000, 30: 50000, 98: 100000 };

export function firstChargeDone(drawNums) {
  const drawn = new Set((Array.isArray(drawNums) ? drawNums : []).map((n) => Number(n)));
  return Object.keys(DEFAULT_TIER_PRICES).every((key) => drawn.has(Number(key)));
}

function resource(resourceType, count, modelId = 0) {
  return { ResourceTypeSub: resourceType, ModelId: modelId, Count: count };
}

export function defaultRewardCenter(now) {
  return [{
    Id: "10000000-0000-0000-0099-000000000001",
    Title: "Quà Tân Thủ",
    Content: "Chào mừng đại hiệp gia nhập Khuyển Dạ Xoa!",
    SendTime: now,
    ResourceList: [resource(1111, 50), resource(1112, 10000), resource(1605, 5, 16050001)],
  }];
}

export function confirmedPaidVnd(order) {
  if (order?.Status !== 1) return 0;
  const manual = order.ManualGrant || String(order.OrderId ?? "").startsWith("ADM-");
  const paid = manual ? order.PaidVnd : order.PaidVnd ?? order.AmountVnd;
  return Math.max(0, mp.safeInt(paid, 0));
}

export const VIP_VND = [
  0, 10000, 20000, 35000, 50000, 70000, 100000, 150000, 200000, 300000, 400000,
  500000, 700000, 1000000, 1500000, 2000000, 3000000, 4000000, 5000000, 7000000, 10000000,
  15000000, 20000000, 30000000, 40000000, 50000000,
];

export const TIER_VND = {
  6: 20000, 30: 50000, 98: 100000, 148: 150000, 198: 200000, 260: 300000,
  328: 500000, 488: 700000, 648: 1000000, 976: 1500000, 1296: 2000000,
};

export function tierVnd(id) {
  const tier = mp.safeInt(id, 0);
  return TIER_VND[tier] ?? (tier >= 10000 ? tier : tier * 2000);
}

function paidAmountsVnd(state) {
  const history = Array.isArray(state?.OrderHistory) ? state.OrderHistory : [];
  const paidByOrder = new Map(Object.entries(state?.ArchivedFirstChargePaidVnd ?? {}));
  const amounts = [];
  for (const order of history) {
    const paid = confirmedPaidVnd(order);
    if (order?.OrderId) paidByOrder.set(String(order.OrderId), paid);
    else amounts.push(paid);
  }
  for (const paid of paidByOrder.values()) amounts.push(Math.max(0, mp.safeInt(paid, 0)));
  return amounts;
}

export function paidTotalVnd(state) {
  return paidAmountsVnd(state).reduce((total, paid) => total + paid, 0);
}

function paidAmountsVndInWindow(state, startTs, endTs) {
  const history = Array.isArray(state?.OrderHistory) ? state.OrderHistory : [];
  const amounts = [];
  for (const order of history) {
    if (order?.Status !== 1) continue;
    const time = mp.safeInt(order.ConfirmedAt, 0) || mp.safeInt(order.CreatedAt, 0);
    if (startTs <= time && time <= endTs) amounts.push(confirmedPaidVnd(order));
  }
  return amounts;
}

export function paidTotalVndInWindow(state, startTs, endTs) {
  return paidAmountsVndInWindow(state, startTs, endTs).reduce((total, paid) => total + paid, 0);
}

export function maxSinglePaidVndInWindow(state, startTs, endTs) {
  return paidAmountsVndInWindow(state, startTs, endTs).reduce((max, paid) => Math.max(max, paid), 0);
}

export function maxSinglePaidVnd(state) {
  return paidAmountsVnd(state).reduce((max, paid) => Math.max(max, paid), 0);
}

export function singlePaidAmountsVnd(state) {
  return paidAmountsVnd(state);
}

export function singlePaidAmountsVndInWindow(state, startTs, endTs) {
  return paidAmountsVndInWindow(state, startTs, endTs);
}

export function vipFromVnd(vnd) {
  let vip = 0;
  while (vip + 1 < VIP_VND.length && vnd >= VIP_VND[vip + 1]) vip += 1;
  return vip;
}

export function vipProgressVnd(state, vip) {
  return Math.max(paidTotalVnd(state), VIP_VND[vip] ?? 0);
}

export function trimFirstChargeOrderHistory(state) {
  for (const order of state.OrderHistory.slice(100)) {
    const paid = confirmedPaidVnd(order);
    if (paid > 0 && order.OrderId) {
      state.ArchivedFirstChargePaidVnd ??= {};
      state.ArchivedFirstChargePaidVnd[order.OrderId] = paid;
    }
  }
  state.OrderHistory = state.OrderHistory.slice(0, 100);
}

// Khôi phục danh sách gói đã dùng ưu đãi x2 nạp đầu từ lịch sử đơn hàng đã xác nhận.
// Chỉ thêm, không xóa; không tạo mảng khi không có gì để thêm. Trả true nếu state thay đổi.
export function restoreFirstDoubleUsed(state) {
  if (!state || typeof state !== "object") return false;
  const history = Array.isArray(state.OrderHistory) ? state.OrderHistory : [];
  const existing = Array.isArray(state.FirstUsedProducts) ? state.FirstUsedProducts : null;
  const seen = new Set(existing ? existing.map(String) : []);
  const toAdd = [];
  for (const order of history) {
    if (!order || Number(order.Status) !== 1 || !order.IsFirstDouble) continue;
    if (!order.ProductId) continue;
    const productId = String(order.ProductId);
    if (seen.has(productId)) continue;
    seen.add(productId);
    toAdd.push(productId);
  }
  if (toAdd.length === 0) return false;
  if (existing) {
    existing.push(...toAdd);
  } else {
    state.FirstUsedProducts = toAdd;
  }
  return true;
}

// Trả về tập hợp các ID sản phẩm đã sử dụng x2, tùy thuộc vào mốc thời gian giai đoạn nạp.
export function usedDoubleProducts(state, phaseStart = 0) {
  const result = new Set();
  const firstUsed = Array.isArray(state?.FirstUsedProducts) ? state.FirstUsedProducts : [];
  const history = Array.isArray(state?.OrderHistory) ? state.OrderHistory : [];
  if (phaseStart <= 0) {
    for (const id of firstUsed) result.add(String(id));
    for (const order of history) {
      if (Number(order?.Status) === 1 && order?.IsFirstDouble && order?.ProductId != null) {
        result.add(String(order.ProductId));
      }
    }
  } else {
    for (const id of firstUsed) {
      const pidStr = String(id);
      if (Number(state?.DoubleUsedAt?.[pidStr]) >= phaseStart) {
        result.add(pidStr);
      }
    }
    for (const order of history) {
      if (Number(order?.Status) === 1 && order?.IsFirstDouble && order?.ProductId != null) {
        const confirmedAt = mp.safeInt(order.ConfirmedAt, 0);
        if (confirmedAt >= phaseStart) {
          result.add(String(order.ProductId));
        }
      }
    }
  }
  return result;
}

// Đánh dấu sản phẩm đã sử dụng lượt x2 nạp.
export function markDoubleUsed(state, productId, now) {
  if (!state || typeof state !== "object") return;
  if (!Array.isArray(state.FirstUsedProducts)) {
    state.FirstUsedProducts = [];
  }
  const pidStr = String(productId);
  if (!state.FirstUsedProducts.includes(pidStr)) {
    state.FirstUsedProducts.push(pidStr);
  }
  if (!state.DoubleUsedAt || typeof state.DoubleUsedAt !== "object" || Array.isArray(state.DoubleUsedAt)) {
    state.DoubleUsedAt = {};
  }
  state.DoubleUsedAt[pidStr] = now;
}

// Kiểm tra xem gói đã được mua mà không dùng x2 trong khoảng thời gian chỉ định hay chưa.
export function boughtWithoutDouble(state, productId, priceVnd, startTs, endTs) {
  const history = Array.isArray(state?.OrderHistory) ? state.OrderHistory : [];
  const targetId = String(productId);
  for (const order of history) {
    if (Number(order?.Status) !== 1) continue;
    if (order?.IsFirstDouble || order?.IsMonthCard || order?.IsBattlePass) continue;
    const orderTime = mp.safeInt(order?.ConfirmedAt, 0) || mp.safeInt(order?.CreatedAt, 0);
    if (orderTime < startTs || orderTime > endTs) continue;
    const orderPid = order?.ProductId != null ? String(order.ProductId) : "";
    if (orderPid === targetId) return true;
    if (orderPid.startsWith("manual_") && confirmedPaidVnd(order) === priceVnd) return true;
  }
  return false;
}

export function syncFirstChargeGifts(conn, playerId, chargeState, pricesVnd, revoking = false) {
  const tierPrices = {};
  for (const [key, fallback] of Object.entries(DEFAULT_TIER_PRICES)) {
    const price = Number(pricesVnd?.[`com.inuyasha.tier${key}`]);
    tierPrices[key] = Number.isSafeInteger(price) && price > 0 ? price : fallback;
  }

  const paidVnd = paidTotalVnd(chargeState);

  const state = mp.loadSharedState(conn, playerId, "player_charge", () => ({}));
  const drawNums = Array.isArray(state.DrawNums) ? state.DrawNums : [];
  const autoGiftIds = state.AutoGiftIds ?? {};
  const keys = Object.keys(tierPrices).map(Number);
  const candidates = keys.filter((key) => revoking
    ? paidVnd < tierPrices[key] && autoGiftIds[key]
    : paidVnd >= tierPrices[key] && !drawNums.some((drawn) => Number(drawn) === key));

  if (candidates.length > 0) {
    const run = () => {
      conn.execute("SAVEPOINT first_charge_gifts");
      try {
        const now = nowTs();
        const stored = mp.loadSharedState(conn, playerId, "reward_center", () => defaultRewardCenter(now));
        const rows = Array.isArray(stored) ? stored : [];
        let changed = false;

        if (revoking) {
          for (const key of candidates) {
            const index = rows.findIndex((row) => row.Id === autoGiftIds[key]);
            if (index < 0) continue;
            rows.splice(index, 1);
            delete autoGiftIds[key];
            state.DrawNums = (state.DrawNums ?? []).filter((drawn) => Number(drawn) !== key);
            changed = true;
          }
        } else {
          const rewards = rewardTable(conn, "playercharge.tiers", { _resource: resource });
          for (const key of candidates) {
            if (!rewards[key]?.length) continue;
            const id = nextNumericEntityId("88");
            rows.unshift({
              Id: id,
              Title: "Quà Nạp Lần Đầu",
              Content: "Quà Nạp Lần Đầu của đại hiệp đã được gửi vào khu quà.",
              SendTime: now,
              ResourceList: rewards[key].map((entry) => ({
                ...entry,
                ModelId: entry.ModelId ?? 0,
                Count: entry.Count ?? entry.Num,
              })),
            });
            autoGiftIds[key] = id;
            drawNums.push(key);
            changed = true;
          }
          state.DrawNums = drawNums;
        }

        if (changed) {
          state.AutoGiftIds = autoGiftIds;
          mp.saveSharedState(conn, playerId, "reward_center", rows);
          mp.saveSharedState(conn, playerId, "player_charge", state);
        }
        conn.execute("RELEASE SAVEPOINT first_charge_gifts");
      } catch (error) {
        conn.execute("ROLLBACK TO SAVEPOINT first_charge_gifts");
        conn.execute("RELEASE SAVEPOINT first_charge_gifts");
        throw error;
      }
    };
    if (typeof conn.withWriteCheckpoint === "function") conn.withWriteCheckpoint(run);
    else run();
  }

  return {
    ChargeNum: state.ChargeNum ?? 0,
    DrawNums: state.DrawNums ?? [],
    PaidVnd: paidVnd,
    TierPricesVnd: tierPrices,
  };
}