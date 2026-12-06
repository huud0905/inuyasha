--[[
    文件名：BattleStatsLayer.lua
    描述：Bảng thống kê Sát thương / Hồi phục / Gánh chịu 2 phe sau trận đấu
         - BattleStatsLayer.new(params): Popup toàn màn hình 2 cột (940x540) dùng Scale9Sprite chuẩn
         - BattleStatsLayer.createInlinePanel(params): Bảng gọn gắn nửa phải màn hình kết thúc (520x415)
--]]

local BattleStatsLayer = class("BattleStatsLayer", function()
    local layer = cc.LayerColor:create(cc.c4b(0, 0, 0, 195))
    ui.registerSwallowTouch({ node = layer })
    return layer
end)

local METRICS = {
    {
        key   = "dmg",
        label = "Sát thương",
        short = "ST",
        color = cc.c4b(222, 66, 62, 255),
        textC = cc.c3b(200, 38, 34),
    },
    {
        key   = "heal",
        label = "Hồi phục",
        short = "HP",
        color = cc.c4b(46, 184, 92, 255),
        textC = cc.c3b(24, 138, 62),
    },
    {
        key   = "tank",
        label = "Gánh chịu",
        short = "Tank",
        color = cc.c4b(232, 162, 34, 255),
        textC = cc.c3b(176, 108, 12),
    },
}

local function getMetricMeta(key)
    for _, m in ipairs(METRICS) do
        if m.key == key then return m end
    end
    return METRICS[1]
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

local function createHeroStatRow(h, rankIdx, teamTotal, globalMax, meta, rowW, rowH, statsStages)
    local item = ccui.Layout:create()
    item:setContentSize(cc.size(rowW, rowH))

    local bgAlpha = (rankIdx % 2 == 1) and 38 or 18
    local rowBg = cc.LayerColor:create(cc.c4b(130, 96, 58, bgAlpha), rowW - 4, rowH - 4)
    rowBg:setPosition(cc.p(2, 2))
    item:addChild(rowBg)

    local avatarScale = (rowH <= 54) and 0.40 or 0.45
    local avatarX = (rowH <= 54) and 28 or 31
    local contentX = (rowH <= 54) and 56 or 62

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
        local boxSz = (rowH <= 54) and 36 or 40
        local badge = cc.LayerColor:create(cc.c4b(92, 68, 44, 210), boxSz, boxSz)
        badge:setPosition(cc.p(avatarX - boxSz * 0.5, (rowH - boxSz) * 0.5))
        item:addChild(badge)
        local rankLbl = ui.newLabel({
            text  = h.isPet and "PET" or tostring(rankIdx),
            size  = h.isPet and 13 or 18,
            font  = _FONT_PANGWA,
            color = ColorList.ccGold,
        })
        rankLbl:setPosition(cc.p(avatarX, rowH * 0.5))
        item:addChild(rankLbl)
    end

    local val = tonumber(h[meta.key]) or 0
    local pct = (teamTotal > 0) and (val * 100 / teamTotal) or 0
    local isMvp = (rankIdx == 1 and val > 0)

    local dispName = tostring(h.name or "Tướng")
    local tupo = tonumber(h.tupo) or 0
    if tupo > 0 and not string.find(dispName, "+", 1, true) then
        dispName = string.format("%s +%d", dispName, tupo)
    end
    if (tonumber(statsStages) or 1) > 1 and h.posId and h.posId >= 7 and h.stageIdx then
        dispName = string.format("[W%d] %s", h.stageIdx, dispName)
    end

    local topY = (rowH <= 54) and (rowH - 17) or (rowH - 19)
    local nameSize = (rowH <= 54) and 16 or 17
    local valSize = (rowH <= 54) and 15 or 16

    local nameLbl = ui.newLabel({
        text  = dispName,
        size  = nameSize,
        font  = _FONT_PANGWA,
        color = cc.c3b(52, 34, 20),
    })
    nameLbl:setAnchorPoint(cc.p(0, 0.5))
    nameLbl:setPosition(cc.p(contentX, topY))
    local maxNameW = math.max(110, rowW - contentX - (isMvp and 185 or 140))
    if nameLbl:getContentSize().width > maxNameW then
        nameLbl:setScale(maxNameW / nameLbl:getContentSize().width)
    end
    item:addChild(nameLbl)

    if isMvp then
        local nameRight = contentX + nameLbl:getContentSize().width * nameLbl:getScaleX()
        local mvpBg = cc.LayerColor:create(cc.c4b(226, 152, 22, 240), 38, 16)
        mvpBg:setPosition(cc.p(nameRight + 5, topY - 8))
        item:addChild(mvpBg)
        local mvpLbl = ui.newLabel({
            text  = "MVP",
            size  = 12,
            font  = _FONT_PANGWA,
            color = ColorList.ccWhite,
        })
        mvpLbl:setPosition(cc.p(nameRight + 24, topY))
        item:addChild(mvpLbl)
    end

    local valLbl = ui.newLabel({
        text  = string.format("%s (%.1f%%)", fmtStatNum(val), pct),
        size  = valSize,
        font  = _FONT_PANGWA,
        color = meta.textC,
    })
    valLbl:setAnchorPoint(cc.p(1, 0.5))
    valLbl:setPosition(cc.p(rowW - 8, topY))
    item:addChild(valLbl)

    local barW = rowW - contentX - 8
    local barH = (rowH <= 54) and 12 or 13
    local barY = (rowH <= 54) and 9 or 11

    local track = cc.LayerColor:create(cc.c4b(58, 44, 30, 170), barW, barH)
    track:setPosition(cc.p(contentX, barY))
    item:addChild(track)

    if val > 0 and globalMax > 0 then
        local fillW = math.max(5, math.min(barW, math.floor(barW * (val / globalMax))))
        local fill = cc.LayerColor:create(meta.color, fillW, barH)
        fill:setPosition(cc.p(contentX, barY))
        item:addChild(fill)
    end

    return item
end

local function styleTabBtn(btn, isActive, activeScale, idleScale)
    if not btn then return end
    if btn.loadTextures then
        local img = isActive and "c_7.png" or "c_8.png"
        pcall(btn.loadTextures, btn, img, img, img)
    end
    btn:setScale(isActive and activeScale or idleScale)
    btn:setOpacity(isActive and 255 or 200)
end

-- ============================================================================
-- 1. Popup toàn màn hình 2 cột song song (940 x 540, Scale9Sprite chuẩn)
-- ============================================================================
function BattleStatsLayer:ctor(params)
    params = params or {}
    self.mStats = params.stats or (BattleData and BattleData:getLastBattleStats()) or { ally = {}, enemy = {}, rounds = 0 }
    self.mIsWin = params.isWin
    self.mAllyName = tostring(params.allyName or (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta")
    self.mEnemyName = tostring(params.enemyName or "Phe Địch")
    self.mCurMetric = params.initialMetric or "dmg"
    self.mTabBtns = {}

    local w, h = 940, 540
    self.mBgSize = cc.size(w, h)

    local panel = cc.Node:create()
    panel:setContentSize(self.mBgSize)
    panel:setAnchorPoint(cc.p(0.5, 0.5))
    panel:ignoreAnchorPointForPosition(false)
    panel:setPosition(cc.p(display.cx, display.cy))
    panel:setScale(Adapter.MinScale)
    self:addChild(panel)
    self.mBgSprite = panel

    -- Khung gỗ/giấy giãn chuẩn 9-slice trên cả Web & Windows/Android/iOS Native
    local bg = ui.newScale9Sprite("c_43.png", self.mBgSize)
    bg:setPosition(cc.p(w * 0.5, h * 0.5))
    panel:addChild(bg)

    -- Tiêu đề nằm gọn giữa thanh gỗ nâu trên cùng
    local titleLbl = ui.newLabel({
        text         = "THỐNG KÊ TRẬN ĐẤU",
        size         = 26,
        font         = _FONT_PANGWA,
        color        = ColorList.ccWhite,
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    titleLbl:setPosition(cc.p(w * 0.5, h - 30))
    panel:addChild(titleLbl)

    -- Nút đóng nằm đúng góc trên phải của khung 940x540
    local closeBtn = ui.newButton({
        normalImage = "c_15.png",
        position    = cc.p(w - 26, h - 28),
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
    local headerY = h - 86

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

    local startX = w - 384
    for i, m in ipairs(METRICS) do
        local btn = ui.newButton({
            normalImage  = "c_8.png",
            text         = m.label,
            fontSize     = 20,
            textColor    = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position     = cc.p(startX + (i - 1) * 144, headerY),
            clickAction  = function()
                if self.mCurMetric ~= m.key then
                    self.mCurMetric = m.key
                    self:refreshView()
                end
            end,
        })
        btn:setScale(0.84)
        self.mBgSprite:addChild(btn)
        self.mTabBtns[m.key] = btn
    end

    local hLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 150), w - 48, 2)
    hLine:setPosition(cc.p(24, h - 114))
    self.mBgSprite:addChild(hLine)
end

function BattleStatsLayer:initColumns()
    local w = self.mBgSize.width
    local h = self.mBgSize.height
    local colW = 434
    local leftX = 24
    local rightX = w - 24 - colW
    local colTopY = h - 136
    local listH = h - 180

    -- Cột Phe Ta (Trái)
    local allyHdrBg = cc.LayerColor:create(cc.c4b(42, 138, 72, 42), colW, 32)
    allyHdrBg:setPosition(cc.p(leftX, colTopY - 16))
    self.mBgSprite:addChild(allyHdrBg)

    local allyTitle = ui.newLabel({
        text  = "PHE TA · " .. self.mAllyName,
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(20, 128, 54),
    })
    allyTitle:setAnchorPoint(cc.p(0, 0.5))
    allyTitle:setPosition(cc.p(leftX + 8, colTopY))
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

    -- Đường kẻ dọc ở giữa
    local vLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 140), 2, listH + 36)
    vLine:setPosition(cc.p(math.floor(w * 0.5) - 1, 22))
    self.mBgSprite:addChild(vLine)

    -- Cột Phe Địch (Phải)
    local enemyHdrBg = cc.LayerColor:create(cc.c4b(198, 52, 48, 42), colW, 32)
    enemyHdrBg:setPosition(cc.p(rightX, colTopY - 16))
    self.mBgSprite:addChild(enemyHdrBg)

    local enemyTitle = ui.newLabel({
        text  = "PHE ĐỊCH · " .. self.mEnemyName,
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(186, 38, 34),
    })
    enemyTitle:setAnchorPoint(cc.p(0, 0.5))
    enemyTitle:setPosition(cc.p(rightX + 8, colTopY))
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
        styleTabBtn(btn, mKey == key, 0.86, 0.78)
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
        self.mAllyList:pushBackCustomItem(createHeroStatRow(h, idx, allyTotal, globalMax, meta, 434, 58, self.mStats.stages))
    end
    self.mAllyList:forceDoLayout()

    self.mEnemyList:removeAllItems()
    for idx, h in ipairs(enemyList) do
        self.mEnemyList:pushBackCustomItem(createHeroStatRow(h, idx, enemyTotal, globalMax, meta, 434, 58, self.mStats.stages))
    end
    self.mEnemyList:forceDoLayout()
end

-- ============================================================================
-- 2. Bảng thống kê nhúng trực tiếp ở nửa phải màn kết thúc (520 x 418)
-- ============================================================================
function BattleStatsLayer.createInlinePanel(params)
    params = params or {}
    local stats = params.stats or (BattleData and BattleData:getLastBattleStats()) or { ally = {}, enemy = {}, rounds = 0 }
    local allyName = tostring(params.allyName or (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta")
    local enemyName = tostring(params.enemyName or "Đội Địch")
    local isWin = params.isWin

    local w = tonumber(params.width) or 520
    local h = tonumber(params.height) or 418

    local root = cc.Node:create()
    root:setContentSize(cc.size(w, h))
    root:setAnchorPoint(cc.p(0.5, 0.5))
    root:ignoreAnchorPointForPosition(false)

    local bg = ui.newScale9Sprite("c_43.png", cc.size(w, h))
    bg:setPosition(cc.p(w * 0.5, h * 0.5))
    root:addChild(bg)

    local rounds = tonumber(stats.rounds) or 0
    local titleStr = rounds > 0 and string.format("THỐNG KÊ · %d HIỆP", rounds) or "THỐNG KÊ TRẬN ĐẤU"
    local titleLbl = ui.newLabel({
        text         = titleStr,
        size         = 21,
        font         = _FONT_PANGWA,
        color        = ColorList.ccWhite,
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    titleLbl:setAnchorPoint(cc.p(0, 0.5))
    titleLbl:setPosition(cc.p(20, h - 28))
    root:addChild(titleLbl)

    local curSide = "ally"
    local curMetric = "dmg"

    -- Nút mở rộng 2 phe song song toàn màn hình
    local expandBtn = ui.newButton({
        normalImage  = "c_8.png",
        text         = "2 Phe",
        fontSize     = 19,
        textColor    = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        position     = cc.p(w - 58, h - 28),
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

    -- Hàng nút điều khiển: [Phe Ta][Phe Địch]  |  [ST][HP][Tank]
    local ctrlY = h - 76
    local sideBtns = {}
    local metricBtns = {}

    local listW = w - 36
    local listH = h - 144

    local teamHdrBg = cc.LayerColor:create(cc.c4b(42, 138, 72, 42), listW, 28)
    teamHdrBg:setPosition(cc.p(18, h - 122))
    root:addChild(teamHdrBg)

    local teamLbl = ui.newLabel({
        text  = "PHE TA · " .. allyName,
        size  = 17,
        font  = _FONT_PANGWA,
        color = cc.c3b(20, 128, 54),
    })
    teamLbl:setAnchorPoint(cc.p(0, 0.5))
    teamLbl:setPosition(cc.p(26, h - 108))
    root:addChild(teamLbl)

    local totalLbl = ui.newLabel({
        text  = "0",
        size  = 17,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 50, 32),
    })
    totalLbl:setAnchorPoint(cc.p(1, 0.5))
    totalLbl:setPosition(cc.p(w - 26, h - 108))
    root:addChild(totalLbl)

    local listView = ccui.ListView:create()
    listView:setDirection(ccui.ScrollViewDir.vertical)
    listView:setBounceEnabled(true)
    listView:setClippingEnabled(true)
    listView:setContentSize(cc.size(listW, listH))
    listView:setPosition(cc.p(18, 16))
    root:addChild(listView)

    local function refreshInline()
        local meta = getMetricMeta(curMetric)
        local key = meta.key

        styleTabBtn(sideBtns.ally, curSide == "ally", 0.66, 0.60)
        styleTabBtn(sideBtns.enemy, curSide == "enemy", 0.66, 0.60)
        for mKey, b in pairs(metricBtns) do
            styleTabBtn(b, mKey == key, 0.64, 0.58)
        end

        local allyList = collectEntries(stats.ally)
        local enemyList = collectEntries(stats.enemy)
        sortEntries(allyList, key)
        sortEntries(enemyList, key)

        local globalMax = 1
        for _, it in ipairs(allyList) do
            local v = tonumber(it[key]) or 0
            if v > globalMax then globalMax = v end
        end
        for _, it in ipairs(enemyList) do
            local v = tonumber(it[key]) or 0
            if v > globalMax then globalMax = v end
        end

        local activeList = (curSide == "ally") and allyList or enemyList
        local teamTotal = 0
        for _, it in ipairs(activeList) do
            teamTotal = teamTotal + (tonumber(it[key]) or 0)
        end

        if curSide == "ally" then
            teamHdrBg:setColor(cc.c3b(42, 138, 72))
            teamLbl:setColor(cc.c3b(20, 128, 54))
            teamLbl:setString("PHE TA · " .. allyName)
        else
            teamHdrBg:setColor(cc.c3b(198, 52, 48))
            teamLbl:setColor(cc.c3b(186, 38, 34))
            teamLbl:setString("PHE ĐỊCH · " .. enemyName)
        end
        teamLbl:setScale(1)
        if teamLbl:getContentSize().width > 310 then
            teamLbl:setScale(310 / teamLbl:getContentSize().width)
        end
        totalLbl:setString(fmtStatNum(teamTotal))

        listView:removeAllItems()
        for idx, it in ipairs(activeList) do
            listView:pushBackCustomItem(createHeroStatRow(it, idx, teamTotal, globalMax, meta, listW, 46, stats.stages))
        end
        listView:forceDoLayout()
    end

    local sideDefs = {
        { key = "ally",  label = "Phe Ta",   x = 68 },
        { key = "enemy", label = "Phe Địch", x = 166 },
    }
    for _, sd in ipairs(sideDefs) do
        local b = ui.newButton({
            normalImage  = "c_8.png",
            text         = sd.label,
            fontSize     = 20,
            textColor    = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position     = cc.p(sd.x, ctrlY),
            clickAction  = function()
                if curSide ~= sd.key then
                    curSide = sd.key
                    refreshInline()
                end
            end,
        })
        root:addChild(b)
        sideBtns[sd.key] = b
    end

    local mStartX = w - 224
    for i, m in ipairs(METRICS) do
        local b = ui.newButton({
            normalImage  = "c_8.png",
            text         = m.short,
            fontSize     = 20,
            textColor    = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position     = cc.p(mStartX + (i - 1) * 86, ctrlY),
            clickAction  = function()
                if curMetric ~= m.key then
                    curMetric = m.key
                    refreshInline()
                end
            end,
        })
        root:addChild(b)
        metricBtns[m.key] = b
    end

    refreshInline()
    return root
end

return BattleStatsLayer
