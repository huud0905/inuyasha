import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import { _load_items, merge_reward_dict, parse_resource_str } from "./apk_config_engine.js";
import { loadCfg, parseLuaItemsTable } from "./runtime_env.js";
import { grant_reward_list } from "./rpc_common.js";
import * as admin_engine from "./admin_engine.js";

let _PET_MODELS_CACHE = null;
let _PET_TAL_MODELS_CACHE = null;
let _REBORN_LV_MODELS_CACHE = null;
let _REBORN_SLOT_RELATION_CACHE = null;
let _REBORN_PRTYPE_RELATION_CACHE = null;
let _REBORN_LV_ACTIVE_MODELS_CACHE = null;

export const SLOT_PROPS_SCHEMA_VERSION = 3;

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

function _rows(filename) {
    const items = _load_items(filename);
    if (_isPlainObject(items)) {
        return items;
    }
    if (Array.isArray(items)) {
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
    const values = _isPlainObject(items)
        ? Object.values(items)
        : (Array.isArray(items) ? items : []);
    const targetNodeId = _int(node_id);
    return values.filter(
        (row) => _isPlainObject(row) && _int(_fieldD(row, ["nodeModelID", "nodeModelId"], -1)) === targetNodeId
    );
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
        const result = [];
        for (const pair of value) {
            result.push(..._parse_attr_pairs(pair, sep_pair, sep_kv));
        }
        return result;
    }

    const text = String(value).trim();
    if (!text) return [];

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
    return pairs;
}

function _add_attr_pair_values(value, totals, mult = 1) {
    const scale = Number.isFinite(Number(mult)) ? Number(mult) : 1;
    if (scale === 0) return;
    const enum_to_stat = {
        201: "hp", 202: "ap", 203: "df", 204: "fsp", 205: "rp",
        301: "hit", 302: "dod", 303: "cri", 304: "ten",
        305: "blo", 306: "bog", 307: "crid", 308: "tend",
        401: "apr", 402: "hpr", 403: "defr",
        408: "damadd", 409: "damcut", 410: "damaddr", 411: "damcutr",
        431: "ap_add", 432: "hp_add", 433: "df_add",
        801: "pvpdamaddr", 802: "pvpdamcutr",
        901: "ap_hero_r", 902: "hp_hero_r", 903: "df_hero_r",
    };
    for (const [enumId, amount] of _parse_attr_pairs(value)) {
        const stat = enum_to_stat[enumId];
        if (stat) {
            totals[stat] = (totals[stat] ?? 0.0) + amount * scale;
        }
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
    // Smooth progression: Ch1..20 climb Lv 1..31, Ch21..70 align with BattleChapterModel.needLV (Lv 32..80), Ch71+ climb smoothly to Lv 100
    const baseLv = ch_num <= 20
        ? Math.round(1 + (ch_num - 1) * 1.55)
        : (ch_num <= 70
            ? Math.max(needLv, ch_num + 11)
            : Math.min(100, 81 + Math.floor((ch_num - 70) * 0.5)));
    const nodeOrd = node_id > 0 ? Math.max(0, Math.min(9, (_int(node_id) % 100) - 11)) : 0;
    return Math.max(1, Math.min(100, Math.round(baseLv + nodeOrd * 0.15)));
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

export function compute_chapter_baseline_fap(ch_num, is_nightmare = false) {
    const c = Math.max(1, _int(ch_num, 1));
    if (is_nightmare) {
        return Math.min(1800000000, Math.trunc(220000 * Math.pow(1.052, Math.min(180, c - 1))));
    }
    const last = _STORY_FAP_ANCHORS[_STORY_FAP_ANCHORS.length - 1];
    if (c >= last[0]) {
        const over = c - last[0];
        // Smooth infinite growth: ~4.0%/ch up to Ch100, then ~2.5%/ch forever (capped safely below 32-bit signed max)
        const stage1 = Math.min(31, over);
        const stage2 = Math.max(0, over - 31);
        const val = last[1] * Math.pow(1.040, stage1) * Math.pow(1.025, Math.min(250, stage2));
        return Math.min(1800000000, Math.trunc(val));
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
    if (!node_row && chIdInt >= 81) {
        const tplChId = 31 + ((chIdInt - 81) % 50);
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
        if (chIdInt >= 81) {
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

export function compute_hero_base_stats(hmid, lv, step, hero_models) {
    let hm = _getModel(hero_models, _int(hmid));
    hm = _isPlainObject(hm) ? hm : {};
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

    let hp = Math.trunc(hp_base + hp_up * Math.max(0, lv - 1) + attr_up_r * hp_base);
    let ap = Math.trunc(ap_base + ap_up * Math.max(0, lv - 1) + attr_up_r * ap_base);
    let df = Math.trunc(def_base + def_up * Math.max(0, lv - 1) + attr_up_r * def_base);

    if (_int(hmid) === 12011005 && lv <= 1 && step <= 0) {
        hp = Math.max(hp, 5000);
        ap = Math.max(ap, 1200);
        df = Math.max(df, 400);
    }
    return [hp, ap, df, fsp];
}

export function recalc_player_slots_apk(
    conn,
    player_id,
    hero_models,
    equip_models,
    build_slot_info_fn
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
        "SELECT star_id FROM players WHERE player_id = ?",
        [player_id]
    ).fetchone();
    const star_id = player ? (player.star_id !== undefined ? player.star_id : player[0]) : null;
    const starIdStr = star_id === null || star_id === undefined ? "__NONE__" : String(star_id);
    let attr_row = {};
    for (const row of Object.values(attr_rows)) {
        if (String(_fieldD(row, ["ID", "Id", "id"], "")) === starIdStr) {
            attr_row = row;
            break;
        }
    }
    const bonus_hp = _int(_fieldD(attr_row, ["curHPADDTotal"], 0));
    const bonus_ap = _int(_fieldD(attr_row, ["curAPADDTotal"], 0));
    const bonus_df = _int(_fieldD(attr_row, ["curDEFADDTotal"], 0));

    const feat_rows = conn.execute(
        "SELECT feature, data_json FROM player_feature_state WHERE player_id = ? AND feature IN ('mate_slots', 'glory', 'pet', 'reborn', 'slot_gems', 'v600_warfare', 'warfarespirit')",
        [player_id]
    ).fetchall();
    const feat_map = {};
    for (const fr of feat_rows) {
        const featureName = fr.feature !== undefined ? fr.feature : fr[0];
        const dataJson = fr.data_json !== undefined ? fr.data_json : fr[1];
        try {
            feat_map[featureName] = dataJson ? JSON.parse(dataJson) : {};
        } catch {
            feat_map[featureName] = {};
        }
    }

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
    const wf_slot_spirits = _isPlainObject(wf_state.SlotSpirits) ? wf_state.SlotSpirits : {};
    const ws_state = _isPlainObject(feat_map.warfarespirit) ? feat_map.warfarespirit : {};
    const ws_by_id = {};
    for (const sp of Array.isArray(ws_state.Items) ? ws_state.Items : []) {
        if (_isPlainObject(sp) && sp.Id !== undefined && sp.Id !== null) {
            ws_by_id[String(sp.Id)] = sp;
        }
    }

    const hero_rows = conn.execute(
        "SELECT id, hero_model_id, lv, step FROM player_heroes WHERE player_id = ?",
        [player_id]
    ).fetchall();
    const heroes = {};
    for (const row of hero_rows) {
        const hid_str = String(row.id !== undefined ? row.id : row[0]);
        const hmid_val = row.hero_model_id !== undefined ? row.hero_model_id : row[1];
        const hm_cfg = _getModel(hero_models, _int(hmid_val));
        const base_rb_id = (_int(_fieldD(hm_cfg, ["rebornClassID"], 0), 0) || 13) * 1000;
        const rh = _isPlainObject(reborn_heroes[hid_str]) ? reborn_heroes[hid_str] : {};
        const raw_rb_id = _int(rh.RebornId, 0);
        const eff_rb_id = raw_rb_id >= 1000 ? raw_rb_id : base_rb_id;
        const rb_model = _getModel(reborn_lv_models, eff_rb_id);
        const hObj = {
            id: row.id !== undefined ? row.id : row[0],
            hero_model_id: hmid_val,
            lv: row.lv !== undefined ? row.lv : row[2],
            step: row.step !== undefined ? row.step : row[3],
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
    const mate_data = feat_map.mate_slots ?? {};
    if (_isPlainObject(mate_data)) {
        for (const mv of Object.values(mate_data)) {
            if (!_isPlainObject(mv)) continue;
            const mh_id = String(_orFallback(mv.HeroId, ""));
            const mh = heroes[mh_id];
            if (mh) {
                active_hero_models.add(_int(mh.hero_model_id));
                mate_step_sum += Math.max(0, _int(mh.step));
            } else if (_int(mv.HeroModelId) > 0) {
                active_hero_models.add(_int(mv.HeroModelId));
            }
        }
    }

    let cheer_hp = 0, cheer_ap = 0, cheer_df = 0;
    if (mate_step_sum > 0 && Array.isArray(cheer_rows) && cheer_rows.length > 0) {
        const cheer_by_id = {};
        let max_cheer_id = 0;
        let hasCheer = false;
        for (const r of cheer_rows) {
            if (_isPlainObject(r)) {
                const cid = _int(r.ID);
                cheer_by_id[cid] = r;
                if (!hasCheer || cid > max_cheer_id) {
                    max_cheer_id = cid;
                    hasCheer = true;
                }
            }
        }
        const c_row = cheer_by_id[Math.min(mate_step_sum, max_cheer_id)] ?? {};
        cheer_hp = _int(c_row.HPADD);
        cheer_ap = _int(c_row.APADD);
        cheer_df = _int(c_row.DEFADD);
    }

    let glory_hp = 0, glory_ap = 0, glory_df = 0;
    const glory_data = feat_map.glory ?? {};
    if (_isPlainObject(glory_data)) {
        const addAttrList = Array.isArray(glory_data.AddAttrInfo) ? glory_data.AddAttrInfo : [];
        for (const gitem of addAttrList) {
            if (!_isPlainObject(gitem)) continue;
            const eid = _int(gitem.AddAttrEnumId);
            const val = _int(gitem.AddValue);
            if (eid === 431) glory_ap += val;
            else if (eid === 432) glory_hp += val;
            else if (eid === 433) glory_df += val;
        }
    }

    const _new_attr_bag = () => ({
        hp: 0.0, ap: 0.0, df: 0.0, fsp: 0.0, rp: 0.0,
        hit: 0.0, dod: 0.0, cri: 0.0, ten: 0.0,
        blo: 0.0, bog: 0.0, crid: 0.0, tend: 0.0,
        hpr: 0.0, apr: 0.0, defr: 0.0,
        damadd: 0.0, damcut: 0.0, damaddr: 0.0, damcutr: 0.0,
        pvpdamaddr: 0.0, pvpdamcutr: 0.0,
        hp_add: 0.0, ap_add: 0.0, df_add: 0.0,
        hp_hero_r: 0.0, ap_hero_r: 0.0, df_hero_r: 0.0,
    });

    // Team Reborn Master (Chuyển Sinh Đại Sư — mirrors NetworkResData:computeDashiInfo)
    let reborn_dashi_lv = null;
    let deployed_slot_count = 0;
    for (const slot_row of slot_rows) {
        const hero = heroes[String(_orFallback(slot_row.hero_id, ""))];
        if (hero) {
            deployed_slot_count++;
            const rnum = _int(hero.reborn_num, 0);
            if (reborn_dashi_lv === null || rnum < reborn_dashi_lv) {
                reborn_dashi_lv = rnum;
            }
        } else {
            reborn_dashi_lv = 0;
        }
    }
    if (deployed_slot_count < 6 || reborn_dashi_lv === null) {
        reborn_dashi_lv = 0;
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

    const team_tal_attrs = _new_attr_bag();
    for (const slot_row of slot_rows) {
        const hero = heroes[String(_orFallback(slot_row.hero_id, ""))];
        if (!hero) continue;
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
    }

    let total_fap = 0;
    const slot_props_map = {};

    for (const slot_row of slot_rows) {
        const slot = { ...slot_row };
        const hero = heroes[String(_orFallback(slot.hero_id, ""))];
        if (!hero) continue;

        const hmid = _int(hero.hero_model_id);
        const lv = _int(hero.lv, 1);
        const step = _int(hero.step);
        const [hero_hp, hero_ap, hero_df, fspInit] = compute_hero_base_stats(hmid, lv, step, hero_models);
        let fsp = fspInit;

        let hm = _getModel(hero_models, hmid);
        hm = _isPlainObject(hm) ? hm : {};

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

        let base_hp = Number(hero_hp) + attrs.hp;
        let base_ap = Number(hero_ap) + attrs.ap;
        let base_df = Number(hero_df) + attrs.df;
        fsp += Math.trunc(attrs.fsp);
        let rp = _int(_fieldD(hm, ["RP"], 50)) + Math.trunc(attrs.rp);
        let hit = _int(_fieldD(hm, ["HIT"], 10000)) + Math.trunc(attrs.hit);
        let dod = _int(_fieldD(hm, ["DOD"], 0)) + Math.trunc(attrs.dod);
        let cri = _int(_fieldD(hm, ["CRI"], 0)) + Math.trunc(attrs.cri);
        let ten = _int(_fieldD(hm, ["TEN"], 0)) + Math.trunc(attrs.ten);
        let blo = _int(_fieldD(hm, ["BLO"], 0)) + Math.trunc(attrs.blo);
        let bog = _int(_fieldD(hm, ["BOG"], 0)) + Math.trunc(attrs.bog);
        let crid = _int(_fieldD(hm, ["CRID"], 0)) + Math.trunc(attrs.crid);
        let tend = _int(_fieldD(hm, ["TEND"], 0)) + Math.trunc(attrs.tend);
        let damadd = Math.trunc(attrs.damadd);
        let damcut = Math.trunc(attrs.damcut);
        let damaddr = Math.trunc(attrs.damaddr);
        let damcutr = Math.trunc(attrs.damcutr);
        let pvpdamaddr = Math.trunc(attrs.pvpdamaddr);
        let pvpdamcutr = Math.trunc(attrs.pvpdamcutr);

        let hpr_bp = attrs.hpr;
        let apr_bp = attrs.apr;
        let defr_bp = attrs.defr;
        let hp_hero_r = attrs.hp_hero_r;
        let ap_hero_r = attrs.ap_hero_r;
        let df_hero_r = attrs.df_hero_r;
        let add_hp = bonus_hp + cheer_hp + glory_hp + Math.trunc(attrs.hp_add);
        let add_ap = bonus_ap + cheer_ap + glory_ap + Math.trunc(attrs.ap_add);
        let add_df = bonus_df + cheer_df + glory_df + Math.trunc(attrs.df_add);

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
                let best_act_lv = 0;
                let best_act_val = 0;
                for (const arow of Object.values(treasure_lv_active_rows)) {
                    if (!_isPlainObject(arow)) continue;
                    if (_int(arow.typeID) === t_type_id && _int(arow.valueLv) === t_val_lv) {
                        const rlv = _int(arow.Lv);
                        if (rlv <= tlv && rlv > best_act_lv) {
                            best_act_lv = rlv;
                            best_act_val = _int(arow.totalAttrUpVal);
                        }
                    }
                }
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

        const base_hp_i = Math.trunc(base_hp);
        const base_ap_i = Math.trunc(base_ap);
        const base_df_i = Math.trunc(base_df);
        const hp = Math.trunc(base_hp_i * (1.0 + hpr_bp / 10000.0)) + add_hp + Math.trunc(hero_hp * hp_hero_r / 10000.0);
        const ap = Math.trunc(base_ap_i * (1.0 + apr_bp / 10000.0)) + add_ap + Math.trunc(hero_ap * ap_hero_r / 10000.0);
        const df = Math.trunc(base_df_i * (1.0 + defr_bp / 10000.0)) + add_df + Math.trunc(hero_df * df_hero_r / 10000.0);

        // Exact original FAP formula verified against PetoutTargetAttribute.json (0.0 error)
        const slot_fap = Math.max(1, Math.trunc(hp + ap * 10 + df * 10));
        total_fap += slot_fap;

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
        };
        conn.execute(
            "UPDATE player_slots SET fsp = ?, hp = ?, ap = ?, def = ?, fap = ? "
            + "WHERE player_id = ? AND slot_id = ?",
            [fsp, hp, ap, df, slot_fap, player_id, slot.slot_id]
        );
    }

    slot_props_map._v = SLOT_PROPS_SCHEMA_VERSION;
    conn.execute(
        "INSERT OR REPLACE INTO player_feature_state (player_id, feature, data_json) VALUES (?, 'slot_props', ?)",
        [player_id, JSON.stringify(slot_props_map)]
    );
    conn.execute(
        "UPDATE players SET fap = ? WHERE player_id = ?",
        [total_fap, player_id]
    );
    return [build_slot_info_fn(conn, player_id), total_fap];
}

export function resolve_battle_node_rewards(node_id, is_first_clear) {
    const nid = _int(node_id, 1111);
    const chId = Math.floor(nid / 100);
    const ord = nid % 100;
    const isInfinite = chId >= 81 && ord >= 11 && ord <= 20;
    const rewardNodeId = isInfinite ? (71 + ((chId - 81) % 10)) * 100 + ord : nid;
    const node_row = _rows("BattleNodeModel.json")[String(rewardNodeId)] ?? {};
    const sysCfg = admin_engine.getCachedSystemConfig();
    const goldMult = Math.max(0.25, Math.min(10.0, Number(sysCfg?.storyGoldMult) || 1.0));
    const expMult = Math.max(0.25, Math.min(10.0, Number(sysCfg?.storyExpMult) || 1.0));
    const infScale = isInfinite ? (1 + Math.min(5.0, (chId - 80) * 0.03)) : 1.0;
    const gained_gold = Math.trunc(_int(_fieldD(node_row, ["dropGold"], 80), 80) * infScale * goldMult);
    const gained_hexp = Math.trunc(_int(_fieldD(node_row, ["dropHeroExp"], 50), 50) * infScale * expMult);
    const reward = {};
    for (const row of _rows_for_node("BattleNodeDropRelation.json", rewardNodeId)) {
        const drop_odds = _int(_fieldD(row, ["dropOdds"], 0));
        if (drop_odds === 0) {
            if (!is_first_clear) continue;
        } else if (drop_odds > 0) {
            const roll = Math.floor(Math.random() * 10000) + 1;
            if (roll > Math.max(2500, drop_odds)) continue;
        } else {
            continue;
        }
        const resource = parse_resource_str(
            `${_int(row.typeID)},${_int(row.modelID)},${_int(row.num)}`
        );
        merge_reward_dict(reward, resource);
    }
    return [gained_gold, gained_hexp, reward];
}

export function get_unlocked_road_boxes_for_node(ch_id, node_id) {
    const chInt = _int(ch_id, 11);
    const targetNodeId = _int(node_id);
    const road_rows = _rows("BattleRoadBoxRelation.json");
    if (chInt >= 81) {
        const tplChId = 31 + ((chInt - 81) % 50);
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
    if (bid >= 811) {
        const chId = Math.floor(bid / 10);
        const slot = Math.max(1, Math.min(3, bid % 10));
        lookupId = (71 + ((chId - 81) % 10)) * 10 + slot;
        infMult = 1.0 + Math.min(3.0, (chId - 80) * 0.02);
    }
    const row = _rows(filename)[String(lookupId)] ?? {};
    const output = _fieldD(row, ["outputResource", "OutputResource"], "");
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
            PlayerAttr: reward.PlayerAttr.map((p) => ({
                ...p,
                Num: Math.max(1, Math.trunc((Number(p.Num) || 0) * infMult)),
            })),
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
    const pLvInt = _int(player_lv);
    let exp_row = {};
    for (const row of exp_values) {
        if (_isPlainObject(row) && _int(_fieldD(row, ["playerLV", "playerLv", "PlayerLV"], -1)) === pLvInt) {
            exp_row = row;
            break;
        }
    }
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
        const resource = parse_resource_str(
            _fieldD(chest, ["resourceList", "ResourceList"], "")
        );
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

export const BOY_PROTAGONIST_MODEL_IDS = [12010001, 12010009, 12010007, 12010002, 12010003];
export const GIRL_PROTAGONIST_MODEL_IDS = [12010004, 12010010, 12010008, 12010005, 12010006];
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
    return get_attrtree_rows()[_int(star_id)] ?? {};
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
