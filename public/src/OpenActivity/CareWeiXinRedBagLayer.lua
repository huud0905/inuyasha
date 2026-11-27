--[[
文件名:CareWeiXinRedBagLayer
文件描述:关注微信红包和微信活动
创建人:ydl
创建时间:2016.10.9
]]

local CareWeiXinRedBagLayer = class("CareWeiXinRedBagLayer", function()
return ui.newScene("CareWeiXinRedBagLayer")
end)

--全局枚举
local WeiXinRedBag = {
eGuanZhu = 1,
eAcitivity = 2,
}


function CareWeiXinRedBagLayer:ctor(onCloseCallback)
    self.mBkgLayer = require("Common.CommonBgLayer").new({
    bgSprite = "wxhb_2.jpg",
    useBgAsParent = true,
    title = "",
    showPlayerAttrs = {ResourcetypeSub.eDiamond, ResourcetypeSub.eGold},
    returnAction=function()
    if onCloseCallback then
        onCloseCallback()
    else
    game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
end
end})
self:addChild(self.mBkgLayer)
self.mBgSprite = self.mBkgLayer:getBackgroundSprite()
self.mBgSize = self.mBgSprite:getContentSize()
self:requestWeiXinGuanZhu()
self:createUI()

end

function CareWeiXinRedBagLayer:createUI()
    --添加顶部
    local titleBg = ccui.Scale9Sprite:create("c_233.png")
    titleBg:setPreferredSize(cc.size(900,50))
    titleBg:setPosition(cc.p(self.mBgSize.width / 2, self.mBgSize.height - 25))
    self.mBgSprite:addChild(titleBg, 0)

    local titleLabel = ui.newLabel{
    text = TR("微信活动"),
    size = 30,
    color = ColorList.ccGold,
    }

    titleLabel:setPosition(cc.p(self.mBgSize.width / 2, self.mBgSize.height - 25))
    self.mBgSprite:addChild(titleLabel)

    --添加右侧人物背景
    local leftPng = ui.newSprite("wxhb_3.png")
    leftPng:setPosition(cc.p(self.mBgSize.width - 150,self.mBgSize.height / 2 - 25))
    self.mBgSprite:addChild(leftPng)



    self.mCurrentType = 1
    local posList = {
    [1] = {
    type = 1,
    bgPng = "wxhb_18.png",
    pos = cc.p(85,535),
    image1 = "wxhb_15.png",
    image2 = "wxhb_12.png"
    },
    [2] = {
    type = 2,
    bgPng = "wxhb_18.png",
    pos = cc.p(195,535),
    image1 = "wxhb_13.png",
    image2 = "wxhb_14.png"
    },

    }
    self.mBtnList = {}
    for i,v in ipairs(posList) do
        --按钮背景
        local btnBg = ui.newSprite(v.bgPng)
        btnBg:setPosition(v.pos)
        self.mBgSprite:addChild(btnBg)

        --添加按钮
        local tmpData = posList[i]
        local btn = ui.newButton({
        normalImage = v.image1,
        lightedImage = v.image2,
        position = v.pos,
        clickAction = function()
        self:setBtnType(tmpData.type)
        if i == 1 then
            self:requestWeiXinGuanZhu()
            self:createGuanZhuUI()
        else
        self:requestWeiXinActivity()
        self:createWeiXinActivityUI()
    end
end,
})
btn.type = v.type
table.insert(self.mBtnList,btn)
self.mBgSprite:addChild(btn)
end
--添加容器
self.mWidgetContainer = ccui.Widget:create()
self.mWidgetContainer:setAnchorPoint(cc.p(0, 0))
self.mWidgetContainer:setPosition(cc.p(0, 0))
self.mBgSprite:addChild(self.mWidgetContainer)

--设置默认的点击关注礼包
self:setBtnType(1)
self:createGuanZhuUI()

end

--设置按钮类型
function CareWeiXinRedBagLayer:setBtnType(type)
    self.mCurrentType = type
    for k,v in pairs(self.mBtnList) do
        v:setHighlighted(false)
    end
    if self.mCurrentType == type then
        for k,v in pairs(self.mBtnList) do
            if v.type == self.mCurrentType then
                v:setHighlighted(true)
            end
        end
        return
    end
    for k,v in pairs(self.mBtnList) do
        v:setHighlighted(v.type == self.mCurrentType)
    end
end

--关注红包
function CareWeiXinRedBagLayer:createGuanZhuUI()
    if self.mWidgetContainer then
        self.mWidgetContainer:removeAllChildren()
        local label1 = ui.newLabel{
        text = TR("关注官方微信号领取"),
        size = 30,
        color = ColorList.ccGold,
        needOutLine = true,
        needShadow = true,

        }
        label1:setPosition(395,515)
        self.mWidgetContainer:addChild(label1)
        local titlePng = ui.newSprite("wxhb_16.png")
        titlePng:setPosition(700,454)
        self.mWidgetContainer:addChild(titlePng)
        --创建文本的背景
        local fontBg = ui.newSprite("wxhb_1.png")
        fontBg:setPosition(cc.p(self.mBgSize.width / 2 - 60, self.mBgSize.height / 2 - 75))
        self.mWidgetContainer:addChild(fontBg)
        local label3 = ui.newLabel{
        text = TR("  打开微信-点击右上“+”号添加朋友，查找公众号-输入官方微信号：\n“qycsy520”关注后，输入“微信礼包”即可获得激活码,在游戏的精彩\n  活动-礼品兑换中输入激活码即可获得下列奖励\n  关注官方微博，更多超值礼包大奖等你来拿！"),
        size = 26,
        color = ColorList.ccGold,
        needOutLine = true,
        needShadow = true,
        }
        label3:setPosition(cc.p(505,300))
        self.mWidgetContainer:addChild(label3)
        --创建奖励
        self.mlistView = ccui.ListView:create()
        self.mlistView:setContentSize(cc.size(self.mBgSize.width * 0.5, 120))
        self.mlistView:setPosition(cc.p(210, 100))
        self.mlistView:setDirection(ccui.ScrollViewDir.horizontal)
        self.mlistView:setTouchEnabled(true)
        self.mlistView:setBounceEnabled(true)
        self.mWidgetContainer:addChild(self.mlistView)
    end
end

function CareWeiXinRedBagLayer:refreshListView()
    if self.mlistView then
        self.mlistView:removeAllItems()
    end
    if self.mReceiveInfo then
        if self.mReceiveInfo.Reward then
            local reward = AnalysisStrResList(self.mReceiveInfo.Reward)
            if reward and #reward > 0 then
                for i = 1, #reward do
                    local cellSize = cc.size(140, 120)
                    local cell = ccui.Layout:create()
                    cell:setContentSize(cellSize)
                    local rewardIcon =  createCardNode({resourceTypeSub = reward[i].resourcetypeSub, modelId =reward[i].modelId,num = reward[i].count, cardShowAttrs = {CardShowAttr.eBorder,CardShowAttr.eNum,CardShowAttr.eName}, isTouch = true})
                    if #reward == 1 then
                        rewardIcon:setPosition(cc.p(cellSize.width * 2, cellSize.height * 0.61))
                    elseif #reward == 2 then
                    rewardIcon:setPosition(cc.p(cellSize.width * 1.6, cellSize.height * 0.61))
                else
                rewardIcon:setPosition(cc.p(cellSize.width * 0.5, cellSize.height * 0.61))
            end
            cell:addChild(rewardIcon)
            if self.mlistView then
                self.mlistView:pushBackCustomItem(cell)
            end
        end
    end
end
end
end

--微信活动
function CareWeiXinRedBagLayer:createWeiXinActivityUI()
    if self.mWidgetContainer then
        self.mWidgetContainer:removeAllChildren()
        self.mTitle = ui.newLabel{
        text = TR("每周活动名称"),
        size = 28,
        color = ColorList.ccGold,
        needOutLine = true,
        needShadow = true,
        dimensions = cc.size(530,0),
        align = ui.TEXT_ALIGN_CENTER
        }
        self.mTitle:setAnchorPoint(cc.p(0.5,1))
        self.mTitle:setPosition(cc.p(self.mBgSize.width / 2 + 50,550))
        self.mWidgetContainer:addChild(self.mTitle,1)

        -- --微信活动奖励
        -- local label1 = ui.newLabel{
        -- 	text = TR("微信活动奖励"),
        -- 	size = 30,
        --    	color = ColorList.ccGold,
        -- 	needOutLine = true,
        -- 	needShadow = true,
        -- }
        -- label1:setPosition(100,420)
        -- self.mWidgetContainer:addChild(label1)

        -- local rewardDec = ui.newLabel{
        -- 	text = TR("1、每周微信神秘礼包奖励\n2、参与微信活动赢周边\n3、更有机会赢取超级游戏\n大礼包"),
        -- 	size = 24,
        -- 	color = ColorList.ccGold,
        -- 	needOutLine = true,
        -- 	needShadow = true,
        -- }
        -- rewardDec:setPosition(15,330)
        -- rewardDec:setAnchorPoint(cc.p(0,0.5))
        -- self.mWidgetContainer:addChild(rewardDec)

        local label4 = ui.newLabel{
        text = TR("活动时间:"),
        size = 24,
        color = ColorList.ccGold,
        needOutLine = true,
        needShadow = true,
        }
        label4:setAnchorPoint(cc.p(0,0.5))
        label4:setPosition(10,440)
        self.mWidgetContainer:addChild(label4)

        --活动时间
        self.mTimeLabel = ui.newLabel{
        text = "",
        size = 22,
        color = ColorList.ccWhite,
        needOutLine = true,
        needShadow = true,
        }
        self.mTimeLabel:setAnchorPoint(cc.p(0,0.5))
        self.mTimeLabel:setPosition(10,405)
        self.mWidgetContainer:addChild(self.mTimeLabel)

        local label5 =  ui.newLabel{
        text = TR("活动奖励:"),
        size = 24,
        color = ColorList.ccGold,
        needOutLine = true,
        needShadow = true,
        }
        label5:setAnchorPoint(cc.p(0,0.5))
        label5:setPosition(10,370)
        self.mWidgetContainer:addChild(label5)



        --活动图片背景
        local acitivityBg = ccui.Scale9Sprite:create("wxhb_4.png")
        acitivityBg:setPreferredSize(cc.size(523, 350))
        acitivityBg:setPosition(cc.p(self.mBgSize.width / 2 + 50, self.mBgSize.height / 2 ))
        self.mWidgetContainer:addChild(acitivityBg)

        --创建图片滑动的pageView
        self:createlistView(cc.size(523,350),self.mWidgetContainer)

        --添加左右的箭头
        -- 创建左箭头
        local leftSprite = cc.Sprite:create("c_59.png")
        leftSprite:setPosition(cc.p(370,330))
        leftSprite:setScale(0.7)
        self.mWidgetContainer:addChild(leftSprite)

        -- 创建右箭头
        local rightSprite = cc.Sprite:create("c_29.png")
        rightSprite:setPosition(cc.p(870,330))
        rightSprite:setScale(0.7)
        self.mWidgetContainer:addChild(rightSprite)

        --添加参与按钮
        self.mJoinBtn = ui.newButton({
        normalImage = "c_77.png",
        position =cc.p(self.mBgSize.width / 2 + 50, 100),
        text = TR("点击参与"),
        })
        self.mWidgetContainer:addChild(self.mJoinBtn)

        local labelInfo1 = ui.newLabel({
        text = TR("详情请关注《犬夜叉》官方微信号：“qycsy520”"),
        size = 24,
        color = ColorList.ccGold,
        needOutLine = true,
        needShadow = true,
        })
        labelInfo1:setPosition(cc.p(self.mBgSize.width / 2 + 50, 50))
        self.mWidgetContainer:addChild(labelInfo1)
    end

end

function CareWeiXinRedBagLayer:createlistView(size,parent)
    -- self.mActivityPngList = {"wxhb_22.png","wxhb_23.png","wxhb_24.png"}
    self.mActivityPngList = {"wxhb_22.png"}
    local function getCnt()
    local cnt = 0
    for i,v in ipairs(self.mActivityPngList) do
        cnt = cnt + 1
    end
    return cnt
end
local sliderView = require("Common.SliderTableView").new({
width = size.width,
height = size.height,
isVertical = false,
selectIndex = 0,
selItemOnMiddle = true,
itemCountOfSlider = function(sliderView)
return getCnt()
end,
itemSizeOfSlider = function(sliderView)
return 520, 350
end,
sliderItemAtIndex = function(sliderView, itemNode, index, isSelected)
-- 创建活动图片
self:createActivityPng(itemNode, index)
end,
selectItemChanged = function(sliderView, selectIndex)
-- Todo
end
})
sliderView:setPosition(cc.p(self.mBgSize.width / 2 + 50, self.mBgSize.height / 2))
parent:addChild(sliderView)

end

function CareWeiXinRedBagLayer:createActivityPng(parent, index)
    local pic = ui.newSprite(self.mActivityPngList[index + 1])
    pic:setPosition(cc.p(520 / 2, 350 / 2))
    parent:addChild(pic)
end

--刷新相关的页面
function CareWeiXinRedBagLayer:refreshView()
    if self.mAcivityConfig then
        local function clickFunc(...)
        IPlatform:getInstance():openUrl(self.mAcivityConfig.Url or "")
    end
    if self.mJoinBtn then
        self.mJoinBtn:setClickAction(clickFunc)
    end
    --刷新标题
    self.mTitle:setString(string.format(TR("%s"),self.mAcivityConfig.Title or ""))
    --刷新活动时间
    self.mTimeLabel:setString(string.format(TR("%s"),self.mAcivityConfig.DateRange or ""))
    local str = nil
    if self.mAcivityConfig.Reward then
        local strArray = splitStrBySep(self.mAcivityConfig.Reward,"\n")
        dump(#strArray)
        local labelHeight = 0
        for i,v in ipairs(strArray) do
            --活动奖励
            local rewardLabel = ui.newLabel{
            text = v,
            size =22,
            color = ColorList.ccWhite,
            needOutLine = true,
            needShadow = true,
            dimensions = cc.size(340,0)
            }
            rewardLabel:setAnchorPoint(cc.p(0,1))
            rewardLabel:setPosition(10,340 - labelHeight)
            self.mWidgetContainer:addChild(rewardLabel)
            labelHeight = labelHeight + rewardLabel:getContentSize().height
        end
    end
end
end

--网络相关
--请求微信关注信息
function CareWeiXinRedBagLayer:requestWeiXinGuanZhu()
    LoadingWait:begin(self)
    HttpRequest("WeChat", "GetInfo", {}, function(result)
    LoadingWait:ends()
    if result and result.Status == 0 then
        self.mReceiveInfo = result.Value
        dump(self.mReceiveInfo)
        self:refreshListView()
    end
end)
end

--请求微信活动接口
function CareWeiXinRedBagLayer:requestWeiXinActivity()
    LoadingWait:begin(self)
    HttpRequest("ShareInvite", "GetWeChatActivityConfig", {}, function(result)
    LoadingWait:ends()
    if result and result.Status == 0 then
        self.mAcivityConfig = result.Value.WeChatActivityConfig
        dump(self.mAcivityConfig)
        self:refreshView()
    end
end)
end

return CareWeiXinRedBagLayer
