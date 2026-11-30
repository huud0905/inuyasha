export class LuaBridge {
  constructor({ readText, log = console.log, api = {} } = {}) {
    this.f = globalThis.fengari;
    if (!this.f) throw new Error('Fengari is not loaded');
    this.readText = readText || this.fetchText;
    this.log = log;
    this.api = api;
    this.missing = new Set();
    this.L = this.f.lauxlib.luaL_newstate();
    this.f.lualib.luaL_openlibs(this.L);
    this.install();
  }

  fetchText(path) {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', path, false);
    xhr.send();
    if (xhr.status !== 200) throw new Error(`${path}: HTTP ${xhr.status}`);
    return xhr.responseText;
  }

  execute(source, name = 'chunk') {
    const { lua, lauxlib, to_luastring, to_jsstring } = this.f;
    const L = this.L;
    let status = lauxlib.luaL_loadbuffer(L, to_luastring(source), null, to_luastring('@' + name));
    if (status === lua.LUA_OK) {
      status = lua.lua_pcall(L, 0, lua.LUA_MULTRET, 0);
    }
    if (status !== lua.LUA_OK) {
      const message = to_jsstring(lua.lua_tostring(L, -1));
      lua.lua_pop(L, 1);
      throw new Error(message);
    }
    lua.lua_settop(L, 0);
  }

  install() {
    const { lua, lauxlib, to_luastring, to_jsstring } = this.f;
    const L = this.L;
    const str = s => to_luastring(s);
    const self = this;

    // Custom require searcher: loads files from public/src/
    lua.lua_pushcfunction(L, function (L) {
      const name = to_jsstring(lauxlib.luaL_checkstring(L, 1));
      if (!/^[\w.\-/]+$/.test(name) || name.includes('..')) {
        lua.lua_pushstring(L, str('\n\tinvalid module name'));
        return 1;
      }
      const base = name.replace(/\./g, '/');
      const suffixes = ['.lua', '/init.lua'];
      for (const suffix of suffixes) {
        const path = 'public/src/' + base + suffix;
        try {
          const src = self.readText(path);
          const bytes = str(src);
          const status = lauxlib.luaL_loadbuffer(L, bytes, bytes.length, str('@' + path));
          if (status !== lua.LUA_OK) return lua.lua_error(L);
          return 1;
        } catch (e) {
          if (!/HTTP 404|ENOENT/.test(String(e))) throw e;
        }
      }
      lua.lua_pushstring(L, str(`\n\tno Lua module '${name}' in public/src`));
      return 1;
    });
    lua.lua_setglobal(L, str('__web_searcher'));

    // Custom print redirect
    lua.lua_pushcfunction(L, function (L) {
      const items = [];
      const top = lua.lua_gettop(L);
      for (let i = 1; i <= top; i++) {
        lauxlib.luaL_tolstring(L, i);
        items.push(to_jsstring(lua.lua_tostring(L, -1)));
        lua.lua_pop(L, 1);
      }
      self.log('[Lua]', ...items);
      return 0;
    });
    lua.lua_setglobal(L, str('print'));

    // Missing API logger
    lua.lua_pushcfunction(L, function (L) {
      const name = to_jsstring(lauxlib.luaL_checkstring(L, 1));
      self.missing.add(name);
      return 0;
    });
    lua.lua_setglobal(L, str('__missing_api'));

    // File reading helper for io and cc.FileUtils
    lua.lua_pushcfunction(L, function (L) {
      const p = to_jsstring(lauxlib.luaL_checkstring(L, 1));
      try {
        const text = self.readText(p);
        lua.lua_pushstring(L, str(text));
        return 1;
      } catch (e) {
        return 0;
      }
    });
    lua.lua_setglobal(L, str('__read_file_text'));

    // Timestamp helper
    lua.lua_pushcfunction(L, function (L) {
      lua.lua_pushnumber(L, Math.floor(Date.now() / 1000));
      return 1;
    });
    lua.lua_setglobal(L, str('__get_timestamp'));

    // MD5 helper
    lua.lua_pushcfunction(L, function (L) {
      const s = to_jsstring(lauxlib.luaL_checkstring(L, 1));
      let hashStr = 'd41d8cd98f00b204e9800998ecf8427e';
      try {
        if (typeof require !== 'undefined') {
          const crypto = require('crypto');
          hashStr = crypto.createHash('md5').update(s).digest('hex');
        }
      } catch (e) {}
      lua.lua_pushstring(L, str(hashStr));
      return 1;
    });
    lua.lua_setglobal(L, str('__md5'));

    // Register web searcher
    this.execute('package.searchers = { package.searchers[1], __web_searcher }; package.loaders = package.searchers', 'searcher');

    // Load Lua 5.1 compatibility polyfills (bit, unpack, loadstring, setfenv)
    try {
      this.execute(this.readText('public/libs/lua_polyfills.lua'), 'lua_polyfills.lua');
    } catch (e) {
      self.log('Warn: lua_polyfills.lua error:', e.message);
    }

    // Comprehensive Cocos2d-x & Quick-Cocos2d-x Shim definitions
    this.execute(`
-- IO and OS Polyfills for browser environment
local virtual_files = {}

-- JSON support
pcall(function()
  local mod = require("cocos.cocos2d.json")
  if type(mod) == "table" then json = mod end
end)

if type(json) ~= "table" or not json.encode then
  json = (type(json) == "table") and json or {}
  json.null = {}
  json.encode = function(val)
    local t = type(val)
    if t == "table" then
      local is_arr = (#val > 0)
      local parts = {}
      if is_arr then
        for i = 1, #val do table.insert(parts, json.encode(val[i])) end
        return "[" .. table.concat(parts, ",") .. "]"
      else
        for k, v in pairs(val) do
          table.insert(parts, string.format("%q:%s", tostring(k), json.encode(v)))
        end
        return "{" .. table.concat(parts, ",") .. "}"
      end
    elseif t == "string" then
      return string.format("%q", val)
    elseif t == "number" or t == "boolean" then
      return tostring(val)
    else
      return "null"
    end
  end
  json.decode = function(s) return {} end
end
cjson = json

-- MD5 modules
local md5_stub = {
  sum = function(s) return __md5 and __md5(tostring(s or "")) or "" end,
  sumhexa = function(s) return __md5 and __md5(tostring(s or "")) or "" end,
  crypt = function(s, k) return s or "" end
}
package.preload["md5Core"] = function() return md5_stub end
package.preload["md5"] = function() return md5_stub end
package.preload["md5.core"] = function() return md5_stub end

io = io or {}
io.open = function(filename, mode)
  mode = mode or "r"
  if string.find(mode, "r") then
    local content = virtual_files[filename]
    if not content and __read_file_text then
      content = __read_file_text(filename)
    end
    if not content then
      return nil, "No such file or directory: " .. tostring(filename)
    end
    local pos = 1
    local handle = {}
    function handle:read(fmt)
      if fmt == "*a" or fmt == "*all" or not fmt then
        local rest = string.sub(content, pos)
        pos = #content + 1
        return rest
      elseif fmt == "*l" or fmt == "*line" then
        if pos > #content then return nil end
        local next_nl = string.find(content, "\\n", pos)
        if not next_nl then
          local rest = string.sub(content, pos)
          pos = #content + 1
          return rest
        else
          local line = string.sub(content, pos, next_nl - 1)
          pos = next_nl + 1
          return line
        end
      end
      return nil
    end
    function handle:seek() return 0 end
    function handle:close() return true end
    function handle:lines()
      return function() return handle:read("*l") end
    end
    return handle
  else
    local buffer = {}
    local handle = {}
    function handle:write(...)
      local args = {...}
      for _, v in ipairs(args) do
        table.insert(buffer, tostring(v))
      end
      virtual_files[filename] = table.concat(buffer)
      return handle
    end
    function handle:flush() end
    function handle:close()
      virtual_files[filename] = table.concat(buffer)
      return true
    end
    return handle
  end
end

io.close = function(f) if f and f.close then return f:close() end end
io.read = function(...) return nil end
io.write = function(...) end
io.flush = function() end
io.type = function(f) return (type(f) == "table" and f.close) and "file" or nil end
io.lines = function(filename)
  local f = io.open(filename, "r")
  if not f then error("cannot open file " .. tostring(filename)) end
  return f:lines()
end

os = os or {}
os.time = os.time or function(t)
  if type(t) == "table" then return 1700000000 end
  return math.floor(__get_timestamp and __get_timestamp() or 1700000000)
end
os.clock = os.clock or function() return 0 end
os.date = os.date or function(fmt, t) return "2026-11-21 22:30:00" end
os.difftime = os.difftime or function(t2, t1) return (t2 or 0) - (t1 or 0) end

math.pow = math.pow or function(a, b) return a ^ b end
math.atan2 = math.atan2 or function(y, x) return math.atan(y, x) end

-- Lua 5.1 compatible math.random (auto floor float inputs)
local orig_random = math.random
math.random = function(m, n)
  if not m then return orig_random() end
  if not n then
    local im = math.floor(m)
    if im < 1 then return 0 end
    return orig_random(im)
  end
  local im = math.floor(m)
  local in_val = math.floor(n)
  if im > in_val then im, in_val = in_val, im end
  if im == in_val then return im end
  return orig_random(im, in_val)
end

-- Fengari does not support lua_gc; polyfill collectgarbage to no-op
collectgarbage = function(opt, ...)
  if opt == "count" then return 1024 end
  return 0
end

-- Safe xpcall wrapper to capture errors without "error in error handling" aborts
local orig_xpcall = xpcall
xpcall = function(fn, errhandler)
  return orig_xpcall(fn, function(err)
    print("================ [LUA RUNTIME ERROR DETECTED] ================")
    print("Message: " .. tostring(err))
    if debug and debug.traceback then
      print("Traceback:")
      print(debug.traceback("", 2))
    end
    print("==============================================================")
    if errhandler then
      local ok, h_err = pcall(errhandler, err)
      if not ok then
        print("[WARN] Error handler failed: " .. tostring(h_err))
      end
    end
    return err
  end)
end

-- Global namespaces
cc = cc or {}
ccui = ccui or {}
sp = sp or {}
ccs = ccs or {}
ccexp = ccexp or {}
display = display or {}
transition = transition or {}
audio = audio or {}
gl = gl or setmetatable({}, {
  __index = function(t, k) return 0 end
})

-- Platform constants
cc.PLATFORM_OS_WINDOWS = 0
cc.PLATFORM_OS_LINUX = 1
cc.PLATFORM_OS_MAC = 2
cc.PLATFORM_OS_ANDROID = 3
cc.PLATFORM_OS_IPHONE = 4
cc.PLATFORM_OS_IPAD = 5
cc.PLATFORM_OS_BLACKBERRY = 6
cc.PLATFORM_OS_NACL = 7
cc.PLATFORM_OS_EMSCRIPTEN = 8
cc.PLATFORM_OS_TIZEN = 9
cc.PLATFORM_OS_WINRT = 10
cc.PLATFORM_OS_WP8 = 11

-- Common global functions
release_print = print
cclog = print


-- 1. Helper geometry and color constructors
cc.p = function(x, y)
  if type(x) == "table" then return { x = x.x or 0, y = x.y or 0 } end
  return { x = x or 0, y = y or 0 }
end

cc.size = function(w, h)
  if type(w) == "table" then return { width = w.width or 0, height = w.height or 0 } end
  return { width = w or 0, height = h or 0 }
end

cc.rect = function(x, y, w, h)
  return { x = x or 0, y = y or 0, width = w or 0, height = h or 0 }
end

cc.c3b = function(r, g, b)
  return { r = r or 255, g = g or 255, b = b or 255 }
end

cc.c4b = function(r, g, b, a)
  return { r = r or 255, g = g or 255, b = b or 255, a = a or 255 }
end

cc.c4f = function(r, g, b, a)
  return { r = r or 1, g = g or 1, b = b or 1, a = a or 1 }
end

-- 2. Generic Node Methods and Class Factory
local NodeMethods = {}
NodeMethods.__index = NodeMethods

function NodeMethods:setPosition(x, y)
  if type(x) == "table" then self._x = x.x or 0; self._y = x.y or 0
  else self._x = x or 0; self._y = y or 0 end
  return self
end
function NodeMethods:getPosition() return self._x or 0, self._y or 0 end
function NodeMethods:getPositionX() return self._x or 0 end
function NodeMethods:getPositionY() return self._y or 0 end
function NodeMethods:setAnchorPoint(x, y)
  if type(x) == "table" then self._ax = x.x or 0.5; self._ay = x.y or 0.5
  else self._ax = x or 0.5; self._ay = y or 0.5 end
  return self
end
function NodeMethods:getAnchorPoint() return { x = self._ax or 0.5, y = self._ay or 0.5 } end
function NodeMethods:setContentSize(w, h)
  if type(w) == "table" then self._w = w.width or 0; self._h = w.height or 0
  else self._w = w or 0; self._h = h or 0 end
  return self
end
function NodeMethods:getContentSize() return { width = self._w or 0, height = self._h or 0 } end
function NodeMethods:setScale(sx, sy) self._sx = sx or 1; self._sy = sy or sx or 1; return self end
function NodeMethods:getScale() return self._sx or 1 end
function NodeMethods:setScaleX(sx) self._sx = sx; return self end
function NodeMethods:setScaleY(sy) self._sy = sy; return self end
function NodeMethods:setRotation(r) self._r = r or 0; return self end
function NodeMethods:getRotation() return self._r or 0 end
function NodeMethods:setVisible(v) self._v = (v ~= false); return self end
function NodeMethods:isVisible() return self._v ~= false end
function NodeMethods:setOpacity(o) self._o = o or 255; return self end
function NodeMethods:getOpacity() return self._o or 255 end
function NodeMethods:setColor(c) self._c = c; return self end
function NodeMethods:getColor() return self._c or { r = 255, g = 255, b = 255 } end
function NodeMethods:setTag(t) self._tag = t; return self end
function NodeMethods:getTag() return self._tag or 0 end
function NodeMethods:setName(n) self._name = n; return self end
function NodeMethods:getName() return self._name or "" end
function NodeMethods:setLocalZOrder(z) self._z = z or 0; return self end
function NodeMethods:getLocalZOrder() return self._z or 0 end
function NodeMethods:setZOrder(z) self._z = z or 0; return self end
function NodeMethods:getZOrder() return self._z or 0 end
function NodeMethods:addChild(child, z, tag)
  if not child then return end
  table.insert(self._children, child)
  child._parent = self
  if z then child:setLocalZOrder(z) end
  if tag then child:setTag(tag) end
  return self
end
function NodeMethods:removeChild(child)
  for i, c in ipairs(self._children) do
    if c == child then
      table.remove(self._children, i)
      child._parent = nil
      break
    end
  end
end
function NodeMethods:removeFromParent()
  if self._parent then self._parent:removeChild(self) end
end
function NodeMethods:removeAllChildren() self._children = {} end
function NodeMethods:getChildren() return self._children end
function NodeMethods:getParent() return self._parent end
function NodeMethods:runAction(act) return act end
function NodeMethods:stopAction(act) end
function NodeMethods:stopAllActions() end
function NodeMethods:scheduleUpdateWithPriorityLua(fn, p) end
function NodeMethods:scheduleUpdate() end
function NodeMethods:unscheduleUpdate() end
function NodeMethods:registerScriptHandler(fn) end
function NodeMethods:unregisterScriptHandler() end
function NodeMethods:setTouchEnabled(b) self._touch = b end
function NodeMethods:isTouchEnabled() return self._touch == true end
function NodeMethods:addTouchEventListener(fn) self._touchFn = fn end
function NodeMethods:addClickEventListener(fn) self._clickFn = fn end
function NodeMethods:setString(s) self._text = tostring(s or "") end
function NodeMethods:getString() return self._text or "" end
function NodeMethods:loadTexture(path, texType) self._texture = path end
function NodeMethods:setTitleText(t) self._titleText = t end
function NodeMethods:getTitleText() return self._titleText or "" end
function NodeMethods:setAnimation(track, anim, loop)
  self._curAnim = anim
  return { trackIndex = track or 0, animation = { name = anim } }
end
function NodeMethods:addAnimation(track, anim, loop, delay)
  return { trackIndex = track or 0, animation = { name = anim } }
end
function NodeMethods:setSkin(skin) self._skin = skin end

local function make_class(name, extra)
  local cls = { _className = name }
  cls.__index = function(tbl, key)
    if extra and extra[key] ~= nil then return extra[key] end
    if NodeMethods[key] ~= nil then return NodeMethods[key] end
    return function(self, ...) return self end
  end
  cls.create = function(...)
    local inst = {
      _className = name,
      _children = {},
      _x = 0, _y = 0, _w = 0, _h = 0, _sx = 1, _sy = 1, _r = 0, _o = 255, _v = true
    }
    setmetatable(inst, cls)
    if extra and extra._init then extra._init(inst, ...) end
    return inst
  end
  cls.new = function(...)
    return cls.create(...)
  end
  cls.getInstance = function()
    local inst = rawget(cls, "_instance")
    if not inst then
      inst = cls.create()
      rawset(cls, "_instance", inst)
    end
    return inst
  end
  setmetatable(cls, {
    __index = function(tbl, key)
      if string.sub(tostring(key), 1, 1) == "_" then return nil end
      if extra and extra[key] ~= nil then return extra[key] end
      return function(...) return cls end
    end
  })
  return cls
end

-- 3. Core Cocos2d-x Classes
cc.Application = make_class("cc.Application", {
  getTargetPlatform = function() return cc.PLATFORM_OS_WINDOWS end
})
cc.Node = make_class("cc.Node")
cc.Scene = make_class("cc.Scene")
cc.Layer = make_class("cc.Layer")
cc.LayerColor = make_class("cc.LayerColor")
cc.LayerGradient = make_class("cc.LayerGradient")
cc.Sprite = make_class("cc.Sprite", {
  createWithSpriteFrameName = function(name) return cc.Sprite.create(name) end
})
cc.Scale9Sprite = make_class("cc.Scale9Sprite")
cc.Label = make_class("cc.Label", {
  createWithTTF = function(...) return cc.Label.create(...) end,
  createWithSystemFont = function(...) return cc.Label.create(...) end
})
cc.LabelTTF = make_class("cc.LabelTTF")
cc.LabelBMFont = make_class("cc.LabelBMFont")
cc.Menu = make_class("cc.Menu")
cc.MenuItem = make_class("cc.MenuItem")
cc.MenuItemImage = make_class("cc.MenuItemImage")
cc.MenuItemLabel = make_class("cc.MenuItemLabel")
cc.MenuItemSprite = make_class("cc.MenuItemSprite")
cc.DrawNode = make_class("cc.DrawNode", {
  setLineWidth = function(self, w) self._lineWidth = w or 1 end,
  drawLine = function(self, origin, dest, color)
    self._drawOps = self._drawOps or {}
    table.insert(self._drawOps, { kind = "line", origin = origin, dest = dest, color = color, width = self._lineWidth or 2 })
  end,
  drawSegment = function(self, from, to, radius, color)
    self._drawOps = self._drawOps or {}
    table.insert(self._drawOps, { kind = "line", origin = from, dest = to, color = color, width = (radius or 1) * 2 })
  end,
  drawDot = function(self, pos, radius, color) end,
  drawRect = function(self, origin, dest, color) end,
  drawSolidRect = function(self, origin, dest, color) end,
  drawPolygon = function(self, verts, count, fillColor, borderWidth, borderColor) end,
  clear = function(self) self._drawOps = {} end
})
cc.ClippingNode = make_class("cc.ClippingNode")
cc.ParallaxNode = make_class("cc.ParallaxNode")
cc.ProgressTimer = make_class("cc.ProgressTimer")
cc.ParticleSystem = make_class("cc.ParticleSystem")
cc.ParticleSystemQuad = make_class("cc.ParticleSystemQuad")

-- 4. Director & Singletons
cc.Director = make_class("cc.Director", {
  runWithScene = function(self, scene) self._runningScene = scene end,
  replaceScene = function(self, scene) self._runningScene = scene end,
  pushScene = function(self, scene) self._runningScene = scene end,
  popScene = function(self) end,
  getRunningScene = function(self)
    if not self._runningScene then self._runningScene = cc.Scene.create() end
    return self._runningScene
  end,
  getWinSize = function(self) return { width = 1136, height = 640 } end,
  getVisibleSize = function(self) return { width = 1136, height = 640 } end,
  getVisibleOrigin = function(self) return { x = 0, y = 0 } end,
  getOpenGLView = function(self)
    return {
      getDesignResolutionSize = function() return { width = 1136, height = 640 } end,
      setDesignResolutionSize = function() end,
      getFrameSize = function() return { width = 1136, height = 640 } end
    }
  end,
  getScheduler = function(self)
    return {
      scheduleScriptFunc = function(s, fn, interval, paused) return 1 end,
      unscheduleScriptEntry = function(s, id) end
    }
  end,
  setDisplayStats = function() end,
  setAnimationInterval = function() end
})

cc.SpriteFrameCache = make_class("cc.SpriteFrameCache", {
  addSpriteFrames = function(self, plist, png) end,
  getSpriteFrame = function(self, name) return {} end,
  removeSpriteFrames = function(self) end,
  removeSpriteFramesFromFile = function(self, plist) end
})

cc.TextureCache = make_class("cc.TextureCache", {
  addImage = function(self, path) return {} end,
  removeTextureForKey = function(self, path) end,
  removeAllTextures = function(self) end
})

cc.FileUtils = make_class("cc.FileUtils", {
  getWritablePath = function(self) return "public/writeable/" end,
  isFileExist = function(self, path)
    if virtual_files[path] then return true end
    if __read_file_text and __read_file_text(path) then return true end
    return false
  end,
  isDirectoryExist = function(self, path) return true end,
  getStringFromFile = function(self, path)
    if virtual_files[path] then return virtual_files[path] end
    if __read_file_text then
      local t = __read_file_text(path)
      if t then return t end
    end
    return ""
  end,
  fullPathForFilename = function(self, path) return path end,
  addSearchPath = function(self, path) end
})

cc.UserDefault = make_class("cc.UserDefault", {
  getStringForKey = function(self, k, def) return def or "" end,
  setStringForKey = function(self, k, v) end,
  getIntegerForKey = function(self, k, def) return def or 0 end,
  setIntegerForKey = function(self, k, v) end,
  getBoolForKey = function(self, k, def) return def or false end,
  setBoolForKey = function(self, k, v) end,
  flush = function(self) end
})

-- 5. Actions
local function make_action(name)
  local act = { _actionName = name }
  act.__index = act
  act.create = function(...)
    local inst = { _actionName = name, args = {...} }
    setmetatable(inst, act)
    return inst
  end
  return act
end

cc.Action = make_action("cc.Action")
cc.FiniteTimeAction = make_action("cc.FiniteTimeAction")
cc.ActionInstant = make_action("cc.ActionInstant")
cc.ActionInterval = make_action("cc.ActionInterval")
cc.MoveTo = make_action("cc.MoveTo")
cc.MoveBy = make_action("cc.MoveBy")
cc.ScaleTo = make_action("cc.ScaleTo")
cc.ScaleBy = make_action("cc.ScaleBy")
cc.RotateTo = make_action("cc.RotateTo")
cc.RotateBy = make_action("cc.RotateBy")
cc.FadeIn = make_action("cc.FadeIn")
cc.FadeOut = make_action("cc.FadeOut")
cc.FadeTo = make_action("cc.FadeTo")
cc.TintTo = make_action("cc.TintTo")
cc.TintBy = make_action("cc.TintBy")
cc.DelayTime = make_action("cc.DelayTime")
cc.Sequence = make_action("cc.Sequence")
cc.Spawn = make_action("cc.Spawn")
cc.Repeat = make_action("cc.Repeat")
cc.RepeatForever = make_action("cc.RepeatForever")
cc.CallFunc = make_action("cc.CallFunc")
cc.RemoveSelf = make_action("cc.RemoveSelf")
cc.Show = make_action("cc.Show")
cc.Hide = make_action("cc.Hide")
cc.Blink = make_action("cc.Blink")
cc.BezierTo = make_action("cc.BezierTo")
cc.BezierBy = make_action("cc.BezierBy")
cc.JumpTo = make_action("cc.JumpTo")
cc.JumpBy = make_action("cc.JumpBy")

-- 6. UI Widgets & Spine
ccui.Widget = make_class("ccui.Widget")
ccui.Button = make_class("ccui.Button")
ccui.ImageView = make_class("ccui.ImageView")
ccui.Text = make_class("ccui.Text")
ccui.Layout = make_class("ccui.Layout")
ccui.ScrollView = make_class("ccui.ScrollView")
ccui.ListView = make_class("ccui.ListView", {
  pushBackCustomItem = function(self, item) self:addChild(item) end,
  insertCustomItem = function(self, item, idx) self:addChild(item) end,
  removeItem = function(self, idx) end,
  removeAllItems = function(self) self:removeAllChildren() end,
  getItems = function(self) return self._children end
})
ccui.LoadingBar = make_class("ccui.LoadingBar", {
  setPercent = function(self, p) self._p = p end,
  getPercent = function(self) return self._p or 0 end
})
sp.SkeletonAnimation = make_class("sp.SkeletonAnimation")

-- 7. Audio
SimpleAudioEngine = make_class("SimpleAudioEngine", {
  playMusic = function(self, path, loop) end,
  stopMusic = function(self) end,
  pauseMusic = function(self) end,
  resumeMusic = function(self) end,
  playEffect = function(self, path, loop) return 1 end,
  stopEffect = function(self, id) end,
  stopAllEffects = function(self) end,
  preloadMusic = function(self, path) end,
  preloadEffect = function(self, path) end,
  setMusicVolume = function(self, v) end,
  setEffectsVolume = function(self, v) end
})
cc.SimpleAudioEngine = SimpleAudioEngine

-- 8. Quick-Cocos2d-x display & transition & audio
display = {
  width = 1136, height = 640,
  cx = 568, cy = 320,
  c_left = 0, c_right = 1136, c_top = 640, c_bottom = 0,
  left = 0, right = 1136, top = 640, bottom = 0,
  widthInPixels = 1136, heightInPixels = 640,
  CENTER = 1, LEFT_TOP = 2, TOP_CENTER = 3, RIGHT_TOP = 4,
  CENTER_LEFT = 5, CENTER_RIGHT = 6, LEFT_BOTTOM = 7,
  BOTTOM_CENTER = 8, RIGHT_BOTTOM = 9, LEFT_CENTER = 5,
  newScene = function(name) return cc.Scene.create() end,
  newLayer = function() return cc.Layer.create() end,
  newNode = function() return cc.Node.create() end,
  newSprite = function(path, x, y)
    local s = cc.Sprite.create(path)
    if x and y then s:setPosition(x, y) end
    return s
  end,
  addSpriteFrames = function(plist, png) cc.SpriteFrameCache:getInstance():addSpriteFrames(plist, png) end,
  removeSpriteFrames = function(plist, png) end,
  replaceScene = function(scene) cc.Director:getInstance():replaceScene(scene) end,
  runWithScene = function(scene) cc.Director:getInstance():runWithScene(scene) end,
  getRunningScene = function() return cc.Director:getInstance():getRunningScene() end
}

transition = {
  moveTo = function(node, args) return node:runAction(cc.MoveTo.create(args.time or 0, cc.p(args.x or 0, args.y or 0))) end,
  scaleTo = function(node, args) return node:runAction(cc.ScaleTo.create(args.time or 0, args.scale or 1)) end,
  fadeIn = function(node, args) return node:runAction(cc.FadeIn.create(args.time or 0)) end,
  fadeOut = function(node, args) return node:runAction(cc.FadeOut.create(args.time or 0)) end,
  execute = function(node, action, args) return node:runAction(action) end,
  stopTarget = function(node) node:stopAllActions() end
}

audio = {
  playMusic = function(path, loop) SimpleAudioEngine:getInstance():playMusic(path, loop) end,
  stopMusic = function() SimpleAudioEngine:getInstance():stopMusic() end,
  playSound = function(path, loop) return SimpleAudioEngine:getInstance():playEffect(path, loop) end,
  stopSound = function(handle) SimpleAudioEngine:getInstance():stopEffect(handle) end,
  preloadMusic = function(path) end,
  preloadSound = function(path) end
}

-- 9. MoqiKaka Platform & Custom Native Bindings
IPlatform = make_class("IPlatform", {
  getConfigItem = function(_, key)
    local t = { Debug = "1", ProjectName = "Inuyasha", Version = "1", PartnerID = "1" }
    return t[key] or ""
  end,
  dump = function(_, s) print(s) end,
  setConfigItems = function() end,
  onEnter = function() end
})

LocalData = make_class("LocalData", {
  addErrorInfo = function(self, ...) print("[LocalData:addErrorInfo]", ...) end,
  getInstance = function(self) return self end
})

ManageCenter = make_class("ManageCenter", {
  getInstance = function(self) return self end
})

AccountManage = make_class("AccountManage", {
  getInstance = function(self) return self end
})

CommunicationDataEncodeClass = make_class("CommunicationDataEncodeClass")

MQHandlerHelper = make_class("MQHandlerHelper", {
  getInstance = function(self) return self end
})

ScrollSprite = make_class("ScrollSprite")

TextUtils = make_class("TextUtils")
CUtils = make_class("CUtils")
Http = make_class("Http")
Socket = make_class("Socket")
WebSocket = make_class("WebSocket")
CCHttpRequest = make_class("CCHttpRequest")
XlsData = make_class("XlsData")
MD5 = make_class("MD5")
Base64 = make_class("Base64")

-- 10. Dynamic Fallback Metatable for cc and ccui
local function make_namespace_fallback(ns_name, ns_table)
  local mt = {
    __index = function(tbl, key)
      local full_name = ns_name .. "." .. tostring(key)
      __missing_api(full_name)
      local cls = make_class(full_name)
      rawset(tbl, key, cls)
      return cls
    end
  }
  setmetatable(ns_table, mt)
end

make_namespace_fallback("cc", cc)
make_namespace_fallback("ccui", ccui)
make_namespace_fallback("sp", sp)
make_namespace_fallback("ccs", ccs)
make_namespace_fallback("ccexp", ccexp)
`, 'cocos-shim-bootstrap');
  }

  runMain() {
    this.execute(this.readText('public/src/main.lua'), 'main.lua');
  }

  getSceneGraph() {
    const { lua, to_luastring, to_jsstring } = this.f;
    const L = this.L;
    this.execute(`
      local function serializeNode(node)
        if type(node) ~= "table" then return nil end
        local res = {
          className = node._className or "Node",
          x = (type(node._x) == "number") and node._x or 0,
          y = (type(node._y) == "number") and node._y or 0,
          w = (type(node._w) == "number") and node._w or 0,
          h = (type(node._h) == "number") and node._h or 0,
          scaleX = (type(node._sx) == "number") and node._sx or 1,
          scaleY = (type(node._sy) == "number") and node._sy or 1,
          rotation = (type(node._r) == "number") and node._r or 0,
          opacity = (type(node._o) == "number") and node._o or 255,
          visible = (node._v ~= false),
          texture = (type(node._texture) == "string") and node._texture or nil,
          text = (type(node._text) == "string") and node._text or nil,
          titleText = (type(node._titleText) == "string") and node._titleText or nil,
          anim = (type(node._curAnim) == "string") and node._curAnim or nil,
          children = {}
        }
        for _, child in ipairs(node._children or {}) do
          if type(child) == "table" then
            local sChild = serializeNode(child)
            if sChild then table.insert(res.children, sChild) end
          end
        end
        return res
      end
      local scene = cc.Director:getInstance():getRunningScene()
      __scene_graph_json = json.encode(serializeNode(scene))
    `);
    lua.lua_getglobal(L, to_luastring('__scene_graph_json'));
    const jsonStr = to_jsstring(lua.lua_tostring(L, -1));
    lua.lua_pop(L, 1);
    return JSON.parse(jsonStr || '{}');
  }
}
