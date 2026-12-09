--[[
-- 文件名：LimittedTimedRecruitLayer.lua
-- 描述：限时招募模块
-- 创建人：zhangwei
-- 创建时间：2014.10.08
--]]

require("Config.TimedRecruitModel")
require("Config.TimedRecruitRankrewardModel")

local EquipmentCommon = require("Equipment.EquipmentCommon")
local Ctrl = require("Common.Ctrl")
local CacheData = require("Common.PlayerCacheData")

local LimittedTimedRecruitLayer = class("LimittedTimedRecruitLayer", function(params)
    local layer = CCNodeExtend.extend(require("Common.ModalColorLayer").new({
        bgImage         = "xshd_104.jpg",
        showPlayerAttrs = {ResourcetypeSub.eGold, ResourcetypeSub.eDiamond},
    }))

    layer:setNodeEventEnabled(true)
    return layer
end)

local timeTextColor = cc.c3b(90, 230, 230)

function LimittedTimedRecruitLayer:ctor(params)
    self.mSelectedEnumId = params and params.activityEnumId or nil
    self.mSelectedActivityItem = params and params.activityItem or nil
    self.handler = {}
    self.model = {
        config       = nil,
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

    self:loadActivityData()

    self:createBgUI()
    self:initUI()

    self.mBaseData = {}

    self:requestSync()
end

function LimittedTimedRecruitLayer:loadActivityData( ... )
     self.activityId = ModuleSub.eTimedRecruit

    local activityInfo = NetworkResData:getTimedActivityOpenInfo(true, true)
    local recruitList = activityInfo and activityInfo[ModuleSub.eTimedRecruit] or {}
    local v = self.mSelectedActivityItem
    if not v and self.mSelectedEnumId then
    for _, item in pairs(recruitList) do
    local eid = (item.ExtraInfo and tonumber(item.ExtraInfo.ActivityEnumId)) or tonumber(item.ActivityId)
    if eid == tonumber(self.mSelectedEnumId) then
    v = item
    break
    end
    end
    end
    if not v then
    local _, firstV = next(recruitList)
    v = firstV
    end
    v = v or {
    ActivityId = self.mSelectedEnumId or 81,
    Name = TR("限时神将"),
    ExtraInfo = { ActivityEnumId = self.mSelectedEnumId or 81 },
    EndDate = 0,
    Xssx = 1,
    }
    local resolvedEnumId = (v.ExtraInfo and tonumber(v.ExtraInfo.ActivityEnumId)) or tonumber(self.mSelectedEnumId) or tonumber(v.ActivityId) or 81
    self.activityEnumId = resolvedEnumId
    self.ActivityEnumId = resolvedEnumId
        
    self.mActivityInfo = {
        id              = ModuleSub.eTimedRecruit,
        enumId          = v.ActivityId,
        name            = v.Name,
        extraInfo       = v.ExtraInfo or { ActivityEnumId = resolvedEnumId },
        endDate         = v.EndDate,
        order           = v.Xssx,
        player          = NetworkResData:getPlayerInfo(),
        parent          = self:getParent(),

        updateHandler   = function ( ... )
            self:refreshPlayerAttrs()
        end,
        rechargeHandler = function ( ... )
            game.replaceScene(require("Store.RechargeScene").new())
        end,
    }
end

function LimittedTimedRecruitLayer:onExit( ... )
    if self.scheID ~= nil then
        cc.Director:getInstance():getScheduler():unscheduleScriptEntry(self.scheID)
        self.scheID = nil
    end
end

function LimittedTimedRecruitLayer:createBgUI( ... )
    local titleBgSprite = ui.newScale9Sprite("xshd_35.png")
    titleBgSprite:setContentSize(cc.size(1050,60))
    titleBgSprite:setPosition(cc.p(self.mBgSize.width / 2,self.mBgSize.height - 35))
    self.mBgSprite:addChild(titleBgSprite)

    local titleLabel = ui.newLabel({
        text            = TR("限时神将"),
        color           = ColorList.ccGold,
        size            = 30,
        needOutLine     = true,
        font            = _FONT_PANGWA,
    })
    titleLabel:setPosition(cc.p(self.mBgSize.width / 2,self.mBgSize.height - 35))
    self.mBgSprite:addChild(titleLabel)

    for k,v in pairs(self.mPlayerAttrNodes) do
        if not tolua.isnull(v.sprite) then
            v.sprite:setPositionY(self.mBgSize.height - 35)
        end
    end
end

function LimittedTimedRecruitLayer:initUI()
    local parent = self.mBgSprite
    local parentSize = cc.size(self.mBgSize.width,self.mBgSize.height * 0.85)

    local model = self.model
    local handler = self.handler

     -- 活动时间小圆点
    local timeSpot = ui.newSprite("jchd_4.png")
    timeSpot:align(display.LEFT_CENTER, parentSize.width - 185, parentSize.height - 25)
    parent:addChild(timeSpot)

    local timeLabel = ui.newLabel({
        text        = TR("活动倒计时"),
        needOutLine = true,
        font        = _FONT_PANGWA,
        size        = 25,
        color       = ColorList.ccGold,
    })
    timeLabel:align(display.LEFT_CENTER, parentSize.width - 160, parentSize.height - 25)
    parent:addChild(timeLabel)

    -- 黑色底图
    local timeSprite = ui.newScale9Sprite("jchd_5.png")
    timeSprite:setContentSize(cc.size(190, 36))
    timeSprite:align(display.LEFT_CENTER, parentSize.width - 200, parentSize.height - 70)
    parent:addChild(timeSprite)

    self.activityTimeValue = ui.newLabel({
        text  = formatTime(model.time),
        font  = _FONT_PANGWA,
        color = timeTextColor,
        size  = 25,
    })
    self.activityTimeValue:align(display.LEFT_BOTTOM, 14, 3)
    timeSprite:addChild(self.activityTimeValue)

    -- 规则按钮
    local ruleBtn = ui.newButton{
        normalImage = "zh_4.png",
        position    = cc.p(parentSize.width - 110, parentSize.height - 150),
        clickAction = function()
            ui.showRole(self._rules)
        end,
    }
    parent:addChild(ruleBtn)

    -- 奖励预览按钮
    local normalImage
    if self.mActivityInfo.extraInfo.ActivityEnumId == 81 then
        normalImage = "xshd_59.png"
    elseif self.mActivityInfo.extraInfo.ActivityEnumId == 82 then
        normalImage = "xshd_60.png"
    elseif self.mActivityInfo.extraInfo.ActivityEnumId == 83 then
        normalImage = "xshd_116.png"
    else
      normalImage = "dwdh_11.png"
    end

    local rewardsBtn = ui.newButton({
        normalImage = normalImage,
        position    = cc.p(parentSize.width - 110, parentSize.height - 250),
        clickAction = function()
            self:showRewardsView()
        end
    })
    parent:addChild(rewardsBtn)

    local rankBtn = ui.newButton({
        normalImage = "c_50037.png",
        position    = cc.p(parentSize.width - 110,parentSize.height - 350),
        scale       = 0.8,
        clickAction = function ( ... )
            table.sort(self.model.list,function ( l,r )
                return l.Rank < r.Rank
            end)

            local strList = {}
            for i,v in ipairs(self.model.list) do
                local str = string.format("%d.%s,%s:%d",v.Rank,v.PlayerName,TR("积分"),v.Credit)
                table.insert(strList,str)
            end

            ui.createVertScrollView("c_50039.png",function ( parent )
                ui.createVertListView(strList,parent)
            end)
        end
    })
    parent:addChild(rankBtn)

    local rankInfo = ccui.Scale9Sprite:create("jchd_5.png")
    rankInfo:setContentSize(cc.size(210, 36))
    rankInfo:setAnchorPoint(cc.p(0.5, 0.5))
    rankInfo:setPosition(parentSize.width - 110, 125)
    self.mBgSprite:addChild(rankInfo)

    local rankValue = ui.newLabel({
        text        = string.format(TR("我的排名:%d"),model.rank),
        size        = 18,
        color       = ColorList.ccGold,
        font        = _FONT_PANGWA,
        needOutLine = true,
    })
    rankValue:align(display.LEFT_CENTER, 5, 18)
    rankInfo:addChild(rankValue)

    handler.rank = function(to, from)
        if to <= 0 then
            rankValue:setString(string.format(TR("我的排名:%s"),TR("暂无")))
        else
            rankValue:setString(string.format(TR("我的排名:%d"),to))
        end
    end

    local creditValue = ui.newLabel({
        text        = string.format(TR("积分:%d"),model.credit),
        size        = 18,
        color       = ColorList.ccGold,
        font        = _FONT_PANGWA,
        needOutLine = true,
    })
    creditValue:align(display.RIGHT_CENTER, 195, 18)
    rankInfo:addChild(creditValue)

    handler.credit = function(to, from)
        creditValue:setString(string.format(TR("积分:%d"),to))
    end

    ------------- 祝福值相关显示 ----------------
    -- 显示祝福值
    self.blessIntro = ccui.Scale9Sprite:create("jchd_5.png")
    self.blessIntro:setContentSize(cc.size(210, 36))
    self.blessIntro:setAnchorPoint(cc.p(0.5, 0.5))
    self.blessIntro:setPosition(parentSize.width - 110, 85)
    self.mBgSprite:addChild(self.blessIntro)
    self.blessIntro:setVisible(false)

    -- 显示祝福值
    self.blessNum = ui.newLabel({
        text = string.format(TR("许愿值:500/500")),
        color = ColorList.ccGold,
        size = 18,
        font = _FONT_PANGWA,
        needOutLine = true,
    })
    self.blessNum:setAnchorPoint(cc.p(0.5, 0.5))
    self.blessNum:setPosition(cc.p(105, 18))
    self.blessIntro:addChild(self.blessNum)

    self.belssR = ui.newLabel({
        text = TR("0%的概率可获得神将"),
        color = ColorList.ccGold,
        size = 20,
        font = _FONT_PANGWA,
        needOutLine = true,
        dimensions = cc.size(175,0)
    })
    self.belssR:setPosition(cc.p(105, -28))
    self.blessIntro:addChild(self.belssR)

    ------------- 领取积分奖励需要的积分 ------------
    self.rewardDesc = ui.newLabel({
        text        = string.format(TR("积分达到%d\n可领取宝箱"), self.model.needCredit),
        font        = _FONT_PANGWA,
        needOutLine = true,
        size        = 20,
    })
    self.rewardDesc:align(display.LEFT_BOTTOM, parentSize.width - 215, 20)
    self.mBgSprite:addChild(self.rewardDesc)

    handler.needCredit = function(credit)
        self.rewardDesc:setString(string.format(TR("积分达到%d\n可领取宝箱"), credit))
    end
    ---------------------------------------------

    --------------- 积分宝箱 --------------------
    self.rewardBtn = ui.newButton({
        normalImage = self.model.obtainStatus == 2 and "c_103.png" or "c_105.png",
        clickAction = function()
            self:showRewardLayer()
        end,
    })
    self.rewardBtn:setPosition(parentSize.width - 60, 50)
    self.mBgSprite:addChild(self.rewardBtn)
    -----------------------------------------

    -------------------------------
    local outputLabel = ui.newLabel({
        text        = string.format(TR("再购买%d次必送橙将"), model.count),
        font        = _FONT_PANGWA,
        size        = 24,
        needOutLine = true,
    })
    outputLabel:setPosition(parentSize.width * 0.41, 130)
    self.mBgSprite:addChild(outputLabel, 2)

    handler.set_count = function(to, from)
        local text
        if to > 0 then
            text = string.format(TR("再购买%d次必送橙将"), to)
        else
            text = TR("本次必送橙将")
        end
        outputLabel:setString(text)
    end
    -------------------------------

     -- 充值按钮
    local rechargeBtn = ui.newButton({
        normalImage = "c_77.png",
        text        = TR("立即充值"),
        clickAction = function()
            self.mActivityInfo.rechargeHandler()
        end
    })
    rechargeBtn:setPosition(parentSize.width * 0.15, 45)
    self.mBgSprite:addChild(rechargeBtn, 1)

    ------------------ 免费招募 ------------------
    -- 倒计时
    self.timeValue = ui.newLabel({
        text        = string.format(TR("马上购买")),
        size        = 24,
        font        = _FONT_PANGWA,
        color       = cc.c3b(0, 200, 60),
        needOutLine = true,
    })
    self.timeValue:setPosition(parentSize.width * 0.41, 90)
    self.mBgSprite:addChild(self.timeValue)

    -- 免招募按钮
    local recruitBtn = ui.newButton({
        normalImage = "c_76.png",
        text        = TR("免费购买"),
        clickAction = function(sender, event)
            if self.model.time <= 0 then
                self:requestRecruit(1)
            else
                ui.showFlashView(TR("时间没到"))
            end
        end,
    })
    recruitBtn:setPosition(parentSize.width * 0.41, 45)
    self.mBgSprite:addChild(recruitBtn)
    -----------------------------------

    ------------- 钻石招募 -------------
    local scoreDescLabel = ui.newLabel({
        text        = TR("积分达到500,才能进入排行"),
        size        = 20,
        font        = _FONT_PANGWA,
        color       = ColorList.ccGreen,
        needOutLine = true,
    })
    scoreDescLabel:setPosition(cc.p(parentSize.width * 0.67, 130))
    self.mBgSprite:addChild(scoreDescLabel)

    local costLabel = ui.newLabel({
        text        = string.format("{%s}#00FF00%d", GetPlayerAttrImage(ResourcetypeSub.eDiamond), tonumber(model.cost) or 280),
        font        = _FONT_PANGWA,
        needOutLine = true,
        size        = 26,
    })
    costLabel:setAnchorPoint(cc.p(0.5, 0.5))
    costLabel:setPosition(cc.p(parentSize.width * 0.67, 90))
    self.mBgSprite:addChild(costLabel)

    handler.cost = function(to, from)
        costLabel:setString(string.format("{%s}#00FF00%d", GetPlayerAttrImage(ResourcetypeSub.eDiamond), tonumber(to) or 280))
    end

    local batchBtn = ui.newButton({
        normalImage = "c_76.png",
        text        = TR("购 买"),
        clickAction = function(sender, event)
            self:addChild(require("Store.BatchRecruitLayer").new{
                title        = TR("限时神将"),
                typeOnce     = 3,
                typeTen      = 30,
                outBestCount = self.model.count,
                from         = "限时", -- 此字段程序内部用，无需TR
                oneceConsume = {
                    resourcetypeSub = ResourcetypeSub.eDiamond,
                    modelId         = 0,
                    count           = self.model.cost,
                },
                tenConsume   = {
                    resourcetypeSub = ResourcetypeSub.eDiamond,
                    modelId         = 0,
                    count           = (self.model.cost == 280) and 2680 or (self.model.cost * 10),
                },
                callback     = function(type)
                    self:requestRecruit(type)
                end,
            })
        end,
    })
    batchBtn:setPosition(parentSize.width * 0.67, 45)
    self.mBgSprite:addChild(batchBtn)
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
function LimittedTimedRecruitLayer:setActivityTime(activityTime)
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
            self.activityTimeValue:setString(string.format(TR("%02d:%02d:%02d"), hour2, minute2, second2))
        end
    else

    end
end

-- 设置倒计时时间
--[[
params:
    remainTime: 免费招募时间
]]--
function LimittedTimedRecruitLayer:setRemainTime(remainTime)
    -- 设置免费招募时间
    local curTime1 = remainTime - math.floor(NetworkResData:getCurrentTime())
    self.model.time = curTime1
    if curTime1 > 0 then
        -- 计算时间
        local absseconds = math.abs(curTime1)
        local second1 = math.floor(absseconds % 60)
        local minute1 = math.floor(absseconds / 60 % 60)
        local hour1 = math.floor(absseconds / 60 / 60)
        self.timeValue:setString(string.format(TR("%02d:%02d:%02d"), hour1, minute1, second1))
    else
        self.timeValue:setString(TR("马上购买"))
    end
end

function LimittedTimedRecruitLayer:newFigureNode(dataset)
    local parentSize = self.mBgSize
    local posY = 150

    local createInfo3 = {
        [1] = {point = cc.p(self.mBgSize.width * 0.15, posY),bg = "xshd_95.png"},
        [2] = {point = cc.p(self.mBgSize.width * 0.41, posY),bg = "xshd_96.png"},
        [3] = {point = cc.p(self.mBgSize.width * 0.67, posY),bg = "xshd_97.png"},
    }

    local createInfo2 = {
        [1] = {point = cc.p(self.mBgSize.width * 0.22, posY),bg = "xshd_95.png"},
        [2] = {point = cc.p(self.mBgSize.width * 0.60, posY),bg = "xshd_96.png"},
    }

    local createInfo = {}
    if #dataset == 2 then
        createInfo = createInfo2
    else
        createInfo = createInfo3
    end

    local node = cc.Node:create()
    self.mBgSprite:addChild(node)

    local clipSize = cc.size(920,self.mBgSize.height * 0.87)
    local clippingNode = ccui.Layout:create()
    clippingNode:setContentSize(clipSize)
    clippingNode:setClippingEnabled(true)
    node:addChild(clippingNode)
    
    for i,v in ipairs(createInfo) do
        if dataset[i] then
            local bgSprite = ccui.ImageView:create(v.bg)
            bgSprite:setAnchorPoint(cc.p(0.5,0))
            bgSprite:setPosition(cc.p(v.point.x,v.point.y + clipSize.height))
            clippingNode:addChild(bgSprite)

            bgSprite:setTouchEnabled(true)
            bgSprite:addTouchEventListener(function ( pSender,eventType )
                if eventType ~= ccui.TouchEventType.ended then
                    return
                end
                Ctrl.showItemInfo({
                    type = ResourcetypeSub.eHero,
                    id   = dataset[i].modelId,
                })
            end)

            local picName = dataset[i].pic
            if not picName or picName == "" then
            local fallbackPics = {
            [12011004] = "xshd_100",
            [12012005] = "xshd_98",
            [12013005] = "xshd_99",
            [12011002] = "xshd_101",
            [12012004] = "xshd_103",
            [12013003] = "xshd_102",
            [12015023] = "xshd_114",
            [12015022] = "xshd_115",
            [12011003] = "xshd_117",
            [12012003] = "xshd_118",
            [12013004] = "xshd_119",
            }
            picName = fallbackPics[dataset[i].modelId]
            end
            local hasBannerFile = false
            if picName and picName ~= "" then
            local fu = cc.FileUtils and cc.FileUtils:getInstance()
            if fu and fu.isFileExist then
            hasBannerFile = fu:isFileExist(picName .. ".png")
            else
            hasBannerFile = true
            end
            end
            if hasBannerFile then
            local heroSprite = ui.newSprite(picName..".png")
            heroSprite:setPosition(cc.p(bgSprite:getContentSize().width / 2,bgSprite:getContentSize().height / 2))
            bgSprite:addChild(heroSprite)
elseif dataset[i].modelId and figure and figure.createFigure then
local bgSize = bgSprite:getContentSize()
local clipCard = ccui.Layout:create()
clipCard:setContentSize(bgSize)
clipCard:setClippingEnabled(true)
bgSprite:addChild(clipCard)
figure.createFigure({
heroModelID = dataset[i].modelId,
parent      = clipCard,
position    = cc.p(bgSize.width / 2, bgSize.height * 0.16),
scale       = 0.52,
})
require("Config.HeroModel")
local hModel = HeroModel and HeroModel.items and HeroModel.items[dataset[i].modelId]
if hModel and hModel.name then
local nameBg = ui.newScale9Sprite("jchd_5.png")
nameBg:setContentSize(cc.size(math.min(bgSize.width - 14, 196), 34))
nameBg:setPosition(cc.p(bgSize.width / 2, 28))
bgSprite:addChild(nameBg, 5)
local nameLabel = ui.newLabel({
text        = hModel.name,
size        = 22,
color       = ColorList.ccGold,
font        = _FONT_PANGWA,
needOutLine = true,
})
nameLabel:setPosition(cc.p(bgSize.width / 2, 28))
bgSprite:addChild(nameLabel, 6)
end
end

            bgSprite:runAction(cc.Sequence:create(cc.DelayTime:create(0.1 * i),cc.EaseIn:create(cc.MoveTo:create(0.15,v.point),1)))
        end
    end
    return node
end

-- 显示奖励预览
function LimittedTimedRecruitLayer:showRewardsView(parent)
    if not self.model.rewards or #self.model.rewards == 0 then
        return
    end

    local function DIYCallback( bgSprite,bgSize )
        local viewSize = cc.size(bgSize.width * 0.9, bgSize.height * 0.9)
        local cellSize = cc.size(viewSize.width,viewSize.height * 0.33)
        
        local function createRewardNode(v)
            local item = ccui.Widget:create()
            item:setContentSize(cc.size(130,cellSize.height))

            local v = clone(v)
            local card = createCardNode({
                cardShowAttrs   = {
                    CardShowAttr.eBorder,
                    CardShowAttr.eName,
                    CardShowAttr.eLevel,
                    CardShowAttr.eDebris,
                    CardShowAttr.eNum},
                num             = v.count,
                isTouch         = true,
                resourceTypeSub = v.resourcetypeSub or v.resourceTypeSub,
                modelId         = v.modelId,
            })
            card:setPosition(cc.p(65,cellSize.height / 2 + 10))
            item:addChild(card)

            return item
        end

        local function cellHandler(parent, index, model)
            local rankMin = model.rankMin
            local rankMax = model.rankMax
            local rewards = AnalysisStrResList(model.resourceList)
        
            local icon = ui.newSprite("c_138.png")
            icon:setScale(0.7)
            icon:setPosition(75, cellSize.height / 2 + 10)
            parent:addChild(icon)

            local fmt = (rankMax == rankMin and "%s" or "%s~%s")
            local label = ui.newLabel{
                text        = string.format(fmt, rankMin, rankMax),
                color       = ColorList.ccGold,
                font        = _FONT_PANGWA,
                size        = 35,
                align       = display.CENTER,
                needOutLine = true,
            }
            label:setPosition(cc.p(65,cellSize.height / 2 + 10))
            parent:addChild(label)

            local lineSprite = ui.newSprite("c_19.png")
            lineSprite:setPosition(cellSize.width / 2,3)
            lineSprite:setScale(0.9)
            parent:addChild(lineSprite)
            
            local itemsMarigin = 0
            local list
            if #rewards > 3 then
                -- 奖励
                list = ccui.ListView:create()
                list:setBounceEnabled(true)
                list:setDirection(ccui.ScrollViewDir.horizontal)
            else
                list = cc.Node:create()
                local cnt = 0
                function list:pushBackCustomItem(item)
                    local itemSize = item:getContentSize()
                    item:setPosition(itemSize.width / 2 + (itemSize.width + itemsMarigin) * cnt, cellSize.height / 2)
                    list:addChild(item)
                    cnt = cnt + 1
                end
            end
    
            list:setContentSize(cc.size(420, cellSize.height))
            list:setAnchorPoint(cc.p(0, 0.5))
            list:setPosition(140, cellSize.height / 2)
            parent:addChild(list, 1)
    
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
        listview:align(display.LEFT_BOTTOM, 50, 10)
    
        -- 置于顶端
        listview:forceDoLayout()
        listview:jumpToTop()
    
        bgSprite:addChild(listview)
    end

    local layer = require("Common.CommonPopLRLayer").new({
        title = "xshd_106.png",
        DIYCallback = DIYCallback,
    })
    self:addChild(layer) 
end

-- 领取宝箱的方法
function LimittedTimedRecruitLayer:showRewardLayer()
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
    self:addChild(layer)
    self._rewardLayer = layer
end

-- 宝箱显示效果
function LimittedTimedRecruitLayer:setBtnStatus(content)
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
        if self.rewardDesc and not tolua.isnull(self.rewardDesc) and self.rewardDesc.removeFromParent then
            self.rewardDesc:removeFromParent(true)
            self.rewardDesc = nil
        end
        if self.rewardBtn and not tolua.isnull(self.rewardBtn) and self.rewardBtn.removeFromParent then
            self.rewardBtn:removeFromParent()
            self.rewardBtn = nil
        end
        self.blessIntro:setVisible(true)
        local blessShow = content["BlessNum"] * 100 * timeModel[content["ActivityEnumId"]].blessOddsR
        if blessShow < 0.1 then
            blessShow = 0.1
        end
        self.belssR:setString(string.format(TR("%.1f%%的概率可获得神将"), blessShow))
        self.blessNum:setString(string.format(TR("许愿值:%s/%s"), math.floor(content["BlessNum"] * content["BlessR"]), timeModel[content["ActivityEnumId"]].blessNumMax))
    end

    -- 是否显示宝箱奖励
    if self.isShowReward == true then
        --self:showRewardLayer()
    end
end

-- 刷新界面数据
function LimittedTimedRecruitLayer:refreshData(content)
    local saved = nil
    local model = self.model
    local handler = self.handler

    -- 配置枚举ID
    if content["ActivityEnumId"] then
        self.ActivityEnumId = content["ActivityEnumId"]
    end

    -- 排名
    saved = model.rank
    model.rank = content["MyRank"]
    handler.rank(model.rank, saved)

    -- 积分
    saved = model.credit
    model.credit = content["MyCredit"]
    handler.credit(model.credit, saved)

    -- 必出次数
    saved = model.count
    model.count = content["OutputHighHeroIntervalNum"]
    handler.set_count(model.count, saved)

    -- 积分排名
    if content["RankList"] then
        saved = model.list
        model.list = content["RankList"]
    end

    -- 积分领取
    saved = model.obtainStatus
    model.obtainStatus = content["DrawStatus"]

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
end


-- 请求基本信息
function LimittedTimedRecruitLayer:requestSync()
    local targetEnumId = self.activityEnumId or self.mSelectedEnumId or 81
    self:newRequest({
        module   = "TimedRecruitInfo",
        method   = "GetTimedRecruitInfo",
        data     = {targetEnumId},
        callback = self.handleSync,
        context  = self,
    })
end

function LimittedTimedRecruitLayer:handleSync(ok, content)
    if not ok then return end
    self.mBaseData = content

    local saved = nil
    local model = self.model
    local handler = self.handler

    local activityId = content["ActivityEnumId"]
    self.activityEnumId = content["ActivityEnumId"]
    local config = TimedRecruitModel.items[activityId]

    -- 限时招募的model 信息
    model.config = config

    -- 积分奖励需要的积分
    model.needCredit = config.needCredit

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
        --产吹学员包含哪些
        require("Config.GoodsOutputRelation")
        local outgoods = GoodsOutputRelation.items[outChoiceBoxModel.goodsOutputOddsCode]
        if outgoods and #outgoods > 0 then
            local heros = {}

            for _, v in ipairs(outgoods) do
                table.insert(heros, {
                    modelId         = v.outputModelID,
                    pic             = v.pic,
                })
            end
            handler.show_heros(heros, saved) -- 创建学员
        end

        -- 规则
        local rules = {}
        table.insert(rules, string.format(TR("1.活动期间每次购买都有概率获得 [%s] ,%s"), outChoiceBoxModel.name, outChoiceBoxModel.intro))
        table.insert(rules, string.format(TR("2.每次购买都可以获得10点积分,%s积分可领取积分宝箱"), config.needCredit))
        table.insert(rules,TR("3.积分达到500,才能进入排行哦~~"))
        table.insert(rules, string.format(TR("4.活动结束根据积分排名前20的玩家也会获得 [%s] "), outChoiceBoxModel.name))

        self._rules = rules
    end

    -- 刷新数据
    self:refreshData(content)
    self:setBtnStatus(content)

    if content["DrawGoldHero"] and content["DrawGoldHero"] == 0 then
        local activityId = content["ActivityEnumId"] or self.activityEnumId or self.mSelectedEnumId or 81
        local config = TimedRecruitModel.items[activityId]
        local layer = require("TimedActivity.TimedRecruitChoiceBoxLayer").new({
            outid          = config.goldHeroModelID,
            activityEnumId = activityId,
            recruit        = type,
            data           = self.mBaseData,
            callBack       = function(recruit)
                self:requestRecruit(recruit)
            end,
        })
        self:addChild(layer)
    end
end

-- 请求招募一次
function LimittedTimedRecruitLayer:requestRecruit(recruitType)
if type(recruitType) ~= "number" then
recruitType = self.lastRecruitType or 3
end
self.lastRecruitType = recruitType
    if self.isShowReward == true then
        ui.showFlashView(TR("请先领取宝箱后再进行购买"))
    else
        local actId = self.activityEnumId or self.ActivityEnumId or self.mSelectedEnumId or 81
        local recCfg = TimedRecruitModel and TimedRecruitModel.items and (TimedRecruitModel.items[actId] or TimedRecruitModel.items[81])
        local unitPrice = (recCfg and recCfg.recruitPrice) or 280
        local needDiamond = nil
        if recruitType == 3 then
        needDiamond = unitPrice
        elseif recruitType == 30 then
        needDiamond = (unitPrice == 280) and 2680 or (unitPrice * 10)
        end
        
        if recruitType > 1 then
            if Ctrl.isItemEnough({type= ResourcetypeSub.eDiamond, count= needDiamond}) then
                self.lastRequestTimes = times or 1
                self:newRequest({
                    module   = "TimedRecruitInfo",
                    method   = "Recruit",
                    data     = {recruitType, actId},
                    callback = self.handleRecruit,
                    context  = self,
                })
            end
        else
            self.lastRequestTimes = times or 1
            self:newRequest({
                module   = "TimedRecruitInfo",
                method   = "Recruit",
                data     = {recruitType, actId},
                callback = self.handleRecruit,
                context  = self,
            })
        end
    end
end

function LimittedTimedRecruitLayer:handleRecruit(ok, content, rType)
    if not ok then return end

    self.mActivityInfo.updateHandler()

    -- 是否有奖励
    self.mBaseData = content["RecruitInfo"]
    local hasRwards = false
    for _, v in pairs(content.BaseGetGameResourceList or {}) do
        if v.Hero then
            hasRwards = true
            break
        end
    end

    local triggeredGold = (content["DrawGoldHero"] == 0)
        or (content["RecruitInfo"] and content["RecruitInfo"]["DrawGoldHero"] == 0)

    if hasRwards then
        local recruitType = rType or self.lastRecruitType or 3
        Ctrl.showRewardList(
            content,
            function(nextType)
            self:requestRecruit(nextType or recruitType)
            end,
            nil,
            self.mBaseData,
            self.ActivityEnumId
        )
    end
    if triggeredGold or not hasRwards then
        -- 显示神将页面 (if 10x pull triggered Red Hero, show choice popup on top of the 9 companion heroes)
        local activityId = self.ActivityEnumId or self.activityEnumId or self.mSelectedEnumId or 81
        local config = TimedRecruitModel.items[activityId]
        local layer = require("TimedActivity.TimedRecruitChoiceBoxLayer").new({
            outid = config.goldHeroModelID,
            activityEnumId = activityId,
            recruit = rType or self.lastRecruitType or 3,
            data = self.mBaseData,
            callBack = function(recruit)
                self:requestRecruit(recruit or self.lastRecruitType or 3)
            end,
        })
        display.getRunningScene():addChild(layer, 999)
    end

    self:refreshData(content["RecruitInfo"])
    self:setBtnStatus(content["RecruitInfo"])
end

-- 请求领取积分奖励
function LimittedTimedRecruitLayer:requestCreditReward(credit)
    LoadingWait:begin(self)
    local actId = self.activityEnumId or self.ActivityEnumId or self.mSelectedEnumId or 81
    HttpRequest("TimedRecruitInfo", "DrawCreditReward", {credit, actId}, function(result)
        LoadingWait:ends()
        if result and result.Status == 0 then
            self:handleCreditReward(true, result.Value, credit)
        end
    end)
end

function LimittedTimedRecruitLayer:handleCreditReward(ok, content, credit)
    if not ok then return end
    local model = self.model
    local handler = self.handler
    self.model.obtainStatus = 2

    --更新积分和宝箱状态
    if self.mBaseData.DrawCreditRewards == "" then 
        self.mBaseData.DrawCreditRewards = self.mBaseData.DrawCreditRewards .. tostring(credit)
    else
        self.mBaseData.DrawCreditRewards = self.mBaseData.DrawCreditRewards .. "," .. tostring(credit)
    end
    self.mActivityInfo.updateHandler()

    if self._rewardLayer then
        self._rewardLayer:removeFromParent()
        self._rewardLayer = nil
    end

    if self.rewardBtn and not tolua.isnull(self.rewardBtn) and self.rewardBtn.stopAllActions then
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
        if self.rewardDesc and not tolua.isnull(self.rewardDesc) and self.rewardDesc.removeFromParent then
            self.rewardDesc:removeFromParent(true)
            self.rewardDesc = nil
        end
        if self.rewardBtn and not tolua.isnull(self.rewardBtn) and self.rewardBtn.removeFromParent then
            self.rewardBtn:removeFromParent()
            self.rewardBtn = nil
        end
        self.blessIntro:setVisible(true)
        -- 设置进度球
        self.bless = content["BlessNum"]
        self.blessChance = content["BlessR"]
        --更新数据
        self.mBaseData.BlessNum  = self.bless
        self.mBaseData.BlessR = self.blessChance
        local blessShow = self.bless * 100 * timeModel[self.ActivityEnumId].blessOddsR
        if blessShow < 0.1 then
            blessShow = 0.1
        end
        self.belssR:setString(string.format(TR("%.1f%%的概率可获得神将"), blessShow))
        self.blessNum:setString(string.format(TR("许愿值:%s/%s"), math.floor(self.bless * self.blessChance), timeModel[self.ActivityEnumId].blessNumMax))
    end

    -- 是否显示宝箱奖励
    if self.isShowReward == true then
        --self:showRewardLayer()
    end

    ShowRewardGoods(content.BaseGetGameResourceList)
end

--- 请求领取抽到的神将选择包
function LimittedTimedRecruitLayer:requestDrawGoldHero(heroID)
    self:newRequest({
        module   = "TimedRecruitInfo",
        method   = "DrawGoldHero",
        data     = {heroID},
        callback = self.handleDrawGoldHero,
        context  = self,
    })
end

function LimittedTimedRecruitLayer:handleDrawGoldHero(ok, content)
    if not ok then return end

    local cache = CacheData:get("LimittedTimedRecruitLayer.refreshData" .. self.mActivityInfo.enumId)
    if not cache then
        Ctrl.showRewardList(content)
        return self:requestSync()
    end

    self.mActivityInfo.updateHandler()

    cache["DrawGoldHero"] = 1
    self:refreshData(cache)

    Ctrl.showRewardList(content, function()
        self:requestRecruit(true, self.lastRequestTimes)
    end)
end

function LimittedTimedRecruitLayer:newRequest( config )
    LoadingWait:begin(self)
    HttpRequest(config.module, config.method, config.data, function(retVal)
        LoadingWait:ends()
        local args = {}
        if config.context then table.insert(args, config.context) end

        if retVal then
            if retVal.Status == 0 then
                table.insert(args, true)
                table.insert(args, retVal.Value)
            else
                table.insert(args, false)
                table.insert(args, retVal.Status)
            end

            config.callback(unpack(args))
        else
            print("[error] no response")
        end
    end)
end

return LimittedTimedRecruitLayer
