--[[
    文件名：System.SettingLayer.lua
    描述：游戏设置界面 (3 Tab: Hệ Thống | Đồ Họa & Âm | Chiến Đấu + Thanh chân trang ID/Phiên bản)
    创建人：xiaoxiang
    升级：InuYasha Cross-Platform Settings (Web / Windows / Android / iOS)
-- ]]

local SettingLayer = class("SettingLayer", function()
    local self
    self = require("Common.ModalColorLayer").new({
        color4B = cc.c4b(0, 0, 0, 140),
        title = TR("游戏设置"),
        bgImage = "c_139.png",
        closeBtnImage = "c_15.png",
        titlePos = cc.p(833 * 0.5, 631 - 48),
        closeBtnPos = cc.p(833 - 48, 631 - 46),
        onCloseCallback = function()
            self:removeFromParent()
        end
    })
    return self
end)

local updateFunction

local function getAppVersionText()
    if type(__host_get_app_version) == "function" then
        local ok, v = pcall(__host_get_app_version)
        if ok and type(v) == "string" and v ~= "" then
            return v
        end
    end
    return "r196"
end

local function getPlatformLabel()
    if type(__host_get_platform_name) == "function" then
        local ok, p = pcall(__host_get_platform_name)
        if ok and type(p) == "string" and p ~= "" then
            return p
        end
    end
    return "Web"
end

local function getCurrentGfx()
    if type(__host_get_graphics_quality) == "function" then
        local ok, q = pcall(__host_get_graphics_quality)
        if ok and type(q) == "string" and q ~= "" then
            return q
        end
    end
    return "high"
end

local function getCurrentVfx()
    if type(__host_get_vfx_level) == "function" then
        local ok, v = pcall(__host_get_vfx_level)
        if ok and type(v) == "string" and v ~= "" then
            return v
        end
    end
    if LocalData and type(LocalData.getVfxMode) == "function" then
        return LocalData:getVfxMode()
    end
    return "full"
end

local function getCurrentDisplayRes()
    if type(__host_get_display_resolution) == "function" then
        local ok, r = pcall(__host_get_display_resolution)
        if ok and type(r) == "string" and r ~= "" then
            return r
        end
    end
    if LocalData and type(LocalData.getDisplayRes) == "function" then
        return LocalData:getDisplayRes()
    end
    return "auto"
end

local function getCurrentScreenScale()
    if type(__host_get_screen_scale) == "function" then
        local ok, s = pcall(__host_get_screen_scale)
        if ok and type(s) == "string" and s ~= "" then
            return s
        end
    end
    if LocalData and type(LocalData.getScreenScale) == "function" then
        return LocalData:getScreenScale()
    end
    return "100"
end

function SettingLayer:ctor()
    local w, h = self.mBgSize.width, self.mBgSize.height
    updateFunction = {}
    self.mTabNodes = {}
    self.mTabButtons = {}
    self.mActiveTab = 1

    local playerInfo = NetworkResData and NetworkResData.getPlayerInfo and NetworkResData:getPlayerInfo() or {}
    local serverInfo = NetworkResData and NetworkResData.getServerInfo and NetworkResData:getServerInfo(true) or {}
    local playerId = tostring(playerInfo.PlayerId or "N/A")
    local playerName = tostring(playerInfo.PlayerName or playerInfo.Name or "Người chơi")
    local playerLv = tostring(playerInfo.Lv or 1)
    local serverName = tostring(serverInfo.ServerName or "Máy chủ")

    -- Helper: create labeled text row
    local function addRowLabel(parent, text, x, y, size, color)
        local lbl = ui.newLabel({
            text = text,
            size = size or 21,
            color = color or ColorList.ccBlack,
            font = _FONT_LiSHU,
        })
        lbl:setAnchorPoint(cc.p(0, 0.5))
        lbl:setPosition(x, y)
        parent:addChild(lbl)
        return lbl
    end

    -- Helper: create radio option group
    local function addOptionGroup(parent, options, y, btnScale, fontSize, getter, onSelect)
        local btns = {}
        for _, opt in ipairs(options) do
            local btn = ui.newButton({
                normalImage = "c_84.png",
                text = opt.label,
                color = ColorList.ccWhite,
                outlineColor = ColorList.ccOutline,
                outlineSize = 2,
                fontSize = fontSize or 21,
                position = cc.p(opt.x, y),
                clickAction = function()
                    onSelect(opt)
                    self:updateUserInteface()
                    if opt.toast and opt.toast ~= "" then
                        ui.showFlashView({ parent = self, text = opt.toast })
                    end
                end,
            })
            btn:setScale(btnScale or 0.58)
            parent:addChild(btn)
            btns[opt.key] = btn
        end
        table.insert(updateFunction, { btns, function(map)
            local cur = getter()
            for key, btn in pairs(map) do
                local tex = (tostring(key) == tostring(cur)) and "c_7.png" or "c_84.png"
                if btn.loadTextures then
                    btn:loadTextures(tex, tex)
                end
            end
        end })
        return btns
    end

    -- =========================================================================
    -- 1. Thanh 3 Tab ở trên cùng (Hệ Thống | Đồ Họa & Âm | Chiến Đấu)
    -- =========================================================================
    local tabDefs = {
        { id = 1, label = "Hệ Thống",    x = w * 0.22 },
        { id = 2, label = "Đồ Họa & Âm", x = w * 0.50 },
        { id = 3, label = "Chiến Đấu",   x = w * 0.78 },
    }
    local tabY = h - 106
    for _, td in ipairs(tabDefs) do
        local tabNode = cc.Node:create()
        tabNode:setVisible(td.id == 1)
        self.mBgSprite:addChild(tabNode)
        self.mTabNodes[td.id] = tabNode

        local tBtn = ui.newButton({
            normalImage = td.id == 1 and "c_7.png" or "c_84.png",
            text = td.label,
            color = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            outlineSize = 2,
            fontSize = 23,
            position = cc.p(td.x, tabY),
            clickAction = function()
                self:switchTab(td.id)
            end,
        })
        tBtn:setScale(0.86)
        self.mBgSprite:addChild(tBtn)
        self.mTabButtons[td.id] = tBtn
    end

    -- Top & Bottom thin divider lines
    local topDiv = cc.LayerColor:create(cc.c4b(120, 82, 52, 95), w - 124, 2)
    topDiv:setPosition(62, tabY - 30)
    self.mBgSprite:addChild(topDiv)

    local botDiv = cc.LayerColor:create(cc.c4b(120, 82, 52, 95), w - 124, 2)
    botDiv:setPosition(62, 74)
    self.mBgSprite:addChild(botDiv)

    -- =========================================================================
    -- 2. TAB 1: HỆ THỐNG (Tài khoản, Copy ID, Giftcode nhanh, Cập nhật, Cache)
    -- =========================================================================
    local t1 = self.mTabNodes[1]

    -- Khung thông tin tài khoản
    local infoCard = cc.LayerColor:create(cc.c4b(180, 145, 98, 52), w - 136, 98)
    infoCard:setPosition(68, 376)
    t1:addChild(infoCard)

    addRowLabel(t1, string.format("Nhân vật: %s  (Lv.%s)", playerName, playerLv), 84, 446, 22, cc.c3b(72, 34, 10))
    addRowLabel(t1, string.format("Máy chủ: %s", serverName), 445, 446, 22, cc.c3b(72, 34, 10))

    local idShort = #playerId > 30 and (string.sub(playerId, 1, 28) .. "...") or playerId
    addRowLabel(t1, "ID: " .. idShort, 84, 402, 20, cc.c3b(45, 45, 45))

    local copyIdBtn = ui.newButton({
        normalImage = "c_7.png",
        text = "Sao Chép ID",
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 22,
        position = cc.p(w - 148, 402),
        clickAction = function()
            local ok = false
            if IPlatform and type(IPlatform.getInstance) == "function" then
                local inst = IPlatform:getInstance()
                if inst and type(inst.copyWords) == "function" then
                    local callOk, res = pcall(inst.copyWords, inst, playerId)
                    ok = callOk and (res ~= false)
                end
            end
            if ok then
                ui.showFlashView({ parent = self, text = "Đã sao chép ID: " .. playerId })
            else
                ui.showFlashView({ parent = self, text = "ID nhân vật: " .. playerId })
            end
        end,
    })
    copyIdBtn:setScale(0.70)
    t1:addChild(copyIdBtn)

    -- Nhập Giftcode nhanh
    local giftCard = cc.LayerColor:create(cc.c4b(180, 145, 98, 42), w - 136, 78)
    giftCard:setPosition(68, 282)
    t1:addChild(giftCard)

    addRowLabel(t1, "Giftcode:", 84, 321, 22, cc.c3b(72, 34, 10))

    local giftBox = ui.newEditBox({
        image = "c_71.png",
        size = cc.size(375, 44),
        fontSize = 22,
        fontColor = ColorList.ccBlack,
        placeHolder = "Nhập mã Giftcode...",
        listener = function() end,
    })
    giftBox:setAnchorPoint(cc.p(0, 0.5))
    giftBox:setPosition(195, 321)
    t1:addChild(giftBox)
    self.mGiftEditBox = giftBox

    local claimGiftBtn = ui.newButton({
        normalImage = "c_7.png",
        text = "Nhận Quà",
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 22,
        position = cc.p(w - 148, 321),
        clickAction = function()
            local code = string.trim(tostring(giftBox:getText() or ""))
            if #code == 0 then
                ui.showFlashView({ parent = self, text = "Vui lòng nhập mã Giftcode!" })
                return
            end
            if not string.match(code, "^[%a%d_%-]+$") then
                ui.showFlashView({ parent = self, text = "Mã Giftcode không hợp lệ!" })
                return
            end
            LoadingWait:begin(self)
            HttpRequest("ActiveGift", "ActiveGift", { code }, function(event)
                LoadingWait:ends()
                if tolua.isnull(self) then return end
                if event and event.Status == 0 then
                    giftBox:setText("")
                    local okCtrl, Ctrl = pcall(require, "Common.Ctrl")
                    if okCtrl and Ctrl and type(Ctrl.showRewardList) == "function" and event.Value then
                        pcall(Ctrl.showRewardList, event.Value)
                    end
                    ui.showFlashView({ parent = self, text = "Đổi Giftcode thành công!" })
                end
            end)
        end,
    })
    claimGiftBtn:setScale(0.70)
    t1:addChild(claimGiftBtn)

    -- Hàng nút Hệ Thống: Kiểm Tra Cập Nhật / Xóa Cache / Khôi Phục Mặc Định
    local checkUpdateBtn = ui.newButton({
        normalImage = "c_7.png",
        text = "Cập Nhật",
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 23,
        position = cc.p(w * 0.23, 224),
        clickAction = function()
            local curVer = getAppVersionText()
            if type(__host_check_update_now) == "function" then
                pcall(__host_check_update_now)
            end
            ui.showFlashView({ parent = self, text = "Đang kiểm tra cập nhật (hiện tại: " .. curVer .. ")..." })
        end,
    })
    checkUpdateBtn:setScale(0.86)
    t1:addChild(checkUpdateBtn)

    local clearCacheBtn = ui.newButton({
        normalImage = "c_84.png",
        text = "Xóa Cache",
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 23,
        position = cc.p(w * 0.50, 224),
        clickAction = function()
            if type(__host_clear_cache_now) == "function" then
                pcall(__host_clear_cache_now)
            end
            local plat = getPlatformLabel()
            if plat == "Web" then
                ui.showFlashView({ parent = self, text = "Đang xóa bộ nhớ đệm và tải lại..." })
            else
                ui.showFlashView({ parent = self, text = "Đã dọn dẹp bộ nhớ đệm tài nguyên!" })
            end
        end,
    })
    clearCacheBtn:setScale(0.86)
    t1:addChild(clearCacheBtn)

    local defaultBtn = ui.newButton({
        normalImage = "c_84.png",
        text = "Mặc Định",
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 23,
        position = cc.p(w * 0.77, 224),
        clickAction = function()
            LocalData:restoreSetting()
            if type(__host_set_graphics_quality) == "function" then
                pcall(__host_set_graphics_quality, "default")
            end
            self:updateUserInteface()
            ui.showFlashView({ parent = self, text = "Đã khôi phục toàn bộ cài đặt mặc định!" })
        end,
    })
    defaultBtn:setScale(0.86)
    t1:addChild(defaultBtn)

    -- Nút Đổi Tài Khoản / Đăng Xuất
    local switchAccBtn = ui.newButton({
        normalImage = "c_7.png",
        text = "Đổi TK / Đăng Xuất",
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 18,
        size = cc.size(210, 52),
        position = cc.p(w * 0.50, 142),
        clickAction = function()
            local okLayer, AccLayer = pcall(require, "System.AccountSwitchLayer")
            if okLayer and AccLayer then
                self:addChild(AccLayer.new())
            else
                ServerInfo:setLoginInfo()
                ServerInfo:setServerListInfo()
                game.replaceRootScene(require("Login.GameLoginScene").new(), "CCtransitionCrossFade", 0)
            end
        end,
    })
    switchAccBtn:setScale(1.0)
    t1:addChild(switchAccBtn)

    -- =========================================================================
    -- 3. TAB 2: ĐỒ HỌA & ÂM THANH (Audio + FPS + VFX + Ngày/Đêm + Icon + DPR + Scale)
    -- =========================================================================
    local t2 = self.mTabNodes[2]

    -- Row 1 (y = 462): 3 Checkboxes gọn 1 hàng
    local cbDefs = {
        {
            label = "Thông báo", lx = 76, cx = 212,
            onChange = function(_, event) LocalData:setPushEnabled(event ~= 1) end,
            onSync = function(inst) inst:setSelected(LocalData:getPushEnabled()) end,
        },
        {
            label = "Tắt nhạc", lx = 286, cx = 408,
            onChange = function(_, event) LocalData:setMusicEnabled(event == 1) end,
            onSync = function(inst) inst:setSelected(not LocalData:getMusicEnabled()) end,
        },
        {
            label = "Tắt hiệu ứng", lx = 486, cx = 648,
            onChange = function(_, event) LocalData:setEffectEnabled(event == 1) end,
            onSync = function(inst) inst:setSelected(not LocalData:getEffectEnabled()) end,
        },
    }
    for _, cb in ipairs(cbDefs) do
        addRowLabel(t2, cb.label, cb.lx, 462, 20)
        local checkBox = ccui.CheckBox:create()
        checkBox:loadTextureBackGround("c_48.png")
        checkBox:loadTextureBackGroundSelected("c_48.png")
        checkBox:loadTextureFrontCross("c_47.png")
        checkBox:setScale(0.84)
        checkBox:setPosition(cb.cx, 462)
        checkBox:addEventListener(cb.onChange)
        t2:addChild(checkBox)
        table.insert(updateFunction, { checkBox, cb.onSync })
    end

    -- Row 2 (y = 414): Âm lượng Nhạc nền & Hiệu ứng (gọn 2 cột, hiện %)
    addRowLabel(t2, "Nhạc:", 76, 414, 20)
    local musicPctLbl = addRowLabel(t2, "60%", 212, 414, 20, cc.c3b(72, 34, 10))
    musicPctLbl:setAnchorPoint(cc.p(0.5, 0.5))
    table.insert(updateFunction, { musicPctLbl, function(lbl)
        lbl:setString(string.format("%d%%", tonumber(LocalData:getMusicVolume()) or 0))
    end })
    local musMinus = ui.newButton({ normalImage = "c_57.png", position = cc.p(164, 414), clickAction = function()
        local v = math.max(0, (tonumber(LocalData:getMusicVolume()) or 0) - 10)
        LocalData:setMusicVolume(v)
        self:updateUserInteface()
    end })
    musMinus:setScale(0.75)
    t2:addChild(musMinus)
    local musPlus = ui.newButton({ normalImage = "c_58.png", position = cc.p(260, 414), clickAction = function()
        local v = math.min(100, (tonumber(LocalData:getMusicVolume()) or 0) + 10)
        LocalData:setMusicVolume(v)
        self:updateUserInteface()
    end })
    musPlus:setScale(0.75)
    t2:addChild(musPlus)

    addRowLabel(t2, "Âm thanh:", 398, 414, 20)
    local effPctLbl = addRowLabel(t2, "80%", 576, 414, 20, cc.c3b(72, 34, 10))
    effPctLbl:setAnchorPoint(cc.p(0.5, 0.5))
    table.insert(updateFunction, { effPctLbl, function(lbl)
        lbl:setString(string.format("%d%%", tonumber(LocalData:getEffectVolume()) or 0))
    end })
    local effMinus = ui.newButton({ normalImage = "c_57.png", position = cc.p(528, 414), clickAction = function()
        local v = math.max(0, (tonumber(LocalData:getEffectVolume()) or 0) - 10)
        LocalData:setEffectVolume(v)
        self:updateUserInteface()
    end })
    effMinus:setScale(0.75)
    t2:addChild(effMinus)
    local effPlus = ui.newButton({ normalImage = "c_58.png", position = cc.p(624, 414), clickAction = function()
        local v = math.min(100, (tonumber(LocalData:getEffectVolume()) or 0) + 10)
        LocalData:setEffectVolume(v)
        self:updateUserInteface()
    end })
    effPlus:setScale(0.75)
    t2:addChild(effPlus)

    -- Row 3 (y = 362): Khung hình (FPS)
    addRowLabel(t2, "FPS:", 76, 362, 20)
    addOptionGroup(t2, {
        { key = "low",    label = "30 FPS",  toast = "Đồ Họa: Thấp (30 FPS)",      x = 278 },
        { key = "medium", label = "45 FPS",  toast = "Đồ Họa: Vừa (45 FPS)",       x = 406 },
        { key = "high",   label = "60 FPS",  toast = "Đồ Họa: Cao (60 FPS)",       x = 534 },
        { key = "ultra",  label = "120 FPS", toast = "Đồ Họa: Siêu Mượt (120 FPS)", x = 662 },
    }, 362, 0.50, 20, getCurrentGfx, function(opt)
        if type(__host_set_graphics_quality) == "function" then
            pcall(__host_set_graphics_quality, opt.key)
        end
    end)

    -- Row 4 (y = 312): Hiệu ứng chiến đấu (VFX)
    addRowLabel(t2, "Hiệu ứng VFX:", 76, 312, 20)
    addOptionGroup(t2, {
        { key = "full", label = "Đầy Đủ",   toast = "Hiệu ứng VFX: Đầy Đủ",   x = 310 },
        { key = "lite", label = "Giảm Nhẹ", toast = "Hiệu ứng VFX: Giảm Nhẹ", x = 478 },
        { key = "off",  label = "Tắt VFX",  toast = "Hiệu ứng VFX: Tắt",      x = 646 },
    }, 312, 0.62, 21, getCurrentVfx, function(opt)
        LocalData:setVfxMode(opt.key)
        if type(__host_set_vfx_level) == "function" then
            pcall(__host_set_vfx_level, opt.key)
        end
    end)

    -- Row 5 (y = 262): Giao diện Ngày / Đêm
    addRowLabel(t2, "Ngày / Đêm:", 76, 262, 20)
    addOptionGroup(t2, {
        { key = "auto",  label = "Tự Động",  toast = "Ngày/Đêm: Tự động (19h–7h)", x = 310 },
        { key = "day",   label = "Ban Ngày", toast = "Giao diện: Ban Ngày",        x = 478 },
        { key = "night", label = "Ban Đêm",  toast = "Giao diện: Ban Đêm",         x = 646 },
    }, 262, 0.62, 21, function() return LocalData:getDayNightMode() end, function(opt)
        LocalData:setDayNightMode(opt.key)
        if _G.currViewHomeObj and type(_G.currViewHomeObj.refreshDayNightNow) == "function" then
            pcall(_G.currViewHomeObj.refreshDayNightNow, _G.currViewHomeObj)
        end
    end)

    -- Row 6 (y = 212): Cỡ Giao Diện Toàn App (chỉnh icon/popup/màn hình to nhỏ như Windows!)
    addRowLabel(t2, "Cỡ Giao Diện:", 76, 212, 20)
    addOptionGroup(t2, {
        { key = "0.85", label = "Nhỏ 85%",    val = 0.85, toast = "Cỡ Giao Diện Toàn App: Nhỏ (85%)",    x = 310 },
        { key = "1.0",  label = "Chuẩn 100%", val = 1.0,  toast = "Cỡ Giao Diện Toàn App: Chuẩn (100%)", x = 478 },
        { key = "1.12", label = "Lớn 112%",   val = 1.12, toast = "Cỡ Giao Diện Toàn App: Lớn (112%)",   x = 646 },
    }, 212, 0.62, 20, function()
        local sc = tonumber(LocalData:getUiIconScale()) or 1.0
        if sc < 0.92 then return "0.85" elseif sc > 1.05 then return "1.12" end
        return "1.0"
    end, function(opt)
        LocalData:setUiIconScale(opt.val)
        if type(_G.__INU_APPLY_GLOBAL_UI_SCALE__) == "function" then
            pcall(_G.__INU_APPLY_GLOBAL_UI_SCALE__)
        elseif _G.currViewHomeObj and type(_G.currViewHomeObj.applyUiIconScale) == "function" then
            pcall(_G.currViewHomeObj.applyUiIconScale, _G.currViewHomeObj)
        end
    end)

    -- Row 7 (y = 162): Độ Phân Giải / Độ Nét (DPR)
    addRowLabel(t2, "Độ Phân Giải:", 76, 162, 20)
    addOptionGroup(t2, {
        { key = "auto", label = "Auto", toast = "Độ phân giải: Tự động",      x = 278 },
        { key = "0.75", label = "75%",  toast = "Độ phân giải: 75% (Mượt)",   x = 382 },
        { key = "1.0",  label = "100%", toast = "Độ phân giải: 100% (Chuẩn)", x = 486 },
        { key = "1.25", label = "125%", toast = "Độ phân giải: 125% (Nét)",   x = 590 },
        { key = "1.5",  label = "150%", toast = "Độ phân giải: 150% (HD)",    x = 694 },
    }, 162, 0.54, 21, getCurrentDisplayRes, function(opt)
        LocalData:setDisplayRes(opt.key)
        if type(__host_set_display_resolution) == "function" then
            pcall(__host_set_display_resolution, opt.key)
        end
    end)

    -- Row 8 (y = 112): Tỷ Lệ Khung (Scale) + Toàn Màn Hình
    addRowLabel(t2, "Tỷ Lệ Khung:", 76, 112, 20)
    addOptionGroup(t2, {
        { key = "90",  label = "90%",  toast = "Tỷ lệ khung hình: 90%",        x = 286 },
        { key = "95",  label = "95%",  toast = "Tỷ lệ khung hình: 95%",        x = 400 },
        { key = "100", label = "100%", toast = "Tỷ lệ khung hình: 100% (Đầy)", x = 514 },
    }, 112, 0.56, 21, getCurrentScreenScale, function(opt)
        LocalData:setScreenScale(opt.key)
        if type(__host_set_screen_scale) == "function" then
            pcall(__host_set_screen_scale, opt.key)
        end
    end)

    local fsBtn = ui.newButton({
        normalImage = "c_84.png",
        text = "Toàn MH",
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        outlineSize = 2,
        fontSize = 21,
        position = cc.p(654, 112),
        clickAction = function()
            local toggled = false
            if type(__host_toggle_fullscreen) == "function" then
                local ok, res = pcall(__host_toggle_fullscreen)
                toggled = ok and res
            end
            local plat = getPlatformLabel()
            if plat == "Windows" and not toggled then
                ui.showFlashView({ parent = self, text = "Nhấn phím F11 để bật/tắt Toàn Màn Hình trên Windows!" })
            else
                ui.showFlashView({ parent = self, text = toggled and "Đã bật Toàn Màn Hình" or "Đã thoát Toàn Màn Hình" })
            end
            self:updateUserInteface()
        end,
    })
    fsBtn:setScale(0.62)
    t2:addChild(fsBtn)
    table.insert(updateFunction, { fsBtn, function(btn)
        local isFs = false
        if type(__host_is_fullscreen) == "function" then
            local ok, res = pcall(__host_is_fullscreen)
            isFs = ok and res
        end
        local tex = isFs and "c_7.png" or "c_84.png"
        if btn.loadTextures then btn:loadTextures(tex, tex) end
    end })

    -- =========================================================================
    -- 4. TAB 3: CHIẾN ĐẤU (QoL: Tốc độ mặc định, Auto, Số sát thương)
    -- =========================================================================
    local t3 = self.mTabNodes[3]

    addRowLabel(t3, "Tốc Độ Trận Mặc Định:", 82, 412, 22, cc.c3b(72, 34, 10))
    addOptionGroup(t3, {
        { key = "1", val = 1, label = "x1 (Thường)", toast = "Tốc độ trận mặc định: x1", x = 390 },
        { key = "2", val = 2, label = "x2 (Nhanh)",  toast = "Tốc độ trận mặc định: x2", x = 536 },
        { key = "3", val = 3, label = "x3 (Siêu)",   toast = "Tốc độ trận mặc định: x3", x = 682 },
    }, 412, 0.66, 20, function() return tostring(LocalData:getBattleSpeed()) end, function(opt)
        LocalData:setBattleSpeed(opt.val)
    end)

    addRowLabel(t3, "Tự Động Đánh (Auto):", 82, 336, 22, cc.c3b(72, 34, 10))
    addOptionGroup(t3, {
        { key = "true",  val = true,  label = "Bật Auto", toast = "Vào trận: Tự động đánh (Auto)", x = 445 },
        { key = "false", val = false, label = "Thủ Công", toast = "Vào trận: Đánh thủ công",       x = 635 },
    }, 336, 0.72, 21, function() return LocalData:getBattleAuto() and "true" or "false" end, function(opt)
        LocalData:setBattleAuto(opt.val)
    end)

    addRowLabel(t3, "Hiển Thị Sát Thương:", 82, 260, 22, cc.c3b(72, 34, 10))
    addOptionGroup(t3, {
        { key = "true",  val = true,  label = "Hiện Số", toast = "Hiển thị chỉ số sát thương",        x = 445 },
        { key = "false", val = false, label = "Ẩn Số",   toast = "Đã ẩn số sát thương (giảm lag)", x = 635 },
    }, 260, 0.72, 21, function() return LocalData:getShowDamageNum() and "true" or "false" end, function(opt)
        LocalData:setShowDamageNum(opt.val)
    end)

    local tipBg = cc.LayerColor:create(cc.c4b(180, 145, 98, 48), w - 148, 86)
    tipBg:setPosition(74, 122)
    t3:addChild(tipBg)

    local tipLbl = ui.newLabel({
        text = "Mẹo tối ưu máy yếu: Bật VFX Giảm Nhẹ/Tắt + Ẩn Số Sát Thương + 30/45 FPS ở tab Đồ Họa giúp đánh Boss & Bang Chiến mượt hơn rõ rệt.",
        size = 20,
        color = cc.c3b(92, 48, 16),
        font = _FONT_LiSHU,
        dimensions = cc.size(w - 176, 0),
        align = ui.TEXT_ALIGN_LEFT,
    })
    tipLbl:setAnchorPoint(cc.p(0, 0.5))
    tipLbl:setPosition(88, 165)
    t3:addChild(tipLbl)

    -- =========================================================================
    -- 5. Thanh thông tin chân trang (hiện cố định ở cả 3 Tab)
    -- =========================================================================
    local footerLeft = ui.newLabel({
        text = string.format("ID: %s  |  %s", #playerId > 22 and (string.sub(playerId, 1, 20) .. "...") or playerId, serverName),
        size = 18,
        color = cc.c3b(80, 52, 28),
        font = _FONT_LiSHU,
    })
    footerLeft:setAnchorPoint(cc.p(0, 0.5))
    footerLeft:setPosition(72, 46)
    self.mBgSprite:addChild(footerLeft)

    local footerRight = ui.newLabel({
        text = string.format("Phiên bản: %s (%s)", getAppVersionText(), getPlatformLabel()),
        size = 18,
        color = cc.c3b(80, 52, 28),
        font = _FONT_LiSHU,
    })
    footerRight:setAnchorPoint(cc.p(1, 0.5))
    footerRight:setPosition(w - 72, 46)
    self.mBgSprite:addChild(footerRight)

    self:updateUserInteface()
end

function SettingLayer:switchTab(tabId)
    self.mActiveTab = tabId
    for id, node in pairs(self.mTabNodes) do
        node:setVisible(id == tabId)
    end
    for id, btn in pairs(self.mTabButtons) do
        local tex = (id == tabId) and "c_7.png" or "c_84.png"
        if btn.loadTextures then
            btn:loadTextures(tex, tex)
        end
    end
    self:updateUserInteface()
end

function SettingLayer:updateUserInteface()
    for _, v in pairs(updateFunction) do
        v[2](v[1])
    end
end

return SettingLayer
