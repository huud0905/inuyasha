--[[
    文件名：FavoriteLayer.lua
    描述：Màn Yêu Thích: món của mình, món được thích nhiều nhất, chọn thêm theo từng loại
--]]

require("Data.Rule")
require("Config.HeroModel")
require("Config.EquipModel")
require("Config.TreasureModel")
require("Config.ZhenjueModel")
require("Config.FashionModel")
require("Config.GemModel")
require("Config.PetModel")
require("Config.WarfarespiritModel")
require("Config.GoodsModel")

local Favorite = require("Common.Favorite")

local TABS = {
    { key = "mine",    title = "Của Tôi" },
    { key = "hot",     title = "Hot Nhất" },
    { key = "hero",    title = "Nhân Vật" },
    { key = "equip",   title = "Trang Bị" },
    { key = "skin",    title = "Skin" },
    { key = "treasure",title = "Bảo Vật" },
    { key = "pet",     title = "Pet" },
    { key = "yaohun",  title = "Yêu Hồn" },
    { key = "goods",   title = "Vật Phẩm" },
}

local function modelOf(id)
    local prefix = math.floor(id / 10000)
    if prefix == 1201 then
        return HeroModel.items[id]
    elseif prefix >= 1301 and prefix <= 1304 then
        return EquipModel.items[id]
    elseif prefix == 1401 or prefix == 1402 then
        return TreasureModel.items[id]
    elseif prefix == 1801 then
        return ZhenjueModel.items[id]
    elseif prefix == 1901 then
        return FashionModel.items[id]
    elseif prefix == 2000 then
        return GemModel.items[id]
    elseif prefix == 2401 then
        return PetModel.items[id]
    elseif prefix == 2502 then
        return WarfarespiritModel.items[id]
    else
        return GoodsModel.items[id]
    end
end

local function qualityOf(row)
    if not row then return 0 end
    return tonumber(row.quality or row.colorLV) or 0
end

-- Skin chỉ có colorLV, các loại khác có quality
local function nameColorOf(row)
    if row.quality then return GetColorByQuality(row.quality, 1) end
    return GetColorByColorLv(tonumber(row.colorLV) or 1, 1)
end

local function cutName(str, maxChars)
    if not str then return "" end
    local count = 0
    local i = 1
    local len = string.len(str)
    while i <= len do
        local byte = string.byte(str, i)
        local charLen = 1
        if byte >= 240 then
            charLen = 4
        elseif byte >= 225 then
            charLen = 3
        elseif byte >= 192 then
            charLen = 2
        elseif byte >= 128 and byte <= 191 then
            charLen = 1
        else
            charLen = 1
        end
        count = count + 1
        if count > maxChars then
            return string.sub(str, 1, i - 1) .. ".."
        end
        i = i + charLen
    end
    return str
end

local s_listCache = {}

local function listOf(key)
    if s_listCache[key] then
        return s_listCache[key]
    end

    local items = {}
    if key == "hero" then
        -- cùng cách lọc với Sổ Tay
        for idStr, row in pairs(HeroModel.items) do
            local id = tonumber(idStr)
            if row.specialType == 0 and id ~= 12011054 then
                table.insert(items, id)
            end
        end
    elseif key == "equip" then
        for idStr in pairs(EquipModel.items) do
            table.insert(items, tonumber(idStr))
        end
    elseif key == "skin" then
        for idStr in pairs(FashionModel.items) do
            table.insert(items, tonumber(idStr))
        end
    elseif key == "treasure" then
        for idStr in pairs(TreasureModel.items) do
            table.insert(items, tonumber(idStr))
        end
    elseif key == "pet" then
        for idStr in pairs(PetModel.items) do
            table.insert(items, tonumber(idStr))
        end
    elseif key == "yaohun" then
        for idStr in pairs(ZhenjueModel.items) do
            table.insert(items, tonumber(idStr))
        end
    elseif key == "goods" then
        for idStr in pairs(GoodsModel.items) do
            local id = tonumber(idStr)
            if math.floor(id / 10000) == 1605 then
                table.insert(items, id)
            end
        end
    end

    table.sort(items, function(a, b)
        local rowA = modelOf(a)
        local rowB = modelOf(b)
        local qA = qualityOf(rowA)
        local qB = qualityOf(rowB)
        if qA ~= qB then
            return qA > qB
        end
        return a < b
    end)

    s_listCache[key] = items
    return items
end

local function sizedSprite(img, size)
    local sprite = ui.newScale9Sprite(img)
    if sprite.setPreferredSize then
        sprite:setPreferredSize(size)
    elseif sprite.setContentSize then
        sprite:setContentSize(size)
    end
    return sprite
end

-- Thẻ xanh viền vàng giống màn Hồ Sơ (ảnh có góc trang trí 60 px)
local function newCard(parent, x, y, w, h)
    local card = ui.newScale9Sprite("card_info.png")
    if type(card.setCapInsets) == "function" then
        card:setCapInsets(cc.rect(60, 60, 60, 60))
    end
    local target = cc.size(w / 0.36, h / 0.36)
    if card.setPreferredSize then
        card:setPreferredSize(target)
    elseif card.setContentSize then
        card:setContentSize(target)
    end
    card:setScale(0.36)
    card:setPosition(x, y)
    card:setOpacity(225)
    if parent then
        parent:addChild(card)
    end
    return card
end

local FavoriteLayer = class("FavoriteLayer", function(params)
    local layer = CCLayerExtend.extend(require("Common.ModalColorLayer").new({
        bgImage        = "phb_7.jpg",
        needDealMargin = true,
        closeBtnImage  = "c_15.png",
    }))
    layer.mNodeRoot = layer.mBgSprite
    return layer
end)

function FavoriteLayer:ctor(params)
    self.mBgSize = self.mBgSprite:getContentSize()
    require("Common.HelpButton").beside(self.mCloseButton, "FavoriteLayer")
    self.mTab = (params and params.tab) or "mine"
    self.mPage = 1
    self.mScrollView = nil
    self.mScrollTab = nil
    self.mCellParent = nil
    self.mMainNode = nil
    self.mCountLabel = nil

    -- Nền giống màn Hồ Sơ
    local bg = cc.Sprite:create("profile_bg.jpg")
    if bg then
        bg:setScale(1136 / 1704)
        bg:setPosition(cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2))
        self.mBgSprite:addChild(bg, 0)
    end
    self:createTopUI()

    Favorite.mListener = function()
        if not tolua.isnull(self) then self:onLiked() end
    end

    LoadingWait:begin(self)
    Favorite:load(function()
        LoadingWait:ends()
        if tolua.isnull(self) then
            return
        end
        if #Favorite.mList == 0 and not (params and params.tab) then
            self.mTab = "hero"
        end
        self:refreshUI()
    end, true)
end

function FavoriteLayer:createTopUI()
    local tempSprite = ui.newScale9Sprite("phb_6.png")
    tempSprite:setContentSize(cc.size(self.mBgSize.width, 66))
    tempSprite:setPosition(cc.p(self.mBgSize.width / 2, 607))
    self.mBgSprite:addChild(tempSprite, 2)

    local tempLabel = ui.newLabel({
        text        = "Yêu Thích",
        font        = _FONT_PANGWA,
        size        = 40,
        color       = cc.c3b(255, 235, 160),
        needOutLine = true,
    })
    tempLabel:setPosition(cc.p(tempSprite:getContentSize().width / 2, 33))
    tempSprite:addChild(tempLabel)
end

function FavoriteLayer:ids()
    if self.mTab == "mine" then
        local ownedList = {}
        local unownedList = {}
        for _, id in ipairs(Favorite.mList) do
            if Favorite:ownCount(id) > 0 then
                table.insert(ownedList, id)
            else
                table.insert(unownedList, id)
            end
        end
        local result = {}
        for _, id in ipairs(unownedList) do
            table.insert(result, id)
        end
        for _, id in ipairs(ownedList) do
            table.insert(result, id)
        end
        return result
    elseif self.mTab == "hot" then
        local hotItems = {}
        if Favorite.mCounts then
            for idStr, cnt in pairs(Favorite.mCounts) do
                local id = tonumber(idStr)
                if cnt > 0 and modelOf(id) then
                    table.insert(hotItems, { id = id, count = cnt })
                end
            end
        end
        table.sort(hotItems, function(a, b)
            if a.count ~= b.count then
                return a.count > b.count
            end
            return a.id < b.id
        end)
        local result = {}
        for i, item in ipairs(hotItems) do
            if i > 60 then
                break
            end
            table.insert(result, item.id)
        end
        return result
    else
        return listOf(self.mTab)
    end
end

function FavoriteLayer:refreshUI()
    -- Nhớ chỗ đang cuộn trước khi xoá danh sách cũ
    local oldOffsetY = nil
    if self.mScrollView and not tolua.isnull(self.mScrollView) and self.mScrollTab == self.mTab then
        oldOffsetY = self.mScrollView:getInnerContainer():getPositionY()
    end
    self.mScrollView = nil

    if self.mMainNode then
        self.mMainNode:removeFromParent()
        self.mMainNode = nil
    end

    self.mMainNode = cc.Node:create()
    self.mBgSprite:addChild(self.mMainNode, 1)

    -- Cột mục bên trái: thẻ xanh ở dưới (z0), nền vàng kéo mượt ở giữa (z1), chữ ở trên (z2)
    local labels = {}
    local activeIdx = 1
    local minY = 545 - (#TABS - 1) * 57
    local maxY = 545

    -- Ảnh vàng vẽ nhỏ hơn thẻ xanh cùng cỡ (~0,93 ngang, ~0,86 dọc), bù cho bằng nhau
    local goldBg = sizedSprite("shc_4.png", cc.size(181, 60))
    self.mMainNode:addChild(goldBg, 1)

    local function highlight(y, index)
        goldBg:setPosition(108.5, y)
        for k, lbl in ipairs(labels) do
            local c = (k == index) and cc.c3b(255, 255, 255) or cc.c3b(205, 210, 235)
            if lbl.setTextColor then
                lbl:setTextColor(c)
            else
                lbl:setColor(c)
            end
        end
    end

    local isDragging = false
    local lastIdx = 1

    for i, tabInfo in ipairs(TABS) do
        local isActive = (self.mTab == tabInfo.key)
        if isActive then
            activeIdx = i
        end

        local centerY = 545 - (i - 1) * 57
        local layout = ccui.Layout:create()
        layout:setContentSize(cc.size(170, 50))
        layout:setPosition(22, 520 - (i - 1) * 57)
        layout:setTouchEnabled(true)
        self.mMainNode:addChild(layout, 0)

        newCard(layout, 85, 25, 170, 50)

        local label = ui.newLabel({
            text        = tabInfo.title,
            font        = _FONT_PANGWA,
            size        = 21,
            color       = isActive and cc.c3b(255, 255, 255) or cc.c3b(205, 210, 235),
            needOutLine = true,
        })
        label:setPosition(107, centerY)
        self.mMainNode:addChild(label, 2)
        labels[i] = label

        layout:addTouchEventListener(function(sender, eventType)
            if tolua.isnull(self) then return end
            if eventType == ccui.TouchEventType.began then
                isDragging = false
                lastIdx = i
            elseif eventType == ccui.TouchEventType.moved then
                local beganPos = self.mMainNode:convertToNodeSpace(sender:getTouchBeganPosition())
                local pos = self.mMainNode:convertToNodeSpace(sender:getTouchMovePosition())
                if not isDragging then
                    if math.abs(pos.y - beganPos.y) <= 10 then
                        return
                    end
                    isDragging = true
                end
                local y = math.max(minY, math.min(maxY, pos.y))
                local idx = math.floor((545 - y) / 57 + 0.5) + 1
                idx = math.max(1, math.min(#TABS, idx))
                lastIdx = idx
                highlight(y, idx)
            elseif eventType == ccui.TouchEventType.ended or eventType == ccui.TouchEventType.canceled then
                -- Thả tay ngoài ô widget trên Axmol gửi canceled: chỉ xử lý khi đang kéo
                if not isDragging and eventType == ccui.TouchEventType.canceled then
                    return
                end
                local target = isDragging and lastIdx or i
                isDragging = false
                highlight(545 - (target - 1) * 57, target)
                if TABS[target].key ~= self.mTab then
                    self.mTab = TABS[target].key
                    self.mPage = 1
                    self:refreshUI()
                end
            end
        end)
    end

    lastIdx = activeIdx
    highlight(545 - (activeIdx - 1) * 57, activeIdx)

    -- Khung chính
    newCard(self.mMainNode, 658, 290, 924, 540)

    local heart = ui.newSprite("fav_on.png")
    heart:setScale(0.8)
    heart:setPosition(cc.p(236, 528))
    self.mMainNode:addChild(heart)

    self.mCountLabel = ui.newLabel({
        text        = "Đã thích " .. #Favorite.mList .. "/" .. Favorite.mMax,
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    self.mCountLabel:setAnchorPoint(cc.p(0, 0.5))
    self.mCountLabel:setPosition(cc.p(258, 528))
    self.mMainNode:addChild(self.mCountLabel)

    local rightHeader = ui.newLabel({
        text        = "Số người thích tính chung mọi máy chủ",
        size        = 17,
        color       = cc.c3b(170, 185, 225),
        needOutLine = true,
    })
    rightHeader:setAnchorPoint(cc.p(1, 0.5))
    rightHeader:setPosition(cc.p(1092, 528))
    self.mMainNode:addChild(rightHeader)

    local line = cc.LayerColor:create(cc.c4b(255, 214, 120, 90), 868, 2)
    line:setPosition(cc.p(224, 504))
    self.mMainNode:addChild(line)

    local idList = self:ids()
    local totalItems = #idList

    -- Danh sách vuốt dọc: 7 ô mỗi hàng
    local viewW, viewH = 892, 470
    local colW, rowH = 127, 160
    local rows = math.floor((totalItems + 6) / 7)
    local innerH = math.max(viewH, rows * rowH + 8)

    local scroll = ccui.ScrollView:create()
    scroll:setDirection(ccui.ScrollViewDir.vertical)
    scroll:setContentSize(cc.size(viewW, viewH))
    scroll:setInnerContainerSize(cc.size(viewW, innerH))
    scroll:setPosition(cc.p(212, 28))
    scroll:setBounceEnabled(true)
    if scroll.setScrollBarEnabled then
        scroll:setScrollBarEnabled(false)
    end
    self.mMainNode:addChild(scroll)
    self.mScrollView = scroll
    self.mScrollTab = self.mTab
    self.mCellParent = scroll

    local firstX = (viewW - 6 * colW) / 2
    for i = 1, totalItems do
        local col = ((i - 1) % 7) + 1
        local row = math.floor((i - 1) / 7) + 1
        local cellX = firstX + (col - 1) * colW
        local cellY = innerH - 82 - (row - 1) * rowH
        self:createCell(idList[i], i, cellX, cellY)
    end
    self.mCellParent = nil

    local minY = viewH - innerH
    if oldOffsetY then
        scroll:getInnerContainer():setPositionY(math.max(minY, math.min(0, oldOffsetY)))
    else
        scroll:getInnerContainer():setPositionY(minY)
    end

    if totalItems == 0 then
        local emptyText = ""
        if self.mTab == "mine" then
            emptyText = "Chưa có món nào. Chọn một mục bên trái rồi bấm hình trái tim để thêm."
        elseif self.mTab == "hot" then
            emptyText = "Chưa ai thích món nào."
        else
            emptyText = "Không có vật phẩm."
        end
        local emptyLabel = ui.newLabel({
            text        = emptyText,
            size        = 24,
            color       = cc.c3b(200, 205, 225),
            needOutLine = true,
            dimensions  = cc.size(700, 0),
            align       = ui.TEXT_ALIGN_CENTER,
        })
        emptyLabel:setPosition(cc.p(658, 280))
        self.mMainNode:addChild(emptyLabel)
    end
end

function FavoriteLayer:createCell(id, index, x, y)
    local row = modelOf(id)
    if not row then
        return
    end
    local parent = self.mCellParent or self.mMainNode

    -- Nền ô: thẻ nhỏ cùng kiểu khung chính
    local tile = newCard(nil, x, y, 118, 152)
    tile:setOpacity(170)
    parent:addChild(tile)

    local card = createCardNode({
        resourceTypeSub = math.floor(id / 10000),
        modelId         = id,
        cardShowAttrs   = { CardShowAttr.eBorder },
        isTouch         = true,
        callFunc        = function()
            if tolua.isnull(self) then return end
            self:openDetail(id)
        end
    })
    card:setPosition(cc.p(x, y + 36))
    card:setScale(0.72)
    parent:addChild(card)

    local own = Favorite:ownCount(id)
    if own == 0 then
        card:setGray(true)
    end

    local nameLabel = ui.newLabel({
        text        = cutName(row.name, 14),
        size        = 16,
        color       = nameColorOf(row),
        needOutLine = true,
    })
    nameLabel:setPosition(cc.p(x, y - 12))
    parent:addChild(nameLabel)

    local statusText = ""
    local statusColor = cc.c3b(170, 175, 195)
    if own > 0 then
        statusText = "Đã có"
        statusColor = cc.c3b(150, 240, 130)
    else
        local have, need = Favorite:pieces(id)
        if have and need and have > 0 then
            statusText = have .. "/" .. need .. " mảnh"
            statusColor = cc.c3b(255, 222, 110)
        else
            statusText = "Chưa có"
        end
    end

    local statusLabel = ui.newLabel({
        text        = statusText,
        size        = 14,
        color       = statusColor,
        needOutLine = true,
    })
    statusLabel:setPosition(cc.p(x, y - 30))
    parent:addChild(statusLabel)

    Favorite:addHeart(parent, id, x, y - 56, { scale = 0.78 })

    if self.mTab == "hot" then
        local rankColor = (index >= 1 and index <= 3) and cc.c3b(255, 214, 90) or cc.c3b(230, 235, 255)
        local rankLabel = ui.newLabel({
            text        = "#" .. index,
            font        = _FONT_PANGWA,
            size        = 20,
            color       = rankColor,
            needOutLine = true,
        })
        rankLabel:setAnchorPoint(cc.p(0, 0.5))
        rankLabel:setPosition(cc.p(x - 54, y + 62))
        parent:addChild(rankLabel, 5)
    end
end

-- Gọi sau mỗi lần thích hoặc bỏ thích, kể cả bấm trong bảng thông tin mở từ đây
function FavoriteLayer:onLiked()
    if self.mTab == "mine" then
        self:refreshUI()
    else
        self:updateHeader()
    end
end

function FavoriteLayer:updateHeader()
    if self.mCountLabel and not tolua.isnull(self.mCountLabel) then
        self.mCountLabel:setString("Đã thích " .. #Favorite.mList .. "/" .. Favorite.mMax)
    end
end

function FavoriteLayer:openDetail(id)
    local prefix = math.floor(id / 10000)
    if prefix == 1901 then
        self:openSkin(id)
    elseif prefix ~= 2000 and prefix ~= 2502 then -- hai loại này game chưa có bảng thông tin
        showResourceInfo({
            resourceTypeSub = prefix,
            modelId         = id,
        })
    end
end

function FavoriteLayer:openSkin(id)
    local row = modelOf(id)
    if not row then return end

    local layer = require("Common.ModalColorLayer").new({
        bgImage        = "sz_06.png",
        closeBtnImage  = "c_15.png",
    })
    local bgSize = layer.mBgSize
    local bgSprite = layer.mBgSprite

    local picPath = (row.prPic or "") .. ".png"
    local picSprite = ui.newSprite(picPath)
    if picSprite then
        local picSize = picSprite:getContentSize()
        if picSize.height > 0 then
            local scaleVal = 340 / picSize.height
            picSprite:setScale(scaleVal)
        end
        picSprite:setPosition(cc.p(155, 252))
        bgSprite:addChild(picSprite)
    end

    local nameColor = nameColorOf(row)
    local nameLabel = ui.newLabel({
        text        = row.name or "",
        size        = 30,
        color       = nameColor,
        needOutLine = true,
    })
    nameLabel:setPosition(cc.p(420, 380))
    bgSprite:addChild(nameLabel)

    local descText = row.description or row.chatText or ""
    local descLabel = ui.newLabel({
        text        = descText,
        size        = 20,
        color       = ColorList.ccBlack,
        dimensions  = cc.size(230, 0),
        align       = ui.TEXT_ALIGN_CENTER,
    })
    descLabel:setPosition(cc.p(420, 270))
    bgSprite:addChild(descLabel)

    Favorite:addHeart(bgSprite, id, 420, 120, { big = true })

    layer.mCloseButton:setPosition(cc.p(bgSize.width - 10, bgSize.height - 10))
    self:addChild(layer, 100)
end

-- Cho màn khác (Hồ Sơ) dùng lại
FavoriteLayer.modelOf = modelOf
FavoriteLayer.nameColorOf = nameColorOf
FavoriteLayer.cutName = cutName

-- host: node để gắn bảng Skin
function FavoriteLayer.showInfo(id, host)
    local prefix = math.floor(id / 10000)
    if prefix == 1901 then
        if host and not tolua.isnull(host) then
            FavoriteLayer.openSkin(host, id)
        end
    elseif prefix ~= 2000 and prefix ~= 2502 then
        showResourceInfo({
            resourceTypeSub = prefix,
            modelId         = id,
        })
    end
end

return FavoriteLayer
