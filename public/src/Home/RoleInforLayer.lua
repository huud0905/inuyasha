--[[
    文件名：RoleInforLayer
	描述：角色信息
	创建人：黄涛（大）
	创建时间：2014.07.25
-- ]]

require("Config.VitConfig")
require("Config.StaConfig")

local RoleInforLayer = class("RoleInforLayer", function()
    return CCLayerExtend.extend(require("Common.ModalColorLayer").new({
        bgImage = "mx.jpg",
        bgSize = cc.size(1136, 640),
        closeBtnImage = "c_15.png",
        closeBtnPos = cc.p(1094, 602),
    }))
end)

local function sizedSprite(img, size)
    local sprite = ui.newScale9Sprite(img)
    if sprite.setPreferredSize then
        sprite:setPreferredSize(size)
    elseif sprite.setContentSize then
        sprite:setContentSize(size)
    end
    return sprite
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

-- Tỉ lệ màn hình đang bị kéo ngang; tướng và banner bóp lại đúng tỉ lệ này để không bị bè.
local function viewStretch()
    local r = 1
    if type(__host_view_stretch) == "function" then
        r = tonumber(__host_view_stretch()) or 1
    elseif _G.__INU_NATIVE_CPP__ then
        pcall(function()
            local view = cc.Director:getInstance():getOpenGLView()
            local sx, sy = tonumber(view:getScaleX()), tonumber(view:getScaleY())
            if sx and sy and sx > 0 and sy > 0 then r = sx / sy end
        end)
    end
    return math.max(0.7, math.min(1.6, r))
end

local function newCard(parent, x, y, w, h)
    -- Ảnh thẻ có góc trang trí 60 px.
    local card = ui.newScale9Sprite("card_info.png")
    if type(card.setCapInsets) == "function" then
        card:setCapInsets(cc.rect(60, 60, 60, 60))
    end
    local target = cc.size(w / 0.36, h / 0.36)
    if card.setPreferredSize then
        card:setPreferredSize(target)
    elseif card.setContentSize then
        card:setContentSize(target)
    end
    card:setScale(0.36)
    card:setPosition(x, y)
    card:setOpacity(225)
    if parent then
        parent:addChild(card)
    end
    return card
end

local DEFAULT_INTRO = "InuYasha là số 1"
local INTRO_MAX = 60
-- Phí đổi tên: khi Shop mới bật thì bằng giá Thẻ Đổi Tên
local function renameDiamond() return ShopNewIsOn() and 1000 or 100 end

local function newText(parent, text, x, y, size, color, bold)
    local fontName = bold and _FONT_PANGWA or _FONT_DEFAULT
    local label = ui.newLabel({
        text = text,
        font = fontName,
        size = size,
        color = color or cc.c3b(240, 240, 250),
        needOutLine = bold and true or false,
    })
    label:setAnchorPoint(cc.p(0, 0.5))
    label:setPosition(x, y)
    if parent then
        parent:addChild(label)
    end
    return label
end

-- Huy hiệu thành tích: khung theo bậc (0 = chưa đạt), biểu tượng theo loại.
local ACH_TIER = {[0] = {"Chưa đạt", cc.c3b(170,175,200)}, {"ĐỒNG", cc.c3b(255,180,120)}, {"BẠC", cc.c3b(215,228,245)}, {"VÀNG", cc.c3b(255,222,110)}}

local function newMedal(parent, item, x, y, size, stretch)
    local node = cc.Node:create()
    node:setPosition(x, y)
    local scale = size / 160
    node:setScaleX(scale / viewStretch() / (stretch or 1))
    node:setScaleY(scale)
    if parent then
        parent:addChild(node)
    end

    local tier = item and tonumber(item.Tier) or 0
    if tier < 0 then tier = 0 elseif tier > 3 then tier = 3 end

    local baseSprite = ui.newSprite(string.format("ach_b%d.png", tier))
    if baseSprite then
        baseSprite:setPosition(0, 0)
        node:addChild(baseSprite)
    end

    local iconId = item and item.Id or 0
    local iconSprite = ui.newSprite(string.format("ach_ic_%s.png", tostring(iconId)))
    if iconSprite then
        iconSprite:setPosition(0, 0)
        if tier == 0 and iconSprite.setColor then
            iconSprite:setColor(cc.c3b(95, 95, 115))
        end
        node:addChild(iconSprite)
    end

    return node
end

-- Màn Thành Tích ngoài sảnh vẽ cùng một kiểu huy hiệu
RoleInforLayer.newMedal = newMedal
RoleInforLayer.ACH_TIER = ACH_TIER
RoleInforLayer.viewStretch = viewStretch
local function newIconButton(parent, x, y, drawFn, onClick)
    local d = cc.DrawNode:create()
    d:setPosition(x, y)
    drawFn(d)
    if parent then
        parent:addChild(d)
    end
    local btn = ui.newButton({
        normalImage = "null.png",
        clickAction = onClick,
    })
    btn:setScale9Enabled(true)
    btn:setContentSize(cc.size(44, 44))
    btn:setPosition(x, y)
    if parent then
        parent:addChild(btn)
    end
    return btn
end

local function drawPencil(d)
    local gold = cc.c4f(1.0, 0.85, 0.35, 1.0)
    local goldHi = cc.c4f(1.0, 0.94, 0.65, 1.0)
    local wood = cc.c4f(0.95, 0.80, 0.58, 1.0)
    local tip = cc.c4f(0.18, 0.18, 0.24, 1.0)
    local dark = cc.c4f(0.35, 0.25, 0.10, 1.0)
    d:drawSegment(cc.p(-4.5, -4.5), cc.p(7.5, 7.5), 3.0, gold)
    d:drawSegment(cc.p(-4.0, -3.0), cc.p(7.0, 8.0), 0.9, goldHi)
    d:drawSegment(cc.p(3.2, 7.6), cc.p(7.6, 3.2), 0.7, dark)
    d:drawTriangle(cc.p(-7.2, -2.2), cc.p(-2.2, -7.2), cc.p(-10.5, -10.5), wood)
    d:drawTriangle(cc.p(-9.0, -7.4), cc.p(-7.4, -9.0), cc.p(-10.5, -10.5), tip)
end

local function drawCopy(d)
    local line = cc.c4f(0.75, 0.85, 1.0, 1.0)
    local bg = cc.c4f(0.10, 0.12, 0.30, 1.0)
    d:drawSegment(cc.p(-4, -4), cc.p(10, -4), 1.0, line)
    d:drawSegment(cc.p(10, -4), cc.p(10, 10), 1.0, line)
    d:drawSegment(cc.p(10, 10), cc.p(-4, 10), 1.0, line)
    d:drawSegment(cc.p(-4, 10), cc.p(-4, -4), 1.0, line)
    d:drawSolidRect(cc.p(-10, -10), cc.p(4, 4), bg)
    d:drawSegment(cc.p(-10, -10), cc.p(4, -10), 1.0, line)
    d:drawSegment(cc.p(4, -10), cc.p(4, 4), 1.0, line)
    d:drawSegment(cc.p(4, 4), cc.p(-10, 4), 1.0, line)
    d:drawSegment(cc.p(-10, 4), cc.p(-10, -10), 1.0, line)
end

function RoleInforLayer:ctor(alterInforCallBack, viewPlayerId, openFights)
    self.mAlterCallBack = alterInforCallBack
    self.mProfile = nil
    local myId = tostring((NetworkResData:getPlayerInfo() or {}).PlayerId or "")
    local viewId = tostring(viewPlayerId or "")
    self.mViewId = (viewId ~= "" and viewId ~= myId) and viewId or false
    
    self:createShowcase()
    self:createTabs()
    local first = 1
    if openFights then
        for idx, def in ipairs(self.mTabDefs or {}) do
            if def[2] == "buildFightTab" then
                first = idx
                break
            end
        end
    end
    self:showTab(first)

    HttpRequest("Profile", self.mViewId and "GetPlayer" or "GetInfo", self.mViewId and {self.mViewId} or {}, function(ret)
        if tolua.isnull(self) then return end
        if ret and ret.Status == 0 and type(ret.Value) == "table" then
            self.mProfile = ret.Value
            self:refreshShowcase()
            self:showTab(self.mTabIndex or 1)
        elseif self.mViewId then
            ui.showFlashView({parent = display.getRunningScene(), text = (ret and ret.Message) or "Chưa xem được hồ sơ này"})
            self:removeFromParent()
        end
    end)
end

-- Người đang hiển thị: chính mình hoặc người chơi khác (dữ liệu công khai từ máy chủ).
function RoleInforLayer:getShownPlayer()
    if self.mViewId then
        return (self.mProfile and self.mProfile.Player) or {}
    end
    return NetworkResData:getPlayerInfo() or {}
end

-- Máy chủ của người đang xem; người máy chủ khác mang theo tên máy chủ của họ.
function RoleInforLayer:getShownServerInfo()
    local shown = self.mViewId and self.mProfile and self.mProfile.Player
    if shown and shown.ServerName then
        return shown
    end
    return NetworkResData:getServerInfo(true)
end

-- Nhân vật chính mang tên người đang xem hồ sơ, bảng cấu hình chỉ giữ tên của mình
function RoleInforLayer:getShownHeroName(modelId)
    local model = HeroModel.items[modelId]
    if not model then
        return ""
    end
    if model.specialType == 255 then
        local shown = self:getShownPlayer()
        if shown.PlayerName then
            return tostring(shown.PlayerName)
        end
    end
    return tostring(model.name or "")
end

function RoleInforLayer:createShowcase()
    local bg = cc.Sprite:create("profile_bg.jpg")
    if bg then
        bg:setScale(1136 / 1704)
        bg:setPosition(568, 320)
        self.mBgSprite:addChild(bg, 0)
    end

    -- Làm tối nền cho nội dung nổi lên.
    local dim = cc.LayerColor:create(cc.c4b(6, 8, 30, 60), 1136, 640)
    dim:setPosition(0, 0)
    self.mBgSprite:addChild(dim, 0)

    self.mShow = cc.Node:create()
    self.mBgSprite:addChild(self.mShow, 1)

    newText(self.mShow, "HỒ SƠ", 972, 602, 30, cc.c3b(255, 222, 110), true)

    local shadow = cc.DrawNode:create()
    for k = 1, 5 do
        shadow:drawDot(cc.p(0, 0), 40 + k * 16, cc.c4f(0.02, 0.02, 0.12, 0.13))
    end
    shadow:setScaleY(0.27)
    shadow:setPosition(440, 128)
    self.mShow:addChild(shadow)

    -- Quầng sáng tím nhạt sau lưng tướng
    local glow = cc.DrawNode:create()
    for k = 1, 7 do
        glow:drawDot(cc.p(0, 0), 60 + k * 24, cc.c4f(0.62, 0.55, 1, 0.055))
    end
    glow:setPosition(440, 290)
    self.mShow:addChild(glow)

    self.mFigureHolder = cc.Node:create()
    self.mFigureHolder:setPosition(440, 130)
    self.mShow:addChild(self.mFigureHolder)

    self.mCrestHolder = cc.Node:create()
    self.mCrestHolder:setPosition(440, 560)
    self.mShow:addChild(self.mCrestHolder)

    -- Huy hiệu VIP nằm bên trái TOP
    self.mVipHolder = cc.Node:create()
    self.mShow:addChild(self.mVipHolder, 2)

    local fit = 1 / viewStretch()
    self.mVipHolder:setScaleX(fit)
    self.mFigureHolder:setScaleX(fit)
    self.mCrestHolder:setScaleX(fit)
    glow:setScaleX(fit)

    local crestStrip = sizedSprite("dwdh_19.png", cc.size(230, 32))
    crestStrip:setPosition(440, 512)
    self.mShow:addChild(crestStrip)

    self.mCrestSub = ui.newLabel({
        text = "",
        font = _FONT_PANGWA,
        size = 18,
        color = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    self.mCrestSub:setAnchorPoint(cc.p(0.5, 0.5))
    self.mCrestSub:setPosition(440, 512)
    self.mShow:addChild(self.mCrestSub)

    local statStrip = sizedSprite("dwdh_19.png", cc.size(360, 66))
    statStrip:setPosition(440, 64)
    self.mShow:addChild(statStrip)

    self.mStat1 = ui.newLabel({
        text = "",
        font = _FONT_PANGWA,
        size = 24,
        color = cc.c3b(144, 255, 176),
        needOutLine = true,
    })
    self.mStat1:setAnchorPoint(cc.p(0.5, 0.5))
    self.mStat1:setPosition(440, 78)
    self.mShow:addChild(self.mStat1)

    self.mFavLab = ui.newLabel({
        text = "",
        font = _FONT_PANGWA,
        size = 16,
        color = cc.c3b(255, 190, 215),
        needOutLine = true,
    })
    self.mFavLab:setAnchorPoint(cc.p(0.5, 0.5))
    self.mFavLab:setPosition(440, 48)
    self.mShow:addChild(self.mFavLab)

    self.mHeartHolder = cc.Node:create()
    self.mShow:addChild(self.mHeartHolder, 2)

    -- Ba huy hiệu thành tích đứng bên phải nhân vật
    self.mBadgeHolder = cc.Node:create()
    self.mShow:addChild(self.mBadgeHolder, 2)
    if not self.mViewId then
        local figBtn = ui.newButton({
            normalImage = "null.png",
            clickAction = function()
                if tolua.isnull(self) then return end
                self:openHeroPicker("fav")
            end
        })
        figBtn:setScale9Enabled(true)
        figBtn:setContentSize(cc.size(260, 310))
        figBtn:setPosition(440, 290)
        self.mShow:addChild(figBtn)
    end

    self:createIntroCard()
    self:refreshShowcase()
end

function RoleInforLayer:createIntroCard()
    newCard(self.mShow, 122, 110, 200, 150)
    newText(self.mShow, "GIỚI THIỆU", 38, 164, 17, cc.c3b(255, 222, 110), true)

    self.mIntroLab = ui.newLabel({
        text = "",
        font = _FONT_DEFAULT,
        size = 17,
        color = cc.c3b(240, 240, 250),
        dimensions = cc.size(170, 0),
        noAutoFormat = true,
    })
    self.mIntroLab:setAnchorPoint(cc.p(0, 1))
    self.mIntroLab:setPosition(38, 144)
    self.mShow:addChild(self.mIntroLab)

    if not self.mViewId then
        local editButton = ui.newButton({
            normalImage = "c_8.png",
            text = "Sửa",
            clickAction = function()
                if tolua.isnull(self) then return end
                self:openIntroEdit()
            end,
        })
        editButton:setScale(0.62)
        editButton:setPosition(cc.p(181, 163))
        self.mShow:addChild(editButton)
    end
end

function RoleInforLayer:refreshShowcase()
    local p = self:getShownPlayer()
    local profile = self.mProfile or {}
    local titles = profile.Titles or {}
    local best = titles[1]

    if self.mCrestHolder then self.mCrestHolder:removeAllChildren() end
    if self.mFigureHolder then self.mFigureHolder:removeAllChildren() end

    if best and best.Rank and best.Rank <= 3 then
        local rankImg = string.format("phb_%d.png", best.Rank)
        local rankSprite = ui.newSprite(rankImg)
        if rankSprite then
            local scaleVal = (best.Rank == 1) and 0.95 or 1.1
            rankSprite:setScale(scaleVal)
            rankSprite:setPosition(0, 0)
            self.mCrestHolder:addChild(rankSprite)
        end
    elseif best then
        local rankCard = sizedSprite("c_11.png", cc.size(170, 36))
        rankCard:setPosition(0, 0)
        self.mCrestHolder:addChild(rankCard)

        local rankLab = ui.newLabel({
            text = "HẠNG " .. tostring(best.Rank),
            font = _FONT_PANGWA,
            size = 19,
            color = cc.c3b(255, 234, 118),
            needOutLine = true,
        })
        rankLab:setAnchorPoint(cc.p(0.5, 0.5))
        rankLab:setPosition(0, 0)
        self.mCrestHolder:addChild(rankLab)
    end

    if self.mVipHolder then
        self.mVipHolder:removeAllChildren()
        local badge = createVipEmblem(p.Vip, 66)
        if badge then
            self.mVipHolder:addChild(badge)
        end
        -- Chưa có thứ hạng thì huy hiệu đứng giữa, thay chỗ TOP
        self.mVipHolder:setPosition(best and 284 or 440, best and 540 or 560)
    end

    local serverNameStr = ""
    local serverInfo = self:getShownServerInfo()
    if serverInfo and serverInfo.ServerName then
        serverNameStr = string.match(tostring(serverInfo.ServerName), "^S%d+") or ""
    end

    local subText = ""
    if best and best.Name then
        subText = "Bảng " .. tostring(best.Name) .. " | " .. serverNameStr
    end
    if self.mCrestSub then
        self.mCrestSub:setString(subText)
    end

    local favId = tonumber(profile.FavHeroModelId) or 0
    local showHeroId = favId > 0 and favId or (tonumber(p.HeadImageId) or 0)

    if showHeroId > 0 and figure and figure.createFigure then
        figure.createFigure({
            figureName = resolveHeroFigureName(showHeroId, p.FashionModelId),
            parent = self.mFigureHolder,
            zorder = 5,
            position = cc.p(0, 0),
            scale = 0.98
        })
    end

    if self.mStat1 then
        self.mStat1:setString("Chiến Lực: " .. tostring(NumberToBigUnit(p.FAP or 0)))
    end

    local heroName = ""
    if HeroModel and HeroModel.items and HeroModel.items[favId] then
        heroName = self:getShownHeroName(favId)
    end

    if self.mFavLab then
        local favStr
        if favId > 0 then
            favStr = "Tướng yêu thích: " .. heroName
        elseif not self.mViewId then
            favStr = "Bấm vào tướng để chọn tướng yêu thích"
        else
            favStr = "Chưa chọn tướng yêu thích"
        end
        self.mFavLab:setString(favStr)
    end

    if self.mHeartHolder then
        self.mHeartHolder:removeAllChildren()
        if favId > 0 and self.mFavLab then
            local x = 440 + self.mFavLab:getContentSize().width * 0.5 + 22
            local heart = require("Common.Favorite"):addHeart(self.mHeartHolder, favId, x, 48, {iconOnly = true})
            if heart then
                heart:setScaleX(1 / viewStretch())
            end
        end
    end

    if self.mIntroLab then
        self.mIntroLab:setString(self.mProfile == nil and "" or tostring(self.mProfile.Intro or DEFAULT_INTRO))
    end

    self:refreshBadges()
end

function RoleInforLayer:createTabs()
    -- Lịch sử đấu chỉ xem được của chính mình.
    self.mTabDefs = { {"CÁ NHÂN", "buildInfoTab"}, {"ĐỘI HÌNH", "buildTeamTab"} }
    if not self.mViewId then table.insert(self.mTabDefs, {"LỊCH SỬ ĐẤU", "buildFightTab"}) end
    table.insert(self.mTabDefs, {"DANH HIỆU", "buildTitleTab"})
    table.insert(self.mTabDefs, {"YÊU THÍCH", "buildFavTab"})
    -- Của mình thì xem ở màn Thành Tích ngoài sảnh; thẻ này chỉ để xem người khác.
    if self.mViewId and ShopNewIsOn() then table.insert(self.mTabDefs, {"THÀNH TÍCH", "buildAchTab"}) end
    self.mTabBtns = {}

    for i, def in ipairs(self.mTabDefs) do
        local name = def[1]
        local layout = ccui.Layout:create()
        layout:setContentSize(cc.size(200, 62))
        layout:setPosition(22, 506 - (i - 1) * 74)
        layout:setTouchEnabled(true)
        self.mBgSprite:addChild(layout, 3)

        -- Hình vàng có viền trống quanh mép, vẽ to hơn để bằng đúng thẻ xanh 200 x 62
        local goldBg = sizedSprite("shc_4.png", cc.size(211, 72))
        goldBg:setPosition(101.5, 31)
        layout:addChild(goldBg)

        local darkBg = newCard(layout, 100, 31, 200, 62)

        local label = ui.newLabel({
            text = name,
            font = _FONT_PANGWA,
            size = 22,
            color = cc.c3b(205, 210, 235),
            needOutLine = true,
        })
        label:setAnchorPoint(cc.p(0.5, 0.5))
        label:setPosition(100, 31)
        layout:addChild(label)

        layout:addTouchEventListener(function(sender, eventType)
            if eventType == ccui.TouchEventType.ended then
                if tolua.isnull(self) then return end
                self.mAchId = nil
                self:showTab(i)
            end
        end)

        table.insert(self.mTabBtns, {mGold = goldBg, mDark = darkBg, mLabel = label})
    end

    self.mTabNode = nil
end

function RoleInforLayer:showTab(i)
    self.mTabIndex = i

    for idx, entry in ipairs(self.mTabBtns) do
        if entry.mGold then entry.mGold:setVisible(idx == i) end
        if entry.mDark then entry.mDark:setVisible(idx ~= i) end
        if entry.mLabel then
            entry.mLabel:setColor(idx == i and cc.c3b(255, 255, 255) or cc.c3b(205, 210, 235))
        end
    end

    if self.mTabNode and not tolua.isnull(self.mTabNode) then
        self.mTabNode:removeFromParent()
        self.mTabNode = nil
    end

    self.refeshLableList = nil

    self.mTabNode = cc.Node:create()
    self.mBgSprite:addChild(self.mTabNode, 2)

    local def = self.mTabDefs[i]
    if def and self[def[2]] then
        self[def[2]](self, self.mTabNode)
    end
end

function RoleInforLayer:buildInfoTab(node)
    if tolua.isnull(self) then return end
    local p = self:getShownPlayer()
    self.mStaNode = node

    local darkCard1 = newCard(node, 896, self.mViewId and 498 or 478, 440, self.mViewId and 124 or 164)
    darkCard1:setOpacity(225)

    local headParams = {
        resourceTypeSub = ResourcetypeSub.eHero,
        modelId = p.HeadImageId or 0,
        cardShowAttrs = {CardShowAttr.eBorder},
        fashionModelId = p.FashionModelId
    }
    if not self.mViewId then
        headParams.isTouch = true
        headParams.callFunc = function()
            if tolua.isnull(self) then return end
            self:openHeroPicker("avatar")
        end
    end
    local headNode = createCardNode(headParams)
    headNode:setPosition(cc.p(734, 500))
    node:addChild(headNode)

    local playerName = tostring(p.PlayerName or "")
    local nameLab = newText(node, playerName, 792, 538, 25, cc.c3b(255, 222, 110), true)
    fitLabelText(nameLab, playerName, 180)
    if not self.mViewId then
        newIconButton(node, 792 + nameLab:getContentSize().width + 22, 538, drawPencil, function()
            if tolua.isnull(self) then return end
            self:openRename()
        end)
    end

    local Lv = tonumber(p.Lv) or 1
    local lvLab = newText(node, string.format("Cấp %d", Lv), 792, 510, 19, cc.c3b(150, 200, 255), false)

    local guildName = tostring(p.GuildName or "Chưa vào")
    if guildName == "" then guildName = "Chưa vào" end
    newText(node, "{96C8FF}Công Hội: {F0F0FA}" .. guildName, 792, 486, 17, cc.c3b(240, 240, 250), false)

    local rawUid = tostring(p.PlayerId or "")
    local shortUid = string.len(rawUid) > 20 and (string.sub(rawUid, 1, 18) .. "...") or rawUid
    if string.match(shortUid, "^%d+$") and string.len(shortUid) > 3 then
        local rev = string.reverse(shortUid)
        rev = string.gsub(rev, "(%d%d%d)", "%1.")
        rev = string.gsub(rev, "%.$", "")
        shortUid = string.reverse(rev)
    end
    local uidLabel = ui.newLabel({
        text = "{96C8FF}UID: {F0F0FA}" .. shortUid,
        size = 17,
        font = _FONT_DEFAULT,
        color = cc.c3b(240, 240, 250),
        noAutoFormat = true,
    })
    uidLabel:setAnchorPoint(cc.p(0, 0.5))
    uidLabel:setPosition(cc.p(792, 463))
    node:addChild(uidLabel)

    newIconButton(node, 792 + uidLabel:getContentSize().width + 24, 463, drawCopy, function()
        if tolua.isnull(self) then return end
        local ok = false
        if IPlatform and type(IPlatform.getInstance) == "function" then
            local inst = IPlatform:getInstance()
            if inst and type(inst.copyWords) == "function" then
                local callOk, res = pcall(inst.copyWords, inst, rawUid)
                ok = callOk and (res ~= false)
            end
        end
        ui.showFlashView({
            parent = self,
            text = ok and ("Đã chép UID: " .. rawUid) or ("UID: " .. rawUid)
        })
    end)

    local praiseNum = 0
    if self.mProfile and self.mProfile.PraiseNum then
        praiseNum = self.mProfile.PraiseNum
    end

    if self.mViewId then
        self.mLikeBtn = ui.newButton({
            normalImage = "phb_8.png",
            clickAction = function()
                if tolua.isnull(self) then return end
                local liked = tonumber(self.mProfile and self.mProfile.Liked) == 1
                if liked then
                    ui.showFlashView({parent = self, text = "Hôm nay bạn đã thích hồ sơ này rồi!"})
                    return
                else
                    HttpRequest("Profile", "Like", {tostring(p.PlayerId or "")}, function(ret)
                        if tolua.isnull(self) then return end
                        if ret and ret.Status == 0 and ret.Value then
                            self.mProfile = self.mProfile or {}
                            self.mProfile.PraiseNum = ret.Value.PraiseNum
                            self.mProfile.Liked = 1
                            ui.showFlashView({parent = self, text = "Đã thích!"})
                            if self.mTabIndex == 1 then
                                self:showTab(1)
                            end
                        else
                            ui.showFlashView({parent = self, text = (ret and ret.Message) or "Chưa thích được, thử lại sau"})
                        end
                    end)
                end
            end
        })
    else
        self.mLikeBtn = ui.newSprite("phb_8.png")
    end
    self.mLikeBtn:setPosition(cc.p(1040, 528))
    self.mLikeBtn:setScale(0.85)
    node:addChild(self.mLikeBtn)

    local liked = self.mViewId and tonumber(self.mProfile and self.mProfile.Liked) == 1
    if liked then
        self.mLikeBtn:setOpacity(140)
    end

    self.mLikeLab = newText(node, tostring(praiseNum), 1074, 528, 22, cc.c3b(240, 240, 250), true)

    local darkCard2 = newCard(node, 896, self.mViewId and 372 or 334, 440, 112)
    darkCard2:setOpacity(225)

    local ranks = (self.mProfile and self.mProfile.Ranks) or nil
    local rankSlotsX = {750, 896, 1042}
    if not ranks then
        local noRankLabel = newText(node, "Đang xem xếp hạng...", 896, self.mViewId and 372 or 334, 18, cc.c3b(150, 200, 255), false)
        noRankLabel:setAnchorPoint(cc.p(0.5, 0.5))
    else
        local rankEntries = {
            {name = "Liên Server", data = ranks.Inter, type = "inter"},
            {name = "Quyết Đấu", data = ranks.Pvp, type = "other", icon = "icon_duel.png"},
            {name = "Võ Đấu", data = ranks.Gddh, type = "other", icon = "icon_martial.png"},
        }
        for k = 1, 3 do
            local info = rankEntries[k]
            local tx = rankSlotsX[k]
            local entryData = info.data or {}
            local played = tonumber(entryData.Played) == 1
            local rankNum = tonumber(entryData.Rank) or 0

            if info.type == "inter" then
                local dan = tonumber(entryData.Dan) or 1
                if dan == 100 then
                    dan = 8
                elseif dan > 20 then
                    dan = dan - 20
                end
                if dan < 1 then dan = 1 end
                if dan > 8 then dan = 8 end

                local danImg = string.format("kfpw_%d.png", dan)
                local danSpr = cc.Sprite:create(danImg)
                if danSpr then
                    local s = 88 / danSpr:getContentSize().height
                    danSpr:setScale(s)
                    danSpr:setPosition(cc.p(tx, self.mViewId and 396 or 358))
                    node:addChild(danSpr)
                    if not played then
                        danSpr:setOpacity(110)
                    end
                end
            else
                local rankImg = info.icon
                local rankSpr = cc.Sprite:create(rankImg)
                if rankSpr then
                    rankSpr:setScale(54 / rankSpr:getContentSize().height)
                    rankSpr:setPosition(cc.p(tx, self.mViewId and 396 or 358))
                    node:addChild(rankSpr)
                    if not played then
                        rankSpr:setOpacity(110)
                    end
                end
            end

            local rankTextStr = ""
            local rankColor = cc.c3b(255, 222, 110)
            if played and rankNum > 0 then
                if rankNum <= 10 then
                    rankTextStr = string.format("TOP %d", rankNum)
                else
                    rankTextStr = string.format("Hạng %d", rankNum)
                end
            else
                rankTextStr = "Chưa đấu"
                rankColor = cc.c3b(170, 175, 200)
            end

            -- Xử lý hiển thị bậc giải đấu liên server và tên/hạng
            local mainTitleText = rankTextStr
            local mainTitleSize = 18
            local subNameText = info.name

            if info.type == "inter" and entryData and entryData.TierName and played then
                mainTitleText = entryData.TierName
                mainTitleSize = 17
                if rankNum > 0 then
                    subNameText = info.name .. " | " .. rankTextStr
                end
            end

            local rankLab = newText(node, mainTitleText, tx, self.mViewId and 356 or 318, mainTitleSize, rankColor, true)
            rankLab:setAnchorPoint(cc.p(0.5, 0.5))

            local nameLab = newText(node, subNameText, tx, self.mViewId and 335 or 297, 15, cc.c3b(240, 240, 250), false)
            nameLab:setAnchorPoint(cc.p(0.5, 0.5))
        end
    end

    local darkCard3 = newCard(node, 896, self.mViewId and 268 or 186, 440, self.mViewId and 84 or 168)
    darkCard3:setOpacity(225)

    local serverName = tostring((self:getShownServerInfo() or {}).ServerName or "")
    newText(node, "{96C8FF}Máy chủ: {F0F0FA}" .. serverName, 702, self.mViewId and 292 or 244, 17, cc.c3b(240, 240, 250), false)

    if self.mViewId then
        newText(node, "{96C8FF}Chiến Lực: {F0F0FA}" .. NumberToBigUnit(p.FAP or 0), 962, 292, 17, cc.c3b(240, 240, 250), false)
        local favModel = HeroModel.items[tonumber(self.mProfile and self.mProfile.FavHeroModelId) or 0]
        local favHeroName = favModel and self:getShownHeroName(favModel.ID) or "chưa chọn"
        newText(node, "{96C8FF}Tướng yêu thích: {F0F0FA}" .. favHeroName, 702, 258, 17, cc.c3b(240, 240, 250), false)
        return
    end

    local monthCardDays = tonumber(p.MonthCardExpireTime) or 0
    local monthCardText = "{96C8FF}Thẻ Tháng: {F0F0FA}chưa có"
    if monthCardDays > 0 then
        monthCardText = string.format("{96C8FF}Thẻ Tháng: %scòn %d ngày", monthCardDays <= 3 and "{FF9A3C}" or "{F0F0FA}", monthCardDays)
    end
    newText(node, monthCardText, 962, 244, 17, cc.c3b(240, 240, 250), false)

    local textList = {
        string.format(TR("体力: %d/%d"), 0, 0),
        string.format(TR("体力恢复时间: %02d:%02d:%02d"), 0, 0, 0),
        string.format(TR("体力回满时间: %02d:%02d:%02d"), 0, 0, 0),
        string.format(TR("耐力: %d/%d"), 0, 0),
        string.format(TR("耐力恢复时间: %02d:%02d:%02d"), 0, 0, 0),
        string.format(TR("耐力回满时间: %02d:%02d:%02d"), 0, 0, 0),
    }
    local PositionList = {
        cc.p(702, 204), cc.p(702, 174), cc.p(702, 146),
        cc.p(920, 204), cc.p(920, 174), cc.p(920, 146)
    }
    self.refeshLableList = {}

    for i, v in pairs(textList) do
        local lable = ui.newLabel({
            text = v,
            font = _FONT_DEFAULT,
            size = 15,
            color = cc.c3b(240, 240, 250)
        })
        lable:setAnchorPoint(cc.p(0, 0.5))
        lable:setPosition(PositionList[i])
        node:addChild(lable)
        table.insert(self.refeshLableList, lable)
    end

    self.refeshLableList[1]:scheduleUpdateWithPriorityLua(function()
        if tolua.isnull(self) or not self.refeshLableList then return end
        local roleInforData = NetworkResData:getPlayerInfo() or {}
        if not roleInforData.VIT or not roleInforData.STA then return end

        self.refeshLableList[1]:setString(string.format(TR("体力: %d/%d"), roleInforData.VIT, VitConfig.items[1].maxNum))
        self.refeshLableList[4]:setString(string.format(TR("耐力: %d/%d"), roleInforData.STA, roleInforData.STAMaxNum or 100))

        local serverTime = NetworkResData:getCurrentTime()
        local STAtime = (roleInforData.STANextRecoverTime or serverTime) - serverTime
        local VITtime = (roleInforData.VITNextRecoverTime or serverTime) - serverTime

        if roleInforData.VIT >= VitConfig.items[1].maxNum then
            self.refeshLableList[2]:setString(TR("体力已满!"))
            self.refeshLableList[2]:setPositionX(702)
            self.refeshLableList[3]:setString("")
        else
            self.refeshLableList[2]:setPositionX(702)
            local h, m, s = getDateFromSeconds(VITtime, true)
            local h2, m2, s2 = getDateFromSeconds(VITtime + (VitConfig.items[1].maxNum - roleInforData.VIT - 1) * VitConfig.items[1].recoverCD, true)
            self.refeshLableList[2]:setString(string.format(TR("体力恢复时间: %02d:%02d:%02d"), h, m, s))
            self.refeshLableList[3]:setString(string.format(TR("体力回满时间: %02d:%02d:%02d"), h2, m2, s2))
        end

        local staMax = roleInforData.STAMaxNum or 100
        if roleInforData.STA >= staMax then
            self.refeshLableList[5]:setString(TR("耐力已满!"))
            self.refeshLableList[5]:setPositionX(920)
            self.refeshLableList[6]:setString("")
        else
            self.refeshLableList[5]:setPositionX(920)
            local h, m, s = getDateFromSeconds(STAtime, true)
            local h2, m2, s2 = getDateFromSeconds(STAtime + (staMax - roleInforData.STA - 1) * StaConfig.items[1].recoverCD, true)
            self.refeshLableList[5]:setString(string.format(TR("耐力恢复时间: %02d:%02d:%02d"), h, m, s))
            self.refeshLableList[6]:setString(string.format(TR("耐力回满时间: %02d:%02d:%02d"), h2, m2, s2))
        end
    end, 0)

    local moneyList = {
        {"db_1111.png", p.Diamond},
        {"db_1112.png", p.Gold},
        {"db_1117.png", p.HeroEXP},
    }
    local moneyPositionsX = {702, 832, 962}
    for i, money in ipairs(moneyList) do
        local moneyLabel = ui.newLabel({
            text = string.format("{%s} %s", money[1], NumberToBigUnit(money[2] or 0)),
            font = _FONT_DEFAULT,
            size = 19,
            color = cc.c3b(240, 240, 250)
        })
        moneyLabel:setAnchorPoint(cc.p(0, 0.5))
        moneyLabel:setPosition(cc.p(moneyPositionsX[i], 422))
        node:addChild(moneyLabel)
    end
end

function RoleInforLayer:buildTeamTab(node)
    local p = self:getShownPlayer()
    newCard(node, 896, 292, 440, 536)
    local titleLabel = ui.newLabel({
        text = TR("ĐỘI HÌNH RA TRẬN"),
        size = 22,
        font = _FONT_PANGWA,
        color = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    titleLabel:setPosition(cc.p(896, 534))
    node:addChild(titleLabel)

    local formationInfo = self.mViewId and {SlotInfos = p.Team or {}} or (NetworkResData:getFormationInfo() or {})
    local slots = formationInfo.SlotInfos or {}

    local xs = {756, 896, 1036}
    local ys = {452, 302}

    for i = 1, 6 do
        local row = math.floor((i - 1) / 3) + 1
        local col = ((i - 1) % 3) + 1
        local posX = xs[col]
        local posY = ys[row]

        local slotData = slots[i]
        local modelId = slotData and tonumber(slotData.HeroModelId) or 0

        if modelId and modelId > 0 then
            local cardNode = createCardNode({
                resourceTypeSub = ResourcetypeSub.eHero,
                modelId = modelId,
                cardShowAttrs = {CardShowAttr.eBorder},
                fashionModelId = p.FashionModelId
            })
            cardNode:setPosition(cc.p(posX, posY))
            node:addChild(cardNode)

            local heroName = ""
            if HeroModel.items[modelId] then
                heroName = self:getShownHeroName(modelId)
            end
            local nameLabel = newText(node, heroName, posX, posY - 62, 16, cc.c3b(240, 240, 250), false)
            nameLabel:setAnchorPoint(cc.p(0.5, 0.5))

            local heroInst = not self.mViewId and slotData.HeroId and NetworkResData:getHero(slotData.HeroId) or nil
            local lvStr = ""
            local lvVal = self.mViewId and tonumber(slotData.Lv) or (heroInst and heroInst.Lv)
            if lvVal then
                lvStr = string.format(TR("Cấp %d"), lvVal)
            end
            local lvLabel = newText(node, lvStr, posX, posY - 82, 15, cc.c3b(150, 200, 255), false)
            lvLabel:setAnchorPoint(cc.p(0.5, 0.5))
        else
            local bgSprite = cc.Sprite:create("c_4.png")
            bgSprite:setPosition(cc.p(posX, posY))
            node:addChild(bgSprite)

            local emptyLabel = newText(node, TR("Trống"), posX, posY - 62, 16, cc.c3b(240, 240, 250), false)
            emptyLabel:setAnchorPoint(cc.p(0.5, 0.5))
        end
    end

    local btn = ui.newButton({
        normalImage = "phb_4.png",
        clickAction = function()
            if tolua.isnull(self) then return end
            LoadingWait:begin(self)
            HttpRequest("LeaderBoard", "Formation", {1, 1, tostring(p.PlayerId), "server"}, function(retVal)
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
                    display.getRunningScene():addChild(tempLayer, 1000)
                    tempLayer:setPosition(cc.p(0, 0))
                end
            end)
        end
    })
    btn:setPosition(cc.p(896, 122))
    node:addChild(btn)
end

-- Những món người này đã thích, lưới 3 cột vuốt dọc
function RoleInforLayer:buildFavTab(node)
    local Favorite = require("Common.Favorite")
    local FavoriteLayer = require("System.FavoriteLayer")
    newCard(node, 896, 292, 440, 536)

    Favorite:load(function()
        if tolua.isnull(self) or tolua.isnull(node) then return end
        local ids = {}
        local src
        if self.mViewId then
            src = (self.mProfile and self.mProfile.Favorites) or {}
        else
            src = Favorite.mList or {}
        end
        for _, v in ipairs(src) do
            local id = tonumber(v)
            if id and FavoriteLayer.modelOf(id) then
                table.insert(ids, id)
            end
        end

        local title = self.mViewId and string.format("YÊU THÍCH (%d)", #ids)
            or string.format("YÊU THÍCH %d/%d", #ids, tonumber(Favorite.mMax) or 30)
        local titleLabel = ui.newLabel({
            text = title,
            size = 22,
            font = _FONT_PANGWA,
            color = cc.c3b(255, 222, 110),
            needOutLine = true,
        })
        titleLabel:setPosition(cc.p(896, 534))
        node:addChild(titleLabel)

        if #ids == 0 then
            local emptyLabel = ui.newLabel({
                text = self.mViewId and "Chưa thích món nào."
                    or "Chưa thích món nào. Vào Yêu Thích ngoài sảnh rồi bấm hình trái tim để thêm.",
                size = 20,
                color = cc.c3b(200, 200, 210),
                needOutLine = true,
                dimensions = cc.size(380, 0),
                align = ui.TEXT_ALIGN_CENTER,
            })
            emptyLabel:setPosition(cc.p(896, 300))
            node:addChild(emptyLabel)
            return
        end

        local viewW, viewH = 420, 484
        local rowH = 140
        local rows = math.floor((#ids + 2) / 3)
        local innerH = math.max(viewH, rows * rowH + 10)

        local scroll = ccui.ScrollView:create()
        scroll:setDirection(ccui.ScrollViewDir.vertical)
        scroll:setContentSize(cc.size(viewW, viewH))
        scroll:setInnerContainerSize(cc.size(viewW, innerH))
        scroll:setPosition(cc.p(686, 30))
        scroll:setBounceEnabled(true)
        if scroll.setScrollBarEnabled then
            scroll:setScrollBarEnabled(false)
        end
        node:addChild(scroll)

        for i, id in ipairs(ids) do
            local row = FavoriteLayer.modelOf(id)
            local col = ((i - 1) % 3) + 1
            local line = math.floor((i - 1) / 3) + 1
            local x = 70 + (col - 1) * 140
            local y = innerH - 84 - (line - 1) * rowH

            local card = createCardNode({
                resourceTypeSub = math.floor(id / 10000),
                modelId         = id,
                cardShowAttrs   = { CardShowAttr.eBorder },
                isTouch         = true,
                callFunc        = function()
                    if tolua.isnull(self) then return end
                    FavoriteLayer.showInfo(id, self)
                end
            })
            card:setPosition(cc.p(x, y + 34))
            card:setScale(0.82)
            scroll:addChild(card)

            local nameLabel = ui.newLabel({
                text        = FavoriteLayer.cutName(row.name, 13),
                size        = 17,
                color       = FavoriteLayer.nameColorOf(row),
                needOutLine = true,
            })
            nameLabel:setPosition(cc.p(x, y - 16))
            scroll:addChild(nameLabel)

            Favorite:addHeart(scroll, id, x, y - 44, { scale = 0.85 })
        end
        scroll:getInnerContainer():setPositionY(viewH - innerH)
    end)
end

function RoleInforLayer:buildFightTab(node)
    newCard(node, 896, 292, 440, 536)
    local titleLabel = ui.newLabel({
        text = TR("LỊCH SỬ ĐẤU"),
        size = 22,
        font = _FONT_PANGWA,
        color = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    titleLabel:setPosition(cc.p(896, 534))
    node:addChild(titleLabel)

    local fights = (self.mProfile and self.mProfile.Fights) or {}
    local win = 0
    for _, f in ipairs(fights) do
        if tonumber(f.Win) == 1 then
            win = win + 1
        end
    end

    local headerLabel = ui.newLabel({
        text = string.format(TR("{96C8FF}%d trận gần nhất:  {90FFB0}thắng %d  {FF9090}thua %d"), #fights, win, #fights - win),
        size = 17,
        font = _FONT_DEFAULT,
    })
    headerLabel:setAnchorPoint(cc.p(0.5, 0.5))
    headerLabel:setPosition(cc.p(896, 502))
    node:addChild(headerLabel)

    if #fights == 0 then
        local emptyLabel = newText(node, TR("Chưa có trận nào.\nCác trận Quyết Đấu, Võ Đấu và PvP Liên Server\ntừ bây giờ sẽ được lưu ở đây."), 896, 300, 19, cc.c3b(240, 240, 250), false)
        emptyLabel:setAnchorPoint(cc.p(0.5, 0.5))
        if emptyLabel.setHorizontalAlignment then emptyLabel:setHorizontalAlignment(ui.TEXT_ALIGN_CENTER) end
    else
        local listView = ccui.ListView:create()
        listView:setDirection(ccui.ScrollViewDir.vertical)
        listView:setTouchEnabled(true)
        listView:setBounceEnabled(true)
        listView:setContentSize(cc.size(420, 440))
        listView:setPosition(cc.p(686, 38))
        listView:setItemsMargin(6)
        node:addChild(listView)

        local nowTime = (self.mProfile and self.mProfile.Now) or NetworkResData:getCurrentTime()

        for _, f in ipairs(fights) do
            local itemLayout = ccui.Layout:create()
            itemLayout:setContentSize(cc.size(420, 116))

            local bg = newCard(itemLayout, 210, 58, 416, 112)

            local isWin = tonumber(f.Win) == 1
            local resLabel = newText(itemLayout, isWin and TR("THẮNG") or TR("THUA"), 16, 88, 20, isWin and cc.c3b(144, 255, 176) or cc.c3b(255, 144, 144), true)
            resLabel:setAnchorPoint(cc.p(0, 0.5))

            local modeStr = tostring(f.Mode or "")
            local fap = tonumber(f.FoeFap) or 0
            if fap > 0 then
                modeStr = modeStr .. "  |  LC " .. NumberToBigUnit(fap)
            end

            local foeName = tostring(f.Foe or "")
            local foeLabel = newText(itemLayout, foeName, 110, 90, 18, cc.c3b(240, 240, 250), false)
            foeLabel:setAnchorPoint(cc.p(0, 0.5))
            if type(fitLabelText) == "function" then
                fitLabelText(foeLabel, foeName, 170)
            end

            local modeLabel = newText(itemLayout, modeStr, 110, 66, 14, cc.c3b(150, 200, 255), false)
            modeLabel:setAnchorPoint(cc.p(0, 0.5))

            local ts = tonumber(f.Ts) or nowTime
            local timeStr = os.date("!%d/%m/%Y %H:%M", ts + 7 * 3600)

            local timeLabel = newText(itemLayout, timeStr, 402, 92, 14, cc.c3b(240, 240, 250), false)
            timeLabel:setAnchorPoint(cc.p(1, 0.5))

            if (tonumber(f.R) or 0) > 0 then
                local numStr = string.format("{FFE08A}%d hiệp{FFFFFF}   Ta {90FFB0}%s{FFFFFF}   Địch {FF9090}%s", f.R, NumberToBigUnit(f.D or 0), NumberToBigUnit(f.E or 0))
                local numLabel = ui.newLabel({
                    text = numStr,
                    size = 15,
                    font = _FONT_DEFAULT,
                    color = cc.c3b(255, 255, 255),
                })
                numLabel:setAnchorPoint(cc.p(0, 0.5))
                numLabel:setPosition(cc.p(16, 28))
                itemLayout:addChild(numLabel)
            else
                local numLabel = newText(itemLayout, TR("Chưa có số liệu trận này"), 16, 28, 15, cc.c3b(150, 155, 180), false)
                numLabel:setAnchorPoint(cc.p(0, 0.5))
            end

            if tonumber(f.Dt) == 1 or tonumber(f.Rp) == 1 then
                local btnDetail = ui.newButton({
                    normalImage = "c_7.png",
                    text = TR("Chi Tiết"),
                    fontSize = 26,
                    position = cc.p(346, 42),
                    clickAction = function()
                        self:openFight(f)
                    end,
                })
                btnDetail:setScale(0.8)
                itemLayout:addChild(btnDetail)
            end

            listView:pushBackCustomItem(itemLayout)
        end
    end
end

-- Bảng Chi Tiết của một trận trong lịch sử: số liệu từng tướng, từng hiệp, xem lại và gửi chat
function RoleInforLayer:openFight(f)
    if tonumber(f.Dt) ~= 1 then
        local box
        box = require("Common.MessageBoxLayer").new({
            bgImage = "c_43.png",
            title = "Chi Tiết",
            content = "Trận này chưa có số liệu từng tướng.\nXem lại trận một lần là có đủ.",
            leftBtnTitle = TR("取消"),
            rightBtnTitle = TR("Xem Lại"),
            leftBtnCallback = function()
                box:removeFromParent()
            end,
            rightBtnCallback = function()
                box:removeFromParent()
                RoleInforLayer.playReplay(f.K, f)
            end
        })
        display.getRunningScene():addChild(box, 1100)
        return
    end
    LoadingWait:begin()
    HttpRequest("Profile", "GetFightDetail", {f.K}, function(ret)
        LoadingWait:ends()
        local stats = ret and ret.Status == 0 and ret.Value and require("ComBattle.BattleStatsLayer").unpackStats(ret.Value.Detail)
        if not stats then
            ui.showFlashView({text = (ret and ret.Message) or "Trận này không còn lưu số liệu"})
            return
        end
        RoleInforLayer.showFightDetail(f, stats)
    end)
end

function RoleInforLayer.showFightDetail(f, stats, parent)
    local layer
    local buttons = {}
    if f.again then
        buttons[1] = {
            text = "Xem Lại Trận",
            action = function()
                layer:removeFromParent()
                f.again()
            end
        }
    end
    if tonumber(f.Rp) == 1 then
        buttons[1] = { text = "Xem Lại Trận", action = function()
            layer:removeFromParent()
            RoleInforLayer.playReplay(f.K, f)
        end }
        buttons[2] = { text = "Gửi Chat", action = function()
            RoleInforLayer.shareFight(f)
        end }
    end
    local text = tostring(f.Mode or "")
    if tonumber(f.Ts) then
        text = os.date("!%d/%m/%Y %H:%M", tonumber(f.Ts) + 7 * 3600) .. "  ·  " .. text
    end
    if f.watched then
        text = text .. "  ·  " .. (tonumber(f.Win) == 1 and f.Ally .. " thắng " .. tostring(f.Foe) or tostring(f.Foe) .. " thắng " .. f.Ally)
    end
    local fap = tonumber(f.FoeFap) or 0
    if fap > 0 then
        text = text .. "  ·  LC đối thủ " .. NumberToBigUnit(fap)
    end
    -- Thiết lập trạng thái thắng thua tuỳ theo trận đấu thông thường hay trận xem từ chat
    local isWin = nil
    if not f.watched then isWin = tonumber(f.Win) == 1 end
    layer = require("ComBattle.BattleStatsLayer").new({
        stats = stats,
        isWin = isWin,
        allyName = f.Ally,
        enemyName = f.Foe,
        footer = { text = text, buttons = buttons },
    })
    local host = parent or display.getRunningScene()
    host:addChild(layer, 1000)
end

-- Diễn lại một trận từ dữ liệu máy chủ đã lưu. id là số trận trong lịch sử của mình, hoặc mã "TR..." lấy từ chat.
-- fight: dòng lịch sử đang xem, có thì xem xong quay về Lịch Sử Đấu và mở lại bảng Chi Tiết.
function RoleInforLayer.playReplay(id, fight)
    LoadingWait:begin()
    HttpRequest("Profile", "GetReplay", {id}, function(ret)
        LoadingWait:ends()
        if not ret or ret.Status ~= 0 or not ret.Value or not ret.Value.FightInfo then
            ui.showFlashView({
                text = (ret and ret.Message) or TR("Trận này không còn lưu để xem lại")
            })
            return
        end
        local display0 = getBattleDisplayInfo(BattleType.eCheckBattle)
        require("ComBattle.BattleEntry"):startBattle({
            data = ret.Value.FightInfo,
            skip = display0.skip,
            tuoguan = display0.tuoguan,
            skill = display0.skill,
            mapId = ConfigFunc:getBattleNodeBgList(),
            callback = function()
                local stats = BattleData:getLastBattleStats()
                -- Bản exe/apk huỷ màn cũ khi vào trận nên ở đây phải dựng màn mới
                local scene = require("Home.HomeScene").new()
                game.replaceScene(scene, "CCtransitionCrossFade", 0.1)
                if fight then
                    -- Trận chưa có số liệu (bản cũ hoặc thoát giữa trận): xem lại xong thì gửi bù cho máy chủ lưu
                    if stats and tonumber(fight.Dt) ~= 1 then
                        local function sum(side)
                            local total = 0
                            for _, e in pairs(side or {}) do
                                total = total + (tonumber(e.dmg) or 0)
                            end
                            return math.floor(total)
                        end
                        HttpRequest("Profile", "FightDone", {fight.K, tonumber(stats.rounds) or 0, sum(stats.ally), sum(stats.enemy), cjson.encode(require("ComBattle.BattleStatsLayer").packStats(stats) or {})}, function() end)
                    end
                    scene:addChild(require("Home.RoleInforLayer").new(function()
                        if not tolua.isnull(scene) then
                            scene:refreshPage()
                        end
                    end, nil, true), 100) -- trên khung chat của sảnh
                    if stats then
                        RoleInforLayer.showFightDetail(fight, stats, scene)
                    end
                elseif stats then
                    -- Trận xem từ chat: xong thì hiện số liệu từng tướng
                    RoleInforLayer.showFightDetail({ watched = true, Mode = ret.Value.Mode, Ally = (ret.Value.Ally or "") ~= "" and ret.Value.Ally or "Người gửi", Foe = ret.Value.Foe, Win = ret.Value.Win, again = function() RoleInforLayer.playReplay(id) end }, stats, scene)
                end
            end
        })
    end)
end

-- Chia sẻ trận đấu lên kênh chat
function RoleInforLayer.shareFight(f)
    if NetworkResData:getPlayerInfo().IfDisableSendMsg then
        ui.showFlashView({text = TR("你被禁止发送信息")})
        return
    end
    local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eChat)
    if not isOpen then
        ui.showFlashView({text = retInfo.openMessage})
        return
    end
    local ChatMng = ChatMng or require("Chat.ChatMng")
    if not ChatMng:isConnected() then
        ui.showFlashView({text = TR("网络未连接")})
        return
    end
    local box
    box = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = "Gửi trận đấu",
        content = "Gửi trận này lên kênh Thế Giới\nđể mọi người bấm vào xem?",
        leftBtnTitle = TR("取消"),
        rightBtnTitle = TR("确定"),
        leftBtnCallback = function()
            box:removeFromParent()
        end,
        rightBtnCallback = function()
            box:removeFromParent()
            HttpRequest("Profile", "ShareFight", {f.K}, function(ret)
                if ret and ret.Status == 0 and ret.Value and ret.Value.Text then
                    ChatMng:sendMessage(ChatMng.CHANNEL_TYPE_WORLD, ret.Value.Text)
                    ui.showFlashView({text = "Đã gửi lên kênh Thế Giới"})
                else
                    ui.showFlashView({text = (ret and ret.Message) or "Chưa gửi được trận này"})
                end
            end)
        end
    })
    display.getRunningScene():addChild(box, 1100)
end

-- Thẻ Danh Hiệu cũ, dùng tới hết 31/12/2026
function RoleInforLayer:buildTitleTabOld(node)
    newCard(node, 896, 292, 440, 536)
    local titleLabel = ui.newLabel({
        text = TR("DANH HIỆU"),
        size = 22,
        font = _FONT_PANGWA,
        color = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    titleLabel:setPosition(cc.p(896, 534))
    node:addChild(titleLabel)

    local headerLabel = newText(node, TR("Theo Bảng Xếp Hạng máy chủ"), 896, 504, 16, cc.c3b(240, 240, 250), false)
    headerLabel:setAnchorPoint(cc.p(0.5, 0.5))

    local titles = (self.mProfile and self.mProfile.Titles) or {}

    if #titles == 0 then
        local emptyLabel = newText(node, TR("Chưa có dữ liệu xếp hạng."), 896, 292, 19, cc.c3b(240, 240, 250), false)
        emptyLabel:setAnchorPoint(cc.p(0.5, 0.5))
    else
        local xs = {756, 896, 1036}
        local ys = {424, 424 - 132, 424 - 264}

        for i, title in ipairs(titles) do
            local colIdx = ((i - 1) % 3) + 1
            local rowIdx = math.floor((i - 1) / 3) + 1
            local x = xs[colIdx]
            local y = ys[rowIdx]

            newCard(node, x, y, 132, 122)

            local rank = tonumber(title.Rank) or i
            local cupScale = (rank >= 1 and rank <= 3) and 0.4 or 0.6
            local cupImg = (rank >= 1 and rank <= 3) and string.format("rank_%d.png", rank) or "syzb_19.png"
            local cupSprite = cc.Sprite:create(cupImg)
            cupSprite:setPosition(cc.p(x, y + 26))
            cupSprite:setScale(cupScale)
            node:addChild(cupSprite)

            local rankStr = (rank <= 10) and string.format(TR("TOP %d"), rank) or string.format(TR("Hạng %d"), rank)
            local rankLabel = newText(node, rankStr, x, y - 14, 18, cc.c3b(255, 222, 110), true)
            rankLabel:setAnchorPoint(cc.p(0.5, 0.5))

            local nameLabel = newText(node, tostring(title.Name or ""), x, y - 40, 14, cc.c3b(240, 240, 250), false)
            nameLabel:setAnchorPoint(cc.p(0.5, 0.5))
        end
    end
end

-- Mỗi bảng xếp hạng một hình riêng, dùng chung hình với huy hiệu
local TITLE_ICON = {[1] = 2, [2] = 1, [4] = 17, [6] = 22, [7] = 3, [8] = 4, [10] = 12}

function RoleInforLayer:buildTitleTab(node)
    if not ShopNewIsOn() then return self:buildTitleTabOld(node) end
    newCard(node, 896, 292, 440, 536)
    local titleLabel = ui.newLabel({
        text = TR("DANH HIỆU"),
        size = 22,
        font = _FONT_PANGWA,
        color = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    titleLabel:setPosition(cc.p(896, 534))
    node:addChild(titleLabel)

    local headerLabel = newText(node, TR("Theo Bảng Xếp Hạng máy chủ"), 896, 504, 16, cc.c3b(240, 240, 250), false)
    headerLabel:setAnchorPoint(cc.p(0.5, 0.5))

    local titles = (self.mProfile and self.mProfile.Titles) or {}

    if #titles == 0 then
        local emptyLabel = newText(node, TR("Chưa có dữ liệu xếp hạng."), 896, 292, 19, cc.c3b(240, 240, 250), false)
        emptyLabel:setAnchorPoint(cc.p(0.5, 0.5))
    else
        local xs = {756, 896, 1036}
        local ys = {424, 424 - 132, 424 - 264}

        for i, title in ipairs(titles) do
            local colIdx = ((i - 1) % 3) + 1
            local rowIdx = math.floor((i - 1) / 3) + 1
            local x = xs[colIdx]
            local y = ys[rowIdx]

            newCard(node, x, y, 132, 122)

            local rank = tonumber(title.Rank) or i
            local icon = TITLE_ICON[tonumber(title.Type)]
            local cupImg = icon and string.format("ach_ic_%d.png", icon) or "syzb_19.png"
            local cupSprite = cc.Sprite:create(cupImg)
            cupSprite:setPosition(cc.p(x, y + 24))
            cupSprite:setScaleX(0.6 / viewStretch())
            cupSprite:setScaleY(0.6)
            node:addChild(cupSprite)

            if rank >= 1 and rank <= 3 then
                local smallRankSprite = cc.Sprite:create(string.format("rank_%d.png", rank))
                smallRankSprite:setPosition(cc.p(x - 38, y + 32))
                smallRankSprite:setScaleX(0.2 / viewStretch())
                smallRankSprite:setScaleY(0.2)
                node:addChild(smallRankSprite)
            end

            local nameLabel = newText(node, tostring(title.Name or ""), x, y - 19, 16, cc.c3b(255, 222, 110), true)
            nameLabel:setAnchorPoint(cc.p(0.5, 0.5))

            local rankStr = (rank <= 10) and string.format(TR("TOP %d"), rank) or string.format(TR("Hạng %d"), rank)
            local rankColor
            if rank == 1 then
                rankColor = cc.c3b(255, 222, 110)
            elseif rank == 2 then
                rankColor = cc.c3b(215, 228, 245)
            elseif rank == 3 then
                rankColor = cc.c3b(255, 180, 120)
            elseif rank >= 4 and rank <= 10 then
                rankColor = cc.c3b(150, 200, 255)
            else
                rankColor = cc.c3b(240, 240, 250)
            end

            local rankLabel = newText(node, rankStr, x, y - 41, 15, rankColor, false)
            rankLabel:setAnchorPoint(cc.p(0.5, 0.5))
        end
    end
end

function RoleInforLayer:buildAchTab(node)
    newCard(node, 896, 292, 440, 536)
    local titleLabel = ui.newLabel({
        text = TR("THÀNH TÍCH"),
        size = 22,
        font = _FONT_PANGWA,
        color = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    titleLabel:setPosition(cc.p(896, 534))
    node:addChild(titleLabel)

    local achievements = (self.mProfile and self.mProfile.Achievements) or {}

    if self.mAchId then
        local foundItem = nil
        for _, item in ipairs(achievements) do
            if item.Id == self.mAchId then
                foundItem = item
                break
            end
        end
        if foundItem then
            self:buildAchDetail(node, foundItem)
            return
        end
    end

    local totalTier = 0
    for _, item in ipairs(achievements) do
        totalTier = totalTier + (tonumber(item.Tier) or 0)
    end
    local totalItems = #achievements
    local maxPossibleY = 3 * totalItems

    local headerStr = string.format("Đã đạt %d/%d huy hiệu  |  chạm để xem", totalTier, maxPossibleY)
    local headerLabel = newText(node, headerStr, 896, 504, 16, cc.c3b(240, 240, 250), false)
    headerLabel:setAnchorPoint(cc.p(0.5, 0.5))

    if totalItems == 0 then
        local emptyLabel = newText(node, TR("Chưa có dữ liệu thành tích."), 896, 292, 19, cc.c3b(240, 240, 250), false)
        emptyLabel:setAnchorPoint(cc.p(0.5, 0.5))
    else
        local pages = math.max(1, math.ceil(totalItems / 12))
        local page = tonumber(self.mAchPage) or 1
        if page < 1 then page = 1 elseif page > pages then page = pages end
        self.mAchPage = page

        local startIndex = (page - 1) * 12 + 1
        local endIndex = page * 12

        local xs = {756, 896, 1036}
        for idx = startIndex, math.min(endIndex, totalItems) do
            local item = achievements[idx]
            local internalIdx = idx - startIndex + 1
            local colIdx = ((internalIdx - 1) % 3) + 1
            local rowIdx = math.floor((internalIdx - 1) / 3) + 1
            local x = xs[colIdx]
            local y = 430 - (rowIdx - 1) * 114

            newCard(node, x, y, 134, 110)
            newMedal(node, item, x, y + 22, 58)

            local nameLabel = newText(node, tostring(item.Name or ""), x, y - 20, 15, cc.c3b(240, 240, 250), false)
            nameLabel:setAnchorPoint(cc.p(0.5, 0.5))

            local tier = tonumber(item.Tier) or 0
            local progText = ""
            local progColor = cc.c3b(150, 200, 255)
            if tier < 3 then
                local val = NumberToBigUnit(item.Value or 0)
                local goals = item.Goals or {0, 0, 0}
                local goal = NumberToBigUnit(goals[tier + 1] or 0)
                progText = val .. "/" .. goal
            else
                progText = "Hoàn thành"
                progColor = cc.c3b(144, 255, 176)
            end

            local progLabel = newText(node, progText, x, y - 38, 13, progColor, false)
            progLabel:setAnchorPoint(cc.p(0.5, 0.5))

            local cellLayout = ccui.Layout:create()
            cellLayout:setContentSize(cc.size(134, 110))
            cellLayout:setPosition(x - 67, y - 55)
            cellLayout:setTouchEnabled(true)
            node:addChild(cellLayout)

            cellLayout:addTouchEventListener(function(sender, eventType)
                if eventType == ccui.TouchEventType.ended then
                    if not tolua.isnull(self) then
                        self.mAchId = item.Id
                        self:showTab(self.mTabIndex)
                    end
                end
            end)
        end

        if pages > 1 then
            if page > 1 then
                local prevBtn = ui.newButton({
                    normalImage = "c_59.png",
                    clickAction = function()
                        if tolua.isnull(self) then return end
                        self.mAchPage = self.mAchPage - 1
                        self:showTab(self.mTabIndex)
                    end
                })
                prevBtn:setPosition(cc.p(728, 534))
                prevBtn:setScale(0.55)
                node:addChild(prevBtn)
            end

            if page < pages then
                local nextBtn = ui.newButton({
                    normalImage = "c_29.png",
                    clickAction = function()
                        if tolua.isnull(self) then return end
                        self.mAchPage = self.mAchPage + 1
                        self:showTab(self.mTabIndex)
                    end
                })
                nextBtn:setPosition(cc.p(1064, 534))
                nextBtn:setScale(0.55)
                node:addChild(nextBtn)
            end
        end
    end
end

function RoleInforLayer:buildAchDetail(node, item)
    newMedal(node, item, 896, 430, 130)

    local nameLabel = newText(node, tostring(item.Name or ""), 896, 346, 24, cc.c3b(255, 222, 110), true)
    nameLabel:setAnchorPoint(cc.p(0.5, 0.5))

    local tier = tonumber(item.Tier) or 0
    if tier < 0 then tier = 0 elseif tier > 3 then tier = 3 end
    local tierInfo = ACH_TIER[tier] or {"", cc.c3b(255, 255, 255)}
    local tierLine = newText(node, "Bậc: " .. tierInfo[1], 896, 320, 16, tierInfo[2], false)
    tierLine:setAnchorPoint(cc.p(0.5, 0.5))

    local goals = item.Goals or {0, 0, 0}
    local ys = {280, 238, 196}
    for k = 1, 3 do
        local y = ys[k]
        newCard(node, 896, y, 404, 38)

        local smallItem = {Id = item.Id, Tier = (tier >= k) and k or 0}
        newMedal(node, smallItem, 730, y, 30)

        local descTemplate = tostring(item.Desc or "Đạt cấp %s")
        local goalValStr = NumberToBigUnit(goals[k] or 0)
        local descText = string.format(descTemplate, goalValStr)
        newText(node, descText, 754, y, 17, cc.c3b(240, 240, 250), false)

        local rightText = ""
        local rightColor = cc.c3b(150, 200, 255)
        if tier >= k then
            rightText = "Đã đạt"
            rightColor = cc.c3b(144, 255, 176)
        else
            rightText = NumberToBigUnit(item.Value or 0) .. "/" .. goalValStr
        end

        local rightLabel = newText(node, rightText, 1066, y, 15, rightColor, false)
        rightLabel:setAnchorPoint(cc.p(1, 0.5))
    end

    local btnBack = ui.newButton({
        normalImage = "c_8.png",
        text = "Quay lại",
        clickAction = function()
            if tolua.isnull(self) then return end
            self.mAchId = nil
            self:showTab(self.mTabIndex)
        end,
    })
    btnBack:setScale(0.8)
    btnBack:setPosition(cc.p(896, 120))
    node:addChild(btnBack)
end

-- Chạm huy hiệu của mình: mở màn Thành Tích, đóng lại thì cập nhật huy hiệu trưng bày.
function RoleInforLayer:openAchievement(badgeId)
    local parent = self:getParent()
    if not parent then return end
    parent:addChild(require("OpenActivity.SuccessTargetLayer").new({
        badgeId = badgeId,
        onJumpCallback = function()
            if not tolua.isnull(self) then self:removeFromParent() end
        end,
        onCloseCallback = function()
            if tolua.isnull(self) then return end
            HttpRequest("Profile", "GetInfo", {}, function(ret)
                if tolua.isnull(self) then return end
                if ret and ret.Status == 0 and type(ret.Value) == "table" then
                    self.mProfile = ret.Value
                    self:refreshBadges()
                end
            end)
        end,
    }), self:getLocalZOrder())
end

function RoleInforLayer:refreshBadges()
    if not self.mBadgeHolder or not ShopNewIsOn() then return end
    self.mBadgeHolder:removeAllChildren()

    local profile = self.mProfile or {}
    local badges = profile.Badges or {}
    local achievements = profile.Achievements or {}

    for i, bId in ipairs(badges) do
        if i <= 3 then
            local targetItem = nil
            for _, item in ipairs(achievements) do
                if tonumber(item.Id) == tonumber(bId) then
                    targetItem = item
                    break
                end
            end

            if targetItem then
                local yPos = 392 - (i - 1) * 70
                newMedal(self.mBadgeHolder, targetItem, 636, yPos, 56)

                local touchLayout = ccui.Layout:create()
                touchLayout:setContentSize(cc.size(60, 60))
                touchLayout:setPosition(606, yPos - 30)
                touchLayout:setTouchEnabled(true)
                self.mBadgeHolder:addChild(touchLayout)

                touchLayout:addTouchEventListener(function(sender, eventType)
                    if eventType == ccui.TouchEventType.ended then
                        if tolua.isnull(self) then return end
                        if not self.mViewId then
                            self:openAchievement(targetItem.Id)
                            return
                        end
                        self.mAchId = targetItem.Id
                        local achTabIdx = nil
                        for idx, def in ipairs(self.mTabDefs or {}) do
                            if def[2] == "buildAchTab" then
                                achTabIdx = idx
                                break
                            end
                        end
                        if achTabIdx then
                            self:showTab(achTabIdx)
                        end
                    end
                end)
            end
        end
    end
end

function RoleInforLayer:openHeroPicker(mode)
    local p = NetworkResData:getPlayerInfo() or {}
    if self.mTabNode then
        self.mTabNode:removeFromParentAndCleanup(true)
        self.mTabNode = nil
    end
    self.refeshLableList = nil

    local newTabNode = cc.Node:create()
    self.mBgSprite:addChild(newTabNode, 2)
    self.mTabNode = newTabNode

    newCard(newTabNode, 896, 292, 440, 536)

    local titleText = (mode == "avatar") and TR("Chọn tướng làm ảnh đại diện") or TR("Chọn tướng yêu thích")
    local titleLabel = ui.newLabel({
        text = titleText,
        size = 22,
        font = _FONT_PANGWA,
        color = cc.c3b(255, 222, 110),
        needOutLine = true,
    })
    titleLabel:setPosition(cc.p(896, 534))
    newTabNode:addChild(titleLabel)

    local backBtn = ui.newButton({
        normalImage = "c_7.png",
        text = TR("Trở về"),
        clickAction = function()
            if tolua.isnull(self) then return end
            self:showTab(1)
        end
    })
    backBtn:setPosition(cc.p(896, 54))
    backBtn:setScale(0.8)
    newTabNode:addChild(backBtn)

    local rawIds = {}
    if mode == "avatar" then
        for _, h in pairs(NetworkResData:getInFormationHero(true) or {}) do
            local mId = tonumber(h.HeroModelId)
            if mId then table.insert(rawIds, mId) end
        end
    elseif mode == "fav" then
        for _, h in pairs(NetworkResData:getHeroList() or {}) do
            local mId = tonumber(h.HeroModelId)
            if mId then
                table.insert(rawIds, mId)
            end
        end
    end

    local ids = {}
    local seen = {}
    for _, id in ipairs(rawIds) do
        if not seen[id] then
            seen[id] = true
            table.insert(ids, id)
        end
    end

    table.sort(ids, function(a, b)
        local qA = 0
        local qB = 0
        if HeroModel.items[a] then qA = tonumber(HeroModel.items[a].quality) or 0 end
        if HeroModel.items[b] then qB = tonumber(HeroModel.items[b].quality) or 0 end
        if qA ~= qB then
            return qA > qB
        end
        return a < b
    end)

    local listView = ccui.ListView:create()
    listView:setDirection(ccui.ScrollViewDir.vertical)
    listView:setTouchEnabled(true)
    listView:setBounceEnabled(true)
    listView:setContentSize(cc.size(420, 400))
    listView:setPosition(cc.p(686, 84))
    listView:setItemsMargin(6)
    newTabNode:addChild(listView)

    local rowsCount = math.ceil(#ids / 4)
    for r = 1, rowsCount do
        local layout = ccui.Layout:create()
        layout:setContentSize(cc.size(420, 116))

        for c = 1, 4 do
            local idx = (r - 1) * 4 + c
            if idx <= #ids then
                local id = ids[idx]
                local posX = 55 + (c - 1) * 104

                local cardNode = createCardNode({
                    resourceTypeSub = ResourcetypeSub.eHero,
                    modelId = id,
                    cardShowAttrs = {CardShowAttr.eBorder},
                    isTouch = true,
                    callFunc = function()
                        if tolua.isnull(self) then return end
                        if mode == "avatar" then
                            LoadingWait:begin(self)
                            HttpRequest("Player", "AlterPlayerHeadId", {id}, function(event)
                                LoadingWait:ends()
                                if tolua.isnull(self) then return end
                                if event and event.Status == 0 then
                                    NetworkResData:updateHeadImageId(id)
                                    if self.mAlterCallBack then
                                        self.mAlterCallBack()
                                    end
                                    if tolua.isnull(self) then return end
                                    self:refreshShowcase()
                                    ui.showFlashView({parent = self, text = TR("Đã đổi ảnh đại diện!")})
                                    self:showTab(1)
                                else
                                    if event and event.Message then
                                        ui.showFlashView({parent = self, text = event.Message})
                                    end
                                end
                            end)
                        elseif mode == "fav" then
                            LoadingWait:begin(self)
                            HttpRequest("Profile", "SetFavHero", {id}, function(event)
                                LoadingWait:ends()
                                if tolua.isnull(self) then return end
                                if event and event.Status == 0 then
                                    self.mProfile = self.mProfile or {}
                                    self.mProfile.FavHeroModelId = id
                                    self:refreshShowcase()
                                    ui.showFlashView({parent = self, text = TR("Đã chọn tướng yêu thích!")})
                                    self:showTab(1)
                                else
                                    if event and event.Message then
                                        ui.showFlashView({parent = self, text = event.Message})
                                    end
                                end
                            end)
                        end
                    end,
                    fashionModelId = p.FashionModelId
                })
                cardNode:setPosition(cc.p(posX, 68))
                cardNode:setScale(0.9)
                layout:addChild(cardNode)

                local heroName = ""
                if HeroModel.items[id] then
                    heroName = HeroModel.items[id].name or ""
                end
                local nameLabel = newText(layout, heroName, posX, 12, 13, cc.c3b(240, 240, 250), false)
                nameLabel:setAnchorPoint(cc.p(0.5, 0.5))
            end
        end

        listView:pushBackCustomItem(layout)
    end
end

function RoleInforLayer:openIntroEdit()
    local saving = false
    local box = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = "Giới thiệu bản thân",
        closeBtnImage = "",
        DIYUiCallback = function(target, BgSprite, mBgSize)
            local introHint = ui.newLabel({
                text = "Tối đa " .. tostring(INTRO_MAX) .. " ký tự, ai xem hồ sơ cũng đọc được",
                font = _FONT_DEFAULT,
                size = 20,
                color = cc.c3b(96, 54, 24),
            })
            introHint:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.70))
            BgSprite:addChild(introHint)

            local editBox = ui.newEditBox({
                image = "c_71.png",
                multiLines = false,
                size = cc.size(math.min(440, mBgSize.width * 0.84), 44),
                fontSize = 20,
                fontColor = ColorList.ccBlack,
                listener = function() end,
            })
            if editBox.setMaxLength then editBox:setMaxLength(INTRO_MAX) end
            editBox:setPlaceHolder(DEFAULT_INTRO)
            local currentIntro = self.mProfile and self.mProfile.Intro
            if currentIntro and tostring(currentIntro) ~= DEFAULT_INTRO then
                editBox:setText(tostring(currentIntro))
            end
            editBox:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.50))
            BgSprite:addChild(editBox)

            local closeButton = ui.newButton({
                normalImage = "c_15.png",
                position = cc.p(mBgSize.width * 0.91, mBgSize.height * 0.9),
                clickAction = function()
                    target:removeFromParentAndCleanup(true)
                end,
            })
            BgSprite:addChild(closeButton)

            local saveButton = ui.newButton({
                normalImage = "c_7.png",
                position = cc.p(mBgSize.width * 0.5, mBgSize.height * 0.2),
                text = "Lưu",
                clickAction = function()
                    if saving then return end
                    local text = tostring(editBox:getText() or "")
                    local len = string.utf8len(text)
                    if len > INTRO_MAX then
                        ui.showFlashView({parent = target, text = string.format("Tối đa %d ký tự, bạn đang nhập %d", INTRO_MAX, len)})
                        return
                    end
                    saving = true
                    LoadingWait:begin(self)
                    HttpRequest("Profile", "SetIntro", {text}, function(ret)
                        LoadingWait:ends()
                        saving = false
                        if tolua.isnull(self) then return end
                        if ret and ret.Status == 0 and ret.Value then
                            self.mProfile = self.mProfile or {}
                            self.mProfile.Intro = ret.Value.Intro or DEFAULT_INTRO
                            self:refreshShowcase()
                            if not tolua.isnull(target) then
                                target:removeFromParentAndCleanup(true)
                            end
                            ui.showFlashView({parent = self, text = "Đã lưu giới thiệu!"})
                        else
                            ui.showFlashView({
                                parent = not tolua.isnull(target) and target or display.getRunningScene(),
                                text = (ret and ret.Message) or "Chưa lưu được, thử lại sau",
                            })
                        end
                    end)
                end,
            })
            BgSprite:addChild(saveButton)
        end,
    })
    display.getRunningScene():addChild(box, 2000)
end

function RoleInforLayer:openRename()
    self.messageBox = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = TR("修改昵称"),
        closeBtnImage = "",
        DIYUiCallback = function(target, BgSprite, mBgSize)
            local bgKuang = cc.Sprite:create("sy_55.png")
            bgKuang:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.48))
            BgSprite:addChild(bgKuang)

            local lable = ui.newLabel({
                text = TR("随机一个昵称或输入新昵称"),
                font = _FONT_DEFAULT,
                size = 24,
                needShadow = true
            })
            lable:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.72))
            lable:setColor(cc.c3b(0xfb,0xfe,0x00))
            BgSprite:addChild(lable)

            self.mNameEditBox = ui.newEditBox({
                image = "c_71.png",
                multiLines = false,
                size = cc.size(320, 40),
                fontColor = ColorList.ccBlack,
                listener = function()
                end
            })
            self.mNameEditBox:setPlaceHolder(TR("请输入新的昵称"))
            self.mNameEditBox:setPosition(cc.p(mBgSize.width * 0.4, mBgSize.height * 0.57))
            BgSprite:addChild(self.mNameEditBox)

            local randomName = ui.newButton(
                {
                    normalImage = "c_65.png",
                    position = cc.p(mBgSize.width * 0.8, mBgSize.height * 0.57),
                    clickAction = function()
                        local name = self:getRandomName()
                        self.mNameEditBox:setText(name)
                    end,
                }
            )
            BgSprite:addChild(randomName)

            local closeButton = ui.newButton(
                {
                    normalImage = "c_15.png",
                    position = cc.p(mBgSize.width * 0.91, mBgSize.height * 0.9),
                    clickAction = function()
                        target:removeFromParentAndCleanup(true)
                    end,
                }
            )
            BgSprite:addChild(closeButton)

            local xiaohao = ui.newLabel({
                text = TR("消耗:"),
                font = _FONT_DEFAULT,
                size = 24,
            })
            xiaohao:setPosition(cc.p(mBgSize.width * 0.18, mBgSize.height * 0.45))
            xiaohao:setColor(ColorList.ccBlack)
            BgSprite:addChild(xiaohao)

            local book = ui.createLabelWithBg(
                {
                    bgFilename = "c_1122.png",
                    labelStr = "x 1",
                    alignType = ui.TEXT_ALIGN_LEFT,
                    offsetRate = 1.1,
                }
            )
            book:setPosition(cc.p(mBgSize.width * 0.3, mBgSize.height * 0.45))
            BgSprite:addChild(book)

            local huo = ui.newLabel({
                text = TR("或"),
                font = _FONT_DEFAULT,
                size = 26,
            })
            huo:setPosition(cc.p(mBgSize.width * 0.52, mBgSize.height * 0.45))
            huo:setColor(cc.c3b(0xfb,0xfe,0x00))
            BgSprite:addChild(huo)

            local diamaond = ui.createLabelWithBg(
                {
                    bgFilename = GetPlayerAttrImage(ResourcetypeSub.eDiamond, false),
                    labelStr = "X " .. renameDiamond(),
                    alignType = ui.TEXT_ALIGN_LEFT,
                    offsetRate = 1.1,
                }
            )
            diamaond:setPosition(cc.p(mBgSize.width * 0.65, mBgSize.height * 0.45))
            BgSprite:addChild(diamaond)

            local have = ui.newLabel({
                text = TR("拥有:"),
                font = _FONT_DEFAULT,
                size = 24,
            })
            have:setPosition(cc.p(mBgSize.width * 0.18, mBgSize.height * 0.35))
            have:setColor(ColorList.ccBlack)
            BgSprite:addChild(have)

            local haveBook = ui.createLabelWithBg(
                {
                    bgFilename = "c_1122.png",
                    labelStr = string.format("x %d", NetworkResData:getGoodsCountByModelId(16050002)),
                    alignType = ui.TEXT_ALIGN_LEFT,
                    offsetRate = 1.1,
                }
            )
            haveBook:setPosition(cc.p(mBgSize.width * 0.3, mBgSize.height * 0.35))
            BgSprite:addChild(haveBook)

            local sureButton = ui.newButton(
                {
                    normalImage = "c_7.png",
                    position = cc.p(mBgSize.width * 0.5, mBgSize.height * 0.18),
                    text = TR("确定修改"),
                    fontSize = 30,
                    textColor = ColorList.ccBtnText,
                    outlineColor = ColorList.ccOutline,
                    clickAction = function()
                        self:requestAlterName()
                    end,
                }
            )
            BgSprite:addChild(sureButton)
        end
    })
    display.getRunningScene():addChild(self.messageBox, 100)
end

function RoleInforLayer:requestAlterName()
    local playerName = self.mNameEditBox:getText()
    if string.utf8len(playerName) <= 0 then
        ui.showFlashView({parent = display.getRunningScene(), text = TR("名字不能为空！")})
        return
    elseif string.utf8len(playerName)  > PlayerNameMaxNum then
        ui.showFlashView({parent = display.getRunningScene(), text =string.format(TR("昵称不能超过%d个字符！"), PlayerNameMaxNum)})
        return
    end

    --获取玩家更名卡的数量
    --16050002:更名卡的模型ID
    local count = NetworkResData:getGoodsCountByModelId(16050002)
    --钻石是否足够的情况判断
    if count <= 0 then
        if renameDiamond() > NetworkResData:getPlayerAttr(ResourcetypeSub.eDiamond) then
            ShowBuyDiamondHint()
            return
        end
    end
    LoadingWait:begin(self)
    HttpRequest("Player","AlterPlayerName", {playerName, count >0 and 2 or 3}, handler(self, self.responseAlterName))
end

function RoleInforLayer:responseAlterName(event)
    LoadingWait:ends()
    if event and event.Status == 0 then
        ui.showFlashView({parent = display.getRunningScene(), text = TR("昵称修改成功！")})
        if self.mAlterCallBack then
            self.mAlterCallBack()
        end
        self.messageBox:removeFromParent()
        self:refreshShowcase()
        self:showTab(self.mTabIndex or 1)

        -- 给平台设置角色名称变化的统计信息
        local nameTable = {Type = "UserNameChanged",
            IsCreate = "0",
            Name = NetworkResData:getPlayerInfo().PlayerName}
        IPlatform:getInstance():cpInfo(json.encode(nameTable))
        dump(nameTable, "Call IPlatform cpInfo UserNameChanged:")
    end

end

function RoleInforLayer:getRandomName()

    if (not self.mFirstNameList) or (not self.mLastNameList) then
        self.mFirstNameList = {}
        self.mLastNameList = {}
        for i = 1,PlayerNameModel.items_count do
            local v = PlayerNameModel.items[i]
            if v.type == 0 then
                table.insert(self.mFirstNameList, v)
            else
                table.insert(self.mLastNameList, v)
            end
        end
    end

    local firstName = ""
    local lastName = ""
    local findex = math.random(1, #self.mFirstNameList)
    firstName = self.mFirstNameList[findex].value

    local lindex = math.random(1, #self.mLastNameList)
    lastName = self.mLastNameList[lindex].value

--    print(findex, lindex, firstName, lastName)

    return firstName..lastName
end

function RoleInforLayer:onEnterTransitionFinish()
end

--function RoleInforLayer:requestRandomName()
--    LoadingWait:begin(self)
--    HttpRequest("Player","GetRandNameList", nil, handler(self, self.responseRandomName))
--
--end
--
--function RoleInforLayer:responseRandomName(event)
--    LoadingWait:ends()
--    if event and event.Status == 0 then
--        local gender =  NetworkResData:getPlayerInfo().Gender
--        self.nameList = (gender == 0 and event.Value.Male or  event.Value.Female)
--        local  num = math.random(1, #self.nameList)
--        self.mNameEditBox:setText(getRandomName)
--    end
--
--end

return RoleInforLayer
