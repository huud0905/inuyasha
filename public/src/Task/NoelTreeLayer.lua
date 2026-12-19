--[[
-- 文件名：NoelTreeLayer.lua
-- 描述：Tháp Sáng Cây Noel - Sự kiện Giáng Sinh
-- 创建人：AI Assistant
-- 创建时间：2024
--]]

local Ctrl = require("Common.Ctrl")
local table_insert = table.insert

local NoelTreeLayer = class("NoelTreeLayer", function()
    return Ctrl.newFrame({
        name        = "NoelTreeLayer",
        background  = "c_25.jpg",
        enterAction = true,
        attrs       = {ResourcetypeSub.eGold, ResourcetypeSub.eDiamond},
    })
end)

function NoelTreeLayer:ctor(params)
    self.mParams = params or {}
    self.mSelectedTaskId = nil
    self.mTasks = {}
    self.mLampNodes = {}
    self.mLampTouchWidgets = {}
    self.mSnowflakes = {}
    self.mTimeLabels = {}
    self.mTreeDrawNode = nil
    self.mStarDrawNode = nil
    self.mRightPanelNode = nil
    self.mRewardListView = nil
    self.mActionBtn = nil
    self.mProgressLabel = nil
    self.mCountdownLabel = nil
    self.mLitCountLabel = nil

    math.randomseed(os.time())

    self:createUI(params)

    self:runAction(cc.CallFunc:create(function()
        if not tolua.isnull(self) then
            self:requestTaskInfo()
        end
    end))

    self:runAction(cc.RepeatForever:create(
        cc.Sequence:create(
            cc.DelayTime:create(1),
            cc.CallFunc:create(function() self:onTimer() end)
        )
    ))
end

function NoelTreeLayer:onEnterTransitionFinish()
    if not self.mOnEnterTransitionFinished then
        self.mOnEnterTransitionFinished = true
    end
end

function NoelTreeLayer:onClose()
    if self.mParams.onCloseCallback then
        return self.mParams.onCloseCallback(self)
    else
        return self:removeFromParent(true)
    end
end

function NoelTreeLayer:createUI(params)
    local bgSize = self.mBgSize
    local container = cc.Node:create()
    self.mBgSprite:addChild(container)
    self.mContainer = container
    container:setContentSize(bgSize)

    -- (1) Dark night-blue translucent backdrop + snowflakes
    local backdrop = cc.DrawNode:create()
    backdrop:setPosition(0, 0)
    container:addChild(backdrop, 1)
    self.mBackdropDrawNode = backdrop
    local ok, _ = pcall(function() backdrop:drawSolidRect(cc.p(0, 0), cc.p(bgSize.width, bgSize.height), cc.c4f(0.05, 0.08, 0.2, 0.85)) end)
    if not ok then
        local rect = cc.LayerColor:create(cc.c4b(13, 20, 51, 217), bgSize.width, bgSize.height)
        container:addChild(rect, 1)
    end

    -- Snowflakes
    for i = 1, 28 do
        local flake = cc.DrawNode:create()
        local x = math.random() * bgSize.width
        local y = math.random() * bgSize.height
        flake:setPosition(x, y)
        container:addChild(flake, 2)
        local r = 1.5 + math.random() * 1.5
        pcall(function() flake:drawDot(cc.p(0, 0), r, cc.c4f(1, 1, 1, 0.9)) end)
        local speed = 30 + math.random() * 50
        local moveDown = cc.MoveBy:create(speed, cc.p(0, -bgSize.height - 20))
        local resetPos = cc.CallFunc:create(function()
            if not tolua.isnull(flake) then
                flake:setPosition(math.random() * bgSize.width, bgSize.height + 10)
            end
        end)
        flake:runAction(cc.RepeatForever:create(cc.Sequence:create(moveDown, resetPos)))
        table_insert(self.mSnowflakes, flake)
    end

    -- Tree container (left side)
    self.mTreeContainer = cc.Node:create()
    self.mTreeContainer:setPosition(bgSize.width * 0.28, 50)
    self.mTreeContainer:setScale(1.25)
    container:addChild(self.mTreeContainer, 10)

    -- Right panel container
    self.mRightPanelNode = cc.Node:create()
    self.mRightPanelNode:setPosition(bgSize.width * 0.58, 0)
    container:addChild(self.mRightPanelNode, 10)

    -- Initial request will call refresh which builds tree and panel
end

-- Lamp positions relative to tree container (10 lamps)
local LAMP_OFFSETS = {
    cc.p(0, 300),    -- 1 top
    cc.p(-30, 245),  -- 2
    cc.p(30, 245),   -- 3
    cc.p(-55, 170),  -- 4
    cc.p(5, 185),    -- 5
    cc.p(55, 165),   -- 6
    cc.p(-85, 90),   -- 7
    cc.p(-35, 110),  -- 8
    cc.p(30, 95),    -- 9
    cc.p(80, 100),   -- 10
}

local LAMP_COLORS = {
    cc.c4f(1, 0.15, 0.15, 1),     -- red
    cc.c4f(1, 0.95, 0.1, 1),      -- yellow
    cc.c4f(0.2, 0.6, 1, 1),       -- blue
    cc.c4f(1, 0.2, 0.8, 1),       -- magenta
    cc.c4f(1, 0.55, 0.1, 1),      -- orange
    cc.c4f(0.1, 0.9, 0.9, 1),     -- cyan
    cc.c4f(0.6, 1, 0.2, 1),       -- lime
    cc.c4f(1, 0.4, 0.7, 1),       -- pink
    cc.c4f(1, 1, 1, 1),           -- white
    cc.c4f(0.7, 0.2, 1, 1),       -- purple
}

function NoelTreeLayer:refresh(tasks)
    if not tolua.isnull(self.mTreeContainer) then
        self.mTreeContainer:removeAllChildren()
    end
    if not tolua.isnull(self.mRightPanelNode) then
        self.mRightPanelNode:removeAllChildren()
    end
    self.mLampNodes = {}
    self.mLampTouchWidgets = {}
    self.mTimeLabels = {}
    self.mTasks = tasks or {}
    table.sort(self.mTasks, function(a, b) return (tonumber(a.Id) or 0) < (tonumber(b.Id) or 0) end)

    -- Validate Noel event
    if #self.mTasks == 0 or (self.mTasks[1] and not self.mTasks[1].Noel) then
        local parent = self:getParent()
        local z = self:getLocalZOrder()
        self:removeFromParent(true)
        if parent then
            local TimedTaskListLayer = require("Task.TimedTaskListLayer")
            parent:addChild(TimedTaskListLayer.new({}), z or 100)
        end
        return
    end

    -- Compute status for each task
    for _, v in ipairs(self.mTasks) do
        v.done = (v.DoneNum >= v.CompleteComplete)
        v.claimed = (v.IfDraw == true)
        v.claimable = (v.done and not v.claimed)
    end

    -- Count lit lamps (id 1..10)
    local litCount = 0
    for i = 1, 10 do
        local t = self.mTasks[i]
        if t and t.done then litCount = litCount + 1 end
    end

    -- Build tree
    self:buildTree(litCount)

    -- Build right panel
    self:buildRightPanel(litCount)

    -- Default selection
    self:selectDefaultTask()
end

function NoelTreeLayer:buildTree(litCount)
    local treeNode = cc.Node:create()
    self.mTreeContainer:addChild(treeNode)

    -- Trunk
    local trunk = cc.DrawNode:create()
    pcall(function() trunk:drawSolidRect(cc.p(-12, 0), cc.p(12, 60), cc.c4f(0.35, 0.2, 0.1, 1)) end)
    treeNode:addChild(trunk)

    -- Three triangle layers
    local triHeight = 120
    local baseY = 60
    local greenDark = cc.c4f(0.1, 0.45, 0.1, 1)
    local greenBright = cc.c4f(0.15, 0.7, 0.15, 1)
    local green = (litCount >= 10) and greenBright or greenDark

    for layer = 0, 2 do
        local y = baseY + layer * 80
        local halfW = 130 - layer * 25
        local tri = cc.DrawNode:create()
        pcall(function()
            tri:drawTriangle(
                cc.p(0, y + triHeight),
                cc.p(-halfW, y),
                cc.p(halfW, y),
                green
            )
        end)
        treeNode:addChild(tri)
    end

    self.mTreeDrawNode = treeNode

    -- Star on top
    local starY = baseY + 2 * 80 + triHeight + 15
    local star = cc.DrawNode:create()
    star:setPosition(0, starY)
    treeNode:addChild(star)
    self.mStarDrawNode = star

    local treeTask = self.mTasks[11]
    local treeClaimable = treeTask and treeTask.claimable
    local treeClaimed = treeTask and treeTask.claimed
    local allLampsDone = (litCount >= 10)
    local starGold = allLampsDone and (treeClaimable or treeClaimed)

    self:drawStar(star, starGold)

    if starGold and treeClaimable then
        local pulse = cc.RepeatForever:create(cc.Sequence:create(
            cc.ScaleTo:create(0.6, 1.15),
            cc.ScaleTo:create(0.6, 1.0)
        ))
        star:runAction(pulse)
    end

    -- Star touch area
    local starWidget = ccui.Widget:create()
    starWidget:setTouchEnabled(true)
    starWidget:setContentSize(cc.size(80, 80))
    starWidget:setPosition(-40, starY - 40)
    starWidget:addTouchEventListener(function(sender, eventType)
        if eventType == ccui.TouchEventType.ended then
            self:selectTask(11)
        end
    end)
    treeNode:addChild(starWidget)

    -- Lamps
    for i = 1, 10 do
        local task = self.mTasks[i]
        if task then
            self:createLamp(treeNode, i, task, LAMP_OFFSETS[i], LAMP_COLORS[i])
        end
    end
end

function NoelTreeLayer:drawStar(drawNode, gold)
    drawNode:clear()
    local verts = {}
    local outerR = 18
    local innerR = 7
    for i = 0, 9 do
        local angle = math.rad(-90 + i * 36)
        local r = (i % 2 == 0) and outerR or innerR
        table_insert(verts, cc.p(r * math.cos(angle), r * math.sin(angle)))
    end
    local fillColor = gold and cc.c4f(1, 0.85, 0.1, 1) or cc.c4f(0.4, 0.4, 0.4, 1)
    local borderColor = gold and cc.c4f(1, 0.7, 0, 1) or cc.c4f(0.2, 0.2, 0.2, 1)
    pcall(function()
        drawNode:drawPolygon(verts, 10, fillColor, 2, borderColor)
    end)
end

function NoelTreeLayer:createLamp(parent, index, task, offset, color)
    local lampNode = cc.DrawNode:create()
    lampNode:setPosition(offset)
    parent:addChild(lampNode)
    self.mLampNodes[index] = lampNode

    local isDone = task.done
    local isClaimed = task.claimed
    local isClaimable = task.claimable

    local function redrawLamp()
        if tolua.isnull(lampNode) then return end
        lampNode:clear()
        if isDone then
            -- Halo
            pcall(function() lampNode:drawSolidCircle(cc.p(0, 0), 24, 0, 20, cc.c4f(color.r, color.g, color.b, 0.35)) end)
            -- Core
            pcall(function() lampNode:drawSolidCircle(cc.p(0, 0), 13, 0, 20, color) end)
            -- Claimed dot
            if isClaimed then
                pcall(function() lampNode:drawDot(cc.p(0, -19), 5, cc.c4f(0, 1, 0.2, 1)) end)
            end
            -- Claimable exclamation
            if isClaimable and not isClaimed then
                pcall(function() lampNode:drawDot(cc.p(0, 22), 6, cc.c4f(1, 0.1, 0.1, 1)) end)
            end
        else
            -- Unlit
            pcall(function() lampNode:drawSolidCircle(cc.p(0, 0), 11, 0, 16, cc.c4f(0.3, 0.3, 0.34, 1)) end)
        end
    end

    redrawLamp()

    -- Twinkle animation for lit lamps
    if isDone and not isClaimed then
        local delay = index * 0.15
        local fadeOut = cc.FadeTo:create(0.5, 120)
        local fadeIn = cc.FadeTo:create(0.5, 255)
        local scaleOut = cc.ScaleTo:create(0.5, 1.15)
        local scaleIn = cc.ScaleTo:create(0.5, 1.0)
        local seq = cc.Sequence:create(
            cc.DelayTime:create(delay),
            cc.Spawn:create(fadeOut, scaleOut),
            cc.Spawn:create(fadeIn, scaleIn)
        )
        lampNode:runAction(cc.RepeatForever:create(seq))
    end

    -- Touch widget
    local widget = ccui.Widget:create()
    widget:setTouchEnabled(true)
    widget:setContentSize(cc.size(60, 60))
    widget:setPosition(offset.x - 30, offset.y - 30)
    widget:addTouchEventListener(function(sender, eventType)
        if eventType == ccui.TouchEventType.ended then
            self:selectTask(index)
        end
    end)
    parent:addChild(widget)
    self.mLampTouchWidgets[index] = widget
end

function NoelTreeLayer:buildRightPanel(litCount)
    local panel = self.mRightPanelNode
    local bgSize = self.mBgSize
    local panelW = bgSize.width * 0.39
    local panelH = bgSize.height - 20

    -- Title
    local title = ui.newLabel({
        text = "Thắp Sáng Cây Noel",
        size = 30,
        color = ColorList.ccGold,
        font = _FONT_PANGWA,
        x = 20,
        y = panelH - 50,
        needOutLine = true,
    })
    title:setAnchorPoint(cc.p(0, 0.5))
    panel:addChild(title)

    -- Countdown
    local cdLabel = ui.newLabel({
        text = "",
        size = 22,
        color = cc.c3b(0, 255, 255),
        font = _FONT_PANGWA,
        x = 20,
        y = panelH - 90,
        needOutLine = true,
    })
    cdLabel:setAnchorPoint(cc.p(0, 0.5))
    panel:addChild(cdLabel)
    self.mCountdownLabel = cdLabel

    -- Lit count
    local litLabel = ui.newLabel({
        text = string.format("Đã thắp sáng %d/10 đèn", litCount),
        size = 24,
        color = ColorList.ccGold,
        font = _FONT_PANGWA,
        x = 20,
        y = panelH - 130,
        needOutLine = true,
    })
    litLabel:setAnchorPoint(cc.p(0, 0.5))
    panel:addChild(litLabel)
    self.mLitCountLabel = litLabel

    -- Selected task info area
    self.mInfoNode = cc.Node:create()
    self.mInfoNode:setPosition(20, panelH - 180)
    panel:addChild(self.mInfoNode)

    -- Reward list view
    local listView = ccui.ListView:create()
    listView:setBounceEnabled(true)
    listView:setDirection(ccui.ScrollViewDir.horizontal)
    listView:setContentSize(cc.size(panelW - 40, 140))
    listView:setAnchorPoint(cc.p(0, 0.5))
    listView:setPosition(20, 180)
    listView:setItemsMargin(8)
    panel:addChild(listView)
    self.mRewardListView = listView

    -- Action button
    local btn = ui.newButton({
        text = "Nhận thưởng",
        normalImage = "c_8.png",
        position = cc.p(panelW / 2, 80),
        clickAction = function() self:onActionButton() end,
    })
    panel:addChild(btn)
    self.mActionBtn = btn
end

function NoelTreeLayer:selectTask(taskId)
    self.mSelectedTaskId = taskId
    self:updateRightPanel()
end

function NoelTreeLayer:selectDefaultTask()
    local preferred = nil
    -- First claimable lamp 1..10
    for i = 1, 10 do
        local t = self.mTasks[i]
        if t and t.claimable then preferred = i; break end
    end
    -- Then tree if claimable
    if not preferred then
        local t11 = self.mTasks[11]
        if t11 and t11.claimable then preferred = 11 end
    end
    -- Then first not-done lamp
    if not preferred then
        for i = 1, 10 do
            local t = self.mTasks[i]
            if t and not t.done then preferred = i; break end
        end
    end
    -- Then tree
    if not preferred then preferred = 11 end
    -- Fallback first task
    if not preferred and #self.mTasks > 0 then preferred = self.mTasks[1].Id or 1 end

    if preferred then
        self:selectTask(preferred)
    end
end

function NoelTreeLayer:updateRightPanel()
    if not self.mInfoNode or tolua.isnull(self.mInfoNode) then return end
    self.mInfoNode:removeAllChildren()

    local task = nil
    for _, v in ipairs(self.mTasks) do
        if v.Id == self.mSelectedTaskId then task = v; break end
    end
    if not task then return end

    local isTree = (task.Id == 11)
    local allLampsDone = true
    for i = 1, 10 do
        local t = self.mTasks[i]
        if t and not t.done then allLampsDone = false; break end
    end

    -- Task name
    local nameLabel = ui.newLabel({
        text = task.Name or "",
        size = 26,
        color = ColorList.ccGold,
        font = _FONT_PANGWA,
        x = 0,
        y = 0,
        needOutLine = true,
    })
    nameLabel:setAnchorPoint(cc.p(0, 0.5))
    self.mInfoNode:addChild(nameLabel)

    -- Description
    local descLabel = ui.newLabel({
        text = task.TasksDescription or "",
        size = 22,
        color = cc.c3b(255, 255, 255),
        font = _FONT_PANGWA,
        x = 0,
        y = -40,
        needShadow = true,
    })
    descLabel:setAnchorPoint(cc.p(0, 0.5))
    self.mInfoNode:addChild(descLabel)

    -- Progress
    local colorPrefix = task.done and ColorList.green or ColorList.red
    local progressText = string.format("Tiến độ: %s%d/%d", colorPrefix, task.DoneNum, task.CompleteComplete)
    local progLabel = ui.newLabel({
        text = progressText,
        size = 22,
        font = _FONT_PANGWA,
        x = 0,
        y = -80,
        needShadow = true,
    })
    progLabel:setAnchorPoint(cc.p(0, 0.5))
    self.mInfoNode:addChild(progLabel)
    self.mProgressLabel = progLabel

    -- Rewards
    if self.mRewardListView and not tolua.isnull(self.mRewardListView) then
        self.mRewardListView:removeAllItems()
        local rewards = AnalysisStrResList(task.TasksReward or "")
        for _, v in ipairs(rewards) do
            local card = self:createCardNode(v)
            self.mRewardListView:pushBackCustomItem(card)
        end
    end

    -- Button text and state
    local btnText = ""
    local btnEnabled = true
    if isTree then
        if not allLampsDone then
            btnText = "Chưa đủ đèn"
            btnEnabled = false
        elseif task.claimable then
            btnText = "Nhận thưởng"
        elseif task.claimed then
            btnText = "Đã nhận"
            btnEnabled = false
        else
            btnText = "Chưa đủ đèn"
            btnEnabled = false
        end
    else
        if task.claimable then
            btnText = "Nhận thưởng"
        elseif task.claimed then
            btnText = "Đã nhận"
            btnEnabled = false
        else
            btnText = "Đi làm"
        end
    end

    if self.mActionBtn and not tolua.isnull(self.mActionBtn) then
        if self.mActionBtn.mTitleLabel then self.mActionBtn.mTitleLabel:setString(btnText) end
        self.mActionBtn:setTouchEnabled(btnEnabled)
        self.mActionBtn:setBright(btnEnabled)
    end
end

function NoelTreeLayer:onActionButton()
    local task = nil
    for _, v in ipairs(self.mTasks) do
        if v.Id == self.mSelectedTaskId then task = v; break end
    end
    if not task then return end

    local isTree = (task.Id == 11)
    local allLampsDone = true
    for i = 1, 10 do
        local t = self.mTasks[i]
        if t and not t.done then allLampsDone = false; break end
    end

    if isTree then
        if not allLampsDone then
            ui.showFlashView({parent = self, text = "Chưa đủ đèn để nhận thưởng cây!"})
            return
        end
        if task.claimable then
            self:requestReward(task.TaskType)
        end
        return
    end

    if task.claimable then
        self:requestReward(task.TaskType)
    elseif task.claimed then
        ui.showFlashView({parent = self, text = "Đã nhận thưởng"})
    else
        -- Chua co man hinh dich chuyen cho tung den: nhac lai yeu cau
        ui.showFlashView({parent = self, text = "Nhiệm vụ: " .. tostring(task.TasksDescription or "")})
    end
end

-- Copied from TimedTaskListLayer:createCardNode
function NoelTreeLayer:createCardNode(v)
    local cell = ccui.Widget:create()
    local cellSize = cc.size(120, 150)
    cell:setContentSize(cellSize)

    local v = clone(v)
    v.cardShowAttrs = {
        CardShowAttr.eBorder,
        CardShowAttr.eName,
        CardShowAttr.eLevel,
        CardShowAttr.eDebris,
        CardShowAttr.eNum,
    }
    v.num = v.count
    v.isTouch = true
    v.resourceTypeSub = v.resourcetypeSub or v.resourceTypeSub

    local card = createCardNode(v)
    cell:addChild(card)
    card:setPosition(cc.p(cellSize.width / 2, cellSize.height / 2 + 20))
    return cell
end

function NoelTreeLayer:onTimer()
    if not self.mCountdownLabel or tolua.isnull(self.mCountdownLabel) then return end
    if not self.mTasks or #self.mTasks == 0 then return end

    -- Use first task's ExpireTime for countdown (all same event)
    local expireTime = self.mTasks[1].ExpireTime
    if not expireTime then return end

    local currentTime = NetworkResData:getCurrentTime()
    local remain = expireTime - currentTime
    if remain <= 0 then
        self.mCountdownLabel:setString("Đã kết thúc")
        return
    end

    local h = math.floor(remain / 3600)
    local m = math.floor((remain % 3600) / 60)
    local s = remain % 60
    self.mCountdownLabel:setString(string.format("Thời gian: %02d:%02d:%02d", h, m, s))
end

--[[-- Network --]]--
function NoelTreeLayer:requestTaskInfo()
    Ctrl.blockTouch(true)
    HttpRequest("TimedCriticalInfo", "Info", nil, function(ret)
        Ctrl.blockTouch(false)
        if ret and ret.Status == 0 then
            local function tryRefresh()
                if tolua.isnull(self) then return end
                if not self.mContainer then
                    self:runAction(cc.Sequence:create(
                        cc.DelayTime:create(0.1),
                        cc.CallFunc:create(tryRefresh)
                    ))
                else
                    self:refresh(ret.Value)
                end
            end
            tryRefresh()
        end
    end)
end

function NoelTreeLayer:requestReward(taskType)
    LoadingWait:begin(self)
    HttpRequest("TimedCriticalInfo", "Reward", {taskType}, function(ret)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if ret and ret.Status == 0 then
            if ret.Value.Info then
                self:refresh(ret.Value.Info)
            end
            if ret.Value.BaseGetGameResourceList then
                local MessageBoxLayer = require("Common.MessageBoxLayer")
                local messageBoxLayer = MessageBoxLayer.new({
                    bgImage         = "c_43.png",
                    closeBtnImage   = "c_15.png",
                    title           = "Thưởng",
                    middleBtnTitle  = "Xác nhận",
                })
                self:addChild(messageBoxLayer)
                messageBoxLayer:showGetGameResoureList(ret.Value.BaseGetGameResourceList)
            else
                ui.showFlashView({parent = self, text = "Nhận thưởng thành công"})
            end
        end
    end)
end

return NoelTreeLayer
