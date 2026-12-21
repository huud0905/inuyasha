// Kiểm tra thống kê gộp ẩn danh trang bị theo tướng. Chạy: node scripts/test_guide_stats.mjs <repoRoot>
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2];
assert.ok(root, "Usage: node scripts/test_guide_stats.mjs <repoRoot>");
const backend = (n) => pathToFileURL(resolve(root, "js_backend", n)).href;
const { NodeSqliteDB } = await import(backend("db_adapter.js"));
const { createSchemaTables } = await import(backend("server_init_helpers.js"));
const { computeHeroGearStats, collectRawCounts, mergeRawCounts, formatRawCounts, getHeroGearStats } = await import(backend("guide_stats.js"));
const { buildContext } = await import(backend("guide_ai.js"));
const conn = new NodeSqliteDB(":memory:").getConnection();
createSchemaTables(conn);
const HERO = 12011002, THIET_TOAI_NHA = 13010519, SPI_W = 13010802, SPI_H = 13020802;
let eq = 0;
const addEquip = (pid, model) => { const id = `e${++eq}`; conn.execute("INSERT INTO player_equips (id, player_id, equip_model_id) VALUES (?,?,?)", [id, pid, model]); return id; };
const addSlot = (pid, hero, w, h) => conn.execute("INSERT INTO player_slots (player_id, slot_id, hero_model_id, weapon_id, helmet_id) VALUES (?,?,?,?,?)", [pid, 1, hero, w || "", h || ""]);
// 6 người thật: 4 mang Thiết Toái Nha, 2 mang Spi (kèm mũ Spi -> bộ Spi 2 món)
for (let i = 1; i <= 6; i++) {
  const pid = `00100000000000${i}`;
  if (i <= 4) addSlot(pid, HERO, addEquip(pid, THIET_TOAI_NHA), "");
  else addSlot(pid, HERO, addEquip(pid, SPI_W), addEquip(pid, SPI_H));
}
// 10 bot cũng mang Spi: phải bị loại
for (let i = 1; i <= 10; i++) { const pid = `9${String(i).padStart(7, "0")}`; addSlot(pid, HERO, addEquip(pid, SPI_W), ""); }
// Tướng chỉ có 2 người: dưới ngưỡng 5 -> không được lộ
for (let i = 1; i <= 2; i++) { const pid = `00200000000000${i}`; addSlot(pid, 12011003, addEquip(pid, THIET_TOAI_NHA), ""); }
const st = computeHeroGearStats(conn);
console.log(JSON.stringify(st));
assert.equal(st[HERO].n, 6, "bot loại, chỉ 6 người thật");
assert.match(st[HERO].text, /Vũ khí: Thiết Toái Nha 67%, Tensho-Kiếm Ma|Vũ khí: Thiết Toái Nha 67%/);
assert.match(st[HERO].text, /Bộ phổ biến.*33%/);
assert.equal(st[12011003], undefined, "dưới 5 mẫu không công bố");
assert.ok(!/00100000|pid|player/i.test(st[HERO].text), "không chứa định danh");
const ctx = buildContext("Inu no Taishou hay mang trang bị gì", st);
assert.match(ctx, /THỐNG KÊ NGƯỜI CHƠI/);

// --- Gộp nhiều máy chủ: mỗi máy chỉ 3 người (<5, không công bố riêng), gộp lại 6 người thì công bố
const mk = (prefix, count, weaponModel) => {
  const c = new NodeSqliteDB(":memory:").getConnection();
  createSchemaTables(c);
  for (let i = 1; i <= count; i++) {
    const pid = `${prefix}${i}`, eid = `x${i}`;
    c.execute("INSERT INTO player_equips (id, player_id, equip_model_id) VALUES (?,?,?)", [eid, pid, weaponModel]);
    c.execute("INSERT INTO player_slots (player_id, slot_id, hero_model_id, weapon_id) VALUES (?,?,?,?)", [pid, 1, HERO, eid]);
  }
  return c;
};
const s2 = mk("0020000000000", 3, THIET_TOAI_NHA), s3 = mk("0030000000000", 3, THIET_TOAI_NHA);
assert.equal(formatRawCounts(collectRawCounts(s2))[HERO], undefined, "3 người trên 1 máy chủ: chưa công bố");
const merged = formatRawCounts(mergeRawCounts([collectRawCounts(s2), collectRawCounts(s3)]));
assert.equal(merged[HERO].n, 6);
assert.match(merged[HERO].text, /Thiết Toái Nha 100%/);

// getHeroGearStats: gọi peer qua HTTP giả; peer hỏng thì bỏ qua, không làm lỗi
const rawS3 = collectRawCounts(s3);
globalThis.fetch = async (url, opts) => {
  assert.ok(opts.headers["X-Admin-Key"], "gửi khóa admin");
  if (String(url).includes("s3.invalid")) return new Response(JSON.stringify({ ok: true, raw: rawS3 }), { status: 200 });
  throw new Error("peer down");
};
const g = await getHeroGearStats(s2, { peers: [{ apiUrl: "https://s3.invalid" }, { apiUrl: "https://s9.invalid" }], adminKey: "k" });
assert.equal(g.servers, 2, "1 peer trả lời + chính mình");
assert.equal(g.byHero[HERO].n, 6);
const ctx2 = buildContext("Inu no Taishou hay mang trang bị gì", g);
assert.match(ctx2, /gộp từ 2 máy chủ/);
console.log("OK");
