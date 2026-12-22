/**
 * Clean Sequential Numeric ID Generator & Safe Non-Destructive ID Migration.
 *
 * ID Conventions (pure digits, zero confusing hex/letters, zero cross-table collisions):
 *   - Real accounts (`accounts.account_id`):       "00000001", "00000002", ...
 *   - Real players  (`players.player_id`):         "00000001", "00000002", ...
 *   - Bot accounts & players:                      "90000001" .. "90009999"
 *   - Heroes        (`player_heroes.id`):          "10000001", "10000002", ...
 *   - Equips        (`player_equips.id`):          "20000001", "20000002", ...
 *   - Treasures     (`player_treasures.id`):       "30000001", "30000002", ...
 *   - Goods         (`player_goods.id`):           "40000001", "40000002", ...
 *   - Gems          (JSON `gems.GemInfo[].Id`):    "50000001", ...
 *   - Pets          (JSON `pet.Pets[].Id`):        "60000001", ...
 *   - Zhenjue       (JSON `v600_zhenjue`):         "70000001", ...
 *   - Warfarespirit (JSON `warfarespirit`):        "80000001", ...
 *   - Misc entities (Chip/Fashion/Mail/Guild):     "85000001", ...
 *   - Sessions      (`sessions.session_id`):       16-digit pure-numeric cryptographic token
 */

import * as mp from "./multiplayer_store.js";

const SEQ_SPECS = Object.freeze({
  account:  { table: "accounts",         col: "account_id", base: 0,          pad: 8, maxReal: 89_999_999 },
  player:   { table: "players",          col: "player_id",  base: 0,          pad: 8, maxReal: 89_999_999 },
  hero:     { table: "player_heroes",    col: "id",         base: 10_000_000, pad: 8, maxReal: 18_999_999 },
  equip:    { table: "player_equips",    col: "id",         base: 20_000_000, pad: 8, maxReal: 28_999_999 },
  treasure: { table: "player_treasures", col: "id",         base: 30_000_000, pad: 8, maxReal: 38_999_999 },
  goods:    { table: "player_goods",     col: "id",         base: 40_000_000, pad: 8, maxReal: 48_999_999 },
});

// JSON entity namespaces share an in-process monotonic counter seeded smoothly
const JSON_ENTITY_BASE = Object.freeze({
  gem:      50_000_000,
  pet:      60_000_000,
  zhenjue:  70_000_000,
  warfare:  80_000_000,
  misc:     85_000_000,
});

const _dbCounters = new WeakMap();
const _warnedCounterKeys = new WeakSet();
let _fallbackJsonCounter = 0;

function _getCounterKey(conn) {
  if (!conn || (typeof conn !== "object" && typeof conn !== "function")) return null;
  const seen = new Set();
  while (true) {
    seen.add(conn);
    const next = conn._sharedConn || conn._backing || conn._conn;
    if (!next || (typeof next !== "object" && typeof next !== "function")) {
      if (conn._db && typeof conn._db === "object") return conn._db;
      if (typeof conn._runQuery === "function") return conn;
      break;
    }
    if (seen.has(next)) break;
    conn = next;
  }
  if (!_warnedCounterKeys.has(conn)) {
    _warnedCounterKeys.add(conn);
    console.warn("[SeqId] Connection has no stable counter key. Using the connection object.");
  }
  return conn;
}

function _getCounterMap(conn) {
  const key = _getCounterKey(conn);
  if (!key) return null;
  let m = _dbCounters.get(key);
  if (!m) {
    m = new Map();
    _dbCounters.set(key, m);
  }
  return m;
}

export function resetSeqCountersForConn(conn) {
  _dbCounters.delete(_getCounterKey(conn));
}

export function raiseSeqFloor(conn, kind, value) {
  const spec = SEQ_SPECS[kind];
  const floor = Number(value);
  if (!spec || !Number.isSafeInteger(floor) || floor <= spec.base || floor > spec.maxReal) return;
  const map = _getCounterMap(conn);
  if (!map) return;
  const floorKey = map.has(kind) ? kind : `floor:${kind}`;
  if (floor > (map.get(floorKey) ?? spec.base)) map.set(floorKey, floor);
}

export function isCleanNumericId(val) {
  return typeof val === "string" && /^\d{6,20}$/.test(val);
}

export function formatSeqId(num, pad = 8) {
  const n = Math.max(1, Math.trunc(Number(num) || 1));
  return String(n).padStart(pad, "0");
}

export function formatServerPlayerId(serverId, seqNum) {
  const srv = Math.max(1, Math.min(999, Math.trunc(Number(serverId) || 1)));
  const n = Math.max(1, Math.trunc(Number(seqNum) || 1));
  return `${String(srv).padStart(3, "0")}${String(n).padStart(12, "0")}`;
}

export function isServer15PlayerId(val, serverId = null) {
  if (typeof val !== "string" || !/^\d{15}$/.test(val)) return false;
  if (serverId !== null && serverId !== undefined) {
    const srv = Math.max(1, Math.min(999, Math.trunc(Number(serverId) || 1)));
    return val.startsWith(String(srv).padStart(3, "0"));
  }
  return true;
}

export function nextPlayerId(conn, serverId = 1) {
  const srv = Math.max(1, Math.min(999, Math.trunc(Number(serverId) || 1)));
  const prefix = String(srv).padStart(3, "0");
  const counterKey = `player:${prefix}`;
  const hwmKey = `player_${prefix}`;

  if (!conn || typeof conn.execute !== "function") {
    return `${prefix}${nextNumericEntityId("1").slice(0, 12).padStart(12, "0")}`;
  }

  const map = _getCounterMap(conn);
  let cur = map ? map.get(counterKey) : undefined;
  if (cur === undefined) {
    let dbMax = 0;
    try {
      const row = conn
        .execute(
          `SELECT COALESCE(MAX(CAST(SUBSTR(player_id, 4, 12) AS INTEGER)), 0) AS mx
           FROM players
           WHERE LENGTH(player_id) = 15 AND SUBSTR(player_id, 1, 3) = ? AND player_id GLOB '[0-9]*'`,
          [prefix]
        )
        .fetchone();
      const rawMx = Number(row?.mx ?? row?.[0] ?? 0);
      if (Number.isFinite(rawMx) && rawMx > 0) dbMax = Math.trunc(rawMx);
    } catch {
      dbMax = 0;
    }
    try {
      const hwm = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", () => null);
      const saved = Number(hwm?.[hwmKey] || 0);
      if (Number.isFinite(saved) && saved > dbMax) dbMax = Math.trunc(saved);
    } catch {
      // ignore
    }
    cur = dbMax;
  }

  cur += 1;
  if (cur > 999999999999) {
    throw new Error(`[SeqId] Player ID 15-digit overflow for server ${srv}`);
  }
  if (map) map.set(counterKey, cur);
  try {
    const hwm = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", () => ({}));
    if (cur > Number(hwm?.[hwmKey] || 0)) {
      hwm[hwmKey] = cur;
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", hwm);
    }
  } catch (err) {
    console.warn("[SeqId] Không lưu được mốc ID:", err);
    // ignore
  }
  return formatServerPlayerId(srv, cur);
}

/**
 * Generates a pure-digit cryptographically random token (no confusing letters)
 * for `sessions.session_id` so auth stays unguessable.
 */
export function nextNumericSecret(digits = 16) {
  const bytes = new Uint8Array(digits);
  globalThis.crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < digits; i += 1) {
    out += String(bytes[i] % 10);
  }
  // Never allow leading zero + all zeros or "0"
  if (out[0] === "0") out = "7" + out.slice(1);
  return out;
}

/**
 * Monotonic O(1) pure-digit ID for JSON objects created without `conn` (gems/pets/mail/etc.).
 * Encodes prefixDigit + low epoch-seconds + per-second seq so it's 100% digits, readable & collision-free.
 */
let _lastEffectiveSec = -1;
let _secSeq = 0;
const _BOOT_SHARD_DIGIT = String(Math.floor(Math.random() * 9) + 1);
export function nextNumericEntityId(prefixDigit = "8") {
  // 8-digit seconds mod 1e8 wraps every ~3.17 years (instead of 11.57 days),
  // plus random boot shard digit prevents cross-restart collisions inside the same second.
  const sec = Math.floor(Date.now() / 1000) % 100_000_000;
  // Epoch-seconds modulo wrap (every ~3.17y): restart the monotonic window instead of sticking at the old maximum.
  if (_lastEffectiveSec - sec > 50_000_000) {
    _lastEffectiveSec = -1;
  }
  let effectiveSec = Math.max(sec, _lastEffectiveSec);
  if (sec > _lastEffectiveSec) {
    _secSeq = 1;
  } else {
    _secSeq += 1;
    if (_secSeq >= 10000) {
      effectiveSec += 1;
      _secSeq = 1;
    }
  }
  _lastEffectiveSec = effectiveSec;
  effectiveSec %= 100_000_000;
  _fallbackJsonCounter = (_fallbackJsonCounter + 1) % 1000;
  const pfx = String(prefixDigit || "8").replace(/\D/g, "").slice(0, 2) || "8";
  return `${pfx}${_BOOT_SHARD_DIGIT}${String(effectiveSec).padStart(8, "0")}${String(_secSeq).padStart(4, "0")}`;
}

function _readSeqMax(conn, spec) {
  const row = conn
    .execute(
      `SELECT COALESCE(MAX(CAST(${spec.col} AS INTEGER)), ?) AS mx
       FROM "${spec.table}"
       WHERE ${spec.col} GLOB '[0-9]*'
         AND LENGTH(${spec.col}) BETWEEN 6 AND 12
         AND CAST(${spec.col} AS INTEGER) >= ?
         AND CAST(${spec.col} AS INTEGER) <= ?`,
      [spec.base, spec.base, spec.maxReal]
    )
    .fetchone();
  const parsed = Number(row?.mx ?? row?.[0] ?? spec.base);
  return Number.isSafeInteger(parsed) && parsed > spec.base ? parsed : spec.base;
}

function _nextEntitySeqId(conn, map, kind, spec) {
  // Read the reservation from SQLite so a rolled-back write cannot leave a stale cached ceiling.
  const hwm = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", () => ({}));
  const saved = Number(hwm[kind]);
  const reserved = Number.isSafeInteger(saved) && saved > spec.base && saved <= spec.maxReal
    ? saved
    : spec.base;
  const floorKey = `floor:${kind}`;
  let cur = (map.get(kind) ?? Math.max(_readSeqMax(conn, spec), reserved, map.get(floorKey) ?? spec.base)) + 1;
  const occupied = (value) => conn.execute(
    `SELECT 1 FROM "${spec.table}" WHERE ${spec.col} = ? LIMIT 1`,
    [formatSeqId(value, spec.pad)]
  ).fetchone();
  let probes = 0;
  while (cur <= spec.maxReal && probes < 64 && occupied(cur)) {
    cur += 1;
    probes += 1;
  }
  if (probes === 64 && cur <= spec.maxReal) {
    cur = Math.max(cur, _readSeqMax(conn, spec) + 1);
    if (cur <= spec.maxReal && occupied(cur)) {
      throw new Error(`[SeqId] Collision after reseeding ${kind} at ${cur}`);
    }
  }
  if (cur > spec.maxReal) throw new Error(`[SeqId] ID window exhausted for ${kind}`);
  if (cur > reserved) {
    hwm[kind] = Math.min(spec.maxReal, cur + 99);
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", hwm);
  }
  map.set(kind, cur);
  map.delete(floorKey);
  return formatSeqId(cur, spec.pad);
}

export function nextSeqId(conn, kind = "misc") {
  const spec = SEQ_SPECS[kind];
  if (!spec) {
    const jsonBase = JSON_ENTITY_BASE[kind];
    if (jsonBase !== undefined) {
      return nextNumericEntityId(String(Math.floor(jsonBase / 1_000_000)));
    }
    return nextNumericEntityId("8");
  }

  if (!conn || typeof conn.execute !== "function") {
    return nextNumericEntityId(spec.base > 0 ? String(Math.floor(spec.base / 10_000_000)) : "9");
  }

  const map = _getCounterMap(conn);
  if (spec.base > 0) return _nextEntitySeqId(conn, map, kind, spec);
  let cur = map ? map.get(kind) : undefined;
  if (cur === undefined) {
    const minVal = spec.base;
    const maxVal = spec.maxReal;
    let dbMax = minVal;
    try {
      dbMax = _readSeqMax(conn, spec);
      // Never let a newly created account_id collide with an orphan row in players
      if (kind === "account") {
        const pAccRow = conn
          .execute(
            `SELECT COALESCE(MAX(CAST(account_id AS INTEGER)), 0) AS mx
             FROM "players"
             WHERE account_id GLOB '[0-9]*'
               AND LENGTH(account_id) BETWEEN 6 AND 12
               AND CAST(account_id AS INTEGER) >= ?
               AND CAST(account_id AS INTEGER) <= ?`,
            [minVal, maxVal]
          )
          .fetchone();
        const pAccMax = Number(pAccRow?.mx ?? pAccRow?.[0] ?? 0);
        if (Number.isFinite(pAccMax) && pAccMax > dbMax) dbMax = Math.trunc(pAccMax);
      }
    } catch {
      dbMax = minVal;
    }
    // SECURITY: Never reuse deleted account_id / player_id values after admin delete or cleanupUnnamedAccounts.
    if (kind === "account" || kind === "player") {
      try {
        const hwm = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", () => ({}));
        const savedMax = Number(hwm?.[kind] || 0);
        if (Number.isFinite(savedMax) && savedMax > dbMax && savedMax <= maxVal) {
          dbMax = Math.trunc(savedMax);
        }
      } catch {
        // ignore
      }
    }
    cur = dbMax;
  }

  cur += 1;
  if (cur > spec.maxReal && spec.base === 0) {
    // Overflow past 89,999,999 skips bot band (90,000,000..99,999,999) into 100,000,000+
    if (cur < 100_000_000) cur = 100_000_000;
  }
  if (map) map.set(kind, cur);
  if (kind === "account" || kind === "player") {
    try {
      const hwm = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", () => ({}));
      if (cur > Number(hwm?.[kind] || 0)) {
        hwm[kind] = cur;
        mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", hwm);
      }
    } catch (err) {
      console.warn("[SeqId] Không lưu được mốc ID:", err);
    }
  }
  return formatSeqId(cur, spec.pad);
}

const _tursoAccountState = new WeakMap();

/**
 * Async version for direct Turso HTTP registration before RAM DB lookup.
 * Uses a per-client in-process mutex queue + cached high-water mark so
 * concurrent registrations never issue duplicate IDs or repeat MAX scans.
 */
export async function nextAccountIdTurso(turso, { forceScan = false } = {}) {
  if (!turso || typeof turso.executeBatch !== "function") {
    return nextNumericEntityId("9");
  }
  let state = _tursoAccountState.get(turso);
  if (!state) {
    state = {
      queue: Promise.resolve(),
      initialized: false,
      accountMax: 0,
      hwmObj: {},
    };
    _tursoAccountState.set(turso, state);
  }

  const run = state.queue.then(async () => {
    if (!state.initialized || forceScan) {
      // O(1) 1-row read from seq_high_water_mark; only fall back to MAX scan once if uninitialized
      const [hwmRes] = await turso.executeBatch([
        {
          sql: "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ? LIMIT 1",
          params: [mp.GLOBAL_SCOPE, "seq_high_water_mark"],
        },
      ]);
      let hwm = {};
      let mx = 0;
      try {
        const hwmRaw = hwmRes?.rows?.[0]?.data_json;
        const parsed = hwmRaw ? JSON.parse(hwmRaw) : {};
        hwm = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        const saved = Number(hwm?.account || 0);
        if (!forceScan && Number.isFinite(saved) && saved > 0 && (saved <= 89_999_999 || saved >= 100_000_000)) {
          mx = Math.trunc(saved);
        }
      } catch {
        hwm = {};
      }
      if (mx <= 0) {
        const [res, pAccRes] = await turso.executeBatch([
          {
            sql: `SELECT COALESCE(MAX(CAST(account_id AS INTEGER)), 0) AS mx
                  FROM accounts
                  WHERE account_id GLOB '[0-9]*'
                    AND LENGTH(account_id) BETWEEN 6 AND 12
                    AND CAST(account_id AS INTEGER) < 90000000`,
            params: [],
          },
          {
            sql: `SELECT COALESCE(MAX(CAST(account_id AS INTEGER)), 0) AS mx
                  FROM players
                  WHERE account_id GLOB '[0-9]*'
                    AND LENGTH(account_id) BETWEEN 6 AND 12
                    AND CAST(account_id AS INTEGER) < 90000000`,
            params: [],
          },
        ]);
        mx = Math.max(Number(res?.rows?.[0]?.mx ?? 0), Number(pAccRes?.rows?.[0]?.mx ?? 0));
        if (!Number.isFinite(mx) || mx < 0) mx = 0;
        mx = Math.trunc(mx);
      }
      state.accountMax = mx;
      state.hwmObj = hwm;
      state.initialized = true;
    }

    let nextVal = state.accountMax + 1;
    if (nextVal > 89_999_999 && nextVal < 100_000_000) {
      nextVal = 100_000_000;
    }
    state.accountMax = nextVal;
    const nextHwm = {
      ...(state.hwmObj || {}),
      account: Math.max(Number(state.hwmObj?.account || 0), nextVal),
    };
    state.hwmObj = nextHwm;
    try {
      await turso.executeBatch([
        {
          sql: `INSERT INTO player_feature_state (player_id, feature, data_json)
                VALUES (?, ?, ?)
                ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
          params: [mp.GLOBAL_SCOPE, "seq_high_water_mark", JSON.stringify(nextHwm)],
        },
      ]);
    } catch (err) {
      console.warn("[SeqId] Không lưu được mốc ID:", err);
      // In-memory HWM already advanced; best-effort Turso persistence
    }
    return formatSeqId(nextVal, 8);
  });

  state.queue = run.catch(() => {});
  try {
    return await run;
  } catch {
    return nextNumericEntityId("9");
  }
}

const UUID_OR_HEX_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isLegacyAccountOrPlayerId(id, { includeBots = false } = {}) {
  const s = String(id || "").trim();
  if (!s) return true;
  if (isCleanNumericId(s)) return false;
  if (!includeBots && mp.isBotPlayerId(s)) return true;
  return true;
}

function remapJsonDeep(node, idMap) {
  if (node === null || node === undefined) return { value: node, changed: false };
  if (typeof node === "string") {
    const mapped = idMap.get(node);
    return mapped ? { value: mapped, changed: true } : { value: node, changed: false };
  }
  if (Array.isArray(node)) {
    let changed = false;
    const out = new Array(node.length);
    for (let i = 0; i < node.length; i += 1) {
      const res = remapJsonDeep(node[i], idMap);
      out[i] = res.value;
      if (res.changed) changed = true;
    }
    return { value: changed ? out : node, changed };
  }
  if (typeof node === "object") {
    let changed = false;
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      const nk = idMap.get(k) || k;
      if (nk !== k) changed = true;
      const res = remapJsonDeep(v, idMap);
      out[nk] = res.value;
      if (res.changed) changed = true;
    }
    return { value: changed ? out : node, changed };
  }
  return { value: node, changed: false };
}

/**
 * Safely migrates legacy UUID/letter IDs in accounts, players, sessions, heroes,
 * equips, treasures, goods, and player_feature_state JSON blobs to clean sequential
 * numeric IDs WITHOUT losing any player progress or cached client logins.
 *
 * Idempotent: records `__global__ / db_clean_id_v1` once completed, and preserves
 * `legacy_account_id_map` + `handoff_token` so logged-in clients seamlessly resolve.
 */
export function migrateDbIdsToCleanNumeric(conn) {
  if (!conn || typeof conn.execute !== "function") return { skipped: true, reason: "no_conn" };

  const flag = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "db_clean_id_v1", () => null);
  if (flag && flag.done === true) {
    return { skipped: true, reason: "already_migrated", stats: flag.stats || {} };
  }

  const stats = { accounts: 0, players: 0, sessions: 0, heroes: 0, equips: 0, treasures: 0, goods: 0, features: 0 };

  // 1. Collect legacy -> clean account_id mapping
  const accRows = conn
    .execute("SELECT account_id, account_key, handoff_token, created_at FROM accounts ORDER BY created_at ASC, rowid ASC")
    .fetchall();
  const accMap = new Map();
  let nextRealAcc = 0;
  let nextBotAcc = 90_000_000;
  for (const r of accRows) {
    const oldId = String(r.account_id || "");
    if (isCleanNumericId(oldId)) {
      const n = Number(oldId);
      if (n < 90_000_000 && n > nextRealAcc) nextRealAcc = n;
      if (n >= 90_000_000 && n < 90_010_000 && n > nextBotAcc) nextBotAcc = n;
    }
  }
  for (const r of accRows) {
    const oldId = String(r.account_id || "");
    if (isCleanNumericId(oldId)) continue;
    const key = String(r.account_key || "");
    const isBot =
      oldId === "acc-test-000000000001" ||
      key === "test@inuyasha.vn" ||
      oldId.startsWith("acc-bot-") ||
      /^bot\d+@npc\.inuyasha\.vn$/i.test(key);
    const newId = isBot ? formatSeqId(++nextBotAcc, 8) : formatSeqId(++nextRealAcc, 8);
    accMap.set(oldId, newId);
  }

  // Save oldAccId -> newAccId lookup before mutating accounts so old cached clients still resolve!
  if (accMap.size > 0) {
    const legacyMap = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "legacy_account_id_map", () => ({}));
    for (const [oldAcc, newAcc] of accMap.entries()) {
      legacyMap[oldAcc] = newAcc;
      conn.execute("UPDATE accounts SET account_id = ? WHERE account_id = ?", [newAcc, oldAcc]);
      conn.execute("UPDATE players SET account_id = ? WHERE account_id = ?", [newAcc, oldAcc]);
      conn.execute("UPDATE sessions SET account_id = ? WHERE account_id = ?", [newAcc, oldAcc]);
      stats.accounts += 1;
    }
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "legacy_account_id_map", legacyMap);
  }

  // 2. Collect legacy -> clean player_id mapping
  const plRows = conn
    .execute("SELECT player_id, account_id, is_new_player, last_login_time FROM players ORDER BY is_new_player ASC, rowid ASC")
    .fetchall();
  const pidMap = new Map();
  let nextRealPid = 0;
  let nextBotPid = 90_000_000;
  for (const r of plRows) {
    const oldPid = String(r.player_id || "");
    if (isCleanNumericId(oldPid)) {
      const n = Number(oldPid);
      if (n < 90_000_000 && n > nextRealPid) nextRealPid = n;
      if (n >= 90_000_000 && n < 90_010_000 && n > nextBotPid) nextBotPid = n;
    }
  }
  for (const r of plRows) {
    const oldPid = String(r.player_id || "");
    if (isCleanNumericId(oldPid)) continue;
    const isBot = mp.isBotPlayerId(oldPid);
    const newPid = isBot ? formatSeqId(++nextBotPid, 8) : formatSeqId(++nextRealPid, 8);
    pidMap.set(oldPid, newPid);
  }

  // Remap player_id across all relational tables
  if (pidMap.size > 0) {
    for (const [oldPid, newPid] of pidMap.entries()) {
      conn.execute("UPDATE players SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE sessions SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_heroes SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_slots SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_equips SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_treasures SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_goods SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_guides SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_battle_nodes SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_chapters SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute("UPDATE player_feature_state SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
      conn.execute(
        "UPDATE player_feature_state SET player_id = ? WHERE player_id = ?",
        [mp.inboxScope(newPid), mp.inboxScope(oldPid)]
      );
      stats.players += 1;
    }
  }

  // 3. Delete expired sessions and issue pure-digit session_id tokens on new logins
  //    (Keep non-expired active session_id tokens intact during migration so live players are never kicked mid-battle)
  const nowSec = Math.floor(Date.now() / 1000);
  conn.execute("DELETE FROM sessions WHERE expires_at < ?", [nowSec]);

  // 4. Remap entity row IDs (heroes 10M+, equips 20M+, treasures 30M+, goods 40M+)
  const remapTableEntityIds = (table, base, maxReal, counterKey, onMap) => {
    const selectCols = table === "player_goods"
      ? "id, player_id, category, goods_model_id"
      : "id, player_id";
    const rows = conn.execute(`SELECT ${selectCols} FROM "${table}" ORDER BY rowid ASC`).fetchall();
    let maxN = base;
    for (const r of rows) {
      const id = String(r.id || "");
      if (isCleanNumericId(id)) {
        const n = Number(id);
        if (n >= base && n <= maxReal && n > maxN) maxN = n;
      }
    }
    const perPlayerEntityMap = new Map();
    let count = 0;
    for (const r of rows) {
      const oldId = String(r.id || "");
      if (isCleanNumericId(oldId)) continue;
      const newId = formatSeqId(++maxN, 8);
      if (table === "player_goods") {
        conn.execute(
          "UPDATE player_goods SET id = ? WHERE player_id = ? AND category = ? AND goods_model_id = ?",
          [newId, r.player_id, r.category, r.goods_model_id]
        );
      } else {
        conn.execute(`UPDATE "${table}" SET id = ? WHERE id = ?`, [newId, oldId]);
      }
      const pid = String(r.player_id || "");
      let pm = perPlayerEntityMap.get(pid);
      if (!pm) {
        pm = new Map();
        perPlayerEntityMap.set(pid, pm);
      }
      pm.set(oldId, newId);
      count += 1;
    }
    if (typeof onMap === "function") onMap(perPlayerEntityMap);
    stats[counterKey] = count;
  };

  const slotCols = ["hero_id", "weapon_id", "helmet_id", "clothes_id", "necklace_id", "book_id", "horse_id"];
  const allEntityMapsByPlayer = new Map();
  const mergePlayerEntityMap = (subMap) => {
    for (const [pid, pm] of subMap.entries()) {
      let target = allEntityMapsByPlayer.get(pid);
      if (!target) {
        target = new Map();
        allEntityMapsByPlayer.set(pid, target);
      }
      for (const [k, v] of pm.entries()) target.set(k, v);
    }
  };

  remapTableEntityIds("player_heroes", 10_000_000, 18_999_999, "heroes", (sub) => {
    mergePlayerEntityMap(sub);
    for (const [pid, pm] of sub.entries()) {
      for (const [oldId, newId] of pm.entries()) {
        conn.execute("UPDATE player_slots SET hero_id = ? WHERE player_id = ? AND hero_id = ?", [newId, pid, oldId]);
      }
    }
  });

  remapTableEntityIds("player_equips", 20_000_000, 28_999_999, "equips", (sub) => {
    mergePlayerEntityMap(sub);
    for (const [pid, pm] of sub.entries()) {
      for (const [oldId, newId] of pm.entries()) {
        for (const col of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
          conn.execute(`UPDATE player_slots SET ${col} = ? WHERE player_id = ? AND ${col} = ?`, [newId, pid, oldId]);
        }
      }
    }
  });

  remapTableEntityIds("player_treasures", 30_000_000, 38_999_999, "treasures", (sub) => {
    mergePlayerEntityMap(sub);
    for (const [pid, pm] of sub.entries()) {
      for (const [oldId, newId] of pm.entries()) {
        for (const col of ["book_id", "horse_id"]) {
          conn.execute(`UPDATE player_slots SET ${col} = ? WHERE player_id = ? AND ${col} = ?`, [newId, pid, oldId]);
        }
      }
    }
  });

  remapTableEntityIds("player_goods", 40_000_000, 48_999_999, "goods", null);

  // 5. Remap JSON entity IDs inside gems / pet / v600_zhenjue / warfarespirit / v600_chips / v600_godindia / fashion
  //    AND apply pidMap + entityMap across ALL player_feature_state rows!
  const jsonPrefixes = {
    gems: 50_000_000,
    pet: 60_000_000,
    v600_zhenjue: 70_000_000,
    warfarespirit: 80_000_000,
    v600_warfarespirit: 80_000_000,
    v600_chips: 85_000_000,
    v600_godindia: 86_000_000,
    fashion: 87_000_000,
  };
  const jsonSeqs = new Map(Object.entries(jsonPrefixes));

  const featRows = conn.execute("SELECT player_id, feature, data_json FROM player_feature_state").fetchall();
  // First pass: assign clean IDs to JSON-owned items (GemInfo, Pets, Zhenjue, Warfarespirit, Chips, Fashion, Godindia)
  for (const fr of featRows) {
    const pid = String(fr.player_id || "");
    const feat = String(fr.feature || "");
    if (!(feat in jsonPrefixes)) continue;
    let parsed;
    try { parsed = JSON.parse(String(fr.data_json || "null")); } catch { continue; }
    if (!parsed || typeof parsed !== "object") continue;

    let seq = jsonSeqs.get(feat);
    const collectItemArr = (arr) => {
      if (!Array.isArray(arr)) return;
      for (const item of arr) {
        if (!item || typeof item !== "object") continue;
        for (const keyName of ["Id", "ChipId", "FashionId"]) {
          const oldVal = item[keyName];
          if (typeof oldVal === "string" && UUID_OR_HEX_RE.test(oldVal) && oldVal !== "00000000-0000-0000-0000-000000000000") {
            let pm = allEntityMapsByPlayer.get(pid);
            if (!pm) { pm = new Map(); allEntityMapsByPlayer.set(pid, pm); }
            let newVal = pm.get(oldVal);
            if (!newVal) {
              newVal = formatSeqId(++seq, 8);
              pm.set(oldVal, newVal);
            }
          }
        }
      }
    };
    collectItemArr(parsed.GemInfo);
    collectItemArr(parsed.Pets);
    collectItemArr(parsed.Items);
    collectItemArr(parsed.Chips);
    collectItemArr(parsed.FashionInfo);
    collectItemArr(parsed.Big);
    collectItemArr(parsed.Small);
    jsonSeqs.set(feat, seq);
  }

  // Second pass: deep-remap pidMap + that player's entityMap across ALL feature JSON rows
  for (const fr of featRows) {
    const pid = String(fr.player_id || "");
    const feat = String(fr.feature || "");
    if (feat === "db_clean_id_v1" || feat === "legacy_account_id_map") continue;
    let parsed;
    try { parsed = JSON.parse(String(fr.data_json || "null")); } catch { continue; }
    if (!parsed || typeof parsed !== "object") continue;

    let combinedMap = pidMap;
    const playerEntities = allEntityMapsByPlayer.get(pid);
    if (playerEntities && playerEntities.size > 0) {
      combinedMap = new Map(pidMap);
      for (const [k, v] of playerEntities.entries()) combinedMap.set(k, v);
    }
    if (combinedMap.size === 0) continue;

    const { value: remapped, changed } = remapJsonDeep(parsed, combinedMap);
    if (changed) {
      conn.execute(
        "UPDATE player_feature_state SET data_json = ? WHERE player_id = ? AND feature = ?",
        [JSON.stringify(remapped), pid, feat]
      );
      stats.features += 1;
    }
  }

  resetSeqCountersForConn(conn);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "db_clean_id_v1", {
    done: true,
    migratedAt: Math.floor(Date.now() / 1000),
    stats,
  });
  return { skipped: false, stats };
}

export function resolveLegacyAccountId(conn, candidate) {
  if (!conn || !candidate) return "";
  const key = String(candidate).trim();
  if (!key) return "";
  try {
    const mapObj = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "legacy_account_id_map", () => null);
    if (mapObj && typeof mapObj === "object" && typeof mapObj[key] === "string") {
      return mapObj[key];
    }
  } catch {
    return "";
  }
  return "";
}

/**
 * Migrates all real player_id values to 15-digit `PPPYYYYYYYYYYYY` format
 * (`PPP` = 3-digit zero-padded server_id, `YYYYYYYYYYYY` = 12-digit player number,
 * preserving existing 8-digit suffix e.g. S1 "00000001" -> "001000000000001",
 * S3 "12344321" -> "003000012344321").
 * Safe, idempotent, and skips Bot IDs (`90000001`..`90009999`).
 */
export function migratePlayerIdsToServer15Digit(conn) {
  if (!conn || typeof conn.execute !== "function") return { skipped: true, reason: "no_conn" };

  const plRows = conn
    .execute("SELECT player_id, server_id FROM players ORDER BY rowid ASC")
    .fetchall();

  const usedIds = new Set();
  const maxSeqByPrefix = new Map();
  const pendingRows = [];

  for (const r of plRows) {
    const oldPid = String(r.player_id || "");
    if (!oldPid) continue;
    usedIds.add(oldPid);
    if (mp.isBotPlayerId(oldPid)) continue;
    const srv = Math.max(1, Math.min(999, Math.trunc(Number(r.server_id) || 1)));
    const prefix = String(srv).padStart(3, "0");
    if (isServer15PlayerId(oldPid, srv)) {
      const seqNum = Math.trunc(Number(oldPid.slice(3)) || 0);
      if (seqNum > (maxSeqByPrefix.get(prefix) || 0)) {
        maxSeqByPrefix.set(prefix, seqNum);
      }
    } else {
      pendingRows.push({ oldPid, srv, prefix });
    }
  }

  if (pendingRows.length === 0) {
    const flag = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "db_player_id_15d_v1", () => null);
    if (!flag || flag.done !== true) {
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "db_player_id_15d_v1", {
        done: true,
        migratedAt: Math.floor(Date.now() / 1000),
        count: 0,
      });
    }
    return { skipped: true, reason: "all_15d" };
  }

  const pidMap = new Map();
  for (const item of pendingRows) {
    const { oldPid, srv, prefix } = item;
    let newPid = "";
    if (/^\d{1,12}$/.test(oldPid) && Number(oldPid) > 0) {
      const cand = formatServerPlayerId(srv, Number(oldPid));
      if (!usedIds.has(cand)) newPid = cand;
    } else if (/^\d{15}$/.test(oldPid) && Number(oldPid.slice(3)) > 0) {
      const cand = formatServerPlayerId(srv, Number(oldPid.slice(3)));
      if (!usedIds.has(cand)) newPid = cand;
    }
    if (!newPid) {
      let nextSeq = (maxSeqByPrefix.get(prefix) || 0) + 1;
      while (usedIds.has(formatServerPlayerId(srv, nextSeq))) {
        nextSeq += 1;
      }
      newPid = formatServerPlayerId(srv, nextSeq);
    }
    usedIds.add(newPid);
    const seqVal = Math.trunc(Number(newPid.slice(3)) || 0);
    if (seqVal > (maxSeqByPrefix.get(prefix) || 0)) {
      maxSeqByPrefix.set(prefix, seqVal);
    }
    pidMap.set(oldPid, newPid);
  }

  for (const [oldPid, newPid] of pidMap.entries()) {
    conn.execute("UPDATE players SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE sessions SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_heroes SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_slots SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_equips SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_treasures SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_goods SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_guides SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_battle_nodes SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_chapters SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute("UPDATE player_feature_state SET player_id = ? WHERE player_id = ?", [newPid, oldPid]);
    conn.execute(
      "UPDATE player_feature_state SET player_id = ? WHERE player_id = ?",
      [mp.inboxScope(newPid), mp.inboxScope(oldPid)]
    );
  }

  let featRemapped = 0;
  const skipFeatures = new Set(["db_clean_id_v1", "db_player_id_15d_v1", "legacy_account_id_map", "legacy_player_id_map", "seq_high_water_mark"]);
  const featRows = conn.execute("SELECT player_id, feature, data_json FROM player_feature_state").fetchall();
  for (const fr of featRows) {
    const pid = String(fr.player_id || "");
    const feat = String(fr.feature || "");
    if (skipFeatures.has(feat)) continue;
    let parsed;
    try { parsed = JSON.parse(String(fr.data_json || "null")); } catch { continue; }
    if (!parsed || typeof parsed !== "object") continue;
    const { value: remapped, changed } = remapJsonDeep(parsed, pidMap);
    if (changed) {
      conn.execute(
        "UPDATE player_feature_state SET data_json = ? WHERE player_id = ? AND feature = ?",
        [JSON.stringify(remapped), pid, feat]
      );
      featRemapped += 1;
    }
  }

  const legacyPidMap = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "legacy_player_id_map", () => ({}));
  for (const [oldPid, newPid] of pidMap.entries()) {
    legacyPidMap[oldPid] = newPid;
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "legacy_player_id_map", legacyPidMap);

  const hwm = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", () => ({}));
  for (const [prefix, mx] of maxSeqByPrefix.entries()) {
    const key = `player_${prefix}`;
    if (mx > Number(hwm?.[key] || 0)) hwm[key] = mx;
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "seq_high_water_mark", hwm);

  resetSeqCountersForConn(conn);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "db_player_id_15d_v1", {
    done: true,
    migratedAt: Math.floor(Date.now() / 1000),
    count: pidMap.size,
    featRemapped,
  });
  return { skipped: false, count: pidMap.size, featRemapped };
}
