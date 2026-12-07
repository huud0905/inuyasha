-- Tứ Đấu Thần (Thiên Ma Chiến Giáp) — Công Thường: Thiên Ma Đao Trảm (đơn mục tiêu)
local function skill_func(params)
    local nodeParent = BattleData.battle.layer.plant
    if not nodeParent or not params.to or #params.to == 0 then
        if params.attackCallback then params.attackCallback(1) end
        return
    end
    local rotY = (params.from > 6) and 180 or nil
    bd.audio_playEffect("effect_sidoushen_nuji.mp3")
    for _, af in ipairs(params.to) do
        local targetPos = bd.getBattlePos(af.toPos)
        local eff = bd.addEffect({
            parent        = nodeParent,
            effectName    = "effect_sidoushen_tm_vfx",
            animation     = "pugong_slash",
            scale         = bd.MinScale * 1.05,
            position3D    = targetPos,
            rotationY     = rotY,
            eventListener = function(p)
                if p and p.event and p.event.stringValue == "daji" and params.attackCallback then
                    params.attackCallback(1, af)
                end
            end,
        })
        if eff then eff:setLocalZOrder(-targetPos.y + 5) end
    end
end

return {
    res = {"effect_sidoushen_tm_vfx"},
    audio = {"effect_sidoushen_nuji.mp3"},
    excute = function(params) skill_func(params) end,
}
