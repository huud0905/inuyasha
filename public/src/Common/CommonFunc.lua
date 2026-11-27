

--[[
文件名：CommonFunc.lua
描述：存放公共函数的文件，该文件中 require 配置文件需要在使用的时候 require，不能在文件头统一 require，
其目的是该文件是早期需要加载的文件，这样处理可以提高程序加载速度
创建人：liaoyuangang
创建时间：2014.03.10
-- ]]

local print = print
local tconcat = table.concat
local tinsert = table.insert
local type = type
local pairs = pairs
local tostring = tostring

-- 无效的数字，服务器可能传一个很大的负数，表示该值是无效值
INVALID_NUMBER = -2147483648

-- 超级SVIP等级
SUPER_VIP_LEVEL = 11   -- Vip11 == SVip1


-- null table value
NULL = setmetatable({}, {
__index= function(obj, key)
--error("attended to index null value")
end,
__newindex= function(obj, key, val)
--error("attended to modify null value")
end,
__metatable= false,
})


-- Function: copyTable
-- Returns a superficial copy of a table. If it contains a
-- reference to another table in one of its properties, that
-- reference will be copied shallowly.
--
-- Arguments:
-- source - source table
--
-- Returns:
-- new table
function copyTable (source)
    assert(type(source) == 'table', "asked to copy a non-table")

    local result = {}
    setmetatable(result, getmetatable(source))

    for key, value in pairs(source) do
        result[key] = value
    end

    return result
end


function handler(target, method)
    return function(...)
    return method(target, ...)
end
end

--验证邮箱
function matchEmailAddress(email)
    return #email > 0 and email:match "^[%w+%.%-_]+@[%w+%.%-_]+%.%a%a+$"
end

--验证手机号
function matchPhoneNumber(phone)
    return #phone > 0 and phone:match "^[1-9]%d%d%d%d%d%d%d%d%d%d$"
end

--验证字符串，不能包含空格、百分号、引号、控制符
function matchValidedString(text)
    return #text > 0 and not text:match "[ %c%%\'\"]+"
end


--[[
-- 字符串长度（中文+英文）
--]]
function string.asciilen(str)
    local barrier  = {0, 0xc0, 0xe0, 0xf0, 0xf8, 0xfc}
    local size = #barrier
    local count, delta = 0, 0
    local c, i, j = 0, #str, 0

    while i > 0 do
        delta, j, c = 1, size, string.byte(str, -i)
        while barrier[j] do
            if c >= barrier[j] then i = i - j; break end
                j = j - 1
            end
            delta = j == 1 and 1 or 2
            count = count + delta
        end
        return count
    end


    --[[
    -- 字符串分割
    --]]
    function string.split(str, delimiter)
        str = tostring(str)
        delimiter = tostring(delimiter)
        if (delimiter=='') then return false end
            local pos,arr = 0, {}
            -- for each divider found
            for st,sp in function() return string.find(str, delimiter, pos, true) end do
                table.insert(arr, string.sub(str, pos, st - 1))
                pos = sp + 1
            end
            table.insert(arr, string.sub(str, pos))
            return arr
        end


        --[[
        -- 删除首尾空白字符
        --]]
        function string.trim(str)
            str = string.gsub(str, "^[ \t\n\r]+", "")
            return string.gsub(str, "[ \t\n\r]+$", "")
        end

        --- 求字符串的 md5 值
        function string.md5Content(srcStr)
            srcStr = md5Core.sum(srcStr)
            return (string.gsub(srcStr, ".", function (c)
            return string.format("%02x", string.byte(c))
        end))
    end


    --[[
    -- 货币格式化
    --]]
    function string.formatNumberThousands(num)
        local formatted = tostring(tonumber(num))
        local k
        while true do
            formatted, k = string.gsub(formatted, "^(-?%d+)(%d%d%d)", '%1,%2')
            if k == 0 then break end
            end
            return formatted
        end


        --[[
        -- table 大小
        --]]
        function table.nums(t)
            if type(t) ~= "table" then return 0 end
            local count = 0
            for k, v in pairs(t) do
                count = count + 1
            end
            return count
        end


        --[[
        -- keys
        --]]
        function table.keys(t)
            local keys = {}
            if type(t) ~= "table" then return keys end
            for k, v in pairs(t) do
                keys[#keys + 1] = k
            end
            return keys
        end


        --[[
        -- valus
        --]]
        function table.values(t)
            local values = {}
            for k, v in pairs(t) do
                values[#values + 1] = v
            end
            return values
        end


        --[[
        -- table 合并
        --]]
        function table.merge(dest, src)
            for k, v in pairs(src) do
                dest[k] = v
            end
        end

        --- 合并table,  遇到重复键,from的值覆盖to的值
        --  返回一个新的table
        function table.deepMerge(to, from)
            to = clone(to)
            from = clone(from)

            if type(to) ~= "table" or type(from) ~= "table" then
                return to
            end

            for key, var in pairs(from) do
                if type(var) == "table" and type(to[key]) == "table" then
                    to[key] = table.deepMerge(to[key], var)
                else
                to[key] = var
            end
        end

        return to
    end

    --[[
    -- 四舍五入
    --]]
    function math.round(num)
        return math.floor(num + 0.5)
    end

    -- 四舍五入到小数点后n位
    function math.showDecimal(value, n)
        local pow = math.pow(10, n)
        local powValue = value * pow
        local floor = math.floor(powValue)
        local decimal = powValue - floor
        if (decimal >= 0.5) then
            floor = floor + 1
        end

        return floor/pow
    end

    -- lua5.2 没有提供
    function math.mod(x, y)
        return x % y
    end


    function print_X(table, hint)
        local debugModel = tonumber(IPlatform:getInstance():getConfigItem("Debug"))

        if debugModel == 0 then  -- Release 就不需要打印调试信息了
            if CCApplication:getInstance():getTargetPlatform() == kTargetAndroid then
                if tonumber(IPlatform:getInstance():getConfigItem("LogInfo")) == 0 then
                    return
                end
            else
            return
        end
    end

    local tempList = {}
    local lookupTable = {}
    local traceback = string.split(debug.traceback("", 2), "\n")
    print("trace from: " .. string.trim(traceback[3]))

    local function printData(subData, space, name)
    local tempName = (type(name) == "string") and ("\"" .. name .. "\"") or tostring(name)
    if type(subData) == "table" then
        if lookupTable[subData] then
            tinsert(tempList, string.format("%s%s = %s\n", space, tempName, "lookupTable..."))
        else
        lookupTable[subData] = true
        tinsert(tempList, string.format("%s%s = {\n", space, tempName))
        for tempName, tempItem in pairs(subData) do
            printData(tempItem, space .. "    ", tempName)
        end
        tinsert(tempList, string.format("%s},\n", space))
    end
else
local tempValue = (type(subData) == "string") and ("\"" .. subData .. "\"") or tostring(subData)
tinsert(tempList, string.format("%s%s = %s,\n", space, tempName, tempValue))
end
end

printData(table, "", hint or "data")
--print(tconcat(tempList, ""))
IPlatform:getInstance():dump(tconcat(tempList, ""))
end
dump = print_X


-- 定义随机数产生的范围
_RANDOM_RANGE_  = 100000000
math.randomseed(tostring(os.time()):reverse():sub(1, 6))
-- 随机生成
function Random(param)
    local rang = _RANDOM_RANGE_
    if param then
        rang = param
    end
    --math.randomseed(tostring(os.time()):reverse():sub(1, 6))
    return math.random(1, rang)
end

-- 过滤掉字符串中的颜色部分
function subColorStr(str)
    local tempStr = "_subColorStr_tempStr"
    local ret = string.gsub(str, "##", tempStr)
    ret = string.gsub(ret, "#%x%x%x%x%x%x", "")
    ret = string.gsub(ret, tempStr, "##")
    return ret
end

-- 解析符号分割的字符串到表中
--[[
-- 参数
srcStr: 需要解析到字符串，如：AAAA||BBBB||CCCC||DDDD
separator：分隔符， 如：||
-- 返回值，如上面到字符串解析为：
{
AAAA,
BBBB,
CCCC,
DDDD
}
]]
function splitStrBySep(srcStr, separator)
    local ret, sepArray = {}, {}
    if not srcStr or not separator then
        return ret
    end
    while string.len(srcStr) > 0 do
        local i, j = string.find(srcStr, separator)
        if (not i) then
            ret[#ret + 1] = srcStr
            break
        end
        if (i > 1) then
            ret[#ret + 1] = string.sub(srcStr, 1, i - 1)
            table.insert(sepArray, string.sub(srcStr, i, j))
        end
        if (string.len(srcStr) <= j) then
            srcStr = ""
        else
        srcStr = string.sub(srcStr, j + 1, string.len(srcStr))
    end
end

return ret, sepArray
end

--- 判断字符串是不是图片文件名
--[[
-- 参数
srcStr： 需要判断的字符串
-- 返回值
第一个返回值：如果是返回true，否则返回false
第二个返回值：如果是图片文件名，返回图片名的后缀
]]
function strIsImageFilename(srcStr)
    if (not srcStr or string.len(srcStr) <= 4) then
        return false
    end
    local tempStr = string.lower(string.sub(srcStr, -4))
    return tempStr == ".png" or tempStr == ".jpg", tempStr
end


--字符串BASE64并URL标准化
function stringBase64AndUrlEncode(str)
    local codeStr = crypto.encodeBase64(str)
    -- URL标准化转换
    local function urlencodeChar(char)
    local byteC = string.byte(char)
    if byteC and byteC>0 then
        return "%" .. string.format("%02X", byteC)
    end
end
function urlencode(str)
    -- convert line endings
    str = string.gsub(tostring(str), "\n", "\r\n")
    -- escape all characters but alphanumeric, '.' and '-'
    str = string.gsub(str, "([^%w%.%- ])", urlencodeChar)
    -- convert spaces to "+" symbols
    return string.gsub(str, " ", "+")
end
codeStr = urlencode(codeStr)
return codeStr
end

--根据秒数返回day, hours, minutes, seconds
---参数,useHour, 只使用小时，不换算到天数
function getDateFromSeconds(time, useHour)
    local absseconds = math.abs(time)

    local seconds = math.floor(absseconds % 60)
    local minutes = math.floor(absseconds / 60 % 60)
    if useHour then
        local hours = math.floor(absseconds / 60 / 60)
        return hours, minutes, seconds
    else
    local hours = math.floor(absseconds / 60 / 60 % 24)
    local day = math.floor(absseconds / 60 / 60 / 24)
    return day, hours, minutes, seconds
end
end

--根据秒数返回格式化时间： X天前，X小时前，X分钟前，X秒前
function getFormatCountDownTime(time)
    local day, hours, minutes, seconds = getDateFromSeconds(time)
    if day > 0 then
        return string.format(TR("%d天前"), day)
    elseif hours > 0 then
    return string.format(TR("%d小时前"), hours)
elseif minutes > 0 then
return string.format(TR("%d分钟前"), minutes)
elseif seconds > 0 then
return string.format(TR("%d秒前"), seconds)
else
return string.format(TR("%d秒前"), 1)
end
end


--[[
-- 时间格式化 "X天 XX:XX:XX"
--
-- 显示控制
-- options= {
-- sec= true,
-- min= true,
-- hour=true,
-- day=nil,
-- sep= ":"
-- }
--]]
function formatTime(dt, options)
    if not options then options = {} end
        local sep, result = options.sep or ":", ""
        local day, hour, minute, second = getDateFromSeconds(dt)

        if options.day or day > 0 then result = result..day..TR("天 ") end
            hour   = hour > 9 and tostring(hour) or "0"..hour
            minute = minute > 9 and tostring(minute) or "0"..minute
            second = second > 9 and tostring(second) or "0"..second

            if options.hour ~= false then result = result..hour..sep end
                if options.min  ~= false then result = result..minute end
                    if options.sec  ~= false then result = result..sep..second end
                        return result
                    end

                    --@ 时间格式化(小时:分:秒) "XX:XX:XX"
                    function formatTimeEx(dt, options)
                        if not options then options = {} end
                            local sep, result = options.sep or ":", ""
                            local hour, minute, second = getDateFromSeconds(dt,true)

                            hour   = hour > 9 and tostring(hour) or "0"..hour
                            minute = minute > 9 and tostring(minute) or "0"..minute
                            second = second > 9 and tostring(second) or "0"..second

                            if options.hour ~= false then result = result..hour..sep end
                                if options.min  ~= false then result = result..minute end
                                    if options.sec  ~= false then result = result..sep..second end
                                        return result
                                    end

                                    --格式化时间(年/月/日/小时:分:秒)
                                    function formatTimeFull(dt, options)
                                        if not options then options = {} end
                                            local sep, result = options.sep or ":", ""
                                            local date = os.date("*t", dt)
                                            result = string.format(TR("%d年%d月%d日"), date.year, date.month, date.day)
                                            local hour   = date.hour > 9 and tostring(date.hour) or "0" .. date.hour
                                            local minute = date.min > 9 and tostring(date.min) or "0" .. date.min
                                            local second = date.sec > 9 and tostring(date.sec) or "0" .. date.sec
                                            result = result .. hour .. sep
                                            result = result .. minute
                                            result = result .. sep .. second
                                            return result
                                        end

                                        --- 判断两个时间是否在同一天
                                        function isSameDay(time1, time2)
                                            local oldTime = os.date("*t", time1 or 0)
                                            local newTime = os.date("*t", time2 or 0)

                                            return (oldTime.day == newTime.day) and (oldTime.month == newTime.month)
                                            and (oldTime.year == newTime.year)
                                        end

                                        --- xls配置表转换为lua时，time类型字段被转化为了float，其值为: timeOfDay / 24，可以通过该函数转化为字符串形式：XX:XX:XX
                                        function floatDayTimeToStr(time)
                                            local tempTime = math.ceil(time * 24 * 60 * 60)
                                            return formatTime(tempTime)
                                        end

                                        -- 当前播放的背景音乐文件名
                                        local currBkgrdMusicName = ""
                                        -- 播放游戏背景音乐
                                        function playGameBackgroundMusic(file, loop)
                                            if file and #file > 0 and file:match "[%w+.-]%.[%w+]" then
                                                -- 如正在播放音乐，则停止
                                                if isGameBackgroundMusicPlaying() then
                                                    stopGameBackgroundMusic()
                                                end
                                                cc.SimpleAudioEngine:getInstance():playMusic(file, loop or true)
                                                currBkgrdMusicName = file
                                                if not LocalData:getMusicEnabled() then
                                                    cc.SimpleAudioEngine:getInstance():pauseMusic()
                                                end
                                            end
                                        end

                                        function getCurrGameMusicName()
                                            return currBkgrdMusicName
                                        end

                                        -- 判断是否正在播放背景音乐
                                        function isGameBackgroundMusicPlaying()
                                            return cc.SimpleAudioEngine:getInstance():isMusicPlaying()
                                        end

                                        -- 停止播放游戏背景音乐
                                        function stopGameBackgroundMusic()
                                            cc.SimpleAudioEngine:getInstance():stopMusic(true)
                                        end

                                        function pauseGameBackgroundMusic()
                                            cc.SimpleAudioEngine:getInstance():pauseMusic()
                                        end

                                        function resumeGameBackgroundMusic()
                                            if LocalData:getMusicEnabled() then
                                                cc.SimpleAudioEngine:getInstance():resumeMusic()
                                            end
                                        end

                                        function stopEffect(soundId)
                                            print("stopEffect, soundId = ", soundId)
                                            if not soundId then
                                                return
                                            end
                                            cc.SimpleAudioEngine:getInstance():stopEffect(soundId)
                                        end

                                        -- 播放游戏音效
                                        function playEffect(file, loop)
                                            if file and #file > 0 and file:match "[%w+.-]%.[%w+]" then
                                                if LocalData:getEffectEnabled() then
                                                    return cc.SimpleAudioEngine:getInstance():playEffect(file, loop or false)
                                                end
                                            end
                                        end

                                        -- 去掉table的key
                                        function DeleteTableKey(srcTable)
                                            if type(srcTable) ~= "table" then
                                                return srcTable
                                            end
                                            local ret = {}
                                            for key, item in pairs(srcTable) do
                                                table.insert(ret, clone(item))
                                            end

                                            return ret
                                        end

                                        function IsValueExist(value)
                                            if value and #value > 0 then
                                                return true
                                            end
                                            return false
                                        end


                                        -- 空实例Id
                                        EMPTY_ENTITY_ID = "00000000-0000-0000-0000-000000000000"

                                        --[[
                                        -- 检查实例Id是否有效
                                        -- 比如学员、装备、宝物、物品等的实例Id不是整形表示，所以需要特别写一个函数来检查
                                        -- 方便规则修改后统一修改。
                                        -- 参数：
                                        entityId: 实例Id
                                        ]]
                                        function IdIsValid(entityId)
                                            if (not entityId) then
                                                return false
                                            end
                                            -- 如果是字符串类型，字符串长度为36等guid
                                            if (type(entityId) == "string" and string.len(entityId) == string.len(EMPTY_ENTITY_ID) and entityId ~= EMPTY_ENTITY_ID) then
                                                return true
                                            end
                                            if (type(entityId) == "number" and entityId > 0) then
                                                print("entityId is number", entityId)
                                                return true
                                            end
                                            return false
                                        end

                                        -- 判断模型Id是否有效
                                        --[[
                                        ]]
                                        function ModelIdIsValid(modelId)
                                            return modelId and modelId ~= 0
                                        end

                                        --- 格式化动态变化的字符串
                                        --[[
                                        -- 参数
                                        formatStr: 动态的 formatstring
                                        valTable: 可变参数列表
                                        -- 返回值
                                        格式化后的字符串
                                        ]]
                                        function DynamicStrFormat(formatStr, valTable)
                                            dump(formatStr, "DynamicStrFormat formatStr:")
                                            dump(valTable, "DynamicStrFormat valTable:")
                                            local tempTable = {}
                                            table.insert(tempTable, "return string.format(")
                                            table.insert(tempTable, "'" .. formatStr .. "'")
                                            for i = 1, #valTable do
                                                local tempStr = ""
                                                if (type(valTable[i]) == "string") then
                                                    tempStr = "'" .. valTable[i] .. "'"
                                                else
                                                tempStr = tostring(valTable[i])
                                            end
                                            table.insert(tempTable, ", " .. tempStr)
                                        end
                                        table.insert(tempTable, ")")
                                        local tempStr = table.concat(tempTable)
                                        local fun = loadstring(tempStr)
                                        return fun()
                                    end

                                    -- 判断文件是否存在
                                    function CheckFileExist(fileName)
                                        local tempUtils = cc.FileUtils:getInstance()
                                        if tempUtils:isFileExist(fileName) then
                                            return true
                                        else
                                        local tempStr = tempUtils:fullPathForFilename(fileName)
                                        return tempUtils:isFileExist(tempStr)
                                    end
                                end

                                -- 数字超过一定数量后，采用以万为单位显示
                                --[[
                                -- 参数
                                num: 需要处理的字符串
                                decimals: 需要保留的小数位数
                                ]]
                                function NumberToBigUnit(num, decimals)
                                    if num >= 1000000 then -- 英文版添加 "m" 百万标志
                                        if decimals and decimals > 0 then
                                            local tempStr = "%." .. tostring(decimals) .." M"
                                            return string.format(tempStr, num / 1000000)
                                        else
                                        return string.format(TR("%d").." M", math.floor(num / 1000000))
                                    end
                                elseif num >= 10000 then
                                if decimals and decimals > 0 then
                                    local tempStr = "%." .. tostring(decimals) .. TR("f千")
                                    return string.format(tempStr, num / 1000)
                                else
                                return string.format(TR("%d千"), math.floor(num / 1000))
                            end
                        else
                        return tostring(num)
                    end
                end

                ---根据资质获取对应的颜色
                --[[
                -- 参数
                quality：学员、装备、宝物、道具等的资质
                colorType: 获取颜色的返回形式，1表示返回值是 “cc.c3b(x,x,x)” 形式，2表示 返回值为 “{XXXXXX}” 形式
                -- ]]
                function GetColorByColorLv(colorLv, colorType)
                    local colorList
                    if colorType and (colorType == 1) then
                        colorList = {ColorList.ccWhite, ColorList.ccGreen, ColorList.ccBlue , ColorList.ccPurple, ColorList.ccOranger, ColorList.ccPink, ColorList.ccRed,ColorList.ccGold}
                    else
                    colorList = {ColorList.white, ColorList.green, ColorList.blue, ColorList.purple, ColorList.oranger, ColorList.pink, ColorList.red,ColorList.gold}
                end
                local colorLv = not colorLv and 1 or colorLv < 1 and 1 or colorLv > 8 and 8 or colorLv
                return colorList[colorLv]
            end

            ---根据资质获取对应的颜色
            --[[
            -- 参数
            quality：学员、装备、宝物、道具等的资质
            colorType: 获取颜色的返回形式，1表示返回值是 “cc.c3b(x,x,x)” 形式，2表示 返回值为 “{XXXXXX}” 形式
            -- ]]
            function GetColorByQuality(quality, colorType,isHero)
                local colorList
                if colorType and (colorType == 1) then
                    colorList = {ColorList.ccWhite, ColorList.ccGreen, ColorList.ccBlue , ColorList.ccPurple, ColorList.ccOranger, ColorList.ccPink, ColorList.ccRed,ColorList.ccGold}
                else
                colorList = {ColorList.white, ColorList.green, ColorList.blue, ColorList.purple, ColorList.oranger, ColorList.pink, ColorList.red,ColorList.gold}
            end
            if not quality then
                return colorList[1]
            end

            local tempModel = QualityModel.items[quality]
            local colorLv = tempModel and tempModel.colorLV or 1
            if isHero and quality == 18 then
                -- hero 的时候神将需要特殊处理
                colorLv = 7
            end

            return GetColorByColorLv(colorLv, colorType)
        end

        --- 根据资质获取颜色等级
        function getColorLvByQuality(quality,isHero)
            require("Config.QualityModel")

            if not quality then
                return 1
            end
            local tempModel = QualityModel.items[quality]
            if not tempModel or not tempModel.colorLV then
                return 1
            end

            local tempColorLv = tempModel.colorLV < 1 and 1 or tempModel.colorLV > 7 and 7 or tempModel.colorLV

            -- 神将
            if isHero and quality == 18 then
                -- hero 的时候神将需要特殊处理
                tempColorLv = 7
            end

            return tempColorLv
        end

        --- 计算当前等级下的剩余经验，以及升级到下一级需要的经验
        function CalcUpdataLvExp()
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

            --- 获取上阵卡槽开放的等级
            --[[
            -- 参数
            isMateIndex: 是否是获取小伙伴卡槽开启的等级
            slotIndex: 卡槽的序号，如果 isMateIndex 为ture，那么表示的是小伙伴卡槽序号
            -- 返回值：
            返回卡槽开启到等级数，如果没有找到卡槽开启到等级数，则返回100
            ]]
            function GetSlotOpenLevel(slotIndex)
                require("Config.PlayerLvRelation")

                local defaultOpenLv = 300
                local ret = defaultOpenLv

                local lvItems = PlayerLvRelation.items
                -- 正常情况下，配置信息中是按照等级升序排列的，所以可以用二分法查找
                local leftLv, rightLv = 1, #lvItems
                while leftLv < rightLv do
                    local leftMax = lvItems[leftLv] and lvItems[leftLv].heroSlotMax or 0
                    local rightMax = lvItems[rightLv] and lvItems[rightLv].heroSlotMax or 0
                    -- 已经找到了卡槽开放的等级段，但还需要找到其中最小的一个
                    if leftMax == slotIndex or rightMax == slotIndex then
                        ret = (leftMax == slotIndex) and leftLv or rightLv
                        for tempLv = ret, 1, -1 do
                            local tempMax = lvItems[tempLv] and lvItems[tempLv].heroSlotMax or 0
                            if tempMax < slotIndex then
                                break
                            end
                            ret = tempLv
                        end
                        break
                    end
                    -- 没有找到的情况
                    if leftMax > slotIndex or rightMax < slotIndex then
                        break
                    end
                    -- 中间的开放卡槽数
                    local middleLv = math.floor((leftLv + rightLv) / 2)
                    local middleMax = lvItems[middleLv] and lvItems[middleLv].heroSlotMax or 0
                    if middleMax < slotIndex then
                        leftLv = middleLv
                    else
                    rightLv = middleLv
                end
            end
            -- 如果没有找到对应卡槽的开放等级，有可能是因为配置信息不是按钮等级升序排列的，再从头到尾查找一次是为了容错处理
            if ret == defaultOpenLv then
                for index, item in pairs(lvItems) do
                    local tempMax = item.heroSlotMax
                    if tempMax == slotIndex and ret > index then
                        ret = index
                    end
                end
            end
            return ret
        end

        --- 获取在某等级开启的卡槽Index
        --[[
        -- 参数
        lv: 玩家等级
        -- 返回值
        第一个返回值: 如果该等级上有开启的卡槽，则返回卡槽的Index，否则为nil
        第二个返回值: 标记返回的卡槽index是否为小伙伴卡槽index
        ]]
        function GetOpenSlotIndexOnLv(lv)
            if not lv then
                return
            end
            require("Config.PlayerLvRelation")

            local currItem = PlayerLvRelation.items[lv]
            local preItem = PlayerLvRelation.items[lv - 1]
            if not preItem or currItem and currItem.heroSlotMax ~= preItem.heroSlotMax then
                return currItem.heroSlotMax, false
            elseif not preItem or currItem and currItem.mateSlotMax ~= preItem.mateSlotMax then
            return currItem.mateSlotMax, true
        end
    end

    --- 获取在某等级开启的模块列表
    --[[
    -- 参数
    lv: 玩家等级
    vipLv: Vip等级, 如为nil，表示不需要获取vip开启模块
    -- 返回值
    {
    moduleSubId, -- 模块Id
    ..
    }
    ]]
    function GetOpenModulesOnLv(lv, vipLv)
        if not lv then
            return {}
        end

        require("Config.ModuleSubModel")
        local ret = {}
        for _, item in pairs(ModuleSubModel.items) do
            if item.openLv == lv then  -- 先查看普通用户是否在该等级开启该模块
                table.insert(ret, item.Id)
            elseif vipLv and item.advancedOpenVIPLv <= vipLv and item.VIPNeedLv == lv then -- 判断Vip用户是否在该等级开启该模块
            table.insert(ret, item.Id)
        end
    end
    return ret
end

--- 获取玩家属性标识图片名
--[[
-- 参数
resourceTypeSub：玩家属性类型枚举，在“Enums.lua”文件中的 “ResourcetypeSub”定义
needCardImg: 是否是用于卡牌展示的图片,默认为false，
-- 返回值
对应资源的显示图片文件名
]]
function GetPlayerAttrImage(resourceTypeSub, needCardImg)
    local image

    if needCardImg then
        image = string.format("dj_%d.png", resourceTypeSub)
    else
    image = string.format("db_%d.png", resourceTypeSub)
end

return image
end

-- 获取代币图片（包括玩家属性代表和道具代币）
--[[
-- 参数
resourceTypeSub：玩家属性类型枚举，在“Enums.lua”文件中的 “ResourcetypeSub”定义
goodsModelId: 如果类型不是玩家属性，则需要传入模型Id
]]
function getDaibiImage(resourceTypeSub, goodsModelId)
    local resype = math.floor(resourceTypeSub / 100)
    if resype == Resourcetype.ePlayerAttr then
        return GetPlayerAttrImage(resourceTypeSub)
    elseif resype == Resourcetype.eProps and goodsModelId then
    local tempId = math.mod(goodsModelId, 16000000)
    return string.format("db_%d.png", tempId)
end
return "db_1116.png"
end

--- 根据资源类型和模型Id获取物品的名称
--[[
-- 参数
resourceTypeSub: 资源类型, 在“Enums.lua”文件中的 “ResourcetypeSub”定义
modelID: 物品modelID
]]
function GetResourceName(resourceTypeSub, modelID)
    local ret = ""
    resourceTypeSub = tonumber(resourceTypeSub)
    modelID = tonumber(modelID)

    if resourceTypeSub == ResourcetypeSub.eHero then    -- "学员"
        require("Config.HeroModel")
        ret = HeroModel.items[modelID] and HeroModel.items[modelID].name
    elseif ResourceSubIsEquip(resourceTypeSub) then     -- 装备
    require("Config.EquipModel")
    ret = EquipModel.items[modelID] and EquipModel.items[modelID].name
elseif ResourceSubIsTreasure(resourceTypeSub) then  -- 宝物
require("Config.TreasureModel")
ret = TreasureModel.items[modelID] and TreasureModel.items[modelID].name
elseif ResourceSubIsGoods(resourceTypeSub, true) then     -- goods
require("Config.GoodsModel")
ret = GoodsModel.items[modelID] and GoodsModel.items[modelID].name
elseif ResourceSubIsTresureDebris(resourceTypeSub) then    -- "宝物碎片"
require("Config.TreasureDebrisModel")
ret = TreasureDebrisModel.items[modelID] and TreasureDebrisModel.items[modelID].name
elseif resourceTypeSub == ResourcetypeSub.eStarSign then    -- 星宿
require("Config.StarsignModel")
ret = StarsignModel.items[modelID] and StarsignModel.items[modelID].name
elseif resourceTypeSub == ResourcetypeSub.ePet then    -- 宠物
require("Config.PetModel")
ret = PetModel.items[modelID] and PetModel.items[modelID].name
elseif ResourceSubIsCharge(resourceTypeSub) then
ret = GoodsDjqModel.items[modelID] and GoodsDjqModel.items[modelID].name
elseif ResourceSubIsReborn(resourceTypeSub) then
ret = RebornGoodsModel.items[modelID] and RebornGoodsModel.items[modelID].name
else
ret = ResourcetypeSubName[resourceTypeSub]
end
if not ret then
    ret = ""
end

return ret
end

--- 判断资源类型是否是装备
function ResourceSubIsEquip(resourceTypeSub)
    if resourceTypeSub == Resourcetype.eEquipment or
        resourceTypeSub == ResourcetypeSub.eWeapon or    -- "武器"
        resourceTypeSub == ResourcetypeSub.eHelmet or   -- "头盔"
        resourceTypeSub == ResourcetypeSub.eClothes or  -- "衣服"
        resourceTypeSub == ResourcetypeSub.eNecklace then  -- "项链"
        return true
    end
    return false
end

--- 判断资源类型是否是宝物
function ResourceSubIsTreasure(resourceTypeSub)
    if resourceTypeSub == Resourcetype.eTreasure or
        resourceTypeSub == ResourcetypeSub.eBook or      -- "兵书"
        resourceTypeSub == ResourcetypeSub.eHorse then  -- "战马"
        return true
    end
    return false
end


--- 判断资源类型是否为goodes
--[[
-- 参数
containDebris：是否判断装备碎片和学员碎片
]]
function ResourceSubIsGoods(resourceTypeSub, containDebris)
    if resourceTypeSub == ResourcetypeSub.eBoxFixed or     -- "固定箱包类"
        resourceTypeSub == ResourcetypeSub.eBoxOdds or      -- "概率箱包类"
        resourceTypeSub == ResourcetypeSub.eBoxAttrCoin or      -- "属性代币类"
        resourceTypeSub == ResourcetypeSub.eDiploma or      -- "奖状"
        resourceTypeSub == ResourcetypeSub.eFunctionProps or-- "功能性道具"
        resourceTypeSub == ResourcetypeSub.eBoxChoice or  -- 可选择礼包
        resourceTypeSub == ResourcetypeSub.ePropsDebris or  -- 道具碎片
        resourceTypeSub == ResourcetypeSub.eFashionChoice or  -- "時裝選擇包"
        resourceTypeSub == ResourcetypeSub.eFashionDebris  or -- "時裝碎片"
        resourceTypeSub == ResourcetypeSub.eWarfareArms or      --战纹
        resourceTypeSub == ResourcetypeSub.ePetBook then  --兽决
        return true
    end
    if containDebris and (resourceTypeSub == ResourcetypeSub.eHeroDebris or  -- "学员碎片"
        resourceTypeSub == ResourcetypeSub.eEquipmentDebris)  then   -- "装备碎片"
        return true
    end
    return false
end

--- 判断资源类型是否为宝物碎片
function ResourceSubIsTresureDebris(resourceTypeSub)
    if resourceTypeSub == ResourcetypeSub.eBookDebris or        -- "兵书碎片"
        resourceTypeSub == ResourcetypeSub.eHorseDebris then    -- "战马碎片"
        return true
    end
    return false
end

function ResourceSubIsCharge(resourceTypeSub)
    if  resourceTypeSub == ResourcetypeSub.eBaseVoucher or --"代金券"
        resourceTypeSub == ResourcetypeSub.eAdvancedVoucher or --"高级代金券"
        resourceTypeSub == ResourcetypeSub.eEnjoyableVoucher then --"尊享代金券"
        return true
    end
    return false
end

function ResourceSubIsReborn(resourceTypeSub)
    if  resourceTypeSub == ResourcetypeSub.eRebornGoods then
        return true
    end
    return false
end


--- 根据资源类型和模型Id获取物品的资质
--[[
-- 参数
resourceTypeSub: 资源类型, 在“Enums.lua”文件中的 “ResourcetypeSub”定义
modelID: 物品modelID
]]
function GetResourceQuality(resourceTypeSub, modelID)
    require("Config.HeroModel")
    require("Config.TreasureModel")
    require("Config.EquipModel")
    require("Config.GoodsModel")
    require("Config.TreasureDebrisModel")

    resourceTypeSub = tonumber(resourceTypeSub)
    modelID = tonumber(modelID)

    local ret = 0
    if resourceTypeSub == ResourcetypeSub.eHero then    -- "学员"
        ret = HeroModel.items[modelID] and HeroModel.items[modelID].quality
    elseif ResourceSubIsEquip(resourceTypeSub) then     -- 装备
    ret = EquipModel.items[modelID] and EquipModel.items[modelID].quality
elseif ResourceSubIsTreasure(resourceTypeSub) then  -- 宝物
ret = TreasureModel.items[modelID] and TreasureModel.items[modelID].quality
elseif ResourceSubIsGoods(resourceTypeSub, true) then     -- goods
ret = GoodsModel.items[modelID] and GoodsModel.items[modelID].quality
elseif ResourceSubIsTresureDebris(resourceTypeSub) then    -- "宝物碎片"
local debris = TreasureDebrisModel.items[modelID]
ret = TreasureModel.items[debris.treasureModelID] and  --取该碎片对应宝物的资质
TreasureModel.items[debris.treasureModelID].quality
elseif resourceTypeSub == ResourcetypeSub.eStarSign then    -- 星宿
require("Config.StarsignModel")
ret = StarsignModel.items[modelID] and StarsignModel.items[modelID].quality
elseif resourceTypeSub == ResourcetypeSub.ePet then    -- 宠物
ret = PetModel.items[modelID] and PetModel.items[modelID].quality
elseif resourceTypeSub == ResourcetypeSub.eRebornGoods then
ret = RebornGoodsModel.items[modelID] and RebornGoodsModel.items[modelID].quality
end

return ret;
end

--- 解析字符串形式的资源列表为table的形式
--[[
-- 参数：
resListStr: 字符串形式的资源列表，格式为：资源类型,模型Id,数量|| 资源类型,模型Id,数量||.... (例如："1111,0,20||1112,0,20000||1605,16000025,20")
-- 返回值的形式为：
{
{
resourcetypeSub = 1111, -- 资源子类型，相关枚举在 Enums.lua文件的 ResourcetypeSub 中定义。
modelId = 0, -- 模型Id，如果是玩家属性资源，模型Id为0
count = 20,  -- 数量
},
...
}
]]
function AnalysisStrResList(resListStr)
    local ret = {}

    if type(resListStr) == "string" then
        local itemList = string.split(resListStr, "||")
        for index, item in pairs(itemList) do
            local tempList = string.split(item, ",")
            if #tempList == 3 then
                local tempItem = {}
                tempItem.resourcetypeSub = tonumber(tempList[1])
                tempItem.modelId = tonumber(tempList[2])
                tempItem.count = tonumber(tempList[3])

                table.insert(ret, tempItem)
            end
        end
    end

    return ret
end

--- 解析字符串形式的属性列表为table的形式
--[[
-- 参数：
resListStr: 字符串形式的资源列表，格式为：属性|数值,属性|数值… (例如："431|370,303|130")
-- 返回值的形式为：
{
{
fightattr = 0, -- 属性Id ，在  Enums.lua 文件中 Fightattr 定义
value = 20,  -- 属性数值
},
...
}
]]
function AnalysisStrAttrList(attrListStr)
    local ret = {}
    if type(attrListStr) == "string" then
        local itemList = string.split(attrListStr, ",")
        for index, item in pairs(itemList) do
            local tempList = string.split(item, "|")
            if #tempList == 2 then
                local tempItem = {}
                tempItem.fightattr = tonumber(tempList[1])
                tempItem.value = tonumber(tempList[2])

                table.insert(ret, tempItem)
            end
        end
    end

    return ret
end

--- 根据学员的攻防类型获取对应的图片名
function GetHeroOffAndDefTypeImg(offAndDefType)
    if not offAndDefType then
        return ""
    end
    local ret = "" -- c_68.png
    local tempId = type(offAndDefType) == "number" and offAndDefType or tonumber(offAndDefType)
    if tempId == HeroOffAndDefType.eAttack then
        ret = "c_207.png"
    elseif tempId == HeroOffAndDefType.eDefense then
    ret = "c_205.png"
elseif tempId == HeroOffAndDefType.eAssist then
ret = "c_206.png"
end
return ret
end

--- 获取玩家头像图片名
--[[
-- 参数：
headImgId: 玩家头像Id，0表示使用男头像，1表示使用女头像，学院模型Id表示使用对应学员的小头像
]]
function getPlayerHeadImg(headImgId)
    -- 判断是否为时装头像
    local fashModel = FashionModel.items[headImgId]
    dump(fashModel,"ttttt")
    if fashModel then
        return string.format("%s.png", fashModel.headerPic)
    end

    -- 在学员模型表中找到表示使用学员的小头像
    local heroModel = headImgId and HeroModel.items[headImgId]
    if heroModel then
        return string.format("%s.png", heroModel.smallPic)
    end

    -- 使用默认男女头像
    if headImgId and headImgId == 1 then -- 使用女头像
        return "xy_s_1013.png"
    else    -- 默认使用男头像
    return "xy_s_2018.png"
end
end

function io.exists(path)
    local file = io.open(path, "r")
    if file then
        io.close(file)
        return true
    end
    return false
end

function io.readfile(path)
    local file = io.open(path, "r")
    if file then
        local content = file:read("*a")
        io.close(file)
        return content
    end
    return nil
end

function io.writefile(path, content, mode)
    mode = mode or "w+b"
    local file = io.open(path, mode)
    if file then
        if file:write(content) == nil then return false end
            io.close(file)
            return true
        else
        return false
    end
end

--游戏当中资源展示弹窗
--[[
--参数params
{
resourceTypeSub
modelId
num
instanceData
}
]]

function showResourceInfo( params )
    local layer = nil
    if params.resourceTypeSub == ResourcetypeSub.eHero then    -- "学员"
        layer = require("Hero.HeroInforLayer").new({
        modelId = params.modelId, Id = params.instanceData and params.instanceData.Id
        })
    elseif ResourceSubIsEquip(params.resourceTypeSub) then  -- "装备"
    layer = require("Equipment.EquipmentInfoLayer").new({
    type= Resourcetype.eEquipment, modelId = params.modelId, entityId = params.instanceData and params.instanceData.Id
    })
elseif ResourceSubIsTreasure(params.resourceTypeSub) then  -- 宝物
layer = require("Equipment.EquipmentInfoLayer").new({
type= Resourcetype.eTreasure , modelId = params.modelId, entityId = params.instanceData and params.instanceData.Id
})
elseif params.resourceTypeSub == ResourcetypeSub.eHeroDebris then    -- "学员碎片"
--获取碎片表
local heroDebris = GoodsModel.items[params.modelId]
layer = require("Hero.HeroInforLayer").new({
modelId = heroDebris.outputModelID
})
elseif  params.resourceTypeSub == ResourcetypeSub.eEquipmentDebris then  -- "装备碎片"
layer = require("Equipment.EquipmentInfoLayer").new({
resourceTypeSub = ResourcetypeSub.eEquipmentDebris, modelId = params.modelId
})
elseif  ResourceSubIsGoods(params.resourceTypeSub) then   -- 除碎片以外的goods
ShowGoodsInfo(params.modelId)
elseif ResourceSubIsTresureDebris(params.resourceTypeSub) then    -- "宝物碎片"
layer = require("Equipment.EquipmentInfoLayer").new({
resourceTypeSub = params.resourceTypeSub, modelId = params.modelId
})
elseif params.resourceTypeSub == ResourcetypeSub.eStarSign then    -- 星宿
-- Todo
elseif params.resourceTypeSub == ResourcetypeSub.ePet then
layer = require("Pet.PetInforLayer").new({
modelId = params.modelId, Id = params.Id,data = params.instanceData
})
elseif params.resourceTypeSub == ResourcetypeSub.eRebornGoods then
ShowGoodsInfo(params.modelId)
elseif ResourceSubIsCharge(params.resourceTypeSub) then
ShowGoodsInfo(params.modelId)
else
-- Todo
end

if layer then
    if  params.target then
        params.target:addChild(layer)
    else
    cc.Director:getInstance():getRunningScene():addChild(layer, 256)
end
end
end


function io.pathinfo(path)
    local pos = string.len(path)
    local extpos = pos + 1
    while pos > 0 do
        local b = string.byte(path, pos)
        if b == 46 then -- 46 = char "."
            extpos = pos
        elseif b == 47 then -- 47 = char "/"
        break
    end
    pos = pos - 1
end

local dirname = string.sub(path, 1, pos)
local filename = string.sub(path, pos + 1)
extpos = extpos - pos
local basename = string.sub(filename, 1, extpos - 1)
local extname = string.sub(filename, extpos)
return {
dirname = dirname,
filename = filename,
basename = basename,
extname = extname
}
end

function io.filesize(path)
    local size = false
    local file = io.open(path, "r")
    if file then
        local current = file:seek()
        size = file:seek("end")
        file:seek("set", current)
        io.close(file)
    end
    return size
end

---创建卡牌头像
--[[
--params参数说明
{
resourceTypeSub = nil, -- 资源类型
modelId = nil,  -- 模型Id
num = nil, -- 资源数量
cardShowAttrs = {}, -- 卡牌上需要显示的属性，枚举 CardShowAttr 值的集合
instanceData = {}, -- 卡牌的具体数据（学员、装备、道具、碎片、主角技能、星宿等在缓存中的数据）
isTouch = nil, --是否可点击
callFunc = nil, --点击回调函数，默认为卡牌点击展示其属性
onLongClickCallBack =nil,--长按
onLongOverCallBack = nil  --长按完毕回调函数
container = nil,--父节点(显示区域为基准的父节点，不一定是getparent())
superHeroNeedEffect = nil
fashionModelId = nil, -- 时装模型ID，当创建人物卡牌是，如果该玩家穿戴了时装，主角形象需要使用时装的形象
PVPInterLv = nil,     --跨服战排位框
}
-- 返回值说明
goodsCard:当前卡牌
card:卡牌属性对象
-- ]]
function createCardNode(params)
    require("Config.GoodsModel")
    params.num = tonumber(params.num)
    params.resourceTypeSub = tonumber(params.resourceTypeSub)
    if not params.resourceTypeSub then
        params.resourceTypeSub = math.floor(params.modelId / 10000)
    end
    params.modelId =  tonumber(params.modelId)
    local card

    local function defaultCallback(heroCard, data)
    local layer = nil
    if params.resourceTypeSub == ResourcetypeSub.eHero then    -- "学员"
        layer = require("Hero.HeroInforLayer").new({
        modelId = params.modelId, Id = params.instanceData and params.instanceData.Id
        })
    elseif ResourceSubIsEquip(params.resourceTypeSub) then  -- "装备"
    layer = require("Equipment.EquipmentInfoLayer").new({
    type= Resourcetype.eEquipment, modelId = params.modelId, entityId = params.instanceData and params.instanceData.Id
    })
elseif ResourceSubIsTreasure(params.resourceTypeSub) then  -- 宝物
layer = require("Equipment.EquipmentInfoLayer").new({
type= Resourcetype.eTreasure , modelId = params.modelId, entityId = params.instanceData and params.instanceData.Id
})
elseif params.resourceTypeSub == ResourcetypeSub.eHeroDebris then    -- "学员碎片"
--获取碎片表
local heroDebris = GoodsModel.items[params.modelId]
layer = require("Hero.HeroInforLayer").new({
modelId = heroDebris.outputModelID
})
elseif  params.resourceTypeSub == ResourcetypeSub.eEquipmentDebris then  -- "装备碎片"
layer = require("Equipment.EquipmentInfoLayer").new({
resourceTypeSub = ResourcetypeSub.eEquipmentDebris, modelId = params.modelId
})
elseif  ResourceSubIsGoods(params.resourceTypeSub) then   -- 除碎片以外的goods
ShowGoodsInfo(params.modelId)
elseif ResourceSubIsTresureDebris(params.resourceTypeSub) then    -- "宝物碎片"
layer = require("Equipment.EquipmentInfoLayer").new({
resourceTypeSub = params.resourceTypeSub, modelId = params.modelId
})
elseif params.resourceTypeSub == ResourcetypeSub.eStarSign then    -- 星宿
-- Todo
elseif params.resourceTypeSub == ResourcetypeSub.ePet then
layer = require("Pet.PetInforLayer").new({
modelId = params.modelId, Id = params.Id,data = params.instanceData
})
elseif ResourceSubIsCharge(params.resourceTypeSub) then
ShowGoodsInfo(params.modelId)
elseif ResourceSubIsReborn(params.resourceTypeSub) then
ShowGoodsInfo(params.modelId)
else
-- Todo
end

if layer then
    if  params.target then
        params.target:addChild(layer)
    else
    cc.Director:getInstance():getRunningScene():addChild(layer, 256)
end
end
end

-- 不可点击
if (params.resourceTypeSub == ResourcetypeSub.eGold or params.resourceTypeSub == ResourcetypeSub.eDiamond) and not params.isTouch then
    params.isTouch = false
end

local goodsCard = require("Common.CardNode").new({
isBigCard = false,
superHeroNeedEffect = params.superHeroNeedEffect,
isTouchEnabled = params.isTouch or false,
onClickCallback = params.callFunc or defaultCallback,
onLongClickCallBack = params.onLongClickCallBack,
onLongOverCallBack = params.onLongOverCallBack,
container = params.container,
nameOutlineColor = params.nameOutlineColor,
})
local card = goodsCard:setCardData(params)

return goodsCard, card
end

---道具展示框
function ShowGoodsInfo(modelId)
    local goodsModel
    if ResourceSubIsCharge(math.floor(modelId / 10000)) then
        goodsModel = GoodsDjqModel.items[modelId]
    elseif ResourceSubIsReborn(math.floor(modelId / 10000)) then
    goodsModel = RebornGoodsModel.items[modelId]
else
goodsModel = GoodsModel.items[modelId]
end

if goodsModel and goodsModel.typeID == ResourcetypeSub.eFashionChoice then
    local layer = require("Bag.FashionInfoLayer").new{
    modelID = modelId,
    }
    display.getRunningScene():addChild(layer, 255)
    return
end



local messageBox = require("Common.MessageBoxLayer").new({
bgImage = "c_43.png",
closeBtnImage = "c_15.png",
title = TR("详情"),
middleBtnTitle = TR("确定"),
DIYUiCallback = function(target, BgSprite, mBgSize)
require("Config.TreasureModel")
require("Config.GoodsModel")

--描述
local good = goodsModel
if not good then
    good = TreasureModel.items[modelId]
    if not good then
        return
    end
end

local card, cardInfor = createCardNode({
resourceTypeSub = good.typeID,
modelId         = modelId,
cardShowAttrs   = {CardShowAttr.eBorder},
})
BgSprite:addChild(card)
card:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.65))

--名字
local name = ui.newLabel({
text = good.name,
font = _FONT_TITLE,
size = 26,
needOutLine= true,
-- dimensions = cc.size(200,0)
})
name:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.51))
name:setColor(GetColorByQuality(good.quality, 1))
BgSprite:addChild(name)

local intro = good.intro
local outGoodsModel
-- 道具碎片
if good.typeID == ResourcetypeSub.ePropsDebris then
    if good.outputTypeID == ResourcetypeSub.eFashionClothes then  --时装碎片特殊处理
        outGoodsModel = good
    else
    outGoodsModel = GoodsModel.items[good.outputModelID]
    intro = intro .. outGoodsModel.intro
end
elseif good.typeID == ResourcetypeSub.eBoxChoice then
outGoodsModel = good
end

--描述
local intro = ui.newLabel({
text = intro,
size = 26,
align = ui.TEXT_ALIGN_LEFT,
valign = ui.TEXT_VALIGN_CENTER,
dimensions = cc.size(outGoodsModel and 430 or 400, 90),
})
intro:setAnchorPoint(cc.p(0, 1))
intro:setPosition(cc.p(mBgSize.width * 0.16, mBgSize.height * 0.48))
intro:setColor(ColorList.ccBlack)
BgSprite:addChild(intro)

-- 道具碎片显示可产出的道具
if outGoodsModel then
    local outputModelIds = ConfigFunc:getGoodsOutData(outGoodsModel.goodsOutputOddsCode) or {}
    target.mBbtnInfoList[1].button:setPosition(mBgSize.width / 2, 105)

    if #outputModelIds > 0 then
        card:setPosition(mBgSize.width * 0.25, mBgSize.height * 0.70)
        name:setPosition(mBgSize.width * 0.65, mBgSize.height * 0.71)
        name:setMaxLineWidth(300,0)
        intro:setPosition(mBgSize.width * 0.15, mBgSize.height * 0.62)

        local list = ccui.ListView:create()
        list:setBounceEnabled(true)
        list:setDirection(ccui.ScrollViewDir.horizontal)
        list:setContentSize(cc.size(460, 120))
        list:setAnchorPoint(cc.p(0.5, 0))
        list:setPosition(mBgSize.width / 2, 135)
        list:setItemsMargin(5)
        BgSprite:addChild(list)


        for i = 1, #outputModelIds do
            local cell = ccui.Widget:create()
            cell:setContentSize(cc.size(120, 120))

            local cardData = outputModelIds[i]
            cardData.cardShowAttrs = {
            CardShowAttr.eName,
            CardShowAttr.eBorder,
            CardShowAttr.eHeroRace
            }
            cardData.isTouch = true
            local cardNode, cardInfo = createCardNode(cardData)
            cardNode:setPosition(60, 75)
            cell:addChild(cardNode)

            list:pushBackCustomItem(cell)
        end
    end
end
end
})
cc.Director:getInstance():getRunningScene():addChild(messageBox, 255)
end

---体力，耐力，精力不足的统一提示框
--[[
--参数
resourcetypeSub
｛
eVIT = 1102,    -- "体力值"
eSTA = 1103,    -- "耐力值"
｝
zOrder:层级
-- ]]
function showStaOrVitNotEnough(resourcetypeSub,onEnd)
    require("Config.VipBuyLimitModel")
    local priceLable, price
    local currentNUm
    local modelIdTemp =  (resourcetypeSub == ResourcetypeSub.eVIT and 16030006) or (resourcetypeSub == ResourcetypeSub.eSTA and 16030008) or 16050025
    local messageBoxLayer = require("Common.MessageBoxLayer").new({
    bgImage = "c_43.png",
    title = TR("提示"),
    closeBtnImage = "c_15.png",
    DIYUiCallback = function(target,BgSprite,mBgSize)
    require("Config.GoodsModel")

    local text = (resourcetypeSub == ResourcetypeSub.eVIT and TR("你的体力不足，使用体力丹可恢复体力")) or (resourcetypeSub == ResourcetypeSub.eSTA and TR("你的耐力不足，使用耐力丹可恢复耐力")) or TR("你的精力不足，使用精力丹可恢复精力")
    local content = ui.newLabel({
    text = text,                          -- 显示的内容
    font = _FONT_DEFAULT,                -- 显示的字体, 默认为 _FONT_DEFAULT
    size = 26,
    dimensions = cc.size(400,0)
    })
    content:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.7))
    content:setColor(ColorList.ccBlack)
    BgSprite:addChild(content)

    local card = createCardNode({resourceTypeSub = ResourcetypeSub.eFunctionProps,
    modelId = modelIdTemp,
    isTouch = true,
    })
    BgSprite:addChild(card)
    card:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.55))

    --说明
    local desText = (resourcetypeSub == ResourcetypeSub.eVIT and TR("体力")) or (resourcetypeSub == ResourcetypeSub.eSTA and TR("耐力")) or TR("精力")
    local addCount = GoodsModel.items[modelIdTemp].outputNum
    local des = ui.newLabel({
    text = string.format("{000000}%s {6c0101,%s}+%d",desText, _FONT_HELVETICA, addCount),                          -- 显示的内容
    size = 26
    })
    des:setPosition(cc.p(mBgSize.width * 0.5, mBgSize.height * 0.4))
    BgSprite:addChild(des)

    -- 钻石
    local diamond = cc.Sprite:create(GetPlayerAttrImage(ResourcetypeSub.eDiamond, false))
    BgSprite:addChild(diamond)
    diamond:setPosition(cc.p(mBgSize.width * 0.2, mBgSize.height * 0.3))
    --钻石价格
    priceLable = ui.newLabel({
    text = "4",                          -- 显示的内容
    font = _FONT_HELVETICA,                -- 显示的字体, 默认为 _FONT_DEFAULT
    size = 26,
    color = ColorList.ccBlack
    })
    priceLable:setPosition(cc.p(mBgSize.width * 0.27, mBgSize.height * 0.3))
    BgSprite:addChild(priceLable)

    --拥有体力丹或者耐力丹
    local count = NetworkResData:getGoodsCountByModelId(modelIdTemp)
    local haveGood = ui.newLabel({
    text = string.format("{000000}"..TR("拥有：").."{6c0101,%s}%d", _FONT_HELVETICA,count),                          -- 显示的内容
    size = 26
    })
    haveGood:setPosition(cc.p(mBgSize.width * 0.65, mBgSize.height * 0.3))
    haveGood:setAnchorPoint(cc.p(0, 0.5))
    BgSprite:addChild(haveGood)
    local buttons = {
    {
    normalImage = "c_7.png",
    text = TR("购买"),
    fontSize = 30,
    textColor = ColorList.ccBtnText,
    outlineColor = ColorList.ccOutline,
    anchorPoint = cc.p(0.5, 0.5),
    clickAction = function()
    --购买次数
    local total = VipBuyLimitModel.items[NetworkResData:getPlayerInfo(false).Vip][1603][modelIdTemp]
    if total and total.buyMaxNum then
        if currentNUm >= total.buyMaxNum then
            ui.showFlashView({parent = target, text = TR("今天购买数量已达到上限，请明日再来！")})
            return
        end
    end
    --钻石不足
    if price > NetworkResData:getPlayerAttr(ResourcetypeSub.eDiamond) then
        target:removeFromParent()
        ShowBuyDiamondHint()
        return
    end

    local good = NetworkResData:getGoodsItemByModelId(modelIdTemp)
    LoadingWait:begin(target)
    HttpRequest("ShopGoods", "BuyGoods",{modelIdTemp, 1},function(event)
    LoadingWait:ends()
    if event and event.Status == 0 then
        count = NetworkResData:getGoodsCountByModelId(modelIdTemp)
        haveGood:setString(string.format("{000000}"..TR("拥有：").."{6c0101,%s}%d", _FONT_HELVETICA, count))
        priceLable:setString(event.Value.CurrPrice)
        currentNUm = event.Value.Num
        ui.showFlashView({parent = target, text = TR("购买成功")})
    end
end
)

end,
position = cc.p(mBgSize.width * 0.3, mBgSize.height * 0.2),
},
{
normalImage = "c_7.png",
text = TR("使用"),
fontSize = 30,
textColor = ColorList.ccBtnText,
outlineColor = ColorList.ccOutline,
anchorPoint = cc.p(0.5, 0.5),
clickAction = function()
if count <= 0 then
    ui.showFlashView({parent = target, text = TR("数量不足！")})
else
local good = NetworkResData:getGoodsItemByModelId(modelIdTemp)
LoadingWait:begin(target)
HttpRequest("Goods","GoodsUse", {good[1].Id, good[1].GoodsModelId, 1}, function(event)
LoadingWait:ends()
if event and event.Status == 0 then
    count = NetworkResData:getGoodsCountByModelId(modelIdTemp)
    haveGood:setString(string.format("{000000}"..TR("拥有：").."{6c0101,%s}%d", _FONT_HELVETICA, count))
    ui.showFlashView({parent = cc.Director:getInstance():getRunningScene(), text = TR("使用成功"),})
    --onEnd
    if onEnd then
        onEnd(addCount)
    end
end
end)
end
end,
position = cc.p(mBgSize.width * 0.7, mBgSize.height * 0.2),
},
}
table.foreach(buttons, function(i, var)
local pButton = ui.newButton(var)
BgSprite:addChild(pButton)
end)
end
})
cc.Director:getInstance():getRunningScene():addChild(messageBoxLayer, 256)

LoadingWait:begin(messageBoxLayer)
HttpRequest("ShopGoods", "GetShopGoodsInfo", {modelIdTemp}, function(event)
LoadingWait:ends()
if event and event.Status == 0 then
    price = event.Value[1].CurrPrice
    currentNUm = event.Value[1].Num
    if not tolua.isnull(priceLable) then
        priceLable:setString(string.format("%d", price))
    end
end
end)

end

--@参数 layer,提示页面加载的位置(可选)
function ShowBuyDiamondHint(layer)
    if not layer then
        layer = cc.Director:getInstance():getRunningScene()
        layer:addChild(require("Store.RechargeHintLayer").new(), 256)
    else
    layer:addChild(require("Store.RechargeHintLayer").new())
end
end

--- 金币不足的提示
function showGoldNotEnough()
    local tempLayer = require("Common.GetGoldWayLayer").new()
    cc.Director:getInstance():getRunningScene():addChild(tempLayer, 256)
end

--- 根据功能模块ID跳入相应的界面
--[[
-- 参数
<params>: 本函数使用
{
subModuleId     模块ID
[callBack]      popScene前回调, 如果该返回true则不会调用popScene
[createOnly]    为true时只创建Scene不跳转
},
...     其余参数

-- 返回值:
return scene, moduleParams
scene:          创建的场景
moduleParams    参数

~~
eg.
-- 跳转背包界面并显示装备碎片页面
ShowSubModule({subModuleId = ModuleSub.eBagEquipDebris})
-- ]]
function ShowSubModule(params, ...)
    local subModuleId = params.subModuleId


    --判定该模块是否开启
    local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(subModuleId)
    if not isOpen then
        ui.showFlashView({text = retInfo.openMessage,})
        return
    end


    -- 使用pushScene切换到目标场景时使用此关闭回调
    local callBack = function()
    local _isBreak = params.callBack and params.callBack()
    if _isBreak ~= true then
        if params.createOnly ~= true then
            cc.Director:getInstance():popScene()
        end
    end
end

local moduleParams = ...
local moduleLua
-- 如果modelLua为"string"则调用 require(modeLua).new(unpack(modelParams or {})) 创建场景
--                      否则调用 modelLua.new(unpack(modelParams or {})) 创建场景
--      *注:unpack!unpack!unpack!  unpack(modelParams or {})

-- 如果callBack被赋值为nil,则使用replaceScene切换,否则使用pushScene

print(string.format("ShowSubModule() subModuleId => %s", subModuleId))

------------------------- go go go -------------------------------
if subModuleId == ModuleSub.ePlayer then -- = 1000,    -- "玩家"
elseif subModuleId == ModuleSub.eHero then -- = 1100,    -- "武将"
moduleLua = require("Bag.BagScene")
moduleParams = {{
selectedTab = BagSceneTab.eHero,
closeCallBack = callBack,
}}
elseif subModuleId == ModuleSub.eHeroLvUp then -- = 1101,    -- "学员强化"
local layer = require("Formation.MyFormationLayer").new({
isMyself = true,
onCloseCallback = function(layer)
local _ = params.callBack and params.callBack()
layer:removeFromParent()
end,
})
display.getRunningScene():addChild(layer)
return
elseif subModuleId == ModuleSub.eHeroStepUp then -- = 1102,    -- "学员突破"
local layer = require("Formation.MyFormationLayer").new({
isMyself = true,
onCloseCallback = function(layer)
local _ = params.callBack and params.callBack()
layer:removeFromParent()
end,
})
display.getRunningScene():addChild(layer)
return
elseif subModuleId == ModuleSub.eFormation then -- = 1200,    -- "阵容"
local layer = require("Formation.MyFormationLayer").new({})
display.getRunningScene():addChild(layer)
return
elseif subModuleId == ModuleSub.eBag -- = 1300,    -- "背包"
or subModuleId == ModuleSub.eBagProps then -- = 1301,    -- "道具"
moduleLua = require("Bag.BagScene")
moduleParams = {{
selectedTab = BagSceneTab.eProps,
closeCallBack = callBack,
}}
elseif subModuleId == ModuleSub.eBagHeroDebris then -- = 1302,    -- "学员碎片"
moduleLua = require("Bag.BagScene")
moduleParams = {{
selectedTab = BagSceneTab.eHeroDebris,
closeCallBack = callBack,
}}
elseif subModuleId == ModuleSub.eBagEquipDebris then -- = 1303,    -- "装备碎片"
elseif subModuleId == ModuleSub.eEquip then -- = 1400,    -- "装备"
moduleLua = "Equipment.EquipmentScene"
moduleParams = {{
returnCallback = callBack,
}}
elseif subModuleId == ModuleSub.eEquipLvUp -- = 1401,    -- "装备强化"
or subModuleId == ModuleSub.eTreasureLvUp then -- = 1402,    -- "宝物强化"
moduleLua = "Equipment.EquipmentScene"
moduleParams = {{
currLayerFlag = EquipPageFlag.eEnhancePage,
returnCallback = callBack,
}}
elseif subModuleId == ModuleSub.eEquipStepUp -- = 1403,    -- "装备洗炼"
or subModuleId == ModuleSub.eTreasureStepUp then -- = 1404,    -- "宝物精炼"
moduleLua = "Equipment.EquipmentScene"
moduleParams = {{
currLayerFlag = EquipPageFlag.eExtraPage,
returnCallback = callBack,
}}
elseif subModuleId == ModuleSub.eDisassemble then -- = 1500,    -- "炼化重生"
moduleLua = "Disassemble.DisassembleNewScene"
moduleParams = {{onCloseCallback = callBack}}
elseif subModuleId == ModuleSub.eSkill then -- = 1600,    -- "技能"
elseif subModuleId == ModuleSub.eFriend then -- = 1700,    -- "好友"
moduleLua = "Friend.FriendScene"
callBack  = nil
elseif subModuleId == ModuleSub.eFriendRewardSTA then -- = 1701,    -- "领取耐力"
elseif subModuleId == ModuleSub.eChat then -- = 1800,    -- "聊天"
elseif subModuleId == ModuleSub.eEmail then -- = 1900,    -- "邮件"
local email = require("Email.EmailHelper").new()
email:showEmail()
return      -- 邮件界面是Layer,直接返回,无需创建Scene
elseif subModuleId == ModuleSub.eEmailBattle then -- = 1901,    -- "战斗邮件"
local email = require("Email.EmailHelper").new()
email:showEmail{ EmailTag.eBattle, }
return      -- 邮件界面是Layer,直接返回,无需在创建Scene
elseif subModuleId == ModuleSub.eEmailFriend then -- = 1902,    -- "好友邮件"
local email = require("Email.EmailHelper").new()
email:showEmail{ EmailTag.eFriends, }
return      -- 邮件界面是Layer,直接返回,无需在创建Scene
elseif subModuleId == ModuleSub.eEmailSystem then -- = 1903,    -- "系统邮件"
local email = require("Email.EmailHelper").new()
email:showEmail{ EmailTag.eSystem, }
return      -- 邮件界面是Layer,直接返回,无需创建
elseif subModuleId == ModuleSub.eStore then -- = 2000,    -- "商城"
moduleLua = "Store.StoreScene"
moduleParams = {nil, callBack}
elseif subModuleId == ModuleSub.eStoreHeroRecruit then -- = 2001,    -- "招募"
moduleLua = "Store.StoreScene"
moduleParams = {1, callBack}
elseif subModuleId == ModuleSub.eStoreProps then -- = 2002,    -- "道具"
moduleLua = "Store.StoreScene"
moduleParams = {2, callBack}
elseif subModuleId == ModuleSub.eStoreGiftBag then -- = 2003,    -- "礼包"
moduleLua = "Store.StoreScene"
moduleParams = {3, callBack}
elseif subModuleId == ModuleSub.eMysteryShop then -- = 2100,    -- "神秘商店"
moduleLua = "Store.MysticalStoreScene"
moduleParams = {callBack}
elseif subModuleId == ModuleSub.eBattle -- = 2200,    -- "出战"
or subModuleId == ModuleSub.eBattleNormal then -- = 2201,    -- "普通战役"
moduleLua = require("Adventure.AdventureScene")
moduleParams = {BattleType.eNormal, nil, nil, nil, callBack}
elseif subModuleId == ModuleSub.eBattleElite then -- = 2202,    -- "精英战役"
moduleLua = require("Adventure.AdventureScene")
moduleParams = {BattleType.eElite, nil, nil, nil, callBack}
elseif subModuleId == ModuleSub.eBattleBoss then -- = 2203,    -- "Boss战役"
moduleLua = require("Adventure.AdventureScene")
moduleParams = {BattleType.eBoss, nil, nil, nil, callBack}
elseif subModuleId == ModuleSub.ePractice then -- = 2300,    -- "修行"
elseif subModuleId == ModuleSub.ePracticeShrine then -- = 2301,    -- "四魂神龛"
moduleLua = "Practice.ShrineScene"
moduleParams = {callBack}
elseif subModuleId == ModuleSub.ePracticeLightenStar then -- = 2302,    -- "白灵悟道"
moduleLua = "Practice.LightenStarScene"
moduleParams = {}
callBack = nil
elseif subModuleId == ModuleSub.ePracticeKiss then -- = 2303,    -- "寻玉之愿"
moduleLua = "Practice.GoddessKissScene"
moduleParams = {callBack}
elseif subModuleId == ModuleSub.ePracticeRefreshKissReward then -- = 2304,    -- "开启刷新校花之吻奖励"
elseif subModuleId == ModuleSub.ePracticeZB then -- = 2305,    -- "集魂"
elseif subModuleId == ModuleSub.ePracticeCallStar then -- = 2306,    -- "猎妖"
elseif subModuleId == ModuleSub.ePracticeExplore then    -- "寻玉"
moduleLua = "Practice.XunYuScene"
callBack = nil
moduleParams = {}
elseif subModuleId == ModuleSub.ePracticeBloodyDemonDomain then --  = 2312,    -- "血战妖域"
moduleLua = "NewXZYY.XzyyMainScene"
callBack = nil
moduleParams = {}
elseif subModuleId == ModuleSub.ePracticeOneKeyBDD then --  = 2313,    -- "扫荡血战妖域"
moduleLua = "NewXZYY.XzyyMainScene"
callBack = nil
moduleParams = {}
elseif subModuleId == ModuleSub.eRewardCenter then -- = 2400,    -- "领奖中心"
elseif subModuleId == ModuleSub.eChallenge then -- = 2500,    -- "挑战"
elseif subModuleId == ModuleSub.eChallengeGrab then -- = 2501,    -- "夺宝"
moduleLua = "Grab.GrabTreasureScene"
moduleParams = {{onCloseCallback = callBack,}}
elseif subModuleId == ModuleSub.eChallengeArena then -- = 2502,    -- "决斗"
local sharedDirector = cc.Director:getInstance()
sharedDirector:pushScene(require("Challenge.ArenaHomeScene").new(
function(aLayer)
sharedDirector:popScene()
if params.callBack then
    params.callBack()
end
end
))
return
elseif subModuleId == ModuleSub.eChallengeWrestle then -- = 2503,    -- "斗武大会"
require("Challenge.WrestleRaceScene"):popup(function()
game.replaceRootScene(require("Home.HomeScene").new(), "CCtransitionCrossFade", 0.3)
end)
return
elseif subModuleId == ModuleSub.eChallengeGGZJ then -- = 2504,    -- "勇闯金库"
moduleLua = "GGZJ.GGZJHomeScene"
moduleParams = {{
closeCallBack = callBack,
}}
elseif subModuleId == ModuleSub.eOpenActivity then -- = 2600,    -- "开服活动"
require("OpenActivity.OpenActivity"):popup({callBack = function( ... )
--self:refreshPage()
end})
elseif subModuleId == ModuleSub.eTimedRecruit then -- = 4404,    -- "限时招摹页面"
local layer = require("TimedActivity.LimittedTimedRecruitLayer").new()
display.getRunningScene():addChild(layer,100000)
return
elseif subModuleId == ModuleSub.eExtraActivityInviteFriend then -- = 2708,    -- "好友邀请页面"
elseif subModuleId == ModuleSub.eLevelGift then -- = 2800,    -- "等级礼包"
elseif subModuleId == ModuleSub.eLuckySymbol then -- = 2900,    -- "招财神符"
moduleLua = "ExtraActivity.ExtraActivityScene"
moduleParams = {{moduleId = ModuleSub.eLuckySymbol, onCloseCallback = callBack}}
elseif subModuleId == ModuleSub.eDaliyTask then -- = 3000,    -- "每日任务"
display.getRunningScene():addChild(require("Task.DailyTasksLayer").new())
return
elseif subModuleId == ModuleSub.eFirstRecharge then -- = 3100,    -- "首冲豪礼"
display.getRunningScene():addChild(require("Home.FirstRechargeLayer").new())
return
elseif subModuleId == ModuleSub.eBulletin then -- = 3200,    -- "公告"
elseif subModuleId == ModuleSub.eCharge then -- = 3300,    -- "充值"
moduleLua = "Store.RechargeScene"
moduleParams = {callBack}
elseif subModuleId == ModuleSub.eGuild then -- = 3400,    -- "社团"
if NetworkResData:getPlayerInfo().GuildId == EMPTY_ENTITY_ID then
    ui.showFlashView{text = TR("请先加入一个公会"), }
    return
else
moduleLua = "Guild.GuildHomeScene"
moduleParams = {{closeCallBack = callBack,}}
end
elseif subModuleId == ModuleSub.eVIP then -- = 3500,    -- VIP
elseif subModuleId == ModuleSub.eContinuousSign then -- = 3600,    -- "连续签到"
elseif subModuleId == ModuleSub.eOnlineReward then -- = 3700,    -- "在线奖励"
elseif subModuleId == ModuleSub.eRecruit -- 3800,    -- "学员招募"
or subModuleId == ModuleSub.eHeroRecruit then -- 3801,    -- "学员召唤"
moduleLua = "Store.RecruitScene"
moduleParams = {1, callBack}
elseif subModuleId == ModuleSub.eEquipRecruit then -- 3802,    -- "装备召唤"
moduleLua = "Store.RecruitScene"
moduleParams = {2, callBack}
elseif subModuleId == ModuleSub.eCrusade then -- 领地征讨
moduleLua = "Territory.TerritoryMapScene"
moduleParams = {}
callBack = nil
elseif subModuleId == ModuleSub.eXXBZ then
moduleLua = "Practice.TimedTreasure"
moduleParams = {callBack}
elseif subModuleId == ModuleSub.eTimedActivity then
moduleLua = "TimedActivity.TimedActivityScene"
moduleParams = nil
elseif subModuleId == ModuleSub.eTrader then -- 限时商店
local tempCount = NetworkResData:getRedDotInfoById(ModuleSub.eTrader)
local isVisible = (tempCount == -1) or (tempCount > 0)
if not isVisible then
    ui.showFlashView{text = TR("暂未开启, 挑战关卡可以触发哟！")}
    return
else
moduleLua = "Store.LimitStoreScene"
moduleParams = {callBack}
end
elseif subModuleId == ModuleSub.eArtifact then
moduleLua = "Equipment.EquipmentScene"
moduleParams = {{
currLayerFlag = EquipPageFlag.eExtraPage,
returnCallback = nil,
}}
elseif subModuleId == ModuleSub.ePVPInter then
moduleLua = "Challenge.CrossServerBattleScene"
callback = nil
elseif subModuleId == ModuleSub.eTeambattle then
moduleLua = "InstanceZones.InstanceNewMainScene"
callback = nil
elseif subModuleId == ModuleSub.eLianti then
local layer = require("Formation.MyFormationLayer").new({
isMyself = true,
initViewRightPage = ModuleSub.eLianti,
onCloseCallback = function(layer)
local _ = params.callBack and params.callBack()
layer:removeFromParent()
end,
})
display.getRunningScene():addChild(layer)
return
else
print(string.format("没有找到该功能模块ID::%s", subModuleId))
return
end

---------  场景切换 ---------
if moduleLua ~= nil then
    local scene
    if type(moduleLua) == "string" then
        scene = require(moduleLua).new(unpack(moduleParams or {}))
    else
    scene = moduleLua.new(unpack(moduleParams or {}))
end

if params.createOnly ~= true then
    if callBack then
        cc.Director:getInstance():pushScene(scene)
    else
    game.replaceRootScene(scene)
end
end

return scene, moduleParams
end

return nil
end

--- 检测是否已在显示滚动消息
function CheckViewMarqueeMessage()
    local scene = cc.Director:getInstance():getRunningScene()
    if not scene.marqueeMessageLayer then
        scene.marqueeMessageLayer = require("Common.MarqueeMessageLayer").new()
        scene.marqueeMessageLayer:setPosition(cc.p(display.cx, 530 * Adapter.AutoScaleY))
        scene:addChild(scene.marqueeMessageLayer, 256)
    end
end

--- 同步客服端和服务器的Avatar信息, 请求成功后，相关数据通过avatar部分返回，不会返回其他数据。
function SyncAvatarInfoRequest(finishedCallback)
    HttpRequest("Player", "AvatarInfo", {},
    function(retVal)
    if retVal and retVal.Status == 0 then
        print("SyncAvatarInfoRequest success")
    else
    print("SyncAvatarInfoRequest failed")
end
if finishedCallback then
    finishedCallback()
end
end)
end

-- 获取战斗控制信息
-- 玩家操作按钮显示控制信息以及是否执行这些操作的回调: 针对[跳过]、[托管]和使用[技能]的控制
--[[
-- 参数
moduleId:[MUST] 模块ID, 在Enums.lua中定义的ModuleSub表
isPass:[OPTION] 标记战斗节点是否已通过,目前仅在普通副本中使用
extraParam = {}, [OPTION] 额外参数，作为扩展字段
---
-- 返回值
{   skip{
display 是否显示跳过按钮(bool)
func    跳过功能能否执行的条件函数（返回TRUE则执行托管）
tips    跳过完成条件的提示
},
tuoguan{
display         是否显示托管按钮(bool)
state           当前托管状态(bool)
TRUE：托管，FALSE：非托管，NIL：上一次托管状态
BattleTuoguanState = {
eLast = nil,        --上次的状态
eJiasu = 1,         --仅加速
eJiasuTuoguan = 2,  --加速托管
eNormal = 3,        --正常速度
}
func            托管功能能否执行的条件函数（返回TRUE则执行托管）
}
skill{
state           能否手动使用技能(bool)
}
}
]]
function getBattleDisplayInfo(battleType, isPass, extraParam)
    require("ComBattle.BattleEntry")

    local result = {}
    local skip = {}
    local tuoguan = {}
    local skill = {state = true}
    local player = NetworkResData:getPlayerInfo()

    if battleType == BattleType.eNormal then -- 普通战役
        skip.display = true
        skip.func = function(round)
        if round >= 6 then
            return true
        end

        local skipVipLv, skipPlayerLv = 10, 50 -- VIP8以上并且等级达到50级才可以跳过
        local item = ModuleSubModel.items[ModuleSub.eSkip]

        if item then
            skipPlayerLv = item.openLv
            skipVipLv = item.advancedOpenVIPLv
        end

        local tempAllow = isPass or (player.Vip >= skipVipLv or player.Lv >= skipPlayerLv)
        return tempAllow
    end
    skip.tips = function(round)
    local skipVipLv, skipPlayerLv = 10, 50 -- VIP8以上并且等级达到40级才可以跳过
    local item = ModuleSubModel.items[ModuleSub.eSkip]
    if item then
        skipPlayerLv = item.openLv
        skipVipLv = item.advancedOpenVIPLv
    end

    local tempAllow = skip.func(round)
    if not tempAllow then
        if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
            ui.showFlashView({text = string.format(TR("通关一次或者VIP%d以上玩家可以跳过"), skipVipLv)})
        else
        ui.showFlashView({text = TR("通关一次后可以跳过")})
    end
end
return tempAllow
end
-- 托管
tuoguan.display = true
tuoguan.state = nil
tuoguan.func = function()
return true
-- local tuoguanLv = 5 -- 托管等级
-- if playerInfo.Lv < tuoguanLv then
--     ui.showFlashView({text = string.format(TR("到达%d级后可以托管"), tuoguanLv),})
-- end
-- return playerInfo.Lv >= tuoguanLv
end
elseif battleType == BattleType.eElite then -- 精英战役
skip.display = true
skip.func = function(round)
if round >= 6 then
    return true
end
return isPass
end
skip.tips = function()
if not isPass then
    ui.showFlashView({text = TR("通关一次后可以跳过")})
end
return isPass
end
tuoguan.display = true
tuoguan.state = nil
tuoguan.func = function()
return true
end
elseif battleType == BattleType.eBoss then -- 精灵守卫
skip.display = true

skip.tips = function()
local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(ModuleSub.eBattleBossCopySkip)
if not isOpen then
    ui.showFlashView({text = retInfo.openMessage})
    return false
end
return true
end
tuoguan.display = true
tuoguan.state = nil
tuoguan.func = function()
return true
end
elseif battleType == BattleType.eGrab then  -- 夺宝
skip.display = true
skip.func = function() return true end
skip.tips = skip.func
---
tuoguan.display = false
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
--
skill.state = false
elseif battleType == BattleType.eArena then  -- 决斗
skip.display = true
skip.func = function() return true end
skip.tips = skip.func

tuoguan.display = false
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
--
skill.state = false
elseif battleType == BattleType.eWrestle then  -- 华丽大赛
skip.display = true
skip.func = function() return true end
skip.tips = skip.func
---
tuoguan.display = false
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
--
skill.state = false
elseif battleType == BattleType.eGGZJ then
skip.display = true
skip.func = function(round)
if round >= 6 then
    return true
end
local item = ModuleSubModel.items[ModuleSub.eGGZJSkip]
if item then
    skipVipLv = item.advancedOpenVIPLv
end
local tempAllow = player.Vip >= skipVipLv
return tempAllow
end
skip.tips = function(round)
local skipVipLv, skipPlayerLv = 10, 50 -- VIP8以上并且等级达到40级才可以跳过
local item = ModuleSubModel.items[ModuleSub.eGGZJSkip]
if item then
    skipPlayerLv = item.openLv
    skipVipLv = item.advancedOpenVIPLv
end
local tempAllow = skip.func(round)
if not tempAllow then
    if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
        ui.showFlashView({text = string.format(TR("VIP%d以上玩家可以跳过"), skipVipLv)})
    end
end
return tempAllow
end
---
tuoguan.display = true
tuoguan.state = nil
tuoguan.func = function()
return true
end
elseif battleType == BattleType.eXZYY then  --神装殿
skip.display = true
skip.func = function(round)
if round >= 6 then
    return true
end
local tempAllow = isPass
return tempAllow
end
skip.tips = function(round)
local tempAllow = skip.func(round)
if not tempAllow then
    ui.showFlashView({text = TR("通关一次后可以跳过")})
end
return tempAllow
end
---
tuoguan.display = true
tuoguan.state = nil
tuoguan.func = function()
return true
end
elseif battleType == BattleType.eXSBZ then
skip.display = false
---
tuoguan.display = true
tuoguan.state = nil
tuoguan.func = function()
return true
end
elseif battleType == BattleType.eTeam then --组队副本
skip.display = isPass
tuoguan.display = false
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
skill.state = false
elseif battleType == BattleType.eTower then
skip.display = true
skip.func = function(round)
local skipVipLv, skipPlayerLv = 10, 50 -- VIP8以上并且等级达到50级才可以跳过
local item = ModuleSubModel.items[ModuleSub.eSkip]
if item then
    skipPlayerLv = item.openLv
    skipVipLv = item.advancedOpenVIPLv
end
local tempAllow = player.Vip >= skipVipLv or player.Lv >= skipPlayerLv
return tempAllow
end
skip.tips = function(round)
local skipVipLv, skipPlayerLv = 10, 50 -- VIP8以上并且等级达到40级才可以跳过
local item = ModuleSubModel.items[ModuleSub.eSkip]
if item then
    skipPlayerLv = item.openLv
    skipVipLv = item.advancedOpenVIPLv
end
local tempAllow = skip.func(round)
if not tempAllow then
    if NetworkResData:moduleIsOpenInServer(ModuleSub.eVIP) then
        ui.showFlashView({text = string.format(TR("通关一次或者VIP%d以上玩家可以跳过"), skipVipLv)})
    else
    ui.showFlashView({text = TR("通关一次后可以跳过")})
end
end
return tempAllow
end
-- 托管
tuoguan.display = true
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
elseif battleType == BattleType.eCrossServer then
skip.display = true
skip.func = function() return true end
skip.tips = skip.func

tuoguan.display = false
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
--
skill.state = false
elseif battleType == BattleType.ePetBattle then
skip.display = true
skip.func = function() return true end
skip.tips = skip.func

tuoguan.display = false
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
--
skill.state = false
elseif battleType == BattleType.eCheckBattle then
skip.display = true
skip.func = function() return true end
skip.tips = skip.func

tuoguan.display = false
tuoguan.state = BattleTuoguanState.eJiasuTuoguan
--
skill.state = false
end

result.skip = skip
result.tuoguan = tuoguan
result.skill = skill

return result
end

--- 获取控件的根父控件
function getNodeRootParent(node)
    if not node then
        return nil
    end
    local ret = node:getParent()
    while ret do
        local tempParent = ret:getParent()
        if tempParent then
            ret = tempParent
        else
        break
    end
end
return ret
end

--- 检查背包是否还有空间
--[[
-- 参数:
-- [params]: 可选
-- {
--      [checkBag]  = {             -- 需要检查的背包,默认1(道具)4(装备)5(学员)
--          BagType.eProps,
--          BagType.eEquip,
--          BagType.eHero,
--          BagType.eWraithFood,
--      },
--      [showTip]   = true,         -- 是否显示提示("您的XX背包不足", "整理/炼化", "扩充")
--      [parent]    = nil,          -- 弹出提示时父节点，默认getRunningScene()
--      [switchType]= 2,            -- "整理/炼化"跳转方式,默认2, 1->replaceScene  2->pushScene
--      [callback]  = function()    -- 整理/炼化界面关闭响应函数
--          cc.Director:getInstance():popScene()
--      end,
--      [expantCallback]            -- 背包扩展成功时调用:
--                                          eg. function()
--                                                  -- 刷新钻石数量
--                                                  self.mBgLayer:refreshPlayerAttrs({ResourcetypeSub.eDiamond})
--                                              end
-- }
--
-- ----------------------------
-- 返回: <isHaveSpace>, [fullBag]
-- isHaveSpace      -- 所有checkBag都有空间时返回true
-- fullBag = {},    -- 已满的背包模型ID
-- ]]
function checkBagSpace(params)
    require("Config.BagModel")

    -- 初始化参数
    params = params or {}
    params.checkBag = params.checkBag or {
    BagType.eProps,
    BagType.eEquip,
    BagType.eHero,
    -- BagType.eNewWraith,
    }
    params.showTip  = params.showTip or true
    params.switchType = params.switchType or 2
    params.callback = params.callback or function()
    cc.Director:getInstance():popScene()
end

-- 配置
local configHere = {
--- "道具"
[BagType.eProps] = {
module = ModuleSub.eBagProps,
-- 左边按钮文字,以及跳转场景的获取函数,右边按钮默认"扩充"
leftBtn = {
text = TR("整理"),
getScene = function()
return require("Bag.BagScene").new{
closeCallBack = params.switchType == 2 and params.callback or nil,
}
end,
},
-- 检查背包是否已满的函数
checkFunc = function()
local props = {}
--道具表里面派出战纹
for i,v in pairs(NetworkResData:getGoodsList(false)["Props"] or {}) do
    if math.floor(v.GoodsModelId / 10000) ~= ResourcetypeSub.eWarfareArms then
        table.insert(props, v)
    end
end

-- 显示提示时内容
local text = string.format(TR("您的{8A0604}%s{000000}背包已满{8A0604}(%s/%s){000000},请先整理背包或扩充您的背包"),
BagModel.items[BagType.eProps].name,
#props,
NetworkResData:getAllBagInfo()[BagType.eProps].Size)

return #props >= NetworkResData:getAllBagInfo()[BagType.eProps].Size, text
end,
},
--- 学员碎片
[BagType.eHeroDebris] = {
module = ModuleSub.eBagHeroDebris,
-- 左边按钮文字,以及跳转场景的获取函数,右边按钮默认"扩充"
leftBtn = {
text = TR("整理"),
getScene = function()
local BagScene = require("Bag.BagScene")
return BagScene.new{
selectedTab = BagSceneTab.eHeroDebris,
closeCallBack = params.switchType == 2 and params.callback or nil,
}
end,
},
-- 检查背包是否已满的函数
checkFunc = function()
local goodsData = NetworkResData:getGoodsList()
local heroDebris = goodsData["HeroDebris"]

-- 显示提示时内容
local text = string.format(TR("您的{8A0604}%s{000000}背包已满{8A0604}(%s/%s){000000},请先合成或扩充您的背包"),
BagModel.items[BagType.eHeroDebris].name,
#heroDebris,
NetworkResData:getAllBagInfo()[BagType.eHeroDebris].Size)

return #heroDebris >= NetworkResData:getAllBagInfo()[BagType.eHeroDebris].Size, text
end,
},
--- 装备宝物
[BagType.eEquip] = {
module = ModuleSub.eDisassemble,
leftBtn = {
text = TR("合成"),
getScene = function()
return require("Equipment.EquipmentScene").new{
currLayerFlag   = EquipPageFlag.eComposePage,
returnCallback  = params.switchType == 2 and params.callback or nil,
}
end,
},
checkFunc = function()
local equipList = NetworkResData:getUnequipList(false) or {}
local treasureList = NetworkResData:getUnequipTreasureList(false) or {}

local text = string.format(TR("您的{8A0604}%s{000000}背包已满{8A0604}(%s/%s){000000},请先合成多余的%s或扩充您的背包"),
BagModel.items[BagType.eEquip].name,
(#equipList + #treasureList),
NetworkResData:getAllBagInfo()[BagType.eEquip].Size,
BagModel.items[BagType.eEquip].name)

return (#equipList + #treasureList) >= NetworkResData:getAllBagInfo()[BagType.eEquip].Size, text
end,
},
--- 学员
[BagType.eHero] = {
module = ModuleSub.eDisassemble,
leftBtn = {
text = TR("转化"),
getScene = function()
return require("Disassemble.DisassembleNewScene").new{
onCloseCallback = params.switchType == 2 and params.callback or nil,
funcTionType = 1,
selectType = 1, -- 选中学员
}
end,
},
checkFunc = function()
-- 武将列表
local allHeroList = NetworkResData:getHeroList(false)
local unBattleHeroList = {}

for i = 1 , #allHeroList do
    local a, b = NetworkResData:heroInFormation(allHeroList[i].Id)
    if a == false then  -- 未上阵
        table.insert(unBattleHeroList, allHeroList[i])
    end
end


local text = string.format(TR("您的{8A0604}%s{000000}背包已满{8A0604}(%s/%s){000000},请先转化多余的%s或扩充您的背包"),
BagModel.items[BagType.eHero].name,
#unBattleHeroList,
NetworkResData:getAllBagInfo()[BagType.eHero].Size,
BagModel.items[BagType.eHero].name)

return #unBattleHeroList >= NetworkResData:getAllBagInfo()[BagType.eHero].Size, text
end,
},
--        [BagType.eStarSign] = {
--            text = TR("未定义"),
--        },
--        [BagType.eWarfareArms] = {
--            module = ModuleSub.eBagProps,
--            -- 左边按钮文字,以及跳转场景的获取函数,右边按钮默认"扩充"
--            leftBtn = {
--                text = TR("整理"),
--                getScene = function()
--                    return require("Bag.BagScene").new{
--                        closeCallBack = params.switchType == 2 and params.callback or nil,
--                    }
--                end,
--            },
--            -- 检查背包是否已满的函数
--            checkFunc = function()
--                local props = {}
--                --道具表里面派出战纹
--                for i,v in pairs(NetworkResData:getGoodsList(false)["Props"] or {}) do
--                    if math.floor(v.GoodsModelId / 10000) == ResourcetypeSub.eWarfareArms then
--                        table.insert(props, v)
--                    end
--                end
--
--                -- 显示提示时内容
--                local text = string.format(TR("您的{8A0604}%s{000000}背包已满{8A0604}(%s/%s){000000},请先整理背包或扩充您的背包"),
--                    BagModel.items[BagType.eWarfareArms].name,
--                    #props,
--                    NetworkResData:getAllBagInfo()[BagType.eWarfareArms].Size)
--
--                return #props >= NetworkResData:getAllBagInfo()[BagType.eWarfareArms].Size, text
--            end,
--        },
--        [BagType.eWarfareSpirit] = {
--            module = ModuleSub.eBagProps,
--            -- 左边按钮文字,以及跳转场景的获取函数,右边按钮默认"扩充"
--            leftBtn = {
--                text = TR("整理"),
--                getScene = function()
--                    return require("Bag.BagScene").new{
--                        closeCallBack = params.switchType == 2 and params.callback or nil,
--                    }
--                end,
--            },
--            -- 检查背包是否已满的函数
--            checkFunc = function()
--                local unBattleWarfareSprite = {}
--                for i, v in pairs(NetworkResData:getWarfarespiritInfo(true)) do
--                    if not NetworkResData:getWarfarespiritSlot(v.Id) then
--                        table.insert(unBattleWarfareSprite, v)
--                    end
--                end
--
--                -- 显示提示时内容
--                local text = string.format(TR("您的{8A0604}%s{000000}背包已满{8A0604}(%s/%s){000000},请先整理背包或扩充您的背包"),
--                    BagModel.items[BagType.eWarfareSpirit].name,
--                    #unBattleWarfareSprite,
--                    NetworkResData:getAllBagInfo()[BagType.eWarfareSpirit].Size)
--
--                return #unBattleWarfareSprite >= NetworkResData:getAllBagInfo()[BagType.eWarfareSpirit].Size, text
--            end,
--        },
}

local fullBag = {id = {}, tip = {}}  -- 已满的背包

-- 检查背包是否已满，并且弹出提示
local function checkBagOnce()
fullBag = {id = {}, tip = {}}    -- 清空数据

-- 检查背包是否已满
for _, bagId in ipairs(params.checkBag) do
    if configHere[bagId] and configHere[bagId].checkFunc then
        local isFull, tip = configHere[bagId].checkFunc()
        if isFull then
            table.insert(fullBag.id, bagId)
            table.insert(fullBag.tip, tip)
        end
    end
end

-- 是否显示提示
if params.showTip and fullBag.id[1] then
    local bagId = fullBag.id[1]

    local function expantBag(target)
    local layer = require("Bag.BagExpandTipLayer").new{
    bagModelID = bagId,
    successCallback = function()
    ui.showFlashView { text = TR("扩展背包成功"), }
    local _ = params.expantCallback and params.expantCallback()
    return checkBagOnce()
end }

-- 显示扩充背包页面
if params.parent then
    params.parent:addChild(layer)
else
display.getRunningScene():addChild(layer, 256)
end

-- 移除背包已满提示
target:removeFromParent(true)
end

-- MessageBoxLayer 构造参数
local messageBoxParams = {
bgImage       = "c_43.png",
closeBtnImage = "c_15.png",
title         = TR("背包已满"),
content       = fullBag.tip[1],
}

-- 是否有 炼化/合成等方式
if  configHere[bagId].module and configHere[bagId].leftBtn.text and configHere[bagId].leftBtn.getScene then
    messageBoxParams.leftBtnTitle = configHere[bagId].leftBtn.text
    messageBoxParams.leftBtnCallback = function(target)
    local module = configHere[bagId].module
    if module and configHere[bagId].leftBtn.getScene then
        local isOpen, retInfo = NetworkResData:modulePlayerIsOpen(module)
        if not isOpen then
            return ui.showFlashView({text = retInfo.openMessage,})
        end

        -- 创建场景
        local scene = configHere[bagId].leftBtn.getScene()

        -- 切换场景
        if params.switchType == 2 and params.callback then
            cc.Director:getInstance():pushScene(scene)
            target:removeFromParent(true)
        else
        cc.Director:getInstance():replaceScene(scene)
    end
end
end

messageBoxParams.rightBtnTitle = TR("扩充")
messageBoxParams.rightBtnCallback = expantBag
else
messageBoxParams.leftBtnTitle = TR("扩充")
messageBoxParams.leftBtnCallback = expantBag

messageBoxParams.rightBtnTitle = TR("取消")
end

local messageBox = require("Common.MessageBoxLayer").new(messageBoxParams)
-- 显示背包已满提示
if params.parent then
    params.parent:addChild(messageBox)
else
display.getRunningScene():addChild(messageBox, 256)
end
end
end

checkBagOnce()

return table.nums(fullBag.id) == 0, fullBag.id
end

--检测字符串中是否含有数字，字母，如果含有则旋转给定角度
--[[
参数:
-- [params]:
{
labelParams..  -- 同ui.newLabel参数
angle = 0   --需要旋转的角度
}
--返回值
label -- 创建的label对象

]]
function createSymbolLabel(params)
    local label = ui.newLabel(params)
    --如果含有字符
    if params.text:find("%w") then
        label:setRotation(params.angle or 0)
    end
    return label
end

--- 根据modelId判断该武将是需要用default字体
--[[
--modelId:武将ID
-- ]]
function isNeedDefault(modelId)
    local modelList ={
    12010001,
    12010002,
    12010003,
    12010004,
    12010005,
    12010006,
    12010007,
    12010008,
    12012012,--阿吽

    15010039, --阿吽碎片
    }
    for i, v in pairs(modelList) do
        if modelId == v then
            return true
        end
    end

    return false
end


function colorLV2Text(colorLV)
    local colorlist = {
    [1] = {TR("白色"), "808080"},
    [2] = {TR("绿色"), "119911"},
    [3] = {TR("蓝色"), "446699"},
    [4] = {TR("紫色"), "CC33FF"},
    [5] = {TR("橙色"), "FF8800"},
    [6] = {TR("粉色"), "FF99FF"},
    [7] = {TR("红色"), "FF0033"},
    [8] = {TR("金色"),ColorList.gold},
    }

    local value = colorlist[colorLV]
    if value then
        return unpack(value)
    end
end

function getRandomSeasonImage()
    local img = {
    [1] = "c_72.png",
    [2] = "c_73.png",
    [3] = "c_74.png",
    [4] = "c_75.png",
    }
    return img[math.random(1, 4)]
end

--- 根据属性类型获取属性值用于显示的字符串
--[[
-- 参数
attrType: 属性的内容, 可以是 枚举 Fightattr 中的值，也可以是属性名称
attrValue: 属性值
needPlus: 是否需要正负符号，默认为true
-- 返回值
返回属性值用于显示的字符串
]]
function getAttrViewStr(attrType, attrValue, needPlus)
    if not attrType or not attrValue then
        return ""
    end
    local tempType
    if type(attrType) == "string" then
        if not Fightattr["e"..attrType] then
            return ""
        end
        tempType = math.floor(Fightattr["e"..attrType] / 100)
    else
    tempType = math.floor(attrType / 100)
end

if tempType == 2 then -- 二级属性
    local formatStr = (needPlus ~= false) and "%+d" or "%d"
    return string.format(formatStr, attrValue)
elseif tempType == 3 then -- 三级属性
local formatStr = (needPlus ~= false) and "%+d" or "%d"
return string.format(formatStr, attrValue)
elseif tempType == 4 then -- 四级属性
local typeName
if type(attrType) == "string" then
    typeName = attrType
else
for key, value in pairs(Fightattr) do
    if value == attrType then
        typeName = key
        break
    end
end
end
if ConfigFunc:fightAttrIsPercent(typeName) then
    local formatStr = (needPlus ~= false) and "%+d%%" or "%d%%"
    return string.format(formatStr, attrValue / 100)
else
local formatStr = (needPlus ~= false) and "%+d" or "%d"
return string.format(formatStr, attrValue)
end
end
end

---播放神器动画

function playShenqiAction()
    --播放特效
    local currScene = cc.Director:getInstance():getRunningScene()
    local tempSprite = cc.Sprite:create("sq_5.png")
    currScene:addChild(tempSprite)
    tempSprite:setPosition(cc.p(display.width * 0.5, display.height * 0.5))

    currScene:runAction(cc.Sequence:create(
    cc.CallFunc:create(function()
    ui.newEffect({
    parent = currScene,
    effectName = "effect_ui_shenqi",
    position = cc.p(display.width * 0.5, display.height * 0.5),
    loop = false,
    completeListener = function()
    tempSprite:setVisible(false)
end
})
end)))
end

--- 判断两个时间是否在同一天
function isAtSameDay(time1, time2)
    local oldTime = os.date("*t", time1 or 0)
    local newTime = os.date("*t", time2 or 0)

    return (oldTime.day == newTime.day) and (oldTime.month == newTime.month) and (oldTime.year == newTime.year)
end

-- 获取引导中需要的资源
function requestGetStepCountReward(guideId, eventId, callBack)
    if eventId == 164 -- 上阵装备 箭头指向“队伍”图标
        or eventId == 1641  -- 给予玩家武器
        or eventId == 176 -- 箭头指向大厅中的“挑战”模块
        or eventId == 1761 -- 给予玩家两个宝物碎片
        or eventId == 188 -- 箭头指向大厅中的“挑战”模块
        or eventId == 1881 -- 给予玩家两个宝物碎片
        or eventId == 208  -- 箭头指向大厅的转化模块
        or eventId == 2071 -- 给予玩家五个特殊将
        or eventId == 218 -- 箭头指向大厅的“修炼”模块
        or eventId == 2181 -- 给予玩家3个冥魄
        or eventId == 313  -- 妖灵引导->赠送一个妖灵

        or eventId == 274  -- 挂机引导开始前送体力丹
        or eventId == 1602 then -- 送钻石
        HttpRequest("Player","GetStepCountReward", {eventId}, function(response)
        if response and (response.Status == 0 or response.Status == -1136) then   -- -1136表示已经领取过了
            local tempOrdinal = GuideMng:getEventIdOrdinal(guideId, eventId)
            GuideMng:setGuideOrdinal(guideId, tempOrdinal + 1)
            callBack()
        end
    end)
else
callBack()
end
end

--- 判断卡槽是否开启
--[[
-- 参数
slotIndex: 卡槽Id（1、2、3....）
isMateIndex: 是否是小伙伴卡槽，默认为false
starId: 玩家点星次数，默认为玩家自己的点星次数
playerVip: 玩家的vip等级，用于判断小伙伴 9、10 卡槽是否开启，默认为玩家自己的vip等级
]]
function slotIsOpen(slotIndex, isMateIndex, starId, playerVip)
    local playerInfo = NetworkResData:getPlayerInfo()
    starId = starId or playerInfo and playerInfo.StarId or 0
    playerVip = playerVip or playerInfo and playerInfo.Vip or 0

    if isMateIndex then  -- 小伙伴卡槽
        if slotIndex > MAX_MATE_SLOT_COUNT_STAR then -- 需要Vip开启小伙伴卡槽
            local tempItem = VipSlotRelation.items[slotIndex]
            return tempItem and (playerVip >= tempItem.LV) or false
        else
        local tempItem = AttrtreeSlotRelation.items[slotIndex + 20]
        return tempItem and (starId >= tempItem.needAttrTreeID) or false
    end
else
local tempItem = AttrtreeSlotRelation.items[slotIndex + 10]
return tempItem and (starId >= tempItem.needAttrTreeID) or false
end
end

--- 获取玩家卡槽开启的数量, 如果是获取小伙伴开启数量，返回值不包含VIP等级开启的个数
--[[
-- 参数
isMateIndex: 是否是小伙伴卡槽，默认为false
starId: 玩家点星次数，默认为玩家自己的点星次数
]]
function getSlotOpenCount(isMateIndex, starId)
    local playerInfo = NetworkResData:getPlayerInfo()
    starId = starId or playerInfo and playerInfo.StarId or 0
    local openCount = 0
    if isMateIndex then  -- 小伙伴卡槽
        for slotIndex = 1, MAX_MATE_SLOT_COUNT_STAR - 1 do
            local tempItem = AttrtreeSlotRelation.items[slotIndex + 20]
            if tempItem.needAttrTreeID > starId then
                break
            end
            openCount = slotIndex
        end
    else
    for slotIndex = 1, MAX_HERO_SLOT_COUNT - 1 do
        local tempItem = AttrtreeSlotRelation.items[slotIndex + 10]
        if tempItem.needAttrTreeID > starId then
            break
        end
        openCount = slotIndex
    end
end
return openCount
end

--
function ShowRewardGoods(baseDropList)
    if not baseDropList then
        dump("BaseDropList is null.return")
        return
    end
    local layer = require("Common.ShowResourceLayer").new(baseDropList)
    display.getRunningScene():addChild(layer, 256)
end

-- 获取充值货币单位符号
function getCurrencyUnit()
    --    local tempPartnerID = IPlatform:getInstance():getConfigItem("PartnerID")
    --    if tempPartnerID == "1121" then -- 台湾黑桃
    --        return "NT$"
    --    else
    return " $"
    --    end
end

-- 关闭顶层页面
function closeTopLayer()
    require("Guide.GuideMng")
    -- 如果正在访问网络或正在做新手引导则不能退出或关闭上层页面
    if LoadingWait:haveWaitLayer() or GuideMng:haveGuide() then
        return
    end

    -- 检查layer上是否有关闭按钮
    local getLayerClosebtn
    getLayerClosebtn = function(node)
    if not node then
        return
    end
    if node.mCloseButton or node.mBbtnInfoList and node.mBbtnInfoList[1] then
        local tempBtn = node.mCloseButton or node.mBbtnInfoList[1].button
        return tempBtn
    else
    local childList = node:getChildren()
    local zOrder, orderOfArrival, closeBtn = 0, 0, nil
    for _, item in pairs(childList) do
        local tempRet = getLayerClosebtn(item)
        if tempRet then
            local tempOrder = item:getLocalZOrder()
            if tempOrder > zOrder then
                zOrder = tempOrder
                closeBtn = tempRet
                orderOfArrival = item:getOrderOfArrival()
            elseif tempOrder == zOrder then
            local tempArrival = item:getOrderOfArrival()
            if tempArrival >= orderOfArrival then
                orderOfArrival = tempArrival
                zOrder = tempOrder
                closeBtn = tempRet
            end
        end
    end
end
return closeBtn
end
end

local scene = cc.Director:getInstance():getRunningScene()
local closeBtn = getLayerClosebtn(scene)
if closeBtn then
    -- 返回上一级页面
    if closeBtn.mClickAction then
        closeBtn.mClickAction(closeBtn)
    end
else
--closeTopLayer()
-- 退出游戏提示
local messageBox = require("Common.MessageBoxLayer").new({
bgImage         = "c_43.png",
title           = TR("提示"),
leftBtnTitle  = TR("取消"),
rightBtnTitle = TR("確定"),
content = TR("殿下要忍痛離開【犬夜叉】嗎？"),
leftBtnCallback = function(target)
target:removeFromParent()
end,
rightBtnCallback = function(target)
--closeTopLayer()
cc.Director:getInstance():endToLua()
end,
})
scene:addChild(messageBox)
end
end

function parseJsonResponse(response)
    local ret = cjson.decode(response)
    if cc.Application:getInstance():getTargetPlatform() ~= cc.PLATFORM_OS_MAC then
        dump(ret, "Response")
    end
    return ret
end

function md5Content(k)
    k = md5Core.sum(k)
    return (string.gsub(k, ".", function (c)
    return string.format("%02x", string.byte(c))
end))
end

-- 计算代金券开始时间结束时间
function getMoneyChargeTime(data)
    local beginTime1 = data.GoodsVoucherConfig.UseStartTime
    local endTime1 = data.GoodsVoucherConfig.UseEndTime
    local beginTime2 = data.Crdate
    local endTime2  = (data.GoodsVoucherConfig.ValidTime ~= 0 and data.Crdate + data.GoodsVoucherConfig.ValidTime * 3600) or data.GoodsVoucherConfig.UseEndTime
    local beginTime = beginTime1 > beginTime2 and beginTime1 or beginTime2
    local endTime = endTime1 < endTime2 and endTime1 or endTime2
    --今天不可用时,并且没有开始时间,默认为第二天
    if data.GoodsVoucherConfig.UseIntraday == 0 then
        if beginTime == beginTime2 then
            local date = os.date("*t", beginTime)
            date.day = date.day + 1
            date.hour = 0
            date.min = 0
            date.sec = 0
            beginTime = os.time(date)
            if data.GoodsVoucherConfig.ValidTime ~= 0 then
                endTime = beginTime + data.GoodsVoucherConfig.ValidTime * 3600
            end
        end
    end
    return beginTime, endTime
end

-- 创建宠物技能图标,以及弹出技能介绍
--[[params
-- 必选
petModelId, 宠物ModelId
skillId,    宠物技能ID
isTouch,    是否可点击
-- 可选
needName,   是否需要显示技能名字
color,      名字颜色
size,       名字大小
font,       名字字体
scale,      缩放
touchCallback, 点击事件回调函数
moveCallback,  移动事件回调函数
isBattle,   是否出战,
isProtect,  是否为庇护,
desStr,     技能书的时候描述需要自己传
]]
function createPetSkillIcon( params )
    if not params or not params.skillId or not params.petModelId then
        return ui.newSprite("c_3.png")
    end

    local skillInfo = PetSkillModel.items[params.skillId]
    local skillSprite = ccui.ImageView:create(skillInfo.pic or "c_3.png")
    local spriteSize = skillSprite:getContentSize()

    if not params.scale then
        params.scale = 1
    end
    skillSprite:setScale(params.scale)

    if params.needName then
        local nameLabel = ui.newLabel({
        text = skillInfo.name,
        color = params.color or cc.c3b(226,0,204),
        font = params.font or _FONT_DEFAULT,
        size = params.size or 22,
        })
        nameLabel:setPosition(cc.p(spriteSize.width / 2,-20))
        skillSprite:addChild(nameLabel)
    end

    -- 默认点击事件
    local function defaultTouch( pSender,event )
    local skillInfoBgSprite = ui.newSprite("cw_30.png")
    skillInfoBgSprite:setVisible(false)
    skillInfoBgSprite:setAnchorPoint(cc.p(0,0.5))
    cc.Director:getInstance():getRunningScene():addChild(skillInfoBgSprite,300)

    local rotate = 0
    local worldPosition = skillSprite:getWorldPosition()
    local skillBgPosition = cc.p(worldPosition.x + spriteSize.width / 2,worldPosition.y)
    local skillBgSize = skillInfoBgSprite:getContentSize()
    local viewRect = cc.rect(0,0,1136,640)

    if viewRect.x + viewRect.width < skillBgPosition.x + skillBgSize.width then
        rotate = -180
        skillBgPosition.x = worldPosition.x - spriteSize.width / 2
        skillInfoBgSprite:setRotation(rotate)
    end

    skillInfoBgSprite:setPosition(skillBgPosition)
    skillInfoBgSprite:setOpacity(0)
    skillInfoBgSprite:setScale(0.2)
    skillInfoBgSprite:setVisible(true)
    skillInfoBgSprite:stopAllActions()

    local desStr = params.desStr or ""
    if string.len(desStr) <= 0 then
        if skillInfo.actOrPas == 4 then -- 被动
            local function formatStr( key,value,str,rare)
            if ConfigFunc:fightAttrIsPercent(key) then
                --buffID / 7 * 宠物稀有度
                return string.format(str,string.format("%d%%",math.ceil(rare * value / 7 / 100)))
            else
            return string.format(str,tostring(math.ceil(rare * value / 7)))
        end
    end

    local fightAttrInfo = AnalysisStrAttrList(skillInfo.buffID)
    for k,v in pairs(Fightattr) do
        if v == fightAttrInfo[1].fightattr then
            local petModelConfig = PetModel.items[params.petModelId]
            if params.isBattle then
                desStr = desStr.."{E200CC}"
            end
            desStr = desStr..formatStr(k,fightAttrInfo[1].value,skillInfo.desShe,petModelConfig.colorLV)
            if params.isProtect then
                desStr = desStr.."{E200CC}"
            else
            desStr = desStr..ColorList.black
        end
        desStr = desStr.."\n"..formatStr(k,fightAttrInfo[1].value,skillInfo.desAttack,petModelConfig.colorLV)
    end
end
else
desStr = ColorList.black..skillInfo.desShe
end
end

local skillInfoLabel = ui.newLabel({
text = desStr,
size = 20,
color = ColorList.ccBlack,
align = ui.TEXT_ALIGN_LEFT,
valign = ui.TEXT_VALIGN_CENTER,
dimensions = cc.size(242,200),
})
skillInfoLabel:setRotation(-rotate)
skillInfoLabel:setPosition(cc.p(165,skillBgSize.height / 2))
skillInfoBgSprite:addChild(skillInfoLabel)

local touchLayout = ccui.Layout:create()
touchLayout:setContentSize(cc.size(1136,640))
touchLayout:setTouchEnabled(true)
cc.Director:getInstance():getRunningScene():addChild(touchLayout,300)
touchLayout:addTouchEventListener(function ( pSender,event )
if event == ccui.TouchEventType.ended then
    skillInfoBgSprite:removeFromParent()
    touchLayout:removeFromParent()
end
end)

local actions = {
[1] = cc.FadeIn:create(0.1),
[2] = cc.DelayTime:create(3),
[3] = cc.FadeOut:create(0.1),
[4] = cc.CallFunc:create(function( ... )
skillInfoBgSprite:removeFromParent()
touchLayout:removeFromParent()
end),
}
skillInfoBgSprite:runAction(cc.Sequence:create(actions))
skillInfoBgSprite:runAction(cc.ScaleTo:create(0.15,1.0))
end

local isMoveAction = false
if params.isTouch then
    skillSprite:setTouchEnabled(true)
    skillSprite:addTouchEventListener(function ( pSender,event )
    local start = pSender:getTouchBeganPosition()
    if event == ccui.TouchEventType.began then
        if params.moveCallback then
            params.moveCallback(pSender,event)
        end
        isMoveAction = false
        pSender:setScale(1.1 * params.scale)
    elseif event == ccui.TouchEventType.moved then
    if params.moveCallback then
        params.moveCallback(pSender,event)
    end

    if pSender:getTouchMovePosition().x - start.x < pSender:getContentSize().width / 4 then
        isMoveAction = false
    else
    isMoveAction = true
end
elseif event == ccui.TouchEventType.canceled then
if params.moveCallback then
    params.moveCallback(pSender,event)
end

if pSender:getTouchMovePosition().x - start.x < pSender:getContentSize().width / 4 then
    defaultTouch(pSender,event)
end
pSender:setScale(1.0 * params.scale)
elseif event == ccui.TouchEventType.ended then
if params.touchCallback then
    params.touchCallback(pSender,event)
elseif not isMoveAction then
defaultTouch(pSender,event)
end

if params.moveCallback then
    params.moveCallback(pSender,event)
end
pSender:setScale(1.0 * params.scale)
end
end)
end
return skillSprite
end



--- 转化存储大小为带单位的显示字符串
--[[
-- 参数:
byte: 字节数

-- 返回:
str, {数字, 单位}
]]
function ByteToViewStr(bytes, si, carry)
    local function _convert_auto()
    local thresh = si and 1000 or 1024
    if math.abs(bytes) < thresh then
        return string.format("%s B", bytes), {bytes, 'B'}
    end
    local units = {'kB','MB','GB','TB','PB','EB','ZB','YB'}
    local u = 0;
    while (math.abs(bytes) >= thresh and u < #units) do
        bytes = bytes / thresh
        u = u + 1
    end
    return string.format("%.02f %s", bytes, units[u]), {bytes, units[u]}
end

local function _convert_2_carry(bytes, size, carry)
local units = {
['B'] = 0,
['kB'] = 1,
['MB'] = 2,
['GB'] = 4,
['TB'] = 5,
['PB'] = 5,
['EB'] = 6,
['ZB'] = 7,
['YB'] = 8}
local thresh = si and 1000 or 1024

local u = units[carry]
if not u then
    return
end

for i = 1, u do
    bytes = bytes / thresh
end
return string.format("%.02f %s", bytes, carry), {bytes, units[u]}
end

if not carry then
    return _convert_auto(bytes, si)
else
return _convert_2_carry(bytes, si, carry)
end
end


--创建延时执行函数
--[[
-- 参数：
node:       需要的参数，父节点
callback:   需要的参数，回调方法
delay:      需要的参数，延时时间
--]]
function performWithDelay(node, callback, delay)
    local delay = cc.DelayTime:create(delay)
    local sequence = cc.Sequence:create(delay, cc.CallFunc:create(callback))
    node:runAction(sequence)
    return sequence
end

-- vip 转化成svip 显示
function convertVipToSVip( vipLv )
    local isSvip = vipLv > 10
    local ret = isSvip and "svip" or "vip"
    return ret..tostring(isSvip and vipLv - 10 or vipLv)
end

function launchStepInfo(step, subStep, extInfo)
    if cc.Application:getInstance():getTargetPlatform() == cc.PLATFORM_OS_ANDROID then
        IPlatform:getInstance():stepInfo(step, subStep, extInfo)
    end
end
