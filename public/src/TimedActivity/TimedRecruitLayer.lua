--[[
-- 文件名：TimedRecruitLayer.lua
-- 描述：限时招募模块
-- 创建人：zhangwei
-- 创建时间：2014.10.08
--]]

require("Config.TimedRecruitModel")
require("Config.TimedRecruitRankrewardModel")
local EquipmentCommon = require("Equipment.EquipmentCommon")
local Ctrl = require("Common.Ctrl")
local CacheData = require("Common.PlayerCacheData")


local TimedRecruitLayer = class("TimedRecruitLayer", function(params)
return Ctrl.newNode()
end)

local timeTextColor = cc.c3b(90, 230, 230)

function TimedRecruitLayer:ctor(params)
    self.params = params
    self.sender = params.parent
    self.activityId = params.id

    -- update handler
    self.handler = {}

    self.model = {
    list         = nil,
    rewards      = nil,
    duration     = 0,
    rank         = 0,
    credit       = 0,
    time         = 0,
    timeout      = 0,
    count        = 9,

    cost         = 280,

    obtainStatus = 0,
    needCredit   = 0,
    creditReward = nil,
    }

    self:initUI()

    -- 添加自删除事件
    self:registerScriptHandler(function(eventType)
    if eventType == "exit" then
        if self.scheID ~= nil then
            cc.Director:getInstance():getScheduler():unscheduleScriptEntry(self.scheID)
            self.scheID = nil
        end
    end
end)

-- local cache, _, timing = CacheData:get("TimedRecruitLayer.refreshData" .. params.enumId)
-- if not cache or timing > 180 then
self:requestSync()
-- else
--     self:handleSync(true, cache)
-- end
end


function TimedRecruitLayer:initUI()
    local parent = self
    local parentSize = self.params.size
    parent:setContentSize(parentSize)

    self.mBaseNode = cc.Node:create()
    self.mBaseNode:setPosition(0, (parentSize.height / 2 - 280) > 0 and (parentSize.height / 2 - 280) or 0)
    self:addChild(self.mBaseNode)

    local model = self.model
    local handler = self.handler

    local offsetY = 30
    local fontSize = 25

    --------------- 活动结束时间 --------------
    -- 活动时间小圆点
    local timeSpot = ui.newSprite("jchd_4.png")
    timeSpot:align(display.LEFT_CENTER, 580, parentSize.height-offsetY)
    parent:addChild(timeSpot)

    local timeLabel = ui.newLabel({
    text        = TR("活动倒计时："),
    needOutLine = true,
    font        = _FONT_PANGWA,
    size        = fontSize,
    color       = ColorList.ccGold,
    })
    timeLabel:align(display.LEFT_CENTER, 604, parentSize.height-offsetY)
    parent:addChild(timeLabel)

    -- 黑色底图
    local timeSprite = ui.newScale9Sprite("jchd_5.png")
    timeSprite:setContentSize(cc.size(215, 36))
    timeSprite:align(display.LEFT_CENTER, 594, parentSize.height-offsetY - 40)
    parent:addChild(timeSprite)

    self.activityTimeValue = ui.newLabel({
    text  = formatTime(model.time),
    font  = _FONT_PANGWA,
    color = timeTextColor,
    size  = fontSize,
    })
    self.activityTimeValue:align(display.LEFT_BOTTOM, 14, 3)
    timeSprite:addChild(self.activityTimeValue)

    -- handler.show_duration = function(to, from)
    --     timeValue:setString(formatTime(to))
    -- end
    ---------------------------------------------

    -- 充值按钮
    local rechargeBtn = ui.newButton({
    normalImage = "c_77.png",
    text        = TR("立即充值"),
    clickAction = function()
    self.params.rechargeHandler()
end
})
rechargeBtn:setPosition(parentSize.width - 720, parentSize.height - offsetY - 475)
rechargeBtn:setScale(0.9)
parent:addChild(rechargeBtn, 1)

-- 奖励预览按钮
local normalImage
if self.params.extraInfo.ActivityEnumId == 81 then
    normalImage = "xshd_59.png"
elseif self.params.extraInfo.ActivityEnumId == 82 then
normalImage = "xshd_60.png"
else
normalImage = "dwdh_11.png"
end
local rewardsBtn = ui.newButton({
normalImage = normalImage,
position    = cc.p(210, parentSize.height - 40),
clickAction = function()
self:showRewardsView()
end
})
parent:addChild(rewardsBtn)

-- 规则按钮
local ruleBtn = ui.newButton{
normalImage = "zh_4.png",
position    = cc.p(60, parentSize.height - 40),
clickAction = function()
--if self._rules then
--    Ctrl.showRuleView{
--        rule = self._rules,
--        title = TR("限时神将"),
--    }
--end
--RuleDescription.eTimedMagic.desInfor
ui.showRole(self._rules)
end,
}
parent:addChild(ruleBtn)

-- --添加一个排行的按钮
-- local rankBtn = ui.newButton({
--          normalImage = "ylt_18.png",
--         position    = cc.p(parentSize.width - 120, parentSize.height - 400),
--         clickAction = function()

--         end,
--     })
-- parent:addChild(rankBtn)
-- -- 排名列表
local rankView = self:newRankView()
rankView:align(display.RIGHT_BOTTOM, parentSize.width, 150)
self.mBaseNode:addChild(rankView)

------------- 祝福值相关显示 ----------------
-- 显示祝福值
self.blessIntro = ccui.Scale9Sprite:create("c_20.png")
self.blessIntro:setPreferredSize(cc.size(260, 30))
self.blessIntro:setAnchorPoint(cc.p(1, 0))
self.blessIntro:setPosition(parentSize.width, 90)
self.mBaseNode:addChild(self.blessIntro)
self.blessIntro:setVisible(false)

-- 显示祝福值
self.blessNum = ui.newLabel({
text = string.format(TR("许愿值:500/500")),
color = ColorList.ccGold,
size = 26,
})
self.blessNum:setAnchorPoint(cc.p(0.5, 0))
self.blessNum:setPosition(cc.p(130, 40))
self.blessIntro:addChild(self.blessNum)

self.belssR = ui.newLabel({
text = TR("0%的概率可招得神将"),
color = cc.c3b(230, 230, 90),
size = 21,
})
self.belssR:setPosition(cc.p(130, 15))
self.blessIntro:addChild(self.belssR)

------------- 领取积分奖励需要的积分 ------------
self.rewardDesc = ui.newLabel({
text       = string.format(TR("积分达到%d\n可领取宝箱"), self.model.needCredit),
color      = cc.c3b(230, 230, 90),
needShadow = true,
size       = fontSize,
dimensions = cc.size(210,0)
})
self.rewardDesc:align(display.LEFT_BOTTOM, parentSize.width - 240, 70)
self.mBaseNode:addChild(self.rewardDesc)

handler.needCredit = function(credit)
self.rewardDesc:setString(string.format(TR("积分达到%d\n可领取宝箱"), credit))
end
---------------------------------------------

--------------- 积分宝箱 --------------------
self.rewardBtn = ui.newButton({
normalImage= self.model.obtainStatus == 2 and "c_103.png" or "c_105.png",
clickAction= function()
self:showRewardLayer()
end,
})
self.rewardBtn:setPosition(parentSize.width - 120, 40)
self.mBaseNode:addChild(self.rewardBtn)
-----------------------------------------


-------------------------------
local outputLabel = ui.newLabel({
text        = string.format(TR("再抽%d次必出橙将"), model.count),
font        = _FONT_PANGWA,
size        = 24,
needOutLine = true,
})
outputLabel:setPosition(parentSize.width/2 - 100, 145)
self.mBaseNode:addChild(outputLabel, 2)

handler.set_count = function(to, from)
local text
if to > 0 then
    text = string.format(TR("再抽%d次必出橙将"), to)
else
text = TR("本次必出橙将")
end
outputLabel:setString(text)
end
-------------------------------


------------------ 免费招募 ------------------
-- 倒计时
self.timeValue = ui.newLabel({
text        = string.format(TR("马上招募")),
size        = 22,
font        = _FONT_PANGWA,
color       = cc.c3b(0, 200, 60),
needOutLine = true,
})
self.timeValue:setPosition(parentSize.width / 2 - 110, 100)
self.mBaseNode:addChild(self.timeValue)

-- handler.time = function(to, from)
--     if to > 0 then
--         timeValue:setString(formatTime(to))
--     else
--         timeValue:setString(TR("马上招募"))
--     end
-- end
-- handler.time(model.time)

-- 免招募按钮
local recruitBtn = ui.newButton({
normalImage = "c_7.png",
text        = TR("免费招募"),
clickAction = function(sender, event)
if self.model.time <= 0 then
    self:requestRecruit(1)
else
ui.showFlashView(TR("时间没到"))
end
end,
})
recruitBtn:setPosition(parentSize.width / 2 - 110, 55)
self.mBaseNode:addChild(recruitBtn)
-----------------------------------


------------- 钻石招募 -------------
local costNode = Ctrl.newCountNode({
type    = ResourcetypeSub.eDiamond,
value   = model.cost,
size    = 24,
outline = true,
})
costNode:setPosition(parentSize.width / 2 + 100, 100)
self.mBaseNode:addChild(costNode)

handler.cost = function(to, from)
costNode:setValue(to, false)
end

local batchBtn = ui.newButton({
normalImage = "c_7.png",
text        = TR("钻石招募"),
clickAction = function(sender, event)
local imgDiamond = GetPlayerAttrImage(ResourcetypeSub.eDiamond)
self.params.parent:addChild(require("Store.BatchRecruitLayer").new{
title        = TR("限时神将"),
typeOnce     = 3,
typeTen      = 30,
outBestCount = self.model.count,
from         = "限时", -- 此字段程序内部用，无需TR
oneceConsume = "{"..imgDiamond.."}"..self.model.cost,
tenConsume   = "{"..imgDiamond.."}"..self.model.cost * 10,
callback     = --handler(self, self.requestRecruit),
function(type)
-- local times = (type == 30) and 10 or 1 -- 抽十次消耗倍数
-- if Ctrl.isItemEnough({type= ResourcetypeSub.eDiamond, count= self.model.cost * times}) then
self:requestRecruit(type)
-- end
end,
})
end,
})
batchBtn:setPosition(parentSize.width/2 + 100, 55)
self.mBaseNode:addChild(batchBtn)
--------------------------------------

------------- 显示神将列表 -------------
handler.show_heros = function(to, from)
if not tolua.isnull(self._figure) then
    self._figure:removeFromParent()
end

self._figure = self:newFigureNode(to)
end
end

-- 设置活动倒计时时间
--[[
params:
activityTime: 活动倒计时时间
]]--
function TimedRecruitLayer:setActivityTime(activityTime)
    -- 设置活动时间
    local curTime2 = activityTime - math.floor(NetworkResData:getCurrentTime())
    if curTime2 > 0 then
        local absseconds = math.abs(curTime2)
        local second2 = math.floor(absseconds % 60)
        local minute2 = math.floor(absseconds / 60 % 60)
        local hour2 = math.floor(absseconds / 60 / 60 % 24)
        local day2 = math.floor(absseconds / 60 / 60 / 24)
        if day2 and day2 > 0 then
            self.activityTimeValue:setString(string.format(TR("%d天%02d:%02d:%02d"), day2, hour2, minute2, second2))
        else
        self.activityTimeValue:setString(string.format("%02d:%02d:%02d", hour2, minute2, second2))
    end
else

end
end

-- 设置倒计时时间
--[[
params:
remainTime: 免费招募时间
]]--
function TimedRecruitLayer:setRemainTime(remainTime)
    -- 设置免费招募时间
    local curTime1 = remainTime - math.floor(NetworkResData:getCurrentTime())
    self.model.time = curTime1
    if curTime1 > 0 then
        -- 计算时间
        local absseconds = math.abs(curTime1)
        local second1 = math.floor(absseconds % 60)
        local minute1 = math.floor(absseconds / 60 % 60)
        local hour1 = math.floor(absseconds / 60 / 60)
        self.timeValue:setString(string.format("%02d:%02d:%02d", hour1, minute1, second1))
    else
    self.timeValue:setString(TR("马上招募"))
end
end

function TimedRecruitLayer:newRankView()
    local nodeSize = cc.size(230, 220)
    local cellSize = cc.size(230, 26)
    local handler = self.handler
    local model = self.model

    local rankSprite = ui.newSprite("xshd_8.png")
    local rankSize = rankSprite:getContentSize()

    local title1Label = ui.newLabel({
    text        = TR("积分排名"),
    size        = 28,
    font        = _FONT_PANGWA,
    color       = cc.c3b(245, 230, 145),
    needOutLine = true,
    })
    title1Label:setPosition(rankSize.width/2, rankSize.height-20)
    rankSprite:addChild(title1Label)

    -- 显示我的积分排名
    local mySprite = ccui.Scale9Sprite:create("c_12.png")
    mySprite:setPreferredSize(cc.size(237, 45))
    mySprite:setAnchorPoint(cc.p(0.5, 0))
    mySprite:setPosition(rankSize.width/2, 0)
    rankSprite:addChild(mySprite)

    local rankValue = ui.newLabel({
    text       = model.rank,
    size       = 22,
    needShadow = true,
    })
    rankValue:align(display.LEFT_BOTTOM, 15, 11)
    mySprite:addChild(rankValue)
    handler.rank = function(to, from)
    rankValue:setString(to)
end

local myName = ui.newLabel({
text       = NetworkResData:getPlayerInfo(true)["PlayerName"],
color      = cc.c3b(230, 230, 90),
size       = 22,
needShadow = true,
})
myName:align(display.LEFT_BOTTOM, 45, 11)
mySprite:addChild(myName)

local creditValue = ui.newLabel({
text       = model.credit,
size       = 22,
needShadow = true,
})
creditValue:align(display.LEFT_BOTTOM, 185, 11)
mySprite:addChild(creditValue)
handler.credit = function(to, from)
creditValue:setString(to)
end

local function cellHandler(parent, index, model)
local fontSize = 22

-- 排名
local rankLabel = ui.newLabel({
text       = string.format("%d.", model["Rank"]),
color      = cc.c3b(230, 230, 90),
size       = fontSize,
needShadow = true,
})
rankLabel:align(display.LEFT_BOTTOM, 15, 0)
parent:addChild(rankLabel)

local nameLabel = ui.newLabel({
text         = model["PlayerName"],
size         = fontSize,
needShadow   = true,
outlineColor = ColorList.ccOutline,
})
nameLabel:align(display.LEFT_BOTTOM, 45, 0)
parent:addChild(nameLabel)

local creditLabel = ui.newLabel({
text       = model["Credit"],
size       = fontSize,
needShadow = true,
})
creditLabel:align(display.LEFT_BOTTOM, 185, 0)
parent:addChild(creditLabel)
end

local listview = ui.newListView({
direction   = "vertical",
viewSize    = nodeSize,
itemSize    = cellSize,
cellHandler = cellHandler,
})


listview:reloadData(self.model.list)
listview:align(display.LEFT_BOTTOM, 0, 45)
rankSprite:addChild(listview)

self.handler.rank_list = function(to, from)
listview:reloadData(to)
end

return rankSprite
end


function TimedRecruitLayer:newRewardView(rewards)
    local viewSize = Ctrl.getImageSize("c_43.png")
    local viewNode = Ctrl.newFrame({
    name       = "RewardsLayer",
    background = "c_43.png",
    modalMask  = true,
    })

    function viewNode.onClose(viewNode)
        viewNode:removeFromParent()
        self._rewardsView = nil
    end

    local function cellHandler(parent, index, model)
    local parentSize = parent:getContentSize()
    local container = ui.newSprite("xshd_9.png")
    container:setPosition(parentSize.width/2, parentSize.height/2)
    parent:addChild(container)
    parent = container

    local rankText
    local rankMin, rankMax = model["rankMin"], model["rankMax"]
    if rankMin == rankMax then
        rankText = string.format(TR("第%d名"), rankMin)
    else
    rankText = string.format(TR("第%d~%d名"), rankMin, rankMax)
end

local rankLabel = ui.newLabel({
text       = rankText,
size       = 22,
color      = cc.c3b(230, 230, 90),
needShadow = true,
})
rankLabel:align(display.LEFT_TOP, 10, parentSize.height-10)
parent:addChild(rankLabel)

local rewards = AnalysisStrResList(model["resourceList"])
local nodes = {}
for i, v in ipairs(rewards) do
    local itemName = Ctrl.getItemName(v)
    local itemColor = Ctrl.getQualityColor(Ctrl.getItemQuality(v))
    -- 第一个是神将
    if Ctrl.isHeroTale(v.modelId) then
        local suffix = string.format(TR("({FF0000}神{%02X%02X%02X})"), itemColor.r, itemColor.g, itemColor.b)
        itemName = itemName..suffix
    end

    local item = ui.newLabel({
    text= itemName,
    size= 20,
    color= itemColor,
    needShadow= true,
    --outlineColor= ColorList.ccOutline,
    })
    table.insert(nodes, item)
end

if #nodes == 1 then
    local rewardNode = nodes[1]
    rewardNode:align(display.CENTER, parentSize.width/2, 30)
    parent:addChild(rewardNode)
elseif #nodes == 2 then
local rewardNode = Ctrl.linearLayout({nodes= nodes, direction= "horizontal", margin= 4})
rewardNode:align(display.CENTER, parentSize.width/2, 30)
parent:addChild(rewardNode)
else
local rewardNode = Ctrl.tableLayout({nodes= nodes, col= 2, row= 0, spacing= 2})
rewardNode:align(display.CENTER, parentSize.width/2, 28)
parent:addChild(rewardNode)
end
end

local listview = ui.newListView({
direction   = "vertical",
viewSize    = cc.size(400, 400),
margin      = 10,
itemSize    = Ctrl.getImageSize("xshd_9.png"),
cellHandler = cellHandler,
})

listview:setPosition(viewSize.width / 2, viewSize.height / 2)
viewNode:addChild(listview)

listview:reloadData(rewards)

return viewNode
end

function TimedRecruitLayer:newRuleView(rules)
    local nodeSize = cc.size(230, 307)
    local viewSprite = ui.newSprite("xshd_8.png")
    local spriteSize = viewSprite:getContentSize()

    local scrollview = ui.newScrollView({
    direction= "vertical",
    viewSize = nodeSize,
    })
    scrollview:align(display.LEFT_BOTTOM, 0, 0)
    viewSprite:addChild(scrollview)

    local text = table.concat(rules, "\n\n{000000}")

    local offsetY = 40
    local descLabel = ui.newLabel({
    text       = text,
    size       = 22,
    color      = ColorList.ccBlack,
    align      = ui.TEXT_ALIGN_LEFT,
    valign     = ui.TEXT_VALIGN_TOP ,
    dimensions = cc.size(nodeSize.width-30, 0),
    })
    local descSize = descLabel:getContentSize()
    descLabel:setAnchorPoint(cc.p(0.5, 0.5))
    descLabel:setPosition(nodeSize.width / 2, math.max(descSize.height+offsetY, nodeSize.height))
    scrollview:setInnerContainerSize(cc.size(descSize.width, descSize.height+offsetY))
    scrollview:addChild(descLabel)

    return viewSprite
end

function TimedRecruitLayer:newFigureNode(dataset)

    --添加三种背景图
    local cardBgList = {"xshd_97.png","xshd_96.png","xshd_95.png"}
    local parentSize = self.params.size
    local pos = {
    [1] = cc.p(parentSize.width * 0.35, 320),
    [2] = cc.p(parentSize.width * 0.1, 320),
    [3] = cc.p(parentSize.width * 0.6, 320),
    }

    local node = cc.Node:create()
    self.mBaseNode:addChild(node, -1)

    --添加卡片背景
    if cardBgList then
        for i,v in ipairs(cardBgList) do
            local cardBg = ui.newSprite(v)
            cardBg:setPosition(pos[i])
            cardBg:setScale(0.75)
            self.mBaseNode:addChild(cardBg)
        end
    end

    local currentGroup = true
    local currentGroupList1 = {"xshd_98.png","xshd_99.png","xshd_100.png"}
    local currentGroupList2 = {"xshd_103.png","xshd_102.png","xshd_101.png"}



    for i, v in ipairs(dataset) do
        -- local figureNode = figure.createFigure({
        --     heroModelID  = v.modelId,
        --     scale        = 0.72,
        -- })
        if v.modelId == 12011002
            or  v.modelId == 12011003
            or  v.modelId == 12011004 then
            currentGroup = true
        else
        currentGroup = false
    end
    if currentGroup then
        for i,v in ipairs(currentGroupList1) do
            local character = ui.newSprite(v)
            character:setPosition(pos[i])
            character:setScale(0.75)
            self.mBaseNode:addChild(character)
        end
    end

    local btn = ui.newButton{
    normalImage = "null.png",
    size        = cc.size(130, 200),
    position    = cc.p(pos[i].x, pos[i].y + 100),
    clickAction = function()
    Ctrl.showItemInfo({
    type = ResourcetypeSub.eHero,
    id   = v.modelId,
    })
end,
}
dump(v.modelId)
node:addChild(btn)

-- node:addChild(figureNode)
-- figureNode:setPosition(pos[i])
end

return node
end


-- function TimedRecruitLayer:onTimer(delta)
--     local saved = nil
--     local model = self.model
--     local handler = self.handler

--     saved = model.time
--     if model.time > delta then
--         model.time = model.time - delta
--     else
--         model.time = 0
--     end
--     if model.time ~= saved then
--         handler.time(model.time, saved)
--     end

--     saved = model.duration
--     if model.duration > delta then
--         model.duration = model.duration - delta
--     else
--         model.duration = 0
--     end
--     if model.duration ~= saved then
--         handler.show_duration(model.duration, saved)
--     end
-- end

-- 显示奖励预览
function TimedRecruitLayer:showRewardsView(parent)
    if not self.model.rewards or #self.model.rewards == 0 then
        return
    end

    local layer = require("Common.ModalColorLayer").new({
    bgImage       = "c_181.png",
    closeBtnImage = "c_15.png",
    })
    self.params.parent:addChild(layer, 76)

    local bgSprite = layer.mBgSprite
    local bgSize = bgSprite:getContentSize()

    local cellSize = ui.getImageSize("xshd_62.png")
    local viewSize = cc.size(cellSize.width, 363)

    local function createRewardNode(v)
    local cellSize = cc.size(130, 140)
    local cell = ccui.Widget:create()
    cell:setContentSize(cellSize)

    local v = clone(v)

    v.cardShowAttrs = {
    CardShowAttr.eBorder,
    CardShowAttr.eName,
    CardShowAttr.eLevel,
    CardShowAttr.eDebris,
    CardShowAttr.eNum,
    }
    v.num = v.count
    v.isTouch = true
    v.resourceTypeSub = v.resourcetypeSub or v.resourceTypeSub

    local card = createCardNode(v)
    cell:addChild(card)
    card:setPosition(cc.p(cellSize.width / 2, cellSize.height / 2 + 17))

    return cell
end

local function cellHandler(parent, index, model)
local rankMin = model.rankMin
local rankMax = model.rankMax
local rewards = AnalysisStrResList(model.resourceList)

local bgSprite = ui.newSprite("xshd_62.png")
bgSprite:setAnchorPoint(cc.p(0.5, 0.5))
bgSprite:setPosition(cellSize.width / 2, cellSize.height / 2)
parent:addChild(bgSprite)

local icon = ui.newSprite("c_138.png")
icon:setScale(0.7)
icon:setPosition(75, cellSize.height / 2 + 10)
bgSprite:addChild(icon)

local fmt
if rankMax == rankMin then
    fmt = TR("第%s名")
else
fmt = TR("%s~%s名")
end
local label = ui.newLabel{
text        = string.format(fmt, rankMin, rankMax),
x           = 65,
y           = cellSize.height / 2 + 10,
color       = ColorList.ccGold,
font        = _FONT_PANGWA,
align       = display.CENTER,
needOutLine = true,
}
label:setScaleX(0.9)
bgSprite:addChild(label)

local list
if #rewards > 3 then
    -- 奖励
    list = ccui.ListView:create()
    list:setBounceEnabled(true)
    list:setDirection(ccui.ScrollViewDir.horizontal)
    list:setItemsMargin(15)
else
list = cc.Node:create()

local cnt = 0
local itemSize = cc.size(140, 140)
function list:pushBackCustomItem(item)
    item:setPosition(itemSize.width / 2 + itemSize.width * cnt, itemSize.height / 2 - 7)
    list:addChild(item)

    cnt = cnt + 1
end
end

list:setContentSize(cc.size(535, cellSize.height - 5))
list:setAnchorPoint(cc.p(0, 0.5))
list:setPosition(150, cellSize.height / 2 + 3)
bgSprite:addChild(list, 1)

for _, v in ipairs(rewards) do
    local card = createRewardNode(v)
    list:pushBackCustomItem(card)
end
end

local listview = ui.newListView({
direction   = "vertical",
viewSize    = viewSize,
itemSize    = cellSize,
cellHandler = cellHandler,
margin      = 10,
})
listview:reloadData(self.model.rewards)
listview:align(display.LEFT_BOTTOM, 40, 10)

-- 置于顶端
listview:forceDoLayout()
listview:jumpToTop()

bgSprite:addChild(listview)
end

-- 领取宝箱的方法
function TimedRecruitLayer:showRewardLayer()
    local rewardView = nil
    local rewardList = {}
    local drawReward = nil
    for i, v in ipairs(self.rewardList) do
        if v.needCredit >= self.needCredit then
            rewardList = clone(v)
            break
        end
    end
    rewardView = rewardList.creditReward

    local layer = require("Task.TaskRewardPreviewLayer").new({
    rewards  = AnalysisStrResList(rewardView),
    status   = self.drawStatus,
    score    = self.needCredit,
    callback = function(score)
    self:requestCreditReward(score)
end,
})
self.params.parent:addChild(layer)
self._rewardLayer = layer
end

-- 宝箱显示效果
function TimedRecruitLayer:setBtnStatus(content)
    local model = self.model
    local handler = self.handler
    -- 积分领取
    -- 抖动效果
    local rotateLeft = cc.RotateTo:create(0.1, -7.5)
    local rotateRight= cc.RotateTo:create(0.1, 7.5)
    local act = cc.Sequence:create(
    rotateLeft,rotateRight,rotateLeft,rotateRight,rotateLeft,
    cc.RotateTo:create(0.05, 0),cc.DelayTime:create(1.2))

    -- 判断积分是否可以领取
    -- 判断领取宝箱的个数是否大于积分宝箱表的个数
    local drawList = {} -- 领取的积分宝箱的个数
    local tempList = string.split(content["DrawCreditRewards"], ",")
    for i,v in pairs(tempList) do
        table.insert(drawList, tonumber(v))
    end
    if #drawList >= TimedRecruitCreditrewardRelation.items_count / 2 then
        self.myCredit = nil
    else
    self.myCredit = content["MyCredit"]
end
-- 读取积分奖励表
self.rewardList = {}
for i, v in ipairs(TimedRecruitCreditrewardRelation.items) do
    if v.activityEnumID == self.ActivityEnumId then
        table.insert(self.rewardList, v)
    end
end

local isCanDraw = false -- 宝箱是否显示领取效果
self.needCredit = nil -- 领取宝箱需要达到的积分或者祝福值
self.drawStatus = nil -- 宝箱的状态，是否可领取
self.isShowReward = nil -- 是否要强制显示宝箱
self.isBless = false  -- 是否处于祝福值的状态
self.bless = content["BlessNum"]
self.blessChance = content["BlessR"]

-- 领取宝箱数小于积分宝箱表的个数
if #drawList < #self.rewardList then
    if #drawList == 0 then -- 一个宝箱都未领取
        self.needCredit = self.rewardList[1].needCredit
        if content["MyCredit"] >= self.rewardList[1].needCredit then
            isCanDraw = true
        end
        -- 判断积分已经达到领取的最大值
        if content["MyCredit"] >= self.rewardList[#self.rewardList].needCredit then
            self.isShowReward = true
        end
    else
    if #drawList ~= #self.rewardList then
        for i, v in ipairs(self.rewardList) do
            if drawList[#drawList] == v.needCredit then
                if content["MyCredit"] >= self.rewardList[i + 1].needCredit then
                    isCanDraw = true
                end
                self.needCredit = self.rewardList[i + 1].needCredit
                if content["MyCredit"] >= self.rewardList[#self.rewardList].needCredit then
                    self.isShowReward = true
                end
                break
            end
        end
    end
end
if self.needCredit ~= nil then
    print("self.needCredit = ",self.needCredit)
    handler.needCredit(self.needCredit)
    -- self.integral:setString(string.format(TR("积分达到%d\n可领取宝箱"), self.needCredit))
    if isCanDraw == true then
        self.rewardBtn:removeAllChildren()
        self.rewardBtn:runAction(cc.RepeatForever:create(act))
        self.rewardEffect = ui.newEffect({
        parent     = self.rewardBtn,
        effectName = "effect_ui_meirihuodong",
        position   = cc.p(45, 42),
        loop       = true,
        })
        self.rewardEffect:setAnchorPoint(cc.p(0.5, 0.5))
        self.drawStatus = 1
    else
    self.drawStatus = 0
    self.rewardBtn:removeAllChildren()
    self.rewardBtn:stopAllActions()
end
end
else
self.isShowReward = false
local timeModel = TimedRecruitModel.items
if self.rewardDesc ~= nil then
    self.rewardDesc:removeFromParent(true)
    self.rewardDesc = nil
    self.rewardBtn:removeFromParent()
end
self.blessIntro:setVisible(true)
local blessShow = content["BlessNum"] * 100 * timeModel[content["ActivityEnumId"]].blessOddsR
if blessShow < 0.1 then
    blessShow = 0.1
end
self.belssR:setString(string.format(TR("%.1f%%的概率可招得神将"), blessShow))
self.blessNum:setString(string.format(TR("许愿值:%s/%s"), math.floor(content["BlessNum"] * content["BlessR"]), timeModel[content["ActivityEnumId"]].blessNumMax))
end

-- 是否显示宝箱奖励
if self.isShowReward == true then
    self:showRewardLayer()
end

end

-- 刷新界面数据
function TimedRecruitLayer:refreshData(content)
    local saved = nil
    local model = self.model
    local handler = self.handler

    local nowTime = NetworkResData:getCurrentTime()

    -- local cache = CacheData:get("TimedRecruitLayer.refreshData" .. self.params.enumId)
    -- if not cache then
    --     cache = {}
    -- end

    -- 配置枚举ID
    if content["ActivityEnumId"] then
        -- cache["ActivityEnumId"] = content["ActivityEnumId"]
        self.ActivityEnumId = content["ActivityEnumId"]
    end

    -- 排名
    saved = model.rank
    model.rank = content["MyRank"]
    handler.rank(model.rank, saved)

    -- cache["MyRank"] = content["MyRank"]

    -- 积分
    saved = model.credit
    model.credit = content["MyCredit"]
    handler.credit(model.credit, saved)

    -- cache["MyCredit"] = content["MyCredit"]

    -- 免费倒计时
    -- saved = model.time
    -- model.time = content["CooledTime"] - nowTime
    -- handler.time(model.time, saved)

    -- cache["CooledTime"] = content["CooledTime"]

    -- 必出次数
    saved = model.count
    model.count = content["OutputHighHeroIntervalNum"]
    handler.set_count(model.count, saved)

    -- cache["OutputHighHeroIntervalNum"] = content["OutputHighHeroIntervalNum"]

    -- 积分排名
    if content["RankList"] then
        saved = model.list
        model.list = content["RankList"]
        handler.rank_list(model.list, saved)

        -- cache["RankList"] = content["RankList"]
    end

    -- 积分领取
    saved = model.obtainStatus
    model.obtainStatus = content["DrawStatus"]
    -- self.handler.obtainStatus(model.obtainStatus, saved)

    -- cache["DrawStatus"] = content["DrawStatus"]

    -- if content["ActivityEnumId"] then
    --     cache["ActivityEnumId"] = content["ActivityEnumId"]
    -- end

    if content["EndTime"] then
        if content["EndTime"] then
            -- 设置倒计时
            if self.scheID ~= nil then
                cc.Director:getInstance():getScheduler():unscheduleScriptEntry(self.scheID)
                self.scheID = nil
            end
            self:setActivityTime(content["EndTime"])
            self:setRemainTime(content["CooledTime"])
            self.scheID = cc.Director:getInstance():getScheduler():scheduleScriptFunc(function()
            self:setActivityTime(content["EndTime"])
            self:setRemainTime(content["CooledTime"])
        end, 1, false)
    end
end

-- if content["DrawGoldHero"] then
--     cache["DrawGoldHero"] = content["DrawGoldHero"]
-- end

-- CacheData:set("TimedRecruitLayer.refreshData" .. self.params.enumId, cache, 0)

-- ------------- 判断是否有未领取的神将选择包 -------------
-- if content["DrawGoldHero"] and content["DrawGoldHero"] == 0 then
--     local function show()
--         local activityId = cache["ActivityEnumId"]
--         local config = TimedRecruitModel.items[activityId]
--         local layer = require("TimedActivity.TimedRecruitChoiceBoxLayer").new({
--             outid = config.goldHeroModelID,
--             selectedCallback = function(layer, selectedID)
--                 self:requestDrawGoldHero(selectedID)
--                 layer:removeFromParent(true)
--             end,
--         })
--         self.params.parent:addChild(layer)
--     end

--     if self.lastRequestTimes == 10 then
--         local time = 0
--         self:scheduleUpdateWithPriorityLua(function(t)
--             time = time + t
--             if self._running_result == false or time > 5 then
--                 self:unscheduleUpdate()
--                 show()
--             end
--         end, 1)
--     else
--         show()
--     end
-- end
end


-- 请求基本信息
function TimedRecruitLayer:requestSync()
    if self.sender.data[self.activityId] then
        self:handleSync(true, self.sender.data[self.activityId])
    else
    self.params.parent:newRequest({
    module   = "TimedRecruitInfo",
    method   = "GetTimedRecruitInfo",
    callback = self.handleSync,
    context  = self,
    })
end
end

function TimedRecruitLayer:handleSync(ok, content)
    if not ok then return end
        self.sender.data[self.activityId] = content
        local saved = nil
        local model = self.model
        local handler = self.handler

        local activityId = content["ActivityEnumId"]
        self.activityEnumId = content["ActivityEnumId"]
        local config = TimedRecruitModel.items[activityId]

        -- 积分奖励需要的积分
        model.needCredit = config.needCredit
        -- if self.rewardDesc then
        --     handler.needCredit(model.needCredit)
        -- end

        -- 积分奖励内容
        model.creditReward = AnalysisStrResList(config.creditReward)

        -- 招募花费
        saved = model.cost
        model.cost = config["recruitPrice"]
        handler.cost(model.cost, saved)

        -- 奖励列表
        local configlist = TimedRecruitRankrewardModel.items[activityId]
        local dataset = {}
        for _, v in pairs(configlist) do
            for _, w in pairs(v) do
                table.insert(dataset, w)
            end
        end
        table.sort(dataset, function(_a, _b)
        return _a["rankMin"] < _b["rankMin"]
    end)
    model.rewards = dataset  -- 保存列表

    require("Config.GoodsModel")
    local outChoiceBoxModel = GoodsModel.items[config.goldHeroModelID]
    if outChoiceBoxModel and outChoiceBoxModel.goodsOutputOddsCode then
        -- 产吹学员包含哪些
        require("Config.GoodsOutputRelation")
        local outgoods = GoodsOutputRelation.items[outChoiceBoxModel.goodsOutputOddsCode]
        if outgoods and #outgoods > 0 then
            local heros = {}

            for _, v in ipairs(outgoods) do
                table.insert(heros, {
                resourcetypeSub = v.outputTypeID,
                modelId = v.outputModelID,
                count = v.outputNum,
                })
            end

            handler.show_heros(heros, saved) -- 创建学员
        end

        -- 规则
        local rules = {}
        -- table.insert(rules, string.format(TR("1.活动期间每次抽取都有概率获得{6A6B06}%s{000000},%s"), outChoiceBoxModel.name, outChoiceBoxModel.intro))
        table.insert(rules, string.format(TR("1.活动期间每次抽取都有概率获得 [%s] ,%s"), outChoiceBoxModel.name, outChoiceBoxModel.intro))
        table.insert(rules, string.format(TR("2.每次抽取都可以获得10点积分,%s积分可领取积分宝箱"), config.needCredit))
        table.insert(rules, string.format(TR("3.活动结束根据积分排名前20的玩家也会获得 [%s] "), outChoiceBoxModel.name))

        self._rules = rules--table.concat(rules, "\n\n")
    end

    -- 活动结束时间
    -- local nowTime = NetworkResData:getCurrentTime()
    -- local endTime = content["EndTime"]
    -- if endTime > nowTime then
    --     saved = model.duration
    --     model.duration = endTime - nowTime
    --     handler.show_duration(model.duration, saved)
    -- end

    -- 刷新数据
    self:refreshData(content)
    self:setBtnStatus(content)

    if content["DrawGoldHero"] and content["DrawGoldHero"] == 0 then
        local activityId = content["ActivityEnumId"]
        local config = TimedRecruitModel.items[activityId]
        local layer = require("TimedActivity.TimedRecruitChoiceBoxLayer").new({
        outid = config.goldHeroModelID,
        recruit = type,
        data = self.sender.data[self.activityId],
        callBack = function(recruit)
        self:requestRecruit(recruit)
    end,
    })
    self.sender:addChild(layer)
end
end

-- 请求招募一次
function TimedRecruitLayer:requestRecruit(type)
    if self.isShowReward == true then
        ui.showFlashView(TR("请先领取宝箱后再进行抽取"))
    else
    local needDiamond = nil
    if type == 3 then
        needDiamond = TimedRecruitModel.items[self.activityEnumId].recruitPrice
    elseif type == 30 then
    needDiamond = TimedRecruitModel.items[self.activityEnumId].recruitPrice * 10
end
if type > 1 then
    if Ctrl.isItemEnough({type= ResourcetypeSub.eDiamond, count= needDiamond}) then
        self.lastRequestTimes = times or 1
        self.params.parent:newRequest({
        module   = "TimedRecruitInfo",
        method   = "Recruit",
        data     = {type},
        callback = self.handleRecruit,
        context  = self,
        })
    end
else
self.lastRequestTimes = times or 1
self.params.parent:newRequest({
module   = "TimedRecruitInfo",
method   = "Recruit",
data     = {type},
callback = self.handleRecruit,
context  = self,
})
end
end
end

function TimedRecruitLayer:handleRecruit(ok, content, type)
    if not ok then return end

        self.params.updateHandler()
        self.params.bubbleHandler()

        -- 是否有奖励
        self.sender.data[self.activityId] = content["RecruitInfo"]
        local hasRwards = false
        for _, v in pairs(content.BaseGetGameResourceList or {}) do
            if v.Hero then
                hasRwards = true
                break
            end
        end

        if hasRwards then
            local recruitType = type
            -- if type == 1 then
            --     recruitType = nil
            -- end
            Ctrl.showRewardList(
            content,
            function(type)
            self:requestRecruit(type)
        end,
        nil,
        self.sender.data[self.activityId],
        self.ActivityEnumId
        )
    else
    -- 显示神将页面
    local activityId = self.ActivityEnumId
    local config = TimedRecruitModel.items[activityId]
    local layer = require("TimedActivity.TimedRecruitChoiceBoxLayer").new({
    outid = config.goldHeroModelID,
    recruit = type,
    data = self.sender.data[self.activityId],
    callBack = function(recruit)
    self:requestRecruit(recruit)
end,
})
display.getRunningScene():addChild(layer)
end

self:refreshData(content["RecruitInfo"])
self:setBtnStatus(content["RecruitInfo"])
end

-- 请求领取积分奖励
function TimedRecruitLayer:requestCreditReward(credit)
    LoadingWait:begin(self)
    HttpRequest("TimedRecruitInfo", "DrawCreditReward", {credit}, function(result)
    LoadingWait:ends()
    if result and result.Status == 0 then
        self:handleCreditReward(true, result.Value, credit)
    end
end)
end

function TimedRecruitLayer:handleCreditReward(ok, content, credit)
    if not ok then return end
        local model = self.model
        local handler = self.handler
        self.model.obtainStatus = 2
        -- self.handler.obtainStatus(2)

        --更新积分和宝箱状态
        if self.sender.data[self.activityId].DrawCreditRewards == "" then
            self.sender.data[self.activityId].DrawCreditRewards = self.sender.data[self.activityId].DrawCreditRewards .. tostring(credit)
        else
        self.sender.data[self.activityId].DrawCreditRewards = self.sender.data[self.activityId].DrawCreditRewards .. "," .. tostring(credit)
    end
    self.params.updateHandler()
    self.params.bubbleHandler()

    if self._rewardLayer then
        self._rewardLayer:removeFromParent()
        self._rewardLayer = nil
    end

    if self.rewardBtn ~= nil then
        self.rewardBtn:stopAllActions()
        for i, v in pairs(self.rewardBtn:getChildren()) do
            v:removeFromParent(true)
        end
    end

    -- 宝箱动画
    local rotateLeft = cc.RotateTo:create(0.1, -7.5)
    local rotateRight= cc.RotateTo:create(0.1, 7.5)
    local act = cc.Sequence:create(
    rotateLeft,rotateRight,rotateLeft,rotateRight,rotateLeft,
    cc.RotateTo:create(0.05, 0),cc.DelayTime:create(1.2))
    -- 判断积分是否达到最大值
    local isCanDraw = false
    if credit ~= self.rewardList[#self.rewardList].needCredit then
        for i, v in ipairs(self.rewardList) do
            if credit == v.needCredit then
                if self.myCredit < self.rewardList[i + 1].needCredit then
                    isCanDraw = false
                else
                isCanDraw = true
            end
            self.needCredit = self.rewardList[i + 1].needCredit
            if self.myCredit >= self.rewardList[#self.rewardList].needCredit then
                self.isShowReward = true
            end
            break
        end
    end
else
self.needCredit = nil
end

-- 显示宝箱积分或者不显示宝箱
if self.needCredit ~= nil then
    handler.needCredit(self.needCredit)
    if isCanDraw == true then
        self.rewardBtn:removeAllChildren()
        self.rewardBtn:runAction(cc.RepeatForever:create(act))
        self.rewardEffect = ui.newEffect({
        parent     = self.rewardBtn,
        effectName = "effect_ui_meirihuodong",
        position   = cc.p(45, 42),
        loop       = true,
        })
        self.rewardEffect:setAnchorPoint(cc.p(0.5, 0.5))
        self.drawStatus = 1
    else
    self.rewardBtn:removeAllChildren()
    self.rewardBtn:stopAllActions()
    self.drawStatus = 0
end
else
self.isShowReward = false
local timeModel = TimedRecruitModel.items
if self.rewardDesc then
    self.rewardDesc:removeFromParent(true)
    self.rewardDesc = nil
    self.rewardBtn:removeFromParent()
end
self.blessIntro:setVisible(true)
-- 设置进度球
self.bless = content["BlessNum"]
self.blessChance = content["BlessR"]
--更新数据
self.sender.data[self.activityId].BlessNum  = self.bless
self.sender.data[self.activityId].BlessR = self.blessChance
local blessShow = self.bless * 100 * timeModel[self.ActivityEnumId].blessOddsR
if blessShow < 0.1 then
    blessShow = 0.1
end
self.belssR:setString(string.format(TR("%.1f%%的概率可招得神将"), blessShow))
self.blessNum:setString(string.format(TR("许愿值:%s/%s"), math.floor(self.bless * self.blessChance), timeModel[self.ActivityEnumId].blessNumMax))
end

-- 是否显示宝箱奖励
if self.isShowReward == true then
    self:showRewardLayer()
end

-- local cache = CacheData:get("TimedRecruitLayer.refreshData" .. self.params.enumId)
-- cache["DrawStatus"] = 2
-- self:refreshData(cache)

-- Ctrl.showRewardList(content)
ShowRewardGoods(content.BaseGetGameResourceList)
end

--- 请求领取抽到的神将选择包
function TimedRecruitLayer:requestDrawGoldHero(heroID)
    self.params.parent:newRequest({
    module   = "TimedRecruitInfo",
    method   = "DrawGoldHero",
    data     = {heroID},
    callback = self.handleDrawGoldHero,
    context  = self,
    })
end

function TimedRecruitLayer:handleDrawGoldHero(ok, content)
    if not ok then return end

        local cache = CacheData:get("TimedRecruitLayer.refreshData" .. self.params.enumId)
        if not cache then
            Ctrl.showRewardList(content)
            return self:requestSync()
        end

        self.params.updateHandler()
        self.params.bubbleHandler()

        cache["DrawGoldHero"] = 1
        self:refreshData(cache)

        Ctrl.showRewardList(content, function()
        self:requestRecruit(true, self.lastRequestTimes)
    end)
end

return TimedRecruitLayer
