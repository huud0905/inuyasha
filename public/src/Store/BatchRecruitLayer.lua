--[[
文件名：BatchRecruitLayer.lua
描述：批量招募页面
创建人：shuaixitao
创建时间：2014.05.09
-- ]]

require("Config.HeroRecruitModel")
local Ctrl = require("Common.Ctrl")

local BatchRecruitLayer = class("BatchRecruitLayer", function(params)
return require("Common.ModalColorLayer").new({
bgImage = "c_43.png",
title   = params.title or TR("灵魂召唤"),
})
end)

--- 招募类型枚举
local RecruitEnum = {
normal      = 1,
normalTen   = 10,
good        = 2,
excellent   = 3,
excellentEx = 30
}

function BatchRecruitLayer:ctor(params)
    params.from = params.from or "store"
    self.mCallback     = params.callback
    self.mOneceConsume = params.oneceConsume
    self.mTenConsume   = params.tenConsume

    self.mParentLayer = self.mBgSprite
    self.width = self.mBgSprite:getContentSize().width
    self.height = self.mBgSprite:getContentSize().height

    if params.typeOnce == RecruitEnum.excellent then
        if params.firstZi then -- 是否首抽
            local hintSprite = cc.Sprite:create("zhh_19.png")
            hintSprite:setPosition(cc.p(self.width / 2, self.height * 0.695))
            hintSprite:setScale(1.5)
            self.mParentLayer:addChild(hintSprite)
        else
        if params.outBestCount == 0 then
            local recruitHintImg  = cc.Sprite:create("zhh_16.png")
            recruitHintImg:setPosition(cc.p(self.width / 2, self.height * 0.695))
            self.mParentLayer:addChild(recruitHintImg)
            recruitHintImg:setScale(1.5)
        else
        local recruitHintImg  = cc.Sprite:create("zhh_14.png")
        recruitHintImg:setPosition(cc.p(self.width / 2, self.height * 0.695))
        recruitHintImg:setScale(1.5)
        self.mParentLayer:addChild(recruitHintImg)
        local recruitCountLabel = ui.newLabel({
        text       = tostring(params.outBestCount),
        x          = self.width / 2 - 60,
        y          = self.height * 0.67 + 12,
        size       = 26,
        font       = _FONT_TITLE,
        color      = cc.c3b(0xD4, 0x1E, 0x1E),
        needOutLine = true,
        align      = ui.TEXT_ALIGN_CENTER,
        valign     = ui.TEXT_ALIGN_CENTER,
        })
        self.mParentLayer:addChild(recruitCountLabel)
    end
end
elseif params.tips then
local tipsLabel = ui.newLabel{
text   = params.tips,
x      = self.width / 2,
y      = self.height * 0.68,
size   = 27,
color  = ColorList.ccBlack,
align  = ui.TEXT_ALIGN_CENTER,
valign = ui.TEXT_ALIGN_CENTER,
dimensions = cc.size(400,0)
}
self.mParentLayer:addChild(tipsLabel)
end

if params.typeOnce ~= RecruitEnum.normal and params.from ~= "限时" then
    -- 可获得金币
    local coin = HeroRecruitModel.items[params.typeOnce] and HeroRecruitModel.items[params.typeOnce].goldCoin or 0
    if coin > 0 then
        local coinLabel = ui.newLabel{
        text = string.format(TR("可获得{FBFE00}{%s}%s"), Ctrl.getItemImage{type = ResourcetypeSub.eGold, size = "icon"}, coin),
        needShadow = true,
        }
        coinLabel:setPosition(self.width * 0.321, self.height * 0.62)
        self.mParentLayer:addChild(coinLabel)
    end

    -- 十次可获得金币
    local coin = HeroRecruitModel.items[params.typeTen] and HeroRecruitModel.items[params.typeTen].goldCoin or 0
    if coin > 0 then
        local coinLabel = ui.newLabel{
        text = string.format(TR("可获得{FBFE00}{%s}%s"), Ctrl.getItemImage{type = ResourcetypeSub.eGold, size = "icon"}, coin),
        needShadow = true,
        }
        coinLabel:setPosition(self.width * 0.684, self.height * 0.62)
        self.mParentLayer:addChild(coinLabel)
    end
end

------------------------- 召唤一次 -------------------------------
self.recruitOneBtn = ui.newButton({
normalImage = "zhh_12.png",
position = cc.p(self.width * 0.321, self.height * 0.444),
clickAction = function()
--- 新手引导逻辑
local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
if eventId == 161 then -- 箭头指向抽卡次级界面的“抽一次”
    self:nextStep(eventId)
end
--- 新手引导逻辑结束

self.mCallback(params.typeOnce)
self:removeFromParent()
end
})
self.mParentLayer:addChild(self.recruitOneBtn)

local lblRecruitOnce = ui.newLabel({
text         = TR("召唤一次"),
x            = 90.5,
y            = 25,
font         = _FONT_TITLE,
size         = 32,
color        = cc.c3b(0xee,0x5e,0x2a),
needOutLine  = true,
outlineColor = ColorList.ccOutline,
align        = ui.TEXT_ALIGN_CENTER,
valign       = ui.TEXT_ALIGN_CENTER,
})
self.recruitOneBtn:addChild(lblRecruitOnce)

-- 召唤一次消耗
local lableDiamondNum = ui.newLabel({
text         = self.mOneceConsume,
x            = 180,
y            = 140,
font         = _FONT_TITLE,
size         = 28,
color        = ColorList.ccWhite,
needOutLine  = true,
outlineColor = ColorList.ccOutline,
align        = ui.TEXT_ALIGN_LEFT,
valign       = ui.TEXT_ALIGN_CENTER,
})
self.mParentLayer:addChild(lableDiamondNum)

----------------------- 召唤十次 -------------------------
local buttonTen = ui.newButton({
normalImage = "zhh_13.png",
position    = cc.p(self.width * 0.684, self.height * 0.444),
clickAction = function()
self.mCallback(params.typeTen)
self:removeFromParent()
end
})
self.mParentLayer:addChild(buttonTen)

local lblRecruitTen = ui.newLabel({
text         = TR("召唤十次"),
x            = 90.5,
y            = 25,
font         = _FONT_TITLE,
size         = 32,
color        = cc.c3b(0xee,0x5e,0x2a),
outlineColor = ColorList.ccOutline,
needOutLine  = true,
align        = ui.TEXT_ALIGN_CENTER,
valign       = ui.TEXT_ALIGN_CENTER,
})
buttonTen:addChild(lblRecruitTen)

---钻石数量
local lableDiamondNum2 = ui.newLabel({
text         = self.mTenConsume,
x            = 400,
y            = 140,
font         = _FONT_TITLE,
size         = 28,
color        = ColorList.ccWhite,
needOutLine  = true,
outlineColor = ColorList.ccOutline,
align        = ui.TEXT_ALIGN_LEFT,
valign       = ui.TEXT_ALIGN_CENTER,
})
self.mParentLayer:addChild(lableDiamondNum2)

-- 执行该页面当前的新手引导
self:executeGuide()
end

-- =============================== 新手引导相关逻辑 ============================
--- 执行该页面当前的引导步骤
function BatchRecruitLayer:executeGuide()
    -- 获取强制引导的当前步骤的eventId
    local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
    print("eventId:", eventId)
    if eventId == 161 then  -- 箭头指向抽卡次级界面的“抽一次”
        if self.mGuideLayer then
            self.mGuideLayer:setGuideInfo({
            eventID = eventId,
            getCrystalRectCb = handler(self, self.getGuideCrystalRect),
            getClickRectCb = handler(self, self.getClickRect),
            nextStepCb = handler(self, self.nextStep),
            })
        else
        self.mGuideLayer = require("Guide.GuideLayer").new({
        eventID = eventId,
        getCrystalRectCb = handler(self, self.getGuideCrystalRect),
        getClickRectCb = handler(self, self.getClickRect),
        nextStepCb = handler(self, self.nextStep),
        })
        self.mGuideLayer:setPosition(cc.p(0, 0))
        self:addChild(self.mGuideLayer)
    end

    return
end

-- 如果当前步骤没有在该页面内，则不需要引导页面对象了
if self.mGuideLayer then
    self.mGuideLayer:removeFromParent()
    self.mGuideLayer = nil
end
end

--- 获取引导的透明区域
--[[
-- 参数：
eventId：事件ID
]]
function BatchRecruitLayer:getGuideCrystalRect(eventId)
    if eventId == 161 then -- 箭头指向抽卡次级界面的“抽一次”
        return getControlWorldSpaceRect(self.recruitOneBtn)
    end

    return cc.rect(0, 0, 0, 0)
end

--- 获取引导的点击区域
--[[
-- 参数：
eventId：事件ID
]]
function BatchRecruitLayer:getClickRect(eventId)
    if eventId == 161 then -- 箭头指向抽卡次级界面的“抽一次”
        return getControlWorldSpaceRect(self.recruitOneBtn)
    end

    return cc.rect(0, 0, 0, 0)
end

--- 执行下一步引导
--[[
-- 参数：
eventId：事件ID
]]
function BatchRecruitLayer:nextStep(eventId)
    GuideMng:addGuideOrdinal(GuideMng.mainGuideId)

    self:executeGuide()
end


return BatchRecruitLayer

