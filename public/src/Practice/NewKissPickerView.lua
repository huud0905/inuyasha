--[[
    文件名：NewKissPickerView
	描述：替换老虎机
	创建人：yuechunlin
	创建时间：2017.04.05
--]]

local KissCount = 6

local NewKissPickerView = class("NewKissPickerView", function ( ... )
	return cc.Node:create()
end)

function NewKissPickerView:ctor( args )
	self.mLastKissCount = args.lastKissCount or 0
    self.mNextKissCount = args.nextKissCount or 0
    self.mActionEndCall = args.callback or nil
    self.mEffectEndCall = args.callback2 or nil
    self.mTurnNum 		= args.turnNumList or nil

    self.mSpriteList = {}
    for i = 1, KissCount do
    	local tempSprite = ui.newSprite("xyzy_8.png")
    	tempSprite:setPosition(cc.p(60 + (i - 1) * 117, 60))
    	tempSprite:setOpacity(150)
    	self:addChild(tempSprite)

    	table.insert(self.mSpriteList, tempSprite)
    end
end

function NewKissPickerView:setNextKissCount( count )
	self.mLastKissCount = self.mNextKissCount
	self.mNextKissCount = count
end

function NewKissPickerView:setCallBack(callback)
    self.mActionEndCall = callback
end

function NewKissPickerView:start( ... )
	self.mEmptyLayer = require("Common.EmptyLayer").new()
    display.getRunningScene():addChild(self.mEmptyLayer)

    self:startEffect()
end

function NewKissPickerView:startEffect( ... )
	local totalCount = KissCount - self.mLastKissCount
	local actionDoCount = 0

	local tempOrder = 1
	for i = self.mLastKissCount + 1, KissCount do
		local tempSprite = self.mSpriteList[i]
		tempSprite:runAction(cc.Sequence:create(cc.DelayTime:create(0.15 * tempOrder)
			, cc.CallFunc:create(function ( ... )
				local tempEffect = ui.newEffect({
        		    parent 		= tempSprite,
        		    effectName 	= "effect_ui_xunyuzhiyuan",
        		    animation 	= "gaung",
        		    position 	= cc.p(tempSprite:getContentSize().width / 2 , tempSprite:getContentSize().height / 2),
        		    endRelease 	= true,
        		})
        		actionDoCount = actionDoCount + 1
			end)))
        tempOrder = tempOrder + 1
	end

	schedule(self, function ( ... )
		if actionDoCount == totalCount then
			self:stopAllActions()
			self:startAction()
		end
	end, 0)
end

function NewKissPickerView:startAction( ... )
	local function createShakeAction( callback )
		local digress = 20
    	local rotateLeft = cc.RotateTo:create(0.05, -digress)
    	local rotateRight = cc.RotateTo:create(0.05, digress)
    	
    	return cc.Sequence:create(rotateLeft
    		, rotateRight
    		, rotateLeft
    		, rotateRight
    		, rotateLeft
    		, cc.RotateTo:create(0.05, 0)
    		, cc.CallFunc:create(callback))
	end

	local totalCount = self.mNextKissCount - self.mLastKissCount
	local actionDoCount = 0

	for i = self.mLastKissCount + 1, self.mNextKissCount do
		local tempSprite = self.mSpriteList[i]
		tempSprite:runAction(cc.FadeIn:create(0.15))
		tempSprite:runAction(createShakeAction(function ( ... )
			local tempEffect = ui.newEffect({
        	    parent 		= tempSprite,
        	    effectName 	= "effect_ui_xunyuzhiyuan",
        	    animation 	= "gaung",
        	    position 	= cc.p(tempSprite:getContentSize().width / 2 , tempSprite:getContentSize().height / 2),
        	    endRelease 	= true,
        	    completeListener = function ( ... )
        	  		ui.newEffect({
        	    		parent 		= tempSprite,
        	    		effectName 	= "effect_ui_xunyuzhiyuan",
        	    		animation 	= "xunhuan",
        	    		position 	= cc.p(tempSprite:getContentSize().width / 2 , tempSprite:getContentSize().height / 2),
        	    		loop 		= true,
        	    		endRelease 	= false,
        			})
        			actionDoCount = actionDoCount + 1
        	    end
        	})
		end))
	end

	schedule(self, function ( ... )
		if actionDoCount == totalCount then
			self:stopAllActions()

			local _ = self.mActionEndCall and self.mActionEndCall()
			local _ = self.mEffectEndCall and self.mEffectEndCall()

			if not tolua.isnull(self.mEmptyLayer) then
				self.mEmptyLayer:removeFromParent()
			end
		end
	end, 0)
end

function NewKissPickerView:reSetKiss( ... )
	for i, v in ipairs(self.mSpriteList) do
		v:setOpacity(150)
		v:removeAllChildren()
	end

	self.mLastKissCount = 0
	self.mNextKissCount = 0
end

return NewKissPickerView