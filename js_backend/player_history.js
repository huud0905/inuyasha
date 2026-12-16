// Nhật ký lịch sử vĩnh viễn theo người chơi: gom trong RAM rồi ghi theo lô xuống bảng player_history.
// Không bao giờ ném lỗi vào luồng gameplay/admin; chi phí thấp cho server 0.1 vCPU.

const MAX_BUFFERED = 20000;
const CHUNK_SIZE = 50;
const MAX_ROWS_PER_EVENT = 40;
const MAX_ARGS_LEN = 300;

const IMPORTANT_SRC_RE =
  /Rebirth|Refine|ChangeModel|StepUp|Compose|BuyGoods|ShopVip|DrawGiftBags|GiftCode|Exchange|Charge|TimedMoneyTree|Auction|^admin:|DrawGoldHero|DrawCreditReward/i;
const EXCLUDE_SRC_RE = /Battle\.|Nightmare\.|OnlineReward/i;
const RARE_TREASURE_RE = /Treasure:140[12](16|20)/;

const DDL_TABLE =
  "CREATE TABLE IF NOT EXISTS player_history (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id TEXT NOT NULL, ts_from INTEGER NOT NULL, ts_to INTEGER NOT NULL, events TEXT NOT NULL)";
const DDL_INDEX =
  "CREATE INDEX IF NOT EXISTS idx_player_history_pid ON player_history(player_id, id)";
const INSERT_SQL =
  "INSERT INTO player_history (player_id, ts_from, ts_to, events) VALUES (?, ?, ?, ?)";
const QUERY_SQL =
  "SELECT id, player_id, ts_from, ts_to, events FROM player_history WHERE player_id IN (?, '*') AND (? <= 0 OR id < ?) ORDER BY id DESC LIMIT ?";

let buffer = new Map(); // Map<playerId, event[]>
let totalBuffered = 0;
let flushingPromise = null;
let tursoDdlDone = false;

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function safeJsonTrunc(val, maxLen) {
  try {
    const s = JSON.stringify(val);
    if (!s) return "";
    return s.length > maxLen ? s.slice(0, maxLen) : s;
  } catch {
    return "";
  }
}

function classifySource(src) {
  if (/^rpc:Treasure/i.test(src)) return "bao_vat";
  if (/^rpc:Hero/i.test(src)) return "tuong";
  if (/^rpc:Equip/i.test(src)) return "trang_bi";
  if (/Charge|vietqr/i.test(src)) return "nap";
  if (/DrawGiftBags|GiftCode|Reward|^admin:/i.test(src)) return "qua";
  if (/Buy|Shop|Exchange|Auction|MoneyTree/i.test(src)) return "mua";
  return "khac";
}

// Giữ tổng số sự kiện trong bộ đệm <= MAX_BUFFERED, bỏ sự kiện cũ nhất khi vượt ngưỡng.
function trimBuffer() {
  if (totalBuffered <= MAX_BUFFERED) return;
  let excess = totalBuffered - MAX_BUFFERED;
  for (const [pid, list] of buffer) {
    if (list.length <= excess) {
      excess -= list.length;
      totalBuffered -= list.length;
      buffer.delete(pid);
    } else {
      list.splice(0, excess);
      totalBuffered -= excess;
      excess = 0;
    }
    if (excess <= 0) break;
  }
}

function pushToBuffer(pid, evt) {
  let list = buffer.get(pid);
  if (!list) {
    list = [];
    buffer.set(pid, list);
  }
  list.push(evt);
  totalBuffered += 1;
  if (totalBuffered > MAX_BUFFERED) trimBuffer();
}

// Trả lại các sự kiện chưa ghi vào đầu bộ đệm theo đúng thứ tự thời gian.
function restoreUnwritten(entries, startIdx) {
  const next = new Map();
  let count = 0;
  for (let i = startIdx; i < entries.length; i += 1) {
    const { pid, evts } = entries[i];
    if (!evts || evts.length === 0) continue;
    const prev = next.get(pid);
    if (prev) prev.push(...evts);
    else next.set(pid, evts.slice());
    count += evts.length;
  }
  for (const [pid, list] of buffer) {
    if (!list || list.length === 0) continue;
    const prev = next.get(pid);
    if (prev) prev.push(...list);
    else next.set(pid, list);
    count += list.length;
  }
  buffer = next;
  totalBuffered = count;
  if (totalBuffered > MAX_BUFFERED) trimBuffer();
}

// Lưu tham số RPC hiện tại trên kết nối.
export function setHistoryArgs(conn, data) {
  try {
    if (!conn) return;
    conn.__histArgs = data;
  } catch {
    // bỏ qua
  }
}

// Gắn thêm ghi chú chi tiết cho RPC hiện tại.
export function noteHistory(conn, obj) {
  try {
    if (!conn || !obj || typeof obj !== "object") return;
    conn.__histNote = conn.__histNote ? { ...conn.__histNote, ...obj } : { ...obj };
  } catch {
    // bỏ qua
  }
}

// Gom biến động từ sổ cái tài nguyên ở cuối RPC và giữ lại sự kiện quan trọng.
export function captureLedger(conn, src, buf) {
  try {
    let args = null;
    let note = null;
    if (conn) {
      args = conn.__histArgs;
      note = conn.__histNote;
      conn.__histArgs = null;
      conn.__histNote = null;
    }

    const srcStr = String(src || "");
    if (!srcStr || srcStr.startsWith("rpc:Player.")) return;
    if (!Array.isArray(buf) || buf.length === 0) return;

    const byPlayer = new Map();
    for (const b of buf) {
      if (!b || !b.p || !b.k) continue;
      const pid = String(b.p);
      const k = String(b.k);
      const d = Math.trunc(Number(b.d) || 0);
      if (d === 0) continue;
      let m = byPlayer.get(pid);
      if (!m) {
        m = new Map();
        byPlayer.set(pid, m);
      }
      const cur = m.get(k);
      if (cur) {
        cur.d += d;
        if (b.a != null) cur.a = b.a;
      } else {
        m.set(k, { d, a: b.a ?? null });
      }
    }
    if (byPlayer.size === 0) return;

    const isRpc = srcStr.startsWith("rpc:");
    const srcImportant = IMPORTANT_SRC_RE.test(srcStr) && !EXCLUDE_SRC_RE.test(srcStr);
    const shortSrc = isRpc ? srcStr.slice(4) : srcStr;
    const cat = classifySource(srcStr);
    const ts = nowSec();
    const hasNote = Boolean(note && typeof note === "object" && Object.keys(note).length > 0);
    let qStr;

    for (const [pid, m] of byPlayer) {
      const rows = [];
      let rowImportant = false;
      for (const [k, v] of m) {
        if (v.d === 0) continue;
        if (k === "diamond" && Math.abs(v.d) >= 1000) rowImportant = true;
        else if (v.d > 0 && RARE_TREASURE_RE.test(k)) rowImportant = true;
        if (rows.length < MAX_ROWS_PER_EVENT) rows.push([k, v.d, v.a]);
      }
      if (!srcImportant && !rowImportant) continue;

      if (qStr === undefined) {
        qStr = isRpc && args != null ? safeJsonTrunc(args, MAX_ARGS_LEN) : "";
      }

      const evt = { t: ts, c: cat, s: shortSrc, r: rows };
      if (qStr) evt.q = qStr;
      if (hasNote) evt.n = note;
      pushToBuffer(pid, evt);
    }
  } catch {
    // bỏ qua
  }
}

// Ghi trực tiếp một sự kiện lịch sử (playerId "*" cho sự kiện chung/không gắn 1 người chơi).
export function recordHistory(playerId, evt) {
  try {
    if (!evt || typeof evt !== "object") return;
    const pid = String(playerId || "*").trim() || "*";
    const rec = evt.t == null ? { t: nowSec(), ...evt } : { ...evt };
    pushToBuffer(pid, rec);
  } catch {
    // bỏ qua
  }
}

async function doFlushHistory({ turso, getConn } = {}) {
  if (buffer.size === 0) return { ok: true, rows: 0, events: 0 };

  const snap = buffer;
  buffer = new Map();
  totalBuffered = 0;

  const entries = [];
  let totalEvents = 0;
  const fallbackTs = nowSec();

  for (const [pid, evts] of snap) {
    if (!Array.isArray(evts) || evts.length === 0) continue;
    let tsFrom = Number.MAX_SAFE_INTEGER;
    let tsTo = 0;
    for (const e of evts) {
      const t = Number(e?.t) || fallbackTs;
      if (t < tsFrom) tsFrom = t;
      if (t > tsTo) tsTo = t;
    }
    if (tsFrom === Number.MAX_SAFE_INTEGER) tsFrom = fallbackTs;
    if (tsTo === 0) tsTo = tsFrom;
    totalEvents += evts.length;
    entries.push({
      pid,
      evts,
      stmt: {
        sql: INSERT_SQL,
        params: [pid, tsFrom, tsTo, JSON.stringify(evts)],
      },
    });
  }

  if (entries.length === 0) return { ok: true, rows: 0, events: 0 };

  let written = 0;
  try {
    if (turso) {
      if (!tursoDdlDone) {
        await turso.executeBatch(
          [
            { sql: DDL_TABLE, params: [] },
            { sql: DDL_INDEX, params: [] },
          ],
          { transactional: false }
        );
        tursoDdlDone = true;
      }
      for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
        const chunk = entries.slice(i, i + CHUNK_SIZE);
        await turso.executeBatch(chunk.map((e) => e.stmt));
        written = i + chunk.length;
      }
    } else {
      if (typeof getConn !== "function") {
        restoreUnwritten(entries, 0);
        return { ok: false, rows: 0, events: 0 };
      }
      let conn = null;
      try {
        conn = getConn();
        conn.execute(DDL_TABLE, [])?.fetchall?.();
        conn.execute(DDL_INDEX, [])?.fetchall?.();
        for (const e of entries) {
          conn.execute(e.stmt.sql, e.stmt.params)?.fetchall?.();
        }
        conn.commit?.();
        written = entries.length;
      } finally {
        try {
          conn?.close?.();
        } catch {
          // bỏ qua
        }
      }
    }
    return { ok: true, rows: written, events: totalEvents };
  } catch (err) {
    try {
      restoreUnwritten(entries, written);
    } catch {
      // bỏ qua
    }
    return { ok: false, rows: written, events: totalEvents, error: err?.message || String(err) };
  }
}

// Đẩy bộ đệm xuống DB theo chế độ single-flight.
export function flushHistory(opts = {}) {
  if (flushingPromise) return flushingPromise;
  flushingPromise = doFlushHistory(opts).finally(() => {
    flushingPromise = null;
  });
  return flushingPromise;
}

// Truy vấn lịch sử vĩnh viễn theo playerId (kèm sự kiện chung "*" và bộ đệm chưa ghi khi beforeId <= 0).
export async function queryHistory({ turso, getConn, playerId, beforeId = 0, limit = 100 } = {}) {
  try {
    const pid = String(playerId || "").trim();
    if (!pid) return { events: [], nextBeforeId: 0 };

    const bid = Math.max(0, Math.trunc(Number(beforeId) || 0));
    const lim = Math.min(300, Math.max(1, Math.trunc(Number(limit) || 100)));
    const params = [pid, bid, bid, lim];

    let rows = [];
    if (turso) {
      try {
        const res = await turso.executeBatch([{ sql: QUERY_SQL, params }], { transactional: false });
        rows = Array.isArray(res) && res[0] && Array.isArray(res[0].rows) ? res[0].rows : [];
      } catch {
        rows = [];
      }
    } else if (typeof getConn === "function") {
      let conn = null;
      try {
        conn = getConn();
        rows = conn.execute(QUERY_SQL, params)?.fetchall?.() || [];
      } catch {
        rows = [];
      } finally {
        try {
          conn?.close?.();
        } catch {
          // bỏ qua
        }
      }
    }

    const events = [];
    let minId = 0;
    for (const row of rows) {
      if (!row) continue;
      const id = Number(row.id ?? row[0] ?? 0);
      const rowPid = String(row.player_id ?? row[1] ?? "");
      const rawEvents = row.events ?? row[4];
      if (id > 0 && (minId === 0 || id < minId)) minId = id;
      let parsed = [];
      try {
        parsed = typeof rawEvents === "string" ? JSON.parse(rawEvents) : Array.isArray(rawEvents) ? rawEvents : [];
      } catch {
        parsed = [];
      }
      if (Array.isArray(parsed)) {
        for (const ev of parsed) {
          if (ev && typeof ev === "object") events.push({ ...ev, p: rowPid });
        }
      }
    }

    if (bid <= 0) {
      const keys = pid === "*" ? ["*"] : [pid, "*"];
      for (const k of keys) {
        const pending = buffer.get(k);
        if (!pending || pending.length === 0) continue;
        for (const ev of pending) {
          if (ev && typeof ev === "object") events.push({ ...ev, p: k });
        }
      }
    }

    events.sort((a, b) => (Number(b.t) || 0) - (Number(a.t) || 0));
    const nextBeforeId = rows.length === lim ? minId : 0;
    return { events, nextBeforeId };
  } catch {
    return { events: [], nextBeforeId: 0 };
  }
}
