--[[
    文件名：SkinSpin.lua
    描述：Vòng Quay Skin: mỗi đợt một skin làm giải lớn, còn lại là quà mồi. Danh sách và tỉ lệ do máy chủ gửi
--]]

require("Config.FashionModel")
require("Config.DemonFashionModel")
require("Config.GoodsModel")

local SkinSpin = {}

-- Màu thẻ theo bậc, bậc 5 là skin
SkinSpin.COLORS = {
    cc.c3b(75, 125, 255),
    cc.c3b(150, 85, 255),
    cc.c3b(235, 70, 225),
    cc.c3b(245, 75, 75),
    cc.c3b(255, 205, 60),
}

-- Tách "loại,mã,số": tên, hình, số lượng; figure chỉ có ở skin. Bản game chưa có món này thì trả về nil
function SkinSpin.item(res)
    local parts = string.split(tostring(res), ",")
    local kind, id, num = tonumber(parts[1]), tonumber(parts[2]), tonumber(parts[3])
    if not kind or not id or not num then return nil end
    if kind == 1901 or kind == 2901 then -- skin nhân vật chính, skin tướng
        local row = FashionModel.items[id] or DemonFashionModel.items[id]
        if not row then return nil end
        return { id = id, num = 1, name = row.name, image = row.headerPic .. ".png", figure = row.actionPic }
    end
    if kind == ResourcetypeSub.eGold then
        return { id = 0, num = num, name = "Vàng", image = GetPlayerAttrImage(kind, true) }
    end
    local row = GoodsModel.items[id]
    if not row then return nil end
    local pic = tostring(row.pic)
    return { id = id, num = num, name = row.name, image = (pic:find("%D") and pic or "dj_" .. pic) .. ".png" }
end

-- Tên kèm số lượng: Đá Đột Phá x50
function SkinSpin.title(item)
    if item.num <= 1 then return item.name end
    return item.name .. " x" .. FormatLargeNumbersWithDots(tostring(item.num))
end

-- Viết gọn tỉ lệ: 16%, 1.5%
function SkinSpin.rateText(rate)
    return (string.format("%.2f", rate):gsub("%.?0+$", "")) .. "%"
end

-- rows của máy chủ -> { {res, tier, rate, item}, ... }, bỏ món mà bản game này chưa có
SkinSpin.mPool = {}
function SkinSpin.setPool(rows)
    SkinSpin.mPool = {}
    for _, row in ipairs(rows or {}) do
        local tier, rate, item = tonumber(row.Tier), tonumber(row.Rate), SkinSpin.item(row.Res)
        if item and rate and SkinSpin.COLORS[tier or 0] then
            table.insert(SkinSpin.mPool, { res = row.Res, tier = tier, rate = rate, item = item })
        end
    end
end

-- Dòng để lấp băng quay, theo đúng tỉ lệ thật. Món trúng thì do máy chủ bốc
function SkinSpin.filler()
    local pool = SkinSpin.mPool
    local sum = 0
    for _, row in ipairs(pool) do sum = sum + row.rate end
    local roll = math.random() * sum
    for _, row in ipairs(pool) do
        roll = roll - row.rate
        if roll < 0 then return row end
    end
    return pool[#pool]
end

function SkinSpin.ownsSkin(id)
    if FashionModel.items[id] then
        return (NetworkResData:getHeroFashionCountByModelId(id) or 0) > 0
    end
    for _, v in ipairs(NetworkResData:getDemonFashionList() or {}) do
        if v.ModelId == id then return true end
    end
    return false
end

-- Số mảnh skin đang có và số cần để ghép
function SkinSpin.shardCount(shardId)
    local row = GoodsModel.items[shardId]
    local have
    if math.floor(shardId / 10000) == 1508 then
        have = NetworkResData:getDemonFashionDebrisCountByModelId(shardId)
    else
        have = NetworkResData:getGoodsCountByModelId(shardId)
    end
    return tonumber(have) or 0, row and tonumber(row.maxNum) or 200
end

return SkinSpin
