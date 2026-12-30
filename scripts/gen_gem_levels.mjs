// Sinh bảng đá quý Lv16..MAX_LV (mặc định 25) và ghi vào:
//   public/src/Config/GemModel.lua, js_backend/config_bundle.js ("GemModel.json"),
//   public/src/chunks/lua_chunk_05.json (bản Lua đóng gói cho client).
// Chạy lại với MAX_LV lớn hơn khi đã có ảnh mới trên CDN:
//   node scripts/gen_gem_levels.mjs --max 50
// Lv1–15 giữ nguyên từ bảng hiện có; chỉ Lv16+ được sinh (idempotent).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argMax = process.argv.indexOf("--max");
const MAX_LV = argMax > 0 ? Number(process.argv[argMax + 1]) : 25;
if (!Number.isInteger(MAX_LV) || MAX_LV < 15 || MAX_LV > 999) throw new Error("--max phải từ 15 đến 999");

// ---- tham số cân bằng (đề xuất, chưa được duyệt từ Lv26 trở lên) ----
const BASE_LV = 15;
const STAT_RATIO = 1.15;          // mọi chỉ số ×1,15 mỗi cấp so với Lv15
const GOLD_FIRST = 2_000_000;     // vàng hợp Lv15 -> Lv16
const GOLD_RATIO = 1.5;           // ×1,5 mỗi cấp, làm tròn lên nghìn
const GOLD_CAP = 9_000_000_000_000; // trần an toàn
const GEMS_PER_COMPOSE = 5;       // số đá (gồm đá đích) để lên Lv16+
const FIRST_ART = 8;              // ảnh 008 dùng cho Lv16,17
const LEVELS_PER_ART = 2;         // 2 cấp một ảnh: cấp đầu 0 sao, cấp sau 1 sao
const QUALITY = 30;
// gemType -> chữ số trong tên ảnh (Thủ và HP bị đảo trong dữ liệu gốc)
const PIC_DIGIT = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 6, 6: 5 };

const bundlePath = path.join(root, "js_backend", "config_bundle.js");
const bundleText = fs.readFileSync(bundlePath, "utf8");
const KEY = '"GemModel.json":';
const kPos = bundleText.indexOf(KEY);
if (kPos < 0) throw new Error("không thấy GemModel.json trong config_bundle.js");
const objStart = kPos + KEY.length;
let depth = 0, inStr = false, esc = false, objEnd = -1;
for (let i = objStart; i < bundleText.length; i++) {
  const c = bundleText[i];
  if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
  if (c === '"') inStr = true;
  else if (c === "{") depth++;
  else if (c === "}") { depth--; if (depth === 0) { objEnd = i + 1; break; } }
}
const model = JSON.parse(bundleText.slice(objStart, objEnd));

const base = {};
for (const [id, r] of Object.entries(model.items)) {
  if (Number(r.LV) <= BASE_LV) base[id] = r;
}
const rows = { ...base };
const ceilK = (n) => Math.ceil(n / 1000) * 1000;
const round10 = (n) => Math.round(n / 10) * 10;
const gid = (t, lv) => Number(`2000${t}${String(lv).padStart(3, "0")}`);

for (let t = 1; t <= 6; t++) {
  const r15 = base[gid(t, BASE_LV)];
  if (!r15) throw new Error(`thiếu Lv15 loại ${t}`);
  const attrs = r15.attrStr.split(",").map((s) => s.split("|").map(Number));
  const introParts = r15.intro.split(/(\d+)/);
  if ((introParts.length - 1) / 2 !== attrs.length) throw new Error(`intro loại ${t} không khớp attrStr`);
  for (let lv = BASE_LV + 1; lv <= MAX_LV; lv++) {
    const k = lv - BASE_LV;
    const vals = attrs.map(([a, v]) => [a, round10(v * Math.pow(STAT_RATIO, k))]);
    let n = 0;
    const intro = introParts.map((p, i) => (i % 2 === 1 ? String(vals[n++][1]) : p)).join("");
    const gold = Math.min(GOLD_CAP, ceilK(GOLD_FIRST * Math.pow(GOLD_RATIO, lv - BASE_LV - 1)));
    const art = FIRST_ART + Math.floor((lv - 16) / LEVELS_PER_ART);
    const id = gid(t, lv);
    rows[id] = {
      attrStr: vals.map(([a, v]) => `${a}|${v}`).join(","),
      gemType: t,
      ID: id,
      intro,
      limit: t,
      LV: lv,
      name: r15.name.replace(/LV\d+$/, `LV${lv}`),
      pic: `bs_${PIC_DIGIT[t]}${String(art).padStart(3, "0")}`,
      quality: QUALITY,
      starsNum: (lv - 16) % LEVELS_PER_ART,
      syntheticDoubleUse: `1605,${16051000 + lv},1`, // Đá Song Sinh cùng cấp, xem GoodsModel 16051016 trở đi
      syntheticUse: `1112,0,${gold}||2000,${gid(t, lv - 1)},${GEMS_PER_COMPOSE}`,
      typeID: 2000,
    };
  }
}
const ids = Object.keys(rows).map(Number).sort((a, b) => a - b);
const items = {};
for (const id of ids) items[id] = rows[id];
model.items = items;
model.items_count = ids.length;

// ---- config_bundle.js ----
fs.writeFileSync(bundlePath, bundleText.slice(0, objStart) + JSON.stringify(model) + bundleText.slice(objEnd), "utf8");

// ---- GemModel.lua (CRLF như bản gốc) ----
const order = ["attrStr", "gemType", "ID", "intro", "limit", "LV", "name", "pic", "quality", "starsNum", "syntheticDoubleUse", "syntheticUse", "typeID"];
const q = (s) => '"' + String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
const luaPath = path.join(root, "public", "src", "Config", "GemModel.lua");
const oldLua = fs.readFileSync(luaPath, "utf8").replace(/\r\n/g, "\n");
const headEnd = oldLua.indexOf("    items = {");
const head = oldLua.slice(0, headEnd).replace(/items_count = \d+/, `items_count = ${ids.length}`);
const body = ids.map((id) => {
  const r = rows[id];
  const f = order.map((k) => `            ${k} = ${typeof r[k] === "number" ? r[k] : q(r[k])}`).join(",\n");
  return `        [${id}] = {\n${f}\n        }`;
}).join(",\n");
const newLua = `${head}    items = {\n${body}\n    }\n}\n`;
// kiểm tra: Lv1–15 sinh lại phải giống bản cũ từng ký tự khi MAX_LV=15
if (MAX_LV === BASE_LV && newLua !== oldLua) console.warn("CẢNH BÁO: bảng sinh lại khác bản Lua cũ (định dạng).");
fs.writeFileSync(luaPath, newLua.replace(/\n/g, "\r\n"), "utf8");

// ---- chunk client ----
const chunkPath = path.join(root, "public", "src", "chunks", "lua_chunk_05.json");
const chunk = JSON.parse(fs.readFileSync(chunkPath, "utf8"));
const ent = chunk.files.find((x) => x.path === "Config/GemModel.lua");
ent.source = newLua;
fs.writeFileSync(chunkPath, JSON.stringify(chunk), "utf8");

console.log(`GemModel: ${ids.length} dòng, tới Lv${MAX_LV}; Lv${MAX_LV} vàng ${rows[gid(1, MAX_LV)]?.syntheticUse}`);
