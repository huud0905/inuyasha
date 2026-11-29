/**
 * Live Admin Control Plane Engine for InuYasha Web.
 * Stores all dynamic server configs, events, notices, module toggles, and global reward campaigns
 * inside `player_feature_state` under GLOBAL_SCOPE ("__global__"), so everything syncs automatically
 * to Turso with ZERO schema migrations and ZERO Cloudflare DO SQLite writes.
 */

import { getEnvVar, loadItems, nowTs, uuid4 } from "./runtime_env.js";
import * as mp from "./multiplayer_store.js";
import { grant_reward_list } from "./rpc_common.js";

export const DEFAULT_SYSTEM_CONFIG = Object.freeze({
  unlimitedMode: getEnvVar("INU_UNLIMITED_MODE", "1") !== "0",
  redRecruitEnabled: getEnvVar("INU_RED_RECRUIT", "1") !== "0",
  storyDifficultyMult: 1.0,
  storyGoldMult: 1.0,
  storyExpMult: 1.0,
  maintenanceMode: false,
  maintenanceMsg: "Máy chủ đang bảo trì nâng cấp, vui lòng quay lại sau ít phút!",
});

export const DEFAULT_MODULES = [
  { SubModuleId: 1000, OrderNum: 1, IfOpen: 1, Name: "Chiến Dịch (Mạo Hiểm)" },
  { SubModuleId: 1100, OrderNum: 2, IfOpen: 1, Name: "Đội Hình & Tướng" },
  { SubModuleId: 1200, OrderNum: 3, IfOpen: 1, Name: "Túi Đồ" },
  { SubModuleId: 1300, OrderNum: 4, IfOpen: 1, Name: "Cửa Hàng" },
  { SubModuleId: 1400, OrderNum: 5, IfOpen: 1, Name: "Chiêu Mộ" },
  { SubModuleId: 2702, OrderNum: 6, IfOpen: 1, Name: "Phúc Lợi / Điểm Danh" },
  { SubModuleId: 2706, OrderNum: 7, IfOpen: 1, Name: "HĐ Đặc Sắc - Thể Lực Miễn Phí" },
  { SubModuleId: 2711, OrderNum: 8, IfOpen: 1, Name: "HĐ Đặc Sắc - Chiêu Tài Miêu" },
  { SubModuleId: 2712, OrderNum: 9, IfOpen: 1, Name: "HĐ Đặc Sắc - Điểm Danh Tháng" },
  { SubModuleId: 2704, OrderNum: 10, IfOpen: 1, Name: "HĐ Đặc Sắc - Phúc Lợi VIP" },
  { SubModuleId: 2703, OrderNum: 11, IfOpen: 1, Name: "HĐ Đặc Sắc - Quỹ Trưởng Thành" },
  { SubModuleId: 2716, OrderNum: 12, IfOpen: 1, Name: "HĐ Đặc Sắc - Giftcode" },
  { SubModuleId: 3300, OrderNum: 13, IfOpen: 1, Name: "Nạp Tiền" },
  { SubModuleId: 6100, OrderNum: 14, IfOpen: 1, Name: "Đấu Liên Server (PVPInter)" },
  { SubModuleId: 2400, OrderNum: 15, IfOpen: 1, Name: "Trung Tâm Lĩnh Thưởng (Nhận Quà Admin)" },
  { SubModuleId: 3100, OrderNum: 16, IfOpen: 1, Name: "Nạp Lần Đầu (FirstRecharge)" },
  { SubModuleId: 3700, OrderNum: 16, IfOpen: 0, Name: "Quà Online (OnlineReward)" },
  { SubModuleId: 6701, OrderNum: 17, IfOpen: 0, Name: "Bảng Xếp Hạng (LeaderBoard)" },
  { SubModuleId: 6300, OrderNum: 18, IfOpen: 0, Name: "Vui Noel / Lễ Hội (Festival)" },
  { SubModuleId: 6400, OrderNum: 19, IfOpen: 0, Name: "Hoạt Động Chung (CommonHoliday)" },
  { SubModuleId: 7400, OrderNum: 20, IfOpen: 0, Name: "Thú Cưng (Pet)" },
  { SubModuleId: 7500, OrderNum: 21, IfOpen: 0, Name: "Thú Cưng Xuất Chiến (PetOut)" },
  { SubModuleId: 2717, OrderNum: 22, IfOpen: 0, Name: "Chia Sẻ Facebook (Đã bỏ)" },
  { SubModuleId: 2714, OrderNum: 23, IfOpen: 0, Name: "Chia Sẻ WeChat (CN)" },
  { SubModuleId: 2715, OrderNum: 24, IfOpen: 0, Name: "Chia Sẻ Weibo (CN)" },
  { SubModuleId: 4100, OrderNum: 25, IfOpen: 0, Name: "Đạn Mạc (Barrage)" },
  { SubModuleId: 5900, OrderNum: 26, IfOpen: 0, Name: "Giao Diện Năm Mới (CN)" },
  { SubModuleId: 9600, OrderNum: 27, IfOpen: 0, Name: "Chuyển Đổi Hoạt Hình (CartoonSwitch)" },
];

export const EVENT_PRESETS = [
  // 1. Chiêu Mộ Thần Tướng (9300)
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 81, activityEnumId: 81, name: "Chiêu Mộ Thần Tướng A (InuYasha / Sesshomaru / Naraku)" },
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 82, activityEnumId: 82, name: "Chiêu Mộ Thần Tướng B (Inu no Taishou / Midoriko / Takemaru)" },
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 83, activityEnumId: 83, name: "Chiêu Mộ Thần Tướng D (Tứ Đấu Thần / Inu Kimi)" },
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 84, activityEnumId: 84, name: "Chiêu Mộ Thần Tướng I (InuYasha / Inu no Taishou / Kikyo)" },
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 85, activityEnumId: 85, name: "Chiêu Mộ Thần Tướng S (Sesshomaru / Midoriko / Kanade Hime)" },
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 86, activityEnumId: 86, name: "Chiêu Mộ Thần Tướng N (Naraku / Takemaru / Kaguya)" },

  // 2. Sự Kiện Nạp & Tiêu (44xx)
  { category: "Nạp & Tiêu Hạn Giờ", moduleSub: 4401, activityId: 4401, activityEnumId: 1, name: "Hạn Giờ - Nạp Đơn" },
  { category: "Nạp & Tiêu Hạn Giờ", moduleSub: 4402, activityId: 4402, activityEnumId: 2, name: "Hạn Giờ - Tích Nạp" },
  { category: "Nạp & Tiêu Hạn Giờ", moduleSub: 4403, activityId: 4403, activityEnumId: 3, name: "Hạn Giờ - Tích Tiêu" },
  { category: "Nạp & Tiêu Hạn Giờ", moduleSub: 4405, activityId: 4405, activityEnumId: 5, name: "Hạn Giờ - Nạp Tích Lũy Ngày" },
  { category: "Nạp & Tiêu Hạn Giờ", moduleSub: 4407, activityId: 4407, activityEnumId: 7, name: "Nhân Đôi Kim Cương" },
  { category: "Nạp & Tiêu Hạn Giờ", moduleSub: 4429, activityId: 4429, activityEnumId: 29, name: "Nạp Đơn Chọn Quà (Hảo Lễ)" },

  // 3. Sự Kiện Vui Chơi & Quay Thưởng
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4406, activityId: 4406, activityEnumId: 6, name: "Hạn Giờ - Đổi Quà" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4409, activityId: 4409, activityEnumId: 9, name: "Cây Ước Nguyện" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4410, activityId: 4410, activityEnumId: 10, name: "Thần Binh Hạn Giờ" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4412, activityId: 4412, activityEnumId: 12, name: "Vòng Quay Bảo Khố" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4426, activityId: 4426, activityEnumId: 26, name: "Đập Trứng Vàng" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4427, activityId: 4427, activityEnumId: 27, name: "Đăng Nhập Tích Lũy" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4428, activityId: 4428, activityEnumId: 28, name: "Shop Tích Điểm" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4432, activityId: 4432, activityEnumId: 32, name: "Cây Tiền (Rung Cây Tài Lộc)" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4700, activityId: 4700, activityEnumId: 4700, name: "Nhiệm Vụ Hạn Giờ" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 6800, activityId: 6800, activityEnumId: 6800, name: "Giờ Vàng Giá Sốc (Săn Sale)" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 6900, activityId: 6900, activityEnumId: 6900, name: "Treo Thưởng Hạn Giờ" },

  // 4. Phúc Lợi x2 & Giảm Giá (4413..4420)
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4413, activityId: 4413, activityEnumId: 13, name: "Phúc Lợi Đấu Trường" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4414, activityId: 4414, activityEnumId: 14, name: "Phúc Lợi Đấu Võ Đại Hội" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4415, activityId: 4415, activityEnumId: 15, name: "Phúc Lợi Kim Khố" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4416, activityId: 4416, activityEnumId: 16, name: "Giảm Giá Triệu Hồi Trang Bị" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4417, activityId: 4417, activityEnumId: 17, name: "Giảm Giá Chiêu Mộ Tướng" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4418, activityId: 4418, activityEnumId: 18, name: "Bạo Kích Ghép Trang Bị" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4419, activityId: 4419, activityEnumId: 19, name: "Bạo Kích Triệu Hồi Trang Bị" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4420, activityId: 4420, activityEnumId: 20, name: "x2 Chiến Công Huyết Chiến Yêu Vực" },

  // 5. Đua Top Xếp Hạng (4421, 4422, 4430)
  { category: "Đua Top Xếp Hạng", moduleSub: 4421, activityId: 4421, activityEnumId: 21, name: "Đua Top Nạp" },
  { category: "Đua Top Xếp Hạng", moduleSub: 4422, activityId: 4422, activityEnumId: 22, name: "Đua Top Tiêu Phí" },
  { category: "Đua Top Xếp Hạng", moduleSub: 4430, activityId: 4430, activityEnumId: 30, name: "Đua Top Tích Điểm (Năng Động)" },

  // 6. Sự Kiện Lễ Hội (63xx)
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6301, activityId: 6301, activityEnumId: 1, name: "Lễ Hội - Tích Nạp" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6302, activityId: 6302, activityEnumId: 2, name: "Lễ Hội - Nạp Đơn" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6303, activityId: 6303, activityEnumId: 3, name: "Lễ Hội - Đổi Quà" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6304, activityId: 6304, activityEnumId: 4, name: "Lễ Hội - Vòng Quay Bảo Khố" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6305, activityId: 6305, activityEnumId: 5, name: "Lễ Hội - Cây Tiền" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6306, activityId: 6306, activityEnumId: 6, name: "Lễ Hội - Đập Trứng Vàng" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6308, activityId: 6308, activityEnumId: 8, name: "Lễ Hội - Đăng Nhập" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6309, activityId: 6309, activityEnumId: 9, name: "Lễ Hội - Tích Tiêu" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6311, activityId: 6311, activityEnumId: 11, name: "Lễ Hội - Shop Tích Điểm" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6313, activityId: 6313, activityEnumId: 13, name: "Lễ Hội - Đua Top Tích Điểm" },
  { category: "Lễ Hội (Festival 63xx)", moduleSub: 6314, activityId: 6314, activityEnumId: 14, name: "Lễ Hội - Nạp Chọn Quà" },

  // 7. Sự Kiện Chung (64xx)
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6401, activityId: 6401, activityEnumId: 1, name: "Sự Kiện Chung - Tích Nạp" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6402, activityId: 6402, activityEnumId: 2, name: "Sự Kiện Chung - Nạp Đơn" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6403, activityId: 6403, activityEnumId: 3, name: "Sự Kiện Chung - Đổi Quà" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6404, activityId: 6404, activityEnumId: 4, name: "Sự Kiện Chung - Vòng Quay Bảo Khố" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6405, activityId: 6405, activityEnumId: 5, name: "Sự Kiện Chung - Cây Tiền" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6406, activityId: 6406, activityEnumId: 6, name: "Sự Kiện Chung - Đập Trứng Vàng" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6408, activityId: 6408, activityEnumId: 8, name: "Sự Kiện Chung - Đăng Nhập" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6409, activityId: 6409, activityEnumId: 9, name: "Sự Kiện Chung - Tích Tiêu" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6411, activityId: 6411, activityEnumId: 11, name: "Sự Kiện Chung - Shop Tích Điểm" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6413, activityId: 6413, activityEnumId: 13, name: "Sự Kiện Chung - Đua Top Tích Điểm" },
  { category: "Sự Kiện Chung (64xx)", moduleSub: 6414, activityId: 6414, activityEnumId: 14, name: "Sự Kiện Chung - Nạp Chọn Quà" },
];

// In-memory fast cache synchronized per-process/DO when config is loaded or updated
let _liveSysConfig = { ...DEFAULT_SYSTEM_CONFIG };
let _liveTimedActivities = null;
let _liveModulesInfo = null;
let _liveSyncVersion = Math.floor(Date.now() / 1000);

export function bumpLiveSyncVersion() {
  _liveSyncVersion = Math.max(_liveSyncVersion + 1, Math.floor(Date.now() / 1000));
  return _liveSyncVersion;
}

export function getLiveSyncVersion() {
  return _liveSyncVersion;
}

export function getCachedModulesInfo() {
  return _liveModulesInfo;
}

function defaultEventsList() {
  return [
    {
      id: "evt-red-recruit-81",
      moduleSub: 9300,
      activityId: 81,
      activityEnumId: 81,
      name: "Chiêu Mộ Thần Tướng A (InuYasha / Sesshomaru / Naraku)",
      startDate: "2025-01-01 00:00:00",
      endDate: "2099-12-31 23:59:59",
      xssx: 1,
      enabled: true,
    },
    {
      id: "evt-4409-wishing-tree",
      moduleSub: 4409,
      activityId: 4409,
      activityEnumId: 9,
      name: "Cây Ước Nguyện",
      startDate: "2025-01-01 00:00:00",
      endDate: "2099-12-31 23:59:59",
      xssx: 2,
      enabled: true,
    },
    {
      id: "evt-4412-luck-draw",
      moduleSub: 4412,
      activityId: 4412,
      activityEnumId: 12,
      name: "Vòng Quay Bảo Khố",
      startDate: "2025-01-01 00:00:00",
      endDate: "2099-12-31 23:59:59",
      xssx: 3,
      enabled: true,
    },
    {
      id: "evt-4426-smash-eggs",
      moduleSub: 4426,
      activityId: 4426,
      activityEnumId: 26,
      name: "Đập Trứng Vàng",
      startDate: "2025-01-01 00:00:00",
      endDate: "2099-12-31 23:59:59",
      xssx: 4,
      enabled: true,
    },
    {
      id: "evt-4427-day-login",
      moduleSub: 4427,
      activityId: 4427,
      activityEnumId: 27,
      name: "Đăng Nhập Tích Lũy",
      startDate: "2025-01-01 00:00:00",
      endDate: "2099-12-31 23:59:59",
      xssx: 5,
      enabled: true,
    },
  ];
}

function parseDateTimeToSec(str) {
  if (!str) return 0;
  const s = String(str).trim().replace(" ", "T");
  // Treat naive timestamps as UTC+7 (Vietnam time)
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s);
  const ms = Date.parse(hasTz ? s : `${s}+07:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

export function getSystemConfig(conn) {
  if (!conn) return { ..._liveSysConfig };
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_system_config", () => ({
    ...DEFAULT_SYSTEM_CONFIG,
  }));
  const cfg = {
    unlimitedMode: raw.unlimitedMode !== undefined ? Boolean(raw.unlimitedMode) : DEFAULT_SYSTEM_CONFIG.unlimitedMode,
    redRecruitEnabled: raw.redRecruitEnabled !== undefined ? Boolean(raw.redRecruitEnabled) : DEFAULT_SYSTEM_CONFIG.redRecruitEnabled,
    storyDifficultyMult: Math.max(0.25, Math.min(3.0, Number(raw.storyDifficultyMult) || 1.0)),
    storyGoldMult: Math.max(0.25, Math.min(10.0, Number(raw.storyGoldMult) || 1.0)),
    storyExpMult: Math.max(0.25, Math.min(10.0, Number(raw.storyExpMult) || 1.0)),
    maintenanceMode: Boolean(raw.maintenanceMode),
    maintenanceMsg: String(raw.maintenanceMsg || DEFAULT_SYSTEM_CONFIG.maintenanceMsg),
  };
  _liveSysConfig = cfg;
  return cfg;
}

export function getCachedSystemConfig() {
  return _liveSysConfig;
}

export function saveSystemConfig(conn, patch) {
  const cur = getSystemConfig(conn);
  const next = {
    unlimitedMode: patch.unlimitedMode !== undefined ? Boolean(patch.unlimitedMode) : cur.unlimitedMode,
    redRecruitEnabled: patch.redRecruitEnabled !== undefined ? Boolean(patch.redRecruitEnabled) : cur.redRecruitEnabled,
    storyDifficultyMult:
      patch.storyDifficultyMult !== undefined
        ? Math.max(0.25, Math.min(3.0, Number(patch.storyDifficultyMult) || 1.0))
        : cur.storyDifficultyMult,
    storyGoldMult:
      patch.storyGoldMult !== undefined
        ? Math.max(0.25, Math.min(10.0, Number(patch.storyGoldMult) || 1.0))
        : cur.storyGoldMult,
    storyExpMult:
      patch.storyExpMult !== undefined
        ? Math.max(0.25, Math.min(10.0, Number(patch.storyExpMult) || 1.0))
        : cur.storyExpMult,
    maintenanceMode: patch.maintenanceMode !== undefined ? Boolean(patch.maintenanceMode) : cur.maintenanceMode,
    maintenanceMsg:
      patch.maintenanceMsg !== undefined
        ? String(patch.maintenanceMsg || DEFAULT_SYSTEM_CONFIG.maintenanceMsg).slice(0, 300)
        : cur.maintenanceMsg,
  };
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_system_config", next);
  _liveSysConfig = next;
  return next;
}

export function getAdminEvents(conn) {
  if (!conn) return defaultEventsList();
  const state = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_events", () => ({
    list: defaultEventsList(),
  }));
  return Array.isArray(state.list) ? state.list : defaultEventsList();
}

export function saveAdminEvents(conn, list) {
  const clean = (Array.isArray(list) ? list : []).map((e, idx) => ({
    id: String(e.id || `evt-${Date.now()}-${idx}`),
    moduleSub: mp.safeInt(e.moduleSub, 9300),
    activityId: mp.safeInt(e.activityId, mp.safeInt(e.moduleSub, 81)),
    activityEnumId: mp.safeInt(e.activityEnumId, mp.safeInt(e.activityId, 81)),
    name: String(e.name || "Sự Kiện").trim().slice(0, 80),
    startDate: String(e.startDate || "2025-01-01 00:00:00").trim(),
    endDate: String(e.endDate || "2099-12-31 23:59:59").trim(),
    xssx: mp.safeInt(e.xssx, idx + 1),
    enabled: Boolean(e.enabled),
  }));
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_events", { list: clean });
  return clean;
}

export function getActiveTimedActivityOpenInfo(conn, nowSec = null) {
  const now = nowSec ?? nowTs();
  const events = getAdminEvents(conn);
  const out = {};
  for (const ev of events) {
    if (!ev.enabled) continue;
    const startTs = parseDateTimeToSec(ev.startDate);
    const endTs = parseDateTimeToSec(ev.endDate);
    if (startTs > 0 && now < startTs) continue;
    if (endTs > 0 && now > endTs) continue;
    const key = String(ev.moduleSub);
    if (!out[key]) out[key] = [];
    out[key].push({
      ActivityId: ev.activityId,
      Name: ev.name,
      EndDate: endTs || (now + 7 * 86400),
      Xssx: ev.xssx || 1,
      ExtraInfo: { ActivityEnumId: ev.activityEnumId },
    });
  }
  _liveTimedActivities = out;
  return out;
}

export function getCachedTimedActivityOpenInfo() {
  if (_liveTimedActivities) return _liveTimedActivities;
  return getActiveTimedActivityOpenInfo(null);
}

export function getActiveTimedRecruitEnumId(conn, preferredEnumId = 0) {
  const active = getActiveTimedActivityOpenInfo(conn);
  const list = active && Array.isArray(active["9300"]) ? active["9300"] : [];
  const pref = mp.safeInt(preferredEnumId, 0);
  if (pref >= 81 && pref <= 86) {
    if (list.length === 0) return pref;
    const matched = list.find(
      (it) => mp.safeInt(it?.ExtraInfo?.ActivityEnumId ?? it?.ActivityId, 0) === pref
    );
    if (matched) return pref;
  }
  if (list.length > 0) {
    const eid = mp.safeInt(list[0]?.ExtraInfo?.ActivityEnumId ?? list[0]?.ActivityId, 81);
    if (eid >= 81 && eid <= 86) return eid;
  }
  return pref >= 81 && pref <= 86 ? pref : 81;
}

export function getActiveEventEndTime(conn, opts = {}, fallbackTs = null) {
  const now = nowTs();
  const fallback = fallbackTs ?? (now + 30 * 86400);
  const reqActId = mp.safeInt(opts?.activityId, 0);
  const reqEnumId = mp.safeInt(opts?.activityEnumId, 0);
  const moduleSubs = Array.isArray(opts?.moduleSubs) ? opts.moduleSubs.map((m) => String(m)) : [];
  const active = getActiveTimedActivityOpenInfo(conn, now);

  if (reqEnumId > 0 && active && typeof active === "object") {
    for (const [mKey, arr] of Object.entries(active)) {
      if (moduleSubs.length > 0 && !moduleSubs.includes(String(mKey))) continue;
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        const eid = mp.safeInt(item?.ExtraInfo?.ActivityEnumId ?? item?.ActivityId, 0);
        if (eid === reqEnumId && mp.safeInt(item?.EndDate, 0) > 0) {
          return mp.safeInt(item.EndDate, fallback);
        }
      }
    }
  }

  if (reqActId > 0 && active && typeof active === "object") {
    for (const [mKey, arr] of Object.entries(active)) {
      if (moduleSubs.length > 0 && !moduleSubs.includes(String(mKey))) continue;
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (mp.safeInt(item?.ActivityId, 0) === reqActId && mp.safeInt(item?.EndDate, 0) > 0) {
          return mp.safeInt(item.EndDate, fallback);
        }
      }
    }
    for (const arr of Object.values(active)) {
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        if (mp.safeInt(item?.ActivityId, 0) === reqActId && mp.safeInt(item?.EndDate, 0) > 0) {
          return mp.safeInt(item.EndDate, fallback);
        }
      }
    }
  }

  if (moduleSubs.length > 0 && active && typeof active === "object") {
    for (const mKey of moduleSubs) {
      const arr = active[mKey];
      if (Array.isArray(arr) && arr.length > 0 && mp.safeInt(arr[0]?.EndDate, 0) > 0) {
        return mp.safeInt(arr[0].EndDate, fallback);
      }
    }
  }

  // Fallback to enabled event definition in admin_events if not yet started or just ended
  const events = getAdminEvents(conn);
  for (const ev of events) {
    if (!ev.enabled) continue;
    const matchAct = reqActId > 0 && mp.safeInt(ev.activityId, 0) === reqActId;
    const matchMod = moduleSubs.length > 0 && moduleSubs.includes(String(ev.moduleSub));
    if (matchAct || matchMod) {
      const endTs = parseDateTimeToSec(ev.endDate);
      if (endTs > 0) return endTs;
    }
  }
  return fallback;
}

export function getAdminModules(conn) {
  const saved = conn
    ? mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_modules", () => ({ overrides: {} }))
    : { overrides: {} };
  const overrides = saved.overrides && typeof saved.overrides === "object" ? saved.overrides : {};
  const result = DEFAULT_MODULES.map((m) => ({
    ...m,
    IfOpen: overrides[String(m.SubModuleId)] !== undefined ? (overrides[String(m.SubModuleId)] ? 1 : 0) : m.IfOpen,
  }));
  // Include any custom added module IDs
  const known = new Set(DEFAULT_MODULES.map((m) => String(m.SubModuleId)));
  let order = result.length + 1;
  for (const [k, v] of Object.entries(overrides)) {
    if (known.has(k)) continue;
    const id = mp.safeInt(k, 0);
    if (id > 0) {
      result.push({ SubModuleId: id, OrderNum: order++, IfOpen: v ? 1 : 0, Name: `Module ${id}` });
    }
  }
  return result;
}

export function getEffectiveModulesInfo(conn) {
  const active = getActiveTimedActivityOpenInfo(conn);
  const activeKeys = active && typeof active === "object"
    ? Object.keys(active).filter((k) => Array.isArray(active[k]) && active[k].length > 0)
    : [];
  const hasTimed44xx = activeKeys.some((k) => {
    const n = mp.safeInt(k, 0);
    return n >= 4401 && n <= 4499;
  });
  const hasFest63xx = activeKeys.some((k) => {
    const n = mp.safeInt(k, 0);
    return n >= 6301 && n <= 6399;
  });
  const hasHoliday64xx = activeKeys.some((k) => {
    const n = mp.safeInt(k, 0);
    return n >= 6401 && n <= 6499;
  });
  const hasRecruit9300 = activeKeys.includes("9300");

  const list = getAdminModules(conn).map((m) => ({
    SubModuleId: m.SubModuleId,
    OrderNum: m.OrderNum,
    IfOpen: m.IfOpen,
  }));

  const setModuleOpen = (subId, openVal) => {
    const existing = list.find((m) => mp.safeInt(m.SubModuleId, 0) === subId);
    if (existing) {
      existing.IfOpen = openVal ? 1 : 0;
    } else {
      list.push({ SubModuleId: subId, OrderNum: list.length + 1, IfOpen: openVal ? 1 : 0 });
    }
  };
  // Prevent blank "nil" screens on HomeScene when zero 44xx / 63xx / 64xx events are enabled in Admin
  setModuleOpen(4400, hasTimed44xx);
  setModuleOpen(6300, hasFest63xx);
  setModuleOpen(6400, hasHoliday64xx);
  setModuleOpen(9300, hasRecruit9300);

  _liveModulesInfo = list;
  return list;
}

export function getLiveSyncPayload(conn, reason = "sync") {
  const TimedActivityOpenInfo = getActiveTimedActivityOpenInfo(conn);
  const ModulesInfo = getEffectiveModulesInfo(conn);
  const SystemConfig = getSystemConfig(conn);
  return {
    Version: _liveSyncVersion,
    Reason: reason,
    TimeTick: nowTs(),
    TimedActivityOpenInfo,
    ModulesInfo,
    SystemConfig,
  };
}

export function saveAdminModules(conn, modules) {
  const overrides = {};
  for (const m of Array.isArray(modules) ? modules : []) {
    const id = mp.safeInt(m.SubModuleId, 0);
    if (id > 0) overrides[String(id)] = m.IfOpen ? 1 : 0;
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_modules", { overrides });
  return getAdminModules(conn);
}

// ---------------------------------------------------------------------------
// Notices (Notice.GetNoticeList)
// ---------------------------------------------------------------------------

export function getAdminNotices(conn) {
  const custom = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "server_notices", () => ({ list: [], override: false }));
  if (custom.override && Array.isArray(custom.list)) {
    return custom.list;
  }
  return mp.getServerNotices(conn, 1);
}

export function saveAdminNotices(conn, list) {
  const now = nowTs();
  const clean = (Array.isArray(list) ? list : []).map((n, idx) => ({
    Id: mp.safeInt(n.Id, idx + 1),
    NoticeId: mp.safeInt(n.NoticeId ?? n.Id, idx + 1),
    TagName: String(n.TagName || "Thông Báo").trim().slice(0, 30),
    Title: String(n.Title || "Thông Báo Hệ Thống").trim().slice(0, 120),
    Content: String(n.Content || "").trim().slice(0, 2000),
    SubModuleId: mp.safeInt(n.SubModuleId, 0),
    Type: mp.safeInt(n.Type, 1),
    Sort: mp.safeInt(n.Sort, idx + 1),
    BeginTime: mp.safeInt(n.BeginTime, now - 3600),
    EndTime: mp.safeInt(n.EndTime, now + 86400 * 365),
    CreateTime: mp.safeInt(n.CreateTime, now),
    ServerId: mp.safeInt(n.ServerId, 0), // 0 = all servers
  }));
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "server_notices", { list: clean, override: true });
  return clean;
}

// ---------------------------------------------------------------------------
// Global Reward Campaigns & Mail Delivery (Reward Center + Player Email)
// ---------------------------------------------------------------------------

export function getGlobalRewardCampaigns(conn) {
  if (!conn) return [];
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_global_rewards", () => ({ list: [] }));
  return Array.isArray(st.list) ? st.list : [];
}

export function saveGlobalRewardCampaigns(conn, list) {
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_global_rewards", { list: Array.isArray(list) ? list : [] });
  return list;
}

const CURRENCY_CATALOG = [
  { id: 0, rts: 1111, name: "Kim Cương", kind: "currency", badge: "Tiền tệ", quality: 20 },
  { id: 0, rts: 1112, name: "Vàng", kind: "currency", badge: "Tiền tệ", quality: 19 },
  { id: 0, rts: 1102, name: "Thể Lực (VIT)", kind: "currency", badge: "Tiền tệ", quality: 18 },
  { id: 0, rts: 1103, name: "Hoạt Lực (STA)", kind: "currency", badge: "Tiền tệ", quality: 17 },
  { id: 0, rts: 1115, name: "Danh Vọng (PVP)", kind: "currency", badge: "Tiền tệ", quality: 16 },
  { id: 0, rts: 1116, name: "Mảnh Hồn", kind: "currency", badge: "Tiền tệ", quality: 15 },
  { id: 0, rts: 1117, name: "Đá Hồn (EXP Tướng)", kind: "currency", badge: "Tiền tệ", quality: 14 },
];

const CURRENCY_NAME_MAP = new Map(CURRENCY_CATALOG.map((c) => [c.rts, c.name]));

function normText(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

let _modelNameIndex = null;
function getModelNameIndex() {
  if (_modelNameIndex) return _modelNameIndex;
  const idx = new Map();
  for (const file of ["HeroModel.json", "GoodsModel.json", "EquipModel.json", "TreasureModel.json"]) {
    const items = loadItems(file) || {};
    const list = Array.isArray(items) ? items : Object.values(items);
    for (const row of list) {
      if (!row || typeof row !== "object") continue;
      const id = mp.safeInt(row.ID ?? row.Id ?? row.id, 0);
      if (id > 0 && !idx.has(id)) {
        const name = String(row.name || row.Name || "").trim();
        if (name) idx.set(id, name);
      }
    }
  }
  _modelNameIndex = idx;
  return idx;
}

export function resolveResourceName(rts, mid = 0) {
  const r = mp.safeInt(rts, 0);
  const m = mp.safeInt(mid, 0);
  if (r < 1200 && CURRENCY_NAME_MAP.has(r)) return CURRENCY_NAME_MAP.get(r);
  if (m > 0) {
    const found = getModelNameIndex().get(m);
    if (found) return found;
  }
  return CURRENCY_NAME_MAP.get(r) || (m > 0 ? `Vật phẩm #${m}` : `Tài nguyên #${r}`);
}

export function normalizeResourceList(items) {
  const out = [];
  for (const r of Array.isArray(items) ? items : []) {
    const rts = mp.safeInt(r.ResourceTypeSub ?? r.type, 0);
    const mid = mp.safeInt(r.ModelId ?? r.modelId, 0);
    const cnt = Math.max(1, mp.safeInt(r.Count ?? r.Num ?? r.count, 1));
    if (rts > 0 && cnt > 0) {
      const name = String(r.Name || r.name || r.label || "").trim() || resolveResourceName(rts, mid);
      out.push({ ResourceTypeSub: rts, ModelId: mid, Count: cnt, Num: cnt, Name: name });
    }
  }
  return out;
}

export function mergeGlobalRewardsForPlayer(conn, playerId, currentRows) {
  const campaigns = getGlobalRewardCampaigns(conn);
  if (campaigns.length === 0) return { rows: currentRows, changed: false };
  const serverId = mp.getPlayerServerId(conn, playerId);
  const deliveredSt = mp.loadSharedState(conn, String(playerId), "admin_delivered_rewards", () => ({ ids: [] }));
  const delivered = new Set(Array.isArray(deliveredSt.ids) ? deliveredSt.ids : []);
  const existingIds = new Set((Array.isArray(currentRows) ? currentRows : []).map((r) => String(r.Id)));
  const rows = Array.isArray(currentRows) ? [...currentRows] : [];
  let changed = false;

  for (const camp of campaigns) {
    if (!camp || !camp.Id) continue;
    if (camp.ServerId && mp.safeInt(camp.ServerId, 0) !== serverId) continue;
    if (delivered.has(camp.Id)) continue;
    delivered.add(camp.Id);
    if (!existingIds.has(camp.Id)) {
      rows.unshift({
        Id: camp.Id,
        Title: camp.Title || "Quà Hệ Thống",
        Content: camp.Content || "",
        SendTime: camp.SendTime || nowTs(),
        ResourceList: camp.ResourceList || [],
      });
      existingIds.add(camp.Id);
    }
    changed = true;
  }

  if (changed) {
    mp.saveSharedState(conn, String(playerId), "admin_delivered_rewards", { ids: Array.from(delivered) });
  }
  return { rows, changed };
}

export function hasPendingGlobalRewards(conn, playerId) {
  const campaigns = getGlobalRewardCampaigns(conn);
  if (campaigns.length === 0) return false;
  const serverId = mp.getPlayerServerId(conn, playerId);
  const deliveredSt = mp.loadSharedState(conn, String(playerId), "admin_delivered_rewards", () => ({ ids: [] }));
  const delivered = new Set(Array.isArray(deliveredSt.ids) ? deliveredSt.ids : []);
  return campaigns.some(
    (c) => c && c.Id && (!c.ServerId || mp.safeInt(c.ServerId, 0) === serverId) && !delivered.has(c.Id)
  );
}

export function sendRewardMail(conn, payload) {
  const target = String(payload.target || "ALL").trim(); // "ALL", "S1", "S2", or specific player_id
  const title = String(payload.title || "Quà Từ Admin").trim().slice(0, 100);
  const content = String(payload.content || "Chúc bạn chơi game vui vẻ!").trim().slice(0, 1000);
  const resources = normalizeResourceList(payload.resources);
  if (resources.length === 0) {
    throw new Error("Vui lòng thêm ít nhất 1 phần thưởng!");
  }
  const now = nowTs();
  const giftId = uuid4();
  const entry = {
    Id: giftId,
    Title: title,
    Content: content,
    SendTime: now,
    ResourceList: resources,
  };

  if (target === "ALL" || target === "S1" || target === "S2") {
    const serverId = target === "S1" ? 1 : target === "S2" ? 2 : 0;
    const campaigns = getGlobalRewardCampaigns(conn);
    campaigns.unshift({ ...entry, ServerId: serverId, TargetLabel: target });
    // Keep up to 50 recent global campaigns
    saveGlobalRewardCampaigns(conn, campaigns.slice(0, 50));

    // Also deliver immediately to existing real players matching serverId
    const players = conn
      .execute(
        serverId > 0
          ? "SELECT player_id FROM players WHERE server_id = ?"
          : "SELECT player_id FROM players",
        serverId > 0 ? [serverId] : []
      )
      .fetchall();
    let count = 0;
    for (const p of players) {
      const pid = String(p.player_id || "");
      if (mp.isBotPlayerId(pid)) continue;
      const curRows = mp.loadSharedState(conn, pid, "reward_center", () => []);
      const arr = Array.isArray(curRows) ? curRows : [];
      arr.unshift(entry);
      mp.saveSharedState(conn, pid, "reward_center", arr);
      const del = mp.loadSharedState(conn, pid, "admin_delivered_rewards", () => ({ ids: [] }));
      const set = new Set(Array.isArray(del.ids) ? del.ids : []);
      set.add(giftId);
      mp.saveSharedState(conn, pid, "admin_delivered_rewards", { ids: Array.from(set) });
      count++;
    }
    return { giftId, deliveredCount: count, global: true, target };
  }

  // Specific player
  const pRow = mp.getPlayerRow(conn, target);
  if (!pRow) throw new Error(`Không tìm thấy người chơi: ${target}`);
  const curRows = mp.loadSharedState(conn, target, "reward_center", () => []);
  const arr = Array.isArray(curRows) ? curRows : [];
  arr.unshift(entry);
  mp.saveSharedState(conn, target, "reward_center", arr);
  return { giftId, deliveredCount: 1, global: false, target: pRow.player_name || target };
}

export function deleteGlobalRewardCampaign(conn, giftId) {
  const id = String(giftId || "").trim();
  const list = getGlobalRewardCampaigns(conn).filter((c) => c.Id !== id);
  saveGlobalRewardCampaigns(conn, list);
  return list;
}

export function sendSystemEmail(conn, payload) {
  const target = String(payload.target || "ALL").trim();
  const title = String(payload.title || "Thư Hệ Thống").trim().slice(0, 100);
  const content = String(payload.content || "").trim().slice(0, 1500);
  const mailType = mp.safeInt(payload.type, 1); // 1 = System, 2 = Battle, 3 = Activity
  if (!content) throw new Error("Nội dung thư không được để trống!");

  const now = nowTs();
  const mailId = uuid4();
  const mailObj = {
    Id: mailId,
    Type: mailType,
    Title: title,
    Content: content,
    SendTime: now,
    IsRead: false,
  };

  let targetPids = [];
  if (target === "ALL" || target === "S1" || target === "S2") {
    const serverId = target === "S1" ? 1 : target === "S2" ? 2 : 0;
    const rows = conn
      .execute(
        serverId > 0 ? "SELECT player_id FROM players WHERE server_id = ?" : "SELECT player_id FROM players",
        serverId > 0 ? [serverId] : []
      )
      .fetchall();
    targetPids = rows.map((r) => String(r.player_id || "")).filter((pid) => !mp.isBotPlayerId(pid));
  } else {
    const pRow = mp.getPlayerRow(conn, target);
    if (!pRow) throw new Error(`Không tìm thấy người chơi: ${target}`);
    targetPids = [String(pRow.player_id)];
  }

  for (const pid of targetPids) {
    const cur = mp.loadSharedState(conn, pid, "player_email", () => []);
    const arr = Array.isArray(cur) ? cur : [];
    arr.unshift(mailObj);
    mp.saveSharedState(conn, pid, "player_email", arr.slice(0, 80));
  }
  return { mailId, deliveredCount: targetPids.length };
}

// ---------------------------------------------------------------------------
// Players Moderation (Inspect, Ban/Unban, Delete — NO stat editing allowed)
// ---------------------------------------------------------------------------

export function getBannedPlayers(conn) {
  if (!conn) return {};
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_banned_players", () => ({}));
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

export function getBanInfo(conn, playerId) {
  const pid = String(playerId || "").trim();
  if (!pid || !conn) return null;
  const map = getBannedPlayers(conn);
  return map[pid] || null;
}

export function setPlayerBan(conn, payload = {}) {
  const pid = String(payload.player_id || "").trim();
  if (!pid) throw new Error("Thiếu player_id!");
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy người chơi!");
  const banned = Boolean(payload.banned);
  const reason = String(payload.reason || "").trim().slice(0, 200);
  const map = { ...getBannedPlayers(conn) };
  if (banned) {
    map[pid] = {
      bannedAt: nowTs(),
      reason: reason || "Vi phạm quy định máy chủ",
      player_name: String(pRow.player_name || ""),
    };
    conn.execute("DELETE FROM sessions WHERE player_id = ?", [pid]);
  } else {
    delete map[pid];
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_banned_players", map);
  return { ok: true, player_id: pid, banned, reason: map[pid]?.reason || "" };
}

export function deletePlayerAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || "").trim();
  if (!pid) throw new Error("Thiếu player_id!");
  if (mp.isBotPlayerId(pid)) throw new Error("Không thể xóa Bot hệ thống!");
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy người chơi!");
  const tables = [
    "player_heroes",
    "player_slots",
    "player_equips",
    "player_treasures",
    "player_goods",
    "player_guides",
    "player_battle_nodes",
    "player_chapters",
    "player_feature_state",
    "sessions",
    "players",
  ];
  for (const tbl of tables) {
    conn.execute(`DELETE FROM "${tbl}" WHERE player_id = ?`, [pid]);
  }
  const map = { ...getBannedPlayers(conn) };
  if (map[pid]) {
    delete map[pid];
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_banned_players", map);
  }
  return { ok: true, player_id: pid, deleted: true };
}

export function listRealPlayers(conn, search = "") {
  const q = String(search || "").trim().toLowerCase();
  const banMap = getBannedPlayers(conn);
  const rows = conn
    .execute(
      `SELECT p.player_id, p.player_name, p.server_id, p.lv, p.vip, p.fap, p.diamond, p.gold,
              p.hero_exp, p.hero_coin, p.pvp_coin, p.vit, p.sta, p.star_count,
              COALESCE((SELECT MAX(chapter_id) FROM player_chapters c WHERE c.player_id = p.player_id), 11) AS max_ch,
              COALESCE((SELECT COUNT(*) FROM player_heroes h WHERE h.player_id = p.player_id), 0) AS hero_cnt
       FROM players p
       ORDER BY p.fap DESC, p.lv DESC`
    )
    .fetchall();

  const out = [];
  for (const r of rows) {
    const pid = String(r.player_id || "");
    if (mp.isBotPlayerId(pid)) continue;
    const name = String(r.player_name || "");
    if (q && !name.toLowerCase().includes(q) && !pid.toLowerCase().includes(q)) continue;
    const ban = banMap[pid] || null;
    out.push({
      player_id: pid,
      player_name: name,
      server_id: mp.safeInt(r.server_id, 1),
      lv: mp.safeInt(r.lv, 1),
      vip: mp.safeInt(r.vip, 0),
      fap: mp.safeInt(r.fap, 0),
      diamond: mp.safeInt(r.diamond, 0),
      gold: mp.safeInt(r.gold, 0),
      hero_exp: mp.safeInt(r.hero_exp, 0),
      hero_coin: mp.safeInt(r.hero_coin, 0),
      pvp_coin: mp.safeInt(r.pvp_coin, 0),
      vit: mp.safeInt(r.vit, 0),
      sta: mp.safeInt(r.sta, 0),
      star_count: mp.safeInt(r.star_count, 0),
      max_chapter: Math.max(1, mp.safeInt(r.max_ch, 11) - 10),
      hero_count: mp.safeInt(r.hero_cnt, 0),
      banned: Boolean(ban),
      ban_reason: ban?.reason || "",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Catalog Search (Heroes, Goods, Equips, Treasures from CONFIG_BUNDLE)
// ---------------------------------------------------------------------------

export function searchCatalog(kind = "all", query = "", limit = 250) {
  const rawQ = String(query || "").trim();
  const qNorm = normText(rawQ);
  const k = String(kind || "all").toLowerCase();
  const isHeroDebrisRow = (row, id) => {
    const t = mp.safeInt(row.typeID, 0);
    return t === 1501 || (id >= 15010000 && id < 15020000);
  };
  const map = {
    hero: { file: "HeroModel.json", rts: 1201, badge: "Tướng", icon: "🦸", priority: 1 },
    hero_debris: { file: "GoodsModel.json", rts: 1501, badge: "Mảnh Tướng", icon: "🧩", priority: 2, filter: isHeroDebrisRow },
    goods: { file: "GoodsModel.json", rts: 1605, badge: "Vật phẩm", icon: "🎒", priority: 3, filter: (row, id) => !isHeroDebrisRow(row, id) },
    equip: { file: "EquipModel.json", rts: 1301, badge: "Trang bị", icon: "⚔️", priority: 4 },
    treasure: { file: "TreasureModel.json", rts: 1401, badge: "Bảo vật", icon: "📜", priority: 5 },
  };
  const targets = k === "all" ? Object.entries(map) : (map[k] ? [[k, map[k]]] : []);
  const scored = [];

  if (k === "all" || k === "currency") {
    for (const c of CURRENCY_CATALOG) {
      const n = normText(c.name);
      if (qNorm && !n.includes(qNorm) && !String(c.rts).includes(rawQ)) continue;
      const score = !qNorm ? 100 + c.quality : n === qNorm ? 1000 : n.startsWith(qNorm) ? 600 : 250;
      scored.push({
        score,
        item: { id: 0, name: c.name, rts: c.rts, quality: c.quality, kind: "currency", badge: c.badge, icon: "💎" },
      });
    }
  }

  for (const [kindKey, spec] of targets) {
    const items = loadItems(spec.file) || {};
    const list = Array.isArray(items) ? items : Object.values(items);
    for (const row of list) {
      if (!row || typeof row !== "object") continue;
      const id = mp.safeInt(row.ID ?? row.Id ?? row.id, 0);
      if (id <= 0) continue;
      if (spec.filter && !spec.filter(row, id)) continue;
      const name = String(row.name || row.Name || `#${id}`).trim();
      const n = normText(name);
      if (qNorm && !n.includes(qNorm) && !String(id).includes(rawQ)) continue;
      const rts = mp.safeInt(row.typeID, spec.rts) || spec.rts;
      const quality = mp.safeInt(row.quality ?? row.colorLV, 0);
      let score = quality + (6 - spec.priority) * 5;
      if (qNorm) {
        if (n === qNorm) score += 1000;
        else if (n.startsWith(qNorm)) score += 500;
        else if (n.includes(qNorm)) score += 200;
        else score += 50;
      }
      scored.push({
        score,
        item: { id, name, rts, quality, kind: kindKey, badge: spec.badge, icon: spec.icon },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.item.quality - a.item.quality || a.item.id - b.item.id);
  return scored.slice(0, limit).map((s) => s.item);
}

export function getAdminDashboard(conn, runtimeInfo = {}) {
  const players = listRealPlayers(conn, "");
  const accountCntRow = conn.execute("SELECT COUNT(*) AS c FROM accounts").fetchone();
  const events = getAdminEvents(conn);
  const activeEvents = getActiveTimedActivityOpenInfo(conn);
  const notices = getAdminNotices(conn);
  const modules = getAdminModules(conn);
  const systemConfig = getSystemConfig(conn);
  const campaigns = getGlobalRewardCampaigns(conn);
  const giftcodes = getGiftCodes(conn);

  return {
    stats: {
      totalAccounts: mp.safeInt(accountCntRow?.c ?? accountCntRow?.[0], 0),
      totalPlayers: players.length,
      s1Players: players.filter((p) => p.server_id === 1).length,
      s2Players: players.filter((p) => p.server_id === 2).length,
      onlineChat: mp.safeInt(runtimeInfo.chatOnline, 0),
      activeEventsCount: Object.values(activeEvents).reduce((s, arr) => s + arr.length, 0),
      totalEventsCount: events.length,
      noticesCount: notices.length,
      campaignsCount: campaigns.length,
      giftcodesCount: giftcodes.length,
      dbMode: runtimeInfo.dbMode || "turso-do-ram",
      version: runtimeInfo.version || "r55",
      serverTime: nowTs(),
    },
    systemConfig,
    events,
    activeTimedActivityOpenInfo: activeEvents,
    eventPresets: EVENT_PRESETS,
    modules,
    notices,
    campaigns,
    giftcodes,
    players,
    servers: mp.SERVERS,
  };
}

// ---------------------------------------------------------------------------
// Giftcodes (CDKExchangeLayer -> ActiveGift.ActiveGift)
// ---------------------------------------------------------------------------

function defaultGiftCodes() {
  return [
    {
      id: "gc-tanthu",
      code: "TANTHU",
      name: "Quà Tân Thủ InuYasha",
      rewards: [
        { ResourceTypeSub: 1111, ModelId: 0, Num: 500 },
        { ResourceTypeSub: 1112, ModelId: 0, Num: 200000 },
        { ResourceTypeSub: 1605, ModelId: 16050001, Num: 5 },
      ],
      maxUses: 0,
      usedCount: 0,
      usedBy: [],
      endDate: "2099-12-31 23:59:59",
      enabled: true,
    },
    {
      id: "gc-inuyasha",
      code: "INUYASHA",
      name: "Giftcode Khuyển Dạ Xoa",
      rewards: [
        { ResourceTypeSub: 1111, ModelId: 0, Num: 1000 },
        { ResourceTypeSub: 1112, ModelId: 0, Num: 500000 },
      ],
      maxUses: 0,
      usedCount: 0,
      usedBy: [],
      endDate: "2099-12-31 23:59:59",
      enabled: true,
    },
  ];
}

function normalizeGiftCodeItem(g, idx = 0) {
  const code = String(g?.code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  return {
    id: String(g?.id || `gc-${Date.now()}-${idx}`),
    code,
    name: String(g?.name || code || "Giftcode").trim(),
    rewards: normalizeResourceList(g?.rewards || []),
    maxUses: Math.max(0, mp.safeInt(g?.maxUses, 0)),
    usedCount: Math.max(0, mp.safeInt(g?.usedCount, 0)),
    usedBy: Array.isArray(g?.usedBy) ? g.usedBy.map((x) => String(x)) : [],
    endDate: String(g?.endDate || "2099-12-31 23:59:59").trim(),
    enabled: g?.enabled !== false,
  };
}

export function getGiftCodes(conn) {
  if (!conn) return defaultGiftCodes();
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", () => defaultGiftCodes());
  const list = Array.isArray(raw) ? raw : [];
  return list.map(normalizeGiftCodeItem).filter((g) => g.code);
}

export function saveGiftCodes(conn, list) {
  const prevById = new Map(getGiftCodes(conn).map((g) => [g.id, g]));
  const normalized = (Array.isArray(list) ? list : [])
    .map((item, idx) => {
      const n = normalizeGiftCodeItem(item, idx);
      const old = prevById.get(n.id);
      if (old && n.usedBy.length === 0 && old.usedBy.length > 0) {
        n.usedBy = old.usedBy;
        n.usedCount = Math.max(n.usedCount, old.usedCount);
      }
      return n;
    })
    .filter((g) => g.code);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", normalized);
  return normalized;
}

function toRewardGroups(list) {
  const playerAttrs = [];
  const goods = [];
  const equips = [];
  const heroes = [];
  const treasures = [];
  for (const r of list || []) {
    const rts = mp.safeInt(r.ResourceTypeSub, 1111);
    const mid = mp.safeInt(r.ModelId ?? r.GoodsModelId, 0);
    const num = Math.max(1, mp.safeInt(r.Num ?? r.Count, 1));
    if (rts < 1200) {
      playerAttrs.push({ ResourceTypeSub: rts, Num: num });
    } else if (rts === 1201) {
      heroes.push({ HeroModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts >= 1300 && rts < 1400) {
      equips.push({ EquipModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts >= 1400 && rts < 1500) {
      treasures.push({ TreasureModelId: mid, ResourceTypeSub: rts, Num: num });
    } else {
      goods.push({ GoodsModelId: mid, ResourceTypeSub: rts, Num: num });
    }
  }
  const group = {};
  if (playerAttrs.length) group.PlayerAttr = playerAttrs;
  if (goods.length) group.Goods = goods;
  if (equips.length) group.Equip = equips;
  if (heroes.length) group.Hero = heroes;
  if (treasures.length) group.Treasure = treasures;
  return [group];
}

export function redeemGiftCode(conn, playerId, rawCode, ctx) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return { ok: false, errCode: -8901, error: "Mã Giftcode không được để trống!" };
  const list = getGiftCodes(conn);
  const idx = list.findIndex((g) => g.code === code);
  if (idx < 0) return { ok: false, errCode: -8901, error: "Mã Giftcode không tồn tại!" };
  const gc = list[idx];
  if (!gc.enabled) return { ok: false, errCode: -8903, error: "Mã Giftcode đang tạm khóa!" };
  const endTs = parseDateTimeToSec(gc.endDate);
  if (endTs > 0 && nowTs() > endTs) return { ok: false, errCode: -8903, error: "Mã Giftcode đã hết hạn!" };
  if (gc.maxUses > 0 && gc.usedCount >= gc.maxUses) return { ok: false, errCode: -8903, error: "Mã Giftcode đã hết lượt sử dụng!" };
  const pid = String(playerId);
  if (gc.usedBy.includes(pid)) return { ok: false, errCode: -8902, error: "Bạn đã sử dụng mã Giftcode này rồi!" };
  if (!gc.rewards || gc.rewards.length === 0) return { ok: false, errCode: -8903, error: "Giftcode chưa cấu hình phần quà!" };

  const groups = toRewardGroups(gc.rewards);
  const avatar = grant_reward_list(conn, pid, groups, ctx);
  const displayGroup = { ...(groups[0] || {}) };
  if (Array.isArray(avatar?.HeroInfo) && avatar.HeroInfo.length > 0) {
    displayGroup.Hero = avatar.HeroInfo;
  }
  if (Array.isArray(avatar?.EquipInfo) && avatar.EquipInfo.length > 0) {
    displayGroup.Equip = avatar.EquipInfo;
  }
  if (Array.isArray(avatar?.TreasureInfo) && avatar.TreasureInfo.length > 0) {
    displayGroup.Treasure = avatar.TreasureInfo;
  }
  const displayGroups = Object.keys(displayGroup).length > 0 ? [displayGroup] : [];
  gc.usedCount += 1;
  gc.usedBy.push(pid);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", list);
  return { ok: true, giftcode: gc, groups, displayGroups, avatar };
}
