-- Config.InfiniteTables
-- Virtual (infinite) Story / Nightmare / Elite chapter rows. The web/Electron host
-- (src/cocos_shim/LuaHostExtensions.js) installs the same patch inline and sets
-- _G.__INU_PATCH_NM_EL; native C++ clients do not, so they load this module instead.
if _G.__INU_PATCH_NM_EL then return true end

-- Infinite Story Chapters (Ch 71+ / ChapterModelId >= 81) — preserves Ch 1..70 verbatim (including APK story Ch 1..7)
do
  local synth_ch_cache = {}
  local synth_node_cache = {}
  local synth_box_cache = {}
  local synth_road_cache = {}
  local synth_bg_cache = {}

  local function tpl_ch_id(chId)
    return 31 + ((chId - 81) % 50)
  end
  local function reward_tpl_ch_id(chId)
    return 71 + ((chId - 81) % 10)
  end
  local function shallow_copy(src)
    local dst = {}
    if type(src) == "table" then
      for k, v in pairs(src) do dst[k] = v end
    end
    return dst
  end

  local function patch_infinite_story_tables()
    if BattleChapterModel and BattleChapterModel.items and not BattleChapterModel.__inf_patched then
      BattleChapterModel.__inf_patched = true
      BattleChapterModel.items_count = 999999
      local items = BattleChapterModel.items
      setmetatable(items, {
        __index = function(t, key)
          local chId = tonumber(key)
          if not chId or chId < 81 or math.floor(chId) ~= chId then return nil end
          if synth_ch_cache[chId] then return synth_ch_cache[chId] end
          local tpl = rawget(t, tpl_ch_id(chId)) or rawget(t, 80)
          if not tpl then return nil end
          local row = shallow_copy(tpl)
          row.ID = chId
          row.name = "Chương " .. tostring(chId - 10)
          row.starCount = 30
          row.boxNum = 3
          row.boxAID = chId * 10 + 1
          row.boxANeedStar = 10
          row.boxBID = chId * 10 + 2
          row.boxBNeedStar = 20
          row.boxCID = chId * 10 + 3
          row.boxCNeedStar = 30
          row.needLV = 80
          row.roadBoxAID = chId * 10 + 1
          row.roadBoxBID = chId * 10 + 2
          row.roadBoxCID = chId * 10 + 3
          synth_ch_cache[chId] = row
          return row
        end
      })
    end

    if BattleNodeModel and BattleNodeModel.items and not BattleNodeModel.__inf_patched then
      BattleNodeModel.__inf_patched = true
      local items = BattleNodeModel.items
      setmetatable(items, {
        __index = function(t, key)
          local nid = tonumber(key)
          if not nid or nid < 8111 or math.floor(nid) ~= nid then return nil end
          local chId = math.floor(nid / 100)
          local ord = nid % 100
          if chId < 81 or ord < 11 or ord > 20 then return nil end
          if synth_node_cache[nid] then return synth_node_cache[nid] end
          local tpl = rawget(t, tpl_ch_id(chId) * 100 + ord) or rawget(t, 8000 + ord)
          if not tpl then return nil end
          local row = shallow_copy(tpl)
          local scale = 1 + math.min(5.0, (chId - 80) * 0.03)
          row.ID = nid
          row.name = tostring(chId - 10) .. "-" .. tostring(ord - 10)
          row.chapterModelID = chId
          row.starCount = 3
          row.dropGold = math.floor((tonumber(tpl.dropGold) or 465) * scale)
          row.dropHeroExp = math.floor((tonumber(tpl.dropHeroExp) or 235) * scale)
          row.guideType = 0
          synth_node_cache[nid] = row
          return row
        end
      })
    end

    if BattleChapterBoxRelation and BattleChapterBoxRelation.items and not BattleChapterBoxRelation.__inf_patched then
      BattleChapterBoxRelation.__inf_patched = true
      local items = BattleChapterBoxRelation.items
      setmetatable(items, {
        __index = function(t, key)
          local bid = tonumber(key)
          if not bid or bid < 811 or math.floor(bid) ~= bid then return nil end
          local chId = math.floor(bid / 10)
          local slot = bid % 10
          if chId < 81 or slot < 1 or slot > 3 then return nil end
          if synth_box_cache[bid] then return synth_box_cache[bid] end
          local tpl = rawget(t, reward_tpl_ch_id(chId) * 10 + slot) or rawget(t, 800 + slot)
          if not tpl then return nil end
          local row = shallow_copy(tpl)
          row.boxID = bid
          synth_box_cache[bid] = row
          return row
        end
      })
    end

    if BattleRoadBoxRelation and BattleRoadBoxRelation.items and not BattleRoadBoxRelation.__inf_patched then
      BattleRoadBoxRelation.__inf_patched = true
      local items = BattleRoadBoxRelation.items
      setmetatable(items, {
        __index = function(t, key)
          local bid = tonumber(key)
          if not bid or bid < 811 or math.floor(bid) ~= bid then return nil end
          local chId = math.floor(bid / 10)
          local slot = bid % 10
          if chId < 81 or slot < 1 or slot > 3 then return nil end
          if synth_road_cache[bid] then return synth_road_cache[bid] end
          local layoutTpl = rawget(t, tpl_ch_id(chId) * 10 + slot) or rawget(t, 800 + slot)
          local rewardTpl = rawget(t, reward_tpl_ch_id(chId) * 10 + slot) or layoutTpl
          if not layoutTpl then return nil end
          local row = shallow_copy(rewardTpl)
          row.roadBoxID = bid
          local needOrd = (tonumber(layoutTpl.needNodeModelID) or (8010 + slot * 3)) % 100
          row.needNodeModelID = chId * 100 + needOrd
          synth_road_cache[bid] = row
          return row
        end
      })
    end

    if BattleNodeBgRelation and BattleNodeBgRelation.items and not BattleNodeBgRelation.__inf_patched then
      BattleNodeBgRelation.__inf_patched = true
      local items = BattleNodeBgRelation.items
      setmetatable(items, {
        __index = function(t, key)
          local nid = tonumber(key)
          if not nid or nid < 8111 or math.floor(nid) ~= nid then return nil end
          local chId = math.floor(nid / 100)
          local ord = nid % 100
          if chId < 81 or ord < 11 or ord > 20 then return nil end
          if synth_bg_cache[nid] then return synth_bg_cache[nid] end
          local tpl = rawget(t, tpl_ch_id(chId) * 100 + ord) or rawget(t, 8000 + ord)
          synth_bg_cache[nid] = tpl
          return tpl
        end
      })
    end
  end

  local orig_req = _G.require
  if type(orig_req) == "function" then
    _G.require = function(modname, ...)
      local r1, r2 = orig_req(modname, ...)
      if type(modname) == "string" and (
        modname:find("BattleChapterModel", 1, true)
        or modname:find("BattleNodeModel", 1, true)
        or modname:find("BattleChapterBoxRelation", 1, true)
        or modname:find("BattleRoadBoxRelation", 1, true)
        or modname:find("BattleNodeBgRelation", 1, true)
        or modname:find("RequireAllConfig", 1, true)
      ) then
        patch_infinite_story_tables()
      end
      return r1, r2
    end
  end
  patch_infinite_story_tables()
end

do
  local synth_nm_ch_cache = {}
  local synth_nm_node_cache = {}
  local synth_nm_box_cache = {}
  local synth_el_node_cache = {}

  local function shallow_copy(src)
    local dst = {}
    if type(src) == "table" then
      for k, v in pairs(src) do dst[k] = v end
    end
    return dst
  end

  local function scale_res_str(resStr, scale)
    if type(resStr) ~= "string" or resStr == "" then return resStr end
    local res = {}
    for part in string.gmatch(resStr, "[^%|]+") do
      local f = {}
      for item in string.gmatch(part, "[^,]+") do
        table.insert(f, item)
      end
      if #f >= 3 then
        local t = string.gsub(f[1] or "", "%s+", "")
        if t ~= "1111" then
          local n = tonumber(f[3]) or 0
          local scaled = math.min(9e15, math.floor(n * scale))
          f[3] = string.format("%.0f", scaled)
          table.insert(res, table.concat(f, ","))
        end
      else
        table.insert(res, part)
      end
    end
    return table.concat(res, "||")
  end

  _G.NightmareVirtualDropRows = function(nodeId)
    local nid = tonumber(nodeId)
    if not nid or nid <= 7520 or math.floor(nid) ~= nid then return {} end
    local chId = math.floor(nid / 100)
    local ord = nid % 100
    if chId < 76 or chId > 100010 or ord < 11 or ord > 20 then return {} end
    local rewardTpl = 66 + ((chId - 76) % 10)
    local rewardNodeId = rewardTpl * 100 + ord
    local k = chId - 75
    local scale = 1 + math.min(50, k * 0.02)
    local res = {}
    if NightmareNodeDropModel and NightmareNodeDropModel.items then
      for _, v in pairs(NightmareNodeDropModel.items) do
        if v.nodeModelID == rewardNodeId then
          local row = shallow_copy(v)
          row.nodeModelID = nid
          local num = tonumber(v.num) or 0
          row.num = math.max(1, math.floor(num * scale))
          table.insert(res, row)
        end
      end
    end
    return res
  end

  _G.EliteVirtualDropRows = function(nodeId)
    local nid = tonumber(nodeId)
    if not nid or nid <= 46 or math.floor(nid) ~= nid then return {} end
    if nid > 100046 then return {} end
    local k = nid - 46
    local scale = 1 + math.min(50, k * 0.03)
    local res = {}
    if ElitebattleNodeDropRelation and ElitebattleNodeDropRelation.items then
      for _, v in pairs(ElitebattleNodeDropRelation.items) do
        if v.nodeModelID == 46 and tonumber(v.typeID) ~= 1111 then
          local row = shallow_copy(v)
          row.nodeModelID = nid
          local num = tonumber(v.num) or 0
          row.num = math.max(1, math.floor(num * scale))
          table.insert(res, row)
        end
      end
    end
    return res
  end

  local function patch_infinite_nightmare_elite_tables()
    if NightmareChapterModel and NightmareChapterModel.items and not NightmareChapterModel.__inf_patched then
      NightmareChapterModel.__inf_patched = true
      NightmareChapterModel.items_count = 100000
      local items = NightmareChapterModel.items
      setmetatable(items, {
        __index = function(t, key)
          local chId = tonumber(key)
          if not chId or chId < 76 or chId > 100010 or math.floor(chId) ~= chId then return nil end
          if synth_nm_ch_cache[chId] then return synth_nm_ch_cache[chId] end
          local layoutTpl = 11 + ((chId - 76) % 65)
          local tpl = rawget(t, layoutTpl) or rawget(t, 75)
          if not tpl then return nil end
          local row = shallow_copy(tpl)
          row.ID = chId
          row.name = "Chương " .. tostring(chId - 10)
          row.needLV = 80
          row.starCount = 60
          row.boxNum = 3
          row.boxAID = chId * 10 + 1
          row.boxANeedStar = 20
          row.boxBID = chId * 10 + 2
          row.boxBNeedStar = 40
          row.boxCID = chId * 10 + 3
          row.boxCNeedStar = 60
          synth_nm_ch_cache[chId] = row
          return row
        end
      })
    end

    if NightmareNodeModel and NightmareNodeModel.items and not NightmareNodeModel.__inf_patched then
      NightmareNodeModel.__inf_patched = true
      local items = NightmareNodeModel.items
      setmetatable(items, {
        __index = function(t, key)
          local nid = tonumber(key)
          if not nid or nid < 7611 or math.floor(nid) ~= nid then return nil end
          local chId = math.floor(nid / 100)
          local ord = nid % 100
          if chId < 76 or chId > 100010 or ord < 11 or ord > 20 then return nil end
          if synth_nm_node_cache[nid] then return synth_nm_node_cache[nid] end
          local layoutTpl = 11 + ((chId - 76) % 65)
          local rewardTpl = 66 + ((chId - 76) % 10)
          local tpl = rawget(t, layoutTpl * 100 + ord) or rawget(t, 7500 + ord)
          if not tpl then return nil end
          local rewardNode = rawget(t, rewardTpl * 100 + ord) or tpl
          local k = chId - 75
          local scale = 1 + math.min(50, k * 0.02)
          local row = shallow_copy(tpl)
          row.ID = nid
          row.chapterModelID = chId
          row.name = tostring(chId - 10) .. "-" .. tostring(ord - 10)
          row.dropGold = math.floor((tonumber(rewardNode.dropGold) or 0) * scale)
          row.dropHeroExp = math.floor((tonumber(rewardNode.dropHeroExp) or 0) * scale)
          synth_nm_node_cache[nid] = row
          return row
        end
      })
    end

    if NightmareChapterBoxRelation and NightmareChapterBoxRelation.items and not NightmareChapterBoxRelation.__inf_patched then
      NightmareChapterBoxRelation.__inf_patched = true
      local items = NightmareChapterBoxRelation.items
      setmetatable(items, {
        __index = function(t, key)
          local bid = tonumber(key)
          if not bid or bid < 761 or math.floor(bid) ~= bid then return nil end
          local chId = math.floor(bid / 10)
          local slot = bid % 10
          if chId < 76 or chId > 100010 or slot < 1 or slot > 3 then return nil end
          if synth_nm_box_cache[bid] then return synth_nm_box_cache[bid] end
          local rewardTpl = 66 + ((chId - 76) % 10)
          local tpl = rawget(t, rewardTpl * 10 + slot) or rawget(t, 750 + slot)
          if not tpl then return nil end
          local k = chId - 75
          local scale = 1 + math.min(50, k * 0.02)
          local row = shallow_copy(tpl)
          row.boxID = bid
          if row.outputResource then
            row.outputResource = scale_res_str(row.outputResource, scale)
          end
          synth_nm_box_cache[bid] = row
          return row
        end
      })
    end

    if ElitebattleNodeModel and ElitebattleNodeModel.items and not ElitebattleNodeModel.__inf_patched then
      ElitebattleNodeModel.__inf_patched = true
      ElitebattleNodeModel.items_count = 100036
      local items = ElitebattleNodeModel.items
      setmetatable(items, {
        __index = function(t, key)
          local nid = tonumber(key)
          if not nid or nid < 47 or nid > 100046 or math.floor(nid) ~= nid then return nil end
          if synth_el_node_cache[nid] then return synth_el_node_cache[nid] end
          local row46 = rawget(t, 46)
          if not row46 then return nil end
          local picTplId = 11 + ((nid - 47) % 36)
          local picRow = rawget(t, picTplId) or row46
          local k = nid - 46
          local scale = 1 + math.min(50, k * 0.03)
          local row = shallow_copy(row46)
          row.ID = nid
          row.pic = picRow.pic
          row.name = "Chương " .. tostring(nid - 10)
          row.needLV = 11
          row.dropGold = math.floor((tonumber(row46.dropGold) or 0) * scale)
          row.dropHeroExp = math.floor((tonumber(row46.dropHeroExp) or 0) * scale)
          if row.firstReward then
            local scaled = scale_res_str(row.firstReward, scale)
            -- KC giữ nguyên 500 mỗi chương, không nhân.
            local diamondEntry = string.match(row46.firstReward, "1111,[0-9]+,[0-9]+")
            if diamondEntry then
              row.firstReward = diamondEntry .. "||" .. scaled
            else
              row.firstReward = scaled
            end
          end
          row.needBattleNodeModelID = (nid + 19) * 100 + 20
          row.proposeFAP = string.format("%.0f", 120000 * (1.03 ^ math.min(k, 400))) .. "K"
          synth_el_node_cache[nid] = row
          return row
        end
      })
    end
  end

  local orig_req = _G.require
  if type(orig_req) == "function" then
    _G.require = function(modname, ...)
      local r1, r2 = orig_req(modname, ...)
      if type(modname) == "string" and (
        modname:find("NightmareChapterModel", 1, true)
        or modname:find("NightmareNodeModel", 1, true)
        or modname:find("NightmareChapterBoxRelation", 1, true)
        or modname:find("NightmareNodeDropModel", 1, true)
        or modname:find("ElitebattleNodeModel", 1, true)
        or modname:find("ElitebattleNodeDropRelation", 1, true)
        or modname:find("RequireAllConfig", 1, true)
      ) then
        patch_infinite_nightmare_elite_tables()
      end
      return r1, r2
    end
  end
  patch_infinite_nightmare_elite_tables()
  _G.__INU_PATCH_NM_EL = patch_infinite_nightmare_elite_tables
end

return true
