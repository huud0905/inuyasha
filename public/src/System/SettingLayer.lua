--[[
文件名：System.SettingLayer.lua
描述：游戏设置界面
创建人：xiaoxiang
创建时间：2014.9.18
-- ]]


local SettingLayer = class("SettingLayer", function()
local self
self = require("Common.ModalColorLayer").new({
color4B = cc.c4b(0, 0, 0, 120),
title = TR("游戏设置"),
bgImage = "c_43.png",
closeBtnImage = "c_15.png",
onCloseCallback = function()
--关闭按钮执行不同的操作
self:removeFromParent()
--保存设置, 设置后马上写到文件中的方式
--            LocalData:saveLocalData()
end
})
return self
end)

--updateFunction{{instance 对象 function 更新函数 }}
local updateFunction


function SettingLayer:ctor()
    local w,h = self.mBgSize.width,self.mBgSize.height
    --设置一下关闭按钮的位置
    --self.mCloseButton:setPosition(w * 0.92,h * 0.88)

    --清空一下
    updateFunction = {}

    --游戏设置的标题
    --[[local title = ui.createLabelWithBg({
    bgFilename = "c_20.png",
    labelStr = TR("游戏设置"),
    color = ColorList.ccWhite,
    outlineColor = ColorList.ccOutline,
    outlineSize = 2,
    fontSize = 30,
    offsetY = 10,
    offset = 20,
    needOutLine  = true,
    })
    title:setPosition(w * 0.5,h * 0.82)
    self.mBgSprite:addChild(title)]]

    --恢复默认按钮
    local defaultSettingBt = ui.newButton({
    normalImage = "c_7.png",
    text = TR("恢复默认"),
    color = ColorList.ccWhite,
    outlineColor = ColorList.ccOutline,
    outlineSize = 2,
    position = cc.p(w * 0.5,h * 0.14),
    fontSize = 26,
    clickAction = function(parameters)
    LocalData:restoreSetting()
    if __host_set_graphics_quality then
        pcall(__host_set_graphics_quality, "default")
    end
    self:updateUserInteface()
end,
})
self.mBgSprite:addChild(defaultSettingBt)
--确定按钮
--[[   local confirmBt = ui.newButton({
normalImage = "c_7.png",
text = TR("确定"),
color = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
position = cc.p(420,80),
fontSize = 28,
clickAction = function(parameters)
LocalData:saveLocalData()
self:removeFromParent()
end,
})
self.mBgSprite:addChild(confirmBt) ]]

--5个文本标签 + Đồ Họa
local textInfo = {
TR("消息\n推送"),TR("关闭\n音乐"),TR("关闭\n音效"),TR("音乐"),TR("音\n效"),"Đồ Họa",
}
local labelPos = {
cc.p(w * 0.13,h * 0.77),
cc.p(w * 0.13,h * 0.65),
cc.p(w * 0.50,h * 0.65),
cc.p(w * 0.13,h * 0.53),
cc.p(w * 0.13,h * 0.42),
cc.p(w * 0.10,h * 0.29),
}

for k,v in pairs(textInfo) do
    local textLabel = ui.newLabel({
    text = v,
    size = 22,
    color = ColorList.ccBlack,
    font = _FONT_LiSHU,
    })
    textLabel:setPosition(labelPos[k])
    textLabel:setAnchorPoint(cc.p(0,0.5))
    self.mBgSprite:addChild(textLabel)
end

--界面上3个checkbox
local checkBoxPos = {
cc.p(w * 0.43,h * 0.77), cc.p(w * 0.43,h * 0.65), cc.p(w * 0.80,h * 0.65),
}
local checkBoxFunction = {
function(instance,event)
--消息推送
local enable = true
if event == 1 then
    enable = false
end
LocalData:setPushEnabled(enable)
end,
function(instance,event)
--关闭音乐
local enable = event == 1 and true or false
LocalData:setMusicEnabled(enable)
end,
function(instance,event)
--关闭音效
local enable = event == 1 and true or false
LocalData:setEffectEnabled(enable)
end,
}
local checkBoxUpdate = {
function(instance)
--消息推送
instance:setSelected(LocalData:getPushEnabled())
end,
function(instance)
--关闭音乐
instance:setSelected(not LocalData:getMusicEnabled())
end,
function(instance,event)
--关闭音效
instance:setSelected(not LocalData:getEffectEnabled())
end,
}
for k,v in pairs(checkBoxPos) do
    local checkBox = ccui.CheckBox:create()
    checkBox:loadTextureBackGround("c_48.png")
    checkBox:loadTextureBackGroundSelected("c_48.png")
    checkBox:loadTextureFrontCross("c_47.png")
    checkBox:setPosition(v)
    checkBox:addEventListener(checkBoxFunction[k])
    self.mBgSprite:addChild(checkBox)

    table.insert(updateFunction,{checkBox,checkBoxUpdate[k]})
end


--音乐音效的滑动条
local sliderPosition = {
cc.p(w * 0.55,h * 0.53),cc.p(w * 0.55,h * 0.42),
}
local sliderUpdate = {
function(instance)
instance:setPercent(LocalData:getMusicVolume())
end,
function(instance)
instance:setPercent(LocalData:getEffectVolume())
end,
}

for k,v in pairs(sliderPosition) do
    local slider = ccui.Slider:create()
    slider:setPosition(v)
    slider:setScaleY(0.6)
    slider:setScaleX(0.25)

    slider:loadBarTexture("c_55.png")
    slider:loadProgressBarTexture("c_56.png")
    self.mBgSprite:addChild(slider)

    table.insert(updateFunction,{slider,sliderUpdate[k]})
end

--音乐音效的加减按钮
local btInfo = {
cc.p(w * 0.30,h * 0.53),cc.p(w * 0.80,h * 0.53),cc.p(w * 0.30,h * 0.42),cc.p(w * 0.80,h * 0.42),
}
local btImage = {
"c_57.png","c_58.png","c_57.png","c_58.png"
}
local btFunction = {
function()
--减少音乐
local volume = LocalData:getMusicVolume()
volume = volume - 10 >= 0 and volume - 10 or 0
LocalData:setMusicVolume(volume)
self:updateUserInteface()
end,
function()
--增加音乐
local volume = LocalData:getMusicVolume()
volume = volume + 10 <= 100 and volume + 10 or 100
LocalData:setMusicVolume(volume)
self:updateUserInteface()
end,
function()
--减小音效
local volume = LocalData:getEffectVolume()
volume = volume - 10 >= 0 and volume - 10 or 0
LocalData:setEffectVolume(volume)
self:updateUserInteface()
end,
function()
--增加音效
local volume = LocalData:getEffectVolume()
volume = volume + 10 <= 100 and volume + 10 or 100
LocalData:setEffectVolume(volume)
self:updateUserInteface()
end,
}
for k,v in pairs(btInfo) do
    local bt = ui.newButton({
    normalImage = btImage[k],
    clickAction = btFunction[k],
    position = v,
    })
    self.mBgSprite:addChild(bt)

    local id
    id = cc.Director:getInstance():getScheduler():scheduleScriptFunc(function()
    --bt:forceContentSize(cc.size(150,70))
    cc.Director:getInstance():getScheduler():unscheduleScriptEntry(id)
end,0,false)

end

-- Đồ Họa (Low 30 FPS / Medium 45 FPS / High 60 FPS)
local gfxOptions = {
    { key = "low",    label = "Low 30",  toast = "Đồ Họa: Low (30 FPS)",    x = w * 0.39 },
    { key = "medium", label = "Med 45",  toast = "Đồ Họa: Medium (45 FPS)", x = w * 0.61 },
    { key = "high",   label = "High 60", toast = "Đồ Họa: High (60 FPS)",   x = w * 0.83 },
}
local gfxButtons = {}
local function getCurrentGfx()
    if __host_get_graphics_quality then
        local ok, q = pcall(__host_get_graphics_quality)
        if ok and type(q) == "string" and q ~= "" then
            return q
        end
    end
    return "high"
end
for idx = 1, #gfxOptions do
    local opt = gfxOptions[idx]
    local gBtn = ui.newButton({
        normalImage = "c_84.png",
        text = opt.label,
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 22,
        position = cc.p(opt.x, h * 0.29),
        clickAction = function()
            if __host_set_graphics_quality then
                pcall(__host_set_graphics_quality, opt.key)
            end
            self:updateUserInteface()
            ui.showFlashView({ parent = self, text = opt.toast })
        end,
    })
    gBtn:setScale(0.62)
    self.mBgSprite:addChild(gBtn)
    gfxButtons[opt.key] = gBtn
end
table.insert(updateFunction, { gfxButtons, function(btns)
    local cur = getCurrentGfx()
    for key, btn in pairs(btns) do
        local tex = (key == cur) and "c_7.png" or "c_84.png"
        if btn.loadTextures then
            btn:loadTextures(tex, tex)
        end
    end
end })


self:updateUserInteface()
end

function SettingLayer:updateUserInteface()
    for k,v in pairs(updateFunction) do
        v[2](v[1])
    end

end


return SettingLayer
