--[[
文件名：RetrievePasswordLayer.lua
描述：找回密码页面
创建人：shuaixitao
创建时间：2014.04.04
-- ]]

local RetrievePasswordLayer = class("RetrievePasswordLayer", function()
return CCLayerExtend.extend(require("Common.ModalColorLayer").new({
bgImage = "c_43.png",
useBgAsParent = true,
closeBtnImage = "c_15.png"}))
end)

function RetrievePasswordLayer:ctor()
    self.mParentLayer = self.mBgSprite
    self.mParentSize = self.mBgSprite:getContentSize()
    self.mCloseButton:setPosition(cc.p(512, 495))

    local lblLayerTitle = ui.newLabel({
    text = TR("找回密码"),
    x = self.mParentSize.width * 0.5,
    y = 465,
    font = _FONT_TITLE,
    size = 35,
    needOutLine = true,
    color = ColorList.ccWhite,
    outlineColor = ColorList.ccOutline,
    align = ui.TEXT_ALIGN_CENTER,
    valign = ui.TEXT_ALIGN_CENTER,
    })
    self.mParentLayer:addChild(lblLayerTitle)

    local lblAccountTitle = ui.newLabel({
    text = TR("账号:"),
    size = 28,
    x = (115),
    y = (340),
    font = _FONT_TITLE,
    color = ColorList.ccWhite,
    outlineColor = ColorList.ccOutline,
    needOutLine = true
    })
    self.mParentLayer:addChild(lblAccountTitle)

    self.mEmailEditBox = ui.newEditBox({
    image = "c_71.png",
    size = cc.size(320,50),
    x = (330),
    y = (340),
    fontColor = ColorList.ccBlack,
    })
    self.mEmailEditBox:setPlaceHolder(TR("请输入邮箱帐号"))
    self.mParentLayer:addChild(self.mEmailEditBox)

    local lblInfo = ui.newLabel({
    text = TR("成功提交账号后，我们会尽快进行相关处理。"),
    size = 22,
    x = (294),
    y = (273),
    color = ColorList.ccBlack,
    dimensions = cc.size(400,0),
    })
    self.mParentLayer:addChild(lblInfo)

    -- 确 认
    self.mButtonConfirm = ui.newButton({
    normalImage = "c_7.png",
    text = TR("确认"),
    fontSize = 25,
    position = cc.p(290, 160),
    clickAction = function()
    if not matchEmailAddress(self.mEmailEditBox:getText()) then
        ui.showFlashView({parent = self, image = nil, text = TR("账号输入有误！")})
        return
    end
    local AccountManage = require("Login.AccountManage")
    LoadingWait:begin()
    AccountManage:requestGetPassword(handler(self, self.onResponseRetrievePassword), self.mEmailEditBox:getText())
end
})
self.mParentLayer:addChild(self.mButtonConfirm)
end

-- 用户中心的响应
function RetrievePasswordLayer:onResponseRetrievePassword(response)
    LoadingWait:ends()
    dump(response)
    if response.State == 1 then
        ui.showFlashView({parent = self, image = nil, text = TR("请注意查收邮件，尽快修改密码！"),
        callback = function()
        self:removeFromParent()
    end})
end
end


return RetrievePasswordLayer


