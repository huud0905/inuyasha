import { nowTs, uuid4 } from "./runtime_env.js";
import * as temp_unlimited_config from "./temp_unlimited_config.js";
import * as rpc_pvp_social from "./rpc_pvp_social.js";
import * as rpc_economy_shops from "./rpc_economy_shops.js";
import * as mp from "./multiplayer_store.js";
import {
  MOCK_GUILD,
  err,
  grant_reward_list,
  load_feature_state,
  ok,
  rank_fixtures,
  save_feature_state,
  spend_currency,
} from "./rpc_common.js";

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
  if (typeof value === "string" && /^[+-]?\d(?:_?\d)*$/.test(value.trim())) {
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
  } catch {
    return {};
  }
}

export function _default_auction_state() {
  const now = _now();
  return {
    in_auction: false,
    items: [
      {
        Id: "auction-001",
        AuctionId: 1,
        GoodsModelId: 16050016,
        ResourceTypeSub: 1605,
        Num: 5,
        CurrPrice: 100,
        BuyoutPrice: 500,
        StepPrice: 20,
        BidderId: "",
        BidderName: "",
        EndTime: now + 3600,
      },
      {
        Id: "auction-002",
        AuctionId: 2,
        GoodsModelId: 16050002,
        ResourceTypeSub: 1605,
        Num: 2,
        CurrPrice: 200,
        BuyoutPrice: 800,
        StepPrice: 50,
        BidderId: "",
        BidderName: "",
        EndTime: now + 3600,
      },
    ],
  };
}

export function _handle_auction(conn, player_id, method, args, ctx) {
  const sid = mp.getPlayerServerId(conn, player_id);
  const shared = mp.loadSharedAuction(conn, sid);
  const state = load_feature_state(conn, player_id, "guild_auction", () => ({ in_auction: false }));
  if (method === "getauctioninfo") {
    return ok({
      AuctionInfo: shared.items,
      AuctionList: shared.items,
      IsOpen: 1,
      EndTime: _now() + 3600,
    });
  }
  if (method === "getinauction") {
    state.in_auction = true;
    save_feature_state(conn, player_id, "guild_auction", state);
    return ok({ AuctionInfo: shared.items, AuctionList: shared.items, IsInAuction: 1 });
  }
  if (method === "auction") {
    const target_id = _str_arg(args, 0, shared.items[0]?.Id || "auction-001");
    const bid_price = _int_arg(args, 1, 0);
    const player = _get_player_snapshot(conn, player_id);
    const item = shared.items.find(
      (it) => pythonString(it.Id) === target_id || pythonString(it.AuctionId) === target_id,
    ) ?? shared.items[0];
    const new_price = bid_price > item.CurrPrice ? bid_price : item.CurrPrice + item.StepPrice;
    const [ok_spend, spent_avatar] = spend_currency(conn, player_id, "diamond", new_price);
    item.CurrPrice = new_price;
    item.BidderId = player_id;
    item.BidderName = player.Name;
    mp.saveSharedAuction(conn, sid, shared);
    return ok({
      AuctionItem: item,
      AuctionInfo: shared.items,
      AuctionList: shared.items,
    }, ok_spend ? { ...spent_avatar } : {});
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

  if (method === "sendfriendsta") {
    for (const tid of target_ids) {
      if (!state.sent_ids.includes(tid)) state.sent_ids.push(tid);
      mp.deliverFriendSta(conn, player_id, tid, 5);
    }
    save_feature_state(conn, player_id, "friend_sta", state);
    return ok({ SendIds: target_ids, SentList: state.sent_ids });
  }
  if (method === "receivefriendsta") {
    const inbox = mp.loadFriendInbox(conn, player_id);
    const gain_count = Math.max(1, target_ids.length);
    for (const tid of target_ids) {
      if (!state.received_ids.includes(tid)) state.received_ids.push(tid);
      for (const g of inbox.staGifts) {
        if (String(g.PlayerId) === String(tid) || String(g.Id) === String(tid)) g.IsGet = 1;
      }
    }
    mp.saveFriendInbox(conn, player_id, inbox);
    save_feature_state(conn, player_id, "friend_sta", state);
    const avatar = _safe_grant(
      conn, player_id, [{ PlayerAttr: [{ ResourceTypeSub: 1103, Num: 5 * gain_count }] }], ctx,
    );
    return ok({
      ReceiveIds: target_ids,
      ReceivedList: state.received_ids,
      STA: 5 * gain_count,
    }, avatar);
  }
  return null;
}

export function _default_gddh_shop_state() {
  return { purchased: {} };
}

export function _handle_gddh_shop(conn, player_id, method, args, ctx) {
  if (method !== "wrestleraceshopbuy") return null;

  const state = load_feature_state(conn, player_id, "gddh_shop", _default_gddh_shop_state);
  const shop_id = _int_arg(args, 0, 7);
  const count = Math.max(1, _int_arg(args, 1, 1));
  const catalog = new Map(rpc_pvp_social._GDDH_SHOP_CATALOG.map((entry) => [entry[0], entry]));
  const [, type_id, model_id, item_num, cost] = catalog.get(shop_id)
    ?? [shop_id, 1501, shop_id > 10000 ? shop_id : 15010002, 1, 100];

  const gddh_state = load_feature_state(conn, player_id, "gddh", () => ({}));
  let cur_coin = integer(gddh_state.GDDHCoin || 0);
  const total_cost = cost * count;
  if (temp_unlimited_config.is_unlimited()) {
    cur_coin = Math.max(cur_coin, 999_999);
  } else {
    if (cur_coin < total_cost) return err("Không đủ điểm Võ Đấu");
    cur_coin -= total_cost;
  }
  gddh_state.GDDHCoin = cur_coin;
  save_feature_state(conn, player_id, "gddh", gddh_state);

  const key = String(shop_id);
  state.purchased[key] = integer(get(state.purchased, key, 0)) + count;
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
    BuyNum: count,
    TotalBuyNum: state.purchased[key],
  }, avatar);
}

function guildShareFixture(player) {
  return {
    PlayerId: player.PlayerId,
    PlayerName: player.Name,
    HeroId: player.SlotHeroModelIdList[0].Id,
    HeroModelId: player.HeadImageId,
    Lv: player.Lv,
    FAP: player.FAP,
    HireCost: 1000,
  };
}

export function _default_guild_state() {
  const guild = { ...MOCK_GUILD };
  if (!Object.hasOwn(guild, "Notice")) guild.Notice = "Đoàn kết là sức mạnh!";

  return {
    guild,
    joined: true,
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
  let gid = reg.memberToGuild[String(player_id)];
  let guild = (gid && reg.guilds[gid]) || Object.values(reg.guilds)[0] || state.guild;

  if (method === "createguild") {
    const name = _str_arg(args, 0, MOCK_GUILD.Name).trim() || MOCK_GUILD.Name;
    const declaration = _str_arg(args, 1, MOCK_GUILD.Declaration);
    const newId = uuid4();
    const newGuild = {
      Id: newId,
      GuildId: newId,
      ServerId: sid,
      Name: name,
      Lv: 1,
      Exp: 0,
      Fund: 1000,
      GuildFundTotal: 1000,
      GuildFundWeek: 1000,
      LeaderId: String(player_id),
      LeaderName: player.Name,
      Declaration: declaration,
      Notice: "Đoàn kết là sức mạnh!",
      AutoApply: 1,
      IsAutoApply: 1,
      FAPLimit: 0,
      FapLimit: 0,
      MemberCount: 1,
      MaxMemberCount: 30,
      Members: [{
        PlayerId: String(player_id),
        Name: player.Name,
        Lv: player.Lv,
        FAP: player.FAP,
        HeadImageId: player.HeadImageId,
        Post: 1,
        Contribution: 0,
        JoinTime: _now(),
      }],
      ApplyList: [],
      BuildLog: [{
        PlayerName: player.Name,
        BuildType: 1,
        FundAdd: 100,
        CreateTime: _now(),
      }],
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
    };
    reg.guilds[newId] = newGuild;
    reg.memberToGuild[String(player_id)] = newId;
    mp.saveGuildRegistry(conn, sid, reg);
    state.guild = newGuild;
    state.joined = true;
    save_feature_state(conn, player_id, "guild_state", state);
    return ok({ GuildInfo: newGuild, PlayerGuildInfo: { GuildId: newId, Post: 1 } }, { GuildId: newId, GuildName: name });
  }

  if (method === "alterautoapply") {
    const is_auto = _int_arg(args, 0, 1);
    guild.IsAutoApply = is_auto;
    guild.AutoApply = is_auto;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ IsAutoApply: is_auto, GuildInfo: guild });
  }

  if (method === "alterfaplimit") {
    const fap_limit = Math.max(0, _int_arg(args, 0, 0));
    guild.FapLimit = fap_limit;
    guild.FAPLimit = fap_limit;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ FapLimit: fap_limit, GuildInfo: guild });
  }

  if (method === "getapplylist") {
    return ok({ ApplyList: Array.isArray(guild.ApplyList) ? guild.ApplyList : [] });
  }

  if (method === "getguildbuildlog") {
    const buildLog = Array.isArray(guild.BuildLog) ? guild.BuildLog : state.build_log;
    return ok({
      BuildLog: buildLog,
      GuildBuildLog: buildLog,
      GlobalGuildBuildingLog: buildLog,
    });
  }

  if (method === "getguildshare") {
    const realMembers = (Array.isArray(guild.Members) ? guild.Members : [])
      .map((m) => mp.toSocialPlayerCard(conn, m.PlayerId))
      .filter(Boolean)
      .map((p) => ({
        PlayerId: p.PlayerId,
        PlayerName: p.Name,
        HeroId: `${p.PlayerId}_h1`,
        HeroModelId: p.HeadImageId,
        Lv: p.Lv,
        FAP: p.FAP,
        HireCost: 1000,
      }));
    const raw_shares = realMembers.length > 0
      ? realMembers
      : rank_fixtures().slice(0, 4).map(guildShareFixture);
    const normalized_shares = raw_shares.map((entry, idx) => ({
      ...entry,
      ShareId: pythonString(
        entry.ShareId || entry.HeroId || entry.PlayerId
        || `88000000-0000-0000-0000-${String(idx + 1).padStart(12, "0")}`,
      ),
      Step: integer(get(entry, "Step", 2)),
      FSP: integer(get(entry, "FSP", get(entry, "FAP", 3000))),
    }));
    return ok({
      ShareId: player_id,
      GuildShareInfo: normalized_shares,
      ShareList: normalized_shares,
      HeroShareList: normalized_shares,
      GuildShare: normalized_shares,
    });
  }

  if (method === "guildbuild") {
    const build_type = _int_arg(args, 0, 1);
    const fund_gain = 100 * Math.max(1, build_type);
    guild.GuildFundTotal = integer(get(guild, "GuildFundTotal", get(guild, "Fund", 0))) + fund_gain;
    guild.GuildFundWeek = integer(get(guild, "GuildFundWeek", 0)) + fund_gain;
    guild.Fund = guild.GuildFundTotal;
    state.build_count = integer(get(state, "build_count", 0)) + 1;
    if (!Array.isArray(guild.BuildLog)) guild.BuildLog = [];
    guild.BuildLog.unshift({
      PlayerName: player.Name,
      BuildType: build_type,
      FundAdd: fund_gain,
      CreateTime: _now(),
    });
    guild.BuildLog = guild.BuildLog.slice(0, 30);
    guild.RandNum = integer(get(guild, "RandNum", 0)) + 1;
    mp.saveGuildRegistry(conn, sid, reg);
    save_feature_state(conn, player_id, "guild_state", state);

    const build_reward = [{ ResourceTypeSub: 1116, Num: 50 * Math.max(1, build_type) }];
    const avatar = _safe_grant(conn, player_id, [{ PlayerAttr: build_reward }], ctx);
    return ok({
      GuildInfo: guild,
      RandNum: guild.RandNum,
      BaseGetGameResourceList: build_reward,
      BuildLog: guild.BuildLog,
      BuildCount: state.build_count,
    }, avatar);
  }

  if (method === "guildcancelapply") {
    const guild_id = _str_arg(args, 0, guild.Id);
    const targetG = reg.guilds[guild_id];
    if (targetG && Array.isArray(targetG.ApplyList)) {
      targetG.ApplyList = targetG.ApplyList.filter((a) => String(a.PlayerId) !== String(player_id));
      mp.saveGuildRegistry(conn, sid, reg);
    }
    state.applied_ids = (state.applied_ids || []).filter((id) => id !== guild_id);
    save_feature_state(conn, player_id, "guild_state", state);
    return ok({ GuildId: guild_id, AppliedIds: state.applied_ids });
  }

  if (method === "guildcontribute") {
    const contrib_type = _int_arg(args, 0, 1);
    const fund_gain = 50 * Math.max(1, contrib_type);
    guild.GuildFundTotal = integer(get(guild, "GuildFundTotal", get(guild, "Fund", 0))) + fund_gain;
    guild.GuildFundWeek = integer(get(guild, "GuildFundWeek", 0)) + fund_gain;
    guild.Fund = guild.GuildFundTotal;
    state.contribute_count = integer(get(state, "contribute_count", 0)) + 1;
    mp.saveGuildRegistry(conn, sid, reg);
    save_feature_state(conn, player_id, "guild_state", state);
    const avatar = _safe_grant(
      conn, player_id,
      [{ PlayerAttr: [{ ResourceTypeSub: 1112, Num: 2000 * Math.max(1, contrib_type) }] }],
      ctx,
    );
    return ok({ GuildInfo: guild, ContributeCount: state.contribute_count }, avatar);
  }

  if (method === "manageapply") {
    const target_id = _str_arg(args, 0, "");
    const accept = _int_arg(args, 1, 1);
    if (!Array.isArray(guild.ApplyList)) guild.ApplyList = [];
    if (!Array.isArray(guild.Members)) guild.Members = [];
    const applicant = guild.ApplyList.find(
      (item) => pythonString(item.PlayerId) === target_id || pythonString(item.Id) === target_id,
    );
    guild.ApplyList = guild.ApplyList.filter(
      (item) => pythonString(item.PlayerId) !== target_id && pythonString(item.Id) !== target_id,
    );
    if (accept === 1 && applicant) {
      if (!guild.Members.some((m) => String(m.PlayerId) === String(applicant.PlayerId))) {
        guild.Members.push({
          PlayerId: String(applicant.PlayerId),
          Name: applicant.Name || "Thành viên",
          Lv: integer(applicant.Lv || 1),
          FAP: integer(applicant.FAP || 1000),
          HeadImageId: integer(applicant.HeadImageId || 12010004),
          Post: 4,
          Contribution: 0,
          JoinTime: _now(),
        });
      }
      guild.MemberCount = Math.max(1, guild.Members.length);
      reg.memberToGuild[String(applicant.PlayerId)] = String(guild.Id);
    }
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ ApplyList: guild.ApplyList, GuildInfo: guild });
  }

  if (method === "updatedeclaration") {
    const declaration = _str_arg(args, 0, MOCK_GUILD.Declaration);
    guild.Declaration = declaration;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ Declaration: declaration, GuildInfo: guild });
  }

  if (method === "updatenotice") {
    const notice = _str_arg(args, 0, "");
    guild.Notice = notice;
    mp.saveGuildRegistry(conn, sid, reg);
    return ok({ Notice: notice, GuildInfo: guild });
  }

  return null;
}

export function _handle_guild_reward(conn, player_id, method, args, ctx) {
  if (method !== "drawgiftbags") return null;

  const state = load_feature_state(conn, player_id, "guild_reward", () => ({ drawn_bags: [] }));
  const bag_id = _str_arg(args, 0, "1");
  if (!state.drawn_bags.includes(bag_id)) state.drawn_bags.push(bag_id);
  save_feature_state(conn, player_id, "guild_reward", state);
  const avatar = _safe_grant(conn, player_id, [{
    PlayerAttr: [
      { ResourceTypeSub: 1111, Num: 20 },
      { ResourceTypeSub: 1112, Num: 5000 },
    ],
  }], ctx);
  return ok({ GiftBagId: bag_id, DrawnBags: state.drawn_bags }, avatar);
}

export function _default_guild_boss_state() {
  return {
    FightInfo: {
      BossModelId: 12015019,
      BossLv: 1,
      FightCount: 3,
      MaxFightCount: 3,
      ResetCount: 0,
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

export function _guild_boss_ranks(player, total_damage) {
  const rows = rank_fixtures().slice(0, 4).map((fixture, idx) => ({
    PlayerId: fixture.PlayerId,
    Name: fixture.Name,
    HeadImageId: fixture.HeadImageId,
    Lv: fixture.Lv,
    Damage: Math.max(5000, 100000 - idx * 15000),
    Rank: idx + 1,
  }));
  rows.push({
    PlayerId: player.PlayerId,
    Name: player.Name,
    HeadImageId: player.HeadImageId,
    Lv: player.Lv,
    Damage: total_damage,
    Rank: rows.length + 1,
  });
  rows.sort((left, right) => right.Damage - left.Damage);

  let my_rank = 1;
  for (const [index, row] of rows.entries()) {
    row.Rank = index + 1;
    if (row.PlayerId === player.PlayerId) my_rank = row.Rank;
  }
  return [rows, my_rank];
}

function rankBundle(ranks) {
  return {
    GuildBossGuildRank: ranks.map((row, idx) => ({
      Rank: idx + 1,
      GuildName: get(row, "Name", `Bang ${idx + 1}`),
      Lv: get(row, "Lv", 1),
      Damage: get(row, "Damage", 0),
    })),
    GuildBossPlayerRank: ranks,
  };
}

export function _handle_guild_boss(conn, player_id, method, args, ctx) {
  const sid = mp.getPlayerServerId(conn, player_id);
  const { reg, guild: sharedGuild } = mp.getPlayerGuild(conn, player_id, sid);
  const activeGuild = sharedGuild || Object.values(reg.guilds || {})[0] || null;
  const state = load_feature_state(conn, player_id, "guild_boss", _default_guild_boss_state);
  const fi = state.FightInfo;
  if (![12015019, 12015020, 12015021].includes(integer(get(fi, "BossModelId", 0)))) {
    fi.BossModelId = 12015019;
  }
  // Sync Boss HP / Lv with shared guild boss state
  if (activeGuild) {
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
    fi.BossLv = integer(activeGuild.Boss.BossLv || 1);
    fi.BossHp = integer(activeGuild.Boss.BossHp ?? 500000);
    fi.BossMaxHp = integer(activeGuild.Boss.BossMaxHp || 500000);
    if (!activeGuild.Boss.DamageByPlayer || typeof activeGuild.Boss.DamageByPlayer !== "object") {
      activeGuild.Boss.DamageByPlayer = {};
    }
  }
  const player = _get_player_snapshot(conn, player_id);

  const buildSharedBossRanks = () => {
    const [baseRanks, baseMyRank] = _guild_boss_ranks(player, state.TotalDamage);
    if (!activeGuild || !activeGuild.Boss?.DamageByPlayer) return [baseRanks, baseMyRank];
    const dmgMap = activeGuild.Boss.DamageByPlayer;
    const byId = new Map();
    for (const [pid, dmg] of Object.entries(dmgMap)) {
      const card = mp.toSocialPlayerCard(conn, pid);
      byId.set(String(pid), {
        PlayerId: String(pid),
        Name: card ? card.Name : (String(pid) === String(player_id) ? player.Name : `Player_${pid.slice(0, 4)}`),
        HeadImageId: card ? card.HeadImageId : player.HeadImageId,
        Lv: card ? card.Lv : player.Lv,
        Damage: integer(dmg),
        Rank: 1,
      });
    }
    if (!byId.has(String(player_id))) {
      byId.set(String(player_id), {
        PlayerId: String(player_id),
        Name: player.Name,
        HeadImageId: player.HeadImageId,
        Lv: player.Lv,
        Damage: integer(state.TotalDamage),
        Rank: 1,
      });
    }
    for (const r of baseRanks) {
      if (!byId.has(String(r.PlayerId))) byId.set(String(r.PlayerId), r);
    }
    const merged = Array.from(byId.values()).sort((a, b) => b.Damage - a.Damage);
    let myRank = 1;
    merged.forEach((r, idx) => {
      r.Rank = idx + 1;
      if (String(r.PlayerId) === String(player_id)) myRank = r.Rank;
    });
    return [merged, myRank];
  };

  if (method === "getguildboss") {
    const [ranks, my_rank] = buildSharedBossRanks();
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
      Rank: rankBundle(ranks),
    });
  }

  if (method === "getfightinfo") {
    return ok({ FightInfo: fi });
  }

  if (method === "fight") {
    if (fi.FightCount <= 0) fi.FightCount = 1;
    fi.FightCount -= 1;
    let damage = Math.max(10000, _int_arg(args, 0, 25000));
    if (truthy(fi.InspireBuffOpenState)) damage = Math.trunc(damage * 1.2);

    fi.BossHp = Math.max(0, integer(fi.BossHp) - damage);
    fi.TotalDamage = integer(fi.TotalDamage) + damage;
    state.TotalDamage = integer(state.TotalDamage) + damage;
    if (fi.BossHp === 0) {
      fi.BossLv = integer(get(fi, "BossLv", 1)) + 1;
      fi.BossHp = fi.BossMaxHp;
    }
    if (activeGuild && activeGuild.Boss) {
      activeGuild.Boss.BossLv = fi.BossLv;
      activeGuild.Boss.BossHp = fi.BossHp;
      activeGuild.Boss.DamageByPlayer[String(player_id)] =
        integer(activeGuild.Boss.DamageByPlayer[String(player_id)] || 0) + damage;
      mp.saveGuildRegistry(conn, sid, reg);
    }
    save_feature_state(conn, player_id, "guild_boss", state);

    const extra_res = [{ ResourceTypeSub: 1112, Num: 5000 }];
    const avatar = _safe_grant(conn, player_id, [{ PlayerAttr: extra_res }], ctx);
    return ok({
      BossInfo: {
        BossModelId: fi.BossModelId,
        BossLv: fi.BossLv,
        BossHp: fi.BossHp,
        BossMaxHp: fi.BossMaxHp,
      },
      HurtValue: damage,
      ExtraGetGa: [],
      ExtraGetGameResource: extra_res,
      IsSuccess: "True",
      IsTriggerTrader: 0,
      Statu: 1,
      TargetCsHp: fi.BossHp,
      FightInfo: fi,
    }, avatar);
  }

  if (method === "inspire") {
    fi.InspireBuffOpenState = 1;
    fi.InspireBuffOpenTime = _now();
    fi.InspireNum = integer(get(fi, "InspireNum", 0)) + 1;
    save_feature_state(conn, player_id, "guild_boss", state);
    return ok({
      BossModelId: fi.BossModelId,
      FightCount: fi.FightCount,
      FightInfo: fi,
      InspireBuffOpenState: fi.InspireBuffOpenState,
      InspireBuffOpenTime: fi.InspireBuffOpenTime,
    });
  }

  if (method === "resetfightcount") {
    fi.FightCount = fi.MaxFightCount;
    fi.ResetCount = integer(get(fi, "ResetCount", 0)) + 1;
    save_feature_state(conn, player_id, "guild_boss", state);
    return ok({ FightInfo: fi, FightCount: fi.FightCount });
  }

  if (method === "getranklist") {
    const [ranks, my_rank] = buildSharedBossRanks();
    return ok({ FightInfo: fi, MyRank: my_rank, Rank: rankBundle(ranks) });
  }

  return null;
}

export function _default_pvp_inter_state() {
  return {
    PVPinterInfo: {
      Score: 120,
      Rate: 120,
      Rank: 12,
      Dan: 1,
      Level: 1,
      Lv: 1,
      HistoryMaxLv: 1,
      FightCount: 10,
      MaxFightCount: 10,
      BuyFightCount: 0,
      BuyCount: 0,
      WinCount: 0,
      TotalCount: 0,
      UpingWinCount: 0,
      UpingFailCount: 0,
    },
    PVPinterFightLog: [],
  };
}

export function _normalize_pvp_inter_info(info) {
  if (!Object.hasOwn(info, "Level")) info.Level = 1;
  if (info.TodayWinCount === undefined || info.TodayWinCount === null) {
    info.TodayWinCount = integer(get(info, "WinCount", 0));
  }
  if (!info.WinBox || typeof info.WinBox !== "object") {
    info.WinBox = {};
  }
  let lv = integer(get(info, "Lv", info.Level));
  if (lv > 20 && lv !== 100) lv -= 20;
  if (lv === 100) lv = 8;
  lv = Math.max(1, Math.min(8, lv || 1));
  info.Lv = lv;
  info.Level = lv;
  info.Dan = lv;
  info.HistoryMaxLv = Math.max(lv, integer(get(info, "HistoryMaxLv", lv)));

  if (!Object.hasOwn(info, "Score")) info.Score = 120;
  info.Rate = integer(get(info, "Rate", info.Score));
  info.Score = info.Rate;

  if (!Object.hasOwn(info, "FightCount")) info.FightCount = 10;
  info.MaxFightCount = Math.max(10, integer(get(info, "MaxFightCount", 10)));

  if (!Object.hasOwn(info, "BuyFightCount")) info.BuyFightCount = 0;
  info.BuyCount = integer(get(info, "BuyCount", info.BuyFightCount));
  info.BuyFightCount = info.BuyCount;
  return info;
}

function _pvp_inter_season_info() {
  const now = _now();
  return {
    SeasonId: 1,
    BeginDate: now - 86400,
    EndDate: now + 7 * 86400,
  };
}

export function _handle_pvp_inter(conn, player_id, method, args, ctx) {
  const state = load_feature_state(conn, player_id, "pvp_inter", _default_pvp_inter_state);
  const info = _normalize_pvp_inter_info(state.PVPinterInfo);
  // Cross-server matchmaking: real players across ALL servers (S1 + S2) first, padded with bots
  const realPeers = mp.listRealPlayers(conn, { serverId: null, excludePlayerId: player_id, limit: 25 });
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
      PVPinterFightLog: state.PVPinterFightLog,
      PVPinterInfo: info,
    });
  }

  if (method === "buyfightcount") {
    const count = Math.max(1, _int_arg(args, 0, 1));
    info.FightCount = integer(info.FightCount) + count;
    info.BuyFightCount = integer(get(info, "BuyFightCount", 0)) + count;
    info.BuyCount = info.BuyFightCount;
    save_feature_state(conn, player_id, "pvp_inter", state);
    return ok({ PVPinterInfo: info });
  }

  if (method === "fightformatch") {
    const realHumans = realPeers.filter((p) => !mp.isBotPlayerId(p.PlayerId));
    const matchPool = realHumans.length > 0 ? realHumans : opponents;
    const remainder = _int_arg(args, 0, Math.floor(Math.random() * Math.max(1, matchPool.length))) % matchPool.length;
    const index = remainder < 0 ? remainder + matchPool.length : remainder;
    const target = { ...matchPool[index] };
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
    const isWin = fightPayload.IsWinFight === 1;
    const winInt = isWin ? 1 : 0;
    const scoreDelta = isWin ? 20 : -5;

    const beforeRate = integer(get(info, "Rate", 120));
    const beforeLv = integer(get(info, "Lv", 1));
    if (info.FightCount > 0) info.FightCount -= 1;
    info.TotalCount = integer(get(info, "TotalCount", 0)) + 1;
    if (isWin) {
      info.WinCount = integer(get(info, "WinCount", 0)) + 1;
      info.Rank = Math.max(1, integer(get(info, "Rank", 12)) - 1);
    }
    info.Score = Math.max(100, beforeRate + scoreDelta);
    info.Rate = info.Score;

    mp.recordEnemyAttack(conn, player_id, target.PlayerId, "pvp_inter");

    const logEntry = {
      Id: uuid4(),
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
    state.PVPinterFightLog.unshift(logEntry);
    state.PVPinterFightLog = state.PVPinterFightLog.slice(0, 20);
    save_feature_state(conn, player_id, "pvp_inter", state);

    const avatar = _safe_grant(
      conn, player_id, [{ PlayerAttr: [{ ResourceTypeSub: 1115, Num: isWin ? 20 : 10 }] }], ctx,
    );
    return ok({
      IsWin: winInt,
      IsWinFight: winInt,
      FightResult: winInt,
      PVPinterInfo: info,
      PVPinterFightLog: logEntry,
      TargetInfo: target,
      FightInfo: fightPayload,
    }, avatar);
  }

  if (method === "fightforuping") {
    const reqTargetId = _str_arg(args, 0, "");
    const realHumans = realPeers.filter((p) => !mp.isBotPlayerId(p.PlayerId));
    const matchPool = realHumans.length > 0 ? realHumans : opponents;
    const matched =
      (reqTargetId && opponents.find((o) => String(o.PlayerId) === reqTargetId)) ||
      matchPool[0];
    const target = { ...matched };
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
    const isWin = fightPayload.IsWinFight === 1;
    const winInt = isWin ? 1 : 0;

    if (isWin) {
      info.Dan = integer(get(info, "Dan", 1)) + 1;
      info.Level = integer(get(info, "Level", 1)) + 1;
      info.Lv = info.Level;
      info.UpingWinCount = integer(get(info, "UpingWinCount", 0)) + 1;
    } else {
      info.UpingFailCount = integer(get(info, "UpingFailCount", 0)) + 1;
    }
    const uping_info = {
      IsSucess: isWin ? 2 : 1,
      Status: isWin ? 2 : 1,
      Dan: info.Dan,
      Level: info.Level,
      Lv: info.Lv,
      WinCount: info.UpingWinCount,
      FailCount: get(info, "UpingFailCount", 0),
    };
    save_feature_state(conn, player_id, "pvp_inter", state);
    return ok({
      IsSucess: isWin ? 2 : 1,
      IsWin: winInt,
      IsWinFight: winInt,
      FightResult: winInt,
      TargetInfo: target,
      FightInfo: fightPayload,
      PVPinterInfo: info,
      PVPinterUpingInfo: [uping_info],
    });
  }

  if (method === "getpvpinterfightlog") {
    return ok({
      PVPinterFightLog: state.PVPinterFightLog,
      PVPinterInfo: info,
      TargetInfo: opponents[0],
    });
  }

  return null;
}

export function _default_pvp_inter_shop_state() {
  return {
    BuyShopInfo: [
      {
        ShopId: 1,
        GoodsModelId: 16030006,
        ResourceTypeSub: 1603,
        Price: 50,
        Num: 0,
        MaxNum: 10,
      },
      {
        ShopId: 2,
        GoodsModelId: 16050016,
        ResourceTypeSub: 1605,
        Price: 100,
        Num: 0,
        MaxNum: 10,
      },
    ],
  };
}

export function _handle_pvp_inter_shop(conn, player_id, method, args, ctx) {
  const state = load_feature_state(conn, player_id, "pvp_inter_shop", _default_pvp_inter_shop_state);
  const items = state.BuyShopInfo;

  if (method === "shopinfo") return ok({ BuyShopInfo: items });

  if (method === "buyshop") {
    const shop_id = _int_arg(args, 0, 1);
    const count = Math.max(1, _int_arg(args, 1, 1));
    const chosen = items.find((item) => integer(item.ShopId) === shop_id) ?? items[0];
    chosen.Num = integer(chosen.Num) + count;
    save_feature_state(conn, player_id, "pvp_inter_shop", state);

    const avatar = _safe_grant(conn, player_id, [{
      Goods: [{
        ResourceTypeSub: chosen.ResourceTypeSub,
        GoodsModelId: chosen.GoodsModelId,
        Num: count,
      }],
    }], ctx);
    return ok({ BuyShopInfo: items }, avatar);
  }

  return null;
}

export function _default_pvp_top_state() {
  const fixtures = rank_fixtures();
  const report_id = "top-report-001";
  return {
    IsOpen: 1,
    LastPvpinterTop: {
      Season: 1,
      Champion: fixtures[0],
    },
    FightInfo: [{
      BattleReportId: report_id,
      Round: 1,
      GroupId: 1,
      PlayerA: fixtures[0],
      PlayerB: fixtures[1],
      WinnerId: fixtures[0].PlayerId,
      BattleTime: _now() - 120,
    }],
    PVPinterTopBetInfo: {
      IsBet: 0,
      BetPlayerId: "",
      BetNum: 0,
      IsReward: 0,
      IsWin: 0,
    },
    BattleReport: {
      BattleReportId: report_id,
      BattleTime: _now() - 120,
      IsWin: 1,
      WinPlayerId: fixtures[0].PlayerId,
      Rounds: [],
    },
    Strong: fixtures.slice(0, 4),
  };
}
