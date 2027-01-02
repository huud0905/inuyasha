/** RPC handlers for PvE, dungeon, territory, and expedition features. */

import * as _part1 from "./rpc_pve_dungeons_part1.js";
import { scaleAttr, welfareTimes } from "./event_effects.js";
import { loadCfg, nowTs, uuid4 } from "./runtime_env.js";

import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as mp from "./multiplayer_store.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import { buildTeamSideFighters } from "./rpc_economy_shops.js";
import { kc2027On } from "./kc_2027.js";
import { addKcBonus, kcInfo, kcNote } from "./kc_bonus.js";

import {
    err,
    get_wallet_balance,
    grant_reward_list,
    load_feature_state,
    ok,
    rank_fixtures,
    save_feature_state,
    spend_currency,
    spend_resource_str,
    spend_wallet,
} from "./rpc_common.js";
import { mergeAvatars } from "./avatar_merge.js";

export const FIGHT_VERIFY_TOLERANCE = 1.5;

const {
    _arg,
    _as_int,
    _as_str,
    _today_str,
    _now_ts,
    _safe_grant,
    _load_player_summary,
    _load_player_heroes,
    _mode_for_battle_type,
    _build_fight_info,
    _resource_entry,
    _make_reward_groups,
    _battle_getsays,
    _barragepve_getlast,
    _barragepve_send,
    _bddinfo_info,
    _bddinfo_reset,
    _bddinfo_getbuffs,
    _bddinfo_selectbuff,
    _bddinfo_getfightinfo,
    _bddinfo_fight,
    _bddinfo_onekeythreestar,
    _bddinfo_onekeymax,
    _bddinfo_rewardbox,
    _bddinfo_ranking,
    _bddinfo_buyshop,
    _bddinfo_equipshopinfo,
    _bddinfo_equipshopexchange,
    _crusadeinfo_getinfo,
    _crusadeinfo_friendsinfo,
    _crusadeinfo_heropatrol,
    _crusadeinfo_refreshinfoforone,
    _crusadeinfo_getfightinfo,
    _crusadeinfo_fight,
    _crusadeinfo_receiveeventreward,
    _crusadeinfo_friendfireout,
} = _part1;

// Keep references to imported runtime/engine bindings used by shared parity conventions
void nowTs;
void uuid4;
void apk_config_engine;
void grant_reward_list;

const _BDD_PROTAGONIST_AND_CN_MODELS = _part1._BDD_PROTAGONIST_AND_CN_MODELS || new Set([
    12010001, 12010002, 12010003, 12010004, 12010005, 12010006, 12010007, 12010008, 12010009,
    12010010, 12010011, 12010012, 12010013, 12010014, 12010015, 12010016, 12010017, 12010018, 12010019,
    12015019, 12015020, 12015021,
]);

function _isPlainObject(val) {
    return val !== null && typeof val === "object" && !Array.isArray(val);
}

// ---------------------------------------------------------------------------
// 5. GGZJ (8 methods — Quá Quan Trảm Tướng / Dũng Sông Kho Báu)
// ---------------------------------------------------------------------------

const _GGZJ_SYSTEM_HEROES = [12013003, 12013004, 12013005, 12012003, 12012004, 12012005, 12011002, 12011003, 12011004];
const _GGZJ_SYSTEM_HEROES_SET = new Set(_GGZJ_SYSTEM_HEROES);

let _ggzj_relation_cache = null;
function _get_ggzj_system_relation(lv, type_id, model_id) {
    if (!_ggzj_relation_cache) {
        _ggzj_relation_cache = new Map();
        const items = loadCfg("GgzjSystemHeroRelation.json")?.items;
        const walk = (node) => {
            if (!node || typeof node !== "object") return;
            if (Array.isArray(node)) {
                for (const el of node) walk(el);
            } else if (node.LV !== undefined && node.typeID !== undefined) {
                _ggzj_relation_cache.set(`${node.LV}_${node.typeID}_${node.heroModelID}`, node);
            } else {
                for (const v of Object.values(node)) walk(v);
            }
        };
        walk(items);
    }
    return _ggzj_relation_cache.get(`${lv}_${type_id}_${model_id}`) || null;
}
const _GGZJ_SERVERS = ["Hòa Bình S1", "Chiến Quốc S2", "Bồng Lai S3", "Thiết Toái S4", "Thiên Sinh S5"];
const _GGZJ_CURVE = 2;
const _GGZJ_EMPTY_TARGET = {
    NodeId: 0,
    Lv: 0,
    Name: "",
    ServerName: "",
    FAP: 0,
    HeroModelId: 12010001,
    FashionModelId: 0,
    PVPInterLv: 0,
    SlotFormationInfo: [],
    Curve: _GGZJ_CURVE,
};

function _default_ggzj_npcs() {
    const npcs = [];
    for (const row of rank_fixtures() || []) {
        npcs.push({
            Id: row.Rank,
            StageId: row.Rank,
            PlayerId: row.PlayerId,
            Name: row.Name,
            HeadImageId: row.HeadImageId,
            Lv: row.Lv,
            FAP: row.FAP,
            GuildName: row.GuildName,
            SlotHeroModelIdList: row.SlotHeroModelIdList,
            IsPass: 0,
        });
    }
    return npcs;
}

function _default_ggzj_hire_list() {
    return [12013003, 12013004, 12013005, 12011005].map((model_id, i) => {
        const idx = i + 1;
        return {
            Id: `88000000-0000-0000-0000-${String(idx).padStart(12, "0")}`,
            HeroModelId: model_id,
            Lv: 35 + idx * 2,
            Step: 3 + (idx % 3),
            FSP: 4500 + idx * 600,
            FAP: 4500 + idx * 600,
            SPEED: 130 + idx * 5,
            IsHired: 0,
        };
    });
}

function _get_player_lv_and_fap(conn, player_id) {
    try {
        const row = conn.execute(
            "SELECT lv, fap FROM players WHERE player_id = ?",
            [player_id],
        ).fetchone();
        if (row) {
            const rawLv = Array.isArray(row) ? row[0] : (row.lv ?? row[0]);
            const rawFap = Array.isArray(row) ? row[1] : (row.fap ?? row[1]);
            return [Math.max(1, _as_int(rawLv, 30)), Math.max(1000, _as_int(rawFap, 12000))];
        }
    } catch (_e) {
        // ignore
    }
    return [30, 12000];
}

function _pick_ggzj_opponent(conn, player_id, node_id, offset, ctx, avoid) {
    let rows;
    try {
        const sql = "SELECT player_id, player_name, lv, fap, head_image_id FROM players WHERE player_id != ? AND fap > 0";
        const rawRows = conn.execute(sql, [player_id]).fetchall();
        rows = (rawRows || []).map((r) => {
            const pid = Array.isArray(r) ? r[0] : (r.player_id ?? r[0]);
            const pname = Array.isArray(r) ? r[1] : (r.player_name ?? r[1]);
            const lv = Array.isArray(r) ? r[2] : (r.lv ?? r[2]);
            const fap = Array.isArray(r) ? r[3] : (r.fap ?? r[3]);
            const head = Array.isArray(r) ? r[4] : (r.head_image_id ?? r[4]);
            return { player_id: pid, player_name: pname, lv, fap: _as_int(fap, 0), head_image_id: head };
        }).filter((r) => {
            const sId = String(r.player_id ?? "");
            const sName = String(r.player_name ?? "").trim();
            return sName.length > 0 && !sId.startsWith("9");
        });
    } catch (_e) {
        return null;
    }

    if (!rows || rows.length === 0) {
        return null;
    }

    const [, player_fap] = _get_player_lv_and_fap(conn, player_id);
    const clamped_node = Math.min(15, Math.max(1, node_id));
    const goal = player_fap * (0.60 + 0.35 * (clamped_node - 1) / 14);

    const allowed = rows.filter((r) => r.fap <= player_fap * 1.05);
    if (allowed.length === 0) {
        return null;
    }

    allowed.sort((a, b) => (
        (Math.abs(a.fap - goal) - Math.abs(b.fap - goal))
        || String(a.player_id).localeCompare(String(b.player_id))
    ));

    const avoidSet = new Set((Array.isArray(avoid) ? avoid : []).map(String));
    const near = allowed.filter((r) => r.fap >= goal * 0.7 && r.fap <= goal * 1.1);
    const fresh = near.filter((r) => !avoidSet.has(String(r.player_id)));

    let pool;
    let start = 0;
    if (near.length > 0) {
        pool = fresh.length > 0 ? fresh : near;
        start = Math.abs(offset) % Math.min(5, pool.length);
    } else {
        pool = allowed;
    }

    for (let i = 0; i < pool.length; i++) {
        const row = pool[(start + i) % pool.length];
        const team = buildTeamSideFighters(conn, row.player_id, ctx, true);
        if (team && team.hasRealTeam) {
            return { row, team };
        }
    }
    if (pool !== allowed) {
        for (let i = 0; i < allowed.length; i++) {
            const row = allowed[i];
            const team = buildTeamSideFighters(conn, row.player_id, ctx, true);
            if (team && team.hasRealTeam) {
                return { row, team };
            }
        }
    }
    return null;
}

function _build_ggzj_target(conn, player_id, node_id, offset = 0, ctx = null, avoid = []) {
    if (node_id <= 0) {
        return { ..._GGZJ_EMPTY_TARGET, Curve: _GGZJ_CURVE, SlotFormationInfo: [] };
    }
    const opp = _pick_ggzj_opponent(conn, player_id, node_id, offset, ctx, avoid);
    if (opp) {
        const { row, team } = opp;
        let heroModelId = 12010001;
        const fighters = Array.isArray(team.fighters) ? team.fighters : [];
        for (const f of fighters) {
            if (f && f.HeroModelId) {
                heroModelId = f.HeroModelId;
                break;
            }
        }
        const slots6 = Array.isArray(team.slots6) ? team.slots6 : [];
        const fapPerFighter = Math.floor(_as_int(row.fap, 0) / Math.max(1, fighters.length));
        const slot_formation = [];
        for (let i = 0; i < 6; i++) {
            const s = slots6[i];
            if (s && s.HeroModelId) {
                slot_formation.push({
                    Formation: i + 1,
                    HeroModelId: s.HeroModelId,
                    Step: _as_int(s.Step, 0),
                    Lv: _as_int(s.Lv, 1),
                    FAP: fapPerFighter,
                });
            }
        }
        return {
            NodeId: node_id,
            OpponentId: String(row.player_id),
            Lv: _as_int(row.lv, 1),
            Name: String(row.player_name),
            ServerName: "Máy chủ S" + (parseInt(String(row.player_id).slice(0, 3), 10) || 1),
            FAP: _as_int(row.fap, 0),
            HeroModelId: heroModelId,
            FashionModelId: 0,
            PVPInterLv: 0,
            SlotFormationInfo: slot_formation,
            Curve: _GGZJ_CURVE,
        };
    }
    const rawFixtures = rank_fixtures();
    const fixtures = (Array.isArray(rawFixtures) && rawFixtures.length > 0) ? rawFixtures : [
        {
            Name: "InuYasha Bot",
            HeadImageId: 12011005,
            Lv: 25,
            FAP: 8000,
            SlotHeroModelIdList: [{ HeroModelId: 12011005 }, { HeroModelId: 12011004 }, { HeroModelId: 12012005 }],
        },
    ];
    const baseIdx = (((node_id - 1 + offset) % fixtures.length) + fixtures.length) % fixtures.length;
    const base = fixtures[baseIdx];
    const [player_lv, player_fap] = _get_player_lv_and_fap(conn, player_id);
    const models = (_isPlainObject(ctx) ? ctx.HERO_MODELS : null) || {};

    // Smooth, winnable stage progression from stage 1 to 15
    const stage_ratio = 0.45 + 0.04 * (node_id - 1);
    const target_lv = Math.max(10, Math.min(100, Math.round(player_lv * (0.7 + 0.025 * node_id))));
    const target_fap = Math.max(1800, Math.round(player_fap * stage_ratio) + offset * 173);

    let wave_models = [];
    if (_isPlainObject(models) && Object.keys(models).length > 0) {
        try {
            const wave = apk_full_parity_engine.build_mode_enemy_wave(
                "teambattle",
                node_id + offset * 7,
                models,
                target_lv,
                6,
                false,
            );
            wave_models = (Array.isArray(wave) ? wave : [])
                .map((w) => _as_int(w && w.HeroModelId, 0))
                .filter((id) => id > 0);
        } catch (_e) {
            wave_models = [];
        }
    }
    if (wave_models.length === 0) {
        const slotHeroList = Array.isArray(base.SlotHeroModelIdList) ? base.SlotHeroModelIdList : [];
        wave_models = slotHeroList.map((item) => _as_int(item && item.HeroModelId, 12011005));
        if (wave_models.length === 0) {
            wave_models = [12011005, 12011004, 12012005, 12011002];
        }
    }

    const slot_count = Math.min(6, Math.max(3, wave_models.length));
    const per_fap = Math.max(400, Math.floor(target_fap / slot_count));
    const slot_formation = [];
    for (let idx = 0; idx < slot_count; idx++) {
        const hmid = wave_models[idx % wave_models.length];
        slot_formation.push({
            Formation: idx + 1,
            HeroModelId: hmid,
            Step: Math.min(8, Math.floor(node_id / 3)),
            Lv: target_lv,
            FAP: per_fap,
        });
    }

    const suffix = offset > 0 ? ` #${offset + 1}` : "";
    const srvIdx = (((node_id + offset) % _GGZJ_SERVERS.length) + _GGZJ_SERVERS.length) % _GGZJ_SERVERS.length;
    return {
        NodeId: node_id,
        OpponentId: "",
        Lv: target_lv,
        Name: `${base.Name || "Yêu Quái"}${suffix}`,
        ServerName: _GGZJ_SERVERS[srvIdx],
        FAP: target_fap,
        HeroModelId: slot_formation[0].HeroModelId,
        FashionModelId: 0,
        PVPInterLv: 0,
        SlotFormationInfo: slot_formation,
        Curve: _GGZJ_CURVE,
    };
}

function _normalize_ggzj_state(conn, player_id, state, ctx = null) {
    let changed = !_isPlainObject(state);
    const s = _isPlainObject(state) ? { ...state } : {};

    // Daily reset (UTC+7): Quá Quan Trảm Tướng / Kho Vàng progress restarts every day
    const _ggzjDay = Math.floor((Math.floor(Date.now() / 1000) + 7 * 3600) / 86400);
    if (s.ResetDay !== _ggzjDay) {
        s.ResetDay = _ggzjDay;
        changed = true;
        if ("NodeId" in s || "CurrStage" in s) {
            s.NodeId = 1;
            s.CurrStage = 1;
            s.BoxProcess = 0;
            s.FightCount = 0;
            s.ShareType = 0;
            s.HeroModelId = 0;
            s.HeroLv = 0;
            s.ReceivedBoxes = [];
            s.ClearanceRewardFlag = 0;
            s.IsReceiveClearanceRewards = false;
            s.ResetCount = 1;
            s.LeftResetCount = 1;
            s.HeroHpList = [];
            s.NpcInfo = _default_ggzj_npcs();
            s.HireHeroList = _default_ggzj_hire_list();
            delete s.Target;
            delete s.BeatenIds;
        }
    }

    if (!("NodeId" in s)) {
        s.NodeId = _as_int(s.CurrStage, 1);
        changed = true;
    }
    let node_id = _as_int(s.NodeId, 1);
    if (node_id < 0 || node_id > 15) {
        node_id = 1;
        s.NodeId = 1;
        changed = true;
    }

    const defaults = {
        MaxStage: 15,
        BoxProcess: 0,
        FightCount: 0,
        ShareType: 0,
        ShareId: "00000000-0000-0000-0000-000000000000",
        HeroModelId: 0,
        HeroLv: 0,
        IsReceiveClearanceRewards: Boolean(s.ClearanceRewardFlag || 0),
        ReceivedBoxes: [],
        ClearanceRewardFlag: 0,
        ResetCount: 1,
        LeftResetCount: 1,
        Formation: [1, 2, 3, 4, 5, 6, 7],
        HireHeroList: _default_ggzj_hire_list(),
        HeroHpList: [],
    };
    for (const [k, v] of Object.entries(defaults)) {
        if (!(k in s) || s[k] === null || s[k] === undefined) {
            s[k] = v;
            changed = true;
        }
    }

    if ((s.ShareType ?? 0) === 2 || (s.ShareType ?? 0) === 3) {
        const lv = Math.max(1, Math.min(120, _as_int(s.HeroLv, 30)));
        if (s.HeroLv !== lv) {
            s.HeroLv = lv;
            changed = true;
        }
        if (!_GGZJ_SYSTEM_HEROES_SET.has(_as_int(s.HeroModelId, 0))) {
            s.HeroModelId = _GGZJ_SYSTEM_HEROES[0];
            changed = true;
        }
    }

    const form_list = Array.isArray(s.Formation) ? [...s.Formation] : [];
    while (form_list.length < 7) {
        const used = new Set(form_list);
        let next_slot = form_list.length + 1;
        for (let x = 1; x <= 7; x++) {
            if (!used.has(x)) {
                next_slot = x;
                break;
            }
        }
        form_list.push(next_slot);
        changed = true;
    }
    s.Formation = form_list.slice(0, 7);
    for (let i = 1; i <= 7; i++) {
        const key = `Formation${i}`;
        if (s[key] === null || s[key] === undefined) {
            s[key] = _as_int(form_list[i - 1], i);
            changed = true;
        }
    }
    if (_as_int(s.ShareType, 0) === 0 && _as_int(s.Formation7, 7) !== 7) {
        const form = [];
        for (let i = 1; i <= 7; i++) {
            form.push(_as_int(s[`Formation${i}`], i));
        }
        const mercIdx = form.indexOf(7);
        if (mercIdx !== -1) {
            form[mercIdx] = form[6];
            form[6] = 7;
            s.Formation = form;
            for (let i = 1; i <= 7; i++) {
                s[`Formation${i}`] = form[i - 1];
            }
            changed = true;
        }
    }

    const target = s.Target;
    const t0 = (Array.isArray(target) && target.length >= 1) ? target[0] : null;
    const valid_target = (
        _isPlainObject(t0)
        && _as_int(t0.Curve) === _GGZJ_CURVE
        && "OpponentId" in t0
        && "Lv" in t0
        && "ServerName" in t0
        && "SlotFormationInfo" in t0
        && (node_id === 0 || (
            _as_int(t0.NodeId) === node_id
            && Array.isArray(t0.SlotFormationInfo)
            && t0.SlotFormationInfo.length > 0
        ))
    );
    if (!valid_target) {
        s.Target = [_build_ggzj_target(conn, player_id, node_id, _as_int(s._refresh_seq, 0), ctx, Array.isArray(s.BeatenIds) ? s.BeatenIds : [])];
        changed = true;
    }

    if (!Array.isArray(s.NpcInfo) || s.NpcInfo.length === 0) {
        s.NpcInfo = _default_ggzj_npcs();
        changed = true;
    }

    s.CurrStage = node_id > 0 ? node_id : 15;
    return [s, changed];
}

function _default_ggzj_state() {
    return {
        NodeId: 1,
        CurrStage: 1,
        MaxStage: 15,
        BoxProcess: 0,
        FightCount: 0,
        ShareType: 0,
        ShareId: "00000000-0000-0000-0000-000000000000",
        HeroModelId: 0,
        HeroLv: 0,
        IsReceiveClearanceRewards: false,
        ReceivedBoxes: [],
        ClearanceRewardFlag: 0,
        ResetCount: 1,
        LeftResetCount: 1,
        Formation: [1, 2, 3, 4, 5, 6, 7],
        Formation1: 1,
        Formation2: 2,
        Formation3: 3,
        Formation4: 4,
        Formation5: 5,
        Formation6: 6,
        Formation7: 7,
        NpcInfo: _default_ggzj_npcs(),
        HireHeroList: _default_ggzj_hire_list(),
        HeroHpList: [],
    };
}

function _ggzj_getggzjinfo(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state, changed] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    if (changed) {
        save_feature_state(conn, player_id, "ggzj", state);
    }
    return ok(state);
}

function _ggzj_getfightbeforeinfo(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    if (_as_int(state.NodeId, 1) === 0) {
        return err("Quá Quan Trảm Tướng đã hoàn thành toàn bộ ải, vui lòng chờ reset!");
    }
    const node_id = _as_int(_arg(data, 0), Math.max(1, _as_int(state.NodeId, 1)));
    if (node_id !== Math.max(1, _as_int(state.NodeId, 1))) {
        return err("Ải hiện tại không hợp lệ!");
    }
    let target_obj = (Array.isArray(state.Target) && state.Target.length > 0 ? state.Target[0] : null)
        || _build_ggzj_target(conn, player_id, node_id, 0, ctx, Array.isArray(state.BeatenIds) ? state.BeatenIds : []);
    let oppTeam = null;
    if (target_obj.OpponentId) {
        oppTeam = buildTeamSideFighters(conn, target_obj.OpponentId, ctx, true);
        if (!oppTeam || !oppTeam.hasRealTeam) {
            state.Target = [_build_ggzj_target(conn, player_id, node_id, 0, ctx, [target_obj.OpponentId, ...(state.BeatenIds || [])])];
            target_obj = state.Target[0];
            oppTeam = target_obj.OpponentId ? buildTeamSideFighters(conn, target_obj.OpponentId, ctx, true) : null;
        }
    }
    let [ok_spend, avatar] = spend_currency(conn, player_id, "sta", 2);
    if (!ok_spend) {
        return err("Không đủ Tinh Lực!", avatar || {});
    }

    const fight_info = _build_fight_info(
        conn,
        player_id,
        _as_int(target_obj.HeroModelId, 12011005),
        Math.max(10, _as_int(target_obj.Lv, 25)),
        12,
        Math.max(1, node_id),
        ctx,
        false,
    );

    // Align enemy slots with real opponent team or displayed Target[0].SlotFormationInfo
    const models = (_isPlainObject(ctx) ? ctx.HERO_MODELS : null) || {};
    const objs = Array.isArray(fight_info.FightObjs) ? fight_info.FightObjs : [];
    if (objs.length > 0 && _isPlainObject(objs[0])) {
        const heros = Array.isArray(objs[0].Heros) ? objs[0].Heros : [];
        const slot_forms = Array.isArray(target_obj.SlotFormationInfo) ? target_obj.SlotFormationInfo : [];
        if (oppTeam && oppTeam.hasRealTeam && heros.length >= 12) {
            for (let i = 0; i < 6; i++) {
                heros[6 + i] = (oppTeam.slots6[i] && oppTeam.slots6[i].HeroModelId) ? oppTeam.slots6[i] : {};
            }
            fight_info.EnemyList = oppTeam.fighters;
            if (Array.isArray(objs[0].TeamData)) {
                objs[0].TeamData[1] = { Fsp: oppTeam.fsp, Fap: _as_int(target_obj.FAP, oppTeam.fap) };
            }
        } else if (heros.length >= 12 && slot_forms.length > 0) {
            let enemy_template = null;
            for (const h of heros.slice(6, 12)) {
                if (_isPlainObject(h) && h.HeroModelId) {
                    enemy_template = { ...h };
                    break;
                }
            }
            const aligned_count = Math.min(6, slot_forms.length);
            for (let idx = 0; idx < aligned_count; idx++) {
                const sf = slot_forms[idx];
                const hmid = _as_int(sf.HeroModelId, 0);
                if (hmid > 0) {
                    if (!(_isPlainObject(heros[6 + idx]) && heros[6 + idx].HeroModelId)) {
                        if (enemy_template === null) {
                            continue;
                        }
                        heros[6 + idx] = { ...enemy_template };
                    }
                    const hm = models[hmid] ?? models[String(hmid)] ?? {};
                    heros[6 + idx].HeroModelId = hmid;
                    heros[6 + idx].SlotId = 7 + idx;
                    heros[6 + idx].NpcName = String(hm.name || heros[6 + idx].NpcName || "");
                    heros[6 + idx].NAId = Number(hm.NAID || heros[6 + idx].NAId || 1001129);
                    heros[6 + idx].RAId = Number(hm.RAID || heros[6 + idx].RAId || 1002129);
                    heros[6 + idx].LargePic = hm.largePic || heros[6 + idx].LargePic || "hero_beikongzhidecunminnan";
                    heros[6 + idx].Quality = Number(hm.quality || heros[6 + idx].Quality || 10);
                    heros[6 + idx].RaceId = Number(hm.raceID || heros[6 + idx].RaceId || 1);
                    heros[6 + idx].Lv = _as_int(sf.Lv, heros[6 + idx].Lv || 25);
                    heros[6 + idx].Step = _as_int(sf.Step, heros[6 + idx].Step || 0);
                    heros[6 + idx].IsBoss = false;
                    heros[6 + idx].BodyTypeR = 10000;
                    heros[6 + idx].CRId = 0;
                }
            }
            for (let idx = aligned_count; idx < 6; idx++) {
                heros[6 + idx] = {};
            }
            for (const h of heros.slice(6, 12)) {
                if (_isPlainObject(h) && h.HeroModelId) {
                    h.CRId = 0;
                }
            }
        }
        // Apply GGZJ Formation[1..6] & hired hero (slot 7) when customized
        const ggzj_form = state.Formation || [];
        const isDefaultForm = Array.isArray(ggzj_form) && ggzj_form.length >= 6
            && ggzj_form.slice(0, 6).every((v, i) => v === i + 1);
        if (Array.isArray(ggzj_form) && ggzj_form.length >= 6 && !isDefaultForm) {
            const orig_allies = heros.slice(0, 6).map((h) => (_isPlainObject(h) ? { ...h } : {}));
            const hired_id = _as_int(state.HeroModelId, 0);
            const hired_lv = Math.max(1, _as_int(state.HeroLv, 35));
            const template_ally = orig_allies.find((h) => Boolean(h.HeroModelId)) || null;
            const reordered = [];
            const used_refs = new Set();
            for (let pos_idx = 0; pos_idx < 6; pos_idx++) {
                const slot_ref = ggzj_form[pos_idx];
                const sref = _as_int(slot_ref, pos_idx + 1);
                if (used_refs.has(sref)) {
                    reordered.push({});
                    continue;
                }
                used_refs.add(sref);
                if (sref >= 1 && sref <= 6 && orig_allies[sref - 1] && orig_allies[sref - 1].HeroModelId) {
                    const entry = { ...orig_allies[sref - 1] };
                    entry.SlotId = pos_idx + 1;
                    reordered.push(entry);
                } else if (sref === 7 && _as_int(state.ShareType, 0) === 1 && state.ShareId) {
                    const lender_team = buildTeamSideFighters(conn, state.ShareId, ctx);
                    const lender_fighters = Array.isArray(lender_team?.fighters) ? lender_team.fighters : [];
                    const found = lender_fighters.find((f) => Number(f.HeroModelId) === hired_id) || lender_fighters[0] || null;
                    if (found && found.HeroModelId) {
                        const entry = { ...found, SlotId: pos_idx + 1, NpcName: "" };
                        reordered.push(entry);
                    } else {
                        reordered.push({});
                    }
                } else if (sref === 7 && (_as_int(state.ShareType, 0) === 2 || _as_int(state.ShareType, 0) === 3) && hired_id > 0) {
                    const type_id = _as_int(state.ShareType, 0) === 3 ? 2 : 1;
                    const rec = _get_ggzj_system_relation(hired_lv, type_id, hired_id);
                    if (rec) {
                        const hm = models[hired_id] ?? models[String(hired_id)] ?? {};
                        const step = Number(rec.step || 0);
                        const hp = Number(rec.HP || 0);
                        const entry = template_ally ? { ...template_ally } : {};
                        Object.assign(entry, {
                            Id: uuid4(),
                            HeroModelId: hired_id,
                            NpcName: "",
                            SlotId: pos_idx + 1,
                            NAId: Number(hm.NAID || 1001129),
                            RAId: Number(hm.RAID || 1002129),
                            LargePic: hm.largePic || "hero_quanyecha",
                            Quality: Number(hm.quality || 10),
                            RaceId: Number(hm.raceID || 1),
                            Lv: hired_lv,
                            HP: hp,
                            MaxHP: hp,
                            TotalHp: hp,
                            AP: Number(rec.AP || 0),
                            DEF: Number(rec.DEF || 0),
                            FSP: Number(rec.FSP || 0),
                            RP: Number(rec.RP || 0),
                            Step: step,
                            BuffList: apk_story_fap_engine.resolve_hero_battle_buff_list(hired_id, step),
                            HIT: Number(rec.HIT || 0),
                            DOD: Number(rec.DOD || 0),
                            CRI: Number(rec.CRI || 0),
                            TEN: Number(rec.TEN || 0),
                            BLO: Number(rec.BLO || 0),
                            BOG: Number(rec.BOG || 0),
                            CRID: Number(rec.CRID || 0),
                            TEND: Number(rec.TEND || 0),
                            CP: Number(rec.CP || 0),
                            BCP: Number(rec.BCP || 0),
                            CPR: Number(rec.CPR || 0),
                            BCPR: Number(rec.BCPR || 0),
                            DAMADD: Number(rec.DAMADD || 0),
                            DAMCUT: Number(rec.DAMCUT || 0),
                            DAMADDR: Number(rec.DAMADDR || 0),
                            DAMCUTR: Number(rec.DAMCUTR || 0),
                            APR: Number(rec.APR || 0),
                            HPR: Number(rec.HPR || 0),
                            DEFR: Number(rec.DEFR || 0),
                            RebornStep: 0,
                            DemonLv: 0,
                            DemonFashionId: 0,
                            CRId: 0,
                            RADAMADDR: 0,
                            RADAMCUTR: 0,
                            RBDAMADDR: 0,
                            RBDAMCUTR: 0,
                            RCDAMADDR: 0,
                            RCDAMCUTR: 0,
                            IsBoss: false,
                            BodyTypeR: 10000,
                        });
                        reordered.push(entry);
                    } else {
                        reordered.push({});
                    }
                } else {
                    reordered.push({});
                }
            }
            heros.splice(0, 6, ...reordered);
        }
    }

    state.PendingFight = node_id;
    save_feature_state(conn, player_id, "ggzj", state);
    return ok(
        {
            NodeId: node_id,
            StageId: node_id,
            CurrStage: state.CurrStage,
            BoxProcess: state.BoxProcess,
            Target: state.Target,
            NpcInfo: target_obj,
            Formation: state.Formation,
            HireHeroList: state.HireHeroList,
            FightInfo: fight_info,
        },
        avatar,
    );
}

function _ggzj_fight(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    const arg0 = _arg(data, 0, true);
    const pending_node = _as_int(state.PendingFight, 0);
    const cur_node = Math.max(1, _as_int(state.NodeId, 1));
    if (pending_node !== cur_node) {
        return err("Chưa vào trận");
    }
    delete state.PendingFight;
    let is_win;
    if (typeof arg0 === "boolean") {
        is_win = arg0;
    } else if (typeof arg0 === "string") {
        is_win = !["false", "0", "no", ""].includes(arg0.trim().toLowerCase());
    } else if (typeof arg0 === "number") {
        is_win = Math.trunc(arg0) !== 0;
    } else {
        is_win = true;
    }

    if (_as_int(state.NodeId, 1) === 0) {
        return err("Quá Quan Trảm Tướng đã hoàn thành toàn bộ ải, vui lòng chờ reset!");
    }
    if (!is_win) {
        const cap = temp_unlimited_config.is_unlimited() ? 2 : 3;
        state.FightCount = Math.min(cap, _as_int(state.FightCount, 0) + 1);
        save_feature_state(conn, player_id, "ggzj", state);
        return ok({
            BoxProcess: state.BoxProcess,
            NodeId: state.NodeId,
            CurrStage: state.CurrStage,
            FightCount: state.FightCount,
            IsSuccess: "False",
            IsWin: 0,
            TargetCsHp: {},
            BaseGetGameResourceList: [],
        });
    }

    for (const npc of state.NpcInfo) {
        if (_as_int(npc.StageId) === cur_node) {
            npc.IsPass = 1;
        }
    }

    const curTarget = Array.isArray(state.Target) && state.Target.length > 0 ? state.Target[0] : null;
    if (curTarget && curTarget.OpponentId) {
        if (!Array.isArray(state.BeatenIds)) {
            state.BeatenIds = [];
        }
        state.BeatenIds.push(curTarget.OpponentId);
    }

    const next_node = cur_node < 15 ? cur_node + 1 : 0;
    state.NodeId = next_node;
    state.CurrStage = next_node > 0 ? next_node : 15;
    state.FightCount = 0;
    state._refresh_seq = 0;
    state.Target = [_build_ggzj_target(conn, player_id, next_node, 0, ctx, state.BeatenIds || [])];

    const [reward_groups] = _make_reward_groups(10000 + cur_node * 2000, 0, 400 + cur_node * 60);
    scaleAttr(reward_groups, 1112, welfareTimes(conn, 4415)); // Phúc Lợi Kim Khố: chỉ nhân Vàng
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "ggzj", state);

    const fight_info = _build_fight_info(
        conn,
        player_id,
        apk_full_parity_engine.pick_authentic_enemy_model(
            "teambattle",
            Math.max(1, cur_node),
            (_isPlainObject(ctx) ? ctx.HERO_MODELS : null) || {},
        ),
        20 + cur_node * 2,
        12,
        Math.max(1, cur_node),
        ctx,
        false,
    );
    return ok(
        {
            BoxProcess: state.BoxProcess,
            NodeId: state.NodeId,
            CurrStage: state.CurrStage,
            FightCount: state.FightCount,
            IsSuccess: "True",
            IsWin: 1,
            TargetCsHp: {},
            FightInfo: fight_info,
            BaseGetGameResourceList: reward_groups,
        },
        avatar,
    );
}

function _ggzj_hire(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    const arg0 = _arg(data, 0);
    let avatar_out = null;

    if (typeof arg0 === "number" && Number.isInteger(arg0) && (arg0 === 1 || arg0 === 2 || arg0 === 3) && Array.isArray(data) && data.length >= 2) {
        if (_as_int(state.ShareType, 0) !== 0) {
            return err("Hôm nay bạn đã thuê lính rồi.");
        }
        const share_type = arg0;
        const cfg = loadCfg("GgzjConfig.json")?.items?.[0] || {};
        const hire_diff_max = _as_int(cfg.hireLVDiffMax, 5);
        let cost_str = "";
        let final_model_id = _as_int(_arg(data, 2), 0);
        let final_share_id = "00000000-0000-0000-0000-000000000000";
        let final_hero_lv = 1;

        if (share_type === 1) {
            cost_str = _as_str(cfg.hireUse, "");
            const lender_id = _as_str(_arg(data, 1), "");
            if (!lender_id || String(lender_id) === String(player_id)) {
                return err("Không thể thuê lính của chính mình.");
            }
            const sid = mp.getPlayerServerId(conn, player_id);
            const reg = mp.loadGuildRegistry(conn, sid);
            const player_gid = reg?.memberToGuild?.[String(player_id)];
            const lender_gid = reg?.memberToGuild?.[String(lender_id)];
            if (!player_gid || player_gid !== lender_gid) {
                return err("Người cho thuê không cùng bang hội.");
            }
            const guild = reg.guilds?.[player_gid];
            const lender_share = (guild?.Shares || []).find((s) => String(s.PlayerId) === String(lender_id));
            final_model_id = lender_share?.HeroModelId ? Number(lender_share.HeroModelId) : final_model_id;

            const [player_lv] = _get_player_lv_and_fap(conn, player_id);
            const lender_row = conn.execute("SELECT lv FROM players WHERE player_id = ?", [lender_id]).fetchone();
            const lender_lv = Number(lender_row?.lv || 0);
            if (lender_lv > player_lv + hire_diff_max) {
                return err("Cấp độ người chơi cho thuê quá cao.");
            }
            const lender_team = buildTeamSideFighters(conn, lender_id, ctx);
            if (!lender_team?.hasRealTeam) {
                return err("Người chơi cho thuê chưa thiết lập đội hình.");
            }
            final_share_id = lender_id;
            final_hero_lv = lender_lv;
        } else {
            cost_str = share_type === 2 ? _as_str(cfg.highHireUse, "") : _as_str(cfg.topHireUse, "");
            if (!_GGZJ_SYSTEM_HEROES_SET.has(final_model_id)) {
                return err("Lính đánh thuê này không khả dụng.");
            }
            const [player_lv] = _get_player_lv_and_fap(conn, player_id);
            final_hero_lv = Math.max(1, Math.min(120, player_lv));
        }

        if (cost_str) {
            const [spent, av, spend_msg] = spend_resource_str(conn, player_id, cost_str, ctx);
            if (!spent) {
                return err(spend_msg || "Không đủ tài nguyên thuê lính.");
            }
            avatar_out = av;
        }

        state.ShareType = share_type;
        state.ShareId = final_share_id;
        state.HeroModelId = final_model_id;
        state.HeroLv = final_hero_lv;
    }

    const target = _as_str(arg0);
    const hire_list = (Array.isArray(state.HireHeroList) && state.HireHeroList.length > 0)
        ? state.HireHeroList
        : _default_ggzj_hire_list();
    if (target) {
        for (const h of hire_list) {
            if (h.Id === target || String(h.HeroModelId) === target) {
                h.IsHired = 1;
                break;
            }
        }
    }
    state.HireHeroList = hire_list;
    save_feature_state(conn, player_id, "ggzj", state);
    return ok({
        ShareType: state.ShareType,
        ShareId: state.ShareId,
        HeroModelId: state.HeroModelId,
        HeroLv: state.HeroLv,
        HireHeroList: hire_list,
    }, avatar_out);
}

function _ggzj_formationchang(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    const arg0 = _arg(data, 0);
    const new_form = (Array.isArray(arg0) && arg0.length > 0)
        ? arg0
        : ((Array.isArray(data) && data.length > 0) ? [...data] : state.Formation);
    const cleaned = new_form.slice(0, 7).map((x, idx) => _as_int(x, idx + 1));
    while (cleaned.length < 7) {
        cleaned.push(cleaned.length + 1);
    }
    state.Formation = cleaned;
    for (let idx = 0; idx < cleaned.length; idx++) {
        state[`Formation${idx + 1}`] = cleaned[idx];
    }
    save_feature_state(conn, player_id, "ggzj", state);
    return ok({ Formation: state.Formation, NodeId: state.NodeId, CurrStage: state.CurrStage });
}

const _GGZJ_BOX_REWARD_STR = {
    3: "2112,0,1000||1111,0,150||1604,16040009,1||1602,16020086,2",
    6: "2112,0,1000||1111,0,150||1604,16040009,1||1602,16020087,2",
    9: "2112,0,1000||1111,0,150||1604,16040009,1||1602,16020089,2",
    12: "2112,0,1000||1111,0,150||1604,16040009,1||1602,16020089,3",
    15: "2112,0,1000||1111,0,150||1604,16040009,1||1602,16020089,5",
};

function _ggzj_box_reward_groups(conn, player_id, box_id) {
    const str = _GGZJ_BOX_REWARD_STR[box_id];
    if (!str) {
        return [];
    }
    const playerLv = Math.max(1, _as_int(_get_player_lv_and_fap(conn, player_id)[0], 1));
    const flatList = [];
    for (const token of str.split("||")) {
        const parts = token.split(",");
        if (parts.length < 3) {
            continue;
        }
        const rts = _as_int(parts[0], 0);
        const mid = _as_int(parts[1], 0);
        const num = Math.min(Math.max(0, _as_int(parts[2], 0)), 9e15);
        if (rts <= 0 || num <= 0) {
            continue;
        }
        if (rts === 2112) {
            const goldNum = Math.min(num * playerLv, 9e15);
            flatList.push({ ResourceTypeSub: 1112, ModelId: 0, Num: goldNum, Count: goldNum });
        } else if (mid > 0) {
            flatList.push(_resource_entry(rts, mid, num));
        } else {
            flatList.push({ ResourceTypeSub: rts, ModelId: 0, Num: num, Count: num });
        }
    }
    return apk_full_parity_engine.flat_list_to_grant_groups(flatList);
}

function _ggzj_receiveboxrewards(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    const box_id = _as_int(_arg(data, 0), Math.max(3, _as_int(state.BoxProcess, 0) + 3));
    const validMilestones = [3, 6, 9, 12, 15];
    if (!validMilestones.includes(box_id)) {
        return err("Rương thưởng không hợp lệ!");
    }
    if (state.ReceivedBoxes.includes(box_id)) {
        return err("Rương này đã được nhận trước đó!");
    }
    const hasCleared = _as_int(state.NodeId, 1) === 0 || _as_int(state.NodeId, 1) > box_id ||
        (Array.isArray(state.NpcInfo) && state.NpcInfo.some((npc) => _as_int(npc.StageId) === box_id && _as_int(npc.IsPass) === 1));
    if (!hasCleared && !temp_unlimited_config.is_unlimited()) {
        return err("Chưa vượt qua ải yêu cầu để nhận rương!");
    }
    state.ReceivedBoxes.push(box_id);
    state.BoxProcess = Math.max(_as_int(state.BoxProcess, 0), box_id);
    const reward_groups = _ggzj_box_reward_groups(conn, player_id, box_id);
    scaleAttr(reward_groups, 1112, welfareTimes(conn, 4415));
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "ggzj", state);
    return ok(
        {
            BoxProcess: state.BoxProcess,
            ReceivedBoxes: state.ReceivedBoxes,
            BaseGetGameResourceList: reward_groups,
        },
        avatar,
    );
}

function _ggzj_receiveclearancerewards(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    if (state.ClearanceRewardFlag || state.IsReceiveClearanceRewards) {
        return err("Đã nhận thưởng thông quan rồi!");
    }
    const isStage15Cleared = _as_int(state.NodeId, 1) === 0 ||
        (Array.isArray(state.NpcInfo) && state.NpcInfo.some((npc) => _as_int(npc.StageId) === 15 && _as_int(npc.IsPass) === 1));
    if (!isStage15Cleared && !temp_unlimited_config.is_unlimited()) {
        return err("Chưa thông quan ải 15!");
    }
    state.ClearanceRewardFlag = 1;
    state.IsReceiveClearanceRewards = true;
    const [reward_groups] = _make_reward_groups(30000, 150);
    scaleAttr(reward_groups, 1112, welfareTimes(conn, 4415));
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "ggzj", state);
    return ok(
        {
            BoxProcess: state.BoxProcess,
            IsReceiveClearanceRewards: true,
            ClearanceRewardFlag: 1,
            BaseGetGameResourceList: reward_groups,
        },
        avatar,
    );
}

function _ggzj_refreshggzjnpc(conn, player_id, data, ctx) {
    const raw = load_feature_state(conn, player_id, "ggzj", _default_ggzj_state);
    const [state] = _normalize_ggzj_state(conn, player_id, raw, ctx);
    const [ok_spend, avatar] = spend_currency(conn, player_id, "diamond", 20);
    if (!ok_spend) {
        return err("Không đủ Kim Cương!", avatar || {});
    }
    const seq = _as_int(state._refresh_seq, 0) + 1;
    state._refresh_seq = seq;
    const node_id = Math.max(1, _as_int(state.NodeId, 1));
    const avoid = [
        state.Target && state.Target[0] ? state.Target[0].OpponentId : null,
        ...(state.BeatenIds || []),
    ].filter((id) => id !== null && id !== undefined && id !== "");
    state.Target = [_build_ggzj_target(conn, player_id, node_id, seq, ctx, avoid)];
    let npcs = (Array.isArray(state.NpcInfo) && state.NpcInfo.length > 0) ? state.NpcInfo : _default_ggzj_npcs();
    if (npcs.length > 1) {
        npcs = [...npcs.slice(1), npcs[0]];
        for (let idx = 0; idx < npcs.length; idx++) {
            npcs[idx].Id = idx + 1;
            npcs[idx].StageId = idx + 1;
        }
    }
    state.NpcInfo = npcs;
    save_feature_state(conn, player_id, "ggzj", state);
    return ok({ Target: state.Target, NpcInfo: state.NpcInfo, BoxProcess: state.BoxProcess }, avatar);
}

// ---------------------------------------------------------------------------
// 6. MonstertowerInfo (1 method): fight
// ---------------------------------------------------------------------------

function _default_monstertower_state() {
    return {
        Floor: 1,
        MaxFloor: 1,
        TodayFloor: 0,
        ResetCount: 1,
    };
}

function _clientWin(v) {
    if (v !== null && typeof v === "object") v = v.value;
    return v !== false && v !== 0 && v !== "false" && v !== "0";
}

function _monstertowerinfo_fight(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "monstertower", _default_monstertower_state);
    const cur_floor = Math.max(1, _as_int(state.Floor, 1));
    if (cur_floor > 1000) {
        return err("Đã vượt qua tầng cao nhất của Tháp Yêu Quái!");
    }
    const req_floor = _as_int(_arg(data, 0), cur_floor);
    if (req_floor !== cur_floor) {
        return err("Tầng tháp không hợp lệ!");
    }
    if (!_clientWin(_arg(data, 1))) {
        return ok({
            IsSuccess: "False",
            Statu: 0,
            TargetCsHp: [],
            IsTriggerTrader: 0,
            BossInfo: { Floor: cur_floor },
            BaseGetGameResourceList: [],
            ExtraGetGameResource: [],
            Floor: state.Floor,
            MaxFloor: state.MaxFloor,
        }, {});
    }
    const floor = cur_floor;
    state.Floor = floor + 1;
    state.MaxFloor = Math.max(state.MaxFloor ?? 1, floor + 1);
    state.TodayFloor = Math.max(state.TodayFloor ?? 0, floor);

    const [reward_groups] = _make_reward_groups(3000 + floor * 500, 0, 150 + floor * 25);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "monstertower", state);

    const fight_info = _build_fight_info(
        conn,
        player_id,
        apk_full_parity_engine.pick_authentic_enemy_model(
            "tower",
            floor,
            (_isPlainObject(ctx) ? ctx.HERO_MODELS : null) || {},
        ),
        15 + floor * 2,
        13,
        floor,
        ctx,
    );
    return ok(
        {
            IsSuccess: "True",
            Statu: 1,
            TargetCsHp: [],
            IsTriggerTrader: 0,
            BossInfo: { Floor: floor },
            FightInfo: fight_info,
            BaseGetGameResourceList: reward_groups,
            ExtraGetGameResource: [],
            Floor: state.Floor,
            MaxFloor: state.MaxFloor,
        },
        avatar,
    );
}

// ---------------------------------------------------------------------------
// 7. PetOutInfo (13 methods — Thú Cưng Viễn Chinh)
// ---------------------------------------------------------------------------

function _default_pet_shop(revision = 0) {
    const items = [
        [16050011, 5, 100],
        [16050013, 5, 150],
        [16050016, 2, 200],
        [16030006, 10, 80],
        [16030008, 10, 120],
        [16050002, 2, 250],
    ];
    return items.map(([model_id, sell_num, price], i) => {
        const idx = i + 1;
        return {
            Id: revision * 100 + idx,
            GoodsId: revision * 100 + idx,
            GoodsModelId: model_id,
            ResourceTypeSub: model_id >= 16050000 ? 1605 : 1603,
            SellNum: sell_num,
            Price: price,
            NeedPetCoin: price,
            BuyCount: 0,
            MaxBuyCount: 5,
            IsBuy: 0,
        };
    });
}

function _default_petout_state() {
    const today = _today_str();
    return {
        PetOutInfo: {
            CurrentNodeId: 1,
            BoxId: 1,
            OpenBoxNum: 0,
            StepNum: 10,
            BuyStepCount: 0,
            FreeCount: 2,
            Score: 0,
            Rank: 1,
            GuildRank: 1,
            NodeResetDate: today,
            StepResetDate: today,
        },
        Formation: [1, 2, 3],
        PetId: 1,
        SlotFormationInfo: [
            { Slot: 1, HeroModelId: 12010001 },
            { Slot: 2, HeroModelId: 12011005 },
            { Slot: 3, HeroModelId: 12011004 },
        ],
        ShopRevision: 0,
        ShopList: _default_pet_shop(0),
        WarfarespiritInfo: {
            PetCoin: 1000,
            PetSoul: 500,
        },
    };
}

function _petout_payload(state, extra = null) {
    const payload = { ...state.PetOutInfo };
    payload.PetOutInfo = state.PetOutInfo;
    payload.WarfarespiritInfo = state.WarfarespiritInfo;
    if (_isPlainObject(extra)) {
        Object.assign(payload, extra);
    }
    return payload;
}

function _petoutinfo_getpetoutinfo(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    return ok(_petout_payload(state));
}

function _petoutinfo_buystep(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const pinfo = state.PetOutInfo;
    let avatar = {};
    if (_as_int(pinfo.FreeCount, 0) > 0) {
        pinfo.FreeCount -= 1;
    } else {
        const [spent, spentAvatar] = spend_currency(conn, player_id, "diamond", 20);
        avatar = spentAvatar;
        if (!spent) {
            return err("Không đủ Kim Cương");
        }
        pinfo.BuyStepCount = _as_int(pinfo.BuyStepCount, 0) + 1;
    }

    pinfo.StepNum = _as_int(pinfo.StepNum, 0) + 5;
    pinfo.StepResetDate = _today_str();
    save_feature_state(conn, player_id, "petoutinfo", state);
    return ok(_petout_payload(state), avatar);
}

function _petoutinfo_formation(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    let formationDirty = false;
    const arg0 = _arg(data, 0);
    if (Array.isArray(arg0) && arg0.length > 0) {
        state.Formation = arg0;
        formationDirty = true;
    }
    const arg1 = _arg(data, 1);
    if (arg1 !== null && arg1 !== undefined) {
        const nextPetId = _as_int(arg1, state.PetId ?? 1);
        if (nextPetId !== state.PetId) {
            state.PetId = nextPetId;
            formationDirty = true;
        }
    }
    if (formationDirty) {
        save_feature_state(conn, player_id, "petoutinfo", state);
    }

    // PetChallengeInfoLayer calls PetOutInfo.Formation({targetId}) and reads result.Value.Formation
    const targetId = (!Array.isArray(arg0) && arg0 !== null && arg0 !== undefined && String(arg0).trim() !== "")
        ? String(arg0).trim()
        : null;
    let targetSummary = null;
    if (targetId) {
        try {
            const tRow = conn.execute(
                "SELECT player_id, player_name, lv, fap, head_image_id, fashion_model_id FROM players WHERE player_id = ?",
                [targetId],
            ).fetchone();
            if (tRow) {
                targetSummary = {
                    Name: String(tRow.player_name || `Player_${targetId}`),
                    Lv: Math.max(1, _as_int(tRow.lv, 30)),
                    FAP: Math.max(1000, _as_int(tRow.fap, 30000)),
                    HeadImageId: _as_int(tRow.head_image_id, 12011005),
                    FashionModelId: _as_int(tRow.fashion_model_id, 0),
                    ServerName: _GGZJ_SERVERS[0],
                };
            }
        } catch (_e) {
            // fallback below
        }
    }
    const player = targetSummary || _load_player_summary(conn, player_id);
    const oppLv = Math.min(120, Math.max(1, _as_int(player.Lv, 30)));
    const oppFap = Math.max(1000, _as_int(player.FAP, 30000));
    const baseHp = Math.max(5000, Math.floor(oppFap * 1.5));

    let slotFormationInfo = [];
    if (targetId && targetSummary) {
        try {
            const slotRows = conn.execute(
                "SELECT s.slot_id, s.hero_model_id, h.lv, h.step, h.hp FROM player_slots s LEFT JOIN player_heroes h ON h.id = s.hero_id WHERE s.player_id = ? AND s.hero_model_id > 0 ORDER BY s.slot_id ASC",
                [targetId],
            ).fetchall();
            slotFormationInfo = slotRows.map((r, i) => {
                const hp = Math.max(1000, _as_int(r.hp, baseHp));
                return {
                    Slot: _as_int(r.slot_id, i + 1),
                    Formation: _as_int(r.slot_id, i + 1),
                    HeroModelId: _as_int(r.hero_model_id, 12011005),
                    Lv: Math.max(1, _as_int(r.lv, oppLv)),
                    Step: Math.max(0, _as_int(r.step, 3)),
                    CurrentHP: hp,
                    TotalHP: hp,
                };
            });
        } catch (_e) {
            slotFormationInfo = [];
        }
    }
    if (slotFormationInfo.length === 0) {
        slotFormationInfo = (Array.isArray(state.SlotFormationInfo) ? state.SlotFormationInfo : []).map((s, i) => ({
            Slot: _as_int(s?.Slot, i + 1),
            Formation: _as_int(s?.Formation ?? s?.Slot, i + 1),
            HeroModelId: _as_int(s?.HeroModelId, 12011005),
            Lv: Math.max(1, _as_int(s?.Lv, oppLv)),
            Step: Math.max(0, _as_int(s?.Step, 3)),
            CurrentHP: Math.max(1000, _as_int(s?.CurrentHP, baseHp)),
            TotalHP: Math.max(1000, _as_int(s?.TotalHP, baseHp)),
        }));
    }

    const formationObj = {
        Name: player.Name,
        Lv: oppLv,
        FAP: oppFap,
        HeroModelId: _as_int(player.HeadImageId, 12011005),
        FashionModelId: _as_int(player.FashionModelId, 0),
        ServerName: player.ServerName || _GGZJ_SERVERS[0],
        PVPInterLv: 1,
        PetId: _as_int(state.PetId, 0),
        SlotFormationInfo: slotFormationInfo,
    };

    const fight_info = _build_fight_info(
        conn,
        player_id,
        12011005,
        oppLv,
        14,
        state.PetOutInfo.CurrentNodeId ?? 1,
    );
    return ok({
        ...formationObj,
        Formation: formationObj,
        FightInfo: fight_info,
        IsWin: 1,
    });
}

function _petoutinfo_fight(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const pinfo = state.PetOutInfo;
    const cur_node = Math.max(1, _as_int(pinfo.CurrentNodeId, 1));
    const node_id = _as_int(_arg(data, 0), cur_node);
    if (node_id !== cur_node) {
        return err("Node viễn chinh không hợp lệ!");
    }
    if (_as_int(pinfo.StepNum, 0) <= 0 && !temp_unlimited_config.is_unlimited()) {
        return err("Hết số bước di chuyển!");
    }
    pinfo.Score = _as_int(pinfo.Score, 0) + 100;
    if (_as_int(pinfo.StepNum, 0) > 0) {
        pinfo.StepNum -= 1;
    }
    pinfo.CurrentNodeId = node_id + 1;
    state.WarfarespiritInfo.PetCoin += 50;

    const [reward_groups] = _make_reward_groups(4000, 0, 200);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "petoutinfo", state);

    const fight_info = _build_fight_info(
        conn,
        player_id,
        apk_full_parity_engine.pick_authentic_enemy_model(
            "petout",
            node_id,
            (_isPlainObject(ctx) ? ctx.HERO_MODELS : null) || {},
        ),
        20 + node_id * 2,
        14,
        node_id,
        ctx,
    );
    return ok(
        _petout_payload(state, {
            FightInfo: fight_info,
            IsWin: 1,
            IsSuccess: 1,
            BaseGetGameResourceList: reward_groups,
        }),
        avatar,
    );
}

function _petoutinfo_nextnode(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const pinfo = state.PetOutInfo;
    if (_as_int(pinfo.StepNum, 0) <= 0 && !temp_unlimited_config.is_unlimited()) {
        return err("Hết số bước di chuyển!");
    }
    pinfo.CurrentNodeId = _as_int(pinfo.CurrentNodeId, 1) + 1;
    if (_as_int(pinfo.StepNum, 0) > 0) {
        pinfo.StepNum -= 1;
    }
    pinfo.Score = _as_int(pinfo.Score, 0) + 20;
    save_feature_state(conn, player_id, "petoutinfo", state);
    return ok(_petout_payload(state));
}

function _petoutinfo_openbox(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const pinfo = state.PetOutInfo;
    const cur_node = Math.max(1, _as_int(pinfo.CurrentNodeId, 1));
    const max_boxes = Math.floor(Math.max(0, cur_node - 1) / 3);
    if (_as_int(pinfo.OpenBoxNum, 0) >= max_boxes && !temp_unlimited_config.is_unlimited()) {
        return err("Chưa có rương mới để mở!");
    }
    pinfo.OpenBoxNum = _as_int(pinfo.OpenBoxNum, 0) + 1;
    pinfo.BoxId = _as_int(pinfo.BoxId, 1) + 1;
    state.WarfarespiritInfo.PetCoin += 100;
    state.WarfarespiritInfo.PetSoul += 50;

    const [reward_groups] = _make_reward_groups(5000, 25);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "petoutinfo", state);
    return ok(
        _petout_payload(state, {
            OpenBoxNum: pinfo.OpenBoxNum,
            BaseGetGameResourceList: reward_groups,
        }),
        avatar,
    );
}

function _petoutinfo_resetnodeinfo(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const pinfo = state.PetOutInfo;
    const today = _today_str();
    pinfo.CurrentNodeId = 1;
    if (pinfo.NodeResetDate !== today || temp_unlimited_config.is_unlimited()) {
        pinfo.BoxId = 1;
        pinfo.OpenBoxNum = 0;
    }
    pinfo.NodeResetDate = today;
    save_feature_state(conn, player_id, "petoutinfo", state);
    return ok(_petout_payload(state));
}

function _petoutinfo_getpetoutranklist(conn, player_id, data, ctx) {
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const ranks = [];
    for (const row of rank_fixtures() || []) {
        const entry = { ...row };
        entry.Score = Math.max(200, 1500 - entry.Rank * 150);
        entry.GuildRank = entry.Rank;
        ranks.push(entry);
    }
    return ok({
        RankList: ranks,
        List: ranks,
        MyRank: state.PetOutInfo.Rank ?? 1,
        GuildRank: state.PetOutInfo.GuildRank ?? 1,
        Score: state.PetOutInfo.Score ?? 0,
    });
}

const PET_SHOP_REFRESH_INTERVAL = 7200;
const PET_SHOP_MAX_REFRESH_COUNT = 8;

function _with_pet_shop(conn, player_id, action) {
    conn.execute("SAVEPOINT pet_shop");
    try {
        const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
        const now = nowTs();
        const next_refresh = _as_int(state.ShopNextRefreshTime, 0);
        const expired = next_refresh > 0 && next_refresh <= now;
        if (expired) {
            state.ShopRevision = _as_int(state.ShopRevision, 0) + 1;
            state.ShopList = _default_pet_shop(state.ShopRevision);
            state.PlayerRefreshCount = 0;
        }
        if (expired || next_refresh <= 0) {
            state.ShopNextRefreshTime = now + PET_SHOP_REFRESH_INTERVAL;
        }

        const pending = _as_int(state.WarfarespiritInfo.PetCoin, 0);
        if (pending > 0) {
            const wallet = load_feature_state(conn, player_id, "v600_wallet", () => ({}));
            wallet.PetCoin = Math.max(0, _as_int(wallet.PetCoin, 0)) + pending;
            save_feature_state(conn, player_id, "v600_wallet", wallet);
            state.WarfarespiritInfo.PetCoin = 0;
        }
        if (pending > 0 || expired || next_refresh <= 0) {
            save_feature_state(conn, player_id, "petoutinfo", state);
        }

        const result = action(state, expired);
        conn.execute("RELEASE SAVEPOINT pet_shop");
        return result;
    } catch (error) {
        conn.execute("ROLLBACK TO SAVEPOINT pet_shop");
        conn.execute("RELEASE SAVEPOINT pet_shop");
        throw error;
    }
}

function _pet_shop_response(conn, player_id, state, avatar = {}) {
    const PetCoin = get_wallet_balance(conn, player_id, "PetCoin");
    const PlayerRefreshCount = _as_int(state.PlayerRefreshCount, 0);
    return ok({
        ShopList: state.ShopList,
        PetShopList: state.ShopList,
        WarfarespiritInfo: state.WarfarespiritInfo,
        PetCoin,
        PetShopInfo: Object.fromEntries(state.ShopList.map((item, index) => [
            String(index + 1),
            {
                PetOutSourceType: item.ResourceTypeSub,
                PetModudle: item.GoodsModelId,
                PetOutCount: item.SellNum,
                PetUseResourceTypeSub: 2404,
                PetUseCount: item.Price ?? item.NeedPetCoin,
                IsSell: _as_int(item.IsBuy, 0) ? 1 : 0,
            },
        ])),
        RefreshMysteryShopMaxNum: PET_SHOP_MAX_REFRESH_COUNT,
        FreeCount: Math.max(0, 1 - PlayerRefreshCount),
        PlayerRefreshCount,
        ShopNextRefreshTime: state.ShopNextRefreshTime,
    }, { ...avatar, PetCoin });
}

function _petoutinfo_getpetshoplist(conn, player_id, data, ctx) {
    return _with_pet_shop(conn, player_id, (state) => _pet_shop_response(conn, player_id, state));
}

function _petoutinfo_petoutbuygoods(conn, player_id, data, ctx) {
    return _with_pet_shop(conn, player_id, (state, expired) => {
        if (expired) {
            return err("Cửa hàng đã sang kỳ mới, vui lòng tải lại danh sách");
        }

        const goods_id = Number(_arg(data, 0));
        const shop = state.ShopList;
        const item = Number.isInteger(goods_id) && goods_id >= 1 ? shop[goods_id - 1] : undefined;
        if (!item) {
            return err("Vật phẩm không tồn tại");
        }
        if (_as_int(item.IsBuy, 0)) {
            return err("Vật phẩm đã được mua");
        }

        const count = Math.max(1, _as_int(_arg(data, 1), 1));
        if (!temp_unlimited_config.is_unlimited() && (item.BuyCount ?? 0) + count > (item.MaxBuyCount ?? 99)) {
            return err("Đã đạt giới hạn mua");
        }

        const price = _as_int(item.Price ?? item.NeedPetCoin, 100) * count;
        const [spent, wallet_avatar] = spend_wallet(conn, player_id, "PetCoin", price);
        if (!spent) {
            return err("Không đủ Xu Thú Cưng");
        }

        const reward_groups = [
            {
                Goods: [
                    {
                        ResourceTypeSub: item.ResourceTypeSub ?? 1605,
                        GoodsModelId: item.GoodsModelId ?? 16050011,
                        Num: _as_int(item.SellNum, 1) * count,
                    },
                ],
            },
        ];
        const avatar = grant_reward_list(conn, player_id, reward_groups, ctx);
        if (!Object.hasOwn(avatar.GoodsInfo ?? {}, String(item.GoodsModelId ?? 16050011))) {
            throw new Error("Không thể cấp vật phẩm");
        }
        item.BuyCount = (item.BuyCount ?? 0) + count;
        item.IsBuy = 1;
        save_feature_state(conn, player_id, "petoutinfo", state);
        return ok({
            ShopList: shop,
            PetShopList: shop,
            WarfarespiritInfo: state.WarfarespiritInfo,
            BaseGetGameResourceList: reward_groups,
        }, mergeAvatars(avatar, wallet_avatar));
    });
}

function _petoutinfo_petshoprefresh(conn, player_id, data, ctx) {
    return _with_pet_shop(conn, player_id, (state, expired) => {
        let avatar = {};
        if (!expired) {
            const refresh_count = _as_int(state.PlayerRefreshCount, 0);
            if (refresh_count >= PET_SHOP_MAX_REFRESH_COUNT) {
                return err("Đã đạt giới hạn làm mới cửa hàng");
            }
            if (refresh_count >= 1) {
                let items;
                try {
                    items = apk_config_engine._load_items("PetoutConfig.json");
                } catch {
                    // Dùng phí mặc định khi không đọc được cấu hình.
                }
                const config = Array.isArray(items) ? items[0] : items?.[1];
                const resource = _as_str(config?.refreshUseResource) || "1605,16050010,1";
                const diamond = _as_int(config?.refreshUseDiamond, 20);
                let spent;
                [spent, avatar] = spend_resource_str(conn, player_id, resource, ctx);
                if (!spent) {
                    [spent, avatar] = spend_currency(conn, player_id, "diamond", diamond);
                    if (!spent) {
                        conn.execute("ROLLBACK TO SAVEPOINT pet_shop");
                        return err("Không đủ Lệnh Làm Mới hoặc Kim Cương");
                    }
                }
            }
            state.ShopRevision = _as_int(state.ShopRevision, 0) + 1;
            state.ShopList = _default_pet_shop(state.ShopRevision);
            state.PlayerRefreshCount = refresh_count + 1;
            save_feature_state(conn, player_id, "petoutinfo", state);
        }
        return _pet_shop_response(conn, player_id, state, avatar);
    });
}

function _petoutinfo_testaddpetcoin(conn, player_id, data, ctx) {
    if (!temp_unlimited_config.is_unlimited()) return err("Disabled in production");
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const amount = Math.max(1, Math.min(1000000, _as_int(_arg(data, 0), 1000)));
    state.WarfarespiritInfo.PetCoin += amount;
    save_feature_state(conn, player_id, "petoutinfo", state);
    return ok({ WarfarespiritInfo: state.WarfarespiritInfo });
}

function _petoutinfo_testaddpetsoul(conn, player_id, data, ctx) {
    if (!temp_unlimited_config.is_unlimited()) return err("Disabled in production");
    const state = load_feature_state(conn, player_id, "petoutinfo", _default_petout_state);
    const amount = Math.max(1, Math.min(1000000, _as_int(_arg(data, 0), 1000)));
    state.WarfarespiritInfo.PetSoul += amount;
    save_feature_state(conn, player_id, "petoutinfo", state);
    return ok({ WarfarespiritInfo: state.WarfarespiritInfo });
}

// ---------------------------------------------------------------------------
// 8. Xxbz (4 methods) & 9. XxbzInfo (1 method)
// ---------------------------------------------------------------------------

function _default_xxbz_state() {
    const list = [];
    for (let i = 1; i <= 3; i++) {
        list.push({
            Id: i,
            TreasureId: i,
            BoxId: i,
            StageId: i,
            Status: 0,
            IsPass: 0,
            IsDraw: 0,
            DrawnMaxNum: 0,
            HighestHurt: 0,
            RemainCount: 5,
            EnemyModelId: apk_full_parity_engine.pick_authentic_enemy_model("xxbz", i, {}),
            EnemyLv: 20 + i * 5,
        });
    }
    return {
        CooledTime: 0,
        RemainNum: 5,
        BuyCount: 0,
        XxbzInfo: {
            RemainNum: 5,
            MaxNum: 5,
            BuyCount: 0,
            CooledTime: 0,
            CurrBoxId: 1,
        },
        XxbzList: list,
    };
}

// Số mốc KC Kho Báu đã nhận hôm nay theo sổ cái. Chỉ dùng một lần, lúc đổi sang luật nhận lại hằng ngày.
function _xxbz_claims_today(conn, player_id) {
    const day = new Date(Date.now() + 25200e3).toISOString().slice(0, 10).replace(/-/g, "");
    const rows = load_feature_state(conn, player_id, `rl_${day}`, () => ({ list: [] })).list ?? [];
    if (rows.length >= 600) return Infinity; // sổ trong ngày đã đầy, coi như đã nhận hết
    return rows.filter((r) => r.k === "diamond" && r.d > 0 && /^rpc:xxbz\.drawreward$/i.test(r.s)).length;
}

// Bỏ qua các mốc đã nhận trong chính ngày đổi luật.
function _xxbz_skip_claimed(box) {
    const skip = Array.isArray(box.Skip) ? box.Skip : [];
    for (const tier of _XXBZ_TIERS) {
        if (tier <= _as_int(box.DrawnMaxNum, 0)) continue;
        if (!skip.includes(tier)) break;
        box.DrawnMaxNum = tier;
    }
}

function _normalize_xxbz_state(state, conn, player_id) {
    const items = Array.isArray(state.XxbzList) ? state.XxbzList : [];
    const seen_ids = new Set();
    const normalized = [];
    for (let i = 0; i < items.length; i++) {
        const idx = i + 1;
        const row = items[i];
        if (!_isPlainObject(row)) {
            continue;
        }
        const tid = _as_int(row.TreasureId ?? row.Id, idx);
        if (tid < 1 || tid > 3 || seen_ids.has(tid)) {
            continue;
        }
        seen_ids.add(tid);
        const entry = { ...row };
        if (entry.Id === undefined) entry.Id = tid;
        entry.TreasureId = tid;
        if (entry.BoxId === undefined) entry.BoxId = tid;
        if (entry.StageId === undefined) entry.StageId = tid;
        if (entry.DrawnMaxNum === undefined) entry.DrawnMaxNum = 0;
        if (entry.HighestHurt === undefined) entry.HighestHurt = 0;
        if (entry.RemainCount === undefined) entry.RemainCount = 5;
        const emid = _as_int(entry.EnemyModelId, 0);
        if (_BDD_PROTAGONIST_AND_CN_MODELS.has(emid) || emid <= 0) {
            entry.EnemyModelId = apk_full_parity_engine.pick_authentic_enemy_model("xxbz", tid, {});
        }
        normalized.push(entry);
    }
    for (let tid = 1; tid <= 3; tid++) {
        if (!seen_ids.has(tid)) {
            normalized.push({
                Id: tid,
                TreasureId: tid,
                BoxId: tid,
                StageId: tid,
                Status: 0,
                IsPass: 0,
                IsDraw: 0,
                DrawnMaxNum: 0,
                HighestHurt: 0,
                RemainCount: 5,
                EnemyModelId: apk_full_parity_engine.pick_authentic_enemy_model("xxbz", tid, {}),
                EnemyLv: 20 + tid * 5,
            });
        }
    }
    normalized.sort((a, b) => _as_int(a.TreasureId, 0) - _as_int(b.TreasureId, 0));
    state.XxbzList = normalized;

    // Dữ liệu cũ thiếu XxbzInfo/BuyCount/CooledTime: dựng lại từ chính số đã lưu, không cộng lượt, không mở lại mốc.
    if (state.BuyCount === undefined) state.BuyCount = 0;
    if (state.CooledTime === undefined) state.CooledTime = 0;
    if (!_isPlainObject(state.XxbzInfo)) {
        state.XxbzInfo = {
            RemainNum: 5,
            MaxNum: 5,
            BuyCount: _as_int(state.BuyCount, 0),
            CooledTime: _as_int(state.CooledTime, 0),
            CurrBoxId: 1,
        };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const day = Math.floor((nowSec + 7 * 3600) / 86400);
    const kcMode = kc2027On(nowSec) ? "once" : "daily";
    const sameDay = state.ResetDay === day;
    if (!sameDay) {
        state.ResetDay = day;
        state.BuyCount = 0;
        if (state.XxbzInfo) {
            state.XxbzInfo.BuyCount = 0;
        }
        for (const box of state.XxbzList) {
            box.RemainCount = 5;
            box.HighestHurt = 0;
            box.DrawnMaxNum = 0; // mỗi mốc nhận lại hằng ngày
            delete box.Skip;
            box.IsPass = 0;
            box.IsDraw = 0;
            box.Status = 0;
        }
    }

    // KcMode giữ nguyên chữ "once" để bản r906 trở về trước (máy dự phòng) không mở lại mốc 500 KC.
    if (state.KcMode !== kcMode) {
        state.KcMode = kcMode;
        for (const box of state.XxbzList) {
            if (kcMode === "once" || _as_int(box.Status, 0) !== 2) box.DrawnMaxNum = 0;
        }
    }

    // Đổi luật một lần: từ "mỗi mốc một lần" sang "nhận lại hằng ngày". Mốc nhận từ ngày trước mở lại,
    // mốc đã nhận trong chính hôm nay thì không.
    if (kcMode === "once" && state.KcRule !== 2) {
        state.KcRule = 2;
        if (sameDay) {
            let claims = _xxbz_claims_today(conn, player_id);
            if (claims === 0 && state.XxbzList.some((b) => _as_int(b.Status, 0) === 2)) claims = Infinity;
            for (const box of state.XxbzList) {
                const limit = Math.min(_as_int(box.DrawnMaxNum, 0), _as_int(box.HighestHurt, 0));
                const reached = claims > 0 && _as_int(box.IsPass, 0) === 1 ? _XXBZ_TIERS.filter((t) => t <= limit) : [];
                box.Skip = reached.slice(Math.max(0, reached.length - claims));
                box.DrawnMaxNum = 0;
                _xxbz_skip_claimed(box);
            }
        }
    }

    state.RemainNum = Math.max(
        temp_unlimited_config.is_unlimited() ? 5 : 0,
        ...state.XxbzList.map((b) => Math.max(0, _as_int(b.RemainCount, 0))),
    );
    if (state.XxbzInfo) {
        state.XxbzInfo.RemainNum = state.RemainNum;
    }
    return state;
}

function _xxbz_getinfo(conn, player_id, data, ctx) {
    const state = _normalize_xxbz_state(load_feature_state(conn, player_id, "xxbz", _default_xxbz_state), conn, player_id);
    save_feature_state(conn, player_id, "xxbz", state);
    return ok({
        ...(kc2027On() ? { KcInfo: kcInfo(conn, player_id) } : {}),
        CooledTime: state.CooledTime,
        RemainNum: state.RemainNum,
        XxbzInfo: state.XxbzInfo,
        XxbzList: state.XxbzList,
    });
}

const _XXBZ_BOSS_INFO = {
    1: [12010012, "Naraku Yokai"],
    2: [12010011, "Tama Kiyko"],
    3: [12010014, "Quỷ Đá"],
};

// Theo public/src/Config/XxbzRewardBaseRelation.lua và XxbzModel.lua
const _XXBZ_TIERS = [30000, 60000, 100000, 200000, 350000, 700000, 1100000, 2000000, 12000000];
const _XXBZ_REWARDS = {
    1: [51000, 61000, 71000, 81000, 91000, 101000, 111000, 122000, 122000],
    2: [20, 24, 28, 33, 37, 41, 45, 49, 49],
    3: [24, 29, 33, 38, 43, 48, 52, 57, 57],
};
const _XXBZ_TIER_KC = 200; // gốc mỗi mốc, chưa tính VIP và chăm; khớp onceRewardNum trong XxbzRewardBaseRelation.lua

function _xxbz_hurt_rewards(box_id, hurt) {
    let tier = -1;
    while (tier + 1 < _XXBZ_TIERS.length && hurt >= _XXBZ_TIERS[tier + 1]) tier += 1;
    const num = tier < 0 ? 0 : (_XXBZ_REWARDS[box_id]?.[tier] ?? 0);
    if (num <= 0) return [];
    if (box_id === 2) return [{ Goods: [_resource_entry(1605, 16050001, num)] }];
    return [{ PlayerAttr: [_resource_entry(box_id === 1 ? 1112 : 1116, 0, num)] }];
}

function _build_xxbz_boss_fight_info(conn, player_id, box_id, box, ctx) {
    const [boss_mid, boss_name] = _XXBZ_BOSS_INFO[Math.trunc(box_id)] || [12010012, "Naraku Yokai"];
    const fight_info = _build_fight_info(
        conn,
        player_id,
        boss_mid,
        _as_int(box.EnemyLv, 35),
        15,
        box_id,
        ctx,
    );
    const objs = Array.isArray(fight_info.FightObjs) ? fight_info.FightObjs : [];
    if (objs.length > 0 && _isPlainObject(objs[0])) {
        const heros = Array.isArray(objs[0].Heros) ? objs[0].Heros : Array.from({ length: 12 }, () => ({}));
        const models = (_isPlainObject(ctx) ? ctx.HERO_MODELS : null) || {};
        const hm = models[boss_mid] ?? models[String(boss_mid)] ?? {};
        const infinite_hp = 999_999_999;
        const boss_unit = {
            HIT: 10000, DOD: 0, CRI: 500, TEN: 0, BLO: 0, BOG: 0,
            CRId: 0, TEND: 0, DAM: 0, CP: 0, BCP: 0, CPR: 0, BCPR: 0,
            DAMADD: 0, DAMCUT: 0, DAMADDR: 0, DAMCUTR: 0,
            RADAMADDR: 0, RADAMCUTR: 0, RBDAMADDR: 0, RBDAMCUTR: 0,
            RCDAMADDR: 0, RCDAMCUTR: 0,
            HeroModelId: boss_mid,
            NpcName: boss_name,
            NAId: Number(hm.NAID || 1001129),
            RAId: Number(hm.RAID || 1002129),
            LargePic: hm.largePic || "hero_yulingjiegeng",
            Quality: Number(hm.quality || 18),
            RaceId: Number(hm.raceID || 1),
            Lv: _as_int(box.EnemyLv, 35),
            HP: infinite_hp,
            MaxHP: infinite_hp,
            TotalHp: infinite_hp,
            AP: 800,
            DEF: 200,
            FSP: 100,
            SlotId: 8,
            RP: 50,
            BuffList: "",
            Step: 0,
            RebornStep: 0,
            IsBoss: true,
            BodyTypeR: 14000,
        };
        for (let idx = 6; idx < 12; idx++) {
            heros[idx] = {};
        }
        // Place single boss in the center of the enemy side (SlotId 8 -> index 7)
        heros[7] = boss_unit;
        objs[0].Heros = heros;
    }
    return fight_info;
}

function _xxbz_getfightinfo(conn, player_id, data, ctx) {
    const state = _normalize_xxbz_state(load_feature_state(conn, player_id, "xxbz", _default_xxbz_state), conn, player_id);
    save_feature_state(conn, player_id, "xxbz", state);
    const box_id = _as_int(_arg(data, 0), 1);
    const box = state.XxbzList.find((b) => _as_int(b.TreasureId ?? b.Id) === box_id);
    if (!box) {
        return err("Không tìm thấy rương tương ứng!");
    }
    const fight_info = _build_xxbz_boss_fight_info(conn, player_id, box.Id, box, ctx);
    globalThis.__INU_XXBZ_SHADOW__?.remember(player_id, box.Id, fight_info);
    return ok({ FightInfo: fight_info });
}

function _xxbz_fight(conn, player_id, data, ctx) {
    const state = _normalize_xxbz_state(load_feature_state(conn, player_id, "xxbz", _default_xxbz_state), conn, player_id);

    const box_id = _as_int(_arg(data, 0), state.XxbzInfo.CurrBoxId ?? 1);
    const is_unlimited = temp_unlimited_config.is_unlimited();
    let hurt = Math.max(0, _as_int(_arg(data, 3), 0));
    const skipRaw = _arg(data, 5);
    const isSkip = skipRaw === true || skipRaw === 1 || String(skipRaw).toLowerCase() === "true" || String(skipRaw) === "1";
    const box = state.XxbzList.find((b) => _as_int(b.TreasureId ?? b.Id) === box_id);
    if (!box) {
        return err("Không tìm thấy rương tương ứng!");
    }
    if (!is_unlimited && _as_int(box.RemainCount, 0) <= 0) {
        return err("Đã hết lượt khiêu chiến hôm nay!");
    }
    globalThis.__INU_XXBZ_SHADOW__?.submit(player_id, box.Id, {
        clientDamage: Math.max(0, _as_int(_arg(data, 3), 0)),
        data: _arg(data, 2),
        isSkip,
    });
    if (isSkip) {
        // Bỏ qua trận: lấy kỷ lục cũ, nhưng nếu client báo ST cao hơn (hoặc chưa có kỷ lục) thì tính ST thật
        hurt = Math.max(hurt, Math.max(0, _as_int(box.HighestHurt, 0)));
    }
    if (!is_unlimited) {
        const { fighters } = buildTeamSideFighters(conn, player_id, ctx, false);
        const sumAP = fighters.reduce((sum, fighter) => sum + fighter.AP, 0);
        const damagePerRound = fighters.reduce((sum, fighter) => sum + fighter.AP * 1.55 * 1.5, 0);
        const fallbackCap = Math.max(30000, Math.trunc(FIGHT_VERIFY_TOLERANCE * damagePerRound * 30));
        // Trần chống gian lận tính rộng (25x AP/hiệp) để không cắt nhầm ST có kỹ năng, bạo kích và buff.
        const maxPlausible = Math.min(
            Number.MAX_SAFE_INTEGER,
            Math.max(30000, Math.trunc(FIGHT_VERIFY_TOLERANCE * sumAP * 25 * 30))
        );
        // Client không gửi được ST (báo 0) — kể cả khi bỏ qua trận mà chưa có kỷ lục trong ngày:
        // ước lượng thận trọng (~10 hiệp) thay vì 0, tránh mất lượt mà không nhận ST và quà.
        if (hurt <= 0) {
            hurt = Math.max(1, Math.min(fallbackCap, Math.trunc(damagePerRound * 10)));
        }
        if (hurt > maxPlausible) {
            console.warn("[FightVerify] xxbz damage clamped", { player_id, box_id, hurt, maxPlausible });
            hurt = Math.min(hurt, maxPlausible);
        }
    }
    box.Status = 1;
    box.IsPass = 1;
    box.HighestHurt = Math.max(_as_int(box.HighestHurt, 0), hurt);
    state.TotalFights = (Number(state.TotalFights) || 0) + 1;
    state.MaxHurt = Math.max(Number(state.MaxHurt) || 0, hurt);
    box.RemainCount = Math.max(is_unlimited ? 5 : 0, _as_int(box.RemainCount, 5) - 1);
    state.RemainNum = state.XxbzInfo.RemainNum = Math.max(
        is_unlimited ? 5 : 0,
        ...state.XxbzList.map((b) => Math.max(0, _as_int(b.RemainCount, 0))),
    );
    state.XxbzInfo.CurrBoxId = box.Id;

    const reward_groups = _xxbz_hurt_rewards(_as_int(box.TreasureId, 1), hurt);
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "xxbz", state);

    const fight_info = _build_xxbz_boss_fight_info(conn, player_id, box.Id, box, ctx);
    return ok(
        {
            IsSuccess: true,
            Statu: 1,
            TargetCsHp: [],
            IsTriggerTrader: 0,
            BossInfo: { BoxId: box.Id },
            FightInfo: fight_info,
            HurtValue: hurt,
            BaseGetGameResourceList: reward_groups,
            ExtraGetGameResource: [],
            RemainNum: state.RemainNum,
            XxbzInfo: state.XxbzInfo,
            XxbzList: state.XxbzList,
        },
        avatar,
    );
}

function _xxbz_drawreward(conn, player_id, data, ctx) {
    const state = _normalize_xxbz_state(load_feature_state(conn, player_id, "xxbz", _default_xxbz_state), conn, player_id);
    const box_id = _as_int(_arg(data, 0), state.XxbzInfo.CurrBoxId ?? 1);
    const req_hurt = _as_int(_arg(data, 1), 0);
    const box = state.XxbzList.find((b) => _as_int(b.TreasureId ?? b.Id) === box_id);
    if (!box) {
        return err("Không tìm thấy rương tương ứng!");
    }
    if (_as_int(box.IsPass, 0) !== 1) {
        return err("Chưa vượt ải, không thể nhận rương thưởng!");
    }
    const next_tier = _XXBZ_TIERS.find((t) => t > _as_int(box.DrawnMaxNum, 0));
    if (next_tier === undefined || req_hurt !== next_tier) {
        return err("Đã nhận rương này rồi!");
    }
    if (_as_int(box.HighestHurt, 0) < next_tier) {
        return err("Chưa đạt sát thương yêu cầu!");
    }
    box.DrawnMaxNum = next_tier;
    _xxbz_skip_claimed(box);
    box.Status = 2;

    const { reward, bonus } = addKcBonus(conn, player_id, _make_reward_groups(0, kc2027On() ? _XXBZ_TIER_KC : 500)[0][0]);
    const reward_groups = [reward];
    const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
    save_feature_state(conn, player_id, "xxbz", state);

    const enemy_mid = apk_full_parity_engine.pick_authentic_enemy_model(
        "xxbz",
        box.Id,
        (_isPlainObject(ctx) ? ctx.HERO_MODELS : null) || {},
    );
    const fight_info = _build_fight_info(
        conn,
        player_id,
        enemy_mid,
        _as_int(box.EnemyLv, 25),
        15,
        box.Id,
        ctx,
    );
    return ok(
        {
            FightInfo: fight_info,
            RemainNum: state.RemainNum,
            XxbzList: state.XxbzList,
            XxbzInfo: state.XxbzInfo,
            BaseGetGameResourceList: reward_groups,
            KcNote: kcNote(bonus),
            ...(kc2027On() ? { KcInfo: kcInfo(conn, player_id) } : {}),
        },
        avatar,
    );
}

function _xxbzinfo_buycount(conn, player_id, data, ctx) {
    const state = _normalize_xxbz_state(load_feature_state(conn, player_id, "xxbz", _default_xxbz_state), conn, player_id);
    const tid = _as_int(_arg(data, 0), 0);
    let avatar = {};
    if (_as_int(state.BuyCount, 0) > 0) {
        const [spent, spentAvatar] = spend_currency(conn, player_id, "diamond", 20);
        avatar = spentAvatar;
        if (!spent) {
            return err("Không đủ Kim Cương");
        }
    }

    state.BuyCount = _as_int(state.BuyCount, 0) + 1;
    state.XxbzInfo.BuyCount = state.BuyCount;
    for (const b of state.XxbzList) {
        if (tid === 0 || _as_int(b.TreasureId ?? b.Id) === tid) {
            b.RemainCount = _as_int(b.RemainCount, 0) + 1;
        }
    }
    state.RemainNum = state.XxbzInfo.RemainNum = Math.max(
        temp_unlimited_config.is_unlimited() ? 5 : 0,
        ...state.XxbzList.map((b) => Math.max(0, _as_int(b.RemainCount, 0))),
    );
    save_feature_state(conn, player_id, "xxbz", state);
    return ok(
        {
            RemainNum: state.RemainNum,
            XxbzInfo: state.XxbzInfo,
        },
        avatar,
    );
}

// ---------------------------------------------------------------------------
// Dispatcher (exact 50 RPC methods)
// ---------------------------------------------------------------------------

const _HANDLERS = {
    // battle (1)
    "battle.getsays": _battle_getsays,
    // barragepve (2)
    "barragepve.getlast": _barragepve_getlast,
    "barragepve.send": _barragepve_send,
    // bddinfo (12)
    "bddinfo.info": _bddinfo_info,
    "bddinfo.reset": _bddinfo_reset,
    "bddinfo.getbuffs": _bddinfo_getbuffs,
    "bddinfo.selectbuff": _bddinfo_selectbuff,
    "bddinfo.getfightinfo": _bddinfo_getfightinfo,
    "bddinfo.fight": _bddinfo_fight,
    "bddinfo.onekeythreestar": _bddinfo_onekeythreestar,
    "bddinfo.onekeymax": _bddinfo_onekeymax,
    "bddinfo.rewardbox": _bddinfo_rewardbox,
    "bddinfo.ranking": _bddinfo_ranking,
    "bddinfo.buyshop": _bddinfo_buyshop,
    "bddinfo.equipshopinfo": _bddinfo_equipshopinfo,
    "bddinfo.equipshopexchange": _bddinfo_equipshopexchange,
    // crusadeinfo (8)
    "crusadeinfo.getinfo": _crusadeinfo_getinfo,
    "crusadeinfo.friendsinfo": _crusadeinfo_friendsinfo,
    "crusadeinfo.heropatrol": _crusadeinfo_heropatrol,
    "crusadeinfo.refreshinfoforone": _crusadeinfo_refreshinfoforone,
    "crusadeinfo.getfightinfo": _crusadeinfo_getfightinfo,
    "crusadeinfo.fight": _crusadeinfo_fight,
    "crusadeinfo.receiveeventreward": _crusadeinfo_receiveeventreward,
    "crusadeinfo.friendfireout": _crusadeinfo_friendfireout,
    // ggzj (8)
    "ggzj.getggzjinfo": _ggzj_getggzjinfo,
    "ggzj.getfightbeforeinfo": _ggzj_getfightbeforeinfo,
    "ggzj.fight": _ggzj_fight,
    "ggzj.hire": _ggzj_hire,
    "ggzj.formationchang": _ggzj_formationchang,
    "ggzj.receiveboxrewards": _ggzj_receiveboxrewards,
    "ggzj.receiveclearancerewards": _ggzj_receiveclearancerewards,
    "ggzj.refreshggzjnpc": _ggzj_refreshggzjnpc,
    // monstertowerinfo (1)
    "monstertowerinfo.fight": _monstertowerinfo_fight,
    // petoutinfo (13)
    "petoutinfo.buystep": _petoutinfo_buystep,
    "petoutinfo.fight": _petoutinfo_fight,
    "petoutinfo.formation": _petoutinfo_formation,
    "petoutinfo.getpetoutinfo": _petoutinfo_getpetoutinfo,
    "petoutinfo.getpetoutranklist": _petoutinfo_getpetoutranklist,
    "petoutinfo.getpetshoplist": _petoutinfo_getpetshoplist,
    "petoutinfo.nextnode": _petoutinfo_nextnode,
    "petoutinfo.openbox": _petoutinfo_openbox,
    "petoutinfo.petoutbuygoods": _petoutinfo_petoutbuygoods,
    "petoutinfo.petshoprefresh": _petoutinfo_petshoprefresh,
    "petoutinfo.resetnodeinfo": _petoutinfo_resetnodeinfo,
    // xxbz (4)
    "xxbz.getinfo": _xxbz_getinfo,
    "xxbz.getfightinfo": _xxbz_getfightinfo,
    "xxbz.fight": _xxbz_fight,
    "xxbz.drawreward": _xxbz_drawreward,
    // xxbzinfo (1)
    "xxbzinfo.buycount": _xxbzinfo_buycount,
};

function _object_args_to_array(obj) {
    if (!_isPlainObject(obj)) {
        return [];
    }
    const keys = Object.keys(obj);
    const offset = Object.prototype.hasOwnProperty.call(obj, "0") ? 0 : 1;
    const entries = [];
    let max_idx = -1;
    for (let i = 0; i < keys.length; i += 1) {
        const k = keys[i];
        if (!/^(0|[1-9]\d*)$/.test(k)) {
            continue;
        }
        const idx = Number(k) - offset;
        if (idx >= 0 && idx < 64) {
            entries.push([idx, obj[k]]);
            if (idx > max_idx) {
                max_idx = idx;
            }
        }
    }
    if (entries.length === 0) {
        return [];
    }
    const out = new Array(max_idx + 1).fill(undefined);
    for (let i = 0; i < entries.length; i += 1) {
        out[entries[i][0]] = entries[i][1];
    }
    return out;
}

export function handle_pve_dungeons_rpc(conn, player_id, key, data, ctx) {
    const handler = _HANDLERS[String(key || "").trim().toLowerCase()];
    if (!handler) {
        return null;
    }
    const safe_data = Array.isArray(data) ? data : (_isPlainObject(data) ? _object_args_to_array(data) : []);
    const safe_ctx = _isPlainObject(ctx) ? ctx : {};
    return handler(conn, player_id, safe_data, safe_ctx);
}
