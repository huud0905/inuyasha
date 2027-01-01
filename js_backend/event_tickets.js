// Quản lý Búa Vàng, Vé Vòng Quay Bảo Khố và Xúc Xắc Đại Phú Ông: chỉ tặng khi nạp trong đợt đang mở, sang đợt mới về 0
import * as mp from "./multiplayer_store.js";
import { getAdminEvents, parseDateTimeToSec } from "./admin_engine.js";

export const EGG_HAMMER_ID = 16050061;
export const WHEEL_TICKET_ID = 16050027;
export const DICE_ID = 16050103;
export const VND_PER_TICKET = 10000;

const KINDS = [
  { id: 16050061, subs: [4426, 6306, 6406], feature: "egg_hammer", tag: "hammer", runFeature: "smashing_eggs" },
  { id: 16050027, subs: [4412, 6304, 6404], feature: "wheel_ticket", tag: "ticket", runFeature: "timed_luck_draw" },
  // runFeature giữ ô đang đứng, số vòng và rương đã nhận: sang đợt mới tính lại từ đầu
  { id: 16050103, subs: [10101], feature: "dice_ticket", tag: "dice", runFeature: "v600_millionaire" }
];

export function ticketRows(conn, pid, goodsId) {
  const rows = conn.execute(
    "SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0",
    [pid, goodsId]
  ).fetchall();
  return rows.map(r => ({
    Id: String(r.id),
    GoodsModelId: Number(r.goods_model_id),
    Num: Number(r.num)
  }));
}

function activeEvent(conn, pid, now, subs) {
  const sid = mp.getPlayerServerId(conn, pid);
  const events = getAdminEvents(conn);
  if (!Array.isArray(events)) return null;
  for (const ev of events) {
    if (!ev || !ev.enabled) continue;
    const sub = Number(ev.moduleSub);
    if (!subs.includes(sub)) continue;
    const evSid = Number(ev.serverId || 0);
    if (evSid > 0 && evSid !== Number(sid)) continue;
    const start = parseDateTimeToSec(ev.startDate);
    const end = parseDateTimeToSec(ev.endDate);
    if (end <= 0 || now < start || now > end) continue;
    return { id: String(ev.id || ""), start, end };
  }
  return null;
}

function syncKind(conn, pid, now, kind) {
  const ev = activeEvent(conn, pid, now, kind.subs);
  if (!ev) {
    return false;
  }

  const st = mp.loadSharedState(conn, pid, kind.feature, () => ({}));
  const stId = String(st.Id || "");
  const stStart = Number(st.Start || 0);
  const stEnd = Number(st.End || 0);

  // Cùng đợt: cùng giờ mở, hoặc cùng mã sự kiện mà chỉ sửa giờ khi đợt chưa hết
  const sameEvent = stId !== "" && (stStart === ev.start || (stId === ev.id && ev.start < stEnd));
  if (sameEvent) {
    let changed = false;
    if (st.Id !== ev.id) {
      st.Id = ev.id;
      changed = true;
    }
    if (stStart !== ev.start) {
      st.Start = ev.start;
      changed = true;
    }
    if (stEnd !== ev.end) {
      st.End = ev.end;
      changed = true;
    }
    if (changed) {
      mp.saveSharedState(conn, pid, kind.feature, st);
    }
    return true;
  }

  // Đợt mới: bỏ vật phẩm thừa của đợt trước
  conn.execute(
    "DELETE FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
    [pid, kind.id]
  );
  // Xoá điểm và nhật ký của đợt trước
  conn.execute(
    "DELETE FROM player_feature_state WHERE player_id = ? AND feature = ?",
    [pid, kind.runFeature]
  );
  const newSt = { Id: ev.id, Start: ev.start, End: ev.end, Vnd: 0, Given: 0, Orders: {} };
  mp.saveSharedState(conn, pid, kind.feature, newSt);
  return true;
}

export function syncEventTickets(conn, pid, now) {
  for (const kind of KINDS) {
    syncKind(conn, pid, now, kind);
  }
}

function grantKind(conn, pid, orderId, vnd, now, kind) {
  if (!syncKind(conn, pid, now, kind)) {
    return 0;
  }
  const numericVnd = Math.max(0, Math.trunc(Number(vnd) || 0));
  if (numericVnd <= 0) {
    return 0;
  }
  const st = mp.loadSharedState(conn, pid, kind.feature, () => ({ Orders: {} }));
  if (!st.Orders) {
    st.Orders = {};
  }
  if (st.Orders[orderId] !== undefined) {
    return 0;
  }

  st.Vnd = Number(st.Vnd || 0) + numericVnd;
  st.Orders[orderId] = numericVnd;

  const total = Math.floor(st.Vnd / VND_PER_TICKET);
  const given = Number(st.Given || 0);
  const add = Math.max(0, total - given);
  st.Given = Math.max(given, total);
  mp.saveSharedState(conn, pid, kind.feature, st);

  if (add > 0) {
    const existingProp = conn.execute(
      "SELECT id, num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ? LIMIT 1",
      [pid, kind.id]
    ).fetchone();

    if (existingProp) {
      const newNum = Math.min(Number.MAX_SAFE_INTEGER, Number(existingProp.num || 0) + add);
      conn.execute(
        "UPDATE player_goods SET num = ? WHERE player_id = ? AND id = ?",
        [newNum, pid, existingProp.id]
      );
    } else {
      const propId = `${kind.tag}_${now}_${Math.floor(Math.random() * 1e6)}`;
      conn.execute(
        "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, 'props', ?, ?)",
        [pid, propId, kind.id, add]
      );
    }
  }

  return add;
}

export function grantEventTickets(conn, pid, orderId, vnd, now) {
  let totalGranted = 0;
  for (const kind of KINDS) {
    totalGranted += grantKind(conn, pid, orderId, vnd, now, kind);
  }
  return totalGranted;
}

function revokeKind(conn, pid, orderId, kind) {
  const st = mp.loadSharedState(conn, pid, kind.feature, () => ({}));
  if (!st.Orders || st.Orders[orderId] === undefined) {
    return 0;
  }
  const vndToRemove = Number(st.Orders[orderId]) || 0;
  delete st.Orders[orderId];
  st.Vnd = Math.max(0, Number(st.Vnd || 0) - vndToRemove);

  const total = Math.floor(st.Vnd / VND_PER_TICKET);
  const given = Number(st.Given || 0);
  const rm = Math.max(0, given - total);
  st.Given = total;
  mp.saveSharedState(conn, pid, kind.feature, st);

  let taken = 0;
  if (rm > 0) {
    const exProp = conn.execute(
      "SELECT id, num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ? LIMIT 1",
      [pid, kind.id]
    ).fetchone();
    if (exProp) {
      const currentNum = Number(exProp.num || 0);
      const newNum = currentNum - rm;
      taken = Math.min(currentNum, rm);
      if (newNum <= 0) {
        conn.execute(
          "DELETE FROM player_goods WHERE player_id = ? AND id = ?",
          [pid, exProp.id]
        );
      } else {
        conn.execute(
          "UPDATE player_goods SET num = ? WHERE player_id = ? AND id = ?",
          [newNum, pid, exProp.id]
        );
      }
    }
  }

  return taken;
}

export function revokeEventTickets(conn, pid, orderId) {
  let totalRevoked = 0;
  for (const kind of KINDS) {
    totalRevoked += revokeKind(conn, pid, orderId, kind);
  }
  return totalRevoked;
}

export function phasePaidVnd(conn, pid, goodsId) {
  const kind = KINDS.find(k => k.id === Number(goodsId));
  if (!kind) return 0;
  const st = mp.loadSharedState(conn, pid, kind.feature, () => ({}));
  return Number(st.Vnd || 0);
}
