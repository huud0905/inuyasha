import { HERO_MODELS, EQUIP_MODELS, hashPw, loadItems, normalizeHeroRebornId, nowTs, uuid4 } from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import { equipLvUpTo } from "./equip_lv_cost.js";
import * as admin_engine from "./admin_engine.js";
import { activeDrops, rollDrops } from "./event_effects.js";
import * as bot_players_engine from "./bot_players_engine.js";
import * as mp from "./multiplayer_store.js";
import { paidTotalVnd, vipFromVnd, vipProgressVnd } from "./first_charge.js";
import { takeAvatarDirty } from "./avatar_sync_queue.js";
import { nextSeqId, nextPlayerId, nextNumericSecret, resolveLegacyAccountId } from "./seq_id.js";
import { signStatelessSession, verifyStatelessSession } from "./player_snapshot_store.js";
import {
  saveGuideInfo,
  getPlayerFullInit,
  applyVitStaRegen,
  emptyEquipSlot,
  emptyTreasureSlot,
  buildSlotInfo,
  computeEquipArtifactInfo,
  recalcPlayerSlots,
  computeRedDotInfo,
  chapterBoxIds,
  resolveBoxSuffix,
  loadBattleNodeGraph,
  isValidStoryNodeId,
  getStoryNodeRow,
  getNextStoryNodeId,
  getChapterFirstNodeId,
  getChapterLastNodeId,
  repairPlayerBattleProgress,
  getChapterDict,
  upsertPlayerGoods,
  makeHeroRowAndDict,
  checkLevelUp,
  verifyClusterSsoToken,
} from "./server_init_helpers.js";
import { handle_economy_rpc } from "./rpc_economy_shops.js";
import { handle_battle_pass_rpc, battlePassSeasonNotice } from "./battle_pass.js"; // RPC Chiến Lệnh
import { handle_comeback_rpc, noteReturn } from "./comeback.js";
import { handle_guild_week_rpc, onGuildWeekRpc, guildWeekRedDot } from "./guild_week.js";
import { handle_world_boss_rpc, worldBossNotice } from "./world_boss.js";
import { handle_favorite_rpc } from "./favorites.js";
import { handle_skin_spin_rpc } from "./skin_spin.js";
import { syncEventTickets } from "./event_tickets.js";
import { addKcBonus, kcNote } from "./kc_bonus.js";
import { handle_invite_rpc, markBorn } from "./invite.js";
import { handle_gifts_rpc, record_daily_task_progress } from "./rpc_gifts_tasks.js";
import { record_profile_fight } from "./player_profile.js";
import { handle_social_rpc } from "./rpc_pvp_social.js";
import { handle_progression_rpc } from "./rpc_progression_items.js";
import { FIGHT_VERIFY_TOLERANCE, handle_pve_dungeons_rpc } from "./rpc_pve_dungeons.js";
import { handle_guild_pvp_team_rpc } from "./rpc_guild_pvp_team.js";
import { handle_events_activities_rpc, record_daily_login_progress, record_timed_diamond_spend } from "./rpc_events_activities.js";
import { handle_v600_features_rpc, buildBattlePetsArray } from "./rpc_v600_features.js";
function dailyResetBattleNodes(conn, player_id) {
  try {
    const vnDay = Math.floor((Math.floor(Date.now() / 1000) + 25200) / 86400);
    const state = load_feature_state(conn, player_id, "battle_daily_reset", () => ({ Day: 0 }));
    if (Number(state.Day) !== vnDay) {
      runExec(
        conn,
        "UPDATE player_battle_nodes SET fight_count = 0, reset_fight_count = 0 WHERE player_id = ? AND mode = 'battle'",
        [player_id]
      );
      state.Day = vnDay;
      save_feature_state(conn, player_id, "battle_daily_reset", state);
    }
  } catch (err) {
    console.error("dailyResetBattleNodes:", err.message);
  }
}

import { isQaBlockedModule, qaOnLogin, qaRefresh } from "./qa_accounts.js";
import { closedFeatureMessage } from "./closed_feature_gate.js";
import { compensateLostZhenjue } from "./zhenjue_compensation.js";
import { ledgerBegin, ledgerFlush, ledgerInvestBegin, ledgerSetSource, ledgerSnapshot } from "./resource_ledger.js";

// Các RPC tiêu kim cương chỉ bị giữ tạm rồi hoàn/chuyển lại, không tính vào tích lũy tiêu KC
const NON_CONSUMPTION_DIAMOND_RPCS = new Set(["auction.auction", "redbag.sendredbag", "guildwarfarebet.bet"]);
import { get_month_card_bonus, grant_reward_list, load_feature_state, save_feature_state, spend_currency } from "./rpc_common.js";
import { charge_sweep } from "./sweep_cost.js";
import {
  normStackNum,
  grantStackedEntity,
  splitStackForSingleUse,
  consumeStackedEntity,
  consumeStackedEntityBatch,
  mergeAvatarEntity,
  emitAvatarEntityDelta,
  serializeEquipRow,
} from "./entity_stack_helper.js";

/** Collect all hero/equip/treasure IDs currently equipped in player_slots or mate_slots. */
function getEquippedSlotEntityIds(conn, player_id) {
  const heroIds = new Set();
  const equipIds = new Set();
  const treasureIds = new Set();
  const slotRows = queryAll(
    conn,
    "SELECT hero_id, weapon_id, helmet_id, clothes_id, necklace_id, book_id, horse_id FROM player_slots WHERE player_id = ?",
    [player_id]
  );
  for (const s of slotRows) {
    if (s.hero_id) heroIds.add(String(s.hero_id));
    for (const c of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
      if (s[c]) equipIds.add(String(s[c]));
    }
    for (const c of ["book_id", "horse_id"]) {
      if (s[c]) treasureIds.add(String(s[c]));
    }
  }
  const mateRow = queryOne(
    conn,
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'mate_slots'",
    [player_id]
  );
  if (mateRow?.data_json) {
    try {
      const mData = JSON.parse(mateRow.data_json);
      if (Array.isArray(mData)) {
        for (const m of mData) {
          const hid = m && typeof m === "object" ? (m.HeroId ?? m.hero_id ?? "") : (typeof m === "string" ? m : "");
          if (hid && String(hid) !== "00000000-0000-0000-0000-000000000000") {
            heroIds.add(String(hid));
          }
        }
      } else if (mData && typeof mData === "object") {
        for (const m of Object.values(mData)) {
          const hid = m && typeof m === "object" ? (m.HeroId ?? m.hero_id ?? "") : (typeof m === "string" ? m : "");
          if (hid && String(hid) !== "00000000-0000-0000-0000-000000000000") {
            heroIds.add(String(hid));
          }
        }
      }
    } catch {}
  }
  return { heroIds, equipIds, treasureIds };
}

function buildRichHeroPayload(conn, player_id, row) {
  let skills = [];
  if (row.skills_json) {
    try { skills = JSON.parse(row.skills_json); } catch {}
  }
  const hid = String(row.id);
  const hmid = Number(row.hero_model_id);
  const hmCfg = HERO_MODELS[hmid] || {};
  const readFeat = (feat) => {
    try {
      const fr = queryOne(conn, "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ?", [player_id, feat]);
      return fr && fr.data_json ? JSON.parse(fr.data_json) : {};
    } catch {
      return {};
    }
  };

  const demonState = readFeat("v600_demon");
  const dMeta = (demonState?.Heroes && typeof demonState.Heroes === "object" ? demonState.Heroes[hid] : null) || {};
  const warfareState = readFeat("v600_warfare");
  const wfMeta = (warfareState?.Heroes && typeof warfareState.Heroes === "object" ? warfareState.Heroes[hid] : null) || {};
  const rebornState = readFeat("reborn");
  const rbMeta = (rebornState?.heroes && typeof rebornState.heroes === "object" ? rebornState.heroes[hid] : null) || {};

  const rebornId = normalizeHeroRebornId(hmCfg, Math.trunc(Number(rbMeta.RebornId ?? 0)) || 0);
  const rawSteps = Array.isArray(rbMeta.RebornStepInfo) ? rbMeta.RebornStepInfo : [];
  const rebornStepInfo = Array.from({ length: 4 }, (_, i) => {
    const f = rawSteps.find((s) => Math.trunc(Number(s?.Num ?? 0)) === i + 1);
    return { Num: i + 1, Status: Math.trunc(Number(f?.Status ?? 0)) ? 1 : 0 };
  });

  let upRedStepVal = 0;
  if (Number(hmCfg?.specialType || 0) === 255) {
    const urState = readFeat("v600_upred");
    upRedStepVal = Math.max(0, Math.trunc(Number(urState?.Step ?? 0)) || 0);
  }

  return {
    Id: row.id,
    HeroModelId: hmid,
    Lv: Number(row.lv),
    Step: Number(row.step),
    LiantiLv: Number(row.lianti_lv || 0),
    WarfareLv: Math.trunc(Number(wfMeta.WarfareLv ?? 0)) || 0,
    WarfareColorLv: Math.max(Math.trunc(Number(row.warfare_color_lv || 0)), Math.trunc(Number(wfMeta.WarfareColorLv ?? 0)) || 0),
    UpRedStep: upRedStepVal,
    DemonLv: Math.min(20, Math.max(0, Math.trunc(Number(dMeta.DemonLv ?? 0)) || 0)),
    DemonBuffId: Math.trunc(Number(dMeta.DemonBuffId ?? 0)) || 0,
    DemonBuff: Array.isArray(dMeta.DemonBuff) ? dMeta.DemonBuff.join(",") : String(dMeta.DemonBuff || ""),
    DemonFashion: String(dMeta.DemonFashion || "00000000-0000-0000-0000-000000000000"),
    DemonFashionModelId: Math.trunc(Number(dMeta.DemonFashionModelId ?? 0)) || 0,
    RebornId: rebornId,
    RebornStepInfo: rebornStepInfo,
    HP: Number(row.hp),
    AP: Number(row.ap),
    DEF: Number(row.def),
    Num: normStackNum(row.stack_num, 1),
    skills,
  };
}

function safeInt(val, fallback = 0) {
  if (val === null || val === undefined || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

const MAX_SAFE_CURRENCY = 9000000000000000;
function addSafeCurrency(base, gain) {
  const cur = Number.isFinite(Number(base)) ? Math.max(0, Math.trunc(Number(base))) : 0;
  const add = Number.isFinite(Number(gain)) ? Math.max(0, Math.trunc(Number(gain))) : 0;
  if (cur >= MAX_SAFE_CURRENCY) return MAX_SAFE_CURRENCY;
  if (add >= MAX_SAFE_CURRENCY - cur) return MAX_SAFE_CURRENCY;
  return cur + add;
}

const BENIGN_UNHANDLED_EXACT = new Set([
  "beat",
  "heartbeat",
  "ping",
  "poll",
  "getinfo",
  "getallinfo",
  "getinviteinfo",
  "getnoticelist",
  "getmyteaminfo",
  "getfriendsorguildmembers",
  "getranklist",
]);

function isBenignUnhandledProbeRpc(key) {
  const dot = key.indexOf(".");
  const method = dot >= 0 ? key.slice(dot + 1) : key;
  if (!method) return false;
  if (BENIGN_UNHANDLED_EXACT.has(method)) return true;
  if (/(?:reward|award|gift|box|prize|vit|sta|drop|goods|hero|equip|draw|buy|sell|use|claim)/.test(method)) {
    return false;
  }
  return /^(?:check|query|sync)/.test(method);
}

function queryOne(conn, sql, params = []) {
  return conn.execute(sql, params).fetchone();
}

function queryAll(conn, sql, params = []) {
  return conn.execute(sql, params).fetchall();
}

function runExec(conn, sql, params = []) {
  return conn.execute(sql, params);
}

const _sessionAdminSyncVer = new Map();

export function formatRpcResponse(value, avatar = null, status = 0, msg = undefined, includeAdminMeta = false) {
  const safeStatus = Number.isFinite(Number(status)) ? Math.trunc(Number(status)) : 0;
  const safeMsg =
    msg !== undefined && msg !== null
      ? String(msg)
      : safeStatus === 0
        ? "Thành công"
        : "Thao tác thất bại";
  const av = avatar ? { ...avatar } : {};
  let guildAvatar = null;
  if (av.__GuildAvatar && typeof av.__GuildAvatar === "object") {
    guildAvatar = av.__GuildAvatar;
    delete av.__GuildAvatar;
  }
  if (includeAdminMeta) {
    if (!av.TimedActivityOpenInfo) {
      av.TimedActivityOpenInfo = temp_unlimited_config.get_timed_activity_open_info();
    }
    if (!av.ModulesInfo) {
      const cachedMods = admin_engine.getCachedModulesInfo();
      if (Array.isArray(cachedMods) && cachedMods.length > 0) {
        av.ModulesInfo = cachedMods;
      }
    }
  }
  const resp = {
    Status: safeStatus,
    Msg: safeMsg,
    Message: safeMsg,
    TimeTick: nowTs(),
    Avatar: av,
    Value: value === undefined ? {} : value,
  };
  if (guildAvatar) {
    resp.GuildAvatar = guildAvatar;
  }
  return resp;
}

function overlayPersistedPlayerExtras(conn, player_id, pinfo) {
  if (!conn || !player_id || !pinfo || typeof pinfo !== "object") return pinfo;
  try {
    const gRow = queryOne(
      conn,
      "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'guild_state'",
      [player_id]
    );
    if (gRow?.data_json) {
      const gst = JSON.parse(gRow.data_json);
      if (gst && gst.Contribution !== undefined) {
        pinfo.Contribution = safeInt(gst.Contribution, pinfo.Contribution || 0);
      }
    }
  } catch {
    // ignore
  }
  return pinfo;
}

export function buildStoryFightSides(conn, player_id, ch_id, node_id, star_lv) {
  const common = {
    HIT: 10000,
    DOD: 0,
    TEN: 0,
    BLO: 0,
    BOG: 0,
    CRId: 0,
    TEND: 0,
    RaceId: 1,
    DAM: 0,
    CP: 0,
    BCP: 0,
    CPR: 0,
    BCPR: 0,
    DAMADD: 0,
    DAMCUT: 0,
    DAMADDR: 0,
    DAMCUTR: 0,
    RADAMADDR: 0,
    RADAMCUTR: 0,
    RBDAMADDR: 0,
    RBDAMCUTR: 0,
    RCDAMADDR: 0,
    RCDAMCUTR: 0,
  };

  const fashionModels = apk_config_engine._load_items("FashionModel.json") || {};
  const demonFashionModels = apk_config_engine._load_items("DemonFashionModel.json") || {};

  function _fighter(hmid, hp, ap, df, rp = 50, cri = 500, is_boss = false, is_ally = false, step = 0, lv = 1, prop = null, skin = null) {
    let resolvedHmid = Number(hmid) || 0;
    if (Number(step) >= 1) {
      if (resolvedHmid === 12010001) resolvedHmid = 12010009;
      else if (resolvedHmid === 12010004) resolvedHmid = 12010010;
    }
    const hm = HERO_MODELS[resolvedHmid] || {};
    let large = hm.largePic || "hero_beikongzhidecunminnan";
    let naId = Number(hm.NAID || 1001129);
    let raId = Number(hm.RAID || 1002129);
    const demonLv = Math.min(20, Math.max(0, Number(skin?.demonLv || 0)));
    const demonFashionId = Math.max(0, Number(skin?.demonFashionId || 0));
    const fashionModelId = Math.max(0, Number(skin?.fashionModelId || 0));
    const isProto =
      apk_story_fap_engine.ALL_PROTAGONIST_MODEL_IDS.has(resolvedHmid) ||
      Number(hm.specialType || 0) === 255;

    if (demonFashionId > 0) {
      const dfm = demonFashionModels[demonFashionId] || demonFashionModels[String(demonFashionId)] || null;
      if (dfm) {
        if (dfm.actionPic) large = String(dfm.actionPic);
        if (dfm.NAID) naId = Number(dfm.NAID);
        if (dfm.RAID) raId = Number(dfm.RAID);
      }
    } else if (isProto && fashionModelId > 0) {
      const fm = fashionModels[fashionModelId] || fashionModels[String(fashionModelId)] || null;
      if (fm) {
        if (fm.actionPic) large = String(fm.actionPic);
        if (fm.NAID) naId = Number(fm.NAID);
        if (fm.RAID) raId = Number(fm.RAID);
      }
    }

    const p = prop && typeof prop === "object" ? prop : {};
    const resolvedBuffList = p.BuffList != null
      ? (Array.isArray(p.BuffList) ? p.BuffList.join(",") : String(p.BuffList))
      : (is_ally
          ? apk_story_fap_engine.resolve_hero_battle_buff_list(
              resolvedHmid,
              step,
              Number(skin?.rebornId || 0),
              skin?.demonBuff || ""
            )
          : "");
    return {
      ...common,
      HeroModelId: resolvedHmid,
      NpcName: is_ally ? "" : (hm.name || ""),
      NAId: naId,
      RAId: is_ally ? apk_story_fap_engine.resolve_hero_rage_skill(resolvedHmid, Number(skin?.rebornId || 0), raId) : raId,
      LargePic: large,
      Quality: Number(hm.quality || 6),
      RaceId: Number(hm.raceID || 1),
      Lv: Number(lv),
      HP: Number(hp),
      TotalHp: Number(hp),
      AP: Number(ap),
      DEF: Number(df),
      RP: Number(p.RP ?? rp),
      HIT: Number(p.HIT ?? common.HIT),
      DOD: Number(p.DOD ?? common.DOD),
      CRI: Number(p.CRI ?? cri),
      TEN: Number(p.TEN ?? common.TEN),
      BLO: Number(p.BLO ?? common.BLO),
      BOG: Number(p.BOG ?? common.BOG),
      CRId: Number(p.CRId ?? p.CRID ?? common.CRId),
      TEND: Number(p.TEND ?? common.TEND),
      CP: Number(p.CP ?? common.CP),
      BCP: Number(p.BCP ?? common.BCP),
      CPR: Number(p.CPR ?? common.CPR),
      BCPR: Number(p.BCPR ?? common.BCPR),
      DAMADD: Number(p.DAMADD ?? common.DAMADD),
      DAMCUT: Number(p.DAMCUT ?? common.DAMCUT),
      DAMADDR: Number(p.DAMADDR ?? common.DAMADDR),
      DAMCUTR: Number(p.DAMCUTR ?? common.DAMCUTR),
      RADAMADDR: Number(p.RADAMADDR ?? common.RADAMADDR),
      RADAMCUTR: Number(p.RADAMCUTR ?? common.RADAMCUTR),
      RBDAMADDR: Number(p.RBDAMADDR ?? common.RBDAMADDR),
      RBDAMCUTR: Number(p.RBDAMCUTR ?? common.RBDAMCUTR),
      RCDAMADDR: Number(p.RCDAMADDR ?? common.RCDAMADDR),
      RCDAMCUTR: Number(p.RCDAMCUTR ?? common.RCDAMCUTR),
      BuffList: is_ally
        ? apk_story_fap_engine.apply_battle_buff_rules(resolvedBuffList, naId, is_ally ? p.WFX : 0)
        : resolvedBuffList,
      IsBoss: Boolean(is_boss),
      BodyTypeR: is_boss ? 14000 : 10000,
      Step: Number(step),
      RebornStep: 0,
      DemonLv: demonLv,
      DemonFashionId: demonFashionId,
    };
  }

  const slot_rows = queryAll(
    conn,
    "SELECT * FROM player_slots WHERE player_id = ? ORDER BY slot_id ASC",
    [player_id]
  );
  const hero_rows = queryAll(
    conn,
    "SELECT * FROM player_heroes WHERE player_id = ?",
    [player_id]
  );
  const hero_by_id = {};
  for (const r of hero_rows) hero_by_id[r.id] = r;

  const sp_row = queryOne(
    conn,
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'slot_props'",
    [player_id]
  );
  let slot_props_map = {};
  if (sp_row && sp_row.data_json) {
    try {
      slot_props_map = JSON.parse(sp_row.data_json);
    } catch (e) {
      slot_props_map = {};
    }
  }

  const sf_row = queryOne(
    conn,
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'slot_formation'",
    [player_id]
  );
  const slot_to_pos = {};
  if (sf_row && sf_row.data_json) {
    try {
      const sf_raw = JSON.parse(sf_row.data_json);
      if (sf_raw && typeof sf_raw === "object") {
        for (let pos = 1; pos <= 6; pos++) {
          const sid_val = Number(sf_raw[`Formation${pos}`] || 0);
          if (sid_val >= 1 && sid_val <= 6 && !(sid_val in slot_to_pos)) {
            slot_to_pos[sid_val] = pos;
          }
        }
      }
    } catch (e) {
      // fallback
    }
  }

  const p_fashion_row = queryOne(conn, "SELECT fashion_model_id FROM players WHERE player_id = ?", [player_id]);
  const f_state_row = queryOne(
    conn,
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'fashion'",
    [player_id]
  );
  let fashionStateObj = {};
  if (f_state_row && f_state_row.data_json) {
    try { fashionStateObj = JSON.parse(f_state_row.data_json) || {}; } catch {}
  }
  const equippedFashionModelId = Math.max(
    0,
    Number(p_fashion_row?.fashion_model_id || fashionStateObj.DressModelId || fashionStateObj.FashionModelId || 0)
  );

  const dm_state_row = queryOne(
    conn,
    "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'v600_demon'",
    [player_id]
  );
  let demonHeroesMap = {};
  if (dm_state_row && dm_state_row.data_json) {
    try {
      const parsedDm = JSON.parse(dm_state_row.data_json);
      if (parsedDm?.Heroes && typeof parsedDm.Heroes === "object") demonHeroesMap = parsedDm.Heroes;
    } catch {}
  }

  // Số lần chuyển sinh lưu ở trạng thái "reborn", không có trong bảng tướng
  let rebornHeroesMap = {};
  try {
    const rb_state_row = queryOne(conn, "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'reborn'", [player_id]);
    rebornHeroesMap = JSON.parse(rb_state_row?.data_json || "{}")?.heroes || {};
  } catch {}

  const heros = Array.from({ length: 12 }, () => ({}));
  let ally_fsp = 0;
  let ally_fap = 0;
  const ally_aps = [];
  const ally_hps = [];

  for (const s of slot_rows) {
    const sid = Number(s.slot_id);
    const hid = s.hero_id || "";
    if (sid >= 1 && sid <= 6 && hid && hid in hero_by_id) {
      const h_rec = hero_by_id[hid];
      const hmid = Number(s.hero_model_id || h_rec.hero_model_id);
      const hp = Math.max(1200, Number(s.hp || h_rec.hp || 1200));
      const ap = Math.max(320, Number(s.ap || h_rec.ap || 320));
      const df = Math.max(100, Number(s.def || h_rec.def || 100));
      const eff_hp = Math.max(hp, sid > 1 ? 2500 : 2200);
      const eff_ap = Math.max(ap, sid > 1 ? 900 : 650);
      const pos = slot_to_pos[sid] || sid;
      const dMeta = demonHeroesMap[String(hid)] || {};
      const heroDemonLv = Math.max(Number(h_rec.demon_lv || 0), Number(dMeta.DemonLv || 0));
      const heroDemonFashionId = Number(dMeta.DemonFashionModelId || h_rec.demon_fashion_model_id || 0);

      heros[pos - 1] = _fighter(
        hmid, eff_hp, eff_ap, df, 50, 1000,
        false, true, Number(h_rec.step || 0),
        Number(h_rec.lv || 1),
        slot_props_map[String(sid)],
        {
          fashionModelId: equippedFashionModelId,
          demonFashionId: heroDemonFashionId,
          demonLv: heroDemonLv,
          rebornId: normalizeHeroRebornId(HERO_MODELS[hmid], Number(rebornHeroesMap[String(hid)]?.RebornId || 0)),
          demonBuff: dMeta.DemonBuff || h_rec.demon_buff || "",
        }
      );
      ally_fsp += Math.max(200, Number(s.fsp || 200));
      ally_fap += Math.max(1000, Number(s.fap || 1000));
      ally_aps.push(eff_ap);
      ally_hps.push(eff_hp);
    }
  }

  if (ally_aps.length === 0) {
    heros[0] = _fighter(12011005, 5000, 1200, 300, 50, 1000, false, true);
    ally_fsp = 500;
    ally_fap = 2469;
    ally_aps.push(1200);
    ally_hps.push(5000);
  }

  const stage_lv = apk_story_fap_engine.compute_story_stage_level(ch_id, node_id);
  const fighter_lv = Math.max(1, Math.min(100, stage_lv));
  const fallback_step = Math.min(10, Math.floor(stage_lv / 10));
  const wave = apk_story_fap_engine.build_story_enemy_wave(
    ch_id, node_id, ally_aps, ally_hps, HERO_MODELS, star_lv, ally_fap
  );

  let enemy_fap = 0;
  for (const entry of wave) {
    const [idx, emid, ehp, eap, edf, is_b, u_step, u_rp, u_cri] = entry;
    const step = Number.isFinite(u_step) ? u_step : fallback_step;
    const rp = Number.isFinite(u_rp) ? u_rp : (is_b ? 50 : 25);
    const cri = Number.isFinite(u_cri) ? u_cri : 400;
    heros[idx] = _fighter(emid, ehp, eap, edf, rp, cri, is_b, false, step, fighter_lv);
    enemy_fap += Math.floor(ehp + eap * 10 + edf * 10);
  }

  const raw_enemy_fsp = Math.max(100, Math.trunc(6 * (110 + stage_lv * 9)));
  const eff_star = Math.max(1, Math.min(3, Number(star_lv) || 1));
  const enemy_fsp = eff_star === 1
    ? Math.min(raw_enemy_fsp, Math.max(100, Math.trunc(ally_fsp * 0.75)))
    : (eff_star === 2
      ? Math.min(raw_enemy_fsp, Math.max(100, Math.trunc(ally_fsp * 0.90)))
      : raw_enemy_fsp);

  return {
    heros,
    allySlots6: heros.slice(0, 6),
    enemySlots6: heros.slice(6),
    allyFsp: ally_fsp,
    allyFap: ally_fap,
    enemyFsp: enemy_fsp,
    enemyFap: Math.max(400, enemy_fap),
  };
}

function repairChapterStarCounts(conn, player_id) {
  const rows = queryAll(
    conn,
    `SELECT node_id, MAX(star_count) AS star_count
     FROM player_battle_nodes
     WHERE player_id = ? AND mode = 'battle' AND star_count > 0
     GROUP BY node_id`,
    [player_id]
  );

  const starsByChapter = new Map();
  for (const row of rows) {
    const nodeRow = getStoryNodeRow(Number(row.node_id));
    if (!nodeRow) continue;
    const chapterId = Number(nodeRow.chapterModelID);
    starsByChapter.set(chapterId, (starsByChapter.get(chapterId) || 0) + Number(row.star_count));
  }

  for (const [chapterId, stars] of starsByChapter) {
    runExec(
      conn,
      `UPDATE player_chapters SET star_count = ?
       WHERE player_id = ? AND chapter_id = ? AND COALESCE(star_count, 0) < ?`,
      [stars, player_id, chapterId, stars]
    );
  }
}

function getNodeMaxAttempts(node_id) {
  const row = getStoryNodeRow(Number(node_id));
  const n = Number(row && row.fightNumMax);
  return Number.isFinite(n) && n > 0 ? n : 10;
}

// Thẻ trận ải đang chờ judge (Lua thật) phán quyết, theo từng người chơi: { ch_id, node_id, star }
const _storyJudgeTags = new Map();
// Ải thua chưa thắng lại cần RandNum mới để không lặp lại đúng trận thua cố định
const _storyLost = new Map();
const storyKey = (node_id, star) => `${node_id}_${Math.max(1, Math.min(3, star || 1))}`;

// Trích xuất cấu trúc storyFightInfo dùng chung giữa battle.getfightinfo và ensureStoryJudgeForClaim
function buildStoryFightInfo(conn, player_id, ch_id, node_id, star_lv) {
  const { heros, allyFsp, allyFap, enemyFsp, enemyFap } =
    buildStoryFightSides(conn, player_id, ch_id, node_id, star_lv);

  return {
    FightObjs: [
      {
        Heros: heros,
        TeamData: [
          { Fsp: allyFsp, Fap: allyFap },
          { Fsp: enemyFsp, Fap: enemyFap },
        ],
        RandNum: _storyLost.get(String(player_id))?.has(storyKey(node_id, star_lv))
          ? Math.floor(Math.random() * 1000000000) + 1
          : 12345,
        IsPVP: false,
        Pets: buildBattlePetsArray(conn, player_id, null, heros),
      },
    ],
  };
}

// Khôi phục phiên thẩm định Lua cho ải chính tuyến khi server khởi động lại giữa trận
export function ensureStoryJudgeForClaim(conn, player_id, data) {
  try {
    const pid = String(player_id || "").trim();
    if (!pid || _storyJudgeTags.has(pid) || temp_unlimited_config.is_unlimited()) {
      return false;
    }
    const ch_id = safeInt(data?.[0], 11);
    const node_id = safeInt(data?.[1], 1111);
    const rawStar = safeInt(data?.[2], 1) || 1;
    const star = Math.max(1, Math.min(3, rawStar));

    let winRaw = data?.[3];
    if (winRaw !== null && typeof winRaw === "object" && "value" in winRaw) {
      winRaw = winRaw.value;
    }
    const isWin = winRaw === 1 || winRaw === true || winRaw === "1" || winRaw === "true";
    if (!isWin) return false;

    if (!getStoryNodeRow(node_id)) return false;

    const prev_story_nd = queryOne(
      conn,
      "SELECT flag, star_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND node_id = ?",
      [pid, node_id]
    );
    const prev_story_flag = prev_story_nd ? Number(prev_story_nd.flag) : 0;
    const prev_story_star = prev_story_nd && prev_story_nd.star_count !== null && prev_story_nd.star_count !== undefined
      ? Number(prev_story_nd.star_count)
      : 0;

    if (prev_story_flag >= 2 && star <= prev_story_star) return false;

    const storyFightInfo = buildStoryFightInfo(conn, pid, ch_id, node_id, star);
    globalThis.__INU_PVP_JUDGE__?.start(pid, "story", storyFightInfo, null);
    _storyJudgeTags.set(pid, { ch_id, node_id, star });
    return true;
  } catch (e) {
    return false;
  }
}

// Tỉ lệ lực chiến tối thiểu (ta/địch) để tin kết quả thắng của client khi mô phỏng server nghiêng về thua
const STORY_VERIFY_FAP_TRUST_RATIO = 0.8;

export function _settle_battle_fight(conn, player_id, data, target_cs_hp) {
  const ch_id = data && data.length > 0 ? safeInt(data[0], 11) : 11;
  const node_id = data && data.length > 1 ? safeInt(data[1], 1111) : 1111;
  if (!temp_unlimited_config.is_unlimited()) {
    dailyResetBattleNodes(conn, player_id);
  }
  const raw_star = data && data.length > 2 && data[2] !== null && data[2] !== undefined ? safeInt(data[2], 0) : 0;
  let raw_win = data && data.length > 3 ? data[3] : true;
  if (raw_win !== null && typeof raw_win === "object") {
    raw_win = raw_win.value;
  }
  let is_win = true;
  if (typeof raw_win === "string") {
    const s = raw_win.trim().toLowerCase();
    is_win = s !== "false" && s !== "0" && s !== "no" && s !== "";
  } else {
    is_win = Boolean(raw_win);
  }

  const nodeRow = getStoryNodeRow(node_id);
  const node_star = Math.max(1, Number(nodeRow?.starCount ?? 3));

  const p_stats = queryOne(
    conn,
    "SELECT lv, vit, gold, hero_exp, star_count FROM players WHERE player_id = ?",
    [player_id]
  );
  const cur_lv = p_stats ? Number(p_stats.lv) : 1;
  const cur_vit = p_stats ? Number(p_stats.vit) : 200;
  const cur_gold = p_stats ? Number(p_stats.gold) : 100000;
  const cur_hexp = p_stats ? Number(p_stats.hero_exp) : 5000;
  const cur_star_count = p_stats && p_stats.star_count !== null && p_stats.star_count !== undefined ? Number(p_stats.star_count) : 0;

  const prev_nd = queryOne(
    conn,
    "SELECT flag, fight_count, star_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND node_id = ?",
    [player_id, node_id]
  );
  if (prev_nd && !temp_unlimited_config.is_unlimited()) {
    const maxNodeAttempts = getNodeMaxAttempts(node_id);
    if (maxNodeAttempts < 99 && Number(prev_nd.fight_count || 0) >= maxNodeAttempts) {
      return formatRpcResponse({}, null, -1, "Đã hết lượt khiêu chiến ải này hôm nay!");
    }
  }
  const prev_flag = prev_nd ? Number(prev_nd.flag) : 0;
  const prev_star = prev_nd && prev_nd.star_count !== null && prev_nd.star_count !== undefined ? Number(prev_nd.star_count) : 0;

  if (!nodeRow) {
    return formatRpcResponse({}, null, -1, "Ải chiến đấu không tồn tại!");
  }
  if (node_id !== 1111 && prev_flag <= 0) {
    const chRow = queryOne(
      conn,
      "SELECT chapter_id FROM player_chapters WHERE player_id = ? AND chapter_id = ? LIMIT 1",
      [player_id, ch_id]
    );
    const chFirstNode = ch_id * 100 + 11;
    let predCleared = false;
    for (const predId of [node_id - 1, getChapterLastNodeId(ch_id - 1)]) {
      if (!Number.isFinite(predId) || predId <= 0 || getNextStoryNodeId(predId) !== node_id) continue;
      const predRow = queryOne(
        conn,
        "SELECT flag FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND node_id = ?",
        [player_id, predId]
      );
      if (predRow && Number(predRow.flag) >= 2) {
        predCleared = true;
        break;
      }
    }
    if (predCleared && !chRow) {
      runExec(
        conn,
        "INSERT INTO player_chapters (player_id, chapter_id, star_count) VALUES (?, ?, 0) ON CONFLICT(player_id, chapter_id) DO NOTHING",
        [player_id, ch_id]
      );
    }
    if (!predCleared && (!chRow || node_id !== chFirstNode)) {
      return formatRpcResponse({}, null, -1, "Ải này chưa được mở khóa trên máy chủ. Hãy thoát game rồi vào lại!");
    }
  }

  const earned_star = raw_star > 0 ? Math.min(node_star, raw_star, prev_star + 1) : Math.min(node_star, prev_star + 1);
  let serverRejected = false;
  const needStoryVerify = is_win && (prev_flag < 2 || earned_star > prev_star) && !temp_unlimited_config.is_unlimited();
  // Judge (Lua thật, 30 hiệp, bên còn tướng thắng) chỉ dùng để CHẤP NHẬN thắng; thẻ dùng một lần và phải khớp ải/sao
  let judgeAccepted = false;
  if (needStoryVerify) {
    const judgeStar = Math.max(1, Math.min(3, raw_star || 1));
    const tag = _storyJudgeTags.get(String(player_id));
    _storyJudgeTags.delete(String(player_id));
    if (tag && tag.ch_id === ch_id && tag.node_id === node_id && tag.star === judgeStar) {
      judgeAccepted = globalThis.__INU_PVP_JUDGE__?.verdict(String(player_id), "story") === 1;
    }
  }
  if (needStoryVerify && !judgeAccepted) {
    const star_lv = Math.max(1, Math.min(3, raw_star || 1));
    const { allySlots6, enemySlots6, allyFsp, allyFap, enemyFsp, enemyFap } =
      buildStoryFightSides(conn, player_id, Number(nodeRow.chapterModelID), node_id, star_lv);
    const boostedAllySlots = allySlots6.map((fighter) => Object.keys(fighter).length === 0 ? fighter : {
      ...fighter,
      HP: fighter.HP * FIGHT_VERIFY_TOLERANCE,
      AP: fighter.AP * FIGHT_VERIFY_TOLERANCE,
    });
    is_win = mp.simulateQuickPvpTeams(
      boostedAllySlots, enemySlots6, allyFsp, enemyFsp, allyFap, enemyFap, { unlimitedRounds: true }
    );
    if (!is_win && Number(enemyFap) > 0 && Number(allyFap) >= Number(enemyFap) * STORY_VERIFY_FAP_TRUST_RATIO) {
      is_win = true;
    }
    serverRejected = !is_win;
    if (serverRejected) {
      const ratio = Number(enemyFap) > 0 ? Number(allyFap) / Number(enemyFap) : null;
      console.warn("[FightVerify] story win rejected", {
        player_id,
        node_id,
        star_lv,
        allyFap,
        enemyFap,
        ratio,
      });
      recordError({
        kind: "tran_tu_choi",
        playerId: String(player_id),
        source: "Battle.Fight",
        message: "Trận thắng ải bị máy chủ từ chối",
        detail: {
          ai: node_id,
          sao: star_lv,
          luc_chien: allyFap,
          luc_chien_dich: enemyFap,
          ti_le: ratio !== null ? Number(ratio.toFixed(2)) : null,
          cham_lai: globalThis.__INU_PVP_JUDGE__?.explain?.(String(player_id), "story") ?? null,
        },
      });
    }
  }

  if (!is_win) {
    const lostPid = String(player_id);
    let lostSet = _storyLost.get(lostPid);
    if (!lostSet) _storyLost.set(lostPid, (lostSet = new Set()));
    lostSet.add(storyKey(node_id, raw_star));
    return formatRpcResponse({
      IsSuccess: "False",
      ...(serverRejected ? { ServerVerified: "Lose" } : {}),
      BaseGetGameResourceList: [],
      TargetCsHp: target_cs_hp,
      CurrentChapter: getChapterDict(conn, player_id, ch_id),
      CurrentNode: {
        NodeModelId: node_id,
        Flag: prev_flag || 1,
        FightCount: prev_nd ? Number(prev_nd.fight_count) : 0,
        StarCount: prev_star,
        FightTime: 0,
        ResetFightCount: 0,
        ResetFightTime: 0,
      },
      IsTriggerTrader: false,
    });
  }

  const wonSet = _storyLost.get(String(player_id));
  if (wonSet) {
    wonSet.delete(storyKey(node_id, raw_star));
    if (wonSet.size === 0) _storyLost.delete(String(player_id));
  }

  // Enforce VIT >= 5 (keep Lv <= 3 tutorial safe and Unlimited Mode free)
  if (!temp_unlimited_config.is_unlimited() && cur_lv > 3 && cur_vit < 5) {
    return formatRpcResponse({}, null, -1119, "Không đủ Thể Lực!");
  }

  const new_node_star = Math.max(prev_star, earned_star);
  const star_gain = Math.max(0, new_node_star - prev_star);
  const new_star_count = cur_star_count + star_gain;
  const is_first_clear = prev_flag < 2;

  const mc_bonus = get_month_card_bonus(conn, player_id);
  const gained_exp = Math.trunc(10 * Math.max(1, cur_lv) * mc_bonus.exp);
  const [raw_gained_gold, gained_hexp, node_drop] = apk_story_fap_engine.resolve_battle_node_rewards(node_id, is_first_clear);
  const event_drop = rollDrops(activeDrops(conn, 4433)); // Sự kiện 4433: Ải Thường rơi thêm đồ
  const drop_reward = event_drop
    ? apk_config_engine.merge_reward_dict(structuredClone(node_drop ?? {}), event_drop)
    : node_drop;
  const gained_gold = Math.trunc(raw_gained_gold * mc_bonus.gold);

  runExec(
    conn,
    `INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag, fight_count, star_count)
     VALUES (?, 'battle', ?, ?, 2, 1, ?)
     ON CONFLICT(player_id, mode, chapter_id, node_id) DO UPDATE SET
       flag = 2,
       fight_count = fight_count + 1,
       star_count = MAX(star_count, ?)`,
    [player_id, ch_id, node_id, new_node_star, new_node_star]
  );

  const next_node = getNextStoryNodeId(node_id);
  const next_node_row = next_node !== null ? getStoryNodeRow(next_node) : null;
  let next_ch = ch_id;
  if (next_node !== null && next_node_row) {
    next_ch = Number(next_node_row.chapterModelID);
    runExec(
      conn,
      `INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag)
       VALUES (?, 'battle', ?, ?, 1)
       ON CONFLICT(player_id, mode, chapter_id, node_id) DO UPDATE SET flag = MAX(flag, 1)`,
      [player_id, next_ch, next_node]
    );
    runExec(
      conn,
      `INSERT INTO player_chapters (player_id, chapter_id, star_count)
       VALUES (?, ?, 0)
       ON CONFLICT(player_id, chapter_id) DO NOTHING`,
      [player_id, next_ch]
    );
  }

  const ch_stars_row = queryOne(
    conn,
    "SELECT COALESCE(SUM(star_count), 0) AS stars FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND chapter_id = ?",
    [player_id, ch_id]
  );
  const ch_stars = Number(ch_stars_row?.stars ?? 0);

  if (node_id === getChapterLastNodeId(ch_id)) {
    runExec(
      conn,
      "UPDATE player_chapters SET star_count = ?, if_pass = 1 WHERE player_id = ? AND chapter_id = ?",
      [ch_stars, player_id, ch_id]
    );
  } else {
    runExec(
      conn,
      "UPDATE player_chapters SET star_count = ? WHERE player_id = ? AND chapter_id = ?",
      [ch_stars, player_id, ch_id]
    );
  }

  const unlocked_suffixes = apk_story_fap_engine.get_unlocked_road_boxes_for_node(ch_id, node_id);
  for (const suffix of unlocked_suffixes) {
    runExec(
      conn,
      `UPDATE player_chapters SET can_draw_road_box_${suffix} =
       CASE WHEN can_draw_road_box_${suffix} = 0 THEN 1 ELSE can_draw_road_box_${suffix} END
       WHERE player_id = ? AND chapter_id = ?`,
      [player_id, ch_id]
    );
  }

  const reward_equips = [];
  const reward_goods = [];
  const goods_avatar = {};
  let drop_avatar = {};

  if (drop_reward && Object.keys(drop_reward).length > 0) {
    drop_avatar = grant_reward_list(conn, player_id, [drop_reward], {
      upsert_player_goods: upsertPlayerGoods,
      check_level_up: checkLevelUp,
      make_hero_row: makeHeroRowAndDict,
    }) || {};
    if (drop_avatar.GoodsInfo) {
      Object.assign(goods_avatar, drop_avatar.GoodsInfo);
    }
  }

  const new_vit = temp_unlimited_config.is_unlimited()
    ? temp_unlimited_config.UNLIMITED_STAMINA
    : Math.max(0, cur_vit - 5);
  const new_gold = addSafeCurrency(cur_gold, gained_gold);
  const new_hexp = addSafeCurrency(cur_hexp, gained_hexp);

  runExec(
    conn,
    "UPDATE players SET vit = ?, gold = ?, hero_exp = ?, star_count = ? WHERE player_id = ?",
    [new_vit, new_gold, new_hexp, new_star_count, player_id]
  );

  const avatar = checkLevelUp(conn, player_id, gained_exp) || {};
  avatar.VIT = new_vit;
  avatar.Gold = new_gold;
  avatar.HeroEXP = new_hexp;
  avatar.StarCount = new_star_count;
  if (Object.keys(goods_avatar).length > 0) {
    avatar.GoodsInfo = goods_avatar;
  }
  const red_dots = computeRedDotInfo(conn, player_id);
  if (node_id === 1113 && is_first_clear) {
    red_dots["1400"] = 1;
  }
  if (Object.keys(red_dots).length > 0) {
    avatar.RedDotInfo = red_dots;
  }

  const cur_ch_obj = getChapterDict(conn, player_id, ch_id);
  const next_ch_obj = next_node !== undefined && next_node !== null && next_ch !== ch_id
    ? getChapterDict(conn, player_id, next_ch)
    : null;

  const cur_nd = queryOne(
    conn,
    "SELECT * FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND node_id = ?",
    [player_id, node_id]
  );
  let nxt_nd = null;
  if (next_node !== undefined && next_node !== null && next_ch === ch_id) {
    nxt_nd = queryOne(
      conn,
      "SELECT * FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND node_id = ?",
      [player_id, next_node]
    );
  }

  if (typeof conn.commit === "function") {
    conn.commit();
  }

  let reward = {
    PlayerAttr: [
      { ResourceTypeSub: 1112, Num: gained_gold },
      { ResourceTypeSub: 1101, Num: gained_exp },
      { ResourceTypeSub: 1117, Num: gained_hexp },
    ],
  };
  if (reward_equips.length > 0) reward.Equip = reward_equips;
  if (reward_goods.length > 0) reward.Goods = reward_goods;
  if (drop_reward) {
    reward = apk_config_engine.merge_reward_dict(reward, drop_reward);
  }
  for (const [entity_key, grant_key] of [["Hero", "HeroInfo"], ["Equip", "EquipInfo"], ["Treasure", "TreasureInfo"]]) {
    if (entity_key in reward) {
      reward[entity_key] = drop_avatar[grant_key] || [];
    }
  }

  const val = {
    IsSuccess: "True",
    BaseGetGameResourceList: [reward],
    TargetCsHp: target_cs_hp,
    CurrentChapter: cur_ch_obj,
    CurrentNode: {
      NodeModelId: node_id,
      Flag: cur_nd ? cur_nd.flag : 2,
      FightCount: cur_nd ? cur_nd.fight_count : 1,
      StarCount: cur_nd ? cur_nd.star_count : new_node_star,
      FightTime: 0,
      ResetFightCount: 0,
      ResetFightTime: 0,
    },
    IsTriggerTrader: false,
  };

  if (next_node !== undefined && next_node !== null && next_ch === ch_id) {
    val.NextNode = {
      NodeModelId: next_node,
      Flag: nxt_nd ? nxt_nd.flag : 1,
      FightCount: nxt_nd ? nxt_nd.fight_count : 0,
      StarCount: nxt_nd ? nxt_nd.star_count : 0,
      FightTime: 0,
      ResetFightCount: 0,
      ResetFightTime: 0,
    };
  }
  if (next_ch_obj !== null) {
    val.NextChapter = next_ch_obj;
  }

  return formatRpcResponse(val, avatar);
}

export function extractPlayerLoginCandidates(data) {
  const cleanTok = (v) =>
    String(v ?? "")
      .replace(/[\u0000\u00A0\u200B\uFEFF]/g, "")
      .trim();
  const TRIVIAL_TOKENS = new Set([
    "",
    "{}",
    "[]",
    "null",
    "undefined",
    "[object Object]",
    "0",
    "1",
    "true",
    "false",
    "guest",
    "default",
    "android-unknown",
    "native-cpp-device",
    "mock_session_active",
    "web_uuid_001",
    "web_dev_001",
    "web_imei_001",
  ]);
  const isValidTok = (v) => {
    const s = cleanTok(v);
    return Boolean(s && !TRIVIAL_TOKENS.has(s) && !TRIVIAL_TOKENS.has(s.toLowerCase()));
  };
  // Support both JS Array and Lua 1-based sparse table object {"1":...,"5":...,"6":...}
  const getLoginArg = (zeroIdx) => {
    if (Array.isArray(data)) {
      return data.length > zeroIdx ? data[zeroIdx] : "";
    }
    if (data && typeof data === "object") {
      const oneKey = String(zeroIdx + 1);
      if (Object.prototype.hasOwnProperty.call(data, oneKey)) return data[oneKey];
      const zeroKey = String(zeroIdx);
      if (Object.prototype.hasOwnProperty.call(data, zeroKey)) return data[zeroKey];
    }
    return "";
  };

  const rawLoginInfo = cleanTok(getLoginArg(4));
  const rawUserId = cleanTok(getLoginArg(5));
  const login_info = isValidTok(rawLoginInfo) ? rawLoginInfo : "";
  const user_id_in = isValidTok(rawUserId) ? rawUserId : "";

  let token = "";
  if (login_info) {
    try {
      const lj = JSON.parse(login_info);
      if (lj && typeof lj === "object" && !Array.isArray(lj)) {
        const extracted = lj.sessionId || lj.token || lj.Token || lj.Session || lj.uid || lj.UserID || "";
        if (isValidTok(extracted)) {
          token = cleanTok(extracted);
        }
      } else if (isValidTok(login_info)) {
        token = login_info;
      }
    } catch {
      if (isValidTok(login_info)) token = login_info;
    }
  }

  const firstArg = cleanTok(getLoginArg(0));
  const dataCount = Array.isArray(data)
    ? data.length
    : data && typeof data === "object"
      ? Object.keys(data).length
      : 0;
  if (dataCount === 1 && !login_info && !user_id_in && isValidTok(firstArg)) {
    token = firstArg;
  }

  // Strictly prioritize secret handoff_token; never let bare sequential account_id bypass token auth
  const cands = [...new Set([token, login_info].filter(isValidTok))];
  return { cands, token, user_id_in, login_info, isValidTok };
}

const forbiddenRpcDataNames = new Set(["__proto__", "constructor", "prototype"]);

export function validateRpcDataShape(value) {
  let visited = 0;

  function walk(node, depth) {
    if (++visited > 5000 || depth > 8) return false;
    if (typeof node === "string") return !forbiddenRpcDataNames.has(node);
    if (typeof node === "number") return Number.isFinite(node) && Math.abs(node) <= Number.MAX_SAFE_INTEGER;
    if (node === null || typeof node !== "object") return true;

    if (!Array.isArray(node)) {
      const prototype = Object.getPrototypeOf(node);
      if (prototype !== Object.prototype && prototype !== null) return false;
    }

    for (const key in node) {
      if (!Object.hasOwn(node, key)) continue;
      if (forbiddenRpcDataNames.has(key) || !walk(node[key], depth + 1)) return false;
    }
    return true;
  }

  return walk(value, 0);
}

import { setHistoryArgs, setHistoryActor, setHistoryResult } from "./player_history.js";
import { recordError, recordClientErrors } from "./error_log.js";
import { mergeAvatarDiff } from "./avatar_merge.js";

// Bọc RPC: gom biến động tài nguyên của cả lượt gọi rồi ghi sổ cái một lần (resource_ledger.js).
export function handleRpcRequest(conn, rawBodyStr) {
  qaRefresh(conn);
  ledgerBegin(conn, "");
  try {
    const out = handleRpcRequestInner(conn, rawBodyStr);
    try {
      if (!conn.__histPid) { const lp = out?.data?.Value?.PlayerInfo?.PlayerId || out?.data?.Value?.PlayerId; if (lp) setHistoryActor(conn, lp); }
      setHistoryResult(conn, { http: Number(out?.statusCode ?? 200) || 200, status: Number(out?.data?.Status ?? 0) || 0, msg: out?.data?.Msg || out?.data?.Message || "" });
    } catch {}
    try {
      const apid = conn.__histPid ? String(conn.__histPid).trim() : "";
      const d = out?.data;
      if (apid && d && Number(d.Status) === 0 && takeAvatarDirty(apid)) {
        const prow = queryOne(conn, "SELECT vip, diamond FROM players WHERE player_id = ?", [apid]);
        if (prow) {
          const chargeState = mp.loadSharedState(conn, apid, "player_charge_events", () => ({}));
          const vipNow = safeInt(prow.vip, 0);
          d.Avatar = { ...(d.Avatar && typeof d.Avatar === "object" ? d.Avatar : {}), Vip: vipNow, VipEXP: vipProgressVnd(chargeState, vipNow), Diamond: safeInt(prow.diamond, 0) };
        }
      }
    } catch {}
    ledgerFlush(conn, conn.__ledgerSource);
    return out;
  } catch (e) {
    try { setHistoryResult(conn, { http: 500, status: -1, msg: String(e?.message || e) }); } catch {}
    ledgerFlush(conn, conn.__ledgerSource);
    throw e;
  }
}

function handleRpcRequestInner(conn, rawBodyStr) {
  try {
    let req = {};
    if (typeof rawBodyStr === "string") {
      try {
        req = JSON.parse(rawBodyStr);
      } catch (e) {
        return {
          statusCode: 200,
          data: { Status: -1, Msg: "Invalid JSON", Message: "Invalid JSON" },
        };
      }
    } else if (rawBodyStr && typeof rawBodyStr === "object") {
      req = rawBodyStr;
    }

    const module_name = req.ModuleName || "";
    const method_name = req.MethodName || "";
    const data = normalizeLuaHoleArgs(req.Data || []);
    if (!validateRpcDataShape(data)) {
      return {
        statusCode: 200,
        data: { Status: -1, Msg: "Tham số không hợp lệ", Message: "Tham số không hợp lệ" },
      };
    }
    const session_id = String(req.Session || "").trim();
    const claimed_player_id = String(req.PlayerId || "").trim();
    let player_id = claimed_player_id;
    let ext = req.ExtensionString || {};

    if (typeof ext === "string") {
      try {
        ext = JSON.parse(ext);
      } catch (e) {
        ext = {};
      }
    }

    const guide_info = ext && typeof ext === "object" ? ext.GuideInfo || [] : [];
    if (ext && typeof ext === "object" && Array.isArray(ext.APPError) && ext.APPError.length > 0) {
      try {
        recordClientErrors({
          playerId: claimed_player_id,
          serverId: 0,
          source: "game",
          errors: ext.APPError,
        });
      } catch (e) {}
    }

    const reqKeyLower = `${module_name}.${method_name}`.toLowerCase();
    ledgerSetSource(conn, `rpc:${module_name}.${method_name}`);
    setHistoryArgs(conn, data);
    setHistoryActor(conn, claimed_player_id);
    const isLoginMethod = ["player.login", "player.login_fortest", "player.login_for_test"].includes(reqKeyLower);
    const isPublicMethod = isLoginMethod || ["notice.getnoticelist", "player.getrandnamelist"].includes(reqKeyLower);

    // SECURITY: Require and strictly verify an active, non-expired `sessions` token for ALL
    // authenticated RPCs. Never trust raw req.PlayerId without a valid Session, and immediately
    // reject with -1101 on PlayerId/Session mismatch so two accounts can NEVER bleed into each other.
    let session_server_id = 0;
    if (!isLoginMethod) {
      if (session_id) {
        let s_row = queryOne(
          conn,
          "SELECT player_id, server_id, expires_at FROM sessions WHERE session_id = ?",
          [session_id]
        );
        const nowCheck = nowTs();
        if (!s_row && session_id.startsWith("inu1.")) {
          const sv = verifyStatelessSession(session_id, nowCheck);
          if (sv && !sv.expired && sv.player_id) {
            const pExists = queryOne(
              conn,
              "SELECT player_id, account_id, server_id FROM players WHERE player_id = ?",
              [sv.player_id]
            );
            const banInfo = pExists ? admin_engine.getBanInfo(conn, sv.player_id) : null;
            if (pExists && !banInfo) {
              runExec(
                conn,
                "INSERT OR REPLACE INTO sessions VALUES (?, ?, ?, ?, ?, ?)",
                [session_id, String(pExists.account_id || sv.account_id), safeInt(pExists.server_id, sv.server_id), sv.player_id, nowCheck, sv.expires_at]
              );
              s_row = {
                player_id: sv.player_id,
                server_id: safeInt(pExists.server_id, sv.server_id),
                expires_at: sv.expires_at,
              };
            }
          }
        }
        if (s_row && s_row.player_id && (!s_row.expires_at || safeInt(s_row.expires_at, 0) >= nowCheck)) {
          const verified_pid = String(s_row.player_id);
          // 1 tài khoản = 1 thiết bị: nếu có phiên đăng nhập MỚI HƠN của cùng nhân vật thì phiên này bị đá.
          // (Mỗi lần đăng nhập, expires_at của phiên mới luôn lớn hơn mọi phiên cũ.)
          const tokExp = safeInt(s_row.expires_at, 0);
          if (tokExp > 0 && !mp.isQaPlayerId(verified_pid)) {
            const newest = queryOne(conn, "SELECT MAX(expires_at) AS m FROM sessions WHERE player_id = ?", [verified_pid]);
            if (safeInt(newest?.m, 0) > tokExp) {
              console.warn(`[AUTH GUARD] -1101 (kicked-newer-login) on ${reqKeyLower}: pid=${verified_pid}`);
              return {
                statusCode: 200,
                data: formatRpcResponse({}, null, -1101, "Tài khoản của bạn vừa được đăng nhập ở thiết bị khác. Vui lòng đăng nhập lại!"),
              };
            }
          }
          if (claimed_player_id && claimed_player_id !== verified_pid) {
            console.warn(
              `[AUTH GUARD] CRITICAL PlayerId mismatch on ${module_name}.${method_name}: claimed=${claimed_player_id}, sessionOwner=${verified_pid} — rejecting with -1101`
            );
            return {
              statusCode: 200,
              data: formatRpcResponse({}, null, -1101, "Phiên đăng nhập không khớp, vui lòng đăng nhập lại!"),
            };
          }
          player_id = verified_pid;
          session_server_id = safeInt(s_row.server_id, 0);
        } else {
          const isExp = Boolean(s_row && s_row.player_id && s_row.expires_at && safeInt(s_row.expires_at, 0) < nowCheck);
          console.warn(
            `[AUTH GUARD] -1101 (${isExp ? "S1-exp" : "S1-miss"}) on ${reqKeyLower}: pid=${claimed_player_id}, sessLen=${session_id.length}`
          );
          return {
            statusCode: 200,
            data: formatRpcResponse({}, null, -1101, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại!"),
          };
        }
      } else if (!isPublicMethod) {
        console.warn(`[AUTH GUARD] -1101 (S2-empty) on ${reqKeyLower}: pid=${claimed_player_id}`);
        return {
          statusCode: 200,
          data: formatRpcResponse({}, null, -1101, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại!"),
        };
      }
    }

    setHistoryActor(conn, !isLoginMethod && session_id ? player_id : "");
    if (player_id && guide_info && guide_info.length > 0) {
      saveGuideInfo(conn, player_id, guide_info);
    }

    // Refresh live admin config, active timed events & modules per RPC from DB RAM
    const evtSid = session_server_id > 0 ? session_server_id : (player_id ? safeInt(queryOne(conn, "SELECT server_id FROM players WHERE player_id = ?", [player_id])?.server_id, 0) : 0);
    admin_engine.setEventServerContext(evtSid);
    admin_engine.setEventQaContext(Boolean(player_id) && mp.isQaPlayerId(player_id));
    const liveSysCfg = admin_engine.getSystemConfig(conn);
    admin_engine.getActiveTimedActivityOpenInfo(conn);
    admin_engine.getEffectiveModulesInfo(conn);
    if (liveSysCfg.maintenanceMode) {
      return {
        statusCode: 200,
        data: formatRpcResponse({}, null, -1, liveSysCfg.maintenanceMsg || "Máy chủ đang bảo trì!"),
      };
    }

    const key = `${module_name}.${method_name}`.toLowerCase();
    ledgerSnapshot(conn, player_id);
    ledgerInvestBegin(conn, player_id, key, data);
    // Tài khoản QA ẩn không được dùng tính năng dùng chung (xếp hạng, công hội, PVP, đội...).
    if (player_id && mp.isQaPlayerId(player_id) && isQaBlockedModule(module_name)) {
      return {
        statusCode: 200,
        data: formatRpcResponse({}, null, -1, "Tài khoản QA không dùng được tính năng này (để đảm bảo ẩn hoàn toàn)."),
      };
    }

    if (player_id) {
      const closedMsg = closedFeatureMessage(conn, key);
      if (closedMsg) {
        return {
          statusCode: 200,
          data: formatRpcResponse({}, null, -1, closedMsg),
        };
      }
    }

    // Per-server maintenance check
    let rpcServerId = safeInt(req.ServerId ?? req.ServerID, 0);
    if (rpcServerId <= 0 && session_server_id > 0) {
      rpcServerId = session_server_id;
    }
    if (rpcServerId <= 0 && player_id) {
      const pRowMaint = mp.getPlayerRow(conn, player_id);
      if (pRowMaint) rpcServerId = safeInt(pRowMaint.server_id, 1);
    }
    if (rpcServerId <= 0 && ["player.login", "player.login_fortest", "player.login_for_test"].includes(key)) {
      rpcServerId = 1;
    }
    if (rpcServerId > 0 && admin_engine.isServerInMaintenance(conn, rpcServerId)) {
      const maintInfo = admin_engine.getServerMaintenanceInfo(conn, rpcServerId);
      return {
        statusCode: 200,
        data: formatRpcResponse(
          {},
          null,
          -1,
          maintInfo.message || `Máy chủ S${rpcServerId} đang bảo trì, vui lòng quay lại sau!`
        ),
      };
    }

    if (player_id) {
      const ban = admin_engine.getBanInfo(conn, player_id);
      if (ban) {
        return {
          statusCode: 200,
          data: formatRpcResponse({}, null, -1, `Tài khoản đã bị cấm chơi${ban.reason ? `: ${ban.reason}` : "!"}`),
        };
      }
    }

    if (player_id && typeof conn === "object" && conn !== null) {
      conn.__dailyDiamondSpent = 0;
    }
    let diamondBefore = 0;
    if (player_id) {
      try {
        const dRowPre = queryOne(conn, "SELECT diamond FROM players WHERE player_id = ?", [player_id]);
        diamondBefore = dRowPre ? safeInt(dRowPre.diamond, 0) : 0;
      } catch {
        diamondBefore = 0;
      }
    }

    let rpcResponseObj = null;

    if (["player.login", "player.login_fortest", "player.login_for_test"].includes(key)) {
      const { cands, token, user_id_in } = extractPlayerLoginCandidates(data);
      if (cands.length === 0) {
        return {
          statusCode: 200,
          data: formatRpcResponse({}, null, -1101, "Phiên đăng nhập không hợp lệ, vui lòng đăng nhập lại!"),
        };
      }

      // SECURITY: Resolve account STRICTLY by secret handoff_token issued by /api/sdk/login or /api/sdk/register.
      // Never allow logging into an account via bare sequential account_id or email without its handoff_token,
      // and never silently spawn a new account on invalid/expired token.
      const req_server_id = Math.max(1, safeInt(req.ServerId ?? req.ServerID, 1));
      let acc_row = null;
      let resolvedViaSso = false;
      for (const cand of cands) {
        const ssoParsed = verifyClusterSsoToken(cand);
        const lookupTok = ssoParsed ? ssoParsed.handoffToken : cand;
        const existingByTok = queryOne(
          conn,
          "SELECT account_id, account_key, handoff_token FROM accounts WHERE handoff_token = ? AND handoff_token != '' LIMIT 1",
          [lookupTok]
        );
        if (existingByTok && !ssoParsed) {
          acc_row = existingByTok;
          break;
        }
        if (ssoParsed && ssoParsed.accountId && ssoParsed.handoffToken) {
          // Cross-cluster SSO: account authenticated on primary cluster (S1) logging into remote physical cluster (S2+)
          const ssoNow = nowTs();
          const ssoAccKey = String(ssoParsed.accountKey || "").trim();
          const existingById = queryOne(
            conn,
            "SELECT account_id, account_key, handoff_token FROM accounts WHERE account_id = ? LIMIT 1",
            [ssoParsed.accountId]
          );
          const existingByKey = ssoAccKey
            ? queryOne(
                conn,
                "SELECT account_id, account_key, handoff_token FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1",
                [ssoAccKey]
              )
            : null;

          // Collect all distinct candidate account rows (by token, by account_id, by account_key)
          // and pick the one owning the strongest real character on req_server_id so a Lv.1 clone
          // can NEVER shadow a player's real existing character!
          const candAccMap = new Map();
          for (const row of [existingByKey, existingByTok, existingById]) {
            if (row && row.account_id && !candAccMap.has(String(row.account_id))) {
              candAccMap.set(String(row.account_id), row);
            }
          }

          let targetAcc = null;
          let bestScore = -1;
          for (const row of candAccMap.values()) {
            const pCheck = queryOne(
              conn,
              "SELECT player_id, is_new_player, lv, fap FROM players WHERE account_id = ? AND server_id = ? LIMIT 1",
              [row.account_id, req_server_id]
            );
            let score = 0;
            if (pCheck) {
              const isReal = Number(pCheck.is_new_player) === 0 ? 1 : 0;
              const lv = safeInt(pCheck.lv, 1);
              const fap = Number(pCheck.fap) || 0;
              score = 1_000_000_000 + isReal * 100_000_000 + lv * 1000 + Math.min(999, Math.floor(fap / 1_000_000));
            } else if (existingByKey && String(row.account_id) === String(existingByKey.account_id)) {
              score = 10;
            }
            if (!targetAcc || score > bestScore) {
              targetAcc = row;
              bestScore = score;
            }
          }

          if (targetAcc) {
            const curKey = String(targetAcc.account_key || "").trim();
            const canUpdateKey =
              Boolean(ssoAccKey) &&
              (!curKey || curKey.startsWith("sso_")) &&
              (!existingByKey || String(existingByKey.account_id) === String(targetAcc.account_id));
            const nextKey = canUpdateKey ? ssoAccKey : curKey;
            // Clear stale handoff_token from any other duplicate candidate row so future lookups resolve directly to targetAcc
            for (const other of candAccMap.values()) {
              if (String(other.account_id) !== String(targetAcc.account_id) && other.handoff_token === ssoParsed.handoffToken) {
                runExec(conn, "UPDATE accounts SET handoff_token = '' WHERE account_id = ?", [other.account_id]);
              }
            }
            runExec(
              conn,
              "UPDATE accounts SET account_key = ?, handoff_token = ?, last_login_at = ? WHERE account_id = ?",
              [nextKey, ssoParsed.handoffToken, ssoNow, targetAcc.account_id]
            );
            acc_row = { account_id: targetAcc.account_id, account_key: nextKey, handoff_token: ssoParsed.handoffToken };
          } else {
            const insertKey = (ssoAccKey && !existingByKey) ? ssoAccKey : `sso_${ssoParsed.accountId}`;
            runExec(
              conn,
              `INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
               VALUES (?, ?, '', '', '', ?, 'sso_cluster', ?, ?)`,
              [ssoParsed.accountId, insertKey, ssoParsed.handoffToken, ssoNow, ssoNow]
            );
            acc_row = { account_id: ssoParsed.accountId, account_key: insertKey, handoff_token: ssoParsed.handoffToken };
          }
          resolvedViaSso = true;
          break;
        }
      }

      if (!acc_row) {
        const c0 = cands[0] ? String(cands[0]) : "";
        const s3Tag = `S3:len=${c0.length},eq=${c0 && c0 === user_id_in ? 1 : 0}`;
        console.warn(`[AUTH GUARD] -1101 (${s3Tag}) on ${reqKeyLower}: uid=${user_id_in}`);
        return {
          statusCode: 200,
          data: formatRpcResponse({}, null, -1101, "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại!"),
        };
      }

      const acc_id = String(acc_row.account_id);
      if (!resolvedViaSso && user_id_in && user_id_in !== acc_id && user_id_in !== String(acc_row.handoff_token || "")) {
        const mappedAccId = resolveLegacyAccountId(conn, user_id_in);
        if (!mappedAccId || mappedAccId !== acc_id) {
          console.warn(
            `[AUTH GUARD] Player.Login UserID mismatch: user_id_in=${user_id_in}, tokenOwner=${acc_id} — rejecting with -1101`
          );
          return {
            statusCode: 200,
            data: formatRpcResponse({}, null, -1101, "Phiên đăng nhập không khớp tài khoản, vui lòng đăng nhập lại!"),
          };
        }
      }

      let p_row = queryOne(
        conn,
        "SELECT * FROM players WHERE account_id = ? AND server_id = ? ORDER BY CASE WHEN is_new_player = 0 THEN 0 ELSE 1 END ASC, lv DESC, player_id ASC LIMIT 1",
        [acc_id, req_server_id]
      );
      const now = nowTs();

      if (!p_row) {
        const p_id = nextPlayerId(conn, req_server_id);
        runExec(
          conn,
          `INSERT INTO players (player_id, account_id, server_id, is_new_player, last_login_time)
           VALUES (?, ?, ?, 1, ?)`,
          [p_id, acc_id, req_server_id, now]
        );
        p_row = queryOne(conn, "SELECT * FROM players WHERE player_id = ?", [p_id]);
      } else {
        const loginBan = admin_engine.getBanInfo(conn, p_row.player_id);
        if (loginBan) {
          return {
            statusCode: 200,
            data: formatRpcResponse({}, null, -1, `Tài khoản đã bị cấm chơi${loginBan.reason ? `: ${loginBan.reason}` : "!"}`),
          };
        }
        noteReturn(conn, p_row, now); // phải xem lần vào game trước khi ghi giờ mới
        runExec(conn, "UPDATE players SET last_login_time = ? WHERE player_id = ?", [now, p_row.player_id]);
        record_daily_login_progress(conn, p_row.player_id, now);
        syncEventTickets(conn, p_row.player_id, now);
      }

      qaOnLogin(conn, acc_id, p_row.player_id);

      const existingSessions = conn
        .execute(
          "SELECT session_id, expires_at FROM sessions WHERE player_id = ? ORDER BY created_at DESC",
          [p_row.player_id]
        )
        .fetchall();
      const staleSessionIds = [];
      let keptActive = 0;
      let prevMaxExp = 0;
      // 1 tài khoản = 1 thiết bị: đăng nhập mới xoá mọi phiên cũ (trừ tài khoản QA, được phép nhiều máy).
      const singleDevice = !mp.isQaPlayerId(p_row.player_id);
      for (const sRow of existingSessions) {
        const expAt = Number(sRow.expires_at ?? sRow[1] ?? 0);
        const sidVal = String(sRow.session_id ?? sRow[0] ?? "");
        if (!sidVal) continue;
        if (expAt > prevMaxExp) prevMaxExp = expAt;
        if (singleDevice || expAt < now || keptActive >= 2) {
          staleSessionIds.push(sidVal);
        } else {
          keptActive += 1;
        }
      }
      if (staleSessionIds.length > 0) {
        const ph = staleSessionIds.map(() => "?").join(",");
        runExec(conn, `DELETE FROM sessions WHERE session_id IN (${ph})`, staleSessionIds);
      }

      // expires_at của phiên mới phải LỚN HƠN mọi phiên cũ (kể cả đăng nhập 2 lần trong cùng 1 giây) để phân biệt phiên mới nhất.
      const sessExp = Math.max(now + 86400 * 7, prevMaxExp + 1);
      const new_sess = signStatelessSession({
        playerId: p_row.player_id,
        accountId: acc_id,
        serverId: req_server_id,
        expiresAt: sessExp,
      });
      runExec(
        conn,
        "INSERT OR REPLACE INTO sessions VALUES (?, ?, ?, ?, ?, ?)",
        [new_sess, acc_id, req_server_id, p_row.player_id, now, sessExp]
      );

      temp_unlimited_config.ensure_player_unlimited(conn, p_row.player_id);
      p_row = queryOne(conn, "SELECT * FROM players WHERE player_id = ?", [p_row.player_id]);

      const chargeState = mp.loadSharedState(conn, p_row.player_id, "player_charge_events", () => ({}));
      const v = vipFromVnd(paidTotalVnd(chargeState));
      let vip = p_row.vip;
      if (v > vip) {
        runExec(conn, "UPDATE players SET vip = ? WHERE player_id = ? AND vip < ?", [v, p_row.player_id, v]);
        vip = v;
      }

      if (typeof conn.commit === "function") conn.commit();

      const resolvedLoginName = (!p_row.is_new_player && String(p_row.player_name || "").replace(/[\s\u200B-\u200F\uFEFF\u2060]+/g, "") === "")
        ? `Chiến Binh ${String(p_row.player_id || "").slice(-4) || "0001"}`
        : p_row.player_name;

      const val = {
        PlayerId: p_row.player_id,
        Session: new_sess,
        LastLoginTime: p_row.last_login_time,
        IsNewPlayer: p_row.is_new_player,
        Lv: p_row.lv,
        PlayerName: resolvedLoginName,
        Vip: vip,
        VipEXP: vipProgressVnd(chargeState, vip),
        Gold: p_row.gold,
        Diamond: p_row.diamond,
        VIT: p_row.vit,
        STA: p_row.sta,
        FAP: p_row.fap,
        // màn tạo nhân vật có hiện ô mã mời không
        InviteOpen: Number(p_row.is_new_player) === 1 && !closedFeatureMessage(conn, "invite.bind") ? 1 : 0,
      };
      rpcResponseObj = formatRpcResponse(val);
    } else if (key === "player.newplayer") {
      const rawName = data.length > 0 && data[0] !== null && data[0] !== undefined ? String(data[0]) : "";
      const role_name = rawName.replace(/[\u200B-\u200F\uFEFF\u2060]+/g, "").trim();
      const gender = data.length > 1 ? safeInt(data[1], 1) : 1;

      const p_row = queryOne(conn, "SELECT * FROM players WHERE player_id = ?", [player_id]);
      if (!p_row) {
        rpcResponseObj = formatRpcResponse({}, null, -1, "Player not found");
      } else if (p_row.is_new_player === 0) {
        rpcResponseObj = formatRpcResponse({}, null, -1114, "Role already created");
      } else if (!role_name) {
        rpcResponseObj = formatRpcResponse({}, null, -1, "Tên nhân vật không được để trống");
      } else {
        const head_img = gender === 0 ? 12010001 : 12010004;
        const hero_model_id = head_img;
        const starter_hero_id = nextSeqId(conn, "hero");

        runExec(
          conn,
          `UPDATE players SET is_new_player = 0, player_name = ?, gender = ?, head_image_id = ?,
           lv = 1, gold = 100000, diamond = 0, vit = 200, sta = 20, fap = 1000, hero_exp = 5000
           WHERE player_id = ?`,
          [role_name, gender, head_img, player_id]
        );

        const skills = JSON.stringify([{ id: hero_model_id * 10 + 1, level: 1 }]);
        runExec(
          conn,
          `INSERT OR REPLACE INTO player_heroes (id, player_id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, hp, ap, def, skills_json)
           VALUES (?, ?, ?, 1, 0, 0, 0, 1200, 320, 110, ?)`,
          [starter_hero_id, player_id, hero_model_id, skills]
        );

        runExec(
          conn,
          `INSERT OR REPLACE INTO player_slots (player_id, slot_id, hero_id, hero_model_id, fap, fsp, ap, def, hp)
           VALUES (?, 1, ?, ?, 1000, 200, 320, 110, 1200)`,
          [player_id, starter_hero_id, hero_model_id]
        );

        for (let s_idx = 2; s_idx <= 6; s_idx++) {
          runExec(
            conn,
            "INSERT OR REPLACE INTO player_slots (player_id, slot_id) VALUES (?, ?)",
            [player_id, s_idx]
          );
        }

        runExec(
          conn,
          `INSERT OR REPLACE INTO player_goods (player_id, id, category, goods_model_id, num)
           VALUES (?, ?, 'props', 16050001, 100)`,
          [player_id, nextSeqId(conn, "goods")]
        );

        runExec(
          conn,
          `INSERT OR REPLACE INTO player_goods (player_id, id, category, goods_model_id, num)
           VALUES (?, ?, 'props', 16050003, 1)`,
          [player_id, nextSeqId(conn, "goods")]
        );

        runExec(
          conn,
          `INSERT OR REPLACE INTO player_chapters (player_id, chapter_id, star_count)
           VALUES (?, 11, 0)`,
          [player_id]
        );

        runExec(
          conn,
          `INSERT OR REPLACE INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag)
           VALUES (?, 'battle', 11, 1111, 1)`,
          [player_id]
        );

        bot_players_engine.ensure_bot_players(conn);
        bot_players_engine.grant_treasure_debris(conn, player_id, 15040101, 1);
        temp_unlimited_config.ensure_player_unlimited(conn, player_id);
        markBorn(conn, player_id, nowTs());

        if (typeof conn.commit === "function") conn.commit();
        rpcResponseObj = formatRpcResponse({});
      }
    } else if (key === "player.getinitdata") {
      compensateLostZhenjue(conn, player_id); // Bù quà Chuyển Hóa Yêu Hồn cũ (một lần)
      const init_data = getPlayerFullInit(conn, player_id, { sessionId: session_id, compact: true });
      if (init_data && init_data.PlayerInfo) {
        overlayPersistedPlayerExtras(conn, player_id, init_data.PlayerInfo);
      }
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(init_data, init_data.RedDotInfo ? { RedDotInfo: init_data.RedDotInfo } : null);
    } else if (key === "player.alterplayerstepcount") {
      const gid = data.length > 0 ? safeInt(data[0], 0) : 0;
      const ord_v = data.length > 1 ? safeInt(data[1], 0) : 0;
      if (gid && player_id) {
        saveGuideInfo(conn, player_id, [{ GuideId: gid, Ordinal: ord_v }]);
        if (typeof conn.commit === "function") conn.commit();
      }
      rpcResponseObj = formatRpcResponse({});
    } else if (key === "player.getstepcountreward") {
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse({});
    } else if (key === "battle.getbattleinfo") {
      dailyResetBattleNodes(conn, player_id);
      repairPlayerBattleProgress(conn, player_id);
      const max_ch_row = queryOne(
        conn,
        "SELECT MAX(chapter_id) as max_ch FROM player_chapters WHERE player_id = ?",
        [player_id]
      );
      const max_ch = max_ch_row && max_ch_row.max_ch ? Number(max_ch_row.max_ch) : 11;

      const max_nd_row = queryOne(
        conn,
        "SELECT MAX(node_id) as max_node FROM player_battle_nodes WHERE player_id = ?",
        [player_id]
      );
      const max_nd = max_nd_row && max_nd_row.max_node ? Number(max_nd_row.max_node) : 1111;

      repairChapterStarCounts(conn, player_id);
      const ch_rows = queryAll(
        conn,
        "SELECT * FROM player_chapters WHERE player_id = ? ORDER BY chapter_id ASC",
        [player_id]
      );

      let ch_list = ch_rows.map((c) => ({
        ChapterModelId: Number(c.chapter_id),
        StarCount: Number(c.star_count || 0),
        IfPass: Boolean(c.if_pass),
        IfDrawBoxA: Boolean(c.if_draw_box_a),
        IfDrawBoxB: Boolean(c.if_draw_box_b),
        IfDrawBoxC: Boolean(c.if_draw_box_c),
        CanDrawRoadBoxA: Number(c.can_draw_road_box_a || 0),
        CanDrawRoadBoxB: Number(c.can_draw_road_box_b || 0),
        CanDrawRoadBoxC: Number(c.can_draw_road_box_c || 0),
      }));

      if (ch_list.length === 0) {
        ch_list = [
          {
            ChapterModelId: 11,
            StarCount: 0,
            IfPass: false,
            IfDrawBoxA: false,
            IfDrawBoxB: false,
            IfDrawBoxC: false,
            CanDrawRoadBoxA: 0,
            CanDrawRoadBoxB: 0,
            CanDrawRoadBoxC: 0,
          },
        ];
      }

      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse({
        BattleInfo: {
          MaxChapterId: max_ch,
          MaxNodeId: max_nd,
          HasBoss: "False",
          BossId: "00000000-0000-0000-0000-000000000000",
        },
        ChapterList: ch_list,
      });
    } else if (key === "battle.getnodelist") {
      dailyResetBattleNodes(conn, player_id);
      repairPlayerBattleProgress(conn, player_id);
      const ch_id = data && data.length > 0 ? safeInt(data[0], 11) : 11;

      const rows = queryAll(
        conn,
        `SELECT * FROM player_battle_nodes WHERE player_id = ? AND chapter_id = ? AND mode = 'battle' ORDER BY node_id ASC`,
        [player_id, ch_id]
      );

      let nodes = rows
        .filter((r) => isValidStoryNodeId(r.node_id))
        .map((r) => ({
          NodeModelId: Number(r.node_id),
          Flag: Number(r.flag),
          FightCount: Number(r.fight_count),
          StarCount: Number(r.star_count),
          FightTime: 0,
          ResetFightCount: 0,
          ResetFightTime: 0,
        }));

      if (nodes.length === 0) {
        const first_nid = getChapterFirstNodeId(ch_id);
        nodes = [
          {
            NodeModelId: first_nid,
            Flag: 1,
            FightCount: 0,
            StarCount: 0,
            FightTime: 0,
            ResetFightCount: 0,
            ResetFightTime: 0,
          },
        ];
      }

      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(nodes);
    } else if (key === "battle.getfightinfo") {
      const ch_id = data.length > 0 ? safeInt(data[0], 11) : 11;
      const node_id = data.length > 1 ? safeInt(data[1], 1111) : 1111;
      const star_lv = data.length > 2 && data[2] !== null && data[2] !== undefined ? safeInt(data[2], 1) : 1;

      const storyFightInfo = buildStoryFightInfo(conn, player_id, ch_id, node_id, star_lv);

      // Ải cần xác minh thắng (phá lần đầu / lên sao mới): chạy lại trận bằng Lua thật (luật 30 hiệp) để phán quyết
      const prev_story_nd = queryOne(
        conn,
        "SELECT flag, star_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND node_id = ?",
        [player_id, node_id]
      );
      const prev_story_flag = prev_story_nd ? Number(prev_story_nd.flag) : 0;
      const prev_story_star = prev_story_nd && prev_story_nd.star_count !== null && prev_story_nd.star_count !== undefined
        ? Number(prev_story_nd.star_count)
        : 0;
      const story_star = Math.max(1, Math.min(3, star_lv || 1));
      if (!temp_unlimited_config.is_unlimited() && (prev_story_flag < 2 || story_star > prev_story_star)) {
        globalThis.__INU_PVP_JUDGE__?.start(String(player_id), "story", storyFightInfo, null);
        _storyJudgeTags.set(String(player_id), { ch_id, node_id, star: story_star });
      } else {
        _storyJudgeTags.delete(String(player_id));
      }

      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse({ FightInfo: storyFightInfo });
    } else if (key === "battle.fight") {
      rpcResponseObj = _settle_battle_fight(conn, player_id, data, []);
    } else if (key === "battle.drawroadbox") {
      const ch_id = data.length > 0 ? safeInt(data[0], 11) : 11;
      let box_id = data.length > 1 ? safeInt(data[1], 0) : 0;
      const road_ids = chapterBoxIds(ch_id, true);
      if (!(box_id in road_ids)) {
        box_id = Object.keys(road_ids).length > 0 ? Number(Object.keys(road_ids)[0]) : 0;
      }
      const suffix = resolveBoxSuffix(ch_id, box_id, true);
      runExec(
        conn,
        `INSERT INTO player_chapters (player_id, chapter_id, star_count)
         VALUES (?, ?, 0) ON CONFLICT(player_id, chapter_id) DO NOTHING`,
        [player_id, ch_id]
      );
      const claimRes = runExec(
        conn,
        `UPDATE player_chapters SET can_draw_road_box_${suffix} = 2
         WHERE player_id = ? AND chapter_id = ? AND COALESCE(can_draw_road_box_${suffix}, 0) = 1`,
        [player_id, ch_id]
      );
      if (!claimRes || !(claimRes.rowcount > 0 || claimRes.changes > 0)) {
        rpcResponseObj = formatRpcResponse({}, null, -1, "Rương đường chưa mở khóa hoặc đã nhận rồi!");
      } else {
        const { reward: reward_dict, bonus } = addKcBonus(conn, player_id, apk_story_fap_engine.resolve_road_box_reward(box_id));
        const grant_av = grant_reward_list(
          conn, player_id, [reward_dict], {
            upsert_player_goods: upsertPlayerGoods,
            check_level_up: checkLevelUp,
            make_hero_row: makeHeroRowAndDict,
          }
        );

        const ch_obj = getChapterDict(conn, player_id, ch_id);
        const balance = queryOne(
          conn,
          "SELECT diamond, gold, hero_exp FROM players WHERE player_id = ?",
          [player_id]
        );
        const resource = { ...reward_dict };
        const entity_map = { Hero: "HeroInfo", Equip: "EquipInfo", Treasure: "TreasureInfo" };
        for (const kind of ["Hero", "Equip", "Treasure"]) {
          if (kind in resource) {
            resource[kind] = grant_av[entity_map[kind]] || [];
          }
        }

        if (typeof conn.commit === "function") conn.commit();
        const av = {
          Diamond: balance?.diamond ?? 0,
          Gold: balance?.gold ?? 0,
          HeroEXP: balance?.hero_exp ?? 0,
        };
        if (grant_av.GoodsInfo) av.GoodsInfo = grant_av.GoodsInfo;

        rpcResponseObj = formatRpcResponse(
          { Chapter: ch_obj, BaseGetGameResourceList: [resource], KcNote: kcNote(bonus) },
          av
        );
      }
    } else if (key === "battle.drawbox") {
      const ch_id = data.length > 0 ? safeInt(data[0], 11) : 11;
      let box_id = data.length > 1 ? safeInt(data[1], 0) : 0;
      let chCfg = null;
      try {
        const chItems = loadItems("BattleChapterModel.json") || {};
        chCfg = chItems[String(ch_id)] || chItems[ch_id] || null;
      } catch {}
      if (!chCfg && Math.trunc(Number(ch_id)) >= 91) chCfg = { ID: ch_id, boxANeedStar: 10, boxBNeedStar: 20, boxCNeedStar: 30 };
      if (!chCfg) {
        rpcResponseObj = formatRpcResponse({}, null, -1, "Chương không tồn tại trong cấu hình!");
      } else {
      const box_ids = chapterBoxIds(ch_id, false);
      if (!(box_id in box_ids)) {
        box_id = Object.keys(box_ids).length > 0 ? Number(Object.keys(box_ids)[0]) : 0;
      }
      const suffix = resolveBoxSuffix(ch_id, box_id, false);
      const needStar = safeInt(chCfg[`box${suffix.toUpperCase()}NeedStar`], 0);
      runExec(
        conn,
        `INSERT INTO player_chapters (player_id, chapter_id, star_count)
         VALUES (?, ?, 0) ON CONFLICT(player_id, chapter_id) DO NOTHING`,
        [player_id, ch_id]
      );
      const claimRes = runExec(
        conn,
        `UPDATE player_chapters SET if_draw_box_${suffix} = 1
         WHERE player_id = ? AND chapter_id = ? AND COALESCE(if_draw_box_${suffix}, 0) = 0 AND COALESCE(star_count, 0) >= ?`,
        [player_id, ch_id, needStar]
      );
      if (!claimRes || !(claimRes.rowcount > 0 || claimRes.changes > 0)) {
        rpcResponseObj = formatRpcResponse({}, null, -1, "Chưa đủ sao hoặc đã nhận rương này rồi!");
      } else {
        const { reward: reward_dict, bonus } = addKcBonus(conn, player_id, apk_story_fap_engine.resolve_chapter_box_reward(box_id));
        const grant_av = grant_reward_list(
          conn, player_id, [reward_dict], {
            upsert_player_goods: upsertPlayerGoods,
            check_level_up: checkLevelUp,
            make_hero_row: makeHeroRowAndDict,
          }
        );

        const ch_obj = getChapterDict(conn, player_id, ch_id);
        const balance = queryOne(
          conn,
          "SELECT diamond, gold, hero_exp FROM players WHERE player_id = ?",
          [player_id]
        );
        const resource = { ...reward_dict };
        const entity_map = { Hero: "HeroInfo", Equip: "EquipInfo", Treasure: "TreasureInfo" };
        for (const kind of ["Hero", "Equip", "Treasure"]) {
          if (kind in resource) {
            resource[kind] = grant_av[entity_map[kind]] || [];
          }
        }

        if (typeof conn.commit === "function") conn.commit();
        const av = {
          Diamond: balance?.diamond ?? 0,
          Gold: balance?.gold ?? 0,
          HeroEXP: balance?.hero_exp ?? 0,
        };
        if (grant_av.GoodsInfo) av.GoodsInfo = grant_av.GoodsInfo;

        rpcResponseObj = formatRpcResponse(
          { Chapter: ch_obj, BaseGetGameResourceList: [resource], KcNote: kcNote(bonus) },
          av
        );
      }
      }
    } else if (key === "battle.onekeydrawboxs") {
      let ch_id = 11;
      let star_ids = [];
      let road_ids = [];
      try {
        ch_id = Number(data[0]);
        if (!Number.isFinite(ch_id) || ch_id <= 0) {
          throw new Error("Invalid chapter id");
        }
        ch_id = Math.trunc(ch_id);
        const box_spec = data[1];
        if (box_spec && typeof box_spec === "object" && !Array.isArray(box_spec)) {
          star_ids = (box_spec["1"] || []).map(Number).filter(Number.isFinite);
          road_ids = (box_spec["2"] || []).map(Number).filter(Number.isFinite);
        } else if (Array.isArray(box_spec)) {
          const star_config = chapterBoxIds(ch_id, false);
          const road_config = chapterBoxIds(ch_id, true);
          for (const box_id of box_spec.map(Number).filter(Number.isFinite)) {
            if (box_id in road_config && !(box_id in star_config)) {
              road_ids.push(box_id);
            } else {
              star_ids.push(box_id);
            }
          }
        } else {
          throw new Error("Invalid box list");
        }
      } catch (e) {
        return {
          statusCode: 200,
          data: formatRpcResponse({}, null, -1, "Invalid chapter or box list"),
        };
      }

      let chCfgOneKey = null;
      try {
        const chItems = loadItems("BattleChapterModel.json") || {};
        chCfgOneKey = chItems[String(ch_id)] || chItems[ch_id] || null;
      } catch {}
      if (!chCfgOneKey && Math.trunc(Number(ch_id)) >= 91) chCfgOneKey = { ID: ch_id, boxANeedStar: 10, boxBNeedStar: 20, boxCNeedStar: 30 };
      if (!chCfgOneKey) {
        return {
          statusCode: 200,
          data: formatRpcResponse({}, null, -1, "Chương không tồn tại trong cấu hình!"),
        };
      }

      runExec(
        conn,
        `INSERT INTO player_chapters (player_id, chapter_id, star_count)
         VALUES (?, ?, 0) ON CONFLICT(player_id, chapter_id) DO NOTHING`,
        [player_id, ch_id]
      );

      const claimed_rewards = [];
      const kc_bonuses = [];
      for (const [is_road, box_group] of [[false, star_ids], [true, road_ids]]) {
        for (const box_id of box_group) {
          if (box_id <= 0) continue;
          const suffix = resolveBoxSuffix(ch_id, box_id, is_road);
          const column = is_road ? `can_draw_road_box_${suffix}` : `if_draw_box_${suffix}`;
          const claimed_value = is_road ? 2 : 1;

          let res;
          if (is_road) {
            res = runExec(
              conn,
              `UPDATE player_chapters SET ${column} = 2
               WHERE player_id = ? AND chapter_id = ? AND COALESCE(${column}, 0) = 1`,
              [player_id, ch_id]
            );
          } else {
            const needStar = chCfgOneKey ? safeInt(chCfgOneKey[`box${suffix.toUpperCase()}NeedStar`], 0) : 0;
            res = runExec(
              conn,
              `UPDATE player_chapters SET ${column} = 1
               WHERE player_id = ? AND chapter_id = ? AND COALESCE(${column}, 0) = 0 AND COALESCE(star_count, 0) >= ?`,
              [player_id, ch_id, needStar]
            );
          }

          if (res && (res.rowcount > 0 || res.changes > 0)) {
            const { reward: box_reward, bonus } = addKcBonus(
              conn,
              player_id,
              is_road
                ? apk_story_fap_engine.resolve_road_box_reward(box_id)
                : apk_story_fap_engine.resolve_chapter_box_reward(box_id)
            );
            claimed_rewards.push(box_reward);
            kc_bonuses.push(bonus);
          }
        }
      }

      let merged = {};
      for (const reward_item of claimed_rewards) {
        merged = apk_config_engine.merge_reward_dict(merged, reward_item);
      }

      const grant_av = Object.keys(merged).length > 0
        ? grant_reward_list(
            conn, player_id, [merged], {
              upsert_player_goods: upsertPlayerGoods,
              check_level_up: checkLevelUp,
              make_hero_row: makeHeroRowAndDict,
            }
          )
        : {};

      const reward = { ...merged };
      const entity_map = { Hero: "HeroInfo", Equip: "EquipInfo", Treasure: "TreasureInfo" };
      for (const kind of ["Hero", "Equip", "Treasure"]) {
        if (kind in reward) {
          reward[kind] = grant_av[entity_map[kind]] || [];
        }
      }

      const balance = queryOne(
        conn,
        "SELECT diamond, gold, hero_exp FROM players WHERE player_id = ?",
        [player_id]
      );
      const chapter = getChapterDict(conn, player_id, ch_id);

      if (typeof conn.commit === "function") conn.commit();
      const av = {
        Diamond: balance?.diamond ?? 0,
        Gold: balance?.gold ?? 0,
        HeroEXP: balance?.hero_exp ?? 0,
      };
      if (grant_av.GoodsInfo) av.GoodsInfo = grant_av.GoodsInfo;

      rpcResponseObj = formatRpcResponse(
        {
          Chapter: chapter,
          BaseGetGameResourceList: Object.keys(reward).length > 0 ? [reward] : [],
          KcNote: kcNote(kc_bonuses),
        },
        av
      );
    } else if (key === "battle.allchapterinfo") {
      repairChapterStarCounts(conn, player_id);
      if (typeof conn.commit === "function") conn.commit();
      const ch_rows = queryAll(
        conn,
        "SELECT chapter_id FROM player_chapters WHERE player_id = ? ORDER BY chapter_id",
        [player_id]
      );
      let chapter_ids = ch_rows.map((r) => Number(r.chapter_id));
      if (chapter_ids.length === 0) chapter_ids = [11];

      const chapters = [];
      for (const ch_id of chapter_ids) {
        const chapter = getChapterDict(conn, player_id, ch_id);
        const node_rows = queryAll(
          conn,
          "SELECT node_id, flag, fight_count, star_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND chapter_id = ? ORDER BY node_id",
          [player_id, ch_id]
        );
        chapter.NodeList = node_rows.map((row) => ({
          NodeModelId: Number(row.node_id),
          Flag: Number(row.flag),
          FightCount: Number(row.fight_count),
          StarCount: Number(row.star_count),
          FightTime: 0,
          ResetFightCount: 0,
          ResetFightTime: 0,
        }));
        if (chapter.NodeList.length === 0) {
          const firstNode = getChapterFirstNodeId(ch_id);
          if (firstNode) {
            chapter.NodeList.push({
              NodeModelId: firstNode,
              Flag: 1,
              FightCount: 0,
              StarCount: 0,
              FightTime: 0,
              ResetFightCount: 0,
              ResetFightTime: 0,
            });
          }
        }
        chapters.push(chapter);
      }
      rpcResponseObj = formatRpcResponse(chapters);
    } else if (key === "battle.hiautofight") {
      rpcResponseObj = _settle_battle_fight(conn, player_id, data, []);
    } else if (key === "battle.resetcount") {
      const ch_id = data.length > 0 ? safeInt(data[0], 11) : 11;
      const node_id = data.length > 1 ? safeInt(data[1], 1111) : 1111;
      const cur_nd = queryOne(
        conn,
        "SELECT flag, star_count, reset_fight_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND chapter_id = ? AND node_id = ?",
        [player_id, ch_id, node_id]
      );
      const flag = cur_nd ? safeInt(cur_nd.flag, 2) : 2;
      const star_count = cur_nd ? safeInt(cur_nd.star_count, 0) : 0;
      const cur_reset = cur_nd ? safeInt(cur_nd.reset_fight_count, 0) : 0;
      const new_reset = cur_reset + 1;
      let resetAvatar = {};
      let resetErr = false;
      if (!cur_nd || safeInt(cur_nd.flag, 0) < 2) {
        rpcResponseObj = formatRpcResponse({}, null, -1, "Ải này chưa vượt qua, không thể đặt lại lượt!");
        resetErr = true;
      }
      if (!resetErr && !temp_unlimited_config.is_unlimited()) {
        // Consume 1 Adventure Reset Ticket (16050013) if available; otherwise charge Diamonds (20..100)
        const ticketRow = queryOne(
          conn,
          "SELECT id, num FROM player_goods WHERE player_id = ? AND goods_model_id = 16050013 AND num > 0 LIMIT 1",
          [player_id]
        );
        if (ticketRow && Number(ticketRow.num) > 0) {
          const leftNum = Math.max(0, Number(ticketRow.num) - 1);
          if (leftNum > 0) {
            runExec(conn, "UPDATE player_goods SET num = ? WHERE id = ?", [leftNum, ticketRow.id]);
            resetAvatar = {
              GoodsInfo: {
                "16050013": [{ Id: String(ticketRow.id), GoodsModelId: 16050013, Num: leftNum }],
              },
            };
          } else {
            runExec(conn, "DELETE FROM player_goods WHERE id = ?", [ticketRow.id]);
            resetAvatar = { GoodsInfo: { "16050013": [] } };
          }
        } else {
          const diamondCost = Math.min(100, 20 * (cur_reset + 1));
          const [okDia, diaAv] = spend_currency(conn, player_id, "diamond", diamondCost);
          if (!okDia) {
            rpcResponseObj = formatRpcResponse({}, diaAv || {}, -1, "Không đủ Kim Cương hoặc Vé Reset!");
            resetErr = true;
          } else {
            resetAvatar = diaAv || {};
          }
        }
      }
      if (!resetErr) {
        if (cur_nd) {
          runExec(
            conn,
            "UPDATE player_battle_nodes SET fight_count = 0, reset_fight_count = ? WHERE player_id = ? AND mode = 'battle' AND chapter_id = ? AND node_id = ?",
            [new_reset, player_id, ch_id, node_id]
          );
        } else {
          runExec(
            conn,
            "INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag, fight_count, star_count, reset_fight_count) VALUES (?, 'battle', ?, ?, ?, 0, ?, ?)",
            [player_id, ch_id, node_id, flag, star_count, new_reset]
          );
        }
        conn.commit();
        rpcResponseObj = formatRpcResponse({
          NodeModelId: node_id,
          Flag: flag,
          FightCount: 0,
          StarCount: star_count,
          FightTime: 0,
          ResetFightCount: new_reset,
          ResetFightTime: nowTs(),
        }, Object.keys(resetAvatar).length > 0 ? resetAvatar : null);
      }
    } else if (key === "battle.confight") {
      dailyResetBattleNodes(conn, player_id);
      const ch_id = data.length > 0 ? safeInt(data[0], 11) : 11;
      const node_id = data.length > 1 ? safeInt(data[1], 1111) : 1111;
      let fight_count = Math.max(1, Math.min(99, data.length > 3 ? safeInt(data[3], 1) : 1));
      const consume_type = data.length > 4 ? safeInt(data[4], 2) : 2;

      const ps = queryOne(
        conn,
        "SELECT lv, vit, gold, hero_exp FROM players WHERE player_id = ?",
        [player_id]
      );
      const cur_lv = ps ? Math.max(1, Number(ps.lv)) : 1;
      const cur_vit = ps ? Number(ps.vit) : 200;
      const cur_gold = ps ? Number(ps.gold) : 0;
      const cur_hexp = ps ? Number(ps.hero_exp) : 0;

      let vitErr = false;
      let chargeAvatar = {};
      const nodeRow = queryOne(
        conn,
        "SELECT flag, star_count, fight_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND chapter_id = ? AND node_id = ?",
        [player_id, ch_id, node_id]
      );
      if (!temp_unlimited_config.is_unlimited()) {
        if (!nodeRow || (Number(nodeRow.flag || 0) < 2 && Number(nodeRow.star_count || 0) < 1)) {
          rpcResponseObj = formatRpcResponse({}, null, -1, "Cần vượt ải trước khi càn quét!");
          vitErr = true;
        } else {
          const curFightCnt = Math.max(0, Number(nodeRow.fight_count || 0));
          const maxNodeAttempts = getNodeMaxAttempts(node_id);
          const remAttempts = Math.max(0, maxNodeAttempts - curFightCnt);
          if (remAttempts <= 0) {
            rpcResponseObj = formatRpcResponse({}, null, -1, "Đã hết lượt khiêu chiến ải này hôm nay!");
            vitErr = true;
          } else if (cur_vit < 5) {
            rpcResponseObj = formatRpcResponse({}, null, -1119, "Không đủ Thể Lực!");
            vitErr = true;
          } else {
            fight_count = Math.max(1, Math.min(fight_count, remAttempts, Math.floor(cur_vit / 5)));
            const [chargeOk, cAv, chargeMsg] = charge_sweep(conn, player_id, fight_count, 1, consume_type, { upsert_player_goods: upsertPlayerGoods });
            if (!chargeOk) {
              rpcResponseObj = formatRpcResponse({}, null, -1, chargeMsg);
              vitErr = true;
            } else {
              chargeAvatar = cAv || {};
            }
          }
        }
      }

      if (!vitErr) {
        const sweep_groups = [];
        let total_gold = 0;
        let total_hexp = 0;
        let total_exp = 0;
        const goods_avatar = {};
        const debris_avatar = {};
        const entity_avatar = { HeroInfo: new Map(), EquipInfo: new Map(), TreasureInfo: new Map() };
        const reward_ctx = {
          upsert_player_goods: upsertPlayerGoods,
          check_level_up: checkLevelUp,
          make_hero_row: makeHeroRowAndDict,
        };
        const entity_map = {
          Hero: "HeroInfo",
          Equip: "EquipInfo",
          Treasure: "TreasureInfo",
        };

        const mc_bonus = get_month_card_bonus(conn, player_id);
        const event_drop_rows = activeDrops(conn, 4433); // Sự kiện 4433: mỗi lượt quét cũng rơi thêm
        for (let i = 0; i < fight_count; i++) {
          const [raw_gained_gold, gained_hexp, node_drop] = apk_story_fap_engine.resolve_battle_node_rewards(node_id, false);
          const event_drop = rollDrops(event_drop_rows);
          const drop_reward = event_drop
            ? apk_config_engine.merge_reward_dict(structuredClone(node_drop ?? {}), event_drop)
            : node_drop;
          const gained_gold = Math.trunc(raw_gained_gold * mc_bonus.gold);
          const gained_exp = Math.trunc(10 * cur_lv * mc_bonus.exp);
          total_gold += gained_gold;
          total_hexp += gained_hexp;
          total_exp += gained_exp;

          const group = {
            PlayerAttr: [
              { ResourceTypeSub: 1112, Num: gained_gold },
              { ResourceTypeSub: 1101, Num: gained_exp },
              { ResourceTypeSub: 1117, Num: gained_hexp },
            ],
          };

          if (drop_reward && Object.keys(drop_reward).length > 0) {
            const drop_av = grant_reward_list(
              conn, player_id, [drop_reward], reward_ctx
            ) || {};
            if (drop_av.GoodsInfo) Object.assign(goods_avatar, drop_av.GoodsInfo);
            if (drop_av.TreasureDebrisInfo) Object.assign(debris_avatar, drop_av.TreasureDebrisInfo);
            for (const avKey of ["HeroInfo", "EquipInfo", "TreasureInfo"]) {
              if (Array.isArray(drop_av[avKey])) {
                for (const ent of drop_av[avKey]) {
                  if (ent && ent.Id) entity_avatar[avKey].set(String(ent.Id), ent);
                }
              }
            }

            for (const [kind, entries] of Object.entries(drop_reward)) {
              if (!entries || entries.length === 0) continue;
              if (kind in entity_map) {
                const hydrated = drop_av[entity_map[kind]] || [];
                if (hydrated.length > 0) {
                  if (!group[kind]) group[kind] = [];
                  group[kind].push(...hydrated);
                }
              } else {
                if (!group[kind]) group[kind] = [];
                group[kind].push(...entries);
              }
            }
          }
          sweep_groups.push(group);
        }

        const new_vit = temp_unlimited_config.is_unlimited()
          ? temp_unlimited_config.UNLIMITED_STAMINA
          : Math.max(0, cur_vit - 5 * fight_count);
        const new_gold = addSafeCurrency(cur_gold, total_gold);
        const new_hexp = addSafeCurrency(cur_hexp, total_hexp);

        runExec(
          conn,
          "UPDATE players SET vit = ?, gold = ?, hero_exp = ? WHERE player_id = ?",
          [new_vit, new_gold, new_hexp, player_id]
        );
        runExec(
          conn,
          `UPDATE player_battle_nodes SET fight_count = fight_count + ?
           WHERE player_id = ? AND mode = 'battle' AND chapter_id = ? AND node_id = ?`,
          [fight_count, player_id, ch_id, node_id]
        );

        const lv_av = checkLevelUp(conn, player_id, total_exp) || {};
        if (typeof conn.commit === "function") conn.commit();

        const av = { ...chargeAvatar, VIT: new_vit, Gold: new_gold, HeroEXP: new_hexp, ...lv_av };
        if (chargeAvatar.GoodsInfo || Object.keys(goods_avatar).length > 0) {
          av.GoodsInfo = { ...(chargeAvatar.GoodsInfo || {}), ...goods_avatar };
        }
        if (Object.keys(debris_avatar).length > 0) av.TreasureDebrisInfo = debris_avatar;
        for (const avKey of ["HeroInfo", "EquipInfo", "TreasureInfo"]) {
          if (entity_avatar[avKey].size > 0) av[avKey] = Array.from(entity_avatar[avKey].values());
        }

        rpcResponseObj = formatRpcResponse(
          {
            BattleInfo: { HasBoss: "False" },
            BossId: 0,
            IsTriggerTrader: false,
            BaseGetGameResourceList: sweep_groups,
          },
          av
        );
      }
    } else if (key === "herorecruit.recruitinfo") {
      const val = apk_config_engine.get_recruit_info(conn, player_id);
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(val);
    } else if (key === "herorecruit.recruit") {
      const recruit_ctx = {
        upsert_player_goods: upsertPlayerGoods,
        make_hero_row: makeHeroRowAndDict,
        check_level_up: checkLevelUp,
      };
      const [status, val, av, msg] = apk_config_engine.perform_hero_recruit(
        conn, player_id, data, recruit_ctx
      );
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(val, av, status, msg);
    } else if (key === "slot.herocombat") {
      const slot_id = data.length > 0 ? safeInt(data[0], 1) : 1;
      const hero_id = data.length > 1 ? String(data[1]) : "";
      const combatAvatar = {};

      const h_row = queryOne(
        conn,
        "SELECT * FROM player_heroes WHERE id = ? AND player_id = ?",
        [hero_id, player_id]
      );
      if (h_row) {
        splitStackForSingleUse(conn, player_id, "Hero", hero_id, { avatar: combatAvatar });
        const hmid = Number(h_row.hero_model_id);
        runExec(
          conn,
          `UPDATE player_slots SET hero_id = ?, hero_model_id = ?, hp = ?, ap = ?, def = ?
           WHERE player_id = ? AND slot_id = ?`,
          [hero_id, hmid, h_row.hp, h_row.ap, h_row.def, player_id, slot_id]
        );
      }
      const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
        onlyChanged: true,
        targetSlotId: slot_id,
      });
      const equip_artifact_info = computeEquipArtifactInfo(conn, player_id);
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(
        {},
        { ...combatAvatar, SlotInfo: slots, FAP: total_fap, EquipArtifactInfo: equip_artifact_info }
      );
    } else if (key === "equip.equipcompose") {
      let raw_ids = [];
      if (data && Array.isArray(data[0])) {
        raw_ids = data[0];
      } else if (data && data[0] && typeof data[0] === "object") {
        raw_ids = Object.values(data[0]);
      } else if (Array.isArray(data) && data.length >= 5) {
        raw_ids = data;
      }
      const m_ids = raw_ids.map((x) => String(x || "").trim()).filter(Boolean).slice(0, 5);
      if (m_ids.length < 5) {
        rpcResponseObj = formatRpcResponse({}, null, -1, "Cần đủ 5 trang bị cùng phẩm chất để hợp thành!");
      } else {
        const { equipIds: equippedEquipIds } = getEquippedSlotEntityIds(conn, player_id);
        const qtyById = new Map();
        for (const midStr of m_ids) {
          qtyById.set(midStr, (qtyById.get(midStr) || 0) + 1);
        }

        let validMaterials = true;
        let invalidReason = "";
        let staleBag = false;
        let color_lv = null;
        const type_ids = new Set();
        const unitTypeIds = [];
        let refundGold = 0;

        for (const [midStr, qty] of qtyById.entries()) {
          if (equippedEquipIds.has(midStr)) {
            staleBag = true;
            invalidReason = "Có trang bị đang được mặc, hãy tháo ra trước khi hợp thành!";
            validMaterials = false;
            break;
          }
          const eqRow = queryOne(
            conn,
            "SELECT id, equip_model_id, lv, step, gold, stack_num FROM player_equips WHERE id = ? AND player_id = ?",
            [midStr, player_id]
          );
          if (!eqRow) {
            staleBag = true;
            invalidReason = "Túi đồ vừa được cập nhật lại, hãy đặt lại trang bị rồi hợp thành!";
            validMaterials = false;
            break;
          }
          if (Number(eqRow.step || 0) > 0) {
            invalidReason = "Trang bị đã tiến bậc (+) không thể dùng làm nguyên liệu hợp thành!";
            validMaterials = false;
            break;
          }
          if (normStackNum(eqRow.stack_num, 1) < qty) {
            staleBag = true;
            invalidReason = "Số lượng trang bị trong chồng không đủ!";
            validMaterials = false;
            break;
          }
          const emid = Number(eqRow.equip_model_id || 0);
          const em = EQUIP_MODELS[emid] || EQUIP_MODELS[String(emid)];
          const rowColor = Number(em?.colorLV || 0);
          if (!em) {
            invalidReason = "Trang bị không có trong dữ liệu!";
            validMaterials = false;
            break;
          }
          if (rowColor < 1) {
            invalidReason = "Nguyên liệu hợp thành không hợp lệ hoặc đã đạt phẩm chất tối đa!";
            validMaterials = false;
            break;
          }
          if (rowColor >= 8) {
            invalidReason = "Trang bị phẩm chất Vàng đã đạt tối đa, không thể hợp thành!";
            validMaterials = false;
            break;
          }
          if (color_lv === null) {
            color_lv = rowColor;
          } else if (color_lv !== rowColor) {
            invalidReason = "5 trang bị phải cùng phẩm chất!";
            validMaterials = false;
            break;
          }
          if (em.typeID) {
            type_ids.add(Number(em.typeID));
            for (let i = 0; i < qty; i++) {
              unitTypeIds.push(Number(em.typeID));
            }
          }
          refundGold += Math.max(0, Number(eqRow.gold || 0)) * qty;
        }

        if (!validMaterials || color_lv === null) {
          // Danh sách trên máy đã cũ: gửi kèm các dòng đúng để game tự sửa túi.
          const staleAvatar = {};
          if (staleBag) {
            for (const midStr of qtyById.keys()) {
              if (!queryOne(conn, "SELECT 1 FROM player_equips WHERE id = ? AND player_id = ?", [midStr, player_id])) {
                emitAvatarEntityDelta(staleAvatar, "Equip", null, { deletedId: midStr });
              }
            }
            for (const row of queryAll(conn, "SELECT * FROM player_equips WHERE player_id = ? AND lv = 0 AND step = 0 AND gold = 0", [player_id])) {
              if (!equippedEquipIds.has(String(row.id))) {
                emitAvatarEntityDelta(staleAvatar, "Equip", serializeEquipRow(row));
              }
            }
          }
          rpcResponseObj = formatRpcResponse(staleBag ? { StaleSync: 1 } : {}, staleBag ? staleAvatar : null, -1, invalidReason || "Nguyên liệu hợp thành không hợp lệ hoặc đã đạt phẩm chất tối đa!");
        } else {
          const target_color = color_lv + 1;
          const typeArr = Array.from(type_ids);
          const target_type =
            typeArr.length === 1
              ? typeArr[0]
              : unitTypeIds.length > 0
                ? unitTypeIds[Math.floor(Math.random() * unitTypeIds.length)]
                : [1301, 1302, 1303, 1304][Math.floor(Math.random() * 4)];

          let cands = Object.keys(EQUIP_MODELS)
            .map(Number)
            .filter(
              (eid) =>
                Number(EQUIP_MODELS[eid]?.colorLV || 0) === target_color &&
                Number(EQUIP_MODELS[eid]?.typeID || 0) === target_type
            );
          if (cands.length === 0) {
            cands = Object.keys(EQUIP_MODELS)
              .map(Number)
              .filter((eid) => Number(EQUIP_MODELS[eid]?.colorLV || 0) === target_color);
          }

          if (cands.length === 0) {
            rpcResponseObj = formatRpcResponse({}, null, -1, "Trang bị đã đạt phẩm chất tối đa, không thể hợp thành!");
          } else {
            const setCands = cands.filter((eid) => Number(EQUIP_MODELS[eid]?.equipGroupID || 0) > 0);
            const pool = setCands.length > 0 ? setCands : cands;
            const out_emid =
              target_type === 1304 && target_color === 2 && 13040215 in EQUIP_MODELS
                ? 13040215
                : pool[Math.floor(Math.random() * pool.length)];

            const gold_cost_map = {
              1: 1000,
              2: 5000,
              3: 10000,
              4: 100000,
              5: 500000,
              6: 5000000,
              7: 10000000,
            };
            const gold_cost = gold_cost_map[color_lv] ?? 1000;
            const g_row = queryOne(conn, "SELECT gold FROM players WHERE player_id = ?", [player_id]);
            const cur_gold_compose = g_row ? Number(g_row.gold) : 0;
            const unlimited = temp_unlimited_config.is_unlimited();
            if (!unlimited && cur_gold_compose < gold_cost) {
              rpcResponseObj = formatRpcResponse({}, null, -1, "Không đủ Vàng để hợp thành!");
            } else {
              const composeAvatar = {};
              const stoneModelId = { 4: 16050066, 5: 16050067, 6: 16050068, 7: 16050079 }[color_lv];
              let outputQty = unlimited ? 2 : 1;
              if (!unlimited && stoneModelId) {
                const stoneCount = queryOne(
                  conn,
                  "SELECT COALESCE(SUM(num), 0) AS total FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0",
                  [player_id, stoneModelId]
                );
                if (Number(stoneCount?.total) >= 1) {
                  const stoneRow = queryOne(
                    conn,
                    "SELECT category FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0 ORDER BY num DESC LIMIT 1",
                    [player_id, stoneModelId]
                  );
                  if (stoneRow) {
                    const updatedEntries = upsertPlayerGoods(conn, player_id, stoneRow.category, stoneModelId, -1);
                    composeAvatar.GoodsInfo = { ...(composeAvatar.GoodsInfo || {}), [stoneModelId]: updatedEntries };
                    outputQty = 2;
                  }
                }
              }

              if (outputQty === 1) {
                const nowSec = Math.floor(nowTs());
                const critQ = admin_engine.getWelfareRefNum(conn, 4418, nowSec);
                if (typeof critQ === "string" && critQ.trim()) {
                  const qualityToColorLv = { 1: 1, 3: 2, 6: 3, 10: 4, 15: 5, 20: 6, 30: 7 };
                  const critColors = new Set();
                  for (const part of critQ.split(",")) {
                    const qNum = Number(part.trim());
                    if (Number.isFinite(qNum) && Object.prototype.hasOwnProperty.call(qualityToColorLv, qNum)) {
                      critColors.add(qualityToColorLv[qNum]);
                    }
                  }
                  if (critColors.has(target_color) && Math.random() < 0.25) {
                    outputQty = 2;
                  }
                }
              }

              for (const [midStr, qty] of qtyById.entries()) {
                consumeStackedEntity(conn, player_id, "Equip", midStr, qty, { avatar: composeAvatar });
              }

              const new_gold = unlimited
                ? Math.max(cur_gold_compose, temp_unlimited_config.UNLIMITED_CURRENCY)
                : Math.max(0, cur_gold_compose - gold_cost + refundGold);

              runExec(conn, "UPDATE players SET gold = ? WHERE player_id = ?", [new_gold, player_id]);

              const resGroup = { Equip: [] };
              for (let i = 0; i < outputQty; i++) {
                const grantedEq = grantStackedEntity(conn, player_id, "Equip", out_emid, 1, { avatar: composeAvatar });
                const new_eq = grantedEq.item ? { ...grantedEq.item, Num: 1 } : {
                  Id: nextSeqId(conn, "equip"),
                  EquipModelId: out_emid,
                  Lv: 0,
                  Step: 0,
                  Gold: 0,
                  APExtra: 0,
                  HPExtra: 0,
                  DEFExtra: 0,
                  Num: 1,
                };
                resGroup.Equip.push(new_eq);
              }

              const red_dots = computeRedDotInfo(conn, player_id);
              if (!("1400" in red_dots)) red_dots["1400"] = 0;

              if (typeof conn.commit === "function") conn.commit();
              if (refundGold > 0) {
                resGroup.PlayerAttr = [{ ResourceTypeSub: 1112, Num: refundGold }];
              }
              rpcResponseObj = formatRpcResponse(
                { BaseGetGameResourceList: [resGroup] },
                { ...composeAvatar, Gold: new_gold, RedDotInfo: red_dots }
              );
            }
          }
        }
      }
    } else if (key === "slot.onekeyequipcombat") {
      const slot_idx = data.length > 0 ? safeInt(data[0], 1) : 1;
      const col_vals = [
        ["weapon_id", data.length > 1 && data[1] !== null && data[1] !== undefined ? String(data[1]) : ""],
        ["helmet_id", data.length > 2 && data[2] !== null && data[2] !== undefined ? String(data[2]) : ""],
        ["clothes_id", data.length > 3 && data[3] !== null && data[3] !== undefined ? String(data[3]) : ""],
        ["necklace_id", data.length > 4 && data[4] !== null && data[4] !== undefined ? String(data[4]) : ""],
        ["book_id", data.length > 5 && data[5] !== null && data[5] !== undefined ? String(data[5]) : ""],
        ["horse_id", data.length > 6 && data[6] !== null && data[6] !== undefined ? String(data[6]) : ""],
      ];

      const emptyUuid = "00000000-0000-0000-0000-000000000000";
      const treasureCols = new Set(["book_id", "horse_id"]);
      const equipCombatAvatar = {};
      for (const [col, val] of col_vals) {
        if (val === "") continue;
        if (val === emptyUuid) {
          runExec(
            conn,
            `UPDATE player_slots SET ${col} = '' WHERE player_id = ? AND slot_id = ?`,
            [player_id, slot_idx]
          );
        } else {
          const isTreasure = treasureCols.has(col);
          const ownerTbl = isTreasure ? "player_treasures" : "player_equips";
          const ownedRow = queryOne(
            conn,
            `SELECT 1 FROM ${ownerTbl} WHERE id = ? AND player_id = ? LIMIT 1`,
            [val, player_id]
          );
          if (!ownedRow) continue;
          splitStackForSingleUse(conn, player_id, isTreasure ? "Treasure" : "Equip", val, { avatar: equipCombatAvatar });
          runExec(
            conn,
            `UPDATE player_slots SET ${col} = '' WHERE player_id = ? AND ${col} = ?`,
            [player_id, val]
          );
          runExec(
            conn,
            `UPDATE player_slots SET ${col} = ? WHERE player_id = ? AND slot_id = ?`,
            [val, player_id, slot_idx]
          );
        }
      }

      const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
        onlyChanged: true,
        targetSlotId: slot_idx,
      });
      const equip_artifact_info = computeEquipArtifactInfo(conn, player_id);
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(
        {},
        { ...equipCombatAvatar, SlotInfo: slots, FAP: total_fap, EquipArtifactInfo: equip_artifact_info }
      );
    } else if (["equip.onekeyequiplvup", "equip.equiplvupforcount"].includes(key)) {
      const p_row = queryOne(conn, "SELECT lv, gold FROM players WHERE player_id = ?", [player_id]);
      const player_lv = p_row ? Number(p_row.lv) : 1;
      let gold = p_row ? Number(p_row.gold) : 0;
      const cap_lv = Math.max(1, player_lv * 2);
      const elv_tables = loadItems("EquipLvUpuseRelation.json") || [];

      function _equip_lv_table(color_lv) {
        const idx = Math.max(0, Math.min(elv_tables.length - 1, Number(color_lv) - 1));
        return elv_tables[idx] && typeof elv_tables[idx] === "object" ? elv_tables[idx] : {};
      }

      if (key === "equip.onekeyequiplvup") {
        const eq_ids = data && Array.isArray(data[0]) ? [...new Set(data[0].map(String))] : [];
        const equips_info = [];
        const eqLvAvatar = {};

        for (const eid of eq_ids) {
          const er = queryOne(
            conn,
            "SELECT * FROM player_equips WHERE id = ? AND player_id = ?",
            [eid, player_id]
          );
          if (!er) continue;
          const em = EQUIP_MODELS[Number(er.equip_model_id)] || {};
          const color_lv = Number(em.colorLV || 1);
          const tbl = _equip_lv_table(color_lv);
          const old_lv = Number(er.lv);

          const unlimitedEquipLv = temp_unlimited_config.is_unlimited();
          const { lv: cur_lv, spent } = equipLvUpTo(tbl, old_lv, cap_lv, unlimitedEquipLv ? Infinity : gold);
          if (!unlimitedEquipLv) {
            gold -= spent;
          }

          let finalNum = normStackNum(er.stack_num, 1);
          if (cur_lv > old_lv) {
            const spRes = splitStackForSingleUse(conn, player_id, "Equip", eid, { avatar: eqLvAvatar, emitTarget: false });
            if (spRes.split) finalNum = 1;
            runExec(
              conn,
              "UPDATE player_equips SET lv = ?, gold = gold + ? WHERE id = ? AND player_id = ?",
              [cur_lv, spent, eid, player_id]
            );
          }

          const eqItem = {
            Id: er.id,
            EquipModelId: Number(er.equip_model_id),
            Lv: cur_lv,
            Step: Number(er.step),
            Gold: Number(er.gold) + spent,
            APExtra: Number(er.ap_extra),
            HPExtra: Number(er.hp_extra),
            DEFExtra: Number(er.def_extra),
            Num: finalNum,
          };
          equips_info.push(eqItem);
          if (cur_lv > old_lv) mergeAvatarEntity(eqLvAvatar, "EquipInfo", eqItem, "Id");
        }

        if (temp_unlimited_config.is_unlimited()) {
          gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
        }
        runExec(conn, "UPDATE players SET gold = ? WHERE player_id = ?", [gold, player_id]);
        const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
          onlyChanged: true,
        });
        if (typeof conn.commit === "function") conn.commit();

        rpcResponseObj = formatRpcResponse(
          { EquipsInfo: equips_info },
          { ...eqLvAvatar, Gold: gold, FAP: total_fap, SlotInfo: slots }
        );
      } else {
        const eq_id = data.length > 0 ? String(data[0]) : "";
        const count = Math.max(1, data.length > 1 ? safeInt(data[1], 1) : 1);
        const eqLvAvatar = {};

        const er = queryOne(
          conn,
          "SELECT * FROM player_equips WHERE id = ? AND player_id = ?",
          [eq_id, player_id]
        );

        let lv_up_list = [];
        let eq_dict = {};

        if (er) {
          const em = EQUIP_MODELS[Number(er.equip_model_id)] || {};
          const color_lv = Number(em.colorLV || 1);
          const tbl = _equip_lv_table(color_lv);
          const old_lv = Number(er.lv);
          const target_lv = Math.min(cap_lv, old_lv + count);

          const unlimitedEquipLvSingle = temp_unlimited_config.is_unlimited();
          const { lv: cur_lv, spent } = equipLvUpTo(tbl, old_lv, target_lv, unlimitedEquipLvSingle ? Infinity : gold);
          if (!unlimitedEquipLvSingle) {
            gold -= spent;
          }

          const delta = cur_lv - old_lv;
          let finalNum = normStackNum(er.stack_num, 1);
          if (delta > 0) {
            const spRes = splitStackForSingleUse(conn, player_id, "Equip", eq_id, { avatar: eqLvAvatar, emitTarget: false });
            if (spRes.split) finalNum = 1;
            if (unlimitedEquipLvSingle) {
              gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
            }
            runExec(
              conn,
              "UPDATE player_equips SET lv = ?, gold = gold + ? WHERE id = ? AND player_id = ?",
              [cur_lv, spent, eq_id, player_id]
            );
            runExec(conn, "UPDATE players SET gold = ? WHERE player_id = ?", [gold, player_id]);
          }

          lv_up_list =
            delta > 0
              ? delta <= 10
                ? Array.from({ length: delta }, () => 1)
                : [delta]
              : [];
          eq_dict = {
            Id: er.id,
            EquipModelId: Number(er.equip_model_id),
            Lv: cur_lv,
            Step: Number(er.step),
            Gold: Number(er.gold) + spent,
            APExtra: Number(er.ap_extra),
            HPExtra: Number(er.hp_extra),
            DEFExtra: Number(er.def_extra),
            Num: finalNum,
          };
          if (delta > 0) mergeAvatarEntity(eqLvAvatar, "EquipInfo", eq_dict, "Id");
        }

        const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
          onlyChanged: true,
          targetEquipId: eq_id,
        });
        if (typeof conn.commit === "function") conn.commit();

        rpcResponseObj = formatRpcResponse(
          { EquipInfo: eq_dict, LvUpList: lv_up_list },
          { ...eqLvAvatar, Gold: gold, FAP: total_fap, SlotInfo: slots }
        );
      }
    } else if (["equip.equipstepup", "equip.equipcolorleadup"].includes(key)) {
      const eq_id = data.length > 0 ? String(data[0]) : "";
      const mat_id = data.length > 1 ? String(data[1]) : "";

      const p_row = queryOne(conn, "SELECT gold FROM players WHERE player_id = ?", [player_id]);
      let gold = p_row ? Number(p_row.gold) : 0;

      const er = queryOne(
        conn,
        "SELECT * FROM player_equips WHERE id = ? AND player_id = ?",
        [eq_id, player_id]
      );

      if (!er) {
        if (typeof conn.commit === "function") conn.commit();
        rpcResponseObj = formatRpcResponse({}, null, -1, "Trang bị không tồn tại hoặc đã thay đổi, vui lòng mở lại giao diện!");
      } else {
        const emid = Number(er.equip_model_id);
        const em = EQUIP_MODELS[emid] || {};
        let new_emid = emid;
        let new_step = Number(er.step);
        let cost_gold = 0;
        const unlimited = temp_unlimited_config.is_unlimited();

        if (key === "equip.equipstepup") {
          const step_rows = apk_config_engine._load_items("EquipStepRelation.json") || {};
          const step_map = step_rows[String(emid)] || {};
          const step_cfg = step_map[String(new_step)] || {};
          if (!unlimited) {
            if (!step_map[String(new_step)] || !step_map[String(new_step + 1)]) {
              return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Trang bị đã đạt bậc tối đa") };
            }
            const equip_lv = Number(er.lv || 0);
            const req_lv = Math.max(0, Number(step_cfg.needLV ?? step_cfg.needLv ?? 0));
            if (equip_lv < req_lv) {
              return {
                statusCode: 200,
                data: formatRpcResponse({
                  EquipInfo: {
                    Id: er.id,
                    EquipModelId: emid,
                    Lv: equip_lv,
                    Step: new_step,
                    Gold: Number(er.gold),
                    APExtra: Number(er.ap_extra),
                    HPExtra: Number(er.hp_extra),
                    DEFExtra: Number(er.def_extra),
                    Num: normStackNum(er.stack_num, 1),
                  },
                  StepsDone: 0,
                  OldStep: new_step,
                  Reason: "need_lv",
                  NeedLv: req_lv,
                  ConsumedEquipIds: [],
                  BaseGetGameResourceList: [],
                }),
              };
            }
          }
          cost_gold = Math.max(0, Number(step_cfg.stepUpUseNum || 0));
          new_step += 1;
        } else {
          const color_lv = Number(em.colorLV || 1);
          const color_rows = apk_config_engine._load_items("EquipColorRelation.json") || [];
          const color_cfg = color_rows.find((r) => Number(r.colorLV || 0) === color_lv) || {};
          cost_gold = Math.max(0, Number(color_cfg.colorUpUseNum || 0));
          const next_color = Number(color_cfg.colorFinally || 0);

          if (next_color > 0) {
            const type_id = Number(em.typeID || 0);
            const cand = Object.keys(EQUIP_MODELS)
              .map(Number)
              .find(
                (cid) =>
                  Number(EQUIP_MODELS[cid]?.typeID || 0) === type_id &&
                  Number(EQUIP_MODELS[cid]?.ifLead || 0) === 1 &&
                  Number(EQUIP_MODELS[cid]?.colorLV || 0) === next_color
              );
            if (cand) new_emid = cand;
          }
          if (!unlimited && new_emid === emid) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Trang bị đã đạt phẩm chất tối đa") };
          }
        }

        const refund_list = [];
        const stepAvatar = {};
        let matBlocked = false;
        let merge_mat = null;
        let step_mat = null; // nguyên liệu tinh luyện (EquipStepUp) để tái sinh hoàn lại đúng
        if (!unlimited) {
          if (!mat_id) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Thiếu trang bị nguyên liệu để nâng cấp!") };
          }
          const { equipIds: equippedEquipIds } = getEquippedSlotEntityIds(conn, player_id);
          if (equippedEquipIds.has(String(mat_id))) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Trang bị đang mặc không thể dùng làm nguyên liệu") };
          }
          if (String(mat_id) === String(eq_id)) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Không thể dùng chính trang bị này làm nguyên liệu!") };
          }
          const mat_row = queryOne(
            conn,
            "SELECT * FROM player_equips WHERE id = ? AND player_id = ?",
            [mat_id, player_id]
          );
          if (!mat_row) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Trang bị nguyên liệu không tồn tại!") };
          }
          if (Number(mat_row.step || 0) !== 0) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Trang bị nguyên liệu đã tinh luyện, không thể dùng!") };
          }
          const mat_em = EQUIP_MODELS[Number(mat_row.equip_model_id)];
          if (
            !mat_em ||
            Number(mat_em.typeID || 0) !== Number(em.typeID || 0) ||
            Number(mat_em.colorLV || 0) !== Number(em.colorLV || 0)
          ) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Trang bị nguyên liệu không cùng loại hoặc phẩm chất!") };
          }
          const mat_gold_check = Math.max(0, Number(mat_row.gold || 0));
          if (gold + mat_gold_check < cost_gold) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Không đủ Vàng để nâng cấp Trang bị!") };
          }
          const cRes = consumeStackedEntity(conn, player_id, "Equip", mat_id, 1, { avatar: stepAvatar });
          if (!cRes.ok || cRes.consumed <= 0 || !cRes.row) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Trang bị nguyên liệu không tồn tại!") };
          }
          if (key === "equip.equipcolorleadup") {
            merge_mat = {
              model: Number(cRes.row.equip_model_id),
              lv: Number(cRes.row.lv),
              step: Number(cRes.row.step),
            };
          }
          if (key === "equip.equipstepup") {
            step_mat = Number(cRes.row.equip_model_id);
          }
          const mat_gold = Math.max(0, Number(cRes.row.gold || 0));
          if (mat_gold > 0) {
            gold += mat_gold;
            refund_list.push({ ResourceTypeSub: 1112, ModelId: 0, Num: mat_gold });
          }
        } else if (mat_id) {
          const { equipIds: equippedEquipIds } = getEquippedSlotEntityIds(conn, player_id);
          if (equippedEquipIds.has(String(mat_id)) || String(mat_id) === String(eq_id)) {
            matBlocked = true;
          } else {
            const cRes = consumeStackedEntity(conn, player_id, "Equip", mat_id, 1, { avatar: stepAvatar });
            if (cRes.ok && cRes.consumed > 0 && cRes.row) {
              if (key === "equip.equipcolorleadup") {
                merge_mat = {
                  model: Number(cRes.row.equip_model_id),
                  lv: Number(cRes.row.lv),
                  step: Number(cRes.row.step),
                };
              }
              if (key === "equip.equipstepup") {
                step_mat = Number(cRes.row.equip_model_id);
              }
              const mat_gold = Math.max(0, Number(cRes.row.gold || 0));
              if (mat_gold > 0) {
                gold += mat_gold;
                refund_list.push({ ResourceTypeSub: 1112, ModelId: 0, Num: mat_gold });
              }
            }
          }
        }

        if (matBlocked) {
          if (typeof conn.commit === "function") conn.commit();
          rpcResponseObj = formatRpcResponse({}, {}, -1, "Trang bị đang mặc không thể dùng làm nguyên liệu");
        } else {
          const spRes = splitStackForSingleUse(conn, player_id, "Equip", eq_id, {
            avatar: stepAvatar,
            emitTarget: false,
            excludeIds: mat_id ? new Set([String(mat_id)]) : undefined,
          });
          let spent_gold = 0;
          if (temp_unlimited_config.is_unlimited()) {
            gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
          } else {
            spent_gold = Math.max(0, Math.min(gold, cost_gold));
            gold = Math.max(0, gold - cost_gold);
          }
          runExec(conn, "UPDATE players SET gold = ? WHERE player_id = ?", [gold, player_id]);
          runExec(
            conn,
            "UPDATE player_equips SET equip_model_id = ?, step = ? WHERE id = ? AND player_id = ?",
            [new_emid, new_step, eq_id, player_id]
          );

          if (key === "equip.equipstepup" && step_mat) {
            try {
              const step_log = load_feature_state(conn, player_id, "equip_step_log", () => ({}));
              const entries = Array.isArray(step_log[eq_id]) ? step_log[eq_id] : [];
              entries.push({ ts: Math.floor(Date.now() / 1000), steps: 1, gold: spent_gold, mats: [{ model: step_mat, count: 1 }] });
              if (entries.length > 20) {
                const older = entries.splice(0, entries.length - 19);
                const materials = new Map();
                const combined = { ts: older[0].ts, steps: 0, gold: 0, mats: [] };
                for (const entry of older) {
                  combined.steps += entry.steps;
                  combined.gold += entry.gold;
                  for (const { model, count } of entry.mats) materials.set(model, (materials.get(model) || 0) + count);
                }
                combined.mats = Array.from(materials, ([model, count]) => ({ model, count }));
                entries.unshift(combined);
              }
              step_log[eq_id] = entries;
              save_feature_state(conn, player_id, "equip_step_log", step_log);
            } catch {
              // Lỗi lịch sử không chặn tiến bậc.
            }
          }

          if (key === "equip.equipcolorleadup" && (spent_gold > 0 || merge_mat)) {
            try {
              const merge_log = load_feature_state(conn, player_id, "equip_merge_log", () => ({}));
              const entries = Array.isArray(merge_log[eq_id]) ? merge_log[eq_id] : [];
              entries.push({ from: emid, to: new_emid, gold: spent_gold, mat: merge_mat });
              if (entries.length > 20) entries.splice(1, entries.length - 20);
              merge_log[eq_id] = entries;
              save_feature_state(conn, player_id, "equip_merge_log", merge_log);
            } catch {
              // Lỗi lịch sử không chặn nâng màu.
            }
          }

          const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
            onlyChanged: true,
            targetEquipId: eq_id,
          });
          if (typeof conn.commit === "function") conn.commit();

          const eq_dict = {
            Id: er.id,
            EquipModelId: new_emid,
            Lv: Number(er.lv),
            Step: new_step,
            Gold: Number(er.gold),
            APExtra: Number(er.ap_extra),
            HPExtra: Number(er.hp_extra),
            DEFExtra: Number(er.def_extra),
            Num: spRes.split ? 1 : normStackNum(er.stack_num, 1),
          };
          mergeAvatarEntity(stepAvatar, "EquipInfo", eq_dict, "Id");

          const equip_artifact_info = computeEquipArtifactInfo(conn, player_id);
          rpcResponseObj = formatRpcResponse(
            { EquipInfo: eq_dict, BaseGetGameResourceList: refund_list },
            { ...stepAvatar, Gold: gold, FAP: total_fap, SlotInfo: slots, EquipArtifactInfo: equip_artifact_info }
          );
        }
      }
    } else if (key === "equip.equipstepupmax") {
      const eq_id = data.length > 0 ? String(data[0]) : "";
      const p_row = queryOne(conn, "SELECT gold FROM players WHERE player_id = ?", [player_id]);
      let gold = p_row ? Number(p_row.gold) : 0;

      const er = queryOne(
        conn,
        "SELECT * FROM player_equips WHERE id = ? AND player_id = ?",
        [eq_id, player_id]
      );

      if (!er) {
        if (typeof conn.commit === "function") conn.commit();
        rpcResponseObj = formatRpcResponse({}, null, -1, "Trang bị không tồn tại hoặc đã thay đổi, vui lòng mở lại giao diện!");
      } else {
        const emid = Number(er.equip_model_id);
        const em = EQUIP_MODELS[emid] || {};
        const equip_lv = Number(er.lv || 0);
        const old_step = Number(er.step || 0);
        let cur_step = old_step;

        const step_rows = apk_config_engine._load_items("EquipStepRelation.json") || {};
        const step_map = step_rows[String(emid)] || {};
        const step_keys = Object.keys(step_map).map(Number).filter((k) => Number.isFinite(k));
        const max_step = step_keys.length > 0 ? Math.max(...step_keys) : 0;

        // Protect all currently equipped gear in player_slots
        const equipped_ids = new Set();
        for (const srow of queryAll(
          conn,
          "SELECT weapon_id, helmet_id, clothes_id, necklace_id FROM player_slots WHERE player_id = ?",
          [player_id]
        )) {
          for (const col of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
            if (srow?.[col]) equipped_ids.add(String(srow[col]));
          }
        }

        // Gather clean unequipped bag equips matching same typeID & colorLV with step == 0, lowest lv first
        const target_type = Number(em.typeID || 0);
        const target_color = Number(em.colorLV || 0);
        const eligible_mats = [];
        if (target_color > 3 && max_step > 0) {
          for (const row of queryAll(
            conn,
            "SELECT id, equip_model_id, lv, step, gold, stack_num FROM player_equips WHERE player_id = ? AND id != ? AND step = 0 ORDER BY lv ASC, gold ASC, id ASC",
            [player_id, eq_id]
          )) {
            const rid = String(row.id);
            if (equipped_ids.has(rid)) continue;
            const rm = EQUIP_MODELS[Number(row.equip_model_id)] || {};
            if (Number(rm.typeID || 0) === target_type && Number(rm.colorLV || 0) === target_color) {
              eligible_mats.push({
                id: rid,
                model: Number(row.equip_model_id),
                gold: Math.max(0, Number(row.gold || 0)),
                rem: normStackNum(row.stack_num, 1),
              });
            }
          }
        }

        let mat_cursor = 0;
        const consumed_qty_by_id = new Map();
        const consumed_models = new Map();
        let total_refund_gold = 0;
        let gold_spent_steps = 0;
        let steps_done = 0;
        let stop_reason = target_color <= 3 || max_step <= 0 ? "cannot_step" : "max";
        let need_lv = 0;

        while (target_color > 3 && cur_step < max_step) {
          const step_cfg = step_map[String(cur_step)];
          if (!step_cfg) {
            stop_reason = "max";
            break;
          }
          const req_lv = Math.max(0, Number(step_cfg.needLV ?? step_cfg.needLv ?? 0));
          if (equip_lv < req_lv) {
            stop_reason = "need_lv";
            need_lv = req_lv;
            break;
          }
          const cost_gold = Math.max(0, Number(step_cfg.stepUpUseNum || 0));
          if (gold < cost_gold && !temp_unlimited_config.is_unlimited()) {
            stop_reason = "no_gold";
            break;
          }
          while (mat_cursor < eligible_mats.length && eligible_mats[mat_cursor].rem <= 0) {
            mat_cursor += 1;
          }
          if (mat_cursor >= eligible_mats.length) {
            stop_reason = "no_material";
            break;
          }
          const mat = eligible_mats[mat_cursor];
          mat.rem -= 1;
          consumed_qty_by_id.set(mat.id, (consumed_qty_by_id.get(mat.id) || 0) + 1);
          consumed_models.set(mat.model, (consumed_models.get(mat.model) || 0) + 1);
          if (!temp_unlimited_config.is_unlimited()) {
            gold = Math.max(0, gold - cost_gold) + mat.gold;
            gold_spent_steps += cost_gold;
          }
          total_refund_gold += mat.gold;
          cur_step += 1;
          steps_done += 1;
        }

        const eq_dict = {
          Id: er.id,
          EquipModelId: emid,
          Lv: equip_lv,
          Step: cur_step,
          Gold: Number(er.gold),
          APExtra: Number(er.ap_extra),
          HPExtra: Number(er.hp_extra),
          DEFExtra: Number(er.def_extra),
          Num: normStackNum(er.stack_num, 1),
        };

        if (steps_done <= 0) {
          if (typeof conn.commit === "function") conn.commit();
          rpcResponseObj = formatRpcResponse({
            EquipInfo: eq_dict,
            StepsDone: 0,
            OldStep: old_step,
            Reason: stop_reason,
            NeedLv: need_lv,
            ConsumedEquipIds: [],
            BaseGetGameResourceList: [],
          });
        } else {
          const stepMaxAvatar = {};
          const cBatch = consumeStackedEntityBatch(conn, player_id, "Equip", consumed_qty_by_id, { avatar: stepMaxAvatar });
          const spRes = splitStackForSingleUse(conn, player_id, "Equip", eq_id, {
            avatar: stepMaxAvatar,
            emitTarget: false,
          });
          if (spRes.split) eq_dict.Num = 1;
          if (temp_unlimited_config.is_unlimited()) {
            gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
          }
          runExec(conn, "UPDATE players SET gold = ? WHERE player_id = ?", [gold, player_id]);
          runExec(
            conn,
            "UPDATE player_equips SET step = ? WHERE id = ? AND player_id = ?",
            [cur_step, eq_id, player_id]
          );
          try {
            const step_log = load_feature_state(conn, player_id, "equip_step_log", () => ({}));
            const entries = Array.isArray(step_log[eq_id]) ? step_log[eq_id] : [];
            entries.push({
              ts: Math.floor(Date.now() / 1000),
              steps: steps_done,
              gold: gold_spent_steps,
              mats: Array.from(consumed_models, ([model, count]) => ({ model, count })),
            });
            if (entries.length > 20) {
              // Gộp lịch sử cũ để giữ đủ nguyên liệu hoàn.
              const older = entries.splice(0, entries.length - 19);
              const materials = new Map();
              const combined = { ts: older[0].ts, steps: 0, gold: 0, mats: [] };
              for (const entry of older) {
                combined.steps += entry.steps;
                combined.gold += entry.gold;
                for (const { model, count } of entry.mats) {
                  materials.set(model, (materials.get(model) || 0) + count);
                }
              }
              combined.mats = Array.from(materials, ([model, count]) => ({ model, count }));
              entries.unshift(combined);
            }
            step_log[eq_id] = entries;
            save_feature_state(conn, player_id, "equip_step_log", step_log);
          } catch {
            // Lỗi lịch sử không chặn tiến bậc.
          }
          mergeAvatarEntity(stepMaxAvatar, "EquipInfo", eq_dict, "Id");

          const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
            onlyChanged: true,
            targetEquipId: eq_id,
          });
          if (typeof conn.commit === "function") conn.commit();

          const refund_list = total_refund_gold > 0
            ? [{ ResourceTypeSub: 1112, ModelId: 0, Num: total_refund_gold }]
            : [];
          const equip_artifact_info = computeEquipArtifactInfo(conn, player_id);
          rpcResponseObj = formatRpcResponse(
            {
              EquipInfo: eq_dict,
              StepsDone: steps_done,
              OldStep: old_step,
              ConsumedEquipIds: cBatch.depletedIds,
              BaseGetGameResourceList: refund_list,
            },
            { ...stepMaxAvatar, Gold: gold, FAP: total_fap, SlotInfo: slots, EquipArtifactInfo: equip_artifact_info }
          );
        }
      }
    } else if (["hero.herolvup", "hero.herostepup"].includes(key)) {
      const hid = data.length > 0 ? String(data[0]) : "";

      const p_row = queryOne(conn, "SELECT lv, gold, hero_exp, star_id, head_image_id FROM players WHERE player_id = ?", [player_id]);
      const player_lv = p_row ? Number(p_row.lv) : 1;
      let gold = p_row ? Number(p_row.gold) : 0;
      let hero_exp = p_row ? Number(p_row.hero_exp) : 0;

      const h_row = queryOne(
        conn,
        "SELECT * FROM player_heroes WHERE id = ? AND player_id = ?",
        [hid, player_id]
      );

      if (!h_row) {
        if (typeof conn.commit === "function") conn.commit();
        rpcResponseObj = formatRpcResponse({}, null, -1, "Không tìm thấy tướng");
      } else {
        const hm = HERO_MODELS[Number(h_row.hero_model_id)] || {};
        const avatar = {};

        let lvUpBlockedResp = null;

        if (key === "hero.herolvup") {
          const MAX_HERO_LV = 999999;
          const count = Math.max(1, Math.min(1000, data.length > 1 ? safeInt(data[1], 1) : 1));
          const old_lv = Math.max(1, Number(h_row.lv) || 1);
          const cap_lv = Math.max(1, Math.min(MAX_HERO_LV, Math.max(1, player_lv)));
          const val_lv = Number(hm.valueLv || 3);
          const hero_cfg = apk_config_engine._load_items("HeroConfig.json");
          const gold_r = Array.isArray(hero_cfg) && hero_cfg.length > 0
            ? Math.max(0, Number(hero_cfg[0].LVUpUseGoldR ?? 10000))
            : 10000;

          if (old_lv >= cap_lv) {
            lvUpBlockedResp = {
              Id: h_row.id,
              HeroModelId: Number(h_row.hero_model_id),
              Lv: old_lv,
              Step: Number(h_row.step),
              HP: Number(h_row.hp),
              AP: Number(h_row.ap),
              DEF: Number(h_row.def),
              LevelsGained: 0,
              OldLv: old_lv,
              Reason: old_lv >= MAX_HERO_LV ? "max" : "player_lv",
            };
          } else {
            const target_lv = Math.min(cap_lv, old_lv + count);
            const old_exp = apk_config_engine.get_hero_exp_total(val_lv, old_lv);
            let new_lv = old_lv;
            let cost_hexp = 0;
            let cost_gold = 0;

            if (temp_unlimited_config.is_unlimited()) {
              new_lv = target_lv;
              hero_exp = Math.max(hero_exp, temp_unlimited_config.UNLIMITED_CURRENCY);
              gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
            } else {
              let lo = old_lv;
              let hi = target_lv;
              while (lo < hi) {
                const mid = Math.floor((lo + hi + 1) / 2);
                const d_exp = Math.max(0, apk_config_engine.get_hero_exp_total(val_lv, mid) - old_exp);
                const d_gold = Math.round((d_exp * gold_r) / 10000);
                if (d_exp <= hero_exp && d_gold <= gold) {
                  lo = mid;
                } else {
                  hi = mid - 1;
                }
              }
              new_lv = lo;
              cost_hexp = Math.max(0, apk_config_engine.get_hero_exp_total(val_lv, new_lv) - old_exp);
              cost_gold = Math.round((cost_hexp * gold_r) / 10000);
            }

            if (new_lv <= old_lv) {
              const next_exp = Math.max(0, apk_config_engine.get_hero_exp_total(val_lv, old_lv + 1) - old_exp);
              lvUpBlockedResp = {
                Id: h_row.id,
                HeroModelId: Number(h_row.hero_model_id),
                Lv: old_lv,
                Step: Number(h_row.step),
                HP: Number(h_row.hp),
                AP: Number(h_row.ap),
                DEF: Number(h_row.def),
                LevelsGained: 0,
                OldLv: old_lv,
                Reason: hero_exp < next_exp ? "no_exp" : "no_gold",
              };
            } else {
              splitStackForSingleUse(conn, player_id, "Hero", hid, { avatar, emitTarget: false });
              if (!temp_unlimited_config.is_unlimited()) {
                hero_exp = Math.max(0, hero_exp - cost_hexp);
                gold = Math.max(0, gold - cost_gold);
              }
              const [new_hp, new_ap, new_def] = apk_story_fap_engine.compute_hero_base_stats(
                Number(h_row.hero_model_id), new_lv, Number(h_row.step), HERO_MODELS
              );

              runExec(
                conn,
                "UPDATE player_heroes SET lv = ?, hp = ?, ap = ?, def = ? WHERE id = ? AND player_id = ?",
                [new_lv, new_hp, new_ap, new_def, hid, player_id]
              );
              runExec(conn, "UPDATE players SET hero_exp = ?, gold = ? WHERE player_id = ?", [hero_exp, gold, player_id]);
              avatar.HeroEXP = hero_exp;
              avatar.Gold = gold;
            }
          }
        } else {
          const unlimitedStep = temp_unlimited_config.is_unlimited();
          const old_step = Number(h_row.step);
          const class_id = Number(hm.stepUpClassID || 10);
          const hstep_rows = apk_config_engine._load_items("HeroStepRelation.json") || {};
          const step_cfg = hstep_rows[String(class_id * 1000 + old_step)] || {};
          if (!unlimitedStep && !hstep_rows[String(class_id * 1000 + old_step)]) {
            return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Tướng đã đạt bậc đột phá tối đa") };
          }

          let cost_gold = 20000;
          const req_props_step = new Map();
          const req_equips_step = new Map();
          const req_treasures_step = new Map();
          const up_use = String(step_cfg.upUse || "");
          const req_hero_count = unlimitedStep ? 0 : Math.max(0, Number(step_cfg.useNum) || 0);

          if (up_use) {
            cost_gold = 0;
            for (const part of up_use.split("||")) {
              const segs = part.split(",").map((s) => s.trim());
              if (segs.length >= 3) {
                const rtype = Number(segs[0]);
                const rmid = Number(segs[1]);
                const amt = Math.max(0, Number(segs[2]));
                if (amt <= 0) continue;
                if (rtype === 1112) cost_gold += amt;
                else if (rtype === 1605 && rmid > 0) {
                  req_props_step.set(rmid, (req_props_step.get(rmid) || 0) + amt);
                } else if (!unlimitedStep && rtype >= 1301 && rtype <= 1304 && rmid > 0) {
                  req_equips_step.set(rmid, (req_equips_step.get(rmid) || 0) + amt);
                } else if (!unlimitedStep && (rtype === 1401 || rtype === 1402) && rmid > 0) {
                  req_treasures_step.set(rmid, (req_treasures_step.get(rmid) || 0) + amt);
                }
              }
            }
          } else {
            req_props_step.set(16050001, 100);
          }

          if (!unlimitedStep) {
            if (gold < cost_gold) {
              return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Không đủ Vàng để đột phá Tướng!") };
            }
            for (const [mid, reqAmt] of req_props_step.entries()) {
              const propRow = queryOne(
                conn,
                "SELECT COALESCE(SUM(num), 0) AS total_num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ?",
                [player_id, mid]
              );
              if (Number(propRow?.total_num || 0) < reqAmt) {
                return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Không đủ nguyên liệu để đột phá Tướng!") };
              }
            }
          }

          const rawMats = data.length > 1 && Array.isArray(data[1]) ? data[1].filter(Boolean).map(String) : [];
          let safeHeroMats = [];
          let safeEquipMats = [];
          let safeTreasureMats = [];
          if (!unlimitedStep) {
            if (Number(h_row.lv) < (Number(step_cfg.needLv) || 0)) {
              return { statusCode: 200, data: formatRpcResponse({}, null, -1, "Tướng chưa đủ cấp để đột phá") };
            }
            const matCounts = new Map();
            for (const id of rawMats) {
              matCounts.set(id, (matCounts.get(id) || 0) + 1);
            }
            let remHero = req_hero_count;
            const remEquips = new Map(req_equips_step);
            const remTreasures = new Map(req_treasures_step);
            const targetHmid = Number(h_row.hero_model_id);
            const { heroIds: eqHeroIds, equipIds: eqEquipIds, treasureIds: eqTreasureIds } = getEquippedSlotEntityIds(conn, player_id);
            if (matCounts.size > 0) {
              for (const [id, qty] of matCounts.entries()) {
                let matched = false;
                if (remHero > 0 && id !== hid && !eqHeroIds.has(id)) {
                  const row = queryOne(
                    conn,
                    "SELECT id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, stack_num FROM player_heroes WHERE id = ? AND player_id = ?",
                    [id, player_id]
                  );
                  if (
                    row &&
                    Number(row.hero_model_id) === targetHmid &&
                    qty <= normStackNum(row.stack_num, 1) &&
                    qty <= remHero &&
                    Number(row.lv ?? 1) <= 1 &&
                    Number(row.step || 0) === 0 &&
                    Number(row.lianti_lv || 0) === 0 &&
                    Number(row.warfare_color_lv || 0) === 0
                  ) {
                    remHero -= qty;
                    for (let k = 0; k < qty; k++) safeHeroMats.push(id);
                    matched = true;
                  }
                }
                if (!matched && remEquips.size > 0 && !eqEquipIds.has(id)) {
                  const row = queryOne(
                    conn,
                    "SELECT id, equip_model_id, lv, step, stack_num FROM player_equips WHERE id = ? AND player_id = ?",
                    [id, player_id]
                  );
                  if (row) {
                    const mid = Number(row.equip_model_id);
                    const need = remEquips.get(mid) || 0;
                    if (
                      need >= qty &&
                      qty <= normStackNum(row.stack_num, 1) &&
                      Number(row.lv || 0) === 0 &&
                      Number(row.step || 0) === 0
                    ) {
                      if (need === qty) remEquips.delete(mid);
                      else remEquips.set(mid, need - qty);
                      for (let k = 0; k < qty; k++) safeEquipMats.push(id);
                      matched = true;
                    }
                  }
                }
                if (!matched && remTreasures.size > 0 && !eqTreasureIds.has(id)) {
                  const row = queryOne(
                    conn,
                    "SELECT id, treasure_model_id, lv, step, exp, stack_num FROM player_treasures WHERE id = ? AND player_id = ?",
                    [id, player_id]
                  );
                  if (row) {
                    const mid = Number(row.treasure_model_id);
                    const need = remTreasures.get(mid) || 0;
                    if (
                      need >= qty &&
                      qty <= normStackNum(row.stack_num, 1) &&
                      Number(row.lv || 0) === 0 &&
                      Number(row.step || 0) === 0 &&
                      Number(row.exp || 0) === 0
                    ) {
                      if (need === qty) remTreasures.delete(mid);
                      else remTreasures.set(mid, need - qty);
                      for (let k = 0; k < qty; k++) safeTreasureMats.push(id);
                      matched = true;
                    }
                  }
                }
              }
            }
            if (remHero > 0 || remEquips.size > 0 || remTreasures.size > 0) {
              const fillMissing = (remaining, safeMats, equippedIds, sql, isEligible) => {
                const usedQty = new Map();
                for (const id of safeMats) {
                  usedQty.set(id, (usedQty.get(id) || 0) + 1);
                }
                for (const [mid, needed] of remaining) {
                  let need = needed;
                  for (const row of queryAll(conn, sql, [player_id, mid])) {
                    const id = String(row.id);
                    if (id === hid || equippedIds.has(id) || !isEligible(row)) continue;
                    const used = usedQty.get(id) || 0;
                    const qty = Math.min(need, normStackNum(row.stack_num, 1) - used);
                    if (qty <= 0) continue;
                    for (let k = 0; k < qty; k++) safeMats.push(id);
                    usedQty.set(id, used + qty);
                    need -= qty;
                    if (need === 0) break;
                  }
                  if (need === 0) remaining.delete(mid);
                  else remaining.set(mid, need);
                }
              };

              if (remHero > 0) {
                const remHeroes = new Map([[targetHmid, remHero]]);
                fillMissing(
                  remHeroes, safeHeroMats, eqHeroIds,
                  "SELECT id, lv, step, lianti_lv, warfare_color_lv, stack_num FROM player_heroes WHERE player_id = ? AND hero_model_id = ?",
                  (row) => Number(row.lv ?? 1) <= 1 &&
                    Number(row.step || 0) === 0 &&
                    Number(row.lianti_lv || 0) === 0 &&
                    Number(row.warfare_color_lv || 0) === 0
                );
                remHero = remHeroes.get(targetHmid) || 0;
              }
              if (remEquips.size > 0) {
                fillMissing(
                  remEquips, safeEquipMats, eqEquipIds,
                  "SELECT id, lv, step, stack_num FROM player_equips WHERE player_id = ? AND equip_model_id = ?",
                  (row) => Number(row.lv || 0) === 0 && Number(row.step || 0) === 0
                );
              }
              if (remTreasures.size > 0) {
                fillMissing(
                  remTreasures, safeTreasureMats, eqTreasureIds,
                  "SELECT id, lv, step, exp, stack_num FROM player_treasures WHERE player_id = ? AND treasure_model_id = ?",
                  (row) => Number(row.lv || 0) === 0 &&
                    Number(row.step || 0) === 0 &&
                    Number(row.exp || 0) === 0
                );
              }

              const missing = [];
              if (remHero > 0) missing.push(`thiếu ${remHero} thẻ tướng cùng tên`);
              for (const [mid, need] of remEquips) missing.push(`thiếu ${need} vật phẩm mã ${mid}`);
              for (const [mid, need] of remTreasures) missing.push(`thiếu ${need} vật phẩm mã ${mid}`);
              if (missing.length > 0) {
                return { statusCode: 200, data: formatRpcResponse({}, null, -1, `Không đủ nguyên liệu để đột phá Tướng: ${missing.join(", ")}`) };
              }
            }
          } else if (rawMats.length > 0) {
            const { heroIds: eqHeroIds, equipIds: eqEquipIds, treasureIds: eqTreasureIds } = getEquippedSlotEntityIds(conn, player_id);
            safeHeroMats = rawMats.filter((id) => id !== hid && !eqHeroIds.has(id));
            safeEquipMats = rawMats.filter((id) => !eqEquipIds.has(id));
            safeTreasureMats = rawMats.filter((id) => !eqTreasureIds.has(id));
          }
          if (safeHeroMats.length > 0) {
            consumeStackedEntityBatch(conn, player_id, "Hero", safeHeroMats, { avatar });
          }
          if (safeEquipMats.length > 0) {
            consumeStackedEntityBatch(conn, player_id, "Equip", safeEquipMats, { avatar });
          }
          if (safeTreasureMats.length > 0) {
            consumeStackedEntityBatch(conn, player_id, "Treasure", safeTreasureMats, { avatar });
          }

          splitStackForSingleUse(conn, player_id, "Hero", hid, {
            avatar,
            emitTarget: false,
            excludeIds: new Set(safeHeroMats),
          });

          if (unlimitedStep) {
            gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
          } else {
            gold = Math.max(0, gold - cost_gold);
          }
          runExec(conn, "UPDATE players SET gold = ? WHERE player_id = ?", [gold, player_id]);

          const new_step = old_step + 1;
          const [new_hp, new_ap, new_def] = apk_story_fap_engine.compute_hero_base_stats(
            Number(h_row.hero_model_id), Number(h_row.lv), new_step, HERO_MODELS
          );

          runExec(
            conn,
            "UPDATE player_heroes SET step = ?, hp = ?, ap = ?, def = ? WHERE id = ?",
            [new_step, new_hp, new_ap, new_def, hid]
          );

          // Protagonist breakthrough +1 upgrades model 12010001->12010009 / 12010004->12010010
          // so the ultimate skill switches from 1-target (1002165/1002168) to 3-target random (1002173/1002174).
          const is_proto =
            apk_story_fap_engine.ALL_PROTAGONIST_MODEL_IDS.has(Number(h_row.hero_model_id)) ||
            Number(hm.specialType || 0) === 255;
          if (is_proto && new_step >= 1) {
            const [protoChanged, targetProtoHmid] = apk_story_fap_engine.sync_protagonist_for_star_id(
              conn,
              player_id,
              Number(p_row?.star_id || 0),
              HERO_MODELS
            );
            if (protoChanged && targetProtoHmid > 0) {
              const curHead = Number(p_row?.head_image_id || 0);
              if (curHead <= 0 || apk_story_fap_engine.ALL_PROTAGONIST_MODEL_IDS.has(curHead)) {
                avatar.HeadImageId = targetProtoHmid;
              }
            }
          }

          if (unlimitedStep) {
            req_props_step.set(16050001, req_props_step.get(16050001) || 0);
            req_props_step.set(16050090, req_props_step.get(16050090) || 0);
          }
          const goods_av = {};
          for (const [mid, amt] of req_props_step.entries()) {
            if (unlimitedStep) {
              const curRow = queryOne(
                conn,
                "SELECT SUM(num) AS total_num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ?",
                [player_id, mid]
              );
              const curQty = Math.max(0, Number(curRow?.total_num || 0));
              const addDelta = Math.max(0, temp_unlimited_config.UNLIMITED_ITEM_FLOOR - curQty);
              goods_av[mid] = upsertPlayerGoods(conn, player_id, "props", mid, addDelta);
            } else {
              goods_av[mid] = upsertPlayerGoods(conn, player_id, "props", mid, -amt);
            }
          }
          if (unlimitedStep) {
            const refilledTreasures = temp_unlimited_config.replenish_breakthrough_fodder_treasures(conn, player_id);
            for (const rt of refilledTreasures) {
              mergeAvatarEntity(avatar, "TreasureInfo", rt, "Id");
            }
          }
          avatar.Gold = gold;
          if (Object.keys(goods_av).length > 0) {
            avatar.GoodsInfo = goods_av;
          }
        }

        if (lvUpBlockedResp) {
          if (typeof conn.commit === "function") conn.commit();
          rpcResponseObj = formatRpcResponse(lvUpBlockedResp);
        } else {
          const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
            onlyChanged: true,
            targetHeroId: hid,
          });
          avatar.SlotInfo = slots;
          avatar.FAP = total_fap;

          const updated_h = queryOne(conn, "SELECT * FROM player_heroes WHERE id = ?", [hid]);
          if (typeof conn.commit === "function") conn.commit();

          if (!updated_h) {
            rpcResponseObj = formatRpcResponse({}, avatar);
          } else {
            const ret_hero = buildRichHeroPayload(conn, player_id, updated_h);
            mergeAvatarEntity(avatar, "HeroInfo", ret_hero, "Id");
            rpcResponseObj = formatRpcResponse(ret_hero, avatar);
          }
        }
      }
    } else if (["hero.herolvupmax", "hero.herostepupmax"].includes(key)) {
      const hid = data.length > 0 ? String(data[0]) : "";
      const p_row = queryOne(conn, "SELECT lv, gold, hero_exp, star_id, head_image_id FROM players WHERE player_id = ?", [player_id]);
      const player_lv = p_row ? Number(p_row.lv) : 1;
      let gold = p_row ? Number(p_row.gold) : 0;
      let hero_exp = p_row ? Number(p_row.hero_exp) : 0;

      const h_row = queryOne(
        conn,
        "SELECT * FROM player_heroes WHERE id = ? AND player_id = ?",
        [hid, player_id]
      );

      if (!h_row) {
        if (typeof conn.commit === "function") conn.commit();
        rpcResponseObj = formatRpcResponse({});
      } else {
        const hm = HERO_MODELS[Number(h_row.hero_model_id)] || {};
        const avatar = {};
        const buildRetHero = (row) => buildRichHeroPayload(conn, player_id, row);

        if (key === "hero.herolvupmax") {
          const MAX_HERO_LV = 999999;
          const old_lv = Math.max(1, Number(h_row.lv) || 1);
          const cap_lv = Math.max(1, Math.min(MAX_HERO_LV, Math.max(1, player_lv)));
          const val_lv = Number(hm.valueLv || 3);
          const hero_cfg = apk_config_engine._load_items("HeroConfig.json");
          const gold_r = Array.isArray(hero_cfg) && hero_cfg.length > 0
            ? Math.max(0, Number(hero_cfg[0].LVUpUseGoldR ?? 10000))
            : 10000;

          if (old_lv >= cap_lv) {
            if (typeof conn.commit === "function") conn.commit();
            rpcResponseObj = formatRpcResponse({
              ...buildRetHero(h_row),
              LevelsGained: 0,
              OldLv: old_lv,
              Reason: old_lv >= MAX_HERO_LV ? "max" : "player_lv",
            });
          } else {
            const old_exp = apk_config_engine.get_hero_exp_total(val_lv, old_lv);
            let new_lv = old_lv;
            let cost_hexp = 0;
            let cost_gold = 0;

            if (temp_unlimited_config.is_unlimited()) {
              new_lv = cap_lv;
              hero_exp = Math.max(hero_exp, temp_unlimited_config.UNLIMITED_CURRENCY);
              gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
            } else {
              // O(log N) binary search over monotonic [old_lv, cap_lv]
              let lo = old_lv;
              let hi = cap_lv;
              while (lo < hi) {
                const mid = Math.floor((lo + hi + 1) / 2);
                const d_exp = Math.max(0, apk_config_engine.get_hero_exp_total(val_lv, mid) - old_exp);
                const d_gold = Math.round((d_exp * gold_r) / 10000);
                if (d_exp <= hero_exp && d_gold <= gold) {
                  lo = mid;
                } else {
                  hi = mid - 1;
                }
              }
              new_lv = lo;
              cost_hexp = Math.max(0, apk_config_engine.get_hero_exp_total(val_lv, new_lv) - old_exp);
              cost_gold = Math.round((cost_hexp * gold_r) / 10000);
            }

            if (new_lv <= old_lv) {
              const next_exp = Math.max(0, apk_config_engine.get_hero_exp_total(val_lv, old_lv + 1) - old_exp);
              const reason = hero_exp < next_exp ? "no_exp" : "no_gold";
              if (typeof conn.commit === "function") conn.commit();
              rpcResponseObj = formatRpcResponse({
                ...buildRetHero(h_row),
                LevelsGained: 0,
                OldLv: old_lv,
                Reason: reason,
              });
            } else {
              splitStackForSingleUse(conn, player_id, "Hero", hid, { avatar, emitTarget: false });
              if (!temp_unlimited_config.is_unlimited()) {
                hero_exp = Math.max(0, hero_exp - cost_hexp);
                gold = Math.max(0, gold - cost_gold);
              }
              const [new_hp, new_ap, new_def] = apk_story_fap_engine.compute_hero_base_stats(
                Number(h_row.hero_model_id), new_lv, Number(h_row.step), HERO_MODELS
              );
              runExec(
                conn,
                "UPDATE player_heroes SET lv = ?, hp = ?, ap = ?, def = ? WHERE id = ? AND player_id = ?",
                [new_lv, new_hp, new_ap, new_def, hid, player_id]
              );
              runExec(conn, "UPDATE players SET hero_exp = ?, gold = ? WHERE player_id = ?", [hero_exp, gold, player_id]);
              avatar.HeroEXP = hero_exp;
              avatar.Gold = gold;

              const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
                onlyChanged: true,
                targetHeroId: hid,
              });
              avatar.SlotInfo = slots;
              avatar.FAP = total_fap;

              const updated_h = queryOne(conn, "SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [hid, player_id]);
              const retHero = updated_h ? buildRetHero(updated_h) : buildRetHero(h_row);
              mergeAvatarEntity(avatar, "HeroInfo", retHero, "Id");
              if (typeof conn.commit === "function") conn.commit();
              rpcResponseObj = formatRpcResponse(
                {
                  ...retHero,
                  LevelsGained: new_lv - old_lv,
                  OldLv: old_lv,
                },
                avatar
              );
            }
          }
        } else {
          // hero.herostepupmax: breakthrough as many consecutive steps as lv, gold, props, equips, treasures & clean dup heroes allow
          const old_step = Number(h_row.step || 0);
          const hero_lv = Number(h_row.lv || 1);
          const hero_mid = Number(h_row.hero_model_id);
          const class_id = Number(hm.stepUpClassID || 10);
          const hstep_rows = apk_config_engine._load_items("HeroStepRelation.json") || {};

          // Collect protected IDs from player_slots & mate_slots
          const protected_heroes = new Set([hid]);
          const protected_equips = new Set();
          const protected_treasures = new Set();
          for (const srow of queryAll(
            conn,
            "SELECT hero_id, weapon_id, helmet_id, clothes_id, necklace_id, book_id, horse_id FROM player_slots WHERE player_id = ?",
            [player_id]
          )) {
            if (srow?.hero_id) protected_heroes.add(String(srow.hero_id));
            for (const c of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
              if (srow?.[c]) protected_equips.add(String(srow[c]));
            }
            for (const c of ["book_id", "horse_id"]) {
              if (srow?.[c]) protected_treasures.add(String(srow[c]));
            }
          }
          const mate_row = queryOne(
            conn,
            "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'mate_slots'",
            [player_id]
          );
          if (mate_row?.data_json) {
            try {
              const mate_obj = JSON.parse(mate_row.data_json);
              for (const mv of Object.values(mate_obj || {})) {
                const mhid = mv?.HeroId ?? mv?.hero_id;
                if (mhid) protected_heroes.add(String(mhid));
              }
            } catch {}
          }

          // Load props counts
          const prop_counts = new Map();
          for (const gr of queryAll(
            conn,
            "SELECT goods_model_id, SUM(num) AS total_num FROM player_goods WHERE player_id = ? AND category = 'props' GROUP BY goods_model_id",
            [player_id]
          )) {
            prop_counts.set(Number(gr.goods_model_id), Math.max(0, Number(gr.total_num || 0)));
          }

          // Clean duplicate hero cards (stack-aware pool)
          const clean_dup_heroes = [];
          let total_dup_heroes_avail = 0;
          for (const hr of queryAll(
            conn,
            "SELECT * FROM player_heroes WHERE player_id = ? AND hero_model_id = ? AND id != ?",
            [player_id, hero_mid, hid]
          )) {
            const rid = String(hr.id);
            if (protected_heroes.has(rid)) continue;
            if (
              Number(hr.lv || 1) <= 1 &&
              Number(hr.step || 0) === 0 &&
              Number(hr.lianti_lv || 0) === 0 &&
              Number(hr.warfare_color_lv || 0) === 0
            ) {
              const cnt = normStackNum(hr.stack_num, 1);
              clean_dup_heroes.push({ id: rid, rem: cnt });
              total_dup_heroes_avail += cnt;
            }
          }

          // Clean unequipped equips & treasures grouped by model_id (stack-aware pools)
          const clean_equips_by_mid = new Map();
          const equip_avail_by_mid = new Map();
          for (const erow of queryAll(
            conn,
            "SELECT id, equip_model_id, lv, step, stack_num FROM player_equips WHERE player_id = ? AND lv = 0 AND step = 0",
            [player_id]
          )) {
            const eid = String(erow.id);
            if (protected_equips.has(eid)) continue;
            const mid = Number(erow.equip_model_id);
            const cnt = normStackNum(erow.stack_num, 1);
            if (!clean_equips_by_mid.has(mid)) clean_equips_by_mid.set(mid, []);
            clean_equips_by_mid.get(mid).push({ id: eid, rem: cnt });
            equip_avail_by_mid.set(mid, (equip_avail_by_mid.get(mid) || 0) + cnt);
          }

          const clean_treasures_by_mid = new Map();
          const treasure_avail_by_mid = new Map();
          for (const trow of queryAll(
            conn,
            "SELECT id, treasure_model_id, lv, step, exp, stack_num FROM player_treasures WHERE player_id = ? AND lv = 0 AND step = 0 AND exp = 0",
            [player_id]
          )) {
            const tid = String(trow.id);
            if (protected_treasures.has(tid)) continue;
            const mid = Number(trow.treasure_model_id);
            const cnt = normStackNum(trow.stack_num, 1);
            if (!clean_treasures_by_mid.has(mid)) clean_treasures_by_mid.set(mid, []);
            clean_treasures_by_mid.get(mid).push({ id: tid, rem: cnt });
            treasure_avail_by_mid.set(mid, (treasure_avail_by_mid.get(mid) || 0) + cnt);
          }

          let cur_step = old_step;
          let dup_cursor = 0;
          const equip_cursors = new Map();
          const treasure_cursors = new Map();
          const consumed_hero_qty = new Map();
          const consumed_equip_qty = new Map();
          const consumed_treasure_qty = new Map();
          const spent_props = new Map();
          let steps_done = 0;
          let stop_reason = "max";
          let need_lv = 0;

          const allocFromPool = (pool, cursorObj, qtyNeeded, outMap) => {
            let need = qtyNeeded;
            while (need > 0 && cursorObj.idx < pool.length) {
              const slot = pool[cursorObj.idx];
              if (slot.rem <= 0) {
                cursorObj.idx += 1;
                continue;
              }
              const take = Math.min(slot.rem, need);
              slot.rem -= take;
              need -= take;
              outMap.set(slot.id, (outMap.get(slot.id) || 0) + take);
              if (slot.rem <= 0) cursorObj.idx += 1;
            }
          };

          while (hstep_rows[String(class_id * 1000 + (cur_step + 1))]) {
            const step_cfg = hstep_rows[String(class_id * 1000 + cur_step)];
            if (!step_cfg) {
              stop_reason = "max";
              break;
            }
            const req_lv = Math.max(0, Number(step_cfg.needLv ?? step_cfg.needLV ?? 0));
            if (hero_lv < req_lv) {
              stop_reason = "need_lv";
              need_lv = req_lv;
              break;
            }

            let step_gold = 0;
            const req_props = new Map();
            const req_equips = new Map();
            const req_treasures = new Map();
            const req_dups = Math.max(0, Number(step_cfg.useNum || 0));

            const up_use = String(step_cfg.upUse || "");
            for (const part of up_use.split("||")) {
              const segs = part.split(",").map((s) => s.trim());
              if (segs.length < 3) continue;
              const rtype = Number(segs[0]);
              const rmid = Number(segs[1]);
              const amt = Math.max(0, Number(segs[2]));
              if (amt <= 0) continue;
              if (rtype === 1112) {
                step_gold += amt;
              } else if (rtype === 1301 || rtype === 1302 || rtype === 1303 || rtype === 1304) {
                req_equips.set(rmid, (req_equips.get(rmid) || 0) + amt);
              } else if (rtype === 1401 || rtype === 1402) {
                req_treasures.set(rmid, (req_treasures.get(rmid) || 0) + amt);
              } else if (rmid > 0) {
                req_props.set(rmid, (req_props.get(rmid) || 0) + amt);
              }
            }

            const unlimitedStepMax = temp_unlimited_config.is_unlimited();
            // Validate full step atomically BEFORE consuming anything
            if (gold < step_gold && !unlimitedStepMax) {
              stop_reason = "no_gold";
              break;
            }
            let ok_mats = true;
            if (total_dup_heroes_avail < req_dups) ok_mats = false;
            if (ok_mats && !unlimitedStepMax) {
              for (const [mid, amt] of req_props.entries()) {
                if ((prop_counts.get(mid) || 0) < amt) { ok_mats = false; break; }
              }
            }
            if (ok_mats && !unlimitedStepMax) {
              for (const [mid, amt] of req_equips.entries()) {
                if ((equip_avail_by_mid.get(mid) || 0) < amt) { ok_mats = false; break; }
              }
            }
            if (ok_mats && !unlimitedStepMax) {
              for (const [mid, amt] of req_treasures.entries()) {
                if ((treasure_avail_by_mid.get(mid) || 0) < amt) { ok_mats = false; break; }
              }
            }
            if (!ok_mats) {
              stop_reason = "no_material";
              break;
            }

            // Commit step in memory
            if (!unlimitedStepMax) {
              gold = Math.max(0, gold - step_gold);
              for (const [mid, amt] of req_props.entries()) {
                prop_counts.set(mid, Math.max(0, (prop_counts.get(mid) || 0) - amt));
              }
            }
            for (const [mid, amt] of req_props.entries()) {
              spent_props.set(mid, (spent_props.get(mid) || 0) + amt);
            }
            if (req_dups > 0) {
              const dc = { idx: dup_cursor };
              allocFromPool(clean_dup_heroes, dc, req_dups, consumed_hero_qty);
              dup_cursor = dc.idx;
              total_dup_heroes_avail -= req_dups;
            }
            if (!unlimitedStepMax) {
              for (const [mid, amt] of req_equips.entries()) {
                const pool = clean_equips_by_mid.get(mid) || [];
                const ec = { idx: equip_cursors.get(mid) || 0 };
                allocFromPool(pool, ec, amt, consumed_equip_qty);
                equip_cursors.set(mid, ec.idx);
                equip_avail_by_mid.set(mid, Math.max(0, (equip_avail_by_mid.get(mid) || 0) - amt));
              }
              for (const [mid, amt] of req_treasures.entries()) {
                const pool = clean_treasures_by_mid.get(mid) || [];
                const tc = { idx: treasure_cursors.get(mid) || 0 };
                allocFromPool(pool, tc, amt, consumed_treasure_qty);
                treasure_cursors.set(mid, tc.idx);
                treasure_avail_by_mid.set(mid, Math.max(0, (treasure_avail_by_mid.get(mid) || 0) - amt));
              }
            }
            cur_step += 1;
            steps_done += 1;
          }

          if (steps_done <= 0) {
            if (typeof conn.commit === "function") conn.commit();
            rpcResponseObj = formatRpcResponse({
              ...buildRetHero(h_row),
              StepsDone: 0,
              OldStep: old_step,
              Reason: stop_reason,
              NeedLv: need_lv,
              ConsumedHeroIds: [],
              ConsumedEquipIds: [],
              ConsumedTreasureIds: [],
            });
          } else {
            const hBatch = consumeStackedEntityBatch(conn, player_id, "Hero", consumed_hero_qty, { avatar });
            const eBatch = consumeStackedEntityBatch(conn, player_id, "Equip", consumed_equip_qty, { avatar });
            const tBatch = consumeStackedEntityBatch(conn, player_id, "Treasure", consumed_treasure_qty, { avatar });
            splitStackForSingleUse(conn, player_id, "Hero", hid, { avatar, emitTarget: false });

            const unlimitedCommit = temp_unlimited_config.is_unlimited();
            if (unlimitedCommit) {
              gold = Math.max(gold, temp_unlimited_config.UNLIMITED_CURRENCY);
              spent_props.set(16050001, spent_props.get(16050001) || 0);
              spent_props.set(16050090, spent_props.get(16050090) || 0);
            }
            runExec(conn, "UPDATE players SET gold = ? WHERE player_id = ?", [gold, player_id]);

            const goods_avatar = {};
            for (const [mid, amt] of spent_props.entries()) {
              if (unlimitedCommit) {
                const curQty = Math.max(0, Number(prop_counts.get(mid) || 0));
                const addDelta = Math.max(0, temp_unlimited_config.UNLIMITED_ITEM_FLOOR - curQty);
                goods_avatar[mid] = upsertPlayerGoods(conn, player_id, "props", mid, addDelta);
              } else {
                goods_avatar[mid] = upsertPlayerGoods(conn, player_id, "props", mid, -amt);
              }
            }
            if (unlimitedCommit) {
              const refilledTreasures = temp_unlimited_config.replenish_breakthrough_fodder_treasures(conn, player_id);
              for (const rt of refilledTreasures) {
                mergeAvatarEntity(avatar, "TreasureInfo", rt, "Id");
              }
            }
            if (Object.keys(goods_avatar).length > 0) {
              avatar.GoodsInfo = goods_avatar;
            }
            avatar.Gold = gold;

            const [new_hp, new_ap, new_def] = apk_story_fap_engine.compute_hero_base_stats(
              hero_mid, hero_lv, cur_step, HERO_MODELS
            );
            runExec(
              conn,
              "UPDATE player_heroes SET step = ?, hp = ?, ap = ?, def = ? WHERE id = ? AND player_id = ?",
              [cur_step, new_hp, new_ap, new_def, hid, player_id]
            );

            const is_proto =
              apk_story_fap_engine.ALL_PROTAGONIST_MODEL_IDS.has(hero_mid) ||
              Number(hm.specialType || 0) === 255;
            if (is_proto && cur_step >= 1) {
              const [protoChanged, targetProtoHmid] = apk_story_fap_engine.sync_protagonist_for_star_id(
                conn,
                player_id,
                Number(p_row?.star_id || 0),
                HERO_MODELS
              );
              if (protoChanged && targetProtoHmid > 0) {
                const curHead = Number(p_row?.head_image_id || 0);
                if (curHead <= 0 || apk_story_fap_engine.ALL_PROTAGONIST_MODEL_IDS.has(curHead)) {
                  avatar.HeadImageId = targetProtoHmid;
                }
              }
            }

            const [slots, total_fap] = recalcPlayerSlots(conn, player_id, {
              onlyChanged: true,
              targetHeroId: hid,
            });
            avatar.SlotInfo = slots;
            avatar.FAP = total_fap;

            const updated_h = queryOne(conn, "SELECT * FROM player_heroes WHERE id = ? AND player_id = ?", [hid, player_id]);
            const retHero = updated_h ? buildRetHero(updated_h) : buildRetHero(h_row);
            mergeAvatarEntity(avatar, "HeroInfo", retHero, "Id");
            if (typeof conn.commit === "function") conn.commit();
            rpcResponseObj = formatRpcResponse(
              {
                ...retHero,
                StepsDone: steps_done,
                OldStep: old_step,
                ConsumedHeroIds: hBatch.depletedIds,
                ConsumedEquipIds: eBatch.depletedIds,
                ConsumedTreasureIds: tBatch.depletedIds,
              },
              avatar
            );
          }
        }
      }
    } else if (["explore.getinfo", "explore.explore", "explore.onekeyexplore", "explore.buyexplorenum"].includes(key)) {
      const st_row = queryOne(
        conn,
        "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'explore'",
        [player_id]
      );

      let exp_state = {};
      if (st_row && st_row.data_json) {
        try {
          exp_state = JSON.parse(st_row.data_json);
        } catch (e) {
          exp_state = {};
        }
      }

      const default_exp = {
        RemainNum: 10,
        MaxNum: 10,
        ResetNum: 0,
        MaxResetNum: 5,
        DailyNum: 0,
        DrawnNums: "",
        RecoverTime: 0,
        DropTextId: 1,
        RewardModelId: 1,
      };

      for (const [k, v] of Object.entries(default_exp)) {
        if (!(k in exp_state)) exp_state[k] = v;
      }

      const now_ts = nowTs();
      const today = Math.floor((now_ts + 7 * 3600) / 86400);
      if (exp_state.LastDay !== today) {
        exp_state.DailyNum = 0;
        exp_state.DrawnNums = "";
        exp_state.ResetNum = 0;
        exp_state.LastDay = today;
      }

      const raw_drawn = exp_state.DrawnNums;
      if (Array.isArray(raw_drawn)) {
        exp_state.DrawnNums = raw_drawn
          .map((x) => String(x ?? "").trim())
          .filter(Boolean)
          .join(",");
      } else {
        exp_state.DrawnNums = String(raw_drawn || "");
      }

      let max_num = 10;
      if (temp_unlimited_config.is_unlimited()) {
        max_num = 999;
        exp_state.MaxNum = 999;
      } else {
        const star_row = queryOne(
          conn,
          "SELECT star_id, vip FROM players WHERE player_id = ?",
          [player_id]
        );
        const star_id_cur = star_row ? Number(star_row.star_id || 0) : 0;
        max_num = 25 + apk_story_fap_engine.get_attrtree_xunyu_bonus(star_id_cur);
        exp_state.MaxNum = max_num;

        // Cập nhật lượt mua tối đa trong ngày theo cấp VIP (0..20, tối thiểu 5)
        const vip_lv = Math.max(0, Math.min(20, Math.floor(Number(star_row ? star_row.vip : 0) || 0)));
        const vip_models = apk_config_engine._load_items("VipModel.json") || {};
        const vip_row = vip_models[String(vip_lv)];
        const vip_max_reset = vip_row && vip_row.exploreMaxNum != null ? Number(vip_row.exploreMaxNum) : 5;
        exp_state.MaxResetNum = Math.max(5, Number.isFinite(vip_max_reset) ? vip_max_reset : 5);
      }

      let remain_num = Math.max(0, Number(exp_state.RemainNum ?? max_num));
      if (remain_num < max_num) {
        const prevRecover = Number(exp_state.RecoverTime || 0);
        if (prevRecover > 0 && prevRecover <= now_ts) {
          const gained = 1 + Math.floor((now_ts - prevRecover) / 900);
          remain_num = Math.min(max_num, remain_num + gained);
          exp_state.RemainNum = remain_num;
          exp_state.RecoverTime = remain_num < max_num ? prevRecover + gained * 900 : 0;
        } else if (prevRecover <= 0) {
          exp_state.RecoverTime = now_ts + 900;
        }
      } else {
        exp_state.RecoverTime = 0;
      }

      let avatar = {};
      let rewards = [];
      let exploreCount = 0; // Số lượt explore thực tế đã chạy

      if (temp_unlimited_config.is_unlimited()) {
        exp_state.RemainNum = Math.max(999, Number(exp_state.RemainNum || 999));
        exp_state.MaxNum = 999;
        exp_state.MaxResetNum = 999;
        exp_state.RecoverTime = 0;
        remain_num = exp_state.RemainNum;
        max_num = 999;
      }

      if (["explore.explore", "explore.onekeyexplore"].includes(key)) {
        if (remain_num <= 0) {
          if (typeof conn.commit === "function") conn.commit();
          return {
            statusCode: 200,
            data: formatRpcResponse(
              {
                RecoverTime: Number(exp_state.RecoverTime),
                ResetNum: exp_state.ResetNum,
                MaxResetNum: exp_state.MaxResetNum,
                RemainNum: 0,
                MaxNum: max_num,
                DailyNum: exp_state.DailyNum,
                DrawnNums: exp_state.DrawnNums,
                DropTextId: exp_state.DropTextId,
                RewardModelId: exp_state.RewardModelId,
              },
              null,
              -1,
              "Đã hết lượt Tầm Ngọc"
            ),
          };
        }

        let runs = key === "explore.explore"
          ? 1
          : (temp_unlimited_config.is_unlimited() ? Math.min(10, remain_num) : remain_num);
        runs = Math.min(runs, remain_num);
        exploreCount = runs;
        exp_state.RemainNum = Math.max(0, remain_num - runs);
        exp_state.DailyNum = Number(exp_state.DailyNum || 0) + runs;
        exp_state.TotalExplore = Number(exp_state.TotalExplore || 0) + runs;

        const ps = queryOne(
          conn,
          "SELECT lv, gold, hero_exp, xy_cur_count FROM players WHERE player_id = ?",
          [player_id]
        );
        const p_lv = ps ? Number(ps.lv) : 9;
        const gold = ps ? Number(ps.gold) : 0;
        const hero_exp = ps ? Number(ps.hero_exp) : 0;
        const xy_cur_count = ps ? Number(ps.xy_cur_count) : 0;

        const [exp_reward, exp_rmid, exp_dtid, raw_g_gain, hexp_gain, raw_exp_gain] = apk_config_engine.roll_explore_rewards(p_lv, runs);
        const mc_bonus = get_month_card_bonus(conn, player_id);
        const g_gain = Math.trunc(raw_g_gain * mc_bonus.gold);
        const exp_gain = Math.trunc(raw_exp_gain * mc_bonus.exp);
        if (Array.isArray(exp_reward?.PlayerAttr)) {
          for (const item of exp_reward.PlayerAttr) {
            const sub = Number(item.ResourceTypeSub || 0);
            if (sub === 1112) item.Num = g_gain;
            else if (sub === 1101) item.Num = exp_gain;
          }
        }

        const new_gold = addSafeCurrency(gold, g_gain);
        const new_hexp = addSafeCurrency(hero_exp, hexp_gain);
        const new_xy = xy_cur_count + runs;

        runExec(
          conn,
          "UPDATE players SET gold = ?, hero_exp = ?, xy_cur_count = ? WHERE player_id = ?",
          [new_gold, new_hexp, new_xy, player_id]
        );

        avatar = checkLevelUp(conn, player_id, exp_gain) || {};
        avatar.Gold = new_gold;
        avatar.HeroEXP = new_hexp;
        avatar.XYCurCount = new_xy;

        exp_state.DropTextId = exp_dtid;
        exp_state.RewardModelId = exp_rmid;
        rewards = [exp_reward];

        const bonus_goods = exp_reward.Goods || [];
        const bonus_diamond = (exp_reward.PlayerAttr || []).reduce(
          (sum, item) =>
            Number(item.ResourceTypeSub || 0) === 1111
              ? sum + Number(item.Num || item.Count || 0)
              : sum,
          0
        );

        if (bonus_goods.length > 0 || bonus_diamond > 0) {
          const bonus_group = {};
          if (bonus_goods.length > 0) bonus_group.Goods = bonus_goods;
          if (bonus_diamond > 0) {
            bonus_group.PlayerAttr = [{ ResourceTypeSub: 1111, Num: bonus_diamond }];
          }

          const bonus_avatar = grant_reward_list(
            conn, player_id, [bonus_group], {
              upsert_player_goods: upsertPlayerGoods,
              check_level_up: checkLevelUp,
              make_hero_row: makeHeroRowAndDict,
            }
          );
          if (bonus_avatar) mergeAvatarDiff(avatar, bonus_avatar);
        }

        if (exp_state.RemainNum < max_num) {
          if (Number(exp_state.RecoverTime || 0) <= now_ts) {
            exp_state.RecoverTime = now_ts + 900;
          }
        } else {
          exp_state.RecoverTime = 0;
        }
      } else if (key === "explore.buyexplorenum") {
        // Kiểm tra giới hạn lượt mua Tầm Ngọc trong ngày
        if (
          !temp_unlimited_config.is_unlimited() &&
          Number(exp_state.ResetNum || 0) >= Number(exp_state.MaxResetNum)
        ) {
          return {
            statusCode: 200,
            data: formatRpcResponse({}, null, -1, "Hôm nay đã hết lượt mua Tầm Ngọc"),
          };
        }

        const [cost_diamond_raw, add_num_raw] = apk_full_parity_engine.get_explore_buy_cost(
          Number(exp_state.ResetNum || 0)
        );
        const cost_diamond = Math.max(0, Number(cost_diamond_raw));
        const add_num = Math.max(0, Number(add_num_raw)) || 10;

        const balance = queryOne(
          conn,
          "SELECT diamond FROM players WHERE player_id = ?",
          [player_id]
        );
        const diamond = balance ? Number(balance.diamond) : 0;

        if (diamond < cost_diamond) {
          return {
            statusCode: 200,
            data: formatRpcResponse({}, null, -1, "Không đủ Kim Cương"),
          };
        }

        const new_diamond = diamond - cost_diamond;
        runExec(
          conn,
          "UPDATE players SET diamond = ? WHERE player_id = ?",
          [new_diamond, player_id]
        );
        avatar.Diamond = new_diamond;

        exp_state.ResetNum = Number(exp_state.ResetNum || 0) + 1;
        exp_state.RemainNum = remain_num + add_num;
        if (exp_state.RemainNum >= max_num) {
          exp_state.RecoverTime = 0;
        } else if (Number(exp_state.RecoverTime || 0) <= now_ts) {
          exp_state.RecoverTime = now_ts + 900;
        }
      }

      if (temp_unlimited_config.is_unlimited()) {
        exp_state.RemainNum = 999;
        exp_state.RecoverTime = 0;
      }

      runExec(
        conn,
        `INSERT INTO player_feature_state (player_id, feature, data_json)
         VALUES (?, 'explore', ?)
         ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
        [player_id, JSON.stringify(exp_state)]
      );

      if (typeof conn.commit === "function") conn.commit();

      const val = {
        RecoverTime: Number(exp_state.RecoverTime || 0),
        ResetNum: exp_state.ResetNum,
        MaxResetNum: exp_state.MaxResetNum,
        RemainNum: exp_state.RemainNum,
        MaxNum: exp_state.MaxNum,
        DailyNum: exp_state.DailyNum,
        DrawnNums: exp_state.DrawnNums,
        DropTextId: exp_state.DropTextId,
        RewardModelId: exp_state.RewardModelId,
      };
      if (exploreCount > 0) {
        val.ExploreCount = exploreCount;
      }
      if (rewards.length > 0) {
        val.BaseGetGameResourceList = rewards;
      }

      rpcResponseObj = formatRpcResponse(val, avatar);
    } else if (key === "player.getinfo") {
      const pinfo = player_id ? overlayPersistedPlayerExtras(conn, player_id, getPlayerFullInit(conn, player_id, { sessionId: session_id }).PlayerInfo || {}) : {};
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(pinfo);
    } else if (key === "notice.getnoticelist") {
      const sid = player_id ? mp.getPlayerServerId(conn, player_id) : Math.max(1, safeInt(req.ServerId ?? req.ServerID, 1));
      if (typeof conn.commit === "function") conn.commit();
      rpcResponseObj = formatRpcResponse(mp.getServerNotices(conn, sid));
    } else {
      const p_name_row = player_id
        ? queryOne(conn, "SELECT player_name FROM players WHERE player_id = ?", [player_id])
        : null;
      const player_name = p_name_row ? p_name_row.player_name : "";

      const rpc_ctx = {
        get_player_full_init: getPlayerFullInit,
        player_name: player_name,
        upsert_player_goods: upsertPlayerGoods,
        check_level_up: checkLevelUp,
        make_hero_row: makeHeroRowAndDict,
        recalc_player_slots: recalcPlayerSlots,
        build_slot_info: buildSlotInfo,
        compute_equip_artifact_info: computeEquipArtifactInfo,
        compute_red_dot_info: computeRedDotInfo,
        HERO_MODELS: HERO_MODELS,
        EQUIP_MODELS: EQUIP_MODELS,
      };

      // Gọi hàm hồi đã import trước khi chuyển yêu cầu đến các handler RPC.
      if (player_id) applyVitStaRegen(conn, player_id, Math.floor(Date.now() / 1000));
      const req_list = Array.isArray(data) ? data : (data === null || data === undefined ? [] : [data]);
      const domain_handlers = [
        handle_battle_pass_rpc, // Ưu tiên xử lý RPC Chiến Lệnh
        handle_comeback_rpc,
        handle_guild_week_rpc,
        handle_world_boss_rpc,
        handle_favorite_rpc,
        handle_skin_spin_rpc,
        handle_invite_rpc,
        handle_guild_pvp_team_rpc,
        handle_v600_features_rpc,
        handle_economy_rpc,
        handle_gifts_rpc,
        handle_social_rpc,
        handle_progression_rpc,
        handle_pve_dungeons_rpc,
        handle_events_activities_rpc,
      ];

      let handled = false;
      for (const handler of domain_handlers) {
        const res = handler(conn, player_id, key, req_list, rpc_ctx);
        if (res !== null && res !== undefined) {
          const [status, val, av, msg] = res;
          if (typeof conn.commit === "function") conn.commit();
          rpcResponseObj = formatRpcResponse(val, av, status, msg);
          handled = true;
          break;
        }
      }

      if (!handled) {
        console.warn(`[RPC UNHANDLED] ${key} (pid=${player_id || "anon"})`);
        rpcResponseObj = isBenignUnhandledProbeRpc(key)
          ? formatRpcResponse({})
          : formatRpcResponse({}, null, -1, `Tính năng chưa được hỗ trợ (${key})`);
      }
    }

    if (player_id && rpcResponseObj && safeInt(rpcResponseObj.Status, 0) === 0) {
      try {
        let diamondAfter = diamondBefore;
        const dRowPost = queryOne(conn, "SELECT diamond FROM players WHERE player_id = ?", [player_id]);
        if (dRowPost) diamondAfter = safeInt(dRowPost.diamond, diamondBefore);
        const recordedSpent = typeof conn === "object" && conn !== null ? safeInt(conn.__dailyDiamondSpent, 0) : 0;
        const diamondSpent = Math.max(0, diamondBefore - diamondAfter, recordedSpent);
        const countedSpent = NON_CONSUMPTION_DIAMOND_RPCS.has(key) ? 0 : diamondSpent;
        try {
          if (record_profile_fight(conn, player_id, key, rpcResponseObj.Value) && typeof conn.commit === "function") conn.commit();
        } catch (profileErr) {
          console.warn("[server_core.js] fight history warning:", profileErr?.message || profileErr);
        }
        const gwRes = onGuildWeekRpc(conn, player_id, key, rpcResponseObj.Value);
        if (gwRes.added > 0 && typeof conn.commit === "function") conn.commit();
        if (gwRes.added > 0 && guildWeekRedDot(conn, player_id) === 1) {
          if (!rpcResponseObj.Avatar || typeof rpcResponseObj.Avatar !== "object") rpcResponseObj.Avatar = {};
          rpcResponseObj.Avatar.RedDotInfo = { ...(rpcResponseObj.Avatar.RedDotInfo || {}), "12003": 1 };
        }
        const dailyTrack = record_daily_task_progress(
          conn,
          player_id,
          key,
          data,
          rpcResponseObj.Value,
          countedSpent
        );
        // KC chỉ bị giữ tạm rồi hoàn/chuyển lại (đấu giá, lì xì, cược Bang Chiến) không tính là tiêu KC (chống cày sự kiện tiêu & nhiệm vụ ngày)
        if (countedSpent > 0) {
          record_timed_diamond_spend(conn, player_id, countedSpent, nowTs());
        }
        if (dailyTrack?.updated && typeof conn.commit === "function") {
          conn.commit();
        }
        if (dailyTrack?.hasClaimable) {
          if (!rpcResponseObj.Avatar || typeof rpcResponseObj.Avatar !== "object") {
            rpcResponseObj.Avatar = {};
          }
          rpcResponseObj.Avatar.RedDotInfo = {
            ...(rpcResponseObj.Avatar.RedDotInfo || {}),
            "3000": 1,
          };
        }
      } catch (dailyErr) {
        console.warn("[server_core.js] daily task progress tracking warning:", dailyErr?.message || dailyErr);
      }
    }

    if (player_id && rpcResponseObj && rpcResponseObj.Avatar && typeof rpcResponseObj.Avatar === "object") {
      const bpNotice = safeInt(rpcResponseObj.Status, 0) === 0 ? battlePassSeasonNotice(conn, player_id) : null;
      if (bpNotice !== null) {
        rpcResponseObj.Avatar.RedDotInfo = { "12001": bpNotice, ...(rpcResponseObj.Avatar.RedDotInfo || {}) };
      }
      const wbNotice = safeInt(rpcResponseObj.Status, 0) === 0 ? worldBossNotice(conn, player_id) : null;
      if (wbNotice !== null) {
        rpcResponseObj.Avatar.RedDotInfo = { "12002": wbNotice, ...(rpcResponseObj.Avatar.RedDotInfo || {}) };
      }
      const existingRd = rpcResponseObj.Avatar.RedDotInfo;
      const need2400 = !existingRd || existingRd["2400"] === undefined;
      const need3000 = !existingRd || existingRd["3000"] === undefined;
      const isActivityRedDotKey =
        key === "player.syncavatarinfo" ||
        key.startsWith("monthsigninfo.") ||
        key.startsWith("vipwelfare.") ||
        key.startsWith("lvplan.") ||
        key.startsWith("playervit.") ||
        key.startsWith("swdiamonds.") ||
        key.startsWith("successtargetinfo.") ||
        key.startsWith("playercharge.") ||
        key.startsWith("timed") ||
        key.startsWith("festival") ||
        key.startsWith("activefeedback.") ||
        key.startsWith("integralranking.") ||
        key.startsWith("scorenew.") ||
        key.startsWith("timedbuf.") ||
        key.startsWith("cardinfo.") ||
        key.startsWith("battlepass."); // Cập nhật chấm đỏ Chiến Lệnh
      if (need2400 || need3000 || isActivityRedDotKey) {
        try {
          const rd = computeRedDotInfo(conn, player_id, {
            includeEquip: false,
            needReward: need2400 || isActivityRedDotKey,
            needDaily: need3000 || isActivityRedDotKey,
            needActivities: isActivityRedDotKey,
          });
          if (rd && Object.keys(rd).length > 0) {
            if (isActivityRedDotKey) {
              rpcResponseObj.Avatar.RedDotInfo = {
                ...rd,
                ...(existingRd || {}),
              };
            } else if (rd["2400"] || rd["3000"]) {
              rpcResponseObj.Avatar.RedDotInfo = {
                ...(existingRd || {}),
                ...(rd["2400"] && need2400 ? { "2400": 1 } : {}),
                ...(rd["3000"] && need3000 ? { "3000": 1 } : {}),
              };
            }
          }
        } catch {
          // ignore red dot computation error
        }
      }
    }

    const qaPid = player_id || String(rpcResponseObj?.Value?.PlayerId || "");
    if (
      rpcResponseObj &&
      safeInt(rpcResponseObj.Status, 0) === 0 &&
      rpcResponseObj.Avatar &&
      typeof rpcResponseObj.Avatar === "object" &&
      qaPid &&
      mp.isQaPlayerId(qaPid)
    ) {
      admin_engine.setEventQaContext(true);
      rpcResponseObj.Avatar.TimedActivityOpenInfo = admin_engine.getActiveTimedActivityOpenInfo(conn);
      rpcResponseObj.Avatar.ModulesInfo = admin_engine.getEffectiveModulesInfo(conn);
    }

    // Delta-sync TimedActivityOpenInfo & ModulesInfo: always attach on login/init/sync/activity RPCs
    // or whenever Admin changes events/modules; omit ~5KB payload on unchanged hot gameplay RPCs.
    if (rpcResponseObj && safeInt(rpcResponseObj.Status, 0) === 0 && rpcResponseObj.Avatar && typeof rpcResponseObj.Avatar === "object") {
      const syncVer = admin_engine.getAdminSyncVersion();
      const syncKey = String(rpcResponseObj?.Value?.Session || session_id || player_id || "");
      const forceAdminMeta =
        key === "player.getinitdata" ||
        key === "player.syncavatarinfo" ||
        key.startsWith("player.login") ||
        key.startsWith("timedactivity.") ||
        key.startsWith("activity.");
      const needsAdminMeta = forceAdminMeta || !syncKey || _sessionAdminSyncVer.get(syncKey) !== syncVer;
      if (needsAdminMeta) {
        if (!rpcResponseObj.Avatar.TimedActivityOpenInfo) {
          rpcResponseObj.Avatar.TimedActivityOpenInfo = temp_unlimited_config.get_timed_activity_open_info();
        }
        if (!rpcResponseObj.Avatar.ModulesInfo) {
          const cachedMods = admin_engine.getCachedModulesInfo();
          if (Array.isArray(cachedMods) && cachedMods.length > 0) {
            rpcResponseObj.Avatar.ModulesInfo = cachedMods;
          }
        }
        if (syncKey) {
          if (_sessionAdminSyncVer.size >= 5000) _sessionAdminSyncVer.clear();
          _sessionAdminSyncVer.set(syncKey, syncVer);
        }
      }
    }

    return {
      statusCode: 200,
      data: rpcResponseObj,
    };
  } catch (err) {
    console.error("[server_core.js] RPC 500 error:", err);
    return {
      statusCode: 500,
      data: formatRpcResponse({}, null, -1, err.message || "Internal Server Error"),
      errorStack: String(err?.stack || ""),
    };
  } finally {
    admin_engine.setEventServerContext(0);
    admin_engine.setEventQaContext(false);
  }
}

export function normalizeLuaHoleArgs(value) {
  if (Array.isArray(value) || value === null || typeof value !== "object") {
    return value;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return value;
  }

  const keys = Object.keys(value);
  if (keys.length === 0) {
    return value;
  }

  const offset = Object.hasOwn(value, "0") ? 0 : 1;
  const out = [];
  for (const key of keys) {
    if (!/^(0|[1-9]\d*)$/.test(key)) {
      return value;
    }
    const index = Number(key) - offset;
    if (index < 0 || index >= 64) {
      return value;
    }
    out[index] = value[key];
  }

  return out;
}
