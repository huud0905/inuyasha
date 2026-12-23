import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import * as apk_config_engine from "./apk_config_engine.js";
import { nowTs } from "./runtime_env.js";
import { recordHistory } from "./player_history.js";
import { recordError } from "./error_log.js";

/**
 * Tính chỉ số ngày theo giờ Việt Nam (UTC+7).
 * dayKey(sec) = Math.floor((sec + 7 * 3600) / 86400).
 *
 * @param {number} sec - Unix timestamp tính bằng giây.
 * @returns {number} Chỉ số ngày VN.
 */
export function gddhVnDayKey(sec) {
  return Math.floor((Number(sec) + 7 * 3600) / 86400);
}

/**
 * Thời điểm quyết toán cho ngày D (23:00 giờ Việt Nam).
 * D * 86400 - 7 * 3600 + 23 * 3600.
 *
 * @param {number} dayKey - Chỉ số ngày VN.
 * @returns {number} Unix timestamp lúc 23:00 VN.
 */
function gddhSettleMoment(dayKey) {
  return dayKey * 86400 - 7 * 3600 + 23 * 3600;
}

/**
 * Kiểm tra xem có ngày quyết toán GDDH nào đang chờ xử lý hay không.
 *
 * @param {object} conn - Kết nối cơ sở dữ liệu.
 * @param {number} [nowSecArg=nowTs()] - Timestamp hiện tại (giây).
 * @returns {boolean} true nếu có ngày đến hạn cần quyết toán, false nếu không hoặc có lỗi.
 */
export function isGddhSettleDue(conn, nowSecArg = nowTs()) {
  try {
    const nowSec = Number(nowSecArg) || nowTs();
    const currentDay = gddhVnDayKey(nowSec);
    const settleMoment = gddhSettleMoment(currentDay);
    const latestDueDay = nowSec >= settleMoment ? currentDay : currentDay - 1;

    const settleScope = "__gddh_settle__";
    const settleFeature = "gddh_settle";
    const settleState = mp.loadSharedState(conn, settleScope, settleFeature, () => ({
      lastDayKey: 0,
      initialized: false
    }));

    return Boolean(settleState?.initialized && latestDueDay - settleState.lastDayKey > 0);
  } catch (err) {
    console.warn("[GDDH] Không kiểm tra được lịch trao thưởng:", err);
    return false;
  }
}

/**
 * Phân tích chuỗi tài nguyên "type,modelId,count||type2,modelId2,count2".
 * Bỏ qua các mục có type <= 0 hoặc count <= 0.
 *
 * @param {string} str - Chuỗi tài nguyên thô từ cấu hình.
 * @returns {Array<{ ResourceTypeSub: number, ModelId: number, Count: number }>}
 */
function parseRes(str) {
  if (!str || str === "0" || typeof str !== "string") return [];
  const entries = str.split("||");
  const result = [];
  for (const entry of entries) {
    const parts = entry.trim().split(",");
    if (parts.length >= 3) {
      const type = Number(parts[0]);
      const modelId = Number(parts[1]);
      const count = Number(parts[2]);
      if (type > 0 && count > 0) {
        result.push({
          ResourceTypeSub: type,
          ModelId: modelId,
          Count: count
        });
      }
    }
  }
  return result;
}

/**
 * Thu thập đệ quy tất cả các object cấu hình có cả thuộc tính rankMin và rewardsType.
 *
 * @param {*} obj - Dữ liệu JSON cấu hình đã tải.
 * @returns {Array<Object>} Mảng các dòng cấu hình phẳng.
 */
function flattenRows(obj) {
  const result = [];
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if ("rankMin" in node && "rewardsType" in node) {
      result.push(node);
      return;
    }
    for (const val of Object.values(node)) {
      walk(val);
    }
  }
  walk(obj);
  return result;
}

/**
 * Tìm dòng phần thưởng theo thứ hạng và loại mùa giải.
 *
 * @param {Array<Object>} rows - Danh sách dòng cấu hình.
 * @param {number} rank - Thứ hạng cần tra cứu.
 * @param {number|null} rewardsType - 0 (mùa 3 ngày), 1 (mùa 2 ngày) hoặc null.
 * @returns {Object|null}
 */
function findBracketRow(rows, rank, rewardsType = null) {
  for (const row of rows) {
    const rMin = Number(row.rankMin);
    const rMax = Number(row.rankMax);
    if (rMin <= rank && rank <= rMax) {
      if (rewardsType == null || Number(row.rewardsType) === Number(rewardsType)) {
        return row;
      }
    }
  }
  return null;
}

/**
 * Lấy ngưỡng điểm cá nhân tối thiểu để nhận thưởng công hội từ GddhConfig.json.
 *
 * @param {*} cfg - Dữ liệu GddhConfig.
 * @returns {number} Ngưỡng điểm (mặc định 2000).
 */
function getGuildPointLimit(cfg) {
  if (!cfg) return 2000;
  if (Array.isArray(cfg)) {
    for (const item of cfg) {
      if (item && item.pointLimit != null) {
        return Number(item.pointLimit) || 2000;
      }
    }
  } else if (typeof cfg === "object") {
    if (cfg.pointLimit != null) return Number(cfg.pointLimit) || 2000;
    for (const val of Object.values(cfg)) {
      if (val && typeof val === "object" && val.pointLimit != null) {
        return Number(val.pointLimit) || 2000;
      }
    }
  }
  return 2000;
}

/**
 * Quyết toán phần thưởng xếp hạng giải Đấu Võ (GDDH).
 * Chạy định kỳ, tự động gửi thư thưởng ngày, thưởng mùa và thưởng công hội.
 *
 * @param {Object} conn - Kết nối cơ sở dữ liệu (SQLite wrapper).
 * @param {number} [nowSecArg=nowTs()] - Timestamp hiện tại (giây).
 * @returns {{ initialized?: boolean, settledDays?: number[], mails?: number, error?: string }}
 */
export function settleDueGddhRewards(conn, nowSecArg = nowTs()) {
  try {
    const now = Number(nowSecArg) || nowTs();
    const currentDay = gddhVnDayKey(now);
    const isCurrentDayDue = now >= gddhSettleMoment(currentDay);
    const latestDueDay = isCurrentDayDue ? currentDay : currentDay - 1;

    // Tải trạng thái quyết toán toàn server
    // Tiền tố `__` bắt buộc để trạng thái được ghi xuyên xuống Turso (không bị coi là player id)
    const settleScope = "__gddh_settle__";
    const settleFeature = "gddh_settle";
    const settleState = mp.loadSharedState(conn, settleScope, settleFeature, () => ({
      lastDayKey: 0,
      initialized: false
    }));

    // Khởi tạo lần đầu: chỉ ghi nhận ngày đến hạn gần nhất để không trả thưởng truy lĩnh các ngày đã qua; giữ nguyên điểm người chơi
    if (!settleState.initialized) {
      settleState.initialized = true;
      settleState.lastDayKey = latestDueDay;
      mp.saveSharedState(conn, settleScope, settleFeature, settleState);
      return { initialized: true };
    }

    // Kiểm tra số ngày cần quyết toán
    const missedCount = latestDueDay - settleState.lastDayKey;
    if (missedCount <= 0) {
      return { settledDays: [], mails: 0 };
    }

    // Xử lý tối đa 5 ngày mỗi lần gọi; bỏ qua ngày cũ nếu trễ quá 5 ngày
    let startDay = settleState.lastDayKey + 1;
    if (missedCount > 5) {
      settleState.lastDayKey = latestDueDay - 5;
      mp.saveSharedState(conn, settleScope, settleFeature, settleState);
      startDay = settleState.lastDayKey + 1;
    }

    // Tải cấu hình thưởng một lần cho phiên quyết toán
    const rawRankCfg = apk_config_engine._load_items("GddhRankRewardRelation.json");
    const rawGuildCfg = apk_config_engine._load_items("GddhGuildrewardRelation.json");
    const rawGddhCfg = apk_config_engine._load_items("GddhConfig.json");

    const rankRewardRows = flattenRows(rawRankCfg);
    const guildRewardRows = flattenRows(rawGuildCfg);
    const pointLimit = getGuildPointLimit(rawGddhCfg);

    const settledDays = [];
    let totalMails = 0;

    for (let D = startDay; D <= latestDueDay; D++) {
      // LƯU TRƯỚC lastDayKey = D để đảm bảo tính bất biến nếu tiến trình bị crash
      settleState.lastDayKey = D;
      mp.saveSharedState(conn, settleScope, settleFeature, settleState);

      // a. Lấy danh sách người tham gia (Integral > 100)
      const featureRows = conn.execute(
        "SELECT player_id, data_json FROM player_feature_state WHERE feature = 'gddh'",
        []
      ).fetchall();

      const participants = [];
      for (const fRow of featureRows) {
        const pid = String(fRow.player_id);
        if (!pid.match(/^\d{15}$/) || mp.isQaPlayerId(pid)) continue;
        let data = null;
        try {
          data = typeof fRow.data_json === "string" ? JSON.parse(fRow.data_json) : fRow.data_json;
        } catch (_) {}
        const integral = Number(data?.Integral || 0);
        if (integral > 100) {
          // Dữ liệu sót lại của nhân vật đã xoá: không xếp hạng, nếu không sẽ đẩy người thật xuống một hạng
          const pRow = conn.execute(
            "SELECT lv, fap, player_name FROM players WHERE player_id = ?",
            [pid]
          ).fetchone();
          if (!pRow) continue;
          participants.push({
            playerId: pid,
            integral,
            lv: Number(pRow.lv || 1),
            fap: Number(pRow.fap || 0),
            playerName: pRow.player_name || ""
          });
        }
      }

      // Sắp xếp: Integral giảm dần -> fap giảm dần -> player_id tăng dần
      participants.sort((a, b) => {
        if (b.integral !== a.integral) {
          return b.integral - a.integral;
        }
        if (b.fap !== a.fap) {
          return b.fap - a.fap;
        }
        return a.playerId.localeCompare(b.playerId);
      });

      // Gán thứ hạng bắt đầu từ 1
      participants.forEach((p, idx) => {
        p.rank = idx + 1;
      });

      // b. Thưởng ngày cho từng người tham gia
      for (const p of participants) {
        // Ưu tiên dòng rewardsType 0, nếu không có lấy 1 (cả hai cùng perRewardRawGold)
        let row = findBracketRow(rankRewardRows, p.rank, 0);
        if (!row) {
          row = findBracketRow(rankRewardRows, p.rank, 1);
        }
        const perRewardRawGold = Number(row?.perRewardRawGold || 0);
        const gold = Math.min(perRewardRawGold * p.lv, 9e15);

        if (gold > 0) {
          const title = `Võ Đấu - Thưởng ngày (Hạng ${p.rank})`;
          const content = `Chúc mừng bạn đã đạt hạng ${p.rank} với ${p.integral} điểm trong ngày thi đấu Võ Đấu hôm nay. Phần thưởng đã được gửi vào Khu Quà.`;
          try {
            admin_engine.sendRewardMail(conn, {
              target: p.playerId,
              mode: "add",
              title,
              content,
              resources: [{ ResourceTypeSub: 1112, ModelId: 0, Count: gold }]
            });
            recordHistory(p.playerId, {
              c: "qua",
              s: "gddh:daily",
              n: { hang: p.rank, diem: p.integral, ngay: D }
            });
            totalMails++;
          } catch (err) {
            console.warn(`[GDDH] Lỗi gửi thưởng ngày cho ${p.playerId}:`, err);
            recordError({
              kind: "sot_thuong",
              playerId: p.playerId,
              source: "Võ Đấu",
              message: "Lỗi gửi thưởng ngày",
              detail: {
                ngay: D,
                ...(p.rank != null ? { hang: p.rank } : {}),
                ...(p.integral != null ? { diem: p.integral } : {}),
                loi: err?.message || String(err)
              }
            });
          }
        }
      }

      // c. Kiểm tra kết thúc mùa giải (chu kỳ 5 ngày)
      const pos = ((D % 5) + 5) % 5;
      const isSeasonEnd = (pos === 1 || pos === 4);

      if (isSeasonEnd) {
        const seasonRewardsType = (pos === 1) ? 1 : 0;

        // 1) Thưởng mùa giải cá nhân
        for (const p of participants) {
          const row = findBracketRow(rankRewardRows, p.rank, seasonRewardsType);
          const seasonResources = parseRes(row?.seasonReward);

          if (seasonResources.length > 0) {
            const title = `Võ Đấu - Thưởng mùa (Hạng ${p.rank})`;
            const content = `Chúc mừng bạn đã hoàn thành mùa giải Võ Đấu ở hạng ${p.rank} với ${p.integral} điểm. Phần thưởng mùa đã được gửi vào Khu Quà.`;
            try {
              admin_engine.sendRewardMail(conn, {
                target: p.playerId,
                mode: "add",
                title,
                content,
                resources: seasonResources
              });
              recordHistory(p.playerId, {
                c: "qua",
                s: "gddh:season",
                n: { hang: p.rank, diem: p.integral, ngay: D }
              });
              totalMails++;
            } catch (err) {
              console.warn(`[GDDH] Lỗi gửi thưởng mùa cho ${p.playerId}:`, err);
              recordError({
                kind: "sot_thuong",
                playerId: p.playerId,
                source: "Võ Đấu",
                message: "Lỗi gửi thưởng mùa",
                detail: {
                  ngay: D,
                  ...(p.rank != null ? { hang: p.rank } : {}),
                  ...(p.integral != null ? { diem: p.integral } : {}),
                  loi: err?.message || String(err)
                }
              });
            }
          }
        }

        // 2) Thưởng công hội
        const guildMap = new Map();
        for (const p of participants) {
          let guildInfo = null;
          try {
            guildInfo = mp.getPlayerGuild(conn, p.playerId);
          } catch (err) {
            console.warn(`[GDDH] Lỗi lấy thông tin công hội của ${p.playerId}:`, err);
          }
          const guildId = guildInfo?.guild?.Id;
          if (guildId != null && guildId !== 0 && guildId !== "") {
            const gid = String(guildId);
            if (!guildMap.has(gid)) {
              guildMap.set(gid, { guildId: gid, score: 0, members: [] });
            }
            const gData = guildMap.get(gid);
            gData.score += p.integral;
            gData.members.push(p);
          }
        }

        const guildList = Array.from(guildMap.values());
        guildList.sort((a, b) => {
          if (b.score !== a.score) {
            return b.score - a.score;
          }
          const numA = Number(a.guildId);
          const numB = Number(b.guildId);
          if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
            return numA - numB;
          }
          return a.guildId.localeCompare(b.guildId);
        });

        guildList.forEach((guild, idx) => {
          const guildRank = idx + 1;
          const gRow = findBracketRow(guildRewardRows, guildRank, seasonRewardsType);
          const guildRewards = parseRes(gRow?.guildRewards);

          if (guildRewards.length > 0) {
            for (const member of guild.members) {
              if (member.integral >= pointLimit) {
                const title = `Võ Đấu - Thưởng Công Hội (Hạng công hội ${guildRank})`;
                const content = `Chúc mừng công hội của bạn đã đạt hạng ${guildRank} trong mùa giải Võ Đấu. Với ${member.integral} điểm cống hiến cá nhân (yêu cầu tối thiểu ${pointLimit}), phần thưởng công hội đã được gửi vào Khu Quà.`;
                try {
                  admin_engine.sendRewardMail(conn, {
                    target: member.playerId,
                    mode: "add",
                    title,
                    content,
                    resources: guildRewards
                  });
                  recordHistory(member.playerId, {
                    c: "qua",
                    s: "gddh:guild",
                    n: { hang: guildRank, diem: member.integral, ngay: D }
                  });
                  totalMails++;
                } catch (err) {
                  console.warn(`[GDDH] Lỗi gửi thưởng công hội cho ${member.playerId}:`, err);
                  recordError({
                    kind: "sot_thuong",
                    playerId: member.playerId,
                    source: "Võ Đấu",
                    message: "Lỗi gửi thưởng công hội",
                    detail: {
                      ngay: D,
                      ...(member?.rank != null ? { hang: member.rank } : {}),
                      ...(member?.integral != null ? { diem: member.integral } : {}),
                      loi: err?.message || String(err)
                    }
                  });
                }
              }
            }
          }
        });

        // 3) Đặt lại Integral về 100 cho mọi người tham gia khi hết mùa
        for (const p of participants) {
          try {
            const pState = mp.loadSharedState(conn, p.playerId, "gddh", () => ({}));
            pState.Integral = 100;
            mp.saveSharedState(conn, p.playerId, "gddh", pState);
          } catch (err) {
            console.warn(`[GDDH] Lỗi đặt lại điểm cho ${p.playerId}:`, err);
            recordError({
              kind: "sot_thuong",
              playerId: p.playerId,
              source: "Võ Đấu",
              message: "Lỗi đặt lại điểm",
              detail: {
                ngay: D,
                ...(p.rank != null ? { hang: p.rank } : {}),
                ...(p.integral != null ? { diem: p.integral } : {}),
                loi: err?.message || String(err)
              }
            });
          }
        }
      }

      settledDays.push(D);
    }

    return { settledDays, mails: totalMails };
  } catch (err) {
    console.warn("[GDDH] Lỗi quyết toán thưởng Võ Đấu:", err);
    return { error: err?.message || String(err) };
  }
}
