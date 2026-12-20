// Theo dõi tiến độ Cấp / Lực Chiến (fap) / VIP theo ngày cho biểu đồ trang chủ
// và thống kê phân bố cấp độ công khai. Thiết kế chi phí thấp cho 0.1 vCPU, không ném lỗi.

import * as mp from "./multiplayer_store.js";

const VN_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 86400000;
const CHUNK_SIZE = 50;
const MAX_LAST_KEY_ENTRIES = 50000;
const DIST_CACHE_TTL_MS = 5 * 60_000;
const DIST_CACHE_MAX_ENTRIES = 200;

export const DDL_TABLE =
  "CREATE TABLE IF NOT EXISTS player_progress_daily (player_id TEXT NOT NULL, day INTEGER NOT NULL, server_id INTEGER NOT NULL DEFAULT 0, lv INTEGER NOT NULL DEFAULT 1, fap INTEGER NOT NULL DEFAULT 0, vip INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (player_id, day))";

export const UPSERT_SQL =
  "INSERT INTO player_progress_daily (player_id, day, server_id, lv, fap, vip, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(player_id, day) DO UPDATE SET server_id = excluded.server_id, lv = excluded.lv, fap = excluded.fap, vip = excluded.vip, updated_at = excluded.updated_at";

const LEVEL_BUCKETS = [
  { label: "1–29", min: 1, max: 29 },
  { label: "30–59", min: 30, max: 59 },
  { label: "60–89", min: 60, max: 89 },
  { label: "90–119", min: 90, max: 119 },
  { label: "120–149", min: 120, max: 149 },
  { label: "150–199", min: 150, max: 199 },
  { label: "200+", min: 200, max: null },
];

// Bộ lọc người chơi thật giống portal_api.js
const NON_BOT_CLAUSE =
  "player_name IS NOT NULL AND TRIM(player_name) != '' AND LOWER(player_id) NOT LIKE 'bot%' AND LOWER(player_id) NOT LIKE 'guest%'";

let sampling = false;
let tursoDdlDone = false;
let localDdlDone = false;

// Bộ nhớ đệm tránh ghi lặp cùng một trạng thái trong ngày: playerId -> "day|lv|fap|vip"
const lastKey = new Map();

// Bộ nhớ đệm phân bố cấp độ: `${serverId}:${hiddenServerIds.join(",")}` -> { ts, data }
const distCache = new Map();

function normalizeMs(ms) {
  const n = Number(ms);
  return Number.isFinite(n) ? n : Date.now();
}

function clampNonNeg(val, fallback = 0) {
  return Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, mp.safeInt(val, fallback)));
}

function emptyDistribution() {
  return {
    total: 0,
    buckets: LEVEL_BUCKETS.map((b) => ({ label: b.label, min: b.min, max: b.max, count: 0 })),
  };
}

function isExcludedPlayerId(pid) {
  return Boolean(
    mp.isBotPlayerId?.(pid) ||
      mp.isHostedGuestPlayerId?.(pid) ||
      mp.isQaPlayerId?.(pid)
  );
}

// Trả về ngày theo giờ Việt Nam (UTC+7) dưới dạng số nguyên YYYYMMDD
export function vnDay(ms = Date.now()) {
  const d = new Date(normalizeMs(ms) + VN_OFFSET_MS);
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}

// Trả về unix seconds của 00:00 giờ Việt Nam (UTC+7) trong ngày chứa ms
export function vnDayStartSec(ms = Date.now()) {
  const ts = normalizeMs(ms);
  const vnDayIndex = Math.floor((ts + VN_OFFSET_MS) / DAY_MS);
  return Math.floor((vnDayIndex * DAY_MS - VN_OFFSET_MS) / 1000);
}

// Lấy mẫu tiến độ các người chơi hoạt động trong ngày hôm nay và upsert khi có thay đổi
export async function sampleProgress({ turso, getConn, nowMs = Date.now() } = {}) {
  if (sampling) return { ok: true, rows: 0, skipped: true };
  if (typeof getConn !== "function") return { ok: false, rows: 0, error: "missing getConn" };

  sampling = true;
  try {
    const ts = normalizeMs(nowMs);
    const day = vnDay(ts);
    const dayStartSec = vnDayStartSec(ts);
    const nowSec = Math.floor(ts / 1000);

    // Đọc danh sách người chơi đăng nhập hôm nay từ SQLite nội bộ rồi đóng kết nối ngay
    let rawRows = [];
    let readConn = null;
    try {
      readConn = getConn();
      rawRows =
        readConn
          .execute(
            "SELECT player_id, server_id, lv, fap, vip FROM players WHERE last_login_time >= ? AND player_name IS NOT NULL AND TRIM(player_name) != ''",
            [dayStartSec]
          )
          ?.fetchall?.() || [];
    } finally {
      try {
        readConn?.close?.();
      } catch {
        // bỏ qua lỗi đóng kết nối
      }
    }

    const pending = [];
    for (const r of rawRows) {
      const pid = String(r?.player_id || "").trim();
      if (!pid || isExcludedPlayerId(pid)) continue;

      const serverId = clampNonNeg(r.server_id, 0);
      const lv = clampNonNeg(r.lv, 1);
      const fap = clampNonNeg(r.fap, 0);
      const vip = clampNonNeg(r.vip, 0);
      const key = `${day}|${lv}|${fap}|${vip}`;

      if (lastKey.get(pid) === key) continue;
      pending.push({
        pid,
        key,
        stmt: { sql: UPSERT_SQL, params: [pid, day, serverId, lv, fap, vip, nowSec] },
      });
    }

    if (pending.length === 0) return { ok: true, rows: 0 };

    if (lastKey.size > MAX_LAST_KEY_ENTRIES) {
      lastKey.clear();
    }

    let written = 0;
    if (turso) {
      if (!tursoDdlDone) {
        await turso.executeBatch([{ sql: DDL_TABLE, params: [] }], { transactional: false });
        tursoDdlDone = true;
      }
      for (let i = 0; i < pending.length; i += CHUNK_SIZE) {
        const chunk = pending.slice(i, i + CHUNK_SIZE);
        await turso.executeBatch(
          chunk.map((item) => item.stmt),
          { transactional: false }
        );
        for (const item of chunk) {
          lastKey.set(item.pid, item.key);
        }
        if (lastKey.size > MAX_LAST_KEY_ENTRIES) {
          lastKey.clear();
        }
        written += chunk.length;
      }
    } else {
      let writeConn = null;
      try {
        writeConn = getConn();
        if (!localDdlDone) {
          writeConn.execute(DDL_TABLE, [])?.fetchall?.();
          localDdlDone = true;
        }
        for (const item of pending) {
          writeConn.execute(item.stmt.sql, item.stmt.params)?.fetchall?.();
        }
        writeConn.commit?.();
      } finally {
        try {
          writeConn?.close?.();
        } catch {
          // bỏ qua lỗi đóng kết nối
        }
      }
      // Chỉ cập nhật lastKey sau khi commit thành công
      for (const item of pending) {
        lastKey.set(item.pid, item.key);
      }
      if (lastKey.size > MAX_LAST_KEY_ENTRIES) {
        lastKey.clear();
      }
      written = pending.length;
    }

    return { ok: true, rows: written };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  } finally {
    sampling = false;
  }
}

// Truy vấn chuỗi tiến độ theo danh sách playerId (tối đa 10 nhân vật, 7..180 ngày)
export async function queryProgress({ turso, getConn, playerIds, days = 60, nowMs = Date.now() } = {}) {
  try {
    const seen = new Set();
    const ids = [];
    if (Array.isArray(playerIds)) {
      for (const raw of playerIds) {
        const pid = String(raw || "").trim();
        if (!pid || seen.has(pid)) continue;
        seen.add(pid);
        ids.push(pid);
        if (ids.length >= 10) break;
      }
    }
    if (ids.length === 0) return {};

    const clampedDays = Math.max(7, Math.min(180, mp.safeInt(days, 60)));
    const minDay = vnDay(normalizeMs(nowMs) - (clampedDays - 1) * DAY_MS);
    const placeholders = ids.map(() => "?").join(",");
    const sql = `SELECT player_id, day, lv, fap, vip FROM player_progress_daily WHERE player_id IN (${placeholders}) AND day >= ? ORDER BY day ASC LIMIT 2000`;
    const params = [...ids, minDay];

    let rows = [];
    if (turso) {
      try {
        const res = await turso.executeBatch([{ sql, params }], { transactional: false });
        rows = Array.isArray(res) && res[0] && Array.isArray(res[0].rows) ? res[0].rows : [];
      } catch {
        return {};
      }
    } else if (typeof getConn === "function") {
      let conn = null;
      try {
        conn = getConn();
        rows = conn.execute(sql, params)?.fetchall?.() || [];
      } catch (err) {
        if (String(err?.message || err).toLowerCase().includes("no such table")) {
          return {};
        }
        return {};
      } finally {
        try {
          conn?.close?.();
        } catch {
          // bỏ qua lỗi đóng kết nối
        }
      }
    }

    const out = {};
    for (const r of rows) {
      const pid = String(r?.player_id || "").trim();
      if (!pid) continue;
      if (!out[pid]) out[pid] = [];
      out[pid].push({
        day: Number(r.day) || 0,
        lv: Number(r.lv) || 0,
        fap: Number(r.fap) || 0,
        vip: Number(r.vip) || 0,
      });
    }
    return out;
  } catch {
    return {};
  }
}

// Thống kê phân bố cấp độ công khai (1 truy vấn GROUP BY, cache 5 phút)
export function levelDistribution(conn, { serverId = 0, hiddenServerIds = [] } = {}) {
  try {
    const sid = Math.max(0, mp.safeInt(serverId, 0));
    const hidden = Array.isArray(hiddenServerIds)
      ? hiddenServerIds.map((x) => mp.safeInt(x, -1)).filter((x) => x >= 0)
      : [];
    const cacheKey = `${sid}:${hidden.join(",")}`;
    const now = Date.now();
    const cached = distCache.get(cacheKey);
    if (cached && now - cached.ts < DIST_CACHE_TTL_MS) {
      return cached.data;
    }

    const hiddenServerClause = hidden.length
      ? ` AND (server_id IS NULL OR server_id NOT IN (${hidden.map(() => "?").join(",")}))`
      : "";
    const whereClause =
      sid > 0
        ? `WHERE server_id = ? AND ${NON_BOT_CLAUSE}`
        : `WHERE ${NON_BOT_CLAUSE}${hiddenServerClause}`;
    const params = sid > 0 ? [sid] : hidden;

    const sql = `SELECT CASE WHEN lv < 30 THEN 0 WHEN lv < 60 THEN 1 WHEN lv < 90 THEN 2 WHEN lv < 120 THEN 3 WHEN lv < 150 THEN 4 WHEN lv < 200 THEN 5 ELSE 6 END AS b, COUNT(*) AS n FROM players ${whereClause} GROUP BY b`;
    const rows = conn.execute(sql, params)?.fetchall?.() || [];

    const counts = new Array(LEVEL_BUCKETS.length).fill(0);
    let total = 0;
    for (const r of rows) {
      const idx = mp.safeInt(r?.b, -1);
      const count = Math.max(0, mp.safeInt(r?.n, 0));
      if (idx >= 0 && idx < counts.length) {
        counts[idx] += count;
        total += count;
      }
    }

    const data = {
      total,
      buckets: LEVEL_BUCKETS.map((b, i) => ({
        label: b.label,
        min: b.min,
        max: b.max,
        count: counts[i],
      })),
    };

    if (distCache.size > DIST_CACHE_MAX_ENTRIES) {
      distCache.clear();
    }
    distCache.set(cacheKey, { ts: now, data });
    return data;
  } catch {
    return emptyDistribution();
  }
}
