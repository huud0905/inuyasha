import zlib from "node:zlib";
import { load_feature_state, save_feature_state } from "./rpc_common.js";
import * as mp from "./multiplayer_store.js";

// Mỗi người giữ dữ liệu của 10 trận gần nhất để xem lại
export const REPLAY_KEEP = 10;

export const fightKey = (mode, lf) => `${mode}:${lf.fightId || lf.ts}`;

// Bản game mới gửi kèm "sr1": dùng chung một dãy ngẫu nhiên, nên web, exe và apk tính trận ra y hệt nhau
export function stabilize(fight, args) {
  if (Array.isArray(args) && args.includes("sr1")) {
    if (fight && Array.isArray(fight.FightObjs)) {
      for (const obj of fight.FightObjs) {
        if (obj) {
          obj.StableRand = 1;
        }
      }
    }
  }
  return fight;
}

// Lưu dữ liệu replay vào feature state
export function saveReplay(conn, playerId, k, fightInfo) {
  const objs = fightInfo?.FightObjs;
  if (!Array.isArray(objs) || objs.length === 0) return false;
  for (const item of objs) {
    if (!item || item.StableRand !== 1) return false;
  }
  const Z = zlib.deflateRawSync(Buffer.from(JSON.stringify(objs))).toString("base64");
  save_feature_state(conn, playerId, `fight_rp_${k % REPLAY_KEEP}`, { K: k, Z });
  return true;
}

// Máy chủ chấm lại và đổi kết quả sau khi trận đã ghi vào lịch sử
export function settleFight(conn, playerId, mode, lf, win) {
  const profile = load_feature_state(conn, playerId, "profile", () => ({}));
  const entry = Array.isArray(profile.Fights) ? profile.Fights.find((f) => f.Id === fightKey(mode, lf)) : null;
  const val = win ? 1 : 0;
  if (!entry || entry.Win === val) return;
  entry.Win = val;
  save_feature_state(conn, playerId, "profile", profile);
}

// Máy chủ giữ 50 trận được gửi lên chat gần nhất, người gửi thoát game vẫn xem được
const SHARE_KEEP = 50;

// Lưu riêng một trận để gửi lên chat, trả về số thứ tự làm mã trận
export function shareReplay(conn, objs, meta) {
  const seq = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "shared_fight_seq", () => ({ N: 0 }));
  seq.N = (Number(seq.N) || 0) + 1;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "shared_fight_seq", seq);
  const Z = zlib.deflateRawSync(Buffer.from(JSON.stringify(objs))).toString("base64");
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, `shared_fight_${seq.N % SHARE_KEEP}`, { ...meta, N: seq.N, Z });
  return seq.N;
}

// Lấy trận theo mã trong tin nhắn chat
export function sharedReplay(conn, n) {
  try {
    const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, `shared_fight_${n % SHARE_KEEP}`, () => ({}));
    if (!st || Number(st.N) !== n || !st.Z) return null;
    const buf = Buffer.from(st.Z, "base64");
    const inflated = zlib.inflateRawSync(buf);
    const parsed = JSON.parse(inflated.toString("utf8"));
    return Array.isArray(parsed) ? { ...st, Objs: parsed } : null;
  } catch {
    return null;
  }
}

// Số liệu từng tướng của 20 trận trong lịch sử (bảng Chi Tiết)
const DETAIL_KEEP = 20;
const num = (v, max) => Math.max(0, Math.min(max, Math.trunc(Number(v) || 0)));

// Chỉ giữ đúng các ô cần thiết, giới hạn số tướng, số hiệp và độ dài chữ
function cleanDetail(d) {
  if (!d || !Array.isArray(d.H)) return null;
  // tướng: [phe, ô, mã tướng, tên, phẩm, đột phá, thời trang, loại, màn, sát thương, hồi phục, gánh chịu]
  const H = d.H.slice(0, 24).filter(Array.isArray).map((h) => [
    num(h[0], 1), num(h[1], 99), num(h[2], 1e9), [...String(h[3] ?? "")].slice(0, 40).join(""), num(h[4], 99), num(h[5], 99),
    num(h[6], 1e9), num(h[7], 3), num(h[8], 99), num(h[9], 9e15), num(h[10], 9e15), num(h[11], 9e15)
  ]);
  if (H.length === 0) return null;
  // hiệp: [hiệp, màn, hiệp trong màn, rồi cứ 4 số: thứ tự tướng, sát thương, hồi phục, gánh chịu]
  const B = (Array.isArray(d.B) ? d.B : []).slice(0, 60).filter(Array.isArray).map((r) => r.slice(0, 3 + 4 * H.length).map((v) => num(v, 9e15)));
  return { R: num(d.R, 999), G: Math.max(1, num(d.G, 99)), H, B };
}

// text: chuỗi JSON từ bản game (gửi dạng chuỗi vì máy chủ từ chối lệnh có quá 5000 ô)
export function saveDetail(conn, playerId, k, text) {
  let clean = null;
  try {
    if (typeof text === "string" && text.length <= 100000) clean = cleanDetail(JSON.parse(text));
  } catch {}
  if (!clean) return false;
  const Z = zlib.deflateRawSync(Buffer.from(JSON.stringify(clean))).toString("base64");
  save_feature_state(conn, playerId, `fight_st_${k % DETAIL_KEEP}`, { K: k, Z });
  return true;
}

export function loadDetail(conn, playerId, k) {
  try {
    const st = load_feature_state(conn, playerId, `fight_st_${k % DETAIL_KEEP}`, () => ({}));
    if (!st || Number(st.K) !== k || !st.Z) return null;
    return JSON.parse(zlib.inflateRawSync(Buffer.from(st.Z, "base64")).toString("utf8"));
  } catch {
    return null;
  }
}

// Tải dữ liệu replay từ feature state
export function loadReplay(conn, playerId, k) {
  try {
    const st = load_feature_state(conn, playerId, `fight_rp_${k % REPLAY_KEEP}`, () => ({}));
    if (!st || Number(st.K) !== k || !st.Z) return null;
    const buf = Buffer.from(st.Z, "base64");
    const inflated = zlib.inflateRawSync(buf);
    const parsed = JSON.parse(inflated.toString("utf8"));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
