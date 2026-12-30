--[[
-- 文件名：WarfareSpiritGetTipLayer.lua
-- 描述：战灵不足获取提示页面
-- 创建人：yejiyun
-- 创建时间：2016.08.12
--]]

require("Config.WarfarespiritModel")

local WarfareSpiritGetTipLayer = class("WarfareSpiritGetTipLayer", function(params)
local layer
layer = require("Common.ModalColorLayer").new({
bgImage = "c_43.png",
title = TR("获取结界"),
closeBtnImage = "c_15.png",
returnAction = function()
if params and params.returnCallback then
    params.returnCallback(layer)
else
layer:removeFromParent()
end
end
})
local function onNodeEvent(event)
if "enter" == event then
    if layer.onEnter then
        layer:onEnter()
    end
elseif ("enterTransitionFinish" == event) and (layer.onEnterTransitionFinish) then
layer:onEnterTransitionFinish()
elseif "exit" == event then
if layer.onExit then
    layer:onExit()
end
end
end
layer:registerScriptHandler(onNodeEvent)
return layer
end)

function WarfareSpiritGetTipLayer:ctor(params)
    self:createUI()
end

--创建界面
function WarfareSpiritGetTipLayer:createUI()
    local localEventHub = function()
        local home = _G.currViewHomeObj
        local items = home and home.mEventHubOn and home.mEventHubItems
        self:removeFromParent()
        local ok = items and pcall(function()
            game.replaceScene(require("Home.EventCenterScene").new({ items = items }), "CCTransitionShrinkGrow", 0.2)
        end)
        if not ok then
            ui.showFlashView({ text = TR("Xem quà Kết Giới trong nút Sự Kiện ngoài sảnh khi có sự kiện") })
        end
    end

    local infos = {
        { labelText = TR("Quà Nạp Đơn, Tích Nạp, Tích Tiêu"), btnText = TR("Sự Kiện"), clickAction = localEventHub },
        { labelText = TR("Quà mốc Cây Tiền"), btnText = TR("Sự Kiện"), clickAction = localEventHub },
    }

    for i, v in ipairs(infos) do
        local y = self.mBgSize.height * 0.62 - (i - 1) * 110

        local label = ui.newLabel({
            text = v.labelText,
            color = ColorList.ccLabelText,
            needOutLine = true,
            size = 22,
            dimensions = cc.size(self.mBgSize.width - 315, 0)
        })
        label:setAnchorPoint(cc.p(0, 0.5))
        label:setPosition(cc.p(75, y))
        self.mBgSprite:addChild(label)

        local btn = ui.newButton({
            normalImage = "c_7.png",
            text = v.btnText,
            textColor = ColorList.ccBtnText,
            position = cc.p(self.mBgSize.width - 150, y),
            clickAction = function()
                v.clickAction()
            end
        })
        self.mBgSprite:addChild(btn)
    end
end

return WarfareSpiritGetTipLayer
