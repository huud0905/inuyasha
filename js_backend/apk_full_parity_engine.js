import { _load_items, parse_resource_str, merge_reward_dict } from "./apk_config_engine.js";
import { ELITE_FIGHT_KC, ELITE_VIRTUAL_FIRST_KC, ELITE_VIRTUAL_FIRST_KC_BEFORE_2027, eliteFirstKc, kc2027On, setKc } from "./kc_2027.js";
import { stagePower } from "./bdd_rules.js";

const _CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const _CN_ENEMY_NAME_MAP = {
    "限时Boss1": "Boss Hạn Giờ 1",
    "限时Boss2": "Boss Hạn Giờ 2",
    "限时Boss3": "Boss Hạn Giờ 3",
    "限时Boss4": "Boss Hạn Giờ 4",
    "限时Boss5": "Boss Hạn Giờ 5",
    "限时Boss6": "Boss Hạn Giờ 6",
    "姬玄变身": "Yêu Vương Biến Thân",
    "万妖之王*A": "Vạn Yêu Chi Vương A",
    "万妖之王*B": "Vạn Yêu Chi Vương B",
    "万妖之王*C": "Vạn Yêu Chi Vương C",
    "妖·龙骨精": "Yêu · Long Cốt Tinh",
    "妖·桔梗": "Yêu · Kikyo",
    "妖·杀生丸": "Yêu · Sesshomaru",
};

export const NM_BASE_LAST_CH = 75;
export const NM_MAX_CH = 100010;
export const EL_BASE_LAST = 46;
export const EL_MAX = 100046;

const PROTAGONIST_MODELS = new Set([12010001, 12010002, 12010003, 12010004, 12010005, 12010006, 12010007, 12010008, 12010009, 12010010, 12010018, 12010019]);
const _FALLBACK_ENEMY_IDS = [12012005, 12012020, 12012029, 12011022, 12012043, 12013051];
const _EXCLUDED_ENEMY_MODELS = new Set([...Array.from({length: 17}, (_, i) => 12010001 + i), 12015019, 12015020, 12015021]);

const _INDEX_CACHE = new Map();

function _int(value, defaultVal = 0) {
    if (value === null || value === undefined) return defaultVal;
    if (typeof value === "boolean") return value ? 1 : 0;
    const n = Number(value);
    if (Number.isFinite(n)) return Math.trunc(n);
    try {
        return Math.trunc(Number(String(value).trim()));
    } catch {
        return defaultVal;
    }
}

function _items(filename) {
    if (!_INDEX_CACHE.has(filename)) {
        try {
            _INDEX_CACHE.set(filename, _load_items(filename));
        } catch {
            _INDEX_CACHE.set(filename, []);
        }
    }
    return _INDEX_CACHE.get(filename);
}

function _dict_rows(filename) {
    const rows = _items(filename);
    return (rows && typeof rows === "object" && !Array.isArray(rows)) ? rows : {};
}

function _list_rows(filename) {
    const rows = _items(filename);
    let arr = [];
    if (Array.isArray(rows)) arr = rows;
    else if (rows && typeof rows === "object") arr = Object.values(rows);
    return arr.filter(r => r && typeof r === "object");
}

function _indexed_rows(filename, id_keys = ["ID", "id", "Id"]) {
    const cache_key = `indexed::${filename}::${id_keys.join(",")}`;
    if (_INDEX_CACHE.has(cache_key)) return _INDEX_CACHE.get(cache_key);
    const rows = _items(filename);
    const result = {};
    if (rows && typeof rows === "object") {
        if (Array.isArray(rows)) {
            for (const row of rows) {
                if (!row || typeof row !== "object") continue;
                let key = null;
                for (const name of id_keys) {
                    if (row[name] !== undefined && row[name] !== null) {
                        key = row[name];
                        break;
                    }
                }
                if (key !== null) result[String(key)] = row;
            }
        } else {
            for (const [key, row] of Object.entries(rows)) {
                if (row && typeof row === "object") result[String(key)] = row;
            }
        }
    }
    _INDEX_CACHE.set(cache_key, result);
    return result;
}

function _field(row, ...names) {
    if (!row || typeof row !== "object") return undefined;
    for (const name of names) {
        if (Object.prototype.hasOwnProperty.call(row, name)) return row[name];
    }
    return undefined;
}

function _parse_res_full(res_str) {
    const result = {
        PlayerAttr: [],
        Hero: [],
        Equip: [],
        Treasure: [],
        Goods: [],
        RebornGoods: [],
    };
    if (!res_str) return result;
    const parts = String(res_str).replace(/\|\|/g, "|").split("|");
    for (const part of parts) {
        const fields = part.split(",").map(f => f.trim());
        if (fields.length < 3) continue;
        let rtype = _int(fields[0], -1);
        const model_id = _int(fields[1]);
        const amount = _int(fields[2]);
        if (1101 <= rtype && rtype <= 1199) {
            result.PlayerAttr.push({ ResourceTypeSub: rtype, Num: amount });
        } else if (rtype === 1201) {
            result.Hero.push({
                ResourceTypeSub: rtype,
                HeroModelId: model_id,
                ModelId: model_id,
                Num: amount,
                Count: amount,
            });
        } else if (1301 <= rtype && rtype <= 1304) {
            result.Equip.push({
                ResourceTypeSub: rtype,
                EquipModelId: model_id,
                ModelId: model_id,
                Num: amount,
                Count: amount,
            });
        } else if (rtype === 1401 || rtype === 1402) {
            result.Treasure.push({
                ResourceTypeSub: rtype,
                TreasureModelId: model_id,
                ModelId: model_id,
                Num: amount,
                Count: amount,
            });
        } else if (rtype === 2701 || (model_id >= 27010000 && model_id < 27020000)) {
            result.RebornGoods.push({
                ResourceTypeSub: 2701,
                RebornGoodsModelId: model_id,
                ModelId: model_id,
                Num: amount,
                Count: amount,
            });
        } else if (1500 <= rtype && rtype <= 1699) {
            result.Goods.push({
                ResourceTypeSub: rtype,
                GoodsModelId: model_id,
                ModelId: model_id,
                Num: amount,
                Count: amount,
            });
        }
    }
    return result;
}

function _flat_list_from_parsed(parsed) {
    const result = [];
    if (!parsed || typeof parsed !== "object") return result;
    for (const entry of parsed.PlayerAttr || []) {
        if (entry && typeof entry === "object") {
            result.push({ ResourceTypeSub: entry.ResourceTypeSub, Num: entry.Num ?? 0 });
        }
    }
    for (const entry of parsed.Goods || []) {
        if (entry && typeof entry === "object") {
            const num = entry.Num ?? 0;
            result.push({
                ResourceTypeSub: entry.ResourceTypeSub ?? 1605,
                GoodsModelId: entry.GoodsModelId ?? entry.ModelId ?? 0,
                ModelId: entry.ModelId ?? entry.GoodsModelId ?? 0,
                Num: num,
                Count: num,
            });
        }
    }
    for (const entry of parsed.RebornGoods || []) {
        if (entry && typeof entry === "object") {
            const num = entry.Num ?? 0;
            const modelId = entry.ModelId ?? entry.RebornGoodsModelId ?? 0;
            result.push({
                ResourceTypeSub: entry.ResourceTypeSub ?? 2701,
                RebornGoodsModelId: modelId,
                ModelId: modelId,
                Num: num,
                Count: num,
            });
        }
    }
    for (const [kind, model_key] of [["Equip", "EquipModelId"], ["Treasure", "TreasureModelId"], ["Hero", "HeroModelId"]]) {
        for (const entry of parsed[kind] || []) {
            if (entry && typeof entry === "object") {
                // Bổ sung ResourceTypeSub, ModelId, Num và Count để không bị gom nhầm thành PlayerAttr
                const primaryModelId = entry[model_key] ?? entry.ModelId ?? 0;
                const modelId = entry.ModelId ?? entry[model_key] ?? 0;
                const num = entry.Num ?? entry.Count ?? 1;
                const item = {
                    ResourceTypeSub: entry.ResourceTypeSub ?? Math.floor(_int(primaryModelId) / 10000),
                    [model_key]: primaryModelId,
                    ModelId: modelId,
                    Num: num,
                    Count: num,
                };
                result.push(item);
            }
        }
    }
    return result;
}

function _resource_group_to_flat(parsed_dict) {
    return _flat_list_from_parsed(parsed_dict);
}

function _resource_or_empty(value) {
    return value ? _parse_res_full(value) : {};
}

function _resource_from_row(row, key) {
    return _resource_or_empty(_field(row, key, key[0].toUpperCase() + key.slice(1), ""));
}

function _hero_models(hero_models = null) {
    if (hero_models && typeof hero_models === "object" && Object.keys(hero_models).length > 0) return hero_models;
    return _indexed_rows("HeroModel.json");
}

function _model_for(models, model_id) {
    if (!models || typeof models !== "object") return {};
    return models[model_id] ?? models[String(model_id)] ?? {};
}

function _non_protagonist_pool(hero_models) {
    const models = hero_models;
    if (models && typeof models === "object" && Object.keys(models).length > 0) {
        const result = [];
        for (const [key, value] of Object.entries(models)) {
            const mid = _int(key, -1);
            if (mid < 0 || PROTAGONIST_MODELS.has(mid) || _EXCLUDED_ENEMY_MODELS.has(mid) || !value || typeof value !== "object") continue;
            if (_int(value.specialType, 0) === 255) continue;
            const raw_name = String(value.name ?? "");
            if (_CJK_RE.test(raw_name) || raw_name.includes("限时") || raw_name.includes("主角")) continue;
            result.push(mid);
        }
        if (result.length > 0) return [...new Set(result)].sort((a, b) => a - b);
    }
    return [..._FALLBACK_ENEMY_IDS];
}

function _pool_by_quality(hero_models, minimum_quality = 5) {
    const models = hero_models;
    const pool = _non_protagonist_pool(models);
    return pool.filter(mid => _int(_model_for(models, mid).quality, 0) >= minimum_quality);
}

function _deterministic_pick(pool, stage_id, fallback = null) {
    const values = [...new Set(pool.map(v => _int(v, -1)).filter(v => v >= 0))].sort((a, b) => a - b);
    const use = values.length > 0 ? values : (fallback && fallback.length > 0 ? fallback : _FALLBACK_ENEMY_IDS);
    if (use.length === 0) return 12012005;
    return use[Math.abs(_int(stage_id)) % use.length];
}

let _nm_ch_node_ids_cache = null;
function _get_nm_ch_node_ids_cache() {
    if (!_nm_ch_node_ids_cache) {
        _nm_ch_node_ids_cache = new Map();
        const rows = _indexed_rows("NightmareNodeModel.json");
        for (const r of Object.values(rows)) {
            const cid = _int(r.chapterModelID);
            const nid = _int(r.ID ?? r.id);
            if (cid > 0 && nid > 0) {
                if (!_nm_ch_node_ids_cache.has(cid)) _nm_ch_node_ids_cache.set(cid, []);
                _nm_ch_node_ids_cache.get(cid).push(nid);
            }
        }
        for (const list of _nm_ch_node_ids_cache.values()) {
            list.sort((a, b) => a - b);
        }
    }
    return _nm_ch_node_ids_cache;
}

function _scale_resource_str(resStr, scale) {
    if (!resStr) return "";
    const parts = String(resStr).split("||");
    const scaledParts = parts.filter(part => {
        const tokens = part.split(",");
        if (tokens.length >= 3) {
            return tokens[0].trim() !== "1111";
        }
        return true;
    }).map(part => {
        const tokens = part.split(",");
        if (tokens.length >= 3) {
            const num = _int(tokens[2]);
            const scaledNum = Math.min(9e15, Math.floor(num * scale));
            tokens[2] = String(scaledNum);
            return tokens.join(",");
        }
        return part;
    });
    return scaledParts.join("||");
}

export function nmChapterRow(chId) {
    const cid = _int(chId);
    const real = _indexed_rows("NightmareChapterModel.json")[String(cid)];
    if (real && typeof real === "object") return real;
    if (cid >= 76 && cid <= NM_MAX_CH) {
        const layoutTpl = 11 + ((cid - 76) % 65);
        const layoutRow = _indexed_rows("NightmareChapterModel.json")[String(layoutTpl)] ?? {};
        return {
            ID: cid,
            name: "Chương " + (cid - 10),
            bgPic: layoutRow.bgPic ?? "",
            pic: layoutRow.pic ?? "",
            namePic: layoutRow.namePic ?? "",
            needLV: 80,
            starCount: 60,
            boxNum: 3,
            boxAID: cid * 10 + 1, boxANeedStar: 20,
            boxBID: cid * 10 + 2, boxBNeedStar: 40,
            boxCID: cid * 10 + 3, boxCNeedStar: 60,
        };
    }
    return {};
}

export function nmNodeIdsForChapter(chId) {
    const cid = _int(chId);
    if (cid <= 75) {
        const cache = _get_nm_ch_node_ids_cache();
        return cache.get(cid) ? [...cache.get(cid)] : [];
    }
    if (cid >= 76 && cid <= NM_MAX_CH) {
        const res = [];
        for (let ord = 11; ord <= 20; ord++) {
            res.push(cid * 100 + ord);
        }
        return res;
    }
    return [];
}

export function nmNodeRow(id) {
    const nid = _int(id);
    const real = _indexed_rows("NightmareNodeModel.json")[String(nid)];
    if (real && typeof real === "object") return real;
    const chId = Math.floor(nid / 100);
    const ord = nid % 100;
    if (chId >= 76 && chId <= NM_MAX_CH && ord >= 11 && ord <= 20) {
        const k = chId - 75;
        const scale = 1 + Math.min(50, k * 0.02);
        const layoutTpl = 11 + ((chId - 76) % 65);
        const rewardTpl = 66 + ((chId - 76) % 10);
        const layoutNode = _indexed_rows("NightmareNodeModel.json")[String(layoutTpl * 100 + ord)]
            ?? _indexed_rows("NightmareNodeModel.json")[String(7500 + ord)] ?? {};
        const rewardNode = _indexed_rows("NightmareNodeModel.json")[String(rewardTpl * 100 + ord)] ?? {};
        const dropGold = Math.floor(_int(rewardNode.dropGold) * scale);
        const dropHeroExp = Math.floor(_int(rewardNode.dropHeroExp) * scale);
        return Object.assign({}, layoutNode, {
            ID: nid,
            chapterModelID: chId,
            name: (chId - 10) + "-" + (ord - 10),
            dropGold: dropGold,
            dropHeroExp: dropHeroExp,
        });
    }
    return {};
}

export function nmBoxRow(boxId) {
    const bid = _int(boxId);
    const real = _indexed_rows("NightmareChapterBoxRelation.json")[String(bid)];
    if (real && typeof real === "object") return real;
    const chId = Math.floor(bid / 10);
    const slot = bid % 10;
    if (chId >= 76 && chId <= NM_MAX_CH && slot >= 1 && slot <= 3) {
        const k = chId - 75;
        const scale = 1 + Math.min(50, k * 0.02);
        const rewardTpl = 66 + ((chId - 76) % 10);
        const tplBoxId = rewardTpl * 10 + slot;
        const tplRow = _indexed_rows("NightmareChapterBoxRelation.json")[String(tplBoxId)] ?? {};
        return Object.assign({}, tplRow, {
            ID: bid,
            outputResource: _scale_resource_str(tplRow.outputResource ?? "", scale),
        });
    }
    return {};
}

export function nmDropRows(nodeId) {
    const nid = _int(nodeId);
    if (nid <= 7520) {
        return _weighted_drop_rows("NightmareNodeDropModel.json", nid);
    }
    const chId = Math.floor(nid / 100);
    const ord = nid % 100;
    if (chId >= 76 && chId <= NM_MAX_CH && ord >= 11 && ord <= 20) {
        const k = chId - 75;
        const scale = 1 + Math.min(50, k * 0.02);
        const rewardTpl = 66 + ((chId - 76) % 10);
        const tplNodeId = rewardTpl * 100 + ord;
        const tplDrops = _weighted_drop_rows("NightmareNodeDropModel.json", tplNodeId);
        return tplDrops.map(d => {
            const num = _int(d.num ?? d.Num);
            const scaledNum = Math.max(1, Math.min(9e15, Math.floor(num * scale)));
            return Object.assign({}, d, {
                nodeModelID: nid,
                num: scaledNum,
                Num: scaledNum,
            });
        });
    }
    return [];
}

export function elNodeRow(id) {
    const nid = _int(id);
    const real = _indexed_rows("ElitebattleNodeModel.json")[String(nid)];
    if (real && typeof real === "object") {
        if (kc2027On()) {
            return Object.assign({}, real, { firstReward: setKc(real.firstReward, eliteFirstKc(real.firstReward)) });
        }
        return real;
    }
    if (nid >= 47 && nid <= EL_MAX) {
        const k = nid - 46;
        const scale = 1 + Math.min(50, k * 0.03);
        const tplElite = 11 + ((nid - 47) % 36);
        const tplRow = _indexed_rows("ElitebattleNodeModel.json")[String(tplElite)] ?? {};
        const row46 = _indexed_rows("ElitebattleNodeModel.json")["46"] ?? {};
        const dropGold = Math.floor(_int(row46.dropGold) * scale);
        const dropHeroExp = Math.floor(_int(row46.dropHeroExp) * scale);
        let firstReward = _scale_resource_str(row46.firstReward ?? "", scale);
        const firstKc = kc2027On() ? ELITE_VIRTUAL_FIRST_KC : ELITE_VIRTUAL_FIRST_KC_BEFORE_2027;
        firstReward = `1111,0,${firstKc}||` + firstReward;
        const needBattleNodeModelID = (nid + 19) * 100 + 20;
        const proposeFAP = (120000 * Math.pow(1.03, Math.min(k, 400))).toFixed(0) + "K";
        return Object.assign({}, tplRow, {
            ID: nid,
            name: "Chương " + (nid - 10),
            pic: tplRow.pic ?? "",
            needLV: 11,
            dropGold: dropGold,
            dropHeroExp: dropHeroExp,
            firstReward: firstReward,
            needBattleNodeModelID: needBattleNodeModelID,
            proposeFAP: proposeFAP,
        });
    }
    return {};
}

export function elDropRows(nodeId) {
    const nid = _int(nodeId);
    if (nid <= 46) {
        const rows = _weighted_drop_rows("ElitebattleNodeDropRelation.json", nid);
        if (kc2027On()) {
            return rows.map(r => {
                if (_int(r.typeID) === 1111) {
                    return Object.assign({}, r, { num: ELITE_FIGHT_KC, Num: ELITE_FIGHT_KC });
                }
                return r;
            });
        }
        return rows;
    }
    if (nid >= 47 && nid <= EL_MAX) {
        const k = nid - 46;
        const scale = 1 + Math.min(50, k * 0.03);
        const row46Drops = _weighted_drop_rows("ElitebattleNodeDropRelation.json", 46);
        return row46Drops.filter(d => _int(d.typeID) !== 1111).map(d => {
            const num = _int(d.num ?? d.Num);
            const scaledNum = Math.max(1, Math.min(9e15, Math.floor(num * scale)));
            return Object.assign({}, d, {
                nodeModelID: nid,
                num: scaledNum,
                Num: scaledNum,
            });
        });
    }
    return [];
}

export function elMaxNodeId() {
    return EL_MAX;
}

function _node_row(filename, stage_id) {
    const sid = _int(stage_id);
    if (filename === "NightmareNodeModel.json") return nmNodeRow(sid);
    if (filename === "NightmareChapterModel.json") return nmChapterRow(sid);
    if (filename === "ElitebattleNodeModel.json") return elNodeRow(sid);
    const rows = _indexed_rows(filename);
    const direct = rows[String(sid)];
    if (direct && typeof direct === "object") return direct;
    const keys = Object.keys(rows).sort((a, b) => _int(a, 0) - _int(b, 0) || a.localeCompare(b));
    if (sid >= 1 && sid <= keys.length) return rows[keys[sid - 1]] ?? {};
    return {};
}

function _valid_enemy_pic(pic, hero_models) {
    const mid = _int(pic, -1);
    if (mid < 0 || PROTAGONIST_MODELS.has(mid)) return 0;
    return _model_for(hero_models, mid) ? mid : 0;
}

export function sanitize_npc_name(name, model_id = 0) {
    const raw = String(name ?? "").trim();
    if (!raw) return "";
    if (_CN_ENEMY_NAME_MAP[raw]) return _CN_ENEMY_NAME_MAP[raw];
    if (raw.includes("主角")) return "Nhân Vật Chính";
    const m_boss = raw.match(/^限时\s*Boss\s*(\d+)$/i);
    if (m_boss) return `Boss Hạn Giờ ${m_boss[1]}`;
    if (_CJK_RE.test(raw)) {
        const cleaned = raw.replace(_CJK_RE, "").trim().replace(/^[\s·\-*_]+|[\s·\-*_]+$/g, "");
        return cleaned || (model_id ? `Yêu Quái ${model_id}` : "Yêu Quái");
    }
    return raw;
}

export function flat_list_to_grant_groups(flat) {
    const grouped = {};
    for (const entry of flat || []) {
        if (!entry || typeof entry !== "object") continue;
        let kind = null;
        if ("RebornGoodsModelId" in entry || entry.ResourceTypeSub === 2701) {
            kind = "RebornGoods";
        } else if ("ResourceTypeSub" in entry && !("GoodsModelId" in entry) && !("EquipModelId" in entry) && !("TreasureModelId" in entry) && !("HeroModelId" in entry)) {
            kind = "PlayerAttr";
        } else if ("GoodsModelId" in entry) {
            kind = "Goods";
        } else if ("EquipModelId" in entry) {
            kind = "Equip";
        } else if ("TreasureModelId" in entry) {
            kind = "Treasure";
        } else if ("HeroModelId" in entry) {
            kind = "Hero";
        } else continue;
        if (!grouped[kind]) grouped[kind] = [];
        grouped[kind].push({ ...entry });
    }
    return Object.keys(grouped).length > 0 ? [grouped] : [];
}

const _HERO_BOND_LIST_CACHE = new Map();

function _get_hero_bond_defs(hero_model_id) {
    const key = _int(hero_model_id);
    if (_HERO_BOND_LIST_CACHE.has(key)) return _HERO_BOND_LIST_CACHE.get(key);
    const relation_map = _dict_rows("HeroPrRelation.json");
    const relation = relation_map[String(key)] ?? [];
    const pr_models = _indexed_rows("PrModel.json");
    const defs = [];
    for (const entry of Array.isArray(relation) ? relation : Object.values(relation)) {
        if (!entry || typeof entry !== "object") continue;
        const bond_id = _int(entry.PRModelId, -1);
        const model = pr_models[String(bond_id)];
        if (!model || typeof model !== "object" || Object.keys(model).length === 0) continue;
        const tokens = [];
        for (const token of String(model.member ?? "").replace(/,/g, "|").split("|")) {
            const t = token.trim();
            if (/^\d+$/.test(t)) tokens.push(parseInt(t, 10));
        }
        defs.push({
            bond_id,
            type_id: _int(model.typeID),
            tokens,
            apr: _int(model.APR),
            hpr: _int(model.HPR),
            defr: _int(model.DEFR),
        });
    }
    _HERO_BOND_LIST_CACHE.set(key, defs);
    return defs;
}

export function compute_hero_bond_multipliers(
    hero_model_id,
    active_hero_models = new Set(),
    slot_equip_models = new Set(),
    slot_treasure_models = new Set(),
    hero_step = 0,
    hero_reborn = 0
) {
    const active_heroes = active_hero_models instanceof Set ? active_hero_models : new Set([...(active_hero_models || [])].map(v => _int(v, -1)));
    const equips = slot_equip_models instanceof Set ? slot_equip_models : new Set([...(slot_equip_models || [])].map(v => _int(v, -1)));
    const treasures = slot_treasure_models instanceof Set ? slot_treasure_models : new Set([...(slot_treasure_models || [])].map(v => _int(v, -1)));

    let apr = 0, hpr = 0, defr = 0;
    const active_bonds = [];
    const defs = _get_hero_bond_defs(hero_model_id);
    for (let i = 0; i < defs.length; i++) {
        const def = defs[i];
        const { bond_id, type_id, tokens } = def;
        let is_active = false;
        if (type_id === 1201) {
            is_active = tokens.length > 0 && tokens.every(t => active_heroes.has(t));
        } else if (1301 <= type_id && type_id <= 1304) {
            is_active = tokens.some(t => equips.has(t));
        } else if (type_id === 1401 || type_id === 1402) {
            is_active = tokens.some(t => treasures.has(t));
        }
        if (is_active) {
            active_bonds.push(bond_id);
            apr += def.apr;
            hpr += def.hpr;
            defr += def.defr;
        }
    }

    let flat_ap = 0, flat_hp = 0, flat_def = 0;
    const stepInt = _int(hero_step);
    if (stepInt > 0) {
        const row = (_indexed_rows("HeroStepCheer.json"))[String(stepInt)] ?? {};
        flat_ap += _int(row.APADD);
        flat_hp += _int(row.HPADD);
        flat_def += _int(row.DEFADD);
    }
    const rebornInt = _int(hero_reborn);
    if (rebornInt > 0) {
        const row = (_indexed_rows("HeroRebornCheer.json"))[String(rebornInt)] ?? {};
        flat_ap += _int(row.APADD);
        flat_hp += _int(row.HPADD);
        flat_def += _int(row.DEFADD);
    }

    return { apr, hpr, defr, flat_ap, flat_hp, flat_def, active_bonds };
}

// Enemy formation FAP = recommended CL * ratio (player CL includes skill/talent terms ~1.5x HP+10*AP+10*DEF).
const TEAMBATTLE_ENEMY_FAP_RATIO = 0.62;

export function pick_authentic_enemy_model(mode, stage_id, hero_models = null) {
    const mode_lower = String(mode ?? "").toLowerCase();
    const models = _hero_models(hero_models);
    const pool = _non_protagonist_pool(models);
    const boss_pool = _pool_by_quality(models, 10);
    const normal_pool = _pool_by_quality(models, 5).length > 0 ? _pool_by_quality(models, 5) : pool;
    const sid = _int(stage_id);

    if (mode_lower === "bdd") {
        const row = _node_row("BddNodeModel.json", _bdd_template_node_id(sid));
        const pic = _valid_enemy_pic(row.pic, models);
        return pic || _deterministic_pick(normal_pool, sid, pool);
    }
    if (mode_lower === "nightmare") {
        const row = _node_row("NightmareNodeModel.json", sid);
        const pic = _valid_enemy_pic(row.pic, models);
        if (pic) return pic;
        const chId = _int(row.chapterModelID, sid >= 1100 ? Math.floor(sid / 100) : sid);
        const chapter = _node_row("NightmareChapterModel.json", chId);
        const pic2 = _valid_enemy_pic(chapter.namePic, models);
        return pic2 || _deterministic_pick(normal_pool, sid, pool);
    }
    if (mode_lower === "elite") {
        const row = _node_row("ElitebattleNodeModel.json", sid);
        const pic = _valid_enemy_pic(row.pic, models);
        return pic || _deterministic_pick(boss_pool.length > 0 ? boss_pool : normal_pool, sid, pool);
    }
    if (mode_lower === "teambattle" || mode_lower === "ggzj") {
        const nodeRow = _node_row("TeambattleNodeModel.json", sid);
        const bossId = _int(nodeRow.heroModelID, 0);
        if (bossId > 0 && Object.keys(_model_for(models, bossId)).length > 0) return bossId;
        const rows = _list_rows("TeambattleHeroNpc.json");
        const ids = rows.map(r => _int(r.heroModelId, -1)).filter(v => v >= 0);
        const allowed = ids.filter(mid => !PROTAGONIST_MODELS.has(mid));
        return _deterministic_pick(allowed.length > 0 ? allowed : ids, sid, pool);
    }
    return _deterministic_pick(boss_pool.length > 0 ? boss_pool : normal_pool, Math.abs(sid), pool);
}

function _parse_fap_str(raw) {
    if (raw === null || raw === undefined || raw === "") return 0;
    if (typeof raw === "number") return Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
    const s = String(raw).trim().toUpperCase();
    const m = /^(\d+(?:\.\d+)?)\s*([KM]?)$/.exec(s);
    if (!m) return _int(raw, 0);
    const val = Number(m[1]);
    const mult = m[2] === "M" ? 1000000 : (m[2] === "K" ? 1000 : 1);
    return Number.isFinite(val) ? Math.max(0, Math.trunc(val * mult)) : 0;
}

function _balanced_pve_stats_for_lv(lv, mult = 1.0) {
    const L = Math.max(1, Number(lv) || 1);
    const d = L - 1;
    const scale = (1 + 0.16 * d + 0.0055 * d * d) * Math.pow(1.044, d) * Math.max(0.1, Number(mult) || 1.0);
    return {
        hp: Math.max(220, Math.trunc(320 * scale)),
        ap: Math.max(25, Math.trunc(30 * scale)),
        def: Math.max(8, Math.trunc(10 * scale)),
        fsp: Math.max(140, Math.trunc(140 + d * 12)),
    };
}

function _resolve_mode_stage_balance(mode_lower, stage_id, base_lv, propose_fap, ally_fap = 0) {
    const sid = _int(stage_id, 1);
    let lv = Math.max(1, _int(base_lv, 30));
    let targetTeamFap = _parse_fap_str(propose_fap);
    let mult = 1.0;
    let isBossStage = false;
    const safeAlly = _int(ally_fap, 0);

    if (mode_lower === "nightmare") {
        const nodeRow = nmNodeRow(sid);
        const chId = _int(nodeRow.chapterModelID, sid >= 1100 ? Math.floor(sid / 100) : sid);
        const chRow = nmChapterRow(chId);
        const chNum = Math.max(1, chId - 10);
        const needLv = Math.max(48, _int(chRow.needLV, 48));
        const nodeOrd = Math.max(0, Math.min(9, (sid % 100) - 11));
        lv = Math.min(90, Math.round(needLv + nodeOrd * 0.2));
        const baseFap = Math.min(9e15, Math.trunc(220000 * Math.pow(1.052, Math.min(chNum - 1, 400))));
        const nodeMult = 1 + nodeOrd * 0.015;
        if (chNum <= 20) {
            const ratio = 0.44 + ((chNum - 1) / 19) * 0.08; // 44% .. 52%
            const scaled = safeAlly > 0 ? Math.trunc(safeAlly * ratio) : Math.trunc(baseFap * 0.85);
            targetTeamFap = Math.max(120000, Math.min(scaled, Math.trunc(baseFap * 1.4))) * nodeMult;
        } else {
            const over = chNum - 20;
            const ratio = 0.60 + over * 0.022 + over * over * 0.00025;
            const scaled = safeAlly > 0 ? Math.trunc(safeAlly * ratio) : baseFap;
            const floorWeight = Math.min(0.85, 0.22 + (over / 18) * 0.63);
            targetTeamFap = Math.min(Math.trunc(baseFap * 1.45), Math.max(scaled, Math.trunc(baseFap * floorWeight))) * nodeMult;
        }
        targetTeamFap = Math.min(9e15, Math.trunc(targetTeamFap));
        isBossStage = _int(nodeRow.rimType, 0) > 0;
    } else if (mode_lower === "elite") {
        const row = elNodeRow(sid);
        const fapParsed = _parse_fap_str(row.proposeFAP);
        if (fapParsed > 0) targetTeamFap = Math.min(9e15, Math.trunc(fapParsed * 0.65));
        const linkedNode = _int(row.needBattleNodeModelID, 0);
        const linkedCh = linkedNode >= 1100 ? Math.floor(linkedNode / 100) : Math.max(12, sid + 1);
        const chNum = Math.max(2, linkedCh - 10);
        lv = Math.max(_int(row.needLV, 1), Math.min(90, chNum <= 20 ? Math.round(1 + (chNum - 1) * 1.55) : chNum + 11));
        isBossStage = true;
    } else if (mode_lower === "bdd") {
        const floor = sid >= 1100 ? Math.floor(sid / 100) : 11;
        const floorIdx = Math.max(0, floor - 11);
        lv = Math.min(90, 25 + floorIdx * 3);
        targetTeamFap = stagePower(sid);
        isBossStage = (sid % 10) >= 3;
    } else if (mode_lower === "teambattle" || mode_lower === "ggzj") {
        const nodeRow = mode_lower === "ggzj" ? {} : _node_row("TeambattleNodeModel.json", sid);
        const recCl = _int(nodeRow.matchPAP, 0) || Math.trunc(_int(nodeRow.proposeFAP, 0) * 0.8);
        if (recCl > 0) {
            lv = Math.max(1, Math.min(120, _int(nodeRow.needLV, 0) || lv));
            targetTeamFap = Math.min(9e15, Math.trunc(recCl * TEAMBATTLE_ENEMY_FAP_RATIO));
            isBossStage = true;
        } else {
            const stageIdx = Math.max(0, sid - 1);
            lv = Math.max(lv, Math.min(90, 28 + stageIdx * 3));
            const baseFap = Math.trunc(55000 * Math.pow(1.15, stageIdx));
            if (safeAlly > 0) {
                const ratio = 0.50 + stageIdx * 0.04;
                targetTeamFap = Math.min(Math.trunc(baseFap * 1.4), Math.max(Math.trunc(baseFap * 0.5), Math.trunc(safeAlly * ratio)));
            } else {
                targetTeamFap = baseFap;
            }
            isBossStage = true;
        }
    } else if (mode_lower === "tower" || mode_lower === "xxbz" || mode_lower === "crusade") {
        const stageIdx = Math.max(0, (sid % 100) - 1);
        lv = Math.max(20, Math.min(90, lv + Math.floor(stageIdx * 0.8)));
        mult = 0.75;
    }
    return { lv, targetTeamFap, mult, isBossStage };
}

export function build_mode_enemy_wave(
    mode,
    stage_id,
    hero_models = null,
    base_lv = 30,
    enemy_count = 6,
    is_boss = false,
    propose_fap = 0,
    enemy_hp_override = 0,
    ally_fap = 0
) {
    const models = _hero_models(hero_models);
    const pool = _non_protagonist_pool(models);
    const use_pool = pool.length > 0 ? pool : [..._FALLBACK_ENEMY_IDS];
    const mode_lower = String(mode ?? "").toLowerCase();
    // Keep 1-unit boss only when explicitly requested as a single-boss encounter (e.g. BossBattle);
    // all standard PvE stage waves use a full 6-unit enemy formation.
    const count = (is_boss && _int(enemy_count, 6) === 1)
        ? 1
        : Math.min(6, Math.max(6, _int(enemy_count, 6)));
    const lead = pick_authentic_enemy_model(mode_lower, stage_id, models);
    const distinct = [lead];

    let candidates;
    if (mode_lower === "teambattle" || mode_lower === "ggzj") {
        const rows = _list_rows("TeambattleHeroNpc.json");
        candidates = rows.map(r => _int(r.heroModelId, -1)).filter(v => v >= 0);
        const filtered = candidates.filter(mid => !PROTAGONIST_MODELS.has(mid));
        candidates = filtered.length > 0 ? filtered : candidates;
        const start = Math.abs(_int(stage_id)) % Math.max(1, candidates.length);
        candidates = [...candidates.slice(start), ...candidates.slice(0, start)];
    } else {
        candidates = [...new Set(use_pool)].sort((a, b) => a - b);
        if (candidates.includes(lead)) {
            const offset = candidates.indexOf(lead);
            candidates = [...candidates.slice(offset), ...candidates.slice(0, offset)];
        }
    }

    for (const mid of candidates) {
        if (!distinct.includes(mid) && distinct.length < count && !PROTAGONIST_MODELS.has(mid)) {
            distinct.push(mid);
        }
    }
    const fallback = [...new Set(use_pool)].filter(mid => !PROTAGONIST_MODELS.has(mid)).sort((a, b) => a - b);
    for (const mid of fallback) {
        if (distinct.length >= count) break;
        if (!distinct.includes(mid)) distinct.push(mid);
    }
    while (distinct.length < count) {
        distinct.push(distinct[distinct.length - 1] ?? _FALLBACK_ENEMY_IDS[0]);
    }

    const bossIdx = count >= 2 ? 1 : 0;
    if (bossIdx === 1 && distinct.length >= 2) {
        const tmp = distinct[0];
        distinct[0] = distinct[1];
        distinct[1] = tmp;
    }

    const bal = _resolve_mode_stage_balance(mode_lower, stage_id, base_lv, propose_fap, ally_fap);
    const lv = bal.lv;
    const step = Math.min(12, Math.floor(lv / 7));
    const baseStats = _balanced_pve_stats_for_lv(lv, bal.mult);
    const wave = [];
    for (let idx = 0; idx < Math.min(count, distinct.length); idx++) {
        const mid = distinct[idx];
        const model = _model_for(models, mid);
        const isUnitBoss = Boolean((is_boss || bal.isBossStage) && idx === bossIdx);
        let hp, ap, defense;
        if (bal.targetTeamFap > 0) {
            const unitFap = bal.targetTeamFap / Math.max(1, count);
            hp = Math.max(200, Math.trunc(unitFap * 0.58));
            ap = Math.max(18, Math.trunc((unitFap * 0.30) / 10));
            defense = Math.max(6, Math.trunc((unitFap * 0.12) / 10));
        } else {
            hp = baseStats.hp;
            ap = baseStats.ap;
            defense = baseStats.def;
        }
        const hp_m = isUnitBoss ? 1.25 : (idx < 3 ? 1.04 : 0.94);
        const ap_m = isUnitBoss ? 1.10 : (idx >= 3 ? 1.04 : 0.94);
        const def_m = isUnitBoss ? 1.10 : (idx < 3 ? 1.05 : 0.95);
        hp = Math.max(200, Math.trunc(hp * hp_m));
        ap = Math.max(18, Math.trunc(ap * ap_m));
        defense = Math.max(6, Math.trunc(defense * def_m));
        const fsp = Math.max(_int(model.initFSP, 200), baseStats.fsp);
        if (idx === bossIdx && _int(enemy_hp_override) > 0) {
            hp = Math.max(1, _int(enemy_hp_override));
        }
        wave.push({
            HIT: 10000,
            DOD: 0,
            TEN: 0,
            BLO: 0,
            BOG: 0,
            CRId: 15000,
            TEND: 0,
            DAM: 0,
            CP: 0,
            BCP: 0,
            CPR: 0,
            BCPR: 0,
            DAMADD: 0,
            DAMCUT: 0,
            DAMADDR: 0,
            DAMCUTR: 0,
            RADAMADDR: 0,
            RADAMCUTR: 0,
            RBDAMADDR: 0,
            RBDAMCUTR: 0,
            RCDAMADDR: 0,
            RCDAMCUTR: 0,
            HeroModelId: mid,
            NpcName: sanitize_npc_name(model.name, mid),
            NAId: _int(model.NAID, 1001129),
            RAId: _int(model.RAID, 1002129),
            LargePic: model.largePic || "hero_beikongzhidecunminnan",
            Quality: _int(model.quality, 10),
            RaceId: _int(model.raceID, 1),
            Lv: lv,
            HP: hp,
            MaxHP: hp,
            TotalHp: hp,
            AP: ap,
            DEF: defense,
            FSP: fsp,
            SlotId: 7 + idx,
            RP: 50,
            CRI: 500,
            BuffList: "",
            Step: step,
            RebornStep: 0,
            IsBoss: isUnitBoss,
            BodyTypeR: isUnitBoss ? 14000 : 10000,
        });
    }
    return wave;
}

export function get_elite_node_list() {
    const rows = _dict_rows("ElitebattleNodeModel.json");
    const keys = Object.keys(rows).sort((a, b) => _int(a, 0) - _int(b, 0) || a.localeCompare(b));
    return keys.map((key, idx) => {
        const row = rows[key];
        return {
            NodeModelId: _int(row.ID, _int(key)),
            Flag: idx === 0 ? 1 : 0,
            CanDraw: "False",
        };
    }).filter(r => r.NodeModelId > 0);
}

function _weighted_drop_rows(filename, node_id) {
    const rows = _list_rows(filename);
    const target = _int(node_id);
    return rows.filter(row => _int(_field(row, "nodeModelID", "nodeModelId", -1)) === target);
}

function _resolve_weighted_fight_reward(filename, node_id, node_filename) {
    let node;
    let dropRows;
    if (node_filename === "NightmareNodeModel.json") {
        node = nmNodeRow(node_id);
        dropRows = nmDropRows(node_id);
    } else if (node_filename === "ElitebattleNodeModel.json") {
        node = elNodeRow(node_id);
        dropRows = elDropRows(node_id);
    } else {
        node = (_indexed_rows(node_filename))[String(_int(node_id))] ?? {};
        dropRows = _weighted_drop_rows(filename, node_id);
    }
    const reward = {};
    for (const [resource_type, amount] of [[1112, _int(node.dropGold)], [1117, _int(node.dropHeroExp)]]) {
        if (amount) {
            if (!reward.PlayerAttr) reward.PlayerAttr = [];
            reward.PlayerAttr.push({ ResourceTypeSub: resource_type, Num: amount });
        }
    }
    for (const row of dropRows) {
        const odds = _int(row.dropOdds);
        if (odds <= 0) continue;
        if (odds < 10000 && Math.floor(Math.random() * 10000) + 1 > odds) continue;
        const reward_text = `${_int(row.typeID)},${_int(row.modelID)},${_int(row.num)}`;
        const parsed = _parse_res_full(reward_text);
        for (const [kind, entries] of Object.entries(parsed)) {
            if (!reward[kind]) reward[kind] = [];
            reward[kind].push(...entries);
        }
    }
    return _flat_list_from_parsed(reward);
}

export function resolve_elite_first_reward(node_id) {
    const row = elNodeRow(node_id);
    let parsed = _parse_res_full(row.firstReward ?? "");
    if (!parsed || Object.keys(parsed).length === 0 || (parsed.PlayerAttr?.length === 0 && parsed.Hero?.length === 0 && parsed.Equip?.length === 0 && parsed.Treasure?.length === 0 && parsed.Goods?.length === 0)) {
        parsed = _parse_res_full("1112,0,5000||1605,16050001,5");
    }
    return _resource_group_to_flat(parsed);
}

export function resolve_elite_fight_reward(node_id) {
    return _resolve_weighted_fight_reward("ElitebattleNodeDropRelation.json", node_id, "ElitebattleNodeModel.json");
}

export function resolve_nightmare_fight_reward(node_id) {
    return _resolve_weighted_fight_reward("NightmareNodeDropModel.json", node_id, "NightmareNodeModel.json");
}

export function resolve_nightmare_box_reward(box_id) {
    const row = nmBoxRow(box_id);
    return _resource_group_to_flat(_parse_res_full(row.outputResource ?? ""));
}

function _bdd_template_node_id(node_id) {
    const sid = _int(node_id);
    const floor = Math.floor(sid / 100);
    const mod = sid % 100;
    if (floor > 60 && mod >= 11 && mod <= 13) {
        return (51 + ((floor - 61) % 10)) * 100 + mod;
    }
    return sid;
}

function _bdd_node_model_for_id(node_id) {
    node_id = _bdd_template_node_id(node_id);
    const rows = _indexed_rows("BddNodeModel.json");
    const key = String(_int(node_id));
    if (rows[key]) return rows[key];
    const keys = Object.keys(rows).sort((a, b) => _int(a, 0) - _int(b, 0) || a.localeCompare(b));
    const sid = _int(node_id);
    if (sid >= 1 && sid <= keys.length) return rows[keys[sid - 1]] ?? {};
    return {};
}

function _bdd_point_rows() {
    return _list_rows("BddPointModel.json");
}

function _scale_bdd_drop(parsed, scale) {
    if (scale <= 0) return parsed;
    const scaled = {};
    for (const [kind, entries] of Object.entries(parsed)) {
        scaled[kind] = entries.map(entry => {
            const copy = { ...entry };
            if ("Num" in copy) {
                copy.Num = _int(copy.Num) * scale;
                if ("Count" in copy) copy.Count = copy.Num;
            }
            return copy;
        });
    }
    return scaled;
}

export function resolve_bdd_point_reward(node_id, difficulty = 1, is_first_pass = false) {
    const node = _bdd_node_model_for_id(node_id);
    const mapped_id = _int(node.ID, _int(node_id));
    const points = (_bdd_point_rows()).filter(row => _int(row.nodeModelID, -1) === mapped_id);
    const selected = points.find(row => _int(row.type, -1) === _int(difficulty)) ?? (points[0] ?? {});
    let parsed = _parse_res_full(selected.nationalDrop ?? "");
    if (is_first_pass) {
        parsed = merge_reward_dict(parsed, _parse_res_full(selected.firstPassDrop ?? ""));
    }
    const scale = Math.max(1, _int(selected.drop, 1));
    return _flat_list_from_parsed(_scale_bdd_drop(parsed, scale));
}

const BDD_FIRST_PASS_DIAMOND = 50;

export function resolve_bdd_first_pass_reward(node_id, difficulty = 1) {
    const node = _bdd_node_model_for_id(node_id);
    const mapped_id = _int(node.ID, _int(node_id));
    const points = (_bdd_point_rows()).filter(row => _int(row.nodeModelID, -1) === mapped_id);
    const selected = points.find(row => _int(row.type, -1) === _int(difficulty));
    if (!selected || !selected.firstPassDrop) return [];
    const list = _flat_list_from_parsed(_parse_res_full(selected.firstPassDrop));
    for (const entry of list) {
        if (_int(entry.ResourceTypeSub) === 1111) {
            entry.Num = BDD_FIRST_PASS_DIAMOND;
            if ("Count" in entry) entry.Count = BDD_FIRST_PASS_DIAMOND;
        }
    }
    return list;
}

export function resolve_bdd_star_box_reward(floor_id, stars = 3) {
    const effective_floor = _int(floor_id) > 60 ? 60 : _int(floor_id);
    const rows = _list_rows("BddRewardStarsRelation.json");
    const matches = rows.filter(row => _int(row.floorModelID, -1) === effective_floor);
    if (matches.length > 0) {
        const selected = matches.reduce((best, row) => {
            const diff = Math.abs(_int(row.stars) - _int(stars));
            const bestDiff = Math.abs(_int(best.stars) - _int(stars));
            return (diff < bestDiff || (diff === bestDiff && _int(row.stars) < _int(best.stars))) ? row : best;
        });
        return _flat_list_from_parsed(_parse_res_full(selected.reward ?? ""));
    }
    return _flat_list_from_parsed(_parse_res_full("1124,0,1||1111,0,10||1112,0,1000"));
}

export function get_bdd_buff_choices(stars = 0, excludeAttrs = null) {
    let rows = _list_rows("BddBuffShopRelation.json");
    if (rows.length === 0) rows = Object.values(_dict_rows("BddBuffShopRelation.json"));
    if (excludeAttrs && excludeAttrs.size > 0) rows = rows.filter(row => !excludeAttrs.has(_int(row.fightattrID)));
    rows.sort((a, b) => _int(a.needStars) - _int(b.needStars) || _int(a.ID) - _int(b.ID));
    if (rows.length === 0) return [];
    const eligible = rows.filter(row => _int(row.needStars) <= _int(stars));
    const start = (Math.abs(_int(stars)) * 3) % Math.max(1, (eligible.length || rows.length));
    const candidates = eligible.length > 0 ? eligible : rows;
    const chosen = [...candidates.slice(start), ...candidates.slice(0, start)].slice(0, 3);
    const result = [];
    for (const row of chosen) {
        result.push({
            Id: _int(row.ID),
            ID: _int(row.ID),
            BuffId: _int(_field(row, "BuffId", "buffID", row.ID)),
            BuffModelId: _int(_field(row, "BuffModelId", "buffModelID", row.ID)),
            NeedStars: _int(row.needStars),
            Star: _int(row.needStars),
            CostStar: _int(row.needStars),
            AttrType: _int(row.fightattrID),
            AttrValue: _int(row.addValue),
            IsSelect: 0,
            Description: row.description ?? "",
            Pic: row.PIC ?? "",
        });
    }
    return chosen_buff_rows_to_choices(result);
}

export function chosen_buff_rows_to_choices(rows) {
    return rows;
}

function _bdd_shop_catalog(filename) {
    const result = [];
    let rows = _list_rows(filename);
    if (rows.length === 0) rows = Object.values(_dict_rows(filename));
    for (const row of rows) {
        const parsed = _parse_res_full(row.outResource ?? "");
        const output = _flat_list_from_parsed(parsed);
        const first = output[0] ?? {};
        const model_id = _int(_field(first, "GoodsModelId", "ModelId", "EquipModelId", "TreasureModelId", _field(row, "goodsModelID", "goodsModelId", "modelID", 0)));
        let resource_type = _int(_field(first, "ResourceTypeSub", _field(row, "typeID", "resourceTypeSub")));
        if (!resource_type) {
            if (13010000 <= model_id && model_id < 14000000) resource_type = 1301;
            else if (16050000 <= model_id && model_id < 17000000) resource_type = 1605;
            else resource_type = 1605;
        }
        result.push({
            Id: _int(_field(row, "ID", "id", 0)),
            GoodsId: _int(_field(row, "goodsID", "goodsId", 0)),
            GoodsModelId: model_id,
            ResourceTypeSub: resource_type,
            SellNum: _int(_field(first, "Num", _field(row, "sellNum", "num", 1))),
            NeedFeats: _int(_field(row, "needNum", "needFeats", "price", 0)),
            Price: _int(_field(row, "needNum", "needFeats", "price", 0)),
            BuyCount: 0,
            Num: 0,
            MaxBuyCount: _int(_field(row, "totalMaxNum", "perMaxNum", "maxBuyCount", 99)) || 99,
            IsBuy: 0,
            NeedStar: _int(_field(row, "needStarNum", "needStar", "needStars", 0)),
        });
    }
    return result;
}

export function get_bdd_wraith_shop_catalog() {
    return _bdd_shop_catalog("BddWraithShopRelation.json");
}

// Dòng đổi đồ Mộ Thần Binh: đầy đủ vật phẩm nhận (outResource) và đồ phải nộp (useEquip + bậc).
export function resolve_bdd_equip_shop_row(shop_id) {
    let rows = _list_rows("BddEquipShopRelation.json");
    if (rows.length === 0) rows = Object.values(_dict_rows("BddEquipShopRelation.json"));
    const row = rows.find((r) => _int(r && r.ID, -1) === _int(shop_id, -2));
    if (!row) return null;
    const output = _flat_list_from_parsed(_parse_res_full(row.outResource ?? ""));
    const need = _flat_list_from_parsed(_parse_res_full(row.useEquip ?? ""));
    const needEntry = need[0] ?? null;
    return {
        output,
        needModelId: needEntry ? _int(_field(needEntry, "EquipModelId", "ModelId", "GoodsModelId", 0)) : 0,
        needNum: needEntry ? Math.max(1, _int(_field(needEntry, "Num", "Count", 1), 1)) : 0,
        needStep: _int(row.equipStepNum, 0),
    };
}

export function get_bdd_equip_shop_catalog() {
    return _bdd_shop_catalog("BddEquipShopRelation.json");
}

export function get_shop_goods_catalog() {
    const rows = _list_rows("ShopGoodsModel.json");
    return rows.map(row => {
        const goods_model_id = _int(row.goodsModelID);
        const fixedPrice = goods_model_id >= 16030006 && goods_model_id <= 16030009;
        return {
            GoodsModelId: goods_model_id,
            SellTypeId: _int(row.sellTypeID, 1111),
            CurrPrice: fixedPrice ? 150 : _int(row.currPrice, 20),
            InitPrice: fixedPrice ? 150 : _int(row.initPrice, 20),
            MaxNum: 99,
            Num: 0,
            NeedLv: _int(row.needLV, 1),
            IfDynamicPrice: fixedPrice ? false : Boolean(row.ifDynamicPrice),
        };
    });
}

export function get_shop_goods_dynamic_price(goods_model_id, next_buy_num, fallback_price = 20) {
    goods_model_id = _int(goods_model_id);
    if (goods_model_id >= 16030006 && goods_model_id <= 16030009) return 150;
    const relations_map = _dict_rows("ShopGoodsPriceRelation.json");
    const relations = relations_map[String(goods_model_id)] ?? [];
    const rel_list = Array.isArray(relations) ? relations : Object.values(relations);
    const candidates = rel_list.filter(row => row && typeof row === "object" && _int(row.buyNum, -1) <= _int(next_buy_num));
    if (candidates.length === 0) return _int(fallback_price, 20);
    const exact = candidates.find(row => _int(row.buyNum, -1) === _int(next_buy_num));
    const selected = exact || candidates.reduce((best, row) => _int(row.buyNum, -1) > _int(best.buyNum, -1) ? row : best);
    return _int(selected.newPrice, _int(fallback_price, 20));
}

export function get_shop_vip_gifts_catalog() {
    const rows_map = _dict_rows("ShopVipGiftModel.json");
    const ordered = Object.values(rows_map).sort((a, b) => _int(a.ID) - _int(b.ID));
    return ordered.filter(row => row && typeof row === "object").map(row => ({
        Id: _int(row.ID),
        GoodsModelId: _int(row.goodsModelID),
        SellTypeId: _int(row.sellTypeID, 1111),
        InitPrice: _int(row.initPrice),
        // 50% discount on all VIP privilege gift packages (synced with ShopVipGiftModel.lua)
        CurrPrice: Math.max(50, Math.floor(_int(row.currPrice) * 0.5)),
        MaxNum: 1,
        Num: 0,
    }));
}

export function get_pvp_shop_catalog() {
    const rows = _list_rows("PvpShopModel.json");
    return rows.map(row => {
        const id = _int(row.ID);
        const shop_id = _int(row.shopID, id);
        const type_id = _int(row.typeID, 1605);
        const model_id = _int(row.modelID);
        const num = _int(row.num);
        const need_coin = Math.max(0, _int(row.needPVPCoin, 0));
        return {
            Id: id,
            ShopId: shop_id,
            TypeId: type_id,
            ResourceTypeSub: type_id,
            ModelId: model_id,
            GoodsModelId: model_id,
            Num: num,
            Count: num,
            Price: need_coin,
            NeedPVPCoin: need_coin,
            BuyNum: 0,
            BuyTotalNum: 0,
            PerMaxNum: _int(row.perMaxNum),
            TotalMaxNum: _int(row.totalMaxNum),
            NeedRank: _int(row.needRank),
            NeedStep: _int(row.needStep, 1),
        };
    });
}

let _PVP_REWARD_MAP = null;
let _PVP_FIRST_REWARD_MAP = null;
let _PVP_INTER_CACHE = null;

export function get_pvp_sta_cost() {
    const rows = _list_rows("StaConfig.json");
    return Math.max(1, _int(rows[0]?.perUseNum, 2));
}

export function get_pvp_rank_reward_row(step, rank) {
    if (!_PVP_REWARD_MAP) {
        _PVP_REWARD_MAP = new Map();
        for (let s = 1; s <= 5; s++) {
            const byRank = new Map();
            let maxRank = 0;
            for (const r of _list_rows(`PvpRankRewardRelation_${s}.json`)) {
                const rk = _int(r.rank, 0);
                if (rk > 0) {
                    byRank.set(rk, r);
                    if (rk > maxRank) maxRank = rk;
                }
            }
            _PVP_REWARD_MAP.set(s, { byRank, maxRank });
        }
    }
    const clampedStep = Math.max(1, Math.min(5, _int(step, 1)));
    const bucket = _PVP_REWARD_MAP.get(clampedStep);
    if (!bucket || bucket.maxRank <= 0) return null;
    const rk = Math.max(1, _int(rank, bucket.maxRank));
    if (rk > bucket.maxRank) return null;
    return bucket.byRank.get(rk) || null;
}

export function get_pvp_first_rank_rewards_delta(oldRank, step, newRank) {
    const oRank = _int(oldRank, 0);
    const nRank = _int(newRank, 0);
    const s = Math.max(1, Math.min(5, _int(step, 1)));
    if (nRank <= 0 || (oRank > 0 && nRank >= oRank)) return [];
    if (!_PVP_FIRST_REWARD_MAP) {
        _PVP_FIRST_REWARD_MAP = new Map();
        const rawSteps = _items("PvpRankFirstRewardRelation.json");
        const stepList = Array.isArray(rawSteps) ? rawSteps : Object.values(rawSteps || {});
        for (let idx = 0; idx < stepList.length; idx++) {
            const st = idx + 1;
            const entryList = Array.isArray(stepList[idx]) ? stepList[idx] : Object.values(stepList[idx] || {});
            const byRank = new Map();
            let maxRank = 0;
            for (const row of entryList) {
                if (!row || typeof row !== "object") continue;
                const rk = _int(row.rank, 0);
                if (rk > 0) {
                    byRank.set(rk, String(row.firstReward || ""));
                    if (rk > maxRank) maxRank = rk;
                }
            }
            _PVP_FIRST_REWARD_MAP.set(st, { byRank, maxRank });
        }
    }
    const getParsed = (stNum, rkNum) => {
        if (!rkNum || rkNum <= 0) return [];
        const bucket = _PVP_FIRST_REWARD_MAP.get(stNum);
        let str = bucket?.byRank.get(rkNum) || "";
        if (!str && stNum > 1) {
            str = _PVP_FIRST_REWARD_MAP.get(stNum - 1)?.byRank.get(1) || "";
        }
        return str ? _flat_list_from_parsed(parse_resource_str(str)) : [];
    };
    const newList = getParsed(s, nRank);
    const oldList = oRank > 0 ? getParsed(s, oRank) : [];
    const oldByKey = new Map();
    for (const item of oldList) {
        oldByKey.set(`${_int(item.ResourceTypeSub)}:${_int(item.ModelId)}`, _int(item.Num, 0));
    }
    const out = [];
    for (const item of newList) {
        const sub = _int(item.ResourceTypeSub, 1111);
        const mid = _int(item.ModelId, 0);
        const diff = _int(item.Num, 0) - (oldByKey.get(`${sub}:${mid}`) || 0);
        if (diff > 0) out.push({ ResourceTypeSub: sub, ModelId: mid, Num: diff, Count: diff });
    }
    return out;
}

function _ensure_pvp_inter_cache() {
    if (_PVP_INTER_CACHE) return _PVP_INTER_CACHE;
    const cfgRow = _list_rows("PvpinterConfig.json")[0] || {};
    const lvMap = new Map();
    for (const r of _list_rows("PvpinterLvRelation.json")) {
        const lv = _int(r.Lv, 0);
        if (lv > 0) lvMap.set(lv, r);
    }
    const buyMap = new Map();
    let maxBuyIdx = 0;
    for (const r of _list_rows("PvpinterBuynumRelation.json")) {
        const n = _int(r.num, 0);
        if (n > 0) {
            buyMap.set(n, _int(r.price, 10));
            if (n > maxBuyIdx) maxBuyIdx = n;
        }
    }
    const winBoxMap = new Map();
    const rawWinBox = _items("PvpinterWinBoxModel.json");
    const winArr = Array.isArray(rawWinBox) ? rawWinBox : Object.values(rawWinBox || {});
    for (let i = 0; i < winArr.length; i++) {
        const lv = i + 1;
        const lvMapBox = new Map();
        const groupObj = winArr[i];
        const rows = Array.isArray(groupObj) ? groupObj : Object.values(groupObj || {});
        for (const r of rows) {
            if (!r || typeof r !== "object") continue;
            const wn = _int(r.winNum, 0);
            if (wn > 0) lvMapBox.set(_int(r.Lv, lv) + ":" + wn, r);
            if (wn > 0) lvMapBox.set(wn, r);
        }
        winBoxMap.set(lv, lvMapBox);
    }
    const shopCatalog = _list_rows("PvpinterShopModel.json").map(r => ({
        ShopId: _int(r.ID, 1),
        outResource: String(r.outResource || "1128,0,100"),
        useResource: String(r.useResource || "1605,16050062,125"),
        maxTotalNum: _int(r.maxTotalNum, 0),
        needPVPInteLv: _int(r.needPVPInteLv, 1),
        isSale: _int(r.isSale, 1),
    }));
    const gambleMap = _dict_rows("PvpinterTopGamble.json");
    const worshipList = _list_rows("PvpinterTopWorship.json");
    _PVP_INTER_CACHE = { cfgRow, lvMap, buyMap, maxBuyIdx, winBoxMap, shopCatalog, gambleMap, worshipList };
    return _PVP_INTER_CACHE;
}

export function get_pvp_inter_config() { return _ensure_pvp_inter_cache().cfgRow; }
export function get_pvp_inter_lv_row(lv) {
    const c = _ensure_pvp_inter_cache();
    const k = Math.max(1, Math.min(8, _int(lv, 1)));
    return c.lvMap.get(k) || c.lvMap.get(1) || {};
}
export function get_pvp_inter_buy_cost(alreadyBought, count) {
    const c = _ensure_pvp_inter_cache();
    const n = Math.max(1, Math.min(1000, _int(count, 1)));
    const start = Math.max(0, _int(alreadyBought, 0));
    const maxIdx = Math.max(1, c.maxBuyIdx);
    const maxPrice = c.buyMap.get(maxIdx) ?? 50;
    if (start >= maxIdx) return n * maxPrice;
    let total = 0;
    const direct = Math.min(n, maxIdx - start);
    for (let i = 1; i <= direct; i++) {
        total += c.buyMap.get(start + i) ?? maxPrice;
    }
    if (n > direct) total += (n - direct) * maxPrice;
    return total;
}
export function get_pvp_inter_winbox_row(lv, winNum) {
    const c = _ensure_pvp_inter_cache();
    const k = Math.max(1, Math.min(8, _int(lv, 1)));
    const wn = _int(winNum, 2);
    return c.winBoxMap.get(k)?.get(wn) || c.winBoxMap.get(1)?.get(wn) || null;
}
export function get_pvp_inter_shop_catalog() { return _ensure_pvp_inter_cache().shopCatalog; }
export function get_pvp_inter_top_gamble(strong, betsType) {
    const c = _ensure_pvp_inter_cache();
    const battleId = String(Math.max(1, Math.ceil(_int(strong, 2) / 2)));
    const bt = String(Math.max(1, Math.min(3, _int(betsType, 1))));
    const stageObj = c.gambleMap[battleId] || c.gambleMap["16"] || {};
    if (Array.isArray(stageObj)) return stageObj[_int(bt, 1) - 1] || stageObj[0] || null;
    return stageObj[bt] || stageObj[Number(bt)] || null;
}
export function get_pvp_inter_top_worship(dayNum) {
    const c = _ensure_pvp_inter_cache();
    const d = Math.max(1, Math.min(6, _int(dayNum, 1)));
    return c.worshipList.find(r => _int(r.days, 0) === d) || c.worshipList[0] || { rewards: "1605,16050072,1||1605,16050065,100||1111,0,100" };
}

export function roll_reborn_shop_list(count = 8) {
    let rows = _list_rows("RebornShopOddsRelation.json");
    if (rows.length === 0) rows = Object.values(_dict_rows("RebornShopOddsRelation.json"));
    const available = [...rows];
    const result = [];
    const wanted = Math.max(0, _int(count, 8));
    while (available.length > 0 && result.length < wanted) {
        const weights = available.map(row => Math.max(1, _int(row.oddsMax, 1) - _int(row.oddsMin) + 1));
        const total = weights.reduce((a, b) => a + b, 0);
        let r = Math.random() * total;
        let idx = 0;
        while (idx < weights.length - 1 && r > weights[idx]) {
            r -= weights[idx];
            idx++;
        }
        const row = available.splice(idx, 1)[0];
        const output = _parse_res_full(row.outStr ?? "");
        const use = _parse_res_full(row.useStr ?? "");
        const flat_output = _flat_list_from_parsed(output);
        const flat_use = _flat_list_from_parsed(use);
        const first_out = flat_output[0] ?? {};
        const model_id = _int(_field(first_out, "GoodsModelId", "ModelId", "EquipModelId", "TreasureModelId", "HeroModelId", 0));
        const goods = { ...first_out, GoodsModelId: model_id };
        goods.ResourceTypeSub = _int(first_out.ResourceTypeSub, (13010000 <= model_id && model_id < 14000000) ? 1301 : 1605);
        let price = 0;
        for (const item of flat_use) {
            if (_int(item.ResourceTypeSub) === 1128) { price = _int(item.Num); break; }
        }
        if (!price) {
            for (const item of flat_use) {
                if ("Num" in item) { price = _int(item.Num); break; }
            }
        }
        result.push({
            Id: _int(row.ID),
            GoodsModelId: _int(goods.GoodsModelId, 0),
            ResourceTypeSub: _int(goods.ResourceTypeSub, 1605),
            SellNum: _int(goods.Num, 1),
            Num: 0,
            Price: _int(price),
            MaxNum: Math.max(1, _int(row.num, 1)),
        });
    }
    return result;
}

export function resolve_explore_milestone_reward(milestone_id) {
    const row = (_indexed_rows("ExploreRewardNumsRelation.json"))[String(_int(milestone_id))] ?? {};
    return _flat_list_from_parsed(_parse_res_full(row.rewards ?? ""));
}

export function get_explore_buy_cost(reset_num) {
    const rows = _indexed_rows("ExploreResetUseRelation.json");
    if (Object.keys(rows).length === 0) return [0, 0];
    const max_id = Math.max(...Object.keys(rows).map(k => _int(k)), 1);
    const tier = Math.min(max_id, Math.max(1, _int(reset_num) + 1));
    const row = rows[String(tier)] ?? {};
    return [_int(row.useDiamond), _int(row.buyNum)];
}

let _cachedTargetRewardRows = null;
let _cachedTargetRewardByKey = null;

function _target_reward_rows() {
    if (_cachedTargetRewardRows) return _cachedTargetRewardRows;
    const relation = _dict_rows("SuccessTargetRewardRelation.json");
    const flattened = [];
    function visit(value, parent_key = null) {
        if (Array.isArray(value)) {
            for (const item of value) visit(item, parent_key);
        } else if (value && typeof value === "object") {
            if ("resourceList" in value || "ResourceList" in value || "targetID" in value) {
                flattened.push([parent_key, value]);
            } else {
                for (const [key, item] of Object.entries(value)) visit(item, key);
            }
        }
    }
    visit(relation);
    _cachedTargetRewardRows = flattened;
    _cachedTargetRewardByKey = new Map();
    for (const [key, row] of flattened) {
        const tid = _int(_field(row, "targetID", "targetId", "ID", key), -1);
        const seq = _int(_field(row, "sequence", "Sequence", "num", 1), 1);
        if (tid >= 0 && !_cachedTargetRewardByKey.has(`${tid}:${seq}`)) {
            _cachedTargetRewardByKey.set(`${tid}:${seq}`, row);
        }
    }
    return _cachedTargetRewardRows;
}

export function get_success_target_conditions(target_id) {
    target_id = _int(target_id);
    const out = [];
    for (const [key, row] of _target_reward_rows()) {
        const row_target = _int(_field(row, "targetID", "targetId", "ID", key), -1);
        if (row_target !== target_id) continue;
        const seq = _int(_field(row, "sequence", "Sequence", "num", 1), 1);
        const cond1 = _int(_field(row, "completeCondition1", "CompleteCondition1", "needNum", 1), 1);
        const cond2 = _int(_field(row, "completeCondition2", "CompleteCondition2", 0), 0);
        out.push({ sequence: seq, cond1, cond2 });
    }
    out.sort((a, b) => a.sequence - b.sequence);
    return out;
}

export function scale_success_target_resource_str(rawStr) {
    if (!rawStr || typeof rawStr !== "string") return "";
    return rawStr
        .split("||")
        .map((part) => {
            const p = part.trim();
            if (!p) return "";
            const segs = p.split(",").map((s) => s.trim());
            if (segs.length < 3) return p;
            const rtype = _int(segs[0], 0);
            const mid = _int(segs[1], 0);
            let cnt = _int(segs[2], 0);
            if (cnt <= 0) return p;
            if (rtype === 1111) {
                cnt = Math.max(150, cnt * 5);
            } else if (rtype === 1112) {
                cnt = Math.max(500000, cnt * 10);
            } else if (rtype >= 1113 && rtype <= 1125) {
                cnt = cnt * 5;
            } else if (rtype === 1605) {
                if (mid === 16050003) cnt = cnt * 2;
                else if (mid === 16050001 || mid === 16050065) cnt = Math.max(30, cnt * 3);
                else cnt = cnt * 3;
            }
            return `${rtype},${mid},${cnt}`;
        })
        .filter(Boolean)
        .join("||");
}

export function resolve_success_target_reward(target_id, sequence = 1) {
    target_id = _int(target_id);
    sequence = _int(sequence, 1);
    _target_reward_rows();
    const row = _cachedTargetRewardByKey?.get(`${target_id}:${sequence}`);
    if (row) {
        const resource = scale_success_target_resource_str(_field(row, "resourceList", "ResourceList", ""));
        return _flat_list_from_parsed(_parse_res_full(resource));
    }
    return [];
}

export function get_success_target_tasks() {
    const model_rows = _list_rows("SuccessTargetModel.json");
    _target_reward_rows();
    const result = [];
    for (const row of model_rows) {
        const task_id = _int(_field(row, "targetID", "targetId", "ID", "id"));
        const target_id = _int(_field(row, "targetID", "targetId", task_id));
        const sequence = _int(_field(row, "sequence", "Sequence", 1), 1);
        const needed = _int(_field(row, "needNum", "NeedNum", "targetNum", 1), 1);
        const starter = (task_id === 1) || (target_id === 3 && sequence === 1);
        const reward_row = _cachedTargetRewardByKey?.get(`${target_id}:${sequence}`);
        const reward = reward_row
            ? _flat_list_from_parsed(_parse_res_full(scale_success_target_resource_str(_field(reward_row, "resourceList", "ResourceList", ""))))
            : [];
        result.push({
            Id: task_id,
            ModelId: target_id,
            Name: String(_field(row, "name", "Name", "")),
            NeedNum: needed,
            Num: starter ? needed : 0,
            Status: starter ? 1 : 0,
            ResourceList: reward,
        });
    }
    return result;
}

export function resolve_timed_recruit_credit_reward(activity_id = 81, reward_id = 1) {
    const rows = _list_rows("TimedRecruitCreditrewardRelation.json");
    const actInt = _int(activity_id);
    const rewInt = _int(reward_id);
    const selected =
        rows.find((row) => _int(row.needCredit, -1) === rewInt && _int(row.activityEnumID, -1) === actInt) ||
        rows.find((row) => _int(row.ID, -1) === rewInt && _int(row.activityEnumID, -1) === actInt) ||
        rows.find((row) => _int(row.needCredit, -1) === rewInt) ||
        rows.find((row) => _int(row.ID, -1) === rewInt) ||
        {};
    return _flat_list_from_parsed(_parse_res_full(selected.creditReward ?? ""));
}

export function resolve_charge_box_reward(player_lv = 1) {
    const level = Math.max(1, _int(player_lv, 1));
    return _flat_list_from_parsed(_parse_res_full(
        `1111,0,${100 + level * 10}||` +
        `1112,0,${10000 + level * 2000}||` +
        `1605,16050001,${20 + level * 2}||` +
        `1606,16060005,2`
    ));
}

export function build_shop_item_grant_groups(item, count = 1) {
    const rsub = _int(item.ResourceTypeSub, 1605);
    const gmid = _int(item.GoodsModelId ?? item.ModelId ?? 0);
    const num = Math.max(1, _int(item.SellNum ?? item.Num ?? 1, 1)) * Math.max(1, _int(count, 1));
    let entry;
    if (1101 <= rsub && rsub <= 1199) {
        entry = { ResourceTypeSub: rsub, Num: num };
    } else if (1301 <= rsub && rsub <= 1304) {
        entry = { EquipModelId: gmid, ModelId: gmid, Num: num };
    } else if (rsub === 1401 || rsub === 1402) {
        entry = { TreasureModelId: gmid, ModelId: gmid, Num: num };
    } else if (rsub === 1201) {
        entry = { HeroModelId: gmid, ModelId: gmid, Num: num };
    } else {
        entry = { ResourceTypeSub: rsub, GoodsModelId: gmid, ModelId: gmid, Num: num, Count: num };
    }
    return flat_list_to_grant_groups([entry]);
}
