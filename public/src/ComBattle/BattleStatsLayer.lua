--[[
    文件名：BattleStatsLayer.lua
    描述：Bảng thống kê Sát thương / Hồi phục / Gánh chịu 2 phe chuẩn phong cách Nhật Bản InuYasha
         - Hỗ trợ cả Tổng Trận, Tổng Quan Từng Hiệp (so sánh 2 phe mỗi hiệp) và chi tiết từng Hiệp riêng lẻ
         - Khung cuộn giấy c_43.png (đầu gỗ sóng Seigaiha + giấy da kem hoa văn góc)
         - Tab mây Nhật c_9.png / c_10.png đồng kích thước, chữ rõ nét
         - Thanh tiến trình nét mực tàu zdjs_12.png đồng bộ với thanh EXP của game + gradient fb_78 / sy_50 / sc_12
--]]

local BattleStatsLayer = class("BattleStatsLayer", function()
    local layer = cc.LayerColor:create(cc.c4b(0, 0, 0, 195))
    ui.registerSwallowTouch({ node = layer })
    return layer
end)

local METRICS = {
    {
        key       = "dmg",
        label     = "Sát thương",
        barImg    = "fb_78.png",
        barColor  = cc.c4b(214, 46, 40, 255),
        valColor  = cc.c3b(192, 34, 28),
    },
    {
        key       = "heal",
        label     = "Hồi phục",
        barImg    = "sy_50.png",
        barColor  = cc.c4b(36, 178, 86, 255),
        valColor  = cc.c3b(20, 134, 58),
    },
    {
        key       = "tank",
        label     = "Gánh chịu",
        barImg    = "sc_12.png",
        barColor  = cc.c4b(226, 154, 26, 255),
        valColor  = cc.c3b(176, 102, 8),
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

local function getSortedRoundNums(stats)
    local out = {}
    if type(stats) ~= "table" or type(stats.byRound) ~= "table" then
        return out
    end
    local seen = {}
    if type(stats.roundOrder) == "table" then
        for _, r in ipairs(stats.roundOrder) do
            local rn = tonumber(r)
            if rn and stats.byRound[rn] and not seen[rn] then
                seen[rn] = true
                table.insert(out, rn)
            end
        end
    end
    for k, _ in pairs(stats.byRound) do
        local rn = tonumber(k)
        if rn and not seen[rn] then
            seen[rn] = true
            table.insert(out, rn)
        end
    end
    table.sort(out)
    return out
end

local function formatRoundLabel(stats, roundObj, compact)
    local totalR = tonumber(roundObj and roundObj.round) or 1
    local stages = tonumber(stats and stats.stages) or 1
    if stages > 1 and roundObj and roundObj.stageIdx and roundObj.stageRound then
        return string.format("W%d·H%d", tonumber(roundObj.stageIdx) or 1, tonumber(roundObj.stageRound) or totalR)
    end
    if compact then
        return string.format("H%d", totalR)
    end
    return string.format("Hiệp %d", totalR)
end

local function mergeHeroForRound(base, rData)
    return {
        key            = base.key,
        posId          = base.posId,
        stageIdx       = base.stageIdx,
        heroId         = base.heroId,
        name           = base.name,
        quality        = base.quality,
        tupo           = base.tupo,
        fashionModelId = base.fashionModelId,
        isBoss         = base.isBoss,
        isPet          = base.isPet,
        dmg            = tonumber(rData and rData.dmg) or 0,
        heal           = tonumber(rData and rData.heal) or 0,
        tank           = tonumber(rData and rData.tank) or 0,
    }
end

local function buildEntriesForScope(stats, scope)
    if type(stats) ~= "table" then
        return {}, {}, nil
    end
    if scope == "total" or type(scope) ~= "number" or type(stats.byRound) ~= "table" or not stats.byRound[scope] then
        return collectEntries(stats.ally), collectEntries(stats.enemy), nil
    end

    local roundObj = stats.byRound[scope]
    local multiStage = (tonumber(stats.stages) or 1) > 1
    local rStageIdx = tonumber(roundObj.stageIdx) or 1

    local allyOut = {}
    local allySeen = {}
    if type(stats.ally) == "table" then
        for k, base in pairs(stats.ally) do
            if type(base) == "table" then
                local rData = roundObj.ally and roundObj.ally[k]
                if (not base.isPet) or (rData and ((tonumber(rData.dmg) or 0) > 0 or (tonumber(rData.heal) or 0) > 0 or (tonumber(rData.tank) or 0) > 0)) then
                    table.insert(allyOut, mergeHeroForRound(base, rData))
                    allySeen[k] = true
                end
            end
        end
    end
    if type(roundObj.ally) == "table" then
        for k, rData in pairs(roundObj.ally) do
            if not allySeen[k] and type(rData) == "table" then
                table.insert(allyOut, mergeHeroForRound({
                    key = k,
                    posId = rData.posId,
                    stageIdx = rData.stageIdx,
                    name = "Tướng " .. tostring(rData.posId or ""),
                }, rData))
            end
        end
    end

    local enemyOut = {}
    local enemySeen = {}
    if type(stats.enemy) == "table" then
        for k, base in pairs(stats.enemy) do
            if type(base) == "table" then
                local rData = roundObj.enemy and roundObj.enemy[k]
                local hasActed = rData and ((tonumber(rData.dmg) or 0) > 0 or (tonumber(rData.heal) or 0) > 0 or (tonumber(rData.tank) or 0) > 0)
                local matchStage = (not multiStage) or (tonumber(base.stageIdx) == rStageIdx) or hasActed
                if matchStage and ((not base.isPet) or hasActed) then
                    table.insert(enemyOut, mergeHeroForRound(base, rData))
                    enemySeen[k] = true
                end
            end
        end
    end
    if type(roundObj.enemy) == "table" then
        for k, rData in pairs(roundObj.enemy) do
            if not enemySeen[k] and type(rData) == "table" then
                table.insert(enemyOut, mergeHeroForRound({
                    key = k,
                    posId = rData.posId,
                    stageIdx = rData.stageIdx,
                    name = "Địch " .. tostring(rData.posId or ""),
                }, rData))
            end
        end
    end

    return allyOut, enemyOut, roundObj
end

local function findRoundTopHero(stats, roundObj, isAlly, metricKey)
    if type(roundObj) ~= "table" then return nil, 0 end
    local rBucket = isAlly and roundObj.ally or roundObj.enemy
    local baseBucket = isAlly and (stats and stats.ally) or (stats and stats.enemy)
    if type(rBucket) ~= "table" then return nil, 0 end

    local bestName, bestVal = nil, 0
    for k, rData in pairs(rBucket) do
        if type(rData) == "table" then
            local v = tonumber(rData[metricKey]) or 0
            if v > bestVal then
                bestVal = v
                local base = baseBucket and baseBucket[k]
                bestName = (base and base.name) or ("Tướng " .. tostring(rData.posId or ""))
            end
        end
    end
    return bestName, bestVal
end

local function enableScrollSafeClick(node, onClick)
    if not node then return end
    if node.setTouchEnabled then
        node:setTouchEnabled(true)
    end
    if node.setSwallowTouches then
        pcall(node.setSwallowTouches, node, false)
    end
    if node.setPropagateTouchEvents then
        pcall(node.setPropagateTouchEvents, node, true)
    end
    if onClick and node.addClickEventListener then
        node:addClickEventListener(onClick)
    end
end

-- Thanh tiến trình nét cọ mực tàu zdjs_12.png (đồng bộ phong cách thanh EXP của game)
-- lồng texture gradient thật (fb_78 đỏ / sy_50 lục / sc_12 vàng) + chữ % nổi rõ
local function addInkBrushBar(parent, x, y, barW, barH, val, globalMax, pct, meta, opts)
    opts = opts or {}
    local fillImg = opts.barImg or meta.barImg
    local fillColor = opts.barColor or meta.barColor
    local alignRight = (opts.alignRight == true)
    local hideZeroPct = (opts.hideZeroPct == true)

    local okBg, bgSp = pcall(cc.Sprite.create, cc.Sprite, "zdjs_12.png")
    if okBg and bgSp and bgSp:getContentSize().width > 0 then
        local bsz = bgSp:getContentSize()
        bgSp:setAnchorPoint(cc.p(0, 0.5))
        bgSp:setPosition(cc.p(x, y))
        bgSp:setScaleX(barW / bsz.width)
        bgSp:setScaleY(barH / bsz.height)
        parent:addChild(bgSp)
    else
        local track = cc.LayerColor:create(cc.c4b(42, 30, 20, 220), barW, barH - 2)
        track:setPosition(cc.p(x, y - (barH - 2) * 0.5))
        parent:addChild(track)
    end

    local padL = math.floor(barW * 0.045)
    local padR = math.floor(barW * 0.055)
    local innerW = math.max(6, barW - padL - padR)
    local innerH = math.max(6, math.floor(barH * 0.62))

    if val > 0 and globalMax > 0 then
        local ratio = math.max(0, math.min(1, val / globalMax))
        local fillW = math.max(6, math.floor(innerW * ratio))
        local fillX = alignRight and (x + barW - padR - fillW) or (x + padL)

        local okSp, fillSp = pcall(cc.Sprite.create, cc.Sprite, fillImg)
        if okSp and fillSp and fillSp:getContentSize().width > 0 then
            local sz = fillSp:getContentSize()
            fillSp:setAnchorPoint(cc.p(0, 0.5))
            fillSp:setPosition(cc.p(fillX, y))
            fillSp:setScaleX(fillW / sz.width)
            fillSp:setScaleY(innerH / sz.height)
            parent:addChild(fillSp)
        else
            local fallback = cc.LayerColor:create(fillColor, fillW, innerH)
            fallback:setPosition(cc.p(fillX, y - innerH * 0.5))
            parent:addChild(fallback)
        end

        local sheenH = math.max(2, math.floor(innerH * 0.28))
        local sheen = cc.LayerColor:create(cc.c4b(255, 255, 255, 65), fillW, sheenH)
        sheen:setPosition(cc.p(fillX, y + innerH * 0.5 - sheenH))
        parent:addChild(sheen)
    end

    if not (hideZeroPct and val <= 0) then
        local pctText = (val > 0) and string.format("%.1f%%", pct) or "0%"
        local pctLbl = ui.newLabel({
            text         = pctText,
            size         = (barH <= 18) and 12 or 14,
            font         = _FONT_PANGWA,
            color        = (val > 0) and ColorList.ccWhite or cc.c3b(205, 198, 186),
            needOutLine  = true,
            outlineColor = ColorList.ccOutline,
        })
        pctLbl:setPosition(cc.p(x + barW * 0.5, y))
        parent:addChild(pctLbl)
    end
end

-- Một nút chọn Hiệp dạng thẻ gỗ/sơn mài InuYasha trong thanh cuộn ngang (đổi trạng thái tại chỗ, giữ nguyên vị trí cuộn)
local function createScopePill(label, isActive, pillW, pillH, fontSize, onClick)
    local item = ccui.Layout:create()
    item:setContentSize(cc.size(pillW, pillH))

    local border = cc.LayerColor:create(cc.c4b(145, 112, 74, 175), pillW, pillH)
    border:setPosition(cc.p(0, 0))
    item:addChild(border)

    local fill = cc.LayerColor:create(cc.c4b(142, 108, 70, 52), pillW - 2, pillH - 2)
    fill:setPosition(cc.p(1, 1))
    item:addChild(fill)

    local glowH = math.max(2, math.floor(pillH * 0.24))
    local topGlow = cc.LayerColor:create(cc.c4b(255, 232, 160, 70), pillW - 4, glowH)
    topGlow:setPosition(cc.p(2, pillH - 2 - glowH))
    item:addChild(topGlow)

    local lbl = ui.newLabel({
        text         = label,
        size         = fontSize,
        font         = _FONT_PANGWA,
        color        = ColorList.ccWhite,
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    lbl:setPosition(cc.p(pillW * 0.5, pillH * 0.5))
    local maxLblW = pillW - 8
    if lbl:getContentSize().width > maxLblW then
        lbl:setScale(maxLblW / lbl:getContentSize().width)
    end
    item:addChild(lbl)

    local pillRef = {
        node = item,
        border = border,
        fill = fill,
        topGlow = topGlow,
        lbl = lbl,
    }
    pillRef.setActive = function(active)
        if active then
            border:setColor(cc.c3b(242, 196, 86))
            border:setOpacity(255)
            fill:setColor(cc.c3b(176, 44, 34))
            fill:setOpacity(245)
            topGlow:setVisible(true)
            lbl:setTextColor(cc.c4b(255, 255, 255, 255))
            lbl:setOpacity(255)
        else
            border:setColor(cc.c3b(132, 98, 62))
            border:setOpacity(210)
            fill:setColor(cc.c3b(102, 74, 46))
            fill:setOpacity(215)
            topGlow:setVisible(false)
            lbl:setTextColor(cc.c4b(248, 236, 208, 255))
            lbl:setOpacity(235)
        end
    end
    pillRef.setActive(isActive)

    enableScrollSafeClick(item, onClick)
    return item, pillRef
end

-- Khởi tạo thanh cuộn ngang chọn: Tổng Trận | Theo Hiệp | Hiệp 1 | Hiệp 2 ... (chỉ dựng 1 lần để giữ vị trí cuộn)
local function buildScopeStrip(listView, stats, roundNums, curScope, compact, onSelectScope)
    local refs = {}
    if not listView then return refs end
    listView:removeAllItems()
    if #roundNums == 0 then
        listView:forceDoLayout()
        return refs
    end

    local pillH = compact and 24 or 28
    local fontSize = compact and 13 or 15

    local function addPill(scopeKey, text, w)
        local item, ref = createScopePill(text, curScope == scopeKey, w, pillH, fontSize, function()
            onSelectScope(scopeKey)
        end)
        listView:pushBackCustomItem(item)
        refs[scopeKey] = ref
    end

    addPill("total", "Tổng Trận", compact and 80 or 98)
    addPill("rounds", "Theo Hiệp", compact and 80 or 98)

    local multiStage = (tonumber(stats and stats.stages) or 1) > 1
    for _, rNum in ipairs(roundNums) do
        local roundObj = stats.byRound and stats.byRound[rNum]
        local lbl = formatRoundLabel(stats, roundObj, compact)
        local w = compact and (multiStage and 58 or 48) or (multiStage and 74 or 72)
        addPill(rNum, lbl, w)
    end

    listView:forceDoLayout()
    return refs
end

local function updateScopeStripHighlight(refs, curScope)
    if type(refs) ~= "table" then return end
    for scopeKey, ref in pairs(refs) do
        if ref and ref.setActive then
            ref.setActive(scopeKey == curScope)
        end
    end
end

-- Một dòng Tổng Quan Từng Hiệp: [Phe Ta <<<] [Hiệp N] [>>> Phe Địch] (bấm vào để mở chi tiết hiệp đó)
local function createRoundOverviewRow(stats, roundObj, rowIdx, meta, globalRoundMax, isPeakRound, rowW, rowH, onSelectRound)
    local item = ccui.Layout:create()
    item:setContentSize(cc.size(rowW, rowH))

    local compact = (rowW < 640)
    local key = meta.key
    local allyVal = tonumber(roundObj.allyTotals and roundObj.allyTotals[key]) or 0
    local enemyVal = tonumber(roundObj.enemyTotals and roundObj.enemyTotals[key]) or 0
    local roundSum = allyVal + enemyVal
    local allyPct = (roundSum > 0) and (allyVal * 100 / roundSum) or 0
    local enemyPct = (roundSum > 0) and (enemyVal * 100 / roundSum) or 0

    local bgColor
    if isPeakRound then
        bgColor = cc.c4b(238, 182, 52, 54)
    elseif rowIdx % 2 == 1 then
        bgColor = cc.c4b(150, 114, 68, 30)
    else
        bgColor = cc.c4b(150, 114, 68, 12)
    end
    local rowBg = cc.LayerColor:create(bgColor, rowW - 4, rowH - 4)
    rowBg:setPosition(cc.p(2, 2))
    item:addChild(rowBg)

    if isPeakRound then
        local accentL = cc.LayerColor:create(cc.c4b(226, 152, 22, 255), 3, rowH - 4)
        accentL:setPosition(cc.p(2, 2))
        item:addChild(accentL)
        local accentR = cc.LayerColor:create(cc.c4b(226, 152, 22, 255), 3, rowH - 4)
        accentR:setPosition(cc.p(rowW - 5, 2))
        item:addChild(accentR)
    end

    -- Huy hiệu số Hiệp ở chính giữa
    local badgeW = compact and 74 or 106
    local badgeH = rowH - 10
    local cx = math.floor(rowW * 0.5)
    local badgeX = cx - math.floor(badgeW * 0.5)
    local badgeY = math.floor((rowH - badgeH) * 0.5)

    local badgeBorder = cc.LayerColor:create(isPeakRound and cc.c4b(232, 174, 48, 255) or cc.c4b(145, 112, 74, 190), badgeW, badgeH)
    badgeBorder:setPosition(cc.p(badgeX, badgeY))
    item:addChild(badgeBorder)
    local badgeFill = cc.LayerColor:create(isPeakRound and cc.c4b(152, 42, 30, 235) or cc.c4b(88, 62, 38, 225), badgeW - 2, badgeH - 2)
    badgeFill:setPosition(cc.p(badgeX + 1, badgeY + 1))
    item:addChild(badgeFill)

    local rLabel = formatRoundLabel(stats, roundObj, false)
    local rLbl = ui.newLabel({
        text         = rLabel,
        size         = compact and 14 or 17,
        font         = _FONT_PANGWA,
        color        = isPeakRound and cc.c3b(255, 236, 152) or ColorList.ccWhite,
        needOutLine  = true,
        outlineColor = ColorList.ccOutline,
    })
    rLbl:setPosition(cc.p(cx, rowH * 0.5 + (compact and 7 or 8)))
    if rLbl:getContentSize().width > (badgeW - 8) then
        rLbl:setScale((badgeW - 8) / rLbl:getContentSize().width)
    end
    item:addChild(rLbl)

    local subLbl = ui.newLabel({
        text  = isPeakRound and "Đỉnh · Xem ›" or "Chi tiết ›",
        size  = compact and 10 or 12,
        font  = _FONT_PANGWA,
        color = isPeakRound and cc.c3b(255, 224, 132) or cc.c3b(228, 208, 178),
    })
    subLbl:setPosition(cc.p(cx, rowH * 0.5 - (compact and 9 or 11)))
    item:addChild(subLbl)

    local sidePad = compact and 8 or 14
    local gapMid = compact and 8 or 12
    local wingW = badgeX - sidePad - gapMid
    local leftWingX = sidePad
    local rightWingX = badgeX + badgeW + gapMid
    local topY = rowH - (compact and 13 or 17)
    local barH = compact and 16 or 20
    local barY = compact and 13 or 17
    local valSize = compact and 14 or 17
    local mvpSize = compact and 12 or 14

    -- Cánh Trái: PHE TA
    local allyValLbl = ui.newLabel({
        text  = fmtStatNum(allyVal),
        size  = valSize,
        font  = _FONT_PANGWA,
        color = (allyVal > 0) and cc.c3b(20, 134, 58) or cc.c3b(138, 120, 98),
    })
    allyValLbl:setAnchorPoint(cc.p(1, 0.5))
    allyValLbl:setPosition(cc.p(leftWingX + wingW, topY))
    item:addChild(allyValLbl)

    local allyTopName, allyTopVal = findRoundTopHero(stats, roundObj, true, key)
    if allyTopName and allyTopVal > 0 then
        local mvpText = compact and allyTopName or string.format("%s (%s)", allyTopName, fmtStatNum(allyTopVal))
        local allyMvpLbl = ui.newLabel({
            text  = mvpText,
            size  = mvpSize,
            font  = _FONT_PANGWA,
            color = cc.c3b(72, 50, 30),
        })
        allyMvpLbl:setAnchorPoint(cc.p(0, 0.5))
        allyMvpLbl:setPosition(cc.p(leftWingX, topY))
        local maxW = math.max(50, wingW - allyValLbl:getContentSize().width - 10)
        if allyMvpLbl:getContentSize().width > maxW then
            allyMvpLbl:setScale(maxW / allyMvpLbl:getContentSize().width)
        end
        item:addChild(allyMvpLbl)
    end

    addInkBrushBar(item, leftWingX, barY, wingW, barH, allyVal, globalRoundMax, allyPct, meta, {
        barImg      = "sy_50.png",
        barColor    = cc.c4b(36, 178, 86, 255),
        alignRight  = true,
        hideZeroPct = false,
    })

    -- Cánh Phải: PHE ĐỊCH
    local enemyValLbl = ui.newLabel({
        text  = fmtStatNum(enemyVal),
        size  = valSize,
        font  = _FONT_PANGWA,
        color = (enemyVal > 0) and cc.c3b(192, 34, 28) or cc.c3b(138, 120, 98),
    })
    enemyValLbl:setAnchorPoint(cc.p(0, 0.5))
    enemyValLbl:setPosition(cc.p(rightWingX, topY))
    item:addChild(enemyValLbl)

    local enemyTopName, enemyTopVal = findRoundTopHero(stats, roundObj, false, key)
    if enemyTopName and enemyTopVal > 0 then
        local mvpText = compact and enemyTopName or string.format("%s (%s)", enemyTopName, fmtStatNum(enemyTopVal))
        local enemyMvpLbl = ui.newLabel({
            text  = mvpText,
            size  = mvpSize,
            font  = _FONT_PANGWA,
            color = cc.c3b(72, 50, 30),
        })
        enemyMvpLbl:setAnchorPoint(cc.p(1, 0.5))
        enemyMvpLbl:setPosition(cc.p(rightWingX + wingW, topY))
        local maxW = math.max(50, wingW - enemyValLbl:getContentSize().width - 10)
        if enemyMvpLbl:getContentSize().width > maxW then
            enemyMvpLbl:setScale(maxW / enemyMvpLbl:getContentSize().width)
        end
        item:addChild(enemyMvpLbl)
    end

    addInkBrushBar(item, rightWingX, barY, wingW, barH, enemyVal, globalRoundMax, enemyPct, meta, {
        barImg      = "fb_78.png",
        barColor    = cc.c4b(214, 46, 40, 255),
        alignRight  = false,
        hideZeroPct = false,
    })

    enableScrollSafeClick(item, function()
        if onSelectRound then
            onSelectRound(roundObj.round)
        end
    end)

    return item
end

-- Một dòng tướng phong cách giấy da ấm InuYasha (chữ nâu đậm sắc nét giống giao diện Đội)
local function createHeroStatRow(h, rankIdx, teamTotal, globalMax, meta, rowW, rowH, statsStages)
    local item = ccui.Layout:create()
    item:setContentSize(cc.size(rowW, rowH))

    local val = tonumber(h[meta.key]) or 0
    local pct = (teamTotal > 0) and (val * 100 / teamTotal) or 0
    local isMvp = (rankIdx == 1 and val > 0)

    local rowBgColor
    if isMvp then
        rowBgColor = cc.c4b(238, 182, 52, 62)
    elseif rankIdx % 2 == 1 then
        rowBgColor = cc.c4b(150, 114, 68, 32)
    else
        rowBgColor = cc.c4b(150, 114, 68, 12)
    end
    local rowBg = cc.LayerColor:create(rowBgColor, rowW - 4, rowH - 3)
    rowBg:setPosition(cc.p(2, 1))
    item:addChild(rowBg)

    if isMvp then
        local accent = cc.LayerColor:create(cc.c4b(226, 152, 22, 255), 3, rowH - 3)
        accent:setPosition(cc.p(2, 1))
        item:addChild(accent)
    end

    local compact = (rowW < 320)
    local avatarScale = compact and 0.36 or 0.45
    local avatarX = compact and 23 or 31
    local contentX = compact and 46 or 64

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
        local boxSz = compact and 32 or 40
        local badge = cc.LayerColor:create(cc.c4b(92, 68, 44, 215), boxSz, boxSz)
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

    local topY = compact and (rowH - 13) or (rowH - 16)
    local nameSize = compact and 14 or 17
    local valSize = compact and 14 or 17

    local nameLbl = ui.newLabel({
        text  = dispName,
        size  = nameSize,
        font  = _FONT_PANGWA,
        color = cc.c3b(54, 34, 18),
    })
    nameLbl:setAnchorPoint(cc.p(0, 0.5))
    nameLbl:setPosition(cc.p(contentX, topY))
    local reserveRight = compact and (isMvp and 90 or 60) or (isMvp and 148 or 106)
    local maxNameW = math.max(76, rowW - contentX - reserveRight)
    if nameLbl:getContentSize().width > maxNameW then
        nameLbl:setScale(maxNameW / nameLbl:getContentSize().width)
    end
    item:addChild(nameLbl)

    if isMvp then
        local nameRight = contentX + nameLbl:getContentSize().width * nameLbl:getScaleX()
        local mvpW = compact and 30 or 38
        local mvpH = compact and 14 or 16
        local mvpBg = cc.LayerColor:create(cc.c4b(208, 62, 32, 240), mvpW, mvpH)
        mvpBg:setPosition(cc.p(nameRight + 4, topY - mvpH * 0.5))
        item:addChild(mvpBg)
        local mvpLbl = ui.newLabel({
            text  = "MVP",
            size  = compact and 10 or 12,
            font  = _FONT_PANGWA,
            color = cc.c3b(255, 238, 152),
        })
        mvpLbl:setPosition(cc.p(nameRight + 4 + mvpW * 0.5, topY))
        item:addChild(mvpLbl)
    end

    local valColor = (val > 0) and meta.valColor or cc.c3b(138, 120, 98)
    local valLbl = ui.newLabel({
        text  = fmtStatNum(val),
        size  = valSize,
        font  = _FONT_PANGWA,
        color = valColor,
    })
    valLbl:setAnchorPoint(cc.p(1, 0.5))
    valLbl:setPosition(cc.p(rowW - 6, topY))
    item:addChild(valLbl)

    local barW = rowW - contentX - 6
    local barH = compact and 16 or 20
    local barY = compact and 12 or 16
    addInkBrushBar(item, contentX, barY, barW, barH, val, globalMax, pct, meta)

    return item
end

local function styleUniformTab(btn, isActive, baseScale)
    if not btn then return end
    if btn.loadTextures then
        local img = isActive and "c_9.png" or "c_10.png"
        pcall(btn.loadTextures, btn, img, img, img)
    end
    btn:setScale(isActive and (baseScale * 1.04) or baseScale)
    btn:setOpacity(isActive and 255 or 215)
end

-- ============================================================================
-- 1. Popup toàn màn hình 2 cột song song + Tổng Quan Từng Hiệp (940 x 540)
-- ============================================================================
function BattleStatsLayer:ctor(params)
    params = params or {}
    self.mStats = params.stats or (BattleData and BattleData:getLastBattleStats()) or { ally = {}, enemy = {}, rounds = 0 }
    self.mIsWin = params.isWin
    self.mAllyName = tostring(params.allyName or (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta")
    self.mEnemyName = tostring(params.enemyName or "Đội Địch")
    self.mCurMetric = params.initialMetric or "dmg"
    self.mRoundNums = getSortedRoundNums(self.mStats)
    self.mHasRounds = (#self.mRoundNums > 0)

    local initScope = params.initialScope or "total"
    if initScope ~= "total" and initScope ~= "rounds" then
        if not (type(initScope) == "number" and self.mStats.byRound and self.mStats.byRound[initScope]) then
            initScope = "total"
        end
    end
    if not self.mHasRounds then
        initScope = "total"
    end
    self.mCurScope = initScope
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
    local headerY = h - 78

    local statusText = ""
    local statusColor = ColorList.ccGold
    if self.mIsWin == true then
        statusText = "CHIẾN THẮNG"
        statusColor = cc.c3b(28, 145, 58)
    elseif self.mIsWin == false then
        statusText = "THẤT BẠI"
        statusColor = cc.c3b(198, 46, 46)
    end
    local rounds = tonumber(self.mStats.rounds) or #self.mRoundNums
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
        btn:setScale(0.78)
        self.mBgSprite:addChild(btn)
        self.mTabBtns[m.key] = btn
    end

    local hLine1 = cc.LayerColor:create(cc.c4b(145, 112, 74, 150), w - 48, 2)
    hLine1:setPosition(cc.p(24, h - 104))
    self.mBgSprite:addChild(hLine1)

    if self.mHasRounds then
        self.mScopeList = ccui.ListView:create()
        self.mScopeList:setDirection(ccui.ScrollViewDir.horizontal)
        self.mScopeList:setBounceEnabled(true)
        self.mScopeList:setClippingEnabled(true)
        self.mScopeList:setItemsMargin(6)
        self.mScopeList:setContentSize(cc.size(w - 48, 30))
        self.mScopeList:setPosition(cc.p(24, h - 138))
        self.mBgSprite:addChild(self.mScopeList)

        self.mScopePillRefs = buildScopeStrip(self.mScopeList, self.mStats, self.mRoundNums, self.mCurScope, false, function(nextScope)
            if self.mCurScope ~= nextScope then
                self.mCurScope = nextScope
                self:refreshView()
            end
        end)

        local hLine2 = cc.LayerColor:create(cc.c4b(145, 112, 74, 140), w - 48, 2)
        hLine2:setPosition(cc.p(24, h - 144))
        self.mBgSprite:addChild(hLine2)
    end
end

function BattleStatsLayer:initColumns()
    local w = self.mBgSize.width
    local h = self.mBgSize.height
    local topBaseY = self.mHasRounds and (h - 148) or (h - 114)
    local hdrH = 30
    local colTopY = topBaseY - math.floor(hdrH * 0.5)
    local listY = 20
    local listH = (topBaseY - hdrH - 4) - listY

    local colW = 434
    local leftX = 24
    local rightX = w - 24 - colW

    -- Nhóm 1: Bảng 2 cột tướng (Tổng Trận hoặc chi tiết 1 Hiệp)
    local heroContainer = cc.Node:create()
    heroContainer:setContentSize(self.mBgSize)
    self.mBgSprite:addChild(heroContainer)
    self.mHeroContainer = heroContainer

    local allyHdrBg = cc.LayerColor:create(cc.c4b(42, 138, 72, 48), colW, hdrH)
    allyHdrBg:setPosition(cc.p(leftX, colTopY - hdrH * 0.5))
    heroContainer:addChild(allyHdrBg)
    local allyBar = cc.LayerColor:create(cc.c4b(36, 168, 78, 255), 4, hdrH)
    allyBar:setPosition(cc.p(leftX, colTopY - hdrH * 0.5))
    heroContainer:addChild(allyBar)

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
    heroContainer:addChild(allyTitle)

    self.mAllyTotalLabel = ui.newLabel({
        text  = "0",
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 50, 32),
    })
    self.mAllyTotalLabel:setAnchorPoint(cc.p(1, 0.5))
    self.mAllyTotalLabel:setPosition(cc.p(leftX + colW - 8, colTopY))
    heroContainer:addChild(self.mAllyTotalLabel)

    self.mAllyList = ccui.ListView:create()
    self.mAllyList:setDirection(ccui.ScrollViewDir.vertical)
    self.mAllyList:setBounceEnabled(true)
    self.mAllyList:setClippingEnabled(true)
    self.mAllyList:setContentSize(cc.size(colW, listH))
    self.mAllyList:setPosition(cc.p(leftX, listY))
    heroContainer:addChild(self.mAllyList)

    local vLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 155), 2, listH + hdrH + 4)
    vLine:setPosition(cc.p(math.floor(w * 0.5) - 1, listY))
    heroContainer:addChild(vLine)

    local enemyHdrBg = cc.LayerColor:create(cc.c4b(198, 52, 48, 48), colW, hdrH)
    enemyHdrBg:setPosition(cc.p(rightX, colTopY - hdrH * 0.5))
    heroContainer:addChild(enemyHdrBg)
    local enemyBar = cc.LayerColor:create(cc.c4b(206, 48, 44, 255), 4, hdrH)
    enemyBar:setPosition(cc.p(rightX, colTopY - hdrH * 0.5))
    heroContainer:addChild(enemyBar)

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
    heroContainer:addChild(enemyTitle)

    self.mEnemyTotalLabel = ui.newLabel({
        text  = "0",
        size  = 19,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 50, 32),
    })
    self.mEnemyTotalLabel:setAnchorPoint(cc.p(1, 0.5))
    self.mEnemyTotalLabel:setPosition(cc.p(rightX + colW - 8, colTopY))
    heroContainer:addChild(self.mEnemyTotalLabel)

    self.mEnemyList = ccui.ListView:create()
    self.mEnemyList:setDirection(ccui.ScrollViewDir.vertical)
    self.mEnemyList:setBounceEnabled(true)
    self.mEnemyList:setClippingEnabled(true)
    self.mEnemyList:setContentSize(cc.size(colW, listH))
    self.mEnemyList:setPosition(cc.p(rightX, listY))
    heroContainer:addChild(self.mEnemyList)

    -- Nhóm 2: Bảng Tổng Quan Từng Hiệp (so sánh 2 phe mỗi hiệp)
    local fullW = w - 48
    local roundsContainer = cc.Node:create()
    roundsContainer:setContentSize(self.mBgSize)
    roundsContainer:setVisible(false)
    self.mBgSprite:addChild(roundsContainer)
    self.mRoundsContainer = roundsContainer

    local ovHdrBg = cc.LayerColor:create(cc.c4b(145, 112, 74, 48), fullW, hdrH)
    ovHdrBg:setPosition(cc.p(leftX, colTopY - hdrH * 0.5))
    roundsContainer:addChild(ovHdrBg)
    local ovAccentL = cc.LayerColor:create(cc.c4b(36, 168, 78, 255), 4, hdrH)
    ovAccentL:setPosition(cc.p(leftX, colTopY - hdrH * 0.5))
    roundsContainer:addChild(ovAccentL)
    local ovAccentR = cc.LayerColor:create(cc.c4b(206, 48, 44, 255), 4, hdrH)
    ovAccentR:setPosition(cc.p(leftX + fullW - 4, colTopY - hdrH * 0.5))
    roundsContainer:addChild(ovAccentR)

    local ovAllyLbl = ui.newLabel({
        text  = "PHE TA · " .. self.mAllyName,
        size  = 18,
        font  = _FONT_PANGWA,
        color = cc.c3b(20, 128, 54),
    })
    ovAllyLbl:setAnchorPoint(cc.p(0, 0.5))
    ovAllyLbl:setPosition(cc.p(leftX + 12, colTopY))
    if ovAllyLbl:getContentSize().width > 250 then
        ovAllyLbl:setScale(250 / ovAllyLbl:getContentSize().width)
    end
    roundsContainer:addChild(ovAllyLbl)

    self.mOvCenterLbl = ui.newLabel({
        text  = "TỔNG QUAN TỪNG HIỆP",
        size  = 17,
        font  = _FONT_PANGWA,
        color = cc.c3b(88, 56, 26),
    })
    self.mOvCenterLbl:setPosition(cc.p(w * 0.5, colTopY))
    roundsContainer:addChild(self.mOvCenterLbl)

    local ovEnemyLbl = ui.newLabel({
        text  = "PHE ĐỊCH · " .. self.mEnemyName,
        size  = 18,
        font  = _FONT_PANGWA,
        color = cc.c3b(186, 38, 34),
    })
    ovEnemyLbl:setAnchorPoint(cc.p(1, 0.5))
    ovEnemyLbl:setPosition(cc.p(leftX + fullW - 12, colTopY))
    if ovEnemyLbl:getContentSize().width > 250 then
        ovEnemyLbl:setScale(250 / ovEnemyLbl:getContentSize().width)
    end
    roundsContainer:addChild(ovEnemyLbl)

    self.mRoundsList = ccui.ListView:create()
    self.mRoundsList:setDirection(ccui.ScrollViewDir.vertical)
    self.mRoundsList:setBounceEnabled(true)
    self.mRoundsList:setClippingEnabled(true)
    self.mRoundsList:setContentSize(cc.size(fullW, listH))
    self.mRoundsList:setPosition(cc.p(leftX, listY))
    roundsContainer:addChild(self.mRoundsList)
end

function BattleStatsLayer:refreshView()
    local meta = getMetricMeta(self.mCurMetric)
    local key = meta.key

    for mKey, btn in pairs(self.mTabBtns) do
        styleUniformTab(btn, mKey == key, 0.78)
    end

    if self.mHasRounds and self.mScopePillRefs then
        updateScopeStripHighlight(self.mScopePillRefs, self.mCurScope)
    end

    local isOverview = (self.mCurScope == "rounds" and self.mHasRounds)
    self.mHeroContainer:setVisible(not isOverview)
    self.mRoundsContainer:setVisible(isOverview)

    if isOverview then
        if self.mOvCenterLbl then
            self.mOvCenterLbl:setString("THEO HIỆP · " .. string.upper(meta.label))
        end

        local globalRoundMax = 1
        local peakRoundNum = nil
        local peakRoundSum = 0
        for _, rNum in ipairs(self.mRoundNums) do
            local roundObj = self.mStats.byRound[rNum]
            if roundObj then
                local aVal = tonumber(roundObj.allyTotals and roundObj.allyTotals[key]) or 0
                local eVal = tonumber(roundObj.enemyTotals and roundObj.enemyTotals[key]) or 0
                if aVal > globalRoundMax then globalRoundMax = aVal end
                if eVal > globalRoundMax then globalRoundMax = eVal end
                if (aVal + eVal) > peakRoundSum then
                    peakRoundSum = aVal + eVal
                    peakRoundNum = rNum
                end
            end
        end

        self.mRoundsList:removeAllItems()
        local fullW = self.mBgSize.width - 48
        for idx, rNum in ipairs(self.mRoundNums) do
            local roundObj = self.mStats.byRound[rNum]
            if roundObj then
                local isPeak = (peakRoundNum == rNum and peakRoundSum > 0 and #self.mRoundNums > 1)
                self.mRoundsList:pushBackCustomItem(createRoundOverviewRow(
                    self.mStats, roundObj, idx, meta, globalRoundMax, isPeak, fullW, 60,
                    function(targetRound)
                        self.mCurScope = targetRound
                        self:refreshView()
                    end
                ))
            end
        end
        self.mRoundsList:forceDoLayout()
        return
    end

    local allyList, enemyList = buildEntriesForScope(self.mStats, self.mCurScope)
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

    local showStageTag = (self.mCurScope == "total") and self.mStats.stages or 1
    self.mAllyList:removeAllItems()
    for idx, h in ipairs(allyList) do
        self.mAllyList:pushBackCustomItem(createHeroStatRow(h, idx, allyTotal, globalMax, meta, 434, 58, showStageTag))
    end
    self.mAllyList:forceDoLayout()

    self.mEnemyList:removeAllItems()
    for idx, h in ipairs(enemyList) do
        self.mEnemyList:pushBackCustomItem(createHeroStatRow(h, idx, enemyTotal, globalMax, meta, 434, 58, showStageTag))
    end
    self.mEnemyList:forceDoLayout()
end

-- ============================================================================
-- 2. Bảng cuộn giấy 2 phe song song + Từng Hiệp nhúng màn Tổng Kết (c_43.png)
-- ============================================================================
function BattleStatsLayer.createInlinePanel(params)
    params = params or {}
    local stats = params.stats or (BattleData and BattleData:getLastBattleStats()) or { ally = {}, enemy = {}, rounds = 0 }
    local allyName = tostring(params.allyName or (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta")
    local enemyName = tostring(params.enemyName or "Đội Địch")
    local isWin = params.isWin
    local roundNums = getSortedRoundNums(stats)
    local hasRounds = (#roundNums > 0)

    local w = tonumber(params.width) or 580
    local h = tonumber(params.height) or 436

    local root = cc.Node:create()
    root:setContentSize(cc.size(w, h))
    root:setAnchorPoint(cc.p(0.5, 0.5))
    root:ignoreAnchorPointForPosition(false)

    -- Khung cuộn giấy c_43.png chuẩn phong cách game InuYasha (đầu gỗ Seigaiha + giấy da kem)
    local bg = makeScale9("c_43.png", w, h, cc.rect(68, 62, 346, 36))
    bg:setPosition(cc.p(w * 0.5, h * 0.5))
    root:addChild(bg)

    -- Tiêu đề nằm gọn trên thanh gỗ sóng Seigaiha
    local rounds = tonumber(stats.rounds) or #roundNums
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
    titleLbl:setPosition(cc.p(20, h - 24))
    root:addChild(titleLbl)

    local curMetric = "dmg"
    local curScope = "total"
    local metricBtns = {}
    local refreshInline

    -- Nút phóng to gọn góc phải thanh gỗ (giữ nguyên tab & hiệp đang xem)
    local expandBtn = ui.newButton({
        normalImage  = "c_8.png",
        text         = "Phóng to",
        fontSize     = 19,
        textColor    = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        position     = cc.p(w - 52, h - 24),
        clickAction  = function()
            local running = cc.Director:getInstance():getRunningScene()
            if running then
                local modal = BattleStatsLayer.new({
                    stats         = stats,
                    allyName      = allyName,
                    enemyName     = enemyName,
                    isWin         = isWin,
                    initialMetric = curMetric,
                    initialScope  = curScope,
                })
                running:addChild(modal, 500)
            end
        end,
    })
    expandBtn:setScale(0.60)
    root:addChild(expandBtn)

    -- Hàng 3 tab lớn rõ chữ: Sát thương | Hồi phục | Gánh chịu (c_9 xanh / c_10 nâu đồng)
    local tabY = h - 68
    local tabXs = { math.floor(w * 0.24), math.floor(w * 0.50), math.floor(w * 0.76) }
    for i, m in ipairs(METRICS) do
        local b = ui.newButton({
            normalImage  = "c_10.png",
            text         = m.label,
            fontSize     = 22,
            textColor    = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position     = cc.p(tabXs[i], tabY),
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

    local hLine1 = cc.LayerColor:create(cc.c4b(145, 112, 74, 155), w - 36, 2)
    hLine1:setPosition(cc.p(18, h - 88))
    root:addChild(hLine1)

    -- Thanh chọn Hiệp cuộn ngang (Tổng Trận | Theo Hiệp | H1 | H2 ...)
    local scopeList = nil
    local scopePillRefs = nil
    if hasRounds then
        scopeList = ccui.ListView:create()
        scopeList:setDirection(ccui.ScrollViewDir.horizontal)
        scopeList:setBounceEnabled(true)
        scopeList:setClippingEnabled(true)
        scopeList:setItemsMargin(5)
        scopeList:setContentSize(cc.size(w - 32, 26))
        scopeList:setPosition(cc.p(16, h - 117))
        root:addChild(scopeList)

        scopePillRefs = buildScopeStrip(scopeList, stats, roundNums, curScope, true, function(nextScope)
            if curScope ~= nextScope then
                curScope = nextScope
                if refreshInline then refreshInline() end
            end
        end)

        local hLine2 = cc.LayerColor:create(cc.c4b(145, 112, 74, 140), w - 36, 2)
        hLine2:setPosition(cc.p(18, h - 122))
        root:addChild(hLine2)
    end

    -- Kích thước khu vực nội dung dưới thanh chọn Hiệp
    local padSide = 16
    local midGap = 10
    local colW = math.floor((w - padSide * 2 - midGap) * 0.5)
    local leftX = padSide
    local rightX = padSide + colW + midGap
    local topBaseY = hasRounds and (h - 126) or (h - 94)
    local hdrH = 24
    local hdrY = topBaseY - math.floor(hdrH * 0.5)
    local listY = 12
    local listH = (topBaseY - hdrH - 4) - listY

    -- Nhóm 1: 2 cột song song PHE TA | PHE ĐỊCH
    local heroContainer = cc.Node:create()
    heroContainer:setContentSize(cc.size(w, h))
    root:addChild(heroContainer)

    local allyHdrBg = cc.LayerColor:create(cc.c4b(42, 138, 72, 48), colW, hdrH)
    allyHdrBg:setPosition(cc.p(leftX, hdrY - hdrH * 0.5))
    heroContainer:addChild(allyHdrBg)
    local allyAccent = cc.LayerColor:create(cc.c4b(34, 158, 72, 255), 4, hdrH)
    allyAccent:setPosition(cc.p(leftX, hdrY - hdrH * 0.5))
    heroContainer:addChild(allyAccent)

    local allyTitle = ui.newLabel({
        text  = "PHE TA · " .. allyName,
        size  = 16,
        font  = _FONT_PANGWA,
        color = cc.c3b(18, 122, 48),
    })
    allyTitle:setAnchorPoint(cc.p(0, 0.5))
    allyTitle:setPosition(cc.p(leftX + 8, hdrY))
    if allyTitle:getContentSize().width > (colW - 76) then
        allyTitle:setScale((colW - 76) / allyTitle:getContentSize().width)
    end
    heroContainer:addChild(allyTitle)

    local allyTotalLbl = ui.newLabel({
        text  = "0",
        size  = 16,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 46, 26),
    })
    allyTotalLbl:setAnchorPoint(cc.p(1, 0.5))
    allyTotalLbl:setPosition(cc.p(leftX + colW - 6, hdrY))
    heroContainer:addChild(allyTotalLbl)

    local allyList = ccui.ListView:create()
    allyList:setDirection(ccui.ScrollViewDir.vertical)
    allyList:setBounceEnabled(true)
    allyList:setClippingEnabled(true)
    allyList:setContentSize(cc.size(colW, listH))
    allyList:setPosition(cc.p(leftX, listY))
    heroContainer:addChild(allyList)

    local vLine = cc.LayerColor:create(cc.c4b(145, 112, 74, 150), 2, listH + hdrH + 4)
    vLine:setPosition(cc.p(math.floor(w * 0.5) - 1, listY))
    heroContainer:addChild(vLine)

    local enemyHdrBg = cc.LayerColor:create(cc.c4b(198, 52, 48, 48), colW, hdrH)
    enemyHdrBg:setPosition(cc.p(rightX, hdrY - hdrH * 0.5))
    heroContainer:addChild(enemyHdrBg)
    local enemyAccent = cc.LayerColor:create(cc.c4b(204, 46, 42, 255), 4, hdrH)
    enemyAccent:setPosition(cc.p(rightX, hdrY - hdrH * 0.5))
    heroContainer:addChild(enemyAccent)

    local enemyTitle = ui.newLabel({
        text  = "PHE ĐỊCH · " .. enemyName,
        size  = 16,
        font  = _FONT_PANGWA,
        color = cc.c3b(184, 34, 30),
    })
    enemyTitle:setAnchorPoint(cc.p(0, 0.5))
    enemyTitle:setPosition(cc.p(rightX + 8, hdrY))
    if enemyTitle:getContentSize().width > (colW - 76) then
        enemyTitle:setScale((colW - 76) / enemyTitle:getContentSize().width)
    end
    heroContainer:addChild(enemyTitle)

    local enemyTotalLbl = ui.newLabel({
        text  = "0",
        size  = 16,
        font  = _FONT_PANGWA,
        color = cc.c3b(68, 46, 26),
    })
    enemyTotalLbl:setAnchorPoint(cc.p(1, 0.5))
    enemyTotalLbl:setPosition(cc.p(rightX + colW - 6, hdrY))
    heroContainer:addChild(enemyTotalLbl)

    local enemyList = ccui.ListView:create()
    enemyList:setDirection(ccui.ScrollViewDir.vertical)
    enemyList:setBounceEnabled(true)
    enemyList:setClippingEnabled(true)
    enemyList:setContentSize(cc.size(colW, listH))
    enemyList:setPosition(cc.p(rightX, listY))
    heroContainer:addChild(enemyList)

    -- Nhóm 2: Tổng Quan Từng Hiệp (so sánh 2 phe mỗi hiệp)
    local fullW = w - padSide * 2
    local roundsContainer = cc.Node:create()
    roundsContainer:setContentSize(cc.size(w, h))
    roundsContainer:setVisible(false)
    root:addChild(roundsContainer)

    local ovHdrBg = cc.LayerColor:create(cc.c4b(145, 112, 74, 48), fullW, hdrH)
    ovHdrBg:setPosition(cc.p(leftX, hdrY - hdrH * 0.5))
    roundsContainer:addChild(ovHdrBg)
    local ovAccentL = cc.LayerColor:create(cc.c4b(34, 158, 72, 255), 4, hdrH)
    ovAccentL:setPosition(cc.p(leftX, hdrY - hdrH * 0.5))
    roundsContainer:addChild(ovAccentL)
    local ovAccentR = cc.LayerColor:create(cc.c4b(204, 46, 42, 255), 4, hdrH)
    ovAccentR:setPosition(cc.p(leftX + fullW - 4, hdrY - hdrH * 0.5))
    roundsContainer:addChild(ovAccentR)

    local ovAllyLbl = ui.newLabel({
        text  = "PHE TA · " .. allyName,
        size  = 15,
        font  = _FONT_PANGWA,
        color = cc.c3b(18, 122, 48),
    })
    ovAllyLbl:setAnchorPoint(cc.p(0, 0.5))
    ovAllyLbl:setPosition(cc.p(leftX + 8, hdrY))
    if ovAllyLbl:getContentSize().width > 165 then
        ovAllyLbl:setScale(165 / ovAllyLbl:getContentSize().width)
    end
    roundsContainer:addChild(ovAllyLbl)

    local ovCenterLbl = ui.newLabel({
        text  = "THEO HIỆP",
        size  = 15,
        font  = _FONT_PANGWA,
        color = cc.c3b(88, 56, 26),
    })
    ovCenterLbl:setPosition(cc.p(w * 0.5, hdrY))
    roundsContainer:addChild(ovCenterLbl)

    local ovEnemyLbl = ui.newLabel({
        text  = "PHE ĐỊCH · " .. enemyName,
        size  = 15,
        font  = _FONT_PANGWA,
        color = cc.c3b(184, 34, 30),
    })
    ovEnemyLbl:setAnchorPoint(cc.p(1, 0.5))
    ovEnemyLbl:setPosition(cc.p(leftX + fullW - 8, hdrY))
    if ovEnemyLbl:getContentSize().width > 165 then
        ovEnemyLbl:setScale(165 / ovEnemyLbl:getContentSize().width)
    end
    roundsContainer:addChild(ovEnemyLbl)

    local roundsList = ccui.ListView:create()
    roundsList:setDirection(ccui.ScrollViewDir.vertical)
    roundsList:setBounceEnabled(true)
    roundsList:setClippingEnabled(true)
    roundsList:setContentSize(cc.size(fullW, listH))
    roundsList:setPosition(cc.p(leftX, listY))
    roundsContainer:addChild(roundsList)

    refreshInline = function()
        local meta = getMetricMeta(curMetric)
        local key = meta.key

        for mKey, b in pairs(metricBtns) do
            styleUniformTab(b, mKey == key, 0.62)
        end

        if hasRounds and scopePillRefs then
            updateScopeStripHighlight(scopePillRefs, curScope)
        end

        local isOverview = (curScope == "rounds" and hasRounds)
        heroContainer:setVisible(not isOverview)
        roundsContainer:setVisible(isOverview)

        if isOverview then
            ovCenterLbl:setString("THEO HIỆP · " .. string.upper(meta.label))
            local globalRoundMax = 1
            local peakRoundNum = nil
            local peakRoundSum = 0
            for _, rNum in ipairs(roundNums) do
                local roundObj = stats.byRound[rNum]
                if roundObj then
                    local aVal = tonumber(roundObj.allyTotals and roundObj.allyTotals[key]) or 0
                    local eVal = tonumber(roundObj.enemyTotals and roundObj.enemyTotals[key]) or 0
                    if aVal > globalRoundMax then globalRoundMax = aVal end
                    if eVal > globalRoundMax then globalRoundMax = eVal end
                    if (aVal + eVal) > peakRoundSum then
                        peakRoundSum = aVal + eVal
                        peakRoundNum = rNum
                    end
                end
            end

            roundsList:removeAllItems()
            for idx, rNum in ipairs(roundNums) do
                local roundObj = stats.byRound[rNum]
                if roundObj then
                    local isPeak = (peakRoundNum == rNum and peakRoundSum > 0 and #roundNums > 1)
                    roundsList:pushBackCustomItem(createRoundOverviewRow(
                        stats, roundObj, idx, meta, globalRoundMax, isPeak, fullW, 50,
                        function(targetRound)
                            curScope = targetRound
                            refreshInline()
                        end
                    ))
                end
            end
            roundsList:forceDoLayout()
            return
        end

        local allyEntries, enemyEntries = buildEntriesForScope(stats, curScope)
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

        local rowH = 47
        local showStageTag = (curScope == "total") and stats.stages or 1
        allyList:removeAllItems()
        for idx, it in ipairs(allyEntries) do
            allyList:pushBackCustomItem(createHeroStatRow(it, idx, allyTotal, globalMax, meta, colW, rowH, showStageTag))
        end
        allyList:forceDoLayout()

        enemyList:removeAllItems()
        for idx, it in ipairs(enemyEntries) do
            enemyList:pushBackCustomItem(createHeroStatRow(it, idx, enemyTotal, globalMax, meta, colW, rowH, showStageTag))
        end
        enemyList:forceDoLayout()
    end

    refreshInline()
    return root
end

return BattleStatsLayer
