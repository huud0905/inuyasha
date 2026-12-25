import { err, load_feature_state, ok, save_feature_state } from "./rpc_common.js";
import * as mp from "./multiplayer_store.js";
import * as rules from "./pvp_inter_rules.js";
import { _build_leaderboard_rows } from "./rpc_pvp_social_part1.js";
import { nowTs } from "./runtime_env.js";

const FEATURE = "profile";
const MAX_FIGHTS = 20;
const TITLE_TTL = 300;
const MAX_LIKES_PER_DAY = 30;
const DEFAULT_INTRO = "InuYasha là số 1";
const INTRO_MAX = 60;
const INTRO_COOLDOWN = 5;
const dayKey = () => Math.floor((nowTs() + 7 * 3600) / 86400);

const defaultProfile = () => ({ FavHeroModelId: 0, Fights: [], LikeDay: 0, LikedIds: [], Intro: "", IntroTs: 0 });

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
  return state;
}

// Kiểm tra xem đã thích hôm nay chưa
function likedToday(profile, targetId) {
  return Number(profile.LikeDay) === dayKey() && Array.isArray(profile.LikedIds) && profile.LikedIds.includes(String(targetId));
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
      const rank = Number(state.Rank) || 0;
      const integral = Number(state.Integral) || 0;
      res.Gddh = { Played: played, Rank: rank, Integral: integral };
    }
  } catch {
    res.Gddh = { Played: 0 };
  }

  return res;
}

// Ghi lại lịch sử trận đấu
export function record_profile_fight(conn, playerId, key, value) {
  const mode = FIGHT_MODES[key];
  if (!mode) return false;

  const state = load_feature_state(conn, playerId, mode[0], () => ({}));
  const lf = state && state.lastFight;
  if (!lf || !lf.targetId) return false;

  const id = `${mode[0]}:${lf.fightId || lf.ts}`;
  const profile = loadProfile(conn, playerId);
  if (profile.Fights.some(f => f.Id === id)) return false;

  const raw = value && (value.IsWin ?? value.FightResult ?? value.IsWinFight);
  const win = raw === undefined || raw === null ? Number(lf.serverWin) === 1 : (raw === true || Number(raw) === 1);

  const row = conn.execute("SELECT player_name, lv, fap FROM players WHERE player_id = ?", [String(lf.targetId)]).fetchone();
  const name = lf.targetName || row?.player_name || "Đối thủ";

  profile.Fights.unshift({
    Id: id,
    Mode: mode[1],
    Win: win ? 1 : 0,
    Foe: [...String(name)].slice(0, 40).join(""),
    FoeLv: Number(row?.lv ?? lf.targetLv) || 0,
    FoeFap: Number(row?.fap ?? lf.targetFap) || 0,
    Ts: Number(lf.ts) || nowTs()
  });

  if (profile.Fights.length > MAX_FIGHTS) {
    profile.Fights.length = MAX_FIGHTS;
  }

  save_feature_state(conn, playerId, FEATURE, profile);
  return true;
}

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

    return ok({
      FavHeroModelId: profile.FavHeroModelId,
      Intro: introOf(profile),
      Fights: profile.Fights,
      WinCount: winCount,
      Titles: titles,
      PraiseNum: Number(praises?.[playerId]) || 0,
      Ranks: getArenaRanks(conn, playerId, ctx),
      Liked: likedToday(profile, playerId) ? 1 : 0,
      Now: nowTs()
    });
  }

  if (key === "profile.getplayer") {
    const target = String(args?.[0] || "").trim();
    const row = conn.execute("SELECT player_id, player_name, lv, vip, fap, head_image_id, fashion_model_id, server_id FROM players WHERE player_id = ? AND is_new_player = 0", [target]).fetchone();
    if (!row || mp.isQaPlayerId(target)) {
      return err("Người chơi này ở máy chủ khác, chưa xem được hồ sơ");
    }

    const teamRows = conn.execute("SELECT s.slot_id, s.hero_model_id, h.lv FROM player_slots s LEFT JOIN player_heroes h ON h.id = s.hero_id AND h.player_id = s.player_id WHERE s.player_id = ? AND COALESCE(s.hero_model_id, 0) > 0 ORDER BY s.slot_id LIMIT 6", [target]).fetchall();
    const team = teamRows.map(r => ({
      SlotId: Number(r.slot_id),
      HeroModelId: Number(r.hero_model_id),
      Lv: Number(r.lv) || 0
    }));

    const targetProfile = loadProfile(conn, target);
    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    const ownProfile = loadProfile(conn, playerId);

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
      Intro: introOf(targetProfile),
      Titles: getTitles(conn, target, ctx),
      Ranks: getArenaRanks(conn, target, ctx),
      PraiseNum: Number(praises?.[target]) || 0,
      Liked: likedToday(ownProfile, target) ? 1 : 0,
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
      return err("Người chơi này ở máy chủ khác, chưa thích được");
    }

    const ownProfile = loadProfile(conn, playerId);
    const currentDay = dayKey();
    if (ownProfile.LikeDay !== currentDay) {
      ownProfile.LikeDay = currentDay;
      ownProfile.LikedIds = [];
    }

    if (ownProfile.LikedIds.includes(target)) {
      return err("Hôm nay bạn đã thích hồ sơ này rồi");
    }

    if (ownProfile.LikedIds.length >= MAX_LIKES_PER_DAY) {
      return err("Hôm nay bạn đã dùng hết lượt thích");
    }

    ownProfile.LikedIds.push(target);
    save_feature_state(conn, playerId, FEATURE, ownProfile);

    const praises = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", () => ({}));
    praises[target] = (Number(praises[target]) || 0) + 1;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "leaderboard_praises", praises);
    titleCache.delete(target);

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

  return err("Yêu cầu không hợp lệ");
}
