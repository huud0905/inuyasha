// Quản lý nhật ký truy cập (login, phiên làm việc, IP, thiết bị).
// Lưu bộ đệm trên RAM và định kỳ đẩy theo lô xuống Turso hoặc SQLite cục bộ.
// Không bao giờ ném lỗi ra ngoài làm ảnh hưởng luồng gameplay.

import { recordHistory } from "./player_history.js";

const MAX_BUFFERED = 300000;
const CHUNK_SIZE = 100;
const IDLE_SEC = 900; // 15 phút không thao tác coi như hết phiên

const DDL_TABLE =
  "CREATE TABLE IF NOT EXISTS access_log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, account_id TEXT NOT NULL DEFAULT '', player_id TEXT NOT NULL DEFAULT '', server_id INTEGER NOT NULL DEFAULT 0, ip TEXT NOT NULL DEFAULT '', device TEXT NOT NULL DEFAULT '', ua TEXT NOT NULL DEFAULT '', ok INTEGER NOT NULL DEFAULT 1, detail TEXT NOT NULL DEFAULT '')";

const DDL_INDEXES = [
  "CREATE INDEX IF NOT EXISTS idx_access_log_player ON access_log(player_id, id)",
  "CREATE INDEX IF NOT EXISTS idx_access_log_account ON access_log(account_id, id)",
  "CREATE INDEX IF NOT EXISTS idx_access_log_ip ON access_log(ip, id)",
  "CREATE INDEX IF NOT EXISTS idx_access_log_device ON access_log(device, id)",
  "CREATE INDEX IF NOT EXISTS idx_access_log_ts ON access_log(ts)",
];

const INSERT_SQL =
  "INSERT INTO access_log (ts, kind, account_id, player_id, server_id, ip, device, ua, ok, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

const SENSITIVE_KEY_RE = /pwd|pass|otp|code|token|secret|key|sign|session/i;
const IGNORED_IPS = new Set(["", "127.0.0.1", "::1", "::ffff:127.0.0.1"]);

let buffer = []; // Danh sách các dòng chờ ghi xuống DB
let flushingPromise = null;
let tursoDdlDone = false;
const sessions = new Map(); // Map<playerId, {start, last, ip, device, ua, via, accountId, serverId, rpcs}>

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

// Chuẩn hóa mã nhận dạng thiết bị, chỉ giữ ký tự an toàn
export function sanitizeDeviceId(v) {
  return String(v ?? "")
    .replace(/[^A-Za-z0-9_.:-]/g, "")
    .slice(0, 80);
}

// Rút gọn User-Agent thành chuỗi thân thiện, dễ đọc
function shortUa(uaStr) {
  if (!uaStr) return "";
  const ua = String(uaStr);
  // Bản cài (exe/apk) dùng chung một user agent giả Windows nên không suy ra được hệ máy từ đây.
  if (/\bInuYasha\/\d/i.test(ua) && !/Electron\//i.test(ua)) return "Game cài máy (exe/apk)";
  let browser = "";
  let os = "";

  if (/Edg(?:e|A|iOS)?\/(\d+)/i.test(ua)) {
    browser = "Edge " + RegExp.$1;
  } else if (/Electron\/(\d+)/i.test(ua)) {
    browser = "Electron " + RegExp.$1;
  } else if (/(?:Chrome|CriOS)\/(\d+)/i.test(ua)) {
    browser = "Chrome " + RegExp.$1;
  } else if (/(?:Firefox|FxiOS)\/(\d+)/i.test(ua)) {
    browser = "Firefox " + RegExp.$1;
  } else if (/Version\/(\d+).*Safari/i.test(ua)) {
    browser = "Safari " + RegExp.$1;
  } else if (/Safari/i.test(ua)) {
    browser = "Safari";
  } else if (/Opera|OPR\/(\d+)/i.test(ua)) {
    browser = "Opera " + (RegExp.$1 || "");
  }

  if (/Windows NT/i.test(ua)) {
    os = "Windows";
  } else if (/Android (\d+)/i.test(ua)) {
    os = "Android " + RegExp.$1;
  } else if (/Android/i.test(ua)) {
    os = "Android";
  } else if (/(?:iPhone|iPad|iPod).*?OS (\d+)/i.test(ua)) {
    os = "iOS " + RegExp.$1;
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    os = "iOS";
  } else if (/Mac OS X (\d+[._]\d+)/i.test(ua)) {
    os = "macOS";
  } else if (/Linux/i.test(ua)) {
    os = "Linux";
  }

  if (browser && os) return `${browser} / ${os}`;
  if (browser) return browser;
  if (os) return os;
  return ua.slice(0, 60);
}

// Lọc bỏ key nhạy cảm và giá trị undefined trong object detail
function cleanDetailObj(detail) {
  if (!detail || typeof detail !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(detail)) {
    if (v !== undefined && !SENSITIVE_KEY_RE.test(k)) {
      out[k] = v;
    }
  }
  return out;
}

// Ghi nhận một sự kiện truy cập vào bộ đệm và đồng bộ sang player_history
export function recordAccess(evt) {
  try {
    if (!evt || typeof evt !== "object") return;
    const ts = Number(evt.ts) || nowSec();
    const kind = String(evt.kind || "").slice(0, 40);
    const accountId = String(evt.accountId ?? "").trim().slice(0, 40);
    const playerId = String(evt.playerId ?? "").trim().slice(0, 40);
    const serverId = Math.trunc(Number(evt.serverId) || 0);
    const ip = String(evt.ip ?? "").trim().slice(0, 64);
    const device = sanitizeDeviceId(evt.device);
    const ua = String(evt.ua ?? "").slice(0, 300);
    const ok = evt.ok === undefined ? 1 : evt.ok ? 1 : 0;
    const detailClean = cleanDetailObj(evt.detail);

    let detailStr = "";
    try {
      detailStr = JSON.stringify(detailClean);
      if (detailStr.length > 2000) detailStr = detailStr.slice(0, 2000);
    } catch {
      detailStr = "{}";
    }

    const row = {
      ts,
      kind,
      account_id: accountId,
      player_id: playerId,
      server_id: serverId,
      ip,
      device,
      ua,
      ok,
      detail: detailStr,
    };

    buffer.push(row);
    if (buffer.length > MAX_BUFFERED) {
      buffer.splice(0, buffer.length - MAX_BUFFERED);
    }

    if (playerId) {
      const histNote = {
        ip,
        thiet_bi: device || undefined,
        trinh_duyet: shortUa(ua) || undefined,
        ...detailClean,
      };
      const histEvt = {
        t: ts,
        c: "dang_nhap",
        s: "access:" + kind,
        n: histNote,
        ...(ok ? {} : { x: -1 }),
      };
      try {
        recordHistory(playerId, histEvt);
      } catch {
        // bỏ qua
      }
    }
  } catch {
    // bỏ qua
  }
}

// Kết thúc một phiên làm việc và ghi nhận sự kiện kết thúc
function endSession(pid, s, reason) {
  try {
    sessions.delete(pid);
    const now = s.last;
    const start = s.start || now;
    const durationMin = Math.round((now - start) / 60);
    recordAccess({
      kind: "session_end",
      ts: now,
      playerId: pid,
      accountId: s.accountId,
      serverId: s.serverId,
      ip: s.ip,
      device: s.device,
      ua: s.ua,
      ok: 1,
      detail: {
        ly_do: reason,
        bat_dau: start,
        ket_thuc: now,
        thoi_luong_phut: durationMin,
        so_thao_tac: s.rpcs || 0,
      },
    });
  } catch {
    // bỏ qua
  }
}

// Cập nhật trạng thái phiên khi người chơi có tương tác
export function touchPlayer({
  playerId,
  accountId,
  serverId,
  ip,
  device,
  ua,
  via,
  rpc,
  isLogin,
  ok,
} = {}) {
  try {
    const pid = String(playerId || "").trim();
    if (!pid) return;

    const now = nowSec();
    let s = sessions.get(pid);

    const cleanIp = String(ip || "").trim().slice(0, 64);
    const cleanDev = sanitizeDeviceId(device);
    const cleanUa = String(ua || "").slice(0, 300);
    const cleanAcc = String(accountId || "").trim().slice(0, 40);
    const cleanSrv = Math.trunc(Number(serverId) || 0);
    const cleanVia = String(via || "");

    if (isLogin && ok) {
      if (s) {
        endSession(pid, s, "Đăng nhập lại");
      }
      s = {
        start: now,
        last: now,
        ip: cleanIp,
        device: cleanDev,
        ua: cleanUa,
        via: cleanVia,
        accountId: cleanAcc,
        serverId: cleanSrv,
        rpcs: 0,
      };
      sessions.set(pid, s);
      recordAccess({
        kind: "game_login",
        ts: now,
        playerId: pid,
        accountId: cleanAcc,
        serverId: cleanSrv,
        ip: cleanIp,
        device: cleanDev,
        ua: cleanUa,
        ok: 1,
        detail: { qua: via },
      });
    } else if (!s || now - s.last > IDLE_SEC) {
      if (s) {
        endSession(pid, s, "Không hoạt động 15 phút");
      }
      s = {
        start: now,
        last: now,
        ip: cleanIp,
        device: cleanDev,
        ua: cleanUa,
        via: cleanVia,
        accountId: cleanAcc,
        serverId: cleanSrv,
        rpcs: 0,
      };
      sessions.set(pid, s);
      recordAccess({
        kind: "session_start",
        ts: now,
        playerId: pid,
        accountId: cleanAcc,
        serverId: cleanSrv,
        ip: cleanIp,
        device: cleanDev,
        ua: cleanUa,
        ok: 1,
        detail: { qua: via, thao_tac_dau: rpc },
      });
    } else {
      if (cleanIp && s.ip && cleanIp !== s.ip) {
        recordAccess({
          kind: "ip_change",
          ts: now,
          playerId: pid,
          accountId: s.accountId,
          serverId: s.serverId,
          ip: cleanIp,
          device: s.device,
          ua: s.ua,
          ok: 1,
          detail: { tu: s.ip, sang: cleanIp, qua: via },
        });
        s.ip = cleanIp;
      }
      if (cleanDev && s.device && cleanDev !== s.device) {
        recordAccess({
          kind: "device_change",
          ts: now,
          playerId: pid,
          accountId: s.accountId,
          serverId: s.serverId,
          ip: s.ip,
          device: cleanDev,
          ua: s.ua,
          ok: 1,
          detail: { tu: s.device, sang: cleanDev },
        });
        s.device = cleanDev;
      }

      if (!s.ip && cleanIp) s.ip = cleanIp;
      if (!s.device && cleanDev) s.device = cleanDev;
      if (!s.ua && cleanUa) s.ua = cleanUa;
      if (!s.accountId && cleanAcc) s.accountId = cleanAcc;
      if (!s.serverId && cleanSrv) s.serverId = cleanSrv;
    }

    s.last = now;
    s.rpcs = (s.rpcs || 0) + 1;
  } catch {
    // bỏ qua
  }
}

// Quét dọn các phiên hết hạn do không hoạt động quá 15 phút
export function sweepSessions(now = nowSec()) {
  try {
    let count = 0;
    const cur = Number(now) || nowSec();
    for (const [pid, s] of sessions.entries()) {
      if (cur - s.last > IDLE_SEC) {
        endSession(pid, s, "Không hoạt động 15 phút");
        count += 1;
      }
    }
    return count;
  } catch {
    return 0;
  }
}

// Đóng toàn bộ các phiên hiện tại (khi server tắt hoặc khởi động lại)
export function endAllSessions(reason = "Máy chủ khởi động lại") {
  try {
    let count = 0;
    for (const [pid, s] of sessions.entries()) {
      endSession(pid, s, reason);
      count += 1;
    }
    return count;
  } catch {
    return 0;
  }
}

// Helper thực thi câu truy vấn đọc dữ liệu từ Turso hoặc SQLite cục bộ
async function execQuery({ turso, getConn, sql, params = [] }) {
  if (turso) {
    try {
      const res = await turso.executeBatch([{ sql, params }], { transactional: false });
      return Array.isArray(res) && res[0] && Array.isArray(res[0].rows) ? res[0].rows : [];
    } catch {
      return [];
    }
  }
  if (typeof getConn === "function") {
    let conn = null;
    try {
      conn = getConn();
      return conn.execute(sql, params)?.fetchall?.() || [];
    } catch {
      return [];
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

// Đọc hàng truy vấn từ Turso hoặc SQLite cục bộ, ném lỗi nếu có
export async function readRows({ turso, getConn } = {}, sql, params = []) {
  if (turso) {
    const res = await turso.executeBatch([{ sql, params }], { transactional: false });
    return Array.isArray(res) && res[0] && Array.isArray(res[0].rows) ? res[0].rows : [];
  }
  if (typeof getConn !== "function") {
    throw new Error("no db");
  }
  let conn = null;
  try {
    conn = getConn();
    conn.execute(DDL_TABLE, [])?.fetchall?.();
    return conn.execute(sql, params).fetchall() || [];
  } finally {
    try {
      conn?.close?.();
    } catch {
      // bỏ qua
    }
  }
}

// Lấy vết trực tiếp (device và ip) của người chơi từ bộ đệm và session
export function liveTrace(playerId) {
  const devSet = new Set();
  const ipSet = new Set();
  const pid = String(playerId || "").trim();

  for (let i = 0; i < buffer.length; i++) {
    const r = buffer[i];
    if (r.player_id === pid) {
      if (r.device) devSet.add(r.device);
      if (!IGNORED_IPS.has(r.ip || "")) ipSet.add(r.ip);
    }
  }

  const sess = sessions.get(pid);
  if (sess?.device) devSet.add(sess.device);
  if (sess && !IGNORED_IPS.has(sess.ip || "")) ipSet.add(sess.ip);

  return {
    dev: Array.from(devSet),
    ip: Array.from(ipSet),
  };
}

// Lấy danh sách vết (device và ip) của người chơi kết hợp từ DB và dữ liệu trực tiếp
export async function playerTraces(src, playerId, sinceTs) {
  const pid = String(playerId || "").trim();
  const rows = await readRows(
    src,
    "SELECT device, ip, MAX(ts) AS m FROM access_log WHERE player_id = ? AND ts >= ? GROUP BY device, ip ORDER BY m DESC LIMIT 200",
    [pid, sinceTs]
  );

  const live = liveTrace(pid);
  const devSet = new Set(live.dev);
  const ipSet = new Set(live.ip);

  for (let i = 0; i < rows.length; i++) {
    if (rows[i].device) devSet.add(rows[i].device);
    if (!IGNORED_IPS.has(rows[i].ip || "")) ipSet.add(rows[i].ip);
  }

  const allDev = Array.from(devSet);
  const allIp = Array.from(ipSet);

  return {
    dev: allDev.slice(0, 20),
    ip: allIp.slice(0, 20),
  };
}

// Đẩy dữ liệu bộ đệm access_log xuống DB
async function doFlushAccessLog({ turso, getConn } = {}) {
  if (buffer.length === 0) return { ok: true, rows: 0 };

  const snap = buffer;
  buffer = [];
  let written = 0;

  try {
    if (turso) {
      if (!tursoDdlDone) {
        await turso.executeBatch(
          [
            { sql: DDL_TABLE, params: [] },
            ...DDL_INDEXES.map((sql) => ({ sql, params: [] })),
          ],
          { transactional: false }
        );
        tursoDdlDone = true;
      }
      for (let i = 0; i < snap.length; i += CHUNK_SIZE) {
        const chunk = snap.slice(i, i + CHUNK_SIZE);
        await turso.executeBatch(
          chunk.map((r) => ({
            sql: INSERT_SQL,
            params: [
              r.ts,
              r.kind,
              r.account_id,
              r.player_id,
              r.server_id,
              r.ip,
              r.device,
              r.ua,
              r.ok,
              r.detail,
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
        conn.execute(DDL_TABLE, [])?.fetchall?.();
        for (const idxSql of DDL_INDEXES) conn.execute(idxSql, [])?.fetchall?.();
        for (let i = 0; i < snap.length; i += 1) {
          const r = snap[i];
          conn
            .execute(INSERT_SQL, [
              r.ts,
              r.kind,
              r.account_id,
              r.player_id,
              r.server_id,
              r.ip,
              r.device,
              r.ua,
              r.ok,
              r.detail,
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
    return { ok: true, rows: written };
  } catch (err) {
    try {
      buffer = snap.slice(written).concat(buffer);
      if (buffer.length > MAX_BUFFERED) buffer = buffer.slice(buffer.length - MAX_BUFFERED);
    } catch {
      // bỏ qua
    }
    return { ok: false, rows: written, error: err?.message || String(err) };
  }
}

// Đẩy bộ đệm xuống DB theo cơ chế single-flight
export function flushAccessLog(opts = {}) {
  if (flushingPromise) return flushingPromise;
  flushingPromise = doFlushAccessLog(opts).finally(() => {
    flushingPromise = null;
  });
  return flushingPromise;
}

// Truy vấn lịch sử truy cập kết hợp bộ đệm chưa ghi
export async function queryAccessLog({
  turso,
  getConn,
  playerId,
  accountId,
  ip,
  device,
  beforeId = 0,
  limit = 200,
} = {}) {
  try {
    const pid = String(playerId || "").trim();
    const accId = String(accountId || "").trim();
    const ipFilter = String(ip || "").trim();
    const devFilter = sanitizeDeviceId(device);
    const bid = Math.max(0, Math.trunc(Number(beforeId) || 0));
    const lim = Math.min(500, Math.max(1, Math.trunc(Number(limit) || 200)));

    if (!pid && !accId && !ipFilter && !devFilter) {
      return { rows: [], nextBeforeId: 0 };
    }

    const whereClauses = [];
    const params = [];

    if (pid && accId) {
      whereClauses.push("(player_id = ? OR account_id = ?)");
      params.push(pid, accId);
    } else if (pid) {
      whereClauses.push("player_id = ?");
      params.push(pid);
    } else if (accId) {
      whereClauses.push("account_id = ?");
      params.push(accId);
    }

    if (ipFilter) {
      whereClauses.push("ip = ?");
      params.push(ipFilter);
    }
    if (devFilter) {
      whereClauses.push("device = ?");
      params.push(devFilter);
    }

    whereClauses.push("(? <= 0 OR id < ?)");
    params.push(bid, bid);

    params.push(lim);

    const sql = `SELECT id, ts, kind, account_id, player_id, server_id, ip, device, ua, ok, detail FROM access_log WHERE ${whereClauses.join(" AND ")} ORDER BY id DESC LIMIT ?`;
    const rows = await execQuery({ turso, getConn, sql, params });

    const dbRows = [];
    let smallestId = 0;
    for (const r of rows) {
      if (!r) continue;
      const id = Number(r.id ?? r[0] ?? 0);
      const ts = Number(r.ts ?? r[1] ?? 0);
      const kind = String(r.kind ?? r[2] ?? "");
      const rowAcc = String(r.account_id ?? r[3] ?? "");
      const rowPid = String(r.player_id ?? r[4] ?? "");
      const server_id = Number(r.server_id ?? r[5] ?? 0);
      const ipVal = String(r.ip ?? r[6] ?? "");
      const devVal = String(r.device ?? r[7] ?? "");
      const uaVal = String(r.ua ?? r[8] ?? "");
      const okVal = Number(r.ok ?? r[9] ?? 1);
      const rawDetail = r.detail ?? r[10] ?? "";

      let parsedDetail = {};
      try {
        parsedDetail =
          typeof rawDetail === "string"
            ? JSON.parse(rawDetail)
            : rawDetail && typeof rawDetail === "object"
              ? rawDetail
              : {};
      } catch {
        parsedDetail = {};
      }

      if (id > 0 && (smallestId === 0 || id < smallestId)) {
        smallestId = id;
      }

      dbRows.push({
        id,
        ts,
        kind,
        account_id: rowAcc,
        player_id: rowPid,
        server_id,
        ip: ipVal,
        device: devVal,
        ua: uaVal,
        ok: okVal,
        detail: parsedDetail,
      });
    }

    const pendingRows = [];
    if (bid <= 0) {
      for (let i = buffer.length - 1; i >= 0; i -= 1) {
        const b = buffer[i];
        if (pid && accId) {
          if (b.player_id !== pid && b.account_id !== accId) continue;
        } else if (pid) {
          if (b.player_id !== pid) continue;
        } else if (accId) {
          if (b.account_id !== accId) continue;
        }

        if (ipFilter && b.ip !== ipFilter) continue;
        if (devFilter && b.device !== devFilter) continue;

        let detailObj = {};
        try {
          detailObj = typeof b.detail === "string" ? JSON.parse(b.detail) : b.detail || {};
        } catch {
          detailObj = {};
        }

        pendingRows.push({
          id: 0,
          pending: true,
          ts: b.ts,
          kind: b.kind,
          account_id: b.account_id,
          player_id: b.player_id,
          server_id: b.server_id,
          ip: b.ip,
          device: b.device,
          ua: b.ua,
          ok: b.ok,
          detail: detailObj,
        });
      }
    }

    const nextBeforeId = dbRows.length === lim ? smallestId : 0;
    return { rows: [...pendingRows, ...dbRows], nextBeforeId };
  } catch {
    return { rows: [], nextBeforeId: 0 };
  }
}

// Truy tìm các tài khoản liên kết qua chung IP hoặc chung thiết bị
export async function findLinkedAccounts({
  turso,
  getConn,
  playerId,
  accountId,
  days = 120,
} = {}) {
  try {
    const pid = String(playerId || "").trim();
    const accId = String(accountId || "").trim();
    const now = nowSec();
    const since = now - Math.max(1, Math.trunc(Number(days) || 120)) * 86400;

    const step1Sql =
      "SELECT ip, device, COUNT(*) AS n, MIN(ts) AS first, MAX(ts) AS last FROM access_log WHERE (player_id = ? OR account_id = ?) AND ts >= ? GROUP BY ip, device";
    const step1Rows = await execQuery({
      turso,
      getConn,
      sql: step1Sql,
      params: [pid, accId, since],
    });

    const ipMap = new Map();
    const devMap = new Map();

    function mergeStat(map, key, count, first, last) {
      if (!key) return;
      const cur = map.get(key);
      if (!cur) {
        map.set(key, { n: count, first, last });
      } else {
        cur.n += count;
        if (first < cur.first) cur.first = first;
        if (last > cur.last) cur.last = last;
      }
    }

    for (const r of step1Rows) {
      if (!r) continue;
      const rowIp = String(r.ip ?? r[0] ?? "").trim();
      const rowDev = sanitizeDeviceId(r.device ?? r[1] ?? "");
      const count = Number(r.n ?? r[2] ?? 0);
      const first = Number(r.first ?? r[3] ?? 0);
      const last = Number(r.last ?? r[4] ?? 0);

      if (rowIp && !IGNORED_IPS.has(rowIp)) {
        mergeStat(ipMap, rowIp, count, first, last);
      }
      if (rowDev) {
        mergeStat(devMap, rowDev, count, first, last);
      }
    }

    for (const b of buffer) {
      if (b.ts >= since) {
        const matchesPid = pid && b.player_id === pid;
        const matchesAcc = accId && b.account_id === accId;
        if (matchesPid || matchesAcc) {
          const rowIp = String(b.ip || "").trim();
          const rowDev = sanitizeDeviceId(b.device);
          if (rowIp && !IGNORED_IPS.has(rowIp)) {
            mergeStat(ipMap, rowIp, 1, b.ts, b.ts);
          }
          if (rowDev) {
            mergeStat(devMap, rowDev, 1, b.ts, b.ts);
          }
        }
      }
    }

    const ips = [...ipMap.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 60)
      .map(([k, v]) => ({ ip: k, ...v }));

    const devices = [...devMap.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 60)
      .map(([k, v]) => ({ device: k, ...v }));

    const targetIpList = ips.map((x) => x.ip);
    const targetDevList = devices.map((x) => x.device);
    const targetIpSet = new Set(targetIpList);
    const targetDevSet = new Set(targetDevList);

    const mapSharedIp = new Map();
    const mapSharedDev = new Map();

    function mergeShared(map, groupKey, item) {
      const cur = map.get(groupKey);
      if (!cur) {
        map.set(groupKey, { ...item });
      } else {
        cur.n += item.n;
        if (item.first < cur.first) cur.first = item.first;
        if (item.last > cur.last) cur.last = item.last;
      }
    }

    if (targetIpList.length > 0) {
      const placeholders = targetIpList.map(() => "?").join(",");
      const step2IpSql = `SELECT ip, account_id, player_id, COUNT(*) AS n, MIN(ts) AS first, MAX(ts) AS last FROM access_log WHERE ip IN (${placeholders}) AND ts >= ? GROUP BY ip, account_id, player_id ORDER BY last DESC LIMIT 800`;
      const rows = await execQuery({
        turso,
        getConn,
        sql: step2IpSql,
        params: [...targetIpList, since],
      });

      for (const r of rows) {
        if (!r) continue;
        const rowIp = String(r.ip ?? r[0] ?? "");
        const rowAcc = String(r.account_id ?? r[1] ?? "");
        const rowPid = String(r.player_id ?? r[2] ?? "");
        const count = Number(r.n ?? r[3] ?? 0);
        const first = Number(r.first ?? r[4] ?? 0);
        const last = Number(r.last ?? r[5] ?? 0);

        if (pid && rowPid === pid) continue;
        if (accId && rowAcc === accId) continue;
        if (!rowPid && !rowAcc) continue;

        mergeShared(mapSharedIp, `${rowIp}|${rowAcc}|${rowPid}`, {
          ip: rowIp,
          account_id: rowAcc,
          player_id: rowPid,
          n: count,
          first,
          last,
        });
      }
    }

    if (targetDevList.length > 0) {
      const placeholders = targetDevList.map(() => "?").join(",");
      const step2DevSql = `SELECT device, account_id, player_id, COUNT(*) AS n, MIN(ts) AS first, MAX(ts) AS last FROM access_log WHERE device IN (${placeholders}) AND ts >= ? GROUP BY device, account_id, player_id ORDER BY last DESC LIMIT 800`;
      const rows = await execQuery({
        turso,
        getConn,
        sql: step2DevSql,
        params: [...targetDevList, since],
      });

      for (const r of rows) {
        if (!r) continue;
        const rowDev = String(r.device ?? r[0] ?? "");
        const rowAcc = String(r.account_id ?? r[1] ?? "");
        const rowPid = String(r.player_id ?? r[2] ?? "");
        const count = Number(r.n ?? r[3] ?? 0);
        const first = Number(r.first ?? r[4] ?? 0);
        const last = Number(r.last ?? r[5] ?? 0);

        if (pid && rowPid === pid) continue;
        if (accId && rowAcc === accId) continue;
        if (!rowPid && !rowAcc) continue;

        mergeShared(mapSharedDev, `${rowDev}|${rowAcc}|${rowPid}`, {
          device: rowDev,
          account_id: rowAcc,
          player_id: rowPid,
          n: count,
          first,
          last,
        });
      }
    }

    for (const b of buffer) {
      if (b.ts >= since) {
        if (pid && b.player_id === pid) continue;
        if (accId && b.account_id === accId) continue;
        if (!b.player_id && !b.account_id) continue;

        if (targetIpSet.has(b.ip)) {
          mergeShared(mapSharedIp, `${b.ip}|${b.account_id}|${b.player_id}`, {
            ip: b.ip,
            account_id: b.account_id,
            player_id: b.player_id,
            n: 1,
            first: b.ts,
            last: b.ts,
          });
        }
        if (targetDevSet.has(b.device)) {
          mergeShared(mapSharedDev, `${b.device}|${b.account_id}|${b.player_id}`, {
            device: b.device,
            account_id: b.account_id,
            player_id: b.player_id,
            n: 1,
            first: b.ts,
            last: b.ts,
          });
        }
      }
    }

    const sharedByIp = [...mapSharedIp.values()].sort((a, b) => b.last - a.last);
    const sharedByDevice = [...mapSharedDev.values()].sort((a, b) => b.last - a.last);

    return { ips, devices, sharedByIp, sharedByDevice };
  } catch {
    return { ips: [], devices: [], sharedByIp: [], sharedByDevice: [] };
  }
}

// Thống kê nhanh số bản ghi đang chờ ghi và số phiên đang kích hoạt
export function accessLogStats() {
  return {
    buffered: buffer.length,
    sessions: sessions.size,
  };
}
