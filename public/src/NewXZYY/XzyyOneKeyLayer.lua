--[[
    文件名：XzyyOneKeyLayer
	描述：一键三星结果界面
	创建人：黄涛（大）
	创建时间：2015.05.27
-- ]]

local XzyyOneKeyLayer = class("XzyyOneKeyLayer", function(params)
    local layer  = CCLayerExtend.extend(require("Common.ModalColorLayer").new({
        bgImage         = "c_64.png",
        closeBtnImage   = "",
        title           = TR("奖励"),
    }))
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

function XzyyOneKeyLayer:ctor(params)
    params = params or {}
    self.mRewardList = params.rewardList or {}
    self.mSweepInfo = params.sweepInfo
    self.mCallBack = params.callBack

    local w = self.mBgSprite:getContentSize().width
    local h = self.mBgSprite:getContentSize().height

    -- 1. Tiêu đề số ải đã quét
    local countStr = ""
    if self.mSweepInfo and self.mSweepInfo.Count then
        countStr = string.format("Đã quét %d ải", self.mSweepInfo.Count)
    end
    local titleLabel = ui.newLabel({
        text = countStr,
        size = 28,
        font = _FONT_PANGWA,
        color = ColorList.ccGold,
        needOutLine = true,
        align = ui.TEXT_ALIGN_CENTER,
    })
    titleLabel:setPosition(cc.p(w * 0.5, h * 0.80))
    self.mBgSprite:addChild(titleLabel)

    -- 2. Thông tin khoảng ải
    local rangeStr = ""
    if self.mSweepInfo and self.mSweepInfo.High and self.mSweepInfo.Low then
        if self.mSweepInfo.High == self.mSweepInfo.Low then
            rangeStr = string.format("Ải %d", self.mSweepInfo.High)
        else
            rangeStr = string.format("Từ ải %d tới ải %d", self.mSweepInfo.Low, self.mSweepInfo.High)
        end
    end
    local rangeLabel = ui.newLabel({
        text = rangeStr,
        size = 22,
        font = _FONT_DEFAULT,
        color = ColorList.ccWhite,
        needOutLine = true,
        align = ui.TEXT_ALIGN_CENTER,
    })
    rangeLabel:setPosition(cc.p(w * 0.5, h * 0.73))
    self.mBgSprite:addChild(rangeLabel)

    -- 3. Đường kẻ ngang
    local lineSprite = ui.newSprite("c_40.png")
    lineSprite:setPosition(cc.p(w * 0.5, h * 0.68))
    lineSprite:setScaleX(2)
    self.mBgSprite:addChild(lineSprite)

    -- 4. Thu thập và sắp xếp phần thưởng (Kim cương 1111 lên đầu)
    local allEntries = {}
    for _, group in pairs(self.mRewardList) do
        for _, listTbl in pairs(group) do
            if type(listTbl) == "table" then
                for _, item in ipairs(listTbl) do
                    table.insert(allEntries, item)
                end
            end
        end
    end

    local sortedEntries = {}
    for _, item in ipairs(allEntries) do
        if tonumber(item.ResourceTypeSub) == 1111 then
            table.insert(sortedEntries, item)
        end
    end
    for _, item in ipairs(allEntries) do
        if tonumber(item.ResourceTypeSub) ~= 1111 then
            table.insert(sortedEntries, item)
        end
    end

    -- 5. ListView chứa các hàng card phần thưởng (4 card mỗi hàng)
    local listViewWidth = w * 0.84
    local listViewHeight = h * 0.42
    local listView = ccui.ListView:create()
    listView:setDirection(ccui.ScrollViewDir.vertical)
    listView:setBounceEnabled(true)
    listView:setTouchEnabled(true)
    listView:setContentSize(cc.size(listViewWidth, listViewHeight))
    listView:setPosition(cc.p(w * 0.08, h * 0.22))
    self.mBgSprite:addChild(listView)
    self.mListView = listView

    local rowHeight = 165
    local totalItems = #sortedEntries
    local numRows = math.ceil(totalItems / 4)

    for r = 1, numRows do
        local rowLayout = ccui.Layout:create()
        rowLayout:setContentSize(cc.size(listViewWidth, rowHeight))

        for c = 1, 4 do
            local idx = (r - 1) * 4 + c
            if idx <= totalItems then
                local item = sortedEntries[idx]
                local cardNode = createCardNode({
                    resourceTypeSub = tonumber(item.ResourceTypeSub),
                    modelId = tonumber(item.GoodsModelId or 0),
                    num = tonumber(item.Num),
                    cardShowAttrs = { CardShowAttr.eBorder, CardShowAttr.eNum, CardShowAttr.eName },
                    isTouch = true,
                })

                -- Tính vị trí X tâm card theo 4 cột trong khoảng 0.84 width
                local quarterWidth = listViewWidth / 4
                local cardX = (c - 0.5) * quarterWidth
                local cardY = 95
                cardNode:setPosition(cc.p(cardX, cardY))
                rowLayout:addChild(cardNode)
            end
        end

        listView:pushBackCustomItem(rowLayout)
    end

    -- 6. Nút xác nhận đóng layer
    local btnConfirm = ui.newButton({
        normalImage = "c_7.png",
        text = TR("确定"),
        fontSize = 24,
        position = cc.p(w * 0.5, h * 0.12),
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        clickAction = function()
            self:onCloseLayer()
        end,
    })
    self.mBgSprite:addChild(btnConfirm)
end

function XzyyOneKeyLayer:onCloseLayer()
    if self.mCallBack then
        self.mCallBack()
    end
    if not tolua.isnull(self) then
        self:removeFromParent()
    end
end

return XzyyOneKeyLayer
