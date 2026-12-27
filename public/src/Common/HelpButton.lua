-- Nút "?" mở bảng mô tả. Lời viết ở Data/HelpText.lua, mỗi màn chỉ khai báo tên mục của mình.

local HelpButton = {}

-- Xử lý tham số 'what' để trả về mảng các dòng nội dung
local function linesOf(what)
    if type(what) == "function" then
        what = what()
    end

    if type(what) == "string" then
        local HelpText = require("Data.HelpText")
        what = HelpText[what]
    end

    if type(what) == "table" and #what > 0 then
        return what
    end

    return nil
end

-- Hiển thị cửa sổ hướng dẫn với nội dung tương ứng
function HelpButton.show(what)
    local lines = linesOf(what)
    if lines then
        ui.showRole(lines)
    end
end

-- Tạo nút hỏi chấm mới
function HelpButton.create(what)
    return ui.newButton({
        normalImage = "zh_4.png",
        clickAction = function()
            HelpButton.show(what)
        end
    })
end

-- Đặt nút hỏi chấm cạnh nút đóng (closeButton)
function HelpButton.beside(closeButton, what, dx, dy)
    if not closeButton or not closeButton:getParent() then
        return nil
    end

    local btn = HelpButton.create(what)

    local size = closeButton:getContentSize()
    local sx, sy = closeButton:getScaleX(), closeButton:getScaleY()
    local anchor = closeButton:getAnchorPoint()
    local x, y = closeButton:getPosition()

    -- Tính tâm của nút đóng
    local cx = x + (0.5 - anchor.x) * size.width * sx
    local cy = y + (0.5 - anchor.y) * size.height * sy

    -- Thiết lập tỷ lệ và vị trí cho nút trợ giúp
    btn:setScale(math.min(sx, sy) * 0.72)

    -- dx, dy tính theo cỡ nút đóng: -1 là sang trái một nút, dy -1 là xuống dưới một nút
    local offsetX = (dx or -0.85) * size.width * sx
    local offsetY = (dy or 0) * size.height * sy
    btn:setPosition(cc.p(cx + offsetX, cy + offsetY))

    -- Thêm vào cùng cha và cùng ZOrder với nút đóng
    closeButton:getParent():addChild(btn, closeButton:getLocalZOrder())

    -- màn Sự Kiện nhúng màn khác thì ẩn cả hai nút của màn đó
    closeButton.mHelpButton = btn

    return btn
end

return HelpButton
