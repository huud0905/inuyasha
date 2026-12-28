--[[
    文件名：StoreScene.lua
	描述：商城主场景页
	创建人：shuaixitao
	创建时间：2014.04.16
-- ]]

require("Config.HeroRecruitModel")
require("Config.GoodsModel")
require("Config.VipBuyLimitModel")
local control = require("Common.Ctrl")

local USER_VIEW_VIP_GIFT_COUNT = 25
local scheduler = cc.Director:getInstance():getScheduler()
local BatchRecruitLayer = require("Store.BatchRecruitLayer")
local CardNode = require("Common.CardNode")

local Tag_VipGift_RedDot = 1011

local PageType = {
    catFirst = 101,  -- 101 đến 105: các mục hàng
    giftBag = 3,
}

-- Mục hàng, thứ tự khớp với Cat máy chủ gửi về
local CATEGORIES = {"Tiêu Hao", "Tướng", "Trang Bị", "Hồn & Ngọc", "Sủng Vật"}
local function isCatPage(pageType) return pageType > 100 end

local StoreScene = class("StoreScene", function()
    return ui.newScene("StoreScene")
end)

function StoreScene:ctor(pageType, onCloseCallback)

    self.mAnimate = true
    self.mCurrentPage = 0
    self.mPropsList = {}
    self.mPropsLoaded = false
    self.mVipGiftList = {}
    self.mPageButtonList = {}

    self:initPagesList()
    --- 父背景图
    self.mBkgLayer = require("Common.CommonBgLayer").new({
        bgSprite = "sc_1.jpg",
        title = "",
        showPlayerAttrs = {ResourcetypeSub.eDiamond, ResourcetypeSub.eGold},
        returnAction=function()
            if onCloseCallback then
                onCloseCallback()
            else
                game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
            end
    end})
    self:addChild(self.mBkgLayer)
    self.mParentLayer = self.mBkgLayer:getBackgroundSprite()
    self.mParentLayer:setFlippedX(true) -- Lật nền để Sango đứng bên phải
    --- 创建UI界面
    self:createUI()
end

function StoreScene:initPagesList()
    self.mPageList = {}
    -- Thẻ xếp thành cột dọc bên trái
    for i = 1, #CATEGORIES do
        table.insert(self.mPageList, {
            type = 100 + i,
            text = CATEGORIES[i],
            pos = cc.p(92, 676 - (i - 1) * 56)
        })
    end
    local vipBag = {
        type = PageType.giftBag,
        text = TR("会员礼包"),
        pos = cc.p(92, 676 - #CATEGORIES * 56)
    }
    if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
        table.insert(self.mPageList, vipBag)
    end
end


--[[  遮罩动画
parmas.parent   父节点
parmas.maskSprite  蒙版
parmas.lightSprite  刀光
parmas.fromPos      刀光开始位置
parmas.toPos        刀光结束位置
parmas.time         移动时间
parmas.callback     回调函数
parmas.rotation     高光图旋转
]]
local function showChargeMaskEffect(parmas)
    local clippingNode = cc.ClippingNode:create()
    clippingNode:setAlphaThreshold(0.5)
    parmas.parent:addChild(clippingNode)


    local blade1 = cc.Sprite:create(parmas.maskSprite)
    blade1:setPosition(0, 0)
    clippingNode:setStencil(blade1)

    --
    local light1 = cc.Sprite:create(parmas.lightSprite)
    clippingNode:addChild(light1)

    if parmas.rotation then
        light1:setRotation(parmas.rotation)
    end

    local posx, posy = blade1:getPosition()
    local actionArray = {
        cc.CallFunc:create(function() light1:setPosition(parmas.fromPos) end),
        cc.MoveTo:create(parmas.time, parmas.toPos),
        cc.CallFunc:create(function()
            if parmas.callback then parmas.callback() end
        end),
        cc.DelayTime:create(1.3),
    }
    light1:runAction(cc.RepeatForever:create(cc.Sequence:create(actionArray)))

    return clippingNode
end

function StoreScene:createUI()

    local bkgSprite = cc.Sprite:create("sc_31.png")
    bkgSprite:setContentSize(cc.size(712, 560))
    bkgSprite:setPosition(cc.p(534, 420))
    self.mParentLayer:addChild(bkgSprite)

    --- 充值按钮(页面全局)
    self.mButtonRecharge = ui.newButton({
        normalImage = "c_77.png",
        text = TR("立即充值"),
        fontSize = 26,
        position = cc.p(92, 167),
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        clickAction = function()
            --- 新手引导逻辑
            local otherGuideId = GuideMng:getOtherGuideId()
            if otherGuideId then
                local eventId = GuideMng:getGuideEventID(otherGuideId)  -- 需要进行的非主引导
                if eventId == 197 then-- 箭头指向“立即充值”按钮
                    self:nextStep(eventId, otherGuideId)
                end
            end
            --- 新手引导逻辑结束

            game.replaceScene(require("Store.RechargeScene").new(function()
                game.replaceScene(require("Store.StoreScene").new(), "CCtransitionCrossFade", 0.15)
            end
            ))
        end
    })
    self.mButtonRecharge:setScale(0.84)
    self.mParentLayer:addChild(self.mButtonRecharge)

    ui.newEffect({
        parent = self.mButtonRecharge,
        effectName = "effect_ui_baoxiangxingxing",
        animation = "zhong",
        loop = true,
        position = cc.p(75, 21),
        endRelease = true,
    })

    local clip1 = showChargeMaskEffect({
            parent = self.mButtonRecharge,
            maskSprite = "effect_ui_zhezhao.png",
            lightSprite = "effect_ui_baiguang.png",
            rotation = 30,
            fromPos = cc.p(-100, 0),
            toPos = cc.p(100, 0),
            time = 1.7,
            callback = function()
                --self:showStarAnim({star1, star2, star3})
            end
        })
    clip1:setPosition(81, 30)

    --- 创建PageTab按钮
    self:createPagesButton()

    self:createListView()
end

function StoreScene:createPagesButton()

    for i = 1, table.maxn(self.mPageList) do
        local pageInfo = self.mPageList[i]
        local pButton = ui.newButton({
            normalImage = "side_btn_normal.png",
            text = pageInfo.text,
            fontSize = 40,
            position = pageInfo.pos,
            textColor = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            titlePosRateY = 0.5,
            clickAction = function()
                self:setCurrentPage(pageInfo.type)
                --- 新手引导逻辑
                local otherGuideId = GuideMng:getOtherGuideId()
                if otherGuideId then
                    local eventId = GuideMng:getGuideEventID(otherGuideId)  -- 需要进行的非主引导
                    if eventId == 200 then -- 箭头指向VIP页签
                        self:nextStep(eventId, otherGuideId)
                    end
                end
                --- 新手引导逻辑结束
            end
        })
        pButton.pageType = pageInfo.type
        pButton:setScale(0.5)
        self.mParentLayer:addChild(pButton)

        if pageInfo.type == PageType.giftBag then
            local tempSprite, tempLabel = ui.createBubble({
                hintStr = "",
                needFlash = true,
            })
            tempSprite:setVisible(false)
            tempSprite:setTag(Tag_VipGift_RedDot)
            tempSprite:setPosition(cc.p(318,72))
            pButton:addChild(tempSprite)
        end
        table.insert(self.mPageButtonList, pButton)

        --- 缓存vip礼包页签按钮，用于新手引导
        if pageInfo.type == PageType.giftBag then
            self.mVipGiftBtn = pButton
        end
    end
end

function StoreScene:onEnterTransitionFinish()
    self:setCurrentPage(PageType.catFirst)
	self:refreshRedDot()
    -- 执行该页面的新手引导
    self:executeGuide()
end

function StoreScene:setCurrentPage(type)
    if self.mCurrentPage == type then
        print("then same page,return")
        return
    end

    self.mCurrentPage = type
    for _, button in pairs(self.mPageButtonList) do
        -- Thẻ đang mở màu xanh, thẻ khác màu nâu
        local tabImage = button.pageType == type and "side_btn_active.png" or "side_btn_normal.png"
        button:loadTextureNormal(tabImage)
        button:loadTexturePressed(tabImage)
    end
    self.mListView:setTouchEnabled(true)
    self.mListViewOffset = 0
    if isCatPage(self.mCurrentPage) then
        if self.mPropsLoaded then
            self:refreshListView()
        else
            self:requestPropsList()
        end
    elseif self.mCurrentPage == PageType.giftBag then
        self:requestVipGiftList()
    end

end

-----------------------------------------------------
---private
-----------------------------------------------------
function StoreScene:createListView()

    self.mListView = ui.newListView({
        direction= "vertical",
        viewSize= cc.size(690, 540),
        margin= 0,
        itemSize= cc.size(690, 240),
        cellHandler= function(...)
            if isCatPage(self.mCurrentPage) then
                self:createPropsItem(...)
            elseif self.mCurrentPage == PageType.giftBag then
                self:createVipGiftBagRow(...)
            end
        end,
    })
    self.mListView:setPosition(cc.p(189, 150))
    self.mParentLayer:addChild(self.mListView, 1)
end

-- Hai thẻ có chiều cao hàng khác nhau nên đổi mẫu hàng của danh sách
function StoreScene:setListRowHeight(height)
    local cell = ccui.Layout:create()
    cell:setTouchEnabled(true)
    cell:setContentSize(cc.size(690, height))
    self.mListView:removeAllItems()
    self.mListView:setItemModel(cell)
end

function StoreScene:refreshListView()
    if not self.mListView then
        print("NOT ListView, return ")
        return
    end
    local dataset = nil
    self.mListView:removeAllChildren()
    self.mListView:setTouchEnabled(true)
    if isCatPage(self.mCurrentPage) then
        self:setListRowHeight(240)
        local catList = {}
        for _, row in ipairs(self.mPropsList) do
            if (tonumber(row.Cat) or 1) == self.mCurrentPage - 100 then
                table.insert(catList, row)
            end
        end
        dataset = control.slice(catList, 3)
    elseif self.mCurrentPage == PageType.giftBag then
        self:setListRowHeight(470)
        dataset = control.slice(self.mVipGiftList, 3)
        if table.maxn(self.mVipGiftList) <= 0 then
            self.mListView:setTouchEnabled(false)
            local sprite = cc.Sprite:create("c_136.png")
            local label = ui.newLabel({
                text = TR("已经没有会员礼包了"),
                size = 36,
                outlineSize = 3,                  
                needOutLine = true,
                font = _FONT_PANGWA,
            })
            label:setPosition(sprite:getContentSize().width * 0.65,sprite:getContentSize().height * 0.4)
            sprite:addChild(label)
            sprite:setPosition(self.mListView:getContentSize().width * 0.5,self.mListView:getContentSize().height * 0.5)
            self.mListView:addChild(sprite)
        end
    end
    self.mListView:reloadData(dataset)
    -- if self.mListViewOffset then
    --     self.mListView:getInnerContainer():setPosition(cc.p(self.mListViewOffset, 0))
    -- end
end

--- 创建物品购买页面
-- Tên món kèm số lượng trong gói
local function goodsTitle(goodsModel, pack)
    -- Bỏ đuôi "Ngẫu Nhiên" cho tên khỏi quá dài
    local name = string.gsub(goodsModel.name, " Ngẫu Nhiên$", "")
    local packNum = tonumber(pack) or 1
    if packNum > 1 then
        return name .. " x" .. packNum
    end
    return name
end

function StoreScene:createPropsItem(parent, i, props, nextcall)
    local lvItem = ccui.Layout:create()
    lvItem:setContentSize(cc.size(690, 240))
    lvItem:setPosition(0,0)
    parent:addChild(lvItem)

    for k = 1, table.maxn(props) do
        local tempProps = props[k]
        local goodsModel = GoodsModel.items[tempProps.GoodsModelId]
        tempProps.GoodsModel = goodsModel
        local pack = tonumber(tempProps.PackNum) or 1

        local cardButton = ui.newButton({
            normalImage = "sc_24.png",
            position = cc.p(115 + (k - 1) * 230, 120),
            clickAction = function()
                local vip = self:getNeedVipLv(tempProps.GoodsModelId)
                if vip >= 0 then
                    local palyer = NetworkResData:getPlayerInfo()
                    if palyer.Vip < vip  then
                        self:addChild(require("Store.RechargeHintLayer").new())
                        return
                    end
                end
                if self:isNotReachMaxBuyNum(tempProps.MaxNum, tempProps.Num, 1) == true then
                    self.mCurGoodsId = tempProps.GoodsModelId
                    self.mSelGoodsData = clone(tempProps)
                    local purchaseData = clone(tempProps)
                    purchaseData.GoodsModel = clone(goodsModel)
                    purchaseData.GoodsModel.name = goodsTitle(goodsModel, pack)
                    self:addChild(require("Store.GoodsPurchaseLayer").new(purchaseData, handler(self, self.requestBuyProps)))
                end
                self.mListViewOffset = self.mListView:getInnerContainer():getPositionX()
            end
        })
        lvItem:addChild(cardButton)

        -- 道具名称
        local lblPropsName = ui.newLabel({
            text = goodsTitle(goodsModel, pack),
            x = 105,
            y = 190,
            font = _FONT_TITLE,
            size = 25,
            color = GetColorByQuality(goodsModel.quality, 1),
            outlineColor = ColorList.ccOutline,
            align = ui.TEXT_ALIGN_CENTER,
            valign = ui.TEXT_ALIGN_CENTER,
            needOutLine  = true,
        })
        if lblPropsName:getContentSize().width > 196 then
            lblPropsName:setScale(196 / lblPropsName:getContentSize().width)
        end
        cardButton:addChild(lblPropsName)

        local propsBkg = cc.Sprite:create("sc_23.png")
        propsBkg:setPosition(cc.p(105, 118))
        cardButton:addChild(propsBkg)

        local cardIcon = CardNode.new({isBigCard = false,isTouchEnabled = false})
        cardIcon:setGoods({GoodsModelId = tempProps.GoodsModelId})
        cardIcon:setPosition(cc.p(84, 80))
        propsBkg:addChild(cardIcon)
        require("Common.Favorite"):addShopHeart(cardIcon, tempProps.GoodsModelId)

        local buyHintStr = ""
        if tempProps.MaxNum < 0 then
            buyHintStr = TR("无限购")
        elseif tonumber(tempProps.Daily) == 1 then
            buyHintStr = string.format("Hôm nay còn: %d", tempProps.MaxNum - tempProps.Num)
        else
            buyHintStr = string.format(TR("今日可购:%d"), tempProps.MaxNum - tempProps.Num)
        end
        local maxBuyCountLabel = ui.newLabel({
            text = buyHintStr,
            size = 19,
            color = ColorList.ccBlack
        })
        maxBuyCountLabel:setPosition(cc.p(108, 55))
        cardButton:addChild(maxBuyCountLabel)

        local iconSprite = cc.Sprite:create(GetPlayerAttrImage(tempProps.SellTypeId))
        iconSprite:setPosition(cc.p(90, 20))
        cardButton:addChild(iconSprite)

        local lableBkg = ui.newLabel({
            text = string.format("%d", tempProps.CurrPrice),
            size = 24,
            color = ColorList.ccWhite,-- cc.c3b(0x8d, 0xe4, 0xff),
            align = ui.TEXT_ALIGN_CENTER,
            valign = ui.TEXT_ALIGN_CENTER,
            needShadow  = true,
        })
        lableBkg:setPosition(cc.p(55, 20))
        iconSprite:addChild(lableBkg)
    end
end

--- 创建礼包的预览列表
--[[
-- 参数
    goodsModelId: 礼包的模型Id
    listSize: 列表的显示大小
 ]]
function StoreScene:createGiftPreviewList(goodsModelId, listSize)
    if not goodsModelId or not listSize then
        return
    end
    local tempList = GoodsOutputRelation.items[goodsModelId]
    if not tempList or #tempList == 0 then
        return
    end

    local tempListView = ccui.ListView:create()
    tempListView:setDirection(ccui.ScrollViewDir.vertical)
    tempListView:setBounceEnabled(true)
    tempListView:setContentSize(listSize)
    tempListView:setTouchEnabled(#tempList * 30 > listSize.height) -- Ít món thì nhường thao tác vuốt cho danh sách ngoài

    local tempCellSize = cc.size(listSize.width, 30)
    -- 创建列表中的条目
    for index = 1, #tempList do
        local lvItem = ccui.Layout:create()
        lvItem:setContentSize(tempCellSize)
        tempListView:pushBackCustomItem(lvItem)

        -- 创建产出物品的卡牌
        local tempCard = require("Common.CardNode").new({
            isBigCard = false,
            isTouchEnabled = false,
        })
        local tempItem = tempList[index]
        tempCard:setCardData({
            modelId = tempItem.outputModelID,
            resourceTypeSub = tempItem.outputTypeID,
            num = tempItem.outputNum,
            cardShowAttrs = {CardShowAttr.eBorder }
        })
        tempCard:setScale(0.3)
        tempCard:setPosition(cc.p(25, tempCellSize.height / 2))
        lvItem:addChild(tempCard)

        -- 创建产出物品的名称和数量
        local tempLabel = ui.newLabel({
            text = GetResourceName(tempItem.outputTypeID, tempItem.outputModelID) .. " X " .. tostring(tempItem.outputNum),
            font = _FONT_DEFAULT,
            size = 20,
            align = ui.TEXT_ALIGN_LEFT,
            valign = ui.TEXT_ALIGN_CENTER,
            color = ColorList.ccPurple,
            -- needOutLine = true,
        })
        tempLabel:setAnchorPoint(cc.p(0, 0.5))
        tempLabel:setPosition(cc.p(45, tempCellSize.height / 2))
        lvItem:addChild(tempLabel)
        -- Tên dài thì thu nhỏ cho vừa, không để mất số lượng
        local maxWidth = tempCellSize.width - tempLabel:getPositionX() - 4
        local labelWidth = tempLabel:getContentSize().width
        if labelWidth > maxWidth and maxWidth > 0 then
            tempLabel:setScale(maxWidth / labelWidth)
        end
    end

    return tempListView
end

-- Một hàng ba gói quà
function StoreScene:createVipGiftBagRow(parent, i, gifts, nextcall)
    local lvItem = ccui.Layout:create()
    lvItem:setContentSize(cc.size(690, 470))
    lvItem:setPosition(0, 0)
    parent:addChild(lvItem)

    for k = 1, #gifts do
        self:createVipGiftBagItem(lvItem, i, gifts[k], nextcall, (k - 1) * 230)
    end
end

--- 创建VIP礼包
function StoreScene:createVipGiftBagItem(parent, i, giftData, nextcall, offsetX)
    local lvItem = ccui.Layout:create()
    lvItem:setContentSize(cc.size(230, 460))
    lvItem:setPosition(offsetX or 0, 5)
    parent:addChild(lvItem)

    local palyer = NetworkResData:getPlayerInfo()
    local goodsModel = GoodsModel.items[giftData.GoodsModelId]
    giftData.GoodsModel = goodsModel

    -- cell的背景图
    local tempBgSprite = cc.Sprite:create("sc_28.png")
    tempBgSprite:setCascadeOpacityEnabled(true)
    tempBgSprite:setPosition(cc.p(115, 240))
    lvItem:addChild(tempBgSprite)

    -- 礼包的名称
    local lblPropsName = ui.newLabel({
        text = goodsModel.name,
        x = 105,
        y = 420,
        font = _FONT_TITLE,
        size = 26,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
        color = GetColorByQuality(goodsModel.quality, 1),
        outlineColor = ColorList.ccOutline,
        needOutLine  = true,
    })
    tempBgSprite:addChild(lblPropsName)

    -- 创建礼包卡牌
    local giftCard = CardNode.new({
        isBigCard = false,
        isTouchEnabled = true,
        onClickCallback = function()
            --- 新手引导逻辑
            local otherGuideId = GuideMng:getOtherGuideId()
            if otherGuideId then
                local eventId = GuideMng:getGuideEventID(otherGuideId)  -- 需要进行的非主引导
                if eventId == 201 then -- 箭头指向VIP1的礼包图标
                    self:nextStep(eventId, otherGuideId)
                end
            end
            --- 新手引导逻辑结束
            local vip = self:getNeedVipLv(giftData.GoodsModelId)
            self:addChild(require("Store.VipGiftPreviewLayer").new(vip, giftData.GoodsModelId))
        end
    })
    giftCard:setCardData({
        isBigCard = false, resourceTypeSub = goodsModel.typeID,modelId = goodsModel.ID,
        cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum}
    })
    giftCard:setScale(1.2)
    giftCard:setPosition(cc.p(115, 350))
    lvItem:addChild(giftCard)
    --- 缓存查看礼包信息按钮， 用于新手引导
    giftData.giftPreviewBtn = giftCard

    -- 创建礼包中包含的物品列表
    local tempListView = self:createGiftPreviewList(goodsModel.ID, cc.size(200, 90))
    if tempListView then
        tempListView:setPosition(cc.p(20, 175))
        lvItem:addChild(tempListView)
    end

    -- "立即购买" 或 “已经购买” 按钮
    local btnImage = "c_84.png"
    local buyEnabled = true
    local btnText = TR("立即购买")
    local txtColor = ColorList.ccWhite
    local txtOutline = ColorList.ccOutline
    if giftData.MaxNum > 0 and giftData.MaxNum - giftData.Num == 0 then
        btnText = TR("已经购买")
        btnImage = "c_7.png"
        buyEnabled = false
        txtColor = cc.c3b(0xA8, 0xA8, 0xA8)
        txtOutline = nil
    end
    local vip = self:getNeedVipLv(giftData.GoodsModelId)
    if buyEnabled and palyer.Vip >= vip then
        btnImage = "c_7.png"
    end
    local btnBuyProps = ui.newButton({
        normalImage = btnImage,
        position = cc.p(115, 50),
        text = btnText,
        fontSize = 24,
        textColor = txtColor,
        outlineColor =txtOutline,
        clickAction = function()
            if buyEnabled == false then
                return
            end
            local palyer = NetworkResData:getPlayerInfo()
            local vip = self:getNeedVipLv(giftData.GoodsModelId)
            if vip >= 0 then
                local fmt1, curVip, targetVip
                if palyer.Vip >= SUPER_VIP_LEVEL then
                    fmt1 = TR("当前是超级会员%d,")
                    curVip = palyer.Vip - SUPER_VIP_LEVEL + 1
                else
                    fmt1 = TR("当前是会员%d,")
                    curVip = palyer.Vip
                end

                if vip >= SUPER_VIP_LEVEL then
                    fmt2 = TR("需要超级会员%d才能购买")
                    targetVip = vip - SUPER_VIP_LEVEL + 1
                else
                    fmt2 = TR("需要会员%d才能购买")
                    targetVip = vip
                end
                if palyer.Vip < vip  then
                    ui.showFlashView({
                        parent = self, image = nil,
                        text = string.format(fmt1 .. fmt2, curVip, targetVip)
                    })
                    return
                end
            end
            local res = self:isResourceEnough(giftData.SellTypeId, giftData.CurrPrice)
            if res == false then
                return
            end
            self.mBuyVipGiftId = giftData.GoodsModelId
            self:requestBuyVipGift(giftData.GoodsModelId)
            --self.mListViewOffset = self.mListView:getInnerContainer():getPositionX()
        end
    })
    btnBuyProps:setTouchEnabled(buyEnabled)
    lvItem:addChild(btnBuyProps)

    -- 显示原价的Label
    local lblInitPrice = ui.newLabel({
        text = string.format(TR("{43fef1}原价:{%s}{000000}%d"),GetPlayerAttrImage(giftData.SellTypeId), giftData.InitPrice),
        size = 25,
        color = ColorList.ccWhite,
        --outlineColor = ColorList.ccOutline,
        --needShadow  = true,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    lblInitPrice:setPosition(cc.p(105, 125))
    tempBgSprite:addChild(lblInitPrice)
    -- 原价上的横线
    local tempImage = cc.Sprite:create("sc_13.png")
    tempImage:setPosition(cc.p(5,0))
    lblInitPrice:addChild(tempImage)

    -- 显示现价的Lable
    local lblCurPrice = ui.newLabel({
        text = string.format(TR("{f9ef2b}现价:{%s}{f9ef2b}%d"),GetPlayerAttrImage(giftData.SellTypeId), giftData.CurrPrice),
        size = 25,
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        needShadow  = true,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    lblCurPrice:setPosition(cc.p(105, 90))
    tempBgSprite:addChild(lblCurPrice)
end


function StoreScene:runOpenAction(container, nextcall)
    local x, y = container:getPosition()
    container:setCascadeOpacityEnabled(true)
    container:setOpacity(0)
    container:setPosition(x-400, y)
    container:runAction(cc.Sequence:create({
        cc.Spawn:create({
            cc.MoveTo:create(0.06, cc.p(x+10, y)),
            cc.FadeTo:create(0.06, 255),
            cc.Sequence:create({cc.DelayTime:create(0.03), cc.CallFunc:create(nextcall)}),
        }),
        cc.MoveTo:create(0.04, cc.p(x, y)),
    }))
end


function StoreScene:getHeroRecruitConsumeByType(type)
    for k,v in pairs(HeroRecruitModel.items) do
        if k == type then
            local retsList = AnalysisStrResList(v.recruitUse)
            return  retsList[1]
        end
    end
end

function StoreScene:updateLayer()
    --- 刷新Layer信息
    print("updateLayer")
    self:refreshListView()
    self.mBkgLayer:refreshPlayerAttrs()
end

function StoreScene:getNeedVipLv(goodsId)
    local needVip = -1
    local vipList = {}
    for _, typeList in pairs(VipBuyLimitModel.items) do
        for _, resList in pairs(typeList) do
            local goods = resList[goodsId]
            if goods then
                table.insert(vipList, goods)
            end
        end
    end
    if table.maxn(vipList) > 0 then
        table.sort(vipList, function(a, b) return a.LV < b.LV end)
        needVip = vipList[1].LV
    end

    return needVip
end

function StoreScene:updateVipGiftList()
    dump("updateVipGiftList")
    for i  = 1, table.maxn(self.mVipGiftList) do 
        if self.mVipGiftList[i].GoodsModelId == self.mBuyVipGiftId then
            table.remove(self.mVipGiftList, i)
            return
        end
    end
end

function StoreScene:updatePropsList(props)
    for _, v in pairs(self.mPropsList) do
        if v.GoodsModelId == props.GoodsModelId then
            v.Num = props.Num
            v.CurrPrice = props.CurrPrice
            break
        end
    end
end

function StoreScene:isResourceEnough(sellTypeId, currPrice, count)
    local number = count or 1

    local player = NetworkResData:getPlayerInfo()
    if sellTypeId == ResourcetypeSub.eDiamond then
        if  (currPrice * number) > player.Diamond then
            self:addChild(require("Store.RechargeHintLayer").new())
            return false
        end
    elseif sellTypeId == ResourcetypeSub.eGold then
        if  (currPrice * number) > player.Gold then
            showGoldNotEnough()
            return false
        end
    end
    return true
end

function StoreScene:isNotReachMaxBuyNum(maxNum, curNum, count)
    --- maxNum < 0 ,表达没有购买限制
    if  maxNum < 0 then return true end
    if curNum + count > maxNum then
        ui.showFlashView({
            parent = self, image = nil,
            text = TR("今天购买数量已经达到上限，请明日再来！")
        })
        return false
    end
    return true
end

function StoreScene:refreshRedDot()
    print("refreshRedDot")
    for _, v in pairs(self.mPageButtonList) do
        local redDot = v:getChildByTag(Tag_VipGift_RedDot)
        if redDot then
            local isOpen = NetworkResData:modulePlayerIsOpen(ModuleSub.eStoreGiftBag)
            local tempCount = NetworkResData:getRedDotInfoById(ModuleSub.eStoreGiftBag)
            local isDotVisible = isOpen and (tempCount == -1 or tempCount > 0)
            redDot:setVisible(isDotVisible)
            break
        end
    end
end

-- 根据当前VIP等级过滤礼包
function StoreScene:showVipGifFilter(vipGiftList)
    local function getVipGiftLv(modelId)
        for k, v in pairs(VipModel.items) do
            if v.vipGoodsModelID == modelId then
                return v.LV
            end
        end
    end

    local viewVipGiftList = {}
    local vipLv = NetworkResData:getPlayerInfo().Vip

    for i = 1, table.maxn(vipGiftList) do
        local item = vipGiftList[i]
        item.Lv = getVipGiftLv(item.GoodsModelId)
        if item.Lv and GoodsModel.items[item.GoodsModelId] and item.Lv <= (vipLv + USER_VIEW_VIP_GIFT_COUNT) then
            if item.Num == 0 then
                table.insert(viewVipGiftList, item)
            end
        end
    end
    return viewVipGiftList
end

 -----------------------------------------------------
 ---网络请求和响应
 -----------------------------------------------------
 --- 请求道具礼包列表
 function StoreScene:requestPropsList()
     LoadingWait:begin(self)
     HttpRequest("ShopGoods", "ShopGoodsList",{}, handler(self, self.responsePropsList))
 end
 function StoreScene:responsePropsList(response)
    LoadingWait:ends()
     if response.Status == 0 then
         self.mPropsList = clone(response.Value)
         self.mPropsLoaded = true
         if isCatPage(self.mCurrentPage) then
             self:refreshListView()
         end
     end
 end

---购买道具请求
 function StoreScene:requestBuyProps(count)
     --[[@参数顺序说明:
     --   Int32: 物品模型Id
          Int32:购买数量
      ]]
     local res = self:isResourceEnough(self.mSelGoodsData.SellTypeId, self.mSelGoodsData.CurrPrice, count)
     if res == true then
         if self:isNotReachMaxBuyNum(self.mSelGoodsData.MaxNum, self.mSelGoodsData.Num, count) == true then
            LoadingWait:begin(self)
            self.mBuyGoodsCount = count
            HttpRequest("ShopGoods", "BuyGoods",{self.mCurGoodsId, count}, handler(self, self.responseBuyProps))
         end
     end
 end
function StoreScene:responseBuyProps(response)
    LoadingWait:ends()
    if response.Status == 0 then
        --self.mTableViewOffset = self.mTableView:getContentOffset()
        local goodsModel = GoodsModel.items[response.Value.GoodsModelId]
        local pack = tonumber(response.Value.PackNum) or 1
        local totalCount = self.mBuyGoodsCount * pack
        self:updatePropsList(response.Value)
        self.mBkgLayer:refreshPlayerAttrs()
        self:refreshListView()

        local asked = self:askOpenNow(goodsModel, totalCount)
        if not asked then
            local hintStr = string.format(TR("成功购买%d 个 %s"), totalCount, goodsModel.name)
            ui.showFlashView({parent = self, image = nil, text = hintStr})
        end
    end
end

-- Mua xong món mở được thì hỏi mở ngay
function StoreScene:askOpenNow(goodsModel, count)
    if not goodsModel or (goodsModel.typeID ~= 1602 and goodsModel.typeID ~= 1603 and goodsModel.typeID ~= 1606) then
        return false
    end
    local goods = (NetworkResData:getGoodsItemByModelId(goodsModel.ID) or {})[1]
    if not goods or goods.Num < 1 then
        return false
    end

    local isPotion = goodsModel.ID >= 16030006 and goodsModel.ID <= 16030009
    local box = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        closeBtnImage = "c_15.png",
        title = "Mua thành công",
        leftBtnTitle = "Để Sau",
        rightBtnTitle = isPotion and "Dùng Ngay" or "Mở Ngay",
        leftBtnCallback = function(target) target:removeFromParent() end,
        rightBtnCallback = function(target) target:removeFromParent(); self:openBought(goodsModel, count) end,
        DIYUiCallback = function(target, bgSprite, bgSize)
            local card = createCardNode({
                resourceTypeSub = goodsModel.typeID,
                modelId = goodsModel.ID,
                num = count,
                cardShowAttrs = {CardShowAttr.eNum, CardShowAttr.eName, CardShowAttr.eBorder},
                isTouch = true
            })
            card:setPosition(cc.p(bgSize.width * 0.5, bgSize.height * 0.60))
            bgSprite:addChild(card)

            local label = ui.newLabel({
                text = isPotion and "Dùng luôn bây giờ?" or "Mở luôn bây giờ?",
                size = 22,
                color = ColorList.ccBlack,
                x = bgSize.width * 0.5,
                y = bgSize.height * 0.36
            })
            bgSprite:addChild(label)
        end
    })
    self:addChild(box)
    return true
end

function StoreScene:openBought(goodsModel, count)
    local goods = (NetworkResData:getGoodsItemByModelId(goodsModel.ID) or {})[1]
    if not goods then return end
    local use = math.min(count, goods.Num)

    if goodsModel.typeID == 1606 then
        goods = clone(goods)
        goods.Num = use
        require("Bag.BagScene")._onChoiceBoxClicked(self, goods)
        return
    else
        LoadingWait:begin(self)
        HttpRequest("Goods", "GoodsUse", {goods.Id, goods.GoodsModelId, use}, handler(self, self.responseGoodsUse))
    end
end

function StoreScene:requestUseChoiceBox(data, cnt, selectedModelId, closeCallBack)
    LoadingWait:begin(self)
    HttpRequest("Goods", "GoodsUseForBoxChoice", {data.Id, data.GoodsModelId, selectedModelId, cnt}, function(result)
        if closeCallBack then closeCallBack() end
        self:responseGoodsUse(result)
    end)
end

--- 请求VIP礼包列表
function StoreScene:requestVipGiftList()
    LoadingWait:begin(self)
    -- 25: bản này đọc được gói quà tới SVIP 15 (VIP 25)
    HttpRequest("ShopGift", "ShopGiftList",{25}, handler(self, self.responseVipGiftList))
end
function StoreScene:responseVipGiftList(response)
    LoadingWait:ends()
    if response.Status == 0 then
        self.mVipGiftList = self:showVipGifFilter(response.Value)
        self:refreshListView()
    end
end

--- 请求购买VIP礼包
function StoreScene:requestBuyVipGift(goodsId)
    --[[@参数顺序说明:
    --   Int32: 礼包模型Id
         Int32:购买数量
     ]]
    LoadingWait:begin(self)
    HttpRequest("ShopGift", "BuyGift",{goodsId, 1}, handler(self, self.responseBuyVipGift))
end
function StoreScene:responseBuyVipGift(response)
    if response.Status == 0 then
        self:updateVipGiftList()
        self:refreshListView()
        self:requestGoodsUse(response.Value.BuyGiftRecord)
        self:refreshRedDot()
    else
        LoadingWait:ends()
    end
end

function StoreScene:requestGoodsUse(giftRecord)
    --[[@参数顺序说明:
        Guid: 道具类模型Id
        Int32: 道具实体Id
        Int32: 使用数量
     ]]
    local goods = NetworkResData:getGoodsItemByModelId(giftRecord.GoodsModelId)
    if goods[1] then
        HttpRequest("Goods", "GoodsUse", {goods[1].Id, goods[1].GoodsModelId, goods[1].Num}, 
            handler(self, self.responseGoodsUse))
    else
        LoadingWait:ends()
    end
end

function StoreScene:responseGoodsUse(response)
    LoadingWait:ends()
    if response then
        if response.Status == 0 then
            local list = response.Value and response.Value.BaseGetGameResourceList
            -- Thuốc chỉ cộng Thể Lực, Hoạt Lực thì không cần bảng quà
            local function onlyStamina(resList)
                if not resList or #resList == 0 then return true end
                for _, group in ipairs(resList) do
                    for kind, items in pairs(group) do
                        if kind ~= "PlayerAttr" and type(items) == "table" and next(items) then return false end
                        for _, attr in pairs(kind == "PlayerAttr" and items or {}) do
                            if attr.ResourceTypeSub ~= ResourcetypeSub.eVIT and attr.ResourceTypeSub ~= ResourcetypeSub.eSTA then return false end
                        end
                    end
                end
                return true
            end

            if not list or onlyStamina(list) then
                ui.showFlashView({parent = self, text = "Đã dùng xong"})
            else
                local messageBoxLayer = require("Common.MessageBoxLayer").new({
                    bgImage = "c_43.png",
                    title = "Nhận được",
                    middleBtnTitle = TR("确定"),
                    DIYUiCallback = function(target, BgSprite, mBgSize)
                    end
                })
                messageBoxLayer:showGetGameResoureList(list)
                self:addChild(messageBoxLayer)
            end
            self.mBkgLayer:refreshPlayerAttrs()
        end
    end
end

-- =============================== 新手引导相关逻辑 ============================
--- 纠正战斗模块的引导步骤
function StoreScene:correctGuideEventId()
    local otherGuideId = GuideMng:getOtherGuideId()  -- 需要进行的非主引导
    if otherGuideId then
        local eventId = GuideMng:getGuideEventID(otherGuideId)
        local newEventId = eventId
        if eventId == 198 -- 无箭头提示
                or eventId == 199   -- 箭头指向充值界面右上角的关闭按钮
                or eventId == 200   -- 箭头指向VIP页签
                or eventId == 201 then -- 箭头指向VIP1的礼包图标
            if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
                newEventId = 200
            else
                local guideMaxOrdinal = #GuideRelation.items[otherGuideId]
                GuideMng:setGuideOrdinal(otherGuideId, guideMaxOrdinal + 1)
                return
            end
        end
        if newEventId ~= eventId then
            GuideMng:setGuideOrdinalByEventId(otherGuideId, newEventId)
        end
    end
end

--- 执行该页面当前的引导步骤
function StoreScene:executeGuide()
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

    self.mListView:setTouchEnabled(false)
    local otherGuideId = GuideMng:getOtherGuideId()  -- 需要进行的非主引导
    if otherGuideId then
        local eventId = GuideMng:getGuideEventID(otherGuideId)
        if eventId == 196 -- 进入商城页面 无箭头提示
                or eventId == 197 -- 箭头指向“立即充值”按钮
                or eventId == 200 -- 箭头指向VIP页签
                or eventId == 201 then -- 箭头指向VIP1的礼包图标
            createGuideLayer(eventId)
            return
        end
    end

    self.mListView:setTouchEnabled(true)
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
function StoreScene:getGuideCrystalRect(eventId)
    if eventId == 196 then-- 进入商城页面 无箭头提示
        return cc.rect(0, 0, 0, 0)
    elseif eventId == 197 then -- 箭头指向“立即充值”按钮
        return getControlWorldSpaceRect(self.mButtonRecharge)
    elseif eventId == 200 then -- 箭头指向VIP页签
        return getControlWorldSpaceRect(self.mVipGiftBtn)
    elseif eventId == 201 then -- 箭头指向VIP1的礼包图标
        if #self.mVipGiftList > 0 then
            return getControlWorldSpaceRect(self.mVipGiftList[1].giftPreviewBtn)
        end
    end

    return cc.rect(0, 0, 0, 0)
end

--- 获取引导的点击区域
--[[
-- 参数：
    eventId：事件ID
 ]]
function StoreScene:getClickRect(eventId)
    if eventId == 196 then-- 进入商城页面 无箭头提示
        return cc.rect(0, 0, 0, 0)
    elseif eventId == 197 then -- 箭头指向“立即充值”按钮
        return getControlWorldSpaceRect(self.mButtonRecharge)
    elseif eventId == 200 then -- 箭头指向VIP页签
        return getControlWorldSpaceRect(self.mVipGiftBtn)
    elseif eventId == 201 then -- 箭头指向VIP1的礼包图标
        if #self.mVipGiftList > 0 then
            return getControlWorldSpaceRect(self.mVipGiftList[1].giftPreviewBtn)
        end
    end

    return cc.rect(0, 0, 0, 0)
end

--- 执行下一步引导
--[[
-- 参数：
    eventId：事件ID
 ]]
function StoreScene:nextStep(eventId, guideId)
    if eventId == 196 -- 进入商城页面 无箭头提示
            or eventId == 197 -- 箭头指向“立即充值”按钮
            or eventId == 200 -- 箭头指向VIP页签
            or eventId == 201 then -- 箭头指向VIP1的礼包图标
        local otherGuideId = guideId or GuideMng:getOtherGuideId()  -- 需要进行的非主引导
        GuideMng:addGuideOrdinal(otherGuideId)
    end

    self:executeGuide()
end

-- Trước 0h 1/1/2027 mở Shop cũ (StoreSceneOld), sau đó mở Shop mới. Qua ngày đó có thể bỏ tệp cũ
return {
  new = function(...)
    if ShopNewIsOn() then
      return StoreScene.new(...)
    else
      return require("Store.StoreSceneOld").new(...)
    end
  end
}
