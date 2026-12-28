// Các module sự kiện đăng nhập tích lũy
export const LOGIN_EVENT_MODS = [4427, 6308, 6408];

// Tính chỉ số ngày theo múi giờ Việt Nam (UTC+7)
export function vnDay(sec) {
  return Math.floor((Number(sec) + 25200) / 86400);
}

// Thêm ngày đăng nhập vào tracker, giữ danh sách phân biệt, tăng dần, tối đa 62 ngày gần nhất
export function pushLoginDay(tracker, day) {
  if (!tracker) return [];
  const set = new Set();
  
  if (Array.isArray(tracker.Days)) {
    for (const d of tracker.Days) set.add(Number(d));
  }
  
  if (Number.isInteger(tracker.LastDay) && tracker.LastDay > 0) {
    set.add(Number(tracker.LastDay));
  }
  
  if (day !== undefined && day !== null) {
    set.add(Number(day));
  }
  
  tracker.Days = Array.from(set).sort((a, b) => a - b).slice(-62);
  return tracker.Days;
}

// Xác định phiên chạy sự kiện hiện tại dựa trên mốc thời gian lưu trữ và cấu hình mới
export function loginRun(saved, start, end) {
  const isSame = saved && typeof saved === 'object' && Array.isArray(saved.C) && Number(saved.E) > 0 && (start === saved.S || start < Number(saved.E));
  
  if (isSame) {
    const cSet = new Set(saved.C.map(Number));
    return { S: start, E: end, C: Array.from(cSet) };
  }
  
  return { S: start, E: end, C: [] };
}

// Đếm số ngày đăng nhập hợp lệ nằm trong khoảng thời gian diễn ra sự kiện
export function loginDaysInRun(tracker, run, now) {
  if (!run || !run.S || Number(run.S) <= 0) return 0;
  
  const startDay = vnDay(run.S);
  const endDay = vnDay(run.E);
  const currentDay = vnDay(now);
  const maxDay = Math.min(endDay, currentDay);
  
  const set = new Set();
  
  if (tracker) {
    if (Array.isArray(tracker.Days)) {
      for (const d of tracker.Days) set.add(Number(d));
    }
    if (Number.isInteger(tracker.LastDay) && tracker.LastDay > 0) {
      set.add(Number(tracker.LastDay));
    }
  }
  
  set.add(currentDay);
  
  let count = 0;
  for (const d of set) {
    if (d >= startDay && d <= maxDay) {
      count++;
    }
  }
  
  return count;
}
