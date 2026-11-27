RESULT: PASS

# Báo cáo kiểm định đồ thị

## (a) Số lượng và độ bao phủ node Lua — PASS

- Node Lua: 1148; file Lua trên đĩa: 1148; yêu cầu: 1148.

## (b) Toàn vẹn cạnh require — PASS

- Cạnh require: 2776; UNRESOLVED: 250.

## (c) Tài nguyên asset_ref — PASS

- Cạnh asset_ref: 7977; được đánh dấu missing/UNRESOLVED: 527.

## (d) Kiểm chứng ngẫu nhiên 30 cạnh — PASS

- Seed: 20261122; lấy 30 trong 16253 cạnh, không hoàn lại.
- #15981 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/cocos/cocos2d/DeprecatedCocos2dFunc.lua:879 | → global:CCTMXTiledMapDeprecated.propertiesForGID | Có tham chiếu phù hợp | mã: function CCTMXTiledMapDeprecated.propertiesForGID(self,GID)
- #9334 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Guide/Talk/102.lua:120 | → asset:res/music/1191.mp3 | Có tham chiếu phù hợp | mã: sound1    = "1191.mp3",
- #8272 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Friend/FriendScene.lua:927 | → global:FriendScene:responseAllMakeFriend | Có tham chiếu phù hợp | mã: function FriendScene:responseAllMakeFriend(response)
- #3898 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/ComBattle/Config/skill_yuandi_zhixian_b_nuji.lua:62 | → asset:res/music/effect_s_yuandi_zhixian_b.mp3 | Có tham chiếu phù hợp | mã: audio = {"effect_s_yuandi_zhixian_b.mp3"},
- #10263 PASS | require | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Guild/GuildContributeLayer.lua:8 | → Config/GoodsModel.lua | Có tham chiếu phù hợp | mã: require("Config.GoodsModel")
- #6301 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Config/PetSkillModel.lua:7226 | → asset:res/ui/skillZ_306131.png | Có tham chiếu phù hợp | mã: pic = "skillZ_306131.png",
- #10948 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Hero/Rebirth/RebirthLayer.lua:215 | → global:RebirthLayer:createStepOrReborn | Có tham chiếu phù hợp | mã: function RebirthLayer:createStepOrReborn( ... )
- #10110 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Guild/GuildAuctionBidLayer.lua:14 | → asset:res/ui/c_15.png | Có tham chiếu phù hợp | mã: closeBtnImage = "c_15.png",
- #593 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Adventure/DrawBoxRewardLayer.lua:64 | → asset:res/ui/c_15.png | Có tham chiếu phù hợp | mã: normalImage = "c_15.png",
- #1022 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Bag/BagScene.lua:888 | → asset:res/ui/c_194.png | Có tham chiếu phù hợp | mã: local partnerTag = ui.newSprite("c_194.png")
- #10289 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Guild/GuildCreateLayer.lua:141 | → global:GuildCreateLayer:onOkBtnClicked | Có tham chiếu phù hợp | mã: function GuildCreateLayer:onOkBtnClicked()
- #6336 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Config/PetSkillModel.lua:7821 | → asset:res/ui/skillZ_306631.png | Có tham chiếu phù hợp | mã: pic = "skillZ_306631.png",
- #13175 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Pet/PetMainScene.lua:335 | → asset:res/ui/cw_17.png | Có tham chiếu phù hợp | mã: mark = "cw_17.png"
- #286 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Adventure/BattleLayer.lua:1916 | → asset:res/ui/homeNaviBtn.plist | Có tham chiếu phù hợp | mã: normalImage = "sy_91.png",
- #2806 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/ComBattle/BattleMap.lua:1622 | → global:BattleMap:HeroMoveAction_thirdStage | Có tham chiếu phù hợp | mã: function BattleMap:HeroMoveAction_thirdStage(params)
- #7155 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Equipment/EquipmentComposeLayer.lua:119 | → global:EquipmentComposeLayer:onEnterTransitionFinish | Có tham chiếu phù hợp | mã: function EquipmentComposeLayer:onEnterTransitionFinish()
- #8157 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Formation/PlayerFormationLayer.lua:3917 | → global:PlayerFormationLayer:getSmallHeroSlotRect | Có tham chiếu phù hợp | mã: function PlayerFormationLayer:getSmallHeroSlotRect(slotId)
- #11760 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/InstanceZones/TeamInviteLayer.lua:13 | → asset:res/ui/c_15.png | Có tham chiếu phù hợp | mã: closeBtnImage = "c_15.png",
- #8064 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Formation/PlayerFormationLayer.lua:1101 | → asset:res/ui/c_88.png | Có tham chiếu phù hợp | mã: tempHeroNode:setEmpty({}, "c_88.png", "dw_12.png")
- #3716 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/ComBattle/Config/oldinu/hero_qibao_nuji.lua:32 | → asset:res/music/effect_s_qibao.mp3 | Có tham chiếu phù hợp | mã: playEffect("effect_s_qibao.mp3")
- #10345 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Guild/GuildHomeScene.lua:136 | → asset:res/ui/gh_50.png | Có tham chiếu phù hợp | mã: img     = "gh_50.png",
- #5935 PASS | asset_ref | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Config/PetSkillModel.lua:1718 | → asset:res/ui/skillT_201521.png | Có tham chiếu phù hợp | mã: pic = "skillT_201521.png",
- #4901 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Common/LoadingWait.lua:85 | → global:LoadingWait:haveWaitLayer | Có tham chiếu phù hợp | mã: function LoadingWait:haveWaitLayer()
- #6530 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Config/XhzwConfig.lua:1 | → global:XhzwConfig | Có tham chiếu phù hợp | mã: XhzwConfig = {
- #8655 PASS | require | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Grab/GrabTreasureScene.lua:303 | → Config/TreasureLootConfig.lua | Có tham chiếu phù hợp | mã: require("Config.TreasureLootConfig")
- #4284 PASS | require | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Common/CommonFunc.lua:1252 | → Equipment/EquipmentInfoLayer.lua | Có tham chiếu phù hợp | mã: layer = require("Equipment.EquipmentInfoLayer").new({
- #15406 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/TimedActivity/TimedRecruitEquipLayer.lua:877 | → global:TimedRecruitEquipLayer:requestInfo | Có tham chiếu phù hợp | mã: function TimedRecruitEquipLayer:requestInfo()
- #11336 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Home/HomeScene.lua:275 | → global:HomeScene:onExitTransitionStart | Có tham chiếu phù hợp | mã: function HomeScene:onExitTransitionStart()
- #11535 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Home/ShiWanDiamond.lua:216 | → global:ShiWanDiamond:requestGetReward | Có tham chiếu phù hợp | mã: function ShiWanDiamond:requestGetReward( days,callback )
- #13203 PASS | global_def | InuYasha_5.0.4.98_LuaSrc/com.cmn.inuyasha/assets/src/Pet/PetMainScene.lua:28 | → global:PetMainScene:ctor | Có tham chiếu phù hợp | mã: function PetMainScene:ctor( params )

