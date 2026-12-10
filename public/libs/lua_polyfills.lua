-- Polyfill Lua 5.1 / LuaJIT compatibility for Fengari Lua 5.3
-- Nạp file này trước khi chạy code Lua gốc (require "lua_polyfills")

-- 1. Thư viện bit (LuaJIT bit operations)
if not bit then
  bit = {}
  local band, bor, bxor, bnot, lshift, rshift, arshift
  local function mask32(x) return x % 4294967296.0 end
  local function to32(x)
    local n = math.floor(tonumber(x) or 0)
    if bit32 and bit32.band then return bit32.band(n, 0xFFFFFFFF) end
    return mask32(n)
  end

  -- Lua 5.3 có operator & | ~ << >> nhưng Fengari expose qua bit32
  -- Ưu tiên dùng bit32 nếu có (Fengari bundle bit32)
  if bit32 then
    band = bit32.band
    bor  = bit32.bor
    bxor = bit32.bxor
    bnot = bit32.bnot
    lshift = bit32.lshift
    rshift = bit32.rshift
    arshift = bit32.arshift
  else
    -- Fallback pure Lua (chậm nhưng đúng ngữ nghĩa 32-bit unsigned)
    band = function(a,b) return to32(a & b) end
    bor  = function(a,b) return to32(a | b) end
    bxor = function(a,b) return to32(a ~ b) end
    bnot = function(a)   return to32(~a) end
    lshift = function(a,n) return to32(a << n) end
    rshift = function(a,n) return to32(a >> n) end
    arshift = function(a,n)
      a = to32(a)
      if a >= 0x80000000 then
        return to32((a >> n) | (0xFFFFFFFF << (32-n)))
      else
        return to32(a >> n)
      end
    end
  end

  bit.band    = band
  bit.bor     = bor
  bit.bxor    = bxor
  bit.bnot    = bnot
  bit.lshift  = lshift
  bit.rshift  = rshift
  bit.arshift = arshift
  bit.tobit   = function(x) return to32(x) end
  bit.tohex   = function(x,n) n=n or 8 return string.format("%0"..n.."x", to32(x)) end
  bit.bswap   = function(x)
    x = to32(x)
    local b0 = lshift(band(x, 0xFF), 24)
    local b1 = lshift(band(x, 0xFF00), 8)
    local b2 = rshift(band(x, 0xFF0000), 8)
    local b3 = rshift(band(x, 0xFF000000), 24)
    return bor(bor(b0, b1), bor(b2, b3))
  end
  bit.rol     = function(x,n) x=to32(x) n=n%32 return bit.bor(bit.lshift(x,n), bit.rshift(x,32-n)) end
  bit.ror     = function(x,n) x=to32(x) n=n%32 return bit.bor(bit.rshift(x,n), bit.lshift(x,32-n)) end
end

-- 2. unpack alias (Lua 5.1 global, Lua 5.3 -> table.unpack)
unpack = unpack or table.unpack

-- 3. loadstring alias (Lua 5.1, Lua 5.3 -> load)
loadstring = loadstring or load

-- 4. setfenv / getfenv (Lua 5.1, removed in 5.2+)
-- Fengari không cung cấp sẵn, polyfill dùng debug.setupvalue / debug.getupvalue
if not setfenv then
  local debug = debug
  setfenv = function(fn, env)
    if type(fn) == "number" then
      local info = debug.getinfo(fn + 1, "f")
      fn = info and info.func or nil
    end
    if type(fn) ~= "function" then return fn end
    local i = 1
    while true do
      local name = debug.getupvalue(fn, i)
      if not name then break end
      if name == "_ENV" then
        if type(debug.upvaluejoin) == "function" then
          local holder = function() return env end
          debug.upvaluejoin(fn, i, holder, 1)
        else
          debug.setupvalue(fn, i, env)
        end
        return fn
      end
      i = i + 1
    end
    return fn
  end
end

if not getfenv then
  local debug = debug
  getfenv = function(fn)
    if type(fn) == "number" then fn = debug.getinfo(fn+1, "f").func end
    local i = 1
    while true do
      local name, val = debug.getupvalue(fn, i)
      if not name then break end
      if name == "_ENV" then return val end
      i = i + 1
    end
    return _G
  end
end

-- 5. table.maxn / table.max / table.getn (Lua 5.1, removed in 5.2+)
if not _G.__inuSafeTablePolyfills then
  _G.__inuSafeTablePolyfills = true
  table.getn = table.getn or function(t)
    return type(t) == "table" and #t or 0
  end
  if not table.maxn then
    table.maxn = function(t)
      if type(t) ~= "table" then return 0 end
      local max = #t
      for k in pairs(t) do
        if type(k) == "number" and k > max then max = k end
      end
      return max
    end
  end
  if not table.max then
    table.max = table.maxn
  end
end
if not table.foreach then
  table.foreach = function(t, f)
    if type(t) ~= "table" or type(f) ~= "function" then return nil end
    for k, v in pairs(t) do
      local res = f(k, v)
      if res ~= nil then return res end
    end
    return nil
  end
end
if not table.foreachi then
  table.foreachi = function(t, f)
    if type(t) ~= "table" or type(f) ~= "function" then return nil end
    for i = 1, #t do
      local res = f(i, t[i])
      if res ~= nil then return res end
    end
    return nil
  end
end

-- 5b. Lua 5.1-compatible table.remove (Lua 5.3+ throws on out-of-bounds pos like 0, >#t, or NaN)
if not _G.__r47_safe_table_remove then
  _G.__r47_safe_table_remove = true
  local _orig_table_remove = table.remove
  table.remove = function(list, pos)
    if type(list) ~= "table" then return nil end
    local n = #list
    if pos == nil then
      if n == 0 then return nil end
      return _orig_table_remove(list)
    end
    pos = math.floor(tonumber(pos) or 0)
    if not (pos >= 1 and pos <= n) then
      return nil
    end
    return _orig_table_remove(list, pos)
  end
end

-- 5c. Lua 5.1 float-to-integer coercion for os.date / string.sub / string.rep / string.byte / table.insert
-- (Lua 5.3/5.4 throw "number has no integer representation" when passed non-integral floats like mTimeTick + dt)
if not _G.__inuSafeIntCoerce then
  _G.__inuSafeIntCoerce = true
  local mtype = math.type
  local function toIntFloor(v)
    if v ~= nil and mtype and mtype(v) == "float" then
      local i = v < 0 and math.ceil(v) or math.floor(v)
      return (math.tointeger and math.tointeger(i)) or i
    end
    return v
  end
  if os and type(os.date) == "function" then
    local origDate = os.date
    os.date = function(fmt, t)
      if t ~= nil and type(t) == "number" then
        t = math.floor(t)
      end
      if fmt == nil then return origDate() end
      if t == nil then return origDate(fmt) end
      return origDate(fmt, t)
    end
  end
  if string and type(string.sub) == "function" then
    local origSub = string.sub
    string.sub = function(s, i, j)
      i = toIntFloor(i)
      if j == nil then return origSub(s, i) end
      return origSub(s, i, toIntFloor(j))
    end
  end
  if string and type(string.rep) == "function" then
    local origRep = string.rep
    string.rep = function(s, n, sep)
      n = toIntFloor(n)
      if sep == nil then return origRep(s, n) end
      return origRep(s, n, sep)
    end
  end
  if string and type(string.byte) == "function" then
    local origByte = string.byte
    string.byte = function(s, i, j)
      if i == nil then return origByte(s) end
      i = toIntFloor(i)
      if j == nil then return origByte(s, i) end
      return origByte(s, i, toIntFloor(j))
    end
  end
  if table and type(table.insert) == "function" then
    local origInsert = table.insert
    table.insert = function(list, a, b)
      if b == nil then return origInsert(list, a) end
      return origInsert(list, toIntFloor(a), b)
    end
  end
end

-- 6. math.mod / math.fmod / math.pow / math.atan2 / math.log10 aliases (Lua 5.1 -> 5.3/5.4)
math.mod = math.mod or function(a,b) return a % b end
math.pow = math.pow or function(x,y) return x ^ y end
math.atan2 = math.atan2 or math.atan
math.log10 = math.log10 or function(x) return math.log(x, 10) end

-- 7. string.len alias (Lua 5.1 global, 5.3 -> string.len/#)
string.len = string.len or function(s) return #s end

-- 8. Global 'module' function (Lua 5.1 package system) - no-op stub
if not module then
  module = function(name, ...) end
end

-- 9. package.loaders -> package.searchers (Lua 5.1 vs 5.2+)
package.searchers = package.searchers or package.loaders

-- 10. InuYasha/Cocos2d-x common globals
-- CCDirector, CCScene, CCLayer, CCSprite, cc.* namespace stubs
cc = cc or {}
cc.Director = cc.Director or { getInstance = function() return {} end }
cc.Scene = cc.Scene or function() return {} end
cc.Layer = cc.Layer or function() return {} end
cc.Sprite = cc.Sprite or function() return {} end
cc.Node = cc.Node or function() return {} end
cc.Action = cc.Action or function() return {} end
cc.Sequence = cc.Sequence or function() return {} end
cc.CallFunc = cc.CallFunc or function() return {} end
cc.DelayTime = cc.DelayTime or function() return {} end
cc.MoveTo = cc.MoveTo or function() return {} end
cc.MoveBy = cc.MoveBy or function() return {} end
cc.ScaleTo = cc.ScaleTo or function() return {} end
cc.RotateTo = cc.RotateTo or function() return {} end
cc.FadeIn = cc.FadeIn or function() return {} end
cc.FadeOut = cc.FadeOut or function() return {} end
cc.TintTo = cc.TintTo or function() return {} end
cc.EaseIn = cc.EaseIn or function() return {} end
cc.EaseOut = cc.EaseOut or function() return {} end
cc.EaseInOut = cc.EaseInOut or function() return {} end
cc.RepeatForever = cc.RepeatForever or function() return {} end
cc.Repeat = cc.Repeat or function() return {} end
cc.Spawn = cc.Spawn or function() return {} end
cc.BezierTo = cc.BezierTo or function() return {} end
cc.BezierBy = cc.BezierBy or function() return {} end
cc.JumpTo = cc.JumpTo or function() return {} end
cc.JumpBy = cc.JumpBy or function() return {} end
cc.Place = cc.Place or function() return {} end
cc.RotateBy = cc.RotateBy or function() return {} end
cc.ScaleBy = cc.ScaleBy or function() return {} end
cc.SkewTo = cc.SkewTo or function() return {} end
cc.SkewBy = cc.SkewBy or function() return {} end
cc.Blink = cc.Blink or function() return {} end
cc.FadeTo = cc.FadeTo or function() return {} end
cc.TintBy = cc.TintBy or function() return {} end
cc.EaseExponentialIn = cc.EaseExponentialIn or function() return {} end
cc.EaseExponentialOut = cc.EaseExponentialOut or function() return {} end
cc.EaseExponentialInOut = cc.EaseExponentialInOut or function() return {} end
cc.EaseSineIn = cc.EaseSineIn or function() return {} end
cc.EaseSineOut = cc.EaseSineOut or function() return {} end
cc.EaseSineInOut = cc.EaseSineInOut or function() return {} end
cc.EaseElasticIn = cc.EaseElasticIn or function() return {} end
cc.EaseElasticOut = cc.EaseElasticOut or function() return {} end
cc.EaseElasticInOut = cc.EaseElasticInOut or function() return {} end
cc.EaseBounceIn = cc.EaseBounceIn or function() return {} end
cc.EaseBounceOut = cc.EaseBounceOut or function() return {} end
cc.EaseBounceInOut = cc.EaseBounceInOut or function() return {} end
cc.EaseBackIn = cc.EaseBackIn or function() return {} end
cc.EaseBackOut = cc.EaseBackOut or function() return {} end
cc.EaseBackInOut = cc.EaseBackInOut or function() return {} end

-- cclog alias
cclog = cclog or print

-- 11. Export polyfill module
return {
  bit = bit,
  unpack = unpack,
  loadstring = loadstring,
  setfenv = setfenv,
  getfenv = getfenv,
}
