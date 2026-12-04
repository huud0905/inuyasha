--
--[[
Sesshomaru Bộc Toái Nha — Nộ kỹ:
Sau khi rút Bộc Toái Nha giơ cao chém dọc xuống, triệu hồi tia sét xanh lá từ trên trời giáng xuống
toàn bộ hàng trước của địch (kiểu Kanade Hime).
params:
from 			人物节点
to 				攻击的对象
effectPos 		攻击目标位置
attackCallback  伤害结算函数
]]
local function skill_func(params)
    local nodeParent = BattleData.battle.layer.plant
    if not nodeParent or not params.to or #params.to == 0 then
        if params.attackCallback then
            params.attackCallback(1)
        end
        return
    end

    local actionArray = {}
    for i, af in ipairs(params.to) do
        table.insert(actionArray, cc.CallFunc:create(function()
            local atkPos = bd.getBattlePos(af.toPos)
            local zorder = -atkPos.y + 1

            local atkEffect = bd.addEffect({
                parent        = nodeParent,
                effectName    = "effect_shashengwan_btn_nuji",
                scale         = bd.MinScale,
                position3D    = atkPos,
                eventListener = function(p)
                    local value = bd.checkActionType_daji(p.event.stringValue)
                    if value and params.attackCallback then
                        params.attackCallback(value, af)
                    end
                end,
            })
            if atkEffect then
                atkEffect:setLocalZOrder(zorder)
            end
        end))

        if i < #params.to then
            table.insert(actionArray, cc.DelayTime:create(0.09))
        end
    end

    bd.audio_playEffect("effect_s_zouji.mp3")
    nodeParent:runAction(cc.Sequence:create(actionArray))
end

local skill = {
    res = {"effect_shashengwan_btn_nuji", },
    audio = {"effect_s_zouji.mp3"},
    excute = function(params)
        skill_func(params)
    end,
}

return skill
