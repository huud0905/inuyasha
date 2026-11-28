--[[
文件名：CrossServerRewardLayer .lua
描述：跨服战兑换页面
创建人：黄涛
创建时间：2016.03.22
-- ]]

local CrossServerRewardLayer = class("CrossServerRewardLayer ", function()
return CCLayerExtend.extend(require("Common.ModalColorLayer").new({
bgImage = "c_139.png",
closeBtnImage = "c_15.png",
title = TR("奖励")
}))
end)

function CrossServerRewardLayer:ctor(pargrams)
    self.mLevel = pargrams and pargrams.level or 21     --由于表结构问题，定死21为青铜等级

    self.mSize = self.mBgSprite:getContentSize()

    --标题
    local title = cc.Sprite:create("c_20.png")
    self.mBgSprite:addChild(title)
    title:setPosition(cc.p(self.mSize.width * 0.5, self.mSize.height * 0.92))

    local mountain = cc.Sprite:create("c_72.png")
    mountain:setPosition(cc.p(self.mBgSprite:getContentSize().width / 2, self.mBgSprite:getContentSize().height * 0.95))
    self.mBgSprite:addChild(mountain)

    local currentLevel = ui.newLabel({
    text = string.format(TR("{000000}当前境界: {6c0101}%s"), PvpinterLvRelation.items[self.mLevel].name),
    size = 24,
    })
    currentLevel:setPosition(cc.p(self.mSize.width *0.5, 530))
    self.mBgSprite:addChild(currentLevel)

    --提示语

    local tishiLabel = ui.newLabel({
    text = TR("{000000}每晚{06ff00}22{000000}点结算奖励,称号越高奖励越好"),
    size = 24,
    })
    tishiLabel:setPosition(cc.p(self.mSize.width *0.5, 490))
    self.mBgSprite:addChild(tishiLabel)

    self:createList()

end
function CrossServerRewardLayer:createList()
    local tempListView = ccui.ListView:create()
    tempListView:setContentSize(cc.size(750, 430))
    tempListView:setPosition(cc.p(55, 40))
    tempListView:setDirection(ccui.ScrollViewDir.vertical)
    tempListView:setTouchEnabled(true)
    tempListView:setBounceEnabled(true)
    self.mBgSprite:addChild(tempListView)

    local bgImage = {
    [1] = {bg = "kfpw_28.png", hero = "kfpw_1.png"},
    [2] = {bg = "kfpw_29.png", hero = "kfpw_2.png"},
    [3] = {bg = "kfpw_30.png", hero = "kfpw_3.png"},
    [4] = {bg = "kfpw_31.png", hero = "kfpw_4.png"},
    [5] = {bg = "kfpw_32.png", hero = "kfpw_5.png"},
    [6] = {bg = "kfpw_33.png", hero = "kfpw_6.png"},
    [7] = {bg = "kfpw_34.png", hero = "kfpw_7.png"},
    [8] = {bg = "kfpw_35.png", hero = "kfpw_8.png"},
    [21] = {bg = "kfpw_28.png", hero = "kfpw_1.png"},
    [22] = {bg = "kfpw_29.png", hero = "kfpw_2.png"},
    [23] = {bg = "kfpw_30.png", hero = "kfpw_3.png"},
    [24] = {bg = "kfpw_31.png", hero = "kfpw_4.png"},
    [25] = {bg = "kfpw_32.png", hero = "kfpw_5.png"},
    [26] = {bg = "kfpw_33.png", hero = "kfpw_6.png"},
    [27] = {bg = "kfpw_34.png", hero = "kfpw_7.png"},
    [100] = {bg = "kfpw_35.png", hero = "kfpw_8.png"},
    }


    local tempData = {}
    for i,v in pairs(PvpinterLvRelation.items) do
        table.insert(tempData,v)
    end
    table.sort(tempData,function(n1,n2)
    return n1.Lv > n2.Lv
end)

for i, v in ipairs(tempData) do
    local cellSize = cc.size(720, 150)
    local cell = ccui.Layout:create()
    cell:setContentSize(cellSize)

    local bgCfg = bgImage[v.Lv] or bgImage[1]
    local bgSprite = cc.Sprite:create(bgCfg.bg)
    bgSprite:setPosition(cc.p(360,75))
    cell:addChild(bgSprite)

    --头衔头像
    local tempHeroImage = cc.Sprite:create(bgCfg.hero)
    tempHeroImage:setPosition(cc.p(120, 75))
    tempHeroImage:setScale(0.5)
    bgSprite:addChild(tempHeroImage)

    --人物头像

    local card = createCardNode({modelId = NetworkResData:getPlayerInfo(false).HeadImageId,cardShowAttrs = {CardShowAttr.eBorder}})
    bgSprite:addChild(card)
    card:setPosition(cc.p(300, 75))

    local kuang = cc.Sprite:create(v.rankHeadFrame)
    bgSprite:addChild(kuang)
    kuang:setPosition(cc.p(300, 85))

    --名字
    local name = ui.newLabel({
    text = v.name,
    size = 22,
    })
    name:setPosition(cc.p(85, 10))
    name:setColor(ColorList.ccGreen)
    kuang:addChild(name)


    local listview = ccui.ListView:create()
    listview:setContentSize(cc.size(270, 130))
    listview:setPosition(cc.p(400, 10))
    listview:setDirection(ccui.ScrollViewDir.horizontal)
    listview:setTouchEnabled(true)
    listview:setBounceEnabled(true)
    cell:addChild(listview)

    local rewardStr = v.rankRewards or v.lvUpRewardsFirst or v.victoryRewards or ""
    local tempGood = rewardStr ~= "" and splitStrBySep(rewardStr,"||") or {}

    for j,v2 in ipairs(tempGood) do
        local data = splitStrBySep(v2,",")
        local cellSize = cc.size(100, 100)
        local tempcell = ccui.Layout:create()
        tempcell:setContentSize(cellSize)

        local good = createCardNode({resourceTypeSub = tonumber(data[1]), modelId = tonumber(data[2]),num = tonumber(data[3]), cardShowAttrs = {CardShowAttr.eBorder,CardShowAttr.eNum}, isTouch = true})
        tempcell:addChild(good)
        good:setPosition(cc.p(50,50))
        listview:pushBackCustomItem(tempcell)
    end

    tempListView:pushBackCustomItem(cell)
end
end



return CrossServerRewardLayer

