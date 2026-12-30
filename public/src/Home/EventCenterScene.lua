--[[
    文件名：EventCenterScene.lua
    描述：Màn Sự Kiện: hàng trên là mục, cột trái là danh sách, nội dung hiện ngay ô bên phải
--]]

local Ctrl = require("Common.Ctrl")
local TabView = require("Common.TabView")
local NoticeStore = require("Common.NoticeStore")

local EventCenterScene = class("EventCenterScene", function()
    return Ctrl.newFrame({
        name = "EventCenterScene",
        background = "xshd_37.jpg",
        attrs = { ResourcetypeSub.eGold, ResourcetypeSub.eDiamond }
    })
end)

local TOP_H = 60
local LIST_X = 8
-- ô màu (Hoạt Động) hẹp hơn thẻ có biểu tượng
local STYLE = { tile = { w = 156, h = 90, panelX = 164 }, card = { w = 214, h = 88, panelX = 222 } }
local CARD_SCALE = 206 / 278
-- hình cũ của các mục vốn là nút riêng ngoài sảnh, bản không chữ (ev_*)
local ICONS = {
    ["sy_81.png"] = true, ["sy_82.png"] = true, ["sy_141.png"] = true, ["sy_147.png"] = true, ["sy_148.png"] = true,
    ["sy_154.png"] = true, ["sy_117.png"] = true, ["sy_118.png"] = true, ["sy_123.png"] = true, ["sy_131.png"] = true,
    ["sy_126.png"] = true, ["sy_127.png"] = true, ["sy_128.png"] = true, ["sy_129.png"] = true, ["sy_167.png"] = true,
    ["sy_171.png"] = true, ["sy_147c.png"] = true, ["sy_147i.png"] = true, ["sy_147s.png"] = true, ["sy_147n.png"] = true, ["xssj_20.png"] = true,
}
local TILES = {
    [ModuleSub.eShiWanYuanBao] = "jchd_26.png",
    [ModuleSub.eOldPlayerOldService] = "jchd_25.png",
    [ModuleSub.eOldPlayerNewService] = "jchd_27.png",
}
local DEFAULT_BG = "xshd_37.jpg"
-- Trang có khung hình rộng cố định thì giữ bề rộng cũ và đặt giữa ô
local PAGE_W = { TimedWelfare = 826 }

-- giữ lại để quay về từ màn Nạp thì mở đúng chỗ cũ
local s_items = {}
local s_cat = nil
local s_key = nil

-- Sự kiện vốn là một cửa sổ hoặc một màn riêng, ở đây thu nhỏ vào ô bên phải
local LAYERS = {
    [ModuleSub.eShiWanYuanBao] = { name = "Vạn Kim Cương", path = "Home.ShiWanDiamond" },
    [ModuleSub.eOldPlayerOldService] = { name = "Quà Quay Về", path = "OlderUserActivity.OldUserComeBackLayer" },
    [ModuleSub.eOldPlayerNewService] = { name = "Chiến SV Mới", path = "OlderUserActivity.OlderNewServerLayer" },
    [ModuleSub.eTimeLimitTheBounty] = { name = "Săn Thưởng", path = "TimedActivity.LimitthebountyLayer" },
    [ModuleSub.eTimeSpike] = { name = "Khuyến Mãi", path = "TimedActivity.TimeSpikeLayer" },
    [ModuleSub.eMiaoSha] = { name = "Trùm Mua Sắm", path = "TimedActivity.TimeSpikeKingLayer", redId = ModuleSub.eMiaoShaHongDian },
    [ModuleSub.eShaDianBaoZang] = { name = "Kho Báu Sesshomaru", path = "TimedActivity.ShaDianBaoZangLayer", redId = ModuleSub.eShaDianBaoZangHongDian },
    [ModuleSub.eActiveFeedback] = { name = "Thưởng Năng Động", path = "Home.ActiveFeedbackLayer", redId = ModuleSub.eActiveFeedbackHongDian },
    [ModuleSub.eYiYuanDuoBao] = { name = "Đoạt Bảo", path = "TimedActivity.YiJiDuoBaoLayer" },
    [ModuleSub.eOpenContest] = { name = "Đua Top SV Mới", path = "OpenActivity.OpenSeriveCompetitionLayer" },
    [ModuleSub.eSkinSpin] = { name = "Vòng Quay Skin", path = "ExtraActivity.SkinSpinLayer", image = "yh_1017.png" },
    [ModuleSub.eTrader] = { name = "Shop Giờ Vàng", path = "Store.LimitStoreScene", scene = true },
    [ModuleSub.eTheMillionaire] = { name = "Đại Phú Ông", path = "TimedActivity.DafuWengScene", scene = true },
    [ModuleSub.eIntegralRanking] = { name = "BXH Điểm", path = "TimedActivity.IntegralRankingScene", scene = true }
}

local DAILY = {
    [ModuleSub.eShiWanYuanBao] = true,
    [ModuleSub.eOldPlayerOldService] = true,
    [ModuleSub.eOldPlayerNewService] = true
}

-- Nút Đi của thông báo trỏ tới một mục ngay trong màn này
local JUMP_CATS = { [ModuleSub.eTimedActivity] = "gold", [ModuleSub.eTimedRecruit] = "recruit", [ModuleSub.eCommonHoliday] = "holiday", [ModuleSub.eExtraActivity] = "daily" }

-- Màn mà ShowSubModule chưa mở được
local NOTICE_OPEN = {
    [ModuleSub.eSuccessReward] = function(scene)
        scene:addChild(require("OpenActivity.SuccessTargetLayer").new({}), 500)
    end,
    [ModuleSub.eChallenge] = function(scene)
        local layer
        layer = require("Challenge.ChallengeListLayer").new(function()
            if layer and not tolua.isnull(layer) then layer:removeFromParent() end
        end)
        scene:addChild(layer, 500)
    end,
    [ModuleSub.eGodDomain] = function()
        game.replaceScene(require("GodDomain.GodDomainStartScene").new())
    end,
}

-- Thay cho ui.newScene khi nhúng: một node thường nhưng vẫn nhận onEnter, onExit như scene
local function newPanelScene(name)
    local node = cc.Node:create()
    node.name = name
    node:registerScriptHandler(function(event)
        if event == "enter" and node.onEnter then
            node:onEnter()
        elseif event == "exit" and node.onExit then
            node:onExit()
        elseif event == "enterTransitionFinish" and node.onEnterTransitionFinish then
            node:onEnterTransitionFinish()
        elseif event == "exitTransitionStart" and node.onExitTransitionStart then
            node:onExitTransitionStart()
        end
    end)
    return node
end

function EventCenterScene:ctor(params)
    self.mAlive = true
    params = params or {}
    if params.items then
        s_items = params.items
        s_cat = nil
        s_key = nil
    end
    self.vipOpen = NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP)
    self.data = {}
    self:initUI()
    self:buildCategories()
    self:createTabs()
    NoticeStore.load(false, function()
        if self.mAlive then
            self:onNotices()
        end
    end)
    Notification:registerAutoObserver(self.mContainer, function()
        NoticeStore.load(true, function()
            if self.mAlive then self:onNotices() end
        end)
    end, "EVENT_LIVE_ADMIN_SYNC")
end

function EventCenterScene:onEnterTransitionFinish()
    self.mAlive = true
    self:setTimeEvent(true)
end

function EventCenterScene:onExitTransitionStart()
    self.mAlive = false
    self:setTimeEvent(false)
end

function EventCenterScene:initUI()
    local bgSize = ui.getImageSize("gh_47.jpg")
    local size = cc.size(display.width / Adapter.MinScale, display.height / Adapter.MinScale)
    local left = bgSize.width / 2 - size.width / 2
    local bottom = bgSize.height / 2 - size.height / 2
    local insetL = math.max(0, (Adapter.SafeLeft or 0) / Adapter.MinScale)
    local insetR = math.max(0, (display.width - (Adapter.SafeRight or display.width)) / Adapter.MinScale)

    self.mBgFullSize = bgSize
    self.mContainer = cc.Node:create()
    self.mContainer:setContentSize(cc.size(size.width - insetL - insetR, size.height))
    self.mContainer:setPosition(cc.p(left + insetL, bottom))
    self:getInnerContainer():addChild(self.mContainer, 0)
    -- mục và danh sách nằm trên nội dung, vì có trang tự vẽ nền phủ kín
    self.mTopNode = cc.Node:create()
    self.mTopNode:setPosition(cc.p(left + insetL, bottom))
    self:getInnerContainer():addChild(self.mTopNode, 2)
    self.mSize = self.mContainer:getContentSize()

    local titleSprite = ui.newSprite("xshd_35.png")
    local tSize = ui.getImageSize("xshd_35.png")
    if tSize and tSize.width > 0 and tSize.height > 0 then
        titleSprite:setScaleX(size.width / tSize.width)
        titleSprite:setScaleY(TOP_H / tSize.height)
    end
    titleSprite:setPosition(cc.p(bgSize.width / 2, bottom + size.height - TOP_H / 2))
    self:getInnerContainer():addChild(titleSprite, 0)

    self:setStyle("card")

    if self.__bgLayer and self.__bgLayer.mPlayerAttrNodes then
        for _, nodePair in pairs(self.__bgLayer.mPlayerAttrNodes) do
            if nodePair then
                -- số tiền là con của hình nên chỉ dời hình
                if nodePair.sprite then
                    nodePair.sprite:setPositionY(bottom + size.height - TOP_H / 2)
                end
            end
        end
    end

    self.mListView = ccui.ListView:create()
    self.mListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mListView:setContentSize(cc.size(self.mStyle.w, self.mSize.height - TOP_H - 10))
    self.mListView:setPosition(cc.p(LIST_X, 4))
    self.mTopNode:addChild(self.mListView)

    -- Canh nút đóng vào giữa thanh header trên
    if self.mCloseButton then
        self.mCloseButton:setScale(self.mCloseButton:getScale() * 0.85)
        self.mCloseButton:setPositionY(bottom + size.height - TOP_H / 2)
    end

    self.mHelpButton = require("Common.HelpButton").beside(self.mCloseButton, function()
        return require("Data.HelpText").ofItem(self.mItem)
    end)
end

function EventCenterScene:buildCategories()
    self.mCats = {}
    local catMap = {}

    -- redId: máy chủ báo quà của Giờ Vàng và Ngày Lễ ở nút tổng, không theo từng trang
    local function add(id, title, item)
        local cat = catMap[id]
        if not cat then
            cat = { id = id, title = title, items = {}, redIds = {} }
            catMap[id] = cat
            table.insert(self.mCats, cat)
        end
        table.insert(cat.items, item)
        if item.totalId then cat.redIds[item.totalId] = true end
    end

    for _, entry in ipairs(s_items) do
        local mId = entry.muduleId
        if mId == ModuleSub.eTimedActivity then
            local pages = require("TimedActivity.TimedActivityScene").getOpenList() or {}
            for _, page in ipairs(pages) do
                add("gold", "Giờ Vàng", {
                    key = "t" .. page.id .. "_" .. tostring(page.enumId),
                    name = page.name,
                    redId = page.id,
                    totalId = mId,
                    image = page.image,
                    isNew = true,
                    kind = page.openLayer and "layer" or "page",
                    folder = "TimedActivity",
                    page = page,
                    path = page.openLayer
                })
            end
        elseif mId == ModuleSub.eCommonHoliday or mId == ModuleSub.eFestivalActivity then
            local pathStr = (mId == ModuleSub.eCommonHoliday) and "TimedActivity.CommonHolidayScene" or "TimedActivity.FestivalActivityScene"
            local pages = require(pathStr).getOpenList() or {}
            local tName = (entry.activityName and entry.activityName ~= "") and entry.activityName or "Ngày Lễ"
            for _, page in ipairs(pages) do
                add("holiday", tName, {
                    key = "h" .. page.id .. "_" .. tostring(page.enumId),
                    name = page.name,
                    redId = page.id,
                    totalId = mId,
                    image = page.image,
                    isNew = true,
                    kind = page.openLayer and "layer" or "page",
                    folder = "TimedActivity",
                    page = page,
                    path = page.openLayer
                })
            end
        elseif mId == ModuleSub.eTimedRecruit then
            local rEnum = entry.recruitEnumId
            local rBadge = entry.recruitBadge
            local rItem = entry.recruitItem
            add("recruit", "KM Tướng", {
                key = "r" .. tostring(rEnum),
                name = "KM Tướng" .. (rBadge and (" " .. rBadge) or ""),
                redId = ModuleSub.eTimedRecruit,
                image = ICONS[entry.normalImage] and "ev_" .. entry.normalImage or "ev_sy_147.png",
                kind = "layer",
                path = "TimedActivity.LimittedTimedRecruitLayer",
                args = { activityEnumId = rEnum, activityItem = rItem }
            })
        elseif mId == ModuleSub.eExtraActivity then
            local pages = require("ExtraActivity.ExtraActivityScene").getOpenList() or {}
            for _, page in ipairs(pages) do
                add("daily", "Hoạt Động", {
                    key = "e" .. page.id,
                    name = page.name,
                    redId = page.id,
                    image = page.image,
                    kind = "extra",
                    folder = "ExtraActivity",
                    page = page
                })
            end
        else
            local def = LAYERS[mId]
            if def then
                local catId = DAILY[mId] and "daily" or "gold"
                add(catId, catId == "daily" and "Hoạt Động" or "Giờ Vàng", {
                    key = "l" .. mId,
                    name = def.name,
                    redId = def.redId or mId,
                    image = def.image or TILES[mId] or (ICONS[entry.normalImage] and "ev_" .. entry.normalImage) or nil,
                    icon = TILES[mId] and ICONS[entry.normalImage] and "ev_" .. entry.normalImage or nil,
                    kind = def.scene and "scene" or "layer",
                    path = def.path,
                    args = def.args
                })
            end
        end
    end

    local order = { holiday = 1, gold = 2, recruit = 3, daily = 4 }
    table.sort(self.mCats, function(a, b)
        local oa = order[a.id] or 99
        local ob = order[b.id] or 99
        return oa < ob
    end)

    local noticeCat = { id = "notice", title = "Thông Báo", items = {} }
    table.insert(self.mCats, noticeCat)
    self:fillNotices()
end

function EventCenterScene:fillNotices()
    local cat = self.mCats[#self.mCats]
    cat.items = {}
    local notices = NoticeStore.list() or {}
    for _, n in ipairs(notices) do
        table.insert(cat.items, {
            key = "n" .. NoticeStore.keyOf(n),
            name = n.TagName or n.Title or "Thông Báo",
            image = (n.Pic and n.Pic ~= "") and n.Pic or "npcbs_12011004.png",
            kind = "notice",
            notice = n
        })
    end
end

function EventCenterScene:createTabs()
    local start = 1
    if s_cat then
        for i, cat in ipairs(self.mCats) do
            if cat.id == s_cat then
                start = i
                break
            end
        end
    end

    local tabList = {}
    for i, cat in ipairs(self.mCats) do
        table.insert(tabList, { tag = i, text = cat.title })
    end

    self.mTabValues = {}
    self.mTabView = TabView.new({
        normalImage = "c_10.png",
        selectedImage = "c_9.png",
        disabledImage = "c_10.png",
        default = start,
        tabList = tabList,
        tabMargin = 6,
        tabPosition = TabView.eTop,
        tabAlign = TabView.eLeft,
        cellSize = cc.size(0, 0),
        changedHandler = function(tag)
            self:showCategory(tag)
        end
    })

    if #self.mCats > 5 then
        self.mTabView:setScale(0.78)
    else
        self.mTabView:setScale(0.88)
    end

    self.mTabView:setPosition(cc.p(6, self.mSize.height - TOP_H))
    self.mTopNode:addChild(self.mTabView)
    self:refreshDots()
end

function EventCenterScene:showCategory(index)
    local cat = self.mCats[index]
    if not cat then return end
    self.mCat = cat
    self.mCatIndex = index
    s_cat = cat.id
    if cat.id == "notice" then NoticeStore.markAllRead() end
    self:setStyle(cat.id == "daily" and "tile" or "card")
    self.mListView:setContentSize(cc.size(self.mStyle.w, self.mSize.height - TOP_H - 10))
    self:buildList()

    local chosen = nil
    if s_key then
        for _, item in ipairs(cat.items) do
            if item.key == s_key then
                chosen = item
                break
            end
        end
    end
    if not chosen and #cat.items > 0 then
        chosen = cat.items[1]
    end

    if chosen then
        self:showItem(chosen)
    else
        self.mItem = nil
        self:clearContent()
        self:setBackdrop(DEFAULT_BG)
        local emptyText = (cat.id == "notice") and "Hiện chưa có thông báo nào" or "Hiện chưa có sự kiện nào"
        self:showEmpty(emptyText)
    end
end

function EventCenterScene:setStyle(name)
    self.mStyle = STYLE[name]
    self.mPanelX = self.mStyle.panelX
    self.mPanelSize = cc.size(self.mSize.width - self.mPanelX - 6, self.mSize.height - TOP_H - 10)
end

-- Một ô ở cột trái, dùng lại hình cũ: Hoạt Động là ô màu, mục khác là thẻ có biểu tượng
function EventCenterScene:newCell(item)
    local tile = self.mCat.id == "daily"
    local button = ui.newButton({
        normalImage = tile and item.image or "xshd_2.png",
        scale = tile and 1 or CARD_SCALE,
        position = tile and cc.p(self.mStyle.w - 74, self.mStyle.h / 2 - 3) or cc.p(103, self.mStyle.h / 2),
        clickAction = function()
            self:showItem(item)
        end
    })
    local node = button:getExtendNode2()

    local function addLabel(size, width, x, y, maxH, left)
        local label = ui.newLabel({
            text = item.name,
            font = _FONT_PANGWA,
            size = size,
            color = cc.c3b(255, 255, 255),
            needOutLine = true,
            outlineColor = cc.c4b(50, 24, 8, 255),
            outlineSize = 3,
            align = left and ui.TEXT_ALIGN_LEFT or ui.TEXT_ALIGN_CENTER,
            dimensions = cc.size(width, 0)
        })
        if left then label:setAnchorPoint(cc.p(0, 0.5)) end
        label:setPosition(cc.p(x, y))
        local h = label:getContentSize().height
        if h > maxH then label:setScale(maxH / h) end
        node:addChild(label)
    end
    local function addIcon(image, maxSize, maxScale, x, y)
        local size = ui.getImageSize(image)
        local icon = ui.newSprite(image)
        if not icon or not size or size.width <= 0 then return end
        icon:setScale(math.min(maxScale, maxSize / math.max(size.width, size.height)))
        icon:setPosition(cc.p(x, y))
        node:addChild(icon)
    end

    if tile and item.icon then
        addIcon(item.icon, 46, 1, -44, 6)
        addLabel(22, 84, 26, 6, 66)
    elseif tile then
        addLabel(24, 122, 2, 6, 66)
    elseif item.kind == "notice" then
        local actor = cc.Sprite:create(item.image)
        if actor then
            actor:setAnchorPoint(cc.p(1, 0))
            -- hình các nhân vật cao thấp khác nhau
            local size = item.image and ui.getImageSize(item.image)
            if size and size.width > 0 and size.height > 0 then
                actor:setScale(math.min(112 / size.height, 104 / size.width))
            else
                actor:setScale(0.25)
            end
            actor:setPosition(cc.p(-34, -55))
            node:addChild(actor)
        end
        addLabel(32, 164, 50, 0, 90)
    else
        if item.image then addIcon(item.image, 84, 1.1, -92, 0) end
        addLabel(27, 180, -46, 0, 96, true)
    end

    local dot = ui.createBubble({ position = tile and cc.p(56, 31) or cc.p(122, 42) })
    if not tile then dot:setScale(1.25) end
    dot:setVisible(false)
    node:addChild(dot)
    local newFlag = ui.createNewSprite({ pos = tile and cc.p(46, 30) or cc.p(108, 40), parent = node })
    newFlag:setVisible(false)
    return { item = item, button = button, dot = dot, newFlag = newFlag, tile = tile, node = node }
end

function EventCenterScene:setCellChosen(cell, chosen)
    if cell.chosen == chosen then return end
    cell.chosen = chosen
    if not cell.tile then
        local image = chosen and "xshd_1.png" or "xshd_2.png"
        cell.button:loadTextureNormal(image)
        cell.button:loadTexturePressed(image)
    elseif chosen then
        -- vệt sáng chạy quanh ô như màn cũ
        cell.light = require("ExtraActivity.ExtraActivityScene").newLiubian(nil)
        cell.light:setPosition(cc.p(5, 5))
        cell.node:addChild(cell.light, -1)
    elseif cell.light then
        cell.light:removeFromParent()
        cell.light = nil
    end
end

function EventCenterScene:buildList()
    self.mListView:removeAllItems()
    self.mCells = {}
    local items = self.mCat.items or {}
    local totalH = #items * self.mStyle.h
    self.mListView:setBounceEnabled(totalH > self.mListView:getContentSize().height)

    for _, item in ipairs(items) do
        local layout = ccui.Layout:create()
        layout:setContentSize(cc.size(self.mStyle.w, self.mStyle.h))

        local cell = self:newCell(item)
        layout:addChild(cell.button)
        self.mListView:pushBackCustomItem(layout)
        table.insert(self.mCells, cell)
    end
end

function EventCenterScene:showItem(item)
    if self.mItem == item and self.mNode ~= nil then return end

    if item.kind == "page" then
        local isOpen, info = NetworkResData:modulePlayerIsOpen(item.redId)
        if not isOpen then
            ui.showFlashView({ text = info and info.openMessage or "Chưa mở" })
            return
        end
    end

    self.mItem = item
    s_key = item.key
    if self.mHelpButton then
        self.mHelpButton:setVisible(require("Data.HelpText").ofItem(item) ~= nil)
    end

    for _, cell in ipairs(self.mCells) do
        self:setCellChosen(cell, cell.item == item)
    end

    self:clearContent()
    self:setBackdrop(item.kind == "page" and item.page.background or DEFAULT_BG)

    if item.kind == "page" or item.kind == "extra" then
        self:showPage(item)
    elseif item.kind == "layer" or item.kind == "scene" then
        self:showEmbedded(item)
    elseif item.kind == "notice" then
        self:showNotice(item)
    end

    if item.isNew then
        NetworkResData:deleteNewActivity(item.redId)
    end
    self:refreshDots()
end

function EventCenterScene:clearContent()
    if self.mNode and not tolua.isnull(self.mNode) then
        self.mNode:removeFromParent()
    end
    self.mNode = nil

    if self.mHolder and not tolua.isnull(self.mHolder) then
        self.mHolder:removeFromParent()
    end
    self.mHolder = nil

    self.mTimerNode = nil

    if self.mEmptyLabel and not tolua.isnull(self.mEmptyLabel) then
        self.mEmptyLabel:removeFromParent()
    end
    self.mEmptyLabel = nil
end

function EventCenterScene:showEmpty(text)
    self.mEmptyLabel = ui.newLabel({
        text = text,
        font = _FONT_PANGWA,
        size = 28,
        color = cc.c3b(0x7A, 0x5A, 0x3A),
        align = ui.TEXT_ALIGN_CENTER
    })
    self.mEmptyLabel:setPosition(cc.p(self.mPanelX + self.mPanelSize.width / 2, 4 + self.mPanelSize.height / 2))
    self.mContainer:addChild(self.mEmptyLabel, 1)
end

function EventCenterScene:setBackdrop(image)
    local bgNode = self:getInnerContainer()
    bgNode:setTexture(cc.Director:getInstance():getTextureCache():addImage(image))
    bgNode:setContentSize(self.mBgFullSize)
end

function EventCenterScene:showPage(item)
    local page = item.page
    local activity = {
        id = page.id,
        enumId = page.enumId,
        name = page.name,
        module = page.module,
        background = page.background,
        extraInfo = page.extraInfo,
        endDate = page.endDate,
        index = 1,
        parent = self,
        player = NetworkResData:getPlayerInfo(),
        size = cc.size(math.min(PAGE_W[page.module] or self.mPanelSize.width, self.mPanelSize.width), self.mSize.height - 90),
        updateHandler = function() self:loadPlayerAttrs() end,
        bubbleHandler = function() self:refreshDots() end,
        rechargeHandler = function() self:goRecharge() end,
        vipPrivilegeHandler = function() self:goVip() end
    }

    local node = require(item.folder .. "." .. page.module).new(activity)
    node:setAnchorPoint(cc.p(0, 0))

    if item.kind == "page" then
        node:setPosition(cc.p(self.mPanelX + (self.mPanelSize.width - activity.size.width) / 2, 0))
    elseif item.kind == "extra" then
        local pic = ui.getImageSize(page.background)
        local k = math.min(self.mPanelSize.width / pic.width, self.mPanelSize.height / pic.height)
        node:setScale(k)
        local x = self.mPanelX + (self.mPanelSize.width - pic.width * k) / 2
        local y = 4 + (self.mPanelSize.height - pic.height * k) / 2
        node:setPosition(cc.p(x, y))
    end

    self.mContainer:addChild(node, 1)
    self.mNode = node
    self.mTimerNode = node
end

function EventCenterScene:showEmbedded(item)
    local class = require(item.path)
    local oldNewScene = ui.newScene
    if item.kind == "scene" then ui.newScene = newPanelScene end
    local ok, layer = pcall(function()
        if item.kind == "scene" then return class.new(item.args) end
        return class.new(item.args or {})
    end)
    ui.newScene = oldNewScene
    if not ok then
        CCLog("[EventCenter] %s", tostring(layer))
        self:showEmpty("Không mở được mục này")
        return
    end

    local holder = cc.Node:create()
    self.mContainer:addChild(holder, 1)
    self.mHolder = holder
    self.mNode = layer
    holder:addChild(layer)

    local bgLayer = layer.mBkgLayer or layer.mBgLayer or layer
    if bgLayer.mCloseButton then
        bgLayer.mCloseButton:setVisible(false)
        if bgLayer.mCloseButton.mHelpButton then bgLayer.mCloseButton.mHelpButton:setVisible(false) end
    end
    if bgLayer.mPlayerAttrNodes then
        for _, np in pairs(bgLayer.mPlayerAttrNodes) do
            if np.sprite then np.sprite:setVisible(false) end
            if np.label then np.label:setVisible(false) end
        end
    end

    if item.path == "TimedActivity.LimittedTimedRecruitLayer"
        and bgLayer._inuSeparateBackdrop
        and bgLayer._inuBackdropSprite
        and bgLayer.mBgSprite
    then
        -- phủ kín vùng từ panel tới mép phải, mép dưới và thanh tiêu đề
        local W = self.mSize.width - self.mPanelX
        local H = self.mSize.height - TOP_H
        local mBgSize = bgLayer.mBgSize or { width = 1136, height = 640 }
        local cw = mBgSize.width * bgLayer.mBgSprite:getScaleX()
        local ch = mBgSize.height * bgLayer.mBgSprite:getScaleY()
        local q = math.min(W / cw, H / ch)
        local cx, cy = bgLayer.mBgSprite:getPosition()

        holder:setScale(q)
        holder:setPosition(cc.p(self.mPanelX + W / 2 - cx * q, H / 2 - cy * q))

        -- kéo giãn ảnh nền tách rời phủ đúng toàn bộ vùng
        local sprite = bgLayer._inuBackdropSprite
        local sz = sprite:getContentSize()
        if sz.width > 0 and sz.height > 0 then
            sprite:setScaleX((W / q) / sz.width)
            sprite:setScaleY((H / q) / sz.height)
            sprite:setPosition(cc.p(cx, cy))
        end

        -- bỏ lớp tối phủ màn hình; không dùng setOpacity(0) vì bản web sẽ không nhận chạm nữa
        layer:setContentSize(cc.size(0, 0))
    else
        local vw, vh, cx, cy
        if item.kind == "scene" or bgLayer._inuSeparateBackdrop then
            vw, vh = display.width, display.height
            cx, cy = display.width / 2, display.height / 2
        else
            local s = bgLayer.mBgSprite and bgLayer.mBgSprite:getScaleX() or 1
            local w = bgLayer.mBgSize and bgLayer.mBgSize.width or 1136
            local h = bgLayer.mBgSize and bgLayer.mBgSize.height or 640
            if w == 1136 and h == 640 and not layer.mFullArea then
                w, h = 981, 560
            end
            vw, vh = w * s, h * s
            if bgLayer.mBgSprite then
                cx, cy = bgLayer.mBgSprite:getPosition()
            else
                cx, cy = vw / 2, vh / 2
            end
        end

        local q = math.min(self.mPanelSize.width / vw, self.mPanelSize.height / vh)
        holder:setScale(q)
        holder:setPosition(cc.p(self.mPanelX + self.mPanelSize.width / 2 - cx * q, 4 + self.mPanelSize.height / 2 - cy * q))

        if item.kind ~= "scene" and not bgLayer._inuSeparateBackdrop then
            -- bỏ lớp tối phủ màn hình; không dùng setOpacity(0) vì bản web sẽ không nhận chạm nữa
            layer:setContentSize(cc.size(0, 0))
        end
    end

    -- cửa sổ mà mục này mở thêm phải phủ cả màn hình, không nằm trong ô thu nhỏ
    local rawAdd = layer.addChild
    layer.addChild = function(target, child, ...)
        if child and (type(child.mBgSprite) ~= "nil" or child.mCloseButton) then
            self:addChild(child, 500)
        else
            return rawAdd(target, child, ...)
        end
    end
end

function EventCenterScene:showNotice(item)
    local notice = item.notice
    NoticeStore.markRead(notice)
    NoticeStore.clearFresh(notice)

    local body = cc.Node:create()
    body:setPosition(cc.p(self.mPanelX, 4))
    self.mContainer:addChild(body, 1)
    self.mNode = body

    local W, H = self.mPanelSize.width, self.mPanelSize.height
    local bgSprite = ui.newSprite("gg_1.png")
    local bgSz = ui.getImageSize("gg_1.png")
    if bgSz and bgSz.width > 0 and bgSz.height > 0 then
        bgSprite:setScaleX(W / bgSz.width)
        bgSprite:setScaleY(H / bgSz.height)
    end
    bgSprite:setPosition(cc.p(W / 2, H / 2))
    body:addChild(bgSprite)

    local subId = tonumber(notice.SubModuleId) or 0
    -- Nút Đi: ưu tiên đúng một sự kiện trong màn này, rồi tới cả mục, rồi tới màn khác
    local jumpCat, jumpItem = nil, nil
    for i, cat in ipairs(self.mCats) do
        if JUMP_CATS[subId] == cat.id then jumpCat = i end
        for _, one in ipairs(cat.items) do
            if subId > 0 and one.redId == subId and not jumpItem then
                jumpCat, jumpItem = i, one
            end
        end
    end
    local onlyHere = JUMP_CATS[subId] ~= nil or LAYERS[subId] ~= nil or (subId >= 6300 and subId < 6500)
    local jump = jumpCat ~= nil or (not onlyHere and subId > 0 and NetworkResData:modulePlayerIsOpen(subId))

    if jump then
        local btn = ui.newButton({
            normalImage = "c_8.png",
            text = "Đi",
            position = cc.p(W / 2, 46),
            clickAction = function()
                if jumpCat then
                    if jumpItem then s_key = jumpItem.key end
                    self.mTabView:switchPage(jumpCat)
                elseif NOTICE_OPEN[subId] then
                    NOTICE_OPEN[subId](self)
                else
                    ShowSubModule({ subModuleId = subId })
                end
            end
        })
        body:addChild(btn)
    end

    local scrollV = ccui.ScrollView:create()
    scrollV:setDirection(ccui.ScrollViewDir.vertical)
    scrollV:setContentSize(cc.size(W - 80, H - 60 - (jump and 60 or 0)))
    scrollV:setPosition(cc.p(40, jump and 86 or 30))
    scrollV:setBounceEnabled(true)
    body:addChild(scrollV)

    local titleText = notice.Title or notice.TagName or "Thông Báo"
    local titleLabel = ui.newLabel({
        text = titleText,
        font = _FONT_PANGWA,
        size = 30,
        color = cc.c3b(0x7A, 0x16, 0x0A),
        dimensions = cc.size(W - 104, 0),
        align = ui.TEXT_ALIGN_LEFT
    })
    titleLabel:setAnchorPoint(cc.p(0, 1))

    local rawContent = notice.Content or ""
    local cleanContent = string.gsub(rawContent, "<[^>]+>", "")
    local contentLabel = ui.newLabel({
        text = cleanContent,
        font = _FONT_DEFAULT,
        size = 24,
        color = cc.c3b(0x2B, 0x1B, 0x10),
        dimensions = cc.size(W - 104, 0),
        align = ui.TEXT_ALIGN_LEFT
    })
    contentLabel:setAnchorPoint(cc.p(0, 1))

    scrollV:addChild(titleLabel)
    scrollV:addChild(contentLabel)

    -- Hình minh hoạ nằm giữa tiêu đề và chữ, to theo chỗ còn trống để khỏi phải cuộn
    local picH, picture = 0, nil
    local picFile = tostring(notice.Image or "")
    local picSize = picFile ~= "" and ui.getImageSize(picFile) or nil
    if picSize and picSize.width > 8 and picSize.height > 8 then
        picture = cc.Sprite:create(picFile)
    end
    if picture then
        local free = scrollV:getContentSize().height - titleLabel:getContentSize().height - contentLabel:getContentSize().height - 68
        local scale = math.min((W - 104) / picSize.width, math.max(190, math.min(400, free)) / picSize.height)
        picture:setScale(scale)
        picture:setAnchorPoint(cc.p(0.5, 1))
        picH = picSize.height * scale + 14
        scrollV:addChild(picture)
    end

    local tH = titleLabel:getContentSize().height
    local cH = contentLabel:getContentSize().height
    local innerH = math.max(scrollV:getContentSize().height, tH + picH + cH + 40 + 14)

    scrollV:setInnerContainerSize(cc.size(W - 80, innerH))
    titleLabel:setPosition(cc.p(12, innerH - 12))
    if picture then
        picture:setPosition(cc.p((W - 80) / 2, innerH - 12 - tH - 10))
    end
    contentLabel:setPosition(cc.p(12, innerH - 12 - tH - 14 - picH))
end

function EventCenterScene:onNotices()
    local function keys()
        local list = {}
        for _, item in ipairs(self.mCats[#self.mCats].items) do table.insert(list, item.key) end
        return table.concat(list, "|")
    end
    local old = keys()
    self:fillNotices()
    if self.mCat and self.mCat.id == "notice" and old ~= keys() then
        self.mItem = nil
        self:showCategory(self.mCatIndex)
    end
    self:refreshDots()
end

function EventCenterScene:itemHasGift(item)
    if item.kind == "notice" then
        return NoticeStore.isUnread(item.notice)
    else
        return NetworkResData:getRedDotInfoById(item.redId) == 1
    end
end

function EventCenterScene:refreshDots()
    if not self.mTabView then return end
    self.mTabValues = self.mTabValues or {}

    for _, cell in ipairs(self.mCells or {}) do
        local red = self:itemHasGift(cell.item)
        cell.dot:setVisible(red)
        local showNew = not red and cell.item.isNew == true and NetworkResData:timedActivityIsNew(cell.item.redId) == true
        if cell.item.kind == "notice" then showNew = NoticeStore.isFresh(cell.item.notice) end
        cell.newFlag:setVisible(showNew)
    end

    for i, cat in ipairs(self.mCats) do
        local val = -1
        if cat.id == "notice" then
            val = NoticeStore.unread()
            if val == 0 then val = -1 end -- 0 là chấm không số, số âm mới là không hiện
        else
            local hasRed = false
            for id in pairs(cat.redIds) do
                if NetworkResData:getRedDotInfoById(id) == 1 then hasRed = true end
            end
            for _, item in ipairs(cat.items) do
                if self:itemHasGift(item) then
                    hasRed = true
                    break
                end
            end
            if hasRed then
                val = 0
            end
        end

        if self.mTabValues[i] ~= val then
            self.mTabValues[i] = val
            self.mTabView:setBubbleNumber(i, val)
        end
    end
end

function EventCenterScene:onTimer(delta)
    if self.mTimerNode and self.mTimerNode.onTimer then
        self.mTimerNode:onTimer(delta)
    end
    self:refreshDots()
    self:refreshPlayerAttrs()

    if self.mHolder and not tolua.isnull(self.mHolder) and self.mNode and not tolua.isnull(self.mNode) and self.mNode:getParent() == nil then
        self:clearContent()
        self:showEmpty("Mục này đã đóng")
    end
end

function EventCenterScene:goRecharge()
    game.replaceScene(require("Store.RechargeScene").new(function()
        game.replaceScene(require("Home.EventCenterScene").new(), "CCtransitionCrossFade", 0.3)
    end), "CCtransitionCrossFade", 0.3)
end

function EventCenterScene:goVip()
    game.replaceScene(require("Store.VipPrivilegeScene").new({
        closeCallback = function()
            game.replaceScene(require("Home.EventCenterScene").new(), "CCtransitionCrossFade", 0.3)
        end
    }), "CCtransitionCrossFade", 0.3)
end

function EventCenterScene:newRequest(config)
    LoadingWait:begin(self)
    HttpRequest(config.module, config.method, config.data, function(retVal)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if config.context and tolua.isnull(config.context) then return end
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

return EventCenterScene
