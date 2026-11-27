--[[
文件名：StartPageBgLayer
描述：开始页面背景和特效页面
创建人：liaoyuangang
创建时间：2014.12.03
-- ]]

local StartPageBgLayer = class("WaitingLayer", function()
return cc.Layer:create()
end)

require("ComBattle.SkeletonAnimation")

-- 萤火虫运动路线
local function getBezierAction(pos, width, height, timeScale)
local diffHeight = 500
local diffx1 = math.random(-width*0.2, diffHeight * 0.2)
local diffy1 = math.random(-width*0.2, diffHeight * 0.2)

local diffx2 = math.random(-width*0.2, diffHeight * 0.2)
local diffy2 = math.random(-width*0.2, diffHeight * 0.2)

local diffx3 = math.random(-width*0.2, diffHeight * 0.2)
local diffy3 = math.random(-width*0.2, diffHeight * 0.2)

local bezierConfig1 = {
cc.p(width * 0.9 + diffx1 + pos.x, height * 0.4 + diffy1 + pos.y),
cc.p(width * 0.9 + diffx2 + pos.x, height * 0.8 + diffy2 + pos.y),
cc.p(width * 0.5 + diffx3 + pos.x, height * 0.8 + diffy3 + pos.y)
}
local bezierConfig2 = {
cc.p(width * 0.1 + diffx1 + pos.x, height * 0.8 + diffy1 + pos.y),
cc.p(width * 0.1 + diffx2 + pos.x, height * 0.4 + diffy2 + pos.y),
cc.p(width * 0.5 + diffx3 + pos.x, height * 0.4 + diffy3 + pos.y)
}
local bezier1 = cc.BezierTo:create(9 * timeScale, bezierConfig1)
local bezier2 = cc.BezierTo:create(5 * timeScale, bezierConfig2)
local bezier = cc.Sequence:create(bezier1, bezier2)

return bezier
end

function StartPageBgLayer:ctor()
    -- 底色
    local bgSprite1 = cc.Sprite:create("map/changjing_youxidenglujiemian_dise.jpg")
    bgSprite1:setPosition(cc.p(display.cx, display.cy))
    bgSprite1:setScale(Adapter.HeightScale)
    self:addChild(bgSprite1)

    -- cloud
    local bgSpriteCloud = ScrollSprite:create(16, 0, "map/changjing_youxidenglujiemian_yun.png")
    bgSpriteCloud:setAnchorPoint(cc.p(0.5, 1))
    bgSpriteCloud:setScale(Adapter.WidthScale)
    bgSpriteCloud:setPosition(cc.p(display.cx, display.top))
    self:addChild(bgSpriteCloud)

    -- 背景图
    local bgEffect =  SkeletonAnimation.create({file = "map/changjing_youxidenglujiemian_bg" , parent = self ,
    position = cc.p(display.cx, display.cy), scale = Adapter.WidthScale})

    SkeletonAnimation.action({skeleton = bgEffect , action = "animation", loop = true})

    -- upper sprite
    local bgSprite2 = cc.Sprite:create("dl_23.jpg")
    bgSprite2:setAnchorPoint(cc.p(0.5, 0))
    bgSprite2:setPosition(cc.p(0, 319))
    bgEffect:addChild(bgSprite2)

    -- down sprite
    local bgSprite3 = cc.Sprite:create("dl_24.jpg")
    bgSprite3:setAnchorPoint(cc.p(0.5, 1))
    bgSprite3:setPosition(cc.p(0, -320))
    bgEffect:addChild(bgSprite3)

    -- 萤火虫1
    local bgEffectYingHuoChong1 =  SkeletonAnimation.create({file = "map/changjing_youxidenglujiemian" , parent = self ,
    position = cc.p(0, display.cy), scale = Adapter.WidthScale})

    SkeletonAnimation.update({skeleton = bgEffectYingHuoChong1 , speed = 0.1})
    SkeletonAnimation.action({skeleton = bgEffectYingHuoChong1 , action = "xinxin", loop = true})

    bgEffectYingHuoChong1:runAction(cc.RepeatForever:create(getBezierAction(cc.p(0, 100), display.width, 200 * Adapter.WidthScale, 1.2)))
    bgEffectYingHuoChong1:setLocalZOrder(10)

    -- 萤火虫2
    local bgEffectYingHuoChong2 =  SkeletonAnimation.create({file = "map/changjing_youxidenglujiemian" , parent = self ,
    position = cc.p(display.cx, display.cy), scale = Adapter.WidthScale})

    SkeletonAnimation.update({skeleton = bgEffectYingHuoChong2 , speed = 0.1})
    SkeletonAnimation.action({skeleton = bgEffectYingHuoChong2 , action = "xinxin", loop = true})

    bgEffectYingHuoChong2:runAction(cc.RepeatForever:create(getBezierAction(cc.p(display.cx, 200), display.width, 200 * Adapter.WidthScale, 0.9)))
    bgEffectYingHuoChong2:setLocalZOrder(10)

    -- 萤火虫3
    local bgEffectYingHuoChong3 =  SkeletonAnimation.create({file = "map/changjing_youxidenglujiemian" , parent = self ,
    position = cc.p(display.right, display.cy), scale = Adapter.WidthScale})

    SkeletonAnimation.update({skeleton = bgEffectYingHuoChong3 , speed = 0.1})
    SkeletonAnimation.action({skeleton = bgEffectYingHuoChong3 , action = "xinxin", loop = true})

    bgEffectYingHuoChong3:runAction(cc.RepeatForever:create(getBezierAction(cc.p(display.cx, 200), display.width, 300 * Adapter.WidthScale, 1.9)))
    bgEffectYingHuoChong3:setLocalZOrder(10)

    self.mParentLayer = cc.Node:create()
    self.mParentLayer:setPosition(cc.p(- display.cx, - display.cy - 100 * Adapter.WidthScale))
    bgEffect:addChild(self.mParentLayer)
    --图标
    local iconParentNode = cc.Node:create()
    iconParentNode:setScale(Adapter.MinScale)
    iconParentNode:setPosition(cc.p(display.cx, display.cy))
    self:addChild(iconParentNode)
    local iconSprite = ui.newSprite("xt_20.png")
    iconSprite:setPosition(cc.p(-510, 270))
    iconParentNode:addChild(iconSprite)
end

return StartPageBgLayer
