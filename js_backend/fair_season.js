import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import * as apk_config_engine from "./apk_config_engine.js";
import { seasonOf, seasonStart } from "./guild_war.js";
import { recordHistory } from "./player_history.js";
import { recordError } from "./error_log.js";

// Khởi tạo tên shared state dùng chung toàn server
const STATE = "v600_fairpvp_season";
const BOARD = "v600_fairpvp_rank";

// Tính mốc 23h Chủ Nhật của mùa
export function seasonEnd(season) {
  return seasonStart(season + 1) - 3600;
}

// Kiểm tra thời gian đã chốt sổ giao tranh trong mùa
export function fairLocked(now) {
  return now >= seasonEnd(seasonOf(now));
}

// Tải dữ liệu mùa giải và đảm bảo cấu trúc object/array hợp lệ
export function loadFairSeason(conn) {
  const s = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, STATE, () => ({}));
  if (typeof s.Played !== "object" || s.Played === null) s.Played = {};
  if (!Array.isArray(s.Last)) s.Last = [];
  return s;
}

// Tính toán xếp hạng các người chơi đã tham gia thi đấu
export function fairRows(board, s) {
  const entries = board?.Entries || {};
  const list = [];
  for (const id of Object.keys(entries)) {
    const p = s.Played[id];
    if (p && p[0] > 0) {
      const entry = entries[id];
      const winRatio = p[1] / p[0];
      list.push({ ...entry, WinRatio: winRatio });
    }
  }

  // Tiêu chí sắp xếp: Điểm giảm -> Trận tăng -> PlayerId tăng
  list.sort((a, b) => {
    if (b.Score !== a.Score) return b.Score - a.Score;
    const matchesA = s.Played[a.PlayerId][0];
    const matchesB = s.Played[b.PlayerId][0];
    if (matchesA !== matchesB) return matchesA - matchesB;
    return String(a.PlayerId).localeCompare(String(b.PlayerId));
  });

  list.forEach((r, idx) => {
    r.Rank = idx + 1;
  });
  return list;
}

// Cập nhật số trận và số trận thắng của người chơi
export function notePlayed(conn, playerId, win) {
  const s = loadFairSeason(conn);
  const p = s.Played[playerId] || [0, 0];
  p[0] = (p[0] || 0) + 1;
  if (win) p[1] = (p[1] || 0) + 1;
  s.Played[playerId] = p;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE, s);
}

// Đồng bộ trạng thái mùa giải khi đến mốc chốt hạng hoặc chuyển mùa
export function syncFairSeason(conn, now) {
  const cur = seasonOf(now);
  const s = loadFairSeason(conn);

  // Khởi tạo lần đầu nếu chưa có thông tin mùa giải
  if (!Number.isInteger(s.Season)) {
    s.Season = cur;
    s.Played = {};
    s.Last = [];
    s.Closed = cur - 1;
    delete s.Due;
    const board = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, BOARD, () => ({ Entries: {} }));
    board.Entries = {};
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE, s);
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, BOARD, board);
    return s;
  }

  // Chốt hạng mùa giải khi hết giờ thi đấu
  if (s.Closed !== s.Season && now >= seasonEnd(s.Season)) {
    const board = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, BOARD, () => ({ Entries: {} }));
    const rows = fairRows(board, s);
    s.Closed = s.Season;
    const top50 = rows.slice(0, 50).map((r) => ({ PlayerId: r.PlayerId, Rank: r.Rank, Score: r.Score }));
    if (rows.length > 0) {
      s.Due = { Season: s.Season, Rows: top50 };
    }
    s.Last = rows.slice(0, 50);
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE, s);
  }

  // Chuyển sang mùa mới và làm sạch bảng xếp hạng
  if (s.Season !== cur) {
    s.Season = cur;
    s.Played = {};
    const board = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, BOARD, () => ({ Entries: {} }));
    board.Entries = {};
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE, s);
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, BOARD, board);
  }

  return s;
}

// Kiểm tra xem có phần quà mùa cần kết toán không
export function fairDue(conn, now) {
  const s = loadFairSeason(conn);
  if (!Number.isInteger(s.Season)) return false;
  return Boolean(s.Due) || (s.Closed !== s.Season && now >= seasonEnd(s.Season));
}

// Phát quà kết thúc mùa cho top người chơi
export function settleFairSeason(conn, now) {
  const s = syncFairSeason(conn, now);
  if (!s.Due) return 0;
  const due = s.Due;
  delete s.Due;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE, s);

  let count = 0;
  for (const r of due.Rows || []) {
    const resources = fairRankResources(r.Rank);
    if (!resources || resources.length === 0) continue;
    try {
      admin_engine.sendRewardMail(conn, {
        target: r.PlayerId,
        mode: "add",
        title: `Vạn Cổ Đại Hội - Hạng ${r.Rank}`,
        content: `Bạn đạt hạng ${r.Rank} với ${r.Score} điểm trong tuần Vạn Cổ Đại Hội vừa rồi.`,
        resources,
      });
      recordHistory(r.PlayerId, {
        c: "qua",
        s: "fairpvp:season",
        n: { hang: r.Rank, diem: r.Score, mua: due.Season },
      });
      count++;
    } catch (err) {
      console.warn(err);
      recordError({
        kind: "sot_thuong",
        playerId: r.PlayerId,
        source: "Vạn Cổ Đại Hội",
        message: "Lỗi gửi quà mùa",
        detail: { mua: due.Season, hang: r.Rank, loi: String(err?.message || err) },
      });
    }
  }
  return count;
}

// Đọc cấu hình phần thưởng theo thứ hạng người chơi
export function fairRankResources(rank) {
  const items = apk_config_engine._load_items("FairpvpRankReward.json") || {};

  // Gom đệ quy các object chứa cấu hình reward
  function collect(obj, out = []) {
    if (!obj || typeof obj !== "object") return out;
    if (typeof obj.reward === "string") {
      out.push(obj);
      return out;
    }
    for (const key of Object.keys(obj)) {
      collect(obj[key], out);
    }
    return out;
  }

  const allRules = collect(items);
  const matched = allRules.find((r) => {
    const min = Number(r.rankMin);
    const max = Number(r.rankMax);
    return min <= rank && rank <= max;
  });

  if (!matched || !matched.reward) return [];

  // Tách chuỗi quà dạng sub,model,count||sub,model,count
  const parts = matched.reward.split("||").filter(Boolean);
  return parts.map((str) => {
    const [sub, model, count] = str.split(",").map(Number);
    return { ResourceTypeSub: sub, ModelId: model, Count: count };
  });
}
