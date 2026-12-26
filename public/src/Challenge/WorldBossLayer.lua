--[[
    文件名：WorldBossLayer.lua
    描述：Đại Yêu Giáng Thế, boss chung của mọi máy chủ
--]]

require("Data.Rule")

local WorldBossLayer = class("WorldBossLayer", function( params )
    local layer
    layer = CCLayerExtend.extend(require("Common.ModalColorLayer").new({
            bgImage         = "phb_7.jpg",
            needDealMargin  = true,
            closeBtnImage   = "c_15.png",
        }))
    layer.mNodeRoot = layer.mBgSprite

    local function onNodeEvent(event)
        if "enter" == event then
            if layer.onEnter then
                layer:onEnter()
            end
        elseif ("enterTransitionFinish" == event) and (layer.onEnterTransitionFinish) then
            layer:onEnterTransitionFinish()
        elseif "exit" == event then
            if layer.mScheduleHandler then
                cc.Director:getInstance():getScheduler():unscheduleScriptEntry(layer.mScheduleHandler)
                layer.mScheduleHandler = nil
            end
        end
    end
    layer:registerScriptHandler(onNodeEvent)
    return layer
end)

function WorldBossLayer:ctor( params )
    self.mInfo = {}
    self.mFigureNode = nil
    self.mLastBossModelId = nil

    self:createTopUI()
    self:createButtons()
    self:createRightUI()

    self:requestInfo(true)
end

function WorldBossLayer:createTopUI( ... )
    self.mBgSize = self.mBgSprite:getContentSize()
    local tempSprite = ui.newScale9Sprite("phb_6.png")
    tempSprite:setContentSize(cc.size(self.mBgSize.width, 66))
    tempSprite:setPosition(cc.p(self.mBgSize.width / 2, 607))
    self.mBgSprite:addChild(tempSprite)

    local tempLabel = ui.newLabel({
        text        = TR("Đại Yêu Giáng Thế"),
        font        = _FONT_PANGWA,
        needOutLine = true,
        size        = 40,
    })
    tempLabel:setPosition(cc.p(self.mBgSize.width / 2, 33))
    tempSprite:addChild(tempLabel)

    local playerInfo = NetworkResData:getPlayerInfo()
    local coinNode = ui.createLabelWithBg({
        bgFilename  = getDaibiImage(ResourcetypeSub.eGold, 0),
        labelStr    = NumberToBigUnit(playerInfo.Gold),
        fontSize    = 24,
        fontName    = _FONT_PANGWA,
        offset      = 40,
    })
    coinNode:setPosition(cc.p(self.mBgSize.width * 0.8, 33))
    tempSprite:addChild(coinNode)

    local diamondNode = ui.createLabelWithBg({
        bgFilename  = getDaibiImage(ResourcetypeSub.eDiamond, 0),
        labelStr    = NumberToBigUnit(playerInfo.Diamond),
        fontSize    = 24,
        fontName    = _FONT_PANGWA,
        offset      = 40,
    })
    diamondNode:setPosition(cc.p(self.mBgSize.width * 0.65, 33))
    tempSprite:addChild(diamondNode)
    self.mDiamondNode = diamondNode
end

function WorldBossLayer:createButtons( ... )
    local buttonInfo = {
        [1] = {
            normalImage = "zh_4.png",
            position    = cc.p(70, 530),
            visible     = true,
            clickAction = function()
                if tolua.isnull(self) then return end
                ui.showRole({
                    TR("Mở 20:30 đến 21:00 thứ Tư, thứ Bảy, Chủ Nhật"),
                    TR("Từ cấp 27, mỗi buổi 5 trận"),
                    TR("Cả ba máy chủ cùng đánh một boss, máu trừ chung"),
                    TR("Boss chết vẫn đánh tiếp để đua hạng"),
                    TR("Cổ Vũ 200 Kim Cương tăng 20% sát thương cả buổi"),
                    TR("Quà gửi vào Khu Quà sau khi buổi kết thúc khoảng 5 phút"),
                })
            end
        },
        [2] = {
            normalImage = "ghboss_1.png",
            position    = cc.p(130, 75),
            visible     = true,
            clickAction = function()
                if tolua.isnull(self) then return end
                self:requestCheer()
            end,
        },
        [3] = {
            normalImage = "ghboss_2.png",
            position    = cc.p(450, 75),
            visible     = true,
            clickAction = function()
                if tolua.isnull(self) then return end
                self:requestFight()
            end,
        },
    }

    for i,v in ipairs(buttonInfo) do
        local button = ui.newButton(v)
        self.mNodeRoot:addChild(button)
    end

    self.mNameLabel = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 28,
        color       = cc.c3b(255, 215, 0),
        needOutLine = true,
    })
    self.mNameLabel:setAnchorPoint(cc.p(0.5, 0.5))
    self.mNameLabel:setPosition(cc.p(300, 548))
    self.mNodeRoot:addChild(self.mNameLabel, 5)

    self.mTimeLabel = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 22,
        needOutLine = true,
    })
    self.mTimeLabel:setAnchorPoint(cc.p(0.5, 0.5))
    self.mTimeLabel:setPosition(cc.p(300, 512))
    self.mNodeRoot:addChild(self.mTimeLabel, 5)

    local function updateTimeFunc()
        if tolua.isnull(self) then return end
        if not self.mInfo or not self.mInfo.Now then return end
        local now = NetworkResData:getCurrentTime()
        local isOpen = tonumber(self.mInfo.Open) == 1
        local endTime = tonumber(self.mInfo.EndTime) or 0
        local nextStart = tonumber(self.mInfo.NextStart) or 0

        if isOpen then
            local leftTime = endTime - now
            if leftTime < 0 then leftTime = 0 end
            if self.mTimeLabel then
                self.mTimeLabel:setString("Còn " .. formatTime(leftTime))
            end
        else
            -- Mở sẵn màn chờ tới giờ thì tự làm mới
            if nextStart > 0 and now > nextStart and not self.mAsking then
                self.mAsking = true
                self:requestInfo(true)
            end
            local dateInfo = os.date("*t", nextStart)
            if dateInfo then
                local str = string.format("Mở lúc 20:30 ngày %02d/%02d", dateInfo.day, dateInfo.month)
                if self.mTimeLabel then
                    self.mTimeLabel:setString(TR(str))
                end
            end
        end
    end
    schedule(self.mTimeLabel, updateTimeFunc, 1)
    self.updateTime = updateTimeFunc

    self.mHpTextLabel = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 20,
        needOutLine = true,
    })
    self.mHpTextLabel:setAnchorPoint(cc.p(0.5, 0.5))
    self.mHpTextLabel:setPosition(cc.p(300, 448))
    self.mNodeRoot:addChild(self.mHpTextLabel, 5)

    self.mFightLeftLabel = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 20,
        needOutLine = true,
    })
    self.mFightLeftLabel:setAnchorPoint(cc.p(0.5, 0.5))
    self.mFightLeftLabel:setPosition(cc.p(300, 100))
    self.mNodeRoot:addChild(self.mFightLeftLabel)

    self.mMyDamageLabel = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 20,
        needOutLine = true,
    })
    self.mMyDamageLabel:setAnchorPoint(cc.p(0.5, 0.5))
    self.mMyDamageLabel:setPosition(cc.p(300, 68))
    self.mNodeRoot:addChild(self.mMyDamageLabel)

    self.mMyRankLabel = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 20,
        needOutLine = true,
    })
    self.mMyRankLabel:setAnchorPoint(cc.p(0.5, 0.5))
    self.mMyRankLabel:setPosition(cc.p(300, 38))
    self.mNodeRoot:addChild(self.mMyRankLabel)
end

function WorldBossLayer:refreshLeft( ... )
    if tolua.isnull(self) then return end
    local info = self.mInfo or {}
    local bossModelId = tonumber(info.BossModelId) or 0
    local bossName = info.BossName or ""
    local isOpen = tonumber(info.Open) == 1
    local isDead = tonumber(info.Dead) == 1
    local hp = tonumber(info.Hp) or 0
    local left = math.max(0, hp - (tonumber(info.Total) or 0)) -- máu còn lại sau sát thương của mọi máy chủ
    local fightLeft = tonumber(info.FightLeft) or 0
    local maxFight = tonumber(info.MaxFight) or 5
    local myDamage = tonumber(info.MyDamage) or 0
    local myRank = tonumber(info.MyRank) or 0
    local myLocalRank = tonumber(info.MyLocalRank) or 0

    if bossModelId ~= self.mLastBossModelId then
        if self.mFigureNode then
            self.mFigureNode:removeFromParent()
            self.mFigureNode = nil
        end
        self.mLastBossModelId = bossModelId
        if bossModelId > 0 then
            local scaleVal = (bossModelId == 12015021) and 0.32 or 0.62
            self.mFigureNode = figure.createFigure({
                heroModelID = bossModelId,
                parent      = self.mNodeRoot,
                position    = cc.p(300, 165),
                scale       = scaleVal,
            })
        end
    end

    if self.mNameLabel then
        self.mNameLabel:setString(bossName)
    end
    if self.updateTime then self.updateTime() end
    if self.mDiamondNode and self.mDiamondNode.setString then
        self.mDiamondNode:setString(NumberToBigUnit(NetworkResData:getPlayerAttr(ResourcetypeSub.eDiamond)))
    end

    if self.mHpBarNode then
        self.mHpBarNode:removeFromParent()
        self.mHpBarNode = nil
    end

    if hp <= 0 then
        if self.mHpTextLabel then
            self.mHpTextLabel:setString(TR("Boss chưa xuất hiện"))
        end
    else
        if hp > 0 then
            self.mHpBarNode = require("Common.ProgressBar").new({
                bgImage     = "zdjs_12.png",
                barImage    = "zdjs_13.png",
                currValue   = left,
                maxValue    = hp,
                barType     = ProgressBarType.eHorizontal,
                needLabel   = true,
                percentView = true,
            })
            self.mHpBarNode:setPosition(cc.p(300, 478))
            self.mNodeRoot:addChild(self.mHpBarNode, 5)
        end

        if self.mHpTextLabel then
            if isDead then
                self.mHpTextLabel:setString(TR("Đã hạ boss! Vẫn đánh tiếp để đua hạng"))
            else
                self.mHpTextLabel:setString(string.format("Máu: %s / %s", NumberToBigUnit(left, 1), NumberToBigUnit(hp, 1)))
            end
        end
    end

    if self.mFightLeftLabel then
        self.mFightLeftLabel:setString(string.format("Lượt còn: %d/%d", fightLeft, maxFight))
    end

    if self.mMyDamageLabel then
        self.mMyDamageLabel:setString(string.format("Sát thương của bạn: %s", NumberToBigUnit(myDamage, 1)))
    end

    if self.mMyRankLabel then
        if myRank > 0 or myLocalRank > 0 then
            local rankStr = string.format("Hạng chung %d, máy chủ %d", myRank, myLocalRank)
            self.mMyRankLabel:setString(rankStr)
        else
            self.mMyRankLabel:setString(TR("Chưa có hạng"))
        end
    end
end

function WorldBossLayer:startBattle( data )
    if tolua.isnull(self) then return end
    local display = getBattleDisplayInfo(BattleType.eGuildBoss)
    require("ComBattle.BattleEntry"):startBattle({
        data     = data,
        skip     = display.skip,
        tuoguan  = display.tuoguan,
        skill    = display.skill,
        mapId    = ConfigFunc:getBattleNodeBgList(),
        callback = function(result, layer)
            local scene = cc.Director:getInstance():getRunningScene()
            if scene then
                scene:addChild(require("Adventure.BattleSettleLayer").new(result, BattleType.eGuildBoss, function(response)
                    local home = require("Home.HomeScene").new()
                    game.replaceScene(home)
                    home:addChild(require("Challenge.WorldBossLayer").new(), 100)
                end, {module = "WorldBoss"}), 255)
            end
        end
    })
end

function WorldBossLayer:requestInfo( showWait )
    if showWait then
        LoadingWait:begin(self)
    end
    HttpRequest("WorldBoss", "GetInfo", {}, function(ret)
        if showWait then LoadingWait:ends() end
        if tolua.isnull(self) then return end
        if ret and ret.Status == 0 and ret.Value then
            self.mInfo = ret.Value
            self.mAsking = nil
            self:refreshLeft()
            if showWait or self.mCurTag ~= 3 then self:refreshList() end

            local isOpen = tonumber(ret.Value.Open) == 1
            if isOpen and not self.mScheduleHandler then
                self.mScheduleHandler = cc.Director:getInstance():getScheduler():scheduleScriptFunc(function()
                    if tolua.isnull(self) then return end
                    self:requestInfo(false)
                end, 10, false)
            elseif not isOpen and self.mScheduleHandler then
                cc.Director:getInstance():getScheduler():unscheduleScriptEntry(self.mScheduleHandler)
                self.mScheduleHandler = nil
            end
        end
    end)
end

function WorldBossLayer:requestCheer( ... )
    if tolua.isnull(self) then return end
    local info = self.mInfo or {}
    local isOpen = tonumber(info.Open) == 1
    local cheered = tonumber(info.Cheered) == 1

    if cheered then
        ui.showFlashView({parent = self, text = TR("Bạn đã cổ vũ buổi này rồi")})
        return
    end

    if not isOpen then
        ui.showFlashView({parent = self, text = TR("Chưa tới giờ")})
        return
    end

    local cheerKC = tonumber(info.CheerKC) or 200
    local layer
    layer = require("Common.MessageBoxLayer").new({
        bgImage         = "c_43.png",
        title           = TR("提示"),
        leftBtnTitle    = TR("Đồng Ý"),
        rightBtnTitle   = TR("Thôi"),
        content         = string.format(TR("Cổ vũ tốn %d Kim Cương, tăng 20%% sát thương tới hết buổi. Cổ vũ nhé?"), cheerKC),
        leftBtnCallback = function()
            if tolua.isnull(self) then return end
            layer:removeFromParent()
            if NetworkResData:getPlayerAttr(ResourcetypeSub.eDiamond) < cheerKC then
                ShowBuyDiamondHint()
                return
            end
            LoadingWait:begin(self)
            HttpRequest("WorldBoss", "Cheer", {}, function(ret)
                LoadingWait:ends()
                if tolua.isnull(self) then return end
                if ret and ret.Status == 0 then
                    ui.showFlashView({parent = self, text = TR("Đã cổ vũ, sát thương +20%")})
                    self:requestInfo(true)
                end
            end)
        end,
        rightBtnCallback = function()
            if tolua.isnull(self) then return end
            layer:removeFromParent()
        end
    })
    self:addChild(layer)
end

function WorldBossLayer:requestFight( ... )
    if tolua.isnull(self) then return end
    local info = self.mInfo or {}
    local isOpen = tonumber(info.Open) == 1
    local fightLeft = tonumber(info.FightLeft) or 0

    if not isOpen then
        ui.showFlashView({parent = self, text = TR("Chưa tới giờ")})
        return
    end

    if fightLeft <= 0 then
        ui.showFlashView({parent = self, text = TR("Bạn đã dùng hết lượt của buổi này")})
        return
    end

    LoadingWait:begin(self)
    HttpRequest("WorldBoss", "GetFightInfo", {}, function(ret)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if ret and ret.Status == 0 and ret.Value then
            self:startBattle(ret.Value.FightInfo)
        end
    end)
end

function WorldBossLayer:createRightUI()
    if tolua.isnull(self) then return end
    local TabView = require("Common.TabView")

    local tabList = {
        { tag = 1, text = "Toàn Máy Chủ" },
        { tag = 2, text = "Máy Chủ Bạn" },
        { tag = 3, text = "Phần Thưởng" },
    }

    local tabListNode = TabView.new({
        normalImage    = "c_10.png",
        selectedImage  = "c_9.png",
        disabledImage  = "c_10.png",
        default        = self.mCurTag or 1,
        tabList        = tabList,
        tabMargin      = 10,
        tabPosition    = TabView.eTop,
        tabAlign       = TabView.eLeft,
        cellSize       = cc.size(0, 0),
        changedHandler = function(tag, index)
            if tolua.isnull(self) then return end
            self.mCurTag = tag
            self:refreshList()
        end
    })
    tabListNode:setPosition(cc.p(595, 490))
    self.mNodeRoot:addChild(tabListNode)

    local tempSprite = ui.newScale9Sprite("c_19.png")
    tempSprite:setAnchorPoint(cc.p(0, 0.5))
    tempSprite:setContentSize(cc.size(505, 7))
    tempSprite:setPosition(cc.p(595, 487))
    self.mNodeRoot:addChild(tempSprite, 5)

    local listViewBgSprite = ui.newScale9Sprite("ghboss_3.png")
    listViewBgSprite:setContentSize(cc.size(510, 460))
    listViewBgSprite:setPosition(cc.p(850, 255))
    self.mNodeRoot:addChild(listViewBgSprite)

    local listViewSize = cc.size(500, 410)
    self.mRankListView = ccui.ListView:create()
    self.mRankListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mRankListView:setBounceEnabled(true)
    self.mRankListView:setContentSize(listViewSize)
    self.mRankListView:setPosition(cc.p(600, 35))
    self.mNodeRoot:addChild(self.mRankListView)

    self.mCurTag = self.mCurTag or 1
    self:refreshList()
end

function WorldBossLayer:refreshList()
    if tolua.isnull(self) then return end
    if not self.mInfo or not self.mRankListView then return end
    self.mRankListView:removeAllItems()

    local playerName = ""
    local playerInfo = NetworkResData:getPlayerInfo()
    if playerInfo and playerInfo.PlayerName then
        playerName = playerInfo.PlayerName
    end

    local function createRowLayout(height)
        local layout = ccui.Layout:create()
        layout:setContentSize(cc.size(500, height))
        return layout
    end

    local function addLabel(layout, x, y, text, fontSize, color)
        local lbl = ui.newLabel({
            text = tostring(text or ""),
            font = _FONT_PANGWA,
            size = fontSize or 20,
            color = color,
            needOutLine = true,
        })
        lbl:setAnchorPoint(cc.p(0, 0.5))
        lbl:setPosition(cc.p(x, y))
        layout:addChild(lbl)
        return lbl
    end

    if self.mCurTag == 1 or self.mCurTag == 2 then
        local titleLayout = createRowLayout(30)
        local cols = {
            {x = 12,  text = "Hạng"},
            {x = 72,  text = "Cấp"},
            {x = 125, text = "Tên"},
            {x = 285, text = "Máy chủ"},
            {x = 385, text = "Sát thương"},
        }
        for _, col in ipairs(cols) do
            addLabel(titleLayout, col.x, 15, col.text, 22, cc.c3b(255, 230, 150))
        end
        self.mRankListView:pushBackCustomItem(titleLayout)

        local listData = (self.mCurTag == 1) and self.mInfo.Rank or self.mInfo.LocalRank
        if not listData or #listData == 0 then
            local emptyLayout = createRowLayout(60)
            addLabel(emptyLayout, 150, 30, "Chưa có ai đánh boss", 20)
            self.mRankListView:pushBackCustomItem(emptyLayout)
        else
            for _, data in ipairs(listData) do
                local rowLayout = createRowLayout(34)
                local isMe = (data.Name == playerName)
                local textColor = isMe and cc.c3b(255, 215, 0) or cc.c3b(255, 255, 255)

                local dmg = data.Damage or data.Score or 0
                local dmgStr = (type(dmg) == "string") and dmg or NumberToBigUnit(tonumber(dmg) or 0, 2)

                addLabel(rowLayout, 20,  20, data.Rank, 20, textColor)
                addLabel(rowLayout, 76,  20, data.Lv, 20, textColor)
                addLabel(rowLayout, 125, 17, data.Name, 20, textColor)
                addLabel(rowLayout, 308, 17, data.Zone or "", 20, textColor)
                addLabel(rowLayout, 385, 17, dmgStr, 20, textColor)

                self.mRankListView:pushBackCustomItem(rowLayout)
            end
        end

    elseif self.mCurTag == 3 then
        local rewardEntries = {}

        if self.mInfo.Gifts then
            if self.mInfo.Gifts.Join then
                table.insert(rewardEntries, {desc = "Tham gia", resStr = self.mInfo.Gifts.Join})
            end
            if self.mInfo.Gifts.Kill then
                table.insert(rewardEntries, {desc = "Hạ được boss, đánh từ 3 trận", resStr = self.mInfo.Gifts.Kill})
            end
            if self.mInfo.Gifts.Rank then
                for _, r in ipairs(self.mInfo.Gifts.Rank) do
                    local desc = ""
                    if r.From == r.To then
                        desc = "Hạng " .. tostring(r.From)
                    else
                        desc = "Hạng " .. tostring(r.From) .. " - " .. tostring(r.To)
                    end
                    table.insert(rewardEntries, {desc = desc, resStr = r.Reward})
                end
            end
            if self.mInfo.Gifts.Local then
                for _, r in ipairs(self.mInfo.Gifts.Local) do
                    local desc = ""
                    if r.From == r.To then
                        desc = "Hạng " .. tostring(r.From) .. " trong máy chủ"
                    else
                        desc = "Hạng " .. tostring(r.From) .. " - " .. tostring(r.To) .. " trong máy chủ"
                    end
                    table.insert(rewardEntries, {desc = desc, resStr = r.Reward})
                end
            end
        end

        if #rewardEntries == 0 then
            local emptyLayout = createRowLayout(60)
            addLabel(emptyLayout, 150, 30, "Chưa có phần thưởng", 20)
            self.mRankListView:pushBackCustomItem(emptyLayout)
        else
            for _, entry in ipairs(rewardEntries) do
                local rowLayout = createRowLayout(62)
                addLabel(rowLayout, 15, 31, entry.desc, 20, cc.c3b(255, 255, 255))

                if entry.resStr and entry.resStr ~= "" then
                    local items = AnalysisStrResList(entry.resStr)
                    local startX = 300
                    for i, item in ipairs(items) do
                        if i <= 3 then
                            local card = createCardNode({
                                resourceTypeSub = tonumber(item.resourcetypeSub) or 0,
                                modelId = tonumber(item.modelId) or 0,
                                num = tonumber(item.count) or 0,
                                cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum},
                                isTouch = true
                            })
                            if card then
                                card:setScale(0.5)
                                card:setAnchorPoint(cc.p(0, 0.5))
                                card:setPosition(cc.p(startX, 31))
                                rowLayout:addChild(card)
                            end
                            startX = startX + 62
                        end
                    end
                end

                self.mRankListView:pushBackCustomItem(rowLayout)
            end
        end
    end

    local totalHeight = 0
    for _, item in ipairs(self.mRankListView:getItems()) do
        totalHeight = totalHeight + item:getContentSize().height
    end
    -- Đưa list về đầu nếu đổi tab hoặc nội dung không vượt quá chiều cao hiển thị
    if self.mDrawnTag ~= self.mCurTag or totalHeight <= self.mRankListView:getContentSize().height then
        if type(self.mRankListView.forceDoLayout) == "function" then
            self.mRankListView:forceDoLayout()
        end
        self.mRankListView:jumpToTop()
    end
    self.mDrawnTag = self.mCurTag
end

return WorldBossLayer
