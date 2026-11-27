--[[
文件名：GuildBuildLayer
描述：  公会建设
创建人：yangke (大)
创建时间：2014.10.10
-- ]]

local Ctrl = require("Common.Ctrl")

local LabelTag = {
eGuildBund  = 1,    -- 公会资金数量
eMyBund     = 2,    -- 个人贡献数量
eBuildTimes = 3,    -- 建设次数
}

local GuildBuildLayer = class("GuildBuildLayer", function(params)
local layer = CCLayerExtend.extend(require("Common.ModalColorLayer").new{
title           = TR("公会建设"),
bgSprite        = "c_25.jpg",
closeBtnImage   = "c_15.png",
showPlayerAttrs = { ResourcetypeSub.eDiamond, ResourcetypeSub.eGold, },
useBgAsParent   = true,
onCloseCallback = params.onCloseCallback,
returnAction    = function(layer)
layer:removeFromParent(true)
end,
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

--[[
-- [params]:
-- {
--      [onCloseCallback]           onCloseCallback(self)
-- }
-- ]]
function GuildBuildLayer:ctor(params)

    self:createUI()

    self:refreshData()
end

function GuildBuildLayer:onEnterTransitionFinish( ... )
    if not self.mOnEnterTransitionFinished then
        self.mOnEnterTransitionFinished = true

        self:refreshData()
    end
end

function GuildBuildLayer:createUI()
    -- 背景框gh_13.jpg
    local sprite = cc.Sprite:create("gh_13.jpg")
    sprite:setPosition(self.mBgSize.width / 2, 15)
    sprite:setAnchorPoint(cc.p(0.5, 0))
    self.mBgSprite:addChild(sprite)

    -- 横条背景
    local sprite = cc.Sprite:create("zy_4.png")
    sprite:setAnchorPoint(cc.p(0, 0.5))
    sprite:setPosition(30, self.mBgSize.height - 140)
    self.mBgSprite:addChild(sprite)

    -- 捐献记录按钮
    local btnRecord = ui.newButton{
    normalImage = "c_7.png",
    text        = TR("建设日记"),
    fontSize    = 28,
    position    = cc.p(self.mBgSize.width - 200, self.mBgSize.height - 84),
    outlineColor= ColorList.ccOutline,
    clickAction = handler(self, self.onBtnRecordClicked),
    }
    self.mBgSprite:addChild(btnRecord)

    local bundHeight = self.mBgSize.height - 80
    local levelHeight= self.mBgSize.height - 140

    -- 数值labels
    local labelInfo = {
    [LabelTag.eMyBund] = {   -- 个人贡献数量
    text    = "0",
    size    =26,
    color   = cc.c3b(0x6C, 0x01, 0x01),
    font    = _FONT_DEFAULT,
    pos     = cc.p(505, bundHeight),
    anchor  = cc.p(0, 0.5),
    },
    [LabelTag.eGuildBund] = {   -- 公会资金数量
    text    = "0",
    size    = 26,
    color   = cc.c3b(0x6C, 0x01, 0x01),
    font    = _FONT_DEFAULT,
    pos     = cc.p(185, bundHeight),
    anchor  = cc.p(0, 0.5),
    },
    [LabelTag.eBuildTimes] = {   -- 建设次数
    text    = "0/0",
    font    = _FONT_PANGWA,
    size    =26,
    color   = cc.c3b(0xF5, 0xC5, 0x35),
    pos     = cc.p(405, levelHeight),
    anchor  = cc.p(0, 0.5),
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    },
    }

    self.mLabels = {}       -- 保存label

    -- 创建labels
    for k, v in ipairs(labelInfo) do
        v.x = v.pos.x
        v.y = v.pos.y
        v.pos = nil
        local label = ui.newLabel(v)
        if v.anchor then
            label:setAnchorPoint(v.anchor)
        end
        self.mBgSprite:addChild(label)

        self.mLabels[k] = label     -- 保存label
    end

    local costLabelsInfo = {
    {   -- "公会资金:"
    text    = TR("公会资金:"),
    size    = 26,
    color   = ColorList.ccBlack,
    pos     = cc.p(180, bundHeight),
    anchor  = cc.p(1, 0.5),
    },
    {   -- "个人贡献:"
    text    = TR("个人贡献:"),
    size    = 26,
    color   = ColorList.ccBlack,
    pos     = cc.p(500, bundHeight),
    anchor  = cc.p(1, 0.5),
    },
    {   -- "建设次数:"
    text    = TR("建设总次数:"),
    font    = _FONT_PANGWA,
    size    = 26,
    pos     = cc.p(400, levelHeight),
    anchor  = cc.p(1, 0.5),
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    },
    }
    -- 创建labels
    for _, v in ipairs(costLabelsInfo) do
        v.x = v.pos.x
        v.y = v.pos.y
        v.pos = nil
        local label = ui.newLabel(v)
        if v.anchor then
            label:setAnchorPoint(v.anchor)
        end
        self.mBgSprite:addChild(label)
    end

    -- 创建列表先试试建设方式
    self.mListView = self:createListView()
    self.mListView:setAnchorPoint(cc.p(0.5, 0))
    self.mListView:setPosition(self.mBgSize.width / 2, 25)
    self.mBgSprite:addChild(self.mListView)
end

-- 创建ListView显示3中建设方式
function GuildBuildLayer:createListView()
    local listSize = Ctrl.getImageSize("gh_13.jpg")
    listSize.width = listSize.width - 100
    listSize.height = listSize.height - 20

    local list = ccui.ListView:create()
    list:setDirection(ccui.ScrollViewDir.horizontal)
    list:setContentSize(listSize)

    local itemSize = cc.size(listSize.width / 3, listSize.height)

    -- 建设方式配置数据
    local buildModel = {}
    require("Config.GuildBuildtypeModel")
    for _, v in pairs(GuildBuildtypeModel.items) do
        table.insert(buildModel, v)
    end
    table.sort(buildModel, function(a, b)
    return a.ID < b.ID
end)

for _, v in ipairs(buildModel) do
    local item = self:createListItem(itemSize, v)
    list:pushBackCustomItem(item)
end

return list
end

-- 创建ListItem
function GuildBuildLayer:createListItem(itemSize, info)
    local item = ccui.Widget:create()
    item:setContentSize(itemSize)

    -- 方框图片大小
    local bgSize = Ctrl.getImageSize("gh_16.png")
    -- 方框图
    local bgSprite = cc.Sprite:create("gh_16.png")
    bgSprite:setPosition(itemSize.width / 2, itemSize.height / 2)
    item:addChild(bgSprite)

    local buildImage = {
    [34004001] = "gh_92.png",
    [34004002] = "sc_7.png",
    [34004003] = "sc_8.png",
    }
    -- 图片
    local sprite = cc.Sprite:create(buildImage[info.ID])
    sprite:setPosition(bgSize.width / 2 - 5, bgSize.height - 120)
    bgSprite:addChild(sprite)

    -- 公会资金+N
    local guildFundLabel = ui.newLabel{
    text    = TR("公会资金") .. string.format("{6C0101}+%s", info.outputGuildFund),
    color   = ColorList.ccBlack,
    size    = 22,
    x       = 55,
    y       = 240,
    }
    guildFundLabel:setAnchorPoint(cc.p(0, 0.5))
    bgSprite:addChild(guildFundLabel)

    -- 个人贡献+N
    local myBundLabel = ui.newLabel{
    text    = TR("个人贡献") .. string.format("{6C0101}+%s", info.outputContribution),
    color   = ColorList.ccBlack,
    size    = 22,
    x       = 55,
    y       = 200,
    dimensions = cc.size(195,0)
    }
    myBundLabel:setAnchorPoint(cc.p(0, 0.5))
    bgSprite:addChild(myBundLabel)

    -- 产出资源
    local outresource = AnalysisStrResList(info.outputResource)
    for i, v in ipairs(outresource) do
        local name = GetResourceName(v.resourcetypeSub, v.modelId)
        local text = string.format("%s{6C0101}*%s", name, v.count)
        local label = ui.newLabel{
        text    = text,
        color   = ColorList.ccBlack,
        size    = 22,
        x       = 55,
        y       = 190 - i * 30,
        }
        label:setAnchorPoint(cc.p(0, 0.5))
        bgSprite:addChild(label)
    end

    -- 建设方式名字
    local nameLabel = ui.newLabel{
    text    = info.name,
    font    = _FONT_PANGWA,
    size    = 22,
    color   = cc.c3b(0x6C, 0x01, 0x01),
    x       = bgSize.width - 150,
    y       = bgSize.height - 52,
    }
    bgSprite:addChild(nameLabel)

    -- 消耗
    local resource = AnalysisStrResList(info.useResource)
    local node = Ctrl.newCountNode{
    type = resource[1].resourcetypeSub,
    id   = resource[1].modelId,
    value= resource[1].count,
    font = _FONT_PANGWA,
    needOutLine = true,
    outlineColor = ColorList.ccOutline,
    }
    node:setPosition(itemSize.width / 2, 20)
    item:addChild(node)

    local playerGuildInfo = NetworkResData:getGuildInfo(true).PlayerGuildInfo

    -- 建设按钮
    local btnBuild = ui.newButton{
    normalImage = "c_7.png",
    text        = playerGuildInfo.IfCanBuildTime ~= 1 and TR("已建设") or TR("建设"),
    fontSize    = 30,
    position    = cc.p(bgSize.width / 2, 80),
    outlineColor= ColorList.ccOutline,
    clickAction = function()
    self:onBtnBuildClicked(info)
end
}
bgSprite:addChild(btnBuild)

return item
end

-- 刷新界面上数据
function GuildBuildLayer:refreshData()
    -- 个人贡献
    self:setMyBund(NetworkResData:getPlayerAttr(ResourcetypeSub.eContribution))

    local guildInfo = NetworkResData:getGuildInfo(true)

    -- 公会资金
    self:setGuildBund(guildInfo.GuildInfo["GuildFund"])

    -- 建设次数
    self:setBuildTimes(guildInfo.GuildInfo["GuildBuildCount"], guildInfo.GuildInfo["MemberCount"])

    self:refreshPlayerAttrs({ResourcetypeSub.eDiamond, ResourcetypeSub.eGold})
end

-- 设置公会资金数量
function GuildBuildLayer:setGuildBund(count)
    self.mLabels[LabelTag.eGuildBund]:setString(tostring(count))
end

-- 设置个人贡献数量
function GuildBuildLayer:setMyBund(count)
    self.mLabels[LabelTag.eMyBund]:setString(tostring(count))
end

-- 设置建设次数
function GuildBuildLayer:setBuildTimes(alreadyBuild, max)
    self.mLabels[LabelTag.eBuildTimes]:setString(string.format("%s/%s", alreadyBuild, max))
end

-- 显示建设记录
function GuildBuildLayer:showBuildRecord(logs)
    table.sort(logs, function(a, b)
    return a.Id > b.Id
end)

local layer = require("Common.MessageBoxLayer").new{
bgImage         = "c_43.png",
closeBtnImage   = "c_15.png",
title           = TR("建设日记"),
DIYUiCallback = function(layer, bgSprite, bgSize)
-- 创建记录项
if #logs == 0 then
    tipLabel =  ui.createLabelWithBg{
    bgFilename  = "c_136.png",
    labelStr    = TR("暂无日志"),
    fontSize    = 24,
    fontName    = _FONT_PANGWA,
    needOutLine = true,
    offsetY     = -30,
    offset      = 300,
    }
    tipLabel:setPosition(bgSize.width / 2, 180)
    bgSprite:addChild(tipLabel)
else
-- 创建listview
local list = ccui.ListView:create()
list:setBounceEnabled(true)
list:setContentSize(cc.size(bgSize.width - 110, bgSize.height - 178))
list:setAnchorPoint(cc.p(0, 0))
list:setPosition(75, 62)
bgSprite:addChild(list)

-- 创建记录项
require("Config.GuildBuildtypeModel")
for _, v in ipairs(logs) do
    local model = GuildBuildtypeModel.items[v["BuildType"]]
    if model then
        local itemSize = cc.size(bgSize.width - 170, 60)
        local item = ccui.Widget:create()

        -- 创建Label
        local text = string.format(TR("◆%s使用{127206}%s%s，增加公会资金{%s}%s"),
        v["PlayerName"], model.name, ColorList.black,
        "db_4003.png", model.outputGuildFund)
        local label = ui.newLabel{
        text    = text,
        size    = 25,
        x       = itemSize.width / 2,
        y       = itemSize.height / 2,
        align   = ui.TEXT_ALIGN_LEFT,
        valign  = ui.TEXT_VALIGN_TOP,
        color   = ColorList.ccBlack,
        dimensions = cc.size(itemSize.width, 0),
        }
        local tmpSize = label:getContentSize()
        itemSize.height = tmpSize.height + 10
        item:setContentSize(itemSize)

        label:setPosition(itemSize.width / 2, itemSize.height / 2)
        label:setAnchorPoint(cc.p(0.5, 0))
        item:addChild(label)

        -- item加入listview中
        list:pushBackCustomItem(item)
    end
end
end
end
}

self:addChild(layer)
end

--[[-- * * * * * 事件 * * * * * --]]--

-- 点击建设按钮
function GuildBuildLayer:onBtnBuildClicked(info)
    local playerGuildInfo = NetworkResData:getGuildInfo(true).PlayerGuildInfo
    if playerGuildInfo.IfCanBuildTime ~= 1 then
        return ui.showFlashView{parent = self, text = TR("今日已建设")}
    end

    local resource = AnalysisStrResList(info.useResource)

    if Ctrl.isItemEnough(resource[1]) then
        self:requestBuild(info.ID)
    end
end

-- 点击捐献记录按钮
function GuildBuildLayer:onBtnRecordClicked()
    self:requestRecord()
end

--[[-- * * * * * 网络 * * * * * --]]--

-- 请求进行公会建设
function GuildBuildLayer:requestBuild(type)
    LoadingWait:begin()
    HttpRequest("Guild", "GuildBuild", {type}, function(res)
    LoadingWait:ends()
    if res and res.Status == 0 then
        -- 显示奖励
        local layer = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = TR("奖励"),
        middleBtnTitle = TR("确定"),
        })
        layer:showGetGameResoureList(res.Value["BaseGetGameResourceList"])
        self:getParent():addChild(layer)

        -- 设置为已建设
        NetworkResData:updateGuildInfo({
        PlayerGuildInfo = {
        IfCanBuildTime = 0,
        },
        GuildInfo = {
        RandNum = res.Value.RandNum,
        }
        })

        --- 刷新界面 ---

        self:refreshData()

        local x, y = self.mListView:getPosition()
        local anchor = self.mListView:getAnchorPoint()

        -- 重新创建ListView
        local listView = self:createListView()
        listView:setAnchorPoint(anchor)
        listView:setPosition(x, y)
        self.mBgSprite:addChild(listView)

        -- 删除旧的ListView
        self.mListView:removeFromParent(true)
        self.mListView = listView
    end
end)
end

-- 请求捐献记录
function GuildBuildLayer:requestRecord()
    LoadingWait:begin(self)
    HttpRequest("Guild", "GetGuildBuildLog", nil, function(res)
    LoadingWait:ends()
    if res and res.Status == 0 then
        self:showBuildRecord(res.Value["GlobalGuildBuildingLog"] or {})
    end
end)
end

return GuildBuildLayer
