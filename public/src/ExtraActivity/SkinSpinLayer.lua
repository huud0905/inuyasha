--[[
    文件名：SkinSpinLayer.lua
    描述：Vòng Quay Skin: một skin làm giải lớn, băng thẻ chạy ngang rồi dừng ở món trúng
--]]

require("Common.figure")
local SkinSpin = require("Data.SkinSpin")

local CARD_W, CARD_H, STEP = 146, 184, 158
local REEL_Y, REEL_H = 432, 208
local CENTER_X = 568
local NODE_COUNT = 11

local SkinSpinLayer = class("SkinSpinLayer", function()
    local layer = CCLayerExtend.extend(require("Common.ModalColorLayer").new({
        bgImage        = "phb_7.jpg",
        needDealMargin = true,
        closeBtnImage  = "c_15.png",
    }))
    layer.mNodeRoot = layer.mBgSprite
    return layer
end)

local function newText(parent, text, x, y, size, color, width)
    local label = ui.newLabel({
        text = text,
        font = _FONT_PANGWA,
        size = size,
        color = color or cc.c3b(255, 255, 255),
        needOutLine = true,
        align = ui.TEXT_ALIGN_CENTER,
        dimensions = width and cc.size(width, 0) or nil,
    })
    label:setAnchorPoint(cc.p(0.5, 0.5))
    label:setPosition(cc.p(x, y))
    parent:addChild(label, 2)
    return label
end

local function newBar(parent, x, y, w, h, color, alpha, zorder)
    local bar = cc.LayerColor:create(cc.c4b(color.r, color.g, color.b, alpha or 255), w, h)
    bar:setPosition(cc.p(x, y))
    parent:addChild(bar, zorder or 0)
    return bar
end

-- Hình một món, co cho vừa khung size. Hình chưa tải xong trên web có cỡ 0 hoặc 1 thì tính là 90
local function fitImage(sprite, size)
    local real = sprite:getContentSize()
    local side = math.max(real.width, real.height)
    sprite:setScale(size / (side >= 8 and side or 90))
end

-- Thẻ quà, gốc toạ độ ở giữa thẻ; card.show(row) đổi sang món khác
local function newCard(row)
    local card = cc.Node:create()
    local bg = ui.newScale9Sprite("c_1.png")
    bg:setContentSize(cc.size(CARD_W, CARD_H))
    card:addChild(bg)
    local image = cc.Sprite:create("c_1.png")
    image:setPosition(cc.p(0, 24))
    card:addChild(image, 1)
    newBar(card, -CARD_W / 2 + 9, -CARD_H / 2 + 9, CARD_W - 18, 48, cc.c3b(10, 8, 24), 190, 1)
    local name = newText(card, "", 0, -CARD_H / 2 + 33, 18, nil, CARD_W - 20)

    function card.show(newRow)
        if card.row == newRow then return end
        card.row = newRow
        bg:setColor(SkinSpin.COLORS[newRow.tier])
        image:setTexture(newRow.item.image)
        fitImage(image, newRow.item.figure and 111 or 100)
        name:setString(SkinSpin.title(newRow.item))
    end
    card.show(row)
    return card
end

-- Giá: hình Kim Cương và số, canh giữa tại x
local function newPrice(parent, x, y, price)
    local icon = cc.Sprite:create(GetPlayerAttrImage(ResourcetypeSub.eDiamond, false))
    local label = newText(parent, tostring(price), x + 14, y, 21, cc.c3b(255, 240, 170))
    if icon then
        icon:setScale(30 / math.max(1, icon:getContentSize().height))
        icon:setPosition(cc.p(x - label:getContentSize().width / 2 - 6, y))
        parent:addChild(icon, 2)
    end
    return label
end

local function myDiamond()
    return NetworkResData:getPlayerAttr(ResourcetypeSub.eDiamond) or 0
end

-- Lớp phủ tối chặn chạm xuống dưới
local function newCover(parent, alpha)
    local cover = cc.LayerColor:create(cc.c4b(8, 5, 22, alpha), 3000, 2000)
    cover:setPosition(cc.p(-900, -600))
    local node = cc.Layer:create()
    node:addChild(cover, -1)
    local listener = cc.EventListenerTouchOneByOne:create()
    listener:setSwallowTouches(true)
    listener:registerScriptHandler(function() return true end, cc.Handler.EVENT_TOUCH_BEGAN)
    node:getEventDispatcher():addEventListenerWithSceneGraphPriority(listener, node)
    parent:addChild(node, 50)
    return node
end

local function newGreenButton(parent, text, x, y, action)
    local button = ui.newButton({
        normalImage = "c_7.png",
        text = text,
        fontSize = 25,
        textColor = ColorList.ccBtnText,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        position = cc.p(x, y),
        clickAction = action,
    })
    parent:addChild(button, 3)
    return button
end

function SkinSpinLayer:ctor(params)
    self.mSeq = {}
    self.mOffset = 0
    self.mFast = false
    self.mSpin = nil
    self.mBusy = false
    self.mFullArea = true -- màn Sự Kiện thu nhỏ cả khung 1136x640, không cắt mép
    require("Common.HelpButton").beside(self.mCloseButton, "SkinSpinLayer")

    local bg = cc.Sprite:create("profile_bg.jpg")
    if bg then
        bg:setScale(1136 / 1704)
        bg:setPosition(cc.p(568, 320))
        self.mBgSprite:addChild(bg, 0)
    end
    newBar(self.mBgSprite, 0, 0, 1136, 640, cc.c3b(14, 8, 36), 150)
    newText(self.mBgSprite, "VÒNG QUAY SKIN", CENTER_X, 594, 42, cc.c3b(255, 225, 130))

    LoadingWait:begin(self)
    HttpRequest("SkinSpin", "GetInfo", {}, function(response)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        self:onInfo(response and response.Status == 0 and response.Value or nil)
    end)
end

function SkinSpinLayer:onInfo(info)
    SkinSpin.setPool(info and info.Pool)
    if not info or not info.Open or #SkinSpin.mPool == 0 then
        newText(self.mBgSprite, "Vòng Quay Skin chưa mở hoặc đã kết thúc", CENTER_X, 330, 26, cc.c3b(200, 210, 240))
        return
    end
    self.mInfo = info
    self.mDiamondLabel = newPrice(self.mBgSprite, 130, 594, myDiamond())
    self.mTimeLabel = newText(self.mBgSprite, "", 860, 594, 20, cc.c3b(200, 210, 240))
    self:createReel()
    self:createSkin()
    self:createBaits()
    self:createButtons()
    self:refreshTop()

    local timer = cc.Node:create()
    self:addChild(timer)
    local second = 0
    timer:scheduleUpdateWithPriorityLua(function(dt)
        dt = math.min(tonumber(dt) or 1 / 60, 0.1)
        self:step(dt)
        second = second + dt
        if second >= 1 then
            second = 0
            self:refreshTop()
        end
    end, 0)
end

-- Số Kim Cương đang có và thời gian còn lại
function SkinSpinLayer:refreshTop()
    self.mDiamondLabel:setString(FormatLargeNumbersWithDots(tostring(myDiamond())))
    local left = math.max(0, (tonumber(self.mInfo.EndDate) or 0) - NetworkResData:getCurrentTime())
    local text
    if left <= 0 then
        text = "Đã kết thúc"
    elseif left > 3650 * 86400 then
        text = "" -- mở thường xuyên
    elseif left >= 86400 then
        text = string.format("Còn %d ngày %d giờ", math.floor(left / 86400), math.floor(left % 86400 / 3600))
    else
        text = string.format("Còn %02d:%02d:%02d", math.floor(left / 3600), math.floor(left % 3600 / 60), math.floor(left % 60))
    end
    self.mTimeLabel:setString(text)
    self:refreshShard()
end

function SkinSpinLayer:createReel()
    local gold = cc.c3b(255, 205, 95)
    local dark = cc.c3b(10, 6, 26)
    newBar(self.mBgSprite, 0, REEL_Y - REEL_H / 2, 1136, REEL_H, dark, 200, 1)

    local reel = ccui.Layout:create()
    reel:setContentSize(cc.size(1136, REEL_H))
    reel:setClippingEnabled(true)
    reel:setPosition(cc.p(0, REEL_Y - REEL_H / 2))
    self.mBgSprite:addChild(reel, 2)

    self.mCards = {}
    for i = 1, NODE_COUNT do
        local card = newCard(self:rowAt(i - 1))
        card.index = i - 1
        reel:addChild(card)
        self.mCards[i] = card
    end

    -- Hai đầu băng tối dần
    for i = 0, 15 do
        local alpha = math.floor(235 * (1 - i / 16))
        newBar(self.mBgSprite, i * 14, REEL_Y - REEL_H / 2, 14, REEL_H, dark, alpha, 3)
        newBar(self.mBgSprite, 1136 - (i + 1) * 14, REEL_Y - REEL_H / 2, 14, REEL_H, dark, alpha, 3)
    end
    newBar(self.mBgSprite, 0, REEL_Y + REEL_H / 2, 1136, 4, gold, 255, 4)
    newBar(self.mBgSprite, 0, REEL_Y - REEL_H / 2 - 4, 1136, 4, gold, 255, 4)

    -- Kim chỉ ở giữa: vạch vàng và mũi nhọn thu dần trên, dưới
    newBar(self.mBgSprite, CENTER_X - 2, REEL_Y - REEL_H / 2, 4, REEL_H, gold, 230, 4)
    for i = 0, 7 do
        local w = 30 - i * 4
        newBar(self.mBgSprite, CENTER_X - w / 2, REEL_Y + REEL_H / 2 - (i + 1) * 3, w, 3, gold, 255, 5)
        newBar(self.mBgSprite, CENTER_X - w / 2, REEL_Y - REEL_H / 2 + i * 3, w, 3, gold, 255, 5)
    end
    self:layoutReel()
end

-- Món ở vị trí thứ index trên băng; chưa có thì lấp theo đúng tỉ lệ
function SkinSpinLayer:rowAt(index)
    if not self.mSeq[index] then
        self.mSeq[index] = SkinSpin.filler()
    end
    return self.mSeq[index]
end

-- mOffset: toạ độ trên băng đang nằm đúng dưới kim, thẻ index có tâm ở index * STEP
function SkinSpinLayer:layoutReel()
    local first = math.floor(self.mOffset / STEP) - math.floor(NODE_COUNT / 2)
    for index = first, first + NODE_COUNT - 1 do
        local card = self.mCards[index % NODE_COUNT + 1]
        card.index = index
        card.show(self:rowAt(index))
        local dx = index * STEP - self.mOffset
        card:setPosition(cc.p(CENTER_X + dx, REEL_H / 2))
        local near = math.max(0, 1 - math.abs(dx) / STEP)
        card:setScale(0.92 + 0.12 * near)
        card:setLocalZOrder(near > 0.5 and 2 or 1)
    end
    self.mSeq[first - 1] = nil
end

function SkinSpinLayer:step(dt)
    local spin = self.mSpin
    if not spin then
        if not self.mBusy then
            self.mOffset = self.mOffset + dt * 26
            self:layoutReel()
        end
        return
    end

    spin.time = spin.time + dt
    local p = math.min(1, spin.time / spin.duration)
    local before = math.floor(self.mOffset / STEP + 0.5)
    if spin.settle then
        self.mOffset = spin.from + (spin.to - spin.from) * p
    else
        self.mOffset = spin.from + (spin.to - spin.from) * (1 - (1 - p) ^ 4)
    end
    self:layoutReel()
    if math.floor(self.mOffset / STEP + 0.5) ~= before then
        local now = spin.time
        if now - (spin.lastTick or -1) >= 0.05 then
            spin.lastTick = now
            playEffect("sound_dianji2.mp3")
        end
    end
    if p < 1 then return end
    if not spin.settle then
        -- Dừng lệch trong ô rồi kéo về giữa
        self.mSpin = { from = self.mOffset, to = spin.index * STEP, time = 0, duration = 0.25, settle = true, done = spin.done }
        return
    end
    self.mSpin = nil
    performWithDelay(self, spin.done, 0.5)
end

-- Cho băng chạy và dừng ở món row
function SkinSpinLayer:spinTo(row, done)
    local index = math.floor(self.mOffset / STEP) + (self.mFast and 14 or 42)
    for i = index + 1, index + NODE_COUNT do self.mSeq[i] = nil end
    self.mSeq[index] = row
    self.mSpin = {
        index = index,
        from = self.mOffset,
        to = index * STEP + math.random(-58, 58),
        time = 0,
        duration = self.mFast and 1.6 or 6.5,
        done = done,
    }
end

-- Skin của đợt này đứng bên trái, kèm tỉ lệ và số mảnh đang có
function SkinSpinLayer:createSkin()
    for _, row in ipairs(SkinSpin.mPool) do
        if row.item.figure then self.mSkinRow = row end
    end
    local row = self.mSkinRow
    if not row then return end
    local color = SkinSpin.COLORS[row.tier]
    newBar(self.mBgSprite, 28, 22, 272, 292, cc.c3b(10, 6, 26), 170, 1)
    newBar(self.mBgSprite, 28, 310, 272, 4, color, 255, 2)
    ui.newEffect({
        parent = self.mBgSprite,
        effectName = "effect_ui_renwutupo_beijingguang",
        animation = "guang",
        position = cc.p(164, 206),
        scale = 0.42,
        loop = true,
    }):setLocalZOrder(1)
    local holder = cc.Node:create()
    holder:setPosition(cc.p(164, 118))
    self.mBgSprite:addChild(holder, 2)
    figure.createFigure({ figureName = row.item.figure, parent = holder, position = cc.p(0, 0), scale = 0.46 })
    local button = ui.newButton({
        normalImage = "null.png",
        size = cc.size(260, 190),
        position = cc.p(164, 212),
        clickAction = function()
            if not self.mBusy then self:showWin(row) end
        end,
    })
    self.mBgSprite:addChild(button, 3)
    newText(self.mBgSprite, row.item.name, 164, 96, 25, color)
    newText(self.mBgSprite, "Tỉ lệ " .. SkinSpin.rateText(row.rate), 164, 68, 19)
    self.mShardLabel = newText(self.mBgSprite, "", 164, 42, 19, cc.c3b(150, 255, 150))
end

function SkinSpinLayer:refreshShard()
    if not self.mShardLabel then return end
    if SkinSpin.ownsSkin(self.mSkinRow.item.id) then
        self.mShardLabel:setString("Đã có skin này")
    else
        local have, need = SkinSpin.shardCount(tonumber(self.mInfo.ShardId) or 0)
        self.mShardLabel:setString(string.format("Mảnh %d/%d", have, need) .. (have >= need and ", ghép ở Túi" or ""))
    end
end

-- Các quà mồi, món hiếm đứng trước; bấm vào xem tên
function SkinSpinLayer:createBaits()
    local baits = {}
    for _, row in ipairs(SkinSpin.mPool) do
        if row ~= self.mSkinRow then table.insert(baits, row) end
    end
    table.sort(baits, function(a, b)
        if a.tier ~= b.tier then return a.tier > b.tier end
        return a.res < b.res
    end)
    local cellW = math.max(72, math.min(98, 794 / math.max(1, #baits)))
    local list = ccui.ListView:create()
    list:setDirection(ccui.ScrollViewDir.horizontal)
    list:setBounceEnabled(true)
    list:setContentSize(cc.size(796, 126))
    list:setPosition(cc.p(316, 176))
    self.mBgSprite:addChild(list, 2)
    for _, row in ipairs(baits) do
        local cell = ccui.Layout:create()
        cell:setContentSize(cc.size(cellW, 126))
        local button = ui.newButton({
            normalImage = "c_1.png",
            position = cc.p(cellW / 2, 78),
            clickAction = function()
                ui.showFlashView({ text = SkinSpin.title(row.item) .. ", tỉ lệ " .. SkinSpin.rateText(row.rate) })
            end,
        })
        button:setScale((cellW - 6) / 90)
        button:setColor(SkinSpin.COLORS[row.tier])
        local image = cc.Sprite:create(row.item.image)
        if image then
            fitImage(image, 74)
            button:getExtendNode2():addChild(image)
        end
        if row.item.num > 1 then
            newText(button:getExtendNode2(), "x" .. row.item.num, 16, -31, 20)
        end
        cell:addChild(button)
        newText(cell, SkinSpin.rateText(row.rate), cellW / 2, 26, 18, SkinSpin.COLORS[row.tier])
        list:pushBackCustomItem(cell)
    end
end

function SkinSpinLayer:createButtons()
    self:createSpinButton(self.mBgSprite, "Quay 1 Lần", 500, 1)
    self:createSpinButton(self.mBgSprite, "Quay 10 Lần", 740, 10)

    local fast
    fast = ui.newButton({
        normalImage = "null.png",
        size = cc.size(200, 44),
        text = "Quay nhanh: Tắt",
        fontSize = 21,
        textColor = cc.c3b(200, 210, 240),
        position = cc.p(980, 72),
        clickAction = function()
            self.mFast = not self.mFast
            fast.mTitleLabel:setString(self.mFast and "Quay nhanh: Bật" or "Quay nhanh: Tắt")
        end,
    })
    self.mBgSprite:addChild(fast, 3)
end

-- Nút quay kèm giá; before: việc làm trước khi quay (đóng cảnh trúng)
function SkinSpinLayer:createSpinButton(parent, text, x, count, before)
    newPrice(parent, x, 118, self:priceOf(count))
    return newGreenButton(parent, text, x, 72, function()
        if self.mBusy or not self:canPay(count) then return end
        if before then before() end
        self:start(count)
    end)
end

function SkinSpinLayer:priceOf(count)
    return tonumber(count == 10 and self.mInfo.Price10 or self.mInfo.Price1) or 0
end

function SkinSpinLayer:canPay(count)
    if myDiamond() >= self:priceOf(count) then return true end
    ui.showFlashView({ text = "Không đủ Kim Cương" })
    return false
end

function SkinSpinLayer:start(count)
    if self.mBusy then return end
    self.mBusy = true
    -- Trong màn Sự Kiện nút đóng riêng này vốn đã ẩn, quay xong không được hiện lại
    local hadClose = self.mCloseButton:isVisible()
    self.mCloseButton:setVisible(false)

    local function finish()
        self.mBusy = false
        self.mCloseButton:setVisible(hadClose)
    end
    -- Máy chủ bốc xong và đã cộng skin rồi, băng chạy chỉ để xem
    HttpRequest("SkinSpin", "Draw", { count, self:priceOf(count) }, function(response)
        if tolua.isnull(self) or not self:getParent() then return end
        -- Lý do lỗi đã có thông báo chung của HttpClient
        local value = response and response.Status == 0 and response.Value
        local results = {}
        for _, one in ipairs(type(value) == "table" and value.Results or {}) do
            local item, tier = SkinSpin.item(one.Res), tonumber(one.Tier)
            if item and SkinSpin.COLORS[tier or 0] then
                table.insert(results, { res = one.Res, tier = tier, item = item, shard = tonumber(one.Shard) or 0 })
            end
        end
        self.mDiamondLabel:setString(FormatLargeNumbersWithDots(tostring(myDiamond())))
        if #results == 0 then
            finish()
            return
        end
        -- Quay 10 lần: băng dừng ở món hiếm nhất, sau đó hiện đủ 10 món
        local best = results[1]
        for _, one in ipairs(results) do
            if one.tier > best.tier then best = one end
        end
        self:spinTo(best, function()
            finish()
            self:refreshTop()
            if #results == 1 then
                self:showWin(best, true)
            else
                self:showMany(results)
            end
        end)
    end)
end

-- Một món đứng giữa màn hình. isWin: vừa quay trúng, không thì là xem trước skin
function SkinSpinLayer:showWin(row, isWin)
    local item = row.item
    local color = SkinSpin.COLORS[row.tier]
    local cover = newCover(self.mBgSprite, 244)

    if isWin then
        ui.newEffect({
            parent = cover,
            effectName = "effect_ui_renwutupo_beijingguang",
            animation = "guang",
            position = cc.p(CENTER_X, 410),
            scale = item.figure and 1 or 0.7,
            loop = true,
        })
        playEffect(row.tier >= 4 and "sound_chouka2.mp3" or "sound_kaibaoxiang.mp3")
    end
    if isWin and item.figure then
        local flash = cc.LayerColor:create(cc.c4b(255, 255, 255, 220), 3000, 2000)
        flash:setPosition(cc.p(-900, -600))
        cover:addChild(flash, 9)
        flash:runAction(cc.Sequence:create({ cc.FadeOut:create(0.35), cc.RemoveSelf:create() }))
    end

    local holder = cc.Node:create()
    cover:addChild(holder, 1)
    if item.figure then
        holder:setPosition(cc.p(CENTER_X, 266))
        figure.createFigure({ figureName = item.figure, parent = holder, position = cc.p(0, 0), scale = 0.85 })
    else
        holder:setPosition(cc.p(CENTER_X, 400))
        local image = cc.Sprite:create(item.image)
        if image then
            fitImage(image, 170)
            holder:addChild(image)
        end
    end
    holder:setScale(0.3)
    holder:runAction(cc.EaseBackOut:create(cc.ScaleTo:create(0.4, 1)))

    newText(cover, SkinSpin.title(item), CENTER_X, 200, 38, color)
    local note = ""
    if isWin and item.figure then
        note = row.shard > 0 and ("Đã có skin này, đổi thành " .. row.shard .. " mảnh") or "Bạn đã trúng skin!"
    elseif isWin and item.id == tonumber(self.mInfo.ShardId) then
        local have, need = SkinSpin.shardCount(item.id)
        note = string.format("Đang có %d/%d mảnh, đủ thì ghép ở Túi", have, need)
    elseif not isWin then
        note = "Tỉ lệ " .. SkinSpin.rateText(row.rate)
    end
    newText(cover, note, CENTER_X, 158, 22, cc.c3b(150, 255, 150))

    local function close() cover:removeFromParent() end
    if isWin then
        self:createSpinButton(cover, "Quay Tiếp", 448, 1, close)
        newGreenButton(cover, "Đóng", 688, 72, close)
    else
        newGreenButton(cover, "Đóng", CENTER_X, 72, close)
    end
end

function SkinSpinLayer:showMany(results)
    local cover = newCover(self.mBgSprite, 244)
    newText(cover, "KẾT QUẢ " .. #results .. " LẦN QUAY", CENTER_X, 594, 36, cc.c3b(255, 225, 130))
    for i, one in ipairs(results) do
        local card = newCard(one)
        local col, row = (i - 1) % 5, math.floor((i - 1) / 5)
        card:setPosition(cc.p(CENTER_X + (col - 2) * 172, 466 - row * 204))
        card:setScale(0)
        cover:addChild(card, 1)
        if one.shard > 0 then
            newBar(card, -CARD_W / 2 + 9, CARD_H / 2 - 35, CARD_W - 18, 26, cc.c3b(10, 8, 24), 170, 1)
            newText(card, "+" .. one.shard .. " mảnh", 0, CARD_H / 2 - 22, 18, cc.c3b(225, 228, 240))
        end
        local tier = one.tier
        card:runAction(cc.Sequence:create({
            cc.DelayTime:create(0.13 * i),
            cc.CallFunc:create(function()
                playEffect(tier >= 4 and "sound_chouka2.mp3" or "sound_dianji.mp3")
            end),
            cc.EaseBackOut:create(cc.ScaleTo:create(0.25, 1)),
        }))
    end
    local function close() cover:removeFromParent() end
    self:createSpinButton(cover, "Quay Tiếp", 448, #results, close)
    newGreenButton(cover, "Đóng", 688, 72, close)
end

return SkinSpinLayer
