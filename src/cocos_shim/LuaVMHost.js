// Round 28d LuaVMHost on-demand fallback SHA-256 6e587f6612fbef1aa55cff290db760c6570bc023dc04917c796a3884a3e7f062
import { LuaBridge } from './LuaBridge.js?v=20261202r166';

/*
 * LuaVMHost reuses the Cocos bootstrap in LuaBridge. Call preloadManifest()
 * before runMain() or any execute() that requires application modules.
 *
 * Usage:
 *   const vm = new LuaVMHost();
 *   await vm.preloadManifest();
 *   vm.runMain();
 */

// --- ANTI-SPAM / LOGGING CONTROLS ---
let logCount = 0;
const MAX_LOGS = 200;
// Regex nhận diện lỗi Lua cần báo cáo ra ngoài
const LUA_ERROR_REPORT_RE = /\[SCENE\].*error|\[LUA ERROR\]|attempt to (index|call|compare|perform|concatenate)|stack traceback/i;

function shouldSuppressLog(message, isError = false) {
  const str = String(message || '');
  if (/^\s*\*+\s*$/.test(str) || /was deprecated please use|deprecated/i.test(str)) {
    return true;
  }
  if (
    isError ||
    /error|exception|nil value|attempt to|message:|traceback|\[scene\]|出错|warn/i.test(str)
  ) {
    return false;
  }
  if (logCount >= MAX_LOGS) {
    return true;
  }
  logCount++;
  return false;
}

function normalizePath(value) {
  return String(value || '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
}

function cacheKeys(path, moduleName) {
  const original = String(path || '');
  const normalized = normalizePath(original);
  const relative = normalized.replace(/^public\/src\//i, '').replace(/^src\//i, '');
  const keys = new Set([
    original,
    normalized,
    relative,
    `src/${relative}`,
    `public/src/${relative}`,
  ]);

  if (/\.lua$/i.test(relative)) {
    const withoutExtension = relative.replace(/\.lua$/i, '');
    keys.add(withoutExtension.replace(/\//g, '.'));
    if (/\/init$/i.test(withoutExtension)) {
      keys.add(withoutExtension.replace(/\/init$/i, '').replace(/\//g, '.'));
    }
  }

  if (moduleName) keys.add(String(moduleName));

  for (const key of [...keys]) {
    keys.add(key.toLowerCase());
  }
  return keys;
}

// Synchronous MD5 over UTF-8 bytes. Web Crypto does not expose MD5.
function md5(text) {
  const bytes = new TextEncoder().encode(String(text));
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(bytes);
  buffer[bytes.length] = 0x80;

  const view = new DataView(buffer.buffer);
  const bitLength = bytes.length * 8;
  view.setUint32(paddedLength - 8, bitLength >>> 0, true);
  view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000), true);

  const shifts = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const constants = Array.from(
    { length: 64 },
    (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0,
  );
  const rotate = (x, n) => ((x << n) | (x >>> (32 - n))) >>> 0;

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLength; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;

    for (let i = 0; i < 64; i++) {
      let f;
      let g;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }

      const word = view.getUint32(offset + g * 4, true);
      const next = (b + rotate((a + f + constants[i] + word) >>> 0, shifts[i])) >>> 0;
      a = d;
      d = c;
      c = b;
      b = next;
    }

    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  return [a0, b0, c0, d0]
    .map(word => [0, 8, 16, 24]
      .map(shift => ((word >>> shift) & 0xff).toString(16).padStart(2, '0'))
      .join(''))
    .join('');
}

const HOST_BOOTSTRAP = String.raw`
__host_json_encode = (type(json) == "table" and type(json.encode) == "function") and json.encode or nil

-- Keep these native functions private to the closures below.
local read_file = __host_read_file
local write_file = __host_write_file
local file_exists = __host_file_exists
local remove_file = __host_remove_file
local rename_file = __host_rename_file
local add_search_path = __host_add_search_path
local hash_md5 = __host_md5
local warn_missing = __missing_api

unpack = unpack or table.unpack
loadstring = loadstring or load
package.loaders = package.searchers or package.loaders
math.mod = math.mod or function(a, b) return a % b end
math.pow = math.pow or function(a, b) return a ^ b end
math.atan2 = math.atan2 or function(y, x) return math.atan(y, x) end
table.maxn = table.maxn or function(t)
  local n = 0
  for k in pairs(t) do
    if type(k) == "number" and k > n then n = k end
  end
  return n
end
table.max = table.max or table.maxn

if not setfenv then
  function setfenv(fn, env)
    if type(fn) == "number" then fn = debug.getinfo(fn + 1, "f").func end
    local i = 1
    while true do
      local name = debug.getupvalue(fn, i)
      if not name then break end
      if name == "_ENV" then debug.setupvalue(fn, i, env); break end
      i = i + 1
    end
    return fn
  end
end

if not getfenv then
  function getfenv(fn)
    if type(fn) == "number" then fn = debug.getinfo(fn + 1, "f").func end
    local i = 1
    while true do
      local name, value = debug.getupvalue(fn, i)
      if not name then break end
      if name == "_ENV" then return value end
      i = i + 1
    end
    return _G
  end
end

package.seeall = package.seeall or function(m)
  setmetatable(m, { __index = _G })
end

if not module then
  function module(modname, ...)
    local ns = package.loaded[modname]
    if type(ns) ~= "table" then
      ns = rawget(_G, modname)
      if type(ns) ~= "table" then
        ns = {}
      end
      package.loaded[modname] = ns
      rawset(_G, modname, ns)
    end
    ns._NAME = modname
    ns._M = ns
    ns._PACKAGE = tostring(modname):match("^(.*)%.") or ""
    setmetatable(ns, { __index = _G })
    for i = 1, select("#", ...) do
      local opt = select(i, ...)
      if type(opt) == "function" then
        pcall(opt, ns)
      end
    end
  end
end

local mask = 0xffffffff
local function unsigned(n) return math.floor(tonumber(n) or 0) & mask end
local function signed(n)
  n = unsigned(n)
  if n >= 0x80000000 then return n - 0x100000000 end
  return n
end
local function shift(n) return math.floor(tonumber(n) or 0) & 31 end
bit = {}
function bit.tobit(x) return signed(x) end
function bit.band(a, ...)
  local result = unsigned(a)
  for i = 1, select("#", ...) do result = result & unsigned(select(i, ...)) end
  return signed(result)
end
function bit.bor(a, ...)
  local result = unsigned(a)
  for i = 1, select("#", ...) do result = result | unsigned(select(i, ...)) end
  return signed(result)
end
function bit.bxor(a, ...)
  local result = unsigned(a)
  for i = 1, select("#", ...) do result = result ~ unsigned(select(i, ...)) end
  return signed(result)
end
function bit.bnot(x) return signed(~unsigned(x)) end
function bit.lshift(x, n) return signed(unsigned(x) << shift(n)) end
function bit.rshift(x, n) return signed(unsigned(x) >> shift(n)) end
function bit.arshift(x, n)
  local count = shift(n)
  local value = unsigned(x)
  if count == 0 then return signed(value) end
  if value >= 0x80000000 then
    return signed((value >> count) | (mask << (32 - count)))
  end
  return signed(value >> count)
end
function bit.rol(x, n)
  n = shift(n)
  if n == 0 then return signed(x) end
  return signed((unsigned(x) << n) | (unsigned(x) >> (32 - n)))
end
function bit.ror(x, n)
  n = shift(n)
  if n == 0 then return signed(x) end
  return signed((unsigned(x) >> n) | (unsigned(x) << (32 - n)))
end
function bit.bswap(x)
  x = unsigned(x)
  return signed(((x & 0xff) << 24) | ((x & 0xff00) << 8)
    | ((x >> 8) & 0xff00) | ((x >> 24) & 0xff))
end
function bit.tohex(x, n)
  n = n or 8
  local upper = n < 0
  n = math.min(math.abs(math.floor(n)), 8)
  if n == 0 then return "" end
  local result = string.format("%08x", unsigned(x))
  result = result:sub(9 - n)
  return upper and result:upper() or result
end
package.loaded.bit = bit
package.preload.bit = function() return bit end

-- File contents are byte strings. All handles share the host's virtual FS.
io = io or {}
function io.open(path, mode)
  path = tostring(path)
  mode = mode or "r"
  local base = mode:sub(1, 1)
  local update = mode:find("+", 1, true) ~= nil
  if base ~= "r" and base ~= "w" and base ~= "a" then
    return nil, "invalid file mode"
  end

  local content = read_file(path)
  if base == "r" and content == nil then
    return nil, "No such file or directory: " .. path
  end
  if base == "w" then content = ""; write_file(path, content) end
  if content == nil then content = ""; write_file(path, content) end

  local pos = base == "a" and #content or 0
  local closed = false
  local handle = {}
  local function check()
    if closed then error("attempt to use a closed file", 2) end
  end
  local function read_one(format)
    format = format or "*l"
    if type(format) == "number" then
      if format < 0 then error("invalid read length", 3) end
      if format == 0 then return pos < #content and "" or nil end
      if pos >= #content then return nil end
      local result = content:sub(pos + 1, pos + format)
      pos = pos + #result
      return result
    end
    if format == "*a" or format == "a" or format == "*all" then
      local result = content:sub(pos + 1)
      pos = #content
      return result
    end
    if format == "*l" or format == "l" or format == "*line"
        or format == "*L" or format == "L" then
      if pos >= #content then return nil end
      local newline = content:find("\n", pos + 1, true)
      local include = format == "*L" or format == "L"
      local last = newline and (include and newline or newline - 1) or #content
      local result = content:sub(pos + 1, last)
      pos = newline or #content
      return result
    end
    if format == "*n" or format == "n" then
      local rest = content:sub(pos + 1)
      local token = rest:match("^%s*([+-]?%d+%.?%d*[eE][+-]?%d+)")
        or rest:match("^%s*([+-]?%d+%.?%d*)")
        or rest:match("^%s*([+-]?%.%d+)")
      if not token then return nil end
      local prefix = rest:match("^(%s*)") or ""
      pos = pos + #prefix + #token
      return tonumber(token)
    end
    error("invalid format", 3)
  end
  function handle:read(...)
    check()
    if base ~= "r" and not update then return nil, "file is not readable" end
    if select("#", ...) == 0 then return read_one("*l") end
    local values = {}
    for i = 1, select("#", ...) do
      local value = read_one(select(i, ...))
      if value == nil then
        if i == 1 then return nil end
        break
      end
      values[#values + 1] = value
    end
    return table.unpack(values)
  end
  function handle:write(...)
    check()
    if base == "r" and not update then return nil, "file is not writable" end
    if base == "a" then pos = #content end
    for i = 1, select("#", ...) do
      local value = select(i, ...)
      if type(value) ~= "string" and type(value) ~= "number" then
        error("string expected", 2)
      end
      value = tostring(value)
      if pos > #content then content = content .. string.rep("\0", pos - #content) end
      content = content:sub(1, pos) .. value .. content:sub(pos + #value + 1)
      pos = pos + #value
    end
    write_file(path, content)
    return self
  end
  function handle:seek(whence, offset)
    check()
    whence, offset = whence or "cur", offset or 0
    local origin = whence == "set" and 0
      or whence == "cur" and pos
      or whence == "end" and #content
    if origin == nil then return nil, "invalid seek mode" end
    local next_pos = origin + offset
    if next_pos < 0 then return nil, "invalid seek position" end
    pos = next_pos
    return pos
  end
  function handle:flush() check(); return true end
  function handle:close()
    if closed then return nil, "file is already closed" end
    closed = true
    return true
  end
  function handle:lines(...)
    check()
    local formats = {...}
    return function()
      if #formats == 0 then return self:read("*l") end
      return self:read(table.unpack(formats))
    end
  end
  function handle:_isClosed() return closed end
  return handle
end
io.close = function(f) return f:close() end
io.type = function(f)
  if type(f) ~= "table" or type(f._isClosed) ~= "function" then return nil end
  return f:_isClosed() and "closed file" or "file"
end
io.lines = function(path, ...)
  local file, err = io.open(path, "r")
  if not file then error(err, 2) end
  local formats = {...}
  return function()
    local value
    if #formats == 0 then value = file:read("*l")
    else value = file:read(table.unpack(formats)) end
    if value == nil then file:close() end
    return value
  end
end
os = os or {}
os.remove = function(path)
  if remove_file(tostring(path)) then return true end
  return nil, "No such file or directory"
end
os.rename = function(old, new)
  if rename_file(tostring(old), tostring(new)) then return true end
  return nil, "No such file or directory"
end

local file_utils = {}
function file_utils:getFileData(path, mode) return read_file(tostring(path)) or "" end
function file_utils:getStringFromFile(path) return read_file(tostring(path)) or "" end
function file_utils:getDataFromFile(path) return read_file(tostring(path)) or "" end
function file_utils:getFileData(path) return read_file(tostring(path)) or "" end
function file_utils:writeFileData(path, data)
  return write_file(tostring(path), tostring(data or ""))
end
function file_utils:writeStringToFile(data, path)
  return write_file(tostring(path), tostring(data or ""))
end
function file_utils:isFileExist(path) return file_exists(tostring(path)) end
function file_utils:getWritablePath() return "/virtual_save/" end
function file_utils:fullPathForFilename(path) return path end
function file_utils:addSearchPath(path) add_search_path(tostring(path)); return true end
setmetatable(file_utils, {
  __index = function(t, k)
    return function(self, ...) return "" end
  end
})
cc = cc or {}
ccui = ccui or {}
sp = sp or {}
cc.FileUtils = { getInstance = function() return file_utils end }
FileUtils = cc.FileUtils

local dummy_texture = {
  getContentSize = function() return { width = 64, height = 64 } end,
  getContentSizeInPixels = function() return { width = 64, height = 64 } end,
  getPixelsWide = function() return 64 end,
  getPixelsHigh = function() return 64 end,
  getName = function() return 1 end,
  setAliasTexParameters = function() end,
  setAntiAliasTexParameters = function() end,
  retain = function() end,
  release = function() end
}
setmetatable(dummy_texture, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

local texture_cache_instance = {
  addImage = function(self, path)
    return setmetatable({ _texture = tostring(path or "") }, { __index = dummy_texture })
  end,
  addImageAsync = function(self, path, cb)
    local tex = setmetatable({ _texture = tostring(path or "") }, { __index = dummy_texture })
    if type(cb) == "function" then cb(tex) end
    return tex
  end,
  getTextureForKey = function(self, key)
    return setmetatable({ _texture = tostring(key or "") }, { __index = dummy_texture })
  end,
  reloadTexture = function(self, key) return true end,
  removeTexture = function() end,
  removeTextureForKey = function() end,
  removeUnusedTextures = function() end,
  removeAllTextures = function() end,
  getCachedTextureInfo = function() return "" end
}
setmetatable(texture_cache_instance, {
  __index = function(t, k)
    if type(k) == "string" and (string.sub(k, 1, 1) == "_" or string.sub(k, -6) == "Handle" or string.match(k, "^m[A-Z]")) then
      return nil
    end
    return function(self, ...) return self end
  end
})

local function extract_tex(val)
  if type(val) == "string" and val ~= "" then return val end
  if type(val) == "table" then
    if type(rawget(val, "_texture")) == "string" and rawget(val, "_texture") ~= "" then
      return rawget(val, "_texture")
    end
  end
  return nil
end

local function strip_self(first, ...)
  if type(first) == "table" then return ... end
  return first, ...
end

local function first_string_arg(first, ...)
  local a = strip_self(first, ...)
  if type(a) == "string" then return a end
  if type(a) == "table" and type(rawget(a, "_texture")) == "string" then return rawget(a, "_texture") end
  return nil
end

if type(NodeMethods) == "table" then
  function NodeMethods:setTexture(tex)
    local t = extract_tex(tex)
    if t then self._texture = t end
    return self
  end
  function NodeMethods:setSpriteFrame(frame)
    local t = extract_tex(frame)
    if t then self._texture = t end
    return self
  end
  function NodeMethods:setDisplayFrame(frame) return self:setSpriteFrame(frame) end
  function NodeMethods:initWithFile(path)
    local t = extract_tex(path)
    if t then self._texture = t end
    return self
  end
  function NodeMethods:initWithTexture(tex)
    local t = extract_tex(tex)
    if t then self._texture = t end
    return self
  end
  function NodeMethods:initWithSpriteFrame(frame)
    local t = extract_tex(frame)
    if t then self._texture = t end
    return self
  end
  function NodeMethods:initWithSpriteFrameName(name)
    local t = extract_tex(name)
    if t then self._texture = t end
    return self
  end
  function NodeMethods:loadTexture(path)
    local t = extract_tex(path)
    if t then self._texture = t end
    return self
  end
  function NodeMethods:loadTextures(normal, selected, disabled)
    local n = extract_tex(normal)
    local s = extract_tex(selected)
    if n then self._texture = n end
    if s then self._selectedTexture = s end
    return self
  end
  function NodeMethods:loadTextureNormal(normal)
    local n = extract_tex(normal)
    if n then self._texture = n end
    return self
  end
  function NodeMethods:setNormalImage(node)
    local t = extract_tex(node)
    if t then self._texture = t end
    if type(node) == "table" then self:addChild(node) end
    return self
  end
  function NodeMethods:registerScriptHandler(fn)
    self._scriptHandler = fn
    if type(fn) == "function" then
      pcall(fn, "enter")
      pcall(fn, "enterTransitionFinish")
    end
    return self
  end

  local orig_addChild = NodeMethods.addChild
  function NodeMethods:addChild(child, ...)
    if type(orig_addChild) == "function" then
      orig_addChild(self, child, ...)
    else
      self._children = self._children or {}
      table.insert(self._children, child)
    end
    if type(child) == "table" then
      if type(child.onEnter) == "function" then
        pcall(child.onEnter, child)
      end
      if type(child.onEnterTransitionFinish) == "function" then
        pcall(child.onEnterTransitionFinish, child)
      end
      if type(child._scriptHandler) == "function" then
        pcall(child._scriptHandler, "enter")
        pcall(child._scriptHandler, "enterTransitionFinish")
      end
    end
    return self
  end
end

local function wrap_texture_creator(cls)
  if type(cls) ~= "table" then return end
  local orig_create = cls.create
  local function creator(first, ...)
    local inst = (type(orig_create) == "function") and orig_create(first, ...) or (cc.Node and cc.Node.create and cc.Node.create() or {})
    if type(inst) ~= "table" then inst = {} end
    local arg1, arg2 = strip_self(first, ...)
    local tex = extract_tex(arg1)
    if tex and tex ~= "" then
      rawset(inst, "_texture", tex)
    elseif type(arg1) == "table" then
      if type(inst.addChild) == "function" then
        pcall(inst.addChild, inst, arg1)
      end
    end
    if arg2 then
      local selTex = extract_tex(arg2)
      if selTex and selTex ~= "" then rawset(inst, "_selectedTexture", selTex) end
    end
    return inst
  end
  cls.create = creator
  cls.createWithTexture = creator
  cls.createWithSpriteFrame = creator
  cls.createWithSpriteFrameName = creator
end

wrap_texture_creator(cc.Sprite)
wrap_texture_creator(cc.Scale9Sprite)
wrap_texture_creator(ccui.ImageView)
wrap_texture_creator(ccui.Scale9Sprite)
wrap_texture_creator(ccui.Button)
wrap_texture_creator(ccui.LoadingBar)

cc.MenuItemImage = cc.MenuItemImage or {}
if not cc.MenuItemImage.create then
  cc.MenuItemImage.create = function() return cc.Node and cc.Node.create and cc.Node.create() or {} end
end
wrap_texture_creator(cc.MenuItemImage)

cc.MenuItemSprite = cc.MenuItemSprite or {}
if not cc.MenuItemSprite.create then
  cc.MenuItemSprite.create = function() return cc.Node and cc.Node.create and cc.Node.create() or {} end
end
wrap_texture_creator(cc.MenuItemSprite)

ScrollSprite = ScrollSprite or {}
if not ScrollSprite.create then
  ScrollSprite.create = function() return cc.Node and cc.Node.create and cc.Node.create() or {} end
end
ScrollSprite.getInstance = function() return ScrollSprite end
ScrollSprite.new = ScrollSprite.create
wrap_texture_creator(ScrollSprite)
do
  local original = ScrollSprite.create
  ScrollSprite.create = function(...)
    local args = { ... }
    if args[1] == ScrollSprite then table.remove(args, 1) end
    local inst = original(...)
    local tex = extract_tex(args[3])
    if type(inst) == "table" and tex then rawset(inst, "_texture", tex) end
    return inst
  end
  ScrollSprite.new = ScrollSprite.create
end

if type(sp) == "table" then
  sp.SkeletonAnimation = sp.SkeletonAnimation or {}
  local orig_sp_create = sp.SkeletonAnimation.create
  local function create_spine(first, ...)
    local skel, atlas, scale = strip_self(first, ...)
    local inst = (type(orig_sp_create) == "function") and orig_sp_create(first, ...) or (cc.Node and cc.Node.create and cc.Node.create() or {})
    if type(inst) ~= "table" then inst = {} end
    rawset(inst, "_className", "sp.SkeletonAnimation")
    if type(skel) == "string" then rawset(inst, "_skelPath", skel) end
    if type(atlas) == "string" then rawset(inst, "_atlasPath", atlas) end
    if type(scale) == "number" then rawset(inst, "_sx", scale); rawset(inst, "_sy", scale) end
    return inst
  end
  sp.SkeletonAnimation.create = create_spine
  sp.SkeletonAnimation.createWithFile = create_spine
  sp.SkeletonAnimation.createWithData = create_spine
end

local function wrap_label_creator(cls)
  if type(cls) ~= "table" or type(cls.create) ~= "function" then return end
  local orig_create = cls.create
  cls.create = function(first, ...)
    local inst = orig_create()
    local text, a2, a3 = strip_self(first, ...)
    if type(text) == "string" or type(text) == "number" then
      inst._text = tostring(text)
    end
    if type(a3) == "number" then inst._fontSize = a3
    elseif type(a2) == "number" then inst._fontSize = a2 end
    return inst
  end
  cls.createWithTTF = cls.create
  cls.createWithSystemFont = cls.create
  cls.createWithBMFont = cls.create
end

wrap_label_creator(cc.Label)
wrap_label_creator(cc.LabelTTF)
wrap_label_creator(cc.LabelBMFont)
wrap_label_creator(ccui.Text)

if type(cc.SpriteFrameCache) == "table" then
  local sfc = cc.SpriteFrameCache:getInstance()
  sfc.getSpriteFrame = function(self, name) return { _texture = tostring(name or "") } end
  sfc.getSpriteFrameByName = sfc.getSpriteFrame
end

TextUtils = {}
function TextUtils.split(first, ...)
  local value, delimiter = strip_self(first, ...)
  value, delimiter = tostring(value or ""), tostring(delimiter or "")
  local result = {}
  if delimiter == "" then
    for _, codepoint in utf8.codes(value) do
      result[#result + 1] = utf8.char(codepoint)
    end
    return result
  end
  local start = 1
  while true do
    local a, b = value:find(delimiter, start, true)
    if not a then
      result[#result + 1] = value:sub(start)
      break
    end
    result[#result + 1] = value:sub(start, a - 1)
    start = b + 1
  end
  return result
end
function TextUtils.utf8_len(first, ...)
  local value = strip_self(first, ...)
  return utf8.len(tostring(value or ""))
end
function TextUtils.sub_utf8(first, ...)
  local value, start, len = strip_self(first, ...)
  value = tostring(value or "")
  start = math.floor(tonumber(start) or 1)
  local count = utf8.len(value)
  if not count then return nil end
  if start < 0 then start = count + start + 1 end
  if start < 1 then start = 1 end
  if start > count then return "" end
  if len ~= nil and len <= 0 then return "" end
  local first_byte = utf8.offset(value, start)
  local after = len and utf8.offset(value, start + math.floor(len)) or nil
  return value:sub(first_byte, after and after - 1 or #value)
end
function TextUtils.format(first, ...)
  local args = { strip_self(first, ...) }
  return string.format(table.unpack(args))
end
TextUtils.getInstance = function() return TextUtils end

MD5 = MD5 or {}
function MD5.sumhexa(str)
  return hash_md5(tostring(str or ""))
end
MD5.md5 = MD5.sumhexa
MD5.getInstance = function() return MD5 end
setmetatable(MD5, {
  __index = function(t, k)
    return function(self, ...) return "" end
  end
})
local md5_module = {
  sumhexa = function(value) return hash_md5(tostring(value or "")) end,
}
package.preload["md5"] = function() return md5_module end
package.preload["md5Core"] = function() return md5_module end
package.preload["md5.core"] = function() return md5_module end

CommunicationDataEncodeClass = CommunicationDataEncodeClass or {}
local function make_encoder_inst()
  local inst = { _key = "" }
  function inst:SetKey(key) self._key = key; return self end
  function inst:EncryptDataAndBase64(data) return data or "" end
  function inst:DecryptDataWithBase64(data) return data or "" end
  function inst:encode(data) return data or "" end
  function inst:decode(data) return data or "" end
  setmetatable(inst, {
    __index = function(t, k)
      return function(self, ...) return self end
    end
  })
  return inst
end

CommunicationDataEncodeClass.new = make_encoder_inst
CommunicationDataEncodeClass.new_local = make_encoder_inst
CommunicationDataEncodeClass.create = make_encoder_inst
CommunicationDataEncodeClass.getInstance = function()
  if not CommunicationDataEncodeClass._inst then
    CommunicationDataEncodeClass._inst = make_encoder_inst()
  end
  return CommunicationDataEncodeClass._inst
end
function CommunicationDataEncodeClass.encode(first, ...)
  return strip_self(first, ...) or ""
end
CommunicationDataEncodeClass.decode = CommunicationDataEncodeClass.encode
function CommunicationDataEncodeClass.SetKey(...) return CommunicationDataEncodeClass.getInstance():SetKey(...) end
function CommunicationDataEncodeClass.EncryptDataAndBase64(...) return CommunicationDataEncodeClass.getInstance():EncryptDataAndBase64(...) end
function CommunicationDataEncodeClass.DecryptDataWithBase64(...) return CommunicationDataEncodeClass.getInstance():DecryptDataWithBase64(...) end
setmetatable(CommunicationDataEncodeClass, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

IPlatform = IPlatform or {}
function IPlatform.getInstance() return IPlatform end
function IPlatform:getChannel() return "web" end
function IPlatform:getDeviceId()
  if type(__host_get_device_uuid) == "function" then return __host_get_device_uuid() end
  return "web_dev_001"
end
function IPlatform:getDeviceUUID()
  if type(__host_get_device_uuid) == "function" then return __host_get_device_uuid() end
  return "web_uuid_001"
end
function IPlatform:getDeviceIMEI() return "web_imei_001" end
function IPlatform:getDeviceMAC() return "00:00:00:00:00:00" end
function IPlatform:getOSType() return "web" end
function IPlatform:getOSVersion() return "1.0" end
function IPlatform:getVersion() return "1.0" end
function IPlatform:getConfigItem(key) return "" end
function IPlatform:setConfigItems(...) end
function IPlatform:isRechargeSupported() return true end
function IPlatform:login(...) end
function IPlatform:logout(...)
  if type(__host_clear_auth_session) == "function" then
    pcall(__host_clear_auth_session)
  end
end
function IPlatform:pay(...) end
function IPlatform:recharge(info, cb)
  if type(cb) == "function" then pcall(cb, "0") end
end
function IPlatform:rechargeBegin(...) end
function IPlatform:rechargeEnd(...) end
function IPlatform:share(info, cb)
  if type(cb) == "function" then pcall(cb, '{"result":"success","message":0}') end
end
function IPlatform:openUrl(url) return false end
function IPlatform:copyWords(text) return false end
function IPlatform:sdkModuleOpt(modName) end
function IPlatform:advertise(...) end
function IPlatform:stepInfo(...) end
function IPlatform:cpInfo(...) end
setmetatable(IPlatform, {
  __index = function(t, k)
    return function(self, ...) return "" end
  end
})

MQHandlerHelper = MQHandlerHelper or {}
MQHandlerHelper.getInstance = function() return MQHandlerHelper end
function MQHandlerHelper:addEventHandler(...) end
function MQHandlerHelper:removeEventHandler(...) end
setmetatable(MQHandlerHelper, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

ManageCenter = ManageCenter or {}
ManageCenter.getInstance = function() return ManageCenter end
setmetatable(ManageCenter, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

cc.Scene = cc.Scene or {}

local gl_view = {
  getFrameSize = function(self) return { width = 1136, height = 640 } end,
  getDesignResolutionSize = function(self) return { width = 1136, height = 640 } end,
  getVisibleSize = function(self) return { width = 1136, height = 640 } end,
  getVisibleOrigin = function(self) return { x = 0, y = 0 } end,
  setDesignResolutionSize = function(self, w, h, policy) return self end,
  isOpenGLReady = function(self) return true end,
  getContentScaleFactor = function(self) return 1.0 end,
  setContentScaleFactor = function(self, s) return self end,
  setFrameSize = function(self, w, h) return self end,
}
setmetatable(gl_view, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

local action_manager_instance = {
  _actions = {},
  _timeScale = 1,
  addAction = function(self, act, target, paused)
    if type(target) == "table" and type(target.runAction) == "function" then
      target:runAction(act)
    elseif act then
      self._actions[#self._actions + 1] = { action = act, target = target, paused = paused == true }
    end
  end,
  removeAction = function(self, act)
    for i = #self._actions, 1, -1 do
      if self._actions[i].action == act then table.remove(self._actions, i) end
    end
  end,
  removeAllActions = function(self) self._actions = {} end,
  removeAllActionsFromTarget = function(self, target)
    if type(target) == "table" and type(target.stopAllActions) == "function" then
      target:stopAllActions()
    end
    for i = #self._actions, 1, -1 do
      if self._actions[i].target == target then table.remove(self._actions, i) end
    end
  end,
  pauseTarget = function(self, target)
    for _, item in ipairs(self._actions) do
      if item.target == target then item.paused = true end
    end
  end,
  resumeTarget = function(self, target)
    for _, item in ipairs(self._actions) do
      if item.target == target then item.paused = false end
    end
  end,
  setTimeScale = function(self, s) self._timeScale = tonumber(s) or 1; return self end,
  getTimeScale = function(self) return self._timeScale or 1 end,
}
setmetatable(action_manager_instance, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

local scheduler_instance = {
  scheduleScriptFunc = function(self, fn, interval, paused) return 1 end,
  unscheduleScriptEntry = function(self, id) end,
  unscheduleAll = function() end
}
setmetatable(scheduler_instance, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

local event_dispatcher_instance = {
  _listeners = {},
  _enabled = true,
  addEventListenerWithSceneGraphPriority = function(self, listener, node)
    if type(node) == "table" then
      if type(listener) == "table" then listener._target = node end
      node._eventListeners = node._eventListeners or {}
      table.insert(node._eventListeners, listener)
      node._hasTouchListener = true
    end
    return listener
  end,
  addEventListenerWithFixedPriority = function(self, listener, priority)
    if type(listener) == "table" then listener._priority = priority or 0 end
    self._listeners[#self._listeners + 1] = listener
    return listener
  end,
  addCustomEventListener = function(self, name, cb)
    local l = { _eventName = tostring(name or ""), _cb = cb, _enabled = true }
    self._listeners[#self._listeners + 1] = l
    return l
  end,
  removeEventListener = function(self, listener)
    for i = #self._listeners, 1, -1 do
      if self._listeners[i] == listener then table.remove(self._listeners, i) end
    end
  end,
  removeCustomEventListeners = function(self, name)
    for i = #self._listeners, 1, -1 do
      if self._listeners[i] and self._listeners[i]._eventName == name then table.remove(self._listeners, i) end
    end
  end,
  removeEventListenersForTarget = function(self, target)
    if type(target) == "table" then
      target._eventListeners = nil
      target._hasTouchListener = false
    end
    for i = #self._listeners, 1, -1 do
      if self._listeners[i] and self._listeners[i]._target == target then table.remove(self._listeners, i) end
    end
  end,
  dispatchEvent = function(self, ev)
    if type(ev) ~= "table" or not self._enabled then return end
    local name = (type(ev.getEventName) == "function" and ev:getEventName()) or ev._eventName
    if not name then return end
    for _, l in ipairs(self._listeners) do
      if type(l) == "table" and l._enabled ~= false and l._eventName == name and type(l._cb) == "function" then
        pcall(l._cb, ev)
      end
    end
  end,
  dispatchCustomEvent = function(self, name, data)
    self:dispatchEvent({ _eventName = tostring(name or ""), _userData = data, getEventName = function(s) return s._eventName end, getUserData = function(s) return s._userData end })
  end,
  setEnabled = function(self, b) self._enabled = (b ~= false) end,
  isEnabled = function(self) return self._enabled ~= false end
}
setmetatable(event_dispatcher_instance, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

cclog = function(...) print(...) end

local function resolve_scene_name(scene)
  if type(scene) ~= "table" then return "Scene" end
  local candidates = {
    rawget(scene, "__cname"),
    rawget(scene, "name"),
    rawget(scene, "_name"),
    type(rawget(scene, "class")) == "table" and rawget(rawget(scene, "class"), "__cname") or nil,
  }
  for _, v in ipairs(candidates) do
    if type(v) == "string" and v ~= "" and v ~= "<unknown-scene>" then
      return v
    end
  end
  local mt = getmetatable(scene)
  local depth = 0
  while type(mt) == "table" and depth < 6 do
    local cname = rawget(mt, "__cname") or rawget(mt, "name") or rawget(mt, "_className")
    if type(cname) == "string" and cname ~= "" and cname ~= "<unknown-scene>" and cname ~= "cc.Scene" then
      return cname
    end
    local idx = rawget(mt, "__index")
    if type(idx) == "table" then
      local icname = rawget(idx, "__cname")
      if type(icname) == "string" and icname ~= "" then return icname end
    end
    mt = getmetatable(mt)
    depth = depth + 1
  end
  return "GameLoginScene"
end

local director_instance = {
  _runningScene = nil,
  _sceneStack = {}
}
function director_instance:getRunningScene()
  return self._runningScene or cc.Scene.create()
end
function director_instance:runWithScene(scene)
  self._runningScene = scene
  local name = resolve_scene_name(scene)
  if type(scene) == "table" then rawset(scene, "_className", name) end
  cclog("[SCENE] Running: " .. tostring(name))
  if type(scene) == "table" and type(scene.onEnter) == "function" then
    pcall(scene.onEnter, scene)
  end
  if type(scene) == "table" and type(scene.onEnterTransitionFinish) == "function" then
    pcall(scene.onEnterTransitionFinish, scene)
  end
  if type(scene) == "table" and type(scene._scriptHandler) == "function" then
    pcall(scene._scriptHandler, "enter")
    pcall(scene._scriptHandler, "enterTransitionFinish")
  end
  return self
end
function director_instance:replaceScene(scene)
  self._runningScene = scene
  local name = resolve_scene_name(scene)
  if type(scene) == "table" then rawset(scene, "_className", name) end
  cclog("[SCENE] Transition to: " .. tostring(name))
  if type(scene) == "table" and type(scene.onEnter) == "function" then
    pcall(scene.onEnter, scene)
  end
  if type(scene) == "table" and type(scene.onEnterTransitionFinish) == "function" then
    pcall(scene.onEnterTransitionFinish, scene)
  end
  if type(scene) == "table" and type(scene._scriptHandler) == "function" then
    pcall(scene._scriptHandler, "enter")
    pcall(scene._scriptHandler, "enterTransitionFinish")
  end
  return self
end
function director_instance:pushScene(scene)
  table.insert(self._sceneStack, self._runningScene)
  self._runningScene = scene
  local name = resolve_scene_name(scene)
  if type(scene) == "table" then rawset(scene, "_className", name) end
  cclog("[SCENE] PushScene: " .. tostring(name))
  if type(scene) == "table" and type(scene.onEnter) == "function" then
    pcall(scene.onEnter, scene)
  end
  if type(scene) == "table" and type(scene.onEnterTransitionFinish) == "function" then
    pcall(scene.onEnterTransitionFinish, scene)
  end
  if type(scene) == "table" and type(scene._scriptHandler) == "function" then
    pcall(scene._scriptHandler, "enter")
    pcall(scene._scriptHandler, "enterTransitionFinish")
  end
  return self
end
function director_instance:popScene()
  if #self._sceneStack > 0 then
    self._runningScene = table.remove(self._sceneStack)
  end
  local name = resolve_scene_name(self._runningScene)
  if type(self._runningScene) == "table" then rawset(self._runningScene, "_className", name) end
  cclog("[SCENE] PopScene: " .. tostring(name))
  return self
end
function director_instance:getOpenGLView() return gl_view end
function director_instance:getWinSize() return { width = 1136, height = 640 } end
function director_instance:getVisibleSize() return { width = 1136, height = 640 } end
function director_instance:getVisibleOrigin() return { x = 0, y = 0 } end
function director_instance:getSafeAreaRect()
  if type(__host_get_safe_area) == "function" then
    local x, y, w, h = __host_get_safe_area()
    if x and y and w and h and w > 100 and h > 100 then
      return { x = x, y = y, width = w, height = h }
    end
  end
  return { x = 0, y = 0, width = 1136, height = 640 }
end
function director_instance:getTextureCache() return texture_cache_instance end
function director_instance:getActionManager() return action_manager_instance end
function director_instance:getScheduler() return scheduler_instance end
function director_instance:getEventDispatcher() return event_dispatcher_instance end

setmetatable(director_instance, {
  __index = function(t, k)
    return function(self, ...) return self end
  end
})

cc.Director = cc.Director or {}
function cc.Director.getInstance() return director_instance end
CCDirector = cc.Director

cc.GLView = { getInstance = function() return gl_view end }
CCEGLView = { sharedOpenGLView = function() return gl_view end }
cc.EGLView = CCEGLView

cc.TextureCache = cc.TextureCache or {}
cc.TextureCache.getInstance = function() return texture_cache_instance end
cc.TextureCache.sharedTextureCache = function() return texture_cache_instance end
CCTextureCache = cc.TextureCache

-- Unknown Cocos symbols remain callable and indexable. Values beginning with
-- "_" stay nil so internal instance checks cannot recursively create stubs.
local function make_dummy(name)
  local dummy = {}
  local mt = {}
  mt.__index = function(t, key)
    if type(key) == "string" and key:sub(1, 1) == "_" then return nil end
    local full = name .. "." .. tostring(key)
    warn_missing(full)
    local child = make_dummy(full)
    rawset(t, key, child)
    return child
  end
  mt.__call = function(_, ...)
    warn_missing(name .. "()")
    return make_dummy(name .. "()")
  end
  mt.__tostring = function() return name end
  return setmetatable(dummy, mt)
end

local function fallback_namespace(name, namespace)
  local previous = getmetatable(namespace)
  setmetatable(namespace, {
    __index = function(t, key)
      if type(key) == "string" and key:sub(1, 1) == "_" then return nil end
      local full = name .. "." .. tostring(key)
      warn_missing(full)
      local value = make_dummy(full)
      rawset(t, key, value)
      return value
    end,
    __newindex = previous and previous.__newindex or nil,
  })
end
fallback_namespace("cc", cc)
fallback_namespace("ccui", ccui)
fallback_namespace("sp", sp)
fallback_namespace("ccs", ccs)
fallback_namespace("ccexp", ccexp)
`;

export class LuaVMHost extends LuaBridge {
  constructor({ log = (...args) => {
    const msg = args.map(a => String(a)).join(' ');
    const isErr = /error|exception|nil value|attempt to|message:|traceback|lua runtime error/i.test(msg);
    if (isErr && LUA_ERROR_REPORT_RE.test(msg)) {
      try { globalThis.__INU_REPORT_ERROR__?.('lua', msg); } catch {}
    }
    if (!shouldSuppressLog(msg, isErr)) {
      console.log(...args);
    }
  }, fetchImpl = globalThis.fetch, storage } = {}) {
    const cache = new Map();
    const files = new Map();
    const searchPaths = [];
    let host;

    const readText = path => {
      const value = host ? host.readFile(path) : undefined;
      if (value === undefined) {
        if (path === 'public/libs/lua_polyfills.lua') return '';
        throw new Error(`ENOENT: ${path}`);
      }
      return value;
    };

    // LuaBridge installs its existing Cocos classes during construction.
    super({ readText, log: (...args) => {
      const msg = args.map(a => String(a)).join(' ');
      const isErr = /error|exception|nil value|attempt to|message:|traceback|lua runtime error/i.test(msg);
      if (isErr && LUA_ERROR_REPORT_RE.test(msg)) {
        try { globalThis.__INU_REPORT_ERROR__?.('lua', msg); } catch {}
      }
      if (!shouldSuppressLog(msg, isErr)) {
        console.log(...args);
      }
    } });

    host = this;
    this.luaCache = cache;
    this.virtualFiles = files;
    this.searchPaths = searchPaths;
    this.fetchImpl = typeof fetchImpl === 'function'
      ? (fetchImpl === globalThis.fetch ? fetchImpl.bind(globalThis) : fetchImpl)
      : null;
    this.storage = storage === undefined ? this.getDefaultStorage() : storage;
    this.assetPaths = new Set();
    this.preloaded = false;

    this.installHostBindings();
    this.execute(HOST_BOOTSTRAP, 'LuaVMHost-bootstrap');
  }

  getDefaultStorage() {
    try {
      return globalThis.localStorage || null;
    } catch {
      return null;
    }
  }

  _commitSourceEntry(entry, targetCache, targetAssets) {
    if (!entry || typeof entry.path !== 'string' || !entry.path ||
        typeof entry.source !== 'string') {
      throw new Error('Invalid Lua source entry');
    }
    const path = entry.path;
    const moduleName = entry.module;
    const relative = normalizePath(path)
      .replace(/^public\/src\//i, '')
      .replace(/^src\//i, '');
    for (const key of cacheKeys(path, moduleName)) {
      // Preserve exact spellings; lowercase aliases use the first entry.
      if (!targetCache.has(key) || key !== key.toLowerCase()) {
        targetCache.set(key, entry.source);
      }
    }
    targetAssets.add(normalizePath(`public/src/${relative}`).toLowerCase());
  }

  async loadLuaBundle(bundleUrl = 'public/src/lua_boot_bundle.json') {
    if (typeof this.fetchImpl !== 'function') throw new Error('fetch is unavailable');
    const response = await this.fetchImpl(bundleUrl);
    if (!response.ok) throw new Error(`${bundleUrl}: HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.files)) throw new Error('Invalid Lua bundle: files must be an array');
    for (const entry of data.files) {
      this._commitSourceEntry(entry, this.luaCache, this.assetPaths);
    }
    this.preloaded = true;
    return data.files.length;
  }

  startRemainingLuaChunks(chunksManifestUrl = 'public/src/chunks/chunks_manifest.json') {
    if (this._chunksPromise) return this._chunksPromise;
    const state = this._chunkState = {
      started: true, doneFiles: 0, totalFiles: 0, doneChunks: 0,
      totalChunks: 0, completed: false, error: null,
    };
    const run = async () => {
      if (typeof this.fetchImpl !== 'function') throw new Error('fetch is unavailable');
      const response = await this.fetchImpl(chunksManifestUrl);
      if (!response.ok) throw new Error(`${chunksManifestUrl}: HTTP ${response.status}`);
      const manifest = await response.json();
      if (!Array.isArray(manifest.chunks) ||
          !Number.isInteger(manifest.total_files) || manifest.total_files < 0) {
        throw new Error('Invalid Lua chunks manifest');
      }
      state.totalFiles = manifest.total_files;
      state.totalChunks = manifest.chunks.length;
      const queryIdx = typeof chunksManifestUrl === 'string' ? chunksManifestUrl.indexOf('?') : -1;
      const chunkQuery = queryIdx >= 0 ? chunksManifestUrl.slice(queryIdx) : '';
      let manifestOrigin = '';
      if (typeof chunksManifestUrl === 'string' && /^https?:\/\//i.test(chunksManifestUrl)) {
        try { manifestOrigin = new URL(chunksManifestUrl).origin; } catch {}
      }
      let cursor = 0;
      let failed = false;
      const worker = async () => {
        try {
          while (!failed && cursor < manifest.chunks.length) {
            const chunk = manifest.chunks[cursor++];
            if (!chunk || typeof chunk.url !== 'string' || !chunk.url) {
              throw new Error('Invalid Lua chunk URL');
            }
            const baseUrl = (manifestOrigin && !/^https?:\/\//i.test(chunk.url))
              ? `${manifestOrigin}/${chunk.url.replace(/^\/+/, '')}`
              : chunk.url;
            const fetchUrl = chunkQuery
              ? `${baseUrl.split('?')[0]}${chunkQuery}`
              : baseUrl;
            const chunkResponse = await this.fetchImpl(fetchUrl);
            if (!chunkResponse.ok) throw new Error(`${chunk.url}: HTTP ${chunkResponse.status}`);
            const data = await chunkResponse.json();
            if (!Array.isArray(data.files)) throw new Error(`Invalid Lua chunk: ${chunk.url}`);
            if (Number.isInteger(chunk.count) && chunk.count !== data.files.length) {
              console.warn(`[LuaVMHost] Lua chunk count drift in ${chunk.url}: manifest=${chunk.count}, actual=${data.files.length}`);
            }
            for (const entry of data.files) {
              this._commitSourceEntry(entry, this.luaCache, this.assetPaths);
            }
            state.doneFiles += data.files.length;
            state.doneChunks += 1;
          }
        } catch (error) {
          failed = true;
          throw error;
        }
      };
      const results = await Promise.allSettled(
        Array.from({ length: Math.min(6, manifest.chunks.length) }, worker),
      );
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
      if (state.doneFiles !== state.totalFiles) {
        console.warn(`[LuaVMHost] Lua chunks total count drift: manifest=${state.totalFiles}, actual=${state.doneFiles}`);
        state.totalFiles = state.doneFiles;
      }
      state.completed = true;
      return state.doneFiles;
    };
    this._chunksPromise = run().catch(error => {
      state.error = error?.message || String(error);
      this._chunksPromise = null;
      throw error;
    });
    return this._chunksPromise;
  }

  async preloadManifest(manifestUrl = 'public/src/lua_manifest.json') {
    if (typeof this.fetchImpl !== 'function') {
      throw new Error('fetch is unavailable');
    }

    const manifestResponse = await this.fetchImpl(manifestUrl);
    if (!manifestResponse.ok) {
      throw new Error(`${manifestUrl}: HTTP ${manifestResponse.status}`);
    }
    const manifest = await manifestResponse.json();
    if (!Array.isArray(manifest.files)) {
      throw new Error('Invalid Lua manifest: files must be an array');
    }

    const baseUrl = new URL('.', new URL(manifestUrl, globalThis.location?.href || 'http://localhost/'));
    const nextCache = new Map();
    const nextAssets = new Set();
    let cursor = 0;
    const concurrency = Math.min(24, manifest.files.length);

    const worker = async () => {
      while (cursor < manifest.files.length) {
        const entry = manifest.files[cursor++];
        const path = typeof entry === 'string' ? entry : entry.path;
        const moduleName = typeof entry === 'string' ? undefined : entry.module;
        if (typeof path !== 'string' || !path) {
          throw new Error('Invalid path in Lua manifest');
        }

        const relative = normalizePath(path)
          .replace(/^public\/src\//i, '')
          .replace(/^src\//i, '');
        const url = new URL(relative, baseUrl).href;
        const response = await this.fetchImpl(url);
        if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
        const source = await response.text();

        this._commitSourceEntry({ path, module: moduleName, source }, nextCache, nextAssets);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, worker));
    if (Number.isInteger(manifest.total_files) &&
        manifest.total_files !== manifest.files.length) {
      throw new Error(
        `Manifest count mismatch: expected ${manifest.total_files}, got ${manifest.files.length}`,
      );
    }

    this.luaCache = nextCache;
    this.assetPaths = nextAssets;
    this.preloaded = true;
    return manifest.files.length;
  }

  candidates(path) {
    const normalized = normalizePath(path);
    const candidates = [normalized];
    for (const prefix of this.searchPaths) {
      candidates.push(normalizePath(`${prefix}/${normalized}`));
    }
    return candidates;
  }

  storageKey(path) {
    return `LuaVMHost:${normalizePath(path)}`;
  }

  readFile(path) {
    for (const candidate of this.candidates(path)) {
      if (this.virtualFiles.has(candidate)) return this.virtualFiles.get(candidate);
      try {
        const saved = this.storage?.getItem(this.storageKey(candidate));
        if (saved !== null && saved !== undefined) {
          this.virtualFiles.set(candidate, saved);
          return saved;
        }
      } catch {
        // Storage can be disabled or unavailable; memory remains usable.
      }
      for (const key of cacheKeys(candidate)) {
        if (this.luaCache.has(key)) return this.luaCache.get(key);
      }
    }
    return undefined;
  }

  writeFile(path, data) {
    const key = normalizePath(path);
    const text = String(data);
    this.virtualFiles.set(key, text);
    try {
      this.storage?.setItem(this.storageKey(key), text);
    } catch {
      // A full or disabled localStorage does not prevent in-memory writes.
    }
    return true;
  }

  removeFile(path) {
    const key = normalizePath(path);
    let exists = this.virtualFiles.delete(key);
    try {
      if (this.storage?.getItem(this.storageKey(key)) !== null) {
        exists = true;
        this.storage?.removeItem(this.storageKey(key));
      }
    } catch {
      // Ignore unavailable storage.
    }
    return exists;
  }

  renameFile(oldPath, newPath) {
    const oldKey = normalizePath(oldPath);
    let value = this.virtualFiles.get(oldKey);
    if (value === undefined) {
      try {
        value = this.storage?.getItem(this.storageKey(oldKey)) ?? undefined;
      } catch {
        value = undefined;
      }
    }
    if (value === undefined) return false;
    this.writeFile(newPath, value);
    this.removeFile(oldPath);
    return true;
  }

  _loadModuleOnDemand(name) {
    if (this._chunkState?.completed || typeof XMLHttpRequest !== 'function') return undefined;
    if (!this._manifestIndex && !this._manifestFailed) {
      try {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', 'public/src/lua_manifest.json', false);
        xhr.send();
        if (xhr.status === 200) {
          const manifest = JSON.parse(xhr.responseText);
          const index = new Map();
          if (Array.isArray(manifest.files)) {
            for (const entry of manifest.files) {
              if (!entry || typeof entry.path !== 'string') continue;
              const path = entry.path;
              const mod = entry.module;
              const rel = normalizePath(path).replace(/^public\/src\//i, '').replace(/^src\//i, '');
              const cleanRel = rel.replace(/\.lua$/i, '');
              if (mod) index.set(mod.toLowerCase(), entry);
              index.set(cleanRel.replace(/\//g, '.').toLowerCase(), entry);
              index.set(cleanRel.toLowerCase(), entry);
              if (/\/init$/i.test(cleanRel)) {
                index.set(cleanRel.replace(/\/init$/i, '').replace(/\//g, '.').toLowerCase(), entry);
              }
            }
          }
          this._manifestIndex = index;
        } else {
          this._manifestFailed = true;
        }
      } catch {
        this._manifestFailed = true;
      }
    }
    if (!this._manifestIndex) return undefined;
    const norm = normalizePath(name).replace(/^(?:public\/)?src\//i, '').replace(/\.lua$/i, '');
    const normDot = norm.replace(/\//g, '.').toLowerCase();
    const normLower = norm.toLowerCase();
    const candidates = [normDot, normLower];
    for (const prefix of this.searchPaths) {
      const p = normalizePath(prefix).replace(/^(?:public\/)?src\//i, '');
      candidates.push(`${p}/${norm}`.replace(/\//g, '.').toLowerCase());
    }
    let entry = undefined;
    for (const c of candidates) {
      if (this._manifestIndex.has(c)) {
        entry = this._manifestIndex.get(c);
        break;
      }
    }
    if (!entry) return undefined;
    const rel = normalizePath(entry.path).replace(/^public\/src\//i, '').replace(/^src\//i, '');
    try {
      const modXhr = new XMLHttpRequest();
      modXhr.open('GET', `public/src/${rel}`, false);
      modXhr.send();
      if (modXhr.status === 200) {
        this._commitSourceEntry({ path: entry.path, module: entry.module, source: modXhr.responseText }, this.luaCache, this.assetPaths);
        return { source: modXhr.responseText, path: entry.path };
      }
    } catch {}
    return undefined;
  }

  findModule(name) {
    if (!/^[\w./-]+$/.test(name) || name.includes('..')) return undefined;
    const base = name.replace(/\./g, '/');
    const paths = [
      `${base}.lua`,
      `${base}/init.lua`,
      `src/${base}.lua`,
      `src/${base}/init.lua`,
      `public/src/${base}.lua`,
      `public/src/${base}/init.lua`,
    ];
    for (const path of paths) {
      for (const candidate of this.candidates(path)) {
        for (const key of cacheKeys(candidate, name)) {
          if (this.luaCache.has(key)) {
            return { source: this.luaCache.get(key), path: candidate };
          }
        }
      }
    }
    const onDemand = this._loadModuleOnDemand(name);
    if (onDemand) return onDemand;
    return undefined;
  }

  installHostBindings() {
    const { lua, lauxlib, to_luastring, to_jsstring } = this.f;
    const L = this.L;
    const str = value => to_luastring(String(value));
    const arg = (state, index) => to_jsstring(lauxlib.luaL_checkstring(state, index));
    const register = (name, fn) => {
      lua.lua_pushcfunction(L, fn);
      lua.lua_setglobal(L, str(name));
    };

    register('__host_get_safe_area', state => {
      const sa = (typeof window !== 'undefined' && window.__INU_WEB_SAFE_AREA__) || null;
      const x = sa && Number.isFinite(sa.x) ? sa.x : 0;
      const y = sa && Number.isFinite(sa.y) ? sa.y : 0;
      const w = sa && Number.isFinite(sa.width) && sa.width > 100 ? sa.width : 1136;
      const h = sa && Number.isFinite(sa.height) && sa.height > 100 ? sa.height : 640;
      lua.lua_pushnumber(state, x);
      lua.lua_pushnumber(state, y);
      lua.lua_pushnumber(state, w);
      lua.lua_pushnumber(state, h);
      return 4;
    });

    register('__host_searcher', state => {
      const name = arg(state, 1);
      const found = this.findModule(name);
      if (!found) {
        lua.lua_pushstring(state, str(`\n\tno cached Lua module '${name}'`));
        return 1;
      }
      const bytes = str(found.source);
      const status = lauxlib.luaL_loadbuffer(
        state, bytes, bytes.length, str(`@${found.path}`),
      );
      if (status !== lua.LUA_OK) {
        // A syntax error in an existing module is fatal, as in Lua's file searcher.
        return lua.lua_error(state);
      }
      if (/^Config\./i.test(name)) {
        for (const k of cacheKeys(found.path, name)) {
          this.luaCache.delete(k);
        }
      }
      lua.lua_pushstring(state, str(found.path));
      return 2;
    });

    register('__host_read_file', state => {
      const value = this.readFile(arg(state, 1));
      if (value === undefined) lua.lua_pushnil(state);
      else lua.lua_pushstring(state, str(value));
      return 1;
    });

    register('__host_write_file', state => {
      lua.lua_pushboolean(state, this.writeFile(arg(state, 1), arg(state, 2)));
      return 1;
    });

    register('__host_file_exists', state => {
      const path = arg(state, 1);
      const exists = this.readFile(path) !== undefined ||
        this.candidates(path).some(p => this.assetPaths.has(p.toLowerCase()));
      lua.lua_pushboolean(state, exists);
      return 1;
    });

    register('__host_remove_file', state => {
      lua.lua_pushboolean(state, this.removeFile(arg(state, 1)));
      return 1;
    });

    register('__host_rename_file', state => {
      lua.lua_pushboolean(state, this.renameFile(arg(state, 1), arg(state, 2)));
      return 1;
    });

    register('__host_add_search_path', state => {
      const path = normalizePath(arg(state, 1));
      if (!this.searchPaths.includes(path)) this.searchPaths.push(path);
      return 0;
    });

    register('__host_md5', state => {
      lua.lua_pushstring(state, str(md5(arg(state, 1))));
      return 1;
    });

    register('__host_get_device_uuid', state => {
      let devUuid = '';
      try {
        const saved = this.storage?.getItem('inu_device_uuid') || '';
        if (saved && saved.length >= 16 && saved !== 'web_uuid_001' && saved !== 'web_dev_001') {
          devUuid = saved;
        }
      } catch {}
      if (!devUuid) {
        if (typeof globalThis.crypto?.randomUUID === 'function') {
          devUuid = globalThis.crypto.randomUUID();
        } else {
          devUuid = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
          });
        }
        try {
          this.storage?.setItem('inu_device_uuid', devUuid);
        } catch {}
      }
      lua.lua_pushstring(state, str(devUuid));
      return 1;
    });

    // LuaBridge adds __web_searcher at position 2. Remove it so no synchronous
    // network request can occur, then put the cache searcher first.
    this.execute(`
      local searchers = package.searchers or package.loaders
      for i = #searchers, 1, -1 do
        if searchers[i] == __web_searcher then table.remove(searchers, i) end
      end
      table.insert(searchers, 1, __host_searcher)
      package.searchers = searchers
      package.loaders = searchers
    `, 'LuaVMHost-searcher');
  }

  getSceneGraph() {
    const { lua, to_luastring, to_jsstring } = this.f;
    const L = this.L;
    this.execute(`
      local function safeSerialize(node, depth)
        if type(node) ~= "table" or (depth or 0) > 16 then return nil end
        local children_tbl = rawget(node, "_children")
        local res = {
          className = rawget(node, "__cname") or rawget(node, "_className") or "Node",
          baseClass = rawget(node, "_className") or "Node",
          x = (type(rawget(node, "_x")) == "number") and rawget(node, "_x") or 0,
          y = (type(rawget(node, "_y")) == "number") and rawget(node, "_y") or 0,
          w = (type(rawget(node, "_w")) == "number") and rawget(node, "_w") or 0,
          h = (type(rawget(node, "_h")) == "number") and rawget(node, "_h") or 0,
          scaleX = (type(rawget(node, "_sx")) == "number") and rawget(node, "_sx") or 1,
          scaleY = (type(rawget(node, "_sy")) == "number") and rawget(node, "_sy") or 1,
          rotation = (type(rawget(node, "_r")) == "number") and rawget(node, "_r") or 0,
          opacity = (type(rawget(node, "_o")) == "number") and rawget(node, "_o") or 255,
          visible = (rawget(node, "_v") ~= false),
          zOrder = (type(rawget(node, "_z")) == "number") and rawget(node, "_z") or 0,
          anchorX = (type(rawget(node, "_ax")) == "number") and rawget(node, "_ax") or nil,
          anchorY = (type(rawget(node, "_ay")) == "number") and rawget(node, "_ay") or nil,
          texture = (type(rawget(node, "_texture")) == "string") and rawget(node, "_texture") or nil,
          text = (type(rawget(node, "_text")) == "string") and rawget(node, "_text") or nil,
          titleText = (type(rawget(node, "_titleText")) == "string") and rawget(node, "_titleText") or nil,
          fontSize = (type(rawget(node, "_fontSize")) == "number") and rawget(node, "_fontSize") or nil,
          skelPath = (type(rawget(node, "_skelPath")) == "string") and rawget(node, "_skelPath") or nil,
          atlasPath = (type(rawget(node, "_atlasPath")) == "string") and rawget(node, "_atlasPath") or nil,
          anim = (type(rawget(node, "_curAnim")) == "string") and rawget(node, "_curAnim") or nil,
          color = rawget(node, "_c"),
          children = {}
        }
        if type(children_tbl) == "table" then
          for i = 1, #children_tbl do
            local child = rawget(children_tbl, i)
            if type(child) == "table" then
              local sChild = safeSerialize(child, (depth or 0) + 1)
              if sChild then table.insert(res.children, sChild) end
            end
          end
        end
        return res
      end
      local scene = cc.Director:getInstance():getRunningScene()
      local tree = safeSerialize(scene, 0)
      if not __host_json_encode and type(json) == "table" and type(json.encode) == "function" then
        __host_json_encode = json.encode
      end
      if __host_json_encode and tree then
        __scene_graph_json = __host_json_encode(tree)
      else
        __scene_graph_json = "{}"
      end
    `, 'getSceneGraph-safe');
    lua.lua_getglobal(L, to_luastring('__scene_graph_json'));
    const jsonStr = to_jsstring(lua.lua_tostring(L, -1));
    lua.lua_pop(L, 1);
    return JSON.parse(jsonStr || '{}');
  }

  runMain() {
    if (!this.preloaded) {
      throw new Error('Call and await preloadManifest() before runMain()');
    }
    const source = this.readFile('main.lua');
    if (source === undefined) throw new Error('main.lua is absent from the Lua cache');
    this.execute(source, 'main.lua');
  }
}

export default LuaVMHost;
