/**
 * Live Admin Control Plane Engine for InuYasha Web.
 * Stores all dynamic server configs, events, notices, module toggles, and global reward campaigns
 * inside `player_feature_state` under GLOBAL_SCOPE ("__global__"), so everything syncs automatically
 * to Turso with ZERO schema migrations and ZERO Cloudflare DO SQLite writes.
 */

import { HERO_MODELS, getEnvVar, hashPwFastAsync, loadCfg, loadItems, nowTs, parseLuaItemsTable, uuid4 } from "./runtime_env.js";
import * as mp from "./multiplayer_store.js";
import { dropFromGddhBoard } from "./gddh_board.js";
import { dropPlayerFavorites } from "./favorites.js";
import { dropPlayerInvite, inviteOn } from "./invite.js";
import * as vietqr from "./vietqr_engine.js";
import { revokeBattlePassPremium } from "./battle_pass.js";
import { defaultRewardCenter, markDoubleUsed, paidTotalVnd, restoreFirstDoubleUsed, syncFirstChargeGifts, trimFirstChargeOrderHistory, usedDoubleProducts, VIP_VND, vipFromVnd, vipProgressVnd } from "./first_charge.js";
import { doublePhaseStart, rewardTable } from "./event_rewards.js";
import { feature2027On } from "./feature_2027.js";
import { petSkillByBook } from "./pet_skills.js";
import { markAvatarDirty } from "./avatar_sync_queue.js";
import {
  MAX_ENTITIES_PER_KIND,
  check_bag_capacity_for_rewards,
  grant_reward_list,
  hydrate_reward_groups,
  maxNonStackableEntitiesInReward,
} from "./rpc_common.js";
import { nextNumericEntityId } from "./seq_id.js";
import * as apk_config_engine from "./apk_config_engine.js";
import {
  consumeStackedEntity,
  getProtectedEntitySets,
  EXP_TREASURE_BASE_EXP,
  isExpTreasureModelId,
} from "./entity_stack_helper.js";
import { ledgerRecord } from "./resource_ledger.js";

let _moduleOpenLvCache;

function _moduleOpenLvMap() {
  if (!_moduleOpenLvCache) {
    try {
      const rows = apk_config_engine._load_items("ModuleSubModel.json");
      _moduleOpenLvCache = new Map(
        Object.values(rows).map((row) => [Number(row.Id), Number(row.openLv) || 0]),
      );
    } catch {
      _moduleOpenLvCache = new Map();
    }
  }
  return _moduleOpenLvCache;
}

export const DEFAULT_SYSTEM_CONFIG = Object.freeze({
  unlimitedMode: getEnvVar("INU_UNLIMITED_MODE", "0") !== "0",
  redRecruitEnabled: getEnvVar("INU_RED_RECRUIT", "1") !== "0",
  storyDifficultyMult: 1.0,
  storyGoldMult: 1.0,
  storyExpMult: 1.0,
  maintenanceMode: false,
  maintenanceMsg: "Máy chủ đang bảo trì nâng cấp, vui lòng quay lại sau ít phút!",
});

export const CN_SDK_DISABLED_MODULES = Object.freeze([
  2705, 2713, 2714, 2715, 8700, 8800, 8801, 8802, 8900, 10201, 10401, 10901,
]);

export const DEFAULT_MODULES = [
  { SubModuleId: 1000, OrderNum: 1, IfOpen: 1, Name: "Chiến Dịch (Mạo Hiểm)" },
  { SubModuleId: 1100, OrderNum: 2, IfOpen: 1, Name: "Đội Hình & Tướng" },
  { SubModuleId: 1200, OrderNum: 3, IfOpen: 1, Name: "Túi Đồ" },
  { SubModuleId: 1300, OrderNum: 4, IfOpen: 1, Name: "Túi Đồ / Cửa Hàng (1300)" },
  { SubModuleId: 1400, OrderNum: 5, IfOpen: 1, Name: "Chiêu Mộ" },
  { SubModuleId: 2000, OrderNum: 6, IfOpen: 1, Name: "Shop / Cửa Hàng (Store)" },
  { SubModuleId: 2100, OrderNum: 7, IfOpen: 1, Name: "Shop Bí Ẩn (MysteryShop)" },
  { SubModuleId: 3404, OrderNum: 8, IfOpen: 1, Name: "Shop Đấu Giá (Auction)" },
  { SubModuleId: 2700, OrderNum: 9, IfOpen: 1, Name: "HĐ Đặc Sắc (Nút tổng)" },
  { SubModuleId: 2702, OrderNum: 10, IfOpen: 1, Name: "Phúc Lợi / Điểm Danh" },
  { SubModuleId: 2706, OrderNum: 11, IfOpen: 1, Name: "HĐ Đặc Sắc - Thể Lực Miễn Phí" },
  { SubModuleId: 2711, OrderNum: 12, IfOpen: 1, Name: "HĐ Đặc Sắc - Chiêu Tài Miêu" },
  { SubModuleId: 2712, OrderNum: 13, IfOpen: 1, Name: "HĐ Đặc Sắc - Điểm Danh Tháng" },
  { SubModuleId: 2704, OrderNum: 14, IfOpen: 1, Name: "HĐ Đặc Sắc - Phúc Lợi VIP" },
  { SubModuleId: 2703, OrderNum: 15, IfOpen: 1, Name: "HĐ Đặc Sắc - Quỹ Trưởng Thành" },
  { SubModuleId: 2716, OrderNum: 16, IfOpen: 1, Name: "HĐ Đặc Sắc - Giftcode" },
  { SubModuleId: 2708, OrderNum: 17, IfOpen: 0, Name: "Mời Bạn Có Quà - tự mở 29/12/2026 đến hết 31/1/2027" },
  { SubModuleId: 3000, OrderNum: 17, IfOpen: 1, Name: "Nhiệm Vụ Ngày (DailyTask)" },
  { SubModuleId: 4900, OrderNum: 18, IfOpen: 1, Name: "Thành Tích (SuccessReward)" },
  { SubModuleId: 8200, OrderNum: 19, IfOpen: 1, Name: "Vạn Kim Cương (ShiWanYuanBao)" },
  { SubModuleId: 3300, OrderNum: 20, IfOpen: 1, Name: "Nạp Tiền" },
  { SubModuleId: 6100, OrderNum: 21, IfOpen: 1, Name: "Đấu Liên Server (PVPInter)" },
  { SubModuleId: 2400, OrderNum: 22, IfOpen: 1, Name: "Trung Tâm Lĩnh Thưởng (Nhận Quà Admin)" },
  { SubModuleId: 3100, OrderNum: 23, IfOpen: 1, Name: "Nạp Lần Đầu (FirstRecharge)" },
  { SubModuleId: 3700, OrderNum: 24, IfOpen: 0, Name: "Quà Online (OnlineReward)" },
  { SubModuleId: 6701, OrderNum: 25, IfOpen: 0, Name: "Bảng Xếp Hạng (LeaderBoard)" },
  { SubModuleId: 6300, OrderNum: 26, IfOpen: 0, Name: "Vui Noel / Lễ Hội (Festival)" },
  { SubModuleId: 6400, OrderNum: 27, IfOpen: 0, Name: "Hoạt Động Chung (CommonHoliday)" },
  { SubModuleId: 7400, OrderNum: 28, IfOpen: 1, Name: "Sủng Vật (Pet 2.0)" },
  { SubModuleId: 7500, OrderNum: 29, IfOpen: 1, Name: "Sủng Vật Chi Nguyên (PetOut)" },
  { SubModuleId: 8300, OrderNum: 30, IfOpen: 1, Name: "Thành Trên Mây (Thần Vực)" },
  { SubModuleId: 9800, OrderNum: 31, IfOpen: 1, Name: "Săn Theo Đội (TeamHunt)" },
  { SubModuleId: 9900, OrderNum: 32, IfOpen: 1, Name: "Di Hồn (MoveSoul)" },
  { SubModuleId: 10101, OrderNum: 33, IfOpen: 1, Name: "Đại Phú Ông (Millionaire)" },
  { SubModuleId: 10301, OrderNum: 26, IfOpen: 1, Name: "Vạn Cổ Đại Hội (Đấu Công Bằng)" },
  { SubModuleId: 10501, OrderNum: 27, IfOpen: 1, Name: "Yêu Hóa (Demon)" },
  { SubModuleId: 10601, OrderNum: 28, IfOpen: 1, Name: "Thần Khí (GodWeapon)" },
  { SubModuleId: 11001, OrderNum: 29, IfOpen: 1, Name: "Bí Cảnh (Uncharted)" },
  { SubModuleId: 2717, OrderNum: 30, IfOpen: 0, Name: "Chia Sẻ Facebook (Đã bỏ)" },
  { SubModuleId: 2705, OrderNum: 31, IfOpen: 0, Name: "Chia Sẻ Hàng Ngày (SDK CN)" },
  { SubModuleId: 2713, OrderNum: 32, IfOpen: 0, Name: "Theo Dõi WeChat 2713 (SDK CN)" },
  { SubModuleId: 2714, OrderNum: 33, IfOpen: 0, Name: "Chia Sẻ WeChat (SDK CN)" },
  { SubModuleId: 2715, OrderNum: 34, IfOpen: 0, Name: "Chia Sẻ Weibo (SDK CN)" },
  { SubModuleId: 8700, OrderNum: 35, IfOpen: 0, Name: "Bao Lì Xì WeChat (SDK CN)" },
  { SubModuleId: 8800, OrderNum: 36, IfOpen: 0, Name: "Theo Dõi WeChat 8800 (SDK CN)" },
  { SubModuleId: 8801, OrderNum: 37, IfOpen: 0, Name: "Sự Kiện WeChat (SDK CN)" },
  { SubModuleId: 8802, OrderNum: 38, IfOpen: 0, Name: "Quà Theo Dõi WeChat (SDK CN)" },
  { SubModuleId: 8900, OrderNum: 39, IfOpen: 0, Name: "Thư Quý Tân VIP CN (SDK CN)" },
  { SubModuleId: 10201, OrderNum: 40, IfOpen: 0, Name: "Điểm Danh WeChat (SDK CN)" },
  { SubModuleId: 10401, OrderNum: 41, IfOpen: 0, Name: "Chống Nghiện Game CN (SDK CN)" },
  { SubModuleId: 10901, OrderNum: 42, IfOpen: 0, Name: "CSKH Nội Địa CN (SDK CN)" },
  { SubModuleId: 4100, OrderNum: 43, IfOpen: 0, Name: "Đạn Mạc (Barrage)" },
  { SubModuleId: 5900, OrderNum: 44, IfOpen: 0, Name: "Giao Diện Năm Mới (CN)" },
  { SubModuleId: 9600, OrderNum: 45, IfOpen: 1, Name: "Chuyển Đổi Hoạt Hình (CartoonSwitch)" },
  { SubModuleId: 9400, OrderNum: 46, IfOpen: 1, Name: "Giao Diện Noel (Christmas)" },
  { SubModuleId: 12010, OrderNum: 47, IfOpen: 1, Name: "Gộp Các Nút Sự Kiện Ở Sảnh" },
];

export const EVENT_PRESETS = [
  // 1. Chiêu Mộ Thần Tướng (9300)
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 81, activityEnumId: 81, name: "Chiêu Mộ Thần Tướng A (InuYasha / Sesshomaru / Naraku)" },
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 82, activityEnumId: 82, name: "Chiêu Mộ Thần Tướng B (Inu no Taishou / Midoriko / Takemaru)" },
  { category: "Chiêu Mộ Thần Tướng (9300)", moduleSub: 9300, activityId: 87, activityEnumId: 87, name: "Chiêu Mộ Thần Tướng C (Kikyo / Kanade Hime / Kaguya)" },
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
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 4700, activityId: 4700, activityEnumId: 4700, name: "Thắp Sáng Noel" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 6800, activityId: 6800, activityEnumId: 6800, name: "Giờ Vàng Giá Sốc (Săn Sale)" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 6900, activityId: 6900, activityEnumId: 6900, name: "Treo Thưởng Hạn Giờ" },
  { category: "Vui Chơi & Quay Thưởng", moduleSub: 12100, activityId: 12100, activityEnumId: 12100, name: "Vòng Quay Skin" },

  // 4. Phúc Lợi x2 & Giảm Giá (4413..4420)
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4413, activityId: 4413, activityEnumId: 13, name: "Phúc Lợi Đấu Trường" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4414, activityId: 4414, activityEnumId: 14, name: "Phúc Lợi Đấu Võ Đại Hội" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4415, activityId: 4415, activityEnumId: 15, name: "Phúc Lợi Kho Vàng" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4416, activityId: 4416, activityEnumId: 16, name: "Giảm Giá Triệu Hồi Trang Bị" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4417, activityId: 4417, activityEnumId: 17, name: "Giảm Giá Chiêu Mộ Tướng" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4418, activityId: 4418, activityEnumId: 18, name: "Bạo Kích Ghép Trang Bị" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4419, activityId: 4419, activityEnumId: 19, name: "Bạo Kích Triệu Hồi Trang Bị" },
  { category: "Phúc Lợi x2 & Giảm Giá", moduleSub: 4420, activityId: 4420, activityEnumId: 20, name: "x2 Chiến Công Mộ Thần Binh" },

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

  // 8. Sự Kiện v600 (Đại Phú Ông, Phi Hành Khí, Bảo Tàng Sát Điện, Rơi Hạn Giờ, Tích Điểm Mới)
  { category: "Sự Kiện v600", moduleSub: 10101, activityId: 10101, activityEnumId: 104, name: "v600 - Đại Phú Ông (Millionaire)" },
  { category: "Sự Kiện v600", moduleSub: 8400, activityId: 8400, activityEnumId: 102, name: "v600 - Đổi Phi Hành Khí Hạn Giờ" },
  { category: "Sự Kiện v600", moduleSub: 8500, activityId: 8500, activityEnumId: 47, name: "v600 - Bảo Tàng Sát Sinh Hoàn" },
  { category: "Sự Kiện v600", moduleSub: 4431, activityId: 4431, activityEnumId: 39, name: "Yêu Vương Rơi Quà" },
  { category: "Sự Kiện v600", moduleSub: 4433, activityId: 4433, activityEnumId: 49, name: "Ải Thường Rơi Quà" },
  { category: "Sự Kiện v600", moduleSub: 10701, activityId: 10701, activityEnumId: 105, name: "v600 - Phản Hồi Năng Động (ActiveFeedback)" },
  { category: "Sự Kiện v600", moduleSub: 11201, activityId: 11201, activityEnumId: 106, name: "v600 - Đua Top Tích Điểm Mới (IntegralRanking)" },
  { category: "Sự Kiện v600", moduleSub: 4430, activityId: 4430, activityEnumId: 45, name: "v600 - Đua Top Tích Điểm Nạp (TimedScoreRank)" },
];

export const EVENT_CONFLICT_GROUPS = [
  { key: "money_tree", label: "Cây Tiền", subs: [4432, 6305, 6405] },
  { key: "single_recharge", label: "Nạp Đơn", subs: [4401, 6302, 6402] },
  { key: "total_recharge", label: "Tích Nạp", subs: [4402, 6301, 6401] },
  { key: "total_spend", label: "Tích Tiêu", subs: [4403, 6309, 6409] },
  { key: "exchange", label: "Đổi Quà", subs: [4406, 6303, 6403] },
  { key: "luck_draw", label: "Vòng Quay Bảo Khố", subs: [4412, 6304, 6404] },
  { key: "smash_eggs", label: "Đập Trứng Vàng", subs: [4426, 6306, 6406] },
  { key: "day_login", label: "Đăng Nhập Tích Lũy", subs: [4427, 6308, 6408] },
  { key: "score_shop", label: "Shop Tích Điểm", subs: [4428, 6311, 6411] },
  { key: "choice_recharge", label: "Nạp Chọn Quà", subs: [4429, 6314, 6414] },
  { key: "score_rank", label: "Đua Top Tích Điểm", subs: [4430, 6313, 6413] },
];

const EVENT_CONFLICT_MAP = new Map();
for (const grp of EVENT_CONFLICT_GROUPS) {
  for (const sub of grp.subs) {
    EVENT_CONFLICT_MAP.set(sub, grp);
  }
}

export function getEventConflictInfo(ev) {
  const sub = mp.safeInt(ev?.moduleSub, 0);
  if (sub === 9300) {
    const enumId = mp.safeInt(ev?.activityEnumId ?? ev?.activityId, 81) || 81;
    return {
      key: `recruit_9300:${enumId}`,
      label: String(ev?.name || `Chiêu Mộ Thần Tướng #${enumId}`).trim(),
    };
  }
  const grp = EVENT_CONFLICT_MAP.get(sub);
  if (grp) return { key: grp.key, label: grp.label };
  return { key: `mod:${sub}`, label: String(ev?.name || `Module ${sub}`).trim() };
}

// In-memory fast cache synchronized per-process/DO when config is loaded or updated
let _liveSysConfig = { ...DEFAULT_SYSTEM_CONFIG };
let _eventServerCtx = 0;
let _eventQaCtx = false;
const _liveTimedBySid = new Map();
const _liveModulesBySid = new Map();
let _liveSyncVersion = Math.floor(Date.now() / 1000);

export function setEventServerContext(id) {
  _eventServerCtx = mp.safeInt(id, 0);
}

export function setEventQaContext(v) {
  _eventQaCtx = Boolean(v);
}

export function getEventServerContext() {
  return _eventServerCtx;
}

export function isEventQaContext() {
  return _eventQaCtx;
}

export function bumpLiveSyncVersion() {
  _liveSyncVersion = Math.max(_liveSyncVersion + 1, Math.floor(Date.now() / 1000));
  return _liveSyncVersion;
}

export function getLiveSyncVersion() {
  return _liveSyncVersion;
}

export function getCachedModulesInfo() {
  if (_eventQaCtx) return null;
  return _liveModulesBySid.get(_eventServerCtx) ?? null;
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

export function parseDateTimeToSec(str) {
  if (!str) return 0;
  const s = String(str).trim().replace(" ", "T");
  // Treat naive timestamps as UTC+7 (Vietnam time)
  const hasTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s);
  const ms = Date.parse(hasTz ? s : `${s}+07:00`);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

const _adminReadCache = {
  sysCfg: { key: "", value: null },
  events: { key: "", value: null },
  activeEvents: { key: "", value: null },
  modules: { key: "", value: null },
  effectiveModules: { key: "", value: null },
  servers: { key: "", value: null },
  banned: { key: "", value: null },
  globalRewards: { key: "", value: null },
  globalEmails: { key: "", value: null },
};

function _globalFeatureCacheKey(feature) {
  return `${mp.getGlobalResetEpoch()}:${mp.getGlobalFeatureVersion(feature)}`;
}

export function getAdminSyncVersion() {
  const epoch = mp.getGlobalResetEpoch();
  const vEvt = mp.getGlobalFeatureVersion("admin_events");
  const vMod = mp.getGlobalFeatureVersion("admin_modules");
  const minBucket = Math.floor(nowTs() / 60);
  return `${epoch}:${vEvt}:${vMod}:${minBucket}`;
}

export function getSystemConfig(conn) {
  if (!conn) return { ..._liveSysConfig };
  const cKey = _globalFeatureCacheKey("admin_system_config");
  if (_adminReadCache.sysCfg.key === cKey && _adminReadCache.sysCfg.value) {
    return { ..._adminReadCache.sysCfg.value };
  }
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
  _adminReadCache.sysCfg = { key: cKey, value: cfg };
  return { ...cfg };
}

let _sysConfigVersion = 0;

export function getCachedSystemConfig() {
  return _liveSysConfig;
}

export function getSystemConfigVersion() {
  return _sysConfigVersion;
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
  _sysConfigVersion += 1;
  _adminReadCache.sysCfg = { key: _globalFeatureCacheKey("admin_system_config"), value: next };
  return next;
}

const DEFAULT_TURSO_META = {
  accountNote: "",
  cycleMonth: "",
  readLimit: 500_000_000,
  writeLimit: 10_000_000,
  storageLimitMb: 5120,
  readAccumulated: 0,
  writeAccumulated: 0,
  platformApiToken: "",
  platformOrgSlug: "",
  platformDbName: "",
  updatedAt: 0,
};

function currentTursoBillingMonth() {
  return new Date().toISOString().slice(0, 7);
}

export function maskSecretToken(token) {
  const s = String(token || "").trim();
  if (!s) return "";
  if (s.length <= 10) return "••••••••";
  return `${s.slice(0, 6)}••••${s.slice(-4)}`;
}

/** Load persisted per-cluster Turso owner note, plan quotas, and optional Platform API credentials. */
export function normalizeTursoPlatformToken(raw) {
  let s = String(raw || "").trim();
  s = s.replace(/^["'`]+|["'`]+$/g, "").trim();
  if (/^bearer\s+/i.test(s)) s = s.replace(/^bearer\s+/i, "").trim();
  s = s.replace(/^["'`]+|["'`]+$/g, "").replace(/\s+/g, "");
  return s.slice(0, 2000);
}

export function getTursoMeta(conn) {
  const curMonth = currentTursoBillingMonth();
  if (!conn) return { ...DEFAULT_TURSO_META, cycleMonth: curMonth };
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_turso_meta", () => ({
    ...DEFAULT_TURSO_META,
    cycleMonth: curMonth,
  }));
  const storedMonth = String(raw?.cycleMonth || "");
  const sameMonth = !storedMonth || storedMonth === curMonth;
  return {
    accountNote: String(raw?.accountNote || "").slice(0, 300),
    cycleMonth: curMonth,
    readLimit: Math.max(1, Math.floor(Number(raw?.readLimit) || DEFAULT_TURSO_META.readLimit)),
    writeLimit: Math.max(1, Math.floor(Number(raw?.writeLimit) || DEFAULT_TURSO_META.writeLimit)),
    storageLimitMb: Math.max(1, Math.floor(Number(raw?.storageLimitMb) || DEFAULT_TURSO_META.storageLimitMb)),
    readAccumulated: sameMonth ? Math.max(0, Math.floor(Number(raw?.readAccumulated) || 0)) : 0,
    writeAccumulated: sameMonth ? Math.max(0, Math.floor(Number(raw?.writeAccumulated) || 0)) : 0,
    platformApiToken: normalizeTursoPlatformToken(raw?.platformApiToken),
    platformOrgSlug: String(raw?.platformOrgSlug || "").trim().slice(0, 120),
    platformDbName: String(raw?.platformDbName || "").trim().slice(0, 120),
    updatedAt: Math.max(0, Math.floor(Number(raw?.updatedAt) || 0)),
  };
}

/** Update Turso owner note, monthly quotas, usage baseline/checkpoint, or Platform API settings. */
export function saveTursoMeta(conn, patch = {}) {
  const cur = getTursoMeta(conn);
  const next = { ...cur };
  if (patch.accountNote !== undefined) {
    next.accountNote = String(patch.accountNote || "").trim().slice(0, 300);
  }
  if (patch.readLimit !== undefined) {
    const v = Number(patch.readLimit);
    if (Number.isFinite(v) && v >= 1) next.readLimit = Math.floor(v);
  }
  if (patch.writeLimit !== undefined) {
    const v = Number(patch.writeLimit);
    if (Number.isFinite(v) && v >= 1) next.writeLimit = Math.floor(v);
  }
  if (patch.storageLimitMb !== undefined) {
    const v = Number(patch.storageLimitMb);
    if (Number.isFinite(v) && v >= 1) next.storageLimitMb = Math.floor(v);
  }
  if (patch.readUsedNow !== undefined && patch.readUsedNow !== null && patch.readUsedNow !== "") {
    const v = Number(patch.readUsedNow);
    if (Number.isFinite(v) && v >= 0) next.readAccumulated = Math.floor(v);
  } else if (patch.addReads !== undefined) {
    const v = Number(patch.addReads);
    if (Number.isFinite(v) && v > 0) next.readAccumulated = Math.floor(cur.readAccumulated + v);
  }
  if (patch.writeUsedNow !== undefined && patch.writeUsedNow !== null && patch.writeUsedNow !== "") {
    const v = Number(patch.writeUsedNow);
    if (Number.isFinite(v) && v >= 0) next.writeAccumulated = Math.floor(v);
  } else if (patch.addWrites !== undefined) {
    const v = Number(patch.addWrites);
    if (Number.isFinite(v) && v > 0) next.writeAccumulated = Math.floor(cur.writeAccumulated + v);
  }
  if (patch.clearPlatformToken) {
    next.platformApiToken = "";
  } else if (typeof patch.platformApiToken === "string" && normalizeTursoPlatformToken(patch.platformApiToken)) {
    next.platformApiToken = normalizeTursoPlatformToken(patch.platformApiToken);
  }
  if (patch.platformOrgSlug !== undefined) {
    next.platformOrgSlug = String(patch.platformOrgSlug || "").trim().slice(0, 120);
  }
  if (patch.platformDbName !== undefined) {
    next.platformDbName = String(patch.platformDbName || "").trim().slice(0, 120);
  }
  next.cycleMonth = currentTursoBillingMonth();
  next.updatedAt = Math.floor(Date.now() / 1000);
  if (conn) {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_turso_meta", next);
  }
  return next;
}

export function getAdminEvents(conn) {
  if (!conn) return defaultEventsList();
  const cKey = _globalFeatureCacheKey("admin_events");
  if (_adminReadCache.events.key === cKey && Array.isArray(_adminReadCache.events.value)) {
    return _adminReadCache.events.value;
  }
  const state = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_events", () => ({
    list: defaultEventsList(),
  }));
  const list = Array.isArray(state.list) ? state.list : defaultEventsList();
  _adminReadCache.events = { key: cKey, value: list };
  return list;
}

const PHASE_REWARDS_STATE_KEY = "admin_event_phase_rewards";
const MAX_PHASES_PER_CAMPAIGN = 12;

function _formatSecToDateTimeVN(sec) {
  const d = new Date((Math.floor(sec) + 7 * 3600) * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function _dropPhaseRewards(conn, ids) {
  if (!conn || !Array.isArray(ids) || ids.length === 0) return 0;
  const idSet = new Set(ids.map((id) => String(id || "").trim()).filter(Boolean));
  if (idSet.size === 0) return 0;
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, PHASE_REWARDS_STATE_KEY, () => ({}));
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return 0;
  let removed = 0;
  const next = { ...raw };
  for (const id of idSet) {
    if (Object.prototype.hasOwnProperty.call(next, id)) {
      delete next[id];
      removed += 1;
    }
  }
  if (removed > 0) {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, PHASE_REWARDS_STATE_KEY, next);
  }
  return removed;
}

export function normalizeEventPhases(list) {
  const rawList = Array.isArray(list) ? list : [];
  const cloned = rawList.map((e, idx) => {
    const serverId = 0 /* sự kiện áp dụng mọi máy chủ */;
    const moduleSub = mp.safeInt(e?.moduleSub, 9300);
    const activityId = mp.safeInt(e?.activityId, mp.safeInt(e?.moduleSub, 81));
    const activityEnumId = mp.safeInt(e?.activityEnumId, activityId);
    const rawCid = typeof e?.campaignId === "string" ? e.campaignId.trim().slice(0, 64) : "";
    const campaignId = rawCid || `s${serverId}-${moduleSub}-${activityEnumId}`;
    const phaseLabel = typeof e?.phaseLabel === "string" ? e.phaseLabel.trim().slice(0, 24) : "";
    return {
      ...e,
      serverId,
      moduleSub,
      activityId,
      activityEnumId,
      campaignId,
      phaseNo: mp.safeInt(e?.phaseNo, idx + 1),
      phaseLabel,
    };
  });

  const byCampaign = new Map();
  for (let i = 0; i < cloned.length; i += 1) {
    const ev = cloned[i];
    let group = byCampaign.get(ev.campaignId);
    if (!group) {
      group = [];
      byCampaign.set(ev.campaignId, group);
    }
    group.push({ ev, origIdx: i, startTs: parseDateTimeToSec(ev.startDate) });
  }

  for (const group of byCampaign.values()) {
    if (group.length > MAX_PHASES_PER_CAMPAIGN) {
      throw new Error("Mỗi sự kiện chỉ được tối đa 12 đợt");
    }
    group.sort((a, b) => {
      if (a.startTs !== b.startTs) return a.startTs - b.startTs;
      return a.origIdx - b.origIdx;
    });
    for (let i = 0; i < group.length; i += 1) {
      const cur = group[i].ev;
      if (i > 0) {
        const prev = group[i - 1].ev;
        const prevStart = parseDateTimeToSec(prev.startDate);
        const prevEnd = parseDateTimeToSec(prev.endDate);
        const curStart = parseDateTimeToSec(cur.startDate);
        if (prevStart > 0 && prevEnd > 0 && curStart > 0 && curStart <= prevEnd && curStart > prevStart) {
          prev.endDate = _formatSecToDateTimeVN(curStart - 1);
        }
      }
      cur.phaseNo = i + 1;
      if (!cur.phaseLabel) {
        cur.phaseLabel = `Đợt ${cur.phaseNo}`;
      }
    }
  }

  return cloned;
}

// Sự kiện có quà xếp hạng, hết đợt máy chủ tự trả
export const RANK_PAYOUT_SUBS = new Set([4410, 4421, 4422, 4430, 6313, 6413]);

export function pruneExpiredAdminEvents(conn, nowSec = nowTs(), onExpire = null) {
  if (!conn) return { removed: 0, list: [] };
  try {
    const now = Number.isFinite(Number(nowSec)) ? Math.floor(Number(nowSec)) : nowTs();
    const current = getAdminEvents(conn);
    const kept = [];
    const removedIds = [];
    let removed = 0;
    for (const ev of current) {
      const endTs = parseDateTimeToSec(ev?.endDate);
      if (endTs > 0 && now > endTs) {
        const sub = mp.safeInt(ev?.moduleSub, 0);
        if (typeof onExpire === "function" && RANK_PAYOUT_SUBS.has(sub) && ev?.enabled) {
          try {
            onExpire(ev, now, conn);
          } catch (err) {
            console.warn("[AdminEvents] onExpire failed for event:", ev?.id || sub, err?.message || err);
            kept.push(ev);
            continue;
          }
        }
        removed += 1;
        if (ev?.id) removedIds.push(ev.id);
        continue;
      }
      kept.push(ev);
    }
    if (removed > 0) {
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_events", { list: kept });
      _dropPhaseRewards(conn, removedIds);
      _adminReadCache.events = { key: _globalFeatureCacheKey("admin_events"), value: kept };
      _adminReadCache.activeEvents = { key: "", value: null };
      _adminReadCache.effectiveModules = { key: "", value: null };
      getEffectiveModulesInfo(conn);
    }
    return { removed, list: kept };
  } catch (err) {
    console.warn("[AdminEvents] Không kết thúc được sự kiện hết hạn:", err);
    return { removed: 0, list: [] };
  }
}

function eventTimeRangesOverlap(a, b) {
  const aStartRaw = parseDateTimeToSec(a?.startDate);
  const aEndRaw = parseDateTimeToSec(a?.endDate);
  const bStartRaw = parseDateTimeToSec(b?.startDate);
  const bEndRaw = parseDateTimeToSec(b?.endDate);
  const aStart = aStartRaw > 0 ? aStartRaw : -Infinity;
  const aEnd = aEndRaw > 0 ? aEndRaw : Infinity;
  const bStart = bStartRaw > 0 ? bStartRaw : -Infinity;
  const bEnd = bEndRaw > 0 ? bEndRaw : Infinity;
  if (aEnd < aStart || bEnd < bStart) return false;
  return aStart <= bEnd && bStart <= aEnd;
}

function eventServersOverlap(a, b) {
  return !a.serverId || !b.serverId || a.serverId === b.serverId;
}

export function saveAdminEvents(conn, list) {
  const rawList = Array.isArray(list) ? list : [];
  for (let i = 0; i < rawList.length; i += 1) {
    if (!rawList[i] || typeof rawList[i] !== "object" || Array.isArray(rawList[i])) {
      throw new Error(`Mục sự kiện #${i + 1} không hợp lệ (phải là object).`);
    }
  }
  const prevIds = conn
    ? new Set(getAdminEvents(conn).map((ev) => String(ev?.id || "")).filter(Boolean))
    : new Set();
  const now = nowTs();
  const clean = rawList
    .map((e, idx) => {
      const serverId = 0 /* sự kiện áp dụng mọi máy chủ */;
      const moduleSub = mp.safeInt(e.moduleSub, 9300);
      const activityId = mp.safeInt(e.activityId, mp.safeInt(e.moduleSub, 81));
      const activityEnumId = mp.safeInt(e.activityEnumId, activityId);
      const rawCid = typeof e.campaignId === "string" ? e.campaignId.trim().slice(0, 64) : "";
      return {
        id: String(e.id || `evt-${Date.now()}-${idx}`),
        serverId,
        moduleSub,
        activityId,
        activityEnumId,
        name: String(e.name || "Sự Kiện").trim().slice(0, 80),
        startDate: String(e.startDate || "2025-01-01 00:00:00").trim(),
        endDate: String(e.endDate || "2099-12-31 23:59:59").trim(),
        xssx: mp.safeInt(e.xssx, idx + 1),
        enabled: Boolean(e.enabled),
        refNum: String(e.refNum ?? "").trim().slice(0, 40),
        campaignId: rawCid || `s${serverId}-${moduleSub}-${activityEnumId}`,
        phaseNo: mp.safeInt(e.phaseNo, idx + 1),
        phaseLabel: typeof e.phaseLabel === "string" ? e.phaseLabel.trim().slice(0, 24) : "",
      };
    })
    .filter((ev) => {
      const eTs = parseDateTimeToSec(ev.endDate);
      return !(eTs > 0 && now > eTs);
    });
  const normalized = normalizeEventPhases(clean);
  const seenEnabledByKey = new Map();
  for (const ev of normalized) {
    if (ev.moduleSub === 9300 && (ev.activityEnumId < 81 || ev.activityEnumId > 87)) {
      throw new Error(`Mã tab Chiêu Mộ (${ev.activityEnumId}) cho sự kiện "${ev.name}" không hợp lệ (chỉ hỗ trợ 81–87).`);
    }
    if (!ev.enabled) continue;
    const sTs = parseDateTimeToSec(ev.startDate);
    const eTs = parseDateTimeToSec(ev.endDate);
    if (sTs <= 0 || eTs <= 0 || eTs < sTs) {
      throw new Error(`Thời gian không hợp lệ cho sự kiện "${ev.name}" (${ev.startDate} → ${ev.endDate}).`);
    }
    const info = getEventConflictInfo(ev);
    const prevList = seenEnabledByKey.get(info.key) || [];
    const overlapping = prevList.find((prev) => eventServersOverlap(prev, ev) && eventTimeRangesOverlap(prev, ev));
    if (overlapping) {
      const conflictServerId = ev.serverId || overlapping.serverId;
      const serverSuffix = conflictServerId ? ` [Máy chủ S${conflictServerId}]` : "";
      throw new Error(
        `Sự kiện "${overlapping.name}" và "${ev.name}" cùng loại "${info.label}" đang trùng thời gian (${overlapping.startDate} → ${overlapping.endDate} và ${ev.startDate} → ${ev.endDate}). Hãy đặt chúng thành 2 ĐỢT nối tiếp nhau (đợt sau bắt đầu sau khi đợt trước kết thúc) hoặc tắt bớt một cái.${serverSuffix}`
      );
    }
    prevList.push(ev);
    seenEnabledByKey.set(info.key, prevList);
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_events", { list: normalized });
  const keptIds = new Set(normalized.map((ev) => ev.id));
  const removedIds = [...prevIds].filter((id) => !keptIds.has(id));
  if (removedIds.length > 0) {
    _dropPhaseRewards(conn, removedIds);
  }
  getEffectiveModulesInfo(conn);
  return normalized;
}

// Bảng rơi đồ của sự kiện 4431 (Yêu Vương) và 4433 (Ải Thường), sửa được trong adnim
export const DROP_TABLE_BY_SUB = Object.freeze({ 4431: "boss.drop", 4433: "stage.drop" });

// Danh sách món và tỉ lệ để màn hình hiện đúng bảng đang chạy
function dropPreview(conn, moduleSub) {
  const key = DROP_TABLE_BY_SUB[moduleSub];
  if (!conn || !key) return null;
  return rewardTable(conn, key, {}).map((row) => ({ R: row.GetResource, P: row.Rate }));
}

const WELFARE_REF_DEFAULTS = Object.freeze({
  4413: 2,
  4414: 2,
  4415: 150,
  4416: 50,
  4417: 50,
  4418: "10,15,20",
  4419: "10,15,20",
  4420: 2,
});

function normalizeWelfareRefNum(moduleSub, rawRefNum) {
  const mod = mp.safeInt(moduleSub, 0);
  if (!Object.prototype.hasOwnProperty.call(WELFARE_REF_DEFAULTS, mod)) return undefined;
  const defVal = WELFARE_REF_DEFAULTS[mod];
  const raw = String(rawRefNum ?? "").trim();
  if (mod === 4418 || mod === 4419) {
    const cleaned = raw
      .replace(/[^0-9,]/g, "")
      .split(",")
      .filter(Boolean)
      .join(",");
    return cleaned || defVal;
  }
  if (!raw) return defVal;
  const n = Number(raw);
  if (!Number.isFinite(n)) return defVal;
  // Loại nhân thưởng: nhiều nhất 10 lần; Kim Khố ghi phần trăm nên từ 100 tới 1000
  const [minVal, maxVal] = mod === 4416 || mod === 4417 ? [1, 100] : mod === 4415 ? [100, 1000] : [1, 10];
  return Math.max(minVal, Math.min(maxVal, Math.trunc(n)));
}

export function getActiveTimedActivityOpenInfo(conn, nowSec = null, serverId = null) {
  const sid = serverId == null ? _eventServerCtx : mp.safeInt(serverId, 0);
  const now = nowSec ?? nowTs();
  const cacheable = !_eventQaCtx && Boolean(conn) && nowSec === null;
  const cKey = cacheable ? `${_globalFeatureCacheKey("admin_events")}:${Math.floor(now / 15)}:s${sid}` : "";
  if (cacheable && _adminReadCache.activeEvents.key === cKey && _adminReadCache.activeEvents.value) {
    return _adminReadCache.activeEvents.value;
  }
  const rawEvents = getAdminEvents(conn);
  const events = _eventQaCtx
    ? [
        ...rawEvents,
        ...EVENT_PRESETS
          .filter((p) => {
            const ms = mp.safeInt(p.moduleSub, 0);
            return ms < 6300 || ms > 6499;
          })
          .map((p) => ({
            moduleSub: p.moduleSub,
            activityId: p.activityId,
            activityEnumId: p.activityEnumId,
            name: p.name,
            enabled: true,
            startDate: "2025-01-01 00:00:00",
            endDate: "2099-12-31 23:59:59",
          })),
      ]
    : rawEvents;
  const out = {};
  const seenConflictKeys = new Set();
  for (const ev of events) {
    if (!ev.enabled) continue;
    if (sid > 0 && mp.safeInt(ev.serverId, 0) > 0 && mp.safeInt(ev.serverId, 0) !== sid) continue;
    const startTs = parseDateTimeToSec(ev.startDate);
    const endTs = parseDateTimeToSec(ev.endDate);
    if (startTs > 0 && now < startTs && !_eventQaCtx) continue;
    if (endTs > 0 && now > endTs) continue;
    // Enforce runtime deduplication across mutually-exclusive conflict groups (guards legacy saved events)
    const conflictInfo = getEventConflictInfo(ev);
    if (conflictInfo && conflictInfo.key && conflictInfo.key !== "none") {
      if (seenConflictKeys.has(conflictInfo.key)) continue;
      seenConflictKeys.add(conflictInfo.key);
    }
    const key = String(ev.moduleSub);
    if (!out[key]) out[key] = [];
    const endDateVal = endTs || (now + 7 * 86400);
    const startDateVal = startTs > 0 ? startTs : Math.max(0, endDateVal - 7 * 86400);
    const refNumVal = normalizeWelfareRefNum(ev.moduleSub, ev.refNum);
    const drops = dropPreview(conn, mp.safeInt(ev.moduleSub, 0));
    out[key].push({
      ActivityId: ev.activityId,
      Name: ev.name,
      StartDate: startDateVal,
      EndDate: endDateVal,
      Xssx: ev.xssx || 1,
      ExtraInfo: {
        ActivityEnumId: ev.activityEnumId,
        ...(refNumVal !== undefined ? { RefNum: refNumVal } : {}),
        ...(drops ? { Drops: drops } : {}),
      },
    });
  }
  // Prevent duplicate "NGÀY LỄ" (sy_107.png) icons on HomeScene:
  // Module 6300 (FestivalActivity) and 6400 (CommonHoliday) both render sy_107.png side-by-side.
  // If both 63xx and 64xx events are active concurrently, fold 63xx into 64xx (CommonHolidayScene supports all 11 tabs).
  const fest63Keys = Object.keys(out).filter((k) => {
    const n = mp.safeInt(k, 0);
    return n >= 6301 && n <= 6399 && Array.isArray(out[k]) && out[k].length > 0;
  });
  const holiday64Keys = Object.keys(out).filter((k) => {
    const n = mp.safeInt(k, 0);
    return n >= 6401 && n <= 6499 && Array.isArray(out[k]) && out[k].length > 0;
  });
  if (fest63Keys.length > 0 && holiday64Keys.length > 0) {
    for (const fKey of fest63Keys) {
      const target64Key = String(mp.safeInt(fKey, 0) + 100);
      if (!out[target64Key] || out[target64Key].length === 0) {
        out[target64Key] = out[fKey];
      }
      delete out[fKey];
    }
  }
  if (cacheable) {
    _liveTimedBySid.set(sid, out);
    _adminReadCache.activeEvents = { key: cKey, value: out };
  }
  return out;
}

export function getWelfareRefNum(conn, moduleSub, nowSec = null) {
  const mod = mp.safeInt(moduleSub, 0);
  if (mod < 4413 || mod > 4420) return null;
  const parsedNow = nowSec != null ? Number(nowSec) : NaN;
  const now = Number.isFinite(parsedNow) ? Math.floor(parsedNow) : nowTs();
  const openInfo = getActiveTimedActivityOpenInfo(conn, nowSec);
  const list = openInfo && Array.isArray(openInfo[String(mod)]) ? openInfo[String(mod)] : [];
  const active = list.find((it) => {
    const endDate = Number(it?.EndDate);
    return Number.isFinite(endDate) && endDate > now;
  });
  const refVal = active?.ExtraInfo?.RefNum;
  return refVal !== undefined && refVal !== null ? refVal : null;
}

export function getCachedTimedActivityOpenInfo() {
  if (_eventQaCtx) return getActiveTimedActivityOpenInfo(null);
  const cached = _liveTimedBySid.get(_eventServerCtx);
  if (cached) return cached;
  return getActiveTimedActivityOpenInfo(null);
}

export function getActiveTimedRecruitEnumId(conn, preferredEnumId = 0) {
  const active = getActiveTimedActivityOpenInfo(conn);
  const list = active && Array.isArray(active["9300"]) ? active["9300"] : [];
  const pref = mp.safeInt(preferredEnumId, 0);
  if (pref >= 81 && pref <= 87) {
    if (list.length === 0) return pref;
    const matched = list.find(
      (it) => mp.safeInt(it?.ExtraInfo?.ActivityEnumId ?? it?.ActivityId, 0) === pref
    );
    if (matched) return pref;
  }
  if (list.length > 0) {
    const eid = mp.safeInt(list[0]?.ExtraInfo?.ActivityEnumId ?? list[0]?.ActivityId, 81);
    if (eid >= 81 && eid <= 87) return eid;
  }
  return pref >= 81 && pref <= 87 ? pref : 81;
}

export function getActiveEventWindow(conn, opts = {}, fallbackEnd = null) {
  const now = nowTs();
  const fallback = fallbackEnd ?? (now + 30 * 86400);
  const reqActId = mp.safeInt(opts?.activityId, 0);
  const reqEnumId = mp.safeInt(opts?.activityEnumId, 0);
  const moduleSubs = Array.isArray(opts?.moduleSubs) ? opts.moduleSubs.map((m) => String(m)) : [];
  const active = getActiveTimedActivityOpenInfo(conn, now);
  const entries = Object.entries(active ?? {});
  const moduleItems = entries
    .filter(([mKey, arr]) => Array.isArray(arr) && (moduleSubs.length === 0 || moduleSubs.includes(mKey)))
    .flatMap(([, arr]) => arr)
    .filter((item) => mp.safeInt(item?.EndDate, 0) > 0);

  let item;
  if (reqEnumId > 0) {
    item = moduleItems.find((entry) =>
      mp.safeInt(entry?.ExtraInfo?.ActivityEnumId ?? entry?.ActivityId, 0) === reqEnumId);
  }
  if (!item && reqActId > 0) {
    item = moduleItems.find((entry) => mp.safeInt(entry?.ActivityId, 0) === reqActId);
    item ??= entries.flatMap(([, arr]) => Array.isArray(arr) ? arr : []).find((entry) =>
      mp.safeInt(entry?.ActivityId, 0) === reqActId && mp.safeInt(entry?.EndDate, 0) > 0);
  }
  if (!item) {
    for (const mKey of moduleSubs) {
      const arr = active?.[mKey];
      if (!Array.isArray(arr)) continue;
      item = arr.find((entry) => mp.safeInt(entry?.EndDate, 0) > 0);
      if (item) break;
    }
  }

  return {
    start: mp.safeInt(item?.StartDate, 0),
    end: item ? mp.safeInt(item.EndDate, fallback) : fallback,
    activityId: mp.safeInt(item?.ActivityId, 0),
  };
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

  if (reqEnumId <= 0 && reqActId > 0 && active && typeof active === "object") {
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

  const events = reqEnumId <= 0 && reqActId > 0 ? getAdminEvents(conn) : null;
  if (events) {
    for (const ev of events) {
      if (!ev.enabled || mp.safeInt(ev.activityId, 0) !== reqActId) continue;
      const endTs = parseDateTimeToSec(ev.endDate);
      if (endTs > 0) return endTs;
    }
  }

  if (reqEnumId <= 0 && moduleSubs.length > 0 && active && typeof active === "object") {
    for (const mKey of moduleSubs) {
      const arr = active[mKey];
      if (Array.isArray(arr) && arr.length > 0 && mp.safeInt(arr[0]?.EndDate, 0) > 0) {
        return mp.safeInt(arr[0].EndDate, fallback);
      }
    }
  }

  // Fallback to enabled event definition in admin_events if not yet started or just ended
  for (const ev of events ?? getAdminEvents(conn)) {
    if (!ev.enabled) continue;
    const matchMod = moduleSubs.length > 0 && moduleSubs.includes(String(ev.moduleSub));
    if (reqEnumId > 0 && (mp.safeInt(ev.activityEnumId, 0) !== reqEnumId || (moduleSubs.length > 0 && !matchMod))) continue;
    if (reqEnumId <= 0 && !matchMod) continue;
    const endTs = parseDateTimeToSec(ev.endDate);
    if (endTs > 0) return endTs;
  }
  return fallback;
}

export function getAdminModules(conn) {
  const inviteNow = inviteOn();
  const cKey = conn ? `${_globalFeatureCacheKey("admin_modules")}:${inviteNow ? 1 : 0}` : "";
  if (conn && _adminReadCache.modules.key === cKey && Array.isArray(_adminReadCache.modules.value)) {
    return _adminReadCache.modules.value;
  }
  const saved = conn
    ? mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_modules", () => ({
        overrides: {},
        v600PetMigrated: true,
        cnSdkModulesMigrated: true,
        cartoonEnabled: true,
      }))
    : { overrides: {}, v600PetMigrated: true, cnSdkModulesMigrated: true, cartoonEnabled: true };
  const overrides = saved.overrides && typeof saved.overrides === "object" ? { ...saved.overrides } : {};
  let dirty = false;
  overrides["2708"] = inviteNow && !saved.inviteOff ? 1 : 0; // Mời Bạn mở theo lịch, chỉ tắt tay được khi đang trong đợt
  if (conn && !saved.v600PetMigrated) {
    delete overrides["7400"];
    delete overrides["7500"];
    dirty = true;
  }
  if (conn && !saved.cnSdkModulesMigrated) {
    for (const id of CN_SDK_DISABLED_MODULES) {
      overrides[String(id)] = 0;
    }
    dirty = true;
  }
  if (conn && !saved.cartoonEnabled) {
    delete overrides["9600"];
    dirty = true;
  }
  if (dirty && conn) {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_modules", {
      overrides,
      inviteOff: Boolean(saved.inviteOff),
      v600PetMigrated: true,
      cnSdkModulesMigrated: true,
      cartoonEnabled: true,
    });
  }
  const openLvById = _moduleOpenLvMap();
  const result = DEFAULT_MODULES.map((m) => ({
    ...m,
    IfOpen: overrides[String(m.SubModuleId)] !== undefined ? (overrides[String(m.SubModuleId)] ? 1 : 0) : m.IfOpen,
    OpenLv: openLvById.get(m.SubModuleId) ?? 0,
  }));
  // Include any custom added module IDs
  const known = new Set(DEFAULT_MODULES.map((m) => String(m.SubModuleId)));
  let order = result.length + 1;
  for (const [k, v] of Object.entries(overrides)) {
    if (known.has(k)) continue;
    const id = mp.safeInt(k, 0);
    if (id > 0) {
      result.push({ SubModuleId: id, OrderNum: order++, IfOpen: v ? 1 : 0, Name: `Module ${id}`, OpenLv: openLvById.get(id) ?? 0 });
    }
  }
  if (conn) {
    _adminReadCache.modules = { key: `${_globalFeatureCacheKey("admin_modules")}:${inviteNow ? 1 : 0}`, value: result };
  }
  return result;
}

export function getEffectiveModulesInfo(conn, serverId = null) {
  const sid = serverId == null ? _eventServerCtx : mp.safeInt(serverId, 0);
  const cacheable = !_eventQaCtx && Boolean(conn);
  const cKey = cacheable
    ? `${mp.getGlobalResetEpoch()}:${mp.getGlobalFeatureVersion("admin_events")}:${mp.getGlobalFeatureVersion("admin_modules")}:${Math.floor(nowTs() / 15)}:s${sid}`
    : "";
  if (cacheable && _adminReadCache.effectiveModules.key === cKey && Array.isArray(_adminReadCache.effectiveModules.value)) {
    return _adminReadCache.effectiveModules.value;
  }
  const active = getActiveTimedActivityOpenInfo(conn, null, sid);
  const activeKeys = active && typeof active === "object"
    ? Object.keys(active).filter((k) => Array.isArray(active[k]) && active[k].length > 0)
    : [];
  const hasTimed44xx = activeKeys.some((k) => {
    const n = mp.safeInt(k, 0);
    return n >= 4401 && n <= 4499 || n === 4700;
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
  if (_eventQaCtx) {
    for (const m of list) {
      const subId = mp.safeInt(m.SubModuleId, 0);
      if (subId !== 2717 && subId !== 5900 && !CN_SDK_DISABLED_MODULES.includes(subId)) {
        m.IfOpen = 1;
      }
    }
  }
  // Prevent blank "nil" screens on HomeScene when zero 44xx / 63xx / 64xx events are enabled in Admin,
  // and ensure 6300 (Festival) and 6400 (CommonHoliday) are never open simultaneously (both use sy_107.png "NGÀY LỄ").
  setModuleOpen(4400, hasTimed44xx);
  setModuleOpen(6300, hasFest63xx && !hasHoliday64xx);
  setModuleOpen(6400, hasHoliday64xx);
  setModuleOpen(9300, hasRecruit9300);
  setModuleOpen(12100, activeKeys.includes("12100")); // Vòng Quay Skin
  setModuleOpen(7703, feature2027On()); // quà người quay lại, nút chỉ hiện với người có quà
  // Home-screen theme schedule (Vietnam time, UTC+7): Noel runs until the New Year start, then the
  // New Year lobby (5900) until the end date, after which the plain day/night lobby returns.
  // Noel (9400) must be closed whenever New Year is open because HomeScene lets Noel override it.
  const homeNowMs = nowTs() * 1000;
  const HOME_NEWYEAR_START_MS = Date.parse("2026-12-27T00:00:00+07:00");
  const HOME_NEWYEAR_END_MS = Date.parse("2027-01-11T00:00:00+07:00");
  if (homeNowMs >= HOME_NEWYEAR_START_MS) {
    setModuleOpen(9400, false);
    setModuleOpen(5900, homeNowMs < HOME_NEWYEAR_END_MS);
  }

  if (!_eventQaCtx) {
    _liveModulesBySid.set(sid, list);
    if (conn) {
      const postKey = `${mp.getGlobalResetEpoch()}:${mp.getGlobalFeatureVersion("admin_events")}:${mp.getGlobalFeatureVersion("admin_modules")}:${Math.floor(nowTs() / 15)}:s${sid}`;
      _adminReadCache.effectiveModules = { key: postKey, value: list };
    }
  }
  return list;
}

export function getLiveSyncPayload(conn, reason = "sync", serverId = null) {
  const TimedActivityOpenInfo = getActiveTimedActivityOpenInfo(conn, null, serverId);
  const ModulesInfo = getEffectiveModulesInfo(conn, serverId);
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
  const prev = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_modules", () => ({}));
  let inviteOff = Boolean(prev.inviteOff);
  const overrides = {};
  for (const m of Array.isArray(modules) ? modules : []) {
    if (!m || typeof m !== "object") continue;
    const id = mp.safeInt(m.SubModuleId, 0);
    if (id === 2708) {
      if (inviteOn()) inviteOff = !m.IfOpen; // Ngoài đợt thì công tắc 2708 không có tác dụng
      continue;
    }
    if (id > 0) overrides[String(id)] = m.IfOpen ? 1 : 0;
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_modules", {
    overrides,
    inviteOff,
    v600PetMigrated: true,
    cnSdkModulesMigrated: true,
    cartoonEnabled: true,
  });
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
  const rawList = Array.isArray(list) ? list : [];
  const clean = rawList
    .filter((n) => n && typeof n === "object" && !Array.isArray(n))
    .slice(0, 30)
    .map((n, idx) => {
      const title = String(n.Title ?? n.title ?? "").trim().slice(0, 120) || "Thông Báo Hệ Thống";
      const tag = String(n.TagName ?? n.tag ?? "").trim().slice(0, 30) || "Thông Báo";
      const content = String(n.Content ?? n.content ?? "").trim().slice(0, 2000);
      const picStr = String(n.Pic || "");
      const pic = /^[A-Za-z0-9_]{1,40}\.png$/.test(picStr) ? picStr : "npcbs_12011004.png"; // hình nhân vật hoặc biểu tượng có sẵn
      const imageStr = String(n.Image || "");
      const image = /^tin_[a-z0-9_]{1,40}\.(?:jpg|png)$/.test(imageStr) ? imageStr : ""; // hình minh hoạ trong bài
      const rawEn = n.Enabled ?? n.enabled ?? 1;
      const enabled = (rawEn === false || rawEn === 0 || rawEn === "0") ? 0 : 1;
      const beginTime = Math.max(0, mp.safeInt(n.BeginTime, 0));
      const endTime = Math.max(0, mp.safeInt(n.EndTime, 0));
      if (beginTime > 0 && endTime > 0 && endTime <= beginTime) {
        throw new Error(`Thông báo "${title}": ngày kết thúc phải sau ngày bắt đầu.`);
      }
      const item = {
        Id: idx + 1,
        NoticeId: idx + 1,
        TagName: tag,
        Title: title,
        Content: content,
        Pic: pic,
        Image: image,
        Enabled: enabled,
        SubModuleId: mp.safeInt(n.SubModuleId, 0),
        Type: mp.safeInt(n.Type, 1),
        Sort: idx + 1,
        BeginTime: beginTime,
        EndTime: endTime,
        CreateTime: mp.safeInt(n.CreateTime, now),
        ServerId: mp.safeInt(n.ServerId, 0),
      };
      if (n.IsDefault === true) {
        item.IsDefault = true;
      }
      return item;
    });
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "server_notices", { list: clean, override: true });
  return clean;
}

// ---------------------------------------------------------------------------
// Global Reward Campaigns & Mail Delivery (Reward Center + Player Email)
// ---------------------------------------------------------------------------

export function getGlobalRewardCampaigns(conn) {
  if (!conn) return [];
  const cKey = _globalFeatureCacheKey("admin_global_rewards");
  if (_adminReadCache.globalRewards.key === cKey && Array.isArray(_adminReadCache.globalRewards.value)) {
    return [..._adminReadCache.globalRewards.value];
  }
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_global_rewards", () => ({ list: [] }));
  const list = Array.isArray(st.list) ? st.list : [];
  _adminReadCache.globalRewards = { key: cKey, value: list };
  return [...list];
}

export function saveGlobalRewardCampaigns(conn, list) {
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_global_rewards", { list: Array.isArray(list) ? list : [] });
  return list;
}

export function getGlobalEmailCampaigns(conn) {
  if (!conn) return [];
  const cKey = _globalFeatureCacheKey("admin_global_emails");
  if (_adminReadCache.globalEmails.key === cKey && Array.isArray(_adminReadCache.globalEmails.value)) {
    return [..._adminReadCache.globalEmails.value];
  }
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_global_emails", () => ({ list: [] }));
  const list = Array.isArray(st.list) ? st.list : [];
  _adminReadCache.globalEmails = { key: cKey, value: list };
  return [...list];
}

export function saveGlobalEmailCampaigns(conn, list) {
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_global_emails", { list: Array.isArray(list) ? list : [] });
  return list;
}

export const CURRENCY_CATALOG = [
  { id: 0, rts: 1111, name: "Kim Cương", kind: "currency", badge: "Tiền tệ", quality: 24, iconUrl: "/public/res/ui/db_1111.png", desc: "Mua shop, quay tướng, reset lượt & tham gia sự kiện" },
  { id: 0, rts: 1112, name: "Vàng", kind: "currency", badge: "Tiền tệ", quality: 23, iconUrl: "/public/res/ui/db_1112.png", desc: "Cường hóa trang bị, nâng cấp tướng & kỹ năng" },
  { id: 0, rts: 1102, name: "Thể Lực (VIT)", kind: "currency", badge: "Tiền tệ", quality: 22, iconUrl: "/public/res/ui/db_1102.png", desc: "Vượt ải Chiến Dịch & quét mảnh trang bị" },
  { id: 0, rts: 1103, name: "Hoạt Lực (STA)", kind: "currency", badge: "Tiền tệ", quality: 21, iconUrl: "/public/res/ui/db_1103.png", desc: "Đấu trường, Đoạt Bảo & hoạt động hằng ngày" },
  { id: 0, rts: 1101, name: "EXP Nhân Vật", kind: "currency", badge: "Tiền tệ", quality: 21, iconUrl: "/public/res/ui/db_1101.png", desc: "Tăng cấp nhân vật chính & mở khóa nhanh các tính năng" },
  { id: 0, rts: 1115, name: "Danh Vọng (PVP)", kind: "currency", badge: "Tiền tệ", quality: 20, iconUrl: "/public/res/ui/db_1115.png", desc: "Đổi tướng, bảo vật & tài nguyên Shop Đấu Trường" },
  { id: 0, rts: 1116, name: "Mảnh Hồn", kind: "currency", badge: "Tiền tệ", quality: 19, iconUrl: "/public/res/ui/db_1116.png", desc: "Đổi mảnh tướng hiếm tại Thần Bí Thương Điếm" },
  { id: 0, rts: 1117, name: "Đá Hồn (EXP Tướng)", kind: "currency", badge: "Tiền tệ", quality: 18, iconUrl: "/public/res/ui/db_1117.png", desc: "Tăng cấp tướng & đột phá lực chiến nhanh" },
  { id: 0, rts: 2404, name: "Xu Sủng Vật (PetCoin)", kind: "currency", badge: "Tiền tệ v600", quality: 17, iconUrl: "/public/res/ui/db_2404.png", desc: "Mua mảnh Pet & Nội Đan (16050096) ở Shop Sủng Vật" },
  { id: 0, rts: 2403, name: "EXP Sủng Vật (PetEXP)", kind: "currency", badge: "Tiền tệ v600", quality: 16, iconUrl: "/public/res/ui/db_2403.png", desc: "Nâng cấp Sủng Vật 2.0 & mở nhánh Thiên Phú" },
  { id: 0, rts: 1127, name: "Vinh Dự Thần Vực", kind: "currency", badge: "Tiền tệ v600", quality: 15, iconUrl: "/public/res/ui/db_1127.png", desc: "Đổi Yêu Đan & vật phẩm quý tại Shop Thần Vực" },
  { id: 0, rts: 1128, name: "Linh Tinh Chuyển Sinh", kind: "currency", badge: "Tiền tệ v600", quality: 14, iconUrl: "/public/res/ui/db_1128.png", desc: "Đổi nguyên liệu Chuyển Sinh ở Shop Chuyển Sinh" },
];

const CURRENCY_NAME_MAP = new Map([
  ...CURRENCY_CATALOG.map((c) => [c.rts, c.name]),
  [1123, "Xu Sủng Vật (PetCoin)"],
  [1124, "EXP Sủng Vật (PetEXP)"],
]);

const CURRENCY_ICON_MAP = new Map([
  ...CURRENCY_CATALOG.map((c) => [c.rts, c.iconUrl]),
  [1123, "/public/res/ui/db_2404.png"],
  [1124, "/public/res/ui/db_2403.png"],
]);

// Deterministic icon overrides verified 100% against public/res/res_index.json (works on Cloudflare Workers without fs)
const GOODS_C_PREFIX_PICS = new Set(["50030", "50031", "50032"]);
const GOODS_ICON_FALLBACK_BY_ID = new Map([
  [15070608, "/public/res/ui/mpet_10601.png"],
  [16080002, "/public/res/ui/tx_11.png"],
  [16080003, "/public/res/ui/tx_12.png"],
]);
const GOODS_MISSING_NUMERIC_PICS = new Set([
  "50005", "50019", "50091", "50108", "50109", "50110", "50111",
  "61142", "61143", "61144", "61145", "61146", "61147", "61148", "61149",
  "61150", "61151", "61152", "61153", "61154", "61155", "61156", "61157", "61158",
]);

function normalizePicFile(rawPic) {
  const s = String(rawPic || "").trim().replace(/^.*\//, "");
  if (!s || s === "0") return "";
  return /\.(png|jpg|jpeg|webp)$/i.test(s) ? s : `${s}.png`;
}

function resolveCatalogIconUrl(kindKey, row, id) {
  if (kindKey === "currency") {
    return CURRENCY_ICON_MAP.get(mp.safeInt(id, 0)) || "/public/res/ui/db_1111.png";
  }
  if (GOODS_ICON_FALLBACK_BY_ID.has(id)) {
    return GOODS_ICON_FALLBACK_BY_ID.get(id);
  }
  if (kindKey === "hero") {
    const f = normalizePicFile(row.smallPic || row.pic || row.headPic);
    return f ? `/public/res/ui/${f}` : "/public/res/ui/xy_s_0059.png";
  }
  if (kindKey === "fashion" || kindKey === "demon_fashion") {
    const f = normalizePicFile(row.headerPic || row.pic || row.icon);
    return f ? `/public/res/ui/${f}` : "/public/res/ui/tx_11.png";
  }
  if (kindKey === "pet") {
    const f = normalizePicFile(row.minPic || row.pic || row.icon);
    return f ? `/public/res/ui/${f}` : "/public/res/ui/mpet_10101.png";
  }
  if (kindKey === "zhenjue") {
    const f = normalizePicFile(row.icon || row.pic);
    return f ? `/public/res/ui/${f}` : "/public/res/ui/zjs_11101.png";
  }
  const GOODS_STYLE_KINDS = new Set([
    "goods",
    "gift_box",
    "goods_prop",
    "goods_gem",
    "goods_pet_skill",
    "goods_barrier",
    "hero_debris",
    "pet_debris",
    "demon_debris",
    "zhenjue_debris",
  ]);
  if (GOODS_STYLE_KINDS.has(kindKey)) {
    const raw = String(row.pic || row.smallPic || row.icon || "").trim().replace(/^.*\//, "").replace(/\.png$/i, "");
    if (!raw || raw === "0") {
      return kindKey === "pet_debris" ? "/public/res/ui/mpet_10601.png" : "/public/res/ui/dj_50001.png";
    }
    if (GOODS_C_PREFIX_PICS.has(raw)) return `/public/res/ui/c_${raw}.png`;
    if (GOODS_MISSING_NUMERIC_PICS.has(raw)) {
      return raw.startsWith("6") ? "/public/res/ui/dj_60001.png" : "/public/res/ui/dj_50001.png";
    }
    if (/^\d+$/.test(raw)) return `/public/res/ui/dj_${raw}.png`;
    return `/public/res/ui/${raw}.png`;
  }
  const f = normalizePicFile(row.pic || row.smallPic || row.headerPic || row.icon);
  return f ? `/public/res/ui/${f}` : "/public/res/ui/dj_50001.png";
}

const DEFAULT_KIND_DESCS = {
  hero: "Chiến binh xuất trận trong đội hình chính",
  hero_debris: "Ghép đủ số mảnh để triệu hồi hoặc đột phá Tướng",
  treasure_debris: "Mảnh ghép Bảo Vật dùng hợp thành Sách / Thú Cưỡi tại Đoạt Bảo",
  zhenjue_debris: "Mảnh ghép Yêu Hồn dùng hợp thành Yêu Hồn hoàn chỉnh",
  pet: "Sủng Vật 2.0 hỗ trợ chiến đấu & kích hoạt Thiên Phú",
  pet_debris: "Mảnh ghép Sủng Vật dùng triệu hồi & tăng sao Pet",
  zhenjue: "Yêu Hồn khảm đội hình tăng kỹ năng & thuộc tính",
  fashion: "Thời Trang nhân vật chính tăng thuộc tính toàn đội",
  demon_fashion: "Trang phục Yêu Hóa v600 mở khóa kỹ năng & ngoại hình đặc biệt",
  demon_debris: "Mảnh Yêu Hóa dùng kích hoạt & nâng bậc Yêu Hóa",
  godindia_big: "Đại Thần Ấn khảm nạm tăng lực chiến & thuộc tính đội hình",
  godindia_small: "Tiểu Thần Ấn khảm nạm bổ trợ chỉ số chiến đấu",
  chip: "Yêu Đan Thần Vực lắp phi hành khí tăng chỉ số & hiệu ứng",
  reborn_goods: "Nguyên liệu quý dùng cho tính năng Chuyển Sinh",
  gift_box: "Rương quà / Gói tự chọn mở trong Túi đồ để nhận phần thưởng",
  goods_prop: "Đạo cụ, đá cường hóa, bùa triệu hồi & nguyên liệu nâng cấp",
  goods_gem: "Ngọc quý dùng nâng cấp & kích hoạt thuộc tính",
  goods_pet_skill: "Sách kỹ năng / Thú Quyết học cho Sủng Vật 2.0",
  goods_barrier: "Kết Giới / Chiến Văn tăng chỉ số chiến đấu",
  goods: "Vật phẩm tiêu hao / tài nguyên nâng cấp trong túi đồ",
  equip: "Trang bị chiến đấu tăng Công, Thủ, HP cho Tướng",
  equip_weapon: "Trang bị Vũ Khí tăng Công kích cho Tướng",
  equip_helmet: "Trang bị Mũ / Nón tăng Phòng thủ & Sinh lực cho Tướng",
  equip_armor: "Trang bị Áo Giáp tăng Phòng thủ cho Tướng",
  equip_accessory: "Trang bị Dây Chuyền / Bùa tăng Sinh lực & thuộc tính cho Tướng",
  treasure: "Bảo Vật tăng chỉ số thuộc tính & kích duyên Tướng",
  treasure_book: "Bảo Vật Sách (Yêu Tiên) tăng chỉ số & kích duyên Tướng",
  treasure_mount: "Bảo Vật Thú Cưỡi (Ngự Giá) tăng chỉ số & kích duyên Tướng",
};

function resolveCatalogDesc(kindKey, row) {
  const candidates = [row.intro, row.description, row.des, row.atkIntroTemplate, row.warfareDes];
  for (const c of candidates) {
    if (c === undefined || c === null) continue;
    const cleaned = String(c)
      .replace(/%s/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned && cleaned !== "0" && cleaned.toLowerCase() !== "null") {
      return cleaned.slice(0, 160);
    }
  }
  return DEFAULT_KIND_DESCS[kindKey] || "";
}

const _LUA_CATALOG_CACHE = new Map();
function loadCatalogRows(luaFile, jsonFallback = null) {
  const key = luaFile || jsonFallback;
  if (_LUA_CATALOG_CACHE.has(key)) return _LUA_CATALOG_CACHE.get(key);
  let rows = [];
  if (luaFile) {
    try {
      const raw = loadCfg(luaFile);
      if (typeof raw === "string") {
        const parsed = parseLuaItemsTable(raw);
        rows = Object.values(parsed || {});
      }
    } catch (_) {}
  }
  if (rows.length === 0 && jsonFallback) {
    try {
      const items = loadItems(jsonFallback) || {};
      rows = Array.isArray(items) ? items : Object.values(items);
    } catch (_) {}
  }
  _LUA_CATALOG_CACHE.set(key, rows);
  return rows;
}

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
  const sources = [
    ["HeroModel.lua", "HeroModel.json"],
    ["GoodsModel.lua", "GoodsModel.json"],
    ["RebornGoodsModel.lua", null],
    ["EquipModel.lua", "EquipModel.json"],
    ["TreasureModel.lua", "TreasureModel.json"],
    [null, "TreasureDebrisModel.json"],
    ["PetModel.lua", null],
    ["ZhenjueModel.lua", null],
    ["FashionModel.lua", null],
    ["DemonFashionModel.lua", null],
    ["GodindiaBigModel.lua", null],
    ["GodindiaSmallModel.lua", null],
    ["GoddomainChipModel.lua", null],
    ["WarfarespiritModel.lua", null],
    ["GemModel.lua", null],
  ];
  for (const [luaFile, jsonFile] of sources) {
    const list = loadCatalogRows(luaFile, jsonFile);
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
  if ((r < 1200 || r === 2403 || r === 2404) && CURRENCY_NAME_MAP.has(r)) return CURRENCY_NAME_MAP.get(r);
  if (m > 0) {
    const found = getModelNameIndex().get(m);
    if (found) return found;
  }
  return CURRENCY_NAME_MAP.get(r) || (m > 0 ? `Vật phẩm #${m}` : `Tài nguyên #${r}`);
}

export function normalizeResourceList(items) {
  const MAX_SAFE_NUM = 9000000000000000; // 9e15 (supports 10^15 items/chests safely)
  const out = [];
  for (const r of Array.isArray(items) ? items : []) {
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    const rts = mp.safeInt(r.ResourceTypeSub ?? r.type, 0);
    const mid = mp.safeInt(r.ModelId ?? r.modelId, 0);
    const targetLv =
      rts === 1101 ? Math.min(1000000000, Math.max(0, mp.safeInt(r.TargetLevel ?? r.targetLevel, 0))) : 0;
    const cnt = Math.min(
      MAX_SAFE_NUM,
      Math.max(1, mp.safeInt(r.Count ?? r.Num ?? r.count, targetLv > 0 ? targetLv : 1))
    );
    if (rts > 0 && cnt > 0) {
      const name = String(r.Name || r.name || r.label || "").trim() || resolveResourceName(rts, mid);
      const entry = { ResourceTypeSub: rts, ModelId: mid, Count: cnt, Num: cnt, Name: name };
      if (targetLv > 0) entry.TargetLevel = targetLv;
      out.push(entry);
    }
  }
  return out;
}

import { pendingServerResetGift } from "./server_reset.js";

export function mergeGlobalRewardsForPlayer(conn, playerId, currentRows) {
  const campaigns = getGlobalRewardCampaigns(conn);
  const pending = pendingServerResetGift(conn, playerId);
  if (campaigns.length === 0 && !pending) return { rows: currentRows, changed: false };
  const serverId = mp.getPlayerServerId(conn, playerId);
  const deliveredSt = mp.loadSharedState(conn, String(playerId), "admin_delivered_rewards", () => ({ ids: [] }));
  const delivered = new Set(Array.isArray(deliveredSt.ids) ? deliveredSt.ids : []);
  const deliveredCount = delivered.size;
  const existingIds = new Set((Array.isArray(currentRows) ? currentRows : []).map((r) => String(r.Id)));
  const rows = Array.isArray(currentRows) ? [...currentRows] : [];
  let changed = false;

  if (pending) {
    const { gift, scope, feature } = pending;
    const claim = conn.execute(
      "INSERT OR IGNORE INTO player_feature_state (player_id, feature, data_json) VALUES (?, ?, ?)",
      [scope, feature, JSON.stringify({ id: gift.id, at: nowTs() })]
    );
    if (claim.rowcount === 1 && !existingIds.has(String(gift.id))) {
      rows.unshift({
        Id: gift.id,
        Title: gift.title,
        Content: gift.content,
        SendTime: gift.at,
        ResourceList: gift.resources,
      });
      existingIds.add(String(gift.id));
      changed = true;
    }
  }

  for (const camp of [...campaigns].reverse()) {
    if (!camp || !camp.Id) continue;
    if (camp.ServerId && mp.safeInt(camp.ServerId, 0) !== serverId) continue;
    if (delivered.has(camp.Id)) continue;
    // Atomic PRIMARY KEY claim per (player, campaign) prevents double delivery across concurrent requests
    const claimKey = `admin_global_reward_claim:${camp.Id}`;
    const priorClaim = conn.execute(
      "SELECT 1 FROM player_feature_state WHERE player_id = ? AND feature = ? LIMIT 1",
      [String(playerId), claimKey]
    ).fetchone();
    if (priorClaim) {
      delivered.add(camp.Id);
      continue;
    }
    let resourceList = camp.ResourceList || [];
    if (!existingIds.has(camp.Id) && String(camp.Mode || "").toLowerCase() === "topup") {
      try {
        resourceList = computeTopupResourceListForPlayer(conn, String(playerId), resourceList).effectiveList;
      } catch {
        // Leave this campaign pending and continue delivering the others.
        continue;
      }
    }
    const claimCur = conn.execute(
      "INSERT OR IGNORE INTO player_feature_state (player_id, feature, data_json) VALUES (?, ?, ?)",
      [String(playerId), claimKey, JSON.stringify({ id: camp.Id, at: nowTs() })]
    );
    const inserted = claimCur && typeof claimCur.rowcount === "number" ? claimCur.rowcount : (claimCur && typeof claimCur.changes === "number" ? claimCur.changes : 1);
    if (inserted === 0) {
      delivered.add(camp.Id);
      continue;
    }
    delivered.add(camp.Id);
    if (!existingIds.has(camp.Id)) {
      if (resourceList.length > 0) {
        rows.unshift({
          Id: camp.Id,
          Title: camp.Title || "Quà Hệ Thống",
          Content: camp.Content || "",
          SendTime: camp.SendTime || nowTs(),
          ResourceList: resourceList,
        });
        existingIds.add(camp.Id);
      }
    }
    changed = true;
  }

  if (delivered.size !== deliveredCount) {
    mp.saveSharedState(conn, String(playerId), "admin_delivered_rewards", { ids: Array.from(delivered) });
  }
  return { rows, changed };
}

export function hasPendingGlobalRewards(conn, playerId) {
  if (pendingServerResetGift(conn, playerId)) return true;
  const campaigns = getGlobalRewardCampaigns(conn);
  if (campaigns.length === 0) return false;
  const serverId = mp.getPlayerServerId(conn, playerId);
  const deliveredSt = mp.loadSharedState(conn, String(playerId), "admin_delivered_rewards", () => ({ ids: [] }));
  const delivered = new Set(Array.isArray(deliveredSt.ids) ? deliveredSt.ids : []);
  return campaigns.some((c) => {
    if (!c || !c.Id) return false;
    if (c.ServerId && mp.safeInt(c.ServerId, 0) !== serverId) return false;
    if (delivered.has(c.Id)) return false;
    if (String(c.Mode || "").toLowerCase() === "topup") {
      try {
        return computeTopupResourceListForPlayer(conn, String(playerId), c.ResourceList || []).effectiveList.length > 0;
      } catch {
        return true;
      }
    }
    return true;
  });
}

export function mergeGlobalEmailsForPlayer(conn, playerId, currentRows) {
  const campaigns = getGlobalEmailCampaigns(conn);
  if (campaigns.length === 0) return { rows: currentRows, changed: false };
  const serverId = mp.getPlayerServerId(conn, playerId);
  const deliveredSt = mp.loadSharedState(conn, String(playerId), "admin_delivered_emails", () => ({ ids: [] }));
  const delivered = new Set(Array.isArray(deliveredSt.ids) ? deliveredSt.ids : []);
  const existingIds = new Set((Array.isArray(currentRows) ? currentRows : []).map((r) => String(r.Id)));
  const rows = Array.isArray(currentRows) ? [...currentRows] : [];
  let changed = false;

  const newlyInsertedIds = [];
  for (const camp of [...campaigns].reverse()) {
    if (!camp || !camp.Id) continue;
    if (camp.ServerId && mp.safeInt(camp.ServerId, 0) !== serverId) continue;
    if (delivered.has(camp.Id)) continue;
    if (!existingIds.has(camp.Id)) {
      rows.unshift({
        Id: camp.Id,
        Type: mp.safeInt(camp.Type, 1),
        Title: camp.Title || "Thư Hệ Thống",
        Content: camp.Content || "",
        SendTime: camp.SendTime || nowTs(),
        IsRead: false,
      });
      existingIds.add(camp.Id);
      newlyInsertedIds.push(String(camp.Id));
    } else {
      delivered.add(camp.Id);
      changed = true;
    }
  }

  const finalRows = rows.slice(0, 80);
  const keptIds = new Set(finalRows.map((r) => String(r.Id)));
  for (const id of newlyInsertedIds) {
    if (keptIds.has(id)) {
      delivered.add(id);
      changed = true;
    }
  }

  if (changed) {
    mp.saveSharedState(conn, String(playerId), "admin_delivered_emails", { ids: Array.from(delivered) });
  }
  return { rows: finalRows, changed };
}

export function hasPendingGlobalEmails(conn, playerId) {
  const campaigns = getGlobalEmailCampaigns(conn);
  if (campaigns.length === 0) return false;
  const serverId = mp.getPlayerServerId(conn, playerId);
  const deliveredSt = mp.loadSharedState(conn, String(playerId), "admin_delivered_emails", () => ({ ids: [] }));
  const delivered = new Set(Array.isArray(deliveredSt.ids) ? deliveredSt.ids : []);
  return campaigns.some(
    (c) => c && c.Id && (!c.ServerId || mp.safeInt(c.ServerId, 0) === serverId) && !delivered.has(c.Id)
  );
}

const PREVIEW_MAX_SAFE_NUM = 9000000000000000;
const PREVIEW_INF_BASE_LV = 120;
const PREVIEW_INF_BASE_EXP = 750104864;
const PREVIEW_INF_PREV_STEP = 26489904;
const PREVIEW_INF_STEP_DELTA = 471456;

const PREVIEW_ATTR_META = new Map([
  [1111, { key: "diamond", col: "diamond", name: "Kim Cương" }],
  [1112, { key: "gold", col: "gold", name: "Vàng" }],
  [1102, { key: "vit", col: "vit", name: "Thể Lực (VIT)" }],
  [1103, { key: "sta", col: "sta", name: "Hoạt Lực (STA)" }],
  [1114, { key: "credit", col: "credit", name: "Điểm Nạp" }],
  [1115, { key: "pvp_coin", col: "pvp_coin", name: "Danh Vọng (PVP)" }],
  [1116, { key: "hero_coin", col: "hero_coin", name: "Mảnh Hồn" }],
  [1117, { key: "hero_exp", col: "hero_exp", name: "Đá Hồn (EXP Tướng)" }],
]);

const PREVIEW_WALLET_META = new Map([
  [1123, { key: "PetCoin", name: "Xu Sủng Vật (PetCoin)" }],
  [2404, { key: "PetCoin", name: "Xu Sủng Vật (PetCoin)" }],
  [1124, { key: "PetEXP", name: "EXP Sủng Vật (PetEXP)" }],
  [2403, { key: "PetEXP", name: "EXP Sủng Vật (PetEXP)" }],
  [1127, { key: "GodDomainGlory", name: "Vinh Dự Thần Vực" }],
  [2602, { key: "GodDomainGlory", name: "Vinh Dự Thần Vực" }],
  [1128, { key: "RebornCoin", name: "Linh Tinh Chuyển Sinh" }],
  [2702, { key: "RebornCoin", name: "Linh Tinh Chuyển Sinh" }],
]);

function previewInfExpTotalForLevel(lv) {
  const n = Math.trunc(Number(lv) || 1);
  if (n <= PREVIEW_INF_BASE_LV) return null;
  const k = n - PREVIEW_INF_BASE_LV;
  return PREVIEW_INF_BASE_EXP + PREVIEW_INF_PREV_STEP * k + (PREVIEW_INF_STEP_DELTA / 2) * k * (k + 1);
}

function previewCalcInfiniteLevel(totalExp) {
  const exp = Math.min(PREVIEW_MAX_SAFE_NUM, Math.trunc(Number(totalExp) || 0));
  if (exp < PREVIEW_INF_BASE_EXP) return PREVIEW_INF_BASE_LV;
  const a = PREVIEW_INF_STEP_DELTA / 2;
  const b = PREVIEW_INF_PREV_STEP + a;
  const diff = exp - PREVIEW_INF_BASE_EXP;
  const est = Math.max(0, Math.floor((-b + Math.sqrt(b * b + 4 * a * diff)) / (2 * a)));
  let lo = Math.max(0, est - 4);
  let hi = est + 4;
  while (previewInfExpTotalForLevel(PREVIEW_INF_BASE_LV + hi) <= exp) {
    lo = hi;
    hi = hi * 2 + 1;
    if (hi > 1000000000) break;
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (previewInfExpTotalForLevel(PREVIEW_INF_BASE_LV + mid) <= exp) lo = mid;
    else hi = mid - 1;
  }
  return PREVIEW_INF_BASE_LV + lo;
}

function previewExpTotalForLv(conn, lv) {
  const n = Math.max(1, Math.trunc(Number(lv) || 1));
  if (n <= 1) return 0;
  if (n > PREVIEW_INF_BASE_LV) return previewInfExpTotalForLevel(n);
  const row = conn
    .execute("SELECT exp_total FROM player_lv_relation WHERE lv = ?", [n])
    .fetchone();
  return row ? Math.max(0, Math.trunc(Number(row.exp_total ?? row[0] ?? 0))) : 0;
}

function getPlayerOwnedAmountForResource(conn, p, rts, mid, cache) {
  const pid = String(p.player_id || "");
  if (rts === 1101) {
    return { amount: Math.max(0, Math.trunc(Number(p.exp || 0))), unit: "EXP" };
  }
  const attrMeta = PREVIEW_ATTR_META.get(rts);
  if (attrMeta) {
    return { amount: Math.max(0, Math.trunc(Number(p[attrMeta.col] || 0))), unit: "" };
  }
  const walletMeta = PREVIEW_WALLET_META.get(rts);
  if (walletMeta) {
    if (!cache.wallet) {
      cache.wallet = mp.loadSharedState(conn, pid, "v600_wallet", () => ({})) || {};
    }
    return { amount: Math.max(0, Math.trunc(Number(cache.wallet[walletMeta.key] || 0))), unit: "" };
  }
  if (mid <= 0) return { amount: 0, unit: "cái" };

  const loadFeatureList = (feature, field) => {
    if (!cache.features) cache.features = {};
    if (!(feature in cache.features)) {
      const row = conn
        .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ?", [pid, feature])
        .fetchone();
      try {
        cache.features[feature] = row ? JSON.parse(String(row.data_json ?? row[0] ?? "{}")) : {};
      } catch {
        cache.features[feature] = {};
      }
    }
    const arr = cache.features[feature]?.[field];
    return Array.isArray(arr) ? arr : [];
  };

  try {
    if (rts === 1201) {
      const r = conn
        .execute("SELECT COUNT(*) AS cnt FROM player_heroes WHERE player_id = ? AND hero_model_id = ?", [pid, mid])
        .fetchone();
      return { amount: r ? Math.trunc(Number(r.cnt ?? r[0] ?? 0)) : 0, unit: "tướng" };
    }
    if (rts >= 1300 && rts < 1400) {
      const r = conn
        .execute("SELECT COUNT(*) AS cnt FROM player_equips WHERE player_id = ? AND equip_model_id = ?", [pid, mid])
        .fetchone();
      return { amount: r ? Math.trunc(Number(r.cnt ?? r[0] ?? 0)) : 0, unit: "món" };
    }
    if (rts >= 1400 && rts < 1500) {
      const r = conn
        .execute("SELECT COUNT(*) AS cnt FROM player_treasures WHERE player_id = ? AND treasure_model_id = ?", [pid, mid])
        .fetchone();
      return { amount: r ? Math.trunc(Number(r.cnt ?? r[0] ?? 0)) : 0, unit: "món" };
    }
    if (rts === 1801) {
      const arr = loadFeatureList("zhenjue", "Items");
      const cnt = arr.filter((x) => mp.safeInt(x?.ModelId ?? x?.ZhenjueModelId, 0) === mid).length;
      return { amount: cnt, unit: "yêu hồn" };
    }
    if (rts === 2401) {
      const arr = loadFeatureList("pet", "Pets");
      const cnt = arr.filter((x) => mp.safeInt(x?.ModelId ?? x?.PetModelId, 0) === mid).length;
      return { amount: cnt, unit: "sủng vật" };
    }
    if (rts === 2502) {
      const arr = loadFeatureList("warfarespirit", "Items");
      const cnt = arr.filter((x) => mp.safeInt(x?.ModelId, 0) === mid).length;
      return { amount: cnt, unit: "linh châu" };
    }
    if (rts === 2501 || rts === 2601) {
      const arr = loadFeatureList("gems", "GemInfo");
      const cnt = arr.filter((x) => mp.safeInt(x?.ModelId ?? x?.GemModelId, 0) === mid).length;
      return { amount: cnt, unit: "ngọc" };
    }
    const r = conn
      .execute("SELECT COALESCE(SUM(num), 0) AS total FROM player_goods WHERE player_id = ? AND goods_model_id = ?", [pid, mid])
      .fetchone();
    return { amount: r ? Math.trunc(Number(r.total ?? r[0] ?? 0)) : 0, unit: "cái" };
  } catch (cause) {
    throw new Error(`Không thể đọc số lượng tài nguyên ${rts}:${mid}.`, { cause });
  }
}

export function computeTopupResourceListForPlayer(conn, playerRowOrId, resources) {
  let p = playerRowOrId;
  if (!p || typeof p !== "object") {
    p = conn
      .execute(
        `SELECT player_id, player_name, server_id, lv, exp, vip, fap, diamond, gold,
                credit, hero_exp, hero_coin, pvp_coin, vit, sta
         FROM players WHERE player_id = ?`,
        [String(playerRowOrId || "")]
      )
      .fetchone();
  }
  if (!p) return { effectiveList: [], skippedItems: [], details: [] };

  const normalized = normalizeResourceList(resources);
  // Deduplicate by (rts, mid) using max target (idempotent minimum-level semantics)
  const merged = new Map();
  for (const r of normalized) {
    const key = `${r.ResourceTypeSub}:${r.ModelId}`;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, { ...r });
    } else {
      prev.Count = Math.max(prev.Count, r.Count);
      prev.Num = prev.Count;
      if (r.TargetLevel || prev.TargetLevel) {
        prev.TargetLevel = Math.max(prev.TargetLevel || 0, r.TargetLevel || 0);
      }
    }
  }

  const cache = {};
  const oldLv = Math.max(1, mp.safeInt(p.lv, 1));
  const oldExp = Math.max(0, Math.trunc(Number(p.exp || 0)));
  const effectiveList = [];
  const skippedItems = [];
  const details = [];

  for (const [, r] of merged) {
    const rts = mp.safeInt(r.ResourceTypeSub, 0);
    const mid = mp.safeInt(r.ModelId, 0);
    const name = r.Name || resolveResourceName(rts, mid);

    if (rts === 1101 && (r.TargetLevel || 0) > 0) {
      const targetLv = Math.max(1, mp.safeInt(r.TargetLevel, 1));
      if (oldLv >= targetLv) {
        const d = { rts, modelId: mid, name, before: oldLv, target: targetLv, targetLevel: targetLv, delta: 0, skipped: true, reason: "reached", unit: "cấp" };
        skippedItems.push(d);
        details.push(d);
        continue;
      }
      const rawTargetExp = Math.max(0, previewExpTotalForLv(conn, targetLv));
      const targetExp = Math.min(PREVIEW_MAX_SAFE_NUM, rawTargetExp);
      const delta = Math.max(0, targetExp - oldExp);
      if (delta <= 0) {
        const isExpCap = oldExp >= PREVIEW_MAX_SAFE_NUM || rawTargetExp > PREVIEW_MAX_SAFE_NUM;
        const d = {
          rts,
          modelId: mid,
          name,
          before: oldLv,
          target: targetLv,
          targetLevel: targetLv,
          delta: 0,
          skipped: true,
          reason: isExpCap ? "exp_cap" : "exp_already",
          capLv: isExpCap ? previewCalcInfiniteLevel(PREVIEW_MAX_SAFE_NUM) : 0,
          unit: "cấp",
        };
        skippedItems.push(d);
        details.push(d);
        continue;
      }
      effectiveList.push({ ResourceTypeSub: 1101, ModelId: 0, Count: delta, Num: delta, Name: name });
      details.push({ rts, modelId: mid, name, before: oldLv, target: targetLv, targetLevel: targetLv, delta, skipped: false, unit: "EXP" });
      continue;
    }

    const targetQty = Math.min(PREVIEW_MAX_SAFE_NUM, Math.max(0, Math.trunc(Number(r.Count ?? r.Num ?? 0))));
    const owned = getPlayerOwnedAmountForResource(conn, p, rts, mid, cache);
    const before = owned.amount;
    const delta = Math.max(0, targetQty - before);
    if (delta <= 0) {
      const d = { rts, modelId: mid, name, before, target: targetQty, targetLevel: 0, delta: 0, skipped: true, unit: owned.unit };
      skippedItems.push(d);
      details.push(d);
      continue;
    }
    effectiveList.push({ ResourceTypeSub: rts, ModelId: mid, Count: delta, Num: delta, Name: name });
    details.push({ rts, modelId: mid, name, before, target: targetQty, targetLevel: 0, delta, skipped: false, unit: owned.unit });
  }

  return { effectiveList, skippedItems, details };
}

export function previewRewardImpact(conn, payload) {
  const target = String(payload?.target || "").trim();
  const mode = String(payload?.mode || "add").trim().toLowerCase() === "topup" ? "topup" : "add";
  const rawResources = normalizeResourceList(payload?.resources);

  const serverMatch = /^S(\d+)$/i.exec(target);
  if (!target || target === "ALL" || serverMatch) {
    if (mode !== "topup" || rawResources.length === 0) {
      return { singlePlayer: false, mode, reason: "Chỉ ước tính chi tiết khi chọn 1 người chơi cụ thể." };
    }
    const serverId = serverMatch ? mp.safeInt(serverMatch[1], 0) : 0;
    const rows = conn
      .execute(
        serverId > 0
          ? `SELECT player_id, player_name, server_id, lv, exp, vip, fap, diamond, gold,
                    credit, hero_exp, hero_coin, pvp_coin, vit, sta
             FROM players WHERE server_id = ?`
          : `SELECT player_id, player_name, server_id, lv, exp, vip, fap, diamond, gold,
                    credit, hero_exp, hero_coin, pvp_coin, vit, sta
             FROM players`,
        serverId > 0 ? [serverId] : []
      )
      .fetchall();
    let totalPlayers = 0;
    let eligibleCount = 0;
    let skippedCount = 0;
    const samples = [];
    for (const row of rows) {
      const pid = String(row.player_id || "");
      if (!pid || mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid) || mp.isQaPlayerId(pid)) continue;
      totalPlayers++;
      const topup = computeTopupResourceListForPlayer(conn, row, rawResources);
      if (topup.effectiveList.length > 0) {
        eligibleCount++;
        if (samples.length < 5) {
          samples.push({
            player_name: String(row.player_name || pid),
            server_id: mp.safeInt(row.server_id, 1),
            lv: mp.safeInt(row.lv, 1),
            grantCount: topup.effectiveList.length,
            skipped: false,
          });
        }
      } else {
        skippedCount++;
      }
    }
    return {
      singlePlayer: false,
      mode: "topup",
      clusterSummary: {
        target: serverId > 0 ? `S${serverId}` : "ALL",
        totalPlayers,
        eligibleCount,
        skippedCount,
        samples,
      },
    };
  }
  const p = conn
    .execute(
      `SELECT player_id, player_name, server_id, lv, exp, vip, fap, diamond, gold,
              credit, hero_exp, hero_coin, pvp_coin, vit, sta
       FROM players WHERE player_id = ?`,
      [target]
    )
    .fetchone();
  if (!p) {
    throw new Error(`Không tìm thấy người chơi: ${target}`);
  }

  let resources = rawResources;
  let skippedItems = [];
  if (mode === "topup") {
    const topup = computeTopupResourceListForPlayer(conn, p, rawResources);
    resources = topup.effectiveList;
    skippedItems = topup.skippedItems;
  }
  const oldLv = Math.max(1, mp.safeInt(p.lv, 1));
  const oldExp = Math.max(0, Math.trunc(Number(p.exp || 0)));
  const sysCfg = getSystemConfig(conn);

  let addedExp = 0;
  const attrAdded = new Map();   // key -> { rts, col, name, added }
  const walletAdded = new Map(); // key -> { rts, key, name, added }
  const itemAdded = new Map();   // `${rts}:${mid}` -> { rts, modelId, name, added }

  for (const r of resources) {
    const rts = mp.safeInt(r.ResourceTypeSub, 0);
    const mid = mp.safeInt(r.ModelId, 0);
    const cnt = Math.min(PREVIEW_MAX_SAFE_NUM, Math.max(0, Math.trunc(Number(r.Count ?? r.Num ?? 0))));
    if (cnt <= 0) continue;

    if (rts === 1101) {
      addedExp = Math.min(PREVIEW_MAX_SAFE_NUM, addedExp + cnt);
      continue;
    }
    const attrMeta = PREVIEW_ATTR_META.get(rts);
    if (attrMeta) {
      const prev = attrAdded.get(attrMeta.key) || { rts, key: attrMeta.key, col: attrMeta.col, name: attrMeta.name, added: 0 };
      prev.added = Math.min(PREVIEW_MAX_SAFE_NUM, prev.added + cnt);
      attrAdded.set(attrMeta.key, prev);
      continue;
    }
    const walletMeta = PREVIEW_WALLET_META.get(rts);
    if (walletMeta) {
      const prev = walletAdded.get(walletMeta.key) || { rts, key: walletMeta.key, name: walletMeta.name, added: 0 };
      prev.added = Math.min(PREVIEW_MAX_SAFE_NUM, prev.added + cnt);
      walletAdded.set(walletMeta.key, prev);
      continue;
    }
    const itemKey = `${rts}:${mid}`;
    const prev = itemAdded.get(itemKey) || { rts, modelId: mid, name: r.Name || resolveResourceName(rts, mid), added: 0 };
    prev.added = Math.min(PREVIEW_MAX_SAFE_NUM, prev.added + cnt);
    itemAdded.set(itemKey, prev);
  }

  // Exact level-up simulation matching server_init_helpers.js:checkLevelUp
  const newExp = Math.min(PREVIEW_MAX_SAFE_NUM, Math.max(0, oldExp + addedExp));
  let computedLv = oldLv;
  if (newExp >= PREVIEW_INF_BASE_EXP) {
    computedLv = previewCalcInfiniteLevel(newExp);
  } else {
    const lvlRow = conn
      .execute(
        "SELECT lv FROM player_lv_relation WHERE exp_total <= ? ORDER BY lv DESC LIMIT 1",
        [newExp]
      )
      .fetchone();
    computedLv = lvlRow ? Math.trunc(Number(lvlRow.lv ?? lvlRow[0] ?? oldLv)) : oldLv;
  }
  const newLv = Math.max(oldLv, computedLv);
  const lvGain = Math.max(0, newLv - oldLv);

  let staReward = 0;
  if (lvGain > 0) {
    if (oldLv < PREVIEW_INF_BASE_LV) {
      const stRow = conn
        .execute(
          "SELECT SUM(reward_sta) AS tot_sta FROM player_lv_relation WHERE lv > ? AND lv <= ?",
          [oldLv, Math.min(newLv, PREVIEW_INF_BASE_LV)]
        )
        .fetchone();
      staReward += stRow && (stRow.tot_sta ?? stRow[0]) ? Math.trunc(Number(stRow.tot_sta ?? stRow[0])) : 0;
    }
    if (newLv > PREVIEW_INF_BASE_LV) {
      staReward += Math.max(0, newLv - Math.max(oldLv, PREVIEW_INF_BASE_LV)) * 15;
    }
  }
  const effectiveStaReward = newLv >= 12 ? staReward : 0;

  const newLvExpFloor = previewExpTotalForLv(conn, newLv);
  const nextLvExpTotal = previewExpTotalForLv(conn, newLv + 1);
  const expIntoNewLv = Math.max(0, newExp - newLvExpFloor);
  const expNeedForNextLv = Math.max(1, nextLvExpTotal - newLvExpFloor);
  const expRemainingToNextLv = Math.max(0, nextLvExpTotal - newExp);

  // Currencies before -> after
  const currencies = [];
  for (const [, info] of attrAdded) {
    const before = Math.max(0, Math.trunc(Number(p[info.col] || 0)));
    const bonusFromLevelUp = info.key === "sta" ? effectiveStaReward : 0;
    const rawAfter = before + info.added + bonusFromLevelUp;
    const after = Math.min(PREVIEW_MAX_SAFE_NUM, Math.max(0, rawAfter));
    currencies.push({
      rts: info.rts,
      key: info.key,
      name: info.name,
      before,
      added: info.added,
      bonusFromLevelUp,
      after,
      capped: rawAfter > PREVIEW_MAX_SAFE_NUM,
    });
  }
  if (effectiveStaReward > 0 && !attrAdded.has("sta")) {
    const before = Math.max(0, Math.trunc(Number(p.sta || 0)));
    const rawAfter = before + effectiveStaReward;
    currencies.push({
      rts: 1103,
      key: "sta",
      name: "Hoạt Lực (STA)",
      before,
      added: 0,
      bonusFromLevelUp: effectiveStaReward,
      after: Math.min(PREVIEW_MAX_SAFE_NUM, Math.max(0, rawAfter)),
      capped: rawAfter > PREVIEW_MAX_SAFE_NUM,
    });
  }

  if (walletAdded.size > 0) {
    const wallet = mp.loadSharedState(conn, target, "v600_wallet", () => ({})) || {};
    for (const [, info] of walletAdded) {
      const before = Math.max(0, Math.trunc(Number(wallet[info.key] || 0)));
      const rawAfter = before + info.added;
      const after = Math.min(PREVIEW_MAX_SAFE_NUM, Math.max(0, rawAfter));
      currencies.push({
        rts: info.rts,
        key: info.key,
        name: info.name,
        before,
        added: info.added,
        bonusFromLevelUp: 0,
        after,
        capped: rawAfter > PREVIEW_MAX_SAFE_NUM,
      });
    }
  }

  // Bag / Entity items before -> after
  const items = [];
  const ownedCache = {};
  for (const [, info] of itemAdded) {
    const owned = getPlayerOwnedAmountForResource(conn, p, info.rts, info.modelId, ownedCache);
    const before = owned.amount;
    const unit = owned.unit || "cái";
    const rawAfter = before + info.added;
    items.push({
      rts: info.rts,
      modelId: info.modelId,
      name: info.name,
      before,
      added: info.added,
      after: Math.min(PREVIEW_MAX_SAFE_NUM, Math.max(0, rawAfter)),
      capped: rawAfter > PREVIEW_MAX_SAFE_NUM,
      unit,
    });
  }

  const pendingMails = mp.loadSharedState(conn, target, "reward_center", () => []);
  const pendingMailCount = Array.isArray(pendingMails) ? pendingMails.length : 0;

  return {
    singlePlayer: true,
    mode,
    skippedItems,
    player: {
      player_id: String(p.player_id || target),
      player_name: String(p.player_name || target),
      server_id: mp.safeInt(p.server_id, 1),
      lv: oldLv,
      exp: oldExp,
      vip: mp.safeInt(p.vip, 0),
      gold: Math.trunc(Number(p.gold || 0)),
      diamond: Math.trunc(Number(p.diamond || 0)),
    },
    levelPreview: {
      addedExp,
      oldLv,
      newLv,
      lvGain,
      oldExp,
      newExp,
      expIntoNewLv,
      expNeedForNextLv,
      expRemainingToNextLv,
      staReward: effectiveStaReward,
      capped: oldExp + addedExp > PREVIEW_MAX_SAFE_NUM,
    },
    currencies,
    items,
    pendingMailCount,
    unlimitedMode: Boolean(sysCfg.unlimitedMode),
  };
}

export function sendRewardMail(conn, payload) {
  const target = String(payload.target || "ALL").trim(); // "ALL", "S1", "S2", "S3"..., or specific player_id
  const mode = String(payload.mode || "add").trim().toLowerCase() === "topup" ? "topup" : "add";
  const title = String(payload.title || "Quà Từ Admin").trim().slice(0, 100);
  const content = String(payload.content || "Chúc bạn chơi game vui vẻ!").trim().slice(0, 1000);
  const resources = normalizeResourceList(payload.resources);
  if (resources.length === 0) {
    throw new Error("Vui lòng thêm ít nhất 1 phần thưởng!");
  }
  const now = nowTs();
  const giftId = nextNumericEntityId("88");
  const entry = {
    Id: giftId,
    Title: title,
    Content: content,
    SendTime: now,
    ResourceList: resources,
  };

  const serverMatch = /^S([1-9]\d*)$/i.exec(target);
  if (target === "ALL" || serverMatch) {
    const serverId = serverMatch ? mp.safeInt(serverMatch[1], 0) : 0;
    if (serverMatch && serverId <= 0) {
      throw new Error(`Mã máy chủ mục tiêu không hợp lệ: "${target}". Dùng "ALL" để gửi toàn cụm.`);
    }
    const normalizedTarget = serverId > 0 ? `S${serverId}` : "ALL";
    const campaigns = getGlobalRewardCampaigns(conn);
    const campObj = { ...entry, ServerId: serverId, TargetLabel: normalizedTarget };
    if (mode === "topup") campObj.Mode = "topup";
    campaigns.unshift(campObj);
    // Keep up to 50 recent global campaigns
    saveGlobalRewardCampaigns(conn, campaigns.slice(0, 50));

    // Deliver lazily via mergeGlobalRewardsForPlayer() + computeRedDotInfo() on next RPC/login
    // so global campaigns require only 1 atomic Turso write (never partially fails across N players).
    const cntRow = conn
      .execute(
        serverId > 0
          ? `SELECT player_id, player_name, server_id, lv, exp, vip, fap, diamond, gold,
                    credit, hero_exp, hero_coin, pvp_coin, vit, sta
             FROM players WHERE server_id = ?`
          : `SELECT player_id, player_name, server_id, lv, exp, vip, fap, diamond, gold,
                    credit, hero_exp, hero_coin, pvp_coin, vit, sta
             FROM players`,
        serverId > 0 ? [serverId] : []
      )
      .fetchall();
    let count = 0;
    let skippedCount = 0;
    for (const p of cntRow) {
      const pid = String(p.player_id || "");
      if (!pid || mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid) || mp.isQaPlayerId(pid)) continue;
      if (mode === "topup") {
        if (computeTopupResourceListForPlayer(conn, p, resources).effectiveList.length > 0) count++;
        else skippedCount++;
      } else {
        count++;
      }
    }
    return { giftId, deliveredCount: count, skippedCount, mode, global: true, target: normalizedTarget };
  }

  // Specific player
  const pRow = mp.isHostedGuestPlayerId(target) ? null : mp.getPlayerRow(conn, target);
  if (!pRow) throw new Error(`Không tìm thấy người chơi: ${target}`);
  let finalResources = resources;
  if (mode === "topup") {
    finalResources = computeTopupResourceListForPlayer(conn, pRow, resources).effectiveList;
    if (finalResources.length === 0) {
      return {
        giftId: null,
        deliveredCount: 0,
        skippedCount: 1,
        skipped: true,
        mode: "topup",
        global: false,
        target: pRow.player_name || target,
      };
    }
  }
  const curRows = mp.loadSharedState(conn, target, "reward_center", () => defaultRewardCenter(now));
  const arr = Array.isArray(curRows) ? curRows : [];
  arr.unshift({ ...entry, ResourceList: finalResources });
  mp.saveSharedState(conn, target, "reward_center", arr);
  return { giftId, deliveredCount: 1, skippedCount: 0, mode, global: false, target: pRow.player_name || target };
}

export function deleteGlobalRewardCampaign(conn, giftId) {
  const id = String(giftId || "").trim();
  const list = getGlobalRewardCampaigns(conn).filter((c) => c.Id !== id);
  saveGlobalRewardCampaigns(conn, list);
  return list;
}

export function removePlayerRewardsAdmin(conn, payload) {
  const target = String(payload?.target || "").trim();
  if (!target) throw new Error("Mã người chơi mục tiêu không hợp lệ!");
  const pRow = mp.isHostedGuestPlayerId(target) ? null : mp.getPlayerRow(conn, target);
  if (!pRow) throw new Error(`Không tìm thấy người chơi: ${target}`);

  const title = String(payload?.title || "").trim();
  if (!title) throw new Error("Tiêu đề quà cần thu hồi không được để trống!");

  const modelId = payload?.modelId !== undefined && payload?.modelId !== null && payload?.modelId !== ""
    ? String(payload.modelId).trim()
    : null;
  const dryRun = Boolean(payload?.dryRun);

  const curRows = mp.loadSharedState(conn, target, "reward_center", () => []);
  const arr = Array.isArray(curRows) ? curRows : [];

  const removed = [];
  const remainingArr = [];

  for (const entry of arr) {
    const isTitleMatch = entry && entry.Title === title;
    const isModelMatch = modelId === null || (Array.isArray(entry?.ResourceList) && entry.ResourceList.some((r) => String(r.ModelId) === modelId));

    if (isTitleMatch && isModelMatch) {
      removed.push({
        Id: entry.Id,
        Title: entry.Title,
        SendTime: entry.SendTime,
        ResourceList: entry.ResourceList,
      });
    } else {
      remainingArr.push(entry);
    }
  }

  if (removed.length > 0 && !dryRun) {
    mp.saveSharedState(conn, target, "reward_center", remainingArr);
  }

  return {
    player_id: target,
    player_name: pRow.player_name || target,
    removed,
    remaining: remainingArr.length,
    dryRun,
  };
}

export function sendSystemEmail(conn, payload) {
  const target = String(payload.target || "ALL").trim();
  const title = String(payload.title || "Thư Hệ Thống").trim().slice(0, 100);
  const content = String(payload.content || "").trim().slice(0, 1500);
  const mailType = mp.safeInt(payload.type, 1); // 1 = System, 2 = Battle, 3 = Activity
  if (!content) throw new Error("Nội dung thư không được để trống!");

  const now = nowTs();
  const mailId = nextNumericEntityId("88");
  const mailObj = {
    Id: mailId,
    Type: mailType,
    Title: title,
    Content: content,
    SendTime: now,
    IsRead: false,
  };

  const serverMatch = /^S([1-9]\d*)$/i.exec(target);
  if (target === "ALL" || serverMatch) {
    const serverId = serverMatch ? mp.safeInt(serverMatch[1], 0) : 0;
    if (serverMatch && serverId <= 0) {
      throw new Error(`Mã máy chủ mục tiêu không hợp lệ: "${target}". Dùng "ALL" để gửi toàn cụm.`);
    }
    const normalizedTarget = serverId > 0 ? `S${serverId}` : "ALL";
    const campaigns = getGlobalEmailCampaigns(conn);
    campaigns.unshift({ ...mailObj, ServerId: serverId, TargetLabel: normalizedTarget });
    // Keep up to 50 recent global email campaigns (O(1) atomic Turso write, delivered lazily on fetch)
    saveGlobalEmailCampaigns(conn, campaigns.slice(0, 50));

    const cntRows = conn
      .execute(
        serverId > 0 ? "SELECT player_id FROM players WHERE server_id = ?" : "SELECT player_id FROM players",
        serverId > 0 ? [serverId] : []
      )
      .fetchall();
    let count = 0;
    for (const r of cntRows) {
      const pid = String(r.player_id || "");
      if (!mp.isBotPlayerId(pid) && !mp.isHostedGuestPlayerId(pid) && !mp.isQaPlayerId(pid)) count++;
    }
    return { mailId, deliveredCount: count, global: true, target: normalizedTarget };
  }

  const pRow = mp.isHostedGuestPlayerId(target) ? null : mp.getPlayerRow(conn, target);
  if (!pRow) throw new Error(`Không tìm thấy người chơi: ${target}`);
  const pid = String(pRow.player_id);
  const cur = mp.loadSharedState(conn, pid, "player_email", () => []);
  const arr = Array.isArray(cur) ? cur : [];
  arr.unshift(mailObj);
  mp.saveSharedState(conn, pid, "player_email", arr.slice(0, 80));
  return { mailId, deliveredCount: 1, global: false, target: pRow.player_name || pid };
}

// ---------------------------------------------------------------------------
// Players Moderation (Inspect, Ban/Unban, Delete — NO stat editing allowed)
// ---------------------------------------------------------------------------

export function getBannedPlayers(conn) {
  if (!conn) return {};
  const cKey = _globalFeatureCacheKey("admin_banned_players");
  if (_adminReadCache.banned.key === cKey && _adminReadCache.banned.value) {
    return _adminReadCache.banned.value;
  }
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_banned_players", () => ({}));
  const map = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  _adminReadCache.banned = { key: cKey, value: map };
  return map;
}

export function getBanInfo(conn, playerId) {
  const pid = String(playerId || "").trim();
  if (!pid || !conn) return null;
  const map = getBannedPlayers(conn);
  return Object.hasOwn(map, pid) ? map[pid] || null : null;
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

function _removeSinglePlayerRows(conn, pid, pRow) {
  dropFromGddhBoard(conn, pid);
  dropPlayerFavorites(conn, pid);
  dropPlayerInvite(conn, pid);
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

  // Clean up ban list
  const banMap = { ...getBannedPlayers(conn) };
  if (banMap[pid]) {
    delete banMap[pid];
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_banned_players", banMap);
  }

  // Clean up chat mute entry if any
  try {
    const modState = getChatModeration(conn);
    if (modState?.muted && modState.muted[pid]) {
      delete modState.muted[pid];
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_chat_moderation", modState);
    }
  } catch {
    // ignore
  }

  // Clean up guild membership / transfer leadership or disband empty guild
  try {
    const serverId = mp.safeInt(pRow?.server_id, 1);
    const reg = mp.loadGuildRegistry(conn, serverId);
    let guildChanged = false;
    if (reg && typeof reg === "object") {
      if (reg.memberToGuild && reg.memberToGuild[pid]) {
        delete reg.memberToGuild[pid];
        guildChanged = true;
      }
      const guildsMap = reg.guilds && typeof reg.guilds === "object" ? reg.guilds : {};
      for (const [gKey, g] of Object.entries(guildsMap)) {
        if (!g || typeof g !== "object") continue;
        const hadMember = Array.isArray(g.Members) && g.Members.some((m) => String(m?.PlayerId || "") === pid);
        const wasLeader = String(g.LeaderId || "") === pid;
        if (!hadMember && !wasLeader) continue;
        guildChanged = true;
        if (Array.isArray(g.Members)) {
          g.Members = g.Members.filter((m) => String(m?.PlayerId || "") !== pid);
        }
        if (Array.isArray(g.ApplyList)) {
          g.ApplyList = g.ApplyList.filter((m) => String(m?.PlayerId || m?.Id || "") !== pid);
        }
        if (!Array.isArray(g.Members) || g.Members.length === 0) {
          delete guildsMap[gKey];
        } else if (wasLeader) {
          const nextLeader = g.Members[0];
          g.LeaderId = String(nextLeader?.PlayerId || "");
          g.LeaderName = String(nextLeader?.Name || nextLeader?.PlayerName || "");
        }
      }
      if (guildChanged) {
        mp.saveGuildRegistry(conn, serverId, reg);
      }
    }
  } catch {
    // ignore
  }
}

function parseDeleteFlag(value) {
  if (value == null || value === false || value === 0 || value === "0" || value === "false") return false;
  if (value === true || value === 1 || value === "1" || value === "true") return true;
  throw new Error("Cờ xóa không hợp lệ!");
}

export function deletePlayerAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  if (!pid) throw new Error("Thiếu player_id!");
  if (mp.isBotPlayerId(pid)) throw new Error("Không thể xóa Bot hệ thống!");
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy người chơi!");

  const playerName = String(pRow.player_name || "").trim() || pid;
  const serverId = mp.safeInt(pRow.server_id, 1);
  const accountId = String(pRow.account_id || "").trim();
  const deleteAccount = parseDeleteFlag(payload.delete_account ?? payload.deleteAccount);
  const deleteAllChars = parseDeleteFlag(payload.delete_all_account_chars ?? payload.deleteAllChars);

  const deletedPlayers = [{ player_id: pid, player_name: playerName, server_id: serverId }];
  _removeSinglePlayerRows(conn, pid, pRow);

  if (deleteAllChars && accountId) {
    const siblings = conn
      .execute("SELECT player_id, player_name, server_id, account_id FROM players WHERE account_id = ?", [accountId])
      .fetchall();
    for (const s of siblings) {
      const spid = String(s.player_id || s[0] || "").trim();
      if (!spid || spid === pid || mp.isBotPlayerId(spid)) continue;
      const sRow = {
        player_id: spid,
        player_name: String(s.player_name ?? s[1] ?? ""),
        server_id: mp.safeInt(s.server_id ?? s[2], 1),
        account_id: accountId,
      };
      _removeSinglePlayerRows(conn, spid, sRow);
      deletedPlayers.push({
        player_id: spid,
        player_name: sRow.player_name || spid,
        server_id: sRow.server_id,
      });
    }
  }

  let remainingSiblings = 0;
  let deletedAccount = false;
  if (accountId) {
    const remRow = conn
      .execute("SELECT COUNT(*) AS cnt FROM players WHERE account_id = ?", [accountId])
      .fetchone();
    remainingSiblings = mp.safeInt(remRow?.cnt ?? remRow?.[0], 0);
    if ((deleteAccount || deleteAllChars) && remainingSiblings === 0) {
      conn.execute("DELETE FROM sessions WHERE account_id = ?", [accountId]);
      conn.execute("DELETE FROM accounts WHERE account_id = ?", [accountId]);
      deletedAccount = true;
    }
  }

  return {
    ok: true,
    player_id: pid,
    player_name: playerName,
    server_id: serverId,
    account_id: accountId,
    deleted: true,
    deleted_players: deletedPlayers,
    deleted_account: deletedAccount,
    remaining_siblings: remainingSiblings,
  };
}

export function deletePlayersBatchAdmin(conn, payload = {}) {
  const rawIds = Array.isArray(payload.player_ids)
    ? payload.player_ids
    : Array.isArray(payload.playerIds)
      ? payload.playerIds
      : [];
  const uniqueIds = [...new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))];
  if (uniqueIds.length === 0) throw new Error("Chưa chọn người chơi nào để xóa!");
  if (uniqueIds.length > 100) throw new Error("Chỉ được xóa tối đa 100 người chơi mỗi lần!");

  const deleteAccount = parseDeleteFlag(payload.delete_account ?? payload.deleteAccount);
  const deleteAllChars = parseDeleteFlag(payload.delete_all_account_chars ?? payload.deleteAllChars);
  const deleted = [];
  const failed = [];
  const deletedPlayerIds = new Set();
  let deletedAccountsCount = 0;

  for (const pid of uniqueIds) {
    if (deletedPlayerIds.has(pid)) continue;
    try {
      const res = deletePlayerAdmin(conn, {
        player_id: pid,
        delete_account: deleteAccount,
        delete_all_account_chars: deleteAllChars,
      });
      deleted.push(res);
      for (const player of res.deleted_players) deletedPlayerIds.add(player.player_id);
      if (res.deleted_account) deletedAccountsCount++;
    } catch (err) {
      failed.push({ player_id: pid, error: String(err?.message || err) });
    }
  }

  return {
    ok: true,
    requestedCount: uniqueIds.length,
    deletedCount: uniqueIds.length - failed.length,
    failedCount: failed.length,
    deletedAccountsCount,
    deleted,
    failed,
  };
}

export function setPlayerVipAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  if (!pid) throw new Error("Thiếu player_id!");
  if (mp.isBotPlayerId(pid)) throw new Error("Không thể chỉnh VIP cho Bot hệ thống!");
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy người chơi!");
  const maxVip = VIP_VND.length - 1;
  const targetVip = Math.max(0, Math.min(maxVip, mp.safeInt(payload.vip, 0)));
  const vipBefore = mp.safeInt(pRow.vip, 0);

  conn.execute("UPDATE players SET vip = ? WHERE player_id = ?", [targetVip, pid]);
  markAvatarDirty(pid);
  const chargeState = mp.loadSharedState(conn, pid, "player_charge_events", () => ({}));

  return {
    ok: true,
    player_id: pid,
    player_name: String(pRow.player_name || pid),
    vipBefore,
    vipAfter: targetVip,
    vipExp: vipProgressVnd(chargeState, targetVip),
  };
}

export function clearPlayerIntroAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  if (!pid) throw new Error("Thiếu player_id!");
  if (mp.isBotPlayerId(pid)) throw new Error("Bot hệ thống không có giới thiệu!");
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy người chơi!");
  const state = mp.loadSharedState(conn, pid, "profile", () => null);
  const before = typeof state?.Intro === "string" ? state.Intro : "";
  if (before === "") throw new Error("Người chơi này đang dùng giới thiệu mặc định, không có gì để xoá!");
  mp.saveSharedState(conn, pid, "profile", { ...state, Intro: "" });
  return {
    ok: true,
    player_id: pid,
    player_name: String(pRow.player_name || pid),
    introBefore: before,
  };
}

export function revokePlayerItemsAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  if (!pid) {
    throw new Error("Thiếu player_id!");
  }
  if (mp.isBotPlayerId(pid)) {
    throw new Error("Không thể thao tác trên tài khoản bot!");
  }
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) {
    throw new Error("Không tìm thấy người chơi!");
  }

  const equipsList = Array.isArray(payload.equips) ? payload.equips : [];
  const goodsList = Array.isArray(payload.goods) ? payload.goods : [];

  if (equipsList.length > 50 || goodsList.length > 50) {
    throw new Error("Danh sách thu hồi không hợp lệ!");
  }

  for (const item of equipsList) {
    const modelId = Number(item?.model_id);
    const count = Number(item?.count);
    if (!Number.isSafeInteger(modelId) || modelId <= 0 || !Number.isSafeInteger(count) || count <= 0 || count > 1e12) {
      throw new Error("Danh sách thu hồi không hợp lệ!");
    }
  }

  for (const item of goodsList) {
    const modelId = Number(item?.model_id);
    const count = Number(item?.count);
    if (!Number.isSafeInteger(modelId) || modelId <= 0 || !Number.isSafeInteger(count) || count <= 0 || count > 1e12) {
      throw new Error("Danh sách thu hồi không hợp lệ!");
    }
  }

  const gemMinRaw = payload.gem_min_level ?? payload.gemMinLevel;
  const hasGemReq = gemMinRaw !== undefined && gemMinRaw !== null && gemMinRaw !== "";
  let gemMinLevel = 0;
  if (hasGemReq) {
    gemMinLevel = Number(gemMinRaw);
    if (!Number.isSafeInteger(gemMinLevel) || gemMinLevel < 1 || gemMinLevel > 999) {
      throw new Error("Danh sách thu hồi không hợp lệ!");
    }
  }

  if (equipsList.length === 0 && goodsList.length === 0 && !hasGemReq) {
    throw new Error("Không có vật phẩm để thu hồi!");
  }

  const equipCols = ["weapon_id", "helmet_id", "clothes_id", "necklace_id", "book_id", "horse_id"];
  const equipsResult = [];

  for (const item of equipsList) {
    const modelId = Number(item.model_id);
    const requested = Number(item.count);
    let remaining = requested;
    let removed = 0;

    const slotRows = conn.execute(
      "SELECT weapon_id, helmet_id, clothes_id, necklace_id, book_id, horse_id FROM player_slots WHERE player_id = ?",
      [pid]
    ).fetchall() || [];
    const equippedSet = new Set();
    for (const sRow of slotRows) {
      for (const col of equipCols) {
        const val = String(sRow[col] || "").trim();
        if (val) equippedSet.add(val);
      }
    }

    const equipRows = conn.execute(
      "SELECT id, lv, step, stack_num FROM player_equips WHERE player_id = ? AND equip_model_id = ?",
      [pid, modelId]
    ).fetchall() || [];

    equipRows.sort((a, b) => {
      const aEq = equippedSet.has(String(a.id)) ? 1 : 0;
      const bEq = equippedSet.has(String(b.id)) ? 1 : 0;
      if (aEq !== bEq) return bEq - aEq;
      const aLv = mp.safeInt(a.lv, 0);
      const bLv = mp.safeInt(b.lv, 0);
      if (aLv !== bLv) return bLv - aLv;
      return String(a.id).localeCompare(String(b.id));
    });

    for (const row of equipRows) {
      if (remaining <= 0) break;
      const rowId = String(row.id);
      const isEquipped = equippedSet.has(rowId);
      const stack = Math.max(1, mp.safeInt(row.stack_num, 1));
      const take = Math.min(stack, remaining);

      if (isEquipped) {
        for (const col of equipCols) {
          conn.execute(`UPDATE player_slots SET ${col} = '' WHERE player_id = ? AND ${col} = ?`, [pid, rowId]);
        }
        conn.execute("DELETE FROM player_equips WHERE id = ? AND player_id = ?", [rowId, pid]);
      } else if (take >= stack) {
        conn.execute("DELETE FROM player_equips WHERE id = ? AND player_id = ?", [rowId, pid]);
      } else {
        conn.execute("UPDATE player_equips SET stack_num = stack_num - ? WHERE id = ? AND player_id = ?", [take, rowId, pid]);
      }

      removed += take;
      remaining -= take;
    }

    equipsResult.push({ model_id: modelId, requested, removed });
  }

  const goodsResult = [];
  for (const item of goodsList) {
    const modelId = Number(item.model_id);
    const requested = Number(item.count);
    let remaining = requested;
    let removed = 0;

    const goodsRows = conn.execute(
      "SELECT category, num FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0 ORDER BY num DESC",
      [pid, modelId]
    ).fetchall() || [];

    for (const row of goodsRows) {
      if (remaining <= 0) break;
      const currentNum = mp.safeInt(row.num, 0);
      if (currentNum <= 0) continue;
      const take = Math.min(currentNum, remaining);

      if (take >= currentNum) {
        conn.execute(
          "DELETE FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
          [pid, row.category, modelId]
        );
      } else {
        conn.execute(
          "UPDATE player_goods SET num = num - ? WHERE player_id = ? AND category = ? AND goods_model_id = ?",
          [take, pid, row.category, modelId]
        );
      }

      removed += take;
      remaining -= take;
    }

    goodsResult.push({ model_id: modelId, requested, removed });
  }

  let gemsResult = null;
  if (hasGemReq) {
    const gemsState = mp.loadSharedState(conn, pid, "gems", () => ({ GemInfo: [] }));
    const gemInfo = Array.isArray(gemsState?.GemInfo) ? gemsState.GemInfo : [];
    const removedIds = new Set();
    const byModelMap = new Map();
    let totalRemoved = 0;

    const remainingGems = [];
    for (const gem of gemInfo) {
      const modelId = Number(gem?.ModelId);
      const level = ((modelId % 1000) + 1000) % 1000;
      if (modelId >= 20000000 && modelId < 20010000 && level >= gemMinLevel) {
        if (gem?.Id) {
          removedIds.add(String(gem.Id));
        }
        const num = Math.max(1, Number(gem?.Num) || 1);
        totalRemoved += num;
        byModelMap.set(modelId, (byModelMap.get(modelId) || 0) + num);
      } else {
        remainingGems.push(gem);
      }
    }

    if (removedIds.size > 0 || gemInfo.length !== remainingGems.length) {
      gemsState.GemInfo = remainingGems;
      mp.saveSharedState(conn, pid, "gems", gemsState);

      const slotGemsState = mp.loadSharedState(conn, pid, "slot_gems", () => ({}));
      let slotChanged = false;
      if (slotGemsState && typeof slotGemsState === "object") {
        for (const slotId of Object.keys(slotGemsState)) {
          const list = slotGemsState[slotId];
          if (Array.isArray(list)) {
            for (let i = 0; i < list.length; i++) {
              if (list[i] && removedIds.has(String(list[i].Id))) {
                list[i] = { Id: "00000000-0000-0000-0000-000000000000", ModelId: 0 };
                slotChanged = true;
              }
            }
          }
        }
      }
      if (slotChanged) {
        mp.saveSharedState(conn, pid, "slot_gems", slotGemsState);
      }
    }

    gemsResult = {
      min_level: gemMinLevel,
      removed: totalRemoved,
      by_model: Array.from(byModelMap.entries()).map(([model_id, removed]) => ({ model_id, removed })),
    };
  }

  return {
    ok: true,
    player_id: pid,
    player_name: String(pRow.player_name || pid),
    reason: String(payload.reason || "").slice(0, 200),
    equips: equipsResult,
    goods: goodsResult,
    gems: gemsResult,
  };
}

export function revokeExploitAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  if (!pid) {
    throw new Error("Thiếu player_id!");
  }
  if (mp.isBotPlayerId(pid)) {
    throw new Error("Không thể thao tác trên tài khoản bot!");
  }
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) {
    throw new Error("Không tìm thấy người chơi!");
  }

  const allowedKinds = new Set(["Treasure", "Pet", "Gem", "Zhenjue", "WarfareSpirit"]);

  if (payload.currencies !== undefined && payload.currencies !== null) {
    if (typeof payload.currencies !== "object" || Array.isArray(payload.currencies)) {
      throw new Error("Danh sách thu hồi không hợp lệ!");
    }
    for (const [k, v] of Object.entries(payload.currencies)) {
      if (k !== "gold" && k !== "diamond") {
        throw new Error("Danh sách thu hồi không hợp lệ!");
      }
      if (!Number.isSafeInteger(v) || v < 0 || v > 9e15) {
        throw new Error("Danh sách thu hồi không hợp lệ!");
      }
    }
  }

  if (payload.wallet !== undefined && payload.wallet !== null) {
    if (typeof payload.wallet !== "object" || Array.isArray(payload.wallet)) {
      throw new Error("Danh sách thu hồi không hợp lệ!");
    }
    for (const [k, v] of Object.entries(payload.wallet)) {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)) {
        throw new Error("Danh sách thu hồi không hợp lệ!");
      }
      if (!Number.isSafeInteger(v) || v < 0 || v > 9e15) {
        throw new Error("Danh sách thu hồi không hợp lệ!");
      }
    }
  }

  const hasUseNumRaw = payload.use_num_max !== undefined && payload.use_num_max !== null && payload.use_num_max !== "";
  let targetUseNumMax = 0;
  if (hasUseNumRaw) {
    targetUseNumMax = Number(payload.use_num_max);
    if (!Number.isSafeInteger(targetUseNumMax) || targetUseNumMax < 0 || targetUseNumMax > 9e15) {
      throw new Error("Danh sách thu hồi không hợp lệ!");
    }
  }

  if (payload.entities !== undefined && payload.entities !== null) {
    if (!Array.isArray(payload.entities) || payload.entities.length > 100) {
      throw new Error("Danh sách thu hồi không hợp lệ!");
    }
    for (const e of payload.entities) {
      if (!e || typeof e !== "object") {
        throw new Error("Danh sách thu hồi không hợp lệ!");
      }
      if (!allowedKinds.has(e.kind)) {
        throw new Error("Danh sách thu hồi không hợp lệ!");
      }
      const modelId = Number(e.model_id);
      const count = Number(e.count);
      if (!Number.isSafeInteger(modelId) || modelId <= 0 || !Number.isSafeInteger(count) || count < 1 || count > 9e15) {
        throw new Error("Danh sách thu hồi không hợp lệ!");
      }
    }
  }

  const hasCurrencies = payload.currencies && typeof payload.currencies === "object" &&
    Object.values(payload.currencies).some((v) => Number.isSafeInteger(v) && v > 0);
  const hasWallet = payload.wallet && typeof payload.wallet === "object" &&
    Object.values(payload.wallet).some((v) => Number.isSafeInteger(v) && v > 0);
  const hasEntities = Array.isArray(payload.entities) && payload.entities.length > 0;

  if (!hasCurrencies && !hasWallet && !hasUseNumRaw && !hasEntities) {
    throw new Error("Không có gì để thu hồi!");
  }

  const currenciesResult = [];
  if (payload.currencies && typeof payload.currencies === "object") {
    for (const key of ["gold", "diamond"]) {
      const amount = payload.currencies[key];
      if (Number.isSafeInteger(amount) && amount > 0) {
        const row = conn.execute("SELECT gold, diamond FROM players WHERE player_id = ?", [pid]).fetchone();
        const cur = Math.max(0, mp.safeInt(row ? row[key] : 0, 0));
        const take = Math.min(cur, amount);
        if (take > 0) {
          if (key === "gold") {
            conn.execute("UPDATE players SET gold = gold - ? WHERE player_id = ?", [take, pid]);
          } else if (key === "diamond") {
            conn.execute("UPDATE players SET diamond = diamond - ? WHERE player_id = ?", [take, pid]);
          }
          ledgerRecord(conn, pid, key, -take, cur - take, { admin: "revoke_exploit" });
        }
        currenciesResult.push({ key, requested: amount, removed: take, before: cur, after: cur - take });
      }
    }
  }

  const walletResult = [];
  if (payload.wallet && typeof payload.wallet === "object") {
    const walletKeys = Object.keys(payload.wallet);
    if (walletKeys.length > 0) {
      const walletState = mp.loadSharedState(conn, pid, "v600_wallet", () => ({}));
      let walletChanged = false;
      for (const key of walletKeys) {
        const amount = payload.wallet[key];
        const cur = Math.max(0, mp.safeInt(walletState[key], 0));
        const take = Math.min(cur, amount);
        if (take > 0) {
          walletState[key] = cur - take;
          walletChanged = true;
          ledgerRecord(conn, pid, "wallet:" + key, -take, cur - take, { admin: "revoke_exploit" });
        }
        walletResult.push({ key, requested: amount, removed: take, before: cur, after: cur - take });
      }
      if (walletChanged) {
        mp.saveSharedState(conn, pid, "v600_wallet", walletState);
      }
    }
  }

  let useNumResult = null;
  if (hasUseNumRaw) {
    const st = mp.loadSharedState(conn, pid, "timed_charge", () => ({}));
    const before = mp.safeInt(st.UseNum, 0);
    let after = before;
    if (before > targetUseNumMax) {
      st.UseNum = targetUseNumMax;
      mp.saveSharedState(conn, pid, "timed_charge", st);
      after = targetUseNumMax;
    }
    useNumResult = { before, after };
  }

  const entitiesResult = [];
  const entitiesList = Array.isArray(payload.entities) ? payload.entities : [];
  const ZERO_GUID = "00000000-0000-0000-0000-000000000000";

  for (const entReq of entitiesList) {
    const kind = entReq.kind;
    const modelId = Number(entReq.model_id);
    const requested = Number(entReq.count);
    let remaining = requested;
    let removed = 0;
    let unequipped = 0;

    const isExpBook = kind === "Treasure" && isExpTreasureModelId(modelId);
    const expBase = isExpBook
      ? mp.safeInt(
          typeof EXP_TREASURE_BASE_EXP?.get === "function"
            ? EXP_TREASURE_BASE_EXP.get(modelId)
            : EXP_TREASURE_BASE_EXP?.[modelId],
          0
        )
      : 0;

    const candidates = [];
    if (kind === "Treasure") {
      const rows = conn.execute(
        "SELECT id, lv, exp, stack_num FROM player_treasures WHERE player_id = ? AND treasure_model_id = ?",
        [pid, modelId]
      ).fetchall() || [];
      for (const row of rows) {
        const stackNum = Math.max(1, mp.safeInt(row.stack_num, 1));
        const expVal = Math.max(0, mp.safeInt(row.exp, 0));
        if (isExpBook && expBase > 0) {
          const totalVal = stackNum * (expBase + expVal);
          const books = Math.floor(totalVal / expBase);
          candidates.push({
            id: String(row.id),
            num: books,
            stackNum,
            exp: expVal,
            lv: mp.safeInt(row.lv, 0),
          });
        } else {
          candidates.push({
            id: String(row.id),
            num: stackNum,
            lv: mp.safeInt(row.lv, 0),
          });
        }
      }
    } else {
      let featureName = "";
      let arrKey = "";
      if (kind === "Pet") {
        featureName = "pet";
        arrKey = "Pets";
      } else if (kind === "Gem") {
        featureName = "gems";
        arrKey = "GemInfo";
      } else if (kind === "Zhenjue") {
        featureName = "v600_zhenjue";
        arrKey = "Items";
      } else if (kind === "WarfareSpirit") {
        featureName = "warfarespirit";
        arrKey = "Items";
      }
      const st = mp.loadSharedState(conn, pid, featureName, () => ({ [arrKey]: [] }));
      const list = Array.isArray(st?.[arrKey]) ? st[arrKey] : [];
      for (const obj of list) {
        if (obj && Number(obj.ModelId) === modelId) {
          candidates.push({
            id: String(obj.Id),
            num: Math.max(1, mp.safeInt(obj.Num, 1)),
            lv: mp.safeInt(obj.Lv, 0),
          });
        }
      }
    }

    const protSets = getProtectedEntitySets(conn, pid, { kinds: new Set([kind]) });
    const prot = protSets?.[kind] || new Set();

    candidates.sort((a, b) => {
      const aEq = prot.has(a.id) ? 1 : 0;
      const bEq = prot.has(b.id) ? 1 : 0;
      if (aEq !== bEq) return bEq - aEq;
      const aLv = mp.safeInt(a.lv, 0);
      const bLv = mp.safeInt(b.lv, 0);
      if (aLv !== bLv) return bLv - aLv;
      return String(a.id).localeCompare(String(b.id));
    });

    for (const cand of candidates) {
      if (remaining <= 0) break;
      const id = cand.id;
      const take = Math.min(cand.num, remaining);
      if (take <= 0) continue;
      let res;
      if (isExpBook && expBase > 0) {
        const value = cand.stackNum * (expBase + cand.exp) - take * expBase;
        if (value < expBase) {
          const delRes = consumeStackedEntity(conn, pid, kind, id, cand.stackNum);
          if (!delRes || !delRes.ok) continue;
          res = { ok: true, consumed: take, depleted: true };
        } else {
          conn.execute(
            "UPDATE player_treasures SET exp = ?, stack_num = 1 WHERE id = ? AND player_id = ?",
            [value - expBase, id, pid]
          );
          res = { ok: true, consumed: take, depleted: false };
        }
      } else {
        res = consumeStackedEntity(conn, pid, kind, id, take);
        if (!res || !res.ok) continue;
      }
      removed += res.consumed;
      remaining -= res.consumed;

      if (res.depleted && prot.has(id)) {
        if (kind === "Treasure") {
          conn.execute("UPDATE player_slots SET book_id = '' WHERE player_id = ? AND book_id = ?", [pid, id]);
          conn.execute("UPDATE player_slots SET horse_id = '' WHERE player_id = ? AND horse_id = ?", [pid, id]);
          unequipped++;
        } else if (kind === "Gem") {
          const slotGemsState = mp.loadSharedState(conn, pid, "slot_gems", () => ({}));
          let changed = false;
          if (slotGemsState && typeof slotGemsState === "object") {
            for (const list of Object.values(slotGemsState)) {
              if (Array.isArray(list)) {
                for (let i = 0; i < list.length; i++) {
                  const g = list[i];
                  if (g && typeof g === "object" && String(g.Id) === id) {
                    list[i] = { Id: ZERO_GUID, ModelId: 0 };
                    changed = true;
                  } else if (typeof g === "string" && g === id) {
                    list[i] = ZERO_GUID;
                    changed = true;
                  }
                }
              }
            }
          }
          if (changed) mp.saveSharedState(conn, pid, "slot_gems", slotGemsState);
          unequipped++;
        } else if (kind === "Zhenjue") {
          const zjState = mp.loadSharedState(conn, pid, "v600_zhenjue", () => ({}));
          let changed = false;
          if (zjState?.SlotZhenjue && typeof zjState.SlotZhenjue === "object") {
            for (const arr of Object.values(zjState.SlotZhenjue)) {
              if (Array.isArray(arr)) {
                for (let i = 0; i < arr.length; i++) {
                  if (String(arr[i]) === id) {
                    arr[i] = ZERO_GUID;
                    changed = true;
                  }
                }
              }
            }
          }
          if (changed) mp.saveSharedState(conn, pid, "v600_zhenjue", zjState);
          unequipped++;
        } else if (kind === "WarfareSpirit") {
          const wfState = mp.loadSharedState(conn, pid, "v600_warfare", () => ({}));
          let changed = false;
          if (wfState?.SlotSpirits && typeof wfState.SlotSpirits === "object") {
            for (const arr of Object.values(wfState.SlotSpirits)) {
              if (Array.isArray(arr)) {
                for (let i = 0; i < arr.length; i++) {
                  if (String(arr[i]) === id) {
                    arr[i] = ZERO_GUID;
                    changed = true;
                  }
                }
              }
            }
          }
          if (changed) mp.saveSharedState(conn, pid, "v600_warfare", wfState);
          unequipped++;
        } else if (kind === "Pet") {
          const petState = mp.loadSharedState(conn, pid, "pet", () => ({}));
          let changed = false;
          if (String(petState?.CombatPetId || "") === id) {
            petState.CombatPetId = "";
            changed = true;
          }
          if (petState?.SlotPets && typeof petState.SlotPets === "object") {
            for (const [k, v] of Object.entries(petState.SlotPets)) {
              if (String(v) === id) {
                delete petState.SlotPets[k];
                changed = true;
              }
            }
          }
          if (changed) mp.saveSharedState(conn, pid, "pet", petState);
          unequipped++;
        }
      }
    }

    entitiesResult.push({
      kind,
      model_id: modelId,
      requested,
      removed,
      unequipped,
    });
  }

  return {
    ok: true,
    player_id: pid,
    player_name: String(pRow.player_name || pid),
    reason: String(payload.reason || "").slice(0, 200),
    currencies: currenciesResult,
    wallet: walletResult,
    use_num: useNumResult,
    entities: entitiesResult,
  };
}

// Restore a missing `accounts` row for an orphaned player (account row lost, characters intact).
// Creates account_id (taken from the player) with the given login email and a random password;
// admin then uses "Đặt Lại Mật Khẩu" to set a real password for the player.
export async function restorePlayerAccountAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  const email = String(payload.email || payload.new_email || "").replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "").trim().toLowerCase();
  if (!pid) throw new Error("Thiếu player_id!");
  if (mp.isBotPlayerId(pid)) throw new Error("Không thể khôi phục tài khoản cho Bot hệ thống!");
  if (!email || email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    throw new Error("Email đăng nhập không hợp lệ!");
  }
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy người chơi!");
  const accountId = String(pRow.account_id || "").trim();
  if (!accountId) throw new Error("Nhân vật này không có account_id!");
  const byId = conn.execute("SELECT account_id FROM accounts WHERE account_id = ? LIMIT 1", [accountId]).fetchone();
  if (byId) throw new Error("Tài khoản này vẫn còn, không cần khôi phục!");
  const byKey = conn.execute("SELECT account_id FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1", [email]).fetchone();
  if (byKey) throw new Error("Email này đã thuộc tài khoản khác!");
  const [salt, hash] = await hashPwFastAsync(uuid4() + uuid4());
  const now = nowTs();
  conn.execute(
    `INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, phone, handoff_token, udid, created_at, last_login_at)
     VALUES (?, ?, ?, ?, '', '', '', ?, ?)`,
    [accountId, email, salt, hash, now, now],
  );
  return { ok: true, player_id: pid, player_name: String(pRow.player_name || pid), account_id: accountId, account_key: email };
}

export async function resetPlayerPasswordAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  const newPassword = String(payload.new_password ?? payload.newPassword ?? "").trim();
  const revokeSessions = payload.revoke_sessions !== false && payload.revokeSessions !== false;
  if (!pid) throw new Error("Thiếu player_id!");
  if (mp.isBotPlayerId(pid)) throw new Error("Không thể đặt lại mật khẩu cho Bot hệ thống!");
  if (!newPassword || newPassword.length < 4) {
    throw new Error("Mật khẩu mới phải có ít nhất 4 ký tự!");
  }
  if (newPassword.length > 64) {
    throw new Error("Mật khẩu mới tối đa 64 ký tự!");
  }
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy người chơi!");
  const accountId = String(pRow.account_id || "").trim();
  if (!accountId) throw new Error("Nhân vật này không liên kết tài khoản hợp lệ!");
  const accRow = conn
    .execute("SELECT account_id, account_key FROM accounts WHERE account_id = ?", [accountId])
    .fetchone();
  if (!accRow) throw new Error("Không tìm thấy tài khoản gốc trong hệ thống!");

  const [newSalt, newHash] = await hashPwFastAsync(newPassword);
  conn.execute(
    "UPDATE accounts SET pw_salt = ?, pw_hash = ?, handoff_token = '' WHERE account_id = ?",
    [newSalt, newHash, accountId]
  );

  let revokedSessions = 0;
  if (revokeSessions) {
    const sessCntRow = conn
      .execute("SELECT COUNT(*) AS cnt FROM sessions WHERE account_id = ?", [accountId])
      .fetchone();
    revokedSessions = mp.safeInt(sessCntRow?.cnt ?? sessCntRow?.[0], 0);
    conn.execute("DELETE FROM sessions WHERE account_id = ?", [accountId]);
  }

  return {
    ok: true,
    player_id: pid,
    player_name: String(pRow.player_name || pid),
    account_id: accountId,
    account_key: String(accRow.account_key || accRow[1] || ""),
    revoked_sessions: revokedSessions,
  };
}

export function changePlayerEmailAdmin(conn, payload = {}) {
  const pid = String(payload.player_id || payload.playerId || "").trim();
  const rawAccId = String(payload.account_id || payload.accountId || "").trim();
  const oldAccKey = String(payload.old_account_key || payload.oldAccountKey || "").trim().toLowerCase();
  const newEmail = String(payload.new_email || payload.newEmail || payload.email || "")
    .replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "")
    .trim()
    .toLowerCase();
  const revokeSessions = payload.revoke_sessions !== false && payload.revokeSessions !== false;
  const allowMissing = Boolean(payload.allow_missing || payload.allowMissing);

  if (!newEmail || newEmail.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(newEmail)) {
    throw new Error("Địa chỉ Email mới không hợp lệ!");
  }
  if (pid && mp.isBotPlayerId(pid)) {
    throw new Error("Không thể đổi Email cho Bot hệ thống!");
  }

  let accRow = null;
  let playerName = "";
  let resolvedPid = pid;

  if (pid) {
    const pRow = mp.getPlayerRow(conn, pid);
    if (pRow) {
      playerName = String(pRow.player_name || pid);
      const aid = String(pRow.account_id || "").trim();
      if (aid) {
        accRow = conn
          .execute("SELECT account_id, account_key, phone FROM accounts WHERE account_id = ? LIMIT 1", [aid])
          .fetchone();
      }
    }
  }
  if (!accRow && rawAccId) {
    accRow = conn
      .execute("SELECT account_id, account_key, phone FROM accounts WHERE account_id = ? LIMIT 1", [rawAccId])
      .fetchone();
  }
  if (!accRow && oldAccKey) {
    accRow = conn
      .execute("SELECT account_id, account_key, phone FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1", [oldAccKey])
      .fetchone();
    if (!accRow) {
      const pRows = conn
        .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'portal_profile' AND player_id LIKE 'acct:%'")
        .fetchall();
      for (const pr of pRows) {
        try {
          const parsed = JSON.parse(pr.data_json || "{}");
          if (String(parsed?.email || "").trim().toLowerCase() === oldAccKey) {
            const aid = String(pr.player_id || "").slice(5);
            accRow = conn
              .execute("SELECT account_id, account_key, phone FROM accounts WHERE account_id = ? LIMIT 1", [aid])
              .fetchone();
            if (accRow) break;
          }
        } catch {}
      }
    }
  }

  if (!accRow) {
    if (allowMissing) {
      return {
        ok: true,
        skipped: true,
        code: "ACCOUNT_NOT_ON_CLUSTER",
        message: "Tài khoản chưa có trên cụm này",
      };
    }
    throw new Error("Không tìm thấy tài khoản tương ứng trên cụm máy chủ này!");
  }

  const accountId = String(accRow.account_id || "");
  const prevAccountKey = String(accRow.account_key || "").trim();

  // Check duplicate account_key or portal_profile.email belonging to a DIFFERENT account
  const dupByKey = conn
    .execute("SELECT account_id FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1", [newEmail])
    .fetchone();
  if (dupByKey && String(dupByKey.account_id) !== accountId) {
    throw new Error("Email mới này đã được sử dụng cho tài khoản khác!");
  }
  const profRows = conn
    .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'portal_profile' AND player_id LIKE 'acct:%'")
    .fetchall();
  for (const pr of profRows) {
    const aid = String(pr.player_id || "").slice(5);
    if (!aid || aid === accountId) continue;
    try {
      const parsed = JSON.parse(pr.data_json || "{}");
      if (String(parsed?.email || "").trim().toLowerCase() === newEmail) {
        throw new Error("Email mới này đã liên kết với tài khoản khác!");
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes("liên kết với tài khoản khác")) throw e;
    }
  }

  const existingProf = mp.loadSharedState(conn, `acct:${accountId}`, "portal_profile", () => ({
    email: "",
    phone: "",
    updatedAt: 0,
  }));
  const keepPhone = String(accRow.phone || existingProf?.phone || "").trim();
  const updatedAt = nowTs();

  if (revokeSessions) {
    conn.execute("UPDATE accounts SET account_key = ?, handoff_token = '' WHERE account_id = ?", [newEmail, accountId]);
  } else {
    conn.execute("UPDATE accounts SET account_key = ? WHERE account_id = ?", [newEmail, accountId]);
  }
  mp.saveSharedState(conn, `acct:${accountId}`, "portal_profile", {
    email: newEmail,
    phone: keepPhone,
    updatedAt,
  });

  let revokedSessions = 0;
  if (revokeSessions) {
    const sessCntRow = conn
      .execute("SELECT COUNT(*) AS cnt FROM sessions WHERE account_id = ?", [accountId])
      .fetchone();
    revokedSessions = mp.safeInt(sessCntRow?.cnt ?? sessCntRow?.[0], 0);
    conn.execute("DELETE FROM sessions WHERE account_id = ?", [accountId]);
  }

  if (!playerName) {
    const firstP = conn
      .execute("SELECT player_id, player_name FROM players WHERE account_id = ? LIMIT 1", [accountId])
      .fetchone();
    if (firstP) {
      resolvedPid = resolvedPid || String(firstP.player_id || "");
      playerName = String(firstP.player_name || firstP.player_id || accountId);
    }
  }

  return {
    ok: true,
    player_id: resolvedPid,
    player_name: playerName || accountId,
    account_id: accountId,
    old_account_key: prevAccountKey,
    account_key: newEmail,
    email: newEmail,
    revoked_sessions: revokedSessions,
  };
}

export function getPlayerSummaryAdmin(conn, playerId, runtimeInfo = {}) {
  const pid = String(playerId || "").trim();
  if (!pid) throw new Error("Thiếu player_id!");
  if (mp.isBotPlayerId(pid)) throw new Error("Không hỗ trợ xem tóm tắt Bot hệ thống!");
  if (mp.isHostedGuestPlayerId(pid)) throw new Error("Không tìm thấy người chơi!");

  const pRow = conn
    .execute(
      `SELECT p.*, a.account_key, a.phone, a.created_at AS acc_created_at, a.last_login_at AS acc_last_login_at
       FROM players p
       LEFT JOIN accounts a ON a.account_id = p.account_id
       WHERE p.player_id = ?`,
      [pid]
    )
    .fetchone();
  if (!pRow) throw new Error("Không tìm thấy người chơi!");

  const accountId = String(pRow.account_id || "");
  const serverId = mp.safeInt(pRow.server_id, 1);
  const banMap = getBannedPlayers(conn);
  const ban = banMap[pid] || null;
  const chatMod = getChatModeration(conn);
  const mute = (chatMod.muted || {})[pid] || null;

  const maxChRow = conn
    .execute("SELECT MAX(chapter_id) AS max_ch FROM player_chapters WHERE player_id = ?", [pid])
    .fetchone();
  const chapter_stars = conn
    .execute(
      `SELECT c.chapter_id, c.star_count AS chapter_stars,
              COALESCE((SELECT SUM(n.star_count) FROM player_battle_nodes n WHERE n.player_id = c.player_id AND n.mode = 'battle' AND n.chapter_id = c.chapter_id), 0) AS node_stars,
              (SELECT COUNT(*) FROM player_battle_nodes n WHERE n.player_id = c.player_id AND n.mode = 'battle' AND n.chapter_id = c.chapter_id AND n.flag = 2) AS cleared_nodes
       FROM player_chapters c WHERE c.player_id = ? ORDER BY c.chapter_id`,
      [pid]
    )
    .fetchall()
    .map((row) => {
      const chapter_stars = mp.safeInt(row.chapter_stars, 0);
      const node_stars = mp.safeInt(row.node_stars, 0);
      return {
        chapter_id: mp.safeInt(row.chapter_id, 0),
        chapter_stars,
        node_stars,
        cleared_nodes: mp.safeInt(row.cleared_nodes, 0),
        mismatch: chapter_stars !== node_stars,
      };
    });
  const battleNodes = conn
    .execute(
      "SELECT chapter_id, node_id, flag, star_count FROM player_battle_nodes WHERE player_id = ? AND mode = 'battle' ORDER BY chapter_id, node_id",
      [pid]
    )
    .fetchall();
  const nodesByChapter = new Map();
  for (const row of battleNodes) {
    const chapterId = mp.safeInt(row.chapter_id, 0);
    if (!nodesByChapter.has(chapterId)) {
      nodesByChapter.set(chapterId, { nodes: [], total_nodes: 0 });
    }
    const chapter = nodesByChapter.get(chapterId);
    chapter.total_nodes += 1;
    if (row.flag === 2 && row.star_count < 3) {
      chapter.nodes.push({
        idx: chapter.total_nodes,
        node_id: row.node_id,
        flag: row.flag,
        stars: row.star_count,
      });
    }
  }
  for (const c of chapter_stars) {
    const chapter = nodesByChapter.get(c.chapter_id);
    c.nodes = chapter ? chapter.nodes : [];
    c.total_nodes = chapter ? chapter.total_nodes : 0;
  }
  const heroCntRow = conn
    .execute("SELECT COUNT(*) AS cnt FROM player_heroes WHERE player_id = ?", [pid])
    .fetchone();
  const equipCntRow = conn
    .execute("SELECT COUNT(*) AS cnt FROM player_equips WHERE player_id = ?", [pid])
    .fetchone();
  const treasureCntRow = conn
    .execute("SELECT COUNT(*) AS cnt FROM player_treasures WHERE player_id = ?", [pid])
    .fetchone();
  const goodsCntRow = conn
    .execute("SELECT COUNT(*) AS cnt FROM player_goods WHERE player_id = ? AND num > 0", [pid])
    .fetchone();
  const sessCntRow = accountId
    ? conn.execute("SELECT COUNT(*) AS cnt FROM sessions WHERE account_id = ?", [accountId]).fetchone()
    : null;

  const siblings = accountId
    ? conn
        .execute(
          "SELECT player_id, player_name, server_id, lv, vip, fap FROM players WHERE account_id = ? ORDER BY server_id ASC",
          [accountId]
        )
        .fetchall()
        .filter((s) => String(s.player_name || "").trim() !== "")
        .map((s) => ({
          player_id: String(s.player_id || ""),
          player_name: String(s.player_name || ""),
          server_id: mp.safeInt(s.server_id, 1),
          lv: mp.safeInt(s.lv, 1),
          vip: mp.safeInt(s.vip, 0),
          fap: mp.safeInt(s.fap, 0),
        }))
    : [];

  const featMap = {};
  for (const r of conn
    .execute(
      "SELECT feature, data_json FROM player_feature_state WHERE player_id = ? AND feature IN ('gems','pet','zhenjue','v600_zhenjue','warfarespirit','player_charge_events')",
      [pid]
    )
    .fetchall()) {
    try {
      featMap[String(r.feature || r[0])] = JSON.parse(String(r.data_json || r[1] || "{}"));
    } catch {
      featMap[String(r.feature || r[0])] = {};
    }
  }

  let guildName = "";
  try {
    const reg = mp.loadGuildRegistry(conn, serverId);
    const guildsMap = reg?.guilds && typeof reg.guilds === "object" ? reg.guilds : {};
    for (const g of Object.values(guildsMap)) {
      if (!g || typeof g !== "object") continue;
      if (
        String(g.LeaderId || "") === pid ||
        (Array.isArray(g.Members) && g.Members.some((m) => String(m?.PlayerId || "") === pid))
      ) {
        guildName = String(g.Name || "").trim();
        break;
      }
    }
  } catch {
    guildName = "";
  }

  const slotRows = conn
    .execute(
      `SELECT s.slot_id, h.hero_model_id, h.lv, h.step
       FROM player_slots s
       JOIN player_heroes h ON h.id = s.hero_id
       WHERE s.player_id = ? AND s.hero_id != ''
       ORDER BY s.slot_id ASC
       LIMIT 6`,
      [pid]
    )
    .fetchall();
  const heroCatalogName = (modelId) => {
    const cfg = HERO_MODELS?.[modelId] || HERO_MODELS?.[String(modelId)];
    return String(cfg?.name || cfg?.Name || `Tướng #${modelId}`);
  };
  const formationHeroes = slotRows.map((sr) => {
    const mid = mp.safeInt(sr.hero_model_id, 0);
    return {
      slot_id: mp.safeInt(sr.slot_id, 0),
      model_id: mid,
      name: heroCatalogName(mid),
      lv: mp.safeInt(sr.lv, 1),
      step: mp.safeInt(sr.step, 0),
    };
  });

  const treasureModels = loadItems("TreasureModel.json") || {};
  const equippedTreasureIds = new Set(conn
    .execute("SELECT book_id, horse_id FROM player_slots WHERE player_id=?", [pid])
    .fetchall()
    .flatMap(({ book_id, horse_id }) => [book_id, horse_id])
    .filter((id) => id != null && id !== "")
    .map(String));
  const treasureList = conn
    .execute(
      "SELECT id, treasure_model_id, lv, step, exp, stack_num FROM player_treasures WHERE player_id=? ORDER BY lv DESC, step DESC LIMIT 400",
      [pid]
    )
    .fetchall()
    .map((row) => {
      const modelId = mp.safeInt(row.treasure_model_id, 0);
      const model = treasureModels[modelId];
      const stackNum = mp.safeInt(row.stack_num, 1);
      const expBase = isExpTreasureModelId(modelId)
        ? Number(EXP_TREASURE_BASE_EXP[modelId] || 0)
        : 0;
      const stack =
        expBase > 0
          ? Math.floor(
              (Math.max(1, stackNum) * (expBase + Math.max(0, mp.safeInt(row.exp, 0)))) /
                expBase
            )
          : stackNum;
      return {
        id: row.id,
        model_id: modelId,
        name: String(model?.name || model?.Name || `#${modelId}`),
        lv: mp.safeInt(row.lv, 1),
        step: mp.safeInt(row.step, 0),
        stack,
        equipped: equippedTreasureIds.has(String(row.id)),
      };
    });

  const gemArr = Array.isArray(featMap.gems?.GemInfo) ? featMap.gems.GemInfo : [];
  const petArr = Array.isArray(featMap.pet?.Pets) ? featMap.pet.Pets : [];
  const zhenjueArr = Array.isArray(featMap.v600_zhenjue?.Items)
    ? featMap.v600_zhenjue.Items
    : Array.isArray(featMap.zhenjue?.Items) ? featMap.zhenjue.Items : [];

  function nameOfModel(file, id) {
    return String(loadItems(file)?.[id]?.name || `#${id}`);
  }

  const mapFeatureInventory = (items, file) => items.slice(0, 300).map((item) => {
    const modelId = item?.ModelId ?? item?.GemModelId ?? item?.PetModelId ?? item?.WarfarespiritModelId ?? 0;
    return {
      model_id: modelId,
      name: nameOfModel(file, modelId),
      lv: item?.Lv ?? 0,
      num: item?.Num ?? 1,
    };
  });
  const wsArr = Array.isArray(featMap.warfarespirit?.Items) ? featMap.warfarespirit.Items : [];

  const onlineSet = runtimeInfo?.onlinePlayerIds instanceof Set ? runtimeInfo.onlinePlayerIds : null;
  const lastSeenMap = runtimeInfo?.lastSeenMap instanceof Map ? runtimeInfo.lastSeenMap : null;
  const dbLastLogin = Math.max(mp.safeInt(pRow.last_login_time, 0), mp.safeInt(pRow.acc_last_login_at, 0));
  const memLastSeen = lastSeenMap ? mp.safeInt(lastSeenMap.get(pid), 0) : 0;
  const isOnline = Boolean(onlineSet && onlineSet.has(pid));
  const serverNow = mp.safeInt(runtimeInfo?.nowSec ?? runtimeInfo?.serverNow, nowTs());
  const lastSeenAt = isOnline ? serverNow : Math.max(dbLastLogin, memLastSeen);

  const portalProf = accountId
    ? mp.loadSharedState(conn, `acct:${accountId}`, "portal_profile", () => ({ email: "", phone: "" }))
    : { email: "", phone: "" };

  return {
    player_id: pid,
    player_name: String(pRow.player_name || ""),
    server_id: serverId,
    account_id: accountId,
    account_key: String(pRow.account_key || ""),
    portal_email: String(portalProf?.email || ""),
    phone: String(pRow.phone || portalProf?.phone || ""),
    created_at: mp.safeInt(pRow.acc_created_at, 0),
    last_login_at: dbLastLogin,
    is_online: isOnline,
    last_seen_at: lastSeenAt,
    active_sessions: mp.safeInt(sessCntRow?.cnt ?? sessCntRow?.[0], 0),
    sibling_characters: siblings,
    guild_name: guildName,
    intro: String(mp.loadSharedState(conn, pid, "profile", () => null)?.Intro || ""),
    lv: mp.safeInt(pRow.lv, 1),
    vip: mp.safeInt(pRow.vip, 0),
    vip_exp: vipProgressVnd(featMap.player_charge_events, pRow.vip),
    fap: mp.safeInt(pRow.fap, 0),
    max_chapter: Math.max(1, mp.safeInt(maxChRow?.max_ch ?? maxChRow?.[0], 11) - 10),
    star_count: mp.safeInt(pRow.star_count, 0),
    chapter_stars,
    diamond: mp.safeInt(pRow.diamond, 0),
    gold: mp.safeInt(pRow.gold, 0),
    hero_exp: mp.safeInt(pRow.hero_exp, 0),
    hero_coin: mp.safeInt(pRow.hero_coin, 0),
    pvp_coin: mp.safeInt(pRow.pvp_coin, 0),
    vit: mp.safeInt(pRow.vit, 0),
    sta: mp.safeInt(pRow.sta, 0),
    counts: {
      heroes: mp.safeInt(heroCntRow?.cnt ?? heroCntRow?.[0], 0),
      equips: mp.safeInt(equipCntRow?.cnt ?? equipCntRow?.[0], 0),
      treasures: mp.safeInt(treasureCntRow?.cnt ?? treasureCntRow?.[0], 0),
      goods: mp.safeInt(goodsCntRow?.cnt ?? goodsCntRow?.[0], 0),
      gems: gemArr.length,
      pets: petArr.length,
      zhenjues: zhenjueArr.length,
      warfarespirit: wsArr.length,
    },
    formation_heroes: formationHeroes,
    treasure_list: treasureList,
    inventory_lists: {
      heroes: conn
        .execute("SELECT hero_model_id, lv, step, stack_num FROM player_heroes WHERE player_id=? ORDER BY lv DESC, step DESC LIMIT 400", [pid])
        .fetchall()
        .map(({ hero_model_id, lv, step, stack_num }) => ({
          name: nameOfModel("HeroModel.json", hero_model_id),
          lv,
          step,
          stack: stack_num,
        })),
      equips: conn
        .execute("SELECT equip_model_id, lv, step, stack_num FROM player_equips WHERE player_id=? ORDER BY lv DESC LIMIT 400", [pid])
        .fetchall()
        .map(({ equip_model_id, lv, step, stack_num }) => ({
          name: nameOfModel("EquipModel.json", equip_model_id),
          lv,
          step,
          stack: stack_num,
        })),
      goods: conn
        .execute("SELECT goods_model_id, category, num FROM player_goods WHERE player_id=? AND num>0 ORDER BY category, goods_model_id LIMIT 600", [pid])
        .fetchall()
        .map(({ goods_model_id, category, num }) => ({
          name: nameOfModel("GoodsModel.json", goods_model_id),
          category,
          num,
        })),
      gems: mapFeatureInventory(gemArr, "GoodsModel.json"),
      pets: mapFeatureInventory(petArr, "PetModel.json"),
      zhenjues: mapFeatureInventory(zhenjueArr, "ZhenjueModel.json"),
      warfare: mapFeatureInventory(wsArr, "WarfarespiritModel.json"),
    },
    banned: Boolean(ban),
    ban_reason: ban?.reason || "",
    chat_muted: Boolean(mute),
    chat_mute_until: mute ? mp.safeInt(mute.untilTs, 0) : null,
    chat_mute_reason: mute?.reason || "",
  };
}

export function cleanupUnnamedAccounts(conn, keepAccountIds = null) {
  const cutoff = nowTs() - 86400;
  const rows = conn
    .execute(
      `SELECT player_id, account_id FROM players
       WHERE TRIM(COALESCE(player_name, '')) = '' AND COALESCE(last_login_time, 0) < ?`,
      [cutoff]
    )
    .fetchall();

  const targets = rows.filter((r) => {
    const pid = String(r.player_id || "");
    return pid && !mp.isBotPlayerId(pid);
  });

  if (targets.length === 0) {
    return { deletedPlayers: 0, deletedAccounts: 0 };
  }

  const playerTables = [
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

  const candidateAccounts = new Set();
  for (const r of targets) {
    const pid = String(r.player_id || "");
    const accId = String(r.account_id || "");
    if (accId) candidateAccounts.add(accId);
    for (const tbl of playerTables) {
      conn.execute(`DELETE FROM "${tbl}" WHERE player_id = ?`, [pid]);
    }
    conn.execute("DELETE FROM player_feature_state WHERE player_id = ?", [`__inbox_${pid}__`]);
  }

  let deletedAccounts = 0;
  for (const accId of candidateAccounts) {
    if (keepAccountIds && keepAccountIds.has(accId)) continue;
    const rem = conn
      .execute("SELECT COUNT(*) AS cnt FROM players WHERE account_id = ?", [accId])
      .fetchone();
    const cnt = Number(rem?.cnt ?? rem?.[0] ?? 0);
    if (cnt === 0) {
      conn.execute("DELETE FROM accounts WHERE account_id = ?", [accId]);
      deletedAccounts += 1;
    }
  }

  return { deletedPlayers: targets.length, deletedAccounts };
}

export function listRealPlayers(conn, search = "", runtimeInfo = {}, opts = {}) {
  const q = String(search || "").trim().toLowerCase();
  const onlineSet = runtimeInfo?.onlinePlayerIds instanceof Set ? runtimeInfo.onlinePlayerIds : null;
  const lastSeenMap = runtimeInfo?.lastSeenMap instanceof Map ? runtimeInfo.lastSeenMap : null;
  const serverNow = mp.safeInt(runtimeInfo?.nowSec ?? runtimeInfo?.serverNow, nowTs());
  const rawLimit = mp.safeInt(opts?.limit ?? runtimeInfo?.limit, 500);
  const limit = rawLimit > 0 ? Math.min(2000, rawLimit) : 500;
  const offset = Math.max(0, mp.safeInt(opts?.offset ?? runtimeInfo?.offset, 0));

  const banMap = getBannedPlayers(conn);
  const chatMod = getChatModeration(conn);
  const mutedMap = chatMod.muted || {};

  const whereClauses = [
    "TRIM(COALESCE(p.player_name, '')) != ''",
    `NOT (
      p.player_id = ''
      OR (p.player_id GLOB '9*' AND LENGTH(p.player_id) = 8)
      OR p.player_id = '00000000-0000-4000-8000-000000010001'
      OR p.player_id LIKE 'npc\\_%' ESCAPE '\\'
      OR p.player_id LIKE 'gddh\\_npc\\_%' ESCAPE '\\'
      OR p.player_id LIKE '25000000-0000-0000-0000-%'
      OR p.player_id LIKE 'bot-%'
      OR p.player_id LIKE 'bot\\_%' ESCAPE '\\'
    )`,
  ];
  const params = [];
  if (q) {
    const escaped = q.replace(/[\\%_]/g, (m) => `\\${m}`);
    const likePattern = `%${escaped}%`;
    whereClauses.push(
      "(LOWER(p.player_name) LIKE ? ESCAPE '\\' OR LOWER(p.player_id) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(a.account_key, '')) LIKE ? ESCAPE '\\')",
    );
    params.push(likePattern, likePattern, likePattern);
  }
  params.push(limit, offset);

  const rows = conn
    .execute(
      `SELECT p.player_id, p.account_id, p.player_name, p.server_id, p.lv, p.exp, p.vip, p.fap, p.diamond, p.gold,
              p.credit, p.hero_exp, p.hero_coin, p.pvp_coin, p.vit, p.sta, p.star_count, p.last_login_time,
              a.account_key, a.created_at AS acc_created_at, a.last_login_at AS acc_last_login_at
       FROM players p
       LEFT JOIN accounts a ON a.account_id = p.account_id
       WHERE ${whereClauses.join(" AND ")}
       ORDER BY p.fap DESC, p.lv DESC
       LIMIT ? OFFSET ?`,
      params,
    )
    .fetchall();

  const filteredRows = [];
  const pids = [];
  for (const r of rows) {
    const pid = String(r.player_id || "");
    if (mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid)) continue;
    const name = String(r.player_name || "").trim();
    if (!name) continue;
    filteredRows.push(r);
    pids.push(pid);
  }

  // Batched GROUP BY lookups ONLY for the returned real player IDs (eliminates 3xN correlated subqueries)
  const maxChMap = new Map();
  const heroCntMap = new Map();
  const equipCntMap = new Map();
  for (let i = 0; i < pids.length; i += 400) {
    const chunk = pids.slice(i, i + 400);
    const ph = chunk.map(() => "?").join(",");
    for (const cr of conn.execute(
      `SELECT player_id, MAX(chapter_id) AS max_ch FROM player_chapters WHERE player_id IN (${ph}) GROUP BY player_id`,
      chunk,
    ).fetchall()) {
      maxChMap.set(String(cr.player_id), mp.safeInt(cr.max_ch, 11));
    }
    for (const hr of conn.execute(
      `SELECT player_id, COUNT(*) AS cnt FROM player_heroes WHERE player_id IN (${ph}) GROUP BY player_id`,
      chunk,
    ).fetchall()) {
      heroCntMap.set(String(hr.player_id), mp.safeInt(hr.cnt, 0));
    }
    for (const er of conn.execute(
      `SELECT player_id, COUNT(*) AS cnt FROM player_equips WHERE player_id IN (${ph}) GROUP BY player_id`,
      chunk,
    ).fetchall()) {
      equipCntMap.set(String(er.player_id), mp.safeInt(er.cnt, 0));
    }
  }

  const out = [];
  for (const r of filteredRows) {
    const pid = String(r.player_id || "");
    const name = String(r.player_name || "").trim();
    const accKey = String(r.account_key || "").trim();
    const ban = banMap[pid] || null;
    const mute = mutedMap[pid] || null;
    const dbLastLogin = Math.max(mp.safeInt(r.last_login_time, 0), mp.safeInt(r.acc_last_login_at, 0));
    const memLastSeen = lastSeenMap ? mp.safeInt(lastSeenMap.get(pid), 0) : 0;
    const isOnline = Boolean(onlineSet && onlineSet.has(pid));
    const lastSeenAt = isOnline ? serverNow : Math.max(dbLastLogin, memLastSeen);
    out.push({
      player_id: pid,
      account_id: String(r.account_id || ""),
      account_key: accKey,
      player_name: name,
      server_id: mp.safeInt(r.server_id, 1),
      lv: mp.safeInt(r.lv, 1),
      exp: Math.max(0, Math.trunc(Number(r.exp || 0))),
      vip: mp.safeInt(r.vip, 0),
      fap: mp.safeInt(r.fap, 0),
      diamond: mp.safeInt(r.diamond, 0),
      gold: mp.safeInt(r.gold, 0),
      credit: mp.safeInt(r.credit, 0),
      hero_exp: mp.safeInt(r.hero_exp, 0),
      hero_coin: mp.safeInt(r.hero_coin, 0),
      pvp_coin: mp.safeInt(r.pvp_coin, 0),
      vit: mp.safeInt(r.vit, 0),
      sta: mp.safeInt(r.sta, 0),
      star_count: mp.safeInt(r.star_count, 0),
      max_chapter: Math.max(1, (maxChMap.get(pid) ?? 11) - 10),
      hero_count: heroCntMap.get(pid) ?? 0,
      equip_count: equipCntMap.get(pid) ?? 0,
      created_at: mp.safeInt(r.acc_created_at, 0),
      last_login_at: dbLastLogin,
      is_online: isOnline,
      last_seen_at: lastSeenAt,
      banned: Boolean(ban),
      ban_reason: ban?.reason || "",
      chat_muted: Boolean(mute),
      chat_mute_until: mute ? mp.safeInt(mute.untilTs, 0) : null,
      chat_mute_reason: mute?.reason || "",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Catalog Search (Heroes, Goods, Equips, Treasures from CONFIG_BUNDLE)
// ---------------------------------------------------------------------------

const _catalogCacheByKind = new Map();

export function searchCatalog(kind = "all", query = "", limit = 500) {
  const rawQ = String(query || "").trim();
  const qNorm = normText(rawQ);
  const k = String(kind || "all").toLowerCase();
  const isHeroDebrisRow = (row, id) => {
    const t = mp.safeInt(row.typeID, 0);
    return t === 1501 || (id >= 15010000 && id < 15020000);
  };
  const isZhenjueDebrisRow = (row, id) => {
    const t = mp.safeInt(row.typeID, 0);
    return t === 1505 || t === 1506 || (id >= 15050000 && id < 15070000);
  };
  const isPetDebrisRow = (row, id) => {
    const t = mp.safeInt(row.typeID, 0);
    return t === 1507 || (id >= 15070000 && id < 15080000);
  };
  const isDemonDebrisRow = (row, id) => {
    const t = mp.safeInt(row.typeID, 0);
    return t === 1508 || (id >= 15080000 && id < 15090000);
  };
  const GIFT_BOX_TYPES = new Set([1601, 1602, 1603, 1606, 1607, 1608]);
  const isGiftBoxRow = (row) => GIFT_BOX_TYPES.has(mp.safeInt(row.typeID, 0));
  const isGemRow = (row) => mp.safeInt(row.typeID, 0) === 1604;
  const isPropRow = (row) => mp.safeInt(row.typeID, 0) === 1605;
  const isPetSkillRow = (row) => mp.safeInt(row.typeID, 0) === 1614;
  const isBarrierRow = (row) => mp.safeInt(row.typeID, 0) === 1615;
  const isAnyDebrisRow = (row, id) =>
    isHeroDebrisRow(row, id) || isZhenjueDebrisRow(row, id) || isPetDebrisRow(row, id) || isDemonDebrisRow(row, id);

  const map = {
    // 1. Trang bị (chia 4 loại)
    equip_weapon: { lua: "EquipModel.lua", file: "EquipModel.json", rts: 1301, badge: "Vũ Khí", icon: "⚔️", priority: 2, filter: (row) => mp.safeInt(row.typeID, 0) === 1301 },
    equip_helmet: { lua: "EquipModel.lua", file: "EquipModel.json", rts: 1302, badge: "Mũ / Nón", icon: "🪖", priority: 2, filter: (row) => mp.safeInt(row.typeID, 0) === 1302 },
    equip_armor: { lua: "EquipModel.lua", file: "EquipModel.json", rts: 1303, badge: "Áo Giáp", icon: "🛡️", priority: 2, filter: (row) => mp.safeInt(row.typeID, 0) === 1303 },
    equip_accessory: { lua: "EquipModel.lua", file: "EquipModel.json", rts: 1304, badge: "Dây Chuyền", icon: "📿", priority: 2, filter: (row) => mp.safeInt(row.typeID, 0) === 1304 },
    // 2. Bảo vật (chia 2 loại)
    treasure_book: { lua: "TreasureModel.lua", file: "TreasureModel.json", rts: 1401, badge: "Sách Bảo Vật", icon: "📜", priority: 2, filter: (row) => mp.safeInt(row.typeID, 0) === 1401 },
    treasure_mount: { lua: "TreasureModel.lua", file: "TreasureModel.json", rts: 1402, badge: "Thú Cưỡi", icon: "🐎", priority: 2, filter: (row) => mp.safeInt(row.typeID, 0) === 1402 },
    // 3. Tướng, Sủng vật, Yêu Hồn
    hero: { lua: "HeroModel.lua", file: "HeroModel.json", rts: 1201, badge: "Tướng", icon: "🦸", priority: 1, filter: (row) => mp.safeInt(row.specialType, 0) === 0 },
    pet: { lua: "PetModel.lua", file: null, rts: 2401, badge: "Sủng Vật", icon: "🐾", priority: 2 },
    zhenjue: { lua: "ZhenjueModel.lua", file: null, rts: 1801, badge: "Yêu Hồn", icon: "🔮", priority: 2 },
    // 4. Thời trang & Yêu hóa
    fashion: { lua: "FashionModel.lua", file: null, rts: 1901, badge: "Thời Trang", icon: "👘", priority: 3 },
    demon_fashion: { lua: "DemonFashionModel.lua", file: null, rts: 2901, badge: "Yêu Hóa", icon: "👹", priority: 3 },
    // 5. Thần Ấn, Thần Vực, Chuyển Sinh
    godindia_big: { lua: "GodindiaBigModel.lua", file: null, rts: 3000, badge: "Đại Thần Ấn", icon: "🔱", priority: 3 },
    godindia_small: { lua: "GodindiaSmallModel.lua", file: null, rts: 3001, badge: "Tiểu Thần Ấn", icon: "💠", priority: 3 },
    chip: { lua: "GoddomainChipModel.lua", file: null, rts: 2801, badge: "Yêu Đan", icon: "💎", priority: 3 },
    warfarespirit: { lua: "WarfarespiritModel.lua", file: null, rts: 2502, badge: "Linh Châu (Kết Giới)", icon: "🔮", priority: 3 },
    gem: { lua: "GemModel.lua", file: null, rts: 2000, badge: "Bảo Thạch", icon: "💠", priority: 3 },
    reborn_goods: { lua: "RebornGoodsModel.lua", file: null, rts: 2701, badge: "VL Chuyển Sinh", icon: "🎎", priority: 3 },
    // 6. Mảnh ghép (5 loại)
    hero_debris: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1501, badge: "Mảnh Tướng", icon: "🧩", priority: 4, filter: isHeroDebrisRow },
    treasure_debris: { lua: null, file: "TreasureDebrisModel.json", rts: 1503, badge: "Mảnh Bảo Vật", icon: "🧩", priority: 4 },
    zhenjue_debris: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1505, badge: "Mảnh Yêu Hồn", icon: "🔮", priority: 4, filter: isZhenjueDebrisRow },
    pet_debris: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1507, badge: "Mảnh Sủng Vật", icon: "🐾", priority: 4, filter: isPetDebrisRow },
    demon_debris: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1508, badge: "Mảnh Yêu Hóa", icon: "👹", priority: 4, filter: isDemonDebrisRow },
    // 7. Rương & Vật phẩm (chia 5 nhóm rõ ràng)
    gift_box: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1602, badge: "Rương / Gói Quà", icon: "🎁", priority: 4, filter: isGiftBoxRow },
    goods_prop: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1605, badge: "Đạo Cụ", icon: "🎒", priority: 4, filter: isPropRow },
    goods_gem: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1604, badge: "Ngọc", icon: "💠", priority: 5, filter: isGemRow },
    goods_barrier: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1615, badge: "Kết Giới", icon: "🔰", priority: 5, filter: isBarrierRow },
    goods_pet_skill: { lua: "GoodsModel.lua", file: "GoodsModel.json", rts: 1614, badge: "Sách KN Pet", icon: "📘", priority: 6, filter: isPetSkillRow },
    goods_other: {
      lua: "GoodsModel.lua",
      file: "GoodsModel.json",
      rts: 1605,
      badge: "Vật Phẩm",
      icon: "🎒",
      priority: 6,
      filter: (row, id) =>
        !isAnyDebrisRow(row, id) &&
        !isGiftBoxRow(row) &&
        !isPropRow(row) &&
        !isGemRow(row) &&
        !isBarrierRow(row) &&
        !isPetSkillRow(row),
    },
  };

  const getKindEntries = (kindKey, spec) => {
    let cached = _catalogCacheByKind.get(kindKey);
    if (cached) return cached;
    cached = [];
    const list = loadCatalogRows(spec.lua, spec.file);
    const bNorm = normText(spec.badge || "");
    const basePri = Math.max(0, 8 - spec.priority) * 5;
    for (const row of list) {
      if (!row || typeof row !== "object") continue;
      const id = mp.safeInt(row.ID ?? row.Id ?? row.id, 0);
      if (id <= 0) continue;
      if (spec.filter && !spec.filter(row, id)) continue;
      const name = String(row.name || row.Name || `#${id}`).trim();
      const rowTypeId = mp.safeInt(row.typeID, 0);
      const rts =
        spec.rts === 2401 || spec.rts === 1801 || spec.rts === 1901 || spec.rts === 2000 || spec.rts === 2502 || spec.rts === 2801 || spec.rts === 2901 || spec.rts === 3000 || spec.rts === 3001
          ? spec.rts
          : rowTypeId || spec.rts;
      const quality = mp.safeInt(row.quality ?? row.colorLV ?? row.valueLv, 0);
      const badge = kindKey === "goods_pet_skill" && !petSkillByBook(id) ? "Sách thú cũ (không học được)" : spec.badge;
      cached.push({
        idStr: String(id),
        nNorm: normText(name),
        bNorm: normText(badge || ""),
        baseScore: quality + basePri,
        item: {
          id,
          name,
          rts,
          quality,
          kind: kindKey,
          badge,
          icon: spec.icon,
          iconUrl: resolveCatalogIconUrl(kindKey, row, id),
          desc: resolveCatalogDesc(kindKey, row),
        },
      });
    }
    _catalogCacheByKind.set(kindKey, cached);
    return cached;
  };

  const groups = {
    equip: ["equip_weapon", "equip_helmet", "equip_armor", "equip_accessory"],
    treasure: ["treasure_book", "treasure_mount"],
    fashion_all: ["fashion", "demon_fashion"],
    godindia: ["godindia_big", "godindia_small"],
    god_system: ["godindia_big", "godindia_small", "chip", "reborn_goods"],
    debris: ["hero_debris", "treasure_debris", "zhenjue_debris", "pet_debris", "demon_debris"],
    goods: ["gift_box", "goods_prop", "goods_gem", "goods_barrier", "goods_pet_skill", "goods_other"],
  };

  let targets;
  if (k === "all") {
    targets = Object.entries(map);
  } else if (Object.hasOwn(groups, k)) {
    targets = groups[k].map((sub) => [sub, map[sub]]);
  } else {
    targets = Object.hasOwn(map, k) ? [[k, map[k]]] : [];
  }
  const scored = [];

  if (k === "all" || k === "currency") {
    for (const c of CURRENCY_CATALOG) {
      const n = normText(c.name);
      const dNorm = normText(c.desc || "");
      if (qNorm && !n.includes(qNorm) && !dNorm.includes(qNorm) && !String(c.rts).includes(rawQ)) continue;
      const score = !qNorm ? 100 + c.quality : n === qNorm ? 1000 : n.startsWith(qNorm) ? 600 : 250;
      scored.push({
        score,
        item: {
          id: 0,
          name: c.name,
          rts: c.rts,
          quality: c.quality,
          kind: "currency",
          badge: c.badge,
          icon: "💎",
          iconUrl: c.iconUrl,
          desc: c.desc,
        },
      });
    }
  }

  for (const [kindKey, spec] of targets) {
    const entries = getKindEntries(kindKey, spec);
    for (const e of entries) {
      if (qNorm && !e.nNorm.includes(qNorm) && !e.bNorm.includes(qNorm) && !e.idStr.includes(rawQ)) continue;
      let score = e.baseScore;
      if (qNorm) {
        if (e.nNorm === qNorm) score += 1000;
        else if (e.nNorm.startsWith(qNorm)) score += 500;
        else if (e.nNorm.includes(qNorm)) score += 200;
        else score += 50;
      }
      scored.push({ score, item: e.item });
    }
  }

  scored.sort((a, b) => b.score - a.score || b.item.quality - a.item.quality || a.item.id - b.item.id);
  return scored.slice(0, limit).map((s) => s.item);
}

export function getAdminCatalog(kind = "all", query = "", limit = 500) {
  return searchCatalog(kind, query, limit);
}

export function getAdminDashboard(conn, runtimeInfo = {}) {
  const players = listRealPlayers(conn, "", runtimeInfo);
  const onlineSet = runtimeInfo.onlinePlayerIds instanceof Set ? runtimeInfo.onlinePlayerIds : null;
  let totalPlayers = 0;
  let s1Players = 0;
  let s2Players = 0;
  let onlinePlayers = 0;
  const statRows = conn.execute(
    `SELECT player_id, player_name, server_id FROM players
     WHERE TRIM(COALESCE(player_name, '')) != ''
       AND NOT (
         player_id = ''
         OR (player_id GLOB '9*' AND LENGTH(player_id) = 8)
         OR player_id = '00000000-0000-4000-8000-000000010001'
         OR player_id LIKE 'npc\\_%' ESCAPE '\\'
         OR player_id LIKE 'gddh\\_npc\\_%' ESCAPE '\\'
         OR player_id LIKE '25000000-0000-0000-0000-%'
         OR player_id LIKE 'bot-%'
         OR player_id LIKE 'bot\\_%' ESCAPE '\\'
       )`
  ).fetchall();
  for (const row of statRows) {
    const pid = String(row.player_id || "");
    if (mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid) || mp.isQaPlayerId(pid) || !String(row.player_name || "").trim()) continue;
    const serverId = mp.safeInt(row.server_id, 1);
    totalPlayers++;
    if (serverId === 1) s1Players++;
    if (serverId === 2) s2Players++;
    if (onlineSet?.has(pid)) onlinePlayers++;
  }
  const accountCntRow = conn.execute("SELECT COUNT(*) AS c FROM accounts").fetchone();
  const events = getAdminEvents(conn);
  const activeEvents = getActiveTimedActivityOpenInfo(conn);
  const notices = getAdminNotices(conn);
  const modules = getAdminModules(conn);
  const systemConfig = getSystemConfig(conn);
  const campaigns = getGlobalRewardCampaigns(conn);
  const giftcodes = getGiftCodes(conn);
  const servers = getAdminServers(conn);
  const auditLogs = getAuditLogs(conn, { limit: 80 });
  const chatModeration = getChatModeration(conn);
  const guilds = listGuildsAdmin(conn, "");
  const chargeData = getChargeOrdersAdmin(conn, { limit: 100 });

  return {
    stats: {
      totalAccounts: mp.safeInt(accountCntRow?.c ?? accountCntRow?.[0], 0),
      totalPlayers,
      s1Players,
      s2Players,
      onlineChat: mp.safeInt(runtimeInfo.chatOnline, 0),
      onlinePlayers,
      serverTime: mp.safeInt(runtimeInfo.serverNow, nowTs()),
      activeEventsCount: Object.values(activeEvents).reduce((s, arr) => s + arr.length, 0),
      totalEventsCount: events.length,
      noticesCount: notices.length,
      campaignsCount: campaigns.length,
      giftcodesCount: giftcodes.length,
      serversCount: servers.length,
      guildsCount: guilds.length,
      chargesCount: chargeData.summary.totalOrders,
      pendingChargesCount: chargeData.summary.pendingCount,
      totalChargePoint: chargeData.summary.totalChargePoint,
      mutedCount: Object.keys(chatModeration.muted || {}).length,
      auditCount: auditLogs.length,
      dbMode: runtimeInfo.dbMode || "turso-do-ram",
      version: runtimeInfo.version || "r130",
    },
    currencies: CURRENCY_CATALOG,
    systemConfig,
    events,
    activeTimedActivityOpenInfo: activeEvents,
    eventPresets: EVENT_PRESETS,
    modules,
    notices,
    campaigns,
    giftcodes,
    players,
    servers,
    auditLogs,
    chatModeration,
    guilds,
    chargeOrders: chargeData.orders,
    chargeSummary: chargeData.summary,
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
    minVip: Math.min(30, Math.max(0, mp.safeInt(g?.minVip, 0))),
    usedCount: Math.max(0, mp.safeInt(g?.usedCount, 0)),
    usedBy: Array.isArray(g?.usedBy) ? g.usedBy.map((x) => String(x)) : [],
    startDate: String(g?.startDate || "").trim(),
    endDate: String(g?.endDate || "2099-12-31 23:59:59").trim(),
    enabled: g?.enabled !== false,
    showHome: g?.showHome === true,
  };
}

export function getGiftCodes(conn) {
  if (!conn) return defaultGiftCodes();
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", () => defaultGiftCodes());
  const list = Array.isArray(raw) ? raw : [];
  return list.map(normalizeGiftCodeItem).filter((g) => g.code);
}

export function saveGiftCodes(conn, list, opts = {}) {
  const prevById = new Map(getGiftCodes(conn).map((g) => [g.id, g]));
  const prevByCode = new Map(getGiftCodes(conn).map((g) => [g.code, g]));
  const allowOverwriteUsage = Boolean(opts?.allowOverwriteUsage);
  const normalized = (Array.isArray(list) ? list : [])
    .map((item, idx) => {
      const n = normalizeGiftCodeItem(item, idx);
      const old = prevById.get(n.id) || prevByCode.get(n.code);
      if (!allowOverwriteUsage) {
        n.usedBy = old ? [...old.usedBy] : [];
        n.usedCount = old ? old.usedCount : 0;
      } else if (old && n.usedBy.length === 0 && old.usedBy.length > 0) {
        n.usedBy = old.usedBy;
        n.usedCount = Math.max(n.usedCount, old.usedCount);
      }
      return n;
    })
    .filter((g) => g.code);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", normalized);
  return normalized;
}

function withAdminSavepoint(conn, run) {
  const execute = () => {
    conn.execute("SAVEPOINT admin_batch_write");
    try {
      const result = run();
      conn.execute("RELEASE SAVEPOINT admin_batch_write");
      return result;
    } catch (err) {
      conn.execute("ROLLBACK TO SAVEPOINT admin_batch_write");
      conn.execute("RELEASE SAVEPOINT admin_batch_write");
      throw err;
    }
  };
  return typeof conn.withWriteCheckpoint === "function" ? conn.withWriteCheckpoint(execute) : execute();
}

export function resetGiftCodeUsage(conn, idOrCode = "") {
  const target = String(idOrCode || "").trim();
  const list = getGiftCodes(conn);
  const matches = list.filter((gc) => !target || target === "ALL" || gc.id === target || gc.code === target.toUpperCase());
  if (matches.length === 0) return list;

  return withAdminSavepoint(conn, () => {
    let changed = false;
    for (const gc of matches) {
      conn.execute("DELETE FROM player_feature_state WHERE feature = ?", [`giftcode_claim:${gc.code}`]);
      if (gc.usedBy.length > 0 || gc.usedCount > 0) {
        gc.usedBy = [];
        gc.usedCount = 0;
        changed = true;
      }
    }
    if (changed) {
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", list);
    }
    return list;
  });
}

function toRewardGroups(list) {
  const playerAttrs = [];
  const goods = [];
  const treasureDebris = [];
  const rebornGoods = [];
  const equips = [];
  const heroes = [];
  const treasures = [];
  const pets = [];
  const gems = [];
  const warfareSpirits = [];
  const zhenjues = [];
  const fashions = [];
  const chips = [];
  const demonFashions = [];
  const godindiaBigs = [];
  const godindiaSmalls = [];
  for (const r of list || []) {
    const rts = mp.safeInt(r.ResourceTypeSub, 1111);
    const mid = mp.safeInt(r.ModelId ?? r.GoodsModelId, 0);
    const num = Math.min(9000000000000000, Math.max(1, mp.safeInt(r.Num ?? r.Count, 1)));
    if (rts < 1200 || rts === 2403 || rts === 2404 || rts === 2602 || rts === 2702) {
      playerAttrs.push({ ResourceTypeSub: rts, Num: num });
    } else if (rts === 1201) {
      heroes.push({ HeroModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts >= 1300 && rts < 1400) {
      equips.push({ EquipModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts >= 1400 && rts < 1500) {
      treasures.push({ TreasureModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 1503 || rts === 1504 || (mid >= 15030000 && mid < 15050000)) {
      treasureDebris.push({ TreasureDebrisModelId: mid, GoodsModelId: mid, ModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 1801) {
      zhenjues.push({ ModelId: mid, ZhenjueModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 1901) {
      fashions.push({ ModelId: mid, FashionModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 2000 || (mid >= 20000000 && mid < 20010000)) {
      gems.push({ ModelId: mid, GemModelId: mid, ResourceTypeSub: 2000, Num: num });
    } else if (rts === 2401) {
      pets.push({ ModelId: mid, PetModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 2502 || (mid >= 25020000 && mid < 25030000)) {
      warfareSpirits.push({ ModelId: mid, WarfarespiritModelId: mid, ResourceTypeSub: 2502, Num: num });
    } else if (rts === 2701 || (mid >= 27010000 && mid < 27020000)) {
      rebornGoods.push({ RebornGoodsModelId: mid, ModelId: mid, GoodsModelId: mid, ResourceTypeSub: 2701, Num: num });
    } else if (rts === 2801) {
      chips.push({ ModelId: mid, ChipModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 2901) {
      demonFashions.push({ ModelId: mid, DemonFashionModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 3000) {
      godindiaBigs.push({ ModelId: mid, ResourceTypeSub: rts, Num: num });
    } else if (rts === 3001) {
      godindiaSmalls.push({ ModelId: mid, ResourceTypeSub: rts, Num: num });
    } else {
      goods.push({ GoodsModelId: mid, ModelId: mid, ResourceTypeSub: rts, Num: num });
    }
  }
  const group = {};
  if (playerAttrs.length) group.PlayerAttr = playerAttrs;
  if (goods.length) group.Goods = goods;
  if (treasureDebris.length) group.TreasureDebris = treasureDebris;
  if (rebornGoods.length) group.RebornGoods = rebornGoods;
  if (equips.length) group.Equip = equips;
  if (heroes.length) group.Hero = heroes;
  if (treasures.length) group.Treasure = treasures;
  if (pets.length) group.Pet = pets;
  if (gems.length) group.Gem = gems;
  if (warfareSpirits.length) group.WarfarespiritInfo = warfareSpirits;
  if (zhenjues.length) group.Zhenjue = zhenjues;
  if (fashions.length) group.Fashion = fashions;
  if (chips.length) group.Chip = chips;
  if (demonFashions.length) group.DemonFashion = demonFashions;
  if (godindiaBigs.length) group.GodindiaBig = godindiaBigs;
  if (godindiaSmalls.length) group.GodindiaSmall = godindiaSmalls;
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
  if (gc.startDate) {
    const startTs = parseDateTimeToSec(gc.startDate);
    if (startTs > 0 && nowTs() < startTs) {
      return { ok: false, errCode: -8903, error: "Mã Giftcode chưa tới giờ sử dụng!" };
    }
  }
  const endTs = parseDateTimeToSec(gc.endDate);
  if (endTs > 0 && nowTs() > endTs) return { ok: false, errCode: -8903, error: "Mã Giftcode đã hết hạn!" };
  if (gc.maxUses > 0 && gc.usedCount >= gc.maxUses) return { ok: false, errCode: -8903, error: "Mã Giftcode đã hết lượt sử dụng!" };
  const pid = String(playerId);
  if (gc.usedBy.includes(pid)) return { ok: false, errCode: -8902, error: "Bạn đã sử dụng mã Giftcode này rồi!" };

  const minVip = Math.min(30, Math.max(0, mp.safeInt(gc.minVip, 0)));
  if (minVip > 0) {
    const row = conn.execute("SELECT vip FROM players WHERE player_id = ?", [pid]).fetchone();
    const playerVip = mp.safeInt(row?.vip, 0);
    if (playerVip < minVip) {
      return { ok: false, errCode: -1, error: `Mã này dành cho VIP ${minVip} trở lên. Bạn đang VIP ${playerVip}.` };
    }
  }

  if (!gc.rewards || gc.rewards.length === 0) return { ok: false, errCode: -8903, error: "Giftcode chưa cấu hình phần quà!" };

  const groups = toRewardGroups(gc.rewards);
  const bagCheck = check_bag_capacity_for_rewards(conn, pid, groups);
  if (!bagCheck.ok) {
    return { ok: false, errCode: -1, error: bagCheck.error };
  }
  // Universal Stack (Cách 3): all 9 entity kinds stack O(1) by ModelId, so only distinct-model explosion is capped
  const maxDistinctStacks = groups.reduce((mx, g) => Math.max(mx, maxNonStackableEntitiesInReward(g)), 0);
  if (maxDistinctStacks > MAX_ENTITIES_PER_KIND) {
    return {
      ok: false,
      errCode: -1,
      error: `Giftcode vượt quá giới hạn tối đa ${MAX_ENTITIES_PER_KIND} loại vật phẩm khác nhau mỗi nhóm!`,
    };
  }
  // Atomic PRIMARY KEY claim per (player, code) BEFORE granting rewards to eliminate race double-claim
  const claimFeature = `giftcode_claim:${code}`;
  const alreadyClaimed = conn.execute(
    "SELECT 1 FROM player_feature_state WHERE player_id = ? AND feature = ? LIMIT 1",
    [pid, claimFeature]
  ).fetchone();
  if (alreadyClaimed) {
    return { ok: false, errCode: -8902, error: "Bạn đã sử dụng mã Giftcode này rồi!" };
  }
  const claimCur = conn.execute(
    "INSERT OR IGNORE INTO player_feature_state (player_id, feature, data_json) VALUES (?, ?, ?)",
    [pid, claimFeature, JSON.stringify({ code, at: nowTs() })]
  );
  const claimedNew = claimCur && typeof claimCur.rowcount === "number" ? claimCur.rowcount : (claimCur && typeof claimCur.changes === "number" ? claimCur.changes : 1);
  if (claimedNew === 0) {
    return { ok: false, errCode: -8902, error: "Bạn đã sử dụng mã Giftcode này rồi!" };
  }
  const prevUsedCount = gc.usedCount;
  const prevUsedByLen = gc.usedBy.length;
  gc.usedCount += 1;
  gc.usedBy.push(pid);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", list);
  let avatar;
  try {
    avatar = grant_reward_list(conn, pid, groups, ctx);
  } catch (grantErr) {
    // Roll the claim back so a failed grant never burns the player's one-time code.
    try { conn.execute("DELETE FROM player_feature_state WHERE player_id = ? AND feature = ?", [pid, claimFeature]); } catch {}
    gc.usedCount = prevUsedCount;
    gc.usedBy.length = prevUsedByLen;
    try { mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_giftcodes", list); } catch {}
    throw grantErr;
  }
  const displayGroups = hydrate_reward_groups(groups, avatar);
  return { ok: true, giftcode: gc, groups, displayGroups, avatar };
}

// ---------------------------------------------------------------------------
// Time Helper (UTC+7 Vietnam Time)
// ---------------------------------------------------------------------------

export function formatVietnamTime(tsSec = null) {
  const sec = tsSec !== null && tsSec !== undefined && Number.isFinite(Number(tsSec))
    ? Math.trunc(Number(tsSec))
    : nowTs();
  const d = new Date((sec + 7 * 3600) * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

// ---------------------------------------------------------------------------
// 1. Server Manager (admin_servers)
// ---------------------------------------------------------------------------

export const DEFAULT_SERVERS = Object.freeze([
  {
    id: 1,
    name: "S1 - Khuyển Dạ Xoa",
    status: "hot",
    maintenance: false,
    maintenanceMsg: "Máy chủ S1 đang bảo trì nâng cấp, vui lòng quay lại sau ít phút!",
    openTime: "2025-01-01 00:00:00",
  },
  {
    id: 2,
    name: "S2 - Sát Sinh Hoàn",
    status: "new",
    maintenance: false,
    maintenanceMsg: "Máy chủ S2 đang bảo trì nâng cấp, vui lòng quay lại sau ít phút!",
    openTime: "2025-01-01 00:00:00",
  },
]);

const VALID_SERVER_STATUSES = new Set(["new", "hot", "normal", "maintenance"]);

function cloneDefaultServers() {
  return DEFAULT_SERVERS.map((s) => ({ ...s, hidden: false }));
}

function normalizeServerEntry(raw, fallbackId = 1) {
  const id = Math.max(1, mp.safeInt(raw?.id ?? raw?.ServerID, fallbackId));
  const rawStatus = String(raw?.status || "").trim().toLowerCase();
  let status = VALID_SERVER_STATUSES.has(rawStatus) ? rawStatus : "normal";
  if (!rawStatus && raw?.ServerHeat !== undefined) {
    const heat = mp.safeInt(raw.ServerHeat, 1);
    const state = mp.safeInt(raw.ServerState, 1);
    if (state === 2) status = "maintenance";
    else if (heat === 3) status = "hot";
    else if (heat === 2) status = "new";
    else status = "normal";
  }
  const maintenance =
    raw?.maintenance !== undefined
      ? Boolean(raw.maintenance) || status === "maintenance"
      : status === "maintenance";
  const defaultName = `S${id} - Máy Chủ ${id}`;
  const name = String(raw?.name ?? raw?.ServerName ?? defaultName).trim().slice(0, 80) || defaultName;
  const maintenanceMsg =
    String(
      raw?.maintenanceMsg ??
        `Máy chủ S${id} đang bảo trì nâng cấp, vui lòng quay lại sau ít phút!`
    )
      .trim()
      .slice(0, 300) || `Máy chủ S${id} đang bảo trì nâng cấp, vui lòng quay lại sau ít phút!`;
  const openTime = String(raw?.openTime || formatVietnamTime(nowTs())).trim().slice(0, 32);
  const rawApiUrl = String(raw?.apiUrl ?? raw?.ApiUrl ?? raw?.serverUrl ?? raw?.ServerUrl ?? "").trim();
  const apiUrl = /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(rawApiUrl)
    ? rawApiUrl.replace(/\/+$/, "").slice(0, 200)
    : "";
  return {
    id,
    name,
    status,
    maintenance,
    maintenanceMsg,
    openTime,
    apiUrl,
    hidden: Boolean(raw?.hidden),
  };
}

function normalizeServerList(rawList, fallbackList = null) {
  const arr = Array.isArray(rawList)
    ? rawList
    : Array.isArray(rawList?.list)
      ? rawList.list
      : [];
  const byId = new Map();
  arr.forEach((item, idx) => {
    if (!item || typeof item !== "object") return;
    const norm = normalizeServerEntry(item, idx + 1);
    byId.set(norm.id, norm);
  });
  if (!byId.has(1)) {
    const fallbackS1 =
      (Array.isArray(fallbackList) && fallbackList.find((s) => mp.safeInt(s?.id, 0) === 1)) ||
      DEFAULT_SERVERS[0];
    byId.set(1, normalizeServerEntry(fallbackS1, 1));
  }
  const list = Array.from(byId.values()).sort((a, b) => a.id - b.id);
  if (list.every((s) => s.hidden)) list[0].hidden = false;
  return list;
}

export function getAdminServers(conn) {
  if (!conn) return cloneDefaultServers();
  const cKey = _globalFeatureCacheKey("admin_servers");
  if (_adminReadCache.servers.key === cKey && Array.isArray(_adminReadCache.servers.value)) {
    return _adminReadCache.servers.value;
  }
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_servers", () => ({
    list: cloneDefaultServers(),
  }));
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.list) ? raw.list : null;
  const normalized = !list || list.length === 0 ? cloneDefaultServers() : normalizeServerList(list, DEFAULT_SERVERS);
  _adminReadCache.servers = { key: cKey, value: normalized };
  return normalized;
}

export function saveAdminServers(conn, list) {
  const existing = getAdminServers(conn);
  const clean = normalizeServerList(list, existing);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_servers", { list: clean });
  return clean;
}

export function formatServersForClient(serverList) {
  const list = normalizeServerList(serverList, DEFAULT_SERVERS).filter((s) => !s.hidden);
  return list.map((s) => {
    const isMaint = Boolean(s.maintenance) || s.status === "maintenance";
    // StartGameScene.lua: ServerState (1: normal, 2: maintenance), ServerHeat (1: normal, 2: new, 3: hot/recommended)
    const serverState = isMaint ? 2 : 1;
    const serverHeat = isMaint ? 1 : s.status === "hot" ? 3 : s.status === "new" ? 2 : 1;
    return {
      ServerID: s.id,
      ServerName: s.name,
      ShortName: `S${s.id}`,
      ServerState: serverState,
      ServerHeat: serverHeat,
      Status: s.status,
      Maintenance: isMaint,
      MaintenanceMsg: s.maintenanceMsg,
      OpenTime: s.openTime,
      ApiUrl: s.apiUrl || "",
    };
  });
}

export function getServerListForClient(conn) {
  return formatServersForClient(getAdminServers(conn));
}

export function getServerMaintenanceInfo(conn, serverId) {
  const sid = mp.safeInt(serverId, 0);
  if (sid <= 0) return { maintenance: false, message: "", server: null };
  const servers = getAdminServers(conn);
  const srv = servers.find((s) => s.id === sid) || null;
  if (!srv) return { maintenance: false, message: "", server: null };
  const isMaint = Boolean(srv.maintenance) || srv.status === "maintenance";
  return {
    maintenance: isMaint,
    message: isMaint
      ? srv.maintenanceMsg || `Máy chủ S${sid} đang bảo trì nâng cấp, vui lòng quay lại sau!`
      : "",
    server: srv,
  };
}

export function isServerInMaintenance(conn, serverId) {
  return getServerMaintenanceInfo(conn, serverId).maintenance;
}

function _comparePlayerStrength(a, b) {
  const aActive = mp.safeInt(a?.is_new_player, 0) === 0 ? 1 : 0;
  const bActive = mp.safeInt(b?.is_new_player, 0) === 0 ? 1 : 0;
  if (aActive !== bActive) return aActive - bActive;
  const aFap = Math.trunc(Number(a?.fap || 0));
  const bFap = Math.trunc(Number(b?.fap || 0));
  if (aFap !== bFap) return aFap - bFap;
  const aLv = mp.safeInt(a?.lv, 1);
  const bLv = mp.safeInt(b?.lv, 1);
  if (aLv !== bLv) return aLv - bLv;
  return mp.safeInt(a?.vip, 0) - mp.safeInt(b?.vip, 0);
}

export function mergeServerAdmin(conn, payload = {}) {
  const sourceServerId = mp.safeInt(payload.sourceServerId ?? payload.fromServerId, 0);
  const targetServerId = mp.safeInt(payload.targetServerId ?? payload.toServerId, 1);
  const dryRun = Boolean(payload.dryRun);
  const removeSourceServer = payload.removeSourceServer !== false;

  if (sourceServerId <= 1) {
    throw new Error("Không thể dùng S1 làm máy chủ nguồn để gộp đi (S1 là máy chủ gốc).");
  }
  if (targetServerId < 1 || targetServerId === sourceServerId) {
    throw new Error("Máy chủ nguồn và máy chủ đích phải khác nhau!");
  }

  const servers = getAdminServers(conn);
  if (!servers.some((s) => s.id === targetServerId)) {
    throw new Error(`Không tìm thấy máy chủ đích S${targetServerId}.`);
  }

  const srcRows = conn
    .execute(
      `SELECT player_id, account_id, player_name, server_id, lv, vip, fap, is_new_player
       FROM players WHERE server_id = ?`,
      [sourceServerId]
    )
    .fetchall()
    .filter((r) => {
      const pid = String(r.player_id || "");
      return pid && !mp.isBotPlayerId(pid);
    });

  const dstRows = conn
    .execute(
      `SELECT player_id, account_id, player_name, server_id, lv, vip, fap, is_new_player
       FROM players WHERE server_id = ?`,
      [targetServerId]
    )
    .fetchall()
    .filter((r) => {
      const pid = String(r.player_id || "");
      return pid && !mp.isBotPlayerId(pid);
    });

  const dstByAcc = new Map();
  const dstNames = new Set();
  for (const d of dstRows) {
    const acc = String(d.account_id || "").trim();
    if (acc) dstByAcc.set(acc, d);
    const nm = normText(d.player_name);
    if (nm) dstNames.add(nm);
  }

  const toMove = []; // { row, newName }
  const toDelete = []; // { row, reason }
  const conflicts = [];
  const deletedPids = new Set();

  for (const s of srcRows) {
    const acc = String(s.account_id || "").trim();
    const conflict = acc ? dstByAcc.get(acc) : null;
    if (!conflict) {
      let newName = String(s.player_name || "").trim();
      const nm = normText(newName);
      if (nm && dstNames.has(nm)) {
        newName = `${newName}.S${sourceServerId}`.slice(0, 32);
      }
      if (newName) dstNames.add(normText(newName));
      toMove.push({ row: s, newName });
    } else {
      const cmp = _comparePlayerStrength(s, conflict);
      if (cmp > 0) {
        // Source (S2) character is stronger -> replace weaker target (S1) character
        toDelete.push({ row: conflict, reason: "weaker_target_duplicate" });
        deletedPids.add(String(conflict.player_id));
        toMove.push({ row: s, newName: String(s.player_name || "").trim() });
        conflicts.push({
          account_id: acc,
          winner: `S${sourceServerId}`,
          source: { player_id: String(s.player_id), name: String(s.player_name || ""), lv: mp.safeInt(s.lv, 1), fap: Math.trunc(Number(s.fap || 0)) },
          target: { player_id: String(conflict.player_id), name: String(conflict.player_name || ""), lv: mp.safeInt(conflict.lv, 1), fap: Math.trunc(Number(conflict.fap || 0)) },
        });
      } else {
        // Target (S1) character is stronger/equal -> drop weaker source (S2) duplicate
        toDelete.push({ row: s, reason: "weaker_source_duplicate" });
        deletedPids.add(String(s.player_id));
        conflicts.push({
          account_id: acc,
          winner: `S${targetServerId}`,
          source: { player_id: String(s.player_id), name: String(s.player_name || ""), lv: mp.safeInt(s.lv, 1), fap: Math.trunc(Number(s.fap || 0)) },
          target: { player_id: String(conflict.player_id), name: String(conflict.player_name || ""), lv: mp.safeInt(conflict.lv, 1), fap: Math.trunc(Number(conflict.fap || 0)) },
        });
      }
    }
  }

  // Guilds preview
  const srcGuildReg = mp.loadGuildRegistry(conn, sourceServerId) || { guilds: {}, memberToGuild: {} };
  const dstGuildPreview = mp.loadGuildRegistry(conn, targetServerId) || { guilds: {}, memberToGuild: {} };
  const defaultSrcGuildId = `guild-default-s${sourceServerId}`;
  const dstGuildNames = new Set(
    Object.values(dstGuildPreview.guilds || {})
      .filter((g) => g && typeof g === "object")
      .map((g) => normText(g.Name))
      .filter(Boolean)
  );

  const guildsToMerge = [];
  for (const [gKey, g] of Object.entries(srcGuildReg.guilds || {})) {
    if (!g || typeof g !== "object") continue;
    if (gKey === defaultSrcGuildId) continue;
    const members = (Array.isArray(g.Members) ? g.Members : []).filter((m) => {
      const mpid = String(m?.PlayerId || "");
      return mpid && !mp.isBotPlayerId(mpid) && !deletedPids.has(mpid);
    });
    if (members.length === 0) continue;
    let newName = String(g.Name || `Bang S${sourceServerId}`).trim();
    if (dstGuildNames.has(normText(newName))) {
      newName = `${newName} (S${sourceServerId})`.slice(0, 40);
    }
    dstGuildNames.add(normText(newName));
    guildsToMerge.push({ oldKey: gKey, guild: g, members, newName });
  }

  const keptSourceConflicts = conflicts.filter((c) => c.winner === `S${sourceServerId}`).length;
  const keptTargetConflicts = conflicts.filter((c) => c.winner === `S${targetServerId}`).length;

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      sourceServerId,
      targetServerId,
      sourceTotalPlayers: srcRows.length,
      targetTotalPlayers: dstRows.length,
      movedCount: toMove.length,
      keptTargetConflicts,
      keptSourceConflicts,
      mergedGuilds: guildsToMerge.length,
      conflicts: conflicts.slice(0, 30),
      removeSourceServer,
    };
  }

  // Execute merge atomically in memory SQLite (caller flushes to Turso)
  for (const item of toDelete) {
    _removeSinglePlayerRows(conn, String(item.row.player_id), item.row);
  }
  for (const item of toMove) {
    const pid = String(item.row.player_id);
    const oldName = String(item.row.player_name || "").trim();
    if (item.newName && item.newName !== oldName) {
      conn.execute("UPDATE players SET server_id = ?, player_name = ? WHERE player_id = ?", [
        targetServerId,
        item.newName,
        pid,
      ]);
    } else {
      conn.execute("UPDATE players SET server_id = ? WHERE player_id = ?", [targetServerId, pid]);
    }
    conn.execute("UPDATE sessions SET server_id = ? WHERE player_id = ?", [targetServerId, pid]);
  }
  // Re-point any lingering sessions on sourceServerId
  conn.execute("UPDATE sessions SET server_id = ? WHERE server_id = ?", [targetServerId, sourceServerId]);

  // Merge guilds into target server registry
  const dstGuildReg = mp.loadGuildRegistry(conn, targetServerId) || { guilds: {}, memberToGuild: {} };
  if (!dstGuildReg.guilds || typeof dstGuildReg.guilds !== "object") dstGuildReg.guilds = {};
  if (!dstGuildReg.memberToGuild || typeof dstGuildReg.memberToGuild !== "object") dstGuildReg.memberToGuild = {};
  for (const entry of guildsToMerge) {
    const newGid = dstGuildReg.guilds[entry.oldKey]
      ? `${entry.oldKey}_s${sourceServerId}`
      : entry.oldKey;
    const cloned = structuredClone(entry.guild);
    cloned.Id = newGid;
    cloned.Name = entry.newName;
    cloned.Members = entry.members;
    const leaderSurvived = entry.members.some((m) => String(m?.PlayerId || "") === String(cloned.LeaderId || ""));
    if (!leaderSurvived && entry.members.length > 0) {
      cloned.LeaderId = String(entry.members[0].PlayerId || "");
      cloned.LeaderName = String(entry.members[0].Name || entry.members[0].PlayerName || "");
    }
    dstGuildReg.guilds[newGid] = cloned;
    for (const m of entry.members) {
      const mpid = String(m?.PlayerId || "");
      if (mpid) dstGuildReg.memberToGuild[mpid] = newGid;
    }
  }
  mp.saveGuildRegistry(conn, targetServerId, dstGuildReg);
  mp.saveGuildRegistry(conn, sourceServerId, { guilds: {}, memberToGuild: {} });

  // Clean up source-only reward/email campaigns & notices
  const rwCamps = getGlobalRewardCampaigns(conn).filter((c) => mp.safeInt(c?.ServerId, 0) !== sourceServerId);
  saveGlobalRewardCampaigns(conn, rwCamps);
  const emCamps = getGlobalEmailCampaigns(conn).filter((c) => mp.safeInt(c?.ServerId, 0) !== sourceServerId);
  saveGlobalEmailCampaigns(conn, emCamps);
  const notices = getAdminNotices(conn).filter((n) => mp.safeInt(n?.ServerId, 0) !== sourceServerId);
  saveAdminNotices(conn, notices);

  // Remove sourceServerId from admin_servers if requested
  let nextServers = servers;
  if (removeSourceServer) {
    nextServers = saveAdminServers(
      conn,
      servers.filter((s) => s.id !== sourceServerId)
    );
  }

  return {
    ok: true,
    dryRun: false,
    sourceServerId,
    targetServerId,
    sourceTotalPlayers: srcRows.length,
    targetTotalPlayers: dstRows.length,
    movedCount: toMove.length,
    keptTargetConflicts,
    keptSourceConflicts,
    mergedGuilds: guildsToMerge.length,
    conflicts: conflicts.slice(0, 30),
    servers: nextServers,
  };
}

const MIGRATE_CHILD_TABLES = [
  "player_heroes",
  "player_slots",
  "player_equips",
  "player_treasures",
  "player_goods",
  "player_guides",
  "player_battle_nodes",
  "player_chapters",
  "player_feature_state",
];

function _rowToPlain(row) {
  if (!row || typeof row !== "object") return {};
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (!/^\d+$/.test(k)) out[k] = v;
  }
  return out;
}

export function exportServerDataAdmin(conn, serverIdRaw = 2, opts = {}) {
  const serverId = mp.safeInt(serverIdRaw, 2);
  if (serverId < 1) throw new Error("serverId không hợp lệ!");
  const offset = Math.max(0, mp.safeInt(opts.offset, 0));
  const limit = Math.max(1, Math.min(20, mp.safeInt(opts.limit, 5)));

  const allPlayerRows = conn
    .execute("SELECT * FROM players WHERE server_id = ? ORDER BY rowid ASC", [serverId])
    .fetchall()
    .map(_rowToPlain)
    .filter((p) => p.player_id && !mp.isBotPlayerId(String(p.player_id)));

  const totalPlayers = allPlayerRows.length;
  const playerRows = allPlayerRows.slice(offset, offset + limit);
  const playerIds = playerRows.map((p) => String(p.player_id));
  const accountIds = [...new Set(playerRows.map((p) => String(p.account_id || "")).filter(Boolean))];

  const accounts = [];
  for (const accId of accountIds) {
    const r = conn.execute("SELECT * FROM accounts WHERE account_id = ? LIMIT 1", [accId]).fetchone();
    if (r) accounts.push(_rowToPlain(r));
  }

  const childTables = {};
  for (const tbl of MIGRATE_CHILD_TABLES) {
    const rows = [];
    for (const pid of playerIds) {
      const found = conn.execute(`SELECT * FROM "${tbl}" WHERE player_id = ?`, [pid]).fetchall();
      for (const r of found) rows.push(_rowToPlain(r));
    }
    childTables[tbl] = rows;
  }

  // Server-scoped feature state (e.g., server:2 shared_guilds) — only include on first batch (offset === 0)
  const scopeKey = mp.serverScope(serverId);
  const serverFeatureStates =
    offset === 0
      ? conn
          .execute("SELECT * FROM player_feature_state WHERE player_id = ?", [scopeKey])
          .fetchall()
          .map(_rowToPlain)
      : [];

  return {
    version: 1,
    serverId,
    offset,
    limit,
    totalPlayers,
    hasMore: offset + playerRows.length < totalPlayers,
    exportedAt: nowTs(),
    accounts,
    players: playerRows,
    childTables,
    serverFeatureStates,
    summary: {
      totalPlayers,
      batchPlayers: playerRows.length,
      accounts: accounts.length,
      players: playerRows.length,
      heroes: (childTables.player_heroes || []).length,
      goods: (childTables.player_goods || []).length,
      featureStates: (childTables.player_feature_state || []).length + serverFeatureStates.length,
    },
  };
}

export function importServerDataAdmin(conn, bundle = {}) {
  if (!bundle || typeof bundle !== "object") {
    throw new Error("Dữ liệu import không hợp lệ!");
  }
  const serverId = Number(bundle.serverId ?? 2);
  if (!Number.isSafeInteger(serverId) || serverId < 1) {
    throw new Error("serverId không hợp lệ!");
  }
  const accounts = Array.isArray(bundle.accounts) ? bundle.accounts : [];
  const players = Array.isArray(bundle.players) ? bundle.players : [];
  const childTables = bundle.childTables && typeof bundle.childTables === "object" ? bundle.childTables : {};
  const serverFeatureStates = Array.isArray(bundle.serverFeatureStates) ? bundle.serverFeatureStates : [];

  const outsideScope = () => new Error("Dữ liệu import nằm ngoài phạm vi máy chủ!");
  const playerIds = new Set();
  const accountIds = new Set();
  for (const row of players) {
    const pid = row?.player_id;
    if (typeof pid !== "string" || pid.startsWith("__") || mp.isBotPlayerId(pid) || String(row.server_id) !== String(serverId)) {
      throw outsideScope();
    }
    const existing = conn.execute("SELECT server_id FROM players WHERE player_id = ?", [pid]).fetchone();
    if (existing && Number(existing.server_id ?? existing[0]) !== serverId) throw outsideScope();
    playerIds.add(pid);
    accountIds.add(row.account_id);
  }

  for (const row of accounts) {
    if (!row?.account_id || !accountIds.has(row.account_id)) throw outsideScope();
    const existing = conn.execute("SELECT account_id FROM accounts WHERE account_key = ?", [row.account_key]).fetchone();
    if (existing && (existing.account_id ?? existing[0]) !== row.account_id) throw outsideScope();
  }

  const serverScope = mp.serverScope(serverId);
  if (serverFeatureStates.some((row) => row?.player_id !== serverScope)) throw outsideScope();

  const childrenByTable = {};
  for (const tbl of MIGRATE_CHILD_TABLES) {
    const rows = Array.isArray(childTables[tbl]) ? childTables[tbl] : [];
    childrenByTable[tbl] = rows;
    for (const row of rows) {
      if (!playerIds.has(row?.player_id)) throw outsideScope();
      if (tbl === "player_heroes" || tbl === "player_equips" || tbl === "player_treasures") {
        const existing = conn.execute(`SELECT player_id FROM "${tbl}" WHERE id = ?`, [row.id]).fetchone();
        if (existing && (existing.player_id ?? existing[0]) !== row.player_id) throw outsideScope();
      }
    }
  }

  const upsertRows = (tableName, rows) => {
    let count = 0;
    for (const r of rows) {
      if (!r || typeof r !== "object") continue;
      const cols = Object.keys(r);
      if (cols.some((c) => !/^[a-z0-9_]+$/.test(c) || c === "rowid" || c === "_rowid_" || c === "oid")) {
        throw new Error("Cột dữ liệu import không hợp lệ!");
      }
      if (cols.length === 0) continue;
      const colSql = cols.map((c) => `"${c}"`).join(", ");
      const phSql = cols.map(() => "?").join(", ");
      conn.execute(
        `INSERT OR REPLACE INTO "${tableName}" (${colSql}) VALUES (${phSql})`,
        cols.map((c) => (r[c] === undefined ? null : r[c]))
      );
      count++;
    }
    return count;
  };

  const result = withAdminSavepoint(conn, () => {
    const importedAccounts = upsertRows("accounts", accounts);
    const importedPlayers = upsertRows("players", players);
    const importedChildren = {};
    for (const tbl of MIGRATE_CHILD_TABLES) {
      importedChildren[tbl] = upsertRows(tbl, childrenByTable[tbl]);
    }
    const importedServerStates = upsertRows("player_feature_state", serverFeatureStates);
    return {
      ok: true,
      serverId,
      importedAccounts,
      importedPlayers,
      importedChildren,
      importedServerStates,
    };
  });
  mp.invalidateGlobalStateCache();
  return result;
}

export function purgeLocalServerPlayersAdmin(conn, serverIdRaw = 2) {
  const serverId = mp.safeInt(serverIdRaw, 0);
  if (serverId <= 1) {
    throw new Error("Không thể dọn dữ liệu của máy chủ gốc S1!");
  }
  const rows = conn
    .execute("SELECT player_id, account_id, player_name, server_id FROM players WHERE server_id = ?", [serverId])
    .fetchall()
    .filter((r) => {
      const pid = String(r.player_id || "");
      return pid && !mp.isBotPlayerId(pid);
    });

  let purgedPlayers = 0;
  for (const r of rows) {
    _removeSinglePlayerRows(conn, String(r.player_id), r);
    purgedPlayers++;
  }
  conn.execute("DELETE FROM sessions WHERE server_id = ?", [serverId]);
  conn.execute("DELETE FROM player_feature_state WHERE player_id = ?", [mp.serverScope(serverId)]);
  mp.invalidateGlobalStateCache();

  return {
    ok: true,
    serverId,
    purgedPlayers,
  };
}

// ---------------------------------------------------------------------------
// 2. Audit Log (admin_audit_log, max 200 entries)
// ---------------------------------------------------------------------------

const AUDIT_CATEGORIES = new Set([
  "events",
  "rewards",
  "giftcodes",
  "modules",
  "players",
  "servers",
  "chat",
  "guilds",
  "charges",
  "system",
  "backup",
]);
const MAX_AUDIT_LOGS = 200;

// Nhật ký quá 200 mục không bị mất: chuyển sang kho lưu theo tháng (chỉ ghi thêm).
const MAX_AUDIT_ARCHIVE_PER_MONTH = 3000;
function archiveAuditOverflow(conn, overflow) {
  if (!conn || !Array.isArray(overflow) || overflow.length === 0) return;
  try {
    const byMonth = new Map();
    for (const e of overflow) {
      const m = formatVietnamTime(e?.ts || nowTs()).slice(0, 7).replace(/\D/g, "") || "unknown";
      if (!byMonth.has(m)) byMonth.set(m, []);
      byMonth.get(m).push(e);
    }
    for (const [m, items] of byMonth) {
      const key = `admin_audit_archive_${m}`;
      const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, key, () => ({ list: [] }));
      const cur = Array.isArray(st?.list) ? st.list : [];
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, key, { list: cur.concat(items).slice(-MAX_AUDIT_ARCHIVE_PER_MONTH) });
    }
  } catch {
    // Kho lưu lỗi không chặn ghi nhật ký.
  }
}

export function appendAuditLog(conn, payload = {}) {
  const now = nowTs();
  const rawCat = String(payload?.category || "system").trim().toLowerCase();
  const category = AUDIT_CATEGORIES.has(rawCat) ? rawCat : "system";
  let detail = payload?.detail ?? null;
  if (typeof detail === "string") {
    detail = detail.slice(0, 1000);
  } else if (detail !== null && typeof detail === "object") {
    try {
      const serialized = JSON.stringify(detail);
      detail = serialized.length > 1500 ? serialized.slice(0, 1500) : detail;
    } catch {
      detail = String(detail).slice(0, 500);
    }
  }
  const entry = {
    id: nextNumericEntityId("88"),
    ts: now,
    timeStr: formatVietnamTime(now),
    action: String(payload?.action || "admin.action").trim().slice(0, 80) || "admin.action",
    category,
    summary: String(payload?.summary || "").trim().slice(0, 300),
    detail,
  };
  if (!conn) return entry;
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_audit_log", () => ({ list: [] }));
  const list = Array.isArray(st?.list) ? [...st.list] : Array.isArray(st) ? [...st] : [];
  list.unshift(entry);
  archiveAuditOverflow(conn, list.slice(MAX_AUDIT_LOGS));
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_audit_log", {
    list: list.slice(0, MAX_AUDIT_LOGS),
  });
  return entry;
}

export function getAuditLogs(conn, opts = {}) {
  if (!conn) return [];
  const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_audit_log", () => ({ list: [] }));
  let list = Array.isArray(st?.list) ? st.list : Array.isArray(st) ? st : [];
  const cat = String(opts?.category || "").trim().toLowerCase();
  if (cat && cat !== "all") {
    list = list.filter((e) => String(e?.category || "").toLowerCase() === cat);
  }
  const q = String(opts?.q || opts?.search || "").trim().toLowerCase();
  if (q) {
    list = list.filter((e) => {
      const detailStr =
        typeof e?.detail === "string"
          ? e.detail
          : e?.detail
            ? JSON.stringify(e.detail)
            : "";
      return (
        String(e?.action || "").toLowerCase().includes(q) ||
        String(e?.summary || "").toLowerCase().includes(q) ||
        String(e?.category || "").toLowerCase().includes(q) ||
        String(e?.timeStr || "").toLowerCase().includes(q) ||
        detailStr.toLowerCase().includes(q)
      );
    });
  }
  const limit = Math.max(1, Math.min(MAX_AUDIT_LOGS, mp.safeInt(opts?.limit, 100)));
  return list.slice(0, limit);
}

export function clearAuditLogs(conn) {
  if (conn) {
    // Xóa nhật ký hiển thị nhưng vẫn lưu bản cũ vào kho theo tháng.
    const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_audit_log", () => ({ list: [] }));
    archiveAuditOverflow(conn, Array.isArray(st?.list) ? st.list : []);
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_audit_log", { list: [] });
  }
  return { ok: true, cleared: true };
}

// ---------------------------------------------------------------------------
// 3. Chat Moderation (admin_chat_moderation)
// ---------------------------------------------------------------------------

function normalizeBannedWords(input) {
  let rawList = [];
  if (Array.isArray(input)) {
    rawList = input;
  } else if (typeof input === "string") {
    rawList = input.split(/[\r\n,;]+/);
  }
  const seen = new Set();
  const out = [];
  for (const w of rawList) {
    const clean = String(w || "").trim().slice(0, 60);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 500) break;
  }
  return out;
}

function normalizeMutedMap(rawMuted, now) {
  const out = {};
  let pruned = false;
  if (!rawMuted || typeof rawMuted !== "object" || Array.isArray(rawMuted)) {
    return { muted: out, pruned: false };
  }
  for (const [k, v] of Object.entries(rawMuted)) {
    if (!v || typeof v !== "object") {
      pruned = true;
      continue;
    }
    const pid = String(v.playerId || k || "").trim();
    if (!pid) {
      pruned = true;
      continue;
    }
    const untilTs = Math.max(0, mp.safeInt(v.untilTs, 0));
    if (untilTs > 0 && untilTs <= now) {
      pruned = true;
      continue;
    }
    out[pid] = {
      playerId: pid,
      playerName: String(v.playerName || pid).trim().slice(0, 80),
      untilTs,
      reason: String(v.reason || "").trim().slice(0, 200),
      mutedAt: mp.safeInt(v.mutedAt, now),
    };
  }
  return { muted: out, pruned };
}

export function getChatModeration(conn) {
  const now = nowTs();
  if (!conn) return { muted: {}, bannedWords: [], filterMode: "mask" };
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_chat_moderation", () => ({
    muted: {},
    bannedWords: [],
    filterMode: "mask",
  }));
  const { muted } = normalizeMutedMap(raw?.muted, now);
  const bannedWords = normalizeBannedWords(raw?.bannedWords);
  const filterMode = String(raw?.filterMode || "mask").toLowerCase() === "block" ? "block" : "mask";
  return { muted, bannedWords, filterMode };
}

export function saveChatModeration(conn, patch = {}) {
  const now = nowTs();
  const cur = getChatModeration(conn);
  const nextMuted =
    patch?.muted !== undefined ? normalizeMutedMap(patch.muted, now).muted : cur.muted;
  const nextWords =
    patch?.bannedWords !== undefined ? normalizeBannedWords(patch.bannedWords) : cur.bannedWords;
  const nextMode =
    patch?.filterMode !== undefined
      ? String(patch.filterMode).toLowerCase() === "block"
        ? "block"
        : "mask"
      : cur.filterMode;
  const next = {
    muted: nextMuted,
    bannedWords: nextWords,
    filterMode: nextMode,
  };
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_chat_moderation", next);
  return next;
}

export function mutePlayerChat(conn, payload = {}) {
  const pid = String(payload?.playerId ?? payload?.player_id ?? "").trim();
  if (!pid) throw new Error("Thiếu playerId để cấm chat!");
  const now = nowTs();
  const mins = Math.max(0, Number(payload?.minutes) || 0);
  const untilTs = mins > 0 ? Math.floor(now + mins * 60) : 0;
  const pRow = mp.getPlayerRow(conn, pid);
  const playerName = String(pRow?.player_name || payload?.playerName || pid).trim().slice(0, 80);
  const reason = String(payload?.reason || "Vi phạm quy định chat").trim().slice(0, 200);
  const state = getChatModeration(conn);
  const entry = {
    playerId: pid,
    playerName,
    untilTs,
    reason,
    mutedAt: now,
  };
  state.muted[pid] = entry;
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_chat_moderation", state);
  return { ok: true, entry, moderation: state };
}

export function unmutePlayerChat(conn, playerIdOrObj) {
  const pid = String(
    typeof playerIdOrObj === "object" && playerIdOrObj !== null
      ? playerIdOrObj.playerId ?? playerIdOrObj.player_id ?? ""
      : playerIdOrObj || ""
  ).trim();
  if (!pid) throw new Error("Thiếu playerId để gỡ cấm chat!");
  const state = getChatModeration(conn);
  const removed = Boolean(state.muted[pid]);
  delete state.muted[pid];
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_chat_moderation", state);
  return { ok: true, playerId: pid, removed, moderation: state };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function checkChatAllowed(conn, playerId, message) {
  const pid = String(playerId || "").trim();
  const rawMsg = String(message ?? "");
  const now = nowTs();
  const state = getChatModeration(conn);

  if (pid && state.muted[pid]) {
    const entry = state.muted[pid];
    if (entry.untilTs === 0 || entry.untilTs > now) {
      let remainText = "vĩnh viễn";
      if (entry.untilTs > 0) {
        const remainSec = Math.max(1, entry.untilTs - now);
        if (remainSec >= 3600) {
          remainText = `còn ${Math.ceil(remainSec / 3600)} giờ`;
        } else if (remainSec >= 60) {
          remainText = `còn ${Math.ceil(remainSec / 60)} phút`;
        } else {
          remainText = `còn ${remainSec} giây`;
        }
      }
      return {
        allowed: false,
        code: "muted",
        reason: `Bạn đang bị cấm chat (${remainText})${entry.reason ? ` — Lý do: ${entry.reason}` : ""}`,
        filteredMessage: "",
      };
    }
  }

  let filteredMessage = rawMsg;
  let matchedBanned = false;
  for (const word of state.bannedWords || []) {
    if (!word) continue;
    const re = new RegExp(escapeRegex(word), "gi");
    if (re.test(filteredMessage)) {
      matchedBanned = true;
      if (state.filterMode === "block") {
        return {
          allowed: false,
          code: "banned_word",
          reason: "Tin nhắn chứa từ ngữ bị cấm!",
          filteredMessage: "",
        };
      }
      filteredMessage = filteredMessage.replace(re, "***");
    }
  }

  return {
    allowed: true,
    filtered: matchedBanned,
    filteredMessage,
  };
}

// ---------------------------------------------------------------------------
// 4. Guild Management & Top Ranking Rewards
// ---------------------------------------------------------------------------

function collectAllGuildServerIds(conn) {
  const ids = new Set(getAdminServers(conn).map((s) => s.id));
  if (conn) {
    try {
      const rows = conn
        .execute("SELECT player_id FROM player_feature_state WHERE feature = 'shared_guilds'")
        .fetchall();
      for (const r of rows) {
        const m = /^__server_(\d+)__$/.exec(String(r.player_id || ""));
        if (m) ids.add(mp.safeInt(m[1], 1));
      }
    } catch {
      // ignore
    }
  }
  return Array.from(ids).sort((a, b) => a - b);
}

export function listGuildsAdmin(conn, q = "") {
  const query = String(q || "").trim().toLowerCase();
  const servers = getAdminServers(conn);
  const serverNameMap = new Map(servers.map((s) => [s.id, s.name]));
  const serverIds = collectAllGuildServerIds(conn);
  const out = [];

  for (const sid of serverIds) {
    const reg = mp.loadGuildRegistry(conn, sid);
    const guildsMap = reg?.guilds && typeof reg.guilds === "object" ? reg.guilds : {};
    for (const [gidKey, g] of Object.entries(guildsMap)) {
      if (!g || typeof g !== "object") continue;
      const guildId = String(g.Id || g.GuildId || gidKey);
      const name = String(g.Name || "").trim();
      const leaderId = String(g.LeaderId || "");
      const leaderName = String(g.LeaderName || "");
      const members = Array.isArray(g.Members)
        ? g.Members.map((m) => ({
            playerId: String(m.PlayerId || ""),
            name: String(m.Name || ""),
            lv: mp.safeInt(m.Lv, 1),
            fap: mp.safeInt(m.FAP, 0),
            post: mp.safeInt(m.Post, 4),
          }))
        : [];
      const memberCount = members.length > 0 ? members.length : mp.safeInt(g.MemberCount, 0);
      const sTag = `s${sid}`;
      if (
        query &&
        !name.toLowerCase().includes(query) &&
        !guildId.toLowerCase().includes(query) &&
        !leaderName.toLowerCase().includes(query) &&
        !sTag.includes(query)
      ) {
        continue;
      }
      out.push({
        guildId,
        serverId: sid,
        serverName: serverNameMap.get(sid) || `S${sid}`,
        name,
        lv: mp.safeInt(g.Lv, 1),
        exp: mp.safeInt(g.Exp, 0),
        fund: mp.safeInt(g.Fund ?? g.GuildFundTotal, 0),
        leaderId,
        leaderName,
        memberCount,
        maxMemberCount: mp.safeInt(g.MaxMemberCount, 30),
        declaration: String(g.Declaration || ""),
        notice: String(g.Notice || ""),
        members,
      });
    }
  }

  out.sort((a, b) => a.serverId - b.serverId || b.lv - a.lv || b.memberCount - a.memberCount);
  return out;
}

function findGuildAcrossServers(conn, guildId, preferredServerId = 0) {
  const gid = String(guildId || "").trim();
  if (!gid) return null;
  const serverIds = collectAllGuildServerIds(conn);
  if (preferredServerId > 0 && !serverIds.includes(preferredServerId)) {
    serverIds.unshift(preferredServerId);
  } else if (preferredServerId > 0) {
    const idx = serverIds.indexOf(preferredServerId);
    if (idx > 0) {
      serverIds.splice(idx, 1);
      serverIds.unshift(preferredServerId);
    }
  }
  for (const sid of serverIds) {
    const reg = mp.loadGuildRegistry(conn, sid);
    if (reg?.guilds && reg.guilds[gid]) {
      return { serverId: sid, reg, guildKey: gid, guild: reg.guilds[gid] };
    }
    for (const [k, g] of Object.entries(reg?.guilds || {})) {
      if (g && (String(g.Id || "") === gid || String(g.GuildId || "") === gid)) {
        return { serverId: sid, reg, guildKey: k, guild: g };
      }
    }
  }
  return null;
}

export function renameGuildAdmin(conn, payload = {}) {
  const guildId = String(payload?.guildId || "").trim();
  const name = String(payload?.name || "").trim().slice(0, 50);
  const preferredSid = mp.safeInt(payload?.serverId, 0);
  if (!guildId) throw new Error("Thiếu guildId!");
  if (!name) throw new Error("Tên Công Hội mới không được để trống!");

  const found = findGuildAcrossServers(conn, guildId, preferredSid);
  if (!found) throw new Error(`Không tìm thấy Công Hội: ${guildId}`);

  const oldName = String(found.guild.Name || "");
  found.guild.Name = name;
  mp.saveGuildRegistry(conn, found.serverId, found.reg);

  // Keep member cached guild_state in sync if present
  const affectedPids = new Set();
  for (const m of Array.isArray(found.guild.Members) ? found.guild.Members : []) {
    if (m?.PlayerId) affectedPids.add(String(m.PlayerId));
  }
  for (const [pid, mgid] of Object.entries(found.reg.memberToGuild || {})) {
    if (String(mgid) === found.guildKey) affectedPids.add(String(pid));
  }
  for (const pid of affectedPids) {
    try {
      const row = conn
        .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'guild_state'", [pid])
        .fetchone();
      if (row && row.data_json) {
        const st = JSON.parse(row.data_json);
        if (st?.guild && String(st.guild.Id || st.guild.GuildId || "") === found.guildKey) {
          st.guild.Name = name;
          mp.saveSharedState(conn, pid, "guild_state", st);
        }
      }
    } catch {
      // ignore
    }
  }

  return { ok: true, guildId: found.guildKey, serverId: found.serverId, oldName, name };
}

export function disbandGuildAdmin(conn, guildIdOrObj) {
  const guildId = String(
    typeof guildIdOrObj === "object" && guildIdOrObj !== null
      ? guildIdOrObj.guildId ?? guildIdOrObj.id ?? ""
      : guildIdOrObj || ""
  ).trim();
  const preferredSid =
    typeof guildIdOrObj === "object" && guildIdOrObj !== null
      ? mp.safeInt(guildIdOrObj.serverId, 0)
      : 0;
  if (!guildId) throw new Error("Thiếu guildId!");

  const found = findGuildAcrossServers(conn, guildId, preferredSid);
  if (!found) throw new Error(`Không tìm thấy Công Hội: ${guildId}`);

  const guildName = String(found.guild.Name || "");
  const affectedPids = new Set();
  for (const m of Array.isArray(found.guild.Members) ? found.guild.Members : []) {
    if (m?.PlayerId) affectedPids.add(String(m.PlayerId));
  }
  for (const [pid, mgid] of Object.entries(found.reg.memberToGuild || {})) {
    if (String(mgid) === found.guildKey) {
      affectedPids.add(String(pid));
      delete found.reg.memberToGuild[pid];
    }
  }
  delete found.reg.guilds[found.guildKey];
  mp.saveGuildRegistry(conn, found.serverId, found.reg);

  for (const pid of affectedPids) {
    try {
      const row = conn
        .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'guild_state'", [pid])
        .fetchone();
      if (row && row.data_json) {
        const st = JSON.parse(row.data_json);
        if (st && typeof st === "object") {
          st.joined = false;
          if (st.guild && String(st.guild.Id || st.guild.GuildId || "") === found.guildKey) {
            st.guild = null;
          }
          mp.saveSharedState(conn, pid, "guild_state", st);
        }
      }
      const gRow = conn
        .execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'guild'", [pid])
        .fetchone();
      if (gRow && gRow.data_json) {
        const gst = JSON.parse(gRow.data_json);
        if (gst && typeof gst === "object" && String(gst.JoinedGuildId || gst.GuildId || "") === found.guildKey) {
          gst.JoinedGuildId = "";
          gst.GuildId = "";
          mp.saveSharedState(conn, pid, "guild", gst);
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    guildId: found.guildKey,
    serverId: found.serverId,
    name: guildName,
    removedMembers: affectedPids.size,
  };
}

const VALID_RANK_KINDS = new Set([
  "fap",
  "recruit",
  "fairpvp",
  "uncharted",
  "goddomain",
  "guildwarfare",
  "charge",
]);

import * as recruit_runs from "./recruit_runs.js";

function normalizeRankKind(rawKind) {
  const k = String(rawKind || "fap").trim().toLowerCase();
  return VALID_RANK_KINDS.has(k) ? k : "fap";
}

export function getTopRankingsAdmin(conn, opts = {}, maxLimit = 200) {
  const kind = normalizeRankKind(opts?.kind);
  const enumId = Math.max(81, Math.min(87, mp.safeInt(opts?.enumId, 81)));
  const serverId = Math.max(0, mp.safeInt(opts?.serverId, 0));
  const limit = Math.max(1, Math.min(maxLimit, mp.safeInt(opts?.limit, 50)));

  const servers = getAdminServers(conn);
  const serverNameMap = new Map(servers.map((s) => [s.id, s.name]));

  const playerRows = conn
    .execute(
      serverId > 0
        ? "SELECT player_id, player_name, server_id, lv, vip, fap FROM players WHERE server_id = ?"
        : "SELECT player_id, player_name, server_id, lv, vip, fap FROM players",
      serverId > 0 ? [serverId] : []
    )
    .fetchall();

  const realPlayers = [];
  const playerMap = new Map();
  for (const r of playerRows) {
    const pid = String(r.player_id || "");
    if (mp.isBotPlayerId(pid) || mp.isHostedGuestPlayerId(pid) || mp.isQaPlayerId(pid)) continue;
    const pname = String(r.player_name || "").trim();
    if (!pname) continue;
    const item = {
      playerId: pid,
      playerName: pname,
      serverId: mp.safeInt(r.server_id, 1),
      serverName: serverNameMap.get(mp.safeInt(r.server_id, 1)) || `S${mp.safeInt(r.server_id, 1)}`,
      lv: mp.safeInt(r.lv, 1),
      vip: mp.safeInt(r.vip, 0),
      fap: mp.safeInt(r.fap, 0),
    };
    realPlayers.push(item);
    playerMap.set(pid, item);
  }

  let ranked = [];
  if (kind === "recruit") {
    const targetSids =
      serverId > 0
        ? [serverId]
        : [...new Set(realPlayers.map((p) => p.serverId).filter((s) => s > 0))];
    let hasAnyBoard = false;
    const boardByPid = new Map();
    for (const sid of targetSids) {
      const board = recruit_runs.rankingBoard(conn, sid, enumId);
      if (!board) continue;
      hasAnyBoard = true;
      const scores = board.scores && typeof board.scores === "object" ? board.scores : {};
      for (const [mapKey, entry] of Object.entries(scores)) {
        if (!entry) continue;
        const pid = String(entry.PlayerId || mapKey || "");
        const p = playerMap.get(pid);
        if (!p) continue;
        const credit = mp.safeInt(entry.Credit, 0);
        if (credit <= 0) continue;
        const reachedAt =
          entry.ReachedAt == null
            ? Number.MAX_SAFE_INTEGER
            : mp.safeInt(entry.ReachedAt, Number.MAX_SAFE_INTEGER);
        const prev = boardByPid.get(pid);
        if (!prev || credit > prev.score || (credit === prev.score && reachedAt < prev.reachedAt)) {
          boardByPid.set(pid, { ...p, score: credit, reachedAt });
        }
      }
    }
    if (hasAnyBoard) {
      ranked = Array.from(boardByPid.values()).sort(
        (a, b) =>
          b.score - a.score ||
          a.reachedAt - b.reachedAt ||
          (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0)
      );
    }
    const featureName = enumId === 81 ? "timed_recruit" : `timed_recruit_${enumId}`;
    const stateRows = hasAnyBoard
      ? []
      : conn
          .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = ?", [featureName])
          .fetchall();
    for (const sr of stateRows) {
      const pid = String(sr.player_id || "");
      const p = playerMap.get(pid);
      if (!p) continue;
      let credit = 0;
      try {
        const parsed = JSON.parse(sr.data_json || "{}");
        credit = mp.safeInt(parsed?.Credit ?? parsed?.credit, 0);
      } catch {
        credit = 0;
      }
      if (credit <= 0) continue;
      ranked.push({ ...p, score: credit });
    }
    ranked.sort((a, b) => b.score - a.score || b.fap - a.fap || b.lv - a.lv || a.playerId.localeCompare(b.playerId));
  } else if (kind === "fairpvp") {
    const stateRows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'v600_fairpvp'")
      .fetchall();
    for (const sr of stateRows) {
      const pid = String(sr.player_id || "");
      const p = playerMap.get(pid);
      if (!p) continue;
      try {
        const parsed = JSON.parse(sr.data_json || "{}");
        const point = mp.safeInt(parsed?.Point ?? parsed?.Score, 0);
        const winNum = mp.safeInt(parsed?.WinNum, 0);
        if (point <= 0 && winNum <= 0) continue;
        ranked.push({ ...p, score: point, extraLabel: `${winNum} thắng` });
      } catch {
        // ignore
      }
    }
    ranked.sort((a, b) => b.score - a.score || b.fap - a.fap || a.playerId.localeCompare(b.playerId));
  } else if (kind === "uncharted") {
    const stateRows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'v600_uncharted'")
      .fetchall();
    for (const sr of stateRows) {
      const pid = String(sr.player_id || "");
      const p = playerMap.get(pid);
      if (!p) continue;
      try {
        const parsed = JSON.parse(sr.data_json || "{}");
        const prestige = mp.safeInt(parsed?.Info?.Prestige ?? parsed?.Prestige ?? parsed?.Score, 0);
        const winNum = mp.safeInt(parsed?.Info?.WinNum ?? parsed?.WinNum, 0);
        if (prestige <= 0 && winNum <= 0) continue;
        ranked.push({ ...p, score: prestige, extraLabel: `${winNum} trận thắng` });
      } catch {
        // ignore
      }
    }
    ranked.sort((a, b) => b.score - a.score || b.fap - a.fap || a.playerId.localeCompare(b.playerId));
  } else if (kind === "goddomain") {
    const stateRows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'v600_goddomain'")
      .fetchall();
    for (const sr of stateRows) {
      const pid = String(sr.player_id || "");
      const p = playerMap.get(pid);
      if (!p) continue;
      try {
        const parsed = JSON.parse(sr.data_json || "{}");
        const glory = mp.safeInt(parsed?.Glory, 0);
        const wins = mp.safeInt(parsed?.WinNum, 0);
        const total = glory;
        if (total <= 0 && wins <= 0) continue;
        ranked.push({ ...p, score: total, extraLabel: `Vinh dự ${glory} / ${wins} thắng` });
      } catch {
        // ignore
      }
    }
    ranked.sort((a, b) => b.score - a.score || b.fap - a.fap || a.playerId.localeCompare(b.playerId));
  } else if (kind === "guildwarfare") {
    const serverIds = serverId > 0 ? [serverId] : collectAllGuildServerIds(conn);
    const seenLeader = new Set();
    for (const sid of serverIds) {
      const reg = mp.loadGuildRegistry(conn, sid);
      const wf = mp.loadSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", () => ({ guilds: {} }));
      const wfGuilds = wf?.guilds && typeof wf.guilds === "object" ? wf.guilds : {};
      for (const [gidKey, g] of Object.entries(reg?.guilds || {})) {
        if (!g || typeof g !== "object") continue;
        const gid = String(g.Id || g.GuildId || gidKey);
        const leaderId = String(g.LeaderId || "");
        const leaderPlayer = playerMap.get(leaderId);
        const fallbackMember = !leaderPlayer && Array.isArray(g.Members)
          ? g.Members.map((m) => playerMap.get(String(m?.PlayerId || ""))).find(Boolean)
          : null;
        const p = leaderPlayer || fallbackMember;
        if (!p || seenLeader.has(`${gid}:${p.playerId}`)) continue;
        seenLeader.add(`${gid}:${p.playerId}`);
        const wEntry = wfGuilds[gid] || {};
        const score = mp.safeInt(wEntry.Score ?? wEntry.TotalScore, mp.safeInt(g.GuildFundTotal ?? g.Fund, 0));
        const wins = mp.safeInt(wEntry.WinNum ?? wEntry.Wins, 0);
        ranked.push({
          ...p,
          score,
          guildId: gid,
          guildName: String(g.Name || gid),
          extraLabel: `Bang: ${String(g.Name || gid)} (Lv.${mp.safeInt(g.Lv, 1)}, ${wins} thắng)`,
        });
      }
    }
    ranked.sort((a, b) => b.score - a.score || b.fap - a.fap || a.playerId.localeCompare(b.playerId));
  } else if (kind === "charge") {
    const stateRows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'player_charge_events'")
      .fetchall();
    for (const sr of stateRows) {
      const pid = String(sr.player_id || "");
      const p = playerMap.get(pid);
      if (!p) continue;
      try {
        const parsed = JSON.parse(sr.data_json || "{}");
        const pts = mp.safeInt(parsed?.TotalChargePoint, 0);
        const vipExp = mp.safeInt(parsed?.VipEXP, 0);
        if (pts <= 0 && vipExp <= 0) continue;
        ranked.push({ ...p, score: pts > 0 ? pts : Math.floor(vipExp / 10), extraLabel: `VIP${p.vip} (${vipExp} EXP)` });
      } catch {
        // ignore
      }
    }
    ranked.sort((a, b) => b.score - a.score || b.vip - a.vip || b.fap - a.fap || a.playerId.localeCompare(b.playerId));
  } else {
    ranked = realPlayers.map((p) => ({ ...p, score: p.fap }));
    ranked.sort((a, b) => b.score - a.score || b.lv - a.lv || a.playerId.localeCompare(b.playerId));
  }

  return ranked.slice(0, limit).map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));
}

const RANK_KIND_LABELS = {
  fap: "Lực Chiến",
  recruit: "Chiêu Mộ Thần Tướng",
  fairpvp: "Vạn Cổ Đại Hội (FairPVP)",
  uncharted: "Bí Cảnh (Uncharted)",
  goddomain: "Thần Vực Tranh Bá (GodDomain)",
  guildwarfare: "Chiến Tranh Bang Hội (GuildWarfare)",
  charge: "Tổng Nạp & VIP",
};

export function distributeRankRewardsAdmin(conn, payload = {}) {
  const kind = normalizeRankKind(payload?.kind);
  const enumId = Math.max(81, Math.min(87, mp.safeInt(payload?.enumId, 81)));
  const serverId = Math.max(0, mp.safeInt(payload?.serverId, 0));
  const rawTitle = String(payload?.title || "").trim();
  const rawContent = String(payload?.content || "").trim();
  const rawTiers = Array.isArray(payload?.tiers) ? payload.tiers : [];

  const validTiers = [];
  for (const t of rawTiers) {
    if (!t || typeof t !== "object") continue;
    const rankMin = Math.max(1, mp.safeInt(t.rankMin, 1));
    const rankMax = Math.max(rankMin, mp.safeInt(t.rankMax, rankMin));
    const resources = normalizeResourceList(t.resources);
    if (resources.length === 0) continue;
    validTiers.push({ rankMin, rankMax, resources });
  }
  if (validTiers.length === 0) {
    throw new Error("Vui lòng cấu hình ít nhất 1 mốc thưởng Top có phần quà!");
  }

  const maxRank = Math.max(...validTiers.map((t) => t.rankMax));
  const ranked = getTopRankingsAdmin(conn, {
    kind,
    enumId,
    serverId,
    limit: maxRank,
  }, Number.MAX_SAFE_INTEGER);

  const now = nowTs();
  const recipients = [];
  const kindLabel = RANK_KIND_LABELS[kind] || "Lực Chiến";
  const defaultTitle =
    kind === "recruit"
      ? `Thưởng Top KM Tướng (Đợt ${enumId}) - Hạng {rank}`
      : `Thưởng Top ${kindLabel} - Hạng {rank}`;
  const defaultContent =
    kind === "recruit"
      ? `Chúc mừng {name} đạt Hạng {rank} sự kiện Chiêu Mộ Thần Tướng (${enumId}) với {score} điểm!`
      : `Chúc mừng {name} đạt Hạng {rank} Bảng Xếp Hạng ${kindLabel} với {score} điểm!`;

  for (const p of ranked) {
    const tier = validTiers.find((t) => p.rank >= t.rankMin && p.rank <= t.rankMax);
    if (!tier) continue;
    const replaceVars = (tpl) =>
      tpl
        .replace(/\{rank\}/gi, String(p.rank))
        .replace(/\{score\}/gi, String(p.score))
        .replace(/\{name\}/gi, () => p.playerName);
    const entry = {
      Id: nextNumericEntityId("88"),
      Title: replaceVars(rawTitle || defaultTitle).slice(0, 100),
      Content: replaceVars(rawContent || defaultContent).slice(0, 1000),
      SendTime: now,
      ResourceList: tier.resources,
    };
    const curRows = mp.loadSharedState(conn, p.playerId, "reward_center", () => defaultRewardCenter(now));
    const arr = Array.isArray(curRows) ? curRows : [];
    arr.unshift(entry);
    mp.saveSharedState(conn, p.playerId, "reward_center", arr);
    recipients.push({
      playerId: p.playerId,
      playerName: p.playerName,
      rank: p.rank,
      score: p.score,
    });
  }

  return {
    deliveredCount: recipients.length,
    recipients,
  };
}

// ---------------------------------------------------------------------------
// 4b. PlayerCharge Order Audit & Reconciliation (admin_charge_orders)
// ---------------------------------------------------------------------------

export const listMonthCardOrders = vietqr.listMonthCardOrders;

function writeMonthCardAdmin(conn, playerId, cardId, state, expireTime, markClaimed) {
  if (!state.Cards || typeof state.Cards !== "object" || Array.isArray(state.Cards)) state.Cards = {};
  const card = state.Cards[cardId] ??= {
    CardId: cardId, BuyClaimed: true, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0,
  };
  card.ExpireTime = expireTime;
  if (markClaimed) card.BuyClaimed = true;
  mp.saveSharedState(conn, playerId, "event_card", state);
}

export function auditMonthCardsAdmin(conn, { apply = false, playerId = "" } = {}) {
  const target = String(playerId || "").trim();
  const groups = new Map();
  for (const order of listMonthCardOrders(conn)) {
    const pid = String(order.PlayerId || "").trim();
    const cardId = Number(order.CardId);
    if (!pid || (target && pid !== target) || (cardId !== 1 && cardId !== 2)) continue;
    const key = JSON.stringify([pid, cardId]);
    if (!groups.has(key)) groups.set(key, { playerId: pid, cardId, orders: [] });
    groups.get(key).orders.push(order);
  }

  const orderTime = (order) => mp.safeInt(order.ConfirmedAt || order.ReconciledAt || order.CreatedAt, 0);
  const run = () => {
    const now = nowTs();
    const mismatches = [];
    let repaired = 0;
    for (const { playerId: pid, cardId, orders } of groups.values()) {
      orders.sort((a, b) => orderTime(a) - orderTime(b));
      const duration = vietqr.CARD_MODELS_BASE[cardId].ContinueDays * 86400;
      let expected = 0;
      for (const order of orders) {
        expected = Math.max(expected, orderTime(order)) + duration;
      }
      const state = mp.loadSharedState(conn, pid, "event_card");
      const actual = mp.safeInt(state.Cards?.[cardId]?.ExpireTime, 0);
      if (expected <= now || actual >= expected - 60) continue;

      const player = mp.getPlayerRow(conn, pid);
      const playerName = String(player?.player_name || orders[orders.length - 1].PlayerName || pid);
      const mismatch = { playerId: pid, playerName, cardId, orders: orders.length, expected, actual };
      mismatches.push(mismatch);
      if (apply && player) {
        writeMonthCardAdmin(conn, pid, cardId, state, expected, false);
        appendAuditLog(conn, {
          action: "charges.month-cards.repair",
          category: "charges",
          summary: `Sửa hạn thẻ tháng của ${playerName}`,
          detail: mismatch,
        });
        repaired++;
      }
    }
    return { ok: true, scanned: groups.size, mismatches, repaired };
  };
  return apply ? withAdminSavepoint(conn, run) : run();
}

export function grantMonthCardAdmin(conn, { playerId, cardId, days } = {}) {
  const pid = String(playerId || "").trim();
  const cid = Number(cardId);
  if (cid !== 1 && cid !== 2) throw new Error("Loại thẻ tháng không hợp lệ");
  const duration = days === undefined ? vietqr.CARD_MODELS_BASE[cid].ContinueDays : Number(days);
  if (!Number.isInteger(duration) || duration < 1 || duration > 365) {
    throw new Error("Số ngày phải là số nguyên từ 1 đến 365");
  }

  return withAdminSavepoint(conn, () => {
    const player = mp.getPlayerRow(conn, pid);
    if (!player) throw new Error(`Không tìm thấy người chơi: ${pid}`);
    const playerName = String(player.player_name || pid);
    const state = mp.loadSharedState(conn, pid, "event_card");
    const actual = mp.safeInt(state.Cards?.[cid]?.ExpireTime, 0);
    const expireTime = Math.max(actual, nowTs()) + duration * 86400;
    writeMonthCardAdmin(conn, pid, cid, state, expireTime, true);
    const result = { ok: true, playerId: pid, playerName, cardId: cid, expireTime };
    appendAuditLog(conn, {
      action: "charges.month-cards.grant",
      category: "charges",
      summary: `Cấp thẻ tháng ${duration} ngày cho ${playerName}`,
      detail: result,
    });
    return result;
  });
}

function normalizeChargeOrderRow(o) {
  const createdAt = mp.safeInt(o?.CreatedAt ?? o?.ConfirmedAt, 0);
  const confirmedAt = mp.safeInt(o?.ConfirmedAt, 0);
  const status = mp.safeInt(o?.Status, confirmedAt > 0 ? 1 : 0);
  return {
    OrderId: String(o?.OrderId || ""),
    PayCode: String(o?.PayCode || ""),
    PlayerId: String(o?.PlayerId || ""),
    PlayerName: String(o?.PlayerName || ""),
    ServerId: mp.safeInt(o?.ServerId, 1),
    ProductId: String(o?.ProductId || ""),
    ProductLabel: String(o?.ProductLabel || ""),
    IsMonthCard: Boolean(o?.IsMonthCard),
    CardId: mp.safeInt(o?.CardId, 0),
    ChargePoint: mp.safeInt(o?.ChargePoint, 0),
    AmountVnd: mp.safeInt(o?.AmountVnd, 0),
    PaidVnd: mp.safeInt(o?.PaidVnd, 0),
    Provider: String(o?.Provider || ""),
    GatewayTxId: String(o?.GatewayTxId || ""),
    Source: String(o?.Source || ""),
    BaseDiamond: mp.safeInt(o?.BaseDiamond, 0),
    BonusDiamond: mp.safeInt(o?.BonusDiamond, 0),
    TotalDiamond: mp.safeInt(o?.TotalDiamond, mp.safeInt(o?.BaseDiamond, 0) + mp.safeInt(o?.BonusDiamond, 0)),
    IsFirstDouble: Boolean(o?.IsFirstDouble),
    VipBefore: mp.safeInt(o?.VipBefore, 0),
    VipAfter: mp.safeInt(o?.VipAfter, 0),
    ...(o?.IsBattlePass ? { IsBattlePass: true } : {}),
    Status: status, // 0 = pending, 1 = confirmed, -1 = rejected
    Reconciled: Boolean(o?.Reconciled),
    ReconciledAt: mp.safeInt(o?.ReconciledAt, 0),
    ReconcileNote: String(o?.ReconcileNote || ""),
    CreatedAt: createdAt,
    CreatedAtStr: createdAt > 0 ? formatVietnamTime(createdAt) : "",
    ConfirmedAt: confirmedAt,
    ConfirmedAtStr: confirmedAt > 0 ? formatVietnamTime(confirmedAt) : "",
    ManualGrant: Boolean(o?.ManualGrant),
  };
}

function getManualPackPrice(cfg, chargePoint) {
  const prod = vietqr.CHARGE_PRODUCTS_BASE.find((p) => p.ChargePoint === chargePoint);
  return prod ? vietqr.resolveProductSpec(cfg, { productId: prod.ProductId }).PriceVnd : 0;
}

function collectChargeOrders(conn) {
  if (!conn) return { allOrders: [], deletedIds: new Set() };

  const ledger = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", () => ({ orders: [] }));
  const deletedIds = new Set(Array.isArray(ledger?.deletedOrderIds) ? ledger.deletedOrderIds : []);
  const ledgerOrders = Array.isArray(ledger?.orders) ? ledger.orders : [];
  let cfg;
  const normalizeOrder = (raw) => {
    const o = normalizeChargeOrderRow(raw);
    if (!o.OrderId.startsWith("ADM-") || Object.hasOwn(raw, "PaidVnd")) return o;

    const codes = new Set(o.ReconcileNote.toUpperCase().match(/\b(?:VQR-[A-Z0-9]+-\d+|[A-Z0-9]+)\b/g));
    const linked = ledgerOrders.find((other) => {
      const orderId = String(other?.OrderId || "");
      const payCode = String(other?.PayCode || "").toUpperCase();
      return orderId && orderId !== o.OrderId
        && (codes.has(payCode) || (orderId.startsWith("VQR-") && codes.has(orderId.toUpperCase())));
    });
    if (linked) {
      const order = normalizeChargeOrderRow(linked);
      o.PaidVnd = order.Status === 1 ? 0 : order.AmountVnd;
    } else if (!/\b(?:VQR-[A-Z0-9-]+|INU[A-Z0-9]{5,8})\b/i.test(o.ReconcileNote)) {
      cfg ??= vietqr.getPaymentConfig(conn);
      o.PaidVnd = getManualPackPrice(cfg, o.ChargePoint);
    }
    return o;
  };

  const byId = new Map();
  for (const raw of ledgerOrders) {
    if (!raw?.OrderId || deletedIds.has(String(raw.OrderId))) continue;
    byId.set(String(raw.OrderId), normalizeOrder(raw));
  }

  // Merge any player_charge_events orders missing from global ledger
  try {
    const rows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'player_charge_events'")
      .fetchall();
    for (const r of rows) {
      const pid = String(r.player_id || "");
      if (!pid || mp.isBotPlayerId(pid)) continue;
      let st = null;
      try {
        st = JSON.parse(r.data_json || "{}");
      } catch {
        continue;
      }
      for (const h of Array.isArray(st?.OrderHistory) ? st.OrderHistory : []) {
        if (h?.OrderId && !deletedIds.has(String(h.OrderId)) && !byId.has(String(h.OrderId))) {
          byId.set(String(h.OrderId), normalizeOrder({ ...h, PlayerId: h.PlayerId || pid }));
        }
      }
      if (st?.PendingOrders && typeof st.PendingOrders === "object") {
        for (const pOrder of Object.values(st.PendingOrders)) {
          if (pOrder?.OrderId && !deletedIds.has(String(pOrder.OrderId)) && !byId.has(String(pOrder.OrderId))) {
            byId.set(String(pOrder.OrderId), normalizeOrder({ ...pOrder, PlayerId: pOrder.PlayerId || pid, Status: Math.min(0, mp.safeInt(pOrder.Status, 0)) }));
          }
        }
      }
    }
  } catch {
    // ignore
  }

  const allOrders = Array.from(byId.values()).sort(
    (a, b) => (b.ConfirmedAt || b.CreatedAt) - (a.ConfirmedAt || a.CreatedAt)
  );
  return { allOrders, deletedIds };
}

export function getChargeSalesAdmin(conn) {
  if (!conn) return { sales: [], archived: [] };
  const { allOrders, deletedIds } = collectChargeOrders(conn);
  const nameCache = new Map();
  const getPName = (pid, fallback) => {
    if (!pid) return fallback || "";
    if (nameCache.has(pid)) return nameCache.get(pid);
    let resolved = "";
    try {
      const pRow = mp.getPlayerRow(conn, pid);
      if (pRow?.player_name) resolved = String(pRow.player_name);
    } catch {
      // ignore
    }
    if (!resolved) resolved = String(fallback || pid);
    nameCache.set(pid, resolved);
    return resolved;
  };

  const resolveProductLabel = (o) => {
    if (o.IsBattlePass) return "Chiến Lệnh";
    if (o.IsMonthCard) {
      return o.ProductLabel ? String(o.ProductLabel) : `Thẻ Tháng #${mp.safeInt(o.CardId, 0)}`;
    }
    const cp = mp.safeInt(o.ChargePoint, 0);
    const baseMatch = vietqr.CHARGE_PRODUCTS_BASE.find((p) => p.ChargePoint === cp);
    if (baseMatch?.Label) return baseMatch.Label;
    if (o.ProductLabel) return String(o.ProductLabel);
    return `Gói ${cp} điểm nạp`;
  };

  const resolveVia = (o) => {
    if (o.ManualGrant || String(o.OrderId || "").startsWith("ADM-")) return "Nạp bù";
    const prov = String(o.Provider || "").toLowerCase();
    if (prov.includes("sepay")) return "SePay";
    if (prov.includes("payos")) return "PayOS";
    return "Chuyển khoản";
  };

  const sales = [];
  const knownOrderIds = new Set();
  for (const o of allOrders) {
    const oid = String(o.OrderId || "");
    if (oid) knownOrderIds.add(oid);
    if (o.Status !== 1) continue;
    const rawVnd = o.OrderId.startsWith("ADM-") ? o.PaidVnd : (o.PaidVnd || o.AmountVnd || 0);
    const vnd = Math.max(0, mp.safeInt(rawVnd, 0));
    const t = mp.safeInt(o.ConfirmedAt || o.CreatedAt, 0);
    const pid = String(o.PlayerId || "");
    const name = getPName(pid, o.PlayerName);
    const sid = mp.safeInt(o.ServerId, 1);
    const product = resolveProductLabel(o);
    const kc = mp.safeInt(o.TotalDiamond, 0);
    const via = resolveVia(o);
    sales.push({ id: oid, t, vnd, pid, name, sid, product, kc, via });
  }

  const archived = [];
  try {
    const rows = conn
      .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'player_charge_events'")
      .fetchall();
    for (const r of rows) {
      const pid = String(r.player_id || "");
      if (!pid || mp.isBotPlayerId(pid)) continue;
      let st = null;
      try {
        st = JSON.parse(r.data_json || "{}");
      } catch {
        continue;
      }
      const archMap = st?.ArchivedFirstChargePaidVnd;
      if (!archMap || typeof archMap !== "object") continue;
      let sumVnd = 0;
      let count = 0;
      for (const [oid, paid] of Object.entries(archMap)) {
        const idStr = String(oid || "");
        if (!idStr || deletedIds.has(idStr) || knownOrderIds.has(idStr)) continue;
        const v = Math.max(0, mp.safeInt(paid, 0));
        if (v > 0) {
          sumVnd += v;
          count += 1;
        }
      }
      if (count > 0 && sumVnd > 0) {
        let sid = 1;
        try {
          sid = mp.safeInt(mp.getPlayerServerId(conn, pid), 1);
        } catch {
          sid = 1;
        }
        archived.push({
          pid,
          name: getPName(pid, pid),
          sid,
          vnd: sumVnd,
          count,
        });
      }
    }
  } catch {
    // ignore
  }

  return { sales, archived };
}

export function getChargeOrdersAdmin(conn, opts = {}) {
  const empty = {
    orders: [],
    summary: {
      totalOrders: 0,
      pendingCount: 0,
      confirmedCount: 0,
      verifiedCount: 0,
      rejectedCount: 0,
      totalChargePoint: 0,
      totalDiamondGranted: 0,
    },
  };
  if (!conn) return empty;

  const { allOrders } = collectChargeOrders(conn);

  const summary = {
    totalOrders: allOrders.length,
    pendingCount: 0,
    confirmedCount: 0,
    verifiedCount: 0,
    rejectedCount: 0,
    totalChargePoint: 0,
    totalDiamondGranted: 0,
    totalRevenueVnd: 0,
  };
  for (const o of allOrders) {
    if (o.Status === 1) {
      summary.confirmedCount += 1;
      summary.totalChargePoint += o.ChargePoint;
      summary.totalDiamondGranted += o.TotalDiamond;
      summary.totalRevenueVnd += o.OrderId.startsWith("ADM-") ? o.PaidVnd : (o.PaidVnd || o.AmountVnd || 0);
      if (o.Reconciled) summary.verifiedCount += 1;
    } else if (o.Status === 0) {
      summary.pendingCount += 1;
    } else if (o.Status < 0) {
      summary.rejectedCount += 1;
    }
  }

  const q = String(opts?.q || opts?.search || "").trim().toLowerCase();
  const statusFilter = String(opts?.status || "all").trim().toLowerCase();
  const limit = Math.max(1, Math.min(300, mp.safeInt(opts?.limit, 100)));

  let filtered = allOrders;
  if (statusFilter === "pending") {
    filtered = filtered.filter((o) => o.Status === 0);
  } else if (statusFilter === "confirmed") {
    filtered = filtered.filter((o) => o.Status === 1);
  } else if (statusFilter === "verified") {
    filtered = filtered.filter((o) => o.Status === 1 && o.Reconciled);
  } else if (statusFilter === "unverified") {
    filtered = filtered.filter((o) => o.Status === 1 && !o.Reconciled);
  } else if (statusFilter === "rejected") {
    filtered = filtered.filter((o) => o.Status < 0);
  }
  if (q) {
    filtered = filtered.filter(
      (o) =>
        o.OrderId.toLowerCase().includes(q) ||
        o.PayCode.toLowerCase().includes(q) ||
        o.PlayerId.toLowerCase().includes(q) ||
        o.PlayerName.toLowerCase().includes(q) ||
        o.ProductId.toLowerCase().includes(q) ||
        o.ProductLabel.toLowerCase().includes(q) ||
        o.GatewayTxId.toLowerCase().includes(q) ||
        o.ReconcileNote.toLowerCase().includes(q)
    );
  }

  return { orders: filtered.slice(0, limit), summary };
}

function upsertGlobalChargeLedger(conn, orderEntry) {
  const ledger = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", () => ({ orders: [], processedTxIds: {} }));
  const arr = Array.isArray(ledger?.orders) ? [...ledger.orders] : [];
  const idx = arr.findIndex((o) => String(o?.OrderId || "") === String(orderEntry.OrderId));
  if (idx >= 0) {
    arr[idx] = { ...arr[idx], ...orderEntry };
  } else {
    arr.unshift(orderEntry);
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", {
    ...(ledger && typeof ledger === "object" ? ledger : {}),
    processedTxIds: ledger?.processedTxIds && typeof ledger.processedTxIds === "object" ? ledger.processedTxIds : {},
    orders: arr.slice(0, 500),
  });
}

export function deleteChargeOrdersAdmin(conn, { orderIds, allRejected } = {}) {
  const requested = new Set(Array.isArray(orderIds) ? orderIds.filter((id) => typeof id === "string" && id) : []);
  const bulk = allRejected === true;
  if (!conn || (!bulk && !requested.size)) return { deleted: 0, skipped: requested.size };

  const ledger = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", () => ({ orders: [], processedTxIds: {} }));
  const orders = Array.isArray(ledger.orders) ? ledger.orders : [];
  const deletedIds = new Set(Array.isArray(ledger.deletedOrderIds) ? ledger.deletedOrderIds : []);
  const rejected = new Set();
  const protectedIds = new Set();
  const collect = (order) => {
    if (!order?.OrderId) return;
    const id = String(order.OrderId);
    if (!bulk && !requested.has(id)) return;
    const status = mp.safeInt(order.Status, mp.safeInt(order.ConfirmedAt, 0) > 0 ? 1 : 0);
    if (status < 0) rejected.add(id);
    else protectedIds.add(id);
  };
  orders.forEach(collect);

  const states = [];
  const rows = conn
    .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'player_charge_events'")
    .fetchall();
  for (const row of rows) {
    const pid = String(row.player_id || "");
    if (!pid) continue;
    let state;
    try {
      state = JSON.parse(row.data_json || "{}");
    } catch {
      continue;
    }
    const history = Array.isArray(state?.OrderHistory) ? state.OrderHistory : [];
    const pending = state?.PendingOrders && typeof state.PendingOrders === "object"
      ? Object.entries(state.PendingOrders)
      : [];
    history.forEach(collect);
    for (const [, order] of pending) collect(order);
    states.push({ pid, state, history, pending });
  }

  const targets = new Set([...rejected].filter((id) => !protectedIds.has(id) && !deletedIds.has(id)));
  const matches = (order) => targets.has(String(order?.OrderId || ""));
  if (targets.size) {
    for (const { pid, state, history, pending } of states) {
      const keptHistory = history.filter((order) => !matches(order));
      const removedPending = pending.filter(([, order]) => matches(order));
      if (keptHistory.length === history.length && !removedPending.length) continue;
      if (keptHistory.length !== history.length) state.OrderHistory = keptHistory;
      for (const [key] of removedPending) delete state.PendingOrders[key];
      mp.saveSharedState(conn, pid, "player_charge_events", state);
    }
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", {
      ...ledger,
      orders: orders.filter((order) => !matches(order)),
      deletedOrderIds: [...deletedIds, ...targets].slice(-2000),
    });
  }
  const candidates = bulk ? new Set([...requested, ...rejected]) : requested;
  return { deleted: targets.size, skipped: candidates.size - targets.size };
}

export function getEventClaimEpochs(conn) {
  const raw = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_claim_reset", () => ({})) || {};
  const parse = (v) => Math.max(0, Math.trunc(Number(v) || 0));
  return {
    single: parse(raw.single),
    total: parse(raw.total),
    use: parse(raw.use),
  };
}

export function resetEventClaimsAdmin(conn, kinds) {
  const allowed = ["single", "total", "use"];
  const validKinds = Array.isArray(kinds) ? kinds.filter((k) => allowed.includes(k)) : [];
  if (!validKinds.length) {
    throw new Error("Chọn ít nhất một loại sự kiện");
  }
  const current = getEventClaimEpochs(conn);
  const now = nowTs();
  const next = { ...current };
  for (const k of validKinds) {
    next[k] = Math.max((current[k] || 0) + 1, now);
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_claim_reset", next);
  return next;
}

export function revokeChargeOrderAdmin(conn, { orderId } = {}) {
  orderId = String(orderId || "").trim();
  if (!orderId) throw new Error("Thiếu mã đơn nạp để thu hồi!");

  const runInSavepoint = () => {
    conn.execute("SAVEPOINT revoke_charge_order");
    try {
      const ledger = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", () => ({ orders: [], processedTxIds: {} }));
      if (!Array.isArray(ledger.orders)) ledger.orders = [];
      const matchesOrder = (o) => String(o?.OrderId || "") === orderId;
      const idx = ledger.orders.findIndex(matchesOrder);
      let order = ledger.orders[idx];
      let pid = String(order?.PlayerId || "").trim();

      if (!order) {
        const rows = conn
          .execute("SELECT player_id, data_json FROM player_feature_state WHERE feature = 'player_charge_events'")
          .fetchall();
        for (const row of rows) {
          let state;
          try {
            state = JSON.parse(row.data_json || "{}");
          } catch {
            continue;
          }
          order = Array.isArray(state?.OrderHistory) ? state.OrderHistory.find(matchesOrder) : undefined;
          if (order) {
            pid = String(row.player_id || "").trim();
            break;
          }
        }
      }

      if (!order) throw new Error(`Không tìm thấy đơn nạp: ${orderId}`);
      if (order.Status !== 1) throw new Error("Chỉ có thể thu hồi đơn nạp đã xác nhận!");
      const pRow = mp.getPlayerRow(conn, pid);
      if (!pRow) throw new Error(`Không tìm thấy người chơi: ${pid}`);

      const now = nowTs();
      const playerName = String(pRow.player_name || order.PlayerName || pid);
      const subtract = (value, amount) => Math.max(0, mp.safeInt(value, 0) - amount);
      const chargePoint = subtract(order.ChargePoint, 0);
      const totalDiamond = subtract(order.TotalDiamond, 0);
      const vipExpGain = Math.max(10, chargePoint * 10);
      const curDiamond = subtract(pRow.diamond, 0);
      const diamondRemoved = Math.min(curDiamond, totalDiamond);
      const diamondShortfall = totalDiamond - diamondRemoved;
      const vipBefore = subtract(pRow.vip, 0);
      const chargeState = mp.loadSharedState(conn, pid, "player_charge_events", () => ({}));
      const paidVipBefore = vipFromVnd(paidTotalVnd(chargeState));
      chargeState.VipEXP = subtract(chargeState.VipEXP, vipExpGain);
      chargeState.TotalChargePoint = subtract(chargeState.TotalChargePoint, chargePoint);

      chargeState.OrderHistory = (Array.isArray(chargeState.OrderHistory) ? chargeState.OrderHistory : [])
        .filter((o) => !matchesOrder(o));
      if (chargeState.ArchivedFirstChargePaidVnd) delete chargeState.ArchivedFirstChargePaidVnd[orderId];
      const vipAfter = vipBefore > paidVipBefore
        ? vipBefore
        : Math.min(vipBefore, vipFromVnd(paidTotalVnd(chargeState)));
      chargeState.Orders = (Array.isArray(chargeState.Orders) ? chargeState.Orders : [])
        .filter((id) => String(id) !== orderId);
      if (chargeState.PendingOrders) delete chargeState.PendingOrders[orderId];
      const confirmedHistory = chargeState.OrderHistory.filter((o) => o?.Status === 1);
      if (order.IsFirstDouble && Array.isArray(chargeState.FirstUsedProducts)
        && !confirmedHistory.some((o) => o.ProductId === order.ProductId)) {
        chargeState.FirstUsedProducts = chargeState.FirstUsedProducts.filter((id) => id !== order.ProductId);
      }
      if (order.IsFirstDouble && chargeState.DoubleUsedAt && typeof chargeState.DoubleUsedAt === "object") {
        // Cập nhật mốc thời gian x2 dựa trên lịch sử đơn hàng đã xác nhận
        const lastDouble = confirmedHistory.reduce((max, o) => (o.IsFirstDouble && o.ProductId === order.ProductId) ? Math.max(max, mp.safeInt(o.ConfirmedAt, 0)) : max, 0);
        if (lastDouble > 0) { chargeState.DoubleUsedAt[order.ProductId] = lastDouble; } else { delete chargeState.DoubleUsedAt[order.ProductId]; }
      }
      mp.saveSharedState(conn, pid, "player_charge_events", chargeState);
      conn.execute("UPDATE players SET diamond = ?, vip = ? WHERE player_id = ?", [curDiamond - diamondRemoved, vipAfter, pid]);

      const fc = mp.loadSharedState(conn, pid, "player_charge", () => ({}));
      fc.ChargeNum = subtract(fc.ChargeNum, chargePoint);
      mp.saveSharedState(conn, pid, "player_charge", fc);
      syncFirstChargeGifts(conn, pid, chargeState, vietqr.getPaymentConfig(conn).pricesVnd, true);

      const todayVn = Math.floor((now + 7 * 3600) / 86400);
      const confirmedAt = mp.safeInt(order.ConfirmedAt, 0);
      const confirmedToday = confirmedAt > 0 && Math.floor((confirmedAt + 7 * 3600) / 86400) === todayVn;
      const tc = mp.loadSharedState(conn, pid, "timed_charge", () => ({}));
      tc.ChargeNum = subtract(tc.ChargeNum, chargePoint);
      tc.MaxSingle = confirmedHistory.reduce((max, o) => Math.max(max, mp.safeInt(o.ChargePoint, 0)), 0);
      if (confirmedToday && mp.safeInt(tc.LastChargeDay, -1) === todayVn) {
        tc.DailyCharge = subtract(tc.DailyCharge, chargePoint);
        if (tc.DailyCharge < 6 && mp.safeInt(tc.DailyCountedDay, -1) === todayVn) {
          tc.DailyCountedDay = -1;
          tc.ChargeDays = subtract(tc.ChargeDays, 1);
        }
      }
      mp.saveSharedState(conn, pid, "timed_charge", tc);

      if (confirmedToday) {
        const giftSt = mp.loadSharedState(conn, pid, "timed_charge_gift", () => ({}));
        if (mp.safeInt(giftSt.LastResetDay, -1) === todayVn && giftSt.QualCounts && typeof giftSt.QualCounts === "object") {
          for (const tierAmt of [6, 30, 98, 198, 328, 648]) {
            if (chargePoint >= tierAmt) giftSt.QualCounts[tierAmt] = subtract(giftSt.QualCounts[tierAmt], 1);
          }
          mp.saveSharedState(conn, pid, "timed_charge_gift", giftSt);
        }
      }

      const milSt = mp.loadSharedState(conn, pid, "v600_millionaire", () => ({}));
      milSt.ChargeMoney = subtract(milSt.ChargeMoney, chargePoint);
      mp.saveSharedState(conn, pid, "v600_millionaire", milSt);
      const diceToRemove = Math.floor(chargePoint / 6);
      const itemsToRemove = orderId.startsWith("ADM-") ? diceToRemove : Math.floor(subtract(order.PaidVnd, 0) / 20000);
      for (const [mid, qty] of [[16050103, diceToRemove], [16050061, itemsToRemove], [16050027, itemsToRemove]]) {
        if (!qty) continue;
        const exProp = conn.execute(
          "SELECT id, num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ? LIMIT 1",
          [pid, mid]
        ).fetchone();
        if (exProp) {
          conn.execute(
            "UPDATE player_goods SET num = ? WHERE player_id = ? AND id = ?",
            [subtract(exProp.num, qty), pid, exProp.id]
          );
        }
      }

      const sc = mp.loadSharedState(conn, pid, "timed_charge_score", () => ({}));
      sc.Score = subtract(sc.Score, vipExpGain);
      sc.EarnedScore = subtract(sc.EarnedScore, vipExpGain);
      sc.RankScore = subtract(sc.RankScore, vipExpGain);
      mp.saveSharedState(conn, pid, "timed_charge_score", sc);

      const rankScope = mp.serverScope(mp.getPlayerServerId(conn, pid));
      const rankShared = mp.loadSharedState(conn, rankScope, "shared_timed_score_rank", () => ({}));
      if (rankShared.scores?.[pid]) {
        rankShared.scores[pid].Score = sc.EarnedScore;
        rankShared.scores[pid].UpdatedAt = now;
        mp.saveSharedState(conn, rankScope, "shared_timed_score_rank", rankShared);
      }

      if (order.IsMonthCard) {
        const cSpec = vietqr.CARD_MODELS_BASE[mp.safeInt(order.CardId, 0) === 2 ? 2 : 1];
        const cardState = mp.loadSharedState(conn, pid, "event_card", () => ({}));
        const card = cardState.Cards?.[cSpec.CardId];
        if (card) {
          card.ExpireTime = subtract(card.ExpireTime, cSpec.ContinueDays * 86400);
          mp.saveSharedState(conn, pid, "event_card", cardState);
        }
      }
      if (order.IsBattlePass && !order.BattlePassFallback) {
        revokeBattlePassPremium(conn, pid, mp.safeInt(order.BattlePassSeason, 0));
      }

      const revoked = {
        ...order,
        PlayerId: pid,
        Status: -2,
        Reconciled: true,
        ReconcileNote: "Admin thu hồi đơn",
        RevokedAt: now,
      };
      if (idx >= 0) ledger.orders[idx] = revoked;
      else ledger.orders.unshift(revoked);
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", ledger);
      conn.execute(
        "INSERT OR IGNORE INTO player_feature_state (player_id, feature, data_json) VALUES (?, ?, ?)",
        [mp.GLOBAL_SCOPE, `vietqr_claim:${orderId}`, JSON.stringify({ orderId, at: now })]
      );

      conn.execute("RELEASE SAVEPOINT revoke_charge_order");
      return { orderId, playerId: pid, playerName, diamondRemoved, diamondShortfall, vipBefore, vipAfter };
    } catch (err) {
      try {
        conn.execute("ROLLBACK TO SAVEPOINT revoke_charge_order");
        conn.execute("RELEASE SAVEPOINT revoke_charge_order");
      } catch {}
      throw err;
    }
  };
  return typeof conn.withWriteCheckpoint === "function" ? conn.withWriteCheckpoint(runInSavepoint) : runInSavepoint();
}

export function reconcileChargeOrderAdmin(conn, payload = {}) {
  const action = String(payload?.action ?? "mark_verified").trim().toLowerCase();
  if (!["grant_manual", "reject", "confirm", "mark_verified"].includes(action)) {
    throw new Error("Thao tác đối soát không hợp lệ!");
  }
  const note = String(payload?.note || "").trim().slice(0, 200);
  const now = nowTs();

  if (action === "grant_manual") return withAdminSavepoint(conn, () => {
    const pid = String(payload?.playerId ?? payload?.player_id ?? "").trim();
    if (!pid) throw new Error("Thiếu playerId để nạp bù!");
    const paidVnd = payload?.paidVnd;
    if (paidVnd !== undefined && (!Number.isSafeInteger(paidVnd) || paidVnd < 0)) {
      throw new Error("paidVnd phải là số nguyên an toàn không âm!");
    }
    let requestId;
    if (payload.requestId !== undefined) {
      requestId = typeof payload.requestId === "string" ? payload.requestId.trim() : "";
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(requestId)) {
        throw new Error("requestId không hợp lệ!");
      }
      const ledger = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", () => ({ orders: [], processedTxIds: {} }));
      const existing = Array.isArray(ledger?.orders)
        ? ledger.orders.find((o) => o?.PlayerId === pid && o.RequestId === requestId)
        : undefined;
      if (existing) {
        return {
          ok: true,
          action,
          orderId: existing.OrderId,
          playerId: pid,
          playerName: existing.PlayerName,
          totalDiamond: existing.TotalDiamond,
          vipBefore: existing.VipBefore,
          vipAfter: existing.VipAfter,
          order: normalizeChargeOrderRow(existing),
          duplicate: true,
        };
      }
    }
    const pRow = mp.getPlayerRow(conn, pid);
    if (!pRow) throw new Error(`Không tìm thấy người chơi: ${pid}`);
    const chargePoint = Math.max(1, mp.safeInt(payload?.chargePoint, 0));
    const baseDiamond = Math.max(1, mp.safeInt(payload?.diamond, chargePoint * 10));
    const bonusDiamond = Math.max(0, mp.safeInt(payload?.bonusDiamond, 0));
    const totalDiamond = baseDiamond + bonusDiamond;
    const vipExpGain = chargePoint * 10;
    let productId = String(payload?.productId || `manual_${chargePoint}`);
    let isFirstDoubleManual = false;

    const chargeState = mp.loadSharedState(conn, pid, "player_charge_events", () => ({
      Orders: [],
      PendingOrders: {},
      OrderHistory: [],
      FirstUsedProducts: [],
      VipEXP: 0,
      TotalChargePoint: 0,
    }));
    if (!Array.isArray(chargeState.Orders)) chargeState.Orders = [];
    if (!Array.isArray(chargeState.OrderHistory)) chargeState.OrderHistory = [];
    if (!Array.isArray(chargeState.FirstUsedProducts)) chargeState.FirstUsedProducts = [];
    restoreFirstDoubleUsed(chargeState);

    if (payload?.firstDouble === true) {
      const doubleProductId = `com.inuyasha.tier${chargePoint}`;
      if (![3, 6, 30, 98, 198, 328, 648].includes(chargePoint)) {
        throw new Error("Gói này không có ưu đãi x2 nạp đầu!");
      }
      if (usedDoubleProducts(chargeState, doublePhaseStart(conn)).has(doubleProductId)) {
        throw new Error("Gói này đã dùng ưu đãi x2 nạp đầu rồi!");
      }
      markDoubleUsed(chargeState, doubleProductId, nowTs());
      productId = doubleProductId;
      isFirstDoubleManual = true;
    }

    const curDiamond = mp.safeInt(pRow.diamond, 0);
    const curVip = mp.safeInt(pRow.vip, 0);
    const nextDiamond = curDiamond + totalDiamond;
    const curVipExp = mp.safeInt(chargeState.VipEXP, 0);
    const curChargePoint = mp.safeInt(chargeState.TotalChargePoint, 0);
    const nextVipExp = curVipExp + vipExpGain;
    const nextChargePoint = curChargePoint + chargePoint;
    if (![totalDiamond, vipExpGain, curDiamond, nextDiamond, curVipExp, nextVipExp,
      curChargePoint, nextChargePoint].every(Number.isSafeInteger)) {
      throw new Error("Giá trị nạp bù vượt giới hạn số nguyên an toàn!");
    }
    const addChargeCounter = (value, gain) => Math.min(Number.MAX_SAFE_INTEGER, mp.safeInt(value, 0) + gain);
    const orderPaidVnd = paidVnd ?? 0;
    const nextVip = Math.max(curVip, vipFromVnd(paidTotalVnd(chargeState) + orderPaidVnd));
    conn.execute("UPDATE players SET diamond = ?, vip = ? WHERE player_id = ?", [nextDiamond, nextVip, pid]);

    // Sync FirstCharge, TimedCharge, TimedChargeGift & TimedChargeScore
    const fc = mp.loadSharedState(conn, pid, "player_charge", () => ({ ChargeNum: 0, DrawNums: [] }));
    fc.ChargeNum = addChargeCounter(fc.ChargeNum, chargePoint);
    mp.saveSharedState(conn, pid, "player_charge", fc);

    const todayVn = Math.floor((now + 7 * 3600) / 86400);
    const tc = mp.loadSharedState(conn, pid, "timed_charge", () => ({
      ChargeDays: 0, ChargeNum: 0, MaxSingle: 0, LastChargeDay: -1, DailyCharge: 0, DailyCountedDay: -1,
      DaysClaimed: [], SingleClaimedIds: [], TotalClaimed: [],
    }));
    tc.ChargeNum = addChargeCounter(tc.ChargeNum, chargePoint);
    tc.MaxSingle = Math.max(mp.safeInt(tc.MaxSingle, 0), chargePoint);
    if (mp.safeInt(tc.LastChargeDay, -1) !== todayVn) {
      tc.LastChargeDay = todayVn;
      tc.DailyCharge = chargePoint;
    } else {
      tc.DailyCharge = addChargeCounter(tc.DailyCharge, chargePoint);
    }
    if (tc.DailyCharge >= 6 && mp.safeInt(tc.DailyCountedDay, -1) !== todayVn) {
      tc.DailyCountedDay = todayVn;
      tc.ChargeDays = addChargeCounter(tc.ChargeDays, 1);
    }
    mp.saveSharedState(conn, pid, "timed_charge", tc);

    const giftSt = mp.loadSharedState(conn, pid, "timed_charge_gift", () => ({ QualCounts: {}, ClaimedIds: [], LastResetDay: todayVn }));
    if (mp.safeInt(giftSt.LastResetDay, -1) !== todayVn) {
      giftSt.QualCounts = {};
      giftSt.ClaimedIds = [];
      giftSt.LastResetDay = todayVn;
    }
    if (!giftSt.QualCounts || typeof giftSt.QualCounts !== "object") giftSt.QualCounts = {};
    for (const tierAmt of [6, 30, 98, 198, 328, 648]) {
      if (chargePoint >= tierAmt) {
        giftSt.QualCounts[String(tierAmt)] = addChargeCounter(giftSt.QualCounts[String(tierAmt)], 1);
      }
    }
    mp.saveSharedState(conn, pid, "timed_charge_gift", giftSt);

    // Sync Millionaire (Đại Phú Ông) ChargeMoney + 1 Dice (16050103) per 6 CP
    const milSt = mp.loadSharedState(conn, pid, "v600_millionaire", () => ({
      Info: { ActivityId: 1, LatticeNum: 1, CircleNum: 0, DiceNum: 0, Reward: "", RewardIdStr: "", EndDate: now + 7 * 86400 },
      ChargeMoney: 0,
      DiceCarryCp: 0,
    }));
    milSt.ChargeMoney = addChargeCounter(milSt.ChargeMoney, chargePoint);
    const totalMilCp = addChargeCounter(milSt.DiceCarryCp, chargePoint);
    const diceToGrant = Math.floor(totalMilCp / 6);
    milSt.DiceCarryCp = totalMilCp % 6;
    mp.saveSharedState(conn, pid, "v600_millionaire", milSt);
    if (diceToGrant > 0) {
      // Grant 1 Dice (16050103) + 1 Golden Hammer (16050061) + 1 LuckDraw Ticket (16050027) per 6 CP (= 20k VND)
      for (const [mid, tag] of [[16050103, "dice"], [16050061, "hammer"], [16050027, "ticket"]]) {
        const exProp = conn.execute(
          "SELECT id, num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ? LIMIT 1",
          [pid, mid]
        ).fetchone();
        if (exProp) {
          conn.execute(
            "UPDATE player_goods SET num = ? WHERE player_id = ? AND id = ?",
            [Math.min(Number.MAX_SAFE_INTEGER, mp.safeInt(exProp.num, 0) + diceToGrant), pid, exProp.id]
          );
        } else {
          conn.execute(
            "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, 'props', ?, ?)",
            [pid, `${tag}_${now}_${Math.floor(Math.random() * 1e6)}`, mid, Math.min(Number.MAX_SAFE_INTEGER, diceToGrant)]
          );
        }
      }
    }

    const sc = mp.loadSharedState(conn, pid, "timed_charge_score", () => ({ Score: 0, EarnedScore: 0, RankScore: 0, Bought: {}, RankRewardClaimed: false }));
    sc.Score = addChargeCounter(sc.Score, vipExpGain);
    sc.EarnedScore = addChargeCounter(Math.max(mp.safeInt(sc.EarnedScore, 0), mp.safeInt(sc.RankScore, 0)), vipExpGain);
    sc.RankScore = sc.EarnedScore;
    mp.saveSharedState(conn, pid, "timed_charge_score", sc);

    const sidRank = mp.getPlayerServerId(conn, pid);
    const rankShared = mp.loadSharedState(conn, mp.serverScope(sidRank), "shared_timed_score_rank", () => ({ scores: {} }));
    if (!rankShared.scores || typeof rankShared.scores !== "object") rankShared.scores = {};
    rankShared.scores[pid] = {
      PlayerId: pid,
      PlayerName: String(pRow.player_name || pid),
      Score: sc.EarnedScore,
      UpdatedAt: now,
    };
    mp.saveSharedState(conn, mp.serverScope(sidRank), "shared_timed_score_rank", rankShared);

    const sid = mp.getPlayerServerId(conn, pid);
    const orderId = `ADM-${now}-${uuid4().slice(0, 6).toUpperCase()}`;
    const rec = {
      OrderId: orderId,
      ...(requestId ? { RequestId: requestId } : {}),
      PlayerId: pid,
      PlayerName: String(pRow.player_name || pid),
      ServerId: sid,
      ProductId: productId,
      IsMonthCard: false,
      CardId: 0,
      ChargePoint: chargePoint,
      PaidVnd: orderPaidVnd,
      BaseDiamond: baseDiamond,
      BonusDiamond: bonusDiamond,
      TotalDiamond: totalDiamond,
      IsFirstDouble: isFirstDoubleManual,
      VipBefore: curVip,
      VipAfter: nextVip,
      VipEXP: nextVipExp,
      Status: 1,
      Reconciled: true,
      ReconciledAt: now,
      ReconcileNote: note || "Admin nạp bù thủ công",
      ManualGrant: true,
      CreatedAt: now,
      ConfirmedAt: now,
    };
    chargeState.VipEXP = nextVipExp;
    chargeState.TotalChargePoint = nextChargePoint;
    chargeState.Orders.push(orderId);
    chargeState.OrderHistory.unshift(rec);
    trimFirstChargeOrderHistory(chargeState);
    mp.saveSharedState(conn, pid, "player_charge_events", chargeState);
    upsertGlobalChargeLedger(conn, rec);
    syncFirstChargeGifts(conn, pid, chargeState, vietqr.getPaymentConfig(conn).pricesVnd);

    return {
      ok: true,
      action,
      orderId,
      playerId: pid,
      playerName: rec.PlayerName,
      totalDiamond,
      vipBefore: curVip,
      vipAfter: nextVip,
      order: normalizeChargeOrderRow(rec),
    };
  });

  const orderId = String(payload?.orderId ?? payload?.OrderId ?? "").trim();
  if (!orderId) throw new Error("Thiếu orderId để đối soát!");

  const { orders } = getChargeOrdersAdmin(conn, { q: orderId, limit: 50 });
  const target = orders.find((o) => o.OrderId === orderId);
  if (!target) throw new Error(`Không tìm thấy đơn nạp: ${orderId}`);

  if (action === "mark_verified" && target.Status !== 1) {
    throw new Error("Chỉ có thể đối soát đơn nạp đã xác nhận!");
  }

  const pid = target.PlayerId;
  const pRow = mp.getPlayerRow(conn, pid);
  const chargeState = mp.loadSharedState(conn, pid, "player_charge_events", () => ({
    Orders: [],
    PendingOrders: {},
    OrderHistory: [],
    FirstUsedProducts: [],
    VipEXP: 0,
    TotalChargePoint: 0,
  }));
  if (!Array.isArray(chargeState.Orders)) chargeState.Orders = [];
  if (!Array.isArray(chargeState.OrderHistory)) chargeState.OrderHistory = [];
  if (!Array.isArray(chargeState.FirstUsedProducts)) chargeState.FirstUsedProducts = [];
  if (!chargeState.PendingOrders || typeof chargeState.PendingOrders !== "object") chargeState.PendingOrders = {};

  if (action === "reject") {
    if (target.Status === 1) throw new Error("Đơn nạp đã cộng Kim Cương, không thể hủy!");
    delete chargeState.PendingOrders[orderId];
    const updated = {
      ...target,
      Status: -1,
      Reconciled: true,
      ReconciledAt: now,
      ReconcileNote: note || "Admin từ chối / hủy đơn treo",
    };
    mp.saveSharedState(conn, pid, "player_charge_events", chargeState);
    upsertGlobalChargeLedger(conn, updated);
    return {
      ok: true,
      action,
      orderId,
      playerId: pid,
      playerName: updated.PlayerName,
      order: normalizeChargeOrderRow(updated),
    };
  }

  if (action === "confirm") {
    if (target.Status === 1) {
      // Idempotent: already confirmed -> mark verified
      const verified = {
        ...target,
        Reconciled: true,
        ReconciledAt: now,
        ReconcileNote: note || target.ReconcileNote || "Đã đối soát (đơn đã xác nhận trước đó)",
      };
      const histIdx = chargeState.OrderHistory.findIndex((h) => String(h?.OrderId) === orderId);
      if (histIdx >= 0) chargeState.OrderHistory[histIdx] = { ...chargeState.OrderHistory[histIdx], ...verified };
      mp.saveSharedState(conn, pid, "player_charge_events", chargeState);
      upsertGlobalChargeLedger(conn, verified);
      return {
        ok: true,
        action: "mark_verified",
        alreadyConfirmed: true,
        orderId,
        playerId: pid,
        playerName: verified.PlayerName,
        order: normalizeChargeOrderRow(verified),
      };
    }
    if (!pRow) throw new Error(`Không tìm thấy người chơi ${pid} để cộng Kim Cương!`);

    const fulfilled = vietqr.fulfillChargeOrder(conn, {
      orderId,
      paidVnd: mp.safeInt(payload?.paidVnd, target.PaidVnd || target.AmountVnd || 0),
      provider: target.Provider || "admin",
      note: note || "Admin xác nhận & cộng Kim Cương đơn nạp",
      manualByAdmin: true,
    });
    if (!fulfilled?.ok) {
      throw new Error(fulfilled?.message || "Không thể xác nhận đơn nạp!");
    }
    return {
      ok: true,
      action,
      orderId,
      playerId: pid,
      playerName: fulfilled.playerName || target.PlayerName || pid,
      totalDiamond: fulfilled.totalDiamond || 0,
      vipBefore: fulfilled.vipBefore || 0,
      vipAfter: fulfilled.vipAfter || 0,
      order: normalizeChargeOrderRow(fulfilled.order || target),
    };
  }

  // Default: mark_verified
  const verified = {
    ...target,
    Reconciled: true,
    ReconciledAt: now,
    ReconcileNote: note || target.ReconcileNote || "Đã đối soát hợp lệ",
  };
  const histIdx = chargeState.OrderHistory.findIndex((h) => String(h?.OrderId) === orderId);
  if (histIdx >= 0) {
    chargeState.OrderHistory[histIdx] = { ...chargeState.OrderHistory[histIdx], ...verified };
    mp.saveSharedState(conn, pid, "player_charge_events", chargeState);
  }
  upsertGlobalChargeLedger(conn, verified);
  return {
    ok: true,
    action: "mark_verified",
    orderId,
    playerId: pid,
    playerName: verified.PlayerName,
    order: normalizeChargeOrderRow(verified),
  };
}

// ---------------------------------------------------------------------------
// 5. Backup & Restore JSON
// ---------------------------------------------------------------------------

export function exportAdminBackup(conn) {
  const now = nowTs();
  return {
    schemaVersion: 1,
    exportedAt: formatVietnamTime(now),
    systemConfig: getSystemConfig(conn),
    events: getAdminEvents(conn),
    modules: getAdminModules(conn),
    notices: getAdminNotices(conn),
    giftcodes: getGiftCodes(conn),
    servers: getAdminServers(conn),
    chatModeration: getChatModeration(conn),
  };
}

export function importAdminBackup(conn, data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Dữ liệu backup JSON không hợp lệ!");
  }
  if (data.schemaVersion !== undefined && mp.safeInt(data.schemaVersion, 0) !== 1) {
    throw new Error(`Phiên bản schemaVersion không được hỗ trợ: ${data.schemaVersion}`);
  }

  const restoredSections = [];
  if (data.systemConfig && typeof data.systemConfig === "object" && !Array.isArray(data.systemConfig)) {
    saveSystemConfig(conn, data.systemConfig);
    restoredSections.push("systemConfig");
  }
  if (Array.isArray(data.events)) {
    saveAdminEvents(conn, data.events);
    restoredSections.push("events");
  }
  if (Array.isArray(data.modules)) {
    saveAdminModules(conn, data.modules);
    restoredSections.push("modules");
  }
  if (Array.isArray(data.notices)) {
    saveAdminNotices(conn, data.notices);
    restoredSections.push("notices");
  }
  if (Array.isArray(data.giftcodes)) {
    saveGiftCodes(conn, data.giftcodes);
    restoredSections.push("giftcodes");
  }
  if (Array.isArray(data.servers)) {
    saveAdminServers(conn, data.servers);
    restoredSections.push("servers");
  }
  if (data.chatModeration && typeof data.chatModeration === "object" && !Array.isArray(data.chatModeration)) {
    saveChatModeration(conn, data.chatModeration);
    restoredSections.push("chatModeration");
  }

  if (restoredSections.length === 0) {
    throw new Error("File backup không chứa mục cấu hình hợp lệ nào!");
  }

  // Refresh live caches and bump sync version
  getSystemConfig(conn);
  getActiveTimedActivityOpenInfo(conn);
  getEffectiveModulesInfo(conn);
  const syncVersion = bumpLiveSyncVersion();

  return {
    ok: true,
    schemaVersion: 1,
    restoredSections,
    syncVersion,
  };
}

const DB_TABLE_DOCS = [
  { name: "accounts", kind: "table", viName: "Tài khoản đăng nhập", pk: "account_id", idRule: "00000001+ (8 số tăng dần)", desc: "Lưu tên đăng nhập, mật khẩu băm, token đăng nhập nhanh và ngày tạo." },
  { name: "sessions", kind: "table", viName: "Phiên đăng nhập", pk: "session_id", idRule: "16 chữ số ngẫu nhiên", desc: "Phiên kết nối hiện tại của người chơi (hết hạn sau 7 ngày)." },
  { name: "players", kind: "table", viName: "Hồ sơ nhân vật", pk: "player_id", idRule: "00000001+ (8 số tăng dần)", desc: "Cấp độ, VIP, Vàng, Kim Cương, Lực Chiến, Thể Lực, Tinh Lực theo từng Server." },
  { name: "player_slots", kind: "table", viName: "Đội hình 6 ô ra trận", pk: "(player_id, slot_id)", idRule: "slot 1..6 + FK mã số", desc: "6 vị trí ra trận và ID Tướng / 4 món Trang bị / 2 Bảo vật đang mặc." },
  { name: "player_heroes", kind: "table", viName: "Kho Tướng sở hữu", pk: "id", idRule: "10000001+ (đầu số 1)", desc: "Danh sách từng Tướng của người chơi (cấp, bậc, luyện thể, chỉ số)." },
  { name: "player_equips", kind: "table", viName: "Kho Trang bị", pk: "id", idRule: "20000001+ (đầu số 2)", desc: "Vũ khí, Mũ, Áo, Dây chuyền (mỗi món 1 dòng riêng để nâng cấp/tẩy luyện)." },
  { name: "player_treasures", kind: "table", viName: "Kho Bảo vật", pk: "id", idRule: "30000001+ (đầu số 3)", desc: "Sách và Thú cưỡi của từng người chơi." },
  { name: "player_goods", kind: "table", viName: "Túi đồ xếp chồng", pk: "(player_id, category, goods_model_id)", idRule: "id: 40000001+ (đầu số 4)", desc: "Đạo cụ, Mảnh tướng, Mảnh trang bị, Mảnh bảo vật, Nguyên liệu chuyển sinh." },
  { name: "player_chapters", kind: "table", viName: "Tiến độ Chương ải", pk: "(player_id, chapter_id)", idRule: "chapter_id số nguyên", desc: "Số sao đạt được và trạng thái nhận rương của mỗi chương cốt truyện." },
  { name: "player_battle_nodes", kind: "table", viName: "Chi tiết từng Ải", pk: "(player_id, mode, chapter_id, node_id)", idRule: "node_id số nguyên", desc: "Trạng thái mở/vượt ải, số sao và lượt đánh trong ngày." },
  { name: "player_guides", kind: "table", viName: "Hướng dẫn tân thủ", pk: "(player_id, guide_id)", idRule: "guide_id số nguyên", desc: "Đánh dấu các bước hướng dẫn tân thủ đã hoàn thành." },
  { name: "player_feature_state", kind: "table", viName: "Dữ liệu tính năng (JSON)", pk: "(player_id, feature)", idRule: "Đá 5x, Pet 6x, Mệnh 7x, Chiến Hồn 8x", desc: "Kho phụ dạng JSON (Đá, Pet, Chuyển sinh, Thần Binh, Bang Hội, Config Admin __global__)." },
  { name: "player_lv_relation", kind: "table", viName: "Bảng EXP & mốc cấp", pk: "lv", idRule: "lv 1..120+", desc: "Bảng cấu hình EXP lên cấp và giới hạn ô trang bị/đá theo cấp." },
  { name: "v_tai_khoan", kind: "view", viName: "View: Tài khoản dễ đọc", pk: "ma_tai_khoan", idRule: "View SQL Tiếng Việt", desc: "Xem nhanh Tài khoản với cột Tiếng Việt và thời gian giờ VN (+7)." },
  { name: "v_ho_so_nguoi_choi", kind: "view", viName: "View: Hồ sơ Người chơi", pk: "ma_nguoi_choi", idRule: "View SQL Tiếng Việt", desc: "Nối accounts + players thành 1 bảng dễ đọc (Vàng, K.Cương, Lực Chiến)." },
  { name: "v_doi_hinh_ra_tran", kind: "view", viName: "View: Đội hình 6 ô", pk: "(ma_nguoi_choi, vi_tri)", idRule: "View SQL Tiếng Việt", desc: "Xem Tướng và Trang bị/Bảo vật đang mặc ở từng ô 1..6." },
  { name: "v_tuong_nguoi_choi", kind: "view", viName: "View: Tướng sở hữu", pk: "ma_tuong", idRule: "View SQL Tiếng Việt", desc: "Danh sách tướng kèm tên nhân vật chủ sở hữu." },
  { name: "v_tui_do_nguoi_choi", kind: "view", viName: "View: Túi đồ hợp nhất", pk: "ma_vat_pham", idRule: "View SQL Tiếng Việt", desc: "Gộp Trang bị + Bảo vật + Vật phẩm xếp chồng vào 1 góc nhìn chung." },
  { name: "v_tien_do_ai", kind: "view", viName: "View: Tiến độ Ải", pk: "(ma_nguoi_choi, ma_chuong)", idRule: "View SQL Tiếng Việt", desc: "Xem nhanh chương đã mở và tổng sao theo tên nhân vật." },
  { name: "v_tinh_nang_nguoi_choi", kind: "view", viName: "View: Tính năng JSON", pk: "(ma_nguoi_choi, tinh_nang)", idRule: "View SQL Tiếng Việt", desc: "Theo dõi kích thước và nội dung JSON của từng tính năng & __global__." },
];

export function getDbOverviewAndPlayerInspector(conn, targetQuery = "") {
  const cur = typeof conn?.cursor === "function" ? conn.cursor() : conn;
  const schemaStats = [];
  for (const item of DB_TABLE_DOCS) {
    let rowCount = 0;
    let available = true;
    try {
      const r = cur.execute(`SELECT COUNT(*) AS cnt FROM ${item.name}`).fetchone();
      rowCount = Number(r?.cnt ?? r?.[0] ?? 0);
    } catch {
      available = false;
    }
    schemaStats.push({ ...item, rowCount, available });
  }

  let migrationMeta = null;
  let legacyMapCount = 0;
  try {
    const mRow = cur
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = '__global__' AND feature = 'db_clean_id_v1'")
      .fetchone();
    if (mRow?.data_json) migrationMeta = JSON.parse(mRow.data_json);
  } catch {
    migrationMeta = null;
  }
  try {
    const lRow = cur
      .execute("SELECT data_json FROM player_feature_state WHERE player_id = '__global__' AND feature = 'legacy_account_id_map'")
      .fetchone();
    if (lRow?.data_json) {
      const parsed = JSON.parse(lRow.data_json);
      legacyMapCount = parsed && typeof parsed === "object" ? Object.keys(parsed).length : 0;
    }
  } catch {
    legacyMapCount = 0;
  }

  let samplePlayers = [];
  try {
    samplePlayers = cur
      .execute(
        `SELECT ma_nguoi_choi, ma_tai_khoan, tai_khoan, may_chu, ten_nhan_vat, cap_do, cap_vip, vang, kim_cuong, luc_chien, hoat_dong_cuoi
         FROM v_ho_so_nguoi_choi
         WHERE NOT ((ma_nguoi_choi GLOB '9*' AND LENGTH(ma_nguoi_choi) = 8) OR ma_nguoi_choi LIKE 'bot-%')
         ORDER BY luc_chien DESC, cap_do DESC LIMIT 25`
      )
      .fetchall();
  } catch {
    samplePlayers = [];
  }

  let inspected = null;
  const q = String(targetQuery || "").trim();
  if (q) {
    let profile = null;
    try {
      profile = cur
        .execute(
          `SELECT * FROM v_ho_so_nguoi_choi
           WHERE ma_nguoi_choi = ? OR ma_tai_khoan = ? OR LOWER(ten_nhan_vat) = LOWER(?) OR LOWER(tai_khoan) = LOWER(?)
           LIMIT 1`,
          [q, q, q, q]
        )
        .fetchone();
      if (!profile) {
        profile = cur
          .execute(
            `SELECT * FROM v_ho_so_nguoi_choi
             WHERE ten_nhan_vat LIKE ? OR tai_khoan LIKE ?
             ORDER BY luc_chien DESC LIMIT 1`,
            [`%${q}%`, `%${q}%`]
          )
          .fetchone();
      }
    } catch {
      profile = null;
    }
    if (profile) {
      const pid = String(profile.ma_nguoi_choi);
      const safeAll = (sql, params) => {
        try {
          return cur.execute(sql, params).fetchall();
        } catch {
          return [];
        }
      };
      const slots = safeAll(
        "SELECT vi_tri, ma_tuong, model_tuong, luc_chien_o, mau, cong, thu, vu_khi_id, mu_id, ao_id, day_chuyen_id, sach_id, thu_cuoi_id FROM v_doi_hinh_ra_tran WHERE ma_nguoi_choi = ? ORDER BY vi_tri ASC",
        [pid]
      );
      const heroes = safeAll(
        "SELECT ma_tuong, model_tuong, cap, bac_dot_pha, luyen_the, sac_chien_hon, mau, cong, thu FROM v_tuong_nguoi_choi WHERE ma_nguoi_choi = ? ORDER BY cap DESC LIMIT 60",
        [pid]
      );
      const items = safeAll(
        "SELECT nhom_do, ma_vat_pham, ma_mau, cap_do, dot_pha, so_luong FROM v_tui_do_nguoi_choi WHERE ma_nguoi_choi = ? LIMIT 120",
        [pid]
      );
      const chapters = safeAll(
        "SELECT ma_chuong, tong_sao, da_vuot FROM v_tien_do_ai WHERE ma_nguoi_choi = ? ORDER BY ma_chuong ASC",
        [pid]
      );
      const features = safeAll(
        "SELECT tinh_nang, kich_thuoc_bytes, du_lieu_json FROM v_tinh_nang_nguoi_choi WHERE ma_nguoi_choi = ? ORDER BY tinh_nang ASC",
        [pid]
      ).map((f) => {
        let parsed = null;
        try {
          parsed = JSON.parse(String(f.du_lieu_json || "{}"));
        } catch {
          parsed = String(f.du_lieu_json || "");
        }
        return {
          tinh_nang: f.tinh_nang,
          kich_thuoc_bytes: Number(f.kich_thuoc_bytes || 0),
          preview: parsed,
        };
      });
      inspected = { profile, slots, heroes, items, chapters, features };
    }
  }

  return {
    idConventions: [
      { prefix: "00000001+", target: "accounts.account_id & players.player_id", meaning: "Tài khoản & Nhân vật thật (8 chữ số tăng dần)" },
      { prefix: "10000001+", target: "player_heroes.id", meaning: "Tướng sở hữu (đầu số 1)" },
      { prefix: "20000001+", target: "player_equips.id", meaning: "Trang bị Vũ khí / Mũ / Áo / Dây chuyền (đầu số 2)" },
      { prefix: "30000001+", target: "player_treasures.id", meaning: "Bảo vật Sách / Thú cưỡi (đầu số 3)" },
      { prefix: "40000001+", target: "player_goods.id", meaning: "Vật phẩm túi đồ & Mảnh (đầu số 4)" },
      { prefix: "5x / 6x / 7x / 8x", target: "player_feature_state JSON", meaning: "Đá (5), Pet (6), Thần Mệnh (7), Chiến Hồn (8), Khác (85-89)" },
      { prefix: "90000000+", target: "Bot / Test", meaning: "Tài khoản Test (90000000) & 12 Bot Đấu Trường (90000001..90000012)" },
      { prefix: "16 chữ số", target: "sessions.session_id", meaning: "Token phiên đăng nhập thuần số bảo mật" },
    ],
    migrationMeta,
    legacyMapCount,
    schemaStats,
    samplePlayers,
    inspected,
  };
}
