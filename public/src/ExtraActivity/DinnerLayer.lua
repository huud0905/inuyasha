--[[
-- 文件名：DinnerLayer.lua
-- 描述：每日分享模块
-- 创建人：zhangwei
-- 创建时间：2014.07.31
--]]

require("Config.VitConfig")
local Ctrl = require("Common.Ctrl")


local DinnerLayer = class("DinnerLayer", function(params)
    return ui.newSprite(params.background)
end)


function DinnerLayer:ctor(params)
    self.params = params

    local bubble = NetworkResData:getRedDotInfoById(ModuleSub.eExtraActivityDinner)

    -- update handler
    self.handler = {}
    self.model = {state= (bubble ~= 0)}

    self:initUI()
end


function DinnerLayer:initUI()
    local parent = self
    local parentSize = parent:getContentSize()

    -- 可领取体力到提示 (jchd_18.jpg 974x567: top-left parchment box spans x=19..252, y=379..552)
    local tempLabel = ui.newLabel({
        text = TR("12点到14点\n18点到20点\n21点到23点\n可领取体力耐力"),
        size = 19,
        color = cc.c3b(0x50, 0x20, 0x10),
        font = _FONT_DEFAULT,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_VALIGN_CENTER,
        dimensions = cc.size(210, 0),
    })
    tempLabel:setAnchorPoint(cc.p(0.5, 0.5))
    tempLabel:setPosition(cc.p(135, parentSize.height - 101))
    parent:addChild(tempLabel)

    local obtainButton = ui.newButton({
        normalImage= "jchd_19.png",
        clickAction= function()
            if self:isLocalActive() then
                if self.model.state then
                    self:requestObtain()
                else
                    ui.showFlashView(TR("已经领取"))
                end
            else
                if self.model.state then
                    self.model.state = false
                    self.handler.state(false)
                end
                ui.showFlashView(TR("活动已结束"))
            end
        end,
    })
    obtainButton:setPosition(350, 240)
    parent:addChild(obtainButton)

    self.handler.state = function(to, from)
        local image

        if to then
            image = "jchd_20.png"
            obtainButton:runAction(cc.RepeatForever:create(cc.Sequence:create({
                cc.MoveBy:create(0.5, cc.p(0, 30)), cc.MoveBy:create(0.5, cc.p(0, -30))
            })))
        else
            image = "jchd_19.png"
            obtainButton:stopAllActions()
        end

        obtainButton:loadTextureNormal(image)
        obtainButton:loadTexturePressed(image)
    end

    self.handler.state(self.model.state)
end


function DinnerLayer:isLocalActive()
    local config = VitConfig.items[1]
    local now = math.round(NetworkResData:getCurrentTime())

    local base = 24 * 60 * 60
    local offset = now % base
    local x = now - math.floor(now / base) * base

    -- 第一次领取体力区间
    local from1 = math.round(config.firstReceiveBeginTime * base) - base / 3
    local to1 = math.round(config.firstReceiveEndTime * base) - base / 3
    -- 第二次领取体力区间
    local from2 = math.round(config.secondReceiveBeginTime * base) - base / 3
    local to2 = math.round(config.secondReceiveEndTime * base) - base / 3
    -- 第三次领取体力区间
    local from3 = math.round(config.dinnerBeginTime * base) - base / 3
    local to3 = math.round(config.dinnerEndTime * base) - base / 3

    local state = false

    if offset >= from1 and offset < to1 then
        state = true
    elseif offset >= from2 and offset < to2 then
        state = true
    elseif offset >= from3 and offset < to3 then
        state = true
    else
        state = false
    end

    return state
end


function DinnerLayer:onTimer(delta)
    local bubble = NetworkResData:getRedDotInfoById(ModuleSub.eExtraActivityDinner)
    local state = (bubble ~= 0)

    if self.model.state ~= state then
        self.model.state = state
        self.handler.state(state)
        self.params.bubbleHandler()
    end
end


function DinnerLayer:requestObtain()
    self.params.parent:newRequest({
        module= "PlayerVIT",
        method= "ReceiveVIT",
        callback= self.handleObtain,
        context= self,
    })
end


function DinnerLayer:handleObtain(ok, content)
    if not ok then return end

    local model = self.model
    local handler = self.handler

    model.state = false
    handler.state(false)

    self.params.bubbleHandler()

    local dinnerList = AnalysisStrResList(VitConfig.items[1] and VitConfig.items[1].dinnerSubstance or "")
    local tempStrList = {}
    for _, item in pairs(dinnerList) do
        local tempStr = GetResourceName(item.resourcetypeSub, item.modelId)
        if tempStr and tempStr ~= "" then
            table.insert(tempStrList, string.format("%s{FBFE00}x%s{FFFFFF}", tempStr, item.count))
        end
    end

    ui.showFlashView(TR("获得:") .. table.concat(tempStrList, "; "))
end

return DinnerLayer
