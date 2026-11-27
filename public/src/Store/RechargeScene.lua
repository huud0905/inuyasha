--[[
文件名：RechargeScene.lua
描述：充值主页面
创建人：shuaixitao
创建时间：2014.07.16
-- ]]

require("Config.VipModel")
require("Config.GoodsOutputRelation")

local scheduler = cc.Director:getInstance():getScheduler()
local CardNode = require("Common.CardNode")
local calcUpdataVipLvExp
local calcReachVIPExp

local RechargeScene = class("RechargeScene", function()
return ui.newScene("RechargeScene")
end)

local MODELID_VIP0 = 16010001

function RechargeScene:initRechargeList()
    self.mRechargeList = {
    {type = 1, icon = "sc_7.png", value = "cz_32.png"},
    {type = 2, icon = "sc_8.png", value = "cz_33.png"},
    {type = 3, icon = "sc_9.png", value = "cz_34.png"},
    {type = 4, icon = "sc_9.png", value = "cz_35.png"},
    {type = 5, icon = "sc_9.png", value = "cz_36.png"},
    {type = 6, icon = "sc_9.png", value = "cz_37.png"},
    {type = 7, icon = "sc_9.png", value = "cz_38.png"},
    {type = 8, icon = "sc_9.png", value = "cz_39.png"},
    {type = 9, icon = "sc_9.png", value = "cz_40.png"},
    }
end

--[[
-- 参数
callback: 关闭页面是通知调用者的回调函数
defaultModuleSub: 页面左边部分默认显示页签的模块Id
]]
function RechargeScene:ctor(callback, defaultModuleSub)
    self.mDefaultModuleSub = defaultModuleSub

    self.mChargeTotalInfo = nil -- 玩家限时活动累计充值信息
    self.mChargeSingleInfo = nil -- 玩家限时活动单笔充值信息
    self.mChargeDaysInfo = nil -- 玩家限时活动累计充值天数信息
    self.mMonthCardInfo = nil -- 月卡购买信息

    self.mPlayerInfo = NetworkResData:getPlayerInfo()
    self.mChargeInfoList = {}
    --- 因为有VIP0,所以最高VIP等级需要 -1
    self.mMaxVip = VipModel.items_count - 1

    self.mPlayerVipLv = NetworkResData:getPlayerInfo().Vip
    self.mCurSelVipLv = self.mPlayerVipLv + 1

    --- 父背景图
    self.mBkgLayer = require("Common.CommonBgLayer").new({
    bgSprite = "sc_1.jpg",
    title = "sc_17.png",
    closeBtnImage = "c_15.png",
    useBgAsParent = true,
    showPlayerAttrs = {ResourcetypeSub.eDiamond, ResourcetypeSub.eGold},
    returnAction=function()
    --- 新手引导逻辑
    local otherGuideId = GuideMng:getOtherGuideId()
    if otherGuideId then
        local eventId = GuideMng:getGuideEventID(otherGuideId)  -- 需要进行的非主引导
        if eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
            self:nextStep(eventId, otherGuideId)
        end
    end
    --- 新手引导逻辑结束
    if callback then
        callback()
    else
    --关闭按钮执行不作同的操
    game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
end
end})
self:addChild(self.mBkgLayer)
self.mParentLayer = self.mBkgLayer:getBackgroundSprite()

self:initRechargeList()

local titleSprite = cc.Sprite:create("sc_27.png")
titleSprite:setScaleX(0.8)
titleSprite:setScaleY(0.6)
titleSprite:setPosition(cc.p(550, 700))
self.mParentLayer:addChild(titleSprite)

--- 创建页面左边部分
self:createLeftView()
--- 创建页面右边部分
self:createRightView()
end

function RechargeScene:onEnterTransitionFinish()
    self:requestGetChargeList()
    self.mRechargeLogList = LocalData:readRechargeLog()
    print("the recharge log list:", table.maxn(self.mRechargeLogList))
    if self.mRechargeLogList and table.maxn(self.mRechargeLogList) > 0 then
        self.mRetryLayer = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        closeBtnImage = "c_15.png",
        content = TR("当前设备上有已经付款但处理失败的订单\n是否继续处理(无需付费)?"),
        title = TR("提 示"),
        leftBtnTitle = TR("取消"),
        rightBtnTitle = TR("确定"),
        leftBtnCallback = function()
        self.mRetryLayer:removeFromParent()
        self.mRetryLayer = nil
    end,
    rightBtnCallback = function()
    self:retryRequestRecharege()
    self.mRetryLayer:removeFromParent()
    self.mRetryLayer = nil
end
})
self:addChild(self.mRetryLayer)
end

-- 执行该页面当前的新手引导
self:executeGuide()
end

-- 创建页面的左半部分
function RechargeScene:createLeftView()
    local defaultIndex = 1

    local leftTabType = {  -- 页面左边部分页签的类型
    eVip = 1, -- Vip页签
    eRechargeTotal = 2, -- 累计充值
    eSingleRecharge = 3, -- 单笔充值
    eChargeDays = 4, -- 天数累计
    eMonthCard = 5, -- 超值月卡
    eLuckDraw = 6, -- 宝库抽奖
    }

    -- 页面左半部分页签信息
    self.mLeftTabInfoList = {}
    -- 判断是否开启VIP模块
    if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
        table.insert(self.mLeftTabInfoList, {Name = "VIP", Type = leftTabType.eVip})

        if self.mDefaultModuleSub == ModuleSub.eVIP then
            defaultIndex = #self.mLeftTabInfoList
        end
    end

    -- 是否有月卡
    if NetworkResData:moduleIsOpenInServer(ModuleSub.eMonthCard) then
        table.insert(self.mLeftTabInfoList, {Name = TR("超值月卡"), Type = leftTabType.eMonthCard})
        if self.mDefaultModuleSub == ModuleSub.eMonthCard then
            defaultIndex = #self.mLeftTabInfoList
        end
    end

    ---- 获取限时活动相关的条目
    --local activityInfo = NetworkResData:getTimedActivityOpenInfo(true)
    ---- 是否有累计充值
    --if activityInfo[ModuleSub.eTimedChargeTotal] then
    --    for _, item in pairs(activityInfo[ModuleSub.eTimedChargeTotal]) do
    --        table.insert(self.mLeftTabInfoList, {Name = item.Name, Type = leftTabType.eRechargeTotal, ActivityId = item.ActivityId})
    --    end
    --    if self.mDefaultModuleSub == ModuleSub.eTimedChargeTotal then
    --        defaultIndex = #self.mLeftTabInfoList
    --    end
    --end
    ---- 是否有单笔充值
    --if activityInfo[ModuleSub.eTimedChargeSingle] then
    --    for _, item in pairs(activityInfo[ModuleSub.eTimedChargeSingle]) do
    --        table.insert(self.mLeftTabInfoList, {Name = item.Name, Type = leftTabType.eSingleRecharge, ActivityId = item.ActivityId})
    --    end
    --    if self.mDefaultModuleSub == ModuleSub.eTimedChargeSingle then
    --        defaultIndex = #self.mLeftTabInfoList
    --    end
    --end
    ---- 是否有天数累计
    --if activityInfo[ModuleSub.eChargeDays] then
    --    for _, item in pairs(activityInfo[ModuleSub.eChargeDays]) do
    --        table.insert(self.mLeftTabInfoList, {Name = item.Name, Type = leftTabType.eChargeDays, ActivityId = item.ActivityId})
    --    end
    --    if self.mDefaultModuleSub == ModuleSub.eChargeDays then
    --        defaultIndex = #self.mLeftTabInfoList
    --    end
    --end
    --
    ---- 宝库抽奖
    --if activityInfo[ModuleSub.eTimedLuckDraw] then
    --    for _, item in pairs(activityInfo[ModuleSub.eTimedLuckDraw]) do
    --        table.insert(self.mLeftTabInfoList, {Name = item.Name, Type = leftTabType.eLuckDraw, ActivityId = item.ActivityId})
    --    end
    --    if self.mDefaultModuleSub == ModuleSub.eTimedLuckDraw then
    --        defaultIndex = #self.mLeftTabInfoList
    --    end
    --end

    local viewInfoList = {}
    for index, item in ipairs(self.mLeftTabInfoList) do
        table.insert(viewInfoList, {text = item.Name, tag = index})
    end

    if #viewInfoList == 0 then  -- 如果没有需要显示的页签，则显示一张背景图即可
        local niceImage = cc.Sprite:create("sc_18.jpg")
        niceImage:setPosition(cc.p(290, 404))
        self.mParentLayer:addChild(niceImage)
        return
    end

    local tempSize = ui.getImageSize("sc_29.png")
    local TabView = require("Common.TabView")
    self.mLeftTabLayer = TabView.new({
    normalImage = "sc_40.png",
    selectedImage = "sc_41.png",
    disabledImage = "sc_40.png",
    cellSize  = ui.getImageSize("sc_29.png"),
    default = defaultIndex,
    isVert = false,
    tabMargin = 10,
    tabPosition = TabView.eLeft, -- tab 按钮相对于cell的位置
    tabAlign = TabView.eTop,  -- tab 按钮相对于cell的排列方式
    tabList = viewInfoList,
    titlePosRateY = 0.52,
    cellHandler = function(parent, index)
    local tempBgSprite = cc.Sprite:create("sc_29.png")
    tempBgSprite:setPosition(cc.p(tempSize.width / 2, tempSize.height / 2))
    parent:addChild(tempBgSprite)

    local tempItem = self.mLeftTabInfoList[index]
    if tempItem.Type == leftTabType.eVip then -- Vip
        self:createLeftVip(tempBgSprite, tempSize)
    elseif tempItem.Type == leftTabType.eRechargeTotal then -- 累计充值
    self:createLeftRechargeTotal(tempBgSprite, tempSize, tempItem.ActivityId)
elseif tempItem.Type == leftTabType.eSingleRecharge then -- 单笔充值
self:createLeftSingleRecharge(tempBgSprite, tempSize, tempItem.ActivityId)
elseif tempItem.Type == leftTabType.eChargeDays then -- 天数累计
self:createLeftChargeDays(tempBgSprite, tempSize, tempItem.ActivityId)
elseif tempItem.Type == leftTabType.eMonthCard then -- 超值月卡
self:createLeftMonthCard(tempBgSprite, tempSize)
elseif tempItem.Type == leftTabType.eLuckDraw then  -- 宝库抽奖
self:createLeftLuckDraw(tempBgSprite, tempSize, tempItem.ActivityId)
end
end,
changedHandler = function(toIndex, fromIndex)
-- todo
end
})
self.mLeftTabLayer:setAnchorPoint(cc.p(0.5, 0.5))
self.mLeftTabLayer:setPosition(cc.p(310, 404))
self.mParentLayer:addChild(self.mLeftTabLayer)
end

-- 创建页面右边部分
function RechargeScene:createRightView()
    self.mRechargeView = ccui.ListView:create()
    -- set list view ex direction
    self.mRechargeView:setDirection(ccui.ScrollViewDir.vertical)
    self.mRechargeView:setBounceEnabled(true)
    self.mRechargeView:setContentSize(cc.size(510, 532))
    self.mRechargeView:setPosition(cc.p(610, 139))
    self.mParentLayer:addChild(self.mRechargeView)
end

-- 创建页面左边部分的Vip页签
function RechargeScene:createLeftVip(parent, parentSize)
    local text
    if self.mPlayerVipLv >= SUPER_VIP_LEVEL then
        text = string.format(TR("当前VIP等级: SVIP%d"), self.mPlayerVipLv - SUPER_VIP_LEVEL + 1)
    else
    text = string.format(TR("当前VIP等级: VIP%d"), self.mPlayerVipLv)
end
self.mCurVipLvLabel = ui.newLabel({
text = text,
x = parentSize.width * 0.5,
y = parentSize.height - 30,
font = _FONT_TITLE,
size = 23,
align = ui.TEXT_ALIGN_CNETER,
valign = ui.TEXT_ALIGN_CENTER,
color = cc.c3b(0xfb, 0xfe, 0x00),
needOutLine = true,
outlineColor = ColorList.ccOutline,
})
parent:addChild(self.mCurVipLvLabel)

local diamondImage = GetPlayerAttrImage(ResourcetypeSub.eDiamond)
self.mTargetVipLvLabel = ui.newLabel({
text = string.format(TR("再购买{06ff00}0{ffffff} 成为: {fbfe00}VIP0")),
x = parentSize.width * 0.5,
y = parentSize.height - 60,
font = _FONT_TITLE,
size = 20,
align = ui.TEXT_ALIGN_CNETER,
valign = ui.TEXT_ALIGN_CENTER,
needOutLine = true,
outlineColor = ColorList.ccOutline,
})
parent:addChild(self.mTargetVipLvLabel)

--- 计算经验值
self.mVipExpProg = require("Common.ProgressBar").new({
bgImage = "sc_11.png",
barImage = "sc_12.png",
currValue = 0,  -- 当前进度
maxValue = 100, -- 最大值
barType = ProgressBarType.eHorizontal, -- 进度条类型，水平进度／垂直进度条，取值为ProgressBarType的枚举值。
needLabel = true,   -- 是否需要文字显示进度
color = ColorList.ccWhite,
outlineColor = ColorList.ccOutline
})
self.mVipExpProg:setPosition(cc.p(parentSize.width * 0.5, parentSize.height - 100))
parent:addChild(self.mVipExpProg)

--- 查看等级特权描述的按钮
local tempBtn = ui.newButton({
normalImage = "c_7.png",
position = cc.p(parentSize.width * 0.5, 45),
text = TR("VIP特权"),
fontSize = 22,
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = function()
cc.Director:getInstance():pushScene(require("Store.VipPrivilegeScene").new())
--            self:addChild(require("Store.VipPrivilegeLayer").new(self.mPlayerVipLv))
end
})
parent:addChild(tempBtn)

local vipGiftBkg = cc.Sprite:create("sc_25.png")
vipGiftBkg:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.7))
parent:addChild(vipGiftBkg)

self.mVipLvGiftLabel = ui.newLabel({
text = string.format(TR("{fbfe00}VIP%d {ffffff}尊享礼包"), 0),
x = 88,
y = 13,
font = _FONT_TITLE,
size = 20,
color = ColorList.ccWhite,
needOutLine = true,
outlineColor = ColorList.ccOutline,
align = ui.TEXT_ALIGN_CENTER,
valign = ui.TEXT_ALIGN_CENTER,
})
vipGiftBkg:addChild(self.mVipLvGiftLabel)

--- 创建VIP特权描述信息的view
local tempSliderView = require("Common.SliderTableView").new({
width = 360,
height = 245,
isVertical = false,
selectIndex = self.mCurSelVipLv,
selItemOnMiddle = true,
disableOutsideClick = false,
itemCountOfSlider = function()
return VipModel.items_count
end,
itemSizeOfSlider = function()
return 360, 125
end,
sliderItemAtIndex = function(pSender, itemNode, itemIndex, isSelected)
local propsList = GoodsOutputRelation.items[MODELID_VIP0 + itemIndex] or {}
for i = 1, table.maxn(propsList) do
    local item = propsList[i]
    --创建卡牌
    local tempCard = createCardNode({
    resourceTypeSub = item.outputTypeID,
    modelId = item.outputModelID,
    num = item.outputNum,
    cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum},
    isTouch = true,
    })
    local x = 55 + ((i - 1) % 3) * 110
    local y = 140 - (math.ceil(i / 3) - 1) * 120
    tempCard:setPosition(cc.p(x, y))
    itemNode:addChild(tempCard)
end
end,
selectItemChanged = function(sender, index)
self.mCurSelVipLv = index
if self.mCurSelVipLv >= self.mMaxVip then
    self.mCurSelVipLv = self.mMaxVip
end
self:updateLayer()
end
})
tempSliderView:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.4))
parent:addChild(tempSliderView)
tempSliderView:setSelectItemIndex(self.mCurSelVipLv)
tempSliderView:setTouchEnabled(false)
end

-- 创建页面左面部分累计充值页签
function RechargeScene:createLeftRechargeTotal(parent, parentSize, activityId)
    local tempTotalInfo = self.mChargeTotalInfo and self.mChargeTotalInfo[activityId]
    if not tempTotalInfo then
        self:requestChargeTotalInfo(activityId)
        return
    end

    -- 活动倒计时（活动倒计时）
    local tempLabel = ui.newLabel({
    text = TR("{7rdj_20.png}活动倒计时："),
    x = 25,
    y = parentSize.height - 60,
    font = _FONT_TITLE,
    size = 22,
    color = ColorList.ccGold,
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)

    -- 倒计时
    local timeOutSprite = cc.Sprite:create("sc_25.png")
    timeOutSprite:setAnchorPoint(cc.p(0, 0.5))
    timeOutSprite:setPosition(cc.p(parentSize.width * 0.43, parentSize.height - 60))
    parent:addChild(timeOutSprite)

    local timeOutLabel = ui.newLabel({
    text = TR("0天 00:00:00"),
    x = parentSize.width * 0.43,
    y = parentSize.height - 60,
    font = _FONT_TITLE,
    size = 22,
    color = ColorList.ccBlue,
    needOutLine = true,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    timeOutLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(timeOutLabel)

    -- 活动奖励进度提示（累计充值）
    local tempLabel = ui.newLabel({
    text = TR("累计充值"),
    x = 25,
    y = parentSize.height - 100,
    font = _FONT_TITLE,
    size = 22,
    color = ColorList.ccGold,
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)
    -- 活动奖励进度
    local tempProg = require("Common.ProgressBar").new({
    bgImage = "sc_11.png",
    barImage = "sc_12.png",
    currValue = 0,  -- 当前进度
    maxValue = 100, -- 最大值
    barType = ProgressBarType.eHorizontal, -- 进度条类型，水平进度／垂直进度条，取值为ProgressBarType的枚举值。
    needLabel = true,   -- 是否需要文字显示进度
    color = ColorList.ccWhite,
    outlineColor = ColorList.ccOutline
    })
    tempProg:setScale(0.8)
    tempProg:setPosition(cc.p(parentSize.width * 0.65, parentSize.height - 100))
    parent:addChild(tempProg)

    -- 创建左箭头
    local leftSprite = cc.Sprite:create("c_59.png")
    leftSprite:setPosition(cc.p(15, parentSize.height * 0.45))
    parent:addChild(leftSprite, 2)

    -- 创建右箭头
    local rightSprite = cc.Sprite:create("c_29.png")
    rightSprite:setPosition(cc.p(parentSize.width - 15, parentSize.height * 0.45))
    parent:addChild(rightSprite, 2)

    if tempTotalInfo.ChargeTotalDrawNums and #tempTotalInfo.ChargeTotalDrawNums > 0 then
        -- 设置倒计时
        local array = {
        cc.DelayTime:create(0.5),
        cc.CallFunc:create(function()
        local tempTime = tempTotalInfo.HLHKTotalRecharge - NetworkResData:getCurrentTime()
        local tempStr = formatTime(tempTime)
        timeOutLabel:setString(tempStr)
    end)
    }
    timeOutSprite:runAction(cc.RepeatForever:create(cc.Sequence:create(array)))
    -- 设置领取奖励的默认进度
    tempProg:setMaxValue(tempTotalInfo.ChargeTotalDrawNums[1].Id or 0)
    tempProg:setCurrValue(tempTotalInfo.ChargeTotalReward or 0)

    -- 创建奖励列表
    local sliderSize = cc.size(parentSize.width * 0.9, parentSize.height * 0.7)
    local tempSliderView = require("Common.SliderTableView").new({
    width = sliderSize.width,
    height = sliderSize.height,
    isVertical = false,
    selectIndex = 0,
    selItemOnMiddle = true,
    disableOutsideClick = false,
    itemCountOfSlider = function()
    return #tempTotalInfo.ChargeTotalDrawNums or 0
end,
itemSizeOfSlider = function()
return sliderSize.width, sliderSize.height
end,
sliderItemAtIndex = function(pSender, itemNode, itemIndex, isSelected)
local tempItem = tempTotalInfo.ChargeTotalDrawNums[itemIndex + 1]
local resourceList = tempItem.ResourceList

local itemCount = #resourceList
for index, item in ipairs(resourceList) do
    local tempPosX, tempPosY
    if itemCount < 5 then
        tempPosX = sliderSize.width / 2 - ((itemCount + 1) / 2 - index) * 97
        tempPosY = sliderSize.height * 0.57
    else
    tempPosX = 55 + ((index - 1) % 4) * 97
    tempPosY = sliderSize.height - 80 - math.floor((index - 1) / 4) * 130
end
--创建卡牌
local tempCard = createCardNode({
resourceTypeSub = item.ResourceTypeSub, -- 资源类型
modelId = item.ModelId,  -- 模型Id
num = item.Count, -- 资源数量
cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eName, CardShowAttr.eNum}, -- 卡牌上需要显示的属性，枚举 CardShowAttr 值的集合
isTouch = true, --是否可点击
target = self, --该界面弹出的父节点
})
tempCard:setScale(0.9)
tempCard:setPosition(cc.p(tempPosX, tempPosY))
itemNode:addChild(tempCard)
end

-- 领取按钮
local tempBtn = ui.newButton({
normalImage = (tempItem.Status == 1) and "c_7.png" or "c_84.png",
position = cc.p(sliderSize.width * 0.5, 40),
text = (tempItem.Status ~= 2) and TR("领取") or TR("已领取"),
fontSize = 22,
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = function()
if tempItem.Status ~= 1 then
    if tempItem.Status == 0 then  -- 不可领取
        ui.showFlashView({parent = self, text = string.format(TR("累计充值满%d可以领取该奖励"), tempItem.NeedValue),})
    elseif tempItem.Status == 2 then  -- 以领取
    ui.showFlashView({parent = self, text = TR("该奖励已领取"),})
end

return
end
self:requestDrawChargeTotalReward(activityId, tempItem.Id)
end
})
itemNode:addChild(tempBtn)
end,
selectItemChanged = function(sender, index)
local tempItem = tempTotalInfo.ChargeTotalDrawNums[index + 1]
if tempItem then
    tempProg:setMaxValue(tempItem.Id or 0)
    tempProg:setCurrValue(tempTotalInfo.ChargeTotalReward or 0)
end
end
})
tempSliderView:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.4))
parent:addChild(tempSliderView)
end
end

-- 创建页面左边部分单笔充值页签
function RechargeScene:createLeftSingleRecharge(parent, parentSize, activityId)
    local tempSingleInfo = self.mChargeSingleInfo and self.mChargeSingleInfo[activityId]
    if not tempSingleInfo then
        self:requestChargeSingleInfo(activityId)
        return
    end
    --
    local tempSprite = cc.Sprite:create("sc_53.png")
    tempSprite:setPosition(cc.p(parentSize.width / 2, parentSize.height * 0.67))
    parent:addChild(tempSprite)

    -- 活动倒计时（活动倒计时）
    local tempLabel = ui.newLabel({
    text = TR("{7rdj_20.png}活动倒计时："),
    x = 25,
    y = parentSize.height - 60,
    font = _FONT_TITLE,
    size = 22,
    color = ColorList.ccGold,
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)

    -- 倒计时
    local timeOutSprite = cc.Sprite:create("sc_25.png")
    timeOutSprite:setAnchorPoint(cc.p(0, 0.5))
    timeOutSprite:setPosition(cc.p(parentSize.width * 0.43, parentSize.height - 60))
    parent:addChild(timeOutSprite)
    --
    local timeOutLabel = ui.newLabel({
    text = TR("0天 00:00:00"),
    x = parentSize.width * 0.43,
    y = parentSize.height - 60,
    font = _FONT_TITLE,
    size = 22,
    color = ColorList.ccBlue,
    needOutLine = true,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    timeOutLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(timeOutLabel)

    -- 活动提示
    local maxSingleLabel = ui.newLabel({
    text = string.format(TR("单笔充值{FBFE00}%d元{FFFFFF}即可领取"), 100000),
    x = parentSize.width / 2,
    y = parentSize.height * 0.45,
    font = _FONT_DEFAULT,
    size = 22,
    color = ColorList.ccWhite,
    needOutLine = true,
    align = ui.TEXT_ALIGN_CENTER,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    parent:addChild(maxSingleLabel)

    -- 单笔充值只会有一档，如果一个活动存在多档的情况,这里做了容错
    if tempSingleInfo.ChargeSingleDrawNums and #tempSingleInfo.ChargeSingleDrawNums > 0 then
        -- 设置倒计时
        local array = {
        cc.DelayTime:create(0.5),
        cc.CallFunc:create(function()
        local tempTime = tempSingleInfo.HLHKSingleRecharge - NetworkResData:getCurrentTime()
        local tempStr = formatTime(tempTime)
        timeOutLabel:setString(tempStr)
    end)
    }
    timeOutSprite:runAction(cc.RepeatForever:create(cc.Sequence:create(array)))

    -- 设置领取奖励的需要的钻石
    local tempItem = tempSingleInfo.ChargeSingleDrawNums[1]
    if tempItem then
        maxSingleLabel:setString(string.format(TR("单笔充值{FBFE00}%d元{FFFFFF}即可领取"), tempItem.Id))
    end

    -- 创建奖励列表
    local sliderSize = cc.size(parentSize.width * 0.9, parentSize.height * 0.4)
    local tempSliderView = require("Common.SliderTableView").new({
    width = sliderSize.width,
    height = sliderSize.height,
    isVertical = false,
    selectIndex = 0,
    selItemOnMiddle = true,
    disableOutsideClick = false,
    itemCountOfSlider = function()
    return #tempSingleInfo.ChargeSingleDrawNums or 0
end,
itemSizeOfSlider = function()
return sliderSize.width, sliderSize.height
end,
sliderItemAtIndex = function(pSender, itemNode, itemIndex, isSelected)
local tempItem = tempSingleInfo.ChargeSingleDrawNums[itemIndex + 1]
local resourceList = tempItem.ResourceList

local itemCount = #resourceList
for index, item in ipairs(resourceList) do
    local tempPosX, tempPosY
    if itemCount < 5 then
        tempPosX = sliderSize.width / 2 - ((itemCount + 1) / 2 - index) * 97
        tempPosY = sliderSize.height * 0.7
    else
    tempPosX = 55 + ((index - 1) % 4) * 97
    tempPosY = sliderSize.height - 50 - math.floor((index - 1) / 4) * 130
end
--创建卡牌
local tempCard = createCardNode({
resourceTypeSub = item.ResourceTypeSub, -- 资源类型
modelId = item.ModelId,  -- 模型Id
num = item.Count, -- 资源数量
cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eName, CardShowAttr.eNum}, -- 卡牌上需要显示的属性，枚举 CardShowAttr 值的集合
isTouch = true, --是否可点击
target = self, --该界面弹出的父节点
})
tempCard:setScale(0.9)
tempCard:setPosition(cc.p(tempPosX, tempPosY))
itemNode:addChild(tempCard)
end

-- 领取按钮
local tempBtn = ui.newButton({
normalImage = (tempItem.Status == 1) and "c_7.png" or "c_84.png",
position = cc.p(sliderSize.width * 0.5, 35),
text = (tempItem.Status ~= 2) and TR("领取") or TR("已领取"),
fontSize = 22,
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = function()
if tempItem.Status ~= 1 then
    if tempItem.Status == 0 then  -- 不可领取
        ui.showFlashView({parent = self, text = string.format(TR("单笔充值%d可以领取该奖励"), tempItem.Id),})
    elseif tempItem.Status == 2 then  -- 以领取
    ui.showFlashView({parent = self, text = TR("该奖励已领取"),})
end

return
end
self:requestDrawSingleChargeReward(activityId, tempItem.Id)
end
})
itemNode:addChild(tempBtn)
end,
selectItemChanged = function(sender, index)
local tempItem = tempSingleInfo.ChargeSingleDrawNums[index + 1]
if tempItem then
    maxSingleLabel:setString(string.format(TR("单笔充值{FBFE00}%d元{FFFFFF}即可领取"), tempItem.Id))
end
end
})
tempSliderView:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.2))
parent:addChild(tempSliderView)
if #tempSingleInfo.ChargeSingleDrawNums == 1 then -- 如果只有一条就不让其滑动
    tempSliderView:setTouchEnabled(false)
end
end
end

-- 创建页面左边部分天数累计页签
function RechargeScene:createLeftChargeDays(parent, parentSize, activityId)
    local tempDaysInfo = self.mChargeDaysInfo and self.mChargeDaysInfo[activityId]

    for i, v in pairs(tempDaysInfo or {}) do
        if v.ActivityId == activityId then
            tempDaysInfo = v
            break
        end
    end
    if not tempDaysInfo then
        self:requestChargeDaysInfo(activityId)
        return
    end

    --
    local tempSprite = cc.Sprite:create("sc_55.png")
    tempSprite:setPosition(cc.p(parentSize.width / 2, parentSize.height * 0.67))
    parent:addChild(tempSprite)

    -- 活动倒计时（活动倒计时）
    local tempLabel = ui.newLabel({
    text = TR("{7rdj_20.png}活动倒计时："),
    x = 25,
    y = parentSize.height - 60,
    font = _FONT_TITLE,
    size = 22,
    color = ColorList.ccGold,
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)

    -- 倒计时
    local timeOutSprite = cc.Sprite:create("sc_25.png")
    timeOutSprite:setAnchorPoint(cc.p(0, 0.5))
    timeOutSprite:setPosition(cc.p(parentSize.width * 0.43, parentSize.height - 60))
    parent:addChild(timeOutSprite)
    --
    local timeOutLabel = ui.newLabel({
    text = TR("0天 00:00:00"),
    x = parentSize.width * 0.43,
    y = parentSize.height - 60,
    font = _FONT_TITLE,
    size = 22,
    color = ColorList.ccBlue,
    needOutLine = true,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    timeOutLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(timeOutLabel)

    -- 提示信息
    local chargeDaysHintLabel = ui.newLabel({
    text = TR("累积充值达到一定天数，就可领取对应天数奖励"),
    x = parentSize.width / 2,
    y = parentSize.height * 0.45,
    font = _FONT_DEFAULT,
    size = 22,
    color = ColorList.ccWhite,
    needOutLine = true,
    align = ui.TEXT_ALIGN_CENTER,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    chargeDaysHintLabel:setMaxLineWidth(parentSize.width * 0.8)
    parent:addChild(chargeDaysHintLabel)

    dump(tempDaysInfo)
    if tempDaysInfo.ChargeDaysDrawNums and #tempDaysInfo.ChargeDaysDrawNums > 0 then
        -- 设置倒计时
        local array = {
        cc.DelayTime:create(0.5),
        cc.CallFunc:create(function()
        local tempTime = tempDaysInfo.ChargeDaysEndTime - NetworkResData:getCurrentTime()
        local tempStr = formatTime(tempTime)
        timeOutLabel:setString(tempStr)
    end)
    }
    timeOutSprite:runAction(cc.RepeatForever:create(cc.Sequence:create(array)))

    -- 获取默认显示的条目的Index
    local function getDefaultViewIndex()
    for index, item in ipairs(tempDaysInfo.ChargeDaysDrawNums) do
        if item.Status == 0 or item.Status == 1 then  -- 0:不能领取,1:能够领取,2:已经领取
            return index
        end
    end
    return 1
end

local defaultViewIndex = getDefaultViewIndex()
local tempItem = tempDaysInfo.ChargeDaysDrawNums[defaultViewIndex]

-- 创建奖励列表
local sliderSize = cc.size(parentSize.width * 0.9, parentSize.height * 0.4)
local tempSliderView = require("Common.SliderTableView").new({
width = sliderSize.width,
height = sliderSize.height,
isVertical = false,
selectIndex = defaultViewIndex - 1,
selItemOnMiddle = true,
disableOutsideClick = false,
itemCountOfSlider = function()
return #tempDaysInfo.ChargeDaysDrawNums
end,
itemSizeOfSlider = function()
return sliderSize.width, sliderSize.height
end,
sliderItemAtIndex = function(pSender, itemNode, itemIndex, isSelected)
local tempItem = tempDaysInfo.ChargeDaysDrawNums[itemIndex + 1]
local resourceList = tempItem.ResourceList

local tempPosX, tempPosY = 50, sliderSize.height * 0.7
-- 当前可以领取奖励第的天数或者当前可以充值的天数
local tempSprite = cc.Sprite:create("c_60.png")
tempSprite:setScale(0.5)
tempSprite:setPosition(cc.p(tempPosX, tempPosY))
itemNode:addChild(tempSprite)
--
local tempLabel = ui.newLabel({
text = string.format(TR("第%d天"), tempItem.Id),
font = _FONT_TITLE,                 -- 显示的字体, 默认为 _FONT_DEFAULT
size = 24,                          -- 显示字体的大小,默认为24号字
color = cc.c3b(0xFB, 0xFE, 0x00),   -- 显示的颜色，默认为 ColorList.ccWhite
needOutLine = true,                  -- 是否需要描边
align = ui.TEXT_ALIGN_CENTER,       -- 水平对齐方式, 默认为 ui.TEXT_ALIGN_LEFT
valign = ui.TEXT_VALIGN_CENTER,     -- 垂直对齐方式，默认为 ui.TEXT_VALIGN_CENTER
x = tempPosX - 10,                             -- x坐标， 默认为0
y = tempPosY,                       -- y坐标，默认为0
})
itemNode:addChild(tempLabel)

local itemCount = #resourceList
for index, item in ipairs(resourceList) do
    local tempPosX, tempPosY
    tempPosX = 130 + ((index - 1) % 3) * 97
    if itemCount < 4 then
        tempPosY = sliderSize.height * 0.7
    else
    tempPosY = sliderSize.height - 50 - math.floor((index - 1) / 3) * 130
end
--创建卡牌
local tempCard = createCardNode({
resourceTypeSub = item.ResourceTypeSub, -- 资源类型
modelId = item.ModelId,  -- 模型Id
num = item.Count, -- 资源数量
cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eName, CardShowAttr.eNum}, -- 卡牌上需要显示的属性，枚举 CardShowAttr 值的集合
isTouch = true, --是否可点击
target = self, --该界面弹出的父节点
})
tempCard:setScale(0.9)
tempCard:setPosition(cc.p(tempPosX, tempPosY))
itemNode:addChild(tempCard)
end

-- 领取按钮
local tempBtn = ui.newButton({
normalImage = (tempItem.Status == 1) and "c_7.png" or "c_84.png",
position = cc.p(sliderSize.width * 0.5, 35),
text = (tempItem.Status ~= 2) and TR("领取") or TR("已领取"),
fontSize = 22,
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = function()
if tempItem.Status ~= 1 then
    if tempItem.Status == 0 then  -- 不可领取
        ui.showFlashView({parent = self, text = string.format(TR("累计充值{FBFE00}%d天{FFFFFF}可领取该奖励"), tempItem.NeedValue),})
    elseif tempItem.Status == 2 then  -- 以领取
    ui.showFlashView({parent = self, text = TR("该奖励已领取"),})
end

return
end
self:requestDrawChargeDaysReward(activityId, tempItem.Id)
end
})
itemNode:addChild(tempBtn)
end,
selectItemChanged = function(sender, index)
-- Todo
end
})
tempSliderView:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.2))
parent:addChild(tempSliderView)
if #tempDaysInfo.ChargeDaysDrawNums == 1 then -- 如果只有一条就不让其滑动
    tempSliderView:setTouchEnabled(false)
end
end
end

-- 创建页面左边部分超值月卡页签
function RechargeScene:createLeftMonthCard(parent, parentSize)
    if not self.mMonthCardInfo then
        self:requestMonthCardInfo()
        return
    end

    -- 列表控件的显示大小
    local listViewSize = cc.size(parentSize.width - 20, parentSize.height - 20)
    -- 创建显示月卡信息的列表控件
    local tempListView = ccui.ListView:create()
    tempListView:setDirection(ccui.ScrollViewDir.vertical)
    tempListView:setBounceEnabled(true)
    tempListView:setContentSize(listViewSize)
    tempListView:setPosition(cc.p((parentSize.width - listViewSize.width) / 2, (parentSize.height - listViewSize.height) / 2))
    parent:addChild(tempListView)

    -- 月卡条目的图片列表
    local currTime = NetworkResData:getCurrentTime()
    local monthCardImgList = {"sc_58.png", "sc_57.png" }
    local cellHeight = listViewSize.height / 2
    local tempBgSize = ui.getImageSize("sc_58.png")
    for index = 1, CardModel.items_count do
        local tempMonthCard = self.mMonthCardInfo[index]
        local monthCardStatus = 0  -- 0: 未购买； 1:已经购买； 2 已领取
        if tempMonthCard and tempMonthCard.ExpireTime > currTime then
            monthCardStatus = tempMonthCard.CanDrawTodayReward and 1 or 2
        end

        local tempItem = CardModel.items[index]
        local tempLayer = ccui.Layout:create()
        tempLayer:setContentSize(cc.size(listViewSize.width, cellHeight))
        tempListView:pushBackCustomItem(tempLayer)

        -- 月卡类型的背景图
        local tempSprite = cc.Sprite:create(monthCardImgList[index] or "sc_57.png")
        tempSprite:setAnchorPoint(cc.p(0.5, 0))
        tempSprite:setPosition(cc.p(listViewSize.width / 2, 0))
        tempLayer:addChild(tempSprite)

        if monthCardStatus ~= 0 then
            local tempPosY = tempBgSize.height + 25
            local tempLabel = ui.newLabel({
            text = TR("激活\n奖励:"),
            x = 20,
            y = tempPosY,
            font = _FONT_DEFAULT,
            size = 24,
            color = ColorList.ccGold,
            needShadow = true,
            align = ui.TEXT_ALIGN_LEFT,
            valign = ui.TEXT_VALIGN_CENTER,
            })
            tempLabel:setAnchorPoint(cc.p(0, 0.5))
            tempLayer:addChild(tempLabel)

            -- 可活的钻石数
            local tempList = AnalysisStrResList(tempItem.buyReward)
            if #tempList > 0 then
                local tempSprite, tempLabel = ui.createLabelWithBg({
                bgFilename = GetPlayerAttrImage(ResourcetypeSub.eDiamond),
                labelStr = tempList[1].count,
                fontSize = 22,
                fontName = _FONT_DEFAULT,
                alignType = ui.TEXT_ALIGN_LEFT,
                offsetRate = 1,
                needShadow = true,
                })
                tempSprite:setPosition(cc.p(150, tempPosY))
                tempLayer:addChild(tempSprite)
            end
            -- 领取激活奖励按钮
            local tempBtn = ui.newButton({
            normalImage = "c_7.png",
            position = cc.p(listViewSize.width - 120, tempPosY),
            text = (monthCardStatus ~= 0) and tempMonthCard.CanDrawBuyReward and TR("领取") or TR("已领取"),
            fontSize = 22,
            clickAction = function()
            if not tempMonthCard.CanDrawBuyReward then
                ui.showFlashView({parent = self, text = TR("您已领取该激活奖励")})
                return
            end
            self:requestDrawBuyReward(tempMonthCard.CardId)
        end
        })
        tempLayer:addChild(tempBtn)

        -- 月卡剩余天数
        local tempCount = getDateFromSeconds(self.mMonthCardInfo[index].ExpireTime - currTime)
        local tempLabel = ui.newLabel({
        text = string.format(TR("剩余%d天"), tempCount),
        x = 150,
        y = tempBgSize.height * 0.23,
        font = _FONT_DEFAULT,
        size = 20,
        color = ColorList.ccWhite,
        needShadow = true,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_VALIGN_CENTER,
        })
        tempLayer:addChild(tempLabel)
    else
    -- 充值该月卡立即可以获得钻石的标题
    tempSprite = cc.Sprite:create("sc_59.png")
    tempSprite:setAnchorPoint(cc.p(0.5, 0))
    tempSprite:setPosition(cc.p(listViewSize.width / 2, tempBgSize.height))
    tempLayer:addChild(tempSprite)

    -- 充值该月卡立即可以获得钻石的数量
    local tempList = AnalysisStrResList(tempItem.buyReward)
    if #tempList > 0 then
        local tempLabel = ui.newLabel({
        text = tostring(tempList[1].count),
        x = 215,
        y = tempBgSize.height + 5,
        font = _FONT_TITLE,
        size = 24,
        color = ColorList.ccGold,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_TOP,
        })
        tempLabel:setAnchorPoint(cc.p(0.5, 0))
        tempLayer:addChild(tempLabel)
    end
end

-- 购买后每日可领取物品的提示
local tempLabel = ui.newLabel({
text = TR("月卡不参与任何充值类活动"),
x = 155,
y = tempBgSize.height * 0.58,
font = _FONT_DEFAULT,
size = 20,
color = ColorList.ccWhite,
needShadow = true,
needOutLine = true,
outlineColor = ColorList.ccOutline,
align = ui.TEXT_ALIGN_LEFT,
valign = ui.TEXT_VALIGN_CENTER,
})
tempLayer:addChild(tempLabel)
local tempLabel = ui.newLabel({
text = TR("激活后每日可领取"),
x = 155,
y = tempBgSize.height * 0.43,
font = _FONT_DEFAULT,
size = 20,
color = ColorList.ccWhite,
needOutLine = true,
outlineColor = ColorList.ccOutline,
needShadow = true,
align = ui.TEXT_ALIGN_LEFT,
valign = ui.TEXT_VALIGN_CENTER,
})
tempLayer:addChild(tempLabel)

-- 购买后每日可领取的物品
local tempList = AnalysisStrResList(tempItem.dailyReward)
if #tempList > 0 then
    local tempSprite, tempLabel = ui.createLabelWithBg({
    bgFilename = GetPlayerAttrImage(ResourcetypeSub.eDiamond),
    labelStr = tempList[1].count,
    fontSize = 22,
    fontName = _FONT_DEFAULT,
    alignType = ui.TEXT_ALIGN_LEFT,
    offsetRate = 1,
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    needShadow = true,
    })
    tempSprite:setAnchorPoint(cc.p(0, 0.5))
    tempSprite:setPosition(cc.p(270, tempBgSize.height * 0.43))
    tempLayer:addChild(tempSprite)
end

-- 购买按钮
local tempBtn = ui.newButton({
normalImage = tempMonthCard and "c_7.png" or "c_77.png",
position = cc.p(listViewSize.width - 120, tempBgSize.height * 0.21),
text = (monthCardStatus == 0) and TR("立即充值") or (monthCardStatus == 1) and TR("领取月卡") or TR("已领取"),
fontSize = 22,
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = function()
if monthCardStatus ~= 0 then
    if monthCardStatus == 1 then
        self:requestDrawDailyReward(tempMonthCard.CardId)
    else
    ui.showFlashView({parent = self, text = TR("您已领取该奖励")})
    return
end
else
if NetworkResData:moduleIsOpenInServer(ModuleSub.eCharge) == false then
    ui.showFlashView({parent = self, text = TR("暂未开放充值")})
    return
end


local canPurchase = IPlatform:getInstance():isRechargeSupported()
if not canPurchase then
    ui.showFlashView({parent = self, text = TR("暂不支持充值")})
    return
end

self:requestGenerateOrderID("CardInfo", "GenerateOrderID", {monthCardId = tempItem.ID, Price = tempItem.price})
end
end
})
tempBtn:setScale(0.8)
tempLayer:addChild(tempBtn)

-- local debugModel = tonumber(IPlatform:getInstance():getConfigItem("Debug"))
-- if CCApplication:getInstance():getTargetPlatform() == kTargetAndroid then
--     local godModel = tonumber(IPlatform:getInstance():getConfigItem("GodModel"))
--     if godModel and godModel > 0 then
--         debugModel = 1
--     else
--         debugModel = 0
--     end
-- end

-- if debugModel and debugModel > 0 then
--     -- 模拟充值月卡按钮
--     local tempBtn = ui.newButton({
--         normalImage = "c_76.png",
--         position = cc.p(listViewSize.width - 120, 150),
--         text = TR("测试购买"),
--         fontSize = 22,
--         clickAction = function()
--             if tempMonthCard then
--                 ui.showFlashView({parent = self, text = TR("已购买该月卡")})
--                 return
--             end
--             self:requestMonthCardActivity(tempItem.ID)
--         end
--     })
--     tempLayer:addChild(tempBtn)
-- end
end
end

-- 创建页面左边部分宝库抽奖页签
function RechargeScene:createLeftLuckDraw(parent, parentSize, activityId)
    -- 宝库抽奖背景图
    local tempSprite = cc.Sprite:create("sc_60.png")
    tempSprite:setPosition(cc.p(parentSize.width / 2, parentSize.height / 2))
    parent:addChild(tempSprite)

    -- 跳转到宝库抽奖页面的按钮
    local tempBtn = ui.newButton({
    normalImage = "c_7.png",
    position = cc.p(parentSize.width * 0.5, parentSize.height * 0.42),
    text = TR("前往抽奖"),
    fontSize = 24,
    textColor = ColorList.ccWhite,
    outlineColor = ColorList.ccOutline,
    clickAction = function()
    game.replaceRootScene(require("TimedActivity.TimedActivityScene").new({moduleID = ModuleSub.eTimedLuckDraw, index = activityId}),"CCTransitionShrinkGrow", 0.2 )
end
})
parent:addChild(tempBtn)
end

---------------------------------------------
calcUpdataVipLvExp = function()
local player = NetworkResData:getPlayerInfo()
local nextVipLv = player.Vip + 1
local item = VipModel.items[nextVipLv]
if not item then
    return 0,0
end
return player.VipEXP, item.expTotal
end

--- 计算达到level等级VIP需要的经验数
calcReachVIPExp = function(level)
local player = NetworkResData:getPlayerInfo()
-- 达到level需要的VIP经验数
local item = VipModel.items[level]
if item then
    return math.max(item.expTotal - player.VipEXP, 0)
end
return 0
end

--- 刷新右边充值产品列表
function RechargeScene:refreshRechargeView()
    if not self.mRechargeView then
        return
    end

    dump("refreshRechargeView", table.maxn(self.mChargeInfoList))
    self.mRechargeView:removeAllChildren()
    for i = 1, table.maxn(self.mChargeInfoList) do
        local lvItem = ccui.Layout:create()
        lvItem:setContentSize(cc.size(500, 532 / 4))

        local info = self.mChargeInfoList[i]
        local index = math.min(#self.mRechargeList, i)
        local data = self.mRechargeList[index]

        local cellBkg = cc.Sprite:create("sc_5.png")
        cellBkg:setPosition(cc.p(250, 70))
        lvItem:addChild(cellBkg)

        local iconSprite = cc.Sprite:create(data.icon)
        iconSprite:setPosition(cc.p(67, 68))
        cellBkg:addChild(iconSprite)
        -- dump(info,"infooooooo")
        --local _,str2 = self:isFormatPrice(info.ChargePoint)
        -- print("jkjkjkkkkkkkkk===  ",str2)
        local priceLabel = ui.newLabel({
        text = string.format(TR("仅售:%s"), tostring(info.ChargePoint)),
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccWhite,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_VALIGN_CENTER,
        dimensions = cc.size(240, 32)
        })
        priceLabel:setPosition(cc.p(234, 45))
        cellBkg:addChild(priceLabel)


        local btnImage = "c_8.png"
        if NetworkResData:moduleIsOpenInServer(ModuleSub.eCharge) == false then
            btnImage = "c_84.png"
        end
        local rechargeButton = ui.newButton({
        normalImage = btnImage,
        position = cc.p(382, 53),
        text = TR("购买"),
        fontSize = 24,
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        clickAction = function()
        if NetworkResData:moduleIsOpenInServer(ModuleSub.eCharge) == false then
            ui.showFlashView({parent = self, image = nil, text = TR("暂未开放充值")})
            return
        end
        local channelName = IPlatform:getInstance():getConfigItem("Channel")
        if channelName == "MQKK" then
            self:requestTestRecharge(info.ChargePoint)
            return
        end
        local canPurchase = IPlatform:getInstance():isRechargeSupported()
        if not canPurchase then
            ui.showFlashView({parent = self, image = nil, text = TR("暂不支持充值")})
            return
        end
        IPlatform:getInstance():rechargeBegin()
        -- 获取订单ID
        self:requestGenerateOrderID("PlayerCharge", "GenerateOrderID", info)
    end
    })
    cellBkg:addChild(rechargeButton)
    local lableValue = ui.newLabel({
    text = "",
    size = 23,
    -- color = cc.c3b(0xE8, 0xFF, 0x2C),
    color = cc.c3b(0x08, 0x76, 0xCB),
    font = _FONT_TITLE,
    align = ui.TEXT_ALIGN_LEFT,
    valign = ui.TEXT_VALIGN_TOP,
    needOutLine = true,
    x = 241,
    y = 105,
    dimensions = cc.size(250, 90),
    })
    lableValue:setAnchorPoint(cc.p(0.5, 1))

    if info.IsFirst and NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
        local icon = ""
        if info.Ratio == 2 then
            icon = "sc_16.png"
        elseif info.Ratio == 3 then
        icon = "sc_19.png"
    end
    if icon ~= "" then
        local iconSprite = cc.Sprite:create(icon)
        iconSprite:setPosition(cc.p(420,99))
        cellBkg:addChild(iconSprite)
    end
    lableValue:setString(string.format(TR("%d送%d"), info.GamePoint, info.GiveGamePoint))
    lableValue:setPosition(cc.p(241,105))
    cellBkg:addChild(lableValue)
else
lableValue:setString(string.format(TR("%d"), info.GamePoint))
lableValue:setPosition(cc.p(261,105))
cellBkg:addChild(lableValue)
end

self.mRechargeView:pushBackCustomItem(lvItem)
end
end

function RechargeScene:isFormatPrice(price )
    local ret = false
    local tempStr = tostring(price)
    local tempPrice
    local retStr
    if string.len(tempStr) >= 4 and tonumber(string.sub(tempStr, -1, -1)) == 0 and
        tonumber(string.sub(tempStr, -2, -2)) == 0 and tonumber(string.sub(tempStr, -3, -3)) == 0 then
        tempPrice = price / 1000
        retStr = self:caculateNumber(tempPrice)
        retStr = retStr .. "K"
        ret = true
    else
    retStr =  self:caculateNumber(price)
    ret = false
end
return ret, retStr
end
function RechargeScene:caculateNumber(num,deperator)
    --计算
    -- local chargeValueStr = tostring(1890000)
    -- local len = string.len(chargeValueStr)
    -- print("lengggggg",len)
    -- local left = len % 3
    -- if left == 1 then
    -- end
    local str1 =""
    local str = tostring(num)
    local strLen = string.len(str)

    if deperator == nil then
        deperator = "."
    end
    deperator = tostring(deperator)

    for i=1,strLen do
        str1 = string.char(string.byte(str,strLen+1 - i)) .. str1
        if math.mod(i,3) == 0 then
            --下一个数 还有
            if strLen - i ~= 0 then
                str1 = "."..str1
            end
        end
    end
    return str1

end

function RechargeScene:updateLayer()
    self.mPlayerVipLv = NetworkResData:getPlayerInfo().Vip

    local text = ""
    if self.mPlayerVipLv == self.mMaxVip then
        text = TR("您已经达到最高VIP等级了！！")
    else
    local selVipLv = self.mCurSelVipLv ~= 0 and self.mCurSelVipLv or 1
    local needVipExp = calcReachVIPExp(selVipLv)
    local diamondImage = GetPlayerAttrImage(ResourcetypeSub.eDiamond)
    if needVipExp > 0 then
        -- Vip11~20以及以上显示为SVIP1~10
        if selVipLv >= SUPER_VIP_LEVEL then
            text = string.format(TR("再购买{06ff00}%d {e8ff2c}钻石{ffffff}成为: {fbfe00}SVIP%d"),
            needVipExp, selVipLv - SUPER_VIP_LEVEL + 1)
        else
        text = string.format(TR("再购买{06ff00}%d {e8ff2c}钻石{ffffff}成为: {fbfe00}VIP%d"),
        needVipExp, selVipLv)
    end
end
end
self.mTargetVipLvLabel:setString(text)
-- Vip11~20以及以上显示为SVIP1~10
if self.mCurSelVipLv >= SUPER_VIP_LEVEL then
    self.mVipLvGiftLabel:setString(string.format(TR("{fbfe00}SVIP%d 尊享礼包"), self.mCurSelVipLv - SUPER_VIP_LEVEL + 1))
else
self.mVipLvGiftLabel:setString(string.format(TR("{fbfe00}VIP%d 尊享礼包"), self.mCurSelVipLv))
end
-- Vip11~20以及以上显示为SVIP1~10
local txtVipinfo
if self.mPlayerVipLv >= SUPER_VIP_LEVEL then
    txtVipinfo = string.format(TR("当前VIP等级: SVIP%d"), self.mPlayerVipLv - SUPER_VIP_LEVEL + 1)
else
txtVipinfo = string.format(TR("当前VIP等级: VIP%d"), self.mPlayerVipLv)
end
self.mCurVipLvLabel:setString(txtVipinfo)

local curExp, maxExp
if self.mPlayerVipLv < self.mMaxVip then
    curExp, maxExp = calcUpdataVipLvExp()
else
curExp = 100
maxExp = 100
end
--- 计算经验值
self.mVipExpProg:setMaxValue(maxExp)
self.mVipExpProg:setCurrValue(curExp)
end

--- AppStore 或 第三方平台 充值完成后SDK的回调
function RechargeScene:onPurchaseFinish(result, productInfo)
    IPlatform:getInstance():rechargeEnd()
    if result == "Failed" then
        print("recharge failed")
        return
    end

    ---针对AppSrore充值的处理，需要通知我们的充值服务器，充值已经成功
    local partnerID = IPlatform:getInstance():getConfigItem("PartnerID")
    if partnerID == "101" then
        local url = NetworkResData:getServerInfo().ChargeServerUrl
        local cacheData = {
        RechargeUrl = url,
        GameAlias = "QYC",
        ProductID = productInfo.ProductId,
        OrderID = productInfo.OrderID,
        Receipt = result,
        OfficialOrTest = NetworkResData:getServerInfo().OfficialOrTest
        }
        LocalData:saveRechargeLog(cacheData)
        local base64 = CommunicationDataEncodeClass:new()
        base64:SetKey("")
        -- 对输入内容进行一次BASE64编码
        local base64ReceiptData = base64:EncryptDataAndBase64(result, string.len(result))
        local postData = string.format("GameAlias=%s&ProductID=%s&OrderID=%s&ReceiptData=%s&OfficialOrTest=%d",
        "QYC", productInfo.ProductId, productInfo.OrderID, base64ReceiptData, NetworkResData:getServerInfo().OfficialOrTest)
        self:requestRecharege(url, postData)
        return
    end

    -- 非AppStore渠道延迟刷新列表，无需通知我们的充值服务器，直接延迟刷新就可以了
    self:delayRefreshList()
    dump("onPurchaseFinish end")
end

-- 延迟刷新列表
-- @notUseLoadingLayer 是否显示loading界面，默认显示
function RechargeScene:delayRefreshList(notUseLoadingLayer)
    print("delayRefreshList")
    if self.mScheduleHandle then
        return
    end
    if not notUseLoadingLayer then
        LoadingWait:begin(self)
    end
    -- SDK处理完成回调后延迟4秒刷新充值列表
    self.mScheduleHandle = scheduler:scheduleScriptFunc(function()
    if self.mScheduleHandle then
        scheduler:unscheduleScriptEntry(self.mScheduleHandle)
        self.mScheduleHandle = nil

        self.mChargeTotalInfo = nil -- 充值成功后需要重新获取该信息
        self.mChargeSingleInfo = nil -- 充值成功后需要重新获取该信息
        self.mChargeDaysInfo = nil -- 充值成功后需要重新获取该信息

        self:requestGetChargeList(notUseLoadingLayer)
    end
end, 5.0, false)
end

--- =============================== 服务器请求和响应 ============================

--- 获取充值产品列表的服务器请求
function RechargeScene:requestGetChargeList(notUseLoadingLayer)
    if not notUseLoadingLayer then
        LoadingWait:begin(self)
    end
    HttpRequest("PlayerCharge", "GetChargeList", {}, function(response)
    LoadingWait:ends()
    if response.Status == 0 then
        self.mChargeInfoList = response.Value
        self:refreshRechargeView()
        self.mPlayerVipLv = NetworkResData:getPlayerInfo().Vip
        self.mBkgLayer:refreshPlayerAttrs({ResourcetypeSub.eDiamond})

        -- 刷新页面左边部分
        self.mLeftTabLayer:reloadPage()
    end
end)
end

--- 请求充值订单ID(请求订单成功后调用AppStore或第三方的充值平台)
--[[
-- 参数
moduleName: 获取订单信息的模块名
methodName: 获取订单信息的方法名
productInfo: 充值档位信息, 如果该信息中 ProductId 为nil，则需要在获取订单信息的接口中返回 ProductId 信息
]]
function RechargeScene:requestGenerateOrderID(moduleName, methodName, productInfo)
    LoadingWait:begin(self)
    local product = {
    productInfo.ProductId or productInfo.monthCardId,
    IPlatform:getInstance():getDeviceMAC(),
    IPlatform:getInstance():getDeviceUUID(),
    IPlatform:getInstance():getDeviceIMEI()
    }
    HttpRequest(moduleName, methodName, product, function(response)
    LoadingWait:ends()
    if response.Status == 0 then
        local info = {}
        local serverInfo = NetworkResData:getServerInfo(true)
        local userLoginInfo = NetworkResData:getUserLoginInfo()
        local isMothCard = productInfo.ProductId == nil

        info.MothCard = isMothCard and 1 or 0   -- 是否是月卡
        info.ProductName = TR("钻石")                                    --: 购买产品名称(钻宝、晶石)
        info.ProductID = productInfo.ProductId or response.Value.ProductId     --: 充值档位ID(string)
        info.OrderID = isMothCard and response.Value.OrderId or response.Value --: 订单ID(string)
        info.CurNum = self.mPlayerInfo.Diamond or 0 		            --: 当前(钻宝)数目(int)
        info.BuyNum = productInfo.GamePoint or 1		            --: 购买(钻宝)数目(int)
        info.PresentNum = productInfo.GiveGamePoint or 0	            --: 赠送(钻宝)数目(int)
        info.Price = isMothCard and productInfo.Price or productInfo.ChargePoint or 0	--: 价格(钻)(int)
        info.ServerID = serverInfo.ServerID or 0                  --: 当前服务器ID(int)
        info.ServerName = serverInfo.ServerName or ""	                --: 当前服务器名称(string)
        info.PlayerID = self.mPlayerInfo.PlayerId 	            -- 玩家ID(string)
        info.PlayerLevel = self.mPlayerInfo.Lv  	            --: 玩家等级(int)
        info.PlayerName = self.mPlayerInfo.PlayerName  	        --: 玩家名称(string)
        info.PlayerVipLevel = self.mPlayerInfo.Vip              --: 玩家VIP等级(int)
        info.ExtData = userLoginInfo.ExtraData or ""                 -- 登录服务器时返回的额外信息
        info.NotifyUrl = serverInfo.ChargeServerUrl or ""		    -- 充值回调地址

        local value = json.encode(info)
        dump(value)
        IPlatform:getInstance():recharge(value, function(result)
        local tempInfo = clone(productInfo)
        if isMothCard then
            productInfo.ProductId = response.ProductId
        end
        tempInfo.OrderID = isMothCard and response.Value.OrderId or response.Value
        self:onPurchaseFinish(result, tempInfo)
    end)
end
end)
end

--- 苹果官方充值平台充值成功返回后通知我们的充值服务器
function RechargeScene:requestRecharege(url, postData, productInfo)
    print("requestRecharege, url = ", url)
    LoadingWait:begin(self)
    local xhr = cc.XMLHttpRequest:new()
    xhr.responseType = cc.XMLHTTPREQUEST_RESPONSE_JSON
    local function onResponse(event)
    LoadingWait:ends()
    if event == "SUCCESS" and xhr.status == 200 then
        local res = cjson.decode(xhr.response)
        if res.Code == 0 then
            LocalData:clearRechargeLog(productInfo.OrderID)
            self:delayRefreshList()
            return
        end
        if res.Code == -1 then
            ui.showFlashView({parent = self, image = nil, text = TR("充值服务器未开启")})
        end
    end
end
xhr:open("POST", url)
xhr:registerScriptHandler(onResponse)
xhr:send(postData)
end

--- 苹果官方充值平台充值成功后没有通知我们的充值服务器的订单需要重新通知
function RechargeScene:retryRequestRecharege()
    print("retryRequestRecharege")
    local base64 = CommunicationDataEncodeClass:new()
    base64:SetKey("")
    self.mCurrentIndex = 1
    LoadingWait:begin(self)
    for i = 1, table.maxn(self.mRechargeLogList) do
        local value = self.mRechargeLogList[i]
        local base64ReceiptData = base64:EncryptDataAndBase64(value.Receipt, string.len(value.Receipt))
        local postData = string.format("GameAlias=%s&ProductID=%s&OrderID=%s&ReceiptData=%s&OfficialOrTest=%d",
        "QYC", value.ProductID, value.OrderID, base64ReceiptData, value.OfficialOrTest)
        local xhr = cc.XMLHttpRequest:new()
        xhr.responseType = cc.XMLHTTPREQUEST_RESPONSE_JSON
        local function onResponses(event)
        if event == "SUCCESS" and xhr.status == 200 then
            dump(xhr.response)
            local res = cjson.decode(xhr.response)
            if res.Code == 0 then
                print("clear log = ", value.OrderID)
                LocalData:clearRechargeLog(value.OrderID)
            end
        end
        if self.mCurrentIndex > table.maxn(self.mRechargeLogList) then
            self:delayRefreshList(true)
        end
    end
    xhr:open("POST", value.RechargeUrl)
    xhr:registerScriptHandler(onResponses)
    print("post, ", value.RechargeUrl)
    xhr:send(postData)
    self.mCurrentIndex = self.mCurrentIndex  + 1
end
end

--- 获取玩家限时活动累积充值信息
function RechargeScene:requestChargeTotalInfo(activityId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "GetChargeTotalInfo", {activityId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value then
        return
    end

    if not self.mChargeTotalInfo then
        self.mChargeTotalInfo = {}
    end
    self.mChargeTotalInfo[activityId] = response.Value
    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 领取累积充值礼包
function RechargeScene:requestDrawChargeTotalReward(activityId, rewardId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "DrawChargeTotalReward", {activityId, rewardId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
        return
    end

    local messageBox = require("Common.MessageBoxLayer").new({
    bgImage = "c_43.png",
    title = TR("奖励"),
    closeBtnImage = "c_15.png",
    middleBtnTitle = TR("确定"),
    })
    self:addChild(messageBox)
    messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

    -- 刷新页面Title上的属性
    self.mBkgLayer:refreshPlayerAttrs()

    -- 更新累计充值信息列表中该条目的信息
    local tempDrawNums = self.mChargeTotalInfo and self.mChargeTotalInfo[activityId] and self.mChargeTotalInfo[activityId].ChargeTotalDrawNums
    for index, item in pairs(tempDrawNums or {}) do
        if item.Id == rewardId then
            item.Status = 2  -- 标记为已经领取
            break
        end
    end
    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 获取玩家限时活动单笔充值信息
function RechargeScene:requestChargeSingleInfo(activityId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "GetChargeSingleInfo", {activityId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value then
        return
    end

    if not self.mChargeSingleInfo then
        self.mChargeSingleInfo = {}
    end
    self.mChargeSingleInfo[activityId] = response.Value
    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 领取单次充值奖励
function RechargeScene:requestDrawSingleChargeReward(activityId, rewardId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "DrawSingleChargeReward", {activityId, rewardId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
        return
    end

    local messageBox = require("Common.MessageBoxLayer").new({
    bgImage = "c_43.png",
    title = TR("奖励"),
    closeBtnImage = "c_15.png",
    middleBtnTitle = TR("确定"),
    })
    self:addChild(messageBox)
    messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

    -- 刷新页面Title上的属性
    self.mBkgLayer:refreshPlayerAttrs()

    -- 更新单笔充值信息列表中该条目的信息
    local tempDrawNums = self.mChargeSingleInfo and self.mChargeSingleInfo[activityId] and self.mChargeSingleInfo[activityId].ChargeSingleDrawNums
    for index, item in pairs(tempDrawNums or {}) do
        if item.Id == rewardId then
            item.Status = 2  -- 标记为已经领取
            break
        end
    end
    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 获取玩家累积充值天数信息\
function RechargeScene:requestChargeDaysInfo(activityId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "GetChargeDaysInfo", {activityId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value then
        return
    end

    if not self.mChargeDaysInfo then
        self.mChargeDaysInfo = {}
    end

    self.mChargeDaysInfo[activityId] = response.Value
    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 领取累积充值天数奖励
function RechargeScene:requestDrawChargeDaysReward(activityId, rewardId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "DrawChargeDaysReward", {activityId, rewardId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
        return
    end

    local messageBox = require("Common.MessageBoxLayer").new({
    bgImage = "c_43.png",
    title = TR("奖励"),
    closeBtnImage = "c_15.png",
    middleBtnTitle = TR("确定"),
    })
    self:addChild(messageBox)
    messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

    -- 刷新页面Title上的属性
    self.mBkgLayer:refreshPlayerAttrs()

    local tempDrawNums = nil
    for i, v in pairs(self.mChargeDaysInfo[activityId] or {}) do
        if v.ActivityId == activityId then
            tempDrawNums = v
            break
        end
    end
    for index,item in pairs(tempDrawNums and tempDrawNums.ChargeDaysDrawNums or {}) do
        if item.Id == rewardId then
            item.Status = 2  -- 标记为已经领取
            break
        end
    end

    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 获取月卡信息
function RechargeScene:requestMonthCardInfo()
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "GetInfo", {}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value then
        return
    end

    self.mMonthCardInfo = {}
    for _, item in pairs(response.Value) do
        self.mMonthCardInfo[item.CardId] = item
    end

    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 领取月卡每日奖励
function RechargeScene:requestDrawDailyReward(monthCardId)
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "DrawDailyReward", {monthCardId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
        return
    end

    local messageBox = require("Common.MessageBoxLayer").new({
    bgImage = "c_43.png",
    title = TR("奖励"),
    closeBtnImage = "c_15.png",
    middleBtnTitle = TR("确定"),
    })
    self:addChild(messageBox)
    messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

    -- 刷新页面Title上的属性
    self.mBkgLayer:refreshPlayerAttrs()

    self.mMonthCardInfo = {}
    for _, item in pairs(response.Value.CardInfo or {}) do
        self.mMonthCardInfo[item.CardId] = item
    end
    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 领取月卡激活奖励
function RechargeScene:requestDrawBuyReward(monthCardId)
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "DrawBuyReward", {monthCardId}, function(response)
    LoadingWait:ends()
    if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
        return
    end

    local messageBox = require("Common.MessageBoxLayer").new({
    bgImage = "c_43.png",
    title = TR("奖励"),
    closeBtnImage = "c_15.png",
    middleBtnTitle = TR("确定"),
    })
    self:addChild(messageBox)
    messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

    -- 刷新页面Title上的属性
    self.mBkgLayer:refreshPlayerAttrs()

    self.mMonthCardInfo = {}
    for _, item in pairs(response.Value.CardInfo or {}) do
        self.mMonthCardInfo[item.CardId] = item
    end
    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

--- 模拟充值月卡
function RechargeScene:requestMonthCardActivity(monthCardId)
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "Activity", {monthCardId}, function(response)
    LoadingWait:ends()

    if response.Status ~= 0 or not response.Value then
        return
    end

    self.mMonthCardInfo = {}
    for _, item in pairs(response.Value) do
        self.mMonthCardInfo[item.CardId] = item
    end

    -- 刷新页面左边部分
    self.mLeftTabLayer:reloadPage()
end)
end

function RechargeScene:requestTestRecharge(chargePoint)
    LoadingWait:begin()
    HttpRequest("PlayerCharge", "ConfirmOrder", {chargePoint}, function(response)
    LoadingWait:ends()
    if response.Status == 0 then
        ui.showFlashView({text = TR("充值成功")})
    end
end)
end

--- =============================== 新手引导相关逻辑 ============================

--- 执行该页面当前的引导步骤
function RechargeScene:executeGuide()
    local function createGuideLayer(eventId)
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
end

local otherGuideId = GuideMng:getOtherGuideId()  -- 需要进行的非主引导
if otherGuideId then
    local eventId = GuideMng:getGuideEventID(otherGuideId)
    if eventId == 198 -- 进入充值页面 无箭头提示
        or eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
        createGuideLayer(eventId)
        return
    end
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
function RechargeScene:getGuideCrystalRect(eventId)
    if eventId == 198 then -- 进入充值页面 无箭头提示
        return cc.rect(0, 0, 0, 0)
    elseif eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
    return getControlWorldSpaceRect(self.mBkgLayer.mCloseButton)
end

return cc.rect(0, 0, 0, 0)
end

--- 获取引导的点击区域
--[[
-- 参数：
eventId：事件ID
]]
function RechargeScene:getClickRect(eventId)
    if eventId == 198 then -- 进入充值页面 无箭头提示
        return cc.rect(0, 0, 0, 0)
    elseif eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
    return getControlWorldSpaceRect(self.mBkgLayer.mCloseButton)
end

return cc.rect(0, 0, 0, 0)
end

--- 执行下一步引导
--[[
-- 参数：
eventId：事件ID
]]
function RechargeScene:nextStep(eventId, guideId)
    if eventId == 198 -- 进入充值页面 无箭头提示
        or eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
        local otherGuideId = guideId or GuideMng:getOtherGuideId()  -- 需要进行的非主引导
        GuideMng:addGuideOrdinal(otherGuideId)
    end

    self:executeGuide()
end

return RechargeScene
