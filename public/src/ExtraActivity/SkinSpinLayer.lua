--[[
    文件名：SkinSpinLayer.lua
    描述：Vòng Quay Skin: băng thẻ chạy ngang rồi dừng ở skin trúng
--]]

require("Common.figure")
local SkinSpin = require("Data.SkinSpin")

local CARD_W, CARD_H, STEP = 146, 184, 158
local REEL_Y, REEL_H = 432, 208
local CENTER_X = 568
local NODE_COUNT = 11

--[[ 参数说明
    params:{
        roll: function(count, callback) gọi máy chủ quay, trả callback(danh sách mã skin), callback(nil) nếu lỗi.
              Không có roll thì là bản xem thử: bốc ngay trên máy, không trừ và không tặng gì.
    }
--]]
local SkinSpinLayer = class("SkinSpinLayer", function(params)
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

-- Thẻ skin, gốc toạ độ ở giữa thẻ; card.show(id) đổi sang skin khác
local function newCard(id)
    local card = cc.Node:create()
    local bg = ui.newScale9Sprite("c_1.png")
    bg:setContentSize(cc.size(CARD_W, CARD_H))
    card:addChild(bg)
    local head = cc.Sprite:create("tx_11.png")
    head:setScale(1.5)
    head:setPosition(cc.p(0, 24))
    card:addChild(head, 1)
    newBar(card, -CARD_W / 2 + 9, -CARD_H / 2 + 9, CARD_W - 18, 48, cc.c3b(10, 8, 24), 190, 1)
    local name = newText(card, "", 0, -CARD_H / 2 + 33, 18, nil, CARD_W - 20)

    function card.show(newId)
        local item = SkinSpin.item(newId)
        if card.id == newId or not item then return end
        card.id = newId
        local color = SkinSpin.TIERS[item.tier].color
        bg:setColor(color)
        head:setTexture(item.head)
        name:setString(item.name)
    end
    card.show(id)
    return card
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
    self.mRoll = params and params.roll
    self.mSeq = {}
    self.mOffset = 0
    self.mFast = false
    self.mSpin = nil
    self.mBusy = false

    local bg = cc.Sprite:create("profile_bg.jpg")
    if bg then
        bg:setScale(1136 / 1704)
        bg:setPosition(cc.p(568, 320))
        self.mBgSprite:addChild(bg, 0)
    end
    newBar(self.mBgSprite, 0, 0, 1136, 640, cc.c3b(14, 8, 36), 150)

    newText(self.mBgSprite, "VÒNG QUAY SKIN", 568, 594, 42, cc.c3b(255, 225, 130))
    if not self.mRoll then
        newText(self.mBgSprite, "Bản xem thử, chưa trừ và chưa tặng gì", 190, 594, 18, cc.c3b(190, 200, 235))
    end

    self:createReel()
    self:createPool()
    self:createButtons()

    local scheduler = cc.Director:getInstance():getScheduler()
    local entry
    local shown = false
    entry = scheduler:scheduleScriptFunc(function(dt)
        -- Bản web giữ lại đối tượng đã gỡ khỏi màn, isnull không nhận ra, nên xét thêm nút cha
        local closed = tolua.isnull(self) or (shown and not self:getParent())
        if not closed and self:getParent() then shown = true end
        if closed then
            scheduler:unscheduleScriptEntry(entry)
            return
        end
        self:step(math.min(tonumber(dt) or 1 / 60, 0.1))
    end, 0, false)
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
        local card = newCard(self:idAt(i - 1))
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

-- Skin ở vị trí thứ index trên băng; chưa có thì bốc theo đúng tỉ lệ
function SkinSpinLayer:idAt(index)
    if not self.mSeq[index] then
        self.mSeq[index] = SkinSpin.pick()
    end
    return self.mSeq[index]
end

-- mOffset: toạ độ trên băng đang nằm đúng dưới kim, thẻ index có tâm ở index * STEP
function SkinSpinLayer:layoutReel()
    local first = math.floor(self.mOffset / STEP) - math.floor(NODE_COUNT / 2)
    for index = first, first + NODE_COUNT - 1 do
        local card = self.mCards[index % NODE_COUNT + 1]
        card.index = index
        card.show(self:idAt(index))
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

-- Cho băng chạy và dừng ở skin id
function SkinSpinLayer:spinTo(id, done)
    local index = math.floor(self.mOffset / STEP) + (self.mFast and 14 or 42)
    for i = index + 1, index + NODE_COUNT do self.mSeq[i] = nil end
    self.mSeq[index] = id
    self.mSpin = {
        index = index,
        from = self.mOffset,
        to = index * STEP + math.random(-58, 58),
        time = 0,
        duration = self.mFast and 1.6 or 6.5,
        done = done,
    }
end

function SkinSpinLayer:createPool()
    -- Bậc và tỉ lệ
    local width = 1010 / #SkinSpin.TIERS
    for i, tier in ipairs(SkinSpin.TIERS) do
        local x = 63 + (i - 0.5) * width
        newBar(self.mBgSprite, x - 92, 272, 184, 30, cc.c3b(10, 6, 26), 170, 1)
        newBar(self.mBgSprite, x - 92, 272, 6, 30, tier.color, 255, 2)
        newText(self.mBgSprite, string.format("%s  %s%%", tier.name, tostring(tier.rate / 100)), x + 2, 287, 19, tier.color)
    end

    local list = ccui.ListView:create()
    list:setDirection(ccui.ScrollViewDir.horizontal)
    list:setBounceEnabled(true)
    list:setContentSize(cc.size(1080, 104))
    list:setPosition(cc.p(28, 156))
    self.mBgSprite:addChild(list, 2)
    -- Bậc hiếm nhất đứng trước
    for tier = #SkinSpin.POOL, 1, -1 do
        for _, id in ipairs(SkinSpin.POOL[tier]) do
            local item = SkinSpin.item(id)
            if item then
                local cell = ccui.Layout:create()
                cell:setContentSize(cc.size(95, 104))
                local button = ui.newButton({
                    normalImage = "c_1.png",
                    position = cc.p(47, 52),
                    clickAction = function()
                        if not self.mBusy then self:showSkin(id) end
                    end,
                })
                button:setColor(SkinSpin.TIERS[tier].color)
                local head = cc.Sprite:create(item.head)
                if head then button:getExtendNode2():addChild(head) end
                cell:addChild(button)
                if SkinSpin.ownCount(id) > 0 then
                    newText(cell, "Đã có", 47, 18, 16, cc.c3b(150, 255, 150))
                end
                list:pushBackCustomItem(cell)
            end
        end
    end
end

function SkinSpinLayer:createButtons()
    newGreenButton(self.mBgSprite, "Quay 1 Lần", 448, 88, function() self:start(1) end)
    newGreenButton(self.mBgSprite, "Quay 10 Lần", 688, 88, function() self:start(10) end)

    local fast
    fast = ui.newButton({
        normalImage = "null.png",
        size = cc.size(200, 44),
        text = "Quay nhanh: Tắt",
        fontSize = 21,
        textColor = cc.c3b(200, 210, 240),
        position = cc.p(960, 88),
        clickAction = function()
            self.mFast = not self.mFast
            fast.mTitleLabel:setString(self.mFast and "Quay nhanh: Bật" or "Quay nhanh: Tắt")
        end,
    })
    self.mBgSprite:addChild(fast, 3)
end

function SkinSpinLayer:start(count)
    if self.mBusy then return end
    self.mBusy = true
    self.mCloseButton:setVisible(false)

    local function finish()
        self.mBusy = false
        self.mCloseButton:setVisible(true)
    end
    local function onResult(ids)
        if tolua.isnull(self) then return end
        -- Bỏ mã skin mà bản game này chưa có
        local known = {}
        for _, id in ipairs(type(ids) == "table" and ids or {}) do
            if SkinSpin.item(id) then table.insert(known, id) end
        end
        ids = known
        if #ids == 0 then
            finish()
            return
        end
        -- Quay 10 lần: băng dừng ở món hiếm nhất, sau đó hiện đủ 10 món
        local best = ids[1]
        for _, id in ipairs(ids) do
            if SkinSpin.item(id).tier > SkinSpin.item(best).tier then best = id end
        end
        self:spinTo(best, function()
            finish()
            if #ids == 1 then
                self:showSkin(best, true)
            else
                self:showMany(ids)
            end
        end)
    end

    if self.mRoll then
        self.mRoll(count, onResult)
    else
        local ids = {}
        for i = 1, count do ids[i] = SkinSpin.pick() end
        onResult(ids)
    end
end

-- Skin đứng giữa màn hình. isWin: vừa quay trúng, ngược lại là xem trước
function SkinSpinLayer:showSkin(id, isWin)
    local item = SkinSpin.item(id)
    if not item then return end
    local tier = SkinSpin.TIERS[item.tier]
    local cover = newCover(self.mBgSprite, 244)

    if isWin then
        ui.newEffect({
            parent = cover,
            effectName = "effect_ui_renwutupo_beijingguang",
            animation = "guang",
            position = cc.p(CENTER_X, 410),
            loop = true,
        })
        local flash = cc.LayerColor:create(cc.c4b(255, 255, 255, 220), 3000, 2000)
        flash:setPosition(cc.p(-900, -600))
        cover:addChild(flash, 9)
        flash:runAction(cc.Sequence:create({ cc.FadeOut:create(0.35), cc.RemoveSelf:create() }))
        playEffect(item.tier >= 4 and "sound_chouka2.mp3" or "sound_kaibaoxiang.mp3")
    end

    local holder = cc.Node:create()
    holder:setPosition(cc.p(CENTER_X, 266))
    cover:addChild(holder, 1)
    figure.createFigure({ figureName = item.figure, parent = holder, position = cc.p(0, 0), scale = 0.85 })
    holder:setScale(0.3)
    holder:runAction(cc.EaseBackOut:create(cc.ScaleTo:create(0.4, 1)))

    newText(cover, tier.name, CENTER_X, 232, 22, tier.color)
    newText(cover, item.name, CENTER_X, 192, 40, tier.color)
    local owned = SkinSpin.ownCount(id)
    if isWin or owned > 0 then
        newText(cover, owned > 0 and "Đã có skin này" or "Skin mới!", CENTER_X, 150, 22, owned > 0 and cc.c3b(200, 205, 225) or cc.c3b(150, 255, 150))
    end

    if isWin then
        newGreenButton(cover, "Quay Tiếp", 448, 80, function()
            cover:removeFromParent()
            self:start(1)
        end)
        newGreenButton(cover, "Đóng", 688, 80, function() cover:removeFromParent() end)
    else
        newGreenButton(cover, "Đóng", CENTER_X, 80, function() cover:removeFromParent() end)
    end
end

function SkinSpinLayer:showMany(ids)
    local cover = newCover(self.mBgSprite, 244)
    newText(cover, "KẾT QUẢ " .. #ids .. " LẦN QUAY", CENTER_X, 588, 36, cc.c3b(255, 225, 130))
    for i, id in ipairs(ids) do
        local card = newCard(id)
        local col, row = (i - 1) % 5, math.floor((i - 1) / 5)
        card:setPosition(cc.p(CENTER_X + (col - 2) * 172, 450 - row * 206))
        card:setScale(0)
        cover:addChild(card, 1)
        local tier = SkinSpin.item(id).tier
        if SkinSpin.ownCount(id) == 0 then
            newText(card, "MỚI", -46, 76, 18, cc.c3b(150, 255, 150))
        end
        card:runAction(cc.Sequence:create({
            cc.DelayTime:create(0.13 * i),
            cc.CallFunc:create(function()
                playEffect(tier >= 4 and "sound_chouka2.mp3" or "sound_dianji.mp3")
            end),
            cc.EaseBackOut:create(cc.ScaleTo:create(0.25, 1)),
        }))
    end
    newGreenButton(cover, "Quay Tiếp", 448, 80, function()
        cover:removeFromParent()
        self:start(10)
    end)
    newGreenButton(cover, "Đóng", 688, 80, function() cover:removeFromParent() end)
end

return SkinSpinLayer
