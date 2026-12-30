--[[
    文件名：TimeSpikeLayer.lua
    描述： 限时秒杀界面
    创建人：yejiyun
    创建时间：2016.5.13
-- ]]

local TimeSpikeLayer = class("TimeSpikeLayer", function(params)
	local layer 
    layer = require("Common.ModalColorLayer").new({
        bgImage = "xshd_78.png",     
        closeBtnImage = "c_15.png",
        closeBtnPos = cc.p(890, 400),      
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

function TimeSpikeLayer:ctor(params)
	--界面数据
	self.mEndTime = 0  	--结束时间
	self.mGoodsData = {} 	--奖励物品
	self.mNeedLv = 10 --cấp cần có
	self.mClaimed = false --đã nhận chưa

	self.mReturnCallFunc = params and params.returnCallback  --回调函数
 	--创建界面
 	self:createUI()
end

function TimeSpikeLayer:onExit()

end

function TimeSpikeLayer:onEnterTransitionFinish()
	if not self.mOnEnterTransitionFinished then
        self.mOnEnterTransitionFinished = true
        --请求消息
        self:requestInfo()
    end
end

function TimeSpikeLayer:createUI()
	--重置背景图位置
	self.mBgSprite:setPosition(Adapter.AutoPos(530, 385))
	--消息来以后创建的控件的容器
	self.mWidgetContainer = ccui.Widget:create()
	self.mWidgetContainer:setAnchorPoint(cc.p(0, 0))
	self.mWidgetContainer:setPosition(cc.p(0, 0))
	self.mBgSprite:addChild(self.mWidgetContainer)
end

--创建物品列表
function TimeSpikeLayer:createGoodsScrollView(viewSize)
	local goodsScrollView = ccui.ScrollView:create()
	goodsScrollView:setDirection(ccui.ScrollViewDir.horizontal)
	goodsScrollView:setBounceEnabled(true)
	goodsScrollView:setTouchEnabled(true)
	goodsScrollView:setContentSize(viewSize)
	goodsScrollView:setAnchorPoint(cc.p(0.5, 0.5))
	goodsScrollView:setPosition(cc.p(560, 210))
	return goodsScrollView
end

--创建所有物品
function TimeSpikeLayer:createGoods(viewSize)
	local cardSize = cc.size(92, 92)
	local layoutSize = cc.size(140, viewSize.height)
	for i = 1, #self.mGoodsData do
		if self.mGoodsData[i] then 
			local cardNode = self:creatGoodsItem(self.mGoodsData[(i) ], {CardShowAttr.eBorder, CardShowAttr.eNum, CardShowAttr.eName})
			local layout = self:createLayout(layoutSize)
			local posX = (layoutSize.width - cardSize.width) / 2 
			local posY = (layoutSize.height - cardSize.height + 20) / 2 
			cardNode:setPosition(cc.p(posX, posY))
			layout:addChild(cardNode)
			local offset = math.max(0, (viewSize.width - #self.mGoodsData * layoutSize.width) / 2) -- ít món thì căn giữa
			layout:setPosition(cc.p(offset + layoutSize.width * (i - 1), 0))
			self.mGoodsScrollView:addChild(layout)
		end
	end
	local innerWidth = (#self.mGoodsData) * layoutSize.width
	self.mGoodsScrollView:setInnerContainerSize(cc.size(math.max(innerWidth, viewSize.width), viewSize.height))
end

--一个物品的容器
function TimeSpikeLayer:createLayout(layoutSize)
	local layout = ccui.Layout:create()
	layout:setContentSize(layoutSize)
	layout:setAnchorPoint(cc.p(0, 0))
	return layout
end

--创建一个物品
function TimeSpikeLayer:creatGoodsItem(data, showAttr)
	local cardNode = createCardNode({
        resourceTypeSub = data.resourcetypeSub,
        modelId = data.modelId,
        num = data.count,
        isTouch = true,
        cardShowAttrs = showAttr
    })
	cardNode:setAnchorPoint(cc.p(0, 0))
	return cardNode
end

--Quà, cấp cần có và đã nhận chưa: lấy đúng từ máy chủ
function TimeSpikeLayer:loadData(value)
	self.mGoodsData = AnalysisStrResList(value.Rewards or "") or {}
	self.mNeedLv = tonumber(value.TriggerLv) or 10
	self.mClaimed = tonumber(value.Claimed) == 1
end

--刷新界面
function TimeSpikeLayer:refreshView()
	--清空组件
	self.mWidgetContainer:removeAllChildren()

	--Nút nhận quà
	local enough = NetworkResData:getPlayerInfo().Lv >= self.mNeedLv
	self.mBuyBtn = ui.newButton({
        normalImage = (enough or self.mClaimed) and "c_7.png" or "c_77.png",
        text = self.mClaimed and "Đã Nhận" or (enough and "Nhận" or string.format("Cần Cấp %d", self.mNeedLv)),
        fontSize = 25,
        textColor = ColorList.ccBtnText,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        position = cc.p(560, 80),
        clickAction = function()
            self:onBtnBuy()
        end,
    })
	self.mWidgetContainer:addChild(self.mBuyBtn)

	--剩余时间
    self.mLeftTimeLable = ui.newLabel{
        text = "{FBFE00}",
        size = 22,
        needOutLine = true,
        align = ui.TEXT_ALIGN_CENTER,
        color = ColorList.ccGold,
        font = _FONT_DEFAULT,
    }
    self.mLeftTimeLable:setPosition(cc.p(560, 312))
    local strLeftTime = string.format("%s%s%s", TR("剩余时间:"), ColorList.green, formatTime(self.mEndTime - NetworkResData:getCurrentTime()))
    self.mLeftTimeLable:setString(strLeftTime)
    self.mWidgetContainer:addChild(self.mLeftTimeLable)
   
    -- Tiêu đề Khuyến Mãi đã có sẵn trong hình nền

    local ruleLabel = ui.newLabel{
        text = string.format("Quà tặng miễn phí từ cấp %d, mỗi nhân vật nhận một lần", self.mNeedLv),
        size = 20,
        needOutLine = true,
        color = ColorList.ccGold,
        font = _FONT_DEFAULT,
    }
    ruleLabel:setPosition(cc.p(560, 284))
    self.mWidgetContainer:addChild(ruleLabel)

	--物品列表
	self.mGoodsScrollView = self:createGoodsScrollView(cc.size(490, 140))
	self.mWidgetContainer:addChild(self.mGoodsScrollView)
	self:createGoods(self.mGoodsScrollView:getContentSize())
   
end

--Bấm nhận quà
function TimeSpikeLayer:onBtnBuy()
	if self.mClaimed then
		ui.showFlashView({text = "Bạn đã nhận quà này rồi"})
	elseif NetworkResData:getPlayerInfo().Lv < self.mNeedLv then
		ui.showFlashView({text = string.format("Cần đạt cấp %d để nhận quà", self.mNeedLv)})
	else
		self:requestBuy()
	end
end

--请求消息
function TimeSpikeLayer:requestInfo()
    LoadingWait:begin(self)
	HttpRequest("Timespike", "GetInfo", {}, function(result)
        LoadingWait:ends()
        self:responseInfo(result)
    end)
end

--请求消息回复
function TimeSpikeLayer:responseInfo(result)
	if result and result.Status == 0 then 
		self.mEndTime = tonumber(result.Value.EndDate)
		if self.mEndTime - NetworkResData:getCurrentTime() > 0 then 
	   	 	self:loadData(result.Value)
			self:refreshView()
			if self.mLeftTimeLable then 
		        schedule(self.mLeftTimeLable, function()
		      		if self.mLeftTimeLable then 
		      			if self.mEndTime - NetworkResData:getCurrentTime() <= 0 then 
		           	 		if self.mReturnCallFunc then 
			        			self.mReturnCallFunc(self)
			        		else
			     				self:removeFromParent()
			        		end
		        		else
    		        		local strLeftTime = string.format("%s%s%s", TR("剩余时间:"), ColorList.green, formatTime(math.round(self.mEndTime - NetworkResData:getCurrentTime())))
                            self.mLeftTimeLable:setString(strLeftTime)
		        		end
		        	end
		        end, 1)
		    end
	    else
			if self.mReturnCallFunc then 
        		self.mReturnCallFunc(self)
	        else
	     		self:removeFromParent()
	        end
	    end
	end
end

--请求购买
function TimeSpikeLayer:requestBuy()
    LoadingWait:begin(self)
	HttpRequest("Timespike", "ReceivedReward", {}, function(result)
        LoadingWait:ends()
        self:responseBuy(result)
    end)
end

--请求购买回复
function TimeSpikeLayer:responseBuy(result)
    if result and result.Status == 0 then
        result.Value.BaseGetGameResourceList = result.Value.BaseGetGameResourceList or {{}}
        if table.nums(result.Value.BaseGetGameResourceList[1] or {}) > 0 then
            ShowRewardGoods(result.Value.BaseGetGameResourceList)
     	end
     	self:requestInfo() -- tải lại để nút chuyển thành Đã Nhận
    end
end

return TimeSpikeLayer
