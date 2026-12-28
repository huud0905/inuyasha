--[[
    文件名：InviteFriendLayer.lua
    描述：Mời Bạn Có Quà: mã mời, quà từng mốc, danh sách bạn đã mời
--]]

local InviteFriendLayer = class("InviteFriendLayer", function(params)
    local node = cc.Node:create()
    node:setContentSize(ui.getImageSize(params.background))
    return node
end)

-- Hàm kiểm tra phần tử có trong danh sách hay không
local function has(list, id)
    if not list then return false end
    for _, v in ipairs(list) do
        if tonumber(v) == tonumber(id) then
            return true
        end
    end
    return false
end

-- Tạo nhãn văn bản có viền
local function text(parent, str, x, y, size, color, anchorX, font, maxWidth, plain)
    local lbl = ui.newLabel({
        text = str or "",
        noAutoFormat = true, -- mã mời là dãy số, không chèn dấu chấm
        size = size or 20,
        font = font or _FONT_DEFAULT,
        color = color or cc.c3b(255, 255, 255),
        needOutLine = not plain,
        outlineColor = (not plain) and cc.c3b(0, 0, 0) or nil,
        align = cc.TEXT_ALIGNMENT_LEFT
    })
    lbl:setAnchorPoint(cc.p(anchorX or 0, 0.5))
    lbl:setPosition(cc.p(x, y))
    parent:addChild(lbl)

    if maxWidth then
        local w = lbl:getContentSize().width
        if w > maxWidth then
            lbl:setScale(maxWidth / w)
        end
    end
    return lbl
end

-- Tạo khung Scale9Sprite
local function box(parent, x, y, w, h)
    local sp = ui.newScale9Sprite("xshd_3.png")
    sp:setContentSize(cc.size(w, h))
    sp:setAnchorPoint(cc.p(0, 0))
    sp:setPosition(cc.p(x, y))
    parent:addChild(sp)
    return sp
end

-- Hiển thị danh sách vật phẩm phần thưởng
local function gifts(parent, list, x, y, scale, step)
    if not list then return end
    for i, v in ipairs(list) do
        local card = createCardNode({
            resourceTypeSub = v.ResourceTypeSub or v.resourceTypeSub,
            modelId = v.ModelId or v.modelId,
            num = v.Count or v.count,
            cardShowAttrs = {CardShowAttr.eBorder, CardShowAttr.eNum},
            isTouch = true
        })
        card:setScale(scale or 0.6)
        card:setAnchorPoint(cc.p(0, 0.5))
        card:setPosition(cc.p(x + (i - 1) * (step or 72), y))
        parent:addChild(card)
    end
end

function InviteFriendLayer:ctor(params)
    self.params = params
    self.mSize = self:getContentSize()
    self:request("GetInfo", {})
end

-- Gửi yêu cầu lên server
function InviteFriendLayer:request(method, data, isGift)
    LoadingWait:begin(self.params.parent)
    HttpRequest("Invite", method, data, function(ret)
        LoadingWait:ends()
        if tolua.isnull(self) then return end
        if ret and ret.Status == 0 and type(ret.Value) == "table" then
            self.mData = ret.Value
            self:draw()
            if isGift and ret.Value.BaseGetGameResourceList then
                ShowRewardGoods(ret.Value.BaseGetGameResourceList)
            end
            if self.params.bubbleHandler then
                self.params.bubbleHandler()
            end
        end
    end)
end

-- Vẽ giao diện chính
function InviteFriendLayer:draw()
    if self.mMain then
        self.mMain:removeFromParent()
        self.mMain = nil
    end

    self.mMain = cc.Node:create()
    self:addChild(self.mMain)

    self:drawTop()
    self:drawSteps()
    self:drawFriends()
end

-- Vẽ phần đầu (Mã mời và Nhập mã)
function InviteFriendLayer:drawTop()
    local W, H = self.mSize.width, self.mSize.height
    local topBox = box(self.mMain, 10, H - 84, W - 20, 78)

    local d = self.mData or {}
    local codeStr = tostring(d.Code or "")

    local lblTitle = text(topBox, "Mã mời của bạn:", 24, 39, 24, cc.c3b(255, 226, 120))
    local titleW = lblTitle:getContentSize().width * lblTitle:getScaleX()
    text(topBox, codeStr, 24 + titleW + 14, 39, 36, cc.c3b(255, 255, 255))

    local rightX = W / 2
    local bound = d.Bound or {}
    local state = tonumber(bound.State)
    local canBind = tonumber(d.CanBind)

    if state == 1 then
        local nameStr = tostring(bound.Name or "")
        local svrStr = tostring(bound.Server or "")
        text(topBox, "Bạn được " .. nameStr .. " (S" .. svrStr .. ") mời", rightX, 39, 22, cc.c3b(14, 92, 30), 0, _FONT_DEFAULT, W / 2 - 50, true)
    elseif state == 0 then
        text(topBox, "Đang xác nhận lời mời, khoảng một phút là xong", rightX, 39, 20, cc.c3b(255, 255, 255), 0, _FONT_DEFAULT, W / 2 - 50)
    elseif state and state ~= 0 and canBind ~= 1 then
        local reason = tostring(bound.Reason or "")
        text(topBox, "Lời mời không được duyệt: " .. reason, rightX, 39, 20, cc.c3b(255, 170, 150), 0, _FONT_DEFAULT, W / 2 - 50)
    elseif canBind == 1 then
        local y = 39
        if state then
            -- mã trước chưa được tính cho ai nên được nhập mã khác
            y = 50
            text(topBox, "Mã trước chưa được tính: " .. tostring(bound.Reason or "") .. ". Bạn nhập mã khác nhé.", rightX - 60, 16, 18, cc.c3b(255, 255, 255), 0, _FONT_DEFAULT, W / 2 + 40)
        end
        text(topBox, "Nhập mã mời:", rightX - 60, y, 24, cc.c3b(255, 226, 120))
        local editBox = ui.newEditBox({
            image = "hy_1.png",
            size = cc.size(210, 42),
            fontSize = 24,
            fontColor = ColorList.ccWhite
        })
        editBox:setPosition(cc.p(rightX + 205, y))
        topBox:addChild(editBox)

        local confirmBtn = ui.newButton({
            normalImage = "c_8.png",
            text = "Xác nhận",
            fontSize = 22,
            clickAction = function()
                local rawText = editBox:getText() or ""
                local cleanCode = string.gsub(rawText, "%D", "")
                if cleanCode == "" then
                    ui.showFlashView({text = "Bạn chưa nhập mã"})
                else
                    self:request("Bind", {cleanCode})
                end
            end
        })
        confirmBtn:setScale(0.8)
        confirmBtn:setPosition(cc.p(rightX + 375, y))
        topBox:addChild(confirmBtn)
    else
        text(topBox, "Bạn bè mới tạo nhân vật thì nhập mã này để cùng nhận quà", rightX, 39, 20, cc.c3b(70, 36, 14), 0, _FONT_DEFAULT, W / 2 - 50, true)
    end
end

-- Tính bước ngang giữa các món để không tràn ô
local function rowStep(list, w)
    local n = list and #list or 0
    return math.min(72, (w - 36 - 54) / math.max(1, n - 1))
end

-- Vẽ phần các mốc tiến trình
function InviteFriendLayer:drawSteps()
    local W, H = self.mSize.width, self.mSize.height
    local d = self.mData or {}
    local steps = d.Steps or {}
    local bound = d.Bound or {}
    local state = tonumber(bound.State)
    local w = (W - 40) / 3
    -- người được mời có thêm nút nhận ở cuối ô nên ô cao hơn
    local h = state == 1 and 248 or 210
    self.mStepH = h
    local startY = H - 94 - h

    for i = 1, 3 do
        local step = steps[i]
        if step then
            local x = 10 + (i - 1) * (w + 10)
            local sBox = box(self.mMain, x, startY, w, h)

            local lv = tonumber(step.Lv) or 0
            local days = tonumber(step.Days) or 0
            text(sBox, "Cấp " .. lv .. ", chơi " .. days .. " ngày", w / 2, h - 24, 24, cc.c3b(255, 226, 120), 0.5, _FONT_PANGWA)

            text(sBox, "Người mời nhận", 18, h - 54, 18, cc.c3b(96, 44, 12), 0, _FONT_DEFAULT, w - 36, true)
            gifts(sBox, step.Host, 18, h - 92, 0.6, rowStep(step.Host, w))

            text(sBox, "Bạn mới nhận", 18, h - 130, 18, cc.c3b(14, 92, 30), 0, _FONT_DEFAULT, w - 36, true)
            gifts(sBox, step.Guest, 18, h - 168, 0.6, rowStep(step.Guest, w))

            local stepId = tonumber(step.Id)
            local guestGot = d.GuestGot or {}
            local myLv = tonumber(d.MyLv) or 0
            local myDays = tonumber(d.MyDays) or 0

            if state == 1 then
                local btnImg = "c_183.png"
                local btnText = "Chưa đạt"
                local canClick = false
                local isGot = has(guestGot, stepId)

                if isGot then
                    btnImg = "c_183.png"
                    btnText = "Đã nhận"
                elseif myLv >= lv and myDays >= days then
                    btnImg = "c_8.png"
                    btnText = "Nhận"
                    canClick = true
                else
                    btnImg = "c_183.png"
                    btnText = "Chưa đạt"
                end

                local actionBtn = ui.newButton({
                    normalImage = btnImg,
                    text = btnText,
                    fontSize = 22,
                    clickAction = function()
                        if isGot then return end
                        if canClick then
                            if not checkBagSpace() then return end
                            self:request("DrawGuest", {stepId}, true)
                        else
                            ui.showFlashView({text = "Bạn đang cấp " .. myLv .. ", đã chơi " .. myDays .. " ngày"})
                        end
                    end
                })
                actionBtn:setScale(0.72)
                actionBtn:setPosition(cc.p(w / 2, 24))
                sBox:addChild(actionBtn)
            end
        end
    end
end

-- Vẽ danh sách bạn bè đã mời
function InviteFriendLayer:drawFriends()
    local W, H = self.mSize.width, self.mSize.height
    local boxHeight = H - 112 - (self.mStepH or 210)
    local fBox = box(self.mMain, 10, 8, W - 20, boxHeight)

    local d = self.mData or {}
    local friends = d.Friends or {}
    local maxFriends = tonumber(d.Max) or 0

    local other = tonumber(d.Other) or 0
    local countStr = "Bạn đã mời: " .. #friends .. "/" .. maxFriends
    if other > 0 then
        countStr = countStr .. "  (nhân vật khác của bạn đã mời " .. other .. ")"
    end
    text(fBox, countStr, 16, boxHeight - 20, 22, cc.c3b(255, 226, 120))
    if d.Period then
        text(fBox, "Thời gian: " .. tostring(d.Period), W - 36, boxHeight - 20, 19, cc.c3b(70, 36, 14), 1, _FONT_DEFAULT, nil, true)
    end

    if #friends == 0 then
        local emptyStr = "Chưa có bạn nào. Gửi mã cho bạn bè, nhắc họ nhập trong 24 giờ đầu."
        if maxFriends > 0 and other >= maxFriends then
            emptyStr = "Tài khoản của bạn đã mời đủ " .. maxFriends .. " bạn bằng nhân vật khác."
        end
        text(fBox, emptyStr, (W - 20) / 2, boxHeight / 2, 20, cc.c3b(70, 36, 14), 0.5, _FONT_DEFAULT, nil, true)
    else
        local listView = ccui.ListView:create()
        listView:setDirection(ccui.ScrollViewDir.vertical)
        listView:setBounceEnabled(true)
        listView:setContentSize(cc.size(W - 40, boxHeight - 44))
        listView:setAnchorPoint(cc.p(0, 0))
        listView:setPosition(cc.p(10, 6))
        listView:setItemsMargin(4)
        fBox:addChild(listView)

        local steps = d.Steps or {}
        for _, friend in ipairs(friends) do
            local layout = ccui.Layout:create()
            layout:setContentSize(cc.size(W - 40, 52))

            local fName = tostring(friend.Name or "")
            text(layout, fName, 14, 26, 22, cc.c3b(255, 255, 255), 0, _FONT_DEFAULT, 190)

            local fSvr = tostring(friend.Server or "")
            local fLv = tonumber(friend.Lv) or 0
            local fDays = tonumber(friend.Days) or 0
            text(layout, "S" .. fSvr .. "  ·  cấp " .. fLv .. "  ·  " .. fDays .. " ngày", 215, 26, 19, cc.c3b(70, 36, 14), 0, _FONT_DEFAULT, nil, true)

            local friendGot = friend.Got or {}
            for k, step in ipairs(steps) do
                local stepId = tonumber(step.Id)
                local stepLv = tonumber(step.Lv) or 0
                local stepDays = tonumber(step.Days) or 0

                local btnImg = "c_183.png"
                local btnText = "Mốc " .. k
                local isTaken = has(friendGot, stepId)
                local isReached = (fLv >= stepLv and fDays >= stepDays)

                if isTaken then
                    btnImg = "c_183.png"
                    btnText = "Đã nhận"
                elseif isReached then
                    btnImg = "c_8.png"
                    btnText = "Nhận mốc " .. k
                else
                    btnImg = "c_183.png"
                    btnText = "Mốc " .. k
                end

                local btn = ui.newButton({
                    normalImage = btnImg,
                    text = btnText,
                    fontSize = 20,
                    clickAction = function()
                        if isTaken then return end
                        if isReached then
                            if not checkBagSpace() then return end
                            self:request("Draw", {tostring(friend.Id), stepId}, true)
                        else
                            ui.showFlashView({text = "Cần cấp " .. stepLv .. " và chơi " .. stepDays .. " ngày"})
                        end
                    end
                })
                btn:setScale(0.62)
                btn:setPosition(cc.p(W - 40 - 330 + (k - 1) * 122, 26))
                layout:addChild(btn)
            end

            listView:pushBackCustomItem(layout)
        end
    end
end

return InviteFriendLayer
