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

  let table;
  if (filename === "BattleChapterBoxRelation.json") {
    // Star boxes
    const starMap = {
      1: [300],
      2: [100, 200],
      3: [50, 100, 200]
    };
    table = starMap[n];
  } else if (filename === "BattleRoadBoxRelation.json") {
    // Road boxes
    const roadMap = {
      1: [200],
      2: [100, 100],
      3: [50, 50, 50]
    };
    table = roadMap[n];
  }

  if (!table || slot < 1 || slot > n) return undefined;
  return table[slot - 1];
}

export const ELITE_FIRST_KC = 500;
export const ELITE_FIGHT_KC = 300;
export const ELITE_VIRTUAL_FIRST_KC_BEFORE_2027 = 2000;
