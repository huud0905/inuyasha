--[[
    文件名: RankScene.lua
    描述：Bảng Xếp Hạng đa chuyên mục (Bố cục 3 cột gọn gàng, sử dụng 100% tài nguyên & hiệu ứng Spine có sẵn của game)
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
    [1] = cc.c3b(255, 226, 92),  -- Vàng Top 1
    [2] = cc.c3b(245, 168, 255), -- Tím Top 2
    [3] = cc.c3b(122, 224, 255), -- Lam Top 3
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
    card:setScale(scaleVal or 0.56)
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
    return truncateText(prefix .. rawName, 24)
end

function RankScene:formatRowSubtitle(row)
    if not row then return "" end
    if row.IsGuildRow == 1 or self.mRankType == RankType.eGuildRank then
        local leader = tostring(row.LeaderName or "Hội Trưởng")
        local gLv = tonumber(row.GuildLv or row.Lv) or 1
        local mem = tonumber(row.MemberCount) or 1
        return truncateText(string.format("Cấp %d • %d TV • HT: %s", gLv, mem, leader), 36)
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
    return truncateText(table.concat(parts, " • "), 46)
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
        local line2 = string.format("Cấp %d • %d TV • HT: %s",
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
        local line2 = string.format("Lv.%s • Chiến Lực: %s", fmtNum(row.Lv or 1), fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.eCrossServerRank then
        local line1 = string.format("Điểm PvP LSV: %s", fmtNum(row.Rate or row.Score or 0))
        local line2 = string.format("Tỉ lệ thắng: %d%% • Lực: %s", tonumber(row.WinRate) or 50, fmtBig(row.FAP or 0))
        return line1, line2
    elseif rType == RankType.ePraiseRank then
        local line1 = string.format("Nhân Khí: %s lượt thích", fmtNum(row.PraiseNum or 0))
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

-- =========================================================================
-- NỀN PHB GỐC & THANH HEADER DÙNG SPRITE GỐC (phb_7, phb_6, c_15, syzb_18)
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

    local topDiv = createSizedSprite("c_19.png", cc.size(1120, 4))
    topDiv:setPosition(cc.p(568, 582))
    self.mNodeRoot:addChild(topDiv, 7)

    -- Avatar CardNode gốc + thông tin nhanh góc trên trái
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
        text        = string.format("%s  •  Lv.%s", truncateText(myName, 20), fmtNum(myLv)),
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(255, 236, 158),
        needOutLine = true,
    })
    self.mHeaderNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderNameLab:setPosition(cc.p(72, 622))
    self.mNodeRoot:addChild(self.mHeaderNameLab, 8)

    self.mHeaderFapLab = ui.newLabel({
        text        = string.format("Chiến Lực: %s  •  %s", fmtBig(myFap), self.mServerMeta.ServerName or "S1"),
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(215, 232, 252),
        needOutLine = true,
    })
    self.mHeaderFapLab:setAnchorPoint(cc.p(0, 0.5))
    self.mHeaderFapLab:setPosition(cc.p(72, 599))
    self.mNodeRoot:addChild(self.mHeaderFapLab, 8)

    -- Cúp vàng gốc (syzb_18.png) + chữ BẢNG XẾP HẠNG + nút đóng mực đỏ gốc (c_15.png) (chừa lề phải cho màn 16:10 / PC)
    local trophySp = ui.newSprite("syzb_18.png")
    trophySp:setScale(0.46)
    trophySp:setPosition(cc.p(846, 611))
    self.mNodeRoot:addChild(trophySp, 8)

    local titleLab = ui.newLabel({
        text        = "BẢNG XẾP HẠNG",
        font        = _FONT_PANGWA,
        size        = 24,
        color       = cc.c3b(255, 232, 128),
        needOutLine = true,
    })
    titleLab:setAnchorPoint(cc.p(0, 0.5))
    titleLab:setPosition(cc.p(872, 611))
    self.mNodeRoot:addChild(titleLab, 8)

    local closeBtn = ui.newButton({
        normalImage = "c_15.png",
        position    = cc.p(1064, 610),
        clickAction = function()
            game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
        end,
    })
    closeBtn:setScale(0.58)
    self.mNodeRoot:addChild(closeBtn, 20)
end

-- =========================================================================
-- CỘT 1: MENU ACCORDION BẰNG KHUNG GIẤY & NÚT GỐC (c_42, c_7, c_11, dwdh_14, c_84)
-- =========================================================================
function RankScene:createLeftSidebar()
    local sideW, sideH = 202, 560
    local sideBg = createSizedSprite("c_42.png", cc.size(sideW, sideH))
    sideBg:setPosition(cc.p(10 + sideW / 2, 14 + sideH / 2))
    self.mNodeRoot:addChild(sideBg, 5)

    self.mSidebarList = ccui.ListView:create()
    self.mSidebarList:setDirection(ccui.ScrollViewDir.vertical)
    self.mSidebarList:setBounceEnabled(true)
    if self.mSidebarList.setScrollBarEnabled then self.mSidebarList:setScrollBarEnabled(false) end
    self.mSidebarList:setItemsMargin(5)
    self.mSidebarList:setContentSize(cc.size(sideW - 14, sideH - 20))
    self.mSidebarList:setPosition(cc.p(17, 24))
    self.mNodeRoot:addChild(self.mSidebarList, 6)
end

function RankScene:rebuildSidebar()
    if tolua.isnull(self.mSidebarList) then return end
    self.mSidebarList:removeAllItems()

    local activeCatId = (BOARD_META[self.mRankType] and BOARD_META[self.mRankType].catId) or "power"
    local rowW = 188

    for _, cat in ipairs(CATEGORY_DEFS) do
        local isCatActive = (cat.id == activeCatId)
        local isExpanded = self.mExpandedCats[cat.id] == true

        -- Header nhóm: nút xanh bóng gốc (c_7.png) khi đang chọn, nút xám đậm bóng gốc (c_84.png) khi ẩn (không bị chạm hình thoi trên C++)
        local hdrH = 46
        local hdrLayout = ccui.Layout:create()
        hdrLayout:setContentSize(cc.size(rowW, hdrH))

        local hdrBg = createSizedSprite(isCatActive and "c_7.png" or "c_84.png", cc.size(rowW, hdrH))
        hdrBg:setPosition(cc.p(rowW / 2, hdrH / 2))
        hdrLayout:addChild(hdrBg, 1)

        local hdrLab = ui.newLabel({
            text        = cat.title,
            font        = _FONT_PANGWA,
            size        = 18,
            color       = isCatActive and ColorList.ccWhite or cc.c3b(255, 224, 118),
            needOutLine = true,
        })
        hdrLab:setAnchorPoint(cc.p(0, 0.5))
        hdrLab:setPosition(cc.p(18, hdrH / 2))
        hdrLayout:addChild(hdrLab, 4)

        local arrowLab = ui.newLabel({
            text        = isExpanded and "^" or "v",
            font        = _FONT_PANGWA,
            size        = 16,
            color       = isCatActive and ColorList.ccWhite or cc.c3b(255, 224, 118),
            needOutLine = true,
        })
        arrowLab:setAnchorPoint(cc.p(1, 0.5))
        arrowLab:setPosition(cc.p(rowW - 16, hdrH / 2))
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

        if isExpanded then
            for _, item in ipairs(cat.items) do
                local isSel = (item.tag == self.mRankType)
                local subH = 38
                local subLayout = ccui.Layout:create()
                subLayout:setContentSize(cc.size(rowW, subH))

                local subBg = createSizedSprite(isSel and "dwdh_14.png" or "c_84.png", cc.size(rowW - 18, subH - 2))
                subBg:setPosition(cc.p(rowW / 2 + 4, subH / 2))
                if not isSel then subBg:setOpacity(205) end
                subLayout:addChild(subBg, 1)

                if isSel then
                    safeNewEffect({
                        parent     = subLayout,
                        effectName = "effect_ui_baoxiangxingxing",
                        animation  = "zhong",
                        loop       = true,
                        scale      = 0.45,
                        position   = cc.p(rowW / 2, subH / 2),
                    })
                end

                local subLab = ui.newLabel({
                    text        = item.text,
                    font        = _FONT_PANGWA,
                    size        = 17,
                    color       = isSel and cc.c3b(255, 246, 165) or cc.c3b(232, 236, 244),
                    needOutLine = true,
                })
                subLab:setPosition(cc.p(rowW / 2 + 2, subH / 2))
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
-- CỘT 2: BẢNG XẾP HẠNG SAKURA GỐC (c_9/c_10, c_42, jd_9/10/11, c_80, c_11)
-- =========================================================================
function RankScene:createCenterTable()
    local panelX, panelY = 220, 14
    local panelW, panelH = 594, 520

    -- 3 Tab phạm vi gốc (c_9.png xanh lá khi chọn / c_10.png gỗ nâu khi chưa chọn) đặt trên mép bảng
    self.mScopeTabs = {}
    local scopeDefs = {
        { id = ScopeType.eServer,  label = "Bản Server",  x = panelX + 64  },
        { id = ScopeType.eCross,   label = "Liên Server", x = panelX + 180 },
        { id = ScopeType.eFriends, label = "Bạn Bè",      x = panelX + 296 },
    }
    for _, sd in ipairs(scopeDefs) do
        local tabW, tabH = 112, 42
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
            size        = 16,
            color       = ColorList.ccWhite,
            needOutLine = true,
        })
        lbl:setPosition(cc.p(tabW / 2, tabH / 2 + 1))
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
            activeSp   = activeSp,
            inactiveSp = inactiveSp,
            label      = lbl,
        }
    end

    -- Thanh chọn Máy Chủ dùng banner đen viền vàng gốc (c_11.png)
    local srvW, srvH = 236, 38
    self.mServerChip = ccui.Layout:create()
    self.mServerChip:setContentSize(cc.size(srvW, srvH))
    self.mServerChip:setPosition(cc.p(panelX + panelW - srvW, panelY + panelH))
    self.mNodeRoot:addChild(self.mServerChip, 7)

    local srvBg = createSizedSprite("c_11.png", cc.size(srvW, srvH))
    srvBg:setPosition(cc.p(srvW / 2, srvH / 2))
    self.mServerChip:addChild(srvBg, 1)

    self.mServerChipLab = ui.newLabel({
        text        = self.mServerMeta.ServerName or "S1",
        font        = _FONT_PANGWA,
        size        = 15,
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

    -- Khung bảng chính bằng khung giấy Nhật gốc (c_42.png)
    self.mCenterPanel = ccui.Layout:create()
    self.mCenterPanel:setContentSize(cc.size(panelW, panelH))
    self.mCenterPanel:setPosition(cc.p(panelX, panelY))
    self.mNodeRoot:addChild(self.mCenterPanel, 6)

    local panelBg = createSizedSprite("c_42.png", cc.size(panelW, panelH))
    panelBg:setPosition(cc.p(panelW / 2, panelH / 2))
    self.mCenterPanel:addChild(panelBg, 1)

    -- Thanh tiêu đề cột dùng thanh kim loại tối gốc (c_63.png)
    local colHdrBg = createSizedSprite("c_63.png", cc.size(panelW - 18, 28))
    colHdrBg:setPosition(cc.p(panelW / 2, panelH - 22))
    self.mCenterPanel:addChild(colHdrBg, 4)

    local hRank = ui.newLabel({
        text        = "HẠNG",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(255, 228, 128),
        needOutLine = true,
    })
    hRank:setPosition(cc.p(50, panelH - 22))
    self.mCenterPanel:addChild(hRank, 5)

    self.mColNameLab = ui.newLabel({
        text        = "NGƯỜI CHƠI",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(255, 228, 128),
        needOutLine = true,
    })
    self.mColNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mColNameLab:setPosition(cc.p(164, panelH - 22))
    self.mCenterPanel:addChild(self.mColNameLab, 5)

    self.mColMetricLab = ui.newLabel({
        text        = "CHIẾN LỰC",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(255, 228, 128),
        needOutLine = true,
    })
    self.mColMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mColMetricLab:setPosition(cc.p(panelW - 28, panelH - 22))
    self.mCenterPanel:addChild(self.mColMetricLab, 5)

    -- Danh sách cuộn Top 1 - 50
    self.mTableListView = ccui.ListView:create()
    self.mTableListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mTableListView:setBounceEnabled(true)
    if self.mTableListView.setScrollBarEnabled then self.mTableListView:setScrollBarEnabled(false) end
    self.mTableListView:setItemsMargin(3)
    self.mTableListView:setContentSize(cc.size(panelW - 16, 404))
    self.mTableListView:setPosition(cc.p(8, 74))
    self.mCenterPanel:addChild(self.mTableListView, 4)

    self.mEmptyListLab = ui.newLabel({
        text        = "Chưa có dữ liệu xếp hạng",
        font        = _FONT_PANGWA,
        size        = 21,
        color       = cc.c3b(85, 52, 24),
        needOutLine = false,
    })
    self.mEmptyListLab:setPosition(cc.p(panelW / 2, 275))
    self.mEmptyListLab:setVisible(false)
    self.mCenterPanel:addChild(self.mEmptyListLab, 6)

    -- Thanh ghim "HẠNG CỦA BẠN" dùng banner đen viền vàng gốc (c_11.png)
    local myBarW, myBarH = panelW - 10, 64
    self.mMyRankBar = ccui.Layout:create()
    self.mMyRankBar:setContentSize(cc.size(myBarW, myBarH))
    self.mMyRankBar:setPosition(cc.p(5, 6))
    self.mCenterPanel:addChild(self.mMyRankBar, 8)

    local myBarBg = createSizedSprite("c_11.png", cc.size(myBarW, myBarH))
    myBarBg:setPosition(cc.p(myBarW / 2, myBarH / 2))
    self.mMyRankBar:addChild(myBarBg, 1)

    self.mMyRankNumLab = ui.newLabel({
        text        = "--",
        font        = _FONT_PANGWA,
        size        = 23,
        color       = cc.c3b(255, 228, 98),
        needOutLine = true,
    })
    self.mMyRankNumLab:setPosition(cc.p(78, myBarH / 2))
    self.mMyRankBar:addChild(self.mMyRankNumLab, 4)

    self.mMyRankAvatarHolder = cc.Node:create()
    self.mMyRankAvatarHolder:setPosition(cc.p(136, myBarH / 2))
    self.mMyRankBar:addChild(self.mMyRankAvatarHolder, 4)

    self.mMyRankNameLab = ui.newLabel({
        text        = "Đang tải hạng của bạn...",
        font        = _FONT_PANGWA,
        size        = 17,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mMyRankNameLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankNameLab:setPosition(cc.p(174, 42))
    self.mMyRankBar:addChild(self.mMyRankNameLab, 4)

    self.mMyRankSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(214, 228, 248),
        needOutLine = true,
    })
    self.mMyRankSubLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankSubLab:setPosition(cc.p(174, 19))
    self.mMyRankBar:addChild(self.mMyRankSubLab, 4)

    self.mMyRankMetricLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 20,
        color       = cc.c3b(132, 255, 165),
        needOutLine = true,
    })
    self.mMyRankMetricLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankMetricLab:setPosition(cc.p(myBarW - 48, 41))
    self.mMyRankBar:addChild(self.mMyRankMetricLab, 4)

    self.mMyRankTagLab = ui.newLabel({
        text        = "HẠNG CỦA BẠN",
        font        = _FONT_PANGWA,
        size        = 12,
        color       = cc.c3b(255, 214, 88),
        needOutLine = true,
    })
    self.mMyRankTagLab:setAnchorPoint(cc.p(1, 0.5))
    self.mMyRankTagLab:setPosition(cc.p(myBarW - 48, 18))
    self.mMyRankBar:addChild(self.mMyRankTagLab, 4)
end

function RankScene:createRankingRow(row, idx)
    local rowW, rowH = 578, 74
    local rankNum = tonumber(row.Rank) or idx

    local cell = ccui.Layout:create()
    cell:setContentSize(cc.size(rowW, rowH))

    -- Banner hoa anh đào gốc của game: Top 1 vàng (jd_9), Top 2 tím (jd_10), Top 3 lam (jd_11), Top 4+ kem (c_80)
    local bgMap = { [1] = "jd_9.png", [2] = "jd_10.png", [3] = "jd_11.png" }
    local rowBg = createSizedSprite(bgMap[rankNum] or "c_80.png", cc.size(rowW, rowH - 2))
    rowBg:setPosition(cc.p(rowW / 2, rowH / 2))
    cell:addChild(rowBg, 1)

    -- Dấu nhấn dòng đang chọn bằng thanh c_19.png + hiệu ứng lấp lánh gốc
    local selMark = ui.newSprite("c_19.png")
    local smSize = selMark:getContentSize()
    if smSize and smSize.width > 0 then
        selMark:setScaleX((rowW - 14) / smSize.width)
        selMark:setScaleY(1.2)
    end
    selMark:setPosition(cc.p(rowW / 2, 4))
    selMark:setVisible(idx == self.mSelectIndex)
    cell:addChild(selMark, 8)
    cell._selMark = selMark

    local selDot = cc.Node:create()
    selDot:setPosition(cc.p(rowW - 84, rowH / 2))
    selDot:setVisible(idx == self.mSelectIndex)
    cell:addChild(selDot, 9)
    safeNewEffect({
        parent     = selDot,
        effectName = "effect_ui_baoxiangxingxing",
        animation  = "zhong",
        loop       = true,
        scale      = 0.42,
        position   = cc.p(0, 0),
    })
    cell._selDot = selDot

    -- Cột 1: Huy chương gốc (syzb_18 cúp cánh Top 1, syzb_19 cúp Top 2, c_60 vòng hoa anh đào cho Top 3+)
    if rankNum == 1 then
        local cup = ui.newSprite("syzb_18.png")
        cup:setScale(0.56)
        cup:setPosition(cc.p(44, rowH / 2))
        cell:addChild(cup, 4)
    elseif rankNum == 2 then
        local cup = ui.newSprite("syzb_19.png")
        cup:setScale(0.56)
        cup:setPosition(cc.p(44, rowH / 2))
        cell:addChild(cup, 4)
    else
        local ring = ui.newSprite("c_60.png")
        ring:setScale(0.38)
        ring:setPosition(cc.p(44, rowH / 2))
        cell:addChild(ring, 3)

        local rLab = ui.newLabel({
            text        = tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = rankNum == 3 and 26 or 22,
            color       = rankNum == 3 and cc.c3b(122, 232, 255) or ColorList.ccGold,
            needOutLine = true,
        })
        rLab:setPosition(cc.p(44, rowH / 2))
        cell:addChild(rLab, 4)
    end

    -- Cột 2: CardNode tướng gốc có khung phẩm chất tự nhiên
    local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(row.TopHeroModelId))
        or tonumber(row.HeadImageId)
        or 12010001
    local card = createNativeHeroCard(headId, row.FashionModelId, 0.56)
    card:setPosition(cc.p(112, rowH / 2))
    cell:addChild(card, 4)

    -- Tên & thông tin phụ (tương phản rõ trên nền sakura sáng)
    local nameLab = ui.newLabel({
        text        = self:formatRowTitle(row),
        font        = _FONT_PANGWA,
        size        = 19,
        color       = rankNum == 1 and cc.c3b(255, 245, 165) or ColorList.ccWhite,
        needOutLine = true,
    })
    nameLab:setAnchorPoint(cc.p(0, 0.5))
    nameLab:setPosition(cc.p(154, 48))
    cell:addChild(nameLab, 5)

    local subLab = ui.newLabel({
        text        = self:formatRowSubtitle(row),
        font        = _FONT_PANGWA,
        size        = 14,
        color       = cc.c3b(58, 30, 14),
        needOutLine = false,
    })
    subLab:setAnchorPoint(cc.p(0, 0.5))
    subLab:setPosition(cc.p(154, 22))
    cell:addChild(subLab, 5)

    -- Cột 3: Ô chỉ số dùng pill gốc c_63.png (giống CrossServerRankLayer gốc)
    local pillW, pillH = 142, 32
    local metricBg = createSizedSprite("c_63.png", cc.size(pillW, pillH))
    metricBg:setPosition(cc.p(rowW - pillW / 2 - 14, rowH / 2))
    cell:addChild(metricBg, 4)

    local metricLab = ui.newLabel({
        text        = self:formatMetricShort(row),
        font        = _FONT_PANGWA,
        size        = 18,
        color       = rankNum == 1 and cc.c3b(255, 232, 110) or cc.c3b(132, 255, 165),
        needOutLine = true,
    })
    metricLab:setPosition(cc.p(rowW - pillW / 2 - 14, rowH / 2))
    cell:addChild(metricLab, 5)

    bindTapLayout(cell, function()
        self:selectRowIndex(idx)
    end)

    return cell
end

-- =========================================================================
-- CỘT 3: SÂN KHẤU NHÂN VẬT SPINE + HIỆU ỨNG CÓ SẴN & NÚT GỐC (phb_1..9, effect_ui_*)
-- =========================================================================
function RankScene:createRightShowcase()
    local panelW, panelH = 286, 560
    self.mRightPanel = ccui.Layout:create()
    self.mRightPanel:setContentSize(cc.size(panelW, panelH))
    self.mRightPanel:setPosition(cc.p(820, 14))
    self.mNodeRoot:addChild(self.mRightPanel, 6)

    -- Dải mực gốc phía sau tên nhân vật (phb_6.png)
    local nameStrip = ui.newSprite("phb_6.png")
    local nsSize = nameStrip:getContentSize()
    if nsSize and nsSize.width > 0 and nsSize.height > 0 then
        nameStrip:setScaleX(panelW / nsSize.width)
        nameStrip:setScaleY(64 / nsSize.height)
    end
    nameStrip:setPosition(cc.p(panelW / 2, 468))
    self.mRightPanel:addChild(nameStrip, 2)

    -- Huy hiệu TOP 1/2/3 gốc (phb_1/2/3.png) hoặc banner đen vàng (c_11.png) cho hạng 4+
    self.mCrestHolder = cc.Node:create()
    self.mCrestHolder:setPosition(cc.p(panelW / 2, 526))
    self.mRightPanel:addChild(self.mCrestHolder, 6)

    self.mShowNameLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 21,
        color       = cc.c3b(255, 232, 115),
        needOutLine = true,
    })
    self.mShowNameLab:setPosition(cc.p(panelW / 2, 480))
    self.mRightPanel:addChild(self.mShowNameLab, 6)

    self.mShowSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 15,
        color       = cc.c3b(220, 235, 255),
        needOutLine = true,
    })
    self.mShowSubLab:setPosition(cc.p(panelW / 2, 455))
    self.mRightPanel:addChild(self.mShowSubLab, 6)

    -- Hiệu ứng hào quang Spine có sẵn phía sau nhân vật (effect_ui_renwutupo_beijingguang)
    self.mAuraHolder = cc.Node:create()
    self.mAuraHolder:setPosition(cc.p(panelW / 2, 295))
    self.mRightPanel:addChild(self.mAuraHolder, 1)

    -- Vòng sáng bục đứng gốc của BXH (phb_5.png)
    self.mStageRing = ui.newSprite("phb_5.png")
    self.mStageRing:setPosition(cc.p(panelW / 2, 224))
    self.mStageRing:setScale(0.58)
    self.mRightPanel:addChild(self.mStageRing, 2)

    -- Khung chứa nhân vật Spine sống động
    self.mFigureHolder = cc.Node:create()
    self.mFigureHolder:setPosition(cc.p(panelW / 2, 228))
    self.mRightPanel:addChild(self.mFigureHolder, 5)

    -- Banner chỉ số dùng banner đen viền vàng gốc (c_11.png)
    local cardW, cardH = 274, 68
    self.mShowStatCard = ccui.Layout:create()
    self.mShowStatCard:setContentSize(cc.size(cardW, cardH))
    self.mShowStatCard:setPosition(cc.p((panelW - cardW) / 2, 100))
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
    self.mShowStat1Lab:setPosition(cc.p(cardW / 2, 46))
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

    -- Nút ĐỘI HÌNH gốc của BXH (phb_4.png)
    self.mFormationBtn = ui.newButton({
        normalImage = "phb_4.png",
        position    = cc.p(68, 48),
        clickAction = function()
            local list = self:getCurrentList()
            local row = list[self.mSelectIndex]
            if not row then return end
            self:requestFormationByRow(row, tonumber(row.Rank) or self.mSelectIndex)
        end,
    })
    self.mFormationBtn:setScale(0.84)
    self.mRightPanel:addChild(self.mFormationBtn, 8)

    -- Nút THÍCH gốc của BXH (phb_8.png) + đếm lượt thích bằng pill c_63.png & icon phb_9.png
    self.mPraiseBtn = ui.newButton({
        normalImage = "phb_8.png",
        position    = cc.p(162, 48),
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
    self.mPraiseSparkHolder:setPosition(cc.p(162, 48))
    self.mRightPanel:addChild(self.mPraiseSparkHolder, 9)

    local pCountBg = createSizedSprite("c_63.png", cc.size(78, 34))
    pCountBg:setPosition(cc.p(240, 48))
    self.mRightPanel:addChild(pCountBg, 7)
    self.mPraiseCountBg = pCountBg

    local pIcon = ui.newSprite("phb_9.png")
    pIcon:setScale(0.74)
    pIcon:setPosition(cc.p(218, 48))
    self.mRightPanel:addChild(pIcon, 8)
    self.mPraiseCountIcon = pIcon

    self.mPraiseLab = ui.newLabel({
        text        = ": 0",
        font        = _FONT_PANGWA,
        size        = 17,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mPraiseLab:setAnchorPoint(cc.p(0, 0.5))
    self.mPraiseLab:setPosition(cc.p(232, 48))
    self.mRightPanel:addChild(self.mPraiseLab, 8)

    self.mEmptyShowcaseLab = ui.newLabel({
        text        = "Chọn người chơi\nđể xem chi tiết",
        font        = _FONT_PANGWA,
        size        = 20,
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
            self.mMyRankSubLab:setString("Nhấn vào tên máy chủ phía trên để quay lại")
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
            if node._selDot and not tolua.isnull(node._selDot) then
                node._selDot:setVisible(isSel)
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
        crest:setScale(0.80)
        self.mCrestHolder:addChild(crest)
    else
        local pill = createSizedSprite("c_11.png", cc.size(136, 36))
        self.mCrestHolder:addChild(pill, 1)
        local rLbl = ui.newLabel({
            text        = "HẠNG #" .. tostring(rankNum),
            font        = _FONT_PANGWA,
            size        = 18,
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

    -- Hiệu ứng hào quang Spine có sẵn phía sau nhân vật (rực rỡ nhất cho Top 1-3)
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
    self.mPraiseLab:setString(": " .. fmtNum(pNum))
    self.mPraiseBtn:setOpacity(praised and 145 or 255)

    -- Hiệu ứng lấp lánh gốc trên nút Thích nếu hôm nay chưa thích
    if not praised then
        safeNewEffect({
            parent     = self.mPraiseSparkHolder,
            effectName = "effect_ui_baoxiangxingxing",
            animation  = "zhong",
            loop       = true,
            scale      = 0.45,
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
