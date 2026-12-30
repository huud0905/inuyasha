import crypto from "node:crypto";
import { nowTs, uuid4, loadCfg } from "./runtime_env.js";
import * as apk_config_engine from "./apk_config_engine.js";
import { nextNumericEntityId } from "./seq_id.js";
import { settleFight, stabilize } from "./fight_replay.js";
import * as apk_full_parity_engine from "./apk_full_parity_engine.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as rpc_pvp_social from "./rpc_pvp_social.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";
import * as mp from "./multiplayer_store.js";
import * as rules from "./pvp_inter_rules.js";
import { defaultRewardCenter } from "./first_charge.js";
import { ledgerRecord } from "./resource_ledger.js";
// Ngày Công Hội tính theo giờ Việt Nam (UTC+7 = +25200 giây) để reset lúc 0h VN thay vì 7h sáng VN.
const vnDay = (ts) => Math.floor((ts + 25200) / 86400);
import {
  MOCK_GUILD,
  check_bag_capacity_for_rewards,
  err,
  grant_reward_list,
  load_feature_state,
  ok,
  parse_resource_str_to_reward,
  rank_fixtures,
  save_feature_state,
  spend_currency,
  spend_resource_str,
} from "./rpc_common.js";
import { mergeAvatarDiff, mergeAvatars } from "./avatar_merge.js";

export { MOCK_GUILD };

// The Python slice ends before the PvP top handler. Red bag handlers are
// also beyond that boundary. Read cross-module exports only inside handlers.

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function truthy(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return Boolean(value);
}

function get(record, key, fallback) {
  return Object.hasOwn(record, key) ? record[key] : fallback;
}

function integer(value, fallback = 0) {
  if (typeof value === "boolean") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value) || 0;
  }
  if (typeof value === "string" && /^[+-]?\d(?:_?\d)*(?:\.0+)?$/.test(value.trim())) {
    const result = Number(value.trim().replace(/_/g, ""));
    if (Number.isFinite(result)) return result || 0;
  }
  return fallback;
}

function pythonString(value, nested = false) {
  if (value == null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string" && nested) {
    const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
    const escaped = value
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t")
      .replaceAll(quote, `\\${quote}`);
    return `${quote}${escaped}${quote}`;
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => pythonString(entry, true)).join(", ")}]`;
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).map(
      ([key, entry]) => `${pythonString(key, true)}: ${pythonString(entry, true)}`,
    );
    return `{${entries.join(", ")}}`;
  }
  return String(value);
}

export function _arg(args, idx, fallback = null) {
  if (!Array.isArray(args) || !Number.isInteger(idx) || idx < 0 || idx >= args.length) {
    return fallback;
  }
  return args[idx] ?? fallback;
}

export function _int_arg(args, idx, fallback = 0) {
  try {
    return integer(_arg(args, idx, fallback));
  } catch {
    return fallback;
  }
}

export function _str_arg(args, idx, fallback = "") {
  const value = _arg(args, idx, fallback);
  return value == null ? fallback : pythonString(value);
}

export function _now() {
  return nowTs();
}

export function _get_player_snapshot(conn, player_id) {
  const fallback = {
    Id: player_id,
    PlayerId: player_id,
    Name: "Inuyasha",
    Lv: 30,
    FAP: 12000,
    HeadImageId: 12010001,
    FashionModelId: 0,
    ServerName: "Hòa Bình S1",
  };
  if (conn == null) return fallback;

  try {
    const row = conn.execute("SELECT * FROM players WHERE player_id = ?", [player_id]).fetchone();
    if (row == null) return fallback;

    return {
      Id: player_id,
      PlayerId: player_id,
      Name: row.name || row.player_name || fallback.Name,
      Lv: integer(row.lv || row.level || fallback.Lv),
      FAP: integer(row.fap || fallback.FAP),
      Diamond: integer(row.diamond, 0),
      Gold: integer(row.gold, 0),
      HeadImageId: integer(row.head_image_id || fallback.HeadImageId),
      FashionModelId: integer(row.fashion_model_id || 0),
      ServerName: row.server_name || fallback.ServerName,
    };
  } catch {
    return fallback;
  }
}

export function _safe_grant(conn, player_id, reward_groups, ctx) {
  if (conn == null) return {};

  const safe_ctx = isRecord(ctx) ? ctx : {};
  const filtered_groups = [];
  for (const group of reward_groups) {
    const new_group = {};
    for (const [kind, entries] of Object.entries(group)) {
      if (kind === "Goods" && !Object.hasOwn(safe_ctx, "upsert_player_goods")) continue;
      if (kind === "Hero" && !Object.hasOwn(safe_ctx, "make_hero_row")) continue;

      if (kind === "PlayerAttr") {
        const entry_list = isRecord(entries) ? [entries] : Array.from(entries);
        const filtered_entries = entry_list.filter(
          (entry) => entry.ResourceTypeSub !== 1101 || Object.hasOwn(safe_ctx, "check_level_up"),
        );
        if (filtered_entries.length > 0) new_group[kind] = filtered_entries;
      } else {
        new_group[kind] = entries;
      }
    }
    if (Object.keys(new_group).length > 0) filtered_groups.push(new_group);
  }

  if (filtered_groups.length === 0) return {};
  try {
    return grant_reward_list(conn, player_id, filtered_groups, safe_ctx);
  } catch (err) {
    console.error("[_safe_grant] grant_reward_list failed for", player_id, err?.stack || err);
    throw err;
  }
}

const EMPTY_ENTITY_ID = "00000000-0000-0000-0000-000000000000";

const AUCTION_CATALOG = [
  { id: 1, goods: "1605,16050001,1000", goodsRts: 1605, goodsMid: 16050001, goodsNum: 1000, baseIchor: 500, step: 50 },
  { id: 6, goods: "1603,16030006,10", goodsRts: 1603, goodsMid: 16030006, goodsNum: 10, baseIchor: 300, step: 30 },
  { id: 12, goods: "1603,16030008,10", goodsRts: 1603, goodsMid: 16030008, goodsNum: 10, baseIchor: 200, step: 20 },
  { id: 20, goods: "1602,16020023,1", goodsRts: 1602, goodsMid: 16020023, goodsNum: 1, baseIchor: 7000, step: 700 },
  { id: 21, goods: "1605,16050067,1", goodsRts: 1605, goodsMid: 16050067, goodsNum: 1, baseIchor: 7000, step: 700 },
  { id: 22, goods: "1602,16020046,1", goodsRts: 1602, goodsMid: 16020046, goodsNum: 1, baseIchor: 5000, step: 500 },
];

function _make_auction_items(sid, now) {
  return AUCTION_CATALOG.map((spec) => ({
    Id: `auction-s${sid}-${String(spec.id).padStart(3, "0")}`,
    AuctionId: spec.id,
    AuctionGoodsID: spec.id,
    GoodsModelId: spec.goodsMid,
    ResourceTypeSub: spec.goodsRts,
    Num: spec.goodsNum,
    CurrPrice: spec.baseIchor,
    BuyoutPrice: spec.baseIchor * 5,
    StepPrice: spec.step,
    BidderId: "",
    BidderName: "",
    PlayerId: "",
    PlayerName: "",
    BidGoodsNum: 0,
    BidDiamondNum: 0,
    AuctionUseResouce: [{ ResourcetypeSub: 1605, ModelId: 16050078, Count: spec.baseIchor }],
    EndTime: now + 3600,
  }));
}

function _deliver_reward_center_mail(conn, targetPlayerId, title, content, resourceList) {
  if (!conn || !targetPlayerId || mp.isBotPlayerId(targetPlayerId)) return;
  const rows = mp.loadSharedState(conn, String(targetPlayerId), "reward_center", () => defaultRewardCenter(_now()));
  const arr = Array.isArray(rows) ? rows : [];
  arr.unshift({
    Id: nextNumericEntityId("88"),
    Title: title,
    Content: content,
    SendTime: _now(),
    ResourceList: resourceList,
  });
  mp.saveSharedState(conn, String(targetPlayerId), "reward_center", arr);
}

function _normalize_shared_auction(conn, sid, shared) {
  const now = _now();
  let dirty = false;
  if (!shared || typeof shared !== "object") {
    return { AuctionEndTime: now + 3600, RoundId: 1, items: _make_auction_items(sid, now) };
  }
  const hasValidCatalogItems = Array.isArray(shared.items) && shared.items.length > 0 && shared.items.every((it) => integer(it.AuctionGoodsID, 0) > 0);
  if (!hasValidCatalogItems) {
    const existingItems = Array.isArray(shared.items) ? shared.items : [];
    for (const it of existingItems) {
      if (it && it.BidderId && !mp.isBotPlayerId(it.BidderId)) {
        const refundList = [];
        const goodsNum = integer(it.BidGoodsNum, 0);
        if (goodsNum > 0) {
          refundList.push({ ResourceTypeSub: 1605, ModelId: 16050078, Count: goodsNum, Num: goodsNum });
        }
        const diamondNum = integer(it.BidDiamondNum, 0);
        if (diamondNum > 0) {
          refundList.push({ ResourceTypeSub: 1111, ModelId: 0, Count: diamondNum, Num: diamondNum });
        }
        if (refundList.length > 0) {
          _deliver_reward_center_mail(
            conn,
            it.BidderId,
            "Hoàn Trả Đấu Giá Công Hội",
            "Phiên đấu giá được làm mới, chi phí đấu giá đã được hoàn trả!",
            refundList
          );
        }
      }
    }
    shared.items = _make_auction_items(sid, now);
    shared.AuctionEndTime = now + 3600;
    shared.RoundId = integer(shared.RoundId, 0) + 1;
    dirty = true;
  }
  const endTs = integer(shared.AuctionEndTime, 0);
  if (endTs > 0 && now >= endTs) {
    // Settle expired round winners to RewardCenter and rotate a new round
    if (!shared.WinCooldown || typeof shared.WinCooldown !== "object" || Array.isArray(shared.WinCooldown)) {
      shared.WinCooldown = {};
    }
    for (const it of shared.items) {
      if (it.BidderId && !mp.isBotPlayerId(it.BidderId)) {
        _deliver_reward_center_mail(
          conn,
          it.BidderId,
          "Thắng Đấu Giá Công Hội",
          `Chúc mừng bạn đã thắng đấu giá vật phẩm #${it.AuctionGoodsID} với giá ${integer(it.CurrPrice, 0)}!`,
          [{ ResourceTypeSub: integer(it.ResourceTypeSub, 1605), ModelId: integer(it.GoodsModelId, 16050001), Count: Math.max(1, integer(it.Num, 1)), Num: Math.max(1, integer(it.Num, 1)) }],
        );
        shared.WinCooldown[String(it.BidderId)] = endTs + 3600;
      }
    }
    shared.items = _make_auction_items(sid, now);
    shared.AuctionEndTime = now + 3600;
    shared.RoundId = integer(shared.RoundId, 1) + 1;
    dirty = true;
  } else if (endTs <= 0) {
    shared.AuctionEndTime = now + 3600;
    dirty = true;
  }
  if (shared.WinCooldown && typeof shared.WinCooldown === "object" && !Array.isArray(shared.WinCooldown)) {
    for (const [k, v] of Object.entries(shared.WinCooldown)) {
      if (integer(v, 0) <= now) {
        delete shared.WinCooldown[k];
        dirty = true;
      }
    }
  }
  for (const it of shared.items) {
    if (!Array.isArray(it.AuctionUseResouce) || it.AuctionUseResouce.length === 0) {
      it.AuctionUseResouce = [{ ResourcetypeSub: 1605, ModelId: 16050078, Count: integer(it.CurrPrice, 200) }];
      dirty = true;
    }
    it.PlayerName = String(it.PlayerName ?? it.BidderName ?? "");
    it.PlayerId = String(it.PlayerId ?? it.BidderId ?? "");
    it.EndTime = shared.AuctionEndTime;
  }
  if (dirty) mp.saveSharedAuction(conn, sid, shared);
  return shared;
}

export function _default_auction_state() {
  const now = _now();
  return {
    in_auction: false,
    AuctionEndTime: now + 3600,
    items: _make_auction_items(1, now),
  };
}

export function _handle_auction(conn, player_id, method, args, ctx) {
  const sid = mp.getPlayerServerId(conn, player_id);
  const shared = _normalize_shared_auction(
    conn,
    sid,
    mp.loadSharedAuction(conn, sid, () => {
      const now = _now();
      return { AuctionEndTime: now + 3600, RoundId: 1, items: _make_auction_items(sid, now) };
    }),
  );
  const state = load_feature_state(conn, player_id, "guild_auction", () => ({ in_auction: false }));
  if (method === "getauctioninfo") {
    return ok({
      AuctionEndTime: shared.AuctionEndTime,
      AuctionInfo: shared.items,
      AuctionList: shared.items,
      IsOpen: 1,
      EndTime: shared.AuctionEndTime,
    });
  }
  if (method === "getinauction") {
    state.in_auction = true;
    save_feature_state(conn, player_id, "guild_auction", state);
    return ok({
      AuctionEndTime: shared.AuctionEndTime,
      AuctionInfo: shared.items,
      AuctionList: shared.items,
      IsInAuction: 1,
    });
  }
  if (method === "auction") {
    const target_id = _str_arg(args, 0, "");
    const item = target_id
      ? shared.items.find(
          (it) =>
            pythonString(it.AuctionGoodsID) === target_id ||
            pythonString(it.Id) === target_id ||
            pythonString(it.AuctionId) === target_id,
        )
      : null;
    if (!item) return err("Vật phẩm đấu giá không tồn tại");
    if (item.BidderId && String(item.BidderId) === String(player_id)) {
      return err("Bạn đang là người trả giá cao nhất cho vật phẩm này");
    }
    if (shared.items.some((it) => it !== item && it.BidderId && String(it.BidderId) === String(player_id))) {
      return err("Mỗi phiên bạn chỉ được đấu giá 1 vật phẩm. Bạn đang giữ giá cao nhất ở một vật phẩm khác.");
    }
    {
      const now = _now();
      const until = integer(shared.WinCooldown?.[String(player_id)], 0);
      if (until > now) {
        return err(`Bạn vừa thắng đấu giá phiên trước. Vui lòng đợi ${Math.ceil((until - now)/60)} phút nữa để đấu giá tiếp.`);
      }
    }

    const player = _get_player_snapshot(conn, player_id);
    const curPrice = integer(item.CurrPrice, 0);
    const stepPrice = Math.max(10, integer(item.StepPrice, 20));
    let goodsNum = 0;
    let diamondNum = 0;
    let newPrice = 0;
    if (args.length >= 3) {
      goodsNum = Math.max(0, _int_arg(args, 1, 0));
      diamondNum = Math.max(0, _int_arg(args, 2, 0));
      newPrice = goodsNum + diamondNum;
      if (newPrice < curPrice + stepPrice) {
        return err(`Giá đấu mới phải cao hơn giá hiện tại tối thiểu ${stepPrice}`);
      }
    } else {
      const bid_price = _int_arg(args, 1, 0);
      newPrice = bid_price >= curPrice + stepPrice ? bid_price : curPrice + stepPrice;
      diamondNum = newPrice;
    }

    const avatarOut = {};
    if (!temp_unlimited_config.is_unlimited()) {
      if (goodsNum > 0) {
        const gRow = conn.execute(
          "SELECT num FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
          [player_id, 16050078],
        ).fetchone();
        const ownGoods = integer(gRow?.num ?? gRow?.[0], 0);
        if (ownGoods < goodsNum) return err("Không đủ Linh Dịch đấu giá");
      }
      if (diamondNum > 0) {
        const [okSpend, spentAv] = spend_currency(conn, player_id, "diamond", diamondNum);
        if (!okSpend) return err("Không đủ Kim Cương để đấu giá");
        mergeAvatarDiff(avatarOut, spentAv);
      }
      if (goodsNum > 0 && typeof ctx?.upsert_player_goods === "function") {
        const gArr = ctx.upsert_player_goods(conn, player_id, "props", 16050078, -goodsNum);
        if (Array.isArray(gArr) && gArr.length) avatarOut.GoodsInfo = { "16050078": gArr };
      }
    } else if (diamondNum > 0) {
      const [, spentAv] = spend_currency(conn, player_id, "diamond", diamondNum);
      mergeAvatarDiff(avatarOut, spentAv);
    }

    // Refund previous real bidder via RewardCenter when outbid
    if (item.BidderId && String(item.BidderId) !== String(player_id) && !mp.isBotPlayerId(item.BidderId)) {
      const refundList = [];
      if (integer(item.BidGoodsNum, 0) > 0) {
        refundList.push({ ResourceTypeSub: 1605, ModelId: 16050078, Count: integer(item.BidGoodsNum, 0), Num: integer(item.BidGoodsNum, 0) });
      }
      if (integer(item.BidDiamondNum, 0) > 0) {
        refundList.push({ ResourceTypeSub: 1111, ModelId: 0, Count: integer(item.BidDiamondNum, 0), Num: integer(item.BidDiamondNum, 0) });
      }
      if (refundList.length > 0) {
        _deliver_reward_center_mail(
          conn,
          item.BidderId,
          "Hoàn Trả Đấu Giá Công Hội",
          `Bạn đã bị ${player.Name} vượt giá vật phẩm #${item.AuctionGoodsID}. Toàn bộ chi phí đấu giá đã được hoàn trả!`,
          refundList,
        );
      }
    }

    const useRes = [];
    if (goodsNum > 0) useRes.push({ ResourcetypeSub: 1605, ModelId: 16050078, Count: goodsNum });
    if (diamondNum > 0) useRes.push({ ResourcetypeSub: 1111, ModelId: 0, Count: diamondNum });
    if (useRes.length === 0) useRes.push({ ResourcetypeSub: 1111, ModelId: 0, Count: newPrice });

    item.CurrPrice = newPrice;
    item.BidderId = String(player_id);
    item.BidderName = player.Name;
    item.PlayerId = String(player_id);
    item.PlayerName = player.Name;
    item.BidGoodsNum = goodsNum;
    item.BidDiamondNum = diamondNum;
    item.AuctionUseResouce = useRes;
    mp.saveSharedAuction(conn, sid, shared);

    // GuildAuctionLayer:reloadData expects Value.AuctionInfo to be the updated single item object
    return ok({
      AuctionInfo: item,
      AuctionItem: item,
      AuctionList: shared.items,
      AuctionEndTime: shared.AuctionEndTime,
    }, avatarOut);
  }
  if (method === "exitauction") {
    state.in_auction = false;
    save_feature_state(conn, player_id, "guild_auction", state);
    return ok({ IsInAuction: 0 });
  }
  return null;
}

export function _handle_friend_search(conn, player_id, args) {
  const query = _str_arg(args, 0, "").trim().toLowerCase();
  const realPlayers = mp.listRealPlayers(conn, { serverId: null, excludePlayerId: player_id, limit: 30 });
  const candidates = [...realPlayers, ...rank_fixtures()];
  const seen = new Set([String(player_id)]);
  const matched = [];
  for (const player of candidates) {
    const pid = pythonString(get(player, "PlayerId", ""));
    if (!pid || seen.has(pid)) continue;
    const pname = pythonString(get(player, "Name", "")).toLowerCase();
    if (!query || pname.includes(query) || pid.toLowerCase().includes(query)) {
      seen.add(pid);
      matched.push(player);
      if (matched.length >= 15) break;
    }
  }
  return ok(matched);
}

export function _default_friend_sta_state() {
  return { sent_ids: [], received_ids: [] };
}

export function _handle_friend_message(conn, player_id, method, args, ctx) {
  const state = load_feature_state(conn, player_id, "friend_sta", _default_friend_sta_state);
  const target = _arg(args, 0, "");
  const target_ids = Array.isArray(target) ? [...target] : truthy(target) ? [pythonString(target)] : [];
  const day = Math.floor((nowTs() + 25200) / 86400);

  if (method === "sendfriendsta") {
    const sent_ids = state.sent_day === day ? state.sent_ids : [];
    const seen = new Set(sent_ids.map(String));
    for (const tid of target_ids) {
      const id = String(tid);
      if (id === String(player_id)) return err("Không thể gửi thể lực cho chính mình!");
      if (seen.has(id)) return err("Đã gửi thể lực cho người chơi này hôm nay!");
      seen.add(id);
    }
    if (target_ids.length === 0) return err("Chưa chọn người nhận thể lực!");
    for (const tid of target_ids) mp.deliverFriendSta(conn, player_id, tid, 5);
    state.sent_day = day;
    state.sent_ids = [...sent_ids, ...target_ids];
    save_feature_state(conn, player_id, "friend_sta", state);
    return ok({ SendIds: target_ids, SentList: state.sent_ids });
  }
  if (method === "receivefriendsta") {
    const inbox = mp.loadFriendInbox(conn, player_id);
    const received_today = state.receive_day === day ? state.received_today : 0;
    const requested = new Map(target_ids.map((id) => [String(id), id]));
    const pending = inbox.staGifts.filter((g) =>
      Number(g.IsGet ?? 0) === 0 &&
      (requested.size === 0 || requested.has(String(g.PlayerId)) || requested.has(String(g.Id))),
    ).slice(0, Math.max(0, 10 - received_today));
    if (pending.length === 0) return err("Không có thể lực để nhận hoặc đã đạt giới hạn hôm nay!");
    const receive_ids = [];
    for (const g of pending) {
      const tid = requested.get(String(g.Id)) ?? requested.get(String(g.PlayerId)) ?? g.Id ?? g.PlayerId;
      g.IsGet = 1;
      receive_ids.push(tid);
      if (!state.received_ids.includes(tid)) state.received_ids.push(tid);
    }
    state.receive_day = day;
    state.received_today = received_today + pending.length;
    mp.saveFriendInbox(conn, player_id, inbox);
    save_feature_state(conn, player_id, "friend_sta", state);
    const avatar = _safe_grant(
      conn, player_id, [{ PlayerAttr: [{ ResourceTypeSub: 1103, Num: 5 * pending.length }] }], ctx,
    );
    return ok({
      ReceiveIds: [...new Set(receive_ids)],
      ReceivedList: state.received_ids,
      STA: 5 * pending.length,
    }, avatar);
  }
  return null;
}

export function _default_gddh_shop_state() {
  return { purchased: {}, purchased_daily: {}, purchased_season: {}, daily_day: 0 };
}

export function _handle_gddh_shop(conn, player_id, method, args, ctx) {
  if (method !== "wrestleraceshopbuy") return null;

  const state = load_feature_state(conn, player_id, "gddh_shop", _default_gddh_shop_state);
  if (!state.purchased || typeof state.purchased !== "object") state.purchased = {};
  if (!state.purchased_daily || typeof state.purchased_daily !== "object") state.purchased_daily = {};
  if (!state.purchased_season || typeof state.purchased_season !== "object") state.purchased_season = {};
  const todayKey = Math.floor((_now() + 7 * 3600) / 86400);
  if (integer(state.daily_day, 0) !== todayKey) {
    state.daily_day = todayKey;
    state.purchased_daily = {};
  }

  const shop_id = _int_arg(args, 0, 0);
  const count = Math.max(1, Math.min(99, _int_arg(args, 1, 1)));
  const catalog = new Map(rpc_pvp_social._GDDH_SHOP_CATALOG.map((entry) => [entry[0], entry]));
  const entry = catalog.get(shop_id);
  if (!entry) {
    return err("Vật phẩm cửa hàng Võ Đấu không tồn tại");
  }
  const [, type_id, model_id, item_num, cost, per_max, season_max, total_max, need_lv] = entry;

  const snap = _get_player_snapshot(conn, player_id);
  const playerLv = integer(snap?.Lv, 1);
  if (need_lv > 0 && playerLv < need_lv) {
    return err(`Cần đạt cấp ${need_lv} để đổi vật phẩm này`);
  }

  const key = String(shop_id);
  const boughtDaily = integer(get(state.purchased_daily, key, 0));
  const boughtSeason = integer(get(state.purchased_season, key, get(state.purchased, key, 0)));
  const boughtTotal = integer(get(state.purchased, key, 0));
  const gddh_state = load_feature_state(conn, player_id, "gddh", () => ({}));
  if (!temp_unlimited_config.is_unlimited()) {
    const cfg = loadCfg("GddhShopModel.json");
    const row = Object.values(cfg.items || {}).find((row) => Number(row.ID) === shop_id);
    const needRank = Number(row?.needRank || 0);
    const histRank = Number(gddh_state.HistortRank ?? gddh_state.Rank ?? 7);
    if (needRank > 0 && histRank > needRank) {
      return err(`Cần đạt hạng ${needRank} trở lên để đổi vật phẩm này`);
    }
    if (per_max > 0 && boughtDaily + count > per_max) {
      return err("Đã đạt giới hạn đổi hôm nay");
    }
    if (season_max > 0 && boughtSeason + count > season_max) {
      return err("Đã đạt giới hạn đổi mùa này");
    }
    if (total_max > 0 && boughtTotal + count > total_max) {
      return err("Đã đạt giới hạn đổi tối đa");
    }
  }

  let cur_coin = integer(gddh_state.GDDHCoin || 0);
  const total_cost = cost * count;
  if (temp_unlimited_config.is_unlimited()) {
    cur_coin = Math.max(cur_coin, 999_999);
  } else {
    if (cur_coin < total_cost) return err("Không đủ điểm Võ Đấu");
    cur_coin -= total_cost;
  }
  gddh_state.GDDHCoin = cur_coin;
  if (!temp_unlimited_config.is_unlimited() && total_cost > 0) {
    ledgerRecord(conn, player_id, "wallet:GDDHCoin", -total_cost, cur_coin);
  }
  save_feature_state(conn, player_id, "gddh", gddh_state);

  state.purchased_daily[key] = boughtDaily + count;
  state.purchased_season[key] = boughtSeason + count;
  state.purchased[key] = boughtTotal + count;
  save_feature_state(conn, player_id, "gddh_shop", state);

  const grant_qty = item_num * count;
  let reward;
  if (type_id === 1111) {
    reward = [{ PlayerAttr: [{ ResourceTypeSub: type_id, ModelId: model_id, Num: grant_qty }] }];
  } else if (type_id >= 1300 && type_id < 1400) {
    reward = [{ Equip: [{ ResourceTypeSub: type_id, ModelId: model_id, Num: grant_qty }] }];
  } else {
    reward = [{ Goods: [{ ResourceTypeSub: type_id, GoodsModelId: model_id, Num: grant_qty }] }];
  }
  const avatar = _safe_grant(conn, player_id, reward, ctx);
  avatar.GDDHCoin = cur_coin;
  return ok({
    ShopId: shop_id,
    GoodsModelId: model_id,
    BuyNum: state.purchased_daily[key],
    BuySeasonNum: state.purchased_season[key],
    TotalBuyNum: state.purchased[key],
  }, avatar);
}

const GUILD_BUILDING_IDS = [34004000, 34005000, 34006000, 34007000, 34008000];

const GUILD_BUILDING_TOTAL_EXP = {
  34004000: [0, 7000, 18000, 33000, 71000, 119000, 177000, 247000, 329000, 423000, 529000, 667000, 841200, 1058700, 1324300, 1642800, 2019000, 2461800, 2964900, 3523700, 4126500, 4788000, 5535600, 6375600, 7380100, 8703100, 10101100, 11577100, 13131100, 14766100],
  34005000: [0, 5000, 13000, 24000, 38000, 56000, 78000, 104000, 134000, 169000, 209000, 254000, 304000, 360000, 422000, 490000, 565000, 646000, 734000, 829000, 932000, 1042000, 1175000, 1333000, 1548000, 1879000, 2228000, 2597000, 2985000, 3394000],
  34006000: [0, 3000, 7000, 13000, 20000, 29000, 40000, 53000, 68000, 86000, 106000, 129000, 154000, 182000, 213000, 247000, 284000, 325000, 369000, 417000, 468000, 523000, 590000, 669000, 777000, 942000, 1117000, 1301000, 1495000, 1699000],
  34007000: [0, 3000, 7000, 13000, 20000, 29000, 40000, 53000, 68000, 86000, 106000, 129000, 154000, 182000, 213000, 247000, 284000, 325000, 369000, 417000, 468000, 523000, 590000, 669000, 777000, 942000, 1117000, 1301000, 1495000, 1699000],
  34008000: [0, 5000, 13000, 24000, 38000, 56000, 78000, 104000, 134000, 169000, 209000, 254000, 304000, 360000, 422000, 490000, 565000, 646000, 734000, 829000, 932000, 1042000, 1175000, 1333000, 1548000, 1879000, 2228000, 2597000, 2985000, 3394000],
};

// Exact GuildShopModel.lua catalog (22 items)
const GUILD_SHOP_CATALOG = [
  [1, 1605, 16050001, 10, 200, 20, 0, 1, 1],
  [2, 1605, 16050016, 1, 300, 1, 0, 2, 2],
  [3, 1501, 15010005, 1, 600, 20, 0, 4, 5],
  [4, 1501, 15010013, 1, 600, 20, 0, 4, 6],
  [5, 1501, 15010021, 1, 600, 20, 0, 4, 7],
  [6, 1501, 15010036, 1, 600, 20, 0, 5, 8],
  [7, 1501, 15010020, 1, 600, 20, 0, 5, 9],
  [8, 1501, 15010015, 1, 600, 20, 0, 5, 10],
  [9, 1302, 13020507, 1, 6000, 0, 1, 6, 11],
  [10, 1602, 16020011, 1, 6000, 1, 0, 7, 12],
  [11, 1602, 16020012, 1, 6000, 1, 0, 7, 13],
  [12, 1605, 16050066, 1, 10000, 0, 3, 9, 14],
  [13, 1501, 15010001, 1, 3000, 10, 0, 10, 15],
  [14, 1501, 15010010, 1, 3000, 10, 0, 10, 16],
  [15, 1501, 15010017, 1, 3000, 10, 0, 10, 17],
  [16, 1605, 16050020, 1, 10000, 0, 3, 12, 18],
  [17, 1606, 16060003, 1, 30000, 0, 1, 16, 19],
  [18, 1606, 16060004, 1, 30000, 0, 1, 18, 20],
  [19, 1301, 13010608, 1, 50000, 0, 1, 20, 21],
  [20, 1605, 16050067, 1, 50000, 0, 3, 22, 22],
  [21, 1605, 16050068, 1, 100000, 0, 1, 28, 23],
  [22, 1301, 13010705, 1, 200000, 0, 1, 30, 24],
];

const GUILD_ANGEL_STEP_EXP = [
  0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000,
  5000, 6200, 7600, 9200, 11000, 13000, 15500, 18500, 22000, 26000,
];

export function _post_to_post_id(post) {
  const n = integer(post, 4);
  if (n >= 34001001 && n <= 34001004) return n;
  if (n === 1) return 34001001;
  if (n === 2) return 34001002;
  if (n === 3) return 34001003;
  return 34001004;
}

export function _post_id_to_rank(postId) {
  const pid = _post_to_post_id(postId);
  return pid - 34001000; // 1=Leader, 2=Vice, 3=Elite, 4=Member
}

export function _ensure_guild_structure(guild) {
  if (!guild || typeof guild !== "object") return guild;
  const baseLv = Math.max(1, integer(guild.Lv, 1));
  if (!guild.Buildings || typeof guild.Buildings !== "object") {
    guild.Buildings = {
      34004000: baseLv,
      34005000: Math.min(baseLv, Math.max(1, baseLv)),
      34006000: 1,
      34007000: Math.max(1, baseLv),
      34008000: 1,
    };
  }
  for (const bid of GUILD_BUILDING_IDS) {
    if (!guild.Buildings[bid] && !guild.Buildings[String(bid)]) {
      guild.Buildings[bid] = bid === 34004000 ? baseLv : 1;
    } else {
      guild.Buildings[bid] = Math.max(1, integer(guild.Buildings[bid] ?? guild.Buildings[String(bid)], 1));
    }
  }
  guild.Lv = Math.max(1, integer(guild.Buildings[34004000], baseLv));
  guild.MaxMemberCount = Math.max(20, 19 + guild.Lv);
  const fundVal = integer(guild.GuildFund ?? guild.Fund ?? guild.GuildFundTotal, 1000);
  guild.Fund = fundVal;
  guild.GuildFund = fundVal;
  guild.GuildFundTotal = Math.max(fundVal, integer(guild.GuildFundTotal, fundVal));
  guild.GuildFundWeek = integer(guild.GuildFundWeek, Math.min(fundVal, 1000));
  if (!Array.isArray(guild.Members)) guild.Members = [];
  if (!Array.isArray(guild.ApplyList)) guild.ApplyList = [];
  if (!Array.isArray(guild.BuildLog)) guild.BuildLog = [];
  if (!Array.isArray(guild.Shares)) guild.Shares = [];
  const today = vnDay(_now());
  if (integer(guild.BuildDay, -1) !== today) {
    guild.BuildDay = today;
    guild.BuildNum = 0;
    guild.GuildBuildCount = 0;
  } else {
    guild.BuildNum = Math.max(0, integer(guild.BuildNum, 0));
    guild.GuildBuildCount = Math.max(0, integer(guild.GuildBuildCount, 0));
  }
  for (let i = 0; i < guild.BuildLog.length; i++) {
    const log = guild.BuildLog[i];
    if (log && typeof log === "object") {
      if (!log.Id) log.Id = integer(log.CreateTime, i + 1) * 100 + (guild.BuildLog.length - i);
      const bt = integer(log.BuildType, 34004001);
      if (bt >= 1 && bt <= 3) log.BuildType = 34004000 + bt;
      else if (bt < 34004001 || bt > 34004003) log.BuildType = 34004001;
    }
  }
  if (!guild.Angel || typeof guild.Angel !== "object") {
    guild.Angel = { Lv: Math.max(1, integer(guild.Buildings[34007000], 1)), Step: 0, StepExp: 0, Exp: 0 };
  }
  guild.Angel.Lv = Math.max(1, integer(guild.Buildings[34007000], guild.Angel.Lv || 1));
  guild.Angel.Step = Math.max(0, integer(guild.Angel.Step, 0));
  guild.Angel.StepExp = Math.max(0, integer(guild.Angel.StepExp ?? guild.Angel.Exp, 0));
  guild.Angel.Exp = guild.Angel.StepExp;
  for (const m of guild.Members) {
    if (!m || typeof m !== "object") continue;
    const isLeader = String(m.PlayerId || m.Id) === String(guild.LeaderId);
    const pid = _post_to_post_id(isLeader ? 1 : (m.PostId ?? m.Post ?? 4));
    m.PostId = pid;
    m.Post = _post_id_to_rank(pid);
    m.Id = String(m.PlayerId || m.Id || "");
    m.PlayerId = m.Id;
    m.FundTotal = integer(m.FundTotal ?? m.Contribution, 0);
    m.Contribution = m.FundTotal;
  }
  return guild;
}

export function _build_guild_build_info(guild) {
  _ensure_guild_structure(guild);
  return GUILD_BUILDING_IDS.map((bid) => ({
    BuildingId: bid,
    Lv: Math.max(1, integer(guild.Buildings[bid], 1)),
  }));
}

export function _get_player_contribution(conn, player_id) {
  const st = load_feature_state(conn, player_id, "guild_state", _default_guild_state);
  const raw = integer(st.Contribution, 0);
  return temp_unlimited_config.is_unlimited() ? Math.max(raw, temp_unlimited_config.UNLIMITED_CURRENCY) : raw;
}

export function _adjust_player_contribution(conn, player_id, delta, guild = null) {
  const st = load_feature_state(conn, player_id, "guild_state", _default_guild_state);
  const cur = integer(st.Contribution, 0);
  if (delta < 0 && !temp_unlimited_config.is_unlimited() && cur < Math.abs(delta)) {
    return [false, cur];
  }
  const next = temp_unlimited_config.is_unlimited() && delta < 0
    ? Math.max(cur, temp_unlimited_config.UNLIMITED_CURRENCY)
    : Math.max(0, cur + delta);
  st.Contribution = next;
  save_feature_state(conn, player_id, "guild_state", st);
  if (guild && Array.isArray(guild.Members)) {
    const m = guild.Members.find((x) => String(x.PlayerId || x.Id) === String(player_id));
    if (m && delta > 0) {
      m.Contribution = integer(m.Contribution, 0) + delta;
      m.FundTotal = m.Contribution;
    }
  }
  return [true, next];
}

function _build_guild_members_view(conn, guild, viewer_id) {
  _ensure_guild_structure(guild);
  const now = _now();
  const inbox = mp.loadFriendInbox(conn, viewer_id);
  const friendSet = new Set((inbox.friendIds || []).map(String));
  const guildNameMap = new Map();
  for (const m of guild.Members) {
    const mpid = String(m?.PlayerId || m?.Id || "");
    if (mpid) guildNameMap.set(mpid, String(guild.Name || ""));
  }
  const cardsMap = mp.getSocialPlayerCardsBatch(
    conn,
    guild.Members.map((m) => m?.PlayerId || m?.Id),
    guildNameMap,
  );
  return guild.Members.map((m) => {
    const pid = String(m.PlayerId || m.Id || "");
    const live = cardsMap.get(pid);
    const lastLogin = live ? integer(live.LastLoginTime, now) : integer(m.JoinTime, now);
    const isOnline = live ? Boolean(live.IsOnline) : String(pid) === String(viewer_id);
    const outTime = isOnline ? 0 : Math.max(0, now - lastLogin);
    const postId = _post_to_post_id(String(pid) === String(guild.LeaderId) ? 1 : (m.PostId ?? m.Post ?? 4));
    return {
      Id: pid,
      PlayerId: pid,
      Name: live ? live.Name : String(m.Name || "Thành viên"),
      Lv: live ? live.Lv : integer(m.Lv, 1),
      Vip: live ? integer(live.Vip, 0) : integer(m.Vip, 0),
      FAP: live ? live.FAP : integer(m.FAP, 1000),
      HeadImageId: live ? live.HeadImageId : integer(m.HeadImageId, 12010004),
      FashionModelId: live ? live.FashionModelId : integer(m.FashionModelId, 0),
      PostId: postId,
      Post: _post_id_to_rank(postId),
      FundTotal: integer(m.FundTotal ?? m.Contribution, 0),
      Contribution: integer(m.FundTotal ?? m.Contribution, 0),
      IsActive: isOnline,
      OutTime: outTime,
      IsFriend: friendSet.has(pid) ? 1 : 0,
      IsCanCombat: true,
    };
  }).sort((a, b) => a.PostId - b.PostId || b.FAP - a.FAP);
}

function _build_guild_shop_map(conn, player_id) {
  const today = vnDay(_now());
  const shopState = load_feature_state(conn, player_id, "guild_shop", () => ({
    day: today,
    daily: {},
    total: {},
  }));
  if (integer(shopState.day, -1) !== today) {
    shopState.day = today;
    shopState.daily = {};
    save_feature_state(conn, player_id, "guild_shop", shopState);
  }
  const map = {};
  for (const [id, typeId, modelId, num, needCoin, perMax, totalMax, needLv, order] of GUILD_SHOP_CATALOG) {
    const k = String(id);
    const dailyBought = integer(shopState.daily?.[k], 0);
    const totalBought = integer(shopState.total?.[k], 0);
    const buyNum = totalMax > 0 ? totalBought : dailyBought;
    map[k] = {
      Id: id,
      TypeId: typeId,
      ModelId: modelId,
      Num: num,
      NeedCoin: needCoin,
      PerMaxNum: perMax,
      TotalMaxNum: totalMax,
      DailyBuyNum: dailyBought,
      TotalBuyNum: totalBought,
      BuyNum: buyNum,
      NeedBuildingLv: needLv,
      Order: order,
    };
  }
  return { shopState, map };
}

function _clear_player_guild_membership(conn, targetId) {
  try {
    const st = load_feature_state(conn, targetId, "guild_state", _default_guild_state);
    st.joined = false;
    st.guild = null;
    st.ShareId = "";
    st.ShareTime = 0;
    save_feature_state(conn, targetId, "guild_state", st);
  } catch (err) {
    console.error("[GuildState] Không lưu được trạng thái công hội:", err);
  }
  try {
    const socialSt = load_feature_state(conn, targetId, "guild", () => ({
      JoinedGuildId: null,
      AppliedIds: [],
      ClaimedRewards: [],
    }));
    socialSt.JoinedGuildId = null;
    save_feature_state(conn, targetId, "guild", socialSt);
  } catch (err) {
    console.error("[GuildState] Không lưu được trạng thái công hội:", err);
  }
}

function refreshGuildShares(conn, shares) {
  if (!Array.isArray(shares) || shares.length === 0) return false;
  const ownerIds = [...new Set(
    shares
      .map((s) => (s && s.PlayerId != null ? String(s.PlayerId) : ""))
      .filter(Boolean),
  )];
  if (ownerIds.length === 0) return false;

  const CHUNK_SIZE = 200;
  const slotsByPlayer = new Map();
  const matches = [];
  const heroesById = new Map();

  try {
    for (let i = 0; i < ownerIds.length; i += CHUNK_SIZE) {
      const chunk = ownerIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const rows = conn.execute(
        `SELECT player_id, slot_id, hero_id, hero_model_id, fap, fsp, ap, def, hp FROM player_slots WHERE player_id IN (${placeholders})`,
        chunk,
      ).fetchall();
      for (const row of (rows || [])) {
        const pid = row?.player_id != null ? String(row.player_id) : "";
        if (!pid) continue;
        let list = slotsByPlayer.get(pid);
        if (!list) {
          list = [];
          slotsByPlayer.set(pid, list);
        }
        list.push(row);
      }
    }

    const heroIdSet = new Set();
    for (const entry of shares) {
      if (!entry || typeof entry !== "object") continue;
      const ownerId = entry.PlayerId != null ? String(entry.PlayerId) : "";
      if (!ownerId) continue;
      const slots = slotsByPlayer.get(ownerId);
      if (!slots || slots.length === 0) continue;

      const entryHeroId = entry.HeroId != null ? String(entry.HeroId) : "";
      const entryModelId = integer(entry.HeroModelId, 0);
      let slot = null;
      if (entryHeroId) {
        slot = slots.find(
          (s) => s.hero_id != null && String(s.hero_id) === entryHeroId && integer(s.hero_model_id, 0) > 0,
        ) || null;
      }
      if (!slot && entryModelId > 0) {
        slot = slots.find((s) => integer(s.hero_model_id, 0) === entryModelId) || null;
      }
      if (!slot) continue;

      const matchedHeroId = slot.hero_id ? String(slot.hero_id) : "";
      if (matchedHeroId) heroIdSet.add(matchedHeroId);
      matches.push({ entry, ownerId, slot, matchedHeroId });
    }

    const heroIds = [...heroIdSet];
    for (let i = 0; i < heroIds.length; i += CHUNK_SIZE) {
      const chunk = heroIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(", ");
      const rows = conn.execute(
        `SELECT id, player_id, lv, step FROM player_heroes WHERE id IN (${placeholders})`,
        chunk,
      ).fetchall();
      for (const row of (rows || [])) {
        const hid = row?.id != null ? String(row.id) : "";
        if (hid) heroesById.set(hid, row);
      }
    }
  } catch {
    return false;
  }

  let changed = false;
  for (const { entry, ownerId, slot, matchedHeroId } of matches) {
    const nextModelId = integer(slot.hero_model_id, 0);
    if (nextModelId <= 0) continue;

    if (matchedHeroId && entry.HeroId !== matchedHeroId) {
      entry.HeroId = matchedHeroId;
      changed = true;
    }
    if (entry.HeroModelId !== nextModelId) {
      entry.HeroModelId = nextModelId;
      changed = true;
    }
    const nextSlot = integer(slot.slot_id, 0);
    if (nextSlot > 0 && entry.Slot !== nextSlot) {
      entry.Slot = nextSlot;
      changed = true;
    }
    const slotFap = integer(slot.fap, 0);
    if (slotFap > 0 && entry.FAP !== slotFap) {
      entry.FAP = slotFap;
      changed = true;
    }
    const slotFsp = integer(slot.fsp, 0);
    if (slotFsp > 0 && entry.FSP !== slotFsp) {
      entry.FSP = slotFsp;
      changed = true;
    }
    for (const [key, col] of [["AP", "ap"], ["DEF", "def"], ["HP", "hp"]]) {
      const val = integer(slot[col], 0);
      if (val > 0 && entry[key] !== val) {
        entry[key] = val;
        changed = true;
      }
    }
    const nextHireCost = Math.max(1000, Math.floor(integer(entry.FAP, 0) / 2));
    if (entry.HireCost !== nextHireCost) {
      entry.HireCost = nextHireCost;
      changed = true;
    }
    const hRow = matchedHeroId ? heroesById.get(matchedHeroId) : null;
    if (hRow && String(hRow.player_id ?? "") === ownerId) {
      const nextLv = Math.max(1, integer(hRow.lv, integer(entry.Lv, 1)));
      if (entry.Lv !== nextLv) {
        entry.Lv = nextLv;
        changed = true;
      }
      const nextStep = Math.max(0, integer(hRow.step, integer(entry.Step, 0)));
      if (entry.Step !== nextStep) {
        entry.Step = nextStep;
        changed = true;
      }
    }
  }
  return changed;
}

function guildShareFixture(player) {
  const heroModelId = player?.SlotHeroModelIdList?.[0]?.Id || player?.HeadImageId || 12010004;
  return {
    ShareId: `${player.PlayerId}_fx`,
    PlayerId: player.PlayerId,
    PlayerName: player.Name,
    HeroId: `${player.PlayerId}_h1`,
    HeroModelId: heroModelId,
    Lv: player.Lv,
    Step: 2,
    FAP: player.FAP,
    FSP: player.FAP,
    ShareTime: _now(),
    HireCost: 1000,
  };
}

export function _default_guild_state() {
  const guild = { ...MOCK_GUILD };
  if (!Object.hasOwn(guild, "Notice")) guild.Notice = "Đoàn kết là sức mạnh!";

  return {
    guild,
    joined: true,
    Contribution: 0,
    ShareId: "",
    ShareTime: 0,
    applied_ids: [],
    apply_list: rank_fixtures().slice(3, 5).map((player) => ({
      Id: player.PlayerId,
      PlayerId: player.PlayerId,
      Name: player.Name,
      Lv: player.Lv,
      FAP: player.FAP,
      HeadImageId: player.HeadImageId,
      ApplyTime: _now() - 300,
    })),
    build_log: [{
      PlayerName: MOCK_GUILD.LeaderName,
      BuildType: 1,
      FundAdd: 100,
      CreateTime: _now() - 600,
    }],
    share_heroes: rank_fixtures().slice(0, 3).map(guildShareFixture),
    contribute_count: 0,
    build_count: 0,
  };
}

export function _handle_guild(conn, player_id, method, args, ctx) {
  const sid = mp.getPlayerServerId(conn, player_id);
  const reg = mp.loadGuildRegistry(conn, sid);
  const state = load_feature_state(conn, player_id, "guild_state", _default_guild_state);
  const player = _get_player_snapshot(conn, player_id);
  const pidStr = String(player_id);
  let gid = reg.memberToGuild[pidStr];
  let guild = (gid && reg.guilds[gid]) || null;

  if (method === "createguild") {
    const rawName = _str_arg(args, 0, "").trim();
    if (!rawName || rawName.length < 2 || rawName.length > 24) {
      return err("Tên Công Hội phải dài từ 2 đến 24 ký tự");
    }
    const name = rawName;
    const declaration = _str_arg(args, 1, MOCK_GUILD.Declaration).trim().slice(0, 200) || MOCK_GUILD.Declaration;
    if (gid && reg.guilds[gid]) {
      return err("Bạn đã gia nhập một Công Hội rồi");
    }
    const dupGuild = Object.values(reg.guilds || {}).find(
      (g) => String(g?.Name || "").trim().toLowerCase() === name.toLowerCase(),
    );
    if (dupGuild) {
      return err("Tên Công Hội đã tồn tại trên máy chủ này");
    }
    let createSpendAv = {};
    if (!temp_unlimited_config.is_unlimited()) {
      if (integer(player.Lv, 1) < 18) {
        return err("Cần đạt cấp 18 để thành lập Công Hội");
      }
      if (integer(player.Diamond, 0) < 3000) {
        return err("Không đủ 3000 Kim Cương để thành lập Công Hội");
      }
      if (integer(player.Gold, 0) < 500000) {
        return err("Không đủ 500.000 Vàng để thành lập Công Hội");
      }
      const [okDia, avDia] = spend_currency(conn, player_id, "diamond", 3000);
      if (!okDia) return err("Không đủ 3000 Kim Cương để thành lập Công Hội");
      const [okGold, avGold] = spend_currency(conn, player_id, "gold", 500000);
      if (!okGold) {
        // restore diamond if gold failed
        _safe_grant(conn, player_id, [{ PlayerAttr: [{ ResourceTypeSub: 1111, Num: 3000 }] }], ctx);
        return err("Không đủ 500.000 Vàng để thành lập Công Hội");
      }
      createSpendAv = mergeAvatars(avDia, avGold);
    }
    const newId = nextNumericEntityId("89");
    const now = _now();
    const newGuild = _ensure_guild_structure({
      Id: newId,
      GuildId: newId,
      ServerId: sid,
      Name: name,
      Lv: 1,
      Exp: 0,
      Fund: 1000,
      GuildFund: 1000,
      GuildFundTotal: 1000,
      GuildFundWeek: 1000,
      LeaderId: pidStr,
      LeaderName: player.Name,
      Declaration: declaration,
      Notice: "Đoàn kết là sức mạnh!",
      AutoApply: 1,
      IsAutoApply: 1,
      FAPLimit: 0,
      FapLimit: 0,
      MemberCount: 1,
      MaxMemberCount: 20,
      Members: [{
        Id: pidStr,
        PlayerId: pidStr,
        Name: player.Name,
        Lv: player.Lv,
        FAP: player.FAP,
        HeadImageId: player.HeadImageId,
        Post: 1,
        PostId: 34001001,
        Contribution: 0,
        FundTotal: 0,
        JoinTime: now,
      }],
      ApplyList: [],
      BuildLog: [{
        Id: now * 100 + 1,
        PlayerName: player.Name,
        BuildType: 34004001,
        FundAdd: 200,
        CreateTime: now,
      }],
      BuildDay: vnDay(now),
      BuildNum: 0,
      GuildBuildCount: 0,
      Shares: [],
      Boss: {
        BossModelId: 12015019,
        BossLv: 1,
        BossHp: 500000,
        BossMaxHp: 500000,
        InspireBuffOpenState: 0,
        InspireBuffOpenTime: 0,
        InspireNum: 0,
        DamageByPlayer: {},
      },
    });
    for (const g of Object.values(reg.guilds || {})) {
      if (Array.isArray(g?.ApplyList)) {
        g.ApplyList = g.ApplyList.filter((a) => String(a?.PlayerId || a?.Id) !== pidStr);
      }
    }
    reg.guilds[newId] = newGuild;
    reg.memberToGuild[pidStr] = newId;
    mp.saveGuildRegistry(conn, sid, reg);
    state.joined = true;
    state.guild = null;
    state.applied_ids = [];
    save_feature_state(conn, player_id, "guild_state", state);
    try {
      const socialSt = load_feature_state(conn, player_id, "guild", () => ({
        JoinedGuildId: null,
        AppliedIds: [],
        ClaimedRewards: [],
      }));
      socialSt.JoinedGuildId = newId;
      socialSt.AppliedIds = [];
      save_feature_state(conn, player_id, "guild", socialSt);
    } catch (err) {
      console.error("[GuildState] Không lưu được trạng thái công hội:", err);
    }
    let foundingGoods = null;
    if (!temp_unlimited_config.is_unlimited() && typeof ctx?.upsert_player_goods === "function") {
      try {
        const foundingGiftSt = load_feature_state(conn, player_id, "guild_founding_gift", () => ({ Granted: false }));
        if (!foundingGiftSt.Granted) {
          const gArr = ctx.upsert_player_goods(conn, player_id, "props", 16050018, 20);
          if (Array.isArray(gArr) && gArr.length) foundingGoods = { "16050018": gArr };
          foundingGiftSt.Granted = true;
          save_feature_state(conn, player_id, "guild_founding_gift", foundingGiftSt);
        }
        newGuild.FoundingDonateGranted = true;
        mp.saveGuildRegistry(conn, sid, reg);
      } catch (err) {
        console.error(`[GuildFounding] Không cấp được quà lập công hội cho ${player_id}:`, err);
      }
    }
    return ok(
      {
        GuildInfo: newGuild,
        GuildBuildInfo: _build_guild_build_info(newGuild),
        PlayerGuildInfo: {
          GuildId: newId,
          Post: 1,
          PostId: 34001001,
          FundTotal: 0,
          IfCanShare: 1,
          IfCanBuildTime: 1,
          BuildReward: [],
        },
      },
      mergeAvatars(createSpendAv, foundingGoods ? { GoodsInfo: { ...(createSpendAv?.GoodsInfo ?? {}), ...foundingGoods } } : {}, { GuildId: newId, GuildName: name, IsEnterGuild: 1 }),
    );
  }

  if (method === "guildcancelapply") {
    const guild_id = _str_arg(args, 0, "").trim();
    if (!guild_id) return err("Thiếu mã Công Hội cần hủy");
    const targetG = reg.guilds[guild_id];
    let regDirty = false;
    if (targetG && Array.isArray(targetG.ApplyList)) {
      const beforeLen = targetG.ApplyList.length;
      targetG.ApplyList = targetG.ApplyList.filter((a) => String(a.PlayerId || a.Id) !== pidStr);
      if (targetG.ApplyList.length !== beforeLen) regDirty = true;
    }
    if (regDirty) mp.saveGuildRegistry(conn, sid, reg);
    const oldApp = Array.isArray(state.applied_ids) ? state.applied_ids : [];
    const nextApp = oldApp.filter((id) => String(id) !== guild_id);
    if (nextApp.length !== oldApp.length) {
      state.applied_ids = nextApp;
      save_feature_state(conn, player_id, "guild_state", state);
    }
    try {
      const socialSt = load_feature_state(conn, player_id, "guild", () => ({
        JoinedGuildId: null,
        AppliedIds: [],
        ClaimedRewards: [],
      }));
      const prevIds = Array.isArray(socialSt.AppliedIds) ? socialSt.AppliedIds : [];
      const filteredIds = prevIds.filter((id) => String(id) !== guild_id);
      if (filteredIds.length !== prevIds.length) {
        socialSt.AppliedIds = filteredIds;
        save_feature_state(conn, player_id, "guild", socialSt);
      }
    } catch (err) {
      console.error("[GuildState] Không lưu được trạng thái công hội:", err);
    }
    return ok({ GuildId: guild_id, AppliedIds: state.applied_ids || [] });
  }

  if (!guild) {
    return err("Bạn chưa gia nhập Công Hội");
  }
  _ensure_guild_structure(guild);

  const callerMember = guild.Members.find((m) => String(m.PlayerId || m.Id) === pidStr) || null;
  const callerPostId = callerMember ? _post_to_post_id(callerMember.PostId ?? callerMember.Post) : (String(guild.LeaderId) === pidStr ? 34001001 : 34001004);
  const callerRank = _post_id_to_rank(callerPostId);
  if (
    callerRank === 1 &&
    !guild.FoundingDonateGranted &&
    integer(guild.Lv, 1) <= 2 &&
    !temp_unlimited_config.is_unlimited() &&
    typeof ctx?.upsert_player_goods === "function"
  ) {
    try {
      const foundingGiftSt = load_feature_state(conn, player_id, "guild_founding_gift", () => ({ Granted: false }));
      if (!foundingGiftSt.Granted) {
        ctx.upsert_player_goods(conn, player_id, "props", 16050018, 20);
        foundingGiftSt.Granted = true;
        save_feature_state(conn, player_id, "guild_founding_gift", foundingGiftSt);
      }
      guild.FoundingDonateGranted = true;
      mp.saveGuildRegistry(conn, sid, reg);
    } catch (err) {
      // Tiếp tục xử lý RPC nếu bước cấp quà hoặc lưu thất bại.
      console.error(`[GuildFounding] Không cấp được quà lập công hội cho ${player_id}:`, err);
    }
  }

  if (method === "getguildmembers") {
    return ok({ GuildMembersInfo: _build_guild_members_view(conn, guild, player_id) });
  }

  if (method === "updatename") {
    const newName = _str_arg(args, 0, "").trim();
    if (newName.length < 2 || newName.length > 24) {
      return err("Tên Công Hội phải dài từ 2 đến 24 ký tự");
    }
    if (callerRank !== 1 && String(guild.LeaderId) !== pidStr) {
      return err("Chỉ Hội Trưởng mới có quyền đổi tên Công Hội");
    }
    if (newName === String(guild.Name || "").trim()) {
      return err("Tên Công Hội mới trùng với tên hiện tại");
    }
    const nameKey = newName.toLowerCase();
    if (Object.values(reg.guilds || {}).some((g) =>
      g && String(g.Id) !== String(guild.Id) && String(g.Name || "").trim().toLowerCase() === nameKey,
    )) {
      return err("Tên Công Hội đã tồn tại trên máy chủ này");
    }
    const avatarOut = { GuildName: newName };
    if (!temp_unlimited_config.is_unlimited()) {
      const gRow = conn.execute(
        "SELECT num FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
        [player_id, 16050112],
      ).fetchone();
      const ownCard = integer(gRow?.num ?? gRow?.[0], 0);
      if (ownCard >= 1 && typeof ctx?.upsert_player_goods === "function") {
        const gArr = ctx.upsert_player_goods(conn, player_id, "props", 16050112, -1);
        if (Array.isArray(gArr) && gArr.length) avatarOut.GoodsInfo = { "16050112": gArr };
      } else {
        const [okSp, spAv] = spend_currency(conn, player_id, "diamond", 500);
        if (!okSp) return err("Cần Thẻ Đổi Tên Bang hoặc 500 Kim Cương");
        mergeAvatarDiff(avatarOut, spAv);
      }
    }
    guild.Name = newName;
    mp.saveGuildRegistry(conn, sid, reg);
    avatarOut.__GuildAvatar = { GuildName: newName };
    return ok({ Name: newName, GuildInfo: guild }, avatarOut);
  }

  if (method === "exitguild") {
    if (String(guild.LeaderId) === pidStr && guild.Members.length > 1) {
      return err("Hội Trưởng cần chuyển nhượng chức vụ trước khi rời Công Hội");
    }
    guild.Members = guild.Members.filter((m) => String(m.PlayerId || m.Id) !== pidStr);
    guild.Shares = guild.Shares.filter((s) => String(s.PlayerId) !== pidStr);
    delete reg.memberToGuild[pidStr];
    if (guild.Members.length === 0) {
      delete reg.guilds[gid];
    } else {
      guild.MemberCount = guild.Members.length;
    }
    mp.saveGuildRegistry(conn, sid, reg);
    _clear_player_guild_membership(conn, pidStr);
    return ok(
      { GuildId: EMPTY_ENTITY_ID, IsExit: 1 },
      { GuildId: EMPTY_ENTITY_ID, GuildName: "", IsEnterGuild: 2 },
    );
  }

  if (method === "dismissguild") {
    if (callerRank !== 1 && String(guild.LeaderId) !== pidStr) {
      return err("Chỉ Hội Trưởng mới có quyền giải tán Công Hội");
    }
    if (guild.Lv > 5 && guild.Members.length > 1) {
      return err("Công Hội vượt quá cấp 5 không thể giải tán trực tiếp");
    }
    if (guild.FoundingDonateGranted === true && callerRank === 1 && !temp_unlimited_config.is_unlimited()) {
      try {
        const foundingGiftSt = load_feature_state(conn, player_id, "guild_founding_gift", () => ({ Granted: false }));
        if (!foundingGiftSt.Granted) {
          foundingGiftSt.Granted = true;
          save_feature_state(conn, player_id, "guild_founding_gift", foundingGiftSt);
        }
      } catch (err) {
        console.error("[GuildState] Không lưu được trạng thái công hội:", err);
      }
    }
    const affected = new Set([pidStr]);
    for (const m of guild.Members) {
      if (m?.PlayerId) affected.add(String(m.PlayerId));
    }
    for (const [mpid, mgid] of Object.entries(reg.memberToGuild || {})) {
      if (String(mgid) === String(gid)) {
        affected.add(mpid);
        delete reg.memberToGuild[mpid];
      }
    }
    delete reg.guilds[gid];
    mp.saveGuildRegistry(conn, sid, reg);
    for (const apid of affected) {
      _clear_player_guild_membership(conn, apid);
    }
    return ok(
      { GuildId: EMPTY_ENTITY_ID, Dismissed: 1, RemovedMembers: affected.size },
      { GuildId: EMPTY_ENTITY_ID, GuildName: "", IsEnterGuild: 4 },
    );
  }

  if (method === "kickoutguild") {
    const targetId = _str_arg(args, 0, "").trim();
    if (!targetId) return err("Thiếu mã thành viên cần trục xuất");
    if (targetId === pidStr) return err("Không thể tự trục xuất bản thân");
    const target = guild.Members.find((m) => String(m.PlayerId || m.Id) === targetId);
    if (!target) return err("Không tìm thấy thành viên trong Công Hội");
    const targetRank = _post_id_to_rank(target.PostId ?? target.Post);
    if (callerRank > 2 || callerRank >= targetRank) {
      return err("Không đủ quyền trục xuất thành viên này");
    }
    guild.Members = guild.Members.filter((m) => String(m.PlayerId || m.Id) !== targetId);
    guild.Shares = guild.Shares.filter((s) => String(s.PlayerId) !== targetId);
    guild.MemberCount = Math.max(1, guild.Members.length);
    delete reg.memberToGuild[targetId];
    mp.saveGuildRegistry(conn, sid, reg);
    _clear_player_guild_membership(conn, targetId);
    return ok(
      { KickPlayerId: targetId, GuildInfo: guild, GuildMembersInfo: _build_guild_members_view(conn, guild, player_id) },
      { __GuildAvatar: { MemberCount: guild.MemberCount } },
    );
  }

  if (method === "postassignment") {
    const targetId = _str_arg(args, 0, "").trim();
    if (callerRank !== 1 && String(guild.LeaderId) !== pidStr) {
      return err("Chỉ Hội Trưởng mới có quyền chuyển nhượng chức vụ");
    }
    if (!targetId || targetId === pidStr) {
      return err("Không thể chuyển nhượng cho chính mình");
    }
    const target = guild.Members.find((m) => String(m.PlayerId || m.Id) === targetId);
    if (!target) return err("Không tìm thấy thành viên nhận chức");
    const targetRank = _post_id_to_rank(target.PostId ?? target.Post);
    if (targetRank !== 2 && guild.Members.some((m) => _post_id_to_rank(m.PostId ?? m.Post) === 2)) {
      return err("Chỉ có thể chuyển nhượng cho Hội Phó");
    }
    if (callerMember) {
      callerMember.Post = 4;
      callerMember.PostId = 34001004;
    }
    target.Post = 1;
    target.PostId = 34001001;
    const liveTarget = mp.toSocialPlayerCard(conn, targetId);
    guild.LeaderId = targetId;
    guild.LeaderName = liveTarget ? liveTarget.Name : String(target.Name || "Hội Trưởng");
    mp.saveGuildRegistry(conn, sid, reg);
    return ok(
      { NewLeaderId: targetId, GuildInfo: guild, GuildMembersInfo: _build_guild_members_view(conn, guild, player_id) },
      { __GuildAvatar: { PostId: 34001004 } },
    );
  }

  if (method === "postchange") {
    const targetId = _str_arg(args, 0, "").trim();
    const rawPost = _int_arg(args, 1, 34001004);
    const nextPostId = _post_to_post_id(rawPost);
    const nextRank = _post_id_to_rank(nextPostId);
    if (!targetId || targetId === pidStr) {
      return err("Không thể thay đổi chức vụ của chính mình");
    }
    if (callerRank > 2 || nextRank <= callerRank) {
      return err("Không đủ quyền bổ nhiệm chức vụ này");
    }
    const target = guild.Members.find((m) => String(m.PlayerId || m.Id) === targetId);
    if (!target) return err("Không tìm thấy thành viên");
    const targetRank = _post_id_to_rank(target.PostId ?? target.Post);
    if (callerRank >= targetRank || String(target.PlayerId || target.Id) === String(guild.LeaderId)) {
      return err("Không đủ quyền thay đổi chức vụ thành viên này");
    }
    if (nextRank === 2 && guild.Members.filter((m) => String(m.PlayerId || m.Id) !== targetId && _post_id_to_rank(m.PostId ?? m.Post) === 2).length >= 2) {
      return err("Số lượng Hội Phó đã đạt tối đa");
    }
    target.PostId = nextPostId;
    target.Post = nextRank;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({
      PlayerId: targetId,
      PostId: nextPostId,
      GuildInfo: guild,
      GuildMembersInfo: _build_guild_members_view(conn, guild, player_id),
    });
  }

  if (method === "postalter") {
    const rawPost = _int_arg(args, 0, 34001002);
    const incumbentId = _str_arg(args, 1, "").trim();
    const replacementId = _str_arg(args, 2, "").trim();
    const nextPostId = _post_to_post_id(rawPost);
    const nextRank = _post_id_to_rank(nextPostId);
    if (callerRank > 2 || nextRank <= callerRank) {
      return err("Không đủ quyền thay đổi chức vụ này");
    }
    const oldMem = guild.Members.find((m) => String(m.PlayerId || m.Id) === incumbentId);
    const newMem = guild.Members.find((m) => String(m.PlayerId || m.Id) === replacementId);
    if (!newMem) return err("Không tìm thấy thành viên thay thế");
    if (oldMem) {
      const oldRank = _post_id_to_rank(oldMem.PostId ?? oldMem.Post);
      if (callerRank >= oldRank || String(oldMem.PlayerId || oldMem.Id) === String(guild.LeaderId)) {
        return err("Không đủ quyền bãi nhiệm chức vụ này");
      }
    }
    const newRank = _post_id_to_rank(newMem.PostId ?? newMem.Post);
    if (callerRank >= newRank || String(newMem.PlayerId || newMem.Id) === String(guild.LeaderId)) {
      return err("Không đủ quyền điều chỉnh chức vụ thành viên này");
    }
    if (nextRank === 2 && guild.Members.filter((m) =>
      m !== oldMem && m !== newMem && _post_id_to_rank(m.PostId ?? m.Post) === 2,
    ).length >= 2) {
      return err("Số lượng Hội Phó đã đạt tối đa");
    }
    if (oldMem) {
      oldMem.PostId = 34001004;
      oldMem.Post = 4;
    }
    newMem.PostId = nextPostId;
    newMem.Post = nextRank;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({
      PostId: nextPostId,
      OldPlayerId: incumbentId,
      NewPlayerId: replacementId,
      GuildInfo: guild,
      GuildMembersInfo: _build_guild_members_view(conn, guild, player_id),
    });
  }

  if (method === "guildimpeach") {
    if (String(guild.LeaderId) === pidStr) {
      return err("Bạn đang là Hội Trưởng");
    }
    if (!callerMember) return err("Bạn không phải thành viên Công Hội này");
    const leaderCard = mp.toSocialPlayerCard(conn, guild.LeaderId);
    if (leaderCard) {
      const offlineSecs = Math.max(0, _now() - integer(leaderCard.LastLoginTime, _now()));
      if (leaderCard.IsOnline || offlineSecs < 168 * 3600) {
        return err("Hội Trưởng cần offline đủ 7 ngày mới có thể luận tội");
      }
    }
    let spendAv = {};
    if (!temp_unlimited_config.is_unlimited()) {
      const [okSpend, av] = spend_currency(conn, player_id, "diamond", 100);
      if (!okSpend) return err("Không đủ 100 Kim Cương để luận tội Hội Trưởng");
      spendAv = av;
    }
    const oldLeader = guild.Members.find((m) => String(m.PlayerId || m.Id) === String(guild.LeaderId));
    if (oldLeader) {
      oldLeader.PostId = 34001004;
      oldLeader.Post = 4;
    }
    callerMember.PostId = 34001001;
    callerMember.Post = 1;
    guild.LeaderId = pidStr;
    guild.LeaderName = player.Name;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok(
      { NewLeaderId: pidStr, GuildInfo: guild, GuildMembersInfo: _build_guild_members_view(conn, guild, player_id) },
      { ...spendAv, __GuildAvatar: { PostId: 34001001 } },
    );
  }

  if (method === "guildbuildinglvup") {
    const buildId = _int_arg(args, 0, 34004000);
    if (!GUILD_BUILDING_IDS.includes(buildId)) {
      return err("Công trình Công Hội không hợp lệ");
    }
    if (callerRank > 2) {
      return err("Chỉ Hội Trưởng hoặc Phó Hội Trưởng mới có quyền nâng cấp công trình");
    }
    const curLv = Math.max(1, integer(guild.Buildings[buildId], 1));
    const expArr = GUILD_BUILDING_TOTAL_EXP[buildId] || [];
    const maxLv = Math.max(1, expArr.length);
    if (curLv >= maxLv) {
      return err("Công trình đã đạt cấp tối đa");
    }
    const hallLv = Math.max(1, integer(guild.Buildings[34004000], guild.Lv || 1));
    if (buildId !== 34004000 && hallLv <= curLv) {
      return err(`Cần Sảnh Công Hội đạt cấp ${curLv + 1} trước`);
    }
    const curTotal = integer(expArr[curLv - 1], 0);
    const nextTotal = integer(expArr[curLv], curTotal + curLv * 3000);
    const cost = Math.max(0, nextTotal - curTotal);
    const curFund = integer(guild.GuildFund ?? guild.Fund, 0);
    if (!temp_unlimited_config.is_unlimited() && curFund < cost) {
      return err(`Quỹ Công Hội không đủ (cần ${cost}, hiện có ${curFund})`);
    }
    const nextFund = temp_unlimited_config.is_unlimited() ? Math.max(curFund, 999_999) : Math.max(0, curFund - cost);
    const nextLv = curLv + 1;
    guild.Buildings[buildId] = nextLv;
    guild.Fund = nextFund;
    guild.GuildFund = nextFund;
    if (buildId === 34004000) {
      guild.Lv = nextLv;
      guild.MaxMemberCount = Math.max(20, 19 + nextLv);
    }
    if (buildId === 34007000) {
      guild.Angel.Lv = Math.max(guild.Angel.Lv, nextLv);
    }
    mp.saveGuildRegistry(conn, sid, reg);
    const buildLvMap = {};
    for (const bid of GUILD_BUILDING_IDS) buildLvMap[String(bid)] = guild.Buildings[bid];
    return ok(
      {
        BuildingId: buildId,
        Lv: nextLv,
        GuildFund: nextFund,
        GuildInfo: guild,
        GuildBuildInfo: _build_guild_build_info(guild),
      },
      {
        __GuildAvatar: {
          Fund: nextFund,
          FundTotal: guild.GuildFundTotal,
          BuildLv: buildLvMap,
        },
      },
    );
  }

  if (method === "getguildshopbuylist") {
    const { map } = _build_guild_shop_map(conn, player_id);
    return ok({ GuildShopInfo: map });
  }

  if (method === "guildshopbuy") {
    const shopId = _int_arg(args, 0, 1);
    const count = Math.max(1, Math.min(99, _int_arg(args, 1, 1)));
    const { shopState, map } = _build_guild_shop_map(conn, player_id);
    const entry = map[String(shopId)];
    if (!entry) return err("Vật phẩm cửa hàng Công Hội không tồn tại");
    const shopLv = Math.max(1, integer(guild.Buildings[34005000], 1));
    if (shopLv < entry.NeedBuildingLv) {
      return err(`Cần Cửa Hàng Công Hội cấp ${entry.NeedBuildingLv}`);
    }
    const k = String(shopId);
    const totalBought = integer(shopState.total?.[k], 0);
    const dailyBought = integer(shopState.daily?.[k], 0);
    if (entry.TotalMaxNum > 0 && totalBought + count > entry.TotalMaxNum) {
      return err("Đã đạt giới hạn mua tối đa");
    }
    if (entry.PerMaxNum > 0 && dailyBought + count > entry.PerMaxNum) {
      return err("Hôm nay đã hết lượt mua vật phẩm này");
    }
    const totalCost = integer(entry.NeedCoin, 200) * count;
    const [okContrib, nextContrib] = _adjust_player_contribution(conn, player_id, -totalCost, null);
    if (!okContrib) {
      return err(`Không đủ Điểm Cống Hiến (cần ${totalCost}, hiện có ${nextContrib})`);
    }
    if (entry.TotalMaxNum > 0) {
      shopState.total[k] = totalBought + count;
      entry.TotalBuyNum = shopState.total[k];
      entry.BuyNum = shopState.total[k];
    } else {
      shopState.daily[k] = dailyBought + count;
      entry.DailyBuyNum = shopState.daily[k];
      entry.BuyNum = shopState.daily[k];
    }
    save_feature_state(conn, player_id, "guild_shop", shopState);

    const grantQty = integer(entry.Num, 1) * count;
    const rewardGroups = [parse_resource_str_to_reward(`${entry.TypeId},${entry.ModelId},${grantQty}`)];
    const avatar = _safe_grant(conn, player_id, rewardGroups, ctx);
    avatar.Contribution = nextContrib;
    return ok({
      Id: shopId,
      BuyNum: entry.BuyNum,
      GuildShopInfo: map,
      BaseGetGameResourceList: rewardGroups,
    }, avatar);
  }

  if (method === "getguildangelinfo") {
    return ok({
      GuildAngelInfo: {
        Lv: guild.Angel.Lv,
        Step: guild.Angel.Step,
        StepExp: guild.Angel.StepExp,
        Exp: guild.Angel.StepExp,
      },
    });
  }

  if (method === "guildangelstepup") {
    // Only allow official Thần Thú Đan (16050028); never let client substitute arbitrary junk items
    const goodsModelId = 16050028;
    const useCount = Math.max(1, Math.min(1000, _int_arg(args, 2, 5)));
    const maxStep = GUILD_ANGEL_STEP_EXP.length - 1;
    if (guild.Angel.Step >= maxStep) {
      return err("Thần Thú Công Hội đã đạt bậc tối đa");
    }
    if (guild.Angel.Step >= guild.Angel.Lv) {
      return err("Cần nâng cấp kiến trúc Thần Thú Công Hội trước");
    }
    const avatarOut = {};
    if (!temp_unlimited_config.is_unlimited()) {
      const gRow = conn.execute(
        "SELECT num FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
        [player_id, goodsModelId],
      ).fetchone();
      const ownCount = integer(gRow?.num ?? gRow?.[0], 0);
      if (ownCount < useCount) {
        return err("Không đủ Thần Thú Đan để bồi dưỡng");
      }
      if (typeof ctx?.upsert_player_goods === "function") {
        const gArr = ctx.upsert_player_goods(conn, player_id, "props", goodsModelId, -useCount);
        if (Array.isArray(gArr) && gArr.length) avatarOut.GoodsInfo = { [String(goodsModelId)]: gArr };
      }
    }
    const expGain = useCount * 20;
    guild.Angel.StepExp = integer(guild.Angel.StepExp, 0) + expGain;
    while (
      guild.Angel.Step < guild.Angel.Lv &&
      guild.Angel.Step < maxStep &&
      guild.Angel.StepExp >= GUILD_ANGEL_STEP_EXP[guild.Angel.Step + 1]
    ) {
      guild.Angel.Step += 1;
    }
    guild.Angel.Exp = guild.Angel.StepExp;
    // Also grant small Contribution bonus for raising Guild Angel
    const [, nextContrib] = _adjust_player_contribution(conn, player_id, useCount * 10, guild);
    mp.saveGuildRegistry(conn, sid, reg);
    avatarOut.Contribution = nextContrib;
    return ok({
      GuildAngelInfo: {
        Lv: guild.Angel.Lv,
        Step: guild.Angel.Step,
        StepExp: guild.Angel.StepExp,
        Exp: guild.Angel.StepExp,
      },
    }, avatarOut);
  }

  if (method === "guildshare") {
    const now = _now();
    const today = vnDay(now);
    if (!temp_unlimited_config.is_unlimited() && vnDay(integer(state.ShareTime, 0)) === today && state.ShareId) {
      return err("Hôm nay bạn đã chia sẻ lính đánh thuê rồi");
    }
    const slotNum = Math.max(1, _int_arg(args, 0, 2));
    if (slotNum === 1) {
      return err("Nhân vật chính không thể chia sẻ làm lính đánh thuê");
    }
    let heroModelId = 0;
    let heroId = `${pidStr}_h${slotNum}`;
    let heroLv = player.Lv;
    let heroStep = 2;
    let heroFap = Math.max(1000, Math.floor(player.FAP / 3));
    try {
      const sRow = conn.execute(
        "SELECT hero_id, hero_model_id, fap FROM player_slots WHERE player_id = ? AND slot_id = ?",
        [player_id, slotNum],
      ).fetchone();
      if (!sRow || !integer(sRow.hero_model_id, 0)) {
        return err("Ô đội hình chưa có tướng để chia sẻ");
      }
      if (sRow.hero_id) heroId = String(sRow.hero_id);
      heroModelId = integer(sRow.hero_model_id, 0);
      if (integer(sRow.fap, 0) > 0) heroFap = integer(sRow.fap, heroFap);
      const hRow = conn.execute(
        "SELECT lv, step FROM player_heroes WHERE id = ? AND player_id = ?",
        [heroId, player_id],
      ).fetchone();
      if (hRow) {
        heroLv = Math.max(1, integer(hRow.lv, heroLv));
        heroStep = Math.max(0, integer(hRow.step, heroStep));
      }
    } catch {
      return err("Không tìm thấy thông tin tướng ở ô đội hình này");
    }
    const shareId = nextNumericEntityId("89");
    guild.Shares = guild.Shares.filter((s) => String(s.PlayerId) !== pidStr);
    const shareEntry = {
      ShareId: shareId,
      PlayerId: pidStr,
      PlayerName: player.Name,
      HeroId: heroId,
      HeroModelId: heroModelId,
      Lv: heroLv,
      Step: heroStep,
      FAP: heroFap,
      FSP: heroFap,
      Slot: slotNum,
      ShareTime: now,
      HireCost: Math.max(1000, Math.floor(heroFap / 2)),
    };
    guild.Shares.unshift(shareEntry);
    mp.saveGuildRegistry(conn, sid, reg);
    state.ShareId = shareId;
    state.ShareTime = now;
    save_feature_state(conn, player_id, "guild_state", state);
    return ok({
      ShareId: shareId,
      ShareTime: now,
      GuildShareInfo: guild.Shares,
      PlayerGuildInfo: { IfCanShare: 0 },
    });
  }

  if (method === "alterautoapply") {
    if (callerRank > 2) {
      return err("Chỉ Hội Trưởng hoặc Hội Phó mới có quyền thay đổi cài đặt duyệt");
    }
    const is_auto = _int_arg(args, 0, 1) ? 1 : 0;
    guild.IsAutoApply = is_auto;
    guild.AutoApply = is_auto;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok(is_auto);
  }

  if (method === "alterfaplimit") {
    if (callerRank > 2) {
      return err("Chỉ Hội Trưởng hoặc Hội Phó mới có quyền đặt giới hạn lực chiến");
    }
    const fap_limit = Math.max(0, _int_arg(args, 0, 0));
    guild.FapLimit = fap_limit;
    guild.FAPLimit = fap_limit;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok(fap_limit);
  }

  if (method === "getapplylist") {
    if (callerRank > 2) {
      return err("Chỉ Hội Trưởng hoặc Hội Phó mới có quyền xem danh sách đơn");
    }
    const now = _now();
    const list = (Array.isArray(guild.ApplyList) ? guild.ApplyList : []).map((a) => ({
      ...a,
      Id: String(a.PlayerId || a.Id || ""),
      PlayerId: String(a.PlayerId || a.Id || ""),
      Crdate: integer(a.Crdate ?? a.ApplyTime, now),
    }));
    return ok({
      IsAutoApply: integer(guild.IsAutoApply ?? guild.AutoApply, 1),
      ApplyListInfo: list,
      ApplyList: list,
    });
  }

  if (method === "getguildbuildlog") {
    const rawLog = Array.isArray(guild.BuildLog) ? guild.BuildLog : state.build_log;
    const buildLog = (Array.isArray(rawLog) ? rawLog : []).map((entry, idx) => ({
      ...entry,
      Id: integer(entry?.Id, integer(entry?.CreateTime, 1) * 100 + (rawLog.length - idx)),
    }));
    return ok({
      BuildLog: buildLog,
      GuildBuildLog: buildLog,
      GlobalGuildBuildingLog: buildLog,
    });
  }

  if (method === "getguildshare") {
    const realShares = Array.isArray(guild.Shares) && guild.Shares.length > 0 ? guild.Shares : [];
    if (refreshGuildShares(conn, realShares)) {
      mp.saveGuildRegistry(conn, sid, reg);
    }
    const normalized_shares = realShares.map((entry, idx) => ({
      ...entry,
      ShareId: pythonString(
        entry.ShareId || entry.HeroId || entry.PlayerId
        || `88000000-0000-0000-0000-${String(idx + 1).padStart(12, "0")}`,
      ),
      Step: integer(get(entry, "Step", 2)),
      FSP: integer(get(entry, "FSP", get(entry, "FAP", 3000))),
    }));
    // Mỗi ngày chỉ chia sẻ một lính: qua ngày mới thì lượt chia sẻ cũ hết hiệu lực, nếu không client
    // coi như vẫn đang chia sẻ (khóa chọn tướng khác, không làm được nhiệm vụ ngày).
    const todayShare = vnDay(_now());
    const foundShare = realShares.find((s) => String(s.PlayerId) === pidStr);
    const myShare = foundShare && vnDay(integer(foundShare.ShareTime, 0)) === todayShare ? foundShare : null;
    const stateShareActive = !!state.ShareId && vnDay(integer(state.ShareTime, 0)) === todayShare;
    return ok({
      ShareId: myShare ? myShare.ShareId : (stateShareActive && !foundShare ? state.ShareId : ""),
      ShareTime: myShare ? integer(myShare.ShareTime, _now()) : (stateShareActive && !foundShare ? integer(state.ShareTime, 0) : 0),
      GuildShareInfo: normalized_shares,
      ShareList: normalized_shares,
      HeroShareList: normalized_shares,
      GuildShare: normalized_shares,
    });
  }

  if (method === "guildbuild") {
    const today = vnDay(_now());
    if (integer(state.build_day, -1) === today) {
      return err("Hôm nay bạn đã xây dựng Công Hội rồi");
    }
    const rawType = _int_arg(args, 0, 34004001);
    const buildId = rawType >= 34004001 && rawType <= 34004003
      ? rawType
      : (rawType === 2 ? 34004002 : rawType === 3 ? 34004003 : 34004001);
    const costSpec = buildId === 34004001
      ? { id: 34004001, field: "diamond", amount: 20, fundGain: 200, contribGain: 200, buildNumGain: 1, extraGoods: null }
      : buildId === 34004002
        ? { id: 34004002, field: "diamond", amount: 50, fundGain: 600, contribGain: 400, buildNumGain: 3, extraGoods: { rts: 1605, mid: 16050016, num: 1 } }
        : { id: 34004003, field: "diamond", amount: 200, fundGain: 1000, contribGain: 2000, buildNumGain: 5, extraGoods: { rts: 1605, mid: 16050016, num: 3 } };
    const [okSpend, spendAv] = spend_currency(conn, player_id, costSpec.field, costSpec.amount);
    if (!okSpend) {
      return err("Không đủ Kim Cương để xây dựng Công Hội");
    }
    const now = _now();
    if (integer(guild.BuildDay, -1) !== today) {
      guild.BuildDay = today;
      guild.BuildNum = 0;
      guild.GuildBuildCount = 0;
    }
    guild.GuildFund = integer(guild.GuildFund ?? guild.Fund, 0) + costSpec.fundGain;
    guild.Fund = guild.GuildFund;
    guild.GuildFundTotal = integer(guild.GuildFundTotal, 0) + costSpec.fundGain;
    guild.GuildFundWeek = integer(guild.GuildFundWeek, 0) + costSpec.fundGain;
    guild.BuildDay = today;
    guild.BuildNum = integer(guild.BuildNum, 0) + costSpec.buildNumGain;
    guild.GuildBuildCount = integer(guild.GuildBuildCount, 0) + 1;
    state.build_count = integer(get(state, "build_count", 0)) + 1;
    state.build_day = today;
    if (!Array.isArray(guild.BuildLog)) guild.BuildLog = [];
    guild.BuildLog.unshift({
      Id: now * 100 + ((guild.BuildLog.length + 1) % 100),
      PlayerName: player.Name,
      BuildType: costSpec.id,
      FundAdd: costSpec.fundGain,
      CreateTime: now,
    });
    guild.BuildLog = guild.BuildLog.slice(0, 30);
    guild.RandNum = Math.max(1, integer(get(guild, "RandNum", 1)));
    const [, nextContrib] = _adjust_player_contribution(conn, player_id, costSpec.contribGain, guild);
    state.Contribution = nextContrib;
    mp.saveGuildRegistry(conn, sid, reg);
    save_feature_state(conn, player_id, "guild_state", state);

    const rewardGroup = {
      PlayerAttr: [{ ResourceTypeSub: 1116, ModelId: 0, Num: costSpec.contribGain }],
    };
    if (costSpec.extraGoods) {
      rewardGroup.Goods = [{
        ResourceTypeSub: costSpec.extraGoods.rts,
        GoodsModelId: costSpec.extraGoods.mid,
        ModelId: costSpec.extraGoods.mid,
        Num: costSpec.extraGoods.num,
      }];
    }
    const rewardGroups = [rewardGroup];
    const grantAv = costSpec.extraGoods
      ? _safe_grant(conn, player_id, [{ Goods: rewardGroup.Goods }], ctx)
      : {};
    return ok({
      GuildInfo: guild,
      RandNum: guild.RandNum,
      BuildNum: guild.BuildNum,
      GuildBuildCount: guild.GuildBuildCount,
      BaseGetGameResourceList: rewardGroups,
      BuildLog: guild.BuildLog,
      BuildCount: guild.GuildBuildCount,
    }, {
      ...spendAv,
      ...grantAv,
      Contribution: nextContrib,
      __GuildAvatar: { Fund: guild.GuildFund, FundTotal: guild.GuildFundTotal, GuildBuildCount: guild.GuildBuildCount },
    });
  }

  if (method === "buildreward") {
    const today = vnDay(_now());
    const score = _int_arg(args, 0, 15);
    const rewardSpecMap = {
      15: { kind: "PlayerAttr", entry: { ResourceTypeSub: 1112, ModelId: 0, Num: 50000 } },
      30: { kind: "PlayerAttr", entry: { ResourceTypeSub: 1111, ModelId: 0, Num: 50 } },
      60: { kind: "Goods", entry: { ResourceTypeSub: 1605, GoodsModelId: 16050001, ModelId: 16050001, Num: 100 } },
      75: { kind: "Contribution", entry: { ResourceTypeSub: 1116, ModelId: 0, Num: 200 } },
    };
    const spec = rewardSpecMap[score];
    if (!spec) return err("Mốc thưởng xây dựng không hợp lệ");
    if (integer(guild.BuildDay, -1) !== today) {
      guild.BuildDay = today;
      guild.BuildNum = 0;
      guild.GuildBuildCount = 0;
    }
    if (integer(guild.BuildNum, 0) < score) {
      return err(`Chưa đạt đủ ${score} điểm xây dựng Công Hội`);
    }
    if (integer(state.build_reward_day, -1) !== today || !Array.isArray(state.build_rewards)) {
      state.build_reward_day = today;
      state.build_rewards = [];
    }
    if (state.build_rewards.includes(score)) {
      return err("Hôm nay bạn đã nhận rương này rồi");
    }
    state.build_rewards.push(score);
    let avatar = {};
    let rewardGroups;
    if (spec.kind === "Contribution") {
      const [, nextContrib] = _adjust_player_contribution(conn, player_id, spec.entry.Num, guild);
      state.Contribution = nextContrib;
      avatar.Contribution = nextContrib;
      rewardGroups = [{ PlayerAttr: [spec.entry] }];
      mp.saveGuildRegistry(conn, sid, reg);
    } else if (spec.kind === "Goods") {
      rewardGroups = [{ Goods: [spec.entry] }];
      avatar = _safe_grant(conn, player_id, rewardGroups, ctx);
    } else {
      rewardGroups = [{ PlayerAttr: [spec.entry] }];
      avatar = _safe_grant(conn, player_id, rewardGroups, ctx);
    }
    save_feature_state(conn, player_id, "guild_state", state);
    return ok({
      Score: score,
      BuildReward: state.build_rewards,
      BaseGetGameResourceList: rewardGroups,
    }, avatar);
  }

  if (method === "guildcontribute") {
    const goodsModelId = _int_arg(args, 0, 16050017);
    const count = Math.max(1, Math.min(99999, _int_arg(args, 1, 1)));
    const donateMap = { 16050017: 200, 16050018: 1000 };
    const contribPerUnit = donateMap[goodsModelId];
    if (!contribPerUnit) {
      return err("Vật phẩm quyên góp Công Hội không hợp lệ");
    }
    const avatar = {};
    if (!temp_unlimited_config.is_unlimited()) {
      const gRow = conn.execute(
        "SELECT num FROM player_goods WHERE player_id = ? AND goods_model_id = ?",
        [player_id, goodsModelId],
      ).fetchone();
      const ownCount = integer(gRow?.num ?? gRow?.[0], 0);
      if (ownCount < count) {
        return err("Không đủ vật phẩm để quyên góp Công Hội");
      }
      if (typeof ctx?.upsert_player_goods === "function") {
        const gArr = ctx.upsert_player_goods(conn, player_id, "props", goodsModelId, -count);
        if (Array.isArray(gArr) && gArr.length) avatar.GoodsInfo = { [String(goodsModelId)]: gArr };
      }
    }
    const contribGain = Math.min(Number.MAX_SAFE_INTEGER - 1, contribPerUnit * count);
    guild.GuildFund = Math.min(Number.MAX_SAFE_INTEGER - 1, integer(guild.GuildFund ?? guild.Fund, 0) + contribGain);
    guild.Fund = guild.GuildFund;
    guild.GuildFundTotal = Math.min(Number.MAX_SAFE_INTEGER - 1, integer(guild.GuildFundTotal, 0) + contribGain);
    guild.GuildFundWeek = Math.min(Number.MAX_SAFE_INTEGER - 1, integer(guild.GuildFundWeek, 0) + contribGain);
    state.contribute_count = integer(get(state, "contribute_count", 0)) + count;
    const [, nextContrib] = _adjust_player_contribution(conn, player_id, contribGain, guild);
    state.Contribution = nextContrib;
    mp.saveGuildRegistry(conn, sid, reg);
    save_feature_state(conn, player_id, "guild_state", state);
    avatar.Contribution = nextContrib;
    avatar.__GuildAvatar = { Fund: guild.GuildFund, FundTotal: guild.GuildFundTotal };
    return ok({ GuildInfo: guild, ContributeCount: state.contribute_count }, avatar);
  }

  if (method === "manageapply") {
    if (callerRank > 2) {
      return err("Chỉ Hội Trưởng hoặc Hội Phó mới có quyền duyệt đơn");
    }
    const target_id = _str_arg(args, 0, "").trim();
    const accept = _int_arg(args, 1, 1);
    if (!Array.isArray(guild.ApplyList)) guild.ApplyList = [];
    if (!Array.isArray(guild.Members)) guild.Members = [];
    const applicant = guild.ApplyList.find(
      (item) => pythonString(item.PlayerId) === target_id || pythonString(item.Id) === target_id,
    );
    const maxMembers = Math.max(20, 19 + Math.max(1, integer(guild.Lv, 1)));
    if (accept === 1 && applicant && guild.Members.length >= maxMembers && !guild.Members.some((m) => String(m.PlayerId) === String(applicant.PlayerId))) {
      return err("Công Hội đã đủ thành viên");
    }
    guild.ApplyList = guild.ApplyList.filter(
      (item) => pythonString(item.PlayerId) !== target_id && pythonString(item.Id) !== target_id,
    );
    if (accept === 1 && applicant) {
      if (!guild.Members.some((m) => String(m.PlayerId) === String(applicant.PlayerId))) {
        guild.Members.push({
          Id: String(applicant.PlayerId),
          PlayerId: String(applicant.PlayerId),
          Name: applicant.Name || "Thành viên",
          Lv: integer(applicant.Lv || 1),
          FAP: integer(applicant.FAP || 1000),
          HeadImageId: integer(applicant.HeadImageId || 12010004),
          Post: 4,
          PostId: 34001004,
          Contribution: 0,
          FundTotal: 0,
          JoinTime: _now(),
        });
      }
      guild.MemberCount = Math.max(1, guild.Members.length);
      const appPid = String(applicant.PlayerId);
      for (const g of Object.values(reg.guilds || {})) {
        if (Array.isArray(g?.ApplyList)) {
          g.ApplyList = g.ApplyList.filter((a) => String(a?.PlayerId || a?.Id) !== appPid);
        }
      }
      reg.memberToGuild[appPid] = String(guild.Id);
      try {
        const appSocial = load_feature_state(conn, appPid, "guild", () => ({
          JoinedGuildId: null,
          AppliedIds: [],
          ClaimedRewards: [],
        }));
        appSocial.JoinedGuildId = String(guild.Id);
        appSocial.AppliedIds = [];
        save_feature_state(conn, appPid, "guild", appSocial);
        const appState = load_feature_state(conn, appPid, "guild_state", _default_guild_state);
        appState.joined = true;
        save_feature_state(conn, appPid, "guild_state", appState);
      } catch (err) {
        console.error("[GuildState] Không lưu được trạng thái công hội:", err);
      }
    }
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ ApplyList: guild.ApplyList, ApplyListInfo: guild.ApplyList, GuildInfo: guild });
  }

  if (method === "updatedeclaration") {
    if (callerRank > 2) {
      return err("Chỉ Hội Trưởng hoặc Hội Phó mới có quyền sửa tuyên ngôn");
    }
    const declaration = _str_arg(args, 0, MOCK_GUILD.Declaration).trim().slice(0, 200);
    guild.Declaration = declaration;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ Declaration: declaration, GuildInfo: guild }, { __GuildAvatar: { Declaration: declaration } });
  }

  if (method === "updatenotice") {
    if (callerRank > 2) {
      return err("Chỉ Hội Trưởng hoặc Hội Phó mới có quyền sửa thông báo");
    }
    const notice = _str_arg(args, 0, "").trim().slice(0, 200);
    guild.Notice = notice;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ Notice: notice, GuildInfo: guild }, { __GuildAvatar: { Notice: notice } });
  }

  return null;
}

function _guild_reward_claim_key(id) {
  return String(id).replace(/^(gw_week_\d+)_.+$/, "$1");
}

export function guildWarRankResources(rank) {
  const items = apk_config_engine._load_items("GuildWarfareRankRelation.json") || {};
  const list = [];
  function collect(obj) {
    if (!obj || typeof obj !== "object") return;
    if (obj.reward !== undefined) {
      list.push(obj);
      return;
    }
    for (const k of Object.keys(obj)) {
      collect(obj[k]);
    }
  }
  collect(items);
  const rNum = Number(rank);
  const match = list.find((row) => Number(row.rankMin) <= rNum && rNum <= Number(row.rankMax));
  if (!match || !match.reward) return [];
  return String(match.reward)
    .split("||")
    .filter(Boolean)
    .map((p) => {
      const segs = p.split(",");
      return {
        ResourceTypeSub: Number(segs[0] || 0),
        ModelId: Number(segs[1] || 0),
        Count: Number(segs[2] || 0),
      };
    });
}

export function _handle_guild_reward(conn, player_id, method, args, ctx) {
  const state = load_feature_state(conn, player_id, "guild_reward", () => ({
    pending_bags: [],
    drawn_bags: [],
  }));
  if (!Array.isArray(state.pending_bags)) state.pending_bags = [];
  if (!Array.isArray(state.drawn_bags)) state.drawn_bags = [];
  const drawnKeys = new Set(state.drawn_bags.map(_guild_reward_claim_key));

  if (method === "rewars") {
    const sid = mp.getPlayerServerId(conn, player_id);
    const { reg, guild } = mp.getPlayerGuild(conn, player_id, sid);
    const war = mp.loadSharedState(conn, mp.serverScope(sid), "shared_guild_warfare", () => ({}));
    const pay = war?.RankPay;
    const seasons = pay && typeof pay === "object" ? Object.keys(pay) : [];

    if (seasons.length > 0) {
      let added = false;
      for (const seasonId of seasons) {
        const members = pay[seasonId]?.Members || {};
        const rank = Number(members[player_id] ?? members[String(player_id)] ?? 0);
        if (rank > 0) {
          const bagId = `gw_season_${seasonId}`;
          const claimKey = _guild_reward_claim_key(bagId);
          const alreadyPending = state.pending_bags.some((b) => b && _guild_reward_claim_key(b.Id) === claimKey);
          if (!drawnKeys.has(claimKey) && !alreadyPending) {
            const goldAmt = rank === 1 ? 200000 : rank <= 3 ? 150000 : 100000;
            const guildCoinAmt = rank === 1 ? 3000 : rank <= 3 ? 2000 : 1000;
            const rankRes = guildWarRankResources(rank);
            state.pending_bags.push({
              Id: bagId,
              Rank: rank,
              GuildId: guild ? String(guild.Id) : "",
              CreateTime: _now(),
              ResourceList: [
                ...rankRes,
                { ResourceTypeSub: 1112, ModelId: 0, Count: goldAmt },
                { ResourceTypeSub: 1126, ModelId: 0, Count: guildCoinAmt },
              ],
            });
            added = true;
          }
        }
      }
      if (added) {
        save_feature_state(conn, player_id, "guild_reward", state);
      }
    } else {
      // Enqueue weekly Guild Warfare ranking reward bag if player belongs to a guild and hasn't claimed this week's bag yet
      if (guild && guild.Id) {
        const weekKey = Math.floor(_now() / (7 * 86400));
        const bagId = `gw_week_${weekKey}_${String(guild.Id)}`;
        const claimKey = _guild_reward_claim_key(bagId);
        const alreadyPending = state.pending_bags.some((b) => b && _guild_reward_claim_key(b.Id) === claimKey);
        if (!drawnKeys.has(claimKey) && !alreadyPending) {
          const rankedGuilds = Object.values(reg?.guilds || {})
            .filter((g) => g && g.Id)
            .sort((a, b) => Number(b.GuildFundTotal ?? b.Lv ?? 0) - Number(a.GuildFundTotal ?? a.Lv ?? 0));
          const rankIdx = rankedGuilds.findIndex((g) => String(g.Id) === String(guild.Id));
          const rank = rankIdx >= 0 ? rankIdx + 1 : rankedGuilds.length + 1;
          const diamondAmt = rank === 1 ? 500 : rank <= 3 ? 350 : 200;
          const goldAmt = rank === 1 ? 200000 : rank <= 3 ? 150000 : 100000;
          const guildCoinAmt = rank === 1 ? 3000 : rank <= 3 ? 2000 : 1000;
          state.pending_bags.push({
            Id: bagId,
            Rank: rank,
            GuildId: String(guild.Id),
            CreateTime: _now(),
            ResourceList: [
              { ResourceTypeSub: 1111, ModelId: 0, Count: diamondAmt },
              { ResourceTypeSub: 1112, ModelId: 0, Count: goldAmt },
              { ResourceTypeSub: 1126, ModelId: 0, Count: guildCoinAmt },
            ],
          });
          save_feature_state(conn, player_id, "guild_reward", state);
        }
      }
    }
    const listedKeys = new Set(drawnKeys);
    return ok(state.pending_bags.filter((bag) => {
      if (!bag) return false;
      const key = _guild_reward_claim_key(bag.Id);
      if (listedKeys.has(key)) return false;
      listedKeys.add(key);
      return true;
    }));
  }
  if (method !== "drawgiftbags") return null;

  const rawArg = _arg(args, 0, null);
  const reqIds = (Array.isArray(rawArg) ? rawArg : (rawArg !== null && rawArg !== undefined ? [rawArg] : []))
    .map((id) => String(id || "").trim())
    .filter(Boolean);
  if (reqIds.length === 0) {
    return err("Không có gói quà hợp lệ để nhận");
  }
  const requestedIds = new Set(reqIds);
  const claimable = [];
  for (const bag of state.pending_bags) {
    if (!bag || !requestedIds.has(String(bag.Id))) continue;
    const key = _guild_reward_claim_key(bag.Id);
    if (drawnKeys.has(key)) continue;
    drawnKeys.add(key);
    claimable.push(bag);
  }
  if (claimable.length === 0) {
    return err("Phần thưởng Công Hội đã được nhận hoặc không tồn tại");
  }
  const rewardGroups = [];
  for (const bag of claimable) {
    state.drawn_bags.push(String(bag.Id));
    for (const r of (Array.isArray(bag.ResourceList) ? bag.ResourceList : [])) {
      const rts = integer(r.ResourceTypeSub ?? r.ResourcetypeSub, 1112);
      const mid = integer(r.ModelId, 0);
      const cnt = Math.min(Number.MAX_SAFE_INTEGER, Math.max(1, integer(r.Count ?? r.Num, 1)));
      rewardGroups.push(parse_resource_str_to_reward(`${rts},${mid},${cnt}`));
    }
  }
  state.pending_bags = state.pending_bags.filter((bag) => bag && !drawnKeys.has(_guild_reward_claim_key(bag.Id)));
  save_feature_state(conn, player_id, "guild_reward", state);
  const avatar = rewardGroups.length > 0 ? _safe_grant(conn, player_id, rewardGroups, ctx) : {};
  return ok({ GiftBagIds: claimable.map((b) => b.Id), DrawnBags: state.drawn_bags, BaseGetGameResourceList: rewardGroups }, avatar);
}

export function _default_guild_boss_state() {
  const today = vnDay(_now());
  return {
    FightInfo: {
      BossModelId: 12015019,
      BossLv: 1,
      FightCount: 0, // USED fights today (Lua displays bossBattleNum - FightCount = 2 - FightCount)
      MaxFightCount: 2,
      ResetCount: 0,
      day: today,
      InspireBuffOpenState: 0,
      InspireBuffOpenTime: 0,
      InspireNum: 0,
      BossHp: 500000,
      BossMaxHp: 500000,
      TotalDamage: 0,
    },
    TotalDamage: 0,
  };
}

function rankBundle(ranks, fullRanks = null) {
  const guildSource = Array.isArray(fullRanks) ? fullRanks : ranks;
  return {
    GuildBossGuildRank: guildSource.map((row, idx) => ({
      Rank: idx + 1,
      GuildId: get(row, "GuildId", ""),
      GuildName: get(row, "GuildName", get(row, "Name", `Bang ${idx + 1}`)),
      Lv: get(row, "GuildLv", get(row, "Lv", 1)),
      Score: get(row, "Damage", 0),
      Damage: get(row, "Damage", 0),
    })),
    GuildBossPlayerRank: ranks.map((row, idx) => ({
      ...row,
      Rank: idx + 1,
      Score: get(row, "Damage", 0),
    })),
  };
}

export function _handle_guild_boss(conn, player_id, method, args, ctx) {
  const sid = mp.getPlayerServerId(conn, player_id);
  const { reg, guild: sharedGuild } = mp.getPlayerGuild(conn, player_id, sid);
  const activeGuild = sharedGuild || null;
  if (!activeGuild) {
    return err("Bạn cần gia nhập Công Hội để tham gia Boss Bang");
  }
  const now = _now();
  const today = vnDay(now);
  const state = load_feature_state(conn, player_id, "guild_boss", _default_guild_boss_state);
  const fi = state.FightInfo || (state.FightInfo = _default_guild_boss_state().FightInfo);
  if (![12015019, 12015020, 12015021].includes(integer(get(fi, "BossModelId", 0)))) {
    fi.BossModelId = 12015019;
  }
  fi.MaxFightCount = 2;
  if (integer(fi.day, -1) !== today) {
    fi.day = today;
    fi.FightCount = 0;
    fi.ResetCount = 0;
  } else {
    if (integer(fi.FightCount, 0) > fi.MaxFightCount && integer(fi.ResetCount, 0) === 0 && integer(state.TotalDamage, 0) === 0) {
      fi.FightCount = 0;
    }
    fi.FightCount = Math.max(0, Math.min(fi.MaxFightCount, integer(fi.FightCount, 0)));
  }

  // Sync Boss HP / Lv / Inspire with shared guild boss state
  if (!activeGuild.Boss || typeof activeGuild.Boss !== "object") {
    activeGuild.Boss = {
      BossModelId: 12015019,
      BossLv: 1,
      BossHp: 500000,
      BossMaxHp: 500000,
      InspireBuffOpenState: 0,
      InspireBuffOpenTime: 0,
      InspireNum: 0,
      DamageByPlayer: {},
    };
  }
  if (integer(activeGuild.Boss.Day, -1) !== today) {
    activeGuild.Boss.Day = today;
    activeGuild.Boss.DamageByPlayer = {};
    activeGuild.Boss.InspireNum = 0;
    activeGuild.Boss.InspireBuffOpenState = 0;
  }
  fi.BossLv = Math.max(1, integer(activeGuild.Boss.BossLv || 1));
  fi.BossHp = Math.max(0, integer(activeGuild.Boss.BossHp ?? 500000));
  fi.BossMaxHp = Math.max(500000, integer(activeGuild.Boss.BossMaxHp || 500000));
  if (!activeGuild.Boss.DamageByPlayer || typeof activeGuild.Boss.DamageByPlayer !== "object") {
    activeGuild.Boss.DamageByPlayer = {};
  }
  const sharedInspireTs = integer(activeGuild.Boss.InspireBuffOpenTime, 0);
  if (integer(activeGuild.Boss.InspireBuffOpenState, 0) === 1 && now - sharedInspireTs < 1800) {
    fi.InspireBuffOpenState = 1;
    fi.InspireBuffOpenTime = sharedInspireTs;
    fi.InspireNum = Math.max(integer(fi.InspireNum, 0), integer(activeGuild.Boss.InspireNum, 0));
  } else if (integer(fi.InspireBuffOpenState, 0) === 1 && now - integer(fi.InspireBuffOpenTime, 0) >= 1800) {
    fi.InspireBuffOpenState = 0;
  }
  const player = _get_player_snapshot(conn, player_id);

  const buildSharedBossRanks = () => {
    const dmgMap = activeGuild?.Boss?.DamageByPlayer || {};
    const pids = Object.keys(dmgMap);
    if (!pids.includes(String(player_id))) pids.push(String(player_id));
    const cardsMap = mp.getSocialPlayerCardsBatch(conn, pids);
    const merged = pids.map((pid) => {
      const card = cardsMap.get(pid);
      const dmg = Math.max(0, integer(dmgMap[pid], 0));
      return {
        PlayerId: pid,
        Name: card ? card.Name : (String(pid) === String(player_id) ? player.Name : `Player_${pid.slice(0, 4)}`),
        GuildName: String(activeGuild.Name || "Công Hội"),
        HeadImageId: card ? card.HeadImageId : player.HeadImageId,
        Lv: card ? card.Lv : player.Lv,
        Damage: dmg,
        Rank: 1,
      };
    });
    merged.sort((a, b) => b.Damage - a.Damage || b.Lv - a.Lv);
    let myRank = 1;
    merged.forEach((r, idx) => {
      r.Rank = idx + 1;
      if (String(r.PlayerId) === String(player_id)) myRank = r.Rank;
    });
    const serverName = mp.getServerName(sid);
    const fullServerGuilds = Object.values(reg.guilds || {}).map((g) => {
      const damageByPlayer = integer(g?.Boss?.Day, -1) === today ? g.Boss.DamageByPlayer : null;
      const gd = Object.values(damageByPlayer || {}).reduce(
        (acc, v) => Math.min(Number.MAX_SAFE_INTEGER, acc + Math.max(0, integer(v, 0))), 0,
      );
      return {
        Rank: 1,
        GuildId: String(g.Id || ""),
        GuildName: String(g.Name || "Công Hội"),
        GuildLv: Math.max(1, integer(g.Lv, 1)),
        Lv: Math.max(1, integer(g.Lv, 1)),
        Zone: serverName,
        TotalHurt: gd,
        Damage: gd,
      };
    });
    fullServerGuilds.sort((a, b) => b.Damage - a.Damage || b.Lv - a.Lv);
    fullServerGuilds.forEach((g, idx) => { g.Rank = idx + 1; });
    return [merged, myRank, fullServerGuilds];
  };

  if (method === "getguildboss") {
    const [ranks, my_rank, fullRanks] = buildSharedBossRanks();
    return ok({
      FightInfo: fi,
      MyRank: my_rank,
      PlayerGuildBossInfo: {
        PlayerId: player_id,
        BossModelId: fi.BossModelId,
        TotalDamage: state.TotalDamage,
        FightCount: fi.FightCount,
        InspireNum: fi.InspireNum,
        InspireBuffOpenState: get(fi, "InspireBuffOpenState", 0),
        InspireBuffOpenTime: get(fi, "InspireBuffOpenTime", 0),
      },
      Rank: rankBundle(ranks, fullRanks),
      GuildBossFullRank: fullRanks,
    });
  }

  if (method === "getfightinfo") {
    if (!temp_unlimited_config.is_unlimited() && fi.FightCount >= fi.MaxFightCount) {
      return err("Hôm nay đã hết lượt khiêu chiến Boss Công Hội");
    }
    const fightObj = rpc_economy_shops._round32g_fight_info(
      conn,
      player_id,
      ctx,
      fi.BossModelId,
      Math.max(1, fi.BossHp),
      false,
      true,
      "guildboss",
      fi.BossLv,
    );
    // Mọi cấp Boss dùng chung bộ kỹ năng để Boss cấp thấp không mạnh hơn cấp cao
    const gboss = fightObj.FightObjs[0].Heros[7];
    if (gboss?.HeroModelId === 12015019) Object.assign(gboss, { NAId: 1001050, RAId: 1002050, RaceId: 2 });
    globalThis.__INU_PVP_JUDGE__?.startDamage?.(String(player_id), "gboss", fightObj);
    return ok({ FightInfo: { ...fi, ...fightObj } });
  }

  if (method === "fight") {
    if (!temp_unlimited_config.is_unlimited() && fi.FightCount >= fi.MaxFightCount) {
      return err("Hôm nay đã hết lượt khiêu chiến Boss Công Hội");
    }
    if (!temp_unlimited_config.is_unlimited()) {
      fi.FightCount = Math.min(fi.MaxFightCount, integer(fi.FightCount, 0) + 1);
    }
    const maxSaneDamage = Math.max(50000, Math.min(20000000, Math.floor(integer(player.FAP, 50000) * (truthy(fi.InspireBuffOpenState) ? 3.5 : 2.5))));
    const clientDmgRaw = Number(args?.[2]);
    const reportedDmg = Number.isFinite(clientDmgRaw) && clientDmgRaw > 0 ? Math.trunc(clientDmgRaw) : Math.floor(maxSaneDamage * 0.5);
    // máy chủ tự chấm lại trận; bộ chấm không trả lời thì chặn theo lực chiến
    const judged = globalThis.__INU_PVP_JUDGE__?.damage?.(String(player_id), "gboss");
    let damage = Math.max(10000, judged ? judged.value : Math.min(maxSaneDamage, reportedDmg));
    if (truthy(fi.InspireBuffOpenState)) damage = Math.trunc(damage * 1.2);

    fi.BossHp = Math.max(0, integer(fi.BossHp) - damage);
    fi.TotalDamage = integer(fi.TotalDamage) + damage;
    state.TotalDamage = integer(state.TotalDamage) + damage;
    if (fi.BossHp === 0) {
      fi.BossLv = integer(get(fi, "BossLv", 1)) + 1;
      fi.BossMaxHp = Math.min(50000000, Math.floor(500000 * Math.pow(1.2, Math.min(25, fi.BossLv - 1))));
      fi.BossHp = fi.BossMaxHp;
    }
    activeGuild.Boss.BossLv = fi.BossLv;
    activeGuild.Boss.BossHp = fi.BossHp;
    activeGuild.Boss.BossMaxHp = fi.BossMaxHp;
    activeGuild.Boss.DamageByPlayer[String(player_id)] =
      integer(activeGuild.Boss.DamageByPlayer[String(player_id)] || 0) + damage;
    mp.saveGuildRegistry(conn, sid, reg);
    save_feature_state(conn, player_id, "guild_boss", state);

    const goldGain = Math.min(100000, Math.max(5000, Math.floor(damage / 10)));
    const extra_res = [{ ResourceTypeSub: 1112, ModelId: 0, Num: goldGain }];
    const avatar = _safe_grant(conn, player_id, [{ PlayerAttr: extra_res }], ctx);
    return ok({
      BossInfo: {
        BossModelId: fi.BossModelId,
        BossLv: fi.BossLv,
        BossHp: fi.BossHp,
        BossMaxHp: fi.BossMaxHp,
      },
      HurtValue: damage,
      Damage: damage,
      ExtraGetGameResource: { PlayerAttr: extra_res },
      BaseGetGameResourceList: [{ PlayerAttr: extra_res }],
      IsSuccess: "True",
      IsTriggerTrader: 0,
      Statu: 1,
      TargetCsHp: fi.BossHp,
      FightInfo: fi,
    }, avatar);
  }

  if (method === "inspire") {
    let spendAv = {};
    if (!temp_unlimited_config.is_unlimited()) {
      const [okSpend, av] = spend_currency(conn, player_id, "diamond", 200);
      if (!okSpend) return err("Không đủ 200 Kim Cương để cổ vũ Boss Công Hội");
      spendAv = av;
    }
    fi.InspireBuffOpenState = 1;
    fi.InspireBuffOpenTime = now;
    fi.InspireNum = integer(get(fi, "InspireNum", 0)) + 1;
    activeGuild.Boss.InspireBuffOpenState = 1;
    activeGuild.Boss.InspireBuffOpenTime = now;
    activeGuild.Boss.InspireNum = integer(activeGuild.Boss.InspireNum, 0) + 1;
    mp.saveGuildRegistry(conn, sid, reg);
    save_feature_state(conn, player_id, "guild_boss", state);
    return ok({
      BossModelId: fi.BossModelId,
      FightCount: fi.FightCount,
      FightInfo: fi,
      InspireBuffOpenState: fi.InspireBuffOpenState,
      InspireBuffOpenTime: fi.InspireBuffOpenTime,
    }, spendAv);
  }

  if (method === "resetfightcount") {
    let spendAv = {};
    if (!temp_unlimited_config.is_unlimited()) {
      if (integer(fi.ResetCount, 0) >= 5) {
        return err("Đã đạt giới hạn mua thêm lượt hôm nay");
      }
      const [okSpend, av] = spend_currency(conn, player_id, "diamond", 100);
      if (!okSpend) return err("Không đủ 100 Kim Cương để đặt lại lượt đánh Boss");
      spendAv = av;
    }
    fi.FightCount = 0;
    fi.ResetCount = integer(get(fi, "ResetCount", 0)) + 1;
    save_feature_state(conn, player_id, "guild_boss", state);
    return ok({ FightInfo: fi, FightCount: fi.FightCount }, spendAv);
  }

  if (method === "getranklist") {
    const [ranks, my_rank, fullRanks] = buildSharedBossRanks();
    return ok({
      FightInfo: fi,
      MyRank: my_rank,
      Rank: rankBundle(ranks, fullRanks),
      GuildBossFullRank: fullRanks,
    });
  }

  return null;
}

function _pvp_inter_utc7_day(ts = _now()) {
  return Math.floor((ts + 7 * 3600) / 86400);
}

export function _default_pvp_inter_state() {
  const cfg = apk_full_parity_engine.get_pvp_inter_config();
  const daily = Math.max(10, integer(cfg.dailyTimes, 10));
  return {
    PVPinterInfo: {
      Score: 120,
      Rate: 120,
      Rank: 12,
      Dan: 1,
      Level: 1,
      Lv: 1,
      HistoryMaxLv: 1,
      FightCount: daily,
      MaxFightCount: daily,
      BuyFightCount: 0,
      BuyCount: 0,
      WinCount: 0,
      TodayWinCount: 0,
      TotalCount: 0,
      UpingWinCount: 0,
      UpingFailCount: 0,
      WinBox: {},
      LastDay: _pvp_inter_utc7_day(),
    },
    PVPinterUpingInfo: null,
    PVPinterUpDefaultTime: 0,
    PVPinterFightLog: [],
  };
}

function _sync_win_boxes(info) {
  const wins = Math.max(0, integer(info.TodayWinCount, 0));
  if (!isRecord(info.WinBox)) info.WinBox = {};
  for (const w of rules.isV2(_now()) ? rules.WIN_BOXES.map((b) => b.winNum) : [2, 4, 6]) {
    const k = String(w);
    const cur = integer(info.WinBox[k], 0);
    if (wins >= w && cur === 0) info.WinBox[k] = 1;
    else if (cur !== 1 && cur !== 2) info.WinBox[k] = 0;
  }
}

export function _normalize_pvp_inter_info(info, stateObj = null) {
  let changed = false;
  const today = _pvp_inter_utc7_day();
  const cfg = apk_full_parity_engine.get_pvp_inter_config();
  const v2 = rules.isV2(_now());
  const dailyTimes = v2 ? rules.DAILY_FIGHTS : Math.max(10, integer(cfg.dailyTimes, 10));

  if (!Object.hasOwn(info, "Level")) { info.Level = 1; changed = true; }
  if (!isRecord(info.WinBox)) { info.WinBox = {}; changed = true; }

  const lastDay = integer(info.LastDay, 0);
  if (lastDay !== today) {
    info.LastDay = today;
    info.FightCount = dailyTimes;
    info.MaxFightCount = dailyTimes;
    info.BuyFightCount = 0;
    info.BuyCount = 0;
    info.TodayWinCount = 0;
    info.WinBox = {};
    changed = true;
  }

  if (info.TodayWinCount === undefined || info.TodayWinCount === null) {
    info.TodayWinCount = integer(get(info, "WinCount", 0));
    changed = true;
  }

  let lv = integer(get(info, "Lv", info.Level));
  if (lv > 20 && lv !== 100) lv -= 20;
  if (lv === 100) lv = 8;
  lv = Math.max(1, Math.min(8, lv || 1));
  if (info.Lv !== lv || info.Level !== lv || info.Dan !== lv) changed = true;
  info.Lv = lv;
  info.Level = lv;
  info.Dan = lv;
  info.HistoryMaxLv = Math.max(lv, integer(get(info, "HistoryMaxLv", lv)));

  if (!Object.hasOwn(info, "Score")) info.Score = 120;
  info.Rate = Math.max(100, integer(get(info, "Rate", info.Score)));
  info.Score = info.Rate;

  if (!Object.hasOwn(info, "FightCount")) info.FightCount = dailyTimes;
  info.MaxFightCount = Math.max(dailyTimes, integer(get(info, "MaxFightCount", dailyTimes)));

  if (!Object.hasOwn(info, "BuyFightCount")) info.BuyFightCount = 0;
  info.BuyCount = integer(get(info, "BuyCount", info.BuyFightCount));
  info.BuyFightCount = info.BuyCount;

  if (v2) {
    if (rules.rollSeason(info, _now())) {
      info.FightCount = dailyTimes;
      info.MaxFightCount = dailyTimes;
      changed = true;
    }
    // Bậc nhỏ của Đại Yêu cần hạng liên server, server.js điền lại sau khi gộp bảng
    const tier = rules.tierInfo(info.Lv, info.Rate, 0);
    info.V2 = 1;
    info.Sub = tier.Sub;
    info.TierName = tier.TierName;
    info.NextNeed = tier.NextNeed;
    info.FightSTA = rules.STA_COST;
  }
  _sync_win_boxes(info);
  if (stateObj) stateObj.__changed = changed;
  return info;
}

function _pvp_inter_season_info() {
  return rules.seasonInfo(_now());
}

function _to_uping_challenger(rawOpp) {
  const pid = String(rawOpp.PlayerId || rawOpp.Id || "");
  const sName = rawOpp.ServerName || rawOpp.Zone || mp.getServerName(rawOpp.ServerId ?? 1);
  return {
    PlayerId: pid,
    TargetId: pid,
    Id: pid,
    Name: String(rawOpp.Name || `Chiến Binh ${pid.slice(0, 4)}`),
    FAP: Math.max(1000, integer(rawOpp.FAP, 30000)),
    HeadImageId: integer(rawOpp.HeadImageId, 12011005) || 12011005,
    FashionModelId: integer(rawOpp.FashionModelId, 0),
    Lv: Math.max(1, integer(rawOpp.Lv, 30)),
    PVPInterLv: Math.max(1, Math.min(8, integer(rawOpp.PVPInterLv, 1))),
    ServerId: integer(rawOpp.ServerId, 1),
    ServerName: sName,
    Zone: sName,
    Status: 0, // 0: chưa đánh, 1: thua, 2: thắng
  };
}

function _own_fap(conn, player_id) {
  try {
    const row = conn.execute("SELECT fap FROM players WHERE player_id = ?", [player_id]).fetchone();
    return Number(row?.fap ?? row?.[0]) || 0;
  } catch {
    return 0;
  }
}

// Promotion challengers: the 3 players whose power is closest to the player's own (humans first),
// instead of the 3 strongest players of every server.
function _pick_uping_challengers(realPeers, opponents, ownFap = 0) {
  let pool = [...realPeers, ...opponents];
  if (ownFap > 0) {
    const dist = (p) => Math.abs((Number(p?.FAP) || 0) - ownFap);
    const humans = realPeers.filter((p) => !mp.isBotPlayerId(p.PlayerId));
    const humanSet = new Set(humans);
    const rest = pool.filter((p) => !humanSet.has(p));
    pool = [...humans.sort((a, b) => dist(a) - dist(b)), ...rest.sort((a, b) => dist(a) - dist(b))];
  }
  const chosen = [];
  const used = new Set();
  for (const item of pool) {
    const pid = String(item?.PlayerId || item?.Id || "");
    if (!pid || used.has(pid)) continue;
    used.add(pid);
    chosen.push(_to_uping_challenger(item));
    if (chosen.length >= 3) break;
  }
  while (chosen.length < 3) {
    const idx = chosen.length + 1;
    chosen.push(_to_uping_challenger({
      PlayerId: `uping_npc_${idx}`,
      Name: `Thủ Vệ Thăng Hạng ${idx}`,
      Lv: 45 + idx * 5,
      FAP: 25000 + idx * 5000,
      HeadImageId: 12011005,
      PVPInterLv: 2,
    }));
  }
  return chosen;
}

function _parse_reward_str_totals(resStr) {
  const map = new Map();
  if (!resStr || typeof resStr !== "string") return map;
  for (const part of resStr.split("|")) {
    const segs = part.trim().split(",");
    if (segs.length < 3) continue;
    const sub = integer(segs[0], 0);
    const mid = integer(segs[1], 0);
    const num = integer(segs[2], 0);
    if (sub > 0 && num > 0) {
      const k = `${sub}:${mid}`;
      map.set(k, (map.get(k) || 0) + num);
    }
  }
  return map;
}

function _reconcile_pvp_inter_reward_str(conn, player_id, fromStr, toStr, ctx) {
  const fromMap = _parse_reward_str_totals(fromStr);
  const toMap = _parse_reward_str_totals(toStr);
  const keys = new Set([...fromMap.keys(), ...toMap.keys()]);
  const addParts = [];
  const subParts = [];
  for (const k of keys) {
    const diff = (toMap.get(k) || 0) - (fromMap.get(k) || 0);
    if (diff === 0) continue;
    const [sub, mid] = k.split(":");
    if (diff > 0) addParts.push(`${sub},${mid},${diff}`);
    else subParts.push(`${sub},${mid},${-diff}`);
  }
  const avatar = {};
  if (addParts.length > 0) {
    const rewardObj = parse_resource_str_to_reward(addParts.join("|"));
    const avGrant = _safe_grant(conn, player_id, [rewardObj], ctx) || {};
    mergeAvatarDiff(avatar, avGrant);
  }
  for (const part of subParts) {
    const [spOk, spAv] = spend_resource_str(conn, player_id, part, ctx);
    if (spOk && spAv) {
      if (spAv.GoodsInfo) avatar.GoodsInfo = { ...(avatar.GoodsInfo || {}), ...spAv.GoodsInfo };
      if (spAv.RebornGoodsList) avatar.RebornGoodsList = { ...(avatar.RebornGoodsList || {}), ...spAv.RebornGoodsList };
      for (const [k, v] of Object.entries(spAv)) {
        if (k !== "GoodsInfo" && k !== "RebornGoodsList") avatar[k] = v;
      }
    }
  }
  return avatar;
}

// chọn đối thủ gần sức, tránh người vừa gặp
export function _pick_inter_match_target(ownFap, remote, local, recentIds = [], randomInt = crypto.randomInt) {
  const allMap = new Map();
  const remoteIds = new Set();
  for (const p of remote || []) {
    const pid = String(p?.PlayerId || "");
    if (pid && !allMap.has(pid)) {
      allMap.set(pid, p);
      remoteIds.add(pid);
    }
  }
  for (const p of local || []) {
    const pid = String(p?.PlayerId || "");
    if (pid && !allMap.has(pid)) {
      allMap.set(pid, p);
    }
  }
  const all = Array.from(allMap.values());
  if (all.length === 0) return null;

  const own = Number(ownFap) || 0;
  if (own <= 0) {
    return all[randomInt(all.length)];
  }

  const gap = (p) => Math.abs((Number(p.FAP) || 0) - own) / own;
  const recent = new Set((recentIds || []).map(String));
  const justMet = new Set(Array.from(recent).slice(0, 3));

  const steps = [
    (p) => !recent.has(String(p.PlayerId)) && gap(p) <= 0.15,
    (p) => !recent.has(String(p.PlayerId)) && gap(p) <= 0.30,
    (p) => !justMet.has(String(p.PlayerId)) && gap(p) <= 0.30,
    (p) => !recent.has(String(p.PlayerId)) && gap(p) <= 0.50,
  ];

  let candidates = [];
  for (const cond of steps) {
    candidates = all.filter(cond);
    if (candidates.length > 0) break;
  }

  const pickFromCandidates = (list) => {
    if (list.length === 0) return null;
    const rem = list.filter((p) => remoteIds.has(String(p.PlayerId)));
    const loc = list.filter((p) => !remoteIds.has(String(p.PlayerId)));
    let pool = [];
    if (rem.length > 0 && loc.length > 0) {
      pool = randomInt(100) < 60 ? rem : loc;
    } else {
      pool = rem.length > 0 ? rem : loc;
    }
    pool.sort((a, b) => gap(a) - gap(b));
    const nearest = pool.slice(0, 8);
    if (nearest.length === 0) return null;
    return nearest.length === 1 ? nearest[0] : nearest[randomInt(nearest.length)];
  };

  if (candidates.length > 0) {
    const res = pickFromCandidates(candidates);
    if (res) return res;
  }

  let fallback = all.filter((p) => !justMet.has(String(p.PlayerId)));
  if (fallback.length === 0) {
    fallback = [...all];
  }
  fallback.sort((a, b) => gap(a) - gap(b));
  const top3 = fallback.slice(0, 3);
  if (top3.length === 0) return null;
  return top3.length === 1 ? top3[0] : top3[randomInt(top3.length)];
}

export function _handle_pvp_inter(conn, player_id, method, args, ctx) {
  const v2 = rules.isV2(_now());
  if (method === "fightformatch" || method === "fightforuping" || (v2 && method === "getpvpinterinfo")) {
    const preState = load_feature_state(conn, player_id, "pvp_inter", _default_pvp_inter_state);
    const prevLf = preState.lastFight;
    if (prevLf && !prevLf.synced) {
      const prevV = globalThis.__INU_PVP_JUDGE__?.verdict(player_id, "pvp_inter") ?? null;
      if (prevV !== null && (prevLf.v2 || prevV !== integer(prevLf.serverWin, 0))) {
        _handle_pvp_inter(conn, player_id, "fightsync", [String(prevLf.targetId || "")], ctx);
      }
    }
  }
  const state = load_feature_state(conn, player_id, "pvp_inter", _default_pvp_inter_state);
  const isFightSync = method === "fightsync" || method === "pvpintersync";
  const lf = isFightSync ? state.lastFight : null;
  if (isFightSync) {
    if (!lf) return err("Không có trận đấu để đồng bộ");
  }
  const serverWin = lf ? integer(lf.serverWin, 0) : 0;
  const judgeVerdict = isFightSync ? (globalThis.__INU_PVP_JUDGE__?.verdict(player_id, "pvp_inter") ?? null) : null;
  const actualWinInt = judgeVerdict === null ? serverWin : judgeVerdict;
  const actualWin = actualWinInt === 1;

  const track = { __changed: false };
  const seasonBefore = state.PVPinterInfo?.ArenaSeason;
  const info = _normalize_pvp_inter_info(state.PVPinterInfo, track);
  if (info.ArenaSeason !== seasonBefore) {
    // Sang mùa mới: bỏ trận thăng bậc đang dở của mùa cũ
    state.PVPinterUpingInfo = null;
    state.PVPinterUpDefaultTime = 0;
  }
  const hasUping = Array.isArray(state.PVPinterUpingInfo) && state.PVPinterUpingInfo.length === 3;
  const hasActiveUping = hasUping && integer(state.PVPinterUpDefaultTime, 0) > _now();
  if (hasUping && !hasActiveUping) {
    state.PVPinterUpingInfo = null;
    state.PVPinterUpDefaultTime = 0;
    info.UpingWinCount = 0;
    info.UpingFailCount = 0;
  }
  if (track.__changed && method !== "fightforuping" && method !== "fightformatch") {
    save_feature_state(conn, player_id, "pvp_inter", state);
  }

  // Trận ghép cần cả người chơi yếu, không chỉ nhóm mạnh nhất.
  const realPeers = mp.listRealPlayers(conn, { serverId: null, excludePlayerId: player_id, limit: method === "getpvpinterinfo" ? 60 : 600 });
  const ownFap = _own_fap(conn, player_id);
  const seen = new Set(realPeers.map((p) => String(p.PlayerId)));
  const opponents = [...realPeers];
  for (const fx of rank_fixtures()) {
    if (!seen.has(String(fx.PlayerId))) opponents.push(fx);
  }

  if (method === "getpvpinterinfo") {
    return ok({
      IsOpen: true,
      OpenDay: 0,
      Rank: integer(get(info, "Rank", 12)),
      PVPinterSeasonInfo: _pvp_inter_season_info(),
      PVPinterFightLog: Array.isArray(state.PVPinterFightLog) ? state.PVPinterFightLog : [],
      PVPinterInfo: info,
      ...(v2 ? { ArenaBoxes: rules.WIN_BOXES } : {}),
      ...(hasActiveUping
        ? {
            PVPinterUpingInfo: state.PVPinterUpingInfo,
            PVPinterUpDefaultTime: integer(state.PVPinterUpDefaultTime, _now() + 86400),
          }
        : {}),
    });
  }

  if (method === "buyfightcount") {
    const count = _int_arg(args, 0, 1);
    if (count <= 0 || count > 50) {
      return err("Số lượt mua không hợp lệ (1-50)");
    }
    const todayKey = Math.floor((_now() + 7 * 3600) / 86400);
    if (integer(info.BuyCountDay, 0) !== todayKey) {
      info.BuyCountDay = todayKey;
      info.BuyFightCount = 0;
      info.BuyCount = 0;
    }
    const snap = _get_player_snapshot(conn, player_id);
    const vipLv = Math.max(0, integer(snap?.vip, 0));
    const maxDailyBuy = v2 ? rules.MAX_DAILY_BUY : Math.min(50, 10 + vipLv * 3);
    const alreadyBought = integer(get(info, "BuyFightCount", 0));
    if (!temp_unlimited_config.is_unlimited() && alreadyBought + count > maxDailyBuy) {
      return err(`Đã đạt giới hạn mua lượt hôm nay (tối đa ${maxDailyBuy} lượt)`);
    }
    const diamondCost = apk_full_parity_engine.get_pvp_inter_buy_cost(alreadyBought, count);
    let av = {};
    if (diamondCost > 0) {
      const [paid, spendAv] = spend_currency(conn, player_id, "diamond", diamondCost);
      av = spendAv || {};
      if (!paid) {
        return err("Không đủ Kim Cương để mua thêm lượt");
      }
    }
    info.FightCount = integer(info.FightCount) + count;
    info.MaxFightCount = Math.max(integer(info.MaxFightCount, 10), info.FightCount);
    info.BuyFightCount = alreadyBought + count;
    info.BuyCount = info.BuyFightCount;
    save_feature_state(conn, player_id, "pvp_inter", state);
    return ok({ PVPinterInfo: info }, av);
  }

  if (method === "rewardwinbox") {
    const winNum = _int_arg(args, 0, 2);
    const v2Box = v2 ? rules.WIN_BOXES.find((b) => b.winNum === winNum) : null;
    if (v2 ? !v2Box : ![2, 4, 6].includes(winNum)) {
      return err("Mốc rương thắng không hợp lệ");
    }
    if (integer(info.TodayWinCount, 0) < winNum) {
      return err(`Cần đạt ${winNum} trận thắng hôm nay để mở rương`);
    }
    if (integer(info.WinBox?.[String(winNum)], 0) === 2) {
      return err("Bạn đã nhận rương thắng này hôm nay rồi");
    }
    const boxRow = v2Box || apk_full_parity_engine.get_pvp_inter_winbox_row(info.Lv, winNum);
    const reward = boxRow?.reward
      ? parse_resource_str_to_reward(boxRow.reward)
      : { Goods: [{ ResourceTypeSub: 1605, ModelId: 16050062, GoodsModelId: 16050062, Num: 200, Count: 200 }] };
    const capCheck = check_bag_capacity_for_rewards(conn, player_id, [reward]);
    if (capCheck && !capCheck.ok) return err(capCheck.error || "Túi đồ đã đầy");

    info.WinBox[String(winNum)] = 2;
    save_feature_state(conn, player_id, "pvp_inter", state);
    const av = grant_reward_list(conn, player_id, [reward], ctx) || {};
    return ok({ PVPinterInfo: info, BaseGetGameResourceList: [reward] }, av);
  }

  if (method === "fightformatch") {
    if (hasActiveUping) {
      return err("Bạn đang có trận Thăng Hạng chưa hoàn thành");
    }
    if (integer(info.FightCount, 0) <= 0) {
      return err("Đã hết lượt khiêu chiến liên server hôm nay");
    }
    const cfg = apk_full_parity_engine.get_pvp_inter_config();
    const staCost = v2 ? rules.STA_COST : Math.max(1, integer(cfg.fightSTA, 2));
    const [staOk, staAv] = spend_currency(conn, player_id, "sta", staCost);
    if (!staOk) {
      return err("Không đủ Thể lực/Tinh lực để bắt đầu ghép đấu");
    }

    const realHumans = realPeers.filter((p) => !mp.isBotPlayerId(p.PlayerId));
    const remoteReady = realHumans.filter((p) => p.IsCrossCluster && mp.getCrossClusterFighter(p.PlayerId));
    const localHumans = realHumans.filter((p) => !p.IsCrossCluster);
    const recentIds = (Array.isArray(state.PVPinterFightLog) ? state.PVPinterFightLog : [])
      .slice(0, 10)
      .map((e) => String(e?.TargetId || ""))
      .filter(Boolean);
    const picked =
      _pick_inter_match_target(ownFap, remoteReady, localHumans, recentIds) ||
      _pick_inter_match_target(ownFap, realHumans.length > 0 ? realHumans : opponents, [], recentIds);
    if (!picked) {
      return err("Hiện chưa có đối thủ ghép trận khả dụng");
    }
    const target = { ...picked };
    if (!Object.hasOwn(target, "ServerName") || !target.ServerName) {
      target.ServerName = mp.getServerName(target.ServerId ?? 1);
    }
    if (!Object.hasOwn(target, "Zone") || !target.Zone) target.Zone = target.ServerName;

    const fightPayload = mp.buildRealOpponentFightInfo(
      conn,
      player_id,
      target.PlayerId,
      ctx,
      target.HeadImageId ?? 12011005,
      target.FAP ?? 30000,
      "pvp_inter",
      target
    );
    stabilize(fightPayload, args);
    const isWin = fightPayload.IsWinFight === 1;
    const winInt = isWin ? 1 : 0;

    const beforeRate = integer(get(info, "Rate", 120));
    const beforeLv = Math.max(1, Math.min(8, integer(get(info, "Lv", 1))));
    const beforeRank = integer(get(info, "Rank", 12));
    const beforeWinCount = integer(get(info, "WinCount", 0));
    const beforeTodayWinCount = integer(get(info, "TodayWinCount", 0));
    const beforeWinBox = { ...(info.WinBox || {}) };
    const beforeUpingWin = integer(get(info, "UpingWinCount", 0));
    const beforeUpingFail = integer(get(info, "UpingFailCount", 0));
    const lvCfg = apk_full_parity_engine.get_pvp_inter_lv_row(beforeLv);
    const k = Math.max(10, integer(lvCfg.ratingK, 28));
    const gap = rules.powerGap(ownFap, target.FAP);
    const scoreDelta = v2 ? rules.scoreDelta({ win: isWin, alive: 3, gap, lv: beforeLv }) : isWin ? k : -Math.max(5, Math.floor(k / 2));

    info.FightCount = Math.max(0, integer(info.FightCount, 1) - 1);
    info.TotalCount = integer(get(info, "TotalCount", 0)) + 1;
    if (isWin) {
      info.WinCount = beforeWinCount + 1;
      info.TodayWinCount = beforeTodayWinCount + 1;
      info.Rank = Math.max(1, beforeRank - 1);
      _sync_win_boxes(info);
    }
    info.Score = v2 ? rules.applyDelta(beforeLv, beforeRate, scoreDelta) : Math.max(100, beforeRate + scoreDelta);
    info.Rate = info.Score;

    // Trigger 3-challenger BO3 promotion if player crossed next tier needRating (up to maxLv=6)
    const maxPromoLv = Math.max(6, integer(cfg.maxLv, 6));
    let triggeredUping = false;
    if (beforeLv < maxPromoLv) {
      const nextCfg = apk_full_parity_engine.get_pvp_inter_lv_row(beforeLv + 1);
      const nextNeed = v2 ? rules.promoNeed(beforeLv) : integer(nextCfg.needRating, 999999);
      if (info.Rate >= nextNeed) {
        triggeredUping = true;
        info.UpingWinCount = 0;
        info.UpingFailCount = 0;
        state.PVPinterUpingInfo = _pick_uping_challengers(realPeers, opponents, ownFap);
        state.PVPinterUpDefaultTime = _now() + 86400;
      }
    }

    mp.recordEnemyAttack(conn, player_id, target.PlayerId, "pvp_inter");

    const logEntry = {
      Id: nextNumericEntityId("88"),
      TargetId: target.PlayerId,
      TargetName: target.Name,
      TargetHeadImageId: integer(target.HeadImageId ?? 12011005),
      TargetFAP: integer(target.FAP ?? 30000),
      TargetServer: target.ServerName,
      IfWin: isWin,
      IsWin: winInt,
      IsUp: false,
      BeforeRate: beforeRate,
      BeforeLv: beforeLv,
      AfterRate: info.Rate,
      AfterLv: info.Lv,
      ScoreChange: scoreDelta,
      Crdate: _now(),
      FightTime: _now(),
    };
    if (!Array.isArray(state.PVPinterFightLog)) state.PVPinterFightLog = [];
    state.PVPinterFightLog.unshift(logEntry);
    state.PVPinterFightLog = state.PVPinterFightLog.slice(0, 20);

    const winRewardStr = lvCfg.victoryRewards || "1605,16050062,20";
    const loseRewardStr = lvCfg.failedRewards || "1605,16050062,10";
    const rewardStr = isWin ? winRewardStr : loseRewardStr;
    state.lastFight = {
      fightId: uuid4(),
      mode: "match",
      targetName: String(target.Name ?? target.PlayerName ?? ""),
      targetId: String(target.PlayerId),
      serverWin: winInt,
      synced: false,
      ts: _now(),
      beforeRate,
      beforeLv,
      beforeRank,
      beforeWinCount,
      beforeTodayWinCount,
      beforeWinBox,
      beforeUpingWin,
      beforeUpingFail,
      ratingK: k,
      maxPromoLv,
      triggeredUping,
      logId: logEntry.Id,
      winRewardStr,
      loseRewardStr,
      v2,
      gap,
      delta: scoreDelta,
      season: info.ArenaSeason ?? null,
    };
    save_feature_state(conn, player_id, "pvp_inter", state);
    globalThis.__INU_PVP_JUDGE__?.start(player_id, "pvp_inter", fightPayload, winInt);

    const matchReward = parse_resource_str_to_reward(rewardStr);
    const avGrant = _safe_grant(conn, player_id, [matchReward], ctx) || {};
    const avatar = mergeAvatars(staAv || {}, avGrant || {});
    return ok({
      IsWin: winInt,
      IsWinFight: winInt,
      FightResult: winInt,
      PVPinterInfo: info,
      PVPinterFightLog: logEntry,
      TargetInfo: target,
      FightInfo: fightPayload,
      ...(Array.isArray(state.PVPinterUpingInfo) ? { PVPinterUpingInfo: state.PVPinterUpingInfo } : {}),
      BaseGetGameResourceList: [matchReward],
    }, avatar);
  }

  if (method === "fightforuping") {
    if (!hasActiveUping) return err("Không có trận Thăng Hạng đang diễn ra");
    const beforeLv = Math.max(1, Math.min(8, integer(get(info, "Lv", 1))));
    const cfg = apk_full_parity_engine.get_pvp_inter_config();
    const maxPromoLv = Math.max(6, integer(cfg.maxLv, 6));
    if (beforeLv >= Math.min(8, maxPromoLv)) {
      return err("Đã đạt cấp Thăng Hạng tối đa");
    }
    const reqTargetId = _str_arg(args, 0, "");
    const slot =
      state.PVPinterUpingInfo.find((c) => c.Status === 0 && reqTargetId && String(c.TargetId) === reqTargetId) ||
      state.PVPinterUpingInfo.find((c) => c.Status === 0);
    if (!slot) return err("Đã hết đối thủ Thăng Hạng");
    const slotIndex = Math.max(0, state.PVPinterUpingInfo.indexOf(slot));
    const beforeUpingList = JSON.parse(JSON.stringify(state.PVPinterUpingInfo));
    const beforeRate = integer(get(info, "Rate", 120));
    const beforeUpingInfo = {
      Lv: beforeLv,
      Level: integer(get(info, "Level", beforeLv)),
      Dan: integer(get(info, "Dan", beforeLv)),
      HistoryMaxLv: integer(get(info, "HistoryMaxLv", beforeLv)),
      Rate: beforeRate,
      Score: integer(get(info, "Score", beforeRate)),
      UpingWinCount: integer(get(info, "UpingWinCount", 0)),
      UpingFailCount: integer(get(info, "UpingFailCount", 0)),
      UpDefaultTime: integer(state.PVPinterUpDefaultTime, _now() + 86400),
    };

    const matchedOpp = opponents.find((o) => String(o.PlayerId) === String(slot.TargetId));
    const target = { ...(matchedOpp || slot) };
    if (!Object.hasOwn(target, "ServerName") || !target.ServerName) {
      target.ServerName = mp.getServerName(target.ServerId ?? 1);
    }
    if (!Object.hasOwn(target, "Zone") || !target.Zone) target.Zone = target.ServerName;

    const fightPayload = mp.buildRealOpponentFightInfo(
      conn,
      player_id,
      target.PlayerId,
      ctx,
      target.HeadImageId ?? 12011005,
      target.FAP ?? 30000,
      "pvp_inter",
      target
    );
    stabilize(fightPayload, args);
    const isWin = fightPayload.IsWinFight === 1;
    const winInt = isWin ? 1 : 0;

    slot.Status = isWin ? 2 : 1;
    if (isWin) info.UpingWinCount = integer(get(info, "UpingWinCount", 0)) + 1;
    else info.UpingFailCount = integer(get(info, "UpingFailCount", 0)) + 1;

    mp.recordEnemyAttack(conn, player_id, target.PlayerId, "pvp_inter");

    let isSucess = 0; // 0 = ongoing, 1 = BO3 failed, 2 = BO3 won
    const rewardGroups = [];
    const grantedRewardStrs = [];
    let avatar = {};

    if (info.UpingWinCount >= 2) {
      isSucess = 2;
      const newLv = Math.min(8, beforeLv + 1);
      info.Dan = newLv;
      info.Level = newLv;
      info.Lv = newLv;
      const oldHist = integer(get(info, "HistoryMaxLv", beforeLv));
      if (newLv > oldHist) {
        info.HistoryMaxLv = newLv;
        const upCfg = apk_full_parity_engine.get_pvp_inter_lv_row(newLv);
        if (upCfg.lvUpRewardsFirst) {
          grantedRewardStrs.push(upCfg.lvUpRewardsFirst);
          rewardGroups.push(parse_resource_str_to_reward(upCfg.lvUpRewardsFirst));
        }
      }
      info.UpingWinCount = 0;
      info.UpingFailCount = 0;
      state.PVPinterUpingInfo = null;
      state.PVPinterUpDefaultTime = 0;
    } else if (info.UpingFailCount >= 2) {
      isSucess = 1;
      info.Rate = v2 ? rules.applyDelta(beforeLv, integer(get(info, "Rate", 120)), -25) : Math.max(100, integer(get(info, "Rate", 120)) - 25);
      info.Score = info.Rate;
      info.UpingWinCount = 0;
      info.UpingFailCount = 0;
      state.PVPinterUpingInfo = null;
      state.PVPinterUpDefaultTime = 0;
    }

    state.lastFight = {
      fightId: uuid4(),
      mode: "uping",
      season: info.ArenaSeason ?? null,
      targetName: String(target.Name ?? target.PlayerName ?? ""),
      targetId: String(target.PlayerId),
      slotId: String(slot.Id ?? slot.TargetId ?? target.PlayerId),
      slotIndex,
      beforeRate,
      beforeLv,
      beforeUpingInfo,
      beforeUpingList,
      grantedRewardStrs,
      serverWin: winInt,
      serverIsSucess: isSucess,
      synced: false,
      ts: _now(),
    };
    save_feature_state(conn, player_id, "pvp_inter", state);
    globalThis.__INU_PVP_JUDGE__?.start(player_id, "pvp_inter", fightPayload, winInt);
    if (rewardGroups.length > 0) {
      avatar = _safe_grant(conn, player_id, rewardGroups, ctx) || {};
    }

    const res = {
      IsSucess: isSucess,
      IsWin: winInt,
      IsWinFight: winInt,
      FightResult: winInt,
      TargetInfo: target,
      FightInfo: fightPayload,
      PVPinterInfo: info,
    };
    if (Array.isArray(state.PVPinterUpingInfo)) {
      res.PVPinterUpingInfo = state.PVPinterUpingInfo;
    }
    if (rewardGroups.length > 0) {
      res.BaseGetGameResourceList = rewardGroups;
    }
    return ok(res, avatar);
  }

  if (isFightSync) {
    const reqTargetId = _str_arg(args, 0, "");
    const now = _now();
    const age = now - integer(lf.ts, 0);
    let av = {};
    let settledWin = integer(lf.serverWin, 0);
    let isSucess = integer(lf.serverIsSucess, 0);
    let updatedLog = null;
    let outRewards = null;

    if (
      lf &&
      !lf.synced &&
      (lf.season ?? null) === (info.ArenaSeason ?? null) &&
      age >= 0 &&
      age <= 600 &&
      (!reqTargetId || String(lf.targetId) === reqTargetId || String(lf.slotId || "") === reqTargetId)
    ) {
      // Luật mới: điểm còn tính theo số tướng sống sót do máy chủ chấm lại
      const v2Alive = lf.v2 ? globalThis.__INU_PVP_JUDGE__?.alive?.(player_id, "pvp_inter") ?? null : null;
      const v2Delta = lf.v2
        ? rules.scoreDelta({ win: actualWin, alive: v2Alive, gap: Number(lf.gap) || 0, lv: integer(lf.beforeLv, 1) })
        : 0;
      if (actualWinInt !== integer(lf.serverWin, 0) || (lf.v2 && v2Delta !== integer(lf.delta, 0))) {
        isSucess = 0;
        if (lf.mode === "match") {
          const beforeRate = integer(lf.beforeRate, 120);
          const beforeLv = Math.max(1, Math.min(8, integer(lf.beforeLv, 1)));
          const beforeRank = integer(lf.beforeRank, 12);
          const beforeWinCount = integer(lf.beforeWinCount, 0);
          const beforeTodayWinCount = integer(lf.beforeTodayWinCount, 0);
          const k = Math.max(10, integer(lf.ratingK, 28));
          const newDelta = lf.v2 ? v2Delta : actualWin ? k : -Math.max(5, Math.floor(k / 2));

          // Preserve boxes already claimed; recalculate claimable status for reverted TodayWinCount
          const nextWinBox = {};
          for (const wKey of lf.v2 ? rules.WIN_BOXES.map((b) => String(b.winNum)) : ["2", "4", "6"]) {
            const curSt = integer(info.WinBox?.[wKey], 0);
            const prevSt = integer(lf.beforeWinBox?.[wKey], 0);
            nextWinBox[wKey] = curSt === 2 ? 2 : prevSt;
          }
          info.WinBox = nextWinBox;
          info.WinCount = actualWin ? beforeWinCount + 1 : beforeWinCount;
          info.TodayWinCount = actualWin ? beforeTodayWinCount + 1 : beforeTodayWinCount;
          info.Rank = actualWin ? Math.max(1, beforeRank - 1) : beforeRank;
          _sync_win_boxes(info);

          info.Score = lf.v2 ? rules.applyDelta(beforeLv, beforeRate, newDelta) : Math.max(100, beforeRate + newDelta);
          info.Rate = info.Score;

          const maxPromoLv = Math.max(6, integer(lf.maxPromoLv, 6));
          const nextNeed = lf.v2 ? rules.promoNeed(beforeLv) : integer(apk_full_parity_engine.get_pvp_inter_lv_row(beforeLv + 1).needRating, 999999);
          const reached = beforeLv < maxPromoLv && nextNeed > 0 && info.Rate >= nextNeed;
          if (actualWin && reached && !Array.isArray(state.PVPinterUpingInfo)) {
            info.UpingWinCount = 0;
            info.UpingFailCount = 0;
            state.PVPinterUpingInfo = _pick_uping_challengers(realPeers, opponents, ownFap);
            state.PVPinterUpDefaultTime = now + 86400;
          } else if (lf.triggeredUping && (!actualWin || (lf.v2 && !reached))) {
            info.UpingWinCount = integer(lf.beforeUpingWin, 0);
            info.UpingFailCount = integer(lf.beforeUpingFail, 0);
            state.PVPinterUpingInfo = null;
            state.PVPinterUpDefaultTime = 0;
          }

          if (Array.isArray(state.PVPinterFightLog) && lf.logId) {
            const entry = state.PVPinterFightLog.find((e) => String(e?.Id) === String(lf.logId));
            if (entry) {
              entry.IfWin = actualWin;
              entry.IsWin = actualWinInt;
              entry.AfterRate = info.Rate;
              entry.AfterLv = info.Lv;
              entry.ScoreChange = newDelta;
              if (lf.v2 && v2Alive !== null) entry.Alive = v2Alive;
              updatedLog = entry;
            }
          }

          const fromStr = integer(lf.serverWin, 0) === 1 ? lf.winRewardStr : lf.loseRewardStr;
          const toStr = actualWin ? lf.winRewardStr : lf.loseRewardStr;
          av = _reconcile_pvp_inter_reward_str(conn, player_id, fromStr, toStr, ctx);
          outRewards = [parse_resource_str_to_reward(toStr)];
        } else if (lf.mode === "uping" && Array.isArray(lf.beforeUpingList) && lf.beforeUpingInfo) {
          const bInfo = lf.beforeUpingInfo;
          info.Lv = bInfo.Lv;
          info.Level = bInfo.Level;
          info.Dan = bInfo.Dan;
          info.HistoryMaxLv = bInfo.HistoryMaxLv;
          info.Rate = bInfo.Rate;
          info.Score = bInfo.Score;
          info.UpingWinCount = bInfo.UpingWinCount;
          info.UpingFailCount = bInfo.UpingFailCount;
          state.PVPinterUpingInfo = JSON.parse(JSON.stringify(lf.beforeUpingList));
          state.PVPinterUpDefaultTime = bInfo.UpDefaultTime;

          const idx = Math.max(0, Math.min(state.PVPinterUpingInfo.length - 1, integer(lf.slotIndex, 0)));
          const slot = state.PVPinterUpingInfo[idx];
          if (slot) slot.Status = actualWin ? 2 : 1;
          if (actualWin) info.UpingWinCount += 1;
          else info.UpingFailCount += 1;

          const nextRewardStrs = [];
          const nextRewardGroups = [];
          if (info.UpingWinCount >= 2) {
            isSucess = 2;
            const newLv = Math.min(8, bInfo.Lv + 1);
            info.Dan = newLv;
            info.Level = newLv;
            info.Lv = newLv;
            if (newLv > bInfo.HistoryMaxLv) {
              info.HistoryMaxLv = newLv;
              const upCfg = apk_full_parity_engine.get_pvp_inter_lv_row(newLv);
              if (upCfg.lvUpRewardsFirst) {
                nextRewardStrs.push(upCfg.lvUpRewardsFirst);
                nextRewardGroups.push(parse_resource_str_to_reward(upCfg.lvUpRewardsFirst));
              }
            }
            info.UpingWinCount = 0;
            info.UpingFailCount = 0;
            state.PVPinterUpingInfo = null;
            state.PVPinterUpDefaultTime = 0;
          } else if (info.UpingFailCount >= 2) {
            isSucess = 1;
            info.Rate = v2 ? rules.applyDelta(bInfo.Lv, bInfo.Rate, -25) : Math.max(100, bInfo.Rate - 25);
            info.Score = info.Rate;
            info.UpingWinCount = 0;
            info.UpingFailCount = 0;
            state.PVPinterUpingInfo = null;
            state.PVPinterUpDefaultTime = 0;
          }

          const fromStr = Array.isArray(lf.grantedRewardStrs) ? lf.grantedRewardStrs.join("|") : "";
          const toStr = nextRewardStrs.join("|");
          av = _reconcile_pvp_inter_reward_str(conn, player_id, fromStr, toStr, ctx);
          outRewards = nextRewardGroups;
        }
      }
      lf.synced = true;
      lf.serverWin = actualWinInt;
      lf.serverIsSucess = isSucess;
      settledWin = actualWinInt;
      settleFight(conn, player_id, "pvp_inter", lf, actualWin);
      save_feature_state(conn, player_id, "pvp_inter", state);
    }

    return ok({
      IsSucess: isSucess,
      IsWin: settledWin,
      IsWinFight: settledWin,
      FightResult: settledWin,
      PVPinterInfo: info,
      ...(lf ? { BeforeRate: lf.beforeRate, BeforeLv: lf.beforeLv } : {}),
      ...(updatedLog ? { PVPinterFightLog: updatedLog } : {}),
      ...(Array.isArray(state.PVPinterUpingInfo) ? { PVPinterUpingInfo: state.PVPinterUpingInfo } : {}),
      ...(outRewards !== null ? { BaseGetGameResourceList: outRewards } : {}),
    }, av);
  }

  if (method === "getpvpinterfightlog") {
    return ok({
      PVPinterFightLog: Array.isArray(state.PVPinterFightLog) ? state.PVPinterFightLog : [],
      PVPinterInfo: info,
    });
  }

  return null;
}

function _normalize_pvp_inter_shop_state(state) {
  const catalog = apk_full_parity_engine.get_pvp_inter_shop_catalog();
  const prevList = Array.isArray(state?.BuyShopInfo) ? state.BuyShopInfo : [];
  const prevById = new Map();
  let changed = !Array.isArray(state?.BuyShopInfo) || prevList.length !== catalog.length;
  for (const row of prevList) {
    const sid = integer(row?.ShopId, 0);
    if (sid > 0) prevById.set(sid, row);
  }
  const normalized = catalog.map((cat) => {
    const prev = prevById.get(cat.ShopId);
    const outParsed = parse_resource_str_to_reward(cat.outResource);
    const firstOut = outParsed.Goods?.[0] || outParsed.PlayerAttr?.[0] || {};
    const useParsed = parse_resource_str_to_reward(cat.useResource);
    const firstUse = useParsed.Goods?.[0] || useParsed.PlayerAttr?.[0] || {};
    const bought = Math.max(0, integer(prev?.TotalBuyCount ?? prev?.Num, 0));
    if (!prev || prev.TotalBuyCount === undefined || prev.ShopId !== cat.ShopId) changed = true;
    return {
      ShopId: cat.ShopId,
      GoodsModelId: integer(firstOut.GoodsModelId ?? firstOut.ModelId, 0),
      ResourceTypeSub: integer(firstOut.ResourceTypeSub, 1605),
      Price: integer(firstUse.Num, 125),
      Num: bought,
      TotalBuyCount: bought,
      MaxNum: integer(cat.maxTotalNum, 0),
    };
  });
  if (state) state.BuyShopInfo = normalized;
  return { items: normalized, changed };
}

export function _default_pvp_inter_shop_state() {
  const s = { BuyShopInfo: [] };
  _normalize_pvp_inter_shop_state(s);
  return s;
}

export function _handle_pvp_inter_shop(conn, player_id, method, args, ctx) {
  const state = load_feature_state(conn, player_id, "pvp_inter_shop", _default_pvp_inter_shop_state);
  const { items, changed } = _normalize_pvp_inter_shop_state(state);
  if (changed) save_feature_state(conn, player_id, "pvp_inter_shop", state);

  if (method === "shopinfo") return ok({ BuyShopInfo: items });

  if (method === "buyshop") {
    const shop_id = _int_arg(args, 0, 0);
    const count = _int_arg(args, 1, 1);
    if (shop_id <= 0 || count <= 0 || count > 9999) {
      return err("Tham số đổi thưởng không hợp lệ");
    }
    const catalog = apk_full_parity_engine.get_pvp_inter_shop_catalog();
    const cat = catalog.find((c) => c.ShopId === shop_id);
    const chosen = items.find((item) => integer(item.ShopId) === shop_id);
    if (!cat || !chosen) {
      return err("Vật phẩm không tồn tại trong cửa hàng liên server");
    }

    const pInterState = load_feature_state(conn, player_id, "pvp_inter", _default_pvp_inter_state);
    const info = _normalize_pvp_inter_info(pInterState.PVPinterInfo);
    if (info.Lv < cat.needPVPInteLv) {
      return err(`Cần đạt cảnh giới bậc ${cat.needPVPInteLv} để đổi vật phẩm này`);
    }

    const already = Math.max(0, integer(chosen.TotalBuyCount ?? chosen.Num, 0));
    if (cat.maxTotalNum > 0 && already + count > cat.maxTotalNum) {
      return err("Đã đạt giới hạn đổi vật phẩm này");
    }

    const lvCfg = apk_full_parity_engine.get_pvp_inter_lv_row(info.Lv);
    const saleMult = cat.isSale === 1 ? Math.max(0.1, Number(lvCfg.sale || 1) || 1) : 1;
    const useParts = String(cat.useResource).split(",");
    const unitBase = Math.max(0, integer(useParts[2], 125));
    const unitCost = Math.ceil(unitBase * saleMult);
    const totalCost = unitCost * count;
    if (!Number.isSafeInteger(totalCost)) {
      return err("Số lượng vượt quá giới hạn");
    }

    const outReward = parse_resource_str_to_reward(cat.outResource, count);
    const capCheck = check_bag_capacity_for_rewards(conn, player_id, [outReward]);
    if (capCheck && !capCheck.ok) return err(capCheck.error || "Túi đồ đã đầy");

    const spendStr = `${useParts[0] || "1605"},${useParts[1] || "16050062"},${totalCost}`;
    const [paid, spendAv] = spend_resource_str(conn, player_id, spendStr, ctx);
    if (!paid) {
      return err("Không đủ Huy Chương Xếp Hạng");
    }

    chosen.Num = already + count;
    chosen.TotalBuyCount = already + count;
    save_feature_state(conn, player_id, "pvp_inter_shop", state);

    const grantAv = _safe_grant(conn, player_id, [outReward], ctx) || {};
    const avatar = mergeAvatars(spendAv || {}, grantAv || {});
    return ok({ BuyShopInfo: items, BaseGetGameResourceList: [outReward] }, avatar);
  }

  return null;
}

export function _default_pvp_top_state() {
  return {
    IsOpen: 1,
    LastPvpinterTop: 1,
    Bets: [],
  };
}
