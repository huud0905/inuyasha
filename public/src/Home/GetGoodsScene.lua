--[[
    文件名：GetGoodsScene
	描述：获取测试用物品
	创建人：liaoyuangang
	创建时间：2014.04.28
-- ]]

require("Config.EquipModel")
require("Config.TreasureDebrisModel")
require("Config.GoodsModel")
require("Config.HeroModel")
require("Config.TreasureModel")

local GetGoodsScene = class("GetGoodsScene", function()
    return ui.newScene("GetGoodsScene")
end)

function GetGoodsScene:ctor()
    --背景图
    local bgLayer = require("Common.CommonBgLayer").new({bgSprite = "c_25.jpg",
        title = "上帝模式",
        closeBtnImage = "c_15.png", returnAction=function()
        -- 关闭按钮执行不同的操作
            game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
        end})
    self:addChild(bgLayer)

    --
    self.mBgSprite = bgLayer:getBackgroundSprite()

    self.mGetGoodsInfo = {
        -- 获取学员
        {
            editHint = "学员模型Id",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Hero", "TestFor_CreateHero", {tonumber(tempStr), 1},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
--                                NetworkResData:insertHero(retVal.Value)
                            end
                        end)
                end
            end
        },
        -- 获取装备
        {
            editHint = "装备模型Id",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Equip", "GiveEquip", {tonumber(tempStr), 1},
                        function(retVal)
                        LoadingWait:ends()
                        if retVal and retVal.Status == 0 then
                           -- NetworkResData:insertEquipItem(retVal.Value)
                        end
                    end)
                end
            end
        },
        -- 获取宝物
        {
            editHint = "宝物模型Id",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Treasure", "GiveTreasure", {tonumber(tempStr), 1},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
--                                NetworkResData:insertTreasureItem(retVal.Value)
                            end
                        end)
                end
            end
        },
        -- 获取宝石
        {
           editHint = "宝石模型Id",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Gem", "TestAdd", {tonumber(tempStr), 1},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
                                -- Todo
                            end
                        end)
                end
            end
        },
        -- 获取时装
        {
           editHint = "时装模型Id",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Fashion", "GetFashionForTest", {tonumber(tempStr), 1},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
                                -- Todo
                            end
                        end)
                end
            end
        },

        -- 添加经验
        {
            editHint = "添加经验的数量",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        tonumber(tempStr), -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 增加的金币
        {
            editHint = "添加金币的数量",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        tonumber(tempStr), -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 增加的钻石
        {
            editHint = "添加钻石的数量",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        tonumber(tempStr), -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 玩家vip经验
        {
            editHint = "玩家vip经验",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        tonumber(tempStr), -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 贡献
        {
            editHint = "贡献",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        tonumber(tempStr), -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 学分
        {
            editHint = "学分",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        tonumber(tempStr), -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 精元
        {
            editHint = "精元",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        tonumber(tempStr), -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 将魂
        {
            editHint = "将魂",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        tonumber(tempStr), -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 功勋
        {
            editHint = "功勋",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        tonumber(tempStr), -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 体力
        {
            editHint = "体力",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        tonumber(tempStr), -- 体力,
                        0, -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 耐力
        {
            editHint = "耐力",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "Test_AddAll", {
                        0, -- 增加的经验值,
                        0, -- 增加的金币,
                        0, -- 增加的钻石,
                        0, -- 玩家vip经验,
                        0, -- 贡献,
                        0, -- 学分,
                        0, -- 声望,
                        0, -- 精元,
                        0, -- 将魂,
                        0, -- 功勋,
                        0, -- 星宿碎片,
                        0, -- 卡牌碎片,
                        0, -- 星宿经验,
                        0, -- 体力,
                        tonumber(tempStr), -- 耐力,
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        -- 宝物碎片
        {
            editHint = "宝物碎片",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("TreasureDebris", "GiveTreasureDebris", {tonumber(tempStr)},
                        function(retVal)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },

        -- 战斗产出的星星
        {
            editHint = "战斗产出的星星",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Player", "AddStarCount", {tonumber(tempStr)},
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
--        -- 妖灵
--        {
--            editHint = "妖果",
--            modelIdEdit = nil,
--            onBtnClick = function(pSender, eventName)
--                local tempIndex = pSender.index
--                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
--                    LoadingWait:begin(self)
--                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
--                    HttpRequest("Wraithfood", "Test", {1, tonumber(tempStr), 1},
--                        function(event)
--                            LoadingWait:ends()
--                        -- Todo
--                        end)
--                end
--            end
--        },
        -- 物品道具
        {
            editHint = "道具",
            needNumber = true,
            modelIdEdit = nil,
            numberEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local modelId = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    local number = self.mGetGoodsInfo[tempIndex].numberEdit:getText()
                    HttpRequest("Goods", "GetGoods", {tonumber(modelId), tonumber(number)},
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
         {
            editHint = "红包基金",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("RedBag", "GetRedBag", {
                        tonumber(tempStr),
                    },
                        function(event)
                            LoadingWait:ends()
                        -- Todo
                        end)
                end
            end
        },
        {
            editHint = "宠物",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("Pet", "TestAdd", {tonumber(tempStr), 1},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
                                --                                NetworkResData:insertHero(retVal.Value)
                            end
                        end)
                end
            end
        },
        {
            editHint = "兽魂",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("TeamhuntInfo", "TestAdd", {2, tonumber(tempStr)},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
                                --                                NetworkResData:insertHero(retVal.Value)
                            end
                        end)
                end
            end
        },
        {
            editHint = "兽币",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("PetOutInfo", "TestAddPetCoin", {tonumber(tempStr), 1},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
                                --                                NetworkResData:insertHero(retVal.Value)
                            end
                        end)
                end
            end
        },
        {
            editHint = "战灵",
            needNumber = true,
            modelIdEdit = nil,
            numberEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local modelId = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    local number = self.mGetGoodsInfo[tempIndex].numberEdit:getText()
                    HttpRequest("Warfarespirit", "AddSpiritTest", {tonumber(modelId), tonumber(number)},function(event)
                            LoadingWait:ends()
                            for k,v in pairs(event.Value.WarfarespiritInfo or {}) do
                                NetworkResData:insertWarfarespirits(v)
                            end
                            
                        end)
                end
            end
        },
        {
            editHint = "转生材料",
            needNumber = true,
            modelIdEdit = nil,
            numberEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local modelId = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    local number = self.mGetGoodsInfo[tempIndex].numberEdit:getText()
                    HttpRequest("RebornShop", "GiveRebornGoods", {tonumber(modelId), tonumber(number)},function(event)
                            LoadingWait:ends()
                        end)
                end
            end
        },
        {
            editHint = "感悟灵晶",
            modelIdEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local tempStr = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("RebornShop", "GiveRebornCoin", {tonumber(tempStr), 1},
                        function(retVal)
                            LoadingWait:ends()
                            if retVal and retVal.Status == 0 then
                            end
                        end)
                end
            end
        },
        {
            editHint = "妖魂",
            needNumber = true,
            modelIdEdit = nil,
            numberEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local modelId = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    local number = self.mGetGoodsInfo[tempIndex].numberEdit:getText()
                    HttpRequest("Zhenjue", "TestAdd", {tonumber(modelId), tonumber(number)},function(event)
                        LoadingWait:ends()
                    end)
                end
            end
        },
        {
            editHint = "技能",
            needNumber = false,
            modelIdEdit = nil,
            numberEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local modelId = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("GoddomainChip", "AddChipInfo", {tonumber(modelId), tonumber(1)},function(event)
                        dump(event)
                        LoadingWait:ends()
                    end)
                end
            end
        },
        {
            editHint = "神纹",
            needNumber = false,
            modelIdEdit = nil,
            numberEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local modelId = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("GodindiaBig", "AddGodindiaSmall", {tonumber(modelId), tonumber(1)},function(event)
                        dump(event)
                        LoadingWait:ends()
                    end)
                end
            end
        },
        {
            editHint = "铭刻",
            needNumber = false,
            modelIdEdit = nil,
            numberEdit = nil,
            onBtnClick = function(pSender, eventName)
                local tempIndex = pSender.index
                if (tempIndex <= #self.mGetGoodsInfo and self.mGetGoodsInfo[tempIndex].modelIdEdit) then
                    LoadingWait:begin(self)
                    local modelId = self.mGetGoodsInfo[tempIndex].modelIdEdit:getText()
                    HttpRequest("GodindiaBig", "AddGodindiaBig", {tonumber(modelId), tonumber(1)},function(event)
                        dump(event)
                        LoadingWait:ends()
                    end)
                end
            end
        }
    }

    local cellCount = 9     -- 行数
    local tempScrView = ccui.ScrollView:create()
    tempScrView:setContentSize(bgLayer.mBgSize)
    tempScrView:setPosition(cc.p(0, 0))
    tempScrView:setDirection(ccui.ScrollViewDir.horizontal);
    self.mBgSprite:addChild(tempScrView)
    local tempCount = math.ceil(#self.mGetGoodsInfo / cellCount)
    local tempWidth = tempCount > 2 and (tempCount * 400) or bgLayer.mBgSize.width

    tempScrView:setInnerContainerSize(cc.size(tempWidth, bgLayer.mBgSize.height))
    tempScrView:jumpToTop()
    --
    local posX, posY = 5, 580
    table.foreach(self.mGetGoodsInfo, function(index, tempInfo)
        local tempPosY = posY - math.mod(index - 1, cellCount) * 65
        local tempPosX = posX + math.floor((index - 1) / cellCount) * 400
        -- edit
        local tempEdit = ui.newEditBox({
            image = "c_71.png",
            size = cc.size(tempInfo.needNumber and 150 or 250, 40),
            fontColor = ColorList.ccBlack,
            x = tempPosX,
            y = tempPosY,
            listener = function(event, editbox)
            -- Todo
            end
        })
        tempEdit:setPlaceHolder(tempInfo.editHint)
        tempScrView:addChild(tempEdit)
        tempEdit:setAnchorPoint(cc.p(0, 0.5))
        tempInfo.modelIdEdit = tempEdit

        if tempInfo.needNumber then
            local tempEdit = ui.newEditBox({
                image = "c_71.png",
                size = cc.size(80, 40),
                x = tempPosX + 170,
                y = tempPosY,
                listener = function(event, editbox)
                -- Todo
                end
            })
            tempEdit:setPlaceHolder("数量")
            tempScrView:addChild(tempEdit)
            tempEdit:setAnchorPoint(cc.p(0, 0.5))
            tempInfo.numberEdit = tempEdit
        end

        -- button
        local tempBtn = ui.newButton({normalImage = "c_7.png",
            text = "获取",
            fontSize = 22,
            size = cc.size(120, 50),
            position = cc.p(tempPosX + 320, tempPosY),
            --textColor = ColorList.ccBlack,
            clickAction = tempInfo.onBtnClick,
        })
        tempScrView:addChild(tempBtn)
        tempBtn:setAnchorPoint(cc.p(0.5, 0.5))
        tempBtn:setTag(index)
        tempBtn.index = index
    end)

    -- 一键获取按钮
    local tempPosY = posY - math.mod(#self.mGetGoodsInfo, cellCount) * 65
    local tempPosX = posX + math.floor(#self.mGetGoodsInfo / cellCount) * 400
    local oneKeyBtn = ui.newButton({
        normalImage = "c_7.png",
        text = "一键获取",
        fontSize = 22,
        size = cc.size(120, 50),
        textColor = display.COLOR_BLACK,
        clickAction = function()
            local requestList = {}
            local lastIndex = 0
            local function requestNext()
                if lastIndex == 0 then
                    LoadingWait:begin(self)
                end
                if lastIndex < #requestList then
                    lastIndex = lastIndex + 1
                    requestList[lastIndex]()
                else
                    LoadingWait:ends()
                end
            end

            -- 获取玩家属性资源
            table.insert(requestList, function()
                HttpRequest("Player", "Test_AddAll",
                    {
                        100000, -- 增加的经验值,
                        100000, -- 增加的金币,
                        100000, -- 增加的钻石,
                        100000, -- 玩家vip经验,
                        100000, -- 贡献,
                        100000, -- 学分,
                        100000, -- 声望,
                        100000, -- 精元,
                        100000, -- 将魂,
                        100000, -- 功勋,
                        100000, -- 星宿碎片,
                        100000, -- 卡牌碎片,
                        100000, -- 星宿经验,
                        100000, -- 体力,
                        100000, -- 耐力,
                    },
                    function(event)
                        requestNext()
                    end
                )
            end)

            -- 战斗产出的星星
            table.insert(requestList, function()
                HttpRequest("Player", "AddStarCount", {1000},
                    function(event)
                        requestNext()
                    end)
            end)

            -- 获取所有的学员
            for modelId, item in pairs(HeroModel.items) do
                table.insert(requestList, function()
                    HttpRequest("Hero", "TestFor_CreateHero", {modelId},
                        function(retVal)
                            if retVal and retVal.Status == 0 then
                                --  NetworkResData:insertHero(retVal.Value)
                            end

                            requestNext()
                        end
                    )
                end)
            end

            -- 获取所有装备
            for modelId, item in pairs(EquipModel.items) do
                table.insert(requestList, function()
                    HttpRequest("Equip", "GiveEquip", {modelId},
                        function(retVal)
                            if retVal and retVal.Status == 0 then
                                --  NetworkResData:insertEquipItem(retVal.Value)
                            end

                            requestNext()
                        end
                    )
                end)
            end

            -- 获取所有宝物
            for modelId, item in pairs(TreasureModel.items) do
                table.insert(requestList, function()
                    HttpRequest("Treasure", "GiveTreasure", {modelId},
                        function(retVal)
                            if retVal and retVal.Status == 0 then
                                --  NetworkResData:insertTreasureItem(retVal.Value)
                            end
                            requestNext()
                        end
                    )
                end)
            end

            -- 获取所有宝物碎片
            for modelId, item in pairs(TreasureDebrisModel.items) do
                table.insert(requestList, function()
                    HttpRequest("TreasureDebris", "GiveTreasureDebris", {modelId},
                        function(retVal)
                            if retVal and retVal.Status == 0 then
                                --  NetworkResData:insertTreasureItem(retVal.Value)
                            end
                            requestNext()
                        end
                    )
                end)
            end
            -- 获取所有物品道具
            for modelId, item in pairs(GoodsModel.items) do
                table.insert(requestList, function()
                    local value = 99
                    if modelId == 16050021 then value = 99999 end -- 进阶石
                    HttpRequest("Goods", "GetGoods", {modelId, value},
                        function(retVal)
                            if retVal and retVal.Status == 0 then
                                -- todo
                            end
                            requestNext()
                        end
                    )
                end)
            end

            -- 开始获取所有物品
            requestNext()
        end,
    })
    oneKeyBtn:setPosition(tempPosX + 320, tempPosY)
    tempScrView:addChild(oneKeyBtn)
end

return GetGoodsScene
