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
    if (s) {
      // Touch for LRU ordering
      this._stmts.delete(sql);
      this._stmts.set(sql, s);
      return s;
    }
    if (this._stmts.size >= 500) {
      const oldestKey = this._stmts.keys().next().value;
      const oldestStmt = this._stmts.get(oldestKey);
      if (oldestStmt && typeof oldestStmt.finalize === "function") {
        try { oldestStmt.finalize(); } catch {}
      }
      this._stmts.delete(oldestKey);
    }
    s = this._db.prepare(sql);
    this._stmts.set(sql, s);
    return s;
  }

  begin() {
    if (!this._inTx && !this._db.isTransaction) {
      try {
        this._db.exec("BEGIN");
        this._inTx = true;
      } catch {
        // ignore if already in tx
      }
    }
  }

  _ensureTx() {
    if (!this._inTx && !this._db.isTransaction) {
      this.begin();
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

    if (this._autoTx && isWriteQuery(trimmed)) {
      this._ensureTx();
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
        if (this._db.isTransaction) {
          this._db.exec("COMMIT");
        }
      } finally {
        this._inTx = false;
      }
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
    this._sharedDb = new _nodeSqlite.DatabaseSync(this.dbPath);
    this._sharedDb.exec("PRAGMA busy_timeout=5000;");
    if (this.dbPath !== ":memory:") {
      this._sharedDb.exec("PRAGMA journal_mode=WAL;");
      this._sharedDb.exec("PRAGMA synchronous=NORMAL;");
    }
    this._sharedDb.exec("PRAGMA temp_store=MEMORY;");
    this._sharedDb.exec("PRAGMA cache_size=-8000;");
    this._sharedDb.exec("PRAGMA foreign_keys=ON;");
    this._sharedConn = new NodeSqliteConnection(this._sharedDb);
    this._sharedConn._autoTx = true;
  }

  getConnection() {
    const shared = this._sharedConn;
    const handle = {
      _sharedConn: shared,
      _txActive: false,
      execute: (sql, params) => {
        const wasInTx = shared._inTx;
        const res = shared.execute(sql, params);
        if (!wasInTx && shared._inTx) handle._txActive = true;
        return res;
      },
      executemany: (sql, seq) => {
        const wasInTx = shared._inTx;
        const res = shared.executemany(sql, seq);
        if (!wasInTx && shared._inTx) handle._txActive = true;
        return res;
      },
      exec: (sql) => shared.exec(sql),
      cursor: () => {
        const cursor = shared.cursor();
        const wrapped = {
          execute: (sql, params) => {
            const wasInTx = shared._inTx;
            cursor.execute(sql, params);
            if (!wasInTx && shared._inTx) handle._txActive = true;
            return wrapped;
          },
          executemany: (sql, seq) => {
            const wasInTx = shared._inTx;
            cursor.executemany(sql, seq);
            if (!wasInTx && shared._inTx) handle._txActive = true;
            return wrapped;
          },
          fetchone: (...args) => cursor.fetchone(...args),
          fetchall: (...args) => cursor.fetchall(...args),
          [Symbol.iterator]: () => cursor[Symbol.iterator](),
        };
        Object.defineProperties(wrapped, {
          _sharedConn: { value: shared },
          rowcount: { enumerable: true, get: () => cursor.rowcount },
          lastrowid: { enumerable: true, get: () => cursor.lastrowid },
        });
        return wrapped;
      },
      begin: () => {
        const res = shared.begin();
        handle._txActive = true;
        return res;
      },
      commit: () => {
        const res = shared.commit();
        handle._txActive = false;
        return res;
      },
      rollback: () => {
        const res = shared.rollback();
        handle._txActive = false;
        return res;
      },
      _runQuery: (sql, params) => {
        const wasInTx = shared._inTx;
        const res = shared._runQuery(sql, params);
        if (!wasInTx && shared._inTx) handle._txActive = true;
        return res;
      },
      close: () => {
        if (handle._txActive && shared._inTx) {
          shared.rollback();
          handle._txActive = false;
        }
      },
    };
    return handle;
  }

  close() {
    if (this._sharedConn) {
      if (this._sharedConn._inTx) this._sharedConn.commit();
      this._sharedConn.close();
      this._sharedConn = null;
      this._sharedDb = null;
    }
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

export function normalizeTursoPipelineUrl(rawUrl) {
  let u = String(rawUrl || "").trim();
  if (!u) return "";
  if (u.startsWith("libsql://")) {
    u = "https://" + u.slice("libsql://".length);
  }
  u = u.replace(/\/+$/, "");
  if (!u.endsWith("/v2/pipeline")) {
    u += "/v2/pipeline";
  }
  return u;
}

function encodeTursoArg(v) {
  if (v === null || v === undefined) return { type: "null" };
  if (typeof v === "boolean") return { type: "integer", value: v ? "1" : "0" };
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return { type: "null" };
    if (Number.isInteger(v)) return { type: "integer", value: String(v) };
    return { type: "float", value: v };
  }
  return { type: "text", value: String(v) };
}

function decodeTursoCell(cell) {
  if (!cell || cell.type === "null") return null;
  if (cell.type === "integer" || cell.type === "float") return Number(cell.value);
  return cell.value ?? null;
}

const TURSO_DDL_OR_TX_RE = /^(?:CREATE|DROP|ALTER|VACUUM|REINDEX|ATTACH|DETACH|PRAGMA|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/;
const TURSO_WRITE_DML_RE = /^(?:INSERT|UPDATE|DELETE|REPLACE)\b/;

function isTransientTursoSqlError(msg) {
  const s = String(msg || "").toLowerCase();
  return (
    s.includes("sqlite_busy") ||
    s.includes("database is locked") ||
    s.includes("table is locked") ||
    s.includes("stream expired") ||
    s.includes("baton") ||
    s.includes("internal server error")
  );
}

function decodeTursoStmtResult(r) {
  const cols = (r?.cols || []).map((c) => c.name);
  const rows = (r?.rows || []).map((rowCells) => {
    const obj = {};
    for (let c = 0; c < cols.length; c++) {
      obj[cols[c]] = decodeTursoCell(rowCells[c]);
    }
    return obj;
  });
  return { cols, rows };
}

export class TursoHttpClient {
  constructor(dbUrl, authToken) {
    this.pipelineUrl = normalizeTursoPipelineUrl(dbUrl);
    this.authToken = String(authToken || "").trim();
    this.dbName = (() => {
      try {
        const host = new URL(this.pipelineUrl).hostname || "";
        return host.split(".")[0] || host || "turso-db";
      } catch {
        return "turso-db";
      }
    })();
    this.metrics = {
      requests: 0,
      rowsRead: 0,
      rowsWritten: 0,
      bytesSynced: 0,
      lastSyncAt: 0,
    };
    // Do khoá thuê (node_lease.js) đặt: { mayWrite(), fence(), onRejected() }. null = không giới hạn.
    this.writeGuard = null;
    this._inFlightWrites = new Set();
  }

  _recordTursoResultStats(rawResult) {
    if (!rawResult || typeof rawResult !== "object") return;
    const rRead = Number(rawResult.rows_read);
    const rWritten = Number(rawResult.rows_written);
    this.metrics.rowsRead += Number.isFinite(rRead)
      ? rRead
      : (Array.isArray(rawResult.rows) ? rawResult.rows.length : 0);
    this.metrics.rowsWritten += Number.isFinite(rWritten)
      ? rWritten
      : Math.max(0, Number(rawResult.affected_row_count || 0));
  }

  isConfigured() {
    return Boolean(this.pipelineUrl && this.authToken);
  }

  canWrite() {
    return !this.writeGuard || this.writeGuard.mayWrite();
  }

  // Không chờ hay thử lại lệnh ghi đã gửi khi máy chủ mất khoá.
  abortInFlightWrites(reason) {
    const err = new Error(reason);
    let count = 0;
    for (const ac of this._inFlightWrites) {
      ac.abort(err);
      count += 1;
    }
    return count;
  }

  async executeBatch(statements, opts = {}) {
    if (!this.isConfigured() || !statements || statements.length === 0) {
      return [];
    }
    const timeoutMs = Math.max(5000, Number(opts?.timeoutMs) || 25000);
    const maxAttempts = Math.max(1, Number(opts?.retries) || 4);

    let hasDdlOrTx = false;
    let hasWriteDml = false;
    let readOnly = true;
    for (const s of statements) {
      const upper = stripSqlStringsAndComments(s?.sql).trim().toUpperCase();
      if (TURSO_DDL_OR_TX_RE.test(upper)) hasDdlOrTx = true;
      if (TURSO_WRITE_DML_RE.test(upper)) hasWriteDml = true;
      if (!/^(?:SELECT|EXPLAIN|PRAGMA)\b/.test(upper)) readOnly = false;
    }
    const guard = readOnly || opts?.leaseOp ? null : this.writeGuard;
    // Câu kiểm tra khoá đi cùng giao dịch: nếu khoá đã thuộc node khác thì kho dữ liệu tự huỷ cả lô, kể cả khi lô này bị kẹt trên mạng rồi mới tới.
    const fence = guard && !hasDdlOrTx && opts?.transactional !== false ? guard.fence() : null;
    const list = fence ? [fence, ...statements] : statements;
    const useAtomicTxBatch =
      list.length > 1 &&
      opts?.transactional !== false &&
      !hasDdlOrTx &&
      (hasWriteDml || Boolean(fence) || opts?.transactional === true);

    let requests;
    let totalSteps = 0;
    let commitStepIdx = -1;
    if (useAtomicTxBatch) {
      const steps = [{ condition: null, stmt: { sql: "BEGIN", args: [] } }];
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        steps.push({
          condition: { type: "ok", step: i },
          stmt: {
            sql: String(s.sql),
            args: (s.params || []).map(encodeTursoArg),
          },
        });
      }
      commitStepIdx = list.length + 1;
      steps.push({
        condition: { type: "ok", step: list.length },
        stmt: { sql: "COMMIT", args: [] },
      });
      steps.push({
        condition: {
          type: "and",
          conds: [
            { type: "ok", step: 0 },
            { type: "not", cond: { type: "ok", step: commitStepIdx } },
          ],
        },
        stmt: { sql: "ROLLBACK", args: [] },
      });
      totalSteps = steps.length;
      requests = [{ type: "batch", batch: { steps } }, { type: "close" }];
    } else {
      requests = list.map((s) => ({
        type: "execute",
        stmt: {
          sql: String(s.sql),
          args: (s.params || []).map(encodeTursoArg),
        },
      }));
      requests.push({ type: "close" });
    }
    const payload = JSON.stringify({ requests });

    let lastErr = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (guard && !guard.mayWrite()) {
        throw Object.assign(new Error("Turso tạm ngừng ghi: máy chủ chưa có lại khoá"), { writePaused: true });
      }
      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      if (guard && ac) this._inFlightWrites.add(ac);
      const timer = ac ? setTimeout(() => ac.abort(new Error("Turso HTTP request timed out")), timeoutMs) : null;
      try {
        const res = await fetch(this.pipelineUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.authToken}`,
            "Content-Type": "application/json",
          },
          body: payload,
          ...(ac ? { signal: ac.signal } : {}),
        });
        if (!res.ok) {
          if (![429, 500, 502, 503, 504, 520, 521, 522, 523, 524].includes(res.status) || attempt === maxAttempts - 1) {
            const txt = await res.text().catch(() => "");
            throw new Error(`Turso HTTP ${res.status}: ${txt.slice(0, 200)}`);
          }
          try { await res.body?.cancel?.(); } catch {}
          lastErr = new Error(`Turso HTTP ${res.status}`);
        } else {
          const rawText = await res.text();
          const byteLen = typeof Buffer !== "undefined"
            ? Buffer.byteLength(payload, "utf8") + Buffer.byteLength(rawText, "utf8")
            : payload.length + rawText.length;
          this.metrics.requests += 1;
          this.metrics.bytesSynced += byteLen;
          this.metrics.lastSyncAt = Date.now();
          const json = JSON.parse(rawText);
          const results = json?.results || [];
          const parsed = [];
          if (useAtomicTxBatch) {
            const batchItem = results[0];
            if (!batchItem) {
              throw Object.assign(new Error("Turso batch response missing"), { isSqlError: true, transientSql: true });
            }
            if (batchItem.type === "error") {
              const msg = batchItem.error?.message || JSON.stringify(batchItem.error);
              throw Object.assign(new Error(`Turso SQL error: ${msg}`), {
                isSqlError: true,
                transientSql: isTransientTursoSqlError(msg),
              });
            }
            const batchRes = batchItem.response?.result;
            const stepErrors = batchRes?.step_errors;
            const stepResults = batchRes?.step_results;
            if (!batchRes || !Array.isArray(stepErrors) || !Array.isArray(stepResults)) {
              throw Object.assign(new Error("Turso invalid batch response"), { isSqlError: true, transientSql: true });
            }
            for (let k = 0; k < totalSteps; k++) {
              const stepErr = stepErrors[k];
              if (stepErr) {
                const msg = stepErr.message || JSON.stringify(stepErr);
                if (fence && k === 1 && fence.isRejection(msg)) {
                  guard.onRejected();
                  throw Object.assign(new Error("Turso từ chối ghi: khoá đã thuộc node khác"), { writePaused: true });
                }
                throw Object.assign(new Error(`Turso SQL error: ${msg}`), {
                  isSqlError: true,
                  transientSql: isTransientTursoSqlError(msg),
                });
              }
            }
            if (!stepResults[commitStepIdx]) {
              throw Object.assign(new Error("Turso SQL error: transaction batch did not commit"), {
                isSqlError: true,
                transientSql: true,
              });
            }
            for (let i = 0; i < list.length; i++) {
              const r = stepResults[i + 1];
              if (!r) {
                throw Object.assign(new Error(`Turso batch step ${i + 1} result missing`), {
                  isSqlError: true,
                  transientSql: true,
                });
              }
              this._recordTursoResultStats(r);
              parsed.push(decodeTursoStmtResult(r));
            }
          } else {
            for (let i = 0; i < list.length; i++) {
              const item = results[i];
              if (!item) {
                throw Object.assign(new Error(`Turso response missing for statement ${i}`), {
                  isSqlError: true,
                  transientSql: true,
                });
              }
              if (item.type === "error") {
                const msg = item.error?.message || JSON.stringify(item.error);
                throw Object.assign(new Error(`Turso SQL error: ${msg}`), {
                  isSqlError: true,
                  transientSql: isTransientTursoSqlError(msg),
                });
              }
              this._recordTursoResultStats(item.response?.result);
              parsed.push(decodeTursoStmtResult(item.response?.result));
            }
          }
          return fence ? parsed.slice(1) : parsed;
        }
      } catch (err) {
        lastErr = err;
        if (
          attempt === maxAttempts - 1 ||
          err?.writePaused ||
          String(err?.message || "").startsWith("Turso HTTP ") ||
          (err?.isSqlError && !err?.transientSql)
        ) {
          throw err;
        }
      } finally {
        if (timer) clearTimeout(timer);
        if (guard && ac) this._inFlightWrites.delete(ac);
      }
      const jitter = Math.floor(Math.random() * 80);
      await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt) + jitter));
    }
    throw lastErr || new Error("Turso request failed");
  }
}

export function isWriteQuery(sql) {
  const clean = stripSqlStringsAndComments(sql).trim().toUpperCase();
  return (
    clean.startsWith("INSERT") ||
    clean.startsWith("UPDATE") ||
    clean.startsWith("DELETE") ||
    clean.startsWith("REPLACE") ||
    clean.startsWith("CREATE") ||
    clean.startsWith("DROP") ||
    clean.startsWith("ALTER")
  );
}

const DML_WRITE_RE = /^(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;

export class TursoWriteRecorderConn {
  constructor(backingConn) {
    this._backing = backingConn;
    this._pendingWrites = [];
    this._noopSkipped = 0;
  }

  _recordIfWrite(sql, params, changes = null) {
    const trimmed = String(sql || "").trim();
    if (!trimmed) return;
    if (isWriteQuery(trimmed)) {
      if (changes !== null && Number(changes) === 0 && DML_WRITE_RE.test(trimmed)) {
        this._noopSkipped++;
        return;
      }
      this._pendingWrites.push({ sql: trimmed, params: normalizeParams(params) });
    }
  }

  execute(sql, params = []) {
    const cur = this._backing.execute(sql, params);
    this._recordIfWrite(sql, params, cur?.rowcount ?? null);
    return cur;
  }

  executemany(sql, seqOfParams) {
    const cur = this._backing.executemany(sql, seqOfParams);
    const trimmed = String(sql || "").trim();
    if (trimmed && isWriteQuery(trimmed)) {
      const list = Array.isArray(seqOfParams) ? seqOfParams : [...(seqOfParams || [])];
      if (Number(cur?.rowcount) === 0 && DML_WRITE_RE.test(trimmed)) {
        this._noopSkipped += list.length;
      } else {
        for (const p of list) {
          this._pendingWrites.push({ sql: trimmed, params: normalizeParams(p) });
        }
      }
    }
    return cur;
  }

  exec(sql) {
    this._backing.exec(sql);
    const stmts = String(sql || "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of stmts) {
      this._recordIfWrite(s, []);
    }
  }

  cursor() {
    return new SqlCursor(this);
  }

  _runQuery(sql, params) {
    const res = this._backing._runQuery(sql, params);
    this._recordIfWrite(sql, params, res?.changes ?? null);
    return res;
  }

  pendingCount() {
    return this._pendingWrites.length;
  }

  drainNoopSkipped() {
    const n = this._noopSkipped;
    this._noopSkipped = 0;
    return n;
  }

  drainWrites() {
    const out = this._pendingWrites;
    this._pendingWrites = [];
    return out;
  }

  withWriteCheckpoint(run) {
    const writeCount = this._pendingWrites.length;
    const noopSkipped = this._noopSkipped;
    try {
      return run();
    } catch (err) {
      this._pendingWrites.length = writeCount;
      this._noopSkipped = noopSkipped;
      throw err;
    }
  }

  commit() {
    this._backing.commit();
  }
  rollback() {
    this._pendingWrites = [];
    this._backing.rollback();
  }
  close() {}
}

export class SqlJsConnection {
  constructor(sqlJsDb) {
    this._db = sqlJsDb;
  }

  _runQuery(sql, params) {
    const trimmed = String(sql || "").trim();
    if (!trimmed) return { rows: [], changes: 0 };

    if (params.length === 0 && /;[\s\S]*\S/.test(trimmed)) {
      this._db.exec(trimmed);
      return { rows: [], changes: 0 };
    }

    const stmt = this._db.prepare(trimmed);
    try {
      if (params.length > 0) {
        stmt.bind(params);
      }
      if (isReturningQuery(trimmed)) {
        const colNames = stmt.getColumnNames();
        const rows = [];
        while (stmt.step()) {
          const vals = stmt.get();
          const rawObj = {};
          for (let i = 0; i < colNames.length; i++) {
            rawObj[colNames[i]] = vals[i];
          }
          rows.push(makeRow(rawObj, colNames));
        }
        return { rows, changes: rows.length };
      }
      while (stmt.step()) {
        // drain
      }
      return {
        rows: [],
        changes: Number(this._db.getRowsModified() ?? 0),
      };
    } finally {
      stmt.free();
    }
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

  commit() {}
  rollback() {}
  close() {}
}
