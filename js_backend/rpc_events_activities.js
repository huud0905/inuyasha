import { nowTs, uuid4 } from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as apk_story_fap_engine from "./apk_story_fap_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as admin_engine from "./admin_engine.js";
import * as mp from "./multiplayer_store.js";
import * as vietqr from "./vietqr_engine.js";
import {
  ok,
  err,
  load_feature_state,
  save_feature_state,
  spend_currency,
  spend_resource_str,
  grant_reward_list,
} from "./rpc_common.js";

const _HANDLED = new Set([
  "activegift.activegift",
  "cardinfo.getinfo", "cardinfo.activity", "cardinfo.drawbuyreward",
  "cardinfo.drawdailyreward", "cardinfo.drawweeklyreward", "cardinfo.generateorderid",
  "daydayfund.getinfo", "daydayfund.invest", "daydayfund.harvest",
  "globalopencontestrank.getrank", "globalopencontestrank.getactiverank",
  "globalopencontestrank.drawreward", "globalwechatdate.getinfo",
  "limitthebounty.getinfo", "limitthebounty.receivedreward",
  "lvplan.getlvplaninfo", "lvplan.openlvplan", "lvplan.receivelvplan",
  "monthsigninfo.getinfo", "monthsigninfo.drawreward",
  "oldplayer.getinfo", "oldplayer.receivedailyreward",
  "oldplayer.receivebackreward", "oldplayernewserver.getinfo",
  "oldplayernewserver.itemexchange", "oldplayernewserver.receivedoubledomain",
  "oldplayernewserver.receivelvreward",
  "playercharge.getchargelist", "playercharge.generateorderid", "playercharge.confirmorder",
  "playercharge.createvietqrorder", "playercharge.checkorderstatus",
  "playervit.getinfo", "playervit.receivevit",
  "shareinvite.addinvite", "shareinvite.getinviteinfo", "shareinvite.getsharereward",
  "shareinvite.receiveevery", "shareinvite.receivereward",
  "shareinvite.facebookreceivereward", "shareinvite.getwechatactivityconfig",
  "startworkreward.getstartworkrewardinfo", "startworkreward.getstartworkreward",
  "successtargetinfo.getinfo",
  "successtargetinfo.drawreward", "successtargetinfo.drawtotalreward",
  "successtargetinfo.getexchangeinfo", "successtargetinfo.exchange",
  "swdiamonds.getswdiamondinfo", "swdiamonds.getswdiamondreward",
  "timedchargegift.getchargegiftinfo", "timedchargegift.receivechargegift",
  "timedchargescore.getrewardlist", "timedchargescore.buygoods", "timedchargescore.exchange",
  "timedcriticalinfo.info", "timedcriticalinfo.reward",
  "timedhopetreeinfo.getinfo", "timedhopetreeinfo.drawreward",
  "timedinfo.getchargedaysinfo", "timedinfo.drawchargedaysreward",
  "timedinfo.getchargesingleinfo", "timedinfo.drawsinglechargereward",
  "timedinfo.getchargetotalinfo", "timedinfo.drawchargetotalreward",
  "timedinfo.getusetotalinfo", "timedinfo.drawusetotalreward",
  "timedinfo.getacumulatedaysrewardinfo", "timedinfo.drawacumulatedaysreward",
  "timedinfo.getdoublediamondinfo", "timedinfo.gettimelimitinfo",
  "timedlimitexchange.getinfo", "timedlimitexchange.exchange",
  "timedluckdrawinfo.getinfo", "timedluckdrawinfo.luckdraw", "timedmoneytree.getinfo",
  "timedmoneytree.shaketree", "timedmoneytree.drawreward", "timedmoneytree.buy",
  "timedrecruitinfo.gettimedrecruitinfo", "timedrecruitinfo.recruit", "timedrecruitinfo.drawcreditreward", "timedrecruitinfo.drawgoldhero",
  "timedscorerank.getinfo", "timedscorerank.getreward", "timedscorerank.drawreward",
  "timedsmashingeggsinfo.getrewardlist",
  "timedsmashingeggsinfo.getsmashingrecord",
  "timedsmashingeggsinfo.smashingeggs", "timedxssbinfo.getinfo",
  "timedxssbinfo.callequip", "timedxssbinfo.receivereward",
  "timesmiaosha.getinfo", "timesmiaosha.receive", "timespike.getinfo",
  "timespike.receivedreward", "traderinfo.getinfo", "traderinfo.buygoods",
  "vipwelfare.getvipwelfare", "vipwelfare.drawvipwelfare",
  "traderinfo.refreshtgoodslist", "wechat.getinfo",
  "wechatgiftbagrecord.getwechatgiftbag", "wechatinfo.getinfo",
  "xhzw.getinfo", "xhzw.getxhzwinfo", "xhzw.receiverewardforonekey", "xhzw.refreshxhzwrewardlist",
  "yiyuan.getinfo", "yiyuan.join", "yiyuan.drawreward", "zcsf.zcsfinfo", "zcsf.zc",
]);

function _vnDayIndex(now = nowTs()) {
  return Math.floor((Number(now || nowTs()) + 25200) / 86400);
}

function _vnMonthMeta(now = nowTs()) {
  const d = new Date((Number(now || nowTs()) + 25200) * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    monthKey: `${y}-${String(m).padStart(2, "0")}`,
    dayOfMonth: d.getUTCDate(),
    daysInMonth,
  };
}

export function record_daily_login_progress(conn, player_id, now = nowTs()) {
  if (!conn || !player_id) return null;
  const vnDay = _vnDayIndex(now);
  const { monthKey, daysInMonth } = _vnMonthMeta(now);
  const tracker = _state(conn, player_id, "login_tracker", {
    LastDay: -1,
    TotalDays: 0,
    MonthKey: monthKey,
    MonthDays: 0,
  });

  const isNewDay = _int(tracker.LastDay, -1) !== vnDay;
  const isNewMonth = String(tracker.MonthKey || "") !== monthKey;
  if (!isNewDay && !isNewMonth && _int(tracker.TotalDays, 0) > 0) {
    return tracker;
  }

  if (isNewMonth) {
    tracker.MonthKey = monthKey;
    tracker.MonthDays = 1;
    const ms = _state(conn, player_id, "month_sign", { MonthKey: monthKey, ClaimedDays: [] });
    ms.MonthKey = monthKey;
    ms.ClaimedDays = [];
    _save(conn, player_id, "month_sign", ms);
  } else if (isNewDay) {
    tracker.MonthDays = Math.min(daysInMonth, Math.max(1, _int(tracker.MonthDays, 0) + 1));
  }

  if (isNewDay) {
    tracker.LastDay = vnDay;
    tracker.TotalDays = Math.max(1, _int(tracker.TotalDays, 0) + 1);

    // 1. Unlock next GiftLogin tier (1..7)
    const gl = _state(conn, player_id, "gift_login", {
      GiftList: [...Array(7)].map((_, i) => ({ Id: i + 1, Status: i === 0 ? 1 : 0 })),
    });
    if (Array.isArray(gl.GiftList)) {
      const unlockMax = Math.min(7, tracker.TotalDays);
      let glDirty = false;
      for (const row of gl.GiftList) {
        if (_int(row.Id, 0) <= unlockMax && _int(row.Status, 0) === 0) {
          row.Status = 1;
          glDirty = true;
        }
      }
      if (glDirty) _save(conn, player_id, "gift_login", gl);
    }

    // 2. Advance TimedInfo cumulative login days
    const tc = _state(conn, player_id, "timed_charge", {
      ChargeDays: 0, ChargeNum: 0, MaxSingle: 0, LastChargeDay: -1,
      UseNum: 0, AccumDays: 0, DaysClaimed: [], SingleClaimedIds: [], TotalClaimed: [],
    });
    tc.AccumDays = tracker.TotalDays <= 1
      ? Math.max(1, _int(tc.AccumDays, 0))
      : Math.max(tracker.TotalDays, _int(tc.AccumDays, 0) + 1);
    _save(conn, player_id, "timed_charge", tc);

    // 3. Advance Swdiamonds (Vạn Kim Cương) login days
    const td = _state(conn, player_id, "trial_diamonds", { LoginDays: 0, ClaimedDays: [] });
    td.LoginDays = tracker.TotalDays <= 1
      ? Math.max(1, _int(td.LoginDays, 0))
      : Math.max(tracker.TotalDays, _int(td.LoginDays, 0) + 1);
    _save(conn, player_id, "trial_diamonds", td);
  }

  _save(conn, player_id, "login_tracker", tracker);
  return tracker;
}

export function record_timed_diamond_spend(conn, player_id, diamondSpent = 0, now = nowTs()) {
  const amt = Math.max(0, Math.trunc(Number(diamondSpent || 0)));
  if (!conn || !player_id || amt <= 0) return;

  // 1. TimedInfo.UseTotal (Tiêu KC tích lũy)
  const tc = _state(conn, player_id, "timed_charge", {
    ChargeDays: 0, ChargeNum: 0, MaxSingle: 0, LastChargeDay: -1,
    UseNum: 0, AccumDays: 1, DaysClaimed: [], SingleClaimedIds: [], TotalClaimed: [],
  });
  tc.UseNum = _int(tc.UseNum, 0) + amt;
  _save(conn, player_id, "timed_charge", tc);

  // 2. HopeTree (Cây Nguyện Ước) cumulative diamond spend
  const ht = _state(conn, player_id, "hope_tree", { Num: 0, ClaimedDays: [] });
  ht.Num = _int(ht.Num, 0) + amt;
  _save(conn, player_id, "hope_tree", ht);

  // 3. TimedCriticalInfo (Nhiệm vụ giới hạn) spend tracking
  const crit = _state(conn, player_id, "timed_critical", { SpendAccum: 0, Tasks: null, ClaimedIds: [] });
  crit.SpendAccum = _int(crit.SpendAccum, 0) + amt;
  if (Array.isArray(crit.Tasks)) {
    for (const t of crit.Tasks) {
      if (t && t.TrackKind === "spend" && _int(t.status, 0) === 0) {
        t.DoneNum = Math.min(_int(t.CompleteComplete, 1000), crit.SpendAccum);
        if (t.DoneNum >= _int(t.CompleteComplete, 1000)) t.status = 1;
      }
    }
  }
  _save(conn, player_id, "timed_critical", crit);

  // 4. Score events progress gently from diamond spend (F2P progression)
  const pts = Math.floor(amt / 10);
  if (pts > 0) {
    let sc = _state(conn, player_id, "v600_score_new", null);
    if (!sc || typeof sc !== "object") sc = { Info: { Score: 0, DailyScore: 0, Reward: "" } };
    if (!sc.Info || typeof sc.Info !== "object") sc.Info = { Score: 0, DailyScore: 0, Reward: "" };
    sc.Info.Score = _int(sc.Info.Score, 0) + pts;
    sc.Info.DailyScore = _int(sc.Info.DailyScore, 0) + pts;
    _save(conn, player_id, "v600_score_new", sc);

    let me = _state(conn, player_id, "v600_mount_exchange", null);
    if (!me || typeof me !== "object") me = { ActivityInfo: { Score: 0 } };
    if (!me.ActivityInfo || typeof me.ActivityInfo !== "object") me.ActivityInfo = { Score: 0 };
    me.ActivityInfo.Score = _int(me.ActivityInfo.Score, 0) + pts;
    _save(conn, player_id, "v600_mount_exchange", me);
  }
}

const _CHARGE_PRODUCTS = [
  { ProductId: "com.inuyasha.tier6", ChargePoint: 6, GamePoint: 600, GiveGamePoint: 90, FirstRatio: 2 },
  { ProductId: "com.inuyasha.tier30", ChargePoint: 30, GamePoint: 1800, GiveGamePoint: 270, FirstRatio: 2 },
  { ProductId: "com.inuyasha.tier98", ChargePoint: 98, GamePoint: 4000, GiveGamePoint: 600, FirstRatio: 2 },
  { ProductId: "com.inuyasha.tier198", ChargePoint: 198, GamePoint: 9000, GiveGamePoint: 1350, FirstRatio: 2 },
  { ProductId: "com.inuyasha.tier328", ChargePoint: 328, GamePoint: 25000, GiveGamePoint: 3750, FirstRatio: 2 },
  { ProductId: "com.inuyasha.tier648", ChargePoint: 648, GamePoint: 60000, GiveGamePoint: 9000, FirstRatio: 2 },
];

const _CARD_MODELS = {
  1: { CardId: 1, ProductId: "com.inuyasha.monthcard1", Price: 30, ContinueDays: 30, BuyDiamond: 3000, DailyDiamond: 500, DailyGold: 500000, DailyGoodsId: 16050001, DailyGoodsNum: 150 },
  2: { CardId: 2, ProductId: "com.inuyasha.monthcard2", Price: 50, ContinueDays: 30, BuyDiamond: 6000, DailyDiamond: 1000, DailyGold: 1000000, DailyGoodsId: 16050065, DailyGoodsNum: 150 },
};

// Moderate friendly VIP progression synced with vietqr_engine.js & VipModel.lua:
// 20k (60 EXP) -> VIP 2, 100k (980 EXP) -> VIP 6, 500k (3280 EXP) -> VIP 11, 2M (12960 EXP) -> VIP 15
const _VIP_EXP_THRESHOLDS = [
  0, 30, 60, 150, 300, 600, 980, 1400, 1980, 2400, 2800,
  3280, 4800, 6480, 9500, 12500, 18000, 25000, 35000, 48000, 65000,
];

const _DAYDAYFUND_VIP_MULT = [
  100, 105, 110, 114, 120, 125, 130, 135, 140, 145, 150,
  155, 160, 165, 170, 175, 180, 185, 190, 195, 200,
];

function _calc_vip_level(vipExp) {
  let lv = 0;
  for (let i = 1; i < _VIP_EXP_THRESHOLDS.length; i += 1) {
    if (vipExp >= _VIP_EXP_THRESHOLDS[i]) lv = i;
  }
  return lv;
}

function _parse_res_triple_str(str) {
  const out = [];
  for (const part of String(str || "").split("||")) {
    const segs = part.trim().split(",").map((x) => Number(x.trim()));
    if (segs.length >= 3 && Number.isFinite(segs[0]) && Number.isFinite(segs[2]) && segs[2] > 0) {
      out.push(_reward_entry(segs[0], segs[2], segs[1] || 0));
    }
  }
  return out;
}

const _MAX_LEGACY_PENDING_ORDERS = 20;
function _has_legacy_pending_capacity(orders) {
  return Object.keys(orders).filter((id) => /^(?:ORD|MC)-/.test(id)).length < _MAX_LEGACY_PENDING_ORDERS;
}

function _record_global_charge_order(conn, orderEntry) {
  if (!conn || !orderEntry) return;
  const ledger = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", () => ({ orders: [] }));
  if (!Array.isArray(ledger.orders)) ledger.orders = [];
  const idx = ledger.orders.findIndex((o) => String(o.OrderId) === String(orderEntry.OrderId));
  if (idx >= 0) {
    ledger.orders[idx] = { ...ledger.orders[idx], ...orderEntry };
  } else {
    if (orderEntry.Status === 0 && ledger.orders.length >= 500) return;
    ledger.orders.unshift(orderEntry);
  }
  ledger.orders = ledger.orders.slice(0, 500);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders", ledger);
}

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
    if (!Number.isFinite(num)) {
      return defaultValue;
    }
    return Math.trunc(num);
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
  const rts = _int(resource_type, 1112);
  const mid = _int(model_id, 0);
  if (rts === 1201) {
    return { HeroModelId: mid, ResourceTypeSub: rts, ModelId: mid, Num: amount };
  }
  if (rts >= 1301 && rts <= 1304) {
    return { EquipModelId: mid, ResourceTypeSub: rts, ModelId: mid, Num: amount };
  }
  if (rts >= 1401 && rts <= 1402) {
    return { TreasureModelId: mid, ResourceTypeSub: rts, ModelId: mid, Num: amount };
  }
  if (rts >= 1500) {
    return { GoodsModelId: mid, ResourceTypeSub: rts, ModelId: mid, Num: amount };
  }
  return { ResourceTypeSub: rts, ModelId: mid, Num: amount };
}

function _groups(resources) {
  const grouped = {};
  for (const resource of resources) {
    const entry = { ...resource };
    const rts = _int(entry.ResourceTypeSub, 0);
    const mid = _int(entry.ModelId ?? entry.GoodsModelId ?? entry.EquipModelId ?? entry.TreasureModelId ?? entry.HeroModelId, 0);
    let kind;
    if (rts === 1201 || (entry.HeroModelId !== undefined && rts === 0)) {
      kind = "Hero";
      entry.HeroModelId = entry.HeroModelId ?? mid;
    } else if (rts >= 1301 && rts <= 1304) {
      kind = "Equip";
      entry.EquipModelId = entry.EquipModelId ?? mid;
      entry.ModelId = entry.ModelId ?? entry.EquipModelId;
    } else if (rts >= 1401 && rts <= 1402) {
      kind = "Treasure";
      entry.TreasureModelId = entry.TreasureModelId ?? mid;
      entry.ModelId = entry.ModelId ?? entry.TreasureModelId;
    } else if (rts === 1503 || rts === 1504 || (mid >= 15030000 && mid < 15050000)) {
      kind = "TreasureDebris";
      entry.TreasureDebrisModelId = entry.TreasureDebrisModelId ?? mid;
      entry.GoodsModelId = entry.GoodsModelId ?? mid;
    } else if (rts === 1801) {
      kind = "Zhenjue";
      entry.ZhenjueModelId = entry.ZhenjueModelId ?? mid;
    } else if (rts === 1901) {
      kind = "Fashion";
      entry.FashionModelId = entry.FashionModelId ?? mid;
    } else if (rts === 2401) {
      kind = "Pet";
      entry.PetModelId = entry.PetModelId ?? mid;
    } else if (rts >= 1500) {
      kind = "Goods";
      entry.GoodsModelId = entry.GoodsModelId ?? mid;
    } else {
      kind = "PlayerAttr";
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

function _eventClosed(endTime, now) {
  const et = Number(endTime || 0);
  return et > 0 && Number(now || nowTs()) >= et;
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

  // Monthly cards (RechargeScene / MonthCardLayer -> CardInfo.*).
  if (key.startsWith("cardinfo.")) {
    const feature = "event_card";
    const today = _vnDayIndex(now);
    const thisWeek = Math.floor((today + 3) / 7);
    // A legacy UTC bucket can include part of the following VN day or week.
    const dailyDay = (c) => _int(c.DailyVnDay, _int(c.DailyDay, -2) + 1);
    const weeklyWeek = (c) => _int(c.WeeklyVnWeek, _int(c.WeeklyWeek, -2) + 1);
    let state = _state(conn, player_id, feature, {
      Cards: {
        "1": { CardId: 1, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
        "2": { CardId: 2, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
      },
    });
    if (!state.Cards || typeof state.Cards !== "object") {
      state.Cards = {
        "1": { CardId: 1, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
        "2": { CardId: 2, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
      };
    }
    const buildCardList = () =>
      [1, 2].map((cid) => {
        const c = state.Cards[String(cid)] || { CardId: cid, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 };
        const exp = _int(c.ExpireTime, 0);
        const active = exp > now;
        return {
          CardId: cid,
          ExpireTime: exp,
          CanDrawBuyReward: active && !Boolean(c.BuyClaimed),
          CanDrawTodayReward: active && dailyDay(c) < today,
          CanDrawWeekReward: active && weeklyWeek(c) < thisWeek,
          ContinuousReceiveDays: _int(c.ContinuousDays, 0),
        };
      });

    if (key === "cardinfo.getinfo") {
      const cardList = buildCardList();
      return ok({ CardInfo: cardList });
    }

    const cardId = _int(item.CardId ?? item.monthCardId ?? _arg(args, 0, 1), 1) === 2 ? 2 : 1;
    const cardKey = String(cardId);
    const cardSpec = _CARD_MODELS[cardId] || _CARD_MODELS[1];
    const card = (state.Cards[cardKey] ??= { CardId: cardId, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 });

    if (key === "cardinfo.generateorderid") {
      const orderId = `MC-${cardId}-${now}-${uuid4().slice(0, 8)}`;
      const chargeState = _state(conn, player_id, "player_charge_events", {
        Orders: [],
        PendingOrders: {},
        OrderHistory: [],
        FirstUsedProducts: [],
        VipEXP: 0,
        TotalChargePoint: 0,
      });
      if (!chargeState.PendingOrders || typeof chargeState.PendingOrders !== "object") {
        chargeState.PendingOrders = {};
      }
      if (!_has_legacy_pending_capacity(chargeState.PendingOrders)) return err("Có quá nhiều đơn nạp đang chờ xử lý");
      const pRow = mp.getPlayerRow(conn, player_id);
      const pending = {
        OrderId: orderId,
        PlayerId: String(player_id),
        PlayerName: String(pRow?.player_name || ctx?.player_name || "Chiến Binh"),
        ServerId: mp.safeInt(pRow?.server_id, 1),
        ProductId: cardSpec.ProductId,
        IsMonthCard: true,
        CardId: cardId,
        ChargePoint: cardSpec.Price,
        Status: 0,
        CreatedAt: now,
      };
      chargeState.PendingOrders[orderId] = pending;
      _save(conn, player_id, "player_charge_events", chargeState);
      _record_global_charge_order(conn, pending);
      return ok({
        OrderId: orderId,
        ProductId: cardSpec.ProductId,
        CardId: cardId,
        Price: cardSpec.Price,
      });
    }

    if (key === "cardinfo.activity") {
      if (!temp_unlimited_config.is_unlimited()) {
        return err("Vui lòng hoàn tất thanh toán VietQR để kích hoạt Thẻ Tháng");
      }
      card.ExpireTime = Math.max(_int(card.ExpireTime, 0), now) + cardSpec.ContinueDays * 86400;
      card.BuyClaimed = false;
      _save(conn, player_id, feature, state);
      return ok({ CardInfo: buildCardList() });
    }
    if (key === "cardinfo.drawbuyreward") {
      if (_int(card.ExpireTime, 0) <= now || card.BuyClaimed) {
        return err("Chưa kích hoạt hoặc đã nhận thưởng thẻ tháng");
      }
      card.BuyClaimed = true;
      return _claim_res(feature, state, [_reward_entry(1111, cardSpec.BuyDiamond)], { CardInfo: buildCardList() });
    }
    if (key === "cardinfo.drawweeklyreward") {
      if (_int(card.ExpireTime, 0) <= now || weeklyWeek(card) >= thisWeek) {
        return err("Chưa kích hoạt hoặc tuần này đã nhận thưởng thẻ tháng");
      }
      card.WeeklyVnWeek = thisWeek;
      const weeklyRes = cardId === 2
        ? [_reward_entry(1606, 30, 16060035), _reward_entry(1602, 1, 16020014)]
        : [_reward_entry(1606, 30, 16060035)];
      return _claim_res(feature, state, weeklyRes, { CardInfo: buildCardList() });
    }
    if (_int(card.ExpireTime, 0) <= now || dailyDay(card) >= today) {
      return err("Chưa kích hoạt hoặc hôm nay đã nhận thưởng thẻ tháng");
    }
    card.DailyVnDay = today;
    card.ContinuousDays = _int(card.ContinuousDays, 0) + 1;
    return _claim_res(
      feature,
      state,
      [
        _reward_entry(1111, cardSpec.DailyDiamond),
        _reward_entry(1112, cardSpec.DailyGold),
        _reward_entry(1605, cardSpec.DailyGoodsNum, cardSpec.DailyGoodsId),
      ],
      { CardInfo: buildCardList() },
    );
  }

  // Day-day fund investment & harvest (CoinFundLayer -> Daydayfund.{GetInfo, Invest, Harvest}).
  if (key.startsWith("daydayfund.")) {
    const feature = "dayday_fund";
    const today = _vnDayIndex(now);
    const sid = mp.getPlayerServerId(conn, player_id);
    const sharedHarvests = mp.loadSharedState(conn, mp.serverScope(sid), "shared_daydayfund_harvests", () => ({
      list: [
        { PlayerName: "Kagome", Multiple: 52 },
        { PlayerName: "Sesshomaru", Multiple: 48 },
        { PlayerName: "Kikyo", Multiple: 41 },
      ],
    }));
    if (!Array.isArray(sharedHarvests.list)) sharedHarvests.list = [];

    let state = _state(conn, player_id, feature, {
      Day: today,
      Invested: false,
      Harvested: false,
      Multiple: 0,
      CooledTime: 0,
    });
    const investTime = _int(state.InvestTime, 0);
    const fundDay = investTime > 0 ? _vnDayIndex(investTime) : _int(state.Day, -1);
    if (fundDay !== today) {
      state.Day = today;
      state.Invested = false;
      state.Harvested = false;
      state.Multiple = 0;
      state.CooledTime = 0;
    }

    const buildFundPayload = () => ({
      Multiple: _int(state.Multiple, 0),
      CooledTime: _int(state.CooledTime, 0),
      IfDraw: Boolean(!state.Invested || state.Harvested),
      HarvestList: sharedHarvests.list.slice(0, 20),
    });

    if (key === "daydayfund.getinfo") {
      return ok(buildFundPayload());
    }

    if (key === "daydayfund.invest") {
      if (state.Invested && !state.Harvested) {
        return err("Bạn đã đầu tư hôm nay, hãy thu hoạch Quỹ Kim Tệ trước");
      }
      if (state.Harvested) {
        return err("Hôm nay bạn đã hoàn thành đầu tư và thu hoạch Quỹ Kim Tệ");
      }
      const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", 100);
      if (!okSpend) {
        return err("Kim Cương không đủ (cần 100 Kim Cương để đầu tư)");
      }
      const mult = 30 + Math.floor(Math.random() * 31); // DaydayfundModel: multipleMin=30..multipleMax=60
      state.Invested = true;
      state.Harvested = false;
      state.InvestTime = now;
      state.Multiple = mult;
      state.CooledTime = now; // Immediately ready to harvest on Web
      _save(conn, player_id, feature, state);
      return ok(buildFundPayload(), spendAv || {});
    }

    if (key === "daydayfund.harvest") {
      if (!state.Invested || state.Harvested) {
        return err("Chưa đầu tư hoặc đã thu hoạch Quỹ Kim Tệ hôm nay");
      }
      const pRow = mp.getPlayerRow(conn, player_id);
      const vipLv = Math.max(0, Math.min(20, mp.safeInt(pRow?.vip, 0)));
      const multR = _DAYDAYFUND_VIP_MULT[vipLv] || 100;
      const mult = Math.max(30, _int(state.Multiple, 35));
      const baseGold = 5000 * mult;
      const totalGold = Math.floor((baseGold * multR) / 100);
      state.Harvested = true;
      state.CooledTime = 0;
      const pName = String(pRow?.player_name || ctx?.player_name || "Chiến Binh");
      sharedHarvests.list.unshift({ PlayerName: pName, Multiple: mult });
      sharedHarvests.list = sharedHarvests.list.slice(0, 30);
      mp.saveSharedState(conn, mp.serverScope(sid), "shared_daydayfund_harvests", sharedHarvests);
      const rewards = [_reward_entry(1112, totalGold)];
      if (mult % 10 === 8) {
        rewards.push(_reward_entry(1111, 50));
      }
      return _claim_res(
        feature,
        state,
        rewards,
        buildFundPayload(),
      );
    }
  }

  // Competition ranking.
  if (key.startsWith("globalopencontestrank.")) {
    const feature = "open_contest";
    let state = _state(conn, player_id, feature, { ClaimedDays: [] });
    if (!Array.isArray(state.ClaimedDays)) {
      state.ClaimedDays = state.RewardClaimed ? [1] : [];
    }
    const pRow = conn.execute("SELECT lv, fap FROM players WHERE player_id = ?", [player_id]).fetchone();
    const pLv = Math.max(1, _int(pRow?.[0], 1));
    const pFap = Math.max(0, _int(pRow?.[1], 0));
    const dayConfigs = {
      1: { cond: 25, val: pLv, res: [_reward_entry(1603, 5, 16030006)] },
      2: { cond: 20, val: pLv, res: [_reward_entry(1603, 10, 16030008)] },
      3: { cond: 500, val: 500, res: [_reward_entry(1602, 1, 16020012)] },
      4: { cond: 1, val: pLv >= 10 ? 1 : 0, res: [_reward_entry(1112, 500000)] },
      5: { cond: 100000, val: pFap, res: [_reward_entry(1112, 500000)] },
      6: { cond: 30, val: pLv, res: [_reward_entry(1605, 1, 16050066)] },
      7: { cond: 500000, val: pFap, res: [_reward_entry(1111, 300)] },
    };
    const buildStateMap = () => {
      const m = {};
      for (let d = 1; d <= 7; d++) {
        if (state.ClaimedDays.includes(d)) m[String(d)] = 2;
        else if (dayConfigs[d].val >= dayConfigs[d].cond) m[String(d)] = 1;
        else m[String(d)] = 0;
      }
      return m;
    };
    const rank_rows = [
      { Rank: 1, Name: "Sesshomaru", Score: Math.max(50000, pFap + 10000) },
      { Rank: 2, Name: "Kagome", Score: Math.max(30000, Math.floor(pFap * 0.8)) },
      { Rank: 3, Name: "Kikyo", Score: Math.max(15000, Math.floor(pFap * 0.6)) },
    ];
    if (key.endsWith(".getrank")) {
      return ok({ CombatPet: [], OpencontestRank: rank_rows });
    }
    if (key.endsWith(".getactiverank")) {
      return ok({
        EndTime: end_time,
        OpencontestRank: rank_rows,
        OpencontestState: buildStateMap(),
        RankType: Math.max(1, Math.min(7, _int(_arg(args, 0, 1), 1))),
      });
    }
    const day = Math.max(1, Math.min(7, _int(_arg(args, 0, 1), 1)));
    const stMap = buildStateMap();
    if (state.ClaimedDays.includes(day)) {
      return err("Phần thưởng ngày này đã nhận");
    }
    if (stMap[String(day)] === 0 && !temp_unlimited_config.is_unlimited()) {
      return err("Chưa đạt điều kiện nhận thưởng ngày này");
    }
    state.ClaimedDays.push(day);
    return _claim_res(feature, state,
      dayConfigs[day]?.res || [_reward_entry(1111, 100)],
      { CombatPet: [], OpencontestState: buildStateMap() },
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

  // Share & Invite (DailyShareLayer & InviteFriendLayer).
  if (key.startsWith("shareinvite.")) {
    const today = _vnDayIndex(now);
    const sid = mp.getPlayerServerId(conn, player_id);
    const feature = "share_invite";
    const myCode = `INU${String(player_id || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase().padEnd(6, "0")}`;
    let state = _state(conn, player_id, feature, {
      InviteId: myCode,
      FirstShared: false,
      LastShareDay: -1,
      BoundCode: "",
      InvitedCount: 0,
      RemainCount: 5,
      CanReceiveCount: 0,
      ReceivedList: [],
      NotReceiveList: [],
    });
    if (!state.InviteId) state.InviteId = myCode;
    if (!Array.isArray(state.ReceivedList)) state.ReceivedList = [];
    if (!Array.isArray(state.NotReceiveList)) state.NotReceiveList = [];

    // Register own invite code in shared server index so real players can invite each other
    const sharedIdx = mp.loadSharedState(conn, mp.serverScope(sid), "shared_invite_codes", () => ({ byCode: {} }));
    if (!sharedIdx.byCode || typeof sharedIdx.byCode !== "object") sharedIdx.byCode = {};
    let code;
    let inviterPid;
    if (key === "shareinvite.addinvite") {
      code = String(item.Code ?? _arg(args, 0, "")).trim().toUpperCase();
      if (!code || code.length < 4) return err("Mã mời không hợp lệ");
      if (code === state.InviteId) return err("Không thể nhập mã mời của chính mình");
      if (state.BoundCode) return err("Bạn đã nhập mã mời trước đó");
      inviterPid = Object.hasOwn(sharedIdx.byCode, code) ? sharedIdx.byCode[code] : null;
      if (!inviterPid || !mp.getPlayerRow(conn, inviterPid)) return err("Mã mời không hợp lệ");
      if (String(inviterPid) === String(player_id)) return err("Không thể nhập mã mời của chính mình");
    }
    if (key === "shareinvite.getsharereward" && state.FirstShared
        && _int(state.LastShareVnDay, _int(state.LastShareDay, -2) + 1) >= today) {
      return err("Hôm nay bạn đã nhận thưởng chia sẻ rồi");
    }

    if (sharedIdx.byCode[state.InviteId] !== String(player_id)) {
      sharedIdx.byCode[state.InviteId] = String(player_id);
      mp.saveSharedState(conn, mp.serverScope(sid), "shared_invite_codes", sharedIdx);
    }

    if (key === "shareinvite.getsharereward") {
      if (!state.FirstShared) {
        state.FirstShared = true;
        state.LastShareVnDay = today;
        return _claim_res(feature, state, [_reward_entry(1111, 100), _reward_entry(1112, 50000)]);
      }
      state.LastShareVnDay = today;
      return _claim_res(feature, state, [_reward_entry(1112, 50000)]);
    }

    if (key === "shareinvite.getinviteinfo") {
      return ok({
        InviteInfo: {
          InviteId: state.InviteId,
          ReceivedList: state.ReceivedList,
          NotReceiveList: state.NotReceiveList,
          RemainCount: Math.max(0, _int(state.RemainCount, 0)),
          CanReceiveCount: Math.max(0, _int(state.CanReceiveCount, 0)),
        },
      });
    }

    if (key === "shareinvite.addinvite") {
      state.BoundCode = code;
      const invState = _state(conn, inviterPid, feature, {
        InviteId: code,
        InvitedCount: 0,
        RemainCount: 5,
        CanReceiveCount: 0,
        ReceivedList: [],
        NotReceiveList: [],
      });
      invState.InvitedCount = _int(invState.InvitedCount, 0) + 1;
      invState.CanReceiveCount = Math.min(Math.max(0, _int(invState.RemainCount, 5)), _int(invState.CanReceiveCount, 0) + 1);
      if (!Array.isArray(invState.NotReceiveList)) invState.NotReceiveList = [];
      if (!Array.isArray(invState.ReceivedList)) invState.ReceivedList = [];
      for (const condId of [1, 2, 3]) {
        if (invState.InvitedCount >= condId && !invState.ReceivedList.includes(condId) && !invState.NotReceiveList.includes(condId)) {
          invState.NotReceiveList.push(condId);
        }
      }
      _save(conn, inviterPid, feature, invState);
      return _claim_res(feature, state, [_reward_entry(1111, 100), _reward_entry(1112, 50000)], {
        InviteInfo: {
          InviteId: state.InviteId,
          ReceivedList: state.ReceivedList,
          NotReceiveList: state.NotReceiveList,
          RemainCount: Math.max(0, _int(state.RemainCount, 0)),
          CanReceiveCount: Math.max(0, _int(state.CanReceiveCount, 0)),
        },
      });
    }

    if (key === "shareinvite.receiveevery") {
      if (_int(state.RemainCount, 0) <= 0 || _int(state.CanReceiveCount, 0) <= 0) {
        return err("Chưa có lượt nhận thưởng mời bạn");
      }
      state.RemainCount = Math.max(0, _int(state.RemainCount, 0) - 1);
      state.CanReceiveCount = Math.max(0, _int(state.CanReceiveCount, 0) - 1);
      return _claim_res(feature, state, [_reward_entry(1111, 50), _reward_entry(1112, 20000)], {
        RemainCount: state.RemainCount,
        CanReceiveCount: state.CanReceiveCount,
      });
    }

    if (key === "shareinvite.receivereward") {
      const rewardId = _int(item.Id ?? _arg(args, 0, 1), 1);
      if (state.ReceivedList.includes(rewardId)) {
        return err("Phần thưởng mốc mời này đã nhận");
      }
      if (!state.NotReceiveList.includes(rewardId)) {
        return err("Chưa đạt điều kiện nhận thưởng mốc mời này");
      }
      state.NotReceiveList = state.NotReceiveList.filter((x) => x !== rewardId);
      state.ReceivedList.push(rewardId);
      return _claim_res(feature, state, [_reward_entry(1111, 100 * Math.max(1, rewardId)), _reward_entry(1605, 5, 16050002)], {
        ReceivedList: state.ReceivedList,
        NotReceiveList: state.NotReceiveList,
      });
    }
  }

  // StartWorkReward (StartworkRewardLayer -> StartWorkReward.{GetStartworkRewardInfo, GetStartworkReward}).
  if (key.startsWith("startworkreward.")) {
    const feature = "startwork_reward";
    const today = _vnDayIndex(now);
    // Monday = 1 .. Sunday = 7 (UTC+7 Vietnam time)
    const vnDay = new Date((now + 7 * 3600) * 1000).getUTCDay();
    const weekday = vnDay === 0 ? 7 : vnDay;
    let state = _state(conn, player_id, feature, { LastClaimDay: -1 });
    const weekdayRewards = {
      1: { Diamond: 100, Multiple: 1, Resource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 100 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 50000 }] },
      2: { Diamond: 100, Multiple: 1, Resource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 100 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 5 }] },
      3: { Diamond: 150, Multiple: 1, Resource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 150 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 80000 }] },
      4: { Diamond: 150, Multiple: 1, Resource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 150 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 2 }] },
      5: { Diamond: 200, Multiple: 2, Resource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 200 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 100000 }] },
      6: { Diamond: 250, Multiple: 2, Resource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 250 }, { ResourceTypeSub: 1605, ModelId: 16050002, Count: 3 }] },
      7: { Diamond: 300, Multiple: 2, Resource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 300 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 200000 }] },
    };
    if (key === "startworkreward.getstartworkrewardinfo") {
      return ok({
        StartWorkReward: Object.entries(weekdayRewards).map(([d, cfg]) => ({ [d]: cfg })),
        CanReceive: _int(state.LastClaimDay, -1) !== today,
        Weekday: weekday,
      });
    }
    if (_int(state.LastClaimDay, -1) === today) {
      return err("Hôm nay bạn đã nhận quà khởi công rồi");
    }
    state.LastClaimDay = today;
    const todayCfg = weekdayRewards[weekday] || weekdayRewards[1];
    const entries = todayCfg.Resource.map((r) => _reward_entry(r.ResourceTypeSub, r.Count, r.ModelId));
    return _claim_res(feature, state, entries, { Weekday: weekday, CanReceive: false });
  }

  // Bounty and time-spike login gifts.
  if (key === "limitthebounty.getinfo" || key === "limitthebounty.receivedreward") {
    const feature = "limit_bounty";
    let state = _state(conn, player_id, feature, { Claimed: false });
    const bountyReward = _groups([_reward_entry(1111, 50)]);
    if (key.endsWith(".getinfo")) {
      return ok({
        BaseGetGameResourceList: bountyReward,
        BaseGetGameRes: bountyReward,
        EndDate: end_time,
        TriggerLv: 20,
      });
    }
    const pRow = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
    const pLv = _int(pRow?.lv ?? pRow?.[0], 1);
    if (!temp_unlimited_config.is_unlimited() && pLv < 20) {
      return err("Cần đạt cấp 20 để nhận thưởng");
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
    const spikeReward = _groups([_reward_entry(1111, 50)]);
    if (key.endsWith(".getinfo")) {
      return ok({
        BaseGetGameResourceList: spikeReward,
        BaseGetGam: spikeReward,
        EndDate: end_time,
        ReceiveMoney: 0,
        TriggerLv: 10,
      });
    }
    const pRow = conn.execute("SELECT lv FROM players WHERE player_id = ?", [player_id]).fetchone();
    const pLv = _int(pRow?.lv ?? pRow?.[0], 1);
    if (!temp_unlimited_config.is_unlimited() && pLv < 10) {
      return err("Cần đạt cấp 10 để nhận thưởng");
    }
    if (state.Claimed) {
      return err(_UNAVAILABLE);
    }
    state.Claimed = true;
    return _claim_res(feature, state, [_reward_entry(1111, 50)]);
  }

  // Monthly sign-in (strict VN calendar day + 50 KC makeup for missed past days).
  if (key.startsWith("monthsigninfo.")) {
    const feature = "month_sign";
    record_daily_login_progress(conn, player_id, now);
    const { monthKey, dayOfMonth, daysInMonth } = _vnMonthMeta(now);
    const MAKEUP_COST_DIAMOND = 50;
    let state = _state(conn, player_id, feature, { MonthKey: monthKey, ClaimedDays: [] });
    if (state.MonthKey !== monthKey) {
      state.MonthKey = monthKey;
      state.ClaimedDays = [];
    }
    if (!Array.isArray(state.ClaimedDays)) state.ClaimedDays = [];
    const rewardForDay = (id) => {
      if (id % 5 === 0) return { str: `1111,0,${100 + id * 10}`, entry: _reward_entry(1111, 100 + id * 10) };
      if (id % 3 === 0) return { str: "1605,16050001,5", entry: _reward_entry(1605, 5, 16050001) };
      if (id % 2 === 0) return { str: `1112,0,${20000 + id * 2000}`, entry: _reward_entry(1112, 20000 + id * 2000) };
      return { str: "1111,0,100", entry: _reward_entry(1111, 100) };
    };
    if (key.endsWith(".getinfo")) {
      return ok([...Array(daysInMonth)].map((_, i) => {
        const id = i + 1;
        const claimed = state.ClaimedDays.includes(id);
        // 2 = đã nhận, 1 = đúng ngày hôm nay (miễn phí), 3 = ngày đã lỡ (bù 50 KC), 0 = chưa tới ngày
        const canDraw = claimed ? 2 : (id === dayOfMonth ? 1 : (id < dayOfMonth ? 3 : 0));
        return {
          Id: id,
          TodayDay: dayOfMonth,
          CanDraw: canDraw,
          MakeupCost: (!claimed && id < dayOfMonth) ? MAKEUP_COST_DIAMOND : 0,
          ResourceList: rewardForDay(id).str,
          NeedVip: 0,
          Multiple: 1,
        };
      }));
    }
    const day_id = _int(item.Id ?? _arg(args, 0, 0), 0);
    if (day_id < 1 || day_id > daysInMonth) {
      return err("Ngày điểm danh không hợp lệ");
    }
    if (state.ClaimedDays.includes(day_id)) {
      return err("Ngày này đã điểm danh rồi");
    }
    // Strict calendar day check: never allow claiming future days!
    if (day_id > dayOfMonth) {
      return err(`Chưa tới ngày ${day_id} (hôm nay là ngày ${dayOfMonth}), không thể điểm danh`);
    }
    let spendAv = {};
    if (day_id < dayOfMonth) {
      // Missed past day -> requires 50 Diamonds makeup fee
      const pRow = conn.execute("SELECT diamond FROM players WHERE player_id = ?", [player_id]).fetchone();
      const curDia = Math.max(0, _int(pRow?.diamond ?? pRow?.[0], 0));
      if (curDia < MAKEUP_COST_DIAMOND) {
        return err(`Cần ${MAKEUP_COST_DIAMOND} Kim Cương để điểm danh bù ngày ${day_id}`);
      }
      const newDia = curDia - MAKEUP_COST_DIAMOND;
      conn.execute("UPDATE players SET diamond = ? WHERE player_id = ?", [newDia, player_id]);
      spendAv = { Diamond: newDia };
    }
    state.ClaimedDays.push(day_id);
    const rewardGroups = _groups([rewardForDay(day_id).entry]);
    const rewardAv = grant_reward_list(conn, player_id, rewardGroups, ctx);
    _save(conn, player_id, feature, state);
    return ok(rewardGroups, { ...spendAv, ...(rewardAv || {}) });
  }

  // VIP Daily Welfare (VipWelfareLayer) — VN UTC+7 midnight reset.
  if (key.startsWith("vipwelfare.")) {
    const feature = "vip_welfare";
    const today = Math.floor((now + 7 * 3600) / 86400);
    let state = _state(conn, player_id, feature, { LastDay: -1 });
    const row = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
    const vip = Math.max(0, _int(row?.vip ?? row?.[0], 0));
    // Balanced x1.5 VIP Daily Welfare (materials + gold focused, modest diamond)
    const diamondCount = 150 + vip * 75;
    const goldCount = 100000 * (vip + 1);
    const refineStoneCount = 10 + vip * 5;
    const breakStoneCount = 5 + vip * 5;
    const resList = [
      { ResourceTypeSub: 1111, ModelId: 0, Count: diamondCount },
      { ResourceTypeSub: 1112, ModelId: 0, Count: goldCount },
      { ResourceTypeSub: 1605, ModelId: 16050001, Count: refineStoneCount },
      { ResourceTypeSub: 1605, ModelId: 16050065, Count: breakStoneCount },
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
      _reward_entry(1605, refineStoneCount, 16050001),
      _reward_entry(1605, breakStoneCount, 16050065),
    ]);
  }

  // Level Plan (Quỹ Đầu Tư - LevelPlanLayer).
  if (key.startsWith("lvplan.")) {
    const feature = "lv_plan";
    let state = _state(conn, player_id, feature, { Opened: false, Claimed: [] });
    if (!Array.isArray(state.Claimed)) state.Claimed = [];
    const pRow = conn.execute("SELECT vip, lv FROM players WHERE player_id = ?", [player_id]).fetchone();
    const vip = Math.max(0, _int(pRow?.[0], 0));
    const lv = Math.max(1, _int(pRow?.[1], 1));
    if (state.Claimed.length > 0 && !state.Opened) state.Opened = true;
    const lvPlanRewards = {
      10: 3000, 15: 4500, 20: 5250, 25: 6000, 30: 6750,
      35: 7500, 40: 8250, 45: 9000, 50: 9750, 55: 13320,
    };
    const isEligibleVip = vip >= 11 || temp_unlimited_config.is_unlimited() || state.Opened;
    if (key.endsWith(".getlvplaninfo")) {
      const canList = isEligibleVip
        ? Object.keys(lvPlanRewards).map(Number).filter((reqLv) => lv >= reqLv && !state.Claimed.includes(reqLv))
        : [];
      return ok({
        IfOpenLvPlan: (state.Opened || vip >= 11) ? 1 : 0,
        CanRewardLvList: canList,
        RewardLvList: state.Claimed,
      });
    }
    if (key.endsWith(".openlvplan")) {
      if (vip < 11 && !temp_unlimited_config.is_unlimited()) {
        return err("Cần đạt VIP 11 để mở Quỹ Trưởng Thành");
      }
      state.Opened = true;
      _save(conn, player_id, feature, state);
      return ok({ IfOpenLvPlan: 1 });
    }
    const targetLv = _int(item.LV ?? _arg(args, 0, 0), 0);
    const amount = lvPlanRewards[targetLv];
    if (!amount || lv < targetLv || state.Claimed.includes(targetLv)) {
      return err(_UNAVAILABLE);
    }
    if (!isEligibleVip) {
      return err("Cần đạt VIP 11 để mua gói Quỹ Trưởng Thành");
    }
    const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", 1500);
    if (!okSpend) {
      return err("Không đủ 1.500 Kim Cương để mua gói này");
    }
    state.Opened = true;
    state.Claimed.push(targetLv);
    const [st, val, claimAv, msg] = _claim_res(feature, state, [_reward_entry(1111, amount)]);
    return [st, val, { ...(spendAv || {}), ...(claimAv || {}) }, msg];
  }

  // Giftcode redemption (CDKExchangeLayer -> ActiveGift.ActiveGift) linked with adnim.html.
  if (key === "activegift.activegift") {
    const code = String(item.Code ?? _arg(args, 0, "")).replace(/[^A-Za-z0-9_-]/g, "");
    const res = admin_engine.redeemGiftCode(conn, player_id, code, ctx);
    if (!res.ok) {
      return err(res.error || "Giftcode không hợp lệ", null, res.errCode || -8901);
    }
    return ok({ BaseGetGameResourceList: res.displayGroups || res.groups || [] }, res.avatar || {});
  }

  // Returning-player activities.
  if (key.startsWith("oldplayer.")) {
    const feature = "old_player";
    const vnToday = _vnDayIndex(now);
    let state = _state(conn, player_id, feature, {
      DailyDay: -1, BackClaimed: false, BackTime: now - 3600,
    });
    const backRewards = Array.from({ length: 7 }, (_, i) => ({
      Days: i + 1,
      RewardType: 1,
      Reward: "1111,0,300||1112,0,100000||1605,16050001,10",
    }));
    const dailyRewards = Array.from({ length: 7 }, (_, i) => ({
      Days: i + 1,
      RewardType: 2,
      Reward: "1111,0,150||1112,0,50000||1603,16030006,2",
    }));
    const dailyClaims = _int(state.DailyClaims, _int(state.DailyDay, -1) >= 0 ? 1 : 0);
    const buildOldPlayerInfo = () => {
      const tracker = record_daily_login_progress(conn, player_id, now);
      const dailyUnavailable = _int(state.DailyClaims, dailyClaims) >= dailyRewards.length
        || _int(state.DailyDay, -1) === vnToday;
      return {
        IsOldPlayer: true,
        CurrentDay: Math.max(1, Math.min(7, _int(tracker?.TotalDays, 1))),
        OpenDay: 7,
        BackTime: _int(state.BackTime, now - 3600),
        IsReceiveBackReward: Boolean(state.BackClaimed),
        IsReceiveDailyReward: dailyUnavailable,
        ReceiveDaily: dailyUnavailable,
        ReceiveBack: Boolean(state.BackClaimed),
      };
    };
    if (key.endsWith(".getinfo")) {
      return ok({
        Config: [...backRewards, ...dailyRewards],
        OldPlayerInfo: buildOldPlayerInfo(),
      });
    }
    if (key.endsWith(".receivedailyreward")) {
      if (_int(state.DailyDay, -1) === vnToday) {
        return err("Hôm nay bạn đã nhận quà hàng ngày rồi");
      }
      if (dailyClaims >= dailyRewards.length) return err(_UNAVAILABLE);
      state.DailyClaims = dailyClaims + 1;
      state.DailyDay = vnToday;
      return _claim_res(feature, state,
        [_reward_entry(1111, 150), _reward_entry(1112, 50000), _reward_entry(1603, 2, 16030006)],
        { OldPlayerInfo: buildOldPlayerInfo() },
      );
    }
    if (state.BackClaimed) {
      return err("Quà trở về đã nhận rồi");
    }
    state.BackClaimed = true;
    return _claim_res(feature, state,
      [_reward_entry(1111, 300), _reward_entry(1112, 100000), _reward_entry(1605, 10, 16050001)],
      { OldPlayerInfo: buildOldPlayerInfo() },
    );
  }

  if (key.startsWith("oldplayernewserver.")) {
    const feature = "old_player_new_server";
    const vnToday = _vnDayIndex(now);
    const pRow = conn.execute("SELECT lv, vip FROM players WHERE player_id = ?", [player_id]).fetchone();
    const pLv = Math.max(1, _int(pRow?.[0], 1));
    const pVip = Math.max(0, _int(pRow?.[1], 0));
    let state = _state(conn, player_id, feature, {
      ExchangeDay: vnToday,
      ExchangeCounts: {},
      DoubleDomain: false,
      LevelRewards: [],
    });
    if (!state.ExchangeCounts || typeof state.ExchangeCounts !== "object" || _int(state.ExchangeDay, -1) !== vnToday) {
      state.ExchangeDay = vnToday;
      state.ExchangeCounts = {};
    }
    if (!Array.isArray(state.LevelRewards)) state.LevelRewards = [];
    const lvDefs = [
      { Id: 10, NeedLv: 10, Reward: "1111,0,200||1112,0,50000" },
      { Id: 20, NeedLv: 20, Reward: "1111,0,400||1605,16050001,10" },
      { Id: 30, NeedLv: 30, Reward: "1111,0,600||1605,16050002,5" },
      { Id: 40, NeedLv: 40, Reward: "1111,0,1000||1605,16050003,10" },
      { Id: 50, NeedLv: 50, Reward: "1111,0,1500||1602,16020013,1" },
    ];
    const exDefs = [
      { Id: 1, ConsumeResource: "1111,0,100", ExchangeResource: "1605,16050001,20", ExcMaxNum: 5, NeedVipLv: 0 },
      { Id: 2, ConsumeResource: "1111,0,300", ExchangeResource: "1605,16050002,10", ExcMaxNum: 3, NeedVipLv: 1 },
      { Id: 3, ConsumeResource: "1112,0,100000", ExchangeResource: "1603,16030006,2", ExcMaxNum: 5, NeedVipLv: 0 },
    ];
    const receiveExchangeStr = Object.entries(state.ExchangeCounts)
      .map(([k, v]) => `${k},${v}`)
      .join("|");
    const reciveLvList = state.LevelRewards.join(",");

    if (key.endsWith(".getinfo")) {
      return ok({
        OldPlayerInfo: {
          Reward: "1111,0,1000",
          IsReceive: Boolean(state.DoubleDomain),
          EndTime: end_time,
        },
        Reward: {
          ReceiveLvStr: reciveLvList,
          EndTime: end_time,
        },
        LevelReward: lvDefs,
        Exchange: {
          ReceiveExchangeStr: receiveExchangeStr,
          EndTime: end_time,
        },
        ExchangeList: exDefs,
      });
    }
    if (key.endsWith(".itemexchange")) {
      const exId = _int(item.Id ?? _arg(args, 0, 1), 1);
      const exDef = exDefs.find((d) => d.Id === exId);
      if (!exDef) return err("Mục đổi không tồn tại");
      if (pVip < exDef.NeedVipLv && !temp_unlimited_config.is_unlimited()) {
        return err(`Cần VIP ${exDef.NeedVipLv} để đổi gói này`);
      }
      const used = _int(state.ExchangeCounts[String(exId)], 0);
      if (used >= exDef.ExcMaxNum) {
        return err("Đã hết lượt đổi hôm nay");
      }
      const [okSpend, spendAv, spendMsg] = spend_resource_str(conn, player_id, exDef.ConsumeResource, ctx);
      if (!okSpend) return err(spendMsg || "Không đủ tài nguyên để đổi");
      state.ExchangeCounts[String(exId)] = used + 1;
      const nextStr = Object.entries(state.ExchangeCounts).map(([k, v]) => `${k},${v}`).join("|");
      const outEntries = _parse_res_triple_str(exDef.ExchangeResource);
      const [st, val, claimAv, msg] = _claim_res(feature, state, outEntries, {
        ReceiveExchangeStr: nextStr,
      });
      return [st, val, { ...(spendAv || {}), ...(claimAv || {}) }, msg];
    }
    if (key.endsWith(".receivedoubledomain")) {
      if (state.DoubleDomain) {
        return err("Bạn đã nhận hoàn trả kim cương rồi");
      }
      state.DoubleDomain = true;
      return _claim_res(feature, state, [_reward_entry(1111, 1000)], { IsReceive: true });
    }
    const lvId = Math.max(1, _int(item.Id ?? _arg(args, 0, 10), 10));
    const lvDef = lvDefs.find((d) => d.Id === lvId);
    if (!lvDef) return err("Mốc thưởng không tồn tại");
    if (state.LevelRewards.includes(lvId)) {
      return err("Bạn đã nhận quà cấp độ này rồi");
    }
    if (pLv < lvDef.NeedLv && !temp_unlimited_config.is_unlimited()) {
      return err(`Chưa đạt Lv.${lvDef.NeedLv}`);
    }
    state.LevelRewards.push(lvId);
    const outEntries = _parse_res_triple_str(lvDef.Reward);
    return _claim_res(feature, state, outEntries, {
      reciveLvList: state.LevelRewards.join(","),
      ReceiveExchangeStr: receiveExchangeStr,
    });
  }

  // Real Recharge & VIP System (VietQR Auto: GetChargeList / CreateVietQROrder / CheckOrderStatus).
  if (key === "playercharge.getchargelist") {
    const feature = "player_charge_events";
    const state = _state(conn, player_id, feature, {
      Orders: [],
      PendingOrders: {},
      OrderHistory: [],
      FirstUsedProducts: [],
      VipEXP: 0,
      TotalChargePoint: 0,
    });
    const usedFirst = new Set(Array.isArray(state.FirstUsedProducts) ? state.FirstUsedProducts.map(String) : []);
    const payCfg = vietqr.getPublicPaymentConfig(conn);
    const pricesVnd = {};
    for (const d of payCfg.products?.diamonds || []) pricesVnd[d.ProductId] = d.PriceVnd;
    const list = _CHARGE_PRODUCTS.map((p) => {
      const isFirst = !usedFirst.has(p.ProductId);
      const promoBonus = payCfg.bonusPercent > 0 ? Math.floor((p.GamePoint * payCfg.bonusPercent) / 100) : 0;
      return {
        ProductId: p.ProductId,
        ChargePoint: p.ChargePoint,
        GamePoint: p.GamePoint,
        GiveGamePoint: (isFirst ? p.GamePoint : p.GiveGamePoint) + promoBonus,
        IsFirst: isFirst,
        Ratio: isFirst ? p.FirstRatio : 1,
        DoubleFlag: isFirst ? 1 : 0,
        PriceVnd: pricesVnd[p.ProductId] || vietqr.getPricePreset("A")[p.ProductId] || p.ChargePoint * 3000,
        VietQREnabled: payCfg.enabled,
        BankConfigured: payCfg.bankConfigured,
        Provider: payCfg.provider,
        WebTopupUrl: payCfg.webTopupUrl,
      };
    });
    return ok(list);
  }

  if (key === "playercharge.createvietqrorder") {
    const rawArg0 = item.ProductId ?? item.CardId ?? _arg(args, 0, "");
    const rawArg1 = item.CardId ?? _arg(args, 1, 0);
    const isCard = Boolean(item.IsMonthCard) || _int(rawArg1, 0) > 0 || String(rawArg0 || "").includes("monthcard");
    try {
      const created = vietqr.createVietQROrderSync(conn, {
        playerId: player_id,
        productId: String(rawArg0 || "").trim(),
        cardId: isCard ? (_int(rawArg1, 0) || (String(rawArg0).includes("2") ? 2 : 1)) : 0,
        chargePoint: _int(item.ChargePoint, 0),
        source: "ingame",
      });
      return ok(created);
    } catch (e) {
      return err(String(e?.message || "Không tạo được đơn VietQR!"));
    }
  }

  if (key === "playercharge.checkorderstatus") {
    const codeOrId = String(item.OrderId ?? item.PayCode ?? _arg(args, 0, "")).trim();
    if (!codeOrId) return err("Thiếu mã đơn nạp!");
    const info = vietqr.getPublicOrderStatus(conn, codeOrId);
    if (!info) return err("Không tìm thấy đơn nạp!");
    if (info.PlayerId && String(info.PlayerId) !== String(player_id)) {
      return err("Đơn nạp không thuộc tài khoản hiện tại!");
    }
    if (info.Status === 1) {
      const bonusModels = [16050061, 16050027, 16050103];
      const goodsRows = conn.execute(
        "SELECT id, goods_model_id, num FROM player_goods WHERE player_id = ? AND goods_model_id IN (16050061, 16050027, 16050103) AND num > 0",
        [player_id]
      ).fetchall();
      const goodsInfoMap = {};
      for (const mId of bonusModels) {
        goodsInfoMap[String(mId)] = [];
      }
      for (const r of (goodsRows || [])) {
        const gId = String(r.id ?? r[0] ?? "");
        const mId = _int(r.goods_model_id ?? r[1], 0);
        const num = _int(r.num ?? r[2], 0);
        const keyStr = String(mId);
        if (gId && num > 0 && goodsInfoMap[keyStr]) {
          goodsInfoMap[keyStr].push({ Id: gId, GoodsModelId: mId, Num: num });
        }
      }
      return ok(info, {
        Diamond: info.CurrentDiamond,
        Vip: info.CurrentVip,
        VipEXP: info.VipEXP,
        GoodsInfo: goodsInfoMap,
      });
    }
    return ok(info);
  }

  if (key === "playercharge.generateorderid") {
    const feature = "player_charge_events";
    let state = _state(conn, player_id, feature, {
      Orders: [],
      PendingOrders: {},
      OrderHistory: [],
      FirstUsedProducts: [],
      VipEXP: 0,
      TotalChargePoint: 0,
    });
    if (!state.PendingOrders || typeof state.PendingOrders !== "object") state.PendingOrders = {};
    if (!_has_legacy_pending_capacity(state.PendingOrders)) return err("Có quá nhiều đơn nạp đang chờ xử lý");
    const productId = String(item.ProductId ?? _arg(args, 0, _CHARGE_PRODUCTS[0].ProductId)).trim() || _CHARGE_PRODUCTS[0].ProductId;
    const prod = _CHARGE_PRODUCTS.find((p) => p.ProductId === productId)
      || _CHARGE_PRODUCTS.find((p) => String(p.ChargePoint) === productId)
      || _CHARGE_PRODUCTS[0];
    const orderId = `ORD-${prod.ChargePoint}-${now}-${uuid4().slice(0, 8)}`;
    const pRow = mp.getPlayerRow(conn, player_id);
    const pending = {
      OrderId: orderId,
      PlayerId: String(player_id),
      PlayerName: String(pRow?.player_name || ctx?.player_name || "Chiến Binh"),
      ServerId: mp.safeInt(pRow?.server_id, 1),
      ProductId: prod.ProductId,
      IsMonthCard: false,
      CardId: 0,
      ChargePoint: prod.ChargePoint,
      Status: 0,
      CreatedAt: now,
    };
    state.PendingOrders[orderId] = pending;
    _save(conn, player_id, feature, state);
    _record_global_charge_order(conn, pending);
    // RechargeScene.lua:1528 expects a plain string OrderId for PlayerCharge.GenerateOrderID!
    return ok(orderId);
  }

  if (key === "playercharge.confirmorder") {
    // SECURITY LOCK: Production clients MUST NEVER self-confirm orders.
    // Only authenticated SePay/PayOS webhooks or Admin reconciliation may credit orders.
    if (String(process.env.ALLOW_DEV_MOCK_CHARGE || "") !== "1") {
      return err("Đơn nạp chỉ được xác nhận tự động qua chuyển khoản VietQR hoặc Admin đối soát!");
    }
    const feature = "player_charge_events";
    let state = _state(conn, player_id, feature, {
      Orders: [],
      PendingOrders: {},
      OrderHistory: [],
      FirstUsedProducts: [],
      VipEXP: 0,
      TotalChargePoint: 0,
    });
    if (!Array.isArray(state.Orders)) state.Orders = [];
    if (!state.PendingOrders || typeof state.PendingOrders !== "object") state.PendingOrders = {};
    if (!Array.isArray(state.OrderHistory)) state.OrderHistory = [];
    if (!Array.isArray(state.FirstUsedProducts)) state.FirstUsedProducts = [];

    const rawArg0 = item.OrderId ?? item.Id ?? _arg(args, 0, "");
    const rawArg1 = item.ProductId ?? _arg(args, 1, "");
    const rawStr = String(rawArg0 ?? "").trim();
    if (rawStr === "__proto__" || rawStr === "constructor" || rawStr === "prototype") return err(_INVALID);

    // Idempotency guard: if this exact OrderId was already confirmed, return existing receipt without double-crediting
    const existingDone = state.OrderHistory.find((o) => rawStr && String(o.OrderId) === rawStr && _int(o.Status, 0) === 1);
    if (existingDone) {
      return ok({
        OrderId: existingDone.OrderId,
        Status: 1,
        AlreadyConfirmed: true,
        TotalDiamond: existingDone.TotalDiamond,
        Vip: existingDone.VipAfter,
        VipEXP: existingDone.VipEXP,
      });
    }

    const pending = rawStr && Object.hasOwn(state.PendingOrders, rawStr) ? state.PendingOrders[rawStr] : null;
    if (pending && pending.OrderId !== rawStr) return err(_INVALID);
    const maxChargePoint = Math.max(..._CHARGE_PRODUCTS.map((p) => p.ChargePoint));
    let isMonthCard = Boolean(pending?.IsMonthCard);
    let cardId = _int(pending?.CardId, 0);
    let productId = String(pending?.ProductId || rawArg1 || "").trim();
    let chargePoint = _int(pending?.ChargePoint, 0);

    if (!pending) {
      if (rawStr.startsWith("com.inuyasha.monthcard") || rawStr.startsWith("MC-")) {
        isMonthCard = true;
        cardId = rawStr.includes("2") ? 2 : 1;
        const cSpec = _CARD_MODELS[cardId];
        productId = cSpec.ProductId;
        chargePoint = cSpec.Price;
      } else {
        const byProd = _CHARGE_PRODUCTS.find((p) => p.ProductId === rawStr || p.ProductId === productId);
        if (!byProd && Number(rawArg0) > maxChargePoint) return err(_INVALID);
        const numericAmt = _int(rawArg0, 0);
        const byAmt = numericAmt > 0 ? _CHARGE_PRODUCTS.find((p) => p.ChargePoint === numericAmt) : null;
        if (byProd) {
          productId = byProd.ProductId;
          chargePoint = byProd.ChargePoint;
        } else if (byAmt) {
          productId = byAmt.ProductId;
          chargePoint = byAmt.ChargePoint;
        } else if (numericAmt > 0) {
          productId = `com.inuyasha.tier${numericAmt}`;
          chargePoint = numericAmt;
        } else {
          productId = _CHARGE_PRODUCTS[0].ProductId;
          chargePoint = _CHARGE_PRODUCTS[0].ChargePoint;
        }
      }
    }
    if (chargePoint > maxChargePoint) return err(_INVALID);

    const orderId = pending ? pending.OrderId : (rawStr && !/^\d+$/.test(rawStr) ? rawStr : `ORD-${chargePoint}-${now}-${uuid4().slice(0, 6)}`);
    const prodSpec = _CHARGE_PRODUCTS.find((p) => p.ProductId === productId || p.ChargePoint === chargePoint) || null;
    let baseDiamond = 0;
    let bonusDiamond = 0;
    let isFirstDouble = false;

    if (isMonthCard) {
      const cSpec = _CARD_MODELS[cardId === 2 ? 2 : 1];
      baseDiamond = cSpec.Price * 10;
      bonusDiamond = Math.max(0, cSpec.BuyDiamond - baseDiamond);
      // Activate MonthCard in event_card
      const cardState = _state(conn, player_id, "event_card", {
        Cards: {
          "1": { CardId: 1, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
          "2": { CardId: 2, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
        },
      });
      if (!cardState.Cards || typeof cardState.Cards !== "object") cardState.Cards = {};
      const ck = String(cSpec.CardId);
      const curCard = cardState.Cards[ck] || { CardId: cSpec.CardId, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 };
      curCard.ExpireTime = Math.max(_int(curCard.ExpireTime, 0), now) + cSpec.ContinueDays * 86400;
      curCard.BuyClaimed = true;
      cardState.Cards[ck] = curCard;
      _save(conn, player_id, "event_card", cardState);
    } else {
      baseDiamond = prodSpec ? prodSpec.GamePoint : chargePoint * 10;
      if (!state.FirstUsedProducts.includes(productId)) {
        isFirstDouble = true;
        bonusDiamond = baseDiamond; // x2 first-time bonus
        state.FirstUsedProducts.push(productId);
      } else {
        bonusDiamond = prodSpec ? prodSpec.GiveGamePoint : Math.floor(baseDiamond * 0.1);
      }
    }

    const totalDiamond = Math.max(10, baseDiamond + bonusDiamond);
    const vipExpGain = Math.max(10, chargePoint * 10);

    // 1. Update players.diamond and players.vip in SQLite
    const pRow = mp.getPlayerRow(conn, player_id);
    const curDiamond = mp.safeInt(pRow?.diamond, 0);
    const curVip = mp.safeInt(pRow?.vip, 0);
    const nextDiamond = Math.min(Number.MAX_SAFE_INTEGER, curDiamond + totalDiamond);
    const nextVipExp = Math.min(Number.MAX_SAFE_INTEGER, _int(state.VipEXP, 0) + vipExpGain);
    const calcVip = _calc_vip_level(nextVipExp);
    const nextVip = Math.max(curVip, calcVip);
    conn.execute("UPDATE players SET diamond = ?, vip = ? WHERE player_id = ?", [nextDiamond, nextVip, player_id]);

    // 2. Update FirstCharge (player_charge)
    const firstChargeState = _state(conn, player_id, "player_charge", { ChargeNum: 0, DrawNums: [] });
    firstChargeState.ChargeNum = _int(firstChargeState.ChargeNum, 0) + chargePoint;
    _save(conn, player_id, "player_charge", firstChargeState);

    // 3. Update TimedInfo (timed_charge: Single / Total / Days / DoubleDiamond) — Vietnam timezone (UTC+7)
    const todayVn = Math.floor((now + 7 * 3600) / 86400);
    const timedCharge = _state(conn, player_id, "timed_charge", {
      ChargeDays: 0, ChargeNum: 0, MaxSingle: 0, LastChargeDay: -1, DailyCharge: 0, DailyCountedDay: -1,
      DaysClaimed: [], SingleClaimedIds: [], TotalClaimed: [],
    });
    timedCharge.ChargeNum = _int(timedCharge.ChargeNum, 0) + chargePoint;
    timedCharge.MaxSingle = Math.max(_int(timedCharge.MaxSingle, 0), chargePoint);
    if (_int(timedCharge.LastChargeDay, -1) !== todayVn) {
      timedCharge.LastChargeDay = todayVn;
      timedCharge.DailyCharge = chargePoint;
    } else {
      timedCharge.DailyCharge = _int(timedCharge.DailyCharge, 0) + chargePoint;
    }
    if (timedCharge.DailyCharge >= 6 && _int(timedCharge.DailyCountedDay, -1) !== todayVn) {
      timedCharge.DailyCountedDay = todayVn;
      timedCharge.ChargeDays = _int(timedCharge.ChargeDays, 0) + 1;
    }
    _save(conn, player_id, "timed_charge", timedCharge);

    // 4. Update TimedChargeGift (single-recharge choice gift, daily reset in VN timezone)
    const giftState = _state(conn, player_id, "timed_charge_gift", { QualCounts: {}, ClaimedIds: [], LastResetDay: todayVn });
    if (_int(giftState.LastResetDay, -1) !== todayVn) {
      giftState.QualCounts = {};
      giftState.ClaimedIds = [];
      giftState.LastResetDay = todayVn;
    }
    if (!giftState.QualCounts || typeof giftState.QualCounts !== "object") giftState.QualCounts = {};
    for (const tierAmt of [6, 30, 98, 198, 328, 648]) {
      if (chargePoint >= tierAmt) {
        giftState.QualCounts[String(tierAmt)] = _int(giftState.QualCounts[String(tierAmt)], 0) + 1;
      }
    }
    _save(conn, player_id, "timed_charge_gift", giftState);

    // 4b. Update Millionaire (Đại Phú Ông): ChargeMoney + 1 Dice (16050103) per 6 CP (= 20k VND)
    const milState = _state(conn, player_id, "v600_millionaire", {
      Info: { ActivityId: 1, LatticeNum: 1, CircleNum: 0, DiceNum: 0, Reward: "", RewardIdStr: "", EndDate: now + 7 * 86400 },
      ChargeMoney: 0,
      DiceCarryCp: 0,
    });
    milState.ChargeMoney = _int(milState.ChargeMoney, 0) + chargePoint;
    const totalMilCp = _int(milState.DiceCarryCp, 0) + chargePoint;
    const diceToGrant = Math.floor(totalMilCp / 6);
    milState.DiceCarryCp = totalMilCp % 6;
    _save(conn, player_id, "v600_millionaire", milState);
    if (diceToGrant > 0) {
      // Grant 1 Dice (Đại Phú Ông 16050103) + 1 Golden Hammer (Đập Trứng 16050061) + 1 LuckDraw Ticket (Vòng Quay 16050027) per 6 CP (20k VND)
      grant_reward_list(
        conn,
        player_id,
        _groups([
          _reward_entry(1605, diceToGrant, 16050103),
          _reward_entry(1605, diceToGrant, 16050061),
          _reward_entry(1605, diceToGrant, 16050027),
        ]),
        ctx
      );
    }

    // 5. Update TimedChargeScore & TimedScoreRank (track cumulative EarnedScore so shop buys don't drop rank)
    const scoreState = _state(conn, player_id, "timed_charge_score", { Score: 0, EarnedScore: 0, RankScore: 0, Bought: {}, RankRewardClaimed: false });
    scoreState.Score = _int(scoreState.Score, 0) + vipExpGain;
    scoreState.EarnedScore = Math.max(_int(scoreState.EarnedScore, 0), _int(scoreState.RankScore, 0)) + vipExpGain;
    scoreState.RankScore = scoreState.EarnedScore;
    _save(conn, player_id, "timed_charge_score", scoreState);
    const sid = mp.getPlayerServerId(conn, player_id);
    const rankShared = mp.loadSharedState(conn, mp.serverScope(sid), "shared_timed_score_rank", () => ({ scores: {} }));
    if (!rankShared.scores || typeof rankShared.scores !== "object") rankShared.scores = {};
    rankShared.scores[String(player_id)] = {
      PlayerId: String(player_id),
      PlayerName: String(pRow?.player_name || ctx?.player_name || "Chiến Binh"),
      Score: scoreState.EarnedScore,
      UpdatedAt: now,
    };
    mp.saveSharedState(conn, mp.serverScope(sid), "shared_timed_score_rank", rankShared);

    // 6. Save order record in player history & global Admin reconciliation ledger
    state.VipEXP = nextVipExp;
    state.TotalChargePoint = _int(state.TotalChargePoint, 0) + chargePoint;
    if (!state.Orders.includes(orderId)) state.Orders.push(orderId);
    delete state.PendingOrders[orderId];
    const orderRecord = {
      OrderId: orderId,
      PlayerId: String(player_id),
      PlayerName: String(pRow?.player_name || ctx?.player_name || "Chiến Binh"),
      ServerId: sid,
      ProductId: productId,
      IsMonthCard: isMonthCard,
      CardId: cardId,
      ChargePoint: chargePoint,
      BaseDiamond: baseDiamond,
      BonusDiamond: bonusDiamond,
      TotalDiamond: totalDiamond,
      IsFirstDouble: isFirstDouble,
      VipBefore: curVip,
      VipAfter: nextVip,
      VipEXP: nextVipExp,
      Status: 1,
      CreatedAt: pending?.CreatedAt || now,
      ConfirmedAt: now,
    };
    state.OrderHistory.unshift(orderRecord);
    state.OrderHistory = state.OrderHistory.slice(0, 100);
    _save(conn, player_id, feature, state);
    _record_global_charge_order(conn, orderRecord);

    return ok(
      {
        OrderId: orderId,
        Status: 1,
        ChargePoint: chargePoint,
        BaseDiamond: baseDiamond,
        BonusDiamond: bonusDiamond,
        TotalDiamond: totalDiamond,
        IsFirstDouble: isFirstDouble,
        Vip: nextVip,
        VipEXP: nextVipExp,
      },
      {
        Diamond: nextDiamond,
        Vip: nextVip,
        VipEXP: nextVipExp,
      },
    );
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
    const pRowSt = conn.execute("SELECT lv, fap, star_count, tower_count FROM players WHERE player_id = ?", [player_id]).fetchone();
    const pLv = Math.max(1, _int(pRowSt?.lv ?? pRowSt?.[0], _player_level(conn, player_id)));
    const pFap = Math.max(0, _int(pRowSt?.fap ?? pRowSt?.[1], 0));
    const pStars = Math.max(0, _int(pRowSt?.star_count ?? pRowSt?.[2], 0));
    const loginTracker = record_daily_login_progress(conn, player_id, now);
    const loginDays = Math.max(1, _int(loginTracker?.TotalDays, 1));
    const openDay = Math.min(7, Math.max(1, loginDays));

    const chRow = conn.execute(
      "SELECT COALESCE(MAX(chapter_id), 10) FROM player_chapters WHERE player_id = ? AND chapter_id >= 11 AND chapter_id < 100 AND star_count > 0",
      [player_id]
    ).fetchone();
    const maxClearedCh = Math.max(0, _int(chRow?.[0], 10) - 10);
    const eliteRow = conn.execute(
      "SELECT COALESCE(MAX(chapter_id), 10) FROM player_battle_nodes WHERE player_id = ? AND mode = 'elite' AND flag > 0",
      [player_id]
    ).fetchone();
    const maxEliteCh = Math.max(0, _int(eliteRow?.[0], 10) - 10);

    // Aggregate real player progression metrics from DB tables & feature states
    const equipRows = conn.execute("SELECT equip_model_id, lv, step FROM player_equips WHERE player_id = ?", [player_id]).fetchall();
    const heroRows = conn.execute("SELECT id, lv, step, lianti_lv FROM player_heroes WHERE player_id = ?", [player_id]).fetchall();
    const slotRows = conn.execute("SELECT hero_id FROM player_slots WHERE player_id = ?", [player_id]).fetchall();
    const heroById = new Map(heroRows.map((h) => [String(h.id ?? h[0]), { lv: _int(h.lv ?? h[1], 1), step: _int(h.step ?? h[2], 0), lianti: _int(h.lianti_lv ?? h[3], 0) }]));
    const slottedHeroIds = slotRows.map((s) => String(s.hero_id ?? s[0] ?? "")).filter(Boolean);
    const slottedHeroes = slottedHeroIds.map((id) => heroById.get(id)).filter(Boolean);
    const totalSlotHeroLv = slottedHeroes.reduce((acc, h) => acc + h.lv, 0);
    const treasureCount = _int(conn.execute("SELECT COUNT(*) FROM player_treasures WHERE player_id = ?", [player_id]).fetchone()?.[0], 0);

    let maxWeaponLv = 0, maxHelmetLv = 0, maxArmorLv = 0, maxNeckLv = 0, totalEquipStep = 0;
    for (const eq of equipRows) {
      const mid = _int(eq.equip_model_id ?? eq[0], 0);
      const elv = _int(eq.lv ?? eq[1], 1);
      const estep = _int(eq.step ?? eq[2], 0);
      totalEquipStep += estep;
      const prefix = Math.floor(mid / 10000);
      if (prefix === 1301) maxWeaponLv = Math.max(maxWeaponLv, elv);
      else if (prefix === 1302) maxHelmetLv = Math.max(maxHelmetLv, elv);
      else if (prefix === 1303) maxArmorLv = Math.max(maxArmorLv, elv);
      else if (prefix === 1304) maxNeckLv = Math.max(maxNeckLv, elv);
    }

    const readFeatJson = (featName) => {
      const r = conn.execute("SELECT data_json FROM player_feature_state WHERE player_id = ? AND feature = ? LIMIT 1", [player_id, featName]).fetchone();
      if (!r?.[0]) return {};
      try { return JSON.parse(r[0]) || {}; } catch { return {}; }
    };
    const recJson = readFeatJson("hero_recruit");
    const totalRecruitPulls = _int(recJson.TotalPulls, 0);
    const pvpJson = readFeatJson("pvp");
    const pvpFightCount = Math.max(_int(pvpJson.FightCount, 0), _int(pvpJson.TotalFights, 0), _int(pvpJson.WinCount, 0));
    const pvpWinCount = Math.max(_int(pvpJson.WinCount, 0), _int(pvpJson.TotalWins, 0));
    const bddJson = readFeatJson("bddinfo");
    const bddStars = Math.max(_int(bddJson.TotalStar, 0), _int(bddJson.HistoryMaxStar, 0), _int(bddJson.StarCount, 0));
    const zcsfJson = readFeatJson("zcsf");
    const zcsfTotal = Math.max(_int(zcsfJson.TotalZcNum, 0), _int(zcsfJson.ZcNum, 0));
    const bossJson = readFeatJson("boss");
    const bossFights = Math.max(_int(bossJson.FightCount, 0), _int(bossJson.TotalFights, 0));
    const bossScore = Math.max(_int(bossJson.Score, 0), _int(bossJson.TotalScore, 0));
    const exploreJson = readFeatJson("explore");
    const exploreCount = Math.max(_int(exploreJson.TotalCount, 0), _int(exploreJson.ExploreCount, 0));
    const mystJson = readFeatJson("mystery_shop");
    const mystRefreshCount = Math.max(_int(mystJson.TotalRefresh, 0), _int(mystJson.RefreshCount, 0));
    const dailyJson = readFeatJson("daily_tasks");
    const dailyProg = dailyJson.Progress || {};
    const teamDungeonCount = Math.max(_int(dailyProg["18"], 0), _int(readFeatJson("team_battle").FightCount, 0));
    const secretTreasureFights = Math.max(_int(readFeatJson("secret_treasure").FightCount, 0), _int(dailyProg["20"], 0));
    const secretTreasureMaxDmg = Math.max(_int(readFeatJson("secret_treasure").MaxDamage, 0), pFap);

    const computeProgress = (tid, taskObj) => {
      const conds = apk_full_parity_engine.get_success_target_conditions(tid);
      let reachedNum = _int(taskObj?.Num, 0);
      let maxSeq = 0;

      // Special 2-condition targets (cond1 = required count, cond2 = required level/step)
      if (tid === 5) {
        // Trùm Cường Hóa: cond1 equips at Lv >= cond2
        for (const c of conds) {
          const reqLv = Math.max(1, _int(c.cond2, 1));
          const cnt = equipRows.filter((e) => _int(e.lv ?? e[1], 1) >= reqLv).length;
          if (cnt >= c.cond1) maxSeq = Math.max(maxSeq, c.sequence);
          reachedNum = Math.max(reachedNum, cnt);
        }
        return { reachedNum, maxSeq };
      }
      if (tid === 6) {
        // Cao Thủ Đột Phá: cond1 slotted heroes at step >= cond2
        for (const c of conds) {
          const reqStep = Math.max(0, _int(c.cond2, 1));
          const cnt = slottedHeroes.filter((h) => h.step >= reqStep).length;
          if (cnt >= c.cond1) maxSeq = Math.max(maxSeq, c.sequence);
          reachedNum = Math.max(reachedNum, cnt);
        }
        return { reachedNum, maxSeq };
      }
      if (tid === 19) {
        // Tăng Cấp Tr.Bị (modelID 4918): 4 equips at step >= cond1
        for (const c of conds) {
          const cnt = equipRows.filter((e) => _int(e.step ?? e[2], 0) >= c.cond1).length;
          if (cnt >= 4) maxSeq = Math.max(maxSeq, c.sequence);
          reachedNum = Math.max(reachedNum, cnt);
        }
        return { reachedNum, maxSeq };
      }
      if (tid === 29) {
        // Tướng Chính Cam đạt Lv cond2 (cond1 count)
        for (const c of conds) {
          const reqLv = Math.max(1, _int(c.cond2, c.cond1));
          const cnt = slottedHeroes.filter((h) => h.lv >= reqLv).length;
          if (cnt >= Math.max(1, c.cond1)) maxSeq = Math.max(maxSeq, c.sequence);
          reachedNum = Math.max(reachedNum, cnt);
        }
        return { reachedNum, maxSeq };
      }

      if (tid === 1) reachedNum = Math.max(reachedNum, maxClearedCh);
      else if (tid === 2) reachedNum = Math.max(reachedNum, pLv);
      else if (tid === 3) reachedNum = Math.max(reachedNum, loginDays);
      else if (tid === 4) reachedNum = Math.max(reachedNum, totalRecruitPulls);
      else if (tid === 7 || tid === 8) reachedNum = Math.max(reachedNum, slottedHeroes.length);
      else if (tid === 9) reachedNum = Math.max(reachedNum, pStars);
      else if (tid === 10) reachedNum = Math.max(reachedNum, treasureCount);
      else if (tid === 11) reachedNum = Math.max(reachedNum, pvpFightCount);
      else if (tid === 13) reachedNum = Math.max(reachedNum, pvpWinCount);
      else if (tid === 14) reachedNum = Math.max(reachedNum, maxEliteCh);
      else if (tid === 15) reachedNum = Math.max(reachedNum, totalSlotHeroLv);
      else if (tid === 16) reachedNum = Math.max(reachedNum, mystRefreshCount);
      else if (tid === 17) reachedNum = Math.max(reachedNum, bossFights);
      else if (tid === 18) reachedNum = Math.max(reachedNum, bddStars);
      else if (tid === 22 || tid === 32) reachedNum = Math.max(reachedNum, Math.max(pLv, totalRecruitPulls));
      else if (tid === 23 || tid === 24) reachedNum = Math.max(reachedNum, Math.max(loginDays * 5, Math.floor(pLv / 2)));
      else if (tid === 25) reachedNum = Math.max(reachedNum, zcsfTotal);
      else if (tid === 26) reachedNum = Math.max(reachedNum, secretTreasureFights);
      else if (tid === 27) reachedNum = Math.max(reachedNum, teamDungeonCount);
      else if (tid === 31) reachedNum = Math.max(reachedNum, pFap);
      else if (tid === 33) reachedNum = Math.max(reachedNum, secretTreasureMaxDmg);
      else if (tid === 34) reachedNum = Math.max(reachedNum, totalEquipStep);
      else if (tid === 35) reachedNum = Math.max(reachedNum, bossScore);
      else if (tid === 36) reachedNum = Math.max(reachedNum, exploreCount);
      else if (tid === 37) reachedNum = Math.max(reachedNum, maxWeaponLv);
      else if (tid === 38) reachedNum = Math.max(reachedNum, maxHelmetLv);
      else if (tid === 39) reachedNum = Math.max(reachedNum, maxArmorLv);
      else if (tid === 40) reachedNum = Math.max(reachedNum, maxNeckLv);
      else if (tid === 41) reachedNum = Math.max(reachedNum, Math.max(maxWeaponLv, maxHelmetLv, maxArmorLv, maxNeckLv));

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
        Day: openDay,
        DrawDay: [],
        EndDate: nowTs() + 86400 * 7,
        EndTime: nowTs() + 86400 * 7,
        IsDrawTotal: state.TotalClaimed ? 1 : 0,
      });
    }
    if (key.endsWith(".getexchangeinfo")) {
      const reqDay = Math.max(1, Math.min(7, _int(_arg(args, 0, 1), 1)));
      const sid = mp.getPlayerServerId(conn, player_id);
      const sharedSp = mp.loadSharedState(conn, mp.serverScope(sid), "shared_success_purchase", () => ({ globalUsed: {} }));
      const personalUsed = state.PurchaseUsed && typeof state.PurchaseUsed === "object" ? state.PurchaseUsed : {};
      const actMap = {};
      for (let d = 1; d <= 7; d++) {
        actMap[String(d)] = [1, 2].map((seq) => {
          const k = `${d}:${seq}`;
          return {
            Sequence: seq,
            GlobalNum: _int(sharedSp.globalUsed?.[k], 0),
            PersonalNum: _int(personalUsed[k], 0),
          };
        });
      }
      return ok({
        Day: reqDay,
        ActivityList: actMap,
        ExchangeInfo: [
          { Id: 1, NeedNum: 5, Num: state.Tokens ?? 0, GoodsModelId: 16050001 },
        ],
      });
    }
    if (key.endsWith(".drawtotalreward")) {
      if (state.TotalClaimed) {
        return err(_UNAVAILABLE);
      }
      const doneCount = tasks.reduce((acc, t) => {
        const tid = _int(t.TargetId ?? t.Id, 0);
        const claimedSeqs = Array.isArray(state.ClaimedMap[String(tid)]) ? state.ClaimedMap[String(tid)] : [];
        const { maxSeq } = computeProgress(tid, t);
        const seq = Math.max(maxSeq, claimedSeqs.length > 0 ? Math.max(...claimedSeqs) : 0);
        return acc + (seq > 0 ? 1 : 0);
      }, 0);
      const required = Math.min(Math.max(1, tasks.length), Math.max(1, Math.ceil(tasks.length * 0.5)));
      if (!temp_unlimited_config.is_unlimited() && doneCount < required) {
        return err(`Cần hoàn thành ít nhất ${required} mục tiêu để nhận thưởng tổng (${doneCount}/${required})`);
      }
      state.TotalClaimed = true;
      return _claim_res(feature, state, [_reward_entry(1111, 1500), _reward_entry(1606, 1, 16060010), _reward_entry(1605, 500, 16050065)]);
    }
    if (key.endsWith(".exchange")) {
      // Rebalanced 7-day half-price deals matching new diamond economy (20k=600 KC .. 1M=60k KC)
      const purchaseCatalog = {
        "1:1": { day: 1, seq: 1, need: "1111,0,300", res: "1603,16030006,5", singleMax: 1, serverMax: 999999999, needVip: 0, needLv: 1 },
        "1:2": { day: 1, seq: 2, need: "1111,0,400", res: "1602,16020020,5", singleMax: 1, serverMax: 999999999, needVip: 1, needLv: 1 },
        "2:1": { day: 2, seq: 1, need: "1111,0,450", res: "1603,16030008,10", singleMax: 1, serverMax: 999999999, needVip: 0, needLv: 1 },
        "2:2": { day: 2, seq: 2, need: "1111,0,500", res: "1602,16020007,1", singleMax: 1, serverMax: 999999999, needVip: 2, needLv: 1 },
        "3:1": { day: 3, seq: 1, need: "1111,0,600", res: "1602,16020021,1", singleMax: 1, serverMax: 999999999, needVip: 0, needLv: 1 },
        "3:2": { day: 3, seq: 2, need: "1111,0,800", res: "1602,16020021,2", singleMax: 1, serverMax: 999999999, needVip: 2, needLv: 1 },
        "4:1": { day: 4, seq: 1, need: "1111,0,800", res: "1605,16050001,1000", singleMax: 1, serverMax: 999999999, needVip: 0, needLv: 1 },
        "4:2": { day: 4, seq: 2, need: "1111,0,900", res: "1602,16020013,1", singleMax: 1, serverMax: 999999999, needVip: 3, needLv: 1 },
        "5:1": { day: 5, seq: 1, need: "1111,0,900", res: "1602,16020029,2", singleMax: 1, serverMax: 999999999, needVip: 0, needLv: 1 },
        "5:2": { day: 5, seq: 2, need: "1111,0,2500", res: "1602,16020014,1", singleMax: 1, serverMax: 999999999, needVip: 3, needLv: 1 },
        "6:1": { day: 6, seq: 1, need: "1111,0,1500", res: "1116,0,2000", singleMax: 1, serverMax: 999999999, needVip: 0, needLv: 1 },
        "6:2": { day: 6, seq: 2, need: "1111,0,800", res: "1605,16050010,60", singleMax: 1, serverMax: 999999999, needVip: 4, needLv: 1 },
        "7:1": { day: 7, seq: 1, need: "1111,0,1200", res: "1606,16060015,1", singleMax: 1, serverMax: 999999999, needVip: 0, needLv: 1 },
        "7:2": { day: 7, seq: 2, need: "1111,0,2000", res: "1301,13010507,1", singleMax: 1, serverMax: 999999999, needVip: 5, needLv: 1 },
      };
      const exDay = _int(item.Day ?? _arg(args, 0, 1), 1);
      const exSeq = _int(item.Sequence ?? _arg(args, 1, 1), 1);
      const pair = `${exDay}:${exSeq}`;
      const spec = purchaseCatalog[pair];
      if (!spec) {
        return err("Gói mua ưu đãi không tồn tại");
      }
      if (!temp_unlimited_config.is_unlimited() && spec.day > openDay) {
        return err(`Gói mua ngày ${spec.day} chưa mở khóa`);
      }
      const pRow = conn.execute("SELECT vip, lv FROM players WHERE player_id = ?", [player_id]).fetchone();
      const pVip = Math.max(0, _int(pRow?.[0], 0));
      const pLvNow = Math.max(1, _int(pRow?.[1], 1));
      if (!temp_unlimited_config.is_unlimited() && (pVip < spec.needVip || pLvNow < spec.needLv)) {
        return err(`Cần đạt VIP ${spec.needVip} và Lv.${spec.needLv}`);
      }
      if (!state.PurchaseUsed || typeof state.PurchaseUsed !== "object") state.PurchaseUsed = {};
      const sid = mp.getPlayerServerId(conn, player_id);
      const sharedSp = mp.loadSharedState(conn, mp.serverScope(sid), "shared_success_purchase", () => ({ globalUsed: {} }));
      if (!sharedSp.globalUsed || typeof sharedSp.globalUsed !== "object") sharedSp.globalUsed = {};
      const pUsed = _int(state.PurchaseUsed[pair], 0);
      const gUsed = _int(sharedSp.globalUsed[pair], 0);
      if (pUsed >= spec.singleMax || gUsed >= spec.serverMax) {
        return err("Đã hết lượt mua gói ưu đãi này");
      }
      const [okSpend, spendAv, spendMsg] = spend_resource_str(conn, player_id, spec.need, ctx);
      if (!okSpend) {
        return err(spendMsg || "Không đủ Kim Cương để đổi gói ưu đãi");
      }
      state.PurchaseUsed[pair] = pUsed + 1;
      sharedSp.globalUsed[pair] = gUsed + 1;
      mp.saveSharedState(conn, mp.serverScope(sid), "shared_success_purchase", sharedSp);
      const resources = _parse_res_triple_str(spec.res);
      const [st, val, claimAv, msg] = _claim_res(feature, state, resources, {
        Day: exDay,
        Sequence: exSeq,
        PersonalNum: state.PurchaseUsed[pair],
        GlobalNum: sharedSp.globalUsed[pair],
      });
      return [st, val, { ...(spendAv || {}), ...(claimAv || {}) }, msg];
    }
    const target_id = _int(item.TargetId ?? item.Id ?? _arg(args, 0, 1), 1);
    const seq_id = _int(item.Sequence ?? _arg(args, 1, 1), 1);
    if (!state.ClaimedMap || typeof state.ClaimedMap !== "object") state.ClaimedMap = {};
    const claimedList = Array.isArray(state.ClaimedMap[String(target_id)])
      ? state.ClaimedMap[String(target_id)]
      : [];
    if (claimedList.includes(seq_id)) {
      return err(_UNAVAILABLE);
    }
    const task = tasks.find((row) => _int(row.TargetId ?? row.Id) === target_id) ?? null;
    const { maxSeq } = computeProgress(target_id, task);
    if (!task || seq_id < 1 || seq_id > maxSeq) {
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
    const swRewards = {
      1: 1000, 2: 2000, 3: 3000, 4: 4000, 5: 5000, 6: 6000, 7: 7000,
      9: 9000, 12: 12000, 16: 16000, 20: 20000, 25: 25000, 30: 30000,
      40: 40000, 50: 50000, 60: 60000, 75: 75000, 90: 90000, 105: 100000,
      120: 100000, 140: 100000, 160: 100000, 180: 100000, 200: 100000,
      220: 100000, 240: 100000, 260: 100000, 280: 100000, 300: 100000,
      320: 100000, 340: 100000, 360: 100000, 380: 100000, 400: 100000,
    };
    const swDays = Object.keys(swRewards).map(Number).sort((a, b) => a - b);
    const tracker = record_daily_login_progress(conn, player_id, now);
    let state = _state(conn, player_id, feature, { LoginDays: 1, ClaimedDays: [] });
    if (!Array.isArray(state.ClaimedDays)) state.ClaimedDays = [];
    const loginDays = Math.max(1, _int(state.LoginDays, 0), _int(tracker?.TotalDays, 1));
    state.LoginDays = loginDays;
    const buildSwList = () =>
      swDays.map((d) => ({
        Days: d,
        Status: state.ClaimedDays.includes(d) ? 2 : (d <= loginDays ? 1 : 0),
      }));
    if (key.endsWith(".getswdiamondinfo")) {
      return ok({ LoginDays: loginDays, SwDiamondInfo: buildSwList() });
    }
    const reqDays = Math.max(1, _int(_arg(data, 0, 1)));
    if (!swRewards[reqDays] || state.ClaimedDays.includes(reqDays)) {
      return err(_UNAVAILABLE);
    }
    if (reqDays > loginDays && !temp_unlimited_config.is_unlimited()) {
      return err(`Cần đăng nhập tích lũy ${reqDays} ngày để nhận`);
    }
    state.ClaimedDays.push(reqDays);
    const diamondAmt = swRewards[reqDays];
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
    const defaultCritTasks = () => [
      {
        Id: 1,
        TaskType: 1,
        TrackKind: "spend",
        Name: "Tiêu Kim Cương Giới Hạn",
        TasksDescription: "Tiêu 1.000 Kim Cương nhận thưởng",
        ExpireTime: end_time,
        DoneNum: 0,
        CompleteComplete: 1000,
        status: 0,
        TasksReward: "1111,0,300||1605,16050001,10",
      },
      {
        Id: 2,
        TaskType: 2,
        TrackKind: "login",
        Name: "Đăng Nhập Ngày",
        TasksDescription: "Đăng nhập game nhận quà",
        ExpireTime: end_time,
        DoneNum: 1,
        CompleteComplete: 1,
        status: 1,
        TasksReward: "1112,0,100000||1605,16050003,3",
      },
    ];
    let state = _state(conn, player_id, feature, { SpendAccum: 0, Tasks: null, ClaimedIds: [] });
    if (!Array.isArray(state.Tasks) || state.Tasks.length === 0) {
      state.Tasks = defaultCritTasks();
    }
    const spendAccum = _int(state.SpendAccum, 0);
    for (const t of state.Tasks) {
      if (_int(t.ExpireTime, 0) <= 0) t.ExpireTime = end_time;
      if (t.TrackKind === "spend" && _int(t.status, 0) !== 2) {
        t.DoneNum = Math.min(_int(t.CompleteComplete, 1000), Math.max(_int(t.DoneNum, 0), spendAccum));
      }
      if (_int(t.status, 0) === 0 && _int(t.DoneNum, 0) >= _int(t.CompleteComplete, 1)) {
        t.status = 1;
      }
    }
    if (key.endsWith(".info")) {
      _save(conn, player_id, feature, state);
      return ok(state.Tasks);
    }
    const taskId = _int(item.Id ?? item.TaskType ?? _arg(args, 0, 1), 1);
    const task = state.Tasks.find((t) => _int(t.TaskType, 0) === taskId || _int(t.Id, 0) === taskId);
    if (!task || _int(task.status, 0) === 2) {
      return err("Nhiệm vụ giới hạn đã nhận hoặc không tồn tại");
    }
    if (_eventClosed(task.ExpireTime, now)) return err("Nhiệm vụ giới hạn đã kết thúc");
    if (_int(task.status, 0) !== 1 && !temp_unlimited_config.is_unlimited()) {
      return err("Chưa hoàn thành nhiệm vụ giới hạn");
    }
    task.status = 2;
    const rewardEntries = _parse_res_triple_str(task.TasksReward || "1112,0,10000");
    return _claim_res(feature, state, rewardEntries, { Tasks: state.Tasks });
  }

  // Prayer tree.
  if (key.startsWith("timedhopetreeinfo.")) {
    const feature = "hope_tree";
    let state = _state(conn, player_id, feature, { Num: 0, ClaimedDays: [] });
    if (!Array.isArray(state.ClaimedDays)) state.ClaimedDays = [];
    const needPerStep = 500;
    // Balanced ~38% diamond rebate + rich materials (prevents >100% infinite diamond loop)
    const treeRewards = [
      { Days: 1, NeedSpend: 500, ResourceList: "1111,0,100||1112,0,300000||1605,16050001,60", grant: [_reward_entry(1111, 100), _reward_entry(1112, 300000), _reward_entry(1605, 60, 16050001)] },
      { Days: 2, NeedSpend: 1000, ResourceList: "1111,0,150||1605,16050065,100||1605,16050001,100", grant: [_reward_entry(1111, 150), _reward_entry(1605, 100, 16050065), _reward_entry(1605, 100, 16050001)] },
      { Days: 3, NeedSpend: 1500, ResourceList: "1111,0,200||1112,0,800000||1605,16050065,150", grant: [_reward_entry(1111, 200), _reward_entry(1112, 800000), _reward_entry(1605, 150, 16050065)] },
      { Days: 4, NeedSpend: 2000, ResourceList: "1111,0,250||1605,16050065,250||1606,16060026,1", grant: [_reward_entry(1111, 250), _reward_entry(1605, 250, 16050065), _reward_entry(1606, 1, 16060026)] },
      { Days: 5, NeedSpend: 2500, ResourceList: "1111,0,300||1112,0,2000000||1606,16060035,15", grant: [_reward_entry(1111, 300), _reward_entry(1112, 2000000), _reward_entry(1606, 15, 16060035)] },
    ];
    const curNum = _int(state.Num, 0);
    const hopeEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4409] }, end_time);
    const buildList = () => treeRewards
      .filter((r) => !state.ClaimedDays.includes(r.Days))
      .map((r) => ({
        Days: r.Days,
        CanDraw: (!_eventClosed(hopeEnd, now) && (curNum >= r.NeedSpend || temp_unlimited_config.is_unlimited())) ? 1 : 0,
        ResourceList: r.ResourceList,
      }));
    if (key.endsWith(".getinfo")) {
      return ok({
        EndTime: hopeEnd, NeedNum: needPerStep, Num: curNum,
        RewardList: buildList(), RewardNum: treeRewards.length,
      });
    }
    if (_eventClosed(hopeEnd, now)) return err("Sự kiện đã kết thúc");
    const day = _int(item.Days ?? _arg(args, 0, 1), 1);
    const entry = treeRewards.find((r) => r.Days === day);
    if (!entry || state.ClaimedDays.includes(day)) {
      return err(_UNAVAILABLE);
    }
    if (curNum < entry.NeedSpend && !temp_unlimited_config.is_unlimited()) {
      return err(`Cần tiêu ${entry.NeedSpend} Kim Cương để nhận quà Cây Nguyện Ước ngày ${day}`);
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
    if (!Array.isArray(state.DaysClaimed)) state.DaysClaimed = [];
    if (!Array.isArray(state.SingleClaimedIds)) state.SingleClaimedIds = [];
    if (!Array.isArray(state.TotalClaimed)) state.TotalClaimed = [];
    // Aligned to ChargePoint (CP: 6/30/98/148/198/260/328/488/648/976/1296) with Equip, Gems/Runes, Pets & God Shards
    const singleTiers = [
      { Id: 6, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 150 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 500000 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 120 }, { ResourceTypeSub: 1602, ModelId: 16020105, Count: 1 }] },
      { Id: 30, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 350 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 1500000 }, { ResourceTypeSub: 1602, ModelId: 16021109, Count: 1 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 250 }] },
      { Id: 98, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 800 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 3000000 }, { ResourceTypeSub: 1602, ModelId: 16020022, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 25 }] },
      { Id: 198, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1800 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 6000000 }, { ResourceTypeSub: 1602, ModelId: 16021110, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16020106, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 50 }] },
      { Id: 328, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 4500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 12000000 }, { ResourceTypeSub: 1602, ModelId: 16020023, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16021115, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 100 }] },
      { Id: 648, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 10000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 25000000 }, { ResourceTypeSub: 1602, ModelId: 16020024, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16021111, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16020107, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 180 }] },
    ];
    // 11 split tiers (20k / 50k / 100k / 150k / 200k / 300k / 500k / 700k / 1Tr / 1.5Tr / 2Tr) with Equip, Gems, Barriers & Pets
    const totalTiers = [
      { Id: 6, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 150 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 600000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 150 }, { ResourceTypeSub: 1602, ModelId: 16020105, Count: 1 }] },
      { Id: 30, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 400 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 1500000 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 250 }, { ResourceTypeSub: 1602, ModelId: 16021109, Count: 1 }] },
      { Id: 98, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 3500000 }, { ResourceTypeSub: 1602, ModelId: 16020022, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 35 }] },
      { Id: 148, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 5000000 }, { ResourceTypeSub: 1602, ModelId: 16021114, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16020106, Count: 1 }] },
      { Id: 198, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 2200 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 8000000 }, { ResourceTypeSub: 1602, ModelId: 16021110, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 70 }] },
      { Id: 260, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 3500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 12000000 }, { ResourceTypeSub: 1602, ModelId: 16020023, Count: 1 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 1200 }] },
      { Id: 328, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 5500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 18000000 }, { ResourceTypeSub: 1602, ModelId: 16021115, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 150 }] },
      { Id: 488, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 8000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 22000000 }, { ResourceTypeSub: 1602, ModelId: 16020107, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16021111, Count: 1 }] },
      { Id: 648, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 12000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 30000000 }, { ResourceTypeSub: 1602, ModelId: 16020024, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 300 }] },
      { Id: 976, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 18000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 40000000 }, { ResourceTypeSub: 1602, ModelId: 16021116, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16020107, Count: 2 }] },
      { Id: 1296, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 25000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 60000000 }, { ResourceTypeSub: 1602, ModelId: 16020024, Count: 2 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 500 }] },
    ];
    // Upgraded 8-tier Tích Tiêu with Equip, Gems, Barriers, Pets, Heroes + auto-reset cycle every 100k KC!
    const USE_CYCLE_CAP = 100000;
    const useTiers = [
      { Id: 1000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 150 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 1000000 }, { ResourceTypeSub: 1602, ModelId: 16020105, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060026, Count: 1 }] },
      { Id: 3000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 400 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 2500000 }, { ResourceTypeSub: 1602, ModelId: 16021109, Count: 1 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 250 }] },
      { Id: 8000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 5000000 }, { ResourceTypeSub: 1602, ModelId: 16020022, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060010, Count: 1 }] },
      { Id: 15000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1800 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 8000000 }, { ResourceTypeSub: 1602, ModelId: 16021114, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060011, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 35 }] },
      { Id: 30000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 3500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 12000000 }, { ResourceTypeSub: 1602, ModelId: 16020106, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16021110, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 60 }] },
      { Id: 50000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 6000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 18000000 }, { ResourceTypeSub: 1602, ModelId: 16020023, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060008, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 100 }] },
      { Id: 75000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 9000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 25000000 }, { ResourceTypeSub: 1602, ModelId: 16021111, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16020107, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060031, Count: 1 }] },
      { Id: 100000, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 12000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 35000000 }, { ResourceTypeSub: 1602, ModelId: 16020024, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16021116, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060009, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 200 }] },
    ];
    const normalizeUseCycle = () => {
      if (!Array.isArray(state.UseClaimed)) state.UseClaimed = [];
      let changed = false;
      while (
        _int(state.UseNum, 0) >= USE_CYCLE_CAP &&
        useTiers.every((t) => state.UseClaimed.includes(t.Id))
      ) {
        state.UseNum = Math.max(0, _int(state.UseNum, 0) - USE_CYCLE_CAP);
        state.UseClaimed = [];
        state.UseCycle = _int(state.UseCycle, 0) + 1;
        changed = true;
      }
      if (changed) _save(conn, player_id, feature, state);
    };
    if (key.endsWith(".getchargedaysinfo")) {
      const daysEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4405, 6305, 6405] }, end_time);
      const todayVn = Math.floor((now + 7 * 3600) / 86400);
      const chargeDays = _int(state.ChargeDays, 0);
      const dailyNeedNum = 6;
      const dailyNum = _int(state.LastChargeDay, -1) === todayVn ? _int(state.DailyCharge, 0) : 0;
      const dayTiers = [
        { Id: 1, NeedNum: dailyNeedNum, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 150 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 500000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 120 }] },
        { Id: 2, NeedNum: dailyNeedNum, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 300 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 1200000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 250 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 150 }] },
        { Id: 3, NeedNum: dailyNeedNum, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 600 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 2500000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 400 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 300 }] },
        { Id: 5, NeedNum: dailyNeedNum, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 5000000 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 600 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 60 }] },
      ];
      return ok({
        ChargeDaysEndTime: daysEnd,
        ChargeDaysTotal: chargeDays,
        ChargeDays: chargeDays,
        DailyNum: dailyNum,
        NeedNum: dailyNeedNum,
        ChargeDaysDrawNums: dayTiers.map((t) => ({
          Id: t.Id,
          NeedValue: t.Id,
          DailyNum: dailyNum,
          NeedNum: t.NeedNum,
          Status: state.DaysClaimed.includes(t.Id) ? 2 : (chargeDays >= t.Id ? 1 : 0),
          ResourceList: t.res,
        })),
      });
    }
    if (key.endsWith(".drawchargedaysreward")) {
      const daysEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4405, 6305, 6405] }, end_time);
      if (_eventClosed(daysEnd, now)) return err("Sự kiện đã kết thúc");
      const tier = _int(item.Id ?? item.Stat ?? _arg(args, 1, _arg(args, 0, 1)), 1);
      const dayResMap = {
        1: [_reward_entry(1111, 150), _reward_entry(1112, 500000), _reward_entry(1605, 120, 16050001)],
        2: [_reward_entry(1111, 300), _reward_entry(1112, 1200000), _reward_entry(1605, 250, 16050001), _reward_entry(1605, 150, 16050065)],
        3: [_reward_entry(1111, 600), _reward_entry(1112, 2500000), _reward_entry(1605, 400, 16050001), _reward_entry(1605, 300, 16050065)],
        5: [_reward_entry(1111, 1500), _reward_entry(1112, 5000000), _reward_entry(1605, 600, 16050065), _reward_entry(1606, 60, 16060035)],
      };
      if (!Object.prototype.hasOwnProperty.call(dayResMap, tier)) {
        return err("Mốc thưởng nạp theo ngày không hợp lệ");
      }
      if (state.DaysClaimed.includes(tier) || state.ChargeDays < tier) {
        return err(_UNAVAILABLE);
      }
      state.DaysClaimed.push(tier);
      return _claim_res(feature, state, dayResMap[tier], { Id: tier, Stat: tier });
    }
    if (key.endsWith(".getchargesingleinfo")) {
      const reqActId = _int(_arg(args, 0, 0), 0);
      const singleEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4401, 6302, 6402] }, end_time);
      const maxSingle = _int(state.MaxSingle, 0);
      const list = singleTiers.map((t) => ({
        Id: t.Id,
        NeedValue: t.Id,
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
      const singleEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4401, 6302, 6402] }, end_time);
      if (_eventClosed(singleEnd, now)) return err("Sự kiện đã kết thúc");
      const tierId = _int(item.Id ?? _arg(args, 1, _arg(args, 0, 0)), 0);
      const tier = singleTiers.find((t) => t.Id === tierId);
      if (!tier || state.SingleClaimedIds.includes(tier.Id) || _int(state.MaxSingle, 0) < tier.Id) {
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
        NeedValue: t.Id,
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
      const totalEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4402, 6301, 6401] }, end_time);
      if (_eventClosed(totalEnd, now)) return err("Sự kiện đã kết thúc");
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
      normalizeUseCycle();
      const useTotal = _int(state.UseNum, 0);
      const list = useTiers.map((t) => ({
        Id: t.Id,
        NeedValue: t.Id,
        Status: state.UseClaimed.includes(t.Id) ? 2 : (useTotal >= t.Id ? 1 : 0),
        ResourceList: t.res,
      }));
      return ok({
        HLHKUse: useEnd,
        UseTotalReward: useTotal,
        UseTotalDrawNums: list,
        UseCycle: _int(state.UseCycle, 0),
      });
    }
    if (key.endsWith(".drawusetotalreward")) {
      const useEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4403, 6309, 6409] }, end_time);
      if (_eventClosed(useEnd, now)) return err("Sự kiện đã kết thúc");
      normalizeUseCycle();
      const tierId = _int(item.Id ?? _arg(args, 1, _arg(args, 0, 0)), 0);
      const tier = useTiers.find((t) => t.Id === tierId);
      if (!tier || state.UseClaimed.includes(tier.Id) || _int(state.UseNum, 0) < tier.Id) {
        return err(_UNAVAILABLE);
      }
      state.UseClaimed.push(tier.Id);
      if (_int(state.UseNum, 0) >= USE_CYCLE_CAP && useTiers.every((t) => state.UseClaimed.includes(t.Id))) {
        state.UseNum = Math.max(0, _int(state.UseNum, 0) - USE_CYCLE_CAP);
        state.UseClaimed = [];
        state.UseCycle = _int(state.UseCycle, 0) + 1;
      }
      return _claim_res(feature, state, tier.res.map((r) => _reward_entry(r.ResourceTypeSub, r.Count, r.ModelId)), { Id: tier.Id });
    }
    if (key.endsWith(".getacumulatedaysrewardinfo")) {
      const enumId = _int(_arg(args, 0, 1), 1);
      const tracker = record_daily_login_progress(conn, player_id, now);
      const accumEnd = admin_engine.getActiveEventEndTime(conn, { activityId: enumId, moduleSubs: [4427, 6308, 6408] }, end_time);
      if (!Array.isArray(state.AccumClaimed)) state.AccumClaimed = [];
      const loginDays = Math.max(1, _int(state.AccumDays, 0), _int(tracker?.TotalDays, 1));
      state.AccumDays = loginDays;
      const tiers = [
        { Day: 1, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 300 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 1000000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 100 }] },
        { Day: 2, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 2000000 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 150 }] },
        { Day: 3, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 800 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 3000000 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 15 }] },
        { Day: 4, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 5000000 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 300 }] },
        { Day: 5, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 8000000 }, { ResourceTypeSub: 1606, ModelId: 16060010, Count: 1 }] },
        { Day: 6, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 2000 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 10000000 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 35 }] },
        { Day: 7, res: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 3500 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 15000000 }, { ResourceTypeSub: 1606, ModelId: 16060031, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 50 }] },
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
      const accumEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 1, 1), 1), moduleSubs: [4427, 6308, 6408] }, end_time);
      if (_eventClosed(accumEnd, now)) return err("Sự kiện đã kết thúc");
      const day = _int(_arg(args, 0, 1), 1);
      const rewardMap = {
        1: [_reward_entry(1111, 300), _reward_entry(1112, 1000000), _reward_entry(1605, 100, 16050001)],
        2: [_reward_entry(1111, 500), _reward_entry(1112, 2000000), _reward_entry(1605, 150, 16050065)],
        3: [_reward_entry(1111, 800), _reward_entry(1112, 3000000), _reward_entry(1606, 15, 16060035)],
        4: [_reward_entry(1111, 1000), _reward_entry(1112, 5000000), _reward_entry(1605, 300, 16050065)],
        5: [_reward_entry(1111, 1500), _reward_entry(1112, 8000000), _reward_entry(1606, 1, 16060010)],
        6: [_reward_entry(1111, 2000), _reward_entry(1112, 10000000), _reward_entry(1606, 35, 16060035)],
        7: [_reward_entry(1111, 3500), _reward_entry(1112, 15000000), _reward_entry(1606, 1, 16060031), _reward_entry(1606, 50, 16060035)],
      };
      if (!Object.prototype.hasOwnProperty.call(rewardMap, day)) {
        return err("Mốc đăng nhập tích lũy không hợp lệ");
      }
      const tracker = record_daily_login_progress(conn, player_id, now);
      if (!Array.isArray(state.AccumClaimed)) state.AccumClaimed = [];
      const loginDays = Math.max(1, _int(state.AccumDays, 0), _int(tracker?.TotalDays, 1));
      if (state.AccumClaimed.includes(day) || loginDays < day) {
        return err(_UNAVAILABLE);
      }
      state.AccumClaimed.push(day);
      return _claim_res(feature, state, rewardMap[day]);
    }
    if (key === "timedinfo.getdoublediamondinfo") {
      const chargeEv = _state(conn, player_id, "player_charge_events", { FirstUsedProducts: [], TotalChargePoint: 0 });
      const usedFirst = new Set(Array.isArray(chargeEv.FirstUsedProducts) ? chargeEv.FirstUsedProducts.map(String) : []);
      const dblEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4407] }, end_time);
      const drawNums = _CHARGE_PRODUCTS.map((p) => ({
        Id: p.ChargePoint,
        GamePoint: p.GamePoint,
        Status: usedFirst.has(p.ProductId) ? 2 : 0,
      }));
      return ok({
        EndTime: dblEnd,
        ChargeMaxMoney: _int(chargeEv.TotalChargePoint, _int(state.ChargeNum, 0)),
        ChargeDoubleDiamonDrawNums: drawNums,
      });
    }
    if (key === "timedinfo.gettimelimitinfo") {
      const totalEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4402, 6301, 6401] }, end_time);
      const singleEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4401, 6302, 6402] }, end_time);
      const useEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4403, 6309, 6409] }, end_time);
      const totalCharge = _int(state.ChargeNum, 0);
      const maxSingle = _int(state.MaxSingle, 0);
      const useTotal = _int(state.UseNum, 0);
      if (!Array.isArray(state.UseClaimed)) state.UseClaimed = [];
      return ok({
        HLHKTotalRecharge: totalEnd,
        HLHKSingleRecharge: singleEnd,
        HLHKUse: useEnd,
        HLHKRecharge: totalEnd,
        ChargeTotalReward: totalCharge,
        UseTotalReward: useTotal,
        ChargeMaxSingleReward: maxSingle,
        ChargeTotalDrawNums: totalTiers.map((t) => ({
          Id: t.Id,
          Status: state.TotalClaimed.includes(t.Id) ? 2 : (totalCharge >= t.Id ? 1 : 0),
          ResourceList: t.res,
        })),
        UseTotalDrawNums: useTiers.map((t) => ({
          Id: t.Id,
          Status: state.UseClaimed.includes(t.Id) ? 2 : (useTotal >= t.Id ? 1 : 0),
          ResourceList: t.res,
        })),
        ChargeSingleDrawNums: singleTiers.map((t) => ({
          Id: t.Id,
          Status: state.SingleClaimedIds.includes(t.Id) ? 2 : (maxSingle >= t.Id ? 1 : 0),
          ResourceList: t.res,
        })),
        TabCode: ["ChargeTotalReward", "UseTotalReward", "ChargeSingleReward"],
      });
    }
  }

  // TimedChargeGift (TimedChargeGiftLayer -> GetChargeGiftInfo / ReceiveChargeGift).
  if (key.startsWith("timedchargegift.")) {
    const feature = "timed_charge_gift";
    const todayVn = Math.floor((now + 7 * 3600) / 86400);
    let state = _state(conn, player_id, feature, { QualCounts: {}, ClaimedIds: [], LastResetDay: todayVn });
    if (_int(state.LastResetDay, -1) !== todayVn) {
      state.QualCounts = {};
      state.ClaimedIds = [];
      state.LastResetDay = todayVn;
      _save(conn, player_id, feature, state);
    }
    if (!state.QualCounts || typeof state.QualCounts !== "object") state.QualCounts = {};
    if (!Array.isArray(state.ClaimedIds)) state.ClaimedIds = [];
    // Full 3 options per tier matching TimedChargeGiftLayer & new VND pricing (20k..1M) — includes Equip, Gems, Barriers & Pets!
    const giftDefs = [
      {
        ChargeMoney: 6,
        options: [
          { Id: 601, BaseGameResource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 150 }, { ResourceTypeSub: 1602, ModelId: 16020105, Count: 1 }] },
          { Id: 602, BaseGameResource: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 1200000 }, { ResourceTypeSub: 1602, ModelId: 16021109, Count: 1 }] },
          { Id: 603, BaseGameResource: [{ ResourceTypeSub: 1606, ModelId: 16060026, Count: 1 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 150 }] },
        ],
      },
      {
        ChargeMoney: 30,
        options: [
          { Id: 3001, BaseGameResource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 450 }, { ResourceTypeSub: 1602, ModelId: 16020022, Count: 1 }] },
          { Id: 3002, BaseGameResource: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 3500000 }, { ResourceTypeSub: 1602, ModelId: 16021114, Count: 1 }] },
          { Id: 3003, BaseGameResource: [{ ResourceTypeSub: 1606, ModelId: 16060010, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16020106, Count: 1 }] },
        ],
      },
      {
        ChargeMoney: 98,
        options: [
          { Id: 9801, BaseGameResource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1000 }, { ResourceTypeSub: 1602, ModelId: 16021110, Count: 1 }] },
          { Id: 9802, BaseGameResource: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 8000000 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 40 }] },
          { Id: 9803, BaseGameResource: [{ ResourceTypeSub: 1602, ModelId: 16020023, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060011, Count: 1 }] },
        ],
      },
      {
        ChargeMoney: 198,
        options: [
          { Id: 19801, BaseGameResource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 2200 }, { ResourceTypeSub: 1602, ModelId: 16021115, Count: 1 }] },
          { Id: 19802, BaseGameResource: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 15000000 }, { ResourceTypeSub: 1606, ModelId: 16060035, Count: 80 }] },
          { Id: 19803, BaseGameResource: [{ ResourceTypeSub: 1602, ModelId: 16020107, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060031, Count: 1 }] },
        ],
      },
      {
        ChargeMoney: 328,
        options: [
          { Id: 32801, BaseGameResource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 5500 }, { ResourceTypeSub: 1602, ModelId: 16021111, Count: 1 }] },
          { Id: 32802, BaseGameResource: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 25000000 }, { ResourceTypeSub: 1602, ModelId: 16020024, Count: 1 }] },
          { Id: 32803, BaseGameResource: [{ ResourceTypeSub: 1606, ModelId: 16060008, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060031, Count: 1 }] },
        ],
      },
      {
        ChargeMoney: 648,
        options: [
          { Id: 64801, BaseGameResource: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 12000 }, { ResourceTypeSub: 1602, ModelId: 16021116, Count: 1 }] },
          { Id: 64802, BaseGameResource: [{ ResourceTypeSub: 1602, ModelId: 16020024, Count: 2 }, { ResourceTypeSub: 1602, ModelId: 16020107, Count: 2 }] },
          { Id: 64803, BaseGameResource: [{ ResourceTypeSub: 1606, ModelId: 16060009, Count: 1 }, { ResourceTypeSub: 1606, ModelId: 16060032, Count: 1 }] },
        ],
      },
    ];
    if (key === "timedchargegift.getchargegiftinfo") {
      const reqActId = _int(_arg(args, 0, 0), 0);
      const giftEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4429, 6314, 6414] }, end_time);
      const list = giftDefs.map((g) => {
        const qual = _int(state.QualCounts[String(g.ChargeMoney)], 0);
        const claimedInTier = g.options.filter((o) => state.ClaimedIds.includes(o.Id)).length;
        const remainingOpts = Math.max(0, g.options.length - claimedInTier);
        const canCnt = Math.min(remainingOpts, Math.max(0, qual - claimedInTier));
        return {
          ChargeMoney: g.ChargeMoney,
          CanReceiveCount: canCnt,
          ChargeGiftRelInfo: g.options.map((o) => ({
            Id: o.Id,
            CanReceive: state.ClaimedIds.includes(o.Id) ? 1 : (canCnt > 0 ? 2 : 3),
            BaseGameResource: o.BaseGameResource,
          })),
        };
      });
      return ok({ EndDate: giftEnd, ChargeGiftInfo: list });
    }
    const giftEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4429, 6314, 6414] }, end_time);
    if (_eventClosed(giftEnd, now)) return err("Sự kiện đã kết thúc");
    const chosenId = _int(item.Id ?? _arg(args, 0, 0), 0);
    let foundTier = null;
    let foundOpt = null;
    for (const g of giftDefs) {
      const opt = g.options.find((o) => o.Id === chosenId);
      if (opt) { foundTier = g; foundOpt = opt; break; }
    }
    if (!foundOpt || !foundTier) return err("Gói quà nạp không tồn tại");
    if (state.ClaimedIds.includes(foundOpt.Id)) return err("Đã nhận gói quà này");
    const qual = _int(state.QualCounts[String(foundTier.ChargeMoney)], 0);
    const claimedInTier = foundTier.options.filter((o) => state.ClaimedIds.includes(o.Id)).length;
    if (qual <= claimedInTier) return err("Chưa đạt điều kiện nạp để nhận gói quà này");
    state.ClaimedIds.push(foundOpt.Id);
    const entries = foundOpt.BaseGameResource.map((r) => _reward_entry(r.ResourceTypeSub, r.Count, r.ModelId));
    return _claim_res(feature, state, entries, { Id: foundOpt.Id });
  }

  // TimedLimitExchange (TimedExchange.lua -> GetInfo / Exchange).
  if (key.startsWith("timedlimitexchange.")) {
    const feature = "timed_limit_exchange";
    const sid = mp.getPlayerServerId(conn, player_id);
    const sharedEx = mp.loadSharedState(conn, mp.serverScope(sid), "shared_timed_exchange", () => ({ globalUsed: {} }));
    if (!sharedEx.globalUsed || typeof sharedEx.globalUsed !== "object") sharedEx.globalUsed = {};
    let state = _state(conn, player_id, feature, { personalUsed: {} });
    if (!state.personalUsed || typeof state.personalUsed !== "object") state.personalUsed = {};

    const exchangeDefs = [
      {
        Serial: 1,
        GlobalMax: 500,
        PersonalMax: 10,
        NeedLv: 1,
        NeedVIPLv: 0,
        NeedGameResourceList: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 200 }],
        ExchaneGameResourceList: [{ ResourceTypeSub: 1605, ModelId: 16050001, Count: 150 }],
      },
      {
        Serial: 2,
        GlobalMax: 500,
        PersonalMax: 10,
        NeedLv: 1,
        NeedVIPLv: 0,
        NeedGameResourceList: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 500 }],
        ExchaneGameResourceList: [{ ResourceTypeSub: 1605, ModelId: 16050065, Count: 250 }],
      },
      {
        Serial: 3,
        GlobalMax: 500,
        PersonalMax: 10,
        NeedLv: 1,
        NeedVIPLv: 0,
        NeedGameResourceList: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 1000000 }],
        ExchaneGameResourceList: [{ ResourceTypeSub: 1605, ModelId: 16050001, Count: 100 }],
      },
      {
        Serial: 4,
        GlobalMax: 300,
        PersonalMax: 8,
        NeedLv: 1,
        NeedVIPLv: 0,
        NeedGameResourceList: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 1500 }],
        ExchaneGameResourceList: [{ ResourceTypeSub: 1606, ModelId: 16060035, Count: 25 }],
      },
      {
        Serial: 5,
        GlobalMax: 200,
        PersonalMax: 3,
        NeedLv: 1,
        NeedVIPLv: 0,
        NeedGameResourceList: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 3000 }],
        ExchaneGameResourceList: [{ ResourceTypeSub: 1606, ModelId: 16060010, Count: 1 }],
      },
      {
        Serial: 6,
        GlobalMax: 200,
        PersonalMax: 3,
        NeedLv: 1,
        NeedVIPLv: 0,
        NeedGameResourceList: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 5000 }],
        ExchaneGameResourceList: [{ ResourceTypeSub: 1606, ModelId: 16060031, Count: 1 }],
      },
    ];

    const buildActivityList = () => exchangeDefs.map((d) => ({
      Serial: d.Serial,
      GlobalNum: Math.max(0, d.GlobalMax - _int(sharedEx.globalUsed[String(d.Serial)], 0)),
      PersonalNum: Math.max(0, d.PersonalMax - _int(state.personalUsed[String(d.Serial)], 0)),
      NeedLv: d.NeedLv,
      NeedVIPLv: d.NeedVIPLv,
      NeedGameResourceList: d.NeedGameResourceList,
      ExchaneGameResourceList: d.ExchaneGameResourceList,
    }));

    const reqActId = _int(_arg(args, 0, 0), 0);
    const exEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4406, 6303, 6403] }, end_time);

    if (key === "timedlimitexchange.getinfo") {
      return ok({ EndTime: exEnd, ActivityList: buildActivityList() });
    }
    if (_eventClosed(exEnd, now)) return err("Sự kiện đã kết thúc");

    const serial = _int(_arg(args, 1, _arg(args, 0, 1)), 1);
    const count = Math.max(1, Math.min(99, _int(_arg(args, 2, 1), 1)));
    const def = exchangeDefs.find((d) => d.Serial === serial);
    if (!def) return err("Mục đổi thưởng không tồn tại");
    const remGlobal = Math.max(0, def.GlobalMax - _int(sharedEx.globalUsed[String(serial)], 0));
    const remPersonal = Math.max(0, def.PersonalMax - _int(state.personalUsed[String(serial)], 0));
    if (count > remPersonal || count > remGlobal) return err("Đã hết lượt đổi thưởng");

    const spendAv = {};
    for (const need of def.NeedGameResourceList) {
      const totalNeed = need.Count * count;
      if (need.ResourceTypeSub === 1111) {
        const [okSp, av] = spend_currency(conn, player_id, "diamond", totalNeed);
        if (!okSp) return err("Không đủ Kim Cương để đổi thưởng");
        Object.assign(spendAv, av);
      } else if (need.ResourceTypeSub === 1112) {
        const [okSp, av] = spend_currency(conn, player_id, "gold", totalNeed);
        if (!okSp) return err("Không đủ Vàng để đổi thưởng");
        Object.assign(spendAv, av);
      }
    }
    state.personalUsed[String(serial)] = _int(state.personalUsed[String(serial)], 0) + count;
    sharedEx.globalUsed[String(serial)] = _int(sharedEx.globalUsed[String(serial)], 0) + count;
    mp.saveSharedState(conn, mp.serverScope(sid), "shared_timed_exchange", sharedEx);

    const outEntries = def.ExchaneGameResourceList.map((r) => _reward_entry(r.ResourceTypeSub, r.Count * count, r.ModelId));
    const [st, val, claimAv, msg] = _claim_res(feature, state, outEntries, {
      EndTime: exEnd,
      ActivityList: buildActivityList(),
    });
    return [st, val, { ...spendAv, ...(claimAv || {}) }, msg];
  }

  // TimedChargeScore (TimedPointsMallLayer -> GetRewardList / BuyGoods).
  if (key.startsWith("timedchargescore.")) {
    const feature = "timed_charge_score";
    let state = _state(conn, player_id, feature, { Score: 0, Bought: {}, RankRewardClaimed: false });
    if (!state.Bought || typeof state.Bought !== "object") state.Bought = {};
    // Expanded 11-item Points Mall (includes Red Equip, Red Gem/Rune, 6-Star Pet & Red God Hero)
    const mallDefs = [
      { Reward: "1605,16050001,60", Discount: 0.7, NeedScore: 60, MaxNum: 30 },
      { Reward: "1112,0,1500000", Discount: 0.7, NeedScore: 100, MaxNum: 25 },
      { Reward: "1605,16050065,120", Discount: 0.8, NeedScore: 150, MaxNum: 25 },
      { Reward: "1606,16060026,1", Discount: 0.8, NeedScore: 250, MaxNum: 10 },
      { Reward: "1606,16060035,25", Discount: 0.8, NeedScore: 400, MaxNum: 20 },
      { Reward: "1606,16060010,1", Discount: 0.8, NeedScore: 600, MaxNum: 10 },
      { Reward: "1602,16021111,1", Discount: 0.8, NeedScore: 700, MaxNum: 10 },
      { Reward: "1602,16020024,1", Discount: 0.8, NeedScore: 800, MaxNum: 10 },
      { Reward: "1602,16020107,1", Discount: 0.8, NeedScore: 900, MaxNum: 10 },
      { Reward: "1606,16060031,1", Discount: 0.8, NeedScore: 900, MaxNum: 8 },
      { Reward: "1606,16060008,1", Discount: 0.9, NeedScore: 2500, MaxNum: 5 },
    ];
    const reqActId = _int(_arg(args, 0, 0), 0);
    const mallEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4428, 6311, 6411] }, end_time);
    const buildMallGoods = () => mallDefs.map((m, idx) => ({
      Reward: m.Reward,
      Discount: m.Discount,
      NeedScore: m.NeedScore,
      Num: Math.max(0, m.MaxNum - _int(state.Bought[String(idx + 1)], 0)),
    }));
    if (key === "timedchargescore.getrewardlist") {
      return ok({ EndDate: mallEnd, Score: _int(state.Score, 0), GoodsInfo: buildMallGoods() });
    }
    if (_eventClosed(mallEnd, now)) return err("Sự kiện đã kết thúc");
    const itemIndex = Math.max(1, _int(_arg(args, 1, _arg(args, 0, 1)), 1));
    const count = Math.max(1, Math.min(99, _int(_arg(args, 2, 1), 1)));
    const spec = mallDefs[itemIndex - 1];
    if (!spec) return err("Vật phẩm Shop Tích Điểm không tồn tại");
    const rem = Math.max(0, spec.MaxNum - _int(state.Bought[String(itemIndex)], 0));
    if (count > rem) return err("Đã hết lượt mua vật phẩm này");
    const totalScoreNeed = spec.NeedScore * count;
    if (!temp_unlimited_config.is_unlimited() && _int(state.Score, 0) < totalScoreNeed) {
      return err("Không đủ điểm tích lũy để đổi");
    }
    if (!temp_unlimited_config.is_unlimited()) {
      state.RankScore = Math.max(_int(state.RankScore, 0), _int(state.Score, 0));
      state.Score = Math.max(0, _int(state.Score, 0) - totalScoreNeed);
    }
    state.Bought[String(itemIndex)] = _int(state.Bought[String(itemIndex)], 0) + count;
    const baseEntries = _parse_res_triple_str(spec.Reward).map((e) => ({ ...e, Num: e.Num * count }));
    return _claim_res(feature, state, baseEntries, {
      EndDate: mallEnd,
      Score: _int(state.Score, 0),
      GoodsInfo: buildMallGoods(),
    });
  }

  // TimedScoreRank (TimedActivityRankLayer -> GetInfo / GetReward).
  if (key.startsWith("timedscorerank.")) {
    const feature = "timed_charge_score";
    const sid = mp.getPlayerServerId(conn, player_id);
    let state = _state(conn, player_id, feature, { Score: 0, RankScore: 0, Bought: {}, RankRewardClaimed: false });
    const rankShared = mp.loadSharedState(conn, mp.serverScope(sid), "shared_timed_score_rank", () => ({ scores: {} }));
    const rawScores = rankShared.scores && typeof rankShared.scores === "object" ? Object.values(rankShared.scores) : [];
    // Upgraded Top 1-5 leaderboard rewards matching new VND pricing (1M = 60k KC)
    const rewardStrings = [
      "1111,0,15000||1606,16060008,1||1606,16060035,100",
      "1111,0,10000||1606,16060031,1||1606,16060035,70",
      "1111,0,6000||1606,16060010,1||1606,16060035,50",
      "1111,0,3500||1605,16050065,800||1606,16060035,30",
      "1111,0,2000||1605,16050065,500||1606,16060035,20",
    ];
    const seenPids = new Set();
    const entries = [];
    for (const r of rawScores) {
      if (!r || typeof r !== "object") continue;
      const rPid = String(r.PlayerId || "").trim();
      if (rPid && seenPids.has(rPid)) continue;
      if (rPid) seenPids.add(rPid);
      let rName = String(r.PlayerName || "").trim();
      if (!rName && rPid) {
        const dbP = conn.execute("SELECT player_name FROM players WHERE player_id = ? LIMIT 1", [rPid]).fetchone();
        rName = String(dbP?.player_name ?? dbP?.[0] ?? "").trim();
      }
      entries.push({
        PlayerId: rPid,
        PlayerName: rName || "Chiến Binh",
        Score: _int(r.Score, 0),
      });
    }
    const bots = [
      { PlayerId: "bot-sr-1", PlayerName: "Sesshomaru", Score: 3000 },
      { PlayerId: "bot-sr-2", PlayerName: "Kikyo", Score: 2000 },
      { PlayerId: "bot-sr-3", PlayerName: "Naraku", Score: 1200 },
    ];
    for (const b of bots) {
      if (entries.length >= 5) break;
      if (!entries.some((e) => e.PlayerId === b.PlayerId)) entries.push(b);
    }
    entries.sort((a, b) => b.Score - a.Score);
    const myScore = Math.max(_int(state.EarnedScore, 0), _int(state.RankScore, 0), _int(state.Score, 0));
    let myRank = 0;
    entries.forEach((e, idx) => {
      if (e.PlayerId === String(player_id)) myRank = idx + 1;
    });
    const hasRankReward = myRank > 0 && myRank <= rewardStrings.length;
    if (myRank === 0 && myScore > 0) {
      myRank = entries.length + 1;
    }
    const reqActId = _int(_arg(args, 0, 0), 0);
    const rankEnd = admin_engine.getActiveEventEndTime(conn, { activityId: reqActId, moduleSubs: [4430, 6313, 6413] }, end_time);
    const rewardThreshold = 100;
    const canRewardCount = hasRankReward && myScore >= rewardThreshold && !state.RankRewardClaimed ? 1 : 0;

    if (key === "timedscorerank.getinfo") {
      return ok({
        EndDate: rankEnd,
        RewardScore: rewardThreshold,
        CanRewardCount: canRewardCount,
        LessScore: rewardThreshold,
        Rank: myRank,
        Score: myScore,
        RankList: entries.slice(0, 10).map((e, idx) => ({
          Rank: idx + 1,
          PlayerName: e.PlayerName,
          Score: e.Score,
          RewardList: rewardStrings[idx] ?? "",
        })),
      });
    }
    if (canRewardCount <= 0) {
      return err("Không đủ điều kiện hoặc đã nhận thưởng BXH điểm");
    }
    state.RankRewardClaimed = true;
    return _claim_res(feature, state, _parse_res_triple_str(rewardStrings[myRank - 1]), {
      CanRewardCount: 0,
    });
  }

  // Daily dinner / free stamina & vitality (DinnerLayer -> PlayerVIT.GetInfo / PlayerVIT.ReceiveVIT).
  // Active VN (UTC+7) meal slots: Slot 1 (12:00-14:00), Slot 2 (18:00-20:00), Slot 3 (21:00-23:00).
  if (key === "playervit.getinfo" || key === "playervit.receivevit") {
    const feature = "player_vit_dinner";
    const vnDay = _vnDayIndex(now);
    const vnSec = ((Math.floor(now) + 25200) % 86400 + 86400) % 86400;
    const activeSlot =
      vnSec >= 12 * 3600 && vnSec < 14 * 3600 ? 1
      : vnSec >= 18 * 3600 && vnSec < 20 * 3600 ? 2
      : vnSec >= 21 * 3600 && vnSec < 23 * 3600 ? 3
      : 0;
    let state = _state(conn, player_id, feature, { Day: vnDay, ClaimedSlots: [] });
    if (_int(state.Day, -1) !== vnDay) {
      state = { Day: vnDay, ClaimedSlots: [] };
    }
    if (!Array.isArray(state.ClaimedSlots)) {
      state.ClaimedSlots = [];
    }
    const alreadyClaimedSlot = activeSlot > 0 && state.ClaimedSlots.includes(activeSlot);
    const canDraw = activeSlot > 0 && !alreadyClaimedSlot;

    if (key === "playervit.getinfo") {
      return ok(
        {
          ActiveSlot: activeSlot,
          CanDraw: canDraw,
          ClaimedSlots: state.ClaimedSlots,
          Reward: "1102,0,50||1103,0,20",
        },
        { RedDotInfo: { "2706": canDraw ? 1 : 0 } }
      );
    }

    if (activeSlot === 0) {
      return err("Chưa đến giờ Tiệc Thể Lực (12:00-14:00, 18:00-20:00, 21:00-23:00)");
    }
    if (alreadyClaimedSlot) {
      return err("Bạn đã nhận Tiệc Thể Lực khung giờ này rồi");
    }
    state.ClaimedSlots.push(activeSlot);
    const rewardGroups = _groups([_reward_entry(1102, 50), _reward_entry(1103, 20)]);
    const rewardAv = grant_reward_list(conn, player_id, rewardGroups, ctx);
    _save(conn, player_id, feature, state);
    return ok(rewardGroups, {
      ...(rewardAv || {}),
      RedDotInfo: { ...((rewardAv && rewardAv.RedDotInfo) || {}), "2706": 0 },
    });
  }

  if (key.startsWith("timedluckdrawinfo.")) {
    const feature = "timed_luck_draw";
    let state = _state(conn, player_id, feature, { Draws: 0, Integral: 0 });
    const pRow = conn.execute("SELECT player_name FROM players WHERE player_id = ?", [player_id]).fetchone();
    const playerName = pRow?.[0] || "Người Chơi";

    const normalPool = [
      "1111,0,100", "1112,0,800000", "1605,16050001,80", "1111,0,180",
      "1605,16050065,80", "1112,0,1500000", "1111,0,250", "1605,16050001,120",
      "1112,0,1200000", "1606,16060035,8", "1605,16050065,120", "1111,0,350",
      "1112,0,2500000", "1606,16060035,15", "1111,0,500", "1606,16060026,1",
    ];
    const seniorPool = [
      "1111,0,400", "1112,0,3000000", "1605,16050065,250", "1111,0,700",
      "1606,16060035,20", "1112,0,6000000", "1111,0,1000", "1605,16050065,450",
      "1112,0,8000000", "1606,16060035,35", "1606,16060010,1", "1111,0,1500",
      "1112,0,12000000", "1606,16060031,1", "1111,0,2500", "1606,16060008,1",
    ];
    const toRewardCfg = (type, pool) => pool.map((outRes, i) => ({
      Type: type,
      OrderId: i + 1,
      IsDouble: 0,
      Ratio: 1,
      OutResource: outRes,
    }));
    const luckdrawConfig = {
      ExchangeQuota: 6,
      ExchangeResource: "1605,16050027,1",
      OrdinaryUseResource: "1605,16050027,1",
      SeniorUseResource: "1605,16050027,5",
    };
    const rankReturnConfig = [
      { Rank: 1, Ratio: 50, ReturnResource: "1111,0,15000" },
      { Rank: 2, Ratio: 30, ReturnResource: "1111,0,10000" },
      { Rank: 3, Ratio: 20, ReturnResource: "1111,0,6000" },
    ];
    const chargeSt = _state(conn, player_id, "player_charge", { ChargeNum: 0 });
    const luckSid = mp.getPlayerServerId(conn, player_id);
    const buildSharedLuckRank = (persistScore = false) => {
      const sharedLuck = mp.loadSharedState(conn, mp.serverScope(luckSid), "shared_timed_luckdraw_rank", () => ({ scores: {} }));
      if (!sharedLuck.scores || typeof sharedLuck.scores !== "object") sharedLuck.scores = {};
      const myScore = _int(state.Integral, 0);
      if (myScore > 0 || persistScore) {
        sharedLuck.scores[String(player_id)] = {
          PlayerId: String(player_id),
          Name: playerName,
          Integral: myScore,
        };
        if (persistScore) {
          mp.saveSharedState(conn, mp.serverScope(luckSid), "shared_timed_luckdraw_rank", sharedLuck);
        }
      }
      const list = Object.values(sharedLuck.scores)
        .filter((r) => r && !mp.isHostedGuestPlayerId(r.PlayerId))
        .map((r) => ({
          PlayerId: String(r.PlayerId || ""),
          Name: String(r.Name || "Chiến Binh"),
          Integral: _int(r.Integral, 0),
          Rank: 1,
        }))
        .sort((a, b) => b.Integral - a.Integral)
        .slice(0, 20);
      if (!list.some((r) => r.PlayerId === String(player_id))) {
        list.push({ PlayerId: String(player_id), Name: playerName, Integral: myScore, Rank: list.length + 1 });
      }
      list.forEach((r, i) => { r.Rank = i + 1; });
      const myEntry = list.find((r) => r.PlayerId === String(player_id));
      return { list, myRank: myEntry ? myEntry.Rank : list.length };
    };
    const buildInfo = (myRank = 1) => ({
      Integral: _int(state.Integral, 0),
      RechargeNum: _int(chargeSt?.ChargeNum, 0),
      OrdinaryPlusRatio: 1,
      SeniorPlusRatio: 1,
      Rank: myRank,
      Ratio: myRank === 1 ? 50 : (myRank === 2 ? 30 : 20),
    });

    if (key.endsWith(".getinfo")) {
      const luckEnd = admin_engine.getActiveEventEndTime(conn, { activityId: _int(_arg(args, 0, 0), 0), moduleSubs: [4412, 6304, 6404] }, end_time);
      const { list, myRank } = buildSharedLuckRank(false);
      return ok({
        EndDate: luckEnd,
        LuckdrawConfig: luckdrawConfig,
        LuckdrawRankreturnConfig: rankReturnConfig,
        LuckdrawRewardConfig: [...toRewardCfg(1, normalPool), ...toRewardCfg(2, seniorPool)],
        TimedLuckdrawInfo: buildInfo(myRank),
        RankList: list,
      });
    }

    const luckEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4412, 6304, 6404] }, end_time);
    if (_eventClosed(luckEnd, now)) return err("Sự kiện đã kết thúc");
    const slotType = _int(_arg(args, 0, 1), 1);
    const count = Math.max(1, Math.min(10, _int(_arg(args, 1, 1), 1)));
    const ticketsPerSpin = slotType === 2 ? 5 : 1;
    const [okSpend, spendAvatar, spendMsg] = spend_resource_str(
      conn,
      player_id,
      "1605,16050027,1",
      ctx,
      ticketsPerSpin * count
    );
    if (!okSpend) {
      return err(spendMsg || "Không đủ Vé Vòng Quay Bảo Khố");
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
    const { list: sharedRankList, myRank } = buildSharedLuckRank(true);
    const [st, val, claimAv, msg] = _claim_res(feature, state, wonEntries, {
      OrderId: orderIds,
      TimedLuckdrawInfo: buildInfo(myRank),
      RankList: sharedRankList,
    });
    return [st, val, { ...(spendAvatar || {}), ...(claimAv || {}) }, msg];
  }

  // Money tree (Cây Tiền — 4432 / 6305 / 6405 -> TimedMoneyTreeLayer.lua).
  if (key.startsWith("timedmoneytree.")) {
    const enumId = _int(_arg(args, 0, 0), 0) || 32;
    if (enumId !== 32) {
      const moduleKeys = ["4432", "6305", "6405"];
      const activeInfo = admin_engine.getActiveTimedActivityOpenInfo(conn, now);
      const isActive = moduleKeys.some((moduleKey) => {
        const entries = activeInfo?.[moduleKey] || [];
        return entries.some((entry) =>
          _int(entry?.ExtraInfo?.ActivityEnumId, 0) === enumId ||
          _int(entry?.ActivityId, 0) === enumId
        );
      });
      if (!isActive) return err(_UNAVAILABLE);
    }
    const feature = `timed_money_tree_${enumId}`;
    const RELATION_COSTS = [20, 30, 40, 50, 60];
    const RELATION = RELATION_COSTS.map((c) => ({ Use: `1111,0,${c}` }));
    const SHOW_REWARDS = [
      { Reward: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 3000000 }] },
      { Reward: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 500 }] },
      { Reward: [{ ResourceTypeSub: 1605, ModelId: 16050065, Count: 150 }] },
      { Reward: [{ ResourceTypeSub: 1605, ModelId: 16050001, Count: 150 }] },
      { Reward: [{ ResourceTypeSub: 1606, ModelId: 16060035, Count: 15 }] },
    ];
    // 3 progressive milestone pages (5..50 -> 80..200 -> 250..500) so players shaking > 50 times keep unlocking Equip/Gems/Pets/Red Hero!
    const MILESTONE_PAGES = [
      [
        { Num: 5, Reward: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 2000000 }, { ResourceTypeSub: 1605, ModelId: 16050001, Count: 100 }] },
        { Num: 15, Reward: [{ ResourceTypeSub: 1602, ModelId: 16021109, Count: 1 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 300 }] },
        { Num: 30, Reward: [{ ResourceTypeSub: 1602, ModelId: 16020022, Count: 1 }, { ResourceTypeSub: 1111, ModelId: 0, Count: 900 }] },
        { Num: 50, Reward: [{ ResourceTypeSub: 1602, ModelId: 16020106, Count: 1 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 15000000 }] },
      ],
      [
        { Num: 80, Reward: [{ ResourceTypeSub: 1602, ModelId: 16021110, Count: 2 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 5000000 }] },
        { Num: 120, Reward: [{ ResourceTypeSub: 1602, ModelId: 16020023, Count: 1 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 600 }] },
        { Num: 160, Reward: [{ ResourceTypeSub: 1602, ModelId: 16021115, Count: 1 }, { ResourceTypeSub: 1111, ModelId: 0, Count: 3000 }] },
        { Num: 200, Reward: [{ ResourceTypeSub: 1602, ModelId: 16020107, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16021111, Count: 1 }] },
      ],
      [
        { Num: 250, Reward: [{ ResourceTypeSub: 1602, ModelId: 16020024, Count: 1 }, { ResourceTypeSub: 1112, ModelId: 0, Count: 15000000 }] },
        { Num: 320, Reward: [{ ResourceTypeSub: 1602, ModelId: 16021116, Count: 1 }, { ResourceTypeSub: 1605, ModelId: 16050065, Count: 1200 }] },
        { Num: 400, Reward: [{ ResourceTypeSub: 1606, ModelId: 16060035, Count: 60 }, { ResourceTypeSub: 1111, ModelId: 0, Count: 6000 }] },
        { Num: 500, Reward: [{ ResourceTypeSub: 1606, ModelId: 16060008, Count: 1 }, { ResourceTypeSub: 1602, ModelId: 16020107, Count: 2 }] },
      ],
    ];
    const ALL_MILESTONES = MILESTONE_PAGES.flat();
    const getActiveMilestones = (drawnNums) => {
      const dSet = new Set((drawnNums || []).map(Number));
      for (const page of MILESTONE_PAGES) {
        if (page.some((m) => !dSet.has(m.Num))) return page;
      }
      return MILESTONE_PAGES[MILESTONE_PAGES.length - 1];
    };
    const SHAKE_POOL = [
      { type: 1112, modelId: 0, count: 600000, weight: 30 },
      { type: 1112, modelId: 0, count: 1500000, weight: 20 },
      { type: 1112, modelId: 0, count: 3000000, weight: 8 },
      { type: 1111, modelId: 0, count: 100, weight: 12 },
      { type: 1111, modelId: 0, count: 250, weight: 5 },
      { type: 1605, modelId: 16050001, count: 80, weight: 11 },
      { type: 1605, modelId: 16050065, count: 80, weight: 9 },
      { type: 1606, modelId: 16060035, count: 8, weight: 5 },
    ];

    const calcShakeCost = (currentNum, times) => {
      const maxIdx = RELATION_COSTS.length;
      if (currentNum >= maxIdx) {
        return times * RELATION_COSTS[maxIdx - 1];
      }
      let total = 0;
      for (let i = 1; i <= times; i++) {
        const idx = currentNum + i >= maxIdx ? maxIdx - 1 : currentNum + i - 1;
        total += RELATION_COSTS[idx];
      }
      return total;
    };

    const treeEnd = admin_engine.getActiveEventEndTime(
      conn,
      { activityId: enumId, moduleSubs: [4432, 6305, 6405] },
      end_time
    );
    const vnDayNow = Math.floor((Math.floor(now) + 25200) / 86400);
    const treeEventInstId = `${enumId}:${treeEnd}`;
    let state = _state(conn, player_id, feature, {
      Day: vnDayNow,
      EventInstanceId: treeEventInstId,
      Num: 0,
      BuyCount: 0,
      DrawnNums: [],
    });
    const savedEventInstId = String(state.EventInstanceId || "");
    const isCurrentEvent = savedEventInstId === treeEventInstId ||
      (enumId === 32 && savedEventInstId === `0:${treeEnd}`);
    if (_int(state.Day, 0) !== vnDayNow || !isCurrentEvent) {
      state = {
        Day: vnDayNow,
        EventInstanceId: treeEventInstId,
        Num: 0,
        BuyCount: 0,
        DrawnNums: [],
      };
    } else {
      state.EventInstanceId = treeEventInstId;
    }
    if (!Array.isArray(state.DrawnNums)) state.DrawnNums = [];
    state.Num = _int(state.Num ?? state.Shakes ?? 0, 0);
    state.BuyCount = _int(state.BuyCount ?? 0, 0);

    if (key.endsWith(".getinfo")) {
      return ok({
        Num: state.Num,
        BuyCount: state.BuyCount,
        DrawnNums: state.DrawnNums.join(","),
        Relation: RELATION,
        ShowRewards: SHOW_REWARDS,
        Rewards: getActiveMilestones(state.DrawnNums),
        EndTime: treeEnd,
      });
    }

    if (key.endsWith(".shaketree")) {
      if (treeEnd > 0 && now >= treeEnd) {
        return err("Sự kiện Cây Tiền đã kết thúc");
      }
      const times = Math.max(1, Math.min(10, _int(_arg(args, 1, 1), 1)));
      const totalCost = calcShakeCost(state.Num, times);
      const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", totalCost);
      if (!okSpend) {
        return err("Kim Cương không đủ");
      }
      state.Num += times;

      const weights = SHAKE_POOL.map((x) => x.weight);
      const merged = new Map();
      for (let i = 0; i < times; i++) {
        const pick = _weightedChoice(SHAKE_POOL, weights);
        const k = `${pick.type}:${pick.modelId}`;
        const prev = merged.get(k);
        if (prev) {
          prev.count += pick.count;
        } else {
          merged.set(k, { type: pick.type, modelId: pick.modelId, count: pick.count });
        }
      }
      const resources = [...merged.values()].map((r) => _reward_entry(r.type, r.count, r.modelId));
      const groups = _groups(resources);
      const rewardAv = groups.length > 0 ? grant_reward_list(conn, player_id, groups, ctx) : {};
      const finalAv = { ...(spendAv || {}), ...(rewardAv || {}) };
      if (spendAv?.PlayerInfo && rewardAv?.PlayerInfo) {
        finalAv.PlayerInfo = { ...spendAv.PlayerInfo, ...rewardAv.PlayerInfo };
      }
      _save(conn, player_id, feature, state);
      return ok(
        {
          Num: state.Num,
          BuyCount: state.BuyCount,
          DrawnNums: state.DrawnNums.join(","),
          BaseGetGameResourceList: groups,
        },
        finalAv
      );
    }

    if (key.endsWith(".drawreward")) {
      if (_eventClosed(treeEnd, now)) return err("Sự kiện Cây Tiền đã kết thúc");
      const targetNum = _int(_arg(args, 1, 0), 0);
      const milestone = ALL_MILESTONES.find((m) => m.Num === targetNum);
      if (!milestone || state.Num < milestone.Num) {
        return err(_UNAVAILABLE);
      }
      if (state.DrawnNums.includes(milestone.Num)) {
        return err(_UNAVAILABLE);
      }
      state.DrawnNums.push(milestone.Num);
      const resources = milestone.Reward.map((r) =>
        _reward_entry(r.ResourceTypeSub, r.Count, r.ModelId)
      );
      return _claim_res(feature, state, resources, {
        Num: state.Num,
        BuyCount: state.BuyCount,
        DrawnNums: state.DrawnNums.join(","),
        Rewards: getActiveMilestones(state.DrawnNums),
      });
    }

    if (key.endsWith(".buy")) {
      if (_eventClosed(treeEnd, now)) return err("Sự kiện Cây Tiền đã kết thúc");
      const cnt = Math.max(1, Math.min(20, _int(_arg(args, 1, _arg(args, 0, 1)), 1)));
      const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", cnt * 20);
      if (!okSpend) {
        return err("Kim Cương không đủ");
      }
      state.BuyCount = _int(state.BuyCount, 0) + cnt;
      const reward = _reward_entry(1112, cnt * 500000);
      const [st, val, claimAv, msg] = _claim_res(feature, state, [reward], {
        Num: state.Num,
        BuyCount: state.BuyCount,
        DrawnNums: state.DrawnNums.join(","),
      });
      return [st, val, { ...(spendAv || {}), ...(claimAv || {}) }, msg];
    }

    return err(_UNAVAILABLE);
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
      BlessR: 1, DrawGoldHero: 1, RecentHeroIds: [],
    });

    function _bless_values() {
      const b_num = Math.max(0, Math.min(500, _int(state.BlessNum, 0)));
      return [b_num, 1];
    }

    function build_recruit_info(persistRank = false) {
      const [b_num, b_r] = _bless_values();
      const recruitEnd = admin_engine.getActiveEventEndTime(
        conn,
        { moduleSubs: [9300], activityEnumId: activeEnumId, activityId: activeEnumId },
        now + 86400 * 30
      );
      const recSid = mp.getPlayerServerId(conn, player_id);
      const rankKey = `shared_timed_recruit_rank_${activeEnumId}`;
      const sharedRec = mp.loadSharedState(conn, mp.serverScope(recSid), rankKey, () => ({ scores: {} }));
      if (!sharedRec.scores || typeof sharedRec.scores !== "object") sharedRec.scores = {};
      const myCredit = _int(state.Credit, 0);
      const pName = ctx?.player_name ?? "Khuyển Dạ Xoa";
      if (myCredit > 0 || persistRank) {
        sharedRec.scores[String(player_id)] = {
          PlayerId: String(player_id),
          PlayerName: pName,
          Credit: myCredit,
        };
        if (persistRank || myCredit > 0) {
          mp.saveSharedState(conn, mp.serverScope(recSid), rankKey, sharedRec);
        }
      }
      const rankList = Object.values(sharedRec.scores)
        .filter((r) => r && !mp.isHostedGuestPlayerId(r.PlayerId))
        .map((r) => ({
          Rank: 1,
          PlayerId: String(r.PlayerId || ""),
          PlayerName: String(r.PlayerName || "Khuyển Dạ Xoa"),
          Credit: _int(r.Credit, 0),
        }))
        .sort((a, b) => b.Credit - a.Credit)
        .slice(0, 20);
      if (!rankList.some((r) => r.PlayerId === String(player_id))) {
        rankList.push({ Rank: rankList.length + 1, PlayerId: String(player_id), PlayerName: pName, Credit: myCredit });
      }
      rankList.forEach((r, i) => { r.Rank = i + 1; });
      const me = rankList.find((r) => r.PlayerId === String(player_id));
      return {
        ActivityEnumId: activeEnumId,
        MyRank: me ? me.Rank : rankList.length,
        MyCredit: myCredit,
        OutputHighHeroIntervalNum: _int(state.Interval, 9),
        RankList: rankList,
        DrawStatus: 1,
        EndTime: recruitEnd,
        CooledTime: temp_unlimited_config.is_unlimited() ? 0 : _int(state.CooledTime, 0),
        DrawCreditRewards: "60,200,300,400,500,600",
        BlessNum: b_num,
        BlessR: b_r,
        DrawGoldHero: _int(state.DrawGoldHero, 1),
      };
    }

    if (key === "timedrecruitinfo.gettimedrecruitinfo") {
      return ok(build_recruit_info());
    }

    if (key === "timedrecruitinfo.recruit") {
      // Strictly verify an active 9300 Timed Recruit banner is live right now
      const activeOpen = admin_engine.getActiveTimedActivityOpenInfo(conn, now);
      const active9300 = Array.isArray(activeOpen?.["9300"]) ? activeOpen["9300"] : [];
      const bannerLive = active9300.some(
        (it) => _int(it?.ExtraInfo?.ActivityEnumId ?? it?.ActivityId, 0) === activeEnumId
      );
      const recruitEnd = admin_engine.getActiveEventEndTime(
        conn,
        { moduleSubs: [9300], activityEnumId: activeEnumId, activityId: activeEnumId },
        end_time
      );
      if (active9300.length === 0 || (requestedEnumId >= 81 && requestedEnumId <= 86 && !bannerLive) || _eventClosed(recruitEnd, now)) {
        return err("Sự kiện Chiêu Mộ Hạn Giờ hiện không mở hoặc đã kết thúc!");
      }
      if (_int(state.DrawGoldHero, 1) === 0) {
        return err("Vui lòng chọn Tướng Đỏ trước khi chiêu mộ tiếp");
      }
      const rtype = _int(item.Type ?? _arg(args, 0, 3), 3);
      const count = rtype === 30 ? 10 : 1;
      let av_spend = {};
      if (rtype !== 1) {
        const diamondCost = count === 10 ? 2680 : 280;
        const [spent, spendAv] = spend_currency(conn, player_id, "diamond", diamondCost);
        av_spend = spendAv ?? {};
        if (!spent && !temp_unlimited_config.is_unlimited()) {
          return err(_UNAVAILABLE);
        }
      } else {
        if (!temp_unlimited_config.is_unlimited() && _int(state.CooledTime, 0) > now) {
          return err("Chưa hết thời gian chờ chiêu mộ miễn phí");
        }
        state.CooledTime = temp_unlimited_config.is_unlimited() ? 0 : now + 72000;
      }

      // Option A: Flat 1.0% per pull (~9.56% per 10x) + hard pity every 100 pulls (10x10 = 500 BlessNum, +5/pull) from pull #1.
      const [bless_num] = _bless_values();
      const blessGain = count * 5;
      let red_triggered = bless_num + blessGain >= 500;
      if (!red_triggered) {
        red_triggered = Array.from({ length: count }).some(() => Math.random() < 0.01);
      }

      let interval = _int(state.Interval, 9);
      state.Credit = _int(state.Credit, 0) + 10 * count;

      if (red_triggered) {
        state.DrawGoldHero = 0;
        state.BlessNum = 0;
        state.BlessR = 1;
        if (count === 1) {
          state.Interval = interval <= 1 ? 9 : interval - 1;
          _save(conn, player_id, feature, state);
          return ok(
            {
              ActivityEnumId: activeEnumId,
              DrawGoldHero: 0,
              RecruitInfo: build_recruit_info(),
              BaseGetGameResourceList: [],
            },
            av_spend
          );
        }
      } else {
        state.BlessNum = Math.min(500, bless_num + blessGain);
        state.BlessR = 1;
      }

      const normalPullCount = red_triggered ? Math.max(0, count - 1) : count;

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
        for (let index = 0; index < normalPullCount; index++) {
          const pity_orange =
            interval <= 1 ||
            (count === 10 &&
              index === normalPullCount - 1 &&
              !hero_dicts.some((h) => apk_config_engine._hero_quality(h.HeroModelId ?? 0) >= 13));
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
      state.DrawGoldHero = red_triggered ? 0 : _int(state.DrawGoldHero, 1);
      _save(conn, player_id, feature, state);
      return ok(
        {
          ActivityEnumId: activeEnumId,
          DrawGoldHero: state.DrawGoldHero,
          RecruitInfo: build_recruit_info(),
          BaseGetGameResourceList: hero_dicts.length > 0 ? [{ Hero: hero_dicts }] : [],
        },
        { ...av_spend, ...(hero_dicts.length > 0 ? { HeroInfo: hero_dicts } : {}) }
      );
    }

    if (key === "timedrecruitinfo.drawcreditreward") {
      return err(_UNAVAILABLE);
    }

    if (key === "timedrecruitinfo.drawgoldhero") {
      const activeEnd = admin_engine.getActiveEventEndTime(
        conn,
        { moduleSubs: [9300], activityEnumId: activeEnumId, activityId: activeEnumId },
        end_time
      );
      if (_eventClosed(activeEnd, now)) {
        return err("Sự kiện chiêu mộ đã kết thúc");
      }
      if (_int(state.DrawGoldHero, 1) !== 0) {
        return err("Chưa mở khóa chọn Tướng Đỏ/Vàng");
      }
      const hero_id = Math.max(1, _int(item.HeroModelId ?? _arg(args, 0, 12011004), 12011004));
      const bannerPool = new Set();
      try {
        const trItems = apk_config_engine._load_items("TimedRecruitModel.json") || {};
        const trRow = Array.isArray(trItems)
          ? trItems.find((r) => _int(r?.activityEnumID, 0) === activeEnumId)
          : trItems[String(activeEnumId)];
        const ghModelId = _int(trRow?.goldHeroModelID, 0);
        if (ghModelId > 0) {
          const gmItems = apk_config_engine._load_items("GoodsModel.json") || {};
          const gmRow = Array.isArray(gmItems)
            ? gmItems.find((r) => _int(r?.ID, 0) === ghModelId)
            : gmItems[String(ghModelId)];
          const oddsCode = _int(gmRow?.goodsOutputOddsCode, 0);
          if (oddsCode > 0) {
            const gorItems = apk_config_engine._load_items("GoodsOutputRelation.json") || {};
            const gorRows = Array.isArray(gorItems)
              ? gorItems.filter((r) => _int(r?.goodsOutputOddsCode, 0) === oddsCode)
              : (Array.isArray(gorItems[String(oddsCode)]) ? gorItems[String(oddsCode)] : []);
            for (const o of gorRows) {
              const hid = _int(o?.outputModelID, 0);
              if (hid > 0) bannerPool.add(hid);
            }
          }
        }
      } catch { /* fallback below */ }
      if (bannerPool.size === 0) {
        return err("Không tải được cấu hình tướng của banner hiện tại");
      }
      if (!bannerPool.has(hero_id)) {
        return err("Mã tướng chọn không thuộc banner hiện tại");
      }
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
    const eggEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4426, 6306, 6406] }, end_time);
    const eggPool = [
      { Id: 1, OutResource: "1111,0,300", weight: 18 },
      { Id: 2, OutResource: "1111,0,1000", weight: 7 },
      { Id: 3, OutResource: "1605,16050001,120", weight: 18 },
      { Id: 4, OutResource: "1605,16050065,200", weight: 16 },
      { Id: 5, OutResource: "1112,0,2000000", weight: 18 },
      { Id: 6, OutResource: "1112,0,5000000", weight: 10 },
      { Id: 7, OutResource: "1606,16060035,20", weight: 9 },
      { Id: 8, OutResource: "1606,16060010,1", weight: 4 },
    ];
    let state = _state(conn, player_id, feature, { Draws: 0, Records: [] });
    if (!Array.isArray(state.Records)) state.Records = [];
    if (key.endsWith(".getrewardlist")) {
      return ok({
        EndDate: eggEnd,
        TimedSmashingReward: eggPool.map(({ Id, OutResource }) => ({ Id, OutResource })),
      });
    }
    if (key.endsWith(".getsmashingrecord")) {
      return ok({
        TimedSmashingRecord: state.Records.filter((r) => r && r.Name && r.Reward),
      });
    }
    if (_eventClosed(eggEnd, now)) return err("Sự kiện đã kết thúc");
    const count = Math.max(1, Math.min(100, _int(item.Num ?? _arg(args, 0, 1), 1)));
    const [okSpend, spendAv, spendMsg] = spend_resource_str(conn, player_id, "1605,16050061,1", ctx, count);
    if (!okSpend) {
      return err(spendMsg || "Không đủ Búa Vàng");
    }
    const pRow = conn.execute("SELECT player_name FROM players WHERE player_id = ?", [player_id]).fetchone();
    const pName = String(pRow?.[0] || ctx?.player_name || "Đại Hiệp");
    const weights = eggPool.map((p) => p.weight);
    const mergedMap = new Map();
    let bestDropStr = eggPool[0].OutResource;
    for (let i = 0; i < count; i++) {
      const pick = _weightedChoice(eggPool, weights);
      bestDropStr = pick.OutResource;
      const [rts, mid, num] = pick.OutResource.split(",").map(Number);
      const k = `${rts}:${mid}`;
      const prev = mergedMap.get(k);
      if (prev) prev.num += num;
      else mergedMap.set(k, { rts, mid, num });
    }
    const rewards = [...mergedMap.values()].map((x) => _reward_entry(x.rts, x.num, x.mid));
    state.Draws += count;
    state.Records.unshift({
      Type: 1,
      PlayerId: String(player_id),
      Name: pName,
      Reward: bestDropStr,
      Num: count,
      Time: now,
    });
    state.Records = state.Records.slice(0, 30);
    const [st, val, claimAv, msg] = _claim_res(feature, state, rewards, {
      TimedSmashingRecord: state.Records.slice(0, 10),
    });
    return [st, val, { ...(spendAv || {}), ...(claimAv || {}) }, msg];
  }

  // Timed equipment recruitment (Thần Binh Giới Hạn — TimedRecruitEquipLayer).
  if (key.startsWith("timedxssbinfo.")) {
    const feature = "timed_xssb";
    const xssbEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4410] }, end_time);
    const creditTiers = [
      { Id: 1, Credit: 100, NeedIntegral: 100, CreditReward: "1605,16050001,20||1112,0,200000" },
      { Id: 2, Credit: 300, NeedIntegral: 300, CreditReward: "1301,13010507,1" },
      { Id: 3, Credit: 600, NeedIntegral: 600, CreditReward: "1304,13040507,1" },
      { Id: 4, Credit: 1000, NeedIntegral: 1000, CreditReward: "1301,13010602,1" },
    ];
    const rankRewards = [
      { Rank: 1, RankMin: 1, RankMax: 1, RankReward: "1301,13010608,1||1111,0,1000" },
      { Rank: 2, RankMin: 2, RankMax: 2, RankReward: "1302,13020608,1||1111,0,600" },
      { Rank: 3, RankMin: 3, RankMax: 3, RankReward: "1303,13030608,1||1111,0,400" },
    ];
    let state = _state(conn, player_id, feature, {
      Calls: 0, Integral: 0, RewardIdStr: "", FreeDate: 0, CallCount: 10,
    });
    state.Integral = _int(state.Integral, 0);
    state.CallCount = _int(state.CallCount ?? 10, 10);
    state.RewardIdStr = String(state.RewardIdStr || "");
    const pRow = conn.execute("SELECT player_name FROM players WHERE player_id = ?", [player_id]).fetchone();
    const pName = String(pRow?.[0] || ctx?.player_name || "Đại Hiệp");
    const sid = mp.getPlayerServerId(conn, player_id);
    const sharedXssb = mp.loadSharedState(conn, mp.serverScope(sid), "shared_timed_xssb_rank", () => ({ scores: {} }));
    if (!sharedXssb.scores || typeof sharedXssb.scores !== "object") sharedXssb.scores = {};
    const buildRankData = () => {
      const list = Object.values(sharedXssb.scores).map((r) => ({
        PlayerId: String(r.PlayerId || ""),
        Name: String(r.Name || "Đại Hiệp"),
        Integral: _int(r.Integral, 0),
      }));
      if (!list.some((r) => r.PlayerId === String(player_id))) {
        list.push({ PlayerId: String(player_id), Name: pName, Integral: state.Integral });
      }
      list.sort((a, b) => b.Integral - a.Integral);
      let myRank = 0;
      const ranked = list.slice(0, 20).map((r, idx) => {
        if (r.PlayerId === String(player_id)) myRank = idx + 1;
        return { ...r, Rank: idx + 1 };
      });
      return { ranked, myRank };
    };
    const buildXssbPayload = () => {
      const { ranked, myRank } = buildRankData();
      return {
        EndDate: xssbEnd,
        XssbCreditRelationInfo: creditTiers,
        RankReward: rankRewards,
        RankList: ranked,
        TimedXssbInfo: {
          Integral: state.Integral,
          RewardIdStr: state.RewardIdStr,
          FreeDate: temp_unlimited_config.is_unlimited() ? 0 : _int(state.FreeDate, 0),
          CallCount: Math.max(0, _int(state.CallCount, 10)),
          Rank: myRank,
        },
      };
    };
    if (key.endsWith(".getinfo")) {
      return ok(buildXssbPayload());
    }
    if (_eventClosed(xssbEnd, now)) return err("Sự kiện đã kết thúc");
    if (key.endsWith(".callequip")) {
      const callType = _int(item.Type ?? _arg(args, 0, 1), 1);
      const count = callType === 2 ? 10 : Math.max(1, Math.min(10, _int(item.Count ?? _arg(args, 1, 1), 1)));
      const isFree = count === 1 && (_int(state.FreeDate, 0) <= now || temp_unlimited_config.is_unlimited());
      let spendAv = {};
      if (!isFree) {
        const cost = count === 10 ? 1800 : 200 * count;
        const [okSpend, av] = spend_currency(conn, player_id, "diamond", cost);
        if (!okSpend) return err("Kim Cương không đủ");
        spendAv = av || {};
      } else {
        state.FreeDate = temp_unlimited_config.is_unlimited() ? 0 : now + 86400;
      }
      const purpleEquips = [[1301, 13010401], [1302, 13020401], [1303, 13030401], [1304, 13040401]];
      const orangeEquips = [[1301, 13010507], [1302, 13020507], [1303, 13030507], [1304, 13040507], [1301, 13010602]];
      const drops = [];
      let callCnt = _int(state.CallCount, 10);
      for (let i = 0; i < count; i++) {
        callCnt = callCnt <= 1 ? 10 : callCnt - 1;
        const isHigh = callCnt === 10 || Math.random() < 0.15;
        const pool = isHigh ? orangeEquips : purpleEquips;
        const [rts, mid] = pool[Math.floor(Math.random() * pool.length)];
        drops.push(_reward_entry(rts, 1, mid));
      }
      state.CallCount = callCnt;
      state.Calls = _int(state.Calls, 0) + count;
      state.Integral += 10 * count;
      sharedXssb.scores[String(player_id)] = { PlayerId: String(player_id), Name: pName, Integral: state.Integral };
      mp.saveSharedState(conn, mp.serverScope(sid), "shared_timed_xssb_rank", sharedXssb);
      const [st, val, claimAv, msg] = _claim_res(feature, state, drops, buildXssbPayload());
      return [st, val, { ...spendAv, ...(claimAv || {}) }, msg];
    }
    const rewardId = _int(item.Id ?? item.Credit ?? _arg(args, 0, 1), 1);
    const tier = creditTiers.find((t) => t.Id === rewardId || t.Credit === rewardId || t.NeedIntegral === rewardId);
    if (!tier) return err("Mốc thưởng tích điểm không tồn tại");
    const claimedSet = new Set(state.RewardIdStr.split(",").filter(Boolean).map(Number));
    if (claimedSet.has(tier.Credit) || claimedSet.has(tier.Id)) return err("Bạn đã nhận mốc điểm này rồi");
    if (state.Integral < tier.NeedIntegral && !temp_unlimited_config.is_unlimited()) {
      return err(`Cần ${tier.NeedIntegral} điểm để nhận`);
    }
    claimedSet.add(tier.Credit);
    state.RewardIdStr = [...claimedSet].sort((a, b) => a - b).join(",");
    return _claim_res(feature, state, _parse_res_triple_str(tier.CreditReward), buildXssbPayload());
  }

  // Limited-time purchase activities (TimeSpikeKingLayer).
  if (key.startsWith("timesmiaosha.")) {
    const feature = "times_miaosha";
    const spikeEnd = admin_engine.getActiveEventEndTime(conn, { moduleSubs: [4431, 6314, 6414] }, end_time);
    const spikeCatalog = [
      { Id: 1, ActivityId: 1, ChargeMoney: 6, BuyNum: 299, GetResource: "1602,16020013,1||1112,0,880000" },
      { Id: 2, ActivityId: 1, ChargeMoney: 6, BuyNum: 399, GetResource: "1402,14021304,3||1401,14011304,3||1606,16060014,1" },
      { Id: 3, ActivityId: 1, ChargeMoney: 30, BuyNum: 599, GetResource: "1606,16060019,1||1605,16050001,200" },
      { Id: 4, ActivityId: 1, ChargeMoney: 98, BuyNum: 888, GetResource: "1301,13010510,1||1304,13040510,1" },
      { Id: 5, ActivityId: 1, ChargeMoney: 98, BuyNum: 6000, GetResource: "1606,16060008,1||1605,16050001,300" },
      { Id: 6, ActivityId: 1, ChargeMoney: 98, BuyNum: 888, GetResource: "1602,16020023,1||1116,0,100||1605,16050010,5" },
      { Id: 7, ActivityId: 1, ChargeMoney: 98, BuyNum: 6000, GetResource: "1606,16060009,1||1603,16030008,3" },
      { Id: 8, ActivityId: 1, ChargeMoney: 98, BuyNum: 6000, GetResource: "1606,16060032,1||1602,16020039,3" },
    ];
    let state = _state(conn, player_id, feature, { Received: {} });
    if (!state.Received || typeof state.Received !== "object") state.Received = {};
    const tc = _state(conn, player_id, "timed_charge", { ChargeNum: 0 });
    const realCharge = _int(tc?.ChargeNum, 0);
    const buildSpikeConfig = () => spikeCatalog.map((itemCfg) => {
      const pair = `${itemCfg.ActivityId}:${itemCfg.Id}`;
      const isBought = Boolean(state.Received[pair]);
      const canBuy = realCharge >= itemCfg.ChargeMoney || temp_unlimited_config.is_unlimited();
      return {
        ...itemCfg,
        EndDate: spikeEnd,
        IsReceive: isBought ? 2 : (canBuy ? 1 : 0),
      };
    });
    if (key.endsWith(".getinfo")) {
      return ok({ Config: buildSpikeConfig(), ReceiveInfo: state.Received });
    }
    if (_eventClosed(spikeEnd, now)) return err("Sự kiện đã kết thúc");
    const reward_id = _int(item.Id ?? _arg(args, 1, 1), 1);
    const spec = spikeCatalog.find((x) => x.Id === reward_id);
    if (!spec) {
      return err(_UNAVAILABLE);
    }
    // Always key by authoritative spec.ActivityId (never untrusted client args[0])
    const pair = `${spec.ActivityId}:${spec.Id}`;
    if (state.Received[pair]) {
      return err(_UNAVAILABLE);
    }
    if (realCharge < spec.ChargeMoney && !temp_unlimited_config.is_unlimited()) {
      return err(`Cần nạp tối thiểu ${spec.ChargeMoney} tệ để mở khóa gói mua`);
    }
    const [okSpend, spendAv] = spend_currency(conn, player_id, "diamond", spec.BuyNum);
    if (!okSpend) {
      return err("Kim Cương không đủ");
    }
    state.Received[pair] = 1;
    const rewards = _parse_res_triple_str(spec.GetResource);
    const [st, val, claimAv, msg] = _claim_res(feature, state, rewards, {
      BuyNum: spec.BuyNum,
      IsReceive: 2,
      Config: buildSpikeConfig(),
    });
    return [st, val, { ...(spendAv || {}), ...(claimAv || {}) }, msg];
  }

  // Trader shop (LimitStoreScene).
  if (key.startsWith("traderinfo.")) {
    const feature = "trader_event_shop";
    const refreshPrices = [100, 120, 140, 160, 180, 200];
    const buildDefaultTraderGoods = () => [
      { Id: 1, SellResourceTypeSub: 1605, SellGoodsModelId: 16050002, SellNum: 2, NeedResourceTypeSub: 1111, NeedGoodsModelId: 0, NeedNum: 80, Discount: 4000, IsSell: 0 },
      { Id: 2, SellResourceTypeSub: 1605, SellGoodsModelId: 16050016, SellNum: 5, NeedResourceTypeSub: 1111, NeedGoodsModelId: 0, NeedNum: 50, Discount: 5000, IsSell: 0 },
      { Id: 3, SellResourceTypeSub: 1603, SellGoodsModelId: 16030006, SellNum: 3, NeedResourceTypeSub: 1111, NeedGoodsModelId: 0, NeedNum: 30, Discount: 6000, IsSell: 0 },
      { Id: 4, SellResourceTypeSub: 1605, SellGoodsModelId: 16050001, SellNum: 20, NeedResourceTypeSub: 1112, NeedGoodsModelId: 0, NeedNum: 40000, Discount: 8000, IsSell: 0 },
    ];
    const rollTraderGoods = () => {
      const pool = [
        { SellResourceTypeSub: 1605, SellGoodsModelId: 16050002, SellNum: 2, NeedResourceTypeSub: 1111, NeedNum: 80, Discount: 4000 },
        { SellResourceTypeSub: 1605, SellGoodsModelId: 16050016, SellNum: 5, NeedResourceTypeSub: 1111, NeedNum: 50, Discount: 5000 },
        { SellResourceTypeSub: 1603, SellGoodsModelId: 16030006, SellNum: 3, NeedResourceTypeSub: 1111, NeedNum: 30, Discount: 6000 },
        { SellResourceTypeSub: 1603, SellGoodsModelId: 16030008, SellNum: 3, NeedResourceTypeSub: 1111, NeedNum: 60, Discount: 6000 },
        { SellResourceTypeSub: 1605, SellGoodsModelId: 16050001, SellNum: 25, NeedResourceTypeSub: 1112, NeedNum: 50000, Discount: 8000 },
        { SellResourceTypeSub: 1605, SellGoodsModelId: 16050003, SellNum: 2, NeedResourceTypeSub: 1111, NeedNum: 120, Discount: 8000 },
      ];
      return pool.sort(() => Math.random() - 0.5).slice(0, 4).map((g, i) => ({
        Id: i + 1,
        ...g,
        NeedGoodsModelId: 0,
        IsSell: 0,
      }));
    };
    let state = _state(conn, player_id, feature, {
      Goods: buildDefaultTraderGoods(),
      GoldCount: 1,
      OpenDate: now + 3600,
    });
    if (!Array.isArray(state.Goods) || !state.Goods[0]?.SellResourceTypeSub) {
      state.Goods = buildDefaultTraderGoods();
    }
    if (_int(state.GoldCount, 0) < 1) state.GoldCount = 1;
    if (_int(state.OpenDate, 0) <= now) state.OpenDate = now + 3600;
    if (key === "traderinfo.getinfo") {
      _save(conn, player_id, feature, state);
      return ok({
        OpenDate: state.OpenDate,
        GoldCount: state.GoldCount,
        RefreshPropModelId: 16050010,
        TraderGoodsList: state.Goods,
      });
    }
    if (key.endsWith(".refreshtgoodslist")) {
      const refType = _int(_arg(args, 0, 1), 1);
      if (![1, 2, 3].includes(refType)) {
        return err("Phương thức làm mới không hợp lệ");
      }
      let spendAv = {};
      if (refType === 1) {
        if (!temp_unlimited_config.is_unlimited() && now < _int(state.OpenDate, 0)) {
          return err("Chưa đến thời gian làm mới miễn phí");
        }
        state.OpenDate = now + 7200;
      } else if (refType === 2) {
        const [okSp, av, msgSp] = spend_resource_str(conn, player_id, "1605,16050010,1", ctx);
        if (!okSp) return err(msgSp || "Không đủ Lệnh Làm Mới");
        spendAv = av || {};
      } else if (refType === 3) {
        const pIdx = Math.min(state.GoldCount, refreshPrices.length) - 1;
        const price = refreshPrices[Math.max(0, pIdx)];
        const [okSp, av] = spend_currency(conn, player_id, "diamond", price);
        if (!okSp) return err("Kim Cương không đủ");
        spendAv = av || {};
        state.GoldCount = _int(state.GoldCount, 1) + 1;
      }
      state.Goods = rollTraderGoods();
      _save(conn, player_id, feature, state);
      return ok({
        TraderGoodsList: state.Goods,
        GoldCount: state.GoldCount,
        OpenDate: state.OpenDate,
      }, spendAv);
    }
    const good_id = _int(item.Id ?? _arg(args, 0, 1), 1);
    const good = state.Goods.find((row) => _int(row.Id, 0) === good_id);
    if (!good) {
      return err(_INVALID);
    }
    if (_int(good.IsSell, 0) === 1) {
      return err("Vật phẩm này đã được mua rồi");
    }
    const needType = _int(good.NeedResourceTypeSub, 1111);
    const curKind = needType === 1112 ? "gold" : "diamond";
    const price = Math.max(0, _int(good.NeedNum, 0));
    const [success, avatar] = price > 0 ? spend_currency(conn, player_id, curKind, price) : [true, {}];
    if (!success) {
      return err(curKind === "gold" ? "Vàng không đủ" : "Kim Cương không đủ");
    }
    good.IsSell = 1;
    const sellRts = _int(good.SellResourceTypeSub, 1605);
    const sellMid = _int(good.SellGoodsModelId, 0);
    const sellNum = Math.max(1, _int(good.SellNum, 1));
    const groups = _groups([_reward_entry(sellRts, sellNum, sellMid)]);
    const reward_avatar = grant_reward_list(conn, player_id, groups, ctx);
    Object.assign(avatar, reward_avatar);
    _save(conn, player_id, feature, state);
    return ok({
      TraderGoodsList: state.Goods,
      BaseGetGameResourceList: groups,
      TimeTick: now,
    }, avatar);
  }

  if (key === "wechatgiftbagrecord.getwechatgiftbag") {
    const feature = "wechat_gift_bags";
    let state = _state(conn, player_id, feature, { Claimed: [] });
    if (!Array.isArray(state.Claimed)) state.Claimed = [];
    const bag_id = _int(item.Id ?? _arg(args, 0, 1), 1);
    if (bag_id < 1 || bag_id > 5) {
      return ok({ WechatGiftBagError: -7102 });
    }
    if (state.Claimed.includes(bag_id)) {
      return ok({ WechatGiftBagError: -7103 });
    }
    state.Claimed.push(bag_id);
    return _claim_res(feature, state, [_reward_entry(1111, 88), _reward_entry(1112, 88888)], {
      WechatGiftBagError: 0,
    });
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
    if (key.endsWith(".getinfo") || key.endsWith(".getxhzwinfo")) {
      return ok({
        Integral: state.Integral,
        RewardRefreshCount: state.Refreshes,
        XhzwRewardInfo: state.Rewards,
      });
    }
    const rewards = Array.isArray(state.Rewards) ? state.Rewards : [];
    if (rewards.length === 0) {
      return err("Không có phần thưởng để nhận");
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
    let state = _state(conn, player_id, feature, { JoinNum: 0, Drawn: false, RoundEnd: 0 });
    const tc = _state(conn, player_id, "timed_charge", { ChargeNum: 0 });
    const gamePoint = _int(tc?.ChargeNum, _int(state.GamePoint, 0));
    const needGamePoint = 6;
    const hasJoined = _int(state.JoinNum, 0) > 0;
    const buildYiYuanPayload = () => {
      const joined = _int(state.JoinNum, 0) > 0;
      const roundEnd = joined ? _int(state.RoundEnd, now - 1) : now + 1800;
      const drawStatus = state.Drawn ? 2 : (joined ? 1 : 0);
      return {
        ID: 1,
        Status: state.Drawn ? 2 : (joined ? 1 : 0),
        JoinNum: joined ? 10001 : 0,
        Num: Math.max(5, joined ? 1 : 0),
        FakeMin: 5,
        GamePoint: gamePoint,
        NeedGamePoint: needGamePoint,
        EndTime: roundEnd,
        DrawEndTime: now + 3600,
        WinPlayers: [],
        YiYuanDrawNums: {
          Id: 1,
          Status: drawStatus,
          ResourceList: [{ ResourceTypeSub: 1605, ModelId: 16050002, Count: 10 }, { ResourceTypeSub: 1111, ModelId: 0, Count: 250 }],
          CResourceList: [{ ResourceTypeSub: 1112, ModelId: 0, Count: 500000 }],
        },
      };
    };
    if (key.endsWith(".getinfo")) {
      return ok(buildYiYuanPayload());
    }
    if (key.endsWith(".join")) {
      if (hasJoined) {
        return err("Bạn đã tham gia vòng này rồi");
      }
      if (gamePoint < needGamePoint && !temp_unlimited_config.is_unlimited()) {
        return err("Cần nạp tối thiểu gói 20.000đ (6 điểm nạp) để tham gia Đoạt Bảo");
      }
      state.JoinNum = 10001;
      state.RoundEnd = now - 1; // Immediately transition to draw reward phase for clean UX
      _save(conn, player_id, feature, state);
      return ok(buildYiYuanPayload());
    }
    if (state.Drawn || !hasJoined) {
      return err(_UNAVAILABLE);
    }
    state.Drawn = true;
    return _claim_res(feature, state, [_reward_entry(1605, 10, 16050002), _reward_entry(1111, 250), _reward_entry(1112, 500000)], {
      YiYuanDrawNums: buildYiYuanPayload().YiYuanDrawNums,
    });
  }

  const zcsfReward = (state) => {
    const curActive = _int(state.LoseEffTime, 0) > now
      ? Math.max(1, Math.min(6, _int(state.ActiveSF, 1))) : 1;
    const baseGold = [1300, 1600, 1850, 2100, 2650, 3950][curActive - 1];
    const lv = _player_level(conn, player_id);
    const amount = Math.max(1300, Math.min(900000000000000, Math.floor(lv * baseGold)));
    return { curActive, amount };
  };
  // Lucky cat gold investment (Chiêu Tài Mèo — Zcsf) with VN daily reset & ZcsfTypeModel upOdds roll.
  if (key === "zcsf.zcsfinfo") {
    const feature = "zcsf";
    const todayVn = Math.floor((now + 7 * 3600) / 86400);
    let state = _state(conn, player_id, feature, { ZcNum: 0, TotalZcNum: 0, ActiveSF: 1, LoseEffTime: 0, LastDay: todayVn });
    if (_int(state.LastDay, -1) !== todayVn) {
      state.ZcNum = 0;
      state.LastDay = todayVn;
      if (_int(state.LoseEffTime, 0) < now) state.ActiveSF = 1;
      _save(conn, player_id, feature, state);
    } else if (_int(state.LoseEffTime, 0) > 0 && _int(state.LoseEffTime, 0) <= now && _int(state.ActiveSF, 1) > 1) {
      state.ActiveSF = 1;
      _save(conn, player_id, feature, state);
    }
    const { amount } = zcsfReward(state);
    const resources = [_reward_entry(1112, amount)];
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
    const todayVn = Math.floor((now + 7 * 3600) / 86400);
    let state = _state(conn, player_id, feature, { ZcNum: 0, TotalZcNum: 0, ActiveSF: 1, LoseEffTime: 0, LastDay: todayVn });
    if (_int(state.LastDay, -1) !== todayVn) {
      state.ZcNum = 0;
      state.LastDay = todayVn;
    }
    if (!temp_unlimited_config.is_unlimited()) {
      const pRow = conn.execute("SELECT vip FROM players WHERE player_id = ?", [player_id]).fetchone();
      const vip = Math.max(0, _int(pRow?.vip ?? pRow?.[0], 0));
      const vipItems = apk_config_engine._load_items("VipModel.json") || {};
      const vipRow = Array.isArray(vipItems)
        ? vipItems.find((v) => _int(v?.LV, -1) === vip)
        : vipItems[String(vip)];
      const maxZcNum = Math.max(1, _int(vipRow?.ZCSFMaxNum, 5 + vip * 5));
      if (_int(state.ZcNum, 0) >= maxZcNum) {
        return err("Đã đạt giới hạn Chiêu Tài Mèo hôm nay");
      }
    }
    const upOddsByTier = { 1: 0.90, 2: 0.70, 3: 0.50, 4: 0.30, 5: 0.10, 6: 0 };
    const [okSpend, spendAv, spendMsg] = spend_resource_str(conn, player_id, "1605,16050104,1", ctx);
    if (!okSpend) {
      return err(spendMsg || "Không đủ Mèo Thần Tài");
    }
    const { curActive, amount } = zcsfReward(state);
    let nextActive = curActive;
    if (curActive < 6 && Math.random() < (upOddsByTier[curActive] || 0)) {
      nextActive = curActive + 1;
    } else if (curActive >= 6) {
      nextActive = 1;
    }
    state.ZcNum = _int(state.ZcNum, 0) + 1;
    state.TotalZcNum = _int(state.TotalZcNum, 0) + 1;
    state.ActiveSF = nextActive;
    state.LoseEffTime = nextActive > 1 ? now + 300 : 0;
    const rewardEntries = [_reward_entry(1112, amount)];
    const reward_avatar = grant_reward_list(conn, player_id, _groups(rewardEntries), ctx);
    const finalAv = { ...(spendAv || {}), ...(reward_avatar || {}) };
    _save(conn, player_id, feature, state);
    return ok({
      GoldInfo: { Gold: amount, Reward: rewardEntries },
      ZcsfInfo: state,
    }, finalAv);
  }

  return null;
}
