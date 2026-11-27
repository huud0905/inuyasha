/**
 * Synchronous Python sqlite3.Connection / Cursor adapter supporting:
 * 1. Local Node.js built-in node:sqlite (DatabaseSync)
 * 2. Cloudflare Durable Object SQLite (ctx.storage.sql)
 * 3. Cloudflare D1 buffered adapter (for env.DB)
 */

const _nodeSqlite =
  typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? process.getBuiltinModule("node:sqlite")
    : null;
const _nodeFs =
  typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? process.getBuiltinModule("node:fs")
    : null;
const _nodePath =
  typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? process.getBuiltinModule("node:path")
    : null;

export function normalizeParam(v) {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  return v;
}

export function normalizeParams(params) {
  if (params === undefined || params === null) return [];
  if (Array.isArray(params)) return params.map(normalizeParam);
  return [normalizeParam(params)];
}

/**
 * Mimics Python sqlite3.Row:
 * - Enumerable column properties (row.player_id, Object.keys(row), { ...row })
 * - Non-enumerable positional properties (row[0], row[1], row.length)
 * - Iterable via [Symbol.iterator]
 */
export function makeRow(rawObj, colNames = null) {
  if (!rawObj || typeof rawObj !== "object") return rawObj;
  const cols = colNames && colNames.length ? colNames : Object.keys(rawObj);
  const row = {};
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    row[col] = rawObj[col];
  }
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    Object.defineProperty(row, i, {
      value: rawObj[col],
      enumerable: false,
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(row, "length", {
    value: cols.length,
    enumerable: false,
    configurable: true,
  });
  Object.defineProperty(row, Symbol.iterator, {
    enumerable: false,
    value: function* () {
      for (let i = 0; i < cols.length; i++) {
        yield rawObj[cols[i]];
      }
    },
  });
  return row;
}

function stripSqlStringsAndComments(sql) {
  return String(sql || "")
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:""|[^"])*"/g, '""');
}

export function isReturningQuery(sql) {
  const clean = stripSqlStringsAndComments(sql).trim().toUpperCase();
  if (
    clean.startsWith("SELECT") ||
    clean.startsWith("PRAGMA") ||
    clean.startsWith("WITH") ||
    clean.startsWith("EXPLAIN")
  ) {
    return true;
  }
  return /\bRETURNING\b/.test(clean);
}

export class SqlCursor {
  constructor(conn) {
    this._conn = conn;
    this._rows = [];
    this._idx = 0;
    this.rowcount = 0;
    this.lastrowid = 0;
  }

  execute(sql, params = []) {
    const res = this._conn._runQuery(sql, normalizeParams(params));
    this._rows = res.rows || [];
    this._idx = 0;
    this.rowcount = res.changes ?? this._rows.length;
    this.lastrowid = res.lastInsertRowid ?? 0;
    return this;
  }

  executemany(sql, seqOfParams) {
    let total = 0;
    for (const p of seqOfParams || []) {
      const res = this._conn._runQuery(sql, normalizeParams(p));
      total += res.changes ?? 0;
    }
    this._rows = [];
    this._idx = 0;
    this.rowcount = total;
    return this;
  }

  fetchone() {
    if (this._idx >= this._rows.length) return null;
    return this._rows[this._idx++];
  }

  fetchall() {
    if (this._idx >= this._rows.length) return [];
    const rest = this._rows.slice(this._idx);
    this._idx = this._rows.length;
    return rest;
  }

  [Symbol.iterator]() {
    return this.fetchall()[Symbol.iterator]();
  }
}

export class NodeSqliteConnection {
  constructor(db) {
    this._db = db;
    this._stmts = new Map();
    this._inTx = false;
  }

  _stmt(sql) {
    let s = this._stmts.get(sql);
    if (!s) {
      s = this._db.prepare(sql);
      this._stmts.set(sql, s);
    }
    return s;
  }

  _ensureTx() {
    if (!this._inTx && !this._db.isTransaction) {
      // Auto-begin deferred transaction only when writing if desired;
      // keeping autocommit behavior compatible with explicit commit/rollback:
    }
  }

  _runQuery(sql, params) {
    const trimmed = String(sql || "").trim();
    if (!trimmed) return { rows: [], changes: 0 };

    // Multi-statement DDL without bindings
    if (params.length === 0 && /;[\s\S]*\S/.test(trimmed)) {
      this._db.exec(trimmed);
      return { rows: [], changes: 0 };
    }

    const stmt = this._stmt(trimmed);
    if (isReturningQuery(trimmed)) {
      let colNames = null;
      if (typeof stmt.columns === "function") {
        try {
          colNames = stmt.columns().map((c) => c.name);
        } catch {
          colNames = null;
        }
      }
      const rawRows = stmt.all(...params);
      const rows = rawRows.map((r) => makeRow(r, colNames));
      return { rows, changes: rows.length };
    }

    const info = stmt.run(...params);
    return {
      rows: [],
      changes: Number(info?.changes ?? 0),
      lastInsertRowid: Number(info?.lastInsertRowid ?? 0),
    };
  }

  execute(sql, params = []) {
    return new SqlCursor(this).execute(sql, params);
  }

  executemany(sql, seqOfParams) {
    return new SqlCursor(this).executemany(sql, seqOfParams);
  }

  exec(sql) {
    this._db.exec(String(sql));
  }

  cursor() {
    return new SqlCursor(this);
  }

  commit() {
    if (this._inTx) {
      try {
        this._db.exec("COMMIT");
      } catch {
        // ignore if no active tx
      }
      this._inTx = false;
    }
  }

  rollback() {
    if (this._inTx) {
      try {
        this._db.exec("ROLLBACK");
      } catch {
        // ignore
      }
      this._inTx = false;
    }
  }

  close() {
    this._stmts.clear();
    if (this._db && typeof this._db.close === "function") {
      try {
        this._db.close();
      } catch {
        // ignore double close
      }
    }
  }
}

export class NodeSqliteDB {
  constructor(dbPath) {
    if (!_nodeSqlite) {
      throw new Error("node:sqlite is unavailable in this runtime");
    }
    this.dbPath = String(dbPath);
    if (_nodeFs && _nodePath && this.dbPath !== ":memory:") {
      _nodeFs.mkdirSync(_nodePath.dirname(this.dbPath), { recursive: true });
    }
    // Verify we can open and enable WAL
    const conn = this.getConnection();
    try {
      if (this.dbPath !== ":memory:") {
        conn.execute("PRAGMA journal_mode=WAL;");
      }
      conn.execute("PRAGMA foreign_keys=ON;");
    } finally {
      conn.close();
    }
  }

  getConnection() {
    const db = new _nodeSqlite.DatabaseSync(this.dbPath);
    db.exec("PRAGMA busy_timeout=5000;");
    db.exec("PRAGMA foreign_keys=ON;");
    return new NodeSqliteConnection(db);
  }
}

/**
 * Cloudflare Durable Object SQLite (ctx.storage.sql) synchronous Connection adapter.
 */
export class CloudflareSqlStorageConn {
  constructor(sqlStorage) {
    this._sql = sqlStorage;
    this._writes = [];
  }

  _runQuery(sql, params) {
    const trimmed = String(sql || "").trim();
    if (!trimmed) return { rows: [], changes: 0 };

    // Handle multi-statement schema init
    if (params.length === 0 && /;[\s\S]*\S/.test(trimmed)) {
      const stmts = trimmed
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean);
      for (const s of stmts) {
        this._sql.exec(s);
      }
      return { rows: [], changes: 0 };
    }

    const res = this._sql.exec(trimmed, ...params);
    if (isReturningQuery(trimmed)) {
      const colNames = Array.isArray(res.columnNames) ? res.columnNames : null;
      const rawRows = res.toArray();
      const rows = rawRows.map((r) => makeRow(r, colNames));
      return { rows, changes: rows.length };
    }
    return {
      rows: [],
      changes: Number(res.rowsWritten ?? 0),
    };
  }

  execute(sql, params = []) {
    return new SqlCursor(this).execute(sql, params);
  }

  executemany(sql, seqOfParams) {
    return new SqlCursor(this).executemany(sql, seqOfParams);
  }

  exec(sql) {
    this._runQuery(sql, []);
  }

  cursor() {
    return new SqlCursor(this);
  }

  commit() {}
  rollback() {}
  close() {}
}

/**
 * Cloudflare D1 buffered connection:
 * Stores queued write statements for async batch flushing via flushToD1(d1).
 * For full synchronous SQL compatibility on Cloudflare Workers, prefer
 * Cloudflare Durable Object SQLite (CloudflareSqlStorageConn).
 */
export class CloudflareD1BufferedConn {
  constructor(d1Database, memoryBackingConn = null) {
    this._d1 = d1Database;
    this._backing = memoryBackingConn;
    this._writeQueue = [];
  }

  _runQuery(sql, params) {
    if (!isReturningQuery(sql)) {
      this._writeQueue.push({ sql, params });
    }
    if (this._backing) {
      return this._backing._runQuery(sql, params);
    }
    return { rows: [], changes: 0 };
  }

  execute(sql, params = []) {
    return new SqlCursor(this).execute(sql, params);
  }

  executemany(sql, seqOfParams) {
    return new SqlCursor(this).executemany(sql, seqOfParams);
  }

  exec(sql) {
    if (this._backing) this._backing.exec(sql);
  }

  cursor() {
    return new SqlCursor(this);
  }

  async flushToD1() {
    if (!this._d1 || this._writeQueue.length === 0) return;
    const stmts = this._writeQueue.map((w) => this._d1.prepare(w.sql).bind(...w.params));
    this._writeQueue = [];
    await this._d1.batch(stmts);
  }

  commit() {}
  rollback() {
    this._writeQueue = [];
  }
  close() {}
}
