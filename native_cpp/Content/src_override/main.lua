--[[
    Content/src_override/main.lua
    Pure C++ Axmol 2.x Entry Shim for InuYasha Native Client
    (Windows .exe, Android .apk, iOS .ipa — NO WebView).

    Search path priority (set by C++ AppDelegate / OtaUpdater):
      1. <ota_overlay>/src_override/
      2. <ota_overlay>/src/
      3. <ota_overlay>/res/
      4. <Content>/src_override/   <-- THIS FILE runs before original Content/src/main.lua
      5. <Content>/src/            <-- Original unmodified InuYasha Lua game codebase
      6. <Content>/res/            <-- Original textures, Spine 2.1 .skel/.atlas, UTMCAFETA.ttf, audio
--]]

-- 1. Install Axmol 2.x -> Cocos2d-x 3.x pre-init bridge BEFORE loading `cocos.init`
local nativeCompat = require("native_boot_compat")
nativeCompat.installPreInit()

-- 2. Disable native OS popup alerts on optional missing files
if cc and cc.FileUtils and cc.FileUtils.getInstance then
    pcall(function()
        cc.FileUtils:getInstance():setPopupNotify(false)
    end)
end

-- 3. Load original Cocos2d-x Lua framework & game server info
CC_USE_DEPRECATED_API = true
require("cocos.init")

-- 4. Install post-init overrides (XMLHttpRequest -> Workers, SocketManager WS,
--    UTMCAFETA.ttf Vietnamese fonts, ccui.RichText Moqikaka methods, GLProgram greyscale,
--    cjson UTF-8 codec, and CN SDK blocker bypass)
nativeCompat.installPostInit()

require("Data.ServerInfo")

-- 5. Preserve original InuYasha `requireList` tracking & global helpers
local requireList = { "main" }

if oneTime == nil then
    orgRequire = require
end
oneTime = oneTime or 0

function newRequire(str)
    if not package.loaded[str] then
        table.insert(requireList, str)
    end
    return orgRequire(str)
end
require = newRequire

-- cclog
CCLog = function(...)
    local ok, formatted = pcall(string.format, ...)
    local msg = ok and formatted or tostring(...)
    if IPlatform and IPlatform.getInstance then
        local okInst, inst = pcall(IPlatform.getInstance, IPlatform)
        if okInst and inst and type(inst.dump) == "function" then
            pcall(inst.dump, inst, msg)
            return
        end
    end
    if release_print then
        release_print(msg)
    elseif print then
        print(msg)
    end
end

-- Global Lua error handler for Axmol / CCLuaEngine
function __G__TRACKBACK__(msg)
    local tb = debug.traceback(tostring(msg), 2)
    pcall(function()
        require("Common.LocalData")
        if LocalData and LocalData.addErrorInfo then
            LocalData:addErrorInfo(tostring(msg))
        end
        if LocalData and LocalData.addDebugData and DebugInfoLv then
            LocalData:addDebugData(tb, DebugInfoLv.lv2)
        end
    end)

    CCLog("MQE:\n----------------------------------------\n" ..
        tb .. "\n" ..
        "----------------------------------------\n")
    return msg
end

local function main()
    collectgarbage("collect")
    -- Avoid memory leak / smooth GC pacing
    collectgarbage("setpause", 100)
    collectgarbage("setstepmul", 5000)

    math.randomseed(os.time())

    local platform = IPlatform:getInstance()
    local log = platform:getConfigItem("Debug")
    if not log or tonumber(log) == 0 then
        dump = function(...) end
        print = function(...) end
        -- Keep release_print intact for native crash/OTA diagnostics
    end

    -- Ensure backend always points to Cloudflare Workers unless explicitly overridden
    local fu = cc.FileUtils:getInstance()
    local writablePath = fu:getWritablePath()
    if fu:isFileExist(string.format("%s%s", writablePath, "debug")) then
        local debugDomain = platform:getConfigItem("DebugDomain")
        if not debugDomain or debugDomain == "" then
            debugDomain = nativeCompat.BACKEND_ORIGIN .. "/"
        end
        local debugManageCenter = string.format("%sapi/serverlist", debugDomain)
        platform:setConfigItems(string.format("DebugModel=1|ManageCenter=%s", debugManageCenter))
        platform:setConfigItems("ReleaseOnDebugServer=true")
    end

    if fu:isFileExist(string.format("%s%s", writablePath, "release")) then
        local releaseDomain = platform:getConfigItem("ReleaseDomain")
        if not releaseDomain or releaseDomain == "" then
            releaseDomain = nativeCompat.BACKEND_ORIGIN .. "/"
        end
        local releaseManageCenter = string.format("%sapi/serverlist", releaseDomain)
        platform:setConfigItems(string.format("DebugModel=0|ManageCenter=%s", releaseManageCenter))
    end

    -- Boot the original unmodified InuYasha game scene tree
    require("game").new():run()
end

getRequireList = function()
    return requireList
end

clearRequireList = function()
    for _, v in ipairs(getRequireList()) do
        if package.loaded[v] then
            package.loaded[v] = nil
        end
    end
    requireList = { "main" }
end

local status, msg = xpcall(main, __G__TRACKBACK__)
if not status then
    error(msg)
end
