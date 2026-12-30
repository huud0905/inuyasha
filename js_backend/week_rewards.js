import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import * as apk_config_engine from "./apk_config_engine.js";
import { recordHistory } from "./player_history.js";
import { recordError } from "./error_log.js";
import { weekDue, takeDue } from "./week_board.js";

export const GOD_WEEK = "v600_goddomain_week";
export const GFB_WEEK = "v600_guildfb_week";
const TOP_PAY = "pvp_top32_pay";
const TOP_BRACKET = "pvp_inter_top_bracket";
const WEEK_SEC = 7 * 86400;

// Đọc và phân giải tài nguyên thưởng theo hạng từ file cấu hình
export function rankResources(file, rank) {
  let raw = apk_config_engine._load_items(file);
  if (!raw) return [];
  let collected = [];
  function collect(obj) {
    if (!obj || typeof obj !== "object") return;
    if (typeof obj.reward === "string" && (obj.rankMin !== undefined || obj.rankMax !== undefined)) {
      collected.push(obj);
    } else {
      for (let k of Object.keys(obj)) {
        collect(obj[k]);
      }
    }
  }
  collect(raw);
  let rNum = Number(rank);
  let matched = collected.find((item) => {
    let rMin = item.rankMin !== undefined ? Number(item.rankMin) : -Infinity;
    let rMax = item.rankMax !== undefined ? Number(item.rankMax) : Infinity;
    return rNum >= rMin && rNum <= rMax;
  });
  if (!matched || !matched.reward) return [];
  let result = [];
  let parts = String(matched.reward).split("||");
  for (let p of parts) {
    let segs = p.split(",");
    if (segs.length >= 3) {
      result.push({
        ResourceTypeSub: Number(segs[0]) || 0,
        ModelId: Number(segs[1]) || 0,
        Count: Number(segs[2]) || 0,
      });
    }
  }
  return result;
}

// Gửi thư thưởng cho 1 người chơi
function sendRank(conn, { playerId, file, rank, title, content, source, tag, season }) {
  let resources = rankResources(file, rank);
  if (!resources || resources.length === 0) return 0;
  try {
    admin_engine.sendRewardMail(conn, {
      target: playerId,
      mode: "add",
      title,
      content,
      resources,
    });
    recordHistory(playerId, { c: "qua", s: tag, n: { hang: rank, mua: season } });
    return 1;
  } catch (err) {
    console.warn(`[WeekRewards] ${source} ${playerId}:`, err?.message || err);
    recordError({
      kind: "sot_thuong",
      playerId,
      source,
      message: "Lỗi gửi quà hạng tuần",
      detail: { mua: season, hang: rank, loi: String(err?.message || err) },
    });
    return 0;
  }
}

// Tổng kết Thành Trên Mây
export function settleGodDomain(conn, now) {
  let dues = takeDue(conn, GOD_WEEK, now);
  let count = 0;
  for (let due of dues) {
    let season = due.Season;
    for (let r of (due.Rows || [])) {
      count += sendRank(conn, {
        playerId: r.Id,
        file: "GoddomainPointrankRelation.json",
        rank: r.Rank,
        title: `Thành Trên Mây - Hạng ${r.Rank}`,
        content: `Tuần vừa rồi bạn đạt hạng ${r.Rank} với ${r.Score} Vinh Dự ở Thành Trên Mây.`,
        source: "Thành Trên Mây",
        tag: "goddomain:week",
        season,
      });
    }
  }
  return count;
}

// Tổng kết Phó Bản Công Hội
export function settleGuildFb(conn, sid, now) {
  let dues = takeDue(conn, GFB_WEEK, now);
  let reg = mp.loadGuildRegistry(conn, sid) || {};
  let count = 0;
  for (let due of dues) {
    let season = due.Season;
    for (let r of (due.Rows || [])) {
      let g = reg.guilds?.[r.Id];
      if (!g || !g.Members) continue;
      let byMap = r.By || {};
      let name = r.Name || g.Name || "";
      for (let m of g.Members) {
        let pid = String(m.PlayerId || m.Id || "");
        if (pid && (byMap[pid] || 0) > 0) {
          count += sendRank(conn, {
            playerId: pid,
            file: "GuildFbRankingRelation.json",
            rank: r.Rank,
            title: `Phó Bản Công Hội - Hạng ${r.Rank}`,
            content: `Tuần vừa rồi Công Hội ${name} đạt hạng ${r.Rank} ở Phó Bản với ${r.Score} điểm.`,
            source: "Phó Bản Công Hội",
            tag: "guildfb:week",
            season,
          });
        }
      }
    }
  }
  return count;
}

// Tính hạng top 32 liên server từ các bảng đấu
// Người thắng còn xuất hiện ở vòng sau nên hạng tự nhỏ dần; mỗi người giữ hạng nhỏ nhất
export function top32Ranks(rows) {
  if (!Array.isArray(rows)) return {};
  let ranks = {};
  for (let row of rows) {
    let h = Number(row.Strong) || 32;
    let assign = (pid, r) => {
      if (!pid) return;
      let spid = String(pid);
      if (ranks[spid] === undefined || r < ranks[spid]) ranks[spid] = r;
    };
    if (h === 1) {
      assign(row.WinnerId, 1);
      assign(row.WinnerId === row.AttackerId ? row.DefenderId : row.AttackerId, 2);
    } else {
      assign(row.AttackerId, h);
      assign(row.DefenderId, h);
    }
  }
  return ranks;
}

// Lưu thông tin top 32 trước khi bị đè
export function noteTop32(conn) {
  let b = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, TOP_BRACKET, () => null);
  if (!b || !Array.isArray(b.rows) || typeof b.week !== "number") return;
  let s = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, TOP_PAY, () => ({ Open: {}, Paid: [] }));
  if (!s.Open || typeof s.Open !== "object") s.Open = {};
  if (!Array.isArray(s.Paid)) s.Paid = [];
  let wStr = String(b.week);
  if (s.Paid.includes(b.week) || s.Paid.includes(Number(b.week))) return;
  let cur = s.Open[wStr];
  if (!cur || cur.BuiltAt !== b.builtAt) {
    s.Open[wStr] = {
      BuiltAt: b.builtAt,
      Ranks: top32Ranks(b.rows),
    };
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, TOP_PAY, s);
  }
}

// Kiểm tra xem có tuần top 32 nào đến hạn trả thưởng chưa
export function top32Due(conn, now) {
  let s = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, TOP_PAY, () => null);
  if (!s || !s.Open) return false;
  for (let wStr of Object.keys(s.Open)) {
    let wNum = Number(wStr);
    if (!isNaN(wNum) && now >= wNum + WEEK_SEC - 3600) {
      return true;
    }
  }
  return false;
}

// Tổng kết và phát thưởng Top 32 Liên Server
export function settleTop32(conn, now) {
  let s = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, TOP_PAY, () => null);
  if (!s || !s.Open) return 0;
  let count = 0;
  let changed = false;
  for (let wStr of Object.keys(s.Open)) {
    let wNum = Number(wStr);
    if (isNaN(wNum) || now < wNum + WEEK_SEC - 3600) continue;
    let data = s.Open[wStr];
    delete s.Open[wStr];
    s.Paid.push(wNum);
    if (s.Paid.length > 8) {
      s.Paid = s.Paid.slice(-8);
    }
    changed = true;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, TOP_PAY, s);

    let ranks = data?.Ranks || {};
    for (let pid of Object.keys(ranks)) {
      if (mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid) || !mp.getPlayerRow(conn, pid)) {
        continue;
      }
      let rank = ranks[pid];
      count += sendRank(conn, {
        playerId: pid,
        file: "PvpinterTopRewardRelation.json",
        rank,
        title: `Top 32 Liên Server - ${rank === 1 ? "Vô Địch" : "Top " + rank}`,
        content: `Tuần vừa rồi bạn ${rank === 1 ? "vô địch" : "vào Top " + rank + " của"} Top 32 Liên Server. Quà tính theo hạng cao nhất trong 4 bảng.`,
        source: "Top 32 Liên Server",
        tag: "top32:week",
        season: wNum,
      });
    }
  }
  if (changed) {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, TOP_PAY, s);
  }
  return count;
}

// Kiểm tra tổng quát quà tuần đến hạn
export function weekRewardsDue(conn, now) {
  return weekDue(conn, GOD_WEEK, now) || weekDue(conn, GFB_WEEK, now) || top32Due(conn, now);
}

// Thực thi tổng kết toàn bộ quà tuần
export function settleWeekRewards(conn, sid, now) {
  let god = 0, gfb = 0, top = 0;
  try {
    god = settleGodDomain(conn, now);
  } catch (err) {
    console.warn(`[WeekRewards] GodDomain:`, err?.message || err);
  }
  try {
    gfb = settleGuildFb(conn, sid, now);
  } catch (err) {
    console.warn(`[WeekRewards] GuildFb:`, err?.message || err);
  }
  try {
    top = settleTop32(conn, now);
  } catch (err) {
    console.warn(`[WeekRewards] Top32:`, err?.message || err);
  }
  return { god, gfb, top };
}
