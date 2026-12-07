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
local function formatSpacedDigits(value)
    local n = math.floor(math.abs(tonumber(value) or 0) + 0.5)
    if n <= 0 then
        return "0"
    end
    local s = string.format("%.0f", n)
    if #s <= 3 then
        return s
    end
    local rev = string.reverse(s)
    local grouped = string.gsub(rev, "(%d%d%d)", "%1 ")
    grouped = string.gsub(grouped, " $", "")
    return string.reverse(grouped)
end

local function fadeOutLabel(lbl)
    if not lbl then
        return
    end
    if type(lbl._subLabels) == "table" then
        for _, child in ipairs(lbl._subLabels) do
            child:runAction(cc.FadeOut:create(0.4))
        end
    else
        lbl:runAction(cc.FadeOut:create(0.4))
    end
end

--创建文字
local function createLabel(type , value)
    --生命文字
    local label
    if (value and value ~= 0) then
        local mapFile, cw, ch
        --是否是加血
        if type == bd.BattleEffectType.eBaoJi then
            --扣血效果
            mapFile, cw, ch = "zdtxt_19.png", 34, 33
        elseif type == bd.BattleEffectType.eHealth or type == bd.BattleEffectType.eBaoHealth then
            --加血效果
            mapFile, cw, ch = "zdtxt_17.png", 30, 30
        else
            --扣血效果
            mapFile, cw, ch = "zdtxt_18.png", 30, 30
        end
        local formatted = formatSpacedDigits(value)
        if _G.__INU_NATIVE_CPP__ and string.find(formatted, " ", 1, true) then
            local container = cc.Node:create()
            container:setCascadeOpacityEnabled(true)
            container:setAnchorPoint(cc.p(0.5, 0.5))
            container:setPosition(0, 0)
            local spaceW = math.max(4, math.floor(cw * 0.45 + 0.5))
            local chunks = {}
            local totalW = 0
            for part in string.gmatch(formatted, "[^ ]+") do
                local w = #part * cw
                table.insert(chunks, { text = part, width = w })
                if totalW > 0 then
                    totalW = totalW + spaceW
                end
                totalW = totalW + w
            end
            local cursorX = -totalW * 0.5
            local subLabels = {}
            for _, chunk in ipairs(chunks) do
                local sub = cc.Label:createWithCharMap(mapFile, cw, ch, 48)
                sub:setString(chunk.text)
                sub:setAnchorPoint(cc.p(0.5, 0.5))
                sub:setPosition(cursorX + chunk.width * 0.5, 0)
                sub:setCascadeOpacityEnabled(true)
                container:addChild(sub)
                table.insert(subLabels, sub)
                cursorX = cursorX + chunk.width + spaceW
            end
            container._subLabels = subLabels
            return container
        end
        label = cc.Label:createWithCharMap(mapFile, cw, ch, 48)
        label:setString(formatted)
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
    local dmgMode = "per_hit"
    if LocalData then
        if type(LocalData.getDamageNumMode) == "function" then
            dmgMode = LocalData:getDamageNumMode()
        elseif type(LocalData.getShowDamageNum) == "function" and not LocalData:getShowDamageNum() then
            dmgMode = "off"
        end
    end
    if dmgMode == "off" then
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
    if params.forceShow then
        node:setPosition(0, -6)
    else
        node:setPosition(math.random(-50 , 50),-10)
    end
    self:addChild(node)

    if params.type == bd.BattleEffectType.eBaoJi then
        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            label:setScale(0.7)
            node:addChild(label)
        end

        --暴击
        local diplaySprite = cc.Sprite:create("zdtxt_16.png")
        diplaySprite:setPosition(cc.p(0,28))
        node:addChild(diplaySprite)
        --diplaySprite:setScale(0.7)

        --变速移动
        VariableMove(node , function()
            --diplaySprite:runAction(cc.FadeOut:create(0.4))
            fadeOutLabel(label)
        end)
    elseif params.type == bd.BattleEffectType.eGeDang then
        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            label:setScale(0.7)
            node:addChild(label)
        end

        --格挡文字
        local diplaySprite = cc.Sprite:create("zdtxt_14.png")
        diplaySprite:setPosition(cc.p(0,24))
        node:addChild(diplaySprite)

        --匀速移动
        UniformMove(node , function()
            fadeOutLabel(label)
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
            label:setScale(0.7)
            node:addChild(label)
        end

        --匀速移动
        UniformMove(node , function()
            fadeOutLabel(label)
        end)
    elseif params.type == bd.BattleEffectType.eHealth then
        --治疗

        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            label:setScale(0.7)
            node:addChild(label)
        end

        --匀速移动
        UniformMove(node , function()
            fadeOutLabel(label)
        end)
    elseif params.type == bd.BattleEffectType.eBaoHealth then
        --暴击治疗

        --生命
        local label = createLabel(params.type , params.delta)
        if label then
            label:setScale(1.2 * 0.7)
            node:addChild(label)
        end

        --变速移动
        VariableMove(node , function()
            fadeOutLabel(label)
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

local function formatCompactBattleNum(val)
    local n = math.floor(math.abs(tonumber(val) or 0) + 0.5)
    if n >= 1e12 then
        return string.format("%.2fT", n / 1e12)
    elseif n >= 1e9 then
        return string.format("%.2fB", n / 1e9)
    elseif n >= 1e6 then
        return string.format("%.2fM", n / 1e6)
    elseif n >= 1e4 then
        return string.format("%.1fK", n / 1e3)
    end
    return formatSpacedDigits(n)
end

function BattleFigureLabel.isAfterSkillMode()
    if LocalData and type(LocalData.getDamageNumMode) == "function" then
        return LocalData:getDamageNumMode() == "after_skill"
    end
    return false
end

function BattleFigureLabel.recordDeferredHit(accumByPos, posId, hpDelta, effect)
    if not accumByPos or not posId then return end
    local rec = accumByPos[posId]
    if not rec then
        rec = { hp = 0, effect = effect, hits = 0 }
        accumByPos[posId] = rec
    end
    rec.hits = rec.hits + 1
    if hpDelta and hpDelta ~= 0 then
        rec.hp = rec.hp + hpDelta
    end
    -- Keep highest-priority effect badge (Crit > Block > Normal > Dodge; CritHeal > Heal)
    if effect then
        if not rec.effect then
            rec.effect = effect
        elseif effect == bd.BattleEffectType.eBaoJi or effect == bd.BattleEffectType.eBaoHealth then
            rec.effect = effect
        elseif effect == bd.BattleEffectType.eGeDang and rec.effect ~= bd.BattleEffectType.eBaoJi then
            rec.effect = effect
        elseif effect == bd.BattleEffectType.eNormal and rec.effect == bd.BattleEffectType.eShanBi then
            rec.effect = effect
        end
    end
end

function BattleFigureLabel.showSkillTotalBanner(totalDmg, totalHeal)
    local layer = BattleData and BattleData.battle and BattleData.battle.layer
    if not layer or (tolua and tolua.isnull and tolua.isnull(layer)) then
        return
    end
    local dmgVal = math.floor(math.abs(tonumber(totalDmg) or 0) + 0.5)
    local healVal = math.floor(math.abs(tonumber(totalHeal) or 0) + 0.5)
    if dmgVal <= 0 and healVal <= 0 then
        return
    end

    local BANNER_TAG = 987654
    local prev = layer:getChildByTag(BANNER_TAG)
    if prev and not (tolua and tolua.isnull and tolua.isnull(prev)) then
        prev:removeFromParent(true)
    end

    local textStr
    local textColor
    if dmgVal > 0 and healVal > 0 then
        textStr = string.format("Tổng ST: %s  |  Hồi: +%s", formatCompactBattleNum(dmgVal), formatCompactBattleNum(healVal))
        textColor = cc.c3b(255, 224, 96)
    elseif dmgVal > 0 then
        textStr = string.format("Tổng ST: %s", formatCompactBattleNum(dmgVal))
        textColor = cc.c3b(255, 214, 72)
    else
        textStr = string.format("Tổng Hồi HP: +%s", formatCompactBattleNum(healVal))
        textColor = cc.c3b(120, 255, 130)
    end

    local banner = cc.Node:create()
    banner:setTag(BANNER_TAG)
    banner:setCascadeOpacityEnabled(true)
    local cx = (display and display.cx) or (bd and bd.width and bd.width * 0.5) or 568
    local cy = ((display and display.height) or (bd and bd.height) or 640) * 0.78
    banner:setPosition(cc.p(cx, cy))

    local lbl = ui.newLabel({
        text = textStr,
        size = math.max(24, math.floor(32 * ((Adapter and Adapter.MinScale) or (bd and bd.MinScale) or 1) + 0.5)),
        font = _FONT_PANGWA,
        color = textColor,
        outlineColor = cc.c3b(32, 12, 6),
        outlineSize = 3,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    if lbl then
        lbl:setPosition(cc.p(0, 0))
        banner:addChild(lbl, 2)
    end

    layer:addChild(banner, (bd and bd.BattleLayerZorder and bd.BattleLayerZorder.eSkillMask or 50) + 15)
    banner:setScale(0.65)
    banner:runAction(cc.Sequence:create({
        cc.EaseBackOut:create(cc.ScaleTo:create(0.16, 1.05)),
        cc.ScaleTo:create(0.08, 1.0),
        cc.DelayTime:create(0.75),
        cc.Spawn:create({
            cc.MoveBy:create(0.35, cc.p(0, 28)),
            cc.FadeOut:create(0.35),
        }),
        cc.CallFunc:create(function()
            if banner and not (tolua and tolua.isnull and tolua.isnull(banner)) then
                banner:removeFromParent(true)
            end
        end),
    }))
end

function BattleFigureLabel.flushSkillSummary(accumByPos)
    if not accumByPos then return end
    if LocalData and type(LocalData.getDamageNumMode) == "function" and LocalData:getDamageNumMode() == "off" then
        return
    end
    local totalDmg = 0
    local totalHeal = 0
    for posId, rec in pairs(accumByPos) do
        local hpSum = tonumber(rec.hp) or 0
        if hpSum < 0 then
            totalDmg = totalDmg + math.abs(hpSum)
        elseif hpSum > 0 then
            totalHeal = totalHeal + hpSum
        end
        local targetNode = BattleData and BattleData:findNodeByPos(posId)
        if targetNode and not (tolua and tolua.isnull and tolua.isnull(targetNode)) and targetNode.hurtLabel then
            if hpSum ~= 0 or rec.effect == bd.BattleEffectType.eShanBi then
                targetNode.hurtLabel:lableAction({
                    delta = hpSum ~= 0 and hpSum or nil,
                    type = rec.effect,
                    forceShow = true,
                })
            end
        end
    end
    if totalDmg > 0 or totalHeal > 0 then
        BattleFigureLabel.showSkillTotalBanner(totalDmg, totalHeal)
    end
end

return BattleFigureLabel