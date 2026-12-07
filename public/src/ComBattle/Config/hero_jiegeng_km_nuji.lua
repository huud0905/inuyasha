--
--[[
Kikyo Hồng Hạc Tân Niên — Nộ kỹ (Hồng Hạc Phụng Tiễn):
1. Vòng kết giới Đỏ-Vàng Kim nở rực trước đầu cung của Kikyo ("charge").
2. Bắn loạt Phụng Tiễn Hỏa Linh kéo dải linh khí xoắn kép + cánh hoa vàng bay thẳng tới từng mục tiêu ("arrow_nuji").
3. Trúng đích bùng nổ Đóa Hoa Thanh Tẩy 5 cánh + cột ánh sáng đỏ-vàng kim ("impact", kích daji & rung màn hình).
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

    local fromPos = bd.getBattlePos(params.from)
    local dir = (params.from > 6) and -1 or 1
    local rotY = (params.from > 6) and 180 or nil
    local bowX = fromPos.x + dir * 72 * bd.MinScale
    local bowY = fromPos.y + 58 * bd.MinScale
    local bowZ = fromPos.z or 0

    -- 1. Vòng kết giới tụ lực ngay trước đầu cung!
    local sealFx = bd.addEffect({
        parent     = nodeParent,
        effectName = "effect_jiegeng_km_arrow",
        animation  = "charge",
        scale      = bd.MinScale * 1.12,
        position3D = cc.vec3(bowX, bowY, bowZ),
        rotationY  = rotY,
    })
    if sealFx then
        sealFx:setLocalZOrder(-fromPos.y + 5)
    end

    bd.audio_playEffect("effect_s_gewei.mp3")

    -- 2. Loạt Phụng Tiễn bay thẳng tới từng mục tiêu -> nổ Đóa Hoa Thanh Tẩy!
    local travelTime = 0.20
    for i, af in ipairs(params.to) do
        local targetPos = bd.getBattlePos(af.toPos)
        local endX = targetPos.x
        local endY = targetPos.y + 56 * bd.MinScale
        local endZ = targetPos.z or bowZ
        local delay = (i - 1) * 0.09

        local dx = endX - bowX
        local dy = endY - bowY
        local angleDeg = -math.deg(math.atan2(dy, math.abs(dx) > 1 and math.abs(dx) or 1))
        if dir < 0 then
            angleDeg = -angleDeg
        end

        local seq = {}
        if delay > 0 then
            table.insert(seq, cc.DelayTime:create(delay))
        end

        table.insert(seq, cc.CallFunc:create(function()
            local arrow = bd.addEffect({
                parent     = nodeParent,
                effectName = "effect_jiegeng_km_arrow",
                animation  = "arrow_nuji",
                scale      = bd.MinScale * 0.96,
                position3D = cc.vec3(bowX, bowY, bowZ),
                rotationY  = rotY,
                rotationZ  = angleDeg,
            })
            if arrow then
                arrow:setLocalZOrder(-math.min(fromPos.y, targetPos.y) + 6)
                arrow:runAction(cc.Sequence:create(
                    cc.MoveTo:create(travelTime, cc.vec3(endX, endY, endZ)),
                    cc.FadeOut:create(0.05),
                    cc.RemoveSelf:create()
                ))
            end
            bd.audio_playEffect("effect_c_gongjian.mp3")
        end))

        table.insert(seq, cc.DelayTime:create(travelTime))
        table.insert(seq, cc.CallFunc:create(function()
            local imp = bd.addEffect({
                parent        = nodeParent,
                effectName    = "effect_jiegeng_km_arrow",
                animation     = "impact",
                scale         = bd.MinScale * 1.05,
                position3D    = targetPos,
                rotationY     = rotY,
                eventListener = function(p)
                    local val = bd.checkActionType_daji(p and p.event and p.event.stringValue or "")
                    if val and params.attackCallback then
                        params.attackCallback(val, af)
                    end
                end,
            })
            if imp then
                imp:setLocalZOrder(-targetPos.y + 4)
            end
        end))

        nodeParent:runAction(cc.Sequence:create(seq))
    end
end

local skill = {
    res = {"effect_jiegeng_km_arrow", },
    audio = {"effect_s_gewei.mp3", "effect_c_gongjian.mp3"},
    excute = function(params)
        skill_func(params)
    end,
}

return skill
