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

    -- 可领取体力到提示
    local tempLabel = ui.newLabel({
    text = TR("12点到14点\n18点到20点\n21点到22点\n可领取体力\n耐力"),
    size = 24,
    color = cc.c3b(0x50, 0x20, 0x10),
    font = _FONT_DEFAULT,
    valign = ui.TEXT_VALIGN_CENTER,
    })
    tempLabel:setAnchorPoint(cc.p(0, 1))
    tempLabel:setPosition(cc.p(35, parentSize.height - 25))
    parent:addChild(tempLabel)

    local obtainButton = ui.newButton({
    normalImage= "jchd_19.png",
    clickAction= function()
    self:requestObtain()
end,
})
obtainButton:setPosition(350, 240)
parent:addChild(obtainButton)

self.handler.state = function(state)
local image

if state then
    image = "jchd_20.png"
    obtainButton:runAction(cc.RepeatForever:create(cc.Sequence:create({
    cc.MoveBy:create(0.5, cc.p(0, 30)), cc.MoveBy:create(0.5, cc.p(0, -30))
    })))
    obtainButton:setTouchEnabled(true)
else
image = "jchd_19.png"
obtainButton:stopAllActions()
obtainButton:setTouchEnabled(false)
end

obtainButton:loadTextureNormal(image)
obtainButton:loadTexturePressed(image)
end
self.handler.state(self.model.state)
--注册小红点事件
Notification:registerAutoObserver(obtainButton, function ()
local bubble = NetworkResData:getRedDotInfoById(ModuleSub.eExtraActivityDinner)
self.model.state = bubble ~= 0
self.handler.state(self.model.state)
self.params.bubbleHandler()
end, {EventsName.eRedDotPrefix .. tostring(ModuleSub.eExtraActivityDinner)})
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
