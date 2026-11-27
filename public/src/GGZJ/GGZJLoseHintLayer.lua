--[[
文件名：GGZJLoseHintLayer
描述：  勇闯金库 => 战斗失败界面
创建人：yangke (大)
创建时间：2014.10.20
-- ]]

local GGZJLoseHintLayer = class("GGZJLoseHintLayer", function()
return require("Common.ModalColorLayer").new({
--        color4B = cc.c4b(0, 0, 0, 256 * 0.8),
bgImage = "zdjs_6.png",
closeBtnImage = "",
})
end)

--[[
-- <params>:
--  {
--      <leftInfo>:
--      {
--          <name>
--          <FAP>
--      }
--      <rightInfo>:
--      {
--          <name>
--          <FAP>
--      }
--      [closeCallBack]:        关闭响应
--  }
-- ]]
function GGZJLoseHintLayer:ctor(params)
    self.mCloseCallBack = params.closeCallBack

    local function onNodeEvent(event)
    if "enter" == event then
        if self.onEnter then
            self:onEnter()
        end
    elseif ("enterTransitionFinish" == event) and (self.onEnterTransitionFinish) then
    self:onEnterTransitionFinish()
elseif "exit" == event then
if self.onExit then
    self:onExit()
end
end
end
self:registerScriptHandler(onNodeEvent)

self:createUI(params)

-- 音效
pauseGameBackgroundMusic()
self.mSoundId = playEffect("music_battle_lost.mp3")

-- 执行新手引导
self:executeGuide()
end

function GGZJLoseHintLayer:onExit()
    if self.mSoundId then
        stopEffect(self.mSoundId)
    end
    resumeGameBackgroundMusic()
end

function GGZJLoseHintLayer:createUI(params)
    self.mBgSprite:setPosition(display.cx, display.cy + 10)

    self.mBgSize = cc.size(display.width / Adapter.MinScale, display.height / Adapter.MinScale)
    self.mBgSprite = cc.Node:create()
    self.mBgSprite:setContentSize(self.mBgSize)
    self:addChild(self.mBgSprite)
    Adapter.AbsScale(self.mBgSprite, Adapter.MinScale, Adapter.MinScale)

    local effect = ui.newEffect({
    parent      = self.mBgSprite,
    effectName  = "effect_ui_zhandoushibai",
    animation   = "xuanzhuan",
    position    = cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2 + 180),
    loop        = true,    -- 是否循环显示
    endRelease  = false
    })

    local effect = ui.newEffect({
    parent      = self.mBgSprite,
    effectName  = "effect_ui_zhandoushibai",
    animation   = "zi",
    position    = cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2 + 180),
    loop        = false,    -- 是否循环显示
    endRelease  = false
    })

    -- "vs"
    local vsSprite = cc.Sprite:create("zdjs_9.png")
    vsSprite:setPosition(self.mBgSize.width / 2, self.mBgSize.height / 2 + 100)
    self.mBgSprite:addChild(vsSprite)

    local tipLabel = ui.newLabel{
    text    = TR("胜败乃兵家常事，通过以下方式都可以提升战斗力"),
    x       = self.mBgSize.width / 2,
    y       = self.mBgSize.height / 2 + 20,
    needShadow = true,
    }
    self.mBgSprite:addChild(tipLabel)

    --  左边玩家名称
    local leftNameLabel = ui.createLabelWithBg{
    bgFilename = "zdjs_11.png",
    labelStr = string.format("%s%s", ColorList.gold, params.leftInfo.name),
    fontSize = 24,
    fontName = _FONT_DEFAULT,
    alignType = ui.TEXT_ALIGN_LEFT,
    offset = 30,
    }
    leftNameLabel:setPosition(self.mBgSize.width / 2 - 215, self.mBgSize.height / 2 + 120)
    self.mBgSprite:addChild(leftNameLabel)
    -- 左边玩家战力
    local leftFAPLabel = ui.createLabelWithBg{
    bgFilename = "zdjs_11.png",
    labelStr = string.format(TR("%s战斗力:%s%s"), ColorList.gold, ColorList.white, params.leftInfo.FAP),
    fontSize = 24,
    fontName = _FONT_DEFAULT,
    alignType = ui.TEXT_ALIGN_LEFT,
    offset = 30,
    }
    leftFAPLabel:setPosition(self.mBgSize.width / 2 - 190, self.mBgSize.height / 2 + 80)
    self.mBgSprite:addChild(leftFAPLabel)

    --  右边玩家名称
    local rightNameLabel = ui.createLabelWithBg{
    bgFilename = "zdjs_11.png",
    labelStr = string.format("%s%s", ColorList.gold, params.rightInfo.name),
    fontSize = 24,
    fontName = _FONT_DEFAULT,
    alignType = ui.TEXT_ALIGN_RIGHT,
    offset = -30,
    }
    rightNameLabel:setPosition(self.mBgSize.width / 2 + 215, self.mBgSize.height / 2 + 120)
    self.mBgSprite:addChild(rightNameLabel)
    -- 右边玩家战力
    local rightFAPLabel = ui.createLabelWithBg{
    bgFilename = "zdjs_11.png",
    labelStr = string.format(TR("%s战斗力:%s%s"), ColorList.gold, ColorList.white, params.rightInfo.FAP),
    fontSize = 24,
    fontName = _FONT_DEFAULT,
    alignType = ui.TEXT_ALIGN_RIGHT,
    offset = -30,
    }
    rightFAPLabel:setPosition(self.mBgSize.width / 2 + 190, self.mBgSize.height / 2 + 80)
    self.mBgSprite:addChild(rightFAPLabel)

    -- 战力提升方式
    local listView = self:createAdvanceListView(self:getAdvaceBtns())
    listView:setAnchorPoint(cc.p(0.5, 0.5))
    listView:setPosition(self.mBgSize.width/2, self.mBgSize.height / 2 - 70)
    self.mBgSprite:addChild(listView)

    -- 确定按钮
    self.mBtnClose = ui.newButton({
    normalImage = "c_7.png",
    text        = TR("确定"),
    fontSize    = 30,
    position    = cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2 - 220),
    textColor   = ColorList.ccWhite,
    outlineColor= ColorList.ccOutline,
    clickAction = handler(self, self.onClose)
    })
    self.mBgSprite:addChild(self.mBtnClose)
end

-- 切换场景
function GGZJLoseHintLayer:getAdvaceBtns()
    local btnInfo = {}

    if NetworkResData:getPlayerInfo().VipEXP == 0 then
        table.insert(btnInfo, {
        img     = "c_149.png",
        action  = function()
        local layer = require("Home.FirstRechargeLayer").new()
        self:addChild(layer)
    end,
    })
end

table.insert(btnInfo, {
img     = "c_113.png",
action  = function()
local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eEquip)
if not isOpen then
    return ui.showFlashView({parent = self, text = retInfo.openMessage,})
end
cc.Director:getInstance():pushScene(require("Equipment.EquipmentScene").new{
currLayerFlag   = EquipPageFlag.eEnhancePage,
returnCallback  = function()
cc.Director:getInstance():popScene()
end
})
end,
})

table.insert(btnInfo, {
img     = "c_119.png",
action  = function()
local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eHero)
if not isOpen then
    return ui.showFlashView({parent = self, text = retInfo.openMessage,})
end
game.replaceRootScene(require("Hero.HeroListScene").new(), "CCtransitionCrossFade", 0.0)
end,
})

table.insert(btnInfo, {
img     = "c_127.png",
action  = function()
local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeShrine)
if not isOpen then
    return ui.showFlashView({parent = self, text = retInfo.openMessage,})
end
game.replaceRootScene(require("Practice.ShrineScene").new(), "CCtransitionCrossFade", 0.15)
end,
})

table.insert(btnInfo, {
img     = "c_117.png",
action  = function()
local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeLightenStar)
if not isOpen then
    return ui.showFlashView({parent = self, text = retInfo.openMessage,})
end
game.replaceRootScene(require("Practice.LightenStarScene").new(), "CCtransitionCrossFade", 0.15)
end,
})

table.insert(btnInfo, {
img     = "c_123.png",
action  = function()
if true then
    return ui.showFlashView({parent = self,text = TR("暂未开放"),})
end

local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeCallStar)
if not isOpen then
    return ui.showFlashView({parent = self, text = retInfo.openMessage,})
end
end,
})

table.insert(btnInfo, {
img     = "c_128.png",
action  = function()
if true then
    return ui.showFlashView({parent = self,text = TR("暂未开放"),})
end
local isOpen = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeZB)
if not isOpen then
    return ui.showFlashView({parent = self, text = retInfo.openMessage,})
end
end,
})

return btnInfo
end

function GGZJLoseHintLayer:createAdvanceListView(advanceList)
    local listview = ccui.ListView:create()
    -- set list view ex direction
    listview:setBounceEnabled(true)
    listview:setDirection(ccui.ScrollViewDir.horizontal)
    listview:setContentSize(cc.size( (#advanceList > 4 and 560 or (#advanceList * 140)), 120))

    for _, data in ipairs(advanceList) do
        local lvItem = ccui.Layout:create()
        lvItem:setContentSize(cc.size(140, 120))

        local pButton = ui.newButton{
        normalImage = data.img,
        position = cc.p(70, 60),
        clickAction = data.action,
        }
        lvItem:addChild(pButton)

        listview:pushBackCustomItem(lvItem)
    end

    return listview
end

function GGZJLoseHintLayer:onClose()
    --- 新手引导相关 ---
    self:nextStep(291)
    ------------------

    if self.mCloseCallBack then
        self.mCloseCallBack(self)
    else
    self:removeFromParent()
end
end

-- =============================== 新手引导相关逻辑 ============================
--- 执行该页面当前的引导步骤
function GGZJLoseHintLayer:executeGuide()
    -- 如果当前步骤没有在该页面内，则不需要引导页面对象了
    if self.mGuideLayer then
        self.mGuideLayer:removeFromParent()
        self.mGuideLayer = nil
    end

    local function createGuideLayer(eventId)
    self.mGuideLayer = require("Guide.GuideLayer").new({
    eventID = eventId,
    getCrystalRectCb = handler(self, self.getGuideCrystalRect),
    getClickRectCb = handler(self, self.getClickRect),
    nextStepCb = handler(self, self.nextStep),
    })
    self.mGuideLayer:setPosition(cc.p(0, 0))
    self:addChild(self.mGuideLayer)
end

local specialGuideId = GuideMng:getSpecialGuide()
if specialGuideId then
    local eventId = GuideMng:getGuideEventID(specialGuideId)
    dump(eventId, "createGuideLayer::")
    if eventId == 291 then -- 无箭头提示
        createGuideLayer(eventId)
    end
end
end

--- 获取引导的透明区域
--[[
-- 参数：
eventId：事件ID
]]
function GGZJLoseHintLayer:getGuideCrystalRect(eventId)
    if eventId == 291 then -- 箭头指向招募佣兵按钮
        return getControlWorldSpaceRect(self.mBtnClose)
    end

    return cc.rect(0, 0, 0, 0)
end

--- 获取引导的点击区域
--[[
-- 参数：
eventId：事件ID
]]
function GGZJLoseHintLayer:getClickRect(eventId)
    if eventId == 291 then -- 箭头指向招募佣兵按钮
        return getControlWorldSpaceRect(self.mBtnClose)
    end

    return cc.rect(0, 0, 0, 0)
end

--- 执行下一步引导
--[[
-- 参数：
eventId：事件ID
]]
function GGZJLoseHintLayer:nextStep(eventId, guideId)
    if eventId == 291 then
        local specialGuideId = guideId or GuideMng:getSpecialGuide()  -- 需要进行的特殊引导
        if specialGuideId then
            local curEventId = GuideMng:getGuideEventID(specialGuideId)
            if eventId == curEventId then
                GuideMng:addGuideOrdinal(specialGuideId)
            end
        end
    end

    self:executeGuide()
end

return GGZJLoseHintLayer
