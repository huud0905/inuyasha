--[[
    文件名：RechargeScene.lua
	描述：充值主页面
	创建人：shuaixitao
	创建时间：2014.07.16
-- ]]

require("Config.VipModel")
require("Config.GoodsOutputRelation")
require("Config.VipLvIntroRelation")
require("Config.VipWelfareModel")
require("Config.ChargeConfig")

if ChargeConfig and ChargeConfig.items then
    table.sort(ChargeConfig.items, function(a, b)
        return a.num < b.num
    end)
end

local scheduler = cc.Director:getInstance():getScheduler()
local CardNode = require("Common.CardNode")
local calcUpdataVipLvExp
local calcReachVIPExp
local PAY_BROWN = cc.c3b(66, 32, 10)

local FIRST_TIERS = {
    [1] = {name = "Bán Yêu", diamond = 2000, fallbackVnd = 20000},
    [2] = {name = "Đại Yêu", diamond = 4000, fallbackVnd = 50000},
    [3] = {name = "Yêu Vương", diamond = 12000, fallbackVnd = 100000},
}

local function payCard(parent, w, h, x, y, z)
    local sprite = ui.newScale9Sprite("card_info.png")
    if type(sprite.setCapInsets) == "function" then
        sprite:setCapInsets(cc.rect(60, 60, 60, 60))
    end
    sprite:setContentSize(cc.size(w / 0.36, h / 0.36))
    sprite:setScale(0.36)
    sprite:setPosition(cc.p(x, y))
    parent:addChild(sprite, z or 0)
    return sprite
end

local RechargeScene = class("RechargeScene", function()
    return ui.newScene("RechargeScene")
end)

local function addVipExpTag()
end

function RechargeScene:initRechargeList()
    self.mRechargeList = {
        {type = 1, icon = "pay_kc_1.png", value = "cz_32.png"},
        {type = 2, icon = "pay_kc_2.png", value = "cz_33.png"},
        {type = 3, icon = "pay_kc_3.png", value = "cz_34.png"},
        {type = 4, icon = "pay_kc_4.png", value = "cz_35.png"},
        {type = 5, icon = "pay_kc_5.png", value = "cz_36.png"},
        {type = 6, icon = "pay_kc_6.png", value = "cz_37.png"},
        {type = 7, icon = "pay_kc_7.png", value = "cz_38.png"},
        {type = 8, icon = "pay_kc_8.png", value = "cz_39.png"},
        {type = 9, icon = "pay_kc_9.png", value = "cz_40.png"},
    }
end

--[[
-- 参数
    callback: 关闭页面是通知调用者的回调函数
    defaultModuleSub: 页面左边部分默认显示页签的模块Id
 ]]
function RechargeScene:ctor(callback, defaultModuleSub)
    self.mDefaultModuleSub = defaultModuleSub

    self.mChargeTotalInfo = nil -- 玩家限时活动累计充值信息
    self.mChargeSingleInfo = nil -- 玩家限时活动单笔充值信息
    self.mChargeDaysInfo = nil -- 玩家限时活动累计充值天数信息
    self.mMonthCardInfo = nil -- 月卡购买信息

    self.mPlayerInfo = NetworkResData:getPlayerInfo()
    self.mChargeInfoList = {}
    --- 因为有VIP0,所以最高VIP等级需要 -1
    self.mMaxVip = VipModel.items_count - 1

    self.mPlayerVipLv = NetworkResData:getPlayerInfo().Vip
    self.mCurSelVipLv = self.mPlayerVipLv + 1

    self.mFirstChargeInfo = nil
    self.mFirstPaidVnd = 0
    self.mFirstTierPricesVnd = nil
    self.mFirstChargeStatus = {}
    self.mFirstSelectedTier = nil
    self.mRequestingFirstInfo = false

    --- 父背景图
    self.mBkgLayer = require("Common.CommonBgLayer").new({
        bgSprite = "jd_8.jpg",
        --title = "sc_17.png",
        closeBtnImage = "c_15.png",
        useBgAsParent = true,
        showPlayerAttrs = {ResourcetypeSub.eDiamond, ResourcetypeSub.eGold},
        returnAction=function()
            --- 新手引导逻辑
            local otherGuideId = GuideMng:getOtherGuideId()
            if otherGuideId then
                local eventId = GuideMng:getGuideEventID(otherGuideId)  -- 需要进行的非主引导
                if eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
                    self:nextStep(eventId, otherGuideId)
                end
            end
            --- 新手引导逻辑结束
            if callback then
                callback()
            else
                --关闭按钮执行不作同的操
                game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
            end
        end})
    self:addChild(self.mBkgLayer)
    self.mParentLayer = self.mBkgLayer:getBackgroundSprite()

    self:initRechargeList()

    self:createLayout()
end

function RechargeScene:onEnterTransitionFinish()
    self:requestGetChargeList()
    self.mRechargeLogList = LocalData:readRechargeLog()
    print("the recharge log list:", table.maxn(self.mRechargeLogList))
    if self.mRechargeLogList and table.maxn(self.mRechargeLogList) > 0 then
        self.mRetryLayer = require("Common.MessageBoxLayer").new({
                bgImage = "c_43.png",
                closeBtnImage = "c_15.png",
                content = TR("当前设备上有已经付款但处理失败的订单\n是否继续处理(无需付费)?"),
                title = TR("提 示"),
                leftBtnTitle = TR("取消"),
                rightBtnTitle = TR("确定"),
                leftBtnCallback = function()
                    self.mRetryLayer:removeFromParent()
                    self.mRetryLayer = nil
                end,
                rightBtnCallback = function()
                    self:retryRequestRecharege()
                    self.mRetryLayer:removeFromParent()
                    self.mRetryLayer = nil
                end
            })
        self:addChild(self.mRetryLayer)
    end

    -- 执行该页面当前的新手引导
    self:executeGuide()
end

function RechargeScene:createLayout()
    local frame = cc.Sprite:create("pay_frame.jpg")
    frame:setPosition(cc.p(670, 439))
    self.mParentLayer:addChild(frame)

    self.mTitleHolder = cc.Node:create()
    self.mTitleHolder:setPosition(cc.p(545, 716))
    self.mParentLayer:addChild(self.mTitleHolder)

    self.mRailHead = cc.Node:create()
    self.mParentLayer:addChild(self.mRailHead)
    self:refreshRailHead()

    local vipOpen = NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP)
    if vipOpen then
        Notification:registerAutoObserver(self.mRailHead, function()
            self:refreshRailHead()
        end, {EventsName.eVip})
    end

    local isShowFirstCharge = not (self.mPlayerInfo.IfCharge == 1 and self.mPlayerInfo.IsZhiZunFirstCharge == 0)
    local firstOpen = isShowFirstCharge and NetworkResData:modulePlayerIsOpen(ModuleSub.eFirstRecharge)

    local card30Open = NetworkResData:moduleIsOpenInServer(ModuleSub.eMonthCard30)
    local card50Open = NetworkResData:moduleIsOpenInServer(ModuleSub.eMonthCard50)
    self.mPageTabs = {}
    if firstOpen then
        table.insert(self.mPageTabs, {
            key = "first",
            name = "Nạp Lần Đầu",
            title = "QUÀ NẠP LẦN ĐẦU",
        })
    end
    table.insert(self.mPageTabs, {
        key = "pack",
        name = "Nạp Kim Cương",
        title = "NẠP KIM CƯƠNG",
    })
    if card30Open or card50Open then
        table.insert(self.mPageTabs, {
            key = "card",
            name = "Thẻ Ưu Đãi",
            title = "THẺ ƯU ĐÃI",
        })
    end
    if vipOpen then
        table.insert(self.mPageTabs, {
            key = "vip",
            name = "Đặc Quyền VIP",
            title = "ĐẶC QUYỀN VIP",
        })
    end

    for index, tab in ipairs(self.mPageTabs) do
        local tabKey = tab.key
        local row = ccui.Layout:create()
        row:setContentSize(cc.size(192, 50))
        row:setPosition(cc.p(10, 554 - (index - 1) * 56))
        row:setTouchEnabled(true)
        self.mParentLayer:addChild(row)

        local normal = cc.Sprite:create("side_btn_normal.png")
        normal:setScale(0.56)
        normal:setPosition(cc.p(96, 25))
        row:addChild(normal)

        tab.mActive = cc.Sprite:create("side_btn_active.png")
        tab.mActive:setScale(0.56)
        tab.mActive:setPosition(cc.p(96, 25))
        tab.mActive:setVisible(false)
        row:addChild(tab.mActive)

        tab.mLabelHolder = cc.Node:create()
        tab.mLabelHolder:setPosition(cc.p(96, 26))
        row:addChild(tab.mLabelHolder, 3)

        if tabKey == "card" then
            local dot = ui.createBubble({needFlash = false})
            dot:setPosition(cc.p(180, 42))
            row:addChild(dot)
            tab.mDot = dot

            local function refreshCardDot()
                dot:setVisible(
                    NetworkResData:getRedDotInfoById(ModuleSub.eMonthCard30) == 1
                    or NetworkResData:getRedDotInfoById(ModuleSub.eMonthCard50) == 1
                )
            end
            refreshCardDot()
            Notification:registerAutoObserver(dot, refreshCardDot, {
                EventsName.eRedDotPrefix .. tostring(ModuleSub.eMonthCard30),
                EventsName.eRedDotPrefix .. tostring(ModuleSub.eMonthCard50),
            })
        elseif tabKey == "first" then
            local dot = ui.createBubble({needFlash = false})
            dot:setPosition(cc.p(180, 42))
            row:addChild(dot)
            tab.mDot = dot
            self.mFirstDot = dot
            self:refreshFirstRechargeDot()
        end

        row:addTouchEventListener(function(sender, eventType)
            if eventType == ccui.TouchEventType.ended then
                local began = sender:getTouchBeganPosition()
                local ended = sender:getTouchEndPosition()
                if math.abs(ended.x - began.x) < 18 then
                    self:showPage(tabKey)
                end
            end
        end)
        tab.mRow = row
    end

    local webButton = ui.newButton({
        normalImage = "c_8.png",
        position = cc.p(106, 150),
        text = "Web Nạp QR",
        fontSize = 20,
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        clickAction = function()
            self:openWebTopup()
        end,
    })
    webButton:setScale(0.9)
    self.mParentLayer:addChild(webButton)

    local stage = cc.Sprite:create("hero_stage.png")
    stage:setScale(0.25)
    stage:setPosition(cc.p(106, 214))
    self.mParentLayer:addChild(stage)

    local holder = cc.Node:create()
    holder:setPosition(cc.p(106, 222))
    self.mParentLayer:addChild(holder)
    figure.createFigure({
        figureName = "hero_quanyecha",
        parent = holder,
        zorder = 5,
        position = cc.p(0, 0),
        scale = 0.42,
    })

    self.mPageNode = cc.Node:create()
    self.mPageNode:setPosition(cc.p(0, 0))
    self.mParentLayer:addChild(self.mPageNode)

    local startKey = "pack"
    if self.mDefaultModuleSub == ModuleSub.eFirstRecharge then
        startKey = "first"
    elseif self.mDefaultModuleSub == ModuleSub.eVIP then
        startKey = "vip"
    elseif self.mDefaultModuleSub == ModuleSub.eMonthCard
        or self.mDefaultModuleSub == ModuleSub.eMonthCard30
        or self.mDefaultModuleSub == ModuleSub.eMonthCard50 then
        startKey = "card"
        if self.mDefaultModuleSub == ModuleSub.eMonthCard50 then
            self.mCardSel = 2
        elseif self.mDefaultModuleSub == ModuleSub.eMonthCard30 then
            self.mCardSel = 1
        end
    end

    local hasStartTab = false
    for _, tab in ipairs(self.mPageTabs) do
        if tab.key == startKey then
            hasStartTab = true
            break
        end
    end
    if not hasStartTab then
        startKey = self.mPageTabs[1].key
    end
    self:showPage(startKey)
end

function RechargeScene:openWebTopup()
    local url = "https://inuyasha.pages.dev/nap"
    if self.mChargeInfoList and self.mChargeInfoList[1] and self.mChargeInfoList[1].WebTopupUrl and self.mChargeInfoList[1].WebTopupUrl ~= "" then
        url = self.mChargeInfoList[1].WebTopupUrl
    end
    local ok = false
    if cc.Application and cc.Application.getInstance then
        local app = cc.Application:getInstance()
        if app and type(app.openURL) == "function" then
            ok = pcall(app.openURL, app, url)
        end
    end
    ui.showFlashView({parent = self, text = ok and "Đang mở trang Web Nạp VietQR..." or ("Web Nạp: " .. url)})
end

function RechargeScene:refreshRailHead()
    if not self.mRailHead or tolua.isnull(self.mRailHead) then
        return
    end

    self.mRailHead:removeAllChildren()

    if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
        local vipTap = ccui.Layout:create()
        vipTap:setContentSize(cc.size(180, 130))
        vipTap:setPosition(cc.p(16, 606))
        vipTap:setTouchEnabled(true)
        vipTap:addTouchEventListener(function(sender, eventType)
            if eventType == ccui.TouchEventType.ended then
                local began = sender:getTouchBeganPosition()
                local ended = sender:getTouchEndPosition()
                if math.abs(ended.x - began.x) < 18 then
                    self:showPage("vip")
                end
            end
        end)
        self.mRailHead:addChild(vipTap)

        local playerInfo = NetworkResData:getPlayerInfo()
        local vip = playerInfo.Vip or 0
        local badge = createVipEmblem(vip, 84)
        if badge then
            badge:setPosition(cc.p(106, 690))
            self.mRailHead:addChild(badge)
        else
            local vipLabel = ui.newLabel({
                text = "VIP 0",
                font = _FONT_PANGWA,
                size = 30,
                color = cc.c3b(255, 216, 74),
                needOutLine = true,
                outlineColor = ColorList.ccOutline,
            })
            vipLabel:setAnchorPoint(cc.p(0.5, 0.5))
            vipLabel:setPosition(cc.p(106, 690))
            self.mRailHead:addChild(vipLabel)
        end

        local expText = "Cấp cao nhất"
        if vip < self.mMaxVip then
            local curExp, maxExp = calcUpdataVipLvExp()
            expText = FormatRechargeVnd(curExp) .. " / " .. FormatRechargeVnd(maxExp)
        end

        local expLabel = createFancyText(expText, "white", 18)
        expLabel:setPosition(cc.p(106, 629))
        self.mRailHead:addChild(expLabel)

        if vip < self.mMaxVip then
            local nextLabel = createFancyText("để lên cấp sau", "white", 16)
            nextLabel:setPosition(cc.p(106, 611))
            self.mRailHead:addChild(nextLabel)
        end
    end
end

function RechargeScene:hideFirstTab()
    local firstTab = nil
    for _, tab in ipairs(self.mPageTabs) do
        if tab.key == "first" then
            firstTab = tab
            break
        end
    end
    if not firstTab then
        return
    end

    local slotYs = {}
    for _, tab in ipairs(self.mPageTabs) do
        if tab.mRow and not tolua.isnull(tab.mRow) then
            table.insert(slotYs, tab.mRow:getPositionY())
        end
    end

    if firstTab.mRow and not tolua.isnull(firstTab.mRow) then
        firstTab.mRow:setVisible(false)
        firstTab.mRow:setTouchEnabled(false)
    end
    if firstTab.mDot and not tolua.isnull(firstTab.mDot) then
        firstTab.mDot:setVisible(false)
    end
    if self.mFirstDot and not tolua.isnull(self.mFirstDot) then
        self.mFirstDot:setVisible(false)
    end

    local slot = 1
    for _, tab in ipairs(self.mPageTabs) do
        if tab.key ~= "first" and tab.mRow and not tolua.isnull(tab.mRow) and slotYs[slot] then
            tab.mRow:setPositionY(slotYs[slot])
            slot = slot + 1
        end
    end

    for i = #self.mPageTabs, 1, -1 do
        if self.mPageTabs[i].key == "first" then
            table.remove(self.mPageTabs, i)
        end
    end
end

function RechargeScene:showPage(key)
    local activeTab = nil
    for _, tab in ipairs(self.mPageTabs) do
        if tab.key == key then
            activeTab = tab
            break
        end
    end
    if not activeTab then
        for _, tab in ipairs(self.mPageTabs) do
            if tab.key == "pack" then
                key = "pack"
                activeTab = tab
                break
            end
        end
    end
    if not activeTab and self.mPageTabs[1] then
        key = self.mPageTabs[1].key
        activeTab = self.mPageTabs[1]
    end

    self.mPageKey = key
    self.mVipHead = nil
    self.mPageNode:removeAllChildren()

    for _, tab in ipairs(self.mPageTabs) do
        local active = tab.key == key
        tab.mActive:setVisible(active)
        tab.mLabelHolder:removeAllChildren()
        tab.mLabelHolder:addChild(createFancyText(tab.name, active and "gold" or "white", 20))
    end

    if activeTab then
        self.mTitleHolder:removeAllChildren()
        self.mTitleHolder:addChild(createFancyText(activeTab.title, "gold", 32))
    end

    if key == "first" then
        self:createFirstPage(self.mPageNode)
    elseif key == "card" then
        self:createCardPage(self.mPageNode)
    elseif key == "vip" then
        self:createVipPage(self.mPageNode)
    else
        self:createPackPage(self.mPageNode)
    end
end

function RechargeScene:reloadPage()
    if self.mPageNode and not tolua.isnull(self.mPageNode) and self.mPageKey then
        self:refreshRailHead()
        self:showPage(self.mPageKey)
    end
end

function RechargeScene:getFirstTierPrice(key)
    local fallback = { [6] = 20000, [30] = 50000, [98] = 100000 }
    local prices = self.mFirstTierPricesVnd
    return tonumber(prices and (prices[tostring(key)] or prices[key])) or fallback[key] or 0
end

function RechargeScene:refreshFirstRechargeDot()
    if not self.mFirstDot or tolua.isnull(self.mFirstDot) then
        return
    end
    local hasClaimable = false
    if self.mFirstChargeStatus then
        for _, status in pairs(self.mFirstChargeStatus) do
            if status == 1 then
                hasClaimable = true
                break
            end
        end
    end
    local player = NetworkResData:getPlayerInfo()
    if player and player.IsZhiZunFirstCharge == 1 then
        hasClaimable = true
    end
    self.mFirstDot:setVisible(hasClaimable)
end

function RechargeScene:requestFirstRechargeInfo(callback)
    if self.mRequestingFirstInfo then
        return
    end
    self.mRequestingFirstInfo = true
    HttpRequest("PlayerCharge", "ChargeInfo", nil, function(result)
        self.mRequestingFirstInfo = false
        if tolua.isnull(self) then
            return
        end
        if result and result.Status == 0 then
            self.mFirstChargeInfo = result.Value
            self.mFirstPaidVnd = tonumber(result.Value.PaidVnd) or 0
            self.mFirstTierPricesVnd = result.Value.TierPricesVnd

            local tempList = {}
            for _, num in pairs(result.Value.DrawNums or {}) do
                tempList[tonumber(num)] = 2
            end

            self.mFirstChargeStatus = {}
            local viewIndex = nil
            for i, item in ipairs(ChargeConfig.items or {}) do
                local key = tonumber(item.num)
                local needCharge = self:getFirstTierPrice(key)
                local tempState = tempList[key] or (self.mFirstPaidVnd < needCharge and 0 or 1)
                self.mFirstChargeStatus[i] = tempState
                if tempState ~= 2 and not viewIndex then
                    viewIndex = i
                end
            end

            local allClaimed = next(self.mFirstChargeStatus) ~= nil and not viewIndex
            if not self.mFirstSelectedTier or not self.mFirstChargeStatus[self.mFirstSelectedTier] or self.mFirstChargeStatus[self.mFirstSelectedTier] == 2 then
                self.mFirstSelectedTier = viewIndex or 1
            end

            self:refreshFirstRechargeDot()
            if allClaimed then
                self:hideFirstTab()
            end
            if callback then
                callback()
            end
            if self.mPageKey == "first" and self.mPageNode and not tolua.isnull(self.mPageNode) then
                if allClaimed then
                    self:showPage("pack")
                else
                    self:showPage("first")
                end
            end
        end
    end)
end

function RechargeScene:createFirstPage(parent)
    if not self.mFirstChargeInfo then
        self:requestFirstRechargeInfo()
        return
    end

    local firstUnclaimed = nil
    for i = 1, 3 do
        if (self.mFirstChargeStatus and self.mFirstChargeStatus[i] or 0) ~= 2 then
            firstUnclaimed = i
            break
        end
    end
    if not firstUnclaimed then
        self:hideFirstTab()
        if self.mPageKey == "first" then
            self:showPage("pack")
        end
        return
    end
    if not self.mFirstSelectedTier or (self.mFirstChargeStatus and self.mFirstChargeStatus[self.mFirstSelectedTier]) == 2 then
        self.mFirstSelectedTier = firstUnclaimed
    end

    local selTier = self.mFirstSelectedTier or firstUnclaimed
    local model = ChargeConfig.items and ChargeConfig.items[selTier]
    if not model then
        return
    end

    local tierMeta = FIRST_TIERS[selTier] or FIRST_TIERS[1]
    local chargeKey = tonumber(model.num)
    local needCharge = self:getFirstTierPrice(chargeKey)
    local curCharge = self.mFirstPaidVnd or 0
    local tempCount = needCharge - curCharge
    local status = self.mFirstChargeStatus and self.mFirstChargeStatus[selTier] or 0

    local tierArt = {
        [1] = {
            bg = "shc_7.jpg",
            title = "shc_9.png",
            normal = "shc_13.png",
            selected = "shc_12.png",
        },
        [2] = {
            bg = "shc_6.jpg",
            title = "shc_8.png",
            normal = "shc_14.png",
            selected = "shc_11.png",
        },
        [3] = {
            bg = "shc_3.jpg",
            title = "shc_1.png",
            normal = "shc_15.png",
            selected = "shc_10.png",
        },
    }
    local curArt = tierArt[selTier] or tierArt[1]

    local paperCenterX = 671
    local paperCenterY = 407
    local paperWidth = 886
    local paperHeight = 530
    local rightCenterX = 842

    -- the scene picture is clipped to the paper so the red frame stays visible
    local clip = ccui.Layout:create()
    clip:setContentSize(cc.size(paperWidth, paperHeight))
    clip:setPosition(cc.p(paperCenterX - paperWidth / 2, paperCenterY - paperHeight / 2))
    clip:setClippingEnabled(true)
    parent:addChild(clip, 0)
    local backdrop = cc.Sprite:create(curArt.bg)
    if backdrop then
        local zoom = paperWidth / 1016
        backdrop:setAnchorPoint(cc.p(0, 0))
        backdrop:setScale(zoom)
        backdrop:setPosition(cc.p(-55 * zoom, -132 * zoom))
        clip:addChild(backdrop)
    end

    local badgeSprite = cc.Sprite:create("shc_2.png")
    if badgeSprite then
        badgeSprite:setPosition(cc.p(394, 178))
        parent:addChild(badgeSprite, 2)
        badgeSprite:runAction(cc.RepeatForever:create(cc.Sequence:create(
            cc.ScaleTo:create(0.9, 1.05),
            cc.ScaleTo:create(0.9, 0.98)
        )))
    end

    local visibleTiers = {}
    for i = 1, 3 do
        if (self.mFirstChargeStatus and self.mFirstChargeStatus[i] or 0) ~= 2 then
            table.insert(visibleTiers, i)
        end
    end
    local spacing = 140
    local startX = rightCenterX - (#visibleTiers - 1) * spacing / 2
    for idx, i in ipairs(visibleTiers) do
        local posX = startX + (idx - 1) * spacing
        local tierItem = ChargeConfig.items and ChargeConfig.items[i]
        local tierPrice = tierItem and self:getFirstTierPrice(tonumber(tierItem.num)) or (FIRST_TIERS[i] and FIRST_TIERS[i].fallbackVnd or 0)
        local isSelected = (i == selTier)
        local art = tierArt[i]
        local tierBtn = ui.newButton({
            normalImage = isSelected and art.selected or art.normal,
            lightedImage = art.selected,
            position = cc.p(posX, 638),
            clickAction = function()
                if self.mFirstSelectedTier ~= i then
                    self.mFirstSelectedTier = i
                    self:showPage("first")
                end
            end,
        })
        tierBtn:setScale(0.78)

        local btnBg = ui.newSprite("shc_16.png")
        if btnBg then
            btnBg:setPosition(cc.p(42, 40))
            tierBtn:addChild(btnBg, -1)
        end
        parent:addChild(tierBtn, 2)

        local priceLabel = createFancyText(FormatRechargeVnd(tierPrice), isSelected and "gold" or "white", 15)
        priceLabel:setPosition(cc.p(posX, 596))
        parent:addChild(priceLabel, 2)
    end

    local titleSprite = cc.Sprite:create(curArt.title)
    if titleSprite then
        titleSprite:setPosition(cc.p(rightCenterX, 566))
        titleSprite:setScale(0)
        parent:addChild(titleSprite, 2)
        titleSprite:runAction(cc.EaseBackOut:create(cc.ScaleTo:create(0.35, 0.72)))
    end

    local diamondText = string.formatNumberThousands(tierMeta.diamond) .. " " .. GetResourceName(ResourcetypeSub.eDiamond)
    local headline = createFancyText("Tối đa có thể nhận " .. diamondText, "gold", 21)
    headline:setPosition(cc.p(rightCenterX, 534))
    parent:addChild(headline, 2)

    local progressStr = ""
    local progressStyle = "white"
    if status == 2 then
        progressStr = "Quà đã được gửi vào khu quà"
        progressStyle = "green"
    elseif tempCount <= 0 then
        progressStr = "Đã đạt mốc nạp"
        progressStyle = "white"
    else
        progressStr = string.format("Nạp thêm %s nữa để nhận quà", FormatRechargeVnd(tempCount))
        progressStyle = "white"
    end

    local progressLabel = createFancyText(progressStr, progressStyle, 18)
    progressLabel:setPosition(cc.p(rightCenterX, 508))
    parent:addChild(progressLabel, 2)

    local cardNodes = {}

    local x2Card = CardNode.new({
        isBigCard = false,
        isTouchEnabled = false,
    })
    local res = x2Card:setEmpty({CardShowAttr.eName}, "c_5.png", "shc_5.png")
    if res and res[CardShowAttr.eName] and res[CardShowAttr.eName].label then
        local nameLabel = res[CardShowAttr.eName].label
        nameLabel:setString("X2 Kim Cương")
        nameLabel:setColor(ColorList.ccOranger)
        if nameLabel.enableOutline then
            nameLabel:enableOutline(cc.c4b(0, 0, 0, 255), 2)
        end
    end
    ui.newEffect({
        parent = x2Card,
        effectName = "effect_ui_dapeikuang_tishi",
        position = cc.p(45, 45),
        loop = true,
        endRelease = true,
    })
    table.insert(cardNodes, x2Card)

    local donotShowNum = {
        [13011320] = 1,
        [13031320] = 1,
        [16030006] = 1,
        [16030008] = 1,
    }

    local rewards = AnalysisStrResList(model.rewardResouceList or "")
    for rewardIdx, v in ipairs(rewards) do
        local attrs = {CardShowAttr.eBorder, CardShowAttr.eName}
        if not donotShowNum[v.modelId] then
            table.insert(attrs, CardShowAttr.eNum)
        end
        local cNode = createCardNode({
            resourceTypeSub = v.resourcetypeSub or v.resourceTypeSub,
            modelId = v.modelId,
            num = v.count or v.num,
            cardShowAttrs = attrs,
            isTouch = true,
            target = self,
        })
        if rewardIdx <= 4 or tonumber(v.modelId) == 13010423 then
            ui.newEffect({
                parent = cNode,
                effectName = "effect_ui_dapeikuang_tishi",
                position = cc.p(45, 45),
                loop = true,
                endRelease = true,
            })
        end
        table.insert(cardNodes, cNode)
    end

    local totalCards = #cardNodes
    local cols = 4
    local cardScale = 0.76
    local spacingX = 136
    local rowY = {452, 362, 272}
    local totalRows = math.max(1, math.ceil(totalCards / cols))

    if cc.LayerColor and cc.LayerColor.create then
        local panelTop = 492
        local bottomRowY = rowY[totalRows] or (rowY[#rowY] - (totalRows - #rowY) * 90)
        local panelBottom = bottomRowY - 48
        local panelHeight = panelTop - panelBottom
        local cardBackdrop = cc.LayerColor:create(cc.c4b(14, 8, 6, 130), 516, panelHeight)
        if cardBackdrop then
            cardBackdrop:setPosition(cc.p(rightCenterX - 258, panelBottom))
            parent:addChild(cardBackdrop, 1)
        end
    end

    for idx, cNode in ipairs(cardNodes) do
        local r = math.ceil(idx / cols)
        local colInRow = (idx - 1) % cols
        local rowStart = (r - 1) * cols + 1
        local rowCount = math.min(cols, totalCards - rowStart + 1)
        local curStartX = rightCenterX - ((rowCount - 1) * spacingX) / 2
        local cx = curStartX + colInRow * spacingX
        local cy = rowY[r] or (rowY[#rowY] - (r - #rowY) * 90)
        cNode:setPosition(cc.p(cx, cy))
        cNode:setScale(0)
        parent:addChild(cNode, 2)
        cNode:runAction(cc.Sequence:create(
            cc.DelayTime:create(idx * 0.05),
            cc.EaseBackOut:create(cc.ScaleTo:create(0.3, cardScale))
        ))
    end

    local actionBtnImg = "shc_4.png"
    local actionBtnTitle = "Nạp Ngay"
    if status == 2 then
        actionBtnImg = "c_84.png"
        actionBtnTitle = "Đã gửi quà"
    elseif status == 1 then
        actionBtnImg = "shc_4.png"
        actionBtnTitle = "Nhận Ngay"
    end

    local mainBtn = ui.newButton({
        normalImage = actionBtnImg,
        position = cc.p(rightCenterX, 180),
        clickAction = function()
            if status == 2 then
                ui.showFlashView({parent = self, text = TR("无法重复领取")})
            elseif status == 0 then
                self:showPage("pack")
            elseif status == 1 then
                if checkBagSpace and checkBagSpace() == false then
                    return
                end
                LoadingWait:begin(self)
                HttpRequest("PlayerCharge", "DrawChargeBox", {chargeKey}, function(res)
                    LoadingWait:ends()
                    if tolua.isnull(self) then
                        return
                    end
                    if res and res.Status == 0 then
                        local messageBoxLayer = require("Common.MessageBoxLayer").new({
                            bgImage = "c_43.png",
                            closeBtnImage = "c_15.png",
                            title = TR("首充奖励"),
                            middleBtnTitle = TR("确定"),
                        })
                        self:addChild(messageBoxLayer)
                        messageBoxLayer:showGetGameResoureList(res.Value.BaseGetGameResourceList)

                        if self.mFirstChargeStatus then
                            self.mFirstChargeStatus[selTier] = 2
                        end
                        self:refreshFirstRechargeDot()
                        self:showPage("first")
                    end
                end)
            end
        end,
    })
    local mSize = mainBtn:getContentSize()
    local btnLabel = createFancyText(actionBtnTitle, "white", 24)
    btnLabel:setPosition(cc.p(mSize.width / 2, mSize.height / 2 + 2))
    mainBtn:addChild(btnLabel)
    parent:addChild(mainBtn, 2)

    if status ~= 2 then
        ui.newEffect({
            parent = mainBtn,
            effectName = "effect_ui_shouchong",
            position = cc.p(mSize.width * 0.5, mSize.height * 0.5),
            loop = true,
            endRelease = false,
        })
        mainBtn:runAction(cc.RepeatForever:create(cc.Sequence:create(
            cc.ScaleTo:create(0.7, 1.06),
            cc.ScaleTo:create(0.7, 1.0)
        )))
    end

    if cc.ParticleSystemQuad and cc.ParticleSystemQuad.create then
        local quad = cc.ParticleSystemQuad:create("effect_particle_yinghua1.plist")
        if quad then
            quad:setSourcePosition(cc.p(paperCenterX, 672))
            quad:setPosVar(cc.p(paperWidth / 2, 0))
            quad:setPosition(cc.p(0, 0))
            quad:setStartSize(16)
            quad:setStartSizeVar(5)
            quad:setEndSize(10)
            quad:setEndSizeVar(0)
            quad:resetSystem()
            parent:addChild(quad, 4)
        end
    end
end

function RechargeScene:createPackPage(parent)
    local listView = ccui.ListView:create()
    listView:setDirection(ccui.ScrollViewDir.vertical)
    listView:setBounceEnabled(true)
    if listView.setScrollBarEnabled then
        listView:setScrollBarEnabled(false)
    end
    listView:setContentSize(cc.size(870, 500))
    listView:setPosition(cc.p(235, 170))
    parent:addChild(listView)

    local chargeInfoList = self.mChargeInfoList or {}
    local chargeCount = table.maxn(chargeInfoList)
    local rowCount = math.ceil(chargeCount / 5)
    for rowIndex = 1, rowCount do
        local row = ccui.Layout:create()
        row:setContentSize(cc.size(870, 250))

        local firstIndex = (rowIndex - 1) * 5 + 1
        local lastIndex = math.min(rowIndex * 5, chargeCount)
        for index = firstIndex, lastIndex do
            local column = (index - 1) % 5
            local x = 87 + column * 174
            self:createPackTile(row, chargeInfoList[index], index, x, 126)
        end

        listView:pushBackCustomItem(row)
    end

    local note = ui.newLabel({
        text = "Thanh toán xong kim cương vào thẳng tài khoản. Nhãn X2 chỉ tính cho lần mua đầu của mỗi gói.",
        font = _FONT_TITLE,
        size = 19,
        color = PAY_BROWN,
        needOutLine = false,
    })
    note:setAnchorPoint(cc.p(0.5, 0.5))
    note:setPosition(cc.p(670, 154))
    parent:addChild(note)
end

function RechargeScene:createPackTile(row, info, index, x, y)
    local bg = payCard(row, 164, 240, x, y)

    if self.mRechargeList and #self.mRechargeList > 0 then
        local rechargeInfo = self.mRechargeList[math.min(#self.mRechargeList, index)]
        if rechargeInfo and rechargeInfo.icon then
            local icon = cc.Sprite:create(rechargeInfo.icon)
            if icon then
                icon:setScale(0.62)
                icon:setPosition(cc.p(x, y + 50))
                row:addChild(icon)
            end
        end
    end

    local pointLabel = createFancyText(string.formatNumberThousands(info.GamePoint) .. " KC", "gold", 27)
    pointLabel:setPosition(cc.p(x, y - 22))
    row:addChild(pointLabel)

    if (tonumber(info.GiveGamePoint) or 0) > 0 then
        local giftLabel = ui.newLabel({
            text = "Tặng thêm " .. string.formatNumberThousands(info.GiveGamePoint),
            font = _FONT_TITLE,
            size = 18,
            color = cc.c3b(124, 255, 96),
            needOutLine = true,
            outlineColor = cc.c3b(10, 30, 12),
            outlineSize = 2,
        })
        giftLabel:setAnchorPoint(cc.p(0.5, 0.5))
        giftLabel:setPosition(cc.p(x, y - 48))
        row:addChild(giftLabel)
    end

    local price
    if (tonumber(info.PriceVnd) or 0) > 0 then
        price = FormatRechargeVnd(info.PriceVnd)
    else
        price = getCurrencyUnit() .. tostring(info.ChargePoint)
    end

    local chargeOpen = NetworkResData:moduleIsOpenInServer(ModuleSub.eCharge)
    local buyButton = ui.newButton({
        normalImage = chargeOpen == false and "c_84.png" or "c_77.png",
        position = cc.p(x, y - 84),
        clickAction = function()
            if NetworkResData:moduleIsOpenInServer(ModuleSub.eCharge) == false then
                ui.showFlashView({parent = self, image = nil, text = TR("暂未开放充值")})
                return
            end
            self:openVietQRCheckout({
                ProductId = info.ProductId,
                ChargePoint = info.ChargePoint,
                IsMonthCard = false,
            })
        end,
    })
    local buySize = buyButton:getContentSize()
    local priceLabel = createFancyText(price, "white", 24)
    priceLabel:setPosition(cc.p(buySize.width / 2, buySize.height / 2 + 1))
    buyButton:addChild(priceLabel)
    buyButton:setScale(0.84)
    row:addChild(buyButton)

    if info.IsFirst and NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
        local ribbonImage = nil
        if info.Ratio == 2 then
            ribbonImage = "sc_16.png"
        elseif info.Ratio == 3 then
            ribbonImage = "sc_19.png"
        end
        if ribbonImage then
            local ribbon = cc.Sprite:create(ribbonImage)
            ribbon:setScale(0.72)
            ribbon:setPosition(cc.p(x + 29, y + 97))
            row:addChild(ribbon)
        end
    end
end

function RechargeScene:refreshRechargeView()
    if self.mPageKey == "pack" then
        self:reloadPage()
    end
end

-- Tab VIP: chọn từng cấp để xem quà VIP, quà mỗi ngày và đặc quyền của cấp đó
local function vipCreateLayout(width, height)
    local layout = ccui.Layout:create()
    layout:setContentSize(cc.size(width, height))
    return layout
end

local function vipPushTitle(body, text, note)
    local row = vipCreateLayout(868, 42)

    local background = ui.newSprite("side_btn_normal.png")
    background:setScale(0.48)
    background:setPosition(cc.p(90, 21))
    row:addChild(background)

    local label = ui.newLabel({
        text = text,
        font = _FONT_PANGWA,
        size = 20,
        color = cc.c3b(255, 236, 170),
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
    })
    label:setAnchorPoint(cc.p(0.5, 0.5))
    label:setPosition(cc.p(90, 22))
    row:addChild(label)

    if note then
        local noteLabel = ui.newLabel({
            text = note,
            font = _FONT_TITLE,
            size = 19,
            color = PAY_BROWN,
            needOutLine = false,
        })
        noteLabel:setAnchorPoint(cc.p(0, 0.5))
        noteLabel:setPosition(cc.p(182, 21))
        row:addChild(noteLabel)
    end

    body:pushBackCustomItem(row)
end

local function vipResourceCount(resources)
    if not resources then
        return 0
    end
    return table.maxn(resources)
end

local function vipPushCardRows(body, resources, target)
    local count = vipResourceCount(resources)
    local rowCount = math.ceil(count / 6)

    for rowIndex = 0, rowCount - 1 do
        local row = vipCreateLayout(868, 120)

        for col = 1, 6 do
            local resourceIndex = rowIndex * 6 + col
            if resourceIndex <= count then
                local item = resources[resourceIndex]
                local resourceTypeSub = item.resourceTypeSub or item.resourcetypeSub or item.outputTypeID
                local modelId = item.modelId or item.outputModelID
                local num = item.num or item.count or item.outputNum
                local card = createCardNode({
                    resourceTypeSub = resourceTypeSub,
                    modelId = modelId,
                    num = num,
                    cardShowAttrs = {
                        CardShowAttr.eBorder,
                        CardShowAttr.eNum
                    },
                    isTouch = true,
                    target = target
                })

                local x = 72 + (col - 1) * 144
                if card then
                    card:setScale(0.76)
                    card:setPosition(cc.p(x, 82))
                    row:addChild(card)
                end

                local nameLabel = ui.newLabel({
                    text = GetResourceName(resourceTypeSub, modelId),
                    font = _FONT_TITLE,
                    size = 18,
                    color = PAY_BROWN,
                    needOutLine = false,
                    align = ui.TEXT_ALIGN_CENTER,
                    dimensions = cc.size(138, 0),
                })
                nameLabel:setAnchorPoint(cc.p(0.5, 1))
                nameLabel:setPosition(cc.p(x, 43))
                row:addChild(nameLabel)
            end
        end

        body:pushBackCustomItem(row)
    end
end

local function vipPushTextRow(body, text)
    local label = ui.newLabel({
        text = text,
        font = _FONT_TITLE,
        size = 21,
        color = PAY_BROWN,
        needOutLine = false,
    })
    label:setMaxLineWidth(830)
    label:setAnchorPoint(cc.p(0, 1))

    local height = label:getContentSize().height + 10
    local row = vipCreateLayout(868, height)
    label:setPosition(cc.p(16, height - 5))
    row:addChild(label)
    body:pushBackCustomItem(row)
end

function RechargeScene:createVipPage(root)
    local parent = cc.Node:create()
    parent:setPosition(cc.p(224, 135))
    root:addChild(parent)

    self.mVipHead = cc.Node:create()
    parent:addChild(self.mVipHead, 2)

    self.mVipExpProg = require("Common.ProgressBar").new({
        bgImage = "sc_11.png",
        barImage = "sc_12.png",
        showVnd = true,
        currValue = 0,
        maxValue = 100,
        barType = ProgressBarType.eHorizontal,
        needLabel = false,
        font = _FONT_PANGWA,
        color = ColorList.ccWhite,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
    })
    self.mVipExpProg:setPosition(cc.p(560, 484))
    self.mVipExpProg:setScaleX(0.8)
    self.mVipExpProg.mProgressTimer:setScale(1)
    parent:addChild(self.mVipExpProg)

    self.mVipExpLabel = ui.newLabel({
        text = "",
        font = _FONT_TITLE,
        size = 19,
        color = PAY_BROWN,
        needOutLine = false,
    })
    self.mVipExpLabel:setAnchorPoint(cc.p(0.5, 0.5))
    self.mVipExpLabel:setPosition(cc.p(560, 512))
    parent:addChild(self.mVipExpLabel)

    self.mTargetVipLvLabel = ui.newLabel({
        text = "",
        font = _FONT_TITLE,
        size = 19,
        color = PAY_BROWN,
        needOutLine = false,
    })
    self.mTargetVipLvLabel:setAnchorPoint(cc.p(0, 0.5))
    self.mTargetVipLvLabel:setPosition(cc.p(136, 484))
    parent:addChild(self.mTargetVipLvLabel)

    self.mVipNameHolder = cc.Node:create()
    self.mVipNameHolder:setPosition(cc.p(136, 512))
    parent:addChild(self.mVipNameHolder)

    payCard(parent, 868, 66, 446, 428)
    self.mVipStripMarks = {}
    self.mVipStrip = ccui.ListView:create()
    self.mVipStrip:setDirection(ccui.ScrollViewDir.horizontal)
    self.mVipStrip:setBounceEnabled(true)
    if self.mVipStrip.setScrollBarEnabled then
        self.mVipStrip:setScrollBarEnabled(false)
    end
    self.mVipStrip:setItemsMargin(2)
    self.mVipStrip:setContentSize(cc.size(814, 58))
    self.mVipStrip:setPosition(cc.p(39, 399))
    parent:addChild(self.mVipStrip)


    for lv = 1, self.mMaxVip do
        local vipLevel = lv
        local item = ccui.Layout:create()
        item:setContentSize(cc.size(66, 58))
        item:setTouchEnabled(true)

        local mark = cc.LayerColor:create(cc.c4b(255, 206, 60, 170), 66, 58)
        mark:setAnchorPoint(cc.p(0, 0))
        mark:setPosition(cc.p(0, 0))
        mark:setVisible(false)
        item:addChild(mark)
        self.mVipStripMarks[vipLevel] = mark

        local badge = createVipBadge(vipLevel, 42)
        if badge then
            if badge.mBadgeWidth > 60 then
                badge = createVipBadge(vipLevel, 42 * 60 / badge.mBadgeWidth)
            end
            if badge then
                badge:setPosition(cc.p(33, 29))
                item:addChild(badge)
            end
        end

        item:addTouchEventListener(function(sender, eventType)
            if eventType == ccui.TouchEventType.ended then
                local began = sender:getTouchBeganPosition()
                local ended = sender:getTouchEndPosition()
                if math.abs(ended.x - began.x) < 18 then
                    self:selectVipLevel(vipLevel)
                end
            end
        end)

        self.mVipStrip:pushBackCustomItem(item)
    end

    self.mVipBody = ccui.ListView:create()
    self.mVipBody:setDirection(ccui.ScrollViewDir.vertical)
    self.mVipBody:setBounceEnabled(true)
    if self.mVipBody.setScrollBarEnabled then
        self.mVipBody:setScrollBarEnabled(false)
    end
    self.mVipBody:setContentSize(cc.size(868, 382))
    self.mVipBody:setPosition(cc.p(12, 10))
    parent:addChild(self.mVipBody)

    local buyVipBtn = ui.newButton({
        normalImage = "c_77.png",
        position = cc.p(802, 498),
        text = TR("Đến mua quà VIP"),
        fontSize = 22,
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        clickAction = function()
            -- Cửa hàng luôn mở trang Vật Phẩm trước, nên chuyển sang trang quà VIP sau khi vào.
            local shop = require("Store.StoreScene").new()
            local openShop = shop.onEnterTransitionFinish
            shop.onEnterTransitionFinish = function(scene, ...)
                if openShop then openShop(scene, ...) end
                if not tolua.isnull(scene) then
                    scene:setCurrentPage(3)
                end
            end
            game.replaceScene(shop, "CCtransitionCrossFade", 0.15)
        end,
    })
    buyVipBtn:setScale(0.8)
    parent:addChild(buyVipBtn)

    Notification:registerAutoObserver(self.mVipHead, function()
        self:updateLayer()
    end, {EventsName.eVip})

    local level = math.max(1, math.min(self.mCurSelVipLv, self.mMaxVip))
    self:selectVipLevel(level)

    local percent = math.max(0, math.min(100, (level - 6.5) / math.max(1, self.mMaxVip - 12) * 100))
    if self.mVipStrip.forceDoLayout then
        self.mVipStrip:forceDoLayout()
    end
    self.mVipStrip:jumpToPercentHorizontal(percent)
end

function RechargeScene:selectVipLevel(level)
    self.mCurSelVipLv = level
    for lv, mark in ipairs(self.mVipStripMarks) do
        mark:setVisible(lv == level)
    end
    self:updateLayer()
    self:fillVipBody(level)
end

local function vipIntroText(intro, level)
    if level >= SUPER_VIP_LEVEL then
        intro = string.gsub(intro, "Quà VIP ({%x+})" .. level .. "{", "Quà SVIP %1" .. (level - SUPER_VIP_LEVEL + 1) .. "{")
    end
    intro = string.gsub(intro, "%%({%x+})%%", "%%%1")
    return intro
end

function RechargeScene:fillVipBody(level)
    self.mVipBody:removeAllItems()

    local goodsInfo = VipModel.items[level]
    local goodsList = goodsInfo and GoodsOutputRelation.items[goodsInfo.vipGoodsModelID] or {}
    if vipResourceCount(goodsList) > 0 then
        vipPushTitle(self.mVipBody, "Quà VIP", "mua ở cửa hàng bằng kim cương")
        vipPushCardRows(self.mVipBody, goodsList, self)
    end

    local welfareInfo = VipWelfareModel.items[level]
    local welfareList = welfareInfo and AnalysisStrResList(welfareInfo.resourceList) or {}
    if vipResourceCount(welfareList) > 0 then
        vipPushTitle(self.mVipBody, "Quà mỗi ngày", "nhận ở HĐ Đặc Sắc, mục Phúc Lợi Hội Viên")
        vipPushCardRows(self.mVipBody, welfareList, self)
    end

    local introList = VipLvIntroRelation.items[level] or {}
    local introCount = table.maxn(introList)
    local hasIntro = false
    for i = 1, introCount do
        local intro = introList[i] and introList[i].intro
        if intro ~= nil and intro ~= "" then
            hasIntro = true
            break
        end
    end

    if hasIntro then
        vipPushTitle(self.mVipBody, "Đặc quyền")
        for i = 1, introCount do
            local intro = introList[i] and introList[i].intro
            if intro ~= nil and intro ~= "" then
                vipPushTextRow(self.mVipBody, vipIntroText(intro, level))
            end
        end
    end

    if self.mVipBody.forceDoLayout then
        self.mVipBody:forceDoLayout()
    end
    self.mVipBody:jumpToTop()
end

-- 创建页面左面部分累计充值页签
function RechargeScene:createLeftRechargeTotal(parent, parentSize, activityId)
    local tempTotalInfo = self.mChargeTotalInfo and self.mChargeTotalInfo[activityId]
    if not tempTotalInfo then
        self:requestChargeTotalInfo(activityId)
        return
    end

    -- 活动倒计时（活动倒计时）
    local tempLabel = ui.newLabel({
        text = TR("{7rdj_20.png}活动倒计时："),
        x = 25,
        y = parentSize.height - 60,
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccGold,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)

    -- 倒计时
    local timeOutSprite = cc.Sprite:create("sc_25.png")
    timeOutSprite:setAnchorPoint(cc.p(0, 0.5))
    timeOutSprite:setPosition(cc.p(parentSize.width * 0.43, parentSize.height - 60))
    parent:addChild(timeOutSprite)

    local timeOutLabel = ui.newLabel({
        text = TR("0天 00:00:00"),
        x = parentSize.width * 0.43,
        y = parentSize.height - 60,
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccBlue,
        needOutLine = true,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    timeOutLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(timeOutLabel)

    -- 活动奖励进度提示（累计充值）
    local tempLabel = ui.newLabel({
        text = TR("累计充值"),
        x = 25,
        y = parentSize.height - 100,
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccGold,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)
    -- 活动奖励进度
    local tempProg = require("Common.ProgressBar").new({
        bgImage = "sc_11.png",
        barImage = "sc_12.png",
        showVnd = true,
        currValue = 0,  -- 当前进度
        maxValue = 100, -- 最大值
        barType = ProgressBarType.eHorizontal, -- 进度条类型，水平进度／垂直进度条，取值为ProgressBarType的枚举值。
        needLabel = true,   -- 是否需要文字显示进度
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline
    })
    tempProg:setScale(0.8)
    tempProg:setPosition(cc.p(parentSize.width * 0.65, parentSize.height - 100))
    parent:addChild(tempProg)

    -- 创建左箭头
    local leftSprite = cc.Sprite:create("c_59.png")
    leftSprite:setPosition(cc.p(15, parentSize.height * 0.45))
    parent:addChild(leftSprite, 2)

    -- 创建右箭头
    local rightSprite = cc.Sprite:create("c_29.png")
    rightSprite:setPosition(cc.p(parentSize.width - 15, parentSize.height * 0.45))
    parent:addChild(rightSprite, 2)

    if tempTotalInfo.ChargeTotalDrawNums and #tempTotalInfo.ChargeTotalDrawNums > 0 then
        -- 设置倒计时
        local array = {
            cc.DelayTime:create(0.5),
            cc.CallFunc:create(function()
                local tempTime = tempTotalInfo.HLHKTotalRecharge - NetworkResData:getCurrentTime()
                local tempStr = formatTime(tempTime)
                timeOutLabel:setString(tempStr)
            end)
        }
        timeOutSprite:runAction(cc.RepeatForever:create(cc.Sequence:create(array)))
        -- 设置领取奖励的默认进度
        tempProg:setMaxValue(RechargeTierIdToVnd(tempTotalInfo.ChargeTotalDrawNums[1].Id))
        tempProg:setCurrValue(tempTotalInfo.ChargeTotalReward or 0)

        -- 创建奖励列表
        local sliderSize = cc.size(parentSize.width * 0.9, parentSize.height * 0.7)
        local tempSliderView = require("Common.SliderTableView").new({
            width = sliderSize.width,
            height = sliderSize.height,
            isVertical = false,
            selectIndex = 0,
            selItemOnMiddle = true,
            disableOutsideClick = false,
            itemCountOfSlider = function()
                return #tempTotalInfo.ChargeTotalDrawNums or 0
            end,
            itemSizeOfSlider = function()
                return sliderSize.width, sliderSize.height
            end,
            sliderItemAtIndex = function(pSender, itemNode, itemIndex, isSelected)
                local tempItem = tempTotalInfo.ChargeTotalDrawNums[itemIndex + 1]
                local resourceList = tempItem.ResourceList

                local itemCount = #resourceList
                for index, item in ipairs(resourceList) do
                    local tempPosX, tempPosY
                    if itemCount < 5 then
                        tempPosX = sliderSize.width / 2 - ((itemCount + 1) / 2 - index) * 97
                        tempPosY = sliderSize.height * 0.57
                    else
                        tempPosX = 55 + ((index - 1) % 4) * 97
                        tempPosY = sliderSize.height - 80 - math.floor((index - 1) / 4) * 130
                    end
                    --创建卡牌
                    local tempCard = createCardNode({
                        resourceTypeSub = item.ResourceTypeSub, -- 资源类型
                        modelId = item.ModelId,  -- 模型Id
                        num = item.Count, -- 资源数量
                        cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eName, CardShowAttr.eNum}, -- 卡牌上需要显示的属性，枚举 CardShowAttr 值的集合
                        isTouch = true, --是否可点击
                        target = self, --该界面弹出的父节点
                    })
                    tempCard:setScale(0.9)
                    tempCard:setPosition(cc.p(tempPosX, tempPosY))
                    itemNode:addChild(tempCard)
                end

                -- 领取按钮
                local tempBtn = ui.newButton({
                    normalImage = (tempItem.Status == 1) and "c_7.png" or "c_84.png",
                    position = cc.p(sliderSize.width * 0.5, 40),
                    text = (tempItem.Status ~= 2) and TR("领取") or TR("已领取"),
                    fontSize = 22,
                    textColor = ColorList.ccWhite,
                    outlineColor = ColorList.ccOutline,
                    clickAction = function()
                        if tempItem.Status ~= 1 then
                            if tempItem.Status == 0 then  -- 不可领取
                                ui.showFlashView({parent = self, text = string.format("Tích nạp đủ %s để nhận quà.", FormatRechargeVnd(RechargeTierIdToVnd(tempItem.Id))),})
                            elseif tempItem.Status == 2 then  -- 以领取
                                ui.showFlashView({parent = self, text = TR("该奖励已领取"),})
                            end

                            return
                        end
                        self:requestDrawChargeTotalReward(activityId, tempItem.Id)
                    end
                })
                itemNode:addChild(tempBtn)
            end,
            selectItemChanged = function(sender, index)
                local tempItem = tempTotalInfo.ChargeTotalDrawNums[index + 1]
                if tempItem then
                    tempProg:setMaxValue(RechargeTierIdToVnd(tempItem.Id))
                    tempProg:setCurrValue(tempTotalInfo.ChargeTotalReward or 0)
                end
            end
        })
        tempSliderView:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.4))
        parent:addChild(tempSliderView)
    end
end

-- 创建页面左边部分单笔充值页签
function RechargeScene:createLeftSingleRecharge(parent, parentSize, activityId)
    local tempSingleInfo = self.mChargeSingleInfo and self.mChargeSingleInfo[activityId]
    if not tempSingleInfo then
        self:requestChargeSingleInfo(activityId)
        return
    end
    --
    local tempSprite = cc.Sprite:create("sc_53.png")
    tempSprite:setPosition(cc.p(parentSize.width / 2, parentSize.height * 0.67))
    parent:addChild(tempSprite)

    -- 活动倒计时（活动倒计时）
    local tempLabel = ui.newLabel({
        text = TR("{7rdj_20.png}活动倒计时："),
        x = 25,
        y = parentSize.height - 60,
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccGold,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)

    -- 倒计时
    local timeOutSprite = cc.Sprite:create("sc_25.png")
    timeOutSprite:setAnchorPoint(cc.p(0, 0.5))
    timeOutSprite:setPosition(cc.p(parentSize.width * 0.43, parentSize.height - 60))
    parent:addChild(timeOutSprite)
    --
    local timeOutLabel = ui.newLabel({
        text = TR("0天 00:00:00"),
        x = parentSize.width * 0.43,
        y = parentSize.height - 60,
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccBlue,
        needOutLine = true,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    timeOutLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(timeOutLabel)

    -- 活动提示
    local maxSingleLabel = ui.newLabel({
        text = string.format("Nạp một lần {FBFE00}%s{FFFFFF} để nhận quà", FormatRechargeVnd(100000)),
        x = parentSize.width / 2,
        y = parentSize.height * 0.45,
        font = _FONT_DEFAULT,
        size = 22,
        color = ColorList.ccWhite,
        needOutLine = true,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    parent:addChild(maxSingleLabel)

    -- 单笔充值只会有一档，如果一个活动存在多档的情况,这里做了容错
    if tempSingleInfo.ChargeSingleDrawNums and #tempSingleInfo.ChargeSingleDrawNums > 0 then
        -- 设置倒计时
        local array = {
            cc.DelayTime:create(0.5),
            cc.CallFunc:create(function()
                local tempTime = tempSingleInfo.HLHKSingleRecharge - NetworkResData:getCurrentTime()
                local tempStr = formatTime(tempTime)
                timeOutLabel:setString(tempStr)
            end)
        }
        timeOutSprite:runAction(cc.RepeatForever:create(cc.Sequence:create(array)))

        -- 设置领取奖励的需要的钻石
        local tempItem = tempSingleInfo.ChargeSingleDrawNums[1]
        if tempItem then
            maxSingleLabel:setString(string.format("Nạp một lần {FBFE00}%s{FFFFFF} để nhận quà",
                FormatRechargeVnd(RechargeTierIdToVnd(tempItem.Id))))
        end

        -- 创建奖励列表
        local sliderSize = cc.size(parentSize.width * 0.9, parentSize.height * 0.4)
        local tempSliderView = require("Common.SliderTableView").new({
            width = sliderSize.width,
            height = sliderSize.height,
            isVertical = false,
            selectIndex = 0,
            selItemOnMiddle = true,
            disableOutsideClick = false,
            itemCountOfSlider = function()
                return #tempSingleInfo.ChargeSingleDrawNums or 0
            end,
            itemSizeOfSlider = function()
                return sliderSize.width, sliderSize.height
            end,
            sliderItemAtIndex = function(pSender, itemNode, itemIndex, isSelected)
                local tempItem = tempSingleInfo.ChargeSingleDrawNums[itemIndex + 1]
                local resourceList = tempItem.ResourceList

                local itemCount = #resourceList
                for index, item in ipairs(resourceList) do
                    local tempPosX, tempPosY
                    if itemCount < 5 then
                        tempPosX = sliderSize.width / 2 - ((itemCount + 1) / 2 - index) * 97
                        tempPosY = sliderSize.height * 0.7
                    else
                        tempPosX = 55 + ((index - 1) % 4) * 97
                        tempPosY = sliderSize.height - 50 - math.floor((index - 1) / 4) * 130
                    end
                    --创建卡牌
                    local tempCard = createCardNode({
                        resourceTypeSub = item.ResourceTypeSub, -- 资源类型
                        modelId = item.ModelId,  -- 模型Id
                        num = item.Count, -- 资源数量
                        cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eName, CardShowAttr.eNum}, -- 卡牌上需要显示的属性，枚举 CardShowAttr 值的集合
                        isTouch = true, --是否可点击
                        target = self, --该界面弹出的父节点
                    })
                    tempCard:setScale(0.9)
                    tempCard:setPosition(cc.p(tempPosX, tempPosY))
                    itemNode:addChild(tempCard)
                end

                -- 领取按钮
                local tempBtn = ui.newButton({
                    normalImage = (tempItem.Status == 1) and "c_7.png" or "c_84.png",
                    position = cc.p(sliderSize.width * 0.5, 35),
                    text = (tempItem.Status ~= 2) and TR("领取") or TR("已领取"),
                    fontSize = 22,
                    textColor = ColorList.ccWhite,
                    outlineColor = ColorList.ccOutline,
                    clickAction = function()
                        if tempItem.Status ~= 1 then
                            if tempItem.Status == 0 then  -- 不可领取
                                ui.showFlashView({parent = self, text = string.format("Nạp một lần %s để nhận quà.", FormatRechargeVnd(RechargeTierIdToVnd(tempItem.Id))),})
                            elseif tempItem.Status == 2 then  -- 以领取
                                ui.showFlashView({parent = self, text = TR("该奖励已领取"),})
                            end

                            return
                        end
                        self:requestDrawSingleChargeReward(activityId, tempItem.Id)
                    end
                })
                itemNode:addChild(tempBtn)
            end,
            selectItemChanged = function(sender, index)
                local tempItem = tempSingleInfo.ChargeSingleDrawNums[index + 1]
                if tempItem then
                    maxSingleLabel:setString(string.format("Nạp một lần {FBFE00}%s{FFFFFF} để nhận quà",
                        FormatRechargeVnd(RechargeTierIdToVnd(tempItem.Id))))
                end
            end
        })
        tempSliderView:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.2))
        parent:addChild(tempSliderView)
        if #tempSingleInfo.ChargeSingleDrawNums == 1 then -- 如果只有一条就不让其滑动
            tempSliderView:setTouchEnabled(false)
        end
    end
end

-- 创建页面左边部分天数累计页签
function RechargeScene:createLeftChargeDays(parent, parentSize, activityId)
    local tempDaysInfo = self.mChargeDaysInfo and self.mChargeDaysInfo[activityId]

    for i, v in pairs(tempDaysInfo or {}) do
        if v.ActivityId == activityId then
            tempDaysInfo = v
            break
        end
    end
    if not tempDaysInfo then
        self:requestChargeDaysInfo(activityId)
        return
    end

    --
    local tempSprite = cc.Sprite:create("sc_55.png")
    tempSprite:setPosition(cc.p(parentSize.width / 2, parentSize.height * 0.67))
    parent:addChild(tempSprite)

    -- 活动倒计时（活动倒计时）
    local tempLabel = ui.newLabel({
        text = TR("{7rdj_20.png}活动倒计时："),
        x = 25,
        y = parentSize.height - 60,
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccGold,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(tempLabel)

    -- 倒计时
    local timeOutSprite = cc.Sprite:create("sc_25.png")
    timeOutSprite:setAnchorPoint(cc.p(0, 0.5))
    timeOutSprite:setPosition(cc.p(parentSize.width * 0.43, parentSize.height - 60))
    parent:addChild(timeOutSprite)
    --
    local timeOutLabel = ui.newLabel({
        text = TR("0天 00:00:00"),
        x = parentSize.width * 0.43,
        y = parentSize.height - 60,
        font = _FONT_TITLE,
        size = 22,
        color = ColorList.ccBlue,
        needOutLine = true,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    timeOutLabel:setAnchorPoint(cc.p(0, 0.5))
    parent:addChild(timeOutLabel)

    -- 提示信息
    local chargeDaysHintLabel = ui.newLabel({
        text = TR("累积充值达到一定天数，就可领取对应天数奖励"),
        x = parentSize.width / 2,
        y = parentSize.height * 0.45,
        font = _FONT_DEFAULT,
        size = 22,
        color = ColorList.ccWhite,
        needOutLine = true,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    chargeDaysHintLabel:setMaxLineWidth(parentSize.width * 0.8)
    parent:addChild(chargeDaysHintLabel)

    dump(tempDaysInfo)
    if tempDaysInfo.ChargeDaysDrawNums and #tempDaysInfo.ChargeDaysDrawNums > 0 then
        -- 设置倒计时
        local array = {
            cc.DelayTime:create(0.5),
            cc.CallFunc:create(function()
                local tempTime = tempDaysInfo.ChargeDaysEndTime - NetworkResData:getCurrentTime()
                local tempStr = formatTime(tempTime)
                timeOutLabel:setString(tempStr)
            end)
        }
        timeOutSprite:runAction(cc.RepeatForever:create(cc.Sequence:create(array)))

        -- 获取默认显示的条目的Index
        local function getDefaultViewIndex()
            for index, item in ipairs(tempDaysInfo.ChargeDaysDrawNums) do
                if item.Status == 0 or item.Status == 1 then  -- 0:不能领取,1:能够领取,2:已经领取
                    return index
                end
            end
            return 1
        end

        local defaultViewIndex = getDefaultViewIndex()
        local tempItem = tempDaysInfo.ChargeDaysDrawNums[defaultViewIndex]

        -- 创建奖励列表
        local sliderSize = cc.size(parentSize.width * 0.9, parentSize.height * 0.4)
        local tempSliderView = require("Common.SliderTableView").new({
            width = sliderSize.width,
            height = sliderSize.height,
            isVertical = false,
            selectIndex = defaultViewIndex - 1,
            selItemOnMiddle = true,
            disableOutsideClick = false,
            itemCountOfSlider = function()
                return #tempDaysInfo.ChargeDaysDrawNums
            end,
            itemSizeOfSlider = function()
                return sliderSize.width, sliderSize.height
            end,
            sliderItemAtIndex = function(pSender, itemNode, itemIndex, isSelected)
                local tempItem = tempDaysInfo.ChargeDaysDrawNums[itemIndex + 1]
                local resourceList = tempItem.ResourceList

                local tempPosX, tempPosY = 50, sliderSize.height * 0.7
                -- 当前可以领取奖励第的天数或者当前可以充值的天数
                local tempSprite = cc.Sprite:create("c_60.png")
                tempSprite:setScale(0.5)
                tempSprite:setPosition(cc.p(tempPosX, tempPosY))
                itemNode:addChild(tempSprite)
                --
                local tempLabel = ui.newLabel({
                    text = string.format(TR("第%d天"), tempItem.Id),
                    font = _FONT_TITLE,                 -- 显示的字体, 默认为 _FONT_DEFAULT
                    size = 24,                          -- 显示字体的大小,默认为24号字
                    color = cc.c3b(0xFB, 0xFE, 0x00),   -- 显示的颜色，默认为 ColorList.ccWhite
                    needOutLine = true,                  -- 是否需要描边
                    align = ui.TEXT_ALIGN_CENTER,       -- 水平对齐方式, 默认为 ui.TEXT_ALIGN_LEFT
                    valign = ui.TEXT_VALIGN_CENTER,     -- 垂直对齐方式，默认为 ui.TEXT_VALIGN_CENTER
                    x = tempPosX - 10,                             -- x坐标， 默认为0
                    y = tempPosY,                       -- y坐标，默认为0
                })
                itemNode:addChild(tempLabel)

                local itemCount = #resourceList
                for index, item in ipairs(resourceList) do
                    local tempPosX, tempPosY
                    tempPosX = 130 + ((index - 1) % 3) * 97
                    if itemCount < 4 then
                        tempPosY = sliderSize.height * 0.7
                    else
                        tempPosY = sliderSize.height - 50 - math.floor((index - 1) / 3) * 130
                    end
                    --创建卡牌
                    local tempCard = createCardNode({
                        resourceTypeSub = item.ResourceTypeSub, -- 资源类型
                        modelId = item.ModelId,  -- 模型Id
                        num = item.Count, -- 资源数量
                        cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eName, CardShowAttr.eNum}, -- 卡牌上需要显示的属性，枚举 CardShowAttr 值的集合
                        isTouch = true, --是否可点击
                        target = self, --该界面弹出的父节点
                    })
                    tempCard:setScale(0.9)
                    tempCard:setPosition(cc.p(tempPosX, tempPosY))
                    itemNode:addChild(tempCard)
                end

                -- 领取按钮
                local tempBtn = ui.newButton({
                    normalImage = (tempItem.Status == 1) and "c_7.png" or "c_84.png",
                    position = cc.p(sliderSize.width * 0.5, 35),
                    text = (tempItem.Status ~= 2) and TR("领取") or TR("已领取"),
                    fontSize = 22,
                    textColor = ColorList.ccWhite,
                    outlineColor = ColorList.ccOutline,
                    clickAction = function()
                        if tempItem.Status ~= 1 then
                            if tempItem.Status == 0 then  -- 不可领取
                                ui.showFlashView({parent = self, text = string.format(TR("累计充值{FBFE00}%d天{FFFFFF}可领取该奖励"), tempItem.NeedValue),})
                            elseif tempItem.Status == 2 then  -- 以领取
                                ui.showFlashView({parent = self, text = TR("该奖励已领取"),})
                            end

                            return
                        end
                        self:requestDrawChargeDaysReward(activityId, tempItem.Id)
                    end
                })
                itemNode:addChild(tempBtn)
            end,
            selectItemChanged = function(sender, index)
                -- Todo
            end
        })
        tempSliderView:setPosition(cc.p(parentSize.width * 0.5, parentSize.height * 0.2))
        parent:addChild(tempSliderView)
        if #tempDaysInfo.ChargeDaysDrawNums == 1 then -- 如果只有一条就不让其滑动
            tempSliderView:setTouchEnabled(false)
        end
    end
end

-- 创建页面左边部分月卡页签
local CARD_GOLD = cc.c3b(255, 216, 74)
local CARD_GREEN = cc.c3b(150, 240, 150)
local CARD_ORANGE = cc.c3b(255, 170, 70)
-- Trả về chuỗi thời gian còn lại và màu sắc cảnh báo nếu sắp hết hạn
local function cardLeftText(view)
    if view.leftSeconds < 86400 then
        return "Còn " .. math.ceil(view.leftSeconds / 3600) .. " giờ", view.leftDays <= 3 and CARD_ORANGE or CARD_GREEN
    end
    return "Còn " .. view.leftDays .. " ngày", view.leftDays <= 3 and CARD_ORANGE or CARD_GREEN
end

local function cardLabel(parent, text, x, y, size, color, anchorX, font)
    local label = ui.newLabel({
        text = text or "",
        font = font or _FONT_TITLE,
        size = size or 18,
        color = color or ColorList.ccWhite,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
    })
    label:setAnchorPoint(cc.p(anchorX or 0.5, 0.5))
    label:setPosition(cc.p(x, y))
    parent:addChild(label)
    return label
end

local function cardBorder(parent, w, h, thick)
    local borderColor = cc.c4b(255, 196, 40, 255)
    local strips = {
        {w, thick, 0, h - thick},
        {w, thick, 0, 0},
        {thick, h - thick * 2, 0, thick},
        {thick, h - thick * 2, w - thick, thick},
    }
    for _, strip in ipairs(strips) do
        local edge = cc.LayerColor:create(borderColor, strip[1], strip[2])
        edge:setAnchorPoint(cc.p(0, 0))
        edge:setPosition(cc.p(strip[3], strip[4]))
        parent:addChild(edge, 1)
    end
end

local CARD_PAGE = {
    {name = "Thẻ Thường", module = "eMonthCard30", bonus = "Vàng nhận được +25%"},
    {name = "Thẻ Chí Tôn", module = "eMonthCard50", bonus = "EXP nhận được +10%"},
}

function RechargeScene:getCardView(i)
    local info = self.mMonthCardInfo and self.mMonthCardInfo[i] or {}
    local model = CardModel and CardModel.items and CardModel.items[i]
    local price = tonumber(info.PriceVnd) or 0
    local buyDiamond = tonumber(info.BuyDiamond)
    local days = tonumber(info.ContinueDays)
    local daily = info.DailyReward
    local week = info.WeekReward

    if model then
        if buyDiamond == nil then
            local rewards = AnalysisStrResList(model.buyReward or "")
            for _, reward in ipairs(rewards or {}) do
                if tonumber(reward.resourcetypeSub) == 1111 then
                    buyDiamond = (buyDiamond or 0) + (tonumber(reward.count) or 0)
                end
            end
        end
        days = days or tonumber(model.continueTime) or 0
        daily = daily or model.dailyReward or ""
        week = week or model.weekReward or ""
    end

    buyDiamond = buyDiamond or 0
    days = days or 0
    daily = daily or ""
    week = week or ""

    local dailyDiamond = 0
    for _, reward in ipairs(AnalysisStrResList(daily) or {}) do
        if tonumber(reward.resourcetypeSub) == 1111 then
            dailyDiamond = dailyDiamond + (tonumber(reward.count) or 0)
        end
    end

    local currTime = NetworkResData:getCurrentTime()
    local owned = info.ExpireTime ~= nil and info.ExpireTime > currTime or false
    local leftDays = owned and math.ceil((info.ExpireTime - currTime) / 86400) or 0

    return {
        info = info,
        model = model,
        price = price,
        buyDiamond = buyDiamond,
        days = days,
        daily = daily,
        week = week,
        dailyDiamond = dailyDiamond,
        total = buyDiamond + dailyDiamond * days,
        owned = owned,
        leftDays = leftDays,
        leftSeconds = owned and (info.ExpireTime - currTime) or 0,
        canDaily = owned and info.CanDrawTodayReward or false,
        canWeek = owned and info.CanDrawWeekReward or false,
        streak = owned and (tonumber(info.ContinuousReceiveDays) or 0) or 0,
    }
end

function RechargeScene:createCardPage(parent)
    if not self.mMonthCardInfo then
        self:requestMonthCardInfo()
        return
    end

    local cards = {}
    for i, page in ipairs(CARD_PAGE) do
        local model = CardModel and CardModel.items and CardModel.items[i]
        if model and NetworkResData:moduleIsOpenInServer(ModuleSub[page.module]) then
            cards[#cards + 1] = i
        end
    end

    if #cards == 0 then
        return
    end

    local selected = false
    for _, i in ipairs(cards) do
        if i == self.mCardSel then
            selected = true
            break
        end
    end

    if not selected then
        self.mCardSel = nil
        for _, i in ipairs(cards) do
            local view = self:getCardView(i)
            if view.canDaily or view.canWeek then
                self.mCardSel = i
                break
            end
        end
        self.mCardSel = self.mCardSel or cards[#cards]
    end

    local sel = self.mCardSel
    self:createCardMain(parent, sel)
    self:createCardList(parent, cards, sel)
    self:createCardDays(parent, sel)

    local view = self:getCardView(sel)
    if view.owned and view.info.CanDrawBuyReward then
        self:requestDrawBuyReward(view.model.ID)
    end
end

function RechargeScene:showCardReward(resStr)
    local layer = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = TR("宝箱奖励"),
        middleBtnTitle = TR("确定"),
    })
    layer:showGetGameResoureList(resStr, "Quà trong rương")
    self:addChild(layer)
end

function RechargeScene:createCardMain(parent, i)
    local view = self:getCardView(i)
    local model = view.model
    local box = cc.Node:create()
    box:setPosition(cc.p(236, 330))
    box:setScale(0.965)
    parent:addChild(box)

    local picture = cc.Sprite:create("pay_card_" .. i .. ".jpg")
    picture:setScale(0.6)
    picture:setAnchorPoint(cc.p(0, 0))
    picture:setPosition(cc.p(0, 0))
    box:addChild(picture)

    local summary
    if view.price > 0 then
        summary = "Mua với {ffd84a}" .. FormatRechargeVnd(view.price)
            .. "{ffffff} nhận tổng {ffd84a}"
            .. string.formatNumberThousands(view.total) .. " Kim Cương"
    else
        summary = "Nhận tổng {ffd84a}"
            .. string.formatNumberThousands(view.total) .. " Kim Cương"
    end
    cardLabel(box, summary, 300, 321, 24, ColorList.ccWhite, 0.5, _FONT_TITLE)

    local nameNode = createFancyText(CARD_PAGE[i].name, "gold", 32, 0)
    nameNode:setPosition(cc.p(28, 270))
    box:addChild(nameNode)
    if view.owned then
        local text, color = cardLeftText(view)
        cardLabel(box, text, 330, 270, 18, color, 1, _FONT_TITLE)
    end

    cardLabel(box, "Nhận ngay", 28, 232, 22, ColorList.ccWhite, 0, _FONT_TITLE)
    local buyVal = createFancyText(string.formatNumberThousands(view.buyDiamond) .. " KC", "gold", 24, 1)
    buyVal:setPosition(cc.p(330, 232))
    box:addChild(buyVal)

    cardLabel(box, "Mỗi ngày, trong " .. view.days .. " ngày", 28, 202, 22, ColorList.ccWhite, 0, _FONT_TITLE)
    local dailyVal = createFancyText(string.formatNumberThousands(view.dailyDiamond) .. " KC", "gold", 24, 1)
    dailyVal:setPosition(cc.p(330, 202))
    box:addChild(dailyVal)

    local dailyList = AnalysisStrResList(view.daily)
    for k = 1, math.min(#dailyList, 4) do
        local reward = dailyList[k]
        local node = createCardNode({
            resourceTypeSub = reward.resourcetypeSub,
            modelId = reward.modelId,
            num = reward.count,
            cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum},
            isTouch = true,
            target = self,
        })
        node:setScale(0.66)
        node:setPosition(cc.p(60 + (k - 1) * 78, 146))
        box:addChild(node)
    end

    local bonusText = (view.owned and view.leftDays <= 3) and ("Gia hạn bây giờ vẫn được cộng thêm đủ " .. view.days .. " ngày") or ("Trong thời gian có thẻ: " .. CARD_PAGE[i].bonus)
    local bonusColor = (view.owned and view.leftDays <= 3) and CARD_ORANGE or cc.c3b(190, 226, 255)
    cardLabel(box, bonusText, 28, 96, 19, bonusColor, 0, _FONT_TITLE)

    local function buy()
        if NetworkResData:moduleIsOpenInServer(ModuleSub.eCharge) == false then
            ui.showFlashView({parent = self, text = TR("暂未开放充值")})
            return
        end
        self:openVietQRCheckout({
            CardId = model.ID,
            IsMonthCard = true,
            ChargePoint = model.price,
        })
    end

    if not view.owned then
        local buttonText = "Mua thẻ"
        if view.price > 0 then
            buttonText = "Mua " .. FormatRechargeVnd(view.price)
        end
        local button = ui.newButton({
            normalImage = "c_77.png",
            position = cc.p(120, 46),
            clickAction = buy,
        })
        local btnSize = button:getContentSize()
        local btnLabel = createFancyText(buttonText, "white", 24)
        btnLabel:setPosition(cc.p(btnSize.width / 2, btnSize.height / 2 + 1))
        button:addChild(btnLabel)
        button:setScale(1.05)
        box:addChild(button)
    else
        local dailyButton = ui.newButton({
            normalImage = view.canDaily and "c_77.png" or "c_84.png",
            position = cc.p(104, 46),
            clickAction = function()
                if view.canDaily then
                    self:requestDrawDailyReward(i)
                end
            end,
        })
        local dailySize = dailyButton:getContentSize()
        local dailyLabel = createFancyText(
            view.canDaily and "Nhận hôm nay" or "Đã nhận hôm nay",
            "white",
            view.canDaily and 24 or 19
        )
        dailyLabel:setPosition(cc.p(dailySize.width / 2, dailySize.height / 2 + 1))
        dailyButton:addChild(dailyLabel)
        box:addChild(dailyButton)

        local renewButton = ui.newButton({
            normalImage = "c_8.png",
            position = cc.p(270, 46),
            clickAction = buy,
        })
        local renewSize = renewButton:getContentSize()
        local renewLabel = createFancyText("Gia hạn", "white", 20)
        renewLabel:setPosition(cc.p(renewSize.width / 2, renewSize.height / 2 + 1))
        renewButton:addChild(renewLabel)
        box:addChild(renewButton)
    end

    return box
end

function RechargeScene:createCardList(parent, cards, sel)
    if not self.mMonthCardInfo then
        self:requestMonthCardInfo()
        return
    end

    for k, i in ipairs(cards) do
        local index = i
        local view = self:getCardView(index)
        local x = 826
        local y = 502 - (k - 1) * 171
        local item = ccui.Layout:create()
        item:setContentSize(cc.size(278, 160))
        item:setPosition(cc.p(x, y))
        parent:addChild(item)

        payCard(item, 278, 160, 139, 80)

        if index == sel then
            local glow = ui.newScale9Sprite("c_34.png")
            if type(glow.setCapInsets) == "function" then
                glow:setCapInsets(cc.rect(30, 30, 30, 30))
            end
            glow:setContentSize(cc.size(290, 172))
            glow:setPosition(cc.p(139, 80))
            item:addChild(glow, 3)
        end

        local thumb = cc.Sprite:create("pay_thumb_" .. tostring(index) .. ".jpg")
        if thumb then
            thumb:setScale(0.5)
            thumb:setPosition(cc.p(70, 74))
            item:addChild(thumb)
        end

        local tileName = createFancyText(CARD_PAGE[index].name, "white", 24, 0)
        tileName:setPosition(cc.p(134, 96))
        item:addChild(tileName)
        if view.price and view.price > 0 then
            local priceNode = createFancyText(FormatRechargeVnd(view.price), "gold", 22, 0)
            priceNode:setPosition(cc.p(134, 66))
            item:addChild(priceNode)
        else
            local priceNode = createFancyText("Mua thẻ", "gold", 22, 0)
            priceNode:setPosition(cc.p(134, 66))
            item:addChild(priceNode)
        end
        if view.owned then
            local text, color = cardLeftText(view)
            cardLabel(item, text, 134, 38, 18, color, 0)
        end

        local tag = cc.LayerColor:create(cc.c4b(178, 30, 36, 255), 118, 28)
        tag:setAnchorPoint(cc.p(0, 0))
        tag:setPosition(cc.p(146, 124))
        item:addChild(tag)
        cardLabel(tag, string.formatNumberThousands(view.total) .. " KC", 59, 14, 18, ColorList.ccWhite)

        if view.canDaily or view.canWeek then
            local dot = ui.createBubble({needFlash = false})
            dot:setPosition(cc.p(14, 148))
            item:addChild(dot)
        end

        item:setTouchEnabled(true)
        item:addTouchEventListener(function(sender, eventType)
            if eventType == ccui.TouchEventType.ended then
                local began = sender:getTouchBeganPosition()
                local ended = sender:getTouchEndPosition()
                if math.abs(ended.x - began.x) < 18 then
                    self.mCardSel = index
                    -- dựng lại trang sau khi xử lý chạm xong, vì ô vừa bấm cũng bị thay
                    self:runAction(cc.CallFunc:create(function() self:reloadPage() end))
                end
            end
        end)
    end
end

function RechargeScene:createCardDays(parent, i)
    if not self.mMonthCardInfo then
        self:requestMonthCardInfo()
        return
    end

    local view = self:getCardView(i)
    payCard(parent, 868, 184, 670, 231)

    local title = cardLabel(parent, "PHẦN THƯỞNG HẰNG NGÀY", 258, 300, 22, CARD_GOLD, 0)
    local titleWidth = title:getContentSize().width
    cardLabel(parent, "(làm mới lúc 00:00)", 258 + titleWidth + 10, 300, 17, cc.c3b(200, 196, 214), 0)

    local statusText = "Mua thẻ để mở khoá quà"
    local statusColor = CARD_GOLD
    if view.owned then
        statusText = "Đã nhận liền " .. tostring(view.streak) .. " ngày"
        statusColor = ColorList.ccWhite
    end
    cardLabel(parent, statusText, 1086, 300, 18, statusColor, 1)

    local got = math.min(view.streak or 0, 6)
    for k = 1, 6 do
        local day = k
        local cell = ccui.Layout:create()
        cell:setContentSize(cc.size(108, 132))
        cell:setPosition(cc.p(254 + (k - 1) * 113, 150))
        parent:addChild(cell)

        local isToday = k == got + 1 and view.canDaily
        local done = k <= got
        local bgColor = cc.c4b(255, 255, 255, 22)
        if isToday then
            bgColor = cc.c4b(255, 196, 40, 70)
        end
        local bg = cc.LayerColor:create(bgColor, 108, 132)
        bg:setAnchorPoint(cc.p(0, 0))
        bg:setPosition(cc.p(0, 0))
        cell:addChild(bg)

        if isToday then
            cardBorder(cell, 108, 132, 3)
        end

        cardLabel(cell, "Ngày " .. tostring(k), 54, 118, 18, ColorList.ccWhite)
        local chest = cc.Sprite:create("pay_box_1.png")
        if chest then
            chest:setScale(0.3)
            chest:setPosition(cc.p(54, 74))
            if done or not isToday then
                chest:setOpacity(130)
            end
            cell:addChild(chest)
        end
        cardLabel(cell, string.formatNumberThousands(view.dailyDiamond) .. " KC", 54, 36, 19, cc.c3b(255, 204, 52))
        if done then
            cardLabel(cell, "Đã nhận", 54, 14, 16, CARD_GREEN)
            local tick = cc.Sprite:create("c_47.png")
            if tick then
                tick:setScale(0.45)
                tick:setPosition(cc.p(54, 74))
                cell:addChild(tick)
            end
        elseif isToday then
            cardLabel(cell, "Bấm để nhận", 54, 14, 16, CARD_GOLD)
        end

        cell:setTouchEnabled(true)
        cell:addTouchEventListener(function(sender, eventType)
            if eventType == ccui.TouchEventType.ended then
                local began = sender:getTouchBeganPosition()
                local ended = sender:getTouchEndPosition()
                if math.abs(ended.x - began.x) < 18 then
                    if isToday then
                        self:requestDrawDailyReward(i)
                    else
                        self:showCardReward(view.daily)
                    end
                end
            end
        end)
    end

    local big = ccui.Layout:create()
    big:setContentSize(cc.size(154, 132))
    big:setPosition(cc.p(934, 150))
    parent:addChild(big)

    local bigColor = cc.c4b(255, 255, 255, 22)
    if view.canWeek then
        bigColor = cc.c4b(255, 196, 40, 70)
    end
    local bigBg = cc.LayerColor:create(bigColor, 154, 132)
    bigBg:setAnchorPoint(cc.p(0, 0))
    bigBg:setPosition(cc.p(0, 0))
    big:addChild(bigBg)

    if view.canWeek then
        cardBorder(big, 154, 132, 3)
    end

    cardLabel(big, "Rương Lớn", 77, 118, 18, ColorList.ccWhite)
    local bigChest = cc.Sprite:create("pay_box_2.png")
    if bigChest then
        bigChest:setScale(0.31)
        bigChest:setPosition(cc.p(77, 77))
        if not view.canWeek then
            bigChest:setOpacity(130)
        end
        big:addChild(bigChest)
    end
    cardLabel(big, "Đủ 6 ngày liền", 77, 34, 16, ColorList.ccWhite)
    local weekText = tostring(got) .. "/6 ngày"
    if view.canWeek then
        weekText = "Bấm để nhận"
    end
    cardLabel(big, weekText, 77, 14, 16, CARD_GOLD)

    big:setTouchEnabled(true)
    big:addTouchEventListener(function(sender, eventType)
        if eventType == ccui.TouchEventType.ended then
            local began = sender:getTouchBeganPosition()
            local ended = sender:getTouchEndPosition()
            if math.abs(ended.x - began.x) < 18 then
                if view.canWeek then
                    self:requestDrawWeeklyReward(i)
                else
                    self:showCardReward(view.week)
                end
            end
        end
    end)
end

-- 创建页面左边部分宝库抽奖页签
function RechargeScene:createLeftLuckDraw(parent, parentSize, activityId)
    -- 宝库抽奖背景图
    local tempSprite = cc.Sprite:create("sc_60.png")
    tempSprite:setPosition(cc.p(parentSize.width / 2, parentSize.height / 2))
    parent:addChild(tempSprite)

    -- 跳转到宝库抽奖页面的按钮
    local tempBtn = ui.newButton({
        normalImage = "c_7.png",
        position = cc.p(parentSize.width * 0.5, parentSize.height * 0.42),
        text = TR("前往抽奖"),
        fontSize = 24,
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        clickAction = function()
            game.replaceRootScene(require("TimedActivity.TimedActivityScene").new({moduleID = ModuleSub.eTimedLuckDraw, index = activityId}),"CCTransitionShrinkGrow", 0.2 )
        end
    })
    parent:addChild(tempBtn)
end

---------------------------------------------
calcUpdataVipLvExp = function()
    local player = NetworkResData:getPlayerInfo()
    local nextVipLv = player.Vip + 1
    local item = VipModel.items[nextVipLv]
    if not item then
        return 0,0
    end
    return player.VipEXP, item.expTotal
end

--- 计算达到level等级VIP需要的经验数
calcReachVIPExp = function(level)
    local player = NetworkResData:getPlayerInfo()
    -- 达到level需要的VIP经验数
    local item = VipModel.items[level]
    if item then
        return math.max(item.expTotal - player.VipEXP, 0)
    end
    return 0
end

--- 刷新右边充值产品列表

function RechargeScene:updateLayer()
    self.mPlayerVipLv = NetworkResData:getPlayerInfo().Vip
    if self.mVipHead == nil or tolua.isnull(self.mVipHead) then
        return
    end

    self.mVipHead:removeAllChildren()
    -- ô nền tối để ánh sáng của huy hiệu nổi lên trên giấy sáng
    payCard(self.mVipHead, 112, 76, 68, 498)
    local badge = createVipEmblem(self.mCurSelVipLv, 54)
    if badge then
        badge:setPosition(cc.p(68, 497))
        self.mVipHead:addChild(badge)
    end

    if self.mVipNameHolder then
        local vipName = self.mCurSelVipLv >= SUPER_VIP_LEVEL and
            ("SVIP " .. (self.mCurSelVipLv - SUPER_VIP_LEVEL + 1)) or
            ("VIP " .. self.mCurSelVipLv)
        self.mVipNameHolder:removeAllChildren()
        self.mVipNameHolder:addChild(createFancyText(vipName, "gold", 26, 0))
    end

    local text
    if self.mPlayerVipLv >= self.mCurSelVipLv then
        text = "{1a6a1a}Bạn đã đạt cấp này"
    else
        text = "{4a240c}Cần nạp thêm {b01808}" ..
            FormatRechargeVnd(calcReachVIPExp(self.mCurSelVipLv)) ..
            "{4a240c} để lên cấp này"
    end
    self.mTargetVipLvLabel:setString(text)

    local curExp, maxExp
    if self.mPlayerVipLv < self.mMaxVip then
        curExp, maxExp = calcUpdataVipLvExp()
    else
        curExp = NetworkResData:getPlayerInfo().VipEXP
        maxExp = VipModel.items[self.mMaxVip].expTotal
    end
    self.mVipExpProg:setMaxValue(maxExp)
    self.mVipExpProg:setCurrValue(curExp)
    if self.mVipExpLabel then
        self.mVipExpLabel:setString("Đã nạp " .. FormatRechargeVnd(curExp) .. " / " .. FormatRechargeVnd(maxExp))
    end
end

--- AppStore 或 第三方平台 充值完成后SDK的回调
function RechargeScene:onPurchaseFinish(result, productInfo)
    IPlatform:getInstance():rechargeEnd()
    if result == "Failed" then
        print("recharge failed")
        return
    end

    ---针对AppSrore充值的处理，需要通知我们的充值服务器，充值已经成功
    local partnerID = IPlatform:getInstance():getConfigItem("PartnerID")
    if partnerID == "101" then
        local url = NetworkResData:getServerInfo().ChargeServerUrl
        local cacheData = {
            RechargeUrl = url,
            GameAlias = "QYC",
            ProductID = productInfo.ProductId,
            OrderID = productInfo.OrderID,
            Receipt = result,
            OfficialOrTest = NetworkResData:getServerInfo().OfficialOrTest
        }
        LocalData:saveRechargeLog(cacheData)
        local base64 = CommunicationDataEncodeClass:new()
        base64:SetKey("")
        -- 对输入内容进行一次BASE64编码
        local base64ReceiptData = base64:EncryptDataAndBase64(result, string.len(result))
        local postData = string.format("GameAlias=%s&ProductID=%s&OrderID=%s&ReceiptData=%s&OfficialOrTest=%d",
                "QYC", productInfo.ProductId, productInfo.OrderID, base64ReceiptData, NetworkResData:getServerInfo().OfficialOrTest)
        self:requestRecharege(url, postData)
        return
   end

   -- 非AppStore渠道延迟刷新列表，无需通知我们的充值服务器，直接延迟刷新就可以了
   self:delayRefreshList()
   dump("onPurchaseFinish end")
end

-- 延迟刷新列表
-- @notUseLoadingLayer 是否显示loading界面，默认显示
function RechargeScene:delayRefreshList(notUseLoadingLayer)
    print("delayRefreshList")
    if self.mScheduleHandle then
        return
    end
    if not notUseLoadingLayer then
        LoadingWait:begin(self)
    end
    -- SDK处理完成回调后延迟4秒刷新充值列表
    self.mScheduleHandle = scheduler:scheduleScriptFunc(function()
        if self.mScheduleHandle then
            scheduler:unscheduleScriptEntry(self.mScheduleHandle)
            self.mScheduleHandle = nil

            self.mChargeTotalInfo = nil -- 充值成功后需要重新获取该信息
            self.mChargeSingleInfo = nil -- 充值成功后需要重新获取该信息
            self.mChargeDaysInfo = nil -- 充值成功后需要重新获取该信息
            self.monthCardInfo = nil  --充值成功后需要重新获取该信息

            self:requestGetChargeList(notUseLoadingLayer)
        end
    end, 5.0, false)
end

--- =============================== 服务器请求和响应 ============================

--- Mở popup thanh toán VietQR tự động trực tiếp trong game
function RechargeScene:openVietQRCheckout(reqInfo)
    LoadingWait:begin(self)
    HttpRequest("PlayerCharge", "CreateVietQROrder", {
        ProductId   = reqInfo.ProductId or "",
        CardId      = reqInfo.CardId or 0,
        ChargePoint = reqInfo.ChargePoint or 0,
        IsMonthCard = reqInfo.IsMonthCard == true,
    }, function(response)
        LoadingWait:ends()
        if not response or response.Status ~= 0 or type(response.Value) ~= "table" then
            local msg = (response and (response.Message or response.Msg)) or "Không thể tạo đơn VietQR, vui lòng thử lại!"
            ui.showFlashView({ parent = self, text = tostring(msg) })
            return
        end
        local qrLayer = require("Store.VietQRPayLayer").new({
            order = response.Value,
            onSuccess = function()
                self:requestGetChargeList(true)
                if reqInfo.IsMonthCard then
                    self:requestMonthCardInfo()
                end
            end,
        })
        self:addChild(qrLayer, 200)
    end)
end

--- 获取充值产品列表的服务器请求
function RechargeScene:requestGetChargeList(notUseLoadingLayer)
    if not notUseLoadingLayer then
        LoadingWait:begin(self)
    end
    HttpRequest("PlayerCharge", "GetChargeList", {}, function(response)
        LoadingWait:ends()
        if response.Status == 0 then
            self.mChargeInfoList = response.Value
            self:refreshRechargeView()
            self.mPlayerVipLv = NetworkResData:getPlayerInfo().Vip
            self.mBkgLayer:refreshPlayerAttrs({ResourcetypeSub.eDiamond})

            self:requestFirstRechargeInfo()
            -- 刷新页面左边部分
            self:reloadPage()
        end
    end)
end

--- 请求充值订单ID(请求订单成功后调用AppStore或第三方的充值平台)
--[[
-- 参数
    moduleName: 获取订单信息的模块名
    methodName: 获取订单信息的方法名
    productInfo: 充值档位信息, 如果该信息中 ProductId 为nil，则需要在获取订单信息的接口中返回 ProductId 信息
 ]]
function RechargeScene:requestGenerateOrderID(moduleName, methodName, productInfo)
    LoadingWait:begin(self)
    local product = {
        productInfo.ProductId or productInfo.monthCardId,
        IPlatform:getInstance():getDeviceMAC(),
        IPlatform:getInstance():getDeviceUUID(),
        IPlatform:getInstance():getDeviceIMEI()
    }
    HttpRequest(moduleName, methodName, product, function(response)
        LoadingWait:ends()
        if response.Status == 0 then
            local info = {}
            local serverInfo = NetworkResData:getServerInfo(true)
            local userLoginInfo = NetworkResData:getUserLoginInfo()
            local isMothCard = productInfo.ProductId == nil

            info.MothCard = isMothCard and 1 or 0   -- 是否是月卡
            info.ProductName = TR("钻石")                                    --: 购买产品名称(钻宝、晶石)
            info.ProductID = productInfo.ProductId or response.Value.ProductId     --: 充值档位ID(string)
            info.OrderID = isMothCard and response.Value.OrderId or response.Value --: 订单ID(string)
            info.CurNum = self.mPlayerInfo.Diamond or 0 		            --: 当前(钻宝)数目(int)
            info.BuyNum = productInfo.GamePoint or 1		            --: 购买(钻宝)数目(int)
            info.PresentNum = productInfo.GiveGamePoint or 0	            --: 赠送(钻宝)数目(int)
            info.Price = isMothCard and productInfo.Price or productInfo.ChargePoint or 0	--: 价格(钻)(int)
            info.ServerID = serverInfo.ServerID or 0                  --: 当前服务器ID(int)
            info.ServerName = serverInfo.ServerName or ""	                --: 当前服务器名称(string)
            info.PlayerID = self.mPlayerInfo.PlayerId 	            -- 玩家ID(string)
            info.PlayerLevel = self.mPlayerInfo.Lv  	            --: 玩家等级(int)
            info.PlayerName = self.mPlayerInfo.PlayerName  	        --: 玩家名称(string)
            info.PlayerVipLevel = self.mPlayerInfo.Vip              --: 玩家VIP等级(int)
            info.UserID = userLoginInfo.UserID                      --: SDK用户ID
            info.ExtData = userLoginInfo.ExtraData or ""                 -- 登录服务器时返回的额外信息
            info.NotifyUrl = serverInfo.ChargeServerUrl or ""		    -- 充值回调地址

            local value = json.encode(info)
            dump(value)
            IPlatform:getInstance():recharge(value, function(result)
                local tempInfo = clone(productInfo)
                if isMothCard then
                    productInfo.ProductId = response.ProductId
                end
                tempInfo.OrderID = isMothCard and response.Value.OrderId or response.Value
                self:onPurchaseFinish(result, tempInfo)
            end)
        end
    end)
end

--- 苹果官方充值平台充值成功返回后通知我们的充值服务器
function RechargeScene:requestRecharege(url, postData, productInfo)
    print("requestRecharege, url = ", url)
    LoadingWait:begin(self)
    local xhr = cc.XMLHttpRequest:new()
    xhr.responseType = cc.XMLHTTPREQUEST_RESPONSE_JSON
    local function onResponse(event)
        LoadingWait:ends()
        if event == "SUCCESS" and xhr.status == 200 then
            local res = cjson.decode(xhr.response)
            if res.Code == 0 then
                LocalData:clearRechargeLog(productInfo.OrderID)
                self:delayRefreshList()
                return
            end
            if res.Code == -1 then
                ui.showFlashView({parent = self, image = nil, text = TR("充值服务器未开启")})
            end
        end
    end
    xhr:open("POST", url)
    xhr:registerScriptHandler(onResponse)
    xhr:send(postData)
end

--- 苹果官方充值平台充值成功后没有通知我们的充值服务器的订单需要重新通知
function RechargeScene:retryRequestRecharege()
    print("retryRequestRecharege")
    local base64 = CommunicationDataEncodeClass:new()
    base64:SetKey("")
    self.mCurrentIndex = 1
    LoadingWait:begin(self)
    for i = 1, table.maxn(self.mRechargeLogList) do
        local value = self.mRechargeLogList[i]
        local base64ReceiptData = base64:EncryptDataAndBase64(value.Receipt, string.len(value.Receipt))
        local postData = string.format("GameAlias=%s&ProductID=%s&OrderID=%s&ReceiptData=%s&OfficialOrTest=%d",
            "QYC", value.ProductID, value.OrderID, base64ReceiptData, value.OfficialOrTest)
        local xhr = cc.XMLHttpRequest:new()
        xhr.responseType = cc.XMLHTTPREQUEST_RESPONSE_JSON
        local function onResponses(event)
            if event == "SUCCESS" and xhr.status == 200 then
                dump(xhr.response)
                local res = cjson.decode(xhr.response)
                if res.Code == 0 then
                    print("clear log = ", value.OrderID)
                    LocalData:clearRechargeLog(value.OrderID)
                end
            end
            if self.mCurrentIndex > table.maxn(self.mRechargeLogList) then
                self:delayRefreshList(true)
            end
        end
        xhr:open("POST", value.RechargeUrl)
        xhr:registerScriptHandler(onResponses)
        print("post, ", value.RechargeUrl)
        xhr:send(postData)
        self.mCurrentIndex = self.mCurrentIndex  + 1
    end
end

--- 获取玩家限时活动累积充值信息
function RechargeScene:requestChargeTotalInfo(activityId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "GetChargeTotalInfo", {activityId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value then
            return
        end

        if not self.mChargeTotalInfo then
            self.mChargeTotalInfo = {}
        end
        self.mChargeTotalInfo[activityId] = response.Value
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 领取累积充值礼包
function RechargeScene:requestDrawChargeTotalReward(activityId, rewardId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "DrawChargeTotalReward", {activityId, rewardId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
            return
        end

        local messageBox = require("Common.MessageBoxLayer").new({
            bgImage = "c_43.png",
            title = TR("奖励"),
            closeBtnImage = "c_15.png",
            middleBtnTitle = TR("确定"),
        })
        self:addChild(messageBox)
        messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

        -- 刷新页面Title上的属性
        self.mBkgLayer:refreshPlayerAttrs()

        -- 更新累计充值信息列表中该条目的信息
        local tempDrawNums = self.mChargeTotalInfo and self.mChargeTotalInfo[activityId] and self.mChargeTotalInfo[activityId].ChargeTotalDrawNums
        for index, item in pairs(tempDrawNums or {}) do
            if item.Id == rewardId then
                item.Status = 2  -- 标记为已经领取
                break
            end
        end
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 获取玩家限时活动单笔充值信息
function RechargeScene:requestChargeSingleInfo(activityId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "GetChargeSingleInfo", {activityId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value then
            return
        end

        if not self.mChargeSingleInfo then
            self.mChargeSingleInfo = {}
        end
        self.mChargeSingleInfo[activityId] = response.Value
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 领取单次充值奖励
function RechargeScene:requestDrawSingleChargeReward(activityId, rewardId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "DrawSingleChargeReward", {activityId, rewardId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
            return
        end

        local messageBox = require("Common.MessageBoxLayer").new({
            bgImage = "c_43.png",
            title = TR("奖励"),
            closeBtnImage = "c_15.png",
            middleBtnTitle = TR("确定"),
        })
        self:addChild(messageBox)
        messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

        -- 刷新页面Title上的属性
        self.mBkgLayer:refreshPlayerAttrs()

        -- 更新单笔充值信息列表中该条目的信息
        local tempDrawNums = self.mChargeSingleInfo and self.mChargeSingleInfo[activityId] and self.mChargeSingleInfo[activityId].ChargeSingleDrawNums
        for index, item in pairs(tempDrawNums or {}) do
            if item.Id == rewardId then
                item.Status = 2  -- 标记为已经领取
                break
            end
        end
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 获取玩家累积充值天数信息
function RechargeScene:requestChargeDaysInfo(activityId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "GetChargeDaysInfo", {activityId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value then
            return
        end

        if not self.mChargeDaysInfo then
            self.mChargeDaysInfo = {}
        end

        self.mChargeDaysInfo[activityId] = response.Value
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 领取累积充值天数奖励
function RechargeScene:requestDrawChargeDaysReward(activityId, rewardId)
    LoadingWait:begin(self)
    HttpRequest("TimedInfo", "DrawChargeDaysReward", {activityId, rewardId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
            return
        end

        local messageBox = require("Common.MessageBoxLayer").new({
            bgImage = "c_43.png",
            title = TR("奖励"),
            closeBtnImage = "c_15.png",
            middleBtnTitle = TR("确定"),
        })
        self:addChild(messageBox)
        messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

        -- 刷新页面Title上的属性
        self.mBkgLayer:refreshPlayerAttrs()

        local tempDrawNums = nil
        for i, v in pairs(self.mChargeDaysInfo[activityId] or {}) do
            if v.ActivityId == activityId then
                tempDrawNums = v
                break
            end
        end
        for index,item in pairs(tempDrawNums and tempDrawNums.ChargeDaysDrawNums or {}) do
            if item.Id == rewardId then
                item.Status = 2  -- 标记为已经领取
                break
            end
        end
        
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 获取月卡信息
function RechargeScene:requestMonthCardInfo()
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "GetInfo", {}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value then
            return
        end
        self.mMonthCardInfo = {}
        for _, item in pairs(response.Value.CardInfo or response.Value) do
            if type(item) == "table" and item.CardId ~= nil then
                self.mMonthCardInfo[item.CardId] = item
            end
        end
        local maxExpire = 0
        for _, item in pairs(self.mMonthCardInfo) do
            local exp = tonumber(item.ExpireTime) or 0
            if exp > maxExpire then
                maxExpire = exp
            end
        end
        local now = tonumber(NetworkResData:getCurrentTime()) or 0
        local days = maxExpire > now and math.ceil((maxExpire - now) / 86400) or 0
        local expires = {0, 0}
        expires[1] = self.mMonthCardInfo[1] and (tonumber(self.mMonthCardInfo[1].ExpireTime) or 0) or 0
        expires[2] = self.mMonthCardInfo[2] and (tonumber(self.mMonthCardInfo[2].ExpireTime) or 0) or 0
        NetworkResData:updateAvatar({MonthCardExpires = expires, MonthCardExpireTime = days})
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 领取月卡每日奖励
function RechargeScene:requestDrawDailyReward(monthCardId)
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "DrawDailyReward", {monthCardId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
            return
        end

        local messageBox = require("Common.MessageBoxLayer").new({
            bgImage = "c_43.png",
            title = TR("奖励"),
            closeBtnImage = "c_15.png",
            middleBtnTitle = TR("确定"),
        })
        self:addChild(messageBox)
        messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

        -- 刷新页面Title上的属性
        self.mBkgLayer:refreshPlayerAttrs()

        self.mMonthCardInfo = {}
        for _, item in pairs(response.Value.CardInfo or {}) do
            self.mMonthCardInfo[item.CardId] = item
        end
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 领取月卡周奖励
function RechargeScene:requestDrawWeeklyReward(monthCardId)
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "DrawWeeklyReward", {monthCardId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
            return
        end

        local messageBox = require("Common.MessageBoxLayer").new({
            bgImage = "c_43.png",
            title = TR("奖励"),
            closeBtnImage = "c_15.png",
            middleBtnTitle = TR("确定"),
        })
        self:addChild(messageBox)
        messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

        -- 刷新页面Title上的属性
        self.mBkgLayer:refreshPlayerAttrs()

        self.mMonthCardInfo = {}
        for _, item in pairs(response.Value.CardInfo or {}) do
            self.mMonthCardInfo[item.CardId] = item
        end
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 领取月卡激活奖励
function RechargeScene:requestDrawBuyReward(monthCardId)
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "DrawBuyReward", {monthCardId}, function(response)
        LoadingWait:ends()
        if response.Status ~= 0 or not response.Value or not response.Value.BaseGetGameResourceList then
            return
        end
        local messageBox = require("Common.MessageBoxLayer").new({
            bgImage = "c_43.png",
            title = TR("奖励"),
            closeBtnImage = "c_15.png",
            middleBtnTitle = TR("确定"),
        })
        self:addChild(messageBox)
        messageBox:showGetGameResoureList(response.Value.BaseGetGameResourceList)

        -- 刷新页面Title上的属性
        self.mBkgLayer:refreshPlayerAttrs()

        self.mMonthCardInfo = {}
        for _, item in pairs(response.Value.CardInfo or {}) do
            self.mMonthCardInfo[item.CardId] = item
        end
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

--- 模拟充值月卡
function RechargeScene:requestMonthCardActivity(monthCardId)
    LoadingWait:begin(self)
    HttpRequest("CardInfo", "Activity", {monthCardId}, function(response)
        LoadingWait:ends()

        if response.Status ~= 0 or not response.Value then
            return
        end

        self.mMonthCardInfo = {}
        for _, item in pairs(response.Value) do
            self.mMonthCardInfo[item.CardId] = item
        end
        -- 刷新页面左边部分
        self:reloadPage()
    end)
end

function RechargeScene:requestTestRecharge(chargePoint)
    LoadingWait:begin()
     HttpRequest("PlayerCharge", "ConfirmOrder", {chargePoint}, function(response)
        LoadingWait:ends()
        if response.Status == 0 then 
            ui.showFlashView({text = "Nạp thành công"})
        end
    end)
end

--- =============================== 新手引导相关逻辑 ============================

--- 执行该页面当前的引导步骤
function RechargeScene:executeGuide()
    local function createGuideLayer(eventId)
        if self.mGuideLayer then
            self.mGuideLayer:setGuideInfo({
                eventID = eventId,
                getCrystalRectCb = handler(self, self.getGuideCrystalRect),
                getClickRectCb = handler(self, self.getClickRect),
                nextStepCb = handler(self, self.nextStep),
            })
        else
            self.mGuideLayer = require("Guide.GuideLayer").new({
                eventID = eventId,
                getCrystalRectCb = handler(self, self.getGuideCrystalRect),
                getClickRectCb = handler(self, self.getClickRect),
                nextStepCb = handler(self, self.nextStep),
            })
            self.mGuideLayer:setPosition(cc.p(0, 0))
            self:addChild(self.mGuideLayer)
        end
    end

    local otherGuideId = GuideMng:getOtherGuideId()  -- 需要进行的非主引导
    if otherGuideId then
        local eventId = GuideMng:getGuideEventID(otherGuideId)
        if eventId == 198 -- 进入充值页面 无箭头提示
                or eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
            createGuideLayer(eventId)
            return
        end
    end

    -- 如果当前步骤没有在该页面内，则不需要引导页面对象了
    if self.mGuideLayer then
        self.mGuideLayer:removeFromParent()
        self.mGuideLayer = nil
    end
end

--- 获取引导的透明区域
--[[
-- 参数：
    eventId：事件ID
 ]]
function RechargeScene:getGuideCrystalRect(eventId)
    if eventId == 198 then -- 进入充值页面 无箭头提示
        return cc.rect(0, 0, 0, 0)
    elseif eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
        return getControlWorldSpaceRect(self.mBkgLayer.mCloseButton)
    end

    return cc.rect(0, 0, 0, 0)
end

--- 获取引导的点击区域
--[[
-- 参数：
    eventId：事件ID
 ]]
function RechargeScene:getClickRect(eventId)
    if eventId == 198 then -- 进入充值页面 无箭头提示
        return cc.rect(0, 0, 0, 0)
    elseif eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
        return getControlWorldSpaceRect(self.mBkgLayer.mCloseButton)
    end

    return cc.rect(0, 0, 0, 0)
end

--- 执行下一步引导
--[[
-- 参数：
    eventId：事件ID
 ]]
function RechargeScene:nextStep(eventId, guideId)
    if eventId == 198 -- 进入充值页面 无箭头提示
            or eventId == 199 then -- 箭头指向充值界面右上角的关闭按钮
        local otherGuideId = guideId or GuideMng:getOtherGuideId()  -- 需要进行的非主引导
        GuideMng:addGuideOrdinal(otherGuideId)
    end

    self:executeGuide()
end

return RechargeScene
