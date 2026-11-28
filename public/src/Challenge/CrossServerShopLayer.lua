--[[
文件名：CrossServerShopLayer .lua
描述：跨服战商店兑换页面
创建人：黄涛
创建时间：2016.03.22
-- ]]

local CrossServerShopLayer = class("CrossServerShopLayer ", function()
return CCLayerExtend.extend(require("Common.ModalColorLayer").new({
--        color4B = cc.c4b(0, 0, 0, 180),
bgImage = "c_64.png",
closeBtnImage = "c_15.png",
title = TR("兑换")
}))
end)

function CrossServerShopLayer:ctor(pargrams)
    self.mLevel = pargrams and pargrams.level or 21     --由于表结构问题，定死21为青铜等级
    self.mMedal = pargrams and pargrams.medal or NetworkResData:getGoodsCountByModelId(16050062)

    self.mSize = self.mBgSprite:getContentSize()

    --当前境界
    local currentLevel = ui.newLabel({
    text = string.format(TR("{000000}当前境界: {6c0101}%s"), PvpinterLvRelation.items[self.mLevel].name),
    size = 24,
    color = ColorList.ccLabelText
    })
    currentLevel:setPosition(cc.p(80, 510))
    currentLevel:setAnchorPoint(cc.p(0,0))
    self.mBgSprite:addChild(currentLevel)

    --当前排位勋章

    self.mCurrentMedal = ui.newLabel({
    text = string.format(TR("{000000}排位勋章:{db_50062.png}{6c0101}%d"), self.mMedal),
    size = 24,
    color = ColorList.ccLabelText
    })
    self.mCurrentMedal:setPosition(cc.p(320, 510))
    self.mCurrentMedal:setAnchorPoint(cc.p(0,0))
    self.mBgSprite:addChild(self.mCurrentMedal)

    self:requestInfor()

end
function CrossServerShopLayer:createList()
    local tempListView = ccui.ListView:create()
    tempListView:setContentSize(cc.size(530, 450))
    tempListView:setPosition(cc.p(50, 50))
    tempListView:setDirection(ccui.ScrollViewDir.vertical)
    tempListView:setTouchEnabled(true)
    tempListView:setBounceEnabled(true)
    self.mBgSprite:addChild(tempListView)

    local goodTemple = GoodsModel.items

    for i, v in ipairs(PvpinterShopModel.items) do
        local cellSize = cc.size(520, 130)
        local cell = ccui.Layout:create()
        cell:setContentSize(cellSize)

        local bgSprite = cc.Sprite:create("kfpw_26.png")
        bgSprite:setPosition(cc.p(cellSize.width *0.52, cellSize.height * 0.5))
        cell:addChild(bgSprite)

        tempListView:pushBackCustomItem(cell)

        local tempData = splitStrBySep(v.outResource, ",")
        local useData = splitStrBySep(v.useResource, ",")

        local resType = tonumber(tempData[1]) or 0
        local resModelId = tonumber(tempData[2]) or 0
        local goods = goodTemple[resModelId]
            or (HeroModel and HeroModel.items and HeroModel.items[resModelId])
            or (EquipModel and EquipModel.items and EquipModel.items[resModelId])
            or (TreasureModel and TreasureModel.items and TreasureModel.items[resModelId])
            or (TreasureDebrisModel and TreasureDebrisModel.items and TreasureDebrisModel.items[resModelId])
            or (HeroDebrisModel and HeroDebrisModel.items and HeroDebrisModel.items[resModelId])
        local itemName = (goods and goods.name)
            or (Utility and Utility.getGoodsName and Utility.getGoodsName(resType, resModelId))
            or (ResourcetypeSubName and ResourcetypeSubName[resType])
            or (resType == 1128 and "Đá Cảm Ngộ")
            or TR("Vật phẩm")
        local itemQuality = (goods and goods.quality) or 5

        --头像
        local card = createCardNode({resourceTypeSub = resType, modelId = resModelId, num = tonumber(tempData[3]) or 1, cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum}, isTouch = true})
        bgSprite:addChild(card)
        card:setPosition(cc.p(60,65))

        --名字
        local namelabel = ui.newLabel({
        text = itemName,
        font = _FONT_PANGWA,
        size = 24,
        needOutLine = true
        })
        namelabel:setPosition(cc.p(120, 95))
        namelabel:setColor(GetColorByQuality(itemQuality, 1))
        namelabel:setAnchorPoint(cc.p(0, 0.5))
        bgSprite:addChild(namelabel)

        --需求
        local reqLv = tonumber(v.needPVPInteLv) or 1
        local reqLvCfg = PvpinterLvRelation.items[reqLv] or PvpinterLvRelation.items[1]
        local xuqiuLabel = ui.newLabel({
        text = TR("{000000}需求:")..(reqLvCfg and reqLvCfg.name or ""),
        font = _FONT_DEFAULT,
        size = 23,
        })
        xuqiuLabel:setPosition(cc.p(120, 60))
        xuqiuLabel:setAnchorPoint(cc.p(0, 0.5))
        bgSprite:addChild(xuqiuLabel)

        if (tonumber(self.mLevel) or 1) < reqLv then
            xuqiuLabel:setString(TR("{000000}需求:").."{ff0000}"..(reqLvCfg and reqLvCfg.name or ""))
        end

        --消耗
        local needlabel = ui.newLabel({
        text = string.format(TR("{000000}消耗:{db_50062.png} {750721}X%s"), useData[3]),
        font = _FONT_DEFAULT,
        size = 23,
        })
        needlabel:setPosition(cc.p(120, 25))
        needlabel:setAnchorPoint(cc.p(0, 0.5))
        bgSprite:addChild(needlabel)

        --按钮
        local button = ui.newButton(
        {
        normalImage =  "c_7.png",
        text = TR("兑换"),
        position = (cc.p(400, 60)),
        clickAction = function(button)
        HttpRequest("PVPinterShopinfo","BuyShop", {v.ID,1}, function(event)
        if event and event.Status == 0 then
            ShowRewardGoods(event.Value.BaseGetGameResourceList or {})
            self.mMedal = NetworkResData:getGoodsCountByModelId(16050062)
            self.mCurrentMedal:setString(string.format(TR("{000000}排位勋章:{db_50062.png}{6c0101}%d"), self.mMedal))
            if self.mMedal < tonumber(useData[3]) then
                button:setTouchEnabled(false)
                button:loadTextures("c_84.png", "c_84.png")
                bgSprite:setTexture(cc.Director:getInstance():getTextureCache():addImage("kfpw_27.png"))
            end
        end
    end)
end,
}
)
bgSprite:addChild(button)

--已购买信息
local isFull = false
for j,v2 in pairs(self.mShopInfor) do
    if v2.ShopId == v.ID then
        if v.maxTotalNum > 0 and  v2.TotalBuyCount >= v.maxTotalNum then
            isFull = true
        end
        break
    end
end
if (self.mMedal < tonumber(useData[3])) or (self.mLevel < v.needPVPInteLv) or isFull then
    button:setTouchEnabled(false)
    button:loadTextures("c_84.png", "c_84.png")
    bgSprite:setTexture(cc.Director:getInstance():getTextureCache():addImage("kfpw_27.png"))

    --购买达到上限的提示语
    if isFull then
        local tishilabel = ui.newLabel({
        text = TR("{ff0000}购买达到上限"),
        font = _FONT_DEFAULT,
        size = 22,
        })
        tishilabel:setPosition(cc.p(350, 30))
        bgSprite:addChild(tishilabel)
    end
end
end
end

--获取商店信息
function CrossServerShopLayer:requestInfor()
    LoadingWait:begin()
    HttpRequest("PVPinterShopinfo","ShopInfo", {nil}, function(event)
    LoadingWait:ends()
    if event and event.Status == 0 then
        self.mShopInfor = event.Value.BuyShopInfo
        self:createList()
    end
end)
end


return CrossServerShopLayer

