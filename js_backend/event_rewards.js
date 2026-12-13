import * as mp from "./multiplayer_store.js";
import { EVENT_REWARD_TABLES } from "./event_reward_defaults.js";
import { SERVER_REWARD_DEFAULTS } from "./event_reward_server_defaults.js";

const STATE_KEY = "event_reward_overrides";
const SCHEDULE_KEY = "event_reward_schedule";
const MAX_ROWS = 200;
const MAX_BYTES = 100_000;
const REWARD_STRING = /^\d{3,5},\d+,\d+(?:\|\|\d{3,5},\d+,\d+)*(?![\s\S])/;
const MIRRORS = new Set(["HeroModelId", "EquipModelId", "TreasureModelId", "GoodsModelId"]);
const RUNTIME_FIELDS = new Set(["EndDate", "IsReceive"]);
const COUNT_FIELDS = new Set(["Count", "count", "Num", "Diamond", "BuyNum", "NeedNum", "NeedSpend"]);
const NONEMPTY_TABLES = new Set([
  "wheel.normal", "wheel.senior", "tree.pool", "tree.milestones", "egg.pool", "wechat.sign",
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
  const spec = tableSpec(key);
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
    const defaultValue = adminValue(key, spec.build(adminHelpers()));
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
      const spec = tableSpec(entry.key);
      if (entry.reset === true) {
        delete overrides[entry.key];
      } else {
        const defaultValue = adminValue(entry.key, spec.build(adminHelpers()));
        overrides[entry.key] = normalizeOverride(entry.key, entry.value, defaultValue);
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
    return rows;
  }

  if (plainObject(template)) {
    if (!plainObject(value)) throw badShape();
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

function describe(key, spec, overrides, helpers, serverId = 0) {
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

export function rewardTable(conn, key, helpers, serverId = 0) {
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
  const overrides = loadOverrides(conn);
  const helpers = adminHelpers();
  return Object.entries(EVENT_REWARD_TABLES).map(([key, spec]) => describe(key, spec, overrides, helpers, serverId));
}

export function saveRewardTable(conn, key, value, serverId = 0) {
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
  const spec = tableSpec(key);
  const overrides = { ...loadOverrides(conn) };
  delete overrides[ovKey(key, serverId)];
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, STATE_KEY, overrides);
  return describe(key, spec, overrides, adminHelpers(), serverId);
}