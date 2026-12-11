import { randomUUID } from "node:crypto";
import { nowTs } from "./runtime_env.js";
import { nextNumericEntityId } from "./seq_id.js";
import { SNAPSHOT_CONFIG_PID, SNAPSHOT_CONFIG_FEATURE } from "./player_snapshot_store.js";

const INDEX = "server_reset_backup_index";
const GIFT = "server_reset_gift";
const AUDIT = "admin_audit_log";
const SEQ = "seq_high_water_mark";
const FEATURE_STATE = "player_feature_state";
const SNAPSHOTS = "player_snapshots";
const BACKUP_ID = /^[a-f0-9]{32}$/;
const REQUIRED = [
  "accounts", "players", "sessions", FEATURE_STATE, SNAPSHOTS,
  "player_heroes", "player_slots", "player_equips", "player_treasures",
  "player_goods", "player_guides", "player_battle_nodes", "player_chapters",
];
const KEEP_GLOBAL = [
  "admin_events", "admin_modules", "admin_servers", "admin_system_config",
  "admin_giftcodes", "admin_chat_moderation", "admin_banned_players", AUDIT,
  "admin_ai_config", "admin_ai_backups", "admin_turso_meta",
  "event_reward_overrides", "mail_otp_config", "server_notices",
  "legacy_account_id_map", "legacy_player_id_map", SEQ,
  "db_clean_id_v1", "db_player_id_15d_v1", INDEX, GIFT,
];

class ResetError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const statement = (sql, params = []) => ({ sql, params });
const name = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`;
const backupName = (id, table) => name(`zz_reset_${id}_${table}`);

function database(conn, turso, readAttempts = 1) {
  return {
    async read(sql, params = []) {
      if (!turso) return conn.execute(sql, params).fetchall();
      const [result] = await turso.executeBatch([statement(sql, params)], { retries: readAttempts });
      if (!result) throw new Error("Missing Turso query result");
      return result.rows;
    },
    async write(statements, timeoutMs = 60_000) {
      if (statements.length === 0) return;
      if (turso) {
        const results = await turso.executeBatch(statements, {
          timeoutMs,
          retries: 1,
        });
        if (results.length !== statements.length) throw new Error("Incomplete Turso batch");
        return;
      }
      for (const { sql, params } of statements) conn.execute(sql, params);
    },
  };
}

const readFeature = async (db, feature, fallback) => {
  const [row] = await db.read(
    "SELECT data_json FROM player_feature_state WHERE player_id = '__global__' AND feature = ?",
    [feature]
  );
  return row ? JSON.parse(row.data_json) : fallback;
};

const putFeature = (feature, value) => statement(
  `INSERT INTO player_feature_state (player_id, feature, data_json)
   VALUES ('__global__', ?, ?)
   ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
  [feature, JSON.stringify(value)]
);

function verifiedCount(row) {
  const count = Number(row?.n);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid reset row count");
  return count;
}

async function countRows(db, table) {
  return verifiedCount((await db.read(`SELECT COUNT(*) AS n FROM ${table}`))[0]);
}

async function countPlayers(db, players = '"players"', snapshots = '"player_snapshots"') {
  return verifiedCount((await db.read(
    `SELECT COUNT(*) AS n FROM (
       SELECT player_id FROM ${players}
       UNION
       SELECT player_id FROM ${snapshots}
     )`
  ))[0]);
}

async function readIndex(db) {
  const index = await readFeature(db, INDEX, []);
  if (!Array.isArray(index) || index.some((entry) =>
    !BACKUP_ID.test(entry?.id || "") ||
    !Number.isSafeInteger(entry.players) ||
    !entry.counts || typeof entry.counts !== "object"
  )) throw new Error("Invalid reset backup index");
  return index;
}

function keepResetBackups(index) {
  const newest = index.slice(0, 3);
  const largest = index.reduce((best, entry) => entry.players > best.players ? entry : best);
  if (!newest.some((entry) => entry.id === largest.id)) newest.push(largest);
  return newest;
}

async function listTables(db) {
  const rows = await db.read(
    `SELECT name FROM sqlite_master WHERE type = 'table'
      AND (name IN ('accounts', 'players', 'sessions') OR name GLOB 'player_*')
      ORDER BY name`
  );
  const tables = rows.map((row) => row.name);
  for (const table of REQUIRED) {
    if (!tables.includes(table)) throw new Error(`Missing reset table: ${table}`);
  }
  return tables;
}

function clearPlayers(tables) {
  return tables.filter((table) =>
    !["accounts", "players", FEATURE_STATE, "player_lv_relation"].includes(table)
  ).map((table) => statement(`DELETE FROM ${name(table)}`)).concat(
    statement("DELETE FROM players"),
    statement(
      `DELETE FROM player_feature_state
        WHERE NOT (
          (player_id LIKE 'acct:%' AND lower(feature) NOT GLOB '*otp*')
          OR (player_id = '__global__' AND feature IN (${KEEP_GLOBAL.map(() => "?").join(", ")}))
          OR (player_id = ? AND feature = ?)
        )`,
      [...KEEP_GLOBAL, SNAPSHOT_CONFIG_PID, SNAPSHOT_CONFIG_FEATURE]
    )
  );
}

const restoreKeep = `(
  (player_id = '__global__' AND feature IN ('${INDEX}', '${SEQ}', '${AUDIT}'))
  OR (player_id LIKE 'acct:%' AND feature GLOB 'reset_gift_claimed:*')
)`;

async function restoreStatements(db, tables, entry) {
  const backedUp = tables.filter((table) => table !== "sessions");
  if (backedUp.length !== Object.keys(entry.counts).length) {
    throw new Error("Backup schema differs from current schema");
  }
  const columns = new Map();
  for (const table of backedUp) {
    const backup = backupName(entry.id, table);
    if (!Object.hasOwn(entry.counts, table) ||
        await countRows(db, backup) !== entry.counts[table]) {
      throw new Error(`Invalid backup row count: ${table}`);
    }
    const source = (await db.read(`PRAGMA table_info(${backup})`)).map((row) => row.name);
    const target = (await db.read(`PRAGMA table_info(${name(table)})`)).map((row) => row.name);
    if (source.length !== target.length || source.some((column) => !target.includes(column))) {
      throw new Error(`Incompatible backup columns: ${table}`);
    }
    columns.set(table, target);
  }

  const writes = tables
    .filter((table) => !["accounts", "players", FEATURE_STATE].includes(table))
    .map((table) => statement(`DELETE FROM ${name(table)}`));
  writes.push(
    statement("DELETE FROM players"),
    statement(`DELETE FROM player_feature_state WHERE NOT ${restoreKeep}`)
  );

  const order = ["accounts", "players", ...backedUp.filter((table) =>
    table !== "accounts" && table !== "players"
  )];
  for (const table of order) {
    const target = columns.get(table);
    const source = target.map((column) => {
      if (table === SNAPSHOTS && column === "owner_node") return "''";
      if (table === SNAPSHOTS && column === "lease_until") return "0";
      return name(column);
    });
    const conflict = table === "accounts" ? "ON CONFLICT(account_id) DO NOTHING" : "";
    const where = table === FEATURE_STATE ? `WHERE NOT ${restoreKeep}` : "WHERE 1";
    writes.push(statement(
      `INSERT INTO ${name(table)} (${target.map(name).join(", ")})
       SELECT ${source.join(", ")} FROM ${backupName(entry.id, table)} ${where} ${conflict}`
    ));
  }
  return writes;
}

export async function exportServerReset(conn, turso, file, host, createdAt, isCancelled = () => false) {
  let stage = "mở SQLite";
  let output;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = database(conn, turso, 4);
    stage = "đọc danh sách bảng";
    if (isCancelled()) throw new Error("Export cancelled");
    const tables = (await listTables(db)).filter((table) => table !== "sessions");
    stage = "tạo file sao lưu";
    output = new DatabaseSync(file);
    output.exec("BEGIN");
    output.exec("CREATE TABLE inu_export_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const meta = output.prepare("INSERT INTO inu_export_meta (key, value) VALUES (?, ?)");
    meta.run("format", "1");
    meta.run("host", host);
    meta.run("createdAt", String(createdAt));

    for (const table of tables) {
      stage = `xuất bảng ${table}`;
      if (isCancelled()) throw new Error("Export cancelled");
      const pageSize = table === SNAPSHOTS ? 50 : 1000;
      const columns = (await db.read(`PRAGMA table_info(${name(table)})`)).map((row) => row.name);
      const rowid = ["_rowid_", "rowid", "oid"].find((alias) =>
        !columns.some((column) => column.toLowerCase() === alias)
      );
      if (!rowid || !columns.length) throw new Error(`Cannot export table: ${table}`);

      output.exec(`CREATE TABLE ${name(table)} (${columns.map(name).join(", ")})`);
      const placeholders = columns.map(() => "?").join(", ");
      const insert = output.prepare(`INSERT INTO ${name(table)} VALUES (${placeholders})`);
      // Carry blobs and full-width integers through the existing Turso decoder as text.
      const projection = columns.map((column, i) => {
        const col = name(column);
        return `typeof(${col}) AS k${i},
          CASE typeof(${col})
            WHEN 'blob' THEN hex(${col})
            WHEN 'integer' THEN CAST(${col} AS TEXT)
            ELSE ${col}
          END AS v${i}`;
      }).join(", ");
      const key = `src.${name(rowid)}`;
      let cursor = null;
      for (;;) {
        if (!turso) await new Promise((resolve) => setImmediate(resolve));
        if (isCancelled()) throw new Error("Export cancelled");
        const rows = await db.read(
          `SELECT CAST(${key} AS TEXT) AS cursor, ${projection}
             FROM ${name(table)} AS src
             ${cursor === null ? "" : `WHERE ${key} > CAST(? AS INTEGER)`}
            ORDER BY ${key} LIMIT ${pageSize}`,
          cursor === null ? [] : [cursor]
        );
        if (isCancelled()) throw new Error("Export cancelled");
        for (const row of rows) {
          insert.run(...columns.map((_, i) => {
            const value = row[`v${i}`];
            const kind = row[`k${i}`];
            if (kind === "blob") return Buffer.from(value, "hex");
            if (kind === "integer") return BigInt(value);
            return value;
          }));
        }
        if (rows.length < pageSize) break;
        cursor = rows[rows.length - 1].cursor;
      }
    }
    stage = "ghi file sao lưu";
    output.exec("COMMIT");
  } catch (error) {
    error.message = `${stage}: ${error.message}`;
    throw error;
  } finally {
    output?.close();
  }
}

function importedRow(backup, columns, row, turso) {
  const params = [];
  const values = columns.map((column) => {
    const value = row[column];
    if (turso && value instanceof Uint8Array) return `X'${Buffer.from(value).toString("hex")}'`;
    if (turso && typeof value === "bigint") {
      params.push(String(value));
      return "CAST(? AS INTEGER)";
    }
    params.push(value);
    return turso && typeof value === "number" ? "CAST(? AS REAL)" : "?";
  });
  return statement(
    `INSERT INTO ${backup} (${columns.map(name).join(", ")}) VALUES (${values.join(", ")})`,
    params
  );
}

export async function importServerReset(conn, turso, file, host, formatVietnamTime) {
  const db = database(conn, turso);
  const id = randomUUID().replaceAll("-", "");
  const copied = [];
  let input;
  let localTransaction = false;
  let publishing = false;
  let index;
  let stage = "mở SQLite";

  try {
    const { DatabaseSync } = await import("node:sqlite");
    stage = "đọc danh sách bảng";
    const tables = (await listTables(db)).filter((table) => table !== "sessions");
    const columns = new Map();
    for (const table of tables) {
      stage = `đọc cấu trúc bảng ${table}`;
      columns.set(table, (await db.read(`PRAGMA table_info(${name(table)})`)).map((row) => row.name));
    }
    stage = "đọc danh sách bản sao";
    index = await readIndex(db);

    stage = "kiểm tra file sao lưu";
    const tableNames = new Set();
    let meta;
    try {
      input = new DatabaseSync(file, { readOnly: true });
      input.exec("PRAGMA trusted_schema = OFF");
      for (const row of input.prepare("PRAGMA main.table_list").all()) {
        if (row.type === "table") tableNames.add(row.name);
      }
      if (tableNames.has("inu_export_meta")) {
        const fields = input.prepare("PRAGMA main.table_xinfo(inu_export_meta)").all();
        if (fields.length === 2 && fields.every((field) =>
          field.hidden === 0 && ["key", "value"].includes(field.name)
        )) {
          meta = input.prepare(
            `SELECT key, value FROM main.inu_export_meta NOT INDEXED
              WHERE key IN ('format', 'host') LIMIT 3`
          ).all();
        }
      }
    } catch {
      throw new ResetError(400, "File SQLite không hợp lệ hoặc không đọc được");
    }

    if (meta?.length !== 2 || meta.filter((row) => row.key === "format").length !== 1 ||
        meta.find((row) => row.key === "format")?.value !== "1") {
      throw new ResetError(400, "File sao lưu phải có định dạng phiên bản 1");
    }
    if (meta.find((row) => row.key === "host")?.value !== host) {
      throw new ResetError(400, "File sao lưu thuộc máy chủ khác");
    }
    for (const table of tables) {
      if (!tableNames.has(table)) throw new ResetError(400, `File sao lưu thiếu bảng ${table}`);
      const fields = input.prepare(`PRAGMA main.table_xinfo(${name(table)})`).all();
      const target = columns.get(table);
      if (fields.length !== target.length || fields.some((field) =>
        field.hidden !== 0 || !target.includes(field.name)
      )) {
        throw new ResetError(400, `Các cột của bảng ${table} không khớp với máy chủ`);
      }
    }

    if (!turso) {
      conn.commit();
      conn.exec("BEGIN IMMEDIATE");
      localTransaction = true;
    }

    const counts = {};
    for (const table of tables) {
      stage = `nạp bảng ${table}`;
      const backup = backupName(id, table);
      const target = columns.get(table);
      copied.push(backup);
      await db.write([statement(`CREATE TABLE ${backup} AS SELECT * FROM ${name(table)} WHERE 0`)]);
      const source = `main.${name(table)} NOT INDEXED`;
      counts[table] = verifiedCount(input.prepare(`SELECT COUNT(*) AS n FROM ${source}`).get());
      const scan = input.prepare(`SELECT ${target.map(name).join(", ")} FROM ${source}`);
      scan.setReadBigInts(true);
      const batchSize = table === SNAPSHOTS ? 20 : 200;
      let batch = [];
      for (const row of scan.iterate()) {
        batch.push(importedRow(backup, target, row, turso));
        if (batch.length === batchSize) {
          await db.write(batch);
          batch = [];
        }
      }
      await db.write(batch);
      if (await countRows(db, backup) !== counts[table]) {
        throw new Error(`Backup verification failed: ${table}`);
      }
    }
    input.close();
    input = null;

    stage = "đếm người chơi trong bản sao";
    const players = await countPlayers(db, backupName(id, "players"), backupName(id, SNAPSHOTS));
    const accounts = counts.accounts;
    const createdAtText = formatVietnamTime(nowTs());
    const nextIndex = keepResetBackups([{ id, createdAtText, players, counts }, ...index]);
    stage = "ghi danh sách bản sao";
    publishing = true;
    await db.write([putFeature(INDEX, nextIndex)]);
    if (localTransaction) {
      conn.exec("COMMIT");
      localTransaction = false;
    }

    for (const old of index.filter((item) => !nextIndex.some((kept) => kept.id === item.id))) {
      try {
        await db.write(Object.keys(old.counts).map((table) =>
          statement(`DROP TABLE IF EXISTS ${backupName(old.id, table)}`)
        ));
        if (!turso) conn.commit();
      } catch (error) {
        console.error("[ServerReset] Could not prune backup", old.id, error);
      }
    }
    return { ok: true, backupId: id, players, accounts, createdAtText };
  } catch (error) {
    try {
      if (localTransaction) conn.exec("ROLLBACK");
      if (turso && copied.length > 0) {
        // A lost response may mean the index write committed; restore it before removing its tables.
        if (publishing) await db.write([putFeature(INDEX, index)]);
        await db.write(copied.map((table) => statement(`DROP TABLE IF EXISTS ${table}`)));
      }
    } catch (cleanupError) {
      console.error("[ServerReset] Import cleanup failed", cleanupError);
    }
    error.message = `${stage}: ${error.message}`;
    throw error;
  } finally {
    input?.close();
  }
}

export function validateServerReset(action, body) {
  if (action === "restore") {
    if (body?.confirm !== "KHOIPHUC" ||
        typeof body.backupId !== "string" || !BACKUP_ID.test(body.backupId)) {
      throw new ResetError(400, "Cần confirm KHOIPHUC và backupId hợp lệ");
    }
    return;
  }
  const gift = body?.gift;
  if (body?.confirm !== "RESET" || typeof gift?.title !== "string" ||
      typeof gift.content !== "string" || !Array.isArray(gift.resources) ||
      gift.resources.some((item) =>
        !Number.isSafeInteger(item?.ResourceTypeSub) || item.ResourceTypeSub <= 0 ||
        !Number.isSafeInteger(item.ModelId) || item.ModelId < 0 ||
        !Number.isSafeInteger(item.Num) || item.Num <= 0 ||
        ([1111, 1112].includes(item.ResourceTypeSub) && item.ModelId !== 0)
      )) {
    throw new ResetError(400, "Cần confirm RESET và gift hợp lệ");
  }
}

export async function previewServerReset(conn, turso) {
  const db = database(conn, turso);
  const accounts = await countRows(db, '"accounts"');
  const players = await countPlayers(db);
  const ledger = await readFeature(db, "admin_charge_orders", null);
  const backups = (await readIndex(db)).map(({ id, createdAtText, players }) =>
    ({ id, createdAtText, players })
  );
  const gift = await readFeature(db, GIFT, null);
  return {
    ok: true,
    counts: { accounts, players, chargeOrders: ledger?.orders?.length ?? 0 },
    backups,
    gift: gift ? { resources: gift.resources } : null,
  };
}

export async function applyServerReset(conn, turso, action, body, {
  requireRestart, appendAuditLog, formatVietnamTime,
}) {
  const local = database(conn, null);
  const db = turso ? database(null, turso) : local;
  const id = randomUUID().replaceAll("-", "");
  const copied = [];
  let destructiveAttempted = false;
  let localTransaction = false;
  let index;
  let stage = "đọc danh sách bảng";
  try {
    const tables = await listTables(db);
    stage = "đọc danh sách bản sao";
    index = await readIndex(db);
    const entry = index.find((item) => item.id === body.backupId);
    if (action === "restore" && !entry) throw new ResetError(404, "Không tìm thấy bản sao lưu");
    let nextIndex = index;

    stage = "mở giao dịch";
    if (!turso) {
      conn.commit();
      conn.exec("BEGIN IMMEDIATE");
      localTransaction = true;
    }

    let writes;
    let result;
    if (action === "execute") {
      const counts = {};
      for (const table of tables.filter((table) => table !== "sessions")) {
        stage = `sao lưu bảng ${table}`;
        const backup = backupName(id, table);
        copied.push(backup);
        await db.write([statement(`CREATE TABLE ${backup} AS SELECT * FROM ${name(table)}`)]);
        counts[table] = await countRows(db, name(table));
        if (await countRows(db, backup) !== counts[table]) {
          throw new Error(`Backup verification failed: ${table}`);
        }
      }
      stage = "đếm người chơi trong bản sao";
      const players = await countPlayers(db, backupName(id, "players"), backupName(id, SNAPSHOTS));
      const at = nowTs();
      nextIndex = keepResetBackups([{ id, createdAtText: formatVietnamTime(at), players, counts }, ...index]);
      stage = "chuẩn bị xoá dữ liệu";
      const giftcodes = await readFeature(db, "admin_giftcodes", null);
      if (giftcodes !== null && !Array.isArray(giftcodes)) throw new Error("Invalid giftcode data");
      writes = clearPlayers(tables);
      if (giftcodes !== null) {
        writes.push(putFeature("admin_giftcodes", giftcodes.map((code) =>
          ({ ...code, usedBy: [], usedCount: 0 })
        )));
      }
      writes.push(putFeature(GIFT, {
        id: nextNumericEntityId("88"), at,
        title: body.gift.title, content: body.gift.content, resources: body.gift.resources,
      }));
      result = { ok: true, backupId: id, deletedPlayers: players, restarting: true };
    } else {
      stage = "kiểm tra bản sao";
      writes = await restoreStatements(db, tables, entry);
      result = { ok: true, restoredPlayers: entry.players, restarting: true };
    }

    stage = "chuẩn bị nhật ký";
    const audit = await readFeature(db, AUDIT, { list: [] });
    const previous = Array.isArray(audit) ? audit : audit.list;
    const auditEntry = appendAuditLog(null, {
      action: `server-reset.${action}`,
      category: "system",
      summary: action === "execute" ? "Đặt lại dữ liệu máy chủ" : "Khôi phục dữ liệu máy chủ",
      detail: { backupId: action === "execute" ? id : entry.id },
    });
    writes.push(putFeature(AUDIT, { list: [auditEntry, ...(previous ?? [])].slice(0, 200) }));

    if (turso && action === "execute") {
      stage = "ghi danh sách bản sao";
      // Keep the verified copy discoverable even if the destructive commit has an ambiguous result.
      await db.write([putFeature(INDEX, [nextIndex[0], ...index])]);
    }
    writes.push(putFeature(INDEX, nextIndex));

    stage = action === "execute" ? "xoá dữ liệu" : "khôi phục dữ liệu";
    if (turso) {
      destructiveAttempted = true;
      const batch = db.write(writes, 180_000);
      requireRestart();
      await batch;

      try {
        const localTables = await listTables(local);
        conn.commit();
        conn.exec("BEGIN IMMEDIATE");
        try {
          for (const { sql, params } of clearPlayers(localTables)) conn.execute(sql, params);
          conn.exec("COMMIT");
        } catch (error) {
          try {
            conn.exec("ROLLBACK");
          } catch (cleanupError) {
            console.error("[ServerReset] Local SQLite rollback failed", cleanupError);
          }
          throw error;
        }
      } catch (error) {
        console.error("[ServerReset] xoá dữ liệu SQLite cục bộ:", error);
      }
    } else {
      for (const { sql, params } of writes) conn.execute(sql, params);
      stage = "commit SQLite cục bộ";
      conn.exec("COMMIT");
      localTransaction = false;
      requireRestart();
    }

    if (action === "execute") {
      for (const old of index.filter((item) => !nextIndex.some((kept) => kept.id === item.id))) {
        try {
          await db.write(Object.keys(old.counts).map((table) =>
            statement(`DROP TABLE IF EXISTS ${backupName(old.id, table)}`)
          ));
          if (!turso) conn.commit();
        } catch (error) {
          console.error("[ServerReset] Could not prune backup", old.id, error);
        }
      }
    }
    return result;
  } catch (error) {
    try {
      if (localTransaction) conn.exec("ROLLBACK");
      if (turso && !destructiveAttempted && action === "execute" && copied.length > 0) {
        await db.write([putFeature(INDEX, index)]);
        await db.write(copied.map((table) => statement(`DROP TABLE IF EXISTS ${table}`)));
      }
    } catch (cleanupError) {
      console.error("[ServerReset] Reset cleanup failed", cleanupError);
    }
    error.message = `${stage}: ${error.message}`;
    throw error;
  }
}

export function pendingServerResetGift(conn, playerId) {
  const giftRow = conn.execute(
    "SELECT data_json FROM player_feature_state WHERE player_id = '__global__' AND feature = ?",
    [GIFT]
  ).fetchone();
  if (!giftRow) return null;

  const gift = JSON.parse(giftRow.data_json);
  const feature = `reset_gift_claimed:${gift.id}`;
  const eligible = conn.execute(
    `SELECT a.account_id
       FROM players p JOIN accounts a ON a.account_id = p.account_id
       LEFT JOIN player_feature_state claim
         ON claim.player_id = 'acct:' || a.account_id AND claim.feature = ?
      WHERE p.player_id = ? AND a.created_at <= ? AND claim.player_id IS NULL`,
    [feature, String(playerId), gift.at]
  ).fetchone();
  return eligible ? { gift, scope: `acct:${eligible.account_id}`, feature } : null;
}