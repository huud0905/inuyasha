// Quản lý nhật ký lỗi máy chủ và máy khách (error_log).
// Bộ đệm trên RAM, flush từng đợt xuống Turso hoặc SQLite cục bộ. Không ném lỗi ra ngoài gameplay.

const MAX_BUFFERED = 5000;
const CHUNK_SIZE = 50;
const DEDUPE_CAP = 5000;
const CLEANUP_INTERVAL_SEC = 6 * 3600; // Dọn dẹp bản ghi cũ tối đa mỗi 6 giờ
const RETENTION_SEC = 180 * 86400; // Giữ 180 ngày

const DDL_TABLE =
  "CREATE TABLE IF NOT EXISTS error_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, last_ts INTEGER NOT NULL, kind TEXT NOT NULL, player_id TEXT NOT NULL DEFAULT '', server_id INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', count INTEGER NOT NULL DEFAULT 1, seen INTEGER NOT NULL DEFAULT 0)";

const DDL_INDEXES = [
  "CREATE INDEX IF NOT EXISTS idx_error_log_kind ON error_log(kind, id)",
  "CREATE INDEX IF NOT EXISTS idx_error_log_player ON error_log(player_id, id)",
  "CREATE INDEX IF NOT EXISTS idx_error_log_seen ON error_log(seen, id)",
  "CREATE INDEX IF NOT EXISTS idx_error_log_ts ON error_log(ts)",
];

const INSERT_SQL =
  "INSERT INTO error_log (ts, last_ts, kind, player_id, server_id, source, message, detail, count, seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

const SENSITIVE_KEY_RE = /pwd|pass|otp|code|token|secret|key|sign|session/i;

let buffer = []; // Hàng chờ ghi DB: Array<{ts, last_ts, kind, player_id, server_id, source, message, detail, count, seen}>
let flushingPromise = null;
let ddlDone = false;
let lastCleanupTs = 0;
let statFlushedRows = 0;
let statFlushErrors = 0;

// Bộ nhớ chống lặp lỗi client: Map<"playerId|text200", lastTs>
const clientDedupeMap = new Map();
// Giới hạn tần suất ghi lỗi theo người chơi: Map<playerId, number[]> (danh sách timestamp giây trong 1h)
const clientRateMap = new Map();

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

// Làm sạch object detail, loại bỏ key nhạy cảm ngoại trừ key "kind"
function sanitizeDetail(detail) {
  if (detail == null) return "{}";
  let target = detail;
  if (typeof detail === "string") {
    target = { ghi_chu: detail };
  } else if (typeof detail !== "object") {
    target = { ghi_chu: String(detail) };
  }

  try {
    const clean = {};
    for (const [k, v] of Object.entries(target)) {
      if (k !== "kind" && SENSITIVE_KEY_RE.test(k)) continue;
      clean[k] = v;
    }
    const json = JSON.stringify(clean);
    return json.length > 2000 ? json.slice(0, 2000) : json;
  } catch {
    return "{}";
  }
}

// Đảm bảo bảng và index tồn tại trước khi đọc hoặc ghi
async function ensureDdl({ turso, getConn }) {
  if (ddlDone) return;
  if (turso) {
    try {
      await turso.executeBatch(
        [
          { sql: DDL_TABLE, params: [] },
          ...DDL_INDEXES.map((sql) => ({ sql, params: [] })),
        ],
        { transactional: false }
      );
      ddlDone = true;
    } catch {
      // bỏ qua, có thể thử lại ở lần sau
    }
  } else if (typeof getConn === "function") {
    let conn = null;
    try {
      conn = getConn();
      conn.execute(DDL_TABLE, [])?.fetchall?.();
      for (const idxSql of DDL_INDEXES) conn.execute(idxSql, [])?.fetchall?.();
      conn.commit?.();
      ddlDone = true;
    } catch {
      // bỏ qua
    } finally {
      try {
        conn?.close?.();
      } catch {
        // bỏ qua
      }
    }
  }
}

// Thực thi truy vấn SELECT hoặc UPDATE đơn (lan truyền lỗi DB)
async function execSql({ turso, getConn, sql, params = [] }) {
  await ensureDdl({ turso, getConn });
  if (turso) {
    const res = await turso.executeBatch([{ sql, params }], { transactional: false });
    return Array.isArray(res) && res[0] && Array.isArray(res[0].rows) ? res[0].rows : [];
  }
  if (typeof getConn === "function") {
    let conn = null;
    try {
      conn = getConn();
      const res = conn.execute(sql, params)?.fetchall?.() || [];
      conn.commit?.();
      return res;
    } finally {
      try {
        conn?.close?.();
      } catch {
        // bỏ qua
      }
    }
  }
  return [];
}

// Ghi nhận một lỗi vào bộ đệm RAM (đồng bộ, không ném ngoại lệ)
export function recordError({ kind, playerId, source, message, detail, serverId, ts } = {}) {
  try {
    const curTs = Number.isFinite(ts) && ts > 0 ? Math.floor(ts) : nowSec();
    const safeKind = String(kind || "khac").slice(0, 40);
    const safePlayerId = String(playerId || "").slice(0, 40);
    const safeSource = String(source || "").slice(0, 120);
    const safeMsg = String(message || "").slice(0, 500);
    const safeServerId = Number.isInteger(serverId) ? serverId : parseInt(serverId, 10) || 0;
    const safeDetail = sanitizeDetail(detail);

    // Gom cụm nếu cùng kind + playerId + source + message trong buffer (ngoại trừ "mat_qua", "sot_thuong")
    const canAggregate = safeKind !== "mat_qua" && safeKind !== "sot_thuong";
    if (canAggregate) {
      for (let i = buffer.length - 1; i >= 0; i--) {
        const item = buffer[i];
        if (
          item.kind === safeKind &&
          item.player_id === safePlayerId &&
          item.source === safeSource &&
          item.message === safeMsg
        ) {
          item.count += 1;
          item.last_ts = curTs;
          return;
        }
      }
    }

    // Kiểm tra tràn bộ đệm MAX_BUFFERED
    if (buffer.length >= MAX_BUFFERED) {
      let dropIdx = buffer.findIndex(
        (r) => r.kind === "may_khach" || r.kind === "thieu_du_lieu"
      );
      if (dropIdx === -1) dropIdx = 0;
      buffer.splice(dropIdx, 1);
    }

    buffer.push({
      ts: curTs,
      last_ts: curTs,
      kind: safeKind,
      player_id: safePlayerId,
      server_id: safeServerId,
      source: safeSource,
      message: safeMsg,
      detail: safeDetail,
      count: 1,
      seen: 0,
    });
  } catch {
    // Không bao giờ ném lỗi ra ngoài luồng gameplay
  }
}

// Game gửi lỗi dạng base64, kèm tiền tố tiếng Trung; đổi thành câu tiếng Việt dễ đọc.
export function readableClientError(raw) {
  let text = String(raw == null ? "" : raw).trim();
  if (text.length >= 12 && text.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    const buf = Buffer.from(text, "base64");
    const decoded = buf.toString("utf8");
    if (!decoded.includes("\uFFFD") && !/[\x00-\x08\x0E-\x1F]/.test(decoded) && buf.toString("base64") === text) text = decoded.trim();
  }
  return text
    .replace(/^设备'([^']*)' 出错：/, (_, dev) => (dev.trim() ? `[${dev.trim()}] ` : ""))
    .replace(/^设备'([^']*)' 缺少文件：/, (_, dev) => `Thiếu tệp${dev.trim() ? ` (máy ${dev.trim()})` : ""}: `)
    .replace(/表“([^”]*)”中缺少Id为“([^”]*)”的条目/, (_, table, id) => `Bảng ${table} thiếu mã ${id}`);
}

// Ghi nhận lỗi gửi lên từ client (chống spam, dedupe)
export function recordClientErrors({ playerId, serverId, source, errors } = {}) {
  try {
    if (!Array.isArray(errors) || errors.length === 0) return;
    const pid = String(playerId || "");
    const now = nowSec();

    // Giới hạn kích thước clientRateMap tối đa 5000 keys
    if (clientRateMap.size >= 5000) {
      const oldestKey = clientRateMap.keys().next().value;
      if (oldestKey !== undefined) clientRateMap.delete(oldestKey);
    }

    // Giới hạn tối đa 30 lỗi / người chơi / giờ
    let playerTimestamps = clientRateMap.get(pid);
    if (!playerTimestamps) {
      playerTimestamps = [];
      clientRateMap.set(pid, playerTimestamps);
    }
    // Lọc bỏ mốc quá 1 giờ
    const oneHourAgo = now - 3600;
    let validStart = 0;
    while (validStart < playerTimestamps.length && playerTimestamps[validStart] <= oneHourAgo) {
      validStart++;
    }
    if (validStart > 0) playerTimestamps.splice(0, validStart);

    const slice = errors.slice(0, 10);
    for (const rawErr of slice) {
      if (playerTimestamps.length >= 30) break;
      const text = readableClientError(rawErr);
      if (!text) continue;

      const dedupeKey = `${pid}|${text.slice(0, 200)}`;
      const lastSeen = clientDedupeMap.get(dedupeKey);
      if (lastSeen && now - lastSeen < 3600) {
        continue;
      }

      // Giới hạn dung lượng clientDedupeMap
      if (clientDedupeMap.size >= DEDUPE_CAP) {
        const oldestKey = clientDedupeMap.keys().next().value;
        if (oldestKey !== undefined) clientDedupeMap.delete(oldestKey);
      }
      clientDedupeMap.set(dedupeKey, now);
      playerTimestamps.push(now);

      const kind = (text.startsWith("表") || text.startsWith("Bảng ") || text.startsWith("Thiếu tệp")) ? "thieu_du_lieu" : "may_khach";
      // Bản cài: cửa sổ đã đóng trước khi máy chủ trả lời thì mọi hàm của nó thành nil, không phải lỗi mất dữ liệu.
      const closedEarly = /^\[InuYashaNative\w*\] \[HttpClient\] callback error: .*attempt to call a nil value \(method '/.test(text);
      recordError({
        kind,
        playerId: pid,
        serverId,
        source: source || "client",
        message: text,
        detail: closedEarly ? { ghi_chu: "Thường do người chơi đóng cửa sổ trước khi máy chủ trả lời, không mất gì." } : {},
        ts: now,
      });
    }
  } catch {
    // Không làm gián đoạn gameplay
  }
}

// Xử lý ghi bộ đệm xuống database
async function doFlushErrorLog({ turso, getConn } = {}) {
  if (buffer.length === 0) return { ok: true, rows: 0 };

  const snap = buffer;
  buffer = [];
  let written = 0;

  try {
    await ensureDdl({ turso, getConn });

    if (turso) {
      for (let i = 0; i < snap.length; i += CHUNK_SIZE) {
        const chunk = snap.slice(i, i + CHUNK_SIZE);
        await turso.executeBatch(
          chunk.map((r) => ({
            sql: INSERT_SQL,
            params: [
              r.ts,
              r.last_ts,
              r.kind,
              r.player_id,
              r.server_id,
              r.source,
              r.message,
              r.detail,
              r.count,
              r.seen,
            ],
          })),
          { transactional: false }
        );
        written = i + chunk.length;
      }
    } else {
      if (typeof getConn !== "function") {
        buffer = snap.concat(buffer);
        if (buffer.length > MAX_BUFFERED) buffer = buffer.slice(buffer.length - MAX_BUFFERED);
        return { ok: false, rows: 0 };
      }
      let conn = null;
      try {
        conn = getConn();
        for (let i = 0; i < snap.length; i++) {
          const r = snap[i];
          conn
            .execute(INSERT_SQL, [
              r.ts,
              r.last_ts,
              r.kind,
              r.player_id,
              r.server_id,
              r.source,
              r.message,
              r.detail,
              r.count,
              r.seen,
            ])
            ?.fetchall?.();
          written = i + 1;
        }
        conn.commit?.();
      } finally {
        try {
          conn?.close?.();
        } catch {
          // bỏ qua
        }
      }
    }

    statFlushedRows += written;

    // Dọn dẹp bản ghi cũ hơn 180 ngày (tối đa một lần mỗi 6 giờ)
    const now = nowSec();
    if (now - lastCleanupTs >= CLEANUP_INTERVAL_SEC) {
      lastCleanupTs = now;
      const expireTs = now - RETENTION_SEC;
      try {
        if (turso) {
          await turso.executeBatch(
            [{ sql: "DELETE FROM error_log WHERE ts < ?", params: [expireTs] }],
            { transactional: false }
          );
        } else if (typeof getConn === "function") {
          let c = null;
          try {
            c = getConn();
            c.execute("DELETE FROM error_log WHERE ts < ?", [expireTs])?.fetchall?.();
            c.commit?.();
          } finally {
            c?.close?.();
          }
        }
      } catch {
        // bỏ qua lỗi dọn dẹp
      }
    }

    return { ok: true, rows: written };
  } catch (err) {
    statFlushErrors += 1;
    try {
      buffer = snap.slice(written).concat(buffer);
      if (buffer.length > MAX_BUFFERED) buffer = buffer.slice(buffer.length - MAX_BUFFERED);
    } catch {
      // bỏ qua
    }
    return { ok: false, rows: written, error: err?.message || String(err) };
  }
}

// Flush bộ đệm dạng single-flight
export function flushErrorLog(opts = {}) {
  if (flushingPromise) return flushingPromise;
  flushingPromise = doFlushErrorLog(opts).finally(() => {
    flushingPromise = null;
  });
  return flushingPromise;
}

// Chuyển đổi một dòng từ DB hoặc buffer sang dạng chuẩn
function normalizeRow(row) {
  const get = (name, idx) => (row[name] !== undefined ? row[name] : row[idx]);
  let detailObj = {};
  const rawDetail = get("detail", 8);
  if (typeof rawDetail === "string" && rawDetail.trim()) {
    try {
      detailObj = JSON.parse(rawDetail);
    } catch {
      detailObj = { ghi_chu: rawDetail };
    }
  } else if (typeof rawDetail === "object" && rawDetail !== null) {
    detailObj = rawDetail;
  }

  const out = {
    id: Number(get("id", 0)) || 0,
    ts: Number(get("ts", 1)) || 0,
    last_ts: Number(get("last_ts", 2)) || 0,
    kind: String(get("kind", 3) || ""),
    player_id: String(get("player_id", 4) || ""),
    server_id: Number(get("server_id", 5)) || 0,
    source: String(get("source", 6) || ""),
    message: String(get("message", 7) || ""),
    detail: detailObj,
    count: Number(get("count", 9)) || 1,
    seen: Number(get("seen", 10)) || 0,
  };
  if (row.pending) out.pending = true;
  return out;
}

// Truy vấn danh sách lỗi theo bộ lọc
export async function queryErrorLog({
  turso,
  getConn,
  kind,
  playerId,
  q,
  onlyUnseen,
  beforeId = 0,
  limit = 200,
} = {}) {
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));
  const conds = [];
  const params = [];

  if (kind) {
    conds.push("kind = ?");
    params.push(String(kind));
  }
  if (playerId) {
    conds.push("player_id = ?");
    params.push(String(playerId));
  }
  if (onlyUnseen) {
    conds.push("seen = 0");
  }
  if (beforeId > 0) {
    conds.push("id < ?");
    params.push(Number(beforeId));
  }
  if (q) {
    const escaped = String(q).replace(/([%_\\])/g, "\\$1");
    conds.push("(message LIKE ? ESCAPE '\\' OR source LIKE ? ESCAPE '\\')");
    params.push(`%${escaped}%`, `%${escaped}%`);
  }

  const whereClause = conds.length > 0 ? `WHERE ${conds.join(" AND ")}` : "";
  const sql = `SELECT id, ts, last_ts, kind, player_id, server_id, source, message, detail, count, seen FROM error_log ${whereClause} ORDER BY id DESC LIMIT ?`;
  params.push(safeLimit);

  const dbRows = await execSql({ turso, getConn, sql, params });
  const resultRows = [];

  // Ghép các dòng đang chờ trong buffer nếu beforeId === 0
  if (!beforeId || beforeId <= 0) {
    const lowerQ = q ? String(q).toLowerCase() : null;
    for (let i = buffer.length - 1; i >= 0; i--) {
      const b = buffer[i];
      if (kind && b.kind !== kind) continue;
      if (playerId && b.player_id !== playerId) continue;
      if (onlyUnseen && b.seen !== 0) continue;
      if (lowerQ) {
        const msgOk = b.message && b.message.toLowerCase().includes(lowerQ);
        const srcOk = b.source && b.source.toLowerCase().includes(lowerQ);
        if (!msgOk && !srcOk) continue;
      }
      resultRows.push(normalizeRow({ ...b, id: 0, pending: true }));
      if (resultRows.length >= safeLimit) break;
    }
  }

  for (const r of dbRows) {
    if (resultRows.length >= safeLimit) break;
    resultRows.push(normalizeRow(r));
  }

  let nextBeforeId = 0;
  if (dbRows.length >= safeLimit) {
    for (let i = resultRows.length - 1; i >= 0; i--) {
      if (resultRows[i].id > 0) {
        nextBeforeId = resultRows[i].id;
        break;
      }
    }
  }

  return { rows: resultRows, nextBeforeId };
}

// Báo cáo tổng hợp số lượng lỗi
export async function errorLogSummary({ turso, getConn } = {}) {
  await ensureDdl({ turso, getConn });
  const now = nowSec();
  const dayAgo = now - 86400;

  // Lấy thống kê unseen và maxId từ DB
  const sumSql =
    "SELECT kind, COUNT(*) as cnt, MAX(id) as max_id FROM error_log WHERE seen = 0 GROUP BY kind";
  const daySql =
    "SELECT COUNT(*) as cnt, MAX(id) as max_id FROM error_log WHERE last_ts >= ?";

  const [sumRows, dayRows] = await Promise.all([
    execSql({ turso, getConn, sql: sumSql, params: [] }),
    execSql({ turso, getConn, sql: daySql, params: [dayAgo] }),
  ]);

  let totalUnseen = 0;
  const byKind = {};
  let maxId = 0;

  for (const r of sumRows) {
    const k = r.kind !== undefined ? r.kind : r[0];
    const c = Number(r.cnt !== undefined ? r.cnt : r[1]) || 0;
    const m = Number(r.max_id !== undefined ? r.max_id : r[2]) || 0;
    byKind[k] = (byKind[k] || 0) + c;
    totalUnseen += c;
    if (m > maxId) maxId = m;
  }

  let last24h = 0;
  if (dayRows && dayRows.length > 0) {
    const r = dayRows[0];
    last24h = Number(r.cnt !== undefined ? r.cnt : r[0]) || 0;
    const m = Number(r.max_id !== undefined ? r.max_id : r[1]) || 0;
    if (m > maxId) maxId = m;
  }

  // Cộng dồn các dòng chưa ghi trong buffer
  for (const b of buffer) {
    if (b.seen === 0) {
      totalUnseen += 1;
      byKind[b.kind] = (byKind[b.kind] || 0) + 1;
    }
    if (b.last_ts >= dayAgo) {
      last24h += 1;
    }
  }

  return { unseen: totalUnseen, byKind, last24h, maxId };
}

// Đánh dấu đã xem tất cả lỗi có id <= uptoId
export async function markErrorsSeen({ turso, getConn, uptoId } = {}) {
  const idNum = Number(uptoId) || 0;
  if (idNum <= 0) return { ok: true };
  const sql = "UPDATE error_log SET seen = 1 WHERE seen = 0 AND id <= ?";
  await execSql({ turso, getConn, sql, params: [idNum] });
  return { ok: true };
}

// Bản sao các dòng chưa ghi xuống DB (để cứu lại khi máy chủ phải tắt đột ngột).
export function peekBufferedErrors(max = 300) {
  return buffer.slice(-max).map((r) => ({ ...r }));
}

// Nạp lại các dòng đã cứu được từ lần chạy trước.
export function restoreBufferedErrors(rows) {
  if (!Array.isArray(rows)) return 0;
  let added = 0;
  for (const r of rows.slice(0, 300)) {
    if (!r || typeof r !== "object" || !r.kind || !Number.isFinite(Number(r.ts))) continue;
    buffer.push({
      ts: Number(r.ts),
      last_ts: Number(r.last_ts) || Number(r.ts),
      kind: String(r.kind).slice(0, 40),
      player_id: String(r.player_id || "").slice(0, 40),
      server_id: Number(r.server_id) || 0,
      source: String(r.source || "").slice(0, 120),
      message: String(r.message || "").slice(0, 500),
      detail: typeof r.detail === "string" ? r.detail.slice(0, 2000) : "{}",
      count: Number(r.count) || 1,
      seen: 0,
    });
    added += 1;
  }
  return added;
}

// Thống kê bộ đệm và trạng thái flush
export function errorLogStats() {
  return {
    buffered: buffer.length,
    flushedRows: statFlushedRows,
    flushErrors: statFlushErrors,
  };
}
