/**
 * Shared multiplayer & multi-server persistence layer built on top of the existing
 * `player_feature_state` table (zero schema migration required; automatically synced
 * between Durable Object SQLite, local SQLite, and Turso).
 */

import { nowTs, uuid4 } from "./runtime_env.js";
import * as bot_players_engine from "./bot_players_engine.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";

export const SERVERS = [
  { ServerID: 1, ServerName: "S1 - Thiết Toái Nha", ShortName: "S1", ServerState: 1, ServerHeat: 3 },
  { ServerID: 2, ServerName: "S2 - Thiên Sinh Nha", ShortName: "S2", ServerState: 1, ServerHeat: 2 },
  { ServerID: 3, ServerName: "S3 - Tùng Vân Nha", ShortName: "S3", ServerState: 1, ServerHeat: 2 },
];

export const GLOBAL_SCOPE = "__global__";
export const CHAT_SCOPE = "__chat__";

// Monotonic RAM version counters for GLOBAL_SCOPE writes so admin_engine can safely cache
// read-heavy global config (events, modules, system config, servers, bans, global rewards/emails)
// in O(1) without ever serving stale data after an Admin edit or DB re-init.
let _globalResetEpoch = 1;
let _globalVersion = 1;
const _globalFeatureVersions = new Map();

export function getGlobalResetEpoch() {
  return _globalResetEpoch;
}

export function getGlobalVersion() {
  return _globalVersion;
}

export function getGlobalFeatureVersion(feature) {
  const key = String(feature || "");
  return _globalFeatureVersions.get(key) || 0;
}

export function invalidateGlobalStateCache() {
  _globalResetEpoch += 1;
  _globalVersion += 1;
  _globalFeatureVersions.clear();
}

export function serverScope(serverId) {
  const sid = safeInt(serverId, 1);
  return `__server_${sid > 0 ? sid : 1}__`;
}

export function inboxScope(playerId) {
  return `__inbox_${String(playerId || "").trim()}__`;
}

let _srvCacheVer = -1;
let _srvCacheList = null;

export function getLiveServers(conn) {
  const ver = getGlobalVersion();
  if (_srvCacheList && _srvCacheVer === ver) return _srvCacheList;
  const fallback = SERVERS.map((s) => ({
    ServerID: s.ServerID,
    ServerName: s.ServerName,
    ShortName: s.ShortName || `S${s.ServerID}`,
  }));
  if (!conn) return fallback;
  try {
    const raw = loadSharedState(conn, GLOBAL_SCOPE, "admin_servers", null);
    const list = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.list)
        ? raw.list
        : Array.isArray(raw?.servers)
          ? raw.servers
          : null;
    if (list && list.length > 0) {
      const normalized = list
        .map((s) => {
          const id = safeInt(s?.id ?? s?.ServerID ?? s?.serverId, 0);
          if (id <= 0) return null;
          const name = String(s?.name || s?.ServerName || `S${id}`).trim();
          const shortName = String(s?.shortName || s?.ShortName || `S${id}`).trim();
          return { ServerID: id, ServerName: name, ShortName: shortName };
        })
        .filter(Boolean);
      if (normalized.length > 0) {
        _srvCacheList = normalized;
        _srvCacheVer = ver;
        return normalized;
      }
    }
  } catch {
    // fallback to static SERVERS
  }
  _srvCacheList = fallback;
  _srvCacheVer = ver;
  return fallback;
}

export function getLiveServerMeta(conn, serverId) {
  const sid = safeInt(serverId, 1);
  const list = getLiveServers(conn);
  const found = list.find((s) => s.ServerID === sid);
  if (found) return found;
  return { ServerID: sid, ServerName: `S${sid}`, ShortName: `S${sid}` };
}

export function getServerMeta(serverId) {
  const sid = safeInt(serverId, 1);
  if (Array.isArray(_srvCacheList)) {
    const liveHit = _srvCacheList.find((s) => safeInt(s.ServerID, 0) === sid);
    if (liveHit) return liveHit;
  }
  return SERVERS.find((s) => s.ServerID === sid) || { ServerID: sid, ServerName: `S${sid}`, ShortName: `S${sid}` };
}

export function getServerName(serverId) {
  return getServerMeta(serverId).ServerName;
}

export function safeInt(val, fallback = 0) {
  if (val === null || val === undefined || val === "" || typeof val === "object") return fallback;
  if (typeof val === "boolean") return val ? 1 : 0;
  const n = Number(val);
  if (Number.isFinite(n)) return Math.trunc(n);
  const p = parseInt(String(val), 10);
  return Number.isFinite(p) ? p : fallback;
}

export function loadSharedState(conn, scope, feature, defaultFactory) {
  if (!conn) return typeof defaultFactory === "function" ? defaultFactory() : {};
  try {
    const row = conn
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ?", [
        scope,
        feature,
      ])
      .fetchone();
    if (row && row.data_json) {
      const parsed = JSON.parse(row.data_json);
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch {
    // fallback to default
  }
  return typeof defaultFactory === "function" ? defaultFactory() : {};
}

export function saveSharedState(conn, scope, feature, state) {
  if (!conn) return false;
  const jsonStr = JSON.stringify(state);
  try {
    const existing = conn
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ?", [
        scope,
        feature,
      ])
      .fetchone();
    const prevJson = existing ? (existing.data_json ?? existing[0]) : null;
    if (prevJson === jsonStr) return false;
  } catch {
    // ignore read check failure and proceed with write
  }
  conn.execute(
    `INSERT INTO player_feature_state (player_id, feature, data_json)
     VALUES (?, ?, ?)
     ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
    [scope, feature, jsonStr]
  );
  if (scope === GLOBAL_SCOPE) {
    _globalVersion += 1;
    _globalFeatureVersions.set(String(feature || ""), _globalVersion);
  }
  return true;
}

export function updateSharedStateAtomic(conn, scope, feature, updaterFn, defaultFactory) {
  if (!conn || typeof updaterFn !== "function") return null;
  const run = () => {
    const current = loadSharedState(conn, scope, feature, defaultFactory);
    const next = updaterFn(current);
    const finalState = next === undefined ? current : next;
    saveSharedState(conn, scope, feature, finalState);
    return finalState;
  };
  return typeof conn.withWriteCheckpoint === "function" ? conn.withWriteCheckpoint(run) : run();
}

export function getPlayerRow(conn, playerId) {
  if (!conn || !playerId) return null;
  try {
    return (
      conn.execute("SELECT * FROM players WHERE player_id = ?", [String(playerId)]).fetchone() ||
      null
    );
  } catch {
    return null;
  }
}

export function getPlayerServerId(conn, playerId) {
  const row = getPlayerRow(conn, playerId);
  return safeInt(row?.server_id, 1);
}

let _hostedGuestChecker = null;

export function setHostedGuestChecker(fn) {
  _hostedGuestChecker = typeof fn === "function" ? fn : null;
}

export function isHostedGuestPlayerId(playerId) {
  if (!_hostedGuestChecker) return false;
  const s = String(playerId || "").trim();
  if (!s) return false;
  try {
    return Boolean(_hostedGuestChecker(s));
  } catch {
    return false;
  }
}

// Tài khoản QA ẩn: danh sách ID do qa_accounts.js nạp. Dùng để loại khỏi bảng xếp hạng, thống kê, danh sách.
let _qaPlayerIds = new Set();
export function setQaPlayerIds(ids) {
  _qaPlayerIds = new Set((Array.isArray(ids) ? ids : []).map((x) => String(x)));
}
export function qaPlayerIdList() {
  return [..._qaPlayerIds];
}
export function isQaPlayerId(playerId) {
  return _qaPlayerIds.size > 0 && _qaPlayerIds.has(String(playerId || ""));
}

export function isBotPlayerId(playerId) {
  const s = String(playerId || "");
  return (
    !s ||
    /^9\d{7}$/.test(s) ||
    s === "00000000-0000-4000-8000-000000010001" ||
    s.startsWith("npc_") ||
    s.startsWith("gddh_npc_") ||
    s.startsWith("25000000-0000-0000-0000-") ||
    s.startsWith("bot-") ||
    s.startsWith("bot_")
  );
}

// ---------------------------------------------------------------------------
// Shared Guilds (per-server)
// ---------------------------------------------------------------------------

function defaultGuildRegistry(serverId) {
  const now = nowTs();
  const sName = getServerMeta(serverId).ShortName;
  const defaultGuildId = `guild-default-s${safeInt(serverId, 1)}`;
  return {
    guilds: {
      [defaultGuildId]: {
        Id: defaultGuildId,
        GuildId: defaultGuildId,
        ServerId: safeInt(serverId, 1),
        Name: `Khuyển Dạ Xoa ${sName}`,
        Lv: 3,
        Exp: 1200,
        Fund: 5000,
        MemberCount: 1,
        MaxMemberCount: 30,
        LeaderId: "25000000-0000-0000-0000-000000000002",
        LeaderName: "Sesshomaru",
        Declaration: `Chào mừng chiến binh ${sName} gia nhập Bang Hội!`,
        Notice: "Đoàn kết là sức mạnh! Tham gia Boss Bang mỗi ngày.",
        AutoApply: 1,
        IsAutoApply: 1,
        FAPLimit: 0,
        FapLimit: 0,
        Rank: 1,
        Members: [],
        ApplyList: [],
        BuildLog: [
          {
            PlayerName: "Sesshomaru",
            BuildType: 1,
            FundAdd: 100,
            CreateTime: now - 600,
          },
        ],
        Boss: {
          BossModelId: 12011005,
          BossLv: 1,
          BossHp: 500000,
          BossMaxHp: 500000,
          InspireBuffOpenState: 0,
          InspireBuffOpenTime: 0,
          InspireNum: 0,
          DamageByPlayer: {},
        },
      },
    },
    memberToGuild: {},
  };
}

export function loadGuildRegistry(conn, serverId) {
  const sid = safeInt(serverId, 1);
  const reg = loadSharedState(conn, serverScope(sid), "shared_guilds", () =>
    defaultGuildRegistry(sid)
  );
  if (!reg.guilds || typeof reg.guilds !== "object") reg.guilds = defaultGuildRegistry(sid).guilds;
  if (!reg.memberToGuild || typeof reg.memberToGuild !== "object") reg.memberToGuild = {};
  return reg;
}

export function saveGuildRegistry(conn, serverId, reg) {
  saveSharedState(conn, serverScope(safeInt(serverId, 1)), "shared_guilds", reg);
}

export function getPlayerGuild(conn, playerId, serverId = null) {
  const sid = serverId ?? getPlayerServerId(conn, playerId);
  const reg = loadGuildRegistry(conn, sid);
  const gid = reg.memberToGuild[String(playerId)];
  if (!gid || !reg.guilds[gid]) return { reg, guild: null, serverId: sid };
  return { reg, guild: reg.guilds[gid], serverId: sid };
}

export function getPlayerGuildName(conn, playerId, serverId = null) {
  const { guild } = getPlayerGuild(conn, playerId, serverId);
  return guild ? String(guild.Name || "") : "";
}

export function getPlayerGuildId(conn, playerId, serverId = null) {
  const { guild } = getPlayerGuild(conn, playerId, serverId);
  return guild ? String(guild.Id || "") : "";
}

// ---------------------------------------------------------------------------
// Cross-Cluster PvP Peer Registry (In-Memory RAM Cache, 0 Extra Turso Reads)
// ---------------------------------------------------------------------------

const _remotePeerRosters = new Map(); // apiUrl -> { players, fetchedAt, serverId, serverName }
const _remotePlayerToApi = new Map(); // playerId -> apiUrl
const _remoteFighterCache = new Map(); // playerId -> { team, enemyPets6, fetchedAt, apiUrl }
const REMOTE_FIGHTER_MAX = 240;
const REMOTE_FIGHTER_STALE_MAX_MS = 10 * 60 * 1000; // allow stale fallback up to 10m during transient peer blips
const REMOTE_ROSTER_STALE_MAX_MS = 10 * 60 * 1000;

export function setCrossClusterPeerRoster(apiUrl, players, meta = {}) {
  const key = String(apiUrl || "").trim().replace(/\/+$/, "");
  if (!key) return;
  const now = Date.now();
  const peerSid = safeInt(meta.serverId, 0);
  const peerSName = String(meta.serverName || (peerSid > 0 ? getServerName(peerSid) : "")).trim();
  const peerShort = String(meta.shortName || (peerSid > 0 ? `S${peerSid}` : "")).trim();

  // Remove old playerId -> apiUrl entries owned by this peer
  for (const [pid, owner] of _remotePlayerToApi.entries()) {
    if (owner === key) _remotePlayerToApi.delete(pid);
  }

  const normalized = [];
  const seen = new Set();
  for (const raw of Array.isArray(players) ? players : []) {
    if (!raw || typeof raw !== "object") continue;
    const pid = String(raw.PlayerId || raw.Id || "").trim();
    if (!pid || seen.has(pid) || isBotPlayerId(pid)) continue;
    seen.add(pid);
    const sid = peerSid > 0 ? peerSid : safeInt(raw.ServerId, 1);
    const sName = peerSName || String(raw.ServerName || raw.Zone || getServerName(sid));
    const sShort = peerShort || String(raw.ServerShort || `S${sid}`);
    normalized.push({
      ...raw,
      Id: pid,
      PlayerId: pid,
      ServerId: sid,
      ServerName: sName,
      ServerShort: sShort,
      Zone: sName,
      IsBot: 0,
      IsCrossCluster: true,
      RemoteApiUrl: key,
    });
    _remotePlayerToApi.set(pid, key);
  }

  _remotePeerRosters.set(key, {
    players: normalized,
    fetchedAt: now,
    serverId: peerSid,
    serverName: peerSName,
  });
}

export function getCrossClusterRosterMeta(apiUrl) {
  const key = String(apiUrl || "").trim().replace(/\/+$/, "");
  return _remotePeerRosters.get(key) || null;
}

export function getCrossClusterRosterStats() {
  const now = Date.now();
  let peerCount = 0;
  let remotePlayers = 0;
  const peers = [];
  for (const [apiUrl, entry] of _remotePeerRosters.entries()) {
    if (!entry || now - entry.fetchedAt > REMOTE_ROSTER_STALE_MAX_MS) continue;
    peerCount += 1;
    remotePlayers += entry.players.length;
    peers.push({
      serverId: entry.serverId,
      serverName: entry.serverName,
      players: entry.players.length,
      ageSec: Math.round((now - entry.fetchedAt) / 1000),
    });
  }
  return {
    peerCount,
    remotePlayers,
    cachedFighters: _remoteFighterCache.size,
    peers,
  };
}

export function getRemotePeerApiUrl(playerId) {
  const pid = String(playerId || "").trim();
  if (!pid) return "";
  return _remotePlayerToApi.get(pid) || "";
}

export function listCrossClusterPlayers({ excludePlayerId = null, limit = 50 } = {}) {
  const now = Date.now();
  const maxOut = Math.max(1, safeInt(limit, 50));
  const seen = new Set();
  if (excludePlayerId) seen.add(String(excludePlayerId));
  const buckets = [];
  for (const entry of _remotePeerRosters.values()) {
    if (!entry || now - entry.fetchedAt > REMOTE_ROSTER_STALE_MAX_MS) continue;
    const filtered = entry.players.filter((p) => p && p.PlayerId && !seen.has(String(p.PlayerId)));
    if (filtered.length > 0) buckets.push(filtered);
  }
  if (buckets.length === 0) return [];

  // Round-robin across peer clusters so newer servers (e.g. S3) are never drowned out by older high-FAP servers (e.g. S1)
  const out = [];
  const cursors = buckets.map(() => 0);
  let progressed = true;
  while (out.length < maxOut && progressed) {
    progressed = false;
    for (let b = 0; b < buckets.length && out.length < maxOut; b++) {
      const list = buckets[b];
      while (cursors[b] < list.length) {
        const p = list[cursors[b]++];
        const pid = String(p.PlayerId);
        if (seen.has(pid)) continue;
        seen.add(pid);
        out.push({ ...p });
        progressed = true;
        break;
      }
    }
  }
  return out;
}

export function setCrossClusterFighter(playerId, snapshot) {
  const pid = String(playerId || "").trim();
  if (!pid || !snapshot || !snapshot.team) return;
  const now = Date.now();
  if (_remoteFighterCache.size >= REMOTE_FIGHTER_MAX) {
    let oldestKey = null;
    let oldestTs = Infinity;
    for (const [k, v] of _remoteFighterCache.entries()) {
      if (now - v.fetchedAt > REMOTE_FIGHTER_STALE_MAX_MS) {
        _remoteFighterCache.delete(k);
      } else if (v.fetchedAt < oldestTs) {
        oldestTs = v.fetchedAt;
        oldestKey = k;
      }
    }
    if (_remoteFighterCache.size >= REMOTE_FIGHTER_MAX && oldestKey) {
      _remoteFighterCache.delete(oldestKey);
    }
  }
  _remoteFighterCache.set(pid, {
    team: snapshot.team,
    enemyPets6: Array.isArray(snapshot.enemyPets6) ? snapshot.enemyPets6 : [],
    fetchedAt: now,
    apiUrl: String(snapshot.apiUrl || ""),
  });
}

export function getCrossClusterFighter(playerId) {
  const pid = String(playerId || "").trim();
  if (!pid) return null;
  const hit = _remoteFighterCache.get(pid);
  if (!hit) return null;
  if (Date.now() - hit.fetchedAt > REMOTE_FIGHTER_STALE_MAX_MS) {
    _remoteFighterCache.delete(pid);
    return null;
  }
  return hit;
}

export function isCrossClusterFighterFresh(playerId, maxAgeMs = 60_000) {
  const pid = String(playerId || "").trim();
  if (!pid) return false;
  const hit = _remoteFighterCache.get(pid);
  return Boolean(hit && Date.now() - hit.fetchedAt <= maxAgeMs);
}

// ---------------------------------------------------------------------------
// Real Player Roster (Same-Server & Cross-Server)
// ---------------------------------------------------------------------------

export function getSlotHeroModelList(conn, playerId) {
  if (!conn || !playerId) return [];
  try {
    const rows = conn
      .execute(
        `SELECT slot_id, hero_id, hero_model_id FROM player_slots
         WHERE player_id = ? AND COALESCE(hero_model_id, 0) > 0
         ORDER BY slot_id ASC LIMIT 6`,
        [String(playerId)]
      )
      .fetchall();
    return rows.map((r, idx) => ({
      Id: String(r.hero_id || `slot_${idx + 1}`),
      HeroModelId: safeInt(r.hero_model_id, 12010001),
    }));
  } catch {
    return [];
  }
}

export function listRealPlayers(conn, { serverId = null, excludePlayerId = null, limit = 50, includeRemote = true } = {}) {
  if (!conn) return [];
  let rows = [];
  try {
    if (serverId !== null && serverId !== undefined) {
      rows = conn
        .execute(
          `SELECT * FROM players
           WHERE is_new_player = 0 AND server_id = ?
           ORDER BY CASE WHEN (player_id GLOB '9*' AND LENGTH(player_id) = 8) OR player_id = '00000000-0000-4000-8000-000000010001' OR player_id LIKE 'bot-%' OR player_id LIKE '25000000-0000-0000-0000-%' THEN 1 ELSE 0 END ASC, fap DESC, lv DESC LIMIT ?`,
          [safeInt(serverId, 1), safeInt(limit, 50)]
        )
        .fetchall();
    } else {
      rows = conn
        .execute(
          `SELECT * FROM players
           WHERE is_new_player = 0
           ORDER BY CASE WHEN (player_id GLOB '9*' AND LENGTH(player_id) = 8) OR player_id = '00000000-0000-4000-8000-000000010001' OR player_id LIKE 'bot-%' OR player_id LIKE '25000000-0000-0000-0000-%' THEN 1 ELSE 0 END ASC, fap DESC, lv DESC LIMIT ?`,
          [safeInt(limit, 50)]
        )
        .fetchall();
    }
  } catch {
    return [];
  }

  const guildCache = new Map();
  const getReg = (sid) => {
    if (!guildCache.has(sid)) guildCache.set(sid, loadGuildRegistry(conn, sid));
    return guildCache.get(sid);
  };

  const pids = rows
    .map((r) => String(r.player_id || ""))
    .filter((pid) => pid && !isHostedGuestPlayerId(pid) && !isQaPlayerId(pid) && (!excludePlayerId || pid !== String(excludePlayerId)));
  const slotsByPid = new Map();
  if (pids.length > 0) {
    try {
      const ph = pids.map(() => "?").join(",");
      const sRows = conn
        .execute(
          `SELECT player_id, slot_id, hero_id, hero_model_id FROM player_slots
           WHERE player_id IN (${ph}) AND COALESCE(hero_model_id, 0) > 0
           ORDER BY player_id ASC, slot_id ASC`,
          pids
        )
        .fetchall();
      for (const sr of sRows) {
        const spid = String(sr.player_id || "");
        let arr = slotsByPid.get(spid);
        if (!arr) {
          arr = [];
          slotsByPid.set(spid, arr);
        }
        if (arr.length < 6) {
          arr.push({
            Id: String(sr.hero_id || `slot_${arr.length + 1}`),
            HeroModelId: safeInt(sr.hero_model_id, 12010001),
          });
        }
      }
    } catch {
      // fallback empty slot map
    }
  }

  const out = [];
  for (const r of rows) {
    const pid = String(r.player_id || "");
    if (!pid || isHostedGuestPlayerId(pid) || isQaPlayerId(pid) || (excludePlayerId && pid === String(excludePlayerId))) continue;
    const sid = safeInt(r.server_id, 1);
    const sMeta = getLiveServerMeta(conn, sid);
    const sName = sMeta.ServerName;
    const sShort = sMeta.ShortName || `S${sid}`;
    const reg = getReg(sid);
    const gid = reg.memberToGuild[pid];
    const gName = gid && reg.guilds[gid] ? String(reg.guilds[gid].Name || "") : "";
    const slotModels = slotsByPid.get(pid) || [];
    const headId = safeInt(r.head_image_id, slotModels[0]?.HeroModelId || 12010004);
    out.push({
      Id: pid,
      PlayerId: pid,
      Name: String(r.player_name || `Chiến Binh ${pid.slice(0, 4)}`),
      Lv: Math.max(1, safeInt(r.lv, 1)),
      Exp: Math.max(0, safeInt(r.exp, 0)),
      FAP: Math.max(1000, safeInt(r.fap, 1000)),
      VIP: safeInt(r.vip, 0),
      Vip: safeInt(r.vip, 0),
      TowerCount: Math.max(0, safeInt(r.tower_count, 0)),
      StarCount: Math.max(0, safeInt(r.star_count, 0)),
      HeadImageId: headId,
      FashionModelId: safeInt(r.fashion_model_id, 0),
      StarId: safeInt(r.star_id, 0),
      ServerId: sid,
      ServerName: sName,
      ServerShort: sShort,
      Zone: sName,
      Guild: gName,
      GuildName: gName,
      GuildId: gid || "",
      SlotHeroModelIdList:
        slotModels.length > 0 ? slotModels : [{ Id: `${pid}_s1`, HeroModelId: headId }],
      LastLoginTime: safeInt(r.last_login_time, nowTs()),
      IsOnline: nowTs() - safeInt(r.last_login_time, 0) < 900 ? 1 : 0,
      IsBot: isBotPlayerId(pid) ? 1 : 0,
    });
  }

  // Cross-server mode (serverId == null): merge real human players synced from peer clusters (S1 <-> S2 <-> S3)
  if ((serverId === null || serverId === undefined) && includeRemote !== false) {
    const remoteList = listCrossClusterPlayers({ excludePlayerId, limit: safeInt(limit, 50) });
    if (remoteList.length > 0) {
      const seen = new Set(out.map((p) => String(p.PlayerId)));
      for (const rp of remoteList) {
        const rpid = String(rp.PlayerId || "");
        if (!rpid || seen.has(rpid)) continue;
        seen.add(rpid);
        out.push(rp);
      }
      out.sort((a, b) => {
        const botA = safeInt(a.IsBot, 0);
        const botB = safeInt(b.IsBot, 0);
        if (botA !== botB) return botA - botB;
        return safeInt(b.FAP, 0) - safeInt(a.FAP, 0) || safeInt(b.Lv, 0) - safeInt(a.Lv, 0);
      });
      return out.slice(0, safeInt(limit, 50));
    }
  }
  return out;
}

// Cộng sát thương/giảm sát thương PvP từ kỹ năng sủng vật vào DAMADDR/DAMCUTR
export function applyPetSkillPvpStats(h) {
  if (!h || typeof h !== "object" || Object.keys(h).length === 0) return h;
  const add = safeInt(h.PSPVPADDR, 0);
  const cut = safeInt(h.PSPVPCUTR, 0);
  if (add === 0 && cut === 0) return h;
  return {
    ...h,
    DAMADDR: safeInt(h.DAMADDR, 0) + add,
    DAMCUTR: safeInt(h.DAMCUTR, 0) + cut,
    PSPVPADDR: 0,
    PSPVPCUTR: 0,
  };
}

export function simulateQuickPvpTeams(mySlots6, enemySlots6, myFsp, enemyFsp, myFap, enemyFap, { unlimitedRounds = false } = {}) {
  const mkUnit = (h, side, idx) => {
    if (!h || Object.keys(h).length === 0) return null;
    const hp = Math.max(1, safeInt(h.HP, 1000));
    const ap = Math.max(1, safeInt(h.AP, 100));
    const def = Math.max(0, safeInt(h.DEF, 0));
    const rp = Math.max(0, safeInt(h.RP, 50));
    const cri = Math.max(0, Math.min(8000, safeInt(h.CRI, 500)));
    const damAddR = Math.max(0, Math.min(20000, safeInt(h.DAMADDR, 0)));
    const damCutR = Math.max(0, Math.min(7500, safeInt(h.DAMCUTR, 0)));
    return { side, idx, hp, maxHp: hp, ap, def, rp, cri, damAddR, damCutR };
  };
  const teamA = (mySlots6 || []).map((h, i) => mkUnit(h, 0, i)).filter(Boolean);
  const teamB = (enemySlots6 || []).map((h, i) => mkUnit(h, 1, i)).filter(Boolean);
  if (teamA.length === 0) return false;
  if (teamB.length === 0) return true;

  const firstSide = myFsp >= enemyFsp ? 0 : 1;
  const pickTarget = (defenders) => defenders.find((u) => u.hp > 0) || null;
  const doAttack = (atk, defenders) => {
    const alive = defenders.filter((u) => u.hp > 0);
    if (alive.length === 0) return;
    const isSkill = atk.rp >= 100;
    const targets = isSkill ? alive.slice(0, Math.min(3, alive.length)) : [pickTarget(alive)];
    const mult = isSkill ? 1.55 : 1.0;
    atk.rp = isSkill ? 0 : atk.rp + 50;
    for (const tgt of targets) {
      if (!tgt || tgt.hp <= 0) continue;
      const baseDmg = Math.max(atk.ap * 0.12, atk.ap - tgt.def * 0.65);
      const criMult = 1 + (atk.cri / 10000) * 0.5;
      const addMult = 1 + atk.damAddR / 10000;
      const cutMult = Math.max(0.25, 1 - tgt.damCutR / 10000);
      const dmg = Math.max(1, Math.trunc(baseDmg * mult * criMult * addMult * cutMult));
      tgt.hp = Math.max(0, tgt.hp - dmg);
      tgt.rp += 25;
    }
  };

  const maxRounds = unlimitedRounds ? 500 : 15;
  let staleRounds = 0;
  let lastTotalHp = teamA.reduce((s, u) => s + u.hp, 0) + teamB.reduce((s, u) => s + u.hp, 0);
  for (let round = 0; round < maxRounds; round++) {
    for (let slot = 0; slot < 6; slot++) {
      for (const side of firstSide === 0 ? [0, 1] : [1, 0]) {
        const atk = (side === 0 ? teamA : teamB).find((u) => u.idx === slot && u.hp > 0);
        if (!atk) continue;
        doAttack(atk, side === 0 ? teamB : teamA);
        if (!teamB.some((u) => u.hp > 0)) return true;
        if (!teamA.some((u) => u.hp > 0)) return false;
      }
    }
    if (unlimitedRounds) {
      const curTotalHp = teamA.reduce((s, u) => s + u.hp, 0) + teamB.reduce((s, u) => s + u.hp, 0);
      if (curTotalHp === lastTotalHp) {
        staleRounds += 1;
        if (staleRounds >= 15) break;
      } else {
        staleRounds = 0;
        lastTotalHp = curTotalHp;
      }
    }
  }
  const hpRatioA = teamA.reduce((s, u) => s + u.hp, 0) / Math.max(1, teamA.reduce((s, u) => s + u.maxHp, 0));
  const hpRatioB = teamB.reduce((s, u) => s + u.hp, 0) / Math.max(1, teamB.reduce((s, u) => s + u.maxHp, 0));
  if (Math.abs(hpRatioA - hpRatioB) > 0.001) return hpRatioA > hpRatioB;
  return myFap > enemyFap || (myFap === enemyFap && myFsp >= enemyFsp);
}

export function resolvePlayerCombatSide(conn, playerId, ctx, fallbackMeta = null) {
  const pid = String(playerId || "");
  let team = conn && pid
    ? rpc_economy_shops.buildTeamSideFighters(conn, pid, ctx, false)
    : { slots6: Array.from({ length: 6 }, () => ({})), fighters: [], fsp: 0, fap: 0, hasRealTeam: false };
  if (!team.hasRealTeam && pid) {
    const remote = getCrossClusterFighter(pid);
    if (remote?.team?.hasRealTeam && Array.isArray(remote.team.slots6)) {
      const remapped = remote.team.slots6.slice(0, 6).map((s, idx) =>
        s && typeof s === "object" && Object.keys(s).length > 0
          ? { ...s, SlotId: idx + 1, IsBoss: false }
          : {}
      );
      while (remapped.length < 6) remapped.push({});
      team = {
        slots6: remapped,
        fighters: remapped.filter((s) => Object.keys(s).length > 0),
        fsp: safeInt(remote.team.fsp, 0),
        fap: safeInt(remote.team.fap, 0),
        hasRealTeam: true,
      };
    }
  }
  if (!team.hasRealTeam) {
    const models = ctx?.HERO_MODELS || {};
    const totalFap = Math.max(3000, safeInt(fallbackMeta?.FAP, 30000));
    const headModel = safeInt(fallbackMeta?.HeadImageId, 12011005) || 12011005;
    const f = rpc_economy_shops._build_fighter_object(
      models,
      headModel,
      Math.max(1500, Math.trunc(totalFap * 0.45)),
      Math.max(150, Math.trunc(totalFap * 0.04)),
      Math.max(60, Math.trunc(totalFap * 0.015)),
      600,
      1,
      60,
      { isEnemy: false }
    );
    return {
      slots6: [f, {}, {}, {}, {}, {}],
      fighters: [f],
      fsp: safeInt(f.FSP, 600),
      fap: totalFap,
      hasRealTeam: false,
    };
  }
  const slots6 = team.slots6.map((s) => (s && Object.keys(s).length > 0 ? s : {}));
  const fsp = team.fsp > 0 ? team.fsp : slots6.reduce((sum, h) => sum + safeInt(h?.FSP, 0), 0);
  const fap = team.fap > 0 ? team.fap : Math.max(1000, safeInt(fallbackMeta?.FAP, 30000));
  return { slots6, fighters: team.fighters, fsp, fap, hasRealTeam: true };
}

export function buildRealOpponentFightInfo(
  conn,
  playerId,
  targetId,
  ctx,
  fallbackModel = 12011005,
  fallbackFap = 30000,
  mode = "pvp",
  targetMeta = null,
  extraOpts = null
) {
  const models = ctx?.HERO_MODELS || {};
  let myTeam = rpc_economy_shops.buildTeamSideFighters(conn, playerId, ctx, false);
  let remotePlayerPets6 = null;
  if (!myTeam.hasRealTeam && playerId) {
    const remoteAlly = getCrossClusterFighter(String(playerId));
    if (remoteAlly?.team?.hasRealTeam && Array.isArray(remoteAlly.team.slots6)) {
      const remappedSlots = remoteAlly.team.slots6.slice(0, 6).map((s, idx) =>
        s && typeof s === "object" && Object.keys(s).length > 0
          ? { ...s, SlotId: idx + 1, IsBoss: false }
          : {}
      );
      while (remappedSlots.length < 6) remappedSlots.push({});
      myTeam = {
        slots6: remappedSlots,
        fighters: remappedSlots.filter((s) => Object.keys(s).length > 0),
        fsp: safeInt(remoteAlly.team.fsp, 0),
        fap: safeInt(remoteAlly.team.fap, 0),
        hasRealTeam: true,
      };
      if (Array.isArray(remoteAlly.enemyPets6)) {
        remotePlayerPets6 = remoteAlly.enemyPets6;
      }
    }
  }
  const mySlots6 = myTeam.slots6.map((s) => (s && Object.keys(s).length > 0 ? applyPetSkillPvpStats(s) : {}));
  if (!mySlots6.some((h) => Object.keys(h).length > 0)) {
    mySlots6[0] = rpc_economy_shops._build_fighter_object(
      models,
      12011005,
      5000,
      1200,
      300,
      500,
      1,
      35,
      { isEnemy: false }
    );
  }
  const myFsp =
    myTeam.fsp > 0
      ? myTeam.fsp
      : mySlots6.reduce((sum, h) => sum + safeInt(h?.FSP, 0), 0);
  const myFap =
    myTeam.fap > 0
      ? myTeam.fap
      : mySlots6.reduce(
          (sum, h) =>
            sum +
            (Object.keys(h).length > 0
              ? Math.trunc(safeInt(h.HP, 0) + safeInt(h.AP, 0) * 10 + safeInt(h.DEF, 0) * 10)
              : 0),
          0
        ) || 2469;

  // Build opponent side directly from that target account's real formation, stats, and positions
  // (falls back to cross-cluster cached real fighter snapshot when opponent is on a peer cluster like S2 <-> S3!)
  let enemyTeam =
    conn && targetId
      ? rpc_economy_shops.buildTeamSideFighters(conn, String(targetId), ctx, true)
      : { slots6: Array.from({ length: 6 }, () => ({})), fighters: [], fsp: 0, fap: 0, hasRealTeam: false };
  let remoteEnemyPets6 = null;
  if (!enemyTeam.hasRealTeam && targetId) {
    const remoteOpp = getCrossClusterFighter(String(targetId));
    if (remoteOpp?.team?.hasRealTeam && Array.isArray(remoteOpp.team.slots6)) {
      const remappedEnemy = remoteOpp.team.slots6.slice(0, 6).map((s, idx) =>
        s && typeof s === "object" && Object.keys(s).length > 0
          ? { ...s, SlotId: 7 + idx }
          : {}
      );
      while (remappedEnemy.length < 6) remappedEnemy.push({});
      enemyTeam = {
        slots6: remappedEnemy,
        fighters: remappedEnemy.filter((s) => Object.keys(s).length > 0),
        fsp: safeInt(remoteOpp.team.fsp, 0),
        fap: safeInt(remoteOpp.team.fap, 0),
        hasRealTeam: true,
      };
      if (Array.isArray(remoteOpp.enemyPets6)) {
        remoteEnemyPets6 = remoteOpp.enemyPets6;
      }
    }
  }

  let enemySlots6 = enemyTeam.slots6.map((s) => (s && Object.keys(s).length > 0 ? applyPetSkillPvpStats(s) : {}));
  let enemyFighters = enemySlots6.filter((s) => Object.keys(s).length > 0);
  let enemyFsp = enemyTeam.fsp;
  let enemyFap = enemyTeam.fap;

  // Only if the targetId does not exist in DB (e.g. a static fixture), build from that fixture's own hero list
  if (!enemyTeam.hasRealTeam) {
    const rawList = Array.isArray(targetMeta?.SlotHeroModelIdList) ? targetMeta.SlotHeroModelIdList : [];
    const fixtureModels = rawList
      .map((entry) =>
        typeof entry === "object" && entry !== null
          ? safeInt(entry.HeroModelId ?? entry.ModelId, 0)
          : safeInt(entry, 0)
      )
      .filter((mid) => mid > 0)
      .slice(0, 6);
    if (fixtureModels.length === 0) {
      fixtureModels.push(safeInt(fallbackModel, 12011005));
    }
    const targetLv = Math.max(1, safeInt(targetMeta?.Lv, 30));
    const totalFap = Math.max(3000, safeInt(targetMeta?.FAP, fallbackFap));
    const perHeroFap = Math.max(1000, Math.trunc(totalFap / fixtureModels.length));
    const perHp = Math.max(1500, Math.trunc(perHeroFap * 0.45));
    const perAp = Math.max(150, Math.trunc(perHeroFap * 0.04));
    const perDef = Math.max(60, Math.trunc(perHeroFap * 0.015));
    const perFsp = Math.max(100, 120 + targetLv * 8);
    const targetName = String(targetMeta?.Name || "");

    enemySlots6 = Array.from({ length: 6 }, () => ({}));
    enemyFighters = [];
    for (let i = 0; i < fixtureModels.length; i++) {
      const f = rpc_economy_shops._build_fighter_object(
        models,
        fixtureModels[i],
        perHp,
        perAp,
        perDef,
        perFsp,
        7 + i,
        targetLv,
        {
          isEnemy: true,
          step: Math.min(8, Math.floor(targetLv / 10)),
          npcName: i === 0 && targetName ? targetName : "",
          heroId: `${targetId || "opp"}_h${i + 1}`,
        }
      );
      enemySlots6[i] = f;
      enemyFighters.push(f);
    }
    enemyFsp = enemyFighters.reduce((sum, f) => sum + safeInt(f.FSP, 0), 0);
    enemyFap = totalFap;
  }

  const unlimitedRounds = mode === "pvp" || mode === "pvp_inter" || mode === "pvp_inter_top" || mode === "gddh";
  const heroes12 = [...mySlots6, ...enemySlots6];
  // simulateQuickPvpTeams chỉ là mô phỏng thô (không có kỹ năng/sủng vật/bộ trang bị) nên có thể xử thua
  // khi lực chiến hơn gấp đôi, trong khi trận phát lại ở client thắng rõ ràng. Khi chênh lực chiến áp đảo
  // (>= 1.5 lần) thì tin lực chiến thật và xử thắng, để client và server không mâu thuẫn.
  const quickWin = simulateQuickPvpTeams(mySlots6, enemySlots6, myFsp, enemyFsp, myFap, enemyFap, { unlimitedRounds });
  const decisiveFapLead = enemyFap > 0 && myFap >= enemyFap * 1.5 && enemyTeam.hasRealTeam;
  const isWin = quickWin || decisiveFapLead;
  const winInt = isWin ? 1 : 0;
  const fixedRandNum = extraOpts && Number.isFinite(Number(extraOpts.randNum)) && Number(extraOpts.randNum) > 0
    ? Math.trunc(Number(extraOpts.randNum))
    : Math.floor(Math.random() * 2147483647) + 1;

  return {
    FightResult: winInt,
    IsWin: winInt,
    IsWinFight: winInt,
    Win: isWin,
    Star: isWin ? 3 : 0,
    EnemyList: enemyFighters,
    ClientHeros: heroes12,
    FightObjs: [
      {
        Heros: heroes12,
        TeamData: [
          { Fsp: myFsp, Fap: myFap },
          { Fsp: enemyFsp, Fap: enemyFap },
        ],
        CombatRounds: unlimitedRounds ? -1 : 30,
        RandNum: fixedRandNum,
        IsPVP: true,
        Pets: (conn || remotePlayerPets6 || remoteEnemyPets6)
          ? bot_players_engine.buildBattlePetsArray(conn, playerId, targetId, heroes12, {
              remotePlayerPets6,
              remoteEnemyPets6,
            })
          : [],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Shared Server Notices
// ---------------------------------------------------------------------------

// Tin đang được hiện: đang bật, đúng máy chủ, trong thời gian hiện
export function activeNotices(list, serverId, now = nowTs()) {
  const sid = safeInt(serverId, 0);
  const arr = Array.isArray(list) ? list : [];
  return arr
    .filter((n) => {
      if (!n || typeof n !== "object") return false;
      if (safeInt(n.Enabled, 1) === 0) return false;
      const nSid = safeInt(n.ServerId, 0);
      if (nSid !== 0 && sid !== 0 && nSid !== sid) return false;
      const bTime = safeInt(n.BeginTime, 0);
      const eTime = safeInt(n.EndTime, 0);
      if (bTime > 0 && bTime > now) return false;
      if (eTime > 0 && eTime <= now) return false;
      return true;
    })
    .sort((a, b) => safeInt(a.Sort, 0) - safeInt(b.Sort, 0));
}

export function getServerNotices(conn, serverId = 1) {
  const sid = safeInt(serverId, 1);
  const custom = loadSharedState(conn, GLOBAL_SCOPE, "server_notices", () => ({ list: [] }));
  const now = nowTs();
  const defaults = [
    {
      Id: 1,
      IsDefault: true,
      NoticeId: 1,
      TagName: "Liên Server",
      Title: "Ba Máy Chủ Khuyển Dạ Xoa",
      Pic: "npcbs_12011004.png",
      Content:
        "Chào mừng đến với Khuyển Dạ Xoa! Hiện có ba máy chủ S1, S2 và S3, cùng chung Khiêu Chiến Liên Server và Chat Trực Tuyến.",
      SubModuleId: 0,
      Type: 1,
      Sort: 1,
      BeginTime: now - 86400,
      EndTime: now + 86400 * 365,
      CreateTime: now - 3600,
      ServerId: sid,
    },
    {
      Id: 2,
      IsDefault: true,
      NoticeId: 2,
      TagName: "Quyết Đấu",
      Title: "Quyết Đấu & Võ Đạo Hội Liên Server",
      Content:
        "Thách đấu đội hình của người chơi thật ở cả ba máy chủ trong Đấu Trường, Liên Server và Đấu Võ.",
      SubModuleId: 0,
      Type: 2,
      Sort: 2,
      BeginTime: now - 86400,
      EndTime: now + 86400 * 365,
      CreateTime: now - 1800,
      ServerId: sid,
    },
  ];
  const extra = Array.isArray(custom.list) ? custom.list : [];
  // admin đã lưu thì theo đúng danh sách đó, xoá hết là không còn tin nào
  if (custom.override) {
    return activeNotices(extra, sid, now).map((n) => ({ ...n, Pic: n.Pic || "npcbs_12011004.png", ServerId: sid }));
  }
  return [...extra.map((n) => ({ ...n, Pic: n.Pic || "npcbs_12011004.png" })), ...defaults];
}

// ---------------------------------------------------------------------------
// Shared Enemy Tracking (Real PvP / Rob / GDDH attacks)
// ---------------------------------------------------------------------------

export function loadPlayerEnemies(conn, playerId) {
  const state = loadSharedState(conn, inboxScope(playerId), "enemies", () => ({ list: [] }));
  // Enemy.GetEnemyList is the client's Chat Blacklist (ChatLayer:isEnemy).
  // Filter out legacy auto-recorded PvP entries (which had Source = "pvp"/"pvpinter"/"gddh")
  // so players who fought in PvP never silently block each other's World/Guild/Private chat.
  const raw = (Array.isArray(state.list) ? state.list : []).filter((e) => e && !e.Source);
  if (raw.length === 0) return [];
  const pids = [...new Set(raw.map((e) => String(e.PlayerId || "")).filter(Boolean))];
  const liveByPid = new Map();
  if (pids.length > 0 && conn) {
    try {
      const ph = pids.map(() => "?").join(",");
      const rows = conn.execute(`SELECT * FROM players WHERE player_id IN (${ph})`, pids).fetchall();
      for (const lr of rows) liveByPid.set(String(lr.player_id || ""), lr);
    } catch {}
  }
  const guildCache = new Map();
  const getGuildNameCached = (pid, sid) => {
    if (!guildCache.has(sid)) guildCache.set(sid, loadGuildRegistry(conn, sid));
    const reg = guildCache.get(sid);
    const gid = reg.memberToGuild[String(pid)];
    return gid && reg.guilds[gid] ? String(reg.guilds[gid].Name || "") : "";
  };
  return raw.map((e) => {
    const live = liveByPid.get(String(e.PlayerId || ""));
    if (!live) return e;
    const sid = safeInt(live.server_id, 1);
    return {
      ...e,
      Name: String(live.player_name || e.Name || "Đối thủ"),
      Lv: Math.max(1, safeInt(live.lv, e.Lv || 1)),
      FAP: Math.max(1000, safeInt(live.fap, e.FAP || 1000)),
      HeadImageId: safeInt(live.head_image_id, e.HeadImageId || 12010004),
      FashionModelId: safeInt(live.fashion_model_id, e.FashionModelId || 0),
      VIP: safeInt(live.vip, 0),
      Vip: safeInt(live.vip, 0),
      GuildName: getGuildNameCached(e.PlayerId, sid),
      ServerName: getServerName(sid),
      IsOnline: nowTs() - safeInt(live.last_login_time, 0) < 900 ? 1 : 0,
    };
  });
}

export function recordEnemyAttack(conn, attackerId, defenderId, source = "pvp") {
  // No-op: Enemy.GetEnemyList is used exclusively by ChatLayer.lua as the chat blacklist.
  // PvP battle history is already stored in Arena/Cross-Server/GDDH fight logs.
  void conn; void attackerId; void defenderId; void source;
}

export function addManualEnemy(conn, playerId, targetId) {
  if (!conn || !playerId || !targetId || String(playerId) === String(targetId)) return;
  const target = getPlayerRow(conn, targetId);
  const state = loadSharedState(conn, inboxScope(playerId), "enemies", () => ({ list: [] }));
  const list = (Array.isArray(state.list) ? state.list : []).filter((e) => e && !e.Source);
  if (list.some((e) => String(e.PlayerId) === String(targetId))) return;
  const sid = target ? safeInt(target.server_id, 1) : 1;
  list.unshift({
    PlayerId: String(targetId),
    Name: target ? String(target.player_name || `Enemy_${targetId}`) : `Enemy_${targetId}`,
    Lv: target ? Math.max(1, safeInt(target.lv, 1)) : 35,
    FAP: target ? Math.max(1000, safeInt(target.fap, 1000)) : 30000,
    HeadImageId: target ? safeInt(target.head_image_id, 12010004) : 12010004,
    FashionModelId: target ? safeInt(target.fashion_model_id, 0) : 0,
    GuildName: target ? getPlayerGuildName(conn, targetId, sid) : "",
    ServerName: getServerName(sid),
    IsOnline: 1,
    LastLoginTime: nowTs(),
    Manual: true,
  });
  state.list = list.slice(0, 30);
  saveSharedState(conn, inboxScope(playerId), "enemies", state);
}

export function deleteEnemy(conn, playerId, targetId) {
  if (!conn || !playerId) return;
  const state = loadSharedState(conn, inboxScope(playerId), "enemies", () => ({ list: [] }));
  state.list = (state.list || []).filter((e) => String(e.PlayerId) !== String(targetId));
  saveSharedState(conn, inboxScope(playerId), "enemies", state);
}

// ---------------------------------------------------------------------------
// Shared Friend Inbox (Applies, Messages, Stamina Gifts, Bidirectional Friends)
// ---------------------------------------------------------------------------

export function loadFriendInbox(conn, playerId) {
  const st = loadSharedState(conn, inboxScope(playerId), "friend_inbox", () => ({
    friendIds: [],
    applies: [],
    messages: [],
    staGifts: [],
    nextId: 1000,
  }));
  if (!Array.isArray(st.friendIds)) st.friendIds = [];
  if (!Array.isArray(st.applies)) st.applies = [];
  if (!Array.isArray(st.messages)) st.messages = [];
  if (!Array.isArray(st.staGifts)) st.staGifts = [];
  if (!Number.isFinite(st.nextId)) st.nextId = 1000;
  return st;
}

export function saveFriendInbox(conn, playerId, state) {
  saveSharedState(conn, inboxScope(playerId), "friend_inbox", state);
}

export function toSocialPlayerCard(conn, pid, knownGuildName = null) {
  const row = getPlayerRow(conn, pid);
  if (!row) return null;
  const sid = safeInt(row.server_id, 1);
  return {
    Id: String(pid),
    PlayerId: String(pid),
    Name: String(row.player_name || `Player_${pid}`),
    Lv: Math.max(1, safeInt(row.lv, 1)),
    FAP: Math.max(1000, safeInt(row.fap, 1000)),
    HeadImageId: safeInt(row.head_image_id, 12010004),
    FashionModelId: safeInt(row.fashion_model_id, 0),
    VIP: safeInt(row.vip, 0),
    Vip: safeInt(row.vip, 0),
    IsOnline: nowTs() - safeInt(row.last_login_time, 0) < 900 ? 1 : 0,
    LastLoginTime: safeInt(row.last_login_time, nowTs()),
    IsSendSTA: 0,
    IsGetSTA: 0,
    IsReceiveSTA: 0,
    CanSendSTA: true,
    CanGetSTA: true,
    GuildName: knownGuildName !== null ? knownGuildName : getPlayerGuildName(conn, pid, sid),
    ServerName: getServerName(sid),
  };
}

/**
 * Batch-load social player cards in O(1) SQL queries per chunk instead of N+1.
 */
export function getSocialPlayerCardsBatch(conn, playerIds, guildNameByPid = null) {
  const result = new Map();
  if (!conn || !Array.isArray(playerIds) || playerIds.length === 0) return result;
  const uniqueIds = [...new Set(playerIds.map((id) => String(id || "")).filter((id) => id && !isBotPlayerId(id)))];
  if (uniqueIds.length === 0) return result;

  const regCache = new Map();
  const resolveGuildName = (pid, sid) => {
    if (guildNameByPid instanceof Map && guildNameByPid.has(pid)) return guildNameByPid.get(pid);
    if (guildNameByPid && typeof guildNameByPid === "object" && !(guildNameByPid instanceof Map) && Object.prototype.hasOwnProperty.call(guildNameByPid, pid)) {
      return guildNameByPid[pid];
    }
    let reg = regCache.get(sid);
    if (!reg) {
      reg = loadGuildRegistry(conn, sid);
      regCache.set(sid, reg);
    }
    const gid = reg?.memberToGuild?.[pid];
    const g = gid && reg?.guilds?.[gid];
    return g ? String(g.Name || "") : "";
  };

  const now = nowTs();
  for (let i = 0; i < uniqueIds.length; i += 200) {
    const chunk = uniqueIds.slice(i, i + 200);
    const placeholders = chunk.map(() => "?").join(",");
    const rows = conn.execute(
      `SELECT * FROM players WHERE player_id IN (${placeholders})`,
      chunk,
    ).fetchall() || [];
    for (const row of rows) {
      const pid = String(row.player_id);
      const sid = safeInt(row.server_id, 1);
      result.set(pid, {
        Id: pid,
        PlayerId: pid,
        Name: String(row.player_name || `Player_${pid}`),
        Lv: Math.max(1, safeInt(row.lv, 1)),
        FAP: Math.max(1000, safeInt(row.fap, 1000)),
        HeadImageId: safeInt(row.head_image_id, 12010004),
        FashionModelId: safeInt(row.fashion_model_id, 0),
        VIP: safeInt(row.vip, 0),
        Vip: safeInt(row.vip, 0),
        IsOnline: now - safeInt(row.last_login_time, 0) < 900 ? 1 : 0,
        LastLoginTime: safeInt(row.last_login_time, now),
        IsSendSTA: 0,
        IsGetSTA: 0,
        IsReceiveSTA: 0,
        CanSendSTA: true,
        CanGetSTA: true,
        GuildName: resolveGuildName(pid, sid),
        ServerName: getServerName(sid),
      });
    }
  }
  return result;
}

export function deliverFriendApply(conn, fromPlayerId, toPlayerId, text = "") {
  if (!conn || !fromPlayerId || !toPlayerId || String(fromPlayerId) === String(toPlayerId)) return;
  if (isBotPlayerId(toPlayerId)) return;
  const sender = toSocialPlayerCard(conn, fromPlayerId);
  if (!sender) return;
  const inbox = loadFriendInbox(conn, toPlayerId);
  if (inbox.friendIds.includes(String(fromPlayerId))) return;
  inbox.applies = inbox.applies.filter((a) => String(a.SendPlayerId) !== String(fromPlayerId));
  inbox.nextId += 1;
  inbox.applies.unshift({
    Id: inbox.nextId,
    Type: 1,
    SendPlayerId: String(fromPlayerId),
    SendPlayerName: sender.Name,
    SendPlayerLv: sender.Lv,
    SendPlayerFAP: sender.FAP,
    HeadImageId: sender.HeadImageId,
    FashionModelId: sender.FashionModelId,
    Subject: "Lời mời kết bạn",
    Content: text || "Xin chào, kết bạn cùng phiêu lưu nhé!",
    SendTime: nowTs(),
  });
  inbox.applies = inbox.applies.slice(0, 30);
  saveFriendInbox(conn, toPlayerId, inbox);
}

export function linkFriendsBidirectional(conn, playerA, playerB) {
  if (!conn || !playerA || !playerB || String(playerA) === String(playerB)) return;
  for (const [owner, peer] of [
    [String(playerA), String(playerB)],
    [String(playerB), String(playerA)],
  ]) {
    if (isBotPlayerId(owner)) continue;
    const inbox = loadFriendInbox(conn, owner);
    if (!inbox.friendIds.includes(peer)) inbox.friendIds.push(peer);
    inbox.applies = inbox.applies.filter((a) => String(a.SendPlayerId) !== peer);
    saveFriendInbox(conn, owner, inbox);
  }
}

// Tìm trong toàn bộ người chơi của máy chủ, theo tên hoặc UID (có hay không có dấu chấm)
export function searchPlayersByText(conn, playerId, text, limit = 15) {
  const q = String(text || "").trim();
  if (!q) return [];
  const norm = q.toLocaleLowerCase("vi").normalize("NFC");
  const isDigitDot = /^[0-9.]+$/.test(q);
  const cleanDigits = isDigitDot ? q.replace(/\./g, "") : "";
  const rows = conn.execute("SELECT player_id, player_name FROM players WHERE is_new_player = 0").fetchall() || [];
  const cards = [];
  for (const r of rows) {
    const pid = String(r.player_id || r.PlayerId || "");
    if (!pid || pid === String(playerId)) continue;
    if (isBotPlayerId(pid) || isQaPlayerId(pid) || isHostedGuestPlayerId(pid)) continue;
    const name = String(r.player_name || r.PlayerName || "");
    const nameNorm = name.toLocaleLowerCase("vi").normalize("NFC");

    let matchRank = -1; // 0: exact, 1: startsWith, 2: containsName, 3: idMatch
    if (nameNorm === norm) {
      matchRank = 0;
    } else if (nameNorm.startsWith(norm)) {
      matchRank = 1;
    } else if (nameNorm.includes(norm)) {
      matchRank = 2;
    } else if (isDigitDot) {
      if (pid === q || pid === cleanDigits || (cleanDigits.length >= 6 && pid.includes(cleanDigits))) {
        matchRank = 3;
      }
    }
    if (matchRank >= 0) {
      cards.push({ pid, rank: matchRank, name: nameNorm });
    }
  }
  cards.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.name.localeCompare(b.name, "vi");
  });
  return cards.slice(0, limit).map((x) => toSocialPlayerCard(conn, x.pid)).filter(Boolean);
}

// Gợi ý bạn: người chơi thật cùng máy chủ, lực chiến gần mình, ưu tiên mới đăng nhập trong 7 ngày
export function recommendPlayers(conn, playerId, excludeIds, limit = 10) {
  const selfRow = conn.execute("SELECT server_id, fap FROM players WHERE player_id = ?", [playerId]).fetchone();
  const sid = selfRow ? (selfRow.server_id ?? selfRow.ServerId ?? 0) : 0;
  const selfFap = selfRow ? Number(selfRow.fap ?? selfRow.Fap ?? 0) : 0;
  const now = nowTs();
  const sevenDaysAgo = now - 7 * 86400;

  const rows = conn.execute(
    "SELECT player_id, last_login_time, fap FROM players WHERE is_new_player = 0 AND server_id = ? AND player_id <> ?",
    [sid, playerId]
  ).fetchall() || [];

  const candidates = [];
  for (const r of rows) {
    const pid = String(r.player_id || r.PlayerId || "");
    if (!pid || excludeIds.has(pid)) continue;
    if (isBotPlayerId(pid) || isQaPlayerId(pid) || isHostedGuestPlayerId(pid)) continue;
    const loginTime = Number(r.last_login_time || r.LastLoginTime || 0);
    const fapVal = Number(r.fap || r.Fap || 0);
    const active = loginTime > sevenDaysAgo ? 1 : 0;
    const diff = Math.abs(fapVal - selfFap);
    candidates.push({ pid, active, diff });
  }

  candidates.sort((a, b) => {
    if (a.active !== b.active) return b.active - a.active;
    return a.diff - b.diff;
  });

  const pool = candidates.slice(0, 60);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const result = [];
  for (const c of pool) {
    if (result.length >= limit) break;
    const card = toSocialPlayerCard(conn, c.pid);
    if (card) result.push(card);
  }
  return result;
}

export function unlinkFriendsBidirectional(conn, playerA, playerB) {
  if (!conn || !playerA || !playerB) return;
  for (const [owner, peer] of [
    [String(playerA), String(playerB)],
    [String(playerB), String(playerA)],
  ]) {
    if (isBotPlayerId(owner)) continue;
    const inbox = loadFriendInbox(conn, owner);
    inbox.friendIds = inbox.friendIds.filter((id) => id !== peer);
    saveFriendInbox(conn, owner, inbox);
  }
}

export function deliverFriendMessage(conn, fromPlayerId, toPlayerId, text) {
  if (!conn || !fromPlayerId || !toPlayerId || isBotPlayerId(toPlayerId)) return;
  const sender = toSocialPlayerCard(conn, fromPlayerId);
  if (!sender) return;
  const inbox = loadFriendInbox(conn, toPlayerId);
  inbox.nextId += 1;
  inbox.messages.unshift({
    Id: inbox.nextId,
    Type: 2,
    SendPlayerId: String(fromPlayerId),
    SendPlayerName: sender.Name,
    SendPlayerLv: sender.Lv,
    SendPlayerFAP: sender.FAP,
    HeadImageId: sender.HeadImageId,
    FashionModelId: sender.FashionModelId,
    Subject: "Tin nhắn hảo hữu",
    Content: String(text || ""),
    SendTime: nowTs(),
  });
  inbox.messages = inbox.messages.slice(0, 50);
  saveFriendInbox(conn, toPlayerId, inbox);
}

export function deliverFriendSta(conn, fromPlayerId, toPlayerId, amount = 5) {
  if (!conn || !fromPlayerId || !toPlayerId || isBotPlayerId(toPlayerId)) return;
  const sender = toSocialPlayerCard(conn, fromPlayerId);
  if (!sender) return;
  const inbox = loadFriendInbox(conn, toPlayerId);
  const existing = inbox.staGifts.find(
    (g) => String(g.PlayerId) === String(fromPlayerId) && safeInt(g.IsGet, 0) === 0
  );
  if (existing) return;
  inbox.nextId += 1;
  inbox.staGifts.unshift({
    Id: inbox.nextId,
    PlayerId: String(fromPlayerId),
    Name: sender.Name,
    Lv: sender.Lv,
    FAP: sender.FAP,
    HeadImageId: sender.HeadImageId,
    FashionModelId: sender.FashionModelId,
    SendTime: nowTs(),
    STA: safeInt(amount, 5),
    IsGet: 0,
  });
  inbox.staGifts = inbox.staGifts.slice(0, 30);
  saveFriendInbox(conn, toPlayerId, inbox);
}

// ---------------------------------------------------------------------------
// Shared Server RedBags, Auctions, Team Rooms
// ---------------------------------------------------------------------------

export function loadSharedRedBags(conn, serverId) {
  const sid = safeInt(serverId, 1);
  return loadSharedState(conn, serverScope(sid), "shared_redbags", () => ({
    RedBagList: [
      {
        Id: `rb-s${sid}-001`,
        SenderId: "25000000-0000-0000-0000-000000000002",
        SenderName: "Sesshomaru",
        TotalDiamond: 100,
        RemainCount: 10,
        ClaimedBy: [],
        Msg: `Chào mừng chiến binh ${getServerMeta(sid).ShortName}!`,
        CreateTime: nowTs() - 60,
      },
    ],
  }));
}

export function saveSharedRedBags(conn, serverId, state) {
  saveSharedState(conn, serverScope(safeInt(serverId, 1)), "shared_redbags", state);
}

export function loadSharedAuction(conn, serverId, defaultFactory = null) {
  const sid = safeInt(serverId, 1);
  const now = nowTs();
  return loadSharedState(
    conn,
    serverScope(sid),
    "shared_auction",
    typeof defaultFactory === "function"
      ? defaultFactory
      : () => ({
          AuctionEndTime: now + 3600,
          RoundId: 1,
          items: [
            {
              Id: `auction-s${sid}-001`,
              AuctionId: 1,
              AuctionGoodsID: 1,
              GoodsModelId: 16050016,
              ResourceTypeSub: 1605,
              Num: 5,
              CurrPrice: 200,
              BuyoutPrice: 800,
              StepPrice: 20,
              BidderId: "",
              BidderName: "",
              PlayerId: "",
              PlayerName: "",
              EndTime: now + 3600,
              AuctionUseResouce: [{ ResourcetypeSub: 1605, ModelId: 16050078, Count: 200 }],
            },
            {
              Id: `auction-s${sid}-002`,
              AuctionId: 2,
              AuctionGoodsID: 6,
              GoodsModelId: 16050002,
              ResourceTypeSub: 1605,
              Num: 2,
              CurrPrice: 300,
              BuyoutPrice: 1200,
              StepPrice: 30,
              BidderId: "",
              BidderName: "",
              PlayerId: "",
              PlayerName: "",
              EndTime: now + 3600,
              AuctionUseResouce: [{ ResourcetypeSub: 1605, ModelId: 16050078, Count: 300 }],
            },
          ],
        }),
  );
}

export function saveSharedAuction(conn, serverId, state) {
  saveSharedState(conn, serverScope(safeInt(serverId, 1)), "shared_auction", state);
}

export function loadSharedTeams(conn, serverId) {
  const sid = safeInt(serverId, 1);
  return loadSharedState(conn, serverScope(sid), "shared_teams", () => ({
    rooms: [],
  }));
}

export function saveSharedTeams(conn, serverId, state) {
  saveSharedState(conn, serverScope(safeInt(serverId, 1)), "shared_teams", state);
}

// ---------------------------------------------------------------------------
// Shared Chat History Persistence
// ---------------------------------------------------------------------------

export function loadChatHistory(conn) {
  const st = loadSharedState(conn, CHAT_SCOPE, "chat_history", () => ({
    world: [],
    guild: {},
    private: {},
  }));
  if (!Array.isArray(st.world)) st.world = [];
  if (!st.guild || typeof st.guild !== "object") st.guild = {};
  if (!st.private || typeof st.private !== "object") st.private = {};
  return st;
}

export function appendChatHistory(conn, msgData) {
  if (!conn || !msgData) return;
  const st = loadChatHistory(conn);
  const ch = safeInt(msgData.ChannelType, 1);
  if (ch === 1) {
    st.world.push(msgData);
    if (st.world.length > 30) st.world = st.world.slice(-30);
  } else if (ch === 2 && msgData.UnionId) {
    const gid = String(msgData.UnionId);
    if (!Array.isArray(st.guild[gid])) st.guild[gid] = [];
    st.guild[gid].push(msgData);
    if (st.guild[gid].length > 30) st.guild[gid] = st.guild[gid].slice(-30);
  } else if (ch === 3) {
    for (const pid of [String(msgData.FromId || ""), String(msgData.ToPlayerId || "")]) {
      if (!pid) continue;
      if (!Array.isArray(st.private[pid])) st.private[pid] = [];
      st.private[pid].push(msgData);
      if (st.private[pid].length > 30) st.private[pid] = st.private[pid].slice(-30);
    }
  }
  saveSharedState(conn, CHAT_SCOPE, "chat_history", st);
}
