#!/usr/bin/env node
/**
 * Local SQLite <-> Turso bidirectional sync utility for InuYasha Web.
 * Usage:
 *   node sync_turso.mjs pull [--db path/to/inuyasha.db]
 *   node sync_turso.mjs push [--db path/to/inuyasha.db]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { NodeSqliteDB, TursoHttpClient } from "./js_backend/db_adapter.js";
import { createSchemaTables } from "./js_backend/server_init_helpers.js";
import {
  ensureSnapshotTableLocal,
  ensureSnapshotTableOnTurso,
  hydratePlayerSnapshotSync,
  fetchSingleLegacyPlayerFromTurso,
  applyLegacyPlayerToLocalSqlite,
  repairCorruptedSnapshotFromLegacyIfNeeded,
  loadSnapshotRuntimeConfig,
} from "./js_backend/player_snapshot_store.js";
import { compactPlayerBags } from "./js_backend/bag_compactor.js";

export const DEFAULT_TURSO_URL = "libsql://inuyasha-huud0905.aws-ap-northeast-1.turso.io";

export const TURSO_TABLES = [
  "accounts",
  "sessions",
  "players",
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

// Secondary indexes created directly on Turso Cloud so UPDATE/DELETE/SELECT
// synced to Turso use O(log N) B-tree lookups instead of full-table scans
// (in SQLite/Turso every scanned row in UPDATE/DELETE counts toward row reads).
export const TURSO_INDEX_DDLS = [
  "CREATE INDEX IF NOT EXISTS idx_player_heroes_pid ON player_heroes(player_id)",
  "CREATE INDEX IF NOT EXISTS idx_player_equips_pid ON player_equips(player_id)",
  "CREATE INDEX IF NOT EXISTS idx_player_treasures_pid ON player_treasures(player_id)",
  "CREATE INDEX IF NOT EXISTS idx_sessions_pid ON sessions(player_id)",
  "CREATE INDEX IF NOT EXISTS idx_sessions_account_id ON sessions(account_id)",
  "CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)",
  "CREATE INDEX IF NOT EXISTS idx_players_server_fap ON players(server_id, fap DESC)",
  "CREATE INDEX IF NOT EXISTS idx_players_new_fap_lv ON players(is_new_player, fap DESC, lv DESC)",
  "CREATE INDEX IF NOT EXISTS idx_player_slots_pid_mid ON player_slots(player_id, hero_model_id)",
  "CREATE INDEX IF NOT EXISTS idx_players_name ON players(player_name)",
  "CREATE INDEX IF NOT EXISTS idx_players_account_id ON players(account_id)",
  "CREATE INDEX IF NOT EXISTS idx_player_goods_id ON player_goods(id)",
  "CREATE INDEX IF NOT EXISTS idx_pfs_feature ON player_feature_state(feature)",
  "CREATE INDEX IF NOT EXISTS idx_accounts_handoff ON accounts(handoff_token)",
  "CREATE INDEX IF NOT EXISTS idx_accounts_key ON accounts(account_key COLLATE NOCASE)",
];

export async function ensureTursoIndexes(turso) {
  if (!turso) return;
  const parsed = TURSO_INDEX_DDLS.map((sql) => {
    const m = sql.match(/CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)/i);
    return { name: m ? m[1] : "", sql };
  });
  let missingDdls = parsed;
  try {
    const names = parsed.map((x) => x.name).filter(Boolean);
    if (names.length > 0) {
      const ph = names.map(() => "?").join(", ");
      const [res] = await turso.executeBatch(
        [{ sql: `SELECT name FROM sqlite_master WHERE type = 'index' AND name IN (${ph})`, params: names }],
        { timeoutMs: 10000, retries: 1 }
      );
      const existing = new Set((res?.rows || []).map((r) => String(r.name || "")));
      missingDdls = parsed.filter((x) => !x.name || !existing.has(x.name));
    }
  } catch {
    // Fallback to idempotent DDL batch if sqlite_master check fails
  }
  if (missingDdls.length === 0) return;
  await turso.executeBatch(
    missingDdls.map((x) => ({ sql: x.sql, params: [] })),
    { timeoutMs: 30000, retries: 2 }
  );
}

function parseEnvFile(filePath) {
  const vars = {};
  if (!fs.existsSync(filePath)) return vars;
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      val.length >= 2 &&
      ((val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'")))
    ) {
      val = val.slice(1, -1);
    }
    vars[key] = val;
  }
  return vars;
}

export function loadLocalTursoConfig(webRoot) {
  const envUrl = String(process.env.TURSO_DATABASE_URL || "").trim();
  const envToken = String(process.env.TURSO_AUTH_TOKEN || "").trim();

  let fileVars = {};
  for (const fname of [".env.turso", ".dev.vars", ".env"]) {
    const parsed = parseEnvFile(path.join(webRoot, fname));
    fileVars = { ...parsed, ...fileVars };
  }

  const url = envUrl || String(fileVars.TURSO_DATABASE_URL || "").trim() || DEFAULT_TURSO_URL;
  const token = envToken || String(fileVars.TURSO_AUTH_TOKEN || "").trim();
  return { url, token };
}

export async function ensureTursoSchema(localConn, turso) {
  if (!localConn || !turso) return;
  let existing = new Set();
  try {
    const [res] = await turso.executeBatch(
      [{ sql: "SELECT name FROM sqlite_master WHERE type = 'table'", params: [] }],
      { timeoutMs: 10000, retries: 2 }
    );
    existing = new Set((res?.rows || []).map((r) => String(r.name || "")));
  } catch {
    return;
  }
  const missing = TURSO_TABLES.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    const ddls = [];
    for (const t of missing) {
      const row = localConn
        .execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [t])
        .fetchone();
      const rawSql = String(row?.sql ?? row?.[0] ?? "").trim();
      if (!rawSql) continue;
      const idempotentSql = rawSql.replace(/^CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i, "CREATE TABLE IF NOT EXISTS ");
      ddls.push({ sql: idempotentSql, params: [] });
    }
    if (ddls.length > 0) {
      await turso.executeBatch(ddls, { timeoutMs: 30000, retries: 2 });
      console.log(`[sync_turso] Bootstrapped ${ddls.length} missing tables on fresh Turso DB: ${missing.join(", ")}`);
    }
  }

  // Ensure `stack_num` column exists on existing Turso entity tables (Universal Stack r400)
  const stackTables = ["player_heroes", "player_equips", "player_treasures"].filter((t) => existing.has(t));
  if (stackTables.length > 0) {
    try {
      const infoRes = await turso.executeBatch(
        stackTables.map((t) => ({ sql: `PRAGMA table_info("${t}")`, params: [] })),
        { timeoutMs: 15000, retries: 2 }
      );
      const alterDdls = [];
      for (let i = 0; i < stackTables.length; i++) {
        const rows = infoRes[i]?.rows || [];
        const hasCol = rows.some((r) => String(r?.name || "").toLowerCase() === "stack_num");
        if (!hasCol) {
          alterDdls.push({ sql: `ALTER TABLE "${stackTables[i]}" ADD COLUMN stack_num INTEGER NOT NULL DEFAULT 1`, params: [] });
        }
      }
      if (alterDdls.length > 0) {
        await turso.executeBatch(alterDdls, { timeoutMs: 20000, retries: 2 });
        console.log(`[sync_turso] Added stack_num column to ${alterDdls.length} Turso tables`);
      }
    } catch {
      // ignore if Turso already has stack_num or is read-only
    }
  }
}

export async function pullTursoToSqlite(db, turso, opts = {}) {
  const { backupPath = null, pageSize = 2000 } = opts;
  const tablePageSizes = {
    player_feature_state: 250,
    players: 500,
  };

  if (backupPath && fs.existsSync(backupPath)) {
    fs.copyFileSync(backupPath, `${backupPath}.bak`);
  }

  // Stream table-by-table from Turso directly into SQLite using O(N) keyset pagination
  // (WHERE rowid > ?) so we never buffer the entire DB twice in the 384MB V8 heap.
  const counts = {};
  const conn = db.getConnection();
  try {
    createSchemaTables(conn);
    ensureSnapshotTableLocal(conn);
    if (typeof conn.commit === "function") conn.commit();
    await ensureTursoSchema(conn, turso);
    await ensureSnapshotTableOnTurso(turso);
    if (typeof conn.begin === "function") conn.begin();
    else conn.exec("BEGIN");

    // Helper to pull a full table (or WHERE-filtered subset) from Turso into local SQLite
    const pullTableFiltered = async (table, whereClause = "", whereParams = []) => {
      const tPageSize = tablePageSizes[table] || pageSize;
      let lastRowId = 0;
      let cols = null;
      let insertSql = null;
      let cleared = false;
      let tableCount = 0;
      const wherePrefix = whereClause ? `WHERE (${whereClause}) AND rowid > ?` : "WHERE rowid > ?";

      while (true) {
        const resList = await turso.executeBatch(
          [
            {
              sql: `SELECT rowid AS "__sync_rowid", * FROM "${table}" ${wherePrefix} ORDER BY rowid ASC LIMIT ?`,
              params: [...whereParams, lastRowId, tPageSize],
            },
          ],
          { timeoutMs: 30000, retries: 4 }
        );
        const tableData = resList[0] || { cols: [], rows: [] };
        const rows = tableData.rows || [];
        if (!cleared) {
          conn.execute(`DELETE FROM "${table}"`);
          cleared = true;
        }
        if (rows.length === 0) break;
        if (!cols && tableData.cols?.length) {
          cols = tableData.cols.filter((c) => c !== "__sync_rowid");
          if (cols.length > 0) {
            const colList = cols.map((c) => `"${c}"`).join(", ");
            const placeholders = cols.map(() => "?").join(", ");
            insertSql = `INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`;
          }
        }
        if (insertSql && cols && cols.length > 0) {
          conn.executemany(
            insertSql,
            rows.map((r) => cols.map((c) => r[c]))
          );
        }
        tableCount += rows.length;
        const nextRowId = Number(rows[rows.length - 1]?.__sync_rowid);
        if (!Number.isFinite(nextRowId) || nextRowId <= lastRowId) break;
        lastRowId = nextRowId;
        if (rows.length < tPageSize) break;
      }
      counts[table] = tableCount;
      return tableCount;
    };

    // Detect if Lazy-Load boot applies: snapshotStore enabled + lazyMode + snapshots exist on Turso
    let totalSnapCount = 0;
    try {
      const [cntRes] = await turso.executeBatch(
        [{ sql: "SELECT COUNT(*) AS cnt FROM player_snapshots", params: [] }],
        { timeoutMs: 15000, retries: 2 }
      );
      totalSnapCount = Math.max(0, Math.trunc(Number(cntRes?.rows?.[0]?.cnt ?? 0)));
    } catch {
      totalSnapCount = 0;
    }
    opts.snapshotStore?.setTotalSnapshotsOnTurso?.(totalSnapCount);

    // Always pull global/system feature_state ('__%') first so persisted runtimeConfig applies at boot!
    const useLazyBoot = Boolean(
      opts.snapshotStore &&
      opts.snapshotStore.isEnabled() &&
      opts.snapshotStore.getRuntimeConfig?.().lazyMode !== false &&
      totalSnapCount > 0
    );

    if (useLazyBoot) {
      // 1. Pull shared/global tables: accounts, non-expired sessions, and global '__%' rows in player_feature_state & players
      await pullTableFiltered("accounts");
      const nowSec = Math.floor(Date.now() / 1000);
      await pullTableFiltered("sessions", "expires_at > ?", [nowSec]);
      await pullTableFiltered("player_feature_state", "SUBSTR(player_id, 1, 2) = '__' OR SUBSTR(player_id, 1, 5) = 'acct:'", []);
      await pullTableFiltered("players", "SUBSTR(player_id, 1, 2) = '__'", []);
      // Clear local per-player child tables before hydrating hot snapshots
      for (const tbl of ["player_heroes", "player_slots", "player_equips", "player_treasures", "player_goods", "player_guides", "player_battle_nodes", "player_chapters"]) {
        conn.execute(`DELETE FROM "${tbl}"`);
        counts[tbl] = 0;
      }

      // Apply persisted admin snapshot runtimeConfig (flushMode, auto/manual flushIntervalMs, bootHotLimit, maxRamPlayers, stickyRouting)
      const persistedCfg = loadSnapshotRuntimeConfig(conn);
      opts.snapshotStore?.applyRuntimeConfig?.(persistedCfg);

      const effectiveLazy = opts.snapshotStore?.getRuntimeConfig?.().lazyMode !== false;
      const bootHotLimit = Math.max(20, Math.trunc(Number(opts.snapshotStore?.getRuntimeConfig?.().bootHotLimit) || 200));
      // Giới hạn tải toàn bộ snapshot dựa theo trần RAM cấu hình
      const loadAllLimit = Math.max(bootHotLimit, Math.trunc(Number(opts.snapshotStore?.getRuntimeConfig?.().maxRamPlayers) || 0));

      // Safety: safely hydrate any legacy players on Turso WITHOUT a snapshot row yet,
      // one player at a time with keyset pagination + SAVEPOINT so a large pre-stack player
      // NEVER times out or leaves zombie `players` rows with 0 heroes/slots/chapters!
      if (totalSnapCount <= bootHotLimit) {
        try {
          const remainingBudget = Math.min(Math.max(20, bootHotLimit - totalSnapCount), 180);
          const [legRes] = await turso.executeBatch(
            [
              {
                sql: `SELECT p.player_id FROM players p
                      LEFT JOIN player_snapshots s ON s.player_id = p.player_id
                      WHERE SUBSTR(p.player_id, 1, 2) != '__'
                        AND SUBSTR(p.player_id, 1, 4) != 'npc_'
                        AND SUBSTR(p.player_id, 1, 9) != 'gddh_npc_'
                        AND SUBSTR(p.player_id, 1, 4) != 'bot_'
                        AND s.player_id IS NULL
                      ORDER BY p.fap DESC, p.last_login_time DESC
                      LIMIT ?`,
                params: [remainingBudget],
              },
            ],
            { timeoutMs: 12000, retries: 1 }
          );
          const unmigratedIds = (legRes?.rows || []).map((r) => String(r.player_id || "")).filter(Boolean);
          let legacyOkCount = 0;
          const FETCH_CONCURRENCY = 4;
          for (let i = 0; i < unmigratedIds.length; i += FETCH_CONCURRENCY) {
            const batchIds = unmigratedIds.slice(i, i + FETCH_CONCURRENCY);
            const settled = await Promise.allSettled(
              batchIds.map((upid) => fetchSingleLegacyPlayerFromTurso(turso, upid))
            );
            for (let j = 0; j < batchIds.length; j++) {
              const upid = batchIds[j];
              const res = settled[j];
              if (res.status !== "fulfilled") {
                console.warn(`[SyncTurso] Legacy fetch failed (skipped safely) for player=${upid}:`, res.reason?.message || res.reason);
                continue;
              }
              if (!res.value?.ok || !res.value.fetchedTables) continue;
              try {
                applyLegacyPlayerToLocalSqlite(conn, upid, res.value.fetchedTables, { useTransaction: false });
                try {
                  const comp = compactPlayerBags(conn, upid);
                  if (comp && comp.changed) {
                    opts.snapshotStore?.recordCompaction(comp);
                  }
                } catch { /* non-fatal */ }
                opts.snapshotStore?.markLoadedInRam?.(upid, { pinned: false });
                opts.snapshotStore?.markDirty?.(upid, { critical: false });
                legacyOkCount++;
              } catch (perErr) {
                console.warn(`[SyncTurso] Legacy apply failed (rolled back safely) for player=${upid}:`, perErr?.message || perErr);
              }
            }
          }
          if (legacyOkCount > 0) {
            console.log(`[SyncTurso] Safely hydrated ${legacyOkCount}/${unmigratedIds.length} unmigrated legacy players`);
          }
        } catch (legErr) {
          console.warn("[SyncTurso] Unmigrated legacy player check skipped:", legErr?.message || legErr);
        }
      }

      // 2. Hydrate hot snapshots (Top FAP for BXH/Arena + Most Recently Active) capped at bootHotLimit
      const hotRows = [];
      const seenHot = new Set();
      if (!effectiveLazy || totalSnapCount <= loadAllLimit) {
        let snapLastRowId = 0;
        const snapPageSize = 100;
        while (true) {
          const [snapRes] = await turso.executeBatch(
            [
              {
                sql: `SELECT rowid AS "__sync_rowid", player_id, fap, state_blob, state_hash, version, owner_node, lease_until, updated_at
                      FROM player_snapshots WHERE rowid > ? ORDER BY rowid ASC LIMIT ?`,
                params: [snapLastRowId, snapPageSize],
              },
            ],
            { timeoutMs: 30000, retries: 4 }
          );
          const rows = snapRes?.rows || [];
          if (rows.length === 0) break;
          for (const sr of rows) {
            const pid = String(sr.player_id || "");
            if (pid && !seenHot.has(pid)) {
              seenHot.add(pid);
              hotRows.push({ sr, rankFap: Number(sr.fap || 0) });
            }
          }
          const nextSnapRowId = Number(rows[rows.length - 1]?.__sync_rowid);
          if (!Number.isFinite(nextSnapRowId) || nextSnapRowId <= snapLastRowId) break;
          snapLastRowId = nextSnapRowId;
          if (rows.length < snapPageSize) break;
        }
        // Pin Top-50 by FAP for instant BXH
        hotRows.sort((a, b) => b.rankFap - a.rankFap);
        for (let i = 0; i < hotRows.length; i++) hotRows[i].pinned = i < 50;
      } else {
        const topFapLimit = Math.max(50, Math.ceil(bootHotLimit * 0.5));
        const recentLimit = Math.max(20, bootHotLimit - topFapLimit);
        const [fapRes, recRes] = await turso.executeBatch(
          [
            {
              sql: `SELECT player_id, fap, state_blob, state_hash, version, owner_node, lease_until, updated_at
                    FROM player_snapshots ORDER BY fap DESC LIMIT ?`,
              params: [topFapLimit],
            },
            {
              sql: `SELECT player_id, fap, state_blob, state_hash, version, owner_node, lease_until, updated_at
                    FROM player_snapshots ORDER BY updated_at DESC LIMIT ?`,
              params: [recentLimit],
            },
          ],
          { timeoutMs: 30000, retries: 3 }
        );
        let fapIdx = 0;
        for (const sr of (fapRes?.rows || [])) {
          const pid = String(sr.player_id || "");
          if (pid && !seenHot.has(pid)) {
            seenHot.add(pid);
            hotRows.push({ sr, pinned: fapIdx < 50 });
            fapIdx++;
          }
        }
        for (const sr of (recRes?.rows || [])) {
          const pid = String(sr.player_id || "");
          if (pid && !seenHot.has(pid)) {
            seenHot.add(pid);
            hotRows.push({ sr, pinned: false });
          }
        }
      }

      let snapCount = 0;
      for (const { sr, pinned } of hotRows) {
        try {
          let decodedProfile = null;
          if (hydratePlayerSnapshotSync(conn, sr, {
            useTransaction: false,
            shouldProfile: (rawBytes) => {
              const cur = opts.snapshotStore?.stats?.largestProfile?.rawBytes || 0;
              return rawBytes >= cur;
            },
            onDecodedProfile: (p) => { decodedProfile = p; },
          })) {
            let repaired = false;
            try {
              const rep = await repairCorruptedSnapshotFromLegacyIfNeeded(conn, turso, sr.player_id, { useTransaction: false });
              if (rep?.repaired) {
                repaired = true;
                opts.snapshotStore?.markDirty?.(sr.player_id, { critical: true });
              }
            } catch (repErr) {
              console.warn(`[SyncTurso] Auto-recovery check skipped for player=${sr?.player_id}:`, repErr?.message || repErr);
            }
            let compacted = false;
            try {
              const comp = compactPlayerBags(conn, sr.player_id);
              if (comp && comp.changed) {
                compacted = true;
                opts.snapshotStore?.recordCompaction(comp);
                opts.snapshotStore?.markDirty(sr.player_id, { critical: true });
                console.log(
                  `[SyncTurso] Auto-compacted player=${sr.player_id}: removed=${JSON.stringify(comp.removed)} heroCoin=+${comp.heroCoinAdded} gold=+${comp.goldAdded}`
                );
              }
            } catch (compErr) {
              console.warn(`[SyncTurso] Bag compaction skipped for player=${sr?.player_id}:`, compErr?.message || compErr);
            }
            opts.snapshotStore?.recordHydratedMeta(sr.player_id, repaired ? "" : sr.state_hash, sr.version, (compacted || repaired) ? null : decodedProfile, {
              pinned: Boolean(pinned),
              ownerNode: sr.owner_node,
              leaseUntil: sr.lease_until,
            });
            snapCount++;
          }
        } catch (snapErr) {
          console.warn(`[SyncTurso] Failed to hydrate snapshot for player=${sr?.player_id}:`, snapErr?.message || snapErr);
        }
      }
      counts.player_snapshots = snapCount;
      console.log(`[SyncTurso] Lazy boot hydrated ${snapCount}/${totalSnapCount} snapshots (bootHotLimit=${bootHotLimit})`);
    } else {
      // Legacy full pull (used when no snapshots exist yet or lazyMode is explicitly disabled)
      for (const table of TURSO_TABLES) {
        await pullTableFiltered(table);
      }
      if (opts.snapshotStore) {
        const persistedCfg = loadSnapshotRuntimeConfig(conn);
        opts.snapshotStore.applyRuntimeConfig?.(persistedCfg);
      }
      let snapLastRowId = 0;
      let snapCount = 0;
      const snapPageSize = 100;
      while (true) {
        const snapResList = await turso.executeBatch(
          [
            {
              sql: `SELECT rowid AS "__sync_rowid", player_id, state_blob, state_hash, version, owner_node, lease_until, updated_at FROM player_snapshots WHERE rowid > ? ORDER BY rowid ASC LIMIT ?`,
              params: [snapLastRowId, snapPageSize],
            },
          ],
          { timeoutMs: 30000, retries: 4 }
        );
        const snapRows = snapResList?.[0]?.rows || [];
        if (snapRows.length === 0) break;
        for (const sr of snapRows) {
          try {
            let decodedProfile = null;
            if (hydratePlayerSnapshotSync(conn, sr, {
              useTransaction: false,
              shouldProfile: (rawBytes) => {
                const cur = opts.snapshotStore?.stats?.largestProfile?.rawBytes || 0;
                return rawBytes >= cur;
              },
              onDecodedProfile: (p) => { decodedProfile = p; },
            })) {
              let compacted = false;
              try {
                const comp = compactPlayerBags(conn, sr.player_id);
                if (comp && comp.changed) {
                  compacted = true;
                  opts.snapshotStore?.recordCompaction(comp);
                  opts.snapshotStore?.markDirty(sr.player_id, { critical: true });
                }
              } catch (err) { console.warn(`[SyncTurso] Bag compaction skipped for player=${sr?.player_id}:`, err?.message || err); }
              opts.snapshotStore?.recordHydratedMeta(sr.player_id, sr.state_hash, sr.version, compacted ? null : decodedProfile, {
                pinned: false,
                ownerNode: sr.owner_node,
                leaseUntil: sr.lease_until,
              });
              snapCount++;
            }
          } catch (snapErr) {
            console.warn(`[SyncTurso] Failed to hydrate snapshot for player=${sr?.player_id}:`, snapErr?.message || snapErr);
          }
        }
        const nextSnapRowId = Number(snapRows[snapRows.length - 1]?.__sync_rowid);
        if (!Number.isFinite(nextSnapRowId) || nextSnapRowId <= snapLastRowId) break;
        snapLastRowId = nextSnapRowId;
        if (snapRows.length < snapPageSize) break;
      }
      counts.player_snapshots = snapCount;
    }

    if (typeof conn.commit === "function") conn.commit();
    else conn.exec("COMMIT");
  } catch (err) {
    try {
      if (typeof conn.rollback === "function") conn.rollback();
      else conn.exec("ROLLBACK");
    } catch {
      // ignore rollback failure
    }
    throw err;
  } finally {
    conn.close();
  }

  return counts;
}

function estimateStatementBytes(sql, params) {
  let bytes = String(sql || "").length + 32;
  for (const p of params || []) {
    if (p === null || p === undefined) bytes += 16;
    else if (typeof p === "string") bytes += p.length + 28;
    else bytes += 28;
  }
  return bytes;
}

export async function pushSqliteToTurso(db, turso, opts = {}) {
  const chunkSize = Math.max(10, Math.trunc(opts.chunkSize || 15));
  const maxStmtBytes = Math.max(65_536, Math.trunc(opts.maxStmtBytes || 512_000));
  const maxBatchBytes = Math.max(131_072, Math.trunc(opts.maxBatchBytes || 1_500_000));
  const counts = {};
  const stageSetupStatements = [];
  const stageInsertStatements = [];
  const swapStatements = [];
  const cleanupStatements = [];

  const conn = db.getConnection();
  try {
    createSchemaTables(conn);
    await ensureTursoSchema(conn, turso);
    await ensureTursoIndexes(turso);
    for (const table of TURSO_TABLES) {
      const infoRows = conn.execute(`PRAGMA table_info("${table}")`).fetchall();
      const cols = infoRows.map((r) => String(r.name ?? r[1]));
      if (cols.length === 0) {
        counts[table] = 0;
        swapStatements.push({ sql: `DELETE FROM "${table}"`, params: [] });
        continue;
      }
      const rows = conn.execute(`SELECT * FROM "${table}"`).fetchall();
      counts[table] = rows.length;
      swapStatements.push({ sql: `DELETE FROM "${table}"`, params: [] });
      if (rows.length === 0) {
        continue;
      }
      const tmpTable = `_sync_tmp_${table}`;
      const colList = cols.map((c) => `"${c}"`).join(", ");
      stageSetupStatements.push({ sql: `DROP TABLE IF EXISTS "${tmpTable}"`, params: [] });
      stageSetupStatements.push({
        sql: `CREATE TABLE "${tmpTable}" AS SELECT ${colList} FROM "${table}" WHERE 0`,
        params: [],
      });
      cleanupStatements.push({ sql: `DROP TABLE IF EXISTS "${tmpTable}"`, params: [] });

      const rowsPerStmt = Math.max(1, Math.min(80, Math.floor(850 / cols.length)));
      const rowPh = `(${cols.map(() => "?").join(", ")})`;
      let idx = 0;
      while (idx < rows.length) {
        const chunk = [];
        let approxBytes = 64 + tmpTable.length + colList.length;
        while (idx < rows.length && chunk.length < rowsPerStmt) {
          const row = rows[idx];
          let rowBytes = rowPh.length + 4;
          for (const c of cols) {
            const v = row[c];
            rowBytes += typeof v === "string" ? v.length + 28 : 28;
          }
          if (chunk.length > 0 && approxBytes + rowBytes > maxStmtBytes) {
            break;
          }
          chunk.push(row);
          approxBytes += rowBytes;
          idx++;
        }
        const params = [];
        for (const row of chunk) {
          for (const c of cols) params.push(row[c] === undefined ? null : row[c]);
        }
        const sql = `INSERT OR REPLACE INTO "${tmpTable}" (${colList}) VALUES ${chunk.map(() => rowPh).join(", ")}`;
        stageInsertStatements.push({
          sql,
          params,
          _bytes: estimateStatementBytes(sql, params),
        });
      }
      swapStatements.push({
        sql: `INSERT OR REPLACE INTO "${table}" (${colList}) SELECT ${colList} FROM "${tmpTable}"`,
        params: [],
      });
    }
  } finally {
    conn.close();
  }

  const cleanupTempTables = async () => {
    for (let i = 0; i < cleanupStatements.length; i += 24) {
      try {
        await turso.executeBatch(cleanupStatements.slice(i, i + 24), { timeoutMs: 30000, retries: 2 });
      } catch {
        // best-effort cleanup
      }
    }
  };

  try {
    // 1. Create empty staging tables on Turso (live tables stay untouched)
    for (let i = 0; i < stageSetupStatements.length; i += 24) {
      await turso.executeBatch(stageSetupStatements.slice(i, i + 24), { timeoutMs: 30000, retries: 3 });
    }

    // 2. Upload multi-row batches into staging tables with both statement-count & byte-size caps
    let batch = [];
    let batchBytes = 0;
    for (const stmt of stageInsertStatements) {
      const stmtBytes = stmt._bytes || estimateStatementBytes(stmt.sql, stmt.params);
      if (batch.length > 0 && (batch.length >= chunkSize || batchBytes + stmtBytes > maxBatchBytes)) {
        await turso.executeBatch(batch, { timeoutMs: 45000, retries: 3 });
        batch = [];
        batchBytes = 0;
      }
      batch.push({ sql: stmt.sql, params: stmt.params });
      batchBytes += stmtBytes;
    }
    if (batch.length > 0) {
      await turso.executeBatch(batch, { timeoutMs: 45000, retries: 3 });
    }

    // 3. Atomically swap all live tables from staging inside one transaction (max 24 small SQL stmts)
    if (swapStatements.length > 0) {
      await turso.executeBatch(swapStatements, { timeoutMs: 60000, retries: 3, transactional: true });
    }
  } catch (err) {
    await cleanupTempTables();
    throw err;
  }

  await cleanupTempTables();
  return counts;
}

function parseSyncCliArgs(argv, webRoot) {
  let command = "pull";
  let dbPath = path.join(webRoot, "data", "inuyasha.db");
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "pull" || arg === "push") && i === 0) {
      command = arg;
    } else if (arg === "--db" && i + 1 < argv.length) {
      dbPath = path.resolve(argv[++i]);
    } else if (arg.startsWith("--db=")) {
      dbPath = path.resolve(arg.slice(5));
    }
  }
  return { command, dbPath };
}

async function runCli() {
  const webRoot = path.dirname(fileURLToPath(import.meta.url));
  const { command, dbPath } = parseSyncCliArgs(process.argv.slice(2), webRoot);
  const { url, token } = loadLocalTursoConfig(webRoot);

  if (!token) {
    console.error(
      [
        "[sync_turso] Thiếu TURSO_AUTH_TOKEN nên chưa thể kết nối Turso.",
        `Hãy tạo file "${path.join(webRoot, ".env.turso")}" (đã được .gitignore bỏ qua) với nội dung:`,
        "  TURSO_AUTH_TOKEN=<token_turso_cua_ban>",
        `Hoặc đặt biến môi trường PowerShell: $env:TURSO_AUTH_TOKEN="<token_turso_cua_ban>"`,
        `File local "${dbPath}" chưa bị thay đổi.`,
      ].join("\n")
    );
    process.exit(1);
  }

  const turso = new TursoHttpClient(url, token);
  const db = new NodeSqliteDB(dbPath);
  if (command === "pull") {
    const counts = await pullTursoToSqlite(db, turso, { backupPath: dbPath });
    console.log(`[sync_turso] Đã kéo dữ liệu từ Turso về "${dbPath}":`, counts);
  } else {
    const counts = await pushSqliteToTurso(db, turso);
    console.log(`[sync_turso] Đã đẩy dữ liệu từ "${dbPath}" lên Turso:`, counts);
  }
}

const isDirectMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectMain) {
  runCli().catch((err) => {
    console.error("[sync_turso] Lỗi đồng bộ:", err);
    process.exit(1);
  });
}
