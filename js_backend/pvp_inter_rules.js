export const ARENA_V2_FROM = Number(process.env.INU_ARENA_V2_FROM) || 1798736400;
export const DAILY_FIGHTS = 20;
export const STA_COST = 1;
export const MAX_DAILY_BUY = 5;
export const START_RATE = 120;
const MIN_RATE = 100;
const TOP_LV = 6;

// Danh sách tên bậc và mốc điểm phân chia tiểu bậc
const TIER_NAMES = ["Bán Yêu", "Ngoan Yêu", "Cường Yêu", "Yêu Tướng", "Yêu Vương", "Đại Yêu"];
const TIER_SUB_POINTS = {
  1: [120, 210, 300],
  2: [400, 530, 660],
  3: [800, 980, 1160],
  4: [1350, 1560, 1770, 1980],
  5: [2200, 2460, 2720, 2980, 3240],
  6: [3500]
};
const ROMAN = ["", "I", "II", "III", "IV", "V"];

// Hộp quà mốc thắng trận
export const WIN_BOXES = [
  { winNum: 2, reward: "1605,16050062,200||1112,0,50000||1605,16050114,20" },
  { winNum: 4, reward: "1605,16050062,300||1112,0,100000||1605,16050114,30" },
  { winNum: 6, reward: "1605,16050062,300||1112,0,200000||1605,16050114,50" },
  { winNum: 10, reward: "1605,16050062,450||1112,0,300000||1605,16050114,75" },
  { winNum: 15, reward: "1605,16050062,550||1112,0,450000||1605,16050114,100" },
  { winNum: 20, reward: "1605,16050062,700||1112,0,675000||1605,16050114,135" }
];

// Kiểm tra V2
export function isV2(now) {
  return now >= ARENA_V2_FROM;
}

// Mốc điểm khởi đầu bậc lớn
export function tierNeed(lv) {
  const cLv = Math.max(1, Math.min(TOP_LV, lv));
  const pts = TIER_SUB_POINTS[cLv];
  return pts ? pts[0] : MIN_RATE;
}

// Mốc điểm thăng hạng (về bậc tiếp theo)
export function promoNeed(lv) {
  if (lv >= 1 && lv <= 5) {
    return tierNeed(lv + 1);
  }
  return 0;
}

// Sàn điểm tối thiểu của bậc
export function tierFloor(lv) {
  if (lv <= 1) return MIN_RATE;
  return tierNeed(lv);
}

// Thông tin chi tiết tiểu bậc và tên hiển thị
export function tierInfo(lv, rate, rank = 0) {
  const cLv = Math.max(1, Math.min(TOP_LV, lv));
  const name = TIER_NAMES[cLv - 1] || "Bán Yêu";
  const points = TIER_SUB_POINTS[cLv] || [MIN_RATE];

  if (cLv < 6) {
    let sub = 1;
    for (let i = 0; i < points.length; i++) {
      if (rate >= points[i]) {
        sub = i + 1;
      }
    }
    const tierName = name + " " + ROMAN[sub];
    let nextNeed = 0;
    if (sub < points.length) {
      nextNeed = points[sub];
    } else {
      nextNeed = promoNeed(cLv);
    }
    return { Sub: sub, TierName: tierName, NextNeed: nextNeed };
  } else {
    // Xử lý riêng Đại Yêu (lv 6) theo rank liên server
    if (rank > 0) {
      let sub = 0;
      if (rank <= 10) sub = 5;
      else if (rank <= 20) sub = 4;
      else if (rank <= 30) sub = 3;
      else if (rank <= 40) sub = 2;
      else if (rank <= 50) sub = 1;
      else sub = 0; // ngoài top 50

      if (sub > 0) {
        return { Sub: sub, TierName: name + " " + ROMAN[sub], NextNeed: 0 };
      } else {
        return { Sub: 0, TierName: "Yêu Vương V", NextNeed: 0 };
      }
    }
    return { Sub: 0, TierName: name, NextNeed: 0 };
  }
}

// Tính khoảng cách lực lượng (FAP)
export function powerGap(ownFap, foeFap) {
  if (!ownFap || !foeFap || ownFap <= 0 || foeFap <= 0) {
    return 0;
  }
  let gap = (foeFap - ownFap) / ownFap;
  if (gap < -0.3) gap = -0.3;
  if (gap > 0.3) gap = 0.3;
  return gap;
}

// Tính điểm thay đổi sau trận đấu (delta)
export function scoreDelta({ win, alive, gap, lv }) {
  const heroAlive = (typeof alive === 'number' && !isNaN(alive)) ? Math.max(1, Math.min(6, alive)) : 3;
  const strength = Math.round((gap / 0.3) * 10);

  if (win) {
    return 30 + strength + 2 * heroAlive;
  } else {
    const baseLoss = lv >= 4 ? 28 : 20;
    const loss = Math.max(10, baseLoss - Math.max(0, strength));
    return -loss;
  }
}

// Áp dụng delta vào rate hiện tại, không thấp hơn sàn
export function applyDelta(lv, rate, delta) {
  return Math.max(tierFloor(lv), rate + delta);
}

// Thông tin mùa giải hiện tại tính theo giờ VN (UTC+7)
export function seasonInfo(now) {
  if (!isV2(now)) {
    return {
      SeasonId: 0,
      BeginDate: ARENA_V2_FROM - 28 * 86400,
      EndDate: ARENA_V2_FROM
    };
  }

  // Chuyển sang giờ VN
  const vnSec = now + 7 * 3600;
  const d = new Date(vnSec * 1000);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1; // 1..12

  // Xác định cặp tháng (1-2: 1, 3-4: 2, 5-6: 3, 7-8: 4, 9-10: 5, 11-12: 6)
  const biMonthIdx = Math.floor((month - 1) / 2) + 1;
  const seasonId = year * 10 + biMonthIdx;

  const startMonthIdx = (biMonthIdx - 1) * 2; // 0-indexed
  const beginUtcSec = Date.UTC(year, startMonthIdx, 1) / 1000 - 7 * 3600;

  // Tháng bắt đầu mùa tiếp theo
  let nextYear = year;
  let nextStartMonthIdx = startMonthIdx + 2;
  if (nextStartMonthIdx >= 12) {
    nextStartMonthIdx = 0;
    nextYear += 1;
  }
  const endUtcSec = Date.UTC(nextYear, nextStartMonthIdx, 1) / 1000 - 7 * 3600;

  return {
    SeasonId: seasonId,
    BeginDate: beginUtcSec,
    EndDate: endUtcSec
  };
}

// Cuốn chiếu mùa giải cho người chơi
export function rollSeason(info, now) {
  if (!isV2(now)) return false;
  const currentSeason = seasonInfo(now);
  if (!currentSeason || info.ArenaSeason === currentSeason.SeasonId) {
    return false;
  }

  const oldLv = Math.max(1, Math.min(TOP_LV, Number(info.Lv) || 1));
  const oldRate = Number(info.Rate) || START_RATE;
  const oldTotal = Number(info.TotalCount) || 0;

  info.LastSeason = {
    SeasonId: Number(info.ArenaSeason) || 0,
    Lv: oldLv,
    Rate: oldRate,
    TotalCount: oldTotal
  };

  const newLv = Math.max(1, oldLv - 2);
  info.Lv = newLv;
  info.Level = newLv;
  info.Dan = newLv;
  info.HistoryMaxLv = newLv; // quà lên bậc lần đầu tính lại mỗi mùa

  const newRate = newLv === 1 ? START_RATE : tierNeed(newLv);
  info.Rate = newRate;
  info.Score = newRate;

  info.TotalCount = 0;
  info.WinCount = 0;
  info.UpingWinCount = 0;
  info.UpingFailCount = 0;
  info.ArenaSeason = currentSeason.SeasonId;

  return true;
}

// So sánh xếp hạng giao tranh
export function compareInterRank(a, b) {
  const ra = Number(a?.rate) || 0;
  const rb = Number(b?.rate) || 0;
  if (ra !== rb) {
    return rb - ra; // Rate cao hơn đứng trước
  }
  const fa = Number(a?.fights) || 0;
  const fb = Number(b?.fights) || 0;
  if (ra >= 3500) {
    // Bằng điểm ở Đại Yêu thì ai đánh ít trận hơn xếp trên.
    if (fa !== fb) {
      return fa - fb;
    }
  } else {
    const fapa = Number(a?.fap) || 0;
    const fapb = Number(b?.fap) || 0;
    if (fapa !== fapb) {
      return fapb - fapa; // Fap cao hơn xếp trước
    }
  }
  const pida = String(a?.pid || '');
  const pidb = String(b?.pid || '');
  if (pida < pidb) return -1;
  if (pida > pidb) return 1;
  return 0;
}

// Lấy thông tin hiệu lực tính cho ngày hiện tại mà không làm thay đổi object gốc
export function effectiveInfo(info, now) {
  const copy = info ? { ...info } : {};
  if (!copy.Lv) copy.Lv = 1;
  if (!copy.Rate) copy.Rate = START_RATE;
  if (!copy.TotalCount) copy.TotalCount = 0;
  if (!copy.WinCount) copy.WinCount = 0;

  rollSeason(copy, now);

  return {
    Lv: Number(copy.Lv) || 1,
    Rate: Number(copy.Rate) || START_RATE,
    TotalCount: Number(copy.TotalCount) || 0,
    WinCount: Number(copy.WinCount) || 0
  };
}
