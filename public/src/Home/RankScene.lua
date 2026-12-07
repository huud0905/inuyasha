--[[
    文件名: RankScene.lua
    描述：排行榜页面 (Hỗ trợ đa bảng xếp hạng + chế độ Bản Server / Liên Server)
    创建人：yuechunlin
-- ]]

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
    eServer = "server",
    eCross  = "cross",
}

local TAB_DEFS = {
    { tag = RankType.eFAPRank,         text = "Chiến Lực",  shortLabel = "Chiến lực" },
    { tag = RankType.eLvRank,          text = "Cấp Độ",     shortLabel = "Cấp độ" },
    { tag = RankType.eGeneralsRank,    text = "Tướng",      shortLabel = "Tướng" },
    { tag = RankType.eCultivateRank,   text = "Bồi Dưỡng",  shortLabel = "Bồi dưỡng" },
    { tag = RankType.eTowerRank,       text = "Leo Tháp",   shortLabel = "Leo tháp" },
    { tag = RankType.eStarRank,        text = "Sao Ải",     shortLabel = "Sao ải" },
    { tag = RankType.eGuildRank,       text = "Công Hội",   shortLabel = "Công hội" },
    { tag = RankType.ePraiseRank,      text = "Nhân Khí",   shortLabel = "Nhân khí" },
    { tag = RankType.eCrossServerRank, text = "PvP LSV",    shortLabel = "PvP Liên SV", forceCross = true },
    { tag = RankType.eRedBag,          text = "Lì Xì",      shortLabel = "Lì xì" },
}

local RANK_TOP_COLORS = {
    [1] = cc.c3b(255, 224, 92),  -- Vàng Top 1
    [2] = cc.c3b(244, 152, 255), -- Tím Hồng Top 2
    [3] = cc.c3b(115, 228, 255), -- Xanh Lam Top 3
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

local function getHeroDisplayName(modelId)
    local mid = tonumber(modelId) or 0
    if mid > 0 and HeroModel and HeroModel.items and HeroModel.items[mid] then
        return tostring(HeroModel.items[mid].name or "")
    end
    return ""
end

local function makeDarkPanel(size, opacity)
    local panel = ccui.Layout:create()
    panel:setContentSize(size)
    panel:setTouchEnabled(false)
    if cc.LayerColor and cc.LayerColor.create then
        local bg = cc.LayerColor:create(cc.c4b(10, 15, 28, opacity or 185), size.width, size.height)
        if bg then
            bg:setContentSize(size)
            bg:setPosition(cc.p(0, 0))
            panel:addChild(bg, -1)
        end
    end
    return panel
end

local RankScene = class("RankScene", function(params)
    return ui.newScene("RankScene")
end)

function RankScene:ctor(params)
    self.mRankType = RankType.eFAPRank
    self.mScope = ScopeType.eServer
    self.mSelectIndex = 1
    self.mCache = {}
    self.mTabBtns = {}
    self.mServerMeta = {
        ServerName = (NetworkResData and NetworkResData:getServerInfo() and NetworkResData:getServerInfo().ServerName) or "S1",
        ServerShort = "S1",
    }

    self:createBg()
    self:createHeaderAndScopeControls()
    self:createMyRankBar()
    self:createRankListView()
    self:createStageArea()

    self:switchTab(RankType.eFAPRank)
end

function RankScene:cacheKey(rankType, scope)
    local sc = (rankType == RankType.eCrossServerRank) and ScopeType.eCross or (scope or self.mScope)
    return tostring(rankType) .. ":" .. tostring(sc)
end

function RankScene:getCurrentPayload()
    return self.mCache[self:cacheKey(self.mRankType, self.mScope)]
end

function RankScene:getCurrentList()
    local payload = self:getCurrentPayload()
    return (payload and payload.RankList) or {}
end

function RankScene:getShortServerTag(row)
    if not row then return "" end
    local sShort = tostring(row.ServerShort or "")
    if sShort == "" then
        local sid = tonumber(row.ServerId) or 0
        if sid > 0 then
            sShort = "S" .. tostring(sid)
        else
            local sName = tostring(row.ServerName or row.Zone or "")
            local m = sName:match("^(S%d+)")
            sShort = m or self.mServerMeta.ServerShort or "S1"
        end
    end
    return sShort
end

function RankScene:formatDisplayName(row, includeLevel)
    if not row then return "" end
    local rawName = tostring(row.Name or row.PlayerName or "")
    local prefix = ""
    if self.mScope == ScopeType.eCross then
        prefix = "[" .. self:getShortServerTag(row) .. "] "
    end
    if row.IsGuildRow == 1 or self.mRankType == RankType.eGuildRank then
        return prefix .. rawName
    end
    if includeLevel then
        local lv = tonumber(row.Lv or row.LV) or 1
        return string.format("%sLv.%s %s", prefix, fmtNum(lv), rawName)
    end
    return prefix .. rawName
end

function RankScene:formatMetricLine(row, compact)
    if not row then return "" end
    local rType = self.mRankType
    if rType == RankType.eFAPRank then
        return "Chiến Lực: " .. fmtBig(row.FAP or 0)
    elseif rType == RankType.eLvRank then
        local lv = tonumber(row.Lv or row.LV) or 1
        if compact then
            return "Lv." .. fmtNum(lv) .. " • " .. fmtBig(row.FAP or 0)
        end
        return string.format("Cấp Độ: Lv.%s  •  Chiến Lực: %s", fmtNum(lv), fmtBig(row.FAP or 0))
    elseif rType == RankType.eGeneralsRank then
        local heroName = getHeroDisplayName(row.TopHeroModelId or row.HeadImageId)
        local heroFap = fmtBig(row.TopHeroFAP or row.FAP or 0)
        if compact then
            return (heroName ~= "" and (heroName .. " • ") or "Tướng: ") .. heroFap
        end
        return string.format("Tướng mạnh nhất: %s (%s)", heroName ~= "" and heroName or "Thần Tướng", heroFap)
    elseif rType == RankType.eCultivateRank then
        local score = tonumber(row.CultivateScore) or 0
        local tStep = tonumber(row.TotalStep) or 0
        local tRb = tonumber(row.TotalReborn) or 0
        if compact then
            return string.format("Bồi dưỡng: %s (ĐP +%d)", fmtNum(score), tStep)
        end
        return string.format("Bồi dưỡng: %s điểm  (ĐP +%d • CS %d • YH %d)", fmtNum(score), tStep, tRb, tonumber(row.TotalDemonLv) or 0)
    elseif rType == RankType.eTowerRank then
        local tw = tonumber(row.TowerCount) or 0
        local pr = tonumber(row.UnchartedPrestige) or 0
        if compact then
            return string.format("Tháp: Tầng %s", fmtNum(tw))
        end
        if pr > 0 then
            return string.format("Leo Tháp: Tầng %s  •  Uy danh: %s", fmtNum(tw), fmtBig(pr))
        end
        return string.format("Leo Tháp: Tầng %s  •  Chiến Lực: %s", fmtNum(tw), fmtBig(row.FAP or 0))
    elseif rType == RankType.eStarRank then
        local stars = tonumber(row.StarCount) or 0
        if compact then
            return string.format("Tổng Sao: %s ★", fmtNum(stars))
        end
        return string.format("Tổng Sao Vượt Ải: %s ★  •  Chiến Lực: %s", fmtNum(stars), fmtBig(row.FAP or 0))
    elseif rType == RankType.eGuildRank then
        local glv = tonumber(row.GuildLv or row.Lv) or 1
        local mem = tonumber(row.MemberCount) or 0
        if compact then
            return string.format("Cấp %d • %s (%d TV)", glv, fmtBig(row.FAP or 0), mem)
        end
        return string.format("Bang Cấp %d  •  Tổng Lực Chiến: %s  (%d TV)", glv, fmtBig(row.FAP or 0), mem)
    elseif rType == RankType.ePraiseRank then
        local pr = tonumber(row.PraiseNum) or 0
        if compact then
            return string.format("Nhân Khí: %s thích", fmtNum(pr))
        end
        return string.format("Nhân Khí: %s lượt thích  •  Chiến Lực: %s", fmtNum(pr), fmtBig(row.FAP or 0))
    elseif rType == RankType.eCrossServerRank then
        local rate = tonumber(row.Rate or row.Score) or 120
        local plv = tonumber(row.PVPInterLv) or 1
        if compact then
            return string.format("Điểm: %s (Bậc %d)", fmtNum(rate), plv)
        end
        return string.format("PvP Liên SV: %s điểm (Bậc %d)  •  Chiến Lực: %s", fmtNum(rate), plv, fmtBig(row.FAP or 0))
    elseif rType == RankType.eRedBag then
        local fund = tonumber(row.TotalFund) or 0
        return "Lì Xì đã phát: " .. fmtBig(fund)
    end
    return "Chiến Lực: " .. fmtBig(row.FAP or 0)
end

function RankScene:formatSubInfoLine(row)
    if not row then return "" end
    local sName = tostring(row.ServerName or row.Zone or self.mServerMeta.ServerName or "S1")
    local sShort = self:getShortServerTag(row)
    if row.IsGuildRow == 1 or self.mRankType == RankType.eGuildRank then
        local leader = tostring(row.LeaderName or "Hội Trưởng")
        return string.format("%s  •  Hội trưởng: %s", sShort, leader)
    end
    local gName = tostring(row.GuildName or row.Guild or "")
    if gName ~= "" then
        return string.format("%s  •  Bang: %s", sShort, gName)
    end
    return "Máy chủ: " .. sName
end

function RankScene:createBg()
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
end

function RankScene:createHeaderAndScopeControls()
    -- Thanh nền cho 10 tab BXH
    local topStrip = makeDarkPanel(cc.size(1044, 52), 165)
    topStrip:setPosition(cc.p(10, 576))
    self.mNodeRoot:addChild(topStrip, 6)

    local startX = 62
    local btnW = 96
    local gap = 6
    self.mTabBtns = {}
    for idx, def in ipairs(TAB_DEFS) do
        local xPos = startX + (idx - 1) * (btnW + gap)
        local btn = ui.newButton({
            normalImage = "dwdh_14.png",
            size        = cc.size(btnW, 38),
            text        = def.text,
            fontName    = _FONT_PANGWA,
            fontSize    = 17,
            textColor   = cc.c3b(245, 232, 165),
            needOutLine = true,
            position    = cc.p(xPos, 602),
            clickAction = function()
                self:switchTab(def.tag)
            end,
        })
        self.mNodeRoot:addChild(btn, 10)
        self.mTabBtns[def.tag] = btn
    end

    -- Thanh điều khiển phạm vi: [Bản Server] | [Liên Server] + Nhãn server + Lượt thích
    local scopeBar = makeDarkPanel(cc.size(772, 46), 150)
    scopeBar:setPosition(cc.p(14, 522))
    self.mNodeRoot:addChild(scopeBar, 6)

    self.mServerScopeBtn = ui.newButton({
        normalImage = "c_8.png",
        size        = cc.size(134, 34),
        text        = "Bản Server",
        fontName    = _FONT_PANGWA,
        fontSize    = 18,
        textColor   = ColorList.ccWhite,
        needOutLine = true,
        position    = cc.p(88, 545),
        clickAction = function()
            if self.mRankType == RankType.eCrossServerRank then
                ui.showFlashView({ parent = self, text = "PvP Liên Server luôn xếp hạng toàn cụm!" })
                return
            end
            self:switchScope(ScopeType.eServer)
        end,
    })
    self.mNodeRoot:addChild(self.mServerScopeBtn, 10)

    self.mCrossScopeBtn = ui.newButton({
        normalImage = "c_8.png",
        size        = cc.size(134, 34),
        text        = "Liên Server",
        fontName    = _FONT_PANGWA,
        fontSize    = 18,
        textColor   = ColorList.ccWhite,
        needOutLine = true,
        position    = cc.p(230, 545),
        clickAction = function()
            self:switchScope(ScopeType.eCross)
        end,
    })
    self.mNodeRoot:addChild(self.mCrossScopeBtn, 10)

    self.mScopeInfoLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(255, 228, 128),
        needOutLine = true,
    })
    self.mScopeInfoLab:setAnchorPoint(cc.p(0, 0.5))
    self.mScopeInfoLab:setPosition(cc.p(312, 545))
    self.mNodeRoot:addChild(self.mScopeInfoLab, 10)

    -- Đếm lượt thích của nhân vật đang chọn ở Top 1-3
    self.mPraiseBg = makeDarkPanel(cc.size(120, 34), 175)
    self.mPraiseBg:setPosition(cc.p(556, 528))
    self.mNodeRoot:addChild(self.mPraiseBg, 8)

    local praiseIcon = ui.newSprite("phb_9.png")
    praiseIcon:setScale(0.85)
    praiseIcon:setPosition(cc.p(26, 17))
    self.mPraiseBg:addChild(praiseIcon)

    self.mPraiseLab = ui.newLabel({
        text        = ": 0",
        font        = _FONT_PANGWA,
        size        = 20,
        color       = ColorList.ccWhite,
        needOutLine = true,
    })
    self.mPraiseLab:setAnchorPoint(cc.p(0, 0.5))
    self.mPraiseLab:setPosition(cc.p(48, 17))
    self.mPraiseBg:addChild(self.mPraiseLab)

    -- Nút Đội Hình (xem đội hình Top 1-3 đang chọn)
    self.mFormationBtn = ui.newButton({
        normalImage = "phb_4.png",
        position    = cc.p(742, 536),
        clickAction = function()
            local list = self:getCurrentList()
            local row = list[self.mSelectIndex]
            if not row then return end
            self:requestFormationByRow(row, self.mSelectIndex)
        end,
    })
    self.mFormationBtn:setScale(0.84)
    self.mNodeRoot:addChild(self.mFormationBtn, 10)
end

function RankScene:updateTabAndScopeVisuals()
    local function setBtnLabelColor(btn, col)
        if tolua.isnull(btn) then return end
        if btn.mTitleLabel and not tolua.isnull(btn.mTitleLabel) then
            btn.mTitleLabel:setColor(col)
        elseif btn.setTitleColor then
            btn:setTitleColor(col)
        end
    end

    for tag, btn in pairs(self.mTabBtns) do
        if not tolua.isnull(btn) then
            local isSel = (tag == self.mRankType)
            btn:setOpacity(isSel and 255 or 185)
            btn:setScale(isSel and 1.04 or 0.96)
            setBtnLabelColor(btn, isSel and ColorList.ccWhite or cc.c3b(235, 220, 150))
        end
    end

    local isCross = (self.mScope == ScopeType.eCross)
    if not tolua.isnull(self.mServerScopeBtn) then
        self.mServerScopeBtn:setOpacity(isCross and 140 or 255)
        self.mServerScopeBtn:setScale(isCross and 0.95 or 1.03)
        setBtnLabelColor(self.mServerScopeBtn, isCross and cc.c3b(195, 195, 195) or cc.c3b(255, 240, 120))
    end
    if not tolua.isnull(self.mCrossScopeBtn) then
        self.mCrossScopeBtn:setOpacity(isCross and 255 or 140)
        self.mCrossScopeBtn:setScale(isCross and 1.03 or 0.95)
        setBtnLabelColor(self.mCrossScopeBtn, isCross and cc.c3b(255, 240, 120) or cc.c3b(195, 195, 195))
    end
    if not tolua.isnull(self.mScopeInfoLab) then
        if isCross then
            self.mScopeInfoLab:setString("Toàn Cụm Liên Server")
            self.mScopeInfoLab:setColor(cc.c3b(135, 232, 255))
        else
            self.mScopeInfoLab:setString(tostring(self.mServerMeta.ServerName or "Bản Server"))
            self.mScopeInfoLab:setColor(cc.c3b(255, 228, 128))
        end
    end
    if not tolua.isnull(self.mRightHeaderLab) then
        local scopeTxt = isCross and "Liên Server" or (self.mServerMeta.ServerShort or "Server")
        self.mRightHeaderLab:setString("Xếp Hạng 4 - 50 (" .. scopeTxt .. ")")
    end
end

function RankScene:createMyRankBar()
    local bar = makeDarkPanel(cc.size(772, 42), 205)
    bar:setPosition(cc.p(14, 12))
    self.mNodeRoot:addChild(bar, 12)

    local borderLine = ui.newScale9Sprite("c_19.png")
    borderLine:setContentSize(cc.size(772, 3))
    borderLine:setPosition(cc.p(386, 41))
    bar:addChild(borderLine)

    self.mMyRankLab = ui.newLabel({
        text        = "Hạng của bạn: Đang tải...",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(255, 235, 140),
        needOutLine = true,
    })
    self.mMyRankLab:setAnchorPoint(cc.p(0, 0.5))
    self.mMyRankLab:setPosition(cc.p(16, 20))
    bar:addChild(self.mMyRankLab)
end

function RankScene:refreshMyRankBar()
    if tolua.isnull(self.mMyRankLab) then return end
    local payload = self:getCurrentPayload()
    local myRow = payload and payload.MyRank
    if not myRow then
        if self.mRankType == RankType.eGuildRank then
            self.mMyRankLab:setString("Hạng Công Hội của bạn: Chưa gia nhập Công Hội")
        else
            self.mMyRankLab:setString("Hạng của bạn: Chưa có hạng trong bảng này")
        end
        return
    end
    local rankVal = tonumber(myRow.Rank) or 0
    local rankTxt = rankVal > 0 and ("#" .. tostring(rankVal)) or "Ngoài Top"
    local metricTxt = self:formatMetricLine(myRow, true)
    if self.mRankType == RankType.eGuildRank then
        self.mMyRankLab:setString(string.format(
            "Hạng Bang của bạn: %s  |  %s  |  %s",
            rankTxt,
            tostring(myRow.GuildName or myRow.Name or ""),
            metricTxt
        ))
    else
        self.mMyRankLab:setString(string.format(
            "Hạng của bạn: %s  |  Lv.%s %s  |  %s",
            rankTxt,
            fmtNum(myRow.Lv or 1),
            tostring(myRow.Name or ""),
            metricTxt
        ))
    end
end

function RankScene:createStageArea()
    -- Khung thông tin chi tiết cho người chơi Top 1-3 đang được chọn
    local cardW, cardH = 496, 86
    self.mInfoCard = makeDarkPanel(cc.size(cardW, cardH), 195)
    self.mInfoCard:setPosition(cc.p(148, 62))
    self.mNodeRoot:addChild(self.mInfoCard, 8)

    local cardLine = ui.newScale9Sprite("c_19.png")
    cardLine:setContentSize(cc.size(cardW, 3))
    cardLine:setPosition(cc.p(cardW / 2, cardH - 1))
    self.mInfoCard:addChild(cardLine)

    self.mCardNameLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(255, 232, 115),
        needOutLine = true,
    })
    self.mCardNameLab:setPosition(cc.p(cardW / 2, 66))
    self.mInfoCard:addChild(self.mCardNameLab)

    self.mCardSubLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 18,
        color       = cc.c3b(220, 235, 255),
        needOutLine = true,
    })
    self.mCardSubLab:setPosition(cc.p(cardW / 2, 41))
    self.mInfoCard:addChild(self.mCardSubLab)

    self.mCardMetricLab = ui.newLabel({
        text        = "",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(128, 255, 165),
        needOutLine = true,
    })
    self.mCardMetricLab:setPosition(cc.p(cardW / 2, 16))
    self.mInfoCard:addChild(self.mCardMetricLab)

    -- Nút Thích (Chúc phúc) kế bên khung thông tin
    self.mPraiseBtn = ui.newButton({
        normalImage = "phb_8.png",
        position    = cc.p(696, 105),
        clickAction = function()
            local list = self:getCurrentList()
            local row = list[self.mSelectIndex]
            if not row then
                ui.showFlashView({ parent = self, text = "Hiện không có người chơi để thích!" })
                return
            end
            local payload = self:getCurrentPayload()
            if payload and payload.IsPraise then
                ui.showFlashView({ parent = self, text = "Hôm nay bạn đã thích bảng xếp hạng này rồi!" })
                return
            end
            self:requestMakeZan(row, self.mSelectIndex)
        end,
    })
    self.mNodeRoot:addChild(self.mPraiseBtn, 10)

    -- 3D Carousel cho Top 1, Top 2, Top 3
    self.mSelectIndex = 1
    self.mEllipseLayer = require("Common.EllipseLayer3DX").new({
        longAxias           = 270,
        shortAxias          = 158,
        fixAngle            = 90,
        totalItemNum        = 3,
        unlockItemNum       = 3,
        selectIndex         = 1,
        itemContentCallback = function(parent, index)
            local list = self:getCurrentList()
            local tempData = list[index]
            local rankSprite = { [1] = "phb_1.png", [2] = "phb_2.png", [3] = "phb_3.png" }

            local crest = ui.newSprite(rankSprite[index] or "phb_1.png")
            crest:setPosition(cc.p(6, 336))
            parent:addChild(crest, 6)

            if tempData then
                local headId = (self.mRankType == RankType.eGeneralsRank and tonumber(tempData.TopHeroModelId))
                    or tonumber(tempData.HeadImageId)
                    or 12010001
                local heroModel = (HeroModel and HeroModel.items and HeroModel.items[headId])
                    or (HeroModel and HeroModel.items and HeroModel.items[12010001])
                local figureName = heroModel and heroModel.largePic or "hero_quanyecha"
                if heroModel and heroModel.specialType == 255 and tempData.FashionModelId and FashionModel and FashionModel.items then
                    local fashionModel = FashionModel.items[tempData.FashionModelId]
                    if fashionModel and fashionModel.actionPic then
                        figureName = fashionModel.actionPic
                    end
                end

                figure.createFigure({
                    figureName = figureName,
                    parent     = parent,
                    zorder     = 5,
                    position   = cc.p(0, 146),
                    scale      = 0.46,
                })

                -- Bảng tên nổi ngay dưới chân MỖI bục Top 1 / Top 2 / Top 3
                local plateBg = makeDarkPanel(cc.size(192, 48), 185)
                plateBg:setAnchorPoint(cc.p(0.5, 0.5))
                plateBg:setPosition(cc.p(0, 96))
                parent:addChild(plateBg, 7)

                local topNameLab = ui.newLabel({
                    text        = self:formatDisplayName(tempData, false),
                    font        = _FONT_PANGWA,
                    size        = 18,
                    color       = RANK_TOP_COLORS[index] or ColorList.ccWhite,
                    needOutLine = true,
                })
                topNameLab:setPosition(cc.p(96, 34))
                plateBg:addChild(topNameLab)

                local topMetricLab = ui.newLabel({
                    text        = self:formatMetricLine(tempData, true),
                    font        = _FONT_PANGWA,
                    size        = 15,
                    color       = ColorList.ccWhite,
                    needOutLine = true,
                })
                topMetricLab:setPosition(cc.p(96, 13))
                plateBg:addChild(topMetricLab)

                -- Bấm trực tiếp vào Top 2 / Top 3 để xoay tới xem chi tiết
                local hitBtn = ccui.Layout:create()
                hitBtn:setContentSize(cc.size(180, 260))
                hitBtn:setAnchorPoint(cc.p(0.5, 0))
                hitBtn:setPosition(cc.p(0, 70))
                hitBtn:setTouchEnabled(true)
                hitBtn:setSwallowTouches(false)
                hitBtn:addTouchEventListener(function(sender, ev)
                    if ev == ccui.TouchEventType.ended then
                        local bPos = sender:getTouchBeganPosition()
                        local ePos = sender:getTouchEndPosition()
                        if math.abs(ePos.x - bPos.x) < 22 and math.abs(ePos.y - bPos.y) < 22 then
                            if self.mEllipseLayer and self.mSelectIndex ~= index and self.mEllipseLayer.moveToIndexItem then
                                self.mEllipseLayer:moveToIndexItem(index, true)
                            end
                        end
                    end
                end)
                parent:addChild(hitBtn, 9)
            else
                local remindLab = ui.newLabel({
                    text        = "Đang chờ cao thủ",
                    font        = _FONT_PANGWA,
                    size        = 24,
                    color       = cc.c3b(215, 215, 215),
                    needOutLine = true,
                })
                remindLab:setPosition(cc.p(0, 215))
                parent:addChild(remindLab, 6)
            end

            local mark = ui.newSprite("bz_1.png")
            mark:setPosition(cc.p(0, 144))
            mark:setScale(0.82)
            mark:setName("mark")
            parent:addChild(mark, 2)
        end,
        alignCallback = function(index, item)
            local markSprite = item and item:getChildByName("mark")
            if not tolua.isnull(markSprite) then
                markSprite:setTexture("phb_5.png")
                markSprite:setScale(0.58)
            end

            if self.mEllipseLayer and index ~= self.mSelectIndex then
                local prevItem = self.mEllipseLayer:getItemNode(self.mSelectIndex)
                local prevMark = prevItem and prevItem:getChildByName("mark")
                if not tolua.isnull(prevMark) then
                    prevMark:setTexture("bz_1.png")
                    prevMark:setScale(0.82)
                end
            end
            self.mSelectIndex = index
            self:refreshSpotlightCard()
        end,
    })
    self.mEllipseLayer:setAnchorPoint(cc.p(0, 0))
    self.mEllipseLayer:setPosition(cc.p(392, 58))

    local eventLayout = ccui.Layout:create()
    eventLayout:setContentSize(cc.size(775, 420))
    eventLayout:setPosition(cc.p(10, 100))
    eventLayout:setTouchEnabled(true)
    self.mNodeRoot:addChild(eventLayout, 3)
    eventLayout:addChild(self.mEllipseLayer)

    eventLayout:addTouchEventListener(function(pSender, event)
        local start = pSender:getTouchBeganPosition()
        if event == ccui.TouchEventType.moved then
            local pos = pSender:getTouchMovePosition()
            if pos.x - start.x > 12 then
                self.mEllipseLayer:setRadiansOffset(-1)
            elseif pos.x - start.x < -12 then
                self.mEllipseLayer:setRadiansOffset(1)
            end
        elseif event == ccui.TouchEventType.ended or event == ccui.TouchEventType.canceled then
            local pos = pSender:getTouchEndPosition()
            if pos.x - start.x > 85 then
                self.mEllipseLayer:moveToPreviousItem()
            elseif pos.x - start.x < -85 then
                self.mEllipseLayer:moveToNextItem()
            else
                self.mEllipseLayer:alignTheLayer(true)
            end
        end
    end)
end

function RankScene:refreshSpotlightCard()
    local list = self:getCurrentList()
    local row = list[self.mSelectIndex]
    if not row then
        if not tolua.isnull(self.mInfoCard) then self.mInfoCard:setVisible(false) end
        if not tolua.isnull(self.mPraiseBg) then self.mPraiseBg:setVisible(false) end
        if not tolua.isnull(self.mPraiseBtn) then self.mPraiseBtn:setVisible(false) end
        if not tolua.isnull(self.mFormationBtn) then self.mFormationBtn:setVisible(false) end
        return
    end

    if not tolua.isnull(self.mInfoCard) then self.mInfoCard:setVisible(true) end
    if not tolua.isnull(self.mPraiseBg) then self.mPraiseBg:setVisible(true) end
    if not tolua.isnull(self.mPraiseBtn) then self.mPraiseBtn:setVisible(true) end
    if not tolua.isnull(self.mFormationBtn) then self.mFormationBtn:setVisible(true) end

    local rankNum = tonumber(row.Rank) or self.mSelectIndex
    local vipVal = tonumber(row.Vip or row.VIP) or 0
    local vipStr = (vipVal > 0 and row.IsGuildRow ~= 1 and self.mRankType ~= RankType.eGuildRank)
        and string.format("  [VIP %d]", vipVal)
        or ""
    self.mCardNameLab:setString(string.format("#%d  %s%s", rankNum, self:formatDisplayName(row, true), vipStr))
    self.mCardNameLab:setColor(RANK_TOP_COLORS[self.mSelectIndex] or ColorList.ccWhite)
    self.mCardSubLab:setString(self:formatSubInfoLine(row))
    self.mCardMetricLab:setString(self:formatMetricLine(row, false))
    self.mPraiseLab:setString(": " .. fmtNum(row.PraiseNum or 0))
end

function RankScene:createRankListView()
    local panelW, panelH = 332, 558
    local rightPanel = makeDarkPanel(cc.size(panelW, panelH), 180)
    rightPanel:setPosition(cc.p(796, 12))
    self.mNodeRoot:addChild(rightPanel, 5)

    local headerBg = makeDarkPanel(cc.size(panelW, 34), 220)
    headerBg:setPosition(cc.p(0, panelH - 34))
    rightPanel:addChild(headerBg)

    self.mRightHeaderLab = ui.newLabel({
        text        = "Xếp Hạng 4 - 50",
        font        = _FONT_PANGWA,
        size        = 19,
        color       = cc.c3b(255, 224, 110),
        needOutLine = true,
    })
    self.mRightHeaderLab:setPosition(cc.p(panelW / 2, 17))
    headerBg:addChild(self.mRightHeaderLab)

    local listViewSize = cc.size(panelW, panelH - 38)
    local cellSize = cc.size(panelW, 102)

    self.mListView = ccui.ListView:create()
    self.mListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mListView:setBounceEnabled(true)
    self.mListView:setContentSize(listViewSize)
    self.mListView:setPosition(cc.p(0, 2))
    rightPanel:addChild(self.mListView)

    local function populateCell(layout, row, rankNum)
        layout._rowData = row
        layout._rankNum = rankNum

        local rankLab = layout:getChildByName("rank")
        if not tolua.isnull(rankLab) then
            rankLab:setString(tostring(rankNum))
        end

        local nameLab = layout:getChildByName("name")
        if not tolua.isnull(nameLab) then
            nameLab:setString(self:formatDisplayName(row, true))
        end

        local metricLab = layout:getChildByName("metric")
        if not tolua.isnull(metricLab) then
            metricLab:setString(self:formatMetricLine(row, true))
        end

        local subLab = layout:getChildByName("sub")
        if not tolua.isnull(subLab) then
            subLab:setString(self:formatSubInfoLine(row))
        end
    end

    local function createCell(row, rankNum)
        local layout = ccui.Layout:create()
        layout:setContentSize(cellSize)
        layout:setTouchEnabled(false)

        local rankLab = ui.newLabel({
            text        = tostring(rankNum),
            size        = 32,
            color       = ColorList.ccGold,
            font        = _FONT_PANGWA,
            needOutLine = true,
        })
        rankLab:setName("rank")
        rankLab:setAnchorPoint(cc.p(0.5, 0.5))
        rankLab:setPosition(cc.p(30, cellSize.height * 0.52))
        layout:addChild(rankLab)

        local nameLab = ui.newLabel({
            text        = "",
            size        = 19,
            color       = ColorList.ccWhite,
            font        = _FONT_PANGWA,
            needOutLine = true,
        })
        nameLab:setName("name")
        nameLab:setAnchorPoint(cc.p(0, 0.5))
        nameLab:setPosition(cc.p(58, 78))
        layout:addChild(nameLab)

        local metricLab = ui.newLabel({
            text        = "",
            size        = 17,
            color       = cc.c3b(130, 255, 165),
            font        = _FONT_PANGWA,
            needOutLine = true,
        })
        metricLab:setName("metric")
        metricLab:setAnchorPoint(cc.p(0, 0.5))
        metricLab:setPosition(cc.p(58, 50))
        layout:addChild(metricLab)

        local subLab = ui.newLabel({
            text        = "",
            size        = 16,
            color       = cc.c3b(205, 222, 245),
            font        = _FONT_PANGWA,
            needOutLine = true,
        })
        subLab:setName("sub")
        subLab:setAnchorPoint(cc.p(0, 0.5))
        subLab:setPosition(cc.p(58, 22))
        layout:addChild(subLab)

        local viewBtn = ui.newButton({
            normalImage = "c_8.png",
            size        = cc.size(58, 32),
            text        = "Xem",
            fontName    = _FONT_PANGWA,
            fontSize    = 16,
            textColor   = ColorList.ccWhite,
            needOutLine = true,
            position    = cc.p(cellSize.width - 34, 48),
            clickAction = function()
                if layout._rowData then
                    self:requestFormationByRow(layout._rowData, layout._rankNum)
                end
            end,
        })
        layout:addChild(viewBtn, 5)

        local divider = ui.newScale9Sprite("c_19.png")
        divider:setContentSize(cc.size(cellSize.width * 0.92, 3))
        divider:setPosition(cc.p(cellSize.width / 2, 2))
        layout:addChild(divider)

        populateCell(layout, row, rankNum)
        return layout
    end

    self.mEmptyHintLab = ui.newLabel({
        text        = "Chưa có thêm thứ hạng",
        font        = _FONT_PANGWA,
        size        = 22,
        color       = cc.c3b(190, 200, 215),
        needOutLine = true,
    })
    self.mEmptyHintLab:setPosition(cc.p(panelW / 2, panelH / 2))
    self.mEmptyHintLab:setVisible(false)
    rightPanel:addChild(self.mEmptyHintLab, 6)

    self._reloadListView = function(dataList)
        self.mListView:removeAllItems()
        local total = type(dataList) == "table" and #dataList or 0
        if total <= 3 then
            self.mEmptyHintLab:setVisible(true)
            return
        end
        self.mEmptyHintLab:setVisible(false)
        for i = 4, total do
            local row = dataList[i]
            if row then
                self.mListView:pushBackCustomItem(createCell(row, tonumber(row.Rank) or i))
            end
        end
        self.mListView:jumpToTop()
    end
end

function RankScene:switchTab(rankType)
    self.mRankType = rankType
    if rankType == RankType.eCrossServerRank then
        self.mScope = ScopeType.eCross
    end
    self.mSelectIndex = 1
    self:updateTabAndScopeVisuals()
    self:loadActiveBoard(false)
end

function RankScene:switchScope(scope)
    if self.mScope == scope then return end
    self.mScope = scope
    self.mSelectIndex = 1
    self:updateTabAndScopeVisuals()
    self:loadActiveBoard(false)
end

function RankScene:loadActiveBoard(forceReload)
    local key = self:cacheKey(self.mRankType, self.mScope)
    local cached = self.mCache[key]
    if cached and not forceReload then
        self:renderCurrentBoard()
        return
    end
    self:requestRankInfo(self.mRankType, self.mScope, function()
        if tolua.isnull(self) then return end
        self:renderCurrentBoard()
    end)
end

function RankScene:renderCurrentBoard()
    self:updateTabAndScopeVisuals()
    local list = self:getCurrentList()
    if self.mEllipseLayer and not tolua.isnull(self.mEllipseLayer) then
        self.mEllipseLayer:reloadLayer()
    end
    self.mSelectIndex = 1
    self:refreshSpotlightCard()
    self:refreshMyRankBar()
    if self._reloadListView then
        self._reloadListView(list)
    end
end

function RankScene:requestRankInfo(rankType, scope, callback)
    local reqScope = (rankType == RankType.eCrossServerRank) and ScopeType.eCross or (scope or ScopeType.eServer)
    local reqKey = self:cacheKey(rankType, reqScope)
    LoadingWait:begin(self)
    HttpRequest("LeaderBoard", "RankList", { rankType, reqScope }, function(retVal)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if retVal and retVal.Status == 0 and retVal.Value then
            local val = retVal.Value
            if val.ServerName and val.ServerName ~= "" then
                self.mServerMeta.ServerName = val.ServerName
            end
            if val.ServerShort and val.ServerShort ~= "" then
                self.mServerMeta.ServerShort = val.ServerShort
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
    local reqScope = (self.mRankType == RankType.eCrossServerRank) and ScopeType.eCross or self.mScope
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
    local reqScope = (self.mRankType == RankType.eCrossServerRank) and ScopeType.eCross or self.mScope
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
            -- Xóa cache Nhân Khí để lần chuyển tab Nhân Khí thấy ngay điểm mới
            self.mCache[self:cacheKey(RankType.ePraiseRank, ScopeType.eServer)] = nil
            self.mCache[self:cacheKey(RankType.ePraiseRank, ScopeType.eCross)] = nil
            self:refreshSpotlightCard()
            if self.mEllipseLayer and not tolua.isnull(self.mEllipseLayer) and self.mEllipseLayer.refreshItem then
                self.mEllipseLayer:refreshItem(self.mSelectIndex)
            end
        end
    end)
end

return RankScene
