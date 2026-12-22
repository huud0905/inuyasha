/** Shared PvE helpers and RPC handlers for battle chat, BddInfo, and CrusadeInfo. */

import { nowTs, uuid4 } from "./runtime_env.js";
import * as admin_engine from "./admin_engine.js";
import * as mp from "./multiplayer_store.js";
import { nextNumericEntityId } from "./seq_id.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";
import * as rpc_pvp_social from "./rpc_pvp_social.js";
import {
    err,
    grant_reward_list,
    load_feature_state,
    ok,
    rank_fixtures,
    save_feature_state,
    spend_currency,
} from "./rpc_common.js";
import {
    aggregateConsumeQuantities,
    consumeStackedEntityBatch,
} from "./entity_stack_helper.js";

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function get(record, key, fallback) {
    return record != null && Object.prototype.hasOwnProperty.call(record, key)
        ? record[key]
        : fallback;
}

function hasEntries(value) {
    if (Array.isArray(value)) return value.length > 0;
    if (isRecord(value)) return Object.keys(value).length > 0;
    return Boolean(value);
}

function configRows(filename) {
    const raw = apk_config_engine._load_items(filename);
    if (Array.isArray(raw)) return raw;
    return isRecord(raw) ? Object.values(raw) : [];
}

export function _arg(data, idx, fallback = null) {
    if (Array.isArray(data) && Number.isInteger(idx) && idx >= 0 && idx < data.length) {
        return data[idx] ?? fallback;
    }
    return fallback;
}

export function _as_int(value, fallback = 0) {
    if (typeof value === "boolean") return Number(value);
    if (typeof value === "string") {
        const text = value.trim();
        if (!/^[+-]?(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:e[+-]?\d(?:_?\d)*)?$/i.test(text)) {
            return fallback;
        }
        value = Number(text.replace(/_/g, ""));
    }
    return Number.isFinite(value) ? Math.trunc(value) || 0 : fallback;
}

export function _as_str(value, fallback = "") {
    if (value == null) return fallback;
    if (typeof value === "boolean") return value ? "True" : "False";
    return String(value).trim();
}

export function _today_str() {
    return new Date().toISOString().slice(0, 10);
}

export function _now_ts() {
    return Math.trunc(nowTs());
}

export function _safe_grant(conn, player_id, reward_groups, ctx) {
    if (!Array.isArray(reward_groups) || reward_groups.length === 0) return {};
    const safe_ctx = isRecord(ctx) ? ctx : {};
    const filtered_groups = [];

    for (const group of reward_groups) {
        if (!isRecord(group)) continue;
        const next_group = {};
        for (const [kind, entries] of Object.entries(group)) {
            if (kind === "Goods" && !Object.hasOwn(safe_ctx, "upsert_player_goods")) continue;
            if (kind === "Hero" && !Object.hasOwn(safe_ctx, "make_hero_row")) continue;
            if (kind === "PlayerAttr") {
                const entry_list = isRecord(entries) ? [entries] : entries;
                const kept = (Array.isArray(entry_list) ? entry_list : []).filter((entry) =>
                    isRecord(entry) && (
                        entry.ResourceTypeSub !== 1101 || Object.hasOwn(safe_ctx, "check_level_up")
                    )
                );
                if (kept.length > 0) next_group[kind] = kept;
                continue;
            }
            next_group[kind] = entries;
        }
        if (Object.keys(next_group).length > 0) filtered_groups.push(next_group);
    }

    if (filtered_groups.length === 0) return {};
    try {
        return grant_reward_list(conn, player_id, filtered_groups, safe_ctx);
    } catch (err) {
        console.error("[_safe_grant] grant_reward_list failed for", player_id, err?.stack || err);
        throw err;
    }
}

export function _load_player_summary(conn, player_id) {
    const summary = {
        PlayerId: player_id,
        Name: "Khuyển Dạ Xoa",
        Lv: 30,
        HeadImageId: 12010001,
        FAP: 15000,
        FashionModelId: 0,
        ServerName: "Hòa Bình S1",
    };
    try {
        const row = conn.execute(
            "SELECT player_name, lv, head_image_id, fap FROM players WHERE player_id = ?",
            [player_id],
        ).fetchone();
        if (row) {
            const name = row.player_name ?? row[0];
            if (name) summary.Name = name;
            summary.Lv = _as_int(row.lv ?? row[1], summary.Lv);
            summary.HeadImageId = _as_int(row.head_image_id ?? row[2], summary.HeadImageId);
            summary.FAP = _as_int(row.fap ?? row[3], summary.FAP);
        }
    } catch {
        // Use the default summary when the player query fails.
    }
    return summary;
}

export function _load_player_heroes(conn, player_id) {
    const heroes = [];
    try {
        const rows = conn.execute(
            "SELECT id, hero_model_id, lv, step FROM player_heroes WHERE player_id = ? LIMIT 6",
            [player_id],
        ).fetchall();
        for (const [index, row] of rows.entries()) {
            const lv = _as_int((row.lv ?? row[2]) || 1, NaN);
            const step = _as_int((row.step ?? row[3]) || 0, NaN);
            const model = _as_int(row.hero_model_id ?? row[1], NaN);
            if (![lv, step, model].every(Number.isFinite)) break;
            const hp = 3000 + lv * 220 + step * 500;
            heroes.push({
                Id: row.id ?? row[0],
                HeroModelId: model,
                Slot: index + 1,
                Lv: lv,
                Step: step,
                HP: hp,
                MaxHP: hp,
                AP: 450 + lv * 35 + step * 80,
                DEF: 180 + lv * 15,
                SPEED: 120 + step * 10,
                FSP: 1500 + lv * 90 + step * 300,
            });
        }
    } catch {
        // Keep any heroes already loaded.
    }
    if (heroes.length === 0) {
        heroes.push({
            Id: "00000000-0000-0000-0000-000000000001",
            HeroModelId: 12010001,
            Slot: 1,
            Lv: 30,
            Step: 2,
            HP: 10600,
            MaxHP: 10600,
            AP: 1660,
            DEF: 630,
            SPEED: 140,
            FSP: 4800,
        });
    }
    return heroes;
}

export function _get_player_lv_and_fap(conn, player_id) {
    try {
        const row = conn.execute(
            "SELECT lv, fap FROM players WHERE player_id = ?",
            [player_id],
        ).fetchone();
        if (row) {
            return [
                Math.max(1, _as_int(row.lv ?? row[0], 30)),
                Math.max(1000, _as_int(row.fap ?? row[1], 12000)),
            ];
        }
    } catch {
        // Fall back to the PvE defaults.
    }
    return [30, 12000];
}

export function _mode_for_battle_type(battle_type) {
    return ({
        10: "bdd",
        11: "crusade",
        12: "ggzj", // GGZJ (Kho Vang) must not share the team-dungeon node table
        13: "tower",
        14: "petout",
        15: "xxbz",
    })[_as_int(battle_type)] ?? "default";
}

export function _build_fight_info(
    conn,
    player_id,
    enemy_model_id = 12010002,
    enemy_lv = 25,
    battle_type = 1,
    stage_id = 1,
    ctx = null,
    boss = null,
) {
    const enemy_hp = 2600 + enemy_lv * 180;
    try {
        const info = rpc_economy_shops._round32g_fight_info(conn, player_id, ctx || {}, {
            enemy_model: enemy_model_id,
            enemy_hp,
            boss: boss == null ? battle_type === 10 : hasEntries(boss),
            mode: _mode_for_battle_type(battle_type),
            stage_id,
        });
        if (isRecord(info) && Object.keys(info).length > 0) return info;
    } catch {
        // Build the fallback battle payload below.
    }

    const player = _load_player_summary(conn, player_id);
    const our_team = _load_player_heroes(conn, player_id);
    const enemy_team = [1, 2, 3].map((slot) => ({
        Id: `99000000-0000-0000-0000-${String(slot).padStart(12, "0")}`,
        HeroModelId: slot === 1 ? enemy_model_id : 12011005,
        Slot: slot,
        Lv: enemy_lv,
        Step: Math.max(0, Math.floor(enemy_lv / 10)),
        HP: enemy_hp,
        MaxHP: enemy_hp,
        AP: 320 + enemy_lv * 25,
        DEF: 140 + enemy_lv * 10,
        SPEED: 105 + slot * 3,
        FSP: 1200 + enemy_lv * 60,
    }));
    const seed = (_now_ts() ^ stage_id ^ enemy_model_id) & 0x7fffffff;
    return {
        BattleId: nextNumericEntityId("88"),
        BattleType: battle_type,
        FightType: battle_type,
        StageId: stage_id,
        Seed: seed,
        RandSeed: seed,
        IsWin: 1,
        IsSuccess: 1,
        SelfInfo: player,
        OurTeam: our_team,
        AttackTeam: our_team,
        EnemyTeam: enemy_team,
        TargetTeam: enemy_team,
        TargetCsHp: [],
    };
}

export function _resource_entry(resource_type, model_id, num) {
    return {
        ResourceTypeSub: resource_type,
        GoodsModelId: model_id,
        ModelId: model_id,
        Num: num,
        Count: num,
    };
}

export function _make_reward_groups(gold = 0, diamond = 0, hero_exp = 0) {
    const display = [];
    if (diamond > 0) display.push(_resource_entry(1111, 0, diamond));
    if (gold > 0) display.push(_resource_entry(1112, 0, gold));
    if (hero_exp > 0) display.push(_resource_entry(1117, 0, hero_exp));
    return [display.length > 0 ? [{ PlayerAttr: [...display] }] : [], display];
}

const _DEFAULT_BATTLE_SAYS = [
    {
        Id: 1,
        PlayerId: "25000000-0000-0000-0000-000000000001",
        PlayerName: "Kagome",
        Name: "Kagome",
        Content: "Cố lên, dùng Thiết Toái Nha đi!",
        Msg: "Cố lên, dùng Thiết Toái Nha đi!",
        Say: "Cố lên, dùng Thiết Toái Nha đi!",
        Time: 1700000001,
    },
    {
        Id: 2,
        PlayerId: "25000000-0000-0000-0000-000000000002",
        PlayerName: "Sango",
        Name: "Sango",
        Content: "Phi Lai Cốt chuẩn xác!",
        Msg: "Phi Lai Cốt chuẩn xác!",
        Say: "Phi Lai Cốt chuẩn xác!",
        Time: 1700000002,
    },
    {
        Id: 3,
        PlayerId: "25000000-0000-0000-0000-000000000004",
        PlayerName: "Miroku",
        Name: "Miroku",
        Content: "Cẩn thận Phong Huyệt!",
        Msg: "Cẩn thận Phong Huyệt!",
        Say: "Cẩn thận Phong Huyệt!",
        Time: 1700000003,
    },
];

export function _default_barrage_state() {
    return _DEFAULT_BATTLE_SAYS.map((item) => ({ ...item }));
}

function nextId(rows) {
    if (rows.length === 0) return 1;
    return rows.reduce((maxId, row) => Math.max(maxId, _as_int(row.Id)), -Infinity) + 1;
}

export function _battle_getsays(conn, player_id, data, ctx) {
    return _barragepve_getlast(conn, player_id, data, ctx);
}

export function _barragepve_getlast(conn, player_id, data, ctx) {
    return ok(load_feature_state(conn, player_id, "barragepve", _default_barrage_state));
}

export function _barragepve_send(conn, player_id, data, ctx) {
    let state = load_feature_state(conn, player_id, "barragepve", _default_barrage_state);
    let text = "";
    for (const item of Array.isArray(data) ? data : []) {
        if (isRecord(item)) {
            text = _as_str([item.Content, item.Msg, item.Say].find(hasEntries) ?? item.Text);
            if (text) break;
        } else if (typeof item === "string") {
            const message = item.trim();
            if (message && !/^[\p{Nd}\u00b2\u00b3\u00b9]+$/u.test(message)) {
                text = message;
                break;
            }
        }
    }
    if (!text) text = _as_str(_arg(data, 0), "Tuyệt vời!") || "Tuyệt vời!";

    const player = _load_player_summary(conn, player_id);
    state.push({
        Id: nextId(state),
        PlayerId: player_id,
        PlayerName: player.Name,
        Name: player.Name,
        Content: text,
        Msg: text,
        Say: text,
        Time: _now_ts(),
    });
    if (state.length > 50) state = state.slice(-50);
    save_feature_state(conn, player_id, "barragepve", state);
    return ok(state);
}

let _BDD_FLOOR_NODES_CACHE = null;

export const _BDD_PROTAGONIST_AND_CN_MODELS = new Set([
    ...Array.from({ length: 17 }, (_, index) => 12010001 + index),
    12015019, 12015020, 12015021,
]);

export function _bdd_floor_nodes_map() {
    if (_BDD_FLOOR_NODES_CACHE === null) {
        const grouped = {};
        for (const row of configRows("BddNodeModel.json")) {
            if (!isRecord(row)) continue;
            const node_id = _as_int(row.ID);
            const floor_id = _as_int(row.floorModelID, node_id >= 1100 ? Math.floor(node_id / 100) : 11);
            if (node_id > 0) (grouped[floor_id] ??= []).push(node_id);
        }
        for (const nodes of Object.values(grouped)) nodes.sort((a, b) => a - b);
        _BDD_FLOOR_NODES_CACHE = Object.keys(grouped).length > 0
            ? grouped
            : { 11: [1111, 1112, 1113] };
    }
    return _BDD_FLOOR_NODES_CACHE;
}

export function _bdd_floor_exists(floor_id) {
    const fid = _as_int(floor_id, 0);
    if (fid < 11 || fid > 100000) return false;
    const floors = _bdd_floor_nodes_map();
    if (Object.hasOwn(floors, fid)) return true;
    const max_configured = Math.max(...Object.keys(floors).map(Number));
    return fid > max_configured;
}

export function _bdd_floor_nodes(floor_id) {
    const floors = _bdd_floor_nodes_map();
    if (Object.hasOwn(floors, floor_id)) {
        return floors[floor_id].slice(0, 3);
    }
    const max_configured = Math.max(...Object.keys(floors).map(Number));
    if (floor_id > max_configured) {
        return [floor_id * 100 + 11, floor_id * 100 + 12, floor_id * 100 + 13];
    }
    return (floors[floor_id] ?? floors[Math.min(...Object.keys(floors))]).slice(0, 3);
}

export function _bdd_make_floor_nodes(floor_id) {
    return _bdd_floor_nodes(floor_id).map((Id) => ({ Id, StarCount: 0, Passed: false }));
}

export function _bdd_advance_floor(state) {
    const floor_id = _as_int(state.Info.CurrFloor, 11);
    (state._ClearedFloorStars ??= {})[floor_id] = state.NodeInfo.reduce(
        (sum, node) => sum + _as_int(node.StarCount), 0,
    );
    const next_floor = floor_id + 1;
    if (_bdd_floor_exists(next_floor)) {
        state.Info.CurrFloor = next_floor;
        state.NodeInfo = _bdd_make_floor_nodes(next_floor);
        state.Info.NeedReset = false;
    } else {
        state.Info.NeedReset = true;
    }
}

export function _default_bdd_state() {
    const equip_catalog = apk_full_parity_engine.get_bdd_equip_shop_catalog();
    return {
        Info: {
            StarCount: 0,
            MaxStarCount: 0,
            FAP: 10000,
            MaxThreeFloor: 10,
            ResetCount: 0,
            NeedReset: false,
            NeedDrawReward: false,
            NeedSelectBuff: false,
            BeforeFloorStarCount: 0,
            CanUseStarCount: 0,
            Feats: 1000,
            CurrFloor: 11,
            BoxRewardIds: [],
            Difficulty: 1,
        },
        NodeInfo: _bdd_make_floor_nodes(11),
        BuffInfo: [],
        BuyShopInfo: [],
        _BuffChoices: apk_full_parity_engine.get_bdd_buff_choices(0),
        _WraithCatalog: apk_full_parity_engine.get_bdd_wraith_shop_catalog(),
        EquipShopInfo: equip_catalog.length > 0 ? equip_catalog : [
            {
                Id: 1, GoodsId: 1, GoodsModelId: 16030006,
                ResourceTypeSub: 1603, SellNum: 1, NeedFeats: 200,
                Price: 200, BuyCount: 0, MaxBuyCount: 5, NeedStar: 0,
            },
            {
                Id: 2, GoodsId: 2, GoodsModelId: 16030008,
                ResourceTypeSub: 1603, SellNum: 2, NeedFeats: 400,
                Price: 400, BuyCount: 0, MaxBuyCount: 5, NeedStar: 3,
            },
        ],
        Feats: 1000,
        BaseGetGameResourceList: [],
        BoxGetGameResourceList: [],
    };
}

export function _normalize_bdd_state(conn, player_id, state, ctx) {
    const [, player_fap] = _get_player_lv_and_fap(conn, player_id);
    if (!isRecord(state.Info)) state.Info = {};
    const info = state.Info;

    let feats = _as_int(get(info, "Feats", get(state, "Feats", 1000)), 1000);
    if (temp_unlimited_config.is_unlimited()) feats = Math.max(feats, 100000);
    state.Feats = feats;

    const star_count = _as_int(get(info, "StarCount", get(info, "TotalStar", 0)));
    const max_star = Math.max(_as_int(get(info, "MaxStarCount", get(info, "HistoryMaxStar", 0))), star_count);
    const can_use_star = _as_int(get(info, "CanUseStarCount", get(info, "LeftStar", star_count)));
    let curr_floor = Math.max(11, _as_int(info.CurrFloor, 11));
    const max_three_floor = _as_int(info.MaxThreeFloor, 10);
    const reset_day = Math.floor((_now_ts() + 7 * 3600) / 86400);

    const valid_ids = new Set(Object.values(_bdd_floor_nodes_map()).flat());
    let nodes = [];
    if (Array.isArray(state.NodeInfo)) {
        for (const node of state.NodeInfo) {
            if (!isRecord(node)) continue;
            const Id = _as_int(node.Id);
            const floor = Math.floor(Id / 100);
            if (!valid_ids.has(Id) && !(_bdd_floor_exists(floor) && _bdd_floor_nodes(floor).includes(Id))) continue;
            const StarCount = _as_int(get(node, "StarCount", get(node, "Star", 0)));
            const Passed = hasEntries(get(node, "Passed", get(node, "IsPass", StarCount > 0)));
            nodes.push({ Id, StarCount, Passed });
        }
    }
    if (nodes.length !== 3) {
        nodes = _bdd_make_floor_nodes(curr_floor);
    } else {
        curr_floor = Math.floor(nodes[0].Id / 100);
    }

    const raw_buffs = state.BuffInfo;
    if (isRecord(raw_buffs)) {
        const attrs = Array.isArray(raw_buffs.AttrList) ? raw_buffs.AttrList : [];
        state.BuffInfo = attrs
            .filter((entry) => isRecord(entry) && _as_int(entry.AttrType) > 0)
            .map((entry) => ({
                FightattrId: _as_int(get(entry, "FightattrId", entry.AttrType), 431),
                AddValue: _as_int(get(entry, "AddValue", entry.AttrValue)),
            }));
    } else if (!Array.isArray(raw_buffs)) {
        state.BuffInfo = [];
    }

    state.BuyShopInfo = Array.isArray(state.BuyShopInfo)
        ? state.BuyShopInfo
            .filter((entry) => isRecord(entry) && Object.hasOwn(entry, "ShopId"))
            .map((entry) => ({
                ShopId: _as_int(entry.ShopId, 1),
                TodayBuyCount: _as_int(entry.TodayBuyCount),
                TotalBuyCount: _as_int(entry.TotalBuyCount),
            }))
        : [];

    state.NodeInfo = nodes;
    Object.assign(info, {
        StarCount: star_count,
        MaxStarCount: max_star,
        FAP: Math.max(_as_int(info.FAP), player_fap, 10000),
        MaxThreeFloor: max_three_floor,
        ResetCount: state._ResetDay === reset_day ? Math.max(0, _as_int(info.ResetCount)) : 0,
        NeedReset: hasEntries(info.NeedReset),
        NeedDrawReward: hasEntries(info.NeedDrawReward),
        NeedSelectBuff: hasEntries(info.NeedSelectBuff),
        BeforeFloorStarCount: _as_int(info.BeforeFloorStarCount),
        CanUseStarCount: can_use_star,
        Feats: feats,
        CurrFloor: curr_floor,
        BoxRewardIds: get(info, "BoxRewardIds", []),
        Difficulty: get(info, "Difficulty", 1),
    });
    if (!hasEntries(state._WraithCatalog)) {
        state._WraithCatalog = apk_full_parity_engine.get_bdd_wraith_shop_catalog();
    }
    if (!hasEntries(state.EquipShopInfo)) {
        state.EquipShopInfo = apk_full_parity_engine.get_bdd_equip_shop_catalog();
    }
    for (const entry of state.EquipShopInfo) {
        if (isRecord(entry)) {
            const num = _as_int(get(entry, "Num", get(entry, "BuyCount", 0)));
            entry.Num = num;
            entry.BuyCount = num;
        }
    }
    if (nodes.length > 0 && nodes.every((node) => node.StarCount > 0 || node.Passed)) {
        _bdd_advance_floor(state);
    }
    return state;
}

function bddWeekKey(nowSec) {
    const day = Math.floor((Math.floor(nowSec) + 25200) / 86400);
    return Math.floor((day + 3) / 7);
}

function bddTrackWeek(state, delta) {
    const d = Math.max(0, Math.trunc(Number(delta) || 0));
    if (d <= 0) return;
    // Xếp hạng sao tuần = số sao CAO NHẤT trong một lượt (không cộng dồn qua các lần reset)
    const best = Math.max(Number(state._WeekStars) || 0, Math.trunc(Number(state.Info?.StarCount) || 0));
    if (best > (Number(state._WeekStars) || 0)) {
        state._WeekStars = best;
        state._WeekAt = nowTs();
    }
}

function settleBddWeek(conn, wk) {
    const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "bdd_rank_settled", () => ({ Week: 0 }));
    const last = Number(st.Week) || 0;
    if (last >= wk) return;
    st.Week = wk;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "bdd_rank_settled", st);
    if (last <= 0) return;

    const rows = conn.execute(
        `SELECT player_id
         FROM player_feature_state
         WHERE feature='bddinfo'
           AND CAST(json_extract(data_json,'$._WeekKey') AS INTEGER) = ?
           AND CAST(json_extract(data_json,'$._WeekStars') AS INTEGER) > 0
         ORDER BY MIN(CAST(json_extract(data_json,'$._WeekStars') AS INTEGER), MAX(COALESCE(CAST(json_extract(data_json,'$.Info.MaxStarCount') AS INTEGER),0), COALESCE(CAST(json_extract(data_json,'$.Info.StarCount') AS INTEGER),0))) DESC,
                  CAST(json_extract(data_json,'$._WeekAt') AS INTEGER) ASC,
                  player_id ASC
         LIMIT 10`,
        [wk - 1],
    ).fetchall();

    for (const [index, { player_id }] of rows.entries()) {
        const rank = index + 1;
        const kc = rank === 1 ? 800 : rank <= 3 ? 500 : 250;
        const gold = rank === 1 ? 20000000 : rank <= 3 ? 10000000 : 5000000;
        try {
            admin_engine.sendRewardMail(conn, {
                target: String(player_id),
                title: "Quà Xếp Hạng Mộ Thần Binh Tuần",
                content: `Chúc mừng! Bạn đạt hạng ${rank} Xếp hạng sao Mộ Thần Binh tuần trước.`,
                resources: [
                    { ResourceTypeSub: 1111, ModelId: 0, Count: kc },
                    { ResourceTypeSub: 1112, ModelId: 0, Count: gold },
                ],
            });
        } catch (err) {
            console.error(`settleBddWeek: không gửi được quà hạng ${rank} (${kc} KC, ${gold} vàng) cho ${player_id}:`, err);
            continue;
        }
    }
}

function loadBdd(conn, player_id, ctx) {
    const state = load_feature_state(conn, player_id, "bddinfo", _default_bdd_state);
    const st = _normalize_bdd_state(conn, player_id, state, ctx);
    const wk = bddWeekKey(nowTs());
    try {
        settleBddWeek(conn, wk);
    } catch (e) {
        console.error("settleBddWeek:", e?.message);
    }
    if (Number(st._WeekKey) !== wk) {
        st._WeekKey = wk;
        st._WeekStars = 0;
        st._WeekAt = 0;
        save_feature_state(conn, player_id, "bddinfo", st);
    }
    return st;
}

export function _bdd_response(state) {
    return {
        Info: state.Info,
        NodeInfo: state.NodeInfo,
        BuffInfo: state.BuffInfo,
        BuyShopInfo: state.BuyShopInfo,
        BaseGetGameResourceList: get(state, "BaseGetGameResourceList", []),
        BoxGetGameResourceList: get(state, "BoxGetGameResourceList", []),
    };
}

export function _bddinfo_info(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    return ok(_bdd_response(state));
}

export function _bddinfo_reset(conn, player_id, data, ctx) {
    const old_state = loadBdd(conn, player_id, ctx);
    const old_info = old_state.Info;
    const reset_count = old_info.ResetCount + 1;
    const reset_row = configRows("BddResetUseRelation.json")
        .find((row) => _as_int(row?.ID) === reset_count);
    if (!reset_row) return err("Đã hết lượt đặt lại hôm nay!");
    const cost = _as_int(reset_row.useDiamond);
    let avatar = null;
    if (cost > 0 && !temp_unlimited_config.is_unlimited()) {
        const [paid, spent_avatar] = spend_currency(conn, player_id, "diamond", cost);
        if (!paid) return err("Không đủ kim cương!");
        avatar = spent_avatar;
    }
    for (const node of old_state.NodeInfo ?? []) {
        if (_as_int(node.StarCount) >= 3) {
            (old_state._KcNodes ??= {})[_as_int(node.Id)] = true;
        }
    }
    const fresh = _default_bdd_state();
    fresh._KcNodes = old_state._KcNodes ?? {};
    fresh.Feats = old_state.Feats;
    fresh.Info.Feats = old_state.Feats;
    fresh.Info.FAP = old_info.FAP;
    fresh.Info.MaxStarCount = Math.max(old_info.MaxStarCount, old_info.StarCount);
    fresh.Info.MaxThreeFloor = old_info.MaxThreeFloor;
    fresh.Info.ResetCount = reset_count;
    fresh._ResetDay = Math.floor((_now_ts() + 7 * 3600) / 86400);
    fresh._WeekKey = old_state._WeekKey;
    fresh._WeekStars = old_state._WeekStars;
    fresh._WeekAt = old_state._WeekAt;
    fresh.BuyShopInfo = old_state.BuyShopInfo;
    fresh.EquipShopInfo = old_state.EquipShopInfo;
    _normalize_bdd_state(conn, player_id, fresh, ctx);
    save_feature_state(conn, player_id, "bddinfo", fresh);
    return ok(_bdd_response(fresh), avatar);
}

export function _bddinfo_getbuffs(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const choices = apk_full_parity_engine.get_bdd_buff_choices(get(state.Info, "CanUseStarCount", 0));
    const buff_list = choices.length > 0 ? choices.map((row) => ({
        Id: _as_int(get(row, "ID", row.Id), 301),
        NeedStars: _as_int(get(row, "NeedStars", get(row, "Star", get(row, "CostStar", 3))), 3),
    })) : [
        { Id: 301, NeedStars: 3 },
        { Id: 601, NeedStars: 6 },
        { Id: 901, NeedStars: 9 },
    ];
    state._BuffChoices = choices;
    save_feature_state(conn, player_id, "bddinfo", state);
    return ok(buff_list);
}

function advanceBddAfterClaim(state) {
    const next_floor = state.Info.CurrFloor + 1;
    if (state.NodeInfo.every((node) => node.Passed) && _bdd_floor_exists(next_floor)) {
        _bdd_advance_floor(state);
    }
}

export function _bddinfo_selectbuff(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const buff_id = _as_int(_arg(data, 0), 1);
    const row = configRows("BddBuffShopRelation.json")
        .find((entry) => isRecord(entry) && _as_int(entry.ID) === buff_id)
        ?? state._BuffChoices?.[0] ?? {};
    const cost_star = _as_int(get(row, "needStars", get(row, "CostStar", 3)), 3);
    if (_as_int(state.Info.CanUseStarCount, 0) < cost_star) {
        return err("Không đủ sao để chọn bùa lợi!");
    }
    state.Info.CanUseStarCount -= cost_star;

    const attr_id = _as_int(get(row, "fightattrID", get(row, "AttrType", 431)), 431);
    const add_val = _as_int(get(row, "addValue", get(row, "AttrValue", 1000)), 1000);
    const existing = state.BuffInfo.find((buff) => _as_int(buff.FightattrId) === attr_id);
    if (existing) {
        existing.AddValue = _as_int(existing.AddValue) + add_val;
    } else {
        state.BuffInfo.push({ FightattrId: attr_id, AddValue: add_val });
    }

    state.Info.NeedSelectBuff = false;
    if (!state.Info.NeedDrawReward) advanceBddAfterClaim(state);
    save_feature_state(conn, player_id, "bddinfo", state);
    return ok({ BuffInfo: state.BuffInfo, Info: state.Info, NodeInfo: state.NodeInfo });
}

// Sức mạnh quái theo số sao, khớp mức chênh của lực chiến đề xuất trên màn hình.
const BDD_STAR_POWER = { 1: 1, 2: 1.09, 3: 1.24 };

function buildBddFightInfo(conn, player_id, node_id, star, ctx) {
    const fight = _build_fight_info(
        conn,
        player_id,
        apk_full_parity_engine.pick_authentic_enemy_model("bdd", node_id, get(ctx, "HERO_MODELS", {})),
        20 + Math.max(1, ((node_id % 100) + 100) % 100),
        10,
        node_id,
        ctx,
        {},
    );

    const power = BDD_STAR_POWER[star] ?? 1;
    if (power > 1 && Array.isArray(fight.EnemyList)) {
        for (const enemy of fight.EnemyList) {
            enemy.HP = Math.trunc(enemy.HP * power);
            enemy.AP = Math.trunc(enemy.AP * power);
            enemy.DEF = Math.trunc(enemy.DEF * power);
            enemy.MaxHP = enemy.HP;
            enemy.TotalHp = enemy.HP;
        }

        // FightObjs dùng chung enemy với EnemyList nên đã được scale một lần.
        const teamData = fight.FightObjs?.[0]?.TeamData?.[1];
        if (teamData) {
            teamData.Fap = fight.EnemyList.reduce(
                (sum, enemy) => sum + enemy.HP + enemy.AP * 10 + enemy.DEF * 10,
                0,
            );
        }
    }

    return fight;
}

export function _bddinfo_getfightinfo(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const node_id = _as_int(_arg(data, 0), state.NodeInfo[0].Id);
    const star = Math.max(1, Math.min(3, _as_int(_arg(data, 1), 1)));
    if (!state.NodeInfo.some((node) => _as_int(node.Id) === node_id)) {
        return err("Ải không tồn tại!");
    }
    return ok({ FightInfo: buildBddFightInfo(conn, player_id, node_id, star, ctx) });
}

function _bdd_take_feats(state, reward_groups) {
    let feats = 0;
    const grantGroups = structuredClone(reward_groups).filter((group) => {
        if (Array.isArray(group.PlayerAttr)) {
            group.PlayerAttr = group.PlayerAttr.filter((entry) => {
                if (entry?.ResourceTypeSub !== 1124) return true;
                feats += _as_int(entry.Num, _as_int(entry.Count));
                return false;
            });
            if (group.PlayerAttr.length === 0) delete group.PlayerAttr;
        }
        return Object.keys(group).length > 0;
    });
    return { grantGroups, feats };
}

function _clientWin(v) {
    if (v !== null && typeof v === "object") v = v.value;
    return v !== false && v !== 0 && v !== "false" && v !== "0";
}

function _bdd_first_pass_once(state, node_id, difficulty, claimed_floor) {
    const list = apk_full_parity_engine.resolve_bdd_first_pass_reward(node_id, difficulty);
    const paid = Math.floor(node_id / 100) <= claimed_floor || Boolean(state._KcNodes?.[node_id]);
    const res = paid ? list.filter((item) => item.ResourceTypeSub !== 1111) : list;
    if (res.some((item) => item.ResourceTypeSub === 1111)) {
        (state._KcNodes ??= {})[node_id] = true;
    }
    return res;
}

export function _bddinfo_fight(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const claimed_floor = state.Info.MaxThreeFloor;
    const node_id = _as_int(_arg(data, 0), state.NodeInfo[0].Id);
    const star = Math.max(1, Math.min(3, _as_int(_arg(data, 1), 3)));
    const target_node = state.NodeInfo.find((node) => _as_int(node.Id) === node_id);
    if (!target_node) {
        return err("Ải không tồn tại!");
    }
    if (!_clientWin(_arg(data, 2))) {
        return ok({
            IsSuccess: false,
            Statu: 0,
            BossInfo: { NodeId: node_id, Star: _as_int(target_node.StarCount) },
            Info: state.Info,
            NodeInfo: state.NodeInfo,
        });
    }
    if (Boolean(target_node.Passed) && _as_int(target_node.StarCount) >= star) {
        return ok({
            IsSuccess: true,
            Statu: 1,
            BossInfo: { NodeId: node_id, Star: _as_int(target_node.StarCount) },
            FightInfo: buildBddFightInfo(conn, player_id, node_id, star, ctx),
            Info: state.Info,
            NodeInfo: state.NodeInfo,
        });
    }

    const prev_star = _as_int(target_node.StarCount);
    const new_star = Math.max(prev_star, star);
    const delta_star = Math.max(0, new_star - prev_star);
    target_node.StarCount = new_star;
    target_node.Passed = true;

    const info = state.Info;
    info.StarCount += delta_star;
    bddTrackWeek(state, delta_star);
    info.CanUseStarCount += delta_star;
    info.MaxStarCount = Math.max(info.MaxStarCount, info.StarCount);
    state.Feats += 50;
    info.Feats = state.Feats;

    if (state.NodeInfo.every((node) => node.Passed)) {
        const floor_stars = state.NodeInfo.reduce((sum, node) => sum + _as_int(node.StarCount), 0);
        info.BeforeFloorStarCount = floor_stars;
        if (floor_stars >= 9) info.MaxThreeFloor = Math.max(info.MaxThreeFloor, info.CurrFloor);
        info.NeedDrawReward = true;
        info.NeedSelectBuff = true;
        _bdd_advance_floor(state);
    }

    const reward_flat = [
        ...apk_full_parity_engine.resolve_bdd_point_reward(node_id, star, false),
    ];
    for (let d = prev_star + 1; d <= new_star; d += 1) {
        reward_flat.push(..._bdd_first_pass_once(state, node_id, d, claimed_floor));
    }
    let reward_groups = apk_full_parity_engine.flat_list_to_grant_groups(reward_flat);
    if (reward_groups.length === 0) [reward_groups] = _make_reward_groups(5000, 0, 250);
    const { grantGroups, feats } = _bdd_take_feats(state, reward_groups);
    const avatar = grantGroups.some((group) => Object.values(group).some(hasEntries))
        ? _safe_grant(conn, player_id, grantGroups, ctx)
        : {};
    state.Feats += feats;
    info.Feats = state.Feats;
    state.BaseGetGameResourceList = reward_groups;
    save_feature_state(conn, player_id, "bddinfo", state);

    const fight_info = buildBddFightInfo(conn, player_id, node_id, star, ctx);
    return ok({
        IsSuccess: true,
        Statu: 1,
        TargetCsHp: [],
        IsTriggerTrader: 0,
        BossInfo: { NodeId: node_id, Star: star },
        FightInfo: fight_info,
        BaseGetGameResourceList: reward_groups,
        ExtraGetGameResource: [],
        Info: state.Info,
        NodeInfo: state.NodeInfo,
    }, avatar);
}

export function _bddinfo_onekeythreestar(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const info = state.Info;
    const claimed_floor = info.MaxThreeFloor;
    if (info.CurrFloor > info.MaxThreeFloor) {
        return err("Chưa từng hoàn thành tầng này với 3 sao!");
    }
    if (info.NeedDrawReward || info.NeedSelectBuff) {
        return err("Hãy xử lý phần thưởng và buff của tầng trước!");
    }
    if (state.NodeInfo.every((node) => _as_int(node.StarCount) >= 3)) {
        return err("Tầng này đã đạt đủ sao!");
    }
    let swept = 0;
    const first_pass_flat = [];
    for (const node of state.NodeInfo) {
        const prev_star = _as_int(node.StarCount);
        if (prev_star < 3) {
            const delta = 3 - prev_star;
            node.StarCount = 3;
            info.StarCount += delta;
            bddTrackWeek(state, delta);
            info.CanUseStarCount += delta;
            swept += 1;
            const node_id = _as_int(node.Id);
            for (let d = prev_star + 1; d <= 3; d += 1) {
                first_pass_flat.push(..._bdd_first_pass_once(state, node_id, d, claimed_floor));
            }
        }
        node.Passed = true;
    }

    info.MaxStarCount = Math.max(info.MaxStarCount, info.StarCount);
    info.BeforeFloorStarCount = 9;
    info.MaxThreeFloor = Math.max(info.MaxThreeFloor, info.CurrFloor);
    info.NeedDrawReward = true;
    info.NeedSelectBuff = true;
    _bdd_advance_floor(state);

    const reward_count = swept;
    state.Feats += 50 * reward_count;
    info.Feats = state.Feats;

    const [reward_groups] = _make_reward_groups(5000 * reward_count, 0, 200 * reward_count);
    const first_pass_groups = apk_full_parity_engine.flat_list_to_grant_groups(first_pass_flat);
    if (first_pass_groups.length > 0) {
        if (reward_groups.length === 0) {
            reward_groups.push(...first_pass_groups);
        } else {
            for (const [kind, entries] of Object.entries(first_pass_groups[0])) {
                (reward_groups[0][kind] ??= []).push(...entries);
            }
        }
    }
    const { grantGroups, feats } = _bdd_take_feats(state, reward_groups);
    const avatar = grantGroups.some((group) => Object.values(group).some(hasEntries))
        ? _safe_grant(conn, player_id, grantGroups, ctx)
        : {};
    state.Feats += feats;
    info.Feats = state.Feats;
    state.BoxGetGameResourceList = reward_groups;
    save_feature_state(conn, player_id, "bddinfo", state);
    return ok({
        Info: info,
        NodeInfo: state.NodeInfo,
        BoxGetGameResourceList: reward_groups,
        BaseGetGameResourceList: reward_groups,
    }, avatar);
}

export function _bddinfo_onekeymax(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const info = state.Info;
    const claimed_floor = info.MaxThreeFloor;
    if (info.NeedDrawReward || info.NeedSelectBuff) {
        return err("Hãy xử lý phần thưởng và buff của tầng trước!");
    }
    if (info.CurrFloor > info.MaxThreeFloor) {
        return err("Chưa từng hoàn thành tầng này với 3 sao!");
    }

    let swept = 0;
    const first_pass_flat = [];
    const box_groups = [];
    const floors = _bdd_floor_nodes_map();
    const tiers = configRows("BddRewardStarsRelation.json");
    const claims = state._BoxClaims ?? {};
    const legacy_ids = state._LegacyBoxRewardIds ?? info.BoxRewardIds.slice();

    while (
        swept < 200
        && info.CurrFloor <= info.MaxThreeFloor
        && _bdd_floor_exists(info.CurrFloor)
        && state.NodeInfo.some((node) => _as_int(node.StarCount) < 3 || !node.Passed)
    ) {
        const floor_id = info.CurrFloor;
        for (const node of state.NodeInfo) {
            const prev_star = Math.max(0, Math.min(3, _as_int(node.StarCount)));
            const delta = 3 - prev_star;
            node.StarCount = 3;
            node.Passed = true;
            info.StarCount = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, info.StarCount) + delta);
            bddTrackWeek(state, delta);
            info.CanUseStarCount = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, info.CanUseStarCount) + delta);
            const node_id = _as_int(node.Id);
            for (let d = prev_star + 1; d <= 3; d += 1) {
                first_pass_flat.push(..._bdd_first_pass_once(state, node_id, d, claimed_floor));
            }
        }

        info.BeforeFloorStarCount = 9;
        const claim_key = `${floor_id}:3`;
        const tier = tiers.find((row) =>
            _as_int(row?.floorModelID) === Math.min(floor_id, 60) && _as_int(row?.stars) === 3,
        );
        if (tier?.reward && !claims[claim_key] && !legacy_ids.some((id) =>
            id >= 11 ? Number(id) === floor_id : id > 0 && 11 + Math.floor((id - 1) / 3) === floor_id,
        )) {
            const groups = apk_full_parity_engine.flat_list_to_grant_groups(
                apk_full_parity_engine.resolve_bdd_star_box_reward(floor_id, 3),
            );
            if (groups.length > 0) {
                box_groups.push(...groups);
                state._LegacyBoxRewardIds = legacy_ids;
                state._BoxClaims = claims;
                claims[claim_key] = true;
                if (!info.BoxRewardIds.includes(floor_id)) info.BoxRewardIds.push(floor_id);
            }
        }

        _bdd_advance_floor(state);
        swept += 1;
    }

    info.NeedDrawReward = false;
    info.NeedSelectBuff = false;
    if (swept === 0) return err("Không có tầng nào để vượt nhanh!");

    info.MaxStarCount = Math.min(Number.MAX_SAFE_INTEGER, Math.max(info.MaxStarCount, info.StarCount));
    const [reward_groups] = _make_reward_groups(5000 * swept, 0, 200 * swept);
    const first_pass_groups = apk_full_parity_engine.flat_list_to_grant_groups(first_pass_flat);
    for (const group of [...first_pass_groups, ...box_groups]) {
        if (reward_groups.length === 0) {
            reward_groups.push(group);
        } else {
            for (const [kind, entries] of Object.entries(group)) {
                (reward_groups[0][kind] ??= []).push(...entries);
            }
        }
    }

    const { grantGroups, feats } = _bdd_take_feats(state, reward_groups);
    const avatar = grantGroups.some((group) => Object.values(group).some(hasEntries))
        ? _safe_grant(conn, player_id, grantGroups, ctx)
        : {};
    state.Feats = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, state.Feats + 50 * swept + feats));
    info.Feats = state.Feats;
    state.BoxGetGameResourceList = reward_groups;
    save_feature_state(conn, player_id, "bddinfo", state);
    return ok({
        Info: info,
        NodeInfo: state.NodeInfo,
        BuffInfo: state.BuffInfo,
        BoxGetGameResourceList: reward_groups,
        BaseGetGameResourceList: reward_groups,
    }, avatar);
}

export function _bddinfo_rewardbox(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const info = state.Info;
    const box_id = _as_int(_arg(data, 0), 0);
    const stars = _as_int(_arg(data, 1), 0);
    const floor_id = box_id >= 11 ? box_id : 11 + Math.floor((box_id - 1) / 3);
    const legacy_stars = !state._ClearedFloorStars && floor_id === info.CurrFloor - 1
        ? info.BeforeFloorStarCount : 0;
    const floor_stars = _as_int(state._ClearedFloorStars?.[floor_id] ?? legacy_stars);
    if (box_id < 1 || floor_stars <= 0 || floor_stars < stars) {
        return err("Chưa hoàn thành tầng này để mở rương!");
    }
    const tier = configRows("BddRewardStarsRelation.json").find((row) =>
        _as_int(row?.floorModelID) === Math.min(floor_id, 60) && _as_int(row?.stars) === stars,
    );
    if (!tier?.reward) {
        return err("Mốc sao nhận thưởng không hợp lệ!");
    }
    const claim_key = `${floor_id}:${stars}`;
    const claims = state._BoxClaims ?? {};
    const legacy_ids = state._LegacyBoxRewardIds ?? info.BoxRewardIds;
    if (claims[claim_key] || legacy_ids.some((id) =>
        id >= 11 ? Number(id) === floor_id : id > 0 && 11 + Math.floor((id - 1) / 3) === floor_id,
    )) {
        return err("Đã nhận hộp thưởng tầng này rồi!");
    }
    const reward_groups = apk_full_parity_engine.flat_list_to_grant_groups(
        apk_full_parity_engine.resolve_bdd_star_box_reward(floor_id, stars),
    );
    if (reward_groups.length === 0) return err("Không tìm thấy phần thưởng!");
    state._LegacyBoxRewardIds = legacy_ids.slice();
    state._BoxClaims = claims;
    claims[claim_key] = true;
    if (!info.BoxRewardIds.includes(box_id)) info.BoxRewardIds.push(box_id);
    info.NeedDrawReward = false;
    if (!info.NeedSelectBuff) advanceBddAfterClaim(state);

    const { grantGroups, feats } = _bdd_take_feats(state, reward_groups);
    const avatar = grantGroups.some((group) => Object.values(group).some(hasEntries))
        ? _safe_grant(conn, player_id, grantGroups, ctx)
        : {};
    state.Feats += feats;
    info.Feats = state.Feats;
    state.BoxGetGameResourceList = reward_groups;
    save_feature_state(conn, player_id, "bddinfo", state);
    return ok({
        BoxGetGameResourceList: reward_groups,
        BaseGetGameResourceList: reward_groups,
        Info: info,
        NodeInfo: state.NodeInfo,
    }, avatar);
}

let _bddRankCache = { at: 0, week: 0, rows: [] };

export function _bddinfo_ranking(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const now = nowTs();
    const wk = bddWeekKey(now);
    if (_bddRankCache.at === 0 || _bddRankCache.week !== wk || now - _bddRankCache.at >= 20) {
        const results = conn.execute(
            `SELECT player_id, MIN(CAST(json_extract(data_json,'$._WeekStars') AS INTEGER), MAX(COALESCE(CAST(json_extract(data_json,'$.Info.MaxStarCount') AS INTEGER),0), COALESCE(CAST(json_extract(data_json,'$.Info.StarCount') AS INTEGER),0))) AS maxStar
             FROM player_feature_state
             WHERE feature = 'bddinfo'
               AND CAST(json_extract(data_json,'$._WeekKey') AS INTEGER) = ?
               AND CAST(json_extract(data_json,'$._WeekStars') AS INTEGER) > 0
             ORDER BY maxStar DESC, CAST(json_extract(data_json,'$._WeekAt') AS INTEGER) ASC, player_id ASC LIMIT 50`,
            [wk],
        ).fetchall();
        const rows = [];
        for (const { player_id: rowPlayerId, maxStar } of results) {
            const i = rows.length + 1;
            try {
                const row = rpc_pvp_social._build_self_rank_row(conn, rowPlayerId, i, ctx);
                rows.push({ ...row, Rank: i, Star: maxStar, TotalStar: maxStar, Score: maxStar * 100, WeekStarCount: maxStar });
            } catch {
                continue;
            }
        }
        _bddRankCache = { at: now, week: wk, rows };
    }

    let ranks = _bddRankCache.rows;
    if (ranks.length === 0) {
        const row = rpc_pvp_social._build_self_rank_row(conn, player_id, 1, ctx);
        const maxStar = Number(state._WeekStars) || 0;
        ranks = [{ ...row, Rank: 1, Star: maxStar, TotalStar: maxStar, Score: maxStar * 100, WeekStarCount: maxStar }];
    }
    return ok(ranks);
}

function findBddShopItem(catalog, goods_id) {
    if (goods_id <= 0) return undefined;
    return catalog.find((item) => _as_int(item.Id) === goods_id || _as_int(item.GoodsId) === goods_id);
}

export function _bddinfo_buyshop(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const goods_id = _as_int(_arg(data, 0, 1));
    const count = Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, _as_int(_arg(data, 1), 1)));
    const catalog = hasEntries(state._WraithCatalog)
        ? state._WraithCatalog
        : apk_full_parity_engine.get_bdd_wraith_shop_catalog();
    const item = findBddShopItem(catalog, goods_id);
    if (!item) return err("Vật phẩm không tồn tại");

    const shop_id = _as_int(item.Id, goods_id);
    let daily_buy;
    if (!temp_unlimited_config.is_unlimited()) {
        const row = configRows("BddWraithShopRelation.json").find(r => _as_int(r?.ID) === shop_id);
        if (row && _as_int(row.perMaxNum) === 0 && _as_int(row.totalMaxNum) === 0) {
            const day = Math.floor((_now_ts() + 7 * 3600) / 86400);
            const d = state._DailyBuy && state._DailyBuy.Day === day ? state._DailyBuy : { Day: day, Count: 0 };
            if (count > 1 || d.Count + count > 1) return err("Mỗi ngày chỉ được đổi 1 món trong cửa hàng này!");
            daily_buy = d;
        }
    }

    let record = state.BuyShopInfo.find((entry) => _as_int(entry.ShopId) === shop_id);
    if (!record) {
        record = { ShopId: shop_id, TodayBuyCount: 0, TotalBuyCount: 0 };
        state.BuyShopInfo.push(record);
    }

    const price = _as_int(get(item, "NeedFeats", get(item, "Price", 100)), 100) * count;
    if (state.Feats < price) return err("Không đủ Công Huân");
    const max_buy = _as_int(item.MaxBuyCount, 99);
    if (!temp_unlimited_config.is_unlimited() && max_buy > 0 && record.TotalBuyCount + count > max_buy) {
        return err("Đã đạt giới hạn mua");
    }

    state.Feats -= price;
    state.Info.Feats = state.Feats;
    record.TodayBuyCount += count;
    record.TotalBuyCount += count;
    if (daily_buy) {
        daily_buy.Count += count;
        state._DailyBuy = daily_buy;
    }

    const reward_groups = apk_full_parity_engine.build_shop_item_grant_groups(item, count);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "bddinfo", state);
    return ok({ BuyShopInfo: state.BuyShopInfo, Feats: state.Feats }, avatar);
}

export function _bddinfo_equipshopinfo(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    return ok({ EquipShopInfo: get(state, "EquipShopInfo", []), Feats: state.Feats });
}

export function _bddinfo_equipshopexchange(conn, player_id, data, ctx) {
    const state = loadBdd(conn, player_id, ctx);
    const goods_id = _as_int(_arg(data, 0, 1));
    const raw_second = _arg(data, 1);
    const mat_ids = Array.isArray(raw_second) ? raw_second.filter(hasEntries).map(String) : [];
    const count = Array.isArray(raw_second)
        ? 1
        : Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, _as_int(raw_second, 1)));
    const shop = get(state, "EquipShopInfo", []);
    const item = findBddShopItem(shop, goods_id);
    if (!item) return err("Vật phẩm không tồn tại");
    if (_as_int(state.Info.StarCount) < _as_int(item.NeedStar)) {
        return err("Không đủ sao để đổi vật phẩm!");
    }

    const price = _as_int(get(item, "NeedFeats", get(item, "Price", 200)), 200) * count;
    if (state.Feats < price) return err("Không đủ Công Huân");
    const cur_buy = _as_int(get(item, "BuyCount", get(item, "Num", 0)));
    if (!temp_unlimited_config.is_unlimited() && cur_buy + count > get(item, "MaxBuyCount", 99)) {
        return err("Đã đạt giới hạn đổi");
    }

    // Đồ nộp phải đúng loại và đủ bậc (trước đây không kiểm tra, nhận bậc thấp cũng đổi được).
    const shopRow = apk_full_parity_engine.resolve_bdd_equip_shop_row(item.Id ?? goods_id);
    if (shopRow && shopRow.needModelId > 0 && !temp_unlimited_config.is_unlimited()) {
        const needTotal = shopRow.needNum * count;
        const counted = new Map();
        for (const id of mat_ids) counted.set(String(id), (counted.get(String(id)) || 0) + 1);
        let valid = 0;
        for (const [eid, qty] of counted) {
            const er = conn.execute(
                "SELECT equip_model_id, step, stack_num FROM player_equips WHERE id = ? AND player_id = ?",
                [eid, player_id],
            ).fetchone();
            if (!er) continue;
            if (_as_int(er.equip_model_id ?? er[0]) !== shopRow.needModelId) continue;
            if (_as_int(er.step ?? er[1]) < shopRow.needStep) continue;
            valid += Math.min(qty, Math.max(1, _as_int(er.stack_num ?? er[2], 1)));
        }
        if (valid < needTotal) return err("Đồ nộp chưa đủ bậc hoặc sai loại!");
    }

    const consumeAv = {};
    if (mat_ids.length > 0) {
        const qtyMap = aggregateConsumeQuantities(mat_ids);
        consumeStackedEntityBatch(conn, player_id, "Equip", qtyMap, { avatar: consumeAv });
    }

    state.Feats -= price;
    state.Info.Feats = state.Feats;
    item.BuyCount = cur_buy + count;
    item.Num = item.BuyCount;

    // Nhận ĐỦ mọi vật phẩm của dòng đổi (vd: đồ chính + 5 món đi kèm), không chỉ món đầu.
    const reward_groups = shopRow && shopRow.output.length > 0
        ? apk_full_parity_engine.flat_list_to_grant_groups(
            shopRow.output.map((entry) => ({
                ...entry,
                Num: Math.min(Number.MAX_SAFE_INTEGER, _as_int(entry.Num ?? entry.Count ?? 1, 1) * count),
                ...(entry.Count !== undefined ? { Count: Math.min(Number.MAX_SAFE_INTEGER, _as_int(entry.Count, 1) * count) } : {}),
            })),
        )
        : apk_full_parity_engine.build_shop_item_grant_groups(item, count);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    if (consumeAv.EquipInfo) {
        avatar.EquipInfo = [...(avatar.EquipInfo || []), ...consumeAv.EquipInfo];
    }
    save_feature_state(conn, player_id, "bddinfo", state);
    return ok({
        EquipShopInfo: shop,
        Feats: state.Feats,
        BaseGetGameResourceList: reward_groups,
    }, avatar);
}

function crusadeEvent(id, node_id, crusade_id, event_type, now, reward_gold) {
    return {
        Id: id,
        EventId: id,
        NodeId: node_id,
        CrusadeId: crusade_id,
        EventType: event_type,
        Status: 1,
        IsReceive: 0,
        CreateTime: now,
        RewardGold: reward_gold,
    };
}

export function _default_crusade_state() {
    const friends = rank_fixtures().slice(0, 4).map((row) => ({
        PlayerId: row.PlayerId,
        FriendId: row.PlayerId,
        Name: row.Name,
        HeadImageId: row.HeadImageId,
        Lv: row.Lv,
        FAP: row.FAP,
        IsFire: 1,
        NodeId: row.Rank,
        HelpCount: 0,
    }));
    return {
        CrusadeInfo: {
            TerritoryList: Array.from({ length: 6 }, (_, index) => ({
                Id: index + 1,
                NodeId: index + 1,
                CrusadeId: index + 1,
                Status: index === 0 ? 1 : 0,
                IsUnlock: index === 0 ? 1 : 0,
                HeroId: "",
                HeroModelId: 0,
                PatrolType: 0,
                PatrolHours: 0,
                EndTime: 0,
                IsFire: 0,
                HasReward: 0,
            })),
            TotalPatrolTime: 0,
            HelpNum: 5,
            RemainFireOutCount: 5,
            OutfireCount: 5,
        },
        CrusadeEventInfo: [crusadeEvent(1, 1, 1, 1, _now_ts(), 3000)],
        FriendsFireInfo: friends,
    };
}

export function _normalize_crusade_state(state) {
    const info = get(state, "CrusadeInfo", {});
    state.CrusadeInfo = info;
    const help_num = _as_int(get(info, "OutfireCount", get(info, "HelpNum", get(info, "RemainFireOutCount", 5))), 5);
    info.OutfireCount = get(info, "OutfireCount", help_num);
    info.HelpNum = get(info, "HelpNum", help_num);
    info.RemainFireOutCount = get(info, "RemainFireOutCount", help_num);
    return state;
}

function loadCrusade(conn, player_id) {
    return load_feature_state(conn, player_id, "crusadeinfo", _default_crusade_state);
}

function findTerritory(state, node_id) {
    const territories = state.CrusadeInfo.TerritoryList;
    return territories.find((territory) => _as_int(territory.NodeId) === node_id) ?? null;
}

export function _crusadeinfo_getinfo(conn, player_id, data, ctx) {
    const state = _normalize_crusade_state(loadCrusade(conn, player_id));
    return ok({
        CrusadeInfo: state.CrusadeInfo,
        CrusadeEventInfo: state.CrusadeEventInfo,
        FriendsFireInfo: state.FriendsFireInfo,
    });
}

export function _crusadeinfo_friendsinfo(conn, player_id, data, ctx) {
    const state = loadCrusade(conn, player_id);
    return ok({ FriendsFireInfo: state.FriendsFireInfo });
}

export function _crusadeinfo_heropatrol(conn, player_id, data, ctx) {
    const state = loadCrusade(conn, player_id);
    const node_id = _as_int(_arg(data, 0), 1);
    const hero_arg = _arg(data, 1, "");
    const patrol_type = _as_int(_arg(data, 2), 1);
    const hours = Math.max(4, Math.min(12, patrol_type * 4));

    const heroes = _load_player_heroes(conn, player_id);
    const requested_hero_id = _as_str(hero_arg);
    const hero = requested_hero_id
        ? heroes.find((entry) => String(entry.Id) === requested_hero_id || String(entry.HeroModelId) === requested_hero_id)
        : heroes[0];
    const target = findTerritory(state, node_id);
    if (!target) {
        return err("Lãnh địa không tồn tại!");
    }
    if (requested_hero_id && !hero) {
        return err("Anh hùng không thuộc người chơi!");
    }
    if (_as_int(target.IsUnlock) === 0) {
        return err("Lãnh địa chưa được mở khóa!");
    }
    if (_as_int(target.Status, 0) === 2 && _as_int(target.EndTime, 0) > _now_ts()) {
        return err("Lãnh địa này đang trong thời gian tuần tra!");
    }
    Object.assign(target, {
        Status: 2,
        IsUnlock: 1,
        HeroId: hero?.Id ?? requested_hero_id,
        HeroModelId: hero?.HeroModelId ?? heroes[0].HeroModelId,
        PatrolType: patrol_type,
        PatrolHours: hours,
        EndTime: _now_ts() + hours * 3600,
        HasReward: 1,
    });

    const hasOpenPatrolEv = Array.isArray(state.CrusadeEventInfo) && state.CrusadeEventInfo.some(
        (ev) => _as_int(ev.NodeId, 0) === _as_int(target.NodeId, 0) && _as_int(ev.Status, 0) === 2,
    );
    if (!hasOpenPatrolEv) {
        const event_id = nextId(state.CrusadeEventInfo);
        state.CrusadeEventInfo.push(
            crusadeEvent(event_id, target.NodeId, target.CrusadeId, 2, _now_ts(), 4000),
        );
    }
    save_feature_state(conn, player_id, "crusadeinfo", state);
    return ok({ CrusadeInfo: state.CrusadeInfo, CrusadeEventInfo: state.CrusadeEventInfo });
}

export function _crusadeinfo_refreshinfoforone(conn, player_id, data, ctx) {
    const state = loadCrusade(conn, player_id);
    const node_id = _as_int(_arg(data, 0), 1);
    const target = findTerritory(state, node_id);
    if (!target) return err("Lãnh địa không tồn tại!");
    const event = state.CrusadeEventInfo.find((entry) => _as_int(entry.NodeId) === node_id);
    if (!event) {
        state.CrusadeEventInfo.push(
            crusadeEvent(nextId(state.CrusadeEventInfo), node_id, target.CrusadeId, 1, _now_ts(), 3000),
        );
    } else if (_as_int(event.IsReceive) === 0) {
        event.CreateTime = _now_ts();
    }
    save_feature_state(conn, player_id, "crusadeinfo", state);
    return ok({ CrusadeEventInfo: state.CrusadeEventInfo });
}

function buildCrusadeFightInfo(conn, player_id, node_id, ctx) {
    return _build_fight_info(
        conn,
        player_id,
        apk_full_parity_engine.pick_authentic_enemy_model("crusade", node_id, get(ctx, "HERO_MODELS", {})),
        22 + node_id * 3,
        11,
        node_id,
        ctx,
    );
}

export function _crusadeinfo_getfightinfo(conn, player_id, data, ctx) {
    const node_id = _as_int(_arg(data, 0), 1);
    const state = loadCrusade(conn, player_id);
    if (!findTerritory(state, node_id)) return err("Lãnh địa không tồn tại!");
    return ok({ FightInfo: buildCrusadeFightInfo(conn, player_id, node_id, ctx) });
}

export function _crusadeinfo_fight(conn, player_id, data, ctx) {
    const state = loadCrusade(conn, player_id);
    const node_id = _as_int(_arg(data, 0), 1);
    const target = findTerritory(state, node_id);
    if (!target) {
        return err("Lãnh địa không tồn tại!");
    }
    const first_conquest = _as_int(target.IsUnlock) === 0 && _as_int(target.Status) === 0;
    let reward_groups = [];
    if (first_conquest) {
        target.IsUnlock = 1;
        target.Status = 1;
        target.HasReward = 1;
        const pending = state.CrusadeEventInfo.some((event) =>
            _as_int(event.NodeId) === node_id && _as_int(event.IsReceive) === 0
            && _as_int(event.EventType) !== 2,
        );
        if (!pending) {
            state.CrusadeEventInfo.push(
                crusadeEvent(nextId(state.CrusadeEventInfo), node_id, target.CrusadeId, 1, _now_ts(), 3000),
            );
        }
        [reward_groups] = _make_reward_groups(4000, 0, 150);
    }
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "crusadeinfo", state);

    const fight_info = buildCrusadeFightInfo(conn, player_id, node_id, ctx);
    return ok({
        CrusadeInfo: _normalize_crusade_state(state).CrusadeInfo,
        CrusadeEventInfo: state.CrusadeEventInfo,
        FightInfo: fight_info,
        IsSuccess: "True",
        BaseGetGameResourceList: reward_groups,
    }, avatar);
}

export function _crusadeinfo_receiveeventreward(conn, player_id, data, ctx) {
    const state = loadCrusade(conn, player_id);
    const node_id = _as_int(_arg(data, 0), 1);
    const target = findTerritory(state, node_id);
    if (!target) return err("Lãnh địa không tồn tại!");

    const events = state.CrusadeEventInfo.filter((event) => _as_int(event.NodeId) === node_id);
    const patrol = _as_int(target.Status) === 2;
    const patrol_ready = patrol && _as_int(target.EndTime) <= _now_ts();
    const event = events.find((entry) => _as_int(entry.IsReceive) === 0
        && (_as_int(entry.EventType) !== 2 || patrol_ready));
    const legacy_pending = events.length === 0 && _as_int(target.HasReward) > 0
        && (!patrol || patrol_ready);
    if (!event && !legacy_pending) return err("Không có sự kiện chờ nhận thưởng!");

    if (event) {
        event.IsReceive = 1;
    } else {
        const claimed = crusadeEvent(nextId(state.CrusadeEventInfo), node_id, target.CrusadeId, 1, _now_ts(), 3000);
        claimed.IsReceive = 1;
        state.CrusadeEventInfo.push(claimed);
    }
    if (patrol_ready && (!event || _as_int(event.EventType) === 2)) target.Status = 1;
    if (_as_int(target.Status) !== 2) target.HasReward = 0;

    const [reward_groups] = _make_reward_groups(5000, 20);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "crusadeinfo", state);
    return ok({
        CrusadeInfo: state.CrusadeInfo,
        CrusadeEventInfo: state.CrusadeEventInfo,
        BaseGetGameResourceList: reward_groups,
    }, avatar);
}

export function _crusadeinfo_friendfireout(conn, player_id, data, ctx) {
    const raw_friend_id = _arg(data, 0);
    if (raw_friend_id !== null && typeof raw_friend_id === "object") {
        return err("ID bạn bè không hợp lệ!");
    }
    const friend_arg = _as_str(raw_friend_id);
    const state = _normalize_crusade_state(loadCrusade(conn, player_id));
    const info = state.CrusadeInfo;
    const cur_count = Math.max(0, _as_int(get(info, "OutfireCount", info.HelpNum), 5));
    if (cur_count <= 0) {
        return err("Đã hết lượt dập lửa trợ giúp hôm nay!");
    }
    let extinguished = false;
    for (const friend of state.FriendsFireInfo) {
        if (!friend_arg || friend.PlayerId === friend_arg || friend.FriendId === friend_arg) {
            if (_as_int(friend.IsFire, 0) !== 1) {
                if (friend_arg) return err("Bạn bè này không có lãnh địa đang cháy!");
                continue;
            }
            friend.IsFire = 0;
            friend.HelpCount = _as_int(friend.HelpCount) + 1;
            extinguished = true;
            break;
        }
    }
    if (!extinguished) {
        return err("Không có lãnh địa bạn bè nào đang cần dập lửa!");
    }

    const new_count = Math.max(0, cur_count - 1);
    info.HelpNum = new_count;
    info.RemainFireOutCount = new_count;
    info.OutfireCount = new_count;

    const [reward_groups] = _make_reward_groups(2000);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "crusadeinfo", state);
    return ok({
        IsSuccess: "True",
        FriendsFireInfo: state.FriendsFireInfo,
        CrusadeInfo: info,
        BaseGetGameResourceList: reward_groups,
    }, avatar);
}
