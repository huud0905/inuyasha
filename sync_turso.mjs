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
  "CREATE INDEX IF NOT EXISTS idx_players_server_fap ON players(server_id, fap DESC)",
  "CREATE INDEX IF NOT EXISTS idx_players_name ON players(player_name)",
  "CREATE INDEX IF NOT EXISTS idx_players_account_id ON players(account_id)",
  "CREATE INDEX IF NOT EXISTS idx_player_goods_id ON player_goods(id)",
  "CREATE INDEX IF NOT EXISTS idx_accounts_handoff ON accounts(handoff_token)",
  "CREATE INDEX IF NOT EXISTS idx_accounts_key ON accounts(account_key COLLATE NOCASE)",
];

export async function ensureTursoIndexes(turso) {
  if (!turso) return;
  await turso.executeBatch(
    TURSO_INDEX_DDLS.map((sql) => ({ sql, params: [] })),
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

export async function pullTursoToSqlite(db, turso, opts = {}) {
  const { backupPath = null, pageSize = 2000 } = opts;
  const tablePageSizes = {
    player_feature_state: 250,
    players: 500,
  };

  if (backupPath && fs.existsSync(backupPath)) {
    fs.copyFileSync(backupPath, `${backupPath}.bak`);
  }

  // Fetch all table data from Turso using O(N) keyset pagination (WHERE rowid > ?)
  // instead of O(N^2) OFFSET pagination. In SQLite/Turso, OFFSET scans & bills every
  // skipped row on every page; keyset pagination reads each row EXACTLY ONCE!
  const fetchedTables = [];
  for (const table of TURSO_TABLES) {
    const tPageSize = tablePageSizes[table] || pageSize;
    let lastRowId = 0;
    let cols = null;
    const allRows = [];

    while (true) {
      const resList = await turso.executeBatch(
        [
          {
            sql: `SELECT rowid AS "__sync_rowid", * FROM "${table}" WHERE rowid > ? ORDER BY rowid ASC LIMIT ?`,
            params: [lastRowId, tPageSize],
          },
        ],
        { timeoutMs: 30000, retries: 4 }
      );
      const tableData = resList[0] || { cols: [], rows: [] };
      const rows = tableData.rows || [];
      if (rows.length === 0) break;
      if (!cols && tableData.cols?.length) {
        cols = tableData.cols.filter((c) => c !== "__sync_rowid");
      }
      for (let i = 0; i < rows.length; i++) {
        allRows.push(rows[i]);
      }
      const nextRowId = Number(rows[rows.length - 1]?.__sync_rowid);
      if (!Number.isFinite(nextRowId) || nextRowId <= lastRowId) {
        break;
      }
      lastRowId = nextRowId;
      if (rows.length < tPageSize) break;
    }
    fetchedTables.push({ table, cols, rows: allRows });
  }

  const counts = {};
  const conn = db.getConnection();
  try {
    createSchemaTables(conn);
    // createSchemaTables may start an implicit write transaction (via CREATE INDEX);
    // commit it first and use idempotent conn.begin()/conn.commit() so SQLite never
    // throws "cannot start a transaction within a transaction".
    if (typeof conn.commit === "function") conn.commit();
    if (typeof conn.begin === "function") conn.begin();
    else conn.exec("BEGIN");
    for (const { table, cols, rows } of fetchedTables) {
      conn.execute(`DELETE FROM "${table}"`);
      if (cols && cols.length && rows.length > 0) {
        const colList = cols.map((c) => `"${c}"`).join(", ");
        const placeholders = cols.map(() => "?").join(", ");
        const insertSql = `INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`;
        conn.executemany(
          insertSql,
          rows.map((r) => cols.map((c) => r[c]))
        );
      }
      counts[table] = rows.length;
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

export async function pushSqliteToTurso(db, turso, opts = {}) {
  const chunkSize = Math.max(20, Math.trunc(opts.chunkSize || 200));
  const counts = {};
  const statements = [];

  const conn = db.getConnection();
  try {
    for (const table of TURSO_TABLES) {
      const infoRows = conn.execute(`PRAGMA table_info("${table}")`).fetchall();
      const cols = infoRows.map((r) => String(r.name ?? r[1]));
      statements.push({ sql: `DELETE FROM "${table}"`, params: [] });
      if (cols.length === 0) {
        counts[table] = 0;
        continue;
      }
      const rows = conn.execute(`SELECT * FROM "${table}"`).fetchall();
      const colList = cols.map((c) => `"${c}"`).join(", ");
      const placeholders = cols.map(() => "?").join(", ");
      const insertSql = `INSERT OR REPLACE INTO "${table}" (${colList}) VALUES (${placeholders})`;
      for (const row of rows) {
        statements.push({
          sql: insertSql,
          params: cols.map((c) => row[c]),
        });
      }
      counts[table] = rows.length;
    }
  } finally {
    conn.close();
  }

  for (let i = 0; i < statements.length; i += chunkSize) {
    const chunk = statements.slice(i, i + chunkSize);
    await turso.executeBatch(chunk);
  }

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
