/**
 * InuYasha Admin AI Assistant Engine
 * - Dual Provider: Google Gemini API + OpenRouter API with automatic fallback
 * - Strict Read / Write separation:
 *     * Read tools auto-execute safely
 *     * Write tools NEVER auto-execute; they stage a pendingAction for 1-click Admin confirmation
 * - Mandatory Pre-Write Backup Snapshot (fail-closed) persisted to __global__ / Turso before ANY write,
 *   plus 1-click Rollback to restore the exact pre-change state.
 */

import crypto from "node:crypto";
import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import { listRewardTables, saveRewardTable, resetRewardTable } from "./event_rewards.js";

const AI_CONFIG_KEY = "admin_ai_config";
const AI_BACKUPS_KEY = "admin_ai_backups";
const EVENT_REWARD_OVERRIDES_KEY = "event_reward_overrides";
const MAX_AI_BACKUPS = 30;
const PENDING_ACTION_TTL_MS = 15 * 60 * 1000;
const PROVIDER_TIMEOUT_MS = 28000;
const CHAT_TIMEOUT_MS = 80000;
const MODEL_COOLDOWN_MS = 3 * 60 * 1000;
const MODEL_NOT_FOUND_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const MAX_TOOL_ROUNDS = 8;
const modelCooldowns = new Map();
const modelNotFoundCooldowns = new Map();

const DEFAULT_AI_CONFIG = {
  providerMode: "auto", // "auto" (Gemini->OpenRouter) | "auto_or" (OpenRouter->Gemini) | "gemini" | "openrouter"
  geminiModel: "gemini-3.5-flash-lite",
  openrouterModel: "nvidia/nemotron-3-ultra-550b-a55b:free",
  geminiApiKey: "",
  openrouterApiKey: "",
  temperature: 0.3,
  updatedAt: 0,
};

export const AI_MODEL_PRESETS = {
  gemini: [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.6-flash",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemini-helium",
    "gemini-4-helium",
  ],
  openrouter: [
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3.5-lightning:free",
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "meta/muse-ember-1.1:free",
  ],
};

// In-memory staging map for unconfirmed write proposals (short TTL, single-use)
const pendingActions = new Map();
const confirmingActions = new Set();
const MAX_PENDING_ACTIONS = 300;

// Central AI Key Hub cache (allows S2/S3/S4/VPS nodes to pull keys from S1 automatically)
const DEFAULT_AI_HUB_URL = "https://inuyasha-server.onrender.com";
const HUB_CACHE_TTL_MS = 5 * 60 * 1000;
let _hubBundleCache = { fetchedAt: 0, data: null };

function normalizeUrlBase(u) {
  return String(u || "").trim().replace(/\/+$/, "").toLowerCase();
}

function getAiHubUrl() {
  return String(process.env.AI_HUB_URL || DEFAULT_AI_HUB_URL).trim().replace(/\/+$/, "");
}

function isSelfHub(selfOrigin = "") {
  const hubNorm = normalizeUrlBase(getAiHubUrl());
  if (!hubNorm) return true;
  const candidates = [
    process.env.RENDER_EXTERNAL_URL,
    process.env.PUBLIC_API_URL,
    process.env.SELF_API_URL,
    selfOrigin,
  ].map(normalizeUrlBase).filter(Boolean);
  return candidates.some((c) => c === hubNorm);
}

export function clearAiHubCache() {
  _hubBundleCache = { fetchedAt: 0, data: null };
}

function nowTs() {
  return Math.floor(Date.now() / 1000);
}

function prunePendingActions() {
  const now = Date.now();
  for (const [id, item] of pendingActions.entries()) {
    if (!confirmingActions.has(id) && (!item || item.expiresAt <= now)) {
      pendingActions.delete(id);
    }
  }
  if (pendingActions.size > 200) {
    const oldest = [...pendingActions.entries()]
      .filter(([id]) => !confirmingActions.has(id))
      .sort((a, b) => a[1].createdAt - b[1].createdAt);
    for (let i = 0; i < oldest.length - 120; i++) {
      pendingActions.delete(oldest[i][0]);
    }
  }
}

const _prunePendingTimer = setInterval(prunePendingActions, 60_000);
if (typeof _prunePendingTimer.unref === "function") _prunePendingTimer.unref();

function makeShortId(prefix) {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function deepClone(v) {
  if (v === undefined) return undefined;
  return JSON.parse(JSON.stringify(v, (_, value) => {
    if (typeof value !== "bigint") return value;
    const num = Number(value);
    return Number.isSafeInteger(num) ? num : value.toString();
  }));
}

// ---------------------------------------------------------------------------
// 1. Config Management (Admin saved + Render Env fallback)
// ---------------------------------------------------------------------------

function loadRawAiConfig(conn) {
  const stored = conn
    ? mp.loadSharedState(conn, mp.GLOBAL_SCOPE, AI_CONFIG_KEY, () => ({ ...DEFAULT_AI_CONFIG }))
    : { ...DEFAULT_AI_CONFIG };
  const mode = String(stored?.providerMode || DEFAULT_AI_CONFIG.providerMode).trim().toLowerCase();
  const validModes = new Set(["auto", "auto_or", "gemini", "openrouter"]);
  return {
    providerMode: validModes.has(mode) ? mode : "auto",
    geminiModel: String(stored?.geminiModel || process.env.GEMINI_MODEL || DEFAULT_AI_CONFIG.geminiModel).trim().slice(0, 120),
    openrouterModel: String(stored?.openrouterModel || process.env.OPENROUTER_MODEL || DEFAULT_AI_CONFIG.openrouterModel).trim().slice(0, 120),
    geminiApiKey: String(stored?.geminiApiKey || "").trim(),
    openrouterApiKey: String(stored?.openrouterApiKey || "").trim(),
    temperature: Math.max(0, Math.min(1, Number.isFinite(Number(stored?.temperature)) ? Number(stored.temperature) : 0.3)),
    updatedAt: Number(stored?.updatedAt || 0),
  };
}

function resolveEffectiveKeys(rawCfg, hubData = null) {
  const envGemini = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "").trim();
  const envOpenRouter = String(process.env.OPENROUTER_API_KEY || "").trim();
  const hubGemini = String(hubData?.geminiApiKey || "").trim();
  const hubOpenRouter = String(hubData?.openrouterApiKey || "").trim();

  const geminiKey = rawCfg.geminiApiKey || envGemini || hubGemini;
  const openrouterKey = rawCfg.openrouterApiKey || envOpenRouter || hubOpenRouter;
  return {
    geminiKey,
    geminiSource: rawCfg.geminiApiKey ? "admin" : envGemini ? "env" : hubGemini ? "hub" : "none",
    openrouterKey,
    openrouterSource: rawCfg.openrouterApiKey ? "admin" : envOpenRouter ? "env" : hubOpenRouter ? "hub" : "none",
  };
}

export function getInternalHubBundle(conn) {
  const raw = loadRawAiConfig(conn);
  const localKeys = resolveEffectiveKeys(raw, null);
  return {
    providerMode: raw.providerMode,
    geminiModel: raw.geminiModel,
    openrouterModel: raw.openrouterModel,
    temperature: raw.temperature,
    updatedAt: raw.updatedAt,
    geminiApiKey: localKeys.geminiKey,
    openrouterApiKey: localKeys.openrouterKey,
  };
}

async function fetchHubBundleIfNeeded(rawCfg, opts = {}) {
  const localKeys = resolveEffectiveKeys(rawCfg, null);
  if (localKeys.geminiKey && localKeys.openrouterKey) return null;
  if (isSelfHub(opts.selfOrigin || "")) return null;

  const adminSecret = String(process.env.ADMIN_SECRET || process.env.ADMIN_KEY || "").trim();
  if (!adminSecret) return null;

  const now = Date.now();
  if (!opts.forceRefresh && _hubBundleCache.data && now - _hubBundleCache.fetchedAt < HUB_CACHE_TTL_MS) {
    return _hubBundleCache.data;
  }

  const hubUrl = getAiHubUrl();
  try {
    const res = await fetchJsonWithTimeout(
      `${hubUrl}/api/admin/ai/internal-keys`,
      {
        method: "GET",
        headers: {
          "X-Admin-Key": adminSecret,
          "X-AI-Hub-Client": "1",
          "X-AI-Hub-Hop": "1",
        },
      },
      6000
    );
    if (res?.ok && res.bundle && typeof res.bundle === "object") {
      _hubBundleCache = { fetchedAt: Date.now(), data: res.bundle };
      return res.bundle;
    }
  } catch {
    // Hub unreachable; keep stale cache if available
    if (_hubBundleCache.data) return _hubBundleCache.data;
  }
  return null;
}

function mergeWithHubDefaults(rawCfg, hubData) {
  if (!hubData || rawCfg.updatedAt > 0) return rawCfg;
  return {
    ...rawCfg,
    providerMode: hubData.providerMode || rawCfg.providerMode,
    geminiModel: hubData.geminiModel || rawCfg.geminiModel,
    openrouterModel: hubData.openrouterModel || rawCfg.openrouterModel,
    temperature: hubData.temperature !== undefined ? hubData.temperature : rawCfg.temperature,
  };
}

export function getPublicAiConfig(conn, hubData = null) {
  const raw = mergeWithHubDefaults(loadRawAiConfig(conn), hubData);
  const keys = resolveEffectiveKeys(raw, hubData);
  return {
    providerMode: raw.providerMode,
    geminiModel: raw.geminiModel,
    openrouterModel: raw.openrouterModel,
    temperature: raw.temperature,
    updatedAt: raw.updatedAt,
    geminiConfigured: Boolean(keys.geminiKey),
    geminiSource: keys.geminiSource,
    geminiKeyMasked: keys.geminiKey ? admin_engine.maskSecretToken(keys.geminiKey) : "",
    openrouterConfigured: Boolean(keys.openrouterKey),
    openrouterSource: keys.openrouterSource,
    openrouterKeyMasked: keys.openrouterKey ? admin_engine.maskSecretToken(keys.openrouterKey) : "",
    hubUrl: getAiHubUrl(),
    isHubNode: isSelfHub(""),
    presets: AI_MODEL_PRESETS,
  };
}

export async function getPublicAiConfigAsync(conn, opts = {}) {
  const raw = loadRawAiConfig(conn);
  const hubData = await fetchHubBundleIfNeeded(raw, opts);
  const pub = getPublicAiConfig(conn, hubData);
  pub.isHubNode = isSelfHub(opts.selfOrigin || "");
  return pub;
}

export function saveAiConfig(conn, patch = {}) {
  const cur = loadRawAiConfig(conn);
  const modeRaw = String(patch.providerMode ?? cur.providerMode).trim().toLowerCase();
  const validModes = new Set(["auto", "auto_or", "gemini", "openrouter"]);
  const next = {
    providerMode: validModes.has(modeRaw) ? modeRaw : cur.providerMode,
    geminiModel: String(patch.geminiModel ?? cur.geminiModel).trim().slice(0, 120) || DEFAULT_AI_CONFIG.geminiModel,
    openrouterModel: String(patch.openrouterModel ?? cur.openrouterModel).trim().slice(0, 120) || DEFAULT_AI_CONFIG.openrouterModel,
    geminiApiKey: cur.geminiApiKey,
    openrouterApiKey: cur.openrouterApiKey,
    temperature:
      patch.temperature !== undefined
        ? Math.max(0, Math.min(1, Number(patch.temperature) || 0.3))
        : cur.temperature,
    updatedAt: nowTs(),
  };

  if (patch.clearGeminiKey) {
    next.geminiApiKey = "";
  } else if (typeof patch.geminiApiKey === "string" && patch.geminiApiKey.trim()) {
    next.geminiApiKey = patch.geminiApiKey.trim().slice(0, 300);
  }

  if (patch.clearOpenrouterKey) {
    next.openrouterApiKey = "";
  } else if (typeof patch.openrouterApiKey === "string" && patch.openrouterApiKey.trim()) {
    next.openrouterApiKey = patch.openrouterApiKey.trim().slice(0, 300);
  }

  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, AI_CONFIG_KEY, next);
  clearAiHubCache();
  return getPublicAiConfig(conn);
}

// ---------------------------------------------------------------------------
// 2. Pre-Write Backup Store & Rollback Engine (Mandatory before EVERY write)
// ---------------------------------------------------------------------------

function loadAiBackupsRaw(conn) {
  const arr = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, AI_BACKUPS_KEY, () => []);
  return Array.isArray(arr) ? arr : [];
}

function saveAiBackupsRaw(conn, list) {
  const trimmed = (Array.isArray(list) ? list : []).slice(0, MAX_AI_BACKUPS);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, AI_BACKUPS_KEY, trimmed);
  return trimmed;
}

export function listAiBackups(conn, limit = 25) {
  const max = Math.max(1, Math.min(MAX_AI_BACKUPS, Number(limit) || 25));
  return loadAiBackupsRaw(conn)
    .slice(0, max)
    .map((b) => ({
      backupId: b.backupId,
      actionType: b.actionType,
      title: b.title,
      summary: b.summary,
      scope: b.scope,
      targetLabel: b.targetLabel || "",
      createdAt: b.createdAt,
      createdAtText: b.createdAtText || admin_engine.formatVietnamTime(b.createdAt),
      restoredAt: b.restoredAt || 0,
      restoredAtText: b.restoredAt ? admin_engine.formatVietnamTime(b.restoredAt) : "",
      canRollback: Boolean(b.canRollback !== false && b.beforeState),
    }));
}

function getEventGiftTable(conn, key) {
  const table = listRewardTables(conn).find((entry) => entry.key === key);
  if (!table) throw new Error("Không tìm thấy bảng Quà Sự Kiện. Dùng key từ list_event_gift_tables.");
  return table;
}

function describeEventGiftChanges(table, nextValue, outlineOnly = false) {
  const details = [];
  let changeCount = 0;
  const labels = {
    Diamond: "Phần thưởng", Multiple: "Hệ số", Resource: "Phần thưởng",
    res: "Phần thưởng", ResourceList: "Phần thưởng", Reward: "Phần thưởng",
    OutResource: "Phần thưởng", GetResource: "Phần thưởng",
    CreditReward: "Quà mốc điểm", RankReward: "Quà xếp hạng",
    need: "Giá", day: "Ngày", seq: "Thứ tự", Days: "Mốc ngày",
    singleMax: "Giới hạn mỗi người", serverMax: "Giới hạn máy chủ",
    needVip: "VIP yêu cầu", needLv: "Cấp yêu cầu", NeedLv: "Cấp yêu cầu",
    NeedNum: "Số lượng yêu cầu", NeedSpend: "Mức tiêu phí yêu cầu",
    NeedCharge: "Mức nạp yêu cầu", ChargeMoney: "Mức nạp",
    BuyNum: "Giá mua", Credit: "Điểm", NeedIntegral: "Điểm yêu cầu",
    Rank: "Hạng", RankMin: "Hạng đầu", RankMax: "Hạng cuối",
    Id: "Mốc", ID: "Mốc", ActivityId: "Mã hoạt động",
    LatticeNum: "Số ô", CircleNum: "Số vòng", BufId: "Mã hiệu ứng",
    Online: "Thời gian trực tuyến", Num: "Số lượng", Status: "Trạng thái",
    weight: "Trọng số", facebook: "Facebook", firstShare: "Chia sẻ lần đầu",
    dailyShare: "Chia sẻ hằng ngày", bindCode: "Nhập mã", eachInvite: "Mỗi lượt mời",
    milestone: "Quà theo mốc", bounty: "Quà truy nã", spike: "Quà chớp nhoáng",
    material: "Nguyên liệu", diamond: "Kim cương", back: "Quà trở về",
    daily: "Quà hằng ngày", total: "Tổng", fallback: "Quà mặc định",
    spend: "Tiêu phí", login: "Đăng nhập", main: "Quà chính", extra: "Quà thêm",
  };
  const runtimeFields = new Set(["EndDate", "IsReceive"]);
  const diamondTable = table.key === "lvplan.diamonds" || table.key === "trial.diamonds";
  const isObject = (value) => value !== null && typeof value === "object";
  const fieldLabel = (field, index) => {
    if (Object.hasOwn(labels, field)) return labels[field];
    if (/^\d+$/.test(field)) return `Mốc ${field}`;
    if (/^\d+:\d+$/.test(field)) {
      const [day, slot] = field.split(":");
      return `Ngày ${day} · Ưu đãi ${slot}`;
    }
    return `Mục ${index + 1}`;
  };
  const resource = (value) => {
    if (!isObject(value)) return undefined;
    if (Object.hasOwn(value, "ResourceTypeSub")) {
      return [value.ResourceTypeSub, value.ModelId, value.Count ?? value.Num];
    }
    if (Object.hasOwn(value, "type") && Object.hasOwn(value, "modelId") &&
        Object.hasOwn(value, "count")) {
      return [value.type, value.modelId, value.count];
    }
    return undefined;
  };
  const rewardString = (value) => (
    typeof value === "string" && /^\d+,\d+,\d+(?:\|\|\d+,\d+,\d+)*(?:\|\|)?$/.test(value)
  );
  const rewardEntries = (value) => value.replace(/\|\|$/, "").split("||").map((item) => {
    const [ResourceTypeSub, ModelId, Count] = item.split(",").map(Number);
    return { ResourceTypeSub, ModelId, Count };
  });
  const resourceText = ([type, modelId, count]) => (
    `${count} ${admin_engine.resolveResourceName(type, modelId)}`
  );

  function format(value, field) {
    if (value === undefined) return "Không có";
    if (rewardString(value)) return format(rewardEntries(value), field);
    const entry = resource(value);
    if (entry) {
      const text = resourceText(entry);
      return value.weight === undefined ? text : `${text} (trọng số ${value.weight})`;
    }
    if (Array.isArray(value)) {
      return value.map((item) => format(item, field)).join(", ") || "Trống";
    }
    if (isObject(value)) {
      return Object.entries(value)
        .filter(([key]) => !runtimeFields.has(key))
        .map(([key, item], index) => `${fieldLabel(key, index)}: ${format(item, key)}`)
        .join(" · ") || "Trống";
    }
    if (typeof value === "number" && (field === "Diamond" || diamondTable)) {
      return resourceText([1111, 0, value]);
    }
    if (typeof value === "boolean") return value ? "Có" : "Không";
    return String(value);
  }

  if (outlineOnly) {
    const outline = [];
    function addRows(value, path = "") {
      for (const [key, row] of Object.entries(value)) {
        const rowPath = path ? `${path}.${key}` : key;
        if (Array.isArray(row) && row.some((item) => !resource(item))) {
          addRows(row, rowPath);
        } else {
          outline.push({ path: rowPath, text: format(row, key) });
        }
      }
    }
    addRows(table.value);
    return outline;
  }

  function add(label, before, after) {
    changeCount += 1;
    if (details.length < 15) details.push({ label, value: `${before} → ${after}` });
  }

  function compare(before, after, label, field) {
    if (before === after) return;
    if (before === undefined || after === undefined) {
      add(label, format(before, field), format(after, field));
      return;
    }

    const oldResource = resource(before);
    const newResource = resource(after);
    if (oldResource && newResource) {
      if (oldResource.some((part, index) => part !== newResource[index])) {
        const oldText = resourceText(oldResource);
        const newText = resourceText(newResource);
        add(label,
          oldText === newText ? `${oldText} (mã ${oldResource[0]}/${oldResource[1]})` : oldText,
          oldText === newText ? `${newText} (mã ${newResource[0]}/${newResource[1]})` : newText);
      }
      compare(before.weight, after.weight, `${label} · Trọng số`, "weight");
      return;
    }

    if (rewardString(before) && rewardString(after)) {
      compare(rewardEntries(before), rewardEntries(after), label, field);
      return;
    }

    if (Array.isArray(before) && Array.isArray(after)) {
      const rows = [...before, ...after];
      const identity = ["Id", "ID", "Days", "Rank", "BufId", "LatticeNum", "CircleNum"].find((key) =>
        rows.length > 0 && rows.every((row) => typeof row?.[key] === "number") &&
        new Set(before.map((row) => row[key])).size === before.length &&
        new Set(after.map((row) => row[key])).size === after.length
      );
      if (identity) {
        const oldRows = new Map(before.map((row) => [row[identity], row]));
        const newRows = new Map(after.map((row) => [row[identity], row]));
        for (const id of new Set([...oldRows.keys(), ...newRows.keys()])) {
          const rowLabel = `${fieldLabel(identity, 0)} ${id}`;
          compare(oldRows.get(id), newRows.get(id), label ? `${label} · ${rowLabel}` : rowLabel, field);
        }
        const oldOrder = [...oldRows.keys()].filter((id) => newRows.has(id));
        const newOrder = [...newRows.keys()].filter((id) => oldRows.has(id));
        if (oldOrder.some((id, index) => id !== newOrder[index])) {
          add(label ? `${label} · Thứ tự` : "Thứ tự các dòng", oldOrder.join(", "), newOrder.join(", "));
        }
        return;
      }
      for (let index = 0; index < Math.max(before.length, after.length); index += 1) {
        const rowLabel = `Dòng ${index + 1}`;
        const itemLabel = label && (resource(before[index]) || resource(after[index]))
          ? label
          : label ? `${label} · ${rowLabel}` : rowLabel;
        compare(before[index], after[index], itemLabel, field);
      }
      return;
    }

    if (isObject(before) && isObject(after) && !Array.isArray(before) && !Array.isArray(after)) {
      const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])];
      fields.forEach((key, index) => {
        if (runtimeFields.has(key)) return;
        const name = fieldLabel(key, index);
        const childLabel = label ? `${label} · ${name}` : name;
        compare(before[key], after[key], !label && diamondTable ? `${name} · Phần thưởng` : childLabel, key);
      });
      return;
    }

    add(label, format(before, field), format(after, field));
  }

  compare(table.value, nextValue, "", "");
  if (changeCount === 0) throw new Error("Bảng quà sự kiện không có thay đổi.");
  if (changeCount > details.length) {
    details.push({ label: "Thay đổi còn lại", value: `... và ${changeCount - details.length} thay đổi khác` });
  }
  return details;
}

function getEventGiftOverride(conn, key) {
  const overrides = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, EVENT_REWARD_OVERRIDES_KEY, () => ({}));
  return Object.hasOwn(overrides, key)
    ? { key, hasOverride: true, value: deepClone(overrides[key]) }
    : { key, hasOverride: false };
}

function capturePreWriteBackup(conn, action) {
  const now = nowTs();
  const backupId = makeShortId("AIBK");
  const type = action.actionType;
  const args = action.args || {};

  let scope = "config";
  let targetLabel = "Cấu hình toàn hệ thống";
  let beforeState = null;

  if (type === "set_vip") {
    const pid = String(args.playerId || "").trim();
    const pRow = mp.getPlayerRow(conn, pid);
    if (!pRow) throw new Error(`Không tìm thấy nhân vật ${pid} để tạo bản sao trước khi đổi VIP!`);
    scope = "player_vip";
    targetLabel = `${pRow.player_name || pid} (${pid})`;
    beforeState = {
      playerId: pid,
      vip: mp.safeInt(pRow.vip, 0),
      chargeState: deepClone(
        mp.loadSharedState(conn, pid, "player_charge_events", () => ({
          Orders: [],
          PendingOrders: {},
          OrderHistory: [],
          FirstUsedProducts: [],
          VipEXP: 0,
          TotalChargePoint: 0,
        }))
      ),
    };
  } else if (type === "set_ban") {
    const pid = String(args.playerId || "").trim();
    const pRow = mp.getPlayerRow(conn, pid);
    scope = "player_ban";
    targetLabel = `${pRow?.player_name || pid} (${pid})`;
    beforeState = {
      playerId: pid,
      bannedPlayers: deepClone(admin_engine.getBannedPlayers(conn)),
    };
  } else if (type === "mute_chat") {
    const pid = String(args.playerId || "").trim();
    const pRow = mp.getPlayerRow(conn, pid);
    scope = "chat_moderation";
    targetLabel = `${pRow?.player_name || pid} (${pid})`;
    beforeState = {
      playerId: pid,
      chatModeration: deepClone(admin_engine.getChatModeration(conn)),
    };
  } else if (type === "send_reward") {
    const target = String(args.target || "ALL").trim();
    const isGlobal = target.toUpperCase() === "ALL" || /^S[1-9]\d*$/i.test(target);
    if (isGlobal) {
      scope = "global_rewards";
      targetLabel = target.toUpperCase();
      beforeState = {
        globalRewards: deepClone(admin_engine.getGlobalRewardCampaigns(conn)),
      };
    } else {
      const pRow = mp.getPlayerRow(conn, target);
      if (!pRow) throw new Error(`Không tìm thấy nhân vật ${target} để tạo bản sao trước khi phát quà!`);
      scope = "player_reward";
      targetLabel = `${pRow.player_name || target} (${target})`;
      beforeState = {
        playerId: target,
        rewardCenter: deepClone(mp.loadSharedState(conn, target, "reward_center", () => [])),
      };
    }
  } else if (type === "send_email") {
    const target = String(args.target || "ALL").trim();
    const isGlobal = target.toUpperCase() === "ALL" || /^S[1-9]\d*$/i.test(target);
    if (isGlobal) {
      scope = "global_emails";
      targetLabel = target.toUpperCase();
      beforeState = {
        globalEmails: deepClone(admin_engine.getGlobalEmailCampaigns(conn)),
      };
    } else {
      const pRow = mp.getPlayerRow(conn, target);
      if (!pRow) throw new Error(`Không tìm thấy nhân vật ${target} để tạo bản sao trước khi gửi thư!`);
      scope = "player_email";
      targetLabel = `${pRow.player_name || target} (${target})`;
      beforeState = {
        playerId: target,
        playerEmail: deepClone(mp.loadSharedState(conn, target, "player_email", () => [])),
      };
    }
  } else if (type === "upsert_giftcode") {
    scope = "giftcodes";
    targetLabel = `Giftcode ${String(args.code || "").toUpperCase()}`;
    beforeState = {
      giftcodes: deepClone(admin_engine.getGiftCodes(conn)),
    };
  } else if (type === "update_event_gift" || type === "reset_event_gift") {
    scope = "event_gift";
    targetLabel = getEventGiftTable(conn, args.key).label;
    beforeState = getEventGiftOverride(conn, args.key);
  } else if (type === "toggle_event") {
    scope = "events";
    targetLabel = String(args.eventId || args.name || "Sự kiện");
    beforeState = {
      events: deepClone(admin_engine.getAdminEvents(conn)),
    };
  } else if (type === "add_notice") {
    scope = "notices";
    targetLabel = String(args.title || "Thông báo");
    beforeState = {
      notices: deepClone(admin_engine.getAdminNotices(conn)),
    };
  } else if (type === "update_system_config") {
    scope = "system_config";
    targetLabel = "Cấu hình hệ thống";
    beforeState = {
      systemConfig: deepClone(admin_engine.getSystemConfig(conn)),
    };
  } else if (type === "broadcast_chat") {
    scope = "broadcast";
    targetLabel = "Loa toàn server";
    beforeState = {
      note: "Loa chat không ghi DB; ghi nhận mốc thời gian phát sóng.",
      sentAt: now,
    };
  } else {
    scope = "full_admin_config";
    targetLabel = "Toàn bộ cấu hình Admin";
    beforeState = {
      adminBackup: deepClone(admin_engine.exportAdminBackup(conn)),
    };
  }

  const record = {
    backupId,
    actionType: type,
    title: action.title,
    summary: action.summary,
    scope,
    targetLabel,
    createdAt: now,
    createdAtText: admin_engine.formatVietnamTime(now),
    restoredAt: 0,
    canRollback: scope !== "broadcast",
    beforeState,
  };

  const list = loadAiBackupsRaw(conn);
  list.unshift(record);
  saveAiBackupsRaw(conn, list);
  return record;
}

export async function rollbackAiBackup(conn, backupId, runtimeCtx = {}) {
  const id = String(backupId || "").trim();
  if (!id) throw new Error("Thiếu mã bản sao (backupId)!");

  const list = loadAiBackupsRaw(conn);
  const idx = list.findIndex((b) => b && b.backupId === id);
  if (idx < 0) throw new Error(`Không tìm thấy bản sao ${id}!`);

  const rec = list[idx];
  if (!rec.canRollback || !rec.beforeState) {
    throw new Error(`Bản sao ${id} thuộc loại không thể hoàn tác (VD: Loa chat realtime).`);
  }

  const st = rec.beforeState;
  const ensureLoaded = runtimeCtx.ensurePlayerLoaded;
  if (st.playerId && typeof ensureLoaded === "function") {
    await ensureLoaded(String(st.playerId));
  }

  let detailMsg = "";
  if (rec.scope === "player_vip") {
    conn.execute("UPDATE players SET vip = ? WHERE player_id = ?", [mp.safeInt(st.vip, 0), String(st.playerId)]);
    mp.saveSharedState(conn, String(st.playerId), "player_charge_events", st.chargeState || {});
    detailMsg = `Đã khôi phục VIP của ${rec.targetLabel} về VIP ${st.vip}.`;
  } else if (rec.scope === "player_ban") {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_banned_players", st.bannedPlayers || {});
    detailMsg = `Đã khôi phục trạng thái khóa tài khoản cho ${rec.targetLabel}.`;
  } else if (rec.scope === "chat_moderation") {
    admin_engine.saveChatModeration(conn, st.chatModeration || {});
    detailMsg = `Đã khôi phục trạng thái cấm chat cho ${rec.targetLabel}.`;
  } else if (rec.scope === "global_rewards") {
    admin_engine.saveGlobalRewardCampaigns(conn, Array.isArray(st.globalRewards) ? st.globalRewards : []);
    detailMsg = `Đã hoàn tác chiến dịch phát quà toàn cụm (${rec.targetLabel}).`;
  } else if (rec.scope === "player_reward") {
    mp.saveSharedState(conn, String(st.playerId), "reward_center", Array.isArray(st.rewardCenter) ? st.rewardCenter : []);
    detailMsg = `Đã hoàn tác hộp quà (reward_center) của ${rec.targetLabel}.`;
  } else if (rec.scope === "global_emails") {
    admin_engine.saveGlobalEmailCampaigns(conn, Array.isArray(st.globalEmails) ? st.globalEmails : []);
    detailMsg = `Đã hoàn tác chiến dịch thư hệ thống (${rec.targetLabel}).`;
  } else if (rec.scope === "player_email") {
    mp.saveSharedState(conn, String(st.playerId), "player_email", Array.isArray(st.playerEmail) ? st.playerEmail : []);
    detailMsg = `Đã hoàn tác hộp thư của ${rec.targetLabel}.`;
  } else if (rec.scope === "giftcodes") {
    admin_engine.saveGiftCodes(conn, Array.isArray(st.giftcodes) ? st.giftcodes : [], { allowOverwriteUsage: true });
    detailMsg = `Đã khôi phục danh sách Giftcode về trạng thái trước đó.`;
  } else if (rec.scope === "event_gift") {
    if (st.hasOverride) {
      const overrides = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, EVENT_REWARD_OVERRIDES_KEY, () => ({}));
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, EVENT_REWARD_OVERRIDES_KEY, {
        ...overrides,
        [st.key]: st.value,
      });
    } else {
      resetRewardTable(conn, st.key);
    }
    detailMsg = `Đã hoàn tác thay đổi cho bảng ${rec.targetLabel}.`;
  } else if (rec.scope === "events") {
    admin_engine.saveAdminEvents(conn, Array.isArray(st.events) ? st.events : []);
    admin_engine.bumpLiveSyncVersion();
    detailMsg = `Đã khôi phục cấu hình Sự Kiện về trạng thái trước đó.`;
  } else if (rec.scope === "notices") {
    admin_engine.saveAdminNotices(conn, Array.isArray(st.notices) ? st.notices : []);
    admin_engine.bumpLiveSyncVersion();
    detailMsg = `Đã khôi phục danh sách Thông Báo về trạng thái trước đó.`;
  } else if (rec.scope === "system_config") {
    admin_engine.saveSystemConfig(conn, st.systemConfig || {});
    admin_engine.bumpLiveSyncVersion();
    detailMsg = `Đã khôi phục Cấu Hình Hệ Thống về trạng thái trước đó.`;
  } else if (rec.scope === "full_admin_config" && st.adminBackup) {
    admin_engine.importAdminBackup(conn, st.adminBackup);
    detailMsg = `Đã khôi phục toàn bộ cấu hình Admin từ bản sao.`;
  } else {
    throw new Error(`Không hỗ trợ khôi phục scope: ${rec.scope}`);
  }

  rec.restoredAt = nowTs();
  saveAiBackupsRaw(conn, list);

  admin_engine.appendAuditLog(conn, {
    action: "ai.backup.rollback",
    category: "backup",
    summary: `[AI Rollback] ${detailMsg} (${id})`,
    detail: { backupId: id, scope: rec.scope, targetLabel: rec.targetLabel },
  });

  if (typeof runtimeCtx.flushWrites === "function") {
    const fl = await runtimeCtx.flushWrites();
    if (fl && fl.ok === false) {
      throw new Error("Đã khôi phục trên RAM nhưng flush lên Turso gặp sự cố — hãy thử Flush Turso ngay!");
    }
  }

  return {
    ok: true,
    backupId: id,
    message: detailMsg,
    restoredAt: rec.restoredAt,
    restoredAtText: admin_engine.formatVietnamTime(rec.restoredAt),
    ...(rec.scope === "event_gift" && {
      eventGift: st.hasOverride ? { key: st.key, value: st.value } : { key: st.key, reset: true },
    }),
  };
}

// ---------------------------------------------------------------------------
// 3. Tool Definitions (Read auto-exec + Write proposal-only)
// ---------------------------------------------------------------------------

const TOOL_SPECS = [
  // ---- READ-ONLY TOOLS (Auto-executed) ----
  {
    name: "get_system_overview",
    mode: "read",
    description:
      "Lấy tổng quan hệ thống hiện tại: số người chơi, số online, danh sách server, cấu hình hệ thống (bảo trì, chế độ vô hạn, hệ số vàng/exp), số sự kiện đang bật, số giftcode, tình trạng DB/Turso.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "search_players",
    mode: "read",
    description:
      "Tìm kiếm người chơi theo tên nhân vật, mã player_id, email, số điện thoại hoặc tên tài khoản (tìm cả RAM lẫn snapshot offline trên Turso).",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khóa tìm kiếm (tên, email, SĐT, player_id). Bỏ trống để lấy danh sách gần nhất." },
        limit: { type: "integer", description: "Số kết quả tối đa (mặc định 15, tối đa 30)." },
      },
    },
  },
  {
    name: "get_player_detail",
    mode: "read",
    description:
      "Xem chi tiết hồ sơ 1 nhân vật theo playerId: cấp độ, VIP, Vàng, Kim Cương, Lực chiến, tài khoản liên kết, trạng thái cấm chơi/cấm chat, đội hình tướng.",
    parameters: {
      type: "object",
      properties: {
        playerId: { type: "string", description: "Mã nhân vật (player_id), ví dụ '00000012'." },
      },
      required: ["playerId"],
    },
  },
  {
    name: "search_catalog",
    mode: "read",
    description:
      "Tra cứu mã vật phẩm (item/goods), tướng (hero), sủng vật (pet), trang bị (equip), bảo vật (treasure), tiền tệ (currency) theo tên tiếng Việt hoặc mã ID. Luôn gọi tool này trước khi đề xuất phát quà hoặc tạo Giftcode để đảm bảo đúng ResourceTypeSub và ModelId!",
    parameters: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          description: "Loại cần tìm: 'all', 'currency', 'goods', 'hero', 'pet', 'equip', 'treasure'.",
        },
        query: { type: "string", description: "Tên tiếng Việt hoặc mã ID (VD: 'Bá Hạ', 'Kim Cương', 'Vé Quay', '24010607')." },
        limit: { type: "integer", description: "Số kết quả tối đa (mặc định 20, tối đa 40)." },
      },
      required: ["query"],
    },
  },
  {
    name: "list_events",
    mode: "read",
    description: "Liệt kê tất cả sự kiện Timed đang có, trạng thái bật/tắt, thời gian bắt đầu/kết thúc và nhóm xung đột độc quyền.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "list_giftcodes",
    mode: "read",
    description: "Liệt kê danh sách tất cả Giftcode hiện có, lượt đã dùng, hạn dùng và phần thưởng.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "list_notices",
    mode: "read",
    description: "Liệt kê danh sách thông báo trong game hiện tại.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_charge_orders",
    mode: "read",
    description: "Xem danh sách đơn nạp VietQR / nạp thẻ gần đây (có thể lọc theo từ khóa tên/playerId/payCode).",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khóa lọc tùy chọn." },
        limit: { type: "integer", description: "Số đơn tối đa (mặc định 20)." },
      },
    },
  },
  {
    name: "get_audit_and_backups",
    mode: "read",
    description: "Xem nhật ký thao tác Admin gần đây (audit logs) và danh sách bản sao dự phòng AI (AI backups).",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "integer", description: "Số dòng tối đa (mặc định 15)." },
      },
    },
  },

  {
    name: "list_event_gift_tables",
    mode: "read",
    description: "Liệt kê khóa, tên tiếng Việt và nhóm của các bảng trong tab Quà Sự Kiện.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_event_gift_table",
    mode: "read",
    description: "Đọc giá trị gốc và danh sách đường dẫn từng dòng kèm tên phần thưởng tiếng Việt.",
    parameters: {
      type: "object",
      properties: { key: { type: "string" } },
      required: ["key"],
    },
  },

  // ---- WRITE TOOLS (NEVER auto-execute — always return confirmation card + mandatory pre-write backup!) ----
  {
    name: "propose_update_event_gift",
    mode: "write",
    description: "Đề xuất sửa một bảng Quà Sự Kiện đã đọc; gửi edits hoặc valueJson.",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string" },
        edits: {
          type: "array",
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "Đường dẫn hiện có, chỉ số bắt đầu từ 0, ví dụ 0.3.Num, 0.3.Reward hoặc 0 cho cả trang." },
              valueJson: { type: "string", description: "Chuỗi JSON của riêng giá trị tại path, ví dụ '300' cho Num." },
            },
            required: ["path", "valueJson"],
          },
        },
        valueJson: { type: "string", description: "Chuỗi JSON thay toàn bộ bảng, giữ đúng cấu trúc đã đọc." },
        allowRemove: { type: "boolean", description: "Chỉ đặt true khi Admin yêu cầu xóa dòng, trang hoặc phần tử ngoài danh sách Reward." },
        summary: { type: "string", description: "Tóm tắt thay đổi bằng tiếng Việt, dùng tên phần thưởng và nêu giả định nếu có." },
      },
      required: ["key", "summary"],
    },
  },
  {
    name: "propose_reset_event_gift",
    mode: "write",
    description: "Đề xuất đưa một bảng Quà Sự Kiện về mặc định.",
    parameters: {
      type: "object",
      properties: { key: { type: "string" } },
      required: ["key"],
    },
  },
  {
    name: "propose_send_reward",
    mode: "write",
    description:
      "ĐỀ XUẤT phát quà (qua hộp Quà Trung Tâm) cho 1 nhân vật cụ thể (playerId), 1 server ('S1', 'S2', 'S3') hoặc toàn cụm ('ALL'). Sẽ KHÔNG chạy ngay mà tạo thẻ xác nhận + tự động tạo bản sao trước khi ghi DB.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "player_id cụ thể, hoặc 'S1'/'S2'/'S3', hoặc 'ALL'." },
        title: { type: "string", description: "Tiêu đề hộp quà (tối đa 100 ký tự)." },
        content: { type: "string", description: "Nội dung lời nhắn." },
        resources: {
          type: "array",
          description: "Danh sách phần thưởng. Mỗi phần tử gồm ResourceTypeSub (VD: 1111=Kim Cương, 1112=Vàng, 1605=Đạo cụ, 1201=Tướng, 2401=Sủng vật), ModelId (0 nếu là tiền tệ, hoặc mã vật phẩm/tướng/pet), Num (số lượng).",
          items: {
            type: "object",
            properties: {
              ResourceTypeSub: { type: "integer" },
              ModelId: { type: "integer" },
              Num: { type: "integer" },
            },
            required: ["ResourceTypeSub", "Num"],
          },
        },
      },
      required: ["target", "title", "resources"],
    },
  },
  {
    name: "propose_send_email",
    mode: "write",
    description:
      "ĐỀ XUẤT gửi thư thông báo (không kèm vật phẩm) cho 1 nhân vật (playerId), 1 server ('S1'/'S2'/'S3') hoặc 'ALL'. Cần Admin xác nhận + tự động tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", description: "player_id, 'S1'/'S2'/'S3' hoặc 'ALL'." },
        title: { type: "string", description: "Tiêu đề thư." },
        content: { type: "string", description: "Nội dung thư." },
      },
      required: ["target", "title", "content"],
    },
  },
  {
    name: "propose_set_vip",
    mode: "write",
    description: "ĐỀ XUẤT đặt cấp VIP mới cho 1 nhân vật (0..30). Cần Admin xác nhận + tự động tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        playerId: { type: "string", description: "Mã player_id của nhân vật." },
        vip: { type: "integer", description: "Cấp VIP muốn đặt (0 đến 30; 20 = VIP 20, 30 = SVIP 10 MAX)." },
      },
      required: ["playerId", "vip"],
    },
  },
  {
    name: "propose_set_ban",
    mode: "write",
    description: "ĐỀ XUẤT khóa (ban) hoặc mở khóa (unban) tài khoản 1 nhân vật. Cần Admin xác nhận + tự động tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        playerId: { type: "string", description: "Mã player_id của nhân vật." },
        banned: { type: "boolean", description: "true = Khóa chơi, false = Mở khóa." },
        reason: { type: "string", description: "Lý do khóa (nếu banned = true)." },
      },
      required: ["playerId", "banned"],
    },
  },
  {
    name: "propose_mute_chat",
    mode: "write",
    description: "ĐỀ XUẤT cấm chat hoặc gỡ cấm chat 1 nhân vật. Cần Admin xác nhận + tự động tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        playerId: { type: "string", description: "Mã player_id." },
        muted: { type: "boolean", description: "true = Cấm chat, false = Gỡ cấm chat." },
        minutes: { type: "integer", description: "Số phút cấm chat (0 = vĩnh viễn)." },
        reason: { type: "string", description: "Lý do cấm chat." },
      },
      required: ["playerId", "muted"],
    },
  },
  {
    name: "propose_upsert_giftcode",
    mode: "write",
    description: "ĐỀ XUẤT tạo mới hoặc cập nhật 1 Giftcode. Cần Admin xác nhận + tự động tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        code: { type: "string", description: "Mã giftcode viết hoa không dấu (VD: 'QUATET2026')." },
        title: { type: "string", description: "Tên mô tả giftcode." },
        maxUses: { type: "integer", description: "Tổng lượt dùng tối đa (0 = không giới hạn)." },
        minVip: { type: "integer", description: "VIP tối thiểu để sử dụng (0 = tất cả, tối đa 30)." },
        endDate: { type: "string", description: "Thời hạn kết thúc dạng 'YYYY-MM-DD HH:mm:ss' (mặc định '2099-12-31 23:59:59')." },
        enabled: { type: "boolean", description: "true = bật, false = tắt." },
        resources: {
          type: "array",
          description: "Danh sách phần thưởng của giftcode.",
          items: {
            type: "object",
            properties: {
              ResourceTypeSub: { type: "integer" },
              ModelId: { type: "integer" },
              Num: { type: "integer" },
            },
            required: ["ResourceTypeSub", "Num"],
          },
        },
      },
      required: ["code", "resources"],
    },
  },
  {
    name: "propose_toggle_event",
    mode: "write",
    description:
      "ĐỀ XUẤT bật/tắt hoặc đổi ngày kết thúc 1 sự kiện có sẵn (dựa theo eventId từ list_events). Tự kiểm tra xung đột nhóm sự kiện độc quyền. Cần Admin xác nhận + tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        eventId: { type: "string", description: "ID sự kiện từ list_events (VD: 'evt-4409-wishing-tree')." },
        enabled: { type: "boolean", description: "true = bật, false = tắt." },
        startDate: { type: "string", description: "Ngày bắt đầu tùy chọn 'YYYY-MM-DD HH:mm:ss'." },
        endDate: { type: "string", description: "Ngày kết thúc tùy chọn 'YYYY-MM-DD HH:mm:ss'." },
      },
      required: ["eventId", "enabled"],
    },
  },
  {
    name: "propose_add_notice",
    mode: "write",
    description: "ĐỀ XUẤT thêm thông báo mới vào danh sách Thông Báo trong game. Cần Admin xác nhận + tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Tiêu đề thông báo." },
        content: { type: "string", description: "Nội dung thông báo." },
        tag: { type: "string", description: "Nhãn ngắn (VD: 'HOT', 'BẢO TRÌ', 'SỰ KIỆN')." },
        enabled: { type: "boolean", description: "true = hiển thị ngay." },
      },
      required: ["title", "content"],
    },
  },
  {
    name: "propose_update_system_config",
    mode: "write",
    description: "ĐỀ XUẤT cập nhật cấu hình hệ thống (bảo trì, thông báo bảo trì, chế độ vô hạn, hệ số vàng/exp/độ khó cốt truyện). Cần Admin xác nhận + tạo bản sao trước khi ghi.",
    parameters: {
      type: "object",
      properties: {
        maintenanceMode: { type: "boolean" },
        maintenanceMsg: { type: "string" },
        unlimitedMode: { type: "boolean" },
        storyGoldMult: { type: "number" },
        storyExpMult: { type: "number" },
        storyDifficultyMult: { type: "number" },
      },
    },
  },
  {
    name: "propose_broadcast_chat",
    mode: "write",
    description: "ĐỀ XUẤT phát loa thông báo realtime tới toàn bộ người chơi đang online. Cần Admin xác nhận trước khi phát.",
    parameters: {
      type: "object",
      properties: {
        message: { type: "string", description: "Nội dung loa thông báo (tối đa 300 ký tự)." },
      },
      required: ["message"],
    },
  },
];

const TOOL_BY_NAME = new Map(TOOL_SPECS.map((t) => [t.name, t]));

// ---------------------------------------------------------------------------
// 4. Read Tool Executor & Write Proposal Builder
// ---------------------------------------------------------------------------

async function executeReadTool(conn, name, args = {}, runtimeCtx = {}) {
  if (name === "get_system_overview") {
    const dash = admin_engine.getAdminDashboard(conn, {
      chatOnline: runtimeCtx.chatOnline || 0,
      onlinePlayerIds: runtimeCtx.onlinePlayerIds || new Set(),
      lastSeenMap: runtimeCtx.lastSeenMap || new Map(),
      serverNow: nowTs(),
      dbMode: runtimeCtx.dbMode || "render-turso",
      version: runtimeCtx.version || "unknown",
    });
    const activeEvents = (dash.events || []).filter((e) => e.enabled);
    return {
      version: dash.version,
      dbMode: dash.dbMode,
      stats: dash.stats,
      systemConfig: dash.systemConfig,
      servers: (dash.servers || []).map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        maintenance: Boolean(s.maintenance),
        apiUrl: s.apiUrl || "",
      })),
      activeEventsCount: activeEvents.length,
      totalEventsCount: (dash.events || []).length,
      giftcodesCount: (dash.giftcodes || []).length,
      noticesCount: (dash.notices || []).length,
      bannedCount: Object.keys(dash.bannedPlayers || {}).length,
      healthExtra: runtimeCtx.getHealthSummary ? runtimeCtx.getHealthSummary() : null,
    };
  }

  if (name === "search_players") {
    const query = String(args.query || "").trim();
    const limit = Math.max(1, Math.min(30, Number(args.limit) || 15));
    const list = admin_engine.listRealPlayers(
      conn,
      query,
      {
        onlinePlayerIds: runtimeCtx.onlinePlayerIds || new Set(),
        lastSeenMap: runtimeCtx.lastSeenMap || new Map(),
        serverNow: nowTs(),
      },
      { limit }
    );
    let results = list.map((p) => ({
      player_id: p.player_id,
      player_name: p.player_name,
      server_id: p.server_id,
      lv: p.lv,
      vip: p.vip,
      fap: p.fap,
      diamond: p.diamond,
      gold: p.gold,
      username: p.account_key || p.username || "",
      email: p.email || "",
      phone: p.phone || "",
      online: Boolean(p.is_online ?? p.online),
      banned: Boolean(p.banned),
      muted: Boolean(p.chat_muted ?? p.muted),
    }));
    if (query && results.length < limit && typeof runtimeCtx.searchOfflinePlayers === "function") {
      try {
        const extra = await runtimeCtx.searchOfflinePlayers(query, limit - results.length, new Set(results.map((r) => String(r.player_id))));
        if (Array.isArray(extra) && extra.length > 0) {
          results = results.concat(extra);
        }
      } catch {
        // ignore offline fallback error
      }
    }
    return { count: results.length, query, players: results.slice(0, limit) };
  }

  if (name === "get_player_detail") {
    const pid = String(args.playerId || "").trim();
    if (!pid) return { error: "Thiếu playerId" };
    if (typeof runtimeCtx.ensurePlayerLoaded === "function") {
      await runtimeCtx.ensurePlayerLoaded(pid);
    }
    const summary = admin_engine.getPlayerSummaryAdmin(conn, pid, {
      onlinePlayerIds: runtimeCtx.onlinePlayerIds || new Set(),
      lastSeenMap: runtimeCtx.lastSeenMap || new Map(),
      serverNow: nowTs(),
    });
    if (!summary) return { error: `Không tìm thấy người chơi ${pid}` };
    return summary;
  }

  if (name === "search_catalog") {
    const kind = String(args.kind || "all").trim();
    const query = String(args.query || "").trim();
    const limit = Math.max(1, Math.min(40, Number(args.limit) || 20));
    const items = admin_engine.searchCatalog(kind, query, limit);
    return { count: items.length, kind, query, items };
  }

  if (name === "list_events") {
    const events = admin_engine.getAdminEvents(conn);
    return {
      count: events.length,
      events: events.map((e) => {
        const ci = admin_engine.getEventConflictInfo(e);
        return {
          id: e.id,
          name: e.name,
          moduleSub: e.moduleSub,
          activityId: e.activityId,
          enabled: Boolean(e.enabled),
          startDate: e.startDate,
          endDate: e.endDate,
          conflictGroup: ci?.key || "",
          conflictLabel: ci?.label || "",
          multiAllowed: mp.safeInt(e.moduleSub, 0) === 9300,
        };
      }),
    };
  }

  if (name === "list_event_gift_tables") {
    return { tables: listRewardTables(conn).map(({ key, label, group }) => ({ key, label, group })) };
  }

  if (name === "get_event_gift_table") {
    const table = getEventGiftTable(conn, args.key);
    const { key, label, group, overridden, value } = table;
    return { key, label, group, overridden, value, outline: describeEventGiftChanges(table, undefined, true) };
  }

  if (name === "list_giftcodes") {
    const list = admin_engine.getGiftCodes(conn);
    return {
      count: list.length,
      giftcodes: list.slice(0, 40).map((g) => ({
        id: g.id,
        code: g.code,
        title: g.name || g.title || "",
        enabled: Boolean(g.enabled),
        usedCount: g.usedCount || 0,
        maxUses: g.maxUses || 0,
        endDate: g.endDate,
        resources: g.rewards || g.resources || [],
      })),
    };
  }

  if (name === "list_notices") {
    const list = admin_engine.getAdminNotices(conn);
    return { count: list.length, notices: list.slice(0, 30) };
  }

  if (name === "get_charge_orders") {
    const limit = Math.max(1, Math.min(30, Number(args.limit) || 20));
    const res = admin_engine.getChargeOrdersAdmin(conn, { limit });
    const q = String(args.query || "").trim().toLowerCase();
    let orders = Array.isArray(res?.orders) ? res.orders : [];
    if (q) {
      orders = orders.filter((o) =>
        `${o.OrderId || ""} ${o.PayCode || ""} ${o.PlayerId || ""} ${o.PlayerName || ""} ${o.Status || ""}`
          .toLowerCase()
          .includes(q)
      );
    }
    return { count: orders.length, stats: res?.summary || res?.stats || {}, orders: orders.slice(0, limit) };
  }

  if (name === "get_audit_and_backups") {
    const limit = Math.max(1, Math.min(25, Number(args.limit) || 15));
    return {
      auditLogs: admin_engine.getAuditLogs(conn, { limit }),
      aiBackups: listAiBackups(conn, limit),
    };
  }

  return { error: `Unknown read tool: ${name}` };
}

function parseEventGiftJson(valueJson, path) {
  try {
    if (typeof valueJson === "string") return JSON.parse(valueJson);
  } catch {
    // Report the path and expected input below.
  }
  throw new Error(`${path} cần valueJson là chuỗi JSON đúng kiểu của giá trị đã đọc.`);
}

function applyEventGiftEdits(baseValue, edits) {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw new Error("edits cần là mảng {path, valueJson} có ít nhất một phần tử, ví dụ path 0.3.Num.");
  }
  const value = deepClone(baseValue);
  for (const edit of edits) {
    const path = typeof edit?.path === "string" ? edit.path : "";
    const keys = path.split(".");
    let parent = value;
    for (const [index, key] of keys.entries()) {
      if (!key || ["__proto__", "constructor", "prototype"].includes(key) ||
          parent === null || typeof parent !== "object" || !Object.hasOwn(parent, key) ||
          (Array.isArray(parent) && !/^(0|[1-9]\d*)$/.test(key))) {
        throw new Error(`Đường dẫn "${path}" không hợp lệ. Dùng khóa hoặc chỉ số từ bảng đã đọc, ví dụ 0.3.Num, 0.3.Reward hoặc 0.`);
      }
      if (index === keys.length - 1) {
        parent[key] = parseEventGiftJson(edit.valueJson, path);
      } else {
        parent = parent[key];
      }
    }
  }
  return value;
}

function checkEventGiftArrayRemoval(before, after, path, field = "") {
  if (before === null || typeof before !== "object" || (field === "Reward" && Array.isArray(before))) return;
  if (Array.isArray(before) && (!Array.isArray(after) || after.length < before.length)) {
    throw new Error(`${path} cần giữ đủ ${before.length} phần tử hiện có. Chỉ dùng allowRemove=true khi Admin yêu cầu xóa.`);
  }
  for (const [key, item] of Object.entries(before)) {
    checkEventGiftArrayRemoval(item, after?.[key], `${path}.${key}`, key);
  }
}

async function stageWriteProposal(conn, toolName, args = {}, runtimeCtx = {}, deadline = Infinity, pendingProposals = []) {
  prunePendingActions();
  const actionType = toolName.replace(/^propose_/, "");
  const normalizedArgs = deepClone(args) || {};
  const previousIndex = actionType === "update_event_gift" ? pendingProposals.findIndex(({ actionId }) => {
    const action = pendingActions.get(actionId);
    return action?.actionType === actionType && action.args.key === normalizedArgs.key;
  }) : -1;
  const previous = pendingActions.get(pendingProposals[previousIndex]?.actionId);
  const actionId = previous?.actionId ?? makeShortId("AIACT");

  let title = "Xác nhận thao tác quản trị";
  let summary = "";
  let details = [];
  let warning = "";
  let backupScopeLabel = "Bản sao cấu hình liên quan";

  if (actionType === "send_reward") {
    const target = String(normalizedArgs.target || "ALL").trim();
    const resources = admin_engine.normalizeResourceList(normalizedArgs.resources || []);
    if (resources.length === 0) {
      throw new Error("Danh sách phần thưởng trống hoặc không hợp lệ (cần ResourceTypeSub, ModelId, Num > 0).");
    }
    normalizedArgs.target = target;
    normalizedArgs.resources = resources;
    const isGlobal = target.toUpperCase() === "ALL" || /^S[1-9]\d*$/i.test(target);
    if (!isGlobal && typeof runtimeCtx.ensurePlayerLoaded === "function") {
      await runtimeCtx.ensurePlayerLoaded(target);
    }
    const preview = admin_engine.previewRewardImpact(conn, {
      target,
      mode: "add",
      resources,
    });
    title = `Phát quà cho ${isGlobal ? target.toUpperCase() : preview?.targetLabel || target}`;
    summary = `${normalizedArgs.title || "Quà Từ Admin"} — ${resources.length} loại phần thưởng (ảnh hưởng ~${preview?.affectedCount ?? "?"} người chơi).`;
    details = [
      { label: "Đối tượng", value: isGlobal ? target.toUpperCase() : `${preview?.targetLabel || target} (${target})` },
      { label: "Tiêu đề", value: String(normalizedArgs.title || "Quà Từ Admin") },
      { label: "Nội dung", value: String(normalizedArgs.content || "Chúc bạn chơi game vui vẻ!") },
      {
        label: "Phần thưởng",
        value: resources
          .map((r) => `${admin_engine.resolveResourceName(r.ResourceTypeSub, r.ModelId)} × ${Number(r.Num).toLocaleString("vi-VN")}`)
          .join(", "),
      },
    ];
    backupScopeLabel = isGlobal ? "Bản sao danh sách Chiến dịch Phát Quà Toàn Cụm" : `Bản sao hộp quà nhân vật ${target}`;
  } else if (actionType === "send_email") {
    const target = String(normalizedArgs.target || "ALL").trim();
    const isGlobal = target.toUpperCase() === "ALL" || /^S[1-9]\d*$/i.test(target);
    if (!isGlobal && typeof runtimeCtx.ensurePlayerLoaded === "function") {
      await runtimeCtx.ensurePlayerLoaded(target);
    }
    title = `Gửi thư hệ thống tới ${target}`;
    summary = `${normalizedArgs.title || "Thư Hệ Thống"}`;
    details = [
      { label: "Đối tượng", value: target },
      { label: "Tiêu đề", value: String(normalizedArgs.title || "Thư Hệ Thống") },
      { label: "Nội dung", value: String(normalizedArgs.content || "").slice(0, 300) },
    ];
    backupScopeLabel = isGlobal ? "Bản sao Chiến dịch Thư Hệ Thống" : `Bản sao hộp thư nhân vật ${target}`;
  } else if (actionType === "set_vip") {
    const pid = String(normalizedArgs.playerId || "").trim();
    if (typeof runtimeCtx.ensurePlayerLoaded === "function") {
      await runtimeCtx.ensurePlayerLoaded(pid);
    }
    const pRow = mp.getPlayerRow(conn, pid);
    if (!pRow) throw new Error(`Không tìm thấy người chơi ${pid}!`);
    const targetVip = Math.max(0, Math.min(30, mp.safeInt(normalizedArgs.vip, 0)));
    normalizedArgs.playerId = pid;
    normalizedArgs.vip = targetVip;
    title = `Đổi cấp VIP: ${pRow.player_name || pid}`;
    summary = `VIP ${mp.safeInt(pRow.vip, 0)} → VIP ${targetVip}`;
    details = [
      { label: "Nhân vật", value: `${pRow.player_name || pid} (${pid} · S${pRow.server_id || 1})` },
      { label: "VIP hiện tại", value: `VIP ${mp.safeInt(pRow.vip, 0)}` },
      { label: "VIP mới", value: `VIP ${targetVip}` },
    ];
    backupScopeLabel = `Bản sao VIP + ChargeState của ${pRow.player_name || pid}`;
  } else if (actionType === "set_ban") {
    const pid = String(normalizedArgs.playerId || "").trim();
    if (typeof runtimeCtx.ensurePlayerLoaded === "function") {
      await runtimeCtx.ensurePlayerLoaded(pid);
    }
    const pRow = mp.getPlayerRow(conn, pid);
    if (!pRow) throw new Error(`Không tìm thấy người chơi ${pid}!`);
    const banned = Boolean(normalizedArgs.banned);
    normalizedArgs.playerId = pid;
    normalizedArgs.banned = banned;
    title = banned ? `Khóa tài khoản: ${pRow.player_name || pid}` : `Mở khóa tài khoản: ${pRow.player_name || pid}`;
    summary = banned ? `Lý do: ${normalizedArgs.reason || "Vi phạm quy định"}` : "Cho phép đăng nhập trở lại";
    details = [
      { label: "Nhân vật", value: `${pRow.player_name || pid} (${pid} · S${pRow.server_id || 1})` },
      { label: "Hành động", value: banned ? "CẤM CHƠI (BAN)" : "MỞ KHÓA (UNBAN)" },
      { label: "Lý do", value: String(normalizedArgs.reason || "Vi phạm quy định máy chủ") },
    ];
    backupScopeLabel = "Bản sao danh sách tài khoản bị khóa";
  } else if (actionType === "mute_chat") {
    const pid = String(normalizedArgs.playerId || "").trim();
    if (typeof runtimeCtx.ensurePlayerLoaded === "function") {
      await runtimeCtx.ensurePlayerLoaded(pid);
    }
    const pRow = mp.getPlayerRow(conn, pid);
    const muted = Boolean(normalizedArgs.muted);
    const mins = Math.max(0, mp.safeInt(normalizedArgs.minutes, 60));
    normalizedArgs.playerId = pid;
    normalizedArgs.muted = muted;
    normalizedArgs.minutes = mins;
    title = muted ? `Cấm chat: ${pRow?.player_name || pid}` : `Gỡ cấm chat: ${pRow?.player_name || pid}`;
    summary = muted ? (mins > 0 ? `Thời hạn ${mins} phút` : "Cấm chat vĩnh viễn") : "Cho phép chat trở lại";
    details = [
      { label: "Nhân vật", value: `${pRow?.player_name || pid} (${pid})` },
      { label: "Hành động", value: muted ? (mins > 0 ? `Cấm chat ${mins} phút` : "Cấm chat vĩnh viễn") : "Gỡ cấm chat" },
      { label: "Lý do", value: String(normalizedArgs.reason || "Vi phạm quy định chat") },
    ];
    backupScopeLabel = "Bản sao danh sách kiểm duyệt Chat";
  } else if (actionType === "upsert_giftcode") {
    const code = String(normalizedArgs.code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
    if (!code) throw new Error("Mã Giftcode không hợp lệ!");
    const resources = admin_engine.normalizeResourceList(normalizedArgs.resources || []);
    if (resources.length === 0) throw new Error("Giftcode cần ít nhất 1 phần thưởng hợp lệ!");
    normalizedArgs.code = code;
    normalizedArgs.resources = resources;
    const existing = admin_engine.getGiftCodes(conn).find((g) => g.code === code);
    const minVip = normalizedArgs.minVip !== undefined
      ? Math.min(30, Math.max(0, mp.safeInt(normalizedArgs.minVip, 0)))
      : Math.min(30, Math.max(0, mp.safeInt(existing?.minVip, 0)));
    normalizedArgs.minVip = minVip;
    const savedName = normalizedArgs.title !== undefined
      ? String(normalizedArgs.title)
      : (existing?.name || `Quà Giftcode ${code}`);
    const savedMaxUses = normalizedArgs.maxUses !== undefined
      ? Math.max(0, mp.safeInt(normalizedArgs.maxUses, 0))
      : Math.max(0, mp.safeInt(existing?.maxUses, 0));
    const savedEndDate = normalizedArgs.endDate !== undefined
      ? String(normalizedArgs.endDate)
      : String(existing?.endDate || "2099-12-31 23:59:59");
    title = existing ? `Cập nhật Giftcode: ${code}` : `Tạo Giftcode mới: ${code}`;
    summary = `${savedName} · ${resources.length} phần thưởng`;
    details = [
      { label: "Mã Code", value: code },
      { label: "Tiêu đề", value: savedName },
      ...(minVip > 0 ? [{ label: "VIP tối thiểu", value: `VIP ${minVip} trở lên` }] : []),
      { label: "Lượt tối đa", value: savedMaxUses > 0 ? `${savedMaxUses} lượt` : "Không giới hạn" },
      { label: "Hết hạn", value: savedEndDate },
      {
        label: "Phần thưởng",
        value: resources
          .map((r) => `${admin_engine.resolveResourceName(r.ResourceTypeSub, r.ModelId)} × ${Number(r.Num).toLocaleString("vi-VN")}`)
          .join(", "),
      },
    ];
    backupScopeLabel = "Bản sao toàn bộ bảng Giftcode";
  } else if (actionType === "update_event_gift" || actionType === "reset_event_gift") {
    const table = getEventGiftTable(conn, normalizedArgs.key);
    backupScopeLabel = `Bản sao bảng ${table.label}`;
    if (actionType === "update_event_gift") {
      const { edits, valueJson, allowRemove } = normalizedArgs;
      if ((edits === undefined) === (valueJson === undefined)) {
        throw new Error("Gửi một trong hai: edits dạng [{path, valueJson}] hoặc valueJson chứa toàn bộ bảng.");
      }
      summary = typeof normalizedArgs.summary === "string" ? normalizedArgs.summary.trim().slice(0, 300) : "";
      if (!summary) throw new Error("Cần tóm tắt phần quà trước và sau khi sửa.");
      const baseValue = previous?.args.value ?? table.value;
      const value = edits === undefined
        ? parseEventGiftJson(valueJson, table.key)
        : applyEventGiftEdits(baseValue, edits);
      if (allowRemove !== true) checkEventGiftArrayRemoval(baseValue, value, table.key);
      try {
        normalizedArgs.value = saveRewardTable(null, table.key, value).value;
      } catch (err) {
        const hint = table.key === "tree.milestones"
          ? "Cần mảng các trang, mỗi trang là mảng các mốc {Num, Reward}; dùng 0.3.Num cho số mốc hoặc 0.3.Reward cho mảng quà của mốc."
          : "Giữ đúng kiểu và trường trong giá trị gốc từ get_event_gift_table; dùng path từ outline để sửa từng dòng.";
        throw new Error(`${err.message}. ${hint}`);
      }
      if (table.key === "tree.milestones") {
        const nums = normalizedArgs.value.flat().map((row) => row.Num);
        if (nums.some((num, index) => index > 0 && num <= nums[index - 1])) {
          warning = "Các mốc Cây Tiền không tăng dần theo thứ tự các trang.";
        }
      }
      delete normalizedArgs.edits;
      delete normalizedArgs.valueJson;
      delete normalizedArgs.allowRemove;
      delete normalizedArgs.summary;
      title = `Sửa bảng ${table.label}`;
    } else {
      title = `Đặt lại bảng ${table.label}`;
      summary = table.overridden ? "Bản tùy chỉnh → phần quà mặc định" : "Đưa bảng về phần quà mặc định";
    }
    const nextValue = actionType === "update_event_gift" ? normalizedArgs.value : table.defaultValue;
    details = [
      { label: "Nhóm", value: table.group },
      ...describeEventGiftChanges(table, nextValue),
      { label: "AI mô tả", value: summary },
    ];
  } else if (actionType === "toggle_event") {
    const eventId = String(normalizedArgs.eventId || "").trim();
    const events = admin_engine.getAdminEvents(conn);
    const ev = events.find((e) => e.id === eventId);
    if (!ev) throw new Error(`Không tìm thấy sự kiện '${eventId}'!`);
    const nextEnabled = Boolean(normalizedArgs.enabled);
    if (nextEnabled) {
      const ci = admin_engine.getEventConflictInfo(ev);
      if (ci && ci.key) {
        const conflict = events.find(
          (o) => o.id !== ev.id && o.enabled && admin_engine.getEventConflictInfo(o)?.key === ci.key
        );
        if (conflict) {
          warning = `Sự kiện '${conflict.name}' đang bật trong cùng nhóm độc quyền (${ci.label}) — hệ thống sẽ TỰ ĐỘNG TẮT '${conflict.name}' để tránh xung đột!`;
        }
      }
    }
    title = `${nextEnabled ? "Bật" : "Tắt"} sự kiện: ${ev.name}`;
    summary = `${ev.id} → ${nextEnabled ? "BẬT" : "TẮT"}`;
    details = [
      { label: "Sự kiện", value: `${ev.name} (${ev.id})` },
      { label: "Trạng thái mới", value: nextEnabled ? "BẬT" : "TẮT" },
      { label: "Bắt đầu", value: String(normalizedArgs.startDate || ev.startDate) },
      { label: "Kết thúc", value: String(normalizedArgs.endDate || ev.endDate) },
    ];
    backupScopeLabel = "Bản sao toàn bộ bảng Sự Kiện (Timed)";
  } else if (actionType === "add_notice") {
    title = `Thêm thông báo: ${String(normalizedArgs.title || "").slice(0, 60)}`;
    summary = String(normalizedArgs.content || "").slice(0, 120);
    details = [
      { label: "Nhãn", value: String(normalizedArgs.tag || "THÔNG BÁO") },
      { label: "Tiêu đề", value: String(normalizedArgs.title || "") },
      { label: "Nội dung", value: String(normalizedArgs.content || "").slice(0, 300) },
    ];
    backupScopeLabel = "Bản sao toàn bộ danh sách Thông Báo";
  } else if (actionType === "update_system_config") {
    const cur = admin_engine.getSystemConfig(conn);
    title = "Cập nhật Cấu Hình Hệ Thống";
    const diffs = [];
    for (const k of ["maintenanceMode", "maintenanceMsg", "unlimitedMode", "storyGoldMult", "storyExpMult", "storyDifficultyMult"]) {
      if (normalizedArgs[k] !== undefined) {
        diffs.push({ label: k, value: `${String(cur[k])} → ${String(normalizedArgs[k])}` });
      }
    }
    if (diffs.length === 0) throw new Error("Không có trường cấu hình nào được thay đổi!");
    summary = diffs.map((d) => `${d.label}: ${d.value}`).join(" | ");
    details = diffs;
    backupScopeLabel = "Bản sao Cấu Hình Hệ Thống";
  } else if (actionType === "broadcast_chat") {
    const msg = String(normalizedArgs.message || "").trim().slice(0, 300);
    if (!msg) throw new Error("Nội dung loa thông báo không được trống!");
    normalizedArgs.message = msg;
    title = "Phát Loa Thông Báo Toàn Server";
    summary = msg;
    details = [{ label: "Nội dung loa", value: msg }];
    backupScopeLabel = "Ghi nhận Audit Log (Loa realtime không sửa DB)";
  } else {
    throw new Error(`Thao tác không được hỗ trợ: ${toolName}`);
  }

  const record = {
    actionId,
    actionType,
    title,
    summary,
    details,
    warning,
    backupScopeLabel,
    args: normalizedArgs,
    createdAt: Date.now(),
    expiresAt: Date.now() + PENDING_ACTION_TTL_MS,
  };
  remainingChatTime(deadline);
  prunePendingActions();
  if (!pendingActions.has(actionId) && pendingActions.size >= MAX_PENDING_ACTIONS) {
    const oldest = [...pendingActions.keys()].find((k) => !confirmingActions.has(k));
    if (oldest !== undefined) pendingActions.delete(oldest);
  }
  pendingActions.set(actionId, record);

  const proposal = {
    actionId: record.actionId,
    actionType: record.actionType,
    title: record.title,
    summary: record.summary,
    details: record.details,
    warning: record.warning,
    backupScopeLabel: record.backupScopeLabel,
    expiresInSec: Math.floor(PENDING_ACTION_TTL_MS / 1000),
  };
  if (previousIndex >= 0) pendingProposals[previousIndex] = proposal;
  else pendingProposals.push(proposal);
  return proposal;
}

export async function confirmPendingAction(conn, actionId, runtimeCtx = {}) {
  prunePendingActions();
  const id = String(actionId || "").trim();
  if (confirmingActions.has(id)) {
    throw new Error("Đề xuất này đang được xác nhận, vui lòng đợi!");
  }
  const action = pendingActions.get(id);
  if (!action) {
    throw new Error("Đề xuất này đã hết hạn hoặc đã được thực thi trước đó. Hãy yêu cầu AI tạo lại đề xuất mới!");
  }
  confirmingActions.add(id);
  let backup;
  try {
    // Ensure target player is hydrated from Turso before backup + mutation
    const targetPid = String(action.args?.playerId || (!/^ALL$|^S\d+$/i.test(String(action.args?.target || "")) ? action.args?.target || "" : "")).trim();
    if (targetPid && typeof runtimeCtx.ensurePlayerLoaded === "function") {
      await runtimeCtx.ensurePlayerLoaded(targetPid);
    }

    // STEP 1 (MANDATORY, FAIL-CLOSED): Create & flush pre-write backup BEFORE any DB write!
    backup = capturePreWriteBackup(conn, action);
    if (typeof runtimeCtx.flushWrites === "function") {
      const backupFlush = await runtimeCtx.flushWrites();
      if (backupFlush && backupFlush.ok === false) {
        throw new Error(`KHÔNG THỂ LƯU BẢN SAO ${backup.backupId} lên Turso — đã HỦY thao tác để bảo vệ DB!`);
      }
    }
    if (backup.scope === "event_gift" &&
        JSON.stringify(getEventGiftOverride(conn, action.args.key)) !== JSON.stringify(backup.beforeState)) {
      throw new Error("Bảng quà vừa thay đổi trong lúc lưu bản sao, vui lòng xác nhận lại.");
    }
    // Consume only AFTER backup flush succeeded so transient Turso outages allow admin retry
    pendingActions.delete(id);
  } finally {
    confirmingActions.delete(id);
  }

  // STEP 2: Execute the actual admin mutation
  const args = action.args || {};
  let execResult = null;
  let eventGift;
  let refreshHint = "dashboard";

  if (action.actionType === "send_reward") {
    execResult = admin_engine.sendRewardMail(conn, {
      target: args.target,
      mode: "add",
      title: args.title,
      content: args.content,
      resources: args.resources,
    });
    refreshHint = "rewards";
  } else if (action.actionType === "send_email") {
    execResult = admin_engine.sendSystemEmail(conn, {
      target: args.target,
      title: args.title,
      content: args.content,
      type: 1,
    });
    refreshHint = "rewards";
  } else if (action.actionType === "set_vip") {
    execResult = admin_engine.setPlayerVipAdmin(conn, {
      player_id: args.playerId,
      vip: args.vip,
    });
    refreshHint = "players";
  } else if (action.actionType === "set_ban") {
    execResult = admin_engine.setPlayerBan(conn, {
      player_id: args.playerId,
      banned: args.banned,
      reason: args.reason,
    });
    refreshHint = "players";
  } else if (action.actionType === "mute_chat") {
    execResult = args.muted
      ? admin_engine.mutePlayerChat(conn, {
          playerId: args.playerId,
          minutes: args.minutes,
          reason: args.reason,
        })
      : admin_engine.unmutePlayerChat(conn, args.playerId);
    refreshHint = "players";
  } else if (action.actionType === "upsert_giftcode") {
    const list = admin_engine.getGiftCodes(conn);
    const code = String(args.code || "").toUpperCase();
    const idx = list.findIndex((g) => g.code === code);
    const existing = idx >= 0 ? list[idx] : null;
    const item = {
      ...(existing || {}),
      id: existing ? existing.id : `gc-${Date.now()}`,
      code,
      name: args.title !== undefined
        ? String(args.title)
        : (existing?.name || `Quà Giftcode ${code}`),
      rewards: args.resources,
      maxUses: args.maxUses !== undefined
        ? Math.max(0, mp.safeInt(args.maxUses, 0))
        : Math.max(0, mp.safeInt(existing?.maxUses, 0)),
      minVip: args.minVip !== undefined
        ? Math.min(30, Math.max(0, mp.safeInt(args.minVip, 0)))
        : Math.min(30, Math.max(0, mp.safeInt(existing?.minVip, 0))),
      endDate: args.endDate !== undefined
        ? String(args.endDate)
        : String(existing?.endDate || "2099-12-31 23:59:59"),
      enabled: args.enabled !== undefined
        ? args.enabled !== false
        : (existing ? existing.enabled !== false : true),
    };
    delete item.title;
    delete item.resources;
    if (idx >= 0) list[idx] = item;
    else list.unshift(item);
    admin_engine.saveGiftCodes(conn, list);
    execResult = { code, updated: idx >= 0, totalGiftcodes: list.length };
    refreshHint = "giftcodes";
  } else if (action.actionType === "update_event_gift" || action.actionType === "reset_event_gift") {
    const table = action.actionType === "update_event_gift"
      ? saveRewardTable(conn, args.key, args.value)
      : resetRewardTable(conn, args.key);
    execResult = { label: table.label, group: table.group, overridden: table.overridden };
    eventGift = action.actionType === "update_event_gift"
      ? { key: table.key, value: table.value }
      : { key: table.key, reset: true };
    refreshHint = "events";
  } else if (action.actionType === "toggle_event") {
    const list = admin_engine.getAdminEvents(conn);
    const ev = list.find((e) => e.id === args.eventId);
    if (!ev) throw new Error(`Không tìm thấy sự kiện ${args.eventId}!`);
    const nextEnabled = Boolean(args.enabled);
    if (nextEnabled) {
      const ci = admin_engine.getEventConflictInfo(ev);
      if (ci && ci.key) {
        for (const other of list) {
          if (other.id !== ev.id && other.enabled && admin_engine.getEventConflictInfo(other)?.key === ci.key) {
            other.enabled = false;
          }
        }
      }
    }
    ev.enabled = nextEnabled;
    if (args.startDate) ev.startDate = String(args.startDate);
    if (args.endDate) ev.endDate = String(args.endDate);
    admin_engine.saveAdminEvents(conn, list);
    admin_engine.bumpLiveSyncVersion();
    execResult = { eventId: ev.id, name: ev.name, enabled: ev.enabled };
    refreshHint = "events";
  } else if (action.actionType === "add_notice") {
    const list = admin_engine.getAdminNotices(conn);
    const notice = {
      id: `ntc-${Date.now()}`,
      tag: String(args.tag || "THÔNG BÁO").slice(0, 20),
      title: String(args.title || "").slice(0, 120),
      content: String(args.content || "").slice(0, 2000),
      enabled: args.enabled !== false,
      createdAt: admin_engine.formatVietnamTime(nowTs()),
    };
    list.unshift(notice);
    admin_engine.saveAdminNotices(conn, list);
    admin_engine.bumpLiveSyncVersion();
    execResult = { noticeId: notice.id, title: notice.title };
    refreshHint = "notices";
  } else if (action.actionType === "update_system_config") {
    const saved = admin_engine.saveSystemConfig(conn, args);
    admin_engine.bumpLiveSyncVersion();
    execResult = { systemConfig: saved };
    refreshHint = "system";
  } else if (action.actionType === "broadcast_chat") {
    if (typeof runtimeCtx.broadcastChat === "function") {
      execResult = runtimeCtx.broadcastChat(args.message);
    } else {
      execResult = { sent: false, note: "Broadcast handler unavailable" };
    }
    refreshHint = "notices";
  }

  admin_engine.appendAuditLog(conn, {
    action: `ai.exec.${action.actionType}`,
    category: "ai",
    summary: `[AI] ${action.title} (Backup: ${backup.backupId})`,
    detail: { actionType: action.actionType, backupId: backup.backupId, args, result: execResult },
  });

  if (typeof runtimeCtx.flushWrites === "function") {
    await runtimeCtx.flushWrites();
  }

  return {
    ok: true,
    actionId: id,
    actionType: action.actionType,
    title: action.title,
    backupId: backup.backupId,
    backupCreatedAtText: backup.createdAtText,
    canRollback: backup.canRollback,
    refreshHint,
    result: execResult,
    ...(eventGift && { eventGift }),
  };
}

export function cancelPendingAction(actionId) {
  const id = String(actionId || "").trim();
  const existed = !confirmingActions.has(id) && pendingActions.delete(id);
  return { ok: true, cancelled: existed };
}

// ---------------------------------------------------------------------------
// 5. System Prompt & Dual-Provider HTTP Callers (Gemini + OpenRouter)
// ---------------------------------------------------------------------------

function buildSystemPrompt(uiContext = {}) {
  const tabLabel = String(uiContext.activeTabLabel || uiContext.activeTab || "Tổng Quan").trim();
  const clusterLabel = String(uiContext.clusterLabel || "S1").trim();
  const nowVn = admin_engine.formatVietnamTime(nowTs());

  return [
    "Bạn là Trợ Lý AI Quản Trị chính thức tích hợp ngay trong bảng điều khiển InuYasha Admin (adnim.html).",
    `Thời gian hiện tại (UTC+7): ${nowVn}.`,
    `Ngữ cảnh Admin đang mở: Tab '${tabLabel}' | Máy chủ đang chọn: '${clusterLabel}'.`,
    "",
    "NGUYÊN TẮC BẮT BUỘC:",
    "1. Luôn trả lời bằng tiếng Việt đơn giản, ngắn gọn cho người không lập trình. Dùng tên hiển thị và chỉ hiện khóa nội bộ khi Admin hỏi.",
    "2. Tự gọi công cụ đọc khi cần dữ liệu thật. Gom các tra cứu độc lập vào cùng một lượt, kể cả đọc bảng và tìm quà khi đã biết khóa bảng. Không bịa số liệu hay mã.",
    "3. Các thao tác propose_* tạo đề xuất chờ Admin xác nhận. Hệ thống tạo bản sao trước khi ghi. Luôn dùng search_catalog để xác minh đúng vật phẩm hoặc tướng cần thêm hay đổi khi phát quà, sửa Giftcode hoặc sửa Quà Sự Kiện.",
    "Dùng list_event_gift_tables nếu chưa biết khóa bảng rồi gọi get_event_gift_table. Dùng đường dẫn từ outline, gom mọi thay đổi của cùng bảng vào một lần gọi propose_update_event_gift với edits.",
    "Khi yêu cầu còn mơ hồ, chọn cách hiểu hợp lý nhất theo bảng và kết quả tra cứu, ghi giả định trong summary và nói rõ trong câu trả lời để Admin có thể sửa lại. Ví dụ chọn trang mốc phù hợp, hoặc dùng một hộp chọn thần tướng Inu/Sess/Nara nếu tìm được đúng hộp trong danh mục.",
    "Chỉ thay đổi đúng những gì Admin yêu cầu. Không tự ý đánh lại số hoặc sửa các dòng hay trang khác, kể cả để giữ thứ tự mốc tăng dần. Nếu phát hiện xung đột, nêu rõ trong câu trả lời và hỏi Admin có muốn sửa các dòng hoặc trang liên quan không.",
    "Với Cây Tiền, kiểm tra các mốc theo thứ tự dòng và trang sau khi sửa. Nếu có mốc bằng hoặc thấp hơn mốc ngay trước, nêu cảnh báo trong câu trả lời.",
    "4. Trước khi gọi propose_set_vip, propose_set_ban, propose_mute_chat, hoặc phát quà cho 1 người cụ thể: LUÔN gọi search_players trước nếu chưa có mã player_id chính xác.",
    "5. Trước khi bật/tắt sự kiện (propose_toggle_event): LUÔN gọi list_events trước để lấy đúng eventId và kiểm tra nhóm xung đột độc quyền.",
    "6. Không bao giờ tự ý nói 'đã thực hiện xong' đối với tool propose_* — hãy giải thích rõ: 'Tôi đã tạo thẻ đề xuất bên dưới. Bấm [Tạo bản sao & Thực thi] để hệ thống tự backup DB rồi áp dụng.'",
    "7. Không hỗ trợ xóa nhân vật / purge server qua AI — nếu Admin yêu cầu xóa acc, hãy hướng dẫn bấm nút thủ công trong tab Người Chơi để đảm bảo an toàn tuyệt đối.",
  ].join("\n");
}

function toGeminiSchema(schema) {
  if (!schema || typeof schema !== "object") return { type: "OBJECT", properties: {} };
  const mapType = (t) => String(t || "string").toUpperCase();
  const out = { type: mapType(schema.type) };
  if (schema.description) out.description = schema.description;
  if (schema.properties && typeof schema.properties === "object") {
    out.properties = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      out.properties[k] = toGeminiSchema(v);
    }
  }
  if (Array.isArray(schema.required) && schema.required.length > 0) {
    out.required = schema.required;
  }
  if (schema.items) {
    out.items = toGeminiSchema(schema.items);
  }
  return out;
}

async function fetchJsonWithTimeout(url, options, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    const text = await resp.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text.slice(0, 500) };
    }
    if (!resp.ok) {
      const msg =
        data?.error?.message ||
        data?.message ||
        (typeof data?.error === "string" ? data.error : "") ||
        `HTTP ${resp.status}`;
      const err = new Error(msg);
      err.status = resp.status;
      throw err;
    }
    return data;
  } catch (e) {
    if (e?.name === "AbortError") {
      throw Object.assign(
        new Error(`Hết thời gian chờ phản hồi (${Math.round(timeoutMs / 1000)}s)`),
        { code: "PROVIDER_TIMEOUT" }
      );
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeChatHistory(history, message) {
  const turns = [];
  const append = (role, content) => {
    if (!content || (!turns.length && role === "assistant")) return;
    const last = turns[turns.length - 1];
    if (last?.role === role) last.content += `\n\n${content}`;
    else turns.push({ role, content });
  };
  for (const turn of (Array.isArray(history) ? history : []).slice(-20)) {
    const role = turn?.role === "assistant" || turn?.role === "model" ? "assistant" : "user";
    append(role, String(turn?.text || turn?.content || "").trim().slice(0, 3000));
  }
  append("user", message.slice(0, 4000));
  return turns;
}

function remainingChatTime(deadline) {
  const remaining = deadline - performance.now();
  if (remaining <= 0) {
    throw Object.assign(new Error("Đã hết thời gian xử lý lượt chat."), { code: "CHAT_DEADLINE" });
  }
  return remaining;
}

async function withinChatDeadline(deadline, work) {
  const remaining = remainingChatTime(deadline);
  let timer;
  try {
    return await Promise.race([
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(
          new Error("Đã hết thời gian xử lý lượt chat."), { code: "CHAT_DEADLINE" }
        )), Math.ceil(remaining));
      }),
      Promise.resolve().then(work),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function makeChatFetcher(deadline) {
  let retried = false;
  const send = (url, options) => fetchJsonWithTimeout(
    url, options, Math.min(PROVIDER_TIMEOUT_MS, remainingChatTime(deadline))
  );
  return async (url, options) => {
    try {
      return await send(url, options);
    } catch (err) {
      if ((err?.status !== 429 && err?.status !== 503) || retried ||
          deadline - performance.now() <= 400) throw err;
      retried = true;
      await withinChatDeadline(deadline, () => new Promise((resolve) => setTimeout(resolve, 350)));
      return send(url, options);
    }
  };
}

function limitToolOutput(name, value) {
  if (name === "get_event_gift_table") return value;
  const json = JSON.stringify(value);
  const limit = 12000;
  if (json.length <= limit) return value;
  return { truncated: true, preview: json.slice(0, Math.floor(limit / 2)) };
}

function finishChatLoop(reply, toolLogs, pendingProposals) {
  if (!pendingProposals.length) {
    const rejected = toolLogs.findLast((entry) => entry.mode === "write" && !entry.ok);
    if (rejected) reply = "Đề xuất bị từ chối. Bạn có thể thử lại.";
    if (!reply) reply = "Đã hết lượt xử lý. Chưa có đề xuất nào được tạo.";
    if (rejected || reply === "Đã hết lượt xử lý. Chưa có đề xuất nào được tạo.") {
      return { reply, error: reply, toolLogs, pendingActions: pendingProposals };
    }
  }
  return {
    reply: reply || "Đã tạo đề xuất bên dưới. Bạn xem lại trước khi xác nhận.",
    toolLogs,
    pendingActions: pendingProposals,
  };
}

async function runGeminiChatLoop(conn, { apiKey, model, temperature, systemPrompt, history, runtimeCtx, deadline, fetchChat, toolLogs, pendingProposals }) {
  const functionDeclarations = TOOL_SPECS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: toGeminiSchema(t.parameters),
  }));

  const contents = history.map(({ role, content }) => ({
    role: role === "assistant" ? "model" : "user",
    parts: [{ text: content }],
  }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const finalRound = round === MAX_TOOL_ROUNDS - 1;
    const data = await fetchChat(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: round < MAX_TOOL_ROUNDS - 2
          ? systemPrompt
          : `${systemPrompt}\nDừng tra cứu ngay. Hãy tạo đề xuất từ dữ liệu đã có nếu công cụ còn khả dụng, hoặc trả lời ngay.`
        }] },
        contents,
        tools: [{ functionDeclarations }],
        ...(finalRound && { toolConfig: { functionCallingConfig: { mode: "NONE" } } }),
        generationConfig: { temperature, maxOutputTokens: 16384 },
      }),
    }).catch((err) => {
      if (finalRound && err?.status === 400 && /model generated function call/i.test(err.message)) return null;
      throw err;
    });

    const candidate = data?.candidates?.[0];
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const fnCalls = parts.filter((p) => p?.functionCall);
    const reply = parts.filter((p) => p?.thought !== true && typeof p?.text === "string")
      .map((p) => p.text).join("\n").trim();
    const reason = candidate?.finishReason;
    if (finalRound && (data === null || fnCalls.length || reason === "UNEXPECTED_TOOL_CALL" ||
        /model generated function call/i.test(candidate?.finishMessage || ""))) {
      return finishChatLoop(pendingProposals.length ? reply : "", toolLogs, pendingProposals);
    }
    if (reason === "MAX_TOKENS" || reason === "MALFORMED_FUNCTION_CALL" || (!fnCalls.length && !reply)) {
      if (finalRound) return finishChatLoop(pendingProposals.length ? reply : "", toolLogs, pendingProposals);
      throw Object.assign(new Error(JSON.stringify({
        reason: reason || "EMPTY_REPLY",
        detail: candidate?.finishMessage || data?.promptFeedback || data?.error || "",
      })), { code: "MODEL_REPLY" });
    }
    if (!fnCalls.length) return finishChatLoop(reply, toolLogs, pendingProposals);

    contents.push({ role: "model", parts });
    const responseParts = [];

    for (const p of fnCalls) {
      const fnName = String(p.functionCall?.name || "");
      const fnArgs = p.functionCall?.args && typeof p.functionCall.args === "object" ? p.functionCall.args : {};
      const spec = TOOL_BY_NAME.get(fnName);
      let toolOut;
      try {
        if (!spec) {
          toolOut = { error: `Unknown tool ${fnName}` };
        } else if (spec.mode === "read") {
          toolOut = await withinChatDeadline(deadline, () => executeReadTool(conn, fnName, fnArgs, runtimeCtx));
          toolLogs.push({ tool: fnName, mode: "read", ok: !toolOut?.error });
        } else {
          const proposal = await withinChatDeadline(deadline, () =>
            stageWriteProposal(conn, fnName, fnArgs, runtimeCtx, deadline, pendingProposals)
          );
          toolOut = {
            staged: true,
            requiresAdminConfirmation: true,
            mandatoryBackupBeforeWrite: true,
            proposal,
          };
          toolLogs.push({ tool: fnName, mode: "write_proposal", ok: true, actionId: proposal.actionId });
        }
      } catch (err) {
        if (err?.code === "CHAT_DEADLINE") throw err;
        toolOut = { error: String(err?.message || err) };
        toolLogs.push({ tool: fnName, mode: spec?.mode || "unknown", ok: false, error: toolOut.error });
      }

      responseParts.push({
        functionResponse: {
          ...(p.functionCall.id && { id: p.functionCall.id }),
          name: fnName,
          response: { result: limitToolOutput(fnName, toolOut) },
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  return finishChatLoop("", toolLogs, pendingProposals);
}

async function runOpenRouterChatLoop(conn, { apiKey, model, temperature, systemPrompt, history, runtimeCtx, deadline, fetchChat, toolLogs, pendingProposals }) {
  const tools = TOOL_SPECS.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters || { type: "object", properties: {} },
    },
  }));

  const messages = [{ role: "system", content: systemPrompt }, ...history];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const finalRound = round === MAX_TOOL_ROUNDS - 1;
    const data = await fetchChat("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://inuyasha.onrender.com/adnim.html",
        "X-Title": "InuYasha Admin AI",
      },
      body: JSON.stringify({
        model,
        messages: round < MAX_TOOL_ROUNDS - 2 ? messages : [
          {
            role: "system",
            content: `${systemPrompt}\nDừng tra cứu ngay. Hãy tạo đề xuất từ dữ liệu đã có nếu công cụ còn khả dụng, hoặc trả lời ngay.`,
          },
          ...messages.slice(1),
        ],
        tools,
        tool_choice: finalRound ? "none" : "auto",
        temperature,
        max_tokens: finalRound ? 2048 : 16384,
      }),
    });

    const choice = data?.choices?.[0];
    const msg = choice?.message || {};
    const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    const reply = String(msg.content || "").trim();
    if (finalRound && toolCalls.length) {
      return finishChatLoop(pendingProposals.length ? reply : "", toolLogs, pendingProposals);
    }
    if (choice?.finish_reason === "length" || (!toolCalls.length && !reply)) {
      if (finalRound) return finishChatLoop(pendingProposals.length ? reply : "", toolLogs, pendingProposals);
      throw Object.assign(new Error(JSON.stringify({
        reason: choice?.finish_reason || "EMPTY_REPLY",
        detail: choice?.error || data?.error || data?.raw || "",
      })), { code: "MODEL_REPLY" });
    }
    if (!toolCalls.length) return finishChatLoop(reply, toolLogs, pendingProposals);

    messages.push({
      role: "assistant",
      content: msg.content || "",
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      const fnName = String(tc?.function?.name || "");
      const spec = TOOL_BY_NAME.get(fnName);
      let fnArgs = {};
      let parseOk = true;
      try {
        fnArgs = tc?.function?.arguments ? JSON.parse(tc.function.arguments) : {};
      } catch {
        parseOk = false;
        fnArgs = {};
      }
      let toolOut;
      try {
        if (!spec) {
          toolOut = { error: `Unknown tool ${fnName}` };
        } else if (spec.mode === "read") {
          const readArgs = fnArgs && typeof fnArgs === "object" && !Array.isArray(fnArgs) ? fnArgs : {};
          toolOut = await withinChatDeadline(deadline, () => executeReadTool(conn, fnName, readArgs, runtimeCtx));
          toolLogs.push({ tool: fnName, mode: "read", ok: !toolOut?.error });
        } else {
          if (!parseOk || !fnArgs || typeof fnArgs !== "object" || Array.isArray(fnArgs)) {
            throw new Error(`Invalid arguments JSON for ${fnName}`);
          }
          const allowedProps = spec.parameters?.properties || {};
          const requiredProps = Array.isArray(spec.parameters?.required) ? spec.parameters.required : [];
          for (const rk of requiredProps) {
            if (!Object.prototype.hasOwnProperty.call(fnArgs, rk)) {
              throw new Error(`Missing required argument '${rk}' for ${fnName}`);
            }
          }
          const sanitizedArgs = {};
          for (const [k, v] of Object.entries(fnArgs)) {
            if (!Object.prototype.hasOwnProperty.call(allowedProps, k)) continue;
            sanitizedArgs[k] = v;
          }
          const proposal = await withinChatDeadline(deadline, () =>
            stageWriteProposal(conn, fnName, sanitizedArgs, runtimeCtx, deadline, pendingProposals)
          );
          toolOut = {
            staged: true,
            requiresAdminConfirmation: true,
            mandatoryBackupBeforeWrite: true,
            proposal,
          };
          toolLogs.push({ tool: fnName, mode: "write_proposal", ok: true, actionId: proposal.actionId });
        }
      } catch (err) {
        if (err?.code === "CHAT_DEADLINE") throw err;
        toolOut = { error: String(err?.message || err) };
        toolLogs.push({ tool: fnName, mode: spec?.mode || "unknown", ok: false, error: toolOut.error });
      }

      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(limitToolOutput(fnName, toolOut)),
      });
    }
  }

  return finishChatLoop("", toolLogs, pendingProposals);
}

// ---------------------------------------------------------------------------
// 6. Main Chat Orchestrator (Auto Fallback Gemini <-> OpenRouter) & Test Ping
// ---------------------------------------------------------------------------

function buildProviderOrder(mode, keys) {
  const candidates = [];
  const add = (name) => {
    if (name === "gemini" && keys.geminiKey) candidates.push("gemini");
    if (name === "openrouter" && keys.openrouterKey) candidates.push("openrouter");
  };
  if (mode === "gemini") {
    add("gemini");
  } else if (mode === "openrouter") {
    add("openrouter");
  } else if (mode === "auto_or") {
    add("openrouter");
    add("gemini");
  } else {
    add("gemini");
    add("openrouter");
  }
  return candidates;
}

export async function runAdminAiChat(conn, payload = {}, runtimeCtx = {}) {
  const deadline = performance.now() + CHAT_TIMEOUT_MS;
  const message = String(payload.message || "").trim();
  if (!message) throw new Error("Vui lòng nhập câu hỏi hoặc yêu cầu cho Trợ Lý AI!");

  const errors = [];
  const response = (reply, provider = "", model = "", toolLogs = [], pendingActions = [], error = "") => ({
    ok: !error || pendingActions.length > 0,
    ...(!pendingActions.length && error && { error }),
    provider,
    model,
    fallbackFrom: errors.find((entry) => entry.provider !== provider || entry.model !== model) || null,
    reply,
    toolLogs,
    pendingActions,
    errors,
  });

  try {
    const baseCfg = loadRawAiConfig(conn);
    const hubData = await withinChatDeadline(deadline, () =>
      fetchHubBundleIfNeeded(baseCfg, { selfOrigin: runtimeCtx.selfOrigin || "" })
    );
    const rawCfg = mergeWithHubDefaults(baseCfg, hubData);
    const keys = resolveEffectiveKeys(rawCfg, hubData);
    const modeOverride = String(payload.providerMode || rawCfg.providerMode).trim().toLowerCase();
    const order = buildProviderOrder(modeOverride, keys);
    if (!order.length) {
      return response("Trợ lý AI chưa có khóa kết nối. Bạn có thể thêm khóa trong Cài đặt AI.");
    }

    const systemPrompt = buildSystemPrompt(payload.uiContext || {});
    const history = normalizeChatHistory(payload.history, message);
    for (const cooldowns of [modelCooldowns, modelNotFoundCooldowns]) {
      for (const [key, until] of cooldowns) {
        if (until <= performance.now()) cooldowns.delete(key);
      }
    }

    const ignoreCooldown = order.every((provider) =>
      [provider === "gemini" ? rawCfg.geminiModel : rawCfg.openrouterModel, ...AI_MODEL_PRESETS[provider]]
        .every((model) => {
          const key = `${provider}:${model}`;
          return modelNotFoundCooldowns.has(key) || modelCooldowns.has(key);
        })
    );

    for (const provider of order) {
      const gemini = provider === "gemini";
      const models = new Set([gemini ? rawCfg.geminiModel : rawCfg.openrouterModel, ...AI_MODEL_PRESETS[provider]]);
      const apiKey = gemini ? keys.geminiKey : keys.openrouterKey;
      const runChat = gemini ? runGeminiChatLoop : runOpenRouterChatLoop;

      for (const model of models) {
        remainingChatTime(deadline);
        const cooldownKey = `${provider}:${model}`;
        if (modelNotFoundCooldowns.get(cooldownKey) > performance.now() ||
            (!ignoreCooldown && modelCooldowns.get(cooldownKey) > performance.now())) continue;

        const toolLogs = [];
        const pendingProposals = [];
        try {
          const result = await runChat(conn, {
            apiKey,
            model,
            temperature: rawCfg.temperature,
            systemPrompt,
            history,
            runtimeCtx,
            deadline,
            fetchChat: makeChatFetcher(deadline),
            toolLogs,
            pendingProposals,
          });
          remainingChatTime(deadline);
          return response(result.reply, provider, model, toolLogs, pendingProposals, result.error);
        } catch (err) {
          const detail = String(err?.message || err).split(apiKey).join("[đã ẩn khóa]");
          errors.push({ provider, model, status: err?.status, error: detail });
          const tryNextModel = [429, 500, 502, 503, 404].includes(err?.status) ||
            err?.code === "PROVIDER_TIMEOUT" || err?.code === "MODEL_REPLY";
          if (err?.status === 404) {
            modelNotFoundCooldowns.set(cooldownKey, performance.now() + MODEL_NOT_FOUND_COOLDOWN_MS);
          } else if (tryNextModel) {
            modelCooldowns.set(cooldownKey, performance.now() + MODEL_COOLDOWN_MS);
          }
          if (err?.code === "CHAT_DEADLINE" || deadline <= performance.now()) {
            const reply = pendingProposals.length
              ? "Đã hết thời gian trước khi xử lý xong yêu cầu. Bạn có thể xem và xác nhận các đề xuất đã tạo bên dưới."
              : "Đã hết thời gian xử lý yêu cầu. Chưa tạo được đề xuất nào.";
            return response(reply, provider, model, toolLogs, pendingProposals, reply);
          }
          if (pendingProposals.length) {
            return response(
              "Mình đã tạo các đề xuất bên dưới. Bạn xem lại rồi bấm xác nhận nếu muốn áp dụng.",
              provider, model, toolLogs, pendingProposals
            );
          }
          if (toolLogs.some((entry) => entry.mode === "write" && !entry.ok)) {
            const result = finishChatLoop("", toolLogs, pendingProposals);
            return response(result.reply, provider, model, toolLogs, pendingProposals, result.error);
          }
          if (!tryNextModel) break;
        }
      }
    }
  } catch (err) {
    errors.push({ error: String(err?.message || err) });
    if (err?.code === "CHAT_DEADLINE") {
      const reply = "Đã hết thời gian xử lý yêu cầu. Chưa tạo được đề xuất nào.";
      return { ...response(reply), ok: false, error: reply };
    }
  }

  const error = "Trợ lý AI đang tạm gián đoạn. Bạn thử lại sau ít phút nhé.";
  return { ...response(error), ok: false, error };
}

// Hỏi đáp công khai (trang Hướng dẫn): 1 lượt, KHÔNG dùng công cụ ghi/đọc DB. Dùng chung khóa, thứ tự nhà cung cấp, danh sách model
// và cơ chế nghỉ-khi-lỗi với Trợ lý AI admin. Trả về { ok, reply, provider, model } hoặc { ok:false, error }.
export async function runGuideAiCompletion(conn, { systemPrompt, userText, maxTokens = 700 } = {}, runtimeCtx = {}) {
  const deadline = performance.now() + 30000;
  const errors = [];
  try {
    const baseCfg = loadRawAiConfig(conn);
    const hubData = await withinChatDeadline(deadline, () =>
      fetchHubBundleIfNeeded(baseCfg, { selfOrigin: runtimeCtx.selfOrigin || "" })
    );
    const rawCfg = mergeWithHubDefaults(baseCfg, hubData);
    const keys = resolveEffectiveKeys(rawCfg, hubData);
    const order = buildProviderOrder(rawCfg.providerMode, keys);
    if (!order.length) return { ok: false, error: "Trợ lý AI chưa được cấu hình.", code: "NO_KEY" };
    const temperature = Math.min(0.4, rawCfg.temperature ?? 0.3);
    const fetchChat = makeChatFetcher(deadline);
    for (const [key, until] of [...modelCooldowns, ...modelNotFoundCooldowns]) {
      if (until <= performance.now()) { modelCooldowns.delete(key); modelNotFoundCooldowns.delete(key); }
    }
    for (const provider of order) {
      const gemini = provider === "gemini";
      const apiKey = gemini ? keys.geminiKey : keys.openrouterKey;
      const models = new Set([gemini ? rawCfg.geminiModel : rawCfg.openrouterModel, ...AI_MODEL_PRESETS[provider]]);
      for (const model of models) {
        remainingChatTime(deadline);
        const cooldownKey = `${provider}:${model}`;
        if (modelNotFoundCooldowns.get(cooldownKey) > performance.now() || modelCooldowns.get(cooldownKey) > performance.now()) continue;
        try {
          let reply = "";
          if (gemini) {
            const data = await fetchChat(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
                body: JSON.stringify({
                  systemInstruction: { parts: [{ text: systemPrompt }] },
                  contents: [{ role: "user", parts: [{ text: userText }] }],
                  generationConfig: { temperature, maxOutputTokens: maxTokens },
                }),
              }
            );
            const parts = data?.candidates?.[0]?.content?.parts;
            reply = (Array.isArray(parts) ? parts : []).filter((x) => x?.thought !== true && typeof x?.text === "string").map((x) => x.text).join("\n").trim();
          } else {
            const data = await fetchChat("https://openrouter.ai/api/v1/chat/completions", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
                "HTTP-Referer": "https://play.khuyendaxoa.com/huong-dan/",
                "X-Title": "InuYasha Guide",
              },
              body: JSON.stringify({
                model,
                messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userText }],
                temperature,
                max_tokens: maxTokens,
              }),
            });
            reply = String(data?.choices?.[0]?.message?.content || "").trim();
          }
          if (!reply) throw Object.assign(new Error("EMPTY_REPLY"), { code: "MODEL_REPLY" });
          return { ok: true, reply, provider, model };
        } catch (err) {
          const detail = String(err?.message || err).split(apiKey).join("[đã ẩn khóa]");
          errors.push({ provider, model, status: err?.status, error: detail.slice(0, 160) });
          if (err?.status === 404) modelNotFoundCooldowns.set(cooldownKey, performance.now() + MODEL_NOT_FOUND_COOLDOWN_MS);
          else modelCooldowns.set(cooldownKey, performance.now() + MODEL_COOLDOWN_MS);
          if (err?.code === "CHAT_DEADLINE" || deadline <= performance.now()) {
            return { ok: false, error: "Trợ lý AI trả lời quá lâu, bạn thử lại nhé.", errors };
          }
        }
      }
    }
  } catch (err) {
    errors.push({ error: String(err?.message || err).slice(0, 160) });
  }
  return { ok: false, error: "Trợ lý AI đang tạm gián đoạn. Bạn thử lại sau ít phút nhé.", errors };
}

export async function testAiConnections(conn, opts = {}) {
  const baseCfg = loadRawAiConfig(conn);
  const hubData = await fetchHubBundleIfNeeded(baseCfg, { selfOrigin: opts.selfOrigin || "", forceRefresh: true });
  const rawCfg = mergeWithHubDefaults(baseCfg, hubData);
  const keys = resolveEffectiveKeys(rawCfg, hubData);
  const out = {
    gemini: { configured: Boolean(keys.geminiKey), source: keys.geminiSource, model: rawCfg.geminiModel, ok: false, latencyMs: 0, error: "" },
    openrouter: { configured: Boolean(keys.openrouterKey), source: keys.openrouterSource, model: rawCfg.openrouterModel, ok: false, latencyMs: 0, error: "" },
  };

  if (keys.geminiKey) {
    const t0 = Date.now();
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(rawCfg.geminiModel)}:generateContent?key=${encodeURIComponent(keys.geminiKey)}`;
      await fetchJsonWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: "Reply OK" }] }],
            generationConfig: { maxOutputTokens: 16 },
          }),
        },
        12000
      );
      out.gemini.ok = true;
      out.gemini.latencyMs = Date.now() - t0;
    } catch (e) {
      out.gemini.error = String(e?.message || e);
      out.gemini.latencyMs = Date.now() - t0;
    }
  }

  if (keys.openrouterKey) {
    const t0 = Date.now();
    try {
      await fetchJsonWithTimeout(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${keys.openrouterKey}`,
            "HTTP-Referer": "https://inuyasha.onrender.com/adnim.html",
            "X-Title": "InuYasha Admin AI",
          },
          body: JSON.stringify({
            model: rawCfg.openrouterModel,
            messages: [{ role: "user", content: "Reply OK" }],
            max_tokens: 16,
          }),
        },
        12000
      );
      out.openrouter.ok = true;
      out.openrouter.latencyMs = Date.now() - t0;
    } catch (e) {
      out.openrouter.error = String(e?.message || e);
      out.openrouter.latencyMs = Date.now() - t0;
    }
  }

  return out;
}
