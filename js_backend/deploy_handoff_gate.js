/**
 * js_backend/deploy_handoff_gate.js
 * Coordinates zero-downtime deploy handoffs on Render using Turso as lock/state coordination.
 * Prevents new instances from reading stale state while old instances perform shutdown flushes.
 */

const nowSec = () => Math.floor(Date.now() / 1000);

export class DeployHandoffGate {
  constructor({
    turso,
    nodeId,
    scope = String(process.env.RENDER_SERVICE_ID || '').trim(),
    aliveWindowSec = 90,
    heartbeatMs = 30000,
    maxGateMs = 60000,
  } = {}) {
    this.turso = turso;
    this.nodeId = String(nodeId || '').trim();
    this.scope = scope;
    this.aliveWindowSec = aliveWindowSec;
    this.heartbeatMs = heartbeatMs;
    this.maxGateMs = maxGateMs;

    this.featureKey = `snap_node:${this.scope}:${this.nodeId}`;
    this.prefix = `snap_node:${this.scope}:`;

    this._bootAt = nowSec();
    this._startedAt = null;
    this._openedAt = null;
    this._openReason = null;
    this._open = false;
    this._shuttingDown = false;
    this._predecessors = [];
    this._callbacks = [];

    this._heartbeatTimer = null;
    this._pollTimer = null;

    this._openPromise = new Promise((resolve) => {
      this._resolveOpen = resolve;
    });
  }

  isOpen() {
    return this._open;
  }

  _openGate(reason) {
    if (this._open) return;
    this._open = true;
    this._openedAt = Date.now();
    this._openReason = reason;
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    console.log(`[DeployGate] Gate opened (${reason}) after ${this._openedAt - this._startedAt}ms`);
    this._resolveOpen(true);
    for (const fn of this._callbacks) {
      try { fn(); } catch (err) { console.warn('[DeployGate] onOpen callback error:', err); }
    }
    this._callbacks = [];
  }

  onOpen(fn) {
    if (typeof fn !== 'function') return;
    if (this._open) {
      queueMicrotask(() => {
        try { fn(); } catch (err) { console.warn('[DeployGate] onOpen callback error:', err); }
      });
    } else {
      this._callbacks.push(fn);
    }
  }

  async waitOpen(maxMs = 12000) {
    if (this._open) return true;
    let timer;
    const timeoutP = new Promise((res) => { timer = setTimeout(res, maxMs); });
    await Promise.race([this._openPromise, timeoutP]);
    clearTimeout(timer);
    return this._open;
  }

  async _saveNodeState(shutdownAt = 0, opts = { timeoutMs: 5000, retries: 2 }) {
    if (!this.turso || !this.nodeId) return;
    const payload = JSON.stringify({
      nodeId: this.nodeId,
      bootAt: this._bootAt,
      aliveAt: nowSec(),
      shutdownAt,
    });
    const sql = `INSERT INTO player_feature_state (player_id, feature, data_json)
                 VALUES ('__admin__', ?, ?)
                 ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`;
    await this.turso.executeBatch([{ sql, params: [this.featureKey, payload] }], opts);
  }

  async start() {
    this._startedAt = Date.now();
    if (!this.turso || !this.nodeId) {
      this._openGate('missing turso client or nodeId');
      return;
    }

    try {
      await this._saveNodeState(0);

      const listSql = `SELECT feature, data_json FROM player_feature_state
                       WHERE player_id = '__admin__' AND substr(feature, 1, ?) = ?`;
      const res = await this.turso.executeBatch([{ sql: listSql, params: [this.prefix.length, this.prefix] }]);
      const rows = res?.[0]?.rows || [];
      const now = nowSec();
      const pruneStmts = [];
      const activePredecessors = [];

      for (const row of rows) {
        const feat = row.feature ?? row[0];
        const rawJson = row.data_json ?? row[1];
        if (feat === this.featureKey) continue;

        let data = {};
        try { data = JSON.parse(rawJson || '{}'); } catch { /* ignore corrupted */ }
        const otherNode = data.nodeId || feat.replace(this.prefix, '');
        const aliveAt = Number(data.aliveAt) || 0;
        const shutdownAt = Number(data.shutdownAt) || 0;

        if (Math.max(aliveAt, shutdownAt) < now - 86400) {
          pruneStmts.push({ sql: `DELETE FROM player_feature_state WHERE player_id='__admin__' AND feature = ?`, params: [feat] });
          continue;
        }

        if (shutdownAt <= 0 && aliveAt >= now - this.aliveWindowSec) {
          activePredecessors.push(otherNode);
        }
      }

      if (pruneStmts.length > 0) {
        this.turso.executeBatch(pruneStmts, { timeoutMs: 3000, retries: 1 }).catch(() => {});
      }

      this._predecessors = activePredecessors;
      this._startHeartbeat();

      if (activePredecessors.length === 0) {
        this._openGate('no active predecessors');
        return;
      }

      console.log(`[DeployGate] Waiting for predecessors to flush: ${activePredecessors.join(', ')}`);
      this._startPoll();
    } catch (err) {
      console.warn('[DeployGate] Fail-open on start error:', err);
      this._openGate('start error fallback');
    }
  }

  _startHeartbeat() {
    this._heartbeatTimer = setInterval(async () => {
      if (this._shuttingDown) return;
      try {
        await this._saveNodeState(0, { timeoutMs: 3000, retries: 1 });
      } catch (err) {
        console.warn('[DeployGate] Heartbeat write failed:', err?.message || err);
      }
    }, this.heartbeatMs);
    this._heartbeatTimer.unref();
  }

  _startPoll() {
    this._pollTimer = setInterval(async () => {
      try {
        if (Date.now() - this._startedAt >= this.maxGateMs) {
          this._openGate(`maxGateMs timeout (${this.maxGateMs}ms reached)`);
          return;
        }

        const listSql = `SELECT feature, data_json FROM player_feature_state
                         WHERE player_id = '__admin__' AND substr(feature, 1, ?) = ?`;
        const res = await this.turso.executeBatch([{ sql: listSql, params: [this.prefix.length, this.prefix] }], { timeoutMs: 2500 });
        const rows = res?.[0]?.rows || [];
        const now = nowSec();

        const pending = this._predecessors.filter((predId) => {
          const targetKey = `${this.prefix}${predId}`;
          const row = rows.find((r) => (r.feature ?? r[0]) === targetKey);
          if (!row) return false;
          try {
            const data = JSON.parse(row.data_json ?? row[1] ?? '{}');
            const shutdownAt = Number(data.shutdownAt) || 0;
            const aliveAt = Number(data.aliveAt) || 0;
            if (shutdownAt > 0) return false;
            if (aliveAt < now - this.aliveWindowSec) return false;
            return true;
          } catch {
            return false;
          }
        });

        if (pending.length === 0) {
          this._openGate('all predecessors flushed or expired');
        }
      } catch (err) {
        console.warn('[DeployGate] Fail-open on poll error:', err);
        this._openGate('poll error fallback');
      }
    }, 1000);
    this._pollTimer.unref();
  }

  async markShutdown() {
    this._shuttingDown = true;
    if (this._heartbeatTimer) clearInterval(this._heartbeatTimer);
    if (this._pollTimer) clearInterval(this._pollTimer);
    try {
      await this._saveNodeState(nowSec(), { timeoutMs: 4000, retries: 1 });
      console.log(`[DeployGate] Marked node ${this.nodeId} shutdown flush complete`);
    } catch (err) {
      console.warn('[DeployGate] Failed to mark shutdown flush:', err?.message || err);
    }
  }

  getStats() {
    return {
      open: this._open,
      scope: this.scope,
      nodeId: this.nodeId,
      predecessors: [...this._predecessors],
      startedAt: this._startedAt,
      openedAt: this._openedAt,
      openReason: this._openReason,
      waitedMs: this._openedAt && this._startedAt ? this._openedAt - this._startedAt : (this._startedAt ? Date.now() - this._startedAt : 0),
    };
  }
}
