/**
 * 1-Row Player Snapshot + Dirty-Player Write-Behind + Sticky Lease Store
 *
 * Collapses 10 per-player SQLite tables into 1 compressed row in `player_snapshots`
 * on Turso Cloud while keeping all local RAM SQLite tables & existing RPC handlers
 * 100% unchanged.
 *
 * Also provides HMAC-SHA256 stateless signed session tokens so `sessions` requires
 * 0 Turso writes and survives server restarts seamlessly.
 */

import crypto from "node:crypto";
import zlib from "node:zlib";
import { promisify } from "node:util";

const deflateRawAsync = promisify(zlib.deflateRaw);
const inflateRawAsync = promisify(zlib.inflateRaw);

import { raiseSeqFloor } from "./seq_id.js";

export const PLAYER_CHILD_TABLES = [
  "player_heroes",
  "player_slots",
  "player_equips",
  "player_treasures",
  "player_goods",
  "player_guides",
  "player_battle_nodes",
  "player_chapters",
  "player_feature_state",
];

export const PLAYER_ALL_TABLES = ["players", ...PLAYER_CHILD_TABLES];
const PLAYER_TABLE_SET = new Set(PLAYER_ALL_TABLES);
const ID_LOOKUP_TABLES = new Set(["player_heroes", "player_equips", "player_treasures", "player_goods"]);

const HYDRATE_SEQ_KINDS = new Map([
  ["player_heroes", ["hero", 18_999_999]],
  ["player_equips", ["equip", 28_999_999]],
  ["player_treasures", ["treasure", 38_999_999]],
]);

export const snapshotHydrateStats = { crossPlayerIdCollisions: 0 };

function insertHydratedRows(conn, tbl, sql, cols, rows, pid) {
  const seq = HYDRATE_SEQ_KINDS.get(tbl);
  const idIdx = seq ? cols.indexOf("id") : -1;
  if (idIdx < 0) {
    conn.executemany(sql, rows);
    return;
  }

  const [kind, maxReal] = seq;
  const ownerIdx = cols.indexOf("player_id");
  let maxId = 0;
  for (const row of rows) {
    const id = row[idIdx];
    if (id == null) continue;
    const owner = ownerIdx < 0 ? pid : row[ownerIdx];
    const existing = conn.execute(
      `SELECT player_id FROM "${tbl}" WHERE id = ? LIMIT 1`, [id]
    ).fetchone();
    if (existing && String(existing.player_id) !== String(owner)) {
      snapshotHydrateStats.crossPlayerIdCollisions += 1;
      console.error("[PlayerSnapshot] Cross-player entity ID collision", {
        table: tbl, id, existingPlayerId: existing.player_id, incomingPlayerId: owner,
      });
    }
    const numeric = Number(id);
    if (Number.isSafeInteger(numeric) && numeric <= maxReal && numeric > maxId) maxId = numeric;
  }

  conn.executemany(sql, rows);
  if (maxId > 0) raiseSeqFloor(conn, kind, maxId);
}

export function isNonPlayerStateKey(pid) {
  const s = String(pid || "").trim();
  if (!s) return true;
  return (
    s.startsWith("__") ||
    s.startsWith("acct:") ||
    s.startsWith("reg_otp:") ||
    s.startsWith("guild:") ||
    s.startsWith("srv:") ||
    s.startsWith("global:")
  );
}

// Exact positional column index of `player_id` for `INSERT INTO tbl VALUES (...)`
const POSITIONAL_PID_INDEX = {
  players: 0,
  player_heroes: 1,
  player_slots: 0,
  player_equips: 1,
  player_treasures: 1,
  player_goods: 0,
  player_guides: 0,
  player_battle_nodes: 0,
  player_chapters: 0,
  player_feature_state: 0,
};

export const PLAYER_SNAPSHOTS_TABLE_DDL = `
CREATE TABLE IF NOT EXISTS player_snapshots (
  player_id     TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL DEFAULT '',
  server_id     INTEGER NOT NULL DEFAULT 1,
  player_name   TEXT NOT NULL DEFAULT '',
  lv            INTEGER NOT NULL DEFAULT 1,
  vip           INTEGER NOT NULL DEFAULT 0,
  fap           INTEGER NOT NULL DEFAULT 0,
  tower_count   INTEGER NOT NULL DEFAULT 0,
  star_count    INTEGER NOT NULL DEFAULT 0,
  head_image_id INTEGER NOT NULL DEFAULT 12011004,
  fashion_id    INTEGER NOT NULL DEFAULT 0,
  guild_name    TEXT NOT NULL DEFAULT '',
  is_new_player INTEGER NOT NULL DEFAULT 0,
  summary_json  TEXT NOT NULL DEFAULT '{}',
  state_blob    TEXT NOT NULL DEFAULT '',
  state_hash    TEXT NOT NULL DEFAULT '',
  version       INTEGER NOT NULL DEFAULT 1,
  owner_node    TEXT NOT NULL DEFAULT '',
  lease_until   INTEGER NOT NULL DEFAULT 0,
  updated_at    INTEGER NOT NULL DEFAULT 0
)`.trim();

export const PLAYER_SNAPSHOTS_INDEX_DDLS = [
  "CREATE INDEX IF NOT EXISTS idx_ps_account ON player_snapshots(account_id)",
  "CREATE INDEX IF NOT EXISTS idx_ps_server_fap ON player_snapshots(server_id, fap DESC)",
  "CREATE INDEX IF NOT EXISTS idx_ps_name ON player_snapshots(player_name)",
  "CREATE INDEX IF NOT EXISTS idx_ps_name_nocase ON player_snapshots(player_name COLLATE NOCASE)",
  "CREATE INDEX IF NOT EXISTS idx_ps_updated ON player_snapshots(updated_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_ps_owner_lease ON player_snapshots(owner_node, lease_until)",
];

export const SNAPSHOT_UPSERT_SQL = `
INSERT INTO player_snapshots (
  player_id, account_id, server_id, player_name, lv, vip, fap,
  tower_count, star_count, head_image_id, fashion_id, guild_name,
  is_new_player, summary_json, state_blob, state_hash, version,
  owner_node, lease_until, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(player_id) DO UPDATE SET
  account_id    = excluded.account_id,
  server_id     = excluded.server_id,
  player_name   = excluded.player_name,
  lv            = excluded.lv,
  vip           = excluded.vip,
  fap           = excluded.fap,
  tower_count   = excluded.tower_count,
  star_count    = excluded.star_count,
  head_image_id = excluded.head_image_id,
  fashion_id    = excluded.fashion_id,
  guild_name    = excluded.guild_name,
  is_new_player = excluded.is_new_player,
  summary_json  = excluded.summary_json,
  state_blob    = excluded.state_blob,
  state_hash    = excluded.state_hash,
  version       = MAX(player_snapshots.version + 1, excluded.version),
  owner_node    = excluded.owner_node,
  lease_until   = excluded.lease_until,
  updated_at    = excluded.updated_at
WHERE player_snapshots.version < excluded.version
`.trim();

const SNAPSHOT_UPSERT_RETURNING_SQL = `${SNAPSHOT_UPSERT_SQL.trimEnd().replace(/;$/, "")} RETURNING version`;

// =========================================================================
// STATELESS SIGNED SESSION TOKENS (0 Turso writes, survives restarts)
// =========================================================================

let _cachedSessionSecretKey = null;
function getSessionSecretKey() {
  if (_cachedSessionSecretKey) return _cachedSessionSecretKey;
  const raw = String(
    process.env.INU_SESSION_SECRET ||
    process.env.INU_CLUSTER_SECRET ||
    process.env.TURSO_AUTH_TOKEN ||
    ""
  ).trim();
  if (!raw) {
    console.warn("[PlayerSnapshot] WARNING: Missing INU_SESSION_SECRET/INU_CLUSTER_SECRET/TURSO_AUTH_TOKEN. Using ephemeral 32-byte process secret.");
    _cachedSessionSecretKey = crypto.randomBytes(32);
  } else {
    _cachedSessionSecretKey = crypto.createHash("sha256").update(raw).digest();
  }
  return _cachedSessionSecretKey;
}

export function signStatelessSession({ playerId, accountId, serverId, expiresAt }) {
  const pid = String(playerId || "").trim();
  const aid = String(accountId || "").trim();
  const sid = Math.max(1, Math.trunc(Number(serverId) || 1));
  const exp = Math.max(0, Math.trunc(Number(expiresAt) || 0));
  const payload = `${pid}.${sid}.${aid}.${exp}`;
  const sig = crypto
    .createHmac("sha256", getSessionSecretKey())
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  return `inu1.${payload}.${sig}`;
}

export function verifyStatelessSession(token, nowSec = Math.floor(Date.now() / 1000)) {
  const s = String(token || "").trim();
  if (!s.startsWith("inu1.")) return null;
  const parts = s.split(".");
  if (parts.length !== 6) return null;
  const [, pid, sidStr, aid, expStr, sig] = parts;
  if (!pid || !aid || !sig || sig.length !== 16) return null;
  const sid = Number(sidStr);
  const exp = Number(expStr);
  if (!Number.isFinite(sid) || !Number.isFinite(exp)) return null;
  const payload = `${pid}.${sidStr}.${aid}.${expStr}`;
  const expectedSig = crypto
    .createHmac("sha256", getSessionSecretKey())
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  const aBuf = Buffer.from(sig, "utf8");
  const bBuf = Buffer.from(expectedSig, "utf8");
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
    return null;
  }
  if (exp > 0 && exp < nowSec) {
    return { expired: true, player_id: pid, account_id: aid, server_id: Math.trunc(sid), expires_at: Math.trunc(exp) };
  }
  return {
    expired: false,
    player_id: pid,
    account_id: aid,
    server_id: Math.trunc(sid),
    expires_at: Math.trunc(exp),
  };
}

// =========================================================================
// SCHEMA HELPERS
// =========================================================================

export function ensureSnapshotTableLocal(conn) {
  conn.execute(PLAYER_SNAPSHOTS_TABLE_DDL);
  for (const idxSql of PLAYER_SNAPSHOTS_INDEX_DDLS) {
    conn.execute(idxSql);
  }
}

export async function ensureSnapshotTableOnTurso(turso) {
  if (!turso) return;
  await turso.executeBatch(
    [{ sql: PLAYER_SNAPSHOTS_TABLE_DDL, params: [] }, ...PLAYER_SNAPSHOTS_INDEX_DDLS.map((sql) => ({ sql, params: [] }))],
    { timeoutMs: 20000, retries: 2 }
  );
}

// =========================================================================
// SERIALIZE / HYDRATE 1-ROW PLAYER SNAPSHOT
// =========================================================================

function rowToPlainObject(row) {
  if (!row || typeof row !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (!/^\d+$/.test(k)) out[k] = v;
  }
  return out;
}

function safeJsonParse(raw, fallback = null) {
  if (!raw || typeof raw !== "string") return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function extractPlayerSummary(playerRow, childData) {
  const heroes = Array.isArray(childData.player_heroes) ? childData.player_heroes : [];
  const slots = Array.isArray(childData.player_slots) ? childData.player_slots : [];
  const pfs = Array.isArray(childData.player_feature_state) ? childData.player_feature_state : [];

  let topHeroFap = 0;
  let topHeroModelId = 0;
  for (const sl of slots) {
    const f = Number(sl.fap || 0);
    if (f > topHeroFap) {
      topHeroFap = f;
      topHeroModelId = Number(sl.hero_model_id || 0);
    }
  }

  let totalStep = 0;
  for (const h of heroes) {
    totalStep += Math.max(0, Number(h.step || 0));
  }

  let guildName = "";
  let praiseNum = 0;
  let pvpRate = 0;
  let redBagFund = 0;
  let cultivateScore = totalStep * 100;

  for (const row of pfs) {
    const feat = String(row.feature || "");
    if (feat === "pvp_inter") {
      const obj = safeJsonParse(row.data_json);
      pvpRate = Number(obj?.PVPinterInfo?.Rate ?? obj?.PVPinterInfo?.Score ?? 0) || 0;
    } else if (feat === "leaderboard_praise_received") {
      const obj = safeJsonParse(row.data_json);
      praiseNum = Number(obj?.count ?? obj?.PraiseNum ?? 0) || 0;
    } else if (feat === "guild_member") {
      const obj = safeJsonParse(row.data_json);
      if (obj?.GuildName) guildName = String(obj.GuildName);
    } else if (feat === "redbag_stats") {
      const obj = safeJsonParse(row.data_json);
      redBagFund = Number(obj?.TotalFund ?? obj?.totalFund ?? 0) || 0;
    }
  }

  return {
    guildName,
    summaryJson: JSON.stringify({
      topHeroFap: Math.trunc(topHeroFap),
      topHeroModelId: Math.trunc(topHeroModelId),
      cultivateScore: Math.trunc(cultivateScore),
      praiseNum: Math.trunc(praiseNum),
      pvpRate: Math.trunc(pvpRate),
      redBagFund: Math.trunc(redBagFund),
    }),
  };
}

export function readPlayerStateRaw(conn, playerId) {
  const pid = String(playerId || "").trim();
  if (isNonPlayerStateKey(pid)) return null;
  const pRowRaw = conn.execute("SELECT * FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone();
  if (!pRowRaw) return null;
  const pRow = rowToPlainObject(pRowRaw);
  const childData = {};
  for (const tbl of PLAYER_CHILD_TABLES) {
    const rows = conn.execute(`SELECT * FROM "${tbl}" WHERE player_id = ?`, [pid]).fetchall();
    childData[tbl] = rows.map(rowToPlainObject);
  }
  return { pRow, childData };
}

function getRowNamedKeys(row) {
  const keys = [];
  for (const k of Object.keys(row)) {
    if (!/^\d+$/.test(k)) keys.push(k);
  }
  return keys;
}

function sanitizeFeatureObjForSnapshot(feat, obj) {
  if (!obj || typeof obj !== "object") return obj;
  // v600_fairpvp previously persisted up to 20 full FightInfoJson battle replays (~50-100 KB each -> 1-2 MB/player!)
  // Replays are now served from RAM cache with on-demand synthesis fallback -> strip FightInfoJson from DB snapshots.
  if (feat === "v600_fairpvp" && Array.isArray(obj.Reports)) {
    let stripped = false;
    for (let i = 0; i < obj.Reports.length; i++) {
      if (obj.Reports[i] && typeof obj.Reports[i] === "object" && "FightInfoJson" in obj.Reports[i]) {
        stripped = true;
        break;
      }
    }
    if (stripped) {
      return {
        ...obj,
        Reports: obj.Reports.map((r) => {
          if (!r || typeof r !== "object" || !("FightInfoJson" in r)) return r;
          const { FightInfoJson, ...rest } = r;
          return rest;
        }),
      };
    }
  }
  return obj;
}

export async function serializePlayerSnapshotAsync(conn, playerId, opts = {}) {
  const pid = String(playerId || "").trim();
  if (isNonPlayerStateKey(pid)) return null;
  const pRowRaw = conn.execute("SELECT * FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone();
  if (!pRowRaw) return null;
  const pRow = rowToPlainObject(pRowRaw);

  // Columnar v2.1 layout:
  // 1) Reads SQLite rows directly into packed arrays (no intermediate plain-object clone per row).
  // 2) Omits redundant `player_id` column in child tables (restored automatically from `p.player_id` on hydrate).
  // 3) Stores `player_feature_state.data_json` as native JSON in `pf` (eliminates ~25-40% `\"` double-escaping bloat).
  const childColumnar = {};
  const pfParsed = {};
  const pfRaw = {};
  let hasPfParsed = false;
  let hasPfRaw = false;

  // Lightweight summary inputs collected in a single pass
  let topHeroFap = 0;
  let topHeroModelId = 0;
  let totalStep = 0;
  let guildName = "";
  let praiseNum = 0;
  let pvpRate = 0;
  let redBagFund = 0;

  // Per-table & top-feature size profiler (zero PII)
  const tableProfile = {};
  const featureSizes = [];

  for (const tbl of PLAYER_CHILD_TABLES) {
    const rows = conn.execute(`SELECT * FROM "${tbl}" WHERE player_id = ?`, [pid]).fetchall();
    if (!Array.isArray(rows) || rows.length === 0) continue;

    if (tbl === "player_feature_state") {
      let featBytesTotal = 0;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const feat = String(r.feature || "");
        if (!feat) continue;
        const rawJson = typeof r.data_json === "string" ? r.data_json : JSON.stringify(r.data_json ?? {});
        let parsed;
        let parsedOk = false;
        try {
          parsed = JSON.parse(rawJson);
          parsedOk = true;
        } catch {
          parsedOk = false;
        }
        if (parsedOk) {
          const cleanObj = sanitizeFeatureObjForSnapshot(feat, parsed);
          pfParsed[feat] = cleanObj;
          hasPfParsed = true;
          const approxBytes = feat.length + (cleanObj === parsed ? rawJson.length : JSON.stringify(cleanObj).length);
          featBytesTotal += approxBytes;
          featureSizes.push({ feature: feat, bytes: approxBytes });

          if (feat === "pvp_inter") {
            pvpRate = Number(cleanObj?.PVPinterInfo?.Rate ?? cleanObj?.PVPinterInfo?.Score ?? 0) || 0;
          } else if (feat === "leaderboard_praise_received") {
            praiseNum = Number(cleanObj?.count ?? cleanObj?.PraiseNum ?? 0) || 0;
          } else if (feat === "guild_member") {
            if (cleanObj?.GuildName) guildName = String(cleanObj.GuildName);
          } else if (feat === "redbag_stats") {
            redBagFund = Number(cleanObj?.TotalFund ?? cleanObj?.totalFund ?? 0) || 0;
          }
        } else {
          pfRaw[feat] = rawJson;
          hasPfRaw = true;
          const approxBytes = feat.length + rawJson.length;
          featBytesTotal += approxBytes;
          featureSizes.push({ feature: feat, bytes: approxBytes });
        }
      }
      tableProfile[tbl] = { rows: rows.length, bytes: featBytesTotal };
      continue;
    }

    const allCols = getRowNamedKeys(rows[0]);
    if (allCols.length === 0) continue;
    // Omit `player_id` column in v2.1 since every row is scoped to `pid`
    const cols = allCols.filter((c) => c !== "player_id");
    if (cols.length === 0) continue;

    const packed = new Array(rows.length);
    let estBytes = cols.length * 14;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (tbl === "player_slots") {
        const f = Number(r.fap || 0);
        if (f > topHeroFap) {
          topHeroFap = f;
          topHeroModelId = Number(r.hero_model_id || 0);
        }
      } else if (tbl === "player_heroes") {
        totalStep += Math.max(0, Number(r.step || 0));
      }
      const vals = new Array(cols.length);
      for (let j = 0; j < cols.length; j++) {
        const v = r[cols[j]];
        const norm = v === undefined ? null : v;
        vals[j] = norm;
        if (typeof norm === "string") estBytes += norm.length + 3;
        else if (norm === null) estBytes += 5;
        else estBytes += 8;
      }
      packed[i] = vals;
    }
    const colObj = { c: cols, r: packed };
    childColumnar[tbl] = colObj;
    tableProfile[tbl] = { rows: rows.length, bytes: estBytes };
  }

  const payloadObj = { v: 2, p: pRow, t: childColumnar };
  if (hasPfParsed) payloadObj.pf = pfParsed;
  if (hasPfRaw) payloadObj.pfr = pfRaw;

  const jsonStr = JSON.stringify(payloadObj);
  const stateHash = crypto.createHash("sha1").update(jsonStr).digest("hex").slice(0, 16);

  featureSizes.sort((a, b) => b.bytes - a.bytes);
  const profile = {
    rawBytes: Buffer.byteLength(jsonStr, "utf8"),
    tables: tableProfile,
    topFeatures: featureSizes.slice(0, 8),
  };

  if (opts.previousHash && opts.previousHash === stateHash && !opts.force) {
    return {
      unchanged: true,
      playerId: pid,
      stateHash,
      rawBytes: profile.rawBytes,
      profile,
    };
  }

  const rawBuf = Buffer.from(jsonStr, "utf8");
  // Level 2 on libuv threadpool: ~3-4x less CPU than level 6 on Render 0.1 vCPU with ~95% compression.
  const compressedBuf = await deflateRawAsync(rawBuf, { level: 2 });
  const stateBlob = compressedBuf.toString("base64");
  const summaryJson = JSON.stringify({
    topHeroFap: Math.trunc(topHeroFap),
    topHeroModelId: Math.trunc(topHeroModelId),
    cultivateScore: Math.trunc(totalStep * 100),
    praiseNum: Math.trunc(praiseNum),
    pvpRate: Math.trunc(pvpRate),
    redBagFund: Math.trunc(redBagFund),
  });
  const nowSec = Math.floor(Date.now() / 1000);
  const nextVersion = Math.max(1, Math.trunc(Number(opts.nextVersion) || 1));
  const ownerNode = String(opts.ownerNode || "");
  const leaseUntil = Math.max(0, Math.trunc(Number(opts.leaseUntil) || 0));

  return {
    unchanged: false,
    playerId: String(pRow.player_id || pid),
    stateHash,
    version: nextVersion,
    rawBytes: rawBuf.length,
    compressedBytes: compressedBuf.length,
    profile: { ...profile, compressedBytes: compressedBuf.length },
    params: [
      String(pRow.player_id || pid),
      String(pRow.account_id || ""),
      Math.trunc(Number(pRow.server_id) || 1),
      String(pRow.player_name || ""),
      Math.trunc(Number(pRow.lv) || 1),
      Math.trunc(Number(pRow.vip) || 0),
      Math.trunc(Number(pRow.fap) || 0),
      Math.trunc(Number(pRow.tower_count) || 0),
      Math.trunc(Number(pRow.star_count) || 0),
      Math.trunc(Number(pRow.head_image_id) || 12011004),
      Math.trunc(Number(pRow.fashion_model_id) || 0),
      guildName,
      Math.trunc(Number(pRow.is_new_player) || 0),
      summaryJson,
      stateBlob,
      stateHash,
      nextVersion,
      ownerNode,
      leaseUntil,
      nowSec,
    ],
  };
}

const _tableColsCache = new Map();
function getLocalTableColumns(conn, tableName) {
  let cols = _tableColsCache.get(tableName);
  if (cols) return cols;
  const rows = conn.execute(`PRAGMA table_info("${tableName}")`).fetchall();
  cols = rows.map((r) => String(r.name ?? r[1] ?? "")).filter(Boolean);
  if (cols.length > 0) _tableColsCache.set(tableName, cols);
  return cols;
}

export function clearLocalTableColumnsCache() {
  _tableColsCache.clear();
}

export function decodeSnapshotBlobSync(stateBlob) {
  if (!stateBlob || typeof stateBlob !== "string") return null;
  try {
    const buf = Buffer.from(stateBlob, "base64");
    const jsonStr = zlib.inflateRawSync(buf).toString("utf8");
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

export async function decodeSnapshotBlobAsync(stateBlob) {
  if (!stateBlob || typeof stateBlob !== "string") return null;
  try {
    const buf = Buffer.from(stateBlob, "base64");
    const raw = await inflateRawAsync(buf);
    return JSON.parse(raw.toString("utf8"));
  } catch {
    return null;
  }
}

export function applyDecodedSnapshotToLocalSqlite(conn, playerId, decoded, { useTransaction = true } = {}) {
  const pid = String(playerId || decoded?.p?.player_id || "").trim();
  if (isNonPlayerStateKey(pid) || !decoded || !decoded.p || typeof decoded.p !== "object" || Array.isArray(decoded.p)) return false;
  if (decoded.p.player_id !== undefined && String(decoded.p.player_id).trim() !== pid) return false;
  if (Object.keys(decoded.p).length === 0) return false;

  const insertPlainRows = (tbl, rows) => {
    if (!Array.isArray(rows) || rows.length === 0) return;
    const allowedCols = getLocalTableColumns(conn, tbl);
    if (allowedCols.length === 0) return;
    const allowedSet = new Set(allowedCols);
    // Use intersection of schema columns & keys present in first row so missing columns fall back to DB defaults
    const rowCols = Object.keys(rows[0]).filter((c) => allowedSet.has(c));
    if (rowCols.length === 0) return;
    const colList = rowCols.map((c) => `"${c}"`).join(", ");
    const ph = rowCols.map(() => "?").join(", ");
    const sql = `INSERT OR REPLACE INTO "${tbl}" (${colList}) VALUES (${ph})`;
    insertHydratedRows(
      conn, tbl, sql, rowCols,
      rows.map((r) => rowCols.map((c) => (r[c] === undefined ? null : r[c]))),
      pid
    );
  };

  const insertColumnarRows = (tbl, cols, packedRows) => {
    if (!Array.isArray(cols) || cols.length === 0 || !Array.isArray(packedRows) || packedRows.length === 0) return;
    const allowedCols = getLocalTableColumns(conn, tbl);
    if (allowedCols.length === 0) return;
    const allowedSet = new Set(allowedCols);
    const validCols = [];
    const validIdx = [];
    let hasPlayerIdCol = false;
    for (let i = 0; i < cols.length; i++) {
      if (allowedSet.has(cols[i])) {
        if (cols[i] === "player_id") hasPlayerIdCol = true;
        validCols.push(cols[i]);
        validIdx.push(i);
      }
    }
    // v2.1 snapshots omit redundant `player_id` column in child tables -> inject `pid` automatically
    const injectPid = !hasPlayerIdCol && allowedSet.has("player_id");
    if (injectPid) validCols.push("player_id");
    if (validCols.length === 0) return;
    const colList = validCols.map((c) => `"${c}"`).join(", ");
    const ph = validCols.map(() => "?").join(", ");
    const sql = `INSERT OR REPLACE INTO "${tbl}" (${colList}) VALUES (${ph})`;
    const bound = new Array(packedRows.length);
    for (let i = 0; i < packedRows.length; i++) {
      const src = packedRows[i];
      const out = new Array(validCols.length);
      for (let j = 0; j < validIdx.length; j++) {
        const v = src[validIdx[j]];
        out[j] = v === undefined ? null : v;
      }
      if (injectPid) out[validIdx.length] = pid;
      bound[i] = out;
    }
    insertHydratedRows(conn, tbl, sql, validCols, bound, pid);
  };

  const spName = "sp_snap_hydrate";
  if (useTransaction) {
    if (typeof conn.begin === "function") conn.begin();
    else conn.exec("BEGIN");
  } else {
    conn.execute(`SAVEPOINT ${spName}`);
  }
  try {
    insertPlainRows("players", [decoded.p]);
    const childMap = decoded.t && typeof decoded.t === "object" ? decoded.t : {};
    for (const tbl of PLAYER_CHILD_TABLES) {
      conn.execute(`DELETE FROM "${tbl}" WHERE player_id = ?`, [pid]);
      if (tbl === "player_feature_state" && (decoded.pf || decoded.pfr)) {
        const pfRows = [];
        if (decoded.pf && typeof decoded.pf === "object") {
          for (const [feat, val] of Object.entries(decoded.pf)) {
            if (!feat) continue;
            pfRows.push([pid, feat, JSON.stringify(val ?? {})]);
          }
        }
        if (decoded.pfr && typeof decoded.pfr === "object") {
          for (const [feat, rawStr] of Object.entries(decoded.pfr)) {
            if (!feat) continue;
            pfRows.push([pid, feat, String(rawStr ?? "{}")]);
          }
        }
        if (pfRows.length > 0) {
          conn.executemany(
            'INSERT OR REPLACE INTO "player_feature_state" ("player_id", "feature", "data_json") VALUES (?, ?, ?)',
            pfRows
          );
        }
        continue;
      }
      const entry = childMap[tbl];
      if (Array.isArray(entry) && entry.length > 0) {
        // Legacy v1 array-of-objects snapshot
        insertPlainRows(tbl, entry);
      } else if (entry && Array.isArray(entry.c) && Array.isArray(entry.r) && entry.r.length > 0) {
        // Columnar v2 / v2.1 snapshot
        insertColumnarRows(tbl, entry.c, entry.r);
      }
    }
    if (useTransaction) {
      if (typeof conn.commit === "function") conn.commit();
      else conn.exec("COMMIT");
    } else {
      conn.execute(`RELEASE SAVEPOINT ${spName}`);
    }
    return true;
  } catch (err) {
    if (useTransaction) {
      try {
        if (typeof conn.rollback === "function") conn.rollback();
        else conn.exec("ROLLBACK");
      } catch {}
    } else {
      try {
        conn.execute(`ROLLBACK TO SAVEPOINT ${spName}`);
        conn.execute(`RELEASE SAVEPOINT ${spName}`);
      } catch {}
    }
    throw err;
  }
}

export function profileDecodedSnapshot(decoded) {
  if (!decoded || typeof decoded !== "object") return null;
  const tables = {};
  const featureSizes = [];
  let totalApprox = JSON.stringify(decoded.p || {}).length;
  const childMap = decoded.t && typeof decoded.t === "object" ? decoded.t : {};
  for (const tbl of PLAYER_CHILD_TABLES) {
    if (tbl === "player_feature_state" && (decoded.pf || decoded.pfr)) {
      let featBytes = 0;
      let featRows = 0;
      if (decoded.pf && typeof decoded.pf === "object") {
        for (const [feat, val] of Object.entries(decoded.pf)) {
          const b = feat.length + JSON.stringify(val ?? {}).length;
          featBytes += b;
          featRows++;
          featureSizes.push({ feature: feat, bytes: b });
        }
      }
      if (decoded.pfr && typeof decoded.pfr === "object") {
        for (const [feat, rawStr] of Object.entries(decoded.pfr)) {
          const b = feat.length + String(rawStr || "").length;
          featBytes += b;
          featRows++;
          featureSizes.push({ feature: feat, bytes: b });
        }
      }
      if (featRows > 0) {
        tables[tbl] = { rows: featRows, bytes: featBytes };
        totalApprox += featBytes;
      }
      continue;
    }
    const entry = childMap[tbl];
    if (!entry) continue;
    const rows = Array.isArray(entry) ? entry.length : Array.isArray(entry.r) ? entry.r.length : 0;
    if (rows === 0) continue;
    const b = JSON.stringify(entry).length;
    tables[tbl] = { rows, bytes: b };
    totalApprox += b;
    if (tbl === "player_feature_state") {
      if (Array.isArray(entry)) {
        for (const r of entry) {
          const feat = String(r?.feature || "");
          if (feat) featureSizes.push({ feature: feat, bytes: feat.length + String(r?.data_json || "").length });
        }
      } else if (Array.isArray(entry.c) && Array.isArray(entry.r)) {
        const fi = entry.c.indexOf("feature");
        const di = entry.c.indexOf("data_json");
        if (fi >= 0 && di >= 0) {
          for (const r of entry.r) {
            const feat = String(r?.[fi] || "");
            if (feat) featureSizes.push({ feature: feat, bytes: feat.length + String(r?.[di] || "").length });
          }
        }
      }
    }
  }
  featureSizes.sort((a, b) => b.bytes - a.bytes);
  return {
    rawBytes: totalApprox,
    tables,
    topFeatures: featureSizes.slice(0, 8),
  };
}

export function hydratePlayerSnapshotSync(conn, snapshotRow, opts = {}) {
  if (!snapshotRow || !snapshotRow.player_id || !snapshotRow.state_blob) return false;
  let buf;
  let rawBuf;
  let jsonStr;
  let decoded;
  try {
    buf = Buffer.from(snapshotRow.state_blob, "base64");
    rawBuf = zlib.inflateRawSync(buf);
    jsonStr = rawBuf.toString("utf8");
    decoded = JSON.parse(jsonStr);
  } catch (err) {
    console.warn(`[PlayerSnapshot] Corrupt snapshot blob for ${snapshotRow.player_id}:`, err?.message || err);
    return false;
  }
  if (!decoded || !decoded.p || typeof decoded.p !== "object" || Array.isArray(decoded.p)) return false;
  const expectedHash = String(snapshotRow.state_hash || "").trim();
  if (expectedHash && /^[0-9a-f]{16}$/i.test(expectedHash)) {
    const computedHash = crypto.createHash("sha1").update(jsonStr).digest("hex").slice(0, 16);
    if (computedHash.toLowerCase() !== expectedHash.toLowerCase()) {
      console.warn(`[PlayerSnapshot] State hash mismatch for ${snapshotRow.player_id} (expected ${expectedHash}, got ${computedHash}); skipping overwrite.`);
      return false;
    }
  }
  const ok = applyDecodedSnapshotToLocalSqlite(conn, String(snapshotRow.player_id), decoded, opts);
  if (ok && opts.onDecodedProfile) {
    try {
      const rawBytes = rawBuf.length;
      if (!opts.shouldProfile || opts.shouldProfile(rawBytes)) {
        const prof = profileDecodedSnapshot(decoded);
        if (prof) {
          prof.rawBytes = rawBytes;
          prof.compressedBytes = buf.length;
          opts.onDecodedProfile(prof);
        }
      }
    } catch { /* ignore */ }
  }
  return ok;
}

/**
 * Pure read-only Turso fetch for a single legacy player across all 10 tables.
 * Fetches `players` + page 1 of all 9 child tables in ONE batched HTTP request,
 * then paginates only child tables that actually exceed their page size.
 */
export async function fetchSingleLegacyPlayerFromTurso(turso, playerId) {
  const pid = String(playerId || "").trim();
  if (!turso || !pid || pid.startsWith("__")) return { ok: false, heroCount: 0, rowCount: 0, fetchedTables: null };

  const perTablePage = {
    player_feature_state: 150,
    player_heroes: 800,
    player_equips: 800,
    player_treasures: 800,
  };

  // 1. Single batched HTTP round-trip: `players` + page 1 of all 9 child tables
  const firstBatch = [
    { sql: "SELECT * FROM players WHERE player_id = ? LIMIT 1", params: [pid] },
    ...PLAYER_CHILD_TABLES.map((tbl) => ({
      sql: `SELECT rowid AS "__sync_rowid", * FROM "${tbl}" WHERE player_id = ? AND rowid > 0 ORDER BY rowid ASC LIMIT ?`,
      params: [pid, perTablePage[tbl] || 1500],
    })),
  ];
  const firstResults = await turso.executeBatch(firstBatch, { timeoutMs: 25_000, retries: 3 });
  const pRes = firstResults?.[0];
  const pRows = pRes?.rows || [];
  if (pRows.length === 0) return { ok: false, heroCount: 0, rowCount: 0, fetchedTables: null };
  const pCols = pRes?.cols?.length ? pRes.cols : Object.keys(pRows[0]);

  const fetchedTables = new Map();
  fetchedTables.set("players", { cols: pCols, rows: pRows });
  let totalRows = pRows.length;

  // 2. Collect page 1 results and paginate ONLY tables that filled their first page
  for (let i = 0; i < PLAYER_CHILD_TABLES.length; i++) {
    const tbl = PLAYER_CHILD_TABLES[i];
    const pageSize = perTablePage[tbl] || 1500;
    const tRes = firstResults?.[i + 1];
    const firstRows = tRes?.rows || [];
    let cols = tRes?.cols?.length ? tRes.cols.filter((c) => c !== "__sync_rowid") : [];
    const allRows = [];
    let lastRowId = 0;
    for (const r of firstRows) {
      allRows.push(r);
      const rid = Number(r.__sync_rowid);
      if (Number.isFinite(rid) && rid > lastRowId) lastRowId = rid;
    }

    let needMore = firstRows.length >= pageSize && lastRowId > 0;
    while (needMore) {
      const [nextRes] = await turso.executeBatch(
        [
          {
            sql: `SELECT rowid AS "__sync_rowid", * FROM "${tbl}" WHERE player_id = ? AND rowid > ? ORDER BY rowid ASC LIMIT ?`,
            params: [pid, lastRowId, pageSize],
          },
        ],
        { timeoutMs: 25_000, retries: 3 }
      );
      const rows = nextRes?.rows || [];
      if (cols.length === 0 && nextRes?.cols?.length) {
        cols = nextRes.cols.filter((c) => c !== "__sync_rowid");
      }
      if (rows.length === 0) break;
      let prevRowId = lastRowId;
      for (const r of rows) {
        allRows.push(r);
        const rid = Number(r.__sync_rowid);
        if (Number.isFinite(rid) && rid > lastRowId) lastRowId = rid;
      }
      if (rows.length < pageSize || lastRowId <= prevRowId) break;
    }

    fetchedTables.set(tbl, { cols, rows: allRows });
    totalRows += allRows.length;
  }

  const heroCount = fetchedTables.get("player_heroes")?.rows?.length || 0;
  return { ok: true, heroCount, rowCount: totalRows, fetchedTables };
}

/**
 * Synchronously applies a pre-fetched 10-table legacy player payload into local RAM SQLite
 * inside an atomic transaction or SAVEPOINT so partial failures NEVER create zombie rows.
 */
export function applyLegacyPlayerToLocalSqlite(conn, playerId, fetchedTables, { useTransaction = true } = {}) {
  const pid = String(playerId || "").trim();
  if (!conn || !fetchedTables || !pid || pid.startsWith("__")) return false;
  const pEntry = fetchedTables.get("players");
  if (!pEntry || !Array.isArray(pEntry.rows) || pEntry.rows.length === 0) return false;

  const spName = "sp_legacy_hydrate";
  if (useTransaction) {
    if (typeof conn.begin === "function") conn.begin();
    else conn.exec("BEGIN");
  } else {
    conn.execute(`SAVEPOINT ${spName}`);
  }
  try {
    for (const tbl of PLAYER_ALL_TABLES) {
      const entry = fetchedTables.get(tbl);
      if (tbl !== "players") {
        conn.execute(`DELETE FROM "${tbl}" WHERE player_id = ?`, [pid]);
      }
      if (!entry || entry.rows.length === 0 || entry.cols.length === 0) continue;
      const allowedCols = getLocalTableColumns(conn, tbl);
      if (allowedCols.length === 0) continue;
      const allowedSet = new Set(allowedCols);
      const validCols = entry.cols.filter((c) => allowedSet.has(c));
      if (validCols.length === 0) continue;
      const colList = validCols.map((c) => `"${c}"`).join(", ");
      const ph = validCols.map(() => "?").join(", ");
      insertHydratedRows(
        conn, tbl, `INSERT OR REPLACE INTO "${tbl}" (${colList}) VALUES (${ph})`, validCols,
        entry.rows.map((r) => validCols.map((c) => (r[c] === undefined ? null : r[c]))),
        pid
      );
    }
    if (useTransaction) {
      if (typeof conn.commit === "function") conn.commit();
      else conn.exec("COMMIT");
    } else {
      conn.execute(`RELEASE SAVEPOINT ${spName}`);
    }
    return true;
  } catch (err) {
    if (useTransaction) {
      try {
        if (typeof conn.rollback === "function") conn.rollback();
        else conn.exec("ROLLBACK");
      } catch {}
    } else {
      try {
        conn.execute(`ROLLBACK TO SAVEPOINT ${spName}`);
        conn.execute(`RELEASE SAVEPOINT ${spName}`);
      } catch {}
    }
    throw err;
  }
}

/**
 * Safely hydrates a single legacy player (who has no row in `player_snapshots` yet) from
 * Turso's 10 relational tables using bounded keyset pagination (`rowid > ? LIMIT pageSize`)
 * and an atomic SAVEPOINT / transaction so a partial failure NEVER leaves a zombie `players`
 * row with 0 heroes/slots/chapters in local RAM SQLite.
 */
export async function hydrateSingleLegacyPlayerFromTurso(conn, turso, playerId, { useTransaction = true } = {}) {
  const fetched = await fetchSingleLegacyPlayerFromTurso(turso, playerId);
  if (!fetched.ok || !fetched.fetchedTables) {
    return { ok: false, heroCount: 0, rowCount: 0 };
  }
  applyLegacyPlayerToLocalSqlite(conn, playerId, fetched.fetchedTables, { useTransaction });
  return { ok: true, heroCount: fetched.heroCount, rowCount: fetched.rowCount };
}

/**
 * Detects a zombie/corrupted snapshot (e.g., an established player with lv >= 10 whose
 * snapshot has <= 1 hero & empty slots 2..6, or lv >= 50 reset to Ch.1 with <= 5 heroes
 * due to an earlier partial boot load) and safely restores missing heroes/slots/equips/
 * treasures/goods/chapters/nodes from Turso's intact legacy relational tables while keeping
 * the highest player lv/vip/fap/gold/diamond and merging `player_feature_state`.
 */
export async function repairCorruptedSnapshotFromLegacyIfNeeded(conn, turso, playerId, { useTransaction = true } = {}) {
  const pid = String(playerId || "").trim();
  if (!conn || !turso || !pid || pid.startsWith("__")) return { repaired: false };

  const pRow = conn
    .execute("SELECT is_new_player, lv, vip, fap, gold, diamond, hero_exp, hero_coin, pvp_coin, credit FROM players WHERE player_id = ? LIMIT 1", [pid])
    .fetchone();
  if (!pRow || Number(pRow.is_new_player || 0) !== 0) return { repaired: false };
  const lv = Number(pRow.lv || 1);
  const vip = Number(pRow.vip || 0);
  if (lv < 10 && vip < 1) return { repaired: false };

  const heroCnt = Number(conn.execute("SELECT COUNT(*) AS c FROM player_heroes WHERE player_id = ?", [pid]).fetchone()?.c || 0);
  const filledExtraSlots = Number(
    conn
      .execute(
        "SELECT COUNT(*) AS c FROM player_slots WHERE player_id = ? AND slot_id >= 2 AND TRIM(COALESCE(hero_id, '')) != ''",
        [pid]
      )
      .fetchone()?.c || 0
  );
  const maxChapter = Number(
    conn.execute("SELECT COALESCE(MAX(chapter_id), 0) AS m FROM player_chapters WHERE player_id = ?", [pid]).fetchone()?.m || 0
  );

  const isSevereHeroWipe = heroCnt <= 1 && filledExtraSlots === 0;
  const isHighLvChapterWipe = lv >= 50 && maxChapter <= 1 && heroCnt <= 5 && filledExtraSlots <= 2;
  if (!isSevereHeroWipe && !isHighLvChapterWipe) return { repaired: false };

  // Cheap 1-batch check against Turso legacy tables (only runs for anomalous accounts!)
  let legacyHeroCnt = 0;
  let legacyMaxChapter = 0;
  try {
    const [chkH, chkC] = await turso.executeBatch(
      [
        { sql: "SELECT COUNT(*) AS c FROM player_heroes WHERE player_id = ?", params: [pid] },
        { sql: "SELECT COALESCE(MAX(chapter_id), 0) AS m FROM player_chapters WHERE player_id = ?", params: [pid] },
      ],
      { timeoutMs: 10_000, retries: 1 }
    );
    legacyHeroCnt = Number(chkH?.rows?.[0]?.c || 0);
    legacyMaxChapter = Number(chkC?.rows?.[0]?.m || 0);
  } catch {
    return { repaired: false };
  }

  const shouldRestore = isSevereHeroWipe
    ? legacyHeroCnt > Math.max(1, heroCnt)
    : (legacyMaxChapter >= 3 && legacyHeroCnt > heroCnt) || legacyHeroCnt >= heroCnt + 5;
  if (!shouldRestore) return { repaired: false };

  // Fetch legacy payload from Turso BEFORE mutating local SQLite so we snapshot fresh RAM values synchronously
  const fetched = await fetchSingleLegacyPlayerFromTurso(turso, pid);
  if (!fetched.ok || !fetched.fetchedTables || fetched.heroCount <= heroCnt) return { repaired: false };

  const freshPRow = conn
    .execute("SELECT lv, vip, fap, gold, diamond, hero_exp, hero_coin, pvp_coin, credit FROM players WHERE player_id = ? LIMIT 1", [pid])
    .fetchone() || pRow;
  const prevFeatRows = conn.execute("SELECT feature, data_json FROM player_feature_state WHERE player_id = ?", [pid]).fetchall();
  const prevFeatMap = new Map(prevFeatRows.map((r) => [String(r.feature), String(r.data_json || "{}")]));

  applyLegacyPlayerToLocalSqlite(conn, pid, fetched.fetchedTables, { useTransaction });
  const restored = { ok: true, heroCount: fetched.heroCount, rowCount: fetched.rowCount };

  // Keep highest lv/vip/fap/currencies & merge back any newer feature_state keys that aren't in legacy
  const spName = "sp_legacy_merge";
  if (useTransaction) {
    if (typeof conn.begin === "function") conn.begin();
    else conn.exec("BEGIN");
  } else {
    conn.execute(`SAVEPOINT ${spName}`);
  }
  try {
    conn.execute(
      `UPDATE players
       SET lv = MAX(COALESCE(lv, 1), ?),
           vip = MAX(COALESCE(vip, 0), ?),
           fap = MAX(COALESCE(fap, 0), ?),
           gold = MAX(COALESCE(gold, 0), ?),
           diamond = MAX(COALESCE(diamond, 0), ?),
           hero_exp = MAX(COALESCE(hero_exp, 0), ?),
           hero_coin = MAX(COALESCE(hero_coin, 0), ?),
           pvp_coin = MAX(COALESCE(pvp_coin, 0), ?),
           credit = MAX(COALESCE(credit, 0), ?)
       WHERE player_id = ?`,
      [
        Number(freshPRow.lv || 1),
        Number(freshPRow.vip || 0),
        Number(freshPRow.fap || 0),
        Number(freshPRow.gold || 0),
        Number(freshPRow.diamond || 0),
        Number(freshPRow.hero_exp || 0),
        Number(freshPRow.hero_coin || 0),
        Number(freshPRow.pvp_coin || 0),
        Number(freshPRow.credit || 0),
        pid,
      ]
    );
    const restoredFeats = new Set(
      conn.execute("SELECT feature FROM player_feature_state WHERE player_id = ?", [pid]).fetchall().map((r) => String(r.feature))
    );
    for (const [feat, dataJson] of prevFeatMap.entries()) {
      if (!restoredFeats.has(feat)) {
        conn.execute(
          "INSERT OR IGNORE INTO player_feature_state (player_id, feature, data_json) VALUES (?, ?, ?)",
          [pid, feat, dataJson]
        );
      }
    }
    if (useTransaction) {
      if (typeof conn.commit === "function") conn.commit();
      else conn.exec("COMMIT");
    } else {
      conn.execute(`RELEASE SAVEPOINT ${spName}`);
    }
  } catch (mergeErr) {
    if (useTransaction) {
      try {
        if (typeof conn.rollback === "function") conn.rollback();
        else conn.exec("ROLLBACK");
      } catch {}
    } else {
      try {
        conn.execute(`ROLLBACK TO SAVEPOINT ${spName}`);
        conn.execute(`RELEASE SAVEPOINT ${spName}`);
      } catch {}
    }
    throw mergeErr;
  }

  console.log(
    `[PlayerSnapshot Auto-Recovery] Restored player=${pid} from Turso legacy tables (heroes: ${heroCnt} -> ${restored.heroCount}, rows=${restored.rowCount})`
  );
  return { repaired: true, prevHeroes: heroCnt, restoredHeroes: restored.heroCount };
}

// =========================================================================
// CONSERVATIVE SQL WRITE PARTITIONER (100% Zero Data Loss Guarantee)
// =========================================================================

function countQMarks(str) {
  let n = 0;
  let inStr = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    if (ch === 39) {
      if (inStr && str.charCodeAt(i + 1) === 39) {
        i++;
        continue;
      }
      inStr = !inStr;
      continue;
    }
    if (!inStr && ch === 63) n++;
  }
  return n;
}

function extractPlayerIdFromSql(sql, params, table, op, { conn, contextPlayerId, singlePlayerContext } = {}) {
  const p = Array.isArray(params) ? params : [];

  // 1. Explicit `WHERE ... player_id = ?` or `AND player_id = ?`
  const whereMatch = /\bwhere\b/i.exec(sql);
  if (whereMatch) {
    const whereIdx = whereMatch.index;
    const afterWhere = sql.slice(whereIdx);
    const pidParamMatch = /\bplayer_id\s*=\s*\?/i.exec(afterWhere);
    if (pidParamMatch) {
      const qBefore = countQMarks(sql.slice(0, whereIdx + pidParamMatch.index));
      const val = p[qBefore];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return String(val).trim();
      }
    }
    const pidLitMatch = /\bplayer_id\s*=\s*'([^']+)'/i.exec(afterWhere);
    if (pidLitMatch && pidLitMatch[1]) {
      return pidLitMatch[1].trim();
    }
  }

  // 2. `INSERT [OR REPLACE|OR IGNORE] INTO tbl (col1, col2, ...) VALUES (...)`
  if (op === "insert") {
    const colListMatch = new RegExp(
      `^\\s*insert\\s+(?:or\\s+(?:replace|ignore)\\s+)?into\\s+"?${table}"?\\s*\\(([^)]+)\\)\\s*values\\s*\\(`,
      "i"
    ).exec(sql);
    if (colListMatch) {
      const cols = colListMatch[1]
        .split(",")
        .map((c) => c.trim().replace(/^["`]|["`]$/g, "").toLowerCase());
      const pidColIdx = cols.indexOf("player_id");
      if (pidColIdx >= 0) {
        // Parse VALUES(...) top-level tokens up to pidColIdx
        const valuesPart = sql.slice(colListMatch.index + colListMatch[0].length);
        let qCount = 0;
        let colCursor = 0;
        let inStr = false;
        let parenDepth = 0;
        let tokStart = 0;
        for (let i = 0; i < valuesPart.length; i++) {
          const ch = valuesPart[i];
          if (ch === "'" && valuesPart[i - 1] !== "\\") {
            inStr = !inStr;
            continue;
          }
          if (inStr) continue;
          if (ch === "(") {
            parenDepth++;
            continue;
          }
          if (ch === ")") {
            if (parenDepth === 0) {
              const tok = valuesPart.slice(tokStart, i).trim();
              if (colCursor === pidColIdx) {
                if (tok === "?") {
                  const val = p[qCount];
                  return val !== undefined && val !== null ? String(val).trim() : null;
                }
                const lit = /^'([^']+)'$/.exec(tok);
                return lit ? lit[1].trim() : null;
              }
              break;
            }
            parenDepth--;
            continue;
          }
          if (ch === "," && parenDepth === 0) {
            const tok = valuesPart.slice(tokStart, i).trim();
            if (colCursor === pidColIdx) {
              if (tok === "?") {
                const val = p[qCount];
                return val !== undefined && val !== null ? String(val).trim() : null;
              }
              const lit = /^'([^']+)'$/.exec(tok);
              return lit ? lit[1].trim() : null;
            }
            qCount += countQMarks(tok);
            colCursor++;
            tokStart = i + 1;
          }
        }
      }
      return null;
    }

    // Positional `INSERT [OR REPLACE] INTO tbl VALUES (?, ?, ...)`
    const posMatch = new RegExp(
      `^\\s*insert\\s+(?:or\\s+(?:replace|ignore)\\s+)?into\\s+"?${table}"?\\s+values\\s*\\(`,
      "i"
    ).exec(sql);
    if (posMatch && Object.hasOwn(POSITIONAL_PID_INDEX, table)) {
      const idx = POSITIONAL_PID_INDEX[table];
      const val = p[idx];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        return String(val).trim();
      }
    }
    return null;
  }

  // 3. `UPDATE/DELETE` on `player_heroes|player_equips|player_treasures|player_goods` with `WHERE id = ?`
  if ((op === "update" || op === "delete") && ID_LOOKUP_TABLES.has(table) && whereMatch) {
    const whereIdx = whereMatch.index;
    const afterWhere = sql.slice(whereIdx);
    const idParamMatch = /\bid\s*=\s*\?/i.exec(afterWhere);
    if (idParamMatch) {
      const qBefore = countQMarks(sql.slice(0, whereIdx + idParamMatch.index));
      const rowId = p[qBefore];
      if (rowId !== undefined && rowId !== null && conn) {
        try {
          const hit = conn.execute(`SELECT player_id FROM "${table}" WHERE id = ? LIMIT 1`, [rowId]).fetchone();
          const foundPid = hit?.player_id ?? hit?.[0];
          if (foundPid) return String(foundPid).trim();
        } catch {
          // ignore lookup failure, fall through safely
        }
      }
      // For DELETE by id, the row is already removed from RAM SQLite; safe to attribute in single-player RPC context
      if (op === "delete" && singlePlayerContext && contextPlayerId && !String(contextPlayerId).startsWith("__")) {
        return String(contextPlayerId).trim();
      }
    }
  }

  return null;
}

function parseSqlTarget(sql) {
  const s = String(sql || "").trim();
  if (!s) return null;
  let m = /^insert\s+(?:or\s+(?:replace|ignore)\s+)?into\s+"?([a-zA-Z0-9_]+)"?/i.exec(s);
  if (m) return { op: "insert", table: m[1].toLowerCase() };
  m = /^replace\s+into\s+"?([a-zA-Z0-9_]+)"?/i.exec(s);
  if (m) return { op: "insert", table: m[1].toLowerCase() };
  m = /^update\s+(?:or\s+(?:replace|ignore)\s+)?"?([a-zA-Z0-9_]+)"?/i.exec(s);
  if (m) return { op: "update", table: m[1].toLowerCase() };
  m = /^delete\s+from\s+"?([a-zA-Z0-9_]+)"?/i.exec(s);
  if (m) return { op: "delete", table: m[1].toLowerCase() };
  return null;
}

export function partitionWritesForSnapshot(writes, opts = {}) {
  const passthroughWrites = [];
  const dirtyPlayerIds = new Set();
  const deletedPlayerIds = new Set();
  let sessionWritesSkipped = 0;
  let playerSqlCollapsed = 0;

  if (!Array.isArray(writes) || writes.length === 0) {
    return { passthroughWrites, dirtyPlayerIds, deletedPlayerIds, sessionWritesSkipped, playerSqlCollapsed };
  }

  const skipSessions = opts.skipSessions !== false;

  for (const w of writes) {
    const sql = String(w?.sql || "");
    const target = parseSqlTarget(sql);
    if (!target) {
      passthroughWrites.push(w);
      continue;
    }

    if (target.table === "sessions") {
      if (skipSessions) {
        sessionWritesSkipped++;
      } else {
        passthroughWrites.push(w);
      }
      continue;
    }

    if (!PLAYER_TABLE_SET.has(target.table)) {
      passthroughWrites.push(w);
      continue;
    }

    // Multi-row or `WHERE ... OR ...` or `WHERE ... IN (...)` queries on player tables:
    // if `player_id` cannot be uniquely pinned to a single player, pass through conservatively!
    const pid = extractPlayerIdFromSql(sql, w?.params, target.table, target.op, opts);
    if (isNonPlayerStateKey(pid)) {
      passthroughWrites.push(w);
      continue;
    }

    // Deleting a player row itself must delete both legacy row and snapshot row!
    if (target.table === "players" && target.op === "delete") {
      deletedPlayerIds.add(pid);
      dirtyPlayerIds.delete(pid);
      passthroughWrites.push(w);
      passthroughWrites.push({ sql: "DELETE FROM player_snapshots WHERE player_id = ?", params: [pid] });
      continue;
    }

    if (!deletedPlayerIds.has(pid)) {
      dirtyPlayerIds.add(pid);
      playerSqlCollapsed++;
    } else {
      passthroughWrites.push(w);
    }
  }

  return {
    passthroughWrites,
    dirtyPlayerIds,
    deletedPlayerIds,
    sessionWritesSkipped,
    playerSqlCollapsed,
  };
}

// =========================================================================
// RUNTIME CONFIG (Persisted in player_feature_state '__admin__' -> Turso)
// =========================================================================

export const SNAPSHOT_CONFIG_PID = "__admin__";
export const SNAPSHOT_CONFIG_FEATURE = "snapshot_runtime_cfg";

export const DEFAULT_SNAPSHOT_RUNTIME_CONFIG = Object.freeze({
  flushMode: "auto",           // "auto" | "manual"
  flushIntervalMs: 120_000,    // Manual flush interval (30s - 900s)
  idleFlushMs: 45_000,         // Manual idle flush (15s - 300s)
  autoMinFlushMs: 120_000,     // Auto min flush when load/quota is low
  autoMaxFlushMs: 300_000,     // Auto max flush when load/quota is high
  lazyMode: true,              // B.1: Boot hot subset + Lazy-Load + LRU
  bootHotLimit: 200,           // Hot players hydrated at boot (Top FAP + recent)
  maxRamPlayers: 400,          // Soft RAM cap before LRU eviction triggers
  idleEvictMs: 20 * 60 * 1000, // 20 min idle before eligible for LRU eviction
  stickyRouting: {             // B.2: Direct account-pinned Render/VPS routing
    enabled: false,
    sharedHubUrl: "",
    nodes: [],
  },
  overflowPolicy: {            // C.1: Overflow PC VPS auto-load-sharing policy
    enabled: true,
    tierBThreshold: 55,
    tierAThreshold: 75,
    peerMaxLoad: 80,
    vpsGuestSyncSec: 15,
    allowComputeOffload: true,
    allowGuestHandoff: true,
  },
});

function clampInt(val, min, max, fallback) {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeHttpUrl(raw) {
  const s = String(raw || "").trim().replace(/\/+$/, "");
  if (!s || !/^https?:\/\/[^\s/]+/i.test(s)) return "";
  return s;
}

export function normalizeSnapshotRuntimeConfig(raw = {}, base = DEFAULT_SNAPSHOT_RUNTIME_CONFIG) {
  const src = raw && typeof raw === "object" ? raw : {};
  const b = base && typeof base === "object" ? base : DEFAULT_SNAPSHOT_RUNTIME_CONFIG;
  const flushMode = String(src.flushMode ?? b.flushMode ?? "auto").toLowerCase() === "manual" ? "manual" : "auto";
  const flushIntervalMs = clampInt(
    src.flushIntervalMs ?? (src.flushIntervalSec !== undefined ? Number(src.flushIntervalSec) * 1000 : undefined),
    20_000,
    900_000,
    b.flushIntervalMs ?? 120_000
  );
  const idleFlushMs = clampInt(
    src.idleFlushMs ?? (src.idleFlushSec !== undefined ? Number(src.idleFlushSec) * 1000 : undefined),
    10_000,
    300_000,
    b.idleFlushMs ?? 45_000
  );
  const autoMinFlushMs = clampInt(
    src.autoMinFlushMs ?? (src.autoMinFlushSec !== undefined ? Number(src.autoMinFlushSec) * 1000 : undefined),
    20_000,
    600_000,
    b.autoMinFlushMs ?? 120_000
  );
  const autoMaxFlushMs = clampInt(
    src.autoMaxFlushMs ?? (src.autoMaxFlushSec !== undefined ? Number(src.autoMaxFlushSec) * 1000 : undefined),
    Math.max(autoMinFlushMs, 60_000),
    900_000,
    Math.max(autoMinFlushMs, b.autoMaxFlushMs ?? 300_000)
  );
  const lazyMode = src.lazyMode !== undefined ? Boolean(src.lazyMode) : Boolean(b.lazyMode ?? true);
  const bootHotLimit = clampInt(src.bootHotLimit, 20, 2000, b.bootHotLimit ?? 200);
  const maxRamPlayers = clampInt(src.maxRamPlayers, Math.max(50, bootHotLimit), 5000, Math.max(bootHotLimit, b.maxRamPlayers ?? 400));
  const idleEvictMs = clampInt(
    src.idleEvictMs ?? (src.idleEvictMin !== undefined ? Number(src.idleEvictMin) * 60_000 : undefined),
    3 * 60_000,
    180 * 60_000,
    b.idleEvictMs ?? 20 * 60_000
  );

  const rawSr = src.stickyRouting && typeof src.stickyRouting === "object"
    ? src.stickyRouting
    : (b.stickyRouting || DEFAULT_SNAPSHOT_RUNTIME_CONFIG.stickyRouting);
  const rawNodes = Array.isArray(rawSr.nodes) ? rawSr.nodes : [];
  const seenIds = new Set();
  const nodes = [];
  for (let i = 0; i < rawNodes.length && nodes.length < 16; i++) {
    const n = rawNodes[i];
    if (!n || typeof n !== "object") continue;
    const url = normalizeHttpUrl(n.url);
    if (!url) continue;
    const id = String(n.id || `node-${i + 1}`).trim().slice(0, 48);
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    nodes.push({
      id,
      url,
      weight: clampInt(n.weight, 1, 1000, 50),
      maxLoad: clampInt(n.maxLoad, 20, 99, 75),
      role: (() => {
        const r = String(n.role || "worker").toLowerCase();
        if (r === "hub") return "hub";
        if (r === "overflow") return "overflow";
        return "worker";
      })(),
    });
  }
  const stickyRouting = {
    enabled: Boolean(rawSr.enabled) && nodes.length > 0,
    sharedHubUrl: normalizeHttpUrl(rawSr.sharedHubUrl),
    nodes,
  };

  const rawOv = src.overflowPolicy && typeof src.overflowPolicy === "object"
    ? src.overflowPolicy
    : (b.overflowPolicy || DEFAULT_SNAPSHOT_RUNTIME_CONFIG.overflowPolicy);
  const ovTierB = clampInt(rawOv.tierBThreshold, 20, 95, b.overflowPolicy?.tierBThreshold ?? 55);
  const ovTierA = clampInt(rawOv.tierAThreshold, Math.max(ovTierB, 30), 98, Math.max(ovTierB, b.overflowPolicy?.tierAThreshold ?? 75));
  const overflowPolicy = {
    enabled: rawOv.enabled !== undefined ? Boolean(rawOv.enabled) : Boolean(b.overflowPolicy?.enabled ?? true),
    tierBThreshold: ovTierB,
    tierAThreshold: ovTierA,
    peerMaxLoad: clampInt(rawOv.peerMaxLoad, 20, 95, b.overflowPolicy?.peerMaxLoad ?? 80),
    vpsGuestSyncSec: clampInt(rawOv.vpsGuestSyncSec, 5, 180, b.overflowPolicy?.vpsGuestSyncSec ?? 15),
    allowComputeOffload: rawOv.allowComputeOffload !== undefined ? Boolean(rawOv.allowComputeOffload) : Boolean(b.overflowPolicy?.allowComputeOffload ?? true),
    allowGuestHandoff: rawOv.allowGuestHandoff !== undefined ? Boolean(rawOv.allowGuestHandoff) : Boolean(b.overflowPolicy?.allowGuestHandoff ?? true),
  };

  return {
    flushMode,
    flushIntervalMs,
    idleFlushMs,
    autoMinFlushMs,
    autoMaxFlushMs,
    lazyMode,
    bootHotLimit,
    maxRamPlayers,
    idleEvictMs,
    stickyRouting,
    overflowPolicy,
  };
}

export function loadSnapshotRuntimeConfig(conn) {
  try {
    const row = conn
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ? LIMIT 1", [
        SNAPSHOT_CONFIG_PID,
        SNAPSHOT_CONFIG_FEATURE,
      ])
      .fetchone();
    const raw = row?.data_json ?? row?.[0] ?? "";
    if (!raw) return normalizeSnapshotRuntimeConfig({});
    return normalizeSnapshotRuntimeConfig(JSON.parse(String(raw)));
  } catch {
    return normalizeSnapshotRuntimeConfig({});
  }
}

export function saveSnapshotRuntimeConfig(conn, rawCfg) {
  const normalized = normalizeSnapshotRuntimeConfig(rawCfg, loadSnapshotRuntimeConfig(conn));
  conn.execute(
    `INSERT INTO player_feature_state (player_id, feature, data_json)
     VALUES (?, ?, ?)
     ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
    [SNAPSHOT_CONFIG_PID, SNAPSHOT_CONFIG_FEATURE, JSON.stringify(normalized)]
  );
  return normalized;
}

// =========================================================================
// PLAYER SNAPSHOT COORDINATOR (Dirty Set + Adaptive/Manual Flush + Lazy LRU + Sticky Route)
// =========================================================================

export class PlayerSnapshotCoordinator {
  constructor({
    db,
    turso,
    withTursoWriteLock,
    mode = "primary",
    nodeId = "",
    flushIntervalMs = 120_000,
    idleFlushMs = 45_000,
    leaseTtlSec = 180,
    batchSize = 25,
    lazyMode = String(process.env.INU_LAZY_HYDRATE ?? "1") !== "0",
    bootHotLimit = Number(process.env.INU_BOOT_HOT_PLAYERS || 200),
    maxRamPlayers = Number(process.env.INU_MAX_RAM_PLAYERS || 400),
    idleEvictMs = Number(process.env.INU_PLAYER_IDLE_EVICT_MS || 20 * 60 * 1000),
    getRuntimePressure = null,
    getActiveOnlineIds = null,
    compactPlayerFn = null,
    isLoanedOut = null,
  }) {
    this.db = db;
    this.turso = turso;
    this.withTursoWriteLock = withTursoWriteLock || ((fn) => fn());
    this.mode = String(mode || "primary").toLowerCase(); // "primary" | "legacy"
    this.nodeId =
      String(nodeId || "").trim() ||
      process.env.INU_NODE_ID ||
      process.env.RENDER_INSTANCE_ID ||
      process.env.HOSTNAME ||
      "node-primary";
    this.leaseTtlSec = Math.max(30, Math.trunc(Number(leaseTtlSec) || 180));
    this.batchSize = Math.max(1, Math.min(80, Math.trunc(Number(batchSize) || 25)));
    this.getRuntimePressure = typeof getRuntimePressure === "function" ? getRuntimePressure : null;
    this.getActiveOnlineIds = typeof getActiveOnlineIds === "function" ? getActiveOnlineIds : null;
    this.compactPlayerFn = typeof compactPlayerFn === "function" ? compactPlayerFn : null;
    this.isLoanedOut = typeof isLoanedOut === "function" ? isLoanedOut : () => false;

    this.runtimeConfig = normalizeSnapshotRuntimeConfig({
      flushMode: String(process.env.INU_SNAPSHOT_FLUSH_MODE || "auto"),
      flushIntervalMs: Math.max(20_000, Math.trunc(Number(flushIntervalMs) || 120_000)),
      idleFlushMs: Math.max(10_000, Math.trunc(Number(idleFlushMs) || 45_000)),
      autoMinFlushMs: Number(process.env.INU_SNAPSHOT_AUTO_MIN_MS || flushIntervalMs || 120_000),
      autoMaxFlushMs: Number(process.env.INU_SNAPSHOT_AUTO_MAX_MS || 300_000),
      lazyMode: Boolean(lazyMode),
      bootHotLimit,
      maxRamPlayers,
      idleEvictMs,
    });
    this.flushIntervalMs = this.runtimeConfig.flushIntervalMs;
    this.idleFlushMs = this.runtimeConfig.idleFlushMs;
    this.effectiveFlushIntervalMs = this.flushIntervalMs;
    this.effectiveIdleFlushMs = this.idleFlushMs;
    this.adaptiveReason = this.runtimeConfig.flushMode === "manual" ? "manual" : "auto:low";

    // playerId -> { firstDirtyAt, lastDirtyAt, critical }
    this.dirtyPlayers = new Map();
    // playerId -> { hash, version, ownerNode, leaseUntil }
    this.flushedMeta = new Map();
    // B.1 Lazy-Load LRU: playerId -> { lastAccessAt, pinned, hydratedAt }
    this.loadedPlayers = new Map();
    this.inFlightLoads = new Map();
    this.mutationGen = new Map();
    this.inFlightFlushByPlayer = new Set();
    this.deletedPlayers = new Set();
    this._lastAccountHydrationError = null;
    this.lastEvictCheckAt = 0;

    this.timer = null;
    this.flushing = false;
    this.evicting = false;
    this.evictionHolds = 0;
    this.shuttingDown = false;
    this.writesPaused = false; // mất kết nối kho dữ liệu: giữ nguyên hồ sơ chưa lưu trong bộ nhớ, chờ có lại khoá

    this.stats = {
      mode: this.mode,
      nodeId: this.nodeId,
      flushMode: this.runtimeConfig.flushMode,
      flushIntervalMs: this.flushIntervalMs,
      idleFlushMs: this.idleFlushMs,
      effectiveFlushIntervalMs: this.effectiveFlushIntervalMs,
      effectiveIdleFlushMs: this.effectiveIdleFlushMs,
      adaptiveReason: this.adaptiveReason,
      lazyMode: this.runtimeConfig.lazyMode,
      bootHotLimit: this.runtimeConfig.bootHotLimit,
      maxRamPlayers: this.runtimeConfig.maxRamPlayers,
      idleEvictMs: this.runtimeConfig.idleEvictMs,
      totalSnapshotsOnTurso: 0,
      hydratedFromSnapshots: 0,
      lazyLoads: 0,
      lazyAccountLookups: 0,
      lruEvictions: 0,
      stickyRoutesServed: 0,
      sessionWritesSkipped: 0,
      playerSqlCollapsed: 0,
      passthroughSql: 0,
      snapshotFlushes: 0,
      snapshotBatches: 0,
      hashSkipped: 0,
      rawBytesTotal: 0,
      compressedBytesTotal: 0,
      flushErrors: 0,
      staleFlushRejects: 0,
      lastFlushAt: 0,
      largestProfile: null,
      compactionStats: {
        playersCompacted: 0,
        totalRowsRemoved: 0,
        removedByKind: {},
      },
    };
  }

  isEnabled() {
    return Boolean(this.turso && this.mode === "primary");
  }

  getRuntimeConfig() {
    return {
      ...this.runtimeConfig,
      stickyRouting: {
        ...this.runtimeConfig.stickyRouting,
        nodes: (this.runtimeConfig.stickyRouting?.nodes || []).map((n) => ({ ...n })),
      },
      overflowPolicy: {
        ...(DEFAULT_SNAPSHOT_RUNTIME_CONFIG.overflowPolicy),
        ...(this.runtimeConfig.overflowPolicy || {}),
      },
    };
  }

  applyRuntimeConfig(rawCfg) {
    this.runtimeConfig = normalizeSnapshotRuntimeConfig(rawCfg, this.runtimeConfig);
    this.flushIntervalMs = this.runtimeConfig.flushIntervalMs;
    this.idleFlushMs = this.runtimeConfig.idleFlushMs;
    this.recomputeEffectiveFlushIntervals();
    this.stats.flushMode = this.runtimeConfig.flushMode;
    this.stats.flushIntervalMs = this.flushIntervalMs;
    this.stats.idleFlushMs = this.idleFlushMs;
    this.stats.lazyMode = this.runtimeConfig.lazyMode;
    this.stats.bootHotLimit = this.runtimeConfig.bootHotLimit;
    this.stats.maxRamPlayers = this.runtimeConfig.maxRamPlayers;
    this.stats.idleEvictMs = this.runtimeConfig.idleEvictMs;
    return this.getRuntimeConfig();
  }

  recomputeEffectiveFlushIntervals() {
    const cfg = this.runtimeConfig;
    if (cfg.flushMode === "manual") {
      this.effectiveFlushIntervalMs = cfg.flushIntervalMs;
      this.effectiveIdleFlushMs = cfg.idleFlushMs;
      this.adaptiveReason = "manual";
      this.stats.effectiveFlushIntervalMs = this.effectiveFlushIntervalMs;
      this.stats.effectiveIdleFlushMs = this.effectiveIdleFlushMs;
      this.stats.adaptiveReason = this.adaptiveReason;
      return { flushIntervalMs: this.effectiveFlushIntervalMs, idleFlushMs: this.effectiveIdleFlushMs, reason: this.adaptiveReason };
    }
    const p = this.getRuntimePressure ? (this.getRuntimePressure() || {}) : {};
    const dirtyCount = this.dirtyPlayers.size;
    const activeOnline = Math.max(0, Number(p.activeOnline) || 0);
    const cpuPct = Math.max(0, Number(p.cpuPct) || 0);
    const writeQuotaPct = Math.max(0, Number(p.writeQuotaPct) || 0);

    // Compute normalized load pressure 0..1 across dirty queue, online CCU, CPU, and Turso write quota
    const rDirty = Math.max(0, Math.min(1, (dirtyCount - 10) / 30));
    const rOnline = Math.max(0, Math.min(1, (activeOnline - 20) / 60));
    const rCpu = Math.max(0, Math.min(1, (cpuPct - 50) / 25));
    const rQuota = Math.max(0, Math.min(1, (writeQuotaPct - 40) / 30));
    const pressure = Math.max(rDirty, rOnline, rCpu, rQuota);

    const minMs = cfg.autoMinFlushMs;
    const maxMs = Math.max(minMs, cfg.autoMaxFlushMs);
    const rawFlush = minMs + (maxMs - minMs) * pressure;
    // Round to nearest 5 seconds for clean display
    const effFlush = Math.max(minMs, Math.min(maxMs, Math.round(rawFlush / 5000) * 5000));
    const minIdle = Math.min(cfg.idleFlushMs, Math.round(minMs * 0.4));
    const maxIdle = Math.max(minIdle, Math.min(120_000, Math.round(maxMs * 0.35)));
    const effIdle = Math.round((minIdle + (maxIdle - minIdle) * pressure) / 5000) * 5000;

    let reason = "auto:low";
    if (pressure >= 0.85) reason = rQuota >= 0.85 ? "auto:quota-high" : rCpu >= 0.85 ? "auto:cpu-high" : "auto:load-high";
    else if (pressure >= 0.25) reason = "auto:medium";

    this.effectiveFlushIntervalMs = effFlush;
    this.effectiveIdleFlushMs = Math.max(15_000, effIdle);
    this.adaptiveReason = reason;
    this.stats.effectiveFlushIntervalMs = this.effectiveFlushIntervalMs;
    this.stats.effectiveIdleFlushMs = this.effectiveIdleFlushMs;
    this.stats.adaptiveReason = this.adaptiveReason;
    return { flushIntervalMs: this.effectiveFlushIntervalMs, idleFlushMs: this.effectiveIdleFlushMs, reason };
  }

  setTotalSnapshotsOnTurso(count) {
    this.stats.totalSnapshotsOnTurso = Math.max(0, Math.trunc(Number(count) || 0));
  }

  markLoadedInRam(playerId, { pinned = false } = {}) {
    const pid = String(playerId || "").trim();
    if (isNonPlayerStateKey(pid)) return;
    const now = Date.now();
    const prev = this.loadedPlayers.get(pid);
    if (prev) {
      prev.lastAccessAt = now;
      if (pinned) prev.pinned = true;
    } else {
      this.loadedPlayers.set(pid, { lastAccessAt: now, pinned: Boolean(pinned), hydratedAt: now });
    }
  }

  touchPlayer(playerId) {
    const pid = String(playerId || "").trim();
    if (isNonPlayerStateKey(pid)) return;
    const entry = this.loadedPlayers.get(pid);
    if (entry) {
      entry.lastAccessAt = Date.now();
    } else {
      this.loadedPlayers.set(pid, { lastAccessAt: Date.now(), pinned: false, hydratedAt: Date.now() });
    }
  }

  isLoadedInRam(playerId) {
    const pid = String(playerId || "").trim();
    if (isNonPlayerStateKey(pid)) return true;
    return this.loadedPlayers.has(pid);
  }

  async ensurePlayerLoaded(playerId, { pin = false } = {}) {
    const pid = String(playerId || "").trim();
    if (isNonPlayerStateKey(pid)) return false;
    if (this.loadedPlayers.has(pid)) {
      let present = false;
      const vConn = this.db.getConnection();
      try {
        present = vConn.execute("SELECT 1 FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone();
      } finally {
        vConn.close();
      }
      if (present) {
        this.touchPlayer(pid);
        if (pin) this.loadedPlayers.get(pid).pinned = true;
        return true;
      }
      this.loadedPlayers.delete(pid);
    }

    // Fast check if player already exists in local SQLite (only trust if NOT a zombie row with 0 heroes)
    const chkConn = this.db.getConnection();
    try {
      const exists = chkConn.execute("SELECT is_new_player FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone();
      if (exists) {
        const isNew = Number(exists.is_new_player ?? 0);
        const hCnt = isNew === 0
          ? Number(chkConn.execute("SELECT COUNT(*) AS c FROM player_heroes WHERE player_id = ?", [pid]).fetchone()?.c || 0)
          : 1;
        if (hCnt > 0) {
          this.markLoadedInRam(pid, { pinned: pin });
          return true;
        }
      }
    } finally {
      chkConn.close();
    }

    if (!this.isEnabled()) return false;
    if (this.inFlightLoads.has(pid)) return await this.inFlightLoads.get(pid);

    const loadPromise = (async () => {
      this._lastPlayerLoadError = null;
      try {
        const [snapRes] = await this.turso.executeBatch(
          [
            {
              sql: `SELECT player_id, state_blob, state_hash, version, owner_node, lease_until, updated_at
                    FROM player_snapshots WHERE player_id = ? LIMIT 1`,
              params: [pid],
            },
          ],
          { timeoutMs: 10_000, retries: 2 }
        );
        const sr = snapRes?.rows?.[0];
        const wConn = this.db.getConnection();
        try {
          if (sr && sr.state_blob) {
            let decodedProfile = null;
            const ok = hydratePlayerSnapshotSync(wConn, sr, {
              useTransaction: true,
              shouldProfile: (rawBytes) => rawBytes >= (this.stats.largestProfile?.rawBytes || 0),
              onDecodedProfile: (prof) => { decodedProfile = prof; },
            });
            if (!ok) { this._lastPlayerLoadError = { pid, reason: "hydrate_returned_false", at: Date.now() }; return false; }
            let repaired = false;
            try {
              const rep = await repairCorruptedSnapshotFromLegacyIfNeeded(wConn, this.turso, pid, { useTransaction: true });
              if (rep?.repaired) {
                repaired = true;
                this.markDirty(pid, { critical: true });
              }
            } catch (err) { console.warn(`[PlayerSnapshot] Không sửa được hồ sơ từ bản cũ cho ${pid}:`, err?.message || err); }
            let compacted = false;
            if (this.compactPlayerFn) {
              try {
                const comp = this.compactPlayerFn(wConn, pid);
                if (comp && comp.changed) {
                  compacted = true;
                  this.recordCompaction(comp);
                  this.markDirty(pid, { critical: repaired });
                }
              } catch (err) { console.warn(`[PlayerSnapshot] Không gộp được túi đồ cho ${pid}:`, err?.message || err); }
            }
            this.recordHydratedMeta(sr.player_id, repaired ? "" : sr.state_hash, sr.version, (compacted || repaired) ? null : decodedProfile, {
              pinned: pin,
              ownerNode: sr.owner_node,
              leaseUntil: sr.lease_until,
            });
            this.stats.lazyLoads++;
            const verifyConn = this.db.getConnection();
            let present;
            try {
              present = verifyConn.execute("SELECT 1 FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone();
            } finally {
              verifyConn.close();
            }
            if (!present) {
              this._lastPlayerLoadError = { pid, reason: "row_missing_after_hydrate", at: Date.now() };
              this.loadedPlayers.delete(pid);
              return false;
            }
            return true;
          }

          // Fallback for legacy players who do not have a row in `player_snapshots` yet
          const leg = await hydrateSingleLegacyPlayerFromTurso(wConn, this.turso, pid, { useTransaction: true });
          if (!leg.ok) { this._lastPlayerLoadError = { pid, reason: "legacy_not_ok", at: Date.now() }; return false; }
          if (this.compactPlayerFn) {
            try {
              const comp = this.compactPlayerFn(wConn, pid);
              if (comp && comp.changed) this.recordCompaction(comp);
            } catch { /* non-fatal */ }
          }
          this.markLoadedInRam(pid, { pinned: pin });
          this.markDirty(pid, { critical: false });
          this.stats.lazyLoads++;
          const verifyConn = this.db.getConnection();
          let present;
          try {
            present = verifyConn.execute("SELECT 1 FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone();
          } finally {
            verifyConn.close();
          }
          if (!present) {
            this._lastPlayerLoadError = { pid, reason: "row_missing_after_hydrate", at: Date.now() };
            this.loadedPlayers.delete(pid);
            return false;
          }
          return true;
        } finally {
          wConn.close();
        }
      } catch (err) {
        console.warn(`[PlayerSnapshot] Lazy load failed for player=${pid}:`, err?.message || err);
        this._lastPlayerLoadError = { pid, reason: String(err?.message || err).slice(0, 400), at: Date.now() };
        return false;
      } finally {
        this.inFlightLoads.delete(pid);
      }
    })();

    this.inFlightLoads.set(pid, loadPromise);
    return await loadPromise;
  }

  async ensureAccountPlayersLoaded(accountId, { serverId = null } = {}) {
    const accId = String(accountId || "").trim();
    if (!accId || !this.isEnabled()) return 0;
    const srvNum = serverId !== null && serverId !== undefined && Number(serverId) > 0 ? Math.trunc(Number(serverId)) : null;

    // Fast check local RAM SQLite first (ignore zombie rows with 0 heroes!)
    const chkConn = this.db.getConnection();
    try {
      const localRows = srvNum
        ? chkConn.execute("SELECT player_id, is_new_player FROM players WHERE account_id = ? AND server_id = ?", [accId, srvNum]).fetchall()
        : chkConn.execute("SELECT player_id, is_new_player FROM players WHERE account_id = ?", [accId]).fetchall();
      const healthyLocal = [];
      for (const r of localRows) {
        const lpid = String(r.player_id ?? r[0]);
        const isNew = Number(r.is_new_player ?? 0);
        const hCnt = isNew === 0
          ? Number(chkConn.execute("SELECT COUNT(*) AS c FROM player_heroes WHERE player_id = ?", [lpid]).fetchone()?.c || 0)
          : 1;
        if (hCnt > 0) healthyLocal.push(lpid);
      }
      if (healthyLocal.length > 0 && healthyLocal.length === localRows.length) {
        for (const lpid of healthyLocal) this.markLoadedInRam(lpid);
        return healthyLocal.length;
      }
    } finally {
      chkConn.close();
    }

    try {
      this.stats.lazyAccountLookups++;
      const sql = srvNum
        ? `SELECT player_id, server_id, state_blob, state_hash, version, owner_node, lease_until, updated_at
           FROM player_snapshots WHERE account_id = ? AND server_id = ? LIMIT 10`
        : `SELECT player_id, server_id, state_blob, state_hash, version, owner_node, lease_until, updated_at
           FROM player_snapshots WHERE account_id = ? LIMIT 20`;
      const params = srvNum ? [accId, srvNum] : [accId];
      const [res] = await this.turso.executeBatch([{ sql, params }], { timeoutMs: 10_000, retries: 2 });
      const rows = res?.rows || [];
      const bestByGroup = new Map();
      for (let i = 0; i < rows.length; i++) {
        const sr = rows[i];
        const hasSrv = sr?.server_id !== undefined && sr?.server_id !== null && sr?.server_id !== "" && Number.isFinite(Number(sr.server_id));
        const groupKey = hasSrv ? `s:${Number(sr.server_id)}` : `u:${i}`;
        let decoded = null;
        if (sr?.state_blob) {
          try {
            decoded = decodeSnapshotBlobSync(sr.state_blob);
          } catch {
            decoded = null;
          }
        }
        const decodeOk = Boolean(decoded && typeof decoded === "object");
        const p = decodeOk && decoded.p && typeof decoded.p === "object" ? decoded.p : null;
        const rawIsNew = p?.is_new_player;
        const isNew = rawIsNew !== undefined && rawIsNew !== null && rawIsNew !== "" && Number(rawIsNew) === 0 ? 0 : 1;
        const rawLv = p?.lv;
        const lv = rawLv !== undefined && rawLv !== null && rawLv !== "" && Number.isFinite(Number(rawLv)) ? Number(rawLv) : 0;
        const pid = String(sr?.player_id || "");
        const cand = { sr, decodeOk, isNew, lv, pid };
        const prev = bestByGroup.get(groupKey);
        const isBetter =
          !prev ||
          (cand.decodeOk !== prev.decodeOk
            ? cand.decodeOk
            : cand.isNew !== prev.isNew
              ? cand.isNew < prev.isNew
              : cand.lv !== prev.lv
                ? cand.lv > prev.lv
                : cand.pid < prev.pid);
        if (isBetter) bestByGroup.set(groupKey, cand);
      }
      const candidateRows = Array.from(bestByGroup.values(), (c) => c.sr);
      let loaded = 0;
      const loadedPids = new Set();
      const expectedPids = new Set();
      const wConn = this.db.getConnection();
      try {
        for (const sr of candidateRows) {
          const rawPid = String(sr?.player_id || "").trim();
          if (rawPid && !rawPid.startsWith("__")) expectedPids.add(rawPid);
          if (!sr?.player_id || !sr?.state_blob) continue;
          const pid = String(sr.player_id);
          loadedPids.add(pid);
          if (this.loadedPlayers.has(pid) && wConn.execute('SELECT 1 FROM players WHERE player_id = ? LIMIT 1', [pid]).fetchone()) {
            this.touchPlayer(pid);
            loaded++;
            continue;
          }
          if (hydratePlayerSnapshotSync(wConn, sr, { useTransaction: true })) {
            let repaired = false;
            try {
              const rep = await repairCorruptedSnapshotFromLegacyIfNeeded(wConn, this.turso, pid, { useTransaction: true });
              if (rep?.repaired) {
                repaired = true;
                this.markDirty(pid, { critical: true });
              }
            } catch (err) { console.warn(`[PlayerSnapshot] Không sửa được hồ sơ từ bản cũ cho ${pid}:`, err?.message || err); }
            if (this.compactPlayerFn) {
              try {
                const comp = this.compactPlayerFn(wConn, pid);
                if (comp && comp.changed) {
                  this.recordCompaction(comp);
                  this.markDirty(pid, { critical: repaired });
                }
              } catch (err) { console.warn(`[PlayerSnapshot] Không gộp được túi đồ cho ${pid}:`, err?.message || err); }
            }
            this.recordHydratedMeta(pid, repaired ? "" : sr.state_hash, sr.version, null, {
              ownerNode: sr.owner_node,
              leaseUntil: sr.lease_until,
            });
            this.stats.lazyLoads++;
            loaded++;
          }
        }

        // Fallback: also hydrate any legacy players for this account who don't have a snapshot row on Turso yet!
        const legSql = srvNum
          ? "SELECT player_id FROM players WHERE account_id = ? AND server_id = ? LIMIT 10"
          : "SELECT player_id FROM players WHERE account_id = ? LIMIT 20";
        const [legRes] = await this.turso.executeBatch([{ sql: legSql, params }], { timeoutMs: 10_000, retries: 1 });
        for (const lr of (legRes?.rows || [])) {
          const lpid = String(lr?.player_id || "").trim();
          if (!lpid || lpid.startsWith("__")) continue;
          expectedPids.add(lpid);
          if (loadedPids.has(lpid)) continue;
          try {
            const hRes = await hydrateSingleLegacyPlayerFromTurso(wConn, this.turso, lpid, { useTransaction: true });
            if (hRes.ok) {
              if (this.compactPlayerFn) {
                try {
                  const comp = this.compactPlayerFn(wConn, lpid);
                  if (comp && comp.changed) this.recordCompaction(comp);
                } catch { /* non-fatal */ }
              }
              this.markLoadedInRam(lpid);
              this.markDirty(lpid, { critical: false });
              this.stats.lazyLoads++;
              loaded++;
            }
          } catch (legErr) {
            console.warn(`[PlayerSnapshot] Legacy fallback load failed for player=${lpid}:`, legErr?.message || legErr);
          }
        }
      } finally {
        wConn.close();
      }
      const expected = expectedPids.size;
      if (expected > 0 && loaded === 0) {
        const err = new Error('Turso has players for this account but none could be hydrated');
        console.warn(`[PlayerSnapshot] Lazy account load yielded 0/${expected} players for acc=${accId}:`, err.message);
        this._lastAccountHydrationError = { accountId: accId, error: err, at: Date.now() };
        return 0;
      }
      this._lastAccountHydrationError = null;
      return loaded;
    } catch (err) {
      console.warn(`[PlayerSnapshot] Lazy account load failed for acc=${accId}:`, err?.message || err);
      this._lastAccountHydrationError = { accountId: accId, error: err, at: Date.now() };
      return 0;
    }
  }

  async ensureAllPlayersLoaded({ concurrency = 4 } = {}) {
    if (!this.isEnabled() || !this.turso) {
      return { ok: true, total: this.loadedPlayers.size, loaded: 0, failed: [] };
    }

    // Giữ khóa chống evict trong lúc nạp toàn bộ người chơi
    this.evictionHolds += 1;
    try {
      const playerIds = [];
      let lastId = '';

      while (true) {
        const res = await this.turso.executeBatch(
          [{
            sql: 'SELECT player_id FROM player_snapshots WHERE player_id > ? ORDER BY player_id ASC LIMIT 1000',
            params: [lastId]
          }],
          { timeoutMs: 15000, retries: 2 }
        );
        const rows = Array.isArray(res) && res[0] && Array.isArray(res[0].rows) ? res[0].rows : [];
        if (rows.length === 0) break;

        const prevLastId = lastId;
        for (const row of rows) {
          const pid = row?.player_id != null ? String(row.player_id) : '';
          if (!pid) continue;
          lastId = pid;
          if (!isNonPlayerStateKey(pid)) {
            playerIds.push(pid);
          }
        }
        if (rows.length < 1000 || lastId === prevLastId) break;
      }

      const toLoad = playerIds.filter((pid) => !this.loadedPlayers.has(pid));
      let loaded = 0;
      const firstFailed = [];

      if (toLoad.length > 0) {
        const workerCount = Math.max(1, Math.min(Number(concurrency) || 4, toLoad.length));
        let cursor = 0;
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (cursor < toLoad.length) {
              const pid = toLoad[cursor++];
              try {
                const ok = await this.ensurePlayerLoaded(pid);
                if (ok) loaded += 1;
                else firstFailed.push(pid);
              } catch {
                firstFailed.push(pid);
              }
            }
          })
        );
      }

      // Thử nạp lại tuần tự một lần cho các ID bị lỗi
      const failed = [];
      for (const pid of firstFailed) {
        try {
          const ok = await this.ensurePlayerLoaded(pid);
          if (ok) loaded += 1;
          else failed.push(pid);
        } catch {
          failed.push(pid);
        }
      }

      return {
        ok: failed.length === 0,
        total: playerIds.length,
        loaded,
        failed
      };
    } catch (err) {
      return {
        ok: false,
        total: 0,
        loaded: 0,
        failed: [],
        error: err?.message || String(err)
      };
    } finally {
      this.evictionHolds = Math.max(0, this.evictionHolds - 1);
    }
  }

  async evictIdlePlayers({ force = false, activePlayerIds = null } = {}) {
    if (
      !this.isEnabled()
      || !this.runtimeConfig.lazyMode
      || this.evicting
      || this.shuttingDown
      || this.writesPaused
      || this.evictionHolds > 0
    ) {
      return { evicted: 0, flushedBeforeEvict: 0 };
    }
    const maxRam = this.runtimeConfig.maxRamPlayers;
    const minKeep = maxRam;
    const idleCutoff = Date.now() - this.runtimeConfig.idleEvictMs;

    if (!force && this.loadedPlayers.size <= minKeep) {
      return { evicted: 0, flushedBeforeEvict: 0 };
    }

    const activeSet = activePlayerIds instanceof Set
      ? activePlayerIds
      : (this.getActiveOnlineIds ? (this.getActiveOnlineIds() || new Set()) : new Set());

    // Build candidate list sorted oldest-first (LRU)
    const candidates = [];
    for (const [pid, meta] of this.loadedPlayers.entries()) {
      if (meta.pinned || activeSet.has(pid)) continue;
      const isOverCap = this.loadedPlayers.size > maxRam;
      const isIdle = meta.lastAccessAt <= idleCutoff;
      if (force || isOverCap || isIdle) {
        candidates.push({ pid, lastAccessAt: meta.lastAccessAt });
      }
    }
    if (candidates.length === 0) return { evicted: 0, flushedBeforeEvict: 0 };
    candidates.sort((a, b) => a.lastAccessAt - b.lastAccessAt);

    // Determine how many to evict in this sweep (at most 50 per pass to stay CPU-friendly)
    const targetEvictCount = force
      ? Math.min(100, candidates.length)
      : Math.min(50, Math.max(0, this.loadedPlayers.size - minKeep));
    if (targetEvictCount <= 0) return { evicted: 0, flushedBeforeEvict: 0 };
    const chosen = candidates.slice(0, targetEvictCount);

    this.evicting = true;
    let evicted = 0;
    let flushedBeforeEvict = 0;
    try {
      // STRICT ZERO-DATA-LOSS: flush any dirty candidates to Turso FIRST before touching local RAM!
      const dirtyChosen = chosen.filter((c) => this.dirtyPlayers.has(c.pid)).map((c) => c.pid);
      if (dirtyChosen.length > 0) {
        const fRes = await this.flushPlayers(dirtyChosen, { force: true, releaseLease: true });
        flushedBeforeEvict = fRes.flushed || 0;
      }

      // Re-verify each candidate is strictly clean and not accessed again during async flush
      const safeToEvict = [];
      const nowActive = this.getActiveOnlineIds ? (this.getActiveOnlineIds() || new Set()) : activeSet;
      for (const c of chosen) {
        if (this.dirtyPlayers.has(c.pid)) continue; // still dirty or failed flush -> ABORT eviction!
        if (nowActive.has(c.pid)) continue;
        const curMeta = this.loadedPlayers.get(c.pid);
        if (!curMeta || curMeta.pinned) continue;
        if (!force && curMeta.lastAccessAt > c.lastAccessAt) continue; // touched mid-flush -> ABORT!
        safeToEvict.push(c.pid);
      }
      if (safeToEvict.length === 0) return { evicted: 0, flushedBeforeEvict };

      // Delete from local RAM SQLite ONLY (raw connection, bypasses Turso write recorder -> 0 Turso deletes!)
      const rawConn = this.db.getConnection();
      try {
        if (typeof rawConn.begin === "function") rawConn.begin();
        else rawConn.exec("BEGIN");
        for (const pid of safeToEvict) {
          for (const tbl of PLAYER_ALL_TABLES) {
            rawConn.execute(`DELETE FROM "${tbl}" WHERE player_id = ?`, [pid]);
          }
          this.loadedPlayers.delete(pid);
          this.flushedMeta.delete(pid);
          this.mutationGen.delete(pid);
          this.dirtyPlayers.delete(pid);
          evicted++;
        }
        if (typeof rawConn.commit === "function") rawConn.commit();
        else rawConn.exec("COMMIT");
      } catch (err) {
        try {
          if (typeof rawConn.rollback === "function") rawConn.rollback();
          else rawConn.exec("ROLLBACK");
        } catch { /* ignore */ }
        throw err;
      } finally {
        rawConn.close();
      }
      this.stats.lruEvictions += evicted;
      return { evicted, flushedBeforeEvict };
    } finally {
      this.evicting = false;
    }
  }

  /**
   * B.2 Direct Sticky Router: returns the direct API URL for an account/player
   * using active `owner_node` lease first, then load-aware weighted consistent hashing.
   */
  async resolveStickyRoute({ accountId = "", playerId = "", serverId = 1, peerLoads = {} } = {}) {
    const sr = this.runtimeConfig.stickyRouting;
    const directNodes = Array.isArray(sr?.nodes) ? sr.nodes.filter((n) => n.role !== "overflow") : [];
    if (!sr || !sr.enabled || directNodes.length === 0) {
      return { enabled: false, routed: false, sharedHubUrl: sr?.sharedHubUrl || "" };
    }
    const nodesById = new Map(directNodes.map((n) => [n.id, n]));
    const isNodeHealthy = (n) => {
      const load = Number(peerLoads?.[n.id] ?? peerLoads?.[n.url] ?? 0);
      return !Number.isFinite(load) || load < n.maxLoad;
    };
    const nowSec = Math.floor(Date.now() / 1000);

    // 1. Check active unexpired lease from flushedMeta or Turso `player_snapshots`
    let leasedOwner = "";
    let leasedUntil = 0;
    const pid = String(playerId || "").trim();
    const accId = String(accountId || "").trim();
    if (pid && this.flushedMeta.has(pid)) {
      const m = this.flushedMeta.get(pid);
      if (m.ownerNode && m.leaseUntil > nowSec) {
        leasedOwner = m.ownerNode;
        leasedUntil = m.leaseUntil;
      }
    }
    if (!leasedOwner && this.isEnabled() && (pid || accId)) {
      try {
        const sql = pid
          ? "SELECT owner_node, lease_until FROM player_snapshots WHERE player_id = ? LIMIT 1"
          : "SELECT owner_node, lease_until FROM player_snapshots WHERE account_id = ? AND server_id = ? LIMIT 1";
        const params = pid ? [pid] : [accId, Math.max(1, Math.trunc(Number(serverId) || 1))];
        const [qRes] = await this.turso.executeBatch([{ sql, params }], { timeoutMs: 4000, retries: 0 });
        const row = qRes?.rows?.[0];
        if (row && row.owner_node && Number(row.lease_until || 0) > nowSec) {
          leasedOwner = String(row.owner_node);
          leasedUntil = Number(row.lease_until);
        }
      } catch { /* fallback to weighted selection */ }
    }

    if (leasedOwner && nodesById.has(leasedOwner)) {
      const leasedNode = nodesById.get(leasedOwner);
      if (isNodeHealthy(leasedNode)) {
        this.stats.stickyRoutesServed++;
        return {
          enabled: true,
          routed: true,
          nodeId: leasedNode.id,
          apiUrl: leasedNode.url,
          sharedHubUrl: sr.sharedHubUrl || (sr.nodes.find((n) => n.role === "hub")?.url || ""),
          role: leasedNode.role,
          sticky: true,
          reason: "active_lease",
          leaseUntil: leasedUntil,
        };
      }
    }

    // 2. Weighted deterministic selection across healthy direct nodes (overflow-only VPS nodes are excluded here)
    const healthy = directNodes.filter(isNodeHealthy);
    const pool = healthy.length > 0 ? healthy : directNodes;
    const totalWeight = pool.reduce((sum, n) => sum + Math.max(1, n.weight), 0);
    const seedKey = accId || pid || `${serverId}:${Date.now()}`;
    const digest = crypto.createHash("sha1").update(seedKey).digest();
    const bucket = digest.readUInt32BE(0) % totalWeight;
    let cursor = 0;
    let picked = pool[0];
    for (const n of pool) {
      cursor += Math.max(1, n.weight);
      if (bucket < cursor) {
        picked = n;
        break;
      }
    }
    this.stats.stickyRoutesServed++;
    return {
      enabled: true,
      routed: true,
      nodeId: picked.id,
      apiUrl: picked.url,
      sharedHubUrl: sr.sharedHubUrl || (sr.nodes.find((n) => n.role === "hub")?.url || ""),
      role: picked.role,
      sticky: false,
      reason: healthy.length < directNodes.length ? "load_spillover" : "weighted_hash",
      leaseUntil: nowSec + this.leaseTtlSec,
    };
  }

  recordHydratedMeta(playerId, stateHash, version, profile = null, { pinned = false, ownerNode = "", leaseUntil = 0 } = {}) {
    const pid = String(playerId || "").trim();
    if (!pid) return;
    this.flushedMeta.set(pid, {
      hash: String(stateHash || ""),
      version: Math.max(1, Math.trunc(Number(version) || 1)),
      ownerNode: String(ownerNode || ""),
      leaseUntil: Math.max(0, Math.trunc(Number(leaseUntil) || 0)),
    });
    this.markLoadedInRam(pid, { pinned });
    if (profile && (!this.stats.largestProfile || profile.rawBytes >= this.stats.largestProfile.rawBytes)) {
      this.stats.largestProfile = profile;
    }
    this.stats.hydratedFromSnapshots++;
  }

  raiseFlushedVersion(playerId, version, { clearHash = false } = {}) {
    const pid = String(playerId || "").trim();
    if (isNonPlayerStateKey(pid)) return;
    const ver = Math.trunc(Number(version) || 0);
    if (!Number.isFinite(ver) || ver <= 0) return;
    const prev = this.flushedMeta.get(pid);
    if (prev) {
      prev.version = Math.max(prev.version || 0, ver);
      if (clearHash) prev.hash = "";
    } else {
      this.flushedMeta.set(pid, {
        hash: "",
        version: ver,
        ownerNode: "",
        leaseUntil: 0,
      });
    }
  }

  recordCompaction(res) {
    if (!res || !res.changed || !res.removed) return;
    this.stats.compactionStats.playersCompacted++;
    for (const [k, v] of Object.entries(res.removed)) {
      const n = Math.max(0, Math.trunc(Number(v) || 0));
      if (n <= 0) continue;
      this.stats.compactionStats.totalRowsRemoved += n;
      this.stats.compactionStats.removedByKind[k] = (this.stats.compactionStats.removedByKind[k] || 0) + n;
    }
  }

  markDeleted(playerId) {
    const pid = String(playerId || "").trim();
    if (isNonPlayerStateKey(pid)) return;
    this.deletedPlayers.add(pid);
    this.dirtyPlayers.delete(pid);
    this.loadedPlayers.delete(pid);
    this.flushedMeta.delete(pid);
    this.mutationGen.delete(pid);
  }

  markDirty(playerId, { critical = false } = {}) {
    const pid = String(playerId || "").trim();
    if (isNonPlayerStateKey(pid)) return;
    if (this.deletedPlayers.has(pid)) return;
    const now = Date.now();
    this.touchPlayer(pid);
    const prev = this.dirtyPlayers.get(pid);
    if (prev) {
      prev.lastDirtyAt = now;
      if (critical) prev.critical = true;
    } else {
      this.dirtyPlayers.set(pid, { firstDirtyAt: now, lastDirtyAt: now, critical: Boolean(critical) });
    }
    this.mutationGen.set(pid, (this.mutationGen.get(pid) || 0) + 1);
    this.ensureTimer();
  }

  recordPartitionStats({ sessionWritesSkipped = 0, playerSqlCollapsed = 0, passthroughCount = 0 } = {}) {
    this.stats.sessionWritesSkipped += sessionWritesSkipped;
    this.stats.playerSqlCollapsed += playerSqlCollapsed;
    this.stats.passthroughSql += passthroughCount;
  }

  ensureTimer() {
    if (this.timer || this.shuttingDown || !this.isEnabled()) return;
    this.timer = setInterval(() => {
      if (this.shuttingDown || this.writesPaused) return;
      if (this.dirtyPlayers.size > 0 && !this.flushing) {
        void this.flushDue({ force: false }).catch((err) => {
          console.warn("[PlayerSnapshotStore] flushDue failed:", err?.message || err);
        });
      }
      const now = Date.now();
      if (this.runtimeConfig.lazyMode && !this.evicting && now - this.lastEvictCheckAt >= 60_000) {
        this.lastEvictCheckAt = now;
        void this.evictIdlePlayers({ force: false }).catch((err) => {
          console.warn("[PlayerSnapshotStore] evictIdlePlayers failed:", err?.message || err);
        });
      }
    }, 5000);
    if (typeof this.timer.unref === "function") this.timer.unref();
  }

  stopTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getStats() {
    this.recomputeEffectiveFlushIntervals();
    const ratio =
      this.stats.rawBytesTotal > 0
        ? Number((1 - this.stats.compressedBytesTotal / this.stats.rawBytesTotal).toFixed(3))
        : 0;
    let pinnedInRam = 0;
    for (const meta of this.loadedPlayers.values()) {
      if (meta.pinned) pinnedInRam++;
    }
    return {
      ...this.stats,
      dirtyPending: this.dirtyPlayers.size,
      trackedSnapshots: this.flushedMeta.size,
      loadedInRam: this.loadedPlayers.size,
      pinnedInRam,
      compressionSavingsRatio: ratio,
      runtimeConfig: this.getRuntimeConfig(),
    };
  }

  async flushPlayers(playerIds, { force = false, releaseLease = false } = {}) {
    if (!this.isEnabled()) return { ok: true, flushed: 0, skipped: 0 };
    if (this.writesPaused) return { ok: false, flushed: 0, skipped: 0, paused: true };
    const rawTargets = [];
    const seenTarget = new Set();
    for (const rawPid of playerIds || []) {
      const pid = String(rawPid || "").trim();
      if (isNonPlayerStateKey(pid) || seenTarget.has(pid)) continue;
      seenTarget.add(pid);
      rawTargets.push(pid);
    }
    if (rawTargets.length === 0) return { ok: true, flushed: 0, skipped: 0 };

    // Per-player serialization: wait briefly on force/releaseLease, otherwise skip in-flight player (remains dirty)
    const targets = [];
    let skipped = 0;
    for (const pid of rawTargets) {
      if (this.deletedPlayers.has(pid)) {
        this.dirtyPlayers.delete(pid);
        continue;
      }
      if (this.isLoanedOut?.(pid)) {
        skipped++;
        continue;
      }
      if (this.inFlightFlushByPlayer.has(pid)) {
        if (force || releaseLease) {
          let spins = 0;
          while (this.inFlightFlushByPlayer.has(pid) && spins < 25) {
            await new Promise((r) => setTimeout(r, 100));
            spins++;
          }
        }
        if (this.inFlightFlushByPlayer.has(pid) || this.deletedPlayers.has(pid)) {
          continue;
        }
        if (this.isLoanedOut?.(pid)) {
          skipped++;
          continue;
        }
      }
      this.inFlightFlushByPlayer.add(pid);
      targets.push(pid);
    }
    if (targets.length === 0) return { ok: true, flushed: 0, skipped };

    const nowSec = Math.floor(Date.now() / 1000);
    const leaseUntil = releaseLease ? 0 : nowSec + this.leaseTtlSec;
    const ownerNode = releaseLease ? "" : this.nodeId;

    const prepared = [];
    let hadError = false;
    const capturedGen = new Map();

    try {
      const readConn = this.db.getConnection();
      try {
        for (const pid of targets) {
          try {
            if (this.deletedPlayers.has(pid)) {
              this.dirtyPlayers.delete(pid);
              continue;
            }
            if (this.isLoanedOut?.(pid)) {
              skipped++;
              continue;
            }
            capturedGen.set(pid, this.mutationGen.get(pid) || 0);
            const meta = this.flushedMeta.get(pid);
            const nextVer = (meta?.version || 0) + 1;
            const ser = await serializePlayerSnapshotAsync(readConn, pid, {
              previousHash: meta?.hash || "",
              nextVersion: nextVer,
              ownerNode,
              leaseUntil,
              force: force || releaseLease,
            });
            if (!ser) {
              // Player no longer exists in local SQLite
              this.dirtyPlayers.delete(pid);
              continue;
            }
            if (ser.unchanged) {
              skipped++;
              this.stats.hashSkipped++;
              if ((this.mutationGen.get(pid) || 0) === capturedGen.get(pid)) {
                this.dirtyPlayers.delete(pid);
              }
              continue;
            }
            prepared.push(ser);
          } catch (serErr) {
            hadError = true;
            console.error(`[PlayerSnapshotStore] serialize failed for ${pid}:`, serErr?.message || serErr);
          }
        }
      } finally {
        readConn.close();
      }

      if (prepared.length === 0) {
        return { ok: !hadError, flushed: 0, skipped };
      }

      let flushed = 0;
      const staleRejectedPids = [];

      for (let i = 0; i < prepared.length; i += this.batchSize) {
        const chunk = [];
        for (const item of prepared.slice(i, i + this.batchSize)) {
          if (this.deletedPlayers.has(item.playerId)) continue;
          if (this.isLoanedOut?.(item.playerId)) {
            skipped++;
            continue;
          }
          chunk.push(item);
        }
        if (chunk.length === 0) continue;
        const stmts = chunk.map((item) => ({ sql: SNAPSHOT_UPSERT_RETURNING_SQL, params: item.params }));
        try {
          let liveChunk = [];
          let batchResults = null;
          await this.withTursoWriteLock(async () => {
            liveChunk = [];
            for (const item of chunk) {
              if (this.deletedPlayers.has(item.playerId)) continue;
              if (this.isLoanedOut?.(item.playerId)) {
                skipped++;
                continue;
              }
              liveChunk.push(item);
            }
            if (liveChunk.length === 0) return;
            const liveStmts = liveChunk.length === chunk.length
              ? stmts
              : liveChunk.map((item) => ({ sql: SNAPSHOT_UPSERT_RETURNING_SQL, params: item.params }));
            batchResults = await this.turso.executeBatch(liveStmts, { timeoutMs: 25_000, retries: 3 });
          });
          if (liveChunk.length === 0) continue;
          this.stats.snapshotBatches++;
          let chunkFlushed = 0;
          for (let idx = 0; idx < liveChunk.length; idx++) {
            const item = liveChunk[idx];
            if (this.deletedPlayers.has(item.playerId)) continue;
            const res = Array.isArray(batchResults) ? batchResults[idx] : null;
            const retRow = res?.rows?.[0];
            if (!res?.rows?.length || !retRow) {
              hadError = true;
              this.stats.staleFlushRejects = (this.stats.staleFlushRejects || 0) + 1;
              console.error(
                `[PlayerSnapshotStore] Stale flush rejected for player=${item.playerId} (localVersion=${item.version}, 0 rows updated)`
              );
              this.markDirty(item.playerId, { critical: true });
              staleRejectedPids.push(item.playerId);
              continue;
            }
            const returnedVersion = Math.max(1, Math.trunc(Number(retRow.version ?? retRow[0]) || item.version));
            flushed++;
            chunkFlushed++;
            this.stats.snapshotFlushes++;
            this.stats.rawBytesTotal += item.rawBytes;
            this.stats.compressedBytesTotal += item.compressedBytes;
            if (item.profile && (!this.stats.largestProfile || item.rawBytes >= this.stats.largestProfile.rawBytes)) {
              this.stats.largestProfile = item.profile;
            }
            this.flushedMeta.set(item.playerId, {
              hash: item.stateHash,
              version: returnedVersion,
              ownerNode,
              leaseUntil,
            });
            if (this.stats.totalSnapshotsOnTurso < this.flushedMeta.size) {
              this.stats.totalSnapshotsOnTurso = this.flushedMeta.size;
            }
            const curDirty = this.dirtyPlayers.get(item.playerId);
            // Monotonic mutationGen check: never lose a same-millisecond mutation!
            if (curDirty && (this.mutationGen.get(item.playerId) || 0) === capturedGen.get(item.playerId)) {
              this.dirtyPlayers.delete(item.playerId);
            } else if (curDirty) {
              curDirty.critical = false;
            }
          }
          if (chunkFlushed > 0) {
            this.stats.lastFlushAt = Date.now();
          }
        } catch (err) {
          hadError = true;
          this.stats.flushErrors++;
          console.warn(`[PlayerSnapshot] Batch flush failed (${chunk.length} players kept dirty for retry):`, err?.message || err);
        }
      }

      if (staleRejectedPids.length > 0) {
        const refreshPids = [...new Set(staleRejectedPids)].filter(
          (pid) => !this.deletedPlayers.has(pid) && !this.isLoanedOut?.(pid)
        );
        if (refreshPids.length > 0) {
          try {
            const ph = refreshPids.map(() => "?").join(", ");
            const [verRes] = await this.turso.executeBatch(
              [
                {
                  sql: `SELECT player_id, version FROM player_snapshots WHERE player_id IN (${ph})`,
                  params: refreshPids,
                },
              ],
              { timeoutMs: 10_000, retries: 1 }
            );
            for (const row of verRes?.rows || []) {
              const rPid = String(row?.player_id ?? row?.[0] ?? "").trim();
              const rVer = Math.trunc(Number(row?.version ?? row?.[1] ?? 0));
              if (!rPid || !Number.isFinite(rVer) || rVer <= 0 || this.deletedPlayers.has(rPid)) continue;
              this.raiseFlushedVersion(rPid, rVer, { clearHash: true });
            }
          } catch (verErr) {
            console.warn(
              `[PlayerSnapshotStore] Failed to fetch Turso versions for ${refreshPids.length} stale-rejected player(s):`,
              verErr?.message || verErr
            );
          }
        }
      }

      return { ok: !hadError, flushed, skipped };
    } finally {
      for (const pid of targets) {
        this.inFlightFlushByPlayer.delete(pid);
      }
    }
  }

  async flushDue({ force = false, releaseLeases = false } = {}) {
    if (!this.isEnabled() || this.flushing) return { ok: true, flushed: 0, skipped: 0 };
    const { flushIntervalMs, idleFlushMs } = this.recomputeEffectiveFlushIntervals();
    const now = Date.now();
    const dueIds = [];
    for (const [pid, info] of this.dirtyPlayers.entries()) {
      if (this.inFlightFlushByPlayer.has(pid) || this.deletedPlayers.has(pid) || this.isLoanedOut?.(pid)) continue;
      if (
        force ||
        info.critical ||
        now - info.firstDirtyAt >= flushIntervalMs ||
        now - info.lastDirtyAt >= idleFlushMs
      ) {
        dueIds.push(pid);
      }
    }
    if (dueIds.length === 0) return { ok: true, flushed: 0, skipped: 0 };
    this.flushing = true;
    try {
      return await this.flushPlayers(dueIds, { force, releaseLease: releaseLeases });
    } finally {
      this.flushing = false;
    }
  }

  async flushAllOnShutdown() {
    this.shuttingDown = true;
    this.stopTimer();
    if (!this.isEnabled()) {
      return { ok: true, flushed: 0, skipped: 0 };
    }

    let result = { ok: true, flushed: 0, skipped: 0 };
    if (this.dirtyPlayers.size > 0 || this.inFlightFlushByPlayer.size > 0) {
      // Wait briefly if any background or direct flush is mid-flight
      let spins = 0;
      while ((this.flushing || this.inFlightFlushByPlayer.size > 0) && spins < 40) {
        await new Promise((r) => setTimeout(r, 100));
        spins++;
      }
      const allIds = [...this.dirtyPlayers.keys()];
      result = await this.flushPlayers(allIds, { force: true, releaseLease: true });
    }

    if (this.isEnabled() && this.nodeId && this.turso.canWrite?.() !== false) {
      try {
        await this.turso.executeBatch(
          [
            {
              sql: "UPDATE player_snapshots SET owner_node = '', lease_until = 0 WHERE owner_node = ?",
              params: [this.nodeId],
            },
          ],
          { timeoutMs: 5000, retries: 1 }
        );
      } catch (err) {
        console.warn(`[SnapshotStore] Failed to release leases on shutdown for node ${this.nodeId}:`, err);
      }
    }

    return result;
  }
}
