--[[
文件名：BagExpandTipLayer
描述：  扩充背包的提示
创建人：yangke (大)
创建时间：2014.09.11
-- ]]

local Ctrl = require("Common.Ctrl")

local BagExpandTipLayer = class("BagExpandTipLayer", function()
return CCLayerExtend.extend(require("Common.ModalColorLayer").new{
bgImage         = "c_43.png",
closeBtnImage   = "c_15.png",
title           = TR("扩充背包"),
})
end)

local BUTTON_POS_Y = 130

--[[
-- <params>:
-- {
--      <bagModelID>        背包模型ID
--      <successCallback>   背包扩展后回调     successCallback(newBagInfo)
-- }
-- ]]
function BagExpandTipLayer:ctor(params)
    self.mSuccessCallback = params.successCallback

    local allBagData = NetworkResData:getAllBagInfo()
    local bagData = allBagData and allBagData[params.bagModelID]
    self:createUI(bagData)
end

-- Tính tổng giá kim cương theo số bước mở rộng count
function BagExpandTipLayer:calcTotalPrice(realExpandNum, count)
    local maxExpand = table.maxn(BagExpandUseRelation.items)
    local maxCfg = BagExpandUseRelation.items[maxExpand]
    local maxPrice = maxCfg and maxCfg.useDiamondNum or 200

    local totalPrice = 0
    local loopEnd = math.min(realExpandNum + count, maxExpand)
    for i = realExpandNum + 1, loopEnd do
        local cfg = BagExpandUseRelation.items[i]
        local price = cfg and cfg.useDiamondNum or maxPrice
        totalPrice = totalPrice + price
    end

    if realExpandNum + count > maxExpand then
        local remaining = (realExpandNum + count) - math.max(realExpandNum, maxExpand)
        totalPrice = totalPrice + remaining * maxPrice
    end

    return totalPrice
end

-- Cập nhật lại text câu hỏi và tổng chi phí dựa trên self.mCount
function BagExpandTipLayer:refreshExpandText()
    if self.mQuestionLabel then
        self.mQuestionLabel:removeFromParent()
        self.mQuestionLabel = nil
    end

    self.mTotalPrice = self:calcTotalPrice(self.mRealExpandNum, self.mCount)
    local totalSlots = (self.mModel.perExpandSize or 5) * self.mCount

    local colorRedWine = "{8A0604}"
    local text = string.format(TR("你确定要花费%s%d%s{%s}\n增加%s%d%s个%s%s%s背包空位吗?"),
        colorRedWine, self.mTotalPrice, ColorList.black, self.mDiamondImg,
        colorRedWine, totalSlots, ColorList.black,
        colorRedWine, self.mModel.name, ColorList.black)

    self.mQuestionLabel = ui.newLabel{
        text = text,
        size = 30,
        color = ColorList.ccBlack,
        dimensions = cc.size(330, 0),
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_VALIN_TOP,
        x = self.mBgSize.width / 2,
        y = self.mBgSize.height / 2 + 50,
    }
    self.mQuestionLabel:setAnchorPoint(cc.p(0.5, 1))
    self.mBgSprite:addChild(self.mQuestionLabel)
end

function BagExpandTipLayer:createUI(bagData)
    require("Config.BagExpandUseRelation")
    require("Config.BagModel")

    if not bagData then
        return
    end

    local maxExpand = table.maxn(BagExpandUseRelation.items)
    local expandNum = tonumber(bagData.ExpandNum) or 0
    local realExpandNum = expandNum
    if expandNum >= maxExpand then
        expandNum = math.max(0, maxExpand - 1)
    end

    local diamondImg = GetPlayerAttrImage(ResourcetypeSub.eDiamond)
    local colorRedWine = "{8A0604}"

    local label = ui.newLabel{
        text    = string.format(TR("拥有{%s}%s%s"), diamondImg, colorRedWine, Ctrl.getItemCount{type = ResourcetypeSub.eDiamond}),
        color   = ColorList.ccBlack,
        size    = 26,
        x       = self.mBgSize.width / 2 - 165,
        y       = self.mBgSize.height / 2 + 100,
    }
    label:setAnchorPoint(cc.p(0, 0.5))
    self.mBgSprite:addChild(label)

    local model = BagModel.items[bagData.BagModelId] or { perExpandSize = 5, name = "" }

    -- Lưu dữ liệu vào self để refreshExpandText sử dụng
    self.mBagData = bagData
    self.mModel = model
    self.mDiamondImg = diamondImg
    self.mRealExpandNum = realExpandNum
    self.mCount = 1

    -- Hiển thị nội dung xác nhận và tính tổng giá
    self:refreshExpandText()

    -- Ô nhập số lượng mở rộng
    local editY = BUTTON_POS_Y + 80
    self.mCountEditBox = ui.newCountEditBox({
        size      = cc.size(140, 45),
        x         = self.mBgSize.width / 2,
        y         = editY,
        fontSize  = 24,
        fontColor = ColorList.ccLabelText,
        value     = 1,
        minValue  = 1,
        maxValue  = 10000,
        onChange  = function(num)
            self.mCount = num
            self:refreshExpandText()
        end,
    })
    self.mBgSprite:addChild(self.mCountEditBox)

    -- Nút -10
    local btnSub10 = ui.newButton{
        normalImage  = "c_7.png",
        text         = "-10",
        textColor    = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        fontSize     = 30,
        position     = cc.p(self.mBgSize.width / 2 - 120, editY),
        clickAction  = function()
            self.mCount = math.max(1, math.min(10000, self.mCount - 10))
            self.mCountEditBox:setValue(self.mCount)
            self:refreshExpandText()
        end,
    }
    btnSub10:setScale(0.55)
    self.mBgSprite:addChild(btnSub10)

    -- Nút +10
    local btnAdd10 = ui.newButton{
        normalImage  = "c_7.png",
        text         = "+10",
        textColor    = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        fontSize     = 30,
        position     = cc.p(self.mBgSize.width / 2 + 120, editY),
        clickAction  = function()
            self.mCount = math.max(1, math.min(10000, self.mCount + 10))
            self.mCountEditBox:setValue(self.mCount)
            self:refreshExpandText()
        end,
    }
    btnAdd10:setScale(0.55)
    self.mBgSprite:addChild(btnAdd10)

    -- 确定
    local btnOK = ui.newButton{
        normalImage = "c_7.png",
        text        = TR("确定"),
        textColor   = ColorList.ccWhite,
        outlineColor= ColorList.ccOutline,
        fontSize    = 30,
        position    = cc.p(self.mBgSize.width / 2 + 100, BUTTON_POS_Y),
        clickAction = function()
            if not BagExpandUseRelation.items[expandNum + 1] then
                return self:removeFromParent()
            end
            if Ctrl.isItemEnough({ resourcetypeSub = ResourcetypeSub.eDiamond, count = self.mTotalPrice }) then
                self:requestExpandBag(bagData.BagModelId, self.mCount)
            end
        end
    }
    self.mBgSprite:addChild(btnOK)

    -- 取消
    local btnCancel = ui.newButton{
        normalImage = "c_7.png",
        text        = TR("取消"),
        textColor   = ColorList.ccWhite,
        outlineColor= ColorList.ccOutline,
        fontSize    = 30,
        position    = cc.p(self.mBgSize.width / 2 - 100, BUTTON_POS_Y),
        clickAction = function()
            self:removeFromParent()
        end
    }
    self.mBgSprite:addChild(btnCancel)

    if not BagExpandUseRelation.items[expandNum + 1] then
        btnCancel:setVisible(false)
        btnOK:setPosition(self.mBgSize.width / 2, BUTTON_POS_Y)
    end
end

-- 扩展背包
function BagExpandTipLayer:requestExpandBag(bagID, count)
    LoadingWait:begin(self)
    HttpRequest("Bag", "BagExpand", {bagID, count or 1}, handler(self, self.responseExpandBag))
end

--
function BagExpandTipLayer:responseExpandBag(result)
    LoadingWait:ends()
    if result and result.Status == 0 then
        -- 修改数据
        NetworkResData:modifyBagInfo(result.Value)

        -- 回调
        local _ = self.mSuccessCallback and self.mSuccessCallback(result.Value)

        -- remove
        self:removeFromParent(true)
    end
end

return BagExpandTipLayer
