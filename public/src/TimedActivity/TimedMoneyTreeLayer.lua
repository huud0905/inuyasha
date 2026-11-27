--[[
-- 文件名：TimedMoneyTreeLayer.lua
-- 描述：摇钱树
-- 创建人：yuechunlin
-- 创建时间：2016.11.29
--]]

local randomPoint = {
cc.p(85,300),
cc.p(170,400),
cc.p(480,310),
cc.p(320,370),
--cc.p(300,460),
cc.p(230,250),
--cc.p(430,440),
}

local Ctrl = require("Common.Ctrl")

local TimedMoneyTreeLayer = class("TimedMoneyTreeLayer",function ( ... )
return Ctrl.newNode()
end)

function TimedMoneyTreeLayer:ctor( params )
    self.params = params

    self.mSize = params.size

    self:createUI()

    self:requestBaseInfo()
end

function TimedMoneyTreeLayer:createUI( )
    local descBgSprite = ui.newSprite("c_233.png")
    descBgSprite:setPosition(cc.p(300,self.mSize.height - 25))
    descBgSprite:setScaleY(0.3)
    self:addChild(descBgSprite,5)

    local descLabel = ui.newLabel({
    text        = TR("招财进宝:每次可随机获得金币,钻石,道具.."),
    font        = _FONT_PANGWA,
    size        = 24,
    color       = cc.c3b(182,232,61),
    needOutLine = true,
    })
    descLabel:setPosition(cc.p(400,self.mSize.height - 25))
    self:addChild(descLabel,5)

    -- 规则按钮
    local ruleBtn = ui.newButton{
    normalImage = "zh_4.png",
    position    = cc.p(60, self.mSize.height - 90),
    clickAction = function()
    require("Data.Rule")
    ui.showRole(RuleDescription.eTimedMoneyTree.desInfor)
end,
}
self:addChild(ruleBtn,10)

-- 活动时间小圆点
local timeSpot = ui.newSprite("jchd_4.png")
timeSpot:align(display.LEFT_CENTER, self.mSize.width - 325, self.mSize.height - 70)
self:addChild(timeSpot)

local timeLabel = ui.newLabel({
text        = TR("活动倒计时："),
needOutLine = true,
font        = _FONT_PANGWA,
size        = 22,
color       = ColorList.ccGold,
dimensions  = cc.size(100,0)
})
timeLabel:align(display.LEFT_CENTER, self.mSize.width - 300, self.mSize.height - 75)
self:addChild(timeLabel,10)

-- 黑色底图
local timeSprite = ui.newScale9Sprite("jchd_5.png")
timeSprite:setContentSize(cc.size(190, 36))
timeSprite:align(display.LEFT_CENTER, self.mSize.width - 180, self.mSize.height - 70)
self:addChild(timeSprite)

-- 倒计时
self.mCountDownLab = ui.newLabel({
text        = "",
font        = _FONT_PANGWA,
color       = ColorList.ccBlue,
size        = 25,
needOutLine = true,
})
self.mCountDownLab:align(display.LEFT_BOTTOM, 14, 3)
timeSprite:addChild(self.mCountDownLab)

schedule(self.mCountDownLab,function ( ... )
if self.params and self.params.endDate then
    local timeVal = self.params.endDate - NetworkResData:getCurrentTime()
    if timeVal < 0 then
        self.mCountDownLab:stopAllActions()
        ui.showFlashView({text = TR("活动已结束")})
    else
    self.mCountDownLab:setString(formatTime(timeVal))
end
end
end,1)

-- 消耗钻石
self.mOneCostNode = Ctrl.newCountNode({
type    = ResourcetypeSub.eDiamond,
value   = 0,
size    = 26,
outline = true,
font    = _FONT_PANGWA,
})
self.mOneCostNode:setPosition(cc.p(self.mSize.width * 0.38, 95))
self:addChild(self.mOneCostNode,5)

self.mTenCostNode = Ctrl.newCountNode({
type    = ResourcetypeSub.eDiamond,
value   = 0,
size    = 26,
outline = true,
font    = _FONT_PANGWA,
})
self.mTenCostNode:setPosition(cc.p(self.mSize.width * 0.63, 95))
self:addChild(self.mTenCostNode,5)

-- 操作按钮
self:createOpreateBtn()

self.mTreeSprite = ui.newSprite("xshd_110.png")
self.mTreeSprite:setPosition(cc.p(self.mSize.width * 0.4,self.mSize.height / 2))
self:addChild(self.mTreeSprite)
end

function TimedMoneyTreeLayer:createOpreateBtn( ... )
    local function checkDiamond( diamond )
    if NetworkResData:getPlayerInfo().Diamond < diamond then
        ShowBuyDiamondHint()
        return false
    end
    return true
end

local bntInfo = {
{
normalImage = "c_77.png",
text        = TR("立即充值"),
fontSize    = 26,
position    = cc.p(self.mSize.width * 0.15,50),
clickAction = function ( ... )
self.params.rechargeHandler()
end,
},
{
normalImage = "c_7.png",
text        = TR("招财进宝"),
fontSize    = 26,
position    = cc.p(self.mSize.width * 0.4,50),
clickAction = function ( ... )
if checkDiamond(self.mBaseInfo.CostNum) then
    self:requestSnakeReward(1)
end
end,
},
{
normalImage = "c_7.png",
text        = TR("招十次"),
fontSize    = 26,
position    = cc.p(self.mSize.width * 0.65,50),
clickAction = function ( ... )
if checkDiamond(self.mBaseInfo.CostNumTen) then
    self:requestSnakeReward(10)
end
end,
},
}

for i,v in ipairs(bntInfo) do
    local tempBtn = ui.newButton(v)
    self:addChild(tempBtn,5)
end
end

function TimedMoneyTreeLayer:createTreeRewards( )
    local rewardsCount = table.maxn(self.mBaseInfo.ShowRewards)
    rewardsCount = math.min(5,rewardsCount)

    local pointList = {}
    while(#pointList < rewardsCount) do
    local randomIdx = math.random(1,#randomPoint)

    local isExist = false
    for i,v in ipairs(pointList) do
        if v == randomIdx then
            isExist = true
        end
    end

    if not isExist then
        table.insert(pointList,randomIdx)
    end
end

for i,v in ipairs(self.mBaseInfo.ShowRewards) do
    local reward = v.Reward[1]
    local cardSprite = createCardNode({
    resourceTypeSub = reward.ResourceTypeSub,
    modelId         = reward.ModelId,
    num             = reward.Count,
    cardShowAttrs   = {CardShowAttr.eBorder,CardShowAttr.eNum},--CardShowAttr.eName,
    isTouch         = true,
    })
    cardSprite:setScale(0)
    cardSprite:setPosition(randomPoint[pointList[i]])
    self.mTreeSprite:addChild(cardSprite)
    cardSprite:runAction(cc.ScaleTo:create(0.25,0.8))
end
end

function TimedMoneyTreeLayer:createTimesReward(  )

    local rewardPoint = {
    cc.p(self.mSize.width - 130,self.mSize.height * 0.2),
    cc.p(self.mSize.width - 130,self.mSize.height * 0.38),
    cc.p(self.mSize.width - 130,self.mSize.height * 0.56),
    cc.p(self.mSize.width - 130,self.mSize.height * 0.75),
    cc.p(100,200)
    }
    dump(rewardPoint)
    -- "c_59.png"
    self.mProgress = require("Common.ProgressBar").new({
    bgImage     = "xyzy_16.png",
    barImage    = "xyzy_17.png",
    currValue   = 0,
    maxValue    = 4,
    })
    self.mProgress:setPosition(cc.p(self.mSize.width - 30,self.mSize.height * 0.42))
    self.mProgress:setScale(0.75)
    self.mProgress:setRotation(-90)
    self:addChild(self.mProgress)

    self.mProgressLab = ui.newLabel({
    text        = string.format(TR("%d次"),self.mBaseInfo.Num),
    font        = _FONT_PANGWA,
    needOutLine = true,
    size        = 20,
    })
    self.mProgressLab:setPosition(cc.p(self.mSize.width - 40,self.mSize.height * 0.44))
    self:addChild(self.mProgressLab)

    local function setHadReceviced( pSender,delay)
    if not pSender.mHadReceviced then
        local hadReceviced = ui.newSprite("c_231.png")
        hadReceviced:setPosition(cc.p(pSender:getContentSize().width * 0.9,pSender:getContentSize().height * 0.8))
        hadReceviced:setScale(2)
        hadReceviced:setVisible(false)
        pSender:addChild(hadReceviced)

        hadReceviced:runAction(cc.Sequence:create(
        cc.DelayTime:create(delay),
        cc.CallFunc:create(function ( ... )
        hadReceviced:setVisible(true)
    end),cc.ScaleTo:create(0.15,1)))

    pSender.mHadReceviced = hadReceviced
end
end

self.mRewardsLabel = {}
local maxIdx = table.maxn(self.mBaseInfo.Rewards)
for i,v in ipairs(self.mBaseInfo.Rewards) do
    local reward = v.Reward[1]
    local cardSprite = createCardNode({
    resourceTypeSub = reward.ResourceTypeSub,
    modelId         = reward.ModelId,
    num             = reward.Count,
    cardShowAttrs   = {CardShowAttr.eBorder,CardShowAttr.eNum},
    isTouch         = true,
    callFunc        = function ( pSender, eventType )
    local status,tips = self:isReceviceTimesReward(v.Num)
    if status == 1 then
        self:requestDrawReward(v.Num,function ( ... )
        setHadReceviced(pSender,0)

        if not tolua.isnull(pSender.flash) then
            pSender.flash:removeFromParent()
        end
    end)
else
showResourceInfo({
resourceTypeSub = reward.ResourceTypeSub,
modelId         = reward.ModelId,
})
--ui.showFlashView({text = tips})
end
end,
})
cardSprite:setScale(maxIdx == i and 0.9 or 0.8)
cardSprite:setOpacity(0)
if rewardPoint[i] then
    cardSprite:setPosition(rewardPoint[i])
end
self:addChild(cardSprite)

local status,tips = self:isReceviceTimesReward(v.Num)
local color = (status >= 1 and ColorList.green or ColorList.red)
local descLabel = ui.newLabel({
text        = string.format(TR("达到%s%d%s次"),color,v.Num,ColorList.white),
size        = 22,
needOutLine = true,
font        = _FONT_PANGWA,
})
descLabel:setPosition(cc.p(cardSprite:getContentSize().width * 0.5,-15))
cardSprite:addChild(descLabel)

cardSprite.label = descLabel

--  次数更新时要刷新下数字的颜色
self.mRewardsLabel[v.Num] = cardSprite

if status == 2 then
    setHadReceviced(cardSprite,i * 0.15 + 0.15)
elseif status == 1 then
--local effectNode = ui.newEffect({
--  parent     = cardSprite,
--  effectName = "effect_ui_liubianshanguang",
--  loop       = true,
--})
--effectNode:setScale(0.8)
--effectNode:setPosition(cc.p(cardSprite:getContentSize().width / 2,cardSprite:getContentSize().height / 2))
--cardSprite.flash = effectNode
end

cardSprite:runAction(cc.Sequence:create(
cc.DelayTime:create(i * 0.15),
cc.FadeIn:create(0.15)))
end
end

function TimedMoneyTreeLayer:calcTimeProgress( ... )
    local progress = 0
    local tempVal = 0

    for i,v in ipairs(self.mBaseInfo.Rewards) do
        if self.mBaseInfo.Num < v.Num then
            progress = progress + (self.mBaseInfo.Num - tempVal) / (v.Num - tempVal)
            break
        else
        tempVal = v.Num
        progress = progress + 1
    end
end
return progress
end

function TimedMoneyTreeLayer:refreshView( ... )
    self.mOneCostNode:setValue(self.mBaseInfo.CostNum)
    self.mTenCostNode:setValue(self.mBaseInfo.CostNumTen)

    self.mProgress:setCurrValue(self:calcTimeProgress())
    self.mProgressLab:setString(string.format(TR("%d次"),self.mBaseInfo.Num))

    for i,v in ipairs(self.mBaseInfo.Rewards) do
        local status,tips = self:isReceviceTimesReward(v.Num)
        local color = (status >= 1 and ColorList.green or ColorList.red)

        local cardSprite = self.mRewardsLabel[v.Num]
        cardSprite.label:setString(string.format(TR("达到%s%d%s次"),color,v.Num,ColorList.white))

        if status == 1 and tolua.isnull(cardSprite.flash) then
            local effectNode = ui.newEffect({
            parent     = cardSprite,
            effectName = "effect_ui_liubianshanguang",
            loop       = true,
            speed      = 0.5,
            })
            effectNode:setScale(0.8)
            effectNode:setPosition(cc.p(cardSprite:getContentSize().width / 2,cardSprite:getContentSize().height / 2))

            cardSprite.flash = effectNode
        end
    end
end

function TimedMoneyTreeLayer:isReceviceTimesReward( times )
    if self.mBaseInfo.DrawnNums[times] then
        return 2,TR("你已经领取了奖励~")
    else
    if self.mBaseInfo.Num >= times then
        return 1,TR("你现在可以领取奖励~")
    else
    return 0,TR("你现在还不能领取奖励哦")
end
end
end

function TimedMoneyTreeLayer:updateInfo( data,isInit )
    if data.DrawnNums then
        local draws = string.split(data.DrawnNums,",")
        local _,v = next(draws)
        if v == "" then draws = {} end

            local ret = {}
            for i,v in ipairs(draws) do
                ret[tonumber(v)] = 1
            end
            data.DrawnNums = ret
        end

        self.mBaseInfo = self.mBaseInfo or {}
        for k,v in pairs(data) do
            if self.mBaseInfo[k] or isInit then
                self.mBaseInfo[k] = v
            end
        end

        if data.BaseGetGameResourceList then
            ShowRewardGoods(data.BaseGetGameResourceList)
        end

        if isInit then
            self:createTreeRewards()
            self:createTimesReward()
        end

        self:refreshView()
        self.params.updateHandler()
    end

    function TimedMoneyTreeLayer:requestBaseInfo( ... )
        HttpRequest("TimedMoneyTree","GetInfo",{self.params.enumId},function(retVal)
        LoadingWait:ends()
        if retVal.Status == 0 then
            self:updateInfo(retVal.Value,true)
        end
    end)
end

function TimedMoneyTreeLayer:requestSnakeReward( snakeTimes )
    HttpRequest("TimedMoneyTree","ShakeTree",{self.params.enumId,snakeTimes},function(retVal)
    LoadingWait:ends()
    if retVal.Status == 0 then
        self:updateInfo(retVal.Value)
    end
end)
end

function TimedMoneyTreeLayer:requestDrawReward( times,callfunc )
    HttpRequest("TimedMoneyTree","DrawReward",{self.params.enumId,times},function(retVal)
    LoadingWait:ends()
    if retVal.Status == 0 then
        self:updateInfo(retVal.Value)

        if callfunc then
            callfunc()
        end
    end
end)
end

return TimedMoneyTreeLayer
