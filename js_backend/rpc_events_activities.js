import { nowTs, uuid4 } from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as admin_engine from "./admin_engine.js";
import {
  ok,
  err,
  load_feature_state,
  save_feature_state,
  spend_currency,
  grant_reward_list,
} from "./rpc_common.js";

const _HANDLED = new Set([
  "activegift.activegift",
  "cardinfo.getinfo", "cardinfo.activity", "cardinfo.drawbuyreward",
  "cardinfo.drawdailyreward", "daydayfund.invest",
  "globalopencontestrank.getrank", "globalopencontestrank.getactiverank",
  "globalopencontestrank.drawreward", "globalwechatdate.getinfo",
  "limitthebounty.getinfo", "limitthebounty.receivedreward",
  "lvplan.getlvplaninfo", "lvplan.openlvplan", "lvplan.receivelvplan",
  "monthsigninfo.getinfo", "monthsigninfo.drawreward",
  "oldplayer.getinfo", "oldplayer.receivedailyreward",
  "oldplayer.receivebackreward", "oldplayernewserver.getinfo",
  "oldplayernewserver.itemexchange", "oldplayernewserver.receivedoubledomain",
  "oldplayernewserver.receivelvreward", "playercharge.getchargelist",
  "playercharge.confirmorder", "playervit.receivevit", "shareinvite.facebookreceivereward",
  "shareinvite.getwechatactivityconfig", "successtargetinfo.getinfo",
  "successtargetinfo.drawreward", "successtargetinfo.drawtotalreward",
  "successtargetinfo.getexchangeinfo", "successtargetinfo.exchange",
  "swdiamonds.getswdiamondinfo", "swdiamonds.getswdiamondreward",
  "timedcriticalinfo.info", "timedcriticalinfo.reward",
  "timedhopetreeinfo.getinfo", "timedhopetreeinfo.drawreward",
  "timedinfo.getchargedaysinfo", "timedinfo.drawchargedaysreward",
  "timedinfo.getchargesingleinfo", "timedinfo.drawsinglechargereward",
  "timedinfo.getchargetotalinfo", "timedinfo.drawchargetotalreward",
  "timedinfo.getusetotalinfo", "timedinfo.drawusetotalreward",
  "timedinfo.getacumulatedaysrewardinfo", "timedinfo.drawacumulatedaysreward",
  "timedluckdrawinfo.getinfo", "timedluckdrawinfo.luckdraw", "timedmoneytree.getinfo",
  "timedmoneytree.shaketree", "timedmoneytree.drawreward",
  "timedrecruitinfo.gettimedrecruitinfo", "timedrecruitinfo.recruit", "timedrecruitinfo.drawcreditreward", "timedrecruitinfo.drawgoldhero",
  "timedsmashingeggsinfo.getrewardlist",
  "timedsmashingeggsinfo.getsmashingrecord",
  "timedsmashingeggsinfo.smashingeggs", "timedxssbinfo.getinfo",
  "timedxssbinfo.callequip", "timedxssbinfo.receivereward",
  "timesmiaosha.getinfo", "timesmiaosha.receive", "timespike.getinfo",
  "timespike.receivedreward", "traderinfo.buygoods",
  "vipwelfare.getvipwelfare", "vipwelfare.drawvipwelfare",
  "traderinfo.refreshtgoodslist", "wechat.getinfo",
  "wechatgiftbagrecord.getwechatgiftbag", "wechatinfo.getinfo",
  "xhzw.receiverewardforonekey", "xhzw.refreshxhzwrewardlist",
  "yiyuan.join", "yiyuan.drawreward", "zcsf.zcsfinfo", "zcsf.zc",
]);

const _INVALID = "Tham số không hợp lệ";
const _UNAVAILABLE = "Phần thưởng chưa thể nhận";

function _arg(data, index = 0, defaultValue = null) {
  if (!Array.isArray(data) || index < 0 || index >= data.length) {
    return defaultValue;
  }
  return data[index];
}

function _item(data, index = 0) {
  const value = _arg(data, index, {});
  return typeof value === "object" && value !== null ? value : {};
}

function _int(value, defaultValue = 0) {
  try {
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    const num = Number(value);
    if (Number.isNaN(num)) {
      return defaultValue;
    }
    return num;
  } catch {
    return defaultValue;
  }
}

function _state(conn, player_id, feature, initial = null) {
  return load_feature_state(conn, player_id, feature, () => ({ ...(initial ?? {}) }));
}

function _save(conn, player_id, feature, state) {
  save_feature_state(conn, player_id, feature, state);
}

function _player_level(conn, player_id) {
  try {
    const row = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
    return row ? _int(row[0]) : 1;
  } catch {
    return 1;
  }
}

function _reward_entry(resource_type = 1112, amount = 1000, model_id = 0) {
  if (resource_type >= 1500) {
    return { GoodsModelId: model_id, ResourceTypeSub: resource_type, Num: amount };
  }
  return { ResourceTypeSub: resource_type, Num: amount };
}

function _groups(resources) {
  const grouped = {};
  for (const resource of resources) {
    const entry = { ...resource };
    let kind;
    if (entry.HeroModelId !== undefined && entry.ResourceTypeSub === undefined) {
      kind = "Hero";
    } else {
      kind = _int(entry.ResourceTypeSub) >= 1500 ? "Goods" : "PlayerAttr";
    }
    if (!grouped[kind]) grouped[kind] = [];
    grouped[kind].push(entry);
  }
  return Object.keys(grouped).length > 0 ? [grouped] : [];
}

function _claim(conn, player_id, feature, state, resources, ctx, value = null) {
  const groups = _groups(resources);
  const avatar = groups.length > 0 ? grant_reward_list(conn, player_id, groups, ctx) : {};
  const result = { ...(value ?? {}) };
  result.BaseGetGameResourceList = groups;
  _save(conn, player_id, feature, state);
  return ok(result, avatar);
}

function _event_time() {
  const now = nowTs();
  return [now, now + 30 * 86400];
}

function _defaults() {
  return [_reward_entry(1112, 5000), _reward_entry(1111, 20)];
}

function _success_tasks() {
  return apk_full_parity_engine.get_success_target_tasks() ?? [
    { Id: 1, NeedNum: 1, Num: 1, Status: 1, ResourceList: [_reward_entry(1112, 5000)] },
    { Id: 2, NeedNum: 5, Num: 0, Status: 0, ResourceList: [_reward_entry(1111, 50)] },
    { Id: 3, NeedNum: 10, Num: 0, Status: 0, ResourceList: [_reward_entry(1501, 5, 16050001)] },
  ];
}

function _weightedChoice(items, weights) {
  let total = 0;
  for (const w of weights) total += w;
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

export function handle_events_activities_rpc(conn, player_id, key, data, ctx = null) {
  function _claim_res(feature, st, resources, value = null) {
    return _claim(conn, player_id, feature, st, resources, ctx, value);
  }

  if (typeof key !== "string") {
    return null;
  }
  key = key.toLowerCase();
  if (!_HANDLED.has(key)) {
    return null;
  }

  const args = Array.isArray(data) ? data : [];
  const item = _item(args);
  const [now, end_time] = _event_time();

  // Monthly cards (RechargeScene -> CardInfo.GetInfo / Activity / DrawBuyReward / DrawDailyReward).
  if (key.startsWith("cardinfo.")) {
    const feature = "event_card";
    const today = Math.floor(now / 86400);
    let state = _state(conn, player_id, feature, {
      Cards: {
        "1": { CardId: 1, ExpireTime: 0, BuyClaimed: false, DailyDay: -1 },
        "2": { CardId: 2, ExpireTime: 0, BuyClaimed: false, DailyDay: -1 },
      },
    });
    if (!state.Cards || typeof state.Cards !== "object") {
      state.Cards = {
        "1": { CardId: 1, ExpireTime: 0, BuyClaimed: false, DailyDay: -1 },
        "2": { CardId: 2, ExpireTime: 0, BuyClaimed: false, DailyDay: -1 },
      };
    }
    const buildCardList = () =>
      [1, 2].map((cid) => {
        const c = state.Cards[String(cid)] || { CardId: cid, ExpireTime: 0, BuyClaimed: false, DailyDay: -1 };
        const exp = _int(c.ExpireTime, 0);
        const active = exp > now;
        return {
          CardId: cid,
          ExpireTime: exp,
          CanDrawBuyReward: active && !Boolean(c.BuyClaimed),
          CanDrawTodayReward: active && _int(c.DailyDay, -1) !== today,
        };
      });

    if (key === "cardinfo.getinfo") {
      return ok(buildCardList());
    }
    const cardId = _int(item.CardId ?? item.monthCardId ?? _arg(args, 0, 1), 1);
    const cardKey = String(cardId === 2 ? 2 : 1);
    const card = (state.Cards[cardKey] ??= { CardId: Number(cardKey), ExpireTime: 0, BuyClaimed: false, DailyDay: -1 });

    if (key === "cardinfo.activity") {
      card.ExpireTime = Math.max(_int(card.ExpireTime, 0), now) + 30 * 86400;
      card.BuyClaimed = false;
      _save(conn, player_id, feature, state);
      return ok(buildCardList());
    }
    if (key === "cardinfo.drawbuyreward") {
      if (_int(card.ExpireTime, 0) <= now || card.BuyClaimed) {
        return err("Chưa kích hoạt hoặc đã nhận thưởng thẻ tháng");
      }
      card.BuyClaimed = true;
      return _claim_res(feature, state, [_reward_entry(1111, cardId === 2 ? 600 : 300)], { CardInfo: buildCardList() });
    }
    if (_int(card.ExpireTime, 0) <= now || _int(card.DailyDay, -1) === today) {
      return err("Chưa kích hoạt hoặc hôm nay đã nhận thưởng thẻ tháng");
    }
    card.DailyDay = today;
    return _claim_res(feature, state, [_reward_entry(1111, cardId === 2 ? 120 : 100)], { CardInfo: buildCardList() });
  }

  // Day-day fund investment.
  if (key === "daydayfund.invest") {
    const feature = "dayday_fund";
    let state = _state(conn, player_id, feature, { Invested: false });
    if (state.Invested) {
      return err(_UNAVAILABLE);
    }
    state.Invested = true;
    state.InvestTime = now;
    state.FundNum = Math.max(1, _player_level(conn, player_id)) * 1000;
    return _claim_res(feature, state, [_reward_entry(1112, 1000)]);
  }

  // Competition ranking.
  if (key.startsWith("globalopencontestrank.")) {
    const feature = "open_contest";
    let state = _state(conn, player_id, feature, { RewardClaimed: false });
    const rank_rows = [
      { Rank: 1, Name: "Kagome", Score: 15840 },
      { Rank: 2, Name: "Sango", Score: 14920 },
      { Rank: 3, Name: "Kikyo", Score: 14210 },
    ];
    if (key.endsWith(".getrank")) {
      return ok({ CombatPet: [], OpencontestRank: rank_rows });
    }
    if (key.endsWith(".getactiverank")) {
      return ok({
        EndTime: end_time,
        OpencontestRank: rank_rows,
        OpencontestState: 1,
        RankType: _int(_arg(args, 0, 0)),
      });
    }
    if (state.RewardClaimed) {
      return err(_UNAVAILABLE);
    }
    state.RewardClaimed = true;
    return _claim_res(feature, state,
      [_reward_entry(1111, 100), _reward_entry(1112, 10000)],
      { CombatPet: [] },
    );
  }

  // Event date data consumed by red-bag activity panels.
  if (key === "globalwechatdate.getinfo" || key === "wechatinfo.getinfo") {
    const [begin, end] = _event_time();
    return ok({ BeginDate: begin, EndDate: end });
  }
  if (key === "wechat.getinfo") {
    return ok({
      BeginDate: now - 86400,
      EndDate: end_time,
      IsReward: false,
      WeChatActivityConfig: {
        BeginDate: now - 86400,
        EndDate: end_time,
        BeginTime: now - 86400,
        EndTime: end_time,
        Content: "Theo dõi và nhận quà ưu đãi hàng ngày trong Khuyển Dạ Xoa!",
      },
    });
  }
  if (key === "shareinvite.getwechatactivityconfig") {
    return ok({
      BeginDate: now - 86400,
      EndDate: end_time,
      WeChatActivityConfig: {
        BeginDate: now - 86400,
        EndDate: end_time,
        BeginTime: now - 86400,
        EndTime: end_time,
        Content: "Chào mừng đến với sự kiện Quà Tặng Khuyển Dạ Xoa!",
      },
    });
  }
  if (key === "shareinvite.facebookreceivereward") {
    const feature = "facebook_invite";
    let state = _state(conn, player_id, feature, { Claimed: false });
    if (state.Claimed) {
      return err(_UNAVAILABLE);
    }
    state.Claimed = true;
    return _claim_res(feature, state, [_reward_entry(1111, 20)]);
  }

  // Bounty and time-spike login gifts.
  if (key === "limitthebounty.getinfo" || key === "limitthebounty.receivedreward") {
    const feature = "limit_bounty";
    let state = _state(conn, player_id, feature, { Claimed: false });
    if (key.endsWith(".getinfo")) {
      return ok({
        BaseGetGameRes: _groups([_reward_entry(1111, 50)]),
        EndDate: end_time,
        TriggerLv: 20,
      });
    }
    if (state.Claimed) {
      return err(_UNAVAILABLE);
    }
    state.Claimed = true;
    return _claim_res(feature, state, [_reward_entry(1111, 50)]);
  }
  if (key === "timespike.getinfo" || key === "timespike.receivedreward") {
    const feature = "timespike";
    let state = _state(conn, player_id, feature, { Claimed: false });
    if (key.endsWith(".getinfo")) {
      return ok({
        BaseGetGam: _groups([_reward_entry(1111, 50)]),
        EndDate: end_time,
        ReceiveMoney: 0,
        TriggerLv: 10,
      });
    }
    if (state.Claimed) {
      return err(_UNAVAILABLE);
    }
    state.Claimed = true;
    return _claim_res(feature, state, [_reward_entry(1111, 50)]);
  }

  // Monthly sign-in.
  if (key.startsWith("monthsigninfo.")) {
    const feature = "month_sign";
    let state = _state(conn, player_id, feature, { ClaimedDays: [] });
    if (!Array.isArray(state.ClaimedDays)) state.ClaimedDays = [];
    const unlockedDays = Math.min(31, Math.max(1, state.ClaimedDays.length + 1));
    const rewardForDay = (id) => {
      if (id % 5 === 0) return { str: `1111,0,${100 + id * 10}`, entry: _reward_entry(1111, 100 + id * 10) };
      if (id % 3 === 0) return { str: "1605,16050001,5", entry: _reward_entry(1605, 5, 16050001) };
      if (id % 2 === 0) return { str: `1112,0,${20000 + id * 2000}`, entry: _reward_entry(1112, 20000 + id * 2000) };
      return { str: "1111,0,100", entry: _reward_entry(1111, 100) };
    };
    if (key.endsWith(".getinfo")) {
      return ok([...Array(31)].map((_, i) => {
        const id = i + 1;
        const canDraw = state.ClaimedDays.includes(id) ? 2 : (id <= unlockedDays ? 1 : 0);
        return {
          Id: id,
          CanDraw: canDraw,
          ResourceList: rewardForDay(id).str,
          NeedVip: 0,
          Multiple: 1,
        };
      }));
    }
    let day_id = _int(item.Id ?? _arg(args, 0, 0), 0);
    if (day_id < 1 || day_id > 31) {
      day_id = [...Array(31)].map((_, i) => i + 1).find((d) => d <= unlockedDays && !state.ClaimedDays.includes(d)) || 0;
    }
    if (day_id < 1 || day_id > 31 || state.ClaimedDays.includes(day_id)) {
      return err(_UNAVAILABLE);
    }
    state.ClaimedDays.push(day_id);
    return _claim_res(feature, state, [rewardForDay(day_id).entry]);
  }

  // VIP Daily Welfare (VipWelfareLayer).
  if (key.startsWith("vipwelfare.")) {
    const feature = "vip_welfare";
    const today = Math.floor(now / 86400);
    let state = _state(conn, player_id, feature, { LastDay: -1 });
    const row = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
    const vip = Math.max(0, _int(row?.vip ?? row?.[0], 0));
    const diamondCount = 100 + vip * 50;
    const goldCount = 50000 * (vip + 1);
    const resList = [
      { ResourceTypeSub: 1111, ModelId: 0, Count: diamondCount },
      { ResourceTypeSub: 1112, ModelId: 0, Count: goldCount },
      { ResourceTypeSub: 1605, ModelId: 16050001, Count: 2 + vip },
    ];
    if (key.endsWith(".getvipwelfare")) {
      return ok({
        CanDraw: state.LastDay !== today,
        ResourceList: resList,
      });
    }
    if (state.LastDay === today) {
      return err(_UNAVAILABLE);
    }
    state.LastDay = today;
    return _claim_res(feature, state, [
      _reward_entry(1111, diamondCount),
      _reward_entry(1112, goldCount),
      _reward_entry(1605, 2 + vip, 16050001),
    ]);
  }

  // Level Plan (Quỹ Đầu Tư - LevelPlanLayer).
  if (key.startsWith("lvplan.")) {
    const feature = "lv_plan";
    let state = _state(conn, player_id, feature, { Opened: true, Claimed: [] });
    if (!Array.isArray(state.Claimed)) state.Claimed = [];
    const lvPlanRewards = {
      10: 200, 15: 300, 20: 350, 25: 400, 30: 450,
      35: 500, 40: 550, 45: 600, 50: 650, 55: 888,
    };
    const lv = _player_level(conn, player_id);
    if (key.endsWith(".getlvplaninfo")) {
      const canList = state.Opened
        ? Object.keys(lvPlanRewards).map(Number).filter((reqLv) => lv >= reqLv && !state.Claimed.includes(reqLv))
        : [];
      return ok({
        IfOpenLvPlan: state.Opened ? 1 : 0,
        CanRewardLvList: canList,
        RewardLvList: state.Claimed,
      });
    }
    if (key.endsWith(".openlvplan")) {
      state.Opened = true;
      _save(conn, player_id, feature, state);
      return ok({ IfOpenLvPlan: 1 });
    }
    const targetLv = _int(item.LV ?? _arg(args, 0, 0), 0);
    const amount = lvPlanRewards[targetLv];
    if (!amount || !state.Opened || lv < targetLv || state.Claimed.includes(targetLv)) {
      return err(_UNAVAILABLE);
    }
    state.Claimed.push(targetLv);
    return _claim_res(feature, state, [_reward_entry(1111, amount)]);
  }

  // Giftcode redemption (CDKExchangeLayer -> ActiveGift.ActiveGift) linked with adnim.html.
  if (key === "activegift.activegift") {
    const code = String(item.Code ?? _arg(args, 0, "")).trim();
    const res = admin_engine.redeemGiftCode(conn, player_id, code, ctx);
    if (!res.ok) {
      return err(res.error || "Giftcode không hợp lệ", null, res.errCode || -8901);
    }
    return ok({ BaseGetGameResourceList: res.displayGroups || res.groups || [] }, res.avatar || {});
  }

  // Returning-player activities.
  if (key.startsWith("oldplayer.")) {
    const feature = "old_player";
    let state = _state(conn, player_id, feature, {
      DailyDay: -1, BackClaimed: false,
    });
    if (key.endsWith(".getinfo")) {
      return ok({
        Config: { BeginTime: now, EndTime: end_time },
        OldPlayerInfo: {
          IsOldPlayer: true,
          ReceiveDaily: state.DailyDay === Math.floor(now / 86400),
          ReceiveBack: Boolean(state.BackClaimed),
        },
      });
    }
    if (key.endsWith(".receivedailyreward")) {
      if (state.DailyDay === Math.floor(now / 86400)) {
        return err(_UNAVAILABLE);
      }
      state.DailyDay = Math.floor(now / 86400);
      return _claim_res(feature, state,
        [_reward_entry(1112, 3000), _reward_entry(1111, 10)],
        { OldPlayerInfo: { ReceiveDaily: true } },
      );
    }
    if (state.BackClaimed) {
      return err(_UNAVAILABLE);
    }
    state.BackClaimed = true;
    return _claim_res(feature, state,
      [_reward_entry(1112, 10000), _reward_entry(1111, 100)],
      { OldPlayerInfo: { ReceiveBack: true } },
    );
  }

  if (key.startsWith("oldplayernewserver.")) {
    const feature = "old_player_new_server";
    let state = _state(conn, player_id, feature, {
      Exchanged: 0, DoubleDomain: false, LevelRewards: [],
    });
    if (key.endsWith(".getinfo")) {
      return ok({ ReceiveExchangeStr: String(state.Exchanged ?? 0) });
    }
    if (key.endsWith(".itemexchange")) {
      const amount = Math.max(1, _int(item.Num ?? _arg(args, 0, 1), 1));
      state.Exchanged = _int(state.Exchanged) + amount;
      return _claim_res(feature, state, [_reward_entry(1111, amount)],
        { ReceiveExchangeStr: String(state.Exchanged) },
      );
    }
    if (key.endsWith(".receivedoubledomain")) {
      if (state.DoubleDomain) {
        return err(_UNAVAILABLE);
      }
      state.DoubleDomain = true;
      return _claim_res(feature, state, [_reward_entry(1112, 5000)]);
    }
    const level = Math.max(1, _int(item.Lv ?? _arg(args, 0, 1), 1));
    if (state.LevelRewards.includes(level)) {
      return err(_UNAVAILABLE);
    }
    state.LevelRewards.push(level);
    return _claim_res(feature, state, [_reward_entry(1111, 20 * level)],
      { ReceiveExchangeStr: String(state.Exchanged) },
    );
  }

  if (key === "playercharge.getchargelist") {
    const feature = "player_charge_events";
    const state = _state(conn, player_id, feature, { Orders: [] });
    return ok(state.Orders ?? []);
  }
  if (key === "playercharge.confirmorder") {
    const feature = "player_charge_events";
    let state = _state(conn, player_id, feature, { Orders: [] });
    const order = item.OrderId ?? item.Id ?? _arg(args, 0, "");
    if (order) {
      state.Orders.push(String(order));
    } else {
      state.Orders.push(`order-${now}`);
    }
    _save(conn, player_id, feature, state);
    return ok({ OrderId: state.Orders[state.Orders.length - 1], Status: 1 });
  }

  // Success-target milestones and token exchange.
  if (key.startsWith("successtargetinfo.")) {
    const feature = "success_target";
    let state = _state(conn, player_id, feature, {
      Tasks: _success_tasks(), TotalClaimed: false, Tokens: 0, ClaimedMap: {},
    });
    let tasks = state.Tasks;
    if (!Array.isArray(tasks) || tasks.length < 10) {
      tasks = _success_tasks();
      state.Tasks = tasks;
    }
    if (!state.ClaimedMap || typeof state.ClaimedMap !== "object") {
      state.ClaimedMap = {};
    }
    const pLv = _player_level(conn, player_id);
    const chRow = conn.execute(
      "SELECT COALESCE(MAX(chapter_id), 10) FROM player_chapters WHERE player_id = ? AND chapter_id >= 11 AND chapter_id < 100 AND star_count > 0",
      [player_id]
    ).fetchone();
    const maxClearedCh = Math.max(0, _int(chRow?.[0], 10) - 10);
    const recRow = conn.execute(
      "SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = 'hero_recruit'",
      [player_id]
    ).fetchone();
    let totalRecruitPulls = 0;
    if (recRow?.[0]) {
      try { totalRecruitPulls = _int(JSON.parse(recRow[0]).TotalPulls, 0); } catch { /* ignore */ }
    }
    const computeProgress = (tid, taskObj) => {
      let reachedNum = _int(taskObj?.Num, 0);
      if (tid === 1) reachedNum = Math.max(reachedNum, maxClearedCh);
      else if (tid === 2) reachedNum = Math.max(reachedNum, pLv);
      else if (tid === 3) reachedNum = Math.max(reachedNum, 1);
      else if (tid === 4) reachedNum = Math.max(reachedNum, totalRecruitPulls);
      const conds = apk_full_parity_engine.get_success_target_conditions(tid);
      let maxSeq = 0;
      for (const c of conds) {
        if (reachedNum >= c.cond1) maxSeq = Math.max(maxSeq, c.sequence);
      }
      return { reachedNum, maxSeq };
    };

    if (key.endsWith(".getinfo")) {
      const targetList = tasks.map((t, idx) => {
        const tid = _int(t.TargetId ?? t.Id, idx + 1);
        const claimedSeqs = Array.isArray(state.ClaimedMap[String(tid)])
          ? state.ClaimedMap[String(tid)].map((n) => _int(n, 0)).filter((n) => n > 0)
          : [];
        const { reachedNum, maxSeq } = computeProgress(tid, t);
        const seq = Math.max(maxSeq, claimedSeqs.length > 0 ? Math.max(...claimedSeqs) : 0);
        return {
          ...t,
          TargetId: tid,
          Sequence: seq,
          ReachedNum: reachedNum,
          DrawNums: claimedSeqs.join(","),
          SequenceInfo: (t.SequenceInfo && typeof t.SequenceInfo === "object") ? t.SequenceInfo : {},
        };
      });
      const doneCount = targetList.filter((t) => _int(t.Sequence, 0) > 0).length;
      return ok({
        SuccessTargetInfo: targetList,
        TargetList: targetList,
        TotalTargetCount: Math.max(1, targetList.length),
        FinishTargetCount: doneCount,
        IfDraw: 1,
        Day: 1,
        DrawDay: [],
        EndDate: nowTs() + 86400 * 7,
        EndTime: nowTs() + 86400 * 7,
        IsDrawTotal: state.TotalClaimed ? 1 : 0,
      });
    }
    if (key.endsWith(".getexchangeinfo")) {
      return ok({
        ActivityList: { "1": [] },
        ExchangeInfo: [
          { Id: 1, NeedNum: 5, Num: state.Tokens ?? 0, GoodsModelId: 16050001 },
        ],
      });
    }
    if (key.endsWith(".drawtotalreward")) {
      if (state.TotalClaimed) {
        return err(_UNAVAILABLE);
      }
      state.TotalClaimed = true;
      return _claim_res(feature, state, [_reward_entry(1111, 100)]);
    }
    if (key.endsWith(".exchange")) {
      const count = Math.max(1, _int(item.Num ?? _arg(args, 0, 1), 1));
      const price = count * 5;
      if (_int(state.Tokens) < price) {
        return err(_UNAVAILABLE);
      }
      state.Tokens = _int(state.Tokens) - price;
      const resources = [_reward_entry(1501, count, 16050001)];
      return _claim_res(feature, state, resources);
    }
    const target_id = _int(item.TargetId ?? item.Id ?? _arg(args, 0, 1), 1);
    const seq_id = _int(item.Sequence ?? _arg(args, 1, 1), 1);
    const claimedList = Array.isArray(state.ClaimedMap[String(target_id)])
      ? state.ClaimedMap[String(target_id)]
      : [];
    if (claimedList.includes(seq_id)) {
      return err(_UNAVAILABLE);
    }
    const task = tasks.find((row) => _int(row.TargetId ?? row.Id) === target_id) ?? null;
    const { maxSeq } = computeProgress(target_id, task);
    if (seq_id > maxSeq) {
      return err("Chưa đạt điều kiện nhận thưởng!");
    }
    claimedList.push(seq_id);
    state.ClaimedMap[String(target_id)] = claimedList;
    if (task) task.Status = 2;
    const resources = (
      apk_full_parity_engine.resolve_success_target_reward(target_id, seq_id) ??
      task?.ResourceList ??
      _defaults()
    );
    state.Tokens = _int(state.Tokens) + 1;
    return _claim_res(feature, state, resources, {
      TargetId: target_id,
      Sequence: seq_id,
    });
  }

  // Trial diamond activity (ShiWanDiamond / Vạn Kim Cương).
  if (key === "swdiamonds.getswdiamondinfo" || key === "swdiamonds.getswdiamondreward") {
    const feature = "trial_diamonds";
    const swDays = [
      1, 2, 3, 4, 5, 6, 7, 9, 12, 16, 20, 25, 30, 40, 50, 60, 75,
      90, 105, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400,
    ];
    let state = _state(conn, player_id, feature, { LoginDays: 7, ClaimedDays: [] });
    if (!Array.isArray(state.ClaimedDays)) state.ClaimedDays = [];
    const loginDays = Math.max(1, _int(state.LoginDays || 7));
    const buildSwList = () =>
      swDays.map((d) => ({
        Days: d,
        Status: state.ClaimedDays.includes(d) ? 2 : (d <= loginDays ? 1 : 0),
      }));
    if (key.endsWith(".getswdiamondinfo")) {
      return ok({ LoginDays: loginDays, SwDiamondInfo: buildSwList() });
    }
    const reqDays = Math.max(1, _int(_arg(data, 0, 1)));
    if (state.ClaimedDays.includes(reqDays)) {
      return err(_UNAVAILABLE);
    }
    state.ClaimedDays.push(reqDays);
    const diamondAmt = reqDays * 1000;
    const resources = [_reward_entry(1111, diamondAmt)];
    return _claim_res(feature, state, resources, {
      LoginDays: loginDays,
      SwDiamondInfo: buildSwList(),
      BaseGameResource: _groups(resources),
    });
  }

  // Timed critical tasks.
  if (key.startsWith("timedcriticalinfo.")) {
    const feature = "timed_critical";
    let state = _state(conn, player_id, feature, { Progress: 0, Claimed: false });
    if (key.endsWith(".info")) {
      return ok({
        Progress: state.Progress,
        CanReward: state.Progress >= 1,
        IsReward: Boolean(state.Claimed),
      });
    }
    if (state.Claimed) {
      return err(_UNAVAILABLE);
    }
    state.Claimed = true;
    return _claim_res(feature, state, [_reward_entry(1112, 1000)]);
  }

  // Prayer tree.
  if (key.startsWith("timedhopetreeinfo.")) {
    const feature = "hope_tree";
    let state = _state(conn, player_id, feature, { Num: 1, ClaimedDays: [] });
    if (!Array.isArray(state.ClaimedDays)) state.ClaimedDays = [];
    const treeRewards = [
      { Days: 1, ResourceList: "1111,0,200||1112,0,50000", grant: [_reward_entry(1111, 200), _reward_entry(1112, 50000)] },
      { Days: 2, ResourceList: "1111,0,300||1605,16050001,5", grant: [_reward_entry(1111, 300), _reward_entry(1605, 5, 16050001)] },
      { Days: 3, ResourceList: "1111,0,500||1112,0,100000", grant: [_reward_entry(1111, 500), _reward_entry(1112, 100000)] },
      { Days: 4, ResourceList: "1111,0,800||1605,16050002,5", grant: [_reward_entry(1111, 800), _reward_entry(1605, 5, 16050002)] },
      { Days: 5, ResourceList: "1111,0,1000||1112,0,200000", grant: [_reward_entry(1111, 1000), _reward_entry(1112, 200000)] },
    ];
    const buildList = () => treeRewards
      .filter((r) => !state.ClaimedDays.includes(r.Days))
      .map((r) => ({
        Days: r.Days,
        CanDraw: _int(state.Num) >= 1 ? 1 : 0,
        ResourceList: r.ResourceList,
      }));
    if (key.endsWith(".getinfo")) {
      const hopeEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4409] }, end_time);
      return ok({
        EndTime: hopeEnd, NeedNum: 1, Num: state.Num,
        RewardList: buildList(), RewardNum: 10,
      });
    }
    const day = _int(item.Days ?? _arg(args, 0, 1), 1);
    const entry = treeRewards.find((r) => r.Days === day);
    if (!entry || state.ClaimedDays.includes(day) || _int(state.Num) < 1) {
      return err(_UNAVAILABLE);
    }
    state.ClaimedDays.push(day);
    return _claim_res(feature, state, entry.grant, { RewardList: buildList() });
  }

  // Recharge milestone fixture state.
  if (key.startsWith("timedinfo.")) {
    const feature = "timed_charge";
    let state = _state(conn, player_id, feature, {
      ChargeDays: 0, ChargeNum: 0, DaysClaimed: [],
      SingleClaimedIds: [], TotalClaimed: [],
    });
    if (!Array.isArray(state.SingleClaimedIds)) state.SingleClaimedIds = [];
    if (!Array.isArray(state.TotalClaimed)) state.TotalClaimed = [];
    const singleTiers = [
      { Id: 60, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 120 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 50000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 5 }] },
      { Id: 300, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 350 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 150000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 15 }] },
      { Id: 680, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 800 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 300000 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 5 }] },
      { Id: 1280, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1600 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 600000 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 10 }] },
      { Id: 3280, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 4000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 1500000 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 25 }] },
    ];
    const totalTiers = [
      { Id: 100, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 200 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 80000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 10 }] },
      { Id: 500, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 600 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 250000 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 5 }] },
      { Id: 1500, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 600000 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 12 }] },
      { Id: 3000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 3000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 1200000 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 25 }] },
      { Id: 6000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 6000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 2500000 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 50 }] },
    ];
    if (key.endsWith(".getchargedaysinfo")) {
      const daysEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4406] }, end_time);
      return ok({ ChargeDays: state.ChargeDays, EndTime: daysEnd, RewardList: [] });
    }
    if (key.endsWith(".drawchargedaysreward")) {
      const tier = _int(item.Stat ?? _arg(args, 0, 1), 1);
      if (state.DaysClaimed.includes(tier) || state.ChargeDays < tier) {
        return err(_UNAVAILABLE);
      }
      state.DaysClaimed.push(tier);
      return _claim_res(feature, state, [_reward_entry(1111, 10 * tier)], { Stat: tier });
    }
    if (key.endsWith(".getchargesingleinfo")) {
      const reqActId = _int(_arg(args, 0, 0), 0);
      const singleEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4401, 6302, 6402] }, end_time);
      const maxSingle = _int(state.ChargeNum, 0);
      const list = singleTiers.map((t) => ({
        Id: t.Id,
        Status: state.SingleClaimedIds.includes(t.Id) ? 2 : (maxSingle >= t.Id ? 1 : 0),
        ResourceList: t.res,
      }));
      return ok({
        HLHKSingleRecharge: singleEnd,
        ChargeMaxSingleReward: maxSingle,
        ChargeSingleDrawNums: list,
        ChargeNum: maxSingle,
        RewardList: list,
      });
    }
    if (key.endsWith(".drawsinglechargereward")) {
      const tierId = _int(item.Id ?? _arg(args, 1, _arg(args, 0, 0)), 0);
      const tier = singleTiers.find((t) => t.Id === tierId);
      if (!tier || state.SingleClaimedIds.includes(tier.Id) || _int(state.ChargeNum, 0) < tier.Id) {
        return err(_UNAVAILABLE);
      }
      state.SingleClaimedIds.push(tier.Id);
      return _claim_res(feature, state, tier.res.map((r) => _reward_entry(r.ResourceTypeSub, r.Count, r.ModelId)), { Id: tier.Id });
    }
    if (key.endsWith(".getchargetotalinfo")) {
      const reqActId = _int(_arg(args, 0, 0), 0);
      const totalEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4402, 6301, 6401] }, end_time);
      const totalCharge = _int(state.ChargeNum, 0);
      const list = totalTiers.map((t) => ({
        Id: t.Id,
        Status: state.TotalClaimed.includes(t.Id) ? 2 : (totalCharge >= t.Id ? 1 : 0),
        ResourceList: t.res,
      }));
      return ok({
        HLHKTotalRecharge: totalEnd,
        ChargeTotalReward: totalCharge,
        ChargeTotalDrawNums: list,
        ChargeNum: totalCharge,
        RewardList: list,
      });
    }
    if (key.endsWith(".drawchargetotalreward")) {
      const tierId = _int(item.Id ?? _arg(args, 1, _arg(args, 0, 0)), 0);
      const tier = totalTiers.find((t) => t.Id === tierId);
      if (!tier || state.TotalClaimed.includes(tier.Id) || _int(state.ChargeNum, 0) < tier.Id) {
        return err(_UNAVAILABLE);
      }
      state.TotalClaimed.push(tier.Id);
      return _claim_res(feature, state, tier.res.map((r) => _reward_entry(r.ResourceTypeSub, r.Count, r.ModelId)), { Id: tier.Id });
    }
    if (key.endsWith(".getusetotalinfo")) {
      const reqActId = _int(_arg(args, 0, 0), 0);
      const useEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4403, 6309, 6409] }, end_time);
      if (!Array.isArray(state.UseClaimed)) state.UseClaimed = [];
      const useTotal = _int(state.UseNum, 0);
      const list = totalTiers.map((t) => ({
        Id: t.Id,
        Status: state.UseClaimed.includes(t.Id) ? 2 : (useTotal >= t.Id ? 1 : 0),
        ResourceList: t.res,
      }));
      return ok({
        HLHKUse: useEnd,
        UseTotalReward: useTotal,
        UseTotalDrawNums: list,
      });
    }
    if (key.endsWith(".drawusetotalreward")) {
      if (!Array.isArray(state.UseClaimed)) state.UseClaimed = [];
      const tierId = _int(item.Id ?? _arg(args, 1, _arg(args, 0, 0)), 0);
      const tier = totalTiers.find((t) => t.Id === tierId);
      if (!tier || state.UseClaimed.includes(tier.Id) || _int(state.UseNum, 0) < tier.Id) {
        return err(_UNAVAILABLE);
      }
      state.UseClaimed.push(tier.Id);
      return _claim_res(feature, state, tier.res.map((r) => _reward_entry(r.ResourceTypeSub, r.Count, r.ModelId)), { Id: tier.Id });
    }
    if (key.endsWith(".getacumulatedaysrewardinfo")) {
      const enumId = _int(_arg(args, 0, 1), 1);
      const accumEnd = admin_engine.getActiveEventEndTime(conn, { activityId: enumId, moduleSubs: [4427, 6308, 6408] }, end_time);
      if (!Array.isArray(state.AccumClaimed)) state.AccumClaimed = [];
      const loginDays = Math.max(1, _int(state.AccumDays, 1));
      const tiers = [
        { Day: 1, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 200 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 50000 }] },
        { Day: 2, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 300 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 5 }] },
        { Day: 3, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 100000 }] },
        { Day: 5, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 800 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 5 }] },
        { Day: 7, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1200 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 200000 }] },
      ];
      return ok([{
        ActivityId: enumId,
        EndTime: accumEnd,
        Days: loginDays,
        DrawInfo: tiers.map((t) => ({
          Day: t.Day,
          Status: state.AccumClaimed.includes(t.Day) ? 2 : (loginDays >= t.Day ? 1 : 0),
          ResourceList: t.res,
        })),
      }]);
    }
    if (key.endsWith(".drawacumulatedaysreward")) {
      const day = _int(_arg(args, 0, 1), 1);
      if (!Array.isArray(state.AccumClaimed)) state.AccumClaimed = [];
      const loginDays = Math.max(1, _int(state.AccumDays, 1));
      if (state.AccumClaimed.includes(day) || loginDays < day) {
        return err(_UNAVAILABLE);
      }
      state.AccumClaimed.push(day);
      const rewardMap = {
        1: [_reward_entry(1111, 200), _reward_entry(1112, 50000)],
        2: [_reward_entry(1111, 300), _reward_entry(1605, 5, 16050001)],
        3: [_reward_entry(1111, 500), _reward_entry(1112, 100000)],
        5: [_reward_entry(1111, 800), _reward_entry(1605, 5, 16050002)],
        7: [_reward_entry(1111, 1200), _reward_entry(1112, 200000)],
      };
      return _claim_res(feature, state, rewardMap[day] || [_reward_entry(1111, 200)]);
    }
  }

  // Daily dinner / free stamina & vitality (DinnerLayer -> PlayerVIT.ReceiveVIT).
  if (key === "playervit.receivevit") {
    const feature = "player_vit_dinner";
    const today = Math.floor(now / 86400);
    let state = _state(conn, player_id, feature, { Day: today, Claims: 0 });
    if (state.Day !== today) {
      state.Day = today;
      state.Claims = 0;
    }
    if (_int(state.Claims, 0) >= 3) {
      return err(_UNAVAILABLE);
    }
    state.Claims = _int(state.Claims, 0) + 1;
    return _claim_res(feature, state, [_reward_entry(1102, 60), _reward_entry(1103, 20)]);
  }

  if (key.startsWith("timedluckdrawinfo.")) {
    const feature = "timed_luck_draw";
    let state = _state(conn, player_id, feature, { Draws: 0, Integral: 0 });
    const pRow = conn.execute("SELECT player_name FROM players WHERE player_id = ?", [player_id]).fetchone();
    const playerName = pRow?.[0] || "Người Chơi";

    const normalPool = [
      "1111,0,60", "1112,0,50000", "1605,16050001,3", "1111,0,100",
      "1605,16050002,1", "1112,0,100000", "1111,0,150", "1605,16050001,5",
      "1112,0,80000", "1111,0,80", "1605,16050002,2", "1111,0,200",
      "1112,0,150000", "1605,16050001,8", "1111,0,300", "1112,0,200000",
    ];
    const seniorPool = [
      "1111,0,250", "1112,0,200000", "1605,16050001,10", "1111,0,400",
      "1605,16050002,3", "1112,0,400000", "1111,0,600", "1605,16050001,15",
      "1112,0,300000", "1111,0,350", "1605,16050002,5", "1111,0,800",
      "1112,0,500000", "1605,16050001,20", "1111,0,1200", "1112,0,800000",
    ];
    const toRewardCfg = (type, pool) => pool.map((outRes, i) => ({
      Type: type,
      OrderId: i + 1,
      IsDouble: false,
      Ratio: 1,
      OutResource: outRes,
    }));
    const luckdrawConfig = {
      ExchangeQuota: 100,
      ExchangeResource: "1605,16050002,1",
      OrdinaryUseResource: "1111,0,50",
      SeniorUseResource: "1111,0,200",
    };
    const rankReturnConfig = [
      { Rank: 1, Ratio: 50 },
      { Rank: 2, Ratio: 30 },
      { Rank: 3, Ratio: 20 },
    ];
    const buildInfo = () => ({
      Integral: _int(state.Integral, 0),
      RechargeNum: 0,
      OrdinaryPlusRatio: 1,
      SeniorPlusRatio: 1,
      Rank: 1,
      Ratio: 50,
    });
    const buildRankList = () => [{
      Name: playerName,
      Integral: _int(state.Integral, 0),
      Rank: 1,
    }];

    if (key.endsWith(".getinfo")) {
      const luckEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4412, 6304, 6404] }, end_time);
      return ok({
        EndDate: luckEnd,
        LuckdrawConfig: luckdrawConfig,
        LuckdrawRankreturnConfig: rankReturnConfig,
        LuckdrawRewardConfig: [...toRewardCfg(1, normalPool), ...toRewardCfg(2, seniorPool)],
        TimedLuckdrawInfo: buildInfo(),
        RankList: buildRankList(),
      });
    }

    const slotType = _int(_arg(args, 0, 1), 1);
    const count = Math.max(1, Math.min(10, _int(_arg(args, 1, 1), 1)));
    const costPerSpin = slotType === 2 ? 200 : 50;
    const [okSpend, spendAvatar] = spend_currency(conn, player_id, "diamond", costPerSpin * count);
    if (!okSpend) {
      return err(_UNAVAILABLE);
    }
    const pool = slotType === 2 ? seniorPool : normalPool;
    const orderIds = [];
    const wonEntries = [];
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      orderIds.push(idx + 1);
      const [rts, mid, num] = pool[idx].split(",").map(Number);
      wonEntries.push(_reward_entry(rts, num, mid));
    }
    state.Draws = _int(state.Draws, 0) + count;
    state.Integral = _int(state.Integral, 0) + count * (slotType === 2 ? 20 : 10);
    const [st, val, claimAv, msg] = _claim_res(feature, state, wonEntries, {
      OrderId: orderIds,
      TimedLuckdrawInfo: buildInfo(),
      RankList: buildRankList(),
    });
    return [st, val, { ...(spendAvatar || {}), ...(claimAv || {}) }, msg];
  }

  // Money tree.
  if (key.startsWith("timedmoneytree.")) {
    const feature = "timed_money_tree";
    let state = _state(conn, player_id, feature, {
      Day: Math.floor(now / 86400), Shakes: 0, Pending: 0,
    });
    if (state.Day !== Math.floor(now / 86400)) {
      state.Day = Math.floor(now / 86400);
      state.Shakes = 0;
      state.Pending = 0;
    }
    if (key.endsWith(".getinfo")) {
      const treeEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4413, 6305, 6405] }, end_time);
      return ok({
        ShakeNum: state.Shakes, RewardNum: state.Pending,
        EndTime: treeEnd,
      });
    }
    if (key.endsWith(".shaketree")) {
      if (state.Shakes >= 5) {
        return err(_UNAVAILABLE);
      }
      state.Shakes += 1;
      state.Pending += 1;
      _save(conn, player_id, feature, state);
      return ok({ ShakeNum: state.Shakes, RewardNum: state.Pending });
    }
    if (state.Pending <= 0) {
      return err(_UNAVAILABLE);
    }
    const amount = state.Pending * 1000;
    state.Pending = 0;
    return _claim_res(feature, state, [_reward_entry(1112, amount)]);
  }

  // Timed recruit (KM Tướng) — supports multiple concurrent ActivityEnumId (81..86) from adnim.html.
  if (key.startsWith("timedrecruitinfo.")) {
    const requestedEnumId = _int(
      item.ActivityEnumId ??
        (key === "timedrecruitinfo.gettimedrecruitinfo" ? _arg(args, 0, 0) : _arg(args, 1, 0)),
      0
    );
    const activeEnumId = admin_engine.getActiveTimedRecruitEnumId(conn, requestedEnumId);
    const feature = activeEnumId === 81 ? "timed_recruit" : `timed_recruit_${activeEnumId}`;
    let state = _state(conn, player_id, feature, {
      Credit: 0, Interval: 9, CooledTime: 0,
      CreditClaimedList: [], GoldDraws: 0, BlessNum: 0,
      BlessR: 0.7, DrawGoldHero: 1, RecentHeroIds: [],
    });

    function _is_bless_active() {
      const claimed = new Set();
      for (const x of state.CreditClaimedList ?? []) {
        const s = String(x).trim();
        if (s !== "" && /^\d+$/.test(s)) {
          claimed.add(_int(x, 0));
        }
      }
      return claimed.has(600) || claimed.size >= 6;
    }

    function _bless_values() {
      if (!_is_bless_active()) {
        return [0, Number(state.BlessR ?? 0.7)];
      }
      const b_num = Math.max(320, Math.min(500, _int(state.BlessNum, 320)));
      const b_r = Number(state.BlessR ?? 0.7);
      return [b_num, b_r];
    }

    function build_recruit_info() {
      const [b_num, b_r] = _bless_values();
      const recruitEnd = admin_engine.getActiveEventEndTime(
        conn,
        { moduleSubs: [9300], activityEnumId: activeEnumId, activityId: activeEnumId },
        now + 86400 * 30
      );
      return {
        ActivityEnumId: activeEnumId,
        MyRank: 1,
        MyCredit: _int(state.Credit, 0),
        OutputHighHeroIntervalNum: _int(state.Interval, 9),
        RankList: [{
          Rank: 1,
          PlayerName: ctx?.player_name ?? "Khuyển Dạ Xoa",
          Credit: _int(state.Credit, 0),
        }],
        DrawStatus: 1,
        EndTime: recruitEnd,
        CooledTime: temp_unlimited_config.is_unlimited() ? 0 : _int(state.CooledTime, 0),
        DrawCreditRewards: (state.CreditClaimedList ?? []).map(String).join(","),
        BlessNum: b_num,
        BlessR: b_r,
        DrawGoldHero: _int(state.DrawGoldHero, 1),
      };
    }

    if (key === "timedrecruitinfo.gettimedrecruitinfo") {
      return ok(build_recruit_info());
    }

    if (key === "timedrecruitinfo.recruit") {
      const rtype = _int(item.Type ?? _arg(args, 0, 3), 3);
      const count = rtype === 30 ? 10 : 1;
      let av_spend = {};
      if (rtype !== 1) {
        const [spent, spendAv] = spend_currency(conn, player_id, "diamond", 280 * count);
        av_spend = spendAv ?? {};
        if (!spent && !temp_unlimited_config.is_unlimited()) {
          return err(_UNAVAILABLE);
        }
      } else {
        state.CooledTime = temp_unlimited_config.is_unlimited() ? 0 : now + 72000;
      }

      const bless_active = _is_bless_active();
      const [bless_num] = _bless_values();
      let red_triggered = false;
      if (bless_active) {
        if (bless_num >= 500) {
          red_triggered = true;
        } else {
          const per_pull_prob = bless_num * 0.00014;
          red_triggered = Array.from({ length: count }).some(() => Math.random() < per_pull_prob);
        }
      } else {
        red_triggered = Array.from({ length: count }).some(() => Math.random() < 1.0 / 300.0);
      }

      let interval = _int(state.Interval, 9);
      state.Credit = _int(state.Credit, 0) + 10 * count;

      if (red_triggered) {
        state.DrawGoldHero = 0;
        if (bless_active) {
          state.BlessNum = 320;
          const ratios = [0.7, 0.72, 0.74, 0.76, 0.78, 0.8, 0.82, 0.84, 0.86, 0.88, 0.9];
          const ratio_weights = [1333, 1333, 1333, 1333, 667, 667, 667, 667, 667, 667, 666];
          state.BlessR = _weightedChoice(ratios, ratio_weights);
        }
        state.Interval = interval <= 1 ? 9 : interval - 1;
        _save(conn, player_id, feature, state);
        return ok(
          {
            RecruitInfo: build_recruit_info(),
            BaseGetGameResourceList: [],
          },
          av_spend
        );
      }

      if (bless_active) {
        state.BlessNum = bless_num;
      }

      const recruit_rows = apk_config_engine._cfg_rows("HeroRecruitModel.json");
      const playable = apk_config_engine._playable_heroes();
      const banner3 = recruit_rows["3"] ?? {};
      const raw_ids = apk_config_engine._row_value(banner3, ["outShowAll", "OutShowAll"], "");
      let banner_ids = [];
      if (typeof raw_ids === "string") {
        banner_ids = raw_ids.split(",").map((p) => p.trim()).filter((p) => p !== "");
      } else if (Array.isArray(raw_ids)) {
        banner_ids = raw_ids;
      }

      const qualities = [10, 13, 15];
      let pools = qualities.map((q) => apk_config_engine._tier_models(banner3, playable, q, banner_ids));
      if (!pools.some((p) => p.length > 0)) {
        pools = qualities.map((q) =>
          Object.entries(playable)
            .filter(([, row]) => Number(apk_config_engine._row_value(row, ["quality", "Quality"], 0) ?? 0) === q)
            .map(([hmid]) => Number(hmid))
        );
      }

      const make_hero_row = ctx?.make_hero_row;
      const hero_dicts = [];
      const batch_seen = new Set();
      const recent_state = { RecentHeroIds: [...(state.RecentHeroIds ?? [])] };
      if (make_hero_row) {
        for (let index = 0; index < count; index++) {
          const pity_orange = interval <= 1 || (count === 10 && index === count - 1 && !hero_dicts.some((h) => apk_config_engine._hero_quality(h.HeroModelId ?? 0) >= 13));
          let tier;
          if (pity_orange) {
            tier = _weightedChoice([13, 15], [65, 35]);
            interval = 9;
          } else {
            tier = _weightedChoice(qualities, [70, 20, 10]);
            interval = interval - 1;
          }
          let pool = pools[qualities.indexOf(tier)];
          if (!pool || pool.length === 0) {
            pool = Object.entries(playable)
              .filter(([, row]) => Number(apk_config_engine._row_value(row, ["quality", "Quality"], 0) ?? 0) === tier)
              .map(([hmid]) => Number(hmid));
          }
          if (!pool || pool.length === 0) {
            pool = pools.flat();
          }
          const hmid = apk_config_engine._choose_hero(pool, batch_seen, recent_state);
          if (hmid !== null && hmid !== undefined) {
            hero_dicts.push(make_hero_row(conn.cursor(), player_id, hmid, 1, 0));
          }
        }
      }

      state.RecentHeroIds = recent_state.RecentHeroIds;
      state.Interval = interval;
      state.DrawGoldHero = 1;
      _save(conn, player_id, feature, state);
      return ok(
        {
          RecruitInfo: build_recruit_info(),
          BaseGetGameResourceList: hero_dicts.length > 0 ? [{ Hero: hero_dicts }] : [],
        },
        { ...av_spend, ...(hero_dicts.length > 0 ? { HeroInfo: hero_dicts } : {}) }
      );
    }

    if (key === "timedrecruitinfo.drawcreditreward") {
      const credit_val = _int(item.Credit ?? _arg(args, 0, 1), 1);
      const rewards = apk_full_parity_engine.resolve_timed_recruit_credit_reward(activeEnumId, credit_val) ?? [_reward_entry(1116, 10)];
      if (!state.CreditClaimedList) state.CreditClaimedList = [];
      if (!state.CreditClaimedList.includes(credit_val)) {
        state.CreditClaimedList.push(credit_val);
      }
      if (_is_bless_active()) {
        state.BlessNum = Math.max(_int(state.BlessNum, 0), 320);
        state.BlessR = Number(state.BlessR ?? 0.7);
      }
      const [b_num, b_r] = _bless_values();
      return _claim_res(feature, state, rewards, { BlessNum: b_num, BlessR: b_r });
    }

    if (key === "timedrecruitinfo.drawgoldhero") {
      const hero_id = Math.max(1, _int(item.HeroModelId ?? _arg(args, 0, 12011004), 12011004));
      const hero_list = [];
      const make_hero_row = ctx?.make_hero_row;
      if (make_hero_row) {
        const hero_row = make_hero_row(conn.cursor(), player_id, hero_id, 1, 0);
        if (hero_row) {
          hero_list.push(hero_row);
        }
      }
      state.GoldDraws = _int(state.GoldDraws, 0) + 1;
      state.DrawGoldHero = 1;
      _save(conn, player_id, feature, state);
      return ok(
        {
          BaseGetGameResourceList: [{ Hero: hero_list }],
          DrawGoldHero: 1,
        },
        { HeroInfo: hero_list }
      );
    }
  }

  // Smash eggs.
  if (key.startsWith("timedsmashingeggsinfo.")) {
    const feature = "smashing_eggs";
    let state = _state(conn, player_id, feature, { Draws: 0, Records: [] });
    if (key.endsWith(".getrewardlist")) {
      return ok({
        EndDate: end_time,
        TimedSmashingReward: [
          { Id: 1, OutResource: "1111,0,100" },
          { Id: 2, OutResource: "1111,0,300" },
          { Id: 3, OutResource: "1605,16050001,10" },
          { Id: 4, OutResource: "1605,16050002,5" },
          { Id: 5, OutResource: "1112,0,200000" },
        ],
      });
    }
    if (key.endsWith(".getsmashingrecord")) {
      return ok({ TimedSmashingRecord: state.Records });
    }
    const count = Math.max(1, Math.min(10, _int(item.Num ?? _arg(args, 0, 1), 1)));
    const reward = _reward_entry(1111, count * 10);
    state.Draws += count;
    state.Records.push({ Num: count, Time: now });
    return _claim_res(feature, state, [reward]);
  }

  // Timed equipment recruitment.
  if (key.startsWith("timedxssbinfo.")) {
    const feature = "timed_xssb";
    let state = _state(conn, player_id, feature, { Calls: 0, Pending: false });
    if (key.endsWith(".getinfo")) {
      return ok({ CallNum: state.Calls, CanReceive: state.Pending });
    }
    if (key.endsWith(".callequip")) {
      state.Calls += 1;
      state.Pending = true;
      _save(conn, player_id, feature, state);
      return ok({ CallNum: state.Calls });
    }
    if (!state.Pending) {
      return err(_UNAVAILABLE);
    }
    state.Pending = false;
    return _claim_res(feature, state, [_reward_entry(1501, 1, 16050002)]);
  }

  // Limited-time purchase activities.
  if (key.startsWith("timesmiaosha.")) {
    const feature = "times_miaosha";
    let state = _state(conn, player_id, feature, { Received: {} });
    if (key.endsWith(".getinfo")) {
      return ok({ ActivityList: [], ReceiveInfo: state.Received });
    }
    const activity_id = _int(item.ActivityId ?? _arg(args, 0, 1), 1);
    const reward_id = _int(item.Id ?? _arg(args, 1, 1), 1);
    const pair = `${activity_id}:${reward_id}`;
    if (pair in state.Received) {
      return err(_UNAVAILABLE);
    }
    state.Received[pair] = 1;
    return _claim_res(feature, state, [_reward_entry(1111, 20)], { BuyNum: 1, IsReceive: 1 });
  }

  // Trader shop.
  if (key.startsWith("traderinfo.")) {
    const feature = "trader_event_shop";
    let state = _state(conn, player_id, feature, { Goods: [], Refreshes: 0 });
    if (key.endsWith(".refreshtgoodslist")) {
      state.Refreshes += 1;
      state.Goods = [
        { Id: 1, GoodsModelId: 16050002, Price: 100, Num: 0 },
        { Id: 2, GoodsModelId: 16050016, Price: 50, Num: 0 },
        { Id: 3, GoodsModelId: 16030006, Price: 20, Num: 0 },
      ];
      _save(conn, player_id, feature, state);
      return ok({ GoodsList: state.Goods });
    }
    if (!state.Goods || state.Goods.length === 0) {
      state.Goods = [
        { Id: 1, GoodsModelId: 16050002, Price: 100, Num: 0 },
        { Id: 2, GoodsModelId: 16050016, Price: 50, Num: 0 },
        { Id: 3, GoodsModelId: 16030006, Price: 20, Num: 0 },
      ];
    }
    const good_id = _int(item.Id ?? _arg(args, 0, 1), 1);
    const good = state.Goods.find((row) => Number(row.Id ?? 0) === good_id);
    if (!good) {
      return err(_INVALID);
    }
    const count = Math.max(1, Math.min(99, _int(item.Num ?? _arg(args, 1, 1), 1)));
    const price = Number(good.Price ?? 0) * count;
    const [success, avatar] = spend_currency(conn, player_id, "diamond", price);
    if (!success) {
      return err(_UNAVAILABLE);
    }
    good.Num = _int(good.Num) + count;
    const resources = [_reward_entry(1501, count, Number(good.GoodsModelId ?? 0))];
    const reward_avatar = grant_reward_list(conn, player_id, _groups(resources), ctx);
    Object.assign(avatar, reward_avatar);
    state.Goods = state.Goods;
    _save(conn, player_id, feature, state);
    return ok({ GoodsList: state.Goods, TimeTick: now }, avatar);
  }

  if (key === "wechatgiftbagrecord.getwechatgiftbag") {
    const feature = "wechat_gift_bags";
    let state = _state(conn, player_id, feature, { Claimed: [] });
    const bag_id = _int(item.Id ?? _arg(args, 0, 1), 1);
    if (state.Claimed.includes(bag_id)) {
      return ok({ WechatGiftBagError: 1 });
    }
    state.Claimed.push(bag_id);
    _save(conn, player_id, feature, state);
    return ok({ WechatGiftBagError: 0 });
  }

  // Practice rewards assigned here.
  if (key.startsWith("xhzw.")) {
    const feature = "xhzw_rewards";
    let state = _state(conn, player_id, feature, { Integral: 100, Refreshes: 0, Rewards: [] });
    if (key.endsWith(".refreshxhzwrewardlist")) {
      state.Refreshes += 1;
      state.Rewards = [
        { Id: 1, GoodsModelId: 16050002, Num: 1 },
        { Id: 2, GoodsModelId: 16050016, Num: 1 },
        { Id: 3, GoodsModelId: 16050001, Num: 1 },
      ];
      _save(conn, player_id, feature, state);
      return ok({
        Integral: state.Integral,
        RewardRefreshCount: state.Refreshes,
        XhzwRewardInfo: state.Rewards,
      });
    }
    let rewards = state.Rewards;
    if (!rewards || rewards.length === 0) {
      rewards = [
        { Id: 1, GoodsModelId: 16050002, Num: 1 },
        { Id: 2, GoodsModelId: 16050016, Num: 1 },
        { Id: 3, GoodsModelId: 16050001, Num: 1 },
      ];
    }
    state.Rewards = [];
    const resources = rewards
      .filter((row) => typeof row === "object" && row !== null)
      .map((row) => _reward_entry(1501, _int(row.Num, 1), Number(row.GoodsModelId ?? 0)));
    return _claim_res(feature, state, resources,
      { Integral: state.Integral, XhzwRewardInfo: rewards },
    );
  }

  // Yi-yuan lottery.
  if (key.startsWith("yiyuan.")) {
    const feature = "yiyuan";
    let state = _state(conn, player_id, feature, { JoinNum: 0, Drawn: false });
    if (key.endsWith(".join")) {
      state.JoinNum += 1;
      state.GamePoint = _int(state.GamePoint) + 1;
      state.DrawEndTime = now + 3600;
      state.EndTime = end_time;
      state.FakeMin = 5;
      state.NeedGamePoint = 10;
      state.Num = state.JoinNum;
      state.YiYuanDrawNums = [1, 10];
      state.WinPlayers = [];
      _save(conn, player_id, feature, state);
      return ok({
        DrawEndTime: state.DrawEndTime,
        EndTime: state.EndTime,
        FakeMin: state.FakeMin,
        GamePoint: state.GamePoint,
        JoinNum: state.JoinNum,
        NeedGamePoint: state.NeedGamePoint,
        Num: state.Num,
        WinPlayers: state.WinPlayers,
        YiYuanDrawNums: state.YiYuanDrawNums,
      });
    }
    if (state.Drawn || (state.JoinNum ?? 0) < 1) {
      return err(_UNAVAILABLE);
    }
    state.Drawn = true;
    return _claim_res(feature, state, [_reward_entry(1501, 1, 16050001)]);
  }

  // Lucky cat gold investment.
  if (key === "zcsf.zcsfinfo") {
    const feature = "zcsf";
    let state = _state(conn, player_id, feature, { ZcNum: 0, ActiveSF: 1, LoseEffTime: 0 });
    const resources = [_reward_entry(1112, Math.max(100, _player_level(conn, player_id) * 100))];
    return ok({
      ActiveSF: state.ActiveSF,
      GoldInfo: { Gold: 0, Reward: resources },
      LoseEffTime: state.LoseEffTime,
      ZcNum: state.ZcNum,
      ZcsfInfo: state,
    });
  }
  if (key === "zcsf.zc") {
    const feature = "zcsf";
    let state = _state(conn, player_id, feature, { ZcNum: 0, ActiveSF: 1, LoseEffTime: 0 });
    const choice = _int(_arg(args, 0, 1), 1);
    const cost = 10 + state.ZcNum * 5;
    const [success, avatar] = spend_currency(conn, player_id, "diamond", cost);
    if (!success) {
      return err(_UNAVAILABLE);
    }
    const amount = Math.max(100, _player_level(conn, player_id) * 100) * Math.max(1, choice);
    state.ZcNum += 1;
    state.ActiveSF = choice;
    state.LoseEffTime = now + 60;
    const reward_avatar = grant_reward_list(conn, player_id, _groups([_reward_entry(1112, amount)]), ctx);
    Object.assign(avatar, reward_avatar);
    _save(conn, player_id, feature, state);
    return ok({
      GoldInfo: { Gold: amount },
      ZcsfInfo: state,
    }, avatar);
  }

  return null;
}
