/**
 * Hybrid 2-Tier Cluster Load Balancer (Tier B Stateless Compute Offload + Tier A Silent Guest Handoff)
 *
 * Allows an overloaded Render/VPS node (e.g., S3 at launch peak) to:
 *   - Tier B (loadScore >= 55): Silently offload CPU-heavy read-only work (leaderboard merge,
 *     admin export compression) to an idle peer (S2/S1) with instant local fallback.
 *   - Tier A (loadScore >= 75): Silently hand off new solo gameplay sessions via 1-Row
 *     compressed player_snapshots (~20 KB) to an idle peer (S2/S1) using Sticky Leases.
 *     Home-pinned modules (Guild, VietQR Charge, GiftCode, Leaderboard, Admin) automatically
 *     recall the latest 1-row snapshot back to S3 before executing -> 0% dupe, 0% data loss,
 *     100% invisible to players.
 */

import crypto from "node:crypto";
import zlib from "node:zlib";
import { promisify } from "node:util";
import {
  PLAYER_ALL_TABLES,
  SNAPSHOT_UPSERT_SQL,
  serializePlayerSnapshotAsync,
  hydratePlayerSnapshotSync,
} from "./player_snapshot_store.js";
import { TursoHttpClient } from "./db_adapter.js";

const gzipAsync = promisify(zlib.gzip);

export function computeLoadScore({ cpuPct = 0, memPct = 0, eventLoopLagMs = 0 } = {}) {
  const cpu = Math.max(0, Math.min(100, Number(cpuPct) || 0));
  const mem = Math.max(0, Math.min(100, Number(memPct) || 0));
  const lagScore = Math.max(0, Math.min(100, (Number(eventLoopLagMs) || 0) / 2));
  const weighted = cpu * 0.55 + lagScore * 0.25 + mem * 0.20;
  return Math.round(Math.max(cpu, lagScore * 0.85, weighted));
}

async function postPeerJson(url, bodyObj, headers = {}, timeoutMs = 3500, fetchFn = fetch) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  if (typeof t.unref === "function") t.unref();
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(bodyObj || {}),
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function getPeerJson(url, headers = {}, timeoutMs = 2500, fetchFn = fetch) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  if (typeof t.unref === "function") t.unref();
  try {
    const res = await fetchFn(url, {
      method: "GET",
      headers,
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Pure stateless compute tasks that any idle peer can execute on behalf of a busy node.
 */
export async function executeStatelessComputeTask(taskName, payload = {}) {
  const task = String(taskName || "").trim().toLowerCase();
  if (task === "health_ping") {
    return { ok: true, pong: true, echo: payload?.echo ?? null, ts: Date.now() };
  }

  if (task === "leaderboard_merge") {
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    const sortField = String(payload.sortField || "FAP");
    const secondaryField = String(payload.secondaryField || "Lv");
    const limit = Math.max(1, Math.min(500, Math.trunc(Number(payload.limit) || 100)));
    const myPlayerId = String(payload.myPlayerId || "").trim();

    const dedup = new Map();
    for (const r of rows) {
      if (!r || typeof r !== "object") continue;
      const key = String(r.PlayerId ?? r.GuildId ?? r.Id ?? "");
      if (!key) continue;
      const prev = dedup.get(key);
      if (!prev || Number(r[sortField] || 0) > Number(prev[sortField] || 0)) {
        dedup.set(key, r);
      }
    }
    const sorted = [...dedup.values()].sort((a, b) => {
      const diff = Number(b[sortField] || 0) - Number(a[sortField] || 0);
      if (diff !== 0) return diff;
      const diff2 = Number(b[secondaryField] || 0) - Number(a[secondaryField] || 0);
      if (diff2 !== 0) return diff2;
      return String(a.PlayerId || "").localeCompare(String(b.PlayerId || ""));
    });

    let myRank = null;
    const ranked = [];
    for (let i = 0; i < sorted.length; i++) {
      const item = { ...sorted[i], Rank: i + 1 };
      if (myPlayerId && String(item.PlayerId || "") === myPlayerId) {
        myRank = item;
      }
      if (i < limit) ranked.push(item);
    }
    return { ok: true, rows: ranked, myRank, totalCount: sorted.length };
  }

  if (task === "admin_export_compress") {
    const rawStr = typeof payload.json === "string" ? payload.json : JSON.stringify(payload.data ?? {});
    const gz = await gzipAsync(Buffer.from(rawStr, "utf8"), { level: 2 });
    return {
      ok: true,
      rawBytes: Buffer.byteLength(rawStr, "utf8"),
      gzipBytes: gz.length,
      gzipBase64: gz.toString("base64"),
    };
  }

  return { ok: false, error: `Unsupported offload task: ${task}` };
}

export function evictGuestFromLocalRam(conn, playerId) {
  const pid = String(playerId || "").trim();
  if (!pid || pid.startsWith("__")) return false;
  if (typeof conn.begin === "function") conn.begin();
  else conn.exec("BEGIN");
  try {
    const pRow = conn.execute("SELECT account_id FROM players WHERE player_id = ? LIMIT 1", [pid]).fetchone();
    const accId = pRow ? String(pRow.account_id ?? pRow[0] ?? "").trim() : "";
    conn.execute("DELETE FROM sessions WHERE player_id = ?", [pid]);
    for (const tbl of PLAYER_ALL_TABLES) {
      conn.execute(`DELETE FROM "${tbl}" WHERE player_id = ?`, [pid]);
    }
    if (accId) {
      const rem = conn.execute("SELECT 1 FROM players WHERE account_id = ? LIMIT 1", [accId]).fetchone();
      if (!rem) {
        conn.execute("DELETE FROM accounts WHERE account_id = ?", [accId]);
      }
    }
    if (typeof conn.commit === "function") conn.commit();
    else conn.exec("COMMIT");
    return true;
  } catch (err) {
    try {
      if (typeof conn.rollback === "function") conn.rollback();
      else conn.exec("ROLLBACK");
    } catch {}
    throw err;
  }
}

export class ClusterLoadBalancer {
  constructor({
    db,
    snapshotStore = null,
    signPeer,
    getSelfMetrics,
    nodeId = "",
    enabled = true,
    tierBThreshold = 55,
    tierAThreshold = 75,
    peerMaxLoad = 50,
    minLoadGap = 15,
    maxHostedGuests = 150,
    guestSyncIntervalMs = 60_000,
    guestIdleSyncMs = 30_000,
    guestIdleEvictMs = 300_000,
    directTursoTargets = [],
    fetchFn = fetch,
  }) {
    this.db = db;
    this.snapshotStore = snapshotStore;
    this.signPeer = signPeer;
    this.getSelfMetrics = getSelfMetrics || (() => ({ cpuPct: 0, memPct: 0, eventLoopLagMs: 0, reqPerMin: 0, activePlayersOnline: 0 }));
    this.nodeId =
      String(nodeId || "").trim() ||
      process.env.INU_NODE_ID ||
      process.env.RENDER_INSTANCE_ID ||
      process.env.HOSTNAME ||
      "node-primary";
    this.enabled = Boolean(enabled);
    this.tierBThreshold = Math.max(20, Math.min(95, Number(tierBThreshold) || 55));
    this.tierAThreshold = Math.max(this.tierBThreshold, Math.min(98, Number(tierAThreshold) || 75));
    this.peerMaxLoad = Math.max(10, Math.min(85, Number(peerMaxLoad) || 50));
    this.minLoadGap = Math.max(5, Number(minLoadGap) || 15);
    this.maxHostedGuests = Math.max(1, Number(maxHostedGuests) || 150);
    this.guestSyncIntervalMs = Math.max(5_000, Number(guestSyncIntervalMs) || 15_000);
    this.guestIdleSyncMs = Math.max(5_000, Number(guestIdleSyncMs) || 15_000);
    this.guestIdleEvictMs = Math.max(60_000, Number(guestIdleEvictMs) || 300_000);
    this.allowComputeOffload = true;
    this.allowGuestHandoff = true;
    this.fetchFn = fetchFn;

    // apiUrl -> { serverId, serverName, apiUrl, loadScore, cpuPct, memPct, eventLoopLagMs, acceptingOffload, acceptingGuests, probedAt }
    this.peerLoadCache = new Map();
    this.peerProbeInFlight = null;

    // Home-side tracking: players whose solo gameplay sessions are currently loaned to a worker peer
    // playerId -> { workerApiUrl, workerServerId, transferId, leasedAt, lastSyncedAt, version, stateHash, directTursoFlushed }
    this.loanedOutGuests = new Map();
    // Per-player single-flight recall promises
    this.recallInFlight = new Map();

    // Worker-side tracking: guest players from another server temporarily hosted in this node's RAM
    // playerId -> { homeApiUrl, homeServerId, transferId, leasedAt, lastActivityAt, firstDirtyAt, lastDirtyAt, dirtyGeneration, lastSyncedHash, lastDirectTursoFlushed, releasing, version, dirty }
    this.hostedGuests = new Map();
    // Per-player serialized queue for worker sync / release / recall operations
    this.guestSyncTails = new Map();
    this.directTursoClients = new Map(); // serverId -> { serverId, label, url, client }
    this.guestSyncTimer = null;
    this.guestSyncing = false;
    this.shuttingDown = false;

    this.stats = {
      offloadsSent: 0,
      offloadsHandled: 0,
      offloadFallbacks: 0,
      handoffsOut: 0,
      handoffsIn: 0,
      guestSyncsSent: 0,
      guestSyncsReceived: 0,
      directTursoFlushes: 0,
      directTursoFallbacks: 0,
      guestRecallsOut: 0,
      guestRecallsHandled: 0,
      guestEvictions: 0,
    };
    this.configureDirectTursoTargets(directTursoTargets);
  }

  configureDirectTursoTargets(list = []) {
    this.directTursoClients.clear();
    for (const item of Array.isArray(list) ? list : []) {
      if (!item || item.enabled === false) continue;
      const sid = Math.max(1, Math.trunc(Number(item.serverId || 0)));
      const url = String(item.url || "").trim();
      const token = String(item.token || "").trim();
      if (!sid || !url || !token) continue;
      try {
        const client = new TursoHttpClient(url, token);
        this.directTursoClients.set(sid, {
          serverId: sid,
          label: String(item.label || `S${sid}`).trim() || `S${sid}`,
          url,
          client,
        });
      } catch (e) {
        console.warn(`[ClusterBalancer] Invalid direct Turso target S${sid}:`, e?.message || e);
      }
    }
    return this.directTursoClients.size;
  }

  getSelfLoadReport(serverId = 1) {
    const m = this.getSelfMetrics() || {};
    const loadScore = computeLoadScore(m);
    const tier =
      !this.enabled
        ? "disabled"
        : loadScore >= this.tierAThreshold
        ? "tier_a"
        : loadScore >= this.tierBThreshold
        ? "tier_b"
        : "normal";
    return {
      ok: true,
      nodeId: this.nodeId,
      serverId: Number(serverId) || 1,
      cpuPct: Number(m.cpuPct || 0),
      memPct: Number(m.memPct || 0),
      eventLoopLagMs: Number(m.eventLoopLagMs || 0),
      reqPerMin: Number(m.reqPerMin || 0),
      activePlayersOnline: Number(m.activePlayersOnline || 0),
      guestPlayers: this.hostedGuests.size,
      loanedOutPlayers: this.loanedOutGuests.size,
      loadScore,
      tier,
      acceptingOffload: this.enabled && !this.shuttingDown && loadScore <= this.peerMaxLoad,
      acceptingGuests:
        this.enabled &&
        !this.shuttingDown &&
        loadScore <= this.peerMaxLoad &&
        this.hostedGuests.size < this.maxHostedGuests,
    };
  }

  applyPolicy(policy = {}) {
    if (!policy || typeof policy !== "object") return;
    if (policy.enabled !== undefined) this.enabled = Boolean(policy.enabled);
    if (policy.tierBThreshold !== undefined) {
      this.tierBThreshold = Math.max(20, Math.min(95, Number(policy.tierBThreshold) || 55));
    }
    if (policy.tierAThreshold !== undefined) {
      this.tierAThreshold = Math.max(this.tierBThreshold, Math.min(98, Number(policy.tierAThreshold) || 75));
    }
    if (policy.peerMaxLoad !== undefined) {
      this.peerMaxLoad = Math.max(20, Math.min(95, Number(policy.peerMaxLoad) || 80));
    }
    if (policy.vpsGuestSyncSec !== undefined) {
      const ms = Math.max(5_000, Math.min(180_000, Math.round(Number(policy.vpsGuestSyncSec) * 1000) || 15_000));
      this.guestSyncIntervalMs = ms;
      this.guestIdleSyncMs = Math.min(ms, 15_000);
    }
    if (policy.allowComputeOffload !== undefined) this.allowComputeOffload = Boolean(policy.allowComputeOffload);
    if (policy.allowGuestHandoff !== undefined) this.allowGuestHandoff = Boolean(policy.allowGuestHandoff);
  }

  getHealthStats(serverId = 1) {
    const self = this.getSelfLoadReport(serverId);
    const peers = [];
    const now = Date.now();
    for (const p of this.peerLoadCache.values()) {
      peers.push({
        serverId: p.serverId,
        serverName: p.serverName,
        apiUrl: p.apiUrl,
        isOverflowWorker: Boolean(p.isOverflowWorker),
        loadScore: p.loadScore,
        cpuPct: p.cpuPct,
        acceptingOffload: p.acceptingOffload,
        acceptingGuests: p.acceptingGuests,
        ageSec: Math.max(0, Math.floor((now - p.probedAt) / 1000)),
      });
    }
    return {
      enabled: this.enabled,
      nodeId: this.nodeId,
      selfLoadScore: self.loadScore,
      tier: self.tier,
      thresholds: {
        tierB: this.tierBThreshold,
        tierA: this.tierAThreshold,
        peerMax: this.peerMaxLoad,
        guestSyncSec: Math.round(this.guestSyncIntervalMs / 1000),
      },
      allowComputeOffload: this.allowComputeOffload,
      allowGuestHandoff: this.allowGuestHandoff,
      activeGuestsHosted: this.hostedGuests.size,
      loanedOutCount: this.loanedOutGuests.size,
      directTursoCount: this.directTursoClients.size,
      directTursoServers: [...this.directTursoClients.values()].map((x) => x.label),
      ...this.stats,
      peers,
    };
  }

  async probePeers(peers, { force = false } = {}) {
    if (!this.enabled || !Array.isArray(peers) || peers.length === 0) return [];
    const now = Date.now();
    const stale = force
      ? peers
      : peers.filter((p) => {
          const c = this.peerLoadCache.get(p.apiUrl);
          return !c || now - c.probedAt > 10_000;
        });
    if (stale.length === 0) {
      return peers.map((p) => this.peerLoadCache.get(p.apiUrl)).filter(Boolean);
    }
    if (this.peerProbeInFlight) {
      await this.peerProbeInFlight;
      return peers.map((p) => this.peerLoadCache.get(p.apiUrl)).filter(Boolean);
    }
    const run = (async () => {
      const sig = this.signPeer("cluster_load");
      await Promise.allSettled(
        stale.map(async (p) => {
          const url = `${p.apiUrl}/api/internal/load`;
          const res = await getPeerJson(url, { "x-inu-peer-sig": sig }, 2000, this.fetchFn);
          if (res && res.ok) {
            this.peerLoadCache.set(p.apiUrl, {
              serverId: p.serverId,
              serverName: p.serverName || `S${p.serverId}`,
              apiUrl: p.apiUrl,
              isOverflowWorker: Boolean(p.isOverflowWorker),
              maxLoad: Number(p.maxLoad || 0),
              loadScore: Number(res.loadScore ?? 100),
              cpuPct: Number(res.cpuPct ?? 0),
              memPct: Number(res.memPct ?? 0),
              eventLoopLagMs: Number(res.eventLoopLagMs ?? 0),
              acceptingOffload: Boolean(res.acceptingOffload),
              acceptingGuests: Boolean(res.acceptingGuests),
              probedAt: Date.now(),
            });
          }
        })
      );
    })();
    this.peerProbeInFlight = run;
    try {
      await run;
    } finally {
      this.peerProbeInFlight = null;
    }
    return peers.map((p) => this.peerLoadCache.get(p.apiUrl)).filter(Boolean);
  }

  async pickBestIdlePeer(peers, { forGuests = false, forceThresholdBypass = false } = {}) {
    if (!this.enabled || !Array.isArray(peers) || peers.length === 0) return null;
    const selfReport = this.getSelfLoadReport();
    const requiredSelfLoad = forGuests ? this.tierAThreshold : this.tierBThreshold;
    if (!forceThresholdBypass && selfReport.loadScore < requiredSelfLoad) {
      return null;
    }
    const probed = await this.probePeers(peers, { force: forceThresholdBypass });
    const now = Date.now();
    let bestOverflow = null;
    let bestPeer = null;
    for (const p of probed) {
      if (!p || now - p.probedAt > 30_000) continue;
      if (forGuests && !p.acceptingGuests) continue;
      if (!forGuests && !p.acceptingOffload) continue;
      const peerCap = p.maxLoad > 0 ? Math.min(85, p.maxLoad) : this.peerMaxLoad;
      if (p.loadScore > peerCap) continue;
      if (!forceThresholdBypass && p.loadScore + this.minLoadGap > selfReport.loadScore) continue;
      if (p.isOverflowWorker) {
        if (!bestOverflow || p.loadScore < bestOverflow.loadScore) {
          bestOverflow = p;
        }
      } else if (!bestPeer || p.loadScore < bestPeer.loadScore) {
        bestPeer = p;
      }
    }
    return bestOverflow || bestPeer;
  }

  // =========================================================================
  // TIER B: STATELESS COMPUTE OFFLOAD
  // =========================================================================

  async tryOffloadCompute(peers, taskName, payload, { forcePeer = false, timeoutMs = 2500 } = {}) {
    if (!this.allowComputeOffload) return null;
    const peer = await this.pickBestIdlePeer(peers, { forGuests: false, forceThresholdBypass: forcePeer });
    if (!peer) return null;
    const sig = this.signPeer(`offload:${taskName}`);
    const res = await postPeerJson(
      `${peer.apiUrl}/api/internal/offload/compute`,
      { task: taskName, payload },
      { "x-inu-peer-sig": sig },
      timeoutMs,
      this.fetchFn
    );
    if (res && res.ok) {
      this.stats.offloadsSent++;
      return res;
    }
    this.stats.offloadFallbacks++;
    return null;
  }

  async handleIncomingCompute(body) {
    const taskName = String(body?.task || "").trim();
    const res = await executeStatelessComputeTask(taskName, body?.payload || {});
    if (res && res.ok) this.stats.offloadsHandled++;
    return res;
  }

  // =========================================================================
  // TIER A: SILENT GUEST SESSION HANDOFF (HOME S3 <-> WORKER S2)
  // =========================================================================

  isLoanedOut(playerId) {
    return this.loanedOutGuests.has(String(playerId || "").trim());
  }

  isHostedGuest(playerId) {
    return this.hostedGuests.has(String(playerId || "").trim());
  }

  async maybeHandoffPlayerOnLogin({
    conn,
    playerId,
    accountId,
    serverId,
    sessionToken,
    sessionExpiresAt,
    peers,
    selfApiUrl,
    forceHandoff = false,
  }) {
    const pid = String(playerId || "").trim();
    if (!this.enabled || !this.allowGuestHandoff || !pid || pid.startsWith("__") || !selfApiUrl) return null;
    // Never hand off a guest recursively or double-loan an already loaned player!
    if (this.hostedGuests.has(pid) || this.loanedOutGuests.has(pid)) return null;
    if (!this.handoffInFlight) this.handoffInFlight = new Set();
    if (this.handoffInFlight.has(pid)) return null;
    this.handoffInFlight.add(pid);

    try {
      const peer = await this.pickBestIdlePeer(peers, { forGuests: true, forceThresholdBypass: forceHandoff });
      if (!peer) return null;

      let snapshotVersion = this.snapshotStore?.flushedMeta?.get(pid)?.version ?? 1;
      if (this.snapshotStore?.isEnabled?.()) {
        try {
          const [vRes] = await this.snapshotStore.turso.executeBatch(
            [{ sql: "SELECT version FROM player_snapshots WHERE player_id = ? LIMIT 1", params: [pid] }],
            { timeoutMs: 5000, retries: 1 }
          );
          if (vRes?.rows?.[0]?.version != null) {
            snapshotVersion = Math.max(snapshotVersion, Number(vRes.rows[0].version) || 1);
          }
        } catch {
          return null;
        }
      }

      const ser = await serializePlayerSnapshotAsync(conn, pid, {
        nextVersion: snapshotVersion,
        ownerNode: peer.serverName || peer.apiUrl,
        leaseUntil: Math.floor(Date.now() / 1000) + 300,
        force: true,
      });
      if (!ser || ser.unchanged) return null;

      const accRowRaw = accountId
        ? conn.execute("SELECT * FROM accounts WHERE account_id = ? LIMIT 1", [String(accountId)]).fetchone()
        : null;
      let accPlain = null;
      if (accRowRaw && typeof accRowRaw === "object") {
        accPlain = {};
        for (const [k, v] of Object.entries(accRowRaw)) {
          if (!/^\d+$/.test(k)) accPlain[k] = v;
        }
      }

      const stateBlob = ser.params[14];
      const transferId = crypto.randomUUID();
      const sig = this.signPeer(`guest_acquire:${pid}`);
      const res = await postPeerJson(
        `${peer.apiUrl}/api/internal/guest-acquire`,
        {
          playerId: pid,
          transferId,
          homeApiUrl: String(selfApiUrl).replace(/\/+$/, ""),
          homeServerId: Number(serverId) || 1,
          sessionToken: String(sessionToken || ""),
          sessionExpiresAt: Number(sessionExpiresAt || 0),
          accountRow: accPlain,
          stateBlob,
          stateHash: ser.stateHash,
          version: ser.version,
        },
        { "x-inu-peer-sig": sig },
        3000,
        this.fetchFn
      );

      if (!res || !res.ok) {
        this.peerLoadCache.delete(peer.apiUrl);
        return null;
      }

      this.loanedOutGuests.set(pid, {
        workerApiUrl: peer.apiUrl,
        workerServerId: peer.serverId,
        transferId,
        leasedAt: Date.now(),
        lastSyncedAt: Date.now(),
        version: ser.version,
        stateHash: ser.stateHash,
        directTursoFlushed: false,
      });
      this.stats.handoffsOut++;
      return {
        workerApiUrl: peer.apiUrl,
        workerServerId: peer.serverId,
      };
    } finally {
      this.handoffInFlight.delete(pid);
    }
  }

  acceptGuestAcquire(body) {
    if (!this.enabled || this.shuttingDown) return { ok: false, error: "Not accepting guests" };
    if (!this.getSelfLoadReport().acceptingGuests) {
      return { ok: false, error: "Peer load above guest threshold" };
    }
    const pid = String(body?.playerId || "").trim();
    const transferId = String(body?.transferId || "").trim();
    const homeApiUrl = String(body?.homeApiUrl || "").trim().replace(/\/+$/, "");
    const homeServerId = Math.max(1, Math.trunc(Number(body?.homeServerId) || 1));
    const stateBlob = String(body?.stateBlob || "");
    const stateHash = String(body?.stateHash || "");
    const version = Math.max(1, Math.trunc(Number(body?.version) || 1));
    const sessionToken = String(body?.sessionToken || "").trim();
    const sessionExpiresAt = Math.trunc(Number(body?.sessionExpiresAt) || Math.floor(Date.now() / 1000) + 86400);

    if (!pid || pid.startsWith("__") || !homeApiUrl || !stateBlob) {
      return { ok: false, error: "Invalid guest payload" };
    }

    const existing = this.hostedGuests.get(pid);
    if (existing) {
      if (transferId && existing.transferId && existing.transferId === transferId && !existing.releasing) {
        existing.lastActivityAt = Date.now();
        return { ok: true, nodeId: this.nodeId, idempotent: true };
      }
      return { ok: false, error: "Player already hosted on worker" };
    }

    if (this.hostedGuests.size >= this.maxHostedGuests) {
      return { ok: false, error: "Guest capacity full" };
    }

    const wConn = this.db.getConnection();
    try {
      const ok = hydratePlayerSnapshotSync(
        wConn,
        { player_id: pid, state_blob: stateBlob, state_hash: stateHash, version },
        { useTransaction: true }
      );
      if (!ok) return { ok: false, error: "Snapshot decode failed" };

      if (body.accountRow && typeof body.accountRow === "object" && body.accountRow.account_id) {
        const a = body.accountRow;
        wConn.execute(
          `INSERT OR IGNORE INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            String(a.account_id),
            String(a.account_key || a.account_id),
            String(a.pw_salt || ""),
            String(a.pw_hash || ""),
            String(a.phone || ""),
            String(a.handoff_token || ""),
            String(a.udid || ""),
            Number(a.created_at || 0),
            Number(a.last_login_at || 0),
          ]
        );
      }
      if (sessionToken) {
        const nowSec = Math.floor(Date.now() / 1000);
        const accId = String(body?.accountRow?.account_id || "");
        wConn.execute(
          "INSERT OR REPLACE INTO sessions VALUES (?, ?, ?, ?, ?, ?)",
          [sessionToken, accId, homeServerId, pid, nowSec, sessionExpiresAt]
        );
      }
      if (typeof wConn.commit === "function") wConn.commit();
    } finally {
      wConn.close();
    }

    const now = Date.now();
    this.hostedGuests.set(pid, {
      homeApiUrl,
      homeServerId,
      transferId,
      leasedAt: now,
      lastActivityAt: now,
      firstDirtyAt: 0,
      lastDirtyAt: 0,
      dirtyGeneration: 0,
      lastSyncedHash: stateHash,
      lastDirectTursoFlushed: false,
      releasing: false,
      version,
      dirty: false,
    });
    this.stats.handoffsIn++;
    this.ensureGuestSyncTimer();
    return { ok: true, nodeId: this.nodeId };
  }

  markHostedGuestDirty(playerId, { critical = false } = {}) {
    const pid = String(playerId || "").trim();
    const g = this.hostedGuests.get(pid);
    if (!g) return false;
    const now = Date.now();
    g.lastActivityAt = now;
    if (!g.dirty) {
      g.dirty = true;
      g.firstDirtyAt = now;
    }
    g.lastDirtyAt = now;
    g.dirtyGeneration = (g.dirtyGeneration || 0) + 1;
    if (critical) {
      void this.syncHostedGuestBack(pid, { release: false, force: false }).catch((err) => {
        console.warn(`[ClusterBalancer] Critical guest sync failed for ${pid}:`, err?.message || err);
      });
    }
    this.ensureGuestSyncTimer();
    return true;
  }

  touchHostedGuestActivity(playerId) {
    const g = this.hostedGuests.get(String(playerId || "").trim());
    if (g) g.lastActivityAt = Date.now();
  }

  ensureGuestSyncTimer() {
    if (this.guestSyncTimer || this.shuttingDown) return;
    this.guestSyncTimer = setInterval(() => {
      if (this.hostedGuests.size === 0 || this.guestSyncing || this.shuttingDown) return;
      void this.sweepHostedGuests().catch((err) => {
        console.warn("[ClusterBalancer] sweepHostedGuests failed:", err?.message || err);
      });
    }, 5000);
    if (typeof this.guestSyncTimer.unref === "function") this.guestSyncTimer.unref();
  }

  stopGuestSyncTimer() {
    if (this.guestSyncTimer) {
      clearInterval(this.guestSyncTimer);
      this.guestSyncTimer = null;
    }
  }

  enqueueGuestOp(playerId, fn) {
    const pid = String(playerId || "").trim();
    const prev = this.guestSyncTails.get(pid) || Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const cleanup = run.finally(() => {
      if (this.guestSyncTails.get(pid) === cleanup) {
        this.guestSyncTails.delete(pid);
      }
    });
    this.guestSyncTails.set(pid, cleanup);
    return run;
  }

  async syncHostedGuestBack(playerId, { release = false, force = false } = {}) {
    const pid = String(playerId || "").trim();
    if (!pid) return { ok: true, synced: false };
    return await this.enqueueGuestOp(pid, () => this._syncHostedGuestBackLocked(pid, { release, force }));
  }

  async _syncHostedGuestBackLocked(pid, { release = false, force = false } = {}) {
    const g = this.hostedGuests.get(pid);
    if (!g) return { ok: true, synced: false };

    const dirtyGeneration = g.dirtyGeneration || 0;
    const readConn = this.db.getConnection();
    let ser = null;
    try {
      ser = await serializePlayerSnapshotAsync(readConn, pid, {
        previousHash: g.lastSyncedHash || "",
        nextVersion: g.version + 1,
        ownerNode: release ? "" : this.nodeId,
        leaseUntil: release ? 0 : Math.floor(Date.now() / 1000) + 180,
        force: force && !release,
      });
    } finally {
      readConn.close();
    }

    if (!ser) {
      if (release) this.hostedGuests.delete(pid);
      return { ok: true, synced: false };
    }

    if (ser.unchanged && !release) {
      if ((g.dirtyGeneration || 0) === dirtyGeneration) {
        g.dirty = false;
        g.firstDirtyAt = 0;
      }
      return { ok: true, synced: false, unchanged: true };
    }

    let syncedAny = false;

    // Phase 1: Sync latest snapshot while STILL holding the loan (release: false)
    // so concurrent gameplay writes during async I/O can safely defer release without stranding RAM.
    if (!ser.unchanged) {
      let stateBlob = ser.params[14];
      let directTursoFlushed = false;
      const directEntry = this.directTursoClients.get(Number(g.homeServerId || 0));
      if (directEntry?.client) {
        try {
          const [upsertRes] = await directEntry.client.executeBatch(
            [{
              sql: `${SNAPSHOT_UPSERT_SQL.trimEnd().replace(/;$/, "").replace(
                /VALUES \(([^)]+)\)/,
                `SELECT $1
                 WHERE EXISTS (SELECT 1 FROM players WHERE player_id = ?)
                    OR EXISTS (SELECT 1 FROM player_snapshots WHERE player_id = ?)`
              )} RETURNING version`,
              params: [...ser.params, pid, pid],
            }],
            { timeoutMs: 8000, retries: 1 }
          );
          if (!upsertRes?.rows?.length) {
            throw new Error("Direct Turso UPSERT updated 0 rows (stale version)");
          }
          ser.version = Number(upsertRes.rows[0].version) || ser.version;
          directTursoFlushed = true;
          stateBlob = ""; // Skip pushing blob into Render 512MB RAM!
          this.stats.directTursoFlushes++;
        } catch (dtErr) {
          this.stats.directTursoFallbacks++;
          console.warn(
            `[ClusterBalancer] Direct Turso flush S${g.homeServerId} failed for ${pid}, falling back to Home RAM:`,
            dtErr?.message || dtErr
          );
        }
      }

      const sig = this.signPeer(`guest_sync:${pid}`);
      const res = await postPeerJson(
        `${g.homeApiUrl}/api/internal/guest-sync`,
        {
          playerId: pid,
          transferId: g.transferId || "",
          stateBlob,
          stateHash: ser.stateHash,
          version: ser.version,
          release: false,
          directTursoFlushed,
        },
        { "x-inu-peer-sig": sig },
        4000,
        this.fetchFn
      );

      if (!res || !res.ok) {
        return { ok: false, synced: false };
      }

      syncedAny = true;
      this.stats.guestSyncsSent++;
      g.lastSyncedHash = ser.stateHash;
      g.version = ser.version;
      g.lastDirectTursoFlushed = directTursoFlushed;
    }

    const isStillDirtyAfterSync = (g.dirtyGeneration || 0) !== dirtyGeneration;
    if (!isStillDirtyAfterSync) {
      g.dirty = false;
      g.firstDirtyAt = 0;
    }

    if (release) {
      if (isStillDirtyAfterSync) {
        // New gameplay writes arrived during Phase 1 -> keep loan active on Home and defer eviction!
        g.dirty = true;
        return { ok: true, synced: syncedAny, evicted: false, deferred: true };
      }
      // Phase 2: Synchronously evict local RAM & drop hostedGuests before notifying Home to release loan,
      // guaranteeing zero gameplay mutations can interleave after this point.
      g.releasing = true;
      const releasePayload = {
        playerId: pid,
        transferId: g.transferId || "",
        stateBlob: "",
        stateHash: g.lastSyncedHash || ser.stateHash,
        version: g.version,
        release: true,
        directTursoFlushed: Boolean(g.lastDirectTursoFlushed),
      };
      const evConn = this.db.getConnection();
      try {
        evictGuestFromLocalRam(evConn, pid);
      } finally {
        evConn.close();
      }
      this.hostedGuests.delete(pid);
      this.stats.guestEvictions++;

      const relSig = this.signPeer(`guest_sync:${pid}`);
      const relRes = await postPeerJson(
        `${g.homeApiUrl}/api/internal/guest-sync`,
        releasePayload,
        { "x-inu-peer-sig": relSig },
        4000,
        this.fetchFn
      );
      if (relRes && relRes.ok) {
        this.stats.guestSyncsSent++;
      }
      return { ok: true, synced: syncedAny || Boolean(relRes && relRes.ok), evicted: true };
    }
    return { ok: true, synced: syncedAny, evicted: false };
  }

  async sweepHostedGuests() {
    if (this.guestSyncing || this.hostedGuests.size === 0) return;
    this.guestSyncing = true;
    try {
      const now = Date.now();
      for (const [pid, g] of [...this.hostedGuests.entries()]) {
        const shouldEvict = now - g.lastActivityAt >= this.guestIdleEvictMs;
        if (shouldEvict) {
          await this.syncHostedGuestBack(pid, { release: true, force: g.dirty });
          continue;
        }
        if (
          g.dirty &&
          (now - g.firstDirtyAt >= this.guestSyncIntervalMs || now - g.lastDirtyAt >= this.guestIdleSyncMs)
        ) {
          await this.syncHostedGuestBack(pid, { release: false, force: false });
        }
      }
    } finally {
      this.guestSyncing = false;
    }
  }

  acceptGuestSync(body) {
    const pid = String(body?.playerId || "").trim();
    if (!pid || pid.startsWith("__")) return { ok: false, error: "Invalid playerId" };
    const loan = this.loanedOutGuests.get(pid);
    if (!loan) {
      return { ok: false, stale: true, error: "Player is no longer loaned out" };
    }
    const transferId = String(body?.transferId || "").trim();
    if (loan.transferId && transferId && loan.transferId !== transferId) {
      return { ok: false, stale: true, error: "Stale transferId" };
    }
    const stateBlob = String(body?.stateBlob || "");
    const stateHash = String(body?.stateHash || "");
    const version = Math.max(1, Math.trunc(Number(body?.version) || 1));
    const currentVersion = loan.version || 0;
    if (version < currentVersion) {
      return { ok: false, stale: true, error: "Stale snapshot version" };
    }
    if (version === currentVersion && stateHash && loan.stateHash && stateHash !== loan.stateHash) {
      return { ok: false, stale: true, error: "Conflicting snapshot hash for same version" };
    }
    const release = Boolean(body?.release);
    const directTursoFlushed = Boolean(body?.directTursoFlushed || loan.directTursoFlushed);
    const knownVersion = Math.max(Math.trunc(Number(body?.version) || 0), currentVersion);

    if (version === currentVersion && stateHash && loan.stateHash && stateHash === loan.stateHash && !release) {
      loan.lastSyncedAt = Date.now();
      if (directTursoFlushed && knownVersion > 0) {
        this.snapshotStore?.raiseFlushedVersion?.(pid, knownVersion);
      }
      return { ok: true, idempotent: true };
    }

    if (directTursoFlushed && !stateBlob) {
      // PC VPS already flushed the authoritative snapshot directly into Turso -> 0 CPU / 0 RAM load on Render!
      loan.directTursoFlushed = true;
      if (release) {
        // Atomically evict stale local SQLite rows on Home so next ensurePlayerLoaded fetches the fresh Turso snapshot
        const evConn = this.db.getConnection();
        try {
          evictGuestFromLocalRam(evConn, pid);
        } catch (evErr) {
          console.warn(`[ClusterBalancer] Home local eviction failed for ${pid}:`, evErr?.message || evErr);
          return { ok: false, error: "Failed to evict local player state" };
        } finally {
          evConn.close();
        }
        try {
          if (this.snapshotStore?.loadedPlayers) this.snapshotStore.loadedPlayers.delete(pid);
          if (this.snapshotStore?.dirtyPlayers) this.snapshotStore.dirtyPlayers.delete(pid);
          if (this.snapshotStore?.flushedMeta) this.snapshotStore.flushedMeta.delete(pid);
          if (this.snapshotStore?.mutationGen) this.snapshotStore.mutationGen.delete(pid);
        } catch { /* ignore */ }
      } else if (knownVersion > 0) {
        this.snapshotStore?.raiseFlushedVersion?.(pid, knownVersion);
      }
    } else if (stateBlob) {
      const wConn = this.db.getConnection();
      try {
        if (!wConn.execute(
          `SELECT 1 FROM players WHERE player_id = ?
           UNION ALL
           SELECT 1 FROM player_snapshots WHERE player_id = ?
           LIMIT 1`,
          [pid, pid]
        ).fetchone()) {
          return { ok: false, stale: true, error: "Player no longer exists" };
        }
        loan.directTursoFlushed = false;
        hydratePlayerSnapshotSync(
          wConn,
          { player_id: pid, state_blob: stateBlob, state_hash: stateHash, version },
          { useTransaction: true }
        );
      } finally {
        wConn.close();
      }
      if (directTursoFlushed && knownVersion > 0) {
        this.snapshotStore?.raiseFlushedVersion?.(pid, knownVersion, { clearHash: true });
      }
      if (this.snapshotStore && this.snapshotStore.isEnabled()) {
        this.snapshotStore.markDirty(pid, { critical: release });
      }
    }

    if (release) {
      this.loanedOutGuests.delete(pid);
    } else {
      loan.lastSyncedAt = Date.now();
      loan.version = Math.max(currentVersion, version);
      if (stateHash) loan.stateHash = stateHash;
    }
    this.stats.guestSyncsReceived++;
    return { ok: true };
  }

  async recallLoanedPlayer(playerId) {
    const pid = String(playerId || "").trim();
    const loan = this.loanedOutGuests.get(pid);
    if (!loan) return { recalled: false, workerAck: false };

    if (this.recallInFlight.has(pid)) {
      return await this.recallInFlight.get(pid);
    }

    const run = (async () => {
      const sig = this.signPeer(`guest_recall:${pid}`);
      const res = await postPeerJson(
        `${loan.workerApiUrl}/api/internal/guest-recall`,
        { playerId: pid, transferId: loan.transferId || "" },
        { "x-inu-peer-sig": sig },
        3500,
        this.fetchFn
      );
      if (!res || !res.ok) {
        return { recalled: false, syncedLatest: false, workerAck: false };
      }
      const resVersion = Number(res?.version || 0);
      let syncedLatest = false;
      if (res.stateBlob) {
        if (resVersion !== 0 && resVersion < (loan.version || 0)) {
          return { recalled: false, syncedLatest: false, workerAck: true, reason: "stale_blob" };
        }
        let hydrated = false;
        try {
          const wConn = this.db.getConnection();
          try {
            if (!wConn.execute(
              `SELECT 1 FROM players WHERE player_id = ?
               UNION ALL
               SELECT 1 FROM player_snapshots WHERE player_id = ?
               LIMIT 1`,
              [pid, pid]
            ).fetchone()) {
              this.loanedOutGuests.delete(pid);
              return { recalled: true, syncedLatest: false, workerAck: true };
            }
            hydrated = hydratePlayerSnapshotSync(
              wConn,
              {
                player_id: pid,
                state_blob: res.stateBlob,
                state_hash: res.stateHash || "",
                version: Math.max(resVersion || 1, (loan.version || 0) + 1),
              },
              { useTransaction: true }
            );
          } finally {
            wConn.close();
          }
        } catch {
          return { recalled: false, syncedLatest: false, workerAck: true, reason: "hydrate_failed" };
        }
        if (!hydrated) {
          return { recalled: false, syncedLatest: false, workerAck: true, reason: "hydrate_failed" };
        }
        syncedLatest = true;
        if (this.snapshotStore) {
          const raisedVersion = Math.max(1, resVersion || 0, loan.version || 0);
          this.snapshotStore.raiseFlushedVersion(pid, raisedVersion, { clearHash: true });
          if (this.snapshotStore.isEnabled()) {
            this.snapshotStore.markDirty(pid, { critical: true });
          }
        }
      }
      // Remove lease so delayed guest-sync from worker is rejected instead of overwriting Home mutations
      this.loanedOutGuests.delete(pid);
      this.stats.guestRecallsOut++;
      return { recalled: true, syncedLatest, workerAck: true };
    })();

    this.recallInFlight.set(pid, run);
    try {
      return await run;
    } finally {
      this.recallInFlight.delete(pid);
    }
  }

  async handleGuestRecall(body) {
    const pid = String(body?.playerId || "").trim();
    if (!pid) return { ok: true, found: false };
    return await this.enqueueGuestOp(pid, async () => {
      const g = this.hostedGuests.get(pid);
      if (!g) {
        return { ok: true, found: false };
      }
      g.releasing = true;
      let ser = null;
      const readConn = this.db.getConnection();
      try {
        ser = await serializePlayerSnapshotAsync(readConn, pid, {
          nextVersion: g.version + 1,
          ownerNode: "",
          leaseUntil: 0,
          force: true,
        });
      } finally {
        readConn.close();
      }
      const evConn = this.db.getConnection();
      try {
        evictGuestFromLocalRam(evConn, pid);
      } finally {
        evConn.close();
      }
      this.hostedGuests.delete(pid);
      this.stats.guestRecallsHandled++;
      return {
        ok: true,
        found: true,
        stateBlob: ser ? ser.params[14] : "",
        stateHash: ser ? ser.stateHash : "",
        version: ser ? ser.version : g.version,
      };
    });
  }

  async flushAllHostedGuestsOnShutdown() {
    this.shuttingDown = true;
    this.stopGuestSyncTimer();
    const pids = [...this.hostedGuests.keys()];
    if (pids.length === 0) return { ok: true, released: 0 };
    let released = 0;
    await Promise.allSettled(
      pids.map(async (pid) => {
        const res = await this.syncHostedGuestBack(pid, { release: true, force: true });
        if (res && res.ok) released++;
      })
    );
    return { ok: true, released };
  }
}
