import { nowTs, uuid4, getR25Config, loadCfg, parseLuaItemsTable, normalizeHeroRebornId } from "./runtime_env.js";
import * as admin_engine from "./admin_engine.js";
import * as mp from "./multiplayer_store.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import { extraGoods, extraGoodsRow, loadShopDaily, OLD_GOODS_CAT, shopNewOn, syncRenameCardPrice } from "./shop_catalog.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import {
    load_feature_state,
    save_feature_state,
    spend_currency,
    spend_resource_str,
    grant_reward_list,
    get_month_card_bonus,
    hydrate_reward_groups,
    MAX_ENTITIES_PER_KIND,
    maxNonStackableEntitiesInReward,
    check_bag_capacity_for_rewards,
    ok,
    err,
    R25_CONFIG,
    SHOP_GOODS,
    SHOP_GIFTS,
    mystery_stock,
} from "./rpc_common.js";
import * as rpc_pvp_social from "./rpc_pvp_social.js";
import * as rpc_v600_features from "./rpc_v600_features.js";
import { trustClaimedWin } from "./pve_win_check.js";
import { kc2027On } from "./kc_2027.js";
import { addKcBonus, kcNote } from "./kc_bonus.js";
import { charge_sweep } from "./sweep_cost.js";
import { FIGHT_HP, tuneBoss } from "./yeu_vuong.js";
import { activeDrops, rollDrops } from "./event_effects.js";
import { merge_reward_dict } from "./apk_config_engine.js";
import { mergeAvatarDiff, mergeAvatars } from "./avatar_merge.js";

const emptyObject = () => ({});
const ascending = (a, b) => a - b;

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function get(record, key, fallback) {
    return Object.hasOwn(record, key) ? record[key] : fallback;
}

const MAX_SAFE_COUNT = 9000000000000000; // 9e15 (handles 10^15 chests without IEEE-754 overflow)

function parseIntegerString(value) {
    const trimmed = value.trim();
    if (!trimmed) return NaN;
    if (/^[+-]?\d(?:_?\d)*$/.test(trimmed)) {
        return Number(trimmed.replaceAll("_", ""));
    }
    // Also accept Lua scientific notation (e.g. "1e+15", "1000000000000000.0")
    const num = Number(trimmed);
    return Number.isFinite(num) ? Math.trunc(num) : NaN;
}

function integer(value, fallback = 0) {
    let result = NaN;
    if (typeof value === "number") result = Math.trunc(value);
    if (typeof value === "string") result = parseIntegerString(value);
    if (typeof value === "boolean") result = Number(value);
    if (!Number.isFinite(result)) return fallback;
    if (result > MAX_SAFE_COUNT) return MAX_SAFE_COUNT;
    if (result < -MAX_SAFE_COUNT) return -MAX_SAFE_COUNT;
    return result;
}

function safeMulCount(a, b) {
    const na = Math.max(0, integer(a, 0));
    const nb = Math.max(0, integer(b, 0));
    if (na === 0 || nb === 0) return 0;
    if (na > Math.floor(MAX_SAFE_COUNT / nb)) return MAX_SAFE_COUNT;
    return na * nb;
}

export function _get_player_level(conn, player_id) {
    const row = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
    return row?.lv == null ? 1 : integer(row.lv);
}

export function _round32g_arg(data, index, defaultValue = 0) {
    return index < (data?.length ?? 0) ? data[index] : defaultValue;
}

export function _round32g_int(value, defaultValue = 0) {
    if (Number.isInteger(value)) return value;
    if (typeof value !== "string") return defaultValue;
    const result = parseIntegerString(value);
    return Number.isFinite(result) ? result : defaultValue;
}

export function _round32g_state(conn, player_id, feature, factory) {
    let state = load_feature_state(conn, player_id, feature, () => null);
    if (state == null) {
        state = factory();
        save_feature_state(conn, player_id, feature, state);
    }
    return state;
}

export function _round32g_reward(gold = 2000, goods = 1, model = 16050001, resource_type = 1605) {
    return {
        PlayerAttr: [{ ResourceTypeSub: 1112, ModelId: 0, Num: gold, Count: gold }],
        Goods: [{
            ResourceTypeSub: resource_type,
            ModelId: model,
            GoodsModelId: model,
            Num: goods,
            Count: goods,
        }],
    };
}

export function _round32g_claim(conn, player_id, ctx, feature, state, value, rewards, avatar = null) {
    const received = rewards.length > 0 ? grant_reward_list(conn, player_id, rewards, ctx) : {};
    const goods = { ...avatar?.GoodsInfo, ...received?.GoodsInfo };
    const rebornGoods = { ...avatar?.RebornGoodsList, ...received?.RebornGoodsList };
    const resultAvatar = mergeAvatars(avatar, received);
    if (Object.keys(goods).length > 0) resultAvatar.GoodsInfo = goods;
    if (Object.keys(rebornGoods).length > 0) resultAvatar.RebornGoodsList = rebornGoods;
    save_feature_state(conn, player_id, feature, state);
    return ok({ ...value, BaseGetGameResourceList: rewards }, resultAvatar);
}

const fighterStats = (
    "HIT DOD CRI TEN BLO BOG CRId TEND DAM CP BCP CPR BCPR DAMADD DAMCUT " +
    "DAMADDR DAMCUTR RADAMADDR RADAMCUTR RBDAMADDR RBDAMCUTR RCDAMADDR RCDAMCUTR " +
    "PSPVPADDR PSPVPCUTR"
).split(" ");

export function _build_fighter_object(
    models, modelId, hp, ap, defense, speed, slotId, level,
    { isEnemy = false, boss = false, step = 0, rebornStep = 0, rebornId = 0, demonBuff = "", prop = {}, npcName = null, heroId = null, fashionModelId = 0, demonFashionId = 0, demonLv = 0 } = {},
) {
    const safeHp = Math.max(1, _round32g_int(hp, 3000));
    const safeAp = Math.max(1, _round32g_int(ap, 200));
    const safeDef = Math.max(0, _round32g_int(defense, 100));
    const safeFsp = Math.max(1, _round32g_int(speed, 150));
    const safeLv = Math.max(1, _round32g_int(level, 1));
    const mid = _round32g_int(modelId, 12010001);
    const model = models[mid] ?? models[String(mid)] ?? {};
    const isBoss = Boolean(boss && isEnemy);
    const stats = Object.fromEntries(fighterStats.map((name) => [name, _round32g_int(prop[name])]));
    // Gộp tổng chỉ số PvP (gồm cả thiên phú pet), không thấp hơn 0
    stats.PSPVPADDR = Math.max(0, stats.PSPVPADDR, _round32g_int(prop.PVPDAMADDR));
    stats.PSPVPCUTR = Math.max(0, stats.PSPVPCUTR, _round32g_int(prop.PVPDAMCUTR));
    const resolvedName = npcName !== null && npcName !== undefined
        ? String(npcName)
        : (isEnemy ? apk_full_parity_engine.sanitize_npc_name(model.name, mid) : "");

    let largePic = model.largePic || "hero_beikongzhidecunminnan";
    let naId = integer(model.NAID || 1001129);
    let raId = integer(model.RAID || 1002129);
    const safeDemonLv = Math.min(20, Math.max(0, _round32g_int(demonLv, 0)));
    const safeDemonFashionId = Math.max(0, _round32g_int(demonFashionId, 0));
    const safeFashionModelId = Math.max(0, _round32g_int(fashionModelId, 0));
    const isProto =
        integer(model.specialType || 0) === 255 ||
        integer(model.ifLead || 0) === 1 ||
        [12010001, 12010004, 12010009, 12010010, 12010014, 12010015].includes(mid);

    if (safeDemonFashionId > 0) {
        const dfModels = apk_config_engine._load_items("DemonFashionModel.json") || {};
        const dfm = dfModels[safeDemonFashionId] || dfModels[String(safeDemonFashionId)] || null;
        if (dfm) {
            if (dfm.actionPic) largePic = String(dfm.actionPic);
            if (dfm.NAID) naId = integer(dfm.NAID);
            if (dfm.RAID) raId = integer(dfm.RAID);
        }
    } else if (isProto && safeFashionModelId > 0) {
        const fModels = apk_config_engine._load_items("FashionModel.json") || {};
        const fm = fModels[safeFashionModelId] || fModels[String(safeFashionModelId)] || null;
        if (fm) {
            if (fm.actionPic) largePic = String(fm.actionPic);
            if (fm.NAID) naId = integer(fm.NAID);
            if (fm.RAID) raId = integer(fm.RAID);
        }
    }

    return {
        ...(heroId ? { Id: String(heroId) } : {}),
        ...stats,
        HIT: _round32g_int(prop.HIT, 10000),
        CRI: _round32g_int(prop.CRI, 500),
        CRId: _round32g_int(get(prop, "CRId", prop.CRID)),
        HeroModelId: mid,
        NpcName: resolvedName,
        NAId: naId,
        RAId: apk_story_fap_engine.resolve_hero_rage_skill(mid, rebornId, raId),
        LargePic: largePic,
        Quality: integer(model.quality || 6),
        RaceId: integer(model.raceID || 1),
        Lv: safeLv,
        HP: safeHp,
        MaxHP: safeHp,
        TotalHp: safeHp,
        AP: safeAp,
        DEF: safeDef,
        FSP: safeFsp,
        SlotId: slotId,
        RP: _round32g_int(prop.RP, 50),
        BuffList: apk_story_fap_engine.apply_battle_buff_rules(
            prop?.BuffList != null
                ? (Array.isArray(prop.BuffList) ? prop.BuffList.join(",") : String(prop.BuffList))
                : apk_story_fap_engine.resolve_hero_battle_buff_list(mid, step, rebornId, demonBuff),
            naId,
            prop?.WFX
        ),
        Step: step,
        RebornStep: rebornStep,
        IsBoss: isBoss,
        BodyTypeR: isBoss ? 14000 : 10000,
        DemonLv: safeDemonLv,
        DemonFashionId: safeDemonFashionId,
    };
}

export function buildTeamSideFighters(conn, targetId, ctx, isEnemy = false) {
    const models = ctx?.HERO_MODELS ?? {};
    const slots6 = Array.from({ length: 6 }, emptyObject);
    if (!conn || !targetId) {
        return { slots6, fighters: [], fsp: 0, fap: 0, hasRealTeam: false, playerName: "" };
    }
    const pid = String(targetId);

    let playerRow = null;
    try {
        playerRow = conn.execute(
            "SELECT player_id, player_name, lv, fap, head_image_id, fashion_model_id FROM players WHERE player_id = ?",
            [pid],
        ).fetchone();
    } catch {
        playerRow = null;
    }
    if (!playerRow) {
        return { slots6, fighters: [], fsp: 0, fap: 0, hasRealTeam: false, playerName: "" };
    }
    const fashionState = load_feature_state(conn, pid, "fashion", emptyObject);
    const equippedFashionModelId = Math.max(
        0,
        _round32g_int(playerRow.fashion_model_id || fashionState?.DressModelId || fashionState?.FashionModelId, 0),
    );
    const demonState = load_feature_state(conn, pid, "v600_demon", emptyObject);
    const demonHeroes = isRecord(demonState?.Heroes) ? demonState.Heroes : {};

    const playerName = String(playerRow.player_name || "");
    const buildSlots = ctx?.build_slot_info;
    let slots = (typeof buildSlots === "function" ? buildSlots(conn, pid) : null) ?? [];
    if (!Array.isArray(slots) || slots.length === 0) {
        try {
            const rawSlots = conn.execute(
                `SELECT s.slot_id, s.hero_id, s.hero_model_id, s.fsp, s.hp, s.ap, s.def, s.fap,
                        h.lv, h.step
                 FROM player_slots AS s
                 LEFT JOIN player_heroes AS h ON h.id = s.hero_id
                 WHERE s.player_id = ? AND COALESCE(s.hero_model_id, 0) > 0
                 ORDER BY s.slot_id ASC LIMIT 6`,
                [pid],
            ).fetchall();
            slots = rawSlots.map((r) => ({
                SlotId: _round32g_int(r.slot_id, 1),
                HeroId: r.hero_id || "",
                HeroModelId: _round32g_int(r.hero_model_id, 0),
                ModelId: _round32g_int(r.hero_model_id, 0),
                Lv: _round32g_int(r.lv, _round32g_int(playerRow.lv, 1)),
                Step: _round32g_int(r.step, 0),
                RebornStep: 0,
                FAP: _round32g_int(r.fap, 0),
                Property: {
                    HP: _round32g_int(r.hp, 0),
                    AP: _round32g_int(r.ap, 0),
                    DEF: _round32g_int(r.def, 0),
                    FSP: _round32g_int(r.fsp, 200),
                },
            }));
        } catch {
            slots = [];
        }
    }

    // Số lần chuyển sinh lưu ở trạng thái "reborn", không có trong bảng tướng
    const rebornHeroes = load_feature_state(conn, pid, "reborn", emptyObject)?.heroes || {};
    const heroById = new Map();
    const heroByModel = new Map();
    try {
        const rows = conn.execute("SELECT * FROM player_heroes WHERE player_id = ?", [pid]).fetchall();
        for (const row of rows) {
            heroById.set(String(row.id), row);
            const midKey = _round32g_int(row.hero_model_id, 0);
            if (midKey > 0) {
                const prev = heroByModel.get(midKey);
                if (
                    !prev ||
                    _round32g_int(row.step, 0) > _round32g_int(prev.step, 0) ||
                    (_round32g_int(row.step, 0) === _round32g_int(prev.step, 0) && _round32g_int(row.lv, 0) > _round32g_int(prev.lv, 0))
                ) {
                    heroByModel.set(midKey, row);
                }
            }
        }
    } catch {
        // Fallback to slot data if hero rows unavailable.
    }

    const slotProps = load_feature_state(conn, pid, "slot_props", emptyObject);
    const slotForm = load_feature_state(conn, pid, "slot_formation", () =>
        Object.fromEntries(Array.from({ length: 6 }, (_, index) => [`Formation${index + 1}`, index + 1])));
    const slotToPos = new Map();
    if (isRecord(slotForm)) {
        for (let pos = 1; pos <= 6; pos += 1) {
            const slotId = _round32g_int(slotForm[`Formation${pos}`], pos);
            if (slotId >= 1 && slotId <= 6 && !slotToPos.has(slotId)) slotToPos.set(slotId, pos);
        }
    }

    const fighters = [];
    let slotFapSum = 0;
    for (const slot of slots) {
        const index = _round32g_int(slot.SlotId);
        const modelId = _round32g_int(slot.HeroModelId || slot.ModelId);
        if (index < 1 || index > 6 || modelId <= 0) continue;
        const row = heroById.get(String(slot.HeroId || "")) || heroByModel.get(modelId) || null;
        const hasRow = row != null && Object.keys(row).length > 0;
        const override = isRecord(slotProps) ? (slotProps[index] ?? slotProps[String(index)]) : null;
        const prop = { ...(isRecord(slot.Property) ? slot.Property : {}), ...(isRecord(override) ? override : {}) };
        const pos = slotToPos.get(index) ?? index;
        const battleSlotId = isEnemy ? 6 + pos : pos;
        const model = models[modelId] ?? models[String(modelId)] ?? {};
        const isLead = index === 1 || integer(model.ifLead || 0) === 1;
        const lv = _round32g_int(hasRow ? row.lv : slot.Lv, _round32g_int(playerRow.lv, 1));
        let step = _round32g_int(hasRow ? row.step : slot.Step, 0);
        if (step <= 0) {
            const slotFsp = _round32g_int(prop.FSP, 0);
            if (slotFsp > 0) {
                step = apk_story_fap_engine.infer_hero_step_from_slot_fsp(modelId, slotFsp, models);
            }
        }
        const rebornStep = _round32g_int(hasRow ? row.reborn_step : slot.RebornStep, 0);
        const dMeta = slot.HeroId ? (demonHeroes[String(slot.HeroId)] || {}) : {};
        const heroDemonLv = Math.max(_round32g_int(hasRow ? row.demon_lv : 0, 0), _round32g_int(dMeta.DemonLv, 0));
        const heroDemonFashionId = _round32g_int(dMeta.DemonFashionModelId || (hasRow ? row.demon_fashion_model_id : 0), 0);
        const fObj = _build_fighter_object(
            models, modelId,
            Math.max(1, _round32g_int(prop.HP, 5000)),
            Math.max(1, _round32g_int(prop.AP, 1200)),
            _round32g_int(prop.DEF, 300),
            _round32g_int(prop.FSP, 500),
            battleSlotId, lv,
            {
                isEnemy,
                boss: false,
                step,
                rebornStep,
                rebornId: normalizeHeroRebornId(model, _round32g_int(rebornHeroes[String(hasRow ? row.id : slot.HeroId)]?.RebornId, 0)),
                demonBuff: dMeta.DemonBuff || (hasRow ? row.demon_buff : "") || "",
                prop,
                npcName: isEnemy ? (isLead && playerName ? playerName : "") : "",
                heroId: slot.HeroId || `${pid}_s${index}`,
                fashionModelId: equippedFashionModelId,
                demonFashionId: heroDemonFashionId,
                demonLv: heroDemonLv,
            },
        );
        slots6[pos - 1] = fObj;
        fighters.push(fObj);
        slotFapSum += _round32g_int(slot.FAP, 0);
    }

    const fsp = fighters.reduce((sum, h) => sum + _round32g_int(h.FSP, 0), 0);
    const dbFap = _round32g_int(playerRow.fap, 0);
    const fap = dbFap > 0 ? dbFap : slotFapSum;
    return {
        slots6,
        fighters,
        fsp,
        fap,
        hasRealTeam: fighters.length > 0,
        playerName,
    };
}

export function _round32g_fight_info(
    conn, player_id, ctx, enemy_model = 12010001, enemy_hp = 3000,
    pvp = false, boss = false, mode = "default", stage_id = 1,
) {
    if (isRecord(enemy_model)) {
        ({
            enemy_model = 12010001, enemy_hp = 3000, pvp = false,
            boss = false, mode = "default", stage_id = 1,
        } = enemy_model);
    }
    if (typeof enemy_hp === "boolean") {
        pvp = enemy_hp;
        enemy_hp = 3000;
    }
    enemy_model = _round32g_int(enemy_model, 12010001);
    enemy_hp = Math.max(1, _round32g_int(enemy_hp, 3000));

    const models = ctx?.HERO_MODELS ?? {};
    function fighter(modelId, hp, ap, defense, speed, slotId, level, isEnemy = false,
        step = 0, rebornStep = 0, prop = {}) {
        return _build_fighter_object(models, modelId, hp, ap, defense, speed, slotId, level, {
            isEnemy, boss, step, rebornStep, prop,
        });
    }

    const myTeam = buildTeamSideFighters(conn, player_id, ctx, false);
    const heroes = Array.from({ length: 12 }, emptyObject);
    for (let i = 0; i < 6; i += 1) {
        if (myTeam.slots6[i] && Object.keys(myTeam.slots6[i]).length > 0) {
            heroes[i] = myTeam.slots6[i];
        }
    }
    if (!heroes.slice(0, 6).some((hero) => Object.keys(hero).length > 0)) {
        heroes[0] = fighter(12011005, 5000, 1200, 300, 500, 1, 35);
    }

    const leadLv = boss ? 35 : 30;
    const allyFap = myTeam.fap || 0;
    let enemyWave;
    if (enemy_model === 12010001 || mode !== "default") {
        enemyWave = apk_full_parity_engine.build_mode_enemy_wave(
            mode, stage_id, models, leadLv, boss ? 1 : 6, boss, 0,
            boss && enemy_hp !== 3000 ? enemy_hp : 0,
            allyFap,
        );
    } else if (boss) {
        enemyWave = [fighter(enemy_model, enemy_hp, 200, 100, 150, 7, leadLv, true)];
    } else {
        enemyWave = apk_full_parity_engine.build_mode_enemy_wave(mode, stage_id, models, leadLv, 6, false, 0, 0, allyFap);
        if (enemyWave.length > 0) {
            enemyWave[0] = fighter(enemy_model, enemy_hp, 200, 100, 150, 7, leadLv, true);
        }
    }

    // Trùm trong trận phải là con hiển thị trên màn hình chọn, không phải con do số ải chọn
    if (boss && enemyWave.length === 1 && enemy_model !== 12010001) {
        const shown = models[enemy_model] ?? models[String(enemy_model)];
        if (shown && enemyWave[0].HeroModelId !== enemy_model) {
            Object.assign(enemyWave[0], {
                HeroModelId: enemy_model,
                NpcName: apk_full_parity_engine.sanitize_npc_name(shown.name, enemy_model),
                NAId: _round32g_int(shown.NAID, 1001129),
                RAId: _round32g_int(shown.RAID, 1002129),
                LargePic: shown.largePic || enemyWave[0].LargePic,
                Quality: _round32g_int(shown.quality, 10),
                RaceId: _round32g_int(shown.raceID)
            });
        }
    }
    // Một kẻ địch đơn lẻ đứng ở giữa hàng trước
    const firstSlot = enemyWave.length === 1 ? 8 : 7;
    // Ảnh chó trắng rất cao, ở kích thước boss thông thường tên của nó bị lệch khỏi màn hình
    if (firstSlot === 8 && enemyWave[0].LargePic === "hero_yaoquan") enemyWave[0].BodyTypeR = 10000;
    enemyWave.slice(0, 6).forEach((enemy, index) => {
        enemy.SlotId = firstSlot + index;
        heroes[firstSlot - 1 + index] = enemy;
    });
    const enemyFsp = enemyWave.reduce((sum, enemy) => sum + (enemy.FSP ?? 0), 0);
    const enemyFap = enemyWave.reduce((sum, enemy) =>
        sum + Math.trunc((enemy.HP ?? 0) + (enemy.AP ?? 0) * 10 + (enemy.DEF ?? 0) * 10), 0);

    return {
        FightResult: 1,
        Star: 3,
        EnemyList: enemyWave,
        FightObjs: [{
            Heros: heroes,
            TeamData: [
                {
                    Fsp: heroes.slice(0, 6).reduce((sum, hero) => sum + (hero.FSP ?? 0), 0),
                    Fap: myTeam.fap || 2469,
                },
                { Fsp: enemyFsp, Fap: enemyFap },
            ],
            RandNum: 12345,
            IsPVP: pvp,
            Pets: rpc_v600_features.buildBattlePetsArray(conn, player_id, null, heroes),
        }],
    };
}

function adventureRewards(flatRewards) {
    const groups = apk_full_parity_engine.flat_list_to_grant_groups(flatRewards);
    return groups.length > 0 ? groups : [_round32g_reward()];
}

function _build_win_target_cs_hp(conn, player_id) {
    const slotHpById = new Map();
    try {
        const rows = conn.execute(
            "SELECT slot_id, hero_id, hp FROM player_slots WHERE player_id = ?",
            [player_id],
        ).fetchall();
        for (const r of rows) {
            const sid = _round32g_int(r.slot_id !== undefined ? r.slot_id : r[0], 0);
            const hid = String(r.hero_id !== undefined ? r.hero_id : (r[1] ?? "")).trim();
            const hp = _round32g_int(r.hp !== undefined ? r.hp : r[2], 0);
            if (sid >= 1 && sid <= 6 && hid) {
                slotHpById.set(sid, Math.max(1, hp || 10000));
            }
        }
    } catch {
        // fallback below
    }
    const list = [];
    for (let pos = 1; pos <= 6; pos += 1) {
        const hp = slotHpById.get(pos) ?? 0;
        list.push({ PosId: pos, HP: hp, RP: hp > 0 ? 50 : 0 });
    }
    if (!list.some((e) => e.HP > 0)) {
        list[0] = { PosId: 1, HP: 10000, RP: 50 };
    }
    for (let pos = 7; pos <= 12; pos += 1) {
        list.push({ PosId: pos, HP: 0, RP: 0 });
    }
    return list;
}

function _eliteClientWin(v) {
    const value = v !== null && typeof v === "object" ? v.value : v;
    return value !== false && value !== 0 && value !== "false" && value !== "0";
}

const _eliteJudgeTags = new Map(); // người chơi -> ải đang chờ chấm

function eliteFightInfo(conn, player_id, ctx, nodeId) {
    return _round32g_fight_info(conn, player_id, ctx, { mode: "elite", stage_id: nodeId });
}

function startEliteJudge(player_id, nodeId, fight) {
    globalThis.__INU_PVP_JUDGE__?.start(String(player_id), "elite", fight, null);
    _eliteJudgeTags.set(String(player_id), nodeId);
}

// Dựng lại lượt chấm khi máy chủ khởi động lại giữa trận
export function ensureEliteJudgeForClaim(conn, player_id, data, ctx) {
    try {
        const pid = String(player_id || "").trim();
        if (!pid || _eliteJudgeTags.has(pid) || temp_unlimited_config.is_unlimited()) return false;
        if (!_eliteClientWin(_round32g_arg(data, 1, true))) return false;
        const nodeId = _round32g_int(_round32g_arg(data, 0, 11));
        const state = load_feature_state(conn, pid, "elite_battle", emptyObject);
        const row = state.NodeList?.find((n) => n.NodeModelId === nodeId);
        if (Number(row?.Flag) !== 1) return false;
        startEliteJudge(pid, nodeId, eliteFightInfo(conn, pid, ctx, nodeId));
        return true;
    } catch {
        return false;
    }
}

function _eliteWinRewards(info, nodeId, vnNow) {
    const vnDay = Math.floor(vnNow / 86400);
    if (info.KcDay !== vnDay) { info.KcDay = vnDay; info.KcFights = 0; }
    const eliteCfg = Object.values(loadCfg("ElitebattleConfig.json").items || {})[0] || {};
    const maxEliteFree = kc2027On() ? _round32g_int(eliteCfg.maxFightNum, 3) : 2 * _round32g_int(eliteCfg.maxFightNum, 3);
    let rawEliteRewards = adventureRewards(apk_full_parity_engine.resolve_elite_fight_reward(nodeId));
    let eliteRewards = rawEliteRewards;
    const isUnlimited = temp_unlimited_config.is_unlimited();
    const has1111 = rawEliteRewards.some(group => Array.isArray(group.PlayerAttr) && group.PlayerAttr.some(attr => Number(attr.ResourceTypeSub) === 1111));
    if (!isUnlimited && info.KcFights >= maxEliteFree && has1111) {
        eliteRewards = rawEliteRewards.map(group => {
            if (!Array.isArray(group.PlayerAttr)) return group;
            const filteredAttrs = group.PlayerAttr.filter(attr => Number(attr.ResourceTypeSub) !== 1111);
            if (filteredAttrs.length === group.PlayerAttr.length) return group;
            const copy = { ...group, PlayerAttr: filteredAttrs };
            return copy;
        }).filter(group => Object.values(group).some(v => !Array.isArray(v) || v.length > 0));
    } else if (!isUnlimited && has1111) {
        info.KcFights = _round32g_int(info.KcFights, 0) + 1;
    }
    return eliteRewards;
}

export function _round32g_elite(conn, player_id, method, data, ctx) {
    const feature = "elite_battle";
    const state = _round32g_state(conn, player_id, feature, () => ({
        BattleInfo: { FightCount: 5, BuyCount: 0, ConsumeBuyCount: 0, RefreshCount: 1, CanFightTime: 0 },
        NodeList: apk_full_parity_engine.get_elite_node_list(),
    }));
    const info = state.BattleInfo;
    const vnNow = Math.floor(Date.now() / 1000) + 7 * 3600;
    const resetSlot = Math.floor(vnNow / 86400) * 2 + (Math.floor((vnNow % 86400) / 3600) >= 18 ? 1 : 0);
    if (info.ResetSlot !== resetSlot) {
        const maxFightNum = _round32g_int(Object.values(loadCfg("ElitebattleConfig.json").items || {})[0]?.maxFightNum, 3);
        info.FightCount = Math.max(_round32g_int(info.FightCount, 0), maxFightNum);
        info.BuyCount = 0;
        info.ConsumeBuyCount = 0;
        info.ResetSlot = resetSlot;
        save_feature_state(conn, player_id, feature, state);
    }
    // Đồng bộ ConsumeBuyCount = BuyCount để client không tính lệch số lượt đánh
    info.ConsumeBuyCount = _round32g_int(info.BuyCount, 0);
    if (!state.NodeList?.length) {
        state.NodeList = apk_full_parity_engine.get_elite_node_list();
    } else {
        const allElite = apk_full_parity_engine.get_elite_node_list();
        if (state.NodeList.length < allElite.length) {
            const known = new Set(state.NodeList.map((row) => row.NodeModelId));
            state.NodeList.push(...allElite
                .filter((row) => !known.has(row.NodeModelId))
                .map((row) => ({ ...row, Flag: 0, CanDraw: "False" })));
        }
    }
    // Self-repair: any cleared elite node (Flag === 2) must always unlock the next elite node
    let eliteRepaired = false;
    for (let i = 0; i < state.NodeList.length; i += 1) {
        if (i === 0 && Number(state.NodeList[0].Flag || 0) === 0) {
            state.NodeList[0].Flag = 1;
            eliteRepaired = true;
        }
        if (Number(state.NodeList[i].Flag || 0) >= 2 && i + 1 < state.NodeList.length) {
            if (Number(state.NodeList[i + 1].Flag || 0) < 1) {
                state.NodeList[i + 1].Flag = 1;
                eliteRepaired = true;
            }
        }
    }
    const lastNode = state.NodeList[state.NodeList.length - 1];
    if (lastNode && Number(lastNode.Flag || 0) >= 2 && Number(lastNode.NodeModelId || 0) < apk_full_parity_engine.EL_MAX) {
        const nextId = Number(lastNode.NodeModelId) + 1;
        state.NodeList.push({ NodeModelId: nextId, Flag: 1, CanDraw: "False" });
        eliteRepaired = true;
    }
    if (eliteRepaired) save_feature_state(conn, player_id, feature, state);
    if (temp_unlimited_config.is_unlimited()) {
        info.FightCount = Math.max(99, _round32g_int(info.FightCount, 99));
    }
    if (method === "getbattleinfo") return ok(state);

    const nodeId = _round32g_int(_round32g_arg(data, 0, 11));
    if (method === "getfightinfo") {
        const fight = eliteFightInfo(conn, player_id, ctx, nodeId);
        const row = state.NodeList.find((n) => n.NodeModelId === nodeId);
        if (!temp_unlimited_config.is_unlimited() && Number(row?.Flag) === 1) {
            startEliteJudge(player_id, nodeId, fight);
        }
        return ok({ FightInfo: fight });
    }
    if (method === "buyfightcount") {
        let avatar = {};
        if (!temp_unlimited_config.is_unlimited()) {
            const cfg = Object.values(loadCfg("ElitebattleConfig.json").items || {})[0] || {};
            const [type, model, num] = String(cfg.addFightNumUseResource || "")
                .split(",").map(Number);
            const resource = type === 1605 && Number.isSafeInteger(model) && model > 0 && Number.isSafeInteger(num) && num > 0
                ? `${type},${model},${num}`
                : `1111,0,${Number.isSafeInteger(num) && num > 0 ? num : 50}`;
            const [success, delta, message] = spend_resource_str(conn, player_id, resource, ctx);
            if (!success) return err(message || "Không đủ đạo cụ/tài nguyên để mua lượt", delta);
            avatar = delta || {};
        }
        info.BuyCount = integer(info.BuyCount, 0) + 1;
        info.ConsumeBuyCount = info.BuyCount;
        info.FightCount = integer(info.FightCount, 0) + 1;
        save_feature_state(conn, player_id, feature, state);
        return ok({ BattleInfo: info }, avatar);
    }

    const nodes = state.NodeList;
    const index = nodes.findIndex((row) => row.NodeModelId === nodeId);
    if (index < 0) return err("Unknown elite node");
    const node = nodes[index];
    if (method === "confight") {
        const nowSec = Math.floor(Date.now() / 1000);
        if (info.FightCount < 1 && info.LastConFight && info.LastConFight.NodeId === nodeId &&
            nowSec - Number(info.LastConFight.At || 0) <= 120) {
            return ok({ ...info.LastConFight.Value, Replay: true });
        }
        if (Number(node.Flag) < 2) return err("Chỉ quét được ải đã qua. Hãy thắng ải này một lần trước.");
        let count = 0;
        let vitCost = 10;
        const isUnlimited = temp_unlimited_config.is_unlimited();
        if (!isUnlimited) {
            const cfg = Object.values(loadCfg("ElitebattleConfig.json").items || {})[0] || {};
            vitCost = _round32g_int(cfg.fightVITSuccessful, 10);
            let vit = 0;
            try {
                const r = conn.execute("SELECT vit FROM players WHERE player_id = ?", [player_id]).fetchone();
                vit = _round32g_int(r?.vit ?? (Array.isArray(r) ? r[0] : 0), 0);
            } catch {
                vit = 0;
            }
            count = Math.min(integer(info.FightCount), Math.floor(vit / vitCost), 99);
        } else {
            count = Math.min(integer(info.FightCount), 99);
        }
        if (count < 1) {
            if (integer(info.FightCount) < 1) return err("Đã hết lượt Ải Tinh Anh. Lượt mới có lúc 0 giờ và 18 giờ.");
            return err("Không đủ Thể Lực để quét.");
        }
        const kcDay0 = info.KcDay, kcFights0 = info.KcFights;
        const rewards = [];
        for (let i = 0; i < count; i += 1) {
            rewards.push(..._eliteWinRewards(info, nodeId, vnNow));
        }
        const bag = check_bag_capacity_for_rewards(conn, player_id, rewards);
        if (!bag.ok) {
            info.KcDay = kcDay0;
            info.KcFights = kcFights0;
            return err(bag.error || "Túi đã đầy, hãy dọn túi trước khi quét.");
        }
        let avatar = {};
        if (!isUnlimited) {
            const [okVit, vitAv] = spend_currency(conn, player_id, "vit", vitCost * count);
            if (!okVit) {
                info.KcDay = kcDay0;
                info.KcFights = kcFights0;
                return err("Không đủ Thể Lực để quét.");
            }
            avatar = vitAv || {};
        }
        info.FightCount -= count;
        const slimInfo = {
            FightCount: info.FightCount,
            BuyCount: info.BuyCount,
            ConsumeBuyCount: info.ConsumeBuyCount,
            RefreshCount: info.RefreshCount,
            CanFightTime: info.CanFightTime,
        };
        const value = {
            IsSuccess: "True",
            FightCount: count,
            NodeId: nodeId,
            BattleInfo: slimInfo,
            BossId: 0,
        };
        info.LastConFight = {
            NodeId: nodeId,
            At: nowSec,
            Value: { ...value, BaseGetGameResourceList: rewards },
        };
        return _round32g_claim(conn, player_id, ctx, feature, state, value, rewards, avatar);
    }
    if (method === "drawfirstreward") {
        if (node.CanDraw !== "True") return ok({ NodeInfo: node, BaseGetGameResourceList: [] });
        node.CanDraw = "False";
        // KC lần đầu qua ải được cộng theo VIP và chăm lúc nhận; KC rơi mỗi trận thì không
        const added = adventureRewards(apk_full_parity_engine.resolve_elite_first_reward(nodeId))
            .map((group) => addKcBonus(conn, player_id, group));
        const value = { NodeInfo: node, KcNote: kcNote(added.map((a) => a.bonus)) };
        return _round32g_claim(conn, player_id, ctx, feature, state, value, added.map((a) => a.reward));
    }

    if (info.FightCount < 1 && node.Flag !== 0 && info.LastFight && info.LastFight.NodeId === nodeId &&
        Math.floor(Date.now() / 1000) - Number(info.LastFight.At || 0) <= 120) {
        return ok({ ...info.LastFight.Value, Replay: true }); // Trả về Replay: true để bộ đếm tiến trình bỏ qua đánh lại ngắn hạn
    }

    if (info.FightCount < 1 || node.Flag === 0) return err("Đã hết lượt Ải Tinh Anh hoặc ải chưa mở");
    const win = _eliteClientWin(_round32g_arg(data, 1, true));
    // Lần đầu qua ải phải được máy chủ chấm lại, thua thì không mất lượt.
    if (win && node.Flag === 1 && !temp_unlimited_config.is_unlimited()) {
        const pid = String(player_id);
        const tag = _eliteJudgeTags.get(pid);
        _eliteJudgeTags.delete(pid);
        if (!trustClaimedWin({ playerId: pid, mode: "elite", tagMatches: tag === nodeId, buildFight: () => eliteFightInfo(conn, player_id, ctx, nodeId), source: "EliteBattle.Fight", message: "Trận thắng Ải Tinh Anh bị máy chủ từ chối", detail: { ai: nodeId - 10 } })) {
            return ok({ IsSuccess: "False", ServerVerified: "Lose", TargetCsHp: _build_win_target_cs_hp(conn, player_id), BossId: 0 });
        }
    }
    let avatar = {};
    if (!temp_unlimited_config.is_unlimited()) {
        const cfg = Object.values(loadCfg("ElitebattleConfig.json").items || {})[0] || {};
        const vitCost = _round32g_int(cfg.fightVITSuccessful, 10);
        const [okVit, vitAv] = spend_currency(conn, player_id, "vit", vitCost);
        if (!okVit) return err("Không đủ Thể Lực");
        avatar = vitAv || {};
    }
    info.FightCount -= 1;
    if (!win) {
        save_feature_state(conn, player_id, feature, state);
        return ok({ IsSuccess: "False", TargetCsHp: _build_win_target_cs_hp(conn, player_id), BossId: 0 }, avatar);
    }
    if (node.Flag === 1) {
        Object.assign(node, { Flag: 2, CanDraw: "True" });
    }
    if (node.Flag >= 2 && index + 1 < nodes.length) {
        nodes[index + 1].Flag = Math.max(1, nodes[index + 1].Flag);
    } else if (node.Flag >= 2 && index + 1 === nodes.length && nodeId < apk_full_parity_engine.EL_MAX) {
        nodes.push({ NodeModelId: nodeId + 1, Flag: 1, CanDraw: "False" });
    }
    const eliteRewards = _eliteWinRewards(info, nodeId, vnNow);
    const eliteValue = { IsSuccess: "True", TargetCsHp: _build_win_target_cs_hp(conn, player_id), BossId: 0 };
    info.LastFight = {
        NodeId: nodeId,
        At: Math.floor(Date.now() / 1000),
        Value: { ...eliteValue, BaseGetGameResourceList: eliteRewards },
    };
    return _round32g_claim(conn, player_id, ctx, feature, state, eliteValue, eliteRewards, avatar);
}

const configCache = new Map();

export function _round32g_config(name) {
    if (!configCache.has(name)) {
        const { items } = loadCfg(`${name}.json`);
        configCache.set(name, new Map(Object.values(items).map((row) => [integer(row.ID), row])));
    }
    return configCache.get(name);
}

let _yvRankCache = { at: 0, rows: [] };
let _nmRankCache = { at: 0, rows: [] };

let _orangeTreasureDebrisIds = null;

function orangeTreasureDebrisIds() {
    if (_orangeTreasureDebrisIds !== null) return _orangeTreasureDebrisIds;
    try {
        _orangeTreasureDebrisIds = [...new Set(
            Object.values(loadCfg("TreasureModel.json").items || {})
                .filter(row => Number(row.quality) === 16)
                .flatMap(row => row.debrisModelIds)
                .filter(id => Number.isInteger(id) && id > 0)
        )];
    } catch {
        _orangeTreasureDebrisIds = [];
    }
    return _orangeTreasureDebrisIds;
}

let _purpleTreasureDebrisIds = null;

function purpleTreasureDebrisIds() {
    if (_purpleTreasureDebrisIds !== null) return _purpleTreasureDebrisIds;
    try {
        _purpleTreasureDebrisIds = [...new Set(
            Object.values(loadCfg("TreasureModel.json").items || {})
                .filter(row => [8, 10, 11].includes(Number(row.quality)))
                .flatMap(row => row.debrisModelIds)
                .filter(id => Number.isInteger(id) && id > 0)
        )];
    } catch {
        _purpleTreasureDebrisIds = [];
    }
    return _purpleTreasureDebrisIds;
}

let _orangeKillDebrisIds = null;

function orangeKillDebrisIds() {
    if (_orangeKillDebrisIds !== null) return _orangeKillDebrisIds;
    try {
        _orangeKillDebrisIds = [...new Set(
            Object.values(loadCfg("TreasureModel.json").items || {})
                .filter(row => [13, 16].includes(Number(row.quality)))
                .flatMap(row => row.debrisModelIds)
                .filter(id => Number.isInteger(id) && id > 0)
        )];
    } catch {
        _orangeKillDebrisIds = [];
    }
    return _orangeKillDebrisIds;
}

function bossWeekKey(nowSec) {
    const day = Math.floor((Math.floor(nowSec) + 25200) / 86400);
    return Math.floor((day + 3) / 7);
}

function settleBossWeek(conn, wk) {
    const st = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "boss_rank_settled", () => ({ Week: 0 }));
    const last = Number(st.Week) || 0;
    if (last >= wk) return;
    st.Week = wk;
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "boss_rank_settled", st);
    if (last <= 0) return;

    const prev = wk - 1;
    const results = conn.execute(
        `SELECT player_id, CAST(json_extract(data_json,'$.BattleInfo.WeekJiFen') AS INTEGER) AS jifen
         FROM player_feature_state
         WHERE feature='boss_battle'
           AND CAST(json_extract(data_json,'$.BattleInfo.WeekKey') AS INTEGER) = ?
           AND CAST(json_extract(data_json,'$.BattleInfo.WeekJiFen') AS INTEGER) > 0
         ORDER BY jifen DESC, player_id ASC LIMIT 10`,
        [prev],
    ).fetchall();
    const debrisIds = orangeTreasureDebrisIds();
    if (debrisIds.length === 0) return;

    for (const [index, { player_id }] of results.entries()) {
        const rank = index + 1;
        const qty = rank === 1 ? 10 : rank <= 3 ? 6 : 3;
        const id = debrisIds[Math.floor(Math.random() * debrisIds.length)];
        try {
            admin_engine.sendRewardMail(conn, {
                target: String(player_id),
                title: "Quà Xếp Hạng Yêu Vương Tuần",
                content: `Chúc mừng! Bạn đạt hạng ${rank} Xếp hạng Yêu Vương tuần trước.`,
                resources: [{ ResourceTypeSub: 1503, ModelId: id, Count: qty }],
            });
        } catch (err) {
            console.error(`settleBossWeek: không gửi được quà hạng ${rank} (mảnh ${id} x${qty}) cho ${player_id}:`, err);
            continue;
        }
    }
}

function _yvBoxReward(row) {
    const typeID = Number(row.typeID);
    const id = Number(row.modelID);
    const n = Math.max(1, Number(row.num) || 1);

    if (typeID === 1112) {
        return { PlayerAttr: [{ ResourceTypeSub: 1112, ModelId: 0, Num: n, Count: n }] };
    }
    if (typeID === 1503 || typeID === 1504) {
        return { TreasureDebris: [{
            ResourceTypeSub: typeID, ModelId: id, GoodsModelId: id, TreasureDebrisModelId: id, Num: n, Count: n,
        }] };
    }
    return { Goods: [{ ResourceTypeSub: typeID, ModelId: id, GoodsModelId: id, Num: n, Count: n }] };
}

export function _round32g_boss(conn, player_id, method, data, ctx, now) {
    const feature = "boss_battle";
    const BOSS_POOL = [
        { modelId: 12010050, name: "Bạch Linh Quái", lv: 35, hp: 50000, gold: 2000 },
        { modelId: 12010055, name: "Yêu Vương Cao Cấp", lv: 55, hp: 180000, gold: 6000 },
        { modelId: 12010054, name: "Xà Cốt Đại Yêu", lv: 75, hp: 450000, gold: 12000 },
    ];
    // Sức boss tính theo đội hình hiện tại của chính người chơi
    const tune = (modelId) => tuneBoss(buildTeamSideFighters(conn, player_id, ctx, false).fighters, modelId);
    const makeFreshBoss = (prevId = "boss_1", modelId = 12010050, seq = 1, isAdvanced = false) => {
        const tpl = BOSS_POOL.find((b) => b.modelId === Number(modelId))
            || (isAdvanced ? BOSS_POOL[1] : BOSS_POOL[0]);
        const nextId = `boss_${Math.max(1, seq)}`;
        const hp = tune(tpl.modelId)?.hp || tpl.hp;
        return {
            Id: prevId && prevId !== "0" ? nextId : "boss_1",
            PlayerId: player_id,
            PlayerName: String(ctx?.player_name || `Player_${player_id}`),
            BossModelId: tpl.modelId,
            Name: tpl.name,
            Lv: tpl.lv,
            CurHP: hp,
            TotalHP: hp,
            V: 2,
            AwayTime: now + 3600,
            CanHelpTime: 0,
            DropResource: { TypeId: 1112, ModelId: 0, Num: tpl.gold },
        };
    };
    const state = _round32g_state(conn, player_id, feature, () => ({
        BossSeq: 1,
        FightCount: 0,
        TotalFights: 0,
        BattleInfo: {
            BuyCount: 0, AttackNum: 10, RecoverTime: now + 3600,
            JiFen: 0, NextBoss: { NCount: 5, BossModelId: 12010055 },
        },
        BossInfo: makeFreshBoss("boss_1", 12010050, 1, false),
        Drawn: [],
        ExchangeInfo: [{ Id: 1, CurCount: 1 }],
    }));
    const boss = state.BossInfo;
    const info = state.BattleInfo;
    if (!info.NextBoss || typeof info.NextBoss !== "object") {
        info.NextBoss = { NCount: 5, BossModelId: 12010055 };
    }
    let stateMutated = false;
    const wkNow = bossWeekKey(now);
    try {
        settleBossWeek(conn, wkNow);
    } catch (e) {
        console.error("settleBossWeek:", e?.message);
    }
    if (Number(info.WeekKey) !== wkNow) {
        info.WeekKey = wkNow;
        info.WeekJiFen = 0;
        stateMutated = true;
    }

    const buyDay = Math.floor((now + 7 * 3600) / 86400);
    if (!temp_unlimited_config.is_unlimited() && state.BuyDay !== buyDay) {
        info.BuyCount = 0;
        state.BuyDay = buyDay;
        stateMutated = true;
    }

    const jifenDay = Math.floor((now + 7 * 3600) / 86400);
    if (state.JifenDay !== jifenDay) {
        state.JifenDay = jifenDay;
        info.JiFen = 0;
        state.Drawn = [];
        stateMutated = true;
    }

    // Auto-recover AttackNum over time (1 per 30min up to 10)
    if (info.AttackNum < 10 && !(info.RecoverTime > 0)) {
        info.RecoverTime = now + 1800;
        stateMutated = true;
    }
    if (info.AttackNum < 10 && now >= info.RecoverTime) {
        const recoverTime = Number(info.RecoverTime);
        const elapsedTicks = Math.floor((now - recoverTime) / 1800) + 1;
        info.AttackNum = Math.min(10, Math.max(0, info.AttackNum) + elapsedTicks);
        info.RecoverTime = info.AttackNum === 10 ? now + 1800 : recoverTime + elapsedTicks * 1800;
        stateMutated = true;
    }
    // Auto-respawn dead or expired boss so BossAppearLayer / MonsterLayer never deadlocks
    if (boss.CurHP < 1 || now > (boss.AwayTime || 0)) {
        state.BossSeq = (Number(state.BossSeq) || 1) + 1;
        const spawnAdvanced = Number(info.NextBoss.NCount) <= 0;
        const nextModel = spawnAdvanced
            ? (info.NextBoss.BossModelId || 12010055)
            : 12010050;
        if (spawnAdvanced) {
            info.NextBoss.NCount = 5;
            info.NextBoss.BossModelId = nextModel === 12010055 ? 12010054 : 12010055;
        }
        Object.assign(boss, makeFreshBoss(boss.Id || "boss_1", nextModel, state.BossSeq, spawnAdvanced));
        stateMutated = true;
    }

    // Boss lưu từ trước luật này: đổi sang máu mới, giữ nguyên phần trăm đang còn.
    // Trận mở trước lúc cập nhật thì vẫn tính theo máu cũ, không để người chơi mất lượt oan.
    if (boss.V !== 2 && method !== "fight") {
        const hp = tune(boss.BossModelId)?.hp || boss.TotalHP;
        boss.CurHP = Math.max(1, Math.round(hp * Math.min(1, boss.CurHP / Math.max(1, boss.TotalHP))));
        boss.TotalHP = hp;
        boss.V = 2;
        stateMutated = true;
    }

    switch (method) {
        case "getbosslist":
            if (stateMutated) save_feature_state(conn, player_id, feature, state);
            return ok({ BattleInfo: info, BossList: boss.CurHP > 0 ? [boss] : [] });
        case "getbossinfo": {
            const reqId = String(_round32g_arg(data, 0, "") || "").trim();
            if (reqId && reqId !== "0") boss.Id = reqId;
            if (stateMutated || reqId) save_feature_state(conn, player_id, feature, state);
            return ok({ BossInfo: boss, BattleInfo: info });
        }
        case "jifenranking": {
            if (_yvRankCache.at === 0 || now - _yvRankCache.at >= 20) {
                const results = conn.execute(
                    `SELECT player_id, CAST(json_extract(data_json, '$.BattleInfo.WeekJiFen') AS INTEGER) AS jifen
                     FROM player_feature_state
                     WHERE feature = 'boss_battle'
                       AND CAST(json_extract(data_json, '$.BattleInfo.WeekKey') AS INTEGER) = ?
                       AND CAST(json_extract(data_json, '$.BattleInfo.WeekJiFen') AS INTEGER) > 0
                     ORDER BY jifen DESC, player_id ASC LIMIT 50`,
                    [wkNow],
                ).fetchall();
                const rows = [];
                for (const [index, { player_id: rowPlayerId, jifen }] of results.entries()) {
                    const i = index + 1;
                    try {
                        const row = rpc_pvp_social._build_self_rank_row(conn, rowPlayerId, i, ctx);
                        rows.push(Object.assign(row, { Id: i, JiFen: jifen }));
                    } catch {
                        continue;
                    }
                }
                _yvRankCache = { at: now, rows };
            }
            if (_yvRankCache.rows.length === 0) {
                const row = rpc_pvp_social._build_self_rank_row(conn, player_id, 1, ctx);
                return ok([Object.assign(row, {
                    Id: 1,
                    JiFen: Number(info.WeekKey) === wkNow ? (Number(info.WeekJiFen) || 0) : 0,
                    IsSelf: 1,
                })]);
            }
            return ok(_yvRankCache.rows.map((row) => Object.assign({}, row, {
                IsSelf: String(row.PlayerId) === String(player_id) ? 1 : 0,
            })));
        }
        case "getfightinfo": {
            const reqId = String(_round32g_arg(data, 0, "") || "").trim();
            if (reqId && reqId !== "0") boss.Id = reqId;
            if (temp_unlimited_config.is_unlimited() && info.AttackNum < 1) {
                info.AttackNum = 5;
                stateMutated = true;
            }
            const rawFull = _round32g_arg(data, 1, false);
            const full = rawFull === true || rawFull === 1 || rawFull === "1" || String(rawFull).toLowerCase() === "true";
            const t = tune(boss.BossModelId);
            if (t && t.hp > boss.TotalHP * 1.15) {
                // Đội hình mạnh lên sau khi boss xuất hiện
                boss.CurHP = Math.max(1, Math.round(boss.CurHP * t.hp / boss.TotalHP));
                boss.TotalHP = t.hp;
                stateMutated = true;
            }
            boss.Full = full ? 1 : 0;
            save_feature_state(conn, player_id, feature, state);
            const fightInfo = _round32g_fight_info(conn, player_id, ctx, boss.BossModelId, Math.max(1, boss.CurHP), false, true);
            // Tên trong trận bằng tên ở ngoài
            if (boss.Name && fightInfo.EnemyList[0]) {
                fightInfo.EnemyList[0].NpcName = boss.Name;
            }
            const foe = fightInfo.EnemyList[0];
            if (t && foe) {
                // Như Kho Báu: boss không chết trong trận, hết trận mới trừ sát thương vào máu ở màn ngoài
                Object.assign(foe, { AP: t.ap, DEF: t.def, NAId: t.na, RAId: t.ra, HP: FIGHT_HP, MaxHP: FIGHT_HP, TotalHp: FIGHT_HP });
            }
            if (full) {
                for (const h of fightInfo.FightObjs?.[0]?.Heros?.slice(0, 6) || []) {
                    if (h && h.HeroModelId) {
                        h.AP = Math.trunc(h.AP * 3);
                        h.RP = Math.max(100, h.RP);
                    }
                }
            }
            globalThis.__INU_PVP_JUDGE__?.startDamage?.(String(player_id), "yv", fightInfo);
            return ok({ FightInfo: fightInfo });
        }
        case "friendhelp":
            boss.CanHelpTime = now + 3600;
            save_feature_state(conn, player_id, feature, state);
            return ok({ CanHelpTime: boss.CanHelpTime });
        case "buycount": {
            const unlimited = temp_unlimited_config.is_unlimited();
            const requested = Number(_round32g_arg(data, 0, 1));
            if (!Number.isSafeInteger(requested) || requested < 1 || requested > MAX_SAFE_COUNT) {
                return err("Số lượt mua không hợp lệ");
            }
            const bought = Math.max(0, integer(info.BuyCount, 0));
            const attacks = Math.max(0, integer(info.AttackNum, 0));
            let buyAmt = requested;
            let avatar = {};
            if (!unlimited) {
                const player = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
                const vip = Math.max(0, integer(player?.vip ?? player?.[0], 0));
                const vipRows = Object.values(loadCfg("VipModel.json").items || {});
                const vipCfg = vipRows.find((row) => integer(row.LV, -1) === vip);
                const limit = Math.max(0, integer(vipCfg?.allowBuyLuckBossFightNum, Math.min(MAX_SAFE_COUNT, 10 + vip * 5)));
                buyAmt = Math.min(requested, Math.max(0, limit - bought));
                if (buyAmt < 1) return err("Đã đạt giới hạn mua lượt hôm nay");

                const cfg = Object.values(loadCfg("LuckbossConfig.json").items || {})[0] || {};
                const baseCost = Number(cfg.buyAttackNumBaseUseNum ?? 10);
                if (!Number.isSafeInteger(baseCost) || baseCost <= 0 || baseCost > MAX_SAFE_COUNT) {
                    return err("Cấu hình giá mua lượt Boss không hợp lệ");
                }
                // Exact O(1) prefix sum of ceil(i / 10) matching BossAppearLayer.lua:469
                const prefix = (n) => {
                    const q = n / 10n;
                    const r = n % 10n;
                    return 5n * q * (q + 1n) + r * (q + 1n);
                };
                const first = BigInt(bought);
                const total = (prefix(first + BigInt(buyAmt)) - prefix(first)) * BigInt(baseCost);
                if (total > BigInt(MAX_SAFE_COUNT)) return err("Tổng chi phí mua quá lớn");
                if (buyAmt > MAX_SAFE_COUNT - attacks || buyAmt > MAX_SAFE_COUNT - bought) {
                    return err("Số lượt mua vượt giới hạn");
                }
                const [success, delta] = spend_currency(conn, player_id, "diamond", Number(total));
                if (!success) return err("Kim cương không đủ", delta);
                avatar = delta || {};
            }
            if (buyAmt > MAX_SAFE_COUNT - attacks || buyAmt > MAX_SAFE_COUNT - bought) {
                return err("Số lượt mua vượt giới hạn");
            }
            info.BuyCount = bought + buyAmt;
            info.AttackNum = attacks + buyAmt;
            save_feature_state(conn, player_id, feature, state);
            return ok({ BuyCount: info.BuyCount, AttackNum: info.AttackNum }, avatar);
        }
        case "fight": {
            const reqId = String(_round32g_arg(data, 0, boss.Id) || boss.Id);
            if (reqId && reqId !== "0" && reqId !== boss.Id) {
                boss.Id = reqId;
            }
            const prevHp = Math.max(0, Number(boss.CurHP) || 0);
            if (prevHp <= 0) {
                return err("Boss đã bị tiêu diệt!");
            }
            const rawFull = _round32g_arg(data, 1, false);
            // Máy chủ nhớ loại trận đấu đã được mở
            const isFullFight = boss.Full === 0 || boss.Full === 1 ? boss.Full === 1 : (rawFull === true || rawFull === 1 || rawFull === "1" || String(rawFull).toLowerCase() === "true");
            const clientDamage = Math.max(0, _round32g_int(_round32g_arg(data, 4, 0), 0));

            const cost = isFullFight ? 3 : 1;
            if (!temp_unlimited_config.is_unlimited() && integer(info.AttackNum, 0) < cost) {
                return err("Không đủ lượt đánh Boss");
            }
            // Client hiển thị "Tốn Thể Lực 5" (Đánh Toàn Lực = 5 x 3 = 15): phải trừ VIT thật.
            let vitAvatar = null;
            if (!temp_unlimited_config.is_unlimited()) {
                const vitCost = 5 * cost;
                const [okVit, vitAv] = spend_currency(conn, player_id, "vit", vitCost);
                if (!okVit) return err("Không đủ Thể Lực");
                vitAvatar = vitAv || null;
            }
            const pFapRow = conn.execute("SELECT fap FROM players WHERE player_id = ? LIMIT 1", [player_id]).fetchone();
            const myFap = Math.max(10000, integer(pFapRow?.fap, 10000));
            const maxServerDamage = Math.max(
                isFullFight ? 500000 : 200000,
                Math.trunc(myFap * (isFullFight ? 100 : 40))
            );
            const started = boss.Full === 0 || boss.Full === 1 || boss.V !== 2;
            delete boss.Full;
            const judged = started ? globalThis.__INU_PVP_JUDGE__?.damage?.(String(player_id), "yv") : null;
            // Sát thương cả trận trừ vào máu boss ở ngoài; máy chủ tự chấm lại, bộ chấm hỏng thì chặn theo lực chiến
            const estimate = Math.trunc(boss.TotalHP * 0.6);
            // Gửi kết quả mà chưa vào trận thì chỉ tính tối đa một phần mười
            const dealt = judged ? judged.value : started ? Math.min(maxServerDamage, clientDamage || estimate) : Math.min(clientDamage, boss.TotalHP / 10);
            const reportedDamage = Math.max(1, Math.trunc(dealt));
            const appliedHpDamage = Math.min(prevHp, reportedDamage);
            boss.CurHP = prevHp - appliedHpDamage;

            if (info.AttackNum >= 10 && info.AttackNum - cost < 10) info.RecoverTime = now + 1800;
            info.AttackNum = Math.max(0, info.AttackNum - cost);
            state.FightCount = (Number(state.FightCount) || 0) + 1;
            state.TotalFights = (Number(state.TotalFights) || 0) + 1;

            const bossAlive = boss.CurHP > 0;
            // 18:00-20:00 VN time (UTC+7) doubles JiFen per banner notice
            const vnHour = new Date((now + 7 * 3600) * 1000).getUTCHours();
            const doubleMult = (vnHour >= 18 && vnHour < 20) ? 2 : 1;
            const baseJifen = (isFullFight ? 250 : 100) + (bossAlive ? 0 : 200);
            const jifenGain = baseJifen * doubleMult;
            info.JiFen += jifenGain;
            info.WeekJiFen = (Number(info.WeekJiFen) || 0) + jifenGain;

            const advancedBoss = boss.BossModelId !== 12010050;
            let stones = isFullFight ? 15 : 5;
            if (!bossAlive) stones += 10;
            if (advancedBoss) stones *= 2;
            const rewards = [_round32g_reward(2000, stones)];
            // Sự kiện 4431: rơi thêm, Đánh Toàn Lực tính như 3 lượt; gộp vào nhóm đầu để màn thắng hiện ra
            const eventDrop = rollDrops(activeDrops(conn, 4431), cost);
            if (eventDrop) rewards[0] = merge_reward_dict(rewards[0], eventDrop);
            if (!bossAlive) {
                info.NextBoss.NCount = Math.max(0, (Number(info.NextBoss.NCount) || 5) - 1);
                const killGold = Math.max(2000, Number(boss.DropResource?.Num || 2000));
                rewards.push(_round32g_reward(killGold, 1, 16050065));
                const debrisIds = boss.BossModelId === 12010050
                    ? purpleTreasureDebrisIds()
                    : orangeKillDebrisIds();
                if (debrisIds.length > 0 && Math.random() < 0.35) {
                    const id = debrisIds[Math.floor(Math.random() * debrisIds.length)];
                    rewards.push({ TreasureDebris: [{ ResourceTypeSub: 1503, ModelId: id, GoodsModelId: id, TreasureDebrisModelId: id, Num: 1, Count: 1 }] });
                }
            }
            return _round32g_claim(conn, player_id, ctx, feature, state, {
                HurtValue: reportedDamage,
                SingleJiFen: jifenGain,
                BossExist: bossAlive,
                BattleInfo: info,
                BossInfo: boss,
            }, rewards, vitAvatar);
        }
        case "exchangeinfo":
            return ok(state.ExchangeInfo);
        case "exchange": {
            const offer = state.ExchangeInfo[0];
            if (_round32g_int(_round32g_arg(data, 0)) !== offer.Id) return err("Unknown exchange");
            const value = { ExchangeInfo: state.ExchangeInfo };
            if (offer.CurCount < 1) return ok({ ...value, BaseGetGameResourceList: [] });
            const token = 16050065;
            const balance = conn.execute(
                "SELECT num FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
                [player_id, "props", token],
            ).fetchone();
            if (balance == null || balance.num < 1) return err("Not enough exchange tokens");
            const goods = ctx.upsert_player_goods(conn, player_id, "props", token, -1);
            offer.CurCount -= 1;
            return _round32g_claim(conn, player_id, ctx, feature, state, value, [_round32g_reward()], {
                GoodsInfo: { [token]: goods },
            });
        }
    }

    const thresholds = [...new Set(Array.from(
        _round32g_config("LuckbossValueShopModel").values(), (row) => row.needValue,
    ))].sort(ascending);
    const drawn = state.Drawn;
    if (method === "boxlist") {
        return ok(thresholds.map((value) => ({
            NeedValue: value, IsDraw: drawn.includes(value) ? "True" : "False",
        })));
    }
    const requested = _round32g_int(_round32g_arg(data, 0));
    const claims = thresholds.filter((value) =>
        value <= info.JiFen && !drawn.includes(value) && (method === "onekeydrawbox" || value === requested));
    const rowsByThreshold = new Map();
    for (const row of _round32g_config("LuckbossValueShopModel").values()) {
        if (!rowsByThreshold.has(row.needValue)) rowsByThreshold.set(row.needValue, []);
        rowsByThreshold.get(row.needValue).push(row);
    }
    drawn.push(...claims);
    return _round32g_claim(
        conn, player_id, ctx, feature, state, {},
        claims.flatMap((value) => {
            const rows = rowsByThreshold.get(value);
            return rows ? rows.map(_yvBoxReward) : [_round32g_reward(2000, 1, 16050065)];
        }),
    );
}

export function _round32g_nightmare_chapter(chapterId) {
    return {
        ChapterModelId: chapterId, IfPass: false, StarCount: 0,
        IfDrawBoxA: false, IfDrawBoxB: false, IfDrawBoxC: false,
        CanDrawRoadBoxA: 0, CanDrawRoadBoxB: 0, CanDrawRoadBoxC: 0,
    };
}

export function _round32g_nightmare_node(nodeId) {
    return {
        NodeModelId: nodeId, Flag: 1, FightCount: 0, StarCount: 0,
        FightTime: 0, ResetFightCount: 0, ResetFightTime: 0,
    };
}

function _nmMergeExp(rewards, expNum) {
    const entry = { ResourceTypeSub: 1101, ModelId: 0, Num: expNum, Count: expNum };
    const first = rewards[0];
    if (first && typeof first === "object") {
        if (!Array.isArray(first.PlayerAttr)) first.PlayerAttr = [];
        const existing = first.PlayerAttr.find((attr) => attr?.ResourceTypeSub === 1101);
        if (existing) {
            const num = Number(existing.Num ?? existing.Count ?? 0);
            const count = Number(existing.Count ?? existing.Num ?? 0);
            existing.Num = num + expNum;
            existing.Count = count + expNum;
        } else {
            first.PlayerAttr.push(entry);
        }
    } else if (rewards.length === 0) {
        rewards.push({ PlayerAttr: [entry] });
    }
    return rewards;
}

export function _round32g_nightmare(conn, player_id, method, data, ctx) {
    const feature = "nightmare";
    const state = _round32g_state(conn, player_id, feature, () => ({
        BattleInfo: { MaxChapterId: 11, MaxNodeId: 1111, HasBoss: "False", BossId: 0 },
        ChapterList: [_round32g_nightmare_chapter(11)],
        Nodes: { 1111: _round32g_nightmare_node(1111) },
        RoadBoxClaims: [],
    }));
    const info = state.BattleInfo;
    const chapters = state.ChapterList;
    const models = _round32g_config("NightmareNodeModel");
    const chapterModels = _round32g_config("NightmareChapterModel");
    const nodes = state.Nodes;
    const nmVnDay = Math.floor((Math.floor(Date.now() / 1000) + 7 * 3600) / 86400);
    if (state.ResetDay !== nmVnDay) {
        for (const nmNode of Object.values(nodes)) {
            if (nmNode && typeof nmNode === "object") {
                nmNode.FightCount = 0;
                nmNode.ResetFightCount = 0;
            }
        }
        state.ResetDay = nmVnDay;
        save_feature_state(conn, player_id, feature, state);
    }
    // Self-repair Nightmare chapters/nodes: ensure cleared chapters always unlock chapterId + 1
    chapters.sort((a, b) => Number(a.ChapterModelId || 0) - Number(b.ChapterModelId || 0));
    let nmRepaired = false;
    for (let ci = 0; ci < chapters.length; ci += 1) {
        const ch = chapters[ci];
        const cid = Number(ch.ChapterModelId || 0);
        const chNodeIds = apk_full_parity_engine.nmNodeIdsForChapter(cid);
        if (chNodeIds.length > 0 && !Object.hasOwn(nodes, chNodeIds[0])) {
            nodes[chNodeIds[0]] = _round32g_nightmare_node(chNodeIds[0]);
            nmRepaired = true;
        }
        const allPassed = chNodeIds.length > 0 && chNodeIds.every((id) => nodes[id]?.Flag === 2);
        if (allPassed && !ch.IfPass) {
            ch.IfPass = true;
            nmRepaired = true;
        }
        if ((ch.IfPass || allPassed) && cid + 1 <= apk_full_parity_engine.NM_MAX_CH && apk_full_parity_engine.nmChapterRow(cid + 1).ID) {
            const nextCid = cid + 1;
            const nextIds = apk_full_parity_engine.nmNodeIdsForChapter(nextCid);
            if (nextIds.length > 0) {
                const nextFirstId = Math.min(...nextIds);
                if (!chapters.some((row) => Number(row.ChapterModelId) === nextCid)) {
                    chapters.push(_round32g_nightmare_chapter(nextCid));
                    nmRepaired = true;
                }
                if (!Object.hasOwn(nodes, nextFirstId)) {
                    nodes[nextFirstId] = _round32g_nightmare_node(nextFirstId);
                    nmRepaired = true;
                }
                if (Number(info.MaxChapterId || 0) < nextCid) {
                    info.MaxChapterId = nextCid;
                    info.MaxNodeId = Math.max(Number(info.MaxNodeId || 0), nextFirstId);
                    nmRepaired = true;
                }
            }
        }
    }
    if (nmRepaired) {
        chapters.sort((a, b) => Number(a.ChapterModelId || 0) - Number(b.ChapterModelId || 0));
        save_feature_state(conn, player_id, feature, state);
    }
    switch (method) {
        case "getnightmareinfo":
            return ok({ NightmareInfo: info, BattleInfo: info, ChapterList: chapters });
        case "allchapterinfo":
            // Like Battle.AllChapterInfo, every chapter carries its NodeList: the client writes
            // v.NodeList into its node cache, so a bare chapter list would wipe the cached nodes
            // and make the auto-battle panel report "no stage information".
            return ok(chapters.map((ch) => {
                const ids = apk_full_parity_engine.nmNodeIdsForChapter(Number(ch.ChapterModelId));
                return { ...ch, NodeList: ids.filter((id) => Object.hasOwn(nodes, id)).map((id) => nodes[id]) };
            }));
        case "ranklist": {
            const now = Math.floor(Date.now() / 1000);
            if (_nmRankCache.rows.length === 0 || now - _nmRankCache.at >= 20) {
                const results = conn.execute(
                    "SELECT player_id, data_json FROM player_feature_state WHERE feature = 'nightmare' LIMIT 2000",
                ).fetchall();
                const scores = [];
                for (const { player_id: pid, data_json } of results) {
                    try {
                        const stars = JSON.parse(data_json).ChapterList.reduce(
                            (sum, chapter) => sum + Number(chapter.StarCount || 0),
                            0,
                        );
                        if (stars > 0) scores.push({ pid, stars });
                    } catch {
                        continue;
                    }
                }
                scores.sort((a, b) => b.stars - a.stars || a.pid.localeCompare(b.pid));

                const rows = [];
                for (const [index, { pid, stars }] of scores.slice(0, 50).entries()) {
                    const rank = index + 1;
                    try {
                        const row = rpc_pvp_social._build_self_rank_row(conn, pid, rank, ctx);
                        rows.push(Object.assign(row, { StarCount: stars, Rank: rank }));
                    } catch {
                        continue;
                    }
                }
                _nmRankCache = { at: now, rows };
            }

            let rows = _nmRankCache.rows;
            if (rows.length === 0) {
                const row = rpc_pvp_social._build_self_rank_row(conn, player_id, 1, ctx);
                row.StarCount = chapters.reduce((sum, chapter) => sum + chapter.StarCount, 0);
                rows = [row];
            }
            return ok({ RankList: rows });
        }
        case "formation": {
            const rank = _round32g_int(_round32g_arg(data, 0, 1), 1);
            if (rank !== 1) return err("Unknown rank");
            const formation = rpc_pvp_social._build_remote_formation(conn, player_id, player_id, ctx);
            return ok({ Formation: formation, CombatPet: formation.CombatPet ?? null });
        }
        case "getfightinfo": {
            const stageId = _round32g_int(_round32g_arg(data, 1, _round32g_arg(data, 0, 1111)));
            return ok({ FightInfo: _round32g_fight_info(conn, player_id, ctx, {
                mode: "nightmare", stage_id: stageId,
            }) });
        }
    }

    const chapterId = _round32g_int(_round32g_arg(data, 0, 11));
    const chapter = chapters.find((row) => row.ChapterModelId === chapterId);
    if (chapter === undefined) return err("Unknown nightmare chapter");
    const model = apk_full_parity_engine.nmChapterRow(chapterId);
    const chapterNodes = apk_full_parity_engine.nmNodeIdsForChapter(chapterId);

    if (method === "getnodelist") {
        return ok(chapterNodes.filter((id) => Object.hasOwn(nodes, id)).map((id) => nodes[id]));
    }
    if (method === "drawroadbox") {
        const requested = _round32g_int(_round32g_arg(data, 1));
        const normal = _round32g_config("BattleChapterModel").get(chapterId);
        const claim = `${chapterId}:${requested}`;
        const rewards = [];
        for (const suffix of "ABC") {
            const box = model[`roadBox${suffix}ID`] || normal?.[`roadBox${suffix}ID`];
            const field = `CanDrawRoadBox${suffix}`;
            if (requested > 0 && box === requested && chapter[field] === 1 && !state.RoadBoxClaims.includes(claim)) {
                state.RoadBoxClaims.push(claim);
                chapter[field] = 2;
                rewards.push(_round32g_reward());
                break;
            }
        }
        return _round32g_claim(conn, player_id, ctx, feature, state, { Chapter: chapter }, rewards);
    }
    if (method === "drawbox" || method === "onekeydrawboxs") {
        const requested = _round32g_arg(data, 1);
        const ids = new Set((Array.isArray(requested) ? requested : [requested]).map((id) => _round32g_int(id)));
        const rewards = [];
        for (const suffix of "ABC") {
            const box = model[`box${suffix}ID`] ?? 0;
            const need = model[`box${suffix}NeedStar`] ?? 0;
            const field = `IfDrawBox${suffix}`;
            if (box > 0 && ids.has(box) && chapter.StarCount >= need && !chapter[field]) {
                chapter[field] = true;
                rewards.push(...adventureRewards(apk_full_parity_engine.resolve_nightmare_box_reward(box)));
            }
        }
        return _round32g_claim(conn, player_id, ctx, feature, state, { Chapter: chapter }, rewards);
    }

    const nodeId = _round32g_int(_round32g_arg(data, 1, 1111));
    const index = chapterNodes.indexOf(nodeId);
    if (index < 0 || !Object.hasOwn(nodes, nodeId)) return err("Nightmare node unavailable");
    const node = nodes[nodeId];
    if (method === "resetcount") {
        const [success, avatar] = spend_currency(conn, player_id, "diamond", 50);
        if (!success) return err("Not enough diamonds", avatar);
        node.FightCount = 0;
        node.ResetFightCount += 1;
        save_feature_state(conn, player_id, feature, state);
        return ok(node, avatar);
    }
    if (method === "confight") {
        let fightCount = Math.max(1, Math.min(99, _round32g_int(_round32g_arg(data, 2, 1), 1)));
        const consumeType = _round32g_int(_round32g_arg(data, 3, 2), 2);
        let vitAvatar = {};
        let chargeAvatar = {};
        if (!temp_unlimited_config.is_unlimited()) {
            const pRow = conn.execute("SELECT vit FROM players WHERE player_id = ?", [player_id]).fetchone();
            const curVit = _round32g_int(pRow?.vit, 0);
            if (curVit < NIGHTMARE_VIT_COST) return err("Không đủ Thể Lực!");
            fightCount = Math.min(fightCount, Math.floor(curVit / NIGHTMARE_VIT_COST));
            const [okCharge, cAv, chargeMsg] = charge_sweep(conn, player_id, fightCount, 2, consumeType, ctx);
            if (!okCharge) return err(chargeMsg);
            chargeAvatar = cAv || {};
            const [okVit, vAv] = spend_currency(conn, player_id, "vit", NIGHTMARE_VIT_COST * fightCount);
            if (!okVit) return err("Không đủ Thể Lực!", vAv || {});
            vitAvatar = vAv || {};
        }
        node.FightCount += fightCount;
        const rewards = [];
        for (let fight = 0; fight < fightCount; fight += 1) {
            rewards.push(...adventureRewards(apk_full_parity_engine.resolve_nightmare_fight_reward(nodeId)));
        }
        const lv = Math.max(1, Number(conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone()?.lv) || 1);
        const mc = get_month_card_bonus(conn, player_id);
        const exp = Math.trunc(10 * lv * (mc?.exp || 1));
        _nmMergeExp(rewards, exp * fightCount);
        // Omit BossId (never send BossId: 0) because NightmareDataCache treats any present BossId as a boss!
        const resp = _round32g_claim(
            conn, player_id, ctx, feature, state, { IsTriggerTrader: false }, rewards,
        );
        if (resp?.[2]) {
            const avatar = resp[2];
            if (Object.keys(chargeAvatar).length > 0) {
                const { GoodsInfo: chargeGoods, ...chargeRest } = chargeAvatar;
                const existingGoods = avatar.GoodsInfo;
                mergeAvatarDiff(avatar, chargeRest);
                if (chargeGoods && Object.keys(chargeGoods).length > 0) {
                    avatar.GoodsInfo = { ...chargeGoods, ...(existingGoods || {}) };
                }
            }
            if (Object.keys(vitAvatar).length > 0) mergeAvatarDiff(avatar, vitAvatar);
        }
        return resp;
    }

    let fightVitAvatar = {};
    if (!temp_unlimited_config.is_unlimited()) {
        const [okVit, vAv] = spend_currency(conn, player_id, "vit", NIGHTMARE_VIT_COST);
        if (!okVit) return err("Không đủ Thể Lực!", vAv || {});
        fightVitAvatar = vAv || {};
    }
    node.Flag = 2;
    node.FightCount += 1;
    const chapterMaxStars = _round32g_int(model?.starCount, chapterNodes.length * 6);
    const defaultNodeMax = Math.max(6, Math.round(chapterMaxStars / Math.max(1, chapterNodes.length)));
    const maxStar = Math.max(1, _round32g_int(apk_full_parity_engine.nmNodeRow(nodeId)?.starCount, defaultNodeMax));
    const targetCsHp = _build_win_target_cs_hp(conn, player_id);
    const aliveAllies = targetCsHp.filter((e) => e.PosId <= 6 && e.HP > 0).length;
    const requestedStar = _round32g_int(_round32g_arg(data, 2), aliveAllies || maxStar);
    const previousStar = _round32g_int(node.StarCount);
    const earned = Math.min(maxStar, Math.max(1, requestedStar > 0 ? requestedStar : (aliveAllies || maxStar)));
    node.StarCount = Math.max(previousStar, earned);
    chapter.StarCount = chapterNodes.reduce((sum, id) => sum + _round32g_int(nodes[id]?.StarCount, 0), 0);
    chapter.IfPass = chapterNodes.every((id) => nodes[id]?.Flag === 2);

    // NightmareDataCache treats any present BossId, including zero, as a boss.
    const value = {
        IsSuccess: "True", TargetCsHp: targetCsHp, IsTriggerTrader: false,
        CurrentChapter: chapter, CurrentNode: node,
    };
    if (index + 1 < chapterNodes.length) {
        const nextId = chapterNodes[index + 1];
        if (!Object.hasOwn(nodes, nextId)) {
            nodes[nextId] = _round32g_nightmare_node(nextId);
            info.MaxNodeId = Math.max(info.MaxNodeId, nextId);
            value.NextNode = nodes[nextId];
        }
    } else if (chapter.IfPass && chapterId + 1 <= apk_full_parity_engine.NM_MAX_CH && apk_full_parity_engine.nmChapterRow(chapterId + 1).ID) {
        const nextChapterId = chapterId + 1;
        const nextIds = apk_full_parity_engine.nmNodeIdsForChapter(nextChapterId);
        if (nextIds.length > 0) {
            const nextId = Math.min(...nextIds);
            let nextChapter = chapters.find((row) => Number(row.ChapterModelId) === nextChapterId);
            if (!nextChapter) {
                nextChapter = _round32g_nightmare_chapter(nextChapterId);
                chapters.push(nextChapter);
            }
            if (!Object.hasOwn(nodes, nextId)) {
                nodes[nextId] = _round32g_nightmare_node(nextId);
            }
            info.MaxChapterId = Math.max(Number(info.MaxChapterId || 0), nextChapterId);
            info.MaxNodeId = Math.max(Number(info.MaxNodeId || 0), nextId);
            value.NextChapter = nextChapter;
        }
    }

    const lv = Math.max(1, Number(conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone()?.lv) || 1);
    const mc = get_month_card_bonus(conn, player_id);
    const exp = Math.trunc(10 * lv * (mc?.exp || 1));
    const nmResp = _round32g_claim(
        conn, player_id, ctx, feature, state, value,
        _nmMergeExp(adventureRewards(apk_full_parity_engine.resolve_nightmare_fight_reward(nodeId)), exp),
    );
    if (nmResp?.[2] && Object.keys(fightVitAvatar).length > 0) Object.assign(nmResp[2], fightVitAvatar);
    return nmResp;
}

const NIGHTMARE_VIT_COST = 10;
const eliteMethods = new Set(["getbattleinfo", "getfightinfo", "buyfightcount", "drawfirstreward", "fight", "confight"]);
const bossMethods = new Set([
    "getbosslist", "getbossinfo", "jifenranking", "getfightinfo", "fight",
    "friendhelp", "buycount", "boxlist", "drawbox", "onekeydrawbox", "exchangeinfo", "exchange",
]);
const nightmareMethods = new Set([
    "getnightmareinfo", "getnodelist", "getfightinfo", "fight", "drawbox", "drawroadbox",
    "onekeydrawboxs", "allchapterinfo", "hiautofight", "ranklist", "formation", "resetcount", "confight",
]);

export function _round32g_handle_adventure(conn, player_id, key, data, ctx) {
    const separator = key.indexOf(".");
    if (separator < 0) return null;
    const namespace = key.slice(0, separator);
    const method = key.slice(separator + 1);
    if (namespace === "elitebattle" && eliteMethods.has(method)) {
        return _round32g_elite(conn, player_id, method, data, ctx);
    }
    if (namespace === "bossbattle" && bossMethods.has(method)) {
        return _round32g_boss(conn, player_id, method, data, ctx, nowTs());
    }
    if (namespace === "nightmare" && nightmareMethods.has(method)) {
        if (method === "confight") {
            const chapterId = _round32g_int(_round32g_arg(data, 0, 11));
            const nodeId = _round32g_int(_round32g_arg(data, 1, 1111));
            const state = load_feature_state(conn, player_id, "nightmare", emptyObject);
            if (state?.Nodes?.[nodeId]?.Flag !== 2 || apk_full_parity_engine.nmNodeRow(nodeId)?.chapterModelID !== chapterId) {
                return err("Nightmare node unavailable");
            }
        }
        return _round32g_nightmare(conn, player_id, method, data, ctx);
    }
    return null;
}

// Mua món thêm: trừ KC, tính lượt trong ngày, giao đủ số trong gói
function buyExtraGoods(conn, player_id, extra, count, ctx) {
    const daily = loadShopDaily(conn, player_id);
    const bought = Math.max(0, integer(daily.Num[extra.GoodsModelId] ?? 0, 0));
    const unlimited = temp_unlimited_config.is_unlimited();
    if (!unlimited && bought + count > extra.DayMax) {
        const n = Math.max(0, extra.DayMax - bought);
        if (n === 0) return err("Hôm nay đã mua hết lượt, mai quay lại nhé");
        return err(`Hôm nay chỉ mua thêm được ${n} lần nữa`);
    }
    if (!Number.isSafeInteger(extra.Price) || !Number.isSafeInteger(count) || extra.Price < 0 || count < 0 || extra.Price > Math.floor(MAX_SAFE_COUNT / count)) {
        return err("Số lượng mua vượt giới hạn");
    }
    const total = extra.Price * count;
    if (!Number.isSafeInteger(extra.PackNum) || extra.PackNum < 0 || extra.PackNum > Math.floor(MAX_SAFE_COUNT / count)) {
        return err("Số lượng mua vượt giới hạn");
    }
    const give = extra.PackNum * count;
    const [success, avatar] = spend_currency(conn, player_id, "diamond", total);
    if (!success) return err("Kim cương không đủ", avatar);
    daily.Num[extra.GoodsModelId] = bought + count;
    save_feature_state(conn, player_id, "shop_daily", daily);
    const updated = ctx.upsert_player_goods ? ctx.upsert_player_goods(conn, player_id, "props", extra.GoodsModelId, give) : [];
    const resultAvatar = avatar ?? {};
    resultAvatar.GoodsInfo = { [extra.GoodsModelId]: updated };
    return ok({ GoodsModelId: extra.GoodsModelId, Num: daily.Num[extra.GoodsModelId], CurrPrice: extra.Price, PackNum: extra.PackNum }, resultAvatar);
}

function handleShop(conn, player_id, key, data, ctx) {
    const isGift = key.startsWith("shopgift.");
    const feature = isGift ? "shop_gifts" : "shop_goods";
    const catalog = isGift
        ? apk_full_parity_engine.get_shop_vip_gifts_catalog()
        : apk_full_parity_engine.get_shop_goods_catalog();
    const defaultStock = catalog.length > 0 ? catalog : (isGift ? SHOP_GIFTS : SHOP_GOODS);
    const extras = isGift ? [] : extraGoods(conn);
    const state = load_feature_state(conn, player_id, feature, () => defaultStock.map((row) => ({ ...row })));
    if (!isGift && Array.isArray(state)) {
        syncRenameCardPrice(state);
        syncRenameCardPrice(defaultStock);
    }
    if (isGift && Array.isArray(state)) {
        // Keep VIP gift prices synced with updated catalog (50% discount applies to existing players too)
        const priceByModel = new Map(defaultStock.map((r) => [integer(r.GoodsModelId), r]));
        for (const row of state) {
            const cat = priceByModel.get(integer(get(row, "GoodsModelId", 0)));
            if (cat) {
                row.InitPrice = cat.InitPrice;
                row.CurrPrice = cat.CurrPrice;
            }
        }
        // Túi quà thêm sau này chưa có trong danh sách đã lưu của người chơi cũ: bổ sung, giữ nguyên số đã mua.
        const known = new Set(state.map((row) => integer(get(row, "GoodsModelId", 0))));
        for (const cat of defaultStock) {
            if (!known.has(integer(cat.GoodsModelId))) state.push({ ...cat });
        }
    }

    const useDailyLimit = !isGift && !temp_unlimited_config.is_unlimited();
    const hasDailyLimit = (id) => useDailyLimit && id >= 16030006 && id <= 16030009;
    const purchaseDay = useDailyLimit
        ? new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : null;
    let dailyMaxNum = 0;
    if (useDailyLimit) {
        const player = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
        const vip = Math.max(0, integer(player?.vip ?? player?.[0], 0));
        // VIP 10 trở lên mua không giới hạn
        dailyMaxNum = vip >= 10 ? 99999 : Math.min(150, 20 + Math.floor((vip * 130) / 9));
    }
    const purchaseCount = (row) => (
        hasDailyLimit(integer(row.GoodsModelId)) && row.PurchaseDay !== purchaseDay
            ? 0
            : integer(get(row, "Num", 0))
    );

    if (key === "shopgoods.getshopgoodsinfo") {
        const requested = data.length === 1 && Array.isArray(data[0]) ? data[0] : data;
        const ids = requested.map((id) => (
            typeof id === "number" || typeof id === "string" ? integer(id, 0) : 0
        ));
        if (ids.some((id) => id <= 0)) return err("Invalid goods model ID");
        const entries = new Map(defaultStock.map((row) => [integer(row.GoodsModelId), row]));
        const counts = new Map(state.map((row) => [integer(row.GoodsModelId), purchaseCount(row)]));
        return ok(ids.map((id) => {
            const extra = extras.find((e) => e.GoodsModelId === id);
            if (extra) {
                return {
                    ...extraGoodsRow(extra, loadShopDaily(conn, player_id), temp_unlimited_config.is_unlimited()),
                    DynamicPrice: [{ Num: 1, NewPrice: extra.Price, OldPrice: extra.Price }],
                };
            }
            const entry = entries.get(id);
            if (entry === undefined) {
                const defaultPrice = 20;
                return {
                    GoodsModelId: id,
                    SellTypeId: 1111,
                    InitPrice: defaultPrice,
                    CurrPrice: defaultPrice,
                    MaxNum: hasDailyLimit(id) ? dailyMaxNum : 99,
                    Num: counts.get(id) ?? 0,
                    DynamicPrice: [{ Num: 1, NewPrice: defaultPrice, OldPrice: defaultPrice }],
                };
            }
            const count = counts.get(id) ?? (hasDailyLimit(id) ? 0 : entry.Num ?? 0);
            const fallback = hasDailyLimit(id)
                ? integer(get(entry, "InitPrice", get(entry, "CurrPrice", 0)))
                : _round32g_int(entry.CurrPrice, 20);
            const currPrice = apk_full_parity_engine.get_shop_goods_dynamic_price(id, count + 1, fallback);
            const dynList = Array.isArray(entry.DynamicPrice) && entry.DynamicPrice.length > 0
                ? entry.DynamicPrice
                : [{ Num: 1, NewPrice: currPrice, OldPrice: _round32g_int(entry.InitPrice, currPrice) }];
            return {
                ...entry,
                Num: count,
                CurrPrice: currPrice,
                DynamicPrice: dynList,
                ...(hasDailyLimit(id) ? {
                    MaxNum: dailyMaxNum,
                    IfDynamicPrice: false,
                    InitPrice: 150,
                    CurrPrice: 150,
                    DynamicPrice: [{ Num: 1, NewPrice: 150, OldPrice: 150 }],
                } : {}),
            };
        }));
    }

    if (!key.includes("buy")) {
        // Shop vật phẩm: món cũ gắn thêm mục, món thêm xếp sau
        const withExtras = (rows) => {
            if (isGift || !shopNewOn()) return rows;
            const daily = loadShopDaily(conn, player_id);
            const unlimited = temp_unlimited_config.is_unlimited();
            return [
                ...rows.map((row) => ({ ...row, Cat: OLD_GOODS_CAT[integer(row.GoodsModelId)] ?? 1 })),
                ...extras.map((e) => extraGoodsRow(e, daily, unlimited)),
            ];
        };
        if (temp_unlimited_config.is_unlimited()) {
            return ok(withExtras(state.map((row) => ({ ...row, MaxNum: -1 }))));
        }
        if (isGift) {
            // App cũ chưa biết các túi SVIP 11 trở lên (mở cửa hàng sẽ lỗi), nên chỉ gửi cho người từ VIP 20. Bản mới gửi kèm 25 = đọc được gói tới SVIP 15.
            const vipRow = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
            if (integer(vipRow?.vip ?? vipRow?.[0], 0) < 20 && integer(data?.[0], 0) < 25) {
                return ok(state.filter((row) => integer(get(row, "GoodsModelId", 0)) < 16010121));
            }
        }
        if (!useDailyLimit) return ok(state);
        return ok(withExtras(state.map((row) => {
            const id = integer(row.GoodsModelId);
            if (!hasDailyLimit(id)) return row;
            const num = purchaseCount(row);
            const item = { ...row, MaxNum: dailyMaxNum, Num: num };
            item.IfDynamicPrice = false;
            item.InitPrice = 150;
            item.CurrPrice = 150;
            return item;
        })));
    }
    if (data.length < 2) return err("Thiếu tham số mua hàng");
    const modelId = integer(data[0], 0);
    const count = typeof data[1] === "number" || typeof data[1] === "string"
        ? Number(data[1])
        : NaN;
    if (modelId <= 0 || !Number.isSafeInteger(count) || count < 1 || count > 9999) {
        return err("Số lượng không hợp lệ");
    }

    // Xúc Xắc chỉ tặng khi nạp trong sự kiện; bán bằng Kim Cương thì gieo ra lãi Kim Cương
    if (modelId === 16050103) return err("Xúc Xắc chỉ tặng khi nạp trong sự kiện Đại Phú Ông");

    const extra = extras.find((e) => e.GoodsModelId === modelId);
    if (extra) return buyExtraGoods(conn, player_id, extra, count, ctx);

    let row = state.find((entry) => integer(get(entry, "GoodsModelId", 0)) === modelId);
    if (row === undefined && !isGift && modelId === 16050104) {
        const defaultPrice = 20;
        row = {
            GoodsModelId: modelId,
            SellTypeId: 1111,
            InitPrice: defaultPrice,
            CurrPrice: defaultPrice,
            MaxNum: 99,
            Num: 0,
        };
        state.push(row);
    }
    if (row === undefined) return err("Không tìm thấy vật phẩm trong cửa hàng");
    // Gói quà VIP: server phải tự kiểm tra cấp VIP (trước đây chỉ client chặn nên tool gọi thẳng RPC mua được SVIP)
    if (isGift && !temp_unlimited_config.is_unlimited()) {
        if (!globalThis.__VIP_GIFT_NEED__) globalThis.__VIP_GIFT_NEED__ = new Map();
        let needVip = globalThis.__VIP_GIFT_NEED__.get(modelId);
        if (needVip === undefined) {
            const items = (loadCfg("VipBuyLimitModel.json") || {}).items || {};
            let need = -1;
            for (const typeMap of Object.values(items)) {
                for (const goodsMap of Object.values(typeMap || {})) {
                    const g = goodsMap && goodsMap[String(modelId)];
                    if (g && Number.isFinite(Number(g.LV)) && (need < 0 || Number(g.LV) < need)) need = Number(g.LV);
                }
            }
            needVip = need;
            globalThis.__VIP_GIFT_NEED__.set(modelId, needVip);
        }
        if (needVip > 0) {
            const vipRow = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
            const playerVip = Math.max(0, integer(vipRow?.vip ?? vipRow?.[0], 0));
            if (playerVip < needVip) return err("Cấp VIP không đủ để mua gói quà này");
        }
    }
    const maxNum = hasDailyLimit(modelId) ? dailyMaxNum : integer(get(row, "MaxNum", -1));
    const currentNum = purchaseCount(row);
    if (!temp_unlimited_config.is_unlimited() && maxNum !== -1 && currentNum + count > maxNum) {
        return err("Đã đạt giới hạn mua");
    }

    if (currentNum < 0 || count > MAX_SAFE_COUNT - currentNum) {
        return err("Số lượng mua vượt giới hạn");
    }
    const fallback = integer(get(row, "InitPrice", get(row, "CurrPrice", 0)));
    let total = 0;
    let price = fallback;
    if (isGift) {
        price = Number(get(row, "CurrPrice", fallback));
        if (!Number.isSafeInteger(price) || price < 0 || (price > 0 && count > Math.floor(MAX_SAFE_COUNT / price))) {
            return err("Chi phí mua hàng không hợp lệ");
        }
        total = price * count;
    } else {
        // Compute dynamic price O(K) for changing prefix and O(1) once price stabilizes at cap
        let prevPrice = -1;
        let sameStreak = 0;
        for (let offset = 1; offset <= count; offset += 1) {
            price = Number(apk_full_parity_engine.get_shop_goods_dynamic_price(modelId, currentNum + offset, fallback));
            if (!Number.isSafeInteger(price) || price < 0 || price > MAX_SAFE_COUNT - total) {
                return err("Chi phí mua hàng không hợp lệ");
            }
            total += price;
            if (price === prevPrice) {
                sameStreak += 1;
                if (sameStreak >= 5 && offset < count) {
                    const rem = count - offset;
                    if (price > 0 && rem > Math.floor((MAX_SAFE_COUNT - total) / price)) {
                        return err("Chi phí mua hàng không hợp lệ");
                    }
                    total += price * rem;
                    break;
                }
            } else {
                prevPrice = price;
                sameStreak = 0;
            }
        }
    }
    row.CurrPrice = price;
    const [success, avatar] = spend_currency(conn, player_id, "diamond", total);
    if (!success) return err("Kim cương không đủ", avatar);

    row.Num = currentNum + count;
    if (hasDailyLimit(modelId)) row.PurchaseDay = purchaseDay;
    save_feature_state(conn, player_id, feature, state);
    const updateGoods = ctx.upsert_player_goods;
    const updated = updateGoods ? updateGoods(conn, player_id, "props", modelId, count) : [];
    const resultAvatar = avatar ?? {};
    resultAvatar.GoodsInfo = { [modelId]: updated };
    const value = isGift
        ? { BuyGiftRecord: { GoodsModelId: modelId } }
        : {
            GoodsModelId: modelId,
            Num: row.Num,
            CurrPrice: price,
            ...(hasDailyLimit(modelId) ? { MaxNum: maxNum } : {}),
        };
    return ok(value, resultAvatar);
}

let _goodsLuaMap = null;
function getGoodsLuaRow(modelId) {
    // Fast O(1) lookup from pre-bundled GoodsModel.json (zero Lua parse spike on cold start)
    const jsonMap = apk_config_engine._load_items("GoodsModel.json");
    if (jsonMap && typeof jsonMap === "object") {
        const hit = jsonMap[String(modelId)] || jsonMap[modelId];
        if (hit) return hit;
    }
    if (!_goodsLuaMap) {
        try {
            _goodsLuaMap = parseLuaItemsTable(loadCfg("GoodsModel.lua"));
        } catch {
            _goodsLuaMap = {};
        }
    }
    return _goodsLuaMap[String(modelId)] || _goodsLuaMap[modelId] || null;
}

function deductPlayerGoodsAcrossCategories(conn, player_id, modelId, amount, preferredEntityId, updateGoods) {
    const allRows = conn.execute(
        "SELECT id, num, category FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0 ORDER BY num DESC",
        [player_id, modelId],
    ).fetchall();
    if (preferredEntityId) {
        allRows.sort((a, b) => {
            const aMatch = String(a.id ?? a[0] ?? "") === preferredEntityId ? 0 : 1;
            const bMatch = String(b.id ?? b[0] ?? "") === preferredEntityId ? 0 : 1;
            if (aMatch !== bMatch) return aMatch - bMatch;
            return integer(b.num ?? b[1], 0) - integer(a.num ?? a[1], 0);
        });
    }
    let remaining = Math.max(0, amount);
    for (const r of allRows) {
        if (remaining <= 0) break;
        const cat = String(r.category ?? r[2] ?? "props");
        const have = Math.max(0, integer(r.num ?? r[1], 0));
        const take = Math.min(have, remaining);
        if (take <= 0) continue;
        remaining -= take;
        if (typeof updateGoods === "function") {
            updateGoods(conn, player_id, cat, modelId, -take);
        } else {
            const nextNum = have - take;
            if (nextNum <= 0) {
                conn.execute(
                    "DELETE FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
                    [player_id, cat, modelId],
                );
            } else {
                conn.execute(
                    "UPDATE player_goods SET num = ? WHERE player_id = ? AND category = ? AND goods_model_id = ?",
                    [nextNum, player_id, cat, modelId],
                );
            }
        }
    }
    const leftover = conn.execute(
        "SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0 ORDER BY num DESC",
        [player_id, modelId],
    ).fetchall();
    return leftover.map((r) => ({
        Id: String(r.id ?? r[0] ?? ""),
        GoodsModelId: integer(r.goods_model_id ?? r[1], modelId),
        Num: integer(r.num ?? r[2], 0),
    }));
}

function handleGoodsUse(conn, player_id, data, ctx) {
    if (data.length < 3) return err("Thiếu tham số sử dụng vật phẩm");
    let entityId = String(data[0] ?? "");
    let modelId = integer(data[1], 0);
    let count = integer(data[2], 0);
    // Support swapped {goodsModelId, entityId, count} order (e.g. BattleDropLayer.lua:689)
    if (modelId <= 0 && integer(data[0], 0) > 0) {
        modelId = integer(data[0], 0);
        entityId = String(data[1] ?? "");
    } else if (modelId > 0 && count <= 0 && integer(data[0], 0) >= 10000000) {
        // Support swapped {goodsModelId, count, entityId}
        const maybeModel = integer(data[0], 0);
        const maybeCount = integer(data[1], 0);
        if (maybeModel > 0 && maybeCount > 0) {
            modelId = maybeModel;
            count = maybeCount;
            entityId = String(data[2] ?? "");
        }
    }
    if (modelId <= 0 || count < 1) return err("Số lượng không hợp lệ");

    const allRows = conn.execute(
        "SELECT id, num, category FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0 ORDER BY num DESC",
        [player_id, modelId],
    ).fetchall();
    const totalHave = allRows.reduce((sum, r) => sum + Math.max(0, integer(r.num ?? r[1], 0)), 0);

    const updateGoods = ctx.upsert_player_goods;
    const luaRow = getGoodsLuaRow(modelId);

    if (modelId >= 15070000 && modelId < 15080000) {
        const defaultMax = modelId >= 15070600 ? 120 : (modelId >= 15070500 ? 30 : 10);
        const maxNum = Math.max(1, integer(luaRow?.maxNum, defaultMax));
        const outputModelId = integer(luaRow?.outputModelID, 24010000 + (modelId % 10000));
        if (totalHave < maxNum) return err(`Cần đủ ${maxNum} mảnh để ghép Sủng Vật`);
        // If client passed stale data.Num > totalHave while player truly has >= maxNum, clamp safely
        const effectiveCount = Math.min(count, totalHave);
        const petsPossible = Math.floor(effectiveCount / maxNum);
        if (petsPossible < 1) return err(`Cần đủ ${maxNum} mảnh để ghép Sủng Vật`);
        // Universal Stack (Cách 3): pets stack O(1) by ModelId — no 500 per-RPC cap!
        const petsCreated = petsPossible;
        const usedCount = safeMulCount(petsCreated, maxNum);
        const reward = {
            Pet: [{
                ResourceTypeSub: 2401,
                PetModelId: outputModelId,
                ModelId: outputModelId,
                Num: petsCreated,
                Count: petsCreated,
            }],
        };
        const bagCheck = check_bag_capacity_for_rewards(conn, player_id, [reward]);
        if (!bagCheck.ok) return err(bagCheck.error);
        const updated = deductPlayerGoodsAcrossCategories(conn, player_id, modelId, usedCount, entityId, updateGoods);
        const avatar = grant_reward_list(conn, player_id, [reward], ctx) ?? {};
        avatar.GoodsPetDebrisInfo = { ...(avatar.GoodsPetDebrisInfo ?? {}), [modelId]: updated };
        avatar.GoodsInfo = { ...(avatar.GoodsInfo ?? {}), [modelId]: updated };
        return ok({ BaseGetGameResourceList: hydrate_reward_groups([reward], avatar), UsedCount: usedCount, RequestedCount: count }, avatar);
    }

    if (totalHave < count) return err("Số lượng vật phẩm không đủ");

    const typeId = integer(luaRow?.typeID, Math.floor(modelId / 10000));
    const maxNum = integer(luaRow?.maxNum, 0);
    const isDebrisCompound =
        [1501, 1502, 1505, 1506, 1507, 1508, 1607].includes(typeId) &&
        maxNum > 1 &&
        maxNum < 9999;
    let usedCount = count;
    if (isDebrisCompound) {
        const units = Math.floor(count / maxNum);
        if (units < 1) return err(`Cần đủ ${maxNum} mảnh để hợp thành`);
        usedCount = units * maxNum;
        if (typeId === 1607) {
            // Skin nhân vật chính chỉ giữ được một bản, ghép thêm là mất trắng mảnh
            const skinId = integer(luaRow?.outputModelID, 0);
            const fashion = load_feature_state(conn, player_id, "fashion", () => ({}));
            const list = Array.isArray(fashion?.FashionInfo) ? fashion.FashionInfo : [];
            if (list.some((f) => integer(f?.ModelId ?? f?.FashionModelId, 0) === skinId)) {
                return err("Bạn đã có skin này, hãy giữ mảnh để Tăng Cấp Thời Trang");
            }
            usedCount = maxNum;
        }
    }

    // Universal Stack (Cách 3): all 9 entity kinds stack O(1) by ModelId, so arbitrary batch quantities are safe!
    const reward = apk_config_engine.resolve_goods_use_rewards(modelId, usedCount);
    const bagCheck = check_bag_capacity_for_rewards(conn, player_id, [reward]);
    if (!bagCheck.ok) return err(bagCheck.error);

    // Pre-validate & deduct ALL companion required resources (e.g. chest keys/currency in GoodsModel.useResource)
    let companionAvatar = null;
    const useResStr = String(luaRow?.useResource || "").trim();
    if (useResStr && useResStr !== "0") {
        const needs = new Map();
        const limit = BigInt(MAX_SAFE_COUNT);
        let selfNeed = 0n;
        for (const chunk of useResStr.split("||")) {
            const parts = chunk.trim().split(",").map((x) => x.trim());
            if (parts.length < 3 || parts.some((v) => v === "")) continue;
            const [reqType, reqModelId, reqPerUse] = parts.map(Number);
            if (![reqType, reqModelId, reqPerUse].every(Number.isSafeInteger) || reqType <= 0 || reqModelId < 0 || reqPerUse <= 0 || reqPerUse > MAX_SAFE_COUNT) {
                return err("Tài nguyên phụ trợ không hợp lệ");
            }
            const qty = BigInt(reqPerUse) * BigInt(usedCount);
            const k = `${reqType},${reqModelId}`;
            const totalNeed = (needs.get(k) || 0n) + qty;
            if (qty > limit || totalNeed > limit) return err("Số lượng vật phẩm phụ trợ quá lớn");
            needs.set(k, totalNeed);
            if (reqModelId === modelId) selfNeed += qty;
        }
        if (!temp_unlimited_config.is_unlimited() && BigInt(usedCount) + selfNeed > BigInt(totalHave)) {
            return err("Không đủ vật phẩm phụ trợ để sử dụng");
        }
        if (needs.size > 0) {
            const normalizedRes = [...needs.entries()].map(([k, q]) => `${k},${q}`).join("||");
            const [compOk, compAv, compErr] = spend_resource_str(conn, player_id, normalizedRes, ctx);
            if (!compOk) return err(compErr || "Không đủ vật phẩm phụ trợ để sử dụng", compAv);
            companionAvatar = compAv || {};
        }
    }
    const companionUpdates = companionAvatar?.GoodsInfo || {};

    const updated = deductPlayerGoodsAcrossCategories(conn, player_id, modelId, usedCount, entityId, updateGoods);
    const avatar = {
        ...(companionAvatar ?? {}),
        ...(grant_reward_list(conn, player_id, [reward], ctx) ?? {}),
    };
    avatar.GoodsInfo = { ...(avatar.GoodsInfo ?? {}), ...companionUpdates, [modelId]: updated };
    if (modelId >= 15010000 && modelId < 15020000) {
        avatar.GoodsHeroDebrisInfo = { ...(avatar.GoodsHeroDebrisInfo ?? {}), [modelId]: updated };
    } else if (modelId >= 15020000 && modelId < 15030000) {
        avatar.GoodsEquipDebrisInfo = { ...(avatar.GoodsEquipDebrisInfo ?? {}), [modelId]: updated };
    } else if ((modelId >= 15050000 && modelId < 15070000)) {
        avatar.GoodsZhenjueDebrisInfo = { ...(avatar.GoodsZhenjueDebrisInfo ?? {}), [modelId]: updated };
    } else if (modelId >= 15080000 && modelId < 15090000) {
        avatar.DemonFashionDebris = { ...(avatar.DemonFashionDebris ?? {}), [modelId]: updated };
    }
    if (modelId === 16030006 || modelId === 16030007 || modelId === 16030008 || modelId === 16030009) {
        const loaded = load_feature_state(conn, player_id, "potion_use", emptyObject);
        const potionState = isRecord(loaded) ? loaded : {};
        const field = (modelId === 16030008 || modelId === 16030009) ? "Sta" : "Vit";
        potionState.Sta = Math.max(0, integer(potionState.Sta, 0));
        potionState.Vit = Math.max(0, integer(potionState.Vit, 0));
        potionState[field] = Math.min(MAX_SAFE_COUNT, potionState[field] + usedCount);
        save_feature_state(conn, player_id, "potion_use", potionState);
    }
    return ok({ BaseGetGameResourceList: hydrate_reward_groups([reward], avatar), UsedCount: usedCount, RequestedCount: count }, avatar);
}

function getPlayerHeroBagLimit(conn, player_id) {
    if (temp_unlimited_config.is_unlimited()) {
        return temp_unlimited_config.UNLIMITED_BAG_SIZE;
    }
    const baseSize = 500; // Expanded Hero bag base size (was 100)
    const perExpand = 5;
    let expandNum = 0;
    try {
        const bagState = load_feature_state(conn, player_id, "bag", emptyObject);
        const rawExp = bagState?.Expands?.["5"] ?? bagState?.Expands?.[5] ?? 0;
        expandNum = Math.max(0, integer(rawExp, 0));
    } catch {
        expandNum = 0;
    }
    return baseSize + expandNum * perExpand;
}

function handleGoodsBatchCompoundHero(conn, player_id, data, ctx) {
    const heroBagLimit = getPlayerHeroBagLimit(conn, player_id);
    const heroCountRow = conn.execute(
        "SELECT COUNT(*) AS cnt FROM player_heroes WHERE player_id = ?",
        [player_id],
    ).fetchone();
    const currentHeroCount = Math.max(0, integer(heroCountRow ? (heroCountRow.cnt ?? heroCountRow[0]) : 0, 0));
    // Universal Stack (Cách 3): each distinct hero model uses at most 1 bag slot regardless of quantity
    let remainingModelSlots = Math.max(0, heroBagLimit - currentHeroCount);
    if (remainingModelSlots <= 0) {
        return err("Túi Tướng đã đầy, hãy giải phóng chỗ trống trước!");
    }

    const rows = conn.execute(
        `
        SELECT id, category, goods_model_id, num
        FROM player_goods
        WHERE player_id = ? AND goods_model_id >= 15010000 AND goods_model_id < 15020000 AND num > 0
        `,
        [player_id],
    ).fetchall();

    const eligible = [];
    for (const r of rows) {
        const modelId = integer(r.goods_model_id ?? r[2], 0);
        const num = integer(r.num ?? r[3], 0);
        const cat = String(r.category ?? r[1] ?? "hero_debris");
        if (modelId <= 0 || num <= 0) continue;
        const luaRow = getGoodsLuaRow(modelId);
        const maxNum = integer(luaRow?.maxNum, 0);
        const outputModelId = integer(luaRow?.outputModelID, 0);
        const quality = integer(luaRow?.quality, 0);
        if (maxNum < 1 || outputModelId < 12010000) continue;
        if (num >= maxNum) {
            eligible.push({ modelId, num, cat, maxNum, outputModelId, quality });
        }
    }

    if (eligible.length === 0) {
        return err("Không có mảnh tướng nào đủ điều kiện hợp thành!");
    }

    // Prioritize higher quality heroes first, then deterministic modelId ascending
    eligible.sort((a, b) => (b.quality - a.quality) || (a.modelId - b.modelId));

    const updateGoods = ctx.upsert_player_goods;
    const heroRewards = [];
    const updatedGoodsMap = {};
    let totalCreated = 0;
    let typeCount = 0;
    let stoppedByBagFull = false;

    const planned = [];
    for (const item of eligible) {
        if (remainingModelSlots <= 0) {
            stoppedByBagFull = true;
            break;
        }
        const toMake = Math.floor(item.num / item.maxNum);
        if (toMake <= 0) continue;
        const usedCount = toMake * item.maxNum;
        const curRow = conn.execute(
            "SELECT COALESCE(SUM(num), 0) AS total_num FROM player_goods WHERE player_id = ? AND category = ? AND goods_model_id = ?",
            [player_id, item.cat, item.modelId],
        ).fetchone();
        const curNum = curRow ? integer(curRow.total_num ?? curRow[0], 0) : 0;
        if (curNum < usedCount) continue;
        planned.push({ item, toMake, usedCount });
        heroRewards.push({
            ResourceTypeSub: 1201,
            HeroModelId: item.outputModelId,
            ModelId: item.outputModelId,
            Num: toMake,
            Count: toMake,
        });
        totalCreated += toMake;
        typeCount += 1;
        remainingModelSlots -= 1;
    }
    const bagCheck = heroRewards.length > 0 ? check_bag_capacity_for_rewards(conn, player_id, [{ Hero: heroRewards }]) : { ok: true };
    if (!bagCheck.ok) {
        return err(bagCheck.error || "Túi Tướng đã đầy, không thể hợp thành!");
    }
    for (const entry of planned) {
        const updated = updateGoods ? updateGoods(conn, player_id, entry.item.cat, entry.item.modelId, -entry.usedCount) : [];
        updatedGoodsMap[String(entry.item.modelId)] = updated ?? [];
    }

    if (totalCreated === 0) {
        return err("Không có mảnh tướng nào đủ điều kiện hợp thành!");
    }

    const reward = { Hero: heroRewards };
    const avatar = grant_reward_list(conn, player_id, [reward], ctx) ?? {};
    avatar.GoodsHeroDebrisInfo = { ...(avatar.GoodsHeroDebrisInfo ?? {}), ...updatedGoodsMap };
    avatar.GoodsInfo = { ...(avatar.GoodsInfo ?? {}), ...updatedGoodsMap };

    return ok({
        BaseGetGameResourceList: [reward],
        CompoundCount: totalCreated,
        TypeCount: typeCount,
        StoppedByBagFull: stoppedByBagFull,
    }, avatar);
}

function handleMysteryShop(conn, player_id, key, data, ctx) {
    const tier = key.includes("senior") ? "senior" : (key.includes("svip") ? "svip" : "normal");
    const level = _get_player_level(conn, player_id);
    const now = nowTs();
    const nextFreshDate = tier === "svip"
        ? (Math.floor((now + 7 * 3600) / 86400) + 1) * 86400 - 7 * 3600
        : now + 7200;
    const feature = `mystery_${tier}`;
    const state = load_feature_state(conn, player_id, feature, () => ({
        FreeCount: tier === "svip" ? 0 : 1,
        GoldCount: 0,
        RefreshMysteryShopMaxNum: 8,
        LastFreshDate: nextFreshDate,
        Revision: 0,
        MysteryShopGoodsList: mystery_stock(tier, level, 0),
    }));
    if (tier !== "svip") state.FreeCount = integer(get(state, "FreeCount", 0));
    const lastFreshDate = integer(get(state, "LastFreshDate", 0));
    if (lastFreshDate <= now) {
        state.Revision = integer(get(state, "Revision", 0)) + 1;
        state.MysteryShopGoodsList = mystery_stock(tier, level, state.Revision);
        if (tier !== "svip") {
            // Tính FreeCount thiếu hoặc NaN là 0 và cộng một lượt mỗi chu kỳ, tối đa theo VIP.
            const player = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
            const vip = integer(player?.vip ?? player?.[0]);
            const vipRow = Object.values(apk_config_engine._load_items("VipModel.json") || {})
                .find((row) => integer(row?.LV, -1) === vip);
            const cap = Math.max(1, integer(vipRow?.freeRefreshMysteryShopMaxNum, 1));
            const elapsed = Math.floor((now - lastFreshDate) / 7200) + 1;
            state.FreeCount = Math.min(cap, state.FreeCount + elapsed);
        }
        state.LastFreshDate = nextFreshDate;
        save_feature_state(conn, player_id, feature, state);
        if (key.includes("buygoods")) return err("Shop Bí Ẩn đã làm mới. Vui lòng tải lại danh sách vật phẩm.");
    } else if (tier === "svip" && lastFreshDate > nextFreshDate) {
        state.LastFreshDate = nextFreshDate;
        save_feature_state(conn, player_id, feature, state);
    }
    if (temp_unlimited_config.is_unlimited()) {
        state.FreeCount = Math.max(999, integer(get(state, "FreeCount", 999)));
    }
    if (key.includes("getinfo")) return ok(state);

    if (key.includes("refreshtgoodslist")) {
        if (tier === "svip") return err("Shop này làm mới lúc 0 giờ mỗi ngày");
        let payment = data.length > 0 ? Number(data[0]) : 1;
        if (![1, 2, 3].includes(payment)) return err("Phương thức làm mới không hợp lệ");
        const free = integer(get(state, "FreeCount", 0));
        const useFallback = tier !== "svip" && payment === 1 && free <= 0;
        if ((payment === 2 || useFallback) && !temp_unlimited_config.is_unlimited()) {
            const owned = conn.execute(
                "SELECT COALESCE(SUM(num), 0) AS total FROM player_goods WHERE player_id = ? AND goods_model_id = ? AND num > 0",
                [player_id, 16050010],
            ).fetchone();
            // Khi client gửi lượt miễn phí đã hết, ưu tiên dùng lệnh rồi mới dùng kim cương.
            if (useFallback) {
                payment = integer(owned?.total ?? owned?.[0], 0) >= 1 ? 2 : 3;
            } else if (integer(owned?.total ?? owned?.[0], 0) < 1) {
                return err("Không đủ Lệnh Làm Mới");
            }
        }
        const revision = integer(get(state, "Revision", 0));
        let avatar = null;
        if (payment === 1) {
            if (free <= 0) return err("Hết lượt làm mới miễn phí");
            state.FreeCount = free - 1;
        } else if (payment === 2) {
            const updated = deductPlayerGoodsAcrossCategories(conn, player_id, 16050010, 1, "", ctx.upsert_player_goods);
            avatar = { GoodsInfo: { 16050010: updated } };
        } else if (payment === 3) {
            const cost = tier === "senior" ? 100 : 20;
            const [success, spentAvatar] = spend_currency(conn, player_id, "diamond", cost);
            if (!success) return err("Kim cương không đủ", spentAvatar);
            avatar = spentAvatar;
        }
        state.Revision = revision + 1;
        state.MysteryShopGoodsList = mystery_stock(tier, level, state.Revision);
        save_feature_state(conn, player_id, feature, state);
        return ok(state, avatar);
    }

    if (key.includes("buygoods")) {
        if (data.length === 0) return err("Thiếu ID vật phẩm mua");
        const id = integer(data[0], -1);
        const goodsList = state.MysteryShopGoodsList ?? [];
        const item = goodsList.find((row) => integer(get(row, "Id", -1)) === id);
        if (item === undefined) return err("Không tìm thấy vật phẩm");
        if (integer(get(item, "IsSell", 0)) >= 1) return err("Vật phẩm đã bán hết");

        const buyType = integer(get(item, "BuyResourceTypeSub", get(item, "SellTypeId", 1111)));
        const currency = { 1111: "diamond", 1116: "hero_coin", 1112: "gold", 1115: "pvp_coin" }[buyType] ?? "diamond";
        const price = integer(get(item, "BuyNum", get(item, "CurrPrice", 0)));
        const [success, spentAvatar] = spend_currency(conn, player_id, currency, price);
        if (!success) return err("Tiền tệ không đủ", spentAvatar);

        item.BuyCount = integer(get(item, "BuyCount", 0)) + 1;
        item.IsSell = item.BuyCount >= (tier === "svip" ? 5 : 1) ? 1 : 0;

        const sellRts = _round32g_int(
            get(item, "SellResourceTypeSub", get(item, "ResourceTypeSub", 1605)),
            1605,
        );
        const modelId = _round32g_int(
            get(item, "SellGoodsModelId", get(item, "GoodsModelId", get(item, "ModelId", 0))),
            0,
        );
        const count = Math.max(1, _round32g_int(
            get(item, "SellNum", get(item, "Num", get(item, "Count", 1))),
            1,
        ));
        let reward = apk_config_engine.parse_resource_str(`${sellRts},${modelId},${count}`);
        if (!reward || Object.keys(reward).length === 0) {
            reward = {
                Goods: [{
                    ResourceTypeSub: sellRts,
                    GoodsModelId: modelId,
                    ModelId: modelId,
                    Num: count,
                    Count: count,
                }],
            };
        }
        const grantAvatar = grant_reward_list(conn, player_id, [reward], ctx) ?? {};
        const avatar = mergeAvatars(spentAvatar ?? {}, grantAvatar);
        if (sellRts === 1501 && grantAvatar.GoodsInfo?.[String(modelId)]) {
            avatar.GoodsHeroDebrisInfo = {
                ...(avatar.GoodsHeroDebrisInfo ?? {}),
                [String(modelId)]: grantAvatar.GoodsInfo[String(modelId)],
            };
        }
        save_feature_state(conn, player_id, feature, state);
        return ok(
            { MysteryShopGoodsList: goodsList, BaseGetGameResourceList: hydrate_reward_groups([reward], grantAvatar) },
            avatar,
        );
    }
    return null;
}

function drawExploreDailyReward(conn, player_id, data, ctx) {
    const milestone = _round32g_int(_round32g_arg(data, 0, 50), 50);
    const state = load_feature_state(conn, player_id, "explore", emptyObject);
    const defaults = {
        RemainNum: 10, MaxNum: 10, ResetNum: 0, MaxResetNum: 5,
        DailyNum: 0, DrawnNums: "", RecoverTime: 0, DropTextId: 1, RewardModelId: 1,
    };
    for (const [field, value] of Object.entries(defaults)) {
        if (!Object.hasOwn(state, field)) state[field] = value;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const today = Math.floor((nowSec + 7 * 3600) / 86400);
    const isNewDay = state.LastDay !== today;
    if (isNewDay) {
        state.DailyNum = 0;
        state.DrawnNums = "";
        state.ResetNum = 0;
        state.LastDay = today;
    }

    const drawn = Array.isArray(state.DrawnNums) ? state.DrawnNums : String(state.DrawnNums).split(",");
    const values = new Set(drawn.map((value) => _round32g_int(value, -1)));
    if (![50, 75, 100].includes(milestone) || values.has(milestone) ||
        (!temp_unlimited_config.is_unlimited() && integer(state.DailyNum, 0) < milestone)) {
        if (isNewDay) save_feature_state(conn, player_id, "explore", state);
        return err("Reward unavailable");
    }

    let rewards = apk_full_parity_engine.resolve_explore_milestone_reward(milestone);
    if (rewards.length === 0) {
        rewards = [
            { ResourceTypeSub: 1112, Num: 20000 },
            { ResourceTypeSub: 1605, GoodsModelId: 16050090, ModelId: 16050090, Num: 20, Count: 20 },
        ];
    }
    values.add(milestone);
    state.DrawnNums = [...values].filter((value) => value >= 0).sort(ascending).join(",");
    const groups = apk_full_parity_engine.flat_list_to_grant_groups(rewards);
    const avatar = grant_reward_list(conn, player_id, groups, ctx);
    save_feature_state(conn, player_id, "explore", state);
    return ok({
        ...state,
        PlayerName: ctx.player_name || ctx.PlayerName || state.PlayerName || `Player_${player_id}`,
        BaseGetGameResourceList: groups,
    }, avatar);
}

const refineMethods = new Map([
    ["hero.herorefine", "perform_hero_refine"],
    ["equip.equiprefine", "perform_equip_refine"],
    ["treasure.treasurerefine", "perform_treasure_refine"],
    ["hero.herorebirth", "perform_hero_rebirth"],
    ["equip.equiprebirth", "perform_equip_rebirth"],
    ["treasure.treasurerebirth", "perform_treasure_rebirth"],
    ["pet.petrebirth", "perform_pet_rebirth"],
]);

export function handle_economy_rpc(conn, player_id, key, data, ctx = null) {
    ctx ??= {};
    data ??= [];
    switch (key) {
        case "hero.list": {
            const init = (ctx.get_player_full_init ?? emptyObject)(conn, player_id);
            return ok(get(init, "HeroInfo", []));
        }
        case "bag.list": {
            const init = (ctx.get_player_full_init ?? emptyObject)(conn, player_id);
            return ok(get(init, "GoodsPropsInfo", []));
        }
        case "formation.list":
            return ok((ctx.build_slot_info ?? (() => []))(conn, player_id));
        case "handbook.gethandbook": {
            // IllustratedHandbookLayer.lua checks:
            //   HandBookType: 1=Equip, 2=Treasure, 3=Hero, 6=Pet, 7=Zhenjue (Yêu Hồn)
            //   HandBookList: array of numeric ModelIds (compared directly via `if n == id`)
            const init = (ctx.get_player_full_init ?? emptyObject)(conn, player_id);
            const uniqueIds = (list, primaryKey, fallbackKey = "ModelId") => {
                const seen = new Set();
                const out = [];
                for (const row of list ?? []) {
                    const mid = integer(get(row, primaryKey, get(row, fallbackKey, 0)), 0);
                    if (mid > 0 && !seen.has(mid)) {
                        seen.add(mid);
                        out.push(mid);
                    }
                }
                return out;
            };
            const legacyHandbook = load_feature_state(conn, player_id, "v600_handbook", emptyObject);
            const mergeHistory = (typeKey, currentIds) => {
                const prev = Array.isArray(legacyHandbook[typeKey]) ? legacyHandbook[typeKey] : [];
                const merged = [...new Set([...prev.map((x) => integer(x, 0)).filter((x) => x > 0), ...currentIds])];
                legacyHandbook[typeKey] = merged;
                return merged;
            };
            const res = [
                { HandBookType: 1, HandBookList: mergeHistory("1", uniqueIds(init.EquipInfo, "EquipModelId")) },
                { HandBookType: 2, HandBookList: mergeHistory("2", uniqueIds(init.TreasureInfo, "TreasureModelId")) },
                { HandBookType: 3, HandBookList: mergeHistory("3", uniqueIds(init.HeroInfo, "HeroModelId")) },
                { HandBookType: 6, HandBookList: mergeHistory("6", uniqueIds(init.PetInfo, "ModelId", "PetModelId")) },
                { HandBookType: 7, HandBookList: mergeHistory("7", uniqueIds(init.ZhenjueInfo, "ModelId", "ZhenjueModelId")) },
            ];
            save_feature_state(conn, player_id, "v600_handbook", legacyHandbook);
            return ok(res);
        }
        case "shopgoods.shopgoodslist":
        case "shopgift.shopgiftlist":
        case "shopgoods.buygoods":
        case "shopgift.buygift":
        case "shopgoods.getshopgoodsinfo":
            return handleShop(conn, player_id, key, data, ctx);
        case "goods.goodsuse":
            return handleGoodsUse(conn, player_id, data, ctx);
        case "goods.goodsbatchcompoundhero":
            return handleGoodsBatchCompoundHero(conn, player_id, data, ctx);
    }

    if (key.includes("mystery")) return handleMysteryShop(conn, player_id, key, data, ctx);
    if (key === "explore.drawdailyreward") return drawExploreDailyReward(conn, player_id, data, ctx);

    if (key === "warfarespirit.decomposewarfarcerest") {
        const idList = Array.isArray(data?.[0]) ? data[0] : [];
        const cntList = Array.isArray(data?.[1]) ? data[1] : [];
        const updateGoods = ctx?.upsert_player_goods;
        const goodsUpdates = {};
        const spiritRewards = [];
        let wsModels = {};
        try { wsModels = apk_config_engine._load_items("WarfarespiritModel.json") || {}; } catch {}
        const wsByColor = new Map();
        for (const m of Object.values(wsModels)) {
            const c = integer(m?.colorLV, 1);
            const id = integer(m?.ID, 0);
            if (id >= 25020101 && integer(m?.typeID, 0) <= 15) {
                if (!wsByColor.has(c)) wsByColor.set(c, []);
                wsByColor.get(c).push(id);
            }
        }
        const maxScan = Math.min(idList.length, 200);
        const quantities = cntList.slice(0, maxScan).map((count) => (
            typeof count === "number" || typeof count === "string" ? integer(count, 0) : 0
        ));
        if (quantities.length !== maxScan || quantities.some((count) => count < 1)) {
            return err("Không có vật phẩm hợp lệ để phân giải");
        }
        for (let i = 0; i < maxScan; i += 1) {
            const gid = String(idList[i] ?? "").trim();
            const reqCnt = quantities[i];
            if (!gid) continue;
            const row = conn.execute(
                "SELECT id, goods_model_id, num, category FROM player_goods WHERE player_id = ? AND id = ? AND num > 0",
                [player_id, gid],
            ).fetchone();
            if (!row) continue;
            const gModelId = integer(row.goods_model_id ?? row[1], 0);
            const have = Math.max(0, integer(row.num ?? row[2], 0));
            const take = Math.min(have, reqCnt);
            if (take <= 0 || gModelId <= 0) continue;
            const gCfg = getGoodsLuaRow(gModelId) || {};
            if (integer(gCfg.typeID, 0) !== 1615 && !(gModelId >= 16150001 && gModelId < 16160000)) {
                continue;
            }
            const rawColor = gCfg.colorLV ?? gCfg.quality;
            const fallbackColor = Math.ceil((gModelId - 16150000) / 15);
            const configuredColor = integer(rawColor, 0);
            const colorLv = Math.max(1, Math.min(7,
                rawColor == null || configuredColor < 1 || configuredColor > 7 ? fallbackColor : configuredColor,
            ));
            goodsUpdates[gModelId] = deductPlayerGoodsAcrossCategories(conn, player_id, gModelId, take, gid, updateGoods);
            const pool = wsByColor.get(colorLv) || wsByColor.get(1) || [25020101];
            const counts = new Map();
            if (take <= 64) {
                for (let k = 0; k < take; k += 1) {
                    const picked = pool[Math.floor(Math.random() * pool.length)];
                    counts.set(picked, (counts.get(picked) || 0) + 1);
                }
            } else {
                // O(K) closed-form distribution for huge quantities (never loops per unit!)
                const base = Math.floor(take / pool.length);
                const rem = take - base * pool.length;
                for (let p = 0; p < pool.length; p += 1) {
                    if (base > 0) counts.set(pool[p], base);
                }
                for (let r = 0; r < rem; r += 1) {
                    const picked = pool[Math.floor(Math.random() * pool.length)];
                    counts.set(picked, (counts.get(picked) || 0) + 1);
                }
            }
            for (const [mid, num] of counts.entries()) {
                spiritRewards.push({ ResourceTypeSub: 2502, WarfarespiritModelId: mid, ModelId: mid, Num: num, Count: num });
            }
        }
        if (spiritRewards.length > 0) {
            const reward = { WarfarespiritInfo: spiritRewards };
            const avatar = grant_reward_list(conn, player_id, [reward], ctx) ?? {};
            avatar.GoodsInfo = { ...(avatar.GoodsInfo ?? {}), ...goodsUpdates };
            return ok({ BaseGetGameResourceList: hydrate_reward_groups([reward], avatar) }, avatar);
        }
        return err("Không có vật phẩm hợp lệ để phân giải");
    }
    const refineMethod = refineMethods.get(key);
    if (refineMethod !== undefined) return apk_config_engine[refineMethod](conn, player_id, data, ctx);

    return _round32g_handle_adventure(conn, player_id, key, data, ctx);
}
