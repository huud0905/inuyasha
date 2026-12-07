--[[
    文件名: RankScene.lua
    描述：Bảng Xếp Hạng đa chuyên mục (Bố cục 3 cột hiện đại: Danh mục Accordion | Bảng xếp hạng Top 1-50 + Hạng của bạn | Khung nhân vật Spine & Thao tác)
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
            { tag = RankType.eCultivateRank, text = "Bồi Dưỡng",   colTitle = "ĐIỂM BỒI DƯỠNG" },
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
    [1] = cc.c3b(255, 224, 96),  -- Vàng Top 1
    [2] = cc.c3b(228, 238, 250), -- Bạc Top 2
    [3] = cc.c3b(245, 184, 138), -- Đồng Top 3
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
    -- Tránh cắt giữa ký tự UTF-8 đa byte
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

local function resolveHeroAvatarPic(headId, fashionId)
    local mid = tonumber(headId) or 12010001
    local heroModel = (HeroModel and HeroModel.items and HeroModel.items[mid])
        or (HeroModel and HeroModel.items and HeroModel.items[12010001])
    local pic = heroModel and heroModel.smallPic or "xy_s_1002"
    local fid = tonumber(fashionId) or 0
    if fid > 0 and heroModel and heroModel.specialType == 255 and FashionModel and FashionModel.items then
        local fm = FashionModel.items[fid]
        if fm and fm.headerPic and fm.headerPic ~= "" then
            pic = fm.headerPic
        end
    end
    local fullName = string.format("%s.png", tostring(pic))
    if type(CheckFileExist) == "function" and not CheckFileExist(fullName) then
        return "xy_s_1002.png"
    end
    return fullName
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

local function makeColorBox(size, r, g, b, a)
    local node = ccui.Layout:create()
    node:setContentSize(size)
    node:setTouchEnabled(false)
    if cc.LayerColor and cc.LayerColor.create then
        local bg = cc.LayerColor:create(cc.c4b(r or 14, g or 18, b or 28, a or 220), size.width, size.height)
        if bg then
            bg:setContentSize(size)
            bg:setPosition(cc.p(0, 0))
            node:addChild(bg, -1)
            node._bgLayer = bg
        end
    end
    return node
end

local function addBorderFrame(parent, size, r, g, b, a, thickness, zOrder)
    if not (cc.LayerColor and cc.LayerColor.create) then return end
    local t = thickness or 2
    local c = cc.c4b(r, g, b, a or 220)
    local z = zOrder or 8
    local top = cc.LayerColor:create(c, size.width, t)
    top:setContentSize(cc.size(size.width, t))
    top:setPosition(cc.p(0, size.height - t))
    parent:addChild(top, z)

    local bot = cc.LayerColor:create(c, size.width, t)
    bot:setContentSize(cc.size(size.width, t))
    bot:setPosition(cc.p(0, 0))
    parent:addChild(bot, z)

    local left = cc.LayerColor:create(c, t, size.height)
    left:setContentSize(cc.size(t, size.height))
    left:setPosition(cc.p(0, 0))
    parent:addChild(left, z)

    local right = cc.LayerColor:create(c, t, size.height)
    right:setContentSize(cc.size(t, size.height))
    right:setPosition(cc.p(size.width - t, 0))
    parent:addChild(right, z)
end

local function createHeroAvatarNode(headId, fashionId, boxSize, borderColor)
    local sz = boxSize or 48
    local holder = makeColorBox(cc.size(sz, sz), 16, 20, 32, 240)
    local pic = resolveHeroAvatarPic(headId, fashionId)
    local sp = ui.newSprite(pic)
    if sp and not tolua.isnull(sp) then
        local spSize = sp:getContentSize()
        if spSize and spSize.width > 0 and spSize.height > 0 then
            local inner = sz - 4
            local sc = math.min(inner / spSize.width, inner / spSize.height)
            sp:setScale(sc)
        else
            sp:setScale(0.46)
        end
        sp:setPosition(cc.p(sz / 2, sz / 2))
        holder:addChild(sp, 2)
    end
    local bc = borderColor or { 195, 165, 95, 210 }
    addBorderFrame(holder, cc.size(sz, sz), bc[1], bc[2], bc[3], bc[4], 2, 5)
    return holder
end

local function bindTapLayout(layout, onTap)
    layout:setTouchEnabled(true)
    layout:setSwallowTouches(false)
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
    self.mExpandedCats = {
        power     = true,
        conquest  = false,
        community = false,
    }
    self.mRowNodes = {}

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

    self:rebuildSidebar()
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

function RankScene:formatRowTitle(row)
    if not row then return "" end
    local rawName = tostring(row.Name or row.PlayerName or "")
    local prefix = ""
    if self.mScope == ScopeType.eCross or self.mScope == ScopeType.eFriends then
        prefix = "[" .. self:getShortServerTag(row) .. "] "
    end
    return truncateText(prefix .. rawName, 26)
end

function RankScene:formatRowSubtitle(row)
    if not row then return "" end
    if row.IsGuildRow == 1 or self.mRankType == RankType.eGuildRank then
        local leader = tostring(row.LeaderName or "Hội Trưởng")
        local gLv = tonumber(row.GuildLv or row.Lv) or 1
        local mem = tonumber(row.MemberCount) or 1
        return truncateText(string.format("Bang Cấp %d • %d TV • HT: %s", gLv, mem, leader), 38)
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
    return truncateText(table.concat(parts, " • "), 38)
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
        local line2 = string.format("Bang Cấp %d • %d TV • HT: %s",
            tonumber(row.GuildLv or row.Lv) or 1,
            tonumber(row.MemberCount) or 1,
            truncateText(row.LeaderName or "Hội Trưởng", 16))
        return line1, line2
    elseif rType == RankType.eGeneralsRank then
        local hName = getHeroDisplayName(row.TopHeroModelId or row.HeadImageId)
        local line1 = string.format("Tướng: %s", truncateText(hName ~= "" and hName or "Thần Tướng", 18))
        local line2 = string.format("Lực Tướng: %s • Tổng: %s", fmtBig(row.TopHeroFAP or 0), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eCultivateRank then
        local line1 = string.format("Điểm Bồi Dưỡng: %s", fmtNum(row.CultivateScore or 0))
        local line2 = string.format("ĐP +%d • CS %d • YH %d",
            tonumber(row.TotalStep) or 0,
            tonumber(row.TotalReborn) or 0,
            tonumber(row.TotalDemonLv) or 0)
        return line1, line2
    elseif rType == RankType.eTowerRank then
        local line1 = string.format("Leo Tháp: Tầng %s", fmtNum(row.TowerCount or 0))
        local line2 = string.format("Uy Vọng: %s • Lực: %s", fmtNum(row.UnchartedPrestige or 0), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eStarRank then
        local line1 = string.format("Tổng Sao Ải: %s sao", fmtNum(row.StarCount or 0))
        local line2 = string.format("Cấp Độ: Lv.%s • Lực: %s", fmtNum(row.Lv or 1), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eCrossServerRank then
        local line1 = string.format("Điểm PvP LSV: %s", fmtNum(row.Rate or row.Score or 0))
        local line2 = string.format("Tỉ lệ thắng: %d%% • Lực: %s", tonumber(row.WinRate) or 50, fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.ePraiseRank then
        local line1 = string.format("Nhân Khí: %s Lượt thích", fmtNum(row.PraiseNum or 0))
        local line2 = string.format("Lv.%s • Chiến Lực: %s", fmtNum(row.Lv or 1), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eRedBag then
        local line1 = string.format("Tổng Lì Xì: %s", fmtNum(row.TotalFund or 0))
        local line2 = string.format("Lv.%s • Chiến Lực: %s", fmtNum(row.Lv or 1), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eLvRank then
        local line1 = string.format("Cấp Độ: Lv.%s", fmtNum(row.Lv or 1))
        local line2 = string.format("Chiến Lực: %s • Thích: %s", fmtBig(row.FAP or 0), fmtNum(row.PraiseNum or 0))
        return line1, line2
    end
    local line1 = string.format("Chiến Lực: %s", fmtBig(row.FAP or 0))
    local line2 = string.format("Lv.%s • Nhân Khí: %s", fmtNum(row.Lv or 1), fmtNum(row.PraiseNum or 0))
    return line1, line2
end

function RankScene:createBgAndHeader()
    local nodeRoot = require("Common.CommonBgLayer").new({
        bgSprite     = "phb_7.jpg",
        closeFile    = "c_22.png",
        bgSize       = cc.size(1136, 640),
        returnAction = function()
            game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
        end,
    })
    self:addChild(nodeRoot)
    self.mNodeRoot = nodeRoot.mBgSprite
    if nodeRoot.mCloseBtn and not tolua.isnull(nodeRoot.mCloseBtn) then
        nodeRoot.mCloseBtn:setVisible(false)
    end

    local dim = makeColorBox(cc.size(1136, 640), 8, 10, 18, 138)
    dim:setPosition(cc.p(0, 0))
    self.mNodeRoot:addChild(dim, 1)

    -- Thanh Top Header (y = 588..640)
    local topBar = makeColorBox(cc.size(1136, 52), 12, 14, 22, 238)
    topBar:setPosition(cc.p(0, 588))
    self.mNodeRoot:addChild(topBar, 12)

    local topGoldLine = makeColorBox(cc.size(1136, 2), 238, 182, 42, 185)
    topGoldLine:setPosition(cc.p(0, 0))
    topBar:addChild(topGoldLine, 3)

    -- Thông tin nhanh của người chơi góc trên trái
    local pInfo = NetworkResData and NetworkResData.getPlayerInfo and NetworkResData:getPlayerInfo()
    local myHead = tonumber(pInfo and pInfo.HeadImageId) or 12010001
    local myFashion = tonumber(pInfo and pInfo.FashionModelId) or 0
    local myName = tostring((pInfo and (pInfo.PlayerName or pInfo.Name)) or "Hiệp Khách")
    local myLv = tonumber(pInfo and pInfo.Lv) or 1
    local myFap = tonumber(pInfo and pInfo.FAP) or 0

    local miniAvatar = createHeroAvatarNode(myHead, myFashion, 38, { 240, 190, 62, 230 })
    miniAvatar:setPosition(cc.p(14, 7))
    topBar:addChild(miniAvatar, 4)

    self.mHeaderNameLab = ui.newLabel({
        text        = string.format("%s  •  Lv.%s", truncateText(myName, 20), fmtNum(myLv)),
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(255, 240, 185),
        needOutLine = true,
    })
    self.mHeaderNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderNameLab:setPosition(cc.p(62, 34))
    topBar:addChild(self.mHeaderNameLab, 4)

    self.mHeaderFapLab = ui.newLabel({
        text        = string.format("Chiến Lực: %s  •  %s", fmtBig(myFap), self.mServerMeta.ServerName or "S1"),
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(175, 205, 238),
        needOutLine = true,
    })
    self.mHeaderFapLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderFapLab:setPosition(cc.p(62, 13))
    topBar:addChild(self.mHeaderFapLab, 4)

    -- Tiêu đề góc phải + nút Đóng nổi bật phía trên thanh header
    local titleBadge = makeColorBox(cc.size(24, 24), 245, 188, 32, 255)
    titleBadge:setPosition(cc.p(888, 14))
    topBar:addChild(titleBadge, 4)

    local badgeTxt = ui.newLabel({
        text        = "#",
        font        = _FONT_PANGWA,
        size        = 18,
        color       = cc.c3b(20, 16, 10),
        needOutLine = false,
    })
    badgeTxt:setPosition(cc.p(12, 12))
    titleBadge:addChild(badgeTxt, 5)

    local titleLab = ui.newLabel({
        text        = "XẾP HẠNG",
        font        = _FONT_PANGWA,
        size        = 24,
        color       = cc.c3b(248, 248, 252),
        needOutLine = true,
    })
    titleLab:setAnchorPoint(cc.p(0, 0.5))
    titleLab:setPosition(cc.p(920, 26))
    topBar:addChild(titleLab, 4)

    local closeBox = makeColorBox(cc.size(40, 34), 178, 38, 44, 240)
    closeBox:setPosition(cc.p(1082, 9))
    topBar:addChild(closeBox, 20)
    addBorderFrame(closeBox, cc.size(40, 34), 255, 196, 196, 210, 1, 8)

    local closeLbl = ui.newLabel({
        text        = "X",
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(255, 255, 255),
        needOutLine = true,
    })
    closeLbl:setPosition(cc.p(20, 17))
    closeBox:addChild(closeLbl, 6)

    bindTapLayout(closeBox, function()
        game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
    end)
end

-- =========================================================================
-- CỘT 1: SIDEBAR DANH MỤC ACCORDION BÊN TRÁI (x = 0..206)
-- =========================================================================
function RankScene:createLeftSidebar()
    local sideW, sideH = 206, 586
    local sidePanel = makeColorBox(cc.size(sideW, sideH), 14, 16, 24, 240)
    sidePanel:setPosition(cc.p(0, 0))
    self.mNodeRoot:addChild(sidePanel, 6)

    local rightSep = makeColorBox(cc.size(2, sideH), 255, 255, 255, 28)
    rightSep:setPosition(cc.p(sideW - 2, 0))
    sidePanel:addChild(rightSep, 4)

    self.mSidebarList = ccui.ListView:create()
    self.mSidebarList:setDirection(ccui.ScrollViewDir.vertical)
    self.mSidebarList:setBounceEnabled(true)
    self.mSidebarList:setContentSize(cc.size(sideW - 2, sideH - 12))
    self.mSidebarList:setPosition(cc.p(0, 6))
    sidePanel:addChild(self.mSidebarList, 3)
end

function RankScene:rebuildSidebar()
    if tolua.isnull(self.mSidebarList) then return end
    self.mSidebarList:removeAllItems()

    local activeCatId = (BOARD_META[self.mRankType] and BOARD_META[self.mRankType].catId) or "power"
    local rowW = 204

    for _, cat in ipairs(CATEGORY_DEFS) do
        local isCatActive = (cat.id == activeCatId)
        local isExpanded = self.mExpandedCats[cat.id] == true

        -- Header nhóm (vàng nổi bật khi đang chọn, xám tối khi ẩn)
        local hdrH = 46
        local hdrLayout = makeColorBox(
            cc.size(rowW, hdrH),
            isCatActive and 242 or 22,
            isCatActive and 182 or 25,
            isCatActive and 24 or 36,
            isCatActive and 255 or 220
        )
        local sep = makeColorBox(cc.size(rowW, 1), 255, 255, 255, isCatActive and 0 or 22)
        sep:setPosition(cc.p(0, 0))
        hdrLayout:addChild(sep, 2)

        local hdrLab = ui.newLabel({
            text        = cat.title,
            font        = _FONT_PANGWA,
            size        = 19,
            color       = isCatActive and cc.c3b(18, 16, 12) or cc.c3b(226, 232, 245),
            needOutLine = not isCatActive,
        })
        hdrLab:setAnchorPoint(cc.p(0, 0.5))
        hdrLab:setPosition(cc.p(16, hdrH / 2))
        hdrLayout:addChild(hdrLab, 4)

        local arrowLab = ui.newLabel({
            text        = isExpanded and "^" or "v",
            font        = _FONT_PANGWA,
            size        = 18,
            color       = isCatActive and cc.c3b(24, 18, 10) or cc.c3b(235, 195, 70),
            needOutLine = false,
        })
        arrowLab:setAnchorPoint(cc.p(1, 0.5))
        arrowLab:setPosition(cc.p(rowW - 14, hdrH / 2))
        hdrLayout:addChild(arrowLab, 4)

        bindTapLayout(hdrLayout, function()
            local nowOpen = not self.mExpandedCats[cat.id]
            if nowOpen then
                for _, c in ipairs(CATEGORY_DEFS) do
                    self.mExpandedCats[c.id] = (c.id == cat.id)
                end
                if activeCatId ~= cat.id and cat.items[1] then
                    self:switchTab(cat.items[1].tag)
                else
                    self:rebuildSidebar()
                end
            else
                self.mExpandedCats[cat.id] = false
                self:rebuildSidebar()
            end
        end)
        self.mSidebarList:pushBackCustomItem(hdrLayout)

        -- Sub-items thuộc nhóm nếu đang mở rộng
        if isExpanded then
            for _, item in ipairs(cat.items) do
                local isSel = (item.tag == self.mRankType)
                local subH = 40
                local subLayout = makeColorBox(
                    cc.size(rowW, subH),
                    isSel and 104 or 16,
                    isSel and 82 or 19,
                    isSel and 22 or 28,
                    isSel and 215 or 230
                )

                if isSel then
                    local bar = makeColorBox(cc.size(5, subH), 255, 212, 64, 255)
                    bar:setPosition(cc.p(0, 0))
                    subLayout:addChild(bar, 5)
                end

                local subSep = makeColorBox(cc.size(rowW - 18, 1), 255, 255, 255, 16)
                subSep:setPosition(cc.p(14, 0))
                subLayout:addChild(subSep, 2)

                local subLab = ui.newLabel({
                    text        = item.text,
                    font        = _FONT_PANGWA,
                    size        = 17,
                    color       = isSel and cc.c3b(255, 236, 132) or cc.c3b(188, 196, 212),
                    needOutLine = true,
                })
                subLab:setAnchorPoint(cc.p(0, 0.5))
                subLab:setPosition(cc.p(24, subH / 2))
                subLayout:addChild(subLab, 4)

                bindTapLayout(subLayout, function()
                    self:switchTab(item.tag)
                end)
                self.mSidebarList:pushBackCustomItem(subLayout)
            end
        end
    end
end

-- =========================================================================
-- CỘT 2: BẢNG XẾP HẠNG CHÍNH Ở GIỮA (x = 214..810)
-- =========================================================================
function RankScene:createCenterTable()
    local panelW, panelH = 596, 572
    self.mCenterPanel = makeColorBox(cc.size(panelW, panelH), 18, 21, 30, 238)
    self.mCenterPanel:setPosition(cc.p(214, 8))
    self.mNodeRoot:addChild(self.mCenterPanel, 6)
    addBorderFrame(self.mCenterPanel, cc.size(panelW, panelH), 255, 255, 255, 32, 1, 10)

    -- Thanh Scope Tabs trên đầu bảng (BẢN SERVER | LIÊN SERVER | BẠN BÈ) + Nút chọn máy chủ
    self.mScopeTabs = {}
    local scopeDefs = {
        { id = ScopeType.eServer,  label = "Bản Server",  x = 12  },
        { id = ScopeType.eCross,   label = "Liên Server", x = 124 },
        { id = ScopeType.eFriends, label = "Bạn Bè",      x = 236 },
    }
    for _, sd in ipairs(scopeDefs) do
        local tabW, tabH = 106, 34
        local tabBox = ccui.Layout:create()
        tabBox:setContentSize(cc.size(tabW, tabH))
        tabBox:setPosition(cc.p(sd.x, 526))
        self.mCenterPanel:addChild(tabBox, 6)

        local inactiveBg = makeColorBox(cc.size(tabW, tabH), 34, 38, 52, 230)
        tabBox:addChild(inactiveBg, 1)

        local activeBg = makeColorBox(cc.size(tabW, tabH), 242, 244, 250, 255)
        activeBg:setVisible(false)
        tabBox:addChild(activeBg, 2)

        addBorderFrame(tabBox, cc.size(tabW, tabH), 255, 255, 255, 42, 1, 8)

        local lbl = ui.newLabel({
            text        = sd.label,
            font        = _FONT_PANGWA,
            size        = 16,
            color       = cc.c3b(200, 208, 224),
            needOutLine = false,
        })
        lbl:setPosition(cc.p(tabW / 2, tabH / 2))
        tabBox:addChild(lbl, 4)

        bindTapLayout(tabBox, function()
            if self.mRankType == RankType.eCrossServerRank and sd.id == ScopeType.eServer then
                ui.showFlashView({ parent = self, text = "PvP Liên Server chỉ hỗ trợ Toàn Cụm hoặc Bạn Bè!" })
                return
            end
            self:switchScope(sd.id)
        end)
        self.mScopeTabs[sd.id] = {
            box        = tabBox,
            activeBg   = activeBg,
            inactiveBg = inactiveBg,
            label      = lbl,
            size       = cc.size(tabW, tabH),
        }
    end

    -- Pill hiển thị / chuyển Máy Chủ (bên phải Scope Tabs)
    local srvW, srvH = 232, 34
    self.mServerChip = makeColorBox(cc.size(srvW, srvH), 28, 34, 48, 242)
    self.mServerChip:setPosition(cc.p(352, 526))
    self.mCenterPanel:addChild(self.mServerChip, 6)
    addBorderFrame(self.mServerChip, cc.size(srvW, srvH), 236, 184, 52, 165, 1, 8)

    self.mServerChipLab = ui.newLabel({
        text        = self.mServerMeta.ServerName or "S1",
        font        = _FONT_PANGWA,
        size        = 16,
        color       = cc.c3b(255, 228, 120),
        needOutLine = true,
    })
    self.mServerChipLab:setPosition(cc.p(srvW / 2, srvH / 2))
    self.mServerChip:addChild(self.mServerChipLab, 4)

    bindTapLayout(self.mServerChip, function()
        if self.mScope ~= ScopeType.eServer then return end
        if type(self.mServerList) ~= "table" or #self.mServerList <= 1 then return end
        local curIdx = 1
        for i, sv in ipairs(self.mServerList) do
            if tonumber(sv.ServerID) == tonumber(self.mActiveServerId) then
                curIdx = i
                break
            end
        end
        local nextIdx = (curIdx % #self.mServerList) + 1
        local nextSrv = self.mServerList[nextIdx]
        if nextSrv and tonumber(nextSrv.ServerID) then
            self.mActiveServerId = tonumber(nextSrv.ServerID)
            self.mSelectIndex = 1
            self:loadActiveBoard(false)
        end
    end)

    -- Thanh tiêu đề cột (XẾP HẠNG | NGƯỜI CHƠI | ĐIỂM)
    local colHdr = makeColorBox(cc.size(panelW, 30), 24, 28, 40, 235)
    colHdr:setPosition(cc.p(0, 488))
    self.mCenterPanel:addChild(colHdr, 5)

    local colSep = makeColorBox(cc.size(panelW, 2), 232, 182, 48, 145)
    colSep:setPosition(cc.p(0, 0))
    colHdr:addChild(colSep, 4)

    local hRank = ui.newLabel({
        text        = "XẾP HẠNG",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(180, 190, 210),
        needOutLine = false,
    })
    hRank:setPosition(cc.p(56, 16))
    colHdr:addChild(hRank, 3)

    self.mColNameLab = ui.newLabel({
        text        = "NGƯỜI CHƠI",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(180, 190, 210),
        needOutLine = false,
    })
    self.mColNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mColNameLab:setPosition(cc.p(174, 16))
    colHdr:addChild(self.mColNameLab, 3)

    self.mColMetricLab = ui.newLabel({
        text        = "CHIẾN LỰC",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(180, 190, 210),
        needOutLine = false,
    })
    self.mColMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mColMetricLab:setPosition(cc.p(panelW - 22, 16))
    colHdr:addChild(self.mColMetricLab, 3)

    -- Danh sách cuộn Top 1 - 50
    self.mTableListView = ccui.ListView:create()
    self.mTableListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mTableListView:setBounceEnabled(true)
    self.mTableListView:setItemsMargin(4)
    self.mTableListView:setContentSize(cc.size(panelW - 16, 408))
    self.mTableListView:setPosition(cc.p(8, 74))
    self.mCenterPanel:addChild(self.mTableListView, 4)

    self.mEmptyListLab = ui.newLabel({
        text        = "Chưa có dữ liệu xếp hạng",
        font        = _FONT_PANGWA,
        size        = 21,
        color       = cc.c3b(185, 196, 218),
        needOutLine = true,
    })
    self.mEmptyListLab:setPosition(cc.p(panelW / 2, 280))
    self.mEmptyListLab:setVisible(false)
    self.mCenterPanel:addChild(self.mEmptyListLab, 6)

    -- Thanh ghim "HẠNG CỦA BẠN" dưới đáy bảng (giống Free Fire)
    self.mMyRankBar = makeColorBox(cc.size(panelW, 68), 64, 70, 86, 246)
    self.mMyRankBar:setPosition(cc.p(0, 0))
    self.mCenterPanel:addChild(self.mMyRankBar, 8)

    local myTopLine = makeColorBox(cc.size(panelW, 2), 245, 192, 48, 225)
    myTopLine:setPosition(cc.p(0, 66))
    self.mMyRankBar:addChild(myTopLine, 5)

    self.mMyRankNumLab = ui.newLabel({
        text        = "--",
        font        = _FONT_PANGWA,
        size        = 25,
        color       = cc.c3b(255, 232, 118),
        needOutLine = true,
    })
    self.mMyRankNumLab:setPosition(cc.p(56, 34))
    self.mMyRankBar:addChild(self.mMyRankNumLab, 4)

    self.mMyRankAvatarHolder = cc.Node:create()
    self.mMyRankAvatarHolder:setPosition(cc.p(106, 11))
    self.mMyRankBar:addChild(self.mMyRankAvatarHolder, 4)

    self.mMyRankNameLab = ui.newLabel({
        text        = "Đang tải hạng của bạn...",
        font        = _FONT_PANGWA,
        size        = 18,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mMyRankNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankNameLab:setPosition(cc.p(164, 44))
    self.mMyRankBar:addChild(self.mMyRankNameLab, 4)

    self.mMyRankSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(215, 226, 245),
        needOutLine = true,
    })
    self.mMyRankSubLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankSubLab:setPosition(cc.p(164, 20))
    self.mMyRankBar:addChild(self.mMyRankSubLab, 4)

    self.mMyRankMetricLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 21,
        color       = cc.c3b(255, 232, 110),
        needOutLine = true,
    })
    self.mMyRankMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankMetricLab:setPosition(cc.p(panelW - 18, 43))
    self.mMyRankBar:addChild(self.mMyRankMetricLab, 4)

    self.mMyRankTagLab = ui.newLabel({
        text        = "HẠNG CỦA BẠN",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(255, 210, 75),
        needOutLine = true,
    })
    self.mMyRankTagLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankTagLab:setPosition(cc.p(panelW - 18, 19))
    self.mMyRankBar:addChild(self.mMyRankTagLab, 4)
end

function RankScene:createRankingRow(row, idx)
    local rowW, rowH = 580, 68
    local rankNum = tonumber(row.Rank) or idx

    local r, g, b, a = 30, 34, 46, 222
    local border = nil
    if rankNum == 1 then
        r, g, b, a = 178, 130, 24, 225
        border = { 255, 220, 84, 255 }
    elseif rankNum == 2 then
        r, g, b, a = 114, 126, 144, 212
        border = { 216, 228, 244, 240 }
    elseif rankNum == 3 then
        r, g, b, a = 138, 86, 56, 212
        border = { 228, 165, 122, 240 }
    elseif idx % 2 == 0 then
        r, g, b, a = 24, 27, 38, 222
    end

    local cell = makeColorBox(cc.size(rowW, rowH), r, g, b, a)
    if border then
        addBorderFrame(cell, cc.size(rowW, rowH), border[1], border[2], border[3], border[4], 2, 7)
    else
        local div = makeColorBox(cc.size(rowW, 1), 255, 255, 255, 20)
        div:setPosition(cc.p(0, 0))
        cell:addChild(div, 2)
    end

    -- Lớp viền sáng khi dòng đang được chọn để soi nhân vật bên phải
    local selOverlay = makeColorBox(cc.size(rowW, rowH), 255, 216, 78, 36)
    selOverlay:setPosition(cc.p(0, 0))
    selOverlay:setVisible(idx == self.mSelectIndex)
    cell:addChild(selOverlay, 6)

    local selAccent = makeColorBox(cc.size(5, rowH), 255, 224, 78, 255)
    selAccent:setPosition(cc.p(0, 0))
    selAccent:setVisible(idx == self.mSelectIndex)
    cell:addChild(selAccent, 9)

    cell._selOverlay = selOverlay
    cell._selAccent = selAccent

    -- Cột 1: Thứ hạng (#1, #2, #3 nổi bật kiểu huy chương)
    if rankNum <= 3 then
        local medalBg = makeColorBox(
            cc.size(44, 44),
            rankNum == 1 and 250 or (rankNum == 2 and 212 or 208),
            rankNum == 1 and 196 or (rankNum == 2 and 224 or 136),
            rankNum == 1 and 44 or (rankNum == 2 and 240 or 86),
            245
        )
        medalBg:setPosition(cc.p(26, 12))
        cell:addChild(medalBg, 4)
        addBorderFrame(medalBg, cc.size(44, 44), 255, 255, 255, 190, 2, 6)

        local mNum = ui.newLabel({
            text        = tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = 28,
            color       = cc.c3b(28, 20, 12),
            needOutLine = false,
        })
        mNum:setPosition(cc.p(22, 22))
        medalBg:addChild(mNum, 5)
    else
        local rLab = ui.newLabel({
            text        = tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = 24,
            color       = cc.c3b(220, 226, 240),
            needOutLine = true,
        })
        rLab:setPosition(cc.p(48, rowH / 2))
        cell:addChild(rLab, 4)
    end

    -- Cột 2: Ảnh đại diện Tướng + Tên + Thông tin phụ
    local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(row.TopHeroModelId))
        or tonumber(row.HeadImageId)
        or 12010001
    local avatarBorder = rankNum == 1 and { 255, 224, 96, 255 }
        or (rankNum == 2 and { 225, 235, 250, 240 })
        or (rankNum == 3 and { 235, 175, 128, 240 })
        or { 120, 136, 168, 190 }
    local avatar = createHeroAvatarNode(headId, row.FashionModelId, 48, avatarBorder)
    avatar:setPosition(cc.p(98, 10))
    cell:addChild(avatar, 4)

    local nameLab = ui.newLabel({
        text        = self:formatRowTitle(row),
        font        = _FONT_PANGWA,
        size        = 19,
        color       = rankNum == 1 and cc.c3b(255, 248, 210) or ColorList.ccWhite,
        needOutLine = true,
    })
    nameLab:setAnchorPoint(cc.p(0, 0.5))
    nameLab:setPosition(cc.p(158, 45))
    cell:addChild(nameLab, 5)

    local subLab = ui.newLabel({
        text        = self:formatRowSubtitle(row),
        font        = _FONT_PANGWA,
        size        = 14,
        color       = rankNum <= 3 and cc.c3b(245, 240, 225) or cc.c3b(182, 198, 222),
        needOutLine = true,
    })
    subLab:setAnchorPoint(cc.p(0, 0.5))
    subLab:setPosition(cc.p(158, 20))
    cell:addChild(subLab, 5)

    -- Cột 3: Điểm số nổi bật bên phải
    local metricLab = ui.newLabel({
        text        = self:formatMetricShort(row),
        font        = _FONT_PANGWA,
        size        = 21,
        color       = rankNum == 1 and cc.c3b(255, 245, 168) or cc.c3b(248, 250, 255),
        needOutLine = true,
    })
    metricLab:setAnchorPoint(cc.p(1, 0.5))
    metricLab:setPosition(cc.p(rowW - 14, rowH / 2))
    cell:addChild(metricLab, 5)

    bindTapLayout(cell, function()
        self:selectRowIndex(idx)
    end)

    return cell
end

-- =========================================================================
-- CỘT 3: KHUNG HIỂN THỊ NHÂN VẬT SPINE & THAO TÁC BÊN PHẢI (x = 818..1128)
-- =========================================================================
function RankScene:createRightShowcase()
    local panelW, panelH = 310, 572
    self.mRightPanel = makeColorBox(cc.size(panelW, panelH), 12, 15, 24, 165)
    self.mRightPanel:setPosition(cc.p(818, 8))
    self.mNodeRoot:addChild(self.mRightPanel, 6)
    addBorderFrame(self.mRightPanel, cc.size(panelW, panelH), 255, 255, 255, 28, 1, 10)

    local topAccent = makeColorBox(cc.size(panelW, 3), 245, 190, 44, 210)
    topAccent:setPosition(cc.p(0, panelH - 3))
    self.mRightPanel:addChild(topAccent, 9)

    -- Huy hiệu Top 1/2/3 hoặc số thứ hạng
    self.mCrestHolder = cc.Node:create()
    self.mCrestHolder:setPosition(cc.p(panelW / 2, 532))
    self.mRightPanel:addChild(self.mCrestHolder, 6)

    self.mShowNameLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 21,
        color       = cc.c3b(255, 232, 115),
        needOutLine = true,
    })
    self.mShowNameLab:setPosition(cc.p(panelW / 2, 488))
    self.mRightPanel:addChild(self.mShowNameLab, 6)

    self.mShowSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(205, 224, 248),
        needOutLine = true,
    })
    self.mShowSubLab:setPosition(cc.p(panelW / 2, 463))
    self.mRightPanel:addChild(self.mShowSubLab, 6)

    -- Vòng sáng bục đứng nhân vật
    self.mStageRing = ui.newSprite("phb_5.png")
    self.mStageRing:setPosition(cc.p(panelW / 2, 224))
    self.mStageRing:setScale(0.56)
    self.mRightPanel:addChild(self.mStageRing, 2)

    -- Khung chứa nhân vật Spine sống động (thay đổi khi chọn bất kỳ hạng 1-50)
    self.mFigureHolder = cc.Node:create()
    self.mFigureHolder:setPosition(cc.p(panelW / 2, 228))
    self.mRightPanel:addChild(self.mFigureHolder, 5)

    -- Thẻ chỉ số chi tiết dưới chân nhân vật
    local cardW, cardH = 286, 74
    self.mShowStatCard = makeColorBox(cc.size(cardW, cardH), 16, 20, 32, 226)
    self.mShowStatCard:setPosition(cc.p((panelW - cardW) / 2, 90))
    self.mRightPanel:addChild(self.mShowStatCard, 6)
    addBorderFrame(self.mShowStatCard, cc.size(cardW, cardH), 238, 188, 56, 120, 1, 8)

    self.mShowStat1Lab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 18,
        color       = cc.c3b(132, 255, 168),
        needOutLine = true,
    })
    self.mShowStat1Lab:setPosition(cc.p(cardW / 2, 50))
    self.mShowStatCard:addChild(self.mShowStat1Lab, 4)

    self.mShowStat2Lab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(218, 228, 245),
        needOutLine = true,
    })
    self.mShowStat2Lab:setPosition(cc.p(cardW / 2, 22))
    self.mShowStatCard:addChild(self.mShowStat2Lab, 4)

    -- Hai nút thao tác dưới cùng: XEM ĐỘI HÌNH & THÍCH
    self.mFormationBtn = ui.newButton({
        normalImage = "c_8.png",
        size        = cc.size(136, 44),
        text        = "Đội Hình",
        fontName    = _FONT_PANGWA,
        fontSize    = 18,
        textColor   = ColorList.ccWhite,
        needOutLine = true,
        position    = cc.p(82, 46),
        clickAction = function()
            local list = self:getCurrentList()
            local row = list[self.mSelectIndex]
            if not row then return end
            self:requestFormationByRow(row, tonumber(row.Rank) or self.mSelectIndex)
        end,
    })
    self.mRightPanel:addChild(self.mFormationBtn, 8)

    self.mPraiseBtn = ui.newButton({
        normalImage = "c_8.png",
        size        = cc.size(136, 44),
        text        = "Thích (0)",
        fontName    = _FONT_PANGWA,
        fontSize    = 17,
        textColor   = cc.c3b(255, 238, 125),
        needOutLine = true,
        position    = cc.p(228, 46),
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
    self.mRightPanel:addChild(self.mPraiseBtn, 8)

    self.mEmptyShowcaseLab = ui.newLabel({
        text        = "Chọn người chơi\nđể xem chi tiết",
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(185, 198, 220),
        needOutLine = true,
        align       = cc.TEXT_ALIGNMENT_CENTER,
    })
    self.mEmptyShowcaseLab:setPosition(cc.p(panelW / 2, 310))
    self.mEmptyShowcaseLab:setVisible(false)
    self.mRightPanel:addChild(self.mEmptyShowcaseLab, 7)
end

function RankScene:setButtonText(btn, txt)
    if tolua.isnull(btn) then return end
    if btn.mTitleLabel and not tolua.isnull(btn.mTitleLabel) then
        btn.mTitleLabel:setString(txt)
    elseif btn.setTitleText then
        btn:setTitleText(txt)
    end
end

function RankScene:updateScopeVisuals()
    for scId, info in pairs(self.mScopeTabs) do
        local isSel = (scId == self.mScope)
        if info.activeBg and not tolua.isnull(info.activeBg) then
            info.activeBg:setVisible(isSel)
        end
        if info.inactiveBg and not tolua.isnull(info.inactiveBg) then
            info.inactiveBg:setVisible(not isSel)
        end
        if info.label and not tolua.isnull(info.label) then
            info.label:setColor(isSel and cc.c3b(18, 22, 32) or cc.c3b(198, 206, 222))
        end
    end

    if not tolua.isnull(self.mServerChipLab) then
        if self.mScope == ScopeType.eCross then
            local cnt = type(self.mServerList) == "table" and math.max(1, #self.mServerList) or 1
            self.mServerChipLab:setString(string.format("Toàn Cụm (%d Server)", cnt))
            self.mServerChipLab:setColor(cc.c3b(130, 232, 255))
        elseif self.mScope == ScopeType.eFriends then
            self.mServerChipLab:setString("Bạn Bè & Bản Thân")
            self.mServerChipLab:setColor(cc.c3b(138, 255, 175))
        else
            local activeName = self.mServerMeta.ServerName or ("S" .. tostring(self.mActiveServerId))
            for _, sv in ipairs(self.mServerList or {}) do
                if tonumber(sv.ServerID) == tonumber(self.mActiveServerId) then
                    activeName = sv.ServerName or activeName
                    break
                end
            end
            local suffix = (type(self.mServerList) == "table" and #self.mServerList > 1) and "  v" or ""
            self.mServerChipLab:setString(truncateText(activeName, 30) .. suffix)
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
            self.mMyRankSubLab:setString("Nhấn vào tên máy chủ phía trên để quay về máy chủ của bạn")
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
    local avatar = createHeroAvatarNode(headId, myRow.FashionModelId, 46, { 255, 218, 86, 240 })
    self.mMyRankAvatarHolder:addChild(avatar)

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
            if node._selOverlay and not tolua.isnull(node._selOverlay) then
                node._selOverlay:setVisible(isSel)
            end
            if node._selAccent and not tolua.isnull(node._selAccent) then
                node._selAccent:setVisible(isSel)
            end
        end
    end
    self:refreshRightShowcase()
end

function RankScene:refreshRightShowcase()
    local list = self:getCurrentList()
    local row = list[self.mSelectIndex]

    self.mCrestHolder:removeAllChildren(true)
    self.mFigureHolder:removeAllChildren(true)

    if not row then
        self.mShowNameLab:setString("")
        self.mShowSubLab:setString("")
        self.mShowStatCard:setVisible(false)
        self.mStageRing:setVisible(false)
        self.mFormationBtn:setVisible(false)
        self.mPraiseBtn:setVisible(false)
        self.mEmptyShowcaseLab:setVisible(true)
        return
    end

    self.mShowStatCard:setVisible(true)
    self.mStageRing:setVisible(true)
    self.mFormationBtn:setVisible(true)
    self.mPraiseBtn:setVisible(true)
    self.mEmptyShowcaseLab:setVisible(false)

    local rankNum = tonumber(row.Rank) or self.mSelectIndex
    if rankNum >= 1 and rankNum <= 3 then
        local crestImg = ({ [1] = "phb_1.png", [2] = "phb_2.png", [3] = "phb_3.png" })[rankNum]
        local crest = ui.newSprite(crestImg)
        crest:setScale(0.76)
        self.mCrestHolder:addChild(crest)
    else
        local pill = makeColorBox(cc.size(106, 32), 36, 44, 62, 235)
        pill:setAnchorPoint(cc.p(0.5, 0.5))
        pill:setPosition(cc.p(0, 0))
        addBorderFrame(pill, cc.size(106, 32), 238, 190, 62, 210, 1, 5)
        local rLbl = ui.newLabel({
            text        = "HẠNG #" .. tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = 17,
            color       = cc.c3b(255, 228, 110),
            needOutLine = true,
        })
        rLbl:setPosition(cc.p(53, 16))
        pill:addChild(rLbl, 4)
        self.mCrestHolder:addChild(pill)
    end

    local vipVal = tonumber(row.Vip or row.VIP) or 0
    local vipStr = (vipVal > 0 and row.IsGuildRow ~= 1 and self.mRankType ~= RankType.eGuildRank)
        and string.format(" [VIP %d]", vipVal)
        or ""
    self.mShowNameLab:setString(truncateText(tostring(row.Name or row.PlayerName or ""), 18) .. vipStr)
    self.mShowNameLab:setColor(RANK_TOP_COLORS[rankNum] or ColorList.ccWhite)

    local subLine = ""
    if row.IsGuildRow == 1 or self.mRankType == RankType.eGuildRank then
        subLine = string.format("%s • Hội trưởng: %s", self:getShortServerTag(row), truncateText(row.LeaderName or "HT", 16))
    else
        local guild = tostring(row.Guild or row.GuildName or "")
        if guild ~= "" and guild ~= "0" then
            subLine = string.format("%s • Lv.%s • Bang: %s", self:getShortServerTag(row), fmtNum(row.Lv or 1), truncateText(guild, 14))
        else
            subLine = string.format("%s • Lv.%s", self:getShortServerTag(row), fmtNum(row.Lv or 1))
        end
    end
    self.mShowSubLab:setString(subLine)

    -- Nhân vật Spine sống động
    local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(row.TopHeroModelId))
        or tonumber(row.HeadImageId)
        or 12010001
    local figureName = resolveHeroFigureName(headId, row.FashionModelId)
    figure.createFigure({
        figureName = figureName,
        parent     = self.mFigureHolder,
        zorder     = 5,
        position   = cc.p(0, 0),
        scale      = 0.50,
    })

    local stat1, stat2 = self:formatShowcaseStats(row)
    self.mShowStat1Lab:setString(stat1)
    self.mShowStat2Lab:setString(stat2)

    local payload = self:getCurrentPayload()
    local praised = payload and payload.IsPraise
    local pNum = tonumber(row.PraiseNum) or 0
    self:setButtonText(self.mPraiseBtn, praised and ("Đã thích (" .. fmtNum(pNum) .. ")") or ("Thích (" .. fmtNum(pNum) .. ")"))
    self.mPraiseBtn:setOpacity(praised and 165 or 255)
end

function RankScene:renderCurrentBoard()
    self:rebuildSidebar()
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
    self.mRankType = rankType
    local meta = BOARD_META[rankType]
    if meta and meta.catId then
        for _, c in ipairs(CATEGORY_DEFS) do
            self.mExpandedCats[c.id] = (c.id == meta.catId)
        end
    end
    if rankType == RankType.eCrossServerRank and self.mScope == ScopeType.eServer then
        self.mScope = ScopeType.eCross
    end
    self.mSelectIndex = 1
    self:rebuildSidebar()
    self:updateScopeVisuals()
    self:loadActiveBoard(false)
end

function RankScene:switchScope(scope)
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
                self.mHeaderFapLab:setString(string.format("Chiến Lực: %s  •  %s", fmtBig(myFap), self.mServerMeta.ServerName or "S1"))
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
            -- Làm mới cache bảng Nhân Khí để hiển thị điểm mới ngay khi chuyển sang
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
