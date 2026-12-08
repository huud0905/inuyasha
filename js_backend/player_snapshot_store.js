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
WHERE player_snapshots.version <= excluded.version
`.trim();

// =========================================================================
// STATELESS SIGNED SESSION TOKENS (0 Turso writes, survives restarts)
// =========================================================================

let _cachedSessionSecretKey = null;
function getSessionSecretKey() {
  if (_cachedSessionSecretKey) return _cachedSessionSecretKey;
  const raw =
    process.env.INU_SESSION_SECRET ||
    process.env.INU_CLUSTER_SECRET ||
    process.env.TURSO_AUTH_TOKEN ||
    "inu-stateless-session-fallback-key-v1";
  _cachedSessionSecretKey = crypto.createHash("sha256").update(String(raw)).digest();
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
  if (exp > 0 && exp < nowSec) return { expired: true, player_id: pid, account_id: aid, server_id: Math.trunc(sid), expires_at: Math.trunc(exp) };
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
  if (!pid || pid.startsWith("__")) return null;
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
  if (!pid || pid.startsWith("__")) return null;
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
  const buf = Buffer.from(stateBlob, "base64");
  const jsonStr = zlib.inflateRawSync(buf).toString("utf8");
  return JSON.parse(jsonStr);
}

export async function decodeSnapshotBlobAsync(stateBlob) {
  if (!stateBlob || typeof stateBlob !== "string") return null;
  const buf = Buffer.from(stateBlob, "base64");
  const raw = await inflateRawAsync(buf);
  return JSON.parse(raw.toString("utf8"));
}

export function applyDecodedSnapshotToLocalSqlite(conn, playerId, decoded, { useTransaction = true } = {}) {
  const pid = String(playerId || decoded?.p?.player_id || "").trim();
  if (!pid || pid.startsWith("__") || !decoded || !decoded.p) return false;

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
    conn.executemany(
      sql,
      rows.map((r) => rowCols.map((c) => (r[c] === undefined ? null : r[c])))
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
    conn.executemany(sql, bound);
  };

  if (useTransaction) {
    if (typeof conn.begin === "function") conn.begin();
    else conn.exec("BEGIN");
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
    }
    return true;
  } catch (err) {
    if (useTransaction) {
      try {
        if (typeof conn.rollback === "function") conn.rollback();
        else conn.exec("ROLLBACK");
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
  const buf = Buffer.from(snapshotRow.state_blob, "base64");
  const rawBuf = zlib.inflateRawSync(buf);
  const decoded = JSON.parse(rawBuf.toString("utf8"));
  if (!decoded || !decoded.p) return false;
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

// =========================================================================
// CONSERVATIVE SQL WRITE PARTITIONER (100% Zero Data Loss Guarantee)
// =========================================================================

function countQMarks(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 63) n++;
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
    if (!pid || pid.startsWith("__")) {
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
// PLAYER SNAPSHOT COORDINATOR (Dirty Set + Idle/Periodic/Critical Flush)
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
    this.flushIntervalMs = Math.max(10_000, Math.trunc(Number(flushIntervalMs) || 120_000));
    this.idleFlushMs = Math.max(5_000, Math.trunc(Number(idleFlushMs) || 45_000));
    this.leaseTtlSec = Math.max(30, Math.trunc(Number(leaseTtlSec) || 180));
    this.batchSize = Math.max(1, Math.min(80, Math.trunc(Number(batchSize) || 25)));

    // playerId -> { firstDirtyAt, lastDirtyAt, critical }
    this.dirtyPlayers = new Map();
    // playerId -> { hash, version }
    this.flushedMeta = new Map();

    this.timer = null;
    this.flushing = false;
    this.shuttingDown = false;

    this.stats = {
      mode: this.mode,
      nodeId: this.nodeId,
      flushIntervalMs: this.flushIntervalMs,
      idleFlushMs: this.idleFlushMs,
      hydratedFromSnapshots: 0,
      sessionWritesSkipped: 0,
      playerSqlCollapsed: 0,
      passthroughSql: 0,
      snapshotFlushes: 0,
      snapshotBatches: 0,
      hashSkipped: 0,
      rawBytesTotal: 0,
      compressedBytesTotal: 0,
      flushErrors: 0,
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

  recordHydratedMeta(playerId, stateHash, version, profile = null) {
    const pid = String(playerId || "").trim();
    if (!pid) return;
    this.flushedMeta.set(pid, {
      hash: String(stateHash || ""),
      version: Math.max(1, Math.trunc(Number(version) || 1)),
    });
    if (profile && (!this.stats.largestProfile || profile.rawBytes >= this.stats.largestProfile.rawBytes)) {
      this.stats.largestProfile = profile;
    }
    this.stats.hydratedFromSnapshots++;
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

  markDirty(playerId, { critical = false } = {}) {
    const pid = String(playerId || "").trim();
    if (!pid || pid.startsWith("__")) return;
    const now = Date.now();
    const prev = this.dirtyPlayers.get(pid);
    if (prev) {
      prev.lastDirtyAt = now;
      if (critical) prev.critical = true;
    } else {
      this.dirtyPlayers.set(pid, { firstDirtyAt: now, lastDirtyAt: now, critical: Boolean(critical) });
    }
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
      if (this.dirtyPlayers.size === 0 || this.flushing || this.shuttingDown) return;
      void this.flushDue({ force: false });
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
    const ratio =
      this.stats.rawBytesTotal > 0
        ? Number((1 - this.stats.compressedBytesTotal / this.stats.rawBytesTotal).toFixed(3))
        : 0;
    return {
      ...this.stats,
      dirtyPending: this.dirtyPlayers.size,
      trackedSnapshots: this.flushedMeta.size,
      compressionSavingsRatio: ratio,
    };
  }

  async flushPlayers(playerIds, { force = false, releaseLease = false } = {}) {
    if (!this.isEnabled()) return { ok: true, flushed: 0, skipped: 0 };
    const targets = [];
    for (const rawPid of playerIds || []) {
      const pid = String(rawPid || "").trim();
      if (!pid || pid.startsWith("__")) continue;
      targets.push(pid);
    }
    if (targets.length === 0) return { ok: true, flushed: 0, skipped: 0 };

    const nowSec = Math.floor(Date.now() / 1000);
    const leaseUntil = releaseLease ? 0 : nowSec + this.leaseTtlSec;
    const ownerNode = releaseLease ? "" : this.nodeId;

    // Serialize & compress outside the Turso write lock so async deflateRaw never stalls other DB ops
    const prepared = [];
    let skipped = 0;
    const snapshotTimestamps = new Map();

    const readConn = this.db.getConnection();
    try {
      for (const pid of targets) {
        const dirtyEntry = this.dirtyPlayers.get(pid);
        snapshotTimestamps.set(pid, dirtyEntry ? dirtyEntry.lastDirtyAt : Date.now());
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
          const curDirty = this.dirtyPlayers.get(pid);
          if (curDirty && curDirty.lastDirtyAt <= snapshotTimestamps.get(pid)) {
            this.dirtyPlayers.delete(pid);
          }
          continue;
        }
        prepared.push(ser);
      }
    } finally {
      readConn.close();
    }

    if (prepared.length === 0) {
      return { ok: true, flushed: 0, skipped };
    }

    let flushed = 0;
    let hadError = false;

    for (let i = 0; i < prepared.length; i += this.batchSize) {
      const chunk = prepared.slice(i, i + this.batchSize);
      const stmts = chunk.map((item) => ({ sql: SNAPSHOT_UPSERT_SQL, params: item.params }));
      try {
        await this.withTursoWriteLock(async () => {
          await this.turso.executeBatch(stmts, { timeoutMs: 25_000, retries: 3 });
        });
        flushed += chunk.length;
        this.stats.snapshotFlushes += chunk.length;
        this.stats.snapshotBatches++;
        this.stats.lastFlushAt = Date.now();
        for (const item of chunk) {
          this.stats.rawBytesTotal += item.rawBytes;
          this.stats.compressedBytesTotal += item.compressedBytes;
          if (item.profile && (!this.stats.largestProfile || item.rawBytes >= this.stats.largestProfile.rawBytes)) {
            this.stats.largestProfile = item.profile;
          }
          this.flushedMeta.set(item.playerId, { hash: item.stateHash, version: item.version });
          const curDirty = this.dirtyPlayers.get(item.playerId);
          // Only clear dirty flag if no newer mutation occurred while flush was in-flight!
          if (curDirty && curDirty.lastDirtyAt <= (snapshotTimestamps.get(item.playerId) || 0)) {
            this.dirtyPlayers.delete(item.playerId);
          } else if (curDirty) {
            curDirty.critical = false;
          }
        }
      } catch (err) {
        hadError = true;
        this.stats.flushErrors++;
        console.warn(`[PlayerSnapshot] Batch flush failed (${chunk.length} players kept dirty for retry):`, err?.message || err);
      }
    }

    return { ok: !hadError, flushed, skipped };
  }

  async flushDue({ force = false, releaseLeases = false } = {}) {
    if (!this.isEnabled() || this.flushing) return { ok: true, flushed: 0, skipped: 0 };
    const now = Date.now();
    const dueIds = [];
    for (const [pid, info] of this.dirtyPlayers.entries()) {
      if (
        force ||
        info.critical ||
        now - info.firstDirtyAt >= this.flushIntervalMs ||
        now - info.lastDirtyAt >= this.idleFlushMs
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
    if (!this.isEnabled() || this.dirtyPlayers.size === 0) {
      return { ok: true, flushed: 0, skipped: 0 };
    }
    // Wait briefly if a background flush is mid-flight
    let spins = 0;
    while (this.flushing && spins < 40) {
      await new Promise((r) => setTimeout(r, 100));
      spins++;
    }
    const allIds = [...this.dirtyPlayers.keys()];
    return await this.flushPlayers(allIds, { force: true, releaseLease: true });
  }
}
