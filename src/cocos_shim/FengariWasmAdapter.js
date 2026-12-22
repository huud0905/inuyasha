/**
 * FengariWasmAdapter.js
 * Drop-in Fengari C-API compatible adapter powered by Wasmoon (Lua 5.4 WebAssembly).
 *
 * Keeps the exact `window.fengari` surface (`lua`, `lauxlib`, `lualib`, `to_luastring`,
 * `to_jsstring`) so LuaBridge, LuaVMHost, LuaHostExtensions, and NetworkHook run
 * unmodified on native-speed WebAssembly Lua without touching game Lua source files.
 */

const SCRATCH_SIZE = 65536; // 64 KiB reusable UTF-8 transfer buffer (zero malloc on hot paths)
const EMPTY_LUA_STRING = new Uint8Array(0); // Truthy sentinel for empty Lua string ("")
const TYPE_NAMES = [
  'nil',
  'boolean',
  'userdata',
  'number',
  'string',
  'table',
  'function',
  'userdata',
  'thread',
];

const LUA54_COMPAT_SHIM = `
if math then
  if not math.pow then math.pow = function(a, b) return a ^ b end end
  if not math.atan2 then math.atan2 = math.atan end
  if not math.log10 then math.log10 = function(x) return math.log(x, 10) end end
  if not math.cosh then math.cosh = function(x) return (math.exp(x) + math.exp(-x)) * 0.5 end end
  if not math.sinh then math.sinh = function(x) return (math.exp(x) - math.exp(-x)) * 0.5 end end
  if not math.tanh then math.tanh = function(x) local e = math.exp(2 * x); return (e - 1) / (e + 1) end end
  if not math.frexp then
    math.frexp = function(x)
      if x == 0 then return 0, 0 end
      local e = math.floor(math.log(math.abs(x)) / math.log(2)) + 1
      return x / (2 ^ e), e
    end
  end
  if not math.ldexp then math.ldexp = function(m, e) return m * (2 ^ e) end end
end
`;

const textDecoder = new TextDecoder('utf-8');

function toSafeBigInt(n) {
  if (typeof n === 'bigint') return n;
  const num = Number(n);
  if (!Number.isFinite(num)) return 0n;
  return BigInt(Math.trunc(num));
}

/**
 * Create a Fengari-compatible facade around an initialized Wasmoon LuaWasm instance.
 * @param {object} luaWasm - Result of `await wasmoon.LuaWasm.initialize(wasmUrl)`
 * @param {number} registryIndex - `wasmoon.LUA_REGISTRYINDEX` (-1001000 for Lua 5.4)
 */
export function createFengariWasmAdapter(luaWasm, registryIndex = -1001000) {
  const m = luaWasm.module;
  const LUA_REGISTRYINDEX = registryIndex;
  const UPVALUE_1 = LUA_REGISTRYINDEX - 1;

  // Permanent scratch allocations (4 bytes each for out-params + 64 KiB string buffer)
  const scratchPtr = m._malloc(SCRATCH_SIZE);
  const nameScratchPtr = m._malloc(4096);
  const lenPtr = m._malloc(4);
  const isnumPtr = m._malloc(4);
  if (!scratchPtr || !nameScratchPtr || !lenPtr || !isnumPtr) {
    if (scratchPtr) m._free(scratchPtr);
    if (nameScratchPtr) m._free(nameScratchPtr);
    if (lenPtr) m._free(lenPtr);
    if (isnumPtr) m._free(isnumPtr);
    throw new Error('WASM _malloc failed during FengariWasmAdapter initialization');
  }

  // Track active Lua states so closing the final state releases JS C-function closures
  const activeStates = new Set();

  // Single Emscripten function table slot trampoline for unlimited JS C-functions
  const cfuncMap = new Map();
  const cfuncIds = new WeakMap();
  let nextCfuncId = 1;
  const trampolinePtr = m.addFunction((L) => {
    const id = Number(m._lua_tointegerx(L, UPVALUE_1, 0));
    const fn = cfuncMap.get(id);
    if (!fn) return 0;
    const entryTop = m._lua_gettop(L);
    try {
      return fn(L) | 0;
    } catch (err) {
      // Preserve Emscripten / Lua longjmp unwind exceptions so lua_pcall handles them cleanly
      const isWasmUnwind =
        typeof err === 'number' ||
        typeof err === 'bigint' ||
        (typeof WebAssembly !== 'undefined' && typeof WebAssembly.Exception === 'function' && err instanceof WebAssembly.Exception) ||
        err?.name === 'ExitStatus' ||
        err?.constructor?.name === 'ExceptionInfo';
      if (isWasmUnwind) throw err;
      m._lua_settop(L, entryTop);
      const msg = err instanceof Error ? (err.message || err.name) : String(err);
      lua.lua_pushstring(L, msg);
      return m._lua_error(L);
    }
  }, 'ii');

  // Read UTF-8 bytes from WASM linear memory (always access m.HEAPU8 dynamically for memory growth safety)
  function decodeUtf8(ptr, len) {
    if (!ptr) return null;
    if (len === 0) return EMPTY_LUA_STRING;
    const heap = m.HEAPU8;
    // Fast ASCII path for short identifiers/class names (avoids TextDecoder & subarray overhead)
    if (len <= 64) {
      let ascii = true;
      let out = '';
      for (let i = 0; i < len; i++) {
        const b = heap[ptr + i];
        if (b >= 128) {
          ascii = false;
          break;
        }
        out += String.fromCharCode(b);
      }
      if (ascii) return out;
    }
    return textDecoder.decode(heap.subarray(ptr, ptr + len));
  }

  // Write JS string or Uint8Array into scratch (or temporary malloc if > bufSize).
  // Returns { ptr, len, owned } where caller must m._free(ptr) if owned === true.
  function writeBytes(val, bufPtr, bufSize) {
    if (val instanceof Uint8Array) {
      const len = val.length;
      if (len + 1 <= bufSize) {
        const heap = m.HEAPU8;
        heap.set(val, bufPtr);
        heap[bufPtr + len] = 0;
        return { ptr: bufPtr, len, owned: false };
      }
      const ptr = m._malloc(len + 1);
      if (!ptr) throw new Error(`WASM _malloc failed for ${len + 1} bytes`);
      const heap = m.HEAPU8;
      heap.set(val, ptr);
      heap[ptr + len] = 0;
      return { ptr, len, owned: true };
    }
    const str = val == null ? '' : String(val);
    const len = m.lengthBytesUTF8(str);
    if (len + 1 <= bufSize) {
      m.stringToUTF8(str, bufPtr, len + 1);
      return { ptr: bufPtr, len, owned: false };
    }
    const ptr = m._malloc(len + 1);
    if (!ptr) throw new Error(`WASM _malloc failed for ${len + 1} bytes`);
    m.stringToUTF8(str, ptr, len + 1);
    return { ptr, len, owned: true };
  }

  function to_luastring(s) {
    if (s instanceof Uint8Array) return s;
    return s == null ? '' : String(s);
  }

  function to_jsstring(s) {
    if (s == null) return '';
    if (typeof s === 'string') return s;
    if (s === EMPTY_LUA_STRING) return '';
    if (s instanceof Uint8Array) return textDecoder.decode(s);
    return String(s);
  }

  const lua = {
    LUA_OK: 0,
    LUA_YIELD: 1,
    LUA_ERRRUN: 2,
    LUA_ERRSYNTAX: 3,
    LUA_ERRMEM: 4,
    LUA_ERRERR: 5,
    LUA_MULTRET: -1,
    LUA_REGISTRYINDEX,
    LUA_TNONE: -1,
    LUA_TNIL: 0,
    LUA_TBOOLEAN: 1,
    LUA_TLIGHTUSERDATA: 2,
    LUA_TNUMBER: 3,
    LUA_TSTRING: 4,
    LUA_TTABLE: 5,
    LUA_TFUNCTION: 6,
    LUA_TUSERDATA: 7,
    LUA_TTHREAD: 8,

    lua_absindex(L, idx) {
      return m._lua_absindex(L, idx);
    },
    lua_checkstack(L, n) {
      return m._lua_checkstack(L, n) !== 0;
    },
    lua_close(L) {
      m._lua_close(L);
      activeStates.delete(L);
      if (activeStates.size === 0) {
        cfuncMap.clear();
      }
    },
    lua_createtable(L, narr = 0, nrec = 0) {
      m._lua_createtable(L, narr | 0, nrec | 0);
    },
    lua_newtable(L) {
      m._lua_createtable(L, 0, 0);
    },
    lua_error(L) {
      return m._lua_error(L);
    },
    lua_getfield(L, idx, k) {
      const w = writeBytes(k, scratchPtr, SCRATCH_SIZE);
      try {
        return m._lua_getfield(L, idx, w.ptr);
      } finally {
        if (w.owned) m._free(w.ptr);
      }
    },
    lua_getglobal(L, name) {
      const w = writeBytes(name, scratchPtr, SCRATCH_SIZE);
      try {
        return m._lua_getglobal(L, w.ptr);
      } finally {
        if (w.owned) m._free(w.ptr);
      }
    },
    lua_getmetatable(L, idx) {
      return m._lua_getmetatable(L, idx);
    },
    lua_gettable(L, idx) {
      return m._lua_gettable(L, idx);
    },
    lua_gettop(L) {
      return m._lua_gettop(L);
    },
    lua_isboolean(L, idx) {
      return m._lua_type(L, idx) === 1;
    },
    lua_isfunction(L, idx) {
      return m._lua_type(L, idx) === 6;
    },
    lua_isinteger(L, idx) {
      return m._lua_isinteger(L, idx) !== 0;
    },
    lua_isnil(L, idx) {
      return m._lua_type(L, idx) === 0;
    },
    lua_isnone(L, idx) {
      return m._lua_type(L, idx) === -1;
    },
    lua_isnoneornil(L, idx) {
      return m._lua_type(L, idx) <= 0;
    },
    lua_isnumber(L, idx) {
      return m._lua_isnumber(L, idx) !== 0;
    },
    lua_isstring(L, idx) {
      return m._lua_isstring(L, idx) !== 0;
    },
    lua_istable(L, idx) {
      return m._lua_type(L, idx) === 5;
    },
    lua_next(L, idx) {
      return m._lua_next(L, idx);
    },
    lua_pcall(L, nargs, nresults, msgh = 0) {
      return m._lua_pcallk(L, nargs | 0, nresults | 0, msgh | 0, 0, 0);
    },
    lua_pop(L, n) {
      m._lua_settop(L, -(n | 0) - 1);
    },
    lua_pushboolean(L, b) {
      m._lua_pushboolean(L, b ? 1 : 0);
    },
    lua_pushcfunction(L, fn) {
      let id = cfuncIds.get(fn);
      if (id === undefined) {
        id = nextCfuncId++;
        cfuncIds.set(fn, id);
        cfuncMap.set(id, fn);
      }
      m._lua_pushinteger(L, BigInt(id));
      m._lua_pushcclosure(L, trampolinePtr, 1);
    },
    lua_pushinteger(L, n) {
      m._lua_pushinteger(L, toSafeBigInt(n));
    },
    lua_pushnil(L) {
      m._lua_pushnil(L);
    },
    lua_pushnumber(L, n) {
      m._lua_pushnumber(L, Number(n));
    },
    lua_pushlstring(L, s, len) {
      const w = writeBytes(s, scratchPtr, SCRATCH_SIZE);
      try {
        const useLen = (typeof len === 'number' && len >= 0 && len < w.len) ? len : w.len;
        m._lua_pushlstring(L, w.ptr, useLen);
      } finally {
        if (w.owned) m._free(w.ptr);
      }
    },
    lua_pushstring(L, s) {
      if (s == null) {
        m._lua_pushnil(L);
        return;
      }
      const w = writeBytes(s, scratchPtr, SCRATCH_SIZE);
      try {
        m._lua_pushlstring(L, w.ptr, w.len);
      } finally {
        if (w.owned) m._free(w.ptr);
      }
    },
    lua_pushvalue(L, idx) {
      m._lua_pushvalue(L, idx);
    },
    lua_rawequal(L, idx1, idx2) {
      return m._lua_rawequal(L, idx1, idx2) !== 0;
    },
    lua_rawget(L, idx) {
      return m._lua_rawget(L, idx);
    },
    lua_rawgeti(L, idx, n) {
      return m._lua_rawgeti(L, idx, toSafeBigInt(n));
    },
    lua_rawlen(L, idx) {
      return Number(m._lua_rawlen(L, idx)) >>> 0;
    },
    lua_rawset(L, idx) {
      m._lua_rawset(L, idx);
    },
    lua_rawseti(L, idx, n) {
      m._lua_rawseti(L, idx, toSafeBigInt(n));
    },
    lua_remove(L, idx) {
      m._lua_rotate(L, idx, -1);
      m._lua_settop(L, -2);
    },
    lua_setfield(L, idx, k) {
      const w = writeBytes(k, scratchPtr, SCRATCH_SIZE);
      try {
        m._lua_setfield(L, idx, w.ptr);
      } finally {
        if (w.owned) m._free(w.ptr);
      }
    },
    lua_setglobal(L, name) {
      const w = writeBytes(name, scratchPtr, SCRATCH_SIZE);
      try {
        m._lua_setglobal(L, w.ptr);
      } finally {
        if (w.owned) m._free(w.ptr);
      }
    },
    lua_setmetatable(L, idx) {
      return m._lua_setmetatable(L, idx);
    },
    lua_settable(L, idx) {
      m._lua_settable(L, idx);
    },
    lua_settop(L, idx) {
      m._lua_settop(L, idx | 0);
    },
    lua_toboolean(L, idx) {
      return m._lua_toboolean(L, idx) !== 0;
    },
    lua_tointeger(L, idx) {
      return Number(m._lua_tointegerx(L, idx, 0));
    },
    lua_tointegerx(L, idx) {
      const v = m._lua_tointegerx(L, idx, isnumPtr);
      return m.HEAP32[isnumPtr >> 2] !== 0 ? Number(v) : false;
    },
    lua_tonumber(L, idx) {
      return m._lua_tonumberx(L, idx, 0);
    },
    lua_tonumberx(L, idx) {
      const v = m._lua_tonumberx(L, idx, isnumPtr);
      return m.HEAP32[isnumPtr >> 2] !== 0 ? v : false;
    },
    lua_tolstring(L, idx) {
      const ptr = m._lua_tolstring(L, idx, lenPtr);
      if (!ptr) return null;
      return decodeUtf8(ptr, m.HEAPU32[lenPtr >> 2]);
    },
    lua_tostring(L, idx) {
      const ptr = m._lua_tolstring(L, idx, lenPtr);
      if (!ptr) return null;
      return decodeUtf8(ptr, m.HEAPU32[lenPtr >> 2]);
    },
    lua_type(L, idx) {
      return m._lua_type(L, idx);
    },
    lua_typename(L, tp) {
      if (tp >= 0 && tp < TYPE_NAMES.length) return TYPE_NAMES[tp];
      return 'no value';
    },
  };

  const lauxlib = {
    LUA_NOREF: -2,
    LUA_REFNIL: -1,

    luaL_newstate() {
      const L = m._luaL_newstate();
      if (L) activeStates.add(L);
      return L;
    },
    luaL_checkstring(L, arg) {
      const ptr = m._luaL_checklstring(L, arg, lenPtr);
      if (!ptr) return null;
      return decodeUtf8(ptr, m.HEAPU32[lenPtr >> 2]);
    },
    luaL_checklstring(L, arg) {
      const ptr = m._luaL_checklstring(L, arg, lenPtr);
      if (!ptr) return null;
      return decodeUtf8(ptr, m.HEAPU32[lenPtr >> 2]);
    },
    luaL_tolstring(L, idx) {
      const ptr = m._luaL_tolstring(L, idx, lenPtr);
      if (!ptr) return null;
      return decodeUtf8(ptr, m.HEAPU32[lenPtr >> 2]);
    },
    luaL_loadbuffer(L, buff, sz, name) {
      // Always compute true UTF-8 byte length when buff is a JS string (callers may pass UTF-16 .length or null).
      const wb = writeBytes(buff, scratchPtr, SCRATCH_SIZE);
      const wn = writeBytes(name || '=chunk', nameScratchPtr, 4096);
      try {
        const byteLen = (buff instanceof Uint8Array && typeof sz === 'number' && sz >= 0) ? sz : wb.len;
        return m._luaL_loadbufferx(L, wb.ptr, byteLen, wn.ptr, 0);
      } finally {
        if (wb.owned) m._free(wb.ptr);
        if (wn.owned) m._free(wn.ptr);
      }
    },
    luaL_loadstring(L, s) {
      return lauxlib.luaL_loadbuffer(L, s, null, '=string');
    },
    luaL_ref(L, t) {
      return m._luaL_ref(L, t);
    },
    luaL_unref(L, t, ref) {
      m._luaL_unref(L, t, ref | 0);
    },
    luaL_error(L, msg) {
      lua.lua_pushstring(L, String(msg || 'error'));
      return m._lua_error(L);
    },
  };

  const lualib = {
    luaL_openlibs(L) {
      m._luaL_openlibs(L);
      // Inject Lua 5.3 -> 5.4 math compatibility helpers without touching game Lua source files
      const st = lauxlib.luaL_loadbuffer(L, LUA54_COMPAT_SHIM, null, '@lua54_compat');
      if (st === 0) {
        m._lua_pcallk(L, 0, 0, 0, 0, 0);
      } else {
        m._lua_settop(L, -2);
      }
    },
  };

  return {
    __isWasm: true,
    __engine: 'wasmoon-lua5.4',
    lua,
    lauxlib,
    lualib,
    to_luastring,
    to_jsstring,
    close() {
      if (this._isClosed) return;
      this._isClosed = true;
      cfuncMap.clear();
      activeStates.clear();
      try {
        m._free(scratchPtr);
        m._free(nameScratchPtr);
        m._free(lenPtr);
        m._free(isnumPtr);
        if (typeof m.removeFunction === 'function') {
          m.removeFunction(trampolinePtr);
        }
      } catch { /* ignore */ }
    },
  };
}

let cachedAdapterPromise = null;

/**
 * Initialize (once) and return the Fengari-compatible Lua 5.4 WASM adapter.
 * Expects `globalThis.wasmoon` (loaded from `public/libs/wasmoon.js`).
 */
export function initFengariWasm(wasmUrl = './public/libs/lua54.wasm') {
  if (cachedAdapterPromise) return cachedAdapterPromise;
  const wasmoonLib = globalThis.wasmoon;
  if (!wasmoonLib?.LuaWasm?.initialize) {
    return Promise.reject(new Error('Wasmoon script not loaded (public/libs/wasmoon.js)'));
  }
  cachedAdapterPromise = wasmoonLib.LuaWasm.initialize(wasmUrl).then((luaWasm) =>
    createFengariWasmAdapter(luaWasm, wasmoonLib.LUA_REGISTRYINDEX ?? -1001000)
  );
  // Tải lỗi (mạng chập chờn) thì bỏ kết quả hỏng để lần gọi sau tải lại được.
  cachedAdapterPromise.catch(() => { cachedAdapterPromise = null; });
  return cachedAdapterPromise;
}
