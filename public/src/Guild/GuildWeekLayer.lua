--[[
    文件名：GuildWeekLayer.lua
    描述：Nhiệm vụ hội hằng tuần
--]]

require("Data.Rule")

local GuildWeekLayer = class("GuildWeekLayer", function(params)
    local layer = CCLayerExtend.extend(require("Common.ModalColorLayer").new({
        bgImage        = "phb_7.jpg",
        needDealMargin = true,
        closeBtnImage  = "c_15.png",
    }))
    layer.mNodeRoot = layer.mBgSprite

    local function onNodeEvent(event)
        if "enter" == event then
            if layer.onEnter then
                layer:onEnter()
            end
        elseif "exit" == event then
            if layer.onExit then
                layer:onExit()
            end
        elseif ("enterTransitionFinish" == event) and (layer.onEnterTransitionFinish) then
            layer:onEnterTransitionFinish()
        end
    end
    layer:registerScriptHandler(onNodeEvent)
    return layer
end)

function GuildWeekLayer:ctor(params)
    self.mBgSize = self.mBgSprite:getContentSize()
    require("Common.HelpButton").beside(self.mCloseButton, "GuildWeekLayer")
    self.mData = nil
    self.mMainNode = nil
    self.mTimeLabel = nil
    self.mTimerSchedule = nil

    self:createTopUI()
    self:requestData()
end

-- Tạo thanh tiêu đề trên cùng (không có ô vàng và kim cương)
function GuildWeekLayer:createTopUI()
    local tempSprite = ui.newScale9Sprite("phb_6.png")
    tempSprite:setContentSize(cc.size(self.mBgSize.width, 66))
    tempSprite:setPosition(cc.p(self.mBgSize.width / 2, 607))
    self.mBgSprite:addChild(tempSprite)

    local tempLabel = ui.newLabel({
        text        = "Nhiệm Vụ Hội",
        font        = _FONT_PANGWA,
        size        = 40,
        color       = cc.c3b(255, 235, 160),
        needOutLine = true,
    })
    tempLabel:setPosition(cc.p(tempSprite:getContentSize().width / 2, 33))
    tempSprite:addChild(tempLabel)
end

function GuildWeekLayer:onEnter()
    self:startTimer()
end

function GuildWeekLayer:onExit()
    self:stopTimer()
end

-- Bắt đầu đếm ngược thời gian còn lại
function GuildWeekLayer:startTimer()
    self:stopTimer()
    self.mTimerSchedule = cc.Director:getInstance():getScheduler():scheduleScriptFunc(function(dt)
        if tolua.isnull(self) then return end
        self:updateTimer()
    end, 1.0, false)
end

-- Dừng đếm ngược
function GuildWeekLayer:stopTimer()
    if self.mTimerSchedule then
        cc.Director:getInstance():getScheduler():unscheduleScriptEntry(self.mTimerSchedule)
        self.mTimerSchedule = nil
    end
end

-- Cập nhật label đếm ngược mỗi giây
function GuildWeekLayer:updateTimer()
    if not self.mData or not self.mTimeLabel or tolua.isnull(self.mTimeLabel) then
        return
    end
    local endTime = tonumber(self.mData.EndTime) or 0
    local now = NetworkResData:getCurrentTime()
    local remain = math.max(0, endTime - now)
    self.mTimeLabel:setString("Còn " .. formatTime(remain))
end

-- Tải thông tin từ server
function GuildWeekLayer:requestData()
    LoadingWait:begin(self)
    HttpRequest("GuildWeek", "GetInfo", {}, function(ret)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if ret and ret.Status == 0 and ret.Value then
            self.mData = ret.Value
            self:refreshUI()
        end
    end)
end

-- Nhận phần thưởng mốc
function GuildWeekLayer:requestDraw(stepId)
    LoadingWait:begin(self)
    HttpRequest("GuildWeek", "Draw", {stepId}, function(ret)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if ret and ret.Status == 0 and ret.Value then
            if ret.Value.BaseGetGameResourceList and #ret.Value.BaseGetGameResourceList > 0 then
                ShowRewardGoods(ret.Value.BaseGetGameResourceList)
            end
            self:requestData()
        end
    end)
end

-- Vẽ lại toàn bộ giao diện
function GuildWeekLayer:refreshUI()
    if self.mMainNode then
        self.mMainNode:removeFromParent()
        self.mMainNode = nil
    end

    if not self.mData then return end

    local mainNode = cc.Node:create()
    self.mBgSprite:addChild(mainNode)
    self.mMainNode = mainNode

    local data = self.mData
    local total = tonumber(data.Total) or 0
    local my = tonumber(data.My) or 0
    local myToday = tonumber(data.MyToday) or 0
    local dayCap = tonumber(data.DayCap) or 0
    local needOwn = tonumber(data.NeedOwn) or 0
    local endTime = tonumber(data.EndTime) or 0
    local inTime = (data.InTime == true or data.InTime == 1 or data.InTime == "true")

    -- 1. Dòng thông tin tổng quan ở y = 548
    -- Bên trái (x = 40)
    local totalLabel = ui.newLabel({
        text        = "Hội góp: " .. NumberToBigUnit(total, 1) .. " điểm",
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(255, 225, 60),
        needOutLine = true,
    })
    totalLabel:setAnchorPoint(cc.p(0, 0.5))
    totalLabel:setPosition(cc.p(40, 548))
    mainNode:addChild(totalLabel)

    -- Ở giữa (x = 568)
    local myLabel = ui.newLabel({
        text        = string.format("Bạn góp: %s điểm (hôm nay %d/%d)", NumberToBigUnit(my, 1), myToday, dayCap),
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(255, 255, 255),
        needOutLine = true,
    })
    myLabel:setAnchorPoint(cc.p(0.5, 0.5))
    myLabel:setPosition(cc.p(568, 548))
    mainNode:addChild(myLabel)

    -- Bên phải (x = 1096, anchor right)
    local now = NetworkResData:getCurrentTime()
    local remain = math.max(0, endTime - now)
    local timeLabel = ui.newLabel({
        text        = "Còn " .. formatTime(remain),
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(0, 255, 255),
        needOutLine = true,
    })
    timeLabel:setAnchorPoint(cc.p(1, 0.5))
    timeLabel:setPosition(cc.p(1096, 548))
    mainNode:addChild(timeLabel)
    self.mTimeLabel = timeLabel

    -- 2. 4 thẻ mốc nhiệm vụ nằm ngang: x = 146 + (i - 1) * 281, y = 410, kích thước 262 x 235
    local steps = data.Steps or {}
    for i = 1, 4 do
        local stepData = steps[i]
        local cx = 146 + (i - 1) * 281
        local cy = 410
        
        local cardBg = ui.newScale9Sprite("ghboss_3.png")
        cardBg:setContentSize(cc.size(262, 235))
        cardBg:setPosition(cc.p(cx, cy))
        mainNode:addChild(cardBg)

        if stepData then
            local stepId = tonumber(stepData.Id) or i
            local need = tonumber(stepData.Need) or 0
            local status = tonumber(stepData.Status) or 0
            local rewardStr = stepData.Reward or ""

            -- Tiêu đề: Mốc X điểm
            local titleStr = "Mốc " .. NumberToBigUnit(need, 1) .. " điểm"
            local stepTitle = ui.newLabel({
                text        = titleStr,
                font        = _FONT_PANGWA,
                size        = 22,
                color       = cc.c3b(255, 225, 60),
                needOutLine = true,
            })
            stepTitle:setAnchorPoint(cc.p(0.5, 0.5))
            stepTitle:setPosition(cc.p(131, 205))
            cardBg:addChild(stepTitle)

            -- Tiến độ điểm hiện tại / mốc
            local curProgress = math.min(total, need)
            local progStr = NumberToBigUnit(curProgress, 1) .. " / " .. NumberToBigUnit(need, 1)
            local progLabel = ui.newLabel({
                text        = progStr,
                font        = _FONT_PANGWA,
                size        = 18,
                color       = cc.c3b(255, 255, 255),
                needOutLine = true,
            })
            progLabel:setAnchorPoint(cc.p(0.5, 0.5))
            progLabel:setPosition(cc.p(131, 175))
            cardBg:addChild(progLabel)

            -- Tối đa 3 thẻ phần thưởng
            local items = AnalysisStrResList(rewardStr) or {}
            local itemCount = math.min(#items, 3)
            local startX = 131 - ((itemCount - 1) * 80) / 2
            for j = 1, itemCount do
                local item = items[j]
                local cardNode = createCardNode({
                    resourceTypeSub = tonumber(item.resourcetypeSub) or 0,
                    modelId         = tonumber(item.modelId) or 0,
                    num             = tonumber(item.count) or 0,
                    cardShowAttrs   = {CardShowAttr.eBorder, CardShowAttr.eNum},
                    isTouch         = true,
                })
                cardNode:setScale(0.62)
                cardNode:setPosition(cc.p(startX + (j - 1) * 80, 110))
                cardBg:addChild(cardNode)
            end

            -- Trạng thái nút / label ở phía dưới (y = 38)
            if status == 1 then
                -- Nút Nhận quà
                local btn = ui.newButton({
                    normalImage = "c_7.png",
                    text        = "Nhận",
                    position    = cc.p(131, 38),
                    clickAction = function()
                        self:requestDraw(stepId)
                    end,
                })
                cardBg:addChild(btn)
            elseif status == 2 then
                -- Đã nhận
                local btn = ui.newButton({
                    normalImage = "c_134.png",
                    text        = "Đã Nhận",
                    position    = cc.p(131, 38),
                    clickAction = function() end,
                })
                cardBg:addChild(btn)
            else
                -- Hội đủ điểm mà mình chưa nhận được thì nói rõ vì sao
                local reason = "Hội chưa đủ điểm"
                if total >= need then
                    reason = inTime and string.format("Bạn cần góp %d điểm", needOwn) or "Tuần sau mới nhận được"
                end
                local noLabel = ui.newLabel({
                    text        = reason,
                    font        = _FONT_PANGWA,
                    size        = 18,
                    color       = cc.c3b(180, 180, 180),
                    needOutLine = true,
                })
                noLabel:setAnchorPoint(cc.p(0.5, 0.5))
                noLabel:setPosition(cc.p(131, 38))
                cardBg:addChild(noLabel)
            end
        end
    end

    -- 3. Khung dưới bên trái: Cách góp điểm (640 x 262 tại 345, 145)
    local leftBg = ui.newScale9Sprite("ghboss_3.png")
    leftBg:setContentSize(cc.size(640, 262))
    leftBg:setPosition(cc.p(345, 145))
    mainNode:addChild(leftBg)

    local leftTitle = ui.newLabel({
        text        = "Cách góp điểm",
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(255, 225, 60),
        needOutLine = true,
    })
    leftTitle:setAnchorPoint(cc.p(0.5, 0.5))
    leftTitle:setPosition(cc.p(320, 235))
    leftBg:addChild(leftTitle)

    local ways = data.Ways or {}
    local startWayY = 195
    for k, way in ipairs(ways) do
        local wayY = startWayY - (k - 1) * 32
        if wayY >= 20 then
            local wayName = tostring(way.Name or "")
            local pt = tonumber(way.Pt) or 0
            local maxVal = tonumber(way.Max) or 0
            local done = tonumber(way.Done) or 0

            local nameLabel = ui.newLabel({
                text        = wayName,
                font        = _FONT_PANGWA,
                size        = 18,
                color       = cc.c3b(255, 255, 255),
                needOutLine = true,
            })
            nameLabel:setAnchorPoint(cc.p(0, 0.5))
            nameLabel:setPosition(cc.p(24, wayY))
            leftBg:addChild(nameLabel)

            local ptLabel = ui.newLabel({
                text        = "+" .. pt .. " điểm",
                font        = _FONT_PANGWA,
                size        = 18,
                color       = cc.c3b(255, 225, 60),
                needOutLine = true,
            })
            ptLabel:setAnchorPoint(cc.p(0.5, 0.5))
            ptLabel:setPosition(cc.p(400, wayY))
            leftBg:addChild(ptLabel)

            local countColor = (done >= maxVal and maxVal > 0) and cc.c3b(0, 255, 0) or cc.c3b(255, 255, 255)
            local countLabel = ui.newLabel({
                text        = done .. "/" .. maxVal,
                font        = _FONT_PANGWA,
                size        = 18,
                color       = countColor,
                needOutLine = true,
            })
            countLabel:setAnchorPoint(cc.p(1, 0.5))
            countLabel:setPosition(cc.p(560, wayY))
            leftBg:addChild(countLabel)
        end
    end

    -- 4. Khung dưới bên phải: Góp nhiều nhất tuần này (440 x 262 tại 890, 145)
    local rightBg = ui.newScale9Sprite("ghboss_3.png")
    rightBg:setContentSize(cc.size(440, 262))
    rightBg:setPosition(cc.p(890, 145))
    mainNode:addChild(rightBg)

    local rightTitle = ui.newLabel({
        text        = "Góp nhiều nhất tuần này",
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(255, 225, 60),
        needOutLine = true,
    })
    rightTitle:setAnchorPoint(cc.p(0.5, 0.5))
    rightTitle:setPosition(cc.p(220, 235))
    rightBg:addChild(rightTitle)

    local topList = data.Top or {}
    if #topList == 0 then
        local emptyLabel = ui.newLabel({
            text        = "Chưa ai góp điểm",
            font        = _FONT_PANGWA,
            size        = 20,
            color       = cc.c3b(180, 180, 180),
            needOutLine = true,
        })
        emptyLabel:setAnchorPoint(cc.p(0.5, 0.5))
        emptyLabel:setPosition(cc.p(220, 120))
        rightBg:addChild(emptyLabel)
    else
        local listView = ccui.ListView:create()
        listView:setContentSize(cc.size(410, 200))
        listView:setPosition(cc.p(15, 10))
        listView:setDirection(ccui.ScrollViewDir.vertical)
        listView:setBounceEnabled(true)
        rightBg:addChild(listView)

        for rankIdx, topData in ipairs(topList) do
            local itemLayout = ccui.Layout:create()
            itemLayout:setContentSize(cc.size(410, 32))

            local rankStr = tostring(rankIdx)
            local rankLabel = ui.newLabel({
                text        = rankStr,
                font        = _FONT_PANGWA,
                size        = 18,
                color       = rankIdx <= 3 and cc.c3b(255, 225, 60) or cc.c3b(255, 255, 255),
                needOutLine = true,
            })
            rankLabel:setAnchorPoint(cc.p(0.5, 0.5))
            rankLabel:setPosition(cc.p(20, 16))
            itemLayout:addChild(rankLabel)

            local pName = tostring(topData.Name or "")
            local nameLabel = ui.newLabel({
                text        = pName,
                font        = _FONT_PANGWA,
                size        = 18,
                color       = cc.c3b(255, 255, 255),
                needOutLine = true,
            })
            nameLabel:setAnchorPoint(cc.p(0, 0.5))
            nameLabel:setPosition(cc.p(50, 16))
            itemLayout:addChild(nameLabel)

            local pPts = tonumber(topData.P) or 0
            local ptsLabel = ui.newLabel({
                text        = NumberToBigUnit(pPts, 1) .. " điểm",
                font        = _FONT_PANGWA,
                size        = 18,
                color       = cc.c3b(0, 255, 255),
                needOutLine = true,
            })
            ptsLabel:setAnchorPoint(cc.p(1, 0.5))
            ptsLabel:setPosition(cc.p(390, 16))
            itemLayout:addChild(ptsLabel)

            listView:pushBackCustomItem(itemLayout)
        end
    end

    -- 5. Ghi chú phía dưới panel ở (568, 12)
    local hintStr
    if not inTime then
        hintStr = "Bạn vào hội giữa tuần, tuần sau mới nhận được quà mốc"
    else
        local reqOwn = needOwn > 0 and needOwn or 100
        hintStr = string.format("Cần góp từ %s điểm trong tuần để nhận quà mốc", NumberToBigUnit(reqOwn, 1))
    end

    local hintLabel = ui.newLabel({
        text        = hintStr,
        font        = _FONT_PANGWA,
        size        = 16,
        color       = cc.c3b(255, 200, 120),
        needOutLine = true,
    })
    hintLabel:setAnchorPoint(cc.p(0.5, 0.5))
    hintLabel:setPosition(cc.p(568, 12))
    mainNode:addChild(hintLabel)
end

return GuildWeekLayer
