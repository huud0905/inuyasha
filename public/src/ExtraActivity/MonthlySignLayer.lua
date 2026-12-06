--[[
    filename: MonthlySignLayer.lua
    description: 月签到页面
    date: 2015.07.27

    author: 杨科
    email:  h3rvgo@gmail.com
-- ]]

local Ctrl = require("Common.Ctrl")


local MonthlySignLayer = class("MonthlySignLayer", function(params)
    return ui.newSprite(params.background)
end)

local REWADSTATUS = {
    unactive = 0, -- 不可领取
    active   = 1, -- 可领取
    done     = 2, -- 已领取
}

function MonthlySignLayer:ctor(params)
    self.params = params

    local date = NetworkResData:getServerData()
    -- 初始化数据
    self.mData = {
        month      = date.month,
        sign_count = 0,
    }
    -- 函数
    self.mHandler = {}

    self:createUI(params)

    -- 距离第二天还有多少秒
    local nextDaySeconds = 60 * 60 * (23 - date.hour) + 60 * (59 - date.min) + (60 - date.sec)
    self:runAction(cc.Sequence:create(
        cc.DelayTime:create(nextDaySeconds + 1),
        cc.CallFunc:create(function()
            -- 到了第二天重新请求数据
            self:requestSignInfo()
        end)
    ))

    self:requestSignInfo()
end


function MonthlySignLayer:createUI(params)
    local container = self
    local containerSize = self:getContentSize()

    -- 标题"QUÀ ĐIỂM DANH THÁNG X" (jchd_51.jpg 974x567: title text spans x=260..675)
    local titleSprite = ui.newLabel{
        text        = "",
        font        = _FONT_PANGWA,
        size        = 62,
        color       = ColorList.ccGold,
        needOutLine = true,
        x           = 685,
        y           = containerSize.height - 54,
    }
    titleSprite:setAnchorPoint(cc.p(0, 0.5))
    container:addChild(titleSprite)

    -- 使用此函数设置标题上的月份
    self.mHandler.set_month = function(month)
        self.mData.month = month
        titleSprite:setString(tostring(month))
    end
    self.mHandler.set_month(self.mData.month)


    -- 本月签到次数
    local totalSignCountLabel = ui.newLabel{
        text       = "{ffffff}",
        needShadow = true,
        size       = 28,
        x          = containerSize.width - 50,
        y          = containerSize.height - 130,
    }
    totalSignCountLabel:setAnchorPoint(cc.p(1, 0))
    container:addChild(totalSignCountLabel)

    -- 使用此函数设置本月签到次数
    self.mHandler.set_sign_count = function(cnt)
        self.mData.sign_count = cnt
        totalSignCountLabel:setString(string.format(TR("本月累计签到{00FF00}%s{FFFFFF}次"), cnt))
    end
    self.mHandler.set_sign_count(0)

    local drawTips = ui.newLabel{
        text       = TR("点击物品即可领取"),
        needShadow = true,
        size       = 28,
        x          = 40,
        y          = containerSize.height - 130,
    }
    drawTips:setAnchorPoint(cc.p(0, 0))
    container:addChild(drawTips)

    -- 设置可领奖数量
    self.mHandler.set_can_draw_count = function(cnt)
        self.mData.can_draw_cnt = cnt
        drawTips:setVisible(cnt > 0)
    end

    local listSize = cc.size(950, 393)
    local listView = self:createListView(listSize)
    listView:setAnchorPoint(cc.p(0, 0))
    listView:setPosition(12, 30)
    container:addChild(listView)

    -- 使用此函数加载奖励
    self.mHandler.reload_rewards = function(rewards)
        self:do_reloadRewards(listView, rewards)
    end
end


-- 创建listview
function MonthlySignLayer:createListView(listSize)
    local list = ccui.ListView:create()
    list:setDirection(ccui.ScrollViewDir.vertical)
    list:setBounceEnabled(true)
    list:setContentSize(listSize)

    return list
end


-- 加载某月份奖励奖励
function MonthlySignLayer:do_reloadRewards(listView, rewards)
    -- 使用此函数设置奖励状态
    local function setRewardStatus(index, status)
        local v = rewards[index]
        if not v or not v.card or tolua.isnull(v.card) then
            return
        end

        if status ~= REWADSTATUS.unactive
            and status ~= REWADSTATUS.active
            and status ~= REWADSTATUS.done
            then
            return
        end

        v.CanDraw = status
        v.card:stopAllActions()
        v.bgFrame:removeAllChildren(true)

        -- 已领取则至灰
        v.card:setGray(status == REWADSTATUS.done)

        local shareTextureCache = cc.Director:getInstance():getTextureCache()
        if status == REWADSTATUS.unactive then  -- 不可领取
            if v.doneTag then  -- 可领取标识
                v.doneTag:removeFromParent()
                v.doneTag = nil
            end
        elseif status == REWADSTATUS.active then  -- 可领取
            local selecteCurl = ui.newSprite("jchd_54.png")
            local bgFrameSize = v.bgFrame:getContentSize()
            selecteCurl:setAnchorPoint(cc.p(0.5, 0.5))
            selecteCurl:setPosition(bgFrameSize.width / 2, bgFrameSize.height / 2)
            v.bgFrame:addChild(selecteCurl)
            v.card:runAction(cc.RepeatForever:create(
                cc.Sequence:create(
                    cc.ScaleTo:create(0.5, 1.1),
                    cc.ScaleTo:create(0.5, 1)
                )
            ))
            if v.doneTag then  -- 可领取标识
                v.doneTag:removeFromParent()
                v.doneTag = nil
            end
        elseif status == REWADSTATUS.done then  -- 已领取
            if not v.doneTag then  -- 已领取标识
                v.doneTag = ui.newSprite("jchd_52.png")
                v.doneTag:setPosition(75, 10)
                v.card:addChild(v.doneTag, 10)
            end
        end
    end

    -- 已签到次数
    local sign_count = 0
    -- 可领奖数量
    local can_draw_count = 0

    -- 清空listview
    listView:removeAllItems()
    local listWidth = listView:getContentSize().width

    local cntOfRow = 7  -- 每行显示数量
    local currentListItem
    local cardWidth = (listWidth - 40) / cntOfRow
    local xPos = cardWidth / 2 + 20
    for i, v in ipairs(rewards) do
        if v.CanDraw == REWADSTATUS.done then
            -- 已领取则签到次数+1
            sign_count = sign_count + 1
        end

        if i % cntOfRow == 1 then
            -- 本行第一个
            currentListItem = ccui.Widget:create()
            currentListItem:setContentSize(cc.size(listWidth, 140))
            listView:pushBackCustomItem(currentListItem)

            xPos = cardWidth / 2 + 20
        end

        -- 每个cardnode底图
        local bgFrame = ui.newSprite("jchd_55.png")
        bgFrame:setPosition(xPos, 68)
        currentListItem:addChild(bgFrame)

        -- 创建卡牌
        local cardData
        if v["ResourceList"] and v["ResourceList"] ~= "" then
            cardData = AnalysisStrResList(v["ResourceList"])[1]
        end
        local cardNode = require("Common.CardNode").new({
            superHeroNeedEffect = false,
            isBigCard           = false,
            isTouchEnabled      = true,
            --nameNeedShadow =  true,
            onClickCallback     = function()
                for chk = 1, i - 1 do
                    if rewards[chk] and rewards[chk].CanDraw == REWADSTATUS.active then
                        return ui.showFlashView{parent = self, text = TR("请先领取最前面的奖励")}
                    end
                end
                if v.CanDraw == REWADSTATUS.active then
                    -- 可领取
                    self:requestSign(v.Id, function()
                        v.CanDraw = REWADSTATUS.done
                        setRewardStatus(i, v.CanDraw)

                        -- 签到次数+1
                        sign_count = sign_count + 1
                        -- 设置显示的签到次数
                        self.mHandler.set_sign_count(sign_count)

                        -- 可领奖次数-1
                        can_draw_count = can_draw_count - 1
                        -- 设置可领奖数量
                        self.mHandler.set_can_draw_count(can_draw_count)

                        -- 刷新外面小红点
                        self.params.bubbleHandler()
                    end)
                elseif v.CanDraw == REWADSTATUS.done then
                    -- 已领取
                else
                    if cardData then
                        -- 不可领取
                        Ctrl.showItemInfo{
                            type = cardData.resourcetypeSub,
                            id   = cardData.modelId,
                        }
                    else
                        ui.showFlashView{parent = self, text = TR("当天的奖励迷路了~") }
                    end
                end
            end,
        })
        currentListItem:addChild(cardNode)
        cardNode:setPosition(xPos, 80)

        if cardData then
            cardNode:setCardData({
                resourceTypeSub = cardData.resourcetypeSub,
                modelId         = cardData.modelId,
                num             = cardData.count,
                cardShowAttrs   = {CardShowAttr.eBorder, CardShowAttr.eName, CardShowAttr.eNum},
            })
        else
            cardNode:setEmpty({}, "c_92.png")
        end

        -- VipN双倍
        if v.NeedVip and v.NeedVip >= 0 and v.Multiple > 1 then
            if v.Multiple == 2 then
                -- 双倍标识
                local doubleTag = ui.newSprite("jchd_53.png")
                doubleTag:setPosition(38, 80)
                doubleTag:setScaleX(0.9)
                cardNode:addChild(doubleTag)

                local label = ui.newLabel{
                    text        =  string.upper(convertVipToSVip(v.NeedVip)),
                    color       = ColorList.ccGold,
                    font        = _FONT_PANGWA,
                    size        = 18,
                    x           = 50,
                    y           = 24,
                    needOutLine = true,
                }
                label:setScaleX(0.7)
                label:setRotation(-20)
                label:setAnchorPoint(cc.p(1, 0.5))
                doubleTag:addChild(label)
            else
                local label = ui.newLabel{
                    text        = string.format(TR("会员%s{FF3020}%s倍"), v.NeedVip, v.Multiple),
                    color       = ColorList.ccGold,
                    font        = _FONT_PANGWA,
                    size        = 18,
                    x           = 38,
                    y           = 80,
                    needOutLine = true,
                }
                label:setScaleX(0.7)
                label:setRotation(-18)
                label:setAnchorPoint(cc.p(0.5, 0.5))
                cardNode:addChild(label)
            end
        end

        -- 保存卡牌
        v.card = cardNode
        -- 保存底图
        v.bgFrame = bgFrame

        -- 设置状态
        setRewardStatus(i, v.CanDraw)

        if v.CanDraw == REWADSTATUS.active then
            can_draw_count = can_draw_count + 1
        end

        xPos = xPos + cardWidth
    end

    -- 设置显示的签到次数
    self.mHandler.set_sign_count(sign_count)
    -- 设置可领奖数量
    self.mHandler.set_can_draw_count(can_draw_count)
end


--------------------------------------------------------
-- 请求基本信息
function MonthlySignLayer:requestSignInfo()
    LoadingWait:begin(self)
    HttpRequest("MonthSignInfo", "GetInfo", nil, function(ret)
        LoadingWait:ends()
        if ret and ret.Status then
            table.sort(ret.Value, function(a, b)
                return a.Id < b.Id
            end)
            self.mHandler.reload_rewards(ret.Value)
        end
    end)
end

-- 请求领取奖励
function MonthlySignLayer:requestSign(dayId, callback)
    LoadingWait:begin(self)
    HttpRequest("MonthSignInfo", "DrawReward", {dayId}, function(ret)
        LoadingWait:ends()
        if ret and ret.Status == 0 then
            Ctrl.showRewardList(ret.Value)
            local running = display.getRunningScene()
            if running and type(running.refreshPlayerAttrs) == "function" then
            pcall(function() running:refreshPlayerAttrs() end)
            end
            local _ = callback and callback()
        end
    end)
end


return MonthlySignLayer
