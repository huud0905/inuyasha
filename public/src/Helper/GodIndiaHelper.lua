--[[
    文件名：GodIndiaHelper.lua
    描述： 神纹辅助函数
    创建人：yejiyun
    创建时间：2017.9.14
-- ]]

GodIndiaHelper = {
    GodIndiaType = {
        eSmall = 1,
        eBig = 2, 
    }
}

--获得卡槽条目信息
function GodIndiaHelper.getSlotItemInfo(slotId)
    local slotInfo = NetworkResData:getFormationInfo(true).SlotInfos
    local slotItemInfo = slotInfo[slotId]

    return slotItemInfo
end

--获得可装备神纹的装备部位名
function GodIndiaHelper.getEquipmentPartsOfCanEquipGodIndiaSmall()
    local equipmentParts =
    {   
      "Weapon", --武器
      "Clothes", --衣服
      "Necklace", --项链
      "Helmet", --头盔
    }

    return equipmentParts
end

--获得部位名称
function GodIndiaHelper.getEquipmentPartName(part)
    local equipmentPartNames =
    {   
      ["Weapon"] = TR("武器"), 
      ["Clothes"] = TR("衣服"),
      ["Necklace"] = TR("项链"),
      ["Helmet"] = TR("头盔"), 
    }

    return equipmentPartNames[part]
end

--获得部位资源子类型
function GodIndiaHelper.getEquipmentPartResTypeSub(part)
    local equipmentResTypeSubInfo =
    {   
      ["Weapon"] = ResourcetypeSub.eWeapon, 
      ["Clothes"] = ResourcetypeSub.eClothes,
      ["Necklace"] = ResourcetypeSub.eNecklace,
      ["Helmet"] = ResourcetypeSub.eHelmet, 
    }

    return equipmentResTypeSubInfo[part]
end

--获得有角色的卡槽信息
function GodIndiaHelper.getSlotInfoOfHaveHero()
    local slotInfo = NetworkResData:getFormationInfo(true).SlotInfos
    local slotInfoOfHaveHero = {}
    --卡槽ID列表
    for i, slotItemInfo in ipairs(slotInfo) do
        if IdIsValid(slotItemInfo.HeroId) then 
            table.insert(slotInfoOfHaveHero, slotItemInfo)
        end
    end

    return slotInfoOfHaveHero
end

--获得某个卡槽装备积分
function GodIndiaHelper.getEquipmentScoreOfSlotItem(slotId)
    local equipmentScore, godIndiaSmallScore = GodIndiaHelper.getEquipmentAndGodIndiaSmallScoreOfSlotItem(slotId)

    return equipmentScore
end

--获得某个卡槽神纹积分
function GodIndiaHelper.getGodIndiaSmallScoreOfSlotItem(slotId)
    local equipmentScore, godIndiaSmallScore = GodIndiaHelper.getEquipmentAndGodIndiaSmallScoreOfSlotItem(slotId)

    return godIndiaSmallScore
end

--获得某个卡槽的装备和神纹积分
function GodIndiaHelper.getEquipmentAndGodIndiaSmallScoreOfSlotItem(slotId)
    local godIndiaSmallScore = 0
    local equipmentScore = 0
    local slotItemInfo = GodIndiaHelper.getSlotItemInfo(slotId)
    local equipmentParts = GodIndiaHelper.getEquipmentPartsOfCanEquipGodIndiaSmall()
    for _, equipmentPart in ipairs(equipmentParts) do
        local equipmentItemInfo = slotItemInfo[equipmentPart]
        if equipmentItemInfo and next(equipmentItemInfo) then 
            equipmentScore = equipmentScore + GodindiaEquipRelation.items[equipmentItemInfo.EquipModelId].score
            local godIndiaSmallInfo = equipmentItemInfo.GodindiaSmall
            if godIndiaSmallInfo and next(godIndiaSmallInfo) then
               godIndiaSmallScore  = godIndiaSmallScore + GodindiaSmallModel.items[godIndiaSmallInfo.ModelId].score
            end
        end
    end

    return equipmentScore, godIndiaSmallScore
end

--获得部位未装备的神纹
function GodIndiaHelper.getGodIndiaSmallUnEquippedListOfPart(part)
    local unEquippedListOfPart = {}
    local resTypeSub = GodIndiaHelper.getEquipmentPartResTypeSub(part)
    local unEquippedList = GodIndiaHelper.getGodIndiaSmallUnEquippedList()
    for i, unEquippedItem in ipairs(unEquippedList) do
        local equipType = GodindiaSmallModel.items[unEquippedItem.ModelId].equipType
        if GodindiaSmallModel.items[unEquippedItem.ModelId].equipType == resTypeSub then 
            table.insert(unEquippedListOfPart, clone(unEquippedItem))
        end
    end

    return unEquippedListOfPart
end

--获得部位可装备的神纹
function GodIndiaHelper.getGodIndiaSmallUnEquippedListOfPartCanEquip(part, equipmentQuality)
    local unEquippedListOfPartCanEquip = {}
    local resTypeSub = GodIndiaHelper.getEquipmentPartResTypeSub(part)
    local unEquippedList = GodIndiaHelper.getGodIndiaSmallUnEquippedList()
    for i, unEquippedItem in ipairs(unEquippedList) do
        local equipType = GodindiaSmallModel.items[unEquippedItem.ModelId].equipType
        local quality = GodindiaSmallModel.items[unEquippedItem.ModelId].quality
        if GodindiaSmallModel.items[unEquippedItem.ModelId].equipType == resTypeSub and quality <= equipmentQuality then 
            table.insert(unEquippedListOfPartCanEquip, clone(unEquippedItem))
        end
    end

    return unEquippedListOfPartCanEquip
end

--获得未装备的神纹列表
function GodIndiaHelper.getGodIndiaSmallUnEquippedList()
    local unEquippedList = {}
    local godIndiaSmalllist = NetworkResData:getGodindiaSmallList(true)
    local equippedIds = NetworkResData:getGodindiaSmallEquippedIds()
    for i, godIndiaSmallItem in ipairs(godIndiaSmalllist) do 
        if not equippedIds[godIndiaSmallItem.Id] then 
            table.insert(unEquippedList, clone(godIndiaSmallItem))
        end
    end

    return unEquippedList
end

--神纹是否已装备
function GodIndiaHelper.isGodIndiaSmallEquipped(id)
    return NetworkResData:getGodindiaSmallEquippedIds()[id]
end

--获得神纹属性列表
function GodIndiaHelper.getGodIndiaSmallAttr(info)
    local model   = GodindiaSmallModel.items[info.ModelId]
    local maxattr = AnalysisStrAttrList(model.maxAttr)
    local upAttrR = info.UpAttrR
    local attr    = {}

    for k, v in ipairs(maxattr) do
        local item = {}
        item.fightattr = v.fightattr
        item.value     = math.floor(v.value * upAttrR / 10000)

        table.insert(attr, item)
    end

    return attr
end

--通过经验获得铭刻等级
function GodIndiaHelper.getGodIndiaBigLvByExp(modelId, exp)
    for lv, _ in ipairs(GodindiaBigLvRelation.items) do
        if exp < GodIndiaHelper.getGodIndiaBigLvTotalExp(modelId, lv) then 
            return lv - 1
        end
    end

    return GodindiaBigLvRelation.items_count
end

--获得铭刻可升级的当前最大等级
function GodIndiaHelper.getGodIndiaBigCurMaxLv(slotId)
    local equipmentScore, godIndiaSmallScore = GodIndiaHelper.getEquipmentAndGodIndiaSmallScoreOfSlotItem(slotId)
    local totalScore = equipmentScore + godIndiaSmallScore
    for i, lvItem in ipairs(GodindiaBigLvRelation.items) do 
        if totalScore < lvItem.needScore then 
            return i - 1
        end
    end
    
    return GodindiaBigLvRelation.items_count
end

--获得铭刻升级经验
function GodIndiaHelper.getGodIndiaBigLvUpNeedExp(godIndiaBigInfo)
    local nextLvTotalExp = GodIndiaHelper.getGodIndiaBigLvTotalExp(godIndiaBigInfo.ModelId, godIndiaBigInfo.Lv + 1)
    local curLvTotalExp = GodIndiaHelper.getGodIndiaBigLvTotalExp(godIndiaBigInfo.ModelId, godIndiaBigInfo.Lv)

    return nextLvTotalExp - curLvTotalExp
end

--获得铭刻总经验超过当前等级的经验
function GodIndiaHelper.getGodIndiaBigExceedCurLvExp(godIndiaBigInfo)
    return godIndiaBigInfo.Exp - GodIndiaHelper.getGodIndiaBigLvTotalExp(godIndiaBigInfo.ModelId, godIndiaBigInfo.Lv)
end

--获得用于天赋重置的铭刻
function GodIndiaHelper.getGodIndiaBigListOfUseToTalReset(modelId)
    local listOfUseToTalReset = {}
    local godIndiaBigList = NetworkResData:getGodindiaBigList()
    local equippedIds = NetworkResData:getGodindiaBigEquippedIds()
    for i, godIndiaBigItem in ipairs(godIndiaBigList) do
        if not equippedIds[godIndiaBigItem.Id] and godIndiaBigItem.Lv < 2 and godIndiaBigItem.ModelId == modelId then 
            table.insert(listOfUseToTalReset, clone(godIndiaBigItem))
        end
    end

    return listOfUseToTalReset
end

--获得未装备的铭刻
function GodIndiaHelper.getGodIndiaBigUnEquippedList()
    local unEquippedList = {}
    local godIndiaBigList = NetworkResData:getGodindiaBigList()
    local equippedIds = NetworkResData:getGodindiaBigEquippedIds()
    for i, godIndiaBigItem in ipairs(godIndiaBigList) do
        if not equippedIds[godIndiaBigItem.Id] then 
            table.insert(unEquippedList, clone(godIndiaBigItem))
        end
    end

    return unEquippedList
end

--获得铭刻等级总经验
function GodIndiaHelper.getGodIndiaBigLvTotalExp(modelId, lv)
    local expRatio = GodindiaBigModel.items[modelId].expR
    local originalNeedExp = GodindiaBigLvRelation.items[lv].expTotal
    local realNeedExp = originalNeedExp * expRatio

    return realNeedExp
end

--铭刻是否已装备
function GodIndiaHelper.isGodIndiaBigEquipped(id)
    return NetworkResData:getGodindiaBigEquippedIds()[id]
end

--获得铭刻下一级属性
function GodIndiaHelper.getGodIndiaBigNextLvAttr(godIndiaBigInfo)
    local tempGodIndiaBigInfo = clone(godIndiaBigInfo)
    tempGodIndiaBigInfo.Lv = tempGodIndiaBigInfo.Lv + 1 

    return GodIndiaHelper.getGodIndiaBigAttr(tempGodIndiaBigInfo)
end 


--获得铭刻初始属性列表
function GodIndiaHelper.getGodIndiaBigInitAttr(info)
    local model = GodindiaBigModel.items[info.ModelId]
    local lvattr = AnalysisStrAttrList(model.lvAtrrr)
    
    return lvattr
end 

--获得铭刻当前属性列表
function GodIndiaHelper.getGodIndiaBigAttr(info)
    local initAttr = GodIndiaHelper.getGodIndiaBigInitAttr(info)
    local attr = {} 
    for k, v in ipairs(initAttr) do
        local item = {}
        item.fightattr = v.fightattr
        item.value     = v.value * info.Lv

        table.insert(attr, item)
    end

    return attr
end

--获得铭刻经验条当前值和最大值
function GodIndiaHelper.getGodIndiaBigExpProgressBarCurAndMaxValue(godIndiaBigInfo)
    local maxLv = GodindiaBigLvRelation.items_count
    local isMaxLv = godIndiaBigInfo.Lv >= maxLv
    if isMaxLv then 
        curValue = GodIndiaHelper.getGodIndiaBigBigSmallLvExpOffest(godIndiaBigInfo.ModelId, maxLv, maxLv - 1)
        maxValue = curValue
    else
        local lv = GodIndiaHelper.getGodIndiaBigLvByExp(godIndiaBigInfo.ModelId, godIndiaBigInfo.Exp)
        local tempGodIndiaBigInfo = clone(godIndiaBigInfo)
        tempGodIndiaBigInfo.Lv = lv
        curValue = GodIndiaHelper.getGodIndiaBigExceedCurLvExp(tempGodIndiaBigInfo)
        maxValue = GodIndiaHelper.getGodIndiaBigLvUpNeedExp(tempGodIndiaBigInfo)
    end

    return curValue, maxValue
end

--获得铭刻是否已是最大等级
function GodIndiaHelper.getGodIndiaBigIsMaxLv(godIndiaBigInfo)
    local maxLv = GodindiaBigLvRelation.items_count
    local isMaxLv = godIndiaBigInfo.Lv >= maxLv

    return isMaxLv
end

--获得铭刻大小等级的经验差
function GodIndiaHelper.getGodIndiaBigBigSmallLvExpOffest(modelId, bigLv, smallLv)
    local bigLvExp = GodIndiaHelper.getGodIndiaBigLvTotalExp(modelId, bigLv)
    local smallLvExp = GodIndiaHelper.getGodIndiaBigLvTotalExp(modelId, smallLv)

    return bigLvExp - smallLvExp
end
