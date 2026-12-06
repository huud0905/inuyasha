--[[
    文件名：BattleStatsLayer.lua
    描述：Bảng thống kê Sát thương / Hồi phục / Gánh chịu 2 phe sau trận đấu
--]]

local BattleStatsLayer = class("BattleStatsLayer", function()
    return require("Common.ModalColorLayer").new({
        color4B       = cc.c4b(0, 0, 0, 195),
        bgImage       = "c_43.png",
        bgSize        = cc.size(960, 560),
        title         = "THỐNG KÊ TRẬN ĐẤU",
        closeBtnImage = "c_15.png",
    })
end)

local METRICS = {
    {
        key   = "dmg",
        label = "Sát thương",
        color = cc.c4b(222, 66, 62, 255),
        textC = cc.c3b(200, 38, 34),
    },
    {
        key   = "heal",
        label = "Hồi phục",
        color = cc.c4b(46, 184, 92, 255),
        textC = cc.c3b(24, 138, 62),
    },
    {
        key   = "tank",
        label = "Gánh chịu",
        color = cc.c4b(232, 162, 34, 255),
        textC = cc.c3b(176, 108, 12),
    },
}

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

function BattleStatsLayer:ctor(params)
    params = params or {}
    self.mStats = params.stats or (BattleData and BattleData:getLastBattleStats()) or { ally = {}, enemy = {}, rounds = 0 }
    self.mIsWin = params.isWin
    self.mAllyName = tostring(params.allyName or (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta")
    self.mEnemyName = tostring(params.enemyName or "Phe Địch")
    self.mCurMetric = "dmg"
    self.mTabBtns = {}

    if self.mCloseButton and self.mBgSize then
        self.mCloseButton:setPosition(cc.p(self.mBgSize.width - 28, self.mBgSize.height - 28))
    end

    self:initHeader()
    self:initColumns()
    self:refreshView()
end

function BattleStatsLayer:initHeader()
    local w = self.mBgSize.width
    local h = self.mBgSize.height
    local headerY = h - 82

    -- Kết quả + Số hiệp bên trái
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
            text        = infoStr,
            size        = 22,
            font        = _FONT_PANGWA,
            color       = statusColor,
            needOutLine = true,
            outlineColor = ColorList.ccOutline,
        })
        infoLbl:setAnchorPoint(cc.p(0, 0.5))
        infoLbl:setPosition(cc.p(30, headerY))
        self.mBgSprite:addChild(infoLbl)
    end

    -- 3 nút chuyển chỉ số: Sát thương / Hồi phục / Gánh chịu
    local startX = w - 418
    for i, m in ipairs(METRICS) do
        local btn = ui.newButton({
            normalImage = "c_8.png",
            text        = m.label,
            fontSize    = 20,
            textColor   = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position    = cc.p(startX + (i - 1) * 144, headerY),
            clickAction = function()
                if self.mCurMetric ~= m.key then
                    self.mCurMetric = m.key
                    self:refreshView()
                end
            end,
        })
        btn:setScale(0.86)
        self.mBgSprite:addChild(btn)
        self.mTabBtns[m.key] = btn
    end

    -- Đường kẻ ngang ngăn header
    local hLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 150), w - 52, 2)
    hLine:setPosition(cc.p(26, h - 112))
    self.mBgSprite:addChild(hLine)
end

function BattleStatsLayer:initColumns()
    local w = self.mBgSize.width
    local h = self.mBgSize.height
    local colW = 442
    local colTopY = h - 134
    local listH = h - 178

    -- Tiêu đề cột Phe Ta (Trái)
    local allyHdrBg = cc.LayerColor:create(cc.c4b(42, 138, 72, 42), colW, 34)
    allyHdrBg:setPosition(cc.p(26, colTopY - 17))
    self.mBgSprite:addChild(allyHdrBg)

    local allyTitle = ui.newLabel({
        text  = "PHE TA · " .. self.mAllyName,
        size  = 20,
        font  = _FONT_PANGWA,
        color = cc.c3b(20, 128, 54),
    })
    allyTitle:setAnchorPoint(cc.p(0, 0.5))
    allyTitle:setPosition(cc.p(34, colTopY))
    if allyTitle:getContentSize().width > 280 then
        allyTitle:setScale(280 / allyTitle:getContentSize().width)
    end
    self.mBgSprite:addChild(allyTitle)

    self.mAllyTotalLabel = ui.newLabel({
        text  = "0",
        size  = 20,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 50, 32),
    })
    self.mAllyTotalLabel:setAnchorPoint(cc.p(1, 0.5))
    self.mAllyTotalLabel:setPosition(cc.p(26 + colW - 8, colTopY))
    self.mBgSprite:addChild(self.mAllyTotalLabel)

    self.mAllyList = ccui.ListView:create()
    self.mAllyList:setDirection(ccui.ScrollViewDir.vertical)
    self.mAllyList:setBounceEnabled(true)
    self.mAllyList:setClippingEnabled(true)
    self.mAllyList:setContentSize(cc.size(colW, listH))
    self.mAllyList:setPosition(cc.p(26, 24))
    self.mBgSprite:addChild(self.mAllyList)

    -- Đường kẻ dọc phân tách 2 phe
    local vLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 140), 2, listH + 38)
    vLine:setPosition(cc.p(math.floor(w * 0.5) - 1, 24))
    self.mBgSprite:addChild(vLine)

    -- Tiêu đề cột Phe Địch (Phải)
    local rightX = w - 26 - colW
    local enemyHdrBg = cc.LayerColor:create(cc.c4b(198, 52, 48, 42), colW, 34)
    enemyHdrBg:setPosition(cc.p(rightX, colTopY - 17))
    self.mBgSprite:addChild(enemyHdrBg)

    local enemyTitle = ui.newLabel({
        text  = "PHE ĐỊCH · " .. self.mEnemyName,
        size  = 20,
        font  = _FONT_PANGWA,
        color = cc.c3b(186, 38, 34),
    })
    enemyTitle:setAnchorPoint(cc.p(0, 0.5))
    enemyTitle:setPosition(cc.p(rightX + 8, colTopY))
    if enemyTitle:getContentSize().width > 280 then
        enemyTitle:setScale(280 / enemyTitle:getContentSize().width)
    end
    self.mBgSprite:addChild(enemyTitle)

    self.mEnemyTotalLabel = ui.newLabel({
        text  = "0",
        size  = 20,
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
    self.mEnemyList:setPosition(cc.p(rightX, 24))
    self.mBgSprite:addChild(self.mEnemyList)
end

function BattleStatsLayer:getMetricMeta()
    for _, m in ipairs(METRICS) do
        if m.key == self.mCurMetric then return m end
    end
    return METRICS[1]
end

function BattleStatsLayer:createHeroRow(h, rankIdx, teamTotal, globalMax, meta)
    local rowW = 442
    local rowH = 62
    local item = ccui.Layout:create()
    item:setContentSize(cc.size(rowW, rowH))

    -- Nền dòng xen kẽ nhẹ
    local bgAlpha = (rankIdx % 2 == 1) and 38 or 18
    local rowBg = cc.LayerColor:create(cc.c4b(130, 96, 58, bgAlpha), rowW - 4, rowH - 4)
    rowBg:setPosition(cc.p(2, 2))
    item:addChild(rowBg)

    -- Avatar tướng (hoặc huy hiệu hạng nếu là Sủng Vật / NPC không có trong HeroModel)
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
            card:setScale(0.46)
            card:setPosition(cc.p(32, rowH * 0.5))
            item:addChild(card)
            hasAvatar = true
        end
    end
    if not hasAvatar then
        local badge = cc.LayerColor:create(cc.c4b(92, 68, 44, 210), 42, 42)
        badge:setPosition(cc.p(11, 10))
        item:addChild(badge)
        local rankLbl = ui.newLabel({
            text  = h.isPet and "PET" or tostring(rankIdx),
            size  = h.isPet and 15 or 20,
            font  = _FONT_PANGWA,
            color = ColorList.ccGold,
        })
        rankLbl:setPosition(cc.p(32, rowH * 0.5))
        item:addChild(rankLbl)
    end

    local val = tonumber(h[meta.key]) or 0
    local pct = (teamTotal > 0) and (val * 100 / teamTotal) or 0
    local isMvp = (rankIdx == 1 and val > 0)

    -- Tên tướng + bậc đột phá + nhãn MVP
    local dispName = tostring(h.name or "Tướng")
    local tupo = tonumber(h.tupo) or 0
    if tupo > 0 and not string.find(dispName, "+", 1, true) then
        dispName = string.format("%s +%d", dispName, tupo)
    end
    if (tonumber(self.mStats.stages) or 1) > 1 and h.posId and h.posId >= 7 and h.stageIdx then
        dispName = string.format("[W%d] %s", h.stageIdx, dispName)
    end

    local nameLbl = ui.newLabel({
        text  = dispName,
        size  = 18,
        font  = _FONT_PANGWA,
        color = cc.c3b(52, 34, 20),
    })
    nameLbl:setAnchorPoint(cc.p(0, 0.5))
    nameLbl:setPosition(cc.p(64, 42))
    local maxNameW = isMvp and 156 or 200
    if nameLbl:getContentSize().width > maxNameW then
        nameLbl:setScale(maxNameW / nameLbl:getContentSize().width)
    end
    item:addChild(nameLbl)

    if isMvp then
        local nameRight = 64 + nameLbl:getContentSize().width * nameLbl:getScaleX()
        local mvpBg = cc.LayerColor:create(cc.c4b(226, 152, 22, 240), 42, 18)
        mvpBg:setPosition(cc.p(nameRight + 6, 33))
        item:addChild(mvpBg)
        local mvpLbl = ui.newLabel({
            text  = "MVP",
            size  = 13,
            font  = _FONT_PANGWA,
            color = ColorList.ccWhite,
        })
        mvpLbl:setPosition(cc.p(nameRight + 27, 42))
        item:addChild(mvpLbl)
    end

    -- Số liệu + % bên phải
    local valLbl = ui.newLabel({
        text  = string.format("%s (%.1f%%)", fmtStatNum(val), pct),
        size  = 17,
        font  = _FONT_PANGWA,
        color = meta.textC,
    })
    valLbl:setAnchorPoint(cc.p(1, 0.5))
    valLbl:setPosition(cc.p(rowW - 10, 42))
    item:addChild(valLbl)

    -- Thanh tỷ lệ tiến trình (so theo globalMax giữa cả 2 phe)
    local barX = 64
    local barY = 12
    local barW = rowW - barX - 10
    local barH = 14

    local track = cc.LayerColor:create(cc.c4b(58, 44, 30, 170), barW, barH)
    track:setPosition(cc.p(barX, barY))
    item:addChild(track)

    if val > 0 and globalMax > 0 then
        local fillW = math.max(6, math.min(barW, math.floor(barW * (val / globalMax))))
        local fill = cc.LayerColor:create(meta.color, fillW, barH)
        fill:setPosition(cc.p(barX, barY))
        item:addChild(fill)
    end

    return item
end

function BattleStatsLayer:refreshView()
    local meta = self:getMetricMeta()
    local key = meta.key

    -- Cập nhật trạng thái nổi bật cho 3 nút tab
    for mKey, btn in pairs(self.mTabBtns) do
        local isActive = (mKey == key)
        if btn.loadTextures then
            local img = isActive and "c_7.png" or "c_8.png"
            pcall(btn.loadTextures, btn, img, img, img)
        end
        btn:setScale(isActive and 0.90 or 0.82)
        btn:setOpacity(isActive and 255 or 205)
    end

    local allyList = collectEntries(self.mStats.ally)
    local enemyList = collectEntries(self.mStats.enemy)

    local function sortList(list)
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
    sortList(allyList)
    sortList(enemyList)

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
        self.mAllyList:pushBackCustomItem(self:createHeroRow(h, idx, allyTotal, globalMax, meta))
    end
    self.mAllyList:forceDoLayout()

    self.mEnemyList:removeAllItems()
    for idx, h in ipairs(enemyList) do
        self.mEnemyList:pushBackCustomItem(self:createHeroRow(h, idx, enemyTotal, globalMax, meta))
    end
    self.mEnemyList:forceDoLayout()
end

return BattleStatsLayer
