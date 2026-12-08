--[[
	文件名: GDM_SelectedChipUpLvLayer.lua
	描述: 选择飞行精灵的技能选择界面
	创建人: yuechunlin
	创建时间: 2017.4.12
--]]

local GDM_SelectedChipUpLvLayer = class("GDM_SelectedChipUpLvLayer", function ( ... )
	return require("Common.ModalColorLayer").new({
		color4B       = cc.c4b(0, 0, 0, 0),
        bgImage 	  = "c_43.png",
        closeBtnImage = "c_15.png",
        title 		  = TR("选择技能"),
        titleColor    = cc.c3b(246,217,8),
    })
end)

function GDM_SelectedChipUpLvLayer:ctor( chipInfo, callback )
	self.mChipInfo = chipInfo
    self.mCallBack = callback
    self.mChipModel = GoddomainChipModel.items[self.mChipInfo.ChipModelId]

    self.mCurrBaseExp = GoddomainChipExpModel.items[self.mChipInfo.ChipLv] and 
        GoddomainChipExpModel.items[self.mChipInfo.ChipLv].needExp * self.mChipModel.upUseR or 0
    local nextExpItem = GoddomainChipExpModel.items[self.mChipInfo.ChipLv + 1]
    self.mNextBaseExp = nextExpItem and (nextExpItem.needExp * self.mChipModel.upUseR) or self.mCurrBaseExp

    self.mChipList = NetworkResData:getChipInfo(true, true)
    table.sort(self.mChipList, function ( l, r )
        local lModel = GoddomainChipModel.items[l.ChipModelId]
        local rModel = GoddomainChipModel.items[r.ChipModelId]

        if lModel.quality == rModel.quality then
            return l.Lv > r.Lv
        else
            return lModel.quality > rModel.quality
        end
    end)

	self.mProgress = require("Common.ProgressBar").new({
        barImage    = "xyzy_17.png",
        bgImage     = "xyzy_16.png",
        currValue   = chipInfo.ChipExp - self.mCurrBaseExp,
        maxValue    = self.mNextBaseExp - self.mCurrBaseExp,
        barType     = ProgressBarType.eHorizontal,
        needLabel   = true,
        font        = _FONT_PANGWA,
        size        = 35,
        needOutline = true,
    })
    self.mProgress:setPosition(cc.p(self.mBgSize.width * 0.43, self.mBgSize.height * 0.7))
    self.mProgress:setScale(0.6)
    self.mBgSprite:addChild(self.mProgress)

    local tempSize = self.mProgress:getContentSize()
    local tempTable = {
        {
            text = string.format(TR("%d级"), self.mChipInfo.ChipLv),
            color = ColorList.ccGold,
            point = cc.p(self.mBgSize.width * 0.33, self.mBgSize.height * 0.75),
        },
        --{
        --    text = string.format(TR("%d"), self.mCurrBaseExp),
        --    color = ColorList.ccGold,
        --    point = cc.p(self.mBgSize.width * 0.43 - tempSize.width * 0.5 * 0.6 + 15, self.mBgSize.height * 0.7),
        --},
        {
            text = string.format(TR("%d级"), self.mChipInfo.ChipLv + 1),
            color = ColorList.ccGreen,
            point = cc.p(self.mBgSize.width * 0.53, self.mBgSize.height * 0.75),
        },
        --{
        --    text = string.format(TR("%d"), self.mNextBaseExp),
        --    color = ColorList.ccGreen,
        --    point = cc.p(self.mBgSize.width * 0.43 + tempSize.width * 0.5 * 0.6 - 20, self.mBgSize.height * 0.7),
        --}
    }
    for i, v in ipairs(tempTable) do
        local tempLabel = ui.newLabel({
            text        = v.text,
            font        = _FONT_PANGWA,
            needOutLine = true,
            color       = v.color,
            size        = 20,
        })
        tempLabel:setPosition(v.point)
        self.mBgSprite:addChild(tempLabel)
    end

    for j = 1, 2 do
        local arrowSprite = ui.newSprite("c_29.png")
        arrowSprite:setPosition(cc.p(self.mBgSize.width * 0.43 + (j - 1.5) * 20 , self.mBgSize.height * 0.75))
        arrowSprite:setScale(0.6, 0.4)
        self.mBgSprite:addChild(arrowSprite)
    end

    local sureBtn = ui.newButton({
        normalImage = "c_8.png",
        scale       = 0.8,
        text        = TR("确 定"),
        clickAction = function ( ... )
            local ret = {}
            for i, v in ipairs(self.mChipList) do
                if v.IsSelected ~= nil and v.IsSelected == true then
                    table.insert(ret, v.ChipId)
                end
            end

            local tempStr = #ret > 0 and cjson.encode(ret) or ""
            local _ = self.mCallBack and self.mCallBack(tempStr)
            self:removeFromParent()
        end
    })
    sureBtn:setPosition(cc.p(self.mBgSize.width - 100, self.mBgSize.height * 0.72))
    self.mBgSprite:addChild(sureBtn)

    self:createPageView()
end

function GDM_SelectedChipUpLvLayer:diffChipWillGetExp( diffVal )
    ui.showFlashView({
        parent      = self.mBgSprite,
        beginPos    = cc.p(self.mBgSize.width / 2, self.mBgSize.height * 0.7),
        image       = "",
        scale       = 1,
        text        = string.format(TR("经验%+d"), diffVal),
        textColor   = diffVal > 0 and ColorList.ccGreen or ColorList.ccRed,
        textSize    = 24,
        fontName    = _FONT_PANGWA,
        delayTime   = 0,
        duration    = 1,
        outlineColor = ColorList.ccOutline,
    })

    local currVal = self.mProgress:getCurrValue()
    self.mProgress:setCurrValue(currVal + diffVal)
end

function GDM_SelectedChipUpLvLayer:createPageView( ... )
    local rowCnt = 3
    local colCnt = 2
    local totalCnt = rowCnt * colCnt
    local pageCnt = math.ceil(#self.mChipList / 6)

    if #self.mChipList == 0 then
        local emptyHintSprite =  ui.createLabelWithBg{
            bgFilename  = "c_136.png",
            labelStr    = TR("暂无可以选择的技能"),
            fontSize    = 28,
            fontName    = _FONT_PANGWA,
            needOutLine = true,
            offsetY     = -30,
            offset      = 300,
        }
        emptyHintSprite:setScale(0.7)
        emptyHintSprite:setPosition(cc.p(self.mBgSize.width / 2, 230))
        self.mBgSprite:addChild(emptyHintSprite)
    end

    -- 创建分页内容的函数
    local createPageContext = function(parent, pageIdx)
        for row = 1, rowCnt do
            for col = 1, colCnt do
                local tempSize = parent:getContentSize()
                local tempPoint = cc.p((col - 1) * tempSize.width / colCnt, tempSize.height - tempSize.height / rowCnt * row)

                local tempData = self.mChipList[(pageIdx - 1) * totalCnt + (row - 1) * colCnt + col]
                if tempData then
                    local tempLayout = ccui.Layout:create()
                    tempLayout:setContentSize(cc.size(tempSize.width / colCnt, tempSize.height / rowCnt))
                    tempLayout:setPosition(tempPoint)
                    parent:addChild(tempLayout)

                    local tempCard = createCardNode({
                        resourceTypeSub = ResourcetypeSub.eChip,
                        modelId         = tempData.ChipModelId,
                        cardShowAttrs   = {CardShowAttr.eBorder, CardShowAttr.eChipType},
                        isTouch         = true,
                    })
                    tempCard:setScale(0.8)
                    tempCard:setPosition(cc.p(50, tempSize.height / rowCnt / 2))
                    tempLayout:addChild(tempCard)

                    local tempModel = GoddomainChipModel.items[tempData.ChipModelId]
                    local tempLabel = ui.newLabel({
                        text        = string.format("%d %s", tempData.Lv, tempModel.name),
                        color       = GetColorByQuality(tempModel.quality, 1),
                        font        = _FONT_PANGWA,
                        needOutLine = true,
                        outlineColor = cc.c3b(100, 100, 100),
                        size        = 20,
                    })
                    tempLabel:setAnchorPoint(cc.p(0, 0.5))
                    tempLabel:setPosition(cc.p(90, tempSize.height / rowCnt * 0.7))
                    tempLayout:addChild(tempLabel)

                    tempLabel = ui.newLabel({
                        text        = string.format(TR("经验:#00FF00%d"), tempData.ChipExp + tempModel.baseExp),
                        font        = _FONT_PANGWA,
                        size        = 20,
                        needOutLine = true,
                    })
                    tempLabel:setAnchorPoint(cc.p(0, 0.5))
                    tempLabel:setPosition(cc.p(90, tempSize.height / rowCnt * 0.3))
                    tempLayout:addChild(tempLabel)

                    tempData.IsSelected = tempData.IsSelected or false
                    local checkBox = ui.newCheckBox{
                        normalImage     = "c_48.png",
                        selectedImage   = "c_47.png",
                        crossNormal     = "c_47.png",
                        tapHandler      = function ( pSender, event )
                            tempData.IsSelected = not tempData.IsSelected
                            local diffVal = (tempData.IsSelected == true and 1 or -1) * (tempData.ChipExp + tempModel.baseExp)

                            local currVal = self.mProgress:getCurrValue()
                            if currVal >= self.mNextBaseExp - self.mCurrBaseExp and diffVal > 0 then
                                ui.showFlashView({text = TR("你当前选中的已经足够升到下一级了哦")})

                                tempData.IsSelected = not tempData.IsSelected
                                pSender:setSelected(false)
                                return
                            end
                            self:diffChipWillGetExp(diffVal)
                        end
                    }
                    checkBox:setScale(0.6)
                    checkBox:setPosition(cc.p(tempSize.width / colCnt - 20, tempSize.height / rowCnt * 0.32))
                    tempLayout:addChild(checkBox)

                    local _ = (tempData.IsSelected == true and checkBox:setSelected(true))
                end
            end
        end
    end

    local pageView = require("Common.PageView").new{
        pageSize       = cc.size(self.mBgSize.width - 110, 270),
        pageCount      = pageCnt,
        cellHandler    = createPageContext,
    }
    pageView:setPosition(50, 80)
    self.mBgSprite:addChild(pageView)
end

return GDM_SelectedChipUpLvLayer