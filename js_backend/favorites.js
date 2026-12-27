import * as mp from "./multiplayer_store.js";
import { ok, err, load_feature_state, save_feature_state } from "./rpc_common.js";
import { loadItems } from "./runtime_env.js";

// Mục Yêu Thích: mỗi máy chủ lưu lượt thích của người chơi mình, số hiện ra là tổng mọi máy chủ
export const MAX_FAVORITES = 30;
const SCOPE = "__favorites__";
const FEATURE = "favorites";
const COUNTS = "favorite_counts";
const PEERS = "favorite_peers";

const ITEM_FILES = [
  "HeroModel.json",
  "EquipModel.json",
  "TreasureModel.json",
  "PetModel.json",
  "ZhenjueModel.json",
  "FashionModel.json",
  "GemModel.json",
  "WarfarespiritModel.json",
  "GoodsModel.json"
];

let itemsCache = null;

function items() {
  if (itemsCache) return itemsCache;
  const map = new Map();
  for (const filename of ITEM_FILES) {
    try {
      const data = loadItems(filename);
      if (!data || typeof data !== "object") continue;
      for (const [rawId, row] of Object.entries(data)) {
        const id = Number(rawId);
        if (!Number.isSafeInteger(id) || id <= 0 || !row) continue;
        const name = row.name;
        if (name === undefined || name === null) continue;
        const quality = Number(row.quality ?? row.colorLV) || 0;
        map.set(id, { id, name: String(name), quality });
      }
    } catch (e) {
      // Bỏ qua file lỗi/không tồn tại
    }
  }
  if (map.size > 0) {
    itemsCache = map;
  }
  return map;
}

export function targetOf(value) {
  const n = Math.trunc(Number(value) || 0);
  if (!Number.isSafeInteger(n) || n <= 0) return 0;
  const itms = items();
  if (!itms.has(n)) return 0;
  const prefix = Math.floor(n / 10000);
  if (prefix >= 1501 && prefix <= 1508) {
    try {
      const data = loadItems("GoodsModel.json");
      const row = data?.[n] || data?.[String(n)];
      if (row && row.outputModelID !== undefined) {
        const outId = Number(row.outputModelID);
        if (itms.has(outId)) return outId;
      }
    } catch (e) {
      // Bỏ qua lỗi đọc goods
    }
  }
  return n;
}

export function favoritesOf(conn, playerId) {
  return mine(conn, playerId);
}

function mine(conn, playerId) {
  const state = load_feature_state(conn, playerId, FEATURE, () => ({ L: [] }));
  if (!state || !Array.isArray(state.L)) return [];
  const itms = items();
  const valid = [];
  const seen = new Set();
  for (const rawId of state.L) {
    const id = targetOf(rawId);
    if (id > 0 && itms.has(id) && !seen.has(id)) {
      seen.add(id);
      valid.push(id);
      if (valid.length >= MAX_FAVORITES) break;
    }
  }
  return valid;
}

function bump(conn, id, delta) {
  const nId = Number(id);
  if (!Number.isSafeInteger(nId) || nId <= 0) return;
  const state = mp.loadSharedState(conn, SCOPE, COUNTS, () => ({ V: 0, C: {} }));
  if (!state.C) state.C = {};
  const current = Number(state.C[nId]) || 0;
  const next = Math.max(0, current + delta);
  if (next === 0) {
    delete state.C[nId];
  } else {
    state.C[nId] = next;
  }
  state.V = Math.max(Date.now(), (Number(state.V) || 0) + 1);
  mp.saveSharedState(conn, SCOPE, COUNTS, state);
}

let peers = null;
let peersDirty = false;
let peersSavedAt = 0;

function loadPeers(conn) {
  if (peers !== null) return peers;
  peers = new Map();
  const saved = mp.loadSharedState(conn, SCOPE, PEERS, () => ({}));
  if (saved && typeof saved === "object") {
    for (const [sId, pData] of Object.entries(saved)) {
      if (pData && typeof pData === "object") {
        const v = Number(pData.V) || 0;
        const c = cleanCounts(pData.C || {});
        peers.set(String(sId), { V: v, C: c });
      }
    }
  }
  return peers;
}

function cleanCounts(C) {
  const res = {};
  if (!C || typeof C !== "object") return res;
  const itms = items();
  for (const [rawId, rawCnt] of Object.entries(C)) {
    const id = Number(rawId);
    const cnt = Number(rawCnt);
    if (Number.isSafeInteger(id) && itms.has(id) && Number.isSafeInteger(cnt) && cnt >= 1 && cnt <= 10000000) {
      res[id] = cnt;
    }
  }
  return res;
}

export function countOf(conn, id) {
  const nId = Number(id);
  if (!Number.isSafeInteger(nId) || nId <= 0) return 0;
  const countsState = mp.loadSharedState(conn, SCOPE, COUNTS, () => ({ V: 0, C: {} }));
  let total = Number(countsState?.C?.[nId]) || 0;
  const pMap = loadPeers(conn);
  for (const peer of pMap.values()) {
    total += Number(peer.C?.[nId]) || 0;
  }
  return total;
}

export function allCounts(conn) {
  const countsState = mp.loadSharedState(conn, SCOPE, COUNTS, () => ({ V: 0, C: {} }));
  const res = {};
  const itms = items();
  
  const addCounts = (source) => {
    if (!source) return;
    for (const [rawId, rawCnt] of Object.entries(source)) {
      const id = Number(rawId);
      const cnt = Number(rawCnt) || 0;
      if (Number.isSafeInteger(id) && itms.has(id) && cnt > 0) {
        res[id] = (res[id] || 0) + cnt;
      }
    }
  };

  addCounts(countsState?.C);
  const pMap = loadPeers(conn);
  for (const peer of pMap.values()) {
    addCounts(peer.C);
  }
  return res;
}

export function peerVersion(conn, serverId) {
  const pMap = loadPeers(conn);
  const peer = pMap.get(String(serverId));
  return peer ? peer.V : 0;
}

export function exportCounts(conn, serverId, knownVersion) {
  const countsState = mp.loadSharedState(conn, SCOPE, COUNTS, () => ({ V: 0, C: {} }));
  const v = Number(countsState.V) || 0;
  const kVer = Number(knownVersion) || 0;
  const sId = String(serverId);
  if (kVer > 0 && kVer === v) {
    return { ok: true, serverId: sId, v, same: true };
  }
  return { ok: true, serverId: sId, v, counts: cleanCounts(countsState.C || {}) };
}

export function setPeer(conn, serverId, payload) {
  if (!payload || payload.ok !== true || Number(payload.serverId) !== Number(serverId) || Number(serverId) <= 0 || payload.same === true) {
    return false;
  }
  const pMap = loadPeers(conn);
  const v = Number(payload.v) || 0;
  const c = cleanCounts(payload.counts || {});
  pMap.set(String(serverId), { V: v, C: c });
  peersDirty = true;
  return true;
}

export function savePeers(conn, serverIds) {
  const pMap = loadPeers(conn);
  if (Array.isArray(serverIds) && serverIds.length > 0) {
    const validIds = new Set(serverIds.map(String));
    for (const sId of pMap.keys()) {
      if (!validIds.has(sId)) {
        pMap.delete(sId);
        peersDirty = true;
      }
    }
  }
  if (peersDirty && Date.now() - peersSavedAt >= 60000) {
    const payload = {};
    for (const [sId, pData] of pMap.entries()) {
      payload[sId] = { V: pData.V, C: pData.C };
    }
    mp.saveSharedState(conn, SCOPE, PEERS, payload);
    peersDirty = false;
    peersSavedAt = Date.now();
  }
}

export function dropPlayerFavorites(conn, playerId) {
  try {
    const list = mine(conn, playerId);
    for (const id of list) {
      bump(conn, id, -1);
    }
    if (list.length) save_feature_state(conn, playerId, FEATURE, { L: [] });
  } catch (e) {
    console.warn("dropPlayerFavorites error:", e);
  }
}

export function recountFavorites(conn) {
  const rows = conn.execute(
    "SELECT data_json FROM player_feature_state WHERE feature = ?",
    [FEATURE]
  ).fetchall();

  const newC = {};
  const itms = items();

  for (const row of rows) {
    const jsonStr = row.data_json ?? row[0];
    try {
      const parsed = JSON.parse(jsonStr);
      if (parsed && Array.isArray(parsed.L)) {
        const seen = new Set();
        let count = 0;
        for (const rawId of parsed.L) {
          const id = targetOf(rawId);
          if (id > 0 && itms.has(id) && !seen.has(id)) {
            seen.add(id);
            newC[id] = (newC[id] || 0) + 1;
            count++;
            if (count >= MAX_FAVORITES) break;
          }
        }
      }
    } catch (e) {
      // Bỏ qua JSON lỗi
    }
  }

  const countsState = mp.loadSharedState(conn, SCOPE, COUNTS, () => ({ V: 0, C: {} }));
  const oldClean = cleanCounts(countsState.C || {});
  const newClean = cleanCounts(newC);

  const oldKeySorted = JSON.stringify(oldClean, Object.keys(oldClean).sort());
  const newKeySorted = JSON.stringify(newClean, Object.keys(newClean).sort());

  if (oldKeySorted !== newKeySorted) {
    countsState.C = newClean;
    countsState.V = Math.max(Date.now(), (Number(countsState.V) || 0) + 1);
    mp.saveSharedState(conn, SCOPE, COUNTS, countsState);
    return true;
  }
  return false;
}

export function favoriteTop(conn, selfId, limit = 100) {
  const totals = allCounts(conn);
  const itms = items();
  const pMap = loadPeers(conn);

  const countsState = mp.loadSharedState(conn, SCOPE, COUNTS, () => ({ V: 0, C: {} }));
  const list = [];
  for (const [rawId, total] of Object.entries(totals)) {
    const id = Number(rawId);
    if (total <= 0 || !itms.has(id)) continue;
    const itemInfo = itms.get(id);
    const type = Math.floor(id / 10000);
    const by = {};
    const ownCnt = Number(countsState?.C?.[id]) || 0;
    if (ownCnt > 0 && selfId !== undefined && selfId !== null) {
      by[String(selfId)] = ownCnt;
    }

    for (const [sId, pData] of pMap.entries()) {
      const pCnt = Number(pData.C?.[id]) || 0;
      if (pCnt > 0) {
        by[sId] = pCnt;
      }
    }

    list.push({
      id,
      name: itemInfo.name,
      quality: itemInfo.quality,
      type,
      total,
      by
    });
  }

  list.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.id - b.id;
  });

  return list.slice(0, limit);
}

export function handle_favorite_rpc(conn, player_id, key, args) {
  if (typeof key !== "string" || !key.startsWith("favorite.")) return null;
  if (!player_id) return err("Chưa đăng nhập");

  if (key === "favorite.getinfo") {
    const list = mine(conn, player_id);
    const countsMap = allCounts(conn);
    const countsArr = [];
    
    const entries = [];
    for (const [rawId, total] of Object.entries(countsMap)) {
      const id = Number(rawId);
      if (total > 0) {
        entries.push({ id, total });
      }
    }
    entries.sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.id - b.id;
    });
    for (const entry of entries) {
      countsArr.push(entry.id, entry.total);
    }

    return ok({ List: list, Counts: countsArr, Max: MAX_FAVORITES });
  }

  if (key === "favorite.toggle") {
    const id = targetOf(args?.[0]);
    if (id <= 0) return err("Món này không thêm vào Yêu Thích được");
    const on = Number(args?.[1]) === 1;

    let list = mine(conn, player_id);
    const had = list.includes(id);
    if (on && !had && list.length >= MAX_FAVORITES) {
      return err(`Yêu Thích chỉ giữ được ${MAX_FAVORITES} món, hãy bỏ bớt món cũ`);
    }
    if (on !== had) {
      list = on ? [id, ...list] : list.filter((x) => x !== id);
      save_feature_state(conn, player_id, FEATURE, { L: list });
      bump(conn, id, on ? 1 : -1);
    }
    return ok({ Id: id, On: on ? 1 : 0, Count: countOf(conn, id), List: list });
  }

  return null;
}
