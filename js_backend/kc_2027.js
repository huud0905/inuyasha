// Module xử lý quy tắc kim cương (KC, resource type 1111) từ năm 2027
import { nowTs } from "./runtime_env.js";

// Mốc thời gian kích hoạt: 01/01/2027 00:00:00 VN (unix 1798736400)
export const KC_2027_FROM =
  typeof process !== "undefined" && process.env && process.env.INU_KC_2027_FROM
    ? Number(process.env.INU_KC_2027_FROM) || 1798736400
    : 1798736400;

export function kc2027On(now = nowTs()) {
  return now >= KC_2027_FROM;
}

// Thay thế số lượng KC trong chuỗi tài nguyên "1111,0,N||..."
export function setKc(resStr, n) {
  if (typeof resStr !== "string") return resStr;
  // Regex khớp entry 1111 ở đầu chuỗi hoặc sau dấu "||"
  const regex = /(^|\|\|)(1111,0,)\d+/g;
  return resStr.replace(regex, `$1$2${n}`);
}

// Thưởng hằng ngày dựa theo needCredit
export function dailyChestKc(needCredit) {
  const map = {
    30: 60,
    80: 120,
    130: 240,
    170: 480,
    220: 1000
  };
  return map[needCredit];
}

// Số KC ghi trong bảng cũ (mức trước 1/1/2027)
function oldKc(resStr) {
  return Number(String(resStr ?? "").match(/(?:^|\|\|)1111,0,(\d+)/)?.[1] ?? 0);
}

// Mức mới khoảng 80% mức cũ, làm tròn tới 10. Bản sao ở ApplyKc2027 trong CommonFunc.lua, đổi thì đổi cả hai.
function near80(old) {
  return Math.round((old * 8) / 100) * 10;
}

// Sàn từng rương: mức 500 mỗi chương của r906. Khoá là số rương của chương.
const BOX_FLOOR = {
  "BattleChapterBoxRelation.json": { 1: [300], 2: [100, 200], 3: [50, 100, 200] },
  "BattleRoadBoxRelation.json": { 1: [200], 2: [100, 100], 3: [50, 50, 50] }
};

// Gốc KC của một rương chương (sao hoặc đường). Chương ảo từ mã 91 lấy rương mẫu nhân hệ số, như trước 2027.
export function chapterBoxKc(filename, boxId, rows) {
  const floors = BOX_FLOOR[filename];
  if (!floors || !rows || typeof rows !== "object") return undefined;
  let chapter = Math.floor(boxId / 10);
  const slot = boxId % 10;
  let mult = 1;
  if (chapter >= 91) {
    mult = 1 + Math.min(3, (chapter - 90) * 0.02);
    chapter = 81 + ((chapter - 91) % 10);
  }
  const count = [1, 2, 3].filter((i) => rows[chapter * 10 + i] !== undefined).length;
  const floor = floors[count]?.[slot - 1];
  if (floor === undefined) return undefined;
  const old = Math.trunc(oldKc(rows[chapter * 10 + slot]?.outputResource) * mult);
  return Math.max(floor, near80(old));
}

// Quà qua ải tinh anh lần đầu, gốc chưa cộng VIP và chăm. Khớp ApplyKc2027 ở CommonFunc.lua
export function eliteFirstKc(oldReward) {
  return Math.max(1000, near80(oldKc(oldReward)));
}

export const ELITE_FIGHT_KC = 300;
export const ELITE_VIRTUAL_FIRST_KC_BEFORE_2027 = 2000;
// Ải tinh anh ảo (mã 47 trở lên). Khớp CommonFunc.lua, InfiniteTables.lua và LuaHostExtensions.js
export const ELITE_VIRTUAL_FIRST_KC = near80(ELITE_VIRTUAL_FIRST_KC_BEFORE_2027);
