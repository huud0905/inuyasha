// js_backend/gddh_board.js
import * as mp from "./multiplayer_store.js";

// Hằng số cấu hình
const SCOPE = "__gddh_settle__";
const FEATURE = "gddh_board";

// Biến module
let board = null;         // Map<playerId, row>
let builtAt = 0;          // Timestamp lúc build board
let dirty = false;        // Cờ đánh dấu cần lưu

/**
 * So sánh 2 row Võ Đấu
 * integral giảm dần, fap giảm dần, playerId tăng dần
 */
export function compareGddh(a, b) {
  if (b.integral !== a.integral) {
    return b.integral - a.integral;
  }
  if (b.fap !== a.fap) {
    return b.fap - a.fap;
  }
  return a.playerId.localeCompare(b.playerId);
}

/**
 * Đọc danh sách sống của Võ Đấu từ DB
 */
export function listLiveGddh(conn) {
  const sql = `
    SELECT s.player_id, s.data_json, p.lv, p.fap, p.player_name, p.server_id, p.head_image_id, p.fashion_model_id 
    FROM player_feature_state s 
    JOIN players p ON p.player_id = s.player_id 
    WHERE s.feature = 'gddh'
  `;
  const rows = conn.execute(sql, []).fetchall();
  const result = [];
  const regs = new Map(); // đọc sổ công hội một lần cho mỗi máy chủ

  for (const r of rows) {
    const pid = r.player_id;
    if (!pid || !/^\d{15}$/.test(pid) || mp.isQaPlayerId(pid)) {
      continue;
    }

    let integral = 0;
    try {
      const parsed = JSON.parse(r.data_json);
      integral = Number(parsed?.Integral) || 0;
    } catch (e) {
      // Bỏ qua lỗi parse JSON
    }

    let guildId = "";
    let guildName = "";
    let guildLv = 0;
    try {
      const sid = Number(r.server_id) || 1;
      if (!regs.has(sid)) regs.set(sid, mp.loadGuildRegistry(conn, sid));
      const reg = regs.get(sid);
      const guild = reg?.guilds?.[reg?.memberToGuild?.[pid]];
      if (guild) {
        guildId = String(guild.Id || "");
        guildName = String(guild.Name || "");
        guildLv = Number(guild.Lv) || 0;
      }
    } catch (e) {
      // Bỏ qua lỗi khi lấy guild
    }

    result.push({
      playerId: pid,
      integral,
      lv: r.lv || 0,
      fap: r.fap || 0,
      playerName: r.player_name || "",
      serverId: Number(r.server_id) || 1,
      head: r.head_image_id || 12010004,
      fashion: r.fashion_model_id || 0,
      guildId,
      guildName,
      guildLv
    });
  }

  return result;
}

/**
 * Nạp/Cập nhật và lấy danh sách bảng xếp hạng Võ Đấu
 */
export function rankedGddh(conn, self = null) {
  if (board === null) {
    board = new Map();
    const saved = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ rows: [], builtAt: 0 }));
    builtAt = saved && saved.builtAt ? saved.builtAt : 0;
    if (saved && Array.isArray(saved.rows)) {
      for (const r of saved.rows) {
        if (r && r.playerId) {
          board.set(r.playerId, r);
        }
      }
    }
  }

  const liveList = listLiveGddh(conn);
  const liveMap = new Map();

  for (const liveRow of liveList) {
    liveMap.set(liveRow.playerId, liveRow);
    const existing = board.get(liveRow.playerId);

    if (liveRow.integral > 100) {
      if (!existing || 
          existing.integral !== liveRow.integral || 
          existing.lv !== liveRow.lv || 
          existing.fap !== liveRow.fap || 
          existing.playerName !== liveRow.playerName || 
          existing.guildId !== liveRow.guildId) {
        board.set(liveRow.playerId, liveRow);
        dirty = true;
      }
    } else {
      if (board.has(liveRow.playerId)) {
        board.delete(liveRow.playerId);
        dirty = true;
      }
    }
  }

  // Xử lý self nếu có điểm mới nhất chưa lưu
  if (self && self.playerId) {
    const existing = board.get(self.playerId);
    if (existing) {
      if (self.integral <= 100) {
        board.delete(self.playerId);
        dirty = true;
      } else if (existing.integral !== self.integral) {
        existing.integral = self.integral;
        dirty = true;
      }
    } else if (self.integral > 100 && liveMap.has(self.playerId)) {
      const liveRow = liveMap.get(self.playerId);
      liveRow.integral = self.integral;
      board.set(self.playerId, liveRow);
      dirty = true;
    }
  }

  // Chuyển map sang mảng và sắp xếp
  const arr = Array.from(board.values());
  arr.sort(compareGddh);

  // Thêm field rank
  return arr.map((item, i) => ({ ...item, rank: i + 1 }));
}

/**
 * Lấy thứ hạng Võ Đấu của 1 người chơi
 */
export function gddhRankOf(conn, playerId, integral) {
  const ranked = rankedGddh(conn, { playerId, integral });
  const found = ranked.find(r => r.playerId === playerId);
  if (found) {
    return found.rank;
  }
  return ranked.length + 1;
}

/**
 * Xây dựng lại hoàn toàn bảng xếp hạng từ live list (integral > 100)
 */
export function rebuildGddhBoard(conn) {
  const liveList = listLiveGddh(conn);
  board = new Map();
  for (const r of liveList) {
    if (r.integral > 100) {
      board.set(r.playerId, r);
    }
  }
  builtAt = Math.floor(Date.now() / 1000);
  const arr = Array.from(board.values());
  arr.sort(compareGddh);

  mp.saveSharedState(conn, SCOPE, FEATURE, { rows: arr, builtAt });
  dirty = false;
}

// Nhân vật bị admin xoá phải rời bảng ngay; người chơi chỉ rời bộ nhớ thì vẫn giữ.
export function dropFromGddhBoard(conn, playerId) {
  try {
    if (!playerId) return;
    const pid = String(playerId);
    if (board !== null) {
      board.delete(pid);
    }
    if (!conn) return;
    const saved = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ rows: [], builtAt: 0 }));
    if (saved && Array.isArray(saved.rows)) {
      const nextRows = saved.rows.filter(r => r?.playerId !== pid);
      if (nextRows.length !== saved.rows.length) {
        mp.saveSharedState(conn, SCOPE, FEATURE, {
          rows: nextRows,
          builtAt: saved.builtAt || 0,
        });
      }
    }
  } catch (e) {
    // Bỏ qua lỗi để không bao giờ throw
  }
}

/**
 * Lưu bảng nếu có thay đổi (máy chủ gọi định kỳ, không lưu trong lúc xem màn hình)
 */
export function flushGddhBoard(conn) {
  if (board === null || !dirty) return false;
  mp.saveSharedState(conn, SCOPE, FEATURE, { rows: [...board.values()], builtAt });
  dirty = false;
  return true;
}

/**
 * Kiểm tra xem shared state đã có builtAt chưa
 */
export function gddhBoardMissing(conn) {
  const saved = mp.loadSharedState(conn, SCOPE, FEATURE, () => ({ rows: [], builtAt: 0 }));
  return !saved || !saved.builtAt;
}

/**
 * Xếp hạng các Bang hội dựa trên điểm tổng Võ Đấu
 */
export function rankGddhGuilds(list) {
  const guildMap = new Map();

  for (const item of list) {
    if (!item.guildId) continue;
    let g = guildMap.get(item.guildId);
    if (!g) {
      g = {
        guildId: item.guildId,
        guildName: item.guildName || "",
        guildLv: item.guildLv || 0,
        score: 0
      };
      guildMap.set(item.guildId, g);
    }
    g.score += (item.integral || 0);
  }

  const guilds = Array.from(guildMap.values());
  guilds.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return Number(a.guildId) - Number(b.guildId);
  });

  return guilds.map((g, i) => ({ ...g, rank: i + 1 }));
}

/**
 * Giờ chốt thưởng mùa gần nhất sắp tới: 23:00 giờ VN của ngày có số ngày chia 5 dư 1 hoặc 4 (khớp settleDueGddhRewards)
 */
export function nextGddhSeasonEnd(now) {
  for (let day = Math.floor((now + 25200) / 86400); ; day++) {
    const moment = day * 86400 - 25200 + 23 * 3600;
    if ((day % 5 === 1 || day % 5 === 4) && moment > now) return moment;
  }
}
