"use strict";

const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { parentPort } = require("node:worker_threads");

const WEB_ROOT = path.resolve(__dirname, "..");
const PUBLIC_ROOT = path.join(WEB_ROOT, "public");
const SRC_ROOT = path.join(PUBLIC_ROOT, "src");
const LIBS_ROOT = path.join(PUBLIC_ROOT, "libs");
const WASM_PATH = path.join(LIBS_ROOT, "lua54.wasm");
const WASMOON_PATH = path.join(LIBS_ROOT, "wasmoon.js");
const POLYFILLS_PATH = path.join(LIBS_ROOT, "lua_polyfills.lua");
const HOST_EXT_PATH = path.join(WEB_ROOT, "src", "cocos_shim", "LuaHostExtensions.js");

const MAX_RECORDS = 5000;

let cachedWasmoon = null;
const engines = {
  web: null,
  std: null,
  native: null,
};

function loadWasmoon() {
  if (cachedWasmoon) return cachedWasmoon;
  const src = fs.readFileSync(WASMOON_PATH, "utf8");
  const virtualFilename = path.join(__dirname, "wasmoon_embedded.cjs");
  const mod = new Module(virtualFilename, module);
  mod.filename = virtualFilename;
  mod.paths = Module._nodeModulePaths(path.dirname(WASMOON_PATH));
  mod._compile(src, virtualFilename);
  cachedWasmoon = mod.exports;
  return cachedWasmoon;
}

function extractBit32Block() {
  const hx = fs.readFileSync(HOST_EXT_PATH, "utf8");
  const bit32Marker = hx.indexOf("_G.bit32 = Bit32Mod");
  const a = bit32Marker >= 0 ? hx.lastIndexOf("  local function integer_value", bit32Marker) : -1;
  const endMark = 'package.preload["CSCommon.LMMath.Bit32"] = function() return Bit32Mod end';
  const b = hx.indexOf(endMark);
  if (a < 0 || b < 0 || b < a) {
    throw new Error("Failed to extract Bit32Mod from LuaHostExtensions.js");
  }
  return hx.slice(a, b + endMark.length);
}

const LUA_DRIVER = `
function TR(s, ...) return s end
package.path = ""
table.insert(package.searchers, 2, function(name)
  local src = __read(name)
  if not src then return "\\n\\tno game file " .. name end
  local f, e = load(src, "@" .. name); if not f then error(e) end
  return f
end)
require("CSCommon.NewObject")
require("CSCommon.jsonlua")
require("Config.Enums")
require("Config.HeroModel")
require("Config.RebornLvModel")
BattleCalc = require("CSCommon.BattleCalc")
Hero = require("CSCommon.Hero")
require("CSCommon.ServerInterface")

local function resolveFightAttr()
  local attr = _G.FightEnum_FightAttr
  if type(attr) ~= "table" then
    local okFE, fe = pcall(require, "CSCommon.FightEnum")
    if type(_G.FightEnum_FightAttr) == "table" then
      attr = _G.FightEnum_FightAttr
    elseif okFE and type(fe) == "table" then
      if type(fe.FightAttr) == "table" then
        attr = fe.FightAttr
      elseif type(fe.FightEnum_FightAttr) == "table" then
        attr = fe.FightEnum_FightAttr
      elseif fe.hp ~= nil or fe.dam ~= nil then
        attr = fe
      end
    end
  end
  if type(attr) == "table" then
    return attr.hp, attr.dam
  end
  return nil, nil
end

local HP_ATTR, DAM_ATTR = resolveFightAttr()

local function classifyPos(pos)
  if type(pos) ~= "number" then return false, nil end
  if (pos >= 1 and pos <= 6) or pos == 16 then
    return true, true
  end
  if (pos >= 7 and pos <= 12) or pos == 17 then
    return true, false
  end
  return false, nil
end

function replay(infoJson, recordsJson)
  if HP_ATTR == nil and DAM_ATTR == nil then
    HP_ATTR, DAM_ATTR = resolveFightAttr()
  end

  local info = _json._decode(infoJson)
  local battles = ConvertDataToBattleData(info)
  local b = type(battles) == "table" and battles[1] or nil
  if not b then error("ConvertDataToBattleData returned empty") end

  local start = {}
  local rawHeros = info and info.FightObjs and info.FightObjs[1] and info.FightObjs[1].Heros
  for i = 7, 12 do
    if b.heros and b.heros[i] then
      local rawH = rawHeros and (rawHeros[i] or rawHeros[tostring(i)])
      local hp = rawH and tonumber(rawH.HP)
      if hp then
        start[i] = hp
      end
    end
  end

  local byStep = {}
  local hasRecords = false
  if type(recordsJson) == "string" and recordsJson ~= "" then
    local recs = _json._decode(recordsJson)
    if type(recs) == "table" then
      for i = 1, #recs do
        local rec = recs[i]
        if type(rec) == "table" and type(rec.step) == "number" then
          hasRecords = true
          local st = rec.step
          local list = byStep[st]
          if not list then
            list = {}
            byStep[st] = list
          end
          list[#list + 1] = rec
        end
      end
    end
  end

  local c = newObject(BattleCalc)
  local ok = c:init(b.heros, b.teamData, b.petData, 30, b.randNums, b.isPvP)
  if not ok then error("BattleCalc init failed") end

  local statDamage = 0
  local hpAttr = HP_ATTR
  local damAttr = DAM_ATTR

  local function recordBuffRecords(records, fallbackFromPos)
    if type(records) ~= "table" then return end
    for _, q in pairs(records) do
      if type(q) == "table" and q.attrType ~= nil and q.attrChangeValue ~= nil then
        if (hpAttr ~= nil and q.attrType == hpAttr) or (damAttr ~= nil and q.attrType == damAttr) then
          local val = tonumber(q.attrChangeValue) or 0
          if val < 0 then
            local toPos = tonumber(q.posID)
            local fromPos = tonumber(q.buffHeroPosID) or fallbackFromPos or toPos
            local _, toIsAlly = classifyPos(toPos)
            local fromValid, fromIsAlly = classifyPos(fromPos)
            if fromValid and fromIsAlly and (fromIsAlly ~= toIsAlly or fromPos ~= toPos) then
              statDamage = statDamage + (-val)
            end
          end
        end
      end
    end
  end

  local function recordFightRetDamage(mFightRetData)
    if type(mFightRetData) ~= "table" then return end
    if type(mFightRetData.FightRecords) == "table" then
      for _, path in pairs(mFightRetData.FightRecords) do
        if type(path) == "table" then
          local fromPos = tonumber(path.posID)
          local fromValid, fromIsAlly = classifyPos(fromPos)
          if type(path.AffectLists) == "table" then
            for _, q in pairs(path.AffectLists) do
              if type(q) == "table" then
                local toPos = tonumber(q.posID)
                local _, toIsAlly = classifyPos(toPos)
                local qHp = tonumber(q.hp) or 0
                if qHp < 0 then
                  if fromValid and fromIsAlly and (fromIsAlly ~= toIsAlly or fromPos ~= toPos) then
                    statDamage = statDamage + (-qHp)
                  end
                end
                recordBuffRecords(q.beforeCalcBuffRecords, fromPos)
                recordBuffRecords(q.afterCalcBuffRecords, fromPos)
              end
            end
          end
          recordBuffRecords(path.beforeCalcBuffRecords, fromPos)
          recordBuffRecords(path.afterCalcBuffRecords, fromPos)
        end
      end
    end
    recordBuffRecords(mFightRetData.beforeCalcBuffRecords, nil)
    recordBuffRecords(mFightRetData.afterCalcBuffRecords, nil)
  end

  local autoPlay = not hasRecords
  local skipMode = false
  local steps = 0
  local manualSkills = 0
  local last = nil

  for n = 1, 20000 do
    local stepRecs = byStep[n]
    local manualPos = nil
    if stepRecs then
      for i = 1, #stepRecs do
        local rec = stepRecs[i]
        if rec.skip then
          skipMode = true
        end
        if type(rec.afk) == "boolean" then
          autoPlay = rec.afk
        end
        if type(rec.posID) == "number" then
          manualPos = rec.posID
        end
      end
    end

    local r
    if skipMode then
      r = c:fightATimes({autoPlay = true})
    elseif manualPos ~= nil then
      manualSkills = manualSkills + 1
      r = c:fightATimes({skill = {posID = manualPos}})
    else
      r = c:fightATimes({autoPlay = autoPlay})
    end

    if not r then break end
    steps = steps + 1
    last = r
    recordFightRetDamage(r)
    if r.isWin ~= nil or r.resultType ~= nil then break end
  end

  local hpDamage = 0
  for i = 7, 12 do
    if start[i] then
      local h = c.mHeros and c.mHeros[i]
      hpDamage = hpDamage + start[i] - math.max(0, h and h:getHP() or 0)
    end
  end

  -- Máu cuối trận của từng vị trí, để so với máu mà máy người chơi báo lên.
  local finalHp = {}
  for i = 1, 12 do
    local h = c.mHeros and c.mHeros[i]
    if h then finalHp[#finalHp + 1] = string.format("[%d,%.0f]", i, h:getHP() or 0) end
  end

  if hpDamage == 0 then hpDamage = 0 end
  if statDamage == 0 then statDamage = 0 end
  local serverDamage = (hpDamage > 0) and math.max(hpDamage, statDamage) or statDamage
  if serverDamage == 0 then serverDamage = 0 end
  local rounds = tonumber(last and last.roundCount) or 0
  local replayWin = (type(last) == "table" and last.isWin == true) and 1 or 0

  collectgarbage("collect")

  return string.format(
    '{"hpDamage":%.0f,"statDamage":%.0f,"serverDamage":%.0f,"rounds":%d,"steps":%d,"manualSkills":%d,"win":%d,"hp":[%s]}',
    hpDamage,
    statDamage,
    serverDamage,
    rounds,
    steps,
    manualSkills,
    replayWin,
    table.concat(finalHp, ",")
  )
end

function judge(infoJson)
  local info = _json._decode(infoJson)
  local battles = ConvertDataToBattleData(info)
  local b = type(battles) == "table" and battles[1] or nil
  if not b then error("ConvertDataToBattleData returned empty") end

  local rawObj = info and info.FightObjs and info.FightObjs[1]
  local rawMax = rawObj and rawObj.CombatRounds
  local maxRounds = 30
  if type(rawMax) == "number" and (rawMax == -1 or rawMax > 0) then
    maxRounds = rawMax
  end

  local c = newObject(BattleCalc)
  local ok = c:init(b.heros, b.teamData, b.petData, maxRounds, b.randNums, b.isPvP)
  if not ok then error("BattleCalc init failed") end

  local last = nil
  for n = 1, 20000 do
    local r = c:fightATimes({autoPlay = true})
    if not r then break end
    last = r
    if r.isWin ~= nil then break end
  end

  local rounds = tonumber(last and last.roundCount) or 0
  local hasWin = type(last) == "table" and type(last.isWin) == "boolean"
  local win = (hasWin and last.isWin) and 1 or 0

  local alive = 0
  for i = 1, 6 do
    local h = c.mHeros and c.mHeros[i]
    if h and (h:getHP() or 0) > 0 then
      alive = alive + 1
    end
  end

  collectgarbage("collect")

  if not hasWin then
    error("PvP battle ended without boolean isWin")
  end

  return string.format('{"win":%d,"rounds":%d,"alive":%d}', win, rounds, alive)
end
`;

// Bộ hàm bit của bản exe/apk (C++): kết quả 32 bit CÓ DẤU, kiểu số thực. Phải giống hệt native_cpp/Source/core/LuaCompatBindings.cpp.
const NATIVE_BIT_LUA = `-- same results as the C++ \`bit\` functions of the exe/apk (signed 32-bit, returned as float)
local function u32(x) x=assert(tonumber(x),"number expected"); if math.type(x)=="float" then x=(x>=0) and math.floor(x) or math.ceil(x); x=math.tointeger(x) or 0 end return x & 0xffffffff end
local function s32(u) u=u & 0xffffffff; if u>=0x80000000 then u=u-0x100000000 end return u+0.0 end
local bit={}
function bit.bxor(a,...) local r=u32(a); for i=1,select("#",...) do r=r ~ u32((select(i,...))) end return s32(r) end
function bit.band(a,...) local r=u32(a); for i=1,select("#",...) do r=r & u32((select(i,...))) end return s32(r) end
function bit.bor(a,...) local r=u32(a); for i=1,select("#",...) do r=r | u32((select(i,...))) end return s32(r) end
function bit.bnot(a) return s32(~u32(a)) end
function bit.lshift(a,n) return s32(u32(a) << (u32(n)&31)) end
function bit.rshift(a,n) return s32(u32(a) >> (u32(n)&31)) end
function bit.rol(a,n) local v,k=u32(a),u32(n)&31; if k==0 then return s32(v) end return s32((v<<k)|(v>>(32-k))) end
function bit.ror(a,n) local v,k=u32(a),u32(n)&31; if k==0 then return s32(v) end return s32((v>>k)|(v<<(32-k))) end
_G.bit=bit; _G.bit32={band=bit.band,bor=bit.bor,bxor=bit.bxor,bnot=bit.bnot,lshift=bit.lshift,rshift=bit.rshift,lrotate=bit.rol,rrotate=bit.ror}
package.loaded["bit32"]=_G.bit32`;

function parseClientRecords(dataStr) {
  if (typeof dataStr !== "string" || !dataStr.trim()) {
    return [];
  }
  let parsed;
  try {
    parsed = JSON.parse(dataStr);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") {
    return [];
  }

  const checkData = parsed.checkData;
  let stage1 = null;
  if (Array.isArray(checkData)) {
    stage1 = checkData[0];
  } else if (checkData && typeof checkData === "object") {
    stage1 = checkData["1"] ?? checkData["0"] ?? null;
  }
  if (!stage1 || typeof stage1 !== "object") {
    return [];
  }

  let rawList;
  if (Array.isArray(stage1)) {
    rawList = stage1;
  } else {
    const keys = Object.keys(stage1).sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a < b ? -1 : a > b ? 1 : 0;
    });
    rawList = keys.map((k) => stage1[k]);
  }

  const out = [];
  for (let i = 0; i < rawList.length && out.length < MAX_RECORDS; i++) {
    const item = rawList[i];
    if (!item || typeof item !== "object") continue;
    const step = Number(item.step);
    if (!Number.isFinite(step) || step < 1) continue;
    const rec = { step: Math.trunc(step) };
    if (item.skip) rec.skip = true;
    if (typeof item.afk === "boolean") rec.afk = item.afk;
    if (item.posID !== undefined && item.posID !== null && item.posID !== "") {
      const posID = Number(item.posID);
      if (Number.isFinite(posID)) rec.posID = posID;
    }
    out.push(rec);
  }
  return out;
}

async function createLuaEngine(variant) {
  const wasmoon = loadWasmoon();
  const eng = await new wasmoon.LuaFactory(WASM_PATH).createEngine();
  eng.global.set("__read", (name) => {
    if (typeof name !== "string" || !name) return null;
    const p = path.join(SRC_ROOT, name.replace(/\./g, "/") + ".lua");
    if (!fs.existsSync(p)) return null;
    let src = fs.readFileSync(p, "utf8");
    if (name === "CSCommon.jsonlua") {
      src = "local _ENV = setmetatable({}, {__index=_G}); _G._json = _ENV; local function module() end\n" + src;
    }
    return src;
  });
  eng.global.set("print", () => {});
  await eng.doString(fs.readFileSync(POLYFILLS_PATH, "utf8"));
  if (variant === "web") {
    await eng.doString(extractBit32Block());
  } else if (variant === "native") {
    await eng.doString(NATIVE_BIT_LUA);
  }
  await eng.doString(LUA_DRIVER);
  const replay = eng.global.get("replay");
  const judge = eng.global.get("judge");
  return { eng, replay, judge };
}

async function getEngine(variant) {
  if (engines[variant]) return engines[variant];
  const created = await createLuaEngine(variant);
  engines[variant] = created;
  return created;
}

async function handleMessage(msg) {
  const id = msg ? msg.id : undefined;
  const variant = msg && (msg.variant === "std" || msg.variant === "native") ? msg.variant : "web";
  try {
    if (!msg || !msg.fightInfo || typeof msg.fightInfo !== "object") {
      throw new Error("Missing or invalid fightInfo");
    }
    const engine = await getEngine(variant);
    const infoJson = JSON.stringify(msg.fightInfo);
    if (msg.kind === "pvp") {
      const rawOut = engine.judge(infoJson);
      if (typeof rawOut !== "string") {
        throw new Error("Lua judge returned non-string result");
      }
      const res = JSON.parse(rawOut);
      if (res.win !== 0 && res.win !== 1) {
        throw new Error("Lua judge returned invalid win");
      }
      parentPort.postMessage({
        id,
        ok: true,
        win: res.win,
        rounds: Number(res.rounds) || 0,
        alive: Number.isInteger(res.alive) ? res.alive : null,
        variant,
      });
      return;
    }
    const records = parseClientRecords(msg.data);
    const recordsJson = records.length > 0 ? JSON.stringify(records) : "";
    const rawOut = engine.replay(infoJson, recordsJson);
    if (typeof rawOut !== "string") {
      throw new Error("Lua replay returned non-string result");
    }
    const res = JSON.parse(rawOut);
    parentPort.postMessage({
      id,
      ok: true,
      win: res.win === 1 ? 1 : 0,
      hpDamage: Number(res.hpDamage) || 0,
      statDamage: Number(res.statDamage) || 0,
      serverDamage: Number(res.serverDamage) || 0,
      rounds: Number(res.rounds) || 0,
      steps: Number(res.steps) || 0,
      manualSkills: Number(res.manualSkills) || 0,
      hp: Array.isArray(res.hp) ? res.hp : [],
      variant,
    });
  } catch (err) {
    parentPort.postMessage({
      id,
      ok: false,
      error: err && err.message ? String(err.message) : String(err),
    });
  }
}

if (parentPort) {
  let chain = Promise.resolve();
  parentPort.on("message", (msg) => {
    chain = chain.then(() => handleMessage(msg));
  });
}

module.exports = {
  parseClientRecords,
};
