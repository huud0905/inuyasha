import { err, load_feature_state, ok, save_feature_state, check_bag_capacity_for_rewards, grant_reward_list, hydrate_reward_groups, parse_resource_str_to_reward } from "./rpc_common.js";
import * as mp from "./multiplayer_store.js";
import { ACHIEVEMENTS, buildAchievements, parseBadges, ACH_REWARDS, parseDraw } from "./player_achievements.js";
import { success_target_claimable } from "./success_targets.js";
import { gddhRankOf } from "./gddh_board.js";
import { shopNewOn } from "./shop_catalog.js"; // Thành Tích mở cùng lúc với Shop mới: 0h 1/1/2027
import * as rules from "./pvp_inter_rules.js";
import { _build_leaderboard_rows } from "./rpc_pvp_social_part1.js";
import { nowTs } from "./runtime_env.js";
import { REPLAY_KEEP, fightKey, loadReplay, saveReplay, shareReplay, sharedReplay, loadDetail, saveDetail } from "./fight_replay.js";
import { favoritesOf } from "./favorites.js";

const FEATURE = "profile";
const MAX_FIGHTS = 20;
const TITLE_TTL = 300;
const MAX_LIKES_PER_DAY = 30;
const DEFAULT_INTRO = "InuYasha là số 1";
const INTRO_MAX = 60;
const INTRO_COOLDOWN = 5;
const dayKey = () => Math.floor((nowTs() + 7 * 3600) / 86400);

const defaultProfile = () => ({ FavHeroModelId: 0, Fights: [], LikeDay: 0, LikedIds: [], Intro: "", IntroTs: 0, AchBest: {}, AchDates: {}, AchDrawn: {}, AchPins: null, InterWins: null });

function cleanIntro(raw) {
  return String(raw ?? "")
    .slice(0, 1000)
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/[\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{M}{}<>]/gu, "")
    .replace(/[^\u0000-\uFFFF]/gu, "")
    .replace(/[\s\p{Zs}]+/gu, " ")
    .trim();
}

function introBlocked(text) {
  const lower = text.normalize("NFC").toLowerCase();
  if (/(?:https?:|www\.|t\.me|\b[\p{L}\p{N}]+\.(?:com|net|vn|org|info|xyz|top|club|io|me|tk|gg|online|shop|site)\b)/iu.test(lower)) return true;
  if (/\b(?:zalo|telegram)\b/iu.test(lower)) return true;
  if (/(?<!\d)(?:\d[\s.-]*){9,}(?!\d)/u.test(text)) return true;

  const words = lower.replace(/[^\p{L}\p{N}\s]/gu, "");
  const swearWords = ["địt", "đụ", "đĩ", "lồn", "cặc", "buồi", "đéo", "đm", "đmm", "đcm", "dcm", "dmm", "vcl", "vkl", "clgt", "ditme", "dit me", "óc chó", "fuck", "bitch"];
  return swearWords.some(word => new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}])`, "u").test(words));
}

function introOf(profile) {
  return profile.Intro || DEFAULT_INTRO;
}

const FIGHT_MODES = {
  "pvp.pvpfightsync": ["pvp", "Quyết Đấu"],
  "gddh.fightsync": ["gddh", "Võ Đấu"],
  "pvpinter.fightsync": ["pvp_inter", "PvP Liên Server"],
  "pvpinter.pvpintersync": ["pvp_inter", "PvP Liên Server"]
};

// Trận vừa mở: ghi vào lịch sử ngay, kết quả báo sau
const OPEN_MODES = {
  "pvp.pvpfight": ["pvp", "Quyết Đấu"],
  "gddh.rankwrestlerace": ["gddh", "Võ Đấu"],
  "pvpinter.fightformatch": ["pvp_inter", "PvP Liên Server"],
  "pvpinter.fightforuping": ["pvp_inter", "PvP Liên Server"]
};

const TITLE_TYPES = [
  [1, "Chiến Lực"],
  [2, "Cấp Độ"],
  [4, "Tướng Mạnh Nhất"],
  [6, "Bồi Dưỡng"],
  [7, "Leo Tháp"],
  [8, "Tổng Sao Ải"],
  [10, "Nhân Khí"]
];

// Tải thông tin hồ sơ
function loadProfile(conn, playerId) {
  const state = load_feature_state(conn, playerId, FEATURE, defaultProfile);
  if (!Array.isArray(state.Fights)) state.Fights = [];
  state.FavHeroModelId = Number(state.FavHeroModelId) || 0;
  state.Intro = typeof state.Intro === "string" ? state.Intro : "";
  state.IntroTs = typeof state.IntroTs === "number" ? state.IntroTs : 0;
  state.LikeDay = Number(state.LikeDay) || 0;
  if (!Array.isArray(state.LikedIds)) {
    state.LikedIds = [];
  } else {
    state.LikedIds = state.LikedIds.map(id => String(id));
  }
  // Chuẩn hóa trường thành tích và chiến thắng liên server
  state.AchBest = state.AchBest && typeof state.AchBest === "object" && !Array.isArray(state.AchBest) ? state.AchBest : {};
  state.AchDates = state.AchDates && typeof state.AchDates === "object" && !Array.isArray(state.AchDates) ? state.AchDates : {};
  state.AchDrawn = state.AchDrawn && typeof state.AchDrawn === "object" && !Array.isArray(state.AchDrawn) ? state.AchDrawn : {};
  state.AchPins = Array.isArray(state.AchPins) ? state.AchPins.map(x => Number(x)).filter(x => Number.isFinite(x)) : null;
  state.InterWins = (typeof state.InterWins === "number" && Number.isFinite(state.InterWins) && state.InterWins >= 0) ? state.InterWins : null;
  return state;
}

export const REMOTE_GETPLAYER_ERR = "Người chơi này ở máy chủ khác, chưa xem được hồ sơ";
export const REMOTE_LIKE_ERR = "Người chơi này ở máy chủ khác, chưa thích được";
const PRAISE_LOG_KEY = "leaderboard_praise_log";

// Kiểm tra xem đã thích hôm nay chưa
function likedToday(profile, targetId) {
  return Number(profile.LikeDay) === dayKey() && Array.isArray(profile.LikedIds) && profile.LikedIds.includes(String(targetId));
}

export function invalidateTitleCache(playerId) {
  titleCache.delete(playerId);
}

export function hasLikedToday(conn, playerId, targetId) {
  if (!playerId) return 0;
  const ownProfile = loadProfile(conn, playerId);
  return likedToday(ownProfile, targetId) ? 1 : 0;
}

export function checkCanLike(conn, playerId, targetId, currentDay = dayKey()) {
  const target = String(targetId || "").trim();
  const ownProfile = loadProfile(conn, playerId);
  if (ownProfile.LikeDay !== currentDay) {
    ownProfile.LikeDay = currentDay;
    ownProfile.LikedIds = [];
  }
  if (ownProfile.LikedIds.includes(target)) {
    return { ok: false, error: "Hôm nay bạn đã thích hồ sơ này rồi" };
  }
  if (ownProfile.LikedIds.length >= MAX_LIKES_PER_DAY) {
    return { ok: false, error: "Hôm nay bạn đã dùng hết lượt thích" };
  }
  return { ok: true, ownProfile, day: currentDay };
}

export function recordLike(conn, playerId, targetId, ownProfile = null, currentDay = dayKey()) {
  const target = String(targetId || "").trim();
  const state = ownProfile || loadProfile(conn, playerId);
  if (state.LikeDay !== currentDay) {
    state.LikeDay = currentDay;
    state.LikedIds = [];
  }
  if (!state.LikedIds.includes(target)) {
    state.LikedIds.push(target);
  }
  save_feature_state(conn, playerId, FEATURE, state);
  return state;
}

export function applyRemoteLike(conn, targetId, fromId, day) {
  const target = String(targetId || "").trim();
  const from = String(fromId || "").trim();
  const d = Number(day);
  const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
  if (!target || !from || !Number.isInteger(d) || d <= 0) {
    return { ok: false, PraiseNum: Number(praises?.[target]) || 0 };
  }
  const log = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, PRAISE_LOG_KEY, () => ({}));
  const dayStr = String(d);
  const pairKey = `${from}:${target}`;
  if (log[dayStr] && log[dayStr][pairKey]) {
    return { ok: true, PraiseNum: Number(praises?.[target]) || 0, duplicate: true };
  }
  for (const k of Object.keys(log)) {
    const kn = Number(k);
    if (!Number.isInteger(kn) || kn < d - 1 || kn > d + 1) {
      delete log[k];
    }
  }
  if (!log[dayStr] || typeof log[dayStr] !== "object") log[dayStr] = {};
  log[dayStr][pairKey] = 1;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, PRAISE_LOG_KEY, log);

  praises[target] = (Number(praises[target]) || 0) + 1;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", praises);
  invalidateTitleCache(target);
  return { ok: true, PraiseNum: praises[target] };
}

// Lấy thông tin xếp hạng đấu trường
function getArenaRanks(conn, playerId, ctx) {
  const res = {
    Inter: { Played: 0 },
    Pvp: { Played: 0 },
    Gddh: { Played: 0 }
  };

  try {
    const state = load_feature_state(conn, playerId, "pvp_inter", () => null);
    const info = state && state.PVPinterInfo;
    let played = 0;
    let dan = 1;
    let rate = 0;
    let rank = 0;
    if (info) {
      const now = nowTs();
      const eff = rules.isV2(now) ? rules.effectiveInfo(info, now) : info;
      played = (Number(eff.TotalCount) > 0 || Number(eff.WinCount) > 0 || (!rules.isV2(now) && state.lastFight)) ? 1 : 0;
      dan = Number(eff.Lv) || 1;
      rate = Number(eff.Rate) || 0;
      if (played) {
        const { myRankRow } = _build_leaderboard_rows(conn, playerId, 3, ctx, { crossServer: true, withMeta: true });
        rank = Number(myRankRow?.Rank) || 0;
      }
      res.Inter = { Played: played, Dan: dan, Rate: rate, Rank: rank, ...(rules.isV2(now) ? { TierName: rules.tierInfo(dan, rate, rank).TierName } : {}) };
    }
  } catch {
    res.Inter = { Played: 0 };
  }

  try {
    const state = load_feature_state(conn, playerId, "pvp", () => null);
    if (state) {
      const played = (Number(state.TotalFights) > 0 || state.lastFight) ? 1 : 0;
      const rank = Number(state.Rank) || 0;
      const step = Number(state.HistoryMaxStep) || 1;
      const winCount = Number(state.WinCount) || 0;
      res.Pvp = { Played: played, Rank: rank, Step: step, WinCount: winCount };
    }
  } catch {
    res.Pvp = { Played: 0 };
  }

  try {
    const state = load_feature_state(conn, playerId, "gddh", () => null);
    if (state) {
      const played = (state.lastFight || Number(state.DailyAttackCount) > 0) ? 1 : 0;
      const integral = Number(state.Integral) || 0;
      const rank = integral > 100 ? gddhRankOf(conn, playerId, integral) : 0;
      res.Gddh = { Played: played, Rank: rank, Integral: integral };
    }
  } catch {
    res.Gddh = { Played: 0 };
  }

  return res;
}

function addFight(conn, playerId, profile, mode, lf, win) {
  const row = conn.execute("SELECT player_name, lv, fap FROM players WHERE player_id = ?", [String(lf.targetId)]).fetchone();
  const name = lf.targetName || row?.player_name || "Đối thủ";
  profile.FightSeq = (Number(profile.FightSeq) || 0) + 1;
  const entry = {
    Id: fightKey(mode[0], lf),
    Mode: mode[1],
    Win: win ? 1 : 0,
    Foe: [...String(name)].slice(0, 40).join(""),
    FoeLv: Number(row?.lv ?? lf.targetLv) || 0,
    FoeFap: Number(row?.fap ?? lf.targetFap) || 0,
    Ts: Number(lf.ts) || nowTs(),
    K: profile.FightSeq
  };
  profile.Fights.unshift(entry);
  if (profile.Fights.length > MAX_FIGHTS) {
    profile.Fights.length = MAX_FIGHTS;
  }
  return entry;
}

// Ghi lại lịch sử trận đấu mới hoặc cập nhật kết quả
export function record_profile_fight(conn, playerId, key, value) {
  const opened = OPEN_MODES[key];
  const mode = opened || FIGHT_MODES[key];
  if (!mode) return false;

  const state = load_feature_state(conn, playerId, mode[0], () => ({}));
  const lf = state && state.lastFight;
  if (!lf || !lf.targetId) return false;

  const id = fightKey(mode[0], lf);
  const profile = loadProfile(conn, playerId);
  let entry = profile.Fights.find(f => f.Id === id);

  if (opened) {
    if (entry || !value?.FightInfo) return false;
    const win = Number(lf.serverWin) === 1;
    entry = addFight(conn, playerId, profile, mode, lf, win);
    const fight = value.FightInfo;
    fight.LogK = entry.K;
    if (saveReplay(conn, playerId, entry.K, fight)) {
      entry.Rp = 1;
    }
    save_feature_state(conn, playerId, FEATURE, profile);
    return true;
  } else {
    const raw = value && (value.IsWin ?? value.FightResult ?? value.IsWinFight);
    const win = raw === undefined || raw === null ? Number(lf.serverWin) === 1 : (raw === true || Number(raw) === 1);

    if (entry) {
      entry.Win = win ? 1 : 0;
    } else {
      entry = addFight(conn, playerId, profile, mode, lf, win);
    }

    if (mode[0] === "pvp_inter" && !entry.S) {
      entry.S = 1;
      if (win) {
        if (profile.InterWins === null) {
          profile.InterWins = Math.max(1, Number(state.PVPinterInfo?.WinCount) || 0);
        } else {
          profile.InterWins += 1;
        }
      }
    }

    save_feature_state(conn, playerId, FEATURE, profile);
    return true;
  }
}

const ACH_TARGETS = ACHIEVEMENTS.flatMap((a) => a.Targets);
const achievementRedDotCache = new Map(); // playerId -> { at, val }
const titleCache = new Map(); // playerId -> { at, titles }

// Lấy danh sách danh hiệu
function getTitles(conn, playerId, ctx) {
  const now = nowTs();
  const cached = titleCache.get(playerId);
  if (cached && now - cached.at < TITLE_TTL) {
    return cached.titles;
  }

  const titles = [];
  for (const [type, name] of TITLE_TYPES) {
    try {
      const { myRankRow, totalCount } = _build_leaderboard_rows(conn, playerId, type, ctx, { withMeta: true });
      if (myRankRow && Number(myRankRow.Rank) > 0) {
        const rank = Number(myRankRow.Rank);
        const total = Number(totalCount) || 0;
        if (type === 10) {
          if (Number(myRankRow.PraiseNum) > 0) {
            titles.push({ Type: type, Name: name, Rank: rank, Total: total });
          }
        } else {
          titles.push({ Type: type, Name: name, Rank: rank, Total: total });
        }
      }
    } catch {
      // Bỏ qua lỗi khi lấy danh hiệu từng mục
    }
  }

  titles.sort((a, b) => {
    if (a.Rank !== b.Rank) return a.Rank - b.Rank;
    const idxA = TITLE_TYPES.findIndex(t => t[0] === a.Type);
    const idxB = TITLE_TYPES.findIndex(t => t[0] === b.Type);
    return idxA - idxB;
  });

  if (titleCache.size > 1000) {
    titleCache.clear();
  }

  titleCache.set(playerId, { at: now, titles });
  return titles;
}

// Xử lý các RPC profile
export function handle_profile_rpc(conn, playerId, key, args, ctx) {
  if (!key || !key.startsWith("profile.")) return null;

  if (key === "profile.getinfo") {
    const profile = loadProfile(conn, playerId);
    const titles = getTitles(conn, playerId, ctx);
    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    const winCount = profile.Fights.filter(f => f.Win === 1).length;
    const praiseNum = Number(praises?.[playerId]) || 0;

    let ach = { list: [], badges: [], changed: false, points: 0, maxPoints: 0, canDraw: 0 };
    try {
      if (shopNewOn()) ach = buildAchievements(conn, playerId, profile, praiseNum, nowTs());
      if (ach.changed) {
        save_feature_state(conn, playerId, FEATURE, profile);
      }
    } catch (e) {
      console.warn("getinfo buildAchievements error:", e);
    }

    achievementRedDotCache.delete(playerId);

    return ok({
      FavHeroModelId: profile.FavHeroModelId,
      Intro: introOf(profile),
      Fights: profile.Fights.map((f) => ({ ...f, Rp: f.Rp && f.K > (Number(profile.FightSeq) || 0) - REPLAY_KEEP ? 1 : 0 })),
      WinCount: winCount,
      Titles: titles,
      PraiseNum: praiseNum,
      Ranks: getArenaRanks(conn, playerId, ctx),
      Liked: likedToday(profile, playerId) ? 1 : 0,
      Achievements: ach.list,
      Badges: ach.badges,
      AchPoints: ach.points,
      AchMax: ach.maxPoints,
      AchCanDraw: ach.canDraw,
      Now: nowTs()
    });
  }

  if (key === "profile.fightdone") {
    const profile = loadProfile(conn, playerId);
    const kNum = Number(args?.[0]);
    const entry = profile.Fights.find(f => f.K === kNum);
    const needDetail = entry && !entry.Dt && typeof args?.[4] === "string";
    if (entry && (entry.R === undefined || needDetail)) {
      const clean = (v, max) => Math.max(0, Math.min(max, Math.trunc(Number(v) || 0)));
      if (entry.R === undefined) {
        entry.R = clean(args?.[1], 999);
        entry.D = clean(args?.[2], 9e15);
        entry.E = clean(args?.[3], 9e15);
      }
      if (needDetail && saveDetail(conn, playerId, entry.K, args[4])) entry.Dt = 1;
      save_feature_state(conn, playerId, FEATURE, profile);
    }
    return ok({});
  }

  if (key === "profile.getreplay") {
    // Mã trận bấm từ kênh chat
    const code = /^TR([0-9a-z]+)$/i.exec(String(args?.[0] ?? ""));
    if (code) {
      const n = parseInt(code[1], 36);
      const s = sharedReplay(conn, n);
      if (!s) {
        return err("Trận này không còn lưu để xem lại");
      }
      return ok({ FightInfo: { FightObjs: s.Objs, IsWinFight: s.Win }, Mode: s.Mode, Foe: s.Foe, Win: s.Win, Ally: s.Ally || "" });
    }
    const profile = loadProfile(conn, playerId);
    const kNum = Number(args?.[0]);
    const entry = profile.Fights.find(f => f.K === kNum);
    const objs = entry ? loadReplay(conn, playerId, entry.K) : null;
    if (!objs) {
      return err("Trận này không còn lưu để xem lại");
    }
    return ok({ FightInfo: { FightObjs: objs, IsWinFight: entry.Win }, Mode: entry.Mode, Foe: entry.Foe, Win: entry.Win });
  }

  // Số liệu từng tướng của một trận trong lịch sử
  if (key === "profile.getfightdetail") {
    const entry = loadProfile(conn, playerId).Fights.find(f => f.K === Number(args?.[0]));
    const detail = entry ? loadDetail(conn, playerId, entry.K) : null;
    return detail ? ok({ Detail: detail }) : err("Trận này không còn lưu số liệu");
  }

  if (key === "profile.sharefight") {
    const profile = loadProfile(conn, playerId);
    const kNum = Number(args?.[0]);
    const entry = profile.Fights.find(f => f.K === kNum);
    const objs = entry ? loadReplay(conn, playerId, entry.K) : null;
    if (!objs) {
      return err("Trận này không còn lưu để xem lại");
    }
    const name = conn.execute("SELECT player_name FROM players WHERE player_id = ?", [playerId]).fetchone()?.player_name;
    const plain = (v) => String(v ?? "").replace(/[{}#]/g, "").trim();
    let n;
    if (entry.Sh && sharedReplay(conn, entry.Sh)) {
      n = entry.Sh;
    } else {
      n = shareReplay(conn, objs, { Mode: entry.Mode, Foe: entry.Foe, Win: entry.Win, Ally: plain(name) });
      entry.Sh = n;
      save_feature_state(conn, playerId, FEATURE, profile);
    }
    const Text = `${plain(name)} ${entry.Win === 1 ? "thắng" : "thua"} ${plain(entry.Foe)}, ${entry.Mode}${entry.R ? `, ${entry.R} hiệp` : ""} #TR${n.toString(36)}`;
    return ok({ Text });
  }

  if (key === "profile.getplayer") {
    const target = String(args?.[0] || "").trim();
    const row = conn.execute("SELECT player_id, player_name, lv, vip, fap, head_image_id, fashion_model_id, server_id FROM players WHERE player_id = ? AND is_new_player = 0", [target]).fetchone();
    if (!row || mp.isQaPlayerId(target)) {
      return err(REMOTE_GETPLAYER_ERR);
    }

    const teamRows = conn.execute("SELECT s.slot_id, s.hero_model_id, h.lv FROM player_slots s LEFT JOIN player_heroes h ON h.id = s.hero_id AND h.player_id = s.player_id WHERE s.player_id = ? AND COALESCE(s.hero_model_id, 0) > 0 ORDER BY s.slot_id LIMIT 6", [target]).fetchall();
    const team = teamRows.map(r => ({
      SlotId: Number(r.slot_id),
      HeroModelId: Number(r.hero_model_id),
      Lv: Number(r.lv) || 0
    }));

    const targetProfile = loadProfile(conn, target);
    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    const ownProfile = playerId ? loadProfile(conn, playerId) : null;
    const targetPraise = Number(praises?.[target]) || 0;

    let targetAch = { list: [], badges: [], points: 0, maxPoints: 0 };
    try {
      if (shopNewOn()) targetAch = buildAchievements(conn, target, targetProfile, targetPraise, nowTs());
    } catch (e) {
      console.warn("getplayer buildAchievements error:", e);
    }

    return ok({
      Player: {
        PlayerId: row.player_id,
        PlayerName: row.player_name,
        Lv: Number(row.lv) || 1,
        Vip: Number(row.vip) || 0,
        FAP: Number(row.fap) || 0,
        HeadImageId: Number(row.head_image_id) || 0,
        FashionModelId: Number(row.fashion_model_id) || 0,
        ServerId: Number(row.server_id) || 0,
        GuildName: mp.getPlayerGuildName(conn, target, row.server_id),
        Team: team
      },
      FavHeroModelId: targetProfile.FavHeroModelId,
      Favorites: (() => { try { return favoritesOf(conn, target); } catch (e) { return []; } })(),
      Intro: introOf(targetProfile),
      Titles: getTitles(conn, target, ctx),
      Ranks: getArenaRanks(conn, target, ctx),
      PraiseNum: targetPraise,
      Liked: ownProfile && likedToday(ownProfile, target) ? 1 : 0,
      Achievements: targetAch.list,
      Badges: targetAch.badges,
      AchPoints: targetAch.points,
      AchMax: targetAch.maxPoints,
      Now: nowTs()
    });
  }

  if (key === "profile.like") {
    const target = String(args?.[0] || playerId).trim();
    if (target === String(playerId)) {
      return err("Không thể tự thích hồ sơ của mình");
    }
    const targetRow = conn.execute("SELECT 1 FROM players WHERE player_id = ? AND is_new_player = 0", [target]).fetchone();
    if (!targetRow || mp.isQaPlayerId(target)) {
      return err(REMOTE_LIKE_ERR);
    }

    const check = checkCanLike(conn, playerId, target);
    if (!check.ok) {
      return err(check.error);
    }

    recordLike(conn, playerId, target, check.ownProfile, check.day);

    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    praises[target] = (Number(praises[target]) || 0) + 1;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", praises);
    invalidateTitleCache(target);

    return ok({ PraiseNum: praises[target], Liked: 1 });
  }

  if (key === "profile.setintro") {
    const text = cleanIntro(args?.[0]);
    if ([...text].length > INTRO_MAX) return err(`Giới thiệu tối đa ${INTRO_MAX} ký tự`);
    if (introBlocked(text)) return err("Giới thiệu không được có từ tục, số điện thoại hoặc link");

    const profile = loadProfile(conn, playerId);
    const ts = nowTs();
    if (ts - profile.IntroTs >= 0 && ts - profile.IntroTs < INTRO_COOLDOWN) {
      return err("Bạn sửa hơi nhanh, thử lại sau vài giây");
    }

    profile.Intro = text === DEFAULT_INTRO ? "" : text;
    profile.IntroTs = ts;
    save_feature_state(conn, playerId, FEATURE, profile);

    return ok({ Intro: introOf(profile) });
  }

  if (key === "profile.setfavhero") {
    const modelId = Math.trunc(Number(args?.[0]) || 0);
    if (modelId <= 0 || !Number.isSafeInteger(modelId)) {
      return err("Tướng không hợp lệ");
    }

    const owned = conn.execute("SELECT 1 FROM player_heroes WHERE player_id = ? AND hero_model_id = ? LIMIT 1", [playerId, modelId]).fetchone();
    if (!owned) {
      return err("Bạn chưa sở hữu tướng này");
    }

    const profile = loadProfile(conn, playerId);
    profile.FavHeroModelId = modelId;
    save_feature_state(conn, playerId, FEATURE, profile);

    return ok({ FavHeroModelId: modelId });
  }

  if ((key === "profile.drawach" || key === "profile.setbadges") && !shopNewOn()) {
    return err("Thành Tích mở từ 0h ngày 1/1/2027");
  }

  if (key === "profile.drawach") {
    const rawId = args?.[0];
    const rawTier = args?.[1];
    const profile = loadProfile(conn, playerId);
    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    const praiseNum = Number(praises?.[playerId]) || 0;

    let ach;
    try {
      ach = buildAchievements(conn, playerId, profile, praiseNum, nowTs());
    } catch {
      return err("Chưa nhận được, thử lại sau");
    }

    const parsed = parseDraw(rawId, rawTier, ach.list);
    if (parsed.error) {
      return err(parsed.error);
    }

    // Cộng dồn các phần quà cùng loại để bảng nhận quà chỉ hiện một dòng
    const sums = new Map();
    for (const t of parsed.targets) {
      for (const part of ACH_REWARDS[t.Tier - 1].split("||")) {
        const [sub, modelId, num] = part.split(",");
        const id = `${sub},${modelId}`;
        sums.set(id, (sums.get(id) || 0) + Number(num));
      }
    }
    const group = parse_resource_str_to_reward([...sums].map(([id, num]) => `${id},${num}`).join("||"));
    const bagCheck = check_bag_capacity_for_rewards(conn, playerId, [group]);
    if (!bagCheck || !bagCheck.ok) {
      return err((bagCheck && bagCheck.error) || "Túi đồ đã đầy");
    }

    // Đánh dấu đã nhận quà
    for (const t of parsed.targets) {
      const idStr = String(t.Id);
      const rawDrawn = profile.AchDrawn[idStr];
      const drawn = [0, 0, 0];
      if (Array.isArray(rawDrawn)) {
        for (let i = 0; i < 3; i++) {
          drawn[i] = rawDrawn[i] === 1 ? 1 : 0;
        }
      }
      drawn[t.Tier - 1] = 1;
      profile.AchDrawn[idStr] = drawn;
    }

    save_feature_state(conn, playerId, FEATURE, profile);
    const avatar = grant_reward_list(conn, playerId, [group], ctx) || {};

    let achAfter;
    try {
      achAfter = buildAchievements(conn, playerId, profile, praiseNum, nowTs());
    } catch {
      achAfter = { list: ach.list, points: ach.points, maxPoints: ach.maxPoints, canDraw: 0 };
    }

    achievementRedDotCache.delete(playerId);

    return ok({
      Achievements: achAfter.list,
      AchPoints: achAfter.points,
      AchMax: achAfter.maxPoints,
      AchCanDraw: achAfter.canDraw,
      BaseGetGameResourceList: hydrate_reward_groups([group], avatar)
    }, avatar);
  }

  if (key === "profile.setbadges") {
    const rawBadges = args?.[0];
    const profile = loadProfile(conn, playerId);
    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    const praiseNum = Number(praises?.[playerId]) || 0;

    let ach;
    try {
      ach = buildAchievements(conn, playerId, profile, praiseNum, nowTs());
    } catch {
      ach = { list: [], badges: [] };
    }

    const parsed = parseBadges(rawBadges, ach.list);
    if (parsed.error) {
      return err(parsed.error);
    }

    profile.AchPins = parsed.ids;
    save_feature_state(conn, playerId, FEATURE, profile);

    return ok({ Badges: parsed.ids });
  }

  return err("Yêu cầu không hợp lệ");
}

// Kiểm tra phụ trợ xem có quà thành tích hoặc mốc quà cũ nào nhận được không
function hasAchGift(conn, playerId, ach) {
  if (ach.canDraw > 0) return true;
  if (!ach.progress) return false;
  const claimedMap = load_feature_state(conn, playerId, "success_target", () => null)?.ClaimedMap;
  return success_target_claimable(ach.progress, ACH_TARGETS, claimedMap);
}

// Kiểm tra chấm đỏ thành tích (cache 60 giây)
export function achievementRedDot(conn, playerId) {
  try {
    const now = nowTs();
    const cached = achievementRedDotCache.get(playerId);
    if (cached && now - cached.at < 60) {
      return cached.val;
    }

    const profile = loadProfile(conn, playerId);
    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    const praiseNum = Number(praises?.[playerId]) || 0;
    const ach = buildAchievements(conn, playerId, profile, praiseNum, now);
    const val = hasAchGift(conn, playerId, ach);

    if (achievementRedDotCache.size > 2000) {
      achievementRedDotCache.clear();
    }
    achievementRedDotCache.set(playerId, { at: now, val });
    return val;
  } catch {
    return false;
  }
}

// Xóa cache chấm đỏ thành tích của người chơi
export function clearAchievementRedDot(playerId) {
  achievementRedDotCache.delete(playerId);
}
