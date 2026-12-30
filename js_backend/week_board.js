import * as mp from "./multiplayer_store.js";
import { seasonOf, seasonStart } from "./guild_war.js";

// Thời điểm kết thúc tuần (bắt đầu mùa tiếp theo)
export function weekEnd(now) {
  return seasonStart(seasonOf(now) + 1);
}

// Đọc bảng điểm theo tuần và đảm bảo kiểu dữ liệu chuẩn
export function loadWeek(conn, name) {
  let s = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, name, () => ({}));
  if (!s.Rows || typeof s.Rows !== "object" || Array.isArray(s.Rows)) {
    s.Rows = {};
  }
  if (!Array.isArray(s.Last)) {
    s.Last = [];
  }
  if (!Array.isArray(s.Due)) {
    s.Due = [];
  }
  return s;
}

// Xếp hạng bảng tuần: Score > 0, giảm dần Score, tăng dần At, tăng dần Id
export function weekRanked(rows) {
  let list = Object.values(rows || {}).filter((r) => r && Number(r.Score) > 0);
  list.sort((a, b) => {
    if (b.Score !== a.Score) return b.Score - a.Score;
    if (a.At !== b.At) return a.At - b.At;
    return String(a.Id || "").localeCompare(String(b.Id || ""));
  });
  return list.map((r, idx) => ({
    ...r,
    Rank: idx + 1,
  }));
}

// Đồng bộ tuần, lưu lại lịch sử Due khi sang tuần mới
export function syncWeek(conn, name, now) {
  let s = loadWeek(conn, name);
  let cur = seasonOf(now);
  if (typeof s.Season !== "number" || isNaN(s.Season)) {
    s.Season = cur;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, name, s);
    return s;
  }
  if (s.Season !== cur) {
    let list = weekRanked(s.Rows);
    if (list.length > 0) {
      s.Due.push({
        Season: s.Season,
        Rows: list.slice(0, 1000).map((r) => ({
          Id: r.Id,
          Rank: r.Rank,
          Score: r.Score,
          Name: r.Name || r.GuildName || "",
          By: r.By || {},
        })),
      });
    }
    s.Last = list.slice(0, 100);
    s.Rows = {};
    s.Season = cur;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, name, s);
  }
  return s;
}

// Cộng điểm cho người chơi/hội trong tuần
export function addWeek(conn, name, now, id, gain, meta = {}, by = "") {
  let s = syncWeek(conn, name, now);
  let sid = String(id);
  let row = s.Rows[sid] || { Id: sid, Score: 0, By: {} };
  Object.assign(row, meta);
  row.Id = sid;
  row.Score += Number(gain) || 0;
  row.At = now;
  if (by) {
    let bstr = String(by);
    row.By[bstr] = (row.By[bstr] || 0) + 1;
  }
  s.Rows[sid] = row;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, name, s);
  return row;
}

// Kiểm tra xem bảng tuần đã có phần tử cần tổng kết chưa
export function weekDue(conn, name, now) {
  let s = loadWeek(conn, name);
  let cur = seasonOf(now);
  return (
    typeof s.Season === "number" &&
    (s.Due.length > 0 || (s.Season !== cur && Object.keys(s.Rows).length > 0))
  );
}

// Lấy danh sách cần trả thưởng và xóa nợ trước
export function takeDue(conn, name, now) {
  let s = syncWeek(conn, name, now);
  let due = s.Due;
  if (!due || due.length === 0) return [];
  s.Due = [];
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, name, s);
  return due;
}
