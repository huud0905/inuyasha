// Tổng hợp nguồn nhận cho từng vật phẩm từ các bảng config (chỉ các trường "sản xuất/thưởng", không lấy trường "giá/tiêu hao").
// Chỉ trả về danh sách tên nguồn đã sắp xếp theo ưu tiên, dùng cho trang Hướng Dẫn web.
import fs from "node:fs";
import path from "node:path";

// Lấy mọi object lá (dòng) trong items, kể cả bảng lồng (key nhiều tầng)
function rows(j) {
  const res = [];
  const walk = (o, depth) => {
    if (!o || typeof o !== "object" || depth > 4) return;
    const vals = Array.isArray(o) ? o : Object.values(o);
    if (!Array.isArray(o) && vals.some((v) => v === null || typeof v !== "object")) {
      res.push(o);
      return;
    }
    for (const v of vals) walk(v, depth + 1);
  };
  if (j && j.items) walk(j.items, 0);
  return res;
}

// Nguồn chung theo loại (luôn nối thêm ở cuối, để không bao giờ trống)
const EVENT = "Sự kiện, Nạp & Giftcode (xem mục Sự Kiện trên trang chủ)";
const BY_TYPE = {
  1501: ["Chiêu Mộ Giới Hạn"],
  1505: ["Nguồn Sủng Vật"],
  1507: ["Săn Thú Tổ Đội"],
  1614: ["Nguồn Sủng Vật"],
};

// Sách kỹ năng thú học được (mã ...42 đến ...47, số cuối là cấp): nguồn thật, thay cho bảng shop cũ không còn dùng
export function petBookSources(id) {
  const n = id % 100;
  if (Math.floor(id / 10000) !== 1614 || n < 42 || n > 47) return null;
  const lv = n - 40;
  if (lv <= 3) return ["Shop Sủng Vật (từ 18/1/2027)"];
  if (lv === 4) return ["Đại Yêu Giáng Thế (hạng 4-30, hoặc top 3 trong máy chủ, từ 18/1/2027)", "Nhiệm Vụ Hội (mốc áp chót mỗi tuần, từ 18/1/2027)"];
  if (lv === 5) return ["Đại Yêu Giáng Thế (hạng 1-3, từ 18/1/2027)", "Nhiệm Vụ Hội (mốc cao nhất mỗi tuần, từ 18/1/2027)"];
  return ["Quà sự kiện"];
}

export function buildGoodsSources(root) {
  const cfgDir = path.join(root, "src/data/Config");
  const load = (t) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(cfgDir, t + ".json"), "utf8").replace(/^\uFEFF/, ""));
    } catch {
      return null;
    }
  };

  const lang = new Map();
  for (const line of fs.readFileSync(path.join(root, "public/src/Language.lua"), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\["(.*)"\] = "(.*)",\s*$/);
    if (m) lang.set(m[1], m[2]);
  }
  const TR = (zh, vi) => vi || lang.get(zh) || zh;

  const goodsRows = rows(load("GoodsModel"));
  const goods = new Map(goodsRows.map((g) => [g.ID, g]));
  const ids = (v) => (String(v ?? "").match(/\b1[56]\d{6}\b/g) || []).map(Number).filter((x) => goods.has(x));

  const map = new Map(); // id -> Map(name -> prio)
  function add(id, name, prio = 50) {
    if (!goods.has(id) || !name) return;
    let m = map.get(id);
    if (!m) map.set(id, (m = new Map()));
    if (!m.has(name) || prio < m.get(name)) m.set(name, prio);
  }

  // [bảng, [trường sản xuất], nhãn, độ ưu tiên]
  const SRC = [
    ["NightmareNodeDropModel", ["modelID"], TR("噩梦副本", "Ải Ác Mộng"), 12],
    ["NightmareChapterBoxRelation", ["outputResource"], "Rương chương Ác Mộng", 13],
    ["BattleRoadBoxRelation", ["outputResource"], "Rương dọc đường Phiêu Lưu", 14],
    ["BattleChapterBoxRelation", ["outputResource"], "Rương sao chương Phiêu Lưu", 15],
    ["TeambattleNodeModel", ["fightRewards", "firstReward"], "Phó Bản Tổ Đội", 20],
    ["TeambattleHoldDropoddsRelation", ["dropResource"], "Trấn thủ Phó Bản Tổ Đội", 21],
    ["ExploreRewardNumsRelation", ["rewards"], TR("寻玉", "Tầm Ngọc"), 22],
    ["GgzjBoxRewardRelation", ["reward"], "Kho Vàng (rương)", 23],
    ["GgzjRewardViewModel", ["modelID"], "Kho Vàng", 23],
    ["XxbzModel", ["extraOutput", "rewardModelID"], TR("神秘宝藏", "Kho Báu Thần Bí"), 24],
    ["BddRewardStarsRelation", ["reward"], "Rương sao Huyết Chiến Yêu Vực", 25],
    ["GuildFbPointsRelation", ["reward"], "Phụ Bản Công Hội (điểm)", 26],
    ["GoddomainWinnerboxRelation", ["rewards"], "Rương thắng Thần Vực Tranh Bá", 27],
    ["PvpinterWinBoxModel", ["reward"], "Rương thắng Đấu Liên Server", 28],
    ["PvpinterTopRewardRelation", ["reward"], "Xếp hạng Đấu Liên Server", 29],
    ["PetoutBoxModel", ["rewardResource"], "Rương Nguồn Sủng Vật", 30],
    ["PetoutRankperRewardRelation", ["reward"], "Xếp hạng Nguồn Sủng Vật", 31],
    ["MysteryshopOddsPseudoRelation", ["outResource"], "Shop Bí Ẩn", 32],
    ["MysteryshopFixedRelation", ["outResource"], "Shop Bí Ẩn", 32],
    ["MysteryshopVipOddsRelation", ["outResource"], "Shop Bí Ẩn VIP", 33],
    ["ShopGoodsModel", ["goodsModelID"], "Cửa Hàng - Đạo Cụ", 34],
    ["ShopVipGiftModel", ["goodsModelID"], "Cửa Hàng - Gói Quà VIP", 35],
    ["GuildShopModel", ["modelID"], TR("公会商店", "Shop Công Hội"), 36],
    ["GuildFbShopRelation", ["outResource"], "Shop Phụ Bản Công Hội", 37],
    ["AuctionShop", ["auctionGoods"], TR("拍卖行", "Đấu Giá") + " Công Hội", 38],
    ["PvpShopModel", ["modelID"], "Shop Đấu Trường", 39],
    ["GddhShopModel", ["modelID"], "Shop Đấu Võ Đại Hội", 40],
    ["PvpinterShopModel", ["outResource"], "Shop Đấu Liên Server", 41],
    ["GoddomainShopModel", ["goods"], "Shop Thần Vực", 42],
    ["LuckbossValueShopModel", ["modelID"], "Shop Yêu Vương", 43],
    ["BddWraithShopRelation", ["outResource"], "Shop Huyết Chiến Yêu Vực", 44],
    ["PetoutShopRelation", ["outResource"], "Shop Nguồn Sủng Vật", 45],
    ["HeroRecruitModel", ["extraRewards"], "Chiêu Mộ Tướng (thưởng thêm)", 46],
    ["TimedRecruitModel", ["goldHeroModelID"], "Chiêu Mộ Giới Hạn", 47],
    ["TimedRecruitCreditrewardRelation", ["creditReward"], "Chiêu Mộ Giới Hạn (mốc điểm)", 48],
    ["TimedRecruitRankrewardModel", ["resourceList"], "Chiêu Mộ Giới Hạn (xếp hạng)", 48],
    ["DailytaskRewardModel", ["resourceList"], "Nhiệm Vụ Ngày", 50],
    ["SuccessTargetRewardRelation", ["resourceList"], "Thất Nhật Đại Thưởng", 51],
    ["SuccessPurchaseModel", ["resourceList"], "Thất Nhật Đại Thưởng (mua nửa giá)", 52],
    ["GiftLoginRelation", ["resourceList"], "Quà Đăng Nhập", 53],
    ["GiftLvRelation", ["resourceList"], "Quà Cấp Độ", 54],
    ["VipModel", ["vipGoodsModelID"], "Quà đặc quyền VIP", 55],
    ["VipWelfareModel", ["resourceList"], "Phúc Lợi VIP", 56],
    ["CardModel", ["dailyReward", "weekReward"], "Thẻ Tháng", 57],
    ["ChargeConfig", ["rewardResouceList"], "Quà Nạp", 58],
    ["TimespikeModel", ["reward"], "Giây Sát Giới Hạn", 59],
    ["LimitthebountyModel", ["reward"], "Săn Thưởng Giới Hạn", 60],
    ["OpencontestRankingrewards", ["rewards"], "Đua Top Mở Server", 61],
  ];
  for (const [t, fields, name, prio] of SRC) {
    const j = load(t);
    if (!j) continue;
    for (const r of rows(j)) for (const f of fields) for (const id of ids(r[f])) add(id, name, prio);
  }

  // Ải Tinh Anh: ghi rõ tên ải (tối đa 2)
  {
    const nodes = new Map(rows(load("ElitebattleNodeModel")).map((n) => [n.ID, n]));
    const by = new Map();
    for (const r of rows(load("ElitebattleNodeDropRelation"))) {
      for (const id of ids(r.modelID)) {
        if (!by.has(id)) by.set(id, []);
        const nd = nodes.get(r.nodeModelID);
        by.get(id).push(nd ? String(nd.name) : `ải ${r.nodeModelID}`);
      }
    }
    for (const [id, list] of by) {
      const uniq = [...new Set(list)];
      const label = "Ải Tinh Anh: " + uniq.slice(0, 2).join(", ") + (uniq.length > 2 ? ` +${uniq.length - 2} ải` : "");
      add(id, label, 10);
    }
  }

  // Mở từ rương/túi quà: GoodsOutputRelation theo goodsOutputOddsCode -> các vật phẩm có cùng mã
  const openBoxes = new Map(); // id -> [boxId]
  {
    const boxesByCode = new Map();
    for (const g of goodsRows) {
      const c = g.goodsOutputOddsCode;
      if (!c) continue;
      if (!boxesByCode.has(c)) boxesByCode.set(c, []);
      boxesByCode.get(c).push(g);
    }
    const byItem = new Map();
    for (const r of rows(load("GoodsOutputRelation"))) {
      for (const id of ids(r.outputModelID)) {
        for (const box of boxesByCode.get(r.goodsOutputOddsCode) || []) {
          if (box.ID === id) continue;
          if (!byItem.has(id)) byItem.set(id, new Set());
          byItem.get(id).add(box.ID);
        }
      }
    }
    for (const [id, set] of byItem) openBoxes.set(id, [...set]);
  }

  // Ghép từ mảnh: vật phẩm có outputModelID trỏ tới vật phẩm khác
  for (const g of goodsRows) {
    if (g.outputModelID && goods.has(g.outputModelID) && g.maxNum > 1 && /^Mảnh/i.test(g.name)) {
      add(g.outputModelID, `Ghép từ ${g.maxNum} ${g.name}`, 9);
    }
  }

  // Mở túi: tra thêm túi đó lấy ở đâu (sâu 1 tầng), chọn nguồn có độ ưu tiên cao nhất
  for (const [id, boxIds] of openBoxes) {
    const names = boxIds.map((b) => goods.get(b).name);
    let via = null;
    for (const b of boxIds) {
      const m = map.get(b);
      if (!m) continue;
      const best = [...m.entries()].sort((a, c) => a[1] - c[1])[0];
      if (best) {
        via = best[0];
        break;
      }
    }
    const head = "Mở " + names[0] + (names.length > 1 ? ` (+${names.length - 1} túi)` : "");
    add(id, via ? `${head} ← ${via.split(" ← ").pop()}` : head, 70);
  }

  // Trả về danh sách nguồn (không bao giờ rỗng): nguồn cụ thể, thêm nguồn theo loại nếu thiếu (< 2), cuối cùng là Sự kiện
  const result = new Map();
  for (const g of goodsRows) {
    const ret = [];
    const seen = new Set();
    const push = (list) => {
      if (!list) return;
      for (const name of list) {
        if (name && !seen.has(name) && ret.length < 6) {
          seen.add(name);
          ret.push(name);
        }
      }
    };
    const bookSrc = petBookSources(g.ID);
    if (bookSrc) {
      result.set(g.ID, bookSrc);
      continue;
    }
    const m = map.get(g.ID);
    if (m && m.size) {
      push([...m.entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]));
    }
    if (ret.length < 2) {
      push(BY_TYPE[g.typeID]);
    }
    push([EVENT]);
    result.set(g.ID, ret);
  }
  return result;
}
