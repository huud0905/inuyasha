--[[
    文件名：BattleFigureLabel
	描述：人物的生命变换等文字
	创建人：luoyibo
	创建时间：2015.09.06
-- ]]

local BattleFigureLabel = class("BattleFigureLabel", function()
    return cc.Node:create()
end)

function BattleFigureLabel:ctor()
end

--匀速移动
local function UniformMove(baseNode , fadeOutCallback)
    if not baseNode then
        return
    end

    baseNode:setScale(0.2)
    local array = {
        cc.EaseExponentialOut:create(cc.ScaleTo:create(0.3 , 2)),
        cc.EaseBounceOut:create(cc.ScaleTo:create(0.2 , 1.5)),
        cc.DelayTime:create(0.5),
        cc.CallFunc:create(function()
            if fadeOutCallback then
                fadeOutCallback()
            end
        end),
        cc.FadeOut:create(0.4),
        cc.CallFunc:create(function()
            baseNode:removeFromParent(true)
        end)
    }
    baseNode:runAction(cc.Sequence:create(array))
    baseNode:runAction(cc.Sequence:create({
        cc.MoveBy:create(0.3 , cc.p(0 , 70)),
        cc.MoveBy:create(1.1 , cc.p(0 , 50))
    }))
end

--变速移动
local function VariableMove(baseNode , fadeOutCallback)
    if not baseNode then
        return
    end
    baseNode:setScale(0.2)
    local array = {
        cc.EaseExponentialOut:create(cc.ScaleTo:create(0.3 , 3)),
        cc.EaseBounceOut:create(cc.ScaleTo:create(0.2 , 1.8)),
        cc.DelayTime:create(0.5),
        cc.CallFunc:create(function()
            if fadeOutCallback then
                fadeOutCallback()
            end
        end),
        cc.FadeOut:create(0.4),
        cc.CallFunc:create(function()
            baseNode:removeFromParent(true)
        end)
    }
    baseNode:runAction(cc.Sequence:create(array))
    baseNode:runAction(cc.Sequence:create({
        cc.MoveBy:create(0.3 , cc.p(0 , 70)),
        cc.MoveBy:create(1.1 , cc.p(0 , 50))
    }))
end
--创建文字
local function createLabel(type , value)
    --生命文字
    local label
    if (value and value ~= 0) then
        --是否是加血
        if type == bd.BattleEffectType.eBaoJi then
            --扣血效果
            label = cc.Label:createWithCharMap("zdtxt_19.png" , 34 , 33 , 48)
        elseif type == bd.BattleEffectType.eHealth then
            --加血效果
            label = cc.Label:createWithCharMap("zdtxt_17.png" , 30 , 30 , 48)
        elseif type == bd.BattleEffectType.eBaoHealth then
            --加血效果
            label = cc.Label:createWithCharMap("zdtxt_17.png" , 30 , 30 , 48)
        else
            --扣血效果
            label = cc.Label:createWithCharMap("zdtxt_18.png" , 30 , 30 , 48)
        end
        label:setString(math.abs(value))
    end
    if label then
        label:setAnchorPoint(cc.p(0.5,0.5))
        label:setPosition(0 , 0)
    end
    return label
end

--生命文字动画
--params.delta              生命变化
--params.type               效果类型
function BattleFigureLabel:lableAction(params)
    if LocalData and type(LocalData.getShowDamageNum) == "function" and not LocalData:getShowDamageNum() then
        return
    end
    if not params.type and params.delta then
    	if params.delta > 0 then
    		params.type = bd.BattleEffectType.eHealth
        else
        	params.type = bd.BattleEffectType.eNormal
        end
    end

    if params.delta then
        --取整
        params.delta = math.ceil(params.delta)
    end

    local node = cc.Node:create()
    node:setPosition(math.random(-50 , 50),-10)
    self:addChild(node)

    if params.type == bd.BattleEffectType.eBaoJi then
        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            --label:setScale(0.65)
            node:addChild(label)
        end

        --暴击
        local diplaySprite = cc.Sprite:create("zdtxt_16.png")
        diplaySprite:setPosition(cc.p(0,35))
        node:addChild(diplaySprite)
        --diplaySprite:setScale(0.7)

        --变速移动
        VariableMove(node , function()
            --diplaySprite:runAction(cc.FadeOut:create(0.4))
            if label then
                label:runAction(cc.FadeOut:create(0.4))
            end
        end)
    elseif params.type == bd.BattleEffectType.eGeDang then
        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            --label:setScale(0.7)
            node:addChild(label)
        end

        --格挡文字
        local diplaySprite = cc.Sprite:create("zdtxt_14.png")
        diplaySprite:setPosition(cc.p(0,30))
        node:addChild(diplaySprite)

        --匀速移动
        UniformMove(node , function()
            if label then
                label:runAction(cc.FadeOut:create(0.4))
            end
            diplaySprite:runAction(cc.FadeOut:create(0.4))
        end)
    elseif params.type == bd.BattleEffectType.eShanBi then
        --闪避文字
        local diplaySprite = cc.Sprite:create("zdtxt_13.png")
        diplaySprite:setPosition(cc.p(0,20))
        node:addChild(diplaySprite)

        --匀速移动
        UniformMove(node , function()
            diplaySprite:runAction(cc.FadeOut:create(0.4))
        end)
    elseif params.type == bd.BattleEffectType.eNormal then
        --普通伤害

        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            --label:setScale(0.7)
            node:addChild(label)
        end

        --匀速移动
        UniformMove(node , function()
            if label then
                label:runAction(cc.FadeOut:create(0.4))
            end
        end)
    elseif params.type == bd.BattleEffectType.eHealth then
        --治疗

        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            --label:setScale(0.7)
            node:addChild(label)
        end

        --匀速移动
        UniformMove(node , function()
            if label then
                label:runAction(cc.FadeOut:create(0.4))
            end
        end)
    elseif params.type == bd.BattleEffectType.eBaoHealth then
        --暴击治疗

        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            label:setScale(1.2)
            node:addChild(label)
        end

        --变速移动
        VariableMove(node , function()
            if label then
                label:runAction(cc.FadeOut:create(0.4))
            end
        end)
    end
end

--击败怒气
--params.delta       新增的怒气
function BattleFigureLabel:killAddRage(params)
    local killRage = bd.createLabel({
        text = string.format(TR("击败怒气+%d") , params.delta),
        size = (30),
        x = 0,
        y = 20,
        font = _FONT_PANGWA,
        align = cc.TEXT_ALIGNMENT_CENTER,
        valign = cc.VERTICAL_TEXT_ALIGNMENT_CENTER,
        color = cc.c3b(255,255,100),
        needShadow = true,
        --outlineColor = ColorList.ccOutline,
    })
    self:addChild(killRage)
    -- local killRage = cc.Sprite:create("zd_44.png")
    -- killRage:setPosition(cc.p(0,20))
    -- self:addChild(killRage)

    killRage:runAction(cc.Sequence:create({
        cc.DelayTime:create(0.7),
        cc.FadeOut:create(0.4),
        cc.CallFunc:create(function()
            killRage:removeFromParent()
        end)
    }))
    killRage:runAction(cc.MoveBy:create(1.0 , cc.p(0 , 50)))
end

return BattleFigureLabel