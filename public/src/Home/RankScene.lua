--[[
    文件名: RankScene.lua
    描述：Bảng Xếp Hạng đa chuyên mục (Giao diện Kính Tối - Viền Vàng đồng bộ nền Đạo Quán Đêm phb_7.jpg, 10 bảng 1 chạm, dropdown chọn server thật)
--]]

local RankType = {
    eFAPRank         = 1,  -- Chiến Lực
    eLvRank          = 2,  -- Cấp Độ
    eCrossServerRank = 3,  -- PvP Liên Server
    eGeneralsRank    = 4,  -- Tướng Mạnh Nhất
    eRedBag          = 5,  -- Lì Xì
    eCultivateRank   = 6,  -- Bồi Dưỡng
    eTowerRank       = 7,  -- Leo Tháp
    eStarRank        = 8,  -- Tổng Sao Ải
    eGuildRank       = 9,  -- Công Hội
    ePraiseRank      = 10, -- Nhân Khí (Lượt Thích)
}

local ScopeType = {
    eServer  = "server",
    eCross   = "cross",
    eFriends = "friends",
}

local CATEGORY_DEFS = {
    {
        id    = "power",
        title = "SỨC MẠNH",
        items = {
            { tag = RankType.eFAPRank,       text = "Chiến Lực",   colTitle = "CHIẾN LỰC" },
            { tag = RankType.eLvRank,        text = "Cấp Độ",      colTitle = "CẤP ĐỘ" },
            { tag = RankType.eGeneralsRank,  text = "Tướng Mạnh",  colTitle = "LỰC TƯỚNG" },
            { tag = RankType.eCultivateRank, text = "Bồi Dưỡng",   colTitle = "BỒI DƯỠNG" },
        },
    },
    {
        id    = "conquest",
        title = "CHINH PHỤC",
        items = {
            { tag = RankType.eTowerRank,       text = "Leo Tháp",    colTitle = "TẦNG THÁP" },
            { tag = RankType.eStarRank,        text = "Sao Ải",      colTitle = "TỔNG SAO" },
            { tag = RankType.eCrossServerRank, text = "PvP Liên SV", colTitle = "ĐIỂM PVP", forceCross = true },
        },
    },
    {
        id    = "community",
        title = "CỘNG ĐỒNG",
        items = {
            { tag = RankType.eGuildRank,  text = "Công Hội", colTitle = "LỰC BANG" },
            { tag = RankType.ePraiseRank, text = "Nhân Khí", colTitle = "LƯỢT THÍCH" },
            { tag = RankType.eRedBag,     text = "Lì Xì",    colTitle = "LÌ XÌ" },
        },
    },
}

local BOARD_META = {}
for _, cat in ipairs(CATEGORY_DEFS) do
    for _, item in ipairs(cat.items) do
        BOARD_META[item.tag] = {
            catId      = cat.id,
            text       = item.text,
            colTitle   = item.colTitle,
            forceCross = item.forceCross,
        }
    end
end

local RANK_TOP_COLORS = {
    [1] = cc.c3b(255, 224, 96),  -- Vàng kim Top 1
    [2] = cc.c3b(214, 234, 255), -- Bạc ánh trăng Top 2
    [3] = cc.c3b(255, 192, 128), -- Đồng ấm Top 3
}

local SERVER_BADGE_COLORS = {
    [1] = { text = cc.c3b(255, 218, 98),  fill = cc.c4b(68, 52, 16, 225), border = cc.c4b(232, 184, 68, 210) },
    [2] = { text = cc.c3b(122, 232, 255), fill = cc.c4b(14, 48, 68, 225), border = cc.c4b(88, 206, 240, 210) },
    [3] = { text = cc.c3b(136, 255, 174), fill = cc.c4b(16, 56, 36, 225), border = cc.c4b(92, 224, 146, 210) },
    [4] = { text = cc.c3b(255, 178, 228), fill = cc.c4b(60, 24, 52, 225), border = cc.c4b(232, 134, 196, 210) },
}

local function fmtBig(val)
    local n = tonumber(val) or 0
    if type(NumberToBigUnit) == "function" then
        return NumberToBigUnit(n)
    end
    return tostring(math.floor(n))
end

local function fmtNum(val)
    local n = tonumber(val) or 0
    if type(string.formatNumberThousands) == "function" then
        return string.formatNumberThousands(math.floor(n))
    end
    return tostring(math.floor(n))
end

local function truncateText(str, maxBytes)
    local s = tostring(str or "")
    if #s <= maxBytes then return s end
    local cut = maxBytes - 3
    if cut < 1 then return "..." end
    while cut > 1 do
        local b = string.byte(s, cut + 1)
        if not b or b < 128 or b >= 192 then
            break
        end
        cut = cut - 1
    end
    return string.sub(s, 1, cut) .. "..."
end

local function getHeroDisplayName(modelId)
    local mid = tonumber(modelId) or 0
    if mid > 0 and HeroModel and HeroModel.items and HeroModel.items[mid] then
        return tostring(HeroModel.items[mid].name or "")
    end
    return ""
end

local function resolveHeroFigureName(headId, fashionId)
    local mid = tonumber(headId) or 12010001
    local heroModel = (HeroModel and HeroModel.items and HeroModel.items[mid])
        or (HeroModel and HeroModel.items and HeroModel.items[12010001])
    local figName = heroModel and heroModel.largePic or "hero_quanyecha"
    local fid = tonumber(fashionId) or 0
    if fid > 0 and heroModel and heroModel.specialType == 255 and FashionModel and FashionModel.items then
        local fm = FashionModel.items[fid]
        if fm and fm.actionPic and fm.actionPic ~= "" then
            figName = fm.actionPic
        end
    end
    return figName
end

-- Helper vẽ panel kính tối viền sắc nét (hiển thị đẹp & đồng bộ tuyệt đối trên cả PC C++ và Web)
local function createGlassBox(w, h, fillColor, borderColor, borderThick)
    local box = ccui.Layout:create()
    box:setContentSize(cc.size(w, h))

    local bg = cc.LayerColor:create(fillColor or cc.c4b(12, 19, 34, 205), w, h)
    bg:setPosition(cc.p(0, 0))
    box:addChild(bg, 1)
    box._fillLayer = bg

    local bt = borderThick or 1
    if borderColor and bt > 0 then
        local topLine = cc.LayerColor:create(borderColor, w, bt)
        topLine:setPosition(cc.p(0, h - bt))
        box:addChild(topLine, 2)

        local botLine = cc.LayerColor:create(borderColor, w, bt)
        botLine:setPosition(cc.p(0, 0))
        box:addChild(botLine, 2)

        local leftLine = cc.LayerColor:create(borderColor, bt, h)
        leftLine:setPosition(cc.p(0, 0))
        box:addChild(leftLine, 2)

        local rightLine = cc.LayerColor:create(borderColor, bt, h)
        rightLine:setPosition(cc.p(w - bt, 0))
        box:addChild(rightLine, 2)
    end
    return box
end

-- Tạo ảnh đại diện bằng CardNode gốc của game
local function createNativeHeroCard(headId, fashionId, scaleVal)
    local mid = tonumber(headId) or 12010001
    if HeroModel and HeroModel.items and not HeroModel.items[mid] then
        mid = 12010001
    end
    local card = require("Common.CardNode").new({
        isBigCard      = false,
        isTouchEnabled = false,
    })
    local fid = tonumber(fashionId) or 0
    card:setHero(
        { HeroModelId = mid },
        { CardShowAttr.eBorder },
        false,
        nil,
        fid > 0 and fid or nil
    )
    card:setScale(scaleVal or 0.54)
    return card
end

local function safeNewEffect(params)
    if not ui or type(ui.newEffect) ~= "function" then return nil end
    local ok, eff = pcall(ui.newEffect, params)
    if ok then return eff end
    return nil
end

local function bindTapLayout(layout, onTap, swallow)
    layout:setTouchEnabled(true)
    layout:setSwallowTouches(swallow == true)
    layout:addTouchEventListener(function(sender, ev)
        if ev == ccui.TouchEventType.ended then
            local b = sender:getTouchBeganPosition()
            local e = sender:getTouchEndPosition()
            if math.abs(e.x - b.x) < 18 and math.abs(e.y - b.y) < 18 then
                if onTap then onTap() end
            end
        end
    end)
end

local RankScene = class("RankScene", function(params)
    return ui.newScene("RankScene")
end)

function RankScene:ctor(params)
    self.mRankType = RankType.eFAPRank
    self.mScope = ScopeType.eServer
    self.mSelectIndex = 1
    self.mCache = {}
    self.mRowNodes = {}
    self.mSidebarButtons = {}
    self.mServerDropdownNode = nil

    local srvInfo = NetworkResData and NetworkResData.getServerInfo and NetworkResData:getServerInfo()
    local initSid = tonumber(srvInfo and (srvInfo.ServerID or srvInfo.ServerId)) or 1
    local initSName = (srvInfo and srvInfo.ServerName) or ("S" .. tostring(initSid))
    self.mMyServerId = initSid
    self.mActiveServerId = initSid
    self.mServerList = {
        { ServerID = initSid, ServerName = initSName, ShortName = "S" .. tostring(initSid) },
    }
    self.mServerMeta = {
        ServerName = initSName,
        ServerShort = "S" .. tostring(initSid),
    }

    self:createBgAndHeader()
    self:createLeftSidebar()
    self:createCenterTable()
    self:createRightShowcase()

    self:refreshSidebarSelection()
    self:switchTab(RankType.eFAPRank)
end

function RankScene:cacheKey(rankType, scope, serverId)
    local sc = scope or self.mScope
    if rankType == RankType.eCrossServerRank and sc == ScopeType.eServer then
        sc = ScopeType.eCross
    end
    local sidKey = (sc == ScopeType.eServer) and tostring(serverId or self.mActiveServerId or self.mMyServerId or 1) or "0"
    return string.format("%d:%s:%s", tonumber(rankType) or 1, tostring(sc), sidKey)
end

function RankScene:getCurrentPayload()
    return self.mCache[self:cacheKey(self.mRankType, self.mScope, self.mActiveServerId)]
end

function RankScene:getCurrentList()
    local payload = self:getCurrentPayload()
    return (payload and payload.RankList) or {}
end

function RankScene:getShortServerTag(row)
    if not row then return "S1" end
    local sShort = tostring(row.ServerShort or "")
    if sShort == "" then
        local sid = tonumber(row.ServerId) or 0
        if sid > 0 then
            sShort = "S" .. tostring(sid)
        else
            local sName = tostring(row.ServerName or row.Zone or "")
            sShort = sName:match("^(S%d+)") or self.mServerMeta.ServerShort or "S1"
        end
    end
    return sShort
end

function RankScene:getServerIdOfRow(row)
    if not row then return 1 end
    local sid = tonumber(row.ServerId) or 0
    if sid > 0 then return sid end
    local tag = self:getShortServerTag(row)
    return tonumber(tag:match("^S(%d+)")) or 1
end

function RankScene:formatRowSubtitle(row)
    if not row then return "" end
    if row.IsGuildRow == 1 or self.mRankType == RankType.eGuildRank then
        local leader = tostring(row.LeaderName or "Hội Trưởng")
        local gLv = tonumber(row.GuildLv or row.Lv) or 1
        local mem = tonumber(row.MemberCount) or 1
        return truncateText(string.format("Cấp %d  |  %d TV  |  HT: %s", gLv, mem, leader), 40)
    end
    local parts = {}
    table.insert(parts, "Lv." .. fmtNum(row.Lv or row.LV or 1))
    local vipVal = tonumber(row.Vip or row.VIP) or 0
    if vipVal > 0 then
        table.insert(parts, "VIP " .. tostring(vipVal))
    end
    if self.mRankType == RankType.eGeneralsRank then
        local hName = getHeroDisplayName(row.TopHeroModelId or row.HeadImageId)
        if hName ~= "" then
            table.insert(parts, hName)
        end
    else
        local guild = tostring(row.Guild or row.GuildName or "")
        if guild ~= "" and guild ~= "0" then
            table.insert(parts, "Bang: " .. guild)
        else
            table.insert(parts, self:getShortServerTag(row))
        end
    end
    return truncateText(table.concat(parts, "  |  "), 46)
end

function RankScene:formatMetricShort(row)
    if not row then return "0" end
    local rType = self.mRankType
    if rType == RankType.eFAPRank then
        return fmtBig(row.FAP or 0)
    elseif rType == RankType.eLvRank then
        return "Lv." .. fmtNum(row.Lv or row.LV or 1)
    elseif rType == RankType.eGeneralsRank then
        return fmtBig(row.TopHeroFAP or row.FAP or 0)
    elseif rType == RankType.eCultivateRank then
        return fmtNum(row.CultivateScore or 0)
    elseif rType == RankType.eTowerRank then
        return "Tầng " .. fmtNum(row.TowerCount or 0)
    elseif rType == RankType.eStarRank then
        return fmtNum(row.StarCount or 0) .. " sao"
    elseif rType == RankType.eGuildRank then
        return fmtBig(row.FAP or 0)
    elseif rType == RankType.ePraiseRank then
        return fmtNum(row.PraiseNum or 0) .. " thích"
    elseif rType == RankType.eCrossServerRank then
        return fmtNum(row.Rate or row.Score or 0)
    elseif rType == RankType.eRedBag then
        return fmtNum(row.TotalFund or 0)
    end
    return fmtBig(row.FAP or 0)
end

function RankScene:formatShowcaseStats(row)
    if not row then return "", "" end
    local rType = self.mRankType
    if rType == RankType.eGuildRank or row.IsGuildRow == 1 then
        local line1 = string.format("Tổng Lực Chiến: %s", fmtBig(row.FAP or 0))
        local line2 = string.format("Cấp %d | %d TV | HT: %s",
            tonumber(row.GuildLv or row.Lv) or 1,
            tonumber(row.MemberCount) or 1,
            truncateText(row.LeaderName or "Hội Trưởng", 15))
        return line1, line2
    elseif rType == RankType.eGeneralsRank then
        local hName = getHeroDisplayName(row.TopHeroModelId or row.HeadImageId)
        local line1 = string.format("Tướng: %s", truncateText(hName ~= "" and hName or "Thần Tướng", 18))
        local line2 = string.format("Lực Tướng: %s | Tổng: %s", fmtBig(row.TopHeroFAP or 0), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eCultivateRank then
        local line1 = string.format("Bồi Dưỡng: %s", fmtNum(row.CultivateScore or 0))
        local line2 = string.format("ĐP +%d | CS %d | YH %d",
            tonumber(row.TotalStep) or 0,
            tonumber(row.TotalReborn) or 0,
            tonumber(row.TotalDemonLv) or 0)
        return line1, line2
    elseif rType == RankType.eTowerRank then
        local line1 = string.format("Leo Tháp: Tầng %s", fmtNum(row.TowerCount or 0))
        local line2 = string.format("Uy Vọng: %s | Lực: %s", fmtNum(row.UnchartedPrestige or 0), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eStarRank then
        local line1 = string.format("Tổng Sao Ải: %s sao", fmtNum(row.StarCount or 0))
        local line2 = string.format("Lv.%s | Chiến Lực: %s", fmtNum(row.Lv or 1), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eCrossServerRank then
        local line1 = string.format("Điểm PvP LSV: %s", fmtNum(row.Rate or row.Score or 0))
        local line2 = string.format("Thắng: %d%% | Lực: %s", tonumber(row.WinRate) or 50, fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.ePraiseRank then
        local line1 = string.format("Nhân Khí: %s lượt thích", fmtNum(row.PraiseNum or 0))
        local line2 = string.format("Lv.%s | Chiến Lực: %s", fmtNum(row.Lv or 1), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eRedBag then
        local line1 = string.format("Tổng Lì Xì: %s", fmtNum(row.TotalFund or 0))
        local line2 = string.format("Lv.%s | Chiến Lực: %s", fmtNum(row.Lv or 1), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eLvRank then
        local line1 = string.format("Cấp Độ: Lv.%s", fmtNum(row.Lv or 1))
        local line2 = string.format("Chiến Lực: %s | Thích: %s", fmtBig(row.FAP or 0), fmtNum(row.PraiseNum or 0))
        return line1, line2
    end
    local line1 = string.format("Chiến Lực: %s", fmtBig(row.FAP or 0))
    local line2 = string.format("Lv.%s | Nhân Khí: %s", fmtNum(row.Lv or 1), fmtNum(row.PraiseNum or 0))
    return line1, line2
end

-- =========================================================================
-- NỀN ĐẠO QUÁN ĐÊM (phb_7.jpg) & HEADER KÍNH TỐI VIỀN VÀNG
-- =========================================================================
function RankScene:createBgAndHeader()
    local nodeRoot = require("Common.CommonBgLayer").new({
        bgSprite      = "phb_7.jpg",
        closeBtnImage = "c_15.png",
        bgSize        = cc.size(1136, 640),
        returnAction  = function()
            game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
        end,
    })
    self:addChild(nodeRoot)
    self.mNodeRoot = nodeRoot.mBgSprite
    if nodeRoot.mCloseButton and not tolua.isnull(nodeRoot.mCloseButton) then
        nodeRoot.mCloseButton:setVisible(false)
    end
    if nodeRoot.mCloseBtn and not tolua.isnull(nodeRoot.mCloseBtn) then
        nodeRoot.mCloseBtn:setVisible(false)
    end

    -- Phủ tối nhẹ toàn cảnh giúp nền đạo quán lung linh mà chữ nổi bật
    local ambientDim = cc.LayerColor:create(cc.c4b(6, 10, 20, 72), 1136, 640)
    ambientDim:setPosition(cc.p(0, 0))
    self.mNodeRoot:addChild(ambientDim, 1)

    -- Thanh header kính tối sắc nét + viền vàng mảnh phía dưới
    local headerBg = cc.LayerColor:create(cc.c4b(9, 14, 26, 224), 1136, 60)
    headerBg:setPosition(cc.p(0, 580))
    self.mNodeRoot:addChild(headerBg, 6)

    local headerGoldLine = cc.LayerColor:create(cc.c4b(214, 174, 82, 180), 1136, 2)
    headerGoldLine:setPosition(cc.p(0, 579))
    self.mNodeRoot:addChild(headerGoldLine, 7)

    -- Avatar & thông tin cá nhân góc trái
    local pInfo = NetworkResData and NetworkResData.getPlayerInfo and NetworkResData:getPlayerInfo()
    local myHead = tonumber(pInfo and pInfo.HeadImageId) or 12010001
    local myFashion = tonumber(pInfo and pInfo.FashionModelId) or 0
    local myName = tostring((pInfo and (pInfo.PlayerName or pInfo.Name)) or "Hiệp Khách")
    local myLv = tonumber(pInfo and pInfo.Lv) or 1
    local myFap = tonumber(pInfo and pInfo.FAP) or 0

    local miniCard = createNativeHeroCard(myHead, myFashion, 0.44)
    miniCard:setPosition(cc.p(38, 610))
    self.mNodeRoot:addChild(miniCard, 8)

    self.mHeaderNameLab = ui.newLabel({
        text        = string.format("%s  |  Lv.%s", truncateText(myName, 20), fmtNum(myLv)),
        font        = _FONT_PANGWA,
        size        = 18,
        color       = cc.c3b(255, 232, 142),
        needOutLine = true,
    })
    self.mHeaderNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderNameLab:setPosition(cc.p(70, 621))
    self.mNodeRoot:addChild(self.mHeaderNameLab, 8)

    self.mHeaderFapLab = ui.newLabel({
        text        = string.format("Chiến Lực: %s  |  %s", fmtBig(myFap), self.mServerMeta.ServerName or "S1"),
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(182, 206, 236),
        needOutLine = true,
    })
    self.mHeaderFapLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderFapLab:setPosition(cc.p(70, 598))
    self.mNodeRoot:addChild(self.mHeaderFapLab, 8)

    -- Tiêu đề trung tâm lệch phải + Cúp vàng + nút đóng gọn gàng
    local trophySp = ui.newSprite("syzb_18.png")
    trophySp:setScale(0.42)
    trophySp:setPosition(cc.p(832, 610))
    self.mNodeRoot:addChild(trophySp, 8)

    local titleLab = ui.newLabel({
        text        = "BẢNG XẾP HẠNG",
        font        = _FONT_PANGWA,
        size        = 23,
        color       = cc.c3b(255, 228, 120),
        needOutLine = true,
    })
    titleLab:setAnchorPoint(cc.p(0, 0.5))
    titleLab:setPosition(cc.p(856, 610))
    self.mNodeRoot:addChild(titleLab, 8)

    local closeBtn = ui.newButton({
        normalImage = "c_15.png",
        position    = cc.p(1092, 610),
        clickAction = function()
            game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
        end,
    })
    closeBtn:setScale(0.54)
    self.mNodeRoot:addChild(closeBtn, 20)
end

-- =========================================================================
-- CỘT 1: THANH ĐIỀU HƯỚNG 10 HẠNG MỤC 1 CHẠM (KÍNH TỐI - VIỀN VÀNG, HẾT ĐỐNG GIẤY TRỐNG)
-- =========================================================================
function RankScene:createLeftSidebar()
    local sideX, sideY = 14, 14
    local sideW, sideH = 186, 554

    local sideFrame = createGlassBox(sideW, sideH, cc.c4b(10, 16, 30, 198), cc.c4b(198, 162, 82, 140), 1)
    sideFrame:setPosition(cc.p(sideX, sideY))
    self.mNodeRoot:addChild(sideFrame, 5)
    self.mSideFrame = sideFrame

    self.mSidebarButtons = {}
    local curY = sideH - 12

    for catIdx, cat in ipairs(CATEGORY_DEFS) do
        if catIdx > 1 then
            curY = curY - 6
        end
        -- Tiêu đề nhóm tinh tế (không còn nút gỗ/xanh phóng to thô)
        local hdrH = 22
        curY = curY - hdrH
        local hdrLab = ui.newLabel({
            text        = cat.title,
            font        = _FONT_PANGWA,
            size        = 13,
            color       = cc.c3b(226, 188, 98),
            needOutLine = true,
        })
        hdrLab:setAnchorPoint(cc.p(0, 0.5))
        hdrLab:setPosition(cc.p(14, curY + hdrH / 2))
        sideFrame:addChild(hdrLab, 4)

        local sepLine = cc.LayerColor:create(cc.c4b(214, 174, 82, 90), sideW - 28, 1)
        sepLine:setPosition(cc.p(14, curY + 1))
        sideFrame:addChild(sepLine, 4)
        curY = curY - 5

        for _, item in ipairs(cat.items) do
            local btnH = 40
            local btnW = sideW - 18
            curY = curY - btnH

            local btn = ccui.Layout:create()
            btn:setContentSize(cc.size(btnW, btnH))
            btn:setPosition(cc.p(9, curY))
            sideFrame:addChild(btn, 5)

            local normalBg = createGlassBox(btnW, btnH - 2, cc.c4b(20, 30, 50, 165), cc.c4b(92, 118, 158, 70), 1)
            normalBg:setPosition(cc.p(0, 1))
            btn:addChild(normalBg, 1)

            local activeBg = createGlassBox(btnW, btnH - 2, cc.c4b(68, 50, 18, 232), cc.c4b(242, 196, 78, 235), 1)
            activeBg:setPosition(cc.p(0, 1))
            activeBg:setVisible(false)
            btn:addChild(activeBg, 2)

            local activeBar = cc.LayerColor:create(cc.c4b(255, 214, 88, 255), 4, btnH - 10)
            activeBar:setPosition(cc.p(3, 5))
            activeBar:setVisible(false)
            btn:addChild(activeBar, 3)

            local lbl = ui.newLabel({
                text        = item.text,
                font        = _FONT_PANGWA,
                size        = 16,
                color       = cc.c3b(204, 218, 238),
                needOutLine = true,
            })
            lbl:setAnchorPoint(cc.p(0, 0.5))
            lbl:setPosition(cc.p(16, btnH / 2))
            btn:addChild(lbl, 4)

            bindTapLayout(btn, function()
                self:closeServerDropdown()
                self:switchTab(item.tag)
            end, true)

            self.mSidebarButtons[item.tag] = {
                normalBg  = normalBg,
                activeBg  = activeBg,
                activeBar = activeBar,
                label     = lbl,
            }
            curY = curY - 4
        end
    end
end

function RankScene:refreshSidebarSelection()
    for tag, info in pairs(self.mSidebarButtons or {}) do
        local isSel = (tag == self.mRankType)
        if info.normalBg and not tolua.isnull(info.normalBg) then info.normalBg:setVisible(not isSel) end
        if info.activeBg and not tolua.isnull(info.activeBg) then info.activeBg:setVisible(isSel) end
        if info.activeBar and not tolua.isnull(info.activeBar) then info.activeBar:setVisible(isSel) end
        if info.label and not tolua.isnull(info.label) then
            info.label:setColor(isSel and cc.c3b(255, 234, 128) or cc.c3b(198, 214, 236))
        end
    end
end

-- =========================================================================
-- CỘT 2: BẢNG XẾP HẠNG KÍNH TỐI SANG TRỌNG + THANH TAB & DROPDOWN CHỌN SERVER
-- =========================================================================
function RankScene:createCenterTable()
    local panelX, panelY = 212, 14
    local panelW, panelH = 608, 554
    self.mCenterPanelRect = { x = panelX, y = panelY, w = panelW, h = panelH }

    self.mCenterPanel = createGlassBox(panelW, panelH, cc.c4b(10, 16, 30, 198), cc.c4b(198, 162, 82, 140), 1)
    self.mCenterPanel:setPosition(cc.p(panelX, panelY))
    self.mNodeRoot:addChild(self.mCenterPanel, 6)

    -- Thanh điều khiển trên cùng bên trong khung bảng (3 Tab phạm vi + Dropdown Server)
    local topBarH = 48
    local topBarBg = cc.LayerColor:create(cc.c4b(14, 22, 40, 215), panelW - 2, topBarH)
    topBarBg:setPosition(cc.p(1, panelH - topBarH - 1))
    self.mCenterPanel:addChild(topBarBg, 2)

    local topBarSep = cc.LayerColor:create(cc.c4b(198, 162, 82, 110), panelW - 2, 1)
    topBarSep:setPosition(cc.p(1, panelH - topBarH - 1))
    self.mCenterPanel:addChild(topBarSep, 3)

    self.mScopeTabs = {}
    local scopeDefs = {
        { id = ScopeType.eServer,  label = "Bản Server",  x = 12  },
        { id = ScopeType.eCross,   label = "Liên Server", x = 122 },
        { id = ScopeType.eFriends, label = "Bạn Bè",      x = 232 },
    }
    for _, sd in ipairs(scopeDefs) do
        local tabW, tabH = 104, 34
        local tabBox = ccui.Layout:create()
        tabBox:setContentSize(cc.size(tabW, tabH))
        tabBox:setPosition(cc.p(sd.x, panelH - topBarH + 6))
        self.mCenterPanel:addChild(tabBox, 6)

        local inactiveSp = createGlassBox(tabW, tabH, cc.c4b(20, 30, 50, 190), cc.c4b(95, 122, 165, 85), 1)
        tabBox:addChild(inactiveSp, 1)

        local activeSp = createGlassBox(tabW, tabH, cc.c4b(74, 54, 18, 238), cc.c4b(245, 200, 82, 240), 1)
        activeSp:setVisible(false)
        tabBox:addChild(activeSp, 2)

        local lbl = ui.newLabel({
            text        = sd.label,
            font        = _FONT_PANGWA,
            size        = 15,
            color       = ColorList.ccWhite,
            needOutLine = true,
        })
        lbl:setPosition(cc.p(tabW / 2, tabH / 2))
        tabBox:addChild(lbl, 4)

        bindTapLayout(tabBox, function()
            self:closeServerDropdown()
            if self.mRankType == RankType.eCrossServerRank and sd.id == ScopeType.eServer then
                ui.showFlashView({ parent = self, text = "PvP Liên Server chỉ hỗ trợ Toàn Cụm hoặc Bạn Bè!" })
                return
            end
            self:switchScope(sd.id)
        end, true)
        self.mScopeTabs[sd.id] = {
            box        = tabBox,
            activeSp   = activeSp,
            inactiveSp = inactiveSp,
            label      = lbl,
        }
    end

    -- Nút Dropdown chọn Máy Chủ gọn đẹp bên phải thanh tab
    local srvW, srvH = 248, 34
    local srvLocalX = panelW - srvW - 12
    local srvLocalY = panelH - topBarH + 6
    self.mServerChipRect = { x = panelX + srvLocalX, y = panelY + srvLocalY, w = srvW, h = srvH }

    self.mServerChip = createGlassBox(srvW, srvH, cc.c4b(16, 26, 46, 235), cc.c4b(220, 178, 78, 190), 1)
    self.mServerChip:setPosition(cc.p(srvLocalX, srvLocalY))
    self.mCenterPanel:addChild(self.mServerChip, 8)

    self.mServerChipLab = ui.newLabel({
        text        = self.mServerMeta.ServerName or "S1",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(255, 228, 120),
        needOutLine = true,
    })
    self.mServerChipLab:setAnchorPoint(cc.p(0, 0.5))
    self.mServerChipLab:setPosition(cc.p(12, srvH / 2))
    self.mServerChip:addChild(self.mServerChipLab, 4)

    self.mServerChipArrow = ui.newLabel({
        text        = "v",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(255, 228, 120),
        needOutLine = true,
    })
    self.mServerChipArrow:setAnchorPoint(cc.p(1, 0.5))
    self.mServerChipArrow:setPosition(cc.p(srvW - 12, srvH / 2))
    self.mServerChip:addChild(self.mServerChipArrow, 4)

    bindTapLayout(self.mServerChip, function()
        if self.mScope == ScopeType.eFriends then return end
        self:toggleServerDropdown()
    end, true)

    -- Thanh tiêu đề cột (HẠNG | NGƯỜI CHƠI | CHIẾN LỰC)
    local colY = panelH - topBarH - 16
    local colHdrBg = cc.LayerColor:create(cc.c4b(7, 12, 24, 175), panelW - 16, 26)
    colHdrBg:setPosition(cc.p(8, colY - 13))
    self.mCenterPanel:addChild(colHdrBg, 4)

    local hRank = ui.newLabel({
        text        = "HẠNG",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(214, 186, 114),
        needOutLine = true,
    })
    hRank:setPosition(cc.p(46, colY))
    self.mCenterPanel:addChild(hRank, 5)

    self.mColNameLab = ui.newLabel({
        text        = "NGƯỜI CHƠI",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(214, 186, 114),
        needOutLine = true,
    })
    self.mColNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mColNameLab:setPosition(cc.p(154, colY))
    self.mCenterPanel:addChild(self.mColNameLab, 5)

    self.mColMetricLab = ui.newLabel({
        text        = "CHIẾN LỰC",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(214, 186, 114),
        needOutLine = true,
    })
    self.mColMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mColMetricLab:setPosition(cc.p(panelW - 26, colY))
    self.mCenterPanel:addChild(self.mColMetricLab, 5)

    -- Danh sách cuộn: vừa khít đúng 5 dòng trọn vẹn (5*72 + 4*6 = 384px)
    self.mTableListView = ccui.ListView:create()
    self.mTableListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mTableListView:setBounceEnabled(true)
    if self.mTableListView.setScrollBarEnabled then self.mTableListView:setScrollBarEnabled(false) end
    self.mTableListView:setItemsMargin(6)
    self.mTableListView:setContentSize(cc.size(panelW - 18, 386))
    self.mTableListView:setPosition(cc.p(9, 82))
    self.mCenterPanel:addChild(self.mTableListView, 4)

    self.mEmptyListLab = ui.newLabel({
        text        = "Chưa có dữ liệu xếp hạng",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(165, 184, 214),
        needOutLine = true,
    })
    self.mEmptyListLab:setPosition(cc.p(panelW / 2, 275))
    self.mEmptyListLab:setVisible(false)
    self.mCenterPanel:addChild(self.mEmptyListLab, 6)

    -- Thanh ghim "HẠNG CỦA BẠN" bằng khung kính tối viền vàng sắc nét (bỏ c_11 kéo giãn thoi vàng)
    local myBarW, myBarH = panelW - 16, 66
    self.mMyRankBar = createGlassBox(myBarW, myBarH, cc.c4b(24, 34, 58, 240), cc.c4b(232, 188, 76, 215), 2)
    self.mMyRankBar:setPosition(cc.p(8, 8))
    self.mCenterPanel:addChild(self.mMyRankBar, 8)

    local myAccent = cc.LayerColor:create(cc.c4b(255, 214, 88, 255), 5, myBarH - 8)
    myAccent:setPosition(cc.p(4, 4))
    self.mMyRankBar:addChild(myAccent, 3)

    self.mMyRankNumLab = ui.newLabel({
        text        = "--",
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(255, 224, 96),
        needOutLine = true,
    })
    self.mMyRankNumLab:setPosition(cc.p(46, myBarH / 2))
    self.mMyRankBar:addChild(self.mMyRankNumLab, 4)

    self.mMyRankAvatarHolder = cc.Node:create()
    self.mMyRankAvatarHolder:setPosition(cc.p(106, myBarH / 2))
    self.mMyRankBar:addChild(self.mMyRankAvatarHolder, 4)

    self.mMyRankNameLab = ui.newLabel({
        text        = "Đang tải hạng của bạn...",
        font        = _FONT_PANGWA,
        size        = 17,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mMyRankNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankNameLab:setPosition(cc.p(146, 44))
    self.mMyRankBar:addChild(self.mMyRankNameLab, 4)

    self.mMyRankSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(176, 198, 228),
        needOutLine = true,
    })
    self.mMyRankSubLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankSubLab:setPosition(cc.p(146, 20))
    self.mMyRankBar:addChild(self.mMyRankSubLab, 4)

    self.mMyRankMetricLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(132, 255, 168),
        needOutLine = true,
    })
    self.mMyRankMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankMetricLab:setPosition(cc.p(myBarW - 18, 43))
    self.mMyRankBar:addChild(self.mMyRankMetricLab, 4)

    self.mMyRankTagLab = ui.newLabel({
        text        = "HẠNG CỦA BẠN",
        font        = _FONT_PANGWA,
        size        = 12,
        color       = cc.c3b(255, 214, 88),
        needOutLine = true,
    })
    self.mMyRankTagLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankTagLab:setPosition(cc.p(myBarW - 18, 18))
    self.mMyRankBar:addChild(self.mMyRankTagLab, 4)
end

-- =========================================================================
-- DROPDOWN CHỌN MÁY CHỦ TRỰC TIẾP (TOÀN CỤM / S1 / S2 / S3...)
-- =========================================================================
function RankScene:closeServerDropdown()
    if self.mServerDropdownNode and not tolua.isnull(self.mServerDropdownNode) then
        self.mServerDropdownNode:removeFromParent()
    end
    self.mServerDropdownNode = nil
    if self.mServerChipArrow and not tolua.isnull(self.mServerChipArrow) then
        self.mServerChipArrow:setString("v")
    end
end

function RankScene:toggleServerDropdown()
    if self.mServerDropdownNode and not tolua.isnull(self.mServerDropdownNode) then
        self:closeServerDropdown()
        return
    end

    local servers = type(self.mServerList) == "table" and self.mServerList or {}
    local entries = {}
    table.insert(entries, {
        isCross = true,
        label   = string.format("Toàn Cụm (%d Server)", math.max(1, #servers)),
        active  = (self.mScope == ScopeType.eCross),
    })
    if self.mRankType ~= RankType.eCrossServerRank then
        for _, sv in ipairs(servers) do
            local sid = tonumber(sv.ServerID) or 0
            if sid > 0 then
                local isMine = (sid == tonumber(self.mMyServerId))
                local baseName = tostring(sv.ServerName or ("S" .. tostring(sid)))
                table.insert(entries, {
                    isCross  = false,
                    serverId = sid,
                    label    = isMine and (baseName .. " (Của bạn)") or baseName,
                    active   = (self.mScope == ScopeType.eServer and tonumber(self.mActiveServerId) == sid),
                })
            end
        end
    end

    local overlay = ccui.Layout:create()
    overlay:setContentSize(cc.size(1136, 640))
    overlay:setPosition(cc.p(0, 0))
    overlay:setTouchEnabled(true)
    overlay:setSwallowTouches(true)
    overlay:addTouchEventListener(function(_, ev)
        if ev == ccui.TouchEventType.ended then
            self:closeServerDropdown()
        end
    end)
    self.mNodeRoot:addChild(overlay, 85)
    self.mServerDropdownNode = overlay

    if self.mServerChipArrow and not tolua.isnull(self.mServerChipArrow) then
        self.mServerChipArrow:setString("^")
    end

    local itemH = 40
    local padY = 8
    local maxVisible = math.min(7, #entries)
    local dropW = 266
    local dropH = maxVisible * itemH + padY * 2
    local chip = self.mServerChipRect or { x = 560, y = 526, w = 248, h = 34 }
    local dropX = math.min(1136 - dropW - 10, math.max(10, chip.x + chip.w - dropW))
    local dropY = math.max(20, chip.y - dropH - 4)

    local menuBox = createGlassBox(dropW, dropH, cc.c4b(10, 15, 28, 248), cc.c4b(232, 188, 76, 225), 2)
    menuBox:setPosition(cc.p(dropX, dropY))
    menuBox:setTouchEnabled(true)
    menuBox:setSwallowTouches(true)
    overlay:addChild(menuBox, 2)

    local listView = ccui.ListView:create()
    listView:setDirection(ccui.ScrollViewDir.vertical)
    listView:setBounceEnabled(#entries > maxVisible)
    if listView.setScrollBarEnabled then listView:setScrollBarEnabled(false) end
    listView:setItemsMargin(4)
    listView:setContentSize(cc.size(dropW - 14, dropH - padY * 2))
    listView:setPosition(cc.p(7, padY))
    menuBox:addChild(listView, 5)

    for _, opt in ipairs(entries) do
        local rowW = dropW - 14
        local rowH = itemH - 4
        local row = createGlassBox(
            rowW,
            rowH,
            opt.active and cc.c4b(74, 54, 18, 238) or cc.c4b(18, 28, 48, 220),
            opt.active and cc.c4b(245, 200, 82, 235) or cc.c4b(85, 112, 154, 95),
            1
        )

        local prefix = opt.active and "> " or "   "
        local rowLab = ui.newLabel({
            text        = truncateText(prefix .. opt.label, 34),
            font        = _FONT_PANGWA,
            size        = 14,
            color       = opt.active and cc.c3b(255, 234, 128)
                or (opt.isCross and cc.c3b(122, 232, 255) or ColorList.ccWhite),
            needOutLine = true,
        })
        rowLab:setAnchorPoint(cc.p(0, 0.5))
        rowLab:setPosition(cc.p(10, rowH / 2))
        row:addChild(rowLab, 4)

        bindTapLayout(row, function()
            self:closeServerDropdown()
            if opt.isCross then
                self:switchScope(ScopeType.eCross)
            else
                local changed = (self.mScope ~= ScopeType.eServer) or (tonumber(self.mActiveServerId) ~= tonumber(opt.serverId))
                self.mScope = ScopeType.eServer
                self.mActiveServerId = tonumber(opt.serverId)
                self.mSelectIndex = 1
                self:updateScopeVisuals()
                self:loadActiveBoard(not changed)
            end
        end, false)
        listView:pushBackCustomItem(row)
    end
end

-- =========================================================================
-- DÒNG XẾP HẠNG KÍNH TỐI - VIỀN SẮC NÉT, ĐỒNG BỘ 100% VỚI NỀN ĐÊM
-- =========================================================================
function RankScene:createRankingRow(row, idx)
    local rowW, rowH = 590, 72
    local rankNum = tonumber(row.Rank) or idx

    local fillColor, borderColor, accentColor
    if rankNum == 1 then
        fillColor   = cc.c4b(54, 41, 16, 228)
        borderColor = cc.c4b(238, 192, 72, 200)
        accentColor = cc.c4b(255, 214, 78, 255)
    elseif rankNum == 2 then
        fillColor   = cc.c4b(26, 38, 62, 224)
        borderColor = cc.c4b(154, 196, 245, 170)
        accentColor = cc.c4b(180, 216, 255, 255)
    elseif rankNum == 3 then
        fillColor   = cc.c4b(48, 30, 20, 224)
        borderColor = cc.c4b(226, 152, 92, 175)
        accentColor = cc.c4b(242, 166, 98, 255)
    else
        fillColor   = (idx % 2 == 0) and cc.c4b(18, 27, 46, 208) or cc.c4b(14, 22, 38, 208)
        borderColor = cc.c4b(84, 110, 150, 88)
        accentColor = nil
    end

    local cell = createGlassBox(rowW, rowH, fillColor, borderColor, 1)

    if accentColor then
        local sideAccent = cc.LayerColor:create(accentColor, 4, rowH - 8)
        sideAccent:setPosition(cc.p(3, 4))
        cell:addChild(sideAccent, 3)
    end

    -- Viền sáng nhấn khi dòng đang được chọn
    local selWrap = cc.Node:create()
    selWrap:setVisible(idx == self.mSelectIndex)
    cell:addChild(selWrap, 8)
    cell._selMark = selWrap

    local selOverlay = cc.LayerColor:create(cc.c4b(255, 216, 96, 24), rowW - 4, rowH - 4)
    selOverlay:setPosition(cc.p(2, 2))
    selWrap:addChild(selOverlay, 1)

    local selTop = cc.LayerColor:create(cc.c4b(255, 218, 92, 240), rowW, 2)
    selTop:setPosition(cc.p(0, rowH - 2))
    selWrap:addChild(selTop, 2)

    local selBot = cc.LayerColor:create(cc.c4b(255, 218, 92, 240), rowW, 2)
    selBot:setPosition(cc.p(0, 0))
    selWrap:addChild(selBot, 2)

    -- Cột 1: Huy chương Top 1/2/3 hoặc số hạng
    if rankNum == 1 then
        local cup = ui.newSprite("syzb_18.png")
        cup:setScale(0.52)
        cup:setPosition(cc.p(44, rowH / 2))
        cell:addChild(cup, 4)
    elseif rankNum == 2 then
        local cup = ui.newSprite("syzb_19.png")
        cup:setScale(0.52)
        cup:setPosition(cc.p(44, rowH / 2))
        cell:addChild(cup, 4)
    else
        local ring = ui.newSprite("c_60.png")
        ring:setScale(0.36)
        ring:setPosition(cc.p(44, rowH / 2))
        cell:addChild(ring, 3)

        local rLab = ui.newLabel({
            text        = tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = rankNum == 3 and 23 or 20,
            color       = rankNum == 3 and cc.c3b(255, 196, 128) or cc.c3b(232, 216, 168),
            needOutLine = true,
        })
        rLab:setPosition(cc.p(44, rowH / 2))
        cell:addChild(rLab, 4)
    end

    -- Cột 2: CardNode tướng gốc
    local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(row.TopHeroModelId))
        or tonumber(row.HeadImageId)
        or 12010001
    local card = createNativeHeroCard(headId, row.FashionModelId, 0.52)
    card:setPosition(cc.p(106, rowH / 2))
    cell:addChild(card, 4)

    -- Nhãn Server [S1]/[S2]/[S3] riêng màu khi ở tab Liên Server / Bạn Bè
    local nameStartX = 146
    if self.mScope == ScopeType.eCross or self.mScope == ScopeType.eFriends then
        local sSid = self:getServerIdOfRow(row)
        local sTag = self:getShortServerTag(row)
        local theme = SERVER_BADGE_COLORS[sSid] or SERVER_BADGE_COLORS[1]
        local tagPill = createGlassBox(38, 22, theme.fill, theme.border, 1)
        tagPill:setPosition(cc.p(nameStartX, 37))
        cell:addChild(tagPill, 4)

        local tagLab = ui.newLabel({
            text        = sTag,
            font        = _FONT_PANGWA,
            size        = 13,
            color       = theme.text,
            needOutLine = true,
        })
        tagLab:setPosition(cc.p(19, 11))
        tagPill:addChild(tagLab, 4)
        nameStartX = nameStartX + 46
    end

    -- Tên nhân vật sáng rõ trên nền kính tối
    local rawTitle = truncateText(tostring(row.Name or row.PlayerName or ""), 20)
    local nameLab = ui.newLabel({
        text        = rawTitle,
        font        = _FONT_PANGWA,
        size        = 18,
        color       = RANK_TOP_COLORS[rankNum] or ColorList.ccWhite,
        needOutLine = true,
    })
    nameLab:setAnchorPoint(cc.p(0, 0.5))
    nameLab:setPosition(cc.p(nameStartX, 48))
    cell:addChild(nameLab, 5)

    local subLab = ui.newLabel({
        text        = self:formatRowSubtitle(row),
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(176, 198, 228),
        needOutLine = true,
    })
    subLab:setAnchorPoint(cc.p(0, 0.5))
    subLab:setPosition(cc.p(146, 22))
    cell:addChild(subLab, 5)

    -- Cột 3: Pill chỉ số tối sâu viền sáng tinh gọn
    local pillW, pillH = 140, 34
    local metricBorder = rankNum == 1 and cc.c4b(238, 192, 72, 195) or cc.c4b(92, 136, 178, 115)
    local metricBox = createGlassBox(pillW, pillH, cc.c4b(8, 13, 24, 220), metricBorder, 1)
    metricBox:setPosition(cc.p(rowW - pillW - 14, (rowH - pillH) / 2))
    cell:addChild(metricBox, 4)

    local metricLab = ui.newLabel({
        text        = self:formatMetricShort(row),
        font        = _FONT_PANGWA,
        size        = 17,
        color       = rankNum == 1 and cc.c3b(255, 228, 108) or cc.c3b(132, 255, 168),
        needOutLine = true,
    })
    metricLab:setPosition(cc.p(pillW / 2, pillH / 2))
    metricBox:addChild(metricLab, 5)

    bindTapLayout(cell, function()
        self:closeServerDropdown()
        self:selectRowIndex(idx)
    end)

    return cell
end

-- =========================================================================
-- CỘT 3: SÂN KHẤU VINH DANH HOÀ QUYỆN ĐẠO QUÁN ĐÊM
-- =========================================================================
function RankScene:createRightShowcase()
    local panelW, panelH = 290, 554
    self.mRightPanel = createGlassBox(panelW, panelH, cc.c4b(10, 16, 30, 172), cc.c4b(198, 162, 82, 140), 1)
    self.mRightPanel:setPosition(cc.p(832, 14))
    self.mNodeRoot:addChild(self.mRightPanel, 6)

    -- Nền đầu sân khấu chứa huy hiệu TOP + tên (nằm hoàn toàn gọn trong khung)
    local headBanner = cc.LayerColor:create(cc.c4b(14, 22, 42, 200), panelW - 2, 118)
    headBanner:setPosition(cc.p(1, panelH - 119))
    self.mRightPanel:addChild(headBanner, 2)

    local headSep = cc.LayerColor:create(cc.c4b(198, 162, 82, 110), panelW - 2, 1)
    headSep:setPosition(cc.p(1, panelH - 119))
    self.mRightPanel:addChild(headSep, 3)

    -- Huy hiệu TOP 1/2/3 hoặc HẠNG #N nằm gọn bên trong khung
    self.mCrestHolder = cc.Node:create()
    self.mCrestHolder:setPosition(cc.p(panelW / 2, panelH - 34))
    self.mRightPanel:addChild(self.mCrestHolder, 6)

    self.mShowNameLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(255, 228, 112),
        needOutLine = true,
    })
    self.mShowNameLab:setPosition(cc.p(panelW / 2, panelH - 76))
    self.mRightPanel:addChild(self.mShowNameLab, 6)

    self.mShowSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(182, 206, 236),
        needOutLine = true,
    })
    self.mShowSubLab:setPosition(cc.p(panelW / 2, panelH - 101))
    self.mRightPanel:addChild(self.mShowSubLab, 6)

    -- Hào quang Spine phía sau nhân vật
    self.mAuraHolder = cc.Node:create()
    self.mAuraHolder:setPosition(cc.p(panelW / 2, 290))
    self.mRightPanel:addChild(self.mAuraHolder, 1)

    -- Bục đứng sáng gốc
    self.mStageRing = ui.newSprite("phb_5.png")
    self.mStageRing:setPosition(cc.p(panelW / 2, 212))
    self.mStageRing:setScale(0.62)
    self.mRightPanel:addChild(self.mStageRing, 2)

    -- Khung chứa nhân vật Spine sống động
    self.mFigureHolder = cc.Node:create()
    self.mFigureHolder:setPosition(cc.p(panelW / 2, 216))
    self.mRightPanel:addChild(self.mFigureHolder, 5)

    -- Thẻ chỉ số kính tối viền vàng (gọn đẹp, không bị kéo giãn thoi vàng của c_11)
    local cardW, cardH = panelW - 24, 62
    self.mShowStatCard = createGlassBox(cardW, cardH, cc.c4b(14, 22, 42, 228), cc.c4b(226, 182, 76, 185), 1)
    self.mShowStatCard:setPosition(cc.p(12, 98))
    self.mRightPanel:addChild(self.mShowStatCard, 6)

    self.mShowStat1Lab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 17,
        color       = cc.c3b(132, 255, 168),
        needOutLine = true,
    })
    self.mShowStat1Lab:setPosition(cc.p(cardW / 2, 42))
    self.mShowStatCard:addChild(self.mShowStat1Lab, 4)

    self.mShowStat2Lab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(196, 214, 238),
        needOutLine = true,
    })
    self.mShowStat2Lab:setPosition(cc.p(cardW / 2, 18))
    self.mShowStatCard:addChild(self.mShowStat2Lab, 4)

    -- Hàng nút hành động cân xứng: ĐỘI HÌNH trái, THÍCH + đếm phải
    self.mFormationBtn = ui.newButton({
        normalImage = "phb_4.png",
        position    = cc.p(72, 48),
        clickAction = function()
            local list = self:getCurrentList()
            local row = list[self.mSelectIndex]
            if not row then return end
            self:requestFormationByRow(row, tonumber(row.Rank) or self.mSelectIndex)
        end,
    })
    self.mFormationBtn:setScale(0.82)
    self.mRightPanel:addChild(self.mFormationBtn, 8)

    self.mPraiseBtn = ui.newButton({
        normalImage = "phb_8.png",
        position    = cc.p(166, 48),
        clickAction = function()
            local list = self:getCurrentList()
            local row = list[self.mSelectIndex]
            if not row then
                ui.showFlashView({ parent = self, text = "Hiện không có đối tượng để thích!" })
                return
            end
            local payload = self:getCurrentPayload()
            if payload and payload.IsPraise then
                ui.showFlashView({ parent = self, text = "Hôm nay bạn đã thích bảng xếp hạng này rồi!" })
                return
            end
            self:requestMakeZan(row, tonumber(row.Rank) or self.mSelectIndex)
        end,
    })
    self.mPraiseBtn:setScale(0.92)
    self.mRightPanel:addChild(self.mPraiseBtn, 8)

    self.mPraiseSparkHolder = cc.Node:create()
    self.mPraiseSparkHolder:setPosition(cc.p(166, 48))
    self.mRightPanel:addChild(self.mPraiseSparkHolder, 9)

    local pCountBg = createGlassBox(74, 34, cc.c4b(14, 22, 42, 225), cc.c4b(142, 174, 212, 125), 1)
    pCountBg:setPosition(cc.p(204, 31))
    self.mRightPanel:addChild(pCountBg, 7)
    self.mPraiseCountBg = pCountBg

    local pIcon = ui.newSprite("phb_9.png")
    pIcon:setScale(0.70)
    pIcon:setPosition(cc.p(18, 17))
    pCountBg:addChild(pIcon, 4)
    self.mPraiseCountIcon = pIcon

    self.mPraiseLab = ui.newLabel({
        text        = ": 0",
        font        = _FONT_PANGWA,
        size        = 16,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mPraiseLab:setAnchorPoint(cc.p(0, 0.5))
    self.mPraiseLab:setPosition(cc.p(30, 17))
    pCountBg:addChild(self.mPraiseLab, 4)

    self.mEmptyShowcaseLab = ui.newLabel({
        text        = "Chọn người chơi\nđể xem chi tiết",
        font        = _FONT_PANGWA,
        size        = 18,
        color       = cc.c3b(182, 202, 230),
        needOutLine = true,
        align       = cc.TEXT_ALIGNMENT_CENTER,
    })
    self.mEmptyShowcaseLab:setPosition(cc.p(panelW / 2, 290))
    self.mEmptyShowcaseLab:setVisible(false)
    self.mRightPanel:addChild(self.mEmptyShowcaseLab, 7)
end

function RankScene:updateScopeVisuals()
    for scId, info in pairs(self.mScopeTabs) do
        local isSel = (scId == self.mScope)
        if info.activeSp and not tolua.isnull(info.activeSp) then
            info.activeSp:setVisible(isSel)
        end
        if info.inactiveSp and not tolua.isnull(info.inactiveSp) then
            info.inactiveSp:setVisible(not isSel)
        end
        if info.label and not tolua.isnull(info.label) then
            info.label:setColor(isSel and cc.c3b(255, 234, 128) or cc.c3b(196, 212, 234))
        end
    end

    if not tolua.isnull(self.mServerChipLab) then
        local showArrow = (self.mScope ~= ScopeType.eFriends)
        if self.mServerChipArrow and not tolua.isnull(self.mServerChipArrow) then
            self.mServerChipArrow:setVisible(showArrow)
        end
        if self.mScope == ScopeType.eCross then
            local cnt = type(self.mServerList) == "table" and math.max(1, #self.mServerList) or 1
            self.mServerChipLab:setString(string.format("Toàn Cụm (%d Server)", cnt))
            self.mServerChipLab:setColor(cc.c3b(122, 232, 255))
        elseif self.mScope == ScopeType.eFriends then
            self.mServerChipLab:setString("Bạn Bè & Bản Thân")
            self.mServerChipLab:setColor(cc.c3b(136, 255, 174))
        else
            local activeName = self.mServerMeta.ServerName or ("S" .. tostring(self.mActiveServerId))
            for _, sv in ipairs(self.mServerList or {}) do
                if tonumber(sv.ServerID) == tonumber(self.mActiveServerId) then
                    activeName = sv.ServerName or activeName
                    break
                end
            end
            self.mServerChipLab:setString(truncateText(activeName, 26))
            self.mServerChipLab:setColor(cc.c3b(255, 228, 120))
        end
    end

    local meta = BOARD_META[self.mRankType]
    if not tolua.isnull(self.mColMetricLab) and meta then
        self.mColMetricLab:setString(meta.colTitle or "ĐIỂM")
    end
    if not tolua.isnull(self.mColNameLab) then
        self.mColNameLab:setString(self.mRankType == RankType.eGuildRank and "CÔNG HỘI" or "NGƯỜI CHƠI")
    end
end

function RankScene:refreshMyRankBar()
    if tolua.isnull(self.mMyRankNumLab) then return end
    local payload = self:getCurrentPayload()
    local myRow = payload and payload.MyRank

    self.mMyRankAvatarHolder:removeAllChildren(true)

    if not myRow then
        self.mMyRankNumLab:setString("--")
        self.mMyRankMetricLab:setString("")
        if self.mRankType == RankType.eGuildRank then
            self.mMyRankNameLab:setString("Chưa gia nhập Công Hội")
            self.mMyRankSubLab:setString("Tham gia Công Hội để lên bảng xếp hạng")
        elseif self.mScope == ScopeType.eServer and tonumber(self.mActiveServerId) ~= tonumber(self.mMyServerId) then
            self.mMyRankNameLab:setString("Đang xem bảng của máy chủ khác")
            self.mMyRankSubLab:setString("Mở menu máy chủ phía trên để quay lại")
        else
            self.mMyRankNameLab:setString("Chưa có trên bảng xếp hạng")
            self.mMyRankSubLab:setString("Hãy tăng sức mạnh để ghi danh!")
        end
        return
    end

    local rankVal = tonumber(myRow.Rank) or 0
    self.mMyRankNumLab:setString(rankVal > 0 and ("#" .. tostring(rankVal)) or "--")

    local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(myRow.TopHeroModelId))
        or tonumber(myRow.HeadImageId)
        or 12010001
    local card = createNativeHeroCard(headId, myRow.FashionModelId, 0.48)
    self.mMyRankAvatarHolder:addChild(card)

    self.mMyRankNameLab:setString(truncateText(tostring(myRow.Name or myRow.GuildName or ""), 24))
    self.mMyRankSubLab:setString(self:formatRowSubtitle(myRow))
    self.mMyRankMetricLab:setString(self:formatMetricShort(myRow))
end

function RankScene:selectRowIndex(idx)
    local list = self:getCurrentList()
    if not list[idx] then return end
    self.mSelectIndex = idx
    for i, node in pairs(self.mRowNodes) do
        if not tolua.isnull(node) then
            local isSel = (i == idx)
            if node._selMark and not tolua.isnull(node._selMark) then
                node._selMark:setVisible(isSel)
            end
        end
    end
    self:refreshRightShowcase()
end

function RankScene:refreshRightShowcase()
    local list = self:getCurrentList()
    local row = list[self.mSelectIndex]

    self.mCrestHolder:removeAllChildren(true)
    self.mAuraHolder:removeAllChildren(true)
    self.mFigureHolder:removeAllChildren(true)
    self.mPraiseSparkHolder:removeAllChildren(true)

    local hasRow = (row ~= nil)
    self.mShowStatCard:setVisible(hasRow)
    self.mStageRing:setVisible(hasRow)
    self.mFormationBtn:setVisible(hasRow)
    self.mPraiseBtn:setVisible(hasRow)
    self.mPraiseCountBg:setVisible(hasRow)
    self.mEmptyShowcaseLab:setVisible(not hasRow)

    if not row then
        self.mShowNameLab:setString("")
        self.mShowSubLab:setString("")
        return
    end

    local rankNum = tonumber(row.Rank) or self.mSelectIndex
    if rankNum >= 1 and rankNum <= 3 then
        local crestImg = ({ [1] = "phb_1.png", [2] = "phb_2.png", [3] = "phb_3.png" })[rankNum]
        local crest = ui.newSprite(crestImg)
        crest:setScale(0.76)
        self.mCrestHolder:addChild(crest)
    else
        local pill = createGlassBox(126, 30, cc.c4b(26, 38, 64, 235), cc.c4b(226, 182, 76, 200), 1)
        pill:setPosition(cc.p(-63, -15))
        self.mCrestHolder:addChild(pill, 1)
        local rLbl = ui.newLabel({
            text        = "HẠNG #" .. tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = 16,
            color       = cc.c3b(255, 228, 110),
            needOutLine = true,
        })
        rLbl:setPosition(cc.p(0, 0))
        self.mCrestHolder:addChild(rLbl, 4)
    end

    local vipVal = tonumber(row.Vip or row.VIP) or 0
    local vipStr = (vipVal > 0 and row.IsGuildRow ~= 1 and self.mRankType ~= RankType.eGuildRank)
        and string.format(" [VIP %d]", vipVal)
        or ""
    self.mShowNameLab:setString(truncateText(tostring(row.Name or row.PlayerName or ""), 18) .. vipStr)
    self.mShowNameLab:setColor(RANK_TOP_COLORS[rankNum] or ColorList.ccWhite)

    local subLine = ""
    if row.IsGuildRow == 1 or self.mRankType == RankType.eGuildRank then
        subLine = string.format("%s | Hội trưởng: %s", self:getShortServerTag(row), truncateText(row.LeaderName or "HT", 16))
    else
        local guild = tostring(row.Guild or row.GuildName or "")
        if guild ~= "" and guild ~= "0" then
            subLine = string.format("%s | Lv.%s | Bang: %s", self:getShortServerTag(row), fmtNum(row.Lv or 1), truncateText(guild, 14))
        else
            subLine = string.format("%s | Lv.%s", self:getShortServerTag(row), fmtNum(row.Lv or 1))
        end
    end
    self.mShowSubLab:setString(subLine)

    if rankNum <= 3 then
        safeNewEffect({
            parent     = self.mAuraHolder,
            effectName = "effect_ui_renwutupo_beijingguang",
            animation  = "guang",
            loop       = true,
            scale      = rankNum == 1 and 0.72 or 0.58,
            position   = cc.p(0, 0),
        })
    end

    local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(row.TopHeroModelId))
        or tonumber(row.HeadImageId)
        or 12010001
    local figureName = resolveHeroFigureName(headId, row.FashionModelId)
    figure.createFigure({
        figureName = figureName,
        parent     = self.mFigureHolder,
        zorder     = 5,
        position   = cc.p(0, 0),
        scale      = 0.55,
    })

    local stat1, stat2 = self:formatShowcaseStats(row)
    self.mShowStat1Lab:setString(stat1)
    self.mShowStat2Lab:setString(stat2)

    local payload = self:getCurrentPayload()
    local praised = payload and payload.IsPraise
    local pNum = tonumber(row.PraiseNum) or 0
    self.mPraiseLab:setString(": " .. fmtNum(pNum))
    self.mPraiseBtn:setOpacity(praised and 145 or 255)

    if not praised then
        safeNewEffect({
            parent     = self.mPraiseSparkHolder,
            effectName = "effect_ui_baoxiangxingxing",
            animation  = "zhong",
            loop       = true,
            scale      = 0.42,
            position   = cc.p(0, 0),
        })
    end
end

function RankScene:renderCurrentBoard()
    self:refreshSidebarSelection()
    self:updateScopeVisuals()

    local list = self:getCurrentList()
    self.mTableListView:removeAllItems()
    self.mRowNodes = {}

    local total = type(list) == "table" and #list or 0
    if total == 0 then
        self.mEmptyListLab:setVisible(true)
        if self.mScope == ScopeType.eFriends then
            self.mEmptyListLab:setString("Chưa có bạn bè trên bảng xếp hạng này")
        else
            self.mEmptyListLab:setString("Chưa có dữ liệu xếp hạng")
        end
        self.mSelectIndex = 1
    else
        self.mEmptyListLab:setVisible(false)
        if self.mSelectIndex < 1 or self.mSelectIndex > total then
            self.mSelectIndex = 1
        end
        for i = 1, total do
            local row = list[i]
            if row then
                local cell = self:createRankingRow(row, i)
                self.mRowNodes[i] = cell
                self.mTableListView:pushBackCustomItem(cell)
            end
        end
        self.mTableListView:jumpToTop()
    end

    self:refreshMyRankBar()
    self:refreshRightShowcase()
end

function RankScene:switchTab(rankType)
    self:closeServerDropdown()
    self.mRankType = rankType
    if rankType == RankType.eCrossServerRank and self.mScope == ScopeType.eServer then
        self.mScope = ScopeType.eCross
    end
    self.mSelectIndex = 1
    self:refreshSidebarSelection()
    self:updateScopeVisuals()
    self:loadActiveBoard(false)
end

function RankScene:switchScope(scope)
    self:closeServerDropdown()
    if self.mScope == scope then return end
    self.mScope = scope
    self.mSelectIndex = 1
    self:updateScopeVisuals()
    self:loadActiveBoard(false)
end

function RankScene:loadActiveBoard(forceReload)
    local key = self:cacheKey(self.mRankType, self.mScope, self.mActiveServerId)
    local cached = self.mCache[key]
    if cached and not forceReload then
        self:renderCurrentBoard()
        return
    end
    self:requestRankInfo(self.mRankType, self.mScope, self.mActiveServerId, function()
        if tolua.isnull(self) then return end
        self:renderCurrentBoard()
    end)
end

function RankScene:requestRankInfo(rankType, scope, serverId, callback)
    local reqScope = scope or self.mScope
    if rankType == RankType.eCrossServerRank and reqScope == ScopeType.eServer then
        reqScope = ScopeType.eCross
    end
    local reqSid = (reqScope == ScopeType.eServer) and (tonumber(serverId) or self.mActiveServerId or 0) or 0
    local reqKey = self:cacheKey(rankType, reqScope, reqSid)

    LoadingWait:begin(self)
    HttpRequest("LeaderBoard", "RankList", { rankType, reqScope, reqSid }, function(retVal)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if retVal and retVal.Status == 0 and retVal.Value then
            local val = retVal.Value
            if tonumber(val.ServerId) and tonumber(val.ServerId) > 0 then
                self.mMyServerId = tonumber(val.ServerId)
            end
            if val.ServerName and val.ServerName ~= "" then
                self.mServerMeta.ServerName = val.ServerName
            end
            if val.ServerShort and val.ServerShort ~= "" then
                self.mServerMeta.ServerShort = val.ServerShort
            end
            if type(val.Servers) == "table" and #val.Servers > 0 then
                self.mServerList = val.Servers
            end
            if reqScope == ScopeType.eServer and tonumber(val.ActiveServerId) and tonumber(val.ActiveServerId) > 0 then
                self.mActiveServerId = tonumber(val.ActiveServerId)
            end
            if not tolua.isnull(self.mHeaderFapLab) then
                local pInfo = NetworkResData and NetworkResData.getPlayerInfo and NetworkResData:getPlayerInfo()
                local myFap = tonumber(pInfo and pInfo.FAP) or 0
                self.mHeaderFapLab:setString(string.format("Chiến Lực: %s  |  %s", fmtBig(myFap), self.mServerMeta.ServerName or "S1"))
            end

            self.mCache[reqKey] = {
                RankList   = val.RankList or {},
                MyRank     = val.MyRank,
                IsPraise   = val.IsPraise,
                Scope      = val.Scope or reqScope,
                TotalCount = val.TotalCount or 0,
            }
            if callback then callback(self.mCache[reqKey]) end
        end
    end)
end

function RankScene:requestFormationByRow(row, rankIndex)
    if not row then return end
    local targetPid = tostring(row.PlayerId or row.Id or "")
    local reqScope = self.mScope
    if self.mRankType == RankType.eCrossServerRank and reqScope == ScopeType.eServer then
        reqScope = ScopeType.eCross
    end
    LoadingWait:begin(self)
    HttpRequest("LeaderBoard", "Formation", { self.mRankType, rankIndex or 1, targetPid, reqScope }, function(retVal)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if retVal and retVal.Status == 0 and retVal.Value then
            local val = retVal.Value
            if val.Vip and val.Formation and val.Formation.PlayerInfo then
                val.Formation.PlayerInfo.Vip = val.Vip
            end
            local formInfo = val.Formation or val
            local pInfo = formInfo and formInfo.PlayerInfo or {}
            local tempLayer = require("Formation.PlayerFormationLayer").new({
                isMyself      = false,
                combatPet     = (val.Formation and val.Formation.CombatPet) or val.CombatPet,
                formationInfo = formInfo,
                playerLv      = tonumber(pInfo.Lv or pInfo.LV) or 1,
            })
            self:addChild(tempLayer, 20)
            tempLayer:setPosition(cc.p(0, 0))
        end
    end)
end

function RankScene:requestMakeZan(row, rankIndex)
    if not row then return end
    local targetKey = tostring(row.PraiseKey or row.PlayerId or row.Id or "")
    local reqScope = self.mScope
    if self.mRankType == RankType.eCrossServerRank and reqScope == ScopeType.eServer then
        reqScope = ScopeType.eCross
    end
    LoadingWait:begin(self)
    HttpRequest("LeaderBoard", "Praise", { self.mRankType, rankIndex or 1, targetKey, reqScope }, function(retVal)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if retVal and retVal.Status == 0 and retVal.Value then
            if retVal.Value.BaseGetGameResourceList and type(ShowRewardGoods) == "function" then
                ShowRewardGoods(retVal.Value.BaseGetGameResourceList)
            end
            local newNum = tonumber(retVal.Value.PraiseNum) or ((tonumber(row.PraiseNum) or 0) + 1)
            row.PraiseNum = newNum
            local payload = self:getCurrentPayload()
            if payload then
                payload.IsPraise = true
            end
            for k, _ in pairs(self.mCache) do
                if tostring(k):sub(1, 3) == "10:" then
                    self.mCache[k] = nil
                end
            end
            self:refreshRightShowcase()
        end
    end)
end

return RankScene
