import * as mp from "./multiplayer_store.js";
import { noteHistory } from "./player_history.js";

const FEATURE = "refund_ledger";
const MAX_ENTRIES = 200;

export function recordRefundLedger(conn, playerId, entry) {
  try {
    const state = mp.loadSharedState(conn, playerId, FEATURE, () => ({ list: [] }));
    const list = Array.isArray(state.list) ? state.list : [];
    list.unshift({ ts: Math.floor(Date.now() / 1000), ...entry });
    noteHistory(conn, { loai: entry?.kind, op: entry?.op, model: entry?.modelId, truoc: entry?.before });
    return mp.saveSharedState(conn, playerId, FEATURE, { list: list.slice(0, MAX_ENTRIES) });
  } catch (err) {
    console.warn(`[Ledger] Không ghi được sổ hoàn trả cho ${playerId}:`, err);
    // Lỗi nhật ký không chặn tái sinh.
    return false;
  }
}

export function getRefundLedger(conn, playerId, limit = 50) {
  const state = mp.loadSharedState(conn, playerId, FEATURE, () => ({ list: [] }));
  return Array.isArray(state.list) ? state.list.slice(0, limit) : [];
}