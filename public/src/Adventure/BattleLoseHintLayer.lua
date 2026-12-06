--[[
    文件名：BattleLoseHintLayer.lua
	描述：战斗失败提示页面
	创建人：shuaixitao
	创建时间：2014.07.08
-- ]]

local function CalcUpdataLvExp()
    require("Config.PlayerLvRelation")
    local surplusExp = 0
    local player = NetworkResData:getPlayerInfo()
    local item1 = PlayerLvRelation.items[player.Lv]
    if not  item1  then return 0,100 end
    local exp = item1.EXPTotal

    local item2 =  PlayerLvRelation.items[player.Lv + 1]
    if not  item2  then return 0,100 end
    local nextLvExp = item2.EXPTotal
    -- 当前等级下剩余的经验
    ---TODO:暂时特殊处理下，表数据配置有错，1级时对应的经验应该是0
    if player.Lv == 1 then
        surplusExp = player.EXP
    else
        surplusExp = player.EXP - exp
    end

    return surplusExp, nextLvExp - exp
end

local BattleLoseHintLayer = class("BattleLoseHintLayer", function()
    return CCLayerExtend.extend(require("Common.ModalColorLayer").new({
        bgImage = "zdjs_6.png",
        closeBtnImage = "",
    }))
end)

function BattleLoseHintLayer:ctor(rewards, callback, xzyyData, battleType)

    self:registerScriptHandler(function(event)
        if "enter" == event then
            self:onEnter()
        elseif "exit" == event then
           self:onExit()
        elseif "enterTransitionFinish" == event then
            self:onEnterTransitionFinish()
        elseif "exitTransitionStart" == event then
        end
    end)

    self.mCallback = callback
    self.mParentLayer = self
    self.mXzyyData =  xzyyData

    local effect = ui.newEffect({
        parent = self.mParentLayer,
        effectName = "effect_ui_zhandoushibai",
        animation = "xuanzhuan",
        position = Adapter.AutoPos(1136 / 2, 450),
        loop = true,    -- 是否循环显示
        endRelease = false
    })
    effect:setScale(Adapter.MinScale)

    local effectText = ui.newEffect({
        parent = self.mParentLayer,
        effectName = "effect_ui_zhandoushibai",
        animation = "zi",
        position = Adapter.AutoPos(1136 / 2, 450),
        loop = false,
        endRelease = false
    })
    effectText:setScale(Adapter.MinScale)

    local btTip = TR("关闭")
    local closeBtnPos = 1136 / 2
    if battleType == BattleType.eNormal and 
        require("Adventure.AutoAdventure"):isAutoAdventure()
        then
        btTip = TR("结束挂机")
        closeBtnPos = 475
    end

    self.mCloseBtn = ui.newButton({
        normalImage = "c_7.png",
        text = btTip,
        fontSize = 26,
        position = Adapter.AutoPos(closeBtnPos, 75),
        textColor = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline,
        clickAction = function()
            if self.mCallback then
                self.mCallback()
            end
        end
    })
    self.mCloseBtn:setScale(Adapter.MinScale)
    self.mParentLayer:addChild(self.mCloseBtn)

    if self.mBattleType ~= BattleType.eNightmare then
        self.btnAutoFight = ui.newButton({
            normalImage = "c_7.png",
            text =  TR("继续挂机"),
            fontSize = 26,
            position = Adapter.AutoPos(655, 75),
            textColor = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            clickAction = function()
                require("Adventure.AutoAdventure"):setNightmare(battleType == BattleType.eNightmare)
                require("Adventure.AutoAdventure"):runAutoFight()
            end
        })
        self.btnAutoFight:setVisible(false)
        self.btnAutoFight:setScale(Adapter.MinScale)
        self.mParentLayer:addChild(self.btnAutoFight)
    end

    --- 添加数值奖励信息，包含经验，钱币，将魂
    if not self.mXzyyData then
        self:addReceiptInfo({coin = 0, exp = 0, heroExp = 0})
    end

    local lblLoseHint = ui.newLabel({
        text = TR("失败乃兵家常事，可以通过以下方式提升战斗力"),
        x = Adapter.AutoPosX(1136 / 2),
        y = Adapter.AutoPosY(290),
        font = _FONT_TITLE,
        size = 24,
        color = ColorList.ccWhite,
        needOutLine = true,
        outlineColor = ColorList.ccOutline,
        align = ui.TEXT_ALIGN_CENTER,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    lblLoseHint:setScale(Adapter.MinScale)
    self.mParentLayer:addChild(lblLoseHint)

    -- Nút xem Thống Kê Sát thương / Hồi phục / Gánh chịu 2 phe (Ải chương)
    local lastStats = BattleData and BattleData.getLastBattleStats and BattleData:getLastBattleStats()
    if lastStats and not (GuideMng and GuideMng:haveGuide()) then
        local statsBtn = ui.newButton({
            normalImage  = "c_8.png",
            text         = "Thống kê",
            fontSize     = 22,
            textColor    = ColorList.ccWhite,
            outlineColor = ColorList.ccOutline,
            position     = Adapter.AutoPos(1005, 560),
            clickAction  = function()
                local running = cc.Director:getInstance():getRunningScene()
                local layer = require("ComBattle.BattleStatsLayer").new({
                    stats     = lastStats,
                    allyName  = (NetworkResData and NetworkResData:getPlayerInfo() and NetworkResData:getPlayerInfo().PlayerName) or "Phe Ta",
                    enemyName = "Đội Địch",
                    isWin     = false,
                })
                if running then
                    running:addChild(layer, 500)
                else
                    self.mParentLayer:addChild(layer, 500)
                end
            end,
        })
        statsBtn:setScale(Adapter.MinScale)
        self.mParentLayer:addChild(statsBtn, 20)
        self.mStatsBtn = statsBtn
    end

    -- 音效
    pauseGameBackgroundMusic()
    self.mSoundId = playEffect("music_battle_lost.mp3")
end

function BattleLoseHintLayer:onEnter()
   
end

function BattleLoseHintLayer:onExit()
    if self.mSoundId then 
        stopEffect(self.mSoundId)
    end
    resumeGameBackgroundMusic()
end

function BattleLoseHintLayer:onEnterTransitionFinish()
    --- 添加当前等级，和经验值进度显示
    if self.mXzyyData then
        self:createXzyyInfor()
    else
        self:addCurExpProg()
    end

    self:addAdvanceListView()
end

function BattleLoseHintLayer:setAutoFight(isAuto)
    if isAuto then 
        self.mCloseBtn:setTitleText(TR("结束挂机"))
        self.mCloseBtn:setPositionX(Adapter.AutoPosX(475))
        if self.btnAutoFight then
            self.btnAutoFight:setVisible(true)
        end
    else
        self.mCloseBtn:setTitleText(TR("关闭"))
        self.mCloseBtn:setPositionX(Adapter.AutoPosX(1136/2))
        if self.btnAutoFight then
            self.btnAutoFight:setVisible(false)
        end
    end
end

function BattleLoseHintLayer:addReceiptInfo(receipt)

    --- 将金币，经验和将魂数据重新组织，方便实现
    local imgGold = GetPlayerAttrImage(ResourcetypeSub.eGold)
    local heroExpIcon = GetPlayerAttrImage(ResourcetypeSub.eHeroExp)
    local imgExt = GetPlayerAttrImage(ResourcetypeSub.eEXP)
    local rewardData = {
        {icon = imgGold, posX = 340, posY = 390, count = receipt.coin},
        {icon = imgExt, posX = 535, posY = 390, count = receipt.exp},
        {icon = heroExpIcon, posX = 720, posY = 390, count = receipt.heroExp},
    }
    for i = 1, 3 do
        if rewardData[i].count then
            local icon = cc.Sprite:create(rewardData[i].icon)
            icon:setPosition(Adapter.AutoPos(rewardData[i].posX, rewardData[i].posY))
            icon:setScale(Adapter.MinScale)
            self.mParentLayer:addChild(icon)

            local labelCount = ui.newLabel({
                text = "+"..tostring(rewardData[i].count),
                x = Adapter.AutoPosX(rewardData[i].posX + 70),
                y = Adapter.AutoPosY(rewardData[i].posY),
                font = _FONT_DEFAULT,
                size = 23,
                color = ColorList.ccWhite,
                needShadow = true,
                --outlineColor = ColorList.ccOutline,
                align = ui.TEXT_ALIGN_LEFT,
                valign = ui.TEXT_ALIGN_CENTER,
            })
            labelCount:setScale(Adapter.MinScale)
            self.mParentLayer:addChild(labelCount)
        end
    end
end

--- 添加当前等级，和经验值进度显示
function BattleLoseHintLayer:addCurExpProg()
    --- 显示当前等级
    local level = NetworkResData:getPlayerInfo().Lv
    local labelCount = ui.newLabel({
        text = TR("等级.")..tostring(level),
        x = Adapter.AutoPosX(300),
        y = Adapter.AutoPosY(340),
        font = _FONT_TITLE,
        size = 24,
        color = ColorList.ccWhite,
        needShadow = true,
        --outlineColor = ColorList.ccBlack,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    labelCount:setScale(Adapter.MinScale)
    self.mParentLayer:addChild(labelCount)
    ---计算当前等级下的剩余经验，以及升级到下一级需要的经验
    local exp, maxExp  = CalcUpdataLvExp()
    self.mProgressBar = require("Common.ProgressBar").new({
        bgImage = "zdjs_12.png",
        barImage = "zdjs_13.png",
        currValue = exp,
        maxValue= maxExp,
        barType = ProgressBarType.eHorizontal,
        needLabel = true,
        --percentView = true,
        color = ColorList.ccWhite,
        outlineColor = ColorList.ccOutline
    })
    self.mProgressBar:setScale(Adapter.MinScale)
    self.mProgressBar:setPosition(Adapter.AutoPos(623, 340))
    self.mParentLayer:addChild(self.mProgressBar)
end

function BattleLoseHintLayer:addAdvanceListView()

    local AdvanceList = {
        {type = 0, icon = "c_149.png" },
        {type = 1, icon = "c_119.png" },
        {type = 2, icon = "c_113.png" },
        {type = 3, icon = "c_127.png" },
        {type = 4, icon = "c_117.png" },
       --{type = 5, icon = "c_123.png" },
        --{type = 6, icon = "c_128.png" },
    }

    self.mListView = ccui.ListView:create()
    -- set list view ex direction
    self.mListView:setDirection(ccui.ScrollViewDir.horizontal)
    self.mListView:setBounceEnabled(true)
    self.mListView:setContentSize(Adapter.AutoSize(560, 120))
    self.mListView:setPosition(Adapter.AutoPos(290, 140))
    self.mParentLayer:addChild(self.mListView)
    
    if NetworkResData:getPlayerInfo().VipEXP > 0 then 
         table.remove(AdvanceList, 1)
    end
    for i = 1, table.maxn(AdvanceList) do
        local data = AdvanceList[i]
        local lvItem = ccui.Layout:create()
        lvItem:setContentSize(Adapter.AutoSize(140, 120))

        local pButton = ui.newButton({
            normalImage = data.icon,
            position = Adapter.AutoPos(70, 60),
            clickAction = function()
                self:switchScene(data.type)
            end
        })
        pButton:setScale(Adapter.MinScale)
        lvItem:addChild(pButton)

        self.mListView:pushBackCustomItem(lvItem)
    end
    self.mListView:setItemsMargin(2.5)
end

function BattleLoseHintLayer:switchScene(type)

    if type == 0 then
        local layer = require("Home.FirstRechargeLayer").new()
        self:addChild(layer)
        --game.replaceScene(require("Home.RechargeScene").new(), "CCtransitionCrossFade", 0.0)
    elseif type == 1 then
        local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eHeroLvUp)
        if not isOpen then
            ui.showFlashView({parent = self, text = retInfo.openMessage})
            return
        end
        game.replaceScene(require("Hero.HeroListScene").new(), "CCtransitionCrossFade", 0.0)
    elseif type == 2 then
        local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eEquipLvUp)
        if not isOpen then
            ui.showFlashView({parent = self, text = retInfo.openMessage,})
            return
        end
        game.replaceScene(require("Equipment.EquipmentScene").new({currLayerFlag=EquipPageFlag.eEnhancePage}), "CCtransitionCrossFade", 0.0)
    elseif type == 3 then
        local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeShrine)
        if not isOpen then
            ui.showFlashView({parent = self, text = retInfo.openMessage,})
            return
        end
        game.replaceScene(require("Practice.ShrineScene").new(), "CCtransitionCrossFade", 0.0)
    elseif type == 4 then
        local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeLightenStar)
        if not isOpen then
            ui.showFlashView({parent = self, text = retInfo.openMessage,})
            return
        end
        game.replaceScene(require("Practice.LightenStarScene").new(), "CCtransitionCrossFade", 0.15)
    elseif type == 5 then
        local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeCallStar)
        if not isOpen then
            ui.showFlashView({parent = self, text = retInfo.openMessage,})
            return
        end
        ui.showFlashView({parent = self,text = TR("暂未开放"),})
    elseif type == 6 then
        local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.ePracticeZB)
        if not isOpen then
            ui.showFlashView({parent = self, text = retInfo.openMessage,})
            return
        end
        ui.showFlashView({parent = self,text = TR("暂未开放"),})
    end
end

function BattleLoseHintLayer:createXzyyInfor()
    require("Config.BddClearanceModel")
    require("Config.BddNodeModel")

    --标题
    local title = ui.newLabel({
        text = TR("通关评价"),
        x = Adapter.AutoPosX(1136/2),
        y = Adapter.AutoPosY(400),
        font = _FONT_TITLE,
        size = 30,
        color = ColorList.ccGold,
        needShadow = true,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    title:setScale(Adapter.MinScale)
    self.mParentLayer:addChild(title)


    local text = BddClearanceModel.items[BddNodeModel.items[self.mXzyyData].clearanceID].description
    local labelCount = ui.newLabel({
        text = TR("未达成通关条件:") .. text,
        x = Adapter.AutoPosX(1136/2),
        y = Adapter.AutoPosY(340),
        font = _FONT_TITLE,
        size = 24,
        color = ColorList.ccWhite,
        needShadow = true,
        align = ui.TEXT_ALIGN_LEFT,
        valign = ui.TEXT_ALIGN_CENTER,
    })
    labelCount:setScale(Adapter.MinScale)
    self.mParentLayer:addChild(labelCount)

end

return BattleLoseHintLayer



