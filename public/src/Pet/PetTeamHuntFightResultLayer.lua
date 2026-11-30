--[[
    文件名: PetTeamHuntFightResultLayer.lua
    描述: 组队狩猎组队战斗结算界面
    创建人: yuechunlin
    创建时间:  2017.03.21
--]]

local PetTeamHuntFightResultLayer = class("PetTeamHuntFightResultLayer", function ( ... )
    return display.newLayer()
end)

function PetTeamHuntFightResultLayer:ctor( ... )
    self.mData = require("Pet.PetTeamHuntData")
    self.mFightInfo = self.mData:getFightCacheInfo()

    if self.mFightInfo and (self.mFightInfo.IsWinFight == true or self.mFightInfo.IsWinFight == 1 or self.mFightInfo.IsWin == 1 or self.mFightInfo.IsWin == true) then
        self:createSuccessView()
    else
        self:createFailView()
    end
end

function PetTeamHuntFightResultLayer:createSuccessView( ... )
    local tempLayer = require("Common.ModalColorLayer").new({
        bgImage        = "zdjs_5.png",
        closeBtnImage  = "",
    })
    self:addChild(tempLayer)

    local tempEffect = ui.newEffect({
        parent      = self,
        effectName  = "effect_ui_zhandoushengli",
        animation   = "xunzhuan",
        position    = cc.p(display.cx, Adapter.AutoPosY(440)),
        loop        = true,
        endRelease  = false
    })
    tempEffect:setScale(Adapter.MinScale)

    tempEffect = ui.newEffect({
        parent      = self,
        effectName  = "effect_ui_zhandoushengli",
        animation   = "zhandoushengli",
        position    = cc.p(display.cx, Adapter.AutoPosY(480)),
        loop        = false,
        endRelease  = false,
    })
    tempEffect:setScale(Adapter.MinScale)

    local  tempLabel = ui.newLabel({
        text        = TR("恭喜获得以下奖励"),
        color       = ColorList.ccBlack,
        font        = _FONT_PANGWA,
        size        = 22 * Adapter.MinScale,
    })
    tempLabel:setPosition(cc.p(Adapter.AutoPosX(480), Adapter.AutoPosY(370)))
    self:addChild(tempLabel)

    local tempListView = ccui.ListView:create()
    tempListView:setContentSize(cc.size(460, 180))
    tempListView:setAnchorPoint(cc.p(0.5, 0))
    tempListView:setPosition(display.cx, Adapter.AutoPosY(200))
    tempListView:setDirection(ccui.ScrollViewDir.horizontal)
    tempListView:setTouchEnabled(true)
    tempListView:setBounceEnabled(true)
    tempListView:setScale(Adapter.MinScale)
    self:addChild(tempListView)

    local tempRewardList = analysisGameResoureList(self.mFightInfo.BaseGetGameResourceList or {})
    for index, item in ipairs(tempRewardList) do
        local cellSize = cc.size(120, 180)
        local cell = ccui.Layout:create()
        cell:setContentSize(cellSize)

        local tempCard = createCardNode(item)
        local tempSize = tempCard:getContentSize()
        tempCard:setPosition(cc.p(tempSize.width / 2, 90))
        cell:addChild(tempCard)
        tempListView:pushBackCustomItem(cell)
    end

    local tempBtn = ui.newButton({
        normalImage = "c_76.png",
        text        = TR("确 定"),
        clickAction = function ( ... )
            game.replaceScene(require("Pet.PetTeamHuntScene").new())
        end
    })
    tempBtn:setScale(Adapter.MinScale)
    tempBtn:setPosition(cc.p(display.cx, Adapter.AutoPosY(120)))
    self:addChild(tempBtn)
end

function PetTeamHuntFightResultLayer:createFailView( ... )
    local tempLayer = require("Common.ModalColorLayer").new({
        bgImage        = "zdjs_6.png",
        closeBtnImage  = "",
    })
    self:addChild(tempLayer)

    local tempEffect = ui.newEffect({
        parent      = self,
        effectName  = "effect_ui_zhandoushibai",
        animation   = "xuanzhuan",
        position    = Adapter.AutoPos(1136 / 2, 450),
        loop        = true,    -- 是否循环显示
        endRelease  = false
    })
    tempEffect:setScale(Adapter.MinScale)

    tempEffect = ui.newEffect({
        parent      = self,
        effectName  = "effect_ui_zhandoushibai",
        animation   = "zi",
        position    = Adapter.AutoPos(1136 / 2, 520),
        loop        = false,
        endRelease  = false
    })
    tempEffect:setScale(Adapter.MinScale)

    local tempPoint = {Adapter.AutoPosX(250), Adapter.AutoPosX(886)}
    local sideDefs = {
        { text = "Phe Ta", color = cc.c3b(0x66, 0xEE, 0xFF) },
        { text = "Phe Địch", color = cc.c3b(0xFF, 0x66, 0x66) },
    }
    for i, info in ipairs(sideDefs) do
        local pill = ui.newScale9Sprite("c_12.png")
        pill:setContentSize(cc.size(130, 44))
        pill:setPosition(cc.p(tempPoint[i], Adapter.AutoPosY(300)))
        pill:setScale(Adapter.MinScale)
        self:addChild(pill)

        local sideLbl = ui.newLabel({
            text = info.text,
            font = _FONT_PANGWA,
            size = 24,
            color = info.color,
            needOutLine = true,
            align = ui.TEXT_ALIGN_CENTER,
            valign = ui.TEXT_VALIGN_CENTER,
            x = 65,
            y = 22,
        })
        pill:addChild(sideLbl)
    end

    tempPoint = {Adapter.AutoPosX(416), Adapter.AutoPosX(720)}
    local blueInfo, redInfo = self.mData:getGroupHeros()
    for round = 1, 3 do
        for group, v in ipairs({blueInfo[round], redInfo[round]}) do
            local tempCard = require("Common.CardNode").new()
            tempCard:setCardData({
                resourceTypeSub = ResourcetypeSub.eHero,
                instanceData    = {HeroModelId = v.HeroModelId or v.HeadImageId},
                cardShowAttrs   = {CardShowAttr.eBorder},
                isBigCard       = false,
                fashionModelId  = v.FashionModelId,
                PVPInterLv      = v.PVPInterLv,
            })
            tempCard:setScale(Adapter.MinScale)
            tempCard:setPosition(cc.p(tempPoint[group], Adapter.AutoPosY(580 - round * 140)))
            self:addChild(tempCard)

            local tempSize = tempCard:getContentSize()

            local quality = GetResourceQuality(ResourcetypeSub.eHero, v.HeroModelId)
            tempLabel = ui.newLabel({
                text        = v.Name,
                font        = _FONT_PANGWA,
                color       = GetColorByQuality(quality, 1, true),
                size        = 20,
                needOutLine = true,
            })
            tempLabel:setPosition(cc.p(tempSize.width / 2, -12))
            tempCard:addChild(tempLabel)

            local isSuccess = self.mData:isSuccessThisRound(round)
            local tempSuccess = false
            if (group == 1 and isSuccess) or (group == 2 and not isSuccess) then
                tempSuccess = true
            end
    
            local badgeNode = ui.newScale9Sprite("c_12.png")
            badgeNode:setContentSize(cc.size(66, 26))
            badgeNode:setScale(1.8)
            badgeNode:setPosition(cc.p(34, tempSize.height - 14))
            tempCard:addChild(badgeNode, 5)
            local badgeLbl = ui.newLabel({
                text = tempSuccess and "Thắng" or "Thua",
                font = _FONT_PANGWA,
                size = 18,
                color = tempSuccess and cc.c3b(0x70, 0xFF, 0x50) or cc.c3b(0xFF, 0x55, 0x55),
                needOutLine = true,
                align = ui.TEXT_ALIGN_CENTER,
                valign = ui.TEXT_VALIGN_CENTER,
                x = 33,
                y = 13,
            })
            badgeNode:addChild(badgeLbl)
            badgeNode:runAction(cc.ScaleTo:create(0.15, 1))
    
            -- 失败的时候要加个效果
            if not tempSuccess then
                local tempSprite = ui.newSprite("zd_20.png")
                tempSprite:setPosition(cc.p(tempSize.width * 0.5, tempSize.height / 2))
                tempSprite:setScale(1.5)
                tempCard:addChild(tempSprite)
                tempSprite:runAction(cc.ScaleTo:create(0.15, 1))
            end
        end

        local replayBtn = ui.newButton({
            normalImage = "c_76.png",
            text = "Xem Lại",
            fontSize = 20,
            clickAction = function ( ... )
                local tempInfo = self.mData:getFightObjsByRound(round)
                if tempInfo then
                    self:startBattle(tempInfo)
                else
                    ui.showFlashView({text = TR("战斗已过期,暂时无法查看")})
                end
            end
        })
        replayBtn:setScale(0.78 * Adapter.MinScale)
        replayBtn:setPosition(cc.p(display.cx, Adapter.AutoPosY(580 - round * 140)))
        self:addChild(replayBtn)
    end

    local okBtn = ui.newButton({
        normalImage = "c_76.png",
        text        = TR("确 定"),
        clickAction = function ( ... )
            game.replaceScene(require("Pet.PetTeamHuntScene").new())
        end
    })
    okBtn:setScale(Adapter.MinScale)
    okBtn:setPosition(cc.p(display.cx, Adapter.AutoPosY(60)))
    self:addChild(okBtn)
end

function PetTeamHuntFightResultLayer:startBattle( fightInfo )
    local display = getBattleDisplayInfo(BattleType.eCheckBattle)
    require("ComBattle.BattleEntry"):startBattle({
        data     = fightInfo,
        skip     = display.skip,
        tuoguan  = display.tuoguan,
        skill    = display.skill,
        mapId    = ConfigFunc:getBattleNodeBgList(),
        callback = function(result, layer)
            local scene = require("Pet.PetTeamHuntFightScene").new(true)
            game.replaceScene(scene)

            local layer = require("Pet.PetTeamHuntFightResultLayer").new()
            scene:addChild(layer, 5)
        end
    })
end

return PetTeamHuntFightResultLayer