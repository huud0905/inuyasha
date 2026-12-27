import {
  parse_resource_str_to_reward,
  check_bag_capacity_for_rewards,
  grant_reward_list,
  hydrate_reward_groups,
  ok,
  err,
} from "./rpc_common.js";
import { rewardTable } from "./event_rewards.js";
import * as mp from "./multiplayer_store.js";
import { nowTs } from "./runtime_env.js";
import { feature2027On } from "./feature_2027.js";
import { isPetSkillOpen, petSkillGiftStr } from "./pet_skills.js";

const DAY_CAP = 100;
const NEED_OWN = 100;
const GUILD_WEEK_RED_ID = "12003";

const WAYS = [
  { Id: "in", Name: "Vào game", Pt: 10, Max: 1 },
  { Id: "boss", Name: "Đánh Boss Công Hội", Pt: 20, Max: 2 },
  { Id: "fb", Name: "Đánh Phụ Bản Công Hội", Pt: 20, Max: 1 },
  { Id: "give", Name: "Cống hiến hoặc xây dựng hội", Pt: 10, Max: 1 },
  { Id: "duel", Name: "Quyết Đấu hoặc Đấu Võ", Pt: 4, Max: 5 },
  { Id: "wboss", Name: "Đánh Đại Yêu Giáng Thế", Pt: 30, Max: 1 },
];

const RPC_WAY = new Map([
  ["guildbossinfo.fight", "boss"],
  ["guildfb.fight", "fb"],
  ["guild.guildcontribute", "give"],
  ["guild.guildbuild", "give"],
  ["pvp.pvpfight", "duel"],
  ["pvp.pvpfightforonekey", "duel"],
  ["gddh.rankwrestlerace", "duel"],
  ["gddh.onekeychallenge", "duel"],
  ["worldboss.fight", "wboss"],
]);

const seenToday = new Map();

function vnDay(now) {
  return Math.floor((now + 25200) / 86400);
}

function weekNo(now) {
  return Math.floor((vnDay(now) + 3) / 7);
}

function weekEnd(now) {
  return ((weekNo(now) + 1) * 7 - 3) * 86400 - 25200;
}

function memberIds(guild) {
  if (!guild || !Array.isArray(guild.Members)) return [];
  return guild.Members.map((m) => {
    if (m === null || m === undefined) return "";
    if (typeof m === "object") return String(m.PlayerId ?? m.Id ?? "");
    return String(m);
  }).filter(Boolean);
}

function ensureWeek(guild, now) {
  const w = weekNo(now);
  if (!guild.Week || guild.Week.W !== w) {
    guild.Week = {
      W: w,
      P: 0,
      R: memberIds(guild),
      M: {},
      C: {},
    };
    return true;
  }
  return false;
}

export function onGuildWeekRpc(conn, playerId, key, val, now = nowTs()) {
  try {
    if (!feature2027On(now)) return { added: 0 };
    const today = vnDay(now);
    const way = RPC_WAY.get(key);
    if (!way && seenToday.get(playerId) === today) return { added: 0 };

    const { reg, guild, serverId } = mp.getPlayerGuild(conn, playerId);
    if (!guild) {
      seenToday.set(playerId, today);
      if (seenToday.size > 20000) seenToday.clear();
      return { added: 0 };
    }

    let changed = ensureWeek(guild, now);
    const PID = String(playerId);
    if (!guild.Week.M) guild.Week.M = {};
    if (!guild.Week.C) guild.Week.C = {};

    let mem = guild.Week.M[PID];
    if (!mem) {
      mem = { P: 0, D: today, T: 0, K: {} };
      guild.Week.M[PID] = mem;
      changed = true;
    } else if (mem.D !== today) {
      mem.D = today;
      mem.T = 0;
      mem.K = {};
      changed = true;
    }

    let addedPts = 0;

    // Tự động tính lượt "Vào game" trong ngày
    const inDef = WAYS.find((w) => w.Id === "in");
    const inDone = mem.K["in"] || 0;
    if (inDone < inDef.Max) {
      const room = Math.max(0, DAY_CAP - mem.T);
      const ptAdd = Math.min(inDef.Pt, room);
      mem.K["in"] = inDone + 1;
      if (ptAdd > 0) {
        mem.T += ptAdd;
        mem.P += ptAdd;
        guild.Week.P = (guild.Week.P || 0) + ptAdd;
        addedPts += ptAdd;
      }
      changed = true;
    }

    if (way) {
      const wDef = WAYS.find((w) => w.Id === way);
      if (wDef) {
        let count = 1;
        if (key === "pvp.pvpfightforonekey" || key === "gddh.onekeychallenge") {
          count = val?.FightResultList?.length ?? val?.FightCount ?? 5;
        }
        if (typeof count !== "number" || count <= 0) count = 1;

        const curDone = mem.K[way] || 0;
        const maxAdd = Math.max(0, wDef.Max - curDone);
        const actualAdd = Math.min(count, maxAdd);
        if (actualAdd > 0) {
          const room = Math.max(0, DAY_CAP - mem.T);
          const ptAdd = Math.min(actualAdd * wDef.Pt, room);
          mem.K[way] = curDone + actualAdd;
          if (ptAdd > 0) {
            mem.T += ptAdd;
            mem.P += ptAdd;
            guild.Week.P = (guild.Week.P || 0) + ptAdd;
            addedPts += ptAdd;
          }
          changed = true;
        }
      }
    }

    if (changed) {
      mp.saveGuildRegistry(conn, serverId, reg);
    }

    seenToday.set(playerId, today);
    if (seenToday.size > 20000) seenToday.clear();

    return { added: addedPts };
  } catch (e) {
    return { added: 0 };
  }
}

// Hai mốc cao nhất thêm sách cấp IV và cấp V
function weekSteps(conn, now) {
  const steps = rewardTable(conn, "guildweek.steps") || [];
  if (!Array.isArray(steps) || !isPetSkillOpen(now)) return steps;
  const sorted = [...steps].sort((a, b) => a.Need - b.Need);
  const n = weekNo(now);
  const books = new Map();
  if (sorted.length > 0) books.set(sorted[sorted.length - 1], petSkillGiftStr(5, n));
  if (sorted.length > 1) books.set(sorted[sorted.length - 2], petSkillGiftStr(4, n));
  return steps.map((s) => books.get(s) ? { ...s, Reward: [books.get(s), s.Reward].filter(Boolean).join("||") } : s);
}

export function guildWeekRedDot(conn, playerId, now = nowTs()) {
  try {
    if (!feature2027On(now)) return 0;
    const { guild } = mp.getPlayerGuild(conn, playerId);
    if (!guild || !guild.Week) return 0;
    if (guild.Week.W !== weekNo(now)) return 0;

    const PID = String(playerId);
    const R = Array.isArray(guild.Week.R) ? guild.Week.R.map(String) : [];
    if (!R.includes(PID)) return 0;

    const ownP = guild.Week.M?.[PID]?.P || 0;
    if (ownP < NEED_OWN) return 0;

    const steps = rewardTable(conn, "guildweek.steps") || [];
    const guildP = guild.Week.P || 0;
    const claimed = (guild.Week.C?.[PID] || []).map(String);

    for (const step of steps) {
      if (guildP >= step.Need && !claimed.includes(String(step.Id))) {
        return 1;
      }
    }
    return 0;
  } catch (e) {
    return 0;
  }
}

export function handle_guild_week_rpc(conn, player_id, key, args, ctx) {
  if (typeof key !== "string" || !key.startsWith("guildweek.")) return null;
  if (!player_id) return err("Chưa đăng nhập");

  const now = nowTs();
  if (!feature2027On(now)) return err("Nhiệm vụ hội chưa mở");

  // Cộng điểm "Vào game" trước khi xem, kể cả người mới vào hội trong ngày
  seenToday.delete(player_id);
  onGuildWeekRpc(conn, player_id, "", null, now);

  const { reg, guild, serverId } = mp.getPlayerGuild(conn, player_id);
  if (!guild) return err("Bạn cần gia nhập Công Hội");

  let changed = ensureWeek(guild, now);
  const PID = String(player_id);
  const today = vnDay(now);

  if (!guild.Week.M) guild.Week.M = {};
  if (!guild.Week.C) guild.Week.C = {};

  if (!guild.Week.M[PID]) {
    guild.Week.M[PID] = { P: 0, D: today, T: 0, K: {} };
    changed = true;
  } else if (guild.Week.M[PID].D !== today) {
    guild.Week.M[PID].D = today;
    guild.Week.M[PID].T = 0;
    guild.Week.M[PID].K = {};
    changed = true;
  }
  if (!guild.Week.C[PID]) {
    guild.Week.C[PID] = [];
    changed = true;
  }

  if (changed) {
    mp.saveGuildRegistry(conn, serverId, reg);
  }

  const steps = weekSteps(conn, now);
  const stepsSorted = [...steps].sort((a, b) => a.Need - b.Need);

  function checkCanTake(step) {
    const R = Array.isArray(guild.Week.R) ? guild.Week.R.map(String) : [];
    if (!R.includes(PID)) return "Bạn vào hội giữa tuần nên tuần sau mới nhận được quà";
    const ownP = guild.Week.M?.[PID]?.P || 0;
    if (ownP < NEED_OWN) return "Cần góp ít nhất 100 điểm trong tuần";
    const guildP = guild.Week.P || 0;
    if (guildP < step.Need) return "Hội chưa đủ điểm";
    const claimed = (guild.Week.C?.[PID] || []).map(String);
    if (claimed.includes(String(step.Id))) return "Bạn đã nhận mốc này rồi";
    return null;
  }

  if (key === "guildweek.getinfo") {
    const mem = guild.Week.M[PID];
    const claimed = (guild.Week.C[PID] || []).map(String);
    const R = Array.isArray(guild.Week.R) ? guild.Week.R.map(String) : [];

    const stepsList = stepsSorted.map((s) => {
      let status = 0;
      if (claimed.includes(String(s.Id))) {
        status = 2;
      } else if (checkCanTake(s) === null) {
        status = 1;
      }
      return {
        Id: s.Id,
        Need: s.Need,
        Reward: s.Reward,
        Status: status,
      };
    });

    const waysList = WAYS.map((w) => ({
      Id: w.Id,
      Name: w.Name,
      Pt: w.Pt,
      Max: w.Max,
      Done: mem.K[w.Id] || 0,
    }));

    const memberEntries = Object.entries(guild.Week.M).map(([id, m]) => ({
      id,
      P: m.P || 0,
    }));
    memberEntries.sort((a, b) => b.P - a.P);
    const top20 = memberEntries.slice(0, 20);
    const topIds = top20.map((x) => x.id);
    const cardMap = mp.getSocialPlayerCardsBatch(conn, topIds) || new Map();

    const topList = top20.map((item) => {
      const card = cardMap.get(item.id) || cardMap.get(Number(item.id));
      return {
        Name: card?.Name || item.id,
        P: item.P,
      };
    });

    const red = guildWeekRedDot(conn, player_id, now);

    return ok(
      {
        Total: guild.Week.P || 0,
        My: mem.P || 0,
        MyToday: mem.T || 0,
        DayCap: DAY_CAP,
        NeedOwn: NEED_OWN,
        EndTime: weekEnd(now),
        InTime: R.includes(PID),
        Steps: stepsList,
        Ways: waysList,
        Top: topList,
        GuildName: guild.Name || "",
      },
      { RedDotInfo: { [GUILD_WEEK_RED_ID]: red } }
    );
  }

  if (key === "guildweek.draw") {
    const stepId = args?.[0];
    if (stepId === undefined || stepId === null) return err("Mốc thưởng không hợp lệ");
    const step = steps.find((s) => String(s.Id) === String(stepId));
    if (!step) return err("Mốc thưởng không tồn tại");

    const takeErr = checkCanTake(step);
    if (takeErr) return err(takeErr);

    const group = parse_resource_str_to_reward(step.Reward);
    const bagCheck = check_bag_capacity_for_rewards(conn, player_id, [group]);
    if (!bagCheck || !bagCheck.ok) return err((bagCheck && bagCheck.error) || "Túi đồ đã đầy");

    guild.Week.C[PID].push(step.Id);
    mp.saveGuildRegistry(conn, serverId, reg);

    const avatar = grant_reward_list(conn, player_id, [group], ctx) || {};
    const redAfter = guildWeekRedDot(conn, player_id, now);
    avatar.RedDotInfo = { ...(avatar.RedDotInfo || {}), [GUILD_WEEK_RED_ID]: redAfter };

    return ok(
      {
        BaseGetGameResourceList: hydrate_reward_groups([group], avatar),
        StepId: step.Id,
      },
      avatar
    );
  }

  return null;
}
