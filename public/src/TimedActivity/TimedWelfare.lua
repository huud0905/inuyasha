--[[
-- 文件名：TimedWelfare.lua
-- 描述：福利多多活动
-- 创建人：杨科
-- 创建时间：2015.06.09
--]]

local Ctrl = require("Common.Ctrl")
local tickCache = require("Common.TimeTickCache")

--[[
竞技场：活动期间内，决斗挑战可以获得双倍声望
斗武大会：活动期间内，挑战斗武大会可以获得双倍武勋
勇闯金库：活动期间内，挑战勇闯金库金币收益增加xx%
合成暴击：活动期间内，xx颜色装备合成会有概率出现暴击，得到多个装备
召唤暴击：活动期间内，装备召唤出现xx颜色装备时，有概率出现暴击，得到多个装备
--]]

-- Số nguyên thì viết không có phần thập phân
local function numText(value)
    value = tonumber(value) or 0
    if value == math.floor(value) then return string.format("%d", value) end
    return tostring(value)
end

-- Danh sách món rơi và tỉ lệ, lấy đúng bảng máy chủ đang chạy
local function dropText(extraInfo)
    local lines = {}
    for _, row in ipairs(extraInfo["Drops"] or {}) do
        local names = {}
        for _, one in ipairs(splitStrBySep(row.R, "||")) do
            local part = splitStrBySep(one, ",")
            table.insert(names, string.format("%s x%s", GetResourceName(tonumber(part[1]), tonumber(part[2])), numText(part[3])))
        end
        table.insert(lines, string.format("%s (%s%%)", table.concat(names, ", "), numText(row.P)))
    end
    return table.concat(lines, "; ")
end

-- 福利多多活动
local WelfareActivity = {
    -- 福利多多-竞技场
    [ModuleSub.eTimedWelfareMaxJJC] = function(extraInfo)
        local times = numText(extraInfo["RefNum"])
        local subject = string.format("Danh Vọng x%s", times)
        local intro = string.format("Trong thời gian sự kiện, mỗi trận Quyết Đấu nhận Danh Vọng gấp %s lần.", times)
        return subject, intro, ModuleSub.eChallengeArena
    end,
    -- 福利多多-斗武大会
    [ModuleSub.eTimedWelfareMaxDWDH] = function(extraInfo)
        local times = numText(extraInfo["RefNum"])
        local subject = string.format("Điểm Đấu Võ x%s", times)
        local intro = string.format("Trong thời gian sự kiện, mỗi trận thắng Đấu Võ nhận điểm đổi quà gấp %s lần.", times)
        return subject, intro, ModuleSub.eChallengeWrestle
    end,

    -- 福利多多-勇闯金库
    [ModuleSub.eTimedWelfareMaxYCJK] = function(extraInfo)
        local more = numText((tonumber(extraInfo["RefNum"]) or 100) - 100)
        local subject = string.format("Vàng tăng %s%%", more)
        local intro = string.format("Trong thời gian sự kiện, Vàng nhận ở Kho Vàng tăng thêm %s%%, gồm cả rương và quà vượt hết ải.", more)
        return subject, intro, ModuleSub.eChallengeGGZJ
    end,
    -- 福利多多-装备召唤打折
    [ModuleSub.eTimedWelfareMaxEquip] = function(extraInfo)
        local off = numText(100 - (tonumber(extraInfo["RefNum"]) or 100))
        local subject = string.format("Triệu Hồi Trang Bị giảm %s%%", off)
        local intro = string.format("Trong thời gian sự kiện, Triệu Hồi Trang Bị giảm giá %s%%.", off)
        return subject, intro, ModuleSub.eEquipRecruit
    end,
    -- 福利多多-主将召唤打折
    [ModuleSub.eTimedWelfareMaxHero]          = function(extraInfo)
        local off = numText(100 - (tonumber(extraInfo["RefNum"]) or 100))
        local subject = string.format("Chiêu Mộ Tướng giảm %s%%", off)
        local intro = string.format("Trong thời gian sự kiện, Chiêu Mộ Tướng giảm giá %s%%.", off)
        return subject, intro, ModuleSub.eHeroRecruit
    end,
    -- 福利多多-装备合成暴击
    [ModuleSub.eTimedWelfareEquipCompareCrid] = function(extraInfo)
        local times = extraInfo["RefNum"]
        local subject = TR("装备合成暴击")
        local intro = TR("活动期间内，")

        -- 会出现暴击的品质
        local qualitys = string.split(times, ",")
        local colors = {}
        local inserted = {}
        for _, v in ipairs(qualitys) do
            local colorLv = getColorLvByQuality(tonumber(v))
            local clr, c3b = colorLV2Text(colorLv)

            if not inserted[clr] then
                table.insert(colors, string.format("{%s}%s", c3b, clr))
                inserted[clr] = true
            end
        end

        intro = intro .. table.concat(colors, "、") .. TR("{FFFFFF}颜色装备时，有概率出现暴击，得到多个装备")
        return subject, intro, ModuleSub.eEquipCompare
    end,
    -- 福利多多-装备召唤暴击
    [ModuleSub.eTimedWelfareEquipCallCrid] = function(extraInfo)
        local times = extraInfo["RefNum"]
        local subject = TR("装备召唤暴击")
        local intro = TR("活动期间内，装备召唤出现")
        -- 会出现暴击的品质
        local qualitys = string.split(times, ",")
        local colors = {}
        local inserted = {}
        for _, v in ipairs(qualitys) do
            local colorLv = getColorLvByQuality(tonumber(v))
            local clr, c3b = colorLV2Text(colorLv)

            if not inserted[clr] then
                table.insert(colors, string.format("{%s}%s", c3b, clr))
                inserted[clr] = true
            end
        end
        intro = intro .. table.concat(colors, "、") .. TR("{FFFFFF}颜色装备时，有概率出现暴击，得到多个装备")
        return subject, intro, ModuleSub.eEquipRecruit
    end,
    -- 福利多多-血战妖域战功翻倍
    [ModuleSub.eTimedWelfareMaxBDD] = function(extraInfo)
        local times = numText(extraInfo["RefNum"])
        local subject = string.format("Chiến Công x%s", times)
        local intro = string.format("Trong thời gian sự kiện, Chiến Công nhận ở Mộ Thần Binh gấp %s lần, gồm cả Vượt Ải Nhanh và rương sao.", times)
        return subject, intro, ModuleSub.ePracticeBloodyDemonDomain
    end,
    -- 4431: đánh Yêu Vương rơi thêm đồ
    [ModuleSub.eTimedBossDrop] = function(extraInfo)
        local intro = string.format("Mỗi lượt đánh Yêu Vương có thể rơi thêm: %s. Đánh Toàn Lực tính 3 lượt.", dropText(extraInfo))
        return "Yêu Vương rơi thêm quà", intro, ModuleSub.eBattleBoss
    end,
    -- 4433: đánh Ải Thường rơi thêm đồ
    [ModuleSub.eTimedHolidayDrop] = function(extraInfo)
        local intro = string.format("Mỗi trận thắng hoặc lượt quét Ải Thường có thể rơi thêm: %s.", dropText(extraInfo))
        return "Ải Thường rơi thêm quà", intro, ModuleSub.eBattleNormal
    end,
}

local TimedWelfare = class("TimedWelfare", function()
    return Ctrl.newNode()
end)

function TimedWelfare:ctor(params)
    self.mParams = params

    if params.endDate then
        tickCache:setTick("TimedWelfare.EndDate", params.endDate - NetworkResData:getCurrentTime())
    end

    self:setContentSize(params.size)

    self:createUI(params)
end

function TimedWelfare:createUI(params)
    local offsetY = 30
    local fontSize = 25

    -- 充值按钮
    local btnRecharge = ui.newButton({
        normalImage = "c_77.png",
        text        = TR("立即充值"),
        clickAction = function()
            params.rechargeHandler()
        end
    })
    btnRecharge:setPosition(params.size.width - 100, params.size.height - offsetY)
    self:addChild(btnRecharge, 1)

    -- 小点点
    local tmpSprite = cc.Sprite:create("jchd_4.png")
    tmpSprite:setPosition(25, params.size.height - offsetY)
    self:addChild(tmpSprite)
    local tmpLabel = ui.newLabel{
        text        = TR("活动倒计时:"),
        font        = _FONT_PANGWA,
        color       = ColorList.ccGold,
        size        = fontSize,
        x           = 195,
        y           = params.size.height - offsetY,
        needOutLine = true,
    }
    tmpLabel:setAnchorPoint(cc.p(1, 0.5))
    self:addChild(tmpLabel)

    -- 倒计时时间底图
    local tmpSprite = ui.newScale9Sprite("jchd_5.png")
    tmpSprite:setContentSize(cc.size(215, 36))
    tmpSprite:align(display.LEFT_CENTER, 200, params.size.height - offsetY)
    self:addChild(tmpSprite)

    -- 倒计时时间
    self.mEndTimeLabel = ui.newLabel({
        font  = _FONT_PANGWA,
        color = cc.c3b(0, 255, 255),
        size  = fontSize,
        x     = 215,
        y     = params.size.height - offsetY,
    })
    self.mEndTimeLabel:setAnchorPoint(cc.p(0, 0.5))
    self:addChild(self.mEndTimeLabel)

    self:onTimer()

    -- 底部偏移
    local offsetBottom = (params.size.height / 2 - 280) > 0 and (params.size.height / 2 - 280) or 0

    -- 背景底图
    local tmpSize = ui.getImageSize("xshd_5.png")
    local bgFrame = cc.Scale9Sprite:create("xshd_3.png")
    local bgFrameSize = cc.size(tmpSize.width + 30, 480)
    bgFrame:setPreferredSize(bgFrameSize)
    bgFrame:setAnchorPoint(cc.p(0, 0))
    bgFrame:setPosition(cc.p(5, 15 + offsetBottom))
    self:addChild(bgFrame, -1)

    -- 顶部图
    local tmpSprite = ui.newSprite("xshd_20.png")
    tmpSprite:setPosition(10, 470)
    tmpSprite:setAnchorPoint(cc.p(0, 1))
    bgFrame:addChild(tmpSprite)

    if params.id and params.extraInfo and WelfareActivity[params.id] then
        local subject, intro, moduleID = WelfareActivity[params.id](params.extraInfo)
        print(subject, intro, moduleID)

        -- 小点点
        local tmpSprite = cc.Sprite:create("jchd_45.png")
        tmpSprite:setPosition(30, bgFrameSize.height - 270)
        bgFrame:addChild(tmpSprite)
        local titleLabel = ui.newLabel{
            text        = subject,
            color       = cc.c3b(255, 212, 95),
            size        = 26,
            x           = 50,
            y           = bgFrameSize.height - 270,
            font        = _FONT_PANGWA,
            needOutLine = true,
        }
        titleLabel:setAnchorPoint(cc.p(0, 0.5))
        bgFrame:addChild(titleLabel)

        local introLabel = ui.newLabel{
            text        = intro,
            size        = 26,
            x           = 50,
            y           = bgFrameSize.height - 300,
            font        = _FONT_PANGWA,
            valign      = ui.TEXT_VALIGN_TOP,
            needOutLine = true,
            dimensions  = cc.size(params.size.width - 260, 100)
        }
        introLabel:setAnchorPoint(cc.p(0, 1))
        bgFrame:addChild(introLabel)

        local btnJump = ui.newButton{
            text = TR("立即前往"),
            normalImage = "c_7.png",
            position = cc.p(params.size.width - 100, bgFrameSize.height - 330),
            clickAction = function()
                ShowSubModule({
                    subModuleId = moduleID,
                })
            end
        }
        bgFrame:addChild(btnJump)
    end
end

function TimedWelfare:onTimer()
    if self.mEndTimeLabel then
        local tick = tickCache:getTick("TimedWelfare.EndDate")
        if tick > 0 then
            self.mEndTimeLabel:setString(formatTime(tick))
        elseif tick == 0 then
            self.mEndTimeLabel:setString(TR("已结束"))
        end
    end
end

return TimedWelfare
