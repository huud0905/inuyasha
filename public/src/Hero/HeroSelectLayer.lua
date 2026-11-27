--[[
文件名：HeroSelectLayer
描述：学员选择页面
创建人：黄涛（大）
创建时间：2014.04.14
-- ]]

--local sortType = {
--    eSortByLv = 1, --等级排序
--    eSortByStar = 2, --星级排序
--    eSortByStep = 3  --突破次数排序
--}

require("Config.QualityModel")
require("Config.HeroModel")


local HeroSelectLayer = class("HeroSelectLayer", function()
return CCLayerExtend.extend(require("Common.ModalColorLayer").new({
--        color4B = cc.c4b(0, 0, 0, 180),
bgImage = "c_25.jpg",
title = "rw_3.png",
showPlayerAttrs = {ResourcetypeSub.eDiamond, ResourcetypeSub.eGold},
closeBtnImage = "c_15.png",
}))
end)

--[[
-- 参数
selectMax:  可以选择的最大个数, 如果为1表示单选，如果大于1表示多选
exceptIdList: 需要排除的学员Id列表
exceptModelIdList: 需要排除的学员模型Id列表
returnCallback: 返回事件回调, 返回选中的学员
currentChangeHeroId: 当前需要替换得学员Id
--]]
function HeroSelectLayer:ctor(selectMax, exceptIdList, exceptModelIdList, returnCallback, currentChangeHeroId)

    local function onNodeEvent(event)
    if "exitTransitionStart" == event then
        self:onExitTransitionStart()
    end
end
self:registerScriptHandler(onNodeEvent)

self.mSelectMax = selectMax or 1
self.mReturnCallback = returnCallback
self.mCurrentChangeHeroId = currentChangeHeroId

-- 组织列表中可以显示的内容
self.mHeroList = {}
local tempHeroList = NetworkResData:getHeroList(false)
table.foreach(tempHeroList, function(_, item)
if exceptIdList then
    for _, exceptItem in pairs(exceptIdList) do
        if item.Id == exceptItem then   -- 学员实例Id在显示排除实例Id中
            return    -- 这个地方return相当于外层循环的continue
        end
    end
end
if exceptModelIdList then
    for _, exceptItem in pairs(exceptModelIdList) do
        if item.HeroModelId == exceptItem then   -- 学员模型Id在显示排除模型Id中
            return    -- 这个地方return相当于外层循环的continue
        end
    end
end
--
table.insert(self.mHeroList, clone(item))
end)

-- 组织列表中选择按钮列表，用于新手引导
self.mSelectBtnList = {}




--以上阵的人物(包含小伙伴)
local allHeroList = NetworkResData:getHeroList(true)
self.mbattleHeroList = {} --包含小伙伴的列表
self.mHeroListNotFriend = {} --不包含小伙伴的列表
self.mModelIdList = {}
for i = 1 , #allHeroList do
    local a, b = NetworkResData:heroInFormation(allHeroList[i].Id)
    if a == true and allHeroList[i].HeroModelId ~= self.mCurrentChangeHeroId then
        table.insert(self.mbattleHeroList , allHeroList[i])
        table.insert(self.mModelIdList, allHeroList[i].HeroModelId)
        if b== false then
            table.insert(self.mHeroListNotFriend , allHeroList[i])
        end
    end
end

--上阵武将的羁绊ID列表
self.mHeroProList = {}
for i, v1 in pairs(self.mHeroListNotFriend) do
    local heroPrTable = HeroPrRelation.items[v1.HeroModelId] or {}
    for j ,v2 in pairs(heroPrTable) do
        local  PRType = PrModel.items[v2.PRModelId].typeID
        if  PRType == ResourcetypeSub.eHero then
            local tableMemberIdList = splitStrBySep(PrModel.items[v2.PRModelId].member, ",")
            table.insert(self.mHeroProList, tableMemberIdList)
        end
    end
end


-- 对可以显示的数据排序
table.sort(self.mHeroList, function(hero1, hero2)
local heroTable1 = HeroModel.items[hero1.HeroModelId]
local heroTable2 = HeroModel.items[hero2.HeroModelId]
if not heroTable1 or not heroTable2 then
    return false
end

local heroPro1 =  self:isHeroPr(hero1.HeroModelId)
local heroPro2 =  self:isHeroPr(hero2.HeroModelId)
if heroPro1 == heroPro2 then
    if  heroTable1.quality == heroTable2.quality then
        if hero1.HeroModelId == hero2.HeroModelId then
            return hero1.Lv > hero2.Lv
        else
        return hero1.HeroModelId > hero2.HeroModelId
    end
else
return heroTable1.quality > heroTable2.quality
end
else
return heroPro1 > heroPro2
end
end)


--底图
local bgLayer2 = cc.Sprite:create("c_50.jpg")
bgLayer2:setPosition(cc.p(568, 10))
bgLayer2:setAnchorPoint(cc.p(0.5, 0))
self.mBgSprite:addChild(bgLayer2)

--  tableview
self:createTableView()


if #self.mHeroList == 0 then
    local emptyHintSprite = cc.Sprite:create("c_136.png")
    emptyHintSprite:setPosition(cc.p(self.mBgSprite:getContentSize().width * 0.5, self.mBgSprite:getContentSize().height * 0.5))
    self.mBgSprite:addChild(emptyHintSprite)

    local lableNoBossHint = ui.newLabel({
    text = TR("还没有可选人物哦！"),
    x = 435,
    y = 130,
    font = _FONT_TITLE,
    size = 32,
    color = ColorList.ccWhite,
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    align = ui.TEXT_ALIGN_CENTER,
    valign = ui.TEXT_ALIGN_CENTER
    })
    emptyHintSprite:addChild(lableNoBossHint)
end

-- 执行当前页面的新手引导
self:executeGuide()
end

function HeroSelectLayer:onExitTransitionStart()
    NetworkResData:clearNewHeroId()
end
--[[
--判断memberId是激活还是可搭配还是无(0:无羁绊，1:可搭配，2:可激活)
-- ]]
function HeroSelectLayer:isHeroPr(memberId)

    for i ,v in pairs(self.mModelIdList) do
        if memberId == v or memberId == self.mCurrentChangeHeroId then
            return 0
        end
    end
    table.insert(self.mModelIdList, memberId)
    local heroProIndex = 0
    for i ,v in pairs(self.mHeroProList) do


        local ismember = false
        local index = 0
        for j,v2 in pairs(v) do
            local tempDat = splitStrBySep(v2, "|")
            for k,v3 in pairs(tempDat) do
                if tonumber(v3) == memberId then
                    ismember = true
                end


                for l,v4 in pairs(self.mModelIdList) do
                    if v4 == tonumber(v3) then
                        index = index + 1
                        break
                    end
                end
            end

        end



        --        local ismember = false
        --        for j ,v2 in pairs(tempDat) do
        --            if tonumber(v2) == memberId then
        --                ismember = true
        --            end
        --        end
        --        local ismember = false
        --        local index = 0
        --
        --        for j, v2 in pairs(v) do
        --            if tonumber(v2) == memberId then
        --                ismember = true
        --            end
        --
        --            for k ,v3 in pairs(self.mModelIdList) do
        --                if v3 == tonumber(v2) then
        --                    index = index + 1
        --                    break
        --                end
        --            end
        --        end
        --
        if ismember == true  then
            if index > 0 and index < #v and heroProIndex == 0 then
                heroProIndex = 1
            elseif index == #v then
            heroProIndex = 2
        end
    end
end
table.remove(self.mModelIdList, #self.mModelIdList)
return heroProIndex

end

function HeroSelectLayer:createTableView()

    self.pageView = require("Common.PageView").new{
    pageSize = cc.size(1050, 550),
    pageCount = self:totalPageCount(),
    cellHandler = handler(self, self.createSlideCellView),
    changedHandler = handler(self, self.curPageChanged),
    }
    self.pageView:setAnchorPoint(cc.p(0, 0))
    self.pageView:setPosition(40, 20)
    self.mBgSprite:addChild(self.pageView)
    self.pageView:setCustomScrollThreshold(50)
    --    self.mPageTableView = require("Common.PageTableView").new({
    --        size = Adapter.MinSize(880, 550),
    --        point = cc.p(40, 40),
    --        --        clipScaleX = self.bgSprite:getScaleX(),
    --        --        clipScaleY = self.bgSprite:getScaleY(),
    --        numberHandler = handler(self, self.totalPageCount), --获取总页数时调用
    --        cellHandler = handler(self, self.createSlideCellView), --创建新页内容图标时调用
    --        changedHandler = handler(self, self.curPageChanged), --改变当前页时调用
    --        direction = SliderDirection.eHorizontal,
    --        navOnSprite = "common_048.png",
    --        navOffSprite = "common_047.png",
    --        navPosition = cc.p(220, -20),
    --        navMargin = 30 ,
    --    })
    --    self.mBgSprite:addChild(self.mPageTableView)
    --    self.mPageTableView:reloadData()


    -- 返回总页数
end
function HeroSelectLayer:totalPageCount()
    return #self.mHeroList > 0 and math.ceil(#self.mHeroList / 8 ) or 0
end
--- 当前页改变
-- @param curIndex 现在显示的页
--
function HeroSelectLayer:curPageChanged(curIndex)
    print("change the page !")
end
function HeroSelectLayer:createSlideCellView(cell, page)
    local  pageRow = 2
    local  pageColumn = 4
    --当前页数显示的个数
    local   currentPageShowCount = #self.mHeroList - ((page >= 1) and page - 1 or 0) * pageRow * pageColumn

    currentPageShowCount = math.abs(currentPageShowCount) < pageRow *pageColumn and math.abs(currentPageShowCount) or pageRow *pageColumn

    for i = 1, currentPageShowCount do
        local heroInfoIndex = i + (page - 1) * pageRow * pageColumn
        local currentHero = self.mHeroList[heroInfoIndex]
        local heroTable = HeroModel.items[currentHero.HeroModelId]
        --底图
        --        local bgSprite = cc.Sprite:create("smsd_1.png")
        --        bgSprite:setPosition(cc.p(0 + (bgSprite:getContentSize().width + 30) * ((i-1) % pageRow), 460 - (bgSprite:getContentSize().height + 4)  * (math.ceil(i / pageRow) - 1)))
        --        bgSprite:setAnchorPoint(cc.p(0, 0.5))
        --        cell:addChild(bgSprite)

        --        local cellSize = bgSprite:getContentSize()
        --学员头像
        local goodsCard = createCardNode({resourceTypeSub = ResourcetypeSub.eHero, modelId = currentHero.HeroModelId, num = 1, cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eHeroRace}, isTouch = true})
        goodsCard:setPosition(cc.p(80 + 540 * ((i-1) % pageRow), 480 - 135  * (math.ceil(i / pageRow) - 1)))
        cell:addChild(goodsCard)

        --判断该武将是否为新的武将
        if NetworkResData:heroInNewHeroIdList(currentHero.Id) == true then
            local newSprite = ui.createNewSprite({parent = goodsCard})
            newSprite:setPosition(cc.p(15, 80))
        end
        --名字和进阶等级
        local colorList = {ColorList.ccWhite, ColorList.ccGreen, ColorList.ccBlue, ColorList.ccPurple, ColorList.ccOranger }
        if heroTable then
            local nameLable  = ui.newLabel({
            text = string.format("%s+%d",heroTable.name, currentHero.Step),
            font = isNeedDefault(currentHero.HeroModelId) == false and _FONT_PANGWA or _FONT_DEFAULT,
            size = 24,
            needOutLine = true,
            })
            nameLable:setPosition(cc.p(135 + 540 * ((i-1) % pageRow), 510 - 135  * (math.ceil(i / pageRow) - 1)))
            nameLable:setAnchorPoint(cc.p(0, 0.5))
            nameLable:setColor(GetColorByQuality(heroTable.quality,1,true))
            cell:addChild(nameLable)
        end

        --资质
        local qualityLable = ui.newLabel({
        text = TR("资质:"),
        font = _FONT_DEFAULT,
        size = 20,
        -- outlineColor = ColorList.ccOutline,
        needShadow = true
        })
        qualityLable:setPosition(cc.p(130 + 540 * ((i-1) % pageRow), 475 - 135  * (math.ceil(i / pageRow) - 1)))
        qualityLable:setColor(ColorList.ccWhite)
        qualityLable:setAnchorPoint(cc.p(0, 0.5))
        cell:addChild(qualityLable)

        local quality = ui.createLabelWithBg(
        {
        bgFilename = "dz_4.png",   -- 背景图片的文件名
        labelStr = string.format("%d", heroTable and heroTable.quality or 10),       -- 需要显示的字符串
        fontSize = 24,              -- 字体大小(可选参数), 默认为24
        fontName = __FONT_DEFAULT,     -- 显示文字的字体(可选参数), 默认为_FONT_DEFAULT
        labelWidth = 100,           --  显示label的宽度(可选参数)，默认为背景图的宽度
        color = cc.c3b(0xf5,0xc5,0x35),  --  label显示的颜色(可选参数)， 默认为 display.COLOR_WHITE
        alignType = ui.TEXT_ALIGN_LEFT,    --  label X 方向与背景图的对齐方式(可选参数)，默认为左对齐(ui.TEXT_ALIGN_LEFT)
        offsetRate = 0.1,   --  如果offset为nil，那么偏移为bgWidth * offsetRate，(可选参数)
        needShadow = true, -- 描边的颜色，可选设置
        }
        )
        quality:setAnchorPoint(cc.p(0, 0.5))
        quality:setPosition(cc.p(200 + 540 * ((i-1) % pageRow), 475 - 135  * (math.ceil(i / pageRow) - 1)))
        cell:addChild(quality)

        --等级
        local lvLable = ui.newLabel({
        text = TR("等级:"),
        font = _FONT_DEFAULT,
        size = 24,
        needShadow = true,
        })
        lvLable:setPosition(cc.p(135 + 540 * ((i-1) % pageRow), 440 - 135  * (math.ceil(i / pageRow) - 1)))
        lvLable:setColor(ColorList.ccWhite)
        lvLable:setAnchorPoint(cc.p(0, 0.5))
        cell:addChild(lvLable)

        local lv = ui.createLabelWithBg(
        {
        bgFilename = "dz_4.png",   -- 背景图片的文件名
        labelStr = string.format("%d", currentHero.Lv),       -- 需要显示的字符串
        fontSize = 24,              -- 字体大小(可选参数), 默认为24
        fontName = __FONT_DEFAULT,     -- 显示文字的字体(可选参数), 默认为_FONT_DEFAULT
        labelWidth = 100,           --  显示label的宽度(可选参数)，默认为背景图的宽度
        color = cc.c3b(0xf5,0xc5,0x35),  --  label显示的颜色(可选参数)， 默认为 display.COLOR_WHITE
        alignType = ui.TEXT_ALIGN_LEFT,    --  label X 方向与背景图的对齐方式(可选参数)，默认为左对齐(ui.TEXT_ALIGN_LEFT)
        offsetRate = 0.1,   --  如果offset为nil，那么偏移为bgWidth * offsetRate，(可选参数)
        needShadow = true, -- 描边的颜色，可选设置
        }
        )
        lv:setAnchorPoint(cc.p(0, 0.5))
        lv:setPosition(cc.p(200 + 540 * ((i-1) % pageRow), 440 - 135  * (math.ceil(i / pageRow) - 1)))
        cell:addChild(lv)
        --选择按钮
        local button = ui.newButton(
        {
        normalImage = "c_7.png",
        text = TR("上阵"),
        fontSize = 22,
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        position = (cc.p(400 + 540 * ((i-1) % pageRow), 480 - 135  * (math.ceil(i / pageRow) - 1))),
        clickAction = function()
        if IdIsValid(currentHero.Id) then
            --- 新手引导逻辑
            local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
            if eventId == 109  -- 箭头指向蓝色战将对应的上阵按钮
                or eventId == 1092 then -- 箭头指向战将对应的上阵按钮（135）
                --                            or eventId == 135 then -- 箭头指向紫色战将对应的上阵按钮
                self:nextStep(eventId)
            end
            --- 新手引导逻辑结束

            if self.mReturnCallback then
                self.mReturnCallback(currentHero.Id)
            end
        end
    end,
    }
    )
    cell:addChild(button)

    -- 用于新手引导
    self.mSelectBtnList[heroInfoIndex] = button

    --横线
    local lineSprite = cc.Sprite:create("c_40.png")
    lineSprite:setPosition(cc.p(260 + 540 * ((i-1) % pageRow), 410 - 135  * (math.ceil(i / pageRow) - 1)))
    lineSprite:setScaleX(2)
    cell:addChild(lineSprite)

    --        local index = 0 --(0:没有羁绊,1可搭配,2可激活)
    --        --是否可搭配
    --        local heroPrTable = HeroPrRelation.items[currentHero.HeroModelId]
    --        for j ,v2 in pairs(heroPrTable) do
    --            --羁绊类型
    --            local  PRType = PrModel.items[v2.PRModelId].typeID
    --            if  PRType == ResourcetypeSub.eHero then
    --                --羁绊成员ID列表(当时hero的时候可能有多个)
    --                local tableMemberIdList = splitStrBySep(PrModel.items[v2.PRModelId].member, ",")
    --                local temp = 0
    --                for i, v in pairs(tableMemberIdList) do
    --                     if self:isHeroPr(v) == true then
    --                         temp = temp + 1
    --                     end
    --                end
    --                if temp > 0 and temp < #tableMemberIdList then
    --                    index = 1
    --                elseif temp == #tableMemberIdList then
    --                    index = 2
    --                end
    --            end
    --        end
    local index = self:isHeroPr(currentHero.HeroModelId)
    if index == 1 then
        local sprite = cc.Sprite:create("c_157.png")
        sprite:setPosition(cc.p(button:getContentSize().width, button:getContentSize().height))
        button:addChild(sprite)
    elseif index == 2 then
    local sprite = cc.Sprite:create("c_159.png")
    sprite:setPosition(cc.p(button:getContentSize().width, button:getContentSize().height))
    button:addChild(sprite)
end


end
end

-- =============================== 新手引导相关逻辑 ============================
--- 执行该页面当前的引导步骤
function HeroSelectLayer:executeGuide()
    local function createGuideLayer(eventId)
    if self.mGuideLayer then
        self.mGuideLayer:setGuideInfo({
        eventID = eventId,
        getCrystalRectCb = handler(self, self.getGuideCrystalRect),
        getClickRectCb = handler(self, self.getClickRect),
        nextStepCb = handler(self, self.nextStep),
        })
    else
    self.mGuideLayer = require("Guide.GuideLayer").new({
    eventID = eventId,
    getCrystalRectCb = handler(self, self.getGuideCrystalRect),
    getClickRectCb = handler(self, self.getClickRect),
    nextStepCb = handler(self, self.nextStep),
    })
    self.mGuideLayer:setPosition(cc.p(0, 0))
    self:addChild(self.mGuideLayer)
end
end

-- 获取强制引导的当前步骤的eventId
local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
local otherGuideId = GuideMng:getOtherGuideId()  -- 需要进行的非主引导
print("eventId:", eventId)
if eventId == 109  -- 箭头指向蓝色战将对应的上阵按钮
    or eventId == 1092 then -- 箭头指向战将对应的上阵按钮（135）
    --            or eventId == 135 then -- 箭头指向紫色战将对应的上阵按钮
    createGuideLayer(eventId)
    return
elseif otherGuideId then
eventId = GuideMng:getGuideEventID(otherGuideId)
if eventId == 1904 then -- 无箭头提示
    createGuideLayer(eventId)
    return
end
end

-- 如果当前步骤没有在该页面内，则不需要引导页面对象了
if self.mGuideLayer then
    self.mGuideLayer:removeFromParent()
    self.mGuideLayer = nil
end
end

--- 获取引导的透明区域
--[[
-- 参数：
eventId：事件ID
]]
function HeroSelectLayer:getGuideCrystalRect(eventId)
    if eventId == 109 then -- 箭头指向蓝色战将对应的上阵按钮
        return getControlWorldSpaceRect(self.mSelectBtnList[1])
    elseif eventId == 1092 then -- 箭头指向战将对应的上阵按钮（135）
    --    elseif eventId == 135 then -- 箭头指向紫色战将对应的上阵按钮
    return getControlWorldSpaceRect(self.mSelectBtnList[1])
elseif eventId == 1904 then -- 无箭头提示
-- Todo
end

return cc.rect(0, 0, 0, 0)
end

--- 获取引导的点击区域
--[[
-- 参数：
eventId：事件ID
]]
function HeroSelectLayer:getClickRect(eventId)
    if eventId == 109 then -- 箭头指向蓝色战将对应的上阵按钮
        return getControlWorldSpaceRect(self.mSelectBtnList[1])
    elseif eventId == 1092 then -- 箭头指向战将对应的上阵按钮（135）
    --    elseif eventId == 135 then -- 箭头指向紫色战将对应的上阵按钮
    return getControlWorldSpaceRect(self.mSelectBtnList[1])
elseif eventId == 1904 then -- 无箭头提示
-- Todo
end

return cc.rect(0, 0, 0, 0)
end

--- 执行下一步引导
--[[
-- 参数：
eventId：事件ID
]]
function HeroSelectLayer:nextStep(eventId, guideId)
    if eventId == 1904 then -- 无箭头提示
        local otherGuideId = guideId or GuideMng:getOtherGuideId()  -- 需要进行的非主引导
        GuideMng:addGuideOrdinal(otherGuideId)
    else
    GuideMng:addGuideOrdinal(GuideMng.mainGuideId)
end

self:executeGuide()
end

return HeroSelectLayer
