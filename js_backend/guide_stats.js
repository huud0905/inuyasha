// Thống kê GỘP ẨN DANH cho trợ lý Hướng dẫn: mỗi tướng đang ra trận được người chơi mang trang bị gì.
// Không chứa/không trả về ID, tên hay bất kỳ thông tin nhận dạng người chơi nào; tướng ít hơn MIN_SAMPLES người thì bỏ qua.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as mp from "./multiplayer_store.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TTL_MS = 30 * 60_000;
const MIN_SAMPLES = 5;
const SLOTS = [["weapon_id", "Vũ khí"], ["helmet_id", "Mũ"], ["clothes_id", "Áo"], ["necklace_id", "Trang sức"]];

let cache = { at: 0, data: null };

function equipNames() {
  const g = JSON.parse(fs.readFileSync(path.join(ROOT, "src/portal/data/guide.json"), "utf8"));
  const name = new Map(), setOf = new Map();
  for (const s of g.sets || []) for (const p of s.pieces) { name.set(p.id, p.name); setOf.set(p.id, s.name); }
  for (const x of g.singles || []) name.set(x.id, x.name);
  return { name, setOf };
}

const pct = (n, d) => Math.round((n * 100) / d);
const top = (m, k) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, k);

// Đếm thô (chưa quy phần trăm, chưa lọc ngưỡng) trên MỘT máy chủ: { heroId: { n, slots:{nhãn:{equipId:số}}, sets:{tênBộ:số} } }.
export function collectRawCounts(conn) {
  const { setOf } = equipNames();
  const sql = `SELECT s.player_id AS pid, s.hero_model_id AS hid,
      e1.equip_model_id AS weapon_id, e2.equip_model_id AS helmet_id, e3.equip_model_id AS clothes_id, e4.equip_model_id AS necklace_id
    FROM player_slots s
    LEFT JOIN player_equips e1 ON e1.id = s.weapon_id AND e1.player_id = s.player_id
    LEFT JOIN player_equips e2 ON e2.id = s.helmet_id AND e2.player_id = s.player_id
    LEFT JOIN player_equips e3 ON e3.id = s.clothes_id AND e3.player_id = s.player_id
    LEFT JOIN player_equips e4 ON e4.id = s.necklace_id AND e4.player_id = s.player_id
    WHERE s.hero_model_id > 0`;
  const out = {};
  for (const r of conn.execute(sql).fetchall()) {
    const pid = String(r.pid);
    if (mp.isBotPlayerId(pid) || mp.isQaPlayerId(pid) || mp.isHostedGuestPlayerId(pid)) continue;
    const h = (out[r.hid] ||= { n: 0, slots: {}, sets: {} });
    h.n += 1;
    const wornSets = {};
    for (const [col, label] of SLOTS) {
      const eid = r[col];
      if (!eid) continue;
      const m = (h.slots[label] ||= {});
      m[eid] = (m[eid] || 0) + 1;
      const sn = setOf.get(eid);
      if (sn) wornSets[sn] = (wornSets[sn] || 0) + 1;
    }
    for (const [sn, c] of Object.entries(wornSets)) if (c >= 2) h.sets[sn] = (h.sets[sn] || 0) + 1;
  }
  return out;
}

// Cộng dồn nhiều bản đếm thô (từ nhiều máy chủ) thành một.
export function mergeRawCounts(list) {
  const out = {};
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    for (const [hid, h] of Object.entries(raw)) {
      const t = (out[hid] ||= { n: 0, slots: {}, sets: {} });
      t.n += Number(h?.n) || 0;
      for (const [label, m] of Object.entries(h?.slots || {})) {
        const tm = (t.slots[label] ||= {});
        for (const [eid, c] of Object.entries(m || {})) tm[eid] = (tm[eid] || 0) + (Number(c) || 0);
      }
      for (const [sn, c] of Object.entries(h?.sets || {})) t.sets[sn] = (t.sets[sn] || 0) + (Number(c) || 0);
    }
  }
  return out;
}

// Quy phần trăm + áp ngưỡng MIN_SAMPLES (không công bố tướng quá ít người dùng).
export function formatRawCounts(raw) {
  const { name } = equipNames();
  const out = {};
  for (const [hid, h] of Object.entries(raw || {})) {
    if (h.n < MIN_SAMPLES) continue;
    const slots = [];
    for (const [, label] of SLOTS) {
      const m = h.slots[label];
      if (!m) continue;
      const filled = Object.values(m).reduce((a, b) => a + b, 0);
      slots.push(`${label}: ` + Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([eid, c]) => `${name.get(Number(eid)) || "Trang bị #" + eid} ${pct(c, filled)}%`).join(", "));
    }
    const sets = Object.entries(h.sets).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([sn, c]) => `${sn} ${pct(c, h.n)}%`);
    out[hid] = { n: h.n, text: slots.join(" | ") + (sets.length ? ` | Bộ phổ biến (từ 2 món): ${sets.join(", ")}` : "") };
  }
  return out;
}

export const computeHeroGearStats = (conn) => formatRawCounts(collectRawCounts(conn));

async function fetchPeerRaw(peer, adminKey) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(`${String(peer.apiUrl).replace(/\/+$/, "")}/api/admin/guide-stats/raw`, {
      headers: { "X-Admin-Key": adminKey, "X-Guide-Stats-Hop": "1" },
      signal: ctl.signal,
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.ok && j.raw && typeof j.raw === "object" ? j.raw : null;
  } catch {
    return null; // máy chủ kia không trả lời -> bỏ qua, vẫn dùng phần còn lại
  } finally {
    clearTimeout(timer);
  }
}

// Gộp máy chủ này + các máy chủ khác trong cụm (qua API nội bộ có khóa admin, không đụng Turso). Cache 30 phút.
// Trả về { servers, byHero }.
export async function getHeroGearStats(conn, { peers = [], adminKey = "" } = {}) {
  const now = Date.now();
  if (cache.data && now - cache.at < TTL_MS) return cache.data;
  try {
    const parts = [collectRawCounts(conn)];
    if (adminKey && peers.length) {
      const got = await Promise.all(peers.map((p) => fetchPeerRaw(p, adminKey)));
      for (const g of got) if (g) parts.push(g);
    }
    cache = { at: now, data: { servers: parts.length, byHero: formatRawCounts(mergeRawCounts(parts)) } };
  } catch (err) {
    console.warn("[GuideStats] compute failed:", err?.message || err);
    cache = { at: now - TTL_MS + 60_000, data: cache.data || { servers: 0, byHero: {} } };
  }
  return cache.data;
}
