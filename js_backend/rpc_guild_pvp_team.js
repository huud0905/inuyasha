import * as part1 from "./rpc_guild_pvp_team_part1.js";
import { nowTs, uuid4, loadCfg } from "./runtime_env.js";
import { nextNumericEntityId } from "./seq_id.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";
import * as mp from "./multiplayer_store.js";
import * as gwar from "./guild_war.js";
import { addWeek, syncWeek, weekRanked } from "./week_board.js";
import { GFB_WEEK } from "./week_rewards.js";
import * as admin_engine from "./admin_engine.js";
import {
    check_bag_capacity_for_rewards,
    err,
    grant_reward_list,
    load_feature_state,
    ok,
    parse_resource_str_to_reward,
    rank_fixtures,
    save_feature_state,
    spend_currency,
    spend_wallet,
} from "./rpc_common.js";
import * as pvpTop from "./pvp_top_weekly.js";
import { mergeAvatars } from "./avatar_merge.js";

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

function _normalize_top_bets(state, bracket) {
    let changed = false;
    if (!Array.isArray(state.Bets)) {
        state.Bets = [];
        changed = true;
    }
    const now = nowTs();
    for (const bet of state.Bets) {
        if (bet.IsWin === 0 && bet.Strong && bet.GroupId && bet.TargetId) {
            if (bet.SettleAt && now < Number(bet.SettleAt)) continue;
            const stageRows = bracket.groups.get(Number(bet.GroupId))?.get(Number(bet.Strong)) || [];
            const match = stageRows.find(
                (r) => String(r.AttackerId) === String(bet.TargetId) || String(r.DefenderId) === String(bet.TargetId)
            );
            if (match && match.WinnerId) {
                bet.IsWin = String(match.WinnerId) === String(bet.TargetId) ? 1 : -1;
                changed = true;
            }
        }
    }
    return changed;
}

function _handle_pvp_inter_top(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "pvp_inter_top", _default_pvp_top_state);
    if (method === "open") {
        return ok({
            IsOpen: 1,
            LastPvpinterTop: 1,
        });
    }

    if (method === "syncbattleresult") {
        const groupId = Math.max(1, Math.min(4, _int_arg(args, 0, 1)));
        const stage = _int_arg(args, 1, 16);
        const reportId = _str_arg(args, 2, "");
        const actualWin = _int_arg(args, 3, 0) === 1 ? 1 : 0;
        const lw = state.lastWatched;
        const now = nowTs();
        if (
            !lw ||
            (String(player_id) !== String(lw.attackerId) && String(player_id) !== String(lw.defenderId)) ||
            (now - Number(lw.ts || 0)) > 600 ||
            (reportId && lw.reportId && String(lw.reportId) !== reportId) ||
            !lw.attackerId ||
            !lw.defenderId
        ) {
            return ok({ Synced: 0 });
        }

        // Anti-tamper guard: reject clearly impossible reverse claims (>3.5x FAP gap)
        const fapA = Math.max(1, Number(lw.attackerFap || 1));
        const fapB = Math.max(1, Number(lw.defenderFap || 1));
        const ratio = Math.max(fapA, fapB) / Math.min(fapA, fapB);
        if (ratio > 3.5) {
            const expectedWin = fapA >= fapB ? 1 : 0;
            if (actualWin !== expectedWin) {
                return ok({ Synced: 0 });
            }
        }

        // A client replay can be acknowledged locally without deciding the shared result.
        state.lastWatched = null;
        save_feature_state(conn, player_id, "pvp_inter_top", state);
        return ok({ Synced: 1, IsWin: actualWin, GroupId: groupId, Stage: stage });
    }

    if (method === "bet" && _int_arg(args, 2, 0) === 1) {
        return err("Vòng đấu này không nhận đặt cược");
    }
    const bracket = pvpTop.loadBracket(conn);
    const betsChanged = bracket ? _normalize_top_bets(state, bracket) : false;
    if (betsChanged) save_feature_state(conn, player_id, "pvp_inter_top", state);

    switch (method) {
        case "getowninfo":
            return ok({
                PVPinterTopBetInfo: state.Bets,
            });

        case "bet": {
            if (!bracket) {
                return err("Bảng Top 32 đang được chấm, bạn quay lại sau ít phút nhé.");
            }
            const betsType = Math.max(1, Math.min(3, _int_arg(args, 0, 1)));
            const targetId = _str_arg(args, 1, "");
            const reqStage = _int_arg(args, 2, 0);
            const reqGroup = _int_arg(args, 3, 0);
            if (!targetId) {
                return err("Không tìm thấy tuyển thủ đặt cược");
            }
            let matchedRow = null;
            const stageOrder = reqStage > 0 ? [reqStage, 2, 4, 8, 16, 32] : [2, 4, 8, 16, 32];
            const groupList = reqGroup >= 1 && reqGroup <= 4
                ? [bracket.groups.get(reqGroup)].filter(Boolean)
                : Array.from(bracket.groups.values());
            for (const stagesMap of groupList) {
                for (const st of stageOrder) {
                    const found = (stagesMap.get(st) || []).find(
                        (r) => String(r.AttackerId) === targetId || String(r.DefenderId) === targetId
                    );
                    if (found) {
                        matchedRow = found;
                        break;
                    }
                }
                if (matchedRow) break;
            }
            if (!matchedRow) {
                return err("Tuyển thủ không nằm trong danh sách thi đấu");
            }
            if (matchedRow.WinnerId) {
                return err("Trận này đã có kết quả nên không nhận đặt cược.");
            }
            const dup = state.Bets.some(
                (b) =>
                    Number(b.Strong) === Number(matchedRow.Strong) &&
                    Number(b.GroupId) === Number(matchedRow.GroupId)
            );
            if (dup) {
                return err("Bạn đã đặt cược vòng đấu này rồi");
            }

            const gambleCfg = apk_full_parity_engine.get_pvp_inter_top_gamble(matchedRow.Strong, betsType);
            const betStr = gambleCfg?.betsAmount || "1112,0,10000";
            const betRewardParsed = parse_resource_str_to_reward(betStr);
            const goldCost = Math.max(1, Number(betRewardParsed.PlayerAttr?.[0]?.Num || 10000));
            const [paid, spendAv] = spend_currency(conn, player_id, "gold", goldCost);
            if (!paid) {
                return err("Không đủ Vàng để đặt cược");
            }

            const newRow = {
                Strong: Number(matchedRow.Strong),
                GroupId: Number(matchedRow.GroupId),
                TargetId: targetId,
                BetsType: betsType,
                BetNum: goldCost,
                IsWin: 0,
                IsReward: 0,
                SettleAt: nowTs() + 60,
            };
            state.Bets.push(newRow);
            save_feature_state(conn, player_id, "pvp_inter_top", state);
            return ok({
                PVPinterTopBetInfo: newRow,
            }, spendAv || {});
        }

        case "betreward": {
            const claimable = state.Bets.filter(
                (b) => Number(b.Strong) !== 1 && Number(b.IsWin) > 0 && Number(b.IsReward) === 0
            );
            if (claimable.length === 0) {
                return err("Không có phần thưởng cược nào để nhận");
            }
            let totalGold = 0;
            for (const b of claimable) {
                const gambleCfg = apk_full_parity_engine.get_pvp_inter_top_gamble(b.Strong, b.BetsType);
                const parsed = parse_resource_str_to_reward(gambleCfg?.rewardAmount || "1112,0,20000");
                totalGold += Math.max(0, Number(parsed.PlayerAttr?.[0]?.Num || 20000));
                b.IsReward = 1;
            }
            const rewardGroup = {
                PlayerAttr: [{ ResourceTypeSub: 1112, ModelId: 0, Num: totalGold, Count: totalGold }],
            };
            save_feature_state(conn, player_id, "pvp_inter_top", state);
            const avatar = _safe_grant(conn, player_id, [rewardGroup], ctx) || {};
            return ok({
                IsReward: 1,
                PVPinterTopBetInfo: state.Bets,
                BaseGetGameResourceList: [rewardGroup],
            }, avatar);
        }

        case "getbattlecontent": {
            if (!bracket) {
                return err("Bảng Top 32 đang được chấm, bạn quay lại sau ít phút nhé.");
            }
            const groupId = Math.max(1, Math.min(4, _int_arg(args, 0, 1)));
            const stage = _int_arg(args, 1, 16);
            const reportId = _str_arg(args, 2, "");
            const match =
                (reportId && bracket.matchIndex.get(reportId)) ||
                (bracket.groups.get(groupId)?.get(stage) || [])[0];
            if (!match) {
                return err("Không tìm thấy dữ liệu chiến báo");
            }
            const replayId = reportId || (String(match.BattleReportId || "").split(",")[0] || "");
            const fightPayload = pvpTop.loadReplay(conn, replayId);
            if (!fightPayload) {
                return err("Không tìm thấy dữ liệu chiến báo");
            }
            state.lastWatched = {
                reportId: replayId,
                groupId,
                stage: Number(match.Strong || stage),
                attackerId: String(match.AttackerId),
                defenderId: String(match.DefenderId),
                attackerFap: Number(match.AttackerFAP || 0),
                defenderFap: Number(match.DefenderFAP || 0),
                ts: nowTs(),
            };
            save_feature_state(conn, player_id, "pvp_inter_top", state);
            return ok({
                FightInfo: {
                    ClientRes: fightPayload,
                },
            });
        }

        case "getbattlereport": {
            if (!bracket) {
                return err("Bảng Top 32 đang được chấm, bạn quay lại sau ít phút nhé.");
            }
            const groupId = Math.max(1, Math.min(4, _int_arg(args, 0, 1)));
            let stage = _int_arg(args, 1, 0);
            if (![32, 16, 8, 4, 2, 1].includes(stage)) stage = 1;
            const rows = bracket.groups.get(groupId)?.get(stage) || [];
            return ok({
                Strong: stage,
                BattleTime: bracket.battleTime,
                BattleReport: rows,
            });
        }

        case "getownbattlereport": {
            if (!bracket) {
                return err("Bảng Top 32 đang được chấm, bạn quay lại sau ít phút nhé.");
            }
            const pidStr = String(player_id);
            const myMatches = [];
            for (const stagesMap of bracket.groups.values()) {
                for (const st of [32, 16, 8, 4, 2]) {
                    for (const row of stagesMap.get(st) || []) {
                        if (String(row.AttackerId) === pidStr || String(row.DefenderId) === pidStr) {
                            myMatches.push(row);
                        }
                    }
                }
            }
            return ok({
                BattleReport: myMatches,
            });
        }

        default:
            return null;
    }
}

function _handle_pvp_top_worship(conn, player_id, method, args, ctx) {
    if (method !== "worship") return null;

    const groupId = Math.max(1, Math.min(4, _int_arg(args, 0, 1)));
    const today = Math.floor((nowTs() + 7 * 3600) / 86400);
    const state = load_feature_state(
        conn, player_id, "pvp_top_worship", () => ({ worship_count: 0, last_day: 0, groups_today: [] }),
    );
    if (Number(state.last_day || 0) !== today) {
        state.groups_today = [];
    }
    if (!Array.isArray(state.groups_today)) state.groups_today = [];
    if (Number(state.last_day || 0) === today && (state.groups_today.length === 0 || state.groups_today.includes(groupId))) {
        return err("Hôm nay bạn đã tế bái Quán Quân rồi");
    }
    if (Number(state.last_day || 0) === today && state.groups_today.length >= 1) {
        return err("Hôm nay bạn đã tế bái Quán Quân rồi");
    }
    const nextDayCount = Math.min(6, Number(state.worship_count ?? 0) + 1);
    const worshipCfg = apk_full_parity_engine.get_pvp_inter_top_worship(nextDayCount);
    const rewardGroup = parse_resource_str_to_reward(worshipCfg?.rewards || "1605,16050072,1||1605,16050065,100||1111,0,100");
    const capCheck = check_bag_capacity_for_rewards(conn, player_id, [rewardGroup]);
    if (capCheck && !capCheck.ok) return err(capCheck.error || "Túi đồ đã đầy");

    state.worship_count = nextDayCount;
    state.last_day = today;
    state.groups_today = [groupId];
    state.last_group_id = groupId;
    save_feature_state(conn, player_id, "pvp_top_worship", state);
    const avatar = _safe_grant(conn, player_id, [rewardGroup], ctx) || {};
    return ok({
        GroupId: groupId,
        BaseGetGameResourceList: [rewardGroup],
    }, avatar);
}

function _default_random_redbag_state() {
    const fixtures = rank_fixtures();
    const mkBag = (id, fx, diamond, groupId, strong, fund) => ({
        Id: id,
        PlayerId: fx.PlayerId,
        SenderId: fx.PlayerId,
        PlayerName: fx.Name,
        SenderName: fx.Name,
        ServerName: "S1",
        GroupId: groupId,
        Strong: strong,
        TotalFund: fund,
        Num: 1,
        HeadImageId: fx.HeadImageId,
        Diamond: diamond,
        Status: 0,
        CreateTime: nowTs() - 30,
    });
    return {
        RandomRedBagList: [
            mkBag("rrb-001", fixtures[0], 50, 1, 1, 648),
            mkBag("rrb-002", fixtures[1], 30, 2, 2, 328),
        ],
    };
}

function _handle_random_redbag(conn, player_id, method, args, ctx) {
    const state = load_feature_state(
        conn, player_id, "random_redbag", _default_random_redbag_state,
    );
    const bags = (Array.isArray(state.RandomRedBagList) ? state.RandomRedBagList : []).map((b, idx) => ({
        ServerName: "S1",
        GroupId: 1,
        Strong: 1,
        TotalFund: 648,
        Num: 1,
        ...b,
        PlayerId: b.PlayerId || b.SenderId || `bot-rb-${idx + 1}`,
        PlayerName: b.PlayerName || b.SenderName || "Đại Hiệp",
    }));
    state.RandomRedBagList = bags;

    if (method === "getrandomredbaginfo") {
        const available = bags.filter((entry) => Number(entry.Status ?? 0) === 0);
        return ok({ RandomRedBagList: available });
    }
    if (method === "receiverandomredbag") {
        const bag_id = _str_arg(args, 0, "");
        const available = bags.filter((entry) => Number(entry.Status ?? 0) === 0);
        const exactBag = bag_id ? bags.find((entry) => String(entry.Id) === bag_id) : null;
        const bag = exactBag
            ? (available.includes(exactBag) ? exactBag : null)
            : (bag_id
                ? available.find((entry) => String(entry.PlayerId) === bag_id)
                : available[0]);
        if (!bag) {
            return err("Lì xì liên server đã được nhận hết");
        }
        const gain = Math.max(10, Number(bag.Diamond ?? 20));
        bag.Status = 1;
        save_feature_state(conn, player_id, "random_redbag", state);
        const rewardGroup = { PlayerAttr: [{ ResourceTypeSub: 1111, Num: gain }] };
        const avatar = _safe_grant(conn, player_id, [rewardGroup], ctx) || {};
        const remaining = bags.filter((entry) => Number(entry.Status ?? 0) === 0);
        return ok({
            Id: bag.Id,
            Diamond: gain,
            BaseGetGameResourceList: [rewardGroup],
            RandomRedBagList: remaining,
        }, avatar);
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

    const viewBags = () => {
        let playerGuildId = null;
        if (bags.some((b) => b && b.Channel === 2)) {
            const { guild } = mp.getPlayerGuild(conn, player_id, sid);
            playerGuildId = guild?.Id ? String(guild.Id) : "";
        }
        return bags
            .filter((b) => {
                if (b && b.Channel === 2) {
                    return String(b.GuildId || "") === playerGuildId;
                }
                return true;
            })
            .map((b) => ({
                ...b,
                Received: Array.isArray(b.ClaimedBy) && b.ClaimedBy.includes(String(player_id)) ? 1 : 0,
            }));
    };

    if (method === "getredbag") {
        return ok({ RedBagList: viewBags() });
    }

    if (method === "sendredbag") {
        const is3ArgForm = Array.isArray(args) && args.length >= 3 && typeof args[0] === "number" && typeof args[1] === "number" && typeof args[2] === "number";

        let entry = null;
        let spendAv = {};

        // Chỉ cho phát bằng quỹ lì xì: phát bằng Kim Cương bị lợi dụng để chuyển KC giữa các tài khoản.
        if (!is3ArgForm) {
            return err("Không thể phát lì xì bằng Kim Cương");
        }

        if (is3ArgForm) {
            const channel = _int_arg(args, 0, 0);
            if (channel !== 1 && channel !== 2) {
                return err("Kênh không hợp lệ");
            }
            const amount = Math.max(100, Math.min(1000, _int_arg(args, 1, 100)));
            const count = Math.max(1, Math.min(20, _int_arg(args, 2, 10)));
            let guildId = "";
            if (channel === 2) {
                const { guild } = mp.getPlayerGuild(conn, player_id, sid);
                if (!guild?.Id) {
                    return err("Bạn chưa vào công hội");
                }
                guildId = String(guild.Id);
            }
            const [okSpend, av] = spend_wallet(conn, player_id, "RedBagFund", amount);
            if (!okSpend) {
                return err(`Không đủ ${amount} quỹ lì xì`);
            }
            spendAv = av;
            entry = {
                Id: nextNumericEntityId("88"),
                SenderId: String(player_id),
                SenderName: player.Name,
                TotalDiamond: amount,
                RemainDiamond: amount,
                RemainCount: count,
                ClaimedBy: [],
                Msg: "Chúc mừng!",
                CreateTime: nowTs(),
                Fund: 1,
                Channel: channel,
                GuildId: guildId,
            };
        }

        bags.unshift(entry);
        if (bags.length > 30) {
            const overflow = bags.slice(30);
            for (const bag of overflow) {
                const sidBag = bag && bag.SenderId ? String(bag.SenderId) : "";
                const remain = Math.max(0, Number(bag?.RemainDiamond || 0));
                if (sidBag && !mp.isBotPlayerId(sidBag) && remain > 0) {
                    try {
                        const isFund = Boolean(bag.Fund);
                        const resType = isFund ? 1126 : 1111;
                        const unitName = isFund ? "quỹ lì xì" : "Kim Cương";
                        admin_engine.sendRewardMail(conn, {
                            target: sidBag,
                            mode: "add",
                            title: "Hoàn Lì Xì",
                            content: `Lì xì của bạn đã hết hạn, ${remain} ${unitName} chưa ai nhận đã được hoàn lại.`,
                            resources: [{ ResourceTypeSub: resType, ModelId: 0, Count: remain }],
                        });
                    } catch (e) {
                        console.warn("Failed to refund expired red bag:", e);
                    }
                }
            }
            shared.RedBagList = bags.slice(0, 30);
        }
        mp.saveSharedRedBags(conn, sid, shared);

        if (entry.Fund) {
            setImmediate(() => {
                try {
                    globalThis.__INU_REDBAG_BROADCAST__?.({
                        bagId: entry.Id,
                        channel: entry.Channel,
                        guildId: entry.GuildId,
                        playerId: String(player_id),
                        playerName: player.Name,
                        serverId: sid,
                        amount: entry.TotalDiamond,
                        count: entry.RemainCount,
                    });
                } catch {}
            });
        }

        return ok({ RedBag: { ...entry, Received: 0 }, RedBagList: viewBags() }, spendAv);
    }

    if (method === "receiveredbag") {
        const bag_id = _str_arg(args, 0, bags.length > 0 ? bags[0].Id : "rb-001");
        const bag = bags.find((entry) => String(entry.Id) === bag_id);
        const remaining = Math.max(0, Number(bag?.RemainCount ?? 0));
        const remainPool = Math.max(0, Number(bag?.RemainDiamond ?? bag?.TotalDiamond ?? 0));

        if (!bag || remaining <= 0 || remainPool <= 0) {
            return err("Lì xì đã được nhận hết", null, -7103);
        }
        if (String(bag.SenderId || "") === String(player_id)) {
            return err("Không thể nhận lì xì do chính mình phát");
        }
        if (Array.isArray(bag.ClaimedBy) && bag.ClaimedBy.includes(String(player_id))) {
            return err("Bạn đã nhận lì xì này rồi");
        }
        if (bag.Channel === 2) {
            const { guild } = mp.getPlayerGuild(conn, player_id, sid);
            if (String(bag.GuildId || "") !== String(guild?.Id || "")) {
                return err("Lì xì này dành cho công hội khác");
            }
        }

        const today = Math.floor((nowTs() + 25200) / 86400);
        let currentGot = 0;
        if (bag.Fund) {
            const dailyState = load_feature_state(conn, player_id, "redbag_daily", () => ({ Day: today, Got: 0 }));
            currentGot = dailyState.Day === today ? Math.max(0, Number(dailyState.Got || 0)) : 0;
            if (currentGot >= 100) {
                return err("Hôm nay bạn đã nhận đủ 100 Kim Cương từ lì xì");
            }
        }

        const claimFeature = `redbag_claim:${bag_id}`;
        const claimCur = conn.execute(
            "INSERT OR IGNORE INTO player_feature_state (player_id, feature, data_json) VALUES (?, ?, ?)",
            [String(player_id), claimFeature, JSON.stringify({ bag_id, at: nowTs() })],
        );
        const claimedNew = claimCur && typeof claimCur.rowcount === "number"
            ? claimCur.rowcount
            : (claimCur && typeof claimCur.changes === "number" ? claimCur.changes : 1);
        if (claimedNew <= 0) {
            return err("Bạn đã nhận lì xì này rồi");
        }

        const normalShare = remaining === 1
            ? remainPool
            : Math.max(1, Math.min(remainPool - (remaining - 1), Math.floor(remainPool / remaining)));

        let gain = normalShare;
        if (bag.Fund) {
            gain = Math.min(normalShare, 100 - currentGot);
        }

        bag.RemainCount = remaining - 1;
        bag.RemainDiamond = Math.max(0, remainPool - gain);
        if (bag.RemainCount === 0) {
            bag.RemainDiamond = 0;
        }
        if (!Array.isArray(bag.ClaimedBy)) bag.ClaimedBy = [];
        bag.ClaimedBy.push(String(player_id));

        if (bag.Fund) {
            save_feature_state(conn, player_id, "redbag_daily", {
                Day: today,
                Got: currentGot + gain,
            });
        }

        mp.saveSharedRedBags(conn, sid, shared);

        const avatar = gain > 0
            ? _safe_grant(conn, player_id, [
                { PlayerAttr: [{ ResourceTypeSub: 1111, Num: gain, Count: gain }] },
            ], ctx)
            : {};
        const resList = gain > 0
            ? [{ PlayerAttr: [{ ResourceTypeSub: 1111, Num: gain, Count: gain }] }]
            : [];
        return ok({
            RedBagId: bag_id,
            Diamond: gain,
            BaseGetGameResourceList: resList,
            RedBagList: viewBags(),
        }, avatar);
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

function _teambattle_daily_reset(state) {
    const day = Math.floor((nowTs() + 7 * 3600) / 86400);
    if (Number(state.ResetDay) === day) return false;
    state.ResetDay = day;
    const fi = state.FightInfo;
    if (fi && typeof fi === "object") {
        fi.FightCount = Math.max(Number(fi.FightCount) || 0, Number(fi.MaxFightCount) || 3);
    }
    const tc = state.TeamcopyInfo;
    if (tc && typeof tc === "object") {
        tc.FightCount = Math.max(Number(tc.FightCount) || 0, Number(tc.MaxFightCount) || 3);
    }
    if (Array.isArray(state.HoldInfo)) {
        for (const h of state.HoldInfo) {
            if (h && Number(h.Status) === 2) {
                h.Status = 0;
                h.HeroId = "";
            }
        }
    }
    return true;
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
            const can_draw_hold = is_passed
                && hold_status === 1
                && Boolean(hold?.HeroId)
                && hold_end > 0
                && hold_end <= now_ts;
            nodes.push({
                NodeModelID: node_id,
                IsInTeam: false,
                IsFight: false,
                HoldRewardIsCanDraw: can_draw_hold,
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
    if (_teambattle_daily_reset(state)) save_feature_state(conn, player_id, "teambattle", state);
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
        const reward_id = _int_arg(args, 0, 0);
        const validNode = _build_teambattle_nodes(state).some((n) => Number(n.NodeModelID) === reward_id);
        if (!validNode) {
            return err("Mốc thưởng lần đầu không hợp lệ!");
        }
        const passed = Array.isArray(state.FightInfo.PassNodeIds) ? state.FightInfo.PassNodeIds.map(Number) : [];
        if (!passed.includes(reward_id)) {
            return err("Chưa vượt ải này, không thể nhận thưởng lần đầu!");
        }
        const drawn = (state.FightInfo.FirstRewardIds ??= []);
        if (drawn.includes(reward_id)) {
            return ok({ RewardId: reward_id, FirstRewardIds: drawn });
        }
        drawn.push(reward_id);
        save_feature_state(conn, player_id, "teambattle", state);
        const node = _teambattle_node_cfg(reward_id);
        const reward_groups = (typeof node?.firstReward === "string" && node.firstReward.trim())
            ? [parse_resource_str_to_reward(node.firstReward)]
            : [{ PlayerAttr: [{ ResourceTypeSub: 1111, Num: 50 }] }];
        const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
        return ok({ RewardId: reward_id, FirstRewardIds: drawn, BaseGetGameResourceList: reward_groups }, avatar);
    }
    return null;
}

function _teambattle_hold_cfg() {
    const c = Object.values((loadCfg("TeambattleConfig.json") || {}).items || {})[0] || {};
    return {
        maxHoldTime: Math.max(1800, Number(c.maxHoldTime) || 43200),
        cd: Math.max(60, Number(c.perHoldRewardCD) || 1800),
    };
}

function _teambattle_hold_rolls(slot) {
    const { maxHoldTime, cd } = _teambattle_hold_cfg();
    const dur = Math.min(maxHoldTime, Math.max(0, (Number(slot?.EndTime) || 0) - (Number(slot?.StartTime) || 0)));
    return Math.max(1, Math.floor(dur / cd));
}

function _teambattle_hold_rewards(node_id, rolls) {
    const rows = Object.values((loadCfg("TeambattleHoldDropoddsRelation.json") || {}).items || {})
        .filter((r) => Number(r.nodeModelID) === Number(node_id));
    if (rows.length === 0) {
        return [{
            PlayerAttr: [
                { ResourceTypeSub: 1112, Num: 10000 },
                { ResourceTypeSub: 1111, Num: 10 },
                { ResourceTypeSub: 1116, Num: 5 },
            ],
        }];
    }
    const maxOdds = Math.max(...rows.map((r) => Number(r.oddsMax) || 0), 1);
    const counts = new Map();
    for (let i = 0; i < rolls; i++) {
        const roll = 1 + Math.floor(Math.random() * maxOdds);
        const row = rows.find((r) => roll >= Number(r.oddsMin) && roll <= Number(r.oddsMax));
        if (row) counts.set(row.dropResource, (counts.get(row.dropResource) || 0) + 1);
    }
    return [...counts].map(([res, n]) => parse_resource_str_to_reward(res, n));
}

function _handle_teambattle_hold(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "teambattle", _default_teambattle_state);
    if (_teambattle_daily_reset(state)) save_feature_state(conn, player_id, "teambattle", state);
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
            EndTime: nowTs() + _teambattle_hold_cfg().maxHoldTime,
            Status: 1,
            FirstRewardDrawn: 0,
        };
        const hero_mid = Number(slot.HeroModelId || 12010001);
        const hold_end = Number(slot.EndTime || (nowTs() + _teambattle_hold_cfg().maxHoldTime));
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
        const hero_id = _str_arg(args, 1, "");
        if (!hero_id) {
            return err("Thiếu hero_id!");
        }
        // SelectTeamHeroLayer.lua sends HeroModelId, so accept either a row id or a model id.
        const row = conn.execute(
            "SELECT hero_model_id FROM player_heroes WHERE player_id = ? AND (id = ? OR hero_model_id = ?) LIMIT 1",
            [player_id, hero_id, Number(hero_id) || -1],
        ).fetchone();
        if (row == null) {
            return err("Anh hùng không thuộc người chơi!");
        }
        const hero_model_id = Number(row.hero_model_id ?? row[0]);
        if (hero_model_id <= 0) {
            return err("Anh hùng không hợp lệ!");
        }

        const now_ts = nowTs();
        const end_ts = now_ts + _teambattle_hold_cfg().maxHoldTime;
        const slot = find_hold(hold_id);
        if (!_build_teambattle_nodes(state).some((node) => node.NodeModelID === hold_id) ||
            !state.FightInfo.PassNodeIds.some((id) => Number(id) === hold_id)) {
            return err("Bạn chưa vượt qua ải trấn giữ này");
        }
        if (Number(slot?.Status) === 1 || (Number(slot?.Status) === 2 && Number(slot.EndTime) > now_ts)) {
            return err("Chưa thể trấn giữ lại ải này");
        }
        let avatar = null;
        if (!temp_unlimited_config.is_unlimited()) {
            const cfg = loadCfg("TeambattleConfig.json") || {};
            const needVIT = Number(Object.values(cfg.items || {})[0]?.needVIT ?? 20);
            const [paid, av] = spend_currency(conn, player_id, "vit", needVIT);
            if (!paid) return err("Không đủ Thể Lực");
            avatar = av;
        }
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
        }, avatar);
    }

    if (["drawholdreward", "quickdrawholdreward", "drawfirstreward"].includes(method)) {
        const hold_id = _int_arg(args, 0, 1111);
        const slot = find_hold(hold_id);
        if (!slot) {
            return ok({
                HoldId: hold_id,
                HoldInfo: holds,
                BaseGetGameResourceList: [],
            });
        }
        const status = Number(slot.Status || 0);
        const endTime = Number(slot.EndTime);
        if (!slot.HeroId || !Number.isFinite(endTime) || endTime <= 0 || (status !== 1 && status !== 2)) {
            return err("Ải này chưa được trấn giữ");
        }
        if (!_build_teambattle_nodes(state).some((node) => node.NodeModelID === hold_id) ||
            !state.FightInfo.PassNodeIds.some((id) => Number(id) === hold_id)) {
            return err("Bạn chưa vượt qua ải trấn giữ này");
        }
        if (method === "drawfirstreward" && endTime > nowTs()) {
            return err("Chưa kết thúc thời gian trấn giữ");
        }
        let cost_avatar = null;
        if (method === "drawfirstreward") {
            if (Number(slot.FirstRewardDrawn || 0) === 1) {
                return ok({ HoldId: hold_id, HoldInfo: holds, BaseGetGameResourceList: [] });
            }
            slot.FirstRewardDrawn = 1;
        } else {
            if (status === 1 && method === "drawholdreward" && endTime > nowTs()) {
                return err("Chưa kết thúc thời gian trấn giữ");
            }
            if (status === 2) {
                return ok({ HoldId: hold_id, HoldInfo: holds, BaseGetGameResourceList: [] });
            }
            if (method === "quickdrawholdreward" && status === 1 && endTime > nowTs() &&
                !temp_unlimited_config.is_unlimited()) {
                const cfg = loadCfg("TeambattleConfig.json") || {};
                const holdTimeOver = Number(Object.values(cfg.items || {})[0]?.holdTimeOver ?? 10);
                const [paid, av] = spend_currency(conn, player_id, "diamond", holdTimeOver);
                if (!paid) return err("Không đủ Kim Cương");
                cost_avatar = av;
            }
            const startTime = Number(slot.StartTime);
            const today = Math.floor((nowTs() + 7 * 3600) / 86400);
            if (Number.isFinite(startTime) && startTime > 0 && Math.floor((startTime + 7 * 3600) / 86400) < today) {
                slot.Status = 0;
                slot.HeroId = "";
            } else {
                slot.Status = 2;
            }
        }
        save_feature_state(conn, player_id, "teambattle", state);
        const rolls = method === "drawfirstreward" ? 1 : _teambattle_hold_rolls(slot);
        const reward_groups = _teambattle_hold_rewards(hold_id, rolls);
        const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
        return ok({
            HoldId: hold_id,
            HoldInfo: holds,
            BaseGetGameResourceList: reward_groups,
        }, mergeAvatars(cost_avatar, avatar));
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
        ...rpc_economy_shops._round32g_fight_info(conn, player_id, ctx ?? {}, { mode: "teambattle", stage_id: node_id }),
        IsWinFight: 1,
        TeamInfo: teams,
    };
}

function _teambattle_node_cfg(node_id) {
    const cfg = loadCfg("TeambattleNodeModel.json") || {};
    return Object.values(cfg.items || {}).find((item) => Number(item.ID) === Number(node_id)) || null;
}

function _teambattle_fight_rewards(node_id) {
    const node = _teambattle_node_cfg(node_id);
    if (typeof node?.fightRewards === "string" && node.fightRewards.trim()) {
        return [parse_resource_str_to_reward(node.fightRewards)];
    }
    return [{
        PlayerAttr: [{ ResourceTypeSub: 1112, Num: 6000 }],
        Goods: [{ GoodsModelId: 16050023, ResourceTypeSub: 1605, Num: 10 }],
    }];
}

function _handle_teambattle_info(conn, player_id, method, args, ctx) {
    const state = load_feature_state(conn, player_id, "teambattle", _default_teambattle_state);
    if (_teambattle_daily_reset(state)) save_feature_state(conn, player_id, "teambattle", state);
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
                BaseGetGameResourceList: _teambattle_fight_rewards(node_id),
            });
        }

        case "fight": {
            const fi = state.FightInfo;
            const node_id = fi.NodeId === undefined ? 1111 : fi.NodeId;
            if (Number(state.IsInTeam) !== 1 || (state.TeamsInfo ?? []).length === 0) {
                return err("Bạn chưa có đội khiêu chiến");
            }
            if (!_build_teambattle_nodes(state).some((node) => node.NodeModelID === node_id)) {
                return err("Ải Tổ Đội không hợp lệ");
            }
            if (!temp_unlimited_config.is_unlimited()) {
                const cfg = loadCfg("TeambattleNodeModel.json") || {};
                const node = Object.values(cfg.items || {}).find((item) => Number(item.ID) === Number(node_id));
                const needLV = Number(node?.needLV ?? 0);
                if (player.Lv < needLV) {
                    return err(`Cần đạt cấp ${needLV} để khiêu chiến ải này`);
                }
                if (Number(fi.FightCount || 0) <= 0) {
                    return err("Đã hết lượt khiêu chiến Tổ Đội hôm nay!");
                }
            }
            if (fi.FightCount > 0) fi.FightCount -= 1;
            const teams_snapshot = (state.TeamsInfo ?? []).map((member) => ({
                ...member,
                NodeModelId: member.NodeModelId || node_id,
            }));
            state.PendingFight = { NodeId: node_id, At: Math.floor(Date.now() / 1000) };
            state.IsInTeam = 0;
            state.TeamsInfo = [];
            save_feature_state(conn, player_id, "teambattle", state);
            return ok({
                FightInfo: _teambattle_fight_payload(conn, player_id, ctx, fi, node_id, teams_snapshot),
                FriendPlayer: fixtures.slice(0, 3),
                GuildPlayer: fixtures.slice(3),
                TeamsInfo: teams_snapshot,
                NeedReport: 1,
            });
        }

        case "fightresult": {
            const pending = state.PendingFight;
            const now = Math.floor(Date.now() / 1000);
            if (!pending || !Number(pending.NodeId) || now - Number(pending.At || 0) > 3600) {
                return err("Không có trận Tổ Đội nào đang chờ kết quả");
            }
            state.PendingFight = null;
            const raw = _arg(args, 0, true);
            const rv = raw !== null && typeof raw === "object" ? raw.value : raw;
            const win = rv !== false && rv !== 0 && rv !== "false" && rv !== "0";
            if (!win) {
                save_feature_state(conn, player_id, "teambattle", state);
                return ok({ IsWin: 0, BaseGetGameResourceList: [] });
            }
            const node_id = Number(pending.NodeId);
            const fi = state.FightInfo;
            state.TotalFights = (Number(state.TotalFights) || 0) + 1;
            if (!fi.PassNodeIds.includes(node_id)) fi.PassNodeIds.push(node_id);
            save_feature_state(conn, player_id, "teambattle", state);
            const reward_groups = _teambattle_fight_rewards(node_id);
            const avatar = _safe_grant(conn, player_id, reward_groups, ctx);
            return ok({ IsWin: 1, BaseGetGameResourceList: reward_groups }, avatar);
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
    if (_teambattle_daily_reset(state)) save_feature_state(conn, player_id, "teambattle", state);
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
            ) || (!target_leader ? (sharedTeams.rooms || [])[0] : undefined);
            if (target_leader && !room) return err("Không tìm thấy đội");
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
            if (Number(state.TeamcopyInfo?.HistoryRewardDrawn || 0) === 1) {
                return ok({ TeamcopyInfo: state.TeamcopyInfo, HistoryRewardDrawn: 1 });
            }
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

// Exact GuildFbShopRelation.lua catalog (16 items: IDs 1..12, 15..18)
const _GUILDFB_SHOP_ITEMS = [
    { Id: 1, OutResource: "1505,15053101,1", Use: "1605,16050095,10", NeedGuildLv: 1, DailyNum: 10 },
    { Id: 2, OutResource: "1505,15053102,1", Use: "1605,16050095,10", NeedGuildLv: 1, DailyNum: 10 },
    { Id: 3, OutResource: "1505,15053201,1", Use: "1605,16050095,10", NeedGuildLv: 1, DailyNum: 10 },
    { Id: 4, OutResource: "1505,15053202,1", Use: "1605,16050095,10", NeedGuildLv: 1, DailyNum: 10 },
    { Id: 5, OutResource: "1505,15053301,1", Use: "1605,16050095,10", NeedGuildLv: 1, DailyNum: 10 },
    { Id: 6, OutResource: "1505,15053302,1", Use: "1605,16050095,10", NeedGuildLv: 1, DailyNum: 10 },
    { Id: 7, OutResource: "1505,15054101,1", Use: "1605,16050095,20", NeedGuildLv: 3, DailyNum: 30 },
    { Id: 8, OutResource: "1505,15054102,1", Use: "1605,16050095,20", NeedGuildLv: 3, DailyNum: 30 },
    { Id: 9, OutResource: "1505,15054201,1", Use: "1605,16050095,20", NeedGuildLv: 3, DailyNum: 30 },
    { Id: 10, OutResource: "1505,15054202,1", Use: "1605,16050095,20", NeedGuildLv: 3, DailyNum: 30 },
    { Id: 11, OutResource: "1505,15054301,1", Use: "1605,16050095,20", NeedGuildLv: 3, DailyNum: 30 },
    { Id: 12, OutResource: "1505,15054302,1", Use: "1605,16050095,20", NeedGuildLv: 3, DailyNum: 30 },
    { Id: 15, OutResource: "1505,15055201,1", Use: "1605,16050095,50", NeedGuildLv: 5, DailyNum: 60 },
    { Id: 16, OutResource: "1505,15055202,1", Use: "1605,16050095,50", NeedGuildLv: 5, DailyNum: 60 },
    { Id: 17, OutResource: "1505,15055301,1", Use: "1605,16050095,50", NeedGuildLv: 5, DailyNum: 60 },
    { Id: 18, OutResource: "1505,15055302,1", Use: "1605,16050095,50", NeedGuildLv: 5, DailyNum: 60 },
];

const GUILD_FB_CHAPTERS = {
    1: { needGuildLv: 1, firstReward: "1605,16050034,360||1605,16050095,120||1112,0,150000||1111,0,60", clearanceReward: "1605,16050034,120||1605,16050095,40||1112,0,50000||1111,0,20" },
    2: { needGuildLv: 2, firstReward: "1605,16050034,360||1605,16050095,120||1112,0,150000||1111,0,60", clearanceReward: "1605,16050034,120||1605,16050095,40||1112,0,50000||1111,0,20" },
    3: { needGuildLv: 3, firstReward: "1605,16050034,540||1605,16050095,180||1112,0,225000||1111,0,90", clearanceReward: "1605,16050034,180||1605,16050095,60||1112,0,75000||1111,0,30" },
    4: { needGuildLv: 4, firstReward: "1605,16050034,540||1605,16050095,180||1112,0,225000||1111,0,90", clearanceReward: "1605,16050034,180||1605,16050095,60||1112,0,75000||1111,0,30" },
    5: { needGuildLv: 5, firstReward: "1605,16050034,540||1605,16050095,180||1112,0,225000||1111,0,90", clearanceReward: "1605,16050034,180||1605,16050095,60||1112,0,75000||1111,0,30" },
    6: { needGuildLv: 6, firstReward: "1605,16050034,720||1605,16050095,240||1112,0,300000||1111,0,120", clearanceReward: "1605,16050034,240||1605,16050095,80||1112,0,100000||1111,0,40" },
    7: { needGuildLv: 7, firstReward: "1605,16050034,720||1605,16050095,240||1112,0,300000||1111,0,120", clearanceReward: "1605,16050034,240||1605,16050095,80||1112,0,100000||1111,0,40" },
    8: { needGuildLv: 8, firstReward: "1605,16050034,720||1605,16050095,240||1112,0,300000||1111,0,120", clearanceReward: "1605,16050034,240||1605,16050095,80||1112,0,100000||1111,0,40" },
    9: { needGuildLv: 9, firstReward: "1605,16050034,720||1605,16050095,240||1112,0,300000||1111,0,120", clearanceReward: "1605,16050034,240||1605,16050095,80||1112,0,100000||1111,0,40" },
    10: { needGuildLv: 10, firstReward: "1605,16050034,1080||1605,16050095,360||1112,0,450000||1111,0,180", clearanceReward: "1605,16050034,360||1605,16050095,120||1112,0,150000||1111,0,60" },
};

const GUILD_FB_NODE_TOTAL_HP = {
    11: 827997, 12: 1345500, 13: 1655997, 14: 2213750, 15: 2925600,
    21: 4523331, 22: 7187500, 23: 9659997, 24: 10924998, 25: 11960000,
    31: 8338914, 32: 14059000, 33: 17918330, 34: 18607500, 35: 22825200,
    41: 12410997, 42: 18788875, 43: 25051831, 44: 29303750, 45: 41370000,
    51: 18198000, 52: 29571750, 53: 36396000, 54: 63187500, 55: 62176500,
    61: 24813000, 62: 39287250, 63: 54221000, 64: 66340312, 65: 76093200,
    71: 47864581, 72: 72371250, 73: 92665830, 74: 91900000, 75: 132680625,
    81: 83322663, 82: 107523000, 83: 132335997, 84: 180124000, 85: 248130000,
    91: 98562747, 92: 136471500, 93: 190386164, 94: 268520312, 95: 295688250,
    101: 130957500, 102: 210221250, 103: 298675000, 104: 275700000, 105: 406657500,
};

const GUILD_FB_NODES_BY_CHAPTER = {
    1: [{ nodeId: 11, npc: 12013015, points: 2, dekaronReward: "1113,0,250" }, { nodeId: 12, npc: 12012007, points: 3, dekaronReward: "1113,0,380" }, { nodeId: 13, npc: 12013006, points: 4, dekaronReward: "1113,0,500" }, { nodeId: 14, npc: 12012012, points: 5, dekaronReward: "1113,0,630" }, { nodeId: 15, npc: 12011019, points: 6, dekaronReward: "1113,0,760" }],
    2: [{ nodeId: 21, npc: 12012009, points: 2, dekaronReward: "1113,0,280" }, { nodeId: 22, npc: 12012014, points: 3, dekaronReward: "1113,0,410" }, { nodeId: 23, npc: 12013007, points: 4, dekaronReward: "1113,0,550" }, { nodeId: 24, npc: 12013008, points: 5, dekaronReward: "1113,0,690" }, { nodeId: 25, npc: 12012014, points: 6, dekaronReward: "1113,0,830" }],
    3: [{ nodeId: 31, npc: 12013006, points: 2, dekaronReward: "1113,0,310" }, { nodeId: 32, npc: 12012022, points: 3, dekaronReward: "1113,0,460" }, { nodeId: 33, npc: 12013006, points: 4, dekaronReward: "1113,0,610" }, { nodeId: 34, npc: 12015022, points: 5, dekaronReward: "1113,0,770" }, { nodeId: 35, npc: 12011011, points: 6, dekaronReward: "1113,0,920" }],
    4: [{ nodeId: 41, npc: 12012017, points: 2, dekaronReward: "1113,0,340" }, { nodeId: 42, npc: 12012023, points: 3, dekaronReward: "1113,0,500" }, { nodeId: 43, npc: 12013017, points: 4, dekaronReward: "1113,0,670" }, { nodeId: 44, npc: 12012022, points: 5, dekaronReward: "1113,0,840" }, { nodeId: 45, npc: 12011009, points: 6, dekaronReward: "1113,0,1010" }],
    5: [{ nodeId: 51, npc: 12013015, points: 2, dekaronReward: "1113,0,370" }, { nodeId: 52, npc: 12012007, points: 3, dekaronReward: "1113,0,560" }, { nodeId: 53, npc: 12013006, points: 4, dekaronReward: "1113,0,740" }, { nodeId: 54, npc: 12011006, points: 5, dekaronReward: "1113,0,930" }, { nodeId: 55, npc: 12012004, points: 6, dekaronReward: "1113,0,1120" }],
    6: [{ nodeId: 61, npc: 12013010, points: 2, dekaronReward: "1113,0,410" }, { nodeId: 62, npc: 12012013, points: 3, dekaronReward: "1113,0,610" }, { nodeId: 63, npc: 12012009, points: 4, dekaronReward: "1113,0,820" }, { nodeId: 64, npc: 12011017, points: 5, dekaronReward: "1113,0,1020" }, { nodeId: 65, npc: 12011017, points: 6, dekaronReward: "1113,0,1220" }],
    7: [{ nodeId: 71, npc: 12012014, points: 2, dekaronReward: "1113,0,450" }, { nodeId: 72, npc: 12013007, points: 3, dekaronReward: "1113,0,680" }, { nodeId: 73, npc: 12013006, points: 4, dekaronReward: "1113,0,900" }, { nodeId: 74, npc: 12012023, points: 5, dekaronReward: "1113,0,1130" }, { nodeId: 75, npc: 12013017, points: 6, dekaronReward: "1113,0,1350" }],
    8: [{ nodeId: 81, npc: 12012022, points: 2, dekaronReward: "1113,0,500" }, { nodeId: 82, npc: 12013007, points: 3, dekaronReward: "1113,0,750" }, { nodeId: 83, npc: 12013015, points: 4, dekaronReward: "1113,0,1000" }, { nodeId: 84, npc: 12011022, points: 5, dekaronReward: "1113,0,1250" }, { nodeId: 85, npc: 12013021, points: 6, dekaronReward: "1113,0,1490" }],
    9: [{ nodeId: 91, npc: 12012007, points: 2, dekaronReward: "1113,0,550" }, { nodeId: 92, npc: 12013006, points: 3, dekaronReward: "1113,0,820" }, { nodeId: 93, npc: 12011006, points: 4, dekaronReward: "1113,0,1090" }, { nodeId: 94, npc: 12013004, points: 5, dekaronReward: "1113,0,1370" }, { nodeId: 95, npc: 12011003, points: 6, dekaronReward: "1113,0,1640" }],
    10: [{ nodeId: 101, npc: 12012005, points: 2, dekaronReward: "1113,0,600" }, { nodeId: 102, npc: 12012009, points: 3, dekaronReward: "1113,0,900" }, { nodeId: 103, npc: 12012014, points: 4, dekaronReward: "1113,0,1200" }, { nodeId: 104, npc: 12013014, points: 5, dekaronReward: "1113,0,1500" }, { nodeId: 105, npc: 12013005, points: 6, dekaronReward: "1113,0,1800" }],
};

const GUILD_FB_POINTS_MILESTONES = new Set([25, 50, 75, 100, 125, 150, 175, 200]);

function _parse_res_entry(resStr) {
    const [rts, mid, cnt] = String(resStr || "").split(",").map((x) => Number(x || 0));
    return { ResourceTypeSub: rts || 1605, ModelId: mid || 0, Count: Math.max(1, cnt || 1) };
}

function _build_guild_fb_shop_row(spec, boughtCount) {
    return {
        Id: spec.Id,
        NeedGuildLv: spec.NeedGuildLv,
        DailyNum: spec.DailyNum,
        BuyNum: Math.max(0, Number(boughtCount || 0)),
        GetGameResourceInfo: [_parse_res_entry(spec.OutResource)],
        ConsumeGameResourceList: [_parse_res_entry(spec.Use)],
    };
}

function _make_fb_chapter_nodes(ch) {
    const safeCh = Math.max(1, Math.min(10, Number(ch || 1)));
    const specs = GUILD_FB_NODES_BY_CHAPTER[safeCh] || GUILD_FB_NODES_BY_CHAPTER[1];
    return specs.map((s) => ({ NodeId: s.nodeId, HpPercent: 100, IsPass: 0 }));
}

function _ensure_guild_fb_shared(guild) {
    if (!guild.GuildFb || typeof guild.GuildFb !== "object") {
        guild.GuildFb = {
            ChapterId: 1,
            Score: 0,
            NodeList: _make_fb_chapter_nodes(1),
            DamageByPlayer: {},
        };
    }
    const gfb = guild.GuildFb;
    gfb.ChapterId = Math.max(1, Math.min(10, Number(gfb.ChapterId || 1)));
    const validIds = new Set((GUILD_FB_NODES_BY_CHAPTER[gfb.ChapterId] || []).map((s) => s.nodeId));
    if (!Array.isArray(gfb.NodeList) || gfb.NodeList.length !== validIds.size || !gfb.NodeList.every((n) => validIds.has(Number(n?.NodeId)))) {
        gfb.NodeList = _make_fb_chapter_nodes(gfb.ChapterId);
    }
    const nextChapter = GUILD_FB_CHAPTERS[gfb.ChapterId + 1];
    if (
        nextChapter && Number(guild.Lv || 1) >= nextChapter.needGuildLv &&
        gfb.NodeList.length > 0 && gfb.NodeList.every((n) => Number(n.IsPass || 0) === 1)
    ) {
        gfb.ChapterId += 1;
        gfb.NodeList = _make_fb_chapter_nodes(gfb.ChapterId);
    }
    const nodeInfoMap = {};
    let totalPct = 0;
    for (const n of gfb.NodeList) {
        const nid = Number(n.NodeId);
        const hpPct = Math.max(0, Math.min(100, Number(n.HpPercent ?? 100)));
        const totalHp = GUILD_FB_NODE_TOTAL_HP[nid] || 1000000;
        const residueHp = hpPct > 0 ? Math.max(1, Math.round((totalHp * hpPct) / 100)) : 0;
        nodeInfoMap[String(nid)] = {
            NodeId: nid,
            HeroHpDic: residueHp > 0 ? { "1": residueHp } : {},
            percent: Number(((100 - hpPct) / 100).toFixed(4)),
        };
        totalPct += (100 - hpPct);
    }
    gfb.NodeInfo = nodeInfoMap;
    gfb.percent = Number((totalPct / Math.max(1, gfb.NodeList.length * 100)).toFixed(4));
    return gfb;
}

function _handle_guild_fb_shared(conn, player_id, method, args, ctx) {
    const sid = mp.getPlayerServerId(conn, player_id);
    const { reg, guild: myGuild } = mp.getPlayerGuild(conn, player_id, sid);
    if (!myGuild) {
        return err("Bạn cần gia nhập Công Hội để tham gia Phó Bản Bang");
    }
    const sharedFb = _ensure_guild_fb_shared(myGuild);
    const guildLv = Number(myGuild.Lv || 1);
    const now = nowTs();
    const today = Math.floor((now + 7 * 3600) / 86400);

    const st = load_feature_state(conn, player_id, "v600_guildfb", () => ({
        GuildFbInfo: {
            DailyFightCount: 0, // USED fights today (Lua: 2 + DailyBuyCount - DailyFightCount)
            DailyBuyCount: 0,
            Score: 0,
            FirstReward: [],
            ChapterReward: [],
            day: today,
        },
        UsePointsList: [],
    }));
    const info = st.GuildFbInfo || (st.GuildFbInfo = { DailyFightCount: 0, DailyBuyCount: 0, Score: 0, FirstReward: [], ChapterReward: [], day: today });
    if (Number(info.day ?? -1) !== today) {
        info.day = today;
        info.DailyFightCount = 0;
        info.DailyBuyCount = 0;
    } else if (info.FightCount === 5 && Number(info.DailyFightCount) === 5 && Number(info.Score || 0) === 0) {
        // Migrate old schema default (FightCount: 5 meaning remaining) cleanly
        info.DailyFightCount = 0;
        delete info.FightCount;
    }
    info.DailyFightCount = Math.max(0, Number(info.DailyFightCount || 0));
    info.DailyBuyCount = Math.max(0, Number(info.DailyBuyCount || 0));

    if (method === "getinfo") {
        return ok({ GlobalGuildFbInfo: sharedFb, GuildFbInfo: info });
    }

    if (method === "buycount") {
        const times = Math.max(1, Math.min(20, _int_arg(args, 0, 1)));
        const curBought = Number(info.DailyBuyCount || 0);
        const firstPriceCount = curBought === 0 ? 1 : 0;
        const totalDiamond = firstPriceCount * 100 + Math.max(0, times - firstPriceCount) * 200;
        if (!temp_unlimited_config.is_unlimited()) {
            const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", totalDiamond);
            if (!okSpend) return err(`Không đủ ${totalDiamond} Kim Cương để mua lượt Phó Bản Công Hội`);
            info.DailyBuyCount = curBought + times;
            save_feature_state(conn, player_id, "v600_guildfb", st);
            return ok({ GuildFbInfo: info }, spendAv);
        }
        info.DailyBuyCount = curBought + times;
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({ GuildFbInfo: info });
    }

    if (method === "getfightinfo") {
        const chapterId = _int_arg(args, 0, sharedFb.ChapterId);
        if (!(guildLv >= GUILD_FB_CHAPTERS[chapterId]?.needGuildLv)) {
            return err("Công Hội chưa đủ cấp để vào chương này");
        }
        const nodeId = _int_arg(args, 1, sharedFb.NodeList[0]?.NodeId || 11);
        const specs = GUILD_FB_NODES_BY_CHAPTER[chapterId] || GUILD_FB_NODES_BY_CHAPTER[sharedFb.ChapterId] || [];
        const nodeSpec = specs.find((s) => s.nodeId === nodeId);
        if (!nodeSpec) return err("Ải Phó Bản Công Hội không hợp lệ");
        const remCount = 2 + info.DailyBuyCount - info.DailyFightCount;
        if (!temp_unlimited_config.is_unlimited() && remCount <= 0) {
            return err("Hôm nay đã hết lượt khiêu chiến Phó Bản Công Hội");
        }
        const totalHp = GUILD_FB_NODE_TOTAL_HP[nodeId] || 1000000;
        const nRow = sharedFb.NodeList.find((n) => Number(n.NodeId) === nodeId);
        if (nRow && Number(nRow.HpPercent ?? 100) <= 0) {
            return err("Ải này đã bị tiêu diệt");
        }
        const remHp = Math.max(1, Math.round((totalHp * Number(nRow?.HpPercent ?? 100)) / 100));
        const fightObj = rpc_economy_shops._round32g_fight_info(conn, player_id, ctx, nodeSpec.npc, remHp, false, true, "guildfb", nodeId);
        return ok({ FightInfo: fightObj });
    }

    if (method === "fight") {
        const chapterId = _int_arg(args, 0, sharedFb.ChapterId);
        if (!(guildLv >= GUILD_FB_CHAPTERS[chapterId]?.needGuildLv)) {
            return err("Công Hội chưa đủ cấp để vào chương này");
        }
        const nodeId = _int_arg(args, 1, sharedFb.NodeList[0]?.NodeId || 11);
        const remCount = 2 + info.DailyBuyCount - info.DailyFightCount;
        if (!temp_unlimited_config.is_unlimited() && remCount <= 0) {
            return err("Đã hết lượt khiêu chiến Phó Bản Công Hội hôm nay");
        }
        if (chapterId !== sharedFb.ChapterId) {
            return err("Chương Phó Bản không đồng bộ, vui lòng tải lại");
        }
        const node = sharedFb.NodeList.find((n) => Number(n.NodeId) === nodeId);
        if (!node) return err("Ải Phó Bản không hợp lệ");
        if (Number(node.HpPercent ?? 100) <= 0) {
            return err("Ải này đã bị tiêu diệt");
        }

        if (!temp_unlimited_config.is_unlimited()) {
            info.DailyFightCount += 1;
        }
        const specs = GUILD_FB_NODES_BY_CHAPTER[sharedFb.ChapterId] || [];
        const nodeSpec = specs.find((s) => s.nodeId === nodeId);
        const ptsGain = nodeSpec ? nodeSpec.points : 3;
        info.Score = Number(info.Score || 0) + ptsGain;
        sharedFb.Score = Number(sharedFb.Score || 0) + ptsGain;
        // điểm tuần để xếp hạng, nhớ ai đã đánh để chia quà
        addWeek(conn, GFB_WEEK, now, String(myGuild.Id), ptsGain, { GuildId: String(myGuild.Id), GuildName: String(myGuild.Name || "Công Hội"), GuildLv: guildLv }, String(player_id));

        const totalHp = GUILD_FB_NODE_TOTAL_HP[nodeId] || 1000000;
        const curPct = Math.max(0, Math.min(100, Number(node.HpPercent ?? 100)));
        const remHp = Math.max(1, Math.round((totalHp * curPct) / 100));
        const pSnap = _get_player_snapshot(conn, player_id);
        const maxSaneDmg = Math.max(50000, Math.min(remHp, Math.floor(Math.max(10000, Number(pSnap.FAP || 50000)) * 5)));
        const rawClientDmg = Number(args?.[4] ?? 0);
        const dmg = Number.isFinite(rawClientDmg) && rawClientDmg > 0
            ? Math.min(remHp, maxSaneDmg, Math.max(1, Math.trunc(rawClientDmg)))
            : Math.min(remHp, Math.max(10000, Math.floor(maxSaneDmg * 0.6)));
        const nextPct = ((remHp - dmg) / totalHp) * 100;
        if (!sharedFb.DamageByPlayer || typeof sharedFb.DamageByPlayer !== "object") sharedFb.DamageByPlayer = {};
        sharedFb.DamageByPlayer[String(player_id)] = Number(sharedFb.DamageByPlayer[String(player_id)] || 0) + dmg;

        node.HpPercent = nextPct;
        if (node.HpPercent === 0) node.IsPass = 1;
        _ensure_guild_fb_shared(myGuild);
        mp.saveGuildRegistry(conn, sid, reg);

        const reward = [
            parse_resource_str_to_reward(`${nodeSpec?.dekaronReward || "1113,0,250"}||1605,16050095,20`),
        ];
        const av = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({
            IsSuccess: "True",
            HurtValue: dmg,
            Points: ptsGain,
            Damage: dmg,
            Score: info.Score,
            GuildFbInfo: info,
            GlobalGuildFbInfo: sharedFb,
            BaseGetGameResourceList: reward,
        }, av);
    }

    if (method === "reward") {
        const chapterId = _int_arg(args, 0, 1);
        const rewardType = _int_arg(args, 1, 1);
        const chSpec = GUILD_FB_CHAPTERS[chapterId];
        if (!chSpec) return err("Chương Phó Bản không hợp lệ");
        if (!(guildLv >= chSpec.needGuildLv)) return err("Công Hội chưa đủ cấp để nhận thưởng chương này");
        const isCleared = chapterId < sharedFb.ChapterId || (
            chapterId === sharedFb.ChapterId && sharedFb.NodeList.every((n) => Number(n.IsPass || 0) === 1)
        );
        if (!isCleared) return err("Công Hội chưa vượt qua chương này");
        const listKey = rewardType === 1 ? "FirstReward" : "ChapterReward";
        if (!Array.isArray(info[listKey])) info[listKey] = [];
        if (info[listKey].map(Number).includes(chapterId)) return err("Phần thưởng này đã được nhận");
        info[listKey].push(chapterId);
        const rewardStr = rewardType === 1 ? chSpec.firstReward : chSpec.clearanceReward;
        const reward = [parse_resource_str_to_reward(rewardStr)];
        const av = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({ GuildFbInfo: info, BaseGetGameResourceList: reward }, av);
    }

    if (method === "getpointsrewardinfo") {
        const score = _int_arg(args, 0, 25);
        const used = Array.isArray(st.UsePointsList) ? st.UsePointsList.map(Number) : [];
        let rewardStatus = 0;
        if (GUILD_FB_POINTS_MILESTONES.has(score)) {
            if (used.includes(score)) rewardStatus = 2;
            else if (Number(sharedFb.Score || 0) >= score) rewardStatus = 1;
        }
        return ok({
            RewardStatus: rewardStatus,
            GuildFbPointsRewardInfo: [],
            UsePointsList: used,
        });
    }

    if (method === "lotterypointsreward") {
        const score = _int_arg(args, 0, 25);
        if (!GUILD_FB_POINTS_MILESTONES.has(score)) return err("Mốc điểm Phó Bản không hợp lệ");
        if (Number(sharedFb.Score || 0) < score) return err(`Chưa đạt mốc ${score} điểm Phó Bản Công Hội`);
        if (!Array.isArray(st.UsePointsList)) st.UsePointsList = [];
        if (st.UsePointsList.map(Number).includes(score)) return err("Mốc điểm này đã rút thưởng rồi");
        st.UsePointsList.push(score);
        const qty = Math.min(200, Math.max(20, Math.floor(score * 1.2)));
        const reward = [parse_resource_str_to_reward(`1605,16050034,${qty}`)];
        const av = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb", st);
        return ok({
            RewardStatus: 2,
            GuildFbPointsRewardInfo: [],
            UsePointsList: st.UsePointsList,
            RewardIndex: 1,
            BaseGetGameResourceList: reward,
        }, av);
    }

    return null;
}

function _handle_guild_fb_shop_shared(conn, player_id, method, args, ctx) {
    const sid = mp.getPlayerServerId(conn, player_id);
    const { guild: myGuild } = mp.getPlayerGuild(conn, player_id, sid);
    const today = Math.floor((nowTs() + 25200) / 86400);
    const st = load_feature_state(conn, player_id, "v600_guildfb_shop", () => ({
        day: today,
        bought: {},
    }));
    if (Number(st.day ?? -1) !== today || !st.bought || typeof st.bought !== "object") {
        st.day = today;
        st.bought = {};
    }
    const buildList = () => _GUILDFB_SHOP_ITEMS.map((spec) => _build_guild_fb_shop_row(spec, st.bought[String(spec.Id)] || 0));

    if (method === "getguildfbshopbuylist") {
        return ok({ GuildFbShopInfo: buildList() });
    }
    if (method === "guildfbshopbuy") {
        if (!myGuild) return err("Bạn cần gia nhập Công Hội");
        const id = _int_arg(args, 0, 1);
        const count = Math.max(1, Math.min(99, _int_arg(args, 1, 1)));
        const spec = _GUILDFB_SHOP_ITEMS.find((i) => i.Id === id);
        if (!spec) return err("Vật phẩm không tồn tại");
        const guildLv = Math.max(1, Number(myGuild.Lv || 1));
        if (guildLv < spec.NeedGuildLv) return err(`Cần Công Hội đạt cấp ${spec.NeedGuildLv}`);
        const bought = Number(st.bought[String(id)] || 0);
        if (spec.DailyNum > 0 && bought + count > spec.DailyNum) {
            return err("Đã đạt giới hạn đổi hôm nay");
        }
        const costEntry = _parse_res_entry(spec.Use);
        const costTotal = Math.max(1, costEntry.Count) * count;
        const avatarOut = {};
        if (!temp_unlimited_config.is_unlimited()) {
            const gRow = conn.execute(
                "SELECT num FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
                [player_id, costEntry.ModelId],
            ).fetchone();
            const ownMedal = Number(gRow?.num ?? gRow?.[0] ?? 0);
            if (ownMedal < costTotal) {
                return err("Không đủ Huy Chương Phó Bản Công Hội");
            }
            if (typeof ctx?.upsert_player_goods === "function") {
                const gArr = ctx.upsert_player_goods(conn, player_id, "props", costEntry.ModelId, -costTotal);
                if (Array.isArray(gArr) && gArr.length) avatarOut.GoodsInfo = { [String(costEntry.ModelId)]: gArr };
            }
        }
        st.bought[String(id)] = bought + count;
        const outEntry = _parse_res_entry(spec.OutResource);
        const reward = [parse_resource_str_to_reward(`${outEntry.ResourceTypeSub},${outEntry.ModelId},${outEntry.Count * count}`)];
        const grantAv = _safe_grant(conn, player_id, reward, ctx);
        save_feature_state(conn, player_id, "v600_guildfb_shop", st);
        return ok({ BaseGetGameResourceList: reward, GuildFbShopInfo: buildList() }, mergeAvatars(avatarOut, grantAv));
    }
    return null;
}

function _handle_guild_fb_rank_shared(conn, player_id, method) {
    if (method !== "getguildfbfullranklist") return null;
    const sid = mp.getPlayerServerId(conn, player_id);
    const reg = mp.loadGuildRegistry(conn, sid);
    const serverName = mp.getServerName(sid);
    const s = syncWeek(conn, GFB_WEEK, nowTs());
    const ranked = weekRanked(s.Rows).map((r) => {
        const guild = reg.guilds?.[r.Id] || {};
        return {
            Rank: r.Rank,
            GuildId: String(r.Id || ""),
            GuildName: String(guild.Name || r.GuildName || "Công Hội"),
            GuildLv: Math.max(1, Number(guild.Lv || r.GuildLv || 1)),
            Zone: serverName,
            ServerName: serverName,
            Score: Number(r.Score || 0)
        };
    });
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
            GuildLv: Math.max(1, Number(g.Lv || 1)),
            LeaderName: String(g.LeaderName || "Bang Chủ"),
            Zone: serverName,
            ServerName: serverName,
            FAP: Math.max(50000, totalFap || Number(g.FAP || 100000)),
            Score: Math.max(1000, Number(g.GuildFundTotal || g.Fund || 1000)),
            IsHaveMember: true,
        };
    });
    const bots = [
        { GuildId: "guild-bot-2", GuildName: "Tây Quốc Yêu Tộc", GuildLv: 5, LeaderName: "Sesshomaru", Zone: serverName, ServerName: serverName, FAP: 180000, Score: 2800, IsHaveMember: true },
        { GuildId: "guild-bot-3", GuildName: "Bách Quỷ Dạ Hành", GuildLv: 4, LeaderName: "Naraku", Zone: serverName, ServerName: serverName, FAP: 140000, Score: 2100, IsHaveMember: true },
        { GuildId: "guild-bot-4", GuildName: "Thất Nhân Bang", GuildLv: 3, LeaderName: "Bankotsu", Zone: serverName, ServerName: serverName, FAP: 110000, Score: 1500, IsHaveMember: true },
    ];
    for (const b of bots) {
        if (guilds.length >= 4) break;
        if (!guilds.some((g) => g.GuildId === b.GuildId)) guilds.push(b);
    }
    if (guilds.length % 2 === 1) {
        guilds.push({
            GuildId: `guild-bot-pad-${guilds.length + 1}`,
            GuildName: "Ảo Ảnh Đao Bang",
            GuildLv: 2,
            LeaderName: "Kikyo",
            Zone: serverName,
            ServerName: serverName,
            FAP: 90000,
            Score: 1200,
            IsHaveMember: true,
        });
    }
    guilds.sort((a, b) => b.Score - a.Score || b.FAP - a.FAP);
    const myGuildId = myGuild ? String(myGuild.Id) : "";
    return { reg, guilds, serverName, myGuildId, myGuildName: myGuild ? String(myGuild.Name) : "" };
}

// Có vòng nào tới giờ đánh hoặc tuần nào đã hết mà chưa chốt
export function guildWarDue(conn, sid, now) {
    const shared = mp.loadSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", () => ({}));
    if (typeof shared.Season !== "number") return false;
    if (shared.Season !== gwar.seasonOf(now)) return true;
    const past = gwar.pastRounds(shared.Season, now);
    for (const r of past) {
        const hasOutcome = Object.keys(shared.Outcomes || {}).some((k) => k.startsWith(`${r}:`));
        if (!hasOutcome) return true;
    }
    return false;
}

export function openGuildWar(conn, sid) {
    const { reg, guilds, serverName } = _build_warfare_roster(conn, sid, null);
    const shared = mp.loadSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", () => ({
        TeamsByGuild: {},
        InspiresByGuild: {},
        BetCounts: {},
    }));
    if (!shared.TeamsByGuild || typeof shared.TeamsByGuild !== "object") shared.TeamsByGuild = {};
    if (!shared.InspiresByGuild || typeof shared.InspiresByGuild !== "object") shared.InspiresByGuild = {};
    if (!shared.BetCounts || typeof shared.BetCounts !== "object") shared.BetCounts = {};
    if (!shared.Outcomes || typeof shared.Outcomes !== "object") shared.Outcomes = {};
    if (!shared.History || typeof shared.History !== "object") shared.History = {};

    const now = nowTs();
    const season = gwar.seasonOf(now);
    const guildMap = new Map(guilds.map((g) => [g.GuildId, g]));

    // Cặp đấu cố định cả tuần theo Roster đã chốt
    const getRosterGuilds = (rosterList) => {
        return (rosterList || []).map((r) => {
            const existing = guildMap.get(r.GuildId);
            if (existing) return existing;
            return {
                GuildId: r.GuildId,
                GuildName: r.GuildName,
                GuildLv: 1,
                LeaderName: "",
                Zone: serverName,
                ServerName: serverName,
                FAP: 0,
                Score: 0,
                IsHaveMember: false,
            };
        });
    };

    let rosterGuilds = getRosterGuilds(shared.Roster);

    // Ghép cặp trận đấu theo gwar.pairRound dựa trên danh sách bang chiến
    const buildRoundMatches = (round) => {
        const pairs = gwar.pairRound((shared.Roster || []).map((r) => r.GuildId), shared.Outcomes, round);
        const rMap = new Map(rosterGuilds.map((g) => [g.GuildId, g]));
        return pairs.map(([id1, id2], idx) => {
            const g1 = rMap.get(id1) || { GuildId: id1, GuildName: "", FAP: 0 };
            const g2 = rMap.get(id2) || { GuildId: id2, GuildName: "", FAP: 0 };
            return {
                BattleId: `gw-s${sid}-r${round}-m${idx + 1}`,
                GuildId1: g1.GuildId,
                GuildName1: g1.GuildName,
                GuildId2: g2.GuildId,
                GuildName2: g2.GuildName,
                FAP1: g1.FAP,
                FAP2: g2.FAP,
            };
        });
    };

    const enrichTeamSlots = (gid) => {
        if (!gid) return [];
        // Tạo 12 bot nếu là hội máy
        if (String(gid).startsWith("guild-bot-")) {
            const botGuild = guilds.find((g) => g.GuildId === gid) || rosterGuilds.find((g) => g.GuildId === gid);
            const botLeader = botGuild?.LeaderName || "Chiến Binh 1";
            const botFap = Math.max(1000, Math.trunc(Number(botGuild?.FAP || 0) / 12));
            const botMembers = [];
            const botNames = new Map();
            for (let n = 1; n <= 12; n += 1) {
                const pid = `${gid}-p${n}`;
                const name = n === 1 ? botLeader : `Chiến Binh ${n}`;
                botMembers.push({ PlayerId: pid, FAP: botFap });
                botNames.set(pid, name);
            }
            const lineup = gwar.defaultLineup(botMembers);
            return lineup.map((s) => ({
                ArmyType: s.ArmyType,
                LocationId: s.LocationId,
                PlayerId: s.PlayerId,
                PlayerName: botNames.get(s.PlayerId) || `Chiến Binh ${s.PlayerId}`,
                HeadImageId: 12010004,
                FashionId: 0,
                FashionModelId: 0,
                PVPInterLv: 1,
                FAP: botFap,
            }));
        }

        const members = reg.guilds?.[gid]?.Members;
        const memberSet = new Set((Array.isArray(members) ? members : []).map((m) => String(m.PlayerId || m.Id)));
        const raw = shared.TeamsByGuild[gid];
        let flatRows = [];
        if (Array.isArray(raw)) {
            if (raw.some((x) => x && Object.prototype.hasOwnProperty.call(x, "Members"))) {
                for (const row of raw) {
                    const army = Math.max(1, Math.min(3, Number(row.ArmyType || 1)));
                    (Array.isArray(row.Members) ? row.Members : []).slice(0, 4).forEach((pid, idx) => {
                        flatRows.push({ ArmyType: army, LocationId: idx + 1, PlayerId: String(pid) });
                    });
                }
            } else {
                flatRows = raw
                    .filter((x) => x && (x.PlayerId || x.Id))
                    .map((x) => ({
                        ArmyType: Math.max(1, Math.min(3, Number(x.ArmyType || 1))),
                        LocationId: Math.max(1, Math.min(4, Number(x.LocationId || 1))),
                        PlayerId: String(x.PlayerId || x.Id),
                    }));
            }
        }
        let lineup = flatRows.length > 0 ? gwar.cleanLineup(flatRows, memberSet) : [];
        if (!lineup || lineup.length === 0) {
            const liveCards = mp.getSocialPlayerCardsBatch(conn, [...memberSet]);
            const memberList = (Array.isArray(members) ? members : []).map((m) => {
                const id = String(m.PlayerId || m.Id);
                return {
                    PlayerId: id,
                    FAP: Number(liveCards.get(id)?.FAP ?? m.FAP ?? 0),
                };
            });
            lineup = gwar.defaultLineup(memberList);
        }
        const cardsMap = mp.getSocialPlayerCardsBatch(conn, lineup.map((s) => s.PlayerId));
        const memberMap = new Map((Array.isArray(members) ? members : []).map((m) => [String(m.PlayerId || m.Id), m]));
        return lineup.map((s) => {
            const c = cardsMap.get(s.PlayerId);
            const m = memberMap.get(s.PlayerId);
            const fap = c && c.FAP ? Number(c.FAP) : (m && m.FAP ? Number(m.FAP) : 1000);
            return {
                ArmyType: s.ArmyType,
                LocationId: s.LocationId,
                PlayerId: s.PlayerId,
                PlayerName: c ? c.Name : (m && (m.Name || m.PlayerName) ? (m.Name || m.PlayerName) : `Chiến Binh ${s.PlayerId.slice(0, 4)}`),
                HeadImageId: c ? (c.HeadImageId || 12010004) : 12010004,
                FashionId: c ? (c.FashionModelId || 0) : 0,
                FashionModelId: c ? (c.FashionModelId || 0) : 0,
                PVPInterLv: 1,
                FAP: fap,
            };
        });
    };

    const cheersOf = (gid) => {
        if (!gid || String(gid).startsWith("guild-bot-")) {
            return { 1: 0, 2: 0, 3: 0 };
        }
        const list = shared.InspiresByGuild[gid];
        const res = { 1: 0, 2: 0, 3: 0 };
        if (Array.isArray(list)) {
            for (const r of list) {
                const army = Number(r.ArmyType || 1);
                if (res[army] !== undefined) {
                    res[army] = Number(r.InspireCount ?? r.Lv ?? 0);
                }
            }
        }
        return res;
    };

    const teamCache = new Map();
    const teamOf = (gid) => {
        const k = String(gid);
        if (teamCache.has(k)) return teamCache.get(k);
        const team = { slots: enrichTeamSlots(gid), cheers: cheersOf(gid) };
        teamCache.set(k, team);
        return team;
    };

    const compactSlots = (slots) =>
        (slots || []).map((s) => ({
            ArmyType: s.ArmyType,
            LocationId: s.LocationId,
            PlayerId: s.PlayerId,
            PlayerName: s.PlayerName,
            HeadImageId: s.HeadImageId,
            FashionModelId: s.FashionModelId ?? s.FashionId ?? 0,
            FAP: s.FAP,
        }));

    const resolveOutcome = (round, match) => {
        const key = `${round}:${match.BattleId}`;
        if (shared.Outcomes[key]) return shared.Outcomes[key];
        const t1 = teamOf(match.GuildId1);
        const t2 = teamOf(match.GuildId2);
        const r = gwar.rollWar(t1, t2, Math.random);
        const winGid = r.winA ? match.GuildId1 : match.GuildId2;
        const res = {
            WinGuildId: winGid,
            P1: r.p,
            GuildId1: match.GuildId1,
            GuildId2: match.GuildId2,
            Armies: r.armies,
            Fights: r.fights,
            Teams: [compactSlots(t1.slots), compactSlots(t2.slots)],
        };
        shared.Outcomes[key] = res;
        return res;
    };

    const settleRounds = (targetSeason, roundsToSettle) => {
        let changed = false;
        for (const round of (roundsToSettle || [])) {
            const matches = buildRoundMatches(round);
            for (const m of matches) {
                const key = `${round}:${m.BattleId}`;
                if (!shared.Outcomes[key]) {
                    resolveOutcome(round, m);
                    changed = true;
                }
            }
        }
        if (changed) {
            mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);
        }
    };

    // Chấm dứt mùa cũ, lưu lịch sử và reset sang mùa mới
    if (shared.Season !== season) {
        if (typeof shared.Season === "number" && Array.isArray(shared.Roster)) {
            settleRounds(shared.Season, gwar.ROUNDS);
            const oldSeason = shared.Season;
            const hist = {};
            for (const round of gwar.ROUNDS) {
                for (const m of buildRoundMatches(round)) {
                    const outcome = shared.Outcomes[`${round}:${m.BattleId}`];
                    if (outcome) {
                        const p1 = Number(Number(outcome.P1 ?? 0.5).toFixed(4));
                        const p2 = Number((1 - p1).toFixed(4));
                        const won1 = outcome.WinGuildId === m.GuildId1 ? 1 : 0;
                        const won2 = outcome.WinGuildId === m.GuildId2 ? 1 : 0;
                        hist[`${round}:${m.GuildId1}`] = [won1, p1];
                        hist[`${round}:${m.GuildId2}`] = [won2, p2];
                    }
                }
            }
            shared.History[oldSeason] = hist;
            for (const s of Object.keys(shared.History)) {
                if (Number(s) < season - 8) {
                    delete shared.History[s];
                }
            }
            // Kết toán trao quà thứ hạng cho thành viên các bang
            const ranks = gwar.seasonRanks((shared.Roster || []).map((r) => r.GuildId), shared.Outcomes);
            const members = {};
            for (const g of Object.values(reg.guilds || {})) {
                const rank = ranks[String(g.Id || g.GuildId || "")];
                if (rank && Array.isArray(g.Members)) {
                    for (const m of g.Members) {
                        if (Number(m.JoinTime || 0) <= gwar.roundCutoff(oldSeason, 2)) {
                            members[String(m.PlayerId || m.Id)] = rank;
                        }
                    }
                }
            }
            shared.RankPay = shared.RankPay || {};
            shared.RankPay[oldSeason] = { Members: members };
            for (const s of Object.keys(shared.RankPay)) {
                if (Number(s) < season - 4) {
                    delete shared.RankPay[s];
                }
            }
            shared.InspiresByGuild = {};
        }
        shared.Outcomes = {};
        shared.BetCounts = {};
        shared.Roster = guilds.map((g) => ({ GuildId: g.GuildId, GuildName: g.GuildName }));
        shared.Season = season;
        delete shared.OutcomeWeek;
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);
    }

    if (!Array.isArray(shared.Roster)) {
        shared.Roster = guilds.map((g) => ({ GuildId: g.GuildId, GuildName: g.GuildName }));
    }
    rosterGuilds = getRosterGuilds(shared.Roster);
    settleRounds(season, gwar.pastRounds(season, now));

    return { reg, guilds, serverName, shared, now, season, guildMap, rosterGuilds, buildRoundMatches, enrichTeamSlots, teamCache, teamOf };
}

function _handle_guild_warfare_shared(conn, player_id, moduleName, method, args, ctx) {
    const sid = mp.getPlayerServerId(conn, player_id);
    const { guild: myGuild } = mp.getPlayerGuild(conn, player_id, sid);
    const myGuildId = myGuild ? String(myGuild.Id) : "";
    const { reg, guilds, serverName, shared, now, season, guildMap, rosterGuilds, buildRoundMatches, enrichTeamSlots, teamCache, teamOf } = openGuildWar(conn, sid);

    const getGuildInspire = (gid) => {
        if (!Array.isArray(shared.InspiresByGuild[gid])) {
            shared.InspiresByGuild[gid] = [
                { ArmyType: 1, InspireCount: 0, By: [] },
                { ArmyType: 2, InspireCount: 0, By: [] },
                { ArmyType: 3, InspireCount: 0, By: [] },
            ];
        }
        return shared.InspiresByGuild[gid].map((r) => {
            const by = Array.isArray(r.By) ? r.By : [];
            const count = Number(r.InspireCount ?? r.Lv ?? 0);
            return {
                ArmyType: Number(r.ArmyType || 1),
                InspireCount: count,
                IfInspire: by.includes(String(player_id)),
                BuffR: count * 1000,
            };
        });
    };

    const pState = load_feature_state(conn, player_id, "v600_guildpvp", () => ({
        TotalMoney: 0,
        BattleBetInfo: [],
    }));
    if (!Array.isArray(pState.BattleBetInfo)) pState.BattleBetInfo = [];

    const betSeason = (b) => (Number.isInteger(b?.Season) ? b.Season : gwar.seasonOf(Number(b?.Time || 0)));

    if (pState.Season !== season) {
        pState.BattleBetInfo = pState.BattleBetInfo.filter((b) => !b.Settled || betSeason(b) === season);
        pState.Season = season;
        delete pState.Week;
        save_feature_state(conn, player_id, "v600_guildpvp", pState);
    }

    const callerMember = myGuild?.Members?.find((m) => String(m.PlayerId || m.Id) === String(player_id));
    const callerRank = callerMember ? part1._post_id_to_rank(callerMember.PostId ?? callerMember.Post ?? 4) : 4;
    const oppGuild = guilds.find((g) => g.GuildId !== myGuildId) || guilds[1] || guilds[0];
    const key = `${moduleName}.${method}`;

    if (key === "globalguildwarfarerank.gettotalinfo") {
        const round = _int_arg(args, 0, 32);
        const matches = buildRoundMatches(round).map((m) => ({
            ...m,
            WinGuildId: shared.Outcomes[`${round}:${m.BattleId}`]?.WinGuildId || "",
        }));
        // Sắp xếp TotalGuildInfo theo thứ tự xuất hiện của các cặp đấu trong vòng
        const rgMap = new Map(rosterGuilds.map((g) => [g.GuildId, g]));
        const orderedGuilds = [];
        for (const m of matches) {
            if (m.GuildId1 && rgMap.has(m.GuildId1)) orderedGuilds.push(rgMap.get(m.GuildId1));
            if (m.GuildId2 && rgMap.has(m.GuildId2)) orderedGuilds.push(rgMap.get(m.GuildId2));
        }
        return ok({
            Round: round,
            IsBet: pState.BattleBetInfo.some((b) => Number(b.Round) === round && betSeason(b) === season),
            GuildInBattle: Boolean(myGuildId && shared.Roster.some((r) => r.GuildId === myGuildId)),
            TotalGuildInfo: orderedGuilds,
            Result: matches,
            Matches: matches,
        });
    }

    if (key === "globalguildwarfarerank.getbattleinfo" || key === "globalguildwarfarerank.getbattledetail") {
        const fightRound = _int_arg(args, 0, 32);
        const targetGid = _str_arg(args, 1, myGuildId || oppGuild?.GuildId || "") || myGuildId || oppGuild?.GuildId || "";
        const roundMatches = buildRoundMatches(fightRound);
        const curMatch = roundMatches.find((m) => m.GuildId1 === targetGid || m.GuildId2 === targetGid) || roundMatches[0];
        const g1 = rosterGuilds.find((g) => g.GuildId === curMatch.GuildId1) || { GuildId: curMatch.GuildId1, GuildName: curMatch.GuildName1, Zone: serverName };
        const g2 = rosterGuilds.find((g) => g.GuildId === curMatch.GuildId2) || { GuildId: curMatch.GuildId2, GuildName: curMatch.GuildName2, Zone: serverName };
        const outcome = shared.Outcomes[`${fightRound}:${curMatch.BattleId}`];
        let m1;
        let m2;
        let battleInfo;
        if (outcome) {
            m1 = (outcome.Teams?.[0] || []).map((s) => ({ ...s, FashionId: s.FashionModelId ?? 0, PVPInterLv: 1 }));
            m2 = (outcome.Teams?.[1] || []).map((s) => ({ ...s, FashionId: s.FashionModelId ?? 0, PVPInterLv: 1 }));
            battleInfo = Array.isArray(outcome.Fights) ? outcome.Fights : [];
        } else {
            m1 = enrichTeamSlots(curMatch.GuildId1);
            m2 = enrichTeamSlots(curMatch.GuildId2);
            battleInfo = [];
        }
        return ok({
            BattleId: curMatch.BattleId,
            GuildId1: curMatch.GuildId1,
            GuildName1: curMatch.GuildName1,
            GuildId2: curMatch.GuildId2,
            GuildName2: curMatch.GuildName2,
            WinGuildId: outcome ? outcome.WinGuildId : "",
            GuildMembersInfo: [
                { GuildId: curMatch.GuildId1, GuildName: curMatch.GuildName1, Zone: g1.Zone || serverName, Member: JSON.stringify(m1) },
                { GuildId: curMatch.GuildId2, GuildName: curMatch.GuildName2, Zone: g2.Zone || serverName, Member: JSON.stringify(m2) },
            ],
            BattleInfo: battleInfo,
        });
    }

    if (key === "globalguildwarfarerank.getteaminfo") {
        return ok({ TeamList: myGuildId ? enrichTeamSlots(myGuildId) : [] });
    }

    if (key === "globalguildwarfarerank.getguildbattlerank") {
        // Sắp xếp thứ hạng theo kết quả thắng thua từ gwar.standings
        const stds = gwar.standings((shared.Roster || []).map((r) => r.GuildId), shared.Outcomes);
        const rgMap = new Map(rosterGuilds.map((g) => [g.GuildId, g]));
        return ok({
            Rank: stds.map((st, idx) => {
                const g = rgMap.get(st.GuildId) || {};
                return {
                    Rank: idx + 1,
                    ...g,
                    Name: g.LeaderName || "",
                    Score: st.Wins,
                };
            }),
        });
    }

    if (key === "globalguildwarfareteam.getguildbattleteam") {
        const targetGid = _str_arg(args, 0, myGuildId) || myGuildId;
        return ok({
            GuildBattleTeam: {
                GuildId: targetGid,
                PlayerInfo: targetGid ? enrichTeamSlots(targetGid) : [],
            },
        });
    }

    if (key === "globalguildwarfareteam.alterguildbattleteam") {
        if (!myGuild) return err("Bạn chưa gia nhập Công Hội");
        const targetGid = _str_arg(args, 0, myGuildId) || myGuildId;
        if (targetGid !== myGuildId) return err("Không có quyền chỉnh sửa đội hình của Công Hội khác");
        if (callerRank > 3) return err("Chỉ Hội Trưởng, Hội Phó hoặc Tinh Anh mới được bố trí đội hình");
        let teamInfo = _arg(args, 1, null);
        if (typeof teamInfo === "string") {
            try { teamInfo = JSON.parse(teamInfo); } catch { teamInfo = null; }
        }
        if (Array.isArray(teamInfo)) {
            const memberSet = new Set((Array.isArray(myGuild.Members) ? myGuild.Members : []).map((m) => String(m.PlayerId || m.Id)));
            const rawRows = teamInfo
                .filter((x) => x && (x.PlayerId || x.Id))
                .map((x) => ({
                    ArmyType: Math.max(1, Math.min(3, Number(x.ArmyType || 1))),
                    LocationId: Math.max(1, Math.min(4, Number(x.LocationId || 1))),
                    PlayerId: String(x.PlayerId || x.Id),
                }));
            shared.TeamsByGuild[targetGid] = gwar.cleanLineup(rawRows, memberSet);
            teamCache.delete(targetGid);
            mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);
        }
        return ok({
            GuildBattleTeam: {
                GuildId: targetGid,
                PlayerInfo: enrichTeamSlots(targetGid),
            },
        });
    }

    if (key === "guildwarfarebet.getbetinfo") {
        let stateMutated = false;
        let totalPayout = 0;
        const betInfoList = pState.BattleBetInfo.map((b) => {
            const roundVal = Number(b.Round || 32);
            const betGid = String(b.GuildId || "");
            const betDiamonds = Number(b.Money || 200);
            const g = rosterGuilds.find((rg) => rg.GuildId === betGid) || guildMap.get(betGid);
            const s = betSeason(b);
            let odds = b.Odds || 2;

            if (!b.Settled) {
                if (s === season) {
                    const match = buildRoundMatches(roundVal).find(
                        (m) => m.GuildId1 === betGid || m.GuildId2 === betGid
                    );
                    const outcome = match ? shared.Outcomes[`${roundVal}:${match.BattleId}`] : null;
                    if (outcome) {
                        const p1 = Number(outcome.P1 ?? 0.5);
                        const pChosenRaw = outcome.GuildId1 === betGid ? p1 : 1 - p1;
                        const pChosen = Math.min(0.95, Math.max(0.05, pChosenRaw));
                        const payout = Math.min(betDiamonds * 5, Math.floor(betDiamonds * 0.95 / pChosen));
                        b.Odds = Math.min(5, Number((0.95 / pChosen).toFixed(2)));
                        odds = b.Odds;
                        b.Settled = true;
                        const won = outcome.WinGuildId === betGid;
                        b.IsReward = won ? 1 : 0;
                        if (won && !b.Paid) {
                            b.Paid = true;
                            totalPayout += payout;
                        }
                        stateMutated = true;
                    } else if (match) {
                        const p1 = gwar.warP(teamOf(match.GuildId1), teamOf(match.GuildId2));
                        const pChosenRaw = match.GuildId1 === betGid ? p1 : 1 - p1;
                        const pChosen = Math.min(0.95, Math.max(0.05, pChosenRaw));
                        odds = Math.min(5, Number((0.95 / pChosen).toFixed(2)));
                    } else {
                        odds = 2;
                    }
                } else if (s < season) {
                    const h = shared.History?.[s]?.[`${roundVal}:${betGid}`];
                    if (h) {
                        const won = h[0] === 1;
                        const pChosenRaw = Number(h[1] ?? 0.5);
                        const pChosen = Math.min(0.95, Math.max(0.05, pChosenRaw));
                        const payout = Math.min(betDiamonds * 5, Math.floor(betDiamonds * 0.95 / pChosen));
                        b.Odds = Math.min(5, Number((0.95 / pChosen).toFixed(2)));
                        odds = b.Odds;
                        b.Settled = true;
                        b.IsReward = won ? 1 : 0;
                        if (won && !b.Paid) {
                            b.Paid = true;
                            totalPayout += payout;
                        }
                    } else if (!Number.isInteger(b.Season)) {
                        b.Settled = true;
                        b.IsReward = 0;
                        b.Refund = true;
                        if (!b.Paid) {
                            b.Paid = true;
                            totalPayout += betDiamonds;
                        }
                        odds = b.Odds || 2;
                    } else {
                        b.Settled = true;
                        b.IsReward = 0;
                        odds = b.Odds || 2;
                    }
                    stateMutated = true;
                }
            }

            return {
                Round: roundVal,
                Rank: roundVal,
                GuildId: betGid,
                TargetName: g ? g.GuildName : "Công Hội",
                TargetServerName: g ? g.Zone : serverName,
                IsOpen: Boolean(b.Settled),
                IsReward: Boolean(b.Settled) ? Number(b.IsReward || 0) : 0,
                PlayerBetDimonds: `1111,0,${betDiamonds}`,
                BetCount: odds,
            };
        });

        let payoutAv = {};
        if (stateMutated) {
            save_feature_state(conn, player_id, "v600_guildpvp", pState);
        }
        if (totalPayout > 0) {
            payoutAv = _safe_grant(conn, player_id, [{ PlayerAttr: [{ ResourceTypeSub: 1111, Num: totalPayout }] }], ctx) || {};
        }
        return ok({ TotalMoney: Number(pState.TotalMoney || 0), BattleBetInfo: betInfoList }, payoutAv);
    }

    if (key === "guildwarfarebet.bet") {
        const round = _int_arg(args, 0, 32);
        const roundBetCost = { 32: 200, 16: 300, 8: 400, 4: 500, 2: 600 }[round];
        if (!roundBetCost) return err("Vòng đấu đặt cược không hợp lệ");
        const guildId = _str_arg(args, 1, "").trim();
        const betMatch = buildRoundMatches(round).find((match) => match.GuildId1 === guildId || match.GuildId2 === guildId);
        if (!betMatch) {
            return err("Công Hội đặt cược không tồn tại trong vòng đấu");
        }
        if (now >= gwar.roundCutoff(season, round)) {
            return err("Vòng này đã khoá cược lúc 18 giờ");
        }
        // Kiểm tra các vòng trước đã kết thúc hay chưa trước khi cho cược
        const prevUnfinished = (gwar.ROUNDS || []).some((r) => r > round && gwar.roundTime(season, r) > now);
        if (prevUnfinished) {
            return err("Vòng này chưa có cặp đấu, hãy đợi vòng trước đánh xong");
        }
        if (shared.Outcomes && shared.Outcomes[`${round}:${betMatch.BattleId}`]) {
            return err("Trận đấu này đã có kết quả, không thể đặt cược");
        }
        if (pState.BattleBetInfo.some((b) => Number(b.Round) === round && betSeason(b) === season)) {
            return err("Bạn đã đặt cược vòng đấu này rồi");
        }
        let spendAv = {};
        if (!temp_unlimited_config.is_unlimited()) {
            const [okSpend, av] = spend_currency(conn, player_id, "diamond", roundBetCost);
            if (!okSpend) return err(`Không đủ ${roundBetCost} Kim Cương để đặt cược Bang Chiến`);
            spendAv = av;
        }
        pState.TotalMoney = Number(pState.TotalMoney || 0) + roundBetCost;
        pState.BattleBetInfo.push({ Round: round, GuildId: guildId, Money: roundBetCost, Time: now, Season: season });
        shared.BetCounts[guildId] = Number(shared.BetCounts[guildId] || 0) + 1;
        save_feature_state(conn, player_id, "v600_guildpvp", pState);
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);
        return ok({ TotalMoney: pState.TotalMoney, BattleBetInfo: pState.BattleBetInfo }, spendAv);
    }

    if (key === "guildwarfarebet.getbetnuminfo") {
        const g1 = _str_arg(args, 0, myGuildId);
        const g2 = _str_arg(args, 1, oppGuild?.GuildId || "");
        return ok({
            GuildId1Num: Number(shared.BetCounts[g1] || 0),
            GuildId2Num: Number(shared.BetCounts[g2] || 0),
        });
    }

    if (key === "guildwarfareinspireinfo.getguildbattleinspireinfo") {
        return ok({ InspireInfo: myGuildId ? getGuildInspire(myGuildId) : [] });
    }

    if (key === "guildwarfareinspireinfo.guildbattleinspire") {
        if (!myGuild) return err("Bạn chưa gia nhập Công Hội");
        if (callerRank > 3) return err("Chỉ Hội Trưởng, Hội Phó hoặc Tinh Anh mới có quyền cổ vũ");
        const armyType = Math.max(1, Math.min(3, _int_arg(args, 0, 1)));
        const hasUpcomingRound = gwar.ROUNDS.some((rnd) => now < gwar.roundCutoff(season, rnd));
        if (!hasUpcomingRound) return err("Các trận tuần này đã xong, tuần sau hãy Cổ Vũ");
        if (!shared.Roster.some((r) => r.GuildId === myGuildId)) {
            return err("Công Hội của bạn không tham chiến tuần này");
        }
        if (!Array.isArray(shared.InspiresByGuild[myGuildId])) {
            shared.InspiresByGuild[myGuildId] = [
                { ArmyType: 1, InspireCount: 0, By: [] },
                { ArmyType: 2, InspireCount: 0, By: [] },
                { ArmyType: 3, InspireCount: 0, By: [] },
            ];
        }
        const guildInspires = shared.InspiresByGuild[myGuildId];
        const alreadyCheered = guildInspires.some((r) => Array.isArray(r.By) && r.By.includes(String(player_id)));
        if (alreadyCheered) return err("Tuần này bạn đã Cổ Vũ rồi");

        let targetArmy = guildInspires.find((r) => Number(r.ArmyType) === armyType);
        if (!targetArmy) {
            targetArmy = { ArmyType: armyType, InspireCount: 0, By: [] };
            guildInspires.push(targetArmy);
        }
        if (Number(targetArmy.InspireCount || 0) >= gwar.CHEER_MAX) {
            return err("Đội này đã đủ 10 lần Cổ Vũ");
        }

        let spendAv = {};
        if (!temp_unlimited_config.is_unlimited()) {
            const [okSpend, av] = spend_currency(conn, player_id, "diamond", 50);
            if (!okSpend) return err("Không đủ 50 Kim Cương để Cổ Vũ");
            spendAv = av;
        }

        targetArmy.InspireCount = Number(targetArmy.InspireCount || 0) + 1;
        if (!Array.isArray(targetArmy.By)) targetArmy.By = [];
        targetArmy.By.push(String(player_id));
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", shared);

        return ok({ InspireInfo: getGuildInspire(myGuildId) }, spendAv);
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

    const todayKey = Math.floor((nowTs() + 7 * 3600) / 86400);
    const resetDaily = Number(state.Base.ResetDay ?? -1) !== todayKey;
    if (resetDaily) {
        state.Base.ResetDay = todayKey;
        state.Base.FightCount = Math.max(3, Number(state.Base.FightCount || 0));
        state.Base.BuyFightCount = 0;
        state.Base.RefreshCount = 5;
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
            FightAdd: isLeader ? 10 : 0,
            IsLeader: isLeader,
            Status: 1,
        };
    };

    const findMyRoom = () => shared.rooms.find(
        (r) => Array.isArray(r.Members) && r.Members.some((m) => String(m.PlayerId) === pidStr),
    ) || null;

    const leaveOtherRooms = (keepRoom = null) => {
        for (const room of shared.rooms) {
            if (room === keepRoom || !room.Members?.some((m) => String(m.PlayerId) === pidStr)) continue;
            room.Members = room.Members.filter((m) => String(m.PlayerId) !== pidStr);
            if (String(room.LeaderId) === pidStr) {
                const nextLeader = room.Members.find((m) => !mp.isBotPlayerId(m.PlayerId));
                if (nextLeader) {
                    room.LeaderId = String(nextLeader.PlayerId);
                    nextLeader.IsLeader = 1;
                    nextLeader.FightAdd = 10;
                } else {
                    room.Members = [];
                }
            }
            room.Members.forEach((m, idx) => { m.FightOrder = idx + 1; });
        }
        shared.rooms = shared.rooms.filter((r) => r.Members?.length > 0);
    };

    if (method === "getinfo") {
        const myRoom = findMyRoom();
        const team = myRoom?.Members || [];
        if (resetDaily) save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ Info: state.Base, TeamInfo: { TeamInfo: team } });
    }

    if (method === "getmyteaminfo") {
        const myRoom = findMyRoom();
        const team = myRoom?.Members || [];
        const val = { TeamsInfo: team };
        const lastFight = myRoom?.LastFight || state.LastFight;
        if (lastFight) Object.assign(val, lastFight);
        return ok(val);
    }

    if (method === "creatteams") {
        if (shared.rooms.filter((r) => String(r.LeaderId) !== pidStr).length >= 30) {
            return err("Đã đạt giới hạn số đội săn");
        }
        shared.rooms = shared.rooms.filter((r) => String(r.LeaderId) !== pidStr);
        leaveOtherRooms();
        const me = makeMember(player, 1, 1);
        const room = {
            RoomId: nextNumericEntityId("89"),
            LeaderId: pidStr,
            Members: [me],
            LastFight: null,
            CreatedAt: nowTs(),
        };
        shared.rooms.unshift(room);
        mp.saveSharedState(conn, mp.serverScope(sid), "shared_teamhunt", shared);
        state.Team = [...room.Members];
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ TeamInfo: room.Members, TeamsInfo: room.Members });
    }

    if (method === "interteam") {
        const targetRef = _str_arg(args, 0, "").trim();
        const currentRoom = findMyRoom();
        let room = targetRef
            ? shared.rooms.find((r) => String(r.RoomId) === targetRef)
                || shared.rooms.find((r) => String(r.LeaderId) === targetRef)
            : currentRoom || shared.rooms.find((r) => (r.Members || []).length < 3 && String(r.LeaderId) !== pidStr);
        if (targetRef && !room) return err("Không tìm thấy đội săn");
        if (room && (room.Members || []).length >= 3 && !room.Members.some((m) => String(m.PlayerId) === pidStr)) {
            return err("Đội săn đã đầy");
        }
        if (!room && shared.rooms.length >= 30) return err("Đã đạt giới hạn số đội săn");
        leaveOtherRooms(room);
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
            leaveOtherRooms();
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
            if (String(myRoom.LeaderId) !== pidStr) {
                return err("Chỉ đội trưởng mới có quyền trục xuất thành viên");
            }
            if (targetId === pidStr) {
                return err("Đội trưởng không thể tự trục xuất bản thân");
            }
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
        if (myRoom && String(myRoom.LeaderId) !== pidStr) {
            return err("Chỉ đội trưởng mới có quyền đổi thứ tự xuất chiến");
        }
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
        const cnt = Math.max(1, Math.min(20, _int_arg(args, 0, 1)));
        const costDiamond = 50 * cnt;
        const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", costDiamond);
        if (!okSpend) return err(`Không đủ ${costDiamond} Kim Cương để mua lượt Săn Theo Đội`);
        state.Base.FightCount = Math.min(Number.MAX_SAFE_INTEGER, Number(state.Base.FightCount || 0) + cnt);
        state.Base.BuyFightCount = Math.min(Number.MAX_SAFE_INTEGER, Number(state.Base.BuyFightCount || 0) + cnt);
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ FightCount: state.Base.FightCount, BuyFightCount: state.Base.BuyFightCount }, spendAv);
    }

    if (method === "refreshtamhunt") {
        let spendAv = {};
        const curRefresh = Number(state.Base.RefreshCount ?? 5);
        if (curRefresh > 0) {
            state.Base.RefreshCount = curRefresh - 1;
        } else if (!temp_unlimited_config.is_unlimited()) {
            const [okSpend, av] = spend_currency(conn, player_id, "diamond", 20);
            if (!okSpend) return err("Đã hết lượt làm mới miễn phí và không đủ 20 Kim Cương");
            spendAv = av;
        }
        const curIdx = Math.max(0, _TEAMHUNT_PET_IDS.indexOf(Number(state.Base.HuntInfo.PetId || 24010601)));
        state.Base.HuntInfo.PetId = _TEAMHUNT_PET_IDS[(curIdx + 1) % _TEAMHUNT_PET_IDS.length];
        state.Base.HuntInfo.Difficulty = (Number(state.Base.HuntInfo.Difficulty || 1) % 3) + 1;
        state.Base.RewardStr = makeRewardStr(state.Base.HuntInfo.PetId);
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok(state.Base, spendAv);
    }

    if (method === "updateallinviteflag") {
        state.Base.IsAllInviteFlg = _int_arg(args, 0, 0) ? 1 : 0;
        save_feature_state(conn, player_id, "v600_teamhunt", state);
        return ok({ IsAllInviteFlg: state.Base.IsAllInviteFlg });
    }

    if (method === "getfriendsorguildmembers") {
        const inbox = mp.loadFriendInbox(conn, player_id);
        const friendIds = (inbox.friendIds || []).map(String).filter(Boolean);
        const { guild } = mp.getPlayerGuild(conn, player_id, sid);
        const guildMemberIds = (Array.isArray(guild?.Members) ? guild.Members : [])
            .map((m) => String(m.PlayerId))
            .filter((id) => id && id !== pidStr);
        const allIds = [...new Set([...friendIds, ...guildMemberIds])];
        const cardsMap = allIds.length > 0 ? mp.getSocialPlayerCardsBatch(conn, allIds) : new Map();
        const friends = friendIds.map((fid) => cardsMap.get(fid)).filter(Boolean);
        const guildMates = guildMemberIds.map((gid) => cardsMap.get(gid)).filter(Boolean);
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
        let myRoom = findMyRoom();
        if (!myRoom && shared.rooms.length >= 30) return err("Đã đạt giới hạn số đội săn");
        let spendAv = {};
        if (method === "fightforhighmatch") {
            const [okSpend, spent] = spend_currency(conn, player_id, "diamond", 200);
            if (!okSpend) return err("Kim Cương không đủ để ghép đội cao cấp");
            spendAv = spent || {};
        }
        if (!myRoom) {
            myRoom = { RoomId: nextNumericEntityId("89"), LeaderId: pidStr, Members: [makeMember(player, 1, 1)], LastFight: null, CreatedAt: nowTs() };
            shared.rooms.unshift(myRoom);
        }
        const bots = rank_fixtures();
        for (const cand of bots) {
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
        const av = mergeAvatars(spendAv, _safe_grant(conn, player_id, reward, ctx));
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
    "guildfb.getfightinfo",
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
    "globalguildwarfarerank.getbattledetail",
    "globalguildwarfarerank.getteaminfo",
    "globalguildwarfarerank.getguildbattlerank",
    "globalguildwarfareteam.getguildbattleteam",
    "globalguildwarfareteam.alterguildbattleteam",
    "guildwarfarebet.getbetinfo",
    "guildwarfarebet.bet",
    "guildwarfarebet.getbetnuminfo",
    "guildwarfareinspireinfo.getguildbattleinspireinfo",
    "guildwarfareinspireinfo.guildbattleinspire",
    "guildreward.rewars",
    "guildreward.drawgiftbags",
    "pvpinter.getpvpinterinfo",
    "pvpinter.buyfightcount",
    "pvpinter.fightformatch",
    "pvpinter.fightforuping",
    "pvpinter.fightsync",
    "pvpinter.pvpintersync",
    "pvpinter.getpvpinterfightlog",
    "pvpinter.rewardwinbox",
    "pvpintershopinfo.shopinfo",
    "pvpintershopinfo.buyshop",
    "pvpintertop.open",
    "pvpintertop.getowninfo",
    "pvpintertop.bet",
    "pvpintertop.betreward",
    "pvpintertop.getbattlecontent",
    "pvpintertop.syncbattleresult",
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
    "teambattleinfo.fightresult",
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
    // Bọc handler guildreward để chốt mùa cũ trước khi nhận thưởng
    guildreward: (conn, player_id, method, args, ctx) => {
        if (method === "rewars") {
            openGuildWar(conn, mp.getPlayerServerId(conn, player_id));
        }
        return _handle_guild_reward(conn, player_id, method, args, ctx);
    },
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
        return _handle_guild_warfare_shared(conn, player_id, module, method, args, ctx);
    }
    const handler = _MODULE_HANDLERS[module];
    if (!handler) return err("Unsupported RPC");
    return handler(conn, player_id, method, args, ctx);
}
