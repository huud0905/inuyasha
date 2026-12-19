// Bảng định giá quà quy ra Kim Cương (KC). Dùng để cân bằng giá trị bộ quà khi cấu hình sự kiện/đua top/giftcode.
// Lưu ở shared state "admin_gift_values": { rules: { [rts]: {default, tiers:{red,orange,purple,blue,low}} }, items: { "rts:id": kc } }
import * as mp from "./multiplayer_store.js";

const FEATURE = "admin_gift_values";
export const TIERS = ["red", "orange", "purple", "blue", "low"];
export const TIER_LABELS = { red: "Đỏ/Kim (≥19)", orange: "Cam (16–18)", purple: "Tím (13–15)", blue: "Lam (9–12)", low: "Lục/Trắng (≤8)" };

// Nhóm quà (theo ResourceTypeSub). Giá mặc định chỉ là ĐỀ XUẤT ban đầu, admin chỉnh lại tuỳ ý.
export const GROUPS = [
  { rts: 1111, label: "Kim Cương", def: 1 },
  { rts: 1112, label: "Vàng", def: 0.001 },
  { rts: 1201, label: "Tướng (nguyên con)", tiers: { red: 900, orange: 360, purple: 135, blue: 45, low: 9 } },
  { rts: 1501, label: "Mảnh Tướng (1 mảnh)", tiers: { red: 100, orange: 40, purple: 15, blue: 5, low: 1 } },
  { rts: 1503, label: "Mảnh Bảo Vật (1 mảnh)", tiers: { red: 60, orange: 25, purple: 10, blue: 4, low: 1 } },
  { rts: 1505, label: "Mảnh Yêu Hồn (1 mảnh)", tiers: { red: 60, orange: 25, purple: 10, blue: 4, low: 1 } },
  { rts: 1507, label: "Mảnh Sủng Vật (1 mảnh)", tiers: { red: 60, orange: 25, purple: 10, blue: 4, low: 1 } },
  { rts: 1508, label: "Mảnh Yêu Hóa (1 mảnh)", tiers: { red: 60, orange: 25, purple: 10, blue: 4, low: 1 } },
  { rts: 1301, label: "Vũ Khí", tiers: { red: 300, orange: 120, purple: 40, blue: 12, low: 3 } },
  { rts: 1302, label: "Mũ / Nón", tiers: { red: 300, orange: 120, purple: 40, blue: 12, low: 3 } },
  { rts: 1303, label: "Áo Giáp", tiers: { red: 300, orange: 120, purple: 40, blue: 12, low: 3 } },
  { rts: 1304, label: "Dây Chuyền", tiers: { red: 300, orange: 120, purple: 40, blue: 12, low: 3 } },
  { rts: 1401, label: "Sách Bảo Vật", tiers: { red: 300, orange: 120, purple: 40, blue: 12, low: 3 } },
  { rts: 1402, label: "Thú Cưỡi", tiers: { red: 300, orange: 120, purple: 40, blue: 12, low: 3 } },
  { rts: 1604, label: "Ngọc", def: 5 },
  { rts: 1605, label: "Đạo Cụ (mặc định)", def: 2 },
  { rts: 1602, label: "Rương / Gói Quà", def: 20 },
  { rts: 1603, label: "Thuốc / Tiêu hao (1603)", def: 1 },
  { rts: 2401, label: "Sủng Vật", tiers: { red: 400, orange: 160, purple: 60, blue: 20, low: 5 } },
  { rts: 1801, label: "Yêu Hồn", tiers: { red: 400, orange: 160, purple: 60, blue: 20, low: 5 } },
  { rts: 1901, label: "Thời Trang", def: 200 },
  { rts: 2000, label: "Bảo Thạch", def: 5 },
  { rts: 2701, label: "VL Chuyển Sinh", def: 10 },
];

function defaultRules() {
  const rules = {};
  for (const g of GROUPS) {
    rules[g.rts] = { label: g.label, default: g.def ?? 0, tiers: { ...(g.tiers || {}) } };
  }
  return rules;
}

function cleanNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(1e9, Math.round(n * 1e6) / 1e6);
}

export function getGiftValues(conn) {
  const saved = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, () => ({}));
  const rules = defaultRules();
  const sr = saved && typeof saved.rules === "object" && saved.rules ? saved.rules : {};
  for (const [rts, r] of Object.entries(sr)) {
    if (!r || typeof r !== "object") continue;
    const base = rules[rts] || { label: String(r.label || `Nhóm ${rts}`), default: 0, tiers: {} };
    rules[rts] = {
      label: base.label,
      default: r.default === undefined ? base.default : cleanNum(r.default),
      tiers: { ...base.tiers },
    };
    for (const t of TIERS) {
      if (r.tiers && r.tiers[t] !== undefined && r.tiers[t] !== null && r.tiers[t] !== "") rules[rts].tiers[t] = cleanNum(r.tiers[t]);
      else if (r.tiers && (r.tiers[t] === null || r.tiers[t] === "")) delete rules[rts].tiers[t];
    }
  }
  const items = {};
  const si = saved && typeof saved.items === "object" && saved.items ? saved.items : {};
  for (const [k, v] of Object.entries(si)) {
    if (/^\d+:\d+$/.test(k)) items[k] = { kc: cleanNum(v?.kc ?? v), name: String(v?.name || "").slice(0, 80) };
  }
  return { rules, items, tiers: TIERS, tierLabels: TIER_LABELS };
}

export function saveGiftValues(conn, body) {
  const rulesIn = body && typeof body.rules === "object" && body.rules ? body.rules : {};
  const itemsIn = body && typeof body.items === "object" && body.items ? body.items : {};
  const rules = {};
  for (const [rts, r] of Object.entries(rulesIn)) {
    if (!/^\d+$/.test(rts) || !r || typeof r !== "object") continue;
    rules[rts] = { default: cleanNum(r.default), tiers: {} };
    for (const t of TIERS) {
      const v = r.tiers?.[t];
      if (v !== undefined && v !== null && v !== "") rules[rts].tiers[t] = cleanNum(v);
      else rules[rts].tiers[t] = null;
    }
  }
  const items = {};
  let n = 0;
  for (const [k, v] of Object.entries(itemsIn)) {
    if (!/^\d+:\d+$/.test(k) || ++n > 3000) continue;
    items[k] = { kc: cleanNum(v?.kc ?? v), name: String(v?.name || "").slice(0, 80) };
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, { rules, items });
  return getGiftValues(conn);
}
