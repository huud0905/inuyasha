-- Màn hình Chiến Lệnh theo mùa: quà theo cấp, nhiệm vụ ngày (thay màn NV Ngày cũ), nhiệm vụ 4 tuần.
-- Hình bp_* vẽ ở cỡ 1,5 lần nên dùng hàm pic() để thu lại.

local BattlePassScene = class("BattlePassScene", function()
    return ui.newScene("BattlePassScene")
end)

local TAP_SLOP = 12 -- ngón tay đi quá chừng này là vuốt, không phải bấm
local BOX_W = 168 -- bề rộng cột rương bí ẩn
local INK = cc.c3b(46, 18, 6) -- mực nâu đậm trên giấy

local function spr(parent, img, x, y, z, scale)
    local sprite = ui.newSprite(img)
    sprite:setScale(scale or 1)
    sprite:setPosition(cc.p(x, y))
    parent:addChild(sprite, z or 0)
    return sprite
end

local function pic(parent, img, x, y, z, scale)
    return spr(parent, img, x, y, z, (scale or 1) / 1.5)
end

local function fancy(parent, text, style, size, x, y, anchorX, z)
    local node = createFancyText(text, style, size, anchorX or 0.5)
    node:setPosition(cc.p(x, y))
    parent:addChild(node, z or 5)
    return node
end

-- Chữ mực không viền; vẽ cỡ gấp đôi rồi thu lại cho nét
local function ink(parent, text, x, y, size, anchorX, color, z)
    local lbl = ui.newLabel({
        text = text,
        font = _FONT_TITLE or _FONT_PANGWA,
        size = size * 2,
        color = color or INK,
    })
    lbl:setScale(0.5)
    lbl:setAnchorPoint(cc.p(anchorX or 0.5, 0.5))
    lbl:setPosition(cc.p(x, y))
    parent:addChild(lbl, z or 5)
    return lbl
end

local function button(parent, image, text, x, y, scale, fn, z, textSize)
    local btn = ui.newButton({normalImage = image, position = cc.p(x, y), clickAction = function(sender)
        if sender and type(sender.getTouchBeganPosition) == "function" and type(sender.getTouchEndPosition) == "function" then
            local a, b = sender:getTouchBeganPosition(), sender:getTouchEndPosition()
            if a and b and math.max(math.abs(a.x - b.x), math.abs(a.y - b.y)) > TAP_SLOP then return end -- đang vuốt danh sách
        end
        fn(sender)
    end})
    btn:setScale(scale or 1)
    parent:addChild(btn, z or 5)
    local size = btn:getContentSize()
    fancy(btn, text, "white", textSize or 24, size.width / 2, size.height / 2)
    return btn
end

-- Thanh tiến độ nét cọ mực: nền mực nâu, phần đã đạt màu son, viên ngọc chạy ở đầu nét. x là mép trái, y là giữa
local function inkBar(parent, x, y, w, ratio, z, onlyFill)
    ratio = math.max(0, math.min(1, tonumber(ratio) or 0))
    local kind, artW = "s", 186
    if w > 300 then kind, artW = "l", 440 end
    local node = cc.Node:create()
    node:setPosition(cc.p(x, y))
    parent:addChild(node, z or 2)
    local scale = w / artW / 1.5
    local thick = w > 600 and 1.5 or 1
    if not onlyFill then
        local bg = ui.newSprite("bp_ink_" .. kind .. ".png")
        bg:setAnchorPoint(cc.p(0, 0.5))
        bg:setScaleX(scale)
        bg:setScaleY(1 / 1.5)
        node:addChild(bg, 0)
    end
    if ratio > 0 then
        local fill = cc.ProgressTimer:create(ui.newSprite("bp_inkfill_" .. kind .. ".png"))
        fill:setType(cc.PROGRESS_TIMER_TYPE_BAR)
        fill:setMidpoint(cc.p(0, 0))
        fill:setBarChangeRate(cc.p(1, 0))
        fill:setScaleX(scale)
        fill:setScaleY(thick / 1.5)
        fill:setPosition(cc.p(w / 2, 0))
        fill:setPercentage(ratio * 100)
        node:addChild(fill, 1)
        if ratio < 1 then
            pic(node, "bp_gem.png", math.max(9, w * ratio), 0, 2, 0.26 * thick)
        end
    end
    return node
end

-- Vùng chạm vô hình có tâm tại (x, y)
local function tapArea(parent, w, h, x, y, z, fn)
    local area = ccui.Layout:create()
    area:setContentSize(cc.size(w, h))
    area:setPosition(cc.p(x - w / 2, y - h / 2))
    area:setTouchEnabled(true)
    local startPos = nil
    area:addTouchEventListener(function(sender, eventType)
        if eventType == ccui.TouchEventType.began then
            startPos = sender:getTouchBeganPosition()
        elseif eventType == ccui.TouchEventType.ended then
            local endPos = sender:getTouchEndPosition()
            if startPos then
                local dx = endPos.x - startPos.x
                local dy = endPos.y - startPos.y
                if dx * dx + dy * dy < 18 * 18 and fn then
                    fn()
                end
            end
        end
    end)
    parent:addChild(area, z or 0)
    return area
end

-- Tách chuỗi tài nguyên "1111,0,30||1605,16050001,20" thành danh sách {sub, modelId, num}
local function parseRes(str)
    local list = {}
    if type(str) ~= "string" or str == "" then
        return list
    end
    for item in string.gmatch(str .. "||", "(.-)||") do
        local sub, modelId, num = string.match(item, "^%s*(-?%d+)%s*,%s*(-?%d+)%s*,%s*(-?%d+)%s*$")
        if sub and modelId and num then
            table.insert(list, {
                sub = tonumber(sub),
                modelId = tonumber(modelId),
                num = tonumber(num),
            })
        end
    end
    return list
end

-- Thẻ của món đầu tiên trong chuỗi tài nguyên
local function resCard(parent, res, x, y, z, scale, touch)
    local item = parseRes(res)[1]
    if not item then return cc.Node:create() end
    local card = createCardNode({
        resourceTypeSub = item.sub,
        modelId = item.modelId,
        num = item.num,
        cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum},
        isTouch = touch == true,
    })
    card:setScale(scale or 1)
    card:setPosition(cc.p(x, y))
    parent:addChild(card, z or 3)
    return card
end

-- pageKey: "reward" | "day" | "week"; bỏ trống thì tự chọn trang có việc đang chờ
function BattlePassScene:ctor(callback, pageKey)
    self.mPageKey = pageKey

    self.mBkgLayer = require("Common.CommonBgLayer").new({
        bgSprite = "shsk_2.jpg",
        closeBtnImage = "c_15.png",
        useBgAsParent = true,
        showPlayerAttrs = {ResourcetypeSub.eDiamond, ResourcetypeSub.eGold},
        returnAction = function()
            if callback then
                callback()
            else
                game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
            end
        end,
    })
    self:addChild(self.mBkgLayer)
    require("Common.HelpButton").beside(self.mBkgLayer.mCloseButton, "BattlePassScene")

    -- Nền cao 880, phần nhìn thấy bắt đầu từ y = 120
    local root = cc.Node:create()
    root:setPosition(cc.p(0, 120))
    self.mBkgLayer:getBackgroundSprite():addChild(root, 1)

    self.mPageNode = cc.Node:create()
    root:addChild(self.mPageNode, 1)
    self.mHeadNode = cc.Node:create()
    root:addChild(self.mHeadNode, 2)
end

function BattlePassScene:onEnterTransitionFinish()
    self:request("GetInfo", {})
end

function BattlePassScene:request(method, args)
    LoadingWait:begin(self)
    HttpRequest("BattlePass", method, args, function(response)
        LoadingWait:ends()
        if tolua.isnull(self) then
            return
        end
        if not response or response.Status ~= 0 or type(response.Value) ~= "table" then
            ui.showFlashView({
                parent = self,
                text = tostring((response and (response.Message or response.Msg)) or "Không tải được Chiến Lệnh"),
            })
            return
        end
        local value = response.Value
        if value.Enabled == false then
            ui.showFlashView({
                parent = self,
                text = "Chiến Lệnh chưa mở",
            })
            return
        end
        local old = self.mInfo
        self:saveSliderPos()
        self.mInfo = value
        self:notifyGain(old, value)
        if value.BaseGetGameResourceList then
            local box = require("Common.MessageBoxLayer").new({
                bgImage = "c_43.png",
                title = TR("奖励"),
                closeBtnImage = "c_15.png",
                middleBtnTitle = TR("确定"),
            })
            self:addChild(box, 100)
            box:showGetGameResoureList(value.BaseGetGameResourceList)
            self.mBkgLayer:refreshPlayerAttrs()
        end
        self:refresh()
    end)
end

function BattlePassScene:refresh()
    if not self.mInfo then return end
    if not self.mPageKey then
        if (self.mInfo.CanClaim or 0) == 0 or NetworkResData:getRedDotInfoById(ModuleSub.eDaliyTask) == 1 then
            self.mPageKey = "day"
        else
            self.mPageKey = "reward"
        end
    end
    self:showPage(self.mPageKey)
end

function BattlePassScene:showResource(str, title)
    local box = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = title,
        middleBtnTitle = TR("确定"),
    })
    box:showGetGameResoureList(str, "Quà của cấp này")
    self:addChild(box, 100)
end

function BattlePassScene:createHeader()
    -- Xoa node header cu
    self.mHeadNode:removeAllChildren()
    
    local info = self.mInfo
    if not info then return end
    
    -- Ve bieu tuong ngoc/gem va level
    pic(self.mHeadNode, "bp_gem.png", 78, 566, 5, 1.0)
    local levelStr = tostring(info.Level or 1)
    fancy(self.mHeadNode, levelStr, "gold", 46, 78, 566, 0.5, 6)
    
    -- Thanh điểm; sau cấp cao nhất thì đếm tới rương kế tiếp
    
    local maxLvl = info.MaxLevel or 100
    local curLvl = info.Level or 0
    local atMax = curLvl >= maxLvl
    local ratio = 1.0
    if curLvl < maxLvl then
        local expPer = info.ExpPerLevel or 100
        if expPer > 0 then
            ratio = math.max(0, math.min(1, (info.LevelExp or 0) / expPer))
        end
    end
    
    if atMax then
        ratio = (info.BoxExp or 0) / math.max(1, info.BoxNeed or 150)
    end
    inkBar(self.mHeadNode, 142, 580, 236, ratio, 6)
    
    -- Text exp hien thi
    local expText = string.format("Rương: %d/%d", info.BoxExp or 0, info.BoxNeed or 150)
    if curLvl < maxLvl then
        expText = string.format("%d/%d", info.LevelExp or 0, info.ExpPerLevel or 100)
    elseif not info.Premium then
        expText = "Đã đầy cấp"
    end
    fancy(self.mHeadNode, expText, "white", 18, 262, 602, 0.5, 9)
    
    -- Tinh thoi gian con lai cho mua giai
    local currentTime = NetworkResData:getCurrentTime()
    local endTime = info.EndTime or currentTime
    local diffSec = math.max(0, endTime - currentTime)
    local timeStr = ""
    if diffSec < 86400 then
        local hours = math.max(1, math.ceil(diffSec / 3600))
        timeStr = string.format("còn %d giờ", hours)
    else
        local days = math.ceil(diffSec / 86400)
        timeStr = string.format("còn %d ngày", days)
    end
    
    local seasonText = string.format("Mùa %d  -  %s", info.SeasonId or 1, timeStr)
    fancy(self.mHeadNode, seasonText, "white", 18, 246, 552, 0.5, 6)
    
    if (info.ExpLeft or 0) > 0 then
        button(self.mHeadNode, "c_7.png", "Mua Điểm", 374, 552, 0.52, function() self:showBuyExp() end, 7, 34)
    end

    -- Tiêu đề Chiến Lệnh
    pic(self.mHeadNode, "bp_title.png", 520, 597, 5, 1.0)
    
    -- Ba tab go treo
    local tabs = {
        {key = "reward", name = "Quà Thưởng", x = 440},
        {key = "day", name = "NV Ngày", x = 610},
        {key = "week", name = "NV Tuần", x = 780},
    }
    
    for _, tab in ipairs(tabs) do
        local isActive = (tab.key == self.mPageKey)
        local tabImg = isActive and "bp_tab_on.png" or "bp_tab.png"
        pic(self.mHeadNode, tabImg, tab.x, 514, 5, 1.0)
        
        local textColor = isActive and "gold" or "white"
        fancy(self.mHeadNode, tab.name, textColor, 21, tab.x, 510, 0.5, 6)
        
        if not isActive then
            tapArea(self.mHeadNode, 156, 54, tab.x, 514, 10, function()
                self:showPage(tab.key)
            end)
        end
        
        -- Cham do thong bao (Red dot)
        local needBubble = false
        if tab.key == "reward" and ((info.CanClaim or 0) > 0 or (info.BoxCount or 0) > 0) then
            needBubble = true
        elseif tab.key == "day" and NetworkResData:getRedDotInfoById(ModuleSub.eDaliyTask) == 1 then
            needBubble = true
        end
        
        if needBubble then
            local dot = ui.createBubble({needFlash = false})
            dot:setPosition(cc.p(tab.x + 68, 530))
            dot:setScale(0.8)
            self.mHeadNode:addChild(dot, 8)
        end
    end
end

function BattlePassScene:createMascot(parent, text)
    -- Tao node chua mascot tai vi tri 92, 8
    local node = cc.Node:create()
    node:setPosition(92, 8)
    parent:addChild(node, 6)
    
    -- Tao figure InuYasha
    figure.createFigure({
        figureName = "hero_quanyecha",
        parent = node,
        zorder = 5,
        position = cc.p(0, 0),
        scale = 0.28
    })
    
    -- Bong bóng thoại
    local bubble = spr(parent, "dw_15.png", 268, 52, 5, 1.0)
    if bubble then
        bubble:setScaleX(1.0)
        bubble:setScaleY(0.52)
    end
    
    -- Xu ly text trong bong thoai (ho tro 2 dong neu co "\n")
    if text and text ~= "" then
        local lines = {}
        for line in string.gmatch(text, "[^\r\n]+") do
            table.insert(lines, line)
        end
        
        if #lines > 1 then
            -- Hai dong: 1 dong o tren (+10), 1 dong o duoi (-10) so voi tam y 56
            ink(parent, lines[1], 272, 56 + 10, 17, 0.5, nil, 7)
            ink(parent, lines[2], 272, 56 - 10, 17, 0.5, nil, 7)
        else
            ink(parent, text, 272, 56, 17, 0.5, nil, 7)
        end
    end
end

function BattlePassScene:showPage(key)
    self:saveSliderPos()
    self.mPageKey = key
    self.mPageSerial = (self.mPageSerial or 0) + 1
    
    if self.mPageNode then
        self.mPageNode:removeAllChildren()
    end
    self.mDailyNode = nil
    
    if not self.mInfo then
        return
    end
    
    self:createHeader()
    
    if key == "day" then
        if self.createDailyPage then
            self:createDailyPage(self.mPageNode)
        end
    elseif key == "week" then
        if self.createWeekPage then
            self:createWeekPage(self.mPageNode)
        end
    else
        if self.createRewardPage then
            self:createRewardPage(self.mPageNode)
        end
    end
end

-- Trạng thái nhận thưởng của một ô (lane 1: thường, lane 2: cao cấp)
function BattlePassScene:claimState(level, lane)
    local info = self.mInfo or {}
    local claimedList = (lane == 2) and (info.ClaimedPremium or {}) or (info.ClaimedFree or {})
    for _, lv in ipairs(claimedList) do
        if lv == level then
            return "claimed"
        end
    end
    local curLevel = info.Level or 0
    if level <= curLevel and (lane == 1 or info.Premium) then
        return "ready"
    end
    return "locked"
end

function BattlePassScene:createRewardTile(parent, level, lane, resStr, x, y)
    -- lane 1: bp_ema.png, lane 2: bp_ema_vip.png (104x134) z 3
    local img = (lane == 2) and "bp_ema_vip.png" or "bp_ema.png"
    pic(parent, img, x, y, 3)

    local state = self:claimState(level, lane)
    local items = parseRes(resStr)
    local first = items[1]

    if state == "ready" then
        -- Ấm áp hào quang phía sau
        local glow = spr(parent, "vip_glow.png", x, y - 10, 2)
        if glow then
            local glowW = tonumber(glow:getContentSize().width) or 0
            if glowW > 0 then glow:setScale(210 / glowW) end
            glow:setColor(cc.c3b(255, 150, 30))
            if glow.setBlendFunc then
                glow:setBlendFunc(0x302, 0x1)
            end
            glow:runAction(cc.RepeatForever:create(cc.Sequence:create(
                cc.FadeTo:create(0.8, 255),
                cc.FadeTo:create(0.8, 110)
            )))
        end
    end

    if first then
        local card = createCardNode({
            resourceTypeSub = first.sub,
            modelId = first.modelId,
            num = first.num,
            cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum},
            isTouch = false
        })
        if card then
            card:setScale(0.70)
            card:setPosition(x, y - 10)
            parent:addChild(card, 4)

            if state == "locked" and lane == 1 and card.setOpacity then
                card:setOpacity(190)
            end
        end
    end

    if #items > 1 then
        fancy(parent, "+" .. (#items - 1), "gold", 16, x + 34, y + 26, 0.5, 6)
    end

    if state == "claimed" then
        fancy(parent, "Đã nhận", "green", 15, x, y - 54, 0.5, 6)
        spr(parent, "c_47.png", x, y - 10, 7, 0.5)
    elseif state == "ready" then
        fancy(parent, "Nhận", "gold", 17, x, y - 54, 0.5, 6)
    elseif state == "locked" and lane == 2 and not self.mInfo.Premium then
        pic(parent, "bp_seal_vn.png", x + 34, y - 40, 8)
    end

end

function BattlePassScene:createRewardPage(parent)
    pic(parent, "bp_scroll.png", 568, 285, 0)

    pic(parent, "bp_rope.png", 642, 464, 1, 0.94)
    pic(parent, "bp_rope_vip.png", 642, 254, 1, 0.94)
    self:createLevelSlider(parent)

    spr(parent, "xyzy_9.png", 156, 402, 2, 0.80)
    fancy(parent, "Miễn Phí", "white", 21, 156, 402, 0.5, 5)

    spr(parent, "xyzy_9.png", 156, 192, 2, 0.80)
    fancy(parent, "Cao Cấp", "gold", 21, 156, 192, 0.5, 5)

    if self.mInfo.Premium then
        fancy(parent, "Đã mở", "green", 16, 156, 154, 0.5, 5)
    else
        ink(parent, "Bùa phong ấn", 156, 154, 16, 0.5, nil, 5)
    end

    -- Mũi tên: nhảy 5 cấp, ngoài ra vuốt ngang được
    spr(parent, "c_59.png", 226, 296, 5, 0.6)
    tapArea(parent, 60, 90, 226, 296, 10, function() self:moveSlider(-5) end)
    spr(parent, "c_29.png", 1054, 296, 5, 0.6)
    tapArea(parent, 50, 90, 1054, 296, 10, function() self:moveSlider(5) end)

    local mascotText = ""
    if (self.mInfo.Level or 0) < self.mInfo.MaxLevel then
        local diff = (self.mInfo.ExpPerLevel or 100) - (self.mInfo.LevelExp or 0)
        mascotText = string.format("Còn %d điểm nữa\nlên cấp %d", diff, (self.mInfo.Level or 0) + 1)
    elseif not self.mInfo.Premium then
        mascotText = "Mở Cao Cấp để\nnhận rương bí ẩn"
    else
        mascotText = (self.mInfo.BoxCount or 0) > 0 and "Có rương bí ẩn kìa,\nmở thử xem!" or string.format("Thêm %d điểm nữa\nđược 1 rương", (self.mInfo.BoxNeed or 150) - (self.mInfo.BoxExp or 0))
    end
    self:createMascot(parent, mascotText)

    if (self.mInfo.CanClaim or 0) > 0 then
        button(parent, "c_77.png", "Nhận Tất Cả", 1010, 44, 1, function()
            self:request("ClaimAll", {})
        end, 5)
    end

    if not self.mInfo.Premium then
        fancy(parent, "Gỡ bùa hàng Cao Cấp:", "white", 17, 712, 44, 1, 5)
        local priceStr = FormatRechargeVnd and FormatRechargeVnd(self.mInfo.PriceVnd or 0) or ""
        button(parent, "c_77.png", "Mở " .. priceStr, 810, 44, 1, function()
            self:buyPremium()
        end, 5)
    end
end

function BattlePassScene:createLevelColumn(node, level)
    local cx = 56
    local row = self.mInfo.Rewards[level] or {}
    
    -- Tạo ô phần thưởng Free và Premium
    self:createRewardTile(node, level, 1, row.Free or "", cx, 288)
    self:createRewardTile(node, level, 2, row.Premium or "", cx, 78)
    
    -- Xử lý dây chuyền cấp độ (Beads) nếu chưa phải cấp max
    local maxLevel = self.mInfo.MaxLevel or 50
    if level < maxLevel then
        local cur = self.mInfo.Level
        if level < cur then
            pic(node, "bp_beads.png", cx + 56, 176, 1)
        elseif level > cur then
            pic(node, "bp_beads_off.png", cx + 56, 176, 1)
        else
            -- Cấp hiện tại: điểm được bao nhiêu thì hạt sáng bấy nhiêu
            pic(node, "bp_beads_off.png", cx + 56, 176, 1)
            local ratio = math.max(0, math.min(1, (self.mInfo.LevelExp or 0) / (self.mInfo.ExpPerLevel or 1)))
            local lit = ratio * 5
            local lastBead = nil
            for k = 1, 5 do
                local part = math.max(0, math.min(1, lit - (k - 1)))
                if part > 0 then
                    local bead = pic(node, "bp_bead.png", cx + 8 + 16 * k, 182, 2)
                    bead:setOpacity(math.floor(90 + 165 * part))
                    lastBead = bead
                end
            end
            if lastBead then -- hạt sáng cuối nhấp nháy
                lastBead:runAction(cc.RepeatForever:create(cc.Sequence:create(
                    cc.ScaleTo:create(0.6, 1.25 / 1.5),
                    cc.ScaleTo:create(0.6, 1 / 1.5)
                )))
            end
        end
    end
    
    -- Viên ngọc hiển thị số cấp
    local cur = self.mInfo.Level
    local gemImg = (level <= cur) and "bp_gem.png" or "bp_gem_off.png"
    pic(node, gemImg, cx, 182, 3, 0.44)
    fancy(node, tostring(level), "white", 21, cx, 182, 0.5, 4)
end

function BattlePassScene:createLevelSlider(parent)
    local viewW = 784
    local itemW = 112
    local count = self.mInfo.MaxLevel or 50
    local minX = viewW - count * itemW - BOX_W
    
    local slider = require("Common.SliderTableView").new({
        width = viewW,
        height = 372,
        isVertical = false,
        selectIndex = 0,
        selItemOnMiddle = false,
        itemCountOfSlider = function() return count + 1 end,
        itemSizeOfSlider = function(_, index) return index == count and BOX_W or itemW, 372 end,
        sliderItemAtIndex = function(_, itemNode, index)
            if not itemNode then return end
            if index == count then
                self:createBoxColumn(itemNode) -- cột cuối: rương bí ẩn sau cấp 50
            else
                self:createLevelColumn(itemNode, index + 1)
            end
        end,
        selectItemChanged = function() end,
        onTouchBegin = function(view, touch)
            self.mTouchStart = touch:getLocation()
            self.mTouchNodeY = view:convertToNodeSpace(self.mTouchStart).y
        end,
        onItemClecked = function(view, index)
            -- Vuốt, hoặc chạm để hãm lúc danh sách đang trôi: không nhận quà
            if (view.mTouchMaxMove or 0) > TAP_SLOP or view.mTouchOnMoving then return end
            if index == count then
                self:openBoxLayer()
            else
                self:onLevelTapped(index + 1, self.mTouchNodeY or 0)
            end
        end
    })
    
    slider:setAnchorPoint(cc.p(0, 0))
    slider:setPosition(cc.p(250, 114))
    parent:addChild(slider, 2)
    self.mSlider = slider
    
    -- Xác định vị trí bắt đầu
    local startX = 0
    if type(self.mSliderX) == "number" then
        startX = self.mSliderX
    else
        -- Tìm cấp độ đầu tiên có lane "ready"
        local targetLevel = nil
        for lvl = 1, count do
            if self:claimState(lvl, 1) == "ready" or self:claimState(lvl, 2) == "ready" then
                targetLevel = lvl
                break
            end
        end
        if not targetLevel then
            targetLevel = (self.mInfo.BoxCount or 0) > 0 and count or self.mInfo.Level or 1
        end
        startX = -(targetLevel - 1) * itemW
    end
    
    if startX < minX then startX = minX end
    if startX > 0 then startX = 0 end
    
    slider:reloadData()
    slider:setContentOffset(cc.p(startX, slider:getContentOffset().y))
end

function BattlePassScene:onLevelTapped(level, nodeY)
    local row = self.mInfo.Rewards[level] or {}
    local lane = nil
    if nodeY > 215 then
        lane = 1
    elseif nodeY < 150 then
        lane = 2
    else
        return
    end
    
    local res = (lane == 1) and row.Free or row.Premium
    if not res or res == "" then
        return
    end
    
    local state = self:claimState(level, lane)
    if state == "ready" then
        self:saveSliderPos()
        self:request("Claim", {level, lane})
    else
        self:showResource(res, "Quà cấp " .. level)
    end
end

function BattlePassScene:saveSliderPos()
    if self.mSlider and not tolua.isnull(self.mSlider) then
        self.mSliderX = self.mSlider:getContentOffset().x
    end
end

function BattlePassScene:moveSlider(columns)
    if not self.mSlider or tolua.isnull(self.mSlider) then return end
    local offset = self.mSlider:getContentOffset()
    local itemW = 112
    local count = self.mInfo.MaxLevel or 50
    local minX = 784 - count * itemW - BOX_W
    
    local currentColumnIndex = math.floor(-offset.x / itemW + 0.5)
    local targetColumnIndex = currentColumnIndex + columns
    local x = -targetColumnIndex * itemW
    
    if x < minX then x = minX end
    if x > 0 then x = 0 end
    
    self.mSlider:setContainerPos(cc.p(x, offset.y), true, true)
end

-- Hiển thị bảng mua điểm bằng Kim Cương
function BattlePassScene:showBuyExp()
    -- Kiểm tra nếu đã đạt cấp tối đa hoặc hết điểm cần mua
    if not self.mInfo or self.mInfo.ExpLeft <= 0 then
        ui.showFlashView({parent = self, text = "Bạn đã đạt cấp cao nhất"})
        return
    end

    local box = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        closeBtnImage = "c_15.png",
        title = "Mua Điểm Chiến Lệnh",
        DIYUiCallback = function(target, bgSprite, bgSize)
            -- Tiêu đề phụ
            ink(bgSprite, "Miễn Phí hay Cao Cấp đều mua được", bgSize.width / 2, bgSize.height - 140, 22, 0.5)

            local buyLevels = {1, 5, 10}
            for i, lv in ipairs(buyLevels) do
                local points = math.min(lv * self.mInfo.ExpPerLevel, self.mInfo.ExpLeft)
                local cost = math.ceil(points * self.mInfo.LevelPriceKc / self.mInfo.ExpPerLevel)
                
                -- Tính vị trí y của dòng
                local y = bgSize.height - 216 - (i - 1) * 86

                -- Nội dung mô tả phụ bên dưới
                local descStr = ""
                if points == self.mInfo.ExpLeft then
                    descStr = "lên thẳng cấp " .. self.mInfo.MaxLevel
                elseif lv == 1 then
                    descStr = "lên 1 cấp"
                else
                    descStr = "lên " .. lv .. " cấp"
                end

                -- Vẽ text điểm
                ink(bgSprite, "+" .. points .. " điểm", 110, y + 14, 28, 0)
                -- Vẽ text mô tả
                ink(bgSprite, descStr, 110, y - 18, 20, 0, cc.c3b(130, 70, 30))

                -- Icon kim cương
                spr(bgSprite, "pay_kc_1.png", bgSize.width - 300, y, 5, 0.22)
                -- Giá kim cương
                ink(bgSprite, tostring(cost), bgSize.width - 268, y, 26, 0)

                -- Nút mua
                button(bgSprite, "c_7.png", "Mua", bgSize.width - 130, y, 0.9, function()
                    target:removeFromParent(true)
                    self:confirmBuyExp(lv, points, cost)
                end)

                -- Nếu hàng trước đã mua đủ số điểm còn thiếu thì ẩn/không hiện các hàng sau (dừng vòng lặp)
                if points >= self.mInfo.ExpLeft then
                    break
                end
            end
        end
    })
    self:addChild(box, 100)
end

-- Xác nhận mua điểm với số lượng và chi phí tính toán
function BattlePassScene:confirmBuyExp(levels, points, cost)
    -- Kiểm tra số dư Kim Cương của người chơi
    if NetworkResData:getPlayerInfo().Diamond < cost then
        ui.showFlashView({parent = self, text = "Không đủ Kim Cương"})
        return
    end

    -- Mở hộp thoại xác nhận thứ hai
    local box = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        closeBtnImage = "c_15.png",
        title = "Mua Điểm Chiến Lệnh",
        leftBtnTitle = TR("取消"),
        rightBtnTitle = TR("确定"),
        rightBtnCallback = function(target)
            target:removeFromParent(true)
            self:request("BuyExp", {levels})
        end,
        DIYUiCallback = function(target, bgSprite, bgSize)
            local msg = string.format("Dùng %d Kim Cương mua %d điểm?", cost, points)
            ink(bgSprite, msg, bgSize.width / 2, bgSize.height / 2 + 40, 28, 0.5)
        end
    })
    self:addChild(box, 100)
end

-- Thông báo khi nhận được điểm kinh nghiệm Chiến Lệnh
function BattlePassScene:notifyGain(oldInfo, newInfo)
    if not oldInfo or not newInfo then
        return
    end

    local gain = newInfo.Exp - oldInfo.Exp
    if gain <= 0 then
        return
    end

    local text = "+" .. gain .. " điểm Chiến Lệnh"
    if newInfo.Level > oldInfo.Level then
        text = text .. ", lên cấp " .. newInfo.Level
    end

    ui.showFlashView({parent = self, text = text})
end

function BattlePassScene:createBoxColumn(node)
    local cx = 84
    pic(node, self.mInfo.Level >= self.mInfo.MaxLevel and "bp_beads.png" or "bp_beads_off.png", 28, 176, 1)
    
    if self.mInfo.BoxCount and self.mInfo.BoxCount > 0 then
        local g = spr(node, "vip_glow.png", cx, 200, 1)
        if g and g.getContentSize then
            local w = g:getContentSize().width
            if w > 0 then
                g:setScale(260 / w)
            end
        end
        g:setColor(cc.c3b(255, 170, 40))
        if g.setBlendFunc then
            g:setBlendFunc(0x302, 0x1)
        end
        g:runAction(cc.RepeatForever:create(cc.Sequence:create(cc.FadeTo:create(0.8, 255), cc.FadeTo:create(0.8, 120))))
        
        local chest = spr(node, "pay_box_1.png", cx, 196, 3, 0.66)
        if chest then
            chest:runAction(cc.RepeatForever:create(cc.Sequence:create(
                cc.RotateTo:create(0.08, -5),
                cc.RotateTo:create(0.08, 5),
                cc.RotateTo:create(0.08, -5),
                cc.RotateTo:create(0.08, 0),
                cc.DelayTime:create(1.1)
            )))
        end
    else
        spr(node, "pay_box_1.png", cx, 196, 3, 0.66)
    end
    
    fancy(node, "Rương Bí Ẩn", "gold", 22, cx, 300, 0.5, 5)
    
    if self.mInfo.Level < self.mInfo.MaxLevel then
        ink(node, "Đạt cấp 50", cx, 104, 18, 0.5, nil, 5)
        ink(node, "để bắt đầu tích", cx, 84, 16, 0.5, nil, 5)
    elseif not self.mInfo.Premium then
        ink(node, "Chỉ dành cho", cx, 104, 18, 0.5, nil, 5)
        ink(node, "Cao Cấp", cx, 82, 18, 0.5, nil, 5)
    else
        inkBar(node, 14, 82, 140, (self.mInfo.BoxExp or 0) / (self.mInfo.BoxNeed or 150), 3)
        ink(node, tostring(self.mInfo.BoxExp or 0) .. "/" .. tostring(self.mInfo.BoxNeed or 150), cx, 60, 17, 0.5, nil, 5)
        if self.mInfo.BoxCount and self.mInfo.BoxCount > 0 then
            fancy(node, "Mở " .. self.mInfo.BoxCount .. " rương", "green", 20, cx, 110, 0.5, 5)
        else
            ink(node, "Đủ 150 điểm được 1 rương", cx, 108, 14, 0.5, nil, 5)
        end
    end
end

function BattlePassScene:openBoxLayer()
    local layer = cc.LayerColor:create(cc.c4b(8, 4, 16, 215))
    if ui and ui.registerSwallowTouch then
        ui.registerSwallowTouch({node = layer})
    end
    self:addChild(layer, 90)
    self.mBoxLayer = layer
    
    local root = cc.Node:create()
    root:setPosition(cc.p(display.cx, display.cy))
    if Adapter and Adapter.MinScale then
        root:setScale(Adapter.MinScale)
    else
        root:setScale(1)
    end
    layer:addChild(root)
    
    local closeBtn = ui.newButton({
        normalImage = "c_15.png",
        position = cc.p(500, 262),
        clickAction = function() self:closeBoxLayer() end,
    })
    root:addChild(closeBtn, 30)

    local contentNode = cc.Node:create()
    root:addChild(contentNode, 20)
    self.mBoxContent = contentNode
    
    self.mBoxBusy = false
    if (self.mInfo.BoxCount or 0) > 0 then
        self:openBoxes(false) -- bấm vào rương là mở luôn 1 cái
    else
        self:drawBoxIdle()
    end
end

-- Đóng màn mở rương
function BattlePassScene:closeBoxLayer()
    if self.mBoxLayer and not tolua.isnull(self.mBoxLayer) then
        self.mBoxLayer:removeFromParent()
        self.mBoxLayer = nil
        self:showPage("reward")
    end
end

-- Hàng các món có thể ra
function BattlePassScene:drawBoxPool(content, titleY)
    fancy(content, "Trong rương có thể có", "white", 19, 0, titleY, 0.5, 5)
    local pool = self.mInfo.BoxPool or {}
    local n = #pool
    local step = 104
    for i, row in ipairs(pool) do
        local x = -(n - 1) * step / 2 + (i - 1) * step
        local y = titleY - 62
        resCard(content, row.Res, x, y, 3, 0.72, true)
    end
end

-- Chưa có rương: chỉ xem trong rương có gì
function BattlePassScene:drawBoxIdle()
    local content = self.mBoxContent
    content:removeAllChildren()
    fancy(content, "Rương Bí Ẩn", "gold", 38, 0, 262, 0.5, 5)
    spr(content, "pay_box_1.png", 0, 110, 3, 1)
    fancy(content, "Đủ " .. self.mInfo.BoxNeed .. " điểm sau cấp 50 được 1 rương", "white", 21, 0, -20, 0.5, 5)
    if not self.mInfo.Premium then
        fancy(content, "Chỉ dành cho người đã mở Cao Cấp", "gold", 19, 0, -50, 0.5, 5)
    end
    self:drawBoxPool(content, -90)
    local closeFn = function() self:closeBoxLayer() end
    button(content, "c_7.png", "OK", 0, -262, 0.95, closeFn, 10)
end

-- Mở 1 rương, hoặc tất cả khi all = true
function BattlePassScene:openBoxes(all)
    if self.mBoxBusy then return end
    self.mBoxBusy = true
    local content = self.mBoxContent
    content:removeAllChildren()
    fancy(content, "Rương Bí Ẩn", "gold", 38, 0, 262, 0.5, 5)
    local chest = spr(content, "pay_box_1.png", 0, 60, 3, 1.15)
    chest:runAction(cc.RepeatForever:create(cc.Sequence:create(cc.RotateTo:create(0.07, -7), cc.RotateTo:create(0.07, 7))))
    
    HttpRequest("BattlePass", all and "OpenAllBox" or "OpenBox", {}, function(response)
        self.mBoxBusy = false
        if tolua.isnull(self) or not self.mBoxLayer or tolua.isnull(self.mBoxLayer) then return end
        if not response or response.Status ~= 0 or type(response.Value) ~= "table" then
            ui.showFlashView({parent = self, text = tostring((response and (response.Message or response.Msg)) or "Không mở được rương")})
            self:closeBoxLayer()
            return
        end
        self.mInfo = response.Value
        content:runAction(cc.Sequence:create(cc.DelayTime:create(0.5), cc.CallFunc:create(function()
            if not tolua.isnull(content) then
                self:showBoxPrize(response.Value.Prize or "", response.Value.Opened or 1)
            end
        end)))
        if self.mBkgLayer and self.mBkgLayer.refreshPlayerAttrs then
            self.mBkgLayer:refreshPlayerAttrs()
        end
    end)
end

-- Hiện món nhận được, nút OK và Mở Tất Cả
function BattlePassScene:showBoxPrize(prize, opened)
    local content = self.mBoxContent
    content:removeAllChildren()
    local list = parseRes(prize)
    local titleText = (opened > 1 and "Mở " .. opened .. " rương nhận được" or "Bạn nhận được")
    fancy(content, titleText, "gold", 34, 0, 262, 0.5, 5)
    
    local g = spr(content, "vip_glow.png", 0, 60, 1)
    local sSize = g:getContentSize()
    if sSize.width > 0 then
        g:setScale(620 / sSize.width)
    end
    g:setColor(cc.c3b(255, 170, 40))
    g:setBlendFunc(0x302, 0x1)
    g:runAction(cc.RepeatForever:create(cc.Sequence:create(cc.FadeTo:create(0.9, 255), cc.FadeTo:create(0.9, 150))))
    
    local closeFn = function() self:closeBoxLayer() end
    
    if #list == 1 then
        spr(content, "pay_box_2.png", 0, 30, 2, 1.25)
        local card = resCard(content, prize, 0, 75, 4, 1.25, true)
        card:setScale(0.2)
        card:runAction(cc.EaseBackOut:create(cc.ScaleTo:create(0.35, 1.25)))
    else
        spr(content, "pay_box_2.png", 0, -30, 2, 0.8)
        local total = #list
        local rows = {}
        if total <= 5 then
            table.insert(rows, list)
        else
            local row1, row2 = {}, {}
            for i, it in ipairs(list) do
                if i <= 5 then table.insert(row1, it) else table.insert(row2, it) end
            end
            table.insert(rows, row1)
            table.insert(rows, row2)
        end
        
        local startY = (#rows > 1) and 140 or 90
        local stepX = 130
        local stepY = 120
        
        for rIdx, rowList in ipairs(rows) do
            local y = startY - (rIdx - 1) * stepY
            local n = #rowList
            for i, it in ipairs(rowList) do
                local x = -(n - 1) * stepX / 2 + (i - 1) * stepX
                local resStr = string.format("%d,%d,%d", it.sub, it.modelId, it.num)
                resCard(content, resStr, x, y, 4, 0.95, true)
            end
        end
    end
    
    if self.mInfo.BoxCount and self.mInfo.BoxCount > 0 then
        button(content, "c_7.png", "OK", -130, -236, 1, closeFn, 10)
        button(content, "c_77.png", "Mở Tất Cả (" .. self.mInfo.BoxCount .. ")", 130, -236, 1, function()
            self:openBoxes(true)
        end, 10)
    else
        button(content, "c_7.png", "OK", 0, -236, 1, closeFn, 10)
    end
end

-- Mua hàng Cao Cấp bằng tiền: cùng màn thanh toán VietQR với gói nạp và thẻ tháng
function BattlePassScene:buyPremium()
    LoadingWait:begin(self)
    HttpRequest("PlayerCharge", "CreateVietQROrder", {
        ProductId = "com.inuyasha.battlepass",
        CardId = 0,
        ChargePoint = 0,
        IsMonthCard = false,
    }, function(response)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if not response or response.Status ~= 0 or type(response.Value) ~= "table" then
            ui.showFlashView({
                parent = self,
                text = tostring((response and (response.Message or response.Msg)) or "Không tạo được đơn, vui lòng thử lại!"),
            })
            return
        end
        local layer = require("Store.VietQRPayLayer").new({
            order = response.Value,
            onSuccess = function()
                if not tolua.isnull(self) then
                    self.mBkgLayer:refreshPlayerAttrs()
                    self:request("GetInfo", {})
                end
            end,
        })
        self:addChild(layer, 200)
    end)
end

local Ctrl = require("Common.Ctrl")
local DailyTasksLayer = require("Task.DailyTasksLayer")

local DailyNode = class("BattlePassDailyNode", function() return cc.Node:create() end)

-- Dùng lại phần xử lý của màn NV Ngày cũ, chỉ thay cách vẽ
for _, name in ipairs({
    "createTaskListOnce", "ceateScoreProcess", "getBoxImageByStatus", 
    "getTasksTotalScore",
}) do
    DailyNode[name] = DailyTasksLayer[name]
end

-- Constructor của DailyNode
function DailyNode:ctor(scene)
    self.mScene = scene
    self.mOnEnterTransitionFinished = true
    
    -- Hình nền và khay
    pic(self, "bp_scroll.png", 568, 285, 0)
    pic(self, "bp_tray.png", 568, 54, 0)
    
    -- Thanh tiến trình và rương thưởng
    self.mProgressNode = self:ceateScoreProcess()
    self.mProgressNode:setAnchorPoint(cc.p(0, 0.5))
    self.mProgressNode:setScale(0.88)
    self.mProgressNode:setPosition(150, 24)
    self:addChild(self.mProgressNode, 3)
    
    -- Slider danh sách nhiệm vụ
    local Slider = require("Common.SliderTableView")
    self.mTaskList = Slider.new({
        width = 980, 
        height = 350, 
        isVertical = true, 
        selectIndex = 1, 
        selItemOnMiddle = false, 
        itemCountOfSlider = function() 
            return self.mOpennedTask and #self.mOpennedTask or 0 
        end, 
        itemSizeOfSlider = function() 
            return 980, 70 
        end, 
        sliderItemAtIndex = function(sliderView, itemNode, index)
            if not self.mOpennedTask then return end
            local task = self.mOpennedTask[index + 1]
            if itemNode and task then
                self:createTaskItem(task, itemNode)
                if self.mTasksInfo and self.mTasksInfo[task.ID] and itemNode.setInfo then
                    itemNode:setInfo(self.mTasksInfo[task.ID])
                end
            end
        end
    })
    self.mTaskList:setAnchorPoint(cc.p(0.5, 0))
    self.mTaskList:setPosition(568, 110)
    self:addChild(self.mTaskList, 2)
    
    -- Nút xong tất cả: cùng điều kiện với màn NV Ngày cũ, ẩn cho tới khi còn việc chưa xong
    local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eOneKeyAllDaliyTask)
    local canAll = NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP)
        and NetworkResData:moduleIsOpenInServer(ModuleSub.eOneKeyAllDaliyTask)
        and (isOpen or (NetworkResData:getPlayerInfo().Vip or 0) >= (retInfo.advancedOpenVIPLv or 99) - 3)
    if canAll then
    self.mBtnDoneAll = button(self, "c_7.png", "Xong Tất Cả", 1010, 514, 0.85, function() 
        self:onOneKeyDoneBtnClicked() 
    end, 6)
    self.mBtnDoneAll:setVisible(false)
    end
    
    -- Gọi request lấy thông tin nhiệm vụ
    self:requestTaskInfo()
end

-- Xử lý click rương thưởng
function DailyNode:onBtnBoxesClicked(btn)
    local proxy = setmetatable({
        getParent = function() return self.mScene end,
        requestTaskInfo = function(s) 
            if not tolua.isnull(self) then 
                self:requestTaskInfo() 
            end 
        end
    }, {__index = self})
    DailyTasksLayer.onBtnBoxesClicked(proxy, btn)
end

function DailyNode:onOneKeyDoneBtnClicked()
    local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eOneKeyAllDaliyTask)
    if not isOpen then
        return ui.showFlashView({parent = self.mScene, text = retInfo.openMessage})
    end
    local proxy = setmetatable({
        addChild = function(_, box) self.mScene:addChild(box, 100) end,
        requestDoneAllTask = function() self:requestDoneAllTask() end,
    }, {__index = self})
    DailyTasksLayer.onOneKeyDoneBtnClicked(proxy)
end

-- Thanh điểm của 5 rương: cùng kiểu nét cọ, thay phần xanh vuông của màn cũ
function DailyNode:drawChestBar(credit)
    local bar = self.mProgressNode
    if bar.mProgressTimer then bar.mProgressTimer:setVisible(false) end
    if bar.mProgressLabel then bar.mProgressLabel:setLocalZOrder(5) end
    if self.mChestInk then self.mChestInk:removeFromParent() end
    local size = bar:getContentSize()
    self.mChestInk = inkBar(bar, 6, size.height / 2, size.width - 12, credit / math.max(1, self:getTasksTotalScore()), 1, true)
end

-- Gọi máy chủ rồi vẽ lại danh sách; okText: câu báo khi thành công
function DailyNode:callTask(method, args, okText)
    LoadingWait:begin(self.mScene)
    HttpRequest("DailyTaskInfo", method, args, function(result)
        LoadingWait:ends()
        if tolua.isnull(self) or not result or result.Status ~= 0 or not result.Value then return end
        if okText then ui.showFlashView({parent = self.mScene, text = okText}) end
        self:responseTaskInfo(result)
    end)
end

function DailyNode:requestGetCredit(id) self:callTask("GetCredit", {id}) end
function DailyNode:requestDoneOneTask(id) self:callTask("OneKeyDone", {id}) end
function DailyNode:requestDoneAllTask() self:callTask("OneKeyAllDone", nil) end

-- Override requestTaskInfo
function DailyNode:requestTaskInfo()
    LoadingWait:begin(self.mScene)
    HttpRequest("DailyTaskInfo", "GetDaliyTaskInfo", nil, function(result)
        if tolua.isnull(self) then 
            LoadingWait:ends() 
            return 
        end
        if result and result.Value then 
            self.mRPlayerLv = result.Value.RPlayerLv 
        end
        self:responseTaskInfo(result)
    end)
end

-- responseTaskInfo
function DailyNode:responseTaskInfo(result)
    if tolua.isnull(self) then
        LoadingWait:ends()
        return
    end
    local old = self.mCredit
    DailyTasksLayer.responseTaskInfo(self, result)
    if result and result.Status == 0 and result.Value then
        self:drawChestBar(tonumber(result.Value.TotalCredit) or 0)
    end
    if result and result.Status == 0 and result.Value and result.Value.TotalCredit then
        self.mCredit = result.Value.TotalCredit
        if old ~= nil and old ~= self.mCredit then
            self.mScene:reloadHeader()
        end
    end
end

-- Tạo từng item nhiệm vụ
function DailyNode:createTaskItem(task, item)
    -- Xóa nội dung cũ nếu có tái sử dụng itemNode
    item:removeAllChildren()
    
    pic(item, "bp_row.png", 490, 35, 0)
    
    local playerInfo = NetworkResData:getPlayerInfo()
    ink(item, task.name, 34, 46, 22, 0)
    ink(item, task.intro, 34, 22, 16, 0)
    
    local progressNode = cc.Node:create()
    item:addChild(progressNode, 3)

    ink(item, "+" .. tostring(task.outputCredit or 0) .. " điểm", 560, 46, 19, 0, cc.c3b(176, 30, 30))
    local goldVal = (task.goldFactor or 0) * (playerInfo.Lv or 1)
    ink(item, "Vàng: " .. tostring(goldVal), 560, 22, 16, 0)
    
    local goBtn, doneBtn, getBtn, stamp
    
    -- Logic nút bấm theo ngữ cảnh cũ
    local isOpenOpenKey, retInfoKey = NetworkResData:modulePlayerIsOpen(ModuleSub.eOneKeySingleDaliyTask)
    local isVisibleVip = (playerInfo.Vip or 0) >= ((retInfoKey.advancedOpenVIPLv or 99) - 3)
    
    local isOpenTask, retInfoTask = NetworkResData:modulePlayerIsOpen(task.moduleID)
    local goBtnText = "Đi Làm"
    if not isOpenTask then
        goBtnText = string.format("Cấp %s mở", retInfoTask.openLv)
    end
    
    local isVipServerOpen = NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP)
    
    if NetworkResData:moduleIsOpenInServer(ModuleSub.eOneKeySingleDaliyTask) and isVisibleVip and isOpenTask and isVipServerOpen then
        doneBtn = button(item, "c_7.png", "Xong Ngay", 780, 35, 0.68, function()
            local isOpenChk, retInfoChk = NetworkResData:modulePlayerIsOpen(ModuleSub.eOneKeySingleDaliyTask)
            if not isOpenChk then
                return ui.showFlashView{parent = self.mScene, text = retInfoChk.openMessage}
            end
            local messageBox = require("Common.MessageBoxLayer").new({
                bgImage         = "c_43.png",
                closeBtnImage   = "c_15.png",
                title           = TR("一键完成任务"),
                leftBtnTitle    = TR("取消"),
                rightBtnTitle   = TR("确定"),
                rightBtnCallback = function(target)
                    local consume = AnalysisStrResList(task.oneKeySingleTask)[1]
                    if not Ctrl.isItemEnough{type = consume.resourcetypeSub, modelId = consume.modelId, value = consume.count} then
                        return
                    end
                    self:requestDoneOneTask(task.ID)
                    target:removeFromParent(true)
                end,
                DIYUiCallback   = function(target, bgSprite, bgSize)
                    local consume = AnalysisStrResList(task.oneKeySingleTask)[1]
                    local img = Ctrl.getItemImage{type = consume.resourcetypeSub, modelId = consume.modelId, size = "icon"}
                    local label = ui.newLabel{
                        text       = string.format(TR("是否使用{%s}{8A0604}%s{000000}完成该任务"), img, consume.count),
                        size       = 30,
                        color      = ColorList.ccBlack,
                        x          = bgSize.width / 2,
                        y          = bgSize.height / 2 + 50,
                        dimensions = cc.size(bgSize.width - 200, bgSize.height - 200),
                    }
                    bgSprite:addChild(label)
                end,
            })
            self.mScene:addChild(messageBox, 100)
        end)
    end
    
    goBtn = button(item, "c_77.png", goBtnText, 900, 35, 0.68, function()
        local isOpenChk, retInfoChk = NetworkResData:modulePlayerIsOpen(task.moduleID)
        if not isOpenChk then
            return ui.showFlashView{parent = self.mScene, text = retInfoChk.openMessage}
        end
        self.mJump2 = task.ID
        ShowSubModule({
            subModuleId = task.moduleID,
            callBack = function()
                if tolua.isnull(self) then
                    game.replaceRootScene(require("OpenActivity.BattlePassScene").new(nil, "day"), "CCtransitionCrossFade", 0.3)
                    return true
                else
                    self:requestTaskInfo()
                end
            end
        })
    end)
    
    getBtn = button(item, "c_7.png", "Nhận", 900, 35, 0.68, function()
        self:requestGetCredit(task.ID)
    end)
    
    stamp = spr(item, "mrrw_1.png", 900, 35, 4, 0.56)
    
    item.setInfo = function(_, info)
        if not info then return end
        local canDraw = (info.CanDrawCredit == true)
        local isDoneStatus = (info.Status == 1 and not canDraw)
        
        if getBtn then getBtn:setVisible(canDraw) end
        if stamp then stamp:setVisible(isDoneStatus) end
        if goBtn then goBtn:setVisible(info.Status ~= 1 and not canDraw) end
        if doneBtn then doneBtn:setVisible(info.Status == 0) end
        
        local curNum = info.Num or 0
        local maxNum = task.loopNum or 1
        progressNode:removeAllChildren()
        inkBar(progressNode, 345, 23, 180, maxNum > 0 and curNum / maxNum or 0, 1)
        ink(progressNode, string.format("%d/%d", curNum, maxNum), 435, 46, 18, 0.5)
    end
end

-- Thêm trang nhiệm vụ vào BattlePassScene
function BattlePassScene:createDailyPage(parent)
    self.mDailyNode = DailyNode.new(self)
    parent:addChild(self.mDailyNode)
end

-- Tải lại Header
function BattlePassScene:reloadHeader()
    HttpRequest("BattlePass", "GetInfo", {}, function(response)
        if not tolua.isnull(self) and response and response.Status == 0 and response.Value and response.Value.Enabled ~= false then
            local old = self.mInfo
            self.mInfo = response.Value
            self:notifyGain(old, self.mInfo)
            if self.createHeader then
                self:createHeader()
            end
        end
    end)
end

function BattlePassScene:createWeekPage(parent)
    -- Nền cuộn giấy
    pic(parent, "bp_scroll.png", 568, 285, 0)
    
    local weeks = self.mInfo and self.mInfo.Weeks or {}
    
    -- Chọn tuần mặc định nếu chưa chọn
    if not self.mWeek then
        self.mWeek = 1
        for i = #weeks, 1, -1 do
            if weeks[i] and weeks[i].Open then
                self.mWeek = i
                break
            end
        end
    end
    
    -- Hiển thị 4 thanh gỗ chọn tuần (y = 440, x = 242 + (w-1)*218)
    for i = 1, #weeks do
        local wData = weeks[i]
        local x = 242 + (i - 1) * 218
        local y = 440
        
        -- Thanh gỗ nền
        local plate = spr(parent, "xyzy_9.png", x, y, 2, 1)
        if plate then
            plate:setScaleX(1.24)
            plate:setScaleY(0.86)
            if i == self.mWeek then
                plate:setColor(cc.c3b(255, 150, 130))
            end
        end
        
        -- Text tên tuần
        local textColor = (i == self.mWeek) and "gold" or "white"
        fancy(parent, "Tuần " .. i, textColor, 20, x, 448, 0.5, 5)
        
        -- Dòng thứ hai: tính số nhiệm vụ hoàn thành hoặc ngày mở
        if wData.Open then
            local doneCount = 0
            local quests = wData.Quests or {}
            for _, q in ipairs(quests) do
                if q.Done then
                    doneCount = doneCount + 1
                end
            end
            local subColor = (doneCount >= 5) and "green" or "white"
            fancy(parent, "xong " .. doneCount .. "/5", subColor, 15, x, 427, 0.5, 5)
        else
            -- Tính ngày mở (Vietnam time UTC+7: +25200)
            local openTime = wData.OpenTime or 0
            local dateStr = os.date("!%d/%m", openTime + 25200)
            fancy(parent, "mở " .. dateStr, "white", 15, x, 427, 0.5, 5)
            pic(parent, "bp_seal_vn.png", x + 80, 440, 6, 0.8)
        end
        
        -- Vùng chạm chọn tuần
        tapArea(parent, 200, 52, x, y, 9, function()
            self.mWeek = i
            self:showPage("week")
        end)
    end
    
    -- Hiển thị danh sách 5 nhiệm vụ của tuần được chọn
    local selectedWeekData = weeks[self.mWeek]
    local quests = selectedWeekData and selectedWeekData.Quests or {}
    
    for k = 1, 5 do
        local q = quests[k]
        local y = 382 - (k - 1) * 62
        
        -- Nền dòng nhiệm vụ
        pic(parent, "bp_row.png", 568, y, 1)
        
        if q then
            -- Tên nhiệm vụ
            ink(parent, q.Name or "", 112, y + 10, 21, 0, nil, 5)
            
            -- Thanh tiến độ nét cọ
            local need = q.Need or 1
            local num = q.Num or 0
            local ratio = math.min(num / need, 1)
            inkBar(parent, 106, y - 15, 430, ratio, 3)
            
            -- Text số lượng
            ink(parent, num .. "/" .. need, 546, y - 15, 17, 0, nil, 5)
            
            -- Trạng thái bên phải
            if selectedWeekData.Open then
                if q.Done then
                    spr(parent, "mrrw_1.png", 960, y, 4, 0.52)
                else
                    ink(parent, "+" .. (q.Xp or 0) .. " điểm", 960, y, 24, 0.5, cc.c3b(176, 30, 30), 5)
                end
            else
                ink(parent, "Chưa mở", 960, y, 20, 0.5, nil, 5)
            end
        end
    end
    
    -- Phần dưới: Tính toán mascot text (tuần đóng tiếp theo)
    local nextClosedWeek = nil
    local currentTime = NetworkResData and NetworkResData:getCurrentTime() or os.time()
    for _, w in ipairs(weeks) do
        if not w.Open then
            nextClosedWeek = w
            break
        end
    end
    
    local mascotText = ""
    if nextClosedWeek then
        local openTime = nextClosedWeek.OpenTime or currentTime
        local diffDays = math.ceil((openTime - currentTime) / 86400)
        if diffDays < 1 then diffDays = 1 end
        mascotText = "Tuần " .. nextClosedWeek.Week .. " mở sau\n" .. diffDays .. " ngày nữa"
    else
        mascotText = "Đã mở đủ 4 tuần,\nlàm bù được nhé!"
    end
    
    self:createMascot(parent, mascotText)
    
    -- Ghi chú góc dưới bên phải
    fancy(parent, "Tuần đã mở làm được tới hết mùa, xong tự cộng điểm", "white", 18, 1080, 44, 1, 5)
end

return BattlePassScene
