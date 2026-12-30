--[[
    文件名：SkinSpin.lua
    描述：Vòng Quay Skin: các bậc, tỉ lệ và danh sách skin có thể trúng
--]]

require("Config.FashionModel")
require("Config.DemonFashionModel")

local SkinSpin = {}

-- rate: phần vạn, tổng 10000. Trong một bậc, các skin có tỉ lệ bằng nhau.
SkinSpin.TIERS = {
    { name = "Hiếm",        rate = 5500, color = cc.c3b(75, 125, 255) },
    { name = "Sử Thi",      rate = 2700, color = cc.c3b(150, 85, 255) },
    { name = "Huyền Thoại", rate = 1200, color = cc.c3b(235, 70, 225) },
    { name = "Thần Thoại",  rate = 500,  color = cc.c3b(245, 75, 75) },
    { name = "Tân Niên",    rate = 100,  color = cc.c3b(255, 205, 60) },
}

SkinSpin.POOL = {
    { 19010001, 19010002, 19010005, 19010006, 19010007, 19010008, 19010009, 19010010, 19010013, 19010014 },
    { 19010003, 19010004, 19010011, 19010012, 19010015, 19010016 },
    { 29010001, 29010002, 29010003, 29010004, 29010005, 29010006 },
    { 29010007, 29010008, 29010009, 29010010, 29010011, 29010012, 29010013, 29010014, 29010015, 29010016 },
    { 29010017, 29010018, 29010019 },
}

local tierOf = {}
for tier, list in ipairs(SkinSpin.POOL) do
    for _, id in ipairs(list) do
        tierOf[id] = tier
    end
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

-- Bốc một skin theo đúng tỉ lệ đang ghi trên màn hình
function SkinSpin.pick()
    local roll = math.random(1, 10000)
    for tier, info in ipairs(SkinSpin.TIERS) do
        roll = roll - info.rate
        if roll <= 0 then
            local list = SkinSpin.POOL[tier]
            return list[math.random(1, #list)]
        end
    end
    return SkinSpin.POOL[1][1]
end

return SkinSpin
