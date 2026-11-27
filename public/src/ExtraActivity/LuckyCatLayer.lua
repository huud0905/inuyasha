--[[
文件名：LuckyCatLayer
描述：招财符
创建人：黄涛（大）
创建时间：2014.06.18
-- ]]

require("Config.VipModel")
require("Config.ZcsfUseRelation")
require("Config.ZcsfTypeModel")

local LuckyCatLayer = class("LuckyCatLayer", function(params)
return ui.newSprite(params.background)
end)

function LuckyCatLayer:ctor(params)
    self.mParams = params
    self.Bgsprite = self

    self:createUi()

    self:requestInitData()
end

function LuckyCatLayer:createUi()

    local bgSize = self.Bgsprite:getContentSize()

    --招财猫
    local animation = cc.Animation:create()
    for i = 15, 17 do
        local name = string.format("zc_%d.png", i)
        dump(name, "animation:addSpriteFrameWithFile:")
        animation:addSpriteFrameWithFile(name)
    end
    animation:addSpriteFrameWithFile("zc_16.png")
    animation:addSpriteFrameWithFile("zc_15.png")
    animation:setDelayPerUnit(1.2 / 5.0)
    --    animation:setRestoreOriginalFrame(true)

    local action = cc.Animate:create(animation)
    local sprite3 = cc.Sprite:create("zc_15.png")

    self.Bgsprite:addChild(sprite3)
    sprite3:setPosition(cc.p(bgSize.width / 2 - 20, bgSize.height / 2 + 110))
    sprite3:runAction(cc.RepeatForever:create(action))

    --保底收益框
    local baodi = cc.Sprite:create("zc_14.png")
    baodi:setPosition(130, bgSize.height - 80)
    self:addChild(baodi)

    --保底收益文字
    local baodiLable = ui.newLabel({
    text = TR("保底收益"),                          -- 显示的内容
    size = 26,
    color = ColorList.ccBlack
    })
    baodiLable:setPosition(cc.p(baodi:getContentSize().width / 2, baodi:getContentSize().height * 0.75 - 4))
    baodi:addChild(baodiLable )

    --保底收益金币
    local baodiGold = cc.Sprite:create(GetPlayerAttrImage(ResourcetypeSub.eGold, false))
    baodiGold :setPosition(cc.p(baodi:getContentSize().width * 0.3, baodi:getContentSize().height * 0.35))
    baodi:addChild(baodiGold )

    --可得到的金币
    self.mGetGold = ui.newLabel({
    text = "",
    font = _FONT_DEFAULT,
    size = 32,
    })
    self.mGetGold:setPosition(cc.p(baodi:getContentSize().width * 0.4, baodi:getContentSize().height * 0.35))
    self.mGetGold:setAnchorPoint(cc.p(0, 0.5))
    baodi:addChild(self.mGetGold)


    --失效时间底图
    local timeBg = cc.Sprite:create("zc_12.png")
    self.Bgsprite:addChild(timeBg)
    timeBg:setPosition(cc.p(bgSize.width / 2 + 40, bgSize.height / 2))
    --失效时间lable
    self.mLostLable = ui.newLabel({
    text = "",
    size = 32,
    font = _FONT_DEFAULT
    })
    self.mLostLable:setPosition(cc.p(bgSize.width / 2 + 220, bgSize.height / 2 + 5))
    self.mLostLable:setAnchorPoint(cc.p(1, 0.5))
    self.Bgsprite:addChild(self.mLostLable)

    self.mLostText = ui.newLabel({
    text = "{fbfb00}"..TR("后加成失效"),
    size = 26,
    needShadow = true
    })
    self.mLostText:setPosition(cc.p(bgSize.width / 2 , bgSize.height / 2 + 5))
    self.Bgsprite:addChild(self.mLostText)

    self.norImage = {"zc_2.png", "zc_3.png", "zc_4.png", "zc_5.png","zc_6.png"}
    -- self.disImage = {"zc_7.png", "zc_8.png", "zc_9.png", "zc_10.png","zc_11.png"}
    local position = {
    cc.p(bgSize.width / 2 - 350 , bgSize.height / 2 + 100),
    cc.p(bgSize.width / 2 - 290 , bgSize.height / 2 - 30),
    cc.p(bgSize.width / 2, bgSize.height / 2 - 90 ),
    cc.p(bgSize.width / 2 + 300 , bgSize.height / 2 - 20 ),
    cc.p(bgSize.width / 2 + 380 , bgSize.height / 2 + 120)
    }

    self.foodList = {}
    local typeTable = ZcsfTypeModel.items
    --5种收益加成
    for i = 1, 5 do
        --鱼
        local symbolSprite = cc.Sprite:create(self.norImage[i])
        symbolSprite:setPosition(position[i])
        table.insert(self.foodList, symbolSprite)
        self.Bgsprite:addChild(symbolSprite)

        local blackKuang = cc.Sprite:create("zc_13.png")
        self.Bgsprite:addChild(blackKuang)
        blackKuang:setPosition(cc.p(position[i].x + 15, position[i].y - 50))

        local value = ZcsfTypeModel.items[i+1].rawGold * NetworkResData:getPlayerInfo(false).Lv
        local lable = ui.newLabel({
        text = string.format("{db_1112.png}{fbfe00}%d",value),
        size = 26,
        needShadow = true,
        })
        lable:setPosition(cc.p(position[i].x, position[i].y - 45))
        lable:setAnchorPoint(cc.p(0.5, 0.5))
        self.Bgsprite:addChild(lable)
    end
    --剩余招募次数
    self.mLeftCount = ui.newLabel({
    text = string.format(TR("剩余次数").."{ffffff,%s}",_FONT_DEFAULT),
    size = 24,
    needShadow = true,
    })
    self.mLeftCount:setPosition(cc.p(bgSize.width / 2 + 100, bgSize.height / 2 - 240))
    self.mLeftCount:setAnchorPoint(cc.p(0, 0.5))
    self.mLeftCount:setColor(ColorList.ccWhite)
    self.Bgsprite:addChild(self.mLeftCount)

    --招财按钮
    local luckButoon = ui.newButton({
    normalImage  = "c_7.png",
    text         = TR("招财进宝"),
    fontSize     = 28,
    textColor    = ColorList.ccBtnText,
    outlineColor = ColorList.ccOutline,
    clickAction  = function()
    self:requestLucky()
    --            game.replaceScene(require("Login.UpdateResourceScene").new(), "CCtransitionCrossFade", 0.3);
end,
position = cc.p(bgSize.width / 2, bgSize.height / 2 - 230),
})
self.Bgsprite:addChild(luckButoon)

--消耗钻石
local diamaond = cc.Sprite:create(GetPlayerAttrImage(ResourcetypeSub.eDiamond, false))
diamaond:setPosition(cc.p(bgSize.width / 2 - 15, bgSize.height / 2 - 185))
self.Bgsprite:addChild(diamaond)

self.mTakeDiamond = ui.newLabel({
text = "",
size = 24,
font = _FONT_DEFAULT,
})
self.mTakeDiamond:setPosition(cc.p(bgSize.width / 2 + 15, bgSize.height / 2 - 185))
self.mTakeDiamond:setAnchorPoint(cc.p(0, 0.5))
self.Bgsprite:addChild(self.mTakeDiamond)

end


function LuckyCatLayer:refreshLable()
    --拥有的钻石和金币
    self.mParams.updateHandler()

    --剩余招募次数
    local leftCount = VipModel.items[NetworkResData:getPlayerInfo().Vip].ZCSFMaxNum - self.currentZcNum
    self.mLeftCount:setString(string.format(TR("剩余次数").."{ffffff,%s}%d", _FONT_HELVETICA, leftCount))

    --消耗钻石
    local useDiamond = 0
    if self.currentZcNum >= ZcsfUseRelation.items_count then
        useDiamond = ZcsfUseRelation.items[ZcsfUseRelation.items_count].useDiamond
    else
    useDiamond = ZcsfUseRelation.items[self.currentZcNum + 1].useDiamond
end

self.mTakeDiamond:setString(string.format("%d", useDiamond))
self.mGetGold:setString(string.format("%d",ZcsfTypeModel.items[1].rawGold * NetworkResData:getPlayerInfo(false).Lv))
self.mLostLable:setVisible(true)
self.mLostText:setVisible(true)

--计时器
self:scheduleUpdateWithPriorityLua(function()
local serverTime = NetworkResData:getCurrentTime()
local time = self.missTime - serverTime
if time <= 0 then
    self.mLostLable:setVisible(false)
    self.mLostText:setVisible(false)
    for i , v in pairs(self.foodList) do
        if v:getChildByTag(200) then
            v:getChildByTag(200):removeFromParent()
        end
    end
    self:unscheduleUpdate()
else
local h,m,s = getDateFromSeconds(time, true)
self.mLostLable:setString(string.format("%02d:%02d:%02d", h, m, s))
end
end, 1)


-- 修改食物点亮的状态
for i , v in pairs(self.foodList) do
    if self.symbolCount > 0 and i == self.symbolCount then
        if not v:getChildByTag(200) then
            local effect = ui.newEffect({
            parent = v,
            effectName = "effect_ui_zhaocaimao",
            position = cc.p(v:getContentSize().width / 2 , v:getContentSize().height / 2),
            loop = true,
            startListener = function()
        end,
        completeListener = function()
    end,
    endRelease = true,
    })
    effect:setLocalZOrder(-1)
    effect:setTag(200)
end
else
if v:getChildByTag(200) then
    v:getChildByTag(200):removeFromParent()
end
end
end

end

--获取招财的初试数据
function LuckyCatLayer:requestInitData()
    LoadingWait:begin(self)
    HttpRequest("Zcsf","ZcsfInfo", nil, handler(self, self.responseInitData))
end

function LuckyCatLayer:responseInitData(event)
    LoadingWait:ends()
    if event and event.Status == 0 then
        --消失的时间戳
        self.missTime = event.Value.LoseEffTime
        --当前已经招财次数
        self.currentZcNum = event.Value.ZcNum
        --神符的个数
        self.symbolCount = event.Value.ActiveSF - 1

        self:refreshLable()
    end

end

--招财按钮的网络请求
function LuckyCatLayer:requestLucky()
    if VipModel.items[NetworkResData:getPlayerInfo().Vip].ZCSFMaxNum - self.currentZcNum <= 0 then
        ui.showFlashView({parent = self.mParams.parent, text = TR("剩余次数不足！")})
        return
    end
    local useDiamond = 0
    if self.currentZcNum >= ZcsfUseRelation.items_count then
        useDiamond = ZcsfUseRelation.items[ZcsfUseRelation.items_count].useDiamond
    else
    useDiamond = ZcsfUseRelation.items[self.currentZcNum + 1].useDiamond
end

if useDiamond > NetworkResData:getPlayerAttr(ResourcetypeSub.eDiamond) then
    ShowBuyDiamondHint()
    return
end
LoadingWait:begin(self)
HttpRequest("Zcsf","ZC", {self.mCurTab}, handler(self, self.responseLucky))

end

function LuckyCatLayer:responseLucky(event)
    LoadingWait:ends()
    if event and event.Status == 0 then
        --消失的时间戳
        self.missTime = event.Value.ZcsfInfo.LoseEffTime
        --当前已经招财次数
        self.currentZcNum = event.Value.ZcsfInfo.ZcNum
        --神符的个数
        self.symbolCount = event.Value.ZcsfInfo.ActiveSF - 1
        self:refreshLable()
        ui.showFlashView({parent = self.mParams.parent, text = string.format(TR("恭喜你获得%d金币"), event.Value.GoldInfo.Gold)})

    end
end

return LuckyCatLayer
