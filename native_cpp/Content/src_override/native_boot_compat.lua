--[[
    native_boot_compat.lua
    Pure C++ Axmol 2.x -> Cocos2d-x 3.x Lua Compatibility & Backend Bridge
    for InuYasha Native Client (Windows .exe, Android .apk, iOS .ipa — NO WebView).

    Loaded by `Content/src_override/main.lua` BEFORE and AFTER `require("cocos.init")`
    so the original unmodified `public/src/*.lua` game codebase runs directly on
    Axmol 2.x C++ and connects cleanly to:
      https://inuyasha-web.huud09052009.workers.dev
      - SDK Login/Register: /api/sdk/*
      - Server List:        /api/serverlist (and /API/ServerList_Client.ashx)
      - Game RPC:           /api/rpc (and /client.aspx)
      - Realtime Chat WS:   wss://inuyasha-web.huud09052009.workers.dev/api/chat
      - GodDomain WS:       wss://inuyasha-web.huud09052009.workers.dev/api/goddomain
      - Differential OTA:   /public/app_manifest.json (handled in C++ OtaUpdater)
--]]

local M = {}

local DEFAULT_BACKEND_ORIGIN = "https://inuyasha-server.onrender.com"
local DEFAULT_FONT_FILE = "UTMCAFETA.ttf"
local DEFAULT_LOGIN_KEY = "1d7f0abf-7822-4c68-a18a-48522680cfdf"

M.BACKEND_ORIGIN = DEFAULT_BACKEND_ORIGIN
M.DEFAULT_FONT = DEFAULT_FONT_FILE

-- ============================================================================
-- 1. Logging & Lua 5.1 / LuaJIT / 5.3+ Runtime Safety Helpers
-- ============================================================================

local function safeLog(...)
    local parts = {}
    local n = select("#", ...)
    for i = 1, n do
        parts[i] = tostring(select(i, ...))
    end
    local line = "[InuNativeCompat] " .. table.concat(parts, " ")
    if type(_G.release_print) == "function" then
        pcall(_G.release_print, line)
    elseif type(_G.print) == "function" then
        pcall(_G.print, line)
    end
end

local function installLuaRuntimeShims()
    if not _G.unpack and table.unpack then
        _G.unpack = table.unpack
    end
    if not _G.loadstring and _G.load then
        _G.loadstring = _G.load
    end
    -- Lua 5.1 `module()` polyfill (removed in Lua 5.2+/5.4, still used by cocos/cocos2d/json.lua)
    if type(_G.module) ~= "function" then
        _G.module = function(modname, ...)
            local M = package.loaded[modname]
            if type(M) ~= "table" then
                M = {}
                local cur = _G
                for part in tostring(modname):gmatch("[^%.]+") do
                    if type(cur[part]) ~= "table" then cur[part] = {} end
                    cur = cur[part]
                end
                M = cur
                package.loaded[modname] = M
            end
            M._NAME = modname
            M._M = M
            M._PACKAGE = tostring(modname):match("^(.*%.)[^%.]+$") or ""
            for i = 1, select("#", ...) do
                local opt = select(i, ...)
                if type(opt) == "function" then
                    pcall(opt, M)
                end
            end
            if type(_G.setfenv) == "function" then
                pcall(_G.setfenv, 2, M)
            end
            return M
        end
    end
    if not table.maxn then
        table.maxn = function(t)
            local m = 0
            for k in pairs(t) do
                if type(k) == "number" and k > m then
                    m = k
                end
            end
            return m
        end
    end
    if not table.max then
        table.max = table.maxn
    end
    if not table.getn then
        table.getn = function(t)
            return #t
        end
    end

    _G.NULL = _G.NULL or {}
    _G.__INU_NATIVE_CPP__ = true
    _G.__INU_API_BASE__ = DEFAULT_BACKEND_ORIGIN

    if type(_G.__host_log) ~= "function" then
        _G.__host_log = function(...)
            safeLog(...)
        end
    end
    if type(_G.__host_now_ms) ~= "function" then
        _G.__host_now_ms = function()
            return os.clock() * 1000.0
        end
    end
    -- Native client does not need Web chunk streaming (all raw .lua files are local)
    if type(_G.__host_start_lua_chunks) ~= "function" then
        _G.__host_start_lua_chunks = function() end
    end
    if type(_G.__host_get_lua_chunk_progress) ~= "function" then
        _G.__host_get_lua_chunk_progress = function()
            return 1, 1, true, nil
        end
    end
    -- No-op PWA install trigger on native builds (prevents errors if ever called)
    if type(_G.__host_trigger_pwa_install) ~= "function" then
        _G.__host_trigger_pwa_install = function() end
    end

    _G.launchStepInfo = _G.launchStepInfo or function(step, subStep, ext)
        if _G.IPlatform and type(_G.IPlatform.getInstance) == "function" then
            local ok, inst = pcall(_G.IPlatform.getInstance, _G.IPlatform)
            if ok and inst and type(inst.stepInfo) == "function" then
                pcall(inst.stepInfo, inst, tostring(step or ""), tostring(subStep or ""), tostring(ext or ""))
            end
        end
    end

    _G.Random = _G.Random or function(minVal, maxVal)
        if minVal and maxVal then
            return math.random(minVal, maxVal)
        end
        return math.random(100000, 999999)
    end

    _G.ByteToViewStr = _G.ByteToViewStr or function(bytes)
        local n = tonumber(bytes) or 0
        if n >= 1048576 then
            return string.format("%.2f MB", n / 1048576)
        elseif n >= 1024 then
            return string.format("%.1f KB", n / 1024)
        end
        return string.format("%d B", math.floor(n))
    end
end

-- ============================================================================
-- 2. Pure-Lua Base64 + RFC 1321 MD5 + RFC 8259 JSON Fallback
--    (Guarantees AccountManage, MD5.lua, HttpClient, LocalData work even if
--     C++ md5Core / cjson / CommunicationDataEncodeClass are not pre-bound.)
-- ============================================================================

local B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
local B64_INV = {}
for i = 1, #B64_CHARS do
    B64_INV[string.byte(B64_CHARS, i)] = i - 1
end

local function base64Encode(data)
    data = tostring(data or "")
    local out = {}
    local len = #data
    local idx = 1
    while idx <= len do
        local a = string.byte(data, idx) or 0
        local b = string.byte(data, idx + 1)
        local c = string.byte(data, idx + 2)
        local n = a * 65536 + (b or 0) * 256 + (c or 0)
        local c1 = math.floor(n / 262144) % 64
        local c2 = math.floor(n / 4096) % 64
        local c3 = math.floor(n / 64) % 64
        local c4 = n % 64
        out[#out + 1] = string.sub(B64_CHARS, c1 + 1, c1 + 1)
        out[#out + 1] = string.sub(B64_CHARS, c2 + 1, c2 + 1)
        out[#out + 1] = b and string.sub(B64_CHARS, c3 + 1, c3 + 1) or "="
        out[#out + 1] = c and string.sub(B64_CHARS, c4 + 1, c4 + 1) or "="
        idx = idx + 3
    end
    return table.concat(out)
end

local function base64Decode(str)
    str = tostring(str or ""):gsub("%s+", "")
    local out = {}
    local len = #str
    local i = 1
    while i <= len do
        local b1 = B64_INV[string.byte(str, i)]
        local b2 = B64_INV[string.byte(str, i + 1)]
        local b3 = B64_INV[string.byte(str, i + 2)]
        local b4 = B64_INV[string.byte(str, i + 3)]
        if b1 and b2 then
            local n = b1 * 262144 + b2 * 4096 + (b3 or 0) * 64 + (b4 or 0)
            out[#out + 1] = string.char(math.floor(n / 65536) % 256)
            if b3 then
                out[#out + 1] = string.char(math.floor(n / 256) % 256)
            end
            if b4 then
                out[#out + 1] = string.char(n % 256)
            end
        end
        i = i + 4
    end
    return table.concat(out)
end

local function looksLikePlainJson(str)
    if type(str) ~= "string" then
        return false
    end
    local trimmed = str:match("^%s*(.-)%s*$") or ""
    if #trimmed < 2 then
        return false
    end
    local first = string.sub(trimmed, 1, 1)
    local last = string.sub(trimmed, -1)
    return (first == "{" and last == "}") or (first == "[" and last == "]")
end

-- Pure-Lua 32-bit bitwise helpers (works identically on LuaJIT 2.1, Lua 5.1, 5.3, 5.4)
local bitlib = _G.bit or _G.bit32
local band, bor, bxor, bnot, lrotate
if bitlib and bitlib.band and bitlib.bor and bitlib.bxor and bitlib.bnot and (bitlib.rol or bitlib.lrotate) then
    local _band, _bor, _bxor, _bnot = bitlib.band, bitlib.bor, bitlib.bxor, bitlib.bnot
    local _rol = bitlib.rol or bitlib.lrotate
    band = function(a, b) return _band(a, b) % 4294967296 end
    bor = function(a, b) return _bor(a, b) % 4294967296 end
    bxor = function(a, b) return _bxor(a, b) % 4294967296 end
    bnot = function(a) return _bnot(a) % 4294967296 end
    lrotate = function(x, n) return _rol(x, n) % 4294967296 end
else
    local function bitop(a, b, fn)
        local res, p = 0, 1
        a = a % 4294967296
        b = b % 4294967296
        for _ = 1, 32 do
            local aa, bb = a % 2, b % 2
            if fn(aa, bb) then res = res + p end
            a = (a - aa) / 2
            b = (b - bb) / 2
            p = p * 2
        end
        return res
    end
    band = function(a, b) return bitop(a, b, function(x, y) return x == 1 and y == 1 end) end
    bor = function(a, b) return bitop(a, b, function(x, y) return x == 1 or y == 1 end) end
    bxor = function(a, b) return bitop(a, b, function(x, y) return x ~= y end) end
    bnot = function(a) return 4294967295 - (a % 4294967296) end
    lrotate = function(x, n)
        x = x % 4294967296
        local p = 2 ^ n
        local hi = math.floor(x / (2 ^ (32 - n)))
        return (x * p) % 4294967296 + hi
    end
end

local MD5_K = {
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
}
local MD5_S = {
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
}

local function le32(n)
    local b1 = n % 256
    local b2 = math.floor(n / 256) % 256
    local b3 = math.floor(n / 65536) % 256
    local b4 = math.floor(n / 16777216) % 256
    return string.char(b1, b2, b3, b4)
end

local function pureMd5Raw(msg)
    msg = tostring(msg or "")
    local msgLen = #msg
    local bitLenLo = (msgLen * 8) % 4294967296
    local bitLenHi = math.floor((msgLen * 8) / 4294967296)
    local padLen = (56 - ((msgLen + 1) % 64)) % 64
    msg = msg .. "\128" .. string.rep("\0", padLen) .. le32(bitLenLo) .. le32(bitLenHi)

    local a0, b0, c0, d0 = 0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476
    local M32 = {}
    for offset = 1, #msg, 64 do
        for j = 0, 15 do
            local p = offset + j * 4
            local c1, c2, c3, c4 = string.byte(msg, p, p + 3)
            M32[j] = c1 + c2 * 256 + c3 * 65536 + c4 * 16777216
        end
        local A, B, C, D = a0, b0, c0, d0
        for i = 0, 63 do
            local F, g
            if i < 16 then
                F = bor(band(B, C), band(bnot(B), D))
                g = i
            elseif i < 32 then
                F = bor(band(D, B), band(bnot(D), C))
                g = (5 * i + 1) % 16
            elseif i < 48 then
                F = bxor(bxor(B, C), D)
                g = (3 * i + 5) % 16
            else
                F = bxor(C, bor(B, bnot(D)))
                g = (7 * i) % 16
            end
            local tmp = (A + F + MD5_K[i + 1] + M32[g]) % 4294967296
            A = D
            D = C
            C = B
            B = (B + lrotate(tmp, MD5_S[i + 1])) % 4294967296
        end
        a0 = (a0 + A) % 4294967296
        b0 = (b0 + B) % 4294967296
        c0 = (c0 + C) % 4294967296
        d0 = (d0 + D) % 4294967296
    end
    return le32(a0) .. le32(b0) .. le32(c0) .. le32(d0)
end

local function pureMd5Hex(msg)
    local raw = pureMd5Raw(msg)
    return (string.gsub(raw, ".", function(ch)
        return string.format("%02x", string.byte(ch))
    end))
end

local function installCryptoAndJsonShims()
    -- md5Core preload so `require("Common.MD5")` works even without native md5Core C lib
    if not package.loaded["md5Core"] and not package.preload["md5Core"] then
        package.preload["md5Core"] = function()
            if type(_G.md5Core) == "table" and type(_G.md5Core.sum) == "function" then
                return _G.md5Core
            end
            return {
                sum = pureMd5Raw,
                sumhexa = pureMd5Hex,
            }
        end
    end
    if type(_G.md5Core) ~= "table" then
        _G.md5Core = {
            sum = pureMd5Raw,
            sumhexa = pureMd5Hex,
        }
    end

    -- CommunicationDataEncodeClass:
    -- CRITICAL: Cloudflare Workers `/api/sdk/*` returns PLAIN JSON (not Base64).
    -- Wrap DecryptDataWithBase64 so plain JSON passes through untouched while
    -- Base64 payloads (e.g., legacy encrypted LocalData) still decode cleanly.
    if type(_G.CommunicationDataEncodeClass) ~= "table" then
        local Enc = {}
        Enc.__index = Enc
        function Enc:new()
            return setmetatable({ _key = "" }, self)
        end
        function Enc:new_local()
            return self:new()
        end
        function Enc:SetKey(key)
            self._key = tostring(key or "")
        end
        function Enc:EncryptDataAndBase64(str, len)
            local s = tostring(str or "")
            if len and len > 0 and len < #s then
                s = string.sub(s, 1, len)
            end
            return base64Encode(s)
        end
        function Enc:DecryptDataWithBase64(str)
            local s = tostring(str or "")
            if looksLikePlainJson(s) then
                return s
            end
            local decoded = base64Decode(s)
            if decoded and #decoded > 0 then
                return decoded
            end
            return s
        end
        _G.CommunicationDataEncodeClass = Enc
    else
        local Enc = _G.CommunicationDataEncodeClass
        if not Enc.new_local and Enc.new then
            Enc.new_local = Enc.new
        end
        if type(Enc.DecryptDataWithBase64) == "function" and not Enc.__inuPlainJsonWrapped then
            local origDecrypt = Enc.DecryptDataWithBase64
            Enc.DecryptDataWithBase64 = function(self, str, ...)
                if looksLikePlainJson(str) then
                    return str
                end
                local ok, out = pcall(origDecrypt, self, str, ...)
                if ok and type(out) == "string" and #out > 0 then
                    return out
                end
                return base64Decode(str)
            end
            Enc.__inuPlainJsonWrapped = true
        end
    end

    -- Pure-Lua RFC 8259 UTF-8 JSON codec fallback (handles \uXXXX Vietnamese + \/ escapes)
    local function encodeUtf8(cp)
        if cp <= 0x7F then
            return string.char(cp)
        elseif cp <= 0x7FF then
            return string.char(0xC0 + math.floor(cp / 64), 0x80 + (cp % 64))
        elseif cp <= 0xFFFF then
            return string.char(
                0xE0 + math.floor(cp / 4096),
                0x80 + (math.floor(cp / 64) % 64),
                0x80 + (cp % 64)
            )
        else
            return string.char(
                0xF0 + math.floor(cp / 262144),
                0x80 + (math.floor(cp / 4096) % 64),
                0x80 + (math.floor(cp / 64) % 64),
                0x80 + (cp % 64)
            )
        end
    end

    local function jsonEscapeStr(s)
        return '"' .. s:gsub('[%z\1-\31\\"]', function(ch)
            local map = {
                ['\\'] = '\\\\',
                ['"']  = '\\"',
                ['\b'] = '\\b',
                ['\f'] = '\\f',
                ['\n'] = '\\n',
                ['\r'] = '\\r',
                ['\t'] = '\\t',
            }
            return map[ch] or string.format("\\u%04x", string.byte(ch))
        end) .. '"'
    end

    local function jsonEncode(val, seen)
        local t = type(val)
        if val == nil then
            return "null"
        elseif t == "boolean" then
            return val and "true" or "false"
        elseif t == "number" then
            if val ~= val or val == math.huge or val == -math.huge then
                return "0"
            end
            return tostring(val)
        elseif t == "string" then
            return jsonEscapeStr(val)
        elseif t == "table" then
            seen = seen or {}
            if seen[val] then
                return "null"
            end
            seen[val] = true
            local maxIdx, count = 0, 0
            local isArr = true
            for k in pairs(val) do
                count = count + 1
                if type(k) == "number" and k >= 1 and math.floor(k) == k then
                    if k > maxIdx then maxIdx = k end
                else
                    isArr = false
                end
            end
            local res
            if isArr and count > 0 and maxIdx == count then
                local parts = {}
                for i = 1, maxIdx do
                    parts[i] = jsonEncode(val[i], seen)
                end
                res = "[" .. table.concat(parts, ",") .. "]"
            elseif count == 0 then
                res = "[]"
            else
                local parts = {}
                for k, v in pairs(val) do
                    local vt = type(v)
                    if vt ~= "function" and vt ~= "userdata" and vt ~= "thread" then
                        parts[#parts + 1] = jsonEscapeStr(tostring(k)) .. ":" .. jsonEncode(v, seen)
                    end
                end
                res = "{" .. table.concat(parts, ",") .. "}"
            end
            seen[val] = nil
            return res
        end
        return "null"
    end

    local function jsonDecode(str)
        if type(str) ~= "string" then
            return nil
        end
        local len = #str
        local pos = 1
        local function skipWs()
            while pos <= len do
                local b = string.byte(str, pos)
                if b == 32 or b == 9 or b == 10 or b == 13 then
                    pos = pos + 1
                else
                    break
                end
            end
        end
        local parseValue
        local function parseString()
            pos = pos + 1 -- skip opening "
            local out = {}
            while pos <= len do
                local b = string.byte(str, pos)
                if b == 34 then -- "
                    pos = pos + 1
                    return table.concat(out)
                elseif b == 92 then -- \
                    pos = pos + 1
                    local esc = string.sub(str, pos, pos)
                    if esc == '"' or esc == "\\" or esc == "/" then
                        out[#out + 1] = esc
                        pos = pos + 1
                    elseif esc == "b" then out[#out + 1] = "\b"; pos = pos + 1
                    elseif esc == "f" then out[#out + 1] = "\f"; pos = pos + 1
                    elseif esc == "n" then out[#out + 1] = "\n"; pos = pos + 1
                    elseif esc == "r" then out[#out + 1] = "\r"; pos = pos + 1
                    elseif esc == "t" then out[#out + 1] = "\t"; pos = pos + 1
                    elseif esc == "u" then
                        local hex = string.sub(str, pos + 1, pos + 4)
                        local cp = tonumber(hex, 16) or 0
                        pos = pos + 5
                        if cp >= 0xD800 and cp <= 0xDBFF and string.sub(str, pos, pos + 1) == "\\u" then
                            local hex2 = string.sub(str, pos + 2, pos + 5)
                            local cp2 = tonumber(hex2, 16)
                            if cp2 and cp2 >= 0xDC00 and cp2 <= 0xDFFF then
                                cp = 0x10000 + (cp - 0xD800) * 1024 + (cp2 - 0xDC00)
                                pos = pos + 6
                            end
                        end
                        out[#out + 1] = encodeUtf8(cp)
                    else
                        out[#out + 1] = esc
                        pos = pos + 1
                    end
                else
                    local nextSpecial = str:find('["\\]', pos)
                    if not nextSpecial then
                        out[#out + 1] = string.sub(str, pos)
                        pos = len + 1
                        break
                    else
                        out[#out + 1] = string.sub(str, pos, nextSpecial - 1)
                        pos = nextSpecial
                    end
                end
            end
            return table.concat(out)
        end
        local function parseArray()
            pos = pos + 1
            local arr = {}
            skipWs()
            if string.byte(str, pos) == 93 then -- ]
                pos = pos + 1
                return arr
            end
            while pos <= len do
                skipWs()
                arr[#arr + 1] = parseValue()
                skipWs()
                local b = string.byte(str, pos)
                if b == 44 then -- ,
                    pos = pos + 1
                elseif b == 93 then -- ]
                    pos = pos + 1
                    return arr
                else
                    break
                end
            end
            return arr
        end
        local function parseObject()
            pos = pos + 1
            local obj = {}
            skipWs()
            if string.byte(str, pos) == 125 then -- }
                pos = pos + 1
                return obj
            end
            while pos <= len do
                skipWs()
                if string.byte(str, pos) ~= 34 then
                    break
                end
                local key = parseString()
                skipWs()
                if string.byte(str, pos) == 58 then -- :
                    pos = pos + 1
                end
                skipWs()
                obj[key] = parseValue()
                skipWs()
                local b = string.byte(str, pos)
                if b == 44 then -- ,
                    pos = pos + 1
                elseif b == 125 then -- }
                    pos = pos + 1
                    return obj
                else
                    break
                end
            end
            return obj
        end
        parseValue = function()
            skipWs()
            local b = string.byte(str, pos)
            if not b then return nil end
            if b == 34 then return parseString()
            elseif b == 123 then return parseObject()
            elseif b == 91 then return parseArray()
            elseif string.sub(str, pos, pos + 3) == "true" then pos = pos + 4; return true
            elseif string.sub(str, pos, pos + 4) == "false" then pos = pos + 5; return false
            elseif string.sub(str, pos, pos + 3) == "null" then pos = pos + 4; return nil
            else
                local numStr = str:match("^-?%d+%.?%d*[eE]?[+-]?%d*", pos)
                if numStr and #numStr > 0 then
                    pos = pos + #numStr
                    return tonumber(numStr)
                end
                pos = pos + 1
                return nil
            end
        end
        skipWs()
        if pos > len then return nil end
        return parseValue()
    end

    -- Prefer native lua-cjson if compiled into Axmol; otherwise install UTF-8 fallback
    local okCjson, nativeCjson = pcall(require, "cjson")
    if okCjson and type(nativeCjson) == "table" and type(nativeCjson.decode) == "function" then
        _G.cjson = nativeCjson
    else
        local fallbackCjson = {
            encode = jsonEncode,
            decode = jsonDecode,
            null = nil,
        }
        _G.cjson = _G.cjson or fallbackCjson
        package.loaded["cjson"] = _G.cjson
    end

    M._jsonEncode = _G.cjson.encode or jsonEncode
    M._jsonDecode = _G.cjson.decode or jsonDecode
end

-- ============================================================================
-- 3. Axmol 2.x -> Cocos2d-x 3.x Namespace Aliases (`ax.*` -> `cc.*`/`ccui.*`)
-- ============================================================================

local function mirrorNamespace(srcTbl, dstTbl)
    if type(srcTbl) ~= "table" then
        return dstTbl
    end
    dstTbl = dstTbl or {}
    for k, v in pairs(srcTbl) do
        if dstTbl[k] == nil then
            dstTbl[k] = v
        end
    end
    -- Also attach __index fallback so dynamically added ax.* keys resolve through cc.*
    local mt = getmetatable(dstTbl)
    if not mt then
        setmetatable(dstTbl, { __index = srcTbl })
    end
    return dstTbl
end

local function installAxmolAliases()
    _G.cc = _G.cc or {}
    _G.ccui = _G.ccui or {}
    _G.ccext = _G.ccext or {}
    _G.sp = _G.sp or {}

    if type(_G.ax) == "table" then
        mirrorNamespace(_G.ax, _G.cc)
        if type(_G.ax.ui) == "table" then
            mirrorNamespace(_G.ax.ui, _G.ccui)
        end
        if type(_G.ax.ext) == "table" then
            mirrorNamespace(_G.ax.ext, _G.ccext)
            mirrorNamespace(_G.ax.ext, _G.cc)
        end
    end
    if type(_G.axui) == "table" then
        mirrorNamespace(_G.axui, _G.ccui)
    end
    if type(_G.axext) == "table" then
        mirrorNamespace(_G.axext, _G.ccext)
        mirrorNamespace(_G.axext, _G.cc)
    end

    -- Common class aliases between Cocos2d-x 3.x and Axmol 2.x
    if _G.ccui.Scale9Sprite and not _G.cc.Scale9Sprite then
        _G.cc.Scale9Sprite = _G.ccui.Scale9Sprite
    end
    if _G.ccui.EditBox and not _G.cc.EditBox then
        _G.cc.EditBox = _G.ccui.EditBox
    end
    if _G.cc.Application and not _G.CCApplication then
        _G.CCApplication = _G.cc.Application
    end
    if _G.cc.Director and not _G.CCDirector then
        _G.CCDirector = _G.cc.Director
    end

    -- Platform enum fallbacks (used by game.lua, HttpClient.lua, CommonFunc.lua)
    _G.cc.PLATFORM_OS_WINDOWS    = _G.cc.PLATFORM_OS_WINDOWS    or 0
    _G.cc.PLATFORM_OS_LINUX      = _G.cc.PLATFORM_OS_LINUX      or 1
    _G.cc.PLATFORM_OS_MAC        = _G.cc.PLATFORM_OS_MAC        or 2
    _G.cc.PLATFORM_OS_ANDROID    = _G.cc.PLATFORM_OS_ANDROID    or 3
    _G.cc.PLATFORM_OS_IPHONE     = _G.cc.PLATFORM_OS_IPHONE     or 4
    _G.cc.PLATFORM_OS_IPAD       = _G.cc.PLATFORM_OS_IPAD       or 5
    _G.cc.PLATFORM_OS_BLACKBERRY = _G.cc.PLATFORM_OS_BLACKBERRY or 6

    _G.kTargetWindows = _G.kTargetWindows or _G.cc.PLATFORM_OS_WINDOWS
    _G.kTargetLinux   = _G.kTargetLinux   or _G.cc.PLATFORM_OS_LINUX
    _G.kTargetMacOS   = _G.kTargetMacOS   or _G.cc.PLATFORM_OS_MAC
    _G.kTargetAndroid = _G.kTargetAndroid or _G.cc.PLATFORM_OS_ANDROID
    _G.kTargetIphone  = _G.kTargetIphone  or _G.cc.PLATFORM_OS_IPHONE
    _G.kTargetIpad    = _G.kTargetIpad    or _G.cc.PLATFORM_OS_IPAD

    -- Pixel format enum constants (StartGameScene.lua & Display.lua)
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_RGB_A8888 = _G.cc.TEXTURE2_D_PIXEL_FORMAT_RGB_A8888 or 2
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_RG_B888   = _G.cc.TEXTURE2_D_PIXEL_FORMAT_RG_B888   or 3
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_RG_B565   = _G.cc.TEXTURE2_D_PIXEL_FORMAT_RG_B565   or 4
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_A8        = _G.cc.TEXTURE2_D_PIXEL_FORMAT_A8        or 5
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_I8        = _G.cc.TEXTURE2_D_PIXEL_FORMAT_I8        or 6
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_A_I88     = _G.cc.TEXTURE2_D_PIXEL_FORMAT_A_I88     or 7
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_RGB_A4444 = _G.cc.TEXTURE2_D_PIXEL_FORMAT_RGB_A4444 or 8
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_RGB5_A1   = _G.cc.TEXTURE2_D_PIXEL_FORMAT_RGB5_A1   or 9
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_PVRTC4    = _G.cc.TEXTURE2_D_PIXEL_FORMAT_PVRTC4    or 10
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_PVRTC2    = _G.cc.TEXTURE2_D_PIXEL_FORMAT_PVRTC2    or 11
    _G.cc.TEXTURE2_D_PIXEL_FORMAT_DEFAULT   = _G.cc.TEXTURE2_D_PIXEL_FORMAT_DEFAULT   or 2

    -- cc.Texture2D:setDefaultAlphaPixelFormat & TextureCache:reloadTexture safety
    if _G.cc.Texture2D and type(_G.cc.Texture2D.setDefaultAlphaPixelFormat) ~= "function" then
        _G.cc.Texture2D.setDefaultAlphaPixelFormat = function() end
    end
    if _G.cc.TextureCache and type(_G.cc.TextureCache.reloadTexture) ~= "function" then
        _G.cc.TextureCache.reloadTexture = function(self, filename)
            if type(self.addImage) == "function" then
                local ok, tex = pcall(self.addImage, self, filename)
                return ok and tex ~= nil
            end
            return false
        end
    end

    -- tolua.type normalization: Axmol returns "ax.*" / "axui.*", game checks "cc.*" / "ccui.*"
    if type(_G.tolua) == "table" and type(_G.tolua.type) == "function" and not _G.tolua.__inuTypeWrapped then
        local origToluaType = _G.tolua.type
        _G.tolua.type = function(obj)
            local t = origToluaType(obj)
            if type(t) == "string" then
                if string.sub(t, 1, 5) == "axui." then
                    return "ccui." .. string.sub(t, 6)
                elseif string.sub(t, 1, 3) == "ax." then
                    return "cc." .. string.sub(t, 4)
                elseif string.sub(t, 1, 6) == "axext." then
                    return "cc." .. string.sub(t, 7)
                end
            end
            return t
        end
        _G.tolua.__inuTypeWrapped = true
    elseif type(_G.tolua) ~= "table" then
        _G.tolua = {
            isnull = function(obj) return obj == nil end,
            type = function(obj) return type(obj) end,
            getpeer = function(obj) return type(obj) == "table" and obj.__peer or nil end,
            setpeer = function(obj, peer)
                if type(obj) == "table" then obj.__peer = peer end
            end,
            cast = function(obj) return obj end,
        }
    end

    -- Spine 2.1.27 constants & cache stubs (preserve C++ registerSpine21Lua if already bound)
    _G.sp.EventType = _G.sp.EventType or {
        ANIMATION_START    = 0,
        ANIMATION_END      = 1,
        ANIMATION_COMPLETE = 2,
        ANIMATION_EVENT    = 3,
    }
    _G.SkeletonFileType = _G.SkeletonFileType or {
        SP_FILETYPE_JSON             = 1,
        SP_FILETYPE_BINARY           = 2,
        SP_FILETYPE_JSON_ASYN        = 3,
        SP_FILETYPE_BINARY_ASYN      = 4,
        SP_FILETYPE_BINARY_SINGlETON = 5,
    }
    _G.skeletonCache_insert = _G.skeletonCache_insert or function() return true end
    _G.skeletonCache_delete = _G.skeletonCache_delete or function() end
    _G.skeletonCache_clear  = _G.skeletonCache_clear  or function() end
end

-- ============================================================================
-- 4. OpenGL ES 2.0 `gl` Stub + `cc.GLProgram` / `cc.GLProgramCache` Greyscale Compat
--    (Axmol 2.x uses RHI Metal/GL/D3D11 and removed cc.GLProgram & global `gl`.)
-- ============================================================================

local function installGlAndShaderCompat()
    -- Seed `gl` BEFORE `cocos.init` so `DeprecatedCocos2dEnum.lua` and `Ctrl.lua` never crash
    _G.gl = _G.gl or {}
    local glDefaults = {
        ZERO = 0,
        ONE = 1,
        SRC_COLOR = 0x0300,
        ONE_MINUS_SRC_COLOR = 0x0301,
        SRC_ALPHA = 0x0302,
        ONE_MINUS_SRC_ALPHA = 0x0303,
        DST_ALPHA = 0x0304,
        ONE_MINUS_DST_ALPHA = 0x0305,
        DST_COLOR = 0x0306,
        ONE_MINUS_DST_COLOR = 0x0307,
        CONSTANT_ALPHA = 0x8003,
        BLEND_SRC_ALPHA = 0x80CB,
        RENDERBUFFER_INTERNAL_FORMAT = 0x8D44,
        LINE_WIDTH = 0x0B21,
        GREEN_BITS = 0x0D53,
        STENCIL_REF = 0x0B97,
        FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE = 0x8CD0,
        CCW = 0x0901,
        MAX_TEXTURE_IMAGE_UNITS = 0x8872,
        BACK = 0x0405,
        ACTIVE_ATTRIBUTES = 0x8B89,
        TEXTURE_CUBE_MAP_POSITIVE_X = 0x8515,
        STENCIL_BACK_VALUE_MASK = 0x8CA4,
        TEXTURE_CUBE_MAP_POSITIVE_Z = 0x8519,
    }
    for k, v in pairs(glDefaults) do
        if _G.gl[k] == nil then
            _G.gl[k] = v
        end
    end
    if type(_G.gl.getError) ~= "function" then
        _G.gl.getError = function() return 0 end
    end

    -- Build cc.GLProgram & cc.GLProgramCache compat layer backed by Axmol ProgramManager
    if not _G.cc.GLProgram then
        local GLProgram = {}
        GLProgram.__index = GLProgram

        local function inferShaderMode(nameOrFrag)
            local s = string.lower(tostring(nameOrFrag or ""))
            if s:find("gray", 1, true) or s:find("grey", 1, true) or s:find("0.299", 1, true) then
                return "gray"
            elseif s:find("black", 1, true) or s:find("vec4(0.0, 0.0, 0.0", 1, true) then
                return "black"
            end
            return "normal"
        end

        function GLProgram:createWithByteArrays(vertSrc, fragSrc)
            return setmetatable({
                _vert = vertSrc,
                _frag = fragSrc,
                _mode = inferShaderMode(fragSrc),
                _name = "",
            }, GLProgram)
        end

        function GLProgram:createWithFilenames(vertFile, fragFile)
            return setmetatable({
                _vertFile = vertFile,
                _fragFile = fragFile,
                _mode = inferShaderMode(fragFile or vertFile),
                _name = tostring(fragFile or ""),
            }, GLProgram)
        end

        function GLProgram:bindAttribLocation() end
        function GLProgram:link() return true end
        function GLProgram:updateUniforms() end
        function GLProgram:use() end
        function GLProgram:retain() end
        function GLProgram:release() end

        _G.cc.GLProgram = GLProgram
    end

    if not _G.cc.GLProgramCache then
        local cacheStore = {
            ShaderPositionTextureColor_noMVP = setmetatable({ _mode = "normal", _name = "ShaderPositionTextureColor_noMVP" }, _G.cc.GLProgram),
            ShaderPositionTextureColor       = setmetatable({ _mode = "normal", _name = "ShaderPositionTextureColor" }, _G.cc.GLProgram),
        }
        local cacheInst = {}
        function cacheInst:getGLProgram(name)
            return cacheStore[name]
        end
        function cacheInst:addGLProgram(program, name)
            if type(program) == "table" and name then
                program._name = name
                local lower = string.lower(tostring(name))
                if lower:find("gray", 1, true) or lower:find("grey", 1, true) then
                    program._mode = "gray"
                elseif lower:find("black", 1, true) then
                    program._mode = "black"
                elseif lower:find("positiontexturecolor", 1, true) then
                    program._mode = "normal"
                end
                cacheStore[name] = program
            end
        end
        function cacheInst:reloadDefaultGLPrograms() end

        _G.cc.GLProgramCache = {
            getInstance = function() return cacheInst end,
        }
    end

    -- Apply Axmol ProgramState / Spine21 setGray / Color tint fallback on Node:setGLProgram()
    local nodeShaderState = setmetatable({}, { __mode = "k" })

    local function applyCompatGLProgram(node, shader)
        if not node then return end
        local st = nodeShaderState[node]
        if not st then
            st = {}
            nodeShaderState[node] = st
        end
        st.program = shader

        local mode = (type(shader) == "table" and shader._mode) or "normal"

        -- 1. Spine 2.1.27 custom node supports native setGray(bool) directly
        if type(node.setGray) == "function" then
            pcall(node.setGray, node, mode == "gray")
            if mode == "black" and type(node.setColor) == "function" then
                if not st.origColor and type(node.getColor) == "function" then
                    local ok, c = pcall(node.getColor, node)
                    if ok and c then st.origColor = c end
                end
                pcall(node.setColor, node, _G.cc.c3b(20, 20, 20))
            elseif st.origColor and type(node.setColor) == "function" then
                pcall(node.setColor, node, st.origColor)
                st.origColor = nil
            end
            return
        end

        -- 1.5. C++ LuaCompatBindings GPU greyscale helper (Axmol ProgramState GRAY_SCALE)
        if type(_G.__native_set_node_gray) == "function" and (mode == "gray" or mode == "normal") then
            local okNativeGray, handled = pcall(_G.__native_set_node_gray, node, mode == "gray")
            if okNativeGray and handled ~= false then
                return
            end
        end

        -- 2. Axmol 2.x RHI ProgramManager (Metal/GL/D3D11 native GPU greyscale)
        local pm = _G.ax and _G.ax.ProgramManager and _G.ax.ProgramManager.getInstance
            and _G.ax.ProgramManager:getInstance()
        local pt = _G.ax and _G.ax.ProgramType
        if pm and pt and type(node.setProgramState) == "function" then
            if mode == "gray" and pt.GRAY_SCALE ~= nil then
                if not st.origProgramState and type(node.getProgramState) == "function" then
                    local okPs, curPs = pcall(node.getProgramState, node)
                    if okPs and curPs then
                        st.origProgramState = curPs
                    end
                end
                local okNew, grayPs = pcall(function()
                    if type(pm.newProgramState) == "function" then
                        return pm:newProgramState(pt.GRAY_SCALE)
                    elseif type(pm.getBuiltinProgram) == "function" and _G.ax.ProgramState then
                        return _G.ax.ProgramState:create(pm:getBuiltinProgram(pt.GRAY_SCALE))
                    end
                end)
                if okNew and grayPs then
                    pcall(node.setProgramState, node, grayPs)
                    return
                end
            elseif mode == "normal" then
                if st.origProgramState then
                    pcall(node.setProgramState, node, st.origProgramState)
                    st.origProgramState = nil
                elseif pt.POSITION_TEXTURE_COLOR ~= nil and type(pm.newProgramState) == "function" then
                    local okDef, defPs = pcall(pm.newProgramState, pm, pt.POSITION_TEXTURE_COLOR)
                    if okDef and defPs then
                        pcall(node.setProgramState, node, defPs)
                    end
                end
            end
        end

        -- 3. Graceful color-tint fallback (also handles Mqkk_Black_* silhouette mode)
        if type(node.setColor) == "function" then
            if mode == "gray" or mode == "black" then
                if not st.origColor and type(node.getColor) == "function" then
                    local okC, c = pcall(node.getColor, node)
                    if okC and c then st.origColor = c end
                end
                local tint = (mode == "black") and _G.cc.c3b(20, 20, 20) or _G.cc.c3b(128, 128, 128)
                pcall(node.setColor, node, tint)
            elseif st.origColor then
                pcall(node.setColor, node, st.origColor)
                st.origColor = nil
            end
        end
    end

    local function patchNodeClass(cls)
        if type(cls) ~= "table" then return end
        if type(cls.setGLProgram) ~= "function" then
            cls.setGLProgram = function(self, shader)
                applyCompatGLProgram(self, shader)
            end
        end
        if type(cls.getGLProgram) ~= "function" then
            cls.getGLProgram = function(self)
                local st = nodeShaderState[self]
                if st and st.program then
                    return st.program
                end
                return _G.cc.GLProgramCache:getInstance():getGLProgram("ShaderPositionTextureColor_noMVP")
            end
        end
    end

    patchNodeClass(_G.cc.Node)
    patchNodeClass(_G.cc.Sprite)
    patchNodeClass(_G.ccui.Scale9Sprite)
    patchNodeClass(_G.ccui.Widget)
    patchNodeClass(_G.sp.SkeletonAnimation)
    patchNodeClass(_G.sp.SkeletonRenderer)

    -- Ctrl.lua:1014-1020 uses button:getProtectedChildByTag(1/2/3):getSprite() for greyscale buttons
    if type(_G.ccui.Button) == "table" and type(_G.ccui.Button.getProtectedChildByTag) ~= "function" then
        _G.ccui.Button.getProtectedChildByTag = function(self, tag)
            if tag == 1 and type(self.getRendererNormal) == "function" then
                return self:getRendererNormal()
            elseif tag == 2 and type(self.getRendererClicked) == "function" then
                return self:getRendererClicked()
            elseif tag == 3 and type(self.getRendererDisabled) == "function" then
                return self:getRendererDisabled()
            end
            return nil
        end
    end
    if type(_G.ccui.Scale9Sprite) == "table" and type(_G.ccui.Scale9Sprite.getSprite) ~= "function" then
        _G.ccui.Scale9Sprite.getSprite = function(self)
            return self
        end
    end
end

-- ============================================================================
-- 5. Audio Shim: `cc.SimpleAudioEngine` -> Axmol `ax.AudioEngine`
-- ============================================================================

local function installAudioCompat()
    if type(_G.cc.SimpleAudioEngine) == "table" and type(_G.cc.SimpleAudioEngine.getInstance) == "function" then
        return
    end

    local engine = (_G.ax and _G.ax.AudioEngine) or (_G.ccexp and _G.ccexp.AudioEngine) or _G.cc.AudioEngine
    local state = {
        musicId = -1,
        musicFile = nil,
        musicVol = 1.0,
        effectVol = 1.0,
        musicPaused = false,
        effects = {},
    }

    local sae = {}
    function sae:preloadMusic(file)
        if engine and type(engine.preload) == "function" and file then
            pcall(engine.preload, engine, file)
        end
    end
    function sae:playMusic(file, isLoop)
        if not engine or not file or file == "" then return end
        if state.musicId and state.musicId >= 0 and type(engine.stop) == "function" then
            pcall(engine.stop, engine, state.musicId)
        end
        state.musicFile = file
        state.musicPaused = false
        local ok, id = pcall(engine.play2d, engine, file, isLoop ~= false, state.musicVol)
        state.musicId = (ok and type(id) == "number") and id or -1
    end
    function sae:stopMusic()
        if engine and state.musicId and state.musicId >= 0 and type(engine.stop) == "function" then
            pcall(engine.stop, engine, state.musicId)
        end
        state.musicId = -1
        state.musicPaused = false
    end
    function sae:pauseMusic()
        if engine and state.musicId and state.musicId >= 0 and type(engine.pause) == "function" then
            pcall(engine.pause, engine, state.musicId)
            state.musicPaused = true
        end
    end
    function sae:resumeMusic()
        if engine and state.musicId and state.musicId >= 0 and type(engine.resume) == "function" then
            pcall(engine.resume, engine, state.musicId)
            state.musicPaused = false
        end
    end
    function sae:rewindMusic()
        if state.musicFile then
            self:playMusic(state.musicFile, true)
        end
    end
    function sae:willPlayMusic()
        return engine ~= nil
    end
    function sae:isMusicPlaying()
        return state.musicId ~= nil and state.musicId >= 0 and not state.musicPaused
    end
    function sae:getMusicVolume()
        return state.musicVol
    end
    function sae:setMusicVolume(vol)
        state.musicVol = math.max(0.0, math.min(1.0, tonumber(vol) or 1.0))
        if engine and state.musicId and state.musicId >= 0 and type(engine.setVolume) == "function" then
            pcall(engine.setVolume, engine, state.musicId, state.musicVol)
        end
    end
    function sae:preloadEffect(file)
        if engine and type(engine.preload) == "function" and file then
            pcall(engine.preload, engine, file)
        end
    end
    function sae:unloadEffect(file)
        if engine and type(engine.uncache) == "function" and file then
            pcall(engine.uncache, engine, file)
        end
    end
    function sae:playEffect(file, isLoop)
        if not engine or not file or file == "" then return -1 end
        local ok, id = pcall(engine.play2d, engine, file, isLoop == true, state.effectVol)
        if ok and type(id) == "number" and id >= 0 then
            state.effects[id] = true
            return id
        end
        return -1
    end
    function sae:stopEffect(handle)
        if engine and handle and handle >= 0 and type(engine.stop) == "function" then
            pcall(engine.stop, engine, handle)
            state.effects[handle] = nil
        end
    end
    function sae:pauseEffect(handle)
        if engine and handle and handle >= 0 and type(engine.pause) == "function" then
            pcall(engine.pause, engine, handle)
        end
    end
    function sae:resumeEffect(handle)
        if engine and handle and handle >= 0 and type(engine.resume) == "function" then
            pcall(engine.resume, engine, handle)
        end
    end
    function sae:pauseAllEffects()
        if not engine or type(engine.pause) ~= "function" then return end
        for id in pairs(state.effects) do
            pcall(engine.pause, engine, id)
        end
    end
    function sae:resumeAllEffects()
        if not engine or type(engine.resume) ~= "function" then return end
        for id in pairs(state.effects) do
            pcall(engine.resume, engine, id)
        end
    end
    function sae:stopAllEffects()
        if not engine or type(engine.stop) ~= "function" then return end
        for id in pairs(state.effects) do
            pcall(engine.stop, engine, id)
        end
        state.effects = {}
    end
    function sae:getEffectsVolume()
        return state.effectVol
    end
    function sae:setEffectsVolume(vol)
        state.effectVol = math.max(0.0, math.min(1.0, tonumber(vol) or 1.0))
        if engine and type(engine.setVolume) == "function" then
            for id in pairs(state.effects) do
                pcall(engine.setVolume, engine, id, state.effectVol)
            end
        end
    end

    _G.cc.SimpleAudioEngine = {
        getInstance = function() return sae end,
        destroyInstance = function()
            sae:stopMusic()
            sae:stopAllEffects()
        end,
    }
    _G.SimpleAudioEngine = _G.cc.SimpleAudioEngine
end

-- ============================================================================
-- 6. Vietnamese Font (`UTMCAFETA.ttf`) & Moqikaka `ccui.RichText` / `EditBox` Compat
-- ============================================================================

local function resolveVietnameseFont(fontName)
    local f = tostring(fontName or "")
    if f == "" or f == "Helvetica" or f == "Arial" or f == "sans-serif" or f:lower():find("fz") then
        f = DEFAULT_FONT_FILE
    end
    if not f:lower():match("%.ttf$") and not f:lower():match("%.otf$") then
        f = DEFAULT_FONT_FILE
    end
    if _G.cc and _G.cc.FileUtils and type(_G.cc.FileUtils.getInstance) == "function" then
        local ok, fu = pcall(_G.cc.FileUtils.getInstance, _G.cc.FileUtils)
        if ok and fu and type(fu.isFileExist) == "function" then
            if fu:isFileExist(f) then
                return f
            elseif fu:isFileExist("res/" .. f) then
                return "res/" .. f
            elseif fu:isFileExist(DEFAULT_FONT_FILE) then
                return DEFAULT_FONT_FILE
            elseif fu:isFileExist("res/" .. DEFAULT_FONT_FILE) then
                return "res/" .. DEFAULT_FONT_FILE
            end
        end
    end
    return DEFAULT_FONT_FILE
end

local function installFontAndUiCompat()
    -- Ensure cc.Label:createWithSystemFont uses FreeType TTF UTMCAFETA.ttf for crisp Vietnamese
    if type(_G.cc.Label) == "table" and not _G.cc.Label.__inuFontWrapped then
        local origCreateSys = _G.cc.Label.createWithSystemFont
        local origCreateTTF = _G.cc.Label.createWithTTF
        if type(origCreateTTF) == "function" then
            _G.cc.Label.createWithSystemFont = function(self, text, font, fontSize, dimensions, hAlign, vAlign)
                local safeText = tostring(text or "")
                local ttfPath = resolveVietnameseFont(font)
                local sz = tonumber(fontSize) or 24
                local dims = dimensions or _G.cc.size(0, 0)
                local ha = hAlign or _G.cc.TEXT_ALIGNMENT_LEFT or 0
                local va = vAlign or _G.cc.VERTICAL_TEXT_ALIGNMENT_CENTER or 1
                local ok, lbl = pcall(origCreateTTF, self, safeText, ttfPath, sz, dims, ha, va)
                if ok and lbl then
                    return lbl
                end
                if type(origCreateSys) == "function" then
                    return origCreateSys(self, safeText, font or "", sz, dims, ha, va)
                end
                return nil
            end
        end
        if type(_G.cc.Label.setString) == "function" then
            local origSetStr = _G.cc.Label.setString
            _G.cc.Label.setString = function(self, text)
                return origSetStr(self, tostring(text or ""))
            end
        end
        _G.cc.Label.__inuFontWrapped = true
    end

    -- Normalize font names passed to ccui.RichElementText:create
    if type(_G.ccui.RichElementText) == "table" and type(_G.ccui.RichElementText.create) == "function"
       and not _G.ccui.RichElementText.__inuFontWrapped then
        local origRETCreate = _G.ccui.RichElementText.create
        _G.ccui.RichElementText.create = function(self, tag, color, opacity, text, fontName, fontSize, ...)
            return origRETCreate(
                self,
                tag or 0,
                color or _G.cc.c3b(255, 255, 255),
                opacity or 255,
                tostring(text or ""),
                resolveVietnameseFont(fontName),
                tonumber(fontSize) or 24,
                ...
            )
        end
        _G.ccui.RichElementText.__inuFontWrapped = true
    end

    -- Moqikaka custom ccui.RichText extensions (called by Common/ImageLabel.lua & AnnouncementLayer.lua)
    if type(_G.ccui.RichText) == "table" then
        local RT = _G.ccui.RichText
        local rtState = setmetatable({}, { __mode = "k" })
        local function getRtState(self)
            local st = rtState[self]
            if not st then
                st = {}
                rtState[self] = st
            end
            return st
        end

        if type(RT.setAlignment) ~= "function" then
            RT.setAlignment = function(self, hAlign, vAlign)
                local st = getRtState(self)
                st.hAlign = hAlign
                st.vAlign = vAlign
                if type(self.setHorizontalAlignment) == "function" and hAlign ~= nil then
                    pcall(self.setHorizontalAlignment, self, hAlign)
                end
            end
        end
        if type(RT.setTextArrange) ~= "function" then
            RT.setTextArrange = function(self, arrange)
                getRtState(self).arrange = arrange
            end
        end
        if type(RT.setLabelOutline) ~= "function" then
            RT.setLabelOutline = function(self, outlineColor, outlineSize)
                local st = getRtState(self)
                st.outlineColor = outlineColor
                st.outlineSize = tonumber(outlineSize) or 1
                if type(self.setOutlineEnabled) == "function" then
                    pcall(self.setOutlineEnabled, self, true)
                end
            end
        end
        if type(RT.enableShadow) ~= "function" then
            RT.enableShadow = function(self, shadowColor, shadowOffset)
                local st = getRtState(self)
                st.shadowColor = shadowColor
                st.shadowOffset = shadowOffset
            end
        end
        if type(RT.setImageElementScale) ~= "function" then
            RT.setImageElementScale = function(self, scale)
                getRtState(self).imageScale = tonumber(scale) or 1.0
            end
        end
    end

    -- Guard ccui.EditBox:setText(nil) (GameLoginScene.lua:258 passes nil on first install!)
    if type(_G.ccui.EditBox) == "table" and not _G.ccui.EditBox.__inuSafeWrapped then
        if type(_G.ccui.EditBox.setText) == "function" then
            local origSetText = _G.ccui.EditBox.setText
            _G.ccui.EditBox.setText = function(self, text)
                return origSetText(self, tostring(text or ""))
            end
        end
        if type(_G.ccui.EditBox.setFont) == "function" then
            local origSetFont = _G.ccui.EditBox.setFont
            _G.ccui.EditBox.setFont = function(self, fontName, fontSize)
                return origSetFont(self, resolveVietnameseFont(fontName), tonumber(fontSize) or 24)
            end
        end
        if type(_G.ccui.EditBox.setPlaceholderFont) == "function" then
            local origSetPhFont = _G.ccui.EditBox.setPlaceholderFont
            _G.ccui.EditBox.setPlaceholderFont = function(self, fontName, fontSize)
                return origSetPhFont(self, resolveVietnameseFont(fontName), tonumber(fontSize) or 24)
            end
        end
        _G.ccui.EditBox.__inuSafeWrapped = true
    end
end

-- ============================================================================
-- 7. Network Bridge: URL Rewriter + `cc.XMLHttpRequest` + `SocketManager` (WS)
--    Connects all original Lua calls directly to Cloudflare Workers:
--      https://inuyasha-web.huud09052009.workers.dev
-- ============================================================================

local function getBackendOrigin()
    if type(_G.NativeNet) == "table" and type(_G.NativeNet.getBaseUrl) == "function" then
        local ok, url = pcall(_G.NativeNet.getBaseUrl)
        if ok and type(url) == "string" and #url > 0 then
            return url:gsub("/+$", "")
        end
    end
    if type(_G.IPlatform) == "table" and type(_G.IPlatform.getInstance) == "function" then
        local ok, inst = pcall(_G.IPlatform.getInstance, _G.IPlatform)
        if ok and inst and type(inst.getBackendBaseUrl) == "function" then
            local okU, url = pcall(inst.getBackendBaseUrl, inst)
            if okU and type(url) == "string" and #url > 0 then
                return url:gsub("/+$", "")
            end
        end
    end
    return DEFAULT_BACKEND_ORIGIN
end

function M.rewriteBackendUrl(rawUrl)
    local url = tostring(rawUrl or "")
    if url == "" then
        return getBackendOrigin()
    end

    -- Prefer C++ NativeNetBridge::rewriteUrl when available
    if type(_G.NativeNet) == "table" and type(_G.NativeNet.rewriteUrl) == "function" then
        local ok, rewritten = pcall(_G.NativeNet.rewriteUrl, url)
        if ok and type(rewritten) == "string" and #rewritten > 0 then
            url = rewritten
        end
    end

    local origin = getBackendOrigin()

    -- Rewrite legacy moqikaka / localhost / private LAN / workers.dev non-CDN origins to Render backend
    local lower = string.lower(url)
    local isLegacyHost = lower:find("moqikaka%.com")
        or (lower:find("workers%.dev") and not lower:find("/public/res/", 1, true))
        or lower:find("^https?://192%.168%.")
        or lower:find("^https?://10%.")
        or lower:find("^https?://127%.0%.0%.1")
        or lower:find("^https?://localhost")
        or lower:find("^/")

    if isLegacyHost then
        local pathAndQuery = url
        if lower:find("^https?://") then
            pathAndQuery = url:match("^https?://[^/]+(.*)$") or ""
        end
        if pathAndQuery == "" then
            pathAndQuery = "/"
        elseif string.sub(pathAndQuery, 1, 1) ~= "/" then
            pathAndQuery = "/" .. pathAndQuery
        end
        url = origin .. pathAndQuery
    end

    -- Normalize canonical Cloudflare Workers routes while preserving query string
    local pathOnly, query = url:match("^([^?]+)(%??.*)$")
    pathOnly = pathOnly or url
    query = query or ""
    local pathLower = string.lower(pathOnly)

    if pathLower:match("/client%.aspx$") then
        url = origin .. "/api/rpc" .. query
    elseif pathLower:match("serverlist_client%.ashx$") then
        url = origin .. "/api/serverlist" .. query
    else
        local sdkSub = pathOnly:match("/[sS][dD][kK]/(.+)$")
        if sdkSub and not pathLower:find("/api/sdk/", 1, true) then
            url = origin .. "/api/sdk/" .. sdkSub .. query
        end
    end

    return url
end

local function installNetworkCompat()
    -- Constants required by HttpClient.lua, StartGameScene.lua, AccountManage.lua, ChatMng.lua
    _G.cc.XMLHTTPREQUEST_RESPONSE_STRING       = _G.cc.XMLHTTPREQUEST_RESPONSE_STRING       or 0
    _G.cc.XMLHTTPREQUEST_RESPONSE_ARRAY_BUFFER = _G.cc.XMLHTTPREQUEST_RESPONSE_ARRAY_BUFFER or 1
    _G.cc.XMLHTTPREQUEST_RESPONSE_BLOB         = _G.cc.XMLHTTPREQUEST_RESPONSE_BLOB         or 2
    _G.cc.XMLHTTPREQUEST_RESPONSE_DOCUMENT     = _G.cc.XMLHTTPREQUEST_RESPONSE_DOCUMENT     or 3
    _G.cc.XMLHTTPREQUEST_RESPONSE_JSON         = _G.cc.XMLHTTPREQUEST_RESPONSE_JSON         or 4

    _G.cc.WEBSOCKET_OPEN     = _G.cc.WEBSOCKET_OPEN     or 0
    _G.cc.WEBSOCKET_MESSAGE  = _G.cc.WEBSOCKET_MESSAGE  or 1
    _G.cc.WEBSOCKET_CLOSE    = _G.cc.WEBSOCKET_CLOSE    or 2
    _G.cc.WEBSOCKET_ERROR    = _G.cc.WEBSOCKET_ERROR    or 3
    _G.cc.WEBSOCKET_STATE_CONNECTING = _G.cc.WEBSOCKET_STATE_CONNECTING or 0
    _G.cc.WEBSOCKET_STATE_OPEN       = _G.cc.WEBSOCKET_STATE_OPEN       or 1
    _G.cc.WEBSOCKET_STATE_CLOSING    = _G.cc.WEBSOCKET_STATE_CLOSING    or 2
    _G.cc.WEBSOCKET_STATE_CLOSED     = _G.cc.WEBSOCKET_STATE_CLOSED     or 3

    -- Wrap cc.XMLHttpRequest so:
    --   1. Legacy moqikaka URLs are rewritten to Cloudflare Workers.
    --   2. `xhr:setUnzip(bool)` (Moqikaka custom method in AccountManage.lua:145) works.
    --   3. Callback ALWAYS receives `"SUCCESS"` or `"FAIL"` as first arg (required by
    --      HttpClient.lua:213, StartGameScene.lua:562, AccountManage.lua:150!).
    --   4. Routes through C++ `NativeNet.httpRequest` when present, falling back to
    --      Axmol's built-in `cc.XMLHttpRequest` if NativeNet is absent.
    local rawNativeXhr = _G.cc.XMLHttpRequest
    local CompatXHR = {}
    CompatXHR.__index = CompatXHR

    function CompatXHR:new()
        return setmetatable({
            responseType = _G.cc.XMLHTTPREQUEST_RESPONSE_STRING,
            status = 0,
            readyState = 0,
            response = "",
            responseText = "",
            _method = "GET",
            _url = "",
            _headers = {},
            _handler = nil,
            _unzip = false,
            _aborted = false,
        }, CompatXHR)
    end

    function CompatXHR:setUnzip(flag)
        self._unzip = flag == true
    end

    function CompatXHR:setRequestHeader(key, val)
        if key then
            self._headers[tostring(key)] = tostring(val or "")
        end
    end

    function CompatXHR:open(method, url)
        self._method = string.upper(tostring(method or "GET"))
        self._url = M.rewriteBackendUrl(url)
        self.readyState = 1
    end

    function CompatXHR:registerScriptHandler(fn)
        self._handler = fn
    end

    function CompatXHR:unregisterScriptHandler()
        self._handler = nil
    end

    function CompatXHR:abort()
        self._aborted = true
        if self._inner and type(self._inner.abort) == "function" then
            pcall(self._inner.abort, self._inner)
        end
    end

    function CompatXHR:send(body)
        local payload = (body ~= nil) and tostring(body) or ""
        local method = self._method
        local url = self._url

        -- Preferred path: C++ NativeNetBridge (guaranteed TLS/HTTPS on Win32/Android/iOS)
        if type(_G.NativeNet) == "table" and type(_G.NativeNet.httpRequest) == "function" then
            local reqOpts = {
                method = method,
                url = url,
                body = payload,
                headers = self._headers,
                timeout = 20,
            }
            local okCall = pcall(_G.NativeNet.httpRequest, reqOpts, function(resp)
                if self._aborted then return end
                local status = (type(resp) == "table" and tonumber(resp.statusCode or resp.status)) or -1
                local text = (type(resp) == "table" and tostring(resp.body or resp.response or "")) or ""
                local succeeded = (type(resp) == "table" and resp.succeeded == true) or (status >= 200 and status < 300)
                self.status = status
                self.readyState = 4
                self.response = text
                self.responseText = text
                if type(self._handler) == "function" then
                    self._handler(succeeded and "SUCCESS" or "FAIL")
                end
            end)
            if okCall then
                return
            end
        end

        -- Fallback path: Axmol's built-in cc.XMLHttpRequest (with "SUCCESS"/"FAIL" arg adapter)
        if rawNativeXhr and rawNativeXhr ~= CompatXHR and type(rawNativeXhr.new) == "function" then
            local inner = rawNativeXhr:new()
            self._inner = inner
            inner.responseType = _G.cc.XMLHTTPREQUEST_RESPONSE_STRING
            inner:open(method, url)
            for k, v in pairs(self._headers) do
                if type(inner.setRequestHeader) == "function" then
                    pcall(inner.setRequestHeader, inner, k, v)
                end
            end
            inner:registerScriptHandler(function()
                if self._aborted then return end
                local status = tonumber(inner.status) or -1
                local text = tostring(inner.response or "")
                self.status = status
                self.readyState = tonumber(inner.readyState) or 4
                self.response = text
                self.responseText = text
                local ok = (status >= 200 and status < 300)
                if type(self._handler) == "function" then
                    self._handler(ok and "SUCCESS" or "FAIL")
                end
            end)
            if payload ~= "" then
                inner:send(payload)
            else
                inner:send()
            end
            return
        end

        -- Offline / no transport fallback
        self.status = -1
        self.readyState = 4
        self.response = ""
        self.responseText = ""
        if type(self._handler) == "function" then
            self._handler("FAIL")
        end
    end

    _G.cc.XMLHttpRequest = CompatXHR

    -- SocketListener / SocketManager WebSocket bridge for ChatMng.lua (/api/chat)
    -- and GodDomain/SocketMng.lua (/api/goddomain), backed by C++ NativeNetBridge.
    if type(_G.SocketListener) ~= "table" then
        local SL = {}
        SL.__index = SL
        function SL:new()
            return setmetatable({ _func = nil, _extFunc = nil }, self)
        end
        function SL:setFuncID(fn)
            self._func = fn
        end
        function SL:setExtFuncID(fn)
            self._extFunc = fn
        end
        _G.SocketListener = SL
    end

    if type(_G.SocketManager) ~= "table" then
        _G.__native_active_sockets = _G.__native_active_sockets or {}
        local SM = {}
        SM.__index = SM

        function SM:create()
            return setmetatable({ _wsId = 0, _listener = nil, _isExt = false }, self)
        end

        function SM:init(ip, port, extra, listener)
            self._listener = listener
            local isExt = type(listener) == "table" and type(listener._extFunc) == "function"
            self._isExt = isExt
            local channel = isExt and "goddomain" or "chat"
            local wsConnect = _G.__host_ws_connect or (_G.NativeNet and _G.NativeNet.wsConnect)
            if type(wsConnect) ~= "function" then
                return false
            end
            local ok, id = pcall(wsConnect, tostring(ip or ""), tonumber(port) or 0, channel)
            if ok and type(id) == "number" and id > 0 then
                self._wsId = id
                _G.__native_active_sockets[id] = self
                return true
            end
            return false
        end

        function SM:addMessageToSendQueue(msg)
            local wsSend = _G.__host_ws_send or (_G.NativeNet and _G.NativeNet.wsSend)
            if self._wsId and self._wsId > 0 and type(wsSend) == "function" then
                pcall(wsSend, self._wsId, tostring(msg or ""))
            end
        end

        function SM:addIdMessageToSendQueue(reqId, msg)
            local wsSend = _G.__host_ws_send or (_G.NativeNet and _G.NativeNet.wsSend)
            if not (self._wsId and self._wsId > 0 and type(wsSend) == "function") then
                return
            end
            local raw = tostring(msg or "")
            local payload = raw
            local dec = M._jsonDecode or (_G.cjson and _G.cjson.decode)
            local enc = M._jsonEncode or (_G.cjson and _G.cjson.encode)
            if type(dec) == "function" and type(enc) == "function" then
                local okD, tbl = pcall(dec, raw)
                if okD and type(tbl) == "table" then
                    tbl.Id = tonumber(reqId) or reqId
                    if not tbl.PlayerId and type(_G.NetworkResData) == "table"
                       and type(_G.NetworkResData.getPlayerInfo) == "function" then
                        local okP, pInfo = pcall(function() return _G.NetworkResData:getPlayerInfo() end)
                        if okP and type(pInfo) == "table" and pInfo.PlayerId then
                            tbl.PlayerId = pInfo.PlayerId
                        end
                    end
                    local okE, out = pcall(enc, tbl)
                    if okE and type(out) == "string" then
                        payload = out
                    end
                end
            end
            pcall(wsSend, self._wsId, payload)
        end

        function SM:reconnect()
            local wsReconnect = _G.__host_ws_reconnect or (_G.NativeNet and _G.NativeNet.wsReconnect)
            if self._wsId and self._wsId > 0 and type(wsReconnect) == "function" then
                pcall(wsReconnect, self._wsId)
            end
        end

        function SM:destroy()
            if self._wsId and self._wsId > 0 then
                _G.__native_active_sockets[self._wsId] = nil
                local wsClose = _G.__host_ws_close or (_G.NativeNet and _G.NativeNet.wsClose)
                if type(wsClose) == "function" then
                    pcall(wsClose, self._wsId)
                end
                self._wsId = 0
            end
            self._listener = nil
            self._isExt = false
        end

        _G.SocketManager = SM

        -- Schedule a lightweight per-frame poller when Lua owns SocketManager
        if not _G.__inuWsPumpScheduled and _G.cc.Director and type(_G.cc.Director.getInstance) == "function" then
            local okDir, dir = pcall(_G.cc.Director.getInstance, _G.cc.Director)
            if okDir and dir and type(dir.getScheduler) == "function" then
                local scheduler = dir:getScheduler()
                if scheduler and type(scheduler.scheduleScriptFunc) == "function" then
                    _G.__inuWsPumpScheduled = true
                    scheduler:scheduleScriptFunc(function()
                        local wsPoll = _G.__host_ws_poll or (_G.NativeNet and _G.NativeNet.wsPoll)
                        if type(wsPoll) ~= "function" or not next(_G.__native_active_sockets) then
                            return
                        end
                        for id, mgr in pairs(_G.__native_active_sockets) do
                            local listener = mgr and mgr._listener
                            local extFn = listener and listener._extFunc
                            local fn = listener and listener._func
                            if type(extFn) == "function" or type(fn) == "function" then
                                for _ = 1, 16 do
                                    local ev, payload, msgId = wsPoll(id)
                                    if not ev then break end
                                    if type(extFn) == "function" then
                                        local okE, errE = pcall(extFn, ev, msgId or 0, payload)
                                        if not okE then safeLog("[ExtSocket Error]", errE) end
                                    elseif type(fn) == "function" then
                                        local okC, errC = pcall(fn, ev, payload)
                                        if not okC then safeLog("[ChatSocket Error]", errC) end
                                    end
                                end
                            end
                        end
                    end, 0, false)
                end
            end
        end
    end
end

-- ============================================================================
-- 8. Platform SDK, CN Blocker Bypass & Native Login Polish
-- ============================================================================

local function installPlatformAndSdkCompat()
    -- MQHandlerHelper fallback if C++ did not bind it
    if type(_G.MQHandlerHelper) ~= "table" then
        local handlers = {}
        local inst = {}
        function inst:addEventHandler(name, fn)
            if name and type(fn) == "function" then
                handlers[tostring(name)] = fn
            end
        end
        function inst:removeEventHandler(name)
            if name then
                handlers[tostring(name)] = nil
            end
        end
        function inst:dispatchEvent(name, payload)
            local fn = handlers[tostring(name or "")]
            if type(fn) == "function" then
                local ok, err = pcall(fn, payload)
                if not ok then safeLog("[MQHandlerHelper]", name, err) end
            end
        end
        _G.MQHandlerHelper = {
            getInstance = function() return inst end,
        }
    end

    -- Default config overrides: skip CN third-party SDK blockers, force-upgrade dialog,
    -- Android OBB unzip gate, CN publisher splash logos, and anti-addiction gate.
    local defaultCfg = {
        Channel       = "mqkk",
        Debug         = "0",
        LogInfo       = "0",
        GodModel      = "0",
        PartnerID     = "1",
        Version       = "1",
        ClientVersion = "1.0.0",
        ProjectName   = "Inuyasha",
        LoginKey      = DEFAULT_LOGIN_KEY,
        ManageCenter  = DEFAULT_BACKEND_ORIGIN .. "/api/serverlist",
        ReleaseDomain = DEFAULT_BACKEND_ORIGIN .. "/",
        DebugDomain   = DEFAULT_BACKEND_ORIGIN .. "/",
        CanLogout     = "true",
        UserCenter    = "false",
        GameForum     = "false",
        FangChenMi    = "0",
        OldDevice     = "0",
        ObbMain       = "",
        ThirdLogo1    = "",
        ThirdLogo2    = "",
    }

    if type(_G.IPlatform) ~= "table" then
        local cfg = {}
        for k, v in pairs(defaultCfg) do cfg[k] = v end
        local inst = {}
        function inst:getConfigItem(key)
            return cfg[tostring(key or "")] or ""
        end
        function inst:setConfigItems(pipeStr)
            for pair in string.gmatch(tostring(pipeStr or ""), "[^|]+") do
                local k, v = pair:match("^([^=]+)=(.*)$")
                if k then cfg[k] = v end
            end
        end
        function inst:getBackendBaseUrl() return DEFAULT_BACKEND_ORIGIN end
        function inst:getDeviceUUID() return "native-cpp-device" end
        function inst:getDeviceMAC() return "00:00:00:00:00:00" end
        function inst:getDeviceIMEI() return "" end
        function inst:getOSType() return "native" end
        function inst:getOSVersion() return "1.0" end
        function inst:isLowMemory() return false end
        function inst:onEnter() end
        function inst:onExit() end
        function inst:destroy() end
        function inst:dump(msg) safeLog(msg) end
        function inst:stepInfo() end
        function inst:cpInfo() end
        function inst:advertise() end
        function inst:login() end
        function inst:logout() end
        function inst:isRechargeSupported() return true end
        function inst:rechargeBegin() end
        function inst:recharge(infoJson, cb)
            if type(cb) == "function" then pcall(cb, "0") end
        end
        function inst:rechargeEnd() end
        function inst:openUrl() return false end
        function inst:copyWords() return false end
        function inst:openWebView() return 0 end
        function inst:closeWebView() end
        function inst:share(_, cb)
            if type(cb) == "function" then pcall(cb, '{"result":"success","message":0}') end
        end
        function inst:sdkModuleOpt() end

        _G.IPlatform = {
            getInstance = function() return inst end,
        }
    else
        -- Ensure C++ IPlatform instance has our clean Cloudflare Workers config & skips CN SDK blockers
        local okInst, inst = pcall(_G.IPlatform.getInstance, _G.IPlatform)
        if okInst and inst and type(inst.setConfigItems) == "function" then
            local parts = {
                "Channel=mqkk",
                "PartnerID=1",
                "ClientVersion=1.0.0",
                "FangChenMi=0",
                "ObbMain=",
                "ThirdLogo1=",
                "ThirdLogo2=",
                "LoginKey=" .. DEFAULT_LOGIN_KEY,
                "ManageCenter=" .. DEFAULT_BACKEND_ORIGIN .. "/api/serverlist",
                "ReleaseDomain=" .. DEFAULT_BACKEND_ORIGIN .. "/",
                "DebugDomain=" .. DEFAULT_BACKEND_ORIGIN .. "/",
            }
            pcall(inst.setConfigItems, inst, table.concat(parts, "|"))
        end
    end

    -- Safe stubs for legacy Cocos2d-x helpers referenced in CrashInfo / GameLoginScene / AssetsMgr
    if type(_G.CZlibCompress) ~= "table" then
        _G.CZlibCompress = {
            compressFileAndBase64 = function() return "" end,
        }
    end
    if type(_G.UnzipFile) ~= "table" then
        local UZ = {}
        UZ.__index = UZ
        function UZ:new(cb)
            local node = (_G.cc.Node and _G.cc.Node.create) and _G.cc.Node:create() or {}
            node.unzip = function()
                if type(cb) == "function" then
                    pcall(cb, "unzipSuccess", 100, 1)
                end
            end
            return node
        end
        _G.UnzipFile = UZ
    end

    -- Clean up Web-only PWA "Cài Đặt iOS / Android" install cards on native C++ builds
    -- by wrapping `require("Login.GameLoginScene")` cleanly without modifying public/src!
    if type(_G.require) == "function" and not _G.__inuLoginHookInstalled then
        _G.__inuLoginHookInstalled = true
        local prevReq = _G.require
        _G.require = function(modName, ...)
            local res = prevReq(modName, ...)
            if modName == "Login.GameLoginScene" and type(res) == "table" and not res.__inuNativeLoginWrapped then
                res.__inuNativeLoginWrapped = true
                local origCreateMqkk = res.createMqkkUI
                if type(origCreateMqkk) == "function" then
                    res.createMqkkUI = function(self, ...)
                        origCreateMqkk(self, ...)
                        -- Hide Web PWA install cards & center the native login popup
                        if self.mIosInstallCard and type(self.mIosInstallCard.setVisible) == "function" then
                            self.mIosInstallCard:setVisible(false)
                        end
                        if self.mAndroidInstallCard and type(self.mAndroidInstallCard.setVisible) == "function" then
                            self.mAndroidInstallCard:setVisible(false)
                        end
                        if self.mLoginPanel and self.mLoginPanel.mBgSprite and _G.display then
                            pcall(self.mLoginPanel.mBgSprite.setPosition,
                                self.mLoginPanel.mBgSprite,
                                _G.cc.p(_G.display.cx, _G.display.cy))
                        end
                    end
                end
            end
            return res
        end
    end
end

-- ============================================================================
-- 9. Public Entry Points
-- ============================================================================

function M.installPreInit()
    if _G.__INU_NATIVE_BOOT_COMPAT_PRE__ then
        return
    end
    _G.__INU_NATIVE_BOOT_COMPAT_PRE__ = true

    installLuaRuntimeShims()
    installCryptoAndJsonShims()
    installAxmolAliases()
    installGlAndShaderCompat()
    installAudioCompat()
    installPlatformAndSdkCompat()
    safeLog("Pre-init compatibility layer ready (backend=" .. getBackendOrigin() .. ")")
end

function M.installPostInit()
    if _G.__INU_NATIVE_BOOT_COMPAT_POST__ then
        return
    end
    _G.__INU_NATIVE_BOOT_COMPAT_POST__ = true

    -- Re-sync aliases & json/cjson after `cocos.init` runs (cocos.init loads JSON4Lua into `json`)
    installAxmolAliases()
    -- Axmol 2.x renamed Director:getOpenGLView() -> getRenderView(); Display.lua:41 calls getOpenGLView()
    if type(_G.cc) == "table" and _G.cc.Director and type(_G.cc.Director.getInstance) == "function" then
        local okDir, dir = pcall(function() return _G.cc.Director:getInstance() end)
        if okDir and dir and dir.getOpenGLView == nil and type(dir.getRenderView) == "function" then
            local mt = getmetatable(dir)
            if type(mt) == "table" then
                local idx = mt.__index
                if type(idx) == "table" and idx.getOpenGLView == nil then
                    idx.getOpenGLView = function(self)
                        return self:getRenderView()
                    end
                elseif type(mt) == "table" and mt.getOpenGLView == nil then
                    mt.getOpenGLView = function(self)
                        return self:getRenderView()
                    end
                end
            end
        end
    end
    installGlAndShaderCompat()
    installAudioCompat()
    installFontAndUiCompat()
    installNetworkCompat()
    installPlatformAndSdkCompat()

    -- Replace slow/buggy JSON4Lua decode with cjson/RFC8259 UTF-8 codec while keeping `json` global
    if type(_G.cjson) == "table" and type(_G.cjson.decode) == "function" then
        _G.json = _G.json or {}
        _G.json.decode = _G.cjson.decode
        _G.json.encode = _G.cjson.encode or _G.json.encode
    end

    -- Ensure `_FONT_DEFAULT` and all Vietnamese font constants resolve to UTMCAFETA.ttf
    local resolvedFont = resolveVietnameseFont(DEFAULT_FONT_FILE)
    _G._FONT_DEFAULT   = resolvedFont
    _G._FONT_PANGWA    = resolvedFont
    _G._FONT_LiSHU     = resolvedFont
    _G._FONT_NUMBER    = resolvedFont
    _G._FONT_MINILISHU = resolvedFont
    _G._FONT_FZWBJW    = resolvedFont
    _G._FONT_FZY3JW    = resolvedFont
    _G._FONT_FZZY_GBK  = resolvedFont
    _G._FONT_HELVETICA = resolvedFont
    _G._FONT_BUTTON    = resolvedFont
    _G._FONT_TITLE     = resolvedFont

    safeLog("Post-init compatibility layer ready (font=" .. resolvedFont .. ")")
end

return M
