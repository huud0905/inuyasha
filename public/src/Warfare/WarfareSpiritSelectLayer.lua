--[[
文件名：WarfareSpiritSelectLayer .lua
描述：选择战灵
创建人：yuechunlin
创建时间：2016.08.23
-- ]]

local WarfareSpiritSelectLayer = class("WarfareSpiritSelectLayer ", function()
return CCLayerExtend.extend(require("Common.ModalColorLayer").new({
bgImage = "c_64.png",
closeBtnImage = "c_15.png",
title = TR("选择灵珠")
}))
end)

function WarfareSpiritSelectLayer:ctor(pargrams)
    self.mCurSpiritId = pargrams.curId or EMPTY_ENTITY_ID
    self.mSpiritList = pargrams.spiritList or {}
    self.mCallback = pargrams.callback
    self.mIsHoldComBatSpirit = false

    self.mSize = self.mBgSprite:getContentSize()

    local checkBox = ccui.CheckBox:create()
    checkBox:loadTextureBackGround("c_48.png")
    checkBox:loadTextureBackGroundSelected("c_48.png")
    checkBox:loadTextureFrontCross("c_47.png")
    checkBox:setPosition(cc.p(100,515))
    checkBox:setScale(0.8)
    self.mBgSprite:addChild(checkBox)
    checkBox:addEventListener(function ( pSender,eventType )
    self.mIsHoldComBatSpirit = (eventType == ccui.CheckBoxEventType.selected and true or false)
    self._reload_listview_data()
end)

local desLabel = ui.newLabel({
text = TR("隐藏已镶嵌的灵珠"),
color = ColorList.ccBlack,
size = 24,
})
desLabel:setAnchorPoint(cc.p(0,0.5))
desLabel:setPosition(cc.p(130,515))
self.mBgSprite:addChild(desLabel)

self:createList()
end

function WarfareSpiritSelectLayer:createList()
    local tempListView = ccui.ListView:create()
    tempListView:setContentSize(cc.size(520,440))
    tempListView:setPosition(cc.p(68, 40))
    tempListView:setDirection(ccui.ScrollViewDir.vertical)
    tempListView:setTouchEnabled(true)
    tempListView:setBounceEnabled(true)
    self.mBgSprite:addChild(tempListView)

    local formationInfo = NetworkResData:getFormationInfo().SlotInfos

    local function cellForListView( data,config )
    local layout = ccui.Layout:create()
    layout:setBackGroundImage("c_42.png")
    layout:setBackGroundImageScale9Enabled(true)
    layout:setContentSize(cc.size(520,100))

    local cardNode = createCardNode({
    resourceTypeSub = ResourcetypeSub.eWarfareSpirit,
    modelId = data.ModelId,
    num = 0,
    cardShowAttrs = {CardShowAttr.eBorder},
    isTouch = true,
    })
    cardNode:setScale(0.8)
    cardNode:setPosition(cc.p(50,50))
    layout:addChild(cardNode)

    local _,color = colorLV2Text(config.colorLV)
    local nameLabel = ui.newLabel({
    text = string.format("{%s}%s",color,config.name),
    size = 24,
    needOutLine = true,
    })
    nameLabel:setAnchorPoint(cc.p(0,0.5))
    nameLabel:setPosition(cc.p(120,70))
    layout:addChild(nameLabel)

    local initAttr = AnalysisStrAttrList(config.initialAttr)
    local addAttr = AnalysisStrAttrList(config.addAttr)
    -- 计算当前等级一共增加了多少属性值
    local attrValue = initAttr[1].value + data.Lv * addAttr[1].value
    local attrLabel = ui.newLabel({
    text = string.format("%s:%d",FightattrName[initAttr[1].fightattr],attrValue),
    color = ColorList.ccBlack,
    size = 22,
    })
    attrLabel:setAnchorPoint(cc.p(0,0.5))
    attrLabel:setPosition(cc.p(120,30))
    layout:addChild(attrLabel)

    local HeroModelId = table.foreach(formationInfo,function ( k,v )
    return table.foreach(v.Warfarespirit,function ( j,o )
    if o.Id == data.Id then
        return v.HeroModelId
    end
end)
end)

if IdIsValid(HeroModelId) then
    local heroConfig = HeroModel.items[HeroModelId]
    local heroNameLabel = ui.newLabel({
    text = string.format("%s%s%s",heroConfig.name,ColorList.green,TR("装备")),
    color = GetColorByColorLv(heroConfig.quality,1,true),
    size = 20,
    needOutLine = true,
    })
    heroNameLabel:setPosition(cc.p(400,75))
    layout:addChild(heroNameLabel)

    if self.mIsHoldComBatSpirit then
        return
    end
end

local selectBtn = ui.newButton({
normalImage = "c_8.png",
text = (self.mCurSpiritId == data.Id) and TR("卸载") or TR("选择"),
clickAction = function ( ... )
if self.mCallback then
    self.mCallback(data.Id,self.mCurSpiritId ~= data.Id)
end
self:removeFromParent()
end
})
selectBtn:setScale(0.8)
selectBtn:setPosition(cc.p(400,35))
layout:addChild(selectBtn)
return layout
end

local emptyHintSprite
local function reloadData( ... )
tempListView:removeAllItems()
for k,v in pairs(self.mSpiritList) do
    local mid = tonumber(v.ModelId or v.WarfarespiritModelId)
    local config = mid and WarfarespiritModel.items[mid]
    if config then
        v.ModelId = mid
        local item = cellForListView(v,config)
        if not tolua.isnull(item) then
            tempListView:pushBackCustomItem(item)
        end
    end
end

if table.nums(self.mSpiritList) <= 0 then
    if tolua.isnull(emptyHintSprite) then
        emptyHintSprite =  ui.createLabelWithBg{
        bgFilename  = "c_136.png",
        labelStr    = TR("暂无灵珠可以选择,分解结界卷轴可以获得灵珠!"),
        fontSize    = 32,
        fontName    = _FONT_DEFAULT,
        needOutLine = true,
        offsetY     = -30,
        offset      = 300,
        }
        emptyHintSprite:setScale(0.8)
        emptyHintSprite:setPosition(cc.p(self.mBgSize.width / 2, 350))
        self.mBgSprite:addChild(emptyHintSprite)
    end
else
if not tolua.isnull(emptyHintSprite) then
    emptyHintSprite:removeFromParent()
end
end
end
self._reload_listview_data = reloadData
self._reload_listview_data()
end

return WarfareSpiritSelectLayer

