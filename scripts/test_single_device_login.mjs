// Kiểm tra "1 tài khoản = 1 thiết bị": đăng nhập lần 2 làm phiên lần 1 bị -1101.
// Chạy: node scripts/test_single_device_login.mjs <repoRoot>
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2];
assert.ok(root, "Usage: node scripts/test_single_device_login.mjs <repoRoot>");
const backend = (n) => pathToFileURL(resolve(root, "js_backend", n)).href;
process.env.INU_SESSION_SECRET = "test-secret";
const { NodeSqliteDB } = await import(backend("db_adapter.js"));
const { createSchemaTables } = await import(backend("server_init_helpers.js"));
const { handleRpcRequest } = await import(backend("server_core.js"));

const db = new NodeSqliteDB(":memory:");
const conn = db.getConnection();
createSchemaTables(conn);
conn.execute("INSERT INTO accounts (account_id, account_key, pw_salt, pw_hash, handoff_token, created_at, last_login_at) VALUES ('acc1','u1','','','tok1',1,1)");
const login = () => handleRpcRequest(conn, JSON.stringify({ ModuleName: "Player", MethodName: "Login", ServerId: 1, Data: ["tok1"] }));
const a = login(), b = login();
const sa = a.data?.Value?.Session, sb = b.data?.Value?.Session, pid = a.data?.Value?.PlayerId;
console.log(JSON.stringify(a).slice(0,400));
assert.ok(sa && sb && pid && sa !== sb, "two distinct sessions");
const call = (sess) => handleRpcRequest(conn, JSON.stringify({ ModuleName: "Notice", MethodName: "GetNoticeList", PlayerId: pid, Session: sess, Data: [] }));
const rb = call(sb);
const ra = call(sa);
console.log("new device status", rb.data?.Status, "| old device status", ra.data?.Status, ra.data?.Msg);
assert.notEqual(rb.data?.Status, -1101, "newest session must stay valid");
assert.equal(ra.data?.Status, -1101, "older session must be kicked");
assert.match(String(ra.data?.Msg || ra.data?.Message), /thiết bị khác/);
const c = login();
assert.equal(call(c.data.Value.Session).data?.Status === -1101, false);
assert.equal(call(sb).data?.Status, -1101, "B kicked after third login");
console.log("OK");
