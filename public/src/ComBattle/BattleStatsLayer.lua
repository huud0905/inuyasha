--[[
    文件名：BattleStatsLayer.lua
    描述：Bảng thống kê Sát thương / Hồi phục / Gánh chịu 2 phe sau trận đấu
         - BattleStatsLayer.new(params): Popup toàn màn hình 2 cột (940x540) dùng Scale9Sprite chuẩn
         - BattleStatsLayer.createInlinePanel(params): Bảng 2 phe song song nhúng nửa phải màn Chiến Thắng (582x432)
--]]

local BattleStatsLayer = class("BattleStatsLayer", function()
    local layer = cc.LayerColor:create(cc.c4b(0, 0, 0, 195))
    ui.registerSwallowTouch({ node = layer })
    return layer
end)

local METRICS = {
    {
        key        = "dmg",
        label      = "Sát thương",
        short      = "Sát thương",
        barImg     = "fb_78.png",
        barColor   = cc.c4b(226, 56, 48, 255),
        glowColor  = cc.c4b(255, 196, 150, 165),
        darkValC   = cc.c3b(255, 132, 108),
        lightValC  = cc.c3b(198, 36, 30),
    },
    {
        key        = "heal",
        label      = "Hồi phục",
        short      = "Hồi phục",
        barImg     = "sy_50.png",
        barColor   = cc.c4b(48, 204, 102, 255),
        glowColor  = cc.c4b(200, 255, 210, 165),
        darkValC   = cc.c3b(112, 242, 148),
        lightValC  = cc.c3b(20, 138, 62),
    },
    {
        key        = "tank",
        label      = "Gánh chịu",
        short      = "Gánh chịu",
        barImg     = "sc_12.png",
        barColor   = cc.c4b(242, 178, 36, 255),
        glowColor  = cc.c4b(255, 245, 185, 175),
        darkValC   = cc.c3b(255, 214, 92),
        lightValC  = cc.c3b(176, 106, 10),
    },
}

local function getMetricMeta(key)
    for _, m in ipairs(METRICS) do
        if m.key == key then return m end
    end
    return METRICS[1]
end

local function makeScale9(filename, w, h, capRect)
    local sp = cc.Scale9Sprite:create(filename)
    if capRect and sp.setCapInsets then
        pcall(sp.setCapInsets, sp, capRect)
    end
    sp:setContentSize(cc.size(w, h))
    return sp
end

local function addHairlineRect(parent, x, y, w, h, color4b)
    local top = cc.LayerColor:create(color4b, w, 1)
    top:setPosition(cc.p(x, y + h - 1))
    parent:addChild(top)
    local bot = cc.LayerColor:create(color4b, w, 1)
    bot:setPosition(cc.p(x, y))
    parent:addChild(bot)
    local lft = cc.LayerColor:create(color4b, 1, h)
    lft:setPosition(cc.p(x, y))
    parent:addChild(lft)
    local rgt = cc.LayerColor:create(color4b, 1, h)
    rgt:setPosition(cc.p(x + w - 1, y))
    parent:addChild(rgt)
end

local function fmtStatNum(n)
    local v = tonumber(n) or 0
    if v < 0 then v = -v end
    local function trim(s)
        s = string.gsub(s, "(%.%d-)0+$", "%1")
        s = string.gsub(s, "%.$", "")
        return s
    end
    if v >= 1e12 then
        return trim(string.format("%.2f", v / 1e12)) .. "T"
    elseif v >= 1e9 then
        return trim(string.format("%.2f", v / 1e9)) .. "B"
    elseif v >= 1e6 then
        return trim(string.format("%.1f", v / 1e6)) .. "M"
    elseif v >= 1e3 then
        return trim(string.format("%.1f", v / 1e3)) .. "K"
    end
    return tostring(math.floor(v + 0.5))
end

local function collectEntries(tbl)
    local out = {}
    if type(tbl) ~= "table" then return out end
    for _, v in pairs(tbl) do
        if type(v) == "table" then
            table.insert(out, v)
        end
    end
    return out
end

local function sortEntries(list, key)
    table.sort(list, function(a, b)
        local va = tonumber(a[key]) or 0
        local vb = tonumber(b[key]) or 0
        if va ~= vb then return va > vb end
        local da = tonumber(a.dmg) or 0
        local db = tonumber(b.dmg) or 0
        if da ~= db then return da > db end
        return (tonumber(a.posId) or 0) < (tonumber(b.posId) or 0)
    end)
end

-- Thanh tiến trình bọc khung vàng fb_77 + texture gradient thật (fb_78 / sy_50 / sc_12) + độ bóng + % ở giữa
local function addStylizedStatBar(parent, x, y, barW, barH, val, globalMax, pct, meta)
    local frame = makeScale9("fb_77.png", barW, barH, cc.rect(14, 10, 432, 18))
    frame:setAnchorPoint(cc.p(0, 0.5))
    frame:setPosition(cc.p(x, y))
    parent:addChild(frame)

    local padX = 3
    local innerW = math.max(4, barW - padX * 2)
    local innerH = math.max(6, barH - 6)

    if val > 0 and globalMax > 0 then
        local ratio = math.max(0, math.min(1, val / globalMax))
        local fillW = math.max(6, math.floor(innerW * ratio))

        local okSp, fillSp = pcall(cc.Sprite.create, cc.Sprite, meta.barImg)
        if okSp and fillSp and fillSp:getContentSize().width > 0 then
            local sz = fillSp:getContentSize()
            fillSp:setAnchorPoint(cc.p(0, 0.5))
            fillSp:setPosition(cc.p(x + padX, y))
            fillSp:setScaleX(fillW / sz.width)
            fillSp:setScaleY(innerH / sz.height)
            parent:addChild(fillSp)
        else
            local fallback = cc.LayerColor:create(meta.barColor, fillW, innerH)
            fallback:setPosition(cc.p(x + padX, y - innerH * 0.5))
            parent:addChild(fallback)
        end

        -- Dải phản chiếu kính trên cùng thanh để nổi khối 3D
        local sheenH = math.max(2, math.floor(innerH * 0.28))
        local sheen = cc.LayerColor:create(cc.c4b(255, 255, 255, 68), fillW, sheenH)
        sheen:setPosition(cc.p(x + padX, y + innerH * 0.5 - sheenH))
        parent:addChild(sheen)

        -- Viền sáng đầu thanh (tip spark)
        if fillW >= 8 then
            local tip = cc.LayerColor:create(meta.glowColor, 2, innerH)
            tip:setPosition(cc.p(x + padX + fillW - 2, y - innerH * 0.5))
            parent:addChild(tip)
        end
    end

    local pctText = (val > 0) and string.format("%.1f%%", pct) or "0%"
    local pctLbl = ui.newLabel({
        text         = pctText,
        size         = (barH <= 18) and 12 or 13,
        font         = _FONT_PANGWA,
        color        = (val > 0) and ColorList.ccWhite or cc.c3b(175, 170, 162),
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    pctLbl:setPosition(cc.p(x + barW * 0.5, y + 1))
    parent:addChild(pctLbl)
end

-- Một dòng tướng (hỗ trợ cả dark theme trên màn Victory và light parchment trên popup 940x540)
local function createHeroStatRow(h, rankIdx, teamTotal, globalMax, meta, rowW, rowH, statsStages, isDark)
    local item = ccui.Layout:create()
    item:setContentSize(cc.size(rowW, rowH))

    local val = tonumber(h[meta.key]) or 0
    local pct = (teamTotal > 0) and (val * 100 / teamTotal) or 0
    local isMvp = (rankIdx == 1 and val > 0)

    local cardBgColor
    if isDark then
        if isMvp then
            cardBgColor = cc.c4b(196, 138, 28, 62)
        elseif rankIdx % 2 == 1 then
            cardBgColor = cc.c4b(255, 244, 218, 20)
        else
            cardBgColor = cc.c4b(10, 14, 22, 85)
        end
    else
        if isMvp then
            cardBgColor = cc.c4b(232, 174, 48, 52)
        elseif rankIdx % 2 == 1 then
            cardBgColor = cc.c4b(130, 96, 58, 34)
        else
            cardBgColor = cc.c4b(130, 96, 58, 14)
        end
    end
    local rowBg = cc.LayerColor:create(cardBgColor, rowW - 4, rowH - 4)
    rowBg:setPosition(cc.p(2, 2))
    item:addChild(rowBg)

    if isMvp then
        addHairlineRect(item, 2, 2, rowW - 4, rowH - 4, cc.c4b(245, 198, 72, isDark and 185 or 210))
    end

    local compact = (rowW < 320)
    local avatarScale = compact and 0.38 or 0.46
    local avatarX = compact and 24 or 31
    local contentX = compact and 48 or 64

    local hasAvatar = false
    local mid = tonumber(h.heroId) or 0
    if mid > 0 and HeroModel and HeroModel.items and HeroModel.items[mid] and type(createCardNode) == "function" then
        local okCard, card = pcall(createCardNode, {
            resourceTypeSub = ResourcetypeSub.eHero,
            modelId         = mid,
            fashionModelId  = tonumber(h.fashionModelId) or 0,
            cardShowAttrs   = { CardShowAttr.eBorder },
            isTouch         = false,
        })
        if okCard and card then
            card:setScale(avatarScale)
            card:setPosition(cc.p(avatarX, rowH * 0.5))
            item:addChild(card)
            hasAvatar = true
        end
    end
    if not hasAvatar then
        local boxSz = compact and 34 or 42
        local badge = cc.LayerColor:create(cc.c4b(74, 56, 38, 220), boxSz, boxSz)
        badge:setPosition(cc.p(avatarX - boxSz * 0.5, (rowH - boxSz) * 0.5))
        item:addChild(badge)
        local rankLbl = ui.newLabel({
            text  = h.isPet and "PET" or tostring(rankIdx),
            size  = h.isPet and 12 or 16,
            font  = _FONT_PANGWA,
            color = ColorList.ccGold,
        })
        rankLbl:setPosition(cc.p(avatarX, rowH * 0.5))
        item:addChild(rankLbl)
    end

    local dispName = tostring(h.name or "Tướng")
    local tupo = tonumber(h.tupo) or 0
    if tupo > 0 and not string.find(dispName, "+", 1, true) then
        dispName = string.format("%s +%d", dispName, tupo)
    end
    if (tonumber(statsStages) or 1) > 1 and h.posId and h.posId >= 7 and h.stageIdx then
        dispName = string.format("[W%d] %s", h.stageIdx, dispName)
    end

    local topY = compact and (rowH - 15) or (rowH - 17)
    local nameSize = compact and 14 or 17
    local valSize = compact and 14 or 17

    local nameLbl = ui.newLabel({
        text         = dispName,
        size         = nameSize,
        font         = _FONT_PANGWA,
        color        = isDark and ColorList.ccWhite or cc.c3b(52, 34, 20),
        needOutLine  = isDark,
        outlineColor = ColorList.ccOutline,
    })
    nameLbl:setAnchorPoint(cc.p(0, 0.5))
    nameLbl:setPosition(cc.p(contentX, topY))
    local reserveRight = compact and (isMvp and 96 or 64) or (isMvp and 148 or 106)
    local maxNameW = math.max(78, rowW - contentX - reserveRight)
    if nameLbl:getContentSize().width > maxNameW then
        nameLbl:setScale(maxNameW / nameLbl:getContentSize().width)
    end
    item:addChild(nameLbl)

    if isMvp then
        local nameRight = contentX + nameLbl:getContentSize().width * nameLbl:getScaleX()
        local mvpW = compact and 30 or 38
        local mvpH = compact and 14 or 16
        local mvpBg = cc.LayerColor:create(cc.c4b(232, 154, 18, 245), mvpW, mvpH)
        mvpBg:setPosition(cc.p(nameRight + 4, topY - mvpH * 0.5))
        item:addChild(mvpBg)
        addHairlineRect(item, nameRight + 4, topY - mvpH * 0.5, mvpW, mvpH, cc.c4b(255, 232, 140, 220))
        local mvpLbl = ui.newLabel({
            text  = "MVP",
            size  = compact and 10 or 12,
            font  = _FONT_PANGWA,
            color = ColorList.ccWhite,
        })
        mvpLbl:setPosition(cc.p(nameRight + 4 + mvpW * 0.5, topY))
        item:addChild(mvpLbl)
    end

    local valColor = isDark and meta.darkValC or meta.lightValC
    if val <= 0 then
        valColor = isDark and cc.c3b(165, 160, 152) or cc.c3b(135, 118, 100)
    end
    local valLbl = ui.newLabel({
        text         = fmtStatNum(val),
        size         = valSize,
        font         = _FONT_PANGWA,
        color        = valColor,
        needOutLine  = isDark,
        outlineColor = ColorList.ccOutline,
    })
    valLbl:setAnchorPoint(cc.p(1, 0.5))
    valLbl:setPosition(cc.p(rowW - 7, topY))
    item:addChild(valLbl)

    local barW = rowW - contentX - 7
    local barH = compact and 18 or 21
    local barY = compact and 15 or 18
    addStylizedStatBar(item, contentX, barY, barW, barH, val, globalMax, pct, meta)

    return item
end

-- Tab đồng kích thước c_9.png (xanh hoa văn Nhật) / c_10.png (nâu đồng), không bị phình ngang
local function styleUniformTab(btn, isActive, baseScale)
    if not btn then return end
    if btn.loadTextures then
        local img = isActive and "c_9.png" or "c_10.png"
        pcall(btn.loadTextures, btn, img, img, img)
    end
    btn:setScale(isActive and (baseScale * 1.04) or baseScale)
    btn:setOpacity(isActive and 255 or 210)
end

-- ============================================================================
-- 1. Popup toàn màn hình 2 cột song song (940 x 540, Scale9Sprite chuẩn)
-- ============================================================================
function BattleStatsLayer:ctor(params)
    params = params or {}
    self.mStats = params.stats or (BattleData and BattleData:getLastBattleStats()) or { ally = {}, enemy = {}, rounds = 0 }
    self.mIsWin = params.isWin
    self.mAllyName = tostring(params.allyName or (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta")
    self.mEnemyName = tostring(params.enemyName or "Đội Địch")
    self.mCurMetric = params.initialMetric or "dmg"
    self.mTabBtns = {}

    local w, h = 940, 540
    self.mBgSize = cc.size(w, h)

    local panel = cc.Node:create()
    panel:setContentSize(self.mBgSize)
    panel:setAnchorPoint(cc.p(0.5, 0.5))
    panel:ignoreAnchorPointForPosition(false)
    panel:setPosition(cc.p(Adapter.SafeCx or display.cx, Adapter.SafeCy or display.cy))
    panel:setScale(Adapter.SafeMinScale or Adapter.MinScale)
    self:addChild(panel)
    self.mBgSprite = panel

    -- Khung gỗ/giấy c_43.png (482x156) giãn chuẩn 9-slice bằng setCapInsets + setContentSize
    local bg = makeScale9("c_43.png", w, h, cc.rect(68, 62, 346, 36))
    bg:setPosition(cc.p(w * 0.5, h * 0.5))
    panel:addChild(bg)

    local titleLbl = ui.newLabel({
        text         = "THỐNG KÊ TRẬN ĐẤU",
        size         = 26,
        font         = _FONT_PANGWA,
        color        = ColorList.ccWhite,
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    titleLbl:setPosition(cc.p(w * 0.5, h - 28))
    panel:addChild(titleLbl)

    local closeBtn = ui.newButton({
        normalImage = "c_15.png",
        position    = cc.p(w - 28, h - 28),
        clickAction = function()
            self:removeFromParent()
        end,
    })
    panel:addChild(closeBtn, 10)
    self.mCloseButton = closeBtn

    self:initHeader()
    self:initColumns()
    self:refreshView()
end

function BattleStatsLayer:initHeader()
    local w = self.mBgSize.width
    local h = self.mBgSize.height
    local headerY = h - 84

    local statusText = ""
    local statusColor = ColorList.ccGold
    if self.mIsWin == true then
        statusText = "CHIẾN THẮNG"
        statusColor = cc.c3b(28, 145, 58)
    elseif self.mIsWin == false then
        statusText = "THẤT BẠI"
        statusColor = cc.c3b(198, 46, 46)
    end
    local rounds = tonumber(self.mStats.rounds) or 0
    local infoStr = statusText
    if rounds > 0 then
        infoStr = (infoStr ~= "" and (infoStr .. " · ") or "") .. string.format("%d Hiệp", rounds)
    end
    if infoStr ~= "" then
        local infoLbl = ui.newLabel({
            text         = infoStr,
            size         = 21,
            font         = _FONT_PANGWA,
            color        = statusColor,
            needOutLine  = true,
            outlineColor = ColorList.ccOutline,
        })
        infoLbl:setAnchorPoint(cc.p(0, 0.5))
        infoLbl:setPosition(cc.p(28, headerY))
        self.mBgSprite:addChild(infoLbl)
    end

    local startX = w - 356
    for i, m in ipairs(METRICS) do
        local btn = ui.newButton({
            normalImage  = "c_10.png",
            text         = m.label,
            fontSize     = 20,
            textColor    = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position     = cc.p(startX + (i - 1) * 134, headerY),
            clickAction  = function()
                if self.mCurMetric ~= m.key then
                    self.mCurMetric = m.key
                    self:refreshView()
                end
            end,
        })
        btn:setScale(0.80)
        self.mBgSprite:addChild(btn)
        self.mTabBtns[m.key] = btn
    end

    local hLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 150), w - 48, 2)
    hLine:setPosition(cc.p(24, h - 112))
    self.mBgSprite:addChild(hLine)
end

function BattleStatsLayer:initColumns()
    local w = self.mBgSize.width
    local h = self.mBgSize.height
    local colW = 434
    local leftX = 24
    local rightX = w - 24 - colW
    local colTopY = h - 134
    local listH = h - 178

    -- Cột Phe Ta (Trái)
    local allyHdrBg = cc.LayerColor:create(cc.c4b(42, 138, 72, 48), colW, 32)
    allyHdrBg:setPosition(cc.p(leftX, colTopY - 16))
    self.mBgSprite:addChild(allyHdrBg)
    local allyBar = cc.LayerColor:create(cc.c4b(36, 168, 78, 255), 4, 32)
    allyBar:setPosition(cc.p(leftX, colTopY - 16))
    self.mBgSprite:addChild(allyBar)

    local allyTitle = ui.newLabel({
        text  = "PHE TA · " .. self.mAllyName,
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(20, 128, 54),
    })
    allyTitle:setAnchorPoint(cc.p(0, 0.5))
    allyTitle:setPosition(cc.p(leftX + 12, colTopY))
    if allyTitle:getContentSize().width > 270 then
        allyTitle:setScale(270 / allyTitle:getContentSize().width)
    end
    self.mBgSprite:addChild(allyTitle)

    self.mAllyTotalLabel = ui.newLabel({
        text  = "0",
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 50, 32),
    })
    self.mAllyTotalLabel:setAnchorPoint(cc.p(1, 0.5))
    self.mAllyTotalLabel:setPosition(cc.p(leftX + colW - 8, colTopY))
    self.mBgSprite:addChild(self.mAllyTotalLabel)

    self.mAllyList = ccui.ListView:create()
    self.mAllyList:setDirection(ccui.ScrollViewDir.vertical)
    self.mAllyList:setBounceEnabled(true)
    self.mAllyList:setClippingEnabled(true)
    self.mAllyList:setContentSize(cc.size(colW, listH))
    self.mAllyList:setPosition(cc.p(leftX, 22))
    self.mBgSprite:addChild(self.mAllyList)

    local vLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 140), 2, listH + 36)
    vLine:setPosition(cc.p(math.floor(w * 0.5) - 1, 22))
    self.mBgSprite:addChild(vLine)

    -- Cột Phe Địch (Phải)
    local enemyHdrBg = cc.LayerColor:create(cc.c4b(198, 52, 48, 48), colW, 32)
    enemyHdrBg:setPosition(cc.p(rightX, colTopY - 16))
    self.mBgSprite:addChild(enemyHdrBg)
    local enemyBar = cc.LayerColor:create(cc.c4b(206, 48, 44, 255), 4, 32)
    enemyBar:setPosition(cc.p(rightX, colTopY - 16))
    self.mBgSprite:addChild(enemyBar)

    local enemyTitle = ui.newLabel({
        text  = "PHE ĐỊCH · " .. self.mEnemyName,
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(186, 38, 34),
    })
    enemyTitle:setAnchorPoint(cc.p(0, 0.5))
    enemyTitle:setPosition(cc.p(rightX + 12, colTopY))
    if enemyTitle:getContentSize().width > 270 then
        enemyTitle:setScale(270 / enemyTitle:getContentSize().width)
    end
    self.mBgSprite:addChild(enemyTitle)

    self.mEnemyTotalLabel = ui.newLabel({
        text  = "0",
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 50, 32),
    })
    self.mEnemyTotalLabel:setAnchorPoint(cc.p(1, 0.5))
    self.mEnemyTotalLabel:setPosition(cc.p(rightX + colW - 8, colTopY))
    self.mBgSprite:addChild(self.mEnemyTotalLabel)

    self.mEnemyList = ccui.ListView:create()
    self.mEnemyList:setDirection(ccui.ScrollViewDir.vertical)
    self.mEnemyList:setBounceEnabled(true)
    self.mEnemyList:setClippingEnabled(true)
    self.mEnemyList:setContentSize(cc.size(colW, listH))
    self.mEnemyList:setPosition(cc.p(rightX, 22))
    self.mBgSprite:addChild(self.mEnemyList)
end

function BattleStatsLayer:refreshView()
    local meta = getMetricMeta(self.mCurMetric)
    local key = meta.key

    for mKey, btn in pairs(self.mTabBtns) do
        styleUniformTab(btn, mKey == key, 0.78)
    end

    local allyList = collectEntries(self.mStats.ally)
    local enemyList = collectEntries(self.mStats.enemy)
    sortEntries(allyList, key)
    sortEntries(enemyList, key)

    local allyTotal, enemyTotal, globalMax = 0, 0, 1
    for _, h in ipairs(allyList) do
        local v = tonumber(h[key]) or 0
        allyTotal = allyTotal + v
        if v > globalMax then globalMax = v end
    end
    for _, h in ipairs(enemyList) do
        local v = tonumber(h[key]) or 0
        enemyTotal = enemyTotal + v
        if v > globalMax then globalMax = v end
    end

    self.mAllyTotalLabel:setString(fmtStatNum(allyTotal))
    self.mEnemyTotalLabel:setString(fmtStatNum(enemyTotal))

    self.mAllyList:removeAllItems()
    for idx, h in ipairs(allyList) do
        self.mAllyList:pushBackCustomItem(createHeroStatRow(h, idx, allyTotal, globalMax, meta, 434, 60, self.mStats.stages, false))
    end
    self.mAllyList:forceDoLayout()

    self.mEnemyList:removeAllItems()
    for idx, h in ipairs(enemyList) do
        self.mEnemyList:pushBackCustomItem(createHeroStatRow(h, idx, enemyTotal, globalMax, meta, 434, 60, self.mStats.stages, false))
    end
    self.mEnemyList:forceDoLayout()
end

-- ============================================================================
-- 2. Bảng thống kê 2 phe song song nhúng nửa phải màn Chiến Thắng (582 x 432)
-- ============================================================================
function BattleStatsLayer.createInlinePanel(params)
    params = params or {}
    local stats = params.stats or (BattleData and BattleData:getLastBattleStats()) or { ally = {}, enemy = {}, rounds = 0 }
    local allyName = tostring(params.allyName or (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta")
    local enemyName = tostring(params.enemyName or "Đội Địch")
    local isWin = params.isWin

    local w = tonumber(params.width) or 582
    local h = tonumber(params.height) or 432

    local root = cc.Node:create()
    root:setContentSize(cc.size(w, h))
    root:setAnchorPoint(cc.p(0.5, 0.5))
    root:ignoreAnchorPointForPosition(false)

    -- Khung mực tàu tối zd_4.png giãn chuẩn 9-slice hoà hợp với màn Chiến Thắng
    local bg = makeScale9("zd_4.png", w, h, cc.rect(24, 24, 66, 63))
    bg:setPosition(cc.p(w * 0.5, h * 0.5))
    bg:setOpacity(232)
    root:addChild(bg)

    -- Viền chỉ vàng mảnh tạo độ sắc nét
    addHairlineRect(root, 8, 8, w - 16, h - 16, cc.c4b(220, 178, 88, 125))

    -- Dải tiêu đề trên cùng
    local topStrip = cc.LayerColor:create(cc.c4b(36, 26, 18, 195), w - 18, 40)
    topStrip:setPosition(cc.p(9, h - 49))
    root:addChild(topStrip)
    local topSep = cc.LayerColor:create(cc.c4b(220, 178, 88, 145), w - 18, 1)
    topSep:setPosition(cc.p(9, h - 49))
    root:addChild(topSep)

    local rounds = tonumber(stats.rounds) or 0
    local titleStr = rounds > 0 and string.format("THỐNG KÊ · %d HIỆP", rounds) or "THỐNG KÊ TRẬN ĐẤU"
    local titleLbl = ui.newLabel({
        text         = titleStr,
        size         = 18,
        font         = _FONT_PANGWA,
        color        = cc.c3b(255, 226, 138),
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    titleLbl:setAnchorPoint(cc.p(0, 0.5))
    titleLbl:setPosition(cc.p(18, h - 29))
    root:addChild(titleLbl)

    local curMetric = "dmg"
    local metricBtns = {}
    local refreshInline

    -- 3 nút chuyển Sát thương / Hồi phục / Gánh chịu đồng kích thước c_9 / c_10
    local tabBaseX = 248
    local tabGap = 86
    for i, m in ipairs(METRICS) do
        local b = ui.newButton({
            normalImage  = "c_10.png",
            text         = m.short,
            fontSize     = 19,
            textColor    = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position     = cc.p(tabBaseX + (i - 1) * tabGap, h - 29),
            clickAction  = function()
                if curMetric ~= m.key then
                    curMetric = m.key
                    if refreshInline then refreshInline() end
                end
            end,
        })
        root:addChild(b)
        metricBtns[m.key] = b
    end

    -- Nút phóng to toàn màn hình 940x540
    local expandBtn = ui.newButton({
        normalImage  = "c_8.png",
        text         = "Phóng to",
        fontSize     = 17,
        textColor    = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        position     = cc.p(w - 50, h - 29),
        clickAction  = function()
            local running = cc.Director:getInstance():getRunningScene()
            if running then
                local modal = BattleStatsLayer.new({
                    stats         = stats,
                    allyName      = allyName,
                    enemyName     = enemyName,
                    isWin         = isWin,
                    initialMetric = curMetric,
                })
                running:addChild(modal, 500)
            end
        end,
    })
    expandBtn:setScale(0.62)
    root:addChild(expandBtn)

    -- Chia đôi 2 cột song song: PHE TA (trái) | PHE ĐỊCH (phải)
    local padSide = 14
    local midGap = 10
    local colW = math.floor((w - padSide * 2 - midGap) * 0.5)
    local leftX = padSide
    local rightX = padSide + colW + midGap
    local hdrY = h - 70
    local hdrH = 26
    local listH = h - 98

    -- Header Phe Ta
    local allyHdrBg = cc.LayerColor:create(cc.c4b(30, 134, 68, 120), colW, hdrH)
    allyHdrBg:setPosition(cc.p(leftX, hdrY - hdrH * 0.5))
    root:addChild(allyHdrBg)
    local allyAccent = cc.LayerColor:create(cc.c4b(72, 232, 120, 255), 3, hdrH)
    allyAccent:setPosition(cc.p(leftX, hdrY - hdrH * 0.5))
    root:addChild(allyAccent)

    local allyTitle = ui.newLabel({
        text         = "PHE TA · " .. allyName,
        size         = 15,
        font         = _FONT_PANGWA,
        color        = cc.c3b(136, 255, 166),
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    allyTitle:setAnchorPoint(cc.p(0, 0.5))
    allyTitle:setPosition(cc.p(leftX + 8, hdrY))
    if allyTitle:getContentSize().width > (colW - 76) then
        allyTitle:setScale((colW - 76) / allyTitle:getContentSize().width)
    end
    root:addChild(allyTitle)

    local allyTotalLbl = ui.newLabel({
        text         = "0",
        size         = 15,
        font         = _FONT_PANGWA,
        color        = cc.c3b(255, 224, 116),
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    allyTotalLbl:setAnchorPoint(cc.p(1, 0.5))
    allyTotalLbl:setPosition(cc.p(leftX + colW - 6, hdrY))
    root:addChild(allyTotalLbl)

    local allyList = ccui.ListView:create()
    allyList:setDirection(ccui.ScrollViewDir.vertical)
    allyList:setBounceEnabled(true)
    allyList:setClippingEnabled(true)
    allyList:setContentSize(cc.size(colW, listH))
    allyList:setPosition(cc.p(leftX, 12))
    root:addChild(allyList)

    -- Đường kẻ dọc vàng ngăn giữa 2 phe
    local vLine = cc.LayerColor:create(cc.c4b(220, 178, 88, 125), 2, listH + hdrH + 4)
    vLine:setPosition(cc.p(math.floor(w * 0.5) - 1, 12))
    root:addChild(vLine)

    -- Header Phe Địch
    local enemyHdrBg = cc.LayerColor:create(cc.c4b(182, 42, 38, 120), colW, hdrH)
    enemyHdrBg:setPosition(cc.p(rightX, hdrY - hdrH * 0.5))
    root:addChild(enemyHdrBg)
    local enemyAccent = cc.LayerColor:create(cc.c4b(255, 92, 82, 255), 3, hdrH)
    enemyAccent:setPosition(cc.p(rightX, hdrY - hdrH * 0.5))
    root:addChild(enemyAccent)

    local enemyTitle = ui.newLabel({
        text         = "PHE ĐỊCH · " .. enemyName,
        size         = 15,
        font         = _FONT_PANGWA,
        color        = cc.c3b(255, 148, 138),
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    enemyTitle:setAnchorPoint(cc.p(0, 0.5))
    enemyTitle:setPosition(cc.p(rightX + 8, hdrY))
    if enemyTitle:getContentSize().width > (colW - 76) then
        enemyTitle:setScale((colW - 76) / enemyTitle:getContentSize().width)
    end
    root:addChild(enemyTitle)

    local enemyTotalLbl = ui.newLabel({
        text         = "0",
        size         = 15,
        font         = _FONT_PANGWA,
        color        = cc.c3b(255, 224, 116),
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    enemyTotalLbl:setAnchorPoint(cc.p(1, 0.5))
    enemyTotalLbl:setPosition(cc.p(rightX + colW - 6, hdrY))
    root:addChild(enemyTotalLbl)

    local enemyList = ccui.ListView:create()
    enemyList:setDirection(ccui.ScrollViewDir.vertical)
    enemyList:setBounceEnabled(true)
    enemyList:setClippingEnabled(true)
    enemyList:setContentSize(cc.size(colW, listH))
    enemyList:setPosition(cc.p(rightX, 12))
    root:addChild(enemyList)

    refreshInline = function()
        local meta = getMetricMeta(curMetric)
        local key = meta.key

        for mKey, b in pairs(metricBtns) do
            styleUniformTab(b, mKey == key, 0.54)
        end

        local allyEntries = collectEntries(stats.ally)
        local enemyEntries = collectEntries(stats.enemy)
        sortEntries(allyEntries, key)
        sortEntries(enemyEntries, key)

        local allyTotal, enemyTotal, globalMax = 0, 0, 1
        for _, it in ipairs(allyEntries) do
            local v = tonumber(it[key]) or 0
            allyTotal = allyTotal + v
            if v > globalMax then globalMax = v end
        end
        for _, it in ipairs(enemyEntries) do
            local v = tonumber(it[key]) or 0
            enemyTotal = enemyTotal + v
            if v > globalMax then globalMax = v end
        end

        allyTotalLbl:setString(fmtStatNum(allyTotal))
        enemyTotalLbl:setString(fmtStatNum(enemyTotal))

        local rowH = 54
        allyList:removeAllItems()
        for idx, it in ipairs(allyEntries) do
            allyList:pushBackCustomItem(createHeroStatRow(it, idx, allyTotal, globalMax, meta, colW, rowH, stats.stages, true))
        end
        allyList:forceDoLayout()

        enemyList:removeAllItems()
        for idx, it in ipairs(enemyEntries) do
            enemyList:pushBackCustomItem(createHeroStatRow(it, idx, enemyTotal, globalMax, meta, colW, rowH, stats.stages, true))
        end
        enemyList:forceDoLayout()
    end

    refreshInline()
    return root
end

return BattleStatsLayer
