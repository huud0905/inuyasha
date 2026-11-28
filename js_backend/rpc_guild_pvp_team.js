import * as part1 from "./rpc_guild_pvp_team_part1.js";
import { nowTs, uuid4 } from "./runtime_env.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";
import * as mp from "./multiplayer_store.js";
import {
    err,
    grant_reward_list,
    load_feature_state,
    ok,
    rank_fixtures,
    save_feature_state,
    spend_currency,
} from "./rpc_common.js";

const {
    _arg,
    _int_arg,
    _str_arg,
    _get_player_snapshot,
    _safe_grant,
    _default_pvp_top_state,
    _handle_auction,
    _handle_friend_search,
    _handle_friend_message,
    _handle_gddh_shop,
    _handle_guild,
    _handle_guild_boss,
    _handle_guild_reward,
    _handle_pvp_inter,
    _handle_pvp_inter_shop,
} = part1;

function _handle_pvp_inter_top(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "pvp_inter_top", _default_pvp_top_state);
    const bet_info = state.PVPinterTopBetInfo;

    switch (method) {
        case "open":
            return ok({
                IsOpen: state.IsOpen,
                LastPvpinterTop: state.LastPvpinterTop,
            });

        case "getowninfo":
            return ok({
                FightInfo: state.FightInfo,
                PVPinterTopBetInfo: bet_info,
            });

        case "bet": {
            const target_id = _str_arg(args, 0, rank_fixtures()[0].PlayerId);
            const bet_num = Math.max(1, _int_arg(args, 1, 100));
            Object.assign(bet_info, {
                IsBet: 1,
                BetPlayerId: target_id,
                BetNum: bet_num,
                IsReward: 0,
                IsWin: 1,
            });
            save_feature_state(conn, player_id, "pvp_inter_top", state);
            return ok({
                BattleReport: state.BattleReport,
                FightInfo: state.FightInfo,
                IsReward: bet_info.IsReward,
                IsWin: bet_info.IsWin,
                PVPinterTopBetInfo: bet_info,
            });
        }

        case "betreward": {
            bet_info.IsReward = 1;
            save_feature_state(conn, player_id, "pvp_inter_top", state);
            const avatar = _safe_grant(
                conn, player_id,
                [{ PlayerAttr: [{ ResourceTypeSub: 1112, Num: 10000 }] }],
                ctx,
            );
            return ok({ IsReward: 1, PVPinterTopBetInfo: bet_info }, avatar);
        }

        case "getbattlecontent":
            return ok({ FightInfo: state.FightInfo });

        case "getbattlereport":
            return ok({
                BattleReport: state.BattleReport,
                PVPinterTopBetInfo: bet_info,
                Strong: state.Strong,
            });

        case "getownbattlereport":
            return ok({
                BattleReport: state.BattleReport,
                FightInfo: state.FightInfo,
                PVPinterTopBetInfo: bet_info,
            });

        default:
            return null;
    }
}

function _handle_pvp_top_worship(conn, player_id, method, args, ctx) {
    if (method !== "worship") return null;

    const state = load_feature_state(
        conn, player_id, "pvp_top_worship", () => ({ worship_count: 0 }),
    );
    state.worship_count = Number(state.worship_count ?? 0) + 1;
    save_feature_state(conn, player_id, "pvp_top_worship", state);
    const avatar = _safe_grant(
        conn, player_id,
        [{ PlayerAttr: [{ ResourceTypeSub: 1115, Num: 30 }] }],
        ctx,
    );
    const now = nowTs();
    const report_id = _str_arg(args, 0, "top-report-001");
    return ok({
        BattleReport: { BattleReportId: report_id, IsWin: 1 },
        BattleReportId: report_id,
        BattleTime: now,
        IsWin: 1,
    }, avatar);
}

function _default_random_redbag_state() {
    const fixtures = rank_fixtures();
    return {
        RandomRedBagList: [
            {
                Id: "rrb-001",
                SenderId: fixtures[0].PlayerId,
                SenderName: fixtures[0].Name,
                HeadImageId: fixtures[0].HeadImageId,
                Diamond: 30,
                Status: 0,
                CreateTime: nowTs() - 60,
            },
            {
                Id: "rrb-002",
                SenderId: fixtures[1].PlayerId,
                SenderName: fixtures[1].Name,
                HeadImageId: fixtures[1].HeadImageId,
                Diamond: 20,
                Status: 0,
                CreateTime: nowTs() - 30,
            },
        ],
    };
}

function _handle_random_redbag(conn, player_id, method, args, ctx) {
    const state = load_feature_state(
        conn, player_id, "random_redbag", _default_random_redbag_state,
    );
    const bags = state.RandomRedBagList;

    if (method === "getrandomredbaginfo") {
        return ok({ RandomRedBagList: bags });
    }
    if (method === "receiverandomredbag") {
        const bag_id = _str_arg(args, 0, "rrb-001");
        const bag = bags.find((entry) => String(entry.Id) === bag_id) ?? bags[0];
        const gain = (bag.Status ?? 0) === 0 ? Number(bag.Diamond ?? 20) : 0;
        bag.Status = 1;
        save_feature_state(conn, player_id, "random_redbag", state);
        const avatar = gain > 0
            ? _safe_grant(conn, player_id, [
                { PlayerAttr: [{ ResourceTypeSub: 1111, Num: gain }] },
            ], ctx)
            : {};
        return ok({ Id: bag.Id, Diamond: gain, RandomRedBagList: bags }, avatar);
    }
    return null;
}

function _default_redbag_state() {
    return {
        RedBagList: [
            {
                Id: "rb-001",
                SenderName: part1.MOCK_GUILD?.LeaderName ?? "Sesshomaru",
                TotalDiamond: 100,
                RemainCount: 5,
                Received: 0,
                Msg: "Phát lì xì đầu năm!",
            },
        ],
    };
}

function _handle_redbag(conn, player_id, method, args, ctx) {
    const sid = mp.getPlayerServerId(conn, player_id);
    const shared = mp.loadSharedRedBags(conn, sid);
    const bags = Array.isArray(shared.RedBagList) ? shared.RedBagList : (shared.RedBagList = []);
    const player = _get_player_snapshot(conn, player_id);
    const viewBags = () => bags.map((b) => ({
        ...b,
        Received: Array.isArray(b.ClaimedBy) && b.ClaimedBy.includes(String(player_id)) ? 1 : 0,
    }));

    if (method === "getredbag") {
        return ok({ RedBagList: viewBags() });
    }

    if (method === "sendredbag") {
        const amount = Math.max(10, _int_arg(args, 0, 100));
        const count = Math.max(1, _int_arg(args, 1, 5));
        const msg = _str_arg(args, 2, "Chúc mừng!");
        const entry = {
            Id: uuid4(),
            SenderId: String(player_id),
            SenderName: player.Name,
            TotalDiamond: amount,
            RemainCount: count,
            ClaimedBy: [],
            Msg: msg,
            CreateTime: nowTs(),
        };
        bags.unshift(entry);
        if (bags.length > 30) shared.RedBagList = bags.slice(0, 30);
        mp.saveSharedRedBags(conn, sid, shared);
        return ok({ RedBag: { ...entry, Received: 0 }, RedBagList: viewBags() });
    }

    if (method === "receiveredbag") {
        const bag_id = _str_arg(args, 0, bags.length > 0 ? bags[0].Id : "rb-001");
        const bag = bags.find((entry) => String(entry.Id) === bag_id) ?? bags[0];
        let gain = 0;
        if (bag != null) {
            if (!Array.isArray(bag.ClaimedBy)) bag.ClaimedBy = [];
            const remaining = Number(bag.RemainCount ?? 0);
            if (!bag.ClaimedBy.includes(String(player_id)) && remaining > 0) {
                bag.RemainCount = remaining - 1;
                bag.ClaimedBy.push(String(player_id));
                gain = Math.max(10, Math.floor(Number(bag.TotalDiamond ?? 100) / Math.max(1, remaining + bag.ClaimedBy.length - 1)));
            }
        }
        mp.saveSharedRedBags(conn, sid, shared);
        const avatar = gain > 0
            ? _safe_grant(conn, player_id, [
                { PlayerAttr: [{ ResourceTypeSub: 1111, Num: gain }] },
            ], ctx)
            : {};
        return ok({ RedBagId: bag_id, Diamond: gain, RedBagList: viewBags() }, avatar);
    }
    return null;
}

function _default_teambattle_state() {
    return {
        IsInTeam: 0,
        AllInviteFlag: 0,
        FightInfo: {
            ChapterId: 1,
            NodeId: 1,
            FightCount: 3,
            MaxFightCount: 3,
            PassNodeIds: [],
            FirstRewardIds: [],
        },
        TeamsInfo: [],
        HoldInfo: [
            {
                HoldId: 1,
                NodeId: 1,
                HeroId: "",
                HeroModelId: 12010001,
                StartTime: nowTs(),
                EndTime: nowTs() + 3600,
                Status: 0,
                FirstRewardDrawn: 0,
            },
        ],
        InviteInfo: [],
        TeamcopyInfo: {
            FightCount: 3,
            MaxFightCount: 3,
            HistoryPassIds: [1],
            HistoryRewardDrawn: 0,
        },
        ShopInfo: [
            { ShopId: 1, GoodsModelId: 16030006, ResourceTypeSub: 1603, Price: 30, Num: 0, MaxNum: 10 },
            { ShopId: 2, GoodsModelId: 16050016, ResourceTypeSub: 1605, Price: 60, Num: 0, MaxNum: 10 },
        ],
    };
}

function _make_team_member(player, is_leader = 1) {
    return {
        Id: player.PlayerId,
        PlayerId: player.PlayerId,
        Name: player.Name,
        Lv: player.Lv,
        FAP: player.FAP,
        HeadImageId: player.HeadImageId,
        FashionModelId: player.FashionModelId === undefined ? 0 : player.FashionModelId,
        IsLeader: is_leader,
        IsReady: 1,
        FightAdd: 0,
    };
}

function _build_teambattle_nodes(state) {
    const fi = state.FightInfo ?? {};
    const passed = new Set(fi.PassNodeIds ?? []);
    const first_drawn = new Set(fi.FirstRewardIds ?? []);
    const holds_by_node = new Map();
    for (const hold of state.HoldInfo ?? []) {
        if (hold && typeof hold === "object" && !Array.isArray(hold)) {
            holds_by_node.set(Number(hold.NodeId || hold.HoldId || 0), hold);
        }
    }

    const now_ts = nowTs();
    const nodes = [];
    for (let chapter = 11; chapter <= 16; chapter += 1) {
        for (let difficulty = 1; difficulty <= 4; difficulty += 1) {
            const node_id = chapter * 100 + 10 + difficulty;
            const is_passed = passed.has(node_id);
            const hold = holds_by_node.get(node_id);
            const hold_status = Number(hold?.Status ?? 0);
            const hold_end = Number(hold?.EndTime ?? 0);
            const is_holding = hold_status === 1 && hold_end > now_ts;
            const is_holded = hold_status === 2
                || (hold_status === 1 && hold_end <= now_ts && hold_end > 0);
            nodes.push({
                NodeModelID: node_id,
                IsInTeam: false,
                IsFight: false,
                HoldRewardIsCanDraw: false,
                IsCanDrawFirstReward: false,
                TodayIsHolding: is_holding,
                TodayIsHolded: is_holded,
                TodayIsSuccess: is_passed && !is_holding && !is_holded,
                SuccessFightCount: is_passed ? 1 : 0,
                HoldEndTime: hold_end,
                FirstRewardDrawn: first_drawn.has(node_id) ? 1 : 0,
            });
        }
    }
    return nodes;
}

function _handle_teambattle_fight(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "teambattle", _default_teambattle_state);
    if (method === "getinfo") {
        return ok({
            FightInfo: state.FightInfo,
            TeamsInfo: state.TeamsInfo,
            TeambattleFightinfo: _build_teambattle_nodes(state),
            IsAllInviteFlg: Number(state.AllInviteFlag || 0),
            NodeModelID: [],
        });
    }
    if (method === "drawfirstreward") {
        const reward_id = _int_arg(args, 0, 1);
        const drawn = (state.FightInfo.FirstRewardIds ??= []);
        if (!drawn.includes(reward_id)) drawn.push(reward_id);
        save_feature_state(conn, player_id, "teambattle", state);
        const avatar = _safe_grant(
            conn, player_id,
            [{ PlayerAttr: [{ ResourceTypeSub: 1111, Num: 50 }] }],
            ctx,
        );
        return ok({ RewardId: reward_id, FirstRewardIds: drawn }, avatar);
    }
    return null;
}

function _handle_teambattle_hold(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "teambattle", _default_teambattle_state);
    const holds = state.HoldInfo;
    const find_hold = (node_id) => holds.find(
        (hold) => Number(hold.NodeId || hold.HoldId || 0) === node_id,
    );

    if (method === "getholdinfo") {
        const node_id = _int_arg(args, 0, 1111);
        const slot = find_hold(node_id) ?? {
            HoldId: node_id,
            NodeId: node_id,
            HeroId: "",
            HeroModelId: 12010001,
            StartTime: nowTs(),
            EndTime: nowTs() + 3600,
            Status: 1,
            FirstRewardDrawn: 0,
        };
        const hero_mid = Number(slot.HeroModelId || 12010001);
        const hold_end = Number(slot.EndTime || (nowTs() + 3600));
        return ok({
            HoldInfo: {
                HoldId: Number(slot.HoldId || node_id),
                NodeId: node_id,
                NodeModelID: node_id,
                HeroId: slot.HeroId === undefined ? "" : slot.HeroId,
                HeroModelID: hero_mid,
                HeroModelId: hero_mid,
                HoldEndTime: hold_end,
                StartTime: Number(slot.StartTime || nowTs()),
                EndTime: hold_end,
                Status: Number(slot.Status || 1),
            },
        });
    }

    if (method === "herohold") {
        const hold_id = _int_arg(args, 0, 1111);
        const hero_id = _str_arg(args, 1, uuid4());
        let hero_model_id = _int_arg(args, 2, 0);
        if (hero_model_id <= 0 && hero_id.length > 0) {
            const row = conn.execute(
                "SELECT hero_model_id FROM player_heroes WHERE id = ? AND player_id = ?",
                [hero_id, player_id],
            ).fetchone();
            if (row != null) hero_model_id = Number(row.hero_model_id ?? row[0]);
        }
        if (hero_model_id <= 0) hero_model_id = 12010001;

        const now_ts = nowTs();
        const end_ts = now_ts + 3600;
        const slot = find_hold(hold_id);
        const fields = {
            NodeId: hold_id,
            HeroId: hero_id,
            HeroModelId: hero_model_id,
            StartTime: now_ts,
            EndTime: end_ts,
            Status: 1,
        };
        if (slot == null) {
            holds.push({ HoldId: hold_id, ...fields, FirstRewardDrawn: 0 });
        } else {
            Object.assign(slot, fields);
        }
        save_feature_state(conn, player_id, "teambattle", state);
        return ok({
            HoldInfo: {
                HoldId: hold_id,
                NodeId: hold_id,
                NodeModelID: hold_id,
                HeroId: hero_id,
                HeroModelID: hero_model_id,
                HeroModelId: hero_model_id,
                HoldEndTime: end_ts,
                Status: 1,
            },
        });
    }

    if (["drawholdreward", "quickdrawholdreward", "drawfirstreward"].includes(method)) {
        const hold_id = _int_arg(args, 0, 1111);
        const slot = find_hold(hold_id) ?? holds[0];
        if (slot != null) {
            if (method === "drawfirstreward") {
                slot.FirstRewardDrawn = 1;
            } else {
                slot.Status = 2;
            }
        }
        save_feature_state(conn, player_id, "teambattle", state);
        const reward_groups = [{
            PlayerAttr: [
                { ResourceTypeSub: 1112, Num: 10000 },
                { ResourceTypeSub: 1111, Num: 10 },
                { ResourceTypeSub: 1116, Num: 5 },
            ],
        }];
        const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
        return ok({
            HoldId: hold_id,
            HoldInfo: holds,
            BaseGetGameResourceList: reward_groups,
        }, avatar);
    }
    return null;
}

function _make_teambattle_team(player, fixtures, node_id) {
    return [
        { ..._make_team_member(player), NodeModelId: node_id },
        { ..._make_team_member(fixtures[0], 0), FightAdd: 10, NodeModelId: node_id },
        { ..._make_team_member(fixtures[1], 0), FightAdd: 10, NodeModelId: node_id },
    ];
}

function _teambattle_fight_payload(conn, player_id, ctx, fi, node_id, teams) {
    return {
        ...fi,
        ...rpc_economy_shops._round32g_fight_info(conn, player_id, ctx ?? {}, { stage_id: node_id }),
        IsWinFight: 1,
        TeamInfo: teams,
    };
}

function _teambattle_fight_rewards() {
    return [{
        PlayerAttr: [{ ResourceTypeSub: 1112, Num: 6000 }],
        Goods: [{ GoodsModelId: 16050023, ResourceTypeSub: 1605, Num: 10 }],
    }];
}

function _handle_teambattle_info(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "teambattle", _default_teambattle_state);
    const player = _get_player_snapshot(conn, player_id);
    const fixtures = rank_fixtures();

    switch (method) {
        case "getmyteaminfo":
            return ok({ IsInTeam: state.IsInTeam, TeamsInfo: state.TeamsInfo });

        case "creatteams": {
            const node_id = _int_arg(args, 0, 1111);
            state.IsInTeam = 1;
            state.FightInfo.NodeId = node_id;
            state.TeamsInfo = _make_teambattle_team(player, fixtures, node_id);
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ IsInTeam: 1, TeamsInfo: state.TeamsInfo, FightInfo: state.FightInfo });
        }

        case "dismissteam":
        case "exitteam":
            state.IsInTeam = 0;
            state.TeamsInfo = [];
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ IsInTeam: 0, TeamsInfo: [] });

        case "interteam":
            state.IsInTeam = 1;
            if (state.TeamsInfo.length === 0) {
                state.TeamsInfo = [
                    _make_team_member(fixtures[0]),
                    _make_team_member(player, 0),
                ];
            }
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ IsInTeam: 1, TeamsInfo: state.TeamsInfo, FightInfo: state.FightInfo });

        case "kickoutteam": {
            const target_id = _str_arg(args, 0, "");
            state.TeamsInfo = state.TeamsInfo.filter(
                (member) => String(member.PlayerId) !== target_id && String(member.Id) !== target_id,
            );
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ TeamsInfo: state.TeamsInfo });
        }

        case "getfriendsorguildmembers":
            return ok({
                FriendPlayer: fixtures.slice(0, 3),
                GuildPlayer: fixtures.slice(3),
                IsInTeam: state.IsInTeam,
                TeamsInfo: state.TeamsInfo,
            });

        case "invitefriends":
        case "invitefriendsforonekey": {
            const target = _arg(args, 0, "");
            const ids = Array.isArray(target) ? target : python_truthy(target) ? [String(target)] : [];
            for (const id of ids) {
                if (python_truthy(id) && !state.InviteInfo.includes(id)) state.InviteInfo.push(id);
            }
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ InviteInfo: state.InviteInfo, TeamcopyInfo: state.TeamcopyInfo });
        }

        case "inviteall":
            state.AllInviteFlag = 1;
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ AllInviteFlag: 1, InviteInfo: state.InviteInfo });

        case "updateallinviteflag": {
            const flag = _int_arg(args, 0, 1);
            state.AllInviteFlag = flag;
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ AllInviteFlag: flag });
        }

        case "fightformatch": {
            const fi = state.FightInfo;
            const node_id = _int_arg(args, 0, fi.NodeId === undefined ? 1111 : fi.NodeId);
            state.IsInTeam = 1;
            fi.NodeId = node_id;
            if ((state.TeamsInfo ?? []).length < 3) {
                state.TeamsInfo = _make_teambattle_team(player, fixtures, node_id);
            } else {
                for (const member of state.TeamsInfo) member.NodeModelId = node_id;
            }
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({
                FightInfo: _teambattle_fight_payload(conn, player_id, ctx, fi, node_id, state.TeamsInfo),
                TeamsInfo: state.TeamsInfo,
                BaseGetGameResourceList: _teambattle_fight_rewards(),
            });
        }

        case "fight": {
            const fi = state.FightInfo;
            if (fi.FightCount > 0) fi.FightCount -= 1;
            const node_id = fi.NodeId === undefined ? 1111 : fi.NodeId;
            if (!fi.PassNodeIds.includes(node_id)) fi.PassNodeIds.push(node_id);
            const teams_snapshot = (state.TeamsInfo ?? []).map((member) => ({
                ...member,
                NodeModelId: member.NodeModelId || node_id,
            }));
            state.IsInTeam = 0;
            state.TeamsInfo = [];
            save_feature_state(conn, player_id, "teambattle", state);
            const reward_groups = _teambattle_fight_rewards();
            const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
            return ok({
                FightInfo: _teambattle_fight_payload(conn, player_id, ctx, fi, node_id, teams_snapshot),
                FriendPlayer: fixtures.slice(0, 3),
                GuildPlayer: fixtures.slice(3),
                TeamsInfo: teams_snapshot,
                BaseGetGameResourceList: reward_groups,
                IsWin: 1,
            }, avatar);
        }

        default:
            return null;
    }
}

function python_truthy(value) {
    if (Array.isArray(value)) return value.length > 0;
    if (value !== null && typeof value === "object") return Object.keys(value).length > 0;
    return Boolean(value);
}

const _TEAMBATTLE_SHOP_CATALOG = [
    [4, 50],
    [5, 200],
    [6, 800],
].flatMap(([level, price], tier) => Array.from({ length: 6 }, (_, index) => {
    const slot = index + 1;
    return {
        Id: tier * 6 + slot,
        ModelId: 20000000 + slot * 1000 + level,
        ResourceTypeSub: 2000,
        Price: price,
    };
}));

function _teambattle_shop_info(counts) {
    return _TEAMBATTLE_SHOP_CATALOG.map(({ Id }) => ({
        ShopId: Id,
        Id,
        Num: counts.get(Id) ?? 0,
    }));
}

function _handle_teambattle_shop(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "teambattle", _default_teambattle_state);
    const counts = new Map();
    for (const item of state.ShopInfo ?? []) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
            const id = item.ShopId === undefined ? item.Id ?? 0 : item.ShopId;
            counts.set(Number(id), Number(item.Num ?? 0));
        }
    }

    if (method === "shopinfo") {
        return ok({ BuyShopInfo: _teambattle_shop_info(counts) });
    }

    if (method === "buyshop") {
        const shop_id = _int_arg(args, 0, 1);
        const count = Math.min(999, Math.max(1, _int_arg(args, 1, 1)));
        const chosen = _TEAMBATTLE_SHOP_CATALOG.find((item) => item.Id === shop_id);
        if (!chosen) return err("Vật phẩm không tồn tại");

        const total_cost = chosen.Price * count;
        const owned_row = conn.execute(
            "SELECT COALESCE(SUM(num), 0) AS owned FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = 16050023",
            [player_id],
        ).fetchone();
        const owned = Number(owned_row?.owned ?? owned_row?.[0] ?? 0);
        if (owned < total_cost && !temp_unlimited_config.is_unlimited()) {
            return err("Không đủ Huy Chương PB Đội");
        }

        const avatar = {};
        const upsert = ctx?.upsert_player_goods;
        if (typeof upsert === "function" && owned > 0) {
            const deduct = temp_unlimited_config.is_unlimited() ? Math.min(owned, total_cost) : total_cost;
            const updated_props = upsert(conn, player_id, "props", 16050023, -deduct);
            avatar.GoodsInfo = { "16050023": updated_props };
        }

        const gems_state = load_feature_state(conn, player_id, "gems", () => ({ GemInfo: [] }));
        if (!Array.isArray(gems_state.GemInfo)) gems_state.GemInfo = [];
        const gem_list = gems_state.GemInfo;
        const new_gems = [];
        for (let index = 0; index < count; index += 1) {
            const gem = { Id: uuid4(), ModelId: chosen.ModelId };
            gem_list.push(gem);
            new_gems.push(gem);
        }
        save_feature_state(conn, player_id, "gems", gems_state);

        counts.set(shop_id, (counts.get(shop_id) ?? 0) + count);
        state.ShopInfo = _TEAMBATTLE_SHOP_CATALOG.map((item) => ({
            ShopId: item.Id,
            GoodsModelId: item.ModelId,
            ResourceTypeSub: item.ResourceTypeSub,
            Price: item.Price,
            Num: counts.get(item.Id) ?? 0,
            MaxNum: 0,
        }));
        save_feature_state(conn, player_id, "teambattle", state);

        avatar.GemInfo = gem_list;
        return ok({
            BaseGetGameResourceList: [{ Gem: new_gems }],
            BuyShopInfo: _teambattle_shop_info(counts),
        }, avatar);
    }
    return null;
}

function _handle_teamcopy(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "teambattle", _default_teambattle_state);
    const player = _get_player_snapshot(conn, player_id);
    const fixtures = rank_fixtures();

    switch (method) {
        case "getteamcopyinfo":
            return ok({
                FightInfo: state.FightInfo,
                TeamcopyInfo: state.TeamcopyInfo,
                TeamsInfo: state.TeamsInfo,
            });

        case "getteamsinfo": {
            const sid = mp.getPlayerServerId(conn, player_id);
            const sharedTeams = mp.loadSharedTeams(conn, sid);
            const activeMembers = [];
            for (const room of sharedTeams.rooms || []) {
                if (Array.isArray(room.Members) && room.Members.length > 0) {
                    activeMembers.push(room.Members[0]);
                }
            }
            const teams = activeMembers.length > 0
                ? activeMembers
                : (state.TeamsInfo.length > 0 ? state.TeamsInfo : [_make_team_member(fixtures[0])]);
            return ok({ TeamsInfo: teams, Teams: teams });
        }

        case "getinviteinfo":
            return ok({ InviteInfo: state.InviteInfo, TeamcopyInfo: state.TeamcopyInfo });

        case "creatteams": {
            const sid = mp.getPlayerServerId(conn, player_id);
            const sharedTeams = mp.loadSharedTeams(conn, sid);
            const copy_id = _int_arg(args, 0, 1);
            const leader = _make_team_member(player);
            state.IsInTeam = 1;
            state.FightInfo.NodeId = copy_id;
            state.TeamsInfo = [leader];
            sharedTeams.rooms = (sharedTeams.rooms || []).filter((r) => String(r.LeaderId) !== String(player_id));
            sharedTeams.rooms.unshift({
                RoomId: uuid4(),
                LeaderId: String(player_id),
                NodeId: copy_id,
                Members: [leader],
                CreatedAt: nowTs(),
            });
            sharedTeams.rooms = sharedTeams.rooms.slice(0, 20);
            mp.saveSharedTeams(conn, sid, sharedTeams);
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ TeamsInfo: state.TeamsInfo, TeamcopyInfo: state.TeamcopyInfo });
        }

        case "interteam": {
            const sid = mp.getPlayerServerId(conn, player_id);
            const sharedTeams = mp.loadSharedTeams(conn, sid);
            const target_leader = _str_arg(args, 0, "");
            const room = (sharedTeams.rooms || []).find(
                (r) => String(r.LeaderId) === target_leader || String(r.RoomId) === target_leader
            ) || (sharedTeams.rooms || [])[0];
            state.IsInTeam = 1;
            if (room) {
                if (!room.Members.some((m) => String(m.PlayerId) === String(player_id))) {
                    room.Members.push(_make_team_member(player, 0));
                }
                state.TeamsInfo = [...room.Members];
                mp.saveSharedTeams(conn, sid, sharedTeams);
            } else if (state.TeamsInfo.length === 0) {
                state.TeamsInfo = [_make_team_member(fixtures[0]), _make_team_member(player, 0)];
            }
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ InviteInfo: state.InviteInfo, TeamcopyInfo: state.TeamcopyInfo, TeamsInfo: state.TeamsInfo });
        }

        case "fightformatch":
            state.IsInTeam = 1;
            if (state.TeamsInfo.length === 0) {
                state.TeamsInfo = [_make_team_member(player), _make_team_member(fixtures[0], 0)];
            }
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({ FightInfo: state.FightInfo, TeamsInfo: state.TeamsInfo });

        case "receivehistoryreward": {
            state.TeamcopyInfo.HistoryRewardDrawn = 1;
            save_feature_state(conn, player_id, "teambattle", state);
            const avatar = _safe_grant(
                conn, player_id,
                [{ PlayerAttr: [{ ResourceTypeSub: 1111, Num: 30 }] }],
                ctx,
            );
            return ok({ TeamcopyInfo: state.TeamcopyInfo, HistoryRewardDrawn: 1 }, avatar);
        }

        default:
            return null;
    }
}

const _HANDLED_KEYS = new Set([
    "auction.getauctioninfo",
    "auction.getinauction",
    "auction.auction",
    "auction.exitauction",
    "friend.playersearch",
    "friendmessage.sendfriendsta",
    "friendmessage.receivefriendsta",
    "gddhshop.wrestleraceshopbuy",
    "guild.alterautoapply",
    "guild.alterfaplimit",
    "guild.createguild",
    "guild.getapplylist",
    "guild.getguildbuildlog",
    "guild.getguildshare",
    "guild.guildbuild",
    "guild.guildcancelapply",
    "guild.guildcontribute",
    "guild.manageapply",
    "guild.updatedeclaration",
    "guild.updatenotice",
    "guildbossinfo.getguildboss",
    "guildbossinfo.getfightinfo",
    "guildbossinfo.fight",
    "guildbossinfo.inspire",
    "guildbossinfo.resetfightcount",
    "guildbossinfo.getranklist",
    "guildreward.drawgiftbags",
    "pvpinter.getpvpinterinfo",
    "pvpinter.buyfightcount",
    "pvpinter.fightformatch",
    "pvpinter.fightforuping",
    "pvpinter.getpvpinterfightlog",
    "pvpintershopinfo.shopinfo",
    "pvpintershopinfo.buyshop",
    "pvpintertop.open",
    "pvpintertop.getowninfo",
    "pvpintertop.bet",
    "pvpintertop.betreward",
    "pvpintertop.getbattlecontent",
    "pvpintertop.getbattlereport",
    "pvpintertop.getownbattlereport",
    "pvpintertopworshipinfo.worship",
    "randomredbag.getrandomredbaginfo",
    "randomredbag.receiverandomredbag",
    "redbag.getredbag",
    "redbag.sendredbag",
    "redbag.receiveredbag",
    "teambattlefightinfo.getinfo",
    "teambattlefightinfo.drawfirstreward",
    "teambattleholdinfo.getholdinfo",
    "teambattleholdinfo.herohold",
    "teambattleholdinfo.drawholdreward",
    "teambattleholdinfo.quickdrawholdreward",
    "teambattleholdinfo.drawfirstreward",
    "teambattleinfo.getmyteaminfo",
    "teambattleinfo.creatteams",
    "teambattleinfo.dismissteam",
    "teambattleinfo.exitteam",
    "teambattleinfo.interteam",
    "teambattleinfo.kickoutteam",
    "teambattleinfo.getfriendsorguildmembers",
    "teambattleinfo.invitefriends",
    "teambattleinfo.invitefriendsforonekey",
    "teambattleinfo.inviteall",
    "teambattleinfo.updateallinviteflag",
    "teambattleinfo.fightformatch",
    "teambattleinfo.fight",
    "teambattleshopinfo.shopinfo",
    "teambattleshopinfo.buyshop",
    "teamcopyinfo.getteamcopyinfo",
    "teamcopyinfo.getteamsinfo",
    "teamcopyinfo.getinviteinfo",
    "teamcopyinfo.creatteams",
    "teamcopyinfo.interteam",
    "teamcopyinfo.fightformatch",
    "teamcopyinfo.receivehistoryreward",
]);

const _MODULE_HANDLERS = {
    auction: _handle_auction,
    friendmessage: _handle_friend_message,
    gddhshop: _handle_gddh_shop,
    guild: _handle_guild,
    guildbossinfo: _handle_guild_boss,
    guildreward: _handle_guild_reward,
    pvpinter: _handle_pvp_inter,
    pvpintershopinfo: _handle_pvp_inter_shop,
    pvpintertop: _handle_pvp_inter_top,
    pvpintertopworshipinfo: _handle_pvp_top_worship,
    randomredbag: _handle_random_redbag,
    redbag: _handle_redbag,
    teambattlefightinfo: _handle_teambattle_fight,
    teambattleholdinfo: _handle_teambattle_hold,
    teambattleinfo: _handle_teambattle_info,
    teambattleshopinfo: _handle_teambattle_shop,
    teamcopyinfo: _handle_teamcopy,
};

export function handle_guild_pvp_team_rpc(conn, player_id, key, data, ctx) {
    const norm_key = (key || "").trim().toLowerCase();
    if (!_HANDLED_KEYS.has(norm_key)) return null;

    const args = Array.isArray(data) ? data.slice() : [];
    const [module, method] = norm_key.split(".");
    if (module === "friend" && method === "playersearch") {
        return _handle_friend_search(conn, player_id, args);
    }
    const handler = _MODULE_HANDLERS[module];
    if (!handler) return err("Unsupported RPC");
    return handler(conn, player_id, method, args, ctx);
}
