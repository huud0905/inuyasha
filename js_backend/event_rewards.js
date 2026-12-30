import * as mp from "./multiplayer_store.js";
import { EVENT_REWARD_TABLES } from "./event_reward_defaults.js";
import { SERVER_REWARD_DEFAULTS } from "./event_reward_server_defaults.js";

const STATE_KEY = "event_reward_overrides";
const SCHEDULE_KEY = "event_reward_schedule";
const PHASE_STATE_KEY = "admin_event_phase_rewards";
const MAX_ROWS = 200;
const MAX_BYTES = 100_000;
const PHASE_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
const PHASE_CACHE_MAX_ENTRIES = 200;

export const EVENT_TABLES_BY_SUB = Object.freeze({
  4401: Object.freeze(["charge.single"]),
  6302: Object.freeze(["charge.single"]),
  6402: Object.freeze(["charge.single"]),
  4402: Object.freeze(["charge.total"]),
  6301: Object.freeze(["charge.total"]),
  6401: Object.freeze(["charge.total"]),
  4403: Object.freeze(["charge.use"]),
  6309: Object.freeze(["charge.use"]),
  6409: Object.freeze(["charge.use"]),
  4405: Object.freeze(["charge.days"]),
  4409: Object.freeze(["hopetree.days"]),
  4410: Object.freeze(["xssb.credit", "xssb.rank"]),
  4412: Object.freeze(["wheel.normal", "wheel.senior", "wheel.rankreturn"]),
  6304: Object.freeze(["wheel.normal", "wheel.senior", "wheel.rankreturn"]),
  6404: Object.freeze(["wheel.normal", "wheel.senior", "wheel.rankreturn"]),
  4421: Object.freeze(["rank.charge"]),
  4422: Object.freeze(["rank.use"]),
  4426: Object.freeze(["egg.pool"]),
  6306: Object.freeze(["egg.pool"]),
  6406: Object.freeze(["egg.pool"]),
  4427: Object.freeze(["charge.accumdays"]),
  6308: Object.freeze(["charge.accumdays"]),
  6408: Object.freeze(["charge.accumdays"]),
  4428: Object.freeze(["chargescore.rank"]),
  6311: Object.freeze(["chargescore.rank"]),
  6411: Object.freeze(["chargescore.rank"]),
  4430: Object.freeze(["chargescore.rank"]),
  6313: Object.freeze(["chargescore.rank"]),
  6413: Object.freeze(["chargescore.rank"]),
  4432: Object.freeze(["tree.show", "tree.milestones", "tree.pool"]),
  6305: Object.freeze(["tree.show", "tree.milestones", "tree.pool"]),
  6405: Object.freeze(["tree.show", "tree.milestones", "tree.pool"]),
  4431: Object.freeze(["boss.drop"]),
  4433: Object.freeze(["stage.drop"]),
  4700: Object.freeze(["critical.tasks", "noel.lamps"]),
  6800: Object.freeze(["spike.shop"]),
  8500: Object.freeze(["palace.shop"]),
  10101: Object.freeze(["millionaire.lattice", "millionaire.circle"]),
  12100: Object.freeze(["skinspin.pool", "skinspin.price"]),
  11201: Object.freeze(["score.rank", "score.box", "score.total"]),
  4407: Object.freeze(["charge.double"]),
  4429: Object.freeze(["charge.gift"]),
  6314: Object.freeze(["charge.gift"]),
  6414: Object.freeze(["charge.gift"]),
  4406: Object.freeze(["limit.exchange"]),
  6303: Object.freeze(["limit.exchange"]),
  6403: Object.freeze(["limit.exchange"]),
});

const _subsByTable = {};
for (const [subStr, keys] of Object.entries(EVENT_TABLES_BY_SUB)) {
  const sub = Number(subStr);
  for (const tableKey of keys) {
    if (!_subsByTable[tableKey]) _subsByTable[tableKey] = [];
    if (!_subsByTable[tableKey].includes(sub)) _subsByTable[tableKey].push(sub);
  }
}
for (const tableKey of Object.keys(_subsByTable)) {
  Object.freeze(_subsByTable[tableKey]);
}
export const EVENT_SUBS_BY_TABLE = Object.freeze(_subsByTable);

const _phaseRewardCache = new Map();
const REWARD_STRING = /^\d{3,5},\d+,\d+(?:\|\|\d{3,5},\d+,\d+)*(?![\s\S])/;
const MIRRORS = new Set(["HeroModelId", "EquipModelId", "TreasureModelId", "GoodsModelId"]);
const RUNTIME_FIELDS = new Set(["EndDate", "IsReceive"]);
const COUNT_FIELDS = new Set(["Count", "count", "Num", "Diamond", "BuyNum", "NeedNum", "NeedSpend"]);
const NONEMPTY_TABLES = new Set([
  "wheel.normal", "wheel.senior", "tree.pool", "tree.milestones", "egg.pool", "wechat.sign", "skinspin.pool",
]);

function toInt(value, fallback) {
  try {
    const number = Number(value);
    return Number.isFinite(number) ? Math.trunc(number) : fallback;
  } catch {
    return fallback;
  }
}

function _resource(resource_type, count, model_id = 0) {
  return { ResourceTypeSub: resource_type, ModelId: model_id, Count: count };
}

function _reward_entry(resource_type = 1112, amount = 1000, model_id = 0) {
  const rts = toInt(resource_type, 1112);
  const mid = toInt(model_id, 0);
  const entry = { ResourceTypeSub: rts, ModelId: mid, Num: amount };
  if (rts === 1201) entry.HeroModelId = mid;
  else if (rts >= 1301 && rts <= 1304) entry.EquipModelId = mid;
  else if (rts >= 1401 && rts <= 1402) entry.TreasureModelId = mid;
  else if (rts >= 1500) entry.GoodsModelId = mid;
  return entry;
}

function adminHelpers() {
  return { _reward_entry, _resource, dailyNeedNum: 6, now: Math.floor(Date.now() / 1000) };
}

function tableSpec(key) {
  if (typeof key !== "string" || !Object.hasOwn(EVENT_REWARD_TABLES, key)) {
    throw new RangeError("Bảng phần thưởng không tồn tại");
  }
  return EVENT_REWARD_TABLES[key];
}

function loadRawOverrides(conn) {
  return mp.loadSharedState(conn, mp.GLOBAL_SCOPE, STATE_KEY, () => ({}));
}

function loadOverrides(conn) {
  applyDueRewardSchedules(conn);
  return loadRawOverrides(conn);
}

export function listRewardSchedules(conn) {
  return mp.loadSharedState(conn, mp.GLOBAL_SCOPE, SCHEDULE_KEY, () => []);
}

export function scheduleRewardTable(conn, key, value, atSec, reset = false) {
  tableSpec(key); // báo lỗi nếu bảng không có
  const created = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(atSec) || atSec <= created + 30 || atSec >= created + 90 * 86400) {
    throw new RangeError("Thời điểm áp dụng phải cách hiện tại hơn 30 giây và dưới 90 ngày");
  }

  const schedules = listRewardSchedules(conn).filter((item) => item.id !== `${key}@${atSec}`);
  if (schedules.length >= 50) throw new RangeError("Chỉ được có tối đa 50 lịch chờ áp dụng");

  const entry = { id: `${key}@${atSec}`, key, at: atSec, created };
  if (reset) {
    entry.reset = true;
  } else {
    const defaultValue = defaultTableValue(key);
    entry.value = normalizeOverride(key, value, defaultValue);
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, SCHEDULE_KEY, [...schedules, entry]);
  return entry;
}

export function cancelRewardSchedule(conn, id) {
  const schedules = listRewardSchedules(conn);
  const remaining = schedules.filter((entry) => entry.id !== id);
  if (remaining.length === schedules.length) return false;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, SCHEDULE_KEY, remaining);
  return true;
}

export function applyDueRewardSchedules(conn) {
  const schedules = listRewardSchedules(conn);
  if (!schedules.length) return;
  const now = Math.floor(Date.now() / 1000);
  const due = schedules.filter((entry) => entry.at <= now).sort((a, b) => a.at - b.at);
  if (!due.length) return;

  const overrides = loadRawOverrides(conn);
  let applied = false;
  for (const entry of due) {
    try {
      tableSpec(entry.key); // báo lỗi nếu bảng không có
      const storedKey = ovKey(entry.key, UNIFIED_SERVER_ID); // bảng quà chung nằm ở khoá của máy chủ chuẩn, ghi khoá cũ thì tới giờ quà không đổi
      if (entry.reset === true) {
        delete overrides[storedKey];
      } else {
        const defaultValue = defaultTableValue(entry.key);
        overrides[storedKey] = normalizeOverride(entry.key, entry.value, defaultValue);
      }
      applied = true;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }

  if (applied) mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE_KEY, overrides);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, SCHEDULE_KEY, schedules.filter((entry) => entry.at > now));
}

function plainObject(value) {
  return value !== null && typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function entryWithNum(value) {
  return plainObject(value) && Object.hasOwn(value, "ResourceTypeSub") && Object.hasOwn(value, "Num");
}

function shape(value) {
  if (Array.isArray(value)) {
    return ["array", [...new Set(value.map((row) => JSON.stringify(shape(row))))].sort()];
  }
  if (plainObject(value)) {
    const fields = Object.keys(value).filter((key) => !entryWithNum(value) || !MIRRORS.has(key));
    return ["object", fields.sort().map((key) => [key, shape(value[key])])];
  }
  return [typeof value];
}

function requireCount(value, path) {
  if (!Number.isInteger(value) || value < 1 || value > 1e12) {
    throw new RangeError(`${path}: số lượng phải là số nguyên từ 1 đến 1.000.000.000.000`);
  }
}

function parseRewardString(value, path) {
  if (!REWARD_STRING.test(value)) {
    throw new RangeError(`${path}: chuỗi phần thưởng sai định dạng`);
  }
  return value.split("||").map((item) => {
    const [type, id, count] = item.split(",").map(Number);
    requireCount(count, path);
    if (!Number.isSafeInteger(id)) throw new RangeError(`${path}: mã vật phẩm không hợp lệ`);
    return _reward_entry(type, count, id);
  });
}

function matchingRow(value, template) {
  if (!plainObject(value)) return undefined;
  for (const field of ["Id", "ID", "Days", "BufId"]) {
    if (Object.hasOwn(value, field)) {
      return template.find((row) => plainObject(row) && row[field] === value[field]);
    }
  }
  return undefined;
}

function normalize(value, template, key, path, budget, runtime = template, field = "") {
  const badShape = () => new RangeError(`${path}: cấu trúc hoặc kiểu dữ liệu không khớp bảng mặc định`);
  if (Array.isArray(template)) {
    if (!Array.isArray(value)) throw badShape();
    budget.rows += value.length;
    if (budget.rows > MAX_ROWS) throw new RangeError(`Bảng vượt quá ${MAX_ROWS} dòng`);
    if (value.length === 0 && path === key && NONEMPTY_TABLES.has(key)) {
      throw new RangeError(`${path}: bảng phải có ít nhất một dòng`);
    }
    const shapes = template.map((row) => JSON.stringify(shape(row)));
    const homogeneous = template.length > 0 && shapes.every((row) => row === shapes[0]);
    if (!homogeneous && value.length !== template.length) throw badShape();
    const rows = value.map((row, index) => {
      const reference = homogeneous ? template[0] : template[index];
      const runtimeRows = Array.isArray(runtime) ? runtime : template;
      const sameId = matchingRow(row, runtimeRows) ?? matchingRow(row, template);
      return normalize(row, reference, key, `${path}[${index}]`, budget,
        sameId ?? runtimeRows[index] ?? reference);
    });
    if (path === key && (key === "tree.pool" || key === "egg.pool") &&
        !Number.isFinite(rows.reduce((sum, row) => sum + row.weight, 0))) {
      throw new RangeError(`${path}: tổng trọng số vượt giới hạn`);
    }
    // Vòng Quay Skin: đúng một skin, còn lại là quà mồi (vật phẩm, mảnh skin, Vàng), không nhận Kim Cương
    if (path === key && key === "skinspin.pool") {
      let skins = 0;
      for (const row of rows) {
        if (/^(1901,1901\d{4}|2901,2901\d{4}),/.test(row.Res)) {
          skins += 1;
          if (!row.Res.endsWith(",1") || row.Res.includes("||")) throw new RangeError(`${path}: skin chỉ để số lượng 1`);
        } else if (!/^(1112,0|(16\d\d|1508),\2\d{4}),[1-9]\d{0,8}$/.test(row.Res)) {
          throw new RangeError(`${path}: quà mồi chỉ nhận một vật phẩm, mảnh skin hoặc Vàng, không nhận Kim Cương`);
        }
        if (!Number.isInteger(row.Tier) || row.Tier < 1 || row.Tier > 5) throw new RangeError(`${path}: Bậc là số từ 1 đến 5`);
        if (!Number.isInteger(row.Weight) || row.Weight < 1 || row.Weight > 1_000_000) throw new RangeError(`${path}: Trọng số là số nguyên từ 1 đến 1.000.000`);
      }
      if (skins !== 1) throw new RangeError(`${path}: phải có đúng một skin, đang có ${skins}`);
    }
    if (path === key && key === "skinspin.price") {
      if (rows.map((row) => row.Times).sort((a, b) => a - b).join() !== "1,10") throw new RangeError(`${path}: phải có đúng hai dòng, Times 1 và Times 10`);
      for (const row of rows) requireCount(row.Price, path);
    }
    // Bảng rơi đồ: chỉ nhận vật phẩm, không nhận Kim Cương, Vàng hay tướng
    if (path === key && (key === "boss.drop" || key === "stage.drop")) {
      for (const row of rows) {
        if (!(row.Rate > 0 && row.Rate <= 100)) throw new RangeError(`${path}: tỉ lệ rơi phải trên 0 và không quá 100 (%)`);
        if (!String(row.GetResource).split("||").every((one) => /^16\d\d,16\d{6},[1-9]\d{0,4}$/.test(one))) {
          throw new RangeError(`${path}: chỉ được dùng vật phẩm mã 16xx, không dùng Kim Cương hay Vàng`);
        }
      }
    }
    return rows;
  }

  if (plainObject(template)) {
    if (!plainObject(value)) throw badShape();
    // Kiểm tra cấu trúc bảng charge.accumdays linh hoạt từ 1 đến 31 ngày liên tiếp
    if (path === key && key === "charge.accumdays") {
      const days = Object.keys(value).map(Number).sort((a, b) => a - b);
      if (days.length === 0 || days.length > 31 || days.some((d, i) => d !== i + 1)) {
        throw new RangeError(`${path}: các ngày phải liền nhau từ ngày 1, tối đa 31 ngày`);
      }
      if (days.some((d) => !Array.isArray(value[String(d)]) || value[String(d)].length === 0)) {
        throw new RangeError(`${path}: mỗi ngày phải có ít nhất một món`);
      }
      const sample = Object.values(template)[0];
      template = Object.fromEntries(days.map((d) => [String(d), template[d] ?? sample]));
    }
    const fields = Object.keys(template).filter((name) => !entryWithNum(template) || !MIRRORS.has(name));
    if (path === key) {
      budget.rows += fields.length;
      if (budget.rows > MAX_ROWS) throw new RangeError(`Bảng vượt quá ${MAX_ROWS} dòng`);
    }
    for (const name of Object.keys(value)) {
      if (entryWithNum(template) && MIRRORS.has(name)) {
        if (typeof value[name] !== "number" || !Number.isFinite(value[name])) throw badShape();
      } else if (!fields.includes(name)) {
        throw new RangeError(`${path}.${name}: trường không hợp lệ`);
      }
    }
    const row = Object.fromEntries(fields.map((name) => {
      if (!Object.hasOwn(value, name)) throw new RangeError(`${path}.${name}: thiếu trường bắt buộc`);
      if (key === "success.tasks" && /^success\.tasks\[\d+\]$/.test(path) &&
          (name === "Num" || name === "Status")) {
        return [name, runtime?.[name] ?? template[name]];
      }
      const normalized = normalize(value[name], template[name], key, `${path}.${name}`, budget,
        runtime?.[name], name);
      return [name, RUNTIME_FIELDS.has(name) ? (runtime?.[name] ?? template[name]) : normalized];
    }));
    if (Object.hasOwn(row, "ResourceTypeSub")) {
      if (!Number.isSafeInteger(row.ResourceTypeSub) || row.ResourceTypeSub < 100 ||
          row.ResourceTypeSub > 99999 || !Number.isSafeInteger(row.ModelId) || row.ModelId < 0) {
        throw new RangeError(`${path}: loại tài nguyên hoặc mã vật phẩm không hợp lệ`);
      }
      if (entryWithNum(row)) {
        const entry = _reward_entry(row.ResourceTypeSub, row.Num, row.ModelId);
        if (Object.hasOwn(row, "Count")) return { ...row, ...entry, Count: entry.Num };
        return { ...row, ...entry };
      }
      return _resource(row.ResourceTypeSub, row.Count, row.ModelId);
    }
    return row;
  }

  if (typeof value !== typeof template) throw badShape();
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw badShape();
    if (COUNT_FIELDS.has(field) || key === "lvplan.diamonds" || key === "trial.diamonds") {
      requireCount(value, path);
    }
    if (field === "weight" && value <= 0) throw new RangeError(`${path}: trọng số phải lớn hơn 0`);
  }
  if (typeof value === "string" && REWARD_STRING.test(template)) parseRewardString(value, path);
  return value;
}

function checkSize(value) {
  const json = JSON.stringify(value);
  if (typeof json !== "string" || new TextEncoder().encode(json).length >= MAX_BYTES) {
    throw new RangeError("Bảng phần thưởng phải có kích thước dưới 100 KB");
  }
}

function adminValue(key, value) {
  if (key !== "hopetree.days") return structuredClone(value);
  return value.map(({ grant, ...row }) => structuredClone(row));
}

function normalizeOverride(key, value, defaultValue) {
  checkSize(value);
  const normalized = normalize(value, defaultValue, key, key, { rows: 0 });
  checkSize(normalized);
  return normalized;
}

// Quà sự kiện dùng CHUNG một bảng cho mọi máy chủ (bảng của máy chủ 1 là chuẩn); mọi serverId truyền vào đều quy về đây.
const UNIFIED_SERVER_ID = 1;

function ovKey(key, sid) {
  const n = Math.trunc(Number(sid) || 0);
  return n > 0 ? `${key}@s${n}` : key;
}

function currentValue(key, overrides, defaultValue, storedKey = key) {
  if (Object.hasOwn(overrides, storedKey)) {
    try {
      return { overridden: true, value: normalizeOverride(key, overrides[storedKey], defaultValue) };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return { overridden: false, value: structuredClone(defaultValue) };
}

function _phaseDateToSec(str) {
  if (!str || typeof str !== "string") return 0;
  const s = str.trim().replace(" ", "T");
  if (!s) return 0;
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s);
  const ms = Date.parse(hasTz ? s : `${s}+07:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

function _setPhaseCache(cacheKey, value) {
  if (_phaseRewardCache.size >= PHASE_CACHE_MAX_ENTRIES) {
    _phaseRewardCache.clear();
  }
  _phaseRewardCache.set(cacheKey, value);
}

function loadPhaseRewards(conn) {
  if (!conn) return {};
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, PHASE_STATE_KEY, () => ({}));
  return plainObject(raw) ? raw : {};
}

function savePhaseRewards(conn, data) {
  const json = JSON.stringify(data);
  if (typeof json !== "string" || new TextEncoder().encode(json).length >= PHASE_MAX_TOTAL_BYTES) {
    throw new RangeError("Tổng dữ liệu quà riêng theo đợt vượt quá giới hạn 2 MB");
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, PHASE_STATE_KEY, data);
  _phaseRewardCache.clear();
}

function defaultTableValue(key, serverId = 0, helpers = adminHelpers()) {
  serverId = UNIFIED_SERVER_ID;
  const spec = tableSpec(key);
  const sid = Math.max(0, toInt(serverId, 0));
  const serverTable = sid > 0 ? SERVER_REWARD_DEFAULTS[String(sid)]?.[key] : undefined;
  return serverTable === undefined
    ? adminValue(key, spec.build(helpers))
    : structuredClone(serverTable);
}

function inheritedTableValue(key, overrides, defaultValue, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  const sid = Math.max(0, toInt(serverId, 0));
  const storedKey = ovKey(key, sid);
  const serverTable = sid > 0 ? SERVER_REWARD_DEFAULTS[String(sid)]?.[key] : undefined;
  const hasServerOverride = sid > 0 && Object.hasOwn(overrides, storedKey);
  if (!hasServerOverride && serverTable !== undefined) {
    return structuredClone(serverTable);
  }
  return currentValue(key, overrides, defaultValue, hasServerOverride ? storedKey : key).value;
}

function describe(key, spec, overrides, helpers, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  const serverTable = serverId > 0 ? SERVER_REWARD_DEFAULTS[String(serverId)]?.[key] : undefined;
  const defaultValue = serverTable === undefined
    ? adminValue(key, spec.build(helpers))
    : structuredClone(serverTable);
  return {
    key,
    label: spec.label,
    group: spec.group,
    ...currentValue(key, overrides, defaultValue, ovKey(key, serverId)),
    defaultValue,
  };
}

export function activePhaseRewardValue(conn, key, serverId = 0, nowSec = null) {
  serverId = UNIFIED_SERVER_ID;
  const subs = EVENT_SUBS_BY_TABLE[key];
  if (!conn || !subs || !subs.length || !Object.hasOwn(EVENT_REWARD_TABLES, key)) {
    return undefined;
  }
  const sid = Math.max(0, toInt(serverId, 0));
  const now = nowSec === null || nowSec === undefined
    ? Math.floor(Date.now() / 1000)
    : toInt(nowSec, Math.floor(Date.now() / 1000));
  const cacheable = nowSec === null || nowSec === undefined;
  const cacheKey = cacheable ? `${mp.getGlobalVersion()}:${Math.floor(now / 15)}:${key}:s${sid}` : "";
  if (cacheable && _phaseRewardCache.has(cacheKey)) {
    const cached = _phaseRewardCache.get(cacheKey);
    return cached === undefined ? undefined : structuredClone(cached);
  }

  const phaseRewards = loadPhaseRewards(conn);
  if (Object.keys(phaseRewards).length === 0) {
    if (cacheable) _setPhaseCache(cacheKey, undefined);
    return undefined;
  }

  const eventsState = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_events", () => ({}));
  const eventsList = Array.isArray(eventsState?.list) ? eventsState.list : [];
  const matches = [];
  for (const row of eventsList) {
    if (!row || row.enabled !== true) continue;
    const sub = toInt(row.moduleSub, 0);
    if (!subs.includes(sub)) continue;
    const rowSid = Math.max(0, toInt(row.serverId, 0));
    if (rowSid !== 0 && rowSid !== sid) continue;
    const startTs = _phaseDateToSec(row.startDate);
    const endTs = _phaseDateToSec(row.endDate);
    if (startTs <= 0 || endTs <= 0 || now < startTs || now > endTs) continue;
    matches.push({ row, rowSid, startTs });
  }

  let result;
  if (matches.length > 0) {
    matches.sort((a, b) => {
      const aSpec = a.rowSid > 0 ? 1 : 0;
      const bSpec = b.rowSid > 0 ? 1 : 0;
      if (bSpec !== aSpec) return bSpec - aSpec;
      const aPhase = toInt(a.row.phaseNo, 0);
      const bPhase = toInt(b.row.phaseNo, 0);
      if (bPhase !== aPhase) return bPhase - aPhase;
      return b.startTs - a.startTs;
    });
    const winner = matches[0].row;
    const rowId = typeof winner.id === "string" ? winner.id : String(winner.id || "");
    const rowMap = rowId && plainObject(phaseRewards[rowId]) ? phaseRewards[rowId] : null;
    if (rowMap && Object.hasOwn(rowMap, key)) {
      try {
        const defaultValue = defaultTableValue(key, sid);
        result = normalizeOverride(key, rowMap[key], defaultValue);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        result = undefined;
      }
    }
  }

  if (cacheable) _setPhaseCache(cacheKey, result);
  return result === undefined ? undefined : structuredClone(result);
}

// Lấy thời gian bắt đầu của giai đoạn sự kiện Nhân Đôi Kim Cương (moduleSub 4407) đang chạy
export function doublePhaseStart(conn, nowSec = Math.floor(Date.now() / 1000)) {
  if (!conn) return 0;
  const eventsState = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_events", () => ({}));
  const eventsList = Array.isArray(eventsState?.list) ? eventsState.list : [];
  let maxStart = 0;
  for (const row of eventsList) {
    if (!row || row.enabled !== true) continue;
    if (toInt(row.moduleSub, 0) !== 4407) continue;
    const startTs = _phaseDateToSec(row.startDate);
    const endTs = _phaseDateToSec(row.endDate);
    if (startTs <= 0 || endTs <= 0 || nowSec < startTs || nowSec > endTs) continue;
    if (startTs > maxStart) {
      maxStart = startTs;
    }
  }
  return maxStart;
}

export function firstDoubleBonus(conn, chargePoint, baseDiamond, serverId = 0) {
  try {
    const rows = rewardTable(conn, "charge.double", {}, serverId);
    const row = (Array.isArray(rows) ? rows : []).find((r) => Number(r?.Id) === Number(chargePoint));
    const bonus = Number(row?.BonusDiamond);
    return Number.isFinite(bonus) ? Math.max(0, Math.trunc(bonus)) : baseDiamond;
  } catch {
    return baseDiamond;
  }
}

export function rewardTable(conn, key, helpers, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  const phaseVal = activePhaseRewardValue(conn, key, serverId);
  if (phaseVal !== undefined) {
    if (key !== "hopetree.days") return phaseVal;
    return phaseVal.map((row) => ({ ...row, grant: parseRewardString(row.ResourceList, "ResourceList") }));
  }
  const overrides = loadOverrides(conn);
  const storedKey = ovKey(key, serverId);
  const serverTable = SERVER_REWARD_DEFAULTS[String(Number(serverId) || 0)]?.[key];
  const hasServerOverride = serverId > 0 && Object.hasOwn(overrides, storedKey);
  if (!hasServerOverride && serverTable) return structuredClone(serverTable);
  const defaultValue = serverTable ?? adminValue(key, tableSpec(key).build(helpers));
  const value = currentValue(key, overrides, defaultValue, hasServerOverride ? storedKey : key).value;
  if (key !== "hopetree.days") return value;
  return value.map((row) => ({
    ...row,
    grant: parseRewardString(row.ResourceList, "ResourceList"),
  }));
}

export function listRewardTables(conn, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  const overrides = loadOverrides(conn);
  const helpers = adminHelpers();
  return Object.entries(EVENT_REWARD_TABLES).map(([key, spec]) => describe(key, spec, overrides, helpers, serverId));
}

export function saveRewardTable(conn, key, value, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  const spec = tableSpec(key);
  const serverTable = serverId > 0 ? SERVER_REWARD_DEFAULTS[String(serverId)]?.[key] : undefined;
  const defaultValue = serverTable === undefined
    ? adminValue(key, spec.build(adminHelpers()))
    : structuredClone(serverTable);
  const normalized = normalizeOverride(key, value, defaultValue);
  const overrides = { ...loadOverrides(conn), [ovKey(key, serverId)]: normalized };
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE_KEY, overrides);
  return { key, label: spec.label, group: spec.group, overridden: true, value: normalized, defaultValue, serverId };
}

export function resetRewardTable(conn, key, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  const spec = tableSpec(key);
  const overrides = { ...loadOverrides(conn) };
  delete overrides[ovKey(key, serverId)];
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE_KEY, overrides);
  return describe(key, spec, overrides, adminHelpers(), serverId);
}

export function listPhaseRewardTables(conn, eventRow, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  if (!eventRow || typeof eventRow !== "object") return [];
  const sub = toInt(eventRow.moduleSub, 0);
  const tableKeys = EVENT_TABLES_BY_SUB[sub];
  if (!tableKeys || !tableKeys.length) return [];
  const sid = Math.max(0, toInt(serverId, 0));
  const overrides = loadOverrides(conn);
  const phaseRewards = loadPhaseRewards(conn);
  const eid = typeof eventRow.id === "string" ? eventRow.id : String(eventRow.id || "");
  const rowMap = eid && plainObject(phaseRewards[eid]) ? phaseRewards[eid] : null;
  const helpers = adminHelpers();

  const result = [];
  for (const key of tableKeys) {
    const spec = EVENT_REWARD_TABLES[key];
    if (!spec) continue;
    const defaultValue = defaultTableValue(key, sid, helpers);
    const inherited = inheritedTableValue(key, overrides, defaultValue, sid);
    let overridden = false;
    let value = structuredClone(inherited);
    if (rowMap && Object.hasOwn(rowMap, key)) {
      try {
        value = normalizeOverride(key, rowMap[key], defaultValue);
        overridden = true;
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
      }
    }
    result.push({
      key,
      label: spec.label,
      group: spec.group,
      overridden,
      value,
      defaultValue,
      inherited,
    });
  }
  return result;
}

export function savePhaseRewardTable(conn, eventId, key, value, defaultValueBasis = 0) {
  const eid = typeof eventId === "string" ? eventId.trim() : "";
  if (!eid) throw new RangeError("Thiếu mã đợt sự kiện (eventId)");
  const spec = tableSpec(key);
  const sid = typeof defaultValueBasis === "number" ? Math.max(0, toInt(defaultValueBasis, 0)) : 0;
  const defaultValue = defaultValueBasis === undefined || defaultValueBasis === null || typeof defaultValueBasis === "number"
    ? defaultTableValue(key, sid)
    : defaultValueBasis;
  const normalized = normalizeOverride(key, value, defaultValue);
  const phaseRewards = { ...loadPhaseRewards(conn) };
  const prevRow = plainObject(phaseRewards[eid]) ? phaseRewards[eid] : {};
  phaseRewards[eid] = { ...prevRow, [key]: normalized };
  savePhaseRewards(conn, phaseRewards);
  const overrides = loadOverrides(conn);
  const inherited = inheritedTableValue(key, overrides, defaultValue, sid);
  return {
    key,
    label: spec.label,
    group: spec.group,
    overridden: true,
    value: normalized,
    defaultValue,
    inherited,
    eventId: eid,
  };
}

export function resetPhaseRewardTable(conn, eventId, key, serverId = 0) {
  serverId = UNIFIED_SERVER_ID;
  const eid = typeof eventId === "string" ? eventId.trim() : "";
  if (!eid) throw new RangeError("Thiếu mã đợt sự kiện (eventId)");
  const spec = tableSpec(key);
  const sid = Math.max(0, toInt(serverId, 0));
  const phaseRewards = { ...loadPhaseRewards(conn) };
  if (plainObject(phaseRewards[eid]) && Object.hasOwn(phaseRewards[eid], key)) {
    const nextRow = { ...phaseRewards[eid] };
    delete nextRow[key];
    if (Object.keys(nextRow).length > 0) {
      phaseRewards[eid] = nextRow;
    } else {
      delete phaseRewards[eid];
    }
    savePhaseRewards(conn, phaseRewards);
  }
  const defaultValue = defaultTableValue(key, sid);
  const overrides = loadOverrides(conn);
  const inherited = inheritedTableValue(key, overrides, defaultValue, sid);
  return {
    key,
    label: spec.label,
    group: spec.group,
    overridden: false,
    value: structuredClone(inherited),
    defaultValue,
    inherited,
    eventId: eid,
  };
}

export function copyPhaseRewards(conn, fromEventId, toEventId) {
  const fromId = typeof fromEventId === "string" ? fromEventId.trim() : "";
  const toId = typeof toEventId === "string" ? toEventId.trim() : "";
  if (!fromId || !toId) throw new RangeError("Thiếu mã đợt nguồn hoặc đợt đích");
  if (fromId === toId) return 0;
  const phaseRewards = { ...loadPhaseRewards(conn) };
  const src = plainObject(phaseRewards[fromId]) ? phaseRewards[fromId] : null;
  if (!src) return 0;
  const validKeys = Object.keys(src).filter((k) => Object.hasOwn(EVENT_REWARD_TABLES, k));
  if (!validKeys.length) return 0;
  const cloned = {};
  for (const k of validKeys) {
    cloned[k] = structuredClone(src[k]);
  }
  phaseRewards[toId] = cloned;
  savePhaseRewards(conn, phaseRewards);
  return validKeys.length;
}

export function clearPhaseRewards(conn, eventIds) {
  const rawIds = Array.isArray(eventIds) ? eventIds : (typeof eventIds === "string" ? [eventIds] : []);
  const idSet = new Set(rawIds.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean));
  if (idSet.size === 0) return 0;
  const phaseRewards = { ...loadPhaseRewards(conn) };
  let cleared = 0;
  let changed = false;
  for (const id of idSet) {
    if (Object.hasOwn(phaseRewards, id)) {
      const prev = phaseRewards[id];
      cleared += plainObject(prev) ? Math.max(1, Object.keys(prev).length) : 1;
      delete phaseRewards[id];
      changed = true;
    }
  }
  if (changed) savePhaseRewards(conn, phaseRewards);
  return cleared;
}

export function listPhaseRewardKeys(conn) {
  const phaseRewards = loadPhaseRewards(conn);
  const out = {};
  for (const [eid, row] of Object.entries(phaseRewards)) {
    if (!plainObject(row)) continue;
    const keys = Object.keys(row).filter((k) => Object.hasOwn(EVENT_REWARD_TABLES, k));
    if (keys.length > 0) out[eid] = keys;
  }
  return out;
}

export function copyServerRewardOverrides(conn, fromServerId, toServerIds, keys = null) {
  if (!Number.isInteger(fromServerId) || fromServerId < 0 || fromServerId > 3) {
    throw new RangeError("Mã máy chủ nguồn không hợp lệ (chỉ hỗ trợ 0..3)");
  }
  if (!Array.isArray(toServerIds)) {
    throw new RangeError("Danh sách máy chủ đích không hợp lệ");
  }
  for (const sid of toServerIds) {
    if (!Number.isInteger(sid) || sid < 0 || sid > 3) {
      throw new RangeError("Mã máy chủ đích không hợp lệ (chỉ hỗ trợ 0..3)");
    }
  }
  const targets = [...new Set(toServerIds)].filter((sid) => sid !== fromServerId);
  if (!targets.length) return { copied: 0, reset: 0, servers: [] };

  let targetKeys;
  if (keys !== null && keys !== undefined) {
    if (!Array.isArray(keys)) throw new RangeError("Danh sách bảng phần thưởng không hợp lệ");
    for (const k of keys) tableSpec(k);
    targetKeys = [...new Set(keys)];
  } else {
    targetKeys = Object.keys(EVENT_REWARD_TABLES);
  }

  const sourceOverrides = loadOverrides(conn);
  const overrides = { ...sourceOverrides };
  let copied = 0;
  let reset = 0;
  let changed = false;
  for (const key of targetKeys) {
    const srcKey = ovKey(key, fromServerId);
    const hasStored = Object.hasOwn(sourceOverrides, srcKey);
    const serverDefault = fromServerId > 0 ? SERVER_REWARD_DEFAULTS[String(fromServerId)]?.[key] : undefined;
    let hasEffective = false;
    let effectiveValue;
    if (hasStored) {
      hasEffective = true;
      effectiveValue = sourceOverrides[srcKey];
    } else if (fromServerId > 0 && serverDefault !== undefined) {
      hasEffective = true;
      effectiveValue = serverDefault;
    } else if (Object.hasOwn(sourceOverrides, key)) {
      hasEffective = true;
      effectiveValue = sourceOverrides[key];
    }

    if (hasEffective) {
      for (const toSid of targets) {
        overrides[ovKey(key, toSid)] = structuredClone(effectiveValue);
        changed = true;
      }
      copied += 1;
    } else {
      let keyReset = false;
      for (const toSid of targets) {
        const dstKey = ovKey(key, toSid);
        if (Object.hasOwn(overrides, dstKey)) {
          delete overrides[dstKey];
          keyReset = true;
          changed = true;
        }
      }
      if (keyReset) {
        reset += 1;
        copied += 1;
      }
    }
  }
  if (changed) {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE_KEY, overrides);
  }
  return { copied, reset, servers: targets };
}