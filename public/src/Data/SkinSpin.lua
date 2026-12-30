--[[
    文件名：SkinSpin.lua
    描述：Vòng Quay Skin: tên và màu các bậc, thông tin từng skin; skin nào có trong vòng quay và tỉ lệ là do máy chủ gửi
--]]

require("Config.FashionModel")
require("Config.DemonFashionModel")

local SkinSpin = {}

SkinSpin.TIERS = {
    { name = "Hiếm",        color = cc.c3b(75, 125, 255) },
    { name = "Sử Thi",      color = cc.c3b(150, 85, 255) },
    { name = "Huyền Thoại", color = cc.c3b(235, 70, 225) },
    { name = "Thần Thoại",  color = cc.c3b(245, 75, 75) },
    { name = "Tân Niên",    color = cc.c3b(255, 205, 60) },
}

-- Danh sách của máy chủ: { {id, tier, rate}, ... }, rate tính bằng %
SkinSpin.mPool = {}
local tierOf = {}

function SkinSpin.setPool(rows)
    SkinSpin.mPool = {}
    tierOf = {}
    for _, row in ipairs(rows or {}) do
        local id, tier, rate = tonumber(row.Id), tonumber(row.Tier), tonumber(row.Rate)
        -- Bỏ skin mà bản game này chưa có
        if id and SkinSpin.TIERS[tier or 0] and rate and SkinSpin.item(id) then
            table.insert(SkinSpin.mPool, { id = id, tier = tier, rate = rate })
            tierOf[id] = tier
        end
    end
end

-- Tổng tỉ lệ của một bậc, viết gọn: 55, 1.5
function SkinSpin.tierRate(tier)
    local sum = 0
    for _, row in ipairs(SkinSpin.mPool) do
        if row.tier == tier then sum = sum + row.rate end
    end
    return (string.format("%.2f", sum):gsub("%.?0+$", ""))
end

-- Thông tin một skin: tên, ảnh đầu, hình chuyển động, bậc
function SkinSpin.item(id)
    local row = FashionModel.items[id] or DemonFashionModel.items[id]
    if not row then return nil end
    return {
        id = id,
        name = row.name,
        head = row.headerPic .. ".png",
        figure = row.actionPic,
        tier = tierOf[id] or 1,
    }
end

-- Số bản đang có
function SkinSpin.ownCount(id)
    if FashionModel.items[id] then
        return NetworkResData:getHeroFashionCountByModelId(id) or 0
    end
    local count = 0
    for _, v in ipairs(NetworkResData:getDemonFashionList() or {}) do
        if v.ModelId == id then count = count + 1 end
    end
    return count
end

-- Skin để lấp băng quay, theo đúng tỉ lệ thật. Món trúng thì do máy chủ bốc
function SkinSpin.filler()
    local pool = SkinSpin.mPool
    local sum = 0
    for _, row in ipairs(pool) do sum = sum + row.rate end
    local roll = math.random() * sum
    for _, row in ipairs(pool) do
        roll = roll - row.rate
        if roll < 0 then return row.id end
    end
    return pool[#pool] and pool[#pool].id
end

return SkinSpin
