// KC cộng thêm ở Kho Báu và rương chương: theo VIP và theo số ngày chăm. Cộng trên gốc, không nhân chồng.
import { nowTs } from "./runtime_env.js";
import { kc2027On } from "./kc_2027.js";
import { load_feature_state, save_feature_state } from "./rpc_common.js";
import { VIP_VND, vipProgressVnd } from "./first_charge.js";

const CARE = "kc_care";
const CARE_MAX = 14;
const CARE_LOSE = 7;

// Chỉ số là VIP; VIP 20 trở lên lấy mức cuối. Bản sao ở CommonFunc.lua, đổi số thì đổi cả hai.
export const VIP_PCT = [0, 5, 10, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 135, 150, 160, 170, 180, 200];

const int = (v) => Math.trunc(Number(v) || 0);

export function vipPct(vip) {
  return VIP_PCT[Math.max(0, Math.min(VIP_PCT.length - 1, int(vip)))];
}

export function carePct(days) {
  return days >= 14 ? 40 : days >= 7 ? 20 : 0;
}

// Đẩy sổ chăm tới ngày `day`: N là số đếm của các ngày đã qua, Done là hôm nay đã nhận đủ 5 rương chưa.
export function rollCare(st, day) {
  const from = int(st?.Day);
  let n = Math.max(0, Math.min(CARE_MAX, int(st?.N)));
  if (from <= 0) return { Day: day, N: 0, Done: 0 };
  if (day <= from) return { Day: from, N: n, Done: st.Done ? 1 : 0 };
  n = st.Done ? Math.min(CARE_MAX, n + 1) : Math.max(0, n - CARE_LOSE);
  n = Math.max(0, n - CARE_LOSE * (day - from - 1));
  return { Day: day, N: n, Done: 0 };
}

// Một ngày là xong khi cả 5 rương Nhiệm Vụ Ngày của chính ngày đó đã nhận. Ngày theo giờ VN.
export function careState(conn, playerId, now = nowTs()) {
  const day = Math.floor((now + 25200) / 86400);
  const st = rollCare(load_feature_state(conn, playerId, CARE, () => null), day);
  if (!st.Done) {
    const daily = load_feature_state(conn, playerId, "daily_tasks", () => null);
    const boxes = Array.isArray(daily?.RewardInfo) ? daily.RewardInfo : [];
    if (int(daily?.Day) === day && boxes.length >= 5 && boxes.every((b) => int(b?.Status) === 2)) {
      st.Done = 1;
      save_feature_state(conn, playerId, CARE, st);
    }
  }
  return st;
}

export function careDays(st) {
  return Math.min(CARE_MAX, int(st?.N) + (st?.Done ? 1 : 0));
}

function playerVip(conn, playerId) {
  const row = conn.execute("SELECT vip FROM players WHERE player_id = ?", [playerId]).fetchone();
  return Math.max(0, int(row?.vip ?? row?.[0]));
}

// KC thật nhận được từ số gốc, kèm phần của VIP và phần của chăm để ghi ra bảng quà.
export function kcBonus(conn, playerId, base, now = nowTs()) {
  const gross = Math.max(0, int(base));
  if (!kc2027On(now)) return { base: gross, total: gross, vip: 0, vipKc: 0, days: 0, careKc: 0 };
  const vip = playerVip(conn, playerId);
  const days = careDays(careState(conn, playerId, now));
  const total = Math.floor((gross * (100 + vipPct(vip) + carePct(days))) / 100);
  const vipKc = carePct(days) > 0 ? Math.floor((gross * vipPct(vip)) / 100) : total - gross;
  return { base: gross, total, vip, vipKc, days, careKc: total - gross - vipKc };
}

// Nhân phần KC (1111) trong một món quà. Trả bản sao, không sửa bảng cấu hình dùng chung.
export function addKcBonus(conn, playerId, reward, now = nowTs()) {
  const attrs = reward?.PlayerAttr;
  if (!Array.isArray(attrs)) return { reward, bonus: null };
  let bonus = null;
  const list = attrs.map((row) => {
    if (bonus || int(row?.ResourceTypeSub) !== 1111) return row;
    bonus = kcBonus(conn, playerId, row.Num ?? row.Count, now);
    const out = { ...row, Num: bonus.total };
    if (row.Count !== undefined) out.Count = bonus.total;
    return out;
  });
  return { reward: { ...reward, PlayerAttr: list }, bonus };
}

// Dòng nhỏ dưới bảng quà, ví dụ "gồm +80 nhờ VIP 6, +80 nhờ chăm 14 ngày". Không được cộng thì rỗng.
export function kcNote(bonuses) {
  const list = (Array.isArray(bonuses) ? bonuses : [bonuses]).filter(Boolean);
  const sum = (key) => list.reduce((total, b) => total + b[key], 0);
  const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ".");
  const parts = [];
  if (sum("vipKc") > 0) parts.push(`+${num(sum("vipKc"))} nhờ VIP ${list[0].vip}`);
  if (sum("careKc") > 0) parts.push(`+${num(sum("careKc"))} nhờ chăm ${list[0].days} ngày`);
  return parts.length > 0 ? `gồm ${parts.join(", ")}` : "";
}

// Thông tin cho hai dòng ở màn Kho Báu.
export function kcInfo(conn, playerId, now = nowTs()) {
  const vip = playerVip(conn, playerId);
  const care = careState(conn, playerId, now);
  const days = careDays(care);
  const info = { Vip: vip, VipPct: vipPct(vip), CareDays: days, CareDone: care.Done, CarePct: carePct(days) };
  if (vip + 1 < VIP_PCT.length) {
    const charge = load_feature_state(conn, playerId, "player_charge_events", () => ({}));
    info.NextVip = vip + 1;
    info.NextPct = vipPct(vip + 1);
    info.NeedVnd = Math.max(0, VIP_VND[vip + 1] - vipProgressVnd(charge, vip));
  }
  return info;
}
