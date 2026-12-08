--[[
文件名: HttpClient.lua
描述：Http请求和响应模块封装
创建人：shuaixitao
创建时间：2014.03.17
-- ]]


require("Data.NetworkResData")
require("Common.CommonFunc")

-- 缓存网络请求数据
RequestQueue = {}
-- 当前是否正在请求网络
isRequesting = false

local ServerMessage = require("Network.ServerMessage")

local errorMsgLayer = nil   -- 错误提示框对象
local needCommitGuideData = nil -- 需要上传服务器的新手引导数据
local needCommitErrorData = nil -- 需要上传服务器的客户端错误信息

if not __PAGE_NAME then
    __PAGE_NAME = "/client.aspx"
end

-- 添加需要上传服务器的新手引导数据
function AddCommitGuideData(aGuideId, aOrdinal)
    if not aGuideId or not aOrdinal then
        return
    end
    if not needCommitGuideData then
        needCommitGuideData = {}
    end
    needCommitGuideData[aGuideId] = {GuideId = aGuideId, Ordinal = aOrdinal}
end

-- 获取需要上传服务器的新手引导数据
local function getCommitGuideData()
local ret = {}
if not needCommitGuideData then
    return ret
end
for index, item in pairs(needCommitGuideData) do
    table.insert(ret, item)
end
return ret
end

-- 获取需要上传服务器的客户端错误信息数据
local function getCommitErrorData()
if not needCommitErrorData then
    needCommitErrorData = {}
end
local tempData = LocalData:getNoneResData()
LocalData:clearNoneResData()

for index, item in pairs(tempData) do
    table.insert(needCommitErrorData, item)
end

return #needCommitErrorData > 0 and needCommitErrorData or nil
end

local caches = {}
local authEpoch = 0
local _silentWorkerUrl = nil
local _silentWorkerServerId = nil
local _idemSeq = 0
local _idemPrefix = tostring(os.time()) .. "_" .. tostring(math.random(100000, 999999))
local function _nextIdempotencyKey()
    _idemSeq = _idemSeq + 1
    return _idemPrefix .. "_" .. tostring(_idemSeq)
end
local function _isAllowedBackendRt(u)
    if type(u) ~= "string" or u == "" then return false end
    local lu = string.lower(u)
    if not lu:match("^https?://[^/%s]+$") then return false end
    if lu:find("workers%.dev", 1, false)
        or lu:find("pages%.dev", 1, false)
        or lu:find("://inuyasha%.onrender%.com", 1, false) then
        return false
    end
    return true
end
local _HOME_PINNED_MODS = {
    guild = true, guildfb = true, guildpvp = true, guildbattle = true, guildwarfare = true,
    playercharge = true, cardinfo = true, giftcode = true, timedactivity = true,
    redbag = true, friend = true, mail = true, chat = true, goddomain = true,
    leaderboard = true, pvp = true, pvpinter = true, pvpintertop = true, gddh = true,
    notice = true, fairpvp = true,
}
local function _canUseSilentWorker(modName, methName)
    if not _silentWorkerUrl or _silentWorkerUrl == "" then return false end
    local m = string.lower(tostring(modName or ""))
    local fn = string.lower(tostring(methName or ""))
    if m == "player" and (fn == "login" or fn == "login_fortest" or fn == "login_for_test" or fn == "newplayer") then
        return false
    end
    if _HOME_PINNED_MODS[m] then return false end
    return true
end

function ResetHttpAuthSession()
    authEpoch = authEpoch + 1
    _silentWorkerUrl = nil
    _silentWorkerServerId = nil
    isRequesting = false
    RequestQueue = {}
    caches = {}
    if type(__host_clear_auth_session) == "function" then
        pcall(__host_clear_auth_session)
    end
end

-- 页面提示错误
local function showHintLayer(hintStr, jumpLogin)
if errorMsgLayer then
    errorMsgLayer:removeFromParent()
    errorMsgLayer = nil
end
errorMsgLayer = require("Common.MessageBoxLayer").new({
bgImage = "c_43.png",
closeBtnImage = jumpLogin and "" or "c_15.png",
content = hintStr,
title = TR("提 示"),
middleBtnTitle = TR("确定"),
middleBtnCallback = function()
errorMsgLayer:removeFromParent()
errorMsgLayer = nil
if jumpLogin then
    ResetHttpAuthSession()
    if NetworkResData then
        pcall(NetworkResData.clearPlayerCacheInfo, NetworkResData)
        pcall(NetworkResData.setUserLoginInfo, NetworkResData, nil)
    end
    if LocalData and type(LocalData.saveLoginInfo) == "function" then
        pcall(LocalData.saveLoginInfo, LocalData, nil)
    end
    -- 通知渠道已登出游戏
    IPlatform:getInstance():logout()
    -- 跳转到登录页面
    game.replaceRootScene(require("Login.GameLoginScene").new(), "CCtransitionCrossFade", 0)
end
end
})
display.getRunningScene():addChild(errorMsgLayer, 512)
errorMsgLayer:registerScriptHandler(function(event)
if event == "cleanup" then
    errorMsgLayer = nil
end
end)
end

local function SendCacheRequest(retry46Count)
print("重新发生上一次Session过期的请求")
HttpRequest(caches.ModuleName, caches.MethodName, caches.Data, caches.cbFunc, caches.isLogin, caches.guideInfo, {
    retry46Count = (retry46Count or 0) + 1,
})
end


-- 被重复登录的弹窗
function gameLogout( tips )
    ResetHttpAuthSession()
    if NetworkResData then
        pcall(NetworkResData.clearPlayerCacheInfo, NetworkResData)
        pcall(NetworkResData.setUserLoginInfo, NetworkResData, nil)
    end
    if LocalData and type(LocalData.saveLoginInfo) == "function" then
        pcall(LocalData.saveLoginInfo, LocalData, nil)
    end
    require("Chat.ChatMng")
    ChatMng:logout()
    RequestQueue = {}
    local tipText = tostring(tips or "")
    if string.find(tipText, "đăng nhập lại", 1, true) or string.find(tipText, "重新登录", 1, true) then
        showHintLayer(tipText, true)
    else
        showHintLayer(string.format(TR("%s，请重新登录"), tipText), true)
    end
    LoadingWait:ends()
end

-- 发起网络请求:
-- 参数说明
--@ moduleName:模块接口名称, 参看PS1
--@ methodName: 对应moduleName下的方法名,参见PS1
--@ dValue:服务器端需要的参数表，以table方式打包传入即可
--@ callback: 网络响应的回调处理
function HttpRequest(moduleName, methodName, dValue, callback, isLogin, guideInfo, _internalOpts)
    local data = {}
    local playerId = ""
    local session = ""
    local internalOpts = type(_internalOpts) == "table" and _internalOpts or {}
    --release_print("HttpRequest ", moduleName, ":", methodName)

    -- 缓存请求数据
    local function cacheRequest()
    local tempItem = {}
    tempItem.module = moduleName
    tempItem.method = methodName
    tempItem.value = clone(dValue)
    tempItem.callback = clone(callback)
    tempItem.isLogin = isLogin
    tempItem.guideInfo = clone(guideInfo)
    tempItem.internalOpts = {
        idemKey = internalOpts.idemKey,
        retry46Count = internalOpts.retry46Count,
        workerRetried = internalOpts.workerRetried,
    }
    table.insert(RequestQueue, tempItem)
end

-- 处理下一个请求
local function requestNext()
if #RequestQueue > 0 then
    local reqInfo = RequestQueue[1]
    table.remove(RequestQueue, 1)
    if reqInfo then
        HttpRequest(reqInfo.module, reqInfo.method, reqInfo.value, reqInfo.callback, reqInfo.isLogin, reqInfo.guideInfo, reqInfo.internalOpts)
    end
end
end
--- 请求正在处理中
if isRequesting then
    print("Requesting. 缓存后续请求的数据")
    cacheRequest()
    print("RequestCount", #RequestQueue)
    return
end

local idemKey = (type(internalOpts.idemKey) == "string" and internalOpts.idemKey ~= "") and internalOpts.idemKey or _nextIdempotencyKey()
local retry46Count = tonumber(internalOpts.retry46Count) or 0
local workerRetried = (internalOpts.workerRetried == true)

local serverInfo = LocalData:getLoginServer() or {}
local srvId = tonumber(serverInfo.ServerID) or 1
local rawSrvUrl = tostring(serverInfo.ServerUrl or ""):gsub("/+$", "")
if rawSrvUrl == "" or rawSrvUrl:find("inuyasha%.onrender%.com", 1, false) or rawSrvUrl:find("pages%.dev", 1, false) or rawSrvUrl:find("workers%.dev", 1, false) then
    if srvId == 2 then
        rawSrvUrl = "https://inuyasha-server-2.onrender.com"
    elseif srvId == 3 then
        rawSrvUrl = "https://inuyasha-server-s3.onrender.com"
    else
        rawSrvUrl = "https://inuyasha-server.onrender.com"
    end
    serverInfo.ServerUrl = rawSrvUrl
end
local url = rawSrvUrl..__PAGE_NAME
if _silentWorkerUrl and _silentWorkerServerId and _silentWorkerServerId ~= srvId then
    _silentWorkerUrl = nil
    _silentWorkerServerId = nil
end
local _usedSilentWorker = false
if not isLogin and not workerRetried and _canUseSilentWorker(moduleName, methodName) then
    url = _silentWorkerUrl .. __PAGE_NAME
    _usedSilentWorker = true
end
if not isLogin then
    local playerInfo = NetworkResData:getPlayerInfo()
    if playerInfo then
        playerId = playerInfo.PlayerId
        session = playerInfo.Session
    end
end
local gameVersion = LocalData:getDebugVersion()
if not gameVersion then
    gameVersion = IPlatform:getInstance():getConfigItem("Version")
end
local tempPartnerID = IPlatform:getInstance():getConfigItem("PartnerID")
if tempPartnerID == "1121" then -- 台湾黑桃
    data.PartnerId = NetworkResData:getUserLoginInfo().PartnerId
else
data.PartnerId = tempPartnerID
end
data.ServerId = serverInfo.ServerID
data.Session = session
data.PlayerId = playerId
data.GameVersionId = gameVersion
data.ResourceVersionName= LocalData:getResourceVersionName()
data.MAC = IPlatform:getInstance():getDeviceMAC()
data.IDFA = IPlatform:getInstance():getDeviceUUID()
data.ModuleName = moduleName
data.MethodName = methodName
data.Data = dValue
data.ExtensionString = {}
data.ExtensionString.GuideInfo = getCommitGuideData()
if guideInfo then
    for k, v in pairs(guideInfo) do
        table.insert(data.ExtensionString.GuideInfo, v)
    end
end

data.ExtensionString.APPError = getCommitErrorData()
data.SendTick = NetworkResData:getCurrentTime()

--缓存出请求数据
caches = clone(data)
caches.cbFunc = callback
caches.isLogin = isLogin
caches.guideInfo = clone(guideInfo)

local encodeData = json.encode(data)
dump(url, "Post Url")
dump(encodeData, "Post Data")

local reqEpoch = authEpoch
local xhr = cc.XMLHttpRequest:new()
xhr.responseType = cc.XMLHTTPREQUEST_RESPONSE_BLOB
xhr.timeout = 25
xhr:open("POST", url)
if type(xhr.setRequestHeader) == "function" then
    pcall(xhr.setRequestHeader, xhr, "X-Idempotency-Key", idemKey)
end
local responseHandled = false
local function onResponse(event)
if responseHandled then
    return
end
responseHandled = true
-- Drop stale in-flight responses if player logged out / switched session
if reqEpoch ~= authEpoch then
    return
end
--release_print("HttpRequest onResponse", moduleName, ":", methodName)
local response = nil
local statusCode = xhr.status

local function retryOnHome()
    _silentWorkerUrl = nil
    _silentWorkerServerId = nil
    isRequesting = false
    HttpRequest(moduleName, methodName, dValue, callback, isLogin, guideInfo, {
        idemKey = idemKey,
        retry46Count = retry46Count,
        workerRetried = true,
    })
end

if CCApplication:getInstance():getTargetPlatform() == cc.PLATFORM_OS_ANDROID then
    dump(string.format("%d", statusCode), "Response Status")
end
if event == "SUCCESS" then
    if statusCode == 200 then
        local okDecode, decodedRes = pcall(cjson.decode, xhr.response)
        if not okDecode or type(decodedRes) ~= "table" then
            if _usedSilentWorker then
                retryOnHome()
                return
            end
            LoadingWait:ends()
            if callback then
                pcall(callback, { Status = -99999 })
            end
            isRequesting = false
            requestNext()
            return
        end
        response = decodedRes
        if type(response) == "table" then
            local nextRt = response._rt
            if nextRt == nil and type(response.Value) == "table" then
                nextRt = response.Value._rt
            end
            if type(nextRt) == "string" then
                local cleanRt = nextRt:gsub("/+$", "")
                if cleanRt == "" then
                    _silentWorkerUrl = nil
                    _silentWorkerServerId = nil
                elseif _isAllowedBackendRt(cleanRt) then
                    _silentWorkerUrl = cleanRt
                    _silentWorkerServerId = srvId
                end
            elseif (not _usedSilentWorker) and response.Status == 0 and _silentWorkerUrl ~= nil
                and _HOME_PINNED_MODS[string.lower(tostring(moduleName or ""))] then
                _silentWorkerUrl = nil
                _silentWorkerServerId = nil
            end
        end
        if CCApplication:getInstance():getTargetPlatform() == cc.PLATFORM_OS_ANDROID then
            dump(response, "Response Data")
        else
        --                    dump(response)
    end
    if response.Status == 0 then
        needCommitGuideData = nil
        needCommitErrorData = nil

        local seenAvatarIds = {}
        local function asInstanceList(val)
            if type(val) ~= "table" then return {} end
            if val.Id ~= nil or val.EquipModelId ~= nil or val.TreasureModelId ~= nil or val.HeroModelId ~= nil then
                return { val }
            end
            return val
        end
        local function filterDropGroup(grp)
            if type(grp) ~= "table" then return nil end
            local out, hasAny = {}, false
            local spec = {
                Equip = { mod = "Config.EquipModel", key = "EquipModelId" },
                Treasure = { mod = "Config.TreasureModel", key = "TreasureModelId" },
                Hero = { mod = "Config.HeroModel", key = "HeroModelId" },
                Gem = { mod = "Config.GemModel", key = "ModelId" },
                Zhenjue = { mod = "Config.ZhenjueModel", key = "ModelId" },
                WarfarespiritInfo = { mod = "Config.WarfarespiritModel", key = "WarfarespiritModelId" },
            }
            for k, v in pairs(grp) do
                local rule = spec[k]
                if rule and type(v) == "table" then
                    pcall(require, rule.mod)
                    local list = {}
                    for _, item in ipairs(asInstanceList(v)) do
                        if type(item) == "table" and item.Id and item[rule.key] and not seenAvatarIds[item.Id] then
                            seenAvatarIds[item.Id] = true
                            table.insert(list, item)
                        end
                    end
                    if #list > 0 then out[k] = list; hasAny = true end
                elseif k == "StarSign" or k == "NewWraith" or k == "Fashion" or k == "Pet" then
                    if type(v) == "table" and next(v) ~= nil then
                        out[k] = v
                        hasAny = true
                    end
                end
            end
            return hasAny and out or nil
        end

        --- 统一处理Avatar数据更新
        if response.Avatar then
            NetworkResData:updateAvatar(response.Avatar)
            local avSpec = {
                { field = "EquipInfo", mod = "Config.EquipModel", key = "EquipModelId", fn = NetworkResData.insertEquipItem },
                { field = "TreasureInfo", mod = "Config.TreasureModel", key = "TreasureModelId", fn = NetworkResData.insertTreasureItem },
                { field = "HeroInfo", mod = "Config.HeroModel", key = "HeroModelId", fn = NetworkResData.insertHero },
                { field = "GemInfo", mod = "Config.GemModel", key = "ModelId", fn = NetworkResData.insertGemItem },
                { field = "ZhenjueInfo", mod = "Config.ZhenjueModel", key = "ModelId", fn = NetworkResData.modifyZhenJueInfo },
                { field = "WarfarespiritInfo", mod = "Config.WarfarespiritModel", key = "WarfarespiritModelId", fn = NetworkResData.insertWarfarespirits },
                { field = "FashionInfo", mod = "Config.FashionModel", key = "ModelId", fn = NetworkResData.insertHeroFashion },
            }
            -- 批量同步期间暂缓 CalcPrefData:beginCheck，避免同步 N 件物品时触发 N 次重算
            local origBeginCheck = CalcPrefData and CalcPrefData.beginCheck
            local needBeginCheck = false
            if type(origBeginCheck) == "function" then
                CalcPrefData.beginCheck = function()
                    needBeginCheck = true
                end
            end
            for _, entry in ipairs(avSpec) do
                local raw = response.Avatar[entry.field]
                if type(raw) == "table" and type(entry.fn) == "function" then
                    pcall(require, entry.mod)
                    for _, item in ipairs(asInstanceList(raw)) do
                        if type(item) == "table" and item.Id and (item[entry.key] or item.FashionModelId) then
                            seenAvatarIds[item.Id] = true
                            local syncOk, syncErr = pcall(entry.fn, NetworkResData, item, true)
                            if not syncOk and __host_log then
                                __host_log("[HttpClient Sync Error]", entry.field, tostring(syncErr))
                            end
                        end
                    end
                end
            end
            if type(response.Avatar.ChipInfo) == "table" and type(NetworkResData.insertChip) == "function" then
                NetworkResData.mChipInfo = NetworkResData.mChipInfo or {}
                local existingChips = {}
                for _, c in ipairs(NetworkResData.mChipInfo) do
                    if type(c) == "table" and c.ChipId then existingChips[c.ChipId] = true end
                end
                local toAdd = {}
                for _, item in ipairs(response.Avatar.ChipInfo) do
                    if type(item) == "table" and item.ChipId and not existingChips[item.ChipId] then
                        existingChips[item.ChipId] = true
                        seenAvatarIds[item.ChipId] = true
                        table.insert(toAdd, item)
                    end
                end
                if #toAdd > 0 then pcall(NetworkResData.insertChip, NetworkResData, toAdd) end
            end
            if type(response.Avatar.DemonFashion) == "table" and type(NetworkResData.insertDemonFashion) == "function" then
                NetworkResData.mDemonFashionList = NetworkResData.mDemonFashionList or {}
                local existingDf = {}
                for _, d in ipairs(NetworkResData.mDemonFashionList) do
                    if type(d) == "table" and d.FashionId then existingDf[d.FashionId] = true end
                end
                local toAdd = {}
                for _, item in ipairs(response.Avatar.DemonFashion) do
                    if type(item) == "table" and item.FashionId and not existingDf[item.FashionId] then
                        existingDf[item.FashionId] = true
                        seenAvatarIds[item.FashionId] = true
                        table.insert(toAdd, item)
                    end
                end
                if #toAdd > 0 then pcall(NetworkResData.insertDemonFashion, NetworkResData, toAdd) end
            end
            if type(origBeginCheck) == "function" then
                CalcPrefData.beginCheck = origBeginCheck
                if needBeginCheck then
                    pcall(origBeginCheck, CalcPrefData)
                end
            end
        end
        --- 处理公会Avatar数据更新
        if response.GuildAvatar then
            NetworkResData:updateGuildAvatar(response.GuildAvatar)
        end
        --- 更新为服务器当前时间
        if response.TimeTick then
            NetworkResData:updateTimeTick(response.TimeTick)
        end
        --- 统一处理物品掉落物品添加到缓存数据（不处理在Avatar中已经更新缓存的数据）
        if response.Value and type(response.Value) == "table" then
            local cleanBase = nil
            if type(response.Value.BaseGetGameResourceList) == "table" then
                cleanBase = {}
                for _, grp in ipairs(response.Value.BaseGetGameResourceList) do
                    local sg = filterDropGroup(grp)
                    if sg then table.insert(cleanBase, sg) end
                end
                if #cleanBase == 0 then cleanBase = nil end
            end
            local cleanExtra = filterDropGroup(response.Value.ExtraGetGameResource)
            if cleanBase or cleanExtra or (type(response.Value.ChoiceGetGameResource) == "table" and next(response.Value.ChoiceGetGameResource) ~= nil) then
                NetworkResData:addDropToResData({
                BaseGetResource = cleanBase,
                ChiceResource = response.Value.ChoiceGetGameResource,
                ExtraGetResource = cleanExtra,
                })
            end
        end
    elseif response.Status ~= 0 then
    if response.Status == -1101 then -- "已经登陆", 登录已过期，需要重新登陆
        if _usedSilentWorker then
            retryOnHome()
            return
        end
        local serverTip = (type(response.Msg) == "string" and response.Msg ~= "" and response.Msg)
            or (type(response.Message) == "string" and response.Message ~= "" and response.Message)
            or ServerMessage[response.Status]
        gameLogout(serverTip)
        return   -- 如果是该错误，就不需要回调给调用者了，需要直接跳转到登录页面
    elseif response.Status == -1103 then -- 数据错误
    if not (caches.ModuleName == "Player" and caches.MethodName == "Login") and caches.PlayerId == "" then
        isRequesting = false
        RequestQueue = {}
        local hintStr = TR("玩家ID异常，请联系客服！")
        showHintLayer(string.format(TR("%s\n请尝试重新登录"), hintStr), true)
        LoadingWait:ends()--add
        return
    end
elseif response.Status == -1102 then
isRequesting = false
RequestQueue = {}
local hintStr = TR("玩家账号被锁定，请联系客服解锁！")
showHintLayer(hintStr, true)
LoadingWait:ends()--add
return
elseif response.Status == -46 then  --SessionId 已经过期，需要重新同步数据
if retry46Count < 2 then
    if response.Value then
        NetworkResData:updateInitData(response.Value)
    end
    isRequesting = false
    SendCacheRequest(retry46Count)
    return
else
    LoadingWait:ends()
    ui.showFlashView({text = TR("提示") .. ":" .. (ServerMessage[-46] or TR("会话同步失败，请重试"))})
end
elseif response.Status == -8 then -- "有新的资源版本"\
isRequesting = false
RequestQueue = {}
local errorMsgLayer = require("Common.MessageBoxLayer").new({
bgImage = "c_43.png",
closeBtnImage = "",
title = TR("提示"),
content = TR("您的客户端需要升级，是否前往下载？"),
leftBtnTitle = TR("退出"),
rightBtnTitle = TR("确定"),
rightBtnCallback = function()
IPlatform:getInstance():openUrl(response.Value)
end,
leftBtnCallback = function(parent)
--parent:removeFromParent()
--closeTopLayer()
cc.Director:getInstance():endToLua()
end
})
display.getRunningScene():addChild(errorMsgLayer, 512)
errorMsgLayer:registerScriptHandler(function(event)
if event == "cleanup" then
    errorMsgLayer = nil
end
end)
LoadingWait:ends()--add
return

elseif response.Status == -9 then -- "有新的资源版本"
ResetHttpAuthSession()
game.replaceRootScene(require("Login.StartGameScene").new(), "CCtransitionCrossFade", 0)
LoadingWait:ends()--add
return
else
if _usedSilentWorker and (response.Status == nil or response.Status == -1 or response.Status == -2 or response.Status == -99999) then
    retryOnHome()
    return
end
local customMsg = (response.Status == -1 and type(response.Msg) == "string" and response.Msg ~= "") and response.Msg
    or (response.Status == -1 and type(response.Message) == "string" and response.Message ~= "" and response.Message)
    or nil
local hintStr = customMsg or (response.Status ~= nil and ServerMessage[response.Status]) or nil
if hintStr then
    if not customMsg and (response.Status == -1 or response.Status == -2) then
        hintStr = string.format(TR("%s, 请尝试其他服务器或联系客服"),  hintStr)
    end
else
hintStr = string.format(TR("有未知错误发生,错误码(%s)"), tostring(response.Status or "nil"))
end
ui.showFlashView({text = TR("提示") .. ":"..hintStr})
end
end
elseif _usedSilentWorker then
    retryOnHome()
    return
end
else
if _usedSilentWorker then
    retryOnHome()
    return
end
if not response then
    response = {}
    response.Status = -99999
end
local hintStr = TR("服务器未知错误，请联系客服！")
if (statusCode == -1) then
    hintStr = TR("请检查当前网络连接是否可用。")
    ui.showFlashView({text = hintStr})
elseif statusCode == 403 then
isRequesting = false
RequestQueue = {}
ui.showFlashView({text = TR("当前服务器暂未开放，敬请期待~")})
LoadingWait:ends()--add
return
elseif (statusCode == 503 or statusCode == 404) or (statusCode == 302) or (statusCode == 500) then
isRequesting = false
RequestQueue = {}
local errBody = nil
if xhr and type(xhr.response) == "string" and #xhr.response > 0 then
    local okDec, dec = pcall(cjson.decode, xhr.response)
    if okDec and type(dec) == "table" then
        errBody = dec
    end
end
local detail = (type(errBody) == "table" and (
    (type(errBody.Msg) == "string" and errBody.Msg ~= "" and errBody.Msg)
    or (type(errBody.Message) == "string" and errBody.Message ~= "" and errBody.Message)
    or (type(errBody.ErrMsg) == "string" and errBody.ErrMsg ~= "" and errBody.ErrMsg)
)) or nil
local rpcTag = tostring(moduleName or "?") .. "." .. tostring(methodName or "?")
local maintMsg = detail
    and ("Lỗi " .. rpcTag .. " (HTTP " .. tostring(statusCode) .. "): " .. detail)
    or (TR("服务器正在维护或已关闭，请重新登录") .. " [" .. rpcTag .. " HTTP " .. tostring(statusCode) .. "]")
showHintLayer(maintMsg, true)
LoadingWait:ends()--add
return
end
end
if callback then
    local okCb, cbErr = pcall(callback, response)
    if not okCb then
        print("[HttpClient] callback error:", tostring(cbErr))
    end
end

-- 仅当回调期间未触发登出重置(authEpoch一致)时才释放锁并继续队列
if reqEpoch == authEpoch then
    isRequesting = false
    requestNext()
end
end
xhr:registerScriptHandler(onResponse)
isRequesting = true
xhr:send(encodeData)
end
