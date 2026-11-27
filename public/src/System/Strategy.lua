--[[
文件名：System.Strategy.lua
描述：游戏攻略界面
创建人：xiaoxiang
创建时间：2014.9.18
-- ]]

require("Data.Equipment")

local PositionArrange = require("System.SystemLayer"):getPositionArrange()

local alive = false

local Strategy = class("Strategy", function()
local self
self = require("Common.ModalColorLayer").new({
color4B = cc.c4b(0, 0, 0, 120),
title = TR("攻略"),
bgImage = "c_64.png",
closeBtnImage = "c_15.png",
onCloseCallback = function()
--关闭按钮执行不同的操作
self:removeFromParent()
end
})
return self
end)

function Strategy:ctor()
    alive = true
    self:registerScriptHandler(function(event)
    if event == "cleanup" then
        alive = false
    end
end)

local w,h = self.mBgSize.width,self.mBgSize.height
--设置一下关闭按钮的位置
self.mCloseButton:setPosition(w * 0.92,h * 0.95)

--游戏设置的标题
--[[local title = ui.createLabelWithBg({
bgFilename = "c_20.png",
labelStr = TR("攻略"),
color = ColorList.ccWhite,
outlineColor = ColorList.ccOutline,
outlineSize = 2,
fontSize = 30,
offsetY = 10,
offset = 50,
needOutLine  = true,
})
title:setPosition(w * 0.5,h * 0.905)
self.mBgSprite:addChild(title)]]


local listView = ccui.ListView:create()
listView:setBounceEnabled(true)
listView:setContentSize(530,525)
listView:setPosition(60,35)
self.mBgSprite:addChild(listView)


local function jumpBt(image,title,jumpID)
-- body
local bt =  ui.newButton({
normalImage = image,
clickAction = function(parameters)
ShowSubModule({
subModuleId = jumpID,
callBack = function()
--self:removeFromParent()
end
})
end
})
local titleLabel = ui.newLabel({
text = title,
size = 22,
color = ColorList.ccBlack,
})
titleLabel:setMaxLineWidth(200)
titleLabel:setAnchorPoint(cc.p(0.5,1))
titleLabel:setPosition(70,-10)
bt:addChild(titleLabel)
return bt
end

local function groupJumpBtWidget( imageVec,titleStrVec,jumpIDVec )
-- body
--创建提升战力的内容
local contet = ccui.Widget:create()
local node = ccui.Widget:create()
contet:addChild(node)
local arrange = PositionArrange:create(cc.p(150,-50),240,-205,400,9999999)
for i = 1,#imageVec do
    bt = jumpBt(imageVec[i],titleStrVec[i],jumpIDVec[i])
    node:addChild(bt)
    bt:setPosition(arrange:arrange())
end
contet:setContentSize(cc.size(530,math.abs(arrange.curPos.y) + 140))
node:setPositionY(math.abs(arrange.curPos.y) + 140)

return contet
end



--创建提升战力
local cell = ccui.Widget:create()
cell:setContentSize(cc.size(530,600 * 0.2))

local item1 = cell
local title = ui.newButton({
normalImage = "xt_9.png",
text = TR("提升战力"),
fontSize = 28,
titlePosRateY = 0.45,
outlineColor = ColorList.ccOutline,
outlineSize = 2,
position = cc.p(530 * 0.51,600 * 0.5 * 0.2),
clickAction = function(parameters)
local imageVec = {"c_113.png","c_140.png","c_117.png","c_127.png",}
local titleStrVec = {
TR("装备强化进阶，提升大量属性"),
TR("人物升级和突破，提升大量属性"),
TR("提升主角属性资质，开启小伙伴位置"),
TR("提升上阵人物属性，增加耐力上限"),
}
local jumpIDVec = {
ModuleSub.eEquipLvUp,
ModuleSub.eHeroLvUp,
ModuleSub.ePracticeLightenStar,
ModuleSub.ePracticeShrine,
}
local index = listView:getIndex(item1)
if item1.flag then
    listView:removeItem(index + 1)
    item1.flag = nil
else
listView:insertCustomItem(groupJumpBtWidget(imageVec,titleStrVec,jumpIDVec),index + 1)
item1.flag = true
end
end
})
cell:addChild(title)
title:setPressedActionEnabled(false)
listView:pushBackCustomItem(cell)


--创建装备获取
cell = ccui.Widget:create()
cell:setContentSize(cc.size(530,700 * 0.2))

local item2 = cell
title = ui.newButton({
normalImage = "xt_10.png",
text = TR("装备获取"),
fontSize = 28,
titlePosRateY = 0.45,
outlineColor = ColorList.ccOutline,
outlineSize = 2,
position = cc.p(530 * 0.51,700 * 0.5 * 0.2),
clickAction = function(parameters)
local imageVec = {"c_108.png","c_118.png","c_114.png","c_146.png"}  -- ,"c_170.png"
local titleStrVec = {
TR("获得蓝色装备，助你前期推图轻松"),
TR("挑战精英boss，可获得蓝色和紫色装备"),
TR("可获得和主角搭配的紫色套装碎片"),
TR("获得大量宝物和宝物碎片，运气好还有橙色宝物碎片哦"),
-- TR("装备铸造可获得紫色或橙色装备"),
}
local jumpIDVec = {
ModuleSub.eChallengeGrab,
ModuleSub.eBattleElite,
ModuleSub.eChallengeGGZJ,
ModuleSub.eBattleBoss,
-- ModuleSub.eEquipRecruit,
-- ModuleSub.ePracticeTeamCopy
}
local index = listView:getIndex(item2)
if item2.flag then
    listView:removeItem(index + 1)
    item2.flag = nil
else
listView:insertCustomItem(groupJumpBtWidget(imageVec,titleStrVec,jumpIDVec),index + 1)
item2.flag = true
end
end
})
cell:addChild(title)
title:setPressedActionEnabled(false)
listView:pushBackCustomItem(cell)

--创建突破石
cell = ccui.Widget:create()
cell:setContentSize(cc.size(530,700 * 0.2))

local item3 = cell
title = ui.newButton({
normalImage = "xt_11.png",
text = TR("常用物品"),
fontSize = 28,
titlePosRateY = 0.45,
outlineColor = ColorList.ccOutline,
outlineSize = 2,
position = cc.p(530 * 0.51,700 * 0.5 * 0.2),
clickAction = function(parameters)
--[[local imageVec = {"c_147.png","c_111.png","c_126.png",}
local titleStrVec = {
TR("挑战冒险战役，有概率获得通关宝箱有大量突破石"),
TR("神秘商店有概率刷出突破石"),
TR("主角突破到一定阶数，可领取突破石"),
}
local jumpIDVec = {
ModuleSub.eBattleNormal,
ModuleSub.eMysteryShop,
ModuleSub.eOpenActivity,
}]]
local content = ccui.Widget:create()
local contentLabel = ui.newLabel({
text = TR("突破石:用于人物突破\n获得途径:冒险战役,战役通关宝箱,神秘商店,\n开服活动\n\n\n魂晶:用于人物升级\n获得途径:冒险战役,人物转化,商城购买"),
size = 24,
color = ColorList.ccBlack,
})
contentLabel:setAnchorPoint(cc.p(0,0))
contentLabel:setPositionX(50)
contentLabel:setPositionY(0)
--contentLabel:setPosition(cc.p(290,53))
content:addChild(contentLabel)

content:setContentSize(cc.size(contentLabel:getContentSize().width,contentLabel:getContentSize().height * 1.1))

local goodImageVec = {
16050001,--突破石
--16050025,--铸造灵石
--16050021,--进阶石
16030003,--魂晶
}
local goodPosVec = {
--cc.p(65,410),
--cc.p(65,280),
cc.p(65,240),
cc.p(65,90),
}

--创建道具的图标
for k,v in pairs(goodImageVec) do
    local tempCard,cardAtts = createCardNode({
    resourceTypeSub = Resourcetype.eFunctionProps, -- 资源类型
    modelId = v,  -- 模型Id
    cardShowAttrs = {CardShowAttr.eBorder},
    isTouch = false, --是否可点击
    })
    tempCard:setPosition(goodPosVec[k])
    tempCard:setScale(0.6)
    content:addChild(tempCard)
end

local index = listView:getIndex(item3)
if item3.flag then
    listView:removeItem(index + 1)
    item3.flag = nil
else
listView:insertCustomItem(content,index + 1)
item3.flag = true
end
end
})
cell:addChild(title)
title:setPressedActionEnabled(false)
listView:pushBackCustomItem(cell)

--创建最强阵容
cell = ccui.Widget:create()
cell:setContentSize(cc.size(530,525 * 0.2))

local item4 = cell
title = ui.newButton({
normalImage = "xt_12.png",
text = TR("最强阵容"),
fontSize = 28,
titlePosRateY = 0.45,
outlineColor = ColorList.ccOutline,
outlineSize = 2,
position = cc.p(530 * 0.51,525 * 0.5 * 0.2),
clickAction = function(parameters)

--创建一个组
local function heroGroup(groupName,heroIDVec)
-- body
local content = ccui.Widget:create()
local titleBG = ccui.ImageView:create("xt_7.png")
titleBG:setAnchorPoint(cc.p(0,1))
titleBG:setPositionX(50)
content:addChild(titleBG)
local name = ui.newLabel({
text = groupName,
size = 24,
needOutLine = true,
outlineSize = 3,
font = _FONT_BUTTON,
color = cc.c3b(245,197,53),
})
name:setAnchorPoint(cc.p(0,1))
name:setPosition(65,-12)
content:addChild(name)

--创建英雄头像
local arrange = PositionArrange:create(cc.p(130,-110),150,-130,300,9999999)
for k,v in pairs(heroIDVec) do
    local heroCardNode = createCardNode({resourceTypeSub = ResourcetypeSub.eHero,
    modelId = v,
    cardShowAttrs = {CardShowAttr.eName, CardShowAttr.eBorder,},
    isTouch = true,
    })
    heroCardNode:setPosition(arrange:arrange())
    content:addChild(heroCardNode)
end

return content,math.abs(arrange.curPos.y) + 80
end

--犬夜叉组
local group1,h1 = heroGroup(TR("犬夜叉组"),{12011004,12011005,12011003,12011002,12011006})
--杀生丸组
local group2,h2 = heroGroup(TR("杀生丸组"),{12012005,12012003,12012004,12012007,12012006})
--奈落组
local group3,h3 = heroGroup(TR("奈落组"),{12013005,12013003,12013004,12013007,12013008})

local widget = ccui.Widget:create()
widget:addChild(group1)
group1:setPositionY(h1 + h2 + h3)
widget:addChild(group2)
group2:setPositionY(h2 + h3)
widget:addChild(group3)
group3:setPositionY(h3)

widget:setContentSize(cc.size(530,h1 + h2 + h3))


local index = listView:getIndex(item4)
if item4.flag then
    listView:removeItem(index + 1)
    item4.flag = nil
else
listView:insertCustomItem(widget,index + 1)
item4.flag = true
end
end
})
cell:addChild(title)
title:setPressedActionEnabled(false)
listView:pushBackCustomItem(cell)

local upArrow,downArrow = nil,nil
--添加指示箭头上面和下面各一个
upArrow = ccui.ImageView:create("c_35.png")
upArrow:setFlippedY(true)
self.mBgSprite:addChild(upArrow)
upArrow:setPosition(w * 0.5,h * 0.85)
upArrow:setVisible(false)
downArrow = ccui.ImageView:create("c_35.png")
self.mBgSprite:addChild(downArrow)
downArrow:setPosition(w * 0.5,h * 0.09)
downArrow:setVisible(false)

local a1 = cc.FadeOut:create(0.4)
local a2 = cc.FadeIn:create(0.4)
local a3 = cc.RepeatForever:create(cc.Sequence:create(a1,a2))
upArrow:runAction(a3:clone())
downArrow:runAction(a3)

listView:addScrollViewEventListener(function(widget,event)

local id
id = cc.Director:getInstance():getScheduler():scheduleScriptFunc(function()
cc.Director:getInstance():getScheduler():unscheduleScriptEntry(id)
if alive then
    local contentH = listView:getInnerContainer():getContentSize().height
    local posY = listView:getInnerContainer():getPositionY()

    --上面有内容
    if contentH > math.abs(posY) + listView:getContentSize().height then
        upArrow:setVisible(true)
    else
    upArrow:setVisible(false)
end
--下面有内容
if posY < -5 then
    downArrow:setVisible(true)
else
downArrow:setVisible(false)
end
end
end,0,false)
end)
--[[
--创建攻略的详细信息
local view = ccui.ScrollView:create()
view:setPosition(w * 0.1,h * 0.1)
view:setContentSize(w * 0.8,h * 0.69)
self.mBgSprite:addChild(view)


local text = ui.newLabel({
text = TR("1.人物重生返还培养人物的全部资源，请放心培养你的人物。\n\n"
.. "2.夺宝免战时间可以叠加，但抢夺其他玩家会清除所有免战时间。 \n\n"
.. "3.紫色宝物可炼化成为精华石，用于精炼其他紫色宝物。\n\n"
.. "4.每天完成日常任务可得到大量经验哦，升级如飞，根本停不下来。\n\n"
.. "5.让你的上阵人物和小伙伴之间存在更多的羁绊，战力上涨更快。\n\n"
.. "6.勇闯金库雇佣的佣兵还可以额外为你的人物提供基情搭配哦。\n\n"
.. "7.人物进阶到5开场就可释放怒气技能，先发制人。\n\n"
.. "8.夺宝不仅可以获得经验，还能获得装备提升实力。\n\n"
.. "9.vip等级越高，装备强化暴击的范围越高，金币用不完，你值得拥有。\n\n"
.. "10.VIP2就可以购买成长计划，超划算呢，数学老师教过我的。\n\n"
.. "11.决斗挑战失败可以查看对方阵容哦，知己知彼，百战不殆。\n\n"
.. "12.妖王来袭可获得大量宝贵道具，千万不要放跑一个。\n\n"
.. "13.关卡达到对应星数，就可领取丰厚宝箱奖励，别忘了哦。\n\n"
.. "14.挑战关卡技能自由释放，妈妈再也不用担心我无聊的挂机。\n\n"
.. "15.加入厉害的公会，勇闯金库会轻松很多，土豪我们做朋友吧。\n\n"
.. "16.斗武大会每次都会随机分组，山中无老虎，猴子称霸王哦。\n\n"
.. "17.好友分享和邀请也能拿奖励，你不是一个人在战斗。\n\n"
.. "18.好友可以互赠耐力，越多越好，相逢何必曾相识。\n\n"
.. "19.妖王来袭打不过？没关系，全服邀战帮你速度解决boss。\n\n"
.. "20.勇闯金库难度大？去神将招募试试吧，大神带你轻松通关。\n\n"
.. "21.宝箱是个好东西，装备，宝物，钻石样样有。\n\n"
.. "22.冒险托管打不过？试试手动操作。"),
--font = _FONT_LiSHU,
size = 24,
color = ColorList.ccBlack,
})
text:setLineHeight(32)
text:setMaxLineWidth(view:getContentSize().width)
text:setAnchorPoint(cc.p(0,0))
text:setPosition(0,0)

view:setInnerContainerSize(cc.size(text:getContentSize().width,text:getContentSize().height + 20))
view:addChild(text)
view:setBounceEnabled(true)
]]


end


return Strategy
