--[[
--    文件名：Pets
--    描述：宠物数据及相关操作
--    创建人：饶建华
--    创建时间：2016-03-18 11:15
--    模块是否包含状态：有(无状态模块可以直接使用;有状态模块若需要在多线程环境使用，则必须重新实例化)
--]]

require("CSCommon.NewObject") --将各种类实例化出实体
require("Config.BuffModel") --BUFF模型表
require("CSCommon.jsonlua") --json转lua
local mFightBuffModel = require("CSCommon.FightBuffModel") --战斗BUFF模型处理
local mTypeConvert = require("CSCommon.LMType.TypeConvert") --Lua类型转换

local locBuffModel = BuffModel

local Pets = {
data = nil, --数据
roundTimes = 0, --轮计数
mIsFriendsAttackPriority = nil, --哪边优先出手
mAllPetsBuffIDs = {}, --所有宠物的所有BuffID
}


--- 格式化buffList
-- @param buffListStr Json字符串
-- @param buffIdTables 转换后的结果table(传入必须是个table)
function Pets:formatBuffList(buffListStr, buffIdTables)
    --转为lua对象
    local luaTable = _json._decode(buffListStr)

    for _, v in ipairs(luaTable or {}) do
        local roundBuffIDs = {}

        for _, vv in ipairs(v.BuffList or {}) do
            roundBuffIDs[#roundBuffIDs + 1] = vv
            self.mAllPetsBuffIDs[vv] = true --将所有宠物存在的BuffID都加入表中
        end

        --并非按顺序排序，以 SkillIndex 为宠物出手回合顺序
        --buffIdTables[#buffIdTables + 1] = roundBuffIDs
        buffIdTables[v.SkillIndex] = roundBuffIDs
    end
end

--- 初始化(模块接口)
-- @param data BattleCalc中传入的petsData结构
-- @param battleCalc 战役计算模块
--
--[[
--传入宠物数据结构(见BattleCalc:init petsData参数结构)
data = {
--注意事项：
--    BUFF目标不能为：单体、后排单体、直线、溅射范围 等

--我方宠物数据
friendsPets = {
pet = <hero对象>, --宠物对象
fsp = nil, --先攻值(确定两只宠物的出手顺序)
buffList = "..", --BUFF列表(每个回合结束后执行)
},
--敌方宠物数据
enemyPets = {
pet = <hero对象>, --宠物对象
fsp = nil, --先攻值(确定两只宠物的出手顺序)
buffList = "..", --BUFF列表(每个回合结束后执行)
},
}
--]]
function Pets:init(data, battleCalc)
    self.data = newObject(data)

    if self.data then
        --存在宠物数据

        if self.data.friendsPets and self.data.enemyPets then
            --双方宠物数据都存在

            --计算哪边优先出手
            self.mIsFriendsAttackPriority = true
            local friendsPetsFsp = self.data.friendsPets.fsp or 0
            local enemyPetsFsp = self.data.enemyPets.fsp or 0
            if enemyPetsFsp > friendsPetsFsp then
                self.mIsFriendsAttackPriority = false
            elseif enemyPetsFsp == friendsPetsFsp then
            --先攻值相同，按英雄出手的优先级
            self.mIsFriendsAttackPriority = battleCalc.mIsFriendsAttackPriority
        end
    end

    local friendsPetObj = self.data.friendsPets
    if friendsPetObj then
        --存在我方宠物数据

        --格式化buffList
        friendsPetObj.buffIdTables = {}
        self:formatBuffList(friendsPetObj.buffList, friendsPetObj.buffIdTables)

        --英雄属性处理
        --这里必须要重新newObject一次，以设置元表来控制属性存取
        friendsPetObj.pet = newObject(friendsPetObj.pet)
        local petHero = friendsPetObj.pet
        if petHero then
            --在每个英雄对象上增加对战役计算模块的引用
            petHero:setBattleCalc(battleCalc)
            --自动设置原始战斗属性值(深拷贝当前战斗属性)
            petHero:autoSetOriginalFightAttributes()
            --设置是否为“我方英雄”
            petHero:setIsFriendsHero(true)

            --battleCalc.mExistHeros[1]
            --编入槽位号(这里使用存在的第一个英雄槽位号)
            petHero:setSlotID(battleCalc.mExistHeros[1]:getSlotID())
            --英雄属性中增加位图索引(这里使用存在的第一个英雄位图索引号)
            petHero:setHeroBitmapIndex(battleCalc.mExistHeros[1]:getHeroBitmapIndex())
        end
    end

    local enemyPetsObj = self.data.enemyPets
    if enemyPetsObj then
        --存在敌方宠物数据

        --格式化buffList
        enemyPetsObj.buffIdTables = {}
        self:formatBuffList(enemyPetsObj.buffList, enemyPetsObj.buffIdTables)

        --英雄属性处理
        --这里必须要重新newObject一次，以设置元表来控制属性存取
        enemyPetsObj.pet = newObject(enemyPetsObj.pet)
        local petHero = enemyPetsObj.pet
        if petHero then
            --在每个英雄对象上增加对战役计算模块的引用
            petHero:setBattleCalc(battleCalc)
            --自动设置原始战斗属性值(深拷贝当前战斗属性)
            petHero:autoSetOriginalFightAttributes()
            --设置是否为“敌方英雄”
            petHero:setIsFriendsHero(false)

            --battleCalc.mExistHeros[#battleCalc.mExistHeros]
            --编入槽位号(这里使用存在的最后一个英雄槽位号)
            petHero:setSlotID(battleCalc.mExistHeros[#battleCalc.mExistHeros]:getSlotID())
            --英雄属性中增加位图索引(这里使用存在的最后一个英雄位图索引号)
            petHero:setHeroBitmapIndex(battleCalc.mExistHeros[#battleCalc.mExistHeros]:getHeroBitmapIndex())
        end
    end

    --根据出手顺序及对象是否存在，计算出出手对象
    if friendsPetObj and (not friendsPetObj.pet) then
        friendsPetObj = nil
    end

    if enemyPetsObj and (not enemyPetsObj.pet) then
        enemyPetsObj = nil
    end

    if friendsPetObj and enemyPetsObj then
        if self.mIsFriendsAttackPriority then
            --友方宠物攻击优先
            self.firstObj = friendsPetObj
            self.lastObj = enemyPetsObj
        else
        --敌方宠物攻击优先
        self.firstObj = enemyPetsObj
        self.lastObj = friendsPetObj
    end
else
self.firstObj = friendsPetObj or enemyPetsObj
end
end
end

--- 获取所有宠物的所有BuffID
-- 返回所有宠物的所有BuffID
function Pets:getAllPetsBuffIDs()
    return self.mAllPetsBuffIDs
end

--- 执行BUFF
-- @param battleCalc 战役计算模块
-- @param buffObj 待执行的BuffID及英雄对象
--[[
buffObj = {
buffIdTable = {<buffID1>, ..}, --buffIDs
pet = <Hero实例对象>, --Hero实例对象
}
--]]
-- 是否存在宠物攻击
function Pets:buffExec(battleCalc, buffObj)
    local bPetsAttack

    for _, v in ipairs(buffObj.buffIdTable) do
        --检测buffID的有效性
        local buffID = v
        local buffItem = locBuffModel.items[buffID]
        if buffItem then
            --buffID存在

            --加入BUFF队列(最后一个参数指示为宠物BUFF)
            mFightBuffModel:addBuffToBuffList(battleCalc, buffObj.pet, buffID, nil, nil, buffObj.pet:getSlotID(), true, 0, battleCalc.mFightRetData, nil, nil, nil, true)

            bPetsAttack = true
        end
    end

    return bPetsAttack
end

--- 填充fightList
--
function Pets:fullFightList()
    --轮计数加1
    self.roundTimes = self.roundTimes + 1

    self.fightList = {}

    if self.firstObj then
        local petsObj = self.firstObj
        local buffIdTable = petsObj.buffIdTables[self.roundTimes]
        if buffIdTable then
            local buffObj = {}
            buffObj.buffIdTable = buffIdTable
            buffObj.pet = petsObj.pet
            self.fightList[#self.fightList + 1] = buffObj
        end
    end

    if self.lastObj then
        local petsObj = self.lastObj
        local buffIdTable = petsObj.buffIdTables[self.roundTimes]
        if buffIdTable then
            local buffObj = {}
            buffObj.buffIdTable = buffIdTable
            buffObj.pet = petsObj.pet
            self.fightList[#self.fightList + 1] = buffObj
        end
    end
end

--- 宠物一次出手(模块接口)
-- @param battleCalc 战役计算模块
-- 是否存在宠物攻击
function Pets:fight(battleCalc)
    local bPetsAttack

    if self.fightList == nil then
        --首次调用，填充fightList
        self:fullFightList()
    end

    --至到执行一个buffID或队列为空才退出
    while(not bPetsAttack) do
    if #self.fightList == 0 then
        --fightList已为空，重新填充fightList并且返回false（以继续执行正常英雄战斗）

        --填充fightList
        self:fullFightList()

        break
    end

    --从fightList中取出buffID并且从队列中删除
    local buffObj = self.fightList[1]
    table.remove(self.fightList, 1)

    --执行BUFF
    bPetsAttack = self:buffExec(battleCalc, buffObj)
end

return bPetsAttack
end


--- 返回
--
return Pets
