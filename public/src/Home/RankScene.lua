--[[
    文件名: RankScene.lua
    描述：排行榜页面
    创建人：yuechunlin
    创建时间：2016.04.15
-- ]]
local TabView = require("Common.TabView")

local RankType = {
	eFAPRank 		 = 1,
	eLvRank 		 = 2,
	eCrossServerRank = 3,
	eGeneralsRank 	 = 4,
	eRedBag			 = 5,
}

local selfData = {
	[RankType.eFAPRank] 		= 0,
	[RankType.eCrossServerRank] = 0,
	[RankType.eLvRank] 			= 0,
	[RankType.eGeneralsRank] 	= 0,
	[RankType.eRedBag]			= 0,
}

local RankScene = class("RankScene", function( params )
    return ui.newScene("RankScene")
end)

function RankScene:ctor( params )
	self.mRankType = 0

	self:clearData()
	self:createBg()
	self:createRankListView()

	self:createTabView()
end

function RankScene:clearData( ... )
	-- 清空数据
	selfData[RankType.eFAPRank] 		= 0
	selfData[RankType.eCrossServerRank] = 0
	selfData[RankType.eLvRank] 			= 0
	selfData[RankType.eGeneralsRank] 	= 0
	selfData[RankType.eRedBag]			= 0
end

function RankScene:createBg()
	-- 创建背景图
	local noodRoot = require("Common.CommonBgLayer").new({
        bgSprite 		= "phb_7.jpg",
        closeFile 		= "c_22.png",
        bgSize 			= cc.size(1136,640),
        returnAction 	= function()
            game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
        end 
    })
    self:addChild(noodRoot)
    self.mNodeRoot = noodRoot.mBgSprite
end

function RankScene:createTabView( ... )
	-- 按钮背景图
	local tempSprite = ui.newSprite("phb_6.png")
	tempSprite:setAnchorPoint(cc.p(0,0.5))
	tempSprite:setPosition(cc.p(0,590))
	self.mNodeRoot:addChild(tempSprite)

	local tabList = {
		{
			text 	= TR("战力 "),
			tag  	= RankType.eFAPRank,
			module  = ModuleSub.eFapBoard,
		},
		{
			text 	= TR("等级 "),
			tag  	= RankType.eLvRank,
			module 	= ModuleSub.eLvBoard,
		},
		{
			text 	= TR("武将 "),
			tag  	= RankType.eGeneralsRank,
			module 	= ModuleSub.eHeroFapBoard,
		},
		{
			text 	= TR("跨服 "),
			tag  	= RankType.eCrossServerRank,
			module  = ModuleSub.ePVPInter,
		}, 
		{
			text 	= TR("红包 "),
			tag  	= RankType.eRedBag,
			module  = ModuleSub.eRedBagBoard,
		}
	}

	for i,v in ipairs(tabList) do
		if not NetworkResData:moduleIsOpenInServer(v.module) then
			table.remove(tabList,i)
		else
			local ret,retTab = NetworkResData:modulePlayerIsOpen(v.module)
			if not ret then
				table.remove(tabList,i)
			end
		end
	end

	local tabListNode = TabView.new({
		normalImage   	= "dwdh_14.png",
        selectedImage 	= "dwdh_14.png",
        disabledImage 	= "dwdh_14.png",
        normalColor   	= cc.c3b(248,248,135),
        selectedColor 	= ColorList.ccWhite,
        disabledColor 	= ColorList.ccWhite,
        titlePosRateX 	= 0.52,
        titlePosRateY 	= 0.5,
        default 	  	= 1,
        tabList       	= tabList,
        tabMargin     	= 20,
        fontSize      	= 24,             
        tabPosition   	= TabView.eTop,
        tabAlign      	= TabView.eLeft,  
        cellSize      	= cc.size(0,0), 
		changedHandler 	= function ( tag,index )
			if self.mRankType == tag then
				return
			end

			self.mRankType = tag
			self:refreshRank(tag)
 		end
	})
	tabListNode:setPosition(cc.p(20,5))
	tempSprite:addChild(tabListNode)
end

function RankScene:refreshRank( type )
	local function refreshZan( ... )
		if self.mRankType == RankType.eRedBag or self.mRankType == RankType.eCrossServerRank then
			self.mOpreateBtn[1]:setVisible(false)
		else
			self.mOpreateBtn[1]:setVisible(true)
		end
	end

	if not self.mEllipseLayer then
		self:requestRankInfo(type,function ( data )
			self:createSkeletonListView()
			if not tolua.isnull(self.mListView) then
				self.mListView._reload_data(data)
			end
			refreshZan()
		end)
	elseif self.mEllipseLayer and self.mListView then
		local callback = function ( data )
			self.mEllipseLayer:reloadLayer()
			self.mListView._reload_data(data)
		end

		if selfData[type] ~= 0 then
			callback(selfData[self.mRankType])
		else
			self:requestRankInfo(type,callback)
		end
		refreshZan()
	end
end

function RankScene:createSkeletonListView( ... )
	-- 创建前三名的信息显示
	local tempSprite = ccui.ImageView:create("phb_6.png")
	tempSprite:getVirtualRenderer():setScale(300 / 568,120 / 61)
	tempSprite:getVirtualRenderer():setOpacity(200)
	tempSprite:setPosition(cc.p(380,68))
	tempSprite:setAnchorPoint(cc.p(0.5,0.5))
	self.mNodeRoot:addChild(tempSprite,5)

	-- 玩家名字
	local nameLab = ui.newLabel({
		text 		= "",
		font 		= _FONT_PANGWA,
		size 		= 25,
		needOutLine = true,
	})
	nameLab:setPosition(cc.p(284,75))
	tempSprite:addChild(nameLab)

	-- 玩家服务器 或者 公会
	local serverOrGuildLab = ui.newLabel({
		text 		= "",
		size 		= 25,
		needOutLine = true,
	})
	serverOrGuildLab:setPosition(cc.p(284,35))
	tempSprite:addChild(serverOrGuildLab)

	-- 战斗
	local FAPLab = ui.newLabel({
		text 		= "",
		size 		= 25,
		needOutLine = true,
	})
	FAPLab:setPosition(cc.p(284,0))
	tempSprite:addChild(FAPLab)

	local goodBgSprite = ccui.ImageView:create("phb_6.png")
	goodBgSprite:getVirtualRenderer():setScale(0.5)
	goodBgSprite:setAnchorPoint(cc.p(0.25,0))
	goodBgSprite:setPosition(cc.p(0,500))
	self.mNodeRoot:addChild(goodBgSprite)

	local goodSprite = ui.newSprite("phb_9.png")
	goodSprite:setPosition(180,30)
	goodBgSprite:addChild(goodSprite)

	local goodTimesLab = ui.newLabel({
		text  		= "0",
		color 		= ColorList.ccWhite,
		font 		= _FONT_PANGWA,
		--needOutLine = true,
		size 		= 24,
	})
	goodTimesLab:setPosition(cc.p(220,30))
	goodBgSprite:addChild(goodTimesLab)

	self._update_zan_times = function ( )
		goodTimesLab:setString(":"..tostring(selfData[self.mRankType][self.mSelectIndex].PraiseNum))
	end

	-- 刷新不同玩家信息
	local function refreshPlayerInfo( data )
		if not data then
			tempSprite:setVisible(false)
			goodBgSprite:setVisible(false)
			return
		else
			tempSprite:setVisible(true)
			if self.mRankType == RankType.eCrossServerRank or self.mRankType == RankType.eRedBag then
				goodBgSprite:setVisible(false)
			else
				goodBgSprite:setVisible(true)
			end
		end
		nameLab:setString(string.format("%d %s",data.Lv or data.LV,data.Name or data.PlayerName))

		-- 处理是否显示公会或者服务器
		if self.mRankType ~= RankType.eRedBag then
			serverOrGuildLab:setString(data.ServerName or data.Zone or "")
		else
			serverOrGuildLab:setString(string.len(data.GuildName) > 0 and data.GuildName or TR("暂无公会"))
		end

		if self.mRankType == RankType.eRedBag then
			FAPLab:setString(string.gsub(TR("已发红包:%d"), "%%d", NumberToBigUnit(data.TotalFund or 0)))
		else
			-- 显示战力
			FAPLab:setString(string.format(TR("战力:%s"), NumberToBigUnit(data.FAP or 0)))
		end
		goodTimesLab:setString(":"..tostring(data.PraiseNum or "0"))
	end

	-- 创建Ellipse 列表,默认选中第一名
	self.mSelectIndex = 1
	self.mEllipseLayer = require("Common.EllipseLayer3DX").new({
        longAxias 			= 350,
        shortAxias 			= 200,
        fixAngle 			= 100,
        totalItemNum 		= 3,
        unlockItemNum 		= 3,
        selectIndex 		= 1,
        itemContentCallback = function(parent, index)
        	local tempData = selfData[self.mRankType][index]

        	local rankSprite = {[1] = "phb_1.png",[2] = "phb_2.png",[3] = "phb_3.png"}
        	local tempSprite = ui.newSprite(rankSprite[index])
   			tempSprite:setPosition(cc.p(10,330))
   			parent:addChild(tempSprite,5)
			
			if tempData then
				local heroModel = HeroModel.items[tempData.HeadImageId]
    			local figureName = heroModel.largePic
    			if heroModel.specialType == 255 and tempData.FashionModelId then -- 主角
    			    fashionModel = FashionModel.items[tempData.FashionModelId]
    			    if fashionModel then
    			        figureName = fashionModel.actionPic
    			    end
    			end

   				local figure = figure.createFigure({
   					figureName  = figureName,
   					parent 		= parent,
   					zorder 		= 5,
   					position 	= cc.p(0,120),
   					scale 		= 0.5
   				})
   			else
   				local remindLab = ui.newLabel({
   					text 		= TR("虚位以待"),
					font 		= _FONT_PANGWA,
					size 		= 30,
					needOutLine = true,
   				})
   				remindLab:setPosition(cc.p(0,200))
   				parent:addChild(remindLab)
   			end
	
   			tempSprite = ui.newSprite("bz_1.png")
   			tempSprite:setPosition(cc.p(0,120))
   			tempSprite:setScale(0.9)
   			tempSprite:setName("mark")
   			parent:addChild(tempSprite)
    	end,
    	alignCallback = function ( index,item )
    		local markSprite = item:getChildByName("mark")
    		if not tolua.isnull(markSprite) then
    			markSprite:setTexture("phb_5.png")
    			markSprite:setScale(0.6)
    		end

    		if self.mEllipseLayer and index ~= self.mSelectIndex then
    			local item = self.mEllipseLayer:getItemNode(self.mSelectIndex)
    			markSprite = item:getChildByName("mark")
    			if not tolua.isnull(markSprite) then
    				markSprite:setTexture("bz_1.png")
    				markSprite:setScale(0.9)
    			end
    		end
    		self.mSelectIndex = index
    		refreshPlayerInfo(selfData[self.mRankType][index])
    	end,
    })
    self.mEllipseLayer:setAnchorPoint(cc.p(0,0))
    self.mEllipseLayer:setPosition(cc.p(380,10))
	
	-- 创建事件监听
	local eventLayout = ccui.Layout:create()
	eventLayout:setContentSize(cc.size(760,450))
	eventLayout:setPosition(cc.p(0,80))
	eventLayout:setTouchEnabled(true)
	self.mNodeRoot:addChild(eventLayout)

	-- 将旋转节点添加到事件layout 
	eventLayout:addChild(self.mEllipseLayer)
	
	-- 添加事件监听
	eventLayout:addTouchEventListener(function ( pSender,event )
		-- body
		local start = pSender:getTouchBeganPosition()
		if ccui.TouchEventType.began == event then
			
		elseif ccui.TouchEventType.moved == event then
			local pos = pSender:getTouchMovePosition() 
			if pos.x - start.x > 0 then 
				self.mEllipseLayer:setRadiansOffset(-1) 
            elseif pos.x - start.x < 0 then 
            	self.mEllipseLayer:setRadiansOffset(1) 
            end
		elseif ccui.TouchEventType.ended == event or ccui.TouchEventType.canceled == event then
			local pos = pSender:getTouchEndPosition()
            if pos.x - start.x > 100 then 
            	self.mEllipseLayer:moveToPreviousItem() 
            elseif pos.x - start.x < -100 then 
            	self.mEllipseLayer:moveToNextItem()
            else
            	self.mEllipseLayer:alignTheLayer(true)
            end
		end
	end)

	-- 创建点赞和阵容按钮
	local btnTable = {
		{
			normalImage = "phb_8.png",
           	position 	= cc.p(580,75),
           	clickAction = function()
           		if not selfData[self.mRankType] or not selfData[self.mRankType][self.mSelectIndex] then
           			ui.showFlashView({parent = self,text = TR("当前没有可以点赞的玩家哦!")})
           			return
           		end

           		if self.mRankType == RankType.eCrossServerRank then
           			ui.showFlashView({parent = self,text = TR("跨服排行不能点赞哦!")})
           			return
           		end

           		if self.mRankType == RankType.eRedBag then
           			ui.showFlashView({parent = self,text = TR("红包排行不能点赞哦!")})
           			return
           		end

           		if selfData[self.mRankType].IsPraise then
					ui.showFlashView({parent = self,text = TR("你今天已经点过赞了!")})
           			return
           		end

                self:requestMakeZan(self.mRankType,self.mSelectIndex)
            end
		},
		{
			normalImage = "phb_4.png",
           	position 	= cc.p(765,520),
           	clickAction = function()
           		if not selfData[self.mRankType][self.mSelectIndex] then
           			return
           		end
                self:requestFormation(self.mRankType,self.mSelectIndex)
            end
		}
	}

	-- 把按钮保存下
	self.mOpreateBtn = {}

	for i,v in ipairs(btnTable) do
		local tempBtn = ui.newButton(v)
		self.mNodeRoot:addChild(tempBtn)

		table.insert(self.mOpreateBtn,tempBtn)
	end
end

function RankScene:createRankListView( ... )
	-- body
	local listViewSize = cc.size(325,560)
	local cellSize = cc.size(listViewSize.width,125)

	self.mListView = ccui.ListView:create()
    self.mListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mListView:setBounceEnabled(true)
    self.mListView:setContentSize(listViewSize)
    self.mListView:setPosition(cc.p(810, 20))
   	self.mNodeRoot:addChild(self.mListView)

	local function cellForListView( data,index,rank)
		local layout = ccui.Layout:create()
		layout:setContentSize(cc.size(listViewSize.width,cellSize.height))
		layout:setTouchEnabled(false)

		-- 玩家名字
		local tempLab = ui.newLabel({
			text = string.format("%d %s",data.Lv or data.LV,data.Name or data.PlayerName),
			size = 26,
			font = _FONT_PANGWA,
		})
		tempLab:setName("name")
		tempLab:setAnchorPoint(cc.p(0,0.5))
		tempLab:setPosition(cc.p(90,3 * cellSize.height / 4))
		layout:addChild(tempLab)

		local str = ""
		if self.mRankType == RankType.eRedBag then
			str = string.format(TR("已发红包:%d"),data.TotalFund)
		else
			str = string.format(TR("战力:%d"),data.FAP)
		end

		-- 战斗力
		tempLab = ui.newLabel({
			text 		= str,
			size 		= 24,
			font 		= _FONT_PANGWA,
		})
		tempLab:setName("fap")
		tempLab:setAnchorPoint(cc.p(0,0.5))
		tempLab:setPosition(cc.p(90,2 * cellSize.height / 4))
		layout:addChild(tempLab)

		-- 服务器
		local serverName = (data.ServerName or data.Zone) or ""
		if string.len(serverName) == 0 then
			serverName = NetworkResData:getServerInfo().ServerName
		end

		str = ""
		if self.mRankType == RankType.eRedBag then
			str = string.format(TR("公会:%s"),data.GuildName)
		else
			str = string.format(TR("服务器:%s"),serverName)
		end

		tempLab = ui.newLabel({
			text = str,
			size = 24,
			font = _FONT_PANGWA,
		})
		tempLab:setName("server")
		tempLab:setAnchorPoint(cc.p(0,0.5))
		tempLab:setPosition(cc.p(90,cellSize.height / 4))
		layout:addChild(tempLab)

		-- 排名
		tempLab = ui.newLabel({
			text 		= rank,
			size 		= 40,
			color 		= ColorList.ccGold,
			font 		= _FONT_PANGWA,
			needOutLine = true,
		})
		tempLab:setName("rank")
		tempLab:setAnchorPoint(cc.p(0,0.5))
		tempLab:setPosition(cc.p(30,cellSize.height / 2))
		layout:addChild(tempLab)

		local tempSprite = ui.newScale9Sprite("c_19.png")
		tempSprite:setContentSize(cellSize.width * 0.8,5)
		tempSprite:setPosition(cc.p(cellSize.width / 2,3))
		layout:addChild(tempSprite)

		return layout
	end

	local function cellToRefresh( item,data,index,rank)
		local tempLab = item:getChildByName("name")
		if not tolua.isnull(tempLab) then
			tempLab:setString(string.format("%d %s",data.Lv or data.LV,data.Name or data.PlayerName))
		end

		tempLab = item:getChildByName("fap")
		if not tolua.isnull(tempLab) then
			local str = ""
			if self.mRankType == RankType.eRedBag then
				str = string.format(TR("已发红包:%d"),data.TotalFund)
			else
				str = string.format(TR("战力:%d"),data.FAP or 0)
			end
			tempLab:setString(str)
		end

		tempLab = item:getChildByName("server")
		if not tolua.isnull(tempLab) then
			local serverName = (data.ServerName or data.Zone) or ""
			if string.len(serverName) == 0 then
				serverName = NetworkResData:getServerInfo().ServerName
			end

			local str = ""
			if self.mRankType == RankType.eRedBag then
				str = string.format(TR("公会:%s"),data.GuildName)
			else
				str = string.format(TR("服务器:%s"),serverName)
			end
			tempLab:setString(str)
		end

		tempLab = item:getChildByName("rank")
		if not tolua.isnull(tempLab) then
			tempLab:setString(rank)
		end
	end

	local unUsedItem = {}
	local function reloadData( data )
		local itemCount = table.nums(self.mListView:getItems())
		local needItem = table.nums(data) - 3

		if itemCount > needItem then
			for i = itemCount - 1,(needItem - 1 < 0 and 0 or needItem -1 ),-1 do
				local item = self.mListView:getItem(i)
				item:retain()
				table.insert(unUsedItem,item)
				self.mListView:removeItem(i)
			end
		end

		if needItem > 0 then
			if not tolua.isnull(emptyHintSprite) then
				emptyHintSprite:setVisible(false)
			end

			for i,v in ipairs(data) do
				if i > 3 then
					local item = self.mListView:getItem(i - 4)
					if tolua.isnull(item) then
						if table.nums(unUsedItem) > 0 then
							item = unUsedItem[1]
							table.remove(unUsedItem,1)
							cellToRefresh(item,v,i,v.Rank or i)
							self.mListView:pushBackCustomItem(item)
							item:release()
						else
							item = cellForListView(v,i,v.Rank or i)
							self.mListView:pushBackCustomItem(item)
						end
					else
						cellToRefresh(item,v,i,v.Rank or i )
						item:setVisible(true)
					end
				end
			end
			self.mListView:jumpToTop()
		else
			if tolua.isnull(emptyHintSprite) then
				emptyHintSprite 	= ui.createLabelWithBg{
        		    bgFilename  	= "c_136.png",
        		    labelStr    	= TR("暂无排行"),
        		    fontSize    	= 40,
        		    fontName    	= _FONT_PANGWA,
        		    needOutLine 	= true,
        		    offsetY     	= -30,
        		    offset      	= 300,
        		}
        		emptyHintSprite:setScale(0.6)
        		emptyHintSprite:setPosition((830 + listViewSize.width / 2 ),350)
        		self.mNodeRoot:addChild(emptyHintSprite)
        	else
        		emptyHintSprite:setVisible(true)
        	end
		end
	end
	self.mListView._reload_data = reloadData
end

-- 请求排行版数据
function RankScene:requestRankInfo( type ,callback )
	LoadingWait:begin(self)
	if type == RankType.eCrossServerRank then
		self:requestCrossServerRank(callback)
	elseif type == RankType.eRedBag then
		self:requestRedBagRank(callback)
	else
    	HttpRequest("LeaderBoard", "RankList", {type}, function(retVal)
    	    LoadingWait:ends()
    	    if retVal.Status and retVal.Status == 0 then
    	    	selfData[type] = retVal.Value.RankList
    	    	selfData[type].IsPraise = retVal.Value.IsPraise
    	    	callback(retVal.Value.RankList)
    	    end
    	end)
    end
end

function RankScene:requestCrossServerRank( callback )
    HttpRequest("PVPinter", "GetPVPInterTopRank", { 0 }, function(retVal)
        LoadingWait:ends()
        if retVal and retVal.Status == 0 then
            selfData[RankType.eCrossServerRank] = retVal.Value.PVPinterTopRank or {}
            callback(retVal.Value.PVPinterTopRank)
        end
    end)
end

-- 红包排行
function RankScene:requestRedBagRank( callback )
	HttpRequest("RedBag", "GetRankList", { }, function(retVal)
        LoadingWait:ends()
        if retVal and retVal.Status == 0 then
            selfData[RankType.eRedBag] = retVal.Value or {}
            callback(retVal.Value)
        end
    end)
end

-- 请求阵容信息
function RankScene:requestFormation( type,rank )
	local ModuleName = "LeaderBoard"
	local MethodName = "Formation"

	if type == RankType.eCrossServerRank then
		ModuleName = "PVPinter" MethodName = "GetSlotFormations"
	elseif type == RankType.eRedBag then
		ModuleName = "Slot" MethodName = "SlotFormations"
	end

	local data = {}
	if type == RankType.eCrossServerRank then
		data[1] = selfData[type][rank].Id
	elseif type == RankType.eRedBag then
		data[1] = selfData[type][rank].PlayerId
	else
		data[1] = type
		data[2] = rank
	end

	LoadingWait:begin(self)
    HttpRequest(ModuleName, MethodName, data,function(retVal)
        LoadingWait:ends()
        if retVal and retVal.Status == 0 then
        	if retVal.Value.Vip then
        		retVal.Value.Formation.PlayerInfo.Vip = retVal.Value.Vip
        	end

            local tempLayer = require("Formation.PlayerFormationLayer").new({
                isMyself 		= false,
				combatPet 		= retVal.Value.Formation and retVal.Value.Formation.CombatPet or retVal.Value.CombatPet,
                formationInfo 	= retVal.Value.Formation or retVal.Value,             
                playerLv 		= retVal.Value.Formation and retVal.Value.Formation.PlayerInfo.Lv or retVal.Value.PlayerInfo.Lv,                      
            })
            self:addChild(tempLayer,10)
            tempLayer:setPosition(cc.p(0, 0))
        end
    end)
end

-- 请求点赞
function RankScene:requestMakeZan( type,rank )
	LoadingWait:begin(self)
    HttpRequest("LeaderBoard", "Praise", {type,rank}, function(retVal)
        LoadingWait:ends()
        if retVal.Status and retVal.Status == 0 then
        	ShowRewardGoods(retVal.Value.BaseGetGameResourceList)

        	selfData[self.mRankType][self.mSelectIndex].PraiseNum = selfData[self.mRankType][self.mSelectIndex].PraiseNum + 1
        	selfData[self.mRankType].IsPraise = true
        	self._update_zan_times()
        end
    end)
end

return RankScene