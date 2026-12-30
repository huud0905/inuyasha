export const DAY_CAP = 7200;
export const ENERGY_ID = 16050115;

// Lấy tỷ lệ sinh Linh Khí từ bảng quan hệ, mặc định 1
export function rateOf(relTbl, mapId) {
  const row = relTbl[String(mapId)];
  if (!row || !row.reward) return 1;
  const parts = String(row.reward).split(",");
  const val = parseInt(parts[2], 10);
  return Number.isFinite(val) ? val : 1;
}

// Tính tổng giây tích lũy trong khoảng thời gian, giới hạn DAY_CAP mỗi ngày VN (UTC+7)
export function countSeconds(days, from, to) {
  if (!from || from >= to) return 0;
  if (to - from > 2592000) from = to - 2592000; // Cắt tối đa 30 ngày nếu khoảng quá dài
  let total = 0;
  let cur = from;
  while (cur < to) {
    const dayIndex = Math.floor((cur + 25200) / 86400);
    const nextDayStart = dayIndex * 86400 - 25200 + 86400;
    const end = Math.min(to, nextDayStart);
    const duration = Math.max(0, end - cur);
    const charged = days[dayIndex] || 0;
    const available = Math.max(0, DAY_CAP - charged);
    const added = Math.min(duration, available);
    if (added > 0) {
      days[dayIndex] = charged + added;
      total += added;
    }
    cur = end;
  }
  return total;
}

// Chỉ giữ lại dữ liệu của ngày hôm nay và hôm qua (theo giờ VN)
export function pruneDays(days, now) {
  if (!days || typeof days !== "object") return;
  const todayIndex = Math.floor((now + 25200) / 86400);
  const yesterdayIndex = todayIndex - 1;
  for (const k of Object.keys(days)) {
    const idx = parseInt(k, 10);
    if (idx !== todayIndex && idx !== yesterdayIndex) {
      delete days[idx];
    }
  }
}

// Thu hoạch Linh Khí cho tất cả ô của người chơi trên mọi bản đồ
export function harvest(maps, playerId, days, relTbl, now) {
  if (!maps || typeof maps !== "object") return { gain: 0, changed: false };
  let totalGain = 0;
  let changed = false;
  const myPoints = [];

  for (const mapId of Object.keys(maps)) {
    const list = maps[mapId];
    if (!Array.isArray(list)) continue;
    for (const pt of list) {
      if (String(pt.PlayerId) === String(playerId)) {
        myPoints.push({ pt, rate: rateOf(relTbl, mapId) });
      }
    }
  }

  // Xếp theo tỷ lệ giảm dần
  myPoints.sort((a, b) => b.rate - a.rate);

  for (const item of myPoints) {
    const pt = item.pt;
    if (pt.PaidAt === undefined || pt.PaidAt === null) {
      // Dữ liệu cũ chưa có PaidAt thì khởi tạo, không tính bù
      pt.PaidAt = now;
      changed = true;
    } else if (pt.PaidAt < now) {
      const secs = countSeconds(days, pt.PaidAt, now);
      if (secs > 0) {
        totalGain += secs * item.rate;
      }
      pt.PaidAt = now;
      changed = true;
    }
  }

  return { gain: totalGain, changed };
}

// Xem trước lượng Linh Khí thu được trên một ô mà không làm thay đổi trạng thái
export function previewGain(pt, days, relTbl, now) {
  if (!pt || pt.PaidAt === undefined || pt.PaidAt === null || pt.PaidAt >= now) return 0;
  const cloneDays = { ...days };
  const rate = rateOf(relTbl, pt.MapId);
  const secs = countSeconds(cloneDays, pt.PaidAt, now);
  return secs * rate;
}
