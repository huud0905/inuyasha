// Sổ cái tài nguyên (Giai đoạn 1): ghi lại mọi biến động tiền tệ / vật phẩm đi qua
// spend_currency, spend_goods, spend_wallet, grant_reward_list.
//  - Mỗi RPC gom các biến động theo từng khóa (tiền/vật phẩm) rồi ghi MỘT lần cuối RPC.
//  - Lưu theo ngày VN: feature state `rl_YYYYMMDD` của từng người chơi (đồng bộ Turso sẵn có),
//    giữ 30 ngày, tối đa 600 dòng/ngày. Chỉ ghi thêm, không sửa dòng cũ.
//  - Lỗi sổ cái không bao giờ chặn nghiệp vụ.
import { load_feature_state, save_feature_state } from "./rpc_common.js";
import { captureLedger } from "./player_history.js";

const KEEP_DAYS = 30;
const MAX_PER_DAY = 600;
const HISTORY_ONLY_KEYS = new Set(["vit", "sta"]); // thể lực: chỉ đưa vào lịch sử người chơi, không lưu sổ cái ngày
let txnSeq = 0;

function vnDay(ts) {
  return new Date((ts + 7 * 3600) * 1000).toISOString().slice(0, 10).replace(/-/g, "");
}

// Bắt đầu một RPC: đánh dấu đang gom, đặt nguồn.
export function ledgerBegin(conn, source) {
  if (!conn) return;
  conn.__ledgerActive = true;
  conn.__ledgerSource = String(source || "");
  conn.__ledgerBuf = [];
}

const SNAP_COLS = ["gold", "diamond", "hero_exp", "hero_coin", "pvp_coin", "credit"];

// Chụp số dư đầu RPC để cuối RPC đối chiếu: phần thay đổi nào KHÔNG đi qua hàm chung
// (các UPDATE players trực tiếp) vẫn được ghi vào sổ cái với cờ "trực tiếp".
export function ledgerSnapshot(conn, playerId) {
  try {
    conn.__ledgerSnap = null;
    if (!conn || !playerId) return;
    const row = conn.execute(`SELECT ${SNAP_COLS.join(", ")} FROM players WHERE player_id = ?`, [playerId]).fetchone();
    if (row) conn.__ledgerSnap = { pid: String(playerId), vals: SNAP_COLS.map((c) => Number(row[c] ?? row[SNAP_COLS.indexOf(c)] ?? 0)) };
  } catch {
    conn.__ledgerSnap = null;
  }
}

function reconcileSnapshot(conn, buf) {
  const snap = conn.__ledgerSnap;
  conn.__ledgerSnap = null;
  if (!snap) return;
  try {
    const row = conn.execute(`SELECT ${SNAP_COLS.join(", ")} FROM players WHERE player_id = ?`, [snap.pid]).fetchone();
    if (!row) return;
    SNAP_COLS.forEach((col, i) => {
      const now = Number(row[col] ?? row[i] ?? 0);
      const diff = now - snap.vals[i];
      if (!Number.isFinite(diff) || diff === 0) return;
      let tracked = 0;
      for (const b of buf) if (b.p === snap.pid && b.k === col) tracked += b.d;
      const residual = diff - tracked;
      if (residual !== 0) buf.push({ p: snap.pid, k: col, d: residual, a: now, u: 1 });
    });
  } catch {
    // bỏ qua
  }
}

// Sổ đầu tư của Bảo Vật: nguyên liệu (bảo vật khác) đã bị tiêu hao khi nâng cấp/tiến bậc,
// để Hoàn trả đúng những gì đã bỏ vào. Đặt ngữ cảnh trước RPC, ghi sổ lúc kết thúc RPC.
const INVEST_RPCS = new Set([
  "treasure.treasurelvup", "treasure.treasurelvupmax", "treasure.treasurestepup", "treasure.treasurestepupmax",
]);

export function ledgerInvestBegin(conn, playerId, key, data) {
  try {
    conn.__invest = null;
    if (!INVEST_RPCS.has(key) || !playerId) return;
    const first = Array.isArray(data) ? data[0] : null;
    const id = String((first && typeof first === "object" ? first.Id : first) ?? "");
    if (!id) return;
    const row = conn.execute("SELECT lv, step, exp, treasure_model_id FROM player_treasures WHERE id = ? AND player_id = ?", [id, playerId]).fetchone();
    if (!row) return;
    const pre = { lv: Number(row.lv ?? row[0] ?? 0), step: Number(row.step ?? row[1] ?? 0), exp: Number(row.exp ?? row[2] ?? 0) };
    const model = Number(row.treasure_model_id ?? row[3] ?? 0);
    const isStep = key === "treasure.treasurestepup" || key === "treasure.treasurestepupmax";
    conn.__invest = { pid: String(playerId), id, legacy: pre.lv > 0 || pre.step > 0 || pre.exp > 0, step: pre.step, model, isStep };
  } catch {
    conn.__invest = null;
  }
}

function persistInvest(conn, buf) {
  const inv = conn.__invest;
  conn.__invest = null;
  if (!inv) return;
  try {
    const mats = {};
    for (const b of buf) {
      if (b.p !== inv.pid || !b.k.startsWith("ent:Treasure:") || !b.e) continue;
      if (b.e.i === inv.id) continue;
      const model = b.k.split(":")[2];
      mats[model] = (mats[model] || 0) + Math.max(0, Number(b.e.n) || 0);
    }
    const state = load_feature_state(conn, inv.pid, "invest_Treasure", () => ({}));
    const cur = state[inv.id];
    if (!cur && Object.keys(mats).length === 0 && !inv.legacy) return;
    const rec = cur || { mats: {}, legacy: inv.legacy ? 1 : 0 };
    for (const [m, n] of Object.entries(mats)) rec.mats[m] = (rec.mats[m] || 0) + n;
    // Ghi các bậc tiến bậc trả bằng thẻ cùng mẫu để tránh hoàn trùng đá.
    const sameMat = inv.isStep ? (mats[String(inv.model)] || 0) : 0;
    if (sameMat > 0) {
      const post = conn.execute("SELECT step FROM player_treasures WHERE id = ? AND player_id = ?", [inv.id, inv.pid]).fetchone();
      const curStep = post ? Number(post.step ?? post[0] ?? 0) : inv.step;
      if (!Array.isArray(rec.cardSteps)) rec.cardSteps = [];
      for (let s = inv.step; s < curStep; s++) {
        if (!rec.cardSteps.includes(s)) rec.cardSteps.push(s);
      }
      rec.cardMats = (rec.cardMats || 0) + sameMat;
    }
    state[inv.id] = rec;
    const ids = Object.keys(state);
    if (ids.length > 400) for (const old of ids.slice(0, ids.length - 400)) delete state[old];
    save_feature_state(conn, inv.pid, "invest_Treasure", state);
  } catch {
    // bỏ qua
  }
}

export function getInvestRecord(conn, playerId, kind, id) {
  const state = load_feature_state(conn, playerId, `invest_${kind}`, () => ({}));
  return state[String(id)] || null;
}

export function clearInvestRecord(conn, playerId, kind, id) {
  const state = load_feature_state(conn, playerId, `invest_${kind}`, () => ({}));
  if (state[String(id)]) {
    delete state[String(id)];
    save_feature_state(conn, playerId, `invest_${kind}`, state);
  }
}

export function ledgerSetSource(conn, source) {
  if (!conn) return;
  conn.__ledgerSource = String(source || "");
  conn.__ledgerSourceAt = Date.now();
}

// Ghi nhận một biến động. key: "gold" | "diamond" | "item:<model>" | "Hero:<model>"...
export function ledgerRecord(conn, playerId, key, delta, after, detail) {
  try {
    if (!conn || !playerId || !key || !Number.isFinite(Number(delta)) || Number(delta) === 0) return;
    const buf = conn.__ledgerBuf || (conn.__ledgerBuf = []);
    buf.push({ p: String(playerId), k: String(key), d: Math.trunc(Number(delta)), a: after == null ? null : Number(after), e: detail });
    if (!conn.__ledgerActive) {
      // Ngoài RPC (admin, tick, kết toán): nguồn do route đặt, chỉ hợp lệ trong 30 giây.
      const fresh = conn.__ledgerSource && Date.now() - (conn.__ledgerSourceAt || 0) < 30000;
      ledgerFlush(conn, fresh ? conn.__ledgerSource : "system");
    }
  } catch {
    // bỏ qua
  }
}

// Kết thúc RPC: gộp theo (người chơi, khóa) và ghi sổ.
export function ledgerFlush(conn, source) {
  const buf = conn?.__ledgerBuf || [];
  const srcNow = String(source || conn.__ledgerSource || "system");
  conn.__ledgerBuf = [];
  conn.__ledgerActive = false;
  conn.__ledgerSource = "";
  reconcileSnapshot(conn, buf);
  persistInvest(conn, buf);
  captureLedger(conn, srcNow, buf);
  if (buf.length === 0) return;
  try {
    const src = srcNow;
    const now = Math.floor(Date.now() / 1000);
    const txn = `${now.toString(36)}${(txnSeq++ % 46656).toString(36)}`;
    const byPlayer = new Map();
    for (const b of buf) {
      if (HISTORY_ONLY_KEYS.has(b.k)) continue;
      let m = byPlayer.get(b.p);
      if (!m) byPlayer.set(b.p, (m = new Map()));
      const cur = m.get(b.k);
      if (cur) {
        cur.d += b.d;
        if (b.a != null) cur.a = b.a;
        if (b.u) cur.u = 1;
        if (b.e && cur.e.length < 25) cur.e.push(b.e);
      } else {
        m.set(b.k, { d: b.d, a: b.a, u: b.u ? 1 : 0, e: b.e ? [b.e] : [] });
      }
    }
    const day = vnDay(now);
    for (const [pid, m] of byPlayer) {
      const rows = [];
      for (const [k, v] of m) {
        if (v.d === 0) continue;
        const row = { t: now, s: src, x: txn, k, d: v.d };
        if (v.a != null) row.a = v.a;
        if (v.u) row.u = 1;
        if (v.e.length) row.e = v.e;
        rows.push(row);
      }
      if (rows.length === 0) continue;
      const feature = `rl_${day}`;
      const st = load_feature_state(conn, pid, feature, () => ({ list: [] }));
      const isNew = st.list.length === 0;
      st.list = rows.concat(st.list).slice(0, MAX_PER_DAY);
      save_feature_state(conn, pid, feature, st);
      if (isNew) {
        const cutoff = `rl_${vnDay(now - KEEP_DAYS * 86400)}`;
        conn.execute(
          "DELETE FROM player_feature_state WHERE player_id = ? AND feature LIKE 'rl\\_%' ESCAPE '\\' AND feature < ?",
          [pid, cutoff],
        );
      }
    }
  } catch (err) {
    console.warn("[Ledger] Không ghi được sổ vật phẩm:", err);
    // Lỗi sổ cái không chặn RPC.
  }
}

// Đọc sổ cái: trả về các dòng mới nhất trước, mỗi dòng kèm số dư trước (nếu biết).
export function getResourceLedger(conn, playerId, days = 7, limit = 300) {
  const out = [];
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < Math.min(KEEP_DAYS, Math.max(1, days)) && out.length < limit; i += 1) {
    const feature = `rl_${vnDay(now - i * 86400)}`;
    const st = load_feature_state(conn, playerId, feature, () => ({ list: [] }));
    for (const r of st.list || []) {
      out.push({ ts: r.t, source: r.s, txn: r.x, key: r.k, delta: r.d, direct: r.u === 1, details: r.e || null, after: r.a ?? null, before: r.a != null ? r.a - r.d : null });
      if (out.length >= limit) break;
    }
  }
  return out;
}
