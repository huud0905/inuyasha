// Kiểm tra Trợ lý AI trang Hướng dẫn với nhà cung cấp GIẢ (không gọi mạng, không dùng khóa thật).
// Chạy: node scripts/test_guide_ai.mjs <repoRoot>
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2];
assert.ok(root, "Usage: node scripts/test_guide_ai.mjs <repoRoot>");
const backend = (n) => pathToFileURL(resolve(root, "js_backend", n)).href;
delete process.env.GEMINI_API_KEY; delete process.env.GOOGLE_API_KEY; delete process.env.OPENROUTER_API_KEY;
process.env.AI_HUB_URL = "https://hub.invalid";
const { NodeSqliteDB } = await import(backend("db_adapter.js"));
const { createSchemaTables } = await import(backend("server_init_helpers.js"));
const { answerGuideQuestion } = await import(backend("guide_ai.js"));
const db = new NodeSqliteDB(":memory:");
const conn = db.getConnection();
createSchemaTables(conn);

// 1) Chưa có khóa -> 503, không gọi mạng
let calls = 0;
globalThis.fetch = async () => { calls++; throw new Error("network must not be used"); };
let r = await answerGuideQuestion(conn, { question: "Thiết Toái Nha ở đâu?", ip: "1.1.1.1", selfOrigin: "https://x.invalid" });
assert.equal(r.status, 503, "no key -> 503");
assert.equal(calls, 0);

// 2) Có khóa giả: Gemini giả trả lời; kiểm tra dữ liệu game có trong prompt
process.env.GEMINI_API_KEY = "fake-key-for-test";
let sent = null;
globalThis.fetch = async (url, opts) => {
  sent = { url: String(url), body: JSON.parse(opts.body), key: opts.headers["x-goog-api-key"] };
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Thiết Toái Nha là vũ khí Cam, Công +140." }] } }] }), { status: 200 });
};
r = await answerGuideQuestion(conn, { question: "Thiết Toái Nha ở đâu?", ip: "1.1.1.1", selfOrigin: "https://x.invalid" });
assert.equal(r.status, 200); assert.equal(r.data.ok, true);
assert.match(r.data.reply, /Thiết Toái Nha/);
assert.ok(sent.url.includes("generativelanguage.googleapis.com"));
const prompt = sent.body.contents[0].parts[0].text;
assert.match(prompt, /Thiết Toái Nha/); assert.match(prompt, /Công \+140/);
assert.match(sent.body.systemInstruction.parts[0].text, /CHỈ được dùng thông tin/);

// 3) Cache: hỏi lại câu giống nhau không gọi AI nữa
const before = sent;
sent = null;
r = await answerGuideQuestion(conn, { question: "thiết toái nha ở đâu", ip: "2.2.2.2" });
assert.equal(r.data.cached, true); assert.equal(sent, null); void before;

// 4) Giới hạn tốc độ theo IP: 6 câu/phút
let limited = 0;
for (let i = 0; i < 9; i++) {
  const x = await answerGuideQuestion(conn, { question: "Kagome lấy mảnh ở đâu " + i, ip: "9.9.9.9" });
  if (x.status === 429) limited++;
}
assert.equal(limited, 3, "6 ok, 3 limited");

// 5) Lỗi nhà cung cấp -> 502 với thông báo thân thiện, không lộ khóa
globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "quota fake-key-for-test" } }), { status: 500 });
r = await answerGuideQuestion(conn, { question: "câu hỏi mới lạ hoàn toàn", ip: "3.3.3.3" });
assert.equal(r.status, 502);
assert.ok(!JSON.stringify(r).includes("fake-key-for-test"));

// 6) Câu hỏi rỗng
r = await answerGuideQuestion(conn, { question: " ", ip: "4.4.4.4" });
assert.equal(r.status, 400);
console.log("OK");
