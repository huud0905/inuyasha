import { rewardTable } from "./event_rewards.js";
/**
 * v600 Feature RPC Handlers (ported from com.heitao.qyckp.yqmb.guopan v600)
 * Covers all 12 v600 feature groups (~175 RPCs):
 *   1. Pet 2.0 + PetShop + TeamHunt
 *   2. Zhenjue StepUp / Rebirth / Refine / Extra / OneKeyCombat
 *   3. Demon (Yêu Hóa) + DemonFashion
 *   4. GodWeapon (Thần Khí)
 *   5. GodIndia (Thần Ấn Big & Small)
 *   6. UpRed (Main Thăng Đỏ 12010018/19) & MoveSoul (Di Hồn)
 *   7. DafuWeng (Millionaire) & New TimedActivity / Misc System RPCs
 *   8. GuildFB & GuildPVP (GuildWarfare)
 *   9. FairPVP (Vạn Cổ Đại Hội)
 *  10. Uncharted (Bí Cảnh)
 *  11. GodDomain (Thần Vực Tranh Bá) + GodDomainTeam + GoddomainChip
 *  12. SocketMng / Heartbeat compatibility (Player.Beat & GodDomain real-time RPCs)
 */

import { nowTs, uuid4, HERO_MODELS, EQUIP_MODELS, loadCfg, normalizeHeroRebornId, resolveHeroRebornClassId } from "./runtime_env.js";
import { compute_hero_base_stats } from "./apk_story_fap_engine.js";
import { nextNumericEntityId } from "./seq_id.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import { withZhenjueRefineDefaults } from "./zhenjue_refine_util.js";
import * as mp from "./multiplayer_store.js";
import { recordRefundLedger } from "./refund_ledger.js";
import { petHooks } from "./pet_talent_hook.js";
import {
  isPetSkillOpen,
  petSkillRow,
  petSkillByBook,
  petSkillPickBook,
  petSkillSlotCount,
  petSkillSlots,
  petSkillBooksOf,
} from "./pet_skills.js";
import { noteHistory } from "./player_history.js";
import { _build_remote_formation } from "./rpc_pvp_social_part1.js";
import { getActiveEventEndTime } from "./admin_engine.js";
import { DICE_ID, phasePaidVnd, syncEventTickets, ticketRows } from "./event_tickets.js";
import { timesNum, welfareTimes } from "./event_effects.js";

// Giờ kết thúc theo lịch đặt trong adnim; không có lịch thì giữ mốc cũ còn hạn, hoặc 7 ngày
function scheduledEnd(conn, moduleSub, savedEnd, now) {
  const saved = Math.trunc(Number(savedEnd)) || 0;
  return getActiveEventEndTime(conn, { moduleSubs: [moduleSub] }, saved > now ? saved : now + 7 * 86400);
}
import {
  load_feature_state,
  save_feature_state,
  spend_currency,
  spend_wallet,
  spend_goods,
  spend_resource_str,
  parse_resource_str_to_reward,
  grant_reward_list,
  ok,
  err,
  rank_fixtures,
  RESOURCETYPE_SUB,
} from "./rpc_common.js";
import { _round32g_fight_info } from "./rpc_economy_shops.js";
import * as fairArena from "./fair_arena.js";
import { addWeek, syncWeek, weekEnd, weekRanked } from "./week_board.js";
import { GOD_WEEK } from "./week_rewards.js";
import * as fairSeason from "./fair_season.js";
import { localServerId } from "./pvp_top_weekly.js";
import { EMPTY_ENTITY_ID, V600_PET_MODEL_IDS, migratePlayerPetsV2 } from "./server_init_helpers.js";
import * as uwar from "./uncharted_war.js";
import * as uen from "./uncharted_energy.js";
import {
  normStackNum,
  grantStackedEntity,
  splitStackForSingleUse,
  consumeStackedEntity,
  consumeStackedEntityBatch,
  mergeAvatarEntity,
  isExpTreasureModelId,
} from "./entity_stack_helper.js";

import {
  buildBattlePetsArray,
  get_treasure_debris_list,
  get_treasure_debris_avatar_map,
  grant_treasure_debris,
  resolve_treasure_debris_shards,
} from "./bot_players_engine.js";
import { mergeAvatarDiff } from "./avatar_merge.js";
export { buildBattlePetsArray };

let _v600PetSet = null;
function getV600PetSet() {
  if (!_v600PetSet) _v600PetSet = new Set(V600_PET_MODEL_IDS);
  return _v600PetSet;
}

// ============================================================================
// GENERIC RECURSIVE LUA TABLE PARSER FOR V600 CONFIGS (NODE + WORKERS)
// ============================================================================

const _LUA_CFG_CACHE = new Map();

function parseLuaValue(src, pos) {
  const len = src.length;
  const skipWs = () => {
    while (pos < len) {
      const ch = src[pos];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        pos += 1;
        continue;
      }
      if (ch === "-" && src[pos + 1] === "-") {
        while (pos < len && src[pos] !== "\n") pos += 1;
        continue;
      }
      break;
    }
  };

  skipWs();
  if (pos >= len) return [null, pos];
  const ch = src[pos];

  if (ch === "{") {
    pos += 1;
    const obj = {};
    const arr = [];
    let isArray = true;
    while (pos < len) {
      skipWs();
      if (pos >= len || src[pos] === "}") {
        if (src[pos] === "}") pos += 1;
        break;
      }
      let key = null;
      if (src[pos] === "[") {
        pos += 1;
        let kVal;
        [kVal, pos] = parseLuaValue(src, pos);
        skipWs();
        if (src[pos] === "]") pos += 1;
        skipWs();
        if (src[pos] === "=") pos += 1;
        key = String(kVal);
        isArray = false;
      } else {
        const savePos = pos;
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(src.slice(pos, pos + 80));
        if (m) {
          key = m[1];
          pos = savePos + m[0].length;
          isArray = false;
        }
      }
      let val;
      [val, pos] = parseLuaValue(src, pos);
      if (key !== null) {
        obj[key] = val;
      } else {
        arr.push(val);
        obj[String(arr.length)] = val;
      }
      skipWs();
      if (src[pos] === "," || src[pos] === ";") pos += 1;
    }
    return [isArray && arr.length > 0 ? arr : obj, pos];
  }

  if (ch === '"' || ch === "'") {
    const quote = ch;
    pos += 1;
    let out = "";
    while (pos < len && src[pos] !== quote) {
      if (src[pos] === "\\" && pos + 1 < len) {
        const nxt = src[pos + 1];
        if (nxt === "n") out += "\n";
        else if (nxt === "r") out += "\r";
        else if (nxt === "t") out += "\t";
        else out += nxt;
        pos += 2;
      } else {
        out += src[pos];
        pos += 1;
      }
    }
    if (src[pos] === quote) pos += 1;
    return [out, pos];
  }

  if (src.startsWith("true", pos) && !/[A-Za-z0-9_]/.test(src[pos + 4] || "")) return [true, pos + 4];
  if (src.startsWith("false", pos) && !/[A-Za-z0-9_]/.test(src[pos + 5] || "")) return [false, pos + 5];
  if (src.startsWith("nil", pos) && !/[A-Za-z0-9_]/.test(src[pos + 3] || "")) return [null, pos + 3];

  const nm = /^-?\d+(?:\.\d+)?/.exec(src.slice(pos, pos + 40));
  if (nm) {
    pos += nm[0].length;
    return [nm[0].includes(".") ? parseFloat(nm[0]) : parseInt(nm[0], 10), pos];
  }

  const idm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(pos, pos + 80));
  if (idm) {
    pos += idm[0].length;
    return [idm[0], pos];
  }

  return [null, pos + 1];
}

function getLuaCfg(filename) {
  if (_LUA_CFG_CACHE.has(filename)) return _LUA_CFG_CACHE.get(filename);
  let parsed = null;
  try {
    const raw = loadCfg(filename);
    if (typeof raw === "string") {
      const eq = raw.indexOf("=");
      if (eq >= 0) {
        const [tbl] = parseLuaValue(raw, eq + 1);
        if (tbl && typeof tbl === "object") parsed = tbl;
      }
    } else if (raw && typeof raw === "object") {
      parsed = raw;
    }
  } catch {
    parsed = null;
  }
  const safe = parsed || { items: {} };
  _LUA_CFG_CACHE.set(filename, safe);
  return safe;
}

function getLuaItems(filename) {
  const cfg = getLuaCfg(filename);
  return cfg && cfg.items ? cfg.items : {};
}

function wfNiceSpendErr(msg) {
  const s = String(msg || "");
  const m = s.match(/\((\d{5,})\)/);
  if (!m) return s;
  const g = getLuaItems("GoodsModel.lua")[m[1]];
  const name = g && g.name;
  return name ? `Thiếu ${name} — cần loại vật liệu này để nâng tiếp Kết Giới` : s;
}

// Chuỗi tài nguyên đã tiêu khi kích hoạt các Thiên Phú (mỗi cấp trừ đúng perUseStr của nó).
export function petTalentRefundString(talents, petModelId = 0) {
  const models = getLuaItems("PetTalTreeModel.lua");
  const totals = new Map();
  for (const t of talents || []) {
    const levels = Math.max(0, toInt(t.TalentNum, 0));
    if (levels <= 0) continue;
    const row = models[String(toInt(t.TalentID, 0))] || null;
    const useStr = String(row?.perUseStr || "1605,16050096,50||1112,0,10000");
    for (const part of useStr.split("||")) {
      const [sub, model, count] = part.split(",").map((x) => toInt(x, 0));
      if (!(count > 0) || !(sub > 0)) continue;
      const key = `${sub},${model}`;
      totals.set(key, Math.min(Number.MAX_SAFE_INTEGER, (totals.get(key) || 0) + count * levels));
    }
  }
  if (petModelId > 0) {
    let fragSum = 0;
    for (const t of talents || []) {
      fragSum += Math.max(0, toInt(t.FragSpent, 0));
    }
    if (fragSum > 0) {
      const petModels = getLuaItems("PetModel.lua");
      const pm = petModels[String(petModelId)];
      const debrisId = toInt(String(pm?.rebornOutput || "").split(",")[1], 0);
      if (debrisId > 0) {
        const key = `1507,${debrisId}`;
        totals.set(key, Math.min(Number.MAX_SAFE_INTEGER, (totals.get(key) || 0) + fragSum));
      }
    }
  }
  return Array.from(totals, ([k, n]) => `${k},${n}`).join("||");
}

petHooks.talentRefund = petTalentRefundString;

function getLuaSingleCfg(filename) {
  const items = getLuaItems(filename);
  if (Array.isArray(items)) return items[0] || {};
  return items["1"] || items[1] || {};
}

function rewardOrFallback(resStr, fallbackReward, mult = 1) {
  const parsed = parse_resource_str_to_reward(resStr, mult);
  if (parsed && Object.keys(parsed).length > 0) return parsed;
  return fallbackReward;
}

function arg(data, idx, fallback = undefined) {
  return Array.isArray(data) && idx >= 0 && idx < data.length && data[idx] !== undefined
    ? data[idx]
    : fallback;
}

function toInt(val, fallback = 0) {
  if (val === null || val === undefined || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function toStr(val, fallback = "") {
  if (val === null || val === undefined) return fallback;
  return String(val);
}

function parseJsonMaybe(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "object") return val;
  if (typeof val === "string") {
    const s = val.trim();
    if (!s) return fallback;
    try {
      return JSON.parse(s);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function isValidEntityId(id) {
  const s = String(id || "").trim();
  return Boolean(s && s !== "0" && s !== EMPTY_ENTITY_ID);
}

function parseIdList(raw) {
  if (Array.isArray(raw)) return raw.map((x) => (typeof x === "object" && x ? String(x.Id || x.FashionId || x.ChipId || "") : String(x || ""))).filter(isValidEntityId);
  if (typeof raw === "string") {
    const parsed = parseJsonMaybe(raw, null);
    if (Array.isArray(parsed)) return parseIdList(parsed);
    if (raw.includes(",")) return raw.split(",").map((s) => s.trim()).filter(isValidEntityId);
    return isValidEntityId(raw) ? [raw.trim()] : [];
  }
  return [];
}

function parseIdQtyList(raw) {
  if (Array.isArray(raw)) {
    const out = [];
    for (const x of raw) {
      if (x && typeof x === "object") {
        const id = String(x.Id ?? x.id ?? x.FashionId ?? x.ChipId ?? "").trim();
        if (!isValidEntityId(id)) continue;
        const num = Math.max(1, toInt(x.Num ?? x.Qty ?? x.Count ?? 1, 1));
        out.push(num > 1 ? { Id: id, Num: num } : id);
      } else {
        const id = String(x || "").trim();
        if (isValidEntityId(id)) out.push(id);
      }
    }
    return out;
  }
  return parseIdList(raw);
}

function getPlayerRow(conn, playerId) {
  return conn.execute("SELECT * FROM players WHERE player_id = ?", [playerId]).fetchone() || {
    player_id: playerId,
    player_name: "Chiến Binh",
    lv: 50,
    vip: 5,
    fap: 50000,
    gender: 1,
    head_image_id: 12010001,
    fashion_model_id: 0,
    gold: 100000,
    diamond: 9999,
    server_id: 1,
  };
}

function buildBasicReward(gold = 10000, modelId = 16050001, num = 5, subType = 1605) {
  return {
    PlayerAttr: [{ ResourceTypeSub: 1112, ModelId: 0, Num: gold, Count: gold }],
    Goods: [{ ResourceTypeSub: subType, GoodsModelId: modelId, ModelId: modelId, Num: num, Count: num }],
  };
}

function updateWallet(conn, playerId, field, delta) {
  const wallet = load_feature_state(conn, playerId, "v600_wallet", () => ({}));
  const base = temp_unlimited_config.is_unlimited()
    ? Math.max(temp_unlimited_config.UNLIMITED_CURRENCY, toInt(wallet[field], 0))
    : toInt(wallet[field], 0);
  const next = Math.max(0, base + toInt(delta, 0));
  wallet[field] = next;
  save_feature_state(conn, playerId, "v600_wallet", wallet);
  return next;
}

function getPlayerRankEntry(conn, playerId, rank = 1, score = 1000) {
  const p = getPlayerRow(conn, playerId);
  const { guild } = mp.getPlayerGuild(conn, playerId, p.server_id);
  const sName = `S${toInt(p.server_id, 1)} - Khuyển Dạ Xoa`;
  return {
    Rank: rank,
    PlayerId: playerId,
    Id: playerId,
    Name: String(p.player_name || "Chiến Binh"),
    PlayerName: String(p.player_name || "Chiến Binh"),
    Lv: toInt(p.lv, 50),
    Vip: toInt(p.vip, 0),
    FAP: toInt(p.fap, 50000),
    HeadImageId: toInt(p.head_image_id, 12010001),
    FashionModelId: toInt(p.fashion_model_id, 0),
    MountModelId: 26010001,
    GuildName: guild ? String(guild.Name || "") : "",
    ServerName: sName,
    Zone: sName,
    Point: score,
    Score: score,
    FightScore: score,
    Glory: score,
    Prestige: score,
    WinNum: Math.max(1, Math.floor(score / 100)),
    WinRatio: 0.85,
  };
}

function buildRankList(conn, playerId, myScore = 1500) {
  const me = getPlayerRankEntry(conn, playerId, 1, myScore);
  const bots = rank_fixtures().map((b, i) => ({
    Rank: i + 2,
    PlayerId: b.PlayerId,
    Id: b.Id,
    Name: b.Name,
    PlayerName: b.Name,
    Lv: b.Lv,
    Vip: 3,
    FAP: b.FAP,
    HeadImageId: b.HeadImageId,
    FashionModelId: b.FashionModelId || 0,
    MountModelId: 26010001 + (i % 5),
    GuildName: b.GuildName || "",
    ServerName: b.ServerName || "Hòa Bình S1",
    Zone: b.ServerName || "Hòa Bình S1",
    Point: Math.max(100, myScore - (i + 1) * 120),
    Score: Math.max(100, myScore - (i + 1) * 120),
    FightScore: Math.max(100, myScore - (i + 1) * 120),
    Glory: Math.max(100, myScore - (i + 1) * 120),
    Prestige: Math.max(100, myScore - (i + 1) * 120),
    WinNum: Math.max(1, 10 - i),
    WinRatio: Math.max(0.45, 0.78 - i * 0.05),
  }));
  return [me, ...bots];
}

function upsertSharedRank(conn, featureKey, playerId, score, extra = {}) {
  const board = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, featureKey, () => ({ Entries: {} }));
  if (!board.Entries || typeof board.Entries !== "object") board.Entries = {};
  const entry = getPlayerRankEntry(conn, playerId, 1, toInt(score, 0));
  if (extra.WinNum !== undefined) entry.WinNum = toInt(extra.WinNum, entry.WinNum);
  if (extra.WinRatio !== undefined) entry.WinRatio = Number(extra.WinRatio);
  if (extra.MountModelId !== undefined) entry.MountModelId = toInt(extra.MountModelId, entry.MountModelId);
  entry.UpdatedAt = nowTs();
  board.Entries[String(playerId)] = entry;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, featureKey, board);
  return board;
}

function buildSharedRankList(conn, featureKey, playerId, myScore, extra = {}) {
  const board = upsertSharedRank(conn, featureKey, playerId, myScore, extra);
  const realEntries = Object.values(board.Entries || {}).filter((e) => e && e.PlayerId);
  const seenIds = new Set(realEntries.map((e) => String(e.PlayerId)));
  const botBaseScore = Math.max(600, toInt(myScore, 1000) - 100);
  const includeBots = false;
  const botEntries = (includeBots ? rank_fixtures() : [])
    .filter((b) => !seenIds.has(String(b.PlayerId)))
    .map((b, i) => {
      const s = Math.max(100, botBaseScore - (i + 1) * 110);
      return {
        Rank: 0,
        PlayerId: b.PlayerId,
        Id: b.Id,
        Name: b.Name,
        PlayerName: b.Name,
        Lv: b.Lv,
        Vip: 3,
        FAP: b.FAP,
        HeadImageId: b.HeadImageId,
        FashionModelId: b.FashionModelId || 0,
        MountModelId: 26010001 + (i % 5),
        GuildName: b.GuildName || "",
        ServerName: b.ServerName || "Hòa Bình S1",
        Zone: b.ServerName || "Hòa Bình S1",
        Point: s,
        Score: s,
        FightScore: s,
        Glory: s,
        Prestige: s,
        WinNum: Math.max(1, 10 - i),
        WinRatio: Math.max(0.45, 0.78 - i * 0.05),
      };
    });

  const combined = [...realEntries, ...botEntries].sort((a, b) => {
    const ds = toInt(b.Score, 0) - toInt(a.Score, 0);
    if (ds !== 0) return ds;
    return toInt(b.FAP, 0) - toInt(a.FAP, 0);
  });
  let myRank = null;
  combined.forEach((row, idx) => {
    row.Rank = idx + 1;
    if (String(row.PlayerId) === String(playerId)) {
      myRank = { ...row };
    }
  });
  if (!myRank) myRank = getPlayerRankEntry(conn, playerId, combined.length + 1, myScore);
  return { list: combined, myRank };
}

// ============================================================================
// 1. PET 2.0 + PET SHOP + TEAMHUNT
// ============================================================================

const PET_SHOP_DEBRIS_POOL = [
  { ModelId: 15070601, Sub: 1507, Num: 5, Price: 200, SellType: 2404 }, // Amaterasu debris
  { ModelId: 15070602, Sub: 1507, Num: 5, Price: 200, SellType: 2404 },
  { ModelId: 15070501, Sub: 1507, Num: 10, Price: 120, SellType: 2404 },
  { ModelId: 15070401, Sub: 1507, Num: 10, Price: 80, SellType: 2404 },
  { ModelId: 16050096, Sub: 1605, Num: 200, Price: 50, SellType: 2404 },
  { ModelId: 16050002, Sub: 1605, Num: 10, Price: 60, SellType: 1111 },
  { ModelId: 15070605, Sub: 1507, Num: 5, Price: 200, SellType: 2404 },
  { ModelId: 15070606, Sub: 1507, Num: 5, Price: 200, SellType: 2404 },
];

function buildPetShopList(revision = 0) {
  return PET_SHOP_DEBRIS_POOL.map((row, idx) => {
    const pick = PET_SHOP_DEBRIS_POOL[(idx + revision) % PET_SHOP_DEBRIS_POOL.length];
    return {
      Id: idx + 1,
      GoodsModelId: pick.ModelId,
      ModelId: pick.ModelId,
      ResourceTypeSub: pick.Sub,
      Num: pick.Num,
      Count: pick.Num,
      OutResourceStr: `${pick.Sub},${pick.ModelId},${pick.Num}`,
      UseResourceStr: `${pick.SellType},0,${pick.Price}`,
      BuyResourceTypeSub: pick.SellType,
      SellTypeId: pick.SellType,
      BuyNum: pick.Price,
      CurrPrice: pick.Price,
      IfCanBuy: 1,
      IsSell: 0,
      BuyCount: 0,
    };
  });
}

function getEquippedSlotIdsForPet(petState, petId) {
  const pidStr = String(petId || "");
  if (!pidStr || !petState?.SlotPets || typeof petState.SlotPets !== "object") return [];
  const out = [];
  for (const [k, v] of Object.entries(petState.SlotPets)) {
    if (String(v) === pidStr) {
      const sid = toInt(k, 0);
      if (sid >= 1 && sid <= 6) out.push(sid);
    }
  }
  return out;
}

function applySlotRecalcForPet(ctx, conn, playerId, av, petState, petId) {
  if (typeof ctx?.recalc_player_slots !== "function") return;
  const equippedSlots = getEquippedSlotIdsForPet(petState, petId);
  if (equippedSlots.length === 0) return;
  const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, {
    onlyChanged: true,
    targetPetId: String(petId),
  });
  if (Array.isArray(slots) && slots.length > 0) {
    av.SlotInfo = slots;
  }
  if (Number.isFinite(totalFap)) {
    av.FAP = totalFap;
  }
}

// Gom sách kỹ năng cần hoàn lại thành một gói reward { Goods: [...] }
function petSkillBookReward(books) {
  if (!books || typeof books !== "object") return null;
  const goods = [];
  for (const [bookIdStr, countRaw] of Object.entries(books)) {
    const bookId = toInt(bookIdStr, 0);
    const count = toInt(countRaw, 0);
    if (bookId > 0 && count > 0) {
      goods.push({
        ResourceTypeSub: 1614,
        GoodsModelId: bookId,
        ModelId: bookId,
        Num: count,
        Count: count,
      });
    }
  }
  return goods.length > 0 ? { Goods: goods } : null;
}

function handlePet2(conn, playerId, method, data, ctx) {
  const petState = migratePlayerPetsV2(conn, playerId);
  if (!Array.isArray(petState.Pets)) petState.Pets = [];
  if (!petState.SlotPets || typeof petState.SlotPets !== "object") petState.SlotPets = {};
  if (!petState.PetFormationInfo || typeof petState.PetFormationInfo !== "object" || !petState.PetFormationInfo.FormationStr) {
    petState.PetFormationInfo = { FormationStr: "1,2,3,4,5,6" };
  }

  if (method === "testadd") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const rawMid = toInt(arg(data, 0, 24010601), 24010601);
    const modelId = getV600PetSet().has(rawMid) ? rawMid : 24010601;
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let lastPet = null;
    const createdList = [];
    for (let i = 0; i < count; i++) {
      lastPet = {
        Id: nextNumericEntityId("6"),
        ModelId: modelId,
        Lv: 1,
        Layer: 0,
        CanUseTalNum: 5,
        TotalNum: 5,
        BuffId: 0,
        TalentInfoList: [],
      };
      petState.Pets.push(lastPet);
      createdList.push(lastPet);
    }
    save_feature_state(conn, playerId, "pet", petState);
    return ok({ PetInfo: lastPet, Pets: createdList }, { AddPet: createdList });
  }

  if (method === "petlvup") {
    const petId = toStr(arg(data, 0, ""));
    const pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const petModels = getLuaItems("PetModel.lua");
    const petLvs = getLuaItems("PetLvRelation.lua");
    const pm = petModels[String(pet.ModelId)] || {};
    const modelMaxLv = Math.max(40, toInt(pm.lvMax, 100));
    const playerLv = Math.max(1, toInt(getPlayerRow(conn, playerId)?.lv, 1));
    const lvMax = Math.min(modelMaxLv, playerLv);
    const curLv = Math.max(1, toInt(pet.Lv, 1));
    const addLv = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    const nextLv = Math.min(lvMax, curLv + addLv);
    const lvGain = Math.max(0, nextLv - curLv);
    if (lvGain <= 0) return err("Sủng Vật đã đạt cấp tối đa");

    const curBaseExp = toInt(petLvs[String(curLv)]?.baseExpTotal, (curLv - 1) * 500);
    const nextBaseExp = toInt(petLvs[String(nextLv)]?.baseExpTotal, curBaseExp + lvGain * 500);
    const expR = Number(pm.expR ?? 1);
    const expNeed = Math.max(100 * lvGain, Math.ceil(Math.max(0, nextBaseExp - curBaseExp) * expR));
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, `2403,0,${expNeed}`, ctx);
    if (!okSpend) return err(spendErr || "Không đủ Kinh Nghiệm Sủng Vật");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Lv = nextLv;
    pet.Num = 1;
    const perTalLv = Math.max(1, toInt(pm.perTalNumNeedLv, 1));
    const talMax = Math.max(0, toInt(pm.talTreeNumMax, 100));
    const prevEarned = Math.min(talMax, Math.floor(curLv / perTalLv));
    const nextEarned = Math.min(talMax, Math.floor(nextLv / perTalLv));
    const talGain = Math.max(lvGain > 0 && talMax > 0 && perTalLv <= 1 ? lvGain : 0, nextEarned - prevEarned);
    if (talGain > 0) {
      pet.TotalNum = Math.min(Math.max(talMax, toInt(pet.TotalNum, 0) + talGain), toInt(pet.TotalNum, 0) + talGain);
      pet.CanUseTalNum = toInt(pet.CanUseTalNum, 0) + talGain;
    }
    save_feature_state(conn, playerId, "pet", petState);
    const av = mergeAvatarDiff(splitAv, spendAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ ...pet, PetInfo: pet }, av);
  }

  if (method === "petlvupmax") {
    const petId = toStr(arg(data, 0, ""));
    const pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const petModels = getLuaItems("PetModel.lua");
    const petLvs = getLuaItems("PetLvRelation.lua");
    const pm = petModels[String(pet.ModelId)] || {};
    const modelMaxLv = Math.max(40, toInt(pm.lvMax, 100));
    const playerRow = getPlayerRow(conn, playerId);
    const playerLv = Math.max(1, toInt(playerRow?.lv, 1));
    const targetMaxLv = Math.min(modelMaxLv, playerLv);
    const curLv = Math.max(1, toInt(pet.Lv, 1));
    if (curLv >= targetMaxLv) {
      const reason = curLv >= modelMaxLv ? "max" : "player_lv";
      return ok({ ...pet, PetInfo: pet, LevelsGained: 0, OldLv: curLv, Reason: reason }, {});
    }

    const curBaseExp = toInt(petLvs[String(curLv)]?.baseExpTotal, (curLv - 1) * 500);
    const expR = Number(pm.expR ?? 1);
    const calcExpNeed = (lv) => {
      const gain = Math.max(0, lv - curLv);
      if (gain <= 0) return 0;
      const targetBaseExp = toInt(petLvs[String(lv)]?.baseExpTotal, curBaseExp + gain * 500);
      return Math.max(100 * gain, Math.ceil(Math.max(0, targetBaseExp - curBaseExp) * expR));
    };

    let nextLv = curLv;
    if (temp_unlimited_config.is_unlimited()) {
      nextLv = targetMaxLv;
    } else {
      const wallet = load_feature_state(conn, playerId, "v600_wallet", () => ({}));
      const havePetExp = Math.max(0, toInt(wallet.PetEXP, 0));
      let lo = curLv;
      let hi = targetMaxLv;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (calcExpNeed(mid) <= havePetExp) {
          lo = mid;
        } else {
          hi = mid - 1;
        }
      }
      nextLv = lo;
    }

    const lvGain = Math.max(0, nextLv - curLv);
    if (lvGain <= 0) {
      return ok({ ...pet, PetInfo: pet, LevelsGained: 0, OldLv: curLv, Reason: "no_exp" }, {});
    }

    const expNeed = calcExpNeed(nextLv);
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, `2403,0,${expNeed}`, ctx);
    if (!okSpend) return err(spendErr || "Không đủ Kinh Nghiệm Sủng Vật");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Lv = nextLv;
    pet.Num = 1;
    const perTalLv = Math.max(1, toInt(pm.perTalNumNeedLv, 1));
    const talMax = Math.max(0, toInt(pm.talTreeNumMax, 100));
    const prevEarned = Math.min(talMax, Math.floor(curLv / perTalLv));
    const nextEarned = Math.min(talMax, Math.floor(nextLv / perTalLv));
    const talGain = Math.max(lvGain > 0 && talMax > 0 && perTalLv <= 1 ? lvGain : 0, nextEarned - prevEarned);
    if (talGain > 0) {
      pet.TotalNum = Math.min(Math.max(talMax, toInt(pet.TotalNum, 0) + talGain), toInt(pet.TotalNum, 0) + talGain);
      pet.CanUseTalNum = toInt(pet.CanUseTalNum, 0) + talGain;
    }
    save_feature_state(conn, playerId, "pet", petState);
    const av = mergeAvatarDiff(splitAv, spendAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({
      ...pet,
      PetInfo: pet,
      LevelsGained: lvGain,
      OldLv: curLv,
      Reason: nextLv >= targetMaxLv ? "max" : "no_exp",
    }, av);
  }

  if (method === "activetal") {
    const petId = toStr(arg(data, 0, ""));
    const talId = toInt(arg(data, 1, 0), 0);
    const pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet) return err("Không tìm thấy Sủng Vật");
    if (!Array.isArray(pet.TalentInfoList)) pet.TalentInfoList = [];

    const talModels = getLuaItems("PetTalTreeModel.lua");
    const talRow = talModels[String(talId)] || null;
    if (talId <= 0 || !talRow) return err("Thiên Phú Sủng Vật không hợp lệ");
    if (!temp_unlimited_config.is_unlimited() && toInt(pet.CanUseTalNum, 0) <= 0) {
      return err("Không đủ điểm Thiên Phú Sủng Vật");
    }
    let tal = pet.TalentInfoList.find((t) => toInt(t.TalentID, 0) === talId);
    const maxTalNum = toInt(talRow?.totalNum, 99);
    if (tal && maxTalNum > 0 && toInt(tal.TalentNum, 0) >= maxTalNum) {
      return err("Thiên Phú này đã đạt cấp tối đa");
    }
    let fragCount = 0;
    let useStr = String(talRow?.perUseStr || "1605,16050096,50||1112,0,10000");
    if (toInt(talRow?.valueLv, 0) > 3) {
      const petModels = getLuaItems("PetModel.lua");
      const pm = petModels[String(pet.ModelId)];
      if (pm && pm.rebornOutput && String(pm.rebornOutput) !== "0") {
        const parts = String(pm.rebornOutput).split(",");
        const debrisModelId = toInt(parts[1], 0);
        if (debrisModelId > 0) {
          const perExp = String(talRow?.perExp || "");
          const expList = perExp.split("|");
          const curTalNum = tal ? toInt(tal.TalentNum, 0) : 0;
          const idx = Math.min(curTalNum, expList.length - 1);
          const count = toInt(expList[idx], 0);
          if (count > 0) {
            useStr += `||1507,${debrisModelId},${count}`;
            fragCount = count;
          }
        }
      }
    }
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu kích hoạt Thiên Phú");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Num = 1;
    if (tal) {
      tal.TalentNum = toInt(tal.TalentNum, 0) + 1;
    } else if (talId > 0) {
      tal = { TalentID: talId, TalentName: String(talRow?.name || `Talent_${talId}`), TalentNum: 1 };
      pet.TalentInfoList.push(tal);
    }
    if (tal && fragCount > 0) tal.FragSpent = toInt(tal.FragSpent, 0) + fragCount;
    pet.TotalNum = Math.max(toInt(pet.TotalNum, 0), pet.TalentInfoList.reduce((s, t) => s + toInt(t.TalentNum, 0), 0));
    pet.CanUseTalNum = Math.max(0, toInt(pet.CanUseTalNum, 1) - 1);
    pet.Layer = Math.max(toInt(pet.Layer, 0), toInt(talRow?.layer, 0), pet.TalentInfoList.length);
    if (talRow?.ifActive) {
      const extraBuffs = getLuaItems("PetExtraBuffRelation.lua");
      const petBuffs = extraBuffs[String(pet.ModelId)] || {};
      const buffRow = petBuffs[String(talId)] || null;
      if (buffRow?.buffIDs) {
        pet.BuffId = String(buffRow.buffIDs);
      }
    }
    save_feature_state(conn, playerId, "pet", petState);
    const av = mergeAvatarDiff(splitAv, spendAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ PetInfo: pet, ConsumePetList: [] }, av);
  }

  if (method === "resettal") {
    const petId = toStr(arg(data, 0, ""));
    const pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const petModels = getLuaItems("PetModel.lua");
    const rebirthCfg = getLuaItems("PetRebirthRelation.lua");
    const pm = petModels[String(pet.ModelId)] || {};
    const quality = toInt(pm.quality, 10);
    const refunded = Math.min(Number.MAX_SAFE_INTEGER, (pet.TalentInfoList || []).reduce((s, t) => s + toInt(t.TalentNum, 0), 0));
    if (refunded <= 0) return err("Sủng Vật chưa sử dụng điểm Thiên Phú");
    const qMap = rebirthCfg[String(quality)] || {};
    const exactCost = toInt(qMap[String(refunded)]?.useDiamond, -1);
    const diamondCost = exactCost >= 0 ? Math.min(Number.MAX_SAFE_INTEGER, exactCost) : Math.min(2000, Math.max(100, refunded * 150));
    let spendAv = {};
    if (diamondCost > 0) {
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", diamondCost);
      if (!okSpend) return err("Kim Cương không đủ để tẩy Thiên Phú Sủng Vật");
      spendAv = spent || {};
    }
    const splitAv = {};
    const talentsBeforeReset = (pet.TalentInfoList || []).map((t) => ({ ...t }));
    const talModelsForRefund = getLuaItems("PetTalTreeModel.lua");
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Num = 1;
    pet.TalentInfoList = [];
    pet.Layer = 0;
    pet.BuffId = 0;
    pet.CanUseTalNum = Math.min(Number.MAX_SAFE_INTEGER, Math.max(toInt(pet.TotalNum, 0), toInt(pet.CanUseTalNum, 0) + refunded));
    pet.TotalNum = pet.CanUseTalNum;
    save_feature_state(conn, playerId, "pet", petState);
    // Hoàn lại CHÍNH XÁC những gì đã trừ khi kích hoạt: mỗi cấp thiên phú đã trừ đúng perUseStr của nó
    // (cùng chuỗi mặc định với activetal). Không dùng số hoàn cố định.
    const refundTotals = new Map();
    for (const t of (talentsBeforeReset || [])) {
      const levels = Math.max(0, toInt(t.TalentNum, 0));
      if (levels <= 0) continue;
      const row = talModelsForRefund[String(toInt(t.TalentID, 0))] || null;
      const useStr = String(row?.perUseStr || "1605,16050096,50||1112,0,10000");
      for (const part of useStr.split("||")) {
        const [sub, model, count] = part.split(",").map((x) => toInt(x, 0));
        if (!(count > 0) || !(sub > 0)) continue;
        const key = `${sub},${model}`;
        refundTotals.set(key, Math.min(Number.MAX_SAFE_INTEGER, (refundTotals.get(key) || 0) + count * levels));
      }
    }
    // Refund pet talent fragments (ResourceTypeSub 1507) actually paid via FragSpent
    let resetFragSum = 0;
    for (const t of (talentsBeforeReset || [])) {
      resetFragSum += Math.max(0, toInt(t.FragSpent, 0));
    }
    if (resetFragSum > 0 && pm && pm.rebornOutput && String(pm.rebornOutput) !== "0") {
      const parts = String(pm.rebornOutput).split(",");
      const debrisModelId = toInt(parts[1], 0);
      if (debrisModelId > 0) {
        const key = `1507,${debrisModelId}`;
        refundTotals.set(key, Math.min(Number.MAX_SAFE_INTEGER, (refundTotals.get(key) || 0) + resetFragSum));
      }
    }
    const reward = { PlayerAttr: [], Goods: [] };
    for (const [key, total] of refundTotals) {
      const [sub, model] = key.split(",").map((x) => toInt(x, 0));
      if (model > 0) {
        reward.Goods.push({ ResourceTypeSub: sub, GoodsModelId: model, ModelId: model, Num: total, Count: total });
      } else {
        reward.PlayerAttr.push({ ResourceTypeSub: sub, Num: total });
      }
    }
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    recordRefundLedger(conn, playerId, {
      kind: "petTalent", op: "reset", entityId: String(pet.Id), modelId: pet.ModelId,
      before: { points: refunded, talents: talentsBeforeReset.map((t) => ({ id: t.TalentID, lv: t.TalentNum })) },
      charged: { diamond: diamondCost }, refunded: reward,
    });
    mergeAvatarDiff(av, spendAv);
    mergeAvatarDiff(av, splitAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ PetInfo: pet, BaseGetGameResourceList: [reward] }, av);
  }

  if (method === "petcombat") {
    const rawSlotId = toInt(arg(data, 0, 1), 1);
    const petId = toStr(arg(data, 1, ""));
    const validPet = isValidEntityId(petId)
      ? petState.Pets.find((p) => String(p.Id) === petId) || null
      : null;
    if (isValidEntityId(petId) && !validPet) {
      return err("Không tìm thấy Sủng Vật");
    }
    const splitAv = {};
    if (validPet) {
      splitStackForSingleUse(conn, playerId, "Pet", validPet.Id, { stateObj: petState, autoSave: false, avatar: splitAv });
    }
    const affectedSlots = new Set();
    if (rawSlotId === 0) {
      petState.CombatPetId = validPet ? String(validPet.Id) : "";
    } else {
      const slotId = Math.max(1, Math.min(6, rawSlotId));
      affectedSlots.add(slotId);
      if (!validPet) {
        delete petState.SlotPets[String(slotId)];
      } else {
        for (const [k, v] of Object.entries(petState.SlotPets)) {
          if (String(v) === String(validPet.Id)) {
            const oldSid = toInt(k, 0);
            if (oldSid >= 1 && oldSid <= 6) affectedSlots.add(oldSid);
            delete petState.SlotPets[k];
          }
        }
        petState.SlotPets[String(slotId)] = String(validPet.Id);
      }
    }
    save_feature_state(conn, playerId, "pet", petState);
    const slotIds = [...affectedSlots];
    if (slotIds.length === 0) {
      return ok({ SlotInfo: [] }, splitAv);
    }
    if (typeof ctx?.recalc_player_slots === "function") {
      const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, { slotIds });
      return ok({ SlotInfo: slots }, { ...splitAv, SlotInfo: slots, FAP: totalFap });
    }
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId, slotIds) : [];
    return ok({ SlotInfo: slots }, { ...splitAv, SlotInfo: slots });
  }

  if (method === "petformationchange") {
    const rawList = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
    const seen = new Set();
    const out = [];
    for (const x of rawList) {
      const n = toInt(x, 0);
      if (n >= 1 && n <= 6 && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    for (let i = 1; i <= 6; i++) {
      if (!seen.has(i)) out.push(i);
    }
    const str = out.join(",");
    petState.PetFormationInfo = { FormationStr: str };
    save_feature_state(conn, playerId, "pet", petState);
    return ok({ PetFormationInfo: petState.PetFormationInfo }, { PetFormationInfo: petState.PetFormationInfo });
  }

  if (method === "petrefine") {
    const rawIds = parseIdQtyList(arg(data, 0, []));
    const petAvatar = {};
    const cBatch = consumeStackedEntityBatch(conn, playerId, "Pet", rawIds, {
      stateObj: petState,
      autoSave: false,
      avatar: petAvatar,
    });
    const depletedSet = new Set(cBatch.depletedIds);
    const affectedSlots = [];
    for (const [k, v] of Object.entries(petState.SlotPets)) {
      if (depletedSet.has(String(v))) {
        const sid = toInt(k, 0);
        if (sid >= 1 && sid <= 6) affectedSlots.push(sid);
        delete petState.SlotPets[k];
      }
    }
    if (petState.CombatPetId && depletedSet.has(String(petState.CombatPetId))) {
      petState.CombatPetId = "";
    }
    save_feature_state(conn, playerId, "pet", petState);
    const petModels = getLuaItems("PetModel.lua");
    const rewards = [];
    for (const ce of cBatch.consumedEntries) {
      const pm = petModels[String(ce.item?.ModelId)] || {};
      const mult = Math.max(1, toInt(ce.consumed, 1));
      rewards.push(
        rewardOrFallback(
          pm.output,
          {
            PlayerAttr: [
              { ResourceTypeSub: 2404, Num: Math.min(9e15, 200 * mult) },
              { ResourceTypeSub: 2403, Num: Math.min(9e15, 300 * mult) },
            ],
          },
          mult,
        ),
      );
      const skillReward = petSkillBookReward(petSkillBooksOf(ce.item));
      if (skillReward) rewards.push(skillReward);
    }
    const av = rewards.length > 0 ? (grant_reward_list(conn, playerId, rewards, ctx) || {}) : {};
    mergeAvatarDiff(av, petAvatar);
    if (affectedSlots.length > 0) {
      if (typeof ctx?.recalc_player_slots === "function") {
        const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, { slotIds: affectedSlots });
        av.SlotInfo = slots;
        av.FAP = totalFap;
      } else if (typeof ctx?.build_slot_info === "function") {
        av.SlotInfo = ctx.build_slot_info(conn, playerId, affectedSlots);
      }
    }
    return ok({ BaseGetGameResourceList: rewards }, av);
  }

  if (method === "petrebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const targetId = ids[0] || "";
    const pet = petState.Pets.find((p) => String(p.Id) === targetId);
    const petModels = getLuaItems("PetModel.lua");
    const petLvs = getLuaItems("PetLvRelation.lua");
    const rebirthCfg = getLuaItems("PetRebirthRelation.lua");
    let spendAv = {};
    const petDeltaAv = {};
    let grantedRebornDebris = false;
    const affectedSlots = [];
    const rewards = [];
    if (pet) {
      const skillReward = petSkillBookReward(petSkillBooksOf(pet));
      const pm = petModels[String(pet.ModelId)] || {};
      const quality = toInt(pm.quality, 10);
      const oldLv = Math.max(1, toInt(pet.Lv, 1));
      const usedTal = (pet.TalentInfoList || []).reduce((s, t) => s + toInt(t.TalentNum, 0), 0);
      // Thú cấp 1 chưa kích thiên phú không có gì để hoàn: chỉ trả lại mảnh, không tặng vàng/PetEXP (chống farm Rebirth)
      const hasInvestment = oldLv > 1 || usedTal > 0;
      const qMap = rebirthCfg[String(quality)] || {};
      const exactCost = toInt(qMap[String(usedTal)]?.useDiamond, -1);
      const diamondCost = exactCost >= 0 ? exactCost : (oldLv > 1 || usedTal > 0 ? 100 : 0);
      if (diamondCost > 0) {
        const [okSpend, spent] = spend_currency(conn, playerId, "diamond", diamondCost);
        if (!okSpend) return err("Kim Cương không đủ để trùng sinh Sủng Vật");
        spendAv = spent || {};
      }
      const baseExp = toInt(petLvs[String(oldLv)]?.baseExpTotal, Math.max(0, (oldLv - 1) * 500));
      const refundExp = hasInvestment ? Math.max(500, Math.ceil(baseExp * Number(pm.expR ?? 1))) : 0;
      // Hoàn ĐÚNG nguyên liệu đã tiêu khi kích hoạt Thiên Phú (Nội Đan + vàng theo perUseStr);
      // trước đây chỉ hoàn vàng ước lượng nên mất toàn bộ Nội Đan.
      let talentGold = 0;
      const talentGoods = [];
      if (usedTal > 0) {
        for (const part of petTalentRefundString(pet.TalentInfoList, pet.ModelId).split("||")) {
          const [sub, model, count] = part.split(",").map((x) => toInt(x, 0));
          if (!(count > 0)) continue;
          if (sub === 1112) talentGold += count;
          else if (model > 0) talentGoods.push({ ResourceTypeSub: sub, GoodsModelId: model, ModelId: model, Num: count, Count: count });
        }
      }
      const goldRefund = usedTal > 0 && talentGold <= 0 ? usedTal * 25000 : talentGold;
      const goldNum = hasInvestment ? Math.max(20000, goldRefund) : 0;
      const playerAttr = [];
      if (goldNum > 0) playerAttr.push({ ResourceTypeSub: 1112, Num: goldNum });
      if (refundExp > 0) playerAttr.push({ ResourceTypeSub: 2403, Num: refundExp });
      if (playerAttr.length > 0) rewards.push({ PlayerAttr: playerAttr });
      if (talentGoods.length > 0) rewards.push({ Goods: talentGoods });
      if (skillReward) rewards.push(skillReward);
      if (pm.rebornOutput && String(pm.rebornOutput) !== "0") {
        const rbOut = parse_resource_str_to_reward(String(pm.rebornOutput));
        if (Object.keys(rbOut).length > 0) {
          rewards.push(rbOut);
          grantedRebornDebris = true;
        }
      }
      if (grantedRebornDebris) {
        const cRes = consumeStackedEntity(conn, playerId, "Pet", pet.Id, 1, {
          stateObj: petState,
          autoSave: false,
          avatar: petDeltaAv,
        });
        if (cRes.depleted) {
          for (const [k, v] of Object.entries(petState.SlotPets)) {
            if (String(v) === String(pet.Id)) {
              const sid = toInt(k, 0);
              if (sid >= 1 && sid <= 6) affectedSlots.push(sid);
              delete petState.SlotPets[k];
            }
          }
          if (String(petState.CombatPetId || "") === String(pet.Id)) petState.CombatPetId = "";
        }
      } else {
        splitStackForSingleUse(conn, playerId, "Pet", pet.Id, {
          stateObj: petState,
          autoSave: false,
          avatar: petDeltaAv,
          emitTarget: false,
        });
        pet.Lv = 1;
        pet.Layer = 0;
        pet.CanUseTalNum = 0;
        pet.TotalNum = 0;
        pet.BuffId = 0;
        pet.TalentInfoList = [];
        pet.SkillSlots = [];
        pet.Num = 1;
        mergeAvatarEntity(petDeltaAv, "ModPet", pet, "Id");
        for (const [k, v] of Object.entries(petState.SlotPets)) {
          if (String(v) === String(pet.Id)) {
            const sid = toInt(k, 0);
            if (sid >= 1 && sid <= 6) affectedSlots.push(sid);
          }
        }
      }
      save_feature_state(conn, playerId, "pet", petState);
    } else {
      return err("Không tìm thấy Sủng Vật để trùng sinh");
    }
    const av = grant_reward_list(conn, playerId, rewards, ctx) || {};
    mergeAvatarDiff(av, spendAv);
    mergeAvatarDiff(av, petDeltaAv);
    if (affectedSlots.length > 0) {
      if (typeof ctx?.recalc_player_slots === "function") {
        const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId, { slotIds: affectedSlots });
        av.SlotInfo = slots;
        av.FAP = totalFap;
      } else if (typeof ctx?.build_slot_info === "function") {
        av.SlotInfo = ctx.build_slot_info(conn, playerId, affectedSlots);
      }
    }
    return ok({ PetInfo: pet || null, BaseGetGameResourceList: rewards }, av);
  }

  if (method === "learnskill") {
    if (!isPetSkillOpen()) return err("Kỹ năng Sủng Vật chưa mở");
    const petId = toStr(arg(data, 0, ""));
    const pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const slotCount = petSkillSlotCount(pet.ModelId);
    if (slotCount <= 0) return err("Sủng Vật này không có ô kỹ năng");
    const rawSlot = arg(data, 1, 0);
    const slotIndex = (typeof rawSlot === "number" || typeof rawSlot === "string") ? Number(rawSlot) : 0;
    if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > slotCount) {
      return err("Ô kỹ năng không hợp lệ");
    }
    const newSkill = petSkillByBook(toInt(arg(data, 2, 0), 0));
    if (!newSkill) return err("Sách kỹ năng không hợp lệ");
    const slots = petSkillSlots(pet);
    const cur = toInt(slots[slotIndex - 1], 0);
    const expectedSkillId = toInt(arg(data, 3, 0), 0);
    if (cur !== expectedSkillId) return err("Kỹ năng đã thay đổi, hãy xem lại");
    if (cur === newSkill.skillId) return err("Sủng Vật đã học kỹ năng này");
    for (let i = 0; i < slots.length; i++) {
      if (i === slotIndex - 1 || !(slots[i] > 0)) continue;
      const row = petSkillRow(slots[i]);
      if (row && row.typeId === newSkill.typeId) {
        return err("Sủng Vật đã có kỹ năng cùng loại ở ô khác");
      }
    }
    const [okSpend, spendAv] = spend_goods(conn, playerId, newSkill.bookId, 1, ctx);
    if (!okSpend) return err("Không đủ sách kỹ năng");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Num = 1;
    slots[slotIndex - 1] = newSkill.skillId;
    pet.SkillSlots = slots;
    save_feature_state(conn, playerId, "pet", petState);

    let grantAv = {};
    if (cur > 0) {
      const oldRow = petSkillRow(cur);
      if (oldRow && oldRow.bookId > 0) {
        const reward = petSkillBookReward({ [oldRow.bookId]: 1 });
        if (reward) grantAv = grant_reward_list(conn, playerId, [reward], ctx) || {};
      }
    }
    const av = mergeAvatarDiff(splitAv, spendAv);
    mergeAvatarDiff(av, grantAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ PetInfo: pet }, av);
  }

  if (method === "forgetskill") {
    if (!isPetSkillOpen()) return err("Kỹ năng Sủng Vật chưa mở");
    const petId = toStr(arg(data, 0, ""));
    const pet = petState.Pets.find((p) => String(p.Id) === petId);
    if (!pet) return err("Không tìm thấy Sủng Vật");
    const slotCount = petSkillSlotCount(pet.ModelId);
    if (slotCount <= 0) return err("Sủng Vật này không có ô kỹ năng");
    const rawSlot = arg(data, 1, 0);
    const slotIndex = (typeof rawSlot === "number" || typeof rawSlot === "string") ? Number(rawSlot) : 0;
    if (!Number.isInteger(slotIndex) || slotIndex < 1 || slotIndex > slotCount) {
      return err("Ô kỹ năng không hợp lệ");
    }
    const slots = petSkillSlots(pet);
    const cur = toInt(slots[slotIndex - 1], 0);
    if (cur === 0) return err("Ô này chưa có kỹ năng");
    const expectedSkillId = toInt(arg(data, 2, 0), 0);
    if (cur !== expectedSkillId) return err("Kỹ năng đã thay đổi, hãy xem lại");

    const splitAv = {};
    splitStackForSingleUse(conn, playerId, "Pet", pet.Id, { stateObj: petState, autoSave: false, avatar: splitAv, emitTarget: false });
    pet.Num = 1;
    slots[slotIndex - 1] = 0;
    pet.SkillSlots = slots;
    save_feature_state(conn, playerId, "pet", petState);

    let grantAv = {};
    const oldRow = petSkillRow(cur);
    if (oldRow && oldRow.bookId > 0) {
      const reward = petSkillBookReward({ [oldRow.bookId]: 1 });
      if (reward) grantAv = grant_reward_list(conn, playerId, [reward], ctx) || {};
    }
    const av = mergeAvatarDiff(splitAv, grantAv);
    mergeAvatarEntity(av, "ModPet", pet, "Id");
    applySlotRecalcForPet(ctx, conn, playerId, av, petState, pet.Id);
    return ok({ PetInfo: pet }, av);
  }

  return null;
}

const PET_SHOP_BOOKS = [{ Lv: 2, Price: 350 }, { Lv: 3, Price: 700 }];

// Hash FNV-1a 32-bit tạo seed chọn sách
function petShopSeed(text) {
  let hash = 0x811c9dc5;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// Gắn vật phẩm sách kỹ năng sủng vật vào cửa hàng
function attachPetShopBooks(state, playerId, now) {
  const list = (Array.isArray(state.PetShopGoodsList) ? state.PetShopGoodsList : []).filter(
    (g) => toInt(g?.ResourceTypeSub, 0) !== 1614
  );
  if (!isPetSkillOpen(now)) {
    state.PetShopGoodsList = list;
    return;
  }
  const day = Math.floor((now + 25200) / 86400);
  if (toInt(state.BookSold?.Day, 0) !== day) state.BookSold = { Day: day };
  const offers = [];
  for (const row of PET_SHOP_BOOKS) {
    const soldId = toInt(state.BookSold[row.Lv], 0);
    const bookId = soldId || petSkillPickBook(row.Lv, petShopSeed(`${playerId}|${day}|${toInt(state.Revision, 0)}|${row.Lv}`));
    if (!bookId) continue;
    offers.push({
      Id: bookId,
      GoodsModelId: bookId,
      ModelId: bookId,
      ResourceTypeSub: 1614,
      Num: 1,
      Count: 1,
      OutResourceStr: `1614,${bookId},1`,
      UseResourceStr: `2404,0,${row.Price}`,
      BuyResourceTypeSub: 2404,
      SellTypeId: 2404,
      BuyNum: row.Price,
      CurrPrice: row.Price,
      IfCanBuy: 1,
      IsSell: soldId ? 1 : 0,
      BuyCount: soldId ? 1 : 0,
    });
  }
  state.PetShopGoodsList = [...offers, ...list];
}

function handlePetShop(conn, playerId, method, data, ctx) {
  const now = nowTs();
  const petCfg = getLuaSingleCfg("PetConfig.lua");
  const freeRefreshCD = Math.max(1, toInt(petCfg.freeRefreshCD, 7200));
  const freeRefreshMax = Math.max(0, toInt(petCfg.freeRefreshMax, 5));
  const refreshDay = Math.floor((now + 25200) / 86400);
  const state = load_feature_state(conn, playerId, "v600_pet_shop", () => ({
    FreeCount: freeRefreshMax,
    RefreshCount: 0,
    RefreshDay: refreshDay,
    MaxRefreshCount: 20,
    LastFreshDate: now + freeRefreshCD,
    Revision: 0,
    PetShopGoodsList: buildPetShopList(0),
  }));
  const refreshDayChanged = state.RefreshDay !== refreshDay;
  if (refreshDayChanged) {
    state.RefreshDay = refreshDay;
    state.RefreshCount = 0;
  }
  state.SurplusRefreshNum = Math.max(0, toInt(state.MaxRefreshCount, 20) - toInt(state.RefreshCount, 0));

  if (temp_unlimited_config.is_unlimited()) {
    state.FreeCount = Math.max(99, toInt(state.FreeCount, 99));
  }
  const lastFreshDate = toInt(state.LastFreshDate, 0);
  if (lastFreshDate <= now) {
    const elapsedCycles = lastFreshDate > 0 ? Math.floor((now - lastFreshDate) / freeRefreshCD) + 1 : 0;
    const freeCount = toInt(state.FreeCount, freeRefreshMax);
    state.FreeCount = Math.max(freeCount, Math.min(freeRefreshMax, freeCount + elapsedCycles));
    state.Revision = toInt(state.Revision, 0) + 1;
    state.PetShopGoodsList = buildPetShopList(state.Revision);
    state.LastFreshDate = elapsedCycles > 0 ? lastFreshDate + elapsedCycles * freeRefreshCD : now + freeRefreshCD;
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    if (method === "petshopbuygoods") {
      return err("Cửa Hàng Sủng Vật đã làm mới, vui lòng tải lại danh sách!");
    }
  } else {
    if (refreshDayChanged) {
      save_feature_state(conn, playerId, "v600_pet_shop", state);
    }
    if (
      !Array.isArray(state.PetShopGoodsList) ||
      state.PetShopGoodsList.length === 0 ||
      !state.PetShopGoodsList[0]?.OutResourceStr ||
      state.PetShopGoodsList.some((g) => toInt(g.SellTypeId, 0) === 1123) ||
      !state.PetShopGoodsList.some((g) => toInt(g.GoodsModelId, 0) === 16050096)
    ) {
      state.PetShopGoodsList = buildPetShopList(toInt(state.Revision, 0));
    }
  }

  attachPetShopBooks(state, playerId, now);

  if (method === "getinfo") {
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    return ok(state);
  }

  if (method === "refreshtgoodslist") {
    const rawPayType = arg(data, 0, 1);
    if (![1, 2, 3, "1", "2", "3"].includes(rawPayType)) return err("Kiểu làm mới không hợp lệ");
    const payType = Number(rawPayType);
    if (payType === 3 && !temp_unlimited_config.is_unlimited() && state.SurplusRefreshNum <= 0) {
      return err("Đã hết lượt làm mới bằng Kim Cương hôm nay, hãy dùng Lệnh Làm Mới");
    }
    const refreshRes = String(petCfg.refreshUseResource || "1605,16050010,1");
    const refreshDiamond = Math.max(1, toInt(petCfg.refreshUseDiamond, 20));
    let av = {};
    if (payType === 1) {
      if (state.FreeCount > 0) {
        state.FreeCount -= 1;
      } else {
        const [okSpend, spentAv, spendErr] = spend_resource_str(conn, playerId, refreshRes, ctx);
        if (!okSpend) return err(spendErr || "Đã hết lượt làm mới miễn phí");
        av = spentAv;
      }
    } else if (payType === 2) {
      const [okSpend, spentAv, spendErr] = spend_resource_str(conn, playerId, refreshRes, ctx);
      if (!okSpend) return err(spendErr || "Không đủ Lệnh Làm Mới");
      av = spentAv;
    } else if (payType === 3) {
      const [okSpend, spentAv] = spend_currency(conn, playerId, "diamond", refreshDiamond);
      if (!okSpend) return err("Kim Cương không đủ", spentAv);
      av = spentAv;
    }
    state.Revision = toInt(state.Revision, 0) + 1;
    state.RefreshCount = toInt(state.RefreshCount, 0) + 1;
    state.SurplusRefreshNum = Math.max(0, toInt(state.MaxRefreshCount, 20) - toInt(state.RefreshCount, 0));
    state.LastFreshDate = now + toInt(petCfg.freeRefreshCD, 7200);
    state.PetShopGoodsList = buildPetShopList(state.Revision);
    attachPetShopBooks(state, playerId, now);
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    return ok(state, av);
  }

  if (method === "petshopbuygoods") {
    const goodsId = toInt(arg(data, 0, 1), 1);
    const item = (state.PetShopGoodsList || []).find((g) => toInt(g.Id, 0) === goodsId);
    if (!item) return err("Không tìm thấy vật phẩm trong Cửa Hàng Sủng Vật");
    if (toInt(item.IsSell, 0) === 1) return err("Vật phẩm đã bán");

    const sellType = toInt(item.SellTypeId ?? item.BuyResourceTypeSub, 2404);
    const price = Math.max(0, toInt(item.BuyNum ?? item.CurrPrice, 0));
    let spendAv = {};
    if (price > 0) {
      if (sellType === 1111) {
        const [okSpend, spent] = spend_currency(conn, playerId, "diamond", price);
        if (!okSpend) return err("Không đủ Kim Cương", spent);
        spendAv = spent || {};
      } else if (sellType === 2404 || sellType === 1123) {
        const [okSpend, spent] = spend_wallet(conn, playerId, "PetCoin", price);
        if (!okSpend) return err("Không đủ Xu Sủng Vật");
        spendAv = spent || {};
      }
    }

    item.IsSell = 1;
    if (toInt(item.ResourceTypeSub, 0) === 1614) {
      const bk = petSkillByBook(item.GoodsModelId);
      if (bk?.lv) {
        if (!state.BookSold) state.BookSold = {};
        state.BookSold[bk.lv] = toInt(item.GoodsModelId, 0);
      }
    }
    item.BuyCount = toInt(item.BuyCount, 0) + 1;
    const reward = {
      Goods: [{
        ResourceTypeSub: toInt(item.ResourceTypeSub, RESOURCETYPE_SUB.ePetDebris),
        GoodsModelId: toInt(item.GoodsModelId, 15070601),
        ModelId: toInt(item.GoodsModelId, 15070601),
        Num: toInt(item.Num, 5),
        Count: toInt(item.Num, 5),
      }],
    };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, spendAv);
    save_feature_state(conn, playerId, "v600_pet_shop", state);
    return ok({ BaseGetGameResourceList: [reward], PetShopGoodsList: state.PetShopGoodsList }, av);
  }
  return null;
}

function makeTeamHuntMember(conn, playerId, order = 1, isLeader = 1) {
  const p = getPlayerRow(conn, playerId);
  return {
    PlayerId: playerId,
    Name: String(p.player_name || "Chiến Binh"),
    Lv: toInt(p.lv, 50),
    FAP: toInt(p.fap, 50000),
    HeadImageId: toInt(p.head_image_id, 12010001),
    FashionModelId: toInt(p.fashion_model_id, 0),
    FightOrder: order,
    IsLeader: isLeader,
  };
}


// ============================================================================
// 2. ZHENJUE (YÊU HỒN) EXPANSION
// ============================================================================

function zhenjueModel(modelId) {
  const models = getLuaItems("ZhenjueModel.lua");
  return Array.isArray(models)
    ? Object.values(models).find((row) => String(row?.ID) === String(modelId))
    : models[modelId];
}

function zhenjueRefineSpec(modelId) {
  const model = zhenjueModel(modelId);
  const parsePairs = (value) => String(value || "").split(",").filter(Boolean).map((pair) => pair.split("|"));
  const perUpByAttr = Object.fromEntries(parsePairs(model?.perUpUnitAttrStr));
  return parsePairs(model?.upUnitAttrStr).map(([attr, upUnit]) => ({
    attr,
    upUnit: toInt(upUnit, 0),
    perUp: toInt(perUpByAttr[attr], 0),
  }));
}

function zhenjueMaxK(conn, playerId) {
  const player = conn.execute("SELECT lv FROM players WHERE player_id = ?", [playerId]).fetchone();
  const level = toInt(player?.lv, 1);
  let bestLevel = -Infinity;
  let maxK = 0;
  for (const row of Object.values(getLuaItems("ZhenjueUpmaxLvRelation.lua"))) {
    const rowLevel = toInt(row?.playerLv, -Infinity);
    if (rowLevel > bestLevel && rowLevel <= level) {
      bestLevel = rowLevel;
      maxK = toInt(row.upAttrR, 0);
    }
  }
  return maxK;
}

function loadZhenjueState(conn, playerId) {
  const st = load_feature_state(conn, playerId, "v600_zhenjue", () => ({ Items: [], SlotZhenjue: {} }));
  if (!Array.isArray(st.Items)) st.Items = [];
  st.Items = st.Items.map((z) => {
    let upAttrData = z?.UpAttrData && typeof z.UpAttrData === "object" ? z.UpAttrData : {};
    if (Object.keys(upAttrData).length === 0) {
      upAttrData = Object.fromEntries(zhenjueRefineSpec(z?.ModelId).map(({ attr }) => [attr, 0]));
    }
    return {
      ...z,
      Step: toInt(z?.Step, 0),
      UpAttrRecord: toInt(z?.UpAttrRecord, 0),
      UpAttrData: upAttrData,
      UpAttrDataTemp: z?.UpAttrDataTemp && typeof z.UpAttrDataTemp === "object" ? z.UpAttrDataTemp : {},
      Num: normStackNum(z?.Num, 1),
    };
  });
  if (!st.SlotZhenjue || typeof st.SlotZhenjue !== "object") st.SlotZhenjue = {};
  return st;
}

// Tính toán tài nguyên đã đầu tư vào Yêu Hồn (đột phá + tẩy luyện)
export function zhenjueInvestment(z) {
  function parseRes(resStr, mult, goodsMap, addGold) {
    if (!resStr || typeof resStr !== "string") return;
    for (const part of resStr.split("||")) {
      const segs = part.trim().split(",");
      if (segs.length < 3) continue;
      const type = toInt(segs[0], 0);
      const mId = toInt(segs[1], 0);
      const num = Math.max(0, toInt(segs[2], 0)) * mult;
      if (num <= 0) continue;
      if (type === 1112) {
        addGold(num);
      } else if (type === 1605 && mId > 0) {
        goodsMap.set(mId, (goodsMap.get(mId) || 0) + num);
      }
    }
  }

  let dupes = 0;
  let gold = 0;
  const goods = new Map();

  // Tiêu hao đột phá (100%)
  const stepMap = (getLuaItems("ZhenjueStepRelation.lua") || {})[String(z?.ModelId)];
  const stepCount = toInt(z?.Step, 0);
  for (let s = 1; s <= stepCount; s++) {
    const row = stepMap?.[String(s)];
    if (row) {
      dupes += Math.max(0, toInt(row.num, 0));
      parseRes(row.consume, 1, goods, (g) => { gold += g; });
    }
  }

  // Tiêu hao tẩy luyện theo số lần UpAttrRecord
  const record = toInt(z?.UpAttrRecord, 0);
  if (record > 0) {
    const washRows = Object.values(getLuaItems("ZhenjueUpattruse1Relation.lua") || {});
    const washMap = new Map();
    for (const r of washRows) {
      if (r && r.upAttr1Nums !== undefined) {
        washMap.set(toInt(r.upAttr1Nums, 0), r);
      }
    }
    const maxWash = washRows.length;
    let washGold = 0;
    const washGoods = new Map();
    const countToSum = Math.min(record, maxWash);
    for (let i = 1; i <= countToSum; i++) {
      const r = washMap.get(i);
      if (r?.upAttrUse1) {
        parseRes(r.upAttrUse1, 1, washGoods, (g) => { washGold += g; });
      }
    }
    if (record > maxWash && maxWash > 0) {
      const lastRow = washMap.get(maxWash);
      if (lastRow?.upAttrUse1) {
        parseRes(lastRow.upAttrUse1, record - maxWash, washGoods, (g) => { washGold += g; });
      }
    }

    // Tỷ lệ hoàn trả tẩy luyện
    const zjModel = (getLuaItems("ZhenjueModel.lua") || {})[String(z?.ModelId)];
    const colorLv = Math.min(6, toInt(zjModel?.colorLV, 5));
    const rbTbl = getLuaItems("ZhenjueRebirthRelation.lua") || {};
    const returnRatio = toInt(rbTbl[String(colorLv)]?.returnRatio, 8000);

    gold += Math.floor((washGold * returnRatio) / 10000);
    for (const [mId, num] of washGoods.entries()) {
      const scaled = Math.floor((num * returnRatio) / 10000);
      if (scaled > 0) {
        goods.set(mId, (goods.get(mId) || 0) + scaled);
      }
    }
  }

  return { dupes, goods, gold };
}

// Gom phần thưởng hoàn trả thành PlayerAttr và Goods
function zhenjueRefundReward(gold, goodsMap) {
  const reward = {};
  if (gold > 0) {
    reward.PlayerAttr = [{ ResourceTypeSub: 1112, ModelId: 0, Num: gold, Count: gold }];
  }
  const goodsList = [];
  if (goodsMap) {
    for (const [mId, num] of goodsMap.entries()) {
      if (num > 0) {
        goodsList.push({
          ResourceTypeSub: 1605,
          GoodsModelId: Number(mId),
          ModelId: Number(mId),
          Num: num,
          Count: num,
        });
      }
    }
  }
  if (goodsList.length > 0) {
    reward.Goods = goodsList;
  }
  return reward;
}

function handleZhenjue(conn, playerId, module, method, data, ctx) {
  const st = loadZhenjueState(conn, playerId);

  if (module === "zhenjue" && method === "testadd") {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") {
      return err("Tính năng không được phép trên máy chủ chính thức");
    }
    const modelId = toInt(arg(data, 0, 18010101), 18010101);
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let created = null;
    const createdList = [];
    const refineSpec = zhenjueRefineSpec(modelId);
    for (let i = 0; i < count; i++) {
      created = { Id: nextNumericEntityId("7"), ModelId: modelId, Step: 0, UpAttrRecord: 0, UpAttrData: Object.fromEntries(refineSpec.map(({ attr }) => [attr, 0])), TempUpAttrData: {} };
      st.Items.push(created);
      createdList.push(created);
    }
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    return ok({ ZhenjueInfo: created, Items: createdList }, { ZhenjueInfo: createdList });
  }

  if (module === "zhenjue" && method === "stepup") {
    const entityId = toStr(arg(data, 1, ""));
    const consumeIds = parseIdList(arg(data, 2, []));
    const itemsById = new Map();
    for (const z of st.Items) {
      if (z && z.Id !== undefined && z.Id !== null) {
        itemsById.set(String(z.Id), z);
      }
    }
    const target = entityId ? itemsById.get(entityId) : null;
    if (!target) {
      return err("Không tìm thấy Yêu Hồn để đột phá");
    }
    const nextStep = toInt(target.Step, 0) + 1;
    const stepTbl = getLuaItems("ZhenjueStepRelation.lua");
    const modelStepMap = stepTbl[String(target.ModelId)] || null;
    const stepRow = modelStepMap?.[String(nextStep)] || null;
    if (modelStepMap && !stepRow) {
      return err("Yêu Hồn đã đạt cấp đột phá tối đa");
    }
    const needDupes = Math.max(0, toInt(stepRow?.num, 0));

    const equippedZjIds = new Set();
    if (st.SlotZhenjue && typeof st.SlotZhenjue === "object") {
      for (const arr of Object.values(st.SlotZhenjue)) {
        if (!Array.isArray(arr)) continue;
        for (const zid of arr) {
          if (isValidEntityId(zid)) equippedZjIds.add(String(zid));
        }
      }
    }

    const targetIdStr = String(target.Id);
    const targetModelId = toInt(target.ModelId, 0);
    const consumeQtyById = new Map();
    let totalValidUnits = 0;
    for (const cid of consumeIds) {
      if (totalValidUnits >= needDupes) break;
      if (!cid || cid === targetIdStr || equippedZjIds.has(cid)) continue;
      const mat = itemsById.get(cid);
      if (!mat || toInt(mat.ModelId, 0) !== targetModelId) continue;
      const avail = normStackNum(mat.Num, 1) - (consumeQtyById.get(cid) || 0);
      if (avail <= 0) continue;
      const take = Math.min(avail, needDupes - totalValidUnits);
      consumeQtyById.set(cid, (consumeQtyById.get(cid) || 0) + take);
      totalValidUnits += take;
    }

    if (!temp_unlimited_config.is_unlimited() && needDupes > 0 && totalValidUnits < needDupes) {
      return err(`Cần ${needDupes} Yêu Hồn cùng loại để đột phá`);
    }
    const consumeStr = stepRow ? String(stepRow.consume || "") : "1112,0,50000";
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, consumeStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu đột phá Yêu Hồn");

    const zjAvatar = {};
    if (consumeQtyById.size > 0) {
      consumeStackedEntityBatch(conn, playerId, "Zhenjue", consumeQtyById, { stateObj: st, autoSave: false, avatar: zjAvatar });
    }
    splitStackForSingleUse(conn, playerId, "Zhenjue", targetIdStr, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
    target.Step = nextStep;
    target.UpAttrRecord = toInt(target.UpAttrRecord, 0);
    target.Num = 1;
    mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ ...zjAvatar, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(target, av);
  }

  if (module === "zhenjue" && method === "zhenjuerebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const target = st.Items.find((z) => String(z.Id) === ids[0]);
    if (!target) return err("Không tìm thấy Yêu Hồn để trùng sinh");
    // Tính tài nguyên hoàn trả trước khi trừ kim cương
    const inv = zhenjueInvestment(target);
    if (inv.dupes === 0 && inv.goods.size === 0 && inv.gold === 0) {
      return err("Yêu Hồn chưa đột phá hoặc tẩy luyện, không có gì để hoàn trả");
    }
    let spendAv = {};
    const zjAvatar = {};
    const zjModels = getLuaItems("ZhenjueModel.lua");
    const rbTbl = getLuaItems("ZhenjueRebirthRelation.lua");
    const colorLv = toInt(zjModels[String(target.ModelId)]?.colorLV, 5);
    const useDiamond = Math.max(0, toInt(rbTbl[String(colorLv)]?.useDiamond, 0));
    if (useDiamond > 0) {
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", useDiamond);
      if (!okSpend) return err("Kim Cương không đủ để trùng sinh Yêu Hồn");
      spendAv = spent || {};
    }
    splitStackForSingleUse(conn, playerId, "Zhenjue", target.Id, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
    target.Step = 0;
    target.UpAttrRecord = 0;
    target.UpAttrData = {};
    target.TempUpAttrData = {};
    target.UpAttrDataTemp = {};
    const equipped = Object.values(st.SlotZhenjue || {}).some((arr) => Array.isArray(arr) && arr.some((zid) => String(zid) === String(target.Id)));
    if (!equipped) {
      target.Num = 1 + inv.dupes;
    } else {
      target.Num = 1;
      if (inv.dupes > 0) {
        const newItem = {
          Id: nextNumericEntityId("7"),
          ModelId: target.ModelId,
          Step: 0,
          UpAttrRecord: 0,
          UpAttrData: Object.fromEntries(zhenjueRefineSpec(target.ModelId).map(({ attr }) => [attr, 0])),
          UpAttrDataTemp: {},
          Num: inv.dupes,
        };
        st.Items.push(newItem);
        mergeAvatarEntity(zjAvatar, "ZhenjueInfo", newItem, "Id");
      }
    }
    mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const grantReward = zhenjueRefundReward(inv.gold, inv.goods);
    const av = grant_reward_list(conn, playerId, [grantReward], ctx) || {};
    const displayReward = { ...grantReward };
    if (inv.dupes > 0) {
      displayReward.Zhenjue = [
        {
          ResourceTypeSub: 1801,
          ZhenjueModelId: target.ModelId,
          ModelId: target.ModelId,
          Num: inv.dupes,
          Count: inv.dupes,
        },
      ];
    }
    mergeAvatarDiff(av, spendAv);
    mergeAvatarDiff(av, zjAvatar);
    if (typeof ctx.recalc_player_slots === "function") {
      const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId);
      av.SlotInfo = slots;
      av.FAP = totalFap;
    }
    return ok({ ZhenjueInfo: target, BaseGetGameResourceList: [displayReward] }, av);
  }

  if (module === "zhenjue" && method === "zhenjuerefine") {
    const rawIds = parseIdQtyList(arg(data, 0, []));
    const equippedZjIds = new Set();
    for (const arr of Object.values(st.SlotZhenjue || {})) {
      if (Array.isArray(arr)) {
        for (const zid of arr) if (isValidEntityId(zid)) equippedZjIds.add(String(zid));
      }
    }
    // Snapshot thông tin Yêu Hồn trước khi tiêu hao
    const itemSnapshot = new Map();
    for (const it of (st.Items || [])) {
      if (it && it.Id != null) {
        itemSnapshot.set(String(it.Id), {
          ModelId: it.ModelId,
          Step: it.Step,
          UpAttrRecord: it.UpAttrRecord,
        });
      }
    }
    const zjAvatar = {};
    const cBatch = consumeStackedEntityBatch(
      conn,
      playerId,
      "Zhenjue",
      rawIds.filter((entry) => !equippedZjIds.has(String(typeof entry === "object" && entry ? entry.Id : entry))),
      { stateObj: st, autoSave: false, avatar: zjAvatar },
    );
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const cnt = cBatch.totalConsumed;
    if (cnt <= 0) return err("Không có Yêu Hồn hợp lệ để phân giải");

    const zjModels = getLuaItems("ZhenjueModel.lua") || {};
    let totalGold = 0;
    const totalGoods = new Map();

    for (const entry of (cBatch.consumedEntries || [])) {
      const snap = itemSnapshot.get(String(entry.id !== undefined ? entry.id : entry.Id));
      if (!snap) continue;
      const consumed = Math.max(0, toInt(entry.consumed !== undefined ? entry.consumed : entry.Num, 0));
      if (consumed <= 0) continue;
      const inv = zhenjueInvestment(snap);
      const units = consumed * (1 + inv.dupes);
      const model = zjModels[String(snap.ModelId)] || {};
      if (model.outputResource) {
        for (const itemStr of String(model.outputResource).split("||")) {
          const parts = itemStr.trim().split(",");
          if (parts.length >= 3 && toInt(parts[0], 0) === 1605) {
            const mId = toInt(parts[1], 0);
            const num = Math.max(0, toInt(parts[2], 0));
            if (mId > 0 && num > 0) {
              totalGoods.set(mId, Math.min(9e15, (totalGoods.get(mId) || 0) + num * units));
            }
          }
        }
      }
      for (const [mId, num] of inv.goods.entries()) {
        totalGoods.set(mId, Math.min(9e15, (totalGoods.get(mId) || 0) + num * consumed));
      }
      totalGold = Math.min(9e15, totalGold + (10000 + inv.gold) * consumed);
    }

    const reward = zhenjueRefundReward(totalGold, totalGoods);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, zjAvatar);
    return ok({ BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "zhenjueextra") {
    const entityId = toStr(arg(data, 0, ""));
    let target = st.Items.find((z) => String(z.Id) === entityId);
    if (!target) {
      return err("Không tìm thấy Yêu Hồn");
    }
    const refineSpec = method === "extra" || method === "save" ? zhenjueRefineSpec(target.ModelId) : [];
    if (method === "extra" && refineSpec.length === 0) {
      return err("Yêu Hồn này không thể tẩy luyện");
    }
    if (!target.UpAttrData || typeof target.UpAttrData !== "object") target.UpAttrData = {};
    if (!target.TempUpAttrData || typeof target.TempUpAttrData !== "object") target.TempUpAttrData = {};

    if (method === "getextrainfo") {
      return ok({ Zhenjue: withZhenjueRefineDefaults(target), ExtraCount: 0, ExtraNum: toInt(target.UpAttrRecord, 0) });
    }
    if (method === "extra") {
      const washType = Math.max(1, Math.min(3, toInt(arg(data, 1, 1), 1)));
      const times = Math.max(1, Math.min(20, toInt(arg(data, 2, 1), 1)));
      const zjCfg = getLuaSingleCfg("ZhenjueConfig.lua");
      let costStr =
        washType === 3
          ? String(zjCfg.upAttrUse3 || "1605,16050094,1")
          : washType === 2
            ? String(zjCfg.upAttrUse2 || "1605,16050034,1||1111,0,5")
            : String(zjCfg.upAttrUse1 || "1605,16050034,1||1112,0,3000");
      if (washType === 1) {
        const rows = Object.values(getLuaItems("ZhenjueUpattruse1Relation.lua"));
        const rowCount = rows.length;
        const upAttrRecord = toInt(target.UpAttrRecord, 0);
        const costs = [];
        for (let i = 1; i <= times; i++) {
          const row = rows.find((row) => toInt(row?.upAttr1Nums, -1) === Math.min(upAttrRecord + i, rowCount));
          costs.push(row?.upAttrUse1 || costStr);
        }
        costStr = costs.join("||");
      }
      const [okSpend, spendAv, spendErr] = washType === 1
        ? spend_resource_str(conn, playerId, costStr, ctx)
        : spend_resource_str(conn, playerId, costStr, ctx, times);
      if (!okSpend) return err(spendErr || "Không đủ nguyên liệu tẩy luyện Yêu Hồn");

      const zjAvatar = {};
      splitStackForSingleUse(conn, playerId, "Zhenjue", target.Id, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
      target.Num = 1;
      if (washType === 1) target.UpAttrRecord = toInt(target.UpAttrRecord, 0) + times;
      const maxK = zhenjueMaxK(conn, playerId);
      const oddsClass = toInt(zhenjueModel(target.ModelId)?.upOddsClass, 0);
      const oddsRows = Object.values(getLuaItems("ZhenjueUpoddsRelation.lua"))
        .filter((row) => toInt(row?.upOddsClass, -1) === oddsClass);
      target.TempUpAttrData = {};
      for (const { attr, upUnit, perUp } of refineSpec) {
        const max = upUnit * maxK;
        const orig = toInt(target.UpAttrData[attr], 0);
        let cur = orig;
        for (let i = 0; i < times; i++) {
          const ratio = max > 0 ? Math.floor(Math.min(1, Math.max(0, cur / max)) * 10000) : 0;
          const roll = Math.floor(Math.random() * 10000) + 1;
          const row = oddsRows.find((row) =>
            row.curAttrRatioMin <= ratio && ratio <= row.curAttrRatioMax &&
            row.oddsValMin <= roll && roll <= row.oddsValMax);
          let delta = 0;
          if (row) {
            const minRatioDelta = toInt(row.upAttrRatioMin, 0);
            const maxRatioDelta = toInt(row.upAttrRatioMax, 0);
            const ratioDelta = minRatioDelta + Math.floor(Math.random() * (maxRatioDelta - minRatioDelta + 1));
            delta = Math.round(perUp * ratioDelta / 10000);
          }
          cur = Math.min(max, Math.max(0, cur + delta));
        }
        target.TempUpAttrData[attr] = cur - orig;
      }
      mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
      save_feature_state(conn, playerId, "v600_zhenjue", st);
      return ok({ Zhenjue: withZhenjueRefineDefaults(target), ExtraCount: 0, ExtraNum: toInt(target.UpAttrRecord, 0) }, mergeAvatarDiff(zjAvatar, spendAv));
    }
    if (method === "save") {
      const zjAvatar = {};
      if (Object.keys(target.TempUpAttrData).length > 0) {
        splitStackForSingleUse(conn, playerId, "Zhenjue", target.Id, { stateObj: st, autoSave: false, avatar: zjAvatar, emitTarget: false });
        target.Num = 1;
        const maxK = zhenjueMaxK(conn, playerId);
        for (const { attr, upUnit } of refineSpec) {
          const max = upUnit * maxK;
          const current = toInt(target.UpAttrData[attr], 0);
          const delta = toInt(target.TempUpAttrData[attr], 0);
          target.UpAttrData[attr] = Math.min(max, Math.max(0, current + delta));
        }
        target.TempUpAttrData = {};
        mergeAvatarEntity(zjAvatar, "ZhenjueInfo", target, "Id");
      }
      save_feature_state(conn, playerId, "v600_zhenjue", st);
      const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
        ? ctx.recalc_player_slots(conn, playerId)
        : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
      return ok({ Zhenjue: withZhenjueRefineDefaults(target), ExtraCount: 0, ExtraNum: toInt(target.UpAttrRecord, 0) }, { ...zjAvatar, SlotInfo: slots, FAP: totalFap });
    }
  }

  if (module === "slot" && method === "onekeyzhenjuecombat") {
    const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
    const mapObj = parseJsonMaybe(arg(data, 1, "{}"), {});
    const arr = Array.isArray(st.SlotZhenjue[String(slotId)]) ? [...st.SlotZhenjue[String(slotId)]] : [];
    while (arr.length < 6) arr.push(EMPTY_ENTITY_ID);
    const entries = Array.isArray(mapObj)
      ? mapObj.map((zjId, idx) => [idx, zjId])
      : Object.entries(mapObj || {}).map(([subIdx, zjId]) => [toInt(subIdx, 1) - 1, zjId]);
    const zjAvatar = {};
    const ownedZjIds = new Set((Array.isArray(st.Items) ? st.Items : []).map((z) => String(z.Id)));
    for (const [rawIdx, zjId] of entries) {
      const i = Math.max(0, Math.min(5, toInt(rawIdx, 0)));
      const newId = isValidEntityId(zjId) ? String(zjId) : EMPTY_ENTITY_ID;
      // Clear from any other slot/position if swapping an already-equipped Yêu Hồn
      if (newId !== EMPTY_ENTITY_ID) {
        if (!ownedZjIds.has(newId)) continue;
        splitStackForSingleUse(conn, playerId, "Zhenjue", newId, { stateObj: st, autoSave: false, avatar: zjAvatar });
        for (const [, otherArr] of Object.entries(st.SlotZhenjue || {})) {
          if (!Array.isArray(otherArr)) continue;
          for (let j = 0; j < otherArr.length; j++) {
            if (String(otherArr[j]) === newId) {
              otherArr[j] = EMPTY_ENTITY_ID;
            }
          }
        }
        for (let j = 0; j < arr.length; j++) {
          if (String(arr[j]) === newId) arr[j] = EMPTY_ENTITY_ID;
        }
      }
      arr[i] = newId;
    }
    st.SlotZhenjue[String(slotId)] = arr.slice(0, 6);
    save_feature_state(conn, playerId, "v600_zhenjue", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { ...zjAvatar, SlotInfo: slots, FAP: totalFap });
  }

  return null;
}

// ============================================================================
// 3. DEMON (YÊU HÓA) + DEMON FASHION
// ============================================================================

// Hero rebirth: reset Yeu Hoa to 0 and return the refund as a list of reward dicts
// (one per demon level plus one for same-model cards) for the caller to merge.
export function demon_rebirth_reset(conn, playerId, heroId, heroModelId) {
  if (!heroId || heroId in Object.prototype) return [];
  const state = load_feature_state(conn, playerId, "v600_demon", () => ({ Heroes: {} }));
  if (!state.Heroes || typeof state.Heroes !== "object") state.Heroes = {};
  const meta = state.Heroes[heroId];
  const lv = Math.max(0, toInt(meta?.DemonLv, 0));
  if (lv <= 0) return [];

  const refunds = [];
  if (!temp_unlimited_config.is_unlimited()) {
    const heroModel = HERO_MODELS[heroModelId] || HERO_MODELS[String(heroModelId)] || {};
    const valueLv = toInt(heroModel.valueLv, 15);
    const demonCfg = getLuaItems("DemonModel.lua");
    const demonMap = demonCfg[String(valueLv)] || demonCfg["15"] || {};
    let totalCards = 0;
    for (let n = 1; n <= lv; n++) {
      const dRow = demonMap[String(n)];
      if (!dRow) continue;
      if (dRow.useLv) refunds.push(parse_resource_str_to_reward(String(dRow.useLv), 1));
      totalCards += Math.max(0, toInt(dRow.useNum, 0));
    }
    if (totalCards > 0) {
      refunds.push({ Hero: [{ ResourceTypeSub: 1201, HeroModelId: heroModelId, ModelId: heroModelId, Num: totalCards, Count: totalCards }] });
    }
  }

  meta.DemonLv = 0;
  meta.DemonBuff = "";
  state.Heroes[heroId] = meta;
  save_feature_state(conn, playerId, "v600_demon", state);
  return refunds;
}

function handleDemon(conn, playerId, method, data, ctx) {
  const demonState = load_feature_state(conn, playerId, "v600_demon", () => ({ Heroes: {} }));
  if (!demonState.Heroes || typeof demonState.Heroes !== "object") demonState.Heroes = {};

  if (method === "demonlvup") {
    const heroId = toStr(arg(data, 0, ""));
    const consumeIds = parseIdList(arg(data, 1, "[]")).filter((cid) => cid !== heroId);
    if (!heroId) return err("Thiếu ID tướng Yêu Hóa");
    const heroRow = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!heroRow || heroId in Object.prototype) return err("Không tìm thấy Tướng");
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    const curDemonLv = Math.max(0, toInt(meta.DemonLv, 0));
    const hModel = HERO_MODELS[heroRow.hero_model_id] || HERO_MODELS[String(heroRow.hero_model_id)] || {};
    const valueLv = toInt(hModel.valueLv, 15);
    const demonTbl = getLuaItems("DemonModel.lua");
    const demonMap = demonTbl[String(valueLv)] || demonTbl["15"] || {};
    const maxDemonLv = Object.keys(demonMap).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 20);
    if (curDemonLv >= maxDemonLv) {
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }
    const nextDemonLv = curDemonLv + 1;
    const dRow = demonMap[String(nextDemonLv)] || null;
    if (!dRow) {
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }
    const needHeroStep = Math.max(0, toInt(dRow.needHeroStep, 0));
    if (Math.max(0, toInt(heroRow.step, 0)) < needHeroStep) {
      return err(`Tướng cần đột phá +${needHeroStep} để Yêu Hóa`);
    }
    const needDupes = Math.max(0, toInt(dRow?.useNum, 0));
    const consumeQtyById = new Map();
    let totalAvailDupes = 0;
    for (const cid of consumeIds) {
      if (totalAvailDupes >= needDupes) break;
      const hr = conn.execute("SELECT stack_num FROM player_heroes WHERE id = ? AND player_id = ? AND hero_model_id = ?", [cid, playerId, heroRow.hero_model_id]).fetchone();
      if (!hr) return err("Nguyên liệu Yêu Hóa phải là Tướng cùng loại đang sở hữu");
      const avail = normStackNum(hr.stack_num, 1) - (consumeQtyById.get(cid) || 0);
      if (avail <= 0) continue;
      const take = Math.min(avail, needDupes - totalAvailDupes);
      consumeQtyById.set(cid, (consumeQtyById.get(cid) || 0) + take);
      totalAvailDupes += take;
    }
    if (!temp_unlimited_config.is_unlimited() && needDupes > 0 && totalAvailDupes < needDupes) {
      return err(`Cần ${needDupes} thẻ Tướng cùng loại để Yêu Hóa`);
    }
    const useLvStr = String(dRow?.useLv || "1112,0,100000||1605,16050107,100");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useLvStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu Yêu Hóa");

    const demonAv = {};
    if (consumeQtyById.size > 0) {
      consumeStackedEntityBatch(conn, playerId, "Hero", consumeQtyById, { avatar: demonAv });
    }
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: demonAv });
    meta.DemonLv = nextDemonLv;
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...demonAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ HeroId: heroId, DemonLv: meta.DemonLv }, av);
  }

  if (method === "demonlvupmax") {
    const heroId = toStr(arg(data, 0, ""));
    if (!heroId) return err("Thiếu ID tướng Yêu Hóa");
    const heroRow = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!heroRow) return err("Không tìm thấy Tướng");
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    let curDemonLv = Math.max(0, toInt(meta.DemonLv, 0));
    const hModel = HERO_MODELS[heroRow.hero_model_id] || HERO_MODELS[String(heroRow.hero_model_id)] || {};
    const valueLv = toInt(hModel.valueLv, 15);
    const demonTbl = getLuaItems("DemonModel.lua");
    const demonMap = demonTbl[String(valueLv)] || demonTbl["15"] || {};
    const maxDemonLv = Object.keys(demonMap).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 20);
    if (curDemonLv >= maxDemonLv) {
      meta.DemonLv = maxDemonLv;
      demonState.Heroes[heroId] = meta;
      save_feature_state(conn, playerId, "v600_demon", demonState);
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }

    const isUnlimited = temp_unlimited_config.is_unlimited();
    const heroStep = Math.max(0, toInt(heroRow.step, 0));
    let dupePool = [];
    let totalDupesAvail = 0;
    if (!isUnlimited) {
      const protectedHeroIds = new Set([heroId]);
      for (const sr of conn.execute("SELECT hero_id FROM player_slots WHERE player_id = ?", [playerId]).fetchall() || []) {
        if (sr.hero_id) protectedHeroIds.add(String(sr.hero_id));
      }
      const mateState = load_feature_state(conn, playerId, "mate_slots", () => []);
      if (Array.isArray(mateState)) {
        for (const m of mateState) {
          if (m?.HeroId && String(m.HeroId) !== EMPTY_ENTITY_ID) protectedHeroIds.add(String(m.HeroId));
        }
      } else if (mateState && typeof mateState === "object") {
        for (const m of Object.values(mateState)) {
          if (m?.HeroId && String(m.HeroId) !== EMPTY_ENTITY_ID) protectedHeroIds.add(String(m.HeroId));
        }
      }
      const sameModelRows = conn.execute(
        "SELECT id, stack_num FROM player_heroes WHERE player_id = ? AND hero_model_id = ? ORDER BY lv ASC, step ASC, id ASC",
        [playerId, heroRow.hero_model_id]
      ).fetchall() || [];
      for (const r of sameModelRows) {
        const rid = String(r.id);
        if (protectedHeroIds.has(rid)) continue;
        const cnt = normStackNum(r.stack_num, 1);
        dupePool.push({ id: rid, rem: cnt });
        totalDupesAvail += cnt;
      }
    }

    let levelsDone = 0;
    let stopReason = "";
    let needStepVal = 0;
    let totalSpendAv = {};
    const demonAv = {};
    let dupeCursor = 0;
    const consumedHeroQty = new Map();

    while (curDemonLv < maxDemonLv) {
      const nextLv = curDemonLv + 1;
      const dRow = demonMap[String(nextLv)] || null;
      if (!dRow) break;
      const needHeroStep = Math.max(0, toInt(dRow.needHeroStep, 0));
      if (heroStep < needHeroStep) {
        stopReason = "need_step";
        needStepVal = needHeroStep;
        break;
      }
      const needDupes = Math.max(0, toInt(dRow.useNum, 0));
      if (!isUnlimited && needDupes > 0 && totalDupesAvail < needDupes) {
        stopReason = "no_dupes";
        break;
      }
      const useLvStr = String(dRow.useLv || "1112,0,100000||1605,16050107,100");
      const [okSpend, spendAv] = spend_resource_str(conn, playerId, useLvStr, ctx);
      if (!okSpend) {
        stopReason = "no_resource";
        break;
      }
      totalSpendAv = mergeAvatarDiff(totalSpendAv, spendAv);
      if (!isUnlimited && needDupes > 0) {
        let need = needDupes;
        while (need > 0 && dupeCursor < dupePool.length) {
          const slot = dupePool[dupeCursor];
          if (slot.rem <= 0) { dupeCursor += 1; continue; }
          const take = Math.min(slot.rem, need);
          slot.rem -= take;
          need -= take;
          consumedHeroQty.set(slot.id, (consumedHeroQty.get(slot.id) || 0) + take);
          if (slot.rem <= 0) dupeCursor += 1;
        }
        totalDupesAvail -= needDupes;
      }
      curDemonLv = nextLv;
      levelsDone += 1;
    }

    if (levelsDone === 0) {
      if (stopReason === "need_step") return err(`Cần Đột Phá +${needStepVal} mới có thể Yêu Hóa tiếp`);
      if (stopReason === "no_dupes") return err("Không đủ thẻ Tướng cùng loại để Yêu Hóa");
      if (stopReason === "no_resource") return err("Không đủ nguyên liệu Yêu Hóa");
      return err("Tướng đã đạt cấp Yêu Hóa tối đa!");
    }

    const cBatch = consumeStackedEntityBatch(conn, playerId, "Hero", consumedHeroQty, { avatar: demonAv });
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: demonAv });
    meta.DemonLv = curDemonLv;
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...demonAv, SlotInfo: slots, FAP: totalFap }, totalSpendAv);
    return ok({ HeroId: heroId, DemonLv: meta.DemonLv, ConsumedHeroIds: cBatch.depletedIds, LevelsDone: levelsDone }, av);
  }

  if (method === "selectbuff") {
    const heroId = toStr(arg(data, 0, ""));
    const ownedHero = heroId
      ? conn.execute("SELECT id FROM player_heroes WHERE id = ? AND player_id = ? LIMIT 1", [heroId, playerId]).fetchone()
      : null;
    if (!ownedHero) return err("Không tìm thấy tướng để chọn kỹ năng Yêu Hóa");
    const rawBuffs = arg(data, 1, "");
    let buffIds = [];
    if (Array.isArray(rawBuffs)) {
      buffIds = rawBuffs;
    } else if (rawBuffs && typeof rawBuffs === "object") {
      buffIds = Object.values(rawBuffs);
    } else if (typeof rawBuffs === "string") {
      const trimmed = rawBuffs.trim();
      if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        const parsed = parseJsonMaybe(trimmed, []);
        buffIds = Array.isArray(parsed) ? parsed : Object.values(parsed || {});
      } else if (trimmed) {
        buffIds = trimmed.split(",");
      }
    } else if (typeof rawBuffs === "number" && Number.isFinite(rawBuffs) && rawBuffs > 0) {
      buffIds = [rawBuffs];
    }
    // DemonBuffModel.items đánh khóa theo ID tướng -> [demonLv] -> { buffID }, nên phải
    // kiểm tra buffID trong danh sách buff của chính tướng này (trước đây tra nhầm theo khóa
    // tướng nên mọi buff đều bị loại và "Trang Bị" luôn lưu rỗng).
    const buffTbl = getLuaItems("DemonBuffModel.lua") || {};
    const heroModelRow = conn.execute("SELECT hero_model_id FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    const heroModelId = toInt(Array.isArray(heroModelRow) ? heroModelRow[0] : heroModelRow?.hero_model_id, 0);
    const heroBuffs = buffTbl[String(heroModelId)] || buffTbl[heroModelId];
    const validBuffIds = new Set();
    if (heroBuffs && typeof heroBuffs === "object") {
      for (const row of Object.values(heroBuffs)) {
        const bid = toInt(row?.buffID, 0);
        if (bid > 0) validBuffIds.add(bid);
      }
    }
    const hasBuffCfg = validBuffIds.size > 0;
    const cleanIds = [...new Set(buffIds.map((x) => toInt(x, 0)).filter((n) => n > 0 && (!hasBuffCfg || validBuffIds.has(n))))]
      .slice(0, 6);
    const buffStr = cleanIds.join(",");
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    meta.DemonBuff = buffStr;
    meta.DemonBuffId = cleanIds[0] || 0;
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const slots = typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : null;
    return ok({ BuffIds: buffStr }, slots ? { SlotInfo: slots } : null);
  }

  if (method === "fashion") {
    const heroId = toStr(arg(data, 0, ""));
    const fashionId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    if (!heroId || heroId in Object.prototype) return err("Không tìm thấy Tướng");
    const ownedHero = conn.execute("SELECT id FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!ownedHero) return err("Không tìm thấy Tướng");
    const dfState = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({ Items: [] }));
    const found = (dfState.Items || []).find((f) => String(f.FashionId) === fashionId);
    const meta = demonState.Heroes[heroId] || { DemonLv: 0, DemonBuff: "", DemonFashion: EMPTY_ENTITY_ID, DemonFashionModelId: 0 };
    if (isValidEntityId(fashionId)) {
      if (!temp_unlimited_config.is_unlimited() && !found) {
        return err("Bạn chưa sở hữu Thời Trang Yêu Hóa này");
      }
      meta.DemonFashion = fashionId;
      meta.DemonFashionModelId = found ? toInt(found.ModelId, 29010001) : 29010001;
    } else {
      meta.DemonFashion = EMPTY_ENTITY_ID;
      meta.DemonFashionModelId = 0;
    }
    demonState.Heroes[heroId] = meta;
    save_feature_state(conn, playerId, "v600_demon", demonState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ FashionId: meta.DemonFashion, ModelId: meta.DemonFashionModelId }, { SlotInfo: slots, FAP: totalFap });
  }

  if (method === "fashiondecompose") {
    const delIds = new Set(parseIdList(arg(data, 0, [])));
    const dfState = load_feature_state(conn, playerId, "v600_demon_fashions", () => ({ Items: [] }));
    const removed = (dfState.Items || []).filter((f) => delIds.has(String(f.FashionId)));
    if (removed.length === 0) return err("Không tìm thấy Thời Trang Yêu Hóa để phân giải");
    dfState.Items = (dfState.Items || []).filter((f) => !delIds.has(String(f.FashionId)));
    save_feature_state(conn, playerId, "v600_demon_fashions", dfState);
    const dfModels = getLuaItems("DemonFashionModel.lua");
    const rewards = [];
    for (const f of removed) {
      const m = dfModels[String(f.ModelId)] || {};
      rewards.push(
        rewardOrFallback(
          m.decompose,
          buildBasicReward(20000, 15080001, 10, RESOURCETYPE_SUB.eDemonFashionDebris),
        ),
      );
    }
    const av = grant_reward_list(conn, playerId, rewards, ctx) || {};
    av.DemonFashion = dfState.Items;
    return ok({ BaseGetGameResourceList: rewards }, av);
  }

  return null;
}

// ============================================================================
// 3B. WARFARE (KẾT GIỚI) & WARFARESPIRIT SLOT
// ============================================================================

function loadWarfareState(conn, playerId) {
  const st = load_feature_state(conn, playerId, "v600_warfare", () => ({ Heroes: {}, SlotSpirits: {} }));
  if (!st.Heroes || typeof st.Heroes !== "object") st.Heroes = {};
  if (!st.SlotSpirits || typeof st.SlotSpirits !== "object") st.SlotSpirits = {};
  return st;
}

function buildWarfareHeroDict(conn, playerId, heroRow, wfMeta) {
  const demonState = load_feature_state(conn, playerId, "v600_demon", () => ({ Heroes: {} }));
  const dMeta = (demonState?.Heroes && demonState.Heroes[String(heroRow.id)]) || {};
  const rebornState = load_feature_state(conn, playerId, "reborn", () => ({ heroes: {} }));
  const rbMeta = (rebornState?.heroes && rebornState.heroes[String(heroRow.id)]) || null;
  const hmid = toInt(heroRow.hero_model_id, 0);
  const hmCfg = HERO_MODELS[hmid] || HERO_MODELS[String(hmid)] || {};
  const rawRebornId = toInt(rbMeta?.RebornId, 0);
  const rebornId = normalizeHeroRebornId(hmCfg, rawRebornId);
  const rawSteps = Array.isArray(rbMeta?.RebornStepInfo) ? rbMeta.RebornStepInfo : [];
  const rebornStepInfo = Array.from({ length: 4 }, (_, i) => {
    const f = rawSteps.find((s) => toInt(s?.Num, 0) === i + 1);
    return { Num: i + 1, Status: toInt(f?.Status, 0) ? 1 : 0 };
  });
  const upRedState = toInt(hmCfg?.specialType, 0) === 255
    ? load_feature_state(conn, playerId, "v600_upred", () => ({ Step: 0 }))
    : null;
  let skills = [{ id: hmid * 10 + 1, level: 1 }];
  if (heroRow.skills_json) {
    try {
      const parsed = JSON.parse(heroRow.skills_json);
      if (Array.isArray(parsed) && parsed.length > 0) skills = parsed;
    } catch {}
  }
  return {
    Id: String(heroRow.id),
    HeroModelId: hmid,
    Lv: toInt(heroRow.lv, 1),
    Step: toInt(heroRow.step, 0),
    LiantiLv: toInt(heroRow.lianti_lv, 0),
    WarfareColorLv: Math.max(toInt(heroRow.warfare_color_lv, 0), toInt(wfMeta?.WarfareColorLv, 0)),
    WarfareLv: toInt(wfMeta?.WarfareLv, 0),
    UpRedStep: upRedState ? toInt(upRedState.Step, 0) : 0,
    RebornId: rebornId,
    RebornStepInfo: rebornStepInfo,
    DemonLv: Math.min(20, Math.max(0, toInt(dMeta.DemonLv, 0))),
    DemonBuffId: toInt(dMeta.DemonBuffId, 0),
    DemonBuff: Array.isArray(dMeta.DemonBuff) ? dMeta.DemonBuff.join(",") : toStr(dMeta.DemonBuff, ""),
    DemonFashion: toStr(dMeta.DemonFashion, EMPTY_ENTITY_ID) || EMPTY_ENTITY_ID,
    DemonFashionModelId: toInt(dMeta.DemonFashionModelId, 0),
    HP: toInt(heroRow.hp, 1000),
    AP: toInt(heroRow.ap, 200),
    DEF: toInt(heroRow.def, 100),
    Num: normStackNum(heroRow.stack_num, 1),
    skills,
  };
}

function handleWarfare(conn, playerId, module, method, data, ctx) {
  const wfState = loadWarfareState(conn, playerId);

  if (module === "warfare" && ["openwarfare", "lvup", "colorlvup", "lvupmax"].includes(method)) {
    const heroId = toStr(arg(data, 0, ""));
    if (!heroId) return err("Thiếu ID tướng Kết Giới");
    const heroRow = conn
      .execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId])
      .fetchone();
    if (!heroRow) return err("Không tìm thấy tướng để nâng Kết Giới");

    const hmid = toInt(heroRow.hero_model_id, 0);
    const hModel = HERO_MODELS[hmid] || HERO_MODELS[String(hmid)] || {};
    const warfareId = toInt(hModel.warfareID, 0);
    const wfModels = getLuaItems("WarfareModel.lua");
    const wfModel = wfModels[String(warfareId)] || null;
    const wfLvAll = getLuaItems("WarfareLvRelation.lua");
    const wfLvRel = wfLvAll[String(warfareId)] || {};

    const curMeta = wfState.Heroes[heroId] || {
      WarfareColorLv: toInt(heroRow.warfare_color_lv, 0),
      WarfareLv: 0,
    };
    const curColorLv = Math.max(toInt(heroRow.warfare_color_lv, 0), toInt(curMeta.WarfareColorLv, 0));
    const curLv = Math.max(0, toInt(curMeta.WarfareLv, 0));

    if (method === "lvupmax") {
      let loopColorLv = curColorLv;
      let loopLv = curLv;
      let stepsDone = 0;
      let stopReason = "max";
      let totalSpendAv = {};

      for (let guard = 0; guard < 200; guard++) {
        let stepColorLv = loopColorLv;
        let stepLv = loopLv;
        let stepCostStr = "";

        if (loopColorLv <= 0) {
          const initColor = Math.max(1, toInt(wfModel?.colorLV, 1));
          stepCostStr = toStr(wfLvRel[String(initColor)]?.["0"]?.LVUpUse, "1112,0,400000");
          stepColorLv = initColor;
          stepLv = 0;
        } else {
          const colorTbl = wfLvRel[String(loopColorLv)] || {};
          const nextRow = colorTbl[String(loopLv + 1)];
          if (nextRow) {
            stepCostStr = toStr(nextRow.LVUpUse, "1112,0,400000");
            stepLv = loopLv + 1;
          } else {
            const nextColorTbl = wfLvRel[String(loopColorLv + 1)];
            const nextColorRow = nextColorTbl && nextColorTbl["0"];
            if (nextColorRow) {
              stepCostStr = toStr(nextColorRow.LVUpUse, "1112,0,700000");
              stepColorLv = loopColorLv + 1;
              stepLv = 0;
            } else {
              stopReason = "max";
              break;
            }
          }
        }

        const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, stepCostStr, ctx);
        if (!okSpend) {
          stopReason = wfNiceSpendErr(spendErr || "Không đủ nguyên liệu Kết Giới");
          break;
        }
        totalSpendAv = mergeAvatarDiff(totalSpendAv, spendAv);
        loopColorLv = stepColorLv;
        loopLv = stepLv;
        stepsDone++;
      }

      if (stepsDone === 0) {
        const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, curMeta);
        return ok({ Hero: heroDict, StepsDone: 0, Reason: stopReason });
      }

      const wfSplitAv = {};
      splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wfSplitAv, emitTarget: false });
      heroRow.stack_num = 1;
      const nextMeta = { WarfareColorLv: loopColorLv, WarfareLv: loopLv };
      wfState.Heroes[heroId] = nextMeta;
      save_feature_state(conn, playerId, "v600_warfare", wfState);
      if (loopColorLv !== toInt(heroRow.warfare_color_lv, 0)) {
        conn.execute(
          "UPDATE player_heroes SET warfare_color_lv = ? WHERE id = ? AND player_id = ?",
          [loopColorLv, heroId, playerId],
        );
        heroRow.warfare_color_lv = loopColorLv;
      }

      const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, nextMeta);
      mergeAvatarEntity(wfSplitAv, "HeroInfo", heroDict, "Id");
      const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
        ? ctx.recalc_player_slots(conn, playerId)
        : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
      const av = mergeAvatarDiff({ ...wfSplitAv, SlotInfo: slots, FAP: totalFap }, totalSpendAv);
      return ok({ Hero: heroDict, StepsDone: stepsDone, Reason: stopReason }, av);
    }

    let nextColorLv = curColorLv;
    let nextLv = curLv;
    let costStr = "";

    if (method === "openwarfare") {
      const initColor = Math.max(1, toInt(wfModel?.colorLV, 1));
      if (curColorLv >= initColor) {
        const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, curMeta);
        return ok({ Hero: heroDict });
      }
      costStr = toStr(wfLvRel[String(initColor)]?.["0"]?.LVUpUse, "1112,0,400000");
      nextColorLv = initColor;
      nextLv = 0;
    } else if (method === "lvup") {
      if (curColorLv <= 0) return err("Cần kích hoạt Kết Giới trước khi nâng cấp!");
      const colorTbl = wfLvRel[String(curColorLv)] || {};
      const nextRow = colorTbl[String(curLv + 1)];
      if (!nextRow) {
        return err("Kết Giới đã đạt cấp tối đa ở bậc này, hãy Tiến Bậc!");
      }
      costStr = toStr(nextRow.LVUpUse, "1112,0,400000");
      nextLv = curLv + 1;
    } else if (method === "colorlvup") {
      if (curColorLv <= 0) return err("Cần kích hoạt Kết Giới trước khi tiến bậc!");
      const targetColor = curColorLv + 1;
      const targetRow = wfLvRel[String(targetColor)]?.["0"];
      if (!targetRow) {
        return err("Kết Giới đã đạt phẩm cấp tối đa!");
      }
      costStr = toStr(targetRow.LVUpUse, "1112,0,700000");
      nextColorLv = targetColor;
      nextLv = 0;
    }

    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, costStr, ctx);
    if (!okSpend) return err(wfNiceSpendErr(spendErr || "Không đủ nguyên liệu Kết Giới"));

    const wfSplitAv = {};
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wfSplitAv, emitTarget: false });
    heroRow.stack_num = 1;
    const nextMeta = { WarfareColorLv: nextColorLv, WarfareLv: nextLv };
    wfState.Heroes[heroId] = nextMeta;
    save_feature_state(conn, playerId, "v600_warfare", wfState);
    if (nextColorLv !== toInt(heroRow.warfare_color_lv, 0)) {
      conn.execute(
        "UPDATE player_heroes SET warfare_color_lv = ? WHERE id = ? AND player_id = ?",
        [nextColorLv, heroId, playerId],
      );
      heroRow.warfare_color_lv = nextColorLv;
    }

    const heroDict = buildWarfareHeroDict(conn, playerId, heroRow, nextMeta);
    mergeAvatarEntity(wfSplitAv, "HeroInfo", heroDict, "Id");
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ ...wfSplitAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ Hero: heroDict }, av);
  }

  if (module === "warfarespiritslot" && ["spiritslotcombat", "spiritslotuncombat", "onekeycombat"].includes(method)) {
    const heroId = toStr(arg(data, 0, ""));
    if (!heroId) return err("Thiếu ID tướng");

    if (method === "onekeycombat") {
      const heroRow = conn.execute("SELECT warfare_color_lv FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
      if (!heroRow) return err("Không tìm thấy Tướng");
      const wfMeta = wfState.Heroes?.[heroId] || {};
      const colorLv = Math.max(toInt(heroRow.warfare_color_lv, 0), toInt(wfMeta.WarfareColorLv, 0));
      const unlockedSlots = Math.max(0, Math.min(6, colorLv - 1));
      if (unlockedSlots <= 0) {
        return err("Cần tiến cấp Kết Giới (Phẩm >= 2) mới mở ô Linh Châu!");
      }

      const wsState = load_feature_state(conn, playerId, "warfarespirit", () => ({ Items: [] }));
      const wsItems = Array.isArray(wsState.Items) ? wsState.Items : [];
      const wsModels = getLuaItems("WarfarespiritModel.lua");

      const otherEquippedIds = new Set();
      for (const [hidKey, arr] of Object.entries(wfState.SlotSpirits || {})) {
        if (String(hidKey) === heroId || !Array.isArray(arr)) continue;
        for (const sid of arr) {
          if (sid && String(sid) !== EMPTY_ENTITY_ID) otherEquippedIds.add(String(sid));
        }
      }
      const curHeroArr = Array.isArray(wfState.SlotSpirits[heroId]) ? wfState.SlotSpirits[heroId] : [];
      const curHeroSet = new Set(curHeroArr.map((x) => String(x || "")).filter((x) => x && x !== EMPTY_ENTITY_ID));

      const candidates = wsItems
        .filter((it) => {
          if (!it || !isValidEntityId(it.Id)) return false;
          if (otherEquippedIds.has(String(it.Id))) return false;
          const mid = toInt(it.ModelId ?? it.WarfarespiritModelId, 0);
          const cfg = wsModels[String(mid)] || wsModels[mid] || null;
          if (!cfg || toInt(cfg.typeID, 0) === 16) return false;
          return true;
        })
        .sort((a, b) => {
          const ma = wsModels[String(toInt(a.ModelId ?? a.WarfarespiritModelId, 0))] || {};
          const mb = wsModels[String(toInt(b.ModelId ?? b.WarfarespiritModelId, 0))] || {};
          const ca = toInt(ma.colorLV, 0);
          const cb = toInt(mb.colorLV, 0);
          if (cb !== ca) return cb - ca;
          const la = toInt(a.Lv, 0);
          const lb = toInt(b.Lv, 0);
          if (lb !== la) return lb - la;
          const ea = toInt(a.Exp ?? a.EXP, 0);
          const eb = toInt(b.Exp ?? b.EXP, 0);
          if (eb !== ea) return eb - ea;
          const onA = curHeroSet.has(String(a.Id)) ? 1 : 0;
          const onB = curHeroSet.has(String(b.Id)) ? 1 : 0;
          return onB - onA;
        });

      const pickedIds = [];
      const usedTypes = new Set();
      for (const it of candidates) {
        if (pickedIds.length >= unlockedSlots) break;
        const mid = toInt(it.ModelId ?? it.WarfarespiritModelId, 0);
        const typeId = toInt((wsModels[String(mid)] || wsModels[mid] || {}).typeID, 0);
        if (typeId > 0 && usedTypes.has(typeId)) continue;
        if (typeId > 0) usedTypes.add(typeId);
        pickedIds.push(String(it.Id));
      }

      if (pickedIds.length === 0) {
        return err("Không có Linh Châu phù hợp trong kho!");
      }

      const wsSplitAv = {};
      let wsSplitDirty = false;
      splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wsSplitAv });
      for (const pidSpirit of pickedIds) {
        const spRes = splitStackForSingleUse(conn, playerId, "WarfareSpirit", pidSpirit, {
          stateObj: wsState,
          autoSave: false,
          avatar: wsSplitAv,
        });
        if (spRes.split) wsSplitDirty = true;
      }
      if (wsSplitDirty) save_feature_state(conn, playerId, "warfarespirit", wsState);

      const nextArr = Array.from({ length: 6 }, (_, i) => (i < pickedIds.length ? pickedIds[i] : EMPTY_ENTITY_ID));
      wfState.SlotSpirits[heroId] = nextArr;
      save_feature_state(conn, playerId, "v600_warfare", wfState);
      const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
        ? ctx.recalc_player_slots(conn, playerId)
        : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
      return ok({ SlotInfo: slots, EquippedCount: pickedIds.length }, { ...wsSplitAv, SlotInfo: slots, FAP: totalFap });
    }

    if (heroId in Object.prototype) return err("Không tìm thấy Tướng");
    const heroRow = conn.execute("SELECT warfare_color_lv FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!heroRow) return err("Không tìm thấy Tướng");
    const slotIdx = Math.max(1, Math.min(6, toInt(arg(data, 1, 1), 1))) - 1;
    const spiritId = toStr(arg(data, 2, EMPTY_ENTITY_ID));

    const arr = Array.isArray(wfState.SlotSpirits[heroId]) ? [...wfState.SlotSpirits[heroId]] : [];
    while (arr.length < 6) arr.push(EMPTY_ENTITY_ID);
    const wsSlotAv = {};

    if (method === "spiritslotcombat" && isValidEntityId(spiritId)) {
      const wfMeta = wfState.Heroes?.[heroId] || {};
      const colorLv = Math.max(toInt(heroRow.warfare_color_lv, 0), toInt(wfMeta.WarfareColorLv, 0));
      const unlockedSlots = Math.max(0, Math.min(6, colorLv - 1));
      if (Number(arg(data, 1, 1)) !== slotIdx + 1 || slotIdx >= unlockedSlots) {
        return err("Ô Linh Châu không hợp lệ hoặc chưa mở");
      }
      const wsState = load_feature_state(conn, playerId, "warfarespirit", () => ({ Items: [] }));
      const wsItems = Array.isArray(wsState.Items) ? wsState.Items : [];
      const owned = wsItems.find((it) => it && String(it.Id) === spiritId);
      if (!owned) {
        return err("Không tìm thấy Linh Châu trong kho — hãy tải lại game");
      }
      const wsModels = getLuaItems("WarfarespiritModel.lua");
      const modelId = toInt(owned.ModelId ?? owned.WarfarespiritModelId, 0);
      const model = wsModels[String(modelId)];
      const typeId = toInt(model?.typeID, 0);
      if (!model || typeId === 16) return err("Linh Châu này không thể trang bị");
      const otherIds = new Set(arr.slice(0, 6).map(String));
      otherIds.delete(String(arr[slotIdx]));
      otherIds.delete(spiritId);
      otherIds.delete(EMPTY_ENTITY_ID);
      if (typeId > 0 && wsItems.some((it) => {
        if (!it || !otherIds.has(String(it.Id))) return false;
        const otherModelId = toInt(it.ModelId ?? it.WarfarespiritModelId, 0);
        return toInt(wsModels[String(otherModelId)]?.typeID, 0) === typeId;
      })) return err("Tướng đã trang bị Linh Châu cùng loại");
      splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: wsSlotAv });
      const spRes = splitStackForSingleUse(conn, playerId, "WarfareSpirit", spiritId, {
        stateObj: wsState,
        autoSave: false,
        avatar: wsSlotAv,
      });
      if (spRes.split) save_feature_state(conn, playerId, "warfarespirit", wsState);
      for (const [, otherArr] of Object.entries(wfState.SlotSpirits || {})) {
        if (!Array.isArray(otherArr)) continue;
        for (let i = 0; i < otherArr.length; i++) {
          if (String(otherArr[i]) === spiritId) otherArr[i] = EMPTY_ENTITY_ID;
        }
      }
      for (let i = 0; i < arr.length; i++) {
        if (String(arr[i]) === spiritId) arr[i] = EMPTY_ENTITY_ID;
      }
      arr[slotIdx] = spiritId;
    } else {
      arr[slotIdx] = EMPTY_ENTITY_ID;
      if (isValidEntityId(spiritId)) {
        for (let i = 0; i < arr.length; i++) {
          if (String(arr[i]) === spiritId) arr[i] = EMPTY_ENTITY_ID;
        }
      }
    }

    wfState.SlotSpirits[heroId] = arr.slice(0, 6);
    save_feature_state(conn, playerId, "v600_warfare", wfState);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { ...wsSlotAv, SlotInfo: slots, FAP: totalFap });
  }

  return null;
}

// ============================================================================
// 4. GODWEAPON (THẦN KHÍ)
// ============================================================================

function godweaponExpMultiple(upNum) {
  const tbl = getLuaItems("GodweaponExpMultipleRelation.lua");
  const rows = Array.isArray(tbl) ? tbl : Object.values(tbl || {});
  const row = rows.find(r => toInt(r.lvUpTimes, 0) === upNum + 1);
  return Math.max(1, toInt(row?.multiple, 1));
}

function handleGodWeapon(conn, playerId, method, data, ctx) {
  const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
  const state = load_feature_state(conn, playerId, "v600_godweapon", () => ({ Slots: {} }));
  if (!state.Slots || typeof state.Slots !== "object") state.Slots = {};
  const gw = state.Slots[String(slotId)] || { SlotId: slotId, Lv: 0, UpNum: 0, TotalExp: 0, IsActive: 0 };

  if (method === "getinfo") {
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const av = {};
    if (typeof ctx.compute_equip_artifact_info === "function") {
      av.EquipArtifactInfo = ctx.compute_equip_artifact_info(conn, playerId);
    }
    return ok(gw, av);
  }

  if (method === "active") {
    gw.IsActive = 1;
    gw.Lv = Math.max(1, toInt(gw.Lv, 0));
    gw.TotalExp = Math.max(toInt(gw.TotalExp, 0), 30);
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = { SlotInfo: slots, FAP: totalFap };
    if (typeof ctx.compute_equip_artifact_info === "function") {
      av.EquipArtifactInfo = ctx.compute_equip_artifact_info(conn, playerId);
    }
    return ok(gw, av);
  }

  if (method === "lvup") {
    const consumeIds = parseIdList(arg(data, 1, []));
    const equipExpTbl = getLuaItems("GodweaponEquipGetexp.lua");
    const gwLvTbl = getLuaItems("GodweaponLvRelation.lua");
    const slotRows = conn.execute(
      "SELECT weapon_id, helmet_id, clothes_id, necklace_id FROM player_slots WHERE player_id = ?",
      [playerId]
    ).fetchall() || [];
    const equippedEquipIds = new Set();
    for (const s of slotRows) {
      for (const c of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
        if (s[c]) equippedEquipIds.add(String(s[c]));
      }
    }
    const reqQtyById = new Map();
    for (const eid of consumeIds) {
      const s = String(eid || "").trim();
      if (!s || equippedEquipIds.has(s)) continue;
      reqQtyById.set(s, (reqQtyById.get(s) || 0) + 1);
    }
    const foundEquips = [];
    let totalUnits = 0;
    for (const [eid, want] of reqQtyById.entries()) {
      const row = conn.execute("SELECT id, equip_model_id, stack_num FROM player_equips WHERE id = ? AND player_id = ?", [eid, playerId]).fetchone();
      if (row) {
        const take = Math.min(normStackNum(row.stack_num, 1), want);
        if (take > 0) {
          foundEquips.push({ id: String(row.id), equip_model_id: row.equip_model_id, qty: take });
          totalUnits += take;
        }
      }
    }
    while (totalUnits > 4) {
      const row = foundEquips[foundEquips.length - 1];
      const excess = Math.min(row.qty, totalUnits - 4);
      row.qty -= excess;
      totalUnits -= excess;
      if (row.qty === 0) foundEquips.pop();
    }
    if (!temp_unlimited_config.is_unlimited() && totalUnits === 0) {
      return err("Vui lòng chọn Trang Bị hợp lệ để nâng cấp Thần Khí");
    }
    let expGain = 0;
    for (const row of foundEquips) {
      const em = equipExpTbl[String(row.equip_model_id)] || {};
      expGain += Math.max(20, toInt(em.expMax ?? em.expMin, 30)) * row.qty;
    }
    expGain *= godweaponExpMultiple(toInt(gw.UpNum, 0));
    if (expGain <= 0) expGain = Math.max(100, consumeIds.length * 30);

    const prevLv = Math.max(0, toInt(gw.Lv, 0));
    const nextTotalExp = toInt(gw.TotalExp, 0) + expGain;
    let nextLv = prevLv;
    let totalGoldNeed = 0;
    while (nextLv < 300) {
      const nextRow = gwLvTbl[String(nextLv + 1)];
      const needExp = toInt(nextRow?.lvUpNeedExp, (nextLv + 1) * 30);
      if (nextTotalExp < needExp) break;
      nextLv += 1;
      totalGoldNeed += Math.max(0, toInt(nextRow?.lvNeedGold, 20000));
    }
    if (totalGoldNeed <= 0) totalGoldNeed = Math.max(20000, totalUnits * 10000);
    const [okSpend, spendAv] = spend_currency(conn, playerId, "gold", totalGoldNeed);
    if (!okSpend) return err("Vàng không đủ để nâng cấp Thần Khí");

    const gwConsumeAv = {};
    const qtyMap = new Map(foundEquips.map((f) => [f.id, f.qty]));
    consumeStackedEntityBatch(conn, playerId, "Equip", qtyMap, { avatar: gwConsumeAv });
    gw.IsActive = 1;
    gw.TotalExp = nextTotalExp;
    gw.UpNum = toInt(gw.UpNum, 0) + 1;
    gw.Lv = Math.max(1, nextLv);
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...gwConsumeAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(gw, av);
  }

  if (method === "lvupmax") {
    const equipExpTbl = getLuaItems("GodweaponEquipGetexp.lua");
    const gwLvTbl = getLuaItems("GodweaponLvRelation.lua");
    const maxGwLv = Object.keys(gwLvTbl).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 300);
    const prevLv = Math.max(0, toInt(gw.Lv, 0));
    if (prevLv >= maxGwLv) {
      return err("Thần Khí đã đạt cấp tối đa!");
    }

    const isUnlimited = temp_unlimited_config.is_unlimited();
    let depletedIds = [];
    const gwConsumeAv = {};
    let nextTotalExp = toInt(gw.TotalExp, 0);
    let nextLv = prevLv;
    let totalGoldNeed = 0;
    let spendAv = {};

    if (isUnlimited) {
      const maxRow = gwLvTbl[String(maxGwLv)] || {};
      nextLv = maxGwLv;
      nextTotalExp = Math.max(nextTotalExp, toInt(maxRow.lvUpNeedExp, nextTotalExp + 1000));
      gw.UpNum = toInt(gw.UpNum, 0) + Math.max(1, maxGwLv - prevLv);
    } else {
      const slotRows = conn.execute(
        "SELECT weapon_id, helmet_id, clothes_id, necklace_id FROM player_slots WHERE player_id = ?",
        [playerId]
      ).fetchall() || [];
      const equippedEquipIds = new Set();
      for (const s of slotRows) {
        for (const c of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
          if (s[c]) equippedEquipIds.add(String(s[c]));
        }
      }
      const unequippedEquips = (conn.execute(
        "SELECT id, equip_model_id, stack_num, lv, step FROM player_equips WHERE player_id = ? ORDER BY lv ASC, step ASC, id ASC",
        [playerId]
      ).fetchall() || []).filter((r) => {
        if (equippedEquipIds.has(String(r.id))) return false;
        if (toInt(r.lv, 0) > 0) return false;
        if (toInt(r.step, 0) > 0) return false;
        const model = EQUIP_MODELS[r.equip_model_id];
        if (!model) return false;
        const colorLV = toInt(model.colorLV, 0);
        return colorLV >= 1 && colorLV <= 5;
      });
      if (unequippedEquips.length === 0) {
        return err("Không còn trang bị dư để dùng. Đồ hồng, đỏ, vàng, đồ đã cường hóa hoặc đột phá được giữ lại.");
      }

      const maxNeedExp = toInt(gwLvTbl[String(maxGwLv)]?.lvUpNeedExp, 999999999);
      const pRow = conn.execute("SELECT gold FROM players WHERE player_id = ?", [playerId]).fetchone();
      const playerGold = Math.max(0, toInt(pRow?.gold, 0));
      let simExp = nextTotalExp;
      let simLv = prevLv;
      let simGold = 0;
      let totalConsumedUnits = 0;
      const consumeQtyById = new Map();

      for (const eq of unequippedEquips) {
        if (simLv >= maxGwLv || simExp >= maxNeedExp) break;
        const em = equipExpTbl[String(eq.equip_model_id)] || {};
        const addExp = Math.max(20, toInt(em.expMax ?? em.expMin, 30));
        const stackCnt = normStackNum(eq.stack_num, 1);
        const maxNeededUnits = Math.max(1, Math.ceil(Math.max(0, maxNeedExp - simExp) / addExp));
        let takeLimit = Math.min(stackCnt, maxNeededUnits);
        // Binary search or step over levels (at most 300 levels -> O(log(takeLimit)) fast!)
        let unitsTaken = 0;
        for (let guard = 0; guard < 310 && unitsTaken < takeLimit; guard++) {
          if (simLv >= maxGwLv || simExp >= maxNeedExp) break;
          const nextRow = gwLvTbl[String(simLv + 1)];
          const needExpForNextLv = toInt(nextRow?.lvUpNeedExp, (simLv + 1) * 30);
          const remToNextLv = Math.max(1, needExpForNextLv - simExp);
          const unitsToLv = Math.min(takeLimit - unitsTaken, Math.max(1, Math.ceil(remToNextLv / addExp)));
          const tmpExp = simExp + unitsToLv * addExp;
          let tmpLv = simLv;
          let stepGold = 0;
          while (tmpLv < maxGwLv) {
            const nr = gwLvTbl[String(tmpLv + 1)];
            const ne = toInt(nr?.lvUpNeedExp, (tmpLv + 1) * 30);
            if (tmpExp < ne) break;
            tmpLv += 1;
            stepGold += Math.max(0, toInt(nr?.lvNeedGold, 20000));
          }
          const addGold = stepGold > 0 ? stepGold : (unitsToLv * 10000);
          if (simGold + addGold > playerGold) {
            // Try taking fewer units if we can't afford the jump
            if (unitsToLv > 1) {
              const singleGold = 10000;
              const canAfford = Math.min(unitsToLv - 1, Math.floor((playerGold - simGold) / singleGold));
              if (canAfford > 0) {
                simExp += canAfford * addExp;
                simGold += canAfford * singleGold;
                unitsTaken += canAfford;
              }
            }
            break;
          }
          simExp = tmpExp;
          simLv = tmpLv;
          simGold += addGold;
          unitsTaken += unitsToLv;
        }
        if (unitsTaken > 0) {
          consumeQtyById.set(String(eq.id), unitsTaken);
          totalConsumedUnits += unitsTaken;
        }
        if (simGold + 10000 > playerGold) break;
      }

      if (totalConsumedUnits === 0) {
        return err("Vàng không đủ hoặc không có trang bị phù hợp để nâng cấp Thần Khí");
      }
      totalGoldNeed = Math.max(20000, simGold);
      const [okSpend, sAv] = spend_currency(conn, playerId, "gold", totalGoldNeed);
      if (!okSpend) return err("Vàng không đủ để nâng cấp Thần Khí");
      spendAv = sAv;

      const cBatch = consumeStackedEntityBatch(conn, playerId, "Equip", consumeQtyById, { avatar: gwConsumeAv });
      depletedIds = cBatch.depletedIds;
      nextTotalExp = simExp;
      nextLv = simLv;
      gw.UpNum = toInt(gw.UpNum, 0) + totalConsumedUnits;
    }

    gw.IsActive = 1;
    gw.TotalExp = nextTotalExp;
    gw.Lv = Math.max(1, nextLv);
    state.Slots[String(slotId)] = gw;
    save_feature_state(conn, playerId, "v600_godweapon", state);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const av = mergeAvatarDiff({ ...gwConsumeAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ ...gw, ConsumedEquipIds: depletedIds }, av);
  }

  return null;
}

// ============================================================================
// 5. GODINDIA (THẦN ẤN BIG & SMALL)
// ============================================================================

let _GODINDIA_TAL_POOL_CACHE = null;
function getGodindiaTalPools() {
  if (_GODINDIA_TAL_POOL_CACHE) return _GODINDIA_TAL_POOL_CACHE;
  const talRel = getLuaItems("GodindiaBigTalRelation.lua");
  const talModel = getLuaItems("TalModel.lua");
  const byQualSlot = new Map();
  const bySlot = new Map();
  const validSet = new Set();
  for (const row of Object.values(talRel || {})) {
    if (!row || typeof row !== "object") continue;
    const tid = toInt(row.talID, 0);
    if (tid <= 0) continue;
    if (talModel && Object.keys(talModel).length > 0 && !talModel[String(tid)] && !talModel[tid]) continue;
    const q = toInt(row.quality, 40);
    const slot = Math.max(1, Math.min(5, toInt(row.talNum, 1)));
    const odds = Math.max(1, toInt(row.odds, 100));
    validSet.add(String(tid));
    const key = q + ":" + slot;
    if (!byQualSlot.has(key)) byQualSlot.set(key, []);
    byQualSlot.get(key).push({ tid: String(tid), odds });
    if (!bySlot.has(slot)) bySlot.set(slot, []);
    bySlot.get(slot).push({ tid: String(tid), odds });
  }
  const fallbackTals = ["10020350", "10030300", "10040300", "10050350", "10060250"];
  _GODINDIA_TAL_POOL_CACHE = { byQualSlot, bySlot, validSet, fallbackTals };
  return _GODINDIA_TAL_POOL_CACHE;
}

function getGodindiaUnlockedTalCount(lv) {
  const numLv = Math.max(1, toInt(lv, 1));
  const numTbl = getLuaItems("GodindiaBigTalnumRelation.lua");
  const rows = Object.values(numTbl || {});
  if (rows.length > 0) {
    let cnt = 0;
    for (const r of rows) {
      if (numLv >= toInt(r?.needLv, 999)) cnt++;
    }
    return Math.min(5, cnt);
  }
  if (numLv >= 60) return 5;
  if (numLv >= 50) return 4;
  if (numLv >= 40) return 3;
  if (numLv >= 30) return 2;
  if (numLv >= 20) return 1;
  return 0;
}

function pickWeightedGodindiaTalId(quality, slotIdx, excludeSet) {
  const { byQualSlot, bySlot, fallbackTals } = getGodindiaTalPools();
  const slot = Math.max(1, Math.min(5, slotIdx));
  const rawPool = byQualSlot.get(quality + ":" + slot) || bySlot.get(slot) || bySlot.get(1) || [];
  const filtered = rawPool.filter((e) => !excludeSet.has(e.tid));
  const pool = filtered.length > 0 ? filtered : rawPool;
  if (pool.length > 0) {
    let total = 0;
    for (const e of pool) total += e.odds;
    let roll = Math.random() * Math.max(1, total);
    for (const e of pool) {
      roll -= e.odds;
      if (roll <= 0) return e.tid;
    }
    return pool[pool.length - 1].tid;
  }
  return fallbackTals[(slot - 1) % fallbackTals.length];
}

function buildValidGodindiaTalStr(modelId, lv, existingTalStr = "", { forceReroll = false, lockedSet = null } = {}) {
  const want = getGodindiaUnlockedTalCount(lv);
  if (want <= 0) return "";
  const giModels = getLuaItems("GodindiaBigModel.lua");
  const quality = toInt(giModels?.[String(modelId)]?.quality, 40);
  const { validSet } = getGodindiaTalPools();
  const isValidTid = (s) => {
    const n = toInt(s, 0);
    if (n < 10000) return false;
    return validSet.size === 0 || validSet.has(String(n));
  };
  const existing = String(existingTalStr || "").split(",").map((s) => s.trim()).filter(Boolean);
  const out = [];
  const used = new Set();
  for (let i = 0; i < want; i++) {
    const prev = existing[i] || "";
    const keepPrev = prev && isValidTid(prev) && (!forceReroll || (lockedSet && lockedSet.has(prev)));
    if (keepPrev) {
      out.push(prev);
      used.add(prev);
    } else {
      const picked = pickWeightedGodindiaTalId(quality, i + 1, used);
      out.push(picked);
      used.add(picked);
    }
  }
  return out.join(",");
}

function sanitizeGodindiaBigTalents(st) {
  if (!st || !Array.isArray(st.Big)) return false;
  let dirty = false;
  for (const big of st.Big) {
    if (!big || typeof big !== "object") continue;
    const rawStr = String(big.TalIDStr || "").trim();
    if (!rawStr) continue;
    const tokens = rawStr.split(",").map((s) => s.trim()).filter(Boolean);
    if (tokens.some((t) => toInt(t, 0) < 10000)) {
      big.TalIDStr = buildValidGodindiaTalStr(big.ModelId, big.Lv, rawStr);
      dirty = true;
    }
  }
  return dirty;
}

function loadGodIndiaState(conn, playerId, persistSanitized = true) {
  const st = load_feature_state(conn, playerId, "v600_godindia", () => ({
    Big: [],
    Small: [],
    SlotBig: {},
    EquipSmall: {},
  }));
  if (!Array.isArray(st.Big)) st.Big = [];
  if (!Array.isArray(st.Small)) st.Small = [];
  if (!st.SlotBig || typeof st.SlotBig !== "object") st.SlotBig = {};
  if (!st.EquipSmall || typeof st.EquipSmall !== "object") st.EquipSmall = {};
  if (sanitizeGodindiaBigTalents(st) && persistSanitized) {
    save_feature_state(conn, playerId, "v600_godindia", st);
  }
  return st;
}

function handleGodIndia(conn, playerId, module, method, data, ctx) {
  // Sổ đầu tư của Đại Thần Ấn: vàng + Tiểu Thần Ấn đã bỏ vào, để Trùng Sinh hoàn ĐÚNG số đó.
  const recordGodindiaInvest = (bigObj, goldSpent, cBatch) => {
    const inv = bigObj.Inv && typeof bigObj.Inv === "object" ? bigObj.Inv : { gold: 0, small: {} };
    inv.gold = Math.max(0, toInt(inv.gold, 0)) + Math.max(0, goldSpent);
    inv.small = inv.small && typeof inv.small === "object" ? inv.small : {};
    for (const ent of cBatch?.consumedEntries || []) {
      const model = toInt(ent?.item?.ModelId ?? ent?.row?.ModelId, 30011001);
      inv.small[model] = (inv.small[model] || 0) + Math.max(0, toInt(ent?.consumed, 0));
    }
    bigObj.Inv = inv;
  };

  if (module === "godindiabig" && (method === "addgodindiabig" || method === "addgodindiasmall")) {
    if (process.env.INU_ALLOW_TEST_RPC !== "1") return err("Test RPC không được phép ở môi trường production!");
  }
  const st = loadGodIndiaState(conn, playerId, method !== "reset");

  if (module === "godindiabig" && method === "addgodindiabig") {
    const modelId = toInt(arg(data, 0, 30000004), 30000004);
    const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
    let created = null;
    for (let i = 0; i < count; i++) {
      created = { Id: nextNumericEntityId("86"), ModelId: modelId, Lv: 1, Exp: 0, TalIDStr: "" };
      st.Big.push(created);
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    return ok({ GodindiaBig: created }, { GodindiaBig: st.Big });
  }

  if (module === "godindiabig" && method === "addgodindiasmall") {
    const modelId = toInt(arg(data, 0, 30011001), 30011001);
    const count = Math.max(1, Math.min(20, toInt(arg(data, 1, 1), 1)));
    let created = null;
    for (let i = 0; i < count; i++) {
      created = { Id: nextNumericEntityId("86"), ModelId: modelId, UpAttrR: 10000 };
      st.Small.push(created);
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    return ok({ GodindiaSmall: created }, { GodindiaSmall: st.Small });
  }

  if (module === "godindiabig" && method === "lvup") {
    const bigId = toStr(arg(data, 0, ""));
    const rawSmallIds = parseIdList(arg(data, 1, []));
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");
    const equippedSmallIds = new Set(Object.values(st.EquipSmall || {}).map((v) => String(v || "")).filter(Boolean));
    const reqSmallQty = new Map();
    for (const sid of rawSmallIds) {
      if (!sid || equippedSmallIds.has(sid)) continue;
      reqSmallQty.set(sid, (reqSmallQty.get(sid) || 0) + 1);
    }
    let validSmallCount = 0;
    for (const [sid, qty] of reqSmallQty.entries()) {
      const sm = st.Small.find((s) => String(s.Id) === sid);
      if (sm) validSmallCount += Math.min(normStackNum(sm.Num, 1), qty);
    }
    if (!temp_unlimited_config.is_unlimited() && validSmallCount === 0) {
      return err("Vui lòng chọn Tiểu Thần Ấn làm nguyên liệu");
    }
    const goldCost = Math.max(5000, validSmallCount * 5000);
    const [okSpend, spendAv] = spend_currency(conn, playerId, "gold", goldCost);
    if (!okSpend) return err("Vàng không đủ để nâng cấp Đại Thần Ấn");

    const cBatch = consumeStackedEntityBatch(conn, playerId, "GodindiaSmall", reqSmallQty, { stateObj: st, autoSave: false });
    recordGodindiaInvest(big, temp_unlimited_config.is_unlimited() ? 0 : goldCost, cBatch);
    splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
    big.Num = 1;
    const expAdd = Math.max(300, cBatch.totalConsumed * 300);
    big.Exp = toInt(big.Exp, 0) + expAdd;
    const giLvTbl = getLuaItems("GodindiaBigLvRelation.lua");
    let nextLv = toInt(big.Lv, 1);
    while (nextLv < 60) {
      const nextRow = giLvTbl[String(nextLv + 1)];
      if (!nextRow || big.Exp < toInt(nextRow.expTotal, 999999999)) break;
      nextLv += 1;
    }
    big.Lv = Math.max(toInt(big.Lv, 1), nextLv);
    big.TalIDStr = buildValidGodindiaTalStr(big.ModelId, big.Lv, big.TalIDStr);
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ GodindiaBig: st.Big, GodindiaSmall: st.Small, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ GodindiaBig: big }, av);
  }

  if (module === "godindiabig" && method === "lvupmax") {
    const bigId = toStr(arg(data, 0, ""));
    const clientCapLv = toInt(arg(data, 1, 60), 60);
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");

    const giLvTbl = getLuaItems("GodindiaBigLvRelation.lua");
    const tblMaxLv = Object.keys(giLvTbl).reduce((m, k) => {
      const n = Number(k);
      return Number.isFinite(n) && n > m ? n : m;
    }, 60);
    const capLv = Math.max(1, Math.min(tblMaxLv, clientCapLv > 0 ? clientCapLv : tblMaxLv));
    const prevLv = Math.max(1, toInt(big.Lv, 1));
    if (prevLv >= capLv) {
      return err("Khắc Ấn đã đạt cấp tối đa hiện tại!");
    }

    const isUnlimited = temp_unlimited_config.is_unlimited();
    let depletedSmallIds = [];
    let spendAv = {};

    if (isUnlimited) {
      splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
      big.Num = 1;
      const capRow = giLvTbl[String(capLv)] || {};
      big.Lv = capLv;
      big.Exp = Math.max(toInt(big.Exp, 0), toInt(capRow.expTotal, toInt(big.Exp, 0)));
    } else {
      const equippedSmallIds = new Set(
        Object.values(st.EquipSmall || {}).map((v) => String(v || "")).filter(Boolean)
      );
      const unequippedSmalls = st.Small.filter((s) => !equippedSmallIds.has(String(s.Id)));
      if (unequippedSmalls.length === 0) {
        return err("Không có Thần Văn dư để nâng cấp");
      }
      const capExp = toInt(giLvTbl[String(capLv)]?.expTotal, 999999999);
      const pRow = conn.execute("SELECT gold FROM players WHERE player_id = ?", [playerId]).fetchone();
      const playerGold = Math.max(0, toInt(pRow?.gold, 0));
      const curExp = toInt(big.Exp, 0);
      const needUnitsByExp = Math.max(0, Math.ceil((capExp - curExp) / 300));
      const maxUnitsByGold = Math.floor(playerGold / 5000);
      let quota = Math.min(needUnitsByExp, maxUnitsByGold);
      const consumeQtyById = new Map();
      let totalTaken = 0;
      for (const sm of unequippedSmalls) {
        if (quota <= 0) break;
        const avail = normStackNum(sm.Num, 1);
        const take = Math.min(avail, quota);
        if (take > 0) {
          consumeQtyById.set(String(sm.Id), take);
          quota -= take;
          totalTaken += take;
        }
      }
      if (totalTaken === 0) {
        return err("Vàng không đủ hoặc không có Thần Văn phù hợp");
      }
      const goldCost = Math.max(5000, totalTaken * 5000);
      const [okSpend, sAv] = spend_currency(conn, playerId, "gold", goldCost);
      if (!okSpend) return err("Vàng không đủ để nâng cấp Đại Thần Ấn");
      spendAv = sAv;

      const cBatch = consumeStackedEntityBatch(conn, playerId, "GodindiaSmall", consumeQtyById, { stateObj: st, autoSave: false });
      depletedSmallIds = cBatch.depletedIds;
      recordGodindiaInvest(big, goldCost, cBatch);
      splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
      big.Num = 1;
      big.Exp = curExp + totalTaken * 300;
      let nextLv = prevLv;
      while (nextLv < capLv) {
        const nextRow = giLvTbl[String(nextLv + 1)];
        if (!nextRow || big.Exp < toInt(nextRow.expTotal, 999999999)) break;
        nextLv += 1;
      }
      big.Lv = Math.max(prevLv, nextLv);
    }

    big.TalIDStr = buildValidGodindiaTalStr(big.ModelId, big.Lv, big.TalIDStr);
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    const av = mergeAvatarDiff({ GodindiaBig: st.Big, GodindiaSmall: st.Small, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok({ GodindiaBig: big, ConsumedSmallIds: depletedSmallIds }, av);
  }

  if (module === "godindiabig" && method === "reset") {
    const bigId = toStr(arg(data, 0, ""));
    const rawConsumeIds = parseIdList(arg(data, 1, []));
    const lockTals = parseIdList(arg(data, 2, []));
    let big = st.Big.find((b) => String(b.Id) === bigId);
    if (!big && st.Big.length > 0) big = st.Big[0];
    if (!big) return err("Không tìm thấy Đại Thần Ấn");
    const resetTbl = getLuaItems("GodindiaBigTalResetRelation.lua");
    const needDupes = Math.max(1, toInt(resetTbl[String(Math.min(4, lockTals.length))]?.use, 1));
    const slotBigSet = new Set(Object.values(st.SlotBig || {}).map(String));
    const consumeQtyById = new Map();
    let totalAvail = 0;
    for (const cid of rawConsumeIds) {
      if (totalAvail >= needDupes) break;
      if (!cid || cid === String(big.Id) || slotBigSet.has(cid)) continue;
      const mat = st.Big.find((b) => String(b.Id) === cid);
      if (!mat || String(mat.ModelId) !== String(big.ModelId)) continue;
      const avail = normStackNum(mat.Num, 1) - (consumeQtyById.get(cid) || 0);
      if (avail <= 0) continue;
      const take = Math.min(avail, needDupes - totalAvail);
      consumeQtyById.set(cid, (consumeQtyById.get(cid) || 0) + take);
      totalAvail += take;
    }
    if (!temp_unlimited_config.is_unlimited() && totalAvail < needDupes) {
      return err(`Cần ${needDupes} Đại Thần Ấn cùng loại để tẩy Thiên Phú`);
    }
    consumeStackedEntityBatch(conn, playerId, "GodindiaBig", consumeQtyById, { stateObj: st, autoSave: false });
    splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
    big.Num = 1;
    const lockedSet = new Set(lockTals.map((t) => String(t || "").trim()).filter(Boolean));
    big.TalIDStr = buildValidGodindiaTalStr(big.ModelId, big.Lv, big.TalIDStr, { forceReroll: true, lockedSet });
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ GodindiaBig: big }, { GodindiaBig: st.Big, SlotInfo: slots, FAP: totalFap });
  }

  if (module === "godindiabig" && method === "rebirth") {
    const ids = parseIdList(arg(data, 0, []));
    const big = st.Big.find((b) => String(b.Id) === ids[0]);
    if (!big) return err("Không tìm thấy Đại Thần Ấn để trùng sinh");
    let spendAv = {};
    const giModels = getLuaItems("GodindiaBigModel.lua");
    const rbTbl = getLuaItems("GodindiaRebirthRelation.lua");
    const quality = toInt(giModels[String(big.ModelId)]?.quality, 10);
    const talCnt = Math.min(5, String(big.TalIDStr || "").split(",").filter(Boolean).length);
    const exactCost = toInt(rbTbl[String(quality)]?.[String(talCnt)]?.useDiamond, -1);
    const diamondCost = exactCost >= 0 ? exactCost : (talCnt > 0 ? talCnt * 400 : 100);
    if (diamondCost > 0) {
      const [okSpend, spent] = spend_currency(conn, playerId, "diamond", diamondCost);
      if (!okSpend) return err("Kim Cương không đủ để trùng sinh Đại Thần Ấn");
      spendAv = spent || {};
    }
    splitStackForSingleUse(conn, playerId, "GodindiaBig", big.Id, { stateObj: st, autoSave: false });
    // Hoàn đúng số đã đầu tư. Đại Thần Ấn cũ chưa có sổ: suy ra từ EXP (mỗi Tiểu Thần Ấn = 300 EXP = 5000 Vàng).
    const inv = big.Inv && typeof big.Inv === "object" ? big.Inv : null;
    const legacyUnits = Math.floor(Math.max(0, toInt(big.Exp, 0)) / 300);
    const refundGold = inv ? Math.max(0, toInt(inv.gold, 0)) : legacyUnits * 5000;
    const refundSmall = inv
      ? Object.entries(inv.small || {}).map(([m, n]) => ({ ModelId: toInt(m, 30011001), Num: toInt(n, 0) })).filter((x) => x.Num > 0)
      : (legacyUnits > 0 ? [{ ModelId: 30011001, Num: legacyUnits }] : []);
    big.Lv = 1;
    big.Exp = 0;
    big.TalIDStr = "";
    big.Num = 1;
    delete big.Inv;
    save_feature_state(conn, playerId, "v600_godindia", st);
    const reward = {};
    if (refundGold > 0) reward.PlayerAttr = [{ ResourceTypeSub: 1112, Num: refundGold }];
    if (refundSmall.length > 0) reward.GodindiaSmall = refundSmall;
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    mergeAvatarDiff(av, spendAv);
    av.GodindiaBig = st.Big;
    if (typeof ctx.recalc_player_slots === "function") {
      const [slots, totalFap] = ctx.recalc_player_slots(conn, playerId);
      av.SlotInfo = slots;
      av.FAP = totalFap;
    }
    return ok({ GodindiaBig: big, BaseGetGameResourceList: [reward] }, av);
  }

  if (module === "slot" && method === "godindiacombat") {
    const slotId = Math.max(1, Math.min(6, toInt(arg(data, 0, 1), 1)));
    const bigId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    if (!isValidEntityId(bigId)) {
      delete st.SlotBig[String(slotId)];
    } else {
      const ownedBig = (Array.isArray(st.Big) ? st.Big : []).some((b) => String(b.Id) === bigId);
      if (!ownedBig) return err("Bạn không sở hữu Thần Ấn Lớn này");
      splitStackForSingleUse(conn, playerId, "GodindiaBig", bigId, { stateObj: st, autoSave: false });
      for (const [k, v] of Object.entries(st.SlotBig)) {
        if (String(v) === bigId) delete st.SlotBig[k];
      }
      st.SlotBig[String(slotId)] = bigId;
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { SlotInfo: slots, FAP: totalFap, GodindiaBig: st.Big });
  }

  if (module === "equip" && method === "godindiacombat") {
    const equipId = toStr(arg(data, 0, ""));
    const smallId = toStr(arg(data, 1, EMPTY_ENTITY_ID));
    const eqAv = {};
    if (equipId) {
      const ownedEq = conn.execute("SELECT id FROM player_equips WHERE id = ? AND player_id = ? LIMIT 1", [equipId, playerId]).fetchone();
      if (!ownedEq) return err("Không tìm thấy trang bị để gắn Thần Ấn");
    }
    if (!isValidEntityId(smallId)) {
      delete st.EquipSmall[equipId];
    } else {
      const ownedSmall = (Array.isArray(st.Small) ? st.Small : []).some((sm) => String(sm.Id) === smallId);
      if (!ownedSmall) return err("Bạn không sở hữu Thần Ấn Nhỏ này");
      if (equipId) splitStackForSingleUse(conn, playerId, "Equip", equipId, { avatar: eqAv });
      splitStackForSingleUse(conn, playerId, "GodindiaSmall", smallId, { stateObj: st, autoSave: false });
      for (const [k, v] of Object.entries(st.EquipSmall)) {
        if (String(v) === smallId) delete st.EquipSmall[k];
      }
      st.EquipSmall[equipId] = smallId;
    }
    save_feature_state(conn, playerId, "v600_godindia", st);
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function"
      ? ctx.recalc_player_slots(conn, playerId)
      : [typeof ctx.build_slot_info === "function" ? ctx.build_slot_info(conn, playerId) : [], 0];
    return ok({ SlotInfo: slots }, { ...eqAv, SlotInfo: slots, FAP: totalFap, GodindiaSmall: st.Small });
  }

  return null;
}

// ============================================================================
// 6. UPRED (MAIN THĂNG ĐỎ 12010018/19) & MOVESOUL (DI HỒN)
// ============================================================================

function handleUpRedAndMoveSoul(conn, playerId, key, data, ctx) {
  if (key === "upred.stepup") {
    const p = getPlayerRow(conn, playerId);
    const gender = toInt(p.gender, 1);
    const slot1 = conn.execute("SELECT hero_id, hero_model_id FROM player_slots WHERE player_id = ? AND slot_id = 1", [playerId]).fetchone();
    let protoRow = slot1?.hero_id
      ? conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [slot1.hero_id, playerId]).fetchone()
      : conn.execute("SELECT * FROM player_heroes WHERE player_id = ? ORDER BY rowid ASC LIMIT 1", [playerId]).fetchone();
    if (!protoRow) return err("Không tìm thấy nhân vật chính");

    const upState = load_feature_state(conn, playerId, "v600_upred", () => ({ Step: 0 }));
    const curStep = toInt(upState.Step, 0);
    if (curStep >= 7) return err("Nhân vật chính đã đạt bậc Thăng Đỏ tối đa");
    const nextStep = curStep + 1;
    const upRedTbl = getLuaItems("UpRedModel.lua");
    const upRow = upRedTbl[String(nextStep)] || null;
    const useStr = String(upRow?.use || "1605,16050114,200||1112,0,500000");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ nguyên liệu Thăng Đỏ");

    upState.Step = nextStep;
    save_feature_state(conn, playerId, "v600_upred", upState);

    const oldModelId = toInt(protoRow.hero_model_id, 12010001);
    let newModelId = oldModelId;
    if (nextStep >= 7) {
      const isBoy = [12010001, 12010009, 12010007, 12010002, 12010003, 12010018].includes(oldModelId)
        ? true
        : ([12010004, 12010010, 12010008, 12010005, 12010006, 12010019].includes(oldModelId)
            ? false
            : gender === 0);
      newModelId = isBoy ? 12010018 : 12010019;
    }
    const newHp = toInt(protoRow.hp, 5000) + 1500;
    const newAp = toInt(protoRow.ap, 1200) + 350;
    const newDef = toInt(protoRow.def, 400) + 150;
    conn.execute(
      "UPDATE player_heroes SET hero_model_id = ?, hp = ?, ap = ?, def = ? WHERE id = ? AND player_id = ?",
      [newModelId, newHp, newAp, newDef, protoRow.id, playerId]
    );
    conn.execute(
      "UPDATE player_slots SET hero_model_id = ? WHERE hero_id = ? AND player_id = ?",
      [newModelId, protoRow.id, playerId]
    );
    if (nextStep >= 7) {
      conn.execute("UPDATE players SET head_image_id = ? WHERE player_id = ?", [newModelId, playerId]);
    }
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const wfState = loadWarfareState(conn, playerId);
    const wfMeta = wfState.Heroes[String(protoRow.id)] || {};
    const heroVal = buildWarfareHeroDict(
      conn,
      playerId,
      { ...protoRow, hero_model_id: newModelId, hp: newHp, ap: newAp, def: newDef },
      wfMeta,
    );
    heroVal.UpRedStep = nextStep;
    const av = mergeAvatarDiff(
      { SlotInfo: slots, FAP: totalFap, HeadImageId: nextStep >= 7 ? newModelId : p.head_image_id },
      spendAv,
    );
    return ok(heroVal, av);
  }

  const pickClampedEntry = (tbl, key, defaultMax = 20) => {
    if (!tbl || typeof tbl !== "object") return null;
    const keys = Object.keys(tbl).map(Number).filter(Number.isFinite);
    const maxKey = keys.length > 0 ? Math.max(...keys) : defaultMax;
    const clamped = Math.min(Math.max(0, key), maxKey);
    return tbl[String(key)] || tbl[String(clamped)] || tbl[String(maxKey)] || tbl["0"] || null;
  };

  if (key === "hero.herochangemodelid") {
    const heroId = toStr(arg(data, 0, ""));
    const targetModelId = toInt(arg(data, 1, 0), 0);
    if (!heroId || targetModelId <= 0) return err("Tham số Di Hồn Tướng không hợp lệ");
    const h = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    if (!h) return err("Không tìm thấy Tướng để Di Hồn");

    const curModelId = toInt(h.hero_model_id, 0);
    if (curModelId === targetModelId) return err("Không thể Di Hồn sang cùng một Tướng");
    const hm = HERO_MODELS[curModelId] || HERO_MODELS[String(curModelId)] || {};
    const targetHm = HERO_MODELS[targetModelId] || HERO_MODELS[String(targetModelId)] || null;
    if (!targetHm) return err("Không tìm thấy thông tin Tướng mục tiêu");
    if (toInt(hm.specialType, 0) === 255) return err("Nhân vật chính không thể Di Hồn");

    const translateTbl = getLuaItems("HeroChangeTranslateRelation.lua");
    const transRow = translateTbl[String(curModelId)] || null;
    if (transRow && transRow.changeHeroID) {
      const allowedIds = String(transRow.changeHeroID).split(",").map((x) => toInt(x.trim(), 0));
      if (!allowedIds.includes(targetModelId)) {
        return err("Tướng mục tiêu không nằm trong danh sách Di Hồn hợp lệ");
      }
    } else if (toInt(targetHm.quality, 0) !== toInt(hm.quality, 0) || toInt(targetHm.specialType, 0) !== 0) {
      return err("Chỉ có thể Di Hồn sang Tướng cùng tư chất");
    }

    const demonState = load_feature_state(conn, playerId, "v600_demon", () => ({ Heroes: {} }));
    const dMeta = (demonState?.Heroes && demonState.Heroes[heroId]) || {};
    if (toInt(dMeta.DemonFashionModelId, 0) !== 0) {
      return err("Đang mặc Thời Trang, không thể Di Hồn");
    }

    const quality = toInt(hm.quality, 13);
    const stepNum = Math.max(0, toInt(h.step, 0));
    const rebornState = load_feature_state(conn, playerId, "reborn", () => ({ heroes: {} }));
    const rbMeta = (rebornState?.heroes && rebornState.heroes[heroId]) || null;
    const rawRebornId = toInt(rbMeta?.RebornId, 0);
    const oldRebornId = normalizeHeroRebornId(hm, rawRebornId);
    let rebornNum = Math.max(0, toInt(h.lianti_lv, 0));
    if (oldRebornId > 0) {
      const rbTbl = getLuaItems("RebornLvModel.lua");
      const rbRow = rbTbl[String(oldRebornId)] || null;
      if (rbRow && rbRow.rebornNum !== undefined) {
        rebornNum = Math.max(0, toInt(rbRow.rebornNum, rebornNum));
      }
    }

    const hcTbl = getLuaItems("HeroChangeRelation.lua");
    const qTbl = hcTbl[String(quality)] || hcTbl["18"] || hcTbl["13"] || {};
    const sTbl = pickClampedEntry(qTbl, stepNum, 20) || {};
    const hcRow = pickClampedEntry(sTbl, rebornNum, 9) || hcTbl["13"]?.["0"]?.["0"] || null;
    let useStr = String(hcRow?.use || "1111,0,600");
    // Ensure rebalanced ÷10 MoveSoul cost even if config_bundle served legacy unscaled value
    useStr = useStr.replace(/1111,0,(\d+)/g, (_, nStr) => {
      const n = Number(nStr) || 600;
      return `1111,0,${n >= 5000 ? Math.max(200, Math.round(n / 10)) : n}`;
    });
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ tài nguyên Di Hồn Tướng");

    if (rbMeta && oldRebornId > 0) {
      const targetCls = resolveHeroRebornClassId(targetHm);
      const oldCls = Math.floor(oldRebornId / 1000);
      const offset = oldRebornId % 1000;
      if (targetCls > 0 && oldCls > 0 && targetCls !== oldCls && offset >= 0 && offset <= 99) {
        rbMeta.RebornId = targetCls * 1000 + offset;
        save_feature_state(conn, playerId, "reborn", rebornState);
      }
    }

    const moveHeroAv = {};
    splitStackForSingleUse(conn, playerId, "Hero", heroId, { avatar: moveHeroAv, emitTarget: false });
    const [newHp, newAp, newDef] = compute_hero_base_stats(targetModelId, toInt(h.lv, 1), stepNum, HERO_MODELS);
    const newSkillsJson = JSON.stringify([{ id: targetModelId * 10 + 1, level: 1 }]);
    conn.execute(
      "UPDATE player_heroes SET hero_model_id = ?, hp = ?, ap = ?, def = ?, skills_json = ? WHERE id = ? AND player_id = ?",
      [targetModelId, newHp, newAp, newDef, newSkillsJson, heroId, playerId]
    );
    conn.execute("UPDATE player_slots SET hero_model_id = ? WHERE hero_id = ? AND player_id = ?", [targetModelId, heroId, playerId]);
    noteHistory(conn, { tu: curModelId, sang: targetModelId, step: stepNum });

    const updatedHeroRow = conn.execute("SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [heroId, playerId]).fetchone();
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const wfState = loadWarfareState(conn, playerId);
    const wfMeta = wfState.Heroes[heroId] || {};
    const updated = buildWarfareHeroDict(conn, playerId, updatedHeroRow || h, wfMeta);
    mergeAvatarEntity(moveHeroAv, "HeroInfo", updated, "Id");
    const av = mergeAvatarDiff({ ...moveHeroAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(updated, av);
  }

  if (key === "treasure.treasurechangemodelid") {
    const trId = toStr(arg(data, 0, ""));
    const targetModelId = toInt(arg(data, 1, 0), 0);
    if (!trId || targetModelId <= 0) return err("Tham số Di Hồn Bảo Vật không hợp lệ");
    const t = conn.execute("SELECT * FROM player_treasures WHERE id = ? AND player_id = ?", [trId, playerId]).fetchone();
    if (!t) return err("Không tìm thấy Bảo Vật để Di Hồn");

    const trModels = getLuaItems("TreasureModel.lua");
    const targetTm = trModels[String(targetModelId)];
    if (!targetTm) return err("Mẫu Bảo Vật Di Hồn không hợp lệ");
    const srcModelId = toInt(t.treasure_model_id, 0);
    if (isExpTreasureModelId(srcModelId) || isExpTreasureModelId(targetModelId)) {
      return err("Sách/Ngựa EXP không thể Di Hồn");
    }
    const tm = trModels[String(srcModelId)];
    const quality = toInt(tm?.quality, 0);
    if (!tm || quality < 10) return err("Bảo Vật này không thể Di Hồn");
    if (targetModelId === srcModelId) return err("Không thể Di Hồn sang cùng Bảo Vật");
    if (toInt(targetTm.quality, 0) !== quality || toInt(targetTm.typeID, 0) !== toInt(tm.typeID, 0)) {
      return err("Bảo Vật đích phải cùng phẩm chất và cùng loại");
    }
    const stepNum = Math.max(0, toInt(t.step, 0));
    const tcTbl = getLuaItems("TreasureChangeRelation.lua");
    const qTbl = tcTbl[String(quality)] || tcTbl["11"] || {};
    const tcRow = pickClampedEntry(qTbl, stepNum, 20) || tcTbl["11"]?.["0"] || null;
    const useStr = String(tcRow?.use || "1111,0,300");
    const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, useStr, ctx);
    if (!okSpend) return err(spendErr || "Không đủ tài nguyên Di Hồn Bảo Vật");

    const moveTrAv = {};
    splitStackForSingleUse(conn, playerId, "Treasure", trId, { avatar: moveTrAv, emitTarget: false });
    conn.execute("UPDATE player_treasures SET treasure_model_id = ? WHERE id = ? AND player_id = ?", [targetModelId, trId, playerId]);
    noteHistory(conn, { tu: srcModelId, sang: targetModelId, step: stepNum });
    const [slots, totalFap] = typeof ctx.recalc_player_slots === "function" ? ctx.recalc_player_slots(conn, playerId) : [[], 0];
    const updated = {
      Id: t.id,
      TreasureModelId: targetModelId,
      Lv: toInt(t.lv, 1),
      Step: toInt(t.step, 0),
      EXP: toInt(t.exp, 0),
      Num: 1,
    };
    mergeAvatarEntity(moveTrAv, "TreasureInfo", updated, "Id");
    const av = mergeAvatarDiff({ ...moveTrAv, SlotInfo: slots, FAP: totalFap }, spendAv);
    return ok(updated, av);
  }

  if (key === "treasuredebris.treasuredebriscomposeonekey") {
    const requestedId = toInt(arg(data, 0, 0), 0);
    const ownedRows = get_treasure_debris_list(conn, playerId);
    const owned = new Map();
    for (const row of ownedRows) {
      const did = toInt(row.TreasureDebrisModelId ?? row.GoodsModelId, 0);
      const qty = toInt(row.Num, 0);
      if (did > 0 && qty > 0) owned.set(did, (owned.get(did) || 0) + qty);
    }

    const candidateTreasureIds = [];
    if (requestedId > 0) {
      candidateTreasureIds.push(requestedId);
    } else {
      const debrisCfg = loadCfg("TreasureDebrisModel.json");
      const rawItems = debrisCfg && typeof debrisCfg === "object"
        ? (debrisCfg.items && typeof debrisCfg.items === "object" ? debrisCfg.items : debrisCfg)
        : {};
      const byDebrisId = new Map();
      const rows = Array.isArray(rawItems) ? rawItems : Object.values(rawItems);
      for (const r of rows) {
        if (!r || typeof r !== "object") continue;
        const did = toInt(r.ID ?? r.Id ?? r.id, 0);
        const tid = toInt(r.treasureModelID, 0);
        if (did > 0 && tid > 0) byDebrisId.set(did, tid);
      }
      const seenTids = new Set();
      for (const did of owned.keys()) {
        const tid = byDebrisId.get(did) || 0;
        if (tid > 0 && !seenTids.has(tid)) {
          seenTids.add(tid);
          candidateTreasureIds.push(tid);
        }
      }
    }

    const composedEntries = [];
    const touchedShards = new Set();
    let totalBudget = 50;

    for (const tid of candidateTreasureIds) {
      if (totalBudget <= 0) break;
      const shards = resolve_treasure_debris_shards(tid)
        .map((s) => toInt(s?.ID ?? s?.Id ?? s?.id ?? s, 0))
        .filter((id) => id > 0);
      if (shards.length === 0) continue;

      let maxSets = Infinity;
      for (const sid of shards) {
        maxSets = Math.min(maxSets, owned.get(sid) || 0);
      }
      if (!Number.isFinite(maxSets) || maxSets <= 0) continue;

      const composeCount = Math.min(maxSets, totalBudget);
      totalBudget -= composeCount;
      for (const sid of shards) {
        grant_treasure_debris(conn, playerId, sid, -composeCount);
        owned.set(sid, Math.max(0, (owned.get(sid) || 0) - composeCount));
        touchedShards.add(sid);
      }
      composedEntries.push({
        ResourceTypeSub: Math.floor(tid / 10000),
        TreasureModelId: tid,
        ModelId: tid,
        Num: composeCount,
      });
    }

    if (composedEntries.length === 0) {
      return err("Không đủ mảnh Bảo Vật để hợp thành");
    }

    const reward = { Treasure: composedEntries };
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    av.TreasureDebrisInfo = get_treasure_debris_avatar_map(conn, playerId, Array.from(touchedShards));
    return ok(
      {
        IsTreasureDebrisNotEnough: 1,
        BaseGetGameResourceList: [{ Treasure: composedEntries }],
        TreasureInfo: av.TreasureInfo || [],
      },
      av,
    );
  }

  return null;
}

// ============================================================================
// 7. DAFUWENG (MILLIONAIRE) & TIMED ACTIVITY / MISC V600 RPCS
// ============================================================================

function handleTimedAndMisc(conn, playerId, key, data, ctx) {
  const now = nowTs();

  if (key.startsWith("timedmillionaire.")) {
    const method = key.split(".")[1];
    const actId = toInt(arg(data, 0, 1), 1);
    syncEventTickets(conn, playerId, now); // đợt mới: xúc xắc, số vòng và rương tính lại từ đầu
    const defaultLatticeRelation = () => {
      const table = rewardTable(conn, "millionaire.lattice", {});
      const rows = Array.isArray(table) ? [...table] : Object.values(table || {});
      // Ô hồng trên bàn mang số 6: bảng chưa có dòng riêng thì dùng quà ô cam (số 5)
      const orange = rows.find((r) => toInt(r?.ID ?? r?.Id, 0) === 5);
      if (orange && !rows.some((r) => toInt(r?.ID ?? r?.Id, 0) === 6)) rows.push({ ...orange, ID: 6, Id: 6, LatticeNum: 6 });
      return rows;
    };
    const defaultCircleRelation = () => rewardTable(conn, "millionaire.circle", {});
    const st = load_feature_state(conn, playerId, "v600_millionaire", () => ({
      Info: {
        ActivityId: actId,
        LatticeNum: 1,
        CircleNum: 0,
        DiceNum: 0,
        Reward: "",
        RewardIdStr: "",
        EndDate: now + 7 * 86400,
      },
      ChargeMoney: 0,
      LatticeRelation: defaultLatticeRelation(),
      CircleRelation: defaultCircleRelation(),
    }));
    if (!st.Info || typeof st.Info !== "object") {
      st.Info = { ActivityId: actId, LatticeNum: 1, CircleNum: 0, DiceNum: 0, Reward: "", RewardIdStr: "", EndDate: now + 7 * 86400 };
    }
    st.LatticeRelation = defaultLatticeRelation();
    st.CircleRelation = defaultCircleRelation();
    // Sync Info.Reward (read by DafuWengScene.lua:459) with Info.RewardIdStr
    const mergedClaimedCircles = new Set(
      [...String(st.Info.Reward || "").split(","), ...String(st.Info.RewardIdStr || "").split(",")]
        .map((x) => toInt(x, 0))
        .filter((x) => x > 0)
        .map(String)
    );
    const syncedRewardStr = [...mergedClaimedCircles].join(",");
    st.Info.Reward = syncedRewardStr;
    st.Info.RewardIdStr = syncedRewardStr;
    st.Info.EndDate = scheduledEnd(conn, 10101, st.Info.EndDate, now);
    st.ChargeMoney = phasePaidVnd(conn, playerId, DICE_ID); // tiền nạp trong đợt này, đơn vị đồng

    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok(st, { GoodsInfo: { [String(DICE_ID)]: ticketRows(conn, playerId, DICE_ID) } });
    }
    if (method === "dice") {
      const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
      const milCfg = getLuaSingleCfg("MillionaireConfig.lua");
      const diceUseStr = String(milCfg.goodID || "1605,16050103,1");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, diceUseStr, ctx, count);
      if (!okSpend) return err(spendErr || "Không đủ Xúc Xắc (nạp 20.000đ trong sự kiện được 1 viên)");

      const milModel = getLuaItems("MillionaireModel.lua");
      const modelList = Array.isArray(milModel) ? milModel : Object.values(milModel || {});
      const boardLen = Math.max(24, modelList.length || 28);
      const diceWeights = getLuaItems("MillionaireDiceRelation.lua");
      const weightRows = Array.isArray(diceWeights) ? diceWeights : Object.values(diceWeights || {});
      const steps = [];
      let cur = Math.max(1, toInt(st.Info.LatticeNum, 1));
      const rewards = [];
      const totalW = weightRows.length >= 6
        ? weightRows.reduce((s, r) => s + Math.max(1, toInt(r?.weight, 1)), 0)
        : 0;
      const latticeMap = new Map();
      for (const l of st.LatticeRelation || []) {
        latticeMap.set(toInt(l?.ID ?? l?.Id ?? l?.LatticeNum, 0), l);
      }
      for (let i = 0; i < count; i++) {
        let roll = Math.floor(Math.random() * 6) + 1;
        if (totalW > 0) {
          let pick = Math.floor(Math.random() * totalW);
          for (const wr of weightRows) {
            pick -= Math.max(1, toInt(wr?.weight, 1));
            if (pick < 0) {
              roll = Math.max(1, Math.min(6, toInt(wr?.num, roll)));
              break;
            }
          }
        }
        cur += roll;
        if (cur > boardLen) {
          const laps = Math.floor((cur - 1) / boardLen);
          st.Info.CircleNum = toInt(st.Info.CircleNum, 0) + laps;
          cur = ((cur - 1) % boardLen) + 1;
        }
        steps.push(cur); // màn hình cần mã ô dừng lại của từng lượt, không phải số chấm
        const tileCfg = milModel?.[cur] || milModel?.[String(cur)] || modelList[cur - 1];
        const rewardTierId = Math.max(1, Math.min(6, toInt(tileCfg?.latticeRewardID, ((cur - 1) % 5) + 1)));
        const lat = latticeMap.get(rewardTierId) || latticeMap.get(1);
        rewards.push(
          rewardOrFallback(lat?.Reward, buildBasicReward(300000, 16050001, 25, 1605)),
        );
      }
      st.Info.LatticeNum = cur;
      st.Info.DiceNum = toInt(st.Info.DiceNum, 0) + count;
      const av = grant_reward_list(conn, playerId, rewards, ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok({ Step: steps, Info: st.Info, BaseGetGameResourceList: rewards }, av);
    }
    if (method === "reward") {
      const rid = toInt(arg(data, 1, 1), 1);
      const cRel = (st.CircleRelation || []).find((c) => toInt(c.CircleNum, 0) === rid || toInt(c.Id, 0) === rid);
      if (!cRel) return err("Mốc thưởng vòng Đại Phú Ông không hợp lệ");
      const reqCircles = Math.max(1, toInt(cRel.CircleNum, 1));
      if (!temp_unlimited_config.is_unlimited() && toInt(st.Info.CircleNum, 0) < reqCircles) {
        return err(`Cần hoàn thành ${reqCircles} vòng để nhận thưởng này`);
      }
      const circleKey = String(reqCircles);
      const claimed = new Set(String(st.Info.Reward || st.Info.RewardIdStr || "").split(",").filter(Boolean));
      if (claimed.has(circleKey)) return err("Phần thưởng vòng này đã nhận");
      claimed.add(circleKey);
      const nextStr = [...claimed].join(",");
      st.Info.Reward = nextStr;
      st.Info.RewardIdStr = nextStr;
      const reward = rewardOrFallback(cRel.Reward, { PlayerAttr: [{ ResourceTypeSub: 1111, Num: 300 }] });
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_millionaire", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("timedmountexchange.")) {
    const method = key.split(".")[1];
    const defaultMountExchange = () => [
      { ExchangeId: 1, Id: 1, BaseMountModelId: 26010001, TargetMountModelId: 26010002, Price: 100, Discount: 1, IsHaveTargetMount: 0, IsHaveBaseMount: 1, BuyCount: 0, MaxCount: 5 },
      { ExchangeId: 2, Id: 2, BaseMountModelId: 26010002, TargetMountModelId: 26010003, Price: 200, Discount: 1, IsHaveTargetMount: 0, IsHaveBaseMount: 0, BuyCount: 0, MaxCount: 5 },
      { ExchangeId: 3, Id: 3, BaseMountModelId: 26010003, TargetMountModelId: 26010004, Price: 400, Discount: 1, IsHaveTargetMount: 0, IsHaveBaseMount: 0, BuyCount: 0, MaxCount: 5 },
    ];
    const defaultChipBuy = () => {
      const tiers = [
        [1, 50, 10],
        [2, 80, 10],
        [3, 150, 5],
        [4, 300, 3],
        [5, 600, 1],
      ];
      const families = [
        { base: 28010000, maxColor: 4 },
        { base: 28010100, maxColor: 5 },
        { base: 28010200, maxColor: 5 },
        { base: 28010300, maxColor: 5 },
      ];
      const rows = [];
      let nextId = 1;
      for (const fam of families) {
        for (const [color, price, maxCount] of tiers) {
          if (color > fam.maxColor) continue;
          const id = nextId++;
          rows.push({
            BuyId: id,
            Id: id,
            Price: price,
            Discount: 1,
            Reward: [{ ResourceTypeSub: 2801, ModelId: fam.base + color, Count: 1 }],
            BuyCount: 0,
            MaxCount: maxCount,
          });
        }
      }
      return rows;
    };
    const st = load_feature_state(conn, playerId, "v600_mount_exchange", () => ({
      ActivityInfo: { ShowEndDate: now + 7 * 86400, Score: 0 },
      MountExchangeInfo: defaultMountExchange(),
      ChipBuyInfo: defaultChipBuy(),
    }));
    if (!st.ActivityInfo || typeof st.ActivityInfo !== "object") st.ActivityInfo = { ShowEndDate: now + 7 * 86400, Score: 0 };
    st.ActivityInfo.ShowEndDate = scheduledEnd(conn, 8400, st.ActivityInfo.ShowEndDate ?? st.ActivityInfo.EndDate, now);
    st.ActivityInfo.Score = Math.max(0, toInt(st.ActivityInfo.Score ?? st.ActivityInfo.TotalScore, 0));
    // Also read real mount ownership if stored in goddomain state
    const gdSt = load_feature_state(conn, playerId, "v600_goddomain", () => null);
    const ownedMounts = new Set(Array.isArray(gdSt?.MountList) ? gdSt.MountList.map((m) => toInt(m?.ModelId ?? m?.MountModelId ?? m, 0)) : [26010001]);
    if (!Array.isArray(st.MountExchangeInfo) || !st.MountExchangeInfo[0]?.TargetMountModelId) {
      st.MountExchangeInfo = defaultMountExchange();
    }
    st.MountExchangeInfo = st.MountExchangeInfo.map((m) => {
      const baseId = toInt(m.BaseMountModelId, 26010001);
      const tgtId = toInt(m.TargetMountModelId, 26010002);
      const exId = toInt(m.ExchangeId ?? m.Id, 1);
      return {
        ...m,
        ExchangeId: exId,
        Id: exId,
        BaseMountModelId: baseId,
        TargetMountModelId: tgtId,
        Price: Math.max(1, toInt(m.Price, 100)),
        Discount: Math.max(1, Number(m.Discount || 1)),
        IsHaveBaseMount: (ownedMounts.has(baseId) || temp_unlimited_config.is_unlimited()) ? 1 : toInt(m.IsHaveBaseMount, 0),
        IsHaveTargetMount: ownedMounts.has(tgtId) || toInt(m.BuyCount, 0) > 0 ? 1 : 0,
      };
    });
    if (!Array.isArray(st.ChipBuyInfo) || !Array.isArray(st.ChipBuyInfo[0]?.Reward)) {
      st.ChipBuyInfo = defaultChipBuy();
    } else {
      const existingModels = new Set();
      let maxBuyId = 0;
      for (const item of st.ChipBuyInfo) {
        const bid = toInt(item?.BuyId ?? item?.Id, 0);
        if (bid > maxBuyId) maxBuyId = bid;
        const mid = toInt(item?.Reward?.[0]?.ModelId, 0);
        if (mid > 0) existingModels.add(mid);
      }
      for (const defItem of defaultChipBuy()) {
        const defMid = toInt(defItem?.Reward?.[0]?.ModelId, 0);
        if (defMid > 0 && !existingModels.has(defMid)) {
          maxBuyId += 1;
          st.ChipBuyInfo.push({ ...defItem, BuyId: maxBuyId, Id: maxBuyId });
          existingModels.add(defMid);
        }
      }
    }
    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok(st);
    }
    if (method === "buychip") {
      const id = toInt(arg(data, 0, 0), 0);
      const entry = st.ChipBuyInfo.find((c) => toInt(c.BuyId ?? c.Id, 0) === id);
      if (!entry) return err("Gói mua Chip không tồn tại");
      const maxCnt = Math.max(1, toInt(entry.MaxCount, 10));
      if (!temp_unlimited_config.is_unlimited() && toInt(entry.BuyCount, 0) >= maxCnt) {
        return err("Đã đạt giới hạn mua gói Chip này");
      }
      const scoreCost = Math.max(1, Math.round(toInt(entry.Price, 50) * Number(entry.Discount || 1)));
      if (!temp_unlimited_config.is_unlimited() && st.ActivityInfo.Score < scoreCost) {
        return err("Không đủ điểm tích lũy để mua");
      }
      if (!temp_unlimited_config.is_unlimited()) {
        st.ActivityInfo.Score -= scoreCost;
      }
      entry.BuyCount = toInt(entry.BuyCount, 0) + 1;
      const chipSpec = Array.isArray(entry.Reward) && entry.Reward[0] ? entry.Reward[0] : { ResourceTypeSub: 2801, ModelId: 28010001, Count: 1 };
      const reward = { Chip: [{ ChipModelId: chipSpec.ModelId || 28010001, Num: chipSpec.Count || 1 }] };
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok({ ...st, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "exchange") {
      const id = toInt(arg(data, 0, 0), 0);
      const entry = st.MountExchangeInfo.find((m) => toInt(m.ExchangeId ?? m.Id, 0) === id);
      if (!entry) return err("Gói đổi tọa kỵ không tồn tại");
      if (entry.IsHaveTargetMount === 1) return err("Bạn đã sở hữu tọa kỵ này");
      if (!temp_unlimited_config.is_unlimited() && entry.IsHaveBaseMount === 0) return err("Bạn chưa có tọa kỵ điều kiện");
      const scoreCost = Math.max(1, Math.round(entry.Price * Number(entry.Discount || 1)));
      if (!temp_unlimited_config.is_unlimited() && st.ActivityInfo.Score < scoreCost) {
        return err("Không đủ điểm để đổi tọa kỵ");
      }
      if (!temp_unlimited_config.is_unlimited()) {
        st.ActivityInfo.Score -= scoreCost;
      }
      entry.BuyCount = toInt(entry.BuyCount, 0) + 1;
      entry.IsHaveTargetMount = 1;
      const nextGd = gdSt && typeof gdSt === "object" ? gdSt : { MountList: [{ ModelId: 26010001, Lv: 1 }] };
      if (!Array.isArray(nextGd.MountList)) nextGd.MountList = [];
      if (!nextGd.MountList.some((m) => toInt(m?.ModelId ?? m, 0) === entry.TargetMountModelId)) {
        nextGd.MountList.push({ ModelId: entry.TargetMountModelId, Lv: 1 });
        save_feature_state(conn, playerId, "v600_goddomain", nextGd);
      }
      save_feature_state(conn, playerId, "v600_mount_exchange", st);
      return ok({ ActivityInfo: st.ActivityInfo, MountExchangeInfo: st.MountExchangeInfo });
    }
  }

  if (key.startsWith("timedscorenew.")) {
    const method = key.split(".")[1];
    const buildDefaultDailyRelation = () => {
      const tierTemplates = rewardTable(conn, "score.rank", {});
      const rel = {};
      for (let day = 1; day <= 7; day++) {
        rel[String(day)] = tierTemplates.map((t) => ({
          Days: day,
          RankMin: t.RankMin,
          RankMax: t.RankMax,
          Reward: t.Reward,
        }));
      }
      return rel;
    };
    const buildDefaultBoxRewards = () => {
      const boxTemplates = rewardTable(conn, "score.box", {});
      const map = {};
      for (let day = 1; day <= 7; day++) {
        map[String(day)] = boxTemplates.map((b) => ({ Num: b.Num, Reward: b.Reward }));
      }
      return map;
    };
    const buildDefaultTotalRelation = () => rewardTable(conn, "score.total", {});

    const st = load_feature_state(conn, playerId, "v600_score_new", () => ({
      Info: { Score: 0, DailyScore: 0, Reward: "", EndDate: now + 7 * 86400 },
      DailyRelation: buildDefaultDailyRelation(),
      Reward: buildDefaultBoxRewards(),
      Relation: buildDefaultTotalRelation(),
      DailyRank: [],
      Rank: [],
      MyRank: 1,
    }));

    // Normalize/migrate existing saved states so IntegralRankingScene.lua never hits nil RankMin/RankMax/Reward/MyRank
    if (!st.Info || typeof st.Info !== "object") {
      st.Info = { Score: 0, DailyScore: 0, Reward: "", EndDate: now + 7 * 86400 };
    }
    st.Info.Score = Math.max(0, toInt(st.Info.Score, 0));
    st.Info.DailyScore = Math.max(0, toInt(st.Info.DailyScore, 0));
    if (typeof st.Info.Reward !== "string") {
      const legacyDraw = Array.isArray(st.Info.DrawList)
        ? st.Info.DrawList.map((n) => toInt(n, 0)).filter((n) => n > 0)
        : [];
      st.Info.Reward = [...new Set(legacyDraw)].join(",");
    }
    st.Info.EndDate = scheduledEnd(conn, 11201, st.Info.EndDate, now);

    st.DailyRelation = buildDefaultDailyRelation();
    st.Reward = buildDefaultBoxRewards();
    st.Relation = buildDefaultTotalRelation();

    const { list: dailyRankList } = buildSharedRankList(conn, "shared_score_new_daily", playerId, st.Info.DailyScore);
    const { list: totalRankList, myRank } = buildSharedRankList(conn, "shared_score_new_total", playerId, st.Info.Score);
    st.DailyRank = dailyRankList;
    st.Rank = totalRankList;
    st.MyRank = toInt(typeof myRank === "object" && myRank !== null ? myRank.Rank : myRank, 0);

    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_score_new", st);
      return ok(st);
    }
    if (method === "getreward") {
      // IntegralRankingScene.lua:849 passes {mActivityId, num}
      const rawA0 = toInt(arg(data, 0, 1), 1);
      const day = rawA0 >= 1 && rawA0 <= 7 ? rawA0 : Math.max(1, Math.min(7, toInt(st.Info.Day, 1)));
      const num = toInt(arg(data, 1, 0), 0);
      const dayBoxes = st.Reward[String(day)] || st.Reward["1"] || [];
      const boxCfg = dayBoxes.find((b) => toInt(b.Num, 0) === num) || null;
      if (!boxCfg || num <= 0) {
        return err("Mốc thưởng tích điểm không hợp lệ");
      }
      if (!temp_unlimited_config.is_unlimited() && toInt(st.Info.Score, 0) < num && toInt(st.Info.DailyScore, 0) < num) {
        return err("Chưa đủ điểm tích lũy để nhận mốc thưởng này");
      }
      const claimed = new Set(String(st.Info.Reward || "").split(",").filter(Boolean));
      if (claimed.has(String(num))) return err("Phần thưởng mốc tích điểm này đã nhận");
      claimed.add(String(num));
      st.Info.Reward = [...claimed].join(",");
      const reward = rewardOrFallback(boxCfg.Reward, buildBasicReward(20000, 16050001, 10, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_score_new", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("timespalacetreasures.")) {
    const method = key.split(".")[1];
    // Aligned to exact SKU CP tiers: 6 (20k), 30 (50k), 98 (100k)
    const defaultPalaceCfg = () => rewardTable(conn, "palace.shop", { now });
    const st = load_feature_state(conn, playerId, "v600_palace_treasures", () => ({
      ChargeMoney: 0,
      Config: defaultPalaceCfg(),
    }));
    const chargeState = load_feature_state(conn, playerId, "timed_charge", () => ({ ChargeNum: 0 }));
    const realCharge = temp_unlimited_config.is_unlimited()
      ? Math.max(100, toInt(chargeState?.ChargeNum, 0))
      : toInt(chargeState?.ChargeNum, 0);
    st.ChargeMoney = realCharge;
    const savedConfig = Array.isArray(st.Config) ? st.Config : [];
    const palaceEnd = scheduledEnd(conn, 8500, 0, now);
    st.Config = defaultPalaceCfg().map((cfg) => {
      const saved = savedConfig.find((row) => toInt(row?.Id, 0) === cfg.Id);
      const needVal = toInt(cfg.ChargeMoney ?? cfg.NeedCharge, 10);
      const resStr = String(cfg.GetResource || cfg.Reward || "1111,0,200");
      return {
        ...cfg,
        NeedCharge: needVal,
        ChargeMoney: needVal,
        Reward: resStr,
        GetResource: resStr,
        EndDate: palaceEnd,
        IsReceive: toInt(saved?.IsReceive, 0) === 2 ? 2 : (realCharge >= needVal ? 1 : 0),
      };
    });
    if (method === "getinfo") return ok(st);
    if (method === "receive") {
      const id = toInt(arg(data, 1, 1), 1);
      const cfg = (st.Config || []).find((c) => toInt(c.Id, 0) === id);
      if (!cfg) return err("Gói kho báu không tồn tại");
      if (toInt(cfg.IsReceive, 0) === 2) return err("Bạn đã nhận phần thưởng này rồi");
      if (toInt(cfg.IsReceive, 0) !== 1) return err("Chưa đủ mốc nạp để nhận thưởng");
      const buyCost = Math.max(0, toInt(cfg.BuyNum, 0));
      let spendAv = {};
      if (buyCost > 0 && !temp_unlimited_config.is_unlimited()) {
        const [okSp, spAv] = spend_currency(conn, playerId, "diamond", buyCost);
        if (!okSp) return err(`Không đủ ${buyCost} Kim Cương để mua gói kho báu`);
        spendAv = spAv || {};
      }
      cfg.IsReceive = 2;
      const reward = rewardOrFallback(cfg.GetResource || cfg.Reward, buildBasicReward(30000, 16050001, 20, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      mergeAvatarDiff(av, spendAv);
      const activeIds = new Set(st.Config.map((row) => row.Id));
      const hiddenClaims = savedConfig.filter((row) =>
        toInt(row?.IsReceive, 0) === 2 && !activeIds.has(toInt(row?.Id, 0)),
      );
      save_feature_state(conn, playerId, "v600_palace_treasures", {
        ...st,
        Config: [...st.Config, ...hiddenClaims],
      });
      return ok({ BaseGetGameResourceList: [reward], Config: st.Config }, av);
    }
  }

  if (key.startsWith("timedbuf.")) {
    const method = key.split(".")[1];
    const p = getPlayerRow(conn, playerId);
    const defaultRelation = () => rewardTable(conn, "buf.online", {});
    const chargeVal = Math.max(100, toInt(p.vip, 0) * 100);
    const defaultInfo = () => [
      { Id: 1, Online: 30, Charge: chargeVal, RewardId: "" },
      { Id: 2, Online: 60, Charge: chargeVal, RewardId: "" },
      { Id: 3, Online: 120, Charge: chargeVal, RewardId: "" },
    ];
    const st = load_feature_state(conn, playerId, "v600_timed_buf", () => ({
      Info: defaultInfo(),
      Relation: defaultRelation(),
    }));

    st.Relation = defaultRelation();

    const legacyClaimed =
      !Array.isArray(st.Info) && st.Info && Array.isArray(st.Info.ClaimedIds)
        ? st.Info.ClaimedIds.map((x) => toInt(x, 0)).filter((x) => x >= 1 && x <= 3)
        : [];
    if (!Array.isArray(st.Info) || st.Info.length === 0) {
      st.Info = defaultInfo();
      if (legacyClaimed.length > 0) {
        st.Info[st.Info.length - 1].RewardId = [...new Set(legacyClaimed)].join(",");
      }
    } else {
      const minOnlineByDay = [30, 60, 120];
      st.Info = st.Info.slice(0, 3).map((entry, idx) => ({
        Id: idx + 1,
        Online: Math.max(minOnlineByDay[idx] || 30, toInt(entry?.Online, minOnlineByDay[idx] || 30)),
        Charge: Math.max(chargeVal, toInt(entry?.Charge, chargeVal)),
        RewardId: entry?.RewardId === null || entry?.RewardId === undefined ? "" : String(entry.RewardId),
      }));
    }

    if (method === "getinfo") {
      save_feature_state(conn, playerId, "v600_timed_buf", st);
      return ok({ Info: st.Info, Relation: st.Relation });
    }
    if (method === "reward") {
      const rawA0 = toInt(arg(data, 0, 1), 1);
      const buffId = toInt(arg(data, 1, 0), 0);
      const relCfg = st.Relation.find((r) => toInt(r.BufId, 0) === buffId);
      if (!relCfg) {
        return err("Mốc thưởng năng động không hợp lệ");
      }
      const targetEntry = st.Info.find((entry) => toInt(entry.Id, 0) === rawA0) || st.Info[st.Info.length - 1];
      if (!temp_unlimited_config.is_unlimited() && toInt(targetEntry.Online, 0) < toInt(relCfg.Online, 0)) {
        return err("Chưa đủ thời gian online để nhận thưởng");
      }
      const existingIds = String(targetEntry.RewardId || "").split(",").filter(Boolean);
      if (st.Info.some((entry) => String(entry.RewardId || "").split(",").some((id) => toInt(id, 0) === buffId))) {
        return err("Phần thưởng năng động này đã nhận");
      }
      existingIds.push(String(buffId));
      targetEntry.RewardId = [...new Set(existingIds)].join(",");
      const reward = rewardOrFallback(relCfg.Reward, buildBasicReward(15000, 16050001, 5, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_timed_buf", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
  }

  if (key.startsWith("wechatsign.")) {
    const method = key.split(".")[1];
    const vnDay = new Date((now + 25200) * 1000).getUTCDay();
    const weekday = vnDay === 0 ? 7 : vnDay;
    const weekKey = String(Math.floor((now + 25200) / 86400) - (weekday - 1));
    const defaultRel = rewardTable(conn, "wechat.sign", {});
    const st = load_feature_state(conn, playerId, "v600_wechat_sign", () => ({
      RewardOfWeek: "",
      LastWeekKey: "",
    }));
    const needsWeekKey = !st.LastWeekKey;
    if (!needsWeekKey && String(st.LastWeekKey) !== weekKey) st.RewardOfWeek = "";
    if (Array.isArray(st.RewardOfWeek)) {
      const legacyNums = [];
      st.RewardOfWeek.forEach((v, idx) => {
        if (toInt(v, 0) > 0) legacyNums.push(idx + 1);
      });
      st.RewardOfWeek = legacyNums.join(",");
    }
    const rewardSet = new Set(String(st.RewardOfWeek || "").split(",").map((x) => toInt(x, 0)).filter((x) => x >= 1 && x <= 7));
    const canReward = !rewardSet.has(weekday);
    if (method === "getinfo") {
      if (needsWeekKey && rewardSet.size > 0) {
        st.LastWeekKey = weekKey;
        save_feature_state(conn, playerId, "v600_wechat_sign", st);
      }
      return ok({
        IsBound: true,
        IsCanReward: canReward,
        RewardOfWeek: [...rewardSet].sort((a, b) => a - b).join(","),
        Relation: defaultRel,
      });
    }
    if (method === "reward") {
      if (!canReward) return err("Hôm nay bạn đã nhận quà điểm danh rồi");
      rewardSet.add(weekday);
      st.LastWeekKey = weekKey;
      st.RewardOfWeek = [...rewardSet].sort((a, b) => a - b).join(",");
      const dayRel = defaultRel.find((r) => r.Id === weekday) || defaultRel[0];
      const reward = rewardOrFallback(dayRel.Reward, buildBasicReward(10000, 16050001, 5, 1605));
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_wechat_sign", st);
      return ok({
        IsBound: true,
        IsCanReward: false,
        RewardOfWeek: st.RewardOfWeek,
        Relation: defaultRel,
        BaseGetGameResourceList: [reward],
      }, av);
    }
  }

  if (key === "customer.getinfo") {
    return ok({ Link: "" });
  }

  if (key === "svip.commitqq") {
    const qq = toStr(arg(data, 0, ""));
    const wallet = load_feature_state(conn, playerId, "v600_wallet", () => ({}));
    wallet.SvipState = 1;
    wallet.SvipContact = qq;
    save_feature_state(conn, playerId, "v600_wallet", wallet);
    return ok({ SvipState: 1 }, { SvipState: 1 });
  }

  if (key === "goods.goodsvoucherconfigitem") {
    const modelId = toInt(arg(data, 1, 0), 0);
    return ok({ GoodsModelId: modelId, Status: 2, Crdate: now, Value: 100 });
  }



  if (key === "gddh.onekeychallenge") {
    const state = load_feature_state(conn, playerId, "gddh", () => ({}));
    const unlimited = temp_unlimited_config.is_unlimited();
    // Hồi lượt tự nhiên (1 lượt/giờ, tối đa 10) giống màn hình hiển thị; trước đây đọc số lượt cũ chưa hồi nên báo hết lượt dù UI hiện 10/10.
    if (!unlimited) {
      const nowSecG = Math.floor(Date.now() / 1000);
      let curRc = toInt(state.RankCount, 10);
      if (curRc < 10) {
        const lastRec = toInt(state.LastRecoveTime, nowSecG);
        const rec = Math.floor(Math.max(0, nowSecG - lastRec) / 3600);
        if (rec > 0) {
          curRc = Math.min(10, curRc + rec);
          state.LastRecoveTime = lastRec + rec * 3600;
          state.RankCount = curRc;
        }
      }
    }
    let n = unlimited ? 5 : Math.max(0, toInt(state.RankCount, 10));
    if (n <= 0) return err("Không đủ lượt khiêu chiến Võ Đấu");

    let staAv = {};
    if (!unlimited) {
      const row = conn.execute("SELECT sta FROM players WHERE player_id = ?", [playerId]).fetchone();
      n = Math.min(n, Math.floor(toInt(row?.sta, 0) / 2));
      if (n <= 0) return err("Không đủ Tinh lực để khiêu chiến Võ Đấu");
      const [okSta, spentAv] = spend_currency(conn, playerId, "sta", 2 * n);
      if (!okSta) return err("Không đủ Tinh lực để khiêu chiến Võ Đấu");
      staAv = spentAv;
    }

    const addIntegral = 10 * n;
    state.Integral = toInt(state.Integral, 100) + addIntegral;
    state.GDDHCoin = toInt(state.GDDHCoin, 500) + timesNum(2 * n, welfareTimes(conn, 4414));
    if (!unlimited) {
      const before = toInt(state.RankCount, 10);
      if (before >= 10 && before - n < 10) state.LastRecoveTime = Math.floor(Date.now() / 1000);
      state.RankCount = before - n;
    }

    const vnDay = Math.floor((Math.floor(Date.now() / 1000) + 25200) / 86400);
    if (toInt(state.DailyAttackDay, 0) !== vnDay) {
      state.DailyAttackDay = vnDay;
      state.DailyAttackCount = 0;
      state.DailyAttackRewarded = [];
      state.ClaimedRewardIds = [];
    }

    state.DailyAttackCount = toInt(state.DailyAttackCount, 0) + n;
    state.PerRankCount = state.DailyAttackCount;
    if (!Array.isArray(state.DailyAttackRewarded)) state.DailyAttackRewarded = [];
    if (!Array.isArray(state.ClaimedRewardIds)) state.ClaimedRewardIds = [];
    const milestones = [5, 15, 25];
    for (const id of milestones) {
      if (state.DailyAttackCount >= id && !state.DailyAttackRewarded.includes(id)) {
        state.DailyAttackRewarded.push(id);
      }
    }
    state.ReceiveIdList = milestones.filter(
      (id) => state.DailyAttackCount >= id && !state.ClaimedRewardIds.includes(id)
    );
    save_feature_state(conn, playerId, "gddh", state);

    return ok({
      IntervalNum: addIntegral,
      // Trả số trận thực tế cho bộ đếm nhiệm vụ ngày
      FightCount: n,
      AddIntegral: addIntegral,
      RankCount: state.RankCount,
      ReceiveIdList: state.ReceiveIdList,
      BaseGetGameResourceList: [],
    }, { ...(staAv || {}), GDDHCoin: state.GDDHCoin });
  }

  if (key === "pvpinter.getslotformations" || key === "pvpinter.formation" || key === "slot.getslotformations") {
    const targetId = arg(data, 0, playerId);
    const formation = _build_remote_formation(conn, playerId, targetId, ctx) || {};
    const playerInfo = formation.PlayerInfo && typeof formation.PlayerInfo === "object"
      ? { ...formation.PlayerInfo, Vip: toInt(formation.PlayerInfo.Vip, 0) }
      : { PlayerId: String(targetId || playerId), Vip: 0, Lv: 1, FAP: 10000 };
    const safeFormation = { ...formation, PlayerInfo: playerInfo };
    return ok({
      ...safeFormation,
      Formation: safeFormation,
      Vip: playerInfo.Vip,
      SkillInfos: safeFormation.SkillInfos || [],
      CombatPet: safeFormation.CombatPet || null,
    });
  }

  if (key === "redbag.getranklist") {
    return ok(buildRankList(conn, playerId, 500));
  }

  if (key === "xhzw.xhzwalterluckforonekey") {
    const vnDay = Math.floor((Math.floor(Date.now() / 1000) + 25200) / 86400);
    const xhSt = load_feature_state(conn, playerId, "v600_xhzw_onekey", () => ({ Day: 0, Count: 0 }));
    const usedToday = toInt(xhSt.Day, 0) === vnDay ? toInt(xhSt.Count, 0) : 0;
    if (usedToday >= 5) return err("Đã đạt giới hạn lượt đổi vận hôm nay");
    xhSt.Day = vnDay;
    xhSt.Count = usedToday + 1;
    save_feature_state(conn, playerId, "v600_xhzw_onekey", xhSt);
    const reward = buildBasicReward(20000, 16050001, 5, 1605);
    const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
    // Màn Ước chỉ có 6 lá (XhzwLipRelation 1..6): đổi nhanh = lên 6 lá và lưu vào state chung.
    const wish = load_feature_state(conn, playerId, "xhzw", () => ({}));
    const oldLip = toInt(wish.LipNum, 0);
    const diff = Math.max(1, 6 - oldLip);
    const lifeAlt = toInt(wish.LifeAlterCount ?? wish.TotalAlterCount, 0) + diff;
    wish.LipNum = 6;
    wish.PerIntegral = 20;
    wish.LifeAlterCount = lifeAlt;
    save_feature_state(conn, playerId, "xhzw", wish);
    return ok({
      Integral: toInt(wish.Integral, 0),
      PerIntegral: 20,
      AlterCount: toInt(wish.AlterCount, 0),
      TotalAlterCount: toInt(wish.TotalAlterCount, 0),
      LipNum: 6,
      BaseGetGameResourceList: [reward],
    }, av);
  }

  if (key === "player.beat") {
    return ok({ TimeTick: now });
  }

  return null;
}


// ============================================================================
// 9. FAIRPVP (VẠN CỔ ĐẠI HỘI)
// ============================================================================

const FAIRPVP_REPLAY_CACHE = new Map();
const FAIRPVP_REPLAY_MAX = 100;
function cacheFairPvpReplay(fightId, fightJson) {
  if (!fightId || !fightJson) return;
  if (FAIRPVP_REPLAY_CACHE.has(fightId)) FAIRPVP_REPLAY_CACHE.delete(fightId);
  FAIRPVP_REPLAY_CACHE.set(fightId, fightJson);
  while (FAIRPVP_REPLAY_CACHE.size > FAIRPVP_REPLAY_MAX) {
    const oldest = FAIRPVP_REPLAY_CACHE.keys().next().value;
    FAIRPVP_REPLAY_CACHE.delete(oldest);
  }
}

function fairPvpSyncRewardState(st) {
  if (!Array.isArray(st.ClaimedBoxes)) {
    st.ClaimedBoxes = String(st.RewardState || "").split(",").map((s) => toInt(s, 0)).filter((n) => n > 0);
  }
  const boxTbl = getLuaItems("FairpvpBoxRelation.lua");
  const winNum = toInt(st.WinNum, 0);
  const avail = Object.keys(boxTbl || {})
    .map((k) => toInt(boxTbl[k]?.winNum ?? k, 0))
    .filter((n) => n > 0 && n <= winNum && !st.ClaimedBoxes.includes(n))
    .sort((a, b) => a - b);
  st.RewardState = avail.join(",");
}

// Hỗ trợ lấy xếp hạng Vạn Cổ Đại Hội theo mùa giải
function fairPvpRank(conn, playerId, st) {
  const s = fairSeason.loadFairSeason(conn);
  if (s.Played && s.Played[playerId]) {
    upsertSharedRank(conn, "v600_fairpvp_rank", playerId, st.Point, { WinNum: st.WinNum });
  }
  const board = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_fairpvp_rank", () => ({ Entries: {} }));
  const list = fairSeason.fairRows(board, s);
  const myRank = list.find((r) => toStr(r.PlayerId) === toStr(playerId)) || {
    ...getPlayerRankEntry(conn, playerId, 0, st.Point),
    WinNum: 0,
    WinRatio: 0
  };
  return { list, myRank, season: s };
}

// Chấm kết quả trận Vạn Cổ Đại Hội đang dở dang theo kết quả từ judge hoặc dự đoán
function fairPvpSettle(conn, playerId, st, now) {
  if (!st?.Pending) return null;
  const pendingId = st.Pending;
  st.Pending = "";
  const row = (st.Reports || []).find((r) => String(r?.FightId || r?.BattleReportId || r?.Id || "") === pendingId);
  if (!row) return null;

  const v = globalThis.__INU_PVP_JUDGE__?.verdict(playerId, "fairpvp") ?? null;
  const win = v === 0 || v === 1 ? v : (row.Predicted === 1 ? 1 : 0);
  const cfg = getLuaSingleCfg("FairpvpConfig.lua");
  const winPts = Math.max(1, toInt(cfg.personalWinPoint, 10));
  const losePts = Math.abs(toInt(cfg.personalDefeatPoint, -10)) || 10;
  const scoreChange = win === 1 ? winPts : -losePts;

  row.FightResult = win;
  row.GameResult = win;
  row.IsWin = win;
  row.PointChange = scoreChange;
  row.ChangeScore = scoreChange;
  delete row.Predicted;
  row.Settled = 1;

  const vnDay = (t) => Math.floor((toInt(t, 0) + 7 * 3600) / 86400);
  if (win === 1 && vnDay(row.Time) === vnDay(now)) {
    st.WinNum = toInt(st.WinNum, 0) + 1;
  }
  fairPvpSyncRewardState(st);
  st.Point = Math.max(0, toInt(st.Point, 1000) + scoreChange);
  st.SeasonFightScore = st.Point;
  fairSeason.notePlayed(conn, playerId, win === 1);
  st.Rank = fairPvpRank(conn, playerId, st).myRank.Rank;
  save_feature_state(conn, playerId, "v600_fairpvp", st);
  return row;
}

function handleFairPvp(conn, playerId, module, method, data, ctx) {
  const now = nowTs();
  const defaultHeroPool = [
    12011004, 12012005, 12013005, 12011003, 12012004, 12011002,
    12012003, 12013003, 12013004, 12011005, 12011006, 12011007,
  ];
  const st = load_feature_state(conn, playerId, "v600_fairpvp", () => ({
    State: 0,
    FightCount: 10,
    ChallengeNum: 0,
    BuyCount: 0,
    WinNum: 0,
    Point: 1000,
    Rank: 1,
    RewardState: "",
    SeasonEndTime: now + 7 * 86400,
    HeroModelIdInfo: defaultHeroPool,
    FairpvpFormationInfo: {
      Formation1: 12011002,
      Formation2: 12011003,
      Formation3: 12011004,
      Formation4: 12012005,
      Formation5: 12013005,
      Formation6: 12012004,
      FashionModelId: 19010009,
    },
    Reports: [],
  }));
  if (st.ChallengeNum === undefined || st.ChallengeNum === null) st.ChallengeNum = 0;
  if (st.BuyCount === undefined || st.BuyCount === null) st.BuyCount = 0;
  if (fairArena.upgradeDefault(st)) {
    save_feature_state(conn, playerId, "v600_fairpvp", st);
  }
  const fs = fairSeason.syncFairSeason(conn, now);
  if (st.Season !== fs.Season) {
    st.Season = fs.Season;
    st.Point = 1000;
    st.SeasonFightScore = 1000;
    if (st.Pending) {
      st.Reports = (st.Reports || []).filter((r) => toStr(r?.FightId) !== toStr(st.Pending));
      st.Pending = "";
    }
    save_feature_state(conn, playerId, "v600_fairpvp", st);
  }
  st.SeasonEndTime = fairSeason.seasonEnd(fs.Season);
  const _fpDay = Math.floor((now + 7 * 3600) / 86400);
  if (st.DayKey !== _fpDay) {
    st.DayKey = _fpDay;
    st.ChallengeNum = 0;
    st.BuyCount = 0;
    st.WinNum = 0;
    st.RewardState = "";
    st.ClaimedBoxes = [];
    st.State = 0;
    save_feature_state(conn, playerId, "v600_fairpvp", st);
  }
  fairPvpSyncRewardState(st);
  if (module === "fairpvp" && (method === "getfairpvpdata" || method === "match" || method === "drawchallengereward")) {
    fairPvpSettle(conn, playerId, st, now);
  }
  const _fpCfg0 = getLuaSingleCfg("FairpvpConfig.lua");
  const _fpDefaultCnt = Math.max(1, toInt(_fpCfg0.challengeNum, 10));
  st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
  st.SeasonFightScore = toInt(st.Point, 1000);
  if (!Array.isArray(st.HeroModelIdInfo) || st.HeroModelIdInfo.length === 0) {
    st.HeroModelIdInfo = defaultHeroPool;
  }

  if (module === "fairpvp") {
    if (method === "getfairpvpdata") {
      const { myRank } = fairPvpRank(conn, playerId, st);
      st.Rank = myRank.Rank;
      st.SeasonFightScore = toInt(st.Point, 1000);
      st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok(st);
    }
    if (method === "buycount") {
      const cnt = Math.max(1, Math.min(20, toInt(arg(data, 0, 1), 1)));
      const fpCfg = getLuaSingleCfg("FairpvpConfig.lua");
      const [okSpend, spendAv, spendErr] = spend_resource_str(
        conn,
        playerId,
        String(fpCfg.addChallengeNum || "1111,0,500"),
        ctx,
        cnt,
      );
      if (!okSpend) return err(spendErr || "Kim Cương không đủ để mua lượt Vạn Cổ Đại Hội");
      st.BuyCount = toInt(st.BuyCount, 0) + cnt;
      st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ BuyCount: st.BuyCount, FightCount: st.FightCount }, spendAv);
    }
    if (method === "match") {
      if (fairSeason.fairLocked(now)) {
        return err("Mùa này đã chốt lúc 23 giờ, mùa mới mở lúc 0 giờ");
      }
      if (!temp_unlimited_config.is_unlimited() && toInt(st.FightCount, 0) <= 0) {
        return err("Đã hết lượt khiêu chiến Vạn Cổ Đại Hội");
      }
      const fightId = nextNumericEntityId("88");
      const { list, season } = fairPvpRank(conn, playerId, st);
      const sharedList = [...list];
      if (sharedList.length < 5 && season.Last) {
        for (const r of season.Last) {
          if (!sharedList.some((it) => toStr(it.PlayerId) === toStr(r.PlayerId))) {
            sharedList.push({ ...r, Score: 1000 });
          }
        }
      }
      const oppPick = fairArena.pickNear(sharedList, toInt(st.Point, 1000), playerId);
      const isFixture = !oppPick;
      const fixtures = rank_fixtures();
      const opp = oppPick || fixtures[Math.floor(Math.random() * fixtures.length)] || fixtures[0];

      const allowed = st.HeroModelIdInfo;
      const npc = getLuaItems("FairpvpHeroNpc.lua") || {};
      const camp = getLuaItems("FairpvpCampAttr.lua") || {};
      const models = HERO_MODELS;

      const myIds = fairArena.fairIds(st.FairpvpFormationInfo, allowed, npc);
      const oppSt = isFixture ? null : load_feature_state(conn, String(opp.PlayerId), "v600_fairpvp", () => null);
      if (oppSt) fairArena.upgradeDefault(oppSt);
      const foeIds = isFixture
        ? fairArena.randomIds(allowed, npc, Math.random)
        : fairArena.fairIds(oppSt?.FairpvpFormationInfo, allowed, npc);

      const fightObj = fairArena.buildFairFight(myIds, foeIds, { models, npc, camp, rnd: Math.random });
      globalThis.__INU_PVP_JUDGE__?.start(playerId, "fairpvp", fightObj, fightObj.IsWinFight);

      const oppFap = isFixture ? Math.max(12000, toInt(opp?.FAP, 18000)) : toInt(opp?.FAP, 18000);
      const oppHead = toInt(opp?.HeadImageId, 12012005) || 12012005;
      const oppZone = String(opp?.ServerName || opp?.Zone || "S1");
      const oppScore = toInt(opp?.Score ?? opp?.Point, 200);

      st.State = 0;
      st.ChallengeNum = toInt(st.ChallengeNum, 0) + 1;
      st.FightCount = Math.max(0, toInt(st.BuyCount, 0) + (_fpDefaultCnt - toInt(st.ChallengeNum, 0)));
      st.Pending = fightId;

      const reportRow = {
        Id: fightId,
        FightId: fightId,
        BattleReportId: fightId,
        TargetId: opp.PlayerId,
        TargetName: opp.Name,
        TargetLv: toInt(opp.Lv, 50),
        TargetHeadImageId: oppHead,
        TargetFashionModelId: toInt(opp?.FashionModelId, 0),
        TargetZone: oppZone,
        TargetBeforeSeasonFightScore: oppScore,
        FAP: oppFap,
        FightResult: 0,
        GameResult: 0,
        IsWin: 0,
        PointChange: 0,
        ChangeScore: 0,
        Predicted: fightObj.IsWinFight,
        Time: now,
      };
      cacheFairPvpReplay(fightId, JSON.stringify(fightObj));
      st.Reports.unshift(reportRow);
      if (st.Reports.length > 20) st.Reports = st.Reports.slice(0, 20);
      st.Reports = st.Reports.map((r) => {
        if (!r || typeof r !== "object" || !("FightInfoJson" in r)) return r;
        const { FightInfoJson, ...rest } = r;
        return rest;
      });
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      const matchPushData = JSON.stringify({
        BattleReportId: fightId,
        TargetId: opp.PlayerId,
        TargetName: opp.Name,
        TargetLv: toInt(opp.Lv, 50),
        TargetHeadImageId: oppHead,
        TargetFashionModelId: toInt(opp?.FashionModelId, 0),
        TargetZone: oppZone,
        TargetBeforeSeasonFightScore: oppScore,
      });
      return ok({
        State: 2,
        FightId: fightId,
        BattleReportId: fightId,
        ChallengeNum: st.ChallengeNum,
        FightCount: st.FightCount,
        Point: st.Point,
        SeasonFightScore: st.SeasonFightScore,
        WinNum: st.WinNum,
        MatchPushData: matchPushData,
      });
    }
    if (method === "cancelmatch") {
      st.State = 0;
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ State: 0 });
    }
    if (method === "getfightinfo") {
      const reqFightId = toStr(arg(data, 0, ""));
      if (st.Pending && st.Pending === reqFightId) {
        fairPvpSettle(conn, playerId, st, now);
      }
      const saved = reqFightId
        ? (st.Reports || []).find((r) => String(r?.FightId || r?.BattleReportId || r?.Id || "") === reqFightId)
        : null;
      if (!saved) return err("Không tìm thấy báo cáo Vạn Cổ Đại Hội");
      const fightJson = FAIRPVP_REPLAY_CACHE.get(reqFightId) || saved.FightInfoJson || "";
      if (!fightJson) return err("Bản phát lại Vạn Cổ Đại Hội không còn khả dụng");
      const gameResult = toInt(saved.GameResult ?? saved.FightResult, 0);
      const changeScore = toInt(saved.ChangeScore ?? saved.PointChange, 0);
      return ok({
        FightInfo: fightJson,
        ChangeScore: changeScore,
        GameResult: gameResult,
        IsWinFight: gameResult,
      });
    }
    if (method === "getreportlist") {
      const safeReports = (st.Reports || [])
        .filter((r) => !st.Pending || String(r?.FightId || r?.BattleReportId || r?.Id || "") !== String(st.Pending))
        .map(({ FightInfoJson, ...rest }) => rest);
      return ok({ FightLog: safeReports, ReportList: safeReports });
    }
    if (method === "drawchallengereward") {
      const winNum = toInt(arg(data, 0, 1), 1);
      if (st.ClaimedBoxes.includes(winNum)) return err("Rương thưởng thắng Vạn Cổ Đại Hội này đã nhận");
      const boxTbl = getLuaItems("FairpvpBoxRelation.lua");
      const boxRow = boxTbl[String(winNum)] || null;
      if (!boxRow || !boxRow.reward) return err("Mốc phần thưởng không tồn tại");
      const needWins = toInt(boxRow.winNum ?? boxRow.ID ?? winNum, winNum);
      if (toInt(st.WinNum, 0) < needWins) return err("Chưa đạt đủ số trận thắng để nhận rương này");
      const reward = rewardOrFallback(boxRow.reward, null);
      if (!reward) return err("Phần thưởng cấu hình không hợp lệ");
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      st.ClaimedBoxes.push(winNum);
      fairPvpSyncRewardState(st);
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ RewardState: st.RewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getfairpvpranktotalpage") {
      const tag = toInt(arg(data, 0, 0), 0);
      let list = [];
      let myRank = null;
      if (tag === 1) {
        const s = fairSeason.loadFairSeason(conn);
        list = s.Last || [];
        myRank = list.find((r) => toStr(r.PlayerId) === toStr(playerId)) || null;
      } else {
        const res = fairPvpRank(conn, playerId, st);
        list = res.list;
        myRank = res.myRank;
      }
      return ok({ MyRank: myRank || { Rank: 0 }, TotalPage: Math.ceil(list.length / 20) });
    }
    if (method === "getfairpvprankdata") {
      const page = Math.max(1, toInt(arg(data, 0, 1), 1));
      const tag = toInt(arg(data, 1, 0), 0);
      let list = [];
      if (tag === 1) {
        const s = fairSeason.loadFairSeason(conn);
        list = s.Last || [];
      } else {
        list = fairPvpRank(conn, playerId, st).list;
      }
      const start = (page - 1) * 20;
      return ok({ RankInfo: list.slice(start, start + 20) });
    }
    if (method === "getformationforrank") {
      const targetId = toStr(data.length > 1 ? data[1] : arg(data, 0, playerId));
      if (targetId && targetId !== playerId) {
        const targetSt = load_feature_state(conn, targetId, "v600_fairpvp", () => null);
        if (targetSt?.FairpvpFormationInfo) {
          fairArena.upgradeDefault(targetSt);
          return ok({ Formation: targetSt.FairpvpFormationInfo });
        }
      }
      return ok({ Formation: st.FairpvpFormationInfo });
    }
  }

  if (module === "fairpvpformation") {
    if (method === "changefairpvpformation") {
      const list = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
      const ids = list.slice(0, 6).map((x) => toInt(x, 0));
      const pool = new Set((st.HeroModelIdInfo || []).map((x) => toInt(x, 0)));
      const uniq = new Set(ids);
      if (ids.length !== 6 || uniq.size !== 6 || ids.some((id) => !pool.has(id))) {
        return err("Đội hình không hợp lệ");
      }
      for (let i = 0; i < 6; i++) {
        st.FairpvpFormationInfo[`Formation${i + 1}`] = ids[i];
      }
      st.Arranged = 1;
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ FairpvpFormationInfo: st.FairpvpFormationInfo });
    }
    if (method === "fairpvpformationcombat") {
      const slotId = Math.max(1, Math.min(7, toInt(arg(data, 0, 1), 1)));
      const modelId = toInt(arg(data, 1, 0), 0);
      if (slotId === 7 || modelId >= 19010000) {
        st.FairpvpFormationInfo.FashionModelId = modelId;
      } else {
        const pool = new Set((st.HeroModelIdInfo || []).map((x) => toInt(x, 0)));
        if (!pool.has(modelId)) {
          return err("Tướng này không dùng được ở vị trí đó");
        }
        for (let s = 1; s <= 6; s++) {
          if (s !== slotId && toInt(st.FairpvpFormationInfo[`Formation${s}`], 0) === modelId) {
            return err("Tướng này không dùng được ở vị trí đó");
          }
        }
        st.FairpvpFormationInfo[`Formation${slotId}`] = modelId;
        st.Arranged = 1;
      }
      save_feature_state(conn, playerId, "v600_fairpvp", st);
      return ok({ FairpvpFormationInfo: st.FairpvpFormationInfo });
    }
  }

  return null;
}

// ============================================================================
// 10. UNCHARTED (BÍ CẢNH)
// ============================================================================

function handleUncharted(conn, playerId, module, method, data, ctx) {
  const now = nowTs();
  const p = getPlayerRow(conn, playerId);
  const st = load_feature_state(conn, playerId, "v600_uncharted", () => ({
    Info: {
      MapId: 1,
      Status: 0,
      WinNum: 0,
      Star: 0,
      Lv: 1,
      Reward: "",
      Prestige: 1000,
      FightCount: 10,
      MaxFightCount: 10,
      EndTime: now + 7 * 86400,
    },
    Formation: {
      Formation1: 1, Formation2: 2, Formation3: 3,
      Formation4: 4, Formation5: 5, Formation6: 6,
      Formation7: 7, Formation8: 8, Formation9: 9,
    },
    Attribute: [],
    Reports: [],
    ShopBought: {},
  }));

  // Normalize/hydrate st.Info even on existing saved v600_uncharted states that lack Star/Lv/etc.
  if (!st.Info || typeof st.Info !== "object") st.Info = {};
  const mapItems = getLuaItems("UnchartedMapModel.lua");
  const reqMapId = toInt(st.Info.MapId, 1);
  const validMapId = mapItems[String(reqMapId)] ? reqMapId : 1;
  const mapCfg = mapItems[String(validMapId)] || {};
  const maxStars = Math.max(1, toInt(mapCfg.upLvStarsNum, 5));
  st.Info.MapId = validMapId;
  st.Info.Status = toInt(st.Info.Status, 0);
  st.Info.WinNum = Math.max(0, toInt(st.Info.WinNum, 0));
  st.Info.Star = Math.max(0, Math.min(maxStars, toInt(st.Info.Star, 0)));
  st.Info.Lv = Math.max(1, toInt(st.Info.Lv, validMapId));
  st.Info.Prestige = Math.max(0, toInt(st.Info.Prestige, 1000));
  st.Info.Reward = st.Info.Reward === null || st.Info.Reward === undefined ? "" : String(st.Info.Reward);
  st.Info.FightCount = Math.max(0, toInt(st.Info.FightCount, 10));
  st.Info.MaxFightCount = Math.max(1, toInt(st.Info.MaxFightCount, 10));
  st.Info.EndTime = toInt(st.Info.EndTime, 0) > now ? toInt(st.Info.EndTime, now + 7 * 86400) : now + 7 * 86400;
  const fightDay = Math.floor((now + 7 * 3600) / 86400);
  if (st.Info.FightDay !== fightDay) {
    st.Info.FightDay = fightDay;
    st.Info.FightCount = st.Info.MaxFightCount;
  }
  if (!st.Formation || typeof st.Formation !== "object") {
    st.Formation = {
      Formation1: 1, Formation2: 2, Formation3: 3,
      Formation4: 4, Formation5: 5, Formation6: 6,
      Formation7: 7, Formation8: 8, Formation9: 9,
    };
  }
  if (!Array.isArray(st.Attribute)) st.Attribute = [];
  if (!Array.isArray(st.Reports)) st.Reports = [];
  if (!st.ShopBought || typeof st.ShopBought !== "object") st.ShopBought = {};

  const loadSharedTerritories = () => {
    const shared = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", () => ({ Maps: {} }));
    if (!shared.Maps || typeof shared.Maps !== "object") shared.Maps = {};
    return shared;
  };
  const mapPoints = (shared, mapId) =>
    uwar.pointsOf(shared, mapId, Math.max(1, toInt(mapItems[String(mapId)]?.territoryNum, 5)), isValidEntityId);

  const energyTbl = getLuaItems("UnchartedTerritoryRelation.lua");
  const bankEnergy = (ownerId, ownerSt, shared) => {
    for (const m of Object.keys(mapItems)) mapPoints(shared, m); // Bỏ ô không hợp lệ từ dữ liệu cũ, kẻo nó vẫn sinh Linh Khí
    if (!ownerSt.EnergyDays) ownerSt.EnergyDays = {};
    const r = uen.harvest(shared.Maps, ownerId, ownerSt.EnergyDays, energyTbl, now);
    uen.pruneDays(ownerSt.EnergyDays, now);
    ownerSt.EnergyBank = Math.min(9e12, toInt(ownerSt.EnergyBank, 0) + r.gain);
    return r.changed;
  };
  const payEnergy = () => {
    const n = toInt(st.EnergyBank, 0);
    if (n <= 0) return [0, {}];
    st.EnergyBank = 0;
    const av = grant_reward_list(conn, playerId, [{ Goods: [{ ResourceTypeSub: 1605, GoodsModelId: uen.ENERGY_ID, ModelId: uen.ENERGY_ID, Num: n, Count: n }] }], ctx) || {};
    return [n, av];
  };
  const viewPoints = (list) =>
    uwar.pointView(list).map((pt) => ({
      ...pt,
      EnergyRate: uen.rateOf(energyTbl, pt.MapId),
      Energy: String(pt.PlayerId) === String(playerId) ? uen.previewGain(pt, st.EnergyDays || {}, energyTbl, now) : 0,
    }));

  const takePoint = (shared, mapId, pointId) => {
    const ucCfg = getLuaSingleCfg("UnchartedConfig.lua");
    const protectSec = Math.max(5, toInt(ucCfg.protectionTime, 30));
    bankEnergy(playerId, st, shared);
    const list = mapPoints(shared, mapId).filter(
      (t) => String(t.PlayerId) !== String(playerId) && toInt(t.PointId, -1) !== pointId,
    );
    list.push({
      PointId: pointId,
      MapId: mapId,
      PlayerId: playerId,
      PlayerName: String(p.player_name || "Chiến Binh"),
      FAP: toInt(p.fap, 50000),
      HeadImageId: toInt(p.head_image_id, 12010001) || 12010001,
      FashionModelId: toInt(p.fashion_model_id, 0),
      OccupyTime: now,
      ProtectEndTime: now + protectSec,
      PaidAt: now,
    });
    shared.Maps[String(mapId)] = list;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", shared);
    st.Info.Prestige = toInt(st.Info.Prestige, 1000) + 50;
    return list;
  };

  const settle = () => {
    if (!st.Pending) return null;
    const p0 = st.Pending;
    st.Pending = null;
    const v = globalThis.__INU_PVP_JUDGE__?.verdict(playerId, "uncharted") ?? null;
    const win = v === 0 || v === 1 ? v : (p0.Predicted === 1 ? 1 : 0);
    const row = st.Reports.find((r) => String(r.Id) === String(p0.Id));
    if (row) {
      row.FightResult = win;
      row.GameResult = win;
    }
    if (p0.Kind === "match") {
      uwar.settleMatch(st.Info, mapItems, win);
      if (win === 0) {
        // Thua ghép trận thì đưa tướng địch vào hàng chờ để người chơi chọn mượn
        st.Attribute = [
          ...(st.Attribute || []).filter((a) => toInt(a.Formation, 0) > 0),
          ...(Array.isArray(p0.Loot) ? p0.Loot : []),
        ];
      }
    } else if (p0.Kind === "territory" && win === 1) {
      const shared = loadSharedTerritories();
      const list = mapPoints(shared, p0.MapId);
      const cur = list.find((t) => toInt(t.PointId, -1) === toInt(p0.PointId, -1));
      // Chỉ chiếm được nếu ô chưa có chủ mới khác người bị đánh
      if (!cur || String(cur.PlayerId) === String(p0.HolderId)) {
        const hst = load_feature_state(conn, p0.HolderId, "v600_uncharted", () => null);
        if (hst) {
          bankEnergy(p0.HolderId, hst, shared);
        }
        takePoint(shared, p0.MapId, p0.PointId);
        if (hst) {
          if (!Array.isArray(hst.Reports)) hst.Reports = [];
          hst.Reports.unshift({
            Id: p0.Id,
            BattleReportId: p0.Id,
            Type: 2,
            AttackerId: playerId,
            FightResult: 0,
            GameResult: 0,
            TargetId: playerId,
            TargetName: String(p.player_name || "Chiến Binh"),
            TargetLv: toInt(p.lv, 1),
            TargetHeadImageId: toInt(p.head_image_id, 12010001) || 12010001,
            TargetFashionModelId: toInt(p.fashion_model_id, 0),
            FAP: toInt(p.fap, 50000),
            Time: now,
            FightTime: now,
          });
          if (hst.Reports.length > 20) hst.Reports = hst.Reports.slice(0, 20);
          save_feature_state(conn, p0.HolderId, "v600_uncharted", hst);
        }
      }
    }
    upsertSharedRank(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
    save_feature_state(conn, playerId, "v600_uncharted", st);
    return { win, row };
  };

  const startFight = (fight, predicted, foe, type, extra) => {
    const reportId = nextNumericEntityId("88");
    cacheFairPvpReplay(reportId, JSON.stringify(fight));
    globalThis.__INU_PVP_JUDGE__?.start(playerId, "uncharted", fight, predicted);
    const foeFap = toInt(foe.fap, 1000);
    const push = {
      Id: reportId,
      BattleReportId: reportId,
      Type: type,
      AttackerId: playerId,
      TargetId: String(foe.player_id),
      TargetName: String(foe.player_name || "Chiến Binh"),
      TargetLv: toInt(foe.lv, 1),
      TargetHeadImageId: toInt(foe.head_image_id, 12010001) || 12010001,
      TargetFashionModelId: toInt(foe.fashion_model_id, 0),
      TargetZone: mp.getServerName(toInt(foe.server_id, 1)),
      FAP: foeFap,
      TargetFap: foeFap,
      Time: now,
      FightTime: now,
    };
    st.Reports.unshift({ ...push, FightResult: 0, GameResult: 0 });
    if (st.Reports.length > 20) st.Reports = st.Reports.slice(0, 20);
    st.Pending = { Id: reportId, Predicted: predicted, ...extra };
    return push;
  };

  if (module === "unchartedshop") {
    const shopTbl = getLuaItems("UnchartedShopModel.lua");
    const cfgRows = Object.values(shopTbl).filter((r) => r && toInt(r.ID, 0) > 0);
    const buildGoodsList = () =>
      cfgRows.length > 0
        ? cfgRows.map((r) => {
            const id = toInt(r.ID, 1);
            const outP = String(r.sellingProps || "1605,16050001,1").split(",");
            const useP = String(r.use || "1605,16050115,1000").split(",");
            return {
              Id: id,
              GoodID: id,
              GoodsModelId: toInt(outP[1], 16050001),
              Num: toInt(st.ShopBought[String(id)], 0),
              MaxNum: 20,
              Price: toInt(useP[2], 1000),
              SellingProps: String(r.sellingProps || ""),
              Use: String(r.use || ""),
            };
          })
        : [
            { Id: 1, GoodID: 1, GoodsModelId: 16050001, Num: toInt(st.ShopBought["1"], 0), MaxNum: 20, Price: 100, SellingProps: "1605,16050001,5", Use: "1605,16050115,100" },
          ];
    const shopList = () => buildGoodsList().map((g) => ({ ...g, GoodID: g.Id }));
    if (method === "unchartedshopgoodsinfo") {
      return ok({ GoodsList: buildGoodsList(), UnchartedShop: shopList(), Prestige: st.Info.Prestige });
    }
    if (method === "unchartedshopbuygoods") {
      const itemId = toInt(arg(data, 0, 1), 0);
      const count = Math.max(1, Math.min(20, toInt(arg(data, 1, 1), 1)));
      const list = buildGoodsList();
      const pick = list.find((g) => g.Id === itemId);
      if (!pick) return err("Không tìm thấy vật phẩm Cửa Hàng Bí Cảnh");
      if (pick.Num + count > pick.MaxNum) return err("Đã vượt giới hạn mua vật phẩm Bí Cảnh");
      const [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, pick.Use || "1605,16050115,100", ctx, count);
      if (!okSpend) return err(spendErr || "Không đủ điểm Bí Cảnh để đổi vật phẩm");

      st.ShopBought[String(pick.Id)] = toInt(st.ShopBought[String(pick.Id)], 0) + count;
      const reward = rewardOrFallback(
        pick.SellingProps,
        { Goods: [{ ResourceTypeSub: 1605, GoodsModelId: pick.GoodsModelId, ModelId: pick.GoodsModelId, Num: 5 * count, Count: 5 * count }] },
        count,
      );
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ BaseGetGameResourceList: [reward], GoodsList: buildGoodsList(), UnchartedShop: shopList() }, av);
    }
  }

  if (module === "uncharted") {
    // Chốt kết quả trận đang chờ trước khi xử lý thao tác mới
    if (["getinfo", "match", "territory", "copy", "reward", "formation"].includes(method)) {
      settle();
    }
    if (method === "getinfo") {
      st.Info.Status = 0;
      upsertSharedRank(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      const shared = loadSharedTerritories();
      if (bankEnergy(playerId, st, shared)) {
        mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", shared);
      }
      const [gain, av] = payEnergy();
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({
        Status: 0,
        Info: st.Info,
        Formation: st.Formation,
        Attribute: uwar.publicAttrs(st.Attribute),
        GainEnergy: gain,
      }, av);
    }
    if (method === "formation") {
      const raw = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
      const list = Array.isArray(raw) ? raw.map(Number) : [];
      if (!uwar.validFormation(list, st.Attribute)) return err("Đội hình không hợp lệ");
      for (let i = 0; i < 9; i++) {
        st.Formation[`Formation${i + 1}`] = list[i];
      }
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Formation: st.Formation });
    }
    if (method === "copy") {
      const heroModelId = toInt(arg(data, 0, 0), 0);
      const pos = toInt(arg(data, 1, 7), 7);
      if (pos !== 7 && pos !== 8 && pos !== 9) return err("Vị trí mượn tướng không hợp lệ");
      const c = (st.Attribute || []).find(
        (a) => toInt(a.Formation, 0) < 0 && toInt(a.HeroModelId, 0) === heroModelId,
      );
      if (!c) return err("Tướng này không còn để mượn");
      const dup = (st.Attribute || []).some((a) => {
        const f = toInt(a.Formation, 0);
        return f >= 7 && f <= 9 && f !== pos && toInt(a.HeroModelId, 0) === heroModelId;
      });
      if (dup) return err("Bạn đã mượn tướng này rồi");
      st.Attribute = [
        ...(st.Attribute || []).filter((a) => {
          const f = toInt(a.Formation, 0);
          return f > 0 && f !== pos;
        }),
        { ...c, Formation: pos },
      ];
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Formation: st.Formation, Attribute: uwar.publicAttrs(st.Attribute) });
    }
    if (method === "match") {
      if (!temp_unlimited_config.is_unlimited() && st.Info.FightCount <= 0) {
        return err("Đã hết lượt khiêu chiến Bí Cảnh hôm nay");
      }
      const opp = uwar.pickOpponent(conn, playerId, Math.max(1, toInt(p.fap, 1)), 20);
      if (!opp) return err("Chưa tìm được đối thủ, hãy thử lại sau");
      const fight = mp.buildRealOpponentFightInfo(
        conn,
        playerId,
        String(opp.player_id),
        ctx,
        toInt(opp.head_image_id, 12010001) || 12010001,
        toInt(opp.fap, 1000),
        "pvp",
        null,
      );
      uwar.arrangeFight(fight, st.Formation, st.Attribute);
      const predicted = uwar.sealFight(fight);
      if (!temp_unlimited_config.is_unlimited()) {
        st.Info.FightCount -= 1;
      }
      const limitQuality = toInt(getLuaSingleCfg("UnchartedConfig.lua")?.limitQuality, 15);
      const loot = uwar.lootOf(fight, getLuaItems("UnchartedLimitHeroRelation.lua"), limitQuality);
      const pushInfo = startFight(fight, predicted, opp, 1, { Kind: "match", Loot: loot });
      st.Attribute = (st.Attribute || []).filter((a) => toInt(a.Formation, 0) > 0);
      st.Info.Status = 0;
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Status: 0, BattleReportId: pushInfo.BattleReportId, PushInfo: pushInfo });
    }
    if (method === "cancelmatch") {
      st.Info.Status = 0;
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Status: 0 });
    }
    if (method === "reward") {
      const num = toInt(arg(data, 0, 1), 1);
      const claimed = new Set(String(st.Info.Reward || "").split(",").filter(Boolean));
      if (claimed.has(String(num))) return err("Phần thưởng lượt Bí Cảnh này đã nhận");
      const numRewardTbl = getLuaItems("UnchartedNumRewardRelation.lua");
      const rRow = numRewardTbl[String(num)] || null;
      if (!rRow || !rRow.reward) return err("Mốc phần thưởng Bí Cảnh không tồn tại");
      const curProg = Math.max(toInt(st.Info.WinNum, 0), toInt(st.Info.ChallengeNum, 0), toInt(st.Info.FightNum, 0));
      const needProg = toInt(rRow.num ?? rRow.ID ?? num, num);
      if (curProg < needProg) return err("Chưa đạt đủ lượt khiêu chiến Bí Cảnh");
      claimed.add(String(num));
      st.Info.Reward = [...claimed].join(",");
      const reward = rewardOrFallback(rRow.reward, null);
      if (!reward) return err("Phần thưởng cấu hình không hợp lệ");
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Info: st.Info, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getterritory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      if (!mapItems[String(mapId)]) return err("Bản đồ Bí Cảnh không hợp lệ");
      const shared = loadSharedTerritories();
      return ok({ Territory: viewPoints(mapPoints(shared, mapId)) });
    }
    if (method === "territory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      if (!mapItems[String(mapId)]) return err("Bản đồ Bí Cảnh không hợp lệ");
      if (mapId !== toInt(st.Info.MapId, 1)) return err("Bạn chỉ chiếm được lãnh địa ở khu của mình");
      const territoryNum = Math.max(1, toInt(mapItems[String(mapId)]?.territoryNum, 5));
      const pointId = Number(arg(data, 1, -1));
      if (!Number.isInteger(pointId) || pointId < 0 || pointId >= territoryNum) {
        return err("Không tìm thấy điểm lãnh địa");
      }
      const shared = loadSharedTerritories();
      const list = mapPoints(shared, mapId);
      const pt = list.find((t) => toInt(t.PointId, -1) === pointId);
      if (pt && String(pt.PlayerId) === String(playerId)) return err("Bạn đã chiếm điểm lãnh địa này");
      if (pt && isValidEntityId(pt.PlayerId) && toInt(pt.ProtectEndTime, 0) > now) {
        return err("Lãnh địa đang trong thời gian bảo hộ");
      }
      if (!temp_unlimited_config.is_unlimited() && st.Info.FightCount <= 0) {
        return err("Đã hết lượt khiêu chiến Bí Cảnh hôm nay");
      }
      const foe = pt && isValidEntityId(pt.PlayerId)
        ? conn.execute(
            "SELECT player_id, player_name, lv, fap, head_image_id, fashion_model_id, server_id FROM players WHERE player_id = ?",
            [String(pt.PlayerId)],
          ).fetchall()[0] || null
        : null;
      if (!foe) {
        if (!temp_unlimited_config.is_unlimited()) st.Info.FightCount -= 1;
        const newList = takePoint(shared, mapId, pointId);
        upsertSharedRank(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
        save_feature_state(conn, playerId, "v600_uncharted", st);
        return ok({ Territory: viewPoints(newList), Captured: 1 });
      }
      const fight = mp.buildRealOpponentFightInfo(
        conn,
        playerId,
        String(foe.player_id),
        ctx,
        toInt(foe.head_image_id, 12010001) || 12010001,
        toInt(foe.fap, 1000),
        "pvp",
        null,
      );
      uwar.arrangeFight(fight, st.Formation, st.Attribute);
      uwar.weakenFoe(fight, uwar.decayFactor(mapItems[String(mapId)], toInt(pt.OccupyTime, now), now));
      const predicted = uwar.sealFight(fight);
      if (!temp_unlimited_config.is_unlimited()) st.Info.FightCount -= 1;
      const pushInfo = startFight(fight, predicted, foe, 2, {
        Kind: "territory",
        MapId: mapId,
        PointId: pointId,
        HolderId: String(pt.PlayerId),
      });
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({
        Territory: viewPoints(list),
        Captured: 0,
        BattleReportId: pushInfo.BattleReportId,
        PushInfo: pushInfo,
      });
    }
    if (method === "cancelterritory") {
      const mapId = toInt(arg(data, 0, 1), 1);
      if (!mapItems[String(mapId)]) return err("Bản đồ Bí Cảnh không hợp lệ");
      const shared = loadSharedTerritories();
      bankEnergy(playerId, st, shared);
      const list = mapPoints(shared, mapId).filter((t) => String(t.PlayerId) !== String(playerId));
      shared.Maps[String(mapId)] = list;
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_uncharted_territories", shared);
      const [gain, av] = payEnergy();
      save_feature_state(conn, playerId, "v600_uncharted", st);
      return ok({ Territory: viewPoints(list), GainEnergy: gain }, av);
    }
    if (method === "getfightinfo") {
      const id = toStr(arg(data, 0, ""));
      if (st.Pending && String(st.Pending.Id) === id) {
        settle();
      }
      const row = st.Reports.find((r) => String(r.Id) === id);
      if (!row) return err("Không tìm thấy báo cáo Bí Cảnh");
      const json = FAIRPVP_REPLAY_CACHE.get(id);
      if (!json) return err("Bản phát lại Bí Cảnh không còn");
      return ok({ FightInfo: json, GameResult: toInt(row.GameResult ?? row.FightResult, 0) });
    }
    if (method === "getreportlist") {
      const pendingId = st.Pending ? String(st.Pending.Id) : "";
      const fightLog = st.Reports
        .filter((r) => !pendingId || String(r.Id) !== pendingId)
        .map((r) => ({
          ...r,
          FightTime: toInt(r.FightTime, 0) || toInt(r.Time, now),
          AttackerId: r.AttackerId || playerId,
          TargetHeadImageId: toInt(r.TargetHeadImageId, 0) || 12010001,
        }));
      return ok({ FightLog: fightLog });
    }
    if (method === "getlayerterritoryrank") {
      const { list, myRank } = buildSharedRankList(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      return ok({ Rank: list, MyRank: myRank });
    }
    if (method === "getunchartedranktotalpage") {
      const { list, myRank } = buildSharedRankList(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      return ok({ MyRank: myRank, TotalPage: Math.max(1, Math.ceil(list.length / 20)) });
    }
    if (method === "getunchartedrankdata") {
      const { list } = buildSharedRankList(conn, "v600_uncharted_rank", playerId, st.Info.Prestige, { WinNum: st.Info.WinNum });
      return ok({ UnchartedRankInfo: { Rank: list } });
    }
  }

  return null;
}

// ============================================================================
// 11. GODDOMAIN (THẦN VỰC TRANH BÁ) + TEAM + CHIPS (HTTP & SOCKET COMPATIBLE)
// ============================================================================

function buildDefaultGodDomainShopGoods() {
  return [
    { Index: 1, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050001, Count: 10 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 100 }], IfCanBuy: 1 },
    { Index: 2, Goods: [{ ResourceTypeSub: 1507, ModelId: 15070601, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 250 }], IfCanBuy: 1 },
    { Index: 3, Goods: [{ ResourceTypeSub: 1508, ModelId: 15080001, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 300 }], IfCanBuy: 1 },
    { Index: 4, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050002, Count: 10 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 150 }], IfCanBuy: 1 },
    { Index: 5, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050003, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 200 }], IfCanBuy: 1 },
    { Index: 6, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050065, Count: 20 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 200 }], IfCanBuy: 1 },
    { Index: 7, Goods: [{ ResourceTypeSub: 1507, ModelId: 15070605, Count: 5 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 250 }], IfCanBuy: 1 },
    { Index: 8, Goods: [{ ResourceTypeSub: 1605, ModelId: 16050095, Count: 10 }], Consume: [{ ResourceTypeSub: 1127, ModelId: 0, Count: 180 }], IfCanBuy: 1 },
  ];
}

function rollGodDomainShopGoods() {
  const candidates = [];
  for (const row of Object.values(getLuaItems("GoddomainShopModel.lua") || {})) {
    if (typeof row?.goods !== "string" || typeof row.needCoin !== "string") continue;
    const goods = row.goods.split(",");
    const consume = row.needCoin.split(",");
    if (goods.length !== 3 || consume.length !== 3 ||
        [...goods, ...consume].some((value) => !value.trim() || !Number.isFinite(Number(value)))) continue;

    const [sub, modelId, count] = goods.map(Number);
    const [csub, cmodel, ccount] = consume.map(Number);
    const weight = Math.max(1, (Number(row.oddsMax) - Number(row.oddsMin) + 1) || 1);
    candidates.push({
      weight,
      Goods: [{ ResourceTypeSub: sub, ModelId: modelId, Count: count }],
      Consume: [{ ResourceTypeSub: csub, ModelId: cmodel, Count: Math.max(1, Math.round(ccount * 0.1)) }],
    });
  }
  if (candidates.length === 0) return buildDefaultGodDomainShopGoods();

  const shopGoods = [];
  while (candidates.length > 0 && shopGoods.length < 8) {
    const totalWeight = candidates.reduce((total, item) => total + item.weight, 0);
    let roll = Math.random() * totalWeight;
    let index = 0;
    while (index < candidates.length - 1 && roll >= candidates[index].weight) {
      roll -= candidates[index].weight;
      index += 1;
    }
    const [{ Goods, Consume }] = candidates.splice(index, 1);
    shopGoods.push({ Index: shopGoods.length + 1, Goods, Consume, IfCanBuy: 1 });
  }
  return shopGoods;
}

function loadGodDomainState(conn, playerId) {
  const now = nowTs();
  const st = load_feature_state(conn, playerId, "v600_goddomain", () => ({
    GameModuleId: 1,
    State: 0,
    LeaderId: [],
    SessionState: 1,
    EndTime: now + 7 * 86400,
    FirstEnterRewardState: 0,
    HangUpResetTime: 0,
    PlaneModelId: 26010001,
    ModelId: 26010001,
    MountLv: 1,
    Mounts: [{ MountModelId: 26010001, Lv: 1 }],
    SlotInfo: [
      { SlotId: 1, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 },
      { SlotId: 2, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 },
    ],
    RewardState: "",
    ScoreRewardState: "",
    WinNum: 0,
    Score: 0,
    KillNum: 0,
    OccupyResNum: 0,
    Glory: 1000,
    CurrentPointId: 1,
    TeamInfo: null,
    ShopGoods: buildDefaultGodDomainShopGoods(),
  }));
  const pm = toInt(st.PlaneModelId, 0);
  if (pm < 26010001 || pm > 26010007) {
    st.PlaneModelId = 26010001;
    st.ModelId = 26010001;
  }
  if (toInt(st.MountLv, 0) < 1) st.MountLv = 1;
  if (toInt(st.MountLv, 1) > 10) st.MountLv = 10;
  if (!Array.isArray(st.SlotInfo)) st.SlotInfo = [];
  if (!Array.isArray(st.Mounts) || st.Mounts.length === 0 || toInt(st.Mounts[0]?.MountModelId, 0) < 26010001) {
    st.Mounts = [{ MountModelId: 26010001, Lv: st.MountLv }];
  }
  if (!Array.isArray(st.ShopGoods) || st.ShopGoods.length === 0 || !Array.isArray(st.ShopGoods[0]?.Goods)) {
    st.ShopGoods = buildDefaultGodDomainShopGoods();
  }
  if (toInt(st.ShopRolled, 0) < 2) {
    st.ShopGoods = rollGodDomainShopGoods();
    st.ShopRolled = 2;
    save_feature_state(conn, playerId, "v600_goddomain", st);
  }
  rollGodDay(st, now);
  if (st.TeamInfo && typeof st.TeamInfo === "object") {
    const members = Array.isArray(st.TeamInfo.TeamMember) ? st.TeamInfo.TeamMember
      : (Array.isArray(st.TeamInfo.Members) ? st.TeamInfo.Members : []);
    st.TeamInfo.TeamMember = members;
    st.TeamInfo.Members = members;
  }
  return st;
}

// Máy chủ mà app nối vào để đánh trận; bản web tự dùng máy chủ đang chơi
function godDomainHost(conn) {
  const sid = localServerId(conn);
  if (/^vps-/.test(String(process.env.INU_NODE_ID || ""))) return `s${sid}.khuyendaxoa.com:443`;
  return `${{ 2: "inuyasha-server-2", 3: "inuyasha-server-s3" }[sid] || "inuyasha-server"}.onrender.com:443`;
}

const GOD_DAILY_REWARDED = 30;
const GOD_MERIT = 10; // Chiến Tích mỗi lần đánh thắng hoặc chiếm xong

// Rương Ngày: số trận và Chiến Tích tính lại lúc 0 giờ
function rollGodDay(st, now) {
  const day = Math.floor((now + 25200) / 86400);
  if (toInt(st.BoxDay, 0) === day) return;
  st.BoxDay = day;
  st.DayMatches = 0;
  st.DayBoxes = "";
  st.Score = 0;
  st.ScoreRewardState = "";
}

// Mốc đã đủ mà chưa nhận: màn Rương Ngày hiểu RewardState là danh sách được nhận
function godOpenBoxes(st) {
  const got = new Set(String(st.DayBoxes || "").split(",").filter(Boolean));
  return Object.values(getLuaItems("GoddomainWinnerboxRelation.lua"))
    .map((r) => toInt(r?.winNum, 0))
    .filter((n) => n > 0 && n <= toInt(st.DayMatches, 0) && !got.has(String(n)))
    .join(",");
}

// Hết trận: về trạng thái chờ; trận có đánh hoặc chiếm mới tính vào Rương Ngày
export function endGodMatch(conn, playerId, counted, now = nowTs()) {
  const st = loadGodDomainState(conn, playerId);
  st.State = st.TeamInfo ? 1 : 0;
  if (counted) st.DayMatches = toInt(st.DayMatches, 0) + 1;
  save_feature_state(conn, playerId, "v600_goddomain", st);
}

// Chiếm xong một cứ điểm: 100 Vinh Dự cho 30 lần đầu trong ngày. Trả số Vinh Dự được cộng.
export function creditGodOccupy(conn, playerId, now = nowTs()) {
  const st = loadGodDomainState(conn, playerId);
  const day = Math.floor((now + 25200) / 86400);
  const used = st.OccupyRewardDay === day ? toInt(st.DailyRewardedOccupies, 0) : 0;
  const gain = used < GOD_DAILY_REWARDED ? 100 : 0;
  st.OccupyResNum = toInt(st.OccupyResNum, 0) + 1;
  st.Score = toInt(st.Score, 0) + GOD_MERIT;
  if (gain > 0) {
    st.OccupyRewardDay = day;
    st.DailyRewardedOccupies = used + 1;
    st.Glory = toInt(st.Glory, 0) + gain;
    updateWallet(conn, playerId, "GodDomainGlory", gain);
    noteGodGlory(conn, playerId, st, gain, now);
  }
  save_feature_state(conn, playerId, "v600_goddomain", st);
  return gain;
}

// Đội mà người chơi thật sự còn ở trong
function godTeamOf(conn, playerId, st) {
  const sh = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", () => ({}));
  const teamsById = sh.teamsById;
  const team = teamsById?.[String(st.TeamInfo?.TeamId ?? "")];
  const pidStr = String(playerId);
  return (Array.isArray(team?.TeamInfo?.TeamMember) && team.TeamInfo.TeamMember.some((m) => String(m.PlayerId) === pidStr)) ? team : null;
}

// Đội đã giải tán hoặc đổi người trong lúc vắng mặt
function syncGodTeam(conn, playerId, st) {
  const team = godTeamOf(conn, playerId, st);
  if (team) {
    st.TeamInfo = team.TeamInfo;
    st.LeaderId = [{ LeaderId: team.TeamInfo.LeaderId, GameModuleId: st.GameModuleId }];
  } else {
    st.TeamInfo = null;
    st.LeaderId = [];
    if (toInt(st.State, 0) === 1) st.State = 0;
  }
}

// Đội trưởng huỷ ghép: đồng đội đang chờ về lại trạng thái trong đội
function godCancelMates(conn, playerId) {
  const team = godTeamOf(conn, playerId, loadGodDomainState(conn, playerId));
  if (!team || String(team.TeamInfo?.LeaderId) !== String(playerId)) return;
  const mates = (team.TeamInfo?.TeamMember || []).map((m) => String(m.PlayerId)).filter((id) => id !== String(playerId));
  const toNotify = [];
  for (const mId of mates) {
    if (globalThis.__INU_GODDOMAIN__?.memberOf(mId, mId)) continue;
    const ms = loadGodDomainState(conn, mId);
    if (toInt(ms.State, 0) === 2) {
      ms.State = 1;
      save_feature_state(conn, mId, "v600_goddomain", ms);
      toNotify.push(mId);
    }
  }
  if (toNotify.length > 0) {
    globalThis.__INU_PUSH__?.send(toNotify, 8304);
  }
}

// Cộng điểm Vinh Dự tuần cho người chơi
function noteGodGlory(conn, playerId, st, gain, now, fight = null) {
  const s = syncWeek(conn, GOD_WEEK, now);
  const old = s.Rows[playerId] || {};
  const fights = toInt(old.Fights, 0) + (fight ? 1 : 0);
  const wins = toInt(old.WinNum, 0) + (fight?.win ? 1 : 0);
  const e = getPlayerRankEntry(conn, playerId, 0, 0);
  addWeek(conn, GOD_WEEK, now, playerId, gain, {
    Name: e.Name,
    Lv: e.Lv,
    FAP: e.FAP,
    HeadImageId: e.HeadImageId,
    FashionModelId: e.FashionModelId,
    GuildName: e.GuildName,
    Zone: e.Zone,
    ServerName: e.ServerName,
    MountModelId: toInt(st.PlaneModelId, 26010001),
    Fights: fights,
    WinNum: wins,
  });
}

// Lấy dữ liệu bảng xếp hạng tuần Thành Trên Mây
function godRankPage(conn, playerId, now, tag) {
  const s = syncWeek(conn, GOD_WEEK, now);
  const rawList = tag === 1 ? s.Last : weekRanked(s.Rows);
  const list = rawList.map((r) => {
    const copy = { ...r };
    delete copy.By;
    delete copy.At;
    return {
      ...copy,
      PlayerId: r.Id,
      PlayerName: r.Name,
      Point: r.Score,
      FightScore: r.Score,
      Glory: r.Score,
      WinRatio: r.Fights > 0 ? r.WinNum / r.Fights : 0,
    };
  });
  const myRank = list.find((r) => r.Id === playerId) || { Rank: 0, Score: 0, FightScore: 0, WinRatio: 0 };
  return { list, myRank };
}

function handleGodDomain(conn, playerId, module, method, data, ctx) {
  const now = nowTs();
  const p = getPlayerRow(conn, playerId);
  const st = loadGodDomainState(conn, playerId);

  if (module === "goddomaintotal" && method === "getinfo") {
    syncGodTeam(conn, playerId, st);
    // Hạn cũ chỉ đặt một lần lúc mới vào, quá 7 ngày là nút ghép trận bị khoá
    st.EndTime = weekEnd(now);
    st.SessionState = 1;
    save_feature_state(conn, playerId, "v600_goddomain", st);
    return ok({
      GameModuleId: st.GameModuleId,
      State: st.State,
      LeaderId: st.LeaderId,
      SessionState: st.SessionState,
      EndTime: st.EndTime,
      FirstEnterRewardState: st.FirstEnterRewardState,
      GameVersionUrl: "",
    });
  }

  if (module === "goddomainchip") {
    if (method === "addchipinfo") {
      if (process.env.INU_ALLOW_TEST_RPC !== "1") return err("Test RPC không được phép ở môi trường production!");
    }
    const chipState = load_feature_state(conn, playerId, "v600_chips", () => ({ Chips: [] }));
    if (!Array.isArray(chipState.Chips)) chipState.Chips = [];

    if (method === "addchipinfo") {
      const modelId = toInt(arg(data, 0, 28010001), 28010001);
      const count = Math.max(1, Math.min(10, toInt(arg(data, 1, 1), 1)));
      let created = null;
      for (let i = 0; i < count; i++) {
        created = { ChipId: nextNumericEntityId("85"), ChipModelId: modelId, ChipLv: 1, Lv: 1, ChipExp: 0, MountModelId: 0 };
        chipState.Chips.push(created);
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      return ok({ ChipInfo: created }, { ChipInfo: chipState.Chips });
    }

    if (method === "buygoddomainmountsolt") {
      const mountTbl = getLuaItems("GoddomainMountModel.lua");
      const mountRow = mountTbl[String(st.PlaneModelId)] || mountTbl["26010007"] || {};
      const maxSlots = Math.max(3, toInt(mountRow.slotMax, 3));
      if (st.SlotInfo.length >= maxSlots) {
        return err("Đã mở khóa tối đa số ô Yêu Đan");
      }
      const slotPriceTbl = getLuaItems("GoddomainSlotPriceRelation.lua");
      const buyIdx = Math.max(1, Math.min(3, st.SlotInfo.length));
      const priceRow = slotPriceTbl[String(buyIdx)] || slotPriceTbl["3"];
      const diamondPrice = Math.max(500, toInt(priceRow?.diamondPrice, 2000));
      const [okSpend, spendAv] = spend_currency(conn, playerId, "diamond", diamondPrice);
      if (!okSpend) return err("Kim Cương không đủ để mở khóa ô Yêu Đan");
      const nextSlotId = st.SlotInfo.length + 1;
      st.SlotInfo.push({ SlotId: nextSlotId, ChipId: EMPTY_ENTITY_ID, ChipModelId: 0, ChipLv: 1, ChipExp: 0 });
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo }, spendAv);
    }

    if (method === "goddomainmountinlaychip") {
      const chipId = toStr(arg(data, 0, EMPTY_ENTITY_ID));
      const slotIdx = toInt(arg(data, 1, 0), 0);
      if (slotIdx < 1 || slotIdx > st.SlotInfo.length) {
        return err("Ô Yêu Đan chưa được mở khóa");
      }
      const slot = st.SlotInfo.find((s) => toInt(s.SlotId, 0) === slotIdx);
      if (!slot) {
        return err("Ô Yêu Đan không tồn tại");
      }
      const chipModelTbl = getLuaItems("GoddomainChipModel.lua");
      let targetChip = null;
      if (isValidEntityId(chipId)) {
        targetChip = chipState.Chips.find((c) => String(c.ChipId) === chipId);
        if (!targetChip) return err("Không tìm thấy Yêu Đan trong túi");
        const cModel = chipModelTbl[String(targetChip.ChipModelId)] || {};
        if (toInt(cModel.stoneType, 1) === 0) {
          return err("Linh Đan kinh nghiệm không thể khảm lên Pháp Bảo");
        }
        // Prevent duplicate stoneType in another slot
        const targetType = toInt(cModel.stoneType, 0);
        if (targetType > 0) {
          const dupSlot = st.SlotInfo.find((s) => {
            if (toInt(s.SlotId, 0) === slotIdx || String(s.ChipId) === chipId || !isValidEntityId(s.ChipId)) return false;
            const otherModel = chipModelTbl[String(s.ChipModelId)] || {};
            return toInt(otherModel.stoneType, 0) === targetType;
          });
          if (dupSlot) return err("Không thể khảm 2 Yêu Đan cùng loại");
        }
      }
      // Clear previous owner chip mount flag
      if (isValidEntityId(slot.ChipId)) {
        const oldChip = chipState.Chips.find((c) => String(c.ChipId) === String(slot.ChipId));
        if (oldChip) oldChip.MountModelId = 0;
      }
      if (targetChip) {
        const chipInlayAv = {};
        splitStackForSingleUse(conn, playerId, "Chip", targetChip.ChipId, {
          stateObj: chipState,
          autoSave: false,
          avatar: chipInlayAv,
        });
        // If targetChip was mounted on another slot, detach it from that slot first
        for (const other of st.SlotInfo) {
          if (other !== slot && String(other.ChipId) === String(targetChip.ChipId)) {
            other.ChipId = EMPTY_ENTITY_ID;
            other.ChipModelId = 0;
            other.ChipLv = 1;
            other.ChipExp = 0;
          }
        }
        targetChip.MountModelId = st.PlaneModelId;
        targetChip.Num = 1;
        slot.ChipId = targetChip.ChipId;
        slot.ChipModelId = targetChip.ChipModelId;
        slot.ChipLv = Math.min(10, Math.max(1, toInt(targetChip.ChipLv, 1)));
        slot.ChipExp = toInt(targetChip.ChipExp, 0);
      } else {
        slot.ChipId = EMPTY_ENTITY_ID;
        slot.ChipModelId = 0;
        slot.ChipLv = 1;
        slot.ChipExp = 0;
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo }, { ChipInfo: chipState.Chips });
    }

    if (method === "goddomainchiplvup") {
      const chipId = toStr(arg(data, 0, ""));
      const rawCostIds = parseIdList(arg(data, 1, "[]")).filter((id) => id && String(id) !== chipId);
      const chip = chipState.Chips.find((c) => String(c.ChipId) === chipId);
      if (!chip) return err("Không tìm thấy Yêu Đan để nâng cấp");
      const chipModelTbl = getLuaItems("GoddomainChipModel.lua");
      const chipExpTbl = getLuaItems("GoddomainChipExpModel.lua");
      const targetModel = chipModelTbl[String(chip.ChipModelId)] || {};
      const maxLv = Math.max(1, Math.min(10, toInt(targetModel.maxLV, 10)));
      const curLv = Math.max(1, toInt(chip.ChipLv, 1));
      if (toInt(targetModel.maxLV, 10) === 0) {
        return err("Linh Đan kinh nghiệm không thể nâng cấp");
      }
      if (curLv >= maxLv) {
        return err("Yêu Đan đã đạt cấp tối đa");
      }
      const reqSacQty = new Map();
      for (const cid of rawCostIds) {
        if (!cid || cid === chipId) continue;
        const sac = chipState.Chips.find((c) => String(c.ChipId) === cid && toInt(c.MountModelId, 0) === 0);
        if (sac) reqSacQty.set(cid, (reqSacQty.get(cid) || 0) + 1);
      }
      if (reqSacQty.size === 0) {
        return err("Vui lòng chọn ít nhất 1 Yêu Đan nguyên liệu hợp lệ");
      }
      const chipLvAv = {};
      const cBatch = consumeStackedEntityBatch(conn, playerId, "Chip", reqSacQty, {
        stateObj: chipState,
        autoSave: false,
        avatar: chipLvAv,
      });
      if (cBatch.totalConsumed === 0) {
        return err("Vui lòng chọn ít nhất 1 Yêu Đan nguyên liệu hợp lệ");
      }
      let gainExp = 0;
      for (const ce of cBatch.consumedEntries) {
        const sacModel = chipModelTbl[String(ce.item?.ChipModelId)] || {};
        gainExp += (Math.max(6, toInt(sacModel.baseExp, 6)) + Math.max(0, toInt(ce.item?.ChipExp, 0))) * ce.consumed;
      }
      splitStackForSingleUse(conn, playerId, "Chip", chipId, {
        stateObj: chipState,
        autoSave: false,
        avatar: chipLvAv,
        emitTarget: false,
      });
      const upUseR = Math.max(1, toInt(targetModel.upUseR, 1));
      let nextExp = Math.max(0, toInt(chip.ChipExp, 0)) + gainExp;
      let nextLv = curLv;
      while (nextLv < maxLv) {
        const nextRow = chipExpTbl[String(nextLv + 1)];
        const needExp = Math.max(1, toInt(nextRow?.needExp, 999999) * upUseR);
        if (nextExp >= needExp) {
          nextLv += 1;
        } else {
          break;
        }
      }
      chip.ChipExp = nextExp;
      chip.ChipLv = nextLv;
      chip.Lv = chip.ChipLv;
      chip.Num = 1;
      mergeAvatarEntity(chipLvAv, "ChipInfo", chip, "ChipId");
      const slot = st.SlotInfo.find((s) => String(s.ChipId) === chipId);
      if (slot) {
        slot.ChipLv = chip.ChipLv;
        slot.ChipExp = chip.ChipExp;
      }
      save_feature_state(conn, playerId, "v600_chips", chipState);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ SlotInfo: st.SlotInfo, ChipInfo: chip, ConsumedChipIds: cBatch.depletedIds }, chipLvAv);
    }
  }

  if (module === "goddomainteam") {
    const pidStr = String(playerId);
    const push = globalThis.__INU_PUSH__;
    // 8301 đội thay đổi, 8302 lời mời, 8303 chat đội, 8304 bắt đầu hoặc huỷ ghép
    const tell = (ids, code, message = "") => push?.send(ids.map(String), code, message);
    const idsOf = (team) => (team?.TeamInfo?.TeamMember || []).map((m) => String(m.PlayerId));
    const setMate = (id, state, team) => {
      const s = loadGodDomainState(conn, id);
      s.State = state;
      s.TeamInfo = team;
      s.LeaderId = team ? [{ LeaderId: team.LeaderId, GameModuleId: s.GameModuleId }] : [];
      save_feature_state(conn, id, "v600_goddomain", s);
    };
    const inMatch = (id) => Boolean(globalThis.__INU_GODDOMAIN__?.memberOf(id, id));
    const loadGodDomainInvites = () => {
      const sh = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", () => ({
        invitesByPlayer: {},
        teamsById: {},
      }));
      if (!sh.invitesByPlayer || typeof sh.invitesByPlayer !== "object") sh.invitesByPlayer = {};
      if (!sh.teamsById || typeof sh.teamsById !== "object") sh.teamsById = {};
      return sh;
    };
    const teamForPlayer = (sh) => {
      const team = sh.teamsById[String(st.TeamInfo?.TeamId ?? "")];
      return Array.isArray(team?.TeamInfo?.TeamMember) && team.TeamInfo.TeamMember.some((m) => String(m.PlayerId) === pidStr) ? team : null;
    };
    const leaveTeam = (sh, team) => {
      const info = team.TeamInfo;
      const members = info.TeamMember.filter((m) => String(m.PlayerId) !== pidStr);
      const otherIds = members.map((m) => String(m.PlayerId));
      if (String(info.LeaderId) === pidStr || members.length === 0) {
        delete sh.teamsById[String(info.TeamId)];
        for (const m of info.TeamMember) {
          const mid = String(m.PlayerId);
          if (mid !== pidStr && !inMatch(mid)) setMate(mid, 0, null);
        }
      } else {
        info.TeamMember = members;
        info.Members = members;
        team.UpdatedAt = now;
      }
      return otherIds;
    };
    const isLiveInvite = (sh, inv) => {
      const info = sh.teamsById[String(inv?.TeamId ?? "")]?.TeamInfo;
      return inv && info && String(info.LeaderId) === String(inv.PlayerId)
        && now - toInt(inv.Time, 0) <= 1800;
    };
    const mkTeam = () => {
      const m = [makeTeamHuntMember(conn, playerId, 1, 1)];
      return {
        TeamId: nextNumericEntityId("89"),
        LeaderId: playerId,
        TeamMember: m,
        Members: m,
        ChatText: [],
      };
    };
    if (method === "createteam") {
      const sh = loadGodDomainInvites();
      const team = teamForPlayer(sh);
      const leaderId = team?.TeamInfo.LeaderId ?? playerId;
      st.State = 1;
      st.LeaderId = [{ LeaderId: leaderId, GameModuleId: st.GameModuleId }];
      st.TeamInfo = team?.TeamInfo ?? mkTeam();
      if (!team) sh.teamsById[String(st.TeamInfo.TeamId)] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "getmyteaminfo") {
      const sh = loadGodDomainInvites();
      const team = teamForPlayer(sh);
      if (team) {
        st.TeamInfo = team.TeamInfo;
        save_feature_state(conn, playerId, "v600_goddomain", st);
      } else {
        st.TeamInfo = mkTeam();
        st.State = 1;
        st.LeaderId = [{ LeaderId: playerId, GameModuleId: st.GameModuleId }];
        sh.teamsById[String(st.TeamInfo.TeamId)] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };
        mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
        save_feature_state(conn, playerId, "v600_goddomain", st);
      }
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "dismissteam" || method === "exitteam") {
      const sh = loadGodDomainInvites();
      const team = teamForPlayer(sh);
      if (method === "dismissteam" && (!team || String(team.TeamInfo.LeaderId) !== pidStr)) {
        return err("Chỉ đội trưởng mới có thể giải tán đội");
      }
      const others = team ? leaveTeam(sh, team) : [];
      if (team) {
        mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      }
      st.State = 0;
      st.LeaderId = [];
      st.TeamInfo = null;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      tell(others, 8301);
      return ok({});
    }
    if (method === "enterteam") {
      const targetTeamId = toStr(arg(data, 0, ""));
      const sh = loadGodDomainInvites();
      const currentTeam = teamForPlayer(sh);
      let left = [];
      let joined = [];
      if (targetTeamId) {
        const team = sh.teamsById[targetTeamId];
        const members = team?.TeamInfo?.TeamMember;
        if (!Array.isArray(members)) return err("Không tìm thấy đội Thần Vực");
        if (team !== currentTeam) {
          if (inMatch(String(team.TeamInfo.LeaderId))) return err("Đội này đang trong trận, chờ họ đánh xong đã");
          const invites = sh.invitesByPlayer[pidStr];
          if (!Array.isArray(invites) || !invites.some((inv) =>
            String(inv?.TeamId ?? "") === targetTeamId && isLiveInvite(sh, inv)
          )) return err("Không có lời mời vào đội hợp lệ");
          const alreadyMember = members.some((m) => String(m.PlayerId) === pidStr);
          if (!alreadyMember && members.length >= 3) return err("Đội Thần Vực đã đầy");
          if (currentTeam) left = leaveTeam(sh, currentTeam);
          if (!alreadyMember) members.push(makeTeamHuntMember(conn, playerId, members.length + 1, 0));
          const remaining = invites.filter((inv) => String(inv?.TeamId ?? "") !== targetTeamId);
          if (remaining.length) sh.invitesByPlayer[pidStr] = remaining;
          else delete sh.invitesByPlayer[pidStr];
          joined = idsOf(team).filter((id) => id !== pidStr);
        }
        team.TeamInfo.Members = members;
        team.UpdatedAt = now;
        st.TeamInfo = team.TeamInfo;
      } else if (currentTeam) {
        st.TeamInfo = currentTeam.TeamInfo;
      } else {
        st.TeamInfo = mkTeam();
        sh.teamsById[String(st.TeamInfo.TeamId)] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };
      }
      st.State = 1;
      st.LeaderId = [{ LeaderId: st.TeamInfo.LeaderId, GameModuleId: st.GameModuleId }];
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      tell([...left, ...joined], 8301);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "kickoutteam") {
      const targetId = toStr(arg(data, 0, ""));
      const sh = loadGodDomainInvites();
      const team = teamForPlayer(sh);
      if (!team || String(team.TeamInfo.LeaderId) !== pidStr) {
        return err("Chỉ đội trưởng mới có thể mời thành viên rời đội");
      }
      if (inMatch(targetId)) return err("Người này đang trong trận, chưa mời rời đội được");
      const members = team.TeamInfo.TeamMember;
      if (targetId === pidStr || !members.some((m) => String(m.PlayerId) === targetId)) {
        return err("Thành viên Thần Vực không hợp lệ");
      }
      st.TeamInfo = team.TeamInfo;
      st.TeamInfo.TeamMember = members.filter((m) => String(m.PlayerId) !== targetId);
      st.TeamInfo.Members = st.TeamInfo.TeamMember;
      team.UpdatedAt = now;
      setMate(targetId, 0, null);
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      tell([targetId, ...idsOf(team)], 8301);
      return ok({ TeamInfo: st.TeamInfo });
    }
    if (method === "chat") {
      const msg = toStr(arg(data, 0, "")).slice(0, 300);
      const sh = loadGodDomainInvites();
      const team = teamForPlayer(sh);
      if (!team) return err("Bạn không thuộc đội Thần Vực");
      const sharedTeam = team.TeamInfo;
      if (!Array.isArray(sharedTeam.ChatText)) sharedTeam.ChatText = [];
      const chatPayload = JSON.stringify({ PlayerId: playerId, Name: p.player_name, Msg: msg, Time: now });
      sharedTeam.ChatText.push(chatPayload);
      if (sharedTeam.ChatText.length > 30) sharedTeam.ChatText = sharedTeam.ChatText.slice(-30);
      st.TeamInfo = sharedTeam;
      team.UpdatedAt = now;
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      tell(idsOf(team), 8303, chatPayload);
      return ok({});
    }
    if (method === "getfriendsorguildmembers") {
      const sid = toInt(p.server_id, mp.getPlayerServerId(conn, playerId));
      const inbox = mp.loadFriendInbox(conn, playerId);
      const friendIds = (Array.isArray(inbox.friendIds) ? inbox.friendIds : []).map(String).filter((id) => id && id !== pidStr);
      const { guild } = mp.getPlayerGuild(conn, playerId, sid);
      const guildIds = (Array.isArray(guild?.Members) ? guild.Members : [])
        .map((m) => String(m?.PlayerId || ""))
        .filter((id) => id && id !== pidStr);
      const shInv = loadGodDomainInvites();
      const teamSet = new Set();
      for (const t of Object.values(shInv.teamsById || {})) {
        const mems = t?.TeamInfo?.TeamMember;
        if (Array.isArray(mems) && mems.length >= 2) {
          for (const m of mems) teamSet.add(String(m.PlayerId));
        }
      }
      const getStateForId = (id) => {
        if (inMatch(id)) return 3;
        if (teamSet.has(id)) return 1;
        return 0;
      };
      const cardsMap = mp.getSocialPlayerCardsBatch(conn, [...friendIds, ...guildIds]);
      const card = (c) => { const id = String(c.PlayerId || c.Id || ""); return { ...c, State: getStateForId(id), Online: push ? push.online(id) : true }; };
      const friendList = friendIds.map((id) => cardsMap.get(id)).filter(Boolean).map(card);
      const guildList = guildIds.map((id) => cardsMap.get(id)).filter(Boolean).map(card);
      return ok({ FriendPlayer: friendList, GuildPlayer: guildList });
    }
    if (method === "getinviteinfo") {
      const sh = loadGodDomainInvites();
      const rawList = Array.isArray(sh.invitesByPlayer[pidStr]) ? sh.invitesByPlayer[pidStr] : [];
      const validList = rawList.filter((inv) => isLiveInvite(sh, inv));
      if (validList.length !== rawList.length || (rawList.length === 0 && Object.hasOwn(sh.invitesByPlayer, pidStr))) {
        if (validList.length) sh.invitesByPlayer[pidStr] = validList;
        else delete sh.invitesByPlayer[pidStr];
        mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      }
      const filterIds = parseIdList(arg(data, 0, []));
      if (filterIds.length > 0) {
        const filterSet = new Set(filterIds);
        const matched = validList.filter(
          (inv) =>
            filterSet.has(String(inv.InviteId || "")) ||
            filterSet.has(String(inv.TeamId || "")) ||
            filterSet.has(String(inv.PlayerId || "")),
        );
        if (matched.length > 0) {
          return ok({ InviteInfo: matched });
        }
      }
      return ok({ InviteInfo: validList });
    }
    if (method === "invitefriends") {
      const targetIds = [...new Set(parseIdList(arg(data, 0, [])))];
      if (targetIds.length === 1 && push && !push.online(targetIds[0])) return err("Người này chưa mở game, mời lại sau nhé");
      const sh = loadGodDomainInvites();
      const team = teamForPlayer(sh);
      if (team && (team.TeamInfo.TeamMember || []).length >= 3) return err("Đội đã đủ 3 người");
      if (st.TeamInfo && (!team || String(team.TeamInfo.LeaderId) !== pidStr)) {
        return err("Chỉ đội trưởng mới có thể mời thành viên");
      }

      const inbox = mp.loadFriendInbox(conn, playerId);
      const friendSet = new Set((Array.isArray(inbox.friendIds) ? inbox.friendIds : []).map(String));
      const sid = toInt(p.server_id, mp.getPlayerServerId(conn, playerId));
      const { guild } = mp.getPlayerGuild(conn, playerId, sid);
      const guildSet = new Set((Array.isArray(guild?.Members) ? guild.Members : []).map((m) => String(m?.PlayerId || "")));
      if (targetIds.length > 30) return err("Không thể mời quá 30 người cùng lúc");
      const eligibleIds = targetIds.filter((id) =>
        id && id !== pidStr && !mp.isBotPlayerId(id) && (friendSet.has(id) || guildSet.has(id))
      );
      if (eligibleIds.length === 0) return err("Không mời được người này, phải là bạn bè hoặc cùng Công Hội");
      const cardsMap = mp.getSocialPlayerCardsBatch(conn, eligibleIds);
      for (const [id, list] of Object.entries(sh.invitesByPlayer)) {
        const valid = Array.isArray(list) ? list.filter((inv) => isLiveInvite(sh, inv)) : [];
        if (valid.length) sh.invitesByPlayer[id] = valid;
        else delete sh.invitesByPlayer[id];
      }

      if (team) {
        st.TeamInfo = team.TeamInfo;
        team.UpdatedAt = now;
      } else {
        st.State = 1;
        st.LeaderId = [{ LeaderId: playerId, GameModuleId: st.GameModuleId }];
        st.TeamInfo = mkTeam();
        sh.teamsById[String(st.TeamInfo.TeamId)] = { TeamInfo: st.TeamInfo, LeaderId: pidStr, UpdatedAt: now };
      }
      const teamIdStr = String(st.TeamInfo.TeamId);
      let invitedCount = 0;
      const invitedIds = [];
      for (const tid of eligibleIds) {
        if (!cardsMap.get(tid)) continue;
        const curList = Array.isArray(sh.invitesByPlayer[tid]) ? sh.invitesByPlayer[tid] : [];
        const filtered = curList.filter((inv) => String(inv.PlayerId) !== pidStr);
        const fapVal = toInt(p.fap, 50000);
        filtered.unshift({
          InviteId: nextNumericEntityId("89"),
          TeamId: teamIdStr,
          PlayerId: pidStr,
          LeaderId: pidStr,
          Name: String(p.player_name || "Chiến Binh"),
          HeadImageId: toInt(p.head_image_id, 12010001),
          FashionModelId: toInt(p.fashion_model_id, 0),
          PVPInterLv: 0,
          Fap: fapVal,
          FAP: fapVal,
          Lv: toInt(p.lv, 50),
          Relation: friendSet.has(tid) ? 2 : 1,
          Time: now,
        });
        sh.invitesByPlayer[tid] = filtered.slice(0, 15);
        invitedCount += 1;
        invitedIds.push(tid);
      }
      if (invitedCount === 0) return err("Không mời được người này, phải là bạn bè hoặc cùng Công Hội");
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "v600_goddomain_invites", sh);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      tell(invitedIds, 8302, teamIdStr);
      return ok({ Invited: invitedCount, TeamId: teamIdStr });
    }
    if (method === "relive") {
      const gdCfg = getLuaSingleCfg("GoddomainConfig.lua");
      const [okSpend, spendAv, spendErr] = spend_resource_str(
        conn,
        playerId,
        String(gdCfg.resurrectNeedResource || "1111,0,30"),
        ctx,
      );
      if (!okSpend) return err(spendErr || "Kim Cương không đủ để hồi sinh");
      return ok({}, spendAv);
    }
    if (method === "startmatch") {
      const sh = loadGodDomainInvites();
      const team = teamForPlayer(sh);
      if (team && String(team.TeamInfo.LeaderId) !== pidStr) {
        return err("Chỉ đội trưởng mới bắt đầu ghép trận được");
      }
      const mates = team ? idsOf(team).filter((id) => id !== pidStr) : [];
      for (const mId of mates) {
        if (inMatch(mId)) {
          const mName = team.TeamInfo.TeamMember.find((m) => String(m.PlayerId) === mId)?.Name || "Đồng đội";
          return err(`${mName} đang ở trong trận khác`);
        }
      }
      for (const mId of mates) {
        setMate(mId, 2, team.TeamInfo);
      }
      st.State = 2;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      tell(mates, 8304);
      return ok({ State: 2, IP: godDomainHost(conn) });
    }
    if (method === "cancelmatch" || method === "cancel") {
      godCancelMates(conn, playerId);
      st.State = st.TeamInfo ? 1 : 0;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ State: st.State });
    }
  }

  if (module === "goddomain") {
    if (method === "getgoddomaindata") {
      syncGodTeam(conn, playerId, st);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({
        State: st.State,
        IP: godDomainHost(conn),
        LeaderId: st.LeaderId,
        HangUpResetTime: st.HangUpResetTime,
        MountInfo: st.PlaneModelId,
        PlaneModelId: st.PlaneModelId,
        ModelId: st.PlaneModelId,
        MountLv: st.MountLv,
        SlotInfo: st.SlotInfo,
        RewardState: godOpenBoxes(st),
        ScoreRewardState: st.ScoreRewardState || "",
        GainReward: st.ScoreRewardState || "",
        GainNum: toInt(st.Score, 0),
        ChallengeNum: toInt(st.Score, 0),
        WinNum: toInt(st.DayMatches, 0),
        Score: toInt(st.Score, 0),
      });
    }
    if (method === "drawfirstenterreward") {
      if (toInt(st.FirstEnterRewardState, 0) === 1) {
        return err("Bạn đã nhận phần thưởng lần đầu vào Thần Vực rồi");
      }
      st.FirstEnterRewardState = 1;
      const gdCfg = getLuaSingleCfg("GoddomainConfig.lua");
      const reward = rewardOrFallback(gdCfg.newClientReward, {
        PlayerAttr: [{ ResourceTypeSub: 1127, Num: 500 }],
        Chip: [{ ChipModelId: 28010001, Num: 1 }],
      });
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getgoddomainmountdata") {
      return ok({ MountInfo: st.Mounts });
    }
    if (method === "goddomainmountcombat") {
      const mountModelId = toInt(arg(data, 0, 26010001), 0);
      let ownedMount = st.Mounts.find((m) => toInt(m?.MountModelId, 0) === mountModelId);
      if (mountModelId <= 0) return err("Bạn chưa sở hữu Pháp Bảo này");
      if (!ownedMount && Array.isArray(st.MountList)) {
        const listedMount = st.MountList.find((m) => toInt(m?.ModelId ?? m?.MountModelId ?? m, 0) === mountModelId);
        if (listedMount !== undefined) {
          ownedMount = { MountModelId: mountModelId, Lv: Math.max(1, toInt(listedMount?.Lv, 1)) };
          st.Mounts.push(ownedMount);
        }
      }
      if (!ownedMount && mountModelId !== 26010001) return err("Bạn chưa sở hữu Pháp Bảo này");
      st.PlaneModelId = mountModelId;
      st.ModelId = mountModelId;
      st.MountLv = Math.max(1, toInt(ownedMount?.Lv, 1));
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PlaneModelId: st.PlaneModelId, ModelId: st.ModelId, MountLv: st.MountLv, SlotInfo: st.SlotInfo });
    }
    if (method === "goddomainplanelvup") {
      const mountTbl = getLuaItems("GoddomainMountModel.lua");
      const lvTbl = getLuaItems("GoddomainMountLvRelation.lua");
      const mountRow = mountTbl[String(st.PlaneModelId)] || mountTbl["26010001"] || {};
      const maxLv = Math.max(1, Math.min(10, toInt(mountRow.maxLevel, 5)));
      const curLv = Math.max(1, toInt(st.MountLv, 1));
      if (curLv >= maxLv) {
        return err("Pháp Bảo đã đạt cấp tối đa");
      }
      const lvRow = lvTbl[String(curLv)] || {};
      const costStr = String(lvRow.lvUpUseResource || "").replace(/\|\|\s*$/, "");
      let spendAv = {};
      if (costStr) {
        const [okSpend, spent, spendErr] = spend_resource_str(conn, playerId, costStr, ctx);
        if (!okSpend) return err(spendErr || "Không đủ tài nguyên nâng cấp Pháp Bảo");
        spendAv = spent || {};
      }
      st.MountLv = Math.min(maxLv, curLv + 1);
      const ownedMount = st.Mounts.find((m) => toInt(m.MountModelId, 0) === st.PlaneModelId);
      if (ownedMount) ownedMount.Lv = st.MountLv;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ PlaneModelId: st.PlaneModelId, ModelId: st.ModelId, MountLv: st.MountLv, SlotInfo: st.SlotInfo }, spendAv);
    }
    if (method === "drawchallengereward") {
      const winNum = toInt(arg(data, 0, 0), 0);
      const row = Object.values(getLuaItems("GoddomainWinnerboxRelation.lua")).find((r) => toInt(r?.winNum, 0) === winNum);
      if (!row || winNum <= 0) return err("Mốc Rương Ngày không hợp lệ");
      if (toInt(st.DayMatches, 0) < winNum) return err("Hôm nay chưa đủ số trận Thành Trên Mây");
      const claimed = new Set(String(st.DayBoxes || "").split(",").filter(Boolean));
      if (claimed.has(String(winNum))) return err("Hôm nay bạn đã nhận rương này rồi");
      const reward = rewardOrFallback(row.rewards, null);
      if (!reward) return err("Phần thưởng cấu hình không hợp lệ");
      claimed.add(String(winNum));
      st.DayBoxes = [...claimed].join(",");
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ RewardState: godOpenBoxes(st), BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "gainreward") {
      const gainNum = toInt(arg(data, 0, 30), 30);
      const gainTbl = getLuaItems("GoddomainGainRelation.lua");
      const gainRow = gainTbl[String(gainNum)] || null;
      if (!gainRow || !gainRow.reward) return err("Mốc thưởng công tích không tồn tại");
      const needScore = toInt(gainRow.needGain ?? gainRow.gainNum ?? gainRow.ID ?? gainNum, gainNum);
      if (toInt(st.Score, 0) < needScore) return err("Chưa đạt đủ công tích để nhận thưởng");
      const claimed = new Set(String(st.ScoreRewardState || "").split(",").filter(Boolean));
      if (claimed.has(String(gainNum))) return err("Phần thưởng công tích này đã nhận");
      claimed.add(String(gainNum));
      st.ScoreRewardState = [...claimed].join(",");
      const reward = rewardOrFallback(gainRow.reward, null);
      if (!reward) return err("Phần thưởng cấu hình không hợp lệ");
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ RewardState: st.ScoreRewardState, BaseGetGameResourceList: [reward] }, av);
    }
    if (method === "getgoddomainranktotalpage") {
      const tag = toInt(arg(data, 0, 0), 0);
      const { list, myRank } = godRankPage(conn, playerId, now, tag);
      return ok({ MyRank: myRank, TotalPage: list.length === 0 ? 0 : Math.ceil(list.length / 10) });
    }
    if (method === "getgoddomainrankdata") {
      const page = Math.max(1, toInt(arg(data, 0, 1), 1));
      const tag = toInt(arg(data, 1, 0), 0);
      const { list } = godRankPage(conn, playerId, now, tag);
      const pagedList = list.slice((page - 1) * 10, page * 10);
      return ok({ GodDomainRankInfo: { Rank: pagedList } });
    }
    if (method === "getgoddomainplayerrankdata") {
      // Lua calls GetGodDomainPlayerRankData({tag, PlayerId}); accept either 2-arg or 1-arg form
      const rawTarget = data.length >= 2 ? arg(data, 1, playerId) : arg(data, 0, playerId);
      const targetId = toStr(rawTarget) || playerId;
      const formation = _build_remote_formation(conn, playerId, targetId, ctx);
      return ok({ Formation: JSON.stringify(formation) });
    }
    const shopPayload = () => ({
      GoodsInfo: st.ShopGoods,
      RefreshUseResource: [{ ResourceTypeSub: 1605, ModelId: 16050010, Count: 1 }],
      RefreshUseDiamond: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 20 }],
    });
    if (method === "goddomainshopinfo") {
      return ok(shopPayload());
    }
    if (method === "refreshgoddomainshop") {
      const rawPay = arg(data, 0, undefined);
      const payType = toInt(rawPay, 0);
      const gdCfg = getLuaSingleCfg("GoddomainConfig.lua");
      const resourceCost = String(gdCfg.refreshUseResource || "1605,16050010,1");
      const diamondCost = String(gdCfg.refreshUseDiamond || "1111,0,20");
      let [okSpend, spendAv, spendErr] = spend_resource_str(
        conn, playerId, payType === 2 ? diamondCost : resourceCost, ctx
      );
      if (payType !== 2 && !okSpend) {
        [okSpend, spendAv, spendErr] = spend_resource_str(conn, playerId, diamondCost, ctx);
      }
      if (!okSpend) return err(spendErr || "Không đủ tài nguyên làm mới Cửa Hàng Thần Vực");
      st.ShopGoods = rollGodDomainShopGoods();
      st.ShopRolled = 2;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok(shopPayload(), spendAv);
    }
    if (method === "goddomainbuyshopgoods") {
      const rawIdx = arg(data, 0, 1);
      const idx = typeof rawIdx === "number" || typeof rawIdx === "string" ? Number(rawIdx) : 0;
      if (!Number.isSafeInteger(idx) || idx < 1) return err("Không tìm thấy vật phẩm Cửa Hàng Thần Vực");
      const item = st.ShopGoods.find((g) => toInt(g.Index, 0) === idx);
      if (!item) return err("Không tìm thấy vật phẩm Cửa Hàng Thần Vực");
      if (toInt(item.IfCanBuy, 1) === 0) return err("Vật phẩm đã bán");
      const consume0 = Array.isArray(item.Consume) && item.Consume[0] ? item.Consume[0] : { ResourceTypeSub: 1127, ModelId: 0, Count: 100 };
      const costCount = Math.max(0, toInt(consume0.Count, 100));
      let spendAv = {};
      if (costCount > 0) {
        const sub = toInt(consume0.ResourceTypeSub, 1127);
        if (sub === 1127 || sub === 2602) {
          const [okSpend, spent] = spend_wallet(conn, playerId, "GodDomainGlory", costCount);
          if (!okSpend) return err("Không đủ Vinh Dự Thần Vực");
          spendAv = spent || {};
        } else {
          const [okSpend, spent, spendErr] = spend_resource_str(conn, playerId, `${sub},${toInt(consume0.ModelId, 0)},${costCount}`, ctx);
          if (!okSpend) return err(spendErr || "Không đủ tài nguyên mua vật phẩm");
          spendAv = spent || {};
        }
      }
      item.IfCanBuy = 0;
      const g0 = Array.isArray(item?.Goods) && item.Goods[0] ? item.Goods[0] : { ResourceTypeSub: 1605, ModelId: 16050001, Count: 5 };
      const reward = parse_resource_str_to_reward(`${toInt(g0.ResourceTypeSub, 1605)},${toInt(g0.ModelId, 16050001)},${Math.max(1, toInt(g0.Count, 5))}`);
      const av = grant_reward_list(conn, playerId, [reward], ctx) || {};
      mergeAvatarDiff(av, spendAv);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ Index: idx, IfCanBuy: 0, BaseGetGameResourceList: [reward] }, av);
    }

    const rewardDay = Math.floor((now + 25200) / 86400);
    // Trận đang chơi nằm ở máy trận (goddomain_ws_engine), không lưu xuống dữ liệu người chơi
    const live = globalThis.__INU_GODDOMAIN__ || null;

    if (method === "enter" || method === "move") {
      const pointId = toInt(arg(data, 0, 1), 1);
      if (!live?.memberOf(playerId, playerId)) return err("Bạn chưa ở trong trận Thành Trên Mây");
      if (pointId < (method === "enter" ? 2 : 1) || pointId > (method === "enter" ? 6 : 7)) return err("Cứ điểm không hợp lệ");
      return ok({ PointId: pointId });
    }
    if (method === "occupy") {
      const pointId = toInt(arg(data, 0, 0), 0);
      // Vinh Dự cộng khi chiếm xong, xem creditGodOccupy
      const why = live ? live.startOccupy(playerId, pointId, now) : "Bạn chưa ở trong trận Thành Trên Mây";
      return why ? err(why) : ok({ PointId: pointId });
    }
    if (method === "quit") {
      return ok({});
    }
    if (method === "cancel") {
      godCancelMates(conn, playerId);
      st.State = st.TeamInfo ? 1 : 0;
      save_feature_state(conn, playerId, "v600_goddomain", st);
      return ok({ State: st.State });
    }
    if (method === "preparefight") {
      const foeId = toStr(arg(data, 0, ""));
      const foe = live?.foeOf(playerId, foeId);
      if (!foe) return err("Đối thủ không còn ở cứ điểm này");
      if (live.busyFoe(playerId, foe.PlayerId, now)) return err("Đồng đội đang đánh người này rồi");
      if (live.heldFight(playerId, foe.PlayerId, now)) return ok({});
      const fight = mp.buildRealOpponentFightInfo(conn, playerId, foe.SourceId || playerId, ctx, 12012005, foe.FAP, "goddomain");
      if (!foe.SourceId) {
        // Quân lấp chỗ là bản sao đội hình người chơi, mạnh yếu theo đúng lực chiến ghi trên màn
        uwar.weakenFoe(fight, foe.FAP / Math.max(1, toInt(p.fap, 1)));
        const team = fight.FightObjs?.[0];
        for (const h of team?.Heros?.slice(6, 12) || []) if (h?.NpcName === p.player_name) h.NpcName = foe.PlayerName;
        if (team?.TeamData?.[1]) team.TeamData[1].Fap = foe.FAP;
      }
      const guess = uwar.sealFight(fight);
      globalThis.__INU_PVP_JUDGE__?.start(playerId, "goddomain", fight, guess);
      live.holdFight(playerId, foe.PlayerId, fight, guess, now);
      return ok({});
    }
    if (method === "fight") {
      const targetId = toStr(arg(data, 0, ""));
      const held = live?.heldFight(playerId, targetId, now);
      if (!held) return err(live?.busyFoe(playerId, targetId, now) ? "Đồng đội đang đánh người này rồi" : "Đối thủ không còn ở cứ điểm này");
      if (!live.foeOf(playerId, targetId)) {
        live.dropFight(playerId);
        return err("Đối thủ không còn ở cứ điểm này");
      }
      const foe = live.memberOf(playerId, targetId);
      const isWin = (globalThis.__INU_PVP_JUDGE__?.verdict(playerId, "goddomain") ?? held.guess) === 1;
      const used = st.FightRewardDay === rewardDay ? toInt(st.DailyRewardedFights, 0) : 0;
      const gloryGain = used < GOD_DAILY_REWARDED ? (isWin ? 120 : 40) : 0;
      if (isWin) {
        st.KillNum = toInt(st.KillNum, 0) + 1;
        st.WinNum = toInt(st.WinNum, 0) + 1;
        st.Score = toInt(st.Score, 0) + GOD_MERIT;
      }
      let av = {};
      if (gloryGain > 0) {
        st.FightRewardDay = rewardDay;
        st.DailyRewardedFights = used + 1;
        st.Glory = toInt(st.Glory, 0) + gloryGain;
        av = { GodDomainGlory: updateWallet(conn, playerId, "GodDomainGlory", gloryGain) };
        noteGodGlory(conn, playerId, st, gloryGain, now, { win: isWin });
      }
      live.closeFight(playerId, isWin, gloryGain, now);
      save_feature_state(conn, playerId, "v600_goddomain", st);
      const win = isWin ? 1 : 0;
      return ok(
        {
          ...held.fight,
          FightResult: win,
          Win: isWin,
          IsWin: win,
          IsWinFight: win,
          Star: isWin ? 3 : 0,
          TargetName: foe?.PlayerName || "",
          TargetFap: toInt(foe?.FAP, 0),
          GloryGain: gloryGain,
          KillNum: st.KillNum,
          Glory: st.Glory,
        },
        av,
      );
    }
    if (method === "skill") {
      const skillId = toInt(arg(data, 0, 1), 1);
      return ok({ SkillId: skillId, CooldownEndTime: now + 30 });
    }
    if (method === "chat") {
      return ok({ Message: toStr(arg(data, 0, "")).slice(0, 300), Time: now });
    }
    if (method === "viewbattleinfo") {
      const me = live?.memberOf(playerId, playerId);
      return ok({
        Name: String(p.player_name || "Chiến Binh"),
        ServerName: `S${toInt(p.server_id, 1)}`,
        Lv: toInt(p.lv, 50),
        KillNum: toInt(me?.KillNum, 0),
        OccupyResNum: toInt(me?.OccupyResNum, 0),
        Glory: toInt(me?.Glory, 0),
      });
    }
    if (method === "viewfightreport") {
      return ok({ FightInfo: _round32g_fight_info(conn, playerId, ctx, 12012005, 20000, true, false, "goddomain", 1) });
    }
    if (method === "viewmemberinfo") {
      const who = live?.memberOf(playerId, toStr(arg(data, 0, playerId)) || playerId);
      if (!who) return err("Không tìm thấy người này trong trận");
      const form = _build_remote_formation(conn, playerId, (who.isBot && who.SourceId) || playerId, ctx);
      form.PlayerInfo = { ...form.PlayerInfo, Name: who.PlayerName, Lv: who.Lv, FAP: who.FAP };
      return ok({
        Formation: JSON.stringify(form),
        SlotFormationInfo: "[1,2,3,4,5,6]",
        HpAndRp: [],
        FightBrief: [],
        Fap: who.FAP,
      });
    }
  }

  return null;
}

// ============================================================================
// MAIN DISPATCHER
// ============================================================================

const PET2_METHODS = new Set([
  "activetal", "resettal", "petlvup", "petlvupmax", "petcombat",
  "petformationchange", "petrefine", "petrebirth", "learnskill", "forgetskill", "testadd",
]);

export function handle_v600_features_rpc(conn, player_id, key, data, ctx = null) {
  ctx ??= {};
  data = Array.isArray(data) ? data : (data === null || data === undefined ? [] : [data]);
  const lowerKey = String(key || "").toLowerCase();
  const dot = lowerKey.indexOf(".");
  if (dot < 0) return null;
  const module = lowerKey.slice(0, dot);
  const method = lowerKey.slice(dot + 1);

  // 1. Pet 2.0 + PetShop + TeamHunt
  if ((module === "pet" && PET2_METHODS.has(method)) || (module === "slot" && method === "petcombat")) {
    return handlePet2(conn, player_id, method, data, ctx);
  }
  if (module === "petshop") {
    return handlePetShop(conn, player_id, method, data, ctx);
  }

  // 2. Zhenjue expansion
  if (module === "zhenjue" || module === "zhenjueextra" || (module === "slot" && method === "onekeyzhenjuecombat")) {
    return handleZhenjue(conn, player_id, module, method, data, ctx);
  }

  // 3. Demon & DemonFashion
  if (module === "demon") {
    return handleDemon(conn, player_id, method, data, ctx);
  }

  // 3B. Warfare (Kết Giới) & WarfarespiritSlot
  if (module === "warfare" || module === "warfarespiritslot") {
    return handleWarfare(conn, player_id, module, method, data, ctx);
  }

  // 4. GodWeapon
  if (module === "godweapon") {
    return handleGodWeapon(conn, player_id, method, data, ctx);
  }

  // 5. GodIndia (Big & Small)
  if (module === "godindiabig" || ((module === "slot" || module === "equip") && method === "godindiacombat")) {
    return handleGodIndia(conn, player_id, module, method, data, ctx);
  }

  // 6. UpRed & MoveSoul
  if (["upred.stepup", "hero.herochangemodelid", "treasure.treasurechangemodelid", "treasuredebris.treasuredebriscomposeonekey"].includes(lowerKey)) {
    return handleUpRedAndMoveSoul(conn, player_id, lowerKey, data, ctx);
  }

  // 7. TimedActivity & Misc v600 RPCs
  const timedRes = handleTimedAndMisc(conn, player_id, lowerKey, data, ctx);
  if (timedRes !== null && timedRes !== undefined) return timedRes;


  // 9. FairPVP
  if (module === "fairpvp" || module === "fairpvpformation") {
    return handleFairPvp(conn, player_id, module, method, data, ctx);
  }

  // 10. Uncharted
  if (module === "uncharted" || module === "unchartedshop") {
    return handleUncharted(conn, player_id, module, method, data, ctx);
  }

  // 11. GodDomain + Team + Chip
  if (module === "goddomain" || module === "goddomainteam" || module === "goddomaintotal" || module === "goddomainchip") {
    return handleGodDomain(conn, player_id, module, method, data, ctx);
  }

  return null;
}
