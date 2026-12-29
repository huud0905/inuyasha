import * as mp from "./multiplayer_store.js";

export const LOSE_PER_DAY = 3;
export const REAL_SLOTS = 3;
export const LV_GAP = 10;
export const NIGHT_HOURS = 8;

const FEATURE = "treasurelootprotect";
const DEBRIS_CATEGORY = "treasure_debris";
const VN_OFFSET_SEC = 7 * 3600;
const DAY_SEC = 86400;
const LIST_TTL_SEC = 30 * 60;
const LIST_MAX_ENTRIES = 3000;
const MAX_NEWS = 10;
const MAX_IDS = 40;

const shownLists = new Map();

function defaultState() {
  return { EndTime: 0, Day: 0, Lost: 0, By: {}, News: [], Ids: [] };
}

// Quy đổi sang chỉ số ngày theo giờ Việt Nam (UTC+7).
function vnDayIndex(now) {
  return Math.floor((now + VN_OFFSET_SEC) / DAY_SEC);
}

function rollDay(state, now) {
  const today = vnDayIndex(now);
  if (state.Day !== today) {
    state.Day = today;
    state.Lost = 0;
    state.By = {};
  }
}

function hasShard(conn, playerId, shardId) {
  const row = conn
    .execute(
      "SELECT num FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
      [playerId, DEBRIS_CATEGORY, shardId]
    )
    .fetchone();
  return Boolean(row && Number(row.num) > 0);
}

export function isNight(now) {
  const hour = ((Math.floor((now + VN_OFFSET_SEC) / 3600) % 24) + 24) % 24;
  return hour < NIGHT_HOURS;
}

export function canLose(conn, victimId, attackerId, shardId, now) {
  if (!victimId || isNight(now)) return false;
  if (attackerId != null && String(victimId) === String(attackerId)) return false;
  if (
    mp.isBotPlayerId(victimId) ||
    mp.isQaPlayerId(victimId) ||
    mp.isHostedGuestPlayerId(victimId)
  ) {
    return false;
  }

  const state = mp.loadSharedState(conn, victimId, FEATURE, defaultState);
  if ((Number(state.EndTime) || 0) > now) return false;

  // Không ghi DB trong canLose: chỉ quy chiếu sang ngày hôm nay khi đọc.
  const today = vnDayIndex(now);
  const lostToday = state.Day === today ? Number(state.Lost) || 0 : 0;
  if (lostToday >= LOSE_PER_DAY) return false;

  if (attackerId != null && state.Day === today && state.By && typeof state.By === "object") {
    const key = String(attackerId);
    if (Object.prototype.hasOwnProperty.call(state.By, key) && state.By[key]) {
      return false;
    }
  }

  return hasShard(conn, victimId, shardId);
}

export function findOwners(conn, attackerId, shardId, now) {
  if (isNight(now) || mp.isQaPlayerId(attackerId)) return [];

  const attacker = conn
    .execute("SELECT lv FROM players WHERE player_id = ?", [attackerId])
    .fetchone();
  if (!attacker) return [];

  const serverId = mp.getPlayerServerId(conn, attackerId);
  const minLv = (Number(attacker.lv) || 0) - LV_GAP;

  const rows = conn
    .execute(
      `SELECT p.player_id, p.player_name, p.lv, p.fap, p.head_image_id
       FROM players p
       WHERE p.is_new_player = 0
         AND p.player_id != ?
         AND COALESCE(p.server_id, 1) = ?
         AND p.lv >= ?
         AND EXISTS (
           SELECT 1 FROM player_goods g
           WHERE g.player_id = p.player_id
             AND g.category = ?
             AND g.goods_model_id = ?
             AND g.num > 0
         )
       ORDER BY RANDOM()
       LIMIT 20`,
      [attackerId, serverId, minLv, DEBRIS_CATEGORY, shardId]
    )
    .fetchall();

  const out = [];
  for (const row of rows) {
    if (canLose(conn, row.player_id, attackerId, shardId, now)) {
      out.push({
        player_id: row.player_id,
        player_name: row.player_name,
        lv: row.lv,
        fap: row.fap,
        head_image_id: row.head_image_id,
      });
      if (out.length >= REAL_SLOTS) break;
    }
  }
  return out;
}

export function rememberList(attackerId, shardId, ids, now) {
  const key = String(attackerId);
  if (shownLists.has(key)) {
    shownLists.delete(key);
  }
  while (shownLists.size >= LIST_MAX_ENTRIES) {
    shownLists.delete(shownLists.keys().next().value);
  }
  shownLists.set(key, {
    d: shardId,
    ids: new Set(Array.from(ids || [], String)),
    at: now,
  });
}

export function wasListed(attackerId, victimId, shardId, now) {
  const entry = shownLists.get(String(attackerId));
  if (!entry) return false;
  if (now - entry.at > LIST_TTL_SEC) return false;
  if (String(entry.d) !== String(shardId)) return false;
  return entry.ids.has(String(victimId));
}

export function takeShard(conn, attackerId, attackerName, victimId, shardId, now) {
  if (!canLose(conn, victimId, attackerId, shardId, now)) return false;

  const row = conn
    .execute(
      "SELECT num FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
      [victimId, DEBRIS_CATEGORY, shardId]
    )
    .fetchone();
  const num = row ? Number(row.num) : 0;
  if (num <= 0) return false;

  // Mọi câu lệnh ghi đều giữ player_id = ? trong WHERE để lớp lưu trữ nhận diện người bị thay đổi.
  if (num > 1) {
    conn.execute(
      "UPDATE player_goods SET num = num - 1 WHERE player_id = ? AND category = ? AND goods_model_id = ? AND num > 1",
      [victimId, DEBRIS_CATEGORY, shardId]
    );
  } else {
    conn.execute(
      "DELETE FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ? AND num <= 1",
      [victimId, DEBRIS_CATEGORY, shardId]
    );
  }

  const state = mp.loadSharedState(conn, victimId, FEATURE, defaultState);
  rollDay(state, now);
  state.Lost = (Number(state.Lost) || 0) + 1;
  if (!state.By || typeof state.By !== "object") state.By = {};
  state.By[String(attackerId)] = 1;

  const news = Array.isArray(state.News) ? state.News.slice() : [];
  news.push({ N: String(attackerName ?? ""), D: shardId, T: now });
  state.News = news.slice(-MAX_NEWS);

  const ids = Array.isArray(state.Ids) ? state.Ids.slice() : [];
  if (!ids.includes(shardId)) {
    ids.push(shardId);
    if (ids.length > MAX_IDS) {
      ids.splice(0, ids.length - MAX_IDS);
    }
  }
  state.Ids = ids;

  mp.saveSharedState(conn, victimId, FEATURE, state);
  return true;
}

export function clearTruce(conn, playerId, now) {
  const state = mp.loadSharedState(conn, playerId, FEATURE, defaultState);
  if ((Number(state.EndTime) || 0) > now) {
    rollDay(state, now);
    state.EndTime = 0;
    mp.saveSharedState(conn, playerId, FEATURE, state);
  }
}

export function readNews(conn, playerId) {
  const state = mp.loadSharedState(conn, playerId, FEATURE, defaultState);
  const news = Array.isArray(state.News) ? state.News : [];
  const ids = Array.isArray(state.Ids) ? state.Ids : [];
  if (news.length > 0 || ids.length > 0) {
    state.News = [];
    state.Ids = [];
    mp.saveSharedState(conn, playerId, FEATURE, state);
  }
  return { News: news, Ids: ids };
}
