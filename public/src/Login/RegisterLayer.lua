--[[
文件名: RegisterLayer.lua
描述：注册账号页面
创建人：shuaixitao
创建时间：2014.10.21
-- ]]

local RegisterLayer = class("RegisterLayer", function()
local layer = require("Common.ModalColorLayer").new({
--        color4B = cc.c4b(0, 0, 0, 128),
bgImage = "c_25.jpg",
title = TR("账号注册"),
closeBtnImage = "c_15.png"})
return layer
end)

function RegisterLayer:ctor(callback)
    --- 父背景图
    self.mOnCallback = callback
    self.mParentLayer = self.mBgSprite
    self.mParentSize = self.mBgSprite:getContentSize()

    --账号
    local accountNamelabel = ui.newLabel({
    text = TR("账      号 ："),
    size = 28,
    x = 390,
    y = 450,
    color = ColorList.ccBlack
    })
    --accountNamelabel:setColor(ccc3(101, 48, 116))
    self.mParentLayer:addChild(accountNamelabel)

    --密      码 Label
    local accountPasslabel = ui.newLabel({
    text = TR("密      码 ："),
    size = 28,
    x = 385,
    y = 370,
    color = ColorList.ccBlack
    })
    --accountPasslabel:setColor(ccc3(101, 48, 116))
    self.mParentLayer:addChild(accountPasslabel)

    --确认密码 Label
    local accountSurePasslabel = ui.newLabel({
    text = TR("确认密码 ："),
    size = 28,
    x = 335,
    y = 290,
    align = ui.TEXT_ALIGN_CENTER,
    color = ColorList.ccBlack
    })
    --accountSurePasslabel:setColor(ccc3(101, 48, 116))
    self.mParentLayer:addChild(accountSurePasslabel)

    --手 机 号 Label
    local accountPhoneNumlabel = ui.newLabel({
    text = TR("手 机 号 ："),
    size = 28,
    x = 355,
    y = 210,
    color = ColorList.ccBlack
    })
    -- accountPhoneNumlabel:setColor(ccc3(101, 48, 116))
    self.mParentLayer:addChild(accountPhoneNumlabel)

    --Account Name textField
    self.mAccountNameEditBox = ui.newEditBox({
    image = "c_71.png",
    size = cc.size(400, 60),
    x = 652,
    y = 450,
    fontColor = ColorList.ccBlack,
    })
    self.mAccountNameEditBox:setPlaceHolder(TR("请输入邮箱地址"))
    self.mParentLayer:addChild(self.mAccountNameEditBox)

    --self.mAccountPswEditBox textField
    self.mAccountPswEditBox = ui.newEditBox({
    image = "c_71.png",
    size = cc.size(400, 60),
    x = 652,
    y =370,
    fontColor = ColorList.ccBlack,
    })
    self.mAccountPswEditBox:setPlaceHolder(TR("6~12位字母或数字"))
    self.mAccountPswEditBox:setInputFlag(0)
    self.mParentLayer:addChild(self.mAccountPswEditBox)

    --accountSurePasseditBox
    local accountSurePasseditBox = ui.newEditBox({
    image = "c_71.png",
    size = cc.size(400, 60),
    x = (652),
    y = (290),
    fontColor = ColorList.ccBlack,
    listener = function() end
    })
    accountSurePasseditBox:setPlaceHolder(TR("重复输入一次密码"))
    accountSurePasseditBox:setInputFlag(0)
    self.mParentLayer:addChild(accountSurePasseditBox)

    --accountPhoneNumeditBox textField
    local accountPhoneNumeditBox = ui.newEditBox({
    image = "c_71.png",
    size = cc.size(400, 60),
    x = (652),
    y = (210),
    fontColor = ColorList.ccBlack,
    })
    accountPhoneNumeditBox:setPlaceHolder(TR("可选"))
    self.mParentLayer:addChild(accountPhoneNumeditBox)

    --接受协议事件处理
    local function acceptButtonTouchDownAction()
    local accountName = self.mAccountNameEditBox and self.mAccountNameEditBox:getText() or ""
    local accountPass = self.mAccountPswEditBox and self.mAccountPswEditBox:getText() or ""
    local accountSurePasse = accountSurePasseditBox and accountSurePasseditBox:getText() or ""
    local phoneNum = accountPhoneNumeditBox and accountPhoneNumeditBox:getText() or ""

    --验证账号
    if (matchEmailAddress(accountName) == nil or matchEmailAddress(accountName) == false) then
        ui.showFlashView({parent = self, image = nil, text = TR("请输入合法的邮件地址")})
        return
    end
    --验证密码
    if (matchValidedString(accountPass) == false) then
        ui.showFlashView({parent = self, image = nil, text = TR("输入的密码格式不对！")})
        return
    end
    --验证确认密码
    if (accountPass ~= accountSurePasse) then
        ui.showFlashView({parent = self, image = nil, text = TR("两次输入的密码不相同！")})
        return
    end
    --验证手机号
    if ((phoneNum ~= nil) and (#phoneNum > 0) and (matchPhoneNumber(phoneNum) == false)) then
        ui.showFlashView({parent = self, image = nil, text = TR("输入的手机号码不正确！")})
        return
    end
    self.account = accountName;
    self.authen = MD5.sumhexa(accountPass)
    LoadingWait:begin(self)
    local AccountMange = require("Login.AccountManage")
    AccountMange:requestRegister(handler(self,self.responseRegister), accountName, accountPass, phoneNum, "")
end

-- 确认注册
local btnOk = ui.newButton({
normalImage = "c_7.png",
text = TR("确认注册"),
fontSize = (22),
size = cc.size(120, 55),
position = cc.p(792, 120),
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = acceptButtonTouchDownAction
})
self.mParentLayer:addChild(btnOk)

-- 清除重填按钮
local btnReset = ui.newButton({
normalImage = "c_7.png",
text = TR("清除重填"),
fontSize = (22),
size = cc.size(120, 55),
position = cc.p(512, 120),
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = function()
self.mAccountNameEditBox:setText("");
self.mAccountPswEditBox:setText("");
accountSurePasseditBox:setText("");
accountPhoneNumeditBox:setText("");
end
})
self.mParentLayer:addChild(btnReset)
end

function RegisterLayer:responseRegister(response)
    LoadingWait:ends()
    if response.State == 1 then
        local loginInfo  = {}
        loginInfo.account = self.mAccountNameEditBox:getText()
        loginInfo.verify = MD5.sumhexa(self.mAccountPswEditBox:getText())
        LocalData:saveLoginAccount(loginInfo)
        self.mOnCallback(response.Result.UserID)
    end
end

return RegisterLayer
