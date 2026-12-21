// Sinh src/portal/data/guide.json (bách khoa "Hướng Dẫn") từ cấu hình game + Danh_sach_vat_pham.txt.
// Chạy: node scripts/build_guide_data.mjs   (cần src/data/Config và .agent_tasks/vat_pham/Danh_sach_vat_pham.txt)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildGoodsSources } from "./goods_sources.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cfg = (n) => {
  const d = JSON.parse(fs.readFileSync(path.join(ROOT, "src/data/Config", n + ".json"), "utf8"));
  const it = d.items ?? d;
  return Array.isArray(it) ? it : Object.values(it);
};
const lua = (n) => fs.readFileSync(path.join(ROOT, "public/src/Config", n + ".lua"), "utf8");
const SOURCES = buildGoodsSources(ROOT);

const UI_FILES = new Set(fs.readdirSync(path.join(ROOT, "public/res/ui")));
// Trả về tên file ảnh trong public/res/ui nếu tồn tại (thử pic, rồi dj_pic).
const imgOf = (pic) => {
  const p = String(pic ?? "").trim();
  if (!p || p === "0") return "";
  for (const c of [p + ".png", "dj_" + p + ".png", p + ".jpg"]) if (UI_FILES.has(c)) return c;
  return "";
};
const COLOR = { 1: "Trắng", 2: "Lục", 3: "Lam", 4: "Tím", 5: "Cam", 6: "Đỏ 6★", 7: "Đỏ 7★", 8: "Đỏ 8★" };
const ROLE = { 1: "Công", 2: "Thủ", 3: "Hỗ trợ" };
const quality = Object.fromEntries(cfg("QualityModel").map((q) => [q.ID, q]));

// --- Nguồn mảnh tướng: các cửa hàng bán mảnh (1501xxxx)
const SHOPS = [
  ["PvpShopModel", "Cửa hàng Đấu Trường (PVP)"],
  ["GddhShopModel", "Cửa hàng Võ Đấu"],
  ["GoddomainShopModel", "Cửa hàng Thần Vực"],
  ["GuildShopModel", "Cửa hàng Công Hội"],
  ["PvpinterShopModel", "Cửa hàng PVP Liên Server"],
  ["TeambattleShopModel", "Cửa hàng Đội Chiến"],
  ["UnchartedShopModel", "Cửa hàng Bí Cảnh"],
  ["GuildFbShopRelation", "Cửa hàng Phó Bản Công Hội"],
];
const shopOf = new Map();
for (const [file, label] of SHOPS) {
  const ids = new Set(lua(file).match(/\b1[0-9]{7}\b/g) || []);
  for (const id of ids) {
    if (!shopOf.has(id)) shopOf.set(id, []);
    shopOf.get(id).push(label);
  }
}

// --- Mảnh tướng -> tướng
const goods = cfg("GoodsModel");
const fragByName = new Map();
for (const g of goods) {
  if (Math.floor(g.ID / 10000) !== 1501) continue;
  const m = /Đủ (\d+) mảnh được đổi (.+?)\.?$/.exec(g.intro || "");
  if (m) fragByName.set(m[2].trim(), { id: g.ID, name: g.name, need: Number(m[1]) });
}

// --- Bộ trang bị
const equips = cfg("EquipModel");
const groupRel = cfg("EquipGroupActiveRelation");
const SLOT = { 1301: "Vũ khí", 1302: "Mũ", 1303: "Áo", 1304: "Trang sức" };
const STAT = { HP: "Máu", AP: "Công", DEF: "Thủ", APR: "Công%", HPR: "Máu%", DEFR: "Thủ%", RP: "Nộ", FSP: "Tốc độ", DAMADD: "Sát thương", DAMCUT: "Giảm sát thương", HIT: "Chính xác", DOD: "Né", CRI: "Bạo kích", TEN: "Kháng bạo", BLO: "Chặn", BOG: "Phá chặn", CRID: "Sát thương bạo", TEND: "Thủ hộ" };
const ATTACK_KEYS = ["AP", "APR", "CRI", "CRID", "HIT", "BOG", "DAMADD"];
const DEFENSE_KEYS = ["HP", "HPR", "DEF", "DEFR", "BLO", "TEND", "DAMCUT", "TEN"];
const SUPPORT_KEYS = ["FSP", "RP", "DOD", "HPR", "HP", "DEFR"];
const sets = [];
for (const tiers of groupRel) {
  const rows = Object.values(tiers);
  const gid = rows[0].equipGroupID;
  const pieces = equips.filter((e) => e.equipGroupID === gid).sort((a, b) => a.typeID - b.typeID);
  if (!pieces.length) continue;
  const bonus = rows.map((r) => ({
    need: r.needNum,
    stats: Object.entries(STAT).filter(([k]) => r[k] > 0).map(([k, label]) => ({ k, label, v: r[k] })),
  }));
  const score = (keys) => bonus.reduce((s, b) => s + b.stats.filter((x) => keys.includes(x.k)).reduce((t, x) => t + (x.k.endsWith("R") ? x.v : x.v / 10), 0), 0);
  sets.push({
    id: gid,
    name: pieces[0].name.split("-")[0].trim(),
    color: pieces[0].colorLV,
    leadOnly: pieces.some((p) => p.ifLead === 1),
    colorName: COLOR[pieces[0].colorLV] || String(pieces[0].colorLV),
    pieces: pieces.map((p) => ({ slot: SLOT[p.typeID] || String(p.typeID), name: p.name, id: p.ID, img: imgOf(p.pic) })),
    bonus,
    scoreAtk: Math.round(score(ATTACK_KEYS)),
    scoreDef: Math.round(score(DEFENSE_KEYS)),
    scoreSup: Math.round(score(SUPPORT_KEYS)),
  });
}
sets.sort((a, b) => b.color - a.color || a.id - b.id);

// --- Trang bị lẻ: món không thuộc bộ nào (vd. Thiết Toái Nha) -> không có thưởng bộ, chỉ có chỉ số gốc
const setGids = new Set(sets.map((s) => s.id));
const BASE_STAT = { HP: "Máu", AP: "Công", DEF: "Thủ", RP: "Nộ", FSP: "Tốc độ", DAMADD: "Sát thương", DAMCUT: "Giảm sát thương", HIT: "Chính xác", DOD: "Né", CRI: "Bạo kích", TEN: "Kháng bạo", BLO: "Chặn", BOG: "Phá chặn", CRID: "Sát thương bạo", TEND: "Thủ hộ" };
const singles = equips
  .filter((e) => !setGids.has(e.equipGroupID) && e.name)
  .map((e) => ({
    id: e.ID, name: e.name, slot: SLOT[e.typeID] || String(e.typeID), color: e.colorLV, colorName: COLOR[e.colorLV] || String(e.colorLV),
    img: imgOf(e.pic), intro: (e.intro || "").slice(0, 120),
    stats: Object.entries(BASE_STAT).filter(([k]) => e[k] > 0).map(([k, label]) => ({ k, label, v: e[k] })),
  }))
  .sort((x, y) => y.color - x.color || x.slot.localeCompare(y.slot, "vi") || x.id - y.id);

// --- Tướng
const TREASURE_TYPE = { 1401: "Sách", 1402: "Thú cưỡi" };
const treasures = cfg("TreasureModel")
  .filter((t) => t.name)
  .map((t) => {
    const colorLV = (quality[t.quality] || {}).colorLV || 0;
    return {
      id: t.ID, name: t.name, type: TREASURE_TYPE[t.typeID] || String(t.typeID),
      color: colorLV, colorName: COLOR[colorLV] || "", img: imgOf(t.pic),
      intro: (t.intro || "").slice(0, 120),
      stats: [["Máu", t.HPBase], ["Công", t.APBase]].filter(([, v]) => v > 0).map(([label, v]) => ({ label, v })),
      heroes: (Array.isArray(t.prHeroModelIds) ? t.prHeroModelIds : t.prHeroModelIds && typeof t.prHeroModelIds === "object" ? Object.values(t.prHeroModelIds) : []).map(Number),
    };
  })
  .sort((a, b) => b.color - a.color || a.type.localeCompare(b.type, "vi") || a.id - b.id);

const heroes = [];
for (const h of cfg("HeroModel")) {
  if (h.specialType !== 0 || h.ID < 12011002 || !h.name) continue;
  const frag = fragByName.get(String(h.name).trim()) || null;
  const q = quality[h.quality] || {};
  const role = h.offAndDefType;
  const key = role === 1 ? "scoreAtk" : role === 2 ? "scoreDef" : "scoreSup";
  const best = sets.filter((s) => s.color >= 4 && !s.leadOnly).sort((a, b) => b[key] - a[key]).slice(0, 3).map((s) => s.id);
  heroes.push({
    id: h.ID, name: h.name, star: q.starLV || h.starNum, color: q.colorLV || 0,
    colorName: COLOR[q.colorLV] || "", role, roleName: ROLE[role] || "",
    img: imgOf(h.smallPic),
    intro: (h.intro || "").slice(0, 160),
    frag: frag ? { name: frag.name, need: frag.need, shops: shopOf.get(String(frag.id)) || [], src: SOURCES.get(frag.id) || [] } : null,
    bestSets: best,
  });
}
heroes.sort((a, b) => b.color - a.color || a.name.localeCompare(b.name, "vi"));

// --- Vật phẩm (từ file tra cứu có sẵn)
const txt = fs.readFileSync(path.join(ROOT, ".agent_tasks/vat_pham/Danh_sach_vat_pham.txt"), "utf8").replace(/^\uFEFF/, "");
const goodsById = new Map(goods.map((g) => [g.ID, g]));
const idByName = new Map();
for (const g of goods) if (g.name && !idByName.has(g.name)) idByName.set(g.name, g.ID);
const items = [];
let cat = null;
for (const line of txt.split(/\r?\n/)) {
  const c = /^==== (.+?) \((\d+)\) ====/.exec(line);
  if (c) { cat = { name: c[1], list: [] }; items.push(cat); continue; }
  const i = /^- (.+?): (.+)$/.exec(line);
  if (i && cat) {
    const gid = idByName.get(i[1]);
    const sh = gid ? shopOf.get(String(gid)) : null;
    const g = gid ? goodsById.get(gid) : null;
    cat.list.push([i[1], i[2], (gid && SOURCES.get(gid)) || (sh && sh.length ? sh : ["Sự kiện, Nạp & Giftcode (xem mục Sự Kiện trên trang chủ)"]), g ? imgOf(g.pic) : ""]);
  }
}

const nameById = new Map(goods.map((g) => [String(g.ID), g.name]));
const shopStock = SHOPS.map(([file, label]) => {
  const ids = [...new Set(lua(file).match(/\b1[0-9]{7}\b/g) || [])];
  return { name: label, items: ids.map((id) => [nameById.get(id), imgOf(goodsById.get(Number(id))?.pic)]).filter((x) => x[0]) };
});

const out = { v: 4, imgBase: "https://inuyasha-web.huud09052009.workers.dev/public/res/ui/", shopStock, generated: new Date().toISOString().slice(0, 10), heroes, sets, singles, treasures, items, shopsSellingFragments: SHOPS.map((s) => s[1]) };
fs.writeFileSync(path.join(ROOT, "src/portal/data/guide.json"), JSON.stringify(out));
console.log("heroes", heroes.length, "withFrag", heroes.filter((h) => h.frag).length, "withShop", heroes.filter((h) => h.frag?.shops.length).length, "sets", sets.length, "items", items.reduce((n, c) => n + c.list.length, 0), "treasures", treasures.length);
