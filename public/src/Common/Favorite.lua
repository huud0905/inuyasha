--[[
    文件名：Favorite.lua
    描述：Mục Yêu Thích: danh sách của người chơi và số người thích (tổng mọi máy chủ)
--]]
require("Config.GoodsModel")

local Favorite = {
    mList = {},
    mCounts = {},
    mMax = 30,
    mOwner = nil,
    mLoadedAt = 0,
    mBusy = false,
    mWaiting = nil,   -- các nơi đang chờ cùng một lần tải
    mListener = nil,  -- màn Yêu Thích đang mở
    mPiecesMap = nil,
}

-- Số người thích viết gọn: 1, 999, 1k, 1.5k, 100k, 1m, 2.3m, 1b (làm tròn xuống, bỏ ".0")
local function formatCount(count)
    local num = math.floor(tonumber(count) or 0)
    if num < 1000 then return tostring(math.max(0, num)) end
    local units = { { 1e9, "b" }, { 1e6, "m" }, { 1e3, "k" } }
    for _, u in ipairs(units) do
        if num >= u[1] then
            local v = num / u[1]
            if v >= 100 then
                return string.format("%d%s", math.floor(v), u[2])
            end
            local tenth = math.floor(v * 10)
            if tenth % 10 == 0 then
                return string.format("%d%s", math.floor(tenth / 10), u[2])
            end
            return string.format("%d.%d%s", math.floor(tenth / 10), tenth % 10, u[2])
        end
    end
    return tostring(num)
end

-- Lấy ID đích của tài nguyên dựa vào quy tắc loại
function Favorite:target(modelId)
    local id = tonumber(modelId) or 0
    local prefix = math.floor(id / 10000)
    
    -- Kiểm tra nếu nằm trong khoảng mảnh (1501 đến 1508)
    if prefix >= 1501 and prefix <= 1508 then
        if GoodsModel.items[id] then
            local outputId = tonumber(GoodsModel.items[id].outputModelID) or 0
            if outputId > 0 then
                return outputId
            end
        end
    end
    
    return id
end

-- Áp dụng dữ liệu trả về từ server
function Favorite:apply(value)
    if not value then return end
    
    self.mMax = tonumber(value.Max) or 30
    
    -- Xử lý danh sách ID yêu thích
    self.mList = {}
    if value.List then
        for _, v in ipairs(value.List) do
            local numId = tonumber(v)
            if numId then
                table.insert(self.mList, numId)
            end
        end
    end
    
    -- Xử lý mảng Counts dạng phẳng: {id, total, id, total, ...} thành map
    self.mCounts = {}
    if value.Counts then
        local i = 1
        while i <= #value.Counts do
            local itemId = tonumber(value.Counts[i])
            local total = tonumber(value.Counts[i + 1])
            if itemId then
                self.mCounts[itemId] = total or 0
            end
            i = i + 2
        end
    end
    
    self.mLoadedAt = NetworkResData:getCurrentTime()
end

-- Tải thông tin yêu thích từ server
function Favorite:load(callback, force)
    local playerInfo = NetworkResData:getPlayerInfo() or {}
    local currentOwner = tostring(playerInfo.PlayerId or "")
    
    if self.mOwner ~= currentOwner then
        self.mOwner = currentOwner
        self.mList = {}
        self.mCounts = {}
        self.mLoadedAt = 0
    end
    
    local currentTime = NetworkResData:getCurrentTime()
    if not force and self.mLoadedAt > 0 and (currentTime - self.mLoadedAt) < 30 then
        if callback then
            callback(true)
        end
        return
    end
    
    -- Nhiều nút tim cùng hỏi một lúc thì chỉ gửi một lệnh
    if self.mWaiting and currentTime - (self.mWaitingAt or 0) < 15 then
        table.insert(self.mWaiting, callback or function() end)
        return
    end
    self.mWaiting = { callback or function() end }
    self.mWaitingAt = currentTime
    HttpRequest("Favorite", "GetInfo", {}, function(ret)
        local success = ret ~= nil and ret.Status == 0 and type(ret.Value) == "table"
        if success then self:apply(ret.Value) end
        local waiting = self.mWaiting or {}
        self.mWaiting = nil
        for _, cb in ipairs(waiting) do cb(success) end
    end)
end

-- Báo cho mọi nút tim đang hiện vẽ lại
function Favorite:notify()
    Notification:postNotification("eFavoriteChanged")
    if self.mListener then self.mListener() end
end

-- Kiểm tra xem modelId đã được thích chưa
function Favorite:isLiked(modelId)
    local targetId = self:target(modelId)
    for _, id in ipairs(self.mList) do
        if id == targetId then
            return true
        end
    end
    return false
end

-- Lấy số lượng người thích của một item
function Favorite:count(modelId)
    local targetId = self:target(modelId)
    return self.mCounts[targetId] or 0
end

-- Bật/tắt trạng thái yêu thích
function Favorite:toggle(modelId, callback)
    local now = NetworkResData:getCurrentTime()
    if self.mBusy and now - (self.mBusyAt or 0) < 10 then return end
    
    local targetId = self:target(modelId)
    local isOn = self:isLiked(targetId) and 0 or 1
    
    self.mBusy = true
    self.mBusyAt = now
    HttpRequest("Favorite", "Toggle", {targetId, isOn}, function(ret)
        self.mBusy = false
        if ret and ret.Status == 0 then
            local val = ret.Value or {}
            if val.List then
                self.mList = {}
                for _, v in ipairs(val.List) do
                    local numId = tonumber(v)
                    if numId then
                        table.insert(self.mList, numId)
                    end
                end
            end
            if val.Id then
                self.mCounts[tonumber(val.Id)] = tonumber(val.Count) or 0
            end
            
            self:notify()
            if tonumber(val.On) == 1 then
                ui.showFlashView({text = "Đã thêm vào Yêu Thích"})
            else
                ui.showFlashView({text = "Đã bỏ khỏi Yêu Thích"})
            end
            
            if callback then
                callback(true)
            end
        else
            if callback then
                callback(false)
            end
        end
    end)
end

-- Đếm số lượng người chơi sở hữu item
function Favorite:ownCount(modelId)
    local id = tonumber(modelId) or 0
    local prefix = math.floor(id / 10000)
    local count = 0
    
    if prefix == 1201 then
        count = NetworkResData:getHeroCountByModelId(id) or 0
    elseif prefix >= 1301 and prefix <= 1304 then
        count = NetworkResData:getEquipCountByModelId(id) or 0
    elseif prefix == 1401 or prefix == 1402 then
        count = NetworkResData:getTreasureCountByModelId(id) or 0
    elseif prefix == 1901 then
        count = NetworkResData:getHeroFashionCountByModelId(id) or 0
    elseif prefix == 2000 then
        count = NetworkResData:getGemCountByModelId(id) or 0
    elseif prefix == 2401 then
        local list = NetworkResData:getPetList() or {}
        for _, v in pairs(list) do
            local mId = tonumber(v.ModelId or v.PetModelId or v.ZhenjueModelId or v.WarfareSpiritModelId) or 0
            if mId == id then
                local num = tonumber(v.Num) or 1
                count = count + math.max(1, num)
            end
        end
    elseif prefix == 1801 then
        local list = NetworkResData:getZhenJueList() or {}
        for _, v in pairs(list) do
            local mId = tonumber(v.ModelId or v.PetModelId or v.ZhenjueModelId or v.WarfareSpiritModelId) or 0
            if mId == id then
                local num = tonumber(v.Num) or 1
                count = count + math.max(1, num)
            end
        end
    elseif prefix == 2502 then
        local list = NetworkResData:getWarfarespiritInfo() or {}
        for _, v in pairs(list) do
            local mId = tonumber(v.ModelId or v.PetModelId or v.ZhenjueModelId or v.WarfareSpiritModelId) or 0
            if mId == id then
                local num = tonumber(v.Num) or 1
                count = count + math.max(1, num)
            end
        end
    else
        count = NetworkResData:getGoodsCountByModelId(id) or 0
    end
    
    return tonumber(count) or 0
end

-- Lấy thông tin mảnh ghép để ghép đồ
function Favorite:pieces(modelId)
    local targetId = self:target(modelId)
    
    if not self.mPiecesMap then
        self.mPiecesMap = {}
        do
            for pId, item in pairs(GoodsModel.items) do
                local prefix = math.floor(tonumber(pId) / 10000)
                if prefix >= 1501 and prefix <= 1508 then
                    local outId = tonumber(item.outputModelID) or 0
                    local maxN = tonumber(item.maxNum) or 0
                    if outId > 0 and maxN > 1 then
                        self.mPiecesMap[outId] = {
                            id = tonumber(pId),
                            need = maxN
                        }
                    end
                end
            end
        end
    end
    
    local pieceInfo = self.mPiecesMap[targetId]
    if not pieceInfo then
        return nil
    end
    
    local pieceId = pieceInfo.id
    local piecePrefix = math.floor(pieceId / 10000)
    local have = 0
    
    if piecePrefix == 1505 then
        have = NetworkResData:getZhenJueDebrisCountByModelId(pieceId) or 0
    else
        have = NetworkResData:getGoodsCountByModelId(pieceId) or 0
    end
    
    return tonumber(have) or 0, pieceInfo.need
end

-- Thêm nút tim/yêu thích vào giao diện
function Favorite:addHeart(parent, modelId, x, y, params)
    params = params or {}
    local zOrder = params.zOrder or 20
    local isBig = params.big and true or false
    local iconOnly = params.iconOnly and true or false

    local node = cc.Node:create()
    node:setPosition(cc.p(x, y))
    if parent then
        parent:addChild(node, zOrder)
    end

    if params.scale then
        node:setScale(params.scale)
    end

    local spriteOff, spriteOn, label

    if iconOnly then
        -- Chế độ chỉ hiển thị biểu tượng tim ở (0, 0) kèm vùng bấm trong suốt 52x52
        spriteOff = ui.newSprite("fav_off.png")
        spriteOff:setPosition(cc.p(0, 0))
        node:addChild(spriteOff)
        spriteOn = ui.newSprite("fav_on.png")
        spriteOn:setPosition(cc.p(0, 0))
        node:addChild(spriteOn)

        local btn = ui.newButton({
            normalImage = "null.png",
            clickAction = function()
                Favorite:toggle(modelId)
            end
        })
        btn:setScale9Enabled(true)
        btn:setContentSize(cc.size(params.touchSize or 52, params.touchSize or 52))
        btn:setPosition(0, 0)
        node:addChild(btn)
    else
        -- Chế độ nút viên thuốc kèm nhãn văn bản như cũ
        local normalImg = isBig and "fav_pill2.png" or "fav_pill.png"

        local btnParams = {
            normalImage = normalImg,
            position = cc.p(0, 0),
            clickAction = function()
                Favorite:toggle(modelId)
            end
        }

        local button = ui.newButton(btnParams)
        node:addChild(button)
        node.mButton = button

        local iconX = isBig and -78 or -34
        spriteOff = ui.newSprite("fav_off.png")
        spriteOff:setPosition(cc.p(iconX, 0))
        button:getExtendNode2():addChild(spriteOff)
        spriteOn = ui.newSprite("fav_on.png")
        spriteOn:setPosition(cc.p(iconX, 0))
        button:getExtendNode2():addChild(spriteOn)

        label = ui.newLabel({
            text = "",
            size = 22,
            font = _FONT_DEFAULT,
            color = cc.c3b(255, 255, 255),
            needOutLine = true,
        })
        label:setAnchorPoint(cc.p(0, 0.5))
        label:setPosition(cc.p(isBig and -52 or -12, 0))
        button:getExtendNode2():addChild(label)

        if not isBig then
            -- Ô nhỏ co theo độ dài chữ, giữ mép trái và vị trí trái tim như cũ
            node.mFitPill = function()
                if tolua.isnull(button) or tolua.isnull(label) then return end
                local fullW, h = 120, 40
                local w = math.floor(48 + label:getContentSize().width * label:getScaleX() + 16)
                w = math.max(80, math.min(fullW, w))
                if type(button.setScale9Enabled) == "function" then
                    button:setScale9Enabled(true)
                    if type(button.setCapInsets) == "function" then
                        button:setCapInsets(cc.rect(20, 0, 80, 40))
                    end
                    button:setContentSize(cc.size(w, h))
                    button:getExtendNode2():setPosition(w / 2, h / 2)
                    button:setPositionX(-fullW / 2 + w / 2)
                    spriteOff:setPositionX(-w / 2 + 26)
                    spriteOn:setPositionX(-w / 2 + 26)
                    label:setPositionX(-w / 2 + 48)
                end
            end
        end
    end

    -- Vẽ lại trái tim và con số (bỏ qua nhãn nếu ở chế độ iconOnly)
    node.mRefresh = function()
        if tolua.isnull(node) then return end
        local liked = Favorite:isLiked(modelId)
        spriteOff:setVisible(not liked)
        spriteOn:setVisible(liked)
        if label then
            local cnt = Favorite:count(modelId)
            if isBig then
                label:setString(cnt > 0 and (formatCount(cnt) .. " người thích") or "Yêu thích")
            else
                label:setString(formatCount(cnt))
                if node.mFitPill then node.mFitPill() end
            end
        end
    end

    node.mRefresh()
    Notification:registerAutoObserver(node, node.mRefresh, "eFavoriteChanged") -- nút rời màn thì tự gỡ

    Favorite:load(function()
        if not tolua.isnull(node) then
            node.mRefresh()
        end
    end)

    return node
end

-- Kiểm tra có thể thích món đồ này không
function Favorite:canLike(modelId)
    local id = tonumber(modelId) or 0
    if id <= 0 then
        return false
    end
    if GoodsModel and GoodsModel.items and GoodsModel.items[id] then
        return true
    end
    local prefix = math.floor(id / 10000)
    if prefix == 1201 or (prefix >= 1301 and prefix <= 1304) or prefix == 1401 or prefix == 1402 or prefix == 1801 or prefix == 1901 or prefix == 2000 or prefix == 2401 or prefix == 2502 then
        return true
    end
    return false
end

-- Tim nhỏ ở góc dưới bên trái hình món hàng trong shop
function Favorite:addShopHeart(card, modelId)
    if not self:canLike(modelId) then
        return nil
    end
    return self:addHeart(card, tonumber(modelId), 10, 12, {iconOnly = true, scale = 0.75, touchSize = 64, zOrder = 30})
end

return Favorite
