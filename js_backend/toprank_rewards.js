import * as mp from "./multiplayer_store.js";
import * as admin_engine from "./admin_engine.js";
import { confirmedPaidVnd } from "./first_charge.js";
import { recordError } from "./error_log.js";

// Top Nạp chỉ tính các đơn nạp thật từ mức này trở lên (đơn nhỏ hơn và quà admin tặng không tính)
const TOPRANK_MIN_ORDER_VND = 10000;
import { nowTs } from "./runtime_env.js";
import { nextNumericEntityId } from "./seq_id.js";

const FEATURE = "toprank_campaigns";
const MAX_RANK = 100;
const CATEGORIES = {
  level: "Cấp Độ",
  fap: "Lực Chiến",
  charge: "Nạp",
};

const GOLD = 1112;       // Vàng
const ITEM = 1605;       // Vật phẩm (ModelId = ID vật phẩm)
const DAN_CHUYEN_SINH = 16050065;
const DA_DOT_PHA = 16050001;

function makeTier(from, to, diamonds, gold = 0, itemId = 0, itemCount = 0) {
  const resources = [];
  if (diamonds > 0) resources.push({ ResourceTypeSub: 1111, ModelId: 0, Count: diamonds });
  if (gold > 0) resources.push({ ResourceTypeSub: GOLD, ModelId: 0, Count: gold });
  if (itemId && itemCount > 0) resources.push({ ResourceTypeSub: ITEM, ModelId: itemId, Count: itemCount });
  return { from, to, resources };
}

// Quà mặc định: KC theo yêu cầu admin + Vàng + vật phẩm (admin có thể sửa trong giao diện)
export const CHARGE_MIN_VND = [[1,500000],[2,300000],[3,200000],[5,150000],[10,100000],[100,50000]];

export function fillChargeMins(tiers) {
  const copy = JSON.parse(JSON.stringify(tiers || {}));
  if (!Array.isArray(copy.charge)) return copy;
  copy.charge = copy.charge.map((tier) => {
    if (tier.minVnd !== undefined && tier.minVnd !== null && tier.minVnd !== "") {
      return tier;
    }
    const match = CHARGE_MIN_VND.find(([toRank]) => toRank >= tier.from);
    return {
      ...tier,
      minVnd: match ? match[1] : 0,
    };
  });
  return copy;
}

export const DEFAULT_TIERS = fillChargeMins({
  level: [
    makeTier(1, 1, 50_000, 30_000_000, DAN_CHUYEN_SINH, 100),
    makeTier(2, 2, 40_000, 20_000_000, DAN_CHUYEN_SINH, 60),
    makeTier(3, 3, 30_000, 15_000_000, DAN_CHUYEN_SINH, 40),
    makeTier(4, 4, 20_000, 8_000_000, DA_DOT_PHA, 20),
    makeTier(5, 10, 10_000, 8_000_000, DA_DOT_PHA, 20),
    makeTier(11, 20, 0, 4_000_000),
  ],
  fap: [
    makeTier(1, 1, 50_000, 30_000_000, DAN_CHUYEN_SINH, 100),
    makeTier(2, 2, 40_000, 20_000_000, DAN_CHUYEN_SINH, 60),
    makeTier(3, 3, 30_000, 15_000_000, DAN_CHUYEN_SINH, 40),
    makeTier(4, 4, 20_000, 8_000_000, DA_DOT_PHA, 20),
    makeTier(5, 10, 10_000, 8_000_000, DA_DOT_PHA, 20),
    makeTier(11, 20, 0, 4_000_000),
  ],
  charge: [
    makeTier(1, 1, 100_000, 50_000_000, DAN_CHUYEN_SINH, 200),
    makeTier(2, 2, 70_000, 30_000_000, DAN_CHUYEN_SINH, 120),
    makeTier(3, 3, 50_000, 20_000_000, DAN_CHUYEN_SINH, 80),
    makeTier(4, 5, 40_000, 10_000_000, DA_DOT_PHA, 30),
    makeTier(6, 10, 25_000, 10_000_000, DA_DOT_PHA, 30),
  ],
});

function readInt(value, fallback = NaN) {
  if (typeof value !== "number" && typeof value !== "string") return fallback;
  if (typeof value === "string" && !value.trim()) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : fallback;
}

function currentServerId() {
  return Math.max(0, readInt(admin_engine.getEventServerContext(), 0));
}

function mondayStartVn(sec) {
  const vn = sec + 7 * 3600;
  const day = Math.floor(vn / 86400);
  const weekday = ((day + 4) % 7 + 7) % 7;
  const daysSinceMonday = (weekday + 6) % 7;
  return (day - daysSinceMonday) * 86400 - 7 * 3600;
}

function normalizeTiers(tiers) {
  if (!tiers || typeof tiers !== "object" || Array.isArray(tiers)) {
    throw new Error("Các mốc quà Đua Top không hợp lệ.");
  }

  const normalized = {};
  for (const [key, label] of Object.entries(CATEGORIES)) {
    const entries = tiers[key] === undefined ? [] : tiers[key];
    if (!Array.isArray(entries)) {
      throw new Error(`Các mốc quà Top ${label} phải là một danh sách.`);
    }

    normalized[key] = entries.map((tier) => {
      const from = readInt(tier?.from);
      const to = readInt(tier?.to);
      if (!Number.isFinite(from) || !Number.isFinite(to)
          || from < 1 || from > to || to > MAX_RANK) {
        throw new Error(`Mốc Top ${label} phải nằm trong hạng 1 đến ${MAX_RANK}.`);
      }
      if (!Array.isArray(tier.resources)) {
        throw new Error(`Phần thưởng Top ${label} phải là một danh sách.`);
      }
      const resObj = {
        from,
        to,
        resources: admin_engine.normalizeResourceList(
          tier.resources.map((resource) => ({ ...resource })),
        ),
      };
      if (key === "charge") {
        if (tier.minVnd !== undefined && tier.minVnd !== null && tier.minVnd !== "") {
          const mv = readInt(tier.minVnd);
          if (!Number.isFinite(mv) || mv < 0 || mv > 1e12) {
            throw new Error(`Mức nạp tối thiểu Top Nạp phải là số nguyên từ 0 đến 1000000000000.`);
          }
          resObj.minVnd = mv;
        }
      }
      return resObj;
    }).sort((a, b) => a.from - b.from);

    let previousTo = 0;
    for (const { from, to } of normalized[key]) {
      if (from <= previousTo) {
        throw new Error(`Các mốc hạng Top ${label} không được chồng lấn.`);
      }
      previousTo = to;
    }
  }
  return normalized;
}

export function getTopRankCampaigns(conn) {
  const state = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, () => ({ list: [] }));
  return Array.isArray(state?.list) ? state.list : [];
}

const _rewardMetaCache = new Map();
function lookupRewardMeta(rts, id) {
  const cacheKey = `${rts}:${id}`;
  if (_rewardMetaCache.has(cacheKey)) return _rewardMetaCache.get(cacheKey);
  let meta = { name: id > 0 ? `Vật phẩm #${id}` : `Tài nguyên #${rts}`, iconUrl: "/public/res/ui/dj_50001.png" };
  try {
    const rows = admin_engine.searchCatalog("all", id > 0 ? String(id) : "", 600) || [];
    const hit = rows.find((x) => Number(x.id) === id && Number(x.rts) === rts)
      || (id > 0 ? rows.find((x) => Number(x.id) === id) : null);
    if (hit) meta = { name: String(hit.name || meta.name), iconUrl: String(hit.iconUrl || meta.iconUrl) };
  } catch {}
  if (id === 0) {
    const names = { 1111: "Kim Cương", 1112: "Vàng" };
    meta = { name: names[rts] || meta.name, iconUrl: `/public/res/ui/db_${rts}.png` };
  }
  _rewardMetaCache.set(cacheKey, meta);
  return meta;
}

export function getPublicTopRank(conn, limit = 10, playerIds = []) {
  let campaign = null;
  for (const entry of getTopRankCampaigns(conn)) {
    if (entry.status === "pending" && (!campaign || entry.endSec > campaign.endSec)) {
      campaign = entry;
    }
  }
  if (!campaign) return { ok: true, campaign: null };

  const rankings = computeTopRankings(conn, campaign, playerIds.length ? 100000 : limit);
  const publicLimit = Math.max(0, readInt(limit, 20));
  const tiers = {};
  for (const key of Object.keys(CATEGORIES)) {
    tiers[key] = [];
    for (const tier of campaign.tiers?.[key] || []) {
      const resource = tier.resources?.find((r) => r.ResourceTypeSub === 1111);
      // Quà ngoài KC rút gọn thành nhãn để trang chủ hiển thị
      const extra = (tier.resources || []).filter((r) => r.ResourceTypeSub !== 1111).map((r) => {
        const n = Number(r.Count ?? r.Num ?? 0).toLocaleString("vi-VN");
        if (Number(r.ResourceTypeSub) === GOLD) return `${n} Vàng`;
        if (Number(r.ModelId) === DAN_CHUYEN_SINH) return `${n} Đan Chuyển Sinh`;
        if (Number(r.ModelId) === DA_DOT_PHA) return `${n} Đá Đột Phá`;
        return `${n} vật phẩm`;
      });
      // Danh sách quà có tên + icon để trang chủ hiển thị dạng ô vật phẩm
      const items = (tier.resources || []).map((r) => {
        const rts = Number(r.ResourceTypeSub) || 0;
        const id = Number(r.ModelId) || 0;
        const meta = lookupRewardMeta(rts, id);
        return { rts, id, count: Number(r.Count ?? r.Num ?? 0), name: meta.name, iconUrl: meta.iconUrl };
      });
      if (resource || extra.length) {
        const tierObj = { from: tier.from, to: tier.to, kc: resource?.Count ?? 0, extra, items };
        if (key === "charge") {
          tierObj.minVnd = tier.minVnd ?? 0;
        }
        tiers[key].push(tierObj);
      }
    }
  }

  let mine;
  if (playerIds.length) {
    const characters = playerIds.map((player) => ({
      playerId: String(player?.playerId ?? player),
      name: player?.name ?? "",
      level: null,
      fap: null,
      charge: null,
    }));
    const byId = new Map(characters.map((character) => [character.playerId, character]));

    // Chỉ giữ hạng và giá trị của nhân vật thuộc tài khoản.
    for (const [key, entries] of Object.entries(rankings)) {
      for (const { playerId, rank, name, value, diamonds, giftRank } of entries) {
        const character = byId.get(playerId);
        if (!character) continue;
        character.name = name || character.name;
        if (key === "charge") {
          character[key] = { rank, giftRank: giftRank ?? 0, value: diamonds ?? 0 };
        } else {
          character[key] = { rank, value };
        }
      }
    }
    mine = characters.map(({ playerId }) => byId.get(playerId));
  }

  return {
    ok: true,
    serverId: currentServerId(),
    ...(mine ? { mine } : {}),
    campaign: {
      name: campaign.name,
      startSec: campaign.startSec,
      endSec: campaign.endSec,
      tiers,
      standings: {
        level: rankings.level.slice(0, publicLimit).map(({ rank, name, value }) => ({ rank, name, value })),
        fap: rankings.fap.slice(0, publicLimit).map(({ rank, name, value }) => ({ rank, name, value })),
        charge: rankings.charge.slice(0, publicLimit).map(({ rank, giftRank, name, value, diamonds }) => ({ rank, giftRank: giftRank ?? 0, name, value: diamonds ?? 0 })),
      },
    },
  };
}

function saveCampaigns(conn, list) {
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, FEATURE, { list });
}

function findCampaignIndex(list, id) {
  const index = list.findIndex((campaign) => campaign.id === String(id));
  if (index < 0) throw new Error("Không tìm thấy chiến dịch Đua Top.");
  return index;
}

export function saveTopRankCampaign(conn, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Dữ liệu chiến dịch Đua Top không hợp lệ.");
  }

  const list = getTopRankCampaigns(conn).slice();
  const editing = body.id !== undefined;
  const index = editing ? findCampaignIndex(list, body.id) : -1;
  const previous = list[index];
  if (previous && previous.status !== "pending") {
    throw new Error("Chỉ có thể sửa chiến dịch Đua Top đang chờ kết toán.");
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) throw new Error("Tên chiến dịch Đua Top không được để trống.");

  const startSec = readInt(body.startSec);
  const endSec = readInt(body.endSec);
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)
      || endSec <= 0 || startSec >= endSec) {
    throw new Error("Thời điểm kết thúc phải lớn hơn 0 và sau thời điểm bắt đầu.");
  }

  const minChargeVnd = body.minChargeVnd === undefined
    ? (previous?.minChargeVnd ?? 1)
    : readInt(body.minChargeVnd);
  if (!Number.isFinite(minChargeVnd) || minChargeVnd < 0) {
    throw new Error("Mức nạp tối thiểu phải là số nguyên không âm.");
  }

  const repeatDays = body.repeatDays === undefined
    ? (previous?.repeatDays ?? 0)
    : body.repeatDays;
  if (!Number.isInteger(repeatDays) || repeatDays < 0 || repeatDays > 30) {
    throw new Error("Số ngày lặp phải là số nguyên từ 0 đến 30.");
  }

  const serverId = previous?.serverId ?? currentServerId();
  const overlaps = list.some((campaign, otherIndex) => (
    otherIndex !== index
    && campaign.status === "pending"
    && campaign.serverId === serverId
    && startSec < campaign.endSec
    && campaign.startSec < endSec
  ));
  if (overlaps) {
    throw new Error("Đã có chiến dịch Đua Top đang chờ kết toán trùng thời gian trên máy chủ này.");
  }

  const tiers = normalizeTiers(
    body.tiers === undefined ? (previous?.tiers ?? DEFAULT_TIERS) : body.tiers,
  );
  const campaign = {
    id: previous?.id ?? String(nextNumericEntityId("88")),
    name,
    startSec,
    endSec,
    serverId,
    tiers,
    minChargeVnd,
    repeatDays,
    status: "pending",
    settledAt: null,
    result: null,
  };

  if (editing) list[index] = campaign;
  else list.push(campaign);
  saveCampaigns(conn, list);
  return campaign;
}

export function deleteTopRankCampaign(conn, id) {
  const list = getTopRankCampaigns(conn).slice();
  const index = findCampaignIndex(list, id);
  if (list[index].status !== "pending") {
    throw new Error("Chỉ có thể xóa chiến dịch Đua Top đang chờ kết toán.");
  }
  list.splice(index, 1);
  saveCampaigns(conn, list);
  return list;
}

function getEligiblePlayerId(row) {
  const playerId = String(row.player_id ?? row[0] ?? "");
  if (!playerId || mp.isBotPlayerId(playerId) || mp.isHostedGuestPlayerId(playerId) || mp.isQaPlayerId(playerId)) {
    return null;
  }
  return playerId;
}

function comparePlayerIds(a, b) {
  if (a.playerId < b.playerId) return -1;
  if (a.playerId > b.playerId) return 1;
  return 0;
}

function rankPlayers(players, limit, getValue) {
  return players.slice(0, limit).map((player, index) => ({
    rank: index + 1,
    playerId: player.playerId,
    name: player.name,
    value: getValue(player),
    ...(player.diamonds !== undefined ? { diamonds: player.diamonds } : {}),
  }));
}

// Hạng quà thực nhận của Top Nạp: mốc cao nhất từ hạng của mình trở xuống mà tổng nạp đạt mức tối thiểu (0 = không có quà)
export function assignGiftRanks(entries, tiers) {
  for (const entry of entries) {
    let r = entry.rank;
    let giftRank = 0;
    while (true) {
      const tier = (tiers || []).find((t) => t.from <= r && r <= t.to);
      if (!tier) {
        giftRank = 0;
        break;
      }
      const minV = tier.minVnd || 0;
      if (minV <= entry.value) {
        giftRank = r;
        break;
      } else {
        r = tier.to + 1;
      }
    }
    entry.giftRank = giftRank;
  }
}

export function computeTopRankings(conn, campaign, limit = 20) {
  const rankings = { level: [], fap: [], charge: [] };
  const count = Math.max(0, readInt(limit, 20));
  if (!count) return rankings;

  const serverId = readInt(campaign.serverId, 0);
  const params = serverId > 0 ? [serverId] : [];
  const playerFilter = serverId > 0 ? " WHERE server_id = ?" : "";
  const rows = conn.execute(
    `SELECT player_id, player_name, lv, exp, fap FROM players${playerFilter}`,
    params,
  ).fetchall();

  const players = [];
  for (const row of rows) {
    const playerId = getEligiblePlayerId(row);
    if (!playerId) continue;
    players.push({
      playerId,
      name: String(row.player_name ?? row[1] ?? ""),
      lv: readInt(row.lv ?? row[2], 0),
      exp: readInt(row.exp ?? row[3], 0),
      fap: readInt(row.fap ?? row[4], 0),
    });
  }

  players.sort((a, b) => b.lv - a.lv || b.exp - a.exp || comparePlayerIds(a, b));
  rankings.level = rankPlayers(players, count, (player) => player.lv);

  players.sort((a, b) => b.fap - a.fap || comparePlayerIds(a, b));
  rankings.fap = rankPlayers(players, count, (player) => player.fap);

  const minChargeVnd = readInt(campaign.minChargeVnd, 1);
  const chargeFilter = serverId > 0 ? " WHERE p.server_id = ?" : "";
  const chargeRows = conn.execute(
    `SELECT p.player_id, p.player_name, s.data_json
     FROM players AS p
     LEFT JOIN player_feature_state AS s
       ON s.player_id = p.player_id AND s.feature = 'player_charge_events'${chargeFilter}`,
    params,
  ).fetchall();

  const chargedPlayers = [];
  for (const row of chargeRows) {
    const playerId = getEligiblePlayerId(row);
    if (!playerId) continue;

    // Người chơi thiếu lịch sử nạp hoặc có JSON lỗi được tính là nạp 0.
    let state = {};
    const dataJson = row.data_json ?? row[2];
    if (typeof dataJson === "string" && dataJson.trim()) {
      try {
        const parsed = JSON.parse(dataJson);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          state = parsed;
        }
      } catch {
        state = {};
      }
    }

    let value = 0;
    for (const order of Array.isArray(state.OrderHistory) ? state.OrderHistory : []) {
      if (order?.Status !== 1) continue;
      const time = readInt(order.ConfirmedAt, 0) || readInt(order.CreatedAt, 0);
      if (time < campaign.startSec || time > campaign.endSec) continue;
      const paid = confirmedPaidVnd(order);
      if (paid >= TOPRANK_MIN_ORDER_VND) value += paid;
    }
    if (value > 0 && value >= minChargeVnd) {
      // Số KC đã nạp trong kỳ (tổng KC các đơn đã xác nhận), chỉ để hiển thị
      let diamonds = 0;
      for (const order of Array.isArray(state.OrderHistory) ? state.OrderHistory : []) {
        if (order?.Status !== 1) continue;
        const time = readInt(order.ConfirmedAt, 0) || readInt(order.CreatedAt, 0);
        if (time < campaign.startSec || time > campaign.endSec) continue;
        if (confirmedPaidVnd(order) < TOPRANK_MIN_ORDER_VND) continue;
        diamonds += readInt(order.TotalDiamond, readInt(order.BaseDiamond, 0) + readInt(order.BonusDiamond, 0));
      }
      chargedPlayers.push({
        playerId,
        name: String(row.player_name ?? row[1] ?? ""),
        value,
        diamonds,
      });
    }
  }

  // Top Nạp xếp theo KC đã nạp (tiền VND chỉ để phân thắng bại khi bằng KC)
  chargedPlayers.sort((a, b) => b.diamonds - a.diamonds || b.value - a.value || comparePlayerIds(a, b));
  rankings.charge = rankPlayers(chargedPlayers, count, (player) => player.value);
  assignGiftRanks(rankings.charge, campaign.tiers?.charge || []);
  return rankings;
}

export function settleTopRankCampaign(conn, id, nowSec = nowTs(), { force = false } = {}) {
  const list = getTopRankCampaigns(conn).slice();
  const index = findCampaignIndex(list, id);
  const campaign = list[index];
  if (campaign.status !== "pending") {
    throw new Error("Chiến dịch Đua Top đã kết toán và bị khóa, không thể gửi quà lần nữa.");
  }

  const settledAt = readInt(nowSec);
  if (!Number.isFinite(settledAt)) throw new Error("Thời điểm kết toán không hợp lệ.");
  if (!force && settledAt < campaign.endSec) return campaign;

  const tiers = normalizeTiers(campaign.tiers);
  const limit = Math.max(0, ...Object.values(tiers).flatMap(
    (entries) => entries.map((tier) => tier.to),
  ));
  const rankings = computeTopRankings(conn, campaign, limit);
  const settled = { ...campaign, tiers, status: "settled", settledAt };

  // Lưu trạng thái trước khi gửi để lần gọi sau không phát quà trùng.
  list[index] = settled;
  saveCampaigns(conn, list);

  const result = { level: [], fap: [], charge: [], delivered: 0 };
  for (const [key, label] of Object.entries(CATEGORIES)) {
    for (const entry of rankings[key]) {
      const { rank, playerId, name, value, giftRank: rawGiftRank } = entry;
      const effectiveRank = key === "charge" ? (rawGiftRank !== undefined ? rawGiftRank : rank) : rank;
      if (key === "charge" && effectiveRank === 0) continue;
      const tier = tiers[key].find(({ from, to }) => from <= effectiveRank && effectiveRank <= to);
      if (!tier) continue;

      const shown = key === "charge" ? `${entry.diamonds ?? 0} KC` : value;
      let content = `Chúc mừng bạn đạt hạng ${rank} ${label} (${name} - ${shown}) trong sự kiện Đua Top. Quà đã vào Khu Quà.`;
      if (key === "charge" && effectiveRank !== rank) {
        content = `Chúc mừng bạn đạt hạng ${rank} Nạp (${name} - ${shown}) trong sự kiện Đua Top. Tổng nạp chưa đủ mức của hạng ${rank} nên bạn nhận quà hạng ${effectiveRank}. Quà đã vào Khu Quà.`;
      }
      try {
        admin_engine.sendRewardMail(conn, {
          target: playerId,
          mode: "add",
          title: `Quà Top ${label} - Hạng ${rank}`,
          content,
          resources: tier.resources,
        });
        // Lưu cả quà thực gửi để đối soát/khiếu nại sau này.
        result[key].push({ ...entry, resources: tier.resources, deliveredAt: settledAt });
        result.delivered += 1;
      } catch (error) {
        console.warn(`Lỗi gửi quà Đua Top ${id}, Top ${label}, hạng ${rank}, người chơi ${playerId}:`, error);
        recordError({ kind: "sot_thuong", playerId: String(playerId), source: "Đua Top", message: `Không gửi được quà Top ${label}`, detail: { chien_dich: id, hang: rank, qua: tier.resources, loi: error?.message || String(error) } });
      }
    }
  }

  const completed = { ...settled, result };
  const latest = getTopRankCampaigns(conn).slice();
  latest[findCampaignIndex(latest, id)] = completed;
  saveCampaigns(conn, latest);

  if (completed.repeatDays > 0) {
    try {
      const periodSec = completed.repeatDays * 86400;
      let endSec = completed.endSec + periodSec;
      if (endSec <= settledAt) {
        const skippedPeriods = Math.floor((settledAt - endSec) / periodSec) + 1;
        endSec += skippedPeriods * periodSec;
      }

      const startSec = endSec - periodSec;
      const campaigns = getTopRankCampaigns(conn).slice();
      const alreadyScheduled = campaigns.some((campaign) => (
        campaign.status === "pending"
        && campaign.serverId === completed.serverId
        && campaign.startSec === startSec
        && campaign.endSec === endSec
      ));
      if (!alreadyScheduled) {
        campaigns.push({
          id: String(nextNumericEntityId("88")),
          name: completed.name,
          serverId: completed.serverId,
          tiers: fillChargeMins(completed.tiers),
          minChargeVnd: completed.minChargeVnd,
          repeatDays: completed.repeatDays,
          status: "pending",
          settledAt: null,
          result: null,
          startSec,
          endSec,
        });
        saveCampaigns(conn, campaigns);
      }
    } catch (error) {
      console.warn(`Lỗi tạo kỳ Đua Top kế tiếp cho chiến dịch ${id}:`, error);
    }
  }

  return completed;
}

export function bootstrapWeeklyTopRank(conn, nowSec = nowTs()) {
  const feature = "toprank_bootstrap";
  const state = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, feature, () => ({ done: false }));
  if (state.done) return null;

  const campaigns = getTopRankCampaigns(conn);
  if (campaigns.length > 0) {
    mp.saveSharedState(conn, mp.GLOBAL_SCOPE, feature, { done: true });
    return null;
  }

  const timestamp = readInt(nowSec);
  if (!Number.isFinite(timestamp)) throw new Error("Thời điểm khởi tạo Đua Top không hợp lệ.");

  const startSec = mondayStartVn(timestamp);
  const endSec = startSec + 7 * 86400;

  const campaign = {
    id: String(nextNumericEntityId("88")),
    name: "Đua Top Tuần",
    serverId: currentServerId(),
    tiers: normalizeTiers(DEFAULT_TIERS),
    minChargeVnd: 1,
    repeatDays: 7,
    status: "pending",
    settledAt: null,
    result: null,
    startSec,
    endSec,
  };

  saveCampaigns(conn, [campaign]);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, feature, { done: true });
  return campaign;
}

export function alignWeeklyTopRankToMonday(conn, nowSec = nowTs()) {
  const feature = "toprank_monday_aligned";
  const state = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, feature, () => ({ done: false }));
  if (state.done) return 0;

  const timestamp = readInt(nowSec);
  if (!Number.isFinite(timestamp)) throw new Error("Thời điểm chỉnh lịch Đua Top không hợp lệ.");

  const startSec = mondayStartVn(timestamp);
  const endSec = startSec + 7 * 86400;
  const serverId = currentServerId();
  let changed = 0;
  const campaigns = getTopRankCampaigns(conn).map((campaign) => {
    if (campaign.status !== "pending" || campaign.repeatDays !== 7
        || (campaign.serverId !== 0 && campaign.serverId !== serverId)
        || (campaign.startSec === startSec && campaign.endSec === endSec)) {
      return campaign;
    }
    changed += 1;
    return { ...campaign, startSec, endSec };
  });

  if (changed > 0) saveCampaigns(conn, campaigns);
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, feature, { done: true });
  return changed;
}

// Nâng bảng quà cũ (chỉ KC theo mặc định đầu tiên) lên bảng mặc định mới (KC + Vàng + vật phẩm).
// Chỉ đổi chiến dịch đang chờ mà bảng quà KHỚP CHÍNH XÁC mặc định cũ, nên không ghi đè bảng admin đã tự sửa.
const LEGACY_KC_TIERS = {
  level: [[1, 1, 50_000], [2, 2, 40_000], [3, 3, 30_000], [4, 4, 20_000], [5, 10, 10_000]],
  fap: [[1, 1, 50_000], [2, 2, 40_000], [3, 3, 30_000], [4, 4, 20_000], [5, 10, 10_000]],
  charge: [[1, 1, 100_000], [2, 2, 70_000], [3, 3, 50_000], [4, 5, 40_000], [6, 10, 25_000]],
};

function isLegacyKcTiers(tiers) {
  return Object.entries(LEGACY_KC_TIERS).every(([key, expected]) => {
    const list = tiers?.[key];
    return Array.isArray(list) && list.length === expected.length && list.every((tier, i) => {
      const [from, to, kc] = expected[i];
      const resources = tier?.resources;
      return tier.from === from && tier.to === to && Array.isArray(resources) && resources.length === 1
        && Number(resources[0].ResourceTypeSub) === 1111 && Number(resources[0].Count ?? resources[0].Num) === kc;
    });
  });
}

export function upgradeLegacyTopRankTiers(conn) {
  const campaigns = getTopRankCampaigns(conn);
  let changed = 0;
  const next = campaigns.map((campaign) => {
    if (campaign.status !== "pending" || !isLegacyKcTiers(campaign.tiers)) return campaign;
    changed += 1;
    return { ...campaign, tiers: normalizeTiers(DEFAULT_TIERS) };
  });
  if (changed > 0) saveCampaigns(conn, next);
  return changed;
}

// Kiểm tra xem có chiến dịch Đua Top nào đến hạn kết toán hay không
export function hasDueTopRankCampaigns(conn, nowSec = nowTs()) {
  const timestamp = readInt(nowSec);
  if (!Number.isFinite(timestamp)) return false;
  try {
    const campaigns = getTopRankCampaigns(conn).slice();
    const dueCampaigns = campaigns.filter(
      (campaign) =>
        campaign &&
        campaign.status === "pending" &&
        Number.isFinite(campaign.endSec) &&
        campaign.endSec <= timestamp &&
        campaign.autoSettle !== false &&
        (campaign.serverId === 0 || campaign.serverId === currentServerId())
    );
    return dueCampaigns.length > 0;
  } catch (error) {
    console.warn("[TopRank] Không kiểm tra được kỳ đến hạn:", error);
    return false;
  }
}

// Tự động kết toán chiến dịch Đua Top khi tới endSec (00:00 giờ VN) trừ khi campaign.autoSettle === false; admin vẫn có thể kết toán thủ công.
export function settleDueTopRankCampaigns(conn, nowSec = nowTs()) {
  const timestamp = readInt(nowSec);
  try {
    upgradeLegacyTopRankTiers(conn);
  } catch (error) {
    console.warn("Lỗi nâng bảng quà Đua Top:", error);
  }
  try {
    alignWeeklyTopRankToMonday(conn, timestamp);
  } catch (error) {
    console.warn("Lỗi chỉnh lịch Đua Top Tuần về thứ hai:", error);
  }
  try {
    bootstrapWeeklyTopRank(conn, timestamp);
  } catch (error) {
    console.warn("Lỗi khởi tạo chiến dịch Đua Top Tuần:", error);
  }

  const settled = [];
  if (Number.isFinite(timestamp)) {
    try {
      const campaigns = getTopRankCampaigns(conn).slice();
      const dueCampaigns = campaigns
        .filter(
          (campaign) =>
            campaign &&
            campaign.status === "pending" &&
            Number.isFinite(campaign.endSec) &&
            campaign.endSec <= timestamp &&
            campaign.autoSettle !== false &&
            (campaign.serverId === 0 || campaign.serverId === currentServerId())
        )
        .sort((a, b) => a.endSec - b.endSec)
        .slice(0, 5);

      for (const campaign of dueCampaigns) {
        try {
          settleTopRankCampaign(conn, campaign.id, timestamp);
          settled.push(campaign.id);
        } catch (error) {
          console.warn(`Lỗi tự động kết toán Đua Top ${campaign.id}:`, error);
        }
      }
    } catch (error) {
      console.warn("Lỗi xử lý danh sách kết toán Đua Top:", error);
    }
  }

  return { settled };
}
