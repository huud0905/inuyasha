--[[
    文件名：EmbattleLayer
    描述：布阵页面
    创建人：xiaoxiang
    创建时间：2014.9.4
-- ]]
require("Config.HeroModel")
--英雄下面的背景图,顺序排列，1到6号位
local heroBottomPosList = {
        cc.p(650, 370),
        cc.p(600, 220),
        cc.p(550, 60),
        cc.p(350, 370), 
        cc.p(250, 220),
        cc.p(150, 60),
} 

--英雄下面的背景图,顺序排列用来处理位置检测,顺序排列，1到6号位
local heroBottomSpriteList = {
    
}

--每个位置上面的Z值，顺序排列，1到6号位
local heroZOrder = {
    10, 20, 30, 10, 20, 30
}



--本地保存的玩家布阵信息
local formationInfo = {    
}

--上传使用数组
local updataInfo = {
}

--布阵界面生存标记
local alive


local EmbattleLayer = class("EmbattleLayer", function()
    local self
    self = require("Common.ModalColorLayer").new({
        bgImage = "bz_3.jpg",
        title = TR("布阵"),
        closeBtnImage = "c_15.png", 
        useBgAsParent = true,
        needDealMargin = false,
        showPlayerAttrs = {ResourcetypeSub.eDiamond, ResourcetypeSub.eGold},
        --[[
        returnAction = function()
            --关闭按钮执行不同的操作
            self:removeFromParent()
        end
        --]]
        })
     return self
end)

--构造函数
function EmbattleLayer:ctor(param)
    local bgSprite = self.mBgSprite
    --右边的描述文字
    local bgLable =  ui.createLabelWithBg({
        bgFilename = "bz_4.png",
        labelStr = TR("1号位,2号位和3号位称为前排,4号位,5号位和6号位称为后排,通常优先攻击前排1号位,建议将防御和血量高的人物放在前排"),
        color = ColorList.ccBlack,
        fontSize = 20,
        labelWidth= 200,
        offsetRate = 0.12,
        fontName = _FONT_LiSHU,
    })
    bgLable:setPosition(968, 315)
    bgSprite:addChild(bgLable)

    --文字上下边的小横杠
    local lineSpriteAbove, lineSpriteBelow = cc.Sprite:create("bz_5.png"), cc.Sprite:create("bz_5.png")
    bgLable:addChild(lineSpriteAbove)
    bgLable:addChild(lineSpriteBelow)
    lineSpriteAbove:setPosition(130,220)
    lineSpriteBelow:setPosition(130,50)

    --拖动英雄交换位置提示标签
    local dragTipLabel = ui.createLabelWithBg({
        bgFilename = "bz_6.png",
        labelStr = TR("拖动人物交换位置"),
        color = ColorList.ccBlack,      
        alignType = cc.TEXT_ALIGNMENT_CENTER,  
        fontName = _FONT_LiSHU,   
        fontSize = 28, 
    })
    dragTipLabel:setPosition(968, 140)
    bgSprite:addChild(dragTipLabel)
    
     --英雄下面的背景图和位置上面的英雄名字面板
    for k,v in pairs(heroBottomPosList) do
        --背景图
        local sprite = cc.Sprite:create("bz_1.png")
        bgSprite:addChild(sprite)
        sprite:setPosition(v)
        heroBottomSpriteList[k] = sprite
        
        --需要显示改位置布阵顺序的信息
        local indexLabel = ui.newLabel({
           text = TR("号位") .. " " .. k,
           size = 26,
           outlineColor = ColorList.ccOutline,
           outlineSize = 2,
           font = _FONT_BUTTON,
           needOutLine = true,
        })
        indexLabel:setPosition(115,45)
        sprite:addChild(indexLabel)
    end
    
    --玩家的模型数组
    self.heroAniVec = {}
    
    local function createUi()
        --更新节点       
        self:init()
    end
   
    --从服务器获取布阵信息
    EmbattleLayer:requestServer("GetFormation",createUi)
    
    
    
    alive = true
    
    self:registerScriptHandler(function(event)
        if event == "cleanup" then
            alive = false
        end
    end)
   
end


--初始化,界面元素等
function EmbattleLayer:init(parameters)   
    
    --创建玩家的英雄模型
    for k,v in pairs(heroBottomPosList) do                
        --获取slot信息
        local tempFormationInfo = NetworkResData:getFormationInfo()            
        --获取英雄信息
        local heroInfo = tempFormationInfo.SlotInfos[formationInfo["Formation" .. k]]
        --跟新上传数组
        updataInfo[k] = formationInfo["Formation" .. k]
        --删除阵营图标
        --local raceSprite = heroNameLabel[k]:getChildByName("raceSprite")    
        --raceSprite = raceSprite and raceSprite:removeFromParent()   
        if heroInfo and IdIsValid(heroInfo.HeroId) then        
            local heroAni = self.heroAniVec[k]           
            if not heroAni then
                heroAni = heroAni or cc.Node:create()
                self.mBgSprite:addChild(heroAni)
                heroAni:setPosition(v)
                heroAni.posID = k
                local animation = figure.createFigure({
                        heroModelID = heroInfo.HeroModelId,                   
                        parent = heroAni,                       
                        scale = 0.5,
                        clickAction = function(event, x, y, contains, cardNode, touch)                       
                            --处理拖动事件
                            if event == "moved" then
                                local scaleY = cc.Director:getInstance():getWinSizeInPixels().height /  CONFIG_SCREEN_HEIGHT
                                local scaleX = cc.Director:getInstance():getWinSizeInPixels().width /  CONFIG_SCREEN_WIDTH
                                local minScale = scaleX < scaleY and scaleX or scaleY
                                --获取移动坐标
                                local x,y = heroAni:getPositionX() + touch:getDelta().x / minScale,
                                heroAni:getPositionY() + touch:getDelta().y / minScale

                                heroAni:setPosition(x,y)
                               
                              
                            elseif event == "ended" then
                                self:positionCheck(heroAni.posID,heroAni)                      
                            elseif event == "begin" then                       
                                --设置较大z                        
                                heroAni:setLocalZOrder(heroZOrder[k] * 10)                          
                            end 
                            
                        end})            
                 --设置模型的z值
                 heroAni:setLocalZOrder(heroZOrder[k])
                 --设置模型的名字        
                 --插入管理数组
                 --table.insert(self.heroAniVec,heroAni)          
                 self.heroAniVec[k] = heroAni
                 --需要显示英雄的阵营
                 --获得英雄阵营的背景图
                 --[[local imageStr = GetHeroRaceImg(HeroModel.items[heroInfo.HeroModelId].raceID)       
                 if string.len(imageStr) ~= 0 then  
                     local raceSprite = cc.Sprite:create(imageStr)
                     raceSprite:setPosition(12,130)
                     raceSprite:setScale(0.5)
                     heroNameLabel[k]:addChild(raceSprite,0,"raceSprite")
                 end]]
                 
                --如果模型 specialType == 255 需要显示为玩家的名字
                local nameStr = HeroModel.items[heroInfo.HeroModelId].name
                if HeroModel.items[heroInfo.HeroModelId].specialType == 255 then
                    nameStr = NetworkResData:getPlayerInfo().PlayerName
                end
               
                local nameLabel = self:createNameLabel(nameStr,GetColorByQuality(HeroModel.items[heroInfo.HeroModelId].quality,1,true) or ColorList.ccBlack)
                nameLabel:setPosition(-80,200)            
                heroAni:addChild(nameLabel)
             end            
        else
                        
        end           
    end 
end

--对玩家操作进行判断交换英雄的位置 index位置 obj当前对象
function EmbattleLayer:positionCheck(index,obj)
    --移动一个节点的位置
    local function fromTo(n1,n2)
        if self.heroAniVec[n1] then
            local action = cc.MoveTo:create(0.1,heroBottomPosList[n2])
            self.heroAniVec[n1]:setLocalZOrder(heroZOrder[n2])
            self.heroAniVec[n1]:runAction(action)
            self.heroAniVec[n1].posID = n2
        end       
    end

 


	--判定是否需要交换数据
    for k,v in pairs(heroBottomSpriteList) do
	   if index ~= k then
	       --是否交换位置的判断
	       --动画的坐标和背景图坐标是相同坐标系
           local x,y = obj:getPosition()
           local boundingBox = v:getBoundingBox()
           boundingBox.height = boundingBox.height * 1.5
	       if cc.rectContainsPoint(boundingBox,cc.p(x,y)) then
               --需要交换 
               --交换formationInfo中的信息
               formationInfo["Formation" .. index],formationInfo["Formation" .. k] =
                    formationInfo["Formation" .. k], formationInfo["Formation" .. index]
               --交换上传数组数据
               updataInfo[index],updataInfo[k] = updataInfo[k], updataInfo[index]
               local function callBack(response) 

                    --屏蔽点击
                    local layer = cc.Layer:create()
                    layer:setContentSize(cc.Director:getInstance():getWinSizeInPixels())
                    layer:setTouchEnabled(true)
                    layer:registerScriptTouchHandler(function( ... )
                        return true
                    end) 
                    self:addChild(layer)
                    layer:runAction(cc.Sequence:create(cc.DelayTime:create(0.1),cc.RemoveSelf:create()))



                    --交换成功
                    if response.Value and response.Status == 0 then
                        --更新NetworkResData中的数据
                        --有问题
                        --NetworkResData:updateFormationInfo(nil, nil, self.mEmbattle)
                    --交换失败
                        --交换动画
                        fromTo(index,k)
                        fromTo(k,index)
                        --交换节点位置
                        self.heroAniVec[index],self.heroAniVec[k] = self.heroAniVec[k],self.heroAniVec[index]
                        
                        
                    else
                       --需要还原数据
                        formationInfo["Formation" .. index],formationInfo["Formation" .. k] =
                            formationInfo["Formation" .. k], formationInfo["Formation" .. index]
                        updataInfo[index],updataInfo[k] = updataInfo[k], updataInfo[index]
                        
                        fromTo(index,index)
                        
                        --ui.showFlashView({parent = self, text = TR("操作失败"),})
                    end
                    --更新界面
                    --self:updataUi(index,k)                                             
               end
               --上传到服务器
               self:requestServer("Change",callBack)
               return
	       end
	   end
	end
	--更新界面
    --self:updataUi(index)
    fromTo(index,index)
    
end

--跟新界面上显示的内容
function EmbattleLayer:updataUi(index,k) 
    --删除动画
    for i = 1,6 do
        if self.heroAniVec[i] and (i == index or i == k) then
            self.heroAniVec[i]:removeFromParent()
            self.heroAniVec[i] = nil
        end
    end
    --根据formationInfo的信息来跟新界面显示   
    self:init(parameters)
end

--获取或则上传数据到服务器
function EmbattleLayer:requestServer(method,callBack)
   
    local methodVec = {
        
        ["GetFormation"] = {["arg"] = {},["callBack"] = function(response)
            formationInfo = response.Value.SlotFormationInfo            
        NetworkResData:updateFormationInfo(nil, nil, formationInfo)
        end},
        
        ["Change"] = {["arg"] = updataInfo,["callBack"] = function(response)
        if response.Value and response.Value.SlotFormationInfo then
        formationInfo = response.Value.SlotFormationInfo
        NetworkResData:updateFormationInfo(nil, nil, formationInfo)
        end
        end},
    }
    
    
    
    LoadingWait:begin()
    HttpRequest("SlotFormation", method, methodVec[method].arg, function(response) 
            LoadingWait:ends()
            if alive then
                if response.Value and response.Status == 0 then
                    methodVec[method].callBack(response)            
                end
                local result = callBack and callBack(response) 
            end                                                       
    end)   
end

--创建名字面板的函数,斗舞大会，白灵悟道会用到
function EmbattleLayer:createNameLabel(str,color,size)
    -- body
    local needShadow = true
    if color.r == 0 and color.g == 0 and color.b == 0 then
        needShadow = false
    end
    local node = cc.Sprite:create("bz_2.png")
    node:setAnchorPoint(cc.p(0.5,1))
    --如果含有字符
    if str:find("%a") then
        local label = ui.newLabel({
                text = str,
                color = color,
                font = _FONT_PANGWA,
                size = size or 26,
                needOutLine = needShadow,
            })
        node:addChild(label)
        label:setRotation(90)
        label:setAnchorPoint(cc.p(0,0.5))
        label:setPosition(node:getContentSize().width * 0.4,node:getContentSize().height * 0.9)
    else
        --如果是中文字符
        local name = ""
        for i = 1,str:utf8len() do
            local letter = str:utf8sub(i,i)
            name = name .. letter .. "\n"
        end
        local label = ui.newLabel({
                text = name,
                color = color,
                font = _FONT_PANGWA,
                size = size or 26,
                needOutLine = needShadow,
                align = cc.TEXT_ALIGNMENT_CENTER,
            })
        node:addChild(label)
        label:setAnchorPoint(cc.p(0.5,1))
        label:setPosition(node:getContentSize().width * 0.4,node:getContentSize().height * 0.9)
    end
    return node
end 


 
return EmbattleLayer
