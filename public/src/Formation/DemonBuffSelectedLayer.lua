--[[
    文件名：DemonBuffSelectedLayer.lua
	描述：选择妖化Buff
	创建人：yuechunlin
	创建时间：2017.6.16
-- ]]

local DemonBuffSelectedLayer = class("DemonBuffSelectedLayer", function ( ... )
	local layer = require("Common.ModalColorLayer").new({
        bgImage         = "c_43.png",
        bgSize          = cc.size(482, 515),
        title           = TR("选择妖化特效"),
    })
    layer.mActuallySize = needScale9List["c_43.png"].originalSize
    layer.mTitleLabel:setPosition(cc.p(layer.mActuallySize.width * 0.5, layer.mActuallySize.height * 0.91))
    layer.mCloseButton:setPosition(cc.p(layer.mActuallySize.width * 0.9, layer.mActuallySize.height * 0.92))
    
    return layer
end)

function DemonBuffSelectedLayer:ctor( heroInfo, callback )
	self.mHero = heroInfo
	self.mCallBack = callback

	-- 最大可选buff数量
	self.mMaxSelecetedCnt = 0
	local tempValueLv = (HeroModel.items[self.mHero.HeroModelId] and HeroModel.items[self.mHero.HeroModelId].valueLv) or 15
	local safeDemonLv = math.min(20, math.max(0, tonumber(self.mHero.DemonLv) or 0))
	local demonMap = DemonModel and DemonModel.items and (DemonModel.items[tempValueLv] or DemonModel.items[15])
	local demonCfg = demonMap and (demonMap[safeDemonLv] or demonMap[20] or demonMap[0])
	self.mMaxSelecetedCnt = (demonCfg and demonCfg.selectableBuffNum) or 0

	-- 改学员可以选择的buff列表
	self.mBuffList = {}
	local tempBuffModel = DemonBuffModel and DemonBuffModel.items and DemonBuffModel.items[self.mHero.HeroModelId]
	if tempBuffModel then
		for k, v in pairs(tempBuffModel) do
			if k <= safeDemonLv then
				table.insert(self.mBuffList, v)
			end
		end
	end

	-- 已经选择的列表
	self.mPickList = {}
    local rawBuff = self.mHero.DemonBuff
    local buffStr = ""
    if type(rawBuff) == "table" then
        local parts = {}
        for _, v in ipairs(rawBuff) do
            if v ~= nil and tostring(v) ~= "" then table.insert(parts, tostring(v)) end
        end
        buffStr = table.concat(parts, ",")
    elseif type(rawBuff) == "string" then
        buffStr = rawBuff
    end
    if buffStr ~= "" then
        local list = string.split(buffStr, ",")
        for k, v in ipairs(list) do
            local num = tonumber(v)
            if num then
                self.mPickList[num] = 1
            end
        end
    end
    dump(self.mPickList, "self.mPickList")

	local listViewSize = cc.size(self.mBgSize.width * 0.95, 380)
    self.cellSize = cc.size(listViewSize.width, 80)

    self.mListView = ccui.ListView:create()
    self.mListView:setDirection(ccui.ScrollViewDir.vertical)
    self.mListView:setBounceEnabled(true)
    self.mListView:setItemsMargin(5)
    self.mListView:setContentSize(listViewSize)
    self.mListView:setPosition(cc.p((self.mActuallySize.width - listViewSize.width) / 2, 95))
    self.mBgSprite:addChild(self.mListView)

    self:loadListView()

    local tempBtn = ui.newButton({
    	normalImage = "c_8.png",
    	text 		= TR("确 定"),
    	clickAction = function ( ... )
    		local tempList = {}
    		for k, v in pairs(self.mPickList) do
    			table.insert(tempList, k)
    		end

            if #tempList ~= self.mMaxSelecetedCnt then
                ui.showFlashView({text = string.format(TR("必须要选择%d个妖化特效哦！"), self.mMaxSelecetedCnt)})
                return
            end

    		local _ = self.mCallBack and self.mCallBack(tempList)
    		self:removeFromParent()
    	end
    })
    tempBtn:setPosition(cc.p(self.mActuallySize.width / 2, 65))
    self.mBgSprite:addChild(tempBtn)
end

function DemonBuffSelectedLayer:loadListView( )
    local function cellForListView( data )
        local tempLayout = ccui.Layout:create()
        tempLayout:setContentSize(self.cellSize)

        local tempSprite = ui.newScale9Sprite("c_42.png")
        tempSprite:setContentSize(cc.size(self.cellSize.width, self.cellSize.height))
        tempSprite:setPosition(cc.p(self.cellSize.width / 2, self.cellSize.height / 2))
        tempLayout:addChild(tempSprite)

        local tempLabel = ui.newLabel({
        	text 		= data.buffDes,
        	font 		= _FONT_PANGWA,
        	needOutLine = true,
        	size 		= 20,
        	dimensions  = cc.size(self.cellSize.width * 0.7, self.cellSize.height * 0.9),
        })
        tempLabel:setPosition(cc.p(self.cellSize.width * 0.4, self.cellSize.height * 0.5))
        tempLayout:addChild(tempLabel)

        local tempCheckBtn = ui.newButton({
            normalImage = self.mPickList[data.buffID] and "c_78.png" or "c_8.png",
            size        = cc.size(116, 59),
            scale       = 0.8,
            text        = self.mPickList[data.buffID] and TR("卸 下") or TR("装 备"),
            clickAction = function ( pSender )
                if self.mPickList[data.buffID] then
                    pSender:loadTextureNormal("c_8.png")
                    pSender:setTitleText(TR("装 备"))
                	
                	self.mPickList[data.buffID] = nil
                else
                	if table.nums(self.mPickList) >= self.mMaxSelecetedCnt then
                		ui.showFlashView({text = string.format(TR("最多只能装备%d个妖化特效哦！"), self.mMaxSelecetedCnt)})
                		return
                	end

                    pSender:loadTextureNormal("c_78.png")
                    pSender:setTitleText(TR("卸 下"))
                	
                	self.mPickList[data.buffID] = 1
                end
            end
        })
        tempCheckBtn:setPosition(cc.p(self.cellSize.width - 60, self.cellSize.height * 0.5))
        tempLayout:addChild(tempCheckBtn)

        return tempLayout
    end

    if #self.mBuffList > 0 then
        for i, v in ipairs(self.mBuffList) do
        	local tempItem = cellForListView(v)
        	self.mListView:pushBackCustomItem(tempItem)
        end
    else
        local emptyHintSprite =  ui.createLabelWithBg{
            bgFilename  = "c_136.png",
            labelStr    = TR("快去妖化获得妖化特效吧!"),
            fontSize    = 32,
            fontName    = _FONT_PANGWA,
            needOutLine = true,
            offsetY     = -30,
            offset      = 300,
        }
        emptyHintSprite:setPosition(cc.p(self.mBgSize.width / 2, self.mBgSize.height / 2))
        emptyHintSprite:setScale(0.7)
        self.mBgSprite:addChild(emptyHintSprite)
    end
end

return DemonBuffSelectedLayer