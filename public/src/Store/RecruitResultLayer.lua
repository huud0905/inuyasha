--[[
文件名：RecruitResultLayer.lua
描述：招募结果展示页
创建人：shuaixitao
创建时间：2014.08.6
-- ]]

require("Config.HeroRecruitModel")
require("Config.QualityModel")
require("Config.HeroModel")
require("Config.GoodsModel")

local scheduler = cc.Director:getInstance():getScheduler()

--- 招募类型枚举
local RecruitEnum = {
normal      = 1,
normalTen   = 10,
good        = 2,
excellent   = 3,
excellentEx = 30
}

local ROW_COUNT  = 5

local RecruitResultLayer = class("RecruitResultLayer", function()
local layer =  CCLayerExtend.extend(require("Common.ModalColorLayer").new({
color4B = cc.c4b(0, 0, 0, 200),
bgImage = "",
closeBtnImage = ""
}))
local function onNodeEvent(event)
if "enter" == event then
    if layer.onEnter then
        layer:onEnter()
    end
elseif ("enterTransitionFinish" == event) and (layer.onEnterTransitionFinish) then
layer:onEnterTransitionFinish()
elseif "exit" == event then
if layer.onExit then
    layer:onExit()
end
end
end
layer:registerScriptHandler(onNodeEvent)

return layer
end)

function RecruitResultLayer:ctor(heroList, recruitType, callback, closeCallback, from, data, activityId)
    self.mIndex = 1
    self.mTouchEnabled = true
    self.mHeroList = heroList
    self.mRecruitCallback = callback
    self.mCloseCallback = closeCallback
    self.mRecruitType = recruitType
    self.data = data
    self.ActivityEnumId = activityId

    self.mCloseBtn = ui.newButton({
    normalImage = "c_7.png",
    position = Adapter.AutoPos(428, 50),
    text = TR("关闭"),
    fontSize = 22,
    scale = 0.85,
    textColor = ColorList.ccBtnText,
    outlineColor = ColorList.ccOutline,
    clickAction = function()
    --- 新手引导逻辑
    local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
    if eventId == 105  -- 箭头指向召唤结算界面的关闭按钮
        or eventId == 1052 then -- 精灵引导指向召唤结算界面的关闭按钮（131）
        --               or eventId == 131 then -- 精灵引导指向召唤结算界面的关闭按钮
        self:nextStep(eventId)
    end
    --- 新手引导逻辑结束

    if self.mCloseCallback then
        self.mCloseCallback()
    end

    self:removeFromParent()
end
})
self.mCloseBtn:setScale(Adapter.MinScale * 0.9)
self:addChild(self.mCloseBtn)

-- 召唤消耗
if self.mRecruitType then
    local used = self:getRecruitConsume(self.mRecruitType)
    if from ~= "store" and self.mRecruitType == RecruitEnum.excellentEx then
        -- 限时神将抽十次不打折
        used = self:getRecruitConsume(RecruitEnum.excellent)
        used.count = used.count * 10
    end

    local newRecruiteType = self.mRecruitType

    if self.mRecruitType == RecruitEnum.normalTen then
        -- 如果梦境召唤后招募令不足十个
        local normalUseRecourceCnt = NetworkResData:getGoodsCountByModelId(used.modelId)
        if normalUseRecourceCnt < 10 then
            newRecruiteType = RecruitEnum.normal

            -- 重新获取召唤消耗
            used = self:getRecruitConsume(self.mRecruitType)
        end
    end

    local consume = used.count
    local tmpOffset = 38
    local scale = 1.0
    local aFont = 20
    local iconImage = GetPlayerAttrImage(used.resourcetypeSub)
    if self.mRecruitType == RecruitEnum.normal or self.mRecruitType == RecruitEnum.normalTen then
        consume   = NetworkResData:getGoodsCountByModelId(used.modelId)
        iconImage = "db_"..GoodsModel.items[used.modelId].pic..".png"
        tmpOffset = 38
        aFont     = 24
    end

    local welfare = require("TimedActivity.WelfareData")
    -- 是否打折
    local priceSave = welfare:getRecruitHero()
    if priceSave
        and self.mRecruitType ~= RecruitEnum.normal     -- 非梦境召唤
        and self.mRecruitType ~= RecruitEnum.normalTen
        and from == "store"  then  -- 在召唤商城里显示(除此还可能在限时神将活动中显示)
        consume = consume * priceSave / 100
    end

    local priceLabel = ui.createLabelWithBg({
    bgFilename   = iconImage,
    labelStr     = tostring(consume),
    fontSize     = aFont,
    alignType    = ui.TEXT_ALIGN_LEFT,
    color        = ColorList.ccWhite,
    needOutLine  = true,
    outlineColor = ColorList.ccOutline,
    offset       = tmpOffset
    })
    priceLabel:setScaleX(Adapter.AutoScaleX * scale)
    priceLabel:setScaleY(Adapter.AutoScaleY * scale)
    priceLabel:setPosition(Adapter.AutoPos(650, 90))
    self:addChild(priceLabel)

    local textStr = TR("再招一次")
    if self.mRecruitType == RecruitEnum.excellentEx or newRecruiteType == RecruitEnum.normalTen then
        textStr = TR("再招十次")
    end

    local btnRecruit = ui.newButton({
    normalImage  = "c_7.png",
    position     = Adapter.AutoPos(688, 50),
    text         = textStr,
    fontSize     = 20,
    --scale        = 0.85,
    textColor    = ColorList.ccBtnText,
    outlineColor = ColorList.ccOutline,
    clickAction  = function()
    self.mRecruitCallback(newRecruiteType)
    self:removeFromParent()
end
})
btnRecruit:setScale(Adapter.MinScale * 0.9)
self:addChild(btnRecruit)
else
self.mCloseBtn:setPosition(Adapter.AutoPos(1136 / 2, 60))
end

performWithDelay(self,function ( ... )
-- 召唤十次
if self.mHeroList[1].Hero and #self.mHeroList[1].Hero > 1 then
    self.mClickLayer = cc.Layer:create()
    local function onTouchBegin(touch, event)
    return self.mTouchEnabled
end
local function onTouchEnd(touch, event)
self.mTouchEnabled = false
end
self:addChild(self.mClickLayer)
local listener = cc.EventListenerTouchOneByOne:create()
--listener:setSwallowTouches(true)
listener:registerScriptHandler(onTouchBegin, cc.Handler.EVENT_TOUCH_BEGAN)
listener:registerScriptHandler(onTouchEnd, cc.Handler.EVENT_TOUCH_ENDED)
local dispatcher = self.mClickLayer:getEventDispatcher()
dispatcher:addEventListenerWithSceneGraphPriority(listener, self.mClickLayer)

self:createTenRecruitUi()
return
else
self:createRecruitUi()
end

-- 执行该页面当前的新手引导步骤, 为了让播放获得学员特效时不显示新手引导遮罩，需要中 createRecruitUi 函数调用之前调用
self:executeGuide()
end,0.01)
end

function RecruitResultLayer:onExit()
    self:closeScheduler()
end

function RecruitResultLayer:showHeroCard(isShowDebrais,good,hero,point,scale,callback)
    local heroModel = HeroModel.items[hero.HeroModelId]
    local quality = heroModel.quality
    local heroStarLv = QualityModel.items[heroModel.quality].starLV
    if not heroModel then
        ui.showFlashView({
        parent = self,
        image = nil,
        text = string.format(TR("主将[%d]没有在模型表"), hero.HeroModelId)
        })
        return
    end

    local heroCard = require("Common.CardNode").new({
    isBigCard = true,
    isTouchEnabled = true,
    onClickCallback = function()
    self:addChild(require("Hero.HeroInforLayer").new(hero),10)
end
})

heroCard:setCardData({
isBigCard = true,
resourceTypeSub = ResourcetypeSub.eHero,
instanceData = hero,
cardShowAttrs = {CardShowAttr.eHeroRace,CardShowAttr.eStar,CardShowAttr.eQuality,}
})
heroCard:setPosition(point)
heroCard:setScale(0.0 * Adapter.MinScale * scale)
heroCard:setOpacity(100)
self:addChild(heroCard,5)

local cardSize = heroCard:getContentSize()
local bgNameSprite = ui.newSprite("zhh_56.png")
bgNameSprite:setRotation(90)
bgNameSprite:setPosition(cc.p(cardSize.width * 0.5,cardSize.height * 0.95))
heroCard:addChild(bgNameSprite)

local nameLabel = ui.newLabel({
text = heroModel.name,
color = GetColorByQuality(quality,1,true),
font = _FONT_PANGWA,
size = 24,
needOutLine = true,
-- dimensions = cc.size(25,0),
})
nameLabel:setPosition(cc.p(bgNameSprite:getContentSize().width * 0.45,bgNameSprite:getContentSize().height / 2))
nameLabel:setRotation(-90)
bgNameSprite:addChild(nameLabel)

local starRoot = heroCard.mShowAttrControl[CardShowAttr.eStar].node
local starNodeList = starRoot and starRoot.star or {}
for i,v in ipairs(starNodeList) do
    v:setVisible(false)
end

if isShowDebrais then
    if good then
        --额外碎片
        local bg1 = ui.newSprite("c_129.png")

        local labelInfo = ui.newLabel({
        text = TR("额外获得"),
        font = _FONT_PANGWA,
        size = 24,
        color = ColorList.ccGold,
        needOutLine = true,
        })
        --碎片
        local cardDebrias = createCardNode({
        resourceTypeSub = good.resourcetypeSub,
        modelId = good.GoodsModelId,
        cardShowAttrs = {CardShowAttr.eBorder,CardShowAttr.eDebris},
        isTouch = true
        })
        cardDebrias:setScale(0.7)
        --碎片的数量
        local debriasNum = ui.newLabel({
        text = string.format("x%d",good.Num),
        font = _FONT_PANGWA,
        size = 24,
        color = ColorList.ccGold,
        needOutLine = true,
        })
        bg1:setPosition(cc.p(cardSize.width * 0.5,- 30))
        labelInfo:setPosition(cc.p(cardSize.width * 0.25,- 30))
        cardDebrias:setPosition(cc.p(cardSize.width * 0.55,- 30))
        debriasNum:setPosition(cc.p(cardSize.width * 0.7,- 30))
        heroCard:addChild(bg1)
        heroCard:addChild(labelInfo)
        heroCard:addChild(cardDebrias)
        heroCard:addChild(debriasNum)
    end
end




local sound = "sound_chouka1.mp3"
local tmpEffectName = "effcet_ui_renwuzhaomu_a"
local animationName = "animation"

if quality == 13 then
    sound = "sound_chouka2.mp3"
    tmpEffectName =  "effcet_ui_renwuzhaomu_b"
    animationName = "zhaomu"
elseif quality > 13 then
sound = "sound_chouka2.mp3"
tmpEffectName =  "effcet_ui_renwuzhaomu_c"
animationName = "zhaomu"
end

ui.newEffect({
parent = self,
effectName = tmpEffectName,
animation = animationName,
position = point,
loop = false,
scale = 0.5 * scale,
startListener = function()
playEffect(sound)
end,
endListener = function ( ... )
end,
})

local function createStarEffect( ... )
local beiGuangEffectName
if quality >= 13 and quality < 15 then
    beiGuangEffectName = "effect_ui_renwutupo_beijingguang"
elseif quality >= 15 then
beiGuangEffectName = "effect_ui_zhuangbei_beijingguang_hongcheng"
end

if beiGuangEffectName then
    local bgGuang = ui.newEffect({
    parent = heroCard.mFigureNode,
    effectName = beiGuangEffectName,
    animation = "guang",
    position = cc.p(heroCard:getContentSize().width / 2,heroCard:getContentSize().height / 3),
    loop = true,
    scale = 1 * scale,
    })
    bgGuang:setLocalZOrder(-1)
end

for i,v in ipairs(starNodeList) do
    local x,y = v:getPosition()
    v:runAction(cc.Sequence:create(cc.DelayTime:create(i * 0.15),cc.CallFunc:create(function ( ... )
    ui.newEffect({
    parent = starRoot,
    effectName = "effect_ui_xingxing",
    animation = "xingxing",
    position = cc.p(x,y),
    scale = 0.4,
    loop = false,
    endRelease = false,
    })
end)))
end
end

local action = cc.Sequence:create(
cc.DelayTime:create(0.6),
cc.CallFunc:create(function ( ... )
if callback then
    callback()
end
end),
cc.DelayTime:create(0.2),
cc.ScaleTo:create(0.15, 0.9 * Adapter.MinScale * scale),
cc.CallFunc:create(function ( ... )
if quality >= 13 then
    ui.newEffect({
    parent = self,
    scale = 0.5 * scale,
    effectName = tmpEffectName,
    animation = "chibang",
    position = point,
    loop = false,
    })
end
createStarEffect()
end))
heroCard:runAction(action)
heroCard:runAction(cc.Sequence:create(cc.DelayTime:create(0.8),cc.FadeIn:create(0.15)))
end

function RecruitResultLayer:createRecruitUi()
    local hero = self.mHeroList[1].Hero[1]
    local good = self.mHeroList[1].Goods and self.mHeroList[1].Goods[1]

    self:showHeroCard(true,good or nil,hero,Adapter.AutoPos(1136 / 2, 360),1)

    if not HeroModel.items[hero.HeroModelId] then
        return
    end

    local heroStarLv = QualityModel.items[HeroModel.items[hero.HeroModelId].quality].starLV
    if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) and heroStarLv > 4 then
        if IPlatform:getInstance():getConfigItem("Wechat") == "true" then
            local btnWeChat = ui.newButton({
            normalImage = "c_7.png",
            position = Adapter.AutoPos(568, 130),
            text = TR("微信分享"),
            fontSize = 22,
            textColor = ColorList.ccBtnText,
            outlineColor = ColorList.ccOutline,
            clickAction = function()
            local ctrl = require("Common.Ctrl")
            ctrl.shareContent({
            Platform = "WechatMoments",
            Title = TR("微信分享"),
            Text = TR("我刚刚在《妖の物语》里面招募到了1个橙色神将，你还等什么，快来一起战斗。")
            })
        end
        })
        self:addChild(btnWeChat)
    end
end
end

function RecruitResultLayer:closeScheduler()
    if self.mScheduleHandle  then
        print("closeScheduler")
        scheduler:unscheduleScriptEntry(self.mScheduleHandle)
        self.mScheduleHandle = nil
    end
end

-- 是否显示神将页面
function RecruitResultLayer:isShowGodLayer(callBack)
    local activityId = self.ActivityEnumId
    local config = TimedRecruitModel.items[activityId]
    local layer = require("TimedActivity.TimedRecruitChoiceBoxLayer").new({
    outid = config.goldHeroModelID,
    recruit = self.mRecruitType,
    data = self.data,
    callBack = callBack,
    })
    self:addChild(layer, 10)
end

function RecruitResultLayer:createTenRecruitUi(nextPlayEffect)
    if self.mTouchEnabled == false then
        for i = self.mIndex, table.maxn(self.mHeroList[1].Hero) do
            local j = i % ROW_COUNT
            if j == 0 then j = ROW_COUNT end
                local x = 180 + (j - 1) * 190
                local y = 480 - math.floor((i - 1) / ROW_COUNT) * 260
                local hero = self.mHeroList[1].Hero[i]
                local heroModel = HeroModel.items[hero.HeroModelId]
                local heroStarLv = QualityModel.items[heroModel.quality].starLV
                local heroCard = require("Common.CardNode").new({
                isBigCard = true,
                isTouchEnabled = true,
                onClickCallback = function()
                self:addChild(require("Hero.HeroInforLayer").new(hero),10)
            end
            })
            heroCard:setHero(hero, {CardShowAttr.eHeroRace,CardShowAttr.eStar,CardShowAttr.eQuality}, true) --{isBigCard = true, resourceTypeSub = ResourcetypeSub.eHero, instanceData = hero})
            heroCard:setPosition(Adapter.AutoPos(x, y))
            heroCard:setScale(0.54 * Adapter.MinScale)
            self:addChild(heroCard)

            local cardSize = heroCard:getContentSize()
            local bgNameSprite = ui.newSprite("zhh_56.png")
            bgNameSprite:setRotation(90)
            bgNameSprite:setPosition(cc.p(cardSize.width * 0.5,cardSize.height * 0.95))
            heroCard:addChild(bgNameSprite)

            local nameLabel = ui.newLabel({
            text = heroModel.name,
            color = GetColorByQuality(heroModel.quality,1,true),
            font = _FONT_PANGWA,
            size = 24,
            needOutLine = true,
            -- dimensions = cc.size(25,0),
            })
            nameLabel:setRotation(- 90)
            nameLabel:setPosition(cc.p(bgNameSprite:getContentSize().width * 0.45,bgNameSprite:getContentSize().height / 2))
            bgNameSprite:addChild(nameLabel)

            local beiGuangEffectName
            if heroModel.quality >= 13 and heroModel.quality < 15 then
                beiGuangEffectName = "effect_ui_renwutupo_beijingguang"
            elseif heroModel.quality >= 15 then
            beiGuangEffectName = "effect_ui_zhuangbei_beijingguang_hongcheng"
        end

        if beiGuangEffectName then
            local bgGuang = ui.newEffect({
            parent = heroCard.mFigureNode,
            effectName = beiGuangEffectName,
            animation = "guang",
            position = cc.p(heroCard:getContentSize().width / 2,heroCard:getContentSize().height / 3),
            loop = true,
            })
            bgGuang:setLocalZOrder(-1)
        end

        if nextPlayEffect then
            self.mTouchEnabled = true
            self.mIndex = self.mIndex + 1
            self:createTenRecruitUi()
            return
        end
    end

    if table.maxn(self.mHeroList[1].Hero) == 9 then
        self:isShowGodLayer(self.mRecruitCallback)
    end
    return
end
local good = self.mHeroList[1].Goods and self.mHeroList[1].Goods[1]
if good then
    --额外碎片
    local labelInfo = ui.newLabel({
    text = TR("额外获得"),
    font = _FONT_PANGWA,
    size = 24,
    color = ColorList.ccGold,
    needOutLine = true,
    })
    --碎片
    local cardDebrias = createCardNode({
    resourceTypeSub = good.resourcetypeSub,
    modelId = good.GoodsModelId,
    cardShowAttrs = {CardShowAttr.eBorder,CardShowAttr.eDebris},
    isTouch = true
    })
    cardDebrias:setScale(0.7)
    --碎片的数量
    local debriasNum = ui.newLabel({
    text = string.format("x%d",good.Num),
    font = _FONT_PANGWA,
    size = 24,
    color = ColorList.ccGold,
    needOutLine = true,
    })
    labelInfo:setPosition(Adapter.AutoPos(830,50))
    labelInfo:setScale(0.6 * Adapter.MinScale)
    cardDebrias:setPosition(Adapter.AutoPos(900,50))
    cardDebrias:setScale(0.6 * Adapter.MinScale)
    debriasNum:setPosition(Adapter.AutoPos(940,50))
    debriasNum:setScale(0.6 * Adapter.MinScale)
    self:addChild(labelInfo)
    self:addChild(cardDebrias)
    self:addChild(debriasNum)
end

if self.mIndex > table.maxn(self.mHeroList[1].Hero) then
    if table.maxn(self.mHeroList[1].Hero) == 9 then
        self:isShowGodLayer(self.mRecruitCallback)
    end
    return
end

local j = self.mIndex % ROW_COUNT
if j == 0 then j = ROW_COUNT end
    local x = 180 + (j - 1) * 190
    local y = 480 - math.floor((self.mIndex - 1) / ROW_COUNT) * 260

    local hero = self.mHeroList[1].Hero[self.mIndex]
    local good = self.mHeroList[1].Goods and self.mHeroList[1].Goods[1] or nil
    if HeroModel.items[hero.HeroModelId].quality >= 15 then
        local layer = require("Store.RecruitResultLayer").new({[1] = {Hero = {[1] = hero}}},nil,nil,function()
        if not tolua.isnull(self) then
            self.mTouchEnabled = false
            self:createTenRecruitUi(true)
        end
    end)

    if not tolua.isnull(self:getParent()) then
        self:getParent():addChild(layer)
    else
    local curScene = cc.Director:getInstance():getRunningScene()
    --local Zorder = curScene:getChildrenCount()
    curScene:addChild(layer,9)
end
else
self:showHeroCard(false,good,hero,Adapter.AutoPos(x, y),0.6,function ( ... )
self.mIndex = self.mIndex + 1
self:createTenRecruitUi()
end)
end
end

function RecruitResultLayer:getRecruitConsume(type)
    for k,v in pairs(HeroRecruitModel.items) do
        if k == type then
            local retsList = AnalysisStrResList(v.recruitUse)
            return  retsList[1]
        end
    end
end

-- 播放待机的音效
function RecruitResultLayer:playHeroEffect(card, heroModelId)

    if self.mHeroEffectSprite then
        self.mHeroEffectSprite:setVisible(false)
    end
    if self.mHeroSoundId then
        stopEffect(self.mHeroSoundId)
        self.mHeroSoundId = nil
    end

    local tempModel = HeroModel.items[heroModelId]
    if tempModel then
        if tempModel.staySound and tempModel.staySound ~= "" then
            local tempStr = string.format("%s.mp3", tempModel.staySound)
            self.mHeroSoundId = playEffect(tempStr)
        end
        -- 显示音效对应都文字和文字背景
        if tempModel.chatText and tempModel.chatText ~= "" then
            if not self.mHeroEffectSprite then
                self.mHeroEffectSprite = cc.Sprite:create("dw_15.png")
                self.mHeroEffectSprite:setAnchorPoint(cc.p(0, 0))
                self.mHeroEffectSprite:setPosition(cc.p(card:getContentSize().width * 0.7, card:getContentSize().height * 0.7))
                card:addChild(self.mHeroEffectSprite, 16)
            end
            if not self.mHeroEffectLabel then
                local tempSize = ui.getImageSize("dw_15.png")
                self.mHeroEffectLabel = ui.newLabel({
                text = "",
                font = _FONT_DEFAULT,
                size = 18,
                color = ColorList.ccBlack,
                align = ui.TEXT_ALIGN_LEFT,
                valign = ui.TEXT_VALIGN_CENTER,
                dimensions = cc.size(tempSize.width * 0.75, tempSize.height * 0.75)
                })
                self.mHeroEffectLabel:setPosition(cc.p(tempSize.width * 0.53, tempSize.height / 2))
                self.mHeroEffectSprite:addChild(self.mHeroEffectLabel)
            end

            self.mHeroEffectLabel:setString("    " .. tempModel.chatText)
            self.mHeroEffectSprite:stopAllActions()
            self.mHeroEffectSprite:setOpacity(255)
            self.mHeroEffectSprite:setScale(0.1)
            local array = {
            cc.Show:create(),
            cc.ScaleTo:create(0.2, 1.2),
            cc.ScaleTo:create(0.1, 0.8),
            cc.ScaleTo:create(0.1, 1),
            cc.DelayTime:create(2),
            cc.FadeOut:create(0.5),
            cc.Hide:create(),
            }
            self.mHeroEffectSprite:runAction(cc.Sequence:create(array))
        end
    end
end

-- =============================== 新手引导相关逻辑 ============================
--- 执行该页面当前的引导步骤
function RecruitResultLayer:executeGuide()
    -- 获取强制引导的当前步骤的eventId
    local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
    print("eventId:", eventId)
    if eventId == 105  -- 箭头指向召唤结算界面的关闭按钮
        or eventId == 1052 then -- 精灵引导指向召唤结算界面的关闭按钮（131）
        --            or eventId == 131 then -- 精灵引导指向召唤结算界面的关闭按钮

        if self.mGuideLayer then
            self.mGuideLayer:setGuideInfo({
            eventID = eventId,
            getCrystalRectCb = handler(self, self.getGuideCrystalRect),
            getClickRectCb = handler(self, self.getClickRect),
            getHintPosCb = handler(self, self.getHintPos),
            nextStepCb = handler(self, self.nextStep),
            })
        else
        self.mGuideLayer = require("Guide.GuideLayer").new({
        eventID = eventId,
        getCrystalRectCb = handler(self, self.getGuideCrystalRect),
        getClickRectCb = handler(self, self.getClickRect),
        getHintPosCb = handler(self, self.getHintPos),
        nextStepCb = handler(self, self.nextStep),
        })
        self.mGuideLayer:setPosition(cc.p(0, 0))
        self:addChild(self.mGuideLayer, 255)
    end

    return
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
function RecruitResultLayer:getGuideCrystalRect(eventId)
    if eventId == 105 then -- 箭头指向召唤结算界面的关闭按钮
        return getControlWorldSpaceRect(self.mCloseBtn)
    elseif eventId == 1052 then -- 精灵引导指向召唤结算界面的关闭按钮（131）
    return getControlWorldSpaceRect(self.mCloseBtn)
    --    elseif eventId == 131 then -- 精灵引导指向召唤结算界面的关闭按钮
    --        return getControlWorldSpaceRect(self.mCloseBtn)
end

return cc.rect(0, 0, 0, 0)
end

--- 获取引导的点击区域
--[[
-- 参数：
eventId：事件ID
]]
function RecruitResultLayer:getClickRect(eventId)
    if eventId == 105 then -- 箭头指向召唤结算界面的关闭按钮
        return getControlWorldSpaceRect(self.mCloseBtn)
    elseif eventId == 1052 then -- 精灵引导指向召唤结算界面的关闭按钮（131）
    return getControlWorldSpaceRect(self.mCloseBtn)
    --    elseif eventId == 131 then -- 精灵引导指向召唤结算界面的关闭按钮
    --        return getControlWorldSpaceRect(self.mCloseBtn)
end

return cc.rect(0, 0, 0, 0)
end

-- 获取提示位置
function RecruitResultLayer:getHintPos(eventId)
    if eventId == 105 or eventId == 1052 then
        return Adapter.AutoPos(260, 400), true
    end
end

--- 执行下一步引导
--[[
-- 参数：
eventId：事件ID
]]
function RecruitResultLayer:nextStep(eventId)
    GuideMng:addGuideOrdinal(GuideMng.mainGuideId)
    --    GuideMng:setGuideOrdinal(GuideMng.mainGuideId, 2)

    self:executeGuide()
end

return RecruitResultLayer

