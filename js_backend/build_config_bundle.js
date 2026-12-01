/**
 * Bundles all referenced JSON/Lua configs into js_backend/config_bundle.js
 * so Cloudflare Workers can load configs synchronously without filesystem access.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(here, "..");
const cfgDir = path.join(webRoot, "src", "data", "Config");
const luaDir = path.join(webRoot, "public", "src", "Config");
const dataDir = path.join(webRoot, "data");

const REFERENCED_JSON = [
  "AttrtreeHeromodelRelation.json",
  "AttrtreeModel.json",
  "AttrtreeSlotRelation.json",
  "BattleChapterBoxRelation.json",
  "BattleChapterModel.json",
  "BattleNodeDropRelation.json",
  "BattleNodeModel.json",
  "BattleRoadBoxRelation.json",
  "BddBuffShopRelation.json",
  "BddEquipShopRelation.json",
  "BddNodeModel.json",
  "BddPointModel.json",
  "BddRewardStarsRelation.json",
  "BddWraithShopRelation.json",
  "CallequipConfig.json",
  "CallequipOutoddsBRelation.json",
  "DailytaskExpRelation.json",
  "DailytaskModel.json",
  "DailytaskRewardModel.json",
  "ElitebattleNodeDropRelation.json",
  "ElitebattleNodeModel.json",
  "EquipColorRelation.json",
  "EquipGroupActiveRelation.json",
  "EquipLvUpuseRelation.json",
  "EquipModel.json",
  "EquipRebirthRelation.json",
  "EquipStepRelation.json",
  "ExploreBaseAwardsRelation.json",
  "ExploreDropTextRelation.json",
  "ExploreResetUseRelation.json",
  "ExploreRewardModel.json",
  "ExploreRewardNumsRelation.json",
  "GemModel.json",
  "GiftLoginRelation.json",
  "GiftLvRelation.json",
  "GloryLvRelation.json",
  "GloryTypeModel.json",
  "GoodsModel.json",
  "GoodsOutputRelation.json",
  "HeroConfig.json",
  "HeroLvRelation.json",
  "HeroModel.json",
  "HeroPrRelation.json",
  "HeroRebirthRelation.json",
  "HeroRebornCheer.json",
  "HeroRecruitModel.json",
  "HeroStepCheer.json",
  "HeroStepRelation.json",
  "HeroTalRelation.json",
  "MysteryshopConfig.json",
  "MysteryshopFixedRelation.json",
  "MysteryshopOddsPseudoRelation.json",
  "MysteryshopVipOddsRelation.json",
  "NightmareChapterBoxRelation.json",
  "NightmareChapterModel.json",
  "NightmareNodeDropModel.json",
  "NightmareNodeModel.json",
  "PetLvRelation.json",
  "PetModel.json",
  "PetTalTreeModel.json",
  "PlayerLvRelation.json",
  "PrModel.json",
  "PvpShopModel.json",
  "RebornLvActiveModel.json",
  "RebornLvModel.json",
  "RebornPrtypeRelation.json",
  "RebornShopOddsRelation.json",
  "RebornSlotRelation.json",
  "ShopGoodsModel.json",
  "ShopGoodsPriceRelation.json",
  "ShopVipGiftModel.json",
  "SuccessTargetModel.json",
  "SuccessTargetRewardRelation.json",
  "TalModel.json",
  "TeambattleHeroNpc.json",
  "TimedRecruitCreditrewardRelation.json",
  "TreasureDebrisModel.json",
  "TreasureLvActiveRelation.json",
  "TreasureLvRelation.json",
  "TreasureModel.json",
  "TreasureRebirthRelation.json",
  "TreasureStepAttrRelation.json",
  "TreasureStepRelation.json",
  "WarfarespiritLvRelation.json",
  "WarfarespiritModel.json",
  "XhzwConfig.json",
  "XhzwLipRelation.json",
  "XhzwRewardModel.json",
];

const bundle = {};

for (const name of REFERENCED_JSON) {
  const full = path.join(cfgDir, name);
  if (fs.existsSync(full)) {
    bundle[name] = JSON.parse(fs.readFileSync(full, "utf8").replace(/^\uFEFF/, ""));
  }
}

const r25Path = path.join(dataDir, "r25_config.json");
if (fs.existsSync(r25Path)) {
  bundle["r25_config.json"] = JSON.parse(fs.readFileSync(r25Path, "utf8").replace(/^\uFEFF/, ""));
}

const REFERENCED_LUA = [
  "HeroModel.lua",
  "EquipModel.lua",
  "GoodsModel.lua",
  "RebornGoodsModel.lua",
  "TreasureModel.lua",
  "PetConfig.lua",
  "PetModel.lua",
  "PetLvRelation.lua",
  "PetTalTreeModel.lua",
  "PetRebirthRelation.lua",
  "TeamhuntConfig.lua",
  "TeamhuntBuyhunttimesRelation.lua",
  "ZhenjueConfig.lua",
  "ZhenjueModel.lua",
  "ZhenjueStepRelation.lua",
  "ZhenjuePriceRelation.lua",
  "ZhenjueRebirthRelation.lua",
  "UpRedModel.lua",
  "HeroChangeRelation.lua",
  "TreasureChangeRelation.lua",
  "DemonModel.lua",
  "DemonBuffModel.lua",
  "DemonFashionModel.lua",
  "GodweaponConfig.lua",
  "GodweaponLvRelation.lua",
  "GodweaponEquipGetexp.lua",
  "GodindiaBigModel.lua",
  "GodindiaSmallModel.lua",
  "GodindiaBigLvRelation.lua",
  "GodindiaBigTalResetRelation.lua",
  "GodindiaRebirthRelation.lua",
  "GoddomainConfig.lua",
  "GoddomainChipModel.lua",
  "GoddomainSlotPriceRelation.lua",
  "GoddomainGainRelation.lua",
  "FashionModel.lua",
  "MillionaireConfig.lua",
  "MillionaireModel.lua",
  "MillionaireDiceRelation.lua",
  "FairpvpConfig.lua",
  "FairpvpBoxRelation.lua",
  "UnchartedConfig.lua",
  "UnchartedNumRewardRelation.lua",
  "UnchartedShopModel.lua",
  "GuildBuildRewardRelation.lua",
  "GuildFbFightnumBuyRelation.lua",
  "GuildFbShopRelation.lua",
  "GuildWarfareConfig.lua",
];

for (const luaName of REFERENCED_LUA) {
  const full = path.join(luaDir, luaName);
  if (fs.existsSync(full)) {
    bundle[luaName] = fs.readFileSync(full, "utf8").replace(/^\uFEFF/, "");
  }
}

const outPath = path.join(here, "config_bundle.js");
const content =
  "// Auto-generated by js_backend/build_config_bundle.js\n" +
  `export const CONFIG_BUNDLE = ${JSON.stringify(bundle)};\n`;
fs.writeFileSync(outPath, content, "utf8");
console.log(
  `[build_config_bundle] Wrote ${Object.keys(bundle).length} configs (${(Buffer.byteLength(content, "utf8") / (1024 * 1024)).toFixed(2)} MB) -> ${outPath}`
);
