import { load_feature_state } from "./rpc_common.js";
import { success_target_progress } from "./success_targets.js";

// Thành tích trong Hồ Sơ: mỗi bậc có điểm, ngày đạt và một phần quà nhận một lần. Goals = mức Đồng, Bạc, Vàng.
export const ACH_POINTS = [20, 50, 100];
export const ACH_REWARDS = ["1111,0,50", "1111,0,150", "1111,0,500"];  // Đồng, Bạc, Vàng: 1111 = Kim Cương

// Cat: 1 Trận chiến, 2 Người thu thập, 3 Sự nghiệp. Targets: các mốc quà cũ nằm trong huy hiệu.
export const ACHIEVEMENTS = [
  { Id: 1, Name: "Trưởng Thành", Desc: "Đạt cấp %s", Goals: [30, 60, 90], Cat: 3, Targets: [2] },
  { Id: 2, Name: "Sức Mạnh", Desc: "Đạt %s Chiến Lực", Goals: [200000, 1000000, 5000000], Cat: 3, Targets: [] },
  { Id: 3, Name: "Phiêu Lưu", Desc: "Vượt %s chương", Goals: [10, 25, 50], Cat: 1, Targets: [1] },
  { Id: 4, Name: "Săn Sao", Desc: "Gom %s sao vượt ải", Goals: [300, 1000, 2000], Cat: 1, Targets: [] },
  { Id: 5, Name: "Trộm Mộ", Desc: "Đạt %s sao Mộ Thần Binh", Goals: [90, 300, 900], Cat: 1, Targets: [18] },
  { Id: 6, Name: "Tụ Nghĩa", Desc: "Có %s tướng khác nhau", Goals: [15, 40, 80], Cat: 2, Targets: [] },
  { Id: 7, Name: "Quyết Đấu", Desc: "Thắng %s trận Quyết Đấu", Goals: [50, 300, 1000], Cat: 1, Targets: [11, 13] },
  { Id: 8, Name: "Liên Server", Desc: "Thắng %s trận PvP Liên Server", Goals: [10, 100, 300], Cat: 1, Targets: [] },
  { Id: 9, Name: "Chuyên Cần", Desc: "Đăng nhập %s ngày", Goals: [7, 30, 100], Cat: 3, Targets: [3] },
  { Id: 10, Name: "Chiêu Mộ", Desc: "Chiêu mộ %s lần", Goals: [100, 500, 2000], Cat: 2, Targets: [4, 22] },
  { Id: 11, Name: "Kho Báu", Desc: "Gây %s sát thương 1 trận Kho Báu Thần Bí", Goals: [350000, 2000000, 12000000], Cat: 1, Targets: [26] },
  { Id: 12, Name: "Nhân Khí", Desc: "Được %s lượt thích", Goals: [10, 50, 200], Cat: 3, Targets: [] },
  { Id: 13, Name: "Tinh Anh", Desc: "Vượt %s chương Tinh Anh", Goals: [5, 15, 30], Cat: 1, Targets: [14] },
  { Id: 14, Name: "Diệt Yêu", Desc: "Đánh Yêu Vương %s lần", Goals: [50, 150, 500], Cat: 1, Targets: [17] },
  { Id: 15, Name: "Đồng Đội", Desc: "Đánh PB Tổ Đội %s lần", Goals: [10, 60, 200], Cat: 1, Targets: [27] },
  { Id: 16, Name: "Thợ Rèn", Desc: "Có %s trang bị cường hóa Lv50", Goals: [4, 12, 24], Cat: 3, Targets: [5, 19] },
  { Id: 17, Name: "Luyện Tướng", Desc: "Tổng cấp đội hình đạt %s", Goals: [120, 300, 540], Cat: 3, Targets: [6, 15] },
  { Id: 18, Name: "Ngộ Đạo", Desc: "Ngộ Đạo %s lần", Goals: [100, 300, 520], Cat: 3, Targets: [9] },
  { Id: 19, Name: "Bảo Vật", Desc: "Có %s Bảo Vật", Goals: [30, 150, 400], Cat: 2, Targets: [10] },
  { Id: 20, Name: "Khách Quen", Desc: "Làm mới Shop Bí Ẩn %s lần", Goals: [30, 150, 400], Cat: 2, Targets: [16] },
  { Id: 21, Name: "Chiêu Tài", Desc: "Chiêu Tài %s lần", Goals: [30, 200, 700], Cat: 2, Targets: [25] },
  { Id: 22, Name: "Sung Sức", Desc: "Dùng %s thuốc Thể Lực, Hoạt Lực", Goals: [50, 300, 1000], Cat: 3, Targets: [23, 24] }
];

// Hàm an toàn để chuyển đổi giá trị sang số nguyên an toàn không âm
function safeInt(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.trunc(n), Number.MAX_SAFE_INTEGER);
}

// Lấy giá trị hiện tại của từng thành tích (id 1 đến 22)
export function currentValues(conn, playerId, profile, praiseNum) {
  const result = {};

  // 1 & 2: players row (lv, fap)
  try {
    const pRow = conn.execute(
      "SELECT lv, fap FROM players WHERE player_id = ?",
      [playerId]
    ).fetchone();
    result[1] = safeInt(pRow?.lv);
    result[2] = safeInt(pRow?.fap);
  } catch {
    result[1] = 0;
    result[2] = 0;
  }

  // 3 & 4: player_chapters
  try {
    const chRow = conn.execute(
      "SELECT COUNT(*) AS cnt, SUM(star_count) AS total_stars FROM player_chapters WHERE player_id = ? AND chapter_id >= 11 AND chapter_id < 1000 AND star_count > 0",
      [playerId]
    ).fetchone();
    result[3] = safeInt(chRow?.cnt);
    result[4] = safeInt(chRow?.total_stars);
  } catch {
    result[3] = 0;
    result[4] = 0;
  }

  // 5: feature "bddinfo" -> max(Info.MaxStarCount, Info.StarCount)
  try {
    const bddState = load_feature_state(conn, playerId, "bddinfo", () => null);
    const info = bddState?.Info || bddState;
    const maxStar = safeInt(info?.MaxStarCount);
    const starCount = safeInt(info?.StarCount);
    result[5] = Math.max(maxStar, starCount);
  } catch {
    result[5] = 0;
  }

  // 6: COUNT(DISTINCT hero_model_id) trong player_heroes với hero_model_id > 0
  try {
    const hRow = conn.execute(
      "SELECT COUNT(DISTINCT hero_model_id) AS cnt FROM player_heroes WHERE player_id = ? AND hero_model_id > 0",
      [playerId]
    ).fetchone();
    result[6] = safeInt(hRow?.cnt);
  } catch {
    result[6] = 0;
  }

  // 7: feature "pvp" -> WinCount
  try {
    const pvpState = load_feature_state(conn, playerId, "pvp", () => null);
    result[7] = safeInt(pvpState?.WinCount);
  } catch {
    result[7] = 0;
  }

  // 8: feature "pvp_inter" -> max(PVPinterInfo.WinCount, profile.InterWins)
  try {
    const interState = load_feature_state(conn, playerId, "pvp_inter", () => null);
    const winInter = safeInt(interState?.PVPinterInfo?.WinCount);
    const profileWins = safeInt(profile?.InterWins);
    result[8] = Math.max(winInter, profileWins);
  } catch {
    result[8] = safeInt(profile?.InterWins);
  }

  // 9: feature "login_tracker" -> TotalDays
  try {
    const loginState = load_feature_state(conn, playerId, "login_tracker", () => null);
    result[9] = safeInt(loginState?.TotalDays);
  } catch {
    result[9] = 0;
  }

  // 10: feature "hero_recruit" -> TotalPulls
  try {
    const recruitState = load_feature_state(conn, playerId, "hero_recruit", () => null);
    result[10] = safeInt(recruitState?.TotalPulls);
  } catch {
    result[10] = 0;
  }

  // 11: feature "xxbz" -> max(MaxHurt, every XxbzList[].HighestHurt)
  try {
    const xxbzState = load_feature_state(conn, playerId, "xxbz", () => null);
    let maxHurt = safeInt(xxbzState?.MaxHurt);
    const list = xxbzState?.XxbzList;
    if (Array.isArray(list)) {
      for (const item of list) {
        const h = safeInt(item?.HighestHurt);
        if (h > maxHurt) maxHurt = h;
      }
    }
    result[11] = maxHurt;
  } catch {
    result[11] = 0;
  }

  // 12: praiseNum
  result[12] = safeInt(praiseNum);

  // 13 đến 22: cùng tiến độ với các mốc quà cũ
  let progress = null;
  try {
    progress = success_target_progress(conn, playerId, Math.max(1, result[9]));
    const num = (tid) => safeInt(progress(tid, null).reachedNum);
    result[13] = num(14);
    result[14] = num(17);
    result[15] = num(27);
    result[16] = safeInt(progress(5, null).seqCounts?.["1"]);
    result[17] = num(15);
    result[18] = num(9);
    result[19] = num(10);
    result[20] = num(16);
    result[21] = num(25);
    result[22] = num(23) + num(24);
  } catch {
    progress = null;
    for (let id = 13; id <= 22; id++) result[id] = 0;
  }

  return { values: result, progress };
}

// Tính toán tier dựa trên giá trị và danh sách mục tiêu (Goals)
function calculateTier(value, goals) {
  let tier = 0;
  for (let i = 0; i < goals.length; i++) {
    if (value >= goals[i]) {
      tier = i + 1;
    } else {
      break;
    }
  }
  return tier;
}

// Xây dựng danh sách thành tích, badges và cờ changed (hỗ trợ thời gian, điểm và quà)
export function buildAchievements(conn, playerId, profile, praiseNum, now) {
  if (!profile.AchBest || typeof profile.AchBest !== "object") {
    profile.AchBest = {};
  }
  if (!profile.AchDates || typeof profile.AchDates !== "object" || Array.isArray(profile.AchDates)) {
    profile.AchDates = {};
  }
  if (!profile.AchDrawn || typeof profile.AchDrawn !== "object" || Array.isArray(profile.AchDrawn)) {
    profile.AchDrawn = {};
  }

  const { values: liveValues, progress } = currentValues(conn, playerId, profile, praiseNum);
  const list = [];
  let overallChanged = false;
  let points = 0;
  let maxPoints = 0;
  let canDraw = 0;

  for (const ach of ACHIEVEMENTS) {
    const idStr = String(ach.Id);
    const currentVal = safeInt(liveValues[ach.Id]);
    const storedBest = safeInt(profile.AchBest[idStr]);

    // Đạt được một lần thì giữ mức cao nhất
    const best = Math.max(storedBest, currentVal);
    const storedTier = calculateTier(storedBest, ach.Goals);
    const newTier = calculateTier(best, ach.Goals);

    const nextGoalIndex = storedTier < ach.Goals.length ? storedTier : ach.Goals.length - 1;
    const nextGoal = ach.Goals[nextGoalIndex];
    const diff = best - storedBest;

    // Chỉ ghi khi lên bậc hoặc tiến thêm từ 1%
    let entryChanged = false;
    if (storedTier < 3) {
      if (newTier > storedTier || diff >= nextGoal / 100) {
        entryChanged = true;
      }
    }

    if (entryChanged) {
      profile.AchBest[idStr] = best;
      overallChanged = true;
    }

    // Xử lý mốc thời gian đạt được từng bậc
    const rawDates = profile.AchDates[idStr];
    const dates = [0, 0, 0];
    if (Array.isArray(rawDates)) {
      for (let i = 0; i < 3; i++) {
        dates[i] = safeInt(rawDates[i]);
      }
    }

    let dateChanged = false;
    for (let k = 1; k <= newTier; k++) {
      if (dates[k - 1] === 0) {
        dates[k - 1] = safeInt(now);
        dateChanged = true;
      }
    }

    if (dateChanged) {
      profile.AchDates[idStr] = dates;
      profile.AchBest[idStr] = best;
      overallChanged = true;
    }

    // Xử lý trạng thái đã nhận quà hay chưa
    const rawDrawn = profile.AchDrawn[idStr];
    const drawn = [0, 0, 0];
    if (Array.isArray(rawDrawn)) {
      for (let i = 0; i < 3; i++) {
        drawn[i] = rawDrawn[i] === 1 ? 1 : 0;
      }
    }

    // Tính tổng điểm và số lượng quà có thể nhận
    for (let i = 0; i < 3; i++) {
      const pVal = ACH_POINTS[i] || 0;
      maxPoints += pVal;
      if (i < newTier) {
        points += pVal;
        if (drawn[i] === 0) {
          canDraw++;
        }
      }
    }

    list.push({
      Id: ach.Id,
      Name: ach.Name,
      Desc: ach.Desc,
      Goals: ach.Goals,
      Cat: ach.Cat,
      Targets: ach.Targets,
      Value: best,
      Tier: newTier,
      Dates: dates,
      Drawn: drawn,
      Points: ACH_POINTS,
      Rewards: ACH_REWARDS
    });
  }

  let badges = [];
  const pinRaw = profile.AchPins;
  if (Array.isArray(pinRaw)) {
    const seen = new Set();
    for (const p of pinRaw) {
      const numId = Number(p);
      const found = list.find(item => item.Id === numId && item.Tier > 0);
      if (found && !seen.has(found.Id)) {
        seen.add(found.Id);
        badges.push(found.Id);
      }
    }
    badges = badges.slice(0, 3);
  } else {
    const validList = list.filter(item => item.Tier > 0);
    validList.sort((a, b) => {
      if (b.Tier !== a.Tier) return b.Tier - a.Tier;
      return a.Id - b.Id;
    });
    badges = validList.slice(0, 3).map(item => item.Id);
  }

  return { list, badges, changed: overallChanged, points, maxPoints, canDraw, progress };
}

// Phân tích cú pháp nhận thưởng thành tích
export function parseDraw(rawId, rawTier, list) {
  const targets = [];
  // Chỉ nhận số hoặc chuỗi số, không nhận kiểu khác
  const isPlain = (v) => typeof v === "number" || (typeof v === "string" && /^\d{1,3}$/.test(v));
  const idNum = isPlain(rawId) ? Number(rawId) : NaN;

  if (!Number.isInteger(idNum)) {
    return { error: "Phần quà không hợp lệ" };
  }

  if (idNum === 0) {
    // Nhận tất cả quà đã đạt nhưng chưa nhận
    for (const item of list) {
      for (let k = 1; k <= item.Tier; k++) {
        if (item.Drawn[k - 1] === 0) {
          targets.push({ Id: item.Id, Tier: k });
        }
      }
    }
    if (targets.length === 0) {
      return { error: "Chưa có quà nào để nhận" };
    }
    return { targets };
  }

  // Nhận theo Id và Tier cụ thể
  const tierNum = isPlain(rawTier) ? Number(rawTier) : NaN;
  if (!Number.isInteger(tierNum) || tierNum < 1 || tierNum > 3) {
    return { error: "Phần quà không hợp lệ" };
  }

  const targetItem = list.find(item => item.Id === idNum);
  if (!targetItem) {
    return { error: "Phần quà không hợp lệ" };
  }

  if (tierNum > targetItem.Tier) {
    return { error: "Bạn chưa đạt bậc này" };
  }

  if (targetItem.Drawn[tierNum - 1] === 1) {
    return { error: "Bạn đã nhận phần quà này rồi" };
  }

  targets.push({ Id: targetItem.Id, Tier: tierNum });
  return { targets };
}

// Phân tích cú pháp huy hiệu (badges) từ chuỗi raw
export function parseBadges(raw, list) {
  if (raw === undefined || raw === null) {
    return { ids: [] };
  }
  const str = String(raw).trim();
  if (str.length > 60) {
    return { error: "Chuỗi huy hiệu quá dài" };
  }
  if (str === "") {
    return { ids: [] };
  }

  const parts = str.split(",");
  if (parts.length > 3) {
    return { error: "Chỉ trưng bày được 3 huy hiệu" };
  }

  const ids = [];
  const seen = new Set();

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed || !/^\d+$/.test(trimmed)) {
      return { error: "Bạn chưa đạt huy hiệu này" };
    }
    const idNum = Number(trimmed);
    const target = list.find(item => item.Id === idNum);

    if (!target || target.Tier <= 0) {
      return { error: "Bạn chưa đạt huy hiệu này" };
    }
    if (seen.has(idNum)) {
      return { error: "Huy hiệu bị trùng lặp" };
    }
    seen.add(idNum);
    ids.push(idNum);
  }

  return { ids };
}
