--[[
文件名: RegisterLayer.lua
描述：注册账号页面
创建人：shuaixitao
创建时间：2014.10.21
-- ]]

local RegisterLayer = class("RegisterLayer", function()
local layer = require("Common.ModalColorLayer").new({
color4B = cc.c4b(0, 0, 0, 120),
bgImage = "c_43.png",
title = TR("账号注册"),
closeBtnImage = "c_15.png"})
return layer
end)

function RegisterLayer:ctor(callback)
    --- 父背景图
    self.mOnCallback = callback
    self.mParentLayer = self.mBgSprite
    self.mParentSize = self.mBgSize or self.mBgSprite:getContentSize()
    local w, h = self.mParentSize.width, self.mParentSize.height

    local labelX = w * 0.11
    local inputX = w * 0.68
    local inputSize = cc.size(265, 42)
    local rowY1, rowY2, rowY3, rowY4 = h * 0.71, h * 0.585, h * 0.46, h * 0.335

    --账号
    local accountNamelabel = ui.newLabel({
    text = TR("账号:"),
    size = 19,
    color = ColorList.ccBlack
    })
    accountNamelabel:setAnchorPoint(cc.p(0, 0.5))
    accountNamelabel:setPosition(cc.p(labelX, rowY1))
    self.mParentLayer:addChild(accountNamelabel)

    --密码 Label
    local accountPasslabel = ui.newLabel({
    text = TR("密码:"),
    size = 19,
    color = ColorList.ccBlack
    })
    accountPasslabel:setAnchorPoint(cc.p(0, 0.5))
    accountPasslabel:setPosition(cc.p(labelX, rowY2))
    self.mParentLayer:addChild(accountPasslabel)

    --确认密码 Label
    local accountSurePasslabel = ui.newLabel({
    text = TR("确认密码 ："),
    size = 19,
    color = ColorList.ccBlack
    })
    accountSurePasslabel:setAnchorPoint(cc.p(0, 0.5))
    accountSurePasslabel:setPosition(cc.p(labelX, rowY3))
    self.mParentLayer:addChild(accountSurePasslabel)

    --手机号 Label
    local accountPhoneNumlabel = ui.newLabel({
    text = TR("手 机 号 ："),
    size = 19,
    color = ColorList.ccBlack
    })
    accountPhoneNumlabel:setAnchorPoint(cc.p(0, 0.5))
    accountPhoneNumlabel:setPosition(cc.p(labelX, rowY4))
    self.mParentLayer:addChild(accountPhoneNumlabel)

    --Account Name textField
    self.mAccountNameEditBox = ui.newEditBox({
    image = "c_71.png",
    size = inputSize,
    x = inputX,
    y = rowY1,
    fontColor = ColorList.ccBlack,
    })
    self.mAccountNameEditBox:setPlaceHolder(TR("请输入邮箱地址"))
    self.mParentLayer:addChild(self.mAccountNameEditBox)

    --self.mAccountPswEditBox textField
    self.mAccountPswEditBox = ui.newEditBox({
    image = "c_71.png",
    size = inputSize,
    x = inputX,
    y = rowY2,
    fontColor = ColorList.ccBlack,
    })
    self.mAccountPswEditBox:setPlaceHolder(TR("6~12位字母或数字"))
    self.mAccountPswEditBox:setInputFlag(0)
    self.mParentLayer:addChild(self.mAccountPswEditBox)

    --accountSurePasseditBox
    local accountSurePasseditBox = ui.newEditBox({
    image = "c_71.png",
    size = inputSize,
    x = inputX,
    y = rowY3,
    fontColor = ColorList.ccBlack,
    listener = function() end
    })
    accountSurePasseditBox:setPlaceHolder(TR("重复输入一次密码"))
    accountSurePasseditBox:setInputFlag(0)
    self.mParentLayer:addChild(accountSurePasseditBox)

    --accountPhoneNumeditBox textField
    local accountPhoneNumeditBox = ui.newEditBox({
    image = "c_71.png",
    size = inputSize,
    x = inputX,
    y = rowY4,
    fontColor = ColorList.ccBlack,
    })
    accountPhoneNumeditBox:setPlaceHolder(TR("可选"))
    self.mParentLayer:addChild(accountPhoneNumeditBox)

    --接受协议事件处理
    local function acceptButtonTouchDownAction()
    local function cleanField(s)
        s = tostring(s or ""):gsub("%z", ""):gsub("\194\160", " "):gsub("\226\128\139", ""):gsub("\239\187\191", "")
        return string.trim(s)
    end
    local accountName = cleanField(self.mAccountNameEditBox and self.mAccountNameEditBox:getText() or "")
    local accountPass = cleanField(self.mAccountPswEditBox and self.mAccountPswEditBox:getText() or "")
    local accountSurePasse = cleanField(accountSurePasseditBox and accountSurePasseditBox:getText() or "")
    local phoneNum = cleanField(accountPhoneNumeditBox and accountPhoneNumeditBox:getText() or "")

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
    if ((phoneNum ~= nil) and (#phoneNum > 0)) then
        if (matchPhoneNumber(phoneNum) == false) then
            ui.showFlashView({parent = self, image = nil, text = TR("输入的手机号码不正确！")})
            return
        end
        phoneNum = phoneNum:gsub("[%s%-%.%(%)]+", "")
        if phoneNum:sub(1, 1) == "+" then
            phoneNum = phoneNum:sub(2)
        end
    end
    self.account = accountName;
    self.authen = MD5.sumhexa(accountPass)
    LoadingWait:begin(self)
    local AccountMange = require("Login.AccountManage")
    local udid = (IPlatform and IPlatform.getInstance and IPlatform:getInstance():getDeviceUUID()) or ""
    AccountMange:requestRegister(handler(self,self.responseRegister), accountName, accountPass, phoneNum, udid)
end

-- 确认注册
local btnOk = ui.newButton({
normalImage = "c_7.png",
text = TR("确认注册"),
fontSize = 20,
size = cc.size(150, 52),
position = cc.p(w * 0.67, h * 0.18),
textColor = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
clickAction = acceptButtonTouchDownAction
})
self.mParentLayer:addChild(btnOk)

-- 清除重填按钮
local btnReset = ui.newButton({
normalImage = "c_7.png",
text = TR("清除重填"),
fontSize = 20,
size = cc.size(150, 52),
position = cc.p(w * 0.33, h * 0.18),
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
    if response.State == 1 and response.Result and response.Result.UserID then
        local loginInfo  = {}
        loginInfo.account = self.account or string.trim(tostring(self.mAccountNameEditBox:getText() or ""))
        loginInfo.verify = self.authen or MD5.sumhexa(string.trim(tostring(self.mAccountPswEditBox:getText() or "")))
        LocalData:saveLoginAccount(loginInfo)
        local tok = (response.Result.Token and IsValueExist(response.Result.Token)) and response.Result.Token
            or (response.Result.Session and IsValueExist(response.Result.Session)) and response.Result.Session
            or response.Result.UserID
        NetworkResData:setUserLoginInfo({
            UserID = response.Result.UserID,
            LoginInfo = tok,
            PartnerId = tostring(response.Result.PartnerId or "1"),
        })
        self.mOnCallback(response.Result.UserID)
    end
end

return RegisterLayer
