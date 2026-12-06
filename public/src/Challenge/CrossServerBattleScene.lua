--[[
文件名: CrossServerBattleScene.lua
描述：跨服战页面
创建人：yuechunlin
创建时间：2016.03.21
-- ]]
require("Data.Rule")
local Ctrl = require("Common.Ctrl")

-- 更新时间间隔
local timeInterval = 300

-- 需要保存下本次拉取的数据
local selfData = {}

--等级差
local LVCHA

-- 晋级赛比赛场次
selfData.mTotalUpGrade = 0

local DanType = {
eBronze     = 1,    -- Bán Yêu
eSliver     = 2,    -- Ngoan Yêu
eGold       = 3,    -- Cường Yêu
ePt         = 4,    -- Yêu Tướng
eDiamond    = 5,    -- Yêu Vương
eMaster     = 6,    -- Đại Yêu
eKing       = 7,    -- Tu Ảnh
eMostKing   = 8,    -- Amaterasu
}

local function normalizeDan(rawDan)
    local d = tonumber(rawDan) or 1
    if d == 100 then d = 8
    elseif d > 20 then d = d - 20 end
    if d < 1 then d = 1 end
    if d > 8 then d = 8 end
    if not PvpinterLvRelation.items[d] then d = 1 end
    return d
end

local DanImgType = {
eBox = 1,           -- 段位框
eMark = 2,          -- 段位标记图
eTitle = 3,         -- 段位标题
}

local CrossServerBattleScene = class("CrossServerBattleScene", function(canLookCSBSecond)
return ui.newScene("CrossServerBattleScene")
end)

-- 根据段位和图片类型获取文件名
function CrossServerBattleScene:getFileNameByDanType( type , dan)
    local d = normalizeDan(dan)
    if type == DanImgType.eBox then
        return PvpinterLvRelation.items[d].rankHeadFrame
    elseif type == DanImgType.eMark then
    return string.format("kfpw_%d.png", d)
elseif type == DanImgType.eTitle then
--return string.format("kfpw_%d.png",dan == 100 and 31 or dan + 3)
end
return ""
end

-- 积分转换为胜点
function CrossServerBattleScene:rateConvertToVictor( rate,lv )
    -- body
    local d = normalizeDan(lv)
    local needRating = PvpinterLvRelation.items[d].needRating
    local k = PvpinterConfig.items[1].exchangeRate

    return math.max(0, math.floor(0.5 + ((tonumber(rate) or 0) - needRating) / k))
end

function CrossServerBattleScene:ctor(canLookCSBSecond)
    -- 在一定的时间间隔内 再次拉取数据
    if selfData.lastUpdateTime and selfData.lastUpdateTime - NetworkResData:getCurrentTime() >= timeInterval then
        selfData.mBattleRecordList = nil
    end

    -- 是否可以查看上一期跨服2期战报
    self.mIsCanLookCSBSecond = canLookCSBSecond

    -- 晋级成功
    if selfData.mIsSucess == 2 or selfData.mIsDownDan then
        local layer = require("Challenge.CrossServerBlanceLayer").new({
        baseGetGameResourceList = selfData.mCurPvpBattleInfo.BaseGetGameResourceList,
        level = selfData.mCrossServerInfo.PVPinterInfo.Lv,
        isUp = selfData.mIsDownDan,
        })
        self:addChild(layer,100)
    elseif selfData.mIsSucess == 1 then
    ui.showFlashView({parent = self,text = TR("晋级失败")})
end

selfData.mCurPvpBattleInfo = nil
selfData.mIsSucess = nil
selfData.mIsDownDan = false
selfData.mCrossServerInfo = nil

self:createUI()
if not selfData.mCrossServerInfo then
    self:requestCrossSeverInfo()
else
self:createMySelfInfoUI()
end
end

function CrossServerBattleScene:createUI( ... )
    -- body
    self.mBattleRecordUI = nil
    self.mBattleListUI = nil
    self.mKingListUI = nil

    -- 创建控件背景图,设背景图为当前所有控件父节点
    local noodRoot = require("Common.CommonBgLayer").new({
    bgSprite = "jd_8.jpg",
    closeFile = "c_22.png",
    bgSize = cc.size(1136,640),
    returnAction = function()
    game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
end
})
self:addChild(noodRoot)
self.mBgLayer = noodRoot
local contentRoot = cc.Node:create()
local designWidth = 1136 * Adapter.MinScale
local centerOffsetX = math.max(0, ((Adapter and Adapter.SafeCx) or display.cx) - designWidth * 0.5)
contentRoot:setPosition(cc.p(centerOffsetX, 0))
noodRoot:addChild(contentRoot, 1)
self.mNodeRoot = contentRoot

self:createBattleRecordUI()
end

-- 创建个人基本信息的UI
function CrossServerBattleScene:createMySelfInfoUI( ... )
    -- body
    local PVPinterInfo = selfData.mCrossServerInfo.PVPinterInfo
    local PVPinterSeasonInfo = selfData.mCrossServerInfo.PVPinterSeasonInfo

    -- 段位
    local dan = normalizeDan(PVPinterInfo and PVPinterInfo.Lv or DanType.eBronze)

    if dan <= DanType.eBronze then
        LVCHA = PvpinterLvRelation.items[dan].needRating
    elseif dan < DanType.eMaster and PvpinterLvRelation.items[dan - 1] then
    LVCHA = PvpinterLvRelation.items[dan].needRating - PvpinterLvRelation.items[dan - 1].needRating
else
LVCHA = PvpinterLvRelation.items[dan].needRating
end

-- 段位标题背景图
local tempSprite = ui.newSprite("kfpw_22.png")
tempSprite:setPosition(cc.p(245 * Adapter.MinScale, display.height - 70 * Adapter.MinScale))
tempSprite:setScale(Adapter.MinScale)
self.mNodeRoot:addChild(tempSprite)

-- 段位
local tempLab = ui.newLabel({
text = PvpinterLvRelation.items[dan].name or "",
size = 36, --* Adapter.MinScale,
color = ColorList.ccGold,
needOutLine = true,
outlineColor = ColorList.ccOutline,
outlineSize = 2,
font = _FONT_PANGWA,
})
tempLab:setAnchorPoint(cc.p(0.5,0.5))
tempLab:setPosition(cc.p(tempSprite:getContentSize().width / 2,40))
tempSprite:addChild(tempLab)

-- 段位标示图
tempSprite = ui.newSprite(self:getFileNameByDanType(DanImgType.eMark,dan))
tempSprite:setPosition(cc.p(245 * Adapter.MinScale,display.height - 295 * Adapter.MinScale))
tempSprite:setScale(0.8 * Adapter.MinScale)
self.mNodeRoot:addChild(tempSprite)

-- 赛季结束倒计时为最后三天才显示
if PVPinterSeasonInfo then--and PVPinterSeasonInfo.EndDate - NetworkResData:getCurrentTime() <= 24 * 3600 then
    local SeasonInfoLab = ui.newLabel({
    text = string.format(TR("赛季结束:%s"),formatTime(PVPinterSeasonInfo.EndDate - NetworkResData:getCurrentTime())),
    size = 28 * Adapter.MinScale,
    color = ColorList.ccRed,
    })
    SeasonInfoLab:align(display.CENTER,475 * Adapter.MinScale,display.height - 30 * Adapter.MinScale)
    self.mNodeRoot:addChild(SeasonInfoLab)

    schedule(SeasonInfoLab,function ( ... )
    -- 刷新倒计时
    SeasonInfoLab:setString(string.format(TR("赛季结束:%s"),formatTime(PVPinterSeasonInfo.EndDate - NetworkResData:getCurrentTime())))
    SeasonInfoLab:setAnchorPoint(cc.p(0.5,0.5))
end,1.0)
end

-- 未开启排位赛
if not selfData.mCrossServerInfo.IsOpen then
    tempSprite = ui.newSprite("kfpw_20.png")
    tempSprite:setPosition(245 * Adapter.MinScale,display.height - 440 * Adapter.MinScale)
    tempSprite:setScale(Adapter.MinScale)
    self.mNodeRoot:addChild(tempSprite,5)

    tempLab = ui.newLabel({
    text = tostring(selfData.mCrossServerInfo.OpenDay or 0),
    size = 50 * Adapter.MinScale,
    font = _FONT_PANGWA,
    color = ColorList.ccGold,
    needOutLine = true,
    })
    tempLab:setPosition(cc.p(245 * Adapter.MinScale,display.height - 540 * Adapter.MinScale))
    self.mNodeRoot:addChild(tempLab,5)

    tempSprite = ui.newSprite("kfpw_21.png")
    tempSprite:setPosition(cc.p((245 + tempLab:getContentSize().width + tempSprite:getContentSize().width / 2) * Adapter.MinScale,
    display.height - 540 * Adapter.MinScale))
    tempSprite:setScale(Adapter.MinScale)
    self.mNodeRoot:addChild(tempSprite,5)

    self:createTopButton()
    self:createBattleRecordUI()
    self.mBattleRecordView._reload_data({})
    if not selfData.mBattleRecordList then
        --self:requestBattleRecordList()
    else
    --self.mBattleRecordView._reload_data(selfData.mBattleRecordList)
end
else
tempLab = ui.newLabel({
text = TR("排名:"),
font = _FONT_LiSHU,
size = 30 * Adapter.MinScale,
})
tempLab:setAnchorPoint(cc.p(0.5,0.5))
tempLab:setPosition(cc.p(180 * Adapter.MinScale,200 * Adapter.MinScale))
self.mNodeRoot:addChild(tempLab,5)

if not selfData.mCrossServerInfo.Rank then
    -- 暂无排行 在50名外
    tempLab = ui.newLabel({
    text = TR("暂无排名"),
    size = 30 * Adapter.MinScale,
    font = _FONT_LiSHU,
    })
    tempLab:setPosition(cc.p(230 * Adapter.MinScale,200 * Adapter.MinScale))
    tempLab:setAnchorPoint(cc.p(0,0.5))
    self.mNodeRoot:addChild(tempLab,5)
else
tempLab = ui.newLabel({
text = tostring(selfData.mCrossServerInfo.Rank or 0),
size = 30 * Adapter.MinScale,
font = _FONT_LiSHU
})
tempLab:setPosition(cc.p(230 * Adapter.MinScale,200 * Adapter.MinScale))
tempLab:setAnchorPoint(cc.p(0,0.5))
self.mNodeRoot:addChild(tempLab,5)
end

if PVPinterInfo.Lv >= PvpinterConfig.items[1].maxLv then
    tempLab = ui.newLabel({
    text = TR("积分:"),
    size = 22 * Adapter.MinScale,
    font = _FONT_LiSHU,
    })
    tempLab:align(display.CENTER,180 * Adapter.MinScale,120 * Adapter.MinScale)
    self.mNodeRoot:addChild(tempLab)

    local bgSprite,lab = ui.createLabelWithBg({
    bgFilename = "c_63.png",
    bgSize = cc.size(117,33),
    labelStr = PVPinterInfo.Rate,
    fontSize = 24,
    fontName = _FONT_DEFAULT,
    alignType = ui.TEXT_ALIGN_CENTER,
    color = ColorList.ccGreen,
    })
    bgSprite:setPosition(cc.p(290 * Adapter.MinScale,120 * Adapter.MinScale))
    self.mNodeRoot:addChild(bgSprite)
else
tempLab = ui.newLabel({
text = TR("胜点:"),
size = 22 * Adapter.MinScale,
font = _FONT_LiSHU,
})
tempLab:align(display.CENTER,85 * Adapter.MinScale,120 * Adapter.MinScale)
self.mNodeRoot:addChild(tempLab)

-- 胜点进度条
local victorNumProgress = require("Common.ProgressBar").new({
barImage    = "xyzy_17.png",
bgImage     = "xyzy_16.png",
currValue   = self:rateConvertToVictor(PVPinterInfo.Rate,PVPinterInfo.Lv),
maxValue    = LVCHA,
barType     = ProgressBarType.eHorizontal,
needLabel   = true,
font = _FONT_PANGWA,
size = 26, --* Adapter.MinScale,
color = ColorList.ccWhite,
})
victorNumProgress:setPosition(cc.p(290 * Adapter.MinScale,120 * Adapter.MinScale))
victorNumProgress:setScale(0.6 * Adapter.MinScale)
self.mNodeRoot:addChild(victorNumProgress)
end

local downY = 45 * Adapter.MinScale
-- 每日奖励
tempLab = ui.newLabel({
text = TR("每日奖励:"),
size = 22 * Adapter.MinScale,
font = _FONT_LiSHU,
})
tempLab:align(display.LEFT_CENTER,25 * Adapter.MinScale,downY)
self.mNodeRoot:addChild(tempLab)

local rewardListView = ccui.ListView:create()
rewardListView:setDirection(ccui.ScrollViewDir.horizontal)
rewardListView:setBounceEnabled(true)
rewardListView:setContentSize(cc.size(320,70))
rewardListView:setPosition(cc.p(120 * Adapter.MinScale,20 * Adapter.MinScale))
rewardListView:setScale(Adapter.MinScale)
self.mNodeRoot:addChild(rewardListView)

local rewardStr = PvpinterLvRelation.items[dan].rankRewards or PvpinterLvRelation.items[dan].victoryRewards or ""
for i,v in ipairs(AnalysisStrResList(rewardStr) or {}) do
    local tempCard = require("Common.CardNode").new({
    isBigCard = false,
    nameOutlineColor = ColorList.ccOutline,
    isTouchEnabled = false,
    })

    tempCard:setCardData({
    resourceTypeSub = v.resourcetypeSub,
    modelId = v.modelId,
    num = v.count,
    cardShowAttrs = {CardShowAttr.eName, CardShowAttr.eNum, CardShowAttr.eBorder}
    })
    tempCard:setScale(0.8)
    rewardListView:pushBackCustomItem(tempCard)
end

--[[local rewardStr = PvpinterLvRelation.items[dan].rankRewards or PvpinterLvRelation.items[dan].victoryRewards or ""
for i,v in ipairs(AnalysisStrResList(rewardStr) or {}) do
local dynamicPosX = (i - 1) * 140 * Adapter.MinScale
local iconSprite = ui.newSprite(Ctrl.getItemImage({type = v.resourcetypeSub,modelId = v.modelId,size = "icon"}))
iconSprite:setPosition(cc.p(135 * Adapter.MinScale + dynamicPosX,downY))
self.mNodeRoot:addChild(iconSprite)

local bgSprite,valueLab = ui.createLabelWithBg({
bgFilename = "dz_4.png",
labelStr = tostring(v.count),
fontSize = 20, --* Adapter.MinScale,
alignType = ui.TEXT_ALIGN_CENTER,
offsetY = 2,
})
bgSprite:setScale(Adapter.MinScale)
bgSprite:align(display.LEFT_CENTER,150 * Adapter.MinScale + dynamicPosX,downY)
self.mNodeRoot:addChild(bgSprite)
end]]

-- 匹配模式
if not selfData.mCrossServerInfo.PVPinterUpingInfo then
    --剩余次数
    tempLab = ui.newLabel({
    text = TR("今日剩余次数:"),
    size = 22 * Adapter.MinScale,
    font = _FONT_LiSHU,
    })
    tempLab:setAnchorPoint(cc.p(0,0.5))
    tempLab:setPosition(cc.p(450 * Adapter.MinScale,downY))
    self.mNodeRoot:addChild(tempLab)

    local bgSprite,battleTimesLab = ui.createLabelWithBg({
    bgFilename = "dz_4.png",
    labelStr = string.format("%d/%d",selfData.mCrossServerInfo.PVPinterInfo.FightCount,10),
    fontSize = 20, --* Adapter.MinScale,
    alignType = ui.TEXT_ALIGN_CENTER,
    offsetY = 2,
    })
    bgSprite:setScale(Adapter.MinScale)
    bgSprite:setPosition(cc.p(640 * Adapter.MinScale,downY))
    self.mNodeRoot:addChild(bgSprite,5)

    -- 更新战斗剩余次数
    local function updateBattleTims( num )
    -- body
    battleTimesLab:setString(string.format("%d/%d",num,10))
end
self._update_battle_times = updateBattleTims

-- 添加次数按钮
local addBattleTimsBtn = ui.newButton({
normalImage = "dwdh_20.png",
position = cc.p(695 * Adapter.MinScale, downY),
clickAction = function()
self:createBuyBattleTimes()
end
})
addBattleTimsBtn:setScale(Adapter.MinScale)
self.mNodeRoot:addChild(addBattleTimsBtn,10)

-- 开始匹配按钮
local matchBtn = ui.newButton({
normalImage = "c_7.png",
text = TR("开始匹配"),
position = cc.p(945 * Adapter.MinScale, downY),
clickAction = function()
if NetworkResData:getPlayerInfo().STA < PvpinterConfig.items[1].fightSTA then
    showStaOrVitNotEnough(ResourcetypeSub.eSTA,function( ... )end)
    return
end
self:requestBattleForMatch()
end
})
matchBtn:setScale(Adapter.MinScale)
self.mNodeRoot:addChild(matchBtn,10)

self:createTopButton()
self:createBattleRecordUI()

if not selfData.mBattleRecordList then
    self:requestBattleRecordList()
else
self.mBattleRecordView._reload_data(selfData.mBattleRecordList)
end
else
-- 晋级赛
self:createPromotionBattleView()
end
end
end

function CrossServerBattleScene:createTopButton( ... )
    -- body
    local btnInfoList = {
    -- 排名
    [1] = {
    normalImage = "xzyy_10.png",
    position = cc.p(755 * Adapter.MinScale,display.height - 60 * Adapter.MinScale),
    scaleX = 1.1 * Adapter.MinScale,
    scaleY = 1.1 * Adapter.MinScale,
    visible = true,
    clickAction = function()
    local layer = require("Challenge.CrossServerRankLayer").new({
    --bgFile = "c_23.png",
    --bgSize = cc.size(940,580),
    --titleFile = self:getFileNameByDanType(DanImgType.eTitle,DanType.eKing),
    })
    self:addChild(layer,10)
end
},
-- 奖励
[2] = {
normalImage = "kfpw_23.png",
position = cc.p(865 * Adapter.MinScale, display.height - 60 * Adapter.MinScale),
scaleX = 1 * Adapter.MinScale,
scaleY = 1 * Adapter.MinScale,
visible = selfData.mCrossServerInfo.PVPinterInfo and true or false,
clickAction = function()
local layer = require("Challenge.CrossServerRewardLayer").new({
level = selfData.mCrossServerInfo.PVPinterInfo.Lv,
})
self:addChild(layer,10)
end
},
-- 兑换
[3] = {
normalImage = "dwdh_13.png",
position = cc.p(975 * Adapter.MinScale, display.height - 60 * Adapter.MinScale),
scaleX = 1 * Adapter.MinScale,
scaleY = 1 * Adapter.MinScale,
visible = selfData.mCrossServerInfo.PVPinterInfo and true or false,
clickAction = function()
local layer = require("Challenge.CrossServerShopLayer").new({
level = selfData.mCrossServerInfo.PVPinterInfo.Lv,
})
self:addChild(layer,10)
end
},
-- 帮助
[4] = {
normalImage = "zh_4.png",
position = cc.p(645 * Adapter.MinScale, display.height - 60 * Adapter.MinScale),
scaleX = 1 * Adapter.MinScale,
scaleY = 1 * Adapter.MinScale,
visible = true,
clickAction = function()
ui.showRole(RuleDescription.eCrossServer.desInfor)
end
},
[5] = {
normalImage = "kfpw2_10.png",
position = cc.p(555 * Adapter.MinScale, display.height - 60 * Adapter.MinScale),
scaleX = 1 * Adapter.MinScale,
scaleY = 1 * Adapter.MinScale,
visible = (self.mIsCanLookCSBSecond == 1),
clickAction = function()
game.replaceScene(require("Challenge.CSBSecondScene").new(true))
end
},
}

for _,v in ipairs(btnInfoList) do
    local btn = ui.newButton(v)
    btn:setScale(v.scaleX,v.scaleY)
    btn:setVisible(v.visible)
    self.mNodeRoot:addChild(btn,5)
end
end

function CrossServerBattleScene:createBuyBattleTimes( ... )
    -- body
    -- 创建匹配次数购买界面
    local layer
    layer = CCLayerExtend.extend(require("Common.ModalColorLayer").new({
    bgImage = "c_43.png",
    closeBtnImage = "c_15.png",
    returnAction = function()
    --关闭按钮执行不同的操作
    layer:removeFromParent()
end
}))
(self.mBgLayer or self):addChild(layer,10)
local w,h = layer.mBgSprite:getContentSize().width,layer.mBgSprite:getContentSize().height

layer.mCloseButton:setPosition(w * 0.92,h * 0.88)
--请选择购买斗舞的次数
local titleLabel = ui.createLabelWithBg({
bgFilename = "c_20.png",
labelStr = TR("购买次数"),
color = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
outlineSize = 2,
fontSize = 30,
offsetY = 10,
offset = 20,
needOutLine  = true,
})
titleLabel:setPosition(w * 0.5,h * 0.82)
layer.mBgSprite:addChild(titleLabel)

--请选择购买斗舞的次数
local tipLabel = ui.newLabel({
text = TR("请选择购买的次数"),
x = w * 0.5,
y = h * 0.7,
color = ColorList.ccBlack,
font = _FONT_LiSHU,
size = 30,
})
layer.mBgSprite:addChild(tipLabel)

--找到钻石的图标
local imageStr = GetPlayerAttrImage(ResourcetypeSub.eDiamond)
--创建总价的描述
local priceLabel = ui.newLabel({
text = TR("总价:") .. "{" .. imageStr .. "}" .. "{6c0101}" .. "0",
font = _FONT_LiSHU,
size = 30,
color = ColorList.ccBlack,
})
priceLabel:setPosition(w * 0.5,h * 0.36)
layer.mBgSprite:addChild(priceLabel)

local limitTimes = VipModel.items[NetworkResData:getPlayerInfo().Vip].buyKuafuNum
local canBuyCount = limitTimes - selfData.mCrossServerInfo.PVPinterInfo.BuyCount

local count = 1
local totalPrice = 0
local function getPrice()
--超过11次都按11次的价格计算
totalPrice = 0
if selfData.mCrossServerInfo.PVPinterInfo.BuyCount > PvpinterBuynumRelation.items_count then
    totalPrice = count * PvpinterBuynumRelation.items[PvpinterBuynumRelation.items_count].price
else
local start = selfData.mCrossServerInfo.PVPinterInfo.BuyCount
for i = 1,count do
    start = start + 1
    if start > PvpinterBuynumRelation.items_count then
        totalPrice = totalPrice + PvpinterBuynumRelation.items[PvpinterBuynumRelation.items_count].price
    else
    totalPrice = totalPrice + PvpinterBuynumRelation.items[start].price
end
end
end
priceLabel:setString(TR("总价:") .. "{" .. imageStr .. "}" .. totalPrice)
end

--显示玩家当前需要购买的次数（支持直接输入数字）
local buyCountLable = ui.newCountEditBox({
    image     = "sc_3.png",
    x         = w * 0.5,
    y         = h * 0.54,
    fontName  = _FONT_DEFAULT,
    fontSize  = 26,
    fontColor = ColorList.ccWhite,
    value     = count,
    minValue  = 1,
    maxValue  = math.max(1, canBuyCount),
    onChange  = function(val)
        count = val
        getPrice()
    end,
})
layer.mBgSprite:addChild(buyCountLable)

local function onClick(n)
if selfData.mCrossServerInfo.PVPinterInfo.BuyCount >= limitTimes then
    ui.showFlashView({parent = self,text = TR("购买次数已用完,vip等级越高购买次数越多")})
else
count = count + n
count = count < 1 and 1 or count
if canBuyCount <= count then
    ui.showFlashView({parent = self,text = string.format(TR("你当前的vip只能购买%d次"),canBuyCount)})
end

count = count <= canBuyCount and count or canBuyCount
end
buyCountLable:setString(count)
end

--创建4个按钮
local btInfo = {
{[1] = "-10",[2] = -10,[3] = cc.p(w * 0.18,h * 0.54)},
{[1] = "-1", [2] = -1, [3] = cc.p(w * 0.32,h * 0.54)},
{[1] = "+1", [2] = 1,  [3] = cc.p(w * 0.68,h * 0.54)},
{[1] = "+10",[2] = 10, [3] = cc.p(w * 0.82,h * 0.54)},
}

for k,v in pairs(btInfo) do
    local bt = ui.newButton({
    normalImage = "dwdh_14.png",
    text = v[1],
    position = v[3],
    textColor = cc.c3b(250,250,200),
    outlineColor = ColorList.ccOutline,
    fontSize = 24,
    clickAction = function( ... )
    onClick(v[2])
    --计算价格
    getPrice()
end
})
layer.mBgSprite:addChild(bt)
end

--创建确定按钮
local confirmBt = ui.newButton({
normalImage = "c_7.png",
text = TR("确定"),
outlineColor = ColorList.ccOutline,
fontSize = 28,
outlineSize = 2,
clickAction = function()
if selfData.mCrossServerInfo.PVPinterInfo.BuyCount >= limitTimes then
    ui.showFlashView({parent = self,text = TR("购买次数已用完,vip等级越高购买次数越多")})
    return
end
--需要判断下玩家的砖石是否足够
if NetworkResData:getPlayerInfo().Diamond >= totalPrice then
    --请求服务器购买挑战次数
    self:requestBuyBattleTims(count)
    layer:removeFromParent()
else
layer:removeFromParent()
ShowBuyDiamondHint()
end
end
})
confirmBt:setPosition(w * 0.68,h * 0.2)
layer.mBgSprite:addChild(confirmBt)

--创建取消按钮
local cancelBt = ui.newButton({
normalImage = "c_7.png",
text = TR("取消"),
outlineColor = ColorList.ccOutline,
fontSize = 28,
outlineSize = 2,
clickAction = function()
layer:removeFromParent()
end
})
cancelBt:setPosition(w * 0.32,h * 0.2)
layer.mBgSprite:addChild(cancelBt)

getPrice()
end

-- 玩家匹配赛战斗记录
function CrossServerBattleScene:createBattleRecordUI( ... )
    -- body
    local listViewBgSprite = ui.newScale9Sprite("jd_2.png")
    local listviewBgSize = cc.size(540 * Adapter.MinScale,display.height - 215 * Adapter.MinScale)
    listViewBgSprite:setContentSize(listviewBgSize)
    listViewBgSprite:setPosition(cc.p(555 * Adapter.MinScale,115 * Adapter.MinScale))
    listViewBgSprite:setAnchorPoint(cc.p(0,0))
    self.mNodeRoot:addChild(listViewBgSprite)
    listViewBgSprite:setVisible(false)

    local listViewSize = cc.size(506 * Adapter.MinScale,display.height - 255 * Adapter.MinScale)
    self.mBattleRecordView = ccui.ListView:create()
    self.mBattleRecordView:setDirection(ccui.ScrollViewDir.vertical)
    self.mBattleRecordView:setBounceEnabled(true)
    self.mBattleRecordView:setContentSize(listViewSize)
    self.mBattleRecordView:setPosition(cc.p(18 * Adapter.MinScale, 20 * Adapter.MinScale))
    listViewBgSprite:addChild(self.mBattleRecordView)

    local defaultW = 506
    local defaultH = 130

    local cellSize = cc.size(listViewSize.width,130 * Adapter.MinScale)

    --普通战报
    local function cellForListView( index,data )
    -- body
    -- item 父节点
    local cellRoot = ccui.Layout:create()
    cellRoot:setContentSize(cellSize)
    --cellRoot:setScale(Adapter.MinScale)

    local tempSprite = cc.Scale9Sprite:create("c_19.png")
    tempSprite:setContentSize(cc.size(cellSize.width, cellSize.height * 7 / defaultH ))
    tempSprite:setPosition(cc.p(cellSize.width / 2, cellSize.height * 5 / defaultH))
    tempSprite:setScale(Adapter.MinScale)
    cellRoot:addChild(tempSprite)

    -- 时间
    local timeLab = ui.newLabel({
    text = formatTime(data.Crdate - NetworkResData:getCurrentTime())..TR("前"),
    color = ColorList.ccGold,
    needOutLine = true,
    size = 24 * Adapter.MinScale,
    })
    timeLab:align(display.LEFT_CENTER,cellSize.width * 5 / defaultW,cellSize.height * 110 / defaultH)
    cellRoot:addChild(timeLab)

    -- 胜负
    local resultSprite = ui.newSprite(data.IfWin and "kfpw_17.png" or "kfpw_18.png")
    resultSprite:setScale(Adapter.MinScale)
    resultSprite:setPosition(cc.p(cellSize.width * 230 /  defaultW,cellSize.height * 110 / defaultH))
    cellRoot:addChild(resultSprite)

    local resultStr = data.IfWin and ColorList.gold.."+" or ColorList.red.."-"
    resultStr = resultStr..tostring(math.abs(self:calcVictorNum(data.BeforeRate,data.BeforeLv,data.AfterRate,data.AfterLv,data.IsUp)))
    -- 分数结果
    local resultLab = ui.newLabel({
    text = data.IsUp and ColorList.green..TR("晋级赛") or resultStr,
    size = 24 * Adapter.MinScale,
    })
    resultLab:align(display.LEFT_CENTER,cellSize.width * 270 / defaultW,cellSize.height * 110 / defaultH)
    cellRoot:addChild(resultLab)

    local mySelfInfo = NetworkResData:getPlayerInfo(false)
    local battlePlayerData = {
    [1] = {
    HeadImageId = mySelfInfo.HeadImageId,
    FAP = mySelfInfo.FAP,
    name = mySelfInfo.PlayerName,
    --serverName = NetworkResData:getServerInfo().ServerName,
    },
    [2] = {
    HeadImageId = data.TargetHeadImageId,
    FAP = data.TargetFAP,
    name = data.TargetName,
    --serverName = data.
    },
    }

    for i,v in ipairs(battlePlayerData) do
        local dynamicPosX = ( i - 1 ) * 270 * Adapter.MinScale
        local playerCard = require("Common.CardNode").new({
        isBigCard = false,
        isTouchEnabled = false,
        onClickCallback = function(cardNode, data)end
        })
        playerCard:setPosition(cc.p(40 * Adapter.MinScale + dynamicPosX, cellSize.height / 2 - 15 * Adapter.MinScale))
        playerCard:setScale(0.8 * Adapter.MinScale)
        playerCard:setHero({HeroModelId = v.HeadImageId},{CardShowAttr.eBorder})
        cellRoot:addChild(playerCard)

        local playerNameLab = ui.newLabel({
        text = v.name,
        color = ColorList.ccWhite,
        size = 20 * Adapter.MinScale,
        })
        playerNameLab:align(display.LEFT_CENTER,80 * Adapter.MinScale + dynamicPosX,cellSize.height / 2 + 3 * Adapter.MinScale)
        cellRoot:addChild(playerNameLab)

        local FAPLab = ui.newLabel({
        text = TR("战力:"),
        size = 20 * Adapter.MinScale,
        color = ColorList.ccWhite,
        })
        FAPLab:align(display.LEFT_CENTER,80 * Adapter.MinScale + dynamicPosX,cellSize.height / 2 -33 * Adapter.MinScale)
        cellRoot:addChild(FAPLab)

        local FAPValueLab = ui.newLabel({
        text = tostring(v.FAP),
        size = 20 * Adapter.MinScale,
        color = ColorList.ccWhite,
        })
        FAPValueLab:align(display.LEFT_CENTER,130 * Adapter.MinScale + dynamicPosX,cellSize.height / 2 -33 * Adapter.MinScale)
        cellRoot:addChild(FAPValueLab)
    end

    local VSSprite = ui.newSprite("ggzj_2.png")
    VSSprite:setPosition(cc.p(cellSize.width / 2 - 15 * Adapter.MinScale,cellSize.height / 2 - 15 * Adapter.MinScale))
    VSSprite:setScale(0.8 * Adapter.MinScale)
    cellRoot:addChild(VSSprite)

    return cellRoot
end

-- 时间掉分战报
local function cellForListView_IsTimeDown( index,data )
-- body
local cellRoot = ccui.Layout:create()
cellRoot:setContentSize(cellSize)

local tempSprite = cc.Scale9Sprite:create("c_19.png")
tempSprite:setContentSize(cc.size(cellSize.width, cellSize.height * 7 / defaultH))
tempSprite:setPosition(cc.p(cellSize.width / 2, cellSize.height * 10 / defaultH))
cellRoot:addChild(tempSprite)

local loseVictorNum = self:calcVictorNum(data.BeforeRate,data.BeforeLv,data.AfterRate,data.AfterLv,data.IsUp)
local tempLab = ui.newLabel({
text = string.format("%sBạn đã %s%d%s ngày chưa tham gia Liên Server, trừ điểm: %s%d",ColorList.green,ColorList.red,data.TimeDownDays,ColorList.green,ColorList.red,loseVictorNum),
size = 20 * Adapter.MinScale,
})
tempLab:align(display.LEFT_CENTER,10 * Adapter.MinScale,cellSize.height / 2)
cellRoot:addChild(tempLab)

return cellRoot
end

local function reloadData( data )
-- body
listViewBgSprite:setVisible(true)
if not tolua.isnull(self.mBattleRecordView) then
    self.mBattleRecordView:removeAllItems()
end

if #data > 0 then
    for k,v in pairs(data) do
        local item
        if v.IsTimeDown then
            item = cellForListView_IsTimeDown(k,v)
        else
        item = cellForListView(k,v)
    end
    self.mBattleRecordView:pushBackCustomItem(item)
end
else
local emptyHintSprite =  ui.createLabelWithBg{
bgFilename  = "c_136.png",
labelStr    = TR("暂无排行"),
fontSize    = 34,
fontName    = _FONT_DEFAULT,
needOutLine = true,
offsetY     = -30,
offset      = 300,
}
emptyHintSprite:setPosition(listViewBgSprite:getContentSize().width * 0.5, listViewBgSprite:getContentSize().height * 0.6)
emptyHintSprite:setScale(0.7)
listViewBgSprite:addChild(emptyHintSprite)
end
end
self.mBattleRecordView._reload_data = reloadData
end

-- 显示对阵信息动画
function CrossServerBattleScene:showFightInfo(left, right, callback)
    local colorLayer = cc.LayerColor:create(cc.c4b(0, 0, 0, 180))
    -- 屏蔽点击
    local function touchBegin(touch, event)
    return colorLayer:isVisible()
end
local function touchMoved(touch, event)
end
local function touchEnd(touch, event)
end

local tempListener = cc.EventListenerTouchOneByOne:create()
tempListener:setSwallowTouches(true)
tempListener:registerScriptHandler(touchBegin, cc.Handler.EVENT_TOUCH_BEGAN )
tempListener:registerScriptHandler(touchMoved, cc.Handler.EVENT_TOUCH_MOVED )
tempListener:registerScriptHandler(touchEnd, cc.Handler.EVENT_TOUCH_ENDED )

local eventDispatcher = self:getEventDispatcher()
eventDispatcher:addEventListenerWithSceneGraphPriority(tempListener, colorLayer)
self:addChild(colorLayer)

local midleNode = cc.Node:create()
midleNode:setScale(Adapter.MinScale)
midleNode:setPosition(display.cx, display.cy)
colorLayer:addChild(midleNode)

local bgFrameSize = Ctrl.getImageSize("ggzj_10.png")

local createInfoLabel = function(parent, info, startX, startY)
-- 等级
local lvLabel = ui.newLabel{
text    = "Lv." .. info.Lv,
size    = 26,
color   = cc.c3b(230, 230, 160),
x       = startX - 50,
y       = startY
}
parent:addChild(lvLabel)

-- 姓名
local nameLabel = ui.newLabel{
text    = info.Name,
font    = _FONT_PANGWA,
size    = 26,
x       = startX + 80,
y       = startY,
needOutLine = true,
}
parent:addChild(nameLabel)

startX = startX - 10
startY = startY - 40

-- "服务器"
local serverLabel = ui.newLabel{
text    = TR("服务器"),
size    = 24,
font    = _FONT_PANGWA,
x       = startX,
y       = startY,
needOutLine = true,
}
serverLabel:setAnchorPoint(cc.p(1, 0.5))
parent:addChild(serverLabel)

-- 服务器名
local server = ui.createLabelWithBg{
bgFilename  = "c_12.png",
labelStr    = info.ServerName,
fontSize    = 24,
fontName    = _FONT_DEFAULT,
color       = cc.c3b(0xF5, 0xC5, 0x35),
alignType   = ui.TEXT_ALIGN_CENTER,
}
server:setAnchorPoint(cc.p(0, 0.5))
server:setPosition(startX + 5, startY)
parent:addChild(server)

startY = startY - 40

-- "战斗力"
local FAPLabel = ui.newLabel{
text    = TR("战斗力"),
size    = 24,
font    = _FONT_PANGWA,
x       = startX,
y       = startY,
needOutLine = true,
}
FAPLabel:setAnchorPoint(cc.p(1, 0.5))
parent:addChild(FAPLabel)

-- 战力
local FAP =ui.createLabelWithBg{
bgFilename  = "c_12.png",
labelStr    = info.FAP,
fontSize    = 24,
fontName    = _FONT_DEFAULT,
color       = cc.c3b(0xF5, 0xC5, 0x35),
alignType   = ui.TEXT_ALIGN_CENTER,
}
FAP:setAnchorPoint(cc.p(0, 0.5))
FAP:setPosition(startX + 5, startY)
parent:addChild(FAP)
end

---- 左边 ----
local leftNode = cc.Node:create()
leftNode:setPosition(0, -20)
midleNode:addChild(leftNode)

local startX = -bgFrameSize.width * 0.7
local startY = bgFrameSize.height / 2 - 30

local bgFrame = cc.Sprite:create("ggzj_10.png")
bgFrame:setPosition(startX, 0)
bgFrame:setRotationSkewY(180)
leftNode:addChild(bgFrame)

local viewRect = cc.LayerColor:create(cc.c4b(0, 0, 0, 255))
viewRect:setPosition(startX + 150, -80)
viewRect:setContentSize(cc.size(200, 300))
local clippingNode = cc.ClippingNode:create(viewRect)

local heroModel = HeroModel.items[left.HeroModelId]
local figureName = heroModel.largePic
if heroModel.specialType == 255 and left.FashionModelId then -- 主角
    fashionModel = FashionModel.items[left.FashionModelId]
    if fashionModel then
        figureName = fashionModel.actionPic
    end
end
figure.createFigure({
figureName = figureName,
parent = clippingNode,
static = true,
scale = 0.6,
position = cc.p(startX + 230, -110),
})
leftNode:addChild(clippingNode)

createInfoLabel(leftNode, left, startX, startY)

---- 右边 ----
local rightNode = cc.Node:create()
rightNode:setPosition(0, -40)
midleNode:addChild(rightNode)

local startX = bgFrameSize.width * 0.7
local startY = bgFrameSize.height / 2 - 30

local bgFrame = cc.Sprite:create("ggzj_10.png")
bgFrame:setPosition(startX, 0)
rightNode:addChild(bgFrame)

----
local viewRect = cc.LayerColor:create(cc.c4b(0, 0, 0, 255))
viewRect:setPosition(startX - 300, -80)
viewRect:setContentSize(cc.size(200, 300))
local clippingNode = cc.ClippingNode:create(viewRect)

local heroModel = HeroModel.items[right.HeroModelId]
local figureName = heroModel.largePic
if heroModel.specialType == 255 and right.FashionModelId then -- 主角
    fashionModel = FashionModel.items[right.FashionModelId]
    if fashionModel then
        figureName = fashionModel.actionPic
    end
end
local figure = figure.createFigure({
figureName = figureName,
parent = clippingNode,
static = true,
scale = 0.6,
position = cc.p(startX - 200, -110),
})
figure:setRotationSkewY(180)
rightNode:addChild(clippingNode)

createInfoLabel(rightNode, right, startX - 50, startY)

-- "vs"
local vsSprite = cc.Sprite:create("ggzj_2.png")
vsSprite:setScale(6)        -- 放大
vsSprite:setPosition(0, -30)
vsSprite:setOpacity(0)
midleNode:addChild(vsSprite, 1)

local bgW = (self.mBgLayer and self.mBgLayer.mBgSize and self.mBgLayer.mBgSize.width) or 1136
leftNode:setPosition(-bgW * 0.6, -20)
rightNode:setPosition(bgW * 0.6, -40)
-----------------------------
local inTime = 0.5      -- 飞入飞出时间
local stayTime = 1      -- 停留时间

-- 左边信息动作
local leftAction = {
cc.MoveTo:create(inTime, cc.p(0, -20)),
cc.DelayTime:create(stayTime + inTime),
cc.MoveTo:create(inTime, cc.p(-bgW * 0.6, -20)),
}

-- 右边信息动作
local rightAction = {
cc.MoveTo:create(inTime, cc.p(0, -40)),
cc.DelayTime:create(stayTime + inTime),
cc.MoveTo:create(inTime, cc.p(bgW * 0.6, -20)),
}

-- VS精灵动作
local vsAction = {
cc.Spawn:create{
cc.ScaleTo:create(inTime, 1),
cc.FadeIn:create(inTime),
},
cc.DelayTime:create(stayTime + inTime),
cc.FadeOut:create(inTime),
cc.CallFunc:create(function()
local _ = callback and callback()
colorLayer:removeFromParent(true)
end)
}

leftNode:runAction(cc.Sequence:create(leftAction))
rightNode:runAction(cc.Sequence:create(rightAction))
vsSprite:runAction(cc.Sequence:create(vsAction))
end

-- 晋级赛挑战者列表
function CrossServerBattleScene:createPromotionBattleView( ... )
    -- body
    local playerData = {
    [1] = cc.p(820 * Adapter.MinScale, display.height - 240 * Adapter.MinScale),
    [2] = cc.p(610 * Adapter.MinScale, 270 * Adapter.MinScale),
    [3] = cc.p(1030 * Adapter.MinScale, 270 * Adapter.MinScale),
    }

    local needVictorNum = 2
    for i,v in ipairs(playerData) do
        local tempData = selfData.mCrossServerInfo.PVPinterUpingInfo[i]
        if not tempData then
            return
        end

        local rootNode = cc.Node:create()
        rootNode:setPosition(v)
        rootNode:setVisible(false)
        rootNode:setScale(Adapter.MinScale)
        self.mNodeRoot:addChild(rootNode,5)

        local nameLabel = require("Formation.EmbattleLayer"):createNameLabel(tempData.Name,GetColorByQuality(HeroModel.items[tempData.HeadImageId].quality,1,true) or ColorList.ccBlack)
        nameLabel:setPosition(-90, 180)
        nameLabel:setLocalZOrder(10)
        rootNode:addChild(nameLabel)

        local danLab = ui.newLabel({
        text = "lv"..tostring(tempData.Lv)..TR("段位:")..PvpinterLvRelation.items[normalizeDan(tempData.PVPInterLv)].name,
        size = 20,
        font = _FONT_PANGWA,
        needOutLine = true,
        color = ColorList.ccWhite,
        })
        danLab:setAnchorPoint(cc.p(0.5,0.5))
        danLab:setPosition(cc.p(0,-35))
        rootNode:addChild(danLab,5)

        local FAPLabel = ui.newLabel({
        text = string.format("%s%s%s%d",ColorList.gold,TR("战斗力"),ColorList.white,tempData.FAP),
        size = 20,
        font = _FONT_PANGWA,
        needOutLine = true,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
        })
        FAPLabel:setAnchorPoint(cc.p(0.5,0.5))
        FAPLabel:setPosition(cc.p(0,-65))
        rootNode:addChild(FAPLabel,5)

        local sHeroNodeBkg = cc.Sprite:create("bz_1.png")
        sHeroNodeBkg:setPosition(cc.p(0,0))
        sHeroNodeBkg:setScale(0.9)
        rootNode:addChild(sHeroNodeBkg)

        local figureNode = figure.createFigure({
        heroModelID = tempData.HeadImageId,
        figureName = ConfigFunc:getHeroLargePic(tempData.HeadImageId),
        parent = rootNode,
        position = cc.p(0,0),
        shadow = false,
        scale = 0.5,
        buttonAction = function ( ... )
        -- body
        if NetworkResData:getPlayerInfo().STA < PvpinterConfig.items[1].fightSTA then
            showStaOrVitNotEnough(ResourcetypeSub.eSTA,function( ... )end)
            return
        end

        self:requestBattleForUpGrade(tempData.TargetId,{
        Name = tempData.Name,
        FAP = tempData.FAP
        })
    end,
    })

    local imgStr
    if tempData.Status == 0 then
        --imgStr = "kfpw_36.png"
    elseif tempData.Status == 1 then
    imgStr = "kfpw_36.png"
else
imgStr = "kfpw_37.png"
needVictorNum = needVictorNum - 1
end

if imgStr then
    local resultImg = ui.newSprite(imgStr)
    resultImg:setPosition(50,10)
    rootNode:addChild(resultImg)
end
rootNode:setVisible(true)
end

-- 晋级赛胜利奖励
local rewardNode = cc.Node:create()
rewardNode:setPosition(cc.p(585 * Adapter.MinScale,20 * Adapter.MinScale))
rewardNode:setScale(Adapter.MinScale)
self.mNodeRoot:addChild(rewardNode,5)

local rewardBgSprite = ui.newSprite("jd_2.png")
rewardBgSprite:setScale(520 / rewardBgSprite:getContentSize().width,130 / rewardBgSprite:getContentSize().height)
rewardBgSprite:setPosition(cc.p(250,65))
rewardNode:addChild(rewardBgSprite)

local PVPinterInfo = selfData.mCrossServerInfo.PVPinterInfo
local upgradeData = PvpinterLvRelation.items[normalizeDan((PVPinterInfo.Lv or 1) + 1)]

local upgradeLab = ui.newLabel({
text = string.format(TR("胜利%s%d%s场晋级%s"),ColorList.gold,needVictorNum,ColorList.white,upgradeData.name),
size = 18,
needOutLine = true
})
upgradeLab:align(display.LEFT_CENTER,10,105)
rewardNode:addChild(upgradeLab)

local timeDownLab = ui.newLabel({
text = TR("挑战倒计时:"),
size = 18,
needOutLine = true,
})
timeDownLab:align(display.LEFT_CENTER,220,105)
rewardNode:addChild(timeDownLab)

local timeDownValueLab = ui.newLabel({
text = formatTime(selfData.mCrossServerInfo.PVPinterUpDefaultTime - NetworkResData:getCurrentTime()),
color = ColorList.ccGreen,
size = 22,
needOutLine = true,
})
timeDownValueLab:align(display.LEFT_CENTER,350,105)
rewardNode:addChild(timeDownValueLab)

schedule(timeDownValueLab, function()
local tempCount = selfData.mCrossServerInfo.PVPinterUpDefaultTime - NetworkResData:getCurrentTime()
timeDownValueLab:setString(formatTime(tempCount))
timeDownValueLab:setAnchorPoint(cc.p(0,0.5))
end, 1.0)

local rewardLab = ui.newLabel({
text = string.format("Thưởng %s:",upgradeData.name),
size = 22,
needOutLine = true,
})
rewardLab:align(display.LEFT_CENTER,10,50)
rewardNode:addChild(rewardLab)

-- 判断是否是赛季第一次晋级到下一个段位
if (PVPinterInfo.Lv or 1) + 1 > (PVPinterInfo.HistoryMaxLv or 1) then
    local rewardListView = ccui.ListView:create()
    rewardListView:setDirection(ccui.ScrollViewDir.horizontal)
    rewardListView:setBounceEnabled(true)
    rewardListView:setContentSize(cc.size(360,70))
    rewardListView:setPosition(cc.p(15 + rewardLab:getContentSize().width, 10))
    rewardNode:addChild(rewardListView)

    for i,v in ipairs(AnalysisStrResList(upgradeData.lvUpRewardsFirst)) do
        local tempCard = require("Common.CardNode").new({
        isBigCard = false,
        isTouchEnabled = false,
        nameOutlineColor = ColorList.ccOutline,
        isTouchEnabled = true,
        })

        tempCard:setCardData({
        resourceTypeSub = v.resourcetypeSub,
        modelId = v.modelId,
        num = v.count,
        cardShowAttrs = {CardShowAttr.eName, CardShowAttr.eNum, CardShowAttr.eBorder}
        })
        tempCard:setScale(0.8)
        rewardListView:pushBackCustomItem(tempCard)
    end
else
local remindLab = ui.newLabel({
text = TR("暂无奖励"),
size = 22,
needOutLine = true,
})
remindLab:align(display.LEFT_CENTER,15 + rewardLab:getContentSize().width,50)
rewardNode:addChild(remindLab)
end
end

-- 开始跨服战
function CrossServerBattleScene:startBattle( ... )
    -- body
    local isLookCSBSecond = self.mIsCanLookCSBSecond
    local display = getBattleDisplayInfo(BattleType.eCrossServer)
    require("ComBattle.BattleEntry"):startBattle({
    data = selfData.mCurPvpBattleInfo.FightInfo,
    mapId = ConfigFunc:getBattleNodeBgList(),
    skip = display.skip,
    tuoguan = display.tuoguan,
    skill = display.skill,
    callback = function(result)
    local layer = require("Grab.FightBalanceLayer").new({
    type = BattleType.eCrossServer,
    enemyName = selfData.mCurPvpBattleInfo.TargetInfo.Name,
    enemyFap = selfData.mCurPvpBattleInfo.TargetInfo.FAP,
    enemyId = selfData.mCurPvpBattleInfo.TargetInfo.PlayerId or selfData.mCurPvpBattleInfo.TargetInfo.Id,
    fightValue = selfData.mCurPvpBattleInfo,
    shengdian = selfData.mCurPvpBattleInfo.VictorNum,
    zhanji = selfData.mCurPvpBattleInfo.BattleStatus,
    buttonFunc = function(layer)
    game.replaceRootScene(require("Challenge.CrossServerBattleScene").new(isLookCSBSecond), "CCtransitionCrossFade", 0.3)
end
})
cc.Director:getInstance():getRunningScene():addChild(layer, 100)
end})
end

-- 需要自己计算胜点,显示
function CrossServerBattleScene:calcVictorNum( beforeRate,beforeLv,afterRate,afterLv,isUp )
    -- body
    local beforeVit,afterVit
    if beforeLv < afterLv or isUp then
        -- 晋级
        beforeVit = self:rateConvertToVictor(beforeRate,beforeLv)
        afterVit = self:rateConvertToVictor(afterRate,beforeLv)
        return 0--afterVit - beforeVit
    elseif beforeLv > afterLv then
    -- 掉级
    beforeVit = self:rateConvertToVictor(beforeRate,beforeLv)
    afterVit = LVCHA - self:rateConvertToVictor(afterRate,afterLv)
    return -(beforeVit + afterVit)
else
-- 正常
beforeVit = self:rateConvertToVictor(beforeRate,beforeLv)
afterVit = self:rateConvertToVictor(afterRate,beforeLv)
return afterVit - beforeVit
end
return 0
end


-- 请求数据,截取基本信息 进行更新
function CrossServerBattleScene:updateCrossSeverInfo( val,isUp )
    if val.PVPinterInfo then
        -- 更新基本信息
        selfData.mCrossServerInfo.PVPinterInfo = val.PVPinterInfo
    end

    if val.PVPinterUpingInfo or isUp then
        -- 更新晋级赛信息
        selfData.mCrossServerInfo.PVPinterUpDefaultTime = NetworkResData:getCurrentTime() + 24 * 3600
        selfData.mCrossServerInfo.PVPinterUpingInfo = val.PVPinterUpingInfo
    end

    -- 每次进行战斗要求返回此次战报,避免重新拉取
    if val.PVPinterFightLog then
        if not selfData.mBattleRecordList then
            selfData.mBattleRecordList = {}
        end
        table.insert(selfData.mBattleRecordList,1,val.PVPinterFightLog)
        if #selfData.mBattleRecordList > 10 then
            if selfData.mBattleRecordList[11] then
                table.remove(selfData.mBattleRecordList,11)
            end
        end
    end
    selfData.lastUpdateTime = NetworkResData:getCurrentTime()
end

--[[function  CrossServerBattleScene:getRestoreData( ... )
-- body
-- 加入上次更新个人信息时间
return { --battleRecordList = self.mBattleRecordList,
crossSeverInfo = selfData.mCrossServerInfo or nil,
isSucess = self.mCurPvpBattleInfo.IsSucess or nil,
isDownDan = self.mIsDownDan or false,
battleInfo = self.mCurPvpBattleInfo or nil,
lastUpdateTime = NetworkResData:getCurrentTime()}
end]]

------  网络请求 ------

-- 请求跨服战基本信息
function CrossServerBattleScene:requestCrossSeverInfo( ... )
    -- body
    LoadingWait:begin(self)
    HttpRequest("PVPinter", "GetPVPInterInfo", {}, function( retVal )
    LoadingWait:ends()
    if retVal and retVal.Status == 0 then
        selfData.mCrossServerInfo = retVal.Value
        self:createMySelfInfoUI()
    end
end)
end

-- 请求对战记录列表
function CrossServerBattleScene:requestBattleRecordList( ... )
    -- body
    LoadingWait:begin(self)
    HttpRequest("PVPinter", "GetPVPinterFightLog", {}, function( retVal )
    LoadingWait:ends()
    if retVal and retVal.Status == 0 then
        selfData.mBattleRecordList = retVal.Value.PVPinterFightLog
        selfData.lastUpdateTime = NetworkResData:getCurrentTime()
        self.mBattleRecordView._reload_data(selfData.mBattleRecordList)
    end
end)
end

-- 请求快速匹配
function CrossServerBattleScene:requestBattleForMatch( ... )
    -- body
    LoadingWait:begin(self)
    HttpRequest("PVPinter", "FightForMatch", {}, function( retVal )
    LoadingWait:ends()
    if retVal and retVal.Status == 0 then
        -- 判断是否掉段位
        if retVal.Value.PVPinterInfo.Lv - selfData.mCrossServerInfo.PVPinterInfo.Lv < 0 then
            selfData.mIsDownDan = true
        end

        selfData.mCurPvpBattleInfo = retVal.Value

        local beforeInfo = selfData.mCrossServerInfo.PVPinterInfo
        local afterInfo = retVal.Value.PVPinterInfo
        selfData.mCurPvpBattleInfo.VictorNum = self:calcVictorNum(beforeInfo.Rate,beforeInfo.Lv,afterInfo.Rate,afterInfo.Lv)

        -- 匹配赛需要取之前的段位计算
        self:updateCrossSeverInfo(retVal.Value,false)

        local playerInfo = NetworkResData:getPlayerInfo()
        local serverInfo = NetworkResData:getServerInfo()
        self:showFightInfo(
        {   -- 左边信息
        ServerName  = serverInfo["ServerName"],
        FAP         = playerInfo["FAP"],
        Name        = playerInfo["PlayerName"],
        Lv          = playerInfo["Lv"],
        HeroModelId = playerInfo["HeadImageId"],
        FashionModelId = playerInfo["FashionModelId"],
        },
        {
        ServerName  = retVal.Value.TargetInfo["Zone"],
        FAP         = retVal.Value.TargetInfo["FAP"],
        Name        = retVal.Value.TargetInfo["Name"],
        Lv          = retVal.Value.TargetInfo["Lv"],
        HeroModelId = retVal.Value.TargetInfo["HeadImageId"],
        FashionModelId = retVal.Value.TargetInfo["FashionModelId"],
        },
        function ( ... )
            self:startBattle()
        end)        -- callback
    end
end)
end

-- 请求晋级赛挑战
function CrossServerBattleScene:requestBattleForUpGrade( id ,targetInfo )
    LoadingWait:begin(self)
    HttpRequest("PVPinter", "FightForUping", { id }, function( retVal )
    LoadingWait:ends()
    if retVal and retVal.Status == 0 then
        selfData.mIsSucess = retVal.Value.IsSucess
        selfData.mCurPvpBattleInfo = retVal.Value
        selfData.mCurPvpBattleInfo.TargetInfo = targetInfo
        selfData.mBattleRecordList = nil
        selfData.mTotalUpGrade = selfData.mTotalUpGrade + 1
        -- 晋级赛需要取当前段位计算
        local beforeInfo = selfData.mCrossServerInfo.PVPinterInfo
        local afterInfo = retVal.Value.PVPinterInfo
        selfData.mCurPvpBattleInfo.VictorNum = self:calcVictorNum(beforeInfo.Rate,beforeInfo.Lv,afterInfo.Rate,afterInfo.Lv,true)

        -- 晋级赛结算计算当前晋级赛战绩 几胜几负
        local battleStatus = {
        win = 0,
        lose = 0,
        }

        -- 晋级成功或失败后不再返回晋级赛信息
        if not retVal.Value.PVPinterUpingInfo then
            if selfData.mIsSucess == 2 then
                battleStatus.win = 2
                battleStatus.lose = selfData.mTotalUpGrade - 2
            elseif selfData.mIsSucess == 1 then
            battleStatus.lose = 2
            battleStatus.win = selfData.mTotalUpGrade - 2
        end
        selfData.mTotalUpGrade = 0
    else
    for _,v in ipairs(retVal.Value.PVPinterUpingInfo or {}) do
        if v.Status == 1 then
            battleStatus.lose = battleStatus.lose + 1
        elseif v.Status == 2 then
        battleStatus.win = battleStatus.win + 1
    end
end
end
dump(battleStatus,"晋级赛比赛情况")
selfData.mCurPvpBattleInfo.BattleStatus = battleStatus

self:updateCrossSeverInfo(retVal.Value,true)
self:startBattle()
end
end)
end

-- 请求购买匹配次数
function CrossServerBattleScene:requestBuyBattleTims( times , callback )
    -- body
    LoadingWait:begin(self)
    HttpRequest("PVPinter", "BuyFightCount", {times}, function( retVal )
    LoadingWait:ends()
    if retVal and retVal.Status == 0 then
        ui.showFlashView({parent = self,text = TR("购买成功!")})
        -- 更新次数显示
        self._update_battle_times(retVal.Value.PVPinterInfo.FightCount)
        -- 更新需要更新的基本信息
        selfData.mCrossServerInfo.PVPinterInfo.FightCount = retVal.Value.PVPinterInfo.FightCount
        selfData.mCrossServerInfo.PVPinterInfo.BuyCount = retVal.Value.PVPinterInfo.BuyCount
    else
    ui.showFlashView({parent = self,text = TR("购买失败!")})
end
end)
end

return CrossServerBattleScene
