import * as part1 from "./rpc_guild_pvp_team_part1.js";
import { nowTs, uuid4 } from "./runtime_env.js";
import { nextNumericEntityId } from "./seq_id.js";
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
            Id: nextNumericEntityId("88"),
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
        const hero_id = _str_arg(args, 1, nextNumericEntityId("1"));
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
            return ok(
                state.TeamsInfo.length > 0 && state.FightInfo
                    ? { IsInTeam: state.IsInTeam, TeamsInfo: state.TeamsInfo, FightInfo: state.FightInfo }
                    : { IsInTeam: state.IsInTeam, TeamsInfo: state.TeamsInfo }
            );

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
            const gem = { Id: nextNumericEntityId("5"), ModelId: chosen.ModelId };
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
                RoomId: nextNumericEntityId("89"),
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

const _TEAMHUNT_PET_IDS = [24010601, 24010602, 24010603, 24010604, 24010605, 24010606, 24010607, 24010501];

const _GUILDFB_SHOP_ITEMS = [
    { Id: 1, GoodsModelId: 15053101, ResourceTypeSub: 1505, Num: 0, MaxNum: 10, Price: 10, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 2, GoodsModelId: 15053102, ResourceTypeSub: 1505, Num: 0, MaxNum: 10, Price: 10, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 3, GoodsModelId: 15053201, ResourceTypeSub: 1505, Num: 0, MaxNum: 10, Price: 10, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 4, GoodsModelId: 15053202, ResourceTypeSub: 1505, Num: 0, MaxNum: 10, Price: 10, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 5, GoodsModelId: 15053301, ResourceTypeSub: 1505, Num: 0, MaxNum: 10, Price: 10, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 6, GoodsModelId: 15053302, ResourceTypeSub: 1505, Num: 0, MaxNum: 10, Price: 10, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 7, GoodsModelId: 15054101, ResourceTypeSub: 1505, Num: 0, MaxNum: 30, Price: 20, NeedGuildLv: 3, UseModelId: 16050095 },
    { Id: 8, GoodsModelId: 15054102, ResourceTypeSub: 1505, Num: 0, MaxNum: 30, Price: 20, NeedGuildLv: 3, UseModelId: 16050095 },
    { Id: 9, GoodsModelId: 15054201, ResourceTypeSub: 1505, Num: 0, MaxNum: 30, Price: 20, NeedGuildLv: 3, UseModelId: 16050095 },
    { Id: 10, GoodsModelId: 15054202, ResourceTypeSub: 1505, Num: 0, MaxNum: 30, Price: 20, NeedGuildLv: 3, UseModelId: 16050095 },
    { Id: 11, GoodsModelId: 15054301, ResourceTypeSub: 1505, Num: 0, MaxNum: 30, Price: 20, NeedGuildLv: 3, UseModelId: 16050095 },
    { Id: 12, GoodsModelId: 15054302, ResourceTypeSub: 1505, Num: 0, MaxNum: 30, Price: 20, NeedGuildLv: 3, UseModelId: 16050095 },
    { Id: 13, GoodsModelId: 16050001, ResourceTypeSub: 1605, Num: 0, MaxNum: 20, Price: 10, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 14, GoodsModelId: 16050002, ResourceTypeSub: 1605, Num: 0, MaxNum: 10, Price: 15, NeedGuildLv: 1, UseModelId: 16050095 },
    { Id: 15, GoodsModelId: 15070601, ResourceTypeSub: 1507, Num: 0, MaxNum: 5, Price: 30, NeedGuildLv: 1, UseModelId: 16050095 },
];

function _ensure_guild_fb_shared(guild) {
    if (!guild.GuildFb || typeof guild.GuildFb !== "object") {
        guild.GuildFb = {
            ChapterId: 1,
            Score: 0,
            NodeList: [
                { NodeId: 101, HpPercent: 100, IsPass: 0 },
                { NodeId: 102, HpPercent: 100, IsPass: 0 },
                { NodeId: 103, HpPercent: 100, IsPass: 0 },
            ],
            DamageByPlayer: {},
        };
    }
    const gfb = guild.GuildFb;
    if (!Array.isArray(gfb.NodeList) || gfb.NodeList.length === 0) {
        const ch = Math.max(1, Number(gfb.ChapterId || 1));
        gfb.NodeList = [1, 2, 3].map((i) => ({ NodeId: ch * 100 + i, HpPercent: 100, IsPass: 0 }));
    }
    const nodeInfoMap = {};
    let totalPct = 0;
    for (const n of gfb.NodeList) {
        const hp = Math.max(0, Math.min(100, Number(n.HpPercent ?? 100)));
        nodeInfoMap[String(n.NodeId)] = { HeroHpDic: {}, percent: hp / 100 };
        totalPct += (100 - hp);
    }
    gfb.NodeInfo = nodeInfoMap;
    gfb.percent = Number((totalPct / Math.max(1, gfb.NodeList.length * 100)).toFixed(4));
    return gfb;
}

function _handle_guild_fb_shared(conn, player_id, method, args, ctx) {
    const sid = mp.getPlayerServerId(conn, player_id);
    const { reg, guild: myGuild } = mp.getPlayerGuild(conn, player_id, sid);
    const activeGuild = myGuild || Object.values(reg.guilds || {})[0] || null;
    const sharedFb = activeGuild
        ? _ensure_guild_fb_shared(activeGuild)
        : {
            ChapterId: 1,
            Score: 0,
            NodeList: [
                { NodeId: 101, HpPercent: 100, IsPass: 0 },
                { NodeId: 102, HpPercent: 100, IsPass: 0 },
                { NodeId: 103, HpPercent: 100, IsPass: 0 },
            ],
            NodeInfo: { "101": { HeroHpDic: {}, percent: 1 }, "102": { HeroHpDic: {}, percent: 1 }, "103": { HeroHpDic: {}, percent: 1 } },
            percent: 0,
            DamageByPlayer: {},
        };

    const st = load_feature_state(conn, player_id, "v600_guildfb", () => ({
        GuildFbInfo: {
            FightCount: 5,
            DailyFightCount: 5,
            BuyCount: 0,
            DailyBuyCount: 0,
            Score: 0,
            FirstReward: [],
            ChapterReward: [],
        },
        UsePointsList: [],
    }));
    const info = st.GuildFbInfo || (st.GuildFbInfo = { FightCount: 5, DailyFightCount: 5, BuyCount: 0, DailyBuyCount: 0, Score: 0, FirstReward: [], ChapterReward: [] });
    info.DailyFightCount = Number(info.FightCount ?? info.DailyFightCount ?? 5);
    info.FightCount = info.DailyFightCount;
    info.DailyBuyCount = Number(info.BuyCount ?? info.DailyBuyCount ?? 0);
    info.BuyCount = info.DailyBuyCount;

    if (method === "getinfo") {
        return ok({ GlobalGuildFbInfo: sharedFb, GuildFbInfo: info });
    }

    if (method === "buycount") {
        const times = Math.max(1, Math.min(100, _int_arg(args, 0, 1)));
        const curBought = Number(info.BuyCount || 0);
        const firstPriceCount = curBought === 0 ? 1 : 0;
        const totalDiamond = firstPriceCount * 100 + (times - firstPriceCount) * 200;
        const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", totalDiamond);
        if (!okSpend) return err(`Không đủ ${totalDiamond} Kim Cương để mua lượt Phó Bản Công Hội`);
        info.FightCount = Number(info.FightCount || 0) + times;
        info.DailyFightCount = info.FightCount;
        info.BuyCount = curBought + times;
        info.DailyBuyCount = info.BuyCount;
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({ GuildFbInfo: info }, spendAv);
    }

    if (method === "fight") {
        const nodeId = _int_arg(args, 1, _int_arg(args, 0, sharedFb.NodeList[0]?.NodeId || 101));
        if (!temp_unlimited_config.is_unlimited() && Number(info.FightCount || 0) <= 0) {
            return err("Đã hết lượt khiêu chiến Phó Bản Công Hội hôm nay");
        }
        info.FightCount = Math.max(0, Number(info.FightCount || 5) - 1);
        info.DailyFightCount = info.FightCount;
        const dmg = 25000;
        info.Score = Number(info.Score || 0) + 100;
        sharedFb.Score = Number(sharedFb.Score || 0) + 100;
        if (!sharedFb.DamageByPlayer || typeof sharedFb.DamageByPlayer !== "object") sharedFb.DamageByPlayer = {};
        sharedFb.DamageByPlayer[String(player_id)] = Number(sharedFb.DamageByPlayer[String(player_id)] || 0) + dmg;

        const node = sharedFb.NodeList.find((n) => Number(n.NodeId) === nodeId) || sharedFb.NodeList[0];
        if (node) {
            node.HpPercent = Math.max(0, Number(node.HpPercent ?? 100) - 50);
            if (node.HpPercent === 0) node.IsPass = 1;
        }
        if (sharedFb.NodeList.every((n) => Number(n.IsPass || 0) === 1)) {
            sharedFb.ChapterId = Number(sharedFb.ChapterId || 1) + 1;
            const nextCh = sharedFb.ChapterId;
            sharedFb.NodeList = [1, 2, 3].map((i) => ({ NodeId: nextCh * 100 + i, HpPercent: 100, IsPass: 0 }));
        }
        if (activeGuild) {
            _ensure_guild_fb_shared(activeGuild);
            mp.saveGuildRegistry(conn, sid, reg);
        }
        const reward = [
            { PlayerAttr: [{ ResourceTypeSub: 1112, Num: 30000 }] },
            { Goods: [{ ResourceTypeSub: 1605, GoodsModelId: 16050095, ModelId: 16050095, Num: 20, Count: 20 }] },
        ];
        const av = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({
            IsSuccess: "True",
            Damage: dmg,
            Score: info.Score,
            GuildFbInfo: info,
            GlobalGuildFbInfo: sharedFb,
            BaseGetGameResourceList: reward,
        }, av);
    }

    if (method === "reward") {
        const nodeId = _int_arg(args, 0, 101);
        const rewardType = _int_arg(args, 1, 1);
        const listKey = rewardType === 1 ? "FirstReward" : "ChapterReward";
        if (!Array.isArray(info[listKey])) info[listKey] = [];
        if (info[listKey].includes(nodeId)) return err("Phần thưởng này đã được nhận");
        info[listKey].push(nodeId);
        const reward = [
            { PlayerAttr: [{ ResourceTypeSub: 1111, Num: 50 }, { ResourceTypeSub: 1112, Num: 40000 }] },
            { Goods: [{ ResourceTypeSub: 1605, GoodsModelId: 16050095, ModelId: 16050095, Num: 30, Count: 30 }] },
        ];
        const av = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({ GuildFbInfo: info, BaseGetGameResourceList: reward }, av);
    }

    if (method === "getpointsrewardinfo") {
        return ok({ UsePointsList: st.UsePointsList || [], RewardList: [] });
    }

    if (method === "lotterypointsreward") {
        const score = Math.max(10, _int_arg(args, 0, 100));
        if (!Array.isArray(st.UsePointsList)) st.UsePointsList = [];
        st.UsePointsList.push(score);
        const reward = [
            { PlayerAttr: [{ ResourceTypeSub: 1112, Num: 25000 }] },
            { Goods: [{ ResourceTypeSub: 1605, GoodsModelId: 16050001, ModelId: 16050001, Num: 8, Count: 8 }] },
        ];
        const av = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({ UsePointsList: st.UsePointsList, RewardIndex: 1, BaseGetGameResourceList: reward }, av);
    }

    return null;
}

function _handle_guild_fb_shop_shared(conn, player_id, method, args, ctx) {
    const st = load_feature_state(conn, player_id, "v600_guildfb_shop", () => ({
        GuildFbShopInfo: _GUILDFB_SHOP_ITEMS.map((it) => ({ ...it })),
    }));
    if (!Array.isArray(st.GuildFbShopInfo) || st.GuildFbShopInfo.length < _GUILDFB_SHOP_ITEMS.length) {
        const oldById = new Map((st.GuildFbShopInfo || []).map((x) => [Number(x.Id), x]));
        st.GuildFbShopInfo = _GUILDFB_SHOP_ITEMS.map((it) => ({
            ...it,
            Num: Number(oldById.get(it.Id)?.Num || 0),
        }));
    }
    if (method === "getguildfbshopbuylist") {
        return ok({ GuildFbShopInfo: st.GuildFbShopInfo });
    }
    if (method === "guildfbshopbuy") {
        const id = _int_arg(args, 0, 1);
        const count = Math.max(1, Math.min(99, _int_arg(args, 1, 1)));
        const item = st.GuildFbShopInfo.find((i) => Number(i.Id) === id) || st.GuildFbShopInfo[0];
        if (!item) return err("Vật phẩm không tồn tại");
        if (item.MaxNum > 0 && Number(item.Num || 0) + count > item.MaxNum) {
            return err("Đã đạt giới hạn mua hôm nay");
        }
        const costTotal = Math.max(1, Number(item.Price || 10)) * count;
        const avatarOut = {};
        if (!temp_unlimited_config.is_unlimited()) {
            const gRow = conn.execute(
                "SELECT num FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
                [player_id, item.UseModelId || 16050095],
            ).fetchone();
            const ownMedal = Number(gRow?.num ?? gRow?.[0] ?? 0);
            if (ownMedal < costTotal) {
                return err("Không đủ Huy Chương Phó Bản Công Hội");
            }
            if (typeof ctx?.upsert_player_goods === "function") {
                const usedModelId = item.UseModelId || 16050095;
                const gArr = ctx.upsert_player_goods(conn, player_id, "props", usedModelId, -costTotal);
                if (Array.isArray(gArr) && gArr.length) avatarOut.GoodsInfo = { [String(usedModelId)]: gArr };
            }
        }
        item.Num = Number(item.Num || 0) + count;
        const reward = [{ Goods: [{ ResourceTypeSub: item.ResourceTypeSub || 1605, GoodsModelId: item.GoodsModelId, ModelId: item.GoodsModelId, Num: count, Count: count }] }];
        const grantAv = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb_shop", st);
        return ok({ BaseGetGameResourceList: reward, GuildFbShopInfo: st.GuildFbShopInfo }, { ...avatarOut, ...grantAv });
    }
    return null;
}

function _handle_guild_fb_rank_shared(conn, player_id, method) {
    if (method !== "getguildfbfullranklist") return null;
    const sid = mp.getPlayerServerId(conn, player_id);
    const reg = mp.loadGuildRegistry(conn, sid);
    const serverName = mp.getServerName(sid);
    const rows = Object.values(reg.guilds || {}).map((g) => {
        const gfb = _ensure_guild_fb_shared(g);
        return {
            GuildId: String(g.Id || g.GuildId || ""),
            GuildName: String(g.Name || "Công Hội"),
            GuildLv: Math.max(1, Number(g.Lv || 1)),
            Zone: serverName,
            ServerName: serverName,
            Score: Number(gfb.Score || 0),
            ChapterId: Math.max(1, Number(gfb.ChapterId || 1)),
        };
    });
    const fallbackGuilds = [
        { GuildId: "guild-bot-2", GuildName: "Tây Quốc Yêu Tộc", GuildLv: 5, Zone: serverName, ServerName: serverName, Score: 4200, ChapterId: 3 },
        { GuildId: "guild-bot-3", GuildName: "Bách Quỷ Dạ Hành", GuildLv: 4, Zone: serverName, ServerName: serverName, Score: 3100, ChapterId: 2 },
        { GuildId: "guild-bot-4", GuildName: "Thất Nhân Bang", GuildLv: 3, Zone: serverName, ServerName: serverName, Score: 1800, ChapterId: 1 },
    ];
    for (const fg of fallbackGuilds) {
        if (rows.length >= 5) break;
        if (!rows.some((r) => r.GuildId === fg.GuildId)) rows.push(fg);
    }
    rows.sort((a, b) => b.Score - a.Score || b.ChapterId - a.ChapterId || b.GuildLv - a.GuildLv);
    const ranked = rows.map((r, idx) => ({ Rank: idx + 1, ...r }));
    return ok({ GuildFbFullRank: ranked, Rank: ranked });
}

function _build_warfare_roster(conn, sid, myGuild) {
    const reg = mp.loadGuildRegistry(conn, sid);
    const serverName = mp.getServerName(sid);
    const guilds = Object.values(reg.guilds || {}).map((g) => {
        const totalFap = (Array.isArray(g.Members) ? g.Members : []).reduce((acc, m) => acc + Number(m.FAP || 0), 0);
        return {
            GuildId: String(g.Id || g.GuildId || ""),
            GuildName: String(g.Name || "Công Hội"),
            Name: String(g.Name || "Công Hội"),
            GuildLv: Math.max(1, Number(g.Lv || 1)),
            LeaderName: String(g.LeaderName || "Bang Chủ"),
            Zone: serverName,
            ServerName: serverName,
            FAP: Math.max(50000, totalFap || Number(g.FAP || 100000)),
            Score: Math.max(1000, Number(g.GuildFundTotal || g.Fund || 1000)),
        };
    });
    const bots = [
        { GuildId: "guild-bot-2", GuildName: "Tây Quốc Yêu Tộc", Name: "Tây Quốc Yêu Tộc", GuildLv: 5, LeaderName: "Sesshomaru", Zone: serverName, ServerName: serverName, FAP: 180000, Score: 2800 },
        { GuildId: "guild-bot-3", GuildName: "Bách Quỷ Dạ Hành", Name: "Bách Quỷ Dạ Hành", GuildLv: 4, LeaderName: "Naraku", Zone: serverName, ServerName: serverName, FAP: 140000, Score: 2100 },
        { GuildId: "guild-bot-4", GuildName: "Thất Nhân Bang", Name: "Thất Nhân Bang", GuildLv: 3, LeaderName: "Bankotsu", Zone: serverName, ServerName: serverName, FAP: 110000, Score: 1500 },
    ];
    for (const b of bots) {
        if (guilds.length >= 4) break;
        if (!guilds.some((g) => g.GuildId === b.GuildId)) guilds.push(b);
    }
    guilds.sort((a, b) => b.Score - a.Score || b.FAP - a.FAP);
    const myGuildId = myGuild ? String(myGuild.Id) : guilds[0].GuildId;
    return { guilds, myGuildId, myGuildName: myGuild ? String(myGuild.Name) : guilds[0].GuildName };
}

function _handle_guild_warfare_shared(conn, player_id, moduleName, method, args) {
    const sid = mp.getPlayerServerId(conn, player_id);
    const { guild: myGuild } = mp.getPlayerGuild(conn, player_id, sid);
    const { guilds, myGuildId, myGuildName } = _build_warfare_roster(conn, sid, myGuild);
    const shared = mp.loadSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", () => ({
        TeamsByGuild: {},
        InspiresByGuild: {},
        BetCounts: {},
    }));
    if (!shared.TeamsByGuild || typeof shared.TeamsByGuild !== "object") shared.TeamsByGuild = {};
    if (!shared.InspiresByGuild || typeof shared.InspiresByGuild !== "object") shared.InspiresByGuild = {};
    if (!shared.BetCounts || typeof shared.BetCounts !== "object") shared.BetCounts = {};

    const getGuildTeam = (gid) => {
        if (!Array.isArray(shared.TeamsByGuild[gid])) {
            shared.TeamsByGuild[gid] = [
                { ArmyType: 1, Members: [String(player_id)] },
                { ArmyType: 2, Members: [] },
                { ArmyType: 3, Members: [] },
            ];
        }
        return shared.TeamsByGuild[gid];
    };
    const getGuildInspire = (gid) => {
        if (!Array.isArray(shared.InspiresByGuild[gid])) {
            shared.InspiresByGuild[gid] = [
                { ArmyType: 1, Lv: 0, BuffR: 0 },
                { ArmyType: 2, Lv: 0, BuffR: 0 },
                { ArmyType: 3, Lv: 0, BuffR: 0 },
            ];
        }
        return shared.InspiresByGuild[gid];
    };

    const pState = load_feature_state(conn, player_id, "v600_guildpvp", () => ({
        TotalMoney: 0,
        BattleBetInfo: [],
    }));
    if (!Array.isArray(pState.BattleBetInfo)) pState.BattleBetInfo = [];

    const oppGuild = guilds.find((g) => g.GuildId !== myGuildId) || guilds[1] || guilds[0];
    const key = `${moduleName}.${method}`;

    if (key === "globalguildwarfarerank.gettotalinfo") {
        const round = _int_arg(args, 0, 1);
        const resultMap = {};
        guilds.forEach((g, idx) => { resultMap[g.GuildId] = idx % 2 === 0; });
        return ok({
            Round: round,
            IsBet: pState.BattleBetInfo.length > 0,
            GuildInBattle: true,
            TotalGuildInfo: guilds,
            Result: resultMap,
            Matches: [{
                BattleId: `gw-s${sid}-r${round}`,
                GuildId1: myGuildId,
                GuildName1: myGuildName,
                GuildId2: oppGuild.GuildId,
                GuildName2: oppGuild.GuildName,
                WinGuildId: myGuildId,
            }],
        });
    }
    if (key === "globalguildwarfarerank.getbattleinfo") {
        return ok({
            BattleId: `gw-s${sid}-1`,
            GuildId1: myGuildId,
            GuildName1: myGuildName,
            GuildId2: oppGuild.GuildId,
            GuildName2: oppGuild.GuildName,
            WinGuildId: myGuildId,
        });
    }
    if (key === "globalguildwarfarerank.getteaminfo") {
        return ok({ TeamList: getGuildTeam(myGuildId) });
    }
    if (key === "globalguildwarfarerank.getguildbattlerank") {
        return ok({ Rank: guilds.map((g, idx) => ({ Rank: idx + 1, ...g })) });
    }
    if (key === "globalguildwarfareteam.getguildbattleteam") {
        const targetGid = _str_arg(args, 0, myGuildId) || myGuildId;
        return ok({ GuildId: targetGid, TeamList: getGuildTeam(targetGid) });
    }
    if (key === "globalguildwarfareteam.alterguildbattleteam") {
        const targetGid = _str_arg(args, 0, myGuildId) || myGuildId;
        let teamInfo = _arg(args, 1, null);
        if (typeof teamInfo === "string") {
            try { teamInfo = JSON.parse(teamInfo); } catch { teamInfo = null; }
        }
        if (Array.isArray(teamInfo)) {
            shared.TeamsByGuild[targetGid] = teamInfo;
            mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);
        }
        return ok({ GuildId: targetGid, TeamList: getGuildTeam(targetGid) });
    }
    if (key === "guildwarfarebet.getbetinfo") {
        return ok({ TotalMoney: Number(pState.TotalMoney || 0), BattleBetInfo: pState.BattleBetInfo });
    }
    if (key === "guildwarfarebet.bet") {
        const round = _int_arg(args, 0, 1);
        const guildId = _str_arg(args, 1, myGuildId) || myGuildId;
        const betMoney = 10000;
        const [okSpend, spendAv] = spend_currency(conn, player_id, "gold", betMoney);
        if (!okSpend) return err("Không đủ Vàng để đặt cược Bang Chiến");
        pState.TotalMoney = Number(pState.TotalMoney || 0) + betMoney;
        pState.BattleBetInfo.push({ Round: round, GuildId: guildId, Money: betMoney, Time: nowTs() });
        shared.BetCounts[guildId] = Number(shared.BetCounts[guildId] || 0) + 1;
        save_feature_state(conn, player_id, "v600_guildpvp", pState);
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);
        return ok({ TotalMoney: pState.TotalMoney, BattleBetInfo: pState.BattleBetInfo }, spendAv);
    }
    if (key === "guildwarfarebet.getbetnuminfo") {
        const g1 = _str_arg(args, 0, myGuildId);
        const g2 = _str_arg(args, 1, oppGuild.GuildId);
        return ok({
            GuildId1Num: Math.max(1, Number(shared.BetCounts[g1] || 0) + 5),
            GuildId2Num: Math.max(1, Number(shared.BetCounts[g2] || 0) + 3),
        });
    }
    if (key === "guildwarfareinspireinfo.getguildbattleinspireinfo") {
        return ok({ InspireList: getGuildInspire(myGuildId) });
    }
    if (key === "guildwarfareinspireinfo.guildbattleinspire") {
        const armyType = Math.max(1, Math.min(3, _int_arg(args, 0, 1)));
        const list = getGuildInspire(myGuildId);
        const row = list.find((r) => Number(r.ArmyType) === armyType);
        if (!row) return err("Đội hình cổ vũ không hợp lệ");
        if (Number(row.Lv || 0) >= 10) return err("Đã đạt cấp cổ vũ tối đa");
        const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", 50);
        if (!okSpend) return err("Không đủ 50 Kim Cương để cổ vũ Bang Chiến");
        row.Lv = Math.min(10, Number(row.Lv || 0) + 1);
        row.BuffR = row.Lv * 1000;
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);
        return ok({ InspireList: list }, spendAv);
    }
    return null;
}

function _teamhunt_default_targets(serverName) {
    return [
        { Id: 1, Name: "Yêu Lang Vương", Lv: 50, HeroModelId: 12011004, HeadImageId: 12011004, FashionModelId: 0, PVPInterLv: 1, ServerName: serverName, ModelId: 24010401, PetModelId: 24010401, FAP: 18000, FightOrder: 1 },
        { Id: 2, Name: "Bạch Hổ Thần", Lv: 55, HeroModelId: 12012005, HeadImageId: 12012005, FashionModelId: 0, PVPInterLv: 2, ServerName: serverName, ModelId: 24010501, PetModelId: 24010501, FAP: 26000, FightOrder: 2 },
        { Id: 3, Name: "Thiên Chiếu Hộ Vệ", Lv: 60, HeroModelId: 12013005, HeadImageId: 12013005, FashionModelId: 0, PVPInterLv: 3, ServerName: serverName, ModelId: 24010601, PetModelId: 24010601, FAP: 35000, FightOrder: 3 },
    ];
}

function _handle_teamhunt_shared(conn, player_id, method, args, ctx) {
    const sid = mp.getPlayerServerId(conn, player_id);
    const serverName = mp.getServerName(sid);
    const player = _get_player_snapshot(conn, player_id);
    const pidStr = String(player_id);
    const shared = mp.loadSharedState(conn, mp.serverScope(sid), "shared_teamhunt", () => ({
        rooms: [],
        invitesByPlayer: {},
    }));
    if (!Array.isArray(shared.rooms)) shared.rooms = [];
    if (!shared.invitesByPlayer || typeof shared.invitesByPlayer !== "object") shared.invitesByPlayer = {};

    const state = load_feature_state(conn, player_id, "v600_teamhunt", () => ({
        Base: {
            FightCount: 5,
            BuyFightCount: 0,
            RefreshCount: 5,
            IsAllInviteFlg: 0,
            HuntInfo: { PetId: 24010601, Difficulty: 1, TargetInfo: _teamhunt_default_targets(serverName) },
        },
        Team: [],
        LastFight: null,
    }));
    if (!state.Base) {
        state.Base = {
            FightCount: 5,
            BuyFightCount: 0,
            RefreshCount: 5,
            IsAllInviteFlg: 0,
            HuntInfo: { PetId: 24010601, Difficulty: 1, TargetInfo: _teamhunt_default_targets(serverName) },
        };
    }
    if (!state.Base.HuntInfo || !Array.isArray(state.Base.HuntInfo.TargetInfo) || state.Base.HuntInfo.TargetInfo.length === 0) {
        state.Base.HuntInfo = { PetId: 24010601, Difficulty: 1, TargetInfo: _teamhunt_default_targets(serverName) };
    }

    const makeRewardStr = (petMid) => {
        const debrisMid = 15070000 + (Number(petMid || 24010601) % 10000);
        return `1507,${debrisMid},3||2404,0,150||2403,0,250||1605,16050096,450`;
    };
    state.Base.RewardStr = makeRewardStr(state.Base.HuntInfo?.PetId || 24010601);

    const makeMember = (p, order = 1, isLeader = 1) => {
        const heroMid = Number(p.HeroModelId || p.HeadImageId || 12010001);
        return {
            PlayerId: String(p.PlayerId || p.Id),
            Name: String(p.Name || "Chiến Binh"),
            Lv: Number(p.Lv || 50),
            FAP: Number(p.FAP || 50000),
            HeroModelId: heroMid,
            HeadImageId: heroMid,
            FashionModelId: Number(p.FashionModelId || 0),
            PetModelId: 24010601,
            FightOrder: order,
            IsLeader: isLeader,
            Status: 1,
        };
    };

    const findMyRoom = () => shared.rooms.find(
        (r) => Array.isArray(r.Members) && r.Members.some((m) => String(m.PlayerId) === pidStr),
    ) || null;

    if (method === "getinfo") {
        const myRoom = findMyRoom();
        const team = myRoom ? myRoom.Members : (state.Team || []);
        return ok({ Info: state.Base, TeamInfo: { TeamInfo: team } });
    }

    if (method === "getmyteaminfo") {
        const myRoom = findMyRoom();
        const team = myRoom ? myRoom.Members : (state.Team || []);
        const val = { TeamsInfo: team };
        const lastFight = myRoom?.LastFight || state.LastFight;
        if (lastFight) Object.assign(val, lastFight);
        return ok(val);
    }

    if (method === "creatteams") {
        shared.rooms = shared.rooms.filter((r) => String(r.LeaderId) !== pidStr);
        const me = makeMember(player, 1, 1);
        const room = {
            RoomId: nextNumericEntityId("89"),
            LeaderId: pidStr,
            Members: [me],
            LastFight: null,
            CreatedAt: nowTs(),
        };
        shared.rooms.unshift(room);
        shared.rooms = shared.rooms.slice(0, 30);
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
        state.Team = [...room.Members];
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ TeamInfo: room.Members, TeamsInfo: room.Members });
    }

    if (method === "interteam") {
        const targetRef = _str_arg(args, 0, "").trim();
        let room = shared.rooms.find(
            (r) => (String(r.RoomId) === targetRef || String(r.LeaderId) === targetRef) && (r.Members || []).length < 3,
        ) || shared.rooms.find((r) => (r.Members || []).length < 3 && String(r.LeaderId) !== pidStr);
        if (!room) {
            const me = makeMember(player, 1, 1);
            room = { RoomId: nextNumericEntityId("89"), LeaderId: pidStr, Members: [me], LastFight: null, CreatedAt: nowTs() };
            shared.rooms.unshift(room);
        } else if (!room.Members.some((m) => String(m.PlayerId) === pidStr)) {
            room.Members.push(makeMember(player, room.Members.length + 1, 0));
        }
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
        state.Team = [...room.Members];
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ TeamInfo: room.Members, TeamsInfo: room.Members });
    }

    if (method === "exitteam" || method === "dismissteam") {
        if (method === "dismissteam") {
            shared.rooms = shared.rooms.filter((r) => String(r.LeaderId) !== pidStr);
        } else {
            for (const r of shared.rooms) {
                if (Array.isArray(r.Members)) {
                    r.Members = r.Members.filter((m) => String(m.PlayerId) !== pidStr);
                }
            }
            shared.rooms = shared.rooms.filter((r) => Array.isArray(r.Members) && r.Members.length > 0);
        }
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
        state.Team = [];
        state.LastFight = null;
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({});
    }

    if (method === "kickoutteam") {
        const targetId = _str_arg(args, 0, "");
        const myRoom = findMyRoom();
        if (myRoom) {
            myRoom.Members = myRoom.Members.filter((m) => String(m.PlayerId) !== targetId);
            mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
            state.Team = [...myRoom.Members];
        } else {
            state.Team = (state.Team || []).filter((m) => String(m.PlayerId) !== targetId);
        }
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ TeamInfo: state.Team });
    }

    if (method === "changefightorder") {
        const myRoom = findMyRoom();
        const members = myRoom ? myRoom.Members : (state.Team || []);
        const orderArg = _arg(args, 0, null);
        if (orderArg && typeof orderArg === "object") {
            const fromIdx = Math.max(0, Number(orderArg.fromOrder || 1) - 1);
            const toIdx = Math.max(0, Number(orderArg.toOrder || 1) - 1);
            if (fromIdx < members.length && toIdx < members.length && fromIdx !== toIdx) {
                const [moved] = members.splice(fromIdx, 1);
                members.splice(toIdx, 0, moved);
            }
        }
        members.forEach((m, idx) => { m.FightOrder = idx + 1; });
        if (myRoom) mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
        state.Team = [...members];
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ TeamsInfo: { TeamInfo: members } });
    }

    if (method === "bugfightcount") {
        const cnt = Math.max(1, _int_arg(args, 0, 1));
        const costDiamond = 50 * cnt;
        const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", costDiamond);
        if (!okSpend) return err(`Không đủ ${costDiamond} Kim Cương để mua lượt Săn Theo Đội`);
        state.Base.FightCount = Number(state.Base.FightCount || 0) + cnt;
        state.Base.BuyFightCount = Number(state.Base.BuyFightCount || 0) + cnt;
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ FightCount: state.Base.FightCount, BuyFightCount: state.Base.BuyFightCount }, spendAv);
    }

    if (method === "refreshtamhunt") {
        state.Base.RefreshCount = Math.max(0, Number(state.Base.RefreshCount || 5) - 1);
        const curIdx = Math.max(0, _TEAMHUNT_PET_IDS.indexOf(Number(state.Base.HuntInfo.PetId || 24010601)));
        state.Base.HuntInfo.PetId = _TEAMHUNT_PET_IDS[(curIdx + 1) % _TEAMHUNT_PET_IDS.length];
        state.Base.HuntInfo.Difficulty = (Number(state.Base.HuntInfo.Difficulty || 1) % 3) + 1;
        state.Base.RewardStr = makeRewardStr(state.Base.HuntInfo.PetId);
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok(state.Base);
    }

    if (method === "updateallinviteflag") {
        state.Base.IsAllInviteFlg = _int_arg(args, 0, 0) ? 1 : 0;
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ IsAllInviteFlg: state.Base.IsAllInviteFlg });
    }

    if (method === "getfriendsorguildmembers") {
        const inbox = mp.loadFriendInbox(conn, player_id);
        const friends = (inbox.friendIds || []).map((fid) => mp.toSocialPlayerCard(conn, fid)).filter(Boolean);
        const { guild } = mp.getPlayerGuild(conn, player_id, sid);
        const guildMates = (Array.isArray(guild?.Members) ? guild.Members : [])
            .filter((m) => String(m.PlayerId) !== pidStr)
            .map((m) => mp.toSocialPlayerCard(conn, m.PlayerId))
            .filter(Boolean);
        const bots = rank_fixtures();
        const friendList = [...friends];
        for (const b of bots.slice(0, 3)) {
            if (friendList.length >= 3) break;
            friendList.push(b);
        }
        const guildList = [...guildMates];
        for (const b of bots.slice(3, 6)) {
            if (guildList.length >= 3) break;
            guildList.push(b);
        }
        return ok({ FriendPlayer: friendList, GuildPlayer: guildList });
    }

    if (method === "getinviteinfo") {
        const list = Array.isArray(shared.invitesByPlayer[pidStr]) ? shared.invitesByPlayer[pidStr] : [];
        return ok({ InviteInfo: list });
    }

    if (["inviteall", "invitefriends", "invitefriendsforonekey"].includes(method)) {
        const myRoom = findMyRoom();
        const roomId = myRoom ? myRoom.RoomId : pidStr;
        const targetArg = _arg(args, 0, "");
        const targets = Array.isArray(targetArg) ? targetArg.map(String) : (targetArg ? [String(targetArg)] : []);
        for (const tid of targets) {
            if (!tid || tid === pidStr || mp.isBotPlayerId(tid)) continue;
            if (!Array.isArray(shared.invitesByPlayer[tid])) shared.invitesByPlayer[tid] = [];
            shared.invitesByPlayer[tid] = shared.invitesByPlayer[tid].filter((inv) => String(inv.LeaderId) !== pidStr);
            shared.invitesByPlayer[tid].unshift({
                RoomId: roomId,
                LeaderId: pidStr,
                LeaderName: player.Name,
                Lv: player.Lv,
                FAP: player.FAP,
                HeadImageId: player.HeadImageId,
                Time: nowTs(),
            });
            shared.invitesByPlayer[tid] = shared.invitesByPlayer[tid].slice(0, 15);
        }
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
        return ok({ Invited: targets.length });
    }

    if (["fight", "fightformatch", "fightforhighmatch"].includes(method)) {
        if (!temp_unlimited_config.is_unlimited() && Number(state.Base.FightCount || 0) <= 0) {
            return err("Đã hết lượt Săn Bắt Sủng Vật hôm nay");
        }
        let spendAv = {};
        if (method === "fightforhighmatch") {
            const [okSpend, spent] = spend_currency(conn, player_id, "diamond", 200);
            if (!okSpend) return err("Kim Cương không đủ để ghép đội cao cấp");
            spendAv = spent || {};
        }
        let myRoom = findMyRoom();
        if (!myRoom) {
            myRoom = { RoomId: nextNumericEntityId("89"), LeaderId: pidStr, Members: [makeMember(player, 1, 1)], LastFight: null, CreatedAt: nowTs() };
            shared.rooms.unshift(myRoom);
        }
        const realPeers = mp.listRealPlayers(conn, { serverId: sid, excludePlayerId: player_id, limit: 5 });
        const bots = rank_fixtures();
        const fillPool = [...realPeers, ...bots];
        for (const cand of fillPool) {
            if (myRoom.Members.length >= 3) break;
            if (myRoom.Members.some((m) => String(m.PlayerId) === String(cand.PlayerId))) continue;
            myRoom.Members.push(makeMember(cand, myRoom.Members.length + 1, 0));
        }
        state.Base.FightCount = Math.max(0, Number(state.Base.FightCount || 5) - 1);
        const petMid = Number(state.Base.HuntInfo?.PetId || 24010601);
        const debrisMid = 15070000 + (petMid % 10000);
        const rewardGroup = {
            PlayerAttr: [
                { ResourceTypeSub: 2404, Num: 150 },
                { ResourceTypeSub: 2403, Num: 250 },
            ],
            Goods: [
                { ResourceTypeSub: 1507, GoodsModelId: debrisMid, ModelId: debrisMid, Num: 3, Count: 3 },
                { ResourceTypeSub: 1605, GoodsModelId: 16050096, ModelId: 16050096, Num: 450, Count: 450 },
            ],
        };
        const reward = [rewardGroup];
        const roundFight = rpc_economy_shops._round32g_fight_info(
            conn,
            player_id,
            ctx,
            12011004,
            15000,
            false,
            false,
            "teamhunt",
            1,
        );
        const roundEntry = { ...roundFight, IsWinFight: 1 };
        const fightPayload = {
            IsWin: 1,
            IsWinFight: true,
            FightInfo: [roundEntry, roundEntry, roundEntry],
            TargetCsHp: [10000, 0, 10000, 0, 10000, 0],
            TargetTotalHp: [10000, 10000, 10000, 10000, 10000, 10000],
            BaseGetGameResourceList: reward,
        };
        myRoom.LastFight = fightPayload;
        state.Team = [...myRoom.Members];
        state.LastFight = fightPayload;
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        const av = { ...spendAv, ..._safe_grant(conn, player_id, reward, ctx) };
        if (method === "fight") {
            return ok(fightPayload, av);
        }
        return ok({
            TeamsInfo: myRoom.Members,
            TeamInfo: myRoom.Members,
            FightInfo: fightPayload,
            BaseGetGameResourceList: reward,
        }, av);
    }

    return null;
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
    "guild.buildreward",
    "guild.createguild",
    "guild.dismissguild",
    "guild.exitguild",
    "guild.getapplylist",
    "guild.getguildangelinfo",
    "guild.getguildbuildlog",
    "guild.getguildmembers",
    "guild.getguildshare",
    "guild.getguildshopbuylist",
    "guild.guildangelstepup",
    "guild.guildbuild",
    "guild.guildbuildinglvup",
    "guild.guildcancelapply",
    "guild.guildcontribute",
    "guild.guildimpeach",
    "guild.guildshare",
    "guild.guildshopbuy",
    "guild.kickoutguild",
    "guild.manageapply",
    "guild.postalter",
    "guild.postassignment",
    "guild.postchange",
    "guild.updatedeclaration",
    "guild.updatename",
    "guild.updatenotice",
    "guildbossinfo.getguildboss",
    "guildbossinfo.getfightinfo",
    "guildbossinfo.fight",
    "guildbossinfo.inspire",
    "guildbossinfo.resetfightcount",
    "guildbossinfo.getranklist",
    "guildfb.getinfo",
    "guildfb.buycount",
    "guildfb.fight",
    "guildfb.reward",
    "guildfb.getpointsrewardinfo",
    "guildfb.lotterypointsreward",
    "guildfbshopbuy.getguildfbshopbuylist",
    "guildfbshopbuy.guildfbshopbuy",
    "globalguildfbfullrank.getguildfbfullranklist",
    "globalguildwarfarerank.gettotalinfo",
    "globalguildwarfarerank.getbattleinfo",
    "globalguildwarfarerank.getteaminfo",
    "globalguildwarfarerank.getguildbattlerank",
    "globalguildwarfareteam.getguildbattleteam",
    "globalguildwarfareteam.alterguildbattleteam",
    "guildwarfarebet.getbetinfo",
    "guildwarfarebet.bet",
    "guildwarfarebet.getbetnuminfo",
    "guildwarfareinspireinfo.getguildbattleinspireinfo",
    "guildwarfareinspireinfo.guildbattleinspire",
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
    "teamhuntinfo.getinfo",
    "teamhuntinfo.getmyteaminfo",
    "teamhuntinfo.creatteams",
    "teamhuntinfo.interteam",
    "teamhuntinfo.exitteam",
    "teamhuntinfo.dismissteam",
    "teamhuntinfo.kickoutteam",
    "teamhuntinfo.changefightorder",
    "teamhuntinfo.bugfightcount",
    "teamhuntinfo.refreshtamhunt",
    "teamhuntinfo.updateallinviteflag",
    "teamhuntinfo.getfriendsorguildmembers",
    "teamhuntinfo.getinviteinfo",
    "teamhuntinfo.inviteall",
    "teamhuntinfo.invitefriends",
    "teamhuntinfo.invitefriendsforonekey",
    "teamhuntinfo.fight",
    "teamhuntinfo.fightformatch",
    "teamhuntinfo.fightforhighmatch",
]);

const _MODULE_HANDLERS = {
    auction: _handle_auction,
    friendmessage: _handle_friend_message,
    gddhshop: _handle_gddh_shop,
    guild: _handle_guild,
    guildbossinfo: _handle_guild_boss,
    guildfb: _handle_guild_fb_shared,
    guildfbshopbuy: _handle_guild_fb_shop_shared,
    globalguildfbfullrank: _handle_guild_fb_rank_shared,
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
    teamhuntinfo: _handle_teamhunt_shared,
};

export function handle_guild_pvp_team_rpc(conn, player_id, key, data, ctx) {
    const norm_key = (key || "").trim().toLowerCase();
    if (!_HANDLED_KEYS.has(norm_key)) return null;

    const args = Array.isArray(data) ? data.slice() : [];
    const [module, method] = norm_key.split(".");
    if (module === "friend" && method === "playersearch") {
        return _handle_friend_search(conn, player_id, args);
    }
    if (
        module === "globalguildwarfarerank" ||
        module === "globalguildwarfareteam" ||
        module === "guildwarfarebet" ||
        module === "guildwarfareinspireinfo"
    ) {
        return _handle_guild_warfare_shared(conn, player_id, module, method, args);
    }
    const handler = _MODULE_HANDLERS[module];
    if (!handler) return err("Unsupported RPC");
    return handler(conn, player_id, method, args, ctx);
}
