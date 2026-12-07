--[[
    文件名: RankScene.lua
    描述：Bảng Xếp Hạng đa chuyên mục (Giao diện 3 cột tinh gọn, đồng bộ dữ liệu thật S1/S2/S3 & Liên Server, dropdown chọn máy chủ trực tiếp)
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
    [2] = cc.c3b(214, 232, 255), -- Bạc ánh xanh Top 2
    [3] = cc.c3b(255, 188, 128), -- Đồng ấm Top 3
}

local ROW_TINT_COLORS = {
    [1] = cc.c3b(255, 240, 192), -- Vàng champagne nhẹ (Top 1)
    [2] = cc.c3b(236, 242, 255), -- Bạc sáng dịu (Top 2)
    [3] = cc.c3b(255, 234, 212), -- Đồng ấm dịu (Top 3)
}

local SERVER_BADGE_COLORS = {
    [1] = cc.c3b(255, 214, 92),  -- S1 Vàng
    [2] = cc.c3b(115, 228, 255), -- S2 Lam
    [3] = cc.c3b(132, 255, 168), -- S3 Lục
    [4] = cc.c3b(255, 168, 220), -- S4 Hồng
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

-- Tạo ảnh đại diện bằng CardNode gốc của game (đủ khung phẩm chất tự nhiên)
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
    card:setScale(scaleVal or 0.55)
    return card
end

-- Tạo sprite khớp đúng kích thước (hỗ trợ cả sprite thường và Scale9 gốc)
local function createSizedSprite(imgName, size)
    local sp = ui.newScale9Sprite(imgName)
    if sp.setPreferredSize then
        sp:setPreferredSize(size)
    else
        sp:setContentSize(size)
    end
    return sp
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
    self.mExpandedCats = {
        power     = true,
        conquest  = false,
        community = false,
    }
    self.mRowNodes = {}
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
-- NỀN & HEADER TINH GỌN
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

    -- Dải mực nền header gốc của BXH (phb_6.png)
    local topStrip = ui.newSprite("phb_6.png")
    local tsSize = topStrip:getContentSize()
    if tsSize and tsSize.width > 0 and tsSize.height > 0 then
        topStrip:setScaleX(1136 / tsSize.width)
        topStrip:setScaleY(58 / tsSize.height)
    end
    topStrip:setPosition(cc.p(568, 611))
    self.mNodeRoot:addChild(topStrip, 6)

    local topDiv = createSizedSprite("c_19.png", cc.size(1124, 3))
    topDiv:setPosition(cc.p(568, 582))
    self.mNodeRoot:addChild(topDiv, 7)

    -- Avatar CardNode gốc + thông tin cá nhân góc trên trái
    local pInfo = NetworkResData and NetworkResData.getPlayerInfo and NetworkResData:getPlayerInfo()
    local myHead = tonumber(pInfo and pInfo.HeadImageId) or 12010001
    local myFashion = tonumber(pInfo and pInfo.FashionModelId) or 0
    local myName = tostring((pInfo and (pInfo.PlayerName or pInfo.Name)) or "Hiệp Khách")
    local myLv = tonumber(pInfo and pInfo.Lv) or 1
    local myFap = tonumber(pInfo and pInfo.FAP) or 0

    local miniCard = createNativeHeroCard(myHead, myFashion, 0.44)
    miniCard:setPosition(cc.p(40, 611))
    self.mNodeRoot:addChild(miniCard, 8)

    self.mHeaderNameLab = ui.newLabel({
        text        = string.format("%s  |  Lv.%s", truncateText(myName, 20), fmtNum(myLv)),
        font        = _FONT_PANGWA,
        size        = 18,
        color       = cc.c3b(255, 236, 158),
        needOutLine = true,
    })
    self.mHeaderNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderNameLab:setPosition(cc.p(72, 622))
    self.mNodeRoot:addChild(self.mHeaderNameLab, 8)

    self.mHeaderFapLab = ui.newLabel({
        text        = string.format("Chiến Lực: %s  |  %s", fmtBig(myFap), self.mServerMeta.ServerName or "S1"),
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(210, 230, 252),
        needOutLine = true,
    })
    self.mHeaderFapLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderFapLab:setPosition(cc.p(72, 599))
    self.mNodeRoot:addChild(self.mHeaderFapLab, 8)

    -- Cúp vàng + tiêu đề BẢNG XẾP HẠNG + nút đóng gọn gàng bên phải
    local trophySp = ui.newSprite("syzb_18.png")
    trophySp:setScale(0.44)
    trophySp:setPosition(cc.p(826, 611))
    self.mNodeRoot:addChild(trophySp, 8)

    local titleLab = ui.newLabel({
        text        = "BẢNG XẾP HẠNG",
        font        = _FONT_PANGWA,
        size        = 24,
        color       = cc.c3b(255, 232, 128),
        needOutLine = true,
    })
    titleLab:setAnchorPoint(cc.p(0, 0.5))
    titleLab:setPosition(cc.p(852, 611))
    self.mNodeRoot:addChild(titleLab, 8)

    local closeBtn = ui.newButton({
        normalImage = "c_15.png",
        position    = cc.p(1088, 610),
        clickAction = function()
            game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
        end,
    })
    closeBtn:setScale(0.56)
    self.mNodeRoot:addChild(closeBtn, 20)
end

-- =========================================================================
-- CỘT 1: MENU CHUYÊN MỤC GỌN ĐẸP, ĐỒNG BỘ MÀU GỖ & XANH NGỌC
-- =========================================================================
function RankScene:createLeftSidebar()
    local sideW, sideH = 196, 558
    local sideBg = createSizedSprite("c_42.png", cc.size(sideW, sideH))
    sideBg:setPosition(cc.p(12 + sideW / 2, 14 + sideH / 2))
    self.mNodeRoot:addChild(sideBg, 5)

    self.mSidebarList = ccui.ListView:create()
    self.mSidebarList:setDirection(ccui.ScrollViewDir.vertical)
    self.mSidebarList:setBounceEnabled(true)
    if self.mSidebarList.setScrollBarEnabled then self.mSidebarList:setScrollBarEnabled(false) end
    self.mSidebarList:setItemsMargin(6)
    self.mSidebarList:setContentSize(cc.size(sideW - 16, sideH - 22))
    self.mSidebarList:setPosition(cc.p(20, 25))
    self.mNodeRoot:addChild(self.mSidebarList, 6)
end

function RankScene:rebuildSidebar()
    if tolua.isnull(self.mSidebarList) then return end
    self.mSidebarList:removeAllItems()

    local activeCatId = (BOARD_META[self.mRankType] and BOARD_META[self.mRankType].catId) or "power"
    local rowW = 180

    for _, cat in ipairs(CATEGORY_DEFS) do
        local isCatActive = (cat.id == activeCatId)
        local isExpanded = self.mExpandedCats[cat.id] == true

        local hdrH = 44
        local hdrLayout = ccui.Layout:create()
        hdrLayout:setContentSize(cc.size(rowW, hdrH))

        local hdrBg = createSizedSprite(isCatActive and "c_7.png" or "c_10.png", cc.size(rowW, hdrH))
        hdrBg:setPosition(cc.p(rowW / 2, hdrH / 2))
        hdrLayout:addChild(hdrBg, 1)

        local hdrLab = ui.newLabel({
            text        = cat.title,
            font        = _FONT_PANGWA,
            size        = 17,
            color       = isCatActive and cc.c3b(255, 248, 200) or cc.c3b(255, 224, 138),
            needOutLine = true,
        })
        hdrLab:setAnchorPoint(cc.p(0, 0.5))
        hdrLab:setPosition(cc.p(16, hdrH / 2))
        hdrLayout:addChild(hdrLab, 4)

        local arrowLab = ui.newLabel({
            text        = isExpanded and "-" or "+",
            font        = _FONT_PANGWA,
            size        = 20,
            color       = isCatActive and ColorList.ccWhite or cc.c3b(255, 224, 138),
            needOutLine = true,
        })
        arrowLab:setAnchorPoint(cc.p(1, 0.5))
        arrowLab:setPosition(cc.p(rowW - 14, hdrH / 2))
        hdrLayout:addChild(arrowLab, 4)

        bindTapLayout(hdrLayout, function()
            self:closeServerDropdown()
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

        if isExpanded then
            for _, item in ipairs(cat.items) do
                local isSel = (item.tag == self.mRankType)
                local subH = 38
                local subLayout = ccui.Layout:create()
                subLayout:setContentSize(cc.size(rowW, subH))

                local subBg = createSizedSprite(isSel and "dwdh_14.png" or "c_80.png", cc.size(rowW - 14, subH - 2))
                subBg:setPosition(cc.p(rowW / 2 + 3, subH / 2))
                if not isSel then
                    subBg:setColor(cc.c3b(235, 226, 206))
                end
                subLayout:addChild(subBg, 1)

                local subLab = ui.newLabel({
                    text        = item.text,
                    font        = _FONT_PANGWA,
                    size        = 16,
                    color       = isSel and cc.c3b(255, 246, 165) or cc.c3b(62, 36, 16),
                    needOutLine = isSel,
                })
                subLab:setPosition(cc.p(rowW / 2 + 3, subH / 2))
                subLayout:addChild(subLab, 4)

                bindTapLayout(subLayout, function()
                    self:closeServerDropdown()
                    self:switchTab(item.tag)
                end)
                self.mSidebarList:pushBackCustomItem(subLayout)
            end
        end
    end
end

-- =========================================================================
-- CỘT 2: BẢNG XẾP HẠNG THANH LỊCH + DROPDOWN CHỌN MÁY CHỦ TRỰC TIẾP
-- =========================================================================
function RankScene:createCenterTable()
    local panelX, panelY = 216, 14
    local panelW, panelH = 602, 518
    self.mCenterPanelRect = { x = panelX, y = panelY, w = panelW, h = panelH }

    -- 3 Tab phạm vi (Bản Server / Liên Server / Bạn Bè)
    self.mScopeTabs = {}
    local scopeDefs = {
        { id = ScopeType.eServer,  label = "Bản Server",  x = panelX + 60  },
        { id = ScopeType.eCross,   label = "Liên Server", x = panelX + 174 },
        { id = ScopeType.eFriends, label = "Bạn Bè",      x = panelX + 288 },
    }
    for _, sd in ipairs(scopeDefs) do
        local tabW, tabH = 110, 40
        local tabBox = ccui.Layout:create()
        tabBox:setContentSize(cc.size(tabW, tabH))
        tabBox:setAnchorPoint(cc.p(0.5, 0.5))
        tabBox:setPosition(cc.p(sd.x, panelY + panelH + 17))
        self.mNodeRoot:addChild(tabBox, 6)

        local inactiveSp = createSizedSprite("c_10.png", cc.size(tabW, tabH))
        inactiveSp:setPosition(cc.p(tabW / 2, tabH / 2))
        tabBox:addChild(inactiveSp, 1)

        local activeSp = createSizedSprite("c_9.png", cc.size(tabW, tabH))
        activeSp:setPosition(cc.p(tabW / 2, tabH / 2))
        activeSp:setVisible(false)
        tabBox:addChild(activeSp, 2)

        local lbl = ui.newLabel({
            text        = sd.label,
            font        = _FONT_PANGWA,
            size        = 15,
            color       = ColorList.ccWhite,
            needOutLine = true,
        })
        lbl:setPosition(cc.p(tabW / 2, tabH / 2 + 1))
        tabBox:addChild(lbl, 4)

        bindTapLayout(tabBox, function()
            self:closeServerDropdown()
            if self.mRankType == RankType.eCrossServerRank and sd.id == ScopeType.eServer then
                ui.showFlashView({ parent = self, text = "PvP Liên Server chỉ hỗ trợ Toàn Cụm hoặc Bạn Bè!" })
                return
            end
            self:switchScope(sd.id)
        end)
        self.mScopeTabs[sd.id] = {
            box        = tabBox,
            activeSp   = activeSp,
            inactiveSp = inactiveSp,
            label      = lbl,
        }
    end

    -- Thanh chọn Máy Chủ (mở Dropdown danh sách máy chủ thật, không lặp vòng!)
    local srvW, srvH = 248, 38
    local srvX = panelX + panelW - srvW
    local srvY = panelY + panelH
    self.mServerChipRect = { x = srvX, y = srvY, w = srvW, h = srvH }

    self.mServerChip = ccui.Layout:create()
    self.mServerChip:setContentSize(cc.size(srvW, srvH))
    self.mServerChip:setPosition(cc.p(srvX, srvY))
    self.mNodeRoot:addChild(self.mServerChip, 9)

    local srvBg = createSizedSprite("c_11.png", cc.size(srvW, srvH))
    srvBg:setPosition(cc.p(srvW / 2, srvH / 2))
    self.mServerChip:addChild(srvBg, 1)

    self.mServerChipLab = ui.newLabel({
        text        = self.mServerMeta.ServerName or "S1",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(255, 228, 120),
        needOutLine = true,
    })
    self.mServerChipLab:setPosition(cc.p(srvW / 2 - 8, srvH / 2))
    self.mServerChip:addChild(self.mServerChipLab, 4)

    self.mServerChipArrow = ui.newLabel({
        text        = "v",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(255, 228, 120),
        needOutLine = true,
    })
    self.mServerChipArrow:setPosition(cc.p(srvW - 22, srvH / 2))
    self.mServerChip:addChild(self.mServerChipArrow, 4)

    bindTapLayout(self.mServerChip, function()
        if self.mScope == ScopeType.eFriends then return end
        self:toggleServerDropdown()
    end, true)

    -- Khung bảng chính
    self.mCenterPanel = ccui.Layout:create()
    self.mCenterPanel:setContentSize(cc.size(panelW, panelH))
    self.mCenterPanel:setPosition(cc.p(panelX, panelY))
    self.mNodeRoot:addChild(self.mCenterPanel, 6)

    local panelBg = createSizedSprite("c_42.png", cc.size(panelW, panelH))
    panelBg:setPosition(cc.p(panelW / 2, panelH / 2))
    self.mCenterPanel:addChild(panelBg, 1)

    -- Thanh tiêu đề cột
    local colHdrBg = createSizedSprite("c_63.png", cc.size(panelW - 18, 28))
    colHdrBg:setPosition(cc.p(panelW / 2, panelH - 22))
    self.mCenterPanel:addChild(colHdrBg, 4)

    local hRank = ui.newLabel({
        text        = "HẠNG",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(255, 228, 128),
        needOutLine = true,
    })
    hRank:setPosition(cc.p(48, panelH - 22))
    self.mCenterPanel:addChild(hRank, 5)

    self.mColNameLab = ui.newLabel({
        text        = "NGƯỜI CHƠI",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(255, 228, 128),
        needOutLine = true,
    })
    self.mColNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mColNameLab:setPosition(cc.p(156, panelH - 22))
    self.mCenterPanel:addChild(self.mColNameLab, 5)

    self.mColMetricLab = ui.newLabel({
        text        = "CHIẾN LỰC",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(255, 228, 128),
        needOutLine = true,
    })
    self.mColMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mColMetricLab:setPosition(cc.p(panelW - 26, panelH - 22))
    self.mCenterPanel:addChild(self.mColMetricLab, 5)

    -- Danh sách cuộn: vừa khít đúng 5 dòng trọn vẹn (5*74 + 4*6 = 394px), không bị cắt lửng dòng thứ 6
    self.mTableListView = ccui.ListView:create()
    self.mTableListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mTableListView:setBounceEnabled(true)
    if self.mTableListView.setScrollBarEnabled then self.mTableListView:setScrollBarEnabled(false) end
    self.mTableListView:setItemsMargin(6)
    self.mTableListView:setContentSize(cc.size(panelW - 18, 396))
    self.mTableListView:setPosition(cc.p(9, 78))
    self.mCenterPanel:addChild(self.mTableListView, 4)

    self.mEmptyListLab = ui.newLabel({
        text        = "Chưa có dữ liệu xếp hạng",
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(96, 62, 30),
        needOutLine = false,
    })
    self.mEmptyListLab:setPosition(cc.p(panelW / 2, 275))
    self.mEmptyListLab:setVisible(false)
    self.mCenterPanel:addChild(self.mEmptyListLab, 6)

    -- Thanh ghim "HẠNG CỦA BẠN"
    local myBarW, myBarH = panelW - 12, 64
    self.mMyRankBar = ccui.Layout:create()
    self.mMyRankBar:setContentSize(cc.size(myBarW, myBarH))
    self.mMyRankBar:setPosition(cc.p(6, 7))
    self.mCenterPanel:addChild(self.mMyRankBar, 8)

    local myBarBg = createSizedSprite("c_11.png", cc.size(myBarW, myBarH))
    myBarBg:setPosition(cc.p(myBarW / 2, myBarH / 2))
    self.mMyRankBar:addChild(myBarBg, 1)

    self.mMyRankNumLab = ui.newLabel({
        text        = "--",
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(255, 228, 98),
        needOutLine = true,
    })
    self.mMyRankNumLab:setPosition(cc.p(72, myBarH / 2))
    self.mMyRankBar:addChild(self.mMyRankNumLab, 4)

    self.mMyRankAvatarHolder = cc.Node:create()
    self.mMyRankAvatarHolder:setPosition(cc.p(130, myBarH / 2))
    self.mMyRankBar:addChild(self.mMyRankAvatarHolder, 4)

    self.mMyRankNameLab = ui.newLabel({
        text        = "Đang tải hạng của bạn...",
        font        = _FONT_PANGWA,
        size        = 16,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mMyRankNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankNameLab:setPosition(cc.p(168, 42))
    self.mMyRankBar:addChild(self.mMyRankNameLab, 4)

    self.mMyRankSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 13,
        color       = cc.c3b(214, 228, 248),
        needOutLine = true,
    })
    self.mMyRankSubLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankSubLab:setPosition(cc.p(168, 20))
    self.mMyRankBar:addChild(self.mMyRankSubLab, 4)

    self.mMyRankMetricLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(132, 255, 165),
        needOutLine = true,
    })
    self.mMyRankMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankMetricLab:setPosition(cc.p(myBarW - 44, 41))
    self.mMyRankBar:addChild(self.mMyRankMetricLab, 4)

    self.mMyRankTagLab = ui.newLabel({
        text        = "HẠNG CỦA BẠN",
        font        = _FONT_PANGWA,
        size        = 12,
        color       = cc.c3b(255, 214, 88),
        needOutLine = true,
    })
    self.mMyRankTagLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankTagLab:setPosition(cc.p(myBarW - 44, 18))
    self.mMyRankBar:addChild(self.mMyRankTagLab, 4)
end

-- =========================================================================
-- DROPDOWN CHỌN MÁY CHỦ THẬT (CHỌN TRỰC TIẾP TOÀN CỤM / S1 / S2 / S3...)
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
    local padY = 10
    local maxVisible = math.min(7, #entries)
    local dropW = 264
    local dropH = maxVisible * itemH + padY * 2
    local chip = self.mServerChipRect or { x = 570, y = 532, w = 248, h = 38 }
    local dropX = math.min(1136 - dropW - 10, math.max(10, chip.x + chip.w - dropW))
    local dropY = math.max(20, chip.y - dropH - 2)

    local menuBox = ccui.Layout:create()
    menuBox:setContentSize(cc.size(dropW, dropH))
    menuBox:setPosition(cc.p(dropX, dropY))
    menuBox:setTouchEnabled(true)
    menuBox:setSwallowTouches(true)
    overlay:addChild(menuBox, 2)

    local menuShadow = cc.LayerColor:create(cc.c4b(8, 10, 18, 232), dropW, dropH)
    menuShadow:setPosition(cc.p(0, 0))
    menuBox:addChild(menuShadow, 1)

    local borderFrame = createSizedSprite("c_42.png", cc.size(dropW, dropH))
    borderFrame:setPosition(cc.p(dropW / 2, dropH / 2))
    borderFrame:setColor(cc.c3b(58, 52, 68))
    menuBox:addChild(borderFrame, 2)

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
        local row = ccui.Layout:create()
        row:setContentSize(cc.size(rowW, rowH))

        local rowBg = createSizedSprite(opt.active and "dwdh_14.png" or "c_63.png", cc.size(rowW, rowH))
        rowBg:setPosition(cc.p(rowW / 2, rowH / 2))
        if not opt.active then rowBg:setOpacity(220) end
        row:addChild(rowBg, 1)

        local prefix = opt.active and "> " or "   "
        local rowLab = ui.newLabel({
            text        = truncateText(prefix .. opt.label, 34),
            font        = _FONT_PANGWA,
            size        = 14,
            color       = opt.active and cc.c3b(255, 240, 140)
                or (opt.isCross and cc.c3b(132, 232, 255) or ColorList.ccWhite),
            needOutLine = true,
        })
        rowLab:setAnchorPoint(cc.p(0, 0.5))
        rowLab:setPosition(cc.p(12, rowH / 2))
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
-- DÒNG BẢNG XẾP HẠNG THANH LỊCH (KHÔNG CÒN VIỀN ĐEN THÔ & MÀU HỒNG CHÓI)
-- =========================================================================
function RankScene:createRankingRow(row, idx)
    local rowW, rowH = 584, 74
    local rankNum = tonumber(row.Rank) or idx

    local cell = ccui.Layout:create()
    cell:setContentSize(cc.size(rowW, rowH))

    -- Dùng nền giấy cuộn đồng bộ c_80.png, phân sắc nhẹ sang trọng cho Top 1/2/3
    local rowBg = createSizedSprite("c_80.png", cc.size(rowW - 2, rowH - 2))
    rowBg:setPosition(cc.p(rowW / 2, rowH / 2))
    rowBg:setColor(ROW_TINT_COLORS[rankNum] or cc.c3b(255, 251, 242))
    cell:addChild(rowBg, 1)
    cell._rowBg = rowBg
    cell._baseTint = ROW_TINT_COLORS[rankNum] or cc.c3b(255, 251, 242)

    -- Thanh nhấn tinh tế khi dòng đang được chọn (viền vàng mảnh trên/dưới)
    local selWrap = cc.Node:create()
    selWrap:setVisible(idx == self.mSelectIndex)
    cell:addChild(selWrap, 8)
    cell._selMark = selWrap

    local topGlow = createSizedSprite("c_19.png", cc.size(rowW - 14, 3))
    topGlow:setPosition(cc.p(rowW / 2, rowH - 3))
    selWrap:addChild(topGlow, 1)

    local botGlow = createSizedSprite("c_19.png", cc.size(rowW - 14, 3))
    botGlow:setPosition(cc.p(rowW / 2, 3))
    selWrap:addChild(botGlow, 1)

    local leftAccent = cc.LayerColor:create(cc.c4b(245, 194, 66, 230), 5, rowH - 12)
    leftAccent:setPosition(cc.p(4, 6))
    selWrap:addChild(leftAccent, 2)

    -- Cột 1: Huy chương Top 1/2/3 hoặc vòng hoa anh đào
    if rankNum == 1 then
        local cup = ui.newSprite("syzb_18.png")
        cup:setScale(0.54)
        cup:setPosition(cc.p(42, rowH / 2))
        cell:addChild(cup, 4)
    elseif rankNum == 2 then
        local cup = ui.newSprite("syzb_19.png")
        cup:setScale(0.54)
        cup:setPosition(cc.p(42, rowH / 2))
        cell:addChild(cup, 4)
    else
        local ring = ui.newSprite("c_60.png")
        ring:setScale(0.37)
        ring:setPosition(cc.p(42, rowH / 2))
        cell:addChild(ring, 3)

        local rLab = ui.newLabel({
            text        = tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = rankNum == 3 and 24 or 21,
            color       = rankNum == 3 and cc.c3b(255, 198, 128) or ColorList.ccGold,
            needOutLine = true,
        })
        rLab:setPosition(cc.p(42, rowH / 2))
        cell:addChild(rLab, 4)
    end

    -- Cột 2: CardNode tướng gốc
    local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(row.TopHeroModelId))
        or tonumber(row.HeadImageId)
        or 12010001
    local card = createNativeHeroCard(headId, row.FashionModelId, 0.54)
    card:setPosition(cc.p(108, rowH / 2))
    cell:addChild(card, 4)

    -- Nhãn Server [S1]/[S2]/[S3] có màu riêng khi ở tab Liên Server / Bạn Bè
    local nameStartX = 148
    if self.mScope == ScopeType.eCross or self.mScope == ScopeType.eFriends then
        local sSid = self:getServerIdOfRow(row)
        local sTag = self:getShortServerTag(row)
        local tagBg = createSizedSprite("c_63.png", cc.size(44, 22))
        tagBg:setPosition(cc.p(nameStartX + 22, 49))
        cell:addChild(tagBg, 4)

        local tagLab = ui.newLabel({
            text        = sTag,
            font        = _FONT_PANGWA,
            size        = 13,
            color       = SERVER_BADGE_COLORS[sSid] or cc.c3b(255, 224, 120),
            needOutLine = true,
        })
        tagLab:setPosition(cc.p(nameStartX + 22, 49))
        cell:addChild(tagLab, 5)
        nameStartX = nameStartX + 50
    end

    -- Tên nhân vật / Công hội (độ tương phản dịu, dễ đọc trên giấy cuộn)
    local rawTitle = truncateText(tostring(row.Name or row.PlayerName or ""), 20)
    local nameLab = ui.newLabel({
        text        = rawTitle,
        font        = _FONT_PANGWA,
        size        = 19,
        color       = rankNum == 1 and cc.c3b(176, 92, 12) or cc.c3b(54, 28, 12),
        needOutLine = false,
    })
    nameLab:setAnchorPoint(cc.p(0, 0.5))
    nameLab:setPosition(cc.p(nameStartX, 49))
    cell:addChild(nameLab, 5)

    local subLab = ui.newLabel({
        text        = self:formatRowSubtitle(row),
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(104, 68, 38),
        needOutLine = false,
    })
    subLab:setAnchorPoint(cc.p(0, 0.5))
    subLab:setPosition(cc.p(148, 22))
    cell:addChild(subLab, 5)

    -- Cột 3: Pill chỉ số nổi bật
    local pillW, pillH = 144, 34
    local metricBg = createSizedSprite("c_63.png", cc.size(pillW, pillH))
    metricBg:setPosition(cc.p(rowW - pillW / 2 - 14, rowH / 2))
    cell:addChild(metricBg, 4)

    local metricLab = ui.newLabel({
        text        = self:formatMetricShort(row),
        font        = _FONT_PANGWA,
        size        = 18,
        color       = rankNum == 1 and cc.c3b(255, 232, 110) or cc.c3b(136, 255, 170),
        needOutLine = true,
    })
    metricLab:setPosition(cc.p(rowW - pillW / 2 - 14, rowH / 2))
    cell:addChild(metricLab, 5)

    bindTapLayout(cell, function()
        self:closeServerDropdown()
        self:selectRowIndex(idx)
    end)

    return cell
end

-- =========================================================================
-- CỘT 3: SÂN KHẤU VINH DANH CÓ KHUNG NỀN CÂN ĐỐI & NÚT HÀNH ĐỘNG ĐỐI XỨNG
-- =========================================================================
function RankScene:createRightShowcase()
    local panelW, panelH = 296, 558
    self.mRightPanel = ccui.Layout:create()
    self.mRightPanel:setContentSize(cc.size(panelW, panelH))
    self.mRightPanel:setPosition(cc.p(828, 14))
    self.mNodeRoot:addChild(self.mRightPanel, 6)

    -- Khung sân khấu tối trong suốt tạo độ sâu & neo nhân vật gọn gàng
    local stageGlass = cc.LayerColor:create(cc.c4b(10, 14, 24, 128), panelW - 8, panelH - 8)
    stageGlass:setPosition(cc.p(4, 4))
    self.mRightPanel:addChild(stageGlass, 0)

    local topBorder = createSizedSprite("c_19.png", cc.size(panelW - 12, 3))
    topBorder:setPosition(cc.p(panelW / 2, panelH - 4))
    self.mRightPanel:addChild(topBorder, 7)

    local botBorder = createSizedSprite("c_19.png", cc.size(panelW - 12, 3))
    botBorder:setPosition(cc.p(panelW / 2, 4))
    self.mRightPanel:addChild(botBorder, 7)

    -- Dải mực gốc phía sau tên nhân vật
    local nameStrip = ui.newSprite("phb_6.png")
    local nsSize = nameStrip:getContentSize()
    if nsSize and nsSize.width > 0 and nsSize.height > 0 then
        nameStrip:setScaleX((panelW - 8) / nsSize.width)
        nameStrip:setScaleY(62 / nsSize.height)
    end
    nameStrip:setPosition(cc.p(panelW / 2, 466))
    self.mRightPanel:addChild(nameStrip, 2)

    -- Huy hiệu TOP 1/2/3 gốc hoặc HẠNG #N
    self.mCrestHolder = cc.Node:create()
    self.mCrestHolder:setPosition(cc.p(panelW / 2, 524))
    self.mRightPanel:addChild(self.mCrestHolder, 6)

    self.mShowNameLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(255, 232, 115),
        needOutLine = true,
    })
    self.mShowNameLab:setPosition(cc.p(panelW / 2, 478))
    self.mRightPanel:addChild(self.mShowNameLab, 6)

    self.mShowSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(215, 232, 255),
        needOutLine = true,
    })
    self.mShowSubLab:setPosition(cc.p(panelW / 2, 453))
    self.mRightPanel:addChild(self.mShowSubLab, 6)

    -- Hào quang Spine phía sau nhân vật
    self.mAuraHolder = cc.Node:create()
    self.mAuraHolder:setPosition(cc.p(panelW / 2, 300))
    self.mRightPanel:addChild(self.mAuraHolder, 1)

    -- Bục đứng sáng gốc
    self.mStageRing = ui.newSprite("phb_5.png")
    self.mStageRing:setPosition(cc.p(panelW / 2, 224))
    self.mStageRing:setScale(0.64)
    self.mRightPanel:addChild(self.mStageRing, 2)

    -- Khung chứa nhân vật Spine sống động
    self.mFigureHolder = cc.Node:create()
    self.mFigureHolder:setPosition(cc.p(panelW / 2, 228))
    self.mRightPanel:addChild(self.mFigureHolder, 5)

    -- Thẻ chỉ số nhân vật
    local cardW, cardH = 276, 66
    self.mShowStatCard = ccui.Layout:create()
    self.mShowStatCard:setContentSize(cc.size(cardW, cardH))
    self.mShowStatCard:setPosition(cc.p((panelW - cardW) / 2, 102))
    self.mRightPanel:addChild(self.mShowStatCard, 6)

    local statBg = createSizedSprite("c_11.png", cc.size(cardW, cardH))
    statBg:setPosition(cc.p(cardW / 2, cardH / 2))
    self.mShowStatCard:addChild(statBg, 1)

    self.mShowStat1Lab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 17,
        color       = cc.c3b(132, 255, 168),
        needOutLine = true,
    })
    self.mShowStat1Lab:setPosition(cc.p(cardW / 2, 45))
    self.mShowStatCard:addChild(self.mShowStat1Lab, 4)

    self.mShowStat2Lab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(228, 236, 248),
        needOutLine = true,
    })
    self.mShowStat2Lab:setPosition(cc.p(cardW / 2, 20))
    self.mShowStatCard:addChild(self.mShowStat2Lab, 4)

    -- Hàng nút hành động cân xứng: ĐỘI HÌNH bên trái, THÍCH + số lượt thích bên phải
    self.mFormationBtn = ui.newButton({
        normalImage = "phb_4.png",
        position    = cc.p(76, 52),
        clickAction = function()
            local list = self:getCurrentList()
            local row = list[self.mSelectIndex]
            if not row then return end
            self:requestFormationByRow(row, tonumber(row.Rank) or self.mSelectIndex)
        end,
    })
    self.mFormationBtn:setScale(0.84)
    self.mRightPanel:addChild(self.mFormationBtn, 8)

    self.mPraiseBtn = ui.newButton({
        normalImage = "phb_8.png",
        position    = cc.p(174, 52),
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

    self.mPraiseSparkHolder = cc.Node:create()
    self.mPraiseSparkHolder:setPosition(cc.p(174, 52))
    self.mRightPanel:addChild(self.mPraiseSparkHolder, 9)

    local pCountBg = createSizedSprite("c_63.png", cc.size(76, 34))
    pCountBg:setPosition(cc.p(248, 52))
    self.mRightPanel:addChild(pCountBg, 7)
    self.mPraiseCountBg = pCountBg

    local pIcon = ui.newSprite("phb_9.png")
    pIcon:setScale(0.72)
    pIcon:setPosition(cc.p(226, 52))
    self.mRightPanel:addChild(pIcon, 8)
    self.mPraiseCountIcon = pIcon

    self.mPraiseLab = ui.newLabel({
        text        = ": 0",
        font        = _FONT_PANGWA,
        size        = 16,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mPraiseLab:setAnchorPoint(cc.p(0, 0.5))
    self.mPraiseLab:setPosition(cc.p(240, 52))
    self.mRightPanel:addChild(self.mPraiseLab, 8)

    self.mEmptyShowcaseLab = ui.newLabel({
        text        = "Chọn người chơi\nđể xem chi tiết",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(215, 224, 240),
        needOutLine = true,
        align       = cc.TEXT_ALIGNMENT_CENTER,
    })
    self.mEmptyShowcaseLab:setPosition(cc.p(panelW / 2, 310))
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
            info.label:setColor(isSel and cc.c3b(255, 246, 175) or cc.c3b(226, 220, 205))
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
            self.mServerChipLab:setColor(cc.c3b(132, 232, 255))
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
            self.mMyRankSubLab:setString("Mở menu máy chủ phía trên để chọn lại")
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
    local card = createNativeHeroCard(headId, myRow.FashionModelId, 0.50)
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
    self.mPraiseCountIcon:setVisible(hasRow)
    self.mPraiseLab:setVisible(hasRow)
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
        crest:setScale(0.82)
        self.mCrestHolder:addChild(crest)
    else
        local pill = createSizedSprite("c_11.png", cc.size(140, 36))
        self.mCrestHolder:addChild(pill, 1)
        local rLbl = ui.newLabel({
            text        = "HẠNG #" .. tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = 17,
            color       = cc.c3b(255, 228, 110),
            needOutLine = true,
        })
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

    -- Hiệu ứng hào quang Spine phía sau nhân vật cho Top 1-3
    if rankNum <= 3 then
        safeNewEffect({
            parent     = self.mAuraHolder,
            effectName = "effect_ui_renwutupo_beijingguang",
            animation  = "guang",
            loop       = true,
            scale      = rankNum == 1 and 0.74 or 0.60,
            position   = cc.p(0, 0),
        })
    end

    -- Nhân vật Spine sống động (to và cân đối hơn trên bục)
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
            scale      = 0.44,
            position   = cc.p(0, 0),
        })
    end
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
    self:closeServerDropdown()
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
