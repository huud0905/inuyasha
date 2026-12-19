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
        background  = "noel_tree_bg.jpg",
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

    self:startLoops()
end

-- Bản web xoá action của màn bị che nên phải bật lại khi quay về
function NoelTreeLayer:startLoops()
    self:stopActionByTag(4701)
    local action = cc.RepeatForever:create(
        cc.Sequence:create(
            cc.DelayTime:create(1),
            cc.CallFunc:create(function() self:onTimer() end)
        )
    )
    action:setTag(4701)
    self:runAction(action)

    if self.mSnowflakes then
        for _, flake in ipairs(self.mSnowflakes) do
            if flake and not tolua.isnull(flake) and flake.inuFall then
                flake:stopAllActions()
                flake.inuFall()
            end
        end
    end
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

        flake.inuFall = function()
            if not tolua.isnull(flake) then
                flake:setPosition(x, y)
                local moveDown = cc.MoveBy:create(speed, cc.p(0, -bgSize.height - 20))
                local resetPos = cc.CallFunc:create(function()
                    if not tolua.isnull(flake) then
                        flake:setPosition(math.random() * bgSize.width, bgSize.height + 10)
                    end
                end)
                flake:runAction(cc.RepeatForever:create(cc.Sequence:create(moveDown, resetPos)))
            end
        end
        flake.inuFall()
        table_insert(self.mSnowflakes, flake)
    end

    -- Tree container
    local host = self._inuBackdropSprite; if not host or tolua.isnull(host) then host = self.mBgSprite end
    self.mTreeContainer = cc.Node:create(); self.mTreeContainer:setPosition(0, 0); host:addChild(self.mTreeContainer, 10)
    local sx, sy = host:getScaleX(), host:getScaleY(); self.mArtScaleX = (sx and sy and sx > 0 and sy > 0) and (sy / sx) or 1

    -- Right panel container
    self.mRightPanelNode = cc.Node:create()
    self.mRightPanelNode:setPosition(bgSize.width * 0.58, 0)
    container:addChild(self.mRightPanelNode, 10)

    -- Initial request will call refresh which builds tree and panel
end

local LAMP_POS = {
    cc.p(309, 519),
    cc.p(239, 462),
    cc.p(334, 455),
    cc.p(292, 401),
    cc.p(382, 401),
    cc.p(178, 372),
    cc.p(216, 287),
    cc.p(353, 308),
    cc.p(445, 243),
    cc.p(117, 200),
}
local LAMP_SCALE = 0.68
local STAR_POS = cc.p(309, 611)
local STAR_SCALE = 0.66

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

    self:refreshPlayerAttrs()
    -- Default selection
    self:onTimer()
    if self.mReturnTaskId then
        self:selectTask(self.mReturnTaskId)
        self.mReturnTaskId = nil
        self:startLoops()
    else
        self:selectDefaultTask()
    end
end

function NoelTreeLayer:buildTree(litCount)
    local treeNode = cc.Node:create()
    self.mTreeContainer:addChild(treeNode)

    local treeTask = self.mTasks[11]
    local treeClaimable = treeTask and treeTask.claimable
    local treeClaimed = treeTask and treeTask.claimed
    local allLampsDone = (litCount >= 10)
    local starGold = allLampsDone and (treeClaimable or treeClaimed)

    local star = ui.newSprite(starGold and "noel_star_on.png" or "noel_star_off.png")
    star:setPosition(STAR_POS)
    local sx = STAR_SCALE * (self.mArtScaleX or 1)
    local sy = STAR_SCALE
    star:setScaleX(sx)
    star:setScaleY(sy)
    treeNode:addChild(star, 3)

    self.mTreeDrawNode = treeNode
    self.mStarDrawNode = star

    if starGold and treeClaimable then
        local pulse = cc.RepeatForever:create(cc.Sequence:create(
            cc.ScaleTo:create(0.6, sx * 1.15, sy * 1.15),
            cc.ScaleTo:create(0.6, sx, sy)
        ))
        star:runAction(pulse)

        local bubble = ui.createBubble({position = cc.p(STAR_POS.x + 30, STAR_POS.y + 12)})
        if bubble then
            bubble:setScale(0.8)
            treeNode:addChild(bubble, 5)
        end
    end

    local starWidget = ccui.Widget:create()
    starWidget:setTouchEnabled(true)
    starWidget:setContentSize(cc.size(80, 80))
    starWidget:setAnchorPoint(cc.p(0.5, 0.5))
    starWidget:setPosition(STAR_POS.x, STAR_POS.y - 12)
    starWidget:addTouchEventListener(function(sender, eventType)
        if eventType == ccui.TouchEventType.ended then
            self:selectTask(11)
        end
    end)
    treeNode:addChild(starWidget, 6)

    for i = 1, 10 do
        local task = self.mTasks[i]
        if task then
            self:createLamp(treeNode, i, task, LAMP_POS[i])
        end
    end
    self:buildMilestones(treeNode)
end

-- Hàng hộp quà dưới gốc cây: mốc 3/5/7 đèn và rương trang phục khi đủ 10 đèn
function NoelTreeLayer:buildMilestones(treeNode)
    self.mMilestoneNodes = {}

    local milestones = {
        {id = 12, x = 120},
        {id = 13, x = 230},
        {id = 14, x = 340},
        {id = 11, x = 450},
    }

    local SCALE_X = 0.62 * (self.mArtScaleX or 1)
    local SCALE_Y = 0.62

    for _, item in ipairs(milestones) do
        local task = self.mTasks[item.id]
        if task then
            local spriteName = (item.id == 11) and "dj_80006.png" or "dj_20074.png"
            local sprite = ui.newSprite(spriteName)
            sprite:setPosition(item.x, 62)
            sprite:setScaleX(SCALE_X)
            sprite:setScaleY(SCALE_Y)

            if not task.done then
                sprite:setOpacity(150)
            end
            if task.claimed then
                sprite:setColor(cc.c3b(110, 110, 110))
            end

            treeNode:addChild(sprite, 3)
            self.mMilestoneNodes[item.id] = sprite

            local labelText = task.claimed and "Đã nhận" or (task.CompleteComplete .. " đèn")
            local label = ui.newLabel({
                text = labelText,
                size = 18,
                font = _FONT_PANGWA,
                color = ColorList.ccGold,
                needOutLine = true,
                x = item.x,
                y = 22,
            })
            label:setAnchorPoint(cc.p(0.5, 0.5))
            treeNode:addChild(label, 4)

            if task.claimable then
                local bubble = ui.createBubble({position = cc.p(item.x + 26, 62 + 26)})
                if bubble then
                    bubble:setScale(0.7)
                    treeNode:addChild(bubble, 5)
                end
            end

            local touchWidget = ccui.Widget:create()
            touchWidget:setTouchEnabled(true)
            touchWidget:setContentSize(cc.size(84, 90))
            touchWidget:setAnchorPoint(cc.p(0.5, 0.5))
            touchWidget:setPosition(item.x, 52)
            touchWidget:addTouchEventListener(function(sender, eventType)
                if eventType == ccui.TouchEventType.ended then
                    self:selectTask(item.id)
                end
            end)
            treeNode:addChild(touchWidget, 6)
        end
    end
end

function NoelTreeLayer:createLamp(parent, index, task, pos)
    local sx = LAMP_SCALE * (self.mArtScaleX or 1)
    local sy = LAMP_SCALE

    local offSprite = ui.newSprite("noel_lamp_off.png")
    offSprite:setPosition(pos)
    offSprite:setScaleX(sx)
    offSprite:setScaleY(sy)
    parent:addChild(offSprite, 1)

    local onSprite = nil
    if task.done then
        onSprite = ui.newSprite("noel_lamp_" .. index .. ".png")
        onSprite:setPosition(pos)
        onSprite:setScaleX(sx)
        onSprite:setScaleY(sy)
        parent:addChild(onSprite, 2)

        if not task.claimed then
            local delay = index * 0.15
            local seq = cc.Sequence:create(
                cc.DelayTime:create(delay),
                cc.FadeTo:create(0.7, 150),
                cc.FadeTo:create(0.7, 255)
            )
            onSprite:runAction(cc.RepeatForever:create(seq))
        end
    end

    if task.claimable then
        local bubble = ui.createBubble({position = cc.p(pos.x + 20, pos.y + 14)})
        if bubble then
            bubble:setScale(0.7)
            parent:addChild(bubble, 5)
        end
    end

    self.mLampNodes[index] = { off = offSprite, on = onSprite }

    local widget = ccui.Widget:create()
    widget:setTouchEnabled(true)
    widget:setContentSize(cc.size(60, 60))
    widget:setAnchorPoint(cc.p(0.5, 0.5))
    widget:setPosition(pos.x, pos.y)
    widget:addTouchEventListener(function(sender, eventType)
        if eventType == ccui.TouchEventType.ended then
            self:selectTask(index)
        end
    end)
    parent:addChild(widget, 6)
    self.mLampTouchWidgets[index] = widget
end

function NoelTreeLayer:highlightSelection()
    for i = 1, 10 do
        local lamp = self.mLampNodes[i]
        if lamp then
            local s = LAMP_SCALE * (i == self.mSelectedTaskId and 1.2 or 1)
            local sx = s * (self.mArtScaleX or 1)
            local sy = s
            if lamp.off and not tolua.isnull(lamp.off) then
                lamp.off:setScaleX(sx)
                lamp.off:setScaleY(sy)
            end
            if lamp.on and not tolua.isnull(lamp.on) then
                lamp.on:setScaleX(sx)
                lamp.on:setScaleY(sy)
            end
        end
    end
end

function NoelTreeLayer:buildRightPanel(litCount)
    local panel = self.mRightPanelNode
    local bgSize = self.mBgSize
    local panelW = bgSize.width * 0.39
    local panelH = bgSize.height - 20

    local plate = cc.LayerColor:create(cc.c4b(8, 14, 40, 165), panelW + 10, panelH - 60)
    plate:setPosition(0, 25)
    panel:addChild(plate, -1)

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
    -- Check milestones 12, 13, 14 for claimable
    if not preferred then
        for _, id in ipairs({12, 13, 14}) do
            local t = self.mTasks[id]
            if t and t.claimable then preferred = id; break end
        end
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

    local isGift = (task.Id >= 11)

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
    if isGift then
        if task.claimed then
            btnText = "Đã nhận"
            btnEnabled = false
        elseif task.claimable then
            btnText = "Nhận thưởng"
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

    self:highlightSelection()
end

local LAMP_MODULES = { [2]=ModuleSub.eBattleNormal, [3]=ModuleSub.eBattleElite, [4]=ModuleSub.eChallengeGrab, [5]=ModuleSub.eChallengeArena, [6]=ModuleSub.eChallengeGGZJ, [7]=ModuleSub.eBattleBoss, [8]=ModuleSub.eLuckySymbol, [9]=ModuleSub.eStoreProps, [10]=ModuleSub.eTrader }
function NoelTreeLayer:jumpToTask(task)
    local moduleId = LAMP_MODULES[task.Id]
    if not moduleId then
        ui.showFlashView({parent = self, text = "Nhiệm vụ: " .. tostring(task.TasksDescription or "")})
        return
    end
    ShowSubModule({
        subModuleId = moduleId,
        callBack = function()
            if tolua.isnull(self) then
                game.replaceRootScene(require("TimedActivity.TimedActivityScene").new({moduleID = ModuleSub.eTimedCriticalTasks}), "CCtransitionCrossFade", 0.3)
                return true
            else
                self.mReturnTaskId = task.Id -- quay lại đúng đèn vừa chọn
                self:requestTaskInfo()
            end
        end
    })
end

function NoelTreeLayer:onActionButton()
    local task = nil
    for _, v in ipairs(self.mTasks) do
        if v.Id == self.mSelectedTaskId then task = v; break end
    end
    if not task then return end

    local isGift = (task.Id >= 11)

    if isGift then
        if task.claimable then
            self:requestReward(task.TaskType)
        elseif task.claimed then
            ui.showFlashView({parent = self, text = "Đã nhận thưởng"})
        else
            ui.showFlashView({parent = self, text = "Chưa đủ đèn để nhận quà này!"})
        end
        return
    end

    if task.claimable then
        self:requestReward(task.TaskType)
    elseif task.claimed then
        ui.showFlashView({parent = self, text = "Đã nhận thưởng"})
    else
        self:jumpToTask(task)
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
