/** Persistent bot accounts and treasure-loot helpers for InuYasha Web. */

import { hashPw, loadCfg, loadItems, nowTs, parseLuaItemsTable, uuid4 } from "./runtime_env.js";
import { nextSeqId, isCleanNumericId } from "./seq_id.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";

const _HERO_CONFIG = "HeroModel.json";
const _DEBRIS_CONFIG = "TreasureDebrisModel.json";

export const BOT_NAMES = Object.freeze([
  "Sát Sinh Hoàn",
  "Khuyển Dạ Xoa",
  "Cát Cánh",
  "A Ly",
  "Di Lặc",
  "San Hô",
  "Cương Nha",
  "Nại Lạc",
  "Thất Bảo",
  "Thần Nhạc",
  "Mạn Cốt",
  "Hổ Phách",
]);

export const BOT_HEAD_IDS = Object.freeze([
  12012005,
  12011004,
  12011003,
  12011005,
  12011006,
  12011007,
  12011008,
  12013005,
  12011009,
  12012020,
  12013003,
  12011014,
]);

export const BOT_LEVELS = Object.freeze([62, 58, 54, 50, 46, 42, 38, 34, 30, 26, 22, 18]);
export const BOT_VIPS = Object.freeze([7, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1]);

// Hero model IDs from the game's HeroModel configuration.
export const _BOT_TEAMS = Object.freeze([
  Object.freeze([12011001, 12011004, 12011005, 12011006, 12011007, 12011008]),
  Object.freeze([12011002, 12011003, 12011005, 12011009, 12011010]),
  Object.freeze([12011003, 12011004, 12011006, 12011008]),
  Object.freeze([12011001, 12011005, 12011007, 12011009, 12011014]),
  Object.freeze([12011002, 12011004, 12011006, 12011008]),
  Object.freeze([12011001, 12011003, 12011005, 12011007, 12011009]),
  Object.freeze([12011002, 12011004, 12011008, 12011014]),
  Object.freeze([12011001, 12011005, 12011006, 12011009]),
  Object.freeze([12011003, 12011004, 12011007, 12011008, 12011014]),
  Object.freeze([12011001, 12011002, 12011005, 12011009]),
  Object.freeze([12011003, 12011006, 12011008, 12011014]),
  Object.freeze([12011001, 12011004, 12011007, 12011009]),
]);

export const BOT_ROSTER = Object.freeze(
  Array.from({ length: 12 }, (_, idx) => {
    const i = idx + 1;
    const botNum = String(90_000_000 + i);
    return Object.freeze({
      index: i,
      account_id: botNum,
      account_key: `bot${String(i).padStart(2, "0")}@npc.inuyasha.vn`,
      player_id: botNum,
      player_name: BOT_NAMES[i - 1],
      lv: BOT_LEVELS[i - 1],
      vip: BOT_VIPS[i - 1],
      head_image_id: BOT_HEAD_IDS[i - 1],
      team: _BOT_TEAMS[i - 1],
      fap: BOT_LEVELS[i - 1] * (2600 + (i % 4) * 350),
    });
  }),
);

const _CONFIG_CACHE = new Map();

const _NAMESPACE_DNS_BYTES = new Uint8Array([
  0x6b, 0xa7, 0xb8, 0x10, 0x9d, 0xad, 0x11, 0xd1,
  0x80, 0xb4, 0x00, 0xc0, 0x4f, 0xd4, 0x30, 0xc8,
]);

const _TEXT_ENCODER = new TextEncoder();

function _isPlainObject(val) {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

function _toIntOrNull(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") {
    return Number.isFinite(val) ? Math.trunc(val) : null;
  }
  if (typeof val === "boolean") {
    return val ? 1 : 0;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^[+-]?\d+$/.test(trimmed)) {
      const parsed = Number.parseInt(trimmed, 10);
      return Number.isSafeInteger(parsed) ? parsed : Math.trunc(Number(trimmed));
    }
  }
  return null;
}

function _sha1Bytes(inputBytes) {
  const msgLen = inputBytes.length;
  const totalLen = Math.ceil((msgLen + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(inputBytes, 0);
  padded[msgLen] = 0x80;

  const bitLenHi = Math.floor((msgLen * 8) / 0x100000000);
  const bitLenLo = (msgLen * 8) >>> 0;
  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, bitLenHi, false);
  view.setUint32(totalLen - 4, bitLenLo, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);
  const rotl = (n, s) => ((n << s) | (n >>> (32 - s))) >>> 0;

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i += 1) {
      w[i] = rotl(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i += 1) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = (rotl(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}

export function _load_config(pathOrName, fallback) {
  const key = String(pathOrName).split(/[\\/]/).pop();
  if (_CONFIG_CACHE.has(key)) {
    return _CONFIG_CACHE.get(key);
  }
  try {
    const loader = apk_config_engine?._load_items;
    if (typeof loader === "function") {
      const loaded = loader(key);
      if (loaded !== null && loaded !== undefined) {
        _CONFIG_CACHE.set(key, loaded);
        return loaded;
      }
    }
  } catch (_) {
    // Fallback to runtime_env.loadItems
  }

  let loaded = fallback;
  try {
    const raw = loadItems(key);
    if (raw !== null && raw !== undefined) {
      loaded = _isPlainObject(raw) && "items" in raw ? raw.items : raw;
    }
  } catch (_) {
    loaded = fallback;
  }
  _CONFIG_CACHE.set(key, loaded);
  return loaded;
}

export function _as_rows(value) {
  if (_isPlainObject(value)) {
    const vals = Object.values(value);
    if (vals.every((v) => _isPlainObject(v))) {
      return vals;
    }
    return [];
  }
  if (Array.isArray(value)) {
    return value.filter((row) => _isPlainObject(row));
  }
  return [];
}

export function _hero_rows() {
  return _as_rows(_load_config(_HERO_CONFIG, []));
}

export function _hero_id(row) {
  for (const key of ["ID", "Id", "id", "HeroModelID", "HeroModelId"]) {
    if (row && key in row) {
      const parsed = _toIntOrNull(row[key]);
      if (parsed !== null) {
        return parsed;
      }
    }
  }
  return 0;
}

export function _hero_models() {
  const result = {};
  for (const row of _hero_rows()) {
    const hid = _hero_id(row);
    if (hid > 0) {
      result[hid] = row;
    }
  }
  return result;
}

export function _model_value(model, ...args) {
  let defaultVal = 0;
  let keys = args;
  if (keys.length > 0 && _isPlainObject(keys[keys.length - 1])) {
    const opts = keys[keys.length - 1];
    keys = keys.slice(0, -1);
    if ("default" in opts && opts.default !== undefined) {
      defaultVal = opts.default;
    }
  }
  for (const key of keys) {
    if (model && key in model) {
      const parsed = _toIntOrNull(model[key]);
      if (parsed !== null) {
        return parsed;
      }
    } else {
      const parsedDefault = _toIntOrNull(defaultVal);
      if (parsedDefault !== null) {
        return parsedDefault;
      }
    }
  }
  return _toIntOrNull(defaultVal) ?? 0;
}

export function _valid_bot_teams(models) {
  const validIds = new Set(Object.keys(models).map((k) => Number(k)));
  const fallbackIds = Array.from(validIds).sort((a, b) => a - b);
  const result = [];
  for (const team of _BOT_TEAMS) {
    let filtered = team.filter((hid) => validIds.has(hid));
    if (filtered.length < 4) {
      const maxLen = Math.min(6, Math.max(4, fallbackIds.length));
      filtered = filtered.concat(fallbackIds).slice(0, maxLen);
    }
    result.push(filtered.slice(0, 6));
  }
  return result;
}

export function _now() {
  return Math.floor(nowTs());
}

export function _table_columns(conn, table) {
  try {
    const rows = conn.execute(`PRAGMA table_info("${table}")`).fetchall();
    return new Set(rows.map((row) => String(row.name !== undefined ? row.name : row[1])));
  } catch (_) {
    return new Set();
  }
}

export function _insert_ignore(conn, table, values) {
  const columns = _table_columns(conn, table);
  if (columns.size === 0) {
    return;
  }
  const data = {};
  for (const [key, value] of Object.entries(values)) {
    if (columns.has(key)) {
      data[key] = value;
    }
  }
  const keys = Object.keys(data);
  if (keys.length === 0) {
    return;
  }
  const colSql = keys.map((name) => `"${name}"`).join(", ");
  const placeholders = keys.map(() => "?").join(", ");
  conn.execute(
    `INSERT OR IGNORE INTO "${table}" (${colSql}) VALUES (${placeholders})`,
    keys.map((k) => data[k]),
  );
}

export function _make_password(index) {
  // Bots never log in interactively; avoid 12 * 100,000 synchronous PBKDF2 iterations on cold start.
  const [saltHex, pwHash] = hashPw(`bot-account-${index}`, null, 1000);
  return [saltHex, `v2:${pwHash}`];
}

export function _debris_model_ids() {
  const rows = _as_rows(_load_config(_DEBRIS_CONFIG, {}));
  const ids = new Set();
  for (const row of rows) {
    for (const key of ["ID", "Id", "id"]) {
      if (key in row) {
        const parsed = _toIntOrNull(row[key]);
        if (parsed !== null) {
          ids.add(parsed);
          break;
        }
      }
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

export function ensure_bot_players(conn) {
  const rosterKeys = BOT_ROSTER.map((entry) => entry.account_key);
  if (rosterKeys.length === 0) {
    return;
  }

  const placeholders = rosterKeys.map(() => "?").join(",");
  let count = 0;
  let playerCount = 0;
  let heroPlayers = 0;
  let slotPlayers = 0;
  const botPids = BOT_ROSTER.map((entry) => entry.player_id);
  try {
    const row = conn
      .execute(`SELECT COUNT(*) FROM accounts WHERE account_key IN (${placeholders})`, rosterKeys)
      .fetchone();
    count = Number(row ? (row[0] !== undefined ? row[0] : Object.values(row)[0]) : 0);
    const pRow = conn
      .execute(`SELECT COUNT(*) FROM players WHERE player_id IN (${placeholders})`, botPids)
      .fetchone();
    playerCount = Number(pRow ? (pRow[0] !== undefined ? pRow[0] : Object.values(pRow)[0]) : 0);
    const hRow = conn
      .execute(`SELECT COUNT(DISTINCT player_id) FROM player_heroes WHERE player_id IN (${placeholders})`, botPids)
      .fetchone();
    heroPlayers = Number(hRow ? (hRow[0] !== undefined ? hRow[0] : Object.values(hRow)[0]) : 0);
    const sRow = conn
      .execute(`SELECT COUNT(DISTINCT player_id) FROM player_slots WHERE player_id IN (${placeholders})`, botPids)
      .fetchone();
    slotPlayers = Number(sRow ? (sRow[0] !== undefined ? sRow[0] : Object.values(sRow)[0]) : 0);
  } catch (_) {
    return;
  }
  if (
    count === rosterKeys.length &&
    playerCount === botPids.length &&
    heroPlayers === botPids.length &&
    slotPlayers === botPids.length
  ) {
    return;
  }

  const models = _hero_models();
  const teams = _valid_bot_teams(models);
  const debrisIds = _debris_model_ids();
  const now = _now();

  for (let i = 0; i < BOT_ROSTER.length; i += 1) {
    const entry = BOT_ROSTER[i];
    const team = teams[i] || [];
    const index = entry.index;
    const [salt, passwordHash] = _make_password(index);

    _insert_ignore(conn, "accounts", {
      account_id: entry.account_id,
      account_key: entry.account_key,
      pw_salt: salt,
      pw_hash: passwordHash,
      phone: "",
      handoff_token: "",
      udid: `bot-device-${String(index).padStart(4, "0")}`,
      created_at: now,
      last_login_at: now,
    });

    _insert_ignore(conn, "players", {
      player_id: entry.player_id,
      account_id: entry.account_id,
      server_id: 1,
      player_name: entry.player_name,
      gender: 1,
      is_new_player: 0,
      lv: entry.lv,
      exp: 0,
      vip: entry.vip,
      gold: 250000 + entry.lv * 1200,
      diamond: 1000 + entry.vip * 100,
      vit: 200,
      vit_max: 200,
      sta: 100,
      sta_max: 100,
      fap: entry.fap,
      hero_exp: 10000 + entry.lv * 300,
      hero_coin: 50000 + entry.lv * 1000,
      pvp_coin: 3000 + entry.lv * 40,
      credit: 500 + entry.lv * 10,
      head_image_id: entry.head_image_id,
      last_login_time: now,
    });

    for (let sIdx = 0; sIdx < team.length; sIdx += 1) {
      const slot = sIdx + 1;
      const heroModelId = team[sIdx];
      const model = models[heroModelId] || {};
      const level = entry.lv;
      const hp = _model_value(model, "HPBase") + _model_value(model, "HPUp") * Math.max(0, level - 1);
      const ap = _model_value(model, "APBase") + _model_value(model, "APUp") * Math.max(0, level - 1);
      const defense = _model_value(model, "DEFBase") + _model_value(model, "DEFUp") * Math.max(0, level - 1);
      const heroId = `91${String(index).padStart(2, "0")}${String(slot).padStart(4, "0")}`;
      const skills = model.SkillList !== undefined ? model.SkillList : (model.Skills !== undefined ? model.Skills : []);
      let skillsJson = "[]";
      try {
        skillsJson = JSON.stringify(skills);
      } catch (_) {
        skillsJson = "[]";
      }

      _insert_ignore(conn, "player_heroes", {
        id: heroId,
        player_id: entry.player_id,
        hero_model_id: heroModelId,
        lv: level,
        step: Math.max(1, Math.floor(level / 10)),
        hp,
        ap,
        def: defense,
        skills_json: skillsJson,
      });

      _insert_ignore(conn, "player_slots", {
        player_id: entry.player_id,
        slot_id: slot,
        hero_id: heroId,
        hero_model_id: heroModelId,
        fsp: slot,
        hp,
        ap,
        def: defense,
        fap: ap + defense + Math.floor(hp / 10),
      });
    }

    const chosenDebris = debrisIds.length > 0 ? debrisIds : [15040101];
    const seedCount = 2 + ((index - 1) % 3);
    for (let offset = 0; offset < seedCount; offset += 1) {
      const modelId = chosenDebris[(index + offset) % chosenDebris.length];
      _insert_ignore(conn, "player_goods", {
        id: _debris_entity_uuid(`bot-debris-${String(index).padStart(2, "0")}-${modelId}`),
        player_id: entry.player_id,
        category: "treasure_debris",
        goods_model_id: modelId,
        num: 1 + ((index + offset) % 3),
      });
    }
  }
}

export function _debris_entity_uuid(seedOrPlayerId, modelId) {
  const seed = modelId !== undefined
    ? `${seedOrPlayerId}:debris:${modelId}`
    : String(seedOrPlayerId);
  const seedBytes = _TEXT_ENCODER.encode(seed);
  const combined = new Uint8Array(_NAMESPACE_DNS_BYTES.length + seedBytes.length);
  combined.set(_NAMESPACE_DNS_BYTES, 0);
  combined.set(seedBytes, _NAMESPACE_DNS_BYTES.length);

  const hash = _sha1Bytes(combined).slice(0, 16);
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;

  const hex = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function _ensure_valid_debris_uuid(rawId, playerId, modelId) {
  const text = String(rawId || "");
  if (isCleanNumericId(text) || (text.length === 36 && text !== "00000000-0000-0000-0000-000000000000")) {
    return text;
  }
  return nextSeqId(null, "goods");
}

export function get_treasure_debris_list(conn, playerId) {
  const rows = conn
    .execute(
      `
      SELECT id, goods_model_id, num
      FROM player_goods
      WHERE player_id = ? AND category = 'treasure_debris' AND num > 0
      ORDER BY goods_model_id, id
      `,
      [playerId],
    )
    .fetchall();

  const result = [];
  for (const row of rows) {
    const rawId = row.id !== undefined ? row.id : row[0];
    const modelId = Number(row.goods_model_id !== undefined ? row.goods_model_id : row[1]);
    const num = Number(row.num !== undefined ? row.num : row[2]);
    const validId = _ensure_valid_debris_uuid(rawId, playerId, modelId);
    if (validId !== String(rawId || "")) {
      try {
        conn.execute("UPDATE OR IGNORE player_goods SET id = ? WHERE id = ?", [validId, rawId]);
      } catch (_) {
        // Ignore constraint conflicts
      }
    }
    result.push({
      Id: validId,
      TreasureDebrisModelId: modelId,
      Num: num,
    });
  }
  return result;
}

export function get_treasure_debris_avatar_map(conn, playerId, modelIds = null) {
  const rows = get_treasure_debris_list(conn, playerId);
  const grouped = {};
  for (const item of rows) {
    if (Number(item.Num) > 0) {
      const key = String(item.TreasureDebrisModelId);
      if (!grouped[key]) {
        grouped[key] = [];
      }
      grouped[key].push(item);
    }
  }

  if (modelIds !== null && modelIds !== undefined) {
    for (const mid of modelIds) {
      const parsed = _toIntOrNull(mid);
      if (parsed === null) {
        continue;
      }
      const key = String(parsed);
      if (!(key in grouped)) {
        grouped[key] = [];
      }
    }
  }
  return grouped;
}

export function grant_treasure_debris(conn, playerId, debrisModelId, delta) {
  const modelId = _toIntOrNull(debrisModelId) ?? 0;
  const deltaNum = _toIntOrNull(delta) ?? 0;
  const row = conn
    .execute(
      `
      SELECT id, num FROM player_goods
      WHERE player_id = ? AND category = 'treasure_debris' AND goods_model_id = ?
      ORDER BY id LIMIT 1
      `,
      [playerId, modelId],
    )
    .fetchone();

  let newNum;
  if (!row) {
    newNum = deltaNum;
    if (newNum > 0) {
      _insert_ignore(conn, "player_goods", {
        id: _debris_entity_uuid(`debris-${playerId}-${modelId}`),
        player_id: playerId,
        category: "treasure_debris",
        goods_model_id: modelId,
        num: newNum,
      });
    }
  } else {
    const rowId = row.id !== undefined ? row.id : row[0];
    const oldNum = Number(row.num !== undefined ? row.num : row[1]);
    newNum = oldNum + deltaNum;
    if (newNum <= 0) {
      conn.execute("DELETE FROM player_goods WHERE id = ?", [rowId]);
    } else {
      conn.execute("UPDATE player_goods SET num = ? WHERE id = ?", [newNum, rowId]);
    }
  }

  if (newNum <= 0) {
    conn.execute(
      `
      DELETE FROM player_goods
      WHERE player_id = ? AND category = 'treasure_debris'
        AND goods_model_id = ? AND num <= 0
      `,
      [playerId, modelId],
    );
  }
  return get_treasure_debris_list(conn, playerId);
}

export function resolve_treasure_debris_shards(treasureModelId) {
  const rows = _as_rows(_load_config(_DEBRIS_CONFIG, {}));
  const targetModelId = _toIntOrNull(treasureModelId);
  const matches = [];
  for (const row of rows) {
    const rowTmid = _toIntOrNull(row.treasureModelID !== undefined ? row.treasureModelID : 0);
    if (rowTmid !== null && targetModelId !== null && rowTmid === targetModelId) {
      matches.push(row);
    }
  }
  matches.sort((a, b) => _model_value(a, "ID", "Id", "id") - _model_value(b, "ID", "Id", "id"));
  return matches;
}

export function get_treasure_loot_targets(conn, playerId, treasureId = 0, debrisId = 0) {
  ensure_bot_players(conn);
  const row = conn.execute("SELECT lv FROM players WHERE player_id = ?", [playerId]).fetchone();
  const playerLv = Number(row ? (row.lv !== undefined ? row.lv : row[0]) : 20);
  const candidates = conn
    .execute(
      `
      SELECT player_id, player_name, lv, fap, head_image_id
      FROM players
      WHERE player_id != ? AND is_new_player = 0
      ORDER BY ABS(lv - ?), player_id
      LIMIT 12
      `,
      [playerId, playerLv],
    )
    .fetchall();

  if (!candidates || candidates.length === 0) {
    return [];
  }

  // Rotate deterministically on repeated requests so refresh exposes other opponents.
  const offset = Math.floor(nowTs() / 2) % candidates.length;
  const rotated = candidates.slice(offset).concat(candidates.slice(0, offset));
  const selected = rotated.slice(0, 6);

  const heroModels = _hero_models();
  const validIds = new Set(Object.keys(heroModels).map((k) => Number(k)));
  const fallbackHero = validIds.has(12011005)
    ? 12011005
    : (validIds.size > 0 ? Math.min(...validIds) : 12011005);

  const lootProEnums = [1, 1, 2, 2, 3, 3];
  const result = [];
  for (let idx = 0; idx < selected.length; idx += 1) {
    const r = selected[idx];
    const targetId = String(r.player_id !== undefined ? r.player_id : r[0]);
    const rawName = r.player_name !== undefined ? r.player_name : r[1];
    const rawLv = r.lv !== undefined ? r.lv : r[2];
    const rawFap = r.fap !== undefined ? r.fap : r[3];
    const rawHead = r.head_image_id !== undefined ? r.head_image_id : r[4];

    let heroId = Number(rawHead || fallbackHero);
    if (validIds.size > 0 && !validIds.has(heroId)) {
      heroId = fallbackHero;
    }
    const name = String(rawName || `Bot_${idx}`);
    const level = Math.max(1, Number(rawLv || 20));
    const fap = Math.max(1000, Number(rawFap || 15000));
    result.push({
      LootPlayerId: targetId,
      Name: name,
      Lv: level,
      FAP: fap,
      HeroModelId: heroId,
      PVPInterLv: 0,
      IsRobot: idx < 5 ? 1 : 0,
      LootProEnum: lootProEnums[idx],
    });
  }
  return result;
}

export function _ctx_hero_models(ctx) {
  const supplied = ctx?.HERO_MODELS || ctx?.hero_models;
  if (_isPlainObject(supplied)) {
    const result = {};
    for (const [key, value] of Object.entries(supplied)) {
      if (_isPlainObject(value)) {
        const parsedKey = _toIntOrNull(key);
        if (parsedKey !== null) {
          result[parsedKey] = value;
        } else {
          const hid = _hero_id(value);
          if (hid) {
            result[hid] = value;
          }
        }
      }
    }
    return result;
  }
  return _hero_models();
}

export function _slot_dict(row) {
  if (_isPlainObject(row)) {
    return { ...row };
  }
  return {};
}

export function _build_hero_fight_object(slot, model, slotId, teamSide) {
  const heroModelId = Number(slot.hero_model_id || slot.HeroModelId || 0);
  const prop = _isPlainObject(slot.Property) ? slot.Property : {};
  const level = Number(slot.lv || slot.hero_lv || 1);
  let hp = Number(slot.hp || prop.HP || 0);
  let ap = Number(slot.ap || prop.AP || 0);
  let defense = Number(slot.def || slot.defense || prop.DEF || 0);
  if (hp <= 0) {
    hp = _model_value(model, "HPBase") + _model_value(model, "HPUp") * Math.max(0, level - 1);
  }
  if (ap <= 0) {
    ap = _model_value(model, "APBase") + _model_value(model, "APUp") * Math.max(0, level - 1);
  }
  if (defense <= 0) {
    defense = _model_value(model, "DEFBase") + _model_value(model, "DEFUp") * Math.max(0, level - 1);
  }
  const isProtagonistModel = (heroModelId >= 12010001 && heroModelId <= 12010010) || heroModelId === 12010018 || heroModelId === 12010019;
  const rawModelName = String(model.name || "");
  const cleanModelName = /^\d*(Nam|Nữ)Chính/i.test(rawModelName) ? "" : rawModelName;
  const enemyNpcName = teamSide === 1 && isProtagonistModel
    ? String(slot.npc_name || cleanModelName || "Đối Thủ")
    : "";
  return {
    Id: String(slot.hero_id || slot.HeroId || slot.id || `fight-hero-${teamSide}-${slotId}`),
    HIT: 10000,
    DOD: 0,
    TEN: 0,
    BLO: 0,
    BOG: 0,
    CRId: 15000,
    TEND: 0,
    DAM: 0,
    CP: 0,
    BCP: 0,
    CPR: 0,
    BCPR: 0,
    DAMADD: 0,
    DAMCUT: 0,
    DAMADDR: 0,
    DAMCUTR: 0,
    RADAMADDR: 0,
    RADAMCUTR: 0,
    RBDAMADDR: 0,
    RBDAMCUTR: 0,
    RCDAMADDR: 0,
    RCDAMCUTR: 0,
    HeroModelId: heroModelId,
    NpcName: enemyNpcName,
    NAId: _model_value(model, "NAID", "NAId", { default: 1001129 }),
    RAId: _model_value(model, "RAID", "RAId", { default: 1002129 }),
    LargePic: String(model.largePic || model.LargePic || "hero_beikongzhidecunminnan"),
    Quality: _model_value(model, "quality", "Quality", { default: 6 }),
    RaceId: _model_value(model, "raceID", "RaceId", { default: 1 }),
    Lv: level,
    HP: hp,
    MaxHP: hp,
    TotalHp: hp,
    AP: ap,
    DEF: defense,
    FSP: Number(slot.fsp || prop.FSP || 200),
    SlotId: slotId,
    RP: 50,
    CRI: 500,
    BuffList: apk_story_fap_engine.resolve_hero_battle_buff_list(
      heroModelId,
      Number(slot.step || 1),
      Number(slot.reborn_id || slot.RebornId || 0),
      slot.demon_buff || slot.DemonBuff || ""
    ),
    Step: Number(slot.step || 1),
    RebornStep: 0,
    IsBoss: false,
    BodyTypeR: 10000,
  };
}

export function _read_target_slots(conn, targetId) {
  const rows = conn
    .execute(
      `
      SELECT s.player_id, s.slot_id, s.hero_id, s.hero_model_id,
             s.fsp, s.hp, s.ap, s.def, s.fap,
             h.lv, h.step, h.skills_json
      FROM player_slots AS s
      LEFT JOIN player_heroes AS h ON h.id = s.hero_id
      WHERE s.player_id = ? AND COALESCE(s.hero_model_id, 0) > 0
      ORDER BY s.slot_id
      LIMIT 6
      `,
      [targetId],
    )
    .fetchall();
  return rows.map((row) => _slot_dict(row));
}

export function build_treasure_loot_fight_info(conn, playerId, targetId, ctx) {
  const context = ctx || {};
  const models = _ctx_hero_models(context);
  const buildSlotInfo = context.build_slot_info;
  let ownSlots = [];
  if (typeof buildSlotInfo === "function") {
    let built;
    if (buildSlotInfo.length === 1) {
      built = buildSlotInfo(playerId);
    } else {
      built = buildSlotInfo(conn, playerId);
    }
    if (_isPlainObject(built)) {
      built = built.Slots || built.slots || [];
    }
    if (Array.isArray(built)) {
      ownSlots = built.slice(0, 6).map((row) => _slot_dict(row));
    }
  }

  ownSlots = ownSlots.filter((slot) => {
    const rawSlotId = slot.slot_id !== undefined
      ? slot.slot_id
      : (slot.SlotId !== undefined ? slot.SlotId : (slot.Slot !== undefined ? slot.Slot : 0));
    const slotId = Number(rawSlotId || 0);
    const modelId = Number(slot.hero_model_id || slot.HeroModelId || 0);
    return slotId >= 1 && slotId <= 6 && modelId > 0;
  });

  const realOwn = _read_target_slots(conn, playerId);
  const realBySlot = new Map(realOwn.map(r => [Number(r.slot_id), r]));
  if (ownSlots.length === 0) {
    ownSlots = realOwn.filter((slot) => Number(slot.hero_model_id) > 0);
  }

  const ownHeroes = [];
  for (let idx = 0; idx < ownSlots.length; idx += 1) {
    const slot = ownSlots[idx];
    const modelId = Number(slot.hero_model_id || slot.HeroModelId || 0);
    if (modelId <= 0) {
      continue;
    }
    slot.hero_model_id = modelId;
    const rawSlotId = slot.slot_id !== undefined
      ? slot.slot_id
      : (slot.SlotId !== undefined ? slot.SlotId : (slot.Slot !== undefined ? slot.Slot : 0));
    const slotId = Number(rawSlotId || 0);
    const real = realBySlot.get(slotId);
    if (real && Number.isFinite(real.step) && Number.isFinite(real.lv)) {
      Object.assign(slot, {
        step: real.step,
        lv: real.lv,
        skills_json: real.skills_json,
      });
      for (const stat of ["hp", "ap", "def", "fsp"]) {
        if (real[stat] > 0 && Number(slot[stat] ?? 0) === 0) {
          slot[stat] = real[stat];
        }
      }
    }
    ownHeroes.push(_build_hero_fight_object(slot, models[modelId] || {}, slotId, 0));
  }

  const lootTargetNameRow = conn
    .execute("SELECT player_name FROM players WHERE player_id = ?", [targetId])
    .fetchone();
  const lootTargetDisplayName = String(
    (lootTargetNameRow && (lootTargetNameRow.player_name ?? lootTargetNameRow[0])) || "Đối Thủ",
  );
  const targetSlots = _read_target_slots(conn, targetId);
  let enemyHeroes = [];
  for (let idx = 0; idx < targetSlots.length; idx += 1) {
    const slot = targetSlots[idx];
    const modelId = Number(slot.hero_model_id || 0);
    if (modelId <= 0) {
      continue;
    }
    if (!slot.npc_name) slot.npc_name = lootTargetDisplayName;
    enemyHeroes.push(_build_hero_fight_object(slot, models[modelId] || {}, 6 + idx + 1, 1));
  }

  if (enemyHeroes.length === 0) {
    const fallback = context.build_mode_enemy_wave;
    if (typeof fallback === "function") {
      let wave;
      if (fallback.length === 0) {
        wave = fallback();
      } else {
        wave = fallback({ target_id: targetId });
      }
      if (_isPlainObject(wave)) {
        const candidate = wave.Heros || wave.heroes || [];
        enemyHeroes = Array.isArray(candidate) ? candidate : [];
      } else if (Array.isArray(wave)) {
        enemyHeroes = wave;
      }
    }
    if (enemyHeroes.length === 0) {
      const preferredNonMain = [12011005, 12011007, 12011006, 12011009].filter((id) => Boolean(models[id]));
      const sortedIds = preferredNonMain.length >= 3
        ? preferredNonMain
        : Object.keys(models)
            .map((k) => Number(k))
            .filter((k) => k > 12010010)
            .sort((a, b) => a - b)
            .slice(0, 4);
      enemyHeroes = sortedIds.map((hid, idx) =>
        _build_hero_fight_object(
          {
            hero_id: `fallback-${targetId}-${idx + 1}`,
            hero_model_id: hid,
            lv: 20,
            slot_id: 6 + idx + 1,
          },
          models[hid] || {},
          6 + idx + 1,
          1,
        ),
      );
    }
  }

  let slotToPos = {};
  try {
    const sfRow = conn
      .execute(
        "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'slot_formation'",
        [playerId],
      )
      .fetchone();
    if (sfRow) {
      const sfRaw = JSON.parse(sfRow.data_json !== undefined ? sfRow.data_json : sfRow[0]);
      if (_isPlainObject(sfRaw)) {
        for (let pos = 1; pos <= 6; pos += 1) {
          const sidVal = Number(sfRaw[`Formation${pos}`] || 0);
          if (sidVal >= 1 && sidVal <= 6 && !(sidVal in slotToPos)) {
            slotToPos[sidVal] = pos;
          }
        }
      }
    }
  } catch (_) {
    slotToPos = {};
  }

  const heroes12 = Array.from({ length: 12 }, () => ({}));
  for (const hero of ownHeroes) {
    const slotId = Number(hero.SlotId || hero.Slot || 1);
    if (slotId >= 1 && slotId <= 6) {
      const pos = slotToPos[slotId] !== undefined ? slotToPos[slotId] : slotId;
      hero.SlotId = pos;
      heroes12[pos - 1] = hero;
    }
  }
  const enemySlice = enemyHeroes.slice(0, 6);
  for (let i = 0; i < enemySlice.length; i += 1) {
    const idx = 7 + i;
    const hero = enemySlice[i];
    if (_isPlainObject(hero)) {
      const copy = { ...hero, SlotId: idx };
      heroes12[idx - 1] = copy;
    }
  }

  const playerRow = conn.execute("SELECT fap FROM players WHERE player_id = ?", [playerId]).fetchone();
  const targetRow = conn.execute("SELECT fap FROM players WHERE player_id = ?", [targetId]).fetchone();
  const playerFap = Number(playerRow ? (playerRow.fap !== undefined ? playerRow.fap : playerRow[0]) : 0);
  const targetFap = Number(targetRow ? (targetRow.fap !== undefined ? targetRow.fap : targetRow[0]) : 0);

  const totalFsp = ownHeroes.reduce(
    (sum, hero) => sum + Number(hero.FSP !== undefined ? hero.FSP : (hero.Fsp || 0)),
    0,
  );
  const enemyFsp = enemyHeroes.reduce(
    (sum, hero) => sum + (_isPlainObject(hero) ? Number(hero.FSP !== undefined ? hero.FSP : (hero.Fsp || 0)) : 0),
    0,
  );

  const targetNameRow = conn.execute("SELECT player_name FROM players WHERE player_id = ?", [targetId]).fetchone();
  const targetLvRow = conn.execute("SELECT lv FROM players WHERE player_id = ?", [targetId]).fetchone();

  return {
    FightResult: 1,
    IsWinFight: 1,
    Star: 3,
    EnemyList: [
      {
        PlayerId: String(targetId),
        Name: String(
          targetNameRow ? (targetNameRow.player_name !== undefined ? targetNameRow.player_name : targetNameRow[0]) : "Opponent",
        ),
        Lv: Number(targetLvRow ? (targetLvRow.lv !== undefined ? targetLvRow.lv : targetLvRow[0]) : 20),
        FAP: targetFap,
        HeroList: enemyHeroes,
      },
    ],
    FightObjs: [
      {
        Heros: heroes12,
        TeamData: [
          { Fsp: totalFsp, Fap: playerFap },
          { Fsp: enemyFsp, Fap: targetFap },
        ],
        RandNum: Math.floor(Math.random() * 2147483647) + 1,
        IsPVP: true,
        Pets: buildBattlePetsArray(conn, playerId, targetId, heroes12),
      },
    ],
  };
}

let _battlePetModelLuaMap = null;
let _battlePetTalTreeLuaMap = null;
function _getBattlePetModelsLua() {
  if (!_battlePetModelLuaMap) {
    try { _battlePetModelLuaMap = parseLuaItemsTable(loadCfg("PetModel.lua")); } catch { _battlePetModelLuaMap = {}; }
  }
  return _battlePetModelLuaMap;
}
function _getBattlePetTalTreeLua() {
  if (!_battlePetTalTreeLuaMap) {
    try { _battlePetTalTreeLuaMap = parseLuaItemsTable(loadCfg("PetTalTreeModel.lua")); } catch { _battlePetTalTreeLuaMap = {}; }
  }
  return _battlePetTalTreeLuaMap;
}

function _loadPlayerPetStateRaw(conn, playerId) {
  if (!conn || !playerId) return null;
  try {
    const row = conn
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'pet'", [String(playerId)])
      .fetchone();
    if (!row) return null;
    const raw = row.data_json !== undefined ? row.data_json : row[0];
    if (!raw) return null;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function _loadSlotFormationMap(conn, pid) {
  const slotToPos = {};
  try {
    const sfRow = conn.execute(
      "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'slot_formation'",
      [pid],
    ).fetchone();
    if (sfRow) {
      const raw = sfRow.data_json !== undefined ? sfRow.data_json : sfRow[0];
      const sfObj = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (sfObj && typeof sfObj === "object") {
        for (let pos = 1; pos <= 6; pos += 1) {
          const sidVal = Number(sfObj[`Formation${pos}`] || 0);
          if (sidVal >= 1 && sidVal <= 6 && !(sidVal in slotToPos)) {
            slotToPos[sidVal] = pos;
          }
        }
      }
    }
  } catch {
    // fallback to default slot order
  }
  return slotToPos;
}

function _loadSlotStatsFallback(conn, pid) {
  const bySlot = {};
  try {
    const rows = conn.execute(
      "SELECT slot_id, hp, ap, def FROM player_slots WHERE player_id = ?",
      [pid],
    ).fetchall() || [];
    for (const r of rows) {
      const sid = Number(r.slot_id !== undefined ? r.slot_id : r[0]);
      if (sid >= 1 && sid <= 6) {
        bySlot[sid] = {
          hp: Number(r.hp !== undefined ? r.hp : (r[1] || 0)),
          ap: Number(r.ap !== undefined ? r.ap : (r[2] || 0)),
          def: Number(r.def !== undefined ? r.def : (r[3] || 0)),
        };
      }
    }
  } catch {
    // ignore
  }
  return bySlot;
}

function _hasValidHeroStats(h) {
  return Boolean(h && typeof h === "object" && (Number(h.AP || 0) > 0 || Number(h.TotalHp || h.HP || 0) > 0));
}

function _populateBattlePetsSide(conn, pid, out, offset, petModels, talModels, heroes12 = null) {
  const petState = _loadPlayerPetStateRaw(conn, pid);
  if (!petState) return false;
  const slotPets = petState.SlotPets && typeof petState.SlotPets === "object" ? petState.SlotPets : {};
  const petsList = Array.isArray(petState.Pets) ? petState.Pets : [];
  if (petsList.length === 0) return false;
  const petById = new Map(petsList.map((p) => [String(p?.Id || ""), p]));
  const slotToPos = _loadSlotFormationMap(conn, pid);
  const slotFallbackMap = _loadSlotStatsFallback(conn, pid);
  const MAX_PET_STAT = 900_000_000_000;
  let added = false;

  for (let slotIdx = 1; slotIdx <= 6; slotIdx += 1) {
    const pet = petById.get(String(slotPets[String(slotIdx)] || ""));
    if (!pet) continue;
    const pm = petModels[String(pet.ModelId)] || petModels[pet.ModelId] || {};
    const lv = Math.max(1, _toIntOrNull(pet.Lv) || 1);
    const upR = Number(pm.upR ?? 0.1);
    const baseHp = Math.max(100, Math.round(Number(pm.HPBase ?? 1000) * (1 + (lv - 1) * upR)));
    const baseAp = Math.max(20, Math.round(Number(pm.APBase ?? 200) * (1 + (lv - 1) * upR)));
    const baseDef = Math.max(10, Math.round(Number(pm.DEFBase ?? 100) * (1 + (lv - 1) * upR)));

    // Official PetHelper.lua formula: actual skill factor = (n * (1 + m / 100))% + e
    // BuffModel.items[atkBuffID] uses addValue = ±10000 (±100% of pet.AP / pet.DEF / pet.TotalHp),
    // so pet battle stats must equal (wearingHeroStat * skillPct + extraFlatDmg).
    const atkFactor = Math.max(0, Number(pm.atkFactor ?? 0));
    let extraFactorR = 0;
    let extraFlatDmg = 0;
    const buffIds = [];
    const baseBuff = _toIntOrNull(pm.atkBuffID) || 0;
    if (baseBuff > 0) buffIds.push(baseBuff);
    for (const tal of Array.isArray(pet.TalentInfoList) ? pet.TalentInfoList : []) {
      const tRow = talModels[String(tal?.TalentID)] || talModels[tal?.TalentID];
      const tNum = Math.max(0, Number(tal?.TalentNum || 0));
      if (tRow && tNum > 0) {
        extraFactorR += Number(tRow.perExtraAtkFactorR || 0) * tNum;
        extraFlatDmg += Number(tRow.perExtraAtkDamage || 0) * tNum;
      }
      const tBuff = _toIntOrNull(tRow?.buffID) || 0;
      if (tBuff > 0 && !buffIds.includes(tBuff)) buffIds.push(tBuff);
    }

    const mappedPos = slotToPos[slotIdx] || slotIdx;
    let formationPos = mappedPos;
    let wearingHero = null;
    if (Array.isArray(heroes12)) {
      const byMapped = heroes12[offset + mappedPos - 1];
      const bySlot = heroes12[offset + slotIdx - 1];
      if (_hasValidHeroStats(byMapped)) {
        wearingHero = byMapped;
        formationPos = mappedPos;
      } else if (_hasValidHeroStats(bySlot)) {
        wearingHero = bySlot;
        formationPos = slotIdx;
      }
    }
    const slotFb = slotFallbackMap[slotIdx] || null;
    const heroHp = Number(wearingHero?.TotalHp || wearingHero?.MaxHP || wearingHero?.HP || slotFb?.hp || 0);
    const heroAp = Number(wearingHero?.AP || slotFb?.ap || 0);
    const heroDef = Number(wearingHero?.DEF || slotFb?.def || 0);
    const skillPct = (atkFactor * (1 + extraFactorR / 100)) / 100;

    const hp = heroHp > 0 && skillPct > 0
      ? Math.min(MAX_PET_STAT, Math.max(baseHp, Math.round(heroHp * skillPct + extraFlatDmg)))
      : Math.min(MAX_PET_STAT, Math.round(baseHp + extraFlatDmg));
    const ap = heroAp > 0 && skillPct > 0
      ? Math.min(MAX_PET_STAT, Math.max(baseAp, Math.round(heroAp * skillPct + extraFlatDmg)))
      : Math.min(MAX_PET_STAT, Math.round(baseAp + extraFlatDmg));
    const def = heroDef > 0 && skillPct > 0
      ? Math.min(MAX_PET_STAT, Math.max(baseDef, Math.round(heroDef * skillPct + extraFlatDmg)))
      : Math.min(MAX_PET_STAT, Math.round(baseDef + extraFlatDmg));

    const outIdx = offset + formationPos - 1;
    out[outIdx] = {
      Id: String(pet.Id),
      HeroModelId: _toIntOrNull(pet.ModelId) || 24010401,
      NpcName: String(pm.name || ""),
      Quality: _toIntOrNull(pm.quality) || 10,
      Lv: lv,
      Step: _toIntOrNull(pet.Layer) || 0,
      FormationId: offset + formationPos,
      HP: hp,
      TotalHp: hp,
      AP: ap,
      DEF: def,
      RP: 0,
      FSP: 0,
      HIT: 10000,
      DOD: 0,
      CRI: 0,
      TEN: 0,
      BLO: 0,
      BOG: 0,
      CRId: 0,
      TEND: 0,
      DAM: 0,
      CP: 0,
      BCP: 0,
      CPR: 0,
      BCPR: 0,
      DAMADD: 0,
      DAMCUT: 0,
      DAMADDR: 0,
      DAMCUTR: 0,
      RaceId: 0,
      NAId: 0,
      RAId: 0,
      BuffList: buffIds.join(","),
    };
    added = true;
  }
  return added;
}

export function buildEnemySidePetsArray(conn, enemyPlayerId, enemySlots6 = null) {
  if (!conn || !enemyPlayerId) return Array.from({ length: 6 }, () => ({}));
  const petModels = _getBattlePetModelsLua();
  const talModels = _getBattlePetTalTreeLua();
  const out = Array.from({ length: 12 }, () => ({}));
  const heroes12 = Array.isArray(enemySlots6)
    ? [...Array.from({ length: 6 }, () => ({})), ...enemySlots6.slice(0, 6)]
    : null;
  _populateBattlePetsSide(conn, enemyPlayerId, out, 6, petModels, talModels, heroes12);
  return out.slice(6, 12);
}

export function buildBattlePetsArray(conn, playerId, enemyPlayerId = null, heroes12 = null, remoteOpts = null) {
  if (!conn && !remoteOpts) return [];
  const petModels = _getBattlePetModelsLua();
  const talModels = _getBattlePetTalTreeLua();
  const out = Array.from({ length: 12 }, () => ({}));
  let hasPlayer = conn && playerId
    ? _populateBattlePetsSide(conn, playerId, out, 0, petModels, talModels, heroes12)
    : false;
  if (!hasPlayer && Array.isArray(remoteOpts?.remotePlayerPets6)) {
    for (let i = 0; i < 6; i++) {
      const p = remoteOpts.remotePlayerPets6[i];
      if (p && typeof p === "object" && Object.keys(p).length > 0) {
        out[i] = { ...p };
        hasPlayer = true;
      }
    }
  }
  let hasEnemy = conn && enemyPlayerId && String(enemyPlayerId) !== String(playerId)
    ? _populateBattlePetsSide(conn, enemyPlayerId, out, 6, petModels, talModels, heroes12)
    : false;
  if (!hasEnemy && Array.isArray(remoteOpts?.remoteEnemyPets6)) {
    for (let i = 0; i < 6; i++) {
      const p = remoteOpts.remoteEnemyPets6[i];
      if (p && typeof p === "object" && Object.keys(p).length > 0) {
        out[6 + i] = { ...p };
        hasEnemy = true;
      }
    }
  }
  if (!hasPlayer && !hasEnemy) return [];
  return out;
}

export function _player_value(conn, playerId, field, defaultVal = 0) {
  const row = conn.execute(`SELECT "${field}" FROM players WHERE player_id = ?`, [playerId]).fetchone();
  if (!row) {
    return defaultVal;
  }
  const raw = row[field] !== undefined ? row[field] : row[0];
  const parsed = _toIntOrNull(raw);
  return parsed !== null ? parsed : defaultVal;
}

export function _player_update(conn, playerId, field, value) {
  if (field !== "gold" && field !== "hero_exp" && field !== "sta") {
    return;
  }
  conn.execute(`UPDATE players SET "${field}" = ? WHERE player_id = ?`, [Math.trunc(Number(value)), playerId]);
}

export function _level_up(conn, playerId, amount, ctx) {
  let checker = ctx?.check_level_up;
  if (typeof checker !== "function") {
    checker = apk_full_parity_engine?.check_level_up;
  }
  if (typeof checker === "function") {
    if (checker.length === 2) {
      return checker(playerId, amount) || {};
    }
    return checker(conn, playerId, amount) || {};
  }
  return {};
}

export function _unlimited_stamina() {
  try {
    const unlimited = Boolean(temp_unlimited_config.is_unlimited());
    const value = Number(
      temp_unlimited_config.UNLIMITED_STAMINA !== undefined ? temp_unlimited_config.UNLIMITED_STAMINA : 999999,
    );
    return [unlimited, value];
  } catch (_) {
    return [false, 100];
  }
}

export function _debris_rts(debrisId) {
  const idNum = Math.trunc(Number(debrisId));
  return idNum >= 15030000 && idNum < 15040000 ? 1503 : 1504;
}

export function _grant_loot_bonus_goods(conn, playerId, modelId, delta, ctx) {
  const upsert = ctx?.upsert_player_goods;
  if (typeof upsert === "function") {
    return upsert(conn, playerId, "props", Math.trunc(Number(modelId)), Math.trunc(Number(delta)));
  }
  const mid = Math.trunc(Number(modelId));
  const d = Math.trunc(Number(delta));
  const row = conn
    .execute(
      "SELECT id, num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ?",
      [playerId, mid],
    )
    .fetchone();

  if (!row) {
    const newNum = Math.max(0, d);
    if (newNum > 0) {
      conn.execute(
        "INSERT INTO player_goods (id, player_id, category, goods_model_id, num) VALUES (?, ?, 'props', ?, ?)",
        [nextSeqId(conn, "goods"), playerId, mid, newNum],
      );
    }
  } else {
    const rowId = row.id !== undefined ? row.id : row[0];
    const oldNum = Number(row.num !== undefined ? row.num : row[1]);
    const newNum = Math.max(0, oldNum + d);
    conn.execute("UPDATE player_goods SET num = ? WHERE id = ?", [newNum, rowId]);
  }

  const rows = conn
    .execute(
      "SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ?",
      [playerId, mid],
    )
    .fetchall();

  return rows.map((r) => ({
    Id: r.id !== undefined ? r.id : r[0],
    GoodsModelId: Number(r.goods_model_id !== undefined ? r.goods_model_id : r[1]),
    Num: Number(r.num !== undefined ? r.num : r[2]),
  }));
}

export function _grant_loot_treasure(conn, playerId, treasureModelId) {
  const tid = nextSeqId(conn, "treasure");
  const tmid = Math.trunc(Number(treasureModelId));
  conn.execute(
    "INSERT INTO player_treasures (id, player_id, treasure_model_id, lv, step, exp) VALUES (?, ?, ?, 0, 0, 0)",
    [tid, playerId, tmid],
  );
  return {
    Id: tid,
    TreasureModelId: tmid,
    Lv: 0,
    Step: 0,
    EXP: 0,
  };
}

function _loot_win_chance(myFap, targetFap) {
  if (targetFap <= 0 || myFap >= targetFap) {
    return 1;
  }
  const ratio = myFap / targetFap;
  return Math.max(0.02, ratio * ratio);
}

export function perform_treasure_loot(
  conn,
  playerId,
  targetId,
  treasureId,
  debrisId,
  ctx,
  count = 1,
  mode = "single",
) {
  let modeNorm = String(mode || "single").toLowerCase();
  if (modeNorm !== "single" && modeNorm !== "count" && modeNorm !== "onekey") {
    modeNorm = "single";
  }
  let runs = Math.max(1, Math.trunc(Number(count || 1)));
  const shards = resolve_treasure_debris_shards(Math.trunc(Number(treasureId)));
  const shardIds = [];
  for (const shard of shards) {
    const shardId = _model_value(shard, "ID", "Id", "id");
    if (shardId > 0) {
      shardIds.push(shardId);
    }
  }

  const reqDebrisId = Math.trunc(Number(debrisId || 0));
  let selectedDebris;
  if (shardIds.includes(reqDebrisId)) {
    selectedDebris = reqDebrisId;
  } else if (reqDebrisId >= 15030000 && reqDebrisId < 15050000) {
    selectedDebris = reqDebrisId;
  } else if (shardIds.length > 0) {
    selectedDebris = shardIds[0];
  } else {
    selectedDebris = 15040101;
  }

  const goldPerRun = 5000;
  const expPerRun = 300;
  const [unlimited, unlimitedValue] = _unlimited_stamina();
  const stamina = _player_value(conn, playerId, "sta");
  const STA_COST_PER_RUN = 2;
  if (!unlimited && stamina < STA_COST_PER_RUN) {
    return [{ __error: "Thể lực không đủ để cướp bảo vật!" }, null];
  }

  const myFap = unlimited ? 0 : _player_value(conn, playerId, "fap");
  let winChance = 1;
  if (!unlimited && modeNorm !== "onekey" && targetId) {
    const targetRow = conn.execute("SELECT fap FROM players WHERE player_id = ?", [targetId]).fetchone();
    const targetFap = Number(targetRow ? (targetRow.fap ?? targetRow[0] ?? 0) : 0);
    winChance = _loot_win_chance(myFap, targetFap);
  }

  const debrisRts = _debris_rts(selectedDebris);
  const bonusGoods = {};
  const bonusTreasures = [];
  let ownedQty = 0;
  for (const item of get_treasure_debris_list(conn, playerId)) {
    if (Number(item.TreasureDebrisModelId || 0) === selectedDebris) {
      ownedQty = Number(item.Num || 0);
      break;
    }
  }

  let actualRuns = runs;
  let wonRuns = 0;
  let extraGoldFromFlips = 0;
  let extraHeroExpFromFlips = 0;
  let updated;
  let value;

  if (modeNorm === "single" && !unlimited && targetId && !(Math.random() < winChance)) {
    actualRuns = 1;
    updated = get_treasure_debris_avatar_map(conn, playerId, [selectedDebris]);
    const fightInfo = build_treasure_loot_fight_info(conn, playerId, targetId, ctx || {});
    if (fightInfo?.IsWinFight !== undefined) {
      fightInfo.IsWinFight = 0;
    }
    value = {
      IfTargetCanLoot: 1,
      IsWinFight: 0,
      IsWinLootSuccess: 0,
      BaseGetGameResourceList: [],
      ChoiceGetGameResource: [],
      FightInfo: fightInfo,
    };
  } else if (modeNorm === "single") {
    actualRuns = 1;
    wonRuns = 1;
    // Diminishing drop rate as player already owns more of this rare shard
    const dropProb = Math.max(0.15, 0.75 / (1.0 + ownedQty));
    const lootSuccess = Math.random() < dropProb ? 1 : 0;
    let cards;
    if (lootSuccess) {
      grant_treasure_debris(conn, playerId, selectedDebris, 1);
      updated = get_treasure_debris_avatar_map(conn, playerId, [selectedDebris]);
      cards = [
        { ResourceTypeSub: debrisRts, ModelId: selectedDebris, Num: 1, IsDrop: 1 },
        { ResourceTypeSub: 1605, ModelId: 16050001, Num: 20, IsDrop: 0 },
        { ResourceTypeSub: 1605, ModelId: 16050020, Num: 10, IsDrop: 0 },
      ];
    } else {
      updated = get_treasure_debris_avatar_map(conn, playerId, [selectedDebris]);
      cards = [
        { ResourceTypeSub: debrisRts, ModelId: selectedDebris, Num: 1, IsDrop: 0 },
        { ResourceTypeSub: 1605, ModelId: 16050001, Num: 20, IsDrop: 1 },
        { ResourceTypeSub: 1605, ModelId: 16050020, Num: 10, IsDrop: 0 },
      ];
    }
    bonusGoods["16050001"] = _grant_loot_bonus_goods(conn, playerId, 16050001, !lootSuccess ? 20 : 5, ctx);
    bonusGoods["16050020"] = _grant_loot_bonus_goods(conn, playerId, 16050020, 2, ctx);
    value = {
      IfTargetCanLoot: 1,
      IsWinFight: 1,
      IsWinLootSuccess: lootSuccess,
      BaseGetGameResourceList: [
        {
          PlayerAttr: [
            { ResourceTypeSub: 1112, Num: goldPerRun },
            { ResourceTypeSub: 1101, Num: expPerRun },
            { ResourceTypeSub: 1103, Num: 0 },
          ],
        },
      ],
      ChoiceGetGameResource: cards,
      FightInfo: build_treasure_loot_fight_info(conn, playerId, targetId, ctx || {}),
    };
  } else if (modeNorm === "count") {
    const maxCountBySta = unlimited ? 10 : Math.floor(Math.max(0, stamina) / STA_COST_PER_RUN);
    if (!unlimited && maxCountBySta <= 0) {
      return [{ __error: "Thể lực không đủ để cướp bảo vật!" }, null];
    }
    runs = Math.max(1, Math.min(10, maxCountBySta, Math.trunc(Number(count || 10))));
    actualRuns = runs;
    const rollDrops = [
      [16050001, 10],
      [16050020, 5],
      [16050001, 15],
      [16050020, 8],
    ];
    // Rare item: at most 1 shard per 10x loot; chance decreases if already owned
    let dropProb10x;
    if (ownedQty === 0) {
      dropProb10x = 0.90;
    } else if (ownedQty === 1) {
      dropProb10x = 0.60;
    } else if (ownedQty === 2) {
      dropProb10x = 0.40;
    } else {
      dropProb10x = Math.max(0.15, 0.70 / (1.0 + ownedQty));
    }

    for (let idx = 0; idx < runs; idx += 1) {
      if (unlimited || !targetId || Math.random() < winChance) {
        wonRuns += 1;
      }
    }
    const gotDebris = wonRuns > 0 && Math.random() < dropProb10x;
    const debrisSlot = gotDebris ? Math.floor(Math.random() * wonRuns) : -1;
    if (gotDebris) {
      grant_treasure_debris(conn, playerId, selectedDebris, 1);
    }
    updated = get_treasure_debris_avatar_map(conn, playerId, [selectedDebris]);
    const countChoices = [];
    const totals = new Map();
    for (let idx = 0; idx < wonRuns; idx += 1) {
      if (idx === debrisSlot) {
        countChoices.push({ ResourceTypeSub: debrisRts, ModelId: selectedDebris, Num: 1 });
      } else {
        const [mid, qty] = rollDrops[idx % rollDrops.length];
        totals.set(mid, (totals.get(mid) || 0) + qty);
        countChoices.push({ ResourceTypeSub: 1605, ModelId: mid, Num: qty });
      }
    }
    for (const [mid, qty] of totals.entries()) {
      bonusGoods[String(mid)] = _grant_loot_bonus_goods(conn, playerId, mid, qty, ctx);
    }
    value = {
      IsWinLootSuccess: gotDebris ? 1 : 0,
      ChoiceGameResource: countChoices,
      BaseGameResource: [
        {
          PlayerAttr: [
            { ResourceTypeSub: 1112, Num: wonRuns > 0 ? goldPerRun : 0 },
            { ResourceTypeSub: 1101, Num: wonRuns > 0 ? expPerRun : 0 },
          ],
        },
      ],
    };
  } else {
    const targets = unlimited ? [] : get_treasure_loot_targets(conn, playerId, treasureId, 0);
    const owned = new Set(
      get_treasure_debris_list(conn, playerId)
        .filter((item) => Number(item.Num || 0) > 0)
        .map((item) => Number(item.TreasureDebrisModelId)),
    );
    const candidates = shardIds.length > 0 ? shardIds : [selectedDebris];
    let targetShards = candidates.filter((sid) => !owned.has(sid));
    if (targetShards.length === 0) {
      targetShards = [...candidates];
    }

    const expTmid = Math.trunc(Number(treasureId) / 10000) === 1401 ? 14010803 : 14020803;
    const expTrts = Math.trunc(expTmid / 10000);
    const flipPool = [
      { kind: "goods", rts: 1605, mid: 16050001, num: 10 },
      { kind: "goods", rts: 1605, mid: 16050020, num: 5 },
      { kind: "gold", rts: 1112, mid: 0, num: 15000 },
      { kind: "hero_exp", rts: 1117, mid: 0, num: 1000 },
      { kind: "treasure", rts: expTrts, mid: expTmid, num: 1 },
      { kind: "goods", rts: 1605, mid: 16050001, num: 15 },
      { kind: "goods", rts: 1605, mid: 16050020, num: 8 },
    ];
    const rollFlipReward = () => flipPool[Math.floor(Math.random() * flipPool.length)];

    const maxAttemptsBySta = unlimited
      ? Math.max(targetShards.length * 4, 20)
      : Math.floor(Math.max(0, stamina) / STA_COST_PER_RUN);
    if (!unlimited && maxAttemptsBySta <= 0) {
      return [{ __error: "Thể lực không đủ để cướp bảo vật!" }, null];
    }

    // After a fight is won, the first three shard rolls have a 45%, 70%, and 100% drop chance.
    const PITY_PROBS = [0.45, 0.70, 1.0];
    const onekeyChoices = [];
    const lootInfo = {};
    const grantedShards = [];
    const flipGoodsTotals = new Map();
    let totalAttempts = 0;
    let missCount = 0;
    let lastAttemptedShard = targetShards[targetShards.length - 1];

    const grantedShardCounts = new Map();
    for (let sIdx = 0; sIdx < targetShards.length; sIdx += 1) {
      const sid = targetShards[sIdx];
      let triesForShard = 0;
      let obtained = false;
      const remainingShardsAfter = targetShards.length - 1 - sIdx;

      while (!obtained && totalAttempts < maxAttemptsBySta) {
        totalAttempts += 1;
        lastAttemptedShard = sid;

        if (targets.length > 0) {
          const target = targets[Math.floor(Math.random() * targets.length)];
          if (!(Math.random() < _loot_win_chance(myFap, target.FAP))) {
            missCount += 1;
            continue;
          }
        }
        wonRuns += 1;
        triesForShard += 1;

        const remainingStaAttemptsAfterThis = maxAttemptsBySta - totalAttempts;
        const mustSucceedNow = remainingStaAttemptsAfterThis <= remainingShardsAfter;
        const baseProb = PITY_PROBS[Math.min(triesForShard - 1, PITY_PROBS.length - 1)];

        // Avoid 100% streak on multi-shard runs when plenty of STA remains
        const forceOneMiss =
          targetShards.length >= 2 &&
          sIdx === targetShards.length - 1 &&
          missCount === 0 &&
          triesForShard === 1 &&
          remainingStaAttemptsAfterThis >= 1;

        const success = mustSucceedNow || (!forceOneMiss && Math.random() < baseProb);
        if (success) {
          obtained = true;
          lootInfo[String(totalAttempts)] = sid;
          grantedShardCounts.set(sid, (grantedShardCounts.get(sid) || 0) + 1);
          grantedShards.push(sid);
        } else {
          missCount += 1;
        }

        // Card-flip bonus item for this attempt (always a real resource/item, not duplicating the shard)
        const flip = rollFlipReward();
        onekeyChoices.push({
          ResourceTypeSub: flip.rts,
          ModelId: flip.mid,
          Num: flip.num,
        });
        if (flip.kind === "goods") {
          flipGoodsTotals.set(flip.mid, (flipGoodsTotals.get(flip.mid) || 0) + flip.num);
        } else if (flip.kind === "gold") {
          extraGoldFromFlips += flip.num;
        } else if (flip.kind === "hero_exp") {
          extraHeroExpFromFlips += flip.num;
        } else if (flip.kind === "treasure") {
          bonusTreasures.push(_grant_loot_treasure(conn, playerId, flip.mid));
        }
      }
      if (totalAttempts >= maxAttemptsBySta) {
        break;
      }
    }

    for (const [sid, qty] of grantedShardCounts.entries()) {
      grant_treasure_debris(conn, playerId, sid, qty);
    }

    actualRuns = Math.max(1, totalAttempts);
    for (const [mid, qty] of flipGoodsTotals.entries()) {
      bonusGoods[String(mid)] = _grant_loot_bonus_goods(conn, playerId, mid, qty, ctx);
    }
    updated = get_treasure_debris_avatar_map(
      conn,
      playerId,
      grantedShards.length > 0 ? grantedShards : targetShards,
    );
    value = {
      LastTreasureModelId: lastAttemptedShard,
      TotalLootCount: actualRuns,
      LootInfo: lootInfo,
      ChoiceGameResource: onekeyChoices,
      BaseGameResource: [
        {
          PlayerAttr: [
            { ResourceTypeSub: 1112, Num: wonRuns > 0 ? goldPerRun : 0 },
            { ResourceTypeSub: 1101, Num: wonRuns > 0 ? expPerRun : 0 },
          ],
        },
      ],
    };
  }

  const goldGain = goldPerRun * wonRuns + extraGoldFromFlips;
  const expGain = expPerRun * wonRuns + extraHeroExpFromFlips;
  const newGold = _player_value(conn, playerId, "gold") + goldGain;
  const newHexp = _player_value(conn, playerId, "hero_exp") + expGain;
  _player_update(conn, playerId, "gold", newGold);
  _player_update(conn, playerId, "hero_exp", newHexp);

  const newSta = unlimited ? unlimitedValue : Math.max(0, stamina - 2 * actualRuns);
  _player_update(conn, playerId, "sta", newSta);
  const lvAv = wonRuns > 0 ? _level_up(conn, playerId, 25 * wonRuns, ctx || {}) : {};

  const avatar = {
    TreasureDebrisInfo: updated,
    Gold: newGold,
    HeroEXP: newHexp,
    STA: newSta,
    ...lvAv,
  };
  if (Object.keys(bonusGoods).length > 0) {
    avatar.GoodsInfo = bonusGoods;
  }
  if (bonusTreasures.length > 0) {
    avatar.TreasureInfo = bonusTreasures;
  }
  return [value, avatar];
}
