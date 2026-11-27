--[[
文件名:LiQuanLayer.Lua
描述:礼券界面
创建人:ydl
创建时间:2016.5.24

]]

local LiQuanLayer = class("LiQuanLayer",function ( )
return require("Common.ModalColorLayer").new({
color4B = cc.c4b(0, 0, 0, 180),
title = TR("礼券"),
bgImage = "c_64.png",
closeBtnImage = "c_15.png",
})
end)
function LiQuanLayer:ctor()
    --礼券列表
    self.liJuan = {}
    self:createLiQuanOnce()
end

function LiQuanLayer:createLiQuanOnce()
    local cnt1,cnt2,cnt3=0,0,0
    --获取道具列表
    local propsList = NetworkResData:getPropsList(true) --所有得dao
    for i,v in ipairs(propsList) do
        --普通代金券
        if math.floor(v.GoodsModelId / 10000) == ResourcetypeSub.eBaseVoucher then
            table.insert(self.liJuan,v)
            --高级代金券
        elseif 	math.floor(v.GoodsModelId / 10000) == ResourcetypeSub.eAdvancedVoucher then
        table.insert(self.liJuan,v)
        --尊贵代金券
    elseif  math.floor(v.GoodsModelId / 10000) == ResourcetypeSub.eEnjoyableVoucher then
    table.insert(self.liJuan,v)
end
end

table.sort(self.liJuan,function(n1,n2)
return n1.Status and n2.Status and  n1.Status < n2.Status
end)

local tempListView = ccui.ListView:create()
tempListView:setContentSize(cc.size(500, 500))
tempListView:setPosition(cc.p(80, 45))
tempListView:setDirection(ccui.ScrollViewDir.vertical)
tempListView:setTouchEnabled(true)
tempListView:setBounceEnabled(true)
self.mBgSprite:addChild(tempListView)
if #self.liJuan > 0 then
    for index, item in pairs(self.liJuan) do
        local cellSize = cc.size(500,150)
        local cell = ccui.Layout:create()
        cell:setContentSize(cellSize)
        self:createTaskItem(tempListView,item, cc.size(500,150), cell)
        tempListView:pushBackCustomItem(cell)
    end
else
local emptyTitle = ui.newLabel{
text    = TR("暂无礼券"),
size    = 48,
color   = ColorList.ccBlack,
}
emptyTitle:setPosition(cc.p(320,300))
self.mBgSprite:addChild(emptyTitle)
end
end

function LiQuanLayer:createTaskItem(listview,liJuan, size, item)
    local posX
    local posY
    --添加背景
    local bgSprite = cc.Sprite:create("c_81.png")
    bgSprite:setScaleX(500/924)
    bgSprite:setScaleY(150/184)
    bgSprite:setPosition(size.width / 2, size.height / 2)
    item:addChild(bgSprite)

    local resouceType = math.floor(liJuan.GoodsModelId / 10000)

    local card = require("Common.CardNode").new()
    card:setGoods(liJuan,{CardShowAttr.eBorder, CardShowAttr.eNum})
    card:setPosition(size.width / 8, size.height / 2)
    item:addChild(card)
    local decText,btnText,callFunc  = 0,nil,nil,nil
    --local index = listview:getIndex(item)
    if liJuan.Status == 0 then
        -- 表示可以使用
        decText = string.format(TR("使用后相当于代充%s"),liJuan.GoodsVoucherConfig.VoucherLimit)
        btnText = TR("使用")
        callFunc = function ()

        LoadingWait:begin(self)
        HttpRequest("Goods", "GoodsUse",{liJuan.Id, liJuan.GoodsModelId, liJuan.Num},
        function(result)
        LoadingWait:ends()
        if result and result.Status == 0 then
            if table.nums(result.Value.BaseGetGameResourceList[1] or {}) > 0 then
                -- 显示
                local messageBoxLayer = require("Common.MessageBoxLayer").new({
                bgImage         = "c_43.png",
                closeBtnImage   = "c_15.png",
                title           = title or TR("奖励"),
                middleBtnTitle  = TR("确定"),
                })
                self:addChild(messageBoxLayer)
                messageBoxLayer:showGetGameResoureList(result.Value.BaseGetGameResourceList)
            else
            ui.showFlashView{parent = self, text = TR("使用成功"),}
        end
        listview:removeItem(listview:getIndex(item))
        if listview:getChildrenCount()== 0 then
            local emptyTitle = ui.newLabel{
            text    = TR("暂无礼券"),
            size    = 48,
            color   = ColorList.ccBlack,
            }
            emptyTitle:setPosition(cc.p(320,300))
            self.mBgSprite:addChild(emptyTitle)
        end
    end
end)
end
elseif liJuan.Status == 3 then
--表示过期
decText = TR("物品已过期，请出售")
btnText = TR("出售")
callFunc = function ()
LoadingWait:begin(self)
HttpRequest("Goods", "GoodsSell",{liJuan.Id, liJuan.GoodsModelId, liJuan.Num},
function(result)
LoadingWait:ends()
if result and result.Status == 0 then
    --listview:removeItem(index)
    ui.showFlashView{parent = self, text = TR("出售成功"),}
    listview:removeItem(listview:getIndex(item))
    if listview:getChildrenCount()== 0 then
        local emptyTitle = ui.newLabel{
        text    = TR("暂无礼券"),
        size    = 48,
        color   = ColorList.ccBlack,
        }
        emptyTitle:setPosition(cc.p(320,300))
        self.mBgSprite:addChild(emptyTitle)
    end
end
end)
end
elseif liJuan.Status == 1 or liJuan.Status == 2 then
--表示需要充值
if liJuan.Status == 1 then
    decText = string.format(TR("再充值%s可以使用"),liJuan.GoodsVoucherConfig.UseVoucherLimit - NetworkResData:getTodayChargeMoney())
    btnText = TR("使用")
else
--表示今天不可以使用
decText = TR("今日无法使用")
btnText = TR("使用")
end
callFunc = function ()
local messageBox = require("Common.MessageBoxLayer").new({
bgImage = "c_43.png",
closeBtnImage = "c_15.png",
title = TR("提示"),
leftBtnTitle = TR("去充值"),
rightBtnTitle = TR("出售"),
leftBtnCallback = function()
game.replaceScene(require("Store.RechargeScene").new(), "CCtransitionCrossFade", 0.3)
end,
rightBtnCallback = function(target)
LoadingWait:begin(self)
HttpRequest("Goods", "GoodsSell",{liJuan.Id, liJuan.GoodsModelId, liJuan.Num},
function(result)
LoadingWait:ends()
if result and result.Status == 0 then
    ui.showFlashView{parent = self, text = TR("出售成功"), }
    target:removeFromParent()
    listview:removeItem(listview:getIndex(item))
    if listview:getChildrenCount()== 0 then
        local emptyTitle = ui.newLabel{
        text    = TR("暂无礼券"),
        size    = 48,
        color   = ColorList.ccBlack,
        }
        emptyTitle:setPosition(cc.p(320,300))
        self.mBgSprite:addChild(emptyTitle)
    end
end
end)
end,
DIYUiCallback = function(target, BgSprite, mBgSize)
local goodsModel = GoodsDjqModel.items[liJuan.GoodsModelId]
--计算开始时间和结束时间
local beginTime, endTime = getMoneyChargeTime(liJuan)
--持续时间
local lastTime = endTime - NetworkResData:getCurrentTime()
--永久可用
local isEverUse = (endTime - beginTime) / 3600 / 24 > 100 and true or false
local curTime = NetworkResData:getCurrentTime()
--未到使用开始时间
if liJuan.Status == 2 then
    --开始时间
    local beginTimeLabel = ui.newLabel({
    text = string.format(TR("开始时间:%s%s"), ColorList.green, formatTimeFull(beginTime)),
    color = ColorList.ccLabelText,
    size = 20,
    align = ui.TEXT_ALIGN_CENTER,
    vAlign = ui.TEXT_VALIGN_CENTER,
    needOutLine = true,
    })
    beginTimeLabel:align(display.CENTER, mBgSize.width / 2, mBgSize.height * 0.74)
    BgSprite:addChild(beginTimeLabel)
    --结束时间
    local endTimeLabel = ui.newLabel({
    text =  isEverUse and TR("结束时间:永久可用") or string.format(TR("结束时间:%s%s"), ColorList.green, formatTimeFull(endTime)),
    color = ColorList.ccLabelText,
    size = 20,
    align = ui.TEXT_ALIGN_CENTER,
    vAlign = ui.TEXT_VALIGN_CENTER,
    needOutLine = true,
    })
    endTimeLabel:align(display.CENTER, mBgSize.width / 2, mBgSize.height * 0.68)
    BgSprite:addChild(endTimeLabel)
    --所需充值金额
    local needChargeLabel = ui.newLabel({
    text = liJuan.GoodsVoucherConfig.UseVoucherLimit > 0 and string.format(TR("单日充值金额达到%s%d%s可使用"), ColorList.green, liJuan.GoodsVoucherConfig.UseVoucherLimit, ColorList.white) or TR("无需充值即可直接使用"),
    color = ColorList.ccLabelText,
    size = 20,
    align = ui.TEXT_ALIGN_CENTER,
    vAlign = ui.TEXT_VALIGN_CENTER,
    needOutLine = true,
    })
    needChargeLabel:align(display.CENTER, mBgSize.width / 2, mBgSize.height * 0.62)
    BgSprite:addChild(needChargeLabel)
    --使用可获得提示
    local tipLabel = ui.newLabel({
    text = goodsModel.intro,
    color = ColorList.ccLabelText,
    size = 20,
    align = ui.TEXT_ALIGN_CENTER,
    vAlign = ui.TEXT_VALIGN_TOP,
    needOutLine = true,
    dimensions = cc.size(400, 0)
    })
    tipLabel:align(display.CENTER_TOP, mBgSize.width * 0.5, mBgSize.height * 0.58)
    BgSprite:addChild(tipLabel)
    --获得物品列表
    posX, posY = tipLabel:getPosition()
    posY = posY - tipLabel:getContentSize().height + mBgSize.height * 0.02
    local rewards = GoodsOutputRelation.items[goodsModel.goodsOutputOddsCode]
    local list = ccui.ListView:create()
    list:setBounceEnabled(true)
    list:setTouchEnabled(true)
    list:setContentSize(math.min(#rewards * 120, 240), 150)
    list:setAnchorPoint(cc.p(0.5, 1))
    list:setPosition(mBgSize.width / 2, posY)
    list:setDirection(ccui.ListViewDirection.horizontal)
    for k, v in pairs(rewards) do
        local item = ccui.Widget:create()
        item:setContentSize(cc.size(120, 130))
        local node = require("Common.CardNode").new()
        node:setCardData({
        resourceTypeSub = v.outputTypeID,
        modelId         = v.outputModelID,
        num             = v.outputNum,
        cardShowAttrs   = {CardShowAttr.eNum, CardShowAttr.eBorder},
        })
        node:setPosition(60, 68)
        item:addChild(node)
        list:pushBackCustomItem(item)
    end
    BgSprite:addChild(list)
elseif liJuan.Status == 1 then --到了使用时间但需充值
local lastTimeLabel = ui.newLabel({
text = isEverUse and TR("永久可用") or string.format(TR("过期倒计时:%s%s"), ColorList.green, formatTime(lastTime)),
color = ColorList.ccLabelText,
size = 20,
align = ui.TEXT_ALIGN_CENTER,
vAlign = ui.TEXT_VALIGN_CENTER,
needOutLine = true,
})
lastTimeLabel:align(display.CENTER, mBgSize.width / 2, mBgSize.height * 0.74)
if lastTime > 0 and not isEverUse then
    schedule(lastTimeLabel, function()
    if lastTimeLabel then
        if lastTime <= 0 then
            lastTimeLabel:setString(TR("使用时间已过期"))
            lastTimeLabel:stopAllActions()
        else
        lastTime = lastTime - 1
        lastTimeLabel:setString(string.format(TR("过期倒计时:%s%s"), ColorList.green, formatTime(lastTime)))
    end
end
end, 1)
end
BgSprite:addChild(lastTimeLabel)
--还需要充值的额度
local needChargeLabel = ui.newLabel({
text = "{FFFFFF}",
color = ColorList.ccLabelText,
size = 20,
align = ui.TEXT_ALIGN_CENTER,
vAlign = ui.TEXT_VALIGN_TOP,
needOutLine = true,
dimensions = cc.size(400, 0)
})
needChargeLabel:align(display.CENTER_TOP, mBgSize.width / 2, mBgSize.height * 0.7)
if liJuan.GoodsVoucherConfig.UseVoucherLimit > 0 then
    if liJuan.GoodsVoucherConfig.UseVoucherLimit > NetworkResData:getTodayChargeMoney() then
        needChargeLabel:setString(string.format(TR("单日充值达到%d可使用，今日还需充值%s%d%s"), liJuan.GoodsVoucherConfig.UseVoucherLimit, ColorList.green, liJuan.GoodsVoucherConfig.UseVoucherLimit - NetworkResData:getTodayChargeMoney(), ColorList.white))
    else
    needChargeLabel:setString(TR("当前充值金额已足够"))
end
end
BgSprite:addChild(needChargeLabel)
--使用可获得提示
posX, posY = needChargeLabel:getPosition()
posY = posY - needChargeLabel:getContentSize().height - mBgSize.height * 0.02
local tipLabel = ui.newLabel({
text = goodsModel.intro,
color = ColorList.ccLabelText,
size = 20,
align = ui.TEXT_ALIGN_CENTER,
vAlign = ui.TEXT_VALIGN_TOP,
needOutLine = true,
dimensions = cc.size(400, 0)
})
tipLabel:align(display.CENTER_TOP, mBgSize.width * 0.5, posY)
BgSprite:addChild(tipLabel)
--获得物品列表
posX, posY = tipLabel:getPosition()
posY = posY - tipLabel:getContentSize().height + mBgSize.height * 0.02
local rewards = GoodsOutputRelation.items[goodsModel.goodsOutputOddsCode]
local list = ccui.ListView:create()
list:setBounceEnabled(true)
list:setTouchEnabled(true)
list:setContentSize(math.min(#rewards * 120, 240), 150)
list:setAnchorPoint(cc.p(0.5, 1))
list:setPosition(mBgSize.width / 2, posY)
list:setDirection(ccui.ListViewDirection.horizontal)
for k, v in pairs(rewards) do
    local item = ccui.Widget:create()
    item:setContentSize(cc.size(120, 130))
    local node = require("Common.CardNode").new()
    node:setCardData({
    resourceTypeSub = v.outputTypeID,
    modelId         = v.outputModelID,
    num             = v.outputNum,
    cardShowAttrs   = {CardShowAttr.eNum, CardShowAttr.eBorder},
    })
    node:setPosition(60, 68)
    item:addChild(node)
    list:pushBackCustomItem(item)
end
BgSprite:addChild(list)
end
end})
self:addChild(messageBox)

end
elseif liJuan.Status == 2 then
--        --表示今天不可以使用
--        decText = TR("今日无法使用,明日再来")
--        btnText = TR("使用")
--        callFunc = function ()
--            ui.showFlashView({
--                parent = self,
--                image = nil,
--                text = TR("今日无法使用,明日再来")
--            })
--        end
end
--添加描述
local dec = ui.newLabel{
text    = decText,
size    = 24,
color   = ColorList.ccBlack,
}
dec:setPosition(size.width / 2 - 20, size.height / 2)
item:addChild(dec)

--添加按钮
local btn = ui.newButton{
normalImage = "c_7.png",
text        = btnText ,
position = cc.p(size.width - 80, size.height / 2),
clickAction = callFunc,
}
btn:setScale(0.9)
item:addChild(btn)
end



return LiQuanLayer
