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
    self.mBgSprite:addChild(tempSprite)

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
    self.mBgSprite:addChild(self.mMainNode)

    for i, tabInfo in ipairs(TABS) do
        local isActive = (self.mTab == tabInfo.key)
        local btnImage = isActive and "c_9.png" or "c_10.png"
        local btn = ui.newButton({
            normalImage = btnImage,
            text        = tabInfo.title,
            fontSize    = 24,
            position    = cc.p(96, 540 - (i - 1) * 61),
            clickAction = function()
                if tolua.isnull(self) then return end
                if self.mTab ~= tabInfo.key then
                    self.mTab = tabInfo.key
                    self.mPage = 1
                    self:refreshUI()
                end
            end,
        })
        self.mMainNode:addChild(btn)
    end

    local panel = cc.LayerColor:create(cc.c4b(20, 12, 34, 165), 930, 548)
    panel:setPosition(cc.p(188, 18))
    self.mMainNode:addChild(panel)

    self.mCountLabel = ui.newLabel({
        text        = "Đã thích " .. #Favorite.mList .. "/" .. Favorite.mMax,
        size        = 21,
        color       = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    self.mCountLabel:setAnchorPoint(cc.p(0, 0.5))
    self.mCountLabel:setPosition(cc.p(206, 545))
    self.mMainNode:addChild(self.mCountLabel)

    local rightHeader = ui.newLabel({
        text        = "Số người thích tính chung mọi máy chủ",
        size        = 21,
        color       = cc.c3b(200, 220, 255),
        needOutLine = true,
    })
    rightHeader:setAnchorPoint(cc.p(1, 0.5))
    rightHeader:setPosition(cc.p(1100, 545))
    self.mMainNode:addChild(rightHeader)

    local idList = self:ids()
    local totalItems = #idList

    -- Danh sách vuốt dọc thay cho chia trang: 7 ô mỗi hàng, mỗi hàng cao 150
    local viewW, viewH = 930, 512
    local rowH = 150
    local rows = math.floor((totalItems + 6) / 7)
    local innerH = math.max(viewH, rows * rowH + 10)

    local scroll = ccui.ScrollView:create()
    scroll:setDirection(ccui.ScrollViewDir.vertical)
    scroll:setContentSize(cc.size(viewW, viewH))
    scroll:setInnerContainerSize(cc.size(viewW, innerH))
    scroll:setPosition(cc.p(188, 18))
    scroll:setBounceEnabled(true)
    if scroll.setScrollBarEnabled then
        scroll:setScrollBarEnabled(false)
    end
    self.mMainNode:addChild(scroll)
    self.mScrollView = scroll
    self.mScrollTab = self.mTab
    self.mCellParent = scroll

    for i = 1, totalItems do
        local col = ((i - 1) % 7) + 1
        local row = math.floor((i - 1) / 7) + 1
        local cellX = 66 + (col - 1) * 133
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
            color       = cc.c3b(200, 200, 200),
            needOutLine = true,
            dimensions  = cc.size(700, 0),
            align       = ui.TEXT_ALIGN_CENTER,
        })
        emptyLabel:setPosition(cc.p(653, 300))
        self.mMainNode:addChild(emptyLabel)
    end
end

function FavoriteLayer:createCell(id, index, x, y)
    local row = modelOf(id)
    if not row then
        return
    end
    local parent = self.mCellParent or self.mMainNode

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
    card:setPosition(cc.p(x, y + 34))
    card:setScale(0.82)
    parent:addChild(card)

    local own = Favorite:ownCount(id)
    if own == 0 then
        card:setGray(true)
    end

    local nameStr = cutName(row.name, 15)
    local nameColor = nameColorOf(row)
    local nameLabel = ui.newLabel({
        text        = nameStr,
        size        = 17,
        color       = nameColor,
        needOutLine = true,
    })
    nameLabel:setPosition(cc.p(x, y - 16))
    parent:addChild(nameLabel)

    local statusText = ""
    local statusColor = cc.c3b(190, 190, 200)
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
            statusColor = cc.c3b(190, 190, 200)
        end
    end

    local statusLabel = ui.newLabel({
        text        = statusText,
        size        = 15,
        color       = statusColor,
        needOutLine = true,
    })
    statusLabel:setPosition(cc.p(x, y - 35))
    parent:addChild(statusLabel)

    Favorite:addHeart(parent, id, x, y - 60, { scale = 0.85 })

    if self.mTab == "hot" then
        local rankColor = (index >= 1 and index <= 3) and cc.c3b(255, 214, 90) or cc.c3b(255, 255, 255)
        local rankLabel = ui.newLabel({
            text        = "#" .. index,
            size        = 20,
            color       = rankColor,
            needOutLine = true,
        })
        rankLabel:setPosition(cc.p(x - 50, y + 66))
        parent:addChild(rankLabel)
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
