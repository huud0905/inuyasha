/**
 * Database schema initialization, starter seeding, slot/hero/chapter/goods helpers,
 * and SDK / ServerList handlers (Node.js + Cloudflare Workers compatible).
 */

import crypto from "node:crypto";
import { kc2027On } from "./kc_2027.js";
import {
  HERO_MODELS,
  EQUIP_MODELS,
  hashPw,
  hashPwAsync,
  hashPwFastAsync,
  verifyPw,
  verifyPwAsync,
  loadItems,
  normalizeHeroRebornId,
  nowTs,
  uuid4,
} from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as admin_engine from "./admin_engine.js";
import * as noel_lamps from "./noel_lamps.js";
import * as bot_players_engine from "./bot_players_engine.js";
import * as mp from "./multiplayer_store.js";
import * as mailOtp from "./mail_otp_engine.js";
import { compactPlayerBags } from "./bag_compactor.js";
import { rewardTable } from "./event_rewards.js";
import { achievementRedDot } from "./player_profile.js"; // Chấm đỏ quà huy hiệu
import { shopNewOn } from "./shop_catalog.js"; // 0h 1/1/2027
import { friendRedDot } from "./rpc_pvp_social.js"; // Chấm đỏ lời mời kết bạn
import { battlePassRedDot, BATTLE_PASS_RED_ID } from "./battle_pass.js"; // Chấm đỏ Chiến Lệnh
import { comebackRedDot } from "./comeback.js";
import { guildWeekRedDot } from "./guild_week.js";
import { worldBossRedDot } from "./world_boss.js";
import { feature2027On } from "./feature_2027.js";
import { maxSinglePaidVnd, paidTotalVnd, singlePaidAmountsVnd, tierVnd, vipFromVnd, vipProgressVnd } from "./first_charge.js";
import { withZhenjueRefineDefaults } from "./zhenjue_refine_util.js";
import { petSkillClientConfig } from "./pet_skills.js";
import {
  ensureStackNumColumns,
  normStackNum,
  isExpTreasureModelId,
} from "./entity_stack_helper.js";
import {
  nextSeqId,
  nextAccountIdTurso,
  nextNumericSecret,
  nextNumericEntityId,
  isCleanNumericId,
  resolveLegacyAccountId,
} from "./seq_id.js";

export const PLAYER_LV_RELATION_DATA = [
  [1, 0, 6, 10, 0, 10, 5, 0, 0, "", 0, 1],
  [2, 5, 6, 11, 0, 10, 5, 0, 0, "", 0, 2],
  [3, 25, 6, 12, 0, 10, 5, 0, 0, "", 0, 3],
  [4, 55, 6, 13, 0, 10, 5, 0, 0, "", 0, 4],
  [5, 95, 6, 14, 0, 10, 5, 0, 0, "", 0, 5],
  [6, 150, 6, 15, 0, 10, 6, 0, 0, "", 0, 6],
  [7, 270, 6, 16, 0, 10, 7, 0, 0, "", 0, 6],
  [8, 410, 6, 17, 0, 10, 8, 0, 0, "", 0, 6],
  [9, 570, 6, 18, 0, 10, 9, 0, 0, "", 0, 6],
  [10, 1175, 6, 19, 0, 10, 10, 0, 0, "", 0, 6],
  [11, 1710, 6, 20, 0, 10, 11, 0, 0, "", 0, 6],
  [12, 2370, 6, 21, 0, 10, 12, 0, 15, "", 0, 6],
  [13, 2865, 6, 22, 0, 10, 13, 0, 15, "", 0, 6],
  [14, 3580, 6, 23, 0, 10, 14, 0, 15, "", 0, 6],
  [15, 4545, 6, 24, 0, 10, 15, 0, 15, "", 0, 6],
  [16, 5575, 6, 25, 0, 10, 16, 0, 15, "", 0, 6],
  [17, 7115, 6, 26, 0, 10, 17, 0, 15, "", 0, 6],
  [18, 8755, 6, 27, 0, 10, 18, 0, 15, "", 0, 6],
  [19, 10985, 6, 28, 0, 10, 19, 0, 15, "", 0, 6],
  [20, 13340, 6, 29, 0, 10, 20, 0, 15, "", 0, 6],
  [21, 16645, 6, 30, 0, 10, 21, 0, 15, "", 0, 6],
  [22, 20585, 6, 31, 0, 10, 22, 0, 15, "", 0, 6],
  [23, 25665, 6, 32, 0, 10, 23, 0, 15, "", 0, 6],
  [24, 31100, 6, 33, 0, 10, 24, 0, 15, "", 0, 6],
  [25, 37800, 6, 34, 0, 10, 25, 0, 15, "", 0, 6],
  [26, 45430, 6, 35, 0, 10, 26, 0, 15, "", 0, 6],
  [27, 54070, 6, 36, 0, 10, 27, 0, 15, "", 0, 6],
  [28, 63815, 6, 37, 0, 10, 28, 0, 15, "", 0, 6],
  [29, 74760, 6, 38, 0, 10, 29, 0, 15, "", 0, 6],
  [30, 88245, 6, 39, 0, 10, 30, 0, 15, "", 0, 6],
  [31, 103885, 6, 40, 0, 10, 31, 0, 15, "", 0, 6],
  [32, 123280, 6, 41, 0, 10, 32, 0, 15, "", 0, 6],
  [33, 146660, 6, 42, 0, 10, 33, 0, 15, "", 0, 6],
  [34, 176170, 6, 43, 0, 10, 34, 0, 15, "", 0, 6],
  [35, 209760, 6, 44, 1, 10, 35, 0, 15, "", 0, 6],
  [36, 247920, 6, 45, 1, 10, 36, 0, 15, "", 0, 6],
  [37, 291200, 6, 46, 1, 10, 37, 0, 15, "", 3, 6],
  [38, 340200, 6, 47, 1, 10, 38, 0, 15, "", 3, 6],
  [39, 395595, 6, 48, 1, 10, 39, 0, 15, "", 3, 6],
  [40, 458125, 6, 49, 2, 10, 40, 0, 15, "", 4, 6],
];

export const EMPTY_ENTITY_ID = "00000000-0000-0000-0000-000000000000";

export const V600_PET_MODEL_IDS = [
  24010101, 24010102, 24010103,
  24010201, 24010202, 24010203,
  24010301, 24010302, 24010303,
  24010401, 24010402, 24010403, 24010404, 24010405, 24010406,
  24010501, 24010502, 24010503, 24010504, 24010505, 24010506,
  24010601, 24010602, 24010603, 24010604, 24010605, 24010606, 24010607,
];
const V600_PET_MODEL_SET = new Set(V600_PET_MODEL_IDS);
const V600_PET_TIERS = {
  1: [24010101, 24010102, 24010103],
  2: [24010201, 24010202, 24010203],
  3: [24010301, 24010302, 24010303],
  4: [24010401, 24010402, 24010403, 24010404, 24010405, 24010406],
  5: [24010501, 24010502, 24010503, 24010504, 24010505, 24010506],
  6: [24010601, 24010602, 24010603, 24010604, 24010605, 24010606, 24010607],
};

function mapLegacyPetModelIdToV2(rawModelId, legacyColor = 1) {
  const mid = Math.trunc(Number(rawModelId || 0));
  if (V600_PET_MODEL_SET.has(mid)) return mid;
  // Pet 1.0 IDs were 2401XX0Y where XX = pet index (01..27), Y = colorLV (1..7)
  const inferredTier = Math.max(
    1,
    Math.min(6, Math.trunc(Number(legacyColor || (mid > 0 ? mid % 10 : 1))) || 1)
  );
  const bucket = V600_PET_TIERS[inferredTier] || V600_PET_TIERS[1];
  const idx = mid > 0 ? Math.abs(Math.floor(mid / 100)) % bucket.length : 0;
  return bucket[idx];
}

export function migratePlayerPetsV2(conn, playerId) {
  const row = conn
    .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'pet'", [playerId])
    .fetchone();
  if (!row || !row[0]) {
    return { Pets: [], PetFormationInfo: { FormationStr: "1,2,3,4,5,6" }, MigratedToPet2: true };
  }
  const state = safeParseJson(row[0], {}) || {};
  const rawPets = Array.isArray(state.Pets) ? state.Pets : [];
  let changed = !state.MigratedToPet2;
  const legacyBackup = [];

  const migratedPets = rawPets.map((raw) => {
    const p = raw && typeof raw === "object" ? raw : {};
    const hasLegacyFields =
      p.ModelId === undefined ||
      !V600_PET_MODEL_SET.has(Math.trunc(Number(p.ModelId || 0))) ||
      p.TalentInfoList === undefined ||
      p.Layer === undefined;
    if (hasLegacyFields) {
      changed = true;
      legacyBackup.push({ ...p });
    }
    const rawId = String(p.Id || "").trim();
    const id = rawId && rawId !== EMPTY_ENTITY_ID && (isCleanNumericId(rawId) || rawId.length >= 8) ? rawId : nextNumericEntityId("6");
    if (id !== rawId) changed = true;
    const oldMid = p.ModelId ?? p.PetModelId ?? 24010101;
    const modelId = mapLegacyPetModelIdToV2(oldMid, p.Color ?? 1);
    const lv = Math.max(1, Math.min(100, Math.trunc(Number(p.Lv ?? 1)) || 1));
    const talentList = Array.isArray(p.TalentInfoList) ? p.TalentInfoList : [];
    const spentPts = talentList.reduce((acc, t) => acc + Math.max(0, Math.trunc(Number(t?.TalentNum ?? 0))), 0);
    const defaultTotal = Math.max(spentPts, Math.floor((lv - 1) / 5));
    const totalNum = Math.max(spentPts, Math.trunc(Number(p.TotalNum ?? defaultTotal)) || defaultTotal);
    const canUseTalNum = Math.max(0, Math.trunc(Number(p.CanUseTalNum ?? (totalNum - spentPts))));
    return {
      Id: id,
      ModelId: modelId,
      Lv: lv,
      Layer: Math.max(0, Math.trunc(Number(p.Layer ?? 0))),
      CanUseTalNum: canUseTalNum,
      TotalNum: totalNum,
      BuffId: Math.trunc(Number(p.BuffId ?? 0)),
      TalentInfoList: talentList,
      Num: normStackNum(p.Num, 1),
      ...(Array.isArray(p.SkillSlots) ? { SkillSlots: p.SkillSlots.map((v) => Math.max(0, Math.trunc(Number(v) || 0))) } : {}),
    };
  });

  const normalizeFormationStr = (rawStr) => {
    const seen = new Set();
    const out = [];
    for (const part of String(rawStr || "").split(",")) {
      const n = Math.trunc(Number(part));
      if (n >= 1 && n <= 6 && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
    for (let i = 1; i <= 6; i++) {
      if (!seen.has(i)) out.push(i);
    }
    return out.join(",");
  };

  if (!state.PetFormationInfo || typeof state.PetFormationInfo !== "object") {
    state.PetFormationInfo = { FormationStr: "1,2,3,4,5,6" };
    changed = true;
  } else {
    const normalizedForm = normalizeFormationStr(state.PetFormationInfo.FormationStr);
    if (state.PetFormationInfo.FormationStr !== normalizedForm) {
      state.PetFormationInfo.FormationStr = normalizedForm;
      changed = true;
    }
  }

  if (changed) {
    if (legacyBackup.length > 0 && !state.LegacyPet1Backup) {
      state.LegacyPet1Backup = legacyBackup;
    }
    state.Pets = migratedPets;
    state.MigratedToPet2 = true;
    conn.execute(
      `INSERT INTO player_feature_state (player_id, feature, data_json)
       VALUES (?, 'pet', ?)
       ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
      [playerId, JSON.stringify(state)]
    );
  }
  return state;
}

function safeParseJson(txt, fallback) {
  if (!txt) return fallback;
  try {
    return JSON.parse(txt);
  } catch {
    return fallback;
  }
}

export function createSchemaTables(conn) {
  const cursor = conn.cursor();
  cursor.execute(`
    CREATE TABLE IF NOT EXISTS accounts (
      account_id TEXT PRIMARY KEY,
      account_key TEXT UNIQUE NOT NULL,
      pw_salt TEXT NOT NULL,
      pw_hash TEXT NOT NULL,
      phone TEXT DEFAULT '',
      handoff_token TEXT DEFAULT '',
      udid TEXT DEFAULT '',
      created_at INTEGER NOT NULL,
      last_login_at INTEGER NOT NULL
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS sessions (
      session_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      server_id INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS players (
      player_id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      server_id INTEGER NOT NULL,
      player_name TEXT NOT NULL DEFAULT '',
      gender INTEGER NOT NULL DEFAULT 1,
      is_new_player INTEGER NOT NULL DEFAULT 1,
      lv INTEGER NOT NULL DEFAULT 1,
      exp INTEGER NOT NULL DEFAULT 0,
      vip INTEGER NOT NULL DEFAULT 0,
      gold INTEGER NOT NULL DEFAULT 100000,
      diamond INTEGER NOT NULL DEFAULT 0,
      vit INTEGER NOT NULL DEFAULT 200,
      vit_max INTEGER NOT NULL DEFAULT 200,
      sta INTEGER NOT NULL DEFAULT 20,
      sta_max INTEGER NOT NULL DEFAULT 20,
      fap INTEGER NOT NULL DEFAULT 0,
      hero_exp INTEGER NOT NULL DEFAULT 5000,
      hero_coin INTEGER NOT NULL DEFAULT 0,
      pvp_coin INTEGER NOT NULL DEFAULT 0,
      credit INTEGER NOT NULL DEFAULT 0,
      star_id INTEGER NOT NULL DEFAULT 0,
      star_count INTEGER NOT NULL DEFAULT 0,
      head_image_id INTEGER NOT NULL DEFAULT 12011004,
      fashion_model_id INTEGER NOT NULL DEFAULT 0,
      xy_cur_count INTEGER NOT NULL DEFAULT 0,
      tower_count INTEGER NOT NULL DEFAULT 0,
      last_login_time INTEGER NOT NULL,
      UNIQUE(account_id, server_id)
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_heroes (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      hero_model_id INTEGER NOT NULL,
      lv INTEGER NOT NULL DEFAULT 1,
      step INTEGER NOT NULL DEFAULT 0,
      lianti_lv INTEGER NOT NULL DEFAULT 0,
      warfare_color_lv INTEGER NOT NULL DEFAULT 0,
      hp INTEGER NOT NULL,
      ap INTEGER NOT NULL,
      def INTEGER NOT NULL,
      skills_json TEXT NOT NULL,
      stack_num INTEGER NOT NULL DEFAULT 1
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_slots (
      player_id TEXT NOT NULL,
      slot_id INTEGER NOT NULL,
      hero_id TEXT DEFAULT '',
      hero_model_id INTEGER NOT NULL DEFAULT 0,
      fap INTEGER NOT NULL DEFAULT 0,
      fsp INTEGER NOT NULL DEFAULT 0,
      ap INTEGER NOT NULL DEFAULT 0,
      def INTEGER NOT NULL DEFAULT 0,
      hp INTEGER NOT NULL DEFAULT 0,
      weapon_id TEXT DEFAULT '',
      helmet_id TEXT DEFAULT '',
      clothes_id TEXT DEFAULT '',
      necklace_id TEXT DEFAULT '',
      book_id TEXT DEFAULT '',
      horse_id TEXT DEFAULT '',
      PRIMARY KEY(player_id, slot_id)
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_equips (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      equip_model_id INTEGER NOT NULL,
      lv INTEGER NOT NULL DEFAULT 1,
      step INTEGER NOT NULL DEFAULT 0,
      gold INTEGER NOT NULL DEFAULT 0,
      ap_extra INTEGER NOT NULL DEFAULT 50,
      hp_extra INTEGER NOT NULL DEFAULT 100,
      def_extra INTEGER NOT NULL DEFAULT 20,
      stack_num INTEGER NOT NULL DEFAULT 1
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_treasures (
      id TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      treasure_model_id INTEGER NOT NULL,
      lv INTEGER NOT NULL DEFAULT 1,
      step INTEGER NOT NULL DEFAULT 0,
      exp INTEGER NOT NULL DEFAULT 0,
      stack_num INTEGER NOT NULL DEFAULT 1
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_goods (
      player_id TEXT NOT NULL,
      id TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'props',
      goods_model_id INTEGER NOT NULL,
      num INTEGER NOT NULL,
      PRIMARY KEY(player_id, category, goods_model_id)
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_guides (
      player_id TEXT NOT NULL,
      guide_id INTEGER NOT NULL,
      ordinal INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY(player_id, guide_id)
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_battle_nodes (
      player_id TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'battle',
      chapter_id INTEGER NOT NULL,
      node_id INTEGER NOT NULL,
      flag INTEGER NOT NULL,
      fight_count INTEGER NOT NULL DEFAULT 0,
      star_count INTEGER NOT NULL DEFAULT 0,
      reset_fight_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(player_id, mode, chapter_id, node_id)
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_chapters (
      player_id TEXT NOT NULL,
      chapter_id INTEGER NOT NULL,
      star_count INTEGER NOT NULL DEFAULT 0,
      if_pass INTEGER NOT NULL DEFAULT 0,
      if_draw_box_a INTEGER NOT NULL DEFAULT 0,
      if_draw_box_b INTEGER NOT NULL DEFAULT 0,
      if_draw_box_c INTEGER NOT NULL DEFAULT 0,
      can_draw_road_box_a INTEGER NOT NULL DEFAULT 0,
      can_draw_road_box_b INTEGER NOT NULL DEFAULT 0,
      can_draw_road_box_c INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(player_id, chapter_id)
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_feature_state (
      player_id TEXT NOT NULL,
      feature TEXT NOT NULL,
      data_json TEXT NOT NULL,
      PRIMARY KEY(player_id, feature)
    )
  `);

  cursor.execute(`
    CREATE TABLE IF NOT EXISTS player_lv_relation (
      lv INTEGER PRIMARY KEY,
      exp_total INTEGER NOT NULL,
      hero_slot_max INTEGER NOT NULL,
      friend_max INTEGER NOT NULL,
      star_sign_slot_max INTEGER NOT NULL,
      star_sign_lv_max INTEGER NOT NULL,
      treasure_lv_max INTEGER NOT NULL,
      reward_diamond INTEGER NOT NULL DEFAULT 0,
      reward_sta INTEGER NOT NULL DEFAULT 0,
      reward_resource TEXT DEFAULT '',
      new_wraith_slot_max INTEGER NOT NULL DEFAULT 0,
      gem_slot_max INTEGER NOT NULL
    )
  `);

  // Critical B-tree indexes to prevent full-table scans across all players on 0.1 vCPU
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_player_heroes_pid ON player_heroes(player_id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_player_equips_pid ON player_equips(player_id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_player_treasures_pid ON player_treasures(player_id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_sessions_pid ON sessions(player_id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_sessions_account_id ON sessions(account_id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_players_server_fap ON players(server_id, fap DESC)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_players_new_fap_lv ON players(is_new_player, fap DESC, lv DESC)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_player_slots_pid_mid ON player_slots(player_id, hero_model_id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_players_name ON players(player_name)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_players_account_id ON players(account_id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_player_goods_id ON player_goods(id)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_pfs_feature ON player_feature_state(feature)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_accounts_handoff ON accounts(handoff_token)");
  cursor.execute("CREATE INDEX IF NOT EXISTS idx_accounts_key ON accounts(account_key COLLATE NOCASE)");
  ensureStackNumColumns(cursor);
}

export function createReadableViews(conn) {
  const cursor = typeof conn?.cursor === "function" ? conn.cursor() : conn;
  const views = [
    [
      "v_tai_khoan",
      `SELECT
        account_id AS ma_tai_khoan,
        account_key AS ten_dang_nhap,
        phone AS so_dien_thoai,
        udid AS thiet_bi,
        datetime(created_at, 'unixepoch', '+7 hours') AS ngay_tao,
        datetime(last_login_at, 'unixepoch', '+7 hours') AS dang_nhap_cuoi
      FROM accounts`,
    ],
    [
      "v_ho_so_nguoi_choi",
      `SELECT
        p.player_id AS ma_nguoi_choi,
        p.account_id AS ma_tai_khoan,
        a.account_key AS tai_khoan,
        p.server_id AS may_chu,
        p.player_name AS ten_nhan_vat,
        p.lv AS cap_do,
        p.vip AS cap_vip,
        p.gold AS vang,
        p.diamond AS kim_cuong,
        p.fap AS luc_chien,
        p.vit AS the_luc,
        p.sta AS tinh_luc,
        p.hero_exp AS exp_tuong,
        datetime(p.last_login_time, 'unixepoch', '+7 hours') AS hoat_dong_cuoi
      FROM players p
      LEFT JOIN accounts a ON a.account_id = p.account_id`,
    ],
    [
      "v_doi_hinh_ra_tran",
      `SELECT
        s.player_id AS ma_nguoi_choi,
        COALESCE(p.player_name, '') AS ten_nhan_vat,
        s.slot_id AS vi_tri,
        s.hero_id AS ma_tuong,
        s.hero_model_id AS model_tuong,
        s.fap AS luc_chien_o,
        s.hp AS mau,
        s.ap AS cong,
        s.def AS thu,
        s.weapon_id AS vu_khi_id,
        s.helmet_id AS mu_id,
        s.clothes_id AS ao_id,
        s.necklace_id AS day_chuyen_id,
        s.book_id AS sach_id,
        s.horse_id AS thu_cuoi_id
      FROM player_slots s
      LEFT JOIN players p ON p.player_id = s.player_id`,
    ],
    [
      "v_tuong_nguoi_choi",
      `SELECT
        h.id AS ma_tuong,
        h.player_id AS ma_nguoi_choi,
        COALESCE(p.player_name, '') AS ten_nhan_vat,
        h.hero_model_id AS model_tuong,
        h.lv AS cap,
        h.step AS bac_dot_pha,
        h.lianti_lv AS luyen_the,
        h.warfare_color_lv AS sac_chien_hon,
        h.hp AS mau,
        h.ap AS cong,
        h.def AS thu
      FROM player_heroes h
      LEFT JOIN players p ON p.player_id = h.player_id`,
    ],
    [
      "v_tui_do_nguoi_choi",
      `SELECT 'trang_bi' AS nhom_do, id AS ma_vat_pham, player_id AS ma_nguoi_choi, equip_model_id AS ma_mau, lv AS cap_do, step AS dot_pha, stack_num AS so_luong
      FROM player_equips
      UNION ALL
      SELECT 'bao_vat' AS nhom_do, id AS ma_vat_pham, player_id AS ma_nguoi_choi, treasure_model_id AS ma_mau, lv AS cap_do, step AS dot_pha, stack_num AS so_luong
      FROM player_treasures
      UNION ALL
      SELECT category AS nhom_do, id AS ma_vat_pham, player_id AS ma_nguoi_choi, goods_model_id AS ma_mau, 1 AS cap_do, 0 AS dot_pha, num AS so_luong
      FROM player_goods`,
    ],
    [
      "v_tien_do_ai",
      `SELECT
        c.player_id AS ma_nguoi_choi,
        COALESCE(p.player_name, '') AS ten_nhan_vat,
        c.chapter_id AS ma_chuong,
        c.star_count AS tong_sao,
        c.if_pass AS da_vuot
      FROM player_chapters c
      LEFT JOIN players p ON p.player_id = c.player_id`,
    ],
    [
      "v_tinh_nang_nguoi_choi",
      `SELECT
        f.player_id AS ma_nguoi_choi,
        COALESCE(p.player_name, CASE WHEN f.player_id = '__global__' THEN '[TOAN HE THONG]' ELSE '' END) AS ten_nhan_vat,
        f.feature AS tinh_nang,
        LENGTH(f.data_json) AS kich_thuoc_bytes,
        f.data_json AS du_lieu_json
      FROM player_feature_state f
      LEFT JOIN players p ON p.player_id = f.player_id`,
    ],
  ];
  for (const [name, selectSql] of views) {
    cursor.execute(`DROP VIEW IF EXISTS ${name}`);
    cursor.execute(`CREATE VIEW ${name} AS ${selectSql}`);
  }
}

export function ensureFullPlayerLvRelation(conn) {
  const cursor = conn.cursor();
  let curCount = 0;
  let curMaxLv = 0;
  try {
    const row = cursor
      .execute("SELECT COUNT(*) AS cnt, COALESCE(MAX(lv), 0) AS max_lv FROM player_lv_relation")
      .fetchone();
    curCount = Number(row?.cnt ?? 0);
    curMaxLv = Number(row?.max_lv ?? 0);
  } catch {
    curCount = 0;
    curMaxLv = 0;
  }

  let plvItems = [];
  try {
    const raw = apk_config_engine._load_items("PlayerLvRelation.json");
    plvItems = Array.isArray(raw) ? raw : Object.values(raw || {});
  } catch {
    plvItems = [];
  }

  let plvSeed = plvItems
    .filter((r) => r && typeof r === "object" && r.LV !== undefined && r.LV !== null)
    .map((r) => [
      Math.trunc(Number(r.LV ?? 1)),
      Math.trunc(Number(r.EXPTotal ?? 0)),
      Math.trunc(Number(r.heroSlotMax ?? 6)),
      Math.trunc(Number(r.friendMax ?? 10)),
      Math.trunc(Number(r.starSignSlotMax ?? 0)),
      Math.trunc(Number(r.starSignLVMax ?? 10)),
      Math.trunc(Number(r.treasureLVMax ?? 5)),
      Math.trunc(Number(r.rewardDiamond ?? 0)),
      Math.trunc(Number(r.rewardSTA ?? 0)),
      String(r.rewardResource ?? ""),
      Math.trunc(Number(r.newWraithSlotMax ?? 0)),
      Math.trunc(Number(r.gemSlotMax ?? 1)),
    ]);
  if (plvSeed.length === 0) {
    plvSeed = PLAYER_LV_RELATION_DATA;
  }

  const targetMaxLv = plvSeed.reduce((mx, row) => Math.max(mx, row[0]), 0);
  const sampleRow = plvSeed.find((row) => row[0] === 53) || plvSeed[plvSeed.length - 1];
  let sampleMatches = true;
  if (sampleRow) {
    try {
      const dbSample = cursor
        .execute("SELECT exp_total FROM player_lv_relation WHERE lv = ?", [sampleRow[0]])
        .fetchone();
      sampleMatches = Boolean(dbSample && Number(dbSample.exp_total ?? dbSample[0]) === Number(sampleRow[1]));
    } catch {
      sampleMatches = false;
    }
  }
  if (curCount >= plvSeed.length && curMaxLv >= targetMaxLv && sampleMatches) {
    return 0;
  }

  cursor.executemany(
    `
    INSERT OR REPLACE INTO player_lv_relation (
      lv, exp_total, hero_slot_max, friend_max, star_sign_slot_max,
      star_sign_lv_max, treasure_lv_max, reward_diamond, reward_sta,
      reward_resource, new_wraith_slot_max, gem_slot_max
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    plvSeed
  );
  return plvSeed.length;
}

export function initDbSchema(conn, opts = {}) {
  mp.invalidateGlobalStateCache();
  if (!opts.skipDdl) {
    createSchemaTables(conn);
  }
  const cursor = conn.cursor();
  if (!opts.skipLvRelation) {
    ensureFullPlayerLvRelation(conn);
  }

  if (!opts.skipSeed) {
    const accRow = cursor
      .execute("SELECT account_id FROM accounts WHERE account_key = ?", ["test@inuyasha.vn"])
      .fetchone();
    if (!accRow) {
      seedTestAccount(cursor);
    }

    bot_players_engine.ensure_bot_players(conn);
  }
  conn.commit();
}

export function seedTestAccount(cursor) {
  const accId = "90000000";
  const pid = "90000000";
  const now = nowTs();

  // MD5("123456") = "e10adc3949ba59abbe56e057f20f883e"
  const [salt, pwhash] = hashPw("e10adc3949ba59abbe56e057f20f883e");
  const token = nextNumericSecret(20);

  cursor.execute(
    `
    INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    [accId, "test@inuyasha.vn", salt, pwhash, "", token, "test_udid", now, now]
  );

  cursor.execute(
    `
    INSERT INTO players (
      player_id, account_id, server_id, player_name, gender, is_new_player,
      lv, exp, vip, gold, diamond, vit, vit_max, sta, sta_max, fap,
      hero_exp, hero_coin, pvp_coin, credit, star_id, star_count, head_image_id,
      fashion_model_id, xy_cur_count, tower_count, last_login_time
    ) VALUES (?, ?, 1, ?, 1, 0, 35, 209760, 5, 888888, 9999, 120, 120, 50, 100, 12345, 5000, 2500, 2600, 0, 0, 0, 12010001, 0, 0, 0, ?)
    `,
    [pid, accId, "Huyền Thoại", now]
  );

  const heroesData = [
    ["19000001", 12010001, 35, 3, 5000, 1200, 400],
    ["19000002", 12011005, 35, 3, 5000, 1200, 400],
    ["19000003", 12012005, 35, 3, 5000, 1200, 400],
    ["19000004", 12011003, 35, 3, 5000, 1200, 400],
    ["19000005", 12013005, 35, 3, 5000, 1200, 400],
    ["19000006", 12011002, 1, 0, 5000, 1200, 400],
  ];
  for (const [hid, tpid, lv, step, hp, ap, df] of heroesData) {
    const skills = JSON.stringify([{ id: tpid * 10 + 1, level: 1 }]);
    cursor.execute(
      `
      INSERT INTO player_heroes (id, player_id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, hp, ap, def, skills_json)
      VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)
      `,
      [hid, pid, tpid, lv, step, hp, ap, df, skills]
    );
  }

  cursor.execute(
    `INSERT INTO player_equips (id, player_id, equip_model_id, lv, step, gold, ap_extra, hp_extra, def_extra)
     VALUES (?, ?, 13010701, 10, 0, 0, 50, 100, 20)`,
    ["29000001", pid]
  );
  cursor.execute(
    `INSERT INTO player_equips (id, player_id, equip_model_id, lv, step, gold, ap_extra, hp_extra, def_extra)
     VALUES (?, ?, 13020701, 10, 0, 0, 50, 100, 20)`,
    ["29000002", pid]
  );

  cursor.execute(
    `INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp)
     VALUES (?, ?, 14010501, 1, 0, 0)`,
    ["39000001", pid]
  );
  cursor.execute(
    `INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp)
     VALUES (?, ?, 14020501, 1, 0, 0)`,
    ["39000002", pid]
  );

  const goods = [
    ["props", "49000001", 16050001, 99],
    ["props", "49000002", 16050002, 50],
    ["props", "49000003", 16050010, 15],
    ["props", "49000004", 16050011, 50],
    ["props", "49000005", 16050013, 5],
    ["hero_debris", "49000006", 15010004, 10],
    ["hero_debris", "49000007", 15010011, 15],
  ];
  for (const [cat, gid, gmid, num] of goods) {
    cursor.execute(
      `INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, ?, ?, ?)`,
      [pid, gid, cat, gmid, num]
    );
  }

  for (let idx = 1; idx <= 6; idx++) {
    const hid = idx <= 5 ? heroesData[idx - 1][0] : "";
    const hmid = idx <= 5 ? heroesData[idx - 1][1] : 0;
    const fap = idx <= 5 ? 2469 : 0;
    const fsp = idx <= 5 ? 500 : 0;
    const ap = idx <= 5 ? 1200 : 0;
    const df = idx <= 5 ? 400 : 0;
    const hp = idx <= 5 ? 5000 : 0;
    const wId = idx === 1 ? "29000001" : "";
    const hId = idx === 1 ? "29000002" : "";
    cursor.execute(
      `INSERT INTO player_slots (player_id, slot_id, hero_id, hero_model_id, fap, fsp, ap, def, hp, weapon_id, helmet_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [pid, idx, hid, hmid, fap, fsp, ap, df, hp, wId, hId]
    );
  }

  cursor.execute(
    `INSERT INTO player_guides (player_id, guide_id, ordinal, updated_at) VALUES (?, 1, 999, ?)`,
    [pid, now]
  );
  cursor.execute(
    `INSERT INTO player_guides (player_id, guide_id, ordinal, updated_at) VALUES (?, 951, 3, ?)`,
    [pid, now]
  );
  cursor.execute(
    `INSERT INTO player_guides (player_id, guide_id, ordinal, updated_at) VALUES (?, 15, 999, ?)`,
    [pid, now]
  );

  cursor.execute(
    `INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag, fight_count, star_count)
     VALUES (?, 'battle', 11, 1111, 2, 1, 3)`,
    [pid]
  );
  cursor.execute(
    `INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag, fight_count, star_count)
     VALUES (?, 'battle', 11, 1112, 1, 0, 0)`,
    [pid]
  );
  cursor.execute(
    `INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag, fight_count, star_count)
     VALUES (?, 'battle', 11, 1113, 0, 0, 0)`,
    [pid]
  );
  cursor.execute(
    `INSERT INTO player_chapters (player_id, chapter_id, star_count, if_pass, can_draw_road_box_a)
     VALUES (?, 11, 3, 0, 0)`,
    [pid]
  );
}

export function saveGuideInfo(conn, playerId, guideInfoList) {
  if (!playerId || !Array.isArray(guideInfoList) || guideInfoList.length === 0) {
    return;
  }
  const now = nowTs();
  for (const item of guideInfoList) {
    if (!item || typeof item !== "object") continue;
    const gid = parseInt(item.GuideId, 10);
    const ordVal = parseInt(item.Ordinal, 10);
    if (Number.isNaN(gid) || Number.isNaN(ordVal)) continue;

    conn.execute(
      `
      INSERT INTO player_guides (player_id, guide_id, ordinal, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(player_id, guide_id) DO UPDATE SET
        ordinal = MAX(player_guides.ordinal, excluded.ordinal),
        updated_at = excluded.updated_at
      `,
      [playerId, gid, ordVal, now]
    );
  }
}

export function emptyEquipSlot() {
  return { Id: EMPTY_ENTITY_ID, EquipModelId: 0, Lv: 0, Step: 0 };
}

export function emptyTreasureSlot() {
  return { Id: EMPTY_ENTITY_ID, TreasureModelId: 0, Lv: 0, Step: 0 };
}

export function buildSlotInfo(conn, playerId, slotIds = null, preloaded = null) {
  const cur = conn.cursor();
  const eqRows = Array.isArray(preloaded?.eqRows)
    ? preloaded.eqRows
    : cur.execute("SELECT * FROM player_equips WHERE player_id = ?", [playerId]).fetchall();
  const eqMap = Object.fromEntries(eqRows.map((r) => [r.id, { ...r }]));

  const trRows = Array.isArray(preloaded?.trRows)
    ? preloaded.trRows
    : cur.execute("SELECT * FROM player_treasures WHERE player_id = ?", [playerId]).fetchall();
  const trMap = Object.fromEntries(trRows.map((r) => [r.id, { ...r }]));

  const featMap = preloaded?.featMap instanceof Map ? preloaded.featMap : null;
  const readSlotFeature = (feat, fallback = {}) => {
    if (featMap) {
      const raw = featMap.get(feat);
      if (raw && typeof raw === "object") return raw;
      return raw ? safeParseJson(raw, fallback) : fallback;
    }
    const row = cur
      .execute(
        "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ?",
        [playerId, feat]
      )
      .fetchone();
    return row && row.data_json ? safeParseJson(row.data_json, fallback) : fallback;
  };

  const slotPropsMap = readSlotFeature("slot_props", {});
  const slotGemsMap = readSlotFeature("slot_gems", {});

  // Additive v600 slot attachments (GodindiaBig, GodindiaSmall on equips, Pet, Zhenjue)
  const giState = readSlotFeature("v600_godindia", {});
  const giBigById = Object.fromEntries(
    (Array.isArray(giState.Big) ? giState.Big : []).map((b) => [String(b.Id), b])
  );
  const giSmallById = Object.fromEntries(
    (Array.isArray(giState.Small) ? giState.Small : []).map((sm) => [String(sm.Id), sm])
  );
  const giBigSlots = giState.SlotBig && typeof giState.SlotBig === "object" ? giState.SlotBig : {};
  const giSmallEquips = giState.EquipSmall && typeof giState.EquipSmall === "object" ? giState.EquipSmall : {};

  const petState = readSlotFeature("pet", {});
  const petById = Object.fromEntries(
    (Array.isArray(petState.Pets) ? petState.Pets : []).map((pt) => [String(pt.Id), pt])
  );
  const slotPets = petState.SlotPets && typeof petState.SlotPets === "object" ? petState.SlotPets : {};

  const zjState = readSlotFeature("v600_zhenjue", {});
  const zjById = Object.fromEntries(
    (Array.isArray(zjState.Items) ? zjState.Items : []).map((z) => [String(z.Id), withZhenjueRefineDefaults(z)])
  );
  const slotZhenjue = zjState.SlotZhenjue && typeof zjState.SlotZhenjue === "object" ? zjState.SlotZhenjue : {};

  const wfState = readSlotFeature("v600_warfare", {});
  const wfSlotSpirits = wfState.SlotSpirits && typeof wfState.SlotSpirits === "object" ? wfState.SlotSpirits : {};
  const gwState = readSlotFeature("v600_godweapon", {});
  const gwSlots = gwState.Slots && typeof gwState.Slots === "object" ? gwState.Slots : {};
  const wsState = readSlotFeature("warfarespirit", {});
  const wsById = Object.fromEntries(
    (Array.isArray(wsState.Items) ? wsState.Items : []).map((sp) => {
      const mid = Math.trunc(Number(sp?.ModelId ?? sp?.WarfarespiritModelId ?? 0));
      const expVal = Math.max(0, Math.trunc(Number(sp?.Exp ?? sp?.EXP ?? 0)));
      return [
        String(sp.Id),
        {
          ...sp,
          Id: String(sp.Id),
          ModelId: mid,
          WarfarespiritModelId: mid,
          Lv: Math.max(0, Math.trunc(Number(sp?.Lv ?? 0))),
          Exp: expVal,
          EXP: expVal,
        },
      ];
    })
  );

  const rawSlotRows = Array.isArray(preloaded?.slotRows)
    ? preloaded.slotRows
    : cur
        .execute("SELECT * FROM player_slots WHERE player_id = ? ORDER BY slot_id ASC", [playerId])
        .fetchall();
  const slotById = new Map();
  for (const r of rawSlotRows) {
    const sid = Math.trunc(Number(r?.slot_id ?? 0));
    if (sid >= 1 && sid <= 6) slotById.set(sid, r);
  }
  const slotRows = [];
  for (let sid = 1; sid <= 6; sid += 1) {
    slotRows.push(
      slotById.get(sid) || {
        slot_id: sid,
        hero_id: "",
        hero_model_id: 0,
        weapon_id: "",
        helmet_id: "",
        clothes_id: "",
        necklace_id: "",
        pants_id: "",
        shoe_id: "",
        book_id: "",
        badge_id: "",
      }
    );
  }
  const filterSet = Array.isArray(slotIds) && slotIds.length > 0 ? new Set(slotIds) : null;
  const slots = [];

  for (const s of slotRows) {
    if (filterSet !== null && !filterSet.has(s.slot_id)) continue;

    const _eqObj = (colName) => {
      const eid = s[colName] || "";
      if (eid && eqMap[eid]) {
        const e = eqMap[eid];
        const smallId = giSmallEquips[String(e.id)] || "";
        const smallObj = smallId && giSmallById[String(smallId)] ? giSmallById[String(smallId)] : {};
        return {
          Id: e.id,
          EquipModelId: e.equip_model_id,
          Lv: e.lv,
          Step: Math.trunc(Number(e.step ?? 0)),
          GodindiaSmall: smallObj,
        };
      }
      return emptyEquipSlot();
    };

    const _trObj = (colName) => {
      const tid = s[colName] || "";
      if (tid && trMap[tid]) {
        const t = trMap[tid];
        return {
          Id: t.id,
          TreasureModelId: t.treasure_model_id,
          Lv: t.lv,
          Step: Math.trunc(Number(t.step ?? 0)),
        };
      }
      return emptyTreasureSlot();
    };

    const rawGems = slotGemsMap[String(s.slot_id)];
    const rawGemList = Array.isArray(rawGems) ? rawGems : [];
    const gemSlots = Array.from({ length: 6 }, (_, idx) => {
      const g = rawGemList[idx];
      if (!g || !g.Id || String(g.Id) === EMPTY_ENTITY_ID) {
        return { Id: EMPTY_ENTITY_ID, ModelId: 0 };
      }
      const mid = Math.trunc(Number(g.ModelId ?? g.GemModelId ?? 0));
      const gType = mid > 0 ? ((Math.floor(mid / 1000) % 10) + 10) % 10 : 0;
      const gLv = mid > 0 ? ((mid % 100) + 100) % 100 : 0;
      return {
        Id: String(g.Id),
        ModelId: mid,
        Lv: Math.trunc(Number(g.Lv ?? gLv)),
        Limit: Math.trunc(Number(g.Limit ?? gType)),
        GemType: Math.trunc(Number(g.GemType ?? gType)),
      };
    });

    const bigId = giBigSlots[String(s.slot_id)] || "";
    const bigObj = bigId && giBigById[String(bigId)] ? giBigById[String(bigId)] : {};
    const petId = slotPets[String(s.slot_id)] || "";
    const petObj = petId && petById[String(petId)] ? petById[String(petId)] : {};
    const rawZj = Array.isArray(slotZhenjue[String(s.slot_id)]) ? slotZhenjue[String(s.slot_id)] : [];
    const zjSlots = Array.from({ length: 6 }, (_, idx) => {
      const zid = rawZj[idx];
      return zid && zjById[String(zid)] ? zjById[String(zid)] : { Id: EMPTY_ENTITY_ID, ModelId: 0 };
    });
    const rawWs = s.hero_id && Array.isArray(wfSlotSpirits[String(s.hero_id)]) ? wfSlotSpirits[String(s.hero_id)] : [];
    const wfSpiritSlots = Array.from({ length: 6 }, (_, idx) => {
      const spid = rawWs[idx];
      return spid && wsById[String(spid)]
        ? wsById[String(spid)]
        : { Id: EMPTY_ENTITY_ID, ModelId: 0, WarfarespiritModelId: 0, Lv: 0, EXP: 0 };
    });

    const slotObj = {
      SlotId: s.slot_id,
      HeroId: s.hero_id ? s.hero_id : EMPTY_ENTITY_ID,
      HeroModelId: s.hero_model_id || 0,
      FAP: s.fap,
      Weapon: _eqObj("weapon_id"),
      Helmet: _eqObj("helmet_id"),
      Clothes: _eqObj("clothes_id"),
      Necklace: _eqObj("necklace_id"),
      Book: _trObj("book_id"),
      Horse: _trObj("horse_id"),
      Gem: gemSlots,
      GodindiaBig: bigObj,
      Pet: petObj,
      Zhenjue: zjSlots,
      Warfarespirit: wfSpiritSlots,
    };

    const rawGw = gwSlots[String(s.slot_id)];
    if (rawGw && typeof rawGw === "object" && (Number(rawGw.IsActive || 0) > 0 || Number(rawGw.Lv || 0) > 0)) {
      const gwLv = Math.max(0, Math.trunc(Number(rawGw.Lv || 0)));
      const minExp = gwLv >= 1 ? 30 : 0;
      slotObj.Godweapon = {
        SlotId: s.slot_id,
        Lv: gwLv,
        UpNum: Math.max(0, Math.trunc(Number(rawGw.UpNum || 0))),
        TotalExp: Math.max(minExp, Math.trunc(Number(rawGw.TotalExp || 0))),
      };
    }

    if (s.hero_id) {
      const cachedProp = slotPropsMap[String(s.slot_id)];
      if (cachedProp && typeof cachedProp === "object" && !Array.isArray(cachedProp)) {
        slotObj.Property = cachedProp;
      } else {
        slotObj.Property = {
          FAP: s.fap,
          FSP: s.fsp,
          SPD: s.fsp,
          HP: s.hp,
          AP: s.ap,
          DEF: s.def,
          RP: 50,
          AP1: 0, APR1: 0, AP2: s.ap, APR2: 0, APAdd: 0, APHero: 0, APHeroR: 0,
          DEF1: 0, DEFR1: 0, DEF2: s.def, DEFR2: 0, DEFAdd: 0, DEFHero: 0, DEFHeroR: 0,
          HP1: 0, HPR1: 0, HP2: s.hp, HPR2: 0, HPAdd: 0, HPHero: 0, HPHeroR: 0,
          APToHPHeroR: 0,
          HIT: 10000, DOD: 0, CRI: 0, TEN: 0,
        };
      }
    }
    slots.push(slotObj);
  }
  return slots;
}

let _equipArtifactByPartCache = null;
function getEquipArtifactByPart() {
  if (_equipArtifactByPartCache) return _equipArtifactByPartCache;
  const byPart = { 1: [], 2: [], 3: [], 4: [] };
  const raw = apk_config_engine._load_items("EquipArtifactRelation.json") || {};
  const list = Array.isArray(raw) ? raw : Object.values(raw);
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const part = Math.trunc(Number(r.artifactModelID || 0));
    if (byPart[part]) byPart[part].push(r);
  }
  for (const part of [1, 2, 3, 4]) {
    byPart[part].sort(
      (a, b) =>
        (Math.trunc(Number(b.Lv || 0)) - Math.trunc(Number(a.Lv || 0))) ||
        (Math.trunc(Number(b.needEquipNum || 0)) - Math.trunc(Number(a.needEquipNum || 0))) ||
        (Math.trunc(Number(b.ID || 0)) - Math.trunc(Number(a.ID || 0)))
    );
  }
  _equipArtifactByPartCache = byPart;
  return byPart;
}

export function computeEquipArtifactInfo(conn, playerId, preloaded = null) {
  const cur = conn.cursor();
  const slotRows = Array.isArray(preloaded?.slotRows)
    ? preloaded.slotRows
    : cur.execute("SELECT hero_id, weapon_id, helmet_id, clothes_id, necklace_id FROM player_slots WHERE player_id = ?", [playerId]).fetchall();
  const eqRows = Array.isArray(preloaded?.eqRows)
    ? preloaded.eqRows
    : cur.execute("SELECT id, equip_model_id, step FROM player_equips WHERE player_id = ?", [playerId]).fetchall();
  const eqMap = Object.fromEntries(eqRows.map((r) => [String(r.id), r]));
  const stepRows = apk_config_engine._load_items("EquipStepRelation.json") || {};
  const byPart = getEquipArtifactByPart();

  const partPinjis = { 1: [], 2: [], 3: [], 4: [] };
  const equipPartCols = [
    [1, "weapon_id"],
    [2, "helmet_id"],
    [3, "clothes_id"],
    [4, "necklace_id"],
  ];

  for (const s of slotRows) {
    if (!s?.hero_id) continue;
    for (const [partId, col] of equipPartCols) {
      const eid = String(s[col] || "");
      if (!eid) continue;
      const eq = eqMap[eid];
      if (!eq) continue;
      const emid = Math.trunc(Number(eq.equip_model_id || 0));
      const em = EQUIP_MODELS[emid] || {};
      const baseItemLv = Math.trunc(Number(em.itemLv || 0));
      const stepTbl = stepRows[String(emid)];
      const stepRow = stepTbl && typeof stepTbl === "object" ? stepTbl[String(Math.trunc(Number(eq.step || 0)))] : null;
      const stepItemLv = Math.trunc(Number(stepRow?.itemLv || 0));
      const pinji = baseItemLv + stepItemLv;
      if (pinji > 0) partPinjis[partId].push(pinji);
    }
  }

  const out = {};
  for (const partId of [1, 2, 3, 4]) {
    const list = partPinjis[partId];
    let bestId = 0;
    let bestLv = 0;
    if (list.length > 0) {
      const tiers = byPart[partId] || [];
      for (const row of tiers) {
        const needNum = Math.trunc(Number(row.needEquipNum || 6));
        if (list.length < needNum) continue;
        const needLv = Math.trunc(Number(row.needItemLv || 0));
        let matched = 0;
        for (let i = 0; i < list.length; i++) {
          if (list[i] >= needLv) matched++;
        }
        if (matched >= needNum) {
          bestId = Math.trunc(Number(row.ID || 0));
          bestLv = Math.trunc(Number(row.Lv || 0));
          break;
        }
      }
    }
    out[String(partId)] = { Id: bestId, Lv: bestLv, ArtifactModelId: partId };
  }
  return out;
}

export function recalcPlayerSlots(conn, playerId, opts = null) {
  return apk_story_fap_engine.recalc_player_slots_apk(
    conn,
    playerId,
    HERO_MODELS,
    EQUIP_MODELS,
    buildSlotInfo,
    opts
  );
}

export function computeRedDotInfo(conn, playerId, opts = null) {
  const includeEquip = opts?.includeEquip !== false;
  const needReward = opts?.needReward !== false;
  const needDaily = opts?.needDaily !== false;
  const needActivities = opts?.needActivities !== false;
  let featMap = opts?.featMap instanceof Map ? opts.featMap : null;
  const red = {};

  // Single indexed batch load of feature states when featMap wasn't pre-supplied (O(1) PK range scan)
  if (!featMap && (needReward || needDaily || needActivities)) {
    featMap = new Map();
    const wanted = [];
    if (needReward) wanted.push("reward_center");
    if (needDaily) wanted.push("daily_tasks", "player_vit_dinner");
    if (needActivities) {
      wanted.push(
        "player_vit_dinner",
        "month_sign",
        "vip_welfare",
        "lv_plan",
        "trial_diamonds",
        "login_tracker",
        "event_card",
        "player_charge",
        "success_target",
        "v600_timed_buf",
        "v600_score_new",
        "timed_recruit",
        "timed_recruit_82",
        "timed_recruit_83",
        "timed_recruit_84",
        "timed_recruit_85",
        "timed_recruit_86",
        "timed_charge_gift",
        "timed_charge",
        "timed_daylogin",
        "timed_xssb",
        "hero_recruit",
        "pvp",
        "bddinfo",
        "zcsf",
        "boss",
        "explore",
        "mystery_shop",
        "team_battle",
        "secret_treasure"
      );
    }
    const uniq = [...new Set(wanted)];
    if (uniq.length > 0) {
      const ph = uniq.map(() => "?").join(",");
      for (const r of conn
        .execute(
          `SELECT feature, data_json FROM player_feature_state WHERE player_id = ? AND feature IN (${ph})`,
          [playerId, ...uniq]
        )
        .fetchall()) {
        const fKey = String(r.feature ?? r[0] ?? "");
        const fJson = r.data_json ?? r[1] ?? "";
        if (fKey) featMap.set(fKey, fJson);
      }
    }
  }
  const getFeatState = (name) => {
    if (!featMap || !featMap.has(name)) return null;
    return safeParseJson(featMap.get(name), null);
  };

  if (includeEquip) {
    const cur = conn.cursor();
    const equipped = new Set();
    for (const s of cur
      .execute(
        "SELECT weapon_id, helmet_id, clothes_id, necklace_id FROM player_slots WHERE player_id = ?",
        [playerId]
      )
      .fetchall()) {
      for (const c of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
        if (s[c]) equipped.add(s[c]);
      }
    }

    let q1Cnt = 0;
    const eqList = Array.isArray(opts?.eqRows)
      ? opts.eqRows
      : cur.execute("SELECT id, equip_model_id, step, stack_num FROM player_equips WHERE player_id = ?", [playerId]).fetchall();
    for (const e of eqList) {
      if (equipped.has(e.id) || (e.step || 0) > 0) continue;
      const em = EQUIP_MODELS[Math.trunc(Number(e.equip_model_id))] || {};
      if (Math.trunc(Number(em.colorLV ?? 0)) === 1) {
        q1Cnt += normStackNum(e.stack_num, 1);
        if (q1Cnt >= 5) break;
      }
    }
    if (q1Cnt >= 5) red["1400"] = 1;
  }

  if (needReward) {
    let hasRow = false;
    let rawJson = "";
    if (featMap) {
      hasRow = featMap.has("reward_center");
      rawJson = featMap.get("reward_center") || "";
    } else {
      const rewardRow = conn
        .execute(
          "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'reward_center'",
          [playerId]
        )
        .fetchone();
      if (rewardRow) {
        hasRow = true;
        rawJson = rewardRow.data_json ?? rewardRow[0] ?? "";
      }
    }
    if (!hasRow) {
      red["2400"] = 1;
    } else {
      // O(1) non-empty JSON array check avoids JSON.parse on 150KB+ reward_center on every RPC
      const trimmed = String(rawJson || "").trim();
      let hasLocalRewards = false;
      if (trimmed.startsWith("[{")) {
        hasLocalRewards = true;
      } else if (trimmed && trimmed !== "[]") {
        const rewardState = safeParseJson(trimmed, null);
        hasLocalRewards = Array.isArray(rewardState) && rewardState.length > 0;
      }
      if (hasLocalRewards || admin_engine.hasPendingGlobalRewards(conn, playerId)) {
        red["2400"] = 1;
      }
    }
  }

  if (needDaily) {
    try {
      let dailyRaw = null;
      if (featMap) {
        dailyRaw = featMap.has("daily_tasks") ? featMap.get("daily_tasks") : null;
      } else {
        const dailyRow = conn
          .execute(
            "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'daily_tasks'",
            [playerId]
          )
          .fetchone();
        if (dailyRow) dailyRaw = dailyRow.data_json ?? dailyRow[0] ?? null;
      }
      if (dailyRaw) {
        const dailyState = safeParseJson(dailyRaw, null);
        if (dailyState && typeof dailyState === "object") {
          const nowDay = Math.floor((nowTs() + 25200) / 86400);
          if (Number(dailyState.Day) === nowDay) {
            const hasClaimableTask = Array.isArray(dailyState.TasksInfo) &&
              dailyState.TasksInfo.some((t) => Boolean(t?.CanDrawCredit));
            const totalCred = Math.max(0, Number(dailyState.TotalCredit ?? 0));
            const hasClaimableChest = Array.isArray(dailyState.RewardInfo) &&
              dailyState.RewardInfo.some(
                (c) => Number(c?.Status ?? 0) === 1 || (Number(c?.Status ?? 0) === 0 && totalCred >= Number(c?.NeedCredit ?? 999999))
              );
            if (hasClaimableTask || hasClaimableChest) {
              red["3000"] = 1;
            }
          }
        }
      }
      // Tiệc Thể Lực (eExtraActivityDinner = 2706): active during VN UTC+7 windows 12-14h, 18-20h, 21-23h
      const nowSec = Math.floor(nowTs());
      const vnDay = Math.floor((nowSec + 25200) / 86400);
      const vnSec = ((nowSec + 25200) % 86400 + 86400) % 86400;
      const dinnerSlot =
        vnSec >= 12 * 3600 && vnSec < 14 * 3600 ? 1
        : vnSec >= 18 * 3600 && vnSec < 20 * 3600 ? 2
        : vnSec >= 21 * 3600 && vnSec < 23 * 3600 ? 3
        : 0;
      if (dinnerSlot > 0) {
        const dState = getFeatState("player_vit_dinner");
        const claimedSameDay =
          dState &&
          Number(dState.Day) === vnDay &&
          Array.isArray(dState.ClaimedSlots) &&
          dState.ClaimedSlots.includes(dinnerSlot);
        red["2706"] = claimedSameDay ? 0 : 1;
      } else {
        red["2706"] = 0;
      }
    } catch {
      // ignore daily_tasks / dinner red dot error
    }
  }

  if (needActivities) {
    try {
      const nowSec = Math.floor(nowTs());
      const vnDate = new Date((nowSec + 25200) * 1000);
      const vnY = vnDate.getUTCFullYear();
      const vnM = vnDate.getUTCMonth() + 1;
      const vnDayOfMonth = vnDate.getUTCDate();
      const monthKey = `${vnY}-${String(vnM).padStart(2, "0")}`;
      const todayUtc = Math.floor(nowSec / 86400);

      const pRow = conn.execute("SELECT lv, vip, fap, star_count FROM players WHERE player_id = ?", [playerId]).fetchone();
      const pLv = Math.max(1, Number(pRow?.lv ?? pRow?.[0] ?? 1));
      const pVip = Math.max(0, Number(pRow?.vip ?? pRow?.[1] ?? 0));
      const pFap = Math.max(0, Number(pRow?.fap ?? pRow?.[2] ?? 0));
      const pStars = Math.max(0, Number(pRow?.star_count ?? pRow?.[3] ?? 0));

      // 1. Điểm Danh Tháng (2712): hôm nay (VN) chưa điểm danh
      const msState = getFeatState("month_sign");
      const msClaimedToday =
        msState &&
        String(msState.MonthKey || "") === monthKey &&
        Array.isArray(msState.ClaimedDays) &&
        msState.ClaimedDays.includes(vnDayOfMonth);
      red["2712"] = msClaimedToday ? 0 : 1;

      // 2. Phúc Lợi Hội Viên (2704): quà VIP hàng ngày chưa nhận (reset 00:00 VN UTC+7)
      const vipState = getFeatState("vip_welfare");
      const vipTodayVn = Math.floor((nowSec + 7 * 3600) / 86400);
      red["2704"] = vipState && Number(vipState.LastDay ?? -1) === vipTodayVn ? 0 : 1;

      // Thẻ tháng: quà ngày chưa nhận hoặc rương tuần có thể nhận
      const cardState = getFeatState("event_card");
      const today = vipTodayVn;
      const thisWeek = Math.floor((today + 3) / 7);
      const dailyDay = (c) => Number(c.DailyVnDay ?? Number(c.DailyDay ?? -2) + 1);
      const weeklyWeek = (c) => Number(c.WeeklyVnWeek ?? Number(c.WeeklyWeek ?? -2) + 1);
      const streakDays = (c) => (dailyDay(c) < today - 1 ? 0 : Number(c.ContinuousDays ?? 0));
      const canDrawWeekly = (c) =>
        streakDays(c) >= 6 &&
        (c.WeeklyVnDay != null ? true : weeklyWeek(c) < thisWeek);
      for (const cid of [1, 2]) {
        const card = cardState?.Cards?.[String(cid)];
        const active = Number(card?.ExpireTime ?? 0) > nowSec;
        const canDraw = active && (dailyDay(card || {}) < today || canDrawWeekly(card || {}));
        red[String(6600 + cid)] = canDraw ? 1 : 0;
      }

      // 3. Quỹ Đầu Tư (2703): VIP >= 11 (hoặc đã mở) & có mốc cấp chưa nhận
      const lvPlanState = getFeatState("lv_plan");
      const lvPlanOpened = Boolean(lvPlanState?.Opened) || pVip >= 11;
      const lvPlanClaimed = new Set(Array.isArray(lvPlanState?.Claimed) ? lvPlanState.Claimed.map(Number) : []);
      const lvPlanTiers = [10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
      const hasLvPlan = lvPlanOpened && lvPlanTiers.some((reqLv) => pLv >= reqLv && !lvPlanClaimed.has(reqLv));
      red["2703"] = hasLvPlan ? 1 : 0;

      // 4. HĐ Đặc Sắc (2700 — icon cha): sáng nếu bất kỳ tab con nào có quà
      red["2700"] = (red["2706"] === 1 || red["2712"] === 1 || red["2704"] === 1 || red["2703"] === 1) ? 1 : 0;
      if (feature2027On()) {
        red["7703"] = comebackRedDot(conn, playerId);
        red["12003"] = guildWeekRedDot(conn, playerId);
        red["12002"] = worldBossRedDot(conn, playerId);
      }
      const bpDot = battlePassRedDot(conn, playerId); // Chấm đỏ Chiến Lệnh
      if (bpDot !== null) red[BATTLE_PASS_RED_ID] = bpDot;
      Object.assign(red, friendRedDot(conn, playerId)); // Lời mời kết bạn đang chờ

      // 5. Nạp Lần Đầu (3100 — FirstRecharge)
      const fcState = getFeatState("player_charge");
      const fcCharge = Math.max(0, Number(fcState?.ChargeNum ?? 0));
      const fcDrawn = new Set(Array.isArray(fcState?.DrawNums) ? fcState.DrawNums.map(Number) : []);
      const hasFirstRecharge = [6, 30, 98].some((tier) => fcCharge >= tier && !fcDrawn.has(tier));
      red["3100"] = hasFirstRecharge ? 1 : 0;

      // 6. Vạn Kim Cương (8200 — ShiWanYuanBao)
      const swState = getFeatState("trial_diamonds");
      const loginTr = getFeatState("login_tracker");
      const swLoginDays = Math.max(1, Number(swState?.LoginDays ?? 0), Number(loginTr?.TotalDays ?? 1));
      const swClaimed = new Set(Array.isArray(swState?.ClaimedDays) ? swState.ClaimedDays.map(Number) : []);
      const swDays = [
        1, 2, 3, 4, 5, 6, 7, 9, 12, 16, 20, 25, 30, 40, 50, 60, 75, 90,
        105, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400,
      ];
      red["8200"] = swDays.some((d) => d <= swLoginDays && (!kc2027On() || d <= 30 || pVip >= 4) && !swClaimed.has(d)) ? 1 : 0;

      if (shopNewOn()) {
        // 7. Thành Tích (4900): quà theo bậc và mốc quà cũ trong từng huy hiệu
        red["4900"] = achievementRedDot(conn, playerId) ? 1 : 0;
      } else {
      // 7. Quà Thành Tích (4900 — SuccessTarget): check real claimable milestones (short-circuits O(1) on first match)
      const stState = getFeatState("success_target");
      const claimedMap = (stState?.ClaimedMap && typeof stState.ClaimedMap === "object") ? stState.ClaimedMap : {};
      const getStClaimedSet = (tid) => {
        const arr = claimedMap[String(tid)];
        if (!Array.isArray(arr) || arr.length === 0) return null;
        return new Set(arr.map((n) => Math.trunc(Number(n) || 0)).filter((n) => n > 0));
      };
      const hasStClaimableScalar = (tid, reachedNum) => {
        const conds = apk_full_parity_engine.get_success_target_conditions(tid);
        if (!conds || conds.length === 0) return false;
        const cSet = getStClaimedSet(tid);
        for (const c of conds) {
          if (reachedNum >= c.cond1 && (!cSet || !cSet.has(c.sequence))) return true;
        }
        return false;
      };
      let hasSuccessTarget = false;
      const stLoginDays = Math.max(1, Number(loginTr?.TotalDays ?? 1));
      const stRec = getFeatState("hero_recruit") || {};
      const stRecPulls = Math.max(0, Number(stRec.TotalPulls ?? 0));
      const stPvp = getFeatState("pvp") || {};
      const stPvpFights = Math.max(Number(stPvp.FightCount ?? 0), Number(stPvp.TotalFights ?? 0), Number(stPvp.WinCount ?? 0));
      const stPvpWins = Math.max(Number(stPvp.WinCount ?? 0), Number(stPvp.TotalWins ?? 0));
      const stBdd = getFeatState("bddinfo") || {};
      const stBddStars = Math.max(Number(stBdd.TotalStar ?? 0), Number(stBdd.HistoryMaxStar ?? 0), Number(stBdd.StarCount ?? 0));
      const stZcsf = getFeatState("zcsf") || {};
      const stZcsfTotal = Math.max(Number(stZcsf.TotalZcNum ?? 0), Number(stZcsf.ZcNum ?? 0));
      const stBoss = getFeatState("boss") || {};
      const stBossFights = Math.max(Number(stBoss.FightCount ?? 0), Number(stBoss.TotalFights ?? 0));
      const stBossScore = Math.max(Number(stBoss.Score ?? 0), Number(stBoss.TotalScore ?? 0));
      const stExplore = getFeatState("explore") || {};
      const stExploreCnt = Math.max(Number(stExplore.TotalCount ?? 0), Number(stExplore.ExploreCount ?? 0));
      const stMyst = getFeatState("mystery_shop") || {};
      const stMystRef = Math.max(Number(stMyst.TotalRefresh ?? 0), Number(stMyst.RefreshCount ?? 0));
      const stDaily = getFeatState("daily_tasks") || {};
      const stDailyProg = (stDaily.Progress && typeof stDaily.Progress === "object") ? stDaily.Progress : {};
      const stTeam = getFeatState("team_battle") || {};
      const stTeamCnt = Math.max(Number(stDailyProg["18"] ?? 0), Number(stTeam.FightCount ?? 0));
      const stSec = getFeatState("secret_treasure") || {};
      const stSecFights = Math.max(Number(stSec.FightCount ?? 0), Number(stDailyProg["20"] ?? 0));
      const stSecDmg = Math.max(Number(stSec.MaxDamage ?? 0), pFap);

      // Fast pass: check zero-extra-query scalar targets first (short-circuits immediately on first claimable)
      const scalarTargets = [
        [2, pLv],
        [3, stLoginDays],
        [31, pFap],
        [9, pStars],
        [4, stRecPulls],
        [11, stPvpFights],
        [13, stPvpWins],
        [16, stMystRef],
        [17, stBossFights],
        [18, stBddStars],
        [22, Math.max(pLv, stRecPulls)],
        [23, Math.max(stLoginDays * 5, Math.floor(pLv / 2))],
        [24, Math.max(stLoginDays * 5, Math.floor(pLv / 2))],
        [25, stZcsfTotal],
        [26, stSecFights],
        [27, stTeamCnt],
        [32, Math.max(pLv, stRecPulls)],
        [33, stSecDmg],
        [35, stBossScore],
        [36, stExploreCnt],
      ];
      for (const [tid, val] of scalarTargets) {
        if (hasStClaimableScalar(tid, val)) {
          hasSuccessTarget = true;
          break;
        }
      }
      // Fallback pass: only hit chapter/equip/hero/treasure tables if all scalar milestones were already claimed
      if (!hasSuccessTarget) {
        const chRow = conn.execute(
          "SELECT COALESCE(MAX(chapter_id), 10) FROM player_chapters WHERE player_id = ? AND chapter_id >= 11 AND chapter_id < 100 AND star_count > 0",
          [playerId]
        ).fetchone();
        const maxClearedCh = Math.max(0, Number(chRow?.[0] ?? 10) - 10);
        if (hasStClaimableScalar(1, maxClearedCh)) {
          hasSuccessTarget = true;
        }
      }
      if (!hasSuccessTarget) {
        const eliteState = getFeatState("elite_battle");
        let maxEliteCh = 0;
        for (const n of Array.isArray(eliteState?.NodeList) ? eliteState.NodeList : []) {
          if (Number(n?.Flag ?? 0) >= 2) {
            const ch = Number(n?.NodeModelId ?? 10) - 10;
            if (Number.isFinite(ch) && ch > maxEliteCh) maxEliteCh = ch;
          }
        }
        if (hasStClaimableScalar(14, maxEliteCh)) {
          hasSuccessTarget = true;
        }
      }
      if (!hasSuccessTarget) {
        const treasureCnt = Number(conn.execute("SELECT COUNT(*) FROM player_treasures WHERE player_id = ?", [playerId]).fetchone()?.[0] ?? 0);
        if (hasStClaimableScalar(10, treasureCnt)) {
          hasSuccessTarget = true;
        }
      }
      if (!hasSuccessTarget) {
        const stEqRows = conn.execute("SELECT equip_model_id, lv, step FROM player_equips WHERE player_id = ?", [playerId]).fetchall();
        let maxW = 0, maxH = 0, maxA = 0, maxN = 0, totEqStep = 0;
        for (const eq of stEqRows) {
          const mid = Math.trunc(Number(eq.equip_model_id ?? eq[0] ?? 0));
          const elv = Math.trunc(Number(eq.lv ?? eq[1] ?? 1));
          const estep = Math.trunc(Number(eq.step ?? eq[2] ?? 0));
          totEqStep += estep;
          const prefix = Math.floor(mid / 10000);
          if (prefix === 1301) maxW = Math.max(maxW, elv);
          else if (prefix === 1302) maxH = Math.max(maxH, elv);
          else if (prefix === 1303) maxA = Math.max(maxA, elv);
          else if (prefix === 1304) maxN = Math.max(maxN, elv);
        }
        const eqScalars = [
          [34, totEqStep],
          [37, maxW],
          [38, maxH],
          [39, maxA],
          [40, maxN],
          [41, Math.max(maxW, maxH, maxA, maxN)],
        ];
        for (const [tid, val] of eqScalars) {
          if (hasStClaimableScalar(tid, val)) {
            hasSuccessTarget = true;
            break;
          }
        }
        if (!hasSuccessTarget) {
          // tid 5: cond1 equips at lv >= cond2
          const c5 = apk_full_parity_engine.get_success_target_conditions(5);
          const s5 = getStClaimedSet(5);
          for (const c of c5) {
            if (s5 && s5.has(c.sequence)) continue;
            const reqLv = Math.max(1, c.cond2 || 1);
            let cnt = 0;
            for (const eq of stEqRows) {
              if (Math.trunc(Number(eq.lv ?? eq[1] ?? 1)) >= reqLv) cnt++;
            }
            if (cnt >= c.cond1) { hasSuccessTarget = true; break; }
          }
        }
        if (!hasSuccessTarget) {
          // tid 19: 4 equips at step >= cond1
          const c19 = apk_full_parity_engine.get_success_target_conditions(19);
          const s19 = getStClaimedSet(19);
          for (const c of c19) {
            if (s19 && s19.has(c.sequence)) continue;
            let cnt = 0;
            for (const eq of stEqRows) {
              if (Math.trunc(Number(eq.step ?? eq[2] ?? 0)) >= c.cond1) cnt++;
            }
            if (cnt >= 4) { hasSuccessTarget = true; break; }
          }
        }
      }
      if (!hasSuccessTarget) {
        const heroRows = conn.execute("SELECT id, lv, step FROM player_heroes WHERE player_id = ?", [playerId]).fetchall();
        const slotRows = conn.execute("SELECT hero_id FROM player_slots WHERE player_id = ?", [playerId]).fetchall();
        const heroMap = new Map(heroRows.map((h) => [String(h.id ?? h[0]), { lv: Math.trunc(Number(h.lv ?? h[1] ?? 1)), step: Math.trunc(Number(h.step ?? h[2] ?? 0)) }]));
        const slotted = slotRows.map((s) => heroMap.get(String(s.hero_id ?? s[0] ?? ""))).filter(Boolean);
        const totSlotLv = slotted.reduce((acc, h) => acc + h.lv, 0);
        if (hasStClaimableScalar(7, slotted.length) || hasStClaimableScalar(8, slotted.length) || hasStClaimableScalar(15, totSlotLv)) {
          hasSuccessTarget = true;
        }
        if (!hasSuccessTarget) {
          const c6 = apk_full_parity_engine.get_success_target_conditions(6);
          const s6 = getStClaimedSet(6);
          for (const c of c6) {
            if (s6 && s6.has(c.sequence)) continue;
            const reqStep = Math.max(0, c.cond2 || 1);
            let cnt = 0;
            for (const h of slotted) { if (h.step >= reqStep) cnt++; }
            if (cnt >= c.cond1) { hasSuccessTarget = true; break; }
          }
        }
        if (!hasSuccessTarget) {
          const c29 = apk_full_parity_engine.get_success_target_conditions(29);
          const s29 = getStClaimedSet(29);
          for (const c of c29) {
            if (s29 && s29.has(c.sequence)) continue;
            const reqLv = Math.max(1, c.cond2 || c.cond1 || 1);
            let cnt = 0;
            for (const h of slotted) { if (h.lv >= reqLv) cnt++; }
            if (cnt >= Math.max(1, c.cond1)) { hasSuccessTarget = true; break; }
          }
        }
      }
      red["4900"] = hasSuccessTarget ? 1 : 0;
      }

      // 8. Thưởng Năng Động (10701 & 10702 — ActiveFeedback)
      const afState = getFeatState("v600_timed_buf");
      let hasActiveFeedback = false;
      if (!afState) {
        // Default state gives 30/60/120 online milestones ready to claim
        hasActiveFeedback = true;
      } else if (Array.isArray(afState.Info)) {
        const relList = Array.isArray(afState.Relation) && afState.Relation.length > 0
          ? afState.Relation
          : [{ BufId: 1, Online: 30 }, { BufId: 2, Online: 60 }, { BufId: 3, Online: 120 }];
        for (const entry of afState.Info) {
          const onlineMin = Number(entry?.Online ?? 0);
          const claimedSet = new Set(
            String(entry?.RewardId || "")
              .split(",")
              .map((s) => Number(s.trim()))
              .filter((n) => n > 0)
          );
          if (relList.some((r) => onlineMin >= Number(r?.Online ?? 30) && !claimedSet.has(Number(r?.BufId ?? 0)))) {
            hasActiveFeedback = true;
            break;
          }
        }
      }
      red["10701"] = hasActiveFeedback ? 1 : 0;
      red["10702"] = hasActiveFeedback ? 1 : 0;

      // 9. BXH Điểm (11201 — IntegralRanking)
      const irState = getFeatState("v600_score_new");
      let hasIntegralBox = false;
      if (!irState) {
        // Default initial Score=500 qualifies for starter score boxes
        hasIntegralBox = true;
      } else {
        const curScore = Math.max(0, Number(irState?.Info?.Score ?? 0));
        const claimedBoxes = new Set(
          String(irState?.Info?.Reward || "")
            .split(",")
            .map((s) => Number(s.trim()))
            .filter((n) => n > 0)
        );
        const boxes = Array.isArray(irState.Reward) && irState.Reward.length > 0
          ? irState.Reward
          : [{ Id: 1, NeedScore: 100 }, { Id: 2, NeedScore: 300 }, { Id: 3, NeedScore: 500 }];
        hasIntegralBox = boxes.some((b) => {
          const bid = Number(b?.Id ?? b?.ID ?? 0);
          const need = Number(b?.NeedScore ?? b?.Score ?? 999999);
          return bid > 0 && curScore >= need && !claimedBoxes.has(bid);
        });
      }
      red["11201"] = hasIntegralBox ? 1 : 0;

      // 10. KM Tướng (9300 — TimedRecruit): free draw ready (CooledTime <= now) or unclaimed Red Hero (DrawGoldHero === 0)
      const activeOpen = admin_engine.getActiveTimedActivityOpenInfo(conn) || {};
      const activeRecruits = Array.isArray(activeOpen[9300]) ? activeOpen[9300] : [];
      let hasRecruitRed = false;
      for (const recEv of activeRecruits) {
        const enumId = Number(recEv?.ExtraInfo?.ActivityEnumId ?? 81);
        const fKey = enumId === 81 ? "timed_recruit" : `timed_recruit_${enumId}`;
        const rSt = getFeatState(fKey);
        if (!rSt) {
          // Brand new banner has initial free draw (CooledTime = 0 <= now)
          hasRecruitRed = true;
          break;
        }
        if (Number(rSt.CooledTime ?? 0) <= nowSec || Number(rSt.DrawGoldHero ?? 1) === 0) {
          hasRecruitRed = true;
          break;
        }
      }
      red["9300"] = hasRecruitRed ? 1 : 0;

      // 11. Ngày Lễ (6300) / Sự Kiện Chung (6400) / Sự Kiện Giờ Vàng (4400)
      const tcState = getFeatState("timed_charge") || {};
      const accumClaimed = new Set(Array.isArray(tcState.AccumClaimed) ? tcState.AccumClaimed.map(Number) : []);
      const loginDaysTotal = Math.max(1, Number(tcState.AccumDays ?? 0), Number(loginTr?.TotalDays ?? 1));
      const hasTimedLoginClaim = [1, 2, 3, 4, 5, 6, 7].some((d) => d <= loginDaysTotal && !accumClaimed.has(d));

      const tcgState = getFeatState("timed_charge_gift");
      let hasTcgClaim = false;
      if (tcgState && tcgState.QualCounts && typeof tcgState.QualCounts === "object") {
        const tcgTodayVn = Math.floor((nowSec + 25200) / 86400);
        if (Number(tcgState.LastResetDay ?? -1) === tcgTodayVn) {
          const claimedIds = new Set(Array.isArray(tcgState.ClaimedIds) ? tcgState.ClaimedIds.map(Number) : []);
          const tierOptIds = {
            6: [601, 602, 603],
            30: [3001, 3002, 3003],
            98: [9801, 9802, 9803],
            198: [19801, 19802, 19803],
            328: [32801, 32802, 32803],
            648: [64801, 64802, 64803],
          };
          for (const [tierStr, optIds] of Object.entries(tierOptIds)) {
            const qual = Math.max(0, Number(tcgState.QualCounts[tierStr] ?? 0));
            const claimedCnt = optIds.filter((oid) => claimedIds.has(oid)).length;
            if (qual > claimedCnt && claimedCnt < optIds.length) {
              hasTcgClaim = true;
              break;
            }
          }
        }
      }
      let hasTimedChargeClaim = false;
      if (tcState) {
        const daysProgress = Math.max(0, Number(tcState.ChargeDays ?? 0));
        const daysClaimed = new Set(Array.isArray(tcState.DaysClaimed) ? tcState.DaysClaimed.map(Number) : []);
        if ([1, 2, 3, 5].some((t) => daysProgress >= t && !daysClaimed.has(t))) {
          hasTimedChargeClaim = true;
        }
        if (!hasTimedChargeClaim) {
          const chargeEvents = getFeatState("player_charge_events");
          const singleAmounts = singlePaidAmountsVnd(chargeEvents);
          const singleClaimed = new Set(Array.isArray(tcState.SingleClaimedIds) ? tcState.SingleClaimedIds : []);
          const totalProgress = paidTotalVnd(chargeEvents);
          const totalClaimed = new Set(Array.isArray(tcState.TotalClaimed) ? tcState.TotalClaimed : []);
          hasTimedChargeClaim = rewardTable(conn, "charge.single", {})
            .some((t) => singleAmounts.includes(tierVnd(t.Id)) && !singleClaimed.has(t.Id))
            || rewardTable(conn, "charge.total", {})
              .some((t) => totalProgress >= tierVnd(t.Id) && !totalClaimed.has(t.Id));
        }
      }
      const hasAnyHolidayClaim = hasTimedLoginClaim || hasTcgClaim || hasTimedChargeClaim;
      const activeOpenKeys = activeOpen && typeof activeOpen === "object"
        ? Object.keys(activeOpen).filter((k) => Array.isArray(activeOpen[k]) && activeOpen[k].length > 0).map(Number)
        : [];
      const hasOpen6300 = activeOpenKeys.some((n) => n === 6300 || (n >= 6301 && n <= 6399));
      const hasOpen6400 = activeOpenKeys.some((n) => n === 6400 || (n >= 6401 && n <= 6499));
      const hasOpen4400 = activeOpenKeys.some((n) => n === 4400 || (n >= 4401 && n <= 4499));
      const hasOpen4410 = activeOpenKeys.includes(4410);
      const xssbState = hasOpen4410 ? getFeatState("timed_xssb") : null;
      red["4410"] = hasOpen4410 && (
        temp_unlimited_config.is_unlimited() ||
        !xssbState ||
        Number(xssbState.FreeDate ?? 0) <= Math.floor(nowTs())
      ) ? 1 : 0;
      red["6300"] = hasOpen6300 && hasAnyHolidayClaim ? 1 : 0;
      red["6400"] = hasOpen6400 && hasAnyHolidayClaim ? 1 : 0;
      red["4400"] = hasOpen4400 && hasAnyHolidayClaim ? 1 : 0;
    } catch {
      // ignore activity red dot error
    }
  }
  try {
    const lvRow = conn.execute("SELECT lv FROM players WHERE player_id = ?", [playerId]).fetchone();
    const pLv = Math.trunc(Number(lvRow?.lv ?? lvRow?.[0] ?? 0));
    if (pLv >= 26) red["4300"] = -1;
  } catch { /* ignore trader red dot error */ }
  try {
    if (noel_lamps.getNoelWindow(conn)) {
      const noel = noel_lamps.buildNoelTaskList(conn, playerId, {});
      if (noel?.loginTouched) noel_lamps.saveNoelState(conn, playerId, noel.state); // tính ngày đăng nhập Noel
      const claimable = noel && Array.isArray(noel.tasks) ? noel.tasks.filter((t) => Number(t.status) === 1).length : 0;
      red["4700"] = claimable > 0 ? 1 : 0;
      if (claimable > 0) red["4400"] = 1;
    }
  } catch { /* ignore noel red dot error */ }
  return red;
}

const VIT_CD = 360;
const STA_CD = 900;

export function applyVitStaRegen(conn, playerId, nowSec) {
  let changed = false;
  try {
    if (temp_unlimited_config.is_unlimited()) return;
    const row = conn.execute(
      "SELECT vit, vit_max, sta, sta_max FROM players WHERE player_id = ?",
      [playerId]
    ).fetchone();
    if (!row) return;

    const maxVit = row.vit_max >= 99999 ? 200 : Number(row.vit_max);
    const maxSta = row.sta_max >= 99999 ? 20 : Number(row.sta_max);
    const state = mp.loadSharedState(conn, playerId, "vit_regen", () => ({}));
    const nextState = { ...state };
    const updates = [];
    const values = [];

    // Mỗi chỉ số được hồi theo số chu kỳ đã trôi qua, với mốc riêng và giới hạn tối đa.
    for (const [column, field, max, cd] of [
      ["vit", "VitAt", maxVit, VIT_CD],
      ["sta", "StaAt", maxSta, STA_CD],
    ]) {
      const current = Number(row[column]);
      const at = Number(state[field]);
      if (!at || at > nowSec || current >= max) {
        nextState[field] = nowSec;
        continue;
      }

      const gained = Math.floor((nowSec - at) / cd);
      if (gained > 0) {
        const next = Math.min(max, current + gained);
        updates.push(`${column} = ?`);
        values.push(next);
        nextState[field] = next >= max ? nowSec : at + gained * cd;
      }
    }

    if (updates.length > 0) {
      conn.execute(`UPDATE players SET ${updates.join(", ")} WHERE player_id = ?`, [
        ...values,
        playerId,
      ]);
      changed = true;
    }
    if (nextState.VitAt !== state.VitAt || nextState.StaAt !== state.StaAt) {
      mp.saveSharedState(conn, playerId, "vit_regen", nextState);
    }
    return { changed, vitNextRecoverTime: nextState.VitAt + VIT_CD };
  } catch {
    return { changed };
  }
}

export function getPlayerFullInit(conn, playerId, opts = {}) {
  const cur = conn.cursor();
  let pRow = cur.execute("SELECT * FROM players WHERE player_id = ?", [playerId]).fetchone();
  if (!pRow) return {};

  // Hồi VIT và STA trước khi dùng dữ liệu người chơi, rồi đọc lại nếu chỉ số đã tăng.
  const regen = applyVitStaRegen(conn, playerId, Math.floor(Date.now() / 1000));
  if (regen?.changed) {
    pRow = cur.execute("SELECT * FROM players WHERE player_id = ?", [playerId]).fetchone();
  }

  temp_unlimited_config.ensure_player_unlimited(conn, playerId);
  if (opts.compact === true) {
    try {
      compactPlayerBags(conn, playerId);
    } catch {
      // non-fatal bag compaction on login
    }
  }
  checkLevelUp(conn, playerId, 0);
  pRow = cur.execute("SELECT * FROM players WHERE player_id = ?", [playerId]).fetchone();
  let pDict = { ...pRow };

  const [protoChanged] = apk_story_fap_engine.sync_protagonist_for_star_id(
    conn,
    playerId,
    Math.trunc(Number(pDict.star_id || 0)),
    HERO_MODELS
  );
  // Single batch query for all player_feature_state rows (eliminates ~24 separate SELECTs)
  const featMap = new Map();
  for (const fr of cur
    .execute("SELECT feature, data_json FROM player_feature_state WHERE player_id = ?", [playerId])
    .fetchall()) {
    featMap.set(String(fr.feature ?? fr[0]), fr.data_json ?? fr[1] ?? "");
  }

  const slotPropsRaw = featMap.get("slot_props");
  const slotPropsCached = slotPropsRaw ? safeParseJson(slotPropsRaw, {}) : {};
  const needSlotRecalc =
    protoChanged ||
    !Number.isFinite(Number(pDict.fap)) ||
    Number(pDict.fap || 0) <= 0 ||
    Math.trunc(Number(slotPropsCached?._v ?? 0)) !== apk_story_fap_engine.SLOT_PROPS_SCHEMA_VERSION;
  if (needSlotRecalc) {
    recalcPlayerSlots(conn, playerId);
    pRow = cur.execute("SELECT * FROM players WHERE player_id = ?", [playerId]).fetchone();
    pDict = { ...pRow };
    const refreshedSp = cur
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'slot_props'", [playerId])
      .fetchone();
    if (refreshedSp) featMap.set("slot_props", refreshedSp.data_json ?? refreshedSp[0] ?? "");
  }

  const guideRows = cur
    .execute("SELECT guide_id, ordinal FROM player_guides WHERE player_id = ?", [playerId])
    .fetchall();
  const guides = Object.fromEntries(guideRows.map((row) => [String(row.guide_id), row.ordinal]));

  const unlimitedVal = temp_unlimited_config.is_unlimited()
    ? temp_unlimited_config.UNLIMITED_CURRENCY
    : 0;
  const now = nowTs();

  const { guild: playerGuild } = mp.getPlayerGuild(conn, playerId, pDict.server_id);
  const playerGuildId = playerGuild ? String(playerGuild.Id || EMPTY_ENTITY_ID) : EMPTY_ENTITY_ID;
  const playerGuildName = playerGuild ? String(playerGuild.Name || "") : "";

  const readFeatureJson = (feat, fallback) => {
    const raw = featMap.get(feat);
    return raw ? safeParseJson(raw, fallback) : fallback;
  };

  // Safe Pet 1.0 -> Pet 2.0 auto-migration (idempotent, preserves legacy backup)
  const petStateV2 = migratePlayerPetsV2(conn, playerId);
  if (petStateV2 && typeof petStateV2 === "object") {
    featMap.set("pet", JSON.stringify(petStateV2));
  }
  const v600Wallet = readFeatureJson("v600_wallet", {}) || {};
  const demonState = readFeatureJson("v600_demon", {}) || {};
  const demonHeroes = demonState.Heroes && typeof demonState.Heroes === "object" ? demonState.Heroes : {};
  const warfareState = readFeatureJson("v600_warfare", {}) || {};
  const warfareHeroes = warfareState.Heroes && typeof warfareState.Heroes === "object" ? warfareState.Heroes : {};
  const zhenjueState = readFeatureJson("v600_zhenjue", { Items: [] }) || { Items: [] };
  const chipState = readFeatureJson("v600_chips", { Chips: [] }) || { Chips: [] };
  const demonFashionState = readFeatureJson("v600_demon_fashions", { Items: [] }) || { Items: [] };
  const godindiaState = readFeatureJson("v600_godindia", { Big: [], Small: [] }) || { Big: [], Small: [] };
  if (Array.isArray(godindiaState.Big) && godindiaState.Big.length > 0) {
    const fallbackTals = ["10020350", "10030300", "10040300", "10050350", "10060250"];
    let giTalRepaired = false;
    for (const big of godindiaState.Big) {
      if (!big || typeof big !== "object") continue;
      const rawTal = String(big.TalIDStr || "").trim();
      if (!rawTal) continue;
      const toks = rawTal.split(",").map((s) => s.trim()).filter(Boolean);
      if (toks.some((t) => Math.trunc(Number(t) || 0) < 10000)) {
        const bLv = Math.max(1, Math.trunc(Number(big.Lv) || 1));
        const unlockedCnt = bLv >= 60 ? 5 : bLv >= 50 ? 4 : bLv >= 40 ? 3 : bLv >= 30 ? 2 : bLv >= 20 ? 1 : 0;
        big.TalIDStr = unlockedCnt > 0 ? fallbackTals.slice(0, unlockedCnt).join(",") : "";
        giTalRepaired = true;
      }
    }
    if (giTalRepaired) {
      try {
        cur.execute(
          `INSERT INTO player_feature_state (player_id, feature, data_json)
           VALUES (?, 'v600_godindia', ?)
           ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
          [playerId, JSON.stringify(godindiaState)]
        );
        featMap.set("v600_godindia", JSON.stringify(godindiaState));
      } catch (_) {}
    }
  }
  const fashionState = readFeatureJson("fashion", { FashionInfo: [] }) || { FashionInfo: [] };
  const validFashionModels = apk_config_engine._load_items("FashionModel.json") || {};
  const isValidFashionMid = (mid) => mid > 0 && Boolean(validFashionModels[String(mid)] || validFashionModels[mid]);
  const rawFashionList = Array.isArray(fashionState.FashionInfo) ? fashionState.FashionInfo : [];
  const cleanFashionList = rawFashionList.filter((f) => {
    if (f && typeof f === "object") {
      const fm = Math.trunc(Number(f.ModelId ?? f.FashionModelId ?? 0)) || 0;
      return isValidFashionMid(fm);
    }
    return isValidFashionMid(Math.trunc(Number(f || 0)) || 0);
  });
  let resolvedFashionMid = Math.trunc(Number(pDict.fashion_model_id || fashionState.DressModelId || fashionState.FashionModelId || 0)) || 0;
  let fashionDirty = cleanFashionList.length !== rawFashionList.length;
  if (resolvedFashionMid > 0 && !isValidFashionMid(resolvedFashionMid)) {
    // Auto-heal legacy corrupted Fashion.DressUp that stored entity Id (e.g. "870000...") instead of FashionModelId (1901xxxx)
    const rawStr = String(resolvedFashionMid);
    const matched = cleanFashionList.find((f) => f && typeof f === "object" && String(f.Id || "") === rawStr);
    resolvedFashionMid = matched ? (Math.trunc(Number(matched.ModelId ?? matched.FashionModelId ?? 0)) || 0) : 0;
    if (!isValidFashionMid(resolvedFashionMid)) resolvedFashionMid = 0;
    fashionDirty = true;
  }
  if (fashionDirty) {
    fashionState.FashionInfo = cleanFashionList;
    fashionState.DressModelId = resolvedFashionMid;
    fashionState.FashionModelId = resolvedFashionMid;
    try {
      cur.execute("UPDATE players SET fashion_model_id = ? WHERE player_id = ?", [resolvedFashionMid, playerId]);
      cur.execute(
        `INSERT INTO player_feature_state (player_id, feature, data_json)
         VALUES (?, 'fashion', ?)
         ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
        [playerId, JSON.stringify(fashionState)]
      );
    } catch (_) {}
  }
  const upRedState = readFeatureJson("v600_upred", { Step: 0 }) || { Step: 0 };
  const rebornState = readFeatureJson("reborn", { heroes: {} }) || { heroes: {} };
  const rebornHeroes = rebornState.heroes && typeof rebornState.heroes === "object" ? rebornState.heroes : {};

  const resolvedPlayerName = (!pDict.is_new_player && String(pDict.player_name || "").replace(/[\s\u200B-\u200F\uFEFF\u2060]+/g, "") === "")
    ? `Chiến Binh ${String(pDict.player_id || "").slice(-4) || "0001"}`
    : pDict.player_name;

  const chargeState = mp.loadSharedState(conn, playerId, "player_charge_events", () => ({}));
  const v = vipFromVnd(paidTotalVnd(chargeState));
  let vip = pDict.vip;
  if (v > vip) {
    conn.execute("UPDATE players SET vip = ? WHERE player_id = ? AND vip < ?", [v, playerId, v]);
    vip = v;
  }

  const cardState = readFeatureJson("event_card", {});
  const cardsObj = (cardState && cardState.Cards && typeof cardState.Cards === "object") ? cardState.Cards : {};
  let maxCardExpire = 0;
  for (const c of Object.values(cardsObj)) {
    const exp = Number(c && c.ExpireTime) || 0;
    if (exp > maxCardExpire) maxCardExpire = exp;
  }
  const monthCardDays = maxCardExpire > now ? Math.ceil((maxCardExpire - now) / 86400) : 0;

  const playerInfo = {
    PlayerId: pDict.player_id,
    PlayerName: resolvedPlayerName,
    Lv: pDict.lv,
    Exp: pDict.exp,
    EXP: pDict.exp,
    Vip: vip,
    VIP: vip,
    Gold: pDict.gold,
    Diamond: pDict.diamond,
    VIT: pDict.vit,
    VITMaxNum: !temp_unlimited_config.is_unlimited() && Number(pDict.vit_max || 0) >= 99999 ? 200 : pDict.vit_max,
    STA: pDict.sta,
    STAMaxNum: !temp_unlimited_config.is_unlimited() && Number(pDict.sta_max || 0) >= 99999 ? 20 : pDict.sta_max,
    FAP: Math.max(0, Math.trunc(Number(pDict.fap) || 0)),
    HeroEXP: pDict.hero_exp,
    HeroCoin: pDict.hero_coin,
    PVPCoin: pDict.pvp_coin,
    PvpCoin: pDict.pvp_coin,
    Credit: pDict.credit,
    StarId: pDict.star_id,
    StarCount: pDict.star_count,
    Gender: pDict.gender,
    HeadImageId: pDict.head_image_id,
    FashionModelId: resolvedFashionMid,
    IsNewPlayer: pDict.is_new_player,
    StepCountList: guides,
    ...(opts && typeof opts.sessionId === "string" && opts.sessionId.trim()
      ? { Session: opts.sessionId.trim() }
      : {}),
    LastLoginTime: pDict.last_login_time,
    GuildId: playerGuildId,
    GuildName: playerGuildName,
    XYCurCount: pDict.xy_cur_count,
    TowerCount: pDict.tower_count,
    ActivityName: "",
    ActivityPic: "",
    HasDrawSuccessReward: 0,
    IfCharge: 0,
    IsZhiZunFirstCharge: 0,
    MonthCardExpireTime: monthCardDays,
    OpencontestState: 0,
    Merit: unlimitedVal,
    // Dùng mốc VIT vừa tính để trả về thời điểm hồi tiếp theo mà không cần đọc thêm.
    VITNextRecoverTime: regen?.vitNextRecoverTime ?? (now + VIT_CD),
    STANextRecoverTime: now + 900,
    VipEXP: vipProgressVnd(chargeState, vip),
    PVPInterLv: 0,
    IfDisableSendMsg: false,
    RedBagFund: Math.max(unlimitedVal, Math.trunc(Number(v600Wallet.RedBagFund ?? 0))),
    Contribution: 0,
    GDDHCoin: unlimitedVal,
    BossCoin: unlimitedVal,
    GXCoin: unlimitedVal,
    GXExp: 0,
    ZBCoin: unlimitedVal,
    PetCoin: Math.max(unlimitedVal, Math.trunc(Number(v600Wallet.PetCoin ?? 0))),
    PetSoul: Math.max(unlimitedVal, Math.trunc(Number(v600Wallet.PetEXP ?? 0))),
    PetEXP: Math.max(unlimitedVal, Math.trunc(Number(v600Wallet.PetEXP ?? 0))),
    RebornCoin: Math.max(unlimitedVal, Math.trunc(Number(v600Wallet.RebornCoin ?? 0))),
    GodDomainGlory: Math.max(unlimitedVal, Math.trunc(Number(v600Wallet.GodDomainGlory ?? 0))),
    SvipState: Math.trunc(Number(v600Wallet.SvipState ?? 0)),
    UpRedStep: Math.trunc(Number(upRedState.Step ?? 0)),
    IsDefaultName: 0,
    AppErrorLevel: 0,
    MarqueeInterval: 60,
  };

  const heroes = [];
  for (const h of cur
    .execute("SELECT * FROM player_heroes WHERE player_id = ?", [playerId])
    .fetchall()) {
    const skills = h.skills_json
      ? safeParseJson(h.skills_json, [{ id: h.hero_model_id * 10 + 1, level: 1 }])
      : [{ id: h.hero_model_id * 10 + 1, level: 1 }];
    const dMeta = demonHeroes[String(h.id)] || {};
    const wfMeta = warfareHeroes[String(h.id)] || {};
    const hmCfg = HERO_MODELS[h.hero_model_id] || null;
    const rbMeta = rebornHeroes[String(h.id)] || null;
    const rawRebornId = Math.trunc(Number(rbMeta?.RebornId ?? 0));
    const rebornId = normalizeHeroRebornId(hmCfg, rawRebornId);
    const rawSteps = Array.isArray(rbMeta?.RebornStepInfo) ? rbMeta.RebornStepInfo : [];
    const rebornStepInfo = Array.from({ length: 4 }, (_, i) => {
      const f = rawSteps.find((s) => Math.trunc(Number(s?.Num ?? 0)) === i + 1);
      return { Num: i + 1, Status: Math.trunc(Number(f?.Status ?? 0)) ? 1 : 0 };
    });
    heroes.push({
      Id: h.id,
      HeroModelId: h.hero_model_id,
      Lv: h.lv,
      Step: h.step,
      LiantiLv: h.lianti_lv,
      WarfareColorLv: Math.max(Math.trunc(Number(h.warfare_color_lv ?? 0)), Math.trunc(Number(wfMeta.WarfareColorLv ?? 0))),
      WarfareLv: Math.trunc(Number(wfMeta.WarfareLv ?? 0)),
      UpRedStep: Math.trunc(Number(hmCfg?.specialType ?? 0)) === 255 ? Math.trunc(Number(upRedState.Step ?? 0)) : 0,
      RebornId: rebornId,
      RebornStepInfo: rebornStepInfo,
      DemonLv: Math.min(20, Math.max(0, Math.trunc(Number(dMeta.DemonLv ?? 0)))),
      DemonBuffId: Math.trunc(Number(dMeta.DemonBuffId ?? 0)),
      DemonBuff: Array.isArray(dMeta.DemonBuff) ? dMeta.DemonBuff.join(",") : String(dMeta.DemonBuff || ""),
      DemonFashion: String(dMeta.DemonFashion || EMPTY_ENTITY_ID),
      DemonFashionModelId: Math.trunc(Number(dMeta.DemonFashionModelId ?? 0)),
      HP: h.hp,
      AP: h.ap,
      DEF: h.def,
      Num: normStackNum(h.stack_num, 1),
      skills,
    });
  }

  const eqRows = cur
    .execute("SELECT * FROM player_equips WHERE player_id = ?", [playerId])
    .fetchall();
  const equips = eqRows.map((e) => ({
    Id: e.id,
    EquipModelId: e.equip_model_id,
    Lv: e.lv,
    Step: e.step,
    Gold: e.gold,
    APExtra: e.ap_extra,
    HPExtra: e.hp_extra,
    DEFExtra: e.def_extra,
    Num: normStackNum(e.stack_num, 1),
  }));

  const trRows = cur
    .execute("SELECT * FROM player_treasures WHERE player_id = ?", [playerId])
    .fetchall();
  const treasures = trRows.map((t) => ({
    Id: t.id,
    TreasureModelId: t.treasure_model_id,
    Lv: t.lv,
    Step: t.step,
    EXP: t.exp,
    Num: isExpTreasureModelId(t.treasure_model_id) ? 1 : normStackNum(t.stack_num, 1),
  }));

  // Auto-heal missing or orphan player_slots rows (prevents nil SlotInfos[1] / hero crashes on login)
  const slotRows = cur
    .execute("SELECT * FROM player_slots WHERE player_id = ? ORDER BY slot_id ASC", [playerId])
    .fetchall();
  const bySlotId = new Map(slotRows.map((s) => [Math.trunc(Number(s.slot_id || 0)), s]));
  let healedSlotsOrHeroes = false;
  for (let sid = 1; sid <= 6; sid += 1) {
    if (!bySlotId.has(sid)) {
      cur.execute(
        "INSERT OR IGNORE INTO player_slots (player_id, slot_id) VALUES (?, ?)",
        [playerId, sid]
      );
      bySlotId.set(sid, {
        player_id: playerId,
        slot_id: sid,
        hero_id: "",
        hero_model_id: 0,
        weapon_id: "",
        helmet_id: "",
        clothes_id: "",
        necklace_id: "",
        book_id: "",
        horse_id: "",
        fsp: 0,
        hp: 0,
        ap: 0,
        def: 0,
        fap: 0,
      });
      healedSlotsOrHeroes = true;
    }
  }
  if (healedSlotsOrHeroes) {
    slotRows.length = 0;
    for (let sid = 1; sid <= 6; sid += 1) {
      slotRows.push(bySlotId.get(sid));
    }
  }
  const heroIdSet = new Set(heroes.map((h) => String(h.Id)));
  const usedHeroIds = new Set();
  for (const s of slotRows) {
    const shid = String(s.hero_id || "");
    if (shid && shid !== EMPTY_ENTITY_ID && heroIdSet.has(shid)) {
      usedHeroIds.add(shid);
    }
  }
  for (const s of slotRows) {
    const shid = String(s.hero_id || "");
    const smid = Math.trunc(Number(s.hero_model_id || 0)) || 0;
    const hasHeroId = shid !== "" && shid !== EMPTY_ENTITY_ID;
    const isOrphan = (hasHeroId && !heroIdSet.has(shid)) || (s.slot_id === 1 && !hasHeroId);
    if (!isOrphan) continue;

    // 1) Try to re-link to an existing unslotted hero of the same model (or protagonist for slot 1)
    let matched = heroes.find((h) => !usedHeroIds.has(String(h.Id)) && smid > 0 && Number(h.HeroModelId) === smid);
    if (!matched && s.slot_id === 1) {
      matched = heroes.find(
        (h) =>
          !usedHeroIds.has(String(h.Id)) &&
          (Math.trunc(Number(HERO_MODELS[Number(h.HeroModelId)]?.specialType ?? 0)) === 255 ||
            apk_story_fap_engine.ALL_PROTAGONIST_MODEL_IDS.has(Number(h.HeroModelId)))
      );
    }
    if (matched) {
      s.hero_id = String(matched.Id);
      s.hero_model_id = Number(matched.HeroModelId);
      usedHeroIds.add(s.hero_id);
      cur.execute(
        "UPDATE player_slots SET hero_id = ?, hero_model_id = ? WHERE player_id = ? AND slot_id = ?",
        [s.hero_id, s.hero_model_id, playerId, s.slot_id]
      );
      healedSlotsOrHeroes = true;
    } else if (s.slot_id === 1) {
      // Slot 1 MUST always have a protagonist hero row in player_heroes
      const fallbackMid =
        smid > 0 && HERO_MODELS[smid]
          ? smid
          : Number(pDict.gender || 0) === 1
            ? 12010004
            : 12010001;
      const newHid = hasHeroId ? shid : uuid4();
      const protoLv = Math.max(1, Math.trunc(Number(pDict.lv || 1)));
      const recoveredStep = apk_story_fap_engine.infer_hero_step_from_slot_fsp(fallbackMid, s.fsp, HERO_MODELS);
      const [hp, ap, def] = apk_story_fap_engine.compute_hero_base_stats(fallbackMid, protoLv, recoveredStep, HERO_MODELS);
      const hmCfg = HERO_MODELS[fallbackMid] || {};
      const rebornId = normalizeHeroRebornId(hmCfg, 0);
      cur.execute(
        `INSERT OR IGNORE INTO player_heroes
         (id, player_id, hero_model_id, lv, step, lianti_lv, warfare_color_lv, hp, ap, def, skills_json)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, '[]')`,
        [newHid, playerId, fallbackMid, protoLv, recoveredStep, hp, ap, def]
      );
      s.hero_id = newHid;
      s.hero_model_id = fallbackMid;
      cur.execute(
        "UPDATE player_slots SET hero_id = ?, hero_model_id = ? WHERE player_id = ? AND slot_id = ?",
        [newHid, fallbackMid, playerId, s.slot_id]
      );
      heroIdSet.add(newHid);
      usedHeroIds.add(newHid);
      heroes.unshift({
        Id: newHid,
        HeroModelId: fallbackMid,
        Lv: protoLv,
        Step: recoveredStep,
        LiantiLv: 0,
        WarfareColorLv: 0,
        WarfareLv: 0,
        UpRedStep: Math.trunc(Number(upRedState.Step ?? 0)),
        RebornId: rebornId,
        RebornStepInfo: [
          { Num: 1, Status: 0 },
          { Num: 2, Status: 0 },
          { Num: 3, Status: 0 },
          { Num: 4, Status: 0 },
        ],
        DemonLv: 0,
        DemonBuffId: 0,
        DemonBuff: "",
        DemonFashion: EMPTY_ENTITY_ID,
        DemonFashionModelId: 0,
        HP: hp,
        AP: ap,
        DEF: def,
        skills: [],
      });
      healedSlotsOrHeroes = true;
    } else {
      // Non-main slot pointing to a deleted/missing hero: clear dead hero_id so client never crashes on nil hero
      s.hero_id = "";
      s.hero_model_id = 0;
      cur.execute(
        "UPDATE player_slots SET hero_id = '', hero_model_id = 0 WHERE player_id = ? AND slot_id = ?",
        [playerId, s.slot_id]
      );
      healedSlotsOrHeroes = true;
    }
  }

  let slots;
  if (healedSlotsOrHeroes) {
    const [recalcedSlots, recalcedFap] = recalcPlayerSlots(conn, playerId);
    slots = recalcedSlots;
    if (Number.isFinite(recalcedFap) && recalcedFap > 0) {
      pDict.fap = recalcedFap;
      playerInfo.FAP = recalcedFap;
    }
  } else {
    slots = buildSlotInfo(conn, playerId, null, { featMap, eqRows, trRows, slotRows });
  }

  const canonicalDebrisCategory = (gidNum) => {
    if (gidNum >= 15010000 && gidNum < 15020000) return "hero_debris";
    if (gidNum >= 15020000 && gidNum < 15030000) return "equip_debris";
    if (gidNum >= 15050000 && gidNum < 15070000) return "zhenjue_debris";
    if (gidNum >= 15070000 && gidNum < 15080000) return "pet_debris";
    if (gidNum >= 15080000 && gidNum < 15090000) return "demon_fashion_debris";
    if (gidNum >= 27010000 && gidNum < 27020000) return "reborn_goods";
    return null;
  };

  // Self-heal any split/mis-categorized debris rows in player_goods (e.g. 15070605 in 'props' + 'pet_debris')
  const rawGoodsRows = cur
    .execute("SELECT * FROM player_goods WHERE player_id = ?", [playerId])
    .fetchall();
  const healedBuckets = new Map();
  let needsGoodsReload = false;
  for (const g of rawGoodsRows) {
    if (g.category === "treasure_debris") continue;
    const gidNum = Math.trunc(Number(g.goods_model_id ?? 0));
    const canon = canonicalDebrisCategory(gidNum);
    if (canon && g.category !== canon) {
      const addNum = Math.max(0, Math.trunc(Number(g.num ?? 0)));
      const key = `${canon}:${gidNum}`;
      healedBuckets.set(key, {
        canon,
        gidNum,
        totalAdded: (healedBuckets.get(key)?.totalAdded || 0) + addNum,
        oldCats: [...(healedBuckets.get(key)?.oldCats || []), g.category],
      });
    }
  }
  if (healedBuckets.size > 0) {
    try {
      for (const { canon, gidNum, totalAdded, oldCats } of healedBuckets.values()) {
        if (totalAdded > 0) {
          upsertPlayerGoods(conn, playerId, canon, gidNum, totalAdded);
        }
        for (const oc of new Set(oldCats)) {
          cur.execute(
            "DELETE FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
            [playerId, oc, gidNum]
          );
        }
      }
      needsGoodsReload = true;
    } catch (err) {
      console.error(`[GoodsHeal] Không chuyển được đồ sai kho của ${playerId}:`, err);
      // fallback safely to raw rows below
    }
  }

  const finalGoodsRows = needsGoodsReload
    ? cur.execute("SELECT * FROM player_goods WHERE player_id = ?", [playerId]).fetchall()
    : rawGoodsRows;

  const goodsProps = [];
  const goodsHeroDebris = [];
  const goodsEquipDebris = [];
  const goodsPetDebris = [];
  const goodsZhenjueDebris = [];
  const demonFashionDebris = [];
  const treasureDebris = [];
  const rebornGoodsList = [];
  const misplacedGems = [];
  const misplacedWs = [];
  for (const g of finalGoodsRows) {
    if (g.category === "treasure_debris") {
      if (Math.trunc(Number(g.num ?? 0)) > 0) {
        treasureDebris.push({
          Id: g.id,
          TreasureDebrisModelId: Math.trunc(Number(g.goods_model_id)),
          Num: Math.trunc(Number(g.num)),
        });
      }
      continue;
    }
    const gidNum = Math.trunc(Number(g.goods_model_id ?? 0));
    const numVal = Math.trunc(Number(g.num ?? 0));
    if (gidNum >= 20000000 && gidNum < 20010000) {
      if (numVal > 0) misplacedGems.push(g);
      continue;
    }
    if (gidNum >= 25020000 && gidNum < 25030000) {
      if (numVal > 0) misplacedWs.push(g);
      continue;
    }
    const item = { Id: g.id, GoodsModelId: gidNum, Num: numVal };
    const effectiveCat = canonicalDebrisCategory(gidNum) || g.category;
    if (effectiveCat === "hero_debris") {
      goodsHeroDebris.push(item);
    } else if (effectiveCat === "equip_debris") {
      goodsEquipDebris.push(item);
    } else if (effectiveCat === "pet_debris") {
      goodsPetDebris.push(item);
    } else if (effectiveCat === "zhenjue_debris") {
      goodsZhenjueDebris.push(item);
    } else if (effectiveCat === "demon_fashion_debris") {
      demonFashionDebris.push(item);
    } else if (effectiveCat === "reborn_goods") {
      if (numVal > 0) {
        rebornGoodsList.push({
          Id: g.id,
          ModelId: gidNum,
          GoodsModelId: gidNum,
          Num: numVal,
        });
      }
    } else {
      goodsProps.push(item);
    }
  }

  let mateInfo = [];
  const rawMates = readFeatureJson("mate_slots", null);
  if (rawMates && typeof rawMates === "object" && !Array.isArray(rawMates)) {
    mateInfo = Object.values(rawMates)
      .filter((v) => v && typeof v === "object" && v.SlotId !== undefined && v.SlotId !== null)
      .map((v) => ({
        SlotId: Math.trunc(Number(v.SlotId)),
        HeroId: String(v.HeroId || EMPTY_ENTITY_ID),
        HeroModelId: Math.trunc(Number(v.HeroModelId || 0)),
      }))
      .sort((a, b) => a.SlotId - b.SlotId);
  }

  let slotFormation = Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`Formation${i}`, i]));
  const sfRaw = readFeatureJson("slot_formation", null);
  if (sfRaw && typeof sfRaw === "object" && !Array.isArray(sfRaw)) {
    const vals = [1, 2, 3, 4, 5, 6].map((i) => Math.trunc(Number(sfRaw[`Formation${i}`] ?? 0)));
    const uniq = new Set(vals);
    if (uniq.size === 6 && [1, 2, 3, 4, 5, 6].every((n) => uniq.has(n))) {
      slotFormation = Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`Formation${i}`, vals[i - 1]]));
    }
  }

  let gemInfo = [];
  const gemRaw = readFeatureJson("gems", null);
  if (gemRaw && typeof gemRaw === "object" && Array.isArray(gemRaw.GemInfo)) {
    gemInfo = gemRaw.GemInfo.map((g) => {
      const mid = Math.trunc(Number(g?.ModelId ?? g?.GemModelId ?? 0));
      const gType = mid > 0 ? ((Math.floor(mid / 1000) % 10) + 10) % 10 : 1;
      const gLv = mid > 0 ? ((mid % 100) + 100) % 100 : 1;
      return {
        Id: String(g?.Id || nextNumericEntityId("5")),
        ModelId: mid,
        Lv: Math.trunc(Number(g?.Lv ?? gLv)),
        Limit: Math.trunc(Number(g?.Limit ?? gType)),
        GemType: Math.trunc(Number(g?.GemType ?? gType)),
        Num: normStackNum(g?.Num, 1),
      };
    });
  }
  try {
    if (misplacedGems.length > 0) {
      for (const mg of misplacedGems) {
        const mid = Math.trunc(Number(mg.goods_model_id ?? mg[1] ?? 0));
        const gType = ((Math.floor(mid / 1000) % 10) + 10) % 10 || 1;
        const gLv = ((mid % 100) + 100) % 100 || 1;
        const cnt = normStackNum(mg.num ?? mg[2], 1);
        gemInfo.push({ Id: nextNumericEntityId("5"), ModelId: mid, Lv: gLv, Limit: gType, GemType: gType, Num: cnt });
      }
      conn.execute(
        `INSERT INTO player_feature_state (player_id, feature, data_json)
         VALUES (?, ?, ?)
         ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
        [playerId, "gems", JSON.stringify({ GemInfo: gemInfo })]
      );
      conn.execute(
        "DELETE FROM player_goods WHERE player_id = ? AND goods_model_id >= 20000000 AND goods_model_id < 20010000",
        [playerId]
      );
    }
  } catch (err) {
    console.error(`[GoodsHeal] Không chuyển được đá quý của ${playerId}:`, err);
  }

  let warfarespiritInfo = [];
  const wsRaw = readFeatureJson("warfarespirit", null);
  if (wsRaw && typeof wsRaw === "object" && Array.isArray(wsRaw.Items)) {
    warfarespiritInfo = wsRaw.Items.map((sp) => {
      const mid = Math.trunc(Number(sp?.ModelId ?? sp?.WarfarespiritModelId ?? 25020001)) || 25020001;
      const expVal = Math.max(0, Math.trunc(Number(sp?.Exp ?? sp?.EXP ?? 0)));
      return {
        Id: String(sp?.Id || nextNumericEntityId("8")),
        WarfarespiritModelId: mid,
        ModelId: mid,
        Lv: Math.max(0, Math.trunc(Number(sp?.Lv ?? 0))),
        Exp: expVal,
        EXP: expVal,
        Num: normStackNum(sp?.Num, 1),
      };
    });
  }
  try {
    if (misplacedWs.length > 0) {
      for (const mw of misplacedWs) {
        const mid = Math.trunc(Number(mw.goods_model_id ?? mw[1] ?? 0));
        const cnt = normStackNum(mw.num ?? mw[2], 1);
        warfarespiritInfo.push({ Id: nextNumericEntityId("8"), WarfarespiritModelId: mid, ModelId: mid, Lv: 0, Exp: 0, EXP: 0, Num: cnt });
      }
      conn.execute(
        `INSERT INTO player_feature_state (player_id, feature, data_json)
         VALUES (?, ?, ?)
         ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
        [playerId, "warfarespirit", JSON.stringify({ Items: warfarespiritInfo })]
      );
      conn.execute(
        "DELETE FROM player_goods WHERE player_id = ? AND goods_model_id >= 25020000 AND goods_model_id < 25030000",
        [playerId]
      );
    }
  } catch (err) {
    console.error(`[GoodsHeal] Không chuyển được chiến hồn của ${playerId}:`, err);
  }

  const bagSizes = [
    [1, 200], [2, 200], [3, 200], [4, 500], [5, 500], [6, 200], [7, 100], [8, 100], [9, 200],
  ];
  let bagExpands = {};
  const bagRaw = readFeatureJson("bag", null);
  if (bagRaw && typeof bagRaw === "object" && bagRaw.Expands && typeof bagRaw.Expands === "object") {
    bagExpands = bagRaw.Expands;
  }

  return {
    PlayerInfo: playerInfo,
    HeroInfo: heroes,
    EquipInfo: equips,
    TreasureInfo: treasures,
    GoodsPropsInfo: goodsProps,
    GoodsHeroDebrisInfo: goodsHeroDebris,
    GoodsEquipDebrisInfo: goodsEquipDebris,
    GoodsPetDebrisInfo: goodsPetDebris,
    GoodsZhenjueDebrisInfo: goodsZhenjueDebris,
    SlotInfo: slots,
    SlotFormationInfo: slotFormation,
    TreasureDebrisInfo: treasureDebris,
    OpencontestState: [],
    MateInfo: mateInfo,
    BagInfo: bagSizes.map(([bid, sz]) => {
      const expandNum = Math.max(0, mp.safeInt(bagExpands[String(bid)], 0));
      return {
        BagModelId: bid,
        Size: temp_unlimited_config.is_unlimited()
          ? temp_unlimited_config.UNLIMITED_BAG_SIZE
          : sz + expandNum * 5,
        ExpandNum: expandNum,
      };
    }),
    ModulesInfo: admin_engine.getEffectiveModulesInfo(conn),
    TaskInfo: [],
    RedDotInfo: computeRedDotInfo(conn, playerId, { includeEquip: true, featMap, eqRows }),
    GuideInfo: [],
    SkillList: [],
    StarSignInfo: [],
    FashionInfo: Array.isArray(fashionState.FashionInfo) ? fashionState.FashionInfo : [],
    GemInfo: gemInfo,
    PetInfo: Array.isArray(petStateV2.Pets)
      ? petStateV2.Pets.map((pt) => ({ ...pt, Num: normStackNum(pt?.Num, 1) }))
      : [],
    PetFormationInfo: petStateV2.PetFormationInfo || { FormationStr: "" },
    PetSkillConfig: petSkillClientConfig(),
    ZhenjueInfo: Array.isArray(zhenjueState.Items)
      ? zhenjueState.Items.map((z) => withZhenjueRefineDefaults({
          ...z,
          Step: Math.trunc(Number(z?.Step ?? 0)),
          UpAttrRecord: Math.trunc(Number(z?.UpAttrRecord ?? 0)),
          UpAttrData: z?.UpAttrData && typeof z.UpAttrData === "object" ? z.UpAttrData : {},
          UpAttrDataTemp: z?.UpAttrDataTemp && typeof z.UpAttrDataTemp === "object" ? z.UpAttrDataTemp : {},
          Num: normStackNum(z?.Num, 1),
        }))
      : [],
    ChipInfo: Array.isArray(chipState.Chips)
      ? chipState.Chips.map((ch) => ({ ...ch, Num: normStackNum(ch?.Num, 1) }))
      : [],
    DemonFashion: Array.isArray(demonFashionState.Items) ? demonFashionState.Items : [],
    DemonFashionDebris: demonFashionDebris,
    GodindiaSmall: Array.isArray(godindiaState.Small)
      ? godindiaState.Small.map((sm) => ({ ...sm, Num: normStackNum(sm?.Num, 1) }))
      : [],
    GodindiaBig: Array.isArray(godindiaState.Big)
      ? godindiaState.Big.map((b) => ({ ...b, Num: normStackNum(b?.Num, 1) }))
      : [],
    OnlineTime: 0,
    ZoneInfo: { ZoneOffset: 25200, BaseUtcOffset: "07:00:00" },
    WarfarespiritInfo: warfarespiritInfo,
    EquipArtifactInfo: computeEquipArtifactInfo(conn, playerId, { eqRows }),
    RedBag: { WechatSelfEndTime: 0, WechatWorldEndTime: 0 },
    RebornGoodsList: rebornGoodsList,
    RebornnComposeStatus: [],
    TimedActivityOpenInfo: admin_engine.getActiveTimedActivityOpenInfo(conn),
  };
}

const STATIC_MAX_STORY_CHAPTER_ID = 90;
const INFINITE_STORY_START_CHAPTER_ID = STATIC_MAX_STORY_CHAPTER_ID + 1; // 91 = Chapter 81

export function chapterBoxIds(chId, isRoad = false) {
  const chInt = Math.trunc(Number(chId));
  if (chInt >= INFINITE_STORY_START_CHAPTER_ID) {
    return {
      [chInt * 10 + 1]: "a",
      [chInt * 10 + 2]: "b",
      [chInt * 10 + 3]: "c",
    };
  }
  let chapter = {};
  try {
    const items = loadItems("BattleChapterModel.json") || {};
    chapter = items[String(chInt)] || items[chInt] || {};
  } catch {
    return {};
  }
  const prefix = isRoad ? "roadBox" : "box";
  const boxIds = {};
  for (const suffix of ["a", "b", "c"]) {
    const boxId = chapter[`${prefix}${suffix.toUpperCase()}ID`];
    if (boxId) {
      boxIds[Math.trunc(Number(boxId))] = suffix;
    }
  }
  return boxIds;
}

export function resolveBoxSuffix(chId, boxId, isRoad = false) {
  const map = chapterBoxIds(chId, isRoad);
  if (map[boxId] !== undefined) return map[boxId];
  return { 1: "a", 2: "b", 3: "c" }[boxId % 10] || "a";
}

let _BATTLE_NODE_GRAPH_CACHE = null;

export function loadBattleNodeGraph() {
  if (_BATTLE_NODE_GRAPH_CACHE !== null) {
    return _BATTLE_NODE_GRAPH_CACHE;
  }
  const items = loadItems("BattleNodeModel.json") || {};
  const rows = Array.isArray(items) ? [...items] : Object.values(items);
  rows.sort((a, b) => {
    const chDiff = Math.trunc(Number(a.chapterModelID)) - Math.trunc(Number(b.chapterModelID));
    return chDiff !== 0 ? chDiff : Math.trunc(Number(a.ID)) - Math.trunc(Number(b.ID));
  });

  const validNodes = {};
  const orderedIds = [];
  const chapterFirstNode = {};
  const chapterLastNode = {};
  const chapterNodes = {};

  for (const row of rows) {
    const nodeId = Math.trunc(Number(row.ID));
    const chapterId = Math.trunc(Number(row.chapterModelID));
    validNodes[nodeId] = row;
    orderedIds.push(nodeId);
    if (!chapterNodes[chapterId]) chapterNodes[chapterId] = [];
    chapterNodes[chapterId].push(nodeId);
    chapterFirstNode[chapterId] =
      chapterFirstNode[chapterId] === undefined
        ? nodeId
        : Math.min(nodeId, chapterFirstNode[chapterId]);
    chapterLastNode[chapterId] =
      chapterLastNode[chapterId] === undefined
        ? nodeId
        : Math.max(nodeId, chapterLastNode[chapterId]);
  }

  const nextNodeMap = {};
  for (let i = 0; i < orderedIds.length - 1; i++) {
    nextNodeMap[orderedIds[i]] = orderedIds[i + 1];
  }
  // Link last static APK node (9020 = Chapter 80-10) seamlessly into infinite Chapter 81-1 (9111)
  if (orderedIds.length > 0) {
    const maxStaticCh = Math.max(
      STATIC_MAX_STORY_CHAPTER_ID,
      ...Object.keys(chapterLastNode).map((k) => Math.trunc(Number(k) || 0))
    );
    nextNodeMap[orderedIds[orderedIds.length - 1]] = (maxStaticCh + 1) * 100 + 11;
  }

  _BATTLE_NODE_GRAPH_CACHE = [
    validNodes,
    nextNodeMap,
    chapterFirstNode,
    chapterLastNode,
    chapterNodes,
  ];
  return _BATTLE_NODE_GRAPH_CACHE;
}

export function isValidStoryNodeId(nodeId) {
  const nid = Math.trunc(Number(nodeId));
  if (!Number.isFinite(nid) || nid <= 0) return false;
  const [validNodes] = loadBattleNodeGraph();
  if (nid in validNodes) return true;
  const chId = Math.floor(nid / 100);
  const ord = nid % 100;
  return chId >= INFINITE_STORY_START_CHAPTER_ID && ord >= 11 && ord <= 20;
}

export function getStoryNodeRow(nodeId) {
  const nid = Math.trunc(Number(nodeId));
  const [validNodes] = loadBattleNodeGraph();
  if (nid in validNodes) return validNodes[nid];
  const chId = Math.floor(nid / 100);
  const ord = nid % 100;
  if (chId >= INFINITE_STORY_START_CHAPTER_ID && ord >= 11 && ord <= 20) {
    const tplChId = 41 + ((chId - INFINITE_STORY_START_CHAPTER_ID) % 50);
    const tplNode = validNodes[tplChId * 100 + ord] || {};
    return {
      ...tplNode,
      ID: nid,
      name: `${chId - 10}-${ord - 10}`,
      chapterModelID: chId,
      starCount: 3,
      guideType: 0,
    };
  }
  return null;
}

export function getNextStoryNodeId(nodeId) {
  const nid = Math.trunc(Number(nodeId));
  const [, nextNodeMap] = loadBattleNodeGraph();
  if (nid in nextNodeMap) return nextNodeMap[nid];
  const chId = Math.floor(nid / 100);
  const ord = nid % 100;
  if (chId >= INFINITE_STORY_START_CHAPTER_ID && ord >= 11 && ord <= 20) {
    return ord < 20 ? nid + 1 : (chId + 1) * 100 + 11;
  }
  return null;
}

export function getChapterFirstNodeId(chId) {
  const cid = Math.trunc(Number(chId));
  const [, , chapterFirstNode] = loadBattleNodeGraph();
  if (chapterFirstNode[cid] !== undefined) return chapterFirstNode[cid];
  return cid * 100 + 11;
}

export function getChapterLastNodeId(chId) {
  const cid = Math.trunc(Number(chId));
  const [, , , chapterLastNode] = loadBattleNodeGraph();
  if (chapterLastNode[cid] !== undefined) return chapterLastNode[cid];
  return cid * 100 + 20;
}

export function getChapterNodeIds(chId) {
  const cid = Math.trunc(Number(chId));
  const [, , , , chapterNodes] = loadBattleNodeGraph();
  if (Array.isArray(chapterNodes[cid]) && chapterNodes[cid].length > 0) {
    return chapterNodes[cid];
  }
  if (cid >= INFINITE_STORY_START_CHAPTER_ID) {
    return Array.from({ length: 10 }, (_, idx) => cid * 100 + 11 + idx);
  }
  return [];
}

export function repairPlayerBattleProgress(conn, playerId) {
  const cur = conn.cursor();

  const existingNodes = cur
    .execute(
      "SELECT chapter_id, node_id, flag, star_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle'",
      [playerId]
    )
    .fetchall();
  const existingChapters = cur
    .execute("SELECT chapter_id, if_pass, star_count FROM player_chapters WHERE player_id = ?", [
      playerId,
    ])
    .fetchall();

  const nodeMap = new Map();
  for (const row of existingNodes) {
    const nid = Math.trunc(Number(row.node_id));
    if (!isValidStoryNodeId(nid)) {
      cur.execute(
        "DELETE FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' AND node_id = ?",
        [playerId, row.node_id]
      );
      continue;
    }
    nodeMap.set(nid, {
      chapter_id: Math.trunc(Number(row.chapter_id)),
      flag: Math.trunc(Number(row.flag ?? 0)),
      star_count: Math.trunc(Number(row.star_count ?? 0)),
    });
  }

  const chapterMap = new Map();
  for (const row of existingChapters) {
    chapterMap.set(Math.trunc(Number(row.chapter_id)), {
      if_pass: Math.trunc(Number(row.if_pass ?? 0)),
      star_count: Math.trunc(Number(row.star_count ?? 0)),
    });
  }

  // Every cleared node must leave its successor unlocked (flag >= 1); heals players whose unlock write was lost.
  for (const [nodeId, info] of Array.from(nodeMap.entries())) {
    if (info.flag !== 2) continue;
    const nxtId = getNextStoryNodeId(nodeId);
    const nxtRow = nxtId !== null ? getStoryNodeRow(nxtId) : null;
    if (nxtId === null || !nxtRow) continue;
    const nxtCh = Math.trunc(Number(nxtRow.chapterModelID));
    const nxtInfo = nodeMap.get(nxtId);
    if (!nxtInfo || nxtInfo.flag < 1) {
      cur.execute(
        "INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag) VALUES (?, 'battle', ?, ?, 1) ON CONFLICT(player_id, mode, chapter_id, node_id) DO UPDATE SET flag = MAX(flag, 1)",
        [playerId, nxtCh, nxtId]
      );
      nodeMap.set(nxtId, {
        chapter_id: nxtCh,
        flag: Math.max(1, nxtInfo ? nxtInfo.flag : 0),
        star_count: nxtInfo ? nxtInfo.star_count : 0,
      });
    }
    if (!chapterMap.has(nxtCh)) {
      cur.execute(
        "INSERT INTO player_chapters (player_id, chapter_id) VALUES (?, ?) ON CONFLICT(player_id, chapter_id) DO NOTHING",
        [playerId, nxtCh]
      );
      chapterMap.set(nxtCh, { if_pass: 0, star_count: 0 });
    }
  }

  for (const [nodeId, info] of Array.from(nodeMap.entries())) {
    const nodeRow = getStoryNodeRow(nodeId);
    if (info.flag !== 2 || !nodeRow) continue;
    const chId = info.chapter_id;
    const maxNodeStar = Math.max(1, Math.trunc(Number(nodeRow.starCount ?? 1)));
    const clampedStar = Math.max(1, Math.min(maxNodeStar, info.star_count || 0));

    if (info.star_count !== clampedStar) {
      cur.execute(
        "UPDATE player_battle_nodes SET star_count = ? WHERE player_id = ? AND mode = 'battle' AND chapter_id = ? AND node_id = ? AND flag = 2",
        [clampedStar, playerId, chId, nodeId]
      );
      info.star_count = clampedStar;
    }

    if (nodeId === getChapterLastNodeId(chId)) {
      const chInfo = chapterMap.get(chId);
      if (!chInfo || chInfo.if_pass !== 1) {
        cur.execute(
          "INSERT INTO player_chapters (player_id, chapter_id, if_pass) VALUES (?, ?, 1) ON CONFLICT(player_id, chapter_id) DO UPDATE SET if_pass = 1",
          [playerId, chId]
        );
        chapterMap.set(chId, { if_pass: 1, star_count: chInfo ? chInfo.star_count : 0 });
      }
      const nxt = getNextStoryNodeId(nodeId);
      const nxtRow = nxt !== null ? getStoryNodeRow(nxt) : null;
      if (nxt !== null && nxtRow) {
        const nxtCh = Math.trunc(Number(nxtRow.chapterModelID));
        const nxtInfo = nodeMap.get(nxt);
        if (!nxtInfo || nxtInfo.flag < 1) {
          cur.execute(
            "INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag) VALUES (?, 'battle', ?, ?, 1) ON CONFLICT(player_id, mode, chapter_id, node_id) DO UPDATE SET flag = MAX(flag, 1)",
            [playerId, nxtCh, nxt]
          );
          nodeMap.set(nxt, {
            chapter_id: nxtCh,
            flag: Math.max(1, nxtInfo ? nxtInfo.flag : 0),
            star_count: nxtInfo ? nxtInfo.star_count : 0,
          });
        }
        if (!chapterMap.has(nxtCh)) {
          cur.execute(
            "INSERT INTO player_chapters (player_id, chapter_id) VALUES (?, ?) ON CONFLICT(player_id, chapter_id) DO NOTHING",
            [playerId, nxtCh]
          );
          chapterMap.set(nxtCh, { if_pass: 0, star_count: 0 });
        }
      }
    }
  }

  for (const [chId, chInfo] of Array.from(chapterMap.entries())) {
    const nodeIds = getChapterNodeIds(chId);
    if (!Array.isArray(nodeIds) || nodeIds.length === 0) continue;
    let totalStars = 0;
    let allCleared = true;
    for (const nid of nodeIds) {
      const n = nodeMap.get(nid);
      if (n && n.chapter_id === chId) {
        totalStars += n.star_count;
        if (n.flag < 2) allCleared = false;
      } else {
        allCleared = false;
      }
    }
    if (allCleared || chInfo.if_pass === 1) {
      if (chInfo.if_pass !== 1) {
        cur.execute(
          "UPDATE player_chapters SET if_pass = 1 WHERE player_id = ? AND chapter_id = ?",
          [playerId, chId]
        );
        chInfo.if_pass = 1;
      }
      const lastNid = getChapterLastNodeId(chId);
      const nxt = getNextStoryNodeId(lastNid);
      const nxtRow = nxt !== null ? getStoryNodeRow(nxt) : null;
      if (nxt !== null && nxtRow) {
        const nxtCh = Math.trunc(Number(nxtRow.chapterModelID));
        const nxtInfo = nodeMap.get(nxt);
        if (!nxtInfo || nxtInfo.flag < 1) {
          cur.execute(
            "INSERT INTO player_battle_nodes (player_id, mode, chapter_id, node_id, flag) VALUES (?, 'battle', ?, ?, 1) ON CONFLICT(player_id, mode, chapter_id, node_id) DO UPDATE SET flag = MAX(flag, 1)",
            [playerId, nxtCh, nxt]
          );
          nodeMap.set(nxt, {
            chapter_id: nxtCh,
            flag: Math.max(1, nxtInfo ? nxtInfo.flag : 0),
            star_count: nxtInfo ? nxtInfo.star_count : 0,
          });
        }
        if (!chapterMap.has(nxtCh)) {
          cur.execute(
            "INSERT INTO player_chapters (player_id, chapter_id) VALUES (?, ?) ON CONFLICT(player_id, chapter_id) DO NOTHING",
            [playerId, nxtCh]
          );
          chapterMap.set(nxtCh, { if_pass: 0, star_count: 0 });
        }
      }
    }
    if (totalStars !== chInfo.star_count) {
      cur.execute(
        "UPDATE player_chapters SET star_count = ? WHERE player_id = ? AND chapter_id = ?",
        [totalStars, playerId, chId]
      );
      chInfo.star_count = totalStars;
    }
  }
}

export function getChapterDict(conn, playerId, chapterId) {
  const cur = conn.cursor();
  const c = cur
    .execute("SELECT * FROM player_chapters WHERE player_id = ? AND chapter_id = ?", [
      playerId,
      chapterId,
    ])
    .fetchone();
  if (!c) {
    return {
      ChapterModelId: chapterId,
      StarCount: 0,
      IfPass: false,
      IfDrawBoxA: false,
      IfDrawBoxB: false,
      IfDrawBoxC: false,
      CanDrawRoadBoxA: 0,
      CanDrawRoadBoxB: 0,
      CanDrawRoadBoxC: 0,
    };
  }
  return {
    ChapterModelId: c.chapter_id,
    StarCount: Math.trunc(Number(c.star_count || 0)),
    IfPass: Boolean(c.if_pass),
    IfDrawBoxA: Boolean(c.if_draw_box_a),
    IfDrawBoxB: Boolean(c.if_draw_box_b),
    IfDrawBoxC: Boolean(c.if_draw_box_c),
    CanDrawRoadBoxA: Math.trunc(Number(c.can_draw_road_box_a || 0)),
    CanDrawRoadBoxB: Math.trunc(Number(c.can_draw_road_box_b || 0)),
    CanDrawRoadBoxC: Math.trunc(Number(c.can_draw_road_box_c || 0)),
  };
}

const MAX_SAFE_STACK_NUM = 9000000000000000; // 9e15 (supports 10^15 giftcode/chest stacks safely)

export function upsertPlayerGoods(conn, playerId, category, goodsModelId, delta) {
  const cur = conn.cursor();
  const safeDelta = Number.isFinite(Number(delta))
    ? Math.max(-MAX_SAFE_STACK_NUM, Math.min(MAX_SAFE_STACK_NUM, Math.trunc(Number(delta))))
    : 0;
  const midInt = Math.trunc(Number(goodsModelId) || 0);
  // Auto-normalize category on positive grants so debris can never split across 'props' and '*_debris'
  if (safeDelta > 0 && category !== "treasure_debris") {
    if (midInt >= 15070000 && midInt < 15080000) category = "pet_debris";
    else if (midInt >= 15010000 && midInt < 15020000) category = "hero_debris";
    else if (midInt >= 15020000 && midInt < 15030000) category = "equip_debris";
    else if (midInt >= 15050000 && midInt < 15070000) category = "zhenjue_debris";
    else if (midInt >= 15080000 && midInt < 15090000) category = "demon_fashion_debris";
    else if (midInt >= 27010000 && midInt < 27020000) category = "reborn_goods";
  }
  const row = cur
    .execute(
      "SELECT id, num FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
      [playerId, category, goodsModelId]
    )
    .fetchone();

  if (row) {
    const curNum = Math.max(0, Math.min(MAX_SAFE_STACK_NUM, Math.trunc(Number(row.num) || 0)));
    let newNum = Math.max(0, Math.min(MAX_SAFE_STACK_NUM, curNum + safeDelta));
    if (temp_unlimited_config.is_unlimited() && category === "props" && safeDelta < 0) {
      newNum = Math.max(temp_unlimited_config.UNLIMITED_ITEM_FLOOR, newNum);
    }
    if (newNum === 0) {
      cur.execute(
        "DELETE FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
        [playerId, category, goodsModelId]
      );
      return [];
    }
    if (newNum === curNum) {
      return [{ Id: row.id, GoodsModelId: goodsModelId, Num: newNum }];
    }
    cur.execute(
      "UPDATE player_goods SET num = ? WHERE player_id = ? AND category = ? AND goods_model_id = ?",
      [newNum, playerId, category, goodsModelId]
    );
    return [{ Id: row.id, GoodsModelId: goodsModelId, Num: newNum }];
  }
  if (safeDelta <= 0) return [];
  const gid = nextSeqId(cur, "goods");
  cur.execute(
    "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, ?, ?, ?)",
    [playerId, gid, category, goodsModelId, safeDelta]
  );
  return [{ Id: gid, GoodsModelId: goodsModelId, Num: safeDelta }];
}

export function makeHeroRowAndDict(cur, playerId, hmid, lv = 1, step = 0, stackNum = 1) {
  const hm = HERO_MODELS[hmid] || {};
  let hp, ap, df;
  if (hmid === 12011005) {
    hp = 5000;
    ap = 1200;
    df = 400;
  } else {
    const effLv = apk_story_fap_engine.effective_hero_lv(lv);
    hp = Math.trunc(Number(hm.HPBase ?? 700) + Number(hm.HPUp ?? 70) * Math.max(0, effLv - 1));
    ap = Math.trunc(Number(hm.APBase ?? 100) + Number(hm.APUp ?? 10) * Math.max(0, effLv - 1));
    df = Math.trunc(Number(hm.DEFBase ?? 33) + Number(hm.DEFUp ?? 3) * Math.max(0, effLv - 1));
  }
  const hid = nextSeqId(cur, "hero");
  const skills = [{ id: hmid * 10 + 1, level: 1 }];
  const rebornId = normalizeHeroRebornId(hm, 0);
  const safeStack = normStackNum(stackNum, 1);
  cur.execute(
    `INSERT INTO player_heroes (id, player_id, hero_model_id, lv, step, hp, ap, def, skills_json, stack_num)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [hid, playerId, hmid, lv, step, hp, ap, df, JSON.stringify(skills), safeStack]
  );
  return {
    Id: hid,
    HeroModelId: hmid,
    Lv: lv,
    Step: step,
    LiantiLv: 0,
    WarfareColorLv: 0,
    WarfareLv: 0,
    UpRedStep: 0,
    RebornId: rebornId,
    Num: safeStack,
    RebornStepInfo: [
      { Num: 1, Status: 0 },
      { Num: 2, Status: 0 },
      { Num: 3, Status: 0 },
      { Num: 4, Status: 0 },
    ],
    DemonLv: 0,
    DemonBuffId: 0,
    DemonBuff: "",
    DemonFashion: EMPTY_ENTITY_ID,
    DemonFashionModelId: 0,
    HP: hp,
    AP: ap,
    DEF: df,
    skills,
  };
}

const INF_BASE_LV = 120;
const INF_BASE_EXP = 750104864;
const INF_PREV_STEP = 26489904;
const INF_STEP_DELTA = 471456;

export function expTotalForLevel(lv) {
  const n = Math.trunc(Number(lv) || 1);
  if (n <= INF_BASE_LV) return null;
  const k = n - INF_BASE_LV;
  return INF_BASE_EXP + INF_PREV_STEP * k + (INF_STEP_DELTA / 2) * k * (k + 1);
}

export function calcInfiniteLevelFromExp(totalExp) {
  const exp = Math.min(9000000000000000, Math.trunc(Number(totalExp) || 0));
  if (exp < INF_BASE_EXP) return INF_BASE_LV;
  const a = INF_STEP_DELTA / 2; // 235728
  const b = INF_PREV_STEP + a;  // 26725632
  const diff = exp - INF_BASE_EXP;
  // Exact O(1) closed-form estimate + O(log k) binary search safety guard (max ~20 steps even at 10^15 EXP)
  const est = Math.max(0, Math.floor((-b + Math.sqrt(b * b + 4 * a * diff)) / (2 * a)));
  let lo = Math.max(0, est - 4);
  let hi = est + 4;
  while (expTotalForLevel(INF_BASE_LV + hi) <= exp) {
    lo = hi;
    hi = hi * 2 + 1;
    if (hi > 1000000000) break;
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (expTotalForLevel(INF_BASE_LV + mid) <= exp) lo = mid;
    else hi = mid - 1;
  }
  return INF_BASE_LV + lo;
}

export function checkLevelUp(conn, playerId, addedExp) {
  const cur = conn.cursor();
  const p = cur
    .execute(
      "SELECT lv, exp, sta, sta_max, vit, vit_max FROM players WHERE player_id = ?",
      [playerId]
    )
    .fetchone();
  if (!p) return {};

  const oldLv = Number(p.lv || 1);
  const newExp = Math.min(
    MAX_SAFE_STACK_NUM,
    Math.max(0, Math.trunc(Number(p.exp || 0)) + Math.trunc(Number(addedExp || 0)))
  );
  let computedLv = oldLv;
  if (newExp >= INF_BASE_EXP) {
    computedLv = calcInfiniteLevelFromExp(newExp);
  } else {
    const lvlRow = cur
      .execute(
        "SELECT lv, exp_total, reward_sta FROM player_lv_relation WHERE exp_total <= ? ORDER BY lv DESC LIMIT 1",
        [newExp]
      )
      .fetchone();
    computedLv = lvlRow ? Number(lvlRow.lv) : oldLv;
  }
  const newLv = Math.max(oldLv, computedLv);

  let staReward = 0;
  if (newLv > oldLv) {
    if (oldLv < INF_BASE_LV) {
      const stRow = cur
        .execute(
          "SELECT SUM(reward_sta) as tot_sta FROM player_lv_relation WHERE lv > ? AND lv <= ?",
          [oldLv, Math.min(newLv, INF_BASE_LV)]
        )
        .fetchone();
      staReward += stRow && stRow.tot_sta ? Number(stRow.tot_sta) : 0;
    }
    if (newLv > INF_BASE_LV) {
      staReward += Math.max(0, newLv - Math.max(oldLv, INF_BASE_LV)) * 15;
    }
  }

  const newSta = newLv >= 12 ? p.sta + staReward : p.sta;
  if (newExp !== p.exp || newLv !== oldLv || newSta !== p.sta) {
    cur.execute("UPDATE players SET exp = ?, lv = ?, sta = ? WHERE player_id = ?", [
      newExp,
      newLv,
      newSta,
      playerId,
    ]);
  }
  const av = { Lv: newLv, EXP: newExp, Exp: newExp, STA: newSta };

  if (newLv > oldLv) {
    const protagonists = cur
      .execute("SELECT id, hero_model_id, step FROM player_heroes WHERE player_id = ?", [playerId])
      .fetchall();
    let updatedSlot = false;
    for (const pr of protagonists) {
      const mid = Math.trunc(Number(pr.hero_model_id));
      const hm = HERO_MODELS[mid] || {};
      if (Math.trunc(Number(hm.specialType ?? 0)) === 255) {
        const [hp, ap, df] = apk_story_fap_engine.compute_hero_base_stats(
          mid,
          newLv,
          Math.trunc(Number(pr.step ?? 0)),
          HERO_MODELS
        );
        cur.execute(
          "UPDATE player_heroes SET lv = ?, hp = ?, ap = ?, def = ? WHERE id = ?",
          [newLv, hp, ap, df, pr.id]
        );
        updatedSlot = true;
      }
    }
    if (updatedSlot) {
      const [slots, totalFap] = recalcPlayerSlots(conn, playerId);
      av.SlotInfo = slots;
      av.FAP = totalFap;
    }
    try {
      const lvGain = newLv - oldLv;
      const expRow = cur
        .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'explore'", [playerId])
        .fetchone();
      const expState = expRow && (expRow.data_json ?? expRow[0]) ? JSON.parse(expRow.data_json ?? expRow[0]) : {};
      const curRemain = Math.max(0, Number(expState.RemainNum ?? 15));
      const maxRemain = Number(expState.MaxNum ?? 25);
      if (curRemain < maxRemain) {
        expState.RemainNum = Math.min(maxRemain, curRemain + lvGain * 5);
      }
      if ((expState.RemainNum ?? curRemain) >= maxRemain) expState.RecoverTime = 0;
      cur.execute(
        `INSERT INTO player_feature_state (player_id, feature, data_json)
         VALUES (?, 'explore', ?)
         ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
        [playerId, JSON.stringify(expState)]
      );
    } catch {
      // non-fatal explore bonus sync
    }
  }
  return av;
}

function parseFormOrQueryParams(queryObj = {}, bodyStr = "") {
  const params = {};
  if (queryObj && typeof queryObj === "object") {
    for (const [k, v] of Object.entries(queryObj)) {
      if (Array.isArray(v)) params[k] = v.length > 0 ? String(v[0]) : "";
      else if (v !== undefined && v !== null) params[k] = String(v);
    }
  }
  if (bodyStr) {
    try {
      const sp = new URLSearchParams(bodyStr);
      for (const [k, v] of sp.entries()) {
        params[k] = v;
      }
    } catch {
      // ignore non-form body
    }
  }
  return params;
}

function parseSdkInputs(queryObj = {}, bodyStr = "") {
  const params = parseFormOrQueryParams(queryObj, bodyStr);
  const udidVal = params.udid || "";
  if (params.appid === undefined && udidVal.includes("appid=")) {
    const m = /appid=(\d+)$/.exec(udidVal);
    if (m) {
      params.appid = m[1];
      params.udid = udidVal.slice(0, m.index);
    }
  }
  const cleanStr = (v) =>
    String(v ?? "")
      .replace(/[\u0000\u00A0\u200B\uFEFF]/g, "")
      .trim();
  return {
    params,
    account: cleanStr(params.account || params.email || ""),
    pwd: cleanStr(params.pwd || params.password || ""),
    udid: cleanStr(params.udid || ""),
  };
}

const SHARED_PLACEHOLDER_UDIDS = new Set([
  "",
  "0",
  "1",
  "null",
  "undefined",
  "unknown",
  "default",
  "guest",
  "web_uuid_001",
  "web_dev_001",
  "web_imei_001",
  "native-cpp-device",
  "android-unknown",
  "00000000",
  "00000000-0000-0000-0000-000000000000",
  "9774d56d682e549c",
]);

function makeSafeGuestKey(udid) {
  const clean = String(udid || "").trim();
  if (!clean || clean.length < 8 || SHARED_PLACEHOLDER_UDIDS.has(clean.toLowerCase())) {
    return `guest_${nextNumericSecret(12)}`;
  }
  return `guest_${clean}`;
}

const EMAIL_STRICT_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidEmailAddress(raw) {
  const s = String(raw || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim().toLowerCase();
  return s.length >= 5 && s.length <= 120 && EMAIL_STRICT_RE.test(s);
}

export function normalizePhoneVN(raw) {
  const s = String(raw || "").replace(/[\u0000\u00A0\u200B\uFEFF\s.\-()]/g, "").trim();
  if (!s) return "";
  let norm = s;
  if (norm.startsWith("+84")) norm = "0" + norm.slice(3);
  else if (norm.startsWith("84") && norm.length >= 10 && norm.length <= 12) norm = "0" + norm.slice(2);
  if (!/^0\d{8,10}$/.test(norm)) return "";
  return norm;
}

export function getPhoneVariants(raw) {
  const norm = normalizePhoneVN(raw);
  if (!norm) return [];
  const bare = norm.slice(1);
  return [norm, `84${bare}`, `+84${bare}`];
}

export function isValidLoginIdentifier(raw) {
  return isValidEmailAddress(raw) || Boolean(normalizePhoneVN(raw));
}

export function isInternalSystemAccountKey(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return s.startsWith("guest_") || s.startsWith("sso_");
}

export function findAccountByIdentifier(conn, rawIdentifier, { allowLegacyKey = false } = {}) {
  const clean = String(rawIdentifier || "").replace(/[\u0000\u00A0\u200B\uFEFF]/g, "").trim();
  if (!clean) return null;
  const low = clean.toLowerCase();
  const isEmail = isValidEmailAddress(low);
  const normPhone = normalizePhoneVN(clean);

  if (isEmail) {
    const byKey = conn
      .execute("SELECT * FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1", [low])
      .fetchone();
    if (byKey) return byKey;
    const pRows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'portal_profile' AND player_id LIKE 'acct:%'")
      .fetchall();
    for (const pr of pRows) {
      const pid = String(pr.player_id ?? pr[0] ?? "");
      const rawJson = String(pr.data_json ?? pr[1] ?? "");
      if (!pid.startsWith("acct:") || !rawJson) continue;
      try {
        const obj = JSON.parse(rawJson);
        if (String(obj?.email || "").trim().toLowerCase() === low) {
          const aid = pid.slice(5);
          const accRow = conn.execute("SELECT * FROM accounts WHERE account_id = ? LIMIT 1", [aid]).fetchone();
          if (accRow) return accRow;
        }
      } catch { /* ignore */ }
    }
    return null;
  }

  if (normPhone) {
    const variants = getPhoneVariants(normPhone);
    const ph = variants.map(() => "?").join(", ");
    const byPhone = conn
      .execute(
        `SELECT * FROM accounts
         WHERE LOWER(account_key) IN (${ph})
            OR REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), ' ', ''), '-', ''), '.', ''), '(', '') IN (${ph})
         LIMIT 1`,
        [...variants, ...variants]
      )
      .fetchone();
    if (byPhone) return byPhone;
    const pRows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'portal_profile' AND player_id LIKE 'acct:%'")
      .fetchall();
    for (const pr of pRows) {
      const pid = String(pr.player_id ?? pr[0] ?? "");
      const rawJson = String(pr.data_json ?? pr[1] ?? "");
      if (!pid.startsWith("acct:") || !rawJson) continue;
      try {
        const obj = JSON.parse(rawJson);
        if (normalizePhoneVN(obj?.phone) === normPhone) {
          const aid = pid.slice(5);
          const accRow = conn.execute("SELECT * FROM accounts WHERE account_id = ? LIMIT 1", [aid]).fetchone();
          if (accRow) return accRow;
        }
      } catch { /* ignore */ }
    }
    return null;
  }

  if (allowLegacyKey || isInternalSystemAccountKey(low)) {
    return conn
      .execute("SELECT * FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1", [low])
      .fetchone() || null;
  }
  return null;
}

export async function handleSdkTursoRequest(turso, action, queryObj = {}, bodyStr = "") {
  const { params, account, pwd, udid } = parseSdkInputs(queryObj, bodyStr);

  if (action === "register") {
    const normAccount = account.toLowerCase();
    if (!normAccount || !pwd) {
      return { statusCode: 200, data: { State: -1110007, Message: "Account or password empty" } };
    }
    const [existing] = await turso.executeBatch([
      { sql: "SELECT account_id FROM accounts WHERE account_key = ? COLLATE NOCASE LIMIT 1", params: [normAccount] },
    ]);
    if (existing?.rows?.length) {
      return { statusCode: 200, data: { State: -1110006, Message: "Account already exists" } };
    }
    const [salt, pwhash] = await hashPwFastAsync(pwd);
    const token = nextNumericSecret(20);
    const now = nowTs();
    let accId = "";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      accId = await nextAccountIdTurso(turso, { forceScan: attempt > 0 });
      try {
        await turso.executeBatch([
          {
            sql: `INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            params: [accId, normAccount, salt, pwhash, params.phone || "", token, udid, now, now],
          },
        ]);
        break;
      } catch (e) {
        const msg = String(e?.message || e || "");
        const isIdConflict = /UNIQUE constraint failed: accounts\.account_id/i.test(msg);
        if (!isIdConflict || attempt === 2) throw e;
      }
    }
    return {
      statusCode: 200,
      data: {
        State: 1,
        Message: "Thành công",
        Result: { UserID: accId, Token: token, Session: token, PartnerId: "1" },
      },
    };
  }

  if (action === "login") {
    if (!isValidLoginIdentifier(account) && !isInternalSystemAccountKey(account)) {
      return {
        statusCode: 200,
        data: { State: -1110007, Message: "Vui lòng đăng nhập bằng Email (Gmail) hoặc Số điện thoại (không dùng tên nhân vật)!" },
      };
    }
    const phoneVars = getPhoneVariants(account);
    let row = null;
    if (phoneVars.length > 0) {
      const ph = phoneVars.map(() => "?").join(", ");
      const [res] = await turso.executeBatch([
        {
          sql: `SELECT * FROM accounts WHERE account_key IN (${ph}) OR REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), ' ', ''), '-', ''), '.', '') IN (${ph}) LIMIT 1`,
          params: [...phoneVars, ...phoneVars],
        },
      ]);
      row = res?.rows?.[0] || null;
    } else {
      const [res] = await turso.executeBatch([
        { sql: "SELECT * FROM accounts WHERE account_key = ? COLLATE NOCASE LIMIT 1", params: [account] },
      ]);
      row = res?.rows?.[0] || null;
    }
    if (!row && (isValidEmailAddress(account) || phoneVars.length > 0)) {
      try {
        const [pRes] = await turso.executeBatch([
          { sql: "SELECT player_id, data_json FROM player_feature_state WHERE feature = 'portal_profile' AND player_id LIKE 'acct:%'", params: [] },
        ]);
        const low = account.toLowerCase();
        const normP = normalizePhoneVN(account);
        for (const pr of pRes?.rows || []) {
          const pid = String(pr?.player_id || "");
          if (!pid.startsWith("acct:")) continue;
          try {
            const obj = JSON.parse(String(pr?.data_json || "{}"));
            const matchEmail = isValidEmailAddress(low) && String(obj?.email || "").trim().toLowerCase() === low;
            const matchPhone = Boolean(normP && normalizePhoneVN(obj?.phone) === normP);
            if (matchEmail || matchPhone) {
              const [aRes] = await turso.executeBatch([{ sql: "SELECT * FROM accounts WHERE account_id = ? LIMIT 1", params: [pid.slice(5)] }]);
              row = aRes?.rows?.[0] || null;
              if (row) break;
            }
          } catch { /* ignore */ }
        }
      } catch { /* ignore */ }
    }
    if (!row) {
      return { statusCode: 200, data: { State: -1110001, Message: "Account does not exist" } };
    }
    if (!(await verifyPwAsync(pwd, row.pw_salt, row.pw_hash))) {
      return { statusCode: 200, data: { State: -1110005, Message: "Password incorrect" } };
    }
    const rawToken = String(row.handoff_token || "").trim();
    const token = (rawToken && rawToken !== "mock_session_active") ? rawToken : nextNumericSecret(20);
    const now = nowTs();
    if (!String(row.pw_hash || "").startsWith("v2m:")) {
      const [, fastHash] = await hashPwFastAsync(pwd, row.pw_salt);
      await turso.executeBatch([
        {
          sql: "UPDATE accounts SET handoff_token = ?, last_login_at = ?, pw_hash = ? WHERE account_id = ?",
          params: [token, now, fastHash, row.account_id],
        },
      ]);
    } else {
      await turso.executeBatch([
        {
          sql: "UPDATE accounts SET handoff_token = ?, last_login_at = ? WHERE account_id = ?",
          params: [token, now, row.account_id],
        },
      ]);
    }
    return {
      statusCode: 200,
      data: {
        State: 1,
        Message: "Thành công",
        Result: { UserID: row.account_id, Token: token, Session: token, PartnerId: "1" },
      },
    };
  }

  if (action === "exists") {
    if (!isValidLoginIdentifier(account) && !isInternalSystemAccountKey(account)) {
      return { statusCode: 200, data: { State: -1110007, Message: "Vui lòng nhập Email (Gmail) hoặc Số điện thoại!" } };
    }
    const phoneVars = getPhoneVariants(account);
    let found = false;
    if (phoneVars.length > 0) {
      const ph = phoneVars.map(() => "?").join(", ");
      const [res] = await turso.executeBatch([
        {
          sql: `SELECT account_id FROM accounts WHERE account_key IN (${ph}) OR REPLACE(REPLACE(REPLACE(COALESCE(phone, ''), ' ', ''), '-', ''), '.', '') IN (${ph}) LIMIT 1`,
          params: [...phoneVars, ...phoneVars],
        },
      ]);
      found = Boolean(res?.rows?.length);
    } else {
      const [res] = await turso.executeBatch([
        { sql: "SELECT account_id FROM accounts WHERE account_key = ? COLLATE NOCASE LIMIT 1", params: [account] },
      ]);
      found = Boolean(res?.rows?.length);
    }
    if (found) {
      return { statusCode: 200, data: { State: 1, Message: "Thành công", Result: { UserID: "1" } } };
    }
    return { statusCode: 200, data: { State: -1110001, Message: "Account does not exist" } };
  }

  if (action === "default") {
    const guestKey = makeSafeGuestKey(udid);
    const [res] = await turso.executeBatch([
      { sql: "SELECT * FROM accounts WHERE account_key = ?", params: [guestKey] },
    ]);
    const row = res?.rows?.[0];
    const token = (row && String(row.handoff_token || "").trim()) || nextNumericSecret(16);
    const now = nowTs();
    let accId = "";
    if (row) {
      accId = row.account_id;
      await turso.executeBatch([
        {
          sql: "UPDATE accounts SET handoff_token = ?, last_login_at = ? WHERE account_id = ?",
          params: [token, now, accId],
        },
      ]);
    } else {
      let guestAccId = "";
      const [gSalt, gPwhash] = await hashPwFastAsync("guest");
      for (let attempt = 0; attempt < 3; attempt += 1) {
        guestAccId = await nextAccountIdTurso(turso, { forceScan: attempt > 0 });
        try {
          await turso.executeBatch([
            {
              sql: `INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
                    VALUES (?, ?, ?, ?, '', ?, ?, ?, ?)`,
              params: [guestAccId, guestKey, gSalt, gPwhash, token, udid, now, now],
            },
          ]);
          break;
        } catch (e) {
          const msg = String(e?.message || e || "");
          const isIdConflict = /UNIQUE constraint failed: accounts\.account_id/i.test(msg);
          if (!isIdConflict || attempt === 2) throw e;
        }
      }
      accId = guestAccId;
    }
    return {
      statusCode: 200,
      data: {
        State: 1,
        Message: "Thành công",
        Result: { UserID: accId, Token: token, Session: token, PartnerId: "1" },
      },
    };
  }

  return { statusCode: 200, data: { State: 1, Message: "Thành công", Result: { UserID: "1" } } };
}

const PWD_RESET_OTP_STORE = new Map(); // normEmail -> { hash, salt, expiresAt, lastSentAt, attempts, hourWindowStart, hourCount }
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_COOLDOWN_MS = 60 * 1000; // 60 seconds between sends
const OTP_MAX_PER_HOUR = 5;
const OTP_MAX_ATTEMPTS = 5;

function hashOtpCode(salt, code) {
  return crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

function pruneExpiredResetOtps(nowMs) {
  if (PWD_RESET_OTP_STORE.size <= 500) return;
  for (const [k, v] of PWD_RESET_OTP_STORE.entries()) {
    if (nowMs > v.expiresAt && nowMs - v.hourWindowStart > 3600_000) {
      PWD_RESET_OTP_STORE.delete(k);
    }
  }
}

async function sendBrevoOtpEmail(toEmail, otpCode) {
  const apiKey = String(process.env.BREVO_API_KEY || "").trim();
  const senderEmail = String(process.env.BREVO_SENDER_EMAIL || "").trim();
  const senderName = String(process.env.BREVO_SENDER_NAME || "InuYasha - Khuyển Dạ Xoa").trim();
  if (!apiKey || !senderEmail) {
    throw new Error("Hệ thống chưa cấu hình gửi mail Brevo (thiếu BREVO_API_KEY hoặc BREVO_SENDER_EMAIL).");
  }
  const htmlContent = `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#161320;color:#f5f2eb;border-radius:12px;border:1px solid #d4af37;">
      <h2 style="margin:0 0 12px;color:#f5c542;text-align:center;">InuYasha — Khôi Phục Mật Khẩu</h2>
      <p style="font-size:14px;line-height:1.6;color:#e5e0d5;">Xin chào,</p>
      <p style="font-size:14px;line-height:1.6;color:#e5e0d5;">Bạn vừa yêu cầu đặt lại mật khẩu cho tài khoản <strong>${toEmail}</strong>. Mã xác thực OTP của bạn là:</p>
      <div style="margin:20px 0;padding:16px;text-align:center;background:#241e35;border-radius:10px;border:1px dashed #f5c542;">
        <span style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#ffd86b;">${otpCode}</span>
      </div>
      <p style="font-size:13px;color:#bfb8aa;">Mã có hiệu lực trong <strong>5 phút</strong> và chỉ dùng 1 lần. Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.</p>
    </div>
  `.trim();

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;
  try {
    const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail }],
        subject: `[InuYasha] Mã OTP đặt lại mật khẩu: ${otpCode}`,
        htmlContent,
      }),
      signal: controller ? controller.signal : undefined,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Brevo API lỗi HTTP ${resp.status}: ${errText.slice(0, 160)}`);
    }
    return true;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const loginFailByAccount = new Map();
export function signPeerAccountQuery(account) {
  const norm = String(account || "").trim().toLowerCase();
  return crypto.createHmac("sha256", _getClusterSsoSecret()).update(`peer-acc:${norm}`).digest("hex").slice(0, 24);
}

export async function handleSdkRequest(dbManager, action, queryObj = {}, bodyStr = "") {
  const { params, account, pwd, udid } = parseSdkInputs(queryObj, bodyStr);

  const conn = dbManager.getConnection();
  try {
    const cursor = conn.cursor();
    if (action === "register_otp_send") {
      const normEmail = mailOtp.normalizeEmail(params.verify_email || params.email || account);
      const normAccount = String(account || normEmail).trim().toLowerCase();
      const sendRes = await mailOtp.sendRegisterOtp(conn, { email: normEmail, account: normAccount });
      if (!sendRes.ok) {
        return {
          statusCode: 200,
          data: { State: sendRes.state || -1110015, Message: sendRes.error || "Không thể gửi mã OTP!" },
        };
      }
      return {
        statusCode: 200,
        data: {
          State: 1,
          Message: sendRes.message,
          Result: { ExpiresIn: sendRes.expiresInSec || 300, Cooldown: sendRes.cooldownSec || 60 },
        },
      };
    }

    if (action === "register") {
      const rawAcc = String(account || "").trim().toLowerCase();
      const rawVerifyEmail = mailOtp.normalizeEmail(params.verify_email || params.email || (isValidEmailAddress(rawAcc) ? rawAcc : ""));
      const verifyEmail = isValidEmailAddress(rawVerifyEmail) ? rawVerifyEmail : "";
      const normPhone = normalizePhoneVN(params.phone || (!verifyEmail ? rawAcc : ""));

      // Strict policy: account_key MUST be Email (preferred for 2-way Game + Portal compat) or normalized Phone (never character name / plain username)
      let normAccount = "";
      if (isValidEmailAddress(rawAcc)) normAccount = rawAcc;
      else if (verifyEmail) normAccount = verifyEmail;
      else if (normPhone) normAccount = normPhone;

      if (!normAccount || !pwd) {
        return {
          statusCode: 200,
          data: { State: -1110007, Message: "Vui lòng đăng ký bằng Email (Gmail) hoặc Số điện thoại hợp lệ (không dùng tên nhân vật)!" },
        };
      }
      if (findAccountByIdentifier(conn, normAccount)) {
        return {
          statusCode: 200,
          data: { State: -1110006, Message: "Email hoặc Số điện thoại này đã được đăng ký!" },
        };
      }
      if (verifyEmail && verifyEmail !== normAccount && findAccountByIdentifier(conn, verifyEmail)) {
        return {
          statusCode: 200,
          data: { State: -1110006, Message: "Địa chỉ Email này đã được đăng ký cho tài khoản khác!" },
        };
      }
      if (normPhone && normPhone !== normAccount && findAccountByIdentifier(conn, normPhone)) {
        return {
          statusCode: 200,
          data: { State: -1110006, Message: "Số điện thoại này đã được đăng ký cho tài khoản khác!" },
        };
      }
      const requireOtp = mailOtp.isRegisterOtpRequired(conn);
      if (requireOtp) {
        if (!verifyEmail) {
          return {
            statusCode: 200,
            data: { State: -1110007, Message: "Vui lòng nhập Email (Gmail) hợp lệ để xác thực mã OTP khi đăng ký!" },
          };
        }
        const otpCode = String(params.otp || params.code || "").replace(/\D+/g, "").trim();
        const otpRes = mailOtp.verifyAndConsumeRegisterOtp(conn, { email: verifyEmail, otp: otpCode });
        if (!otpRes.ok) {
          return {
            statusCode: 200,
            data: { State: otpRes.state || -1110010, Message: otpRes.error || "Mã OTP không hợp lệ hoặc đã hết hạn!" },
          };
        }
      }
      const accId = nextSeqId(conn, "account");
      const [salt, pwhash] = await hashPwFastAsync(pwd);
      const token = nextNumericSecret(20);
      const now = nowTs();
      cursor.execute(
        `INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [accId, normAccount, salt, pwhash, normPhone, token, udid, now, now]
      );
      if (verifyEmail || normPhone) {
        mp.saveSharedState(conn, `acct:${accId}`, "portal_profile", {
          email: verifyEmail,
          phone: normPhone,
          updatedAt: now,
        });
      }
      conn.commit();
      return {
        statusCode: 200,
        data: {
          State: 1,
          Message: "Đăng ký thành công!",
          Result: { UserID: accId, AccountKey: normAccount, Token: token, Session: token, PartnerId: "1" },
        },
      };
    }

    if (action === "login") {
      const isSysKey = isInternalSystemAccountKey(account);
      if (!isSysKey && !isValidLoginIdentifier(account)) {
        return {
          statusCode: 200,
          data: {
            State: -1110007,
            Message: "Vui lòng đăng nhập bằng Email (Gmail) hoặc Số điện thoại (không dùng tên nhân vật)!",
          },
        };
      }
      const row = findAccountByIdentifier(conn, account, { allowLegacyKey: isSysKey });
      if (!row) {
        return {
          statusCode: 200,
          data: { State: -1110001, Message: "Account does not exist" },
        };
      }
      const loginFailKey = String(account).trim().toLowerCase();
      const loginFail = loginFailByAccount.get(loginFailKey);
      if (loginFail?.until > Date.now()) {
        return {
          statusCode: 200,
          data: { State: -1110005, Message: "Sai mật khẩu quá nhiều lần, vui lòng thử lại sau vài phút" },
        };
      }
      if (!(await verifyPwAsync(pwd, row.pw_salt, row.pw_hash))) {
        const now = Date.now();
        const current = loginFailByAccount.get(loginFailKey);
        if (!(current?.until > now)) {
          const count = (current?.count || 0) + 1;
          const failure = count >= 8
            ? { count: 0, until: now + 10 * 60 * 1000 }
            : { count, until: 0 };
          if (!loginFailByAccount.has(loginFailKey) && loginFailByAccount.size >= 5000) {
            for (const [key, entry] of loginFailByAccount) {
              if (entry.until > 0 && entry.until <= now) loginFailByAccount.delete(key);
            }
            if (loginFailByAccount.size >= 5000) {
              loginFailByAccount.delete(loginFailByAccount.keys().next().value);
            }
          }
          loginFailByAccount.set(loginFailKey, failure);
        }
        return {
          statusCode: 200,
          data: { State: -1110005, Message: "Password incorrect" },
        };
      }
      loginFailByAccount.delete(loginFailKey);
      const rawToken = String(row.handoff_token || "").trim();
      const token = (rawToken && rawToken !== "mock_session_active") ? rawToken : nextNumericSecret(20);
      const now = nowTs();
      // Transparently upgrade legacy 100k-iter PBKDF2 hashes to fast v2m: (10k-iter) on login
      if (!String(row.pw_hash || "").startsWith("v2m:")) {
        const [newSalt, newHash] = await hashPwFastAsync(pwd);
        cursor.execute(
          "UPDATE accounts SET handoff_token = ?, last_login_at = ?, pw_salt = ?, pw_hash = ? WHERE account_id = ?",
          [token, now, newSalt, newHash, row.account_id]
        );
      } else {
        cursor.execute(
          "UPDATE accounts SET handoff_token = ?, last_login_at = ? WHERE account_id = ?",
          [token, now, row.account_id]
        );
      }
      conn.commit();
      return {
        statusCode: 200,
        data: {
          State: 1,
          Message: "Thành công",
          Result: { UserID: row.account_id, Token: token, Session: token, PartnerId: "1" },
        },
      };
    }

    if (action === "exists") {
      const isSysKey = isInternalSystemAccountKey(account);
      if (!isSysKey && !isValidLoginIdentifier(account)) {
        return {
          statusCode: 200,
          data: { State: -1110007, Message: "Vui lòng nhập Email (Gmail) hoặc Số điện thoại (không dùng tên nhân vật)!" },
        };
      }
      const existsRow = findAccountByIdentifier(conn, account, { allowLegacyKey: isSysKey });
      if (existsRow) {
        const result = { UserID: "1" };
        const peerSig = String(queryObj?._peerSig || "").trim();
        if (peerSig && peerSig === signPeerAccountQuery(account)) {
          result.AccountId = String(existsRow.account_id || "");
          result.AccountKey = String(existsRow.account_key || "");
          const prof = mp.loadSharedState(conn, `acct:${existsRow.account_id}`, "portal_profile", () => ({}));
          result.Phone = normalizePhoneVN(existsRow.phone || prof?.phone || "");
          result.Email = isValidEmailAddress(prof?.email)
            ? String(prof.email).trim().toLowerCase()
            : (isValidEmailAddress(existsRow.account_key) ? String(existsRow.account_key).trim().toLowerCase() : "");
        }
        return {
          statusCode: 200,
          data: { State: 1, Message: "Thành công", Result: result },
        };
      }
      return {
        statusCode: 200,
        data: { State: -1110001, Message: "Account does not exist" },
      };
    }

    if (action === "otp_send" || action === "pwdfindback") {
      if (!isValidLoginIdentifier(account)) {
        return {
          statusCode: 200,
          data: { State: -1110007, Message: "Vui lòng nhập đúng Email (Gmail) hoặc Số điện thoại đã đăng ký!" },
        };
      }
      const row = findAccountByIdentifier(conn, account);
      if (!row) {
        return {
          statusCode: 200,
          data: { State: -1110001, Message: "Email hoặc Số điện thoại này chưa đăng ký tài khoản!" },
        };
      }
      const prof = mp.loadSharedState(conn, `acct:${row.account_id}`, "portal_profile", () => ({}));
      const targetEmail = isValidEmailAddress(prof?.email)
        ? String(prof.email).trim().toLowerCase()
        : (isValidEmailAddress(row.account_key) ? String(row.account_key).trim().toLowerCase() : "");
      if (!targetEmail) {
        return {
          statusCode: 200,
          data: { State: -1110007, Message: "Tài khoản này chưa liên kết Email nhận mã OTP, vui lòng liên hệ Admin!" },
        };
      }
      const normEmail = targetEmail;
      const otpStoreKey = String(row.account_id);
      const nowMs = Date.now();
      pruneExpiredResetOtps(nowMs);
      const prev = PWD_RESET_OTP_STORE.get(otpStoreKey) || PWD_RESET_OTP_STORE.get(normEmail);
      if (prev) {
        const waitMs = OTP_COOLDOWN_MS - (nowMs - prev.lastSentAt);
        if (waitMs > 0) {
          const waitSec = Math.ceil(waitMs / 1000);
          return {
            statusCode: 200,
            data: { State: -1110013, Message: `Vui lòng đợi ${waitSec} giây trước khi gửi lại mã OTP!` },
          };
        }
        const sameHour = nowMs - prev.hourWindowStart < 3600_000;
        if (sameHour && prev.hourCount >= OTP_MAX_PER_HOUR) {
          return {
            statusCode: 200,
            data: { State: -1110014, Message: "Bạn đã yêu cầu OTP quá nhiều lần trong 1 giờ. Vui lòng thử lại sau!" },
          };
        }
      }
      const otpCode = String(crypto.randomInt(100000, 1000000));
      const salt = crypto.randomBytes(12).toString("hex");
      try {
        await mailOtp.sendOtpEmail(conn, { toEmail: normEmail, otpCode, purpose: "reset", account: normEmail });
      } catch (mailErr) {
        console.warn("[SDK OTP] Mail send failed:", mailErr?.message || mailErr);
        return {
          statusCode: 200,
          data: { State: -1110015, Message: String(mailErr?.message || "Không thể gửi email OTP lúc này, vui lòng thử lại sau!") },
        };
      }
      const sameHour = prev && nowMs - prev.hourWindowStart < 3600_000;
      const otpRecord = {
        hash: hashOtpCode(salt, otpCode),
        salt,
        expiresAt: nowMs + OTP_TTL_MS,
        lastSentAt: nowMs,
        attempts: 0,
        hourWindowStart: sameHour ? prev.hourWindowStart : nowMs,
        hourCount: sameHour ? prev.hourCount + 1 : 1,
      };
      PWD_RESET_OTP_STORE.set(otpStoreKey, otpRecord);
      PWD_RESET_OTP_STORE.set(normEmail, otpRecord);
      return {
        statusCode: 200,
        data: {
          State: 1,
          Message: "Đã gửi mã OTP 6 số về email! Vui lòng kiểm tra Hộp thư đến (hoặc Spam).",
          Result: { ExpiresIn: 300, Cooldown: 60 },
        },
      };
    }

    if (action === "otp_reset") {
      const otpInput = String(params.otp || params.code || "").replace(/\D+/g, "").trim();
      if (!isValidLoginIdentifier(account) || !otpInput || !pwd) {
        return {
          statusCode: 200,
          data: { State: -1110007, Message: "Vui lòng nhập đầy đủ Email/SĐT, mã OTP và mật khẩu mới!" },
        };
      }
      const row = findAccountByIdentifier(conn, account);
      if (!row) {
        return {
          statusCode: 200,
          data: { State: -1110001, Message: "Tài khoản không tồn tại!" },
        };
      }
      const otpStoreKey = String(row.account_id);
      const normEmail = account.toLowerCase();
      const entry = PWD_RESET_OTP_STORE.get(otpStoreKey) || PWD_RESET_OTP_STORE.get(normEmail);
      const nowMs = Date.now();
      if (!entry || nowMs > entry.expiresAt) {
        PWD_RESET_OTP_STORE.delete(otpStoreKey);
        PWD_RESET_OTP_STORE.delete(normEmail);
        return {
          statusCode: 200,
          data: { State: -1110010, Message: "Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng gửi lại mã mới!" },
        };
      }
      if (entry.attempts >= OTP_MAX_ATTEMPTS) {
        PWD_RESET_OTP_STORE.delete(otpStoreKey);
        PWD_RESET_OTP_STORE.delete(normEmail);
        return {
          statusCode: 200,
          data: { State: -1110011, Message: "Nhập sai mã OTP quá 5 lần. Vui lòng yêu cầu mã mới!" },
        };
      }
      const expectedBuf = Buffer.from(entry.hash, "hex");
      const actualBuf = Buffer.from(hashOtpCode(entry.salt, otpInput), "hex");
      const matched = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
      if (!matched) {
        entry.attempts += 1;
        const left = Math.max(0, OTP_MAX_ATTEMPTS - entry.attempts);
        if (left <= 0) {
          PWD_RESET_OTP_STORE.delete(otpStoreKey);
          PWD_RESET_OTP_STORE.delete(normEmail);
        }
        return {
          statusCode: 200,
          data: {
            State: -1110012,
            Message: left > 0 ? `Mã OTP không đúng! (Còn ${left} lần thử)` : "Mã OTP không đúng! Vui lòng gửi lại mã mới.",
          },
        };
      }
      PWD_RESET_OTP_STORE.delete(otpStoreKey);
      PWD_RESET_OTP_STORE.delete(normEmail);
      const [newSalt, newHash] = await hashPwFastAsync(pwd);
      cursor.execute(
        "UPDATE accounts SET pw_salt = ?, pw_hash = ?, handoff_token = '' WHERE account_id = ?",
        [newSalt, newHash, row.account_id]
      );
      cursor.execute("DELETE FROM sessions WHERE account_id = ?", [row.account_id]);
      conn.commit();
      return {
        statusCode: 200,
        data: {
          State: 1,
          Message: "Đổi mật khẩu thành công! Vui lòng đăng nhập lại bằng mật khẩu mới.",
          Result: { UserID: row.account_id },
        },
      };
    }

    if (action === "default") {
      const guestKey = makeSafeGuestKey(udid);
      const row = cursor
        .execute("SELECT * FROM accounts WHERE account_key = ?", [guestKey])
        .fetchone();
      const token = (row && String(row.handoff_token || "").trim()) || nextNumericSecret(16);
      const now = nowTs();
      let accId = "";
      if (row) {
        accId = row.account_id;
        cursor.execute(
          "UPDATE accounts SET handoff_token = ?, last_login_at = ? WHERE account_id = ?",
          [token, now, accId]
        );
      } else {
        accId = nextSeqId(conn, "account");
        const [salt, pwhash] = await hashPwFastAsync("guest");
        cursor.execute(
          `INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
           VALUES (?, ?, ?, ?, '', ?, ?, ?, ?)`,
          [accId, guestKey, salt, pwhash, token, udid, now, now]
        );
      }
      conn.commit();
      return {
        statusCode: 200,
        data: {
          State: 1,
          Message: "Thành công",
          Result: { UserID: accId, Token: token, Session: token, PartnerId: "1" },
        },
      };
    }

    return {
      statusCode: 200,
      data: { State: 1, Message: "Thành công", Result: { UserID: "1" } },
    };
  } finally {
    conn.close();
  }
}

function isNonTrivialAuthToken(val) {
  if (typeof val !== "string") return false;
  const s = val.trim();
  if (!s) return false;
  const low = s.toLowerCase();
  if (
    s === "{}" ||
    s === "[]" ||
    low === "null" ||
    low === "undefined" ||
    s === "[object Object]" ||
    low === "mock_session_active" ||
    SHARED_PLACEHOLDER_UDIDS.has(low)
  ) {
    return false;
  }
  return true;
}

export function extractServerlistCandidates(queryObj = {}, bodyStr = "") {
  const params = parseFormOrQueryParams(queryObj, bodyStr);
  const userIdParam = params.UserID || "";
  const loginInfoParam = params.LoginInfo || "";
  const cleanUid = typeof userIdParam === "string" ? userIdParam.trim() : String(userIdParam || "").trim();

  let handoffToken = "";
  if (loginInfoParam) {
    const infoJson = safeParseJson(loginInfoParam, null);
    if (infoJson && typeof infoJson === "object" && !Array.isArray(infoJson)) {
      if (typeof infoJson.sessionId === "string" || typeof infoJson.sessionId === "number") {
        const sid = String(infoJson.sessionId).trim();
        if (isNonTrivialAuthToken(sid)) handoffToken = sid;
      } else if (infoJson.sessionId && typeof infoJson.sessionId === "object") {
        const nested = infoJson.sessionId.Session || infoJson.sessionId.Token || infoJson.sessionId.sessionId || "";
        if (typeof nested === "string" && isNonTrivialAuthToken(nested)) handoffToken = nested.trim();
      } else if (typeof infoJson.token === "string" && isNonTrivialAuthToken(infoJson.token)) {
        handoffToken = infoJson.token.trim();
      } else if (typeof infoJson.uid === "string" || typeof infoJson.uid === "number") {
        const uid = String(infoJson.uid).trim();
        if (isNonTrivialAuthToken(uid)) handoffToken = uid;
      }
    } else if (typeof loginInfoParam === "string" || typeof loginInfoParam === "number") {
      const raw = String(loginInfoParam).trim();
      if (isNonTrivialAuthToken(raw)) handoffToken = raw;
    }
  }
  if (handoffToken && handoffToken.startsWith("sso1.")) {
    const parsed = verifyClusterSsoToken(handoffToken);
    if (parsed && parsed.handoffToken) handoffToken = parsed.handoffToken;
  }
  const safeUid = isNonTrivialAuthToken(cleanUid) ? cleanUid : "";
  return {
    handoffToken,
    userIdParam: safeUid,
    // Strictly prioritize secret handoffToken; never treat sequential account_id as sufficient proof alone.
    cands: [...new Set([handoffToken].map((v) => String(v || "").trim()).filter(isNonTrivialAuthToken))],
  };
}

function resolveChatHostPort(serverOrigin) {
  try {
    const u = new URL(serverOrigin || "http://127.0.0.1:8089");
    const port = u.port || (u.protocol === "https:" ? "443" : "80");
    return `${u.hostname}:${port}`;
  } catch {
    return "127.0.0.1:8089";
  }
}

function _getClusterSsoSecret() {
  return String(process.env.INU_SSO_SECRET || process.env.ADMIN_KEY || "inu-cluster-sso-v1").trim();
}

export function signClusterSsoToken(accountId, handoffToken, accountKey = "") {
  const acc = String(accountId || "").trim();
  const tok = String(handoffToken || "").trim();
  const key = String(accountKey || "").trim();
  if (!acc || !tok) return tok;
  if (key) {
    const keyB64 = Buffer.from(key, "utf8").toString("base64url");
    const payload = `${acc}.${tok}.${keyB64}`;
    const sig = crypto
      .createHmac("sha256", _getClusterSsoSecret())
      .update(payload)
      .digest("hex")
      .slice(0, 16);
    return `sso2.${acc}.${tok}.${keyB64}.${sig}`;
  }
  const payload = `${acc}.${tok}`;
  const sig = crypto
    .createHmac("sha256", _getClusterSsoSecret())
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  return `sso1.${acc}.${tok}.${sig}`;
}

export function verifyClusterSsoToken(raw) {
  const s = String(raw || "").trim();
  if (s.startsWith("sso2.")) {
    const parts = s.split(".");
    if (parts.length !== 5) return null;
    const [, acc, tok, keyB64, sig] = parts;
    if (!acc || !tok || !keyB64 || !sig) return null;
    const expected = crypto
      .createHmac("sha256", _getClusterSsoSecret())
      .update(`${acc}.${tok}.${keyB64}`)
      .digest("hex")
      .slice(0, 16);
    if (sig.length !== expected.length) return null;
    try {
      if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
    } catch {
      if (sig !== expected) return null;
    }
    let accountKey = "";
    try {
      accountKey = Buffer.from(keyB64, "base64url").toString("utf8").trim();
    } catch {}
    return { accountId: acc, handoffToken: tok, accountKey };
  }
  if (!s.startsWith("sso1.")) return null;
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  const [, acc, tok, sig] = parts;
  if (!acc || !tok || !sig) return null;
  const expected = crypto
    .createHmac("sha256", _getClusterSsoSecret())
    .update(`${acc}.${tok}`)
    .digest("hex")
    .slice(0, 16);
  if (sig.length !== expected.length) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    if (sig !== expected) return null;
  }
  return { accountId: acc, handoffToken: tok, accountKey: "" };
}

function buildServerlistResponse(serverOrigin, accountId, handoffToken, history, clientServers = null, accountKey = "") {
  const defaultOrigin = String(serverOrigin || "http://127.0.0.1:8089").replace(/\/+$/, "");
  const serverRows =
    Array.isArray(clientServers) && clientServers.length > 0
      ? clientServers
      : admin_engine.formatServersForClient(admin_engine.DEFAULT_SERVERS);
  const hasRemoteCluster = serverRows.some(
    (s) => s.ApiUrl && /^https?:\/\//i.test(s.ApiUrl) && s.ApiUrl.replace(/\/+$/, "") !== defaultOrigin
  );
  const loginInfoToken =
    hasRemoteCluster && accountId && handoffToken
      ? signClusterSsoToken(accountId, handoffToken, accountKey)
      : handoffToken;
  return {
    statusCode: 200,
    data: {
      Code: 0,
      Message: "Thành công",
      Data: {
        ServerHistory: history.filter((sid) => serverRows.some((s) => s.ServerID === sid)),
        Server: serverRows.map((s) => {
          const effOrigin =
            s.ApiUrl && /^https?:\/\//i.test(s.ApiUrl) ? s.ApiUrl.replace(/\/+$/, "") : defaultOrigin;
          return {
            ServerID: s.ServerID,
            ServerName: s.ServerName,
            ServerUrl: effOrigin,
            ApiUrl: effOrigin,
            ChatServerUrl: resolveChatHostPort(effOrigin),
            ServerState: s.ServerState,
            ServerHeat: s.ServerHeat,
          };
        }),
        Resource: {},
        UserInfo: {
          UserID: accountId,
          LoginInfo: loginInfoToken,
          PartnerId: "1",
        },
      },
    },
  };
}

export async function handleServerlistTursoRequest(turso, bodyStr = "", serverOrigin = "http://127.0.0.1:8089", queryObj = {}) {
  const { handoffToken, userIdParam, cands } = extractServerlistCandidates(queryObj, bodyStr);
  let accountId = "";
  let resolvedHandoff = "";
  let history = [];
  let clientServers = null;

  const queries = [
    {
      sql: "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'admin_servers'",
      params: [mp.GLOBAL_SCOPE],
    },
    {
      sql: "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'legacy_account_id_map'",
      params: [mp.GLOBAL_SCOPE],
    },
    // SECURITY: Match strictly by secret handoff_token (never by bare sequential account_id or email)
    ...cands.map((cand) => ({
      sql: `SELECT a.account_id, a.account_key, a.handoff_token, p.server_id
            FROM accounts a
            LEFT JOIN players p ON p.account_id = a.account_id
            WHERE a.handoff_token = ? AND a.handoff_token != ''
            ORDER BY CASE WHEN p.is_new_player = 0 THEN 0 ELSE 1 END ASC, p.last_login_time DESC`,
      params: [cand],
    })),
  ];

  const resList = await turso.executeBatch(queries);
  const srvRow = resList?.[0]?.rows?.[0];
  if (srvRow?.data_json) {
    const parsed = safeParseJson(srvRow.data_json, null);
    if (parsed) {
      clientServers = admin_engine.formatServersForClient(parsed);
    }
  }
  const legacyMap = safeParseJson(resList?.[1]?.rows?.[0]?.data_json, {});

  let accountKey = "";
  if (cands.length > 0) {
    const matchedRows = resList.slice(2).find((r) => r?.rows?.length)?.rows || [];
    if (matchedRows.length > 0) {
      const matchedAccId = String(matchedRows[0].account_id || "");
      const mappedUid = userIdParam && legacyMap && typeof legacyMap === "object" ? String(legacyMap[userIdParam] || "") : "";
      const uidMatches =
        !userIdParam ||
        userIdParam === matchedAccId ||
        userIdParam === handoffToken ||
        (mappedUid && mappedUid === matchedAccId);
      if (uidMatches) {
        accountId = matchedAccId;
        accountKey = String(matchedRows[0].account_key || "").trim();
        if (isNonTrivialAuthToken(String(matchedRows[0].handoff_token || ""))) {
          resolvedHandoff = String(matchedRows[0].handoff_token).trim();
        }
        const seen = new Set();
        for (const r of matchedRows) {
          const sid = Number(r.server_id || 0);
          if (sid > 0 && !seen.has(sid)) {
            seen.add(sid);
            history.push(sid);
          }
        }
      }
    }
  }
  return buildServerlistResponse(serverOrigin, accountId, resolvedHandoff, history, clientServers, accountKey);
}

export function handleServerlistRequest(dbManager, bodyStr = "", serverOrigin = "http://127.0.0.1:8089", queryObj = {}) {
  const { handoffToken, userIdParam, cands } = extractServerlistCandidates(queryObj, bodyStr);
  let accountId = "";
  let accountKey = "";
  let resolvedHandoff = "";
  let history = [];
  let clientServers = null;

  const conn = dbManager.getConnection();
  try {
    clientServers = admin_engine.getServerListForClient(conn);
    const cur = conn.cursor();
    let accRow = null;
    // SECURITY: Match strictly by secret handoff_token (never leak handoff_token from bare UserID/email)
    for (const cand of cands) {
      accRow = cur
        .execute(
          "SELECT account_id, account_key, handoff_token FROM accounts WHERE handoff_token = ? AND handoff_token != '' LIMIT 1",
          [cand]
        )
        .fetchone();
      if (accRow) break;
    }
    if (accRow) {
      const matchedAccId = String(accRow.account_id || "");
      const mappedUid = userIdParam ? resolveLegacyAccountId(conn, userIdParam) : "";
      const uidMatches =
        !userIdParam ||
        userIdParam === matchedAccId ||
        userIdParam === handoffToken ||
        (mappedUid && mappedUid === matchedAccId);
      if (uidMatches) {
        accountId = matchedAccId;
        accountKey = String(accRow.account_key || "").trim();
        if (isNonTrivialAuthToken(String(accRow.handoff_token || ""))) {
          resolvedHandoff = String(accRow.handoff_token).trim();
        }
        const rows = cur
          .execute(
            "SELECT server_id FROM players WHERE account_id = ? ORDER BY CASE WHEN is_new_player = 0 THEN 0 ELSE 1 END ASC, last_login_time DESC",
            [accountId]
          )
          .fetchall();
        for (const r of rows) {
          const sid = Number(r.server_id || 0);
          if (sid > 0 && !history.includes(sid)) history.push(sid);
        }
      }
    }
  } finally {
    conn.close();
  }

  return buildServerlistResponse(serverOrigin, accountId, resolvedHandoff, history, clientServers, accountKey);
}

// Snake_case compatibility aliases
export const save_guide_info = saveGuideInfo;
export const get_player_full_init = getPlayerFullInit;
export const _empty_equip_slot = emptyEquipSlot;
export const _empty_treasure_slot = emptyTreasureSlot;
export const build_slot_info = buildSlotInfo;
export const recalc_player_slots = recalcPlayerSlots;
export const compute_red_dot_info = computeRedDotInfo;
export const _chapter_box_ids = chapterBoxIds;
export const _resolve_box_suffix = resolveBoxSuffix;
export const _load_battle_node_graph = loadBattleNodeGraph;
export const _repair_player_battle_progress = repairPlayerBattleProgress;
export const get_chapter_dict = getChapterDict;
export const upsert_player_goods = upsertPlayerGoods;
export const make_hero_row_and_dict = makeHeroRowAndDict;
export const check_level_up = checkLevelUp;
