--[[
-- 文件名：TimedRecruitChoiceBoxLayer.lua
-- 描述：限时招募神将礼包选择界面
-- 创建人：杨科
-- 创建时间：2015.07.07
--]]

local Ctrl = require("Common.Ctrl")

require("Config.GoodsModel")
require("Config.GoodsOutputRelation")

local TimedRecruitChoiceBoxLayer = class("TimedRecruitChoiceBoxLayer", function()
return Ctrl.newFrame({
name       = "TimedRecruitChoiceBoxLayer",
background = "zdjs_5.png",
modalMask  = true,
closeImage = "",
})
end)

--[[
params:
{
outid,
selectedCallback,
}
--]]
function TimedRecruitChoiceBoxLayer:ctor(params)
    self.data = params.data
    self.recruit = params.recruit
    self.mCallBack = params.callBack
    self.mActivityEnumId = params.activityEnumId or (params.data and params.data.ActivityEnumId) or 81

    local texiao = ui.newEffect({
    parent        = self,
    effectName    = "effect_ui_zhaohuanduiwu_zijiang",
    animation     = "texiao",
    position      = cc.p(display.cx, display.cy),
    loop          = false,    -- 是否循环显示
    endRelease    = true,
    --speed         = 1.5,
    scale         = Adapter.MinScale,
    startListener = function()
    playEffect("sound_chouka2.mp3")
end,
completeListener = function()
self:createUI(params)
--self.mBgSprite:setVisible(true)
--self.__bgSprite:setVisible(true)
--self.mBgSprite:setScale(0.6 * Adapter.MinScale)
--self.mBgSprite:runAction(cc.EaseElasticOut:create(cc.ScaleTo:create(0.5, 1.0 * Adapter.MinScale)))
end,
})
end

function TimedRecruitChoiceBoxLayer:createUI(params)
    self.mBgSprite:setPosition(display.cx, display.cy + 10)

    self.mBgSize = cc.size(display.width / Adapter.MinScale, display.height / Adapter.MinScale)
    self.mBgSprite = cc.Node:create()
    self.mBgSprite:setContentSize(self.mBgSize)
    self.mBgSprite:setAnchorPoint(cc.p(0.5, 0.5))
    self.mBgSprite:setPosition(display.cx, display.cy)
    self:addChild(self.mBgSprite)
    self.mBgSprite:setScale(Adapter.MinScale)

    self.mTitleSprite = ui.newSprite("xshd_58.png")
    self.mTitleSprite:setScale(1.5)
    self.mBgSprite:addChild(self.mTitleSprite)
    self.mTitleSprite:setAnchorPoint(cc.p(0.5, 0.5))
    self.mTitleSprite:setPosition(self.mBgSize.width / 2, self.mBgSize.height / 2 + 250)
    self.mTitleSprite:runAction(cc.Sequence:create(cc.ScaleTo:create(0.25,0.9),cc.ScaleTo:create(0.15,1)))

    self.mTipNode = cc.Node:create()
    self.mBgSprite:addChild(self.mTipNode)

    local btnOK = ui.newButton{
    text        = TR("确定"),
    normalImage = "c_7.png",
    position    = cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2 - 250),
    scale       = 0.85,
    clickAction = function()
    if not self.mSeletedID then
        return ui.showFlashView{parent = self, text = TR("请选择您喜爱的神将")}
    end
    -- params.selectedCallback(self, self.mSeletedID)
    self:requestDrawGoldHero(self.mSeletedID)
end,
}
self.mBgSprite:addChild(btnOK)

self.mCardNode = self:createHeroHead(params.outid)
self.mCardNode:setAnchorPoint(cc.p(0.5, 0.5))
self.mCardNode:setPosition(self.mBgSize.width / 2, self.mBgSize.height / 2 - 140)
self.mBgSprite:addChild(self.mCardNode)
end

function TimedRecruitChoiceBoxLayer:createHeroHead(outid)
    local outGoodsModel = GoodsModel.items[outid]
    local goodsOutputRelation = GoodsOutputRelation.items[outGoodsModel.goodsOutputOddsCode]
    local outputModelIds = {}
    for _, v in pairs(goodsOutputRelation) do
        table.insert(outputModelIds, {
        resourceTypeSub = v.outputTypeID,
        modelId = v.outputModelID,
        num = v.outputNum,
        cardShowAttrs = {CardShowAttr.eName, CardShowAttr.eBorder}
        })
    end

    -- 卡牌占位大小
    local cardSize = cc.size(150, 130)

    local node = cc.Node:create()
    node:setContentSize(cardSize.width * #outputModelIds, cardSize.height)

    local centerPoint = cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2 - 30)
    local offsetX = 200
    local centerScale = 0.65
    local normalScale = 0.5
    local centerIdx = math.floor((#outputModelIds + 1) / 2)

    local function swapIdxToCenter( tempTab,idx )
    local tempV = tempTab[centerIdx]
    tempTab[centerIdx] = tempTab[idx]
    tempTab[idx] = tempV
end

local tempTab = clone(outputModelIds)
swapIdxToCenter(tempTab,1)

local figureList = {}
for idx, cardData in ipairs(tempTab) do
    local endPoint = cc.p(centerPoint.x + (idx - centerIdx) * offsetX,centerPoint.y)
    local startPoint = cc.p(0,0)
    local delay = 0
    if idx < centerIdx then -- left
        delay = 0.25
        startPoint = cc.p(-200,endPoint.y)
    elseif idx > centerIdx then -- right
    startPoint = cc.p(self.mBgSize.width + 200,endPoint.y)
    delay = 0.5
else
startPoint = cc.p(centerPoint.x,display.height)
delay = 0
end

local figureNode = figure.createFigure({
heroModelID = cardData.modelId,
parent      = self.mBgSprite,
position    = startPoint,
scale       = (idx == centerIdx and centerScale or normalScale),
zorder      = 5,
})
table.insert(figureList,{modelId = cardData.modelId,node = figureNode})

local func
if idx == centerIdx then
    func = function ( ... )
    local effect = ui.newEffect({
    parent     = self.mBgSprite,
    effectName = "effect_ui_xuanzhong",
    animation  = "hou",
    position   = centerPoint,
    loop       = true,
    scale      = Adapter.MinScale,
    })
    effect:setLocalZOrder(4)

    effect = ui.newEffect({
    parent     = self.mBgSprite,
    effectName = "effect_ui_xuanzhong",
    animation  = "qian",
    position   = centerPoint,
    loop       = true,
    scale      = Adapter.MinScale,
    })
    effect:setLocalZOrder(6)
end
end

local action
if func then
    action = cc.Sequence:create(
    cc.DelayTime:create(delay),
    cc.EaseExponentialIn:create(cc.MoveTo:create(0.25,endPoint)),
    cc.CallFunc:create(function ( ... )
    func()
end))
else
action = cc.Sequence:create(
cc.DelayTime:create(delay),
cc.EaseExponentialIn:create(cc.MoveTo:create(0.25,endPoint)))
end
figureNode:runAction(action)
end

local function setCenterFigure( heroModelID )
for i,v in ipairs(figureList) do
    if v.modelId == heroModelID then
        swapIdxToCenter(figureList,i)
        break
    end
end

for i,v in ipairs(figureList) do
    if v.modelId == heroModelID then
        v.node:runAction(cc.ScaleTo:create(0.25,centerScale))
        v.node:runAction(cc.MoveTo:create(0.25,centerPoint))
    else
    v.node:runAction(cc.ScaleTo:create(0.25,normalScale))
    v.node:runAction(cc.MoveTo:create(0.25,cc.p(centerPoint.x + (i - centerIdx) * offsetX,centerPoint.y)))
end
end
end

-- 光标
local cursorSprite = ui.newSprite("c_34.png")
cursorSprite:setPosition(cc.p(0, -9999))
cursorSprite:setScale(0)
node:addChild(cursorSprite, 2)

--- 创建卡牌
local card = {}
local xPos = cardSize.width / 2
local xOffset = cardSize.width

for idx, cardData in ipairs(outputModelIds) do
    local posX = xPos  -- 闭包问题
    cardData.isTouch = true
    cardData.callFunc = function()
    if self.mSeletedID and self.mSeletedID == cardData.modelId then
        return
    end

    cursorSprite:setPosition(posX, 65)
    setCenterFigure(cardData.modelId)
    self.mSeletedID = cardData.modelId
end

local cardNode = createCardNode(cardData)
cardNode:setScale(0)
table.insert(card, cardNode)

cardNode:runAction(cc.Sequence:create(
cc.DelayTime:create(idx * 0.25),
cc.ScaleTo:create(0.15,1)))

cardNode:setPosition(xPos, 65)
xPos = xPos + xOffset
node:addChild(cardNode)

if not self.mSeletedID then
    self.mSeletedID = cardData.modelId
    cursorSprite:setPosition(cc.p(posX,65))
    cursorSprite:runAction(cc.Sequence:create(
    cc.DelayTime:create(idx * 0.25),
    cc.ScaleTo:create(0.15,1)))
end
end
node.card = card

return node
end

function TimedRecruitChoiceBoxLayer:setSelected(cardData)
    if self.mTipNode then
        self.mTipNode:removeFromParent()
        self.mTipNode = nil
    end
    if self.mSeletedID and self.mSeletedID == cardData.modelId then
        return
    end

    local delta = 0.4

    -- 第一次选择
    if not self.mSeletedID then
        --self.mCardNode:runAction(cc.MoveBy:create(delta, cc.p(0, -50)))
        --self.mTitleSprite:runAction(cc.MoveBy:create(delta, cc.p(0, 50)))
    end

    if self.mHeroAni then
        local heroAni = self.mHeroAni
        self.mHeroAni = nil

        if heroAni._heroSoundId then
            stopEffect(heroAni._heroSoundId)
        end
        heroAni:runAction(cc.Sequence:create(
        cc.JumpTo:create(delta, cc.p(self.mBgSize.width + 200, self.mBgSize.height / 2 - 30), 160, 1),
        cc.CallFunc:create(function()
        heroAni:removeFromParent()
    end)
    ))
end

local heroAni = cc.Node:create()
heroAni:setPosition(-200, self.mBgSize.height / 2)
self.mBgSprite:addChild(heroAni)

figure.createFigure({
heroModelID = cardData.modelId,
parent      = heroAni,
position    = cc.p(0, 0),
scale       = 0.65,
})

require("Config.HeroModel")
local tempModel = HeroModel.items[cardData.modelId]
if tempModel then
    if tempModel.staySound and tempModel.staySound ~= "" then
        local tempStr = string.format("%s.mp3", tempModel.staySound)
        heroAni._heroSoundId = playEffect(tempStr)
    end
    -- 显示音效对应的文字和文字背景
    if tempModel.chatText and tempModel.chatText ~= "" then
        -- 气泡框
        heroAni._talkingBgSprite = cc.Sprite:create("dw_15.png")
        heroAni._talkingBgSprite:setAnchorPoint(cc.p(0, 0))
        heroAni._talkingBgSprite:setScale(1.5)
        heroAni._talkingBgSprite:setPosition(80, 150)
        heroAni:addChild(heroAni._talkingBgSprite, 16)

        -- 内容
        local tempSize = ui.getImageSize("dw_15.png")
        heroAni._talkingLabel = ui.newLabel({
        text       = "",
        font       = _FONT_DEFAULT,
        size       = 18,
        color      = ColorList.ccBlack,
        align      = ui.TEXT_ALIGN_LEFT,
        valign     = ui.TEXT_VALIGN_CENTER,
        dimensions = cc.size(tempSize.width * 0.75, tempSize.height * 0.75)
        })
        heroAni._talkingLabel:setPosition(cc.p(tempSize.width * 0.53, tempSize.height / 2))
        heroAni._talkingLabel:setString("    " .. tempModel.chatText)
        heroAni._talkingBgSprite:addChild(heroAni._talkingLabel)

        heroAni._talkingBgSprite:stopAllActions()
        heroAni._talkingBgSprite:setOpacity(255)
        heroAni._talkingBgSprite:setScale(0.1)
        local array = {
        cc.Show:create(),
        cc.ScaleTo:create(0.2, 1.2),
        cc.ScaleTo:create(0.1, 0.8),
        cc.ScaleTo:create(0.1, 1),
        cc.DelayTime:create(2),
        cc.FadeOut:create(0.5),
        cc.Hide:create(),
        }
        heroAni._talkingBgSprite:runAction(cc.Sequence:create(array))
    end
end

heroAni:runAction(cc.JumpTo:create(delta, cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2 - 30), 160, 1))
self.mHeroAni = heroAni

self.mSeletedID = cardData.modelId
end

--------[[网络相关]]-----
--- 请求领取抽到的神将选择包
function TimedRecruitChoiceBoxLayer:requestDrawGoldHero(heroID)
    LoadingWait:begin(self)
    local actId = self.mActivityEnumId or (self.data and self.data.ActivityEnumId) or 81
    HttpRequest("TimedRecruitInfo", "DrawGoldHero", {heroID, actId}, function(result)
    LoadingWait:ends()
    if result and result.Status == 0 then
        self:handleDrawGoldHero(true, result.Value, self.mCallBack)
    end
end)
end

function TimedRecruitChoiceBoxLayer:handleDrawGoldHero(ok, content, callBack)
    if not ok then return end
        dump(content)
        -- local cache = CacheData:get("TimedRecruitLayer.refreshData")
        -- if cache then
        --     cache["DrawGoldHero"] = 1
        -- end
        self.data["DrawGoldHero"] = 1

        local tempData = self.recruit
        self:removeFromParent()

        Ctrl.showRewardList(content, callBack)
        -- LayerManager.addLayer({name = "Store.RecruitResultLayer",
        --     data = {
        --         HeroList = content.BaseGetGameResourceList,
        --         RecruitType = tempData,
        --         RecruitCallback = callBack,
        --         limitHero = true
        --     },
        --     cleanUp = false
        -- })
    end

    return TimedRecruitChoiceBoxLayer
