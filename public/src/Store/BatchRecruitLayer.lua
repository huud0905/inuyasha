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
        title   = params.title or TR("灵魂购买"),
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
        if params.outBestCount == 0 then
            local recruitHintImg  = cc.Sprite:create("zhh_16.png")
            recruitHintImg:setPosition(cc.p(self.width / 2, self.height * 0.695))
            self.mParentLayer:addChild(recruitHintImg)
        else
            local recruitHintImg  = cc.Sprite:create("zhh_14.png")
            recruitHintImg:setPosition(cc.p(self.width / 2, self.height * 0.695))
            self.mParentLayer:addChild(recruitHintImg)

            local recruitCountLabel = ui.newLabel({
                text        = tostring(params.outBestCount),
                x           = self.width / 2 - 40,
                y           = self.height * 0.695,
                size        = 30,
                font        = _FONT_TITLE,
                color       = cc.c3b(0xD4, 0x1E, 0x1E),
                needOutLine = true,
            })
            self.mParentLayer:addChild(recruitCountLabel)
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
        }
        self.mParentLayer:addChild(tipsLabel)
    end

    if params.typeOnce ~= RecruitEnum.normal and params.from ~= "限时" then
        -- 可获得金币
        local coin = HeroRecruitModel.items[params.typeOnce] and HeroRecruitModel.items[params.typeOnce].goldCoin or 0
        if coin > 0 then
            local coinLabel = ui.newLabel{
                text        = string.format(TR("可获得{FBFE00}{%s}%s"), getDaibiImage(ResourcetypeSub.eGold, 0), coin),
                needOutLine = true,
            }
            coinLabel:setPosition(self.width * 0.321, self.height * 0.62)
            self.mParentLayer:addChild(coinLabel)
        end

        -- 十次可获得金币
        local coin = HeroRecruitModel.items[params.typeTen] and HeroRecruitModel.items[params.typeTen].goldCoin or 0
        if coin > 0 then
            local coinLabel = ui.newLabel{
                text        = string.format(TR("可获得{FBFE00}{%s}%s"), getDaibiImage(ResourcetypeSub.eGold, 0), coin),
                needOutLine = true,
            }
            coinLabel:setPosition(self.width * 0.684, self.height * 0.62)
            self.mParentLayer:addChild(coinLabel)
        end
    end

    ------------------------- 召唤一次 -------------------------------
    local function getCostStr( tempData, count )
        local ret = ""
        if type(tempData) == "string" then
            ret = tempData
        else
            if tempData.resourcetypeSub == ResourcetypeSub.eDiamond then
                ret = string.format("{%s}%d", "xshd_117.png", count)
            else
                ret = string.format("{%s}%d", getDaibiImage(tempData.resourcetypeSub, tempData.modelId), tempData.count)
            end
        end
        return ret
    end

    local function checkChoice( tempData, count, recruitType )
        if type(tempData) == "string" then
            local _ = self.mCallback and self.mCallback(recruitType)
            self:removeFromParent()
        elseif tempData.resourcetypeSub == ResourcetypeSub.eDiamond then
            local tempStr = string.format(TR("是否花费{%s}#00FF00%d#000000购买#00FF00%d#000000个{%s}购买?"), 
                getDaibiImage(tempData.resourcetypeSub, tempData.modelId),
                tempData.count,
                count,
                "xshd_117.png")
    
            local tempLayer
            tempLayer = require("Common.MessageBoxLayer").new({
                bgImage          = "c_43.png",
                content          = tempStr,
                title            = TR("提示"),
                leftBtnTitle     = TR("取消"),
                rightBtnTitle    = TR("确定"),
                leftBtnCallback  = function()
                    tempLayer:removeFromParent()
                end,
                rightBtnCallback = function()
                    local _ = self.mCallback and self.mCallback(recruitType)
                    self:removeFromParent()
                end,
            })
            self:addChild(tempLayer)
        else
            local _ = self.mCallback and self.mCallback(recruitType)
            self:removeFromParent()
        end
    end

    self.recruitOneBtn = ui.newButton({
        normalImage = "zhh_12.png",
        position    = cc.p(self.width * 0.321, self.height * 0.444),
        clickAction = function()
            --- 新手引导逻辑
            local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
            if eventId == 161 then -- 箭头指向抽卡次级界面的“抽一次”
                self:nextStep(eventId)
            end
            --- 新手引导逻辑结束

            checkChoice(self.mOneceConsume, 1, params.typeOnce)
        end
    })
    self.mParentLayer:addChild(self.recruitOneBtn)

    local lblRecruitOnce = ui.newLabel({
        text         = TR("购买一次"),
        font         = _FONT_TITLE,
        size         = 24,
        needOutLine  = true,
    })
    lblRecruitOnce:setPosition(cc.p(90.5, 25))
    self.recruitOneBtn:addChild(lblRecruitOnce)

    -- 召唤一次消耗
    local lableDiamondNum = ui.newLabel({
        text         = getCostStr(self.mOneceConsume, 1),
        font         = _FONT_TITLE,
        size         = 28,
        color        = cc.c3b(0x8d, 0xe4, 0xff),
        needOutLine  = true,
    })
    lableDiamondNum:setPosition(cc.p(170, 140))
    self.mParentLayer:addChild(lableDiamondNum)

    ----------------------- 召唤十次 -------------------------
    local buttonTen = ui.newButton({
        normalImage = "zhh_13.png",
        position    = cc.p(self.width * 0.684, self.height * 0.444),
        clickAction = function()
            checkChoice(self.mTenConsume, 10, params.typeTen)
        end
    })
    self.mParentLayer:addChild(buttonTen)

    local lblRecruitTen = ui.newLabel({
        text         = TR("购买十次"),
        font         = _FONT_TITLE,
        size         = 24,
        needOutLine  = true,
    })
    lblRecruitTen:setPosition(cc.p(90.5, 25))
    buttonTen:addChild(lblRecruitTen)

    ---钻石数量
    local lableDiamondNum2 = ui.newLabel({
        text         = getCostStr(self.mTenConsume, 10),
        font         = _FONT_TITLE,
        size         = 28,
        color        = cc.c3b(0x8d, 0xe4, 0xff),
        needOutLine  = true,
    })
    lableDiamondNum2:setPosition(cc.p(390, 140))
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

