--[[
-- 文件名：ZhenJueStepUpLayer.lua
-- 描述：阵决进阶页面
-- 创建人：yejiyun
-- 创建时间：2017.07.11
--]]

local ZhenJueStepUpLayer = class("FashionStepUpLayer", function(params)
    local layer 
    layer = require("Common.ModalColorLayer").new({
        color4B = cc.c4b(0, 0, 0, 200),
        title = TR("妖魂进阶"),
        bgImage = "c_139.png",     
        closeBtnImage = "c_15.png",       
        returnAction = function()
            layer:removeFromParent()
        end
    })
    return layer
end)

function ZhenJueStepUpLayer:ctor(params)
    self.mZhenJueInfo = params and params.zhenJueInfo
    self.mSlotId = params and params.slotId
    self.mCallback = params and params.callback
    self:initConfig()
    self:loadData()
    self:createUI()
    self:refreshChildView()
end

--初始表
function ZhenJueStepUpLayer:initConfig()
    self.mZhenJueDataModel = ZhenjueModel
    self.mZhenJueStepDataModel = ZhenjueStepRelation
end

--加载数据
function ZhenJueStepUpLayer:loadData()
    self.mCurStep = self.mZhenJueInfo.Step
    self.mModelId = self.mZhenJueInfo.ModelId
    self.mEnityId = self.mZhenJueInfo.Id
    self.mCurStepModel = self.mZhenJueStepDataModel.items[self.mModelId][self.mCurStep]
    self.mNextStepModel = self.mZhenJueStepDataModel.items[self.mModelId][self.mCurStep + 1]
    self.mZhenJueUseToStepUpData = NetworkResData:getZhenJueUseToStepUpByModelId(self.mModelId)
    self.mComsumeData = {}
    if self.mNextStepModel then 
        self.mComsumeZhenJueNum = self.mNextStepModel.num
        local goodsConsume = self.mNextStepModel.consume
        self.mComsumeData = AnalysisStrResList(goodsConsume)
        if self.mComsumeZhenJueNum >= 1 then
            table.insert(self.mComsumeData, {resourcetypeSub = math.floor(self.mModelId / 10000), modelId = self.mModelId, count = self.mComsumeZhenJueNum})
        end
    end
end

--获得属性数据
function ZhenJueStepUpLayer:getAttrData()
    --等级属性
    local attrData = {}
    local attrItem = {}
    local textColor = GetColorByQuality(self.mZhenJueDataModel.items[self.mModelId].quality, 2)
    attrItem.curValueStr = string.format("%s%s+%d", textColor, self.mZhenJueDataModel.items[self.mModelId].name, self.mCurStep)
    if self.mNextStepModel then
        attrItem.nextValueStr = string.format("%s%s+%d", textColor, self.mZhenJueDataModel.items[self.mModelId].name, self.mCurStep + 1)
    else
        attrItem.nextValueStr = string.format("%s?", textColor)
    end
    table.insert(attrData, attrItem)
    --其他属性
    local xiLianAttrs = calcZhenJueXiLianAttr(self.mZhenJueInfo, self.mZhenJueDataModel.items[self.mModelId])
    for i, attr in ipairs(xiLianAttrs) do 
        local attrItem = {}
        local curValue = attr.value + attr.value * (self.mCurStepModel and self.mCurStepModel.stepAttrAdd / 10000 or 0)
        attrItem.curValueStr = string.format("%s:%s%d", FightattrName[attr.fightattr], "#F5C535", curValue)
        if self.mNextStepModel then
            local nextValue = attr.value + attr.value * (self.mNextStepModel and self.mNextStepModel.stepAttrAdd / 10000 or 0)
            attrItem.nextValueStr = string.format("%s:%s%d",FightattrName[attr.fightattr], ColorList.green, nextValue)
        else
            attrItem.nextValueStr = string.format("%s?", ColorList.green)
        end
        table.insert(attrData, attrItem)
    end
    return attrData
end

--创建界面
function ZhenJueStepUpLayer:createUI()
    --规则按钮
    local ruleBtn = ui.newButton({
        normalImage = "zh_4.png",
        position    = cc.p(self.mBgSize.width - 120, 500),
        scale = 0.9,
        clickAction = function()
            require("Data.Rule")
            ui.showRole(RuleDescription.eZhenJueStepUp)
        end
    })
    self.mBgSprite:addChild(ruleBtn)

    --属性背景图
    local attrBgSprite = ui.newSprite("c_50060.png")
    local attrBgSize = attrBgSprite:getContentSize()
    attrBgSprite:setPosition(self.mBgSize.width / 2, 310)
    self.mBgSprite:addChild(attrBgSprite)

    --子界面
    self.mChildView = ccui.Widget:create()
    self.mChildView:setAnchorPoint(0, 0)
    self.mBgSprite:addChild(self.mChildView)

    --进阶按钮
    local stepUpBtn = ui.newButton({
        normalImage = "c_7.png",
        text = TR("进阶"),
        position    = cc.p(self.mBgSize.width / 2, 70),
        clickAction = function ()
            if not self.mNextStepModel then 
                ui.showFlashView{text = TR("进阶已达最大等级!")}
                return
            end
            if checkZhenJueIsCanStepUp(self.mZhenJueInfo) then 
                self:requestStepUp()
            else
                ui.showFlashView{text = TR("消耗物品不足!")}
            end
        end
    })
    self.mBgSprite:addChild(stepUpBtn)
end

--刷新子界面
function ZhenJueStepUpLayer:refreshChildView()
    self.mChildView:removeAllChildren()
    --阵决卡牌
    local zhenJueCard = require("Common.CardNode").new({
        isBigCard      = false,
        isTouchEnabled = false,
    })
    zhenJueCard:setZhenJue(self.mZhenJueInfo, {CardShowAttr.eBorder, CardShowAttr.eZhenJueType, CardShowAttr.eZhenJueStep, CardShowAttr.eScore})
    zhenJueCard:setPosition(cc.p(self.mBgSize.width / 2, 480))
    self.mChildView:addChild(zhenJueCard)

    --属性标签
    local attrOffsetX = 170
    local attrOffsetY = 40
    local attrBeginY = 430
    local arrowNum = 2
    local arrowScale = 0.5
    local arrowSize = ui.getImageSize("c_29.png")
    arrowSize = cc.size(arrowSize.width * arrowScale - 10, arrowSize.height)
    local arrowBeginX = (self.mBgSize.width - arrowSize.width * arrowNum) / 2 
    local attrData =  self:getAttrData()
    for i, attrItem in ipairs(attrData) do
        for j, pos in ipairs({cc.p(self.mBgSize.width / 2 - attrOffsetX, attrBeginY - i * attrOffsetY),  cc.p(self.mBgSize.width / 2 + attrOffsetX, attrBeginY - i * attrOffsetY)}) do
            local tempSprite = ui.newScale9Sprite("dz_4.png")
            tempSprite:setContentSize(cc.size(200, 30))
            tempSprite:setPosition(pos)
            self.mChildView:addChild(tempSprite)
            local attrLabel = ui.newLabel({
                text        = j == 1 and attrItem.curValueStr or attrItem.nextValueStr,
                font        = _FONT_PANGWA,
                needOutLine = true,
                size        = 24,
            })
            attrLabel:setPosition(pos)
            self.mChildView:addChild(attrLabel)
            for k = 1, arrowNum do
                local arrowSprite = cc.Sprite:create("c_29.png")
                arrowSprite:setAnchorPoint(cc.p(0, 0.5))
                arrowSprite:setPosition(arrowBeginX + (k - 1) * arrowSize.width, pos.y)
                arrowSprite:setScale(arrowScale)
                self.mChildView:addChild(arrowSprite)
            end
        end
    end

    --消耗道具卡牌
    local consumeSpaceX = 130
    local consumeBeginY = 150
    local consumeBeginX = (self.mBgSize.width - consumeSpaceX * #self.mComsumeData) / 2 
    local posInfo = {cc.p(self.mBgSize.width / 2 - consumeSpaceX, consumeBeginY), cc.p(self.mBgSize.width / 2 + consumeSpaceX, consumeBeginY)}
    for i, comsumeItem in ipairs(self.mComsumeData) do
        local consumeCard = createCardNode({
            resourceTypeSub = comsumeItem.resourcetypeSub,
            modelId = comsumeItem.modelId,
            num = comsumeItem.count,
            cardShowAttrs = {CardShowAttr.eNum, CardShowAttr.eBorder, CardShowAttr.eZhenJueType},
            isTouch = true
        })
        consumeCard:setPosition(posInfo[i])
        self.mChildView:addChild(consumeCard)
        local ownNum = 0
        if comsumeItem.resourcetypeSub == ResourcetypeSub.eNewZhenJue then 
            ownNum = #self.mZhenJueUseToStepUpData
        else
            ownNum = GetResourceCount(comsumeItem.resourcetypeSub, comsumeItem.modelId)
        end
        if ownNum >= comsumeItem.count then 
            textColor = ColorList.ccGreen
        else
            textColor = ColorList.ccRed
        end
        consumeCard.mShowAttrControl[CardShowAttr.eNum].label:setTextColor(textColor)
        consumeCard.mShowAttrControl[CardShowAttr.eNum].label:setString(string.format("%d/%d", ownNum, comsumeItem.count))
    end
end

--请求进阶
function ZhenJueStepUpLayer:requestStepUp()
    --组织数据
    local comsumeZhenJueIds = {}
    for i = 1, self.mComsumeZhenJueNum do
        table.insert(comsumeZhenJueIds, self.mZhenJueUseToStepUpData[i].Id)
    end
    LoadingWait:begin()
    HttpRequest("Zhenjue", "StepUp", {self.mSlotId, self.mEnityId, comsumeZhenJueIds}, function(retVal)
        LoadingWait:ends()
        if retVal and retVal.Status == 0 then
            ui.showFlashView{text = TR("进阶成功")}
            --更新数据
            local consumeZhenJueData = {}
            for i, id in ipairs(comsumeZhenJueIds) do
               table.insert(consumeZhenJueData, {Id = id})
            end
            NetworkResData:deleteZhenJue(consumeZhenJueData)
            NetworkResData:modifyZhenJueInfo(retVal.Value)
            self.mZhenJueInfo = retVal.Value
            self:loadData()
            --刷新界面
            self:refreshChildView()
            --执行回调
            if self.mCallback then 
                self.mCallback()
            end
        end
    end)
end

return ZhenJueStepUpLayer