--[[
文件名：LimitthebountyLayer.lua
描述： 限时赏金界面
创建人：yejiyun
创建时间：2016.5.12
-- ]]

--每一行的物品数
local numX = 4
local LimitthebountyLayer = class("LimitthebountyLayer", function(params)
local layer
layer = require("Common.ModalColorLayer").new({
bgImage = "xshd_79.png",
closeBtnImage = "c_15.png",
closeBtnPos = cc.p(915, 440),
returnAction = function()
if params and params.returnCallback then
    params.returnCallback(layer)
else
layer:removeFromParent()
end
end
})
local function onNodeEvent(event)
if "enter" == event then
    if layer.onEnter then
        layer:onEnter()
    end
elseif ("enterTransitionFinish" == event) and (layer.onEnterTransitionFinish) then
layer:onEnterTransitionFinish()
elseif "exit" == event then
if layer.onExit then
    layer:onExit()
end
end
end
layer:registerScriptHandler(onNodeEvent)
return layer
end)

function LimitthebountyLayer:ctor(params)
    --界面数据
    self.mEndTime = 0  	--结束时间
    self.mGoodsData = {} 	-- 奖励物品
    self.mItemIndex = 1      --奖励索引
    self.mReceiveLv = 0 --领取等级
    self.mReturnCallFunc = params and params.returnCallback --回调函数
    --创建界面
    self:createUI()
end

function LimitthebountyLayer:onExit()

end

function LimitthebountyLayer:onEnterTransitionFinish()
    if not self.mOnEnterTransitionFinished then
        self.mOnEnterTransitionFinished = true
        --请求消息
        self:requestInfo()
    end
end

function LimitthebountyLayer:createUI()
    --重置背景图位置
    self.mBgSprite:setPosition(Adapter.AutoPos(530, 370))

    --消息来以后创建的控件的容器
    self.mWidgetContainer = ccui.Widget:create()
    self.mWidgetContainer:setAnchorPoint(cc.p(0, 0))
    self.mWidgetContainer:setPosition(cc.p(0, 0))
    self.mBgSprite:addChild(self.mWidgetContainer)

end

--创建物品列表
function LimitthebountyLayer:createGoodsListView(viewSize)
    local goodsListView = ccui.ListView:create()
    goodsListView:setDirection(ccui.ScrollViewDir.vertical)
    goodsListView:setBounceEnabled(true)
    goodsListView:setTouchEnabled(true)
    goodsListView:setContentSize(viewSize)
    goodsListView:setAnchorPoint(cc.p(0.5, 0.5))
    goodsListView:setPosition(cc.p(560, 215))
    return goodsListView
end

--每一行物品容器
function LimitthebountyLayer:createLayout(layoutSize)
    local layout = ccui.Layout:create()
    layout:setContentSize(layoutSize)
    layout:setAnchorPoint(cc.p(0, 1))
    return layout
end

--创建所有物品
function LimitthebountyLayer:createGoods(viewSize)
    local cardSize = cc.size(92, 92)
    --物品横间隔
    local  spaceX = (viewSize.width - numX * cardSize.width) / (numX + 1)
    for i = 1, math.ceil(#self.mGoodsData / 4) do
        local layout = self:createLayout(cc.size(viewSize.width, viewSize.height / 2 + 5 ))
        for j = 1, numX do
            if self.mGoodsData[(i - 1) * numX + j] then
                local cardNode = self:creatGoodsItem(self.mGoodsData[(i - 1) * numX + j], {CardShowAttr.eBorder, CardShowAttr.eNum, CardShowAttr.eName})
                local posX = spaceX * j + cardSize.width * (j - 1)
                local posY = (viewSize.height / 2 + 5 - cardSize.height + 20) / 2
                cardNode:setPosition(cc.p(posX, posY))
                layout:addChild(cardNode)
            end
        end
        self.mGoodsListView:pushBackCustomItem(layout)
    end
end

--创建一个物品
function LimitthebountyLayer:creatGoodsItem(data, showAttr)
    local cardNode = createCardNode({
    resourceTypeSub = data.resourcetypeSub,
    modelId = data.modelId,
    num = data.count,
    isTouch = true,
    cardShowAttrs = showAttr
    })
    cardNode:setAnchorPoint(cc.p(0, 0))
    return cardNode
end

--加载界面数据
function LimitthebountyLayer:loadData(triggerLv)
    self:getItemIndex(triggerLv)
    self.mGoodsData = {}
    self.mReceiveLv = LimitthebountyModel.items and LimitthebountyModel.items[self.mItemIndex] and LimitthebountyModel.items[self.mItemIndex].receiveLV or 0 --领取等级
    if LimitthebountyModel.items and LimitthebountyModel.items[self.mItemIndex] and LimitthebountyModel.items[self.mItemIndex].reward then
        local reward = {}
        reward = AnalysisStrResList(LimitthebountyModel.items[self.mItemIndex].reward)
        for j = 1 , #reward do
            table.insert(self.mGoodsData,reward[j])
        end
    end
end

--计算获得当前是第几个活动
function LimitthebountyLayer:getItemIndex(triggerLv)
    for i = 1 ,LimitthebountyModel.items_count do
        if LimitthebountyModel.items and LimitthebountyModel.items[i] and LimitthebountyModel.items[i].triggerLV and triggerLv >= LimitthebountyModel.items[i].triggerLV then
            self.mItemIndex = i
        end
    end
end

--刷新界面
function LimitthebountyLayer:refreshView()
    --清空组件
    self.mWidgetContainer:removeAllChildren()

    --等级条件
    self.mLvConditionLable = ui.newLabel{
    text = string.format("%d", self.mReceiveLv),
    size = 26,
    needOutLine = true,
    align = ui.TEXT_ALIGN_CENTER,
    color = ColorList.ccGold,
    font = _FONT_PANGWA,
    }
    self.mLvConditionLable:setPosition(cc.p(642, 412))
    self.mWidgetContainer:addChild(self.mLvConditionLable)

    --剩余时间
    self.mLeftTimeLable = ui.newLabel{
    text = "{FBFE00}",
    size = 22,
    needOutLine = true,
    align = ui.TEXT_ALIGN_CENTER,
    color = ColorList.ccGold,
    font = _FONT_DEFAULT,
    }
    self.mLeftTimeLable:setPosition(cc.p(570, 380))
    local strLeftTime = string.format("%s%s%s", TR("剩余时间:"), ColorList.green, formatTime(self.mEndTime - NetworkResData:getCurrentTime()))
    self.mLeftTimeLable:setString(strLeftTime)
    self.mWidgetContainer:addChild(self.mLeftTimeLable)

    --物品列表
    self.mGoodsListView = self:createGoodsListView(cc.size(450, 280))
    self.mWidgetContainer:addChild(self.mGoodsListView)
    self:createGoods(self.mGoodsListView:getContentSize())

    --领取按钮
    self.mReceiveRewardBtn = ui.newButton({
    normalImage = "c_7.png",
    text = NetworkResData:getPlayerInfo().Lv >= self.mReceiveLv and TR("领取") or TR("去冒险"),
    fontSize = 25,
    textColor = ColorList.ccBtnText,
    outlineColor = ColorList.ccOutline,
    outlineSize = 2,
    position = cc.p(570, 40),
    clickAction = function()
    if NetworkResData:getPlayerInfo().Lv >= self.mReceiveLv  then
        self:requestReceiveReward()
    else
    game.replaceScene(require("Adventure.AdventureScene").new(BattleType.eNormal))
end
end,
})
self.mWidgetContainer:addChild(self.mReceiveRewardBtn)
end

--获取操作
function LimitthebountyLayer:onBtnReceiveReward()

end

--请求消息
function LimitthebountyLayer:requestInfo()
    LoadingWait:begin(self)
    HttpRequest("Limitthebounty", "GetInfo", {}, function(result)
    LoadingWait:ends()
    self:responseInfo(result)
end)
end

--请求消息回复
function LimitthebountyLayer:responseInfo(result)
    if result and result.Status == 0 then
        self.mEndTime = tonumber(result.Value.EndDate)
        if self.mEndTime - NetworkResData:getCurrentTime() > 0 then
            self:loadData(result.Value.TriggerLv)
            self:refreshView()
            if self.mLeftTimeLable then
                schedule(self.mLeftTimeLable, function()
                if self.mLeftTimeLable then
                    if self.mEndTime - NetworkResData:getCurrentTime() <= 0 then
                        if self.mReturnCallFunc then
                            self.mReturnCallFunc(self)
                        else
                        self:removeFromParent()
                    end
                else
                local strLeftTime = string.format("%s%s%s", TR("剩余时间:"), ColorList.green, formatTime(math.round(self.mEndTime - NetworkResData:getCurrentTime())))
                self.mLeftTimeLable:setString(strLeftTime)
            end
        end
    end, 1)
end
else
if self.mReturnCallFunc then
    self.mReturnCallFunc(self)
else
self:removeFromParent()
end
end

end
end

--请求获得奖励
function LimitthebountyLayer:requestReceiveReward()
    LoadingWait:begin(self)
    HttpRequest("Limitthebounty", "ReceivedReward", {}, function(result)
    LoadingWait:ends()
    self:responseReceiveReward(result)
end)
end

--请求获得奖励回复
function LimitthebountyLayer:responseReceiveReward(result)
    if result and result.Status == 0 then
        result.Value.BaseGetGameResourceList = result.Value.BaseGetGameResourceList or {{}}
        if table.nums(result.Value.BaseGetGameResourceList[1] or {}) > 0 then
            ShowRewardGoods(result.Value.BaseGetGameResourceList)
        end
        if NetworkResData:getLimitedBountyTriggerLv() > 0 then
            self:requestInfo()
        else
        if self.mReturnCallFunc then
            self.mReturnCallFunc(self)
        else
        self:removeFromParent()
    end
end
end
end

return LimitthebountyLayer
