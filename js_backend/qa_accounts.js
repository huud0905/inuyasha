// Tài khoản QA ẩn: tài khoản dùng để kiểm thử trên server thật nhưng không xuất hiện trong
// bảng xếp hạng, Đua Top, thống kê, danh sách người chơi hay chat. Chỉ Admin tạo/gỡ được.
//  - Danh sách lưu ở trạng thái dùng chung "qa_accounts": { accounts: [{ accountId, accountKey, playerIds[], note, createdAt }] }
//  - mp.isQaPlayerId() là bộ lọc đồng bộ được các nơi tính hạng/thống kê gọi.
import crypto from "node:crypto";
import * as mp from "./multiplayer_store.js";
import { hashPw, nowTs } from "./runtime_env.js";
import { nextNumericSecret } from "./seq_id.js";
import { grantStackedEntity } from "./entity_stack_helper.js";
import { grant_reward_list } from "./rpc_common.js";
import { upsertPlayerGoods } from "./server_init_helpers.js";
import { EQUIP_MODELS, HERO_MODELS, loadItems } from "./runtime_env.js";

const FEATURE = "qa_accounts";
const REFRESH_MS = 60 * 1000;
let lastRefreshAt = 0;

function loadState(conn) {
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, () => ({ accounts: [] }));
  return { accounts: Array.isArray(st?.accounts) ? st.accounts : [] };
}

function saveState(conn, st) {
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, st);
  applyToFilter(st);
}

function applyToFilter(st) {
  mp.setQaPlayerIds(st.accounts.flatMap((a) => a.playerIds || []));
  lastRefreshAt = Date.now();
}

// Nạp lại bộ lọc từ DB (tối đa mỗi 60 giây). Gọi ở đầu RPC / route admin / route portal.
export function qaRefresh(conn, force = false) {
  try {
    if (!conn) return;
    if (!force && Date.now() - lastRefreshAt < REFRESH_MS) return;
    applyToFilter(loadState(conn));
  } catch {
    // không chặn nghiệp vụ
  }
}

// Các module RPC dùng chung giữa người chơi (công hội, PVP, đội, xếp hạng, đấu giá, bạn bè, sự kiện có bảng điểm...).
// Tài khoản QA KHÔNG được gọi để không bao giờ ghi vào dữ liệu dùng chung (đảm bảo ẩn tuyệt đối).
const QA_BLOCKED_MODULES = new Set([
  "guild", "guildfb", "guildbossinfo", "guildreward", "guildwarfarebet", "guildwarfareinspireinfo", "guildfbshopbuy",
  "globalguildwarfarerank", "globalguildwarfareteam", "globalguildfbfullrank",
  "teambattleinfo", "teambattleholdinfo", "teambattlefightinfo", "teambattleshopinfo", "teamhuntinfo", "teamcopyinfo",
  "gddh", "gddhshop", "goddomainteam", "goddomain", "goddomaintotal", "goddomainchip",
  "fairpvp", "fairpvpformation", "pvp", "pvpinter", "pvpintertop", "pvpintershopinfo", "pvpintertopworshipinfo", "pvpshop",
  "friend", "friendmessage", "enemy", "leaderboard", "globalopencontestrank", "auction",
  "timedscorenew", "bossbattle", "bddinfo", "uncharted", "unchartedshop",
  "redbag", "randomredbag", "successtargetinfo", "shareinvite", "daydayfund", "oldplayernewserver", "oldplayer",
  "customer", "limitthebounty", "xhzw", "ggzj", "zcsf", "crusadeinfo", "monstertowerinfo", "nightmare",
]);
export function isQaBlockedModule(moduleName) {
  return QA_BLOCKED_MODULES.has(String(moduleName || "").toLowerCase());
}

export function listQaAccounts(conn) {
  const st = loadState(conn);
  return st.accounts.map((a) => {
    const players = (a.playerIds || []).map((pid) => {
      const row = conn.execute("SELECT player_id, player_name, server_id, lv, fap FROM players WHERE player_id = ?", [pid]).fetchone();
      return row ? {
        playerId: String(row.player_id ?? row[0]), name: String(row.player_name ?? row[1] ?? ""),
        serverId: Number(row.server_id ?? row[2] ?? 0), lv: Number(row.lv ?? row[3] ?? 0), fap: Number(row.fap ?? row[4] ?? 0),
      } : { playerId: String(pid), name: "", serverId: 0, lv: 0, fap: 0 };
    });
    return { accountId: a.accountId, accountKey: a.accountKey, note: a.note || "", createdAt: a.createdAt || 0, players };
  });
}

// Tạo tài khoản đăng nhập mới (người chơi/nhân vật sẽ được tạo lúc đăng nhập đầu tiên) và gắn cờ QA.
export function createQaAccount(conn, { accountKey, password, note = "" } = {}) {
  const key = String(accountKey || "").trim();
  const pw = String(password || "");
  if (!/^[A-Za-z0-9_.@-]{3,40}$/.test(key)) throw new Error("Tên đăng nhập QA chỉ gồm chữ, số, . _ - @ (3-40 ký tự).");
  if (pw.length < 6) throw new Error("Mật khẩu QA tối thiểu 6 ký tự.");
  const exist = conn.execute("SELECT account_id FROM accounts WHERE account_key = ?", [key]).fetchone();
  if (exist) throw new Error("Tên đăng nhập đã tồn tại. Dùng chức năng đánh dấu tài khoản có sẵn.");
  const accId = nextNumericSecret(10);
  const now = nowTs();
  // Client gửi MD5 của mật khẩu (xem seedTestAccount), nên lưu hash của MD5.
  const md5 = crypto.createHash("md5").update(pw).digest("hex");
  const [salt, pwhash] = hashPw(md5);
  conn.execute(
    `INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
     VALUES (?, ?, ?, ?, '', ?, 'qa_account', ?, ?)`,
    [accId, key, salt, pwhash, nextNumericSecret(20), now, now],
  );
  return markQaAccount(conn, { accountKey: key, note });
}

// Gắn cờ QA cho tài khoản đã có (theo account_key). Các nhân vật hiện có của tài khoản được ẩn ngay.
export function markQaAccount(conn, { accountKey, note = "" } = {}) {
  const key = String(accountKey || "").trim();
  const acc = conn.execute("SELECT account_id, account_key FROM accounts WHERE account_key = ?", [key]).fetchone();
  if (!acc) throw new Error("Không tìm thấy tài khoản này.");
  const accountId = String(acc.account_id ?? acc[0]);
  const pids = conn.execute("SELECT player_id FROM players WHERE account_id = ?", [accountId]).fetchall()
    .map((r) => String(r.player_id ?? r[0]));
  const st = loadState(conn);
  let entry = st.accounts.find((a) => String(a.accountId) === accountId);
  if (!entry) {
    entry = { accountId, accountKey: key, playerIds: [], note: String(note).slice(0, 100), createdAt: nowTs() };
    st.accounts.push(entry);
  }
  entry.playerIds = [...new Set([...(entry.playerIds || []), ...pids])];
  saveState(conn, st);
  return { accountId, accountKey: key, playerIds: entry.playerIds };
}

export function unmarkQaAccount(conn, accountId) {
  const st = loadState(conn);
  const before = st.accounts.length;
  st.accounts = st.accounts.filter((a) => String(a.accountId) !== String(accountId));
  if (st.accounts.length === before) throw new Error("Tài khoản này không phải QA.");
  saveState(conn, st);
  return { ok: true };
}

// Gọi khi đăng nhập: nhân vật mới của tài khoản QA (tạo lúc đăng nhập đầu tiên, hoặc ở server khác) tự được ẩn.
export function qaOnLogin(conn, accountId, playerId) {
  try {
    const st = loadState(conn);
    const entry = st.accounts.find((a) => String(a.accountId) === String(accountId));
    if (!entry) return;
    if (!(entry.playerIds || []).includes(String(playerId))) {
      entry.playerIds = [...(entry.playerIds || []), String(playerId)];
      saveState(conn, st);
    } else if (!mp.isQaPlayerId(playerId)) {
      applyToFilter(st);
    }
  } catch {
    // không chặn đăng nhập
  }
}

// Cấp bộ đồ test cho nhân vật QA (chỉ nhân vật đã được gắn cờ QA).
export function grantQaKit(conn, playerId, { equips = true, heroes = true, currency = true, goods = true, profile = true, equipCount = 5 } = {}) {
  if (!mp.isQaPlayerId(playerId)) throw new Error("Chỉ cấp bộ đồ cho nhân vật thuộc tài khoản QA.");
  const row = conn.execute("SELECT player_id FROM players WHERE player_id = ?", [playerId]).fetchone();
  if (!row) throw new Error("Nhân vật chưa tồn tại: hãy đăng nhập tài khoản QA một lần trước.");
  const out = { equips: 0, heroes: 0, goods: 0 };
  const ctx = { check_level_up: () => ({}), upsert_player_goods: upsertPlayerGoods };
  if (profile) {
    conn.execute(
      "UPDATE players SET lv = MAX(lv, 120), vip = MAX(vip, 20), vit = MAX(vit, 99999), sta = MAX(sta, 99999) WHERE player_id = ?",
      [playerId],
    );
  }
  if (currency) {
    grant_reward_list(conn, playerId, [{ PlayerAttr: [
      { ResourceTypeSub: 1112, Num: 9_000_000_000_000 }, { ResourceTypeSub: 1111, Num: 1_000_000_000 },
      { ResourceTypeSub: 1117, Num: 9_000_000_000_000 },
    ] }], ctx);
  }
  if (goods) {
    const goodsEntries = [];
    for (const k of Object.keys(loadItems("GoodsModel.json") || {})) {
      if (!/^\d+$/.test(k)) continue;
      const id = Number(k);
      if (id <= 0) continue;
      goodsEntries.push({ GoodsModelId: id, ResourceTypeSub: Math.floor(id / 10000), Num: 9999 });
    }
    if (goodsEntries.length > 0) {
      grant_reward_list(conn, playerId, [{ Goods: goodsEntries }], ctx);
      out.goods = goodsEntries.length;
    }
  }
  const opts = { stateCache: new Map(), dirtyStates: new Set(), avatar: {} };
  if (equips) {
    for (const id of Object.keys(EQUIP_MODELS || {})) {
      grantStackedEntity(conn, playerId, "Equip", Number(id), Math.max(1, equipCount), { ...opts, entry: { EquipModelId: Number(id) } });
      out.equips += 1;
    }
  }
  if (heroes) {
    for (const id of Object.keys(HERO_MODELS || {})) {
      grantStackedEntity(conn, playerId, "Hero", Number(id), 1, { ...opts, entry: { HeroModelId: Number(id) } });
      out.heroes += 1;
    }
  }
  return out;
}
