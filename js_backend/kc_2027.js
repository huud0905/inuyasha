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
    30: 50,
    80: 100,
    130: 200,
    170: 400,
    220: 750
  };
  return map[needCredit];
}

// Gốc KC của cả chương: bằng tổng trong bảng cũ, ít nhất 500, tối đa 1.000. Chương ảo (từ mã 91) dùng mức 1.000.
export function chapterTotalKc(chapter) {
  if (chapter <= 12) return 500;
  if (chapter <= 19) return 810;
  if (chapter <= 30) return 960;
  return 1000;
}

// Phần của các rương sao: 70%. Hai chương đầu giữ 60% như r906 để không rương nào bị giảm.
export function chapterStarKc(chapter) {
  return Math.floor((chapterTotalKc(chapter) * (chapter <= 12 ? 6 : 7)) / 10);
}

// Thưởng rương chương cốt truyện (star và road)
export function chapterBoxKc(filename, boxId, rows) {
  if (!rows || typeof rows !== "object") return undefined;
  const chapter = Math.floor(boxId / 10);
  const slot = boxId % 10;

  // Đếm số lượng slot hợp lệ (1 đến 3) tồn tại trong rows cho chương này
  let n = 0;
  for (let i = 1; i <= 3; i++) {
    if (rows[chapter * 10 + i] !== undefined) {
      n++;
    }
  }
  if (n <= 0 || n > 3) return undefined;

  if (slot < 1 || slot > n) return undefined;

  const total = chapterTotalKc(chapter);
  const star = chapterStarKc(chapter);
  let sum;
  let weights;
  if (filename === "BattleChapterBoxRelation.json") {
    sum = star;
    weights = [1, 2, 4].slice(0, n);
  } else if (filename === "BattleRoadBoxRelation.json") {
    sum = total - star;
    weights = [1, 1, 1].slice(0, n);
  } else {
    return undefined;
  }
  const all = weights.reduce((a, b) => a + b, 0);
  return Math.floor((sum * weights[slot - 1]) / all);
}

// Gốc, chưa cộng VIP và chăm. Khớp ApplyKc2027 ở CommonFunc.lua và InfiniteTables.lua
export const ELITE_FIRST_KC = 1000;
export const ELITE_FIGHT_KC = 300;
export const ELITE_VIRTUAL_FIRST_KC_BEFORE_2027 = 2000;
