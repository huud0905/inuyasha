import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import { _load_items, merge_reward_dict, parse_resource_str } from "./apk_config_engine.js";
import { loadCfg, normalizeHeroRebornId, parseLuaItemsTable } from "./runtime_env.js";
import { grant_reward_list } from "./rpc_common.js";
import * as admin_engine from "./admin_engine.js";
import { chapterBoxKc, dailyChestKc, kc2027On, setKc } from "./kc_2027.js";
import { petSkillAttrStr } from "./pet_skills.js";

let _PET_MODELS_CACHE = null;
let _PET_TAL_MODELS_CACHE = null;
let _REBORN_LV_MODELS_CACHE = null;
let _REBORN_SLOT_RELATION_CACHE = null;
let _REBORN_PRTYPE_RELATION_CACHE = null;
let _REBORN_LV_ACTIVE_MODELS_CACHE = null;
let _EXTRA_CFG_CACHE = null;

export const SLOT_PROPS_SCHEMA_VERSION = 8;

function _safe_load_items(filename, fallback = {}) {
    try {
        const raw = _load_items(filename);
        return raw !== null && raw !== undefined ? raw : fallback;
    } catch {
        return fallback;
    }
}

function _get_extra_stat_cfgs() {
    if (_EXTRA_CFG_CACHE) return _EXTRA_CFG_CACHE;
    const toMap = (raw) => {
        if (_isPlainObject(raw)) return raw;
        if (Array.isArray(raw)) {
            const m = {};
            for (let i = 0; i < raw.length; i++) {
                const r = raw[i];
                if (_isPlainObject(r)) {
                    const k = r.ID ?? r.Id ?? r.id ?? r.Lv ?? r.lv ?? r.liantiLv ?? r.stepNum ?? r.modelId ?? i;
                    m[String(k)] = r;
                }
            }
            return m;
        }
        return {};
    };
    const toList = (raw) => (Array.isArray(raw) ? raw : (_isPlainObject(raw) ? Object.values(raw) : []));
    const maxNumKey = (obj) => {
        let best = 0;
        for (const k of Object.keys(obj || {})) {
            const n = _int(k, -1);
            if (n > best) best = n;
        }
        return best;
    };

    const lianti_lv_rel = toMap(_safe_load_items("LiantiLvRelation.json", {}));
    const godweapon_lv_rel = toMap(_safe_load_items("GodweaponLvRelation.json", {}));
    const upred_models = toMap(_safe_load_items("UpRedModel.json", {}));
    const reborn_cheer_map = toMap(_safe_load_items("HeroRebornCheer.json", {}));

    // Group EquipArtifactRelation by artifactModelID (1=weapon, 2=helmet, 3=clothes, 4=necklace)
    const equip_artifact_by_part = { 1: [], 2: [], 3: [], 4: [] };
    for (const r of toList(_safe_load_items("EquipArtifactRelation.json", {}))) {
        if (!_isPlainObject(r)) continue;
        const part = _int(r.artifactModelID, 0);
        if (equip_artifact_by_part[part]) {
            equip_artifact_by_part[part].push(r);
        }
    }
    for (const arr of Object.values(equip_artifact_by_part)) {
        arr.sort((a, b) => (_int(b.Lv, 0) - _int(a.Lv, 0)) || (_int(b.needEquipNum, 0) - _int(a.needEquipNum, 0)));
    }

    const lianti_dashi_list = toList(_safe_load_items("LiantiDashiRelation.json", {}))
        .filter(_isPlainObject)
        .sort((a, b) => _int(b.needLiantiLv, 0) - _int(a.needLiantiLv, 0));

    // Normalize WarfareLvRelation into { [warfareId]: { [colorLV]: { [LV]: row } } }
    // (local .json stores color tables as 0-based Array while .lua stores 1-based Object)
    const raw_wf = _safe_load_items("WarfareLvRelation.json", {});
    const warfare_lv_rel = {};
    for (const [wfIdKey, colorContainer] of Object.entries(_isPlainObject(raw_wf) ? raw_wf : {})) {
        const byColor = {};
        const colorList = Array.isArray(colorContainer)
            ? colorContainer
            : (_isPlainObject(colorContainer) ? Object.values(colorContainer) : []);
        for (const lvContainer of colorList) {
            const lvRows = Array.isArray(lvContainer)
                ? lvContainer
                : (_isPlainObject(lvContainer) ? Object.values(lvContainer) : []);
            for (const row of lvRows) {
                if (!_isPlainObject(row)) continue;
                const cLv = _int(row.colorLV, 0);
                const lvNum = _int(row.LV, -1);
                if (cLv > 0 && lvNum >= 0) {
                    if (!byColor[String(cLv)]) byColor[String(cLv)] = {};
                    byColor[String(cLv)][String(lvNum)] = row;
                }
            }
        }
        warfare_lv_rel[String(wfIdKey)] = byColor;
    }

    _EXTRA_CFG_CACHE = {
        zhenjue_models: toMap(_safe_load_items("ZhenjueModel.json", {})),
        zhenjue_step_rel: _safe_load_items("ZhenjueStepRelation.json", {}),
        godindia_big_models: toMap(_safe_load_items("GodindiaBigModel.json", {})),
        godindia_small_models: toMap(_safe_load_items("GodindiaSmallModel.json", {})),
        warfare_lv_rel,
        lianti_lv_rel,
        lianti_lv_max: maxNumKey(lianti_lv_rel),
        lianti_dashi_list,
        demon_models: _safe_load_items("DemonModel.json", {}),
        demon_fashion_models: toMap(_safe_load_items("DemonFashionModel.json", {})),
        fashion_models: toMap(_safe_load_items("FashionModel.json", {})),
        fashion_step_rel: _safe_load_items("FashionStepRelation.json", {}),
        fashion_pr_list: toList(_safe_load_items("FashionPrRelation.json", {})).filter(_isPlainObject),
        godweapon_lv_rel,
        godweapon_lv_max: maxNumKey(godweapon_lv_rel),
        equip_artifact_by_part,
        upred_models,
        upred_max_step: maxNumKey(upred_models),
        reborn_cheer_map,
        reborn_cheer_max: maxNumKey(reborn_cheer_map),
    };
    return _EXTRA_CFG_CACHE;
}

function _slot_matches_range(range, targetSlotId, targetRaceId, sourceSlotId) {
    const r = _int(range, 1);
    if (r === 2) return true;
    if (r === 1) return sourceSlotId > 0 && targetSlotId === sourceSlotId;
    if (r === 3) return targetRaceId === 1;
    if (r === 4) return targetRaceId === 2;
    if (r === 5) return targetRaceId === 3;
    if (r === 6) return targetSlotId >= 1 && targetSlotId <= 3;
    if (r === 7) return targetSlotId >= 4 && targetSlotId <= 6;
    return false;
}

// Parses "range,enumId,val||range,enumId,val" (DemonFashionModel / FashionStepRelation)
// OR "range||enumId|val,range||enumId|val" (FashionPrRelation.allAttr)
function _push_ranged_attr_str(rawStr, outEntries, sourceSlotId = 0, isPrFormat = false) {
    const s = String(rawStr ?? "").trim();
    if (!s || s === "0") return;
    if (isPrFormat) {
        for (const chunk of s.split(",")) {
            const p = chunk.trim();
            if (!p) continue;
            const sep = p.indexOf("||");
            if (sep < 0) continue;
            const range = _int(p.slice(0, sep).trim(), 2);
            const rest = p.slice(sep + 2).trim();
            const kv = rest.split("|");
            if (kv.length >= 2) {
                const enumId = _int(kv[0].trim(), 0);
                const val = _float(kv[1].trim(), 0);
                if (enumId > 0 && val !== 0) {
                    outEntries.push({ range, enumId, amount: val, sourceSlotId });
                }
            }
        }
        return;
    }
    for (const chunk of s.split("||")) {
        const p = chunk.trim();
        if (!p) continue;
        const parts = p.split(",");
        if (parts.length >= 3) {
            const range = _int(parts[0].trim(), 2);
            const enumId = _int(parts[1].trim(), 0);
            const val = _float(parts[2].trim(), 0);
            if (enumId > 0 && val !== 0) {
                outEntries.push({ range, enumId, amount: val, sourceSlotId });
            }
        }
    }
}

function _push_talent_ranged_entries(talId, talModels, outEntries, sourceSlotId, talFapBySlot = null) {
    const tid = _int(talId, 0);
    if (tid <= 0) return;
    const tmodel = talModels[String(tid)];
    if (!_isPlainObject(tmodel)) return;
    const range = _int(_fieldD(tmodel, ["attrEffectRange"], 1), 1);
    const fapVal = _int(_fieldD(tmodel, ["FAP"], 0), 0);
    if (talFapBySlot && fapVal > 0 && sourceSlotId > 0) {
        talFapBySlot[sourceSlotId] = (talFapBySlot[sourceSlotId] || 0) + fapVal;
    }
    const attrStr = _fieldD(tmodel, ["attrStr"], "");
    if (!attrStr) return;
    for (const [enumId, amount] of _parse_attr_pairs(attrStr)) {
        if (enumId > 0 && amount !== 0) {
            outEntries.push({ range, enumId, amount, sourceSlotId });
        }
    }
}

function _get_reborn_lv_models() {
    if (_REBORN_LV_MODELS_CACHE) return _REBORN_LV_MODELS_CACHE;
    try {
        _REBORN_LV_MODELS_CACHE = _rows("RebornLvModel.json");
    } catch {
        _REBORN_LV_MODELS_CACHE = {};
    }
    return _REBORN_LV_MODELS_CACHE;
}

function _get_reborn_slot_relation() {
    if (_REBORN_SLOT_RELATION_CACHE) return _REBORN_SLOT_RELATION_CACHE;
    try {
        const raw = _load_items("RebornSlotRelation.json");
        _REBORN_SLOT_RELATION_CACHE = _isPlainObject(raw) ? raw : {};
    } catch {
        _REBORN_SLOT_RELATION_CACHE = {};
    }
    return _REBORN_SLOT_RELATION_CACHE;
}

function _get_reborn_prtype_relation() {
    if (_REBORN_PRTYPE_RELATION_CACHE) return _REBORN_PRTYPE_RELATION_CACHE;
    try {
        _REBORN_PRTYPE_RELATION_CACHE = _rows("RebornPrtypeRelation.json");
    } catch {
        _REBORN_PRTYPE_RELATION_CACHE = {};
    }
    return _REBORN_PRTYPE_RELATION_CACHE;
}

function _get_reborn_lv_active_models() {
    if (_REBORN_LV_ACTIVE_MODELS_CACHE) return _REBORN_LV_ACTIVE_MODELS_CACHE;
    try {
        const raw = _load_items("RebornLvActiveModel.json");
        _REBORN_LV_ACTIVE_MODELS_CACHE = Array.isArray(raw) ? raw : (_isPlainObject(raw) ? Object.values(raw) : []);
    } catch {
        _REBORN_LV_ACTIVE_MODELS_CACHE = [];
    }
    return _REBORN_LV_ACTIVE_MODELS_CACHE;
}

function _parse_id_list(raw) {
    const out = [];
    for (const part of String(raw ?? "").split(/[,|]/)) {
        const id = _int(part.trim(), 0);
        if (id > 0) out.push(id);
    }
    return out;
}

function _get_pet_models() {
    if (_PET_MODELS_CACHE) return _PET_MODELS_CACHE;
    let map = {};
    try {
        map = _rows("PetModel.json");
    } catch {
        map = {};
    }
    if (!map || Object.keys(map).length === 0) {
        try {
            map = parseLuaItemsTable(loadCfg("PetModel.lua")) || {};
        } catch {
            map = {};
        }
    }
    _PET_MODELS_CACHE = map;
    return _PET_MODELS_CACHE;
}

function _get_pet_tal_models() {
    if (_PET_TAL_MODELS_CACHE) return _PET_TAL_MODELS_CACHE;
    try {
        _PET_TAL_MODELS_CACHE = parseLuaItemsTable(loadCfg("PetTalTreeModel.lua")) || {};
    } catch {
        _PET_TAL_MODELS_CACHE = {};
    }
    return _PET_TAL_MODELS_CACHE;
}

function _isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function _getModel(models, id) {
    if (!models) return {};
    if (models instanceof Map) {
        if (models.has(id)) return models.get(id);
        const keyStr = String(id);
        if (models.has(keyStr)) return models.get(keyStr);
        return {};
    }
    if (typeof models === "object") {
        if (Object.prototype.hasOwnProperty.call(models, id)) return models[id];
        const keyStr = String(id);
        if (Object.prototype.hasOwnProperty.call(models, keyStr)) return models[keyStr];
    }
    return {};
}

function _hasModel(models, id) {
    if (!models) return false;
    if (models instanceof Map) {
        return models.has(id) || models.has(String(id));
    }
    if (typeof models === "object") {
        return Object.prototype.hasOwnProperty.call(models, id)
            || Object.prototype.hasOwnProperty.call(models, String(id));
    }
    return false;
}

const _ARRAY_ROW_MAPS = new WeakMap();
const _ATTR_ROWS_BY_ID = new WeakMap();
const _MATE_CHEER_INDEX = new WeakMap();
const _TREASURE_ACTIVATION_INDEX = new WeakMap();
const _MAX_NUM_KEY_CACHE = new WeakMap();
const _NODE_ROWS_INDEX = new WeakMap();
const _BATTLE_NODE_DROPS_INDEX = new WeakMap();
const _ATTR_PAIRS_STR_CACHE = new Map();
const _ENUM_TO_STAT = {
    201: "hp", 202: "ap", 203: "df", 204: "fsp", 205: "rp",
    301: "hit", 302: "dod", 303: "cri", 304: "ten",
    305: "blo", 306: "bog", 307: "crid", 308: "tend",
    401: "apr", 402: "hpr", 403: "defr",
    404: "cp", 405: "bcp", 406: "cpr", 407: "bcpr",
    408: "damadd", 409: "damcut", 410: "damaddr", 411: "damcutr",
    412: "radamaddr", 413: "radamcutr", 414: "rbdamaddr", 415: "rbdamcutr", 416: "rcdamaddr", 417: "rcdamcutr",
    431: "ap_add", 432: "hp_add", 433: "df_add",
    801: "pvpdamaddr", 802: "pvpdamcutr",
    901: "ap_hero_r", 902: "hp_hero_r", 903: "df_hero_r",
};

function _get_max_numeric_key(tbl) {
    let maxKey = _MAX_NUM_KEY_CACHE.get(tbl);
    if (maxKey !== undefined) return maxKey;
    maxKey = -1;
    for (const k of Object.keys(tbl)) {
        const kn = _int(k, -1);
        if (kn > maxKey) maxKey = kn;
    }
    _MAX_NUM_KEY_CACHE.set(tbl, maxKey);
    return maxKey;
}

const _ATTRTREE_EXTENDED_CACHE = new WeakMap();

function _get_extended_attrtree_row(attr_rows, n) {
    if (!Number.isInteger(n)) return null;
    let cached = _ATTRTREE_EXTENDED_CACHE.get(attr_rows);
    if (!cached) {
        let byId = _ATTR_ROWS_BY_ID.get(attr_rows);
        if (byId === undefined) {
            byId = new Map();
            for (const row of Object.values(attr_rows)) {
                const id = String(_fieldD(row, ["ID", "Id", "id"], ""));
                if (!byId.has(id)) byId.set(id, row);
            }
            _ATTR_ROWS_BY_ID.set(attr_rows, byId);
        }
        const keys = Array.from(byId.keys()).map(k => Number(k)).filter(k => !isNaN(k));
        if (keys.length === 0) {
            cached = { B: -1, byId };
            _ATTRTREE_EXTENDED_CACHE.set(attr_rows, cached);
        } else {
            const B = Math.max(...keys);
            const L = 100;
            if (keys.length < L + 1) {
                cached = { B: -1, byId };
                _ATTRTREE_EXTENDED_CACHE.set(attr_rows, cached);
            } else {
                const rowB = byId.get(String(B));
                const rowBL = byId.get(String(B - L));
                cached = { B, L, rowB, rowBL, byId };
                _ATTRTREE_EXTENDED_CACHE.set(attr_rows, cached);
            }
        }
    }
    if (cached.B === -1 || n <= cached.B) return null;
    const { B, L, rowB, rowBL, byId } = cached;
    const m = n - B;
    const q = Math.floor(m / L);
    const r = m % L;
    const srcId = B - L + 1 + ((m - 1) % L);
    const src = byId.get(String(srcId)) || {};

    const curHPADDTotal = _int(_fieldD(rowB, ["curHPADDTotal"], 0)) + q * (_int(_fieldD(rowB, ["curHPADDTotal"], 0)) - _int(_fieldD(rowBL, ["curHPADDTotal"], 0))) + (_int(_fieldD(byId.get(String(B - L + r)) || {}, ["curHPADDTotal"], 0)) - _int(_fieldD(rowBL, ["curHPADDTotal"], 0)));
    const curAPADDTotal = _int(_fieldD(rowB, ["curAPADDTotal"], 0)) + q * (_int(_fieldD(rowB, ["curAPADDTotal"], 0)) - _int(_fieldD(rowBL, ["curAPADDTotal"], 0))) + (_int(_fieldD(byId.get(String(B - L + r)) || {}, ["curAPADDTotal"], 0)) - _int(_fieldD(rowBL, ["curAPADDTotal"], 0)));
    const curDEFADDTotal = _int(_fieldD(rowB, ["curDEFADDTotal"], 0)) + q * (_int(_fieldD(rowB, ["curDEFADDTotal"], 0)) - _int(_fieldD(rowBL, ["curDEFADDTotal"], 0))) + (_int(_fieldD(byId.get(String(B - L + r)) || {}, ["curDEFADDTotal"], 0)) - _int(_fieldD(rowBL, ["curDEFADDTotal"], 0)));

    const needGold = _int(_fieldD(rowB, ["needGold"], 0)) + 1000 * m;
    const needStar = _int(_fieldD(rowB, ["needStar"], 0));
    const needLV = _int(_fieldD(rowB, ["needLV"], 0));
    const xunyuAddNum = _int(_fieldD(rowB, ["xunyuAddNum"], 0)) + Math.floor(m / 10);
    const addAttrList = _fieldD(src, ["addAttrList"], "");
    const intro = _fieldD(rowB, ["intro"], "");
    const pic = _fieldD(rowB, ["pic"], "");

    return {
        ID: n,
        Id: n,
        id: n,
        name: String(n),
        curHPADDTotal,
        curAPADDTotal,
        curDEFADDTotal,
        needGold,
        needStar,
        needLV,
        xunyuAddNum,
        addAttrList,
        intro,
        pic
    };
}

function _get_attrtree_row(attr_rows, starIdStr) {
    let byId = _ATTR_ROWS_BY_ID.get(attr_rows);
    if (byId === undefined) {
        byId = new Map();
        for (const row of Object.values(attr_rows)) {
            const id = String(_fieldD(row, ["ID", "Id", "id"], ""));
            if (!byId.has(id)) byId.set(id, row);
        }
        _ATTR_ROWS_BY_ID.set(attr_rows, byId);
    }
    const baseRes = byId.get(starIdStr);
    if (baseRes !== undefined) return baseRes;
    const n = Number(starIdStr);
    if (Number.isInteger(n)) {
        const ext = _get_extended_attrtree_row(attr_rows, n);
        if (ext !== null) return ext;
    }
    return {};
}

function _get_mate_step_cheer_row(cheer_rows, mate_step_sum) {
    let index = _MATE_CHEER_INDEX.get(cheer_rows);
    if (index === undefined) {
        const byId = new Map();
        let maxId = 0;
        let hasCheer = false;
        for (const row of cheer_rows) {
            if (!_isPlainObject(row)) continue;
            const id = _int(row.ID);
            if (!hasCheer || id > maxId) {
                maxId = id;
                hasCheer = true;
            }
            byId.set(id, row);
        }
        index = { byId, maxId };
        _MATE_CHEER_INDEX.set(cheer_rows, index);
    }
    return index.byId.get(Math.min(mate_step_sum, index.maxId)) ?? {};
}

function _get_treasure_activation_value(rows, typeId, valueLv, treasureLv) {
    let groups = _TREASURE_ACTIVATION_INDEX.get(rows);
    if (groups === undefined) {
        const byGroup = new Map();
        for (const row of Object.values(rows)) {
            if (!_isPlainObject(row)) continue;
            const level = _int(row.Lv);
            if (level <= 0) continue;
            const key = `${_int(row.typeID)}:${_int(row.valueLv)}`;
            let byLevel = byGroup.get(key);
            if (byLevel === undefined) {
                byLevel = new Map();
                byGroup.set(key, byLevel);
            }
            if (!byLevel.has(level)) {
                byLevel.set(level, _int(row.totalAttrUpVal));
            }
        }
        groups = new Map();
        for (const [key, byLevel] of byGroup) {
            groups.set(key, [...byLevel].sort(([a], [b]) => a - b));
        }
        _TREASURE_ACTIVATION_INDEX.set(rows, groups);
    }
    const tiers = groups.get(`${typeId}:${valueLv}`);
    if (tiers === undefined) return 0;
    let lo = 0;
    let hi = tiers.length;
    while (lo < hi) {
        const mid = lo + ((hi - lo) >> 1);
        if (tiers[mid][0] <= treasureLv) lo = mid + 1;
        else hi = mid;
    }
    return lo === 0 ? 0 : tiers[lo - 1][1];
}

function _rows(filename) {
    const items = _load_items(filename);
    if (_isPlainObject(items)) {
        return items;
    }
    if (Array.isArray(items)) {
        const cached = _ARRAY_ROW_MAPS.get(items);
        if (cached !== undefined) return cached;
        const out = {};
        for (let index = 0; index < items.length; index++) {
            const row = items[index];
            if (_isPlainObject(row)) {
                const key = "ID" in row ? row.ID
                    : ("Id" in row ? row.Id
                        : ("id" in row ? row.id : index));
                out[String(key)] = row;
            }
        }
        _ARRAY_ROW_MAPS.set(items, out);
        return out;
    }
    return {};
}

function _int(value, defaultVal = 0) {
    if (value === null || value === undefined) return defaultVal;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (typeof value === "number") {
        return Number.isFinite(value) ? Math.trunc(value) : defaultVal;
    }
    if (typeof value === "string") {
        const s = value.trim();
        if (!s || !/^[+-]?\d+$/.test(s)) return defaultVal;
        const n = Number.parseInt(s, 10);
        return Number.isFinite(n) ? n : defaultVal;
    }
    return defaultVal;
}

function _float(value, defaultVal = 0.0) {
    if (value === null || value === undefined) return defaultVal;
    if (typeof value === "boolean") return value ? 1.0 : 0.0;
    if (typeof value === "number") {
        return Number.isFinite(value) ? value : defaultVal;
    }
    if (typeof value === "string") {
        const s = value.trim();
        if (!s) return defaultVal;
        const n = Number(s);
        return Number.isFinite(n) ? n : defaultVal;
    }
    return defaultVal;
}

function _field(row, ...args) {
    let defaultVal = null;
    let names = args;
    // Note: callers pass field names and optionally a trailing default if not a field name?
    // To avoid ambiguity, internal helper _fieldDefault(row, names, defaultVal) is used below,
    // while _field(row, ...names) uses default = null unless last arg is non-string? No, explicit helper is safer.
    if (!_isPlainObject(row)) return defaultVal;
    for (const name of names) {
        if (Object.prototype.hasOwnProperty.call(row, name)) {
            return row[name];
        }
    }
    return defaultVal;
}

function _fieldD(row, names, defaultVal = null) {
    if (!_isPlainObject(row)) return defaultVal;
    for (const name of names) {
        if (Object.prototype.hasOwnProperty.call(row, name)) {
            return row[name];
        }
    }
    return defaultVal;
}

function _orFallback(value, fallback) {
    if (value === null || value === undefined || value === false || value === 0 || value === "") {
        return fallback;
    }
    return value;
}

function _id(row) {
    return _int(_fieldD(row, ["ID", "Id", "id"], 0));
}

function _rows_for_node(filename, node_id) {
    const items = _load_items(filename);
    if (!items || typeof items !== "object") return [];
    let byNode = _NODE_ROWS_INDEX.get(items);
    if (byNode === undefined) {
        byNode = new Map();
        const values = _isPlainObject(items)
            ? Object.values(items)
            : (Array.isArray(items) ? items : []);
        for (const row of values) {
            if (!_isPlainObject(row)) continue;
            const nid = _int(_fieldD(row, ["nodeModelID", "nodeModelId"], -1));
            if (nid < 0) continue;
            let list = byNode.get(nid);
            if (list === undefined) {
                list = [];
                byNode.set(nid, list);
            }
            list.push(row);
        }
        _NODE_ROWS_INDEX.set(items, byNode);
    }
    return byNode.get(_int(node_id)) ?? [];
}

function _get_battle_node_drops(node_id) {
    const items = _load_items("BattleNodeDropRelation.json");
    if (!items || typeof items !== "object") return [];
    let byNode = _BATTLE_NODE_DROPS_INDEX.get(items);
    if (byNode === undefined) {
        byNode = new Map();
        const values = _isPlainObject(items)
            ? Object.values(items)
            : (Array.isArray(items) ? items : []);
        for (const row of values) {
            if (!_isPlainObject(row)) continue;
            const nid = _int(_fieldD(row, ["nodeModelID", "nodeModelId"], -1));
            if (nid < 0) continue;
            const drop_odds = _int(_fieldD(row, ["dropOdds"], 0));
            if (drop_odds < 0) continue;
            const resource = parse_resource_str(
                `${_int(row.typeID)},${_int(row.modelID)},${_int(row.num)}`
            );
            let list = byNode.get(nid);
            if (list === undefined) {
                list = [];
                byNode.set(nid, list);
            }
            list.push({ drop_odds, type_id: _int(row.typeID), resource });
        }
        _BATTLE_NODE_DROPS_INDEX.set(items, byNode);
    }
    return byNode.get(_int(node_id)) ?? [];
}

function _parse_attr_pairs(value, sep_pair = ",", sep_kv = "|") {
    if (value === null || value === undefined || value === false || value === 0 || value === "") {
        return [];
    }
    if (_isPlainObject(value)) {
        return Object.entries(value).map(([key, val]) => [_int(key), _float(val)]);
    }
    if (Array.isArray(value)) {
        if (value.length === 0) return [];
        if (value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number") {
            return [[_int(value[0]), _float(value[1])]];
        }
        const result = [];
        for (const pair of value) {
            result.push(..._parse_attr_pairs(pair, sep_pair, sep_kv));
        }
        return result;
    }

    const text = String(value).trim();
    if (!text) return [];
    const useCache = sep_pair === "," && sep_kv === "|";
    if (useCache) {
        const cached = _ATTR_PAIRS_STR_CACHE.get(text);
        if (cached !== undefined) return cached;
    }

    const pairs = [];
    for (const rawPart of text.split(sep_pair)) {
        const part = rawPart.trim();
        if (!part) continue;
        if (part.includes(sep_kv)) {
            const fields = part.split(sep_kv);
            if (fields.length >= 2) {
                pairs.push([_int(fields[0].trim()), _float(fields[1].trim())]);
                continue;
            }
        }
        const fields = part.split(/\s+/);
        if (fields.length >= 2) {
            pairs.push([_int(fields[0]), _float(fields[1])]);
        }
    }
    if (useCache && _ATTR_PAIRS_STR_CACHE.size < 4096) {
        _ATTR_PAIRS_STR_CACHE.set(text, pairs);
    }
    return pairs;
}

function _add_attr_pair_values(value, totals, mult = 1) {
    const scale = Number.isFinite(Number(mult)) ? Number(mult) : 1;
    if (scale === 0) return;
    const pairs = _parse_attr_pairs(value);
    for (let i = 0; i < pairs.length; i++) {
        const stat = _ENUM_TO_STAT[pairs[i][0]];
        if (stat) {
            totals[stat] = (totals[stat] ?? 0.0) + pairs[i][1] * scale;
        }
    }
}

function _add_ranged_attr_value(entry, totals) {
    const stat = _ENUM_TO_STAT[_int(entry.enumId)];
    if (stat) {
        totals[stat] = (totals[stat] ?? 0.0) + _float(entry.amount);
    }
}

function _makeSeededRng(seed) {
    let state = (seed >>> 0) || 1;
    return () => {
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function _sampleUnique(pool, count, nextRand) {
    const copy = pool.slice();
    const n = copy.length;
    const chosen = [];
    for (let i = 0; i < count; i++) {
        const j = i + Math.floor(nextRand() * (n - i));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
        chosen.push(copy[i]);
    }
    return chosen;
}

export function compute_story_stage_level(ch_id, node_id = 0) {
    const chIdInt = _int(ch_id, 11);
    const ch_num = Math.max(1, chIdInt - 10);
    const chapters = _rows("BattleChapterModel.json");
    const chRow = chapters[String(chIdInt)] ?? {};
    const needLv = Math.max(1, _int(_fieldD(chRow, ["needLV", "needLv", "NeedLV"], 1), 1));
    // Smooth progression: Ch1..20 climb Lv 1..31, Ch21..80 align with BattleChapterModel.needLV (Lv 32..85),
    // Ch81+ (infinite chapters) climb unbounded smoothly alongside infinite player levels.
    const baseLv = ch_num <= 20
        ? Math.round(1 + (ch_num - 1) * 1.55)
        : (ch_num <= 80
            ? Math.max(needLv, Math.min(90, ch_num + 11))
            : Math.min(9999, 90 + Math.floor((ch_num - 80) * 0.6)));
    const nodeOrd = node_id > 0 ? Math.max(0, Math.min(9, (_int(node_id) % 100) - 11)) : 0;
    return Math.max(1, Math.min(9999, Math.round(baseLv + nodeOrd * 0.15)));
}

// Fixed PvE chapter power curve (2★ Normal 6-unit team baseline, Ch1..Ch69 + infinite scaling Ch70+).
// Calibrated so upgrading your team genuinely makes stages easier (no rubber-banding to ally_fap).
const _STORY_FAP_ANCHORS = [
    [1, 2900],
    [5, 11000],
    [10, 29000],
    [15, 78000],
    [20, 165000],
    [25, 300000],
    [30, 490000],
    [35, 765000],
    [40, 1150000],
    [45, 1650000],
    [50, 2240000],
    [55, 2900000],
    [60, 3650000],
    [69, 5300000],
];

const MAX_SAFE_CHAPTER_FAP = 900000000000000; // 9e14, safely below Number.MAX_SAFE_INTEGER after stage multipliers

export function compute_chapter_baseline_fap(ch_num, is_nightmare = false) {
    const c = Math.max(1, _int(ch_num, 1));
    if (is_nightmare) {
        const val = 220000 * Math.pow(1.052, Math.min(700, c - 1));
        return Math.min(MAX_SAFE_CHAPTER_FAP, Math.trunc(val));
    }
    if (c >= 90) {
        const rebase = compute_chapter_baseline_fap(75, false);
        return Math.min(MAX_SAFE_CHAPTER_FAP, Math.trunc(rebase * Math.pow(1.02, Math.min(1200, c - 90))));
    }
    const last = _STORY_FAP_ANCHORS[_STORY_FAP_ANCHORS.length - 1];
    if (c >= last[0]) {
        const over = c - last[0];
        // Smooth infinite growth: ~4.0%/ch up to Ch100, then ~2.5%/ch unbounded (clamped safely below 9e15)
        const stage1 = Math.min(31, over);
        const stage2 = Math.max(0, over - 31);
        const val = last[1] * Math.pow(1.040, stage1) * Math.pow(1.025, Math.min(1200, stage2));
        return Math.min(MAX_SAFE_CHAPTER_FAP, Math.trunc(val));
    }
    for (let i = 0; i < _STORY_FAP_ANCHORS.length - 1; i++) {
        const [c0, v0] = _STORY_FAP_ANCHORS[i];
        const [c1, v1] = _STORY_FAP_ANCHORS[i + 1];
        if (c >= c0 && c <= c1) {
            const t = (c - c0) / (c1 - c0);
            // Log-linear interpolation gives a smooth percentage growth rate between anchors
            return Math.trunc(v0 * Math.pow(v1 / v0, t));
        }
    }
    return 2900;
}

export function compute_target_enemy_team_fap(ch_num, ally_fap = 0, is_nightmare = false) {
    const c = Math.max(1, _int(ch_num, 1));
    // Pure chapter progression curve — never rubber-bands upward when player upgrades!
    return Math.max(1800, compute_chapter_baseline_fap(c, is_nightmare));
}

export function compute_balanced_pve_unit_stats(stage_lv, mult = 1.0) {
    const L = Math.max(1, Number(stage_lv) || 1);
    const d = L - 1;
    const scale = (1 + 0.14 * d + 0.004 * d * d) * Math.pow(1.038, d) * Math.max(0.1, Number(mult) || 1.0);
    return {
        hp: Math.max(220, Math.trunc(340 * scale)),
        ap: Math.max(20, Math.trunc(20 * scale)),
        def: Math.max(6, Math.trunc(8 * scale)),
        fsp: Math.max(120, Math.trunc(130 + d * 10)),
    };
}

// Precomputed from HeroModel + AttackModel + BuffModel (avoids requiring unbundled AttackModel/BuffModel in Cloudflare Workers)
const _STORY_HEALER_HERO_IDS = new Set([
    12012009, 12013006, 12011012, 12011021, 12012017, 12012019, 12013018, 12011030,
    12012024, 12012032, 12013026, 12013029, 12011034, 12011037, 12012034, 12012036,
    12013034, 12013036, 12013041, 12011045, 12013044, 12012046, 12011050, 12011052,
    12012051, 12015023,
]);
const _STORY_CC_HERO_IDS = new Set([
    12011005, 12011008, 12012004, 12011011, 12011020, 12012017, 12012020, 12013016,
    12013017, 12011039, 12013040, 12012044, 12012046, 12013047, 12011051,
    12011003, 12013004, 12015022,
]);

let _cachedHeroRoles = null;
function _getHeroRoleInfo(hero_models) {
    if (_cachedHeroRoles) return _cachedHeroRoles;
    const roles = new Map();
    const entries = hero_models instanceof Map
        ? Array.from(hero_models.entries())
        : (_isPlainObject(hero_models) ? Object.entries(hero_models) : []);

    for (const [rawId, row] of entries) {
        if (!_isPlainObject(row)) continue;
        const hmid = _int(rawId, _int(_fieldD(row, ["ID", "Id", "id"], 0)));
        if (hmid <= 0) continue;
        const offDef = _int(_fieldD(row, ["offAndDefType", "OffAndDefType"], 1), 1);
        roles.set(hmid, {
            isTank: offDef === 2,
            isDps: offDef === 1,
            isSupport: offDef === 3,
            isHealer: _STORY_HEALER_HERO_IDS.has(hmid),
            isCC: _STORY_CC_HERO_IDS.has(hmid),
            quality: _int(_fieldD(row, ["quality", "Quality"], 6), 6),
        });
    }
    _cachedHeroRoles = roles;
    return roles;
}

function _computeStorySteps(ch_num, node_tier) {
    let minionStep, eliteStep, bossStep;
    if (ch_num <= 10) {
        minionStep = 0;
        eliteStep = 1;
        bossStep = ch_num >= 6 ? 2 : 1;
    } else if (ch_num <= 25) {
        minionStep = ch_num >= 18 ? 2 : 1;
        eliteStep = ch_num >= 18 ? 3 : 2;
        bossStep = ch_num >= 18 ? 4 : 3;
    } else if (ch_num <= 45) {
        minionStep = ch_num >= 36 ? 4 : 3;
        eliteStep = ch_num >= 36 ? 5 : 4;
        bossStep = ch_num >= 36 ? 6 : 5;
    } else if (ch_num <= 69) {
        minionStep = ch_num >= 58 ? 6 : 5;
        eliteStep = ch_num >= 58 ? 7 : 6;
        bossStep = ch_num >= 58 ? 8 : 7;
    } else {
        const extra = Math.min(2, Math.floor((ch_num - 65) / 15));
        minionStep = 6 + extra;
        eliteStep = 7 + extra;
        bossStep = 8 + extra;
    }
    if (node_tier === "normal") {
        return { leader: Math.max(0, eliteStep - 1), front: minionStep, back: minionStep };
    }
    if (node_tier === "elite") {
        return { leader: eliteStep, front: minionStep, back: minionStep };
    }
    return { leader: bossStep, front: Math.max(minionStep, eliteStep - 1), back: minionStep };
}

export function build_story_enemy_wave(
    ch_id,
    node_id,
    ally_aps,
    ally_hps,
    hero_models,
    star_lv = 1,
    ally_fap_override = 0
) {
    const nodes = _rows("BattleNodeModel.json");
    const chapters = _rows("BattleChapterModel.json");
    const chIdInt = _int(ch_id);
    const nodeIdInt = _int(node_id);
    let node_row = nodes[String(nodeIdInt)];
    if (!node_row && chIdInt >= 91) {
        const tplChId = 41 + ((chIdInt - 91) % 50);
        const ord = Math.max(11, Math.min(20, nodeIdInt % 100));
        node_row = nodes[String(tplChId * 100 + ord)] ?? {};
    }
    node_row = node_row ?? {};
    const pic_val = String(_orFallback(_fieldD(node_row, ["pic", "Pic"], "0"), "0")).trim();
    const pic_num = /^\d+$/.test(pic_val) ? Number.parseInt(pic_val, 10) : 0;
    let boss_hmid = null;
    if (pic_num > 0 && _hasModel(hero_models, pic_num)) {
        const candidate = _getModel(hero_models, pic_num);
        const race_id = _int(_fieldD(candidate, ["raceID", "RaceID", "raceId"], 0));
        const name = String(_orFallback(_fieldD(candidate, ["name", "Name"], ""), "")).toLowerCase();
        if (race_id > 0 && !name.includes("luckboss")) {
            boss_hmid = pic_num;
        }
    }

    const chapter_nodes = [];
    for (const [key, row] of Object.entries(nodes)) {
        if (!_isPlainObject(row)) continue;
        if (_int(_fieldD(row, ["chapterModelID", "chapterID", "chapterId", "chID", "chId"], -1)) === chIdInt) {
            if (/^[+-]?\d+$/.test(key.trim())) {
                chapter_nodes.push(Number.parseInt(key.trim(), 10));
            }
        }
    }
    if (chapter_nodes.length === 0) {
        if (chIdInt >= 91) {
            chapter_nodes.push(chIdInt * 100 + 20);
        } else {
            const chapter = chapters[String(ch_id)] ?? {};
            const last_value = _fieldD(chapter, ["lastNodeModelID", "lastNodeModelId"], 0);
            if (_int(last_value) > 0) {
                chapter_nodes.push(_int(last_value));
            }
        }
    }
    const last_ch_node = chapter_nodes.length > 0 ? Math.max(...chapter_nodes) : -1;
    const rim_type = _int(_fieldD(node_row, ["rimType", "RimType"], 0));

    // Classify node tier: boss (chapter finale / rimType 2) > elite (rimType 1 / named hero node) > normal
    let node_tier = "normal";
    if (rim_type === 2 || nodeIdInt === last_ch_node) {
        node_tier = "boss";
    } else if (rim_type === 1 || boss_hmid !== null) {
        node_tier = "elite";
    }
    const is_boss_node = (node_tier === "boss" || node_tier === "elite");

    const ch_num = Math.max(1, chIdInt - 10);
    let low_quality, high_quality;
    if (ch_num <= 5) {
        low_quality = 3; high_quality = 6;
    } else if (ch_num <= 12) {
        low_quality = 6; high_quality = 10;
    } else if (ch_num <= 25) {
        low_quality = 8; high_quality = 13;
    } else if (ch_num <= 45) {
        low_quality = 10; high_quality = 15;
    } else {
        low_quality = 12; high_quality = 18;
    }
    // Normal road nodes use slightly softer hero quality tier than Elite/Boss nodes
    if (node_tier === "normal" && high_quality >= 13) {
        low_quality = Math.max(6, low_quality - 2);
        high_quality = Math.max(low_quality, high_quality - 2);
    }

    const heroEntries = hero_models instanceof Map
        ? Array.from(hero_models.entries())
        : (_isPlainObject(hero_models) ? Object.entries(hero_models) : []);

    const pool = [];
    for (const [raw_hmid, row] of heroEntries) {
        if (!_isPlainObject(row)) continue;
        const hmid = _int(raw_hmid, _int(_fieldD(row, ["ID", "Id", "id"], 0)));
        const special_type = _int(_fieldD(row, ["specialType", "SpecialType"], 0));
        const race_id = _int(_fieldD(row, ["raceID", "RaceID", "raceId"], 0));
        const large_pic = Boolean(_fieldD(row, ["largePic", "LargePic"], ""));
        const name = String(_orFallback(_fieldD(row, ["name", "Name"], ""), "")).toLowerCase();
        if (
            hmid <= 0 || special_type !== 0 || race_id <= 0 || !large_pic
            || name.includes("luckboss") || name.includes("boss") || name.includes("万妖之王")
        ) {
            continue;
        }
        const quality = _int(_fieldD(row, ["quality", "Quality"], 0));
        if (low_quality <= quality && quality <= high_quality) {
            pool.push(hmid);
        }
    }

    if (pool.length < 6) {
        for (const [raw_hmid, row] of heroEntries) {
            if (!_isPlainObject(row)) continue;
            const hmid = _int(raw_hmid, _int(_fieldD(row, ["ID", "Id", "id"], 0)));
            const special_type = _int(_fieldD(row, ["specialType", "SpecialType"], 0));
            const race_id = _int(_fieldD(row, ["raceID", "RaceID", "raceId"], 0));
            const large_pic = Boolean(_fieldD(row, ["largePic", "LargePic"], ""));
            if (hmid > 0 && special_type === 0 && race_id > 0 && large_pic) {
                pool.push(hmid);
            }
        }
    }

    const unique_pool = Array.from(new Set(pool));
    if (unique_pool.length === 0) {
        return [];
    }

    const roleMap = _getHeroRoleInfo(hero_models);
    const nextRand = _makeSeededRng(chIdInt * 100003 + nodeIdInt * 997);
    const positions = [6, 7, 8, 9, 10, 11];
    const count = positions.length;

    const maxCC = (node_tier === "normal" && ch_num <= 15) ? 0 : 1;
    const maxHealers = node_tier === "normal" ? 0 : 1;

    const used = new Set();
    let ccCount = 0;
    let healerCount = 0;

    const recordPick = (hmid) => {
        used.add(hmid);
        const info = roleMap.get(hmid);
        if (info?.isCC) ccCount++;
        if (info?.isHealer) healerCount++;
        return hmid;
    };

    const pickOne = (preferredList, allowExceedLimits = false) => {
        const filterValid = (list, strict) => list.filter((id) => {
            if (used.has(id)) return false;
            if (!strict) return true;
            const info = roleMap.get(id);
            if (info?.isCC && ccCount >= maxCC) return false;
            if (info?.isHealer && healerCount >= maxHealers) return false;
            return true;
        });

        let cands = filterValid(preferredList, true);
        if (cands.length === 0) cands = filterValid(unique_pool, true);
        if (cands.length === 0 && allowExceedLimits) cands = filterValid(preferredList, false);
        if (cands.length === 0) cands = filterValid(unique_pool, false);
        if (cands.length === 0) return unique_pool[Math.floor(nextRand() * unique_pool.length)];
        return recordPick(cands[Math.floor(nextRand() * cands.length)]);
    };

    const tanks = unique_pool.filter((id) => roleMap.get(id)?.isTank);
    const dpsList = unique_pool.filter((id) => roleMap.get(id)?.isDps);
    const supports = unique_pool.filter((id) => roleMap.get(id)?.isSupport);

    // Role-based 6-unit formation:
    // Slot 7 (center front): Boss / Elite / Captain
    // Slots 6, 8 (front flanks): Tanks / Vanguard
    // Slots 9, 10, 11 (backline): DPS + Support (capped at <=1 CC and <=1 Healer across entire team)
    const leaderId = boss_hmid !== null
        ? recordPick(boss_hmid)
        : pickOne(dpsList.length > 0 ? dpsList : unique_pool, true);
    const frontLeft = pickOne(tanks.length > 0 ? tanks : unique_pool, true);
    const frontRight = pickOne(tanks.length > 0 ? tanks : unique_pool, true);
    const back1 = pickOne(dpsList.length > 0 ? dpsList : unique_pool, true);
    const back2 = pickOne(
        node_tier === "normal"
            ? (dpsList.length > 0 ? dpsList : unique_pool)
            : (supports.length > 0 ? supports : unique_pool),
        true
    );
    const back3 = pickOne(dpsList.length > 0 ? dpsList : unique_pool, true);

    const chosen = [frontLeft, leaderId, frontRight, back1, back2, back3];

    const node_ord = Math.max(1, (nodeIdInt % 100) - 10);
    const node_prog_mult = 1.0 + Math.min(0.08, (node_ord - 1) * 0.01);
    const tier_mult = node_tier === "boss" ? 1.08 : (node_tier === "elite" ? 1.00 : 0.90);
    const eff_star = Math.max(1, Math.min(3, _int(star_lv, 1)));
    const diff_mult = eff_star === 1 ? 0.85 : (eff_star === 2 ? 1.00 : 1.18);

    const sysCfg = admin_engine.getCachedSystemConfig();
    const adminDiffMult = Math.max(0.25, Math.min(3.0, Number(sysCfg?.storyDifficultyMult) || 1.0));
    const targetTeamFap = Math.trunc(
        compute_target_enemy_team_fap(ch_num, 0, false) * node_prog_mult * tier_mult * diff_mult * adminDiffMult
    );
    const unitFap = targetTeamFap / count;

    // Realistic PvE stat conversion: AP ~55-60% of old formula so enemies don't burst-wipe players
    const base_hp = Math.max(220, Math.trunc(unitFap * 0.44));
    const base_ap = Math.max(16, Math.trunc((unitFap * 0.175) / 10));
    const base_def = Math.max(5, Math.trunc((unitFap * 0.085) / 10));

    const steps = _computeStorySteps(ch_num, node_tier);
    const wave = [];
    for (let i = 0; i < positions.length; i++) {
        const slot_idx = positions[i];
        const hmid = chosen[i];
        const isCenter = (slot_idx === 7);
        const isFrontFlank = (slot_idx === 6 || slot_idx === 8);
        const bossFlag = Boolean(is_boss_node && isCenter);

        let hp_m, ap_m, def_m, unit_step, unit_rp, unit_cri;
        if (node_tier === "boss") {
            if (isCenter) {
                hp_m = 1.65; ap_m = 1.22; def_m = 1.15;
                unit_step = steps.leader; unit_rp = 50; unit_cri = 550;
            } else if (isFrontFlank) {
                hp_m = 1.05; ap_m = 0.85; def_m = 1.18;
                unit_step = steps.front; unit_rp = 25; unit_cri = 350;
            } else {
                hp_m = 0.85; ap_m = 1.00; def_m = 0.92;
                unit_step = steps.back; unit_rp = 25; unit_cri = 450;
            }
        } else if (node_tier === "elite") {
            if (isCenter) {
                hp_m = 1.35; ap_m = 1.15; def_m = 1.10;
                unit_step = steps.leader; unit_rp = 50; unit_cri = 500;
            } else if (isFrontFlank) {
                hp_m = 1.05; ap_m = 0.82; def_m = 1.15;
                unit_step = steps.front; unit_rp = 25; unit_cri = 300;
            } else {
                hp_m = 0.82; ap_m = 1.02; def_m = 0.90;
                unit_step = steps.back; unit_rp = 25; unit_cri = 400;
            }
        } else {
            if (isCenter) {
                hp_m = 1.15; ap_m = 1.05; def_m = 1.05;
                unit_step = steps.leader; unit_rp = 25; unit_cri = 350;
            } else if (isFrontFlank) {
                hp_m = 0.95; ap_m = 0.80; def_m = 1.08;
                unit_step = steps.front; unit_rp = 0; unit_cri = 250;
            } else {
                hp_m = 0.75; ap_m = 0.95; def_m = 0.88;
                unit_step = steps.back; unit_rp = 0; unit_cri = 300;
            }
        }

        const hp = Math.max(220, Math.trunc(base_hp * hp_m));
        const ap = Math.max(16, Math.trunc(base_ap * ap_m));
        const defense = Math.max(5, Math.trunc(base_def * def_m));
        wave.push([slot_idx, hmid, hp, ap, defense, bossFlag, unit_step, unit_rp, unit_cri]);
    }
    return wave;
}

export function effective_hero_lv(lv) {
    const n = Math.max(1, Number(lv) || 1);
    if (n <= 120) return n;
    return 120 + 10 * Math.sqrt(n - 120);
}

function _compute_hero_base_stats_from_row(hmid, lv, step, hmRow) {
    const hm = _isPlainObject(hmRow) ? hmRow : {};
    const hp_base = _int(_orFallback(_fieldD(hm, ["HPBase"], 700), 700));
    const ap_base = _int(_orFallback(_fieldD(hm, ["APBase"], 100), 100));
    const def_base = _int(_orFallback(_fieldD(hm, ["DEFBase"], 33), 33));
    const hp_up = _float(_orFallback(_fieldD(hm, ["HPUp"], 70), 70));
    const ap_up = _float(_orFallback(_fieldD(hm, ["APUp"], 10), 10));
    const def_up = _float(_orFallback(_fieldD(hm, ["DEFUp"], 3), 3));
    let fsp = _int(_orFallback(_fieldD(hm, ["FSP"], 200), 200));

    let attr_up_r = 0.0;
    if (step > 0) {
        const step_rel = _rows("HeroStepRelation.json");
        const step_class = _int(_orFallback(_fieldD(hm, ["stepUpClassID"], 15), 15));
        const s_row = step_rel[String(step_class * 1000 + step)] ?? {};
        attr_up_r = _float(_orFallback(_fieldD(s_row, ["attrUpR"], 0), 0));
        fsp += _int(_orFallback(_fieldD(s_row, ["FSP"], 0), 0));
    }

    const effLv = effective_hero_lv(lv);
    let hp = Math.trunc(hp_base + hp_up * Math.max(0, effLv - 1) + attr_up_r * hp_base);
    let ap = Math.trunc(ap_base + ap_up * Math.max(0, effLv - 1) + attr_up_r * ap_base);
    let df = Math.trunc(def_base + def_up * Math.max(0, effLv - 1) + attr_up_r * def_base);

    if (_int(hmid) === 12011005 && lv <= 1 && step <= 0) {
        hp = Math.max(hp, 5000);
        ap = Math.max(ap, 1200);
        df = Math.max(df, 400);
    }
    return [hp, ap, df, fsp];
}

export function compute_hero_base_stats(hmid, lv, step, hero_models) {
    return _compute_hero_base_stats_from_row(hmid, lv, step, _getModel(hero_models, _int(hmid)));
}

export function infer_hero_step_from_slot_fsp(hmid, slot_fsp, hero_models) {
    const fspVal = _int(slot_fsp, 0);
    const mid = _int(hmid, 0);
    if (fspVal <= 0 || mid <= 0) return 0;
    const resolvedModels = _isPlainObject(hero_models) ? hero_models : _load_items("HeroModel.json");
    const hm = _getModel(resolvedModels, mid);
    if (!_isPlainObject(hm)) return 0;
    const baseFsp = _int(_orFallback(_fieldD(hm, ["FSP"], 200), 200));
    const delta = fspVal - baseFsp;
    if (delta <= 0) return 0;
    const stepRel = _rows("HeroStepRelation.json");
    const stepClass = _int(_orFallback(_fieldD(hm, ["stepUpClassID"], 15), 15));
    for (let s = 1; s <= 100; s++) {
        const sRow = stepRel[String(stepClass * 1000 + s)];
        if (!sRow) continue;
        const stepFsp = _int(_orFallback(_fieldD(sRow, ["FSP"], 0), 0));
        if (stepFsp > 0 && stepFsp === delta) {
            return s;
        }
    }
    return 0;
}

export function recalc_player_slots_apk(
    conn,
    player_id,
    hero_models,
    equip_models,
    build_slot_info_fn,
    opts = null
) {
    const attr_rows = _rows("AttrtreeModel.json");
    const tal_rows = _rows("HeroTalRelation.json");
    const tal_models = _rows("TalModel.json");
    const equip_step_rows = _rows("EquipStepRelation.json");
    const group_rel = _rows("EquipGroupActiveRelation.json");
    const treasure_models = _rows("TreasureModel.json");
    const treasure_lv_active_rows = _rows("TreasureLvActiveRelation.json");
    const treasure_step_rows = _rows("TreasureStepAttrRelation.json");
    const cheer_rows = _load_items("HeroStepCheer.json");

    const player = conn.execute(
        "SELECT star_id, fap FROM players WHERE player_id = ?",
        [player_id]
    ).fetchone();
    const star_id = player ? (player.star_id !== undefined ? player.star_id : player[0]) : null;
    const prev_player_fap = player ? _int(player.fap !== undefined ? player.fap : player[1], -1) : -1;
    const starIdStr = star_id === null || star_id === undefined ? "__NONE__" : String(star_id);
    const attr_row = _get_attrtree_row(attr_rows, starIdStr);
    const bonus_hp = _int(_fieldD(attr_row, ["curHPADDTotal"], 0));
    const bonus_ap = _int(_fieldD(attr_row, ["curAPADDTotal"], 0));
    const bonus_df = _int(_fieldD(attr_row, ["curDEFADDTotal"], 0));

    const feat_rows = conn.execute(
        "SELECT feature, data_json FROM player_feature_state WHERE player_id = ? AND feature IN ("
        + "'mate_slots', 'glory', 'pet', 'reborn', 'slot_gems', 'v600_warfare', 'warfarespirit', "
        + "'v600_zhenjue', 'v600_godindia', 'v600_demon', 'v600_demon_fashions', 'v600_godweapon', "
        + "'v600_upred', 'fashion', 'lianti', 'slot_props')",
        [player_id]
    ).fetchall();
    const feat_map = {};
    let prevSlotPropsJson = null;
    for (const fr of feat_rows) {
        const featureName = fr.feature !== undefined ? fr.feature : fr[0];
        const dataJson = fr.data_json !== undefined ? fr.data_json : fr[1];
        if (featureName === "slot_props") {
            prevSlotPropsJson = dataJson;
            continue;
        }
        try {
            feat_map[featureName] = dataJson ? JSON.parse(dataJson) : {};
        } catch {
            feat_map[featureName] = {};
        }
    }

    const extra_cfgs = _get_extra_stat_cfgs();

    const pet_models = _get_pet_models();
    const pet_tal_models = _get_pet_tal_models();
    const pet_state = _isPlainObject(feat_map.pet) ? feat_map.pet : {};
    const pet_by_id = {};
    for (const p of Array.isArray(pet_state.Pets) ? pet_state.Pets : []) {
        if (_isPlainObject(p) && p.Id !== undefined && p.Id !== null) {
            pet_by_id[String(p.Id)] = p;
        }
    }
    const slot_pets = _isPlainObject(pet_state.SlotPets) ? pet_state.SlotPets : {};

    const reborn_lv_models = _get_reborn_lv_models();
    const reborn_slot_relation = _get_reborn_slot_relation();
    const reborn_prtype_relation = _get_reborn_prtype_relation();
    const reborn_lv_active_models = _get_reborn_lv_active_models();
    const reborn_state = _isPlainObject(feat_map.reborn) ? feat_map.reborn : {};
    const reborn_heroes = _isPlainObject(reborn_state.heroes) ? reborn_state.heroes : {};

    let gem_models = {};
    try { gem_models = _rows("GemModel.json"); } catch {}
    const slot_gems_map = _isPlainObject(feat_map.slot_gems) ? feat_map.slot_gems : {};
    let ws_models = {};
    try { ws_models = _rows("WarfarespiritModel.json"); } catch {}
    const wf_state = _isPlainObject(feat_map.v600_warfare) ? feat_map.v600_warfare : {};
    const wf_heroes = _isPlainObject(wf_state.Heroes) ? wf_state.Heroes : {};
    const wf_slot_spirits = _isPlainObject(wf_state.SlotSpirits) ? wf_state.SlotSpirits : {};
    const ws_state = _isPlainObject(feat_map.warfarespirit) ? feat_map.warfarespirit : {};
    const ws_by_id = {};
    for (const sp of Array.isArray(ws_state.Items) ? ws_state.Items : []) {
        if (_isPlainObject(sp) && sp.Id !== undefined && sp.Id !== null) {
            ws_by_id[String(sp.Id)] = sp;
        }
    }

    // Yêu Hồn (v600_zhenjue)
    const zj_state = _isPlainObject(feat_map.v600_zhenjue) ? feat_map.v600_zhenjue : {};
    const zj_slot_map = _isPlainObject(zj_state.SlotZhenjue) ? zj_state.SlotZhenjue : {};
    const zj_by_id = {};
    for (const zj of Array.isArray(zj_state.Items) ? zj_state.Items : []) {
        if (_isPlainObject(zj) && zj.Id !== undefined && zj.Id !== null) {
            zj_by_id[String(zj.Id)] = zj;
        }
    }

    // Thần Ấn Đại & Tiểu (v600_godindia)
    const gi_state = _isPlainObject(feat_map.v600_godindia) ? feat_map.v600_godindia : {};
    const gi_big_slots = _isPlainObject(gi_state.SlotBig) ? gi_state.SlotBig : {};
    const gi_small_equips = _isPlainObject(gi_state.EquipSmall) ? gi_state.EquipSmall : {};
    const gi_big_by_id = {};
    for (const b of Array.isArray(gi_state.Big) ? gi_state.Big : []) {
        if (_isPlainObject(b) && b.Id !== undefined && b.Id !== null) {
            gi_big_by_id[String(b.Id)] = b;
        }
    }
    const gi_small_by_id = {};
    for (const sm of Array.isArray(gi_state.Small) ? gi_state.Small : []) {
        if (_isPlainObject(sm) && sm.Id !== undefined && sm.Id !== null) {
            gi_small_by_id[String(sm.Id)] = sm;
        }
    }

    // Yêu Hóa & Thời Trang Yêu Hóa (v600_demon), Thần Khí (v600_godweapon), Thăng Đỏ (v600_upred), Thời Trang NVC (fashion), Luyện Thể (lianti)
    const demon_state = _isPlainObject(feat_map.v600_demon) ? feat_map.v600_demon : {};
    const demon_heroes = _isPlainObject(demon_state.Heroes) ? demon_state.Heroes : {};
    const gw_state = _isPlainObject(feat_map.v600_godweapon) ? feat_map.v600_godweapon : {};
    const gw_slots = _isPlainObject(gw_state.Slots) ? gw_state.Slots : {};
    const upred_state = _isPlainObject(feat_map.v600_upred) ? feat_map.v600_upred : {};
    const upred_step = Math.max(0, _int(upred_state.Step, 0));
    const fashion_state = _isPlainObject(feat_map.fashion) ? feat_map.fashion : {};
    const lianti_state = _isPlainObject(feat_map.lianti) ? feat_map.lianti : {};
    const lianti_levels = _isPlainObject(lianti_state.Levels) ? lianti_state.Levels : {};

    const hero_rows = conn.execute(
        "SELECT id, hero_model_id, lv, step, lianti_lv, warfare_color_lv FROM player_heroes WHERE player_id = ?",
        [player_id]
    ).fetchall();
    const heroes = {};
    for (const row of hero_rows) {
        const hid_str = String(row.id !== undefined ? row.id : row[0]);
        const hmid_val = row.hero_model_id !== undefined ? row.hero_model_id : row[1];
        const hm_cfg = _getModel(hero_models, _int(hmid_val));
        const rh = _isPlainObject(reborn_heroes[hid_str]) ? reborn_heroes[hid_str] : {};
        const raw_rb_id = _int(rh.RebornId, 0);
        const eff_rb_id = normalizeHeroRebornId(hm_cfg, raw_rb_id);
        const rb_model = _getModel(reborn_lv_models, eff_rb_id);
        const raw_lianti = _int(row.lianti_lv !== undefined ? row.lianti_lv : row[4], 0);
        const raw_wf_color = _int(row.warfare_color_lv !== undefined ? row.warfare_color_lv : row[5], 0);
        const hObj = {
            id: row.id !== undefined ? row.id : row[0],
            hero_model_id: hmid_val,
            lv: row.lv !== undefined ? row.lv : row[2],
            step: row.step !== undefined ? row.step : row[3],
            lianti_lv: Math.max(raw_lianti, _int(lianti_levels[hid_str], 0)),
            warfare_color_lv: raw_wf_color,
            reborn_id: eff_rb_id,
            reborn_num: _int(_fieldD(rb_model, ["rebornNum"], 0), 0),
            reborn_step_info: Array.isArray(rh.RebornStepInfo) ? rh.RebornStepInfo : [],
        };
        if (row.reborn_step !== undefined) hObj.reborn_step = row.reborn_step;
        heroes[hid_str] = hObj;
    }

    const equip_rows = conn.execute(
        "SELECT id, equip_model_id, lv, step, hp_extra, ap_extra, def_extra "
        + "FROM player_equips WHERE player_id = ?",
        [player_id]
    ).fetchall();
    const equips = {};
    for (const row of equip_rows) {
        const eObj = {
            id: row.id !== undefined ? row.id : row[0],
            equip_model_id: row.equip_model_id !== undefined ? row.equip_model_id : row[1],
            lv: row.lv !== undefined ? row.lv : row[2],
            step: row.step !== undefined ? row.step : row[3],
            hp_extra: row.hp_extra !== undefined ? row.hp_extra : row[4],
            ap_extra: row.ap_extra !== undefined ? row.ap_extra : row[5],
            def_extra: row.def_extra !== undefined ? row.def_extra : row[6],
        };
        equips[String(eObj.id)] = eObj;
    }

    const treasure_rows = conn.execute(
        "SELECT id, treasure_model_id, lv, step FROM player_treasures WHERE player_id = ?",
        [player_id]
    ).fetchall();
    const treasures = {};
    for (const row of treasure_rows) {
        const tObj = {
            id: row.id !== undefined ? row.id : row[0],
            treasure_model_id: row.treasure_model_id !== undefined ? row.treasure_model_id : row[1],
            lv: row.lv !== undefined ? row.lv : row[2],
            step: row.step !== undefined ? row.step : row[3],
        };
        treasures[String(tObj.id)] = tObj;
    }

    const slot_rows = conn.execute(
        "SELECT * FROM player_slots WHERE player_id = ? ORDER BY slot_id ASC",
        [player_id]
    ).fetchall();

    const active_hero_models = new Set();
    for (const slot_row of slot_rows) {
        const deployed = heroes[String(_orFallback(slot_row.hero_id, ""))];
        if (deployed) {
            active_hero_models.add(_int(deployed.hero_model_id));
        }
    }

    let mate_step_sum = 0;
    let mate_reborn_sum = 0;
    const mate_data = feat_map.mate_slots ?? {};
    if (_isPlainObject(mate_data)) {
        for (const mv of Object.values(mate_data)) {
            if (!_isPlainObject(mv)) continue;
            const mh_id = String(_orFallback(mv.HeroId, ""));
            const mh = heroes[mh_id];
            if (mh) {
                active_hero_models.add(_int(mh.hero_model_id));
                mate_step_sum += Math.max(0, _int(mh.step));
                mate_reborn_sum += Math.max(0, _int(mh.reborn_num));
            } else if (_int(mv.HeroModelId) > 0) {
                active_hero_models.add(_int(mv.HeroModelId));
            }
        }
    }

    let cheer_hp = 0, cheer_ap = 0, cheer_df = 0;
    if (mate_step_sum > 0 && Array.isArray(cheer_rows) && cheer_rows.length > 0) {
        const c_row = _get_mate_step_cheer_row(cheer_rows, mate_step_sum);
        cheer_hp += _int(c_row.HPADD);
        cheer_ap += _int(c_row.APADD);
        cheer_df += _int(c_row.DEFADD);
    }
    if (mate_reborn_sum > 0 && extra_cfgs.reborn_cheer_max > 0) {
        const rc_row = extra_cfgs.reborn_cheer_map[String(Math.min(mate_reborn_sum, extra_cfgs.reborn_cheer_max))] ?? {};
        cheer_hp += _int(rc_row.HPADD);
        cheer_ap += _int(rc_row.APADD);
        cheer_df += _int(rc_row.DEFADD);
    }

    let glory_hp = 0, glory_ap = 0, glory_df = 0;
    const glory_data = feat_map.glory ?? {};
    if (_isPlainObject(glory_data)) {
        const addAttrList = Array.isArray(glory_data.AddAttrInfo) ? glory_data.AddAttrInfo : [];
        for (const gitem of addAttrList) {
            if (!_isPlainObject(gitem)) continue;
            const eid = _int(gitem.AddAttrEnumId);
            const val = _int(_fieldD(gitem, ["AddAttrNum", "AddValue"], 0));
            if (eid === 431) glory_ap += val;
            else if (eid === 432) glory_hp += val;
            else if (eid === 433) glory_df += val;
        }
    }

    // Equip Artifact Master (Trang Bị Tiến Bậc Đại Sư — EquipArtifactRelation)
    let artifact_hp = 0, artifact_ap = 0, artifact_df = 0;
    const partPinjis = { 1: [], 2: [], 3: [], 4: [] };
    const equipPartCols = [
        [1, "weapon_id"],
        [2, "helmet_id"],
        [3, "clothes_id"],
        [4, "necklace_id"],
    ];
    for (const slot_row of slot_rows) {
        const hero = heroes[String(_orFallback(slot_row.hero_id, ""))];
        if (!hero) continue;
        for (const [partId, col] of equipPartCols) {
            const eq = equips[String(_orFallback(slot_row[col], ""))];
            if (!eq) continue;
            const emid = _int(eq.equip_model_id, 0);
            const em = _getModel(equip_models, emid);
            const baseItemLv = _int(_fieldD(em, ["itemLv"], 0), 0);
            const stepTbl = equip_step_rows[String(emid)];
            const stepRow = _isPlainObject(stepTbl) ? stepTbl[String(_int(eq.step, 0))] : null;
            const stepItemLv = _int(_fieldD(stepRow, ["itemLv"], 0), 0);
            const pinji = baseItemLv + stepItemLv;
            if (pinji > 0) partPinjis[partId].push(pinji);
        }
    }
    for (const partId of [1, 2, 3, 4]) {
        const list = partPinjis[partId];
        if (list.length === 0) continue;
        const tiers = extra_cfgs.equip_artifact_by_part[partId] || [];
        for (const row of tiers) {
            const needNum = _int(row.needEquipNum, 6);
            if (list.length < needNum) continue;
            const needLv = _int(row.needItemLv, 0);
            let matched = 0;
            for (const p of list) {
                if (p >= needLv) matched++;
            }
            if (matched >= needNum) {
                artifact_ap += _int(row.APADD, 0);
                artifact_hp += _int(row.HPADD, 0);
                artifact_df += _int(row.DEFADD, 0);
                break;
            }
        }
    }

    const _new_attr_bag = () => ({
        hp: 0.0, ap: 0.0, df: 0.0, fsp: 0.0, rp: 0.0,
        hit: 0.0, dod: 0.0, cri: 0.0, ten: 0.0,
        blo: 0.0, bog: 0.0, crid: 0.0, tend: 0.0,
        hpr: 0.0, apr: 0.0, defr: 0.0,
        cp: 0.0, bcp: 0.0, cpr: 0.0, bcpr: 0.0,
        damadd: 0.0, damcut: 0.0, damaddr: 0.0, damcutr: 0.0,
        pvpdamaddr: 0.0, pvpdamcutr: 0.0,
        radamaddr: 0.0, radamcutr: 0.0, rbdamaddr: 0.0, rbdamcutr: 0.0, rcdamaddr: 0.0, rcdamcutr: 0.0,
        hp_add: 0.0, ap_add: 0.0, df_add: 0.0,
        hp_hero_r: 0.0, ap_hero_r: 0.0, df_hero_r: 0.0,
    });

    // Team Reborn Master (Chuyển Sinh Đại Sư) & Lianti Master (Luyện Thể Đại Sư)
    let reborn_dashi_lv = null;
    let min_lianti_lv = null;
    let deployed_slot_count = 0;
    for (const slot_row of slot_rows) {
        const hero = heroes[String(_orFallback(slot_row.hero_id, ""))];
        if (hero) {
            deployed_slot_count++;
            const rnum = _int(hero.reborn_num, 0);
            if (reborn_dashi_lv === null || rnum < reborn_dashi_lv) {
                reborn_dashi_lv = rnum;
            }
            const effLt = Math.max(0, _int(hero.lianti_lv, 0), _int(lianti_levels[String(slot_row.slot_id)], 0));
            if (min_lianti_lv === null || effLt < min_lianti_lv) {
                min_lianti_lv = effLt;
            }
        } else {
            reborn_dashi_lv = 0;
            min_lianti_lv = 0;
        }
    }
    if (deployed_slot_count < 6 || reborn_dashi_lv === null) {
        reborn_dashi_lv = 0;
    }
    if (deployed_slot_count < 6 || min_lianti_lv === null) {
        min_lianti_lv = 0;
    }
    let lianti_dashi_damaddr = 0;
    let lianti_dashi_damcutr = 0;
    if (min_lianti_lv > 0) {
        for (const ld of extra_cfgs.lianti_dashi_list) {
            if (min_lianti_lv >= _int(ld.needLiantiLv, 9999)) {
                lianti_dashi_damaddr = _int(ld.DAMADDR, 0);
                lianti_dashi_damcutr = _int(ld.DAMCUTR, 0);
                break;
            }
        }
    }
    const reborn_master_attr = { AP: 0.0, DEF: 0.0, HP: 0.0 };
    if (reborn_dashi_lv > 0) {
        for (const rla of reborn_lv_active_models) {
            if (!_isPlainObject(rla)) continue;
            const reqNum = _int(rla.rebornNum, 0);
            if (reqNum >= 1 && reqNum <= reborn_dashi_lv) {
                const ratio = _float(rla.PRRatio, 0.0);
                if (rla.PRType === "APR") reborn_master_attr.AP += ratio;
                else if (rla.PRType === "DEFR") reborn_master_attr.DEF += ratio;
                else if (rla.PRType === "HPR") reborn_master_attr.HP += ratio;
            }
        }
    }

    // Collect ranged/team-wide bonuses across all slots & global systems (Talents, Zhenjue, GodIndia Big Talents, DemonFashion, Fashion, UpRed)
    const ranged_entries = [];
    const tal_fap_by_slot = {};
    const team_tal_attrs = _new_attr_bag();
    for (const slot_row of slot_rows) {
        const hero = heroes[String(_orFallback(slot_row.hero_id, ""))];
        if (!hero) continue;
        const sid = _int(slot_row.slot_id, 0);
        const hmid = _int(hero.hero_model_id);
        const step = _int(hero.step);
        let tal_entries = tal_rows[String(hmid)] ?? [];
        if (_isPlainObject(tal_entries)) {
            tal_entries = Object.values(tal_entries);
        }
        if (Array.isArray(tal_entries)) {
            for (const trow of tal_entries) {
                if (!_isPlainObject(trow) || _int(_fieldD(trow, ["step"], 999)) > step) {
                    continue;
                }
                const tmodel = tal_models[String(_int(trow.TALModelID))] ?? {};
                if (_isPlainObject(tmodel) && _int(_fieldD(tmodel, ["attrEffectRange"], 1)) === 2) {
                    _add_attr_pair_values(_fieldD(tmodel, ["attrStr"], ""), team_tal_attrs);
                }
            }
        }
        // Reborn team-wide talents from RebornLvModel.talIDStr
        const rb_model = _getModel(reborn_lv_models, _int(hero.reborn_id, 0));
        if (_isPlainObject(rb_model) && rb_model.talIDStr) {
            for (const tid of _parse_id_list(rb_model.talIDStr)) {
                const tmodel = tal_models[String(tid)] ?? {};
                if (_isPlainObject(tmodel) && _int(_fieldD(tmodel, ["attrEffectRange"], 1)) === 2) {
                    _add_attr_pair_values(_fieldD(tmodel, ["attrStr"], ""), team_tal_attrs);
                }
            }
        }

        // Yêu Hồn (v600_zhenjue) equipped on this slot — exact CommonFunc:calcZhenJueTotalAttr formula
        const equipped_zj_ids = zj_slot_map[String(sid)];
        if (Array.isArray(equipped_zj_ids)) {
            for (const zjId of equipped_zj_ids) {
                if (!zjId || String(zjId) === "00000000-0000-0000-0000-000000000000") continue;
                const zj = zj_by_id[String(zjId)];
                if (!_isPlainObject(zj)) continue;
                const zjMid = _int(_fieldD(zj, ["ModelId", "ZhenjueModelId"], 0));
                const zjCfg = zjMid > 0 ? _getModel(extra_cfgs.zhenjue_models, zjMid) : null;
                if (!_isPlainObject(zjCfg) || Object.keys(zjCfg).length === 0) continue;

                const zjRange = _int(_fieldD(zjCfg, ["attrEffectRange"], 1), 1);
                const zjStep = Math.max(0, _int(zj.Step, 0));
                const stepTbl = extra_cfgs.zhenjue_step_rel[String(zjMid)];
                const stepRow = _isPlainObject(stepTbl) ? stepTbl[String(zjStep)] : null;
                const stepMul = 1.0 + _float(_fieldD(stepRow, ["stepAttrAdd"], 0), 0) / 10000.0;

                const mergedAttrMap = {};
                for (const [eid, val] of _parse_attr_pairs(_fieldD(zjCfg, ["initAttrStr"], ""))) {
                    if (eid > 0) mergedAttrMap[eid] = (mergedAttrMap[eid] || 0) + val;
                }
                if (_isPlainObject(zj.UpAttrData)) {
                    for (const [k, v] of Object.entries(zj.UpAttrData)) {
                        const eid = _int(k, 0);
                        const val = _float(v, 0);
                        if (eid > 0 && val !== 0) {
                            mergedAttrMap[eid] = (mergedAttrMap[eid] || 0) + val;
                        }
                    }
                }
                for (const [eidStr, rawVal] of Object.entries(mergedAttrMap)) {
                    const eid = _int(eidStr, 0);
                    const finalVal = rawVal * stepMul;
                    if (eid > 0 && finalVal !== 0) {
                        ranged_entries.push({ range: zjRange, enumId: eid, amount: finalVal, sourceSlotId: sid });
                    }
                }
                const zjTalId = _int(_fieldD(zjCfg, ["talModelID"], 0), 0);
                if (zjTalId > 0) {
                    _push_talent_ranged_entries(zjTalId, tal_models, ranged_entries, sid, tal_fap_by_slot);
                }
            }
        }

        // Thần Ấn Đại (GodindiaBig) talents on this slot
        const giBigId = gi_big_slots[String(sid)];
        if (giBigId && String(giBigId) !== "00000000-0000-0000-0000-000000000000") {
            const giBig = gi_big_by_id[String(giBigId)];
            if (_isPlainObject(giBig) && giBig.TalIDStr) {
                for (const tid of _parse_id_list(giBig.TalIDStr)) {
                    _push_talent_ranged_entries(tid, tal_models, ranged_entries, sid, tal_fap_by_slot);
                }
            }
        }

        // Thời Trang Yêu Hóa (DemonFashionModel) equipped on this hero
        const dMeta = _isPlainObject(demon_heroes[String(hero.id)]) ? demon_heroes[String(hero.id)] : null;
        const dfMid = dMeta ? _int(dMeta.DemonFashionModelId, 0) : 0;
        if (dfMid > 0) {
            const dfCfg = _getModel(extra_cfgs.demon_fashion_models, dfMid);
            if (_isPlainObject(dfCfg) && dfCfg.attrStr) {
                _push_ranged_attr_str(dfCfg.attrStr, ranged_entries, sid, false);
            }
        }
    }

    // Thời Trang NVC (FashionModel + FashionStepRelation + FashionPrRelation)
    const owned_fashion_step_by_mid = {};
    const raw_fashions = Array.isArray(fashion_state.FashionInfo) ? fashion_state.FashionInfo : [];
    const fallback_fashion_step = Math.max(0, _int(fashion_state.FashionStep, 0));
    for (const fItem of raw_fashions) {
        let fMid = 0;
        let fStep = fallback_fashion_step;
        if (_isPlainObject(fItem)) {
            fMid = _int(_fieldD(fItem, ["ModelId", "FashionModelId", "modelId"], 0), 0);
            fStep = Math.max(0, _int(_fieldD(fItem, ["Step", "step"], fallback_fashion_step), fallback_fashion_step));
        } else {
            fMid = _int(fItem, 0);
        }
        if (fMid > 0) {
            owned_fashion_step_by_mid[fMid] = Math.max(owned_fashion_step_by_mid[fMid] ?? 0, fStep);
        }
    }
    const dressed_fashion_mid = _int(_fieldD(fashion_state, ["DressModelId", "FashionModelId"], 0), 0);
    if (dressed_fashion_mid > 0) {
        if (!(dressed_fashion_mid in owned_fashion_step_by_mid)) {
            owned_fashion_step_by_mid[dressed_fashion_mid] = fallback_fashion_step;
        }
        const fCfg = _getModel(extra_cfgs.fashion_models, dressed_fashion_mid);
        if (_isPlainObject(fCfg) && fCfg.attrStr) {
            for (const [eid, val] of _parse_attr_pairs(fCfg.attrStr)) {
                if (eid > 0 && val !== 0) {
                    ranged_entries.push({ range: 1, enumId: eid, amount: val, sourceSlotId: 1 });
                }
            }
        }
    }
    for (const [fMidStr, fStep] of Object.entries(owned_fashion_step_by_mid)) {
        const stepTbl = extra_cfgs.fashion_step_rel[fMidStr];
        if (!_isPlainObject(stepTbl)) continue;
        let stepRow = stepTbl[String(fStep)];
        if (!stepRow) {
            const maxS = _get_max_numeric_key(stepTbl);
            if (maxS >= 0) stepRow = stepTbl[String(Math.min(fStep, maxS))];
        }
        if (_isPlainObject(stepRow) && stepRow.heroAttrStrR) {
            _push_ranged_attr_str(stepRow.heroAttrStrR, ranged_entries, 1, false);
        }
    }
    for (const prRow of extra_cfgs.fashion_pr_list) {
        const reqMids = _parse_id_list(prRow.memberS);
        if (reqMids.length === 0) continue;
        if (reqMids.every((m) => m in owned_fashion_step_by_mid)) {
            _push_ranged_attr_str(prRow.allAttr, ranged_entries, 1, true);
        }
    }

    // Thăng Đỏ Nhân Vật Chính (UpRedModel: talents + FAPRTotal)
    let upred_fapr_total = 0.0;
    if (upred_step > 0 && extra_cfgs.upred_max_step > 0) {
        const urRow = extra_cfgs.upred_models[String(Math.min(upred_step, extra_cfgs.upred_max_step))];
        if (_isPlainObject(urRow)) {
            upred_fapr_total = Math.max(0.0, _float(urRow.FAPRTotal, 0.0));
            for (const tid of _parse_id_list(urRow.talID)) {
                _push_talent_ranged_entries(tid, tal_models, ranged_entries, 1, tal_fap_by_slot);
            }
        }
    }

    let total_fap = 0;
    const slot_props_map = {};
    const updated_slot_rows = slot_rows.map((r) => ({ ...r }));
    const changedSlotIds = [];
    const targetHeroId = opts?.targetHeroId ? String(opts.targetHeroId) : null;
    const targetEquipId = opts?.targetEquipId ? String(opts.targetEquipId) : null;
    const targetTreasureId = opts?.targetTreasureId ? String(opts.targetTreasureId) : null;
    const targetPetId = opts?.targetPetId ? String(opts.targetPetId) : null;
    const targetSlotId = opts?.targetSlotId ? _int(opts.targetSlotId, 0) : 0;

    for (let sIdx = 0; sIdx < updated_slot_rows.length; sIdx++) {
        const slot = updated_slot_rows[sIdx];
        const origSlot = slot_rows[sIdx];
        const hero = heroes[String(_orFallback(slot.hero_id, ""))];
        if (!hero) continue;

        const hmid = _int(hero.hero_model_id);
        const lv = _int(hero.lv, 1);
        const step = _int(hero.step);
        let hm = _getModel(hero_models, hmid);
        hm = _isPlainObject(hm) ? hm : {};
        const [hero_hp, hero_ap, hero_df, fspInit] = _compute_hero_base_stats_from_row(hmid, lv, step, hm);
        let fsp = fspInit;

        const attrs = _new_attr_bag();
        for (const [k, v] of Object.entries(team_tal_attrs)) {
            attrs[k] += v;
        }

        let tal_fap = 0;
        let tal_entries = tal_rows[String(hmid)] ?? [];
        if (_isPlainObject(tal_entries)) {
            tal_entries = Object.values(tal_entries);
        }
        if (Array.isArray(tal_entries)) {
            for (const trow of tal_entries) {
                if (!_isPlainObject(trow) || _int(_fieldD(trow, ["step"], 999)) > step) {
                    continue;
                }
                const tmodel = tal_models[String(_int(trow.TALModelID))] ?? {};
                if (_isPlainObject(tmodel)) {
                    tal_fap += _int(_fieldD(tmodel, ["FAP"], 0));
                    if (_int(_fieldD(tmodel, ["attrEffectRange"], 1)) === 1) {
                        _add_attr_pair_values(_fieldD(tmodel, ["attrStr"], ""), attrs);
                    }
                }
            }
        }

        // Reborn (Chuyển Sinh): cumulative allAttrStr + activated 4 slots + personal Reborn talents
        const hero_reborn_id = _int(hero.reborn_id, 0);
        const hero_reborn_num = _int(hero.reborn_num, 0);
        const hero_rb_model = _getModel(reborn_lv_models, hero_reborn_id);
        if (_isPlainObject(hero_rb_model) && Object.keys(hero_rb_model).length > 0) {
            if (hero_rb_model.allAttrStr) {
                _add_attr_pair_values(hero_rb_model.allAttrStr, attrs);
            }
            if (hero_rb_model.talIDStr) {
                for (const tid of _parse_id_list(hero_rb_model.talIDStr)) {
                    const tmodel = tal_models[String(tid)] ?? {};
                    if (_isPlainObject(tmodel) && _int(_fieldD(tmodel, ["attrEffectRange"], 1)) === 1) {
                        _add_attr_pair_values(_fieldD(tmodel, ["attrStr"], ""), attrs);
                    }
                }
            }
        }
        const rb_slot_entries = reborn_slot_relation[String(hero_reborn_id)];
        if (rb_slot_entries && Array.isArray(hero.reborn_step_info) && hero.reborn_step_info.length > 0) {
            for (const sInfo of hero.reborn_step_info) {
                if (!_isPlainObject(sInfo) || _int(sInfo.Status, 0) !== 1) continue;
                const sNum = _int(sInfo.Num, 0);
                let relRow = null;
                if (Array.isArray(rb_slot_entries)) {
                    relRow = rb_slot_entries.find((r) => _isPlainObject(r) && _int(r.num, 0) === sNum) || null;
                } else if (_isPlainObject(rb_slot_entries)) {
                    relRow = rb_slot_entries[String(sNum)] || rb_slot_entries[sNum] || null;
                }
                if (relRow && relRow.attrStr) {
                    _add_attr_pair_values(relRow.attrStr, attrs);
                }
            }
        }

        // Equipped Gems (Bảo Thạch) on this slot
        const equipped_slot_gems = slot_gems_map[String(slot.slot_id)];
        if (Array.isArray(equipped_slot_gems)) {
            for (const g of equipped_slot_gems) {
                if (!_isPlainObject(g) || !g.Id || String(g.Id) === "00000000-0000-0000-0000-000000000000") continue;
                const gmid = _int(_fieldD(g, ["ModelId", "GemModelId"], 0));
                const gcfg = gmid > 0 ? _getModel(gem_models, gmid) : null;
                if (_isPlainObject(gcfg) && gcfg.attrStr) {
                    _add_attr_pair_values(gcfg.attrStr, attrs);
                }
            }
        }

        // Equipped Warfarespirit (Ngọc Kết Giới / Linh Châu) on this hero
        const equipped_ws_ids = wf_slot_spirits[String(hero.id)];
        if (Array.isArray(equipped_ws_ids)) {
            for (const spId of equipped_ws_ids) {
                if (!spId || String(spId) === "00000000-0000-0000-0000-000000000000") continue;
                const sp = ws_by_id[String(spId)];
                if (!_isPlainObject(sp)) continue;
                const spMid = _int(_fieldD(sp, ["ModelId", "WarfarespiritModelId"], 0));
                const spCfg = spMid > 0 ? _getModel(ws_models, spMid) : null;
                if (_isPlainObject(spCfg)) {
                    if (spCfg.initialAttr) _add_attr_pair_values(spCfg.initialAttr, attrs, 1);
                    const spLv = Math.max(0, _int(sp.Lv, 0));
                    if (spLv > 0 && spCfg.addAttr) _add_attr_pair_values(spCfg.addAttr, attrs, spLv);
                }
            }
        }

        // Ranged/team-wide entries (Yêu Hồn, Thần Ấn Đại talents, Thời Trang Yêu Hóa, Thời Trang NVC, Thăng Đỏ)
        const hero_race_id = _int(_fieldD(hm, ["raceID"], 0), 0);
        const cur_slot_id = _int(slot.slot_id, 0);
        if (tal_fap_by_slot[cur_slot_id]) {
            tal_fap += tal_fap_by_slot[cur_slot_id];
        }
        for (let ri = 0; ri < ranged_entries.length; ri++) {
            const entry = ranged_entries[ri];
            if (_slot_matches_range(entry.range, cur_slot_id, hero_race_id, entry.sourceSlotId)) {
                _add_ranged_attr_value(entry, attrs);
            }
        }

        // Chiến Trận / Kết Giới (WarfareLvRelation[warfareID][colorLv][lv].warfareAttr)
        const hero_wf_id = _int(_fieldD(hm, ["warfareID"], 0), 0);
        const hero_wf_meta = _isPlainObject(wf_heroes[String(hero.id)]) ? wf_heroes[String(hero.id)] : {};
        const eff_wf_color = Math.max(_int(hero.warfare_color_lv, 0), _int(hero_wf_meta.WarfareColorLv, 0));
        const eff_wf_lv = Math.max(0, _int(hero_wf_meta.WarfareLv, 0));
        let wfx = 0;
        const wf_des = _fieldD(hm, ["warfareDes"], "");
        if (eff_wf_color > 0 && typeof wf_des === "string" && wf_des.trim().length > 0) {
            wfx = 1;
            attrs.cpr += 1000;
        }
        if (hero_wf_id > 0 && eff_wf_color > 0) {
            const wfByColor = extra_cfgs.warfare_lv_rel[String(hero_wf_id)];
            const wfColorTbl = _isPlainObject(wfByColor) ? wfByColor[String(eff_wf_color)] : null;
            if (_isPlainObject(wfColorTbl)) {
                let wfRow = wfColorTbl[String(eff_wf_lv)];
                if (!wfRow) {
                    const maxLv = _get_max_numeric_key(wfColorTbl);
                    if (maxLv >= 0) wfRow = wfColorTbl[String(Math.min(eff_wf_lv, maxLv))];
                }
                if (_isPlainObject(wfRow) && wfRow.warfareAttr) {
                    _add_attr_pair_values(wfRow.warfareAttr, attrs);
                }
            }
        }

        // Luyện Thể (LiantiLvRelation + LiantiDashiRelation)
        const eff_lianti_lv = Math.max(0, _int(hero.lianti_lv, 0), _int(lianti_levels[String(cur_slot_id)], 0));
        let lianti_hp = 0, lianti_ap = 0, lianti_df = 0;
        let lianti_damadd = 0, lianti_damcut = 0;
        if (eff_lianti_lv > 0 && extra_cfgs.lianti_lv_max > 0) {
            const ltRow = extra_cfgs.lianti_lv_rel[String(Math.min(eff_lianti_lv, extra_cfgs.lianti_lv_max))];
            if (_isPlainObject(ltRow)) {
                lianti_hp = _int(ltRow.HPADD, 0);
                lianti_ap = _int(ltRow.APADD, 0);
                lianti_df = _int(ltRow.DEFADD, 0);
                lianti_damadd = _int(ltRow.DAMADD, 0);
                lianti_damcut = _int(ltRow.DAMCUT, 0);
            }
        }

        // Yêu Hóa (DemonModel[valueLv][demonLv].addAttrStr)
        const hero_demon_meta = _isPlainObject(demon_heroes[String(hero.id)]) ? demon_heroes[String(hero.id)] : null;
        const hero_demon_lv = hero_demon_meta ? Math.max(0, _int(hero_demon_meta.DemonLv, 0)) : 0;
        if (hero_demon_lv > 0) {
            const valLv = _int(_fieldD(hm, ["valueLv"], 15), 15);
            const demonByLv = extra_cfgs.demon_models[String(valLv)] || extra_cfgs.demon_models["15"];
            if (_isPlainObject(demonByLv)) {
                let dRow = demonByLv[String(hero_demon_lv)];
                if (!dRow) {
                    const maxDLv = _get_max_numeric_key(demonByLv);
                    if (maxDLv > 0) dRow = demonByLv[String(Math.min(hero_demon_lv, maxDLv))];
                }
                if (_isPlainObject(dRow) && dRow.addAttrStr) {
                    _add_attr_pair_values(dRow.addAttrStr, attrs);
                }
            }
        }

        // Thần Ấn Đại (GodindiaBigModel.lvAtrrr * Lv) on this slot
        const slot_gi_big_id = gi_big_slots[String(cur_slot_id)];
        if (slot_gi_big_id && String(slot_gi_big_id) !== "00000000-0000-0000-0000-000000000000") {
            const giBig = gi_big_by_id[String(slot_gi_big_id)];
            if (_isPlainObject(giBig)) {
                const bigMid = _int(_fieldD(giBig, ["ModelId", "GodindiaBigModelId"], 0));
                const bigCfg = bigMid > 0 ? _getModel(extra_cfgs.godindia_big_models, bigMid) : null;
                const bigLv = Math.max(1, _int(giBig.Lv, 1));
                if (_isPlainObject(bigCfg) && bigCfg.lvAtrrr) {
                    _add_attr_pair_values(bigCfg.lvAtrrr, attrs, bigLv);
                }
            }
        }

        // Thần Khí (GodweaponLvRelation[Lv].attrStr in basis points for APR/HPR/DEFR)
        let gw_bp = 0;
        const slot_gw = gw_slots[String(cur_slot_id)];
        if (_isPlainObject(slot_gw) && (_int(slot_gw.IsActive, 0) > 0 || _int(slot_gw.Lv, 0) > 0)) {
            const gwLv = Math.max(0, _int(slot_gw.Lv, 0));
            if (gwLv > 0 && extra_cfgs.godweapon_lv_max > 0) {
                const gwRow = extra_cfgs.godweapon_lv_rel[String(Math.min(gwLv, extra_cfgs.godweapon_lv_max))];
                if (_isPlainObject(gwRow)) {
                    gw_bp = Math.max(0, _int(gwRow.attrStr, 0));
                }
            }
        }

        const base_hit = _int(_fieldD(hm, ["HIT"], 10000));
        const base_dod = _int(_fieldD(hm, ["DOD"], 0));
        const base_cri = _int(_fieldD(hm, ["CRI"], 0));
        const base_ten = _int(_fieldD(hm, ["TEN"], 0));
        const base_blo = _int(_fieldD(hm, ["BLO"], 0));
        const base_bog = _int(_fieldD(hm, ["BOG"], 0));
        const base_crid = _int(_fieldD(hm, ["CRID"], 0));
        const base_tend = _int(_fieldD(hm, ["TEND"], 0));

        let base_hp = Number(hero_hp) + attrs.hp;
        let base_ap = Number(hero_ap) + attrs.ap;
        let base_df = Number(hero_df) + attrs.df;
        fsp += Math.trunc(attrs.fsp);
        let rp = _int(_fieldD(hm, ["RP"], 50)) + Math.trunc(attrs.rp);
        let hit = base_hit + Math.trunc(attrs.hit);
        let dod = base_dod + Math.trunc(attrs.dod);
        let cri = base_cri + Math.trunc(attrs.cri);
        let ten = base_ten + Math.trunc(attrs.ten);
        let blo = base_blo + Math.trunc(attrs.blo);
        let bog = base_bog + Math.trunc(attrs.bog);
        let crid = base_crid + Math.trunc(attrs.crid);
        let tend = base_tend + Math.trunc(attrs.tend);
        let damadd = Math.trunc(attrs.damadd) + lianti_damadd;
        let damcut = Math.trunc(attrs.damcut) + lianti_damcut;
        let damaddr = Math.trunc(attrs.damaddr) + lianti_dashi_damaddr;
        let damcutr = Math.trunc(attrs.damcutr) + lianti_dashi_damcutr;
        let pvpdamaddr = Math.trunc(attrs.pvpdamaddr);
        let pvpdamcutr = Math.trunc(attrs.pvpdamcutr);

        let hpr_bp = attrs.hpr + gw_bp;
        let apr_bp = attrs.apr + gw_bp;
        let defr_bp = attrs.defr + gw_bp;
        let hp_hero_r = attrs.hp_hero_r;
        let ap_hero_r = attrs.ap_hero_r;
        let df_hero_r = attrs.df_hero_r;
        let add_hp = bonus_hp + cheer_hp + glory_hp + artifact_hp + lianti_hp + Math.trunc(attrs.hp_add);
        let add_ap = bonus_ap + cheer_ap + glory_ap + artifact_ap + lianti_ap + Math.trunc(attrs.ap_add);
        let add_df = bonus_df + cheer_df + glory_df + artifact_df + lianti_df + Math.trunc(attrs.df_add);

        const group_counts = {};
        const slot_equip_models = new Set();
        const slot_treasure_models = new Set();

        for (const column of ["weapon_id", "helmet_id", "clothes_id", "necklace_id"]) {
            const equip = equips[String(_orFallback(slot[column], ""))];
            if (!equip) continue;
            const emid = _int(equip.equip_model_id);
            slot_equip_models.add(emid);
            const elv = _int(equip.lv);
            const estep = _int(equip.step);
            let em = _getModel(equip_models, emid);
            em = _isPlainObject(em) ? em : {};

            base_hp += _int(em.HP) + _int(em.HPUP) * elv + _int(equip.hp_extra);
            base_ap += _int(em.AP) + _int(em.APUP) * elv + _int(equip.ap_extra);
            base_df += _int(em.DEF) + _int(em.DEFUP) * elv + _int(equip.def_extra);
            fsp += _int(em.FSP);
            rp += _int(em.RP);
            hit += _int(em.HIT);
            dod += _int(em.DOD);
            cri += _int(em.CRI);
            ten += _int(em.TEN);
            blo += _int(em.BLO);
            bog += _int(em.BOG);
            crid += _int(em.CRID);
            tend += _int(em.TEND);
            damadd += _int(em.DAMADD);
            damcut += _int(em.DAMCUT);
            if (_int(_fieldD(em, ["ifLead"], 0)) === 1) {
                hp_hero_r += _float(em.HPRHero);
                ap_hero_r += _float(em.APRHero);
                df_hero_r += _float(em.DEFRHero);
            } else {
                hpr_bp += _float(em.HPRHero);
                apr_bp += _float(em.APRHero);
                defr_bp += _float(em.DEFRHero);
            }

            // Thần Ấn Tiểu (GodindiaSmall) socketed on this equipment piece
            const smallId = gi_small_equips[String(equip.id)];
            if (smallId && String(smallId) !== "00000000-0000-0000-0000-000000000000") {
                const smObj = gi_small_by_id[String(smallId)];
                if (_isPlainObject(smObj)) {
                    const smMid = _int(_fieldD(smObj, ["ModelId", "GodindiaSmallModelId"], 0));
                    const smCfg = smMid > 0 ? _getModel(extra_cfgs.godindia_small_models, smMid) : null;
                    if (_isPlainObject(smCfg) && smCfg.maxAttr) {
                        const upR = Math.max(1, _int(_fieldD(smObj, ["UpAttrR"], 10000), 10000));
                        const smAttrs = _new_attr_bag();
                        _add_attr_pair_values(smCfg.maxAttr, smAttrs, upR / 10000.0);
                        base_hp += Math.trunc(smAttrs.hp);
                        base_ap += Math.trunc(smAttrs.ap);
                        base_df += Math.trunc(smAttrs.df);
                        fsp += Math.trunc(smAttrs.fsp);
                        hit += Math.trunc(smAttrs.hit);
                        dod += Math.trunc(smAttrs.dod);
                        cri += Math.trunc(smAttrs.cri);
                        ten += Math.trunc(smAttrs.ten);
                        blo += Math.trunc(smAttrs.blo);
                        bog += Math.trunc(smAttrs.bog);
                        crid += Math.trunc(smAttrs.crid);
                        tend += Math.trunc(smAttrs.tend);
                        damadd += Math.trunc(smAttrs.damadd);
                        damcut += Math.trunc(smAttrs.damcut);
                        damaddr += Math.trunc(smAttrs.damaddr);
                        damcutr += Math.trunc(smAttrs.damcutr);
                        hpr_bp += smAttrs.hpr;
                        apr_bp += smAttrs.apr;
                        defr_bp += smAttrs.defr;
                        add_hp += Math.trunc(smAttrs.hp_add);
                        add_ap += Math.trunc(smAttrs.ap_add);
                        add_df += Math.trunc(smAttrs.df_add);
                    }
                }
            }

            const gid = _int(_fieldD(em, ["equipGroupID", "equipGroupId"], 0));
            if (gid > 0) {
                group_counts[gid] = (group_counts[gid] ?? 0) + 1;
            }

            const step_row = equip_step_rows[String(emid)] ?? {};
            const step_attr = _isPlainObject(step_row) ? (step_row[String(estep)] ?? {}) : {};
            if (_isPlainObject(step_attr)) {
                base_hp += _int(step_attr.HP);
                base_ap += _int(step_attr.AP);
                base_df += _int(step_attr.DEF);
                fsp += _int(step_attr.FSP);
                hpr_bp += _float(step_attr.HPR);
                apr_bp += _float(step_attr.APR);
                defr_bp += _float(step_attr.DEFR);
            }
        }

        for (const [gidStr, count] of Object.entries(group_counts)) {
            if (count < 2) continue;
            let tiers = group_rel[String(gidStr)] ?? {};
            if (Array.isArray(tiers)) {
                const mapped = {};
                for (let index = 0; index < tiers.length; index++) {
                    const tier = tiers[index];
                    mapped[String(_fieldD(tier, ["needNum", "NeedNum"], index))] = tier;
                }
                tiers = mapped;
            }
            if (!_isPlainObject(tiers)) continue;
            for (const tier of Object.values(tiers)) {
                if (!_isPlainObject(tier)) continue;
                if (_int(_fieldD(tier, ["needNum", "NeedNum"], 0)) > count) continue;
                base_hp += _int(tier.HP);
                base_ap += _int(tier.AP);
                base_df += _int(tier.DEF);
                fsp += _int(tier.FSP);
                hpr_bp += _float(tier.HPR);
                apr_bp += _float(tier.APR);
                defr_bp += _float(tier.DEFR);
            }
        }

        for (const column of ["book_id", "horse_id"]) {
            const treasure = treasures[String(_orFallback(slot[column], ""))];
            if (!treasure) continue;
            const tmid = _int(treasure.treasure_model_id);
            slot_treasure_models.add(tmid);
            const tlv = _int(treasure.lv);
            const tstep = _int(treasure.step);
            const tm = treasure_models[String(tmid)] ?? {};
            const up_r = _float(_orFallback(_fieldD(tm, ["upR"], 0.25), 0.25));
            const scale = tlv * up_r + 1;
            base_ap += Math.trunc(_float(_fieldD(tm, ["APBase"], 0)) * scale);
            base_hp += Math.trunc(_float(_fieldD(tm, ["HPBase"], 0)) * scale);

            const t_type_id = _int(_orFallback(_fieldD(tm, ["typeID"], 1401), 1401));
            const t_val_lv = _int(_orFallback(_fieldD(tm, ["valueLv"], 1), 1));
            const act_enum = _int(_fieldD(tm, ["activeAttrEnumID"], 0));
            if ((act_enum === 401 || act_enum === 402) && tlv > 0) {
                const best_act_val = _get_treasure_activation_value(treasure_lv_active_rows, t_type_id, t_val_lv, tlv);
                if (act_enum === 401) apr_bp += best_act_val;
                else if (act_enum === 402) hpr_bp += best_act_val;
            }

            const treasure_attrs = _new_attr_bag();
            _add_attr_pair_values(_fieldD(tm, ["extraAttrStr"], ""), treasure_attrs);
            const step_key = Math.trunc(t_type_id * 100000) + Math.trunc(t_val_lv * 1000) + tstep;
            const step_attr = treasure_step_rows[String(step_key)] ?? {};
            _add_attr_pair_values(
                _fieldD(step_attr, ["totalAtrrStr", "totalAttrStr"], ""),
                treasure_attrs
            );
            base_hp += Math.trunc(treasure_attrs.hp);
            base_ap += Math.trunc(treasure_attrs.ap);
            base_df += Math.trunc(treasure_attrs.df);
            fsp += Math.trunc(treasure_attrs.fsp);
            rp += Math.trunc(treasure_attrs.rp);
            hit += Math.trunc(treasure_attrs.hit);
            dod += Math.trunc(treasure_attrs.dod);
            cri += Math.trunc(treasure_attrs.cri);
            ten += Math.trunc(treasure_attrs.ten);
            blo += Math.trunc(treasure_attrs.blo);
            bog += Math.trunc(treasure_attrs.bog);
            crid += Math.trunc(treasure_attrs.crid);
            tend += Math.trunc(treasure_attrs.tend);
            damadd += Math.trunc(treasure_attrs.damadd);
            damcut += Math.trunc(treasure_attrs.damcut);
            damaddr += Math.trunc(treasure_attrs.damaddr);
            damcutr += Math.trunc(treasure_attrs.damcutr);
            hpr_bp += treasure_attrs.hpr;
            apr_bp += treasure_attrs.apr;
            defr_bp += treasure_attrs.defr;
        }

        const slot_pet_id = String(_orFallback(slot_pets[String(slot.slot_id)], ""));
        const equipped_pet = slot_pet_id ? pet_by_id[slot_pet_id] : null;
        const pet_skill_attrs = _new_attr_bag();
        if (_isPlainObject(equipped_pet)) {
            const pmid = _int(_fieldD(equipped_pet, ["ModelId", "PetModelId"], 0));
            const pm = _getModel(pet_models, pmid);
            if (_isPlainObject(pm) && Object.keys(pm).length > 0) {
                const plv = Math.max(1, _int(equipped_pet.Lv, 1));
                const pup_r = _float(_fieldD(pm, ["upR"], 0.1), 0.1);
                const p_scale = 1.0 + pup_r * (plv - 1);
                base_hp += Math.trunc(_float(_fieldD(pm, ["HPBase"], 0)) * p_scale);
                base_ap += Math.trunc(_float(_fieldD(pm, ["APBase"], 0)) * p_scale);
                base_df += Math.trunc(_float(_fieldD(pm, ["DEFBase"], 0)) * p_scale);
            }
            const pet_attrs = _new_attr_bag();
            const pet_tal_list = Array.isArray(equipped_pet.TalentInfoList) ? equipped_pet.TalentInfoList : [];
            for (const ptal of pet_tal_list) {
                if (!_isPlainObject(ptal)) continue;
                const tid = _int(_fieldD(ptal, ["TalentID", "TalentId", "Id"], 0));
                const tnum = Math.max(0, _int(_fieldD(ptal, ["TalentNum", "Num"], 0)));
                if (tid <= 0 || tnum <= 0) continue;
                const ptrow = _getModel(pet_tal_models, tid);
                if (_isPlainObject(ptrow)) {
                    _add_attr_pair_values(_fieldD(ptrow, ["perAttrStr"], ""), pet_attrs, tnum);
                }
            }
            // Cộng thuộc tính kỹ năng bị động sủng vật
            _add_attr_pair_values(petSkillAttrStr(equipped_pet), pet_skill_attrs);
            for (const k of Object.keys(pet_skill_attrs)) {
                pet_attrs[k] = (pet_attrs[k] ?? 0.0) + pet_skill_attrs[k];
            }
            base_hp += Math.trunc(pet_attrs.hp);
            base_ap += Math.trunc(pet_attrs.ap);
            base_df += Math.trunc(pet_attrs.df);
            fsp += Math.trunc(pet_attrs.fsp);
            rp += Math.trunc(pet_attrs.rp);
            hit += Math.trunc(pet_attrs.hit);
            dod += Math.trunc(pet_attrs.dod);
            cri += Math.trunc(pet_attrs.cri);
            ten += Math.trunc(pet_attrs.ten);
            blo += Math.trunc(pet_attrs.blo);
            bog += Math.trunc(pet_attrs.bog);
            crid += Math.trunc(pet_attrs.crid);
            tend += Math.trunc(pet_attrs.tend);
            damadd += Math.trunc(pet_attrs.damadd);
            damcut += Math.trunc(pet_attrs.damcut);
            damaddr += Math.trunc(pet_attrs.damaddr);
            damcutr += Math.trunc(pet_attrs.damcutr);
            pvpdamaddr += Math.trunc(pet_attrs.pvpdamaddr);
            pvpdamcutr += Math.trunc(pet_attrs.pvpdamcutr);
            hpr_bp += pet_attrs.hpr;
            apr_bp += pet_attrs.apr;
            defr_bp += pet_attrs.defr;
            hp_hero_r += pet_attrs.hp_hero_r;
            ap_hero_r += pet_attrs.ap_hero_r;
            df_hero_r += pet_attrs.df_hero_r;
            add_hp += Math.trunc(pet_attrs.hp_add);
            add_ap += Math.trunc(pet_attrs.ap_add);
            add_df += Math.trunc(pet_attrs.df_add);
        }

        const bonds = apk_full_parity_engine.compute_hero_bond_multipliers(
            hmid,
            active_hero_models,
            slot_equip_models,
            slot_treasure_models,
            step,
            hero_reborn_num > 0 ? hero_reborn_num : _int(_fieldD(hero, ["reborn_step"], 0))
        );
        // Apply Reborn Duyên Phận scaling: personal RebornPrtypeRelation + team RebornLvActiveModel
        // (exact match with ConfigFunc:getPrIntro (+X%) display!)
        const rb_pr_key = Math.floor(hero_reborn_id / 10) * 10;
        const rb_pr_row = _getModel(reborn_prtype_relation, rb_pr_key);
        const rb_pr_apr_mult = _float(_fieldD(rb_pr_row, ["APR"], 0), 0) + reborn_master_attr.AP;
        const rb_pr_hpr_mult = _float(_fieldD(rb_pr_row, ["HPR"], 0), 0) + reborn_master_attr.HP;
        const rb_pr_defr_mult = _float(_fieldD(rb_pr_row, ["DEFR"], 0), 0) + reborn_master_attr.DEF;

        add_hp += bonds.flat_hp;
        add_ap += bonds.flat_ap;
        add_df += bonds.flat_def;
        hpr_bp += Math.round(bonds.hpr * (1.0 + rb_pr_hpr_mult));
        apr_bp += Math.round(bonds.apr * (1.0 + rb_pr_apr_mult));
        defr_bp += Math.round(bonds.defr * (1.0 + rb_pr_defr_mult));

        const safeFin = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
        const base_hp_i = Math.max(1, Math.trunc(safeFin(base_hp, 1)));
        const base_ap_i = Math.max(1, Math.trunc(safeFin(base_ap, 1)));
        const base_df_i = Math.max(0, Math.trunc(safeFin(base_df, 0)));
        const hp = Math.max(1, Math.trunc(safeFin(base_hp_i * (1.0 + safeFin(hpr_bp) / 10000.0) + safeFin(add_hp) + (safeFin(hero_hp) * safeFin(hp_hero_r) / 10000.0), base_hp_i)));
        const ap = Math.max(1, Math.trunc(safeFin(base_ap_i * (1.0 + safeFin(apr_bp) / 10000.0) + safeFin(add_ap) + (safeFin(hero_ap) * safeFin(ap_hero_r) / 10000.0), base_ap_i)));
        const df = Math.max(0, Math.trunc(safeFin(base_df_i * (1.0 + safeFin(defr_bp) / 10000.0) + safeFin(add_df) + (safeFin(hero_df) * safeFin(df_hero_r) / 10000.0), base_df_i)));

        // Primary FAP (hp + ap*10 + df*10) + secondary stat FAP using official ZhenjueScoreRelation weights
        // (computed on excess over hero base so baseline FAP matches PetoutTargetAttribute.json, while secondary-only
        // Gems / Warfarespirit / Zhenjue / Lianti Dashi / Talents / UpRed visibly raise FAP)
        const secondary_fap = safeFin(
            Math.max(0, safeFin(hit) - safeFin(base_hit)) * 40
            + Math.max(0, safeFin(dod) - safeFin(base_dod)) * 50
            + Math.max(0, safeFin(cri) - safeFin(base_cri)) * 50
            + Math.max(0, safeFin(ten) - safeFin(base_ten)) * 40
            + Math.max(0, safeFin(blo) - safeFin(base_blo)) * 50
            + Math.max(0, safeFin(bog) - safeFin(base_bog)) * 40
            + Math.max(0, safeFin(crid) - safeFin(base_crid)) * 40
            + Math.max(0, safeFin(tend) - safeFin(base_tend)) * 40
            + Math.max(0, safeFin(damadd)) * 10
            + Math.max(0, safeFin(damcut)) * 10
            + Math.max(0, safeFin(damaddr) + safeFin(damcutr) + safeFin(pvpdamaddr) + safeFin(pvpdamcutr)) * 50
            + Math.max(0, safeFin(fsp) - safeFin(fspInit)) * 5,
            0
        );
        const raw_slot_fap = safeFin(hp + ap * 10 + df * 10 + secondary_fap, hp + ap * 10 + df * 10);
        const upred_mult = cur_slot_id === 1 && Number.isFinite(upred_fapr_total) && upred_fapr_total > 0 ? (1.0 + upred_fapr_total) : 1.0;
        const slot_fap = Math.min(9000000000000000, Math.max(1, Math.trunc(safeFin(raw_slot_fap * upred_mult, 1))));
        total_fap = Math.min(9000000000000000, total_fap + slot_fap);

        const sid_str = String(slot.slot_id);
        slot_props_map[sid_str] = {
            FAP: slot_fap,
            FSP: fsp,
            SPD: fsp,
            HP: hp,
            AP: ap,
            DEF: df,
            RP: rp,
            AP1: 0, APR1: 0, AP2: base_ap_i, APR2: Math.trunc(apr_bp),
            APAdd: add_ap, APHero: hero_ap, APHeroR: Math.trunc(ap_hero_r),
            DEF1: 0, DEFR1: 0, DEF2: base_df_i, DEFR2: Math.trunc(defr_bp),
            DEFAdd: add_df, DEFHero: hero_df, DEFHeroR: Math.trunc(df_hero_r),
            HP1: 0, HPR1: 0, HP2: base_hp_i, HPR2: Math.trunc(hpr_bp),
            HPAdd: add_hp, HPHero: hero_hp, HPHeroR: Math.trunc(hp_hero_r),
            APToHPHeroR: 0,
            HIT: hit, DOD: dod, CRI: cri, TEN: ten,
            BLO: blo, BOG: bog, CRId: crid, CRID: crid, TEND: tend,
            DAMADD: damadd, DAMCUT: damcut, DAMADDR: damaddr, DAMCUTR: damcutr,
            PVPDAMADDR: pvpdamaddr, PVPDAMCUTR: pvpdamcutr,
            CP: Math.max(0, Math.trunc(safeFin(attrs.cp, 0) + pet_skill_attrs.cp)),
            BCP: Math.max(0, Math.trunc(safeFin(attrs.bcp, 0) + pet_skill_attrs.bcp)),
            CPR: Math.max(0, Math.trunc(safeFin(attrs.cpr, 0) + pet_skill_attrs.cpr)),
            BCPR: Math.max(0, Math.trunc(safeFin(attrs.bcpr, 0) + pet_skill_attrs.bcpr)),
            PSPVPADDR: Math.max(0, Math.trunc(pet_skill_attrs.pvpdamaddr)),
            PSPVPCUTR: Math.max(0, Math.trunc(pet_skill_attrs.pvpdamcutr)),
            RADAMADDR: Math.max(0, Math.trunc(pet_skill_attrs.radamaddr)),
            RADAMCUTR: Math.max(0, Math.trunc(pet_skill_attrs.radamcutr)),
            RBDAMADDR: Math.max(0, Math.trunc(pet_skill_attrs.rbdamaddr)),
            RBDAMCUTR: Math.max(0, Math.trunc(pet_skill_attrs.rbdamcutr)),
            RCDAMADDR: Math.max(0, Math.trunc(pet_skill_attrs.rcdamaddr)),
            RCDAMCUTR: Math.max(0, Math.trunc(pet_skill_attrs.rcdamcutr)),
            WFX: wfx,
        };
        const slotChanged =
            _int(origSlot.fsp, -1) !== fsp ||
            _int(origSlot.hp, -1) !== hp ||
            _int(origSlot.ap, -1) !== ap ||
            _int(origSlot.def, -1) !== df ||
            _int(origSlot.fap, -1) !== slot_fap;
        slot.fsp = fsp;
        slot.hp = hp;
        slot.ap = ap;
        slot.def = df;
        slot.fap = slot_fap;
        const isTargetSlot =
            (targetHeroId && String(slot.hero_id) === targetHeroId) ||
            (targetSlotId > 0 && _int(slot.slot_id, 0) === targetSlotId) ||
            (targetPetId && slot_pet_id === targetPetId) ||
            (targetEquipId && (
                String(slot.weapon_id) === targetEquipId ||
                String(slot.helmet_id) === targetEquipId ||
                String(slot.clothes_id) === targetEquipId ||
                String(slot.necklace_id) === targetEquipId
            )) ||
            (targetTreasureId && (
                String(slot.book_id) === targetTreasureId ||
                String(slot.horse_id) === targetTreasureId
            ));
        if (slotChanged || isTargetSlot) {
            changedSlotIds.push(slot.slot_id);
        }
        if (slotChanged) {
            conn.execute(
                "UPDATE player_slots SET fsp = ?, hp = ?, ap = ?, def = ?, fap = ? "
                + "WHERE player_id = ? AND slot_id = ?",
                [fsp, hp, ap, df, slot_fap, player_id, slot.slot_id]
            );
        }
    }

    slot_props_map._v = SLOT_PROPS_SCHEMA_VERSION;
    const nextSlotPropsJson = JSON.stringify(slot_props_map);
    if (nextSlotPropsJson !== prevSlotPropsJson) {
        conn.execute(
            `INSERT INTO player_feature_state (player_id, feature, data_json)
             VALUES (?, ?, ?)
             ON CONFLICT(player_id, feature) DO UPDATE SET data_json = excluded.data_json`,
            [player_id, "slot_props", nextSlotPropsJson]
        );
    }
    // Never overwrite a valid positive player FAP with 0/NaN if slot_rows or hero lookup was transiently empty
    if (!Number.isFinite(total_fap) || (total_fap <= 0 && prev_player_fap > 0)) {
        total_fap = Math.max(0, Math.trunc(Number(prev_player_fap) || 0));
    }
    if (total_fap !== prev_player_fap && Number.isFinite(total_fap)) {
        conn.execute(
            "UPDATE players SET fap = ? WHERE player_id = ?",
            [total_fap, player_id]
        );
    }
    if (opts?.onlyChanged && changedSlotIds.length === 0) {
        return [[], total_fap];
    }
    const filterSlotIds = opts?.onlyChanged
        ? changedSlotIds
        : (Array.isArray(opts?.slotIds) && opts.slotIds.length > 0 ? opts.slotIds : null);
    const preloadedFeatMap = new Map();
    for (const [k, v] of Object.entries(feat_map)) {
        preloadedFeatMap.set(k, v);
    }
    preloadedFeatMap.set("slot_props", slot_props_map);
    return [
        build_slot_info_fn(conn, player_id, filterSlotIds, {
            eqRows: equip_rows,
            trRows: treasure_rows,
            slotRows: updated_slot_rows,
            featMap: preloadedFeatMap,
        }),
        total_fap,
    ];
}

// Drop odds (out of 10000) for first-clear-only hero fragment rows (typeID 1501) on replay/sweep.
const REPLAY_HERO_FRAGMENT_ODDS = 2500;
// Fragments granted per successful replay/sweep drop (first clear keeps the data amount).
const REPLAY_HERO_FRAGMENT_NUM = 5;

export function resolve_battle_node_rewards(node_id, is_first_clear) {
    const nid = _int(node_id, 1111);
    const chId = Math.floor(nid / 100);
    const ord = nid % 100;
    const isInfinite = chId >= 91 && ord >= 11 && ord <= 20;
    const rewardNodeId = isInfinite ? (81 + ((chId - 91) % 10)) * 100 + ord : nid;
    const node_row = _rows("BattleNodeModel.json")[String(rewardNodeId)] ?? {};
    const sysCfg = admin_engine.getCachedSystemConfig();
    const goldMult = Math.max(0.25, Math.min(10.0, Number(sysCfg?.storyGoldMult) || 1.0));
    const expMult = Math.max(0.25, Math.min(10.0, Number(sysCfg?.storyExpMult) || 1.0));
    const infScale = isInfinite ? (1 + Math.min(5.0, (chId - 90) * 0.03)) : 1.0;
    const gained_gold = Math.trunc(_int(_fieldD(node_row, ["dropGold"], 80), 80) * infScale * goldMult);
    const gained_hexp = Math.trunc(_int(_fieldD(node_row, ["dropHeroExp"], 50), 50) * infScale * expMult);
    const reward = {};
    for (const drop of _get_battle_node_drops(rewardNodeId)) {
        const drop_odds = drop.drop_odds;
        let resource = drop.resource;
        if (drop_odds === 0) {
            if (!is_first_clear) {
                if (drop.type_id !== 1501) continue;
                const roll = Math.floor(Math.random() * 10000) + 1;
                if (roll > REPLAY_HERO_FRAGMENT_ODDS) continue;
                // Clone: drop.resource is cached and shared, never mutate it.
                resource = Object.fromEntries(Object.entries(drop.resource).map(([key, entries]) => [
                    key,
                    entries.map(entry => ({
                        ...entry,
                        Num: Math.max(entry.Num, REPLAY_HERO_FRAGMENT_NUM),
                        ...(Object.prototype.hasOwnProperty.call(entry, "Count")
                            ? { Count: Math.max(entry.Count, REPLAY_HERO_FRAGMENT_NUM) }
                            : {}),
                    })),
                ]));
            }
        } else if (drop_odds > 0) {
            const roll = Math.floor(Math.random() * 10000) + 1;
            if (roll > Math.max(2500, drop_odds)) continue;
        } else {
            continue;
        }
        merge_reward_dict(reward, resource);
    }
    return [gained_gold, gained_hexp, reward];
}

export function get_unlocked_road_boxes_for_node(ch_id, node_id) {
    const chInt = _int(ch_id, 11);
    const targetNodeId = _int(node_id);
    const road_rows = _rows("BattleRoadBoxRelation.json");
    if (chInt >= 91) {
        const tplChId = 41 + ((chInt - 91) % 50);
        const tplChapter = _rows("BattleChapterModel.json")[String(tplChId)] ?? {};
        const targetOrd = targetNodeId % 100;
        const result = [];
        for (const suffix of ["a", "b", "c"]) {
            const upper = suffix.toUpperCase();
            const tplBoxId = _fieldD(tplChapter, [`roadBox${upper}ID`, `roadBox${upper}Id`], null);
            if (tplBoxId === null || tplBoxId === undefined) continue;
            const road = road_rows[String(tplBoxId)] ?? {};
            const needId = _int(_fieldD(road, ["needNodeModelID", "needNodeModelId"], -1));
            if (needId > 0 && (needId % 100) === targetOrd) {
                result.push(suffix);
            }
        }
        return result;
    }
    const chapter = _rows("BattleChapterModel.json")[String(chInt)] ?? {};
    const result = [];
    for (const suffix of ["a", "b", "c"]) {
        const upper = suffix.toUpperCase();
        const box_id = _fieldD(chapter, [`roadBox${upper}ID`, `roadBox${upper}Id`], null);
        if (box_id === null || box_id === undefined) continue;
        const road = road_rows[String(box_id)] ?? {};
        if (_int(_fieldD(road, ["needNodeModelID", "needNodeModelId"], -1)) === targetNodeId) {
            result.push(suffix);
        }
    }
    return result;
}

function _box_reward(filename, box_id) {
    const bid = _int(box_id, 0);
    let lookupId = bid;
    let infMult = 1.0;
    let kcId = bid;
    if (bid >= 911) {
        const chId = Math.floor(bid / 10);
        const slot = Math.max(1, Math.min(3, bid % 10));
        kcId = chId * 10 + slot;
        lookupId = (81 + ((chId - 91) % 10)) * 10 + slot;
        infMult = 1.0 + Math.min(3.0, (chId - 90) * 0.02);
    }
    const row = _rows(filename)[String(lookupId)] ?? {};
    let output = _fieldD(row, ["outputResource", "OutputResource"], "");
    const kc2027Value = kc2027On() ? chapterBoxKc(filename, kcId, _rows(filename)) : undefined;
    const isKc2027Active = typeof kc2027Value === "number";

    if (isKc2027Active && output) {
        output = setKc(output, kc2027Value);
    }

    let reward = output ? parse_resource_str(output) : {};
    if (!reward || Object.keys(reward).length === 0) {
        reward = {
            PlayerAttr: [
                { ResourceTypeSub: 1111, Num: 20 },
                { ResourceTypeSub: 1112, Num: 5000 },
            ],
        };
    } else if (infMult > 1.0 && Array.isArray(reward.PlayerAttr)) {
        reward = {
            ...reward,
            PlayerAttr: reward.PlayerAttr.map((p) => {
                if (isKc2027Active && Number(p.ResourceTypeSub) === 1111) {
                    return p;
                }
                return {
                    ...p,
                    Num: Math.max(1, Math.trunc((Number(p.Num) || 0) * infMult)),
                };
            }),
        };
    }
    return reward;
}

export function resolve_chapter_box_reward(box_id) {
    return _box_reward("BattleChapterBoxRelation.json", box_id);
}

export function resolve_road_box_reward(box_id) {
    return _box_reward("BattleRoadBoxRelation.json", box_id);
}

export function get_claimable_lv_bags(player_lv, claimed_list) {
    const items = _rows("GiftLvRelation.json");
    const claimed = new Set((claimed_list ?? []).map((value) => _int(value, -1)));
    const pLv = _int(player_lv);
    const levels = [];
    const sortedKeys = Object.keys(items).sort((a, b) => _int(a, 0) - _int(b, 0));
    for (const key of sortedKeys) {
        const level = _int(key, -1);
        if (level >= 0 && level <= pLv && !claimed.has(level)) {
            levels.push(level);
        }
    }
    return levels;
}

export function get_lv_gift_reward(level) {
    const row = _rows("GiftLvRelation.json")[String(level)] ?? {};
    return parse_resource_str(_fieldD(row, ["resourceList", "ResourceList"], ""));
}

export function get_login_gift_reward(day) {
    const items = _load_items("GiftLoginRelation.json");
    const rows = _isPlainObject(items)
        ? Object.values(items)
        : (Array.isArray(items) ? items : []);
    const dayInt = _int(day);
    let target = null;
    for (const row of rows) {
        if (_isPlainObject(row) && _int(_fieldD(row, ["num", "Num"], -1)) === dayInt) {
            target = row;
            break;
        }
    }
    if (target === null && dayInt >= 1 && dayInt <= rows.length) {
        target = rows[dayInt - 1];
    }
    return parse_resource_str(
        _fieldD(target ?? {}, ["resourceList", "ResourceList"], "")
    );
}

export function build_daily_tasks_for_level(day, player_lv) {
    const rawTasks = _load_items("DailytaskModel.json");
    const allTasks = _isPlainObject(rawTasks)
        ? Object.values(rawTasks)
        : (Array.isArray(rawTasks) ? rawTasks : []);
    let task_rows = allTasks.filter((row) => {
        if (!_isPlainObject(row)) return false;
        const fixed = _fieldD(row, ["ifFixedTask", "IfFixedTask"], false);
        return fixed === true || fixed === 1 || fixed === "1";
    });
    task_rows.sort((a, b) => _int(_fieldD(a, ["ID", "Id", "id"], 0)) - _int(_fieldD(b, ["ID", "Id", "id"], 0)));

    const reward_rows = _rows("DailytaskRewardModel.json");
    const exp_rows = _load_items("DailytaskExpRelation.json");
    const exp_values = _isPlainObject(exp_rows)
        ? Object.values(exp_rows)
        : (Array.isArray(exp_rows) ? exp_rows : []);
    const pLvInt = _int(player_lv, 1);
    let exp_row = null;
    let maxLvRow = null;
    let maxLvSeen = -1;
    for (const row of exp_values) {
        if (!_isPlainObject(row)) continue;
        const rowLv = _int(_fieldD(row, ["playerLV", "playerLv", "PlayerLV"], -1));
        if (rowLv === pLvInt) {
            exp_row = row;
            break;
        }
        if (rowLv > maxLvSeen) {
            maxLvSeen = rowLv;
            maxLvRow = row;
        }
    }
    exp_row = exp_row || maxLvRow || {};
    const base_exp = _int(exp_row.baseEXP);
    const tasks = [];
    let total_credit = 0;
    for (const row of task_rows) {
        const task_id = _int(_fieldD(row, ["ID", "Id", "id"], 0));
        const loop_num = _int(_fieldD(row, ["loopNum", "LoopNum"], 1), 1);
        const credit = _int(_fieldD(row, ["outputCredit", "OutputCredit"], 0));
        const gold_factor = _int(_fieldD(row, ["goldFactor", "GoldFactor"], 1), 1);
        const goldNum = gold_factor * Math.max(1, pLvInt);
        const expNum = Math.max(20, Math.floor(base_exp / 3) + pLvInt * 5);
        tasks.push({
            Id: task_id,
            Num: 0,
            ReachedNum: 0,
            Status: 0,
            CanDrawCredit: false,
            Credit: credit,
            NeedReachedNum: loop_num,
            ResourceList: [
                {
                    ResourceTypeSub: 1112,
                    Num: goldNum,
                    Count: goldNum,
                },
                {
                    ResourceTypeSub: 1101,
                    Num: expNum,
                    Count: expNum,
                },
            ],
        });
        total_credit += credit;
    }

    const chest_thresholds = [30, 80, 130, 170, 220];
    const reward_info = [];
    for (const need_credit of chest_thresholds) {
        const chest = reward_rows[String(need_credit)] ?? {};
        let rawResourceStr = _fieldD(chest, ["resourceList", "ResourceList"], "");
        if (kc2027On()) {
            const kcAmount = dailyChestKc(need_credit);
            if (kcAmount !== undefined) {
                rawResourceStr = setKc(rawResourceStr, kcAmount);
            }
        }
        const resource = parse_resource_str(rawResourceStr);
        const resource_list = [];
        for (const entries of Object.values(resource)) {
            if (Array.isArray(entries)) {
                resource_list.push(...structuredClone(entries));
            }
        }
        const player_exp_factor = _int(
            _fieldD(chest, ["playerEXPFactor", "PlayerEXPFactor"], 0)
        );
        const bonus_exp = player_exp_factor * base_exp;
        if (bonus_exp) {
            resource_list.push({
                ResourceTypeSub: 1101,
                Num: bonus_exp,
                Count: bonus_exp,
            });
        }
        reward_info.push({
            NeedCredit: need_credit,
            Id: need_credit,
            Status: 0,
            ResourceList: resource_list,
        });
    }

    return {
        Day: _int(day),
        TotalCredit: 0,
        TasksInfo: tasks,
        RewardInfo: reward_info,
    };
}

function _scaled_level_reward(player_lv, factor = 1.0) {
    const level = Math.max(1, _int(player_lv));
    const gold = Math.max(10000, Math.trunc(level * 3000 * factor));
    const diamond = 30 + level * 2;
    const hero_exp = level * 300;
    const stones = Math.max(5, level);
    const reward = {};
    merge_reward_dict(reward, parse_resource_str(`1112,0,${gold}`));
    merge_reward_dict(reward, parse_resource_str(`1111,0,${diamond}`));
    merge_reward_dict(reward, parse_resource_str(`1117,0,${hero_exp}`));
    merge_reward_dict(reward, parse_resource_str(`1605,16050001,${stones}`));
    return reward;
}

export function get_online_reward_for_level(player_lv, step_num) {
    return _scaled_level_reward(player_lv, Math.max(1.0, 1.0 + Math.max(0, _int(step_num)) * 0.1));
}

export function get_early_task_reward_for_level(player_lv, threshold) {
    return _scaled_level_reward(player_lv, Math.max(1.0, 1.0 + Math.max(0, _int(threshold)) * 0.05));
}

export function reward_dict_to_flat_list(reward) {
    const out = [];
    for (const [kind, entries] of Object.entries(reward ?? {})) {
        if (!Array.isArray(entries)) continue;
        for (const item of entries) {
            if (!_isPlainObject(item)) continue;
            const num = _int(_fieldD(item, ["Num", "Count"], 1), 1);
            if (kind === "PlayerAttr") {
                out.push({ ResourceTypeSub: _int(item.ResourceTypeSub), ModelId: 0, Count: num });
            } else if (kind === "Goods") {
                const mid = _int(_fieldD(item, ["GoodsModelId", "ModelId"], 0));
                const rts = _int(item.ResourceTypeSub, Math.floor(mid / 10000) || 1605);
                out.push({ ResourceTypeSub: rts, ModelId: mid, GoodsModelId: mid, Count: num });
            } else if (kind === "Hero") {
                const mid = _int(_fieldD(item, ["HeroModelId", "ModelId"], 0));
                out.push({ ResourceTypeSub: 1201, ModelId: mid, Count: num });
            } else if (kind === "Equip") {
                const mid = _int(_fieldD(item, ["EquipModelId", "ModelId"], 0));
                out.push({ ResourceTypeSub: Math.floor(mid / 10000) || 1301, ModelId: mid, Count: num });
            } else if (kind === "Treasure") {
                const mid = _int(_fieldD(item, ["TreasureModelId", "ModelId"], 0));
                out.push({ ResourceTypeSub: Math.floor(mid / 10000) || 1401, ModelId: mid, Count: num });
            }
        }
    }
    return out;
}

export const BOY_PROTAGONIST_MODEL_IDS = [12010001, 12010009, 12010007, 12010002, 12010003, 12010018];
export const GIRL_PROTAGONIST_MODEL_IDS = [12010004, 12010010, 12010008, 12010005, 12010006, 12010019];
export const ALL_PROTAGONIST_MODEL_IDS = new Set([
    ...BOY_PROTAGONIST_MODEL_IDS,
    ...GIRL_PROTAGONIST_MODEL_IDS,
]);

export function get_attrtree_rows() {
    const out = {};
    for (const [key, row] of Object.entries(_rows("AttrtreeModel.json"))) {
        if (_isPlainObject(row)) {
            out[_int(_fieldD(row, ["ID", "Id", "id"], key))] = row;
        }
    }
    return out;
}

export function get_attrtree_row(star_id) {
    return _get_attrtree_row(_rows("AttrtreeModel.json"), String(_int(star_id)));
}

export function get_attrtree_extended_step(star_id) {
    const n = Number(star_id);
    if (!Number.isInteger(n)) return null;
    const attr_rows = _rows("AttrtreeModel.json");
    const ext = _get_extended_attrtree_row(attr_rows, n);
    if (!ext) return null;
    const pairs = _parse_attr_pairs(_fieldD(ext, ["addAttrList"], ""))
        .filter(([enumId]) => enumId > 0)
        .map(([enumId, amount]) => [enumId, amount]);
    return [
        _int(_fieldD(ext, ["needLV"], 0)),
        _int(_fieldD(ext, ["needStar"], 0)),
        _int(_fieldD(ext, ["needGold"], 0)),
        pairs,
    ];
}

export function get_attrtree_steps() {
    const rows = get_attrtree_rows();
    const keys = Object.keys(rows);
    if (keys.length === 0) return [];
    const maxKey = Math.max(...keys.map((k) => Number(k)));
    const output = [];
    for (let star_id = 0; star_id <= maxKey; star_id++) {
        const row = rows[star_id] ?? {};
        const pairs = _parse_attr_pairs(_fieldD(row, ["addAttrList"], ""))
            .filter(([enumId]) => enumId > 0)
            .map(([enumId, amount]) => [enumId, amount]);
        output.push([
            _int(_fieldD(row, ["needLV"], 0)),
            _int(_fieldD(row, ["needStar"], 0)),
            _int(_fieldD(row, ["needGold"], 0)),
            pairs,
        ]);
    }
    return output;
}

export function get_attrtree_xunyu_bonus(star_id) {
    return _int(_fieldD(get_attrtree_row(star_id), ["xunyuAddNum"], 0));
}

export function get_attrtree_milestone_stop_ids() {
    const hero_rows = _rows("AttrtreeHeromodelRelation.json");
    const slot_rows = _rows("AttrtreeSlotRelation.json");
    const values = new Set();
    for (const row of Object.values(hero_rows)) {
        if (_isPlainObject(row) && _int(row.attrTreeID) > 0) {
            values.add(_int(row.attrTreeID));
        }
    }
    for (const row of Object.values(slot_rows)) {
        if (!_isPlainObject(row)) continue;
        const rowId = _int(_fieldD(row, ["ID", "Id", "id"], 0));
        const needId = _int(row.needAttrTreeID);
        if (rowId >= 11 && rowId <= 16 && needId > 0) {
            values.add(needId);
        }
    }
    return values;
}

export function resolve_protagonist_model_id(star_id, gender, current_model_id = 0, hero_step = 0) {
    const rows = _rows("AttrtreeHeromodelRelation.json");
    // Breakthrough +1 (step >= 1) unlocks TalModel[10320000] ("Mục tiêu Kỹ Năng Nộ từ 1 thành 3 ngẫu nhiên"),
    // corresponding to HeroModel 12010009 (Boy +1, RAID 1002173) / 12010010 (Girl +1, RAID 1002174).
    const maxStar = Math.max(Math.max(0, _int(star_id)), _int(hero_step) >= 1 ? 1 : 0);
    const eligible = Object.values(rows).filter(
        (row) => _isPlainObject(row) && _int(row.attrTreeID) <= maxStar
    );
    if (eligible.length === 0) return 0;
    let bestRow = eligible[0];
    let bestTreeId = _int(bestRow.attrTreeID);
    for (let i = 1; i < eligible.length; i++) {
        const tid = _int(eligible[i].attrTreeID);
        if (tid > bestTreeId) {
            bestTreeId = tid;
            bestRow = eligible[i];
        }
    }
    const currModelId = _int(current_model_id || 0);
    let field;
    let ladder;
    if (BOY_PROTAGONIST_MODEL_IDS.includes(currModelId)) {
        field = "boyHeroModelID";
        ladder = BOY_PROTAGONIST_MODEL_IDS;
    } else if (GIRL_PROTAGONIST_MODEL_IDS.includes(currModelId)) {
        field = "girlHeroModelID";
        ladder = GIRL_PROTAGONIST_MODEL_IDS;
    } else {
        const isBoy = _int(gender || 0) === 0;
        field = isBoy ? "boyHeroModelID" : "girlHeroModelID";
        ladder = isBoy ? BOY_PROTAGONIST_MODEL_IDS : GIRL_PROTAGONIST_MODEL_IDS;
    }
    const resolved = _int(bestRow[field]);
    const currRank = ladder.indexOf(currModelId);
    const nextRank = ladder.indexOf(resolved);
    if (currRank >= 0 && nextRank >= 0 && currRank > nextRank) {
        return currModelId;
    }
    return resolved;
}

export function sync_protagonist_for_star_id(conn, player_id, star_id, hero_models = null) {
    const resolvedHeroModels = (hero_models && (hero_models instanceof Map ? hero_models.size > 0 : Object.keys(hero_models).length > 0))
        ? hero_models
        : _rows("HeroModel.json");
    const player = conn.execute(
        "SELECT lv, gender, head_image_id FROM players WHERE player_id = ?",
        [player_id]
    ).fetchone();
    if (!player) {
        return [false, 0];
    }

    const player_lv = _int(player.lv !== undefined ? player.lv : player[0], 1);
    const gender = _int(player.gender !== undefined ? player.gender : player[1], 0);
    let head_image_id = _int(player.head_image_id !== undefined ? player.head_image_id : player[2], 0);

    const heroes = conn.execute(
        "SELECT id, hero_model_id, lv, step, hp, ap, def, skills_json "
        + "FROM player_heroes WHERE player_id = ?",
        [player_id]
    ).fetchall();
    let changed = false;
    let latest_target_hmid = 0;

    for (const raw of heroes) {
        const h = {
            id: raw.id !== undefined ? raw.id : raw[0],
            hero_model_id: raw.hero_model_id !== undefined ? raw.hero_model_id : raw[1],
            lv: raw.lv !== undefined ? raw.lv : raw[2],
            step: raw.step !== undefined ? raw.step : raw[3],
            hp: raw.hp !== undefined ? raw.hp : raw[4],
            ap: raw.ap !== undefined ? raw.ap : raw[5],
            def: raw.def !== undefined ? raw.def : raw[6],
            skills_json: raw.skills_json !== undefined ? raw.skills_json : raw[7],
        };
        const old_hmid = _int(h.hero_model_id, 0);
        const hm = _getModel(resolvedHeroModels, old_hmid);
        const is_protagonist = (
            ALL_PROTAGONIST_MODEL_IDS.has(old_hmid)
            || _int(_fieldD(hm, ["specialType", "SpecialType"], 0)) === 255
        );
        if (!is_protagonist) continue;

        const step = _int(h.step, 0);
        const target_hmid = resolve_protagonist_model_id(star_id, gender, old_hmid, step);
        if (target_hmid <= 0) continue;
        latest_target_hmid = target_hmid;

        const level = Math.max(player_lv, _int(h.lv, 1));
        const [hp, ap, df] = compute_hero_base_stats(
            target_hmid, level, step, resolvedHeroModels
        );
        const old_level = _int(h.lv, 1);
        if (
            old_hmid === target_hmid
            && old_level === level
            && hp === _int(h.hp, 0)
            && ap === _int(h.ap, 0)
            && df === _int(h.def, 0)
            && (!ALL_PROTAGONIST_MODEL_IDS.has(head_image_id) || head_image_id === target_hmid)
        ) {
            continue;
        }

        const skills_json = h.skills_json;
        let updated_skills = skills_json;
        if (skills_json) {
            let skills = null;
            try {
                skills = JSON.parse(skills_json);
            } catch {
                skills = null;
            }
            if (
                Array.isArray(skills)
                && skills.length > 0
                && _isPlainObject(skills[0])
                && _int(_fieldD(skills[0], ["id"], -1), -1) === old_hmid * 10 + 1
            ) {
                skills[0].id = target_hmid * 10 + 1;
                updated_skills = JSON.stringify(skills);
            }
        }

        conn.execute(
            "UPDATE player_heroes SET hero_model_id = ?, lv = ?, hp = ?, ap = ?, "
            + "def = ?, skills_json = ? WHERE player_id = ? AND id = ?",
            [
                target_hmid, level, hp, ap, df, updated_skills,
                player_id, h.id,
            ]
        );
        conn.execute(
            "UPDATE player_slots SET hero_model_id = ? "
            + "WHERE player_id = ? AND hero_id = ?",
            [target_hmid, player_id, h.id]
        );
        if (head_image_id <= 0 || ALL_PROTAGONIST_MODEL_IDS.has(head_image_id)) {
            conn.execute(
                "UPDATE players SET head_image_id = ? WHERE player_id = ?",
                [target_hmid, player_id]
            );
            head_image_id = target_hmid;
        }
        changed = true;
    }
    return [changed, latest_target_hmid];
}

const _HERO_TAL_BUFF_STEPS_CACHE = new Map();

function _get_hero_tal_buff_steps(heroModelId) {
    const mid = _int(heroModelId, 0);
    if (mid <= 0) return [];
    const cached = _HERO_TAL_BUFF_STEPS_CACHE.get(mid);
    if (cached) return cached;

    const tal_rows = _rows("HeroTalRelation.json");
    const tal_models = _rows("TalModel.json");
    let talEntries = tal_rows[String(mid)] ?? [];
    if (_isPlainObject(talEntries)) {
        talEntries = Object.values(talEntries);
    }
    const list = [];
    if (Array.isArray(talEntries)) {
        for (const trow of talEntries) {
            if (!_isPlainObject(trow)) continue;
            const tStep = _int(_fieldD(trow, ["step"], 999), 999);
            const tmodel = tal_models[String(_int(trow.TALModelID))] ?? {};
            if (_isPlainObject(tmodel) && tmodel.buffList) {
                list.push({ step: tStep, buffList: String(tmodel.buffList) });
            }
        }
        list.sort((a, b) => a.step - b.step);
    }
    _HERO_TAL_BUFF_STEPS_CACHE.set(mid, list);
    return list;
}

export function resolve_hero_battle_buff_list(
    heroModelId,
    step = 0,
    rebornId = 0,
    demonBuff = "",
    extraBuffList = ""
) {
    const mid = _int(heroModelId, 0);
    const s = Math.max(0, _int(step, 0));
    const rbId = Math.max(0, _int(rebornId, 0));
    const tal_models = _rows("TalModel.json");
    const reborn_lv_models = _rows("RebornLvModel.json");

    const seen = new Set();
    const out = [];
    const pushBuffTokens = (raw) => {
        if (!raw) return;
        const parts = Array.isArray(raw) ? raw : String(raw).split(/[,|\s]+/);
        for (const part of parts) {
            const id = _int(part, 0);
            if (id > 0 && !seen.has(id)) {
                seen.add(id);
                out.push(String(id));
            }
        }
    };

    if (mid > 0 && s > 0) {
        for (const entry of _get_hero_tal_buff_steps(mid)) {
            if (entry.step <= s) {
                pushBuffTokens(entry.buffList);
            }
        }
    }

    if (rbId > 0) {
        const rbModel = _getModel(reborn_lv_models, rbId);
        if (_isPlainObject(rbModel) && rbModel.talIDStr) {
            for (const tid of _parse_id_list(rbModel.talIDStr)) {
                const tmodel = tal_models[String(tid)] ?? {};
                if (_isPlainObject(tmodel) && tmodel.buffList) {
                    pushBuffTokens(tmodel.buffList);
                }
            }
        }
    }

    if (demonBuff) pushBuffTokens(demonBuff);
    if (extraBuffList) pushBuffTokens(extraBuffList);

    return out.join(",");
}

// Chuyển sinh 9 mở kỹ năng Chí Mạng (RebornLvModel.ifUAID = 1): chiêu nộ đổi sang bản mạnh hơn của tướng (HeroModel.UAID).
// Đang mặc thời trang có chiêu riêng thì dùng chiêu nào mạnh hơn. Bản game có hàm giống hệt: getHeroRageSkillId trong CommonFunc.lua
export function resolve_hero_rage_skill(heroModelId, rebornId = 0, raId = 0) {
    const uaId = _int(_getModel(_rows("HeroModel.json"), _int(heroModelId, 0))?.UAID, 0);
    const reborn = _rows("RebornLvModel.json");
    const row = _getModel(reborn, _int(rebornId, 0));
    if (uaId <= 0 || !_isPlainObject(row)) return raId;
    const open = _getModel(reborn, _int(row.classID, 0) * 1000 + _int(row.rebornNum, 0) * 10);
    if (_int(open?.ifUAID, 0) !== 1) return raId;
    const attacks = _rows("AttackModel.json");
    const factor = (id) => _int(_getModel(attacks, id)?.factor, 0);
    return factor(uaId) > factor(raId) ? uaId : raId;
}

// Strip target-hurt buffs on heal normal attacks and append buff 19990001 when wfx is active.
export function apply_battle_buff_rules(buffList, naId, wfx) {
    const raw = buffList == null ? "" : String(buffList);
    let tokens = raw.split(",").map((s) => s.trim()).filter(Boolean);
    const id = _int(naId, 0);
    if (id > 0 && Number(_getModel(_rows("AttackModel.json"), id)?.type) === 1) {
        tokens = tokens.filter((t) => t !== "20250247" && t !== "10500367");
    }
    if (Number(wfx) > 0 && !tokens.includes("19990001")) {
        tokens.push("19990001");
    }
    return tokens.join(",");
}
