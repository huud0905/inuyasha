import { rewardTable } from "./event_rewards.js";
import { nowTs } from "./runtime_env.js";
import { load_feature_state } from "./rpc_common.js";

function integer(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

// 7 món cũ giữ nguyên giá và giới hạn, chỉ xếp vào mục
export const OLD_GOODS_CAT = { 16030006: 1, 16030008: 1, 16050016: 1, 16050002: 1, 16050104: 1, 16030003: 4, 16040005: 4 };

// Shop mới tự bật lúc 0h ngày 1/1/2027 (giờ VN). Trước đó hàng, giá và phí đổi tên như cũ
export const SHOP_NEW_FROM =
  typeof process !== "undefined" && process.env && process.env.INU_SHOP_2027_FROM
    ? Number(process.env.INU_SHOP_2027_FROM) || 1798736400
    : 1798736400;

export function shopNewOn(now = nowTs()) {
  return now >= SHOP_NEW_FROM;
}

// Đổi tên bằng Kim Cương và Thẻ Đổi Tên cùng một giá
export function renameDiamond() {
    return shopNewOn() ? 1000 : 100;
}
export const RENAME_CARD = 16050002;

// Người chơi cũ đã lưu giá thẻ cũ, đặt lại theo giá mới
export function syncRenameCardPrice(rows) {
    if (!shopNewOn()) return rows;
    const price = renameDiamond();
    for (const row of rows) {
        if (integer(row?.GoodsModelId) !== RENAME_CARD) continue;
        row.InitPrice = price;
        row.CurrPrice = price;
    }
    return rows;
}

// Lệnh Đình Chiến: bấm thẳng nút Đình Chiến chỉ tốn 20 KC nên không bán trong shop
const NO_SELL_GOODS = new Set([16050004]);

// Các món thêm, mỗi ngày mua có giới hạn. Sửa giá trong adnim, bảng "shop.goods"
export function extraGoods(conn) {
    if (!shopNewOn()) return [];
    let rows = [];
    try {
        rows = rewardTable(conn, "shop.goods", {});
    } catch {
        return [];
    }
    if (!Array.isArray(rows)) return [];

    const result = [];
    const seenModels = new Set(Object.keys(OLD_GOODS_CAT).map(Number));

    for (const row of rows) {
        if (!row || typeof row !== "object") continue;
        const { Cat, GetResource, Price, DayMax } = row;

        if (typeof GetResource !== "string" || !/^\d{4},\d{8},\d+$/.test(GetResource)) continue;
        const parts = GetResource.split(",");
        const prefix = parts[0];
        const modelId = Number(parts[1]);
        const packNum = Number(parts[2]);

        if (!["1602", "1603", "1604", "1605", "1606"].includes(prefix) || !parts[1].startsWith(prefix)) continue;
        if (!Number.isSafeInteger(packNum) || packNum < 1 || packNum > 1000000) continue;
        const priceNum = Number(Price);
        if (!Number.isSafeInteger(priceNum) || priceNum < 1 || priceNum > 1000000000) continue;
        const dayMaxNum = Number(DayMax);
        if (!Number.isSafeInteger(dayMaxNum) || dayMaxNum < 1) continue;

        if (NO_SELL_GOODS.has(modelId)) continue;
        if (seenModels.has(modelId)) continue;
        seenModels.add(modelId);

        const clampedCat = Math.max(1, Math.min(5, integer(Cat, 1) || 1));

        result.push({
            GoodsModelId: modelId,
            Cat: clampedCat,
            PackNum: packNum,
            Price: priceNum,
            DayMax: dayMaxNum,
        });
    }
    return result;
}

// Ngày theo giờ Việt Nam
export function shopDay() {
    return Math.floor((nowTs() + 7 * 3600) / 86400);
}

// Tải trạng thái giới hạn ngày của shop (không lưu)
export function loadShopDaily(conn, playerId) {
    const currentDay = shopDay();
    const state = load_feature_state(conn, playerId, "shop_daily", () => ({ Day: currentDay, Num: {} }));
    if (!state || typeof state !== "object" || state.Day !== currentDay || !state.Num || typeof state.Num !== "object") {
        return { Day: currentDay, Num: {} };
    }
    return state;
}

// Một dòng gửi cho Shop
export function extraGoodsRow(goods, daily, unlimited) {
    const modelId = goods.GoodsModelId;
    const bought = Math.max(0, integer(daily.Num[modelId] ?? 0, 0));
    return {
        GoodsModelId: modelId,
        SellTypeId: 1111,
        InitPrice: goods.Price,
        CurrPrice: goods.Price,
        MaxNum: unlimited ? -1 : goods.DayMax,
        Num: bought,
        PackNum: goods.PackNum,
        Cat: goods.Cat,
        Daily: 1,
        IfDynamicPrice: false,
    };
}
