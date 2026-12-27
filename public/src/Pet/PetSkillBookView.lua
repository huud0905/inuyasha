local PetSkillBookView = class("PetSkillBookView", function()
    return cc.Node:create()
end)

function PetSkillBookView:ctor(params)
    params = params or {}
    self.mPetId = params.petId
    self.mViewSize = params.viewSize or cc.size(647, 506)
    self.mOnChanged = params.onChanged
    self.mBusy = false

    self:initUI()
end

function PetSkillBookView:initUI()
    self:removeAllChildren()

    local bgSprite = cc.Sprite:create("xcw_08.png")
    bgSprite:setAnchorPoint(cc.p(0.5, 0))
    bgSprite:setPosition(cc.p(760, 13))
    bgSprite:setScale(0.95)
    self:addChild(bgSprite)

    local bgSize = bgSprite:getContentSize()

    local lineSprite = cc.Scale9Sprite:create("c_49.png")
    lineSprite:setPreferredSize(cc.size(408, 40))
    lineSprite:setAnchorPoint(0, 1)
    lineSprite:setPosition(cc.p(0, bgSize.height - 15))
    bgSprite:addChild(lineSprite)

    local titleLabel = ui.newLabel({
        text = "Kỹ năng bị động",
        align = ui.TEXT_ALIGN_CENTER,
        size = 28,
        font = _FONT_PANGWA,
        x = 200,
        y = bgSize.height - 35
    })
    bgSprite:addChild(titleLabel)

    local noteLabel = ui.newLabel({
        text = "Chỉ tác dụng cho Tướng đang mang Sủng Vật này.",
        align = ui.TEXT_ALIGN_CENTER,
        size = 20,
        color = ColorList.ccWhite,
        x = 323,
        y = 38
    })
    bgSprite:addChild(noteLabel)

    local petInfo = NetworkResData:getPet(self.mPetId, false)
    local slotCount = petInfo and PetHelper.getPassiveSkillSlotCount(petInfo.ModelId) or 0

    if slotCount == 0 then
        local emptyTip = ui.newLabel({
            text = "Sủng Vật tư chất từ 10 trở lên mới có ô kỹ năng.",
            dimensions = cc.size(520, 0),
            align = ui.TEXT_ALIGN_CENTER,
            size = 24,
            color = ColorList.ccWhite,
            x = 323,
            y = 250
        })
        bgSprite:addChild(emptyTip)
        return
    end

    local slots = PetHelper.getPassiveSkillSlots(petInfo)
    local startY = 385
    local stepY = 128

    for i = 1, slotCount do
        local y = startY - (i - 1) * stepY
        local rowBg = ccui.Scale9Sprite:create("c_54.png")
        rowBg:setPreferredSize(cc.size(610, 118))
        rowBg:setPosition(cc.p(323, y))
        bgSprite:addChild(rowBg)

        bgSprite:addChild(ui.newSprite("c_3.png"):setPosition(cc.p(78, y)):setScale(1.0))

        local skillId = slots[i] or 0
        if skillId > 0 then
            local skill = PetHelper.getPassiveSkill(skillId)
            if skill and skill.pic then
                bgSprite:addChild(ui.newSprite(skill.pic):setPosition(cc.p(78, y)))
            end

            local nameLabel = ui.newLabel({
                text = skill and skill.name or "",
                size = 24,
                color = ColorList.ccGold,
                x = 138,
                y = y + 22,
                anchorPoint = cc.p(0, 0.5)
            })
            bgSprite:addChild(nameLabel)

            local descLabel = ui.newLabel({
                text = skill and skill.desc or "",
                dimensions = cc.size(270, 0),
                size = 20,
                color = ColorList.ccWhite,
                x = 138,
                y = y - 18,
                anchorPoint = cc.p(0, 0.5)
            })
            bgSprite:addChild(descLabel)

            local replaceBtn = ui.newButton({
                normalImage = "c_7.png",
                text = "Thay",
                fontSize = 22,
                position = cc.p(535, y + 26),
                clickAction = function()
                    self:showPicker(i, skillId)
                end
            })
            replaceBtn:setScale(0.75)
            bgSprite:addChild(replaceBtn)

            local forgetBtn = ui.newButton({
                normalImage = "c_7.png",
                text = "Quên",
                fontSize = 22,
                position = cc.p(535, y - 26),
                clickAction = function()
                    self:confirmForget(i, skillId, skill and skill.name or "")
                end
            })
            forgetBtn:setScale(0.75)
            bgSprite:addChild(forgetBtn)
        else
            local emptyName = ui.newLabel({
                text = "Ô trống",
                size = 24,
                color = ColorList.ccWhite,
                x = 138,
                y = y + 20,
                anchorPoint = cc.p(0, 0.5)
            })
            bgSprite:addChild(emptyName)

            local emptyDesc = ui.newLabel({
                text = "Học một sách kỹ năng để tăng chỉ số",
                size = 20,
                color = ColorList.ccWhite,
                x = 138,
                y = y - 15,
                anchorPoint = cc.p(0, 0.5)
            })
            bgSprite:addChild(emptyDesc)

            local learnBtn = ui.newButton({
                normalImage = "c_7.png",
                text = "Học",
                fontSize = 24,
                position = cc.p(535, y),
                clickAction = function()
                    self:showPicker(i, 0)
                end
            })
            learnBtn:setScale(0.75)
            bgSprite:addChild(learnBtn)
        end
    end
end

function PetSkillBookView:refresh()
    self:initUI()
end

function PetSkillBookView:showPicker(slotIndex, currentSkillId)
    local layer = require("Common.ModalColorLayer").new({
        bgImage = "c_25.jpg",
        closeBtnImage = "c_15.png",
        bgSize = cc.size(700, 520),
        title = "Chọn sách kỹ năng"
    })
    display.getRunningScene():addChild(layer, 200)

    local bgSprite = layer.mBgSprite
    local bgSize = bgSprite:getContentSize()

    local books = PetHelper.getOwnedPassiveBooks() or {}
    local petInfo = NetworkResData:getPet(self.mPetId, false)
    local slots = PetHelper.getPassiveSkillSlots(petInfo)

    local activeTypes = {}
    for idx, sId in ipairs(slots) do
        if sId > 0 and idx ~= slotIndex then
            local sk = PetHelper.getPassiveSkill(sId)
            if sk then
                activeTypes[sk.typeId] = true
            end
        end
    end

    if #books == 0 then
        local noBookLabel = ui.newLabel({
            text = "Bạn chưa có sách kỹ năng nào.\nSách có ở Shop Sủng Vật, Đại Yêu Giáng Thế và Nhiệm Vụ Hội.",
            size = 24,
            color = ColorList.ccBlack,
            align = ui.TEXT_ALIGN_CENTER,
            x = bgSize.width * 0.5,
            y = bgSize.height * 0.5
        })
        bgSprite:addChild(noBookLabel)
        return
    end

    local listView = ccui.ListView:create()
    listView:setDirection(ccui.ScrollViewDir.vertical)
    listView:setBounceEnabled(true)
    listView:setScrollBarEnabled(false)
    listView:setContentSize(cc.size(640, 400))
    listView:setPosition(cc.p(30, 60))
    bgSprite:addChild(listView)

    for _, bookInfo in ipairs(books) do
        local bookId = bookInfo.bookId
        local num = bookInfo.num
        local skill = bookInfo.skill

        local rowLayout = ccui.Layout:create()
        rowLayout:setContentSize(cc.size(630, 96))

        local rowBg = ccui.Scale9Sprite:create("c_54.png")
        rowBg:setPreferredSize(cc.size(630, 96))
        rowBg:setPosition(cc.p(315, 48))
        rowLayout:addChild(rowBg)

        rowLayout:addChild(ui.newSprite("c_3.png"):setPosition(cc.p(50, 48)):setScale(0.8))
        if skill and skill.pic then
            rowLayout:addChild(ui.newSprite(skill.pic):setPosition(cc.p(50, 48)):setScale(0.8))
        end

        local nameText = string.format("%s  x%s", skill and skill.name or "", num)
        local nameLabel = ui.newLabel({
            text = nameText,
            size = 22,
            color = ColorList.ccGold,
            x = 105,
            y = 68,
            anchorPoint = cc.p(0, 0.5)
        })
        rowLayout:addChild(nameLabel)

        local descLabel = ui.newLabel({
            text = skill and skill.desc or "",
            dimensions = cc.size(330, 0),
            size = 18,
            color = ColorList.ccWhite,
            x = 105,
            y = 32,
            anchorPoint = cc.p(0, 0.5)
        })
        rowLayout:addChild(descLabel)

        local isDuplicate = skill and (activeTypes[skill.typeId] or skill.skillId == currentSkillId)
        if isDuplicate then
            local dupLabel = ui.newLabel({
                text = "Đã có",
                size = 22,
                color = ColorList.ccWhite,
                x = 550,
                y = 48
            })
            rowLayout:addChild(dupLabel)
        else
            local actionBtn = ui.newButton({
                normalImage = "c_7.png",
                text = currentSkillId > 0 and "Thay" or "Học",
                fontSize = 22,
                position = cc.p(550, 48),
                clickAction = function()
                    if currentSkillId > 0 then
                        local oldSk = PetHelper.getPassiveSkill(currentSkillId)
                        local oldName = oldSk and oldSk.name or ""
                        local newName = skill and skill.name or ""
                        self:confirmLearn(slotIndex, bookId, currentSkillId, layer, string.format("Thay %s bằng %s? Sách cũ sẽ trả về túi.", oldName, newName), newName)
                    else
                        self:requestLearn(slotIndex, bookId, currentSkillId, layer, skill and skill.name or "")
                    end
                end
            })
            actionBtn:setScale(0.8)
            rowLayout:addChild(actionBtn)
        end

        listView:pushBackCustomItem(rowLayout)
    end
end

function PetSkillBookView:confirmLearn(slotIndex, bookId, currentSkillId, pickerLayer, contentStr, newName)
    local msgBox
    msgBox = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = "Học kỹ năng",
        content = contentStr,
        closeBtnImage = "",
        leftBtnTitle = "Xác nhận",
        leftBtnCallback = function()
            msgBox:removeFromParent()
            self:requestLearn(slotIndex, bookId, currentSkillId, pickerLayer, newName)
        end,
        rightBtnTitle = "Hủy",
        rightBtnCallback = function()
            msgBox:removeFromParent()
        end
    })
    display.getRunningScene():addChild(msgBox, 300)
end

function PetSkillBookView:confirmForget(slotIndex, currentSkillId, skillName)
    local msgBox
    msgBox = require("Common.MessageBoxLayer").new({
        bgImage = "c_43.png",
        title = "Quên kỹ năng",
        content = string.format("Quên %s? Sách sẽ trả về túi.", skillName),
        closeBtnImage = "",
        leftBtnTitle = "Xác nhận",
        leftBtnCallback = function()
            msgBox:removeFromParent()
            self:requestForget(slotIndex, currentSkillId)
        end,
        rightBtnTitle = "Hủy",
        rightBtnCallback = function()
            msgBox:removeFromParent()
        end
    })
    display.getRunningScene():addChild(msgBox, 300)
end

function PetSkillBookView:requestLearn(slotIndex, bookId, currentSkillId, pickerLayer, skillName)
    if self.mBusy then return end
    self.mBusy = true
    LoadingWait:begin()

    HttpRequest("Pet", "LearnSkill", {self.mPetId, slotIndex, bookId, currentSkillId}, function(response)
        LoadingWait:ends()
        self.mBusy = false
        if tolua and tolua.isnull and tolua.isnull(self) then return end

        if response and response.Status == 0 and response.Value and response.Value.PetInfo then
            NetworkResData:modifyPetItem(response.Value.PetInfo)
            if pickerLayer and not tolua.isnull(pickerLayer) then
                pickerLayer:removeFromParent()
            end
            self:refresh()
            if self.mOnChanged then
                self.mOnChanged()
            end
            ui.showFlashView({text = "Đã học " .. skillName})
        else
            self:refresh()
        end
    end)
end

function PetSkillBookView:requestForget(slotIndex, currentSkillId)
    if self.mBusy then return end
    self.mBusy = true
    LoadingWait:begin()

    HttpRequest("Pet", "ForgetSkill", {self.mPetId, slotIndex, currentSkillId}, function(response)
        LoadingWait:ends()
        self.mBusy = false
        if tolua and tolua.isnull and tolua.isnull(self) then return end

        if response and response.Status == 0 and response.Value and response.Value.PetInfo then
            NetworkResData:modifyPetItem(response.Value.PetInfo)
            self:refresh()
            if self.mOnChanged then
                self.mOnChanged()
            end
            ui.showFlashView({text = "Đã quên kỹ năng, sách đã trả về túi"})
        else
            self:refresh()
        end
    end)
end

return PetSkillBookView
