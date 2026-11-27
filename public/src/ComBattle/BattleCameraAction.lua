--[[
文件名：BattleCameraAction
描述：镜头动画文件
创建人：luoyibo
创建时间：2016.09.23
-- ]]

local BattleCameraAction = {}

--[[
params:
deadList
parent
callback
return:
NULL
]]
function BattleCameraAction:deathAnimation(params)
    local speed_fix = 0.3

    local flashEffect = bd.addEffect({
    parent = params.parent ,
    effectName = "effect_flashCamera",
    position = cc.p(bd.cx,bd.cy),
    scale = bd.AutoScaleY,
    animation = "mian",
    --endRelease = true,
    loop = true,
    zorder = bd.BattleLayerZorder.eUI,
    --speed = 1/speed_fix,
    })

    --中点
    local nodePos = cc.p(0,0)
    local tmpCount = 0
    for i , v in pairs(params.deadList) do
        local tmp = bd.getBattlePos(v.deadSlotID)
        nodePos.x = nodePos.x + tmp.x
        nodePos.y = nodePos.y + tmp.y + 50 * bd.MinScale
        tmpCount = tmpCount + 1
    end
    nodePos.x = nodePos.x / tmpCount
    nodePos.y = nodePos.y / tmpCount

    --闪光特效
    local flashEffect1 = bd.addEffect({
    parent = params.parent ,
    effectName = "effect_flashCamera" ,
    animation = "xian",
    position = cc.p(nodePos.x, nodePos.y),
    scale = bd.MinScale * 1.23,
    loop = true,
    zorder = bd.BattleLayerZorder.eUI,
    --speed = 1/speed_fix,
    })

    --屏幕缩放比例
    local scale = 1.5
    --根据屏幕缩放比例决定的最大移动范围
    local rectView = {x = 0 , y = 0 ,
    width = math.abs((bd.width - bd.width*scale)/2),
    height = math.abs((bd.height - bd.height*scale)/2)
    }

    --计算释放在范围内
    local function convertToWorld(pos)
    local offset = cc.p(display.cx , display.cy)
    return cc.p( (offset.x - pos.x)*scale , (offset.y - pos.y)*scale)
end

local containsPoint = function(target , point)
if (point.x >= (target.x - target.width) and point.x <= (target.x + target.width)
    and point.y >= (target.y - target.height) and point.y <= (target.y + target.height)) then
    return true
end
return false
end

local pos = convertToWorld(nodePos)
if not containsPoint(rectView , pos) then
    if pos.x > rectView.x + rectView.width then
        pos.x = rectView.x + rectView.width
    elseif pos.x < rectView.x - rectView.width then
    pos.x = rectView.x - rectView.width
end
if pos.y > rectView.y + rectView.height then
    pos.y = rectView.y + rectView.height
elseif pos.y < rectView.y - rectView.height then
pos.y = rectView.y - rectView.height
end
end

local randAction = nil

params.parent:runAction(cc.Sequence:create({
cc.CallFunc:create(function( ... )
BattleData.game.speed = BattleData.game.speed * speed_fix
self:updateCameraSpeed(speed_fix)
params.parent:runAction(cc.EaseSineOut:create(cc.ScaleTo:create(0.5 , scale)))
end),
cc.EaseSineOut:create(cc.MoveTo:create(0.5 , pos)),
cc.CallFunc:create(function( ... )
--随机移动
local tmpRandAcion = {}
for i = 1 , 10 do
    table.insert(tmpRandAcion , cc.EaseSineInOut:create(cc.MoveTo:create(1 ,
    cc.p(pos.x + math.random(-20,20) , pos.y + math.random(-20,20)))))
end
randAction = cc.RepeatForever:create(cc.Sequence:create(tmpRandAcion))
params.parent:runAction(randAction)
end),
cc.DelayTime:create(1),
cc.CallFunc:create(function( ... )
if flashEffect then
    flashEffect:removeFromParent()
end
if flashEffect1 then
    flashEffect1:removeFromParent()
end
BattleData.game.speed = BattleData.game.speed / speed_fix
self:updateCameraSpeed(1/speed_fix)
params.parent:runAction(cc.EaseSineOut:create(cc.ScaleTo:create(0.8 , 1)))

params.parent:stopAction(randAction)
end),
cc.EaseSineOut:create(cc.MoveTo:create(0.8 , cc.p(0 , 0))),
cc.CallFunc:create(function( ... )
if callback then
    callback()
end
end),
}))
end

function BattleCameraAction:updateCameraSpeed(speed)
    local function walkChild(node)
    for i , v in pairs(node:getChildren()) do
        if v.typeSpecialId == "skeleton" then
            local oSpeed = v:getTimeScale()
            SkeletonAnimation.update({skeleton = v , speed = oSpeed * speed})
        else
        walkChild(v)
    end
end
end
walkChild(BattleData.battle.layer.plant)
end

return BattleCameraAction
