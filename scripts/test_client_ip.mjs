#!/usr/bin/env node
/**
 * Kiểm tra xác thực IP client và standby proxy (js_backend/client_ip.js, js_backend/standby_proxy.js).
 * Usage: node scripts/test_client_ip.mjs [repo_root]
 */
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = path.resolve(process.argv[2] || ".");
const [
  { CLIENT_IP_HEADER, signClientIp, getTrustedClientIp, clientIpStats },
  { proxyHttp, proxyUpgrade }
] = await Promise.all([
  import(pathToFileURL(path.join(repoRoot, "js_backend", "client_ip.js")).href),
  import(pathToFileURL(path.join(repoRoot, "js_backend", "standby_proxy.js")).href),
]);

const setEnv = (e) => {
  for (const k of ["RENDER", "INU_SSO_SECRET", "ADMIN_KEY"]) delete process.env[k];
  Object.assign(process.env, e);
};

const vpsReq = (headers, peer = "127.0.0.1") => ({
  headers: { "x-forwarded-for": "203.0.113.9", ...headers },
  socket: { remoteAddress: peer }
});

async function test(name, fn) {
  try {
    await fn();
    console.log(`ok - ${name}`);
  } catch (err) {
    console.log(`FAIL - ${name}`);
    console.error(err.stack || err);
    process.exitCode = 1;
  }
}

// 1. VPS (no RENDER), peer 127.0.0.1, x-forwarded-for "203.0.113.9"
await test("VPS bỏ qua header giả mạo khi kết nối nội bộ và đếm unsigned", async () => {
  setEnv({});
  const initialUnsigned = clientIpStats().unsigned;
  const req = vpsReq({
    "cf-connecting-ip": "198.51.100.1",
    "true-client-ip": "198.51.100.1",
    "x-inu-proxied-by": "standby"
  });
  const ip = getTrustedClientIp(req);
  assert.equal(ip, "203.0.113.9");
  assert.equal(clientIpStats().unsigned, initialUnsigned + 1);
});

// 2. VPS kiểm tra các loại peer khác nhau
await test("VPS xử lý đúng các loại peer IPv4 và IPv6 khác nhau", async () => {
  setEnv({});
  assert.equal(getTrustedClientIp(vpsReq({}, "::ffff:127.0.0.1")), "203.0.113.9");
  assert.equal(getTrustedClientIp(vpsReq({}, "::1")), "203.0.113.9");
  
  const directReq = { headers: { "x-forwarded-for": "203.0.113.9" }, socket: { remoteAddress: "203.0.113.50" } };
  assert.equal(getTrustedClientIp(directReq), "203.0.113.50");

  const directIpv6Req = { headers: { "x-forwarded-for": "203.0.113.9" }, socket: { remoteAddress: "::ffff:203.0.113.51" } };
  assert.equal(getTrustedClientIp(directIpv6Req), "203.0.113.51");
});

// 3. VPS chấp nhận header đã ký
await test("VPS chấp nhận header đã ký chuẩn (IPv4 và IPv6) và tăng stats.signed", async () => {
  setEnv({ INU_SSO_SECRET: "secret-abc" });
  const initialSigned = clientIpStats().signed;

  const signedV4 = signClientIp("198.51.100.20", Date.now());
  const reqV4 = vpsReq({ [CLIENT_IP_HEADER]: signedV4 });
  assert.equal(getTrustedClientIp(reqV4), "198.51.100.20");

  const signedV6 = signClientIp("2001:db8::7", Date.now());
  const reqV6 = vpsReq({ [CLIENT_IP_HEADER]: signedV6 });
  assert.equal(getTrustedClientIp(reqV6), "2001:db8::7");

  assert.equal(clientIpStats().signed, initialSigned + 2);
});

// 4. VPS từ chối các trường hợp chữ ký không hợp lệ
await test("VPS từ chối các chữ ký không hợp lệ và tăng stats.badSig", async () => {
  setEnv({ INU_SSO_SECRET: "bi-mat-a" });
  const now = Date.now();
  const good = signClientIp("198.51.100.20", now);
  
  const initialBadSig = clientIpStats().badSig;

  // Xác thực good đầu tiên phải thành công
  assert.equal(getTrustedClientIp(vpsReq({ [CLIENT_IP_HEADER]: good })), "198.51.100.20");

  const [v, ts, ip, sig] = good.split(";");

  const cases = [
    ["sai secret", () => { setEnv({ INU_SSO_SECRET: "bi-mat-b" }); const s = signClientIp("198.51.100.20", now); setEnv({ INU_SSO_SECRET: "bi-mat-a" }); return s; }],
    ["thay đổi ip", `${v};${ts};198.51.100.21;${sig}`],
    ["thay đổi ts", `${v};${Number(ts) - 1};${ip};${sig}`],
    ["quá cũ (> 120s)", signClientIp("198.51.100.20", now - 130000)],
    ["quá tương lai (> 120s)", signClientIp("198.51.100.20", now + 130000)],
    ["cắt ngắn chữ ký", `${v};${ts};${ip};${sig.slice(0, 32)}`],
    ["rác", "rac"],
    ["hai giá trị", `${good}, ${good}`]
  ];

  let expectedBadSig = initialBadSig;
  for (const [caseName, valOrGen] of cases) {
    const val = typeof valOrGen === "function" ? valOrGen() : valOrGen;
    const req = vpsReq({ [CLIENT_IP_HEADER]: val });
    const resultIp = getTrustedClientIp(req);
    expectedBadSig += 1;
    assert.equal(resultIp, "203.0.113.9", `Case failed: ${caseName}`);
    assert.equal(clientIpStats().badSig, expectedBadSig, `badSig count failed: ${caseName}`);
  }
});

// 5. Không có secret trong env
await test("Không có secret trong môi trường xử lý signClientIp và fallback public", async () => {
  setEnv({});
  assert.equal(signClientIp("198.51.100.20", Date.now()), "");
  assert.equal(clientIpStats().canSign, false);

  const now = Math.floor(Date.now() / 1000);
  const dataToSign = `client-ip:v1:${now}:198.51.100.20`;
  const manualSig = crypto.createHmac("sha256", "inu-cluster-sso-v1").update(dataToSign).digest("hex");
  const manualHeader = `v1;${now};198.51.100.20;${manualSig}`;

  const req = vpsReq({ [CLIENT_IP_HEADER]: manualHeader });
  assert.equal(getTrustedClientIp(req), "203.0.113.9");
});

// 6. Chế độ Render (RENDER="true")
await test("Chế độ Render ưu tiên các header chuyên biệt và bỏ qua chữ ký", async () => {
  setEnv({ RENDER: "true" });

  const req1 = {
    headers: {
      "cf-connecting-ip": "198.51.100.11",
      "true-client-ip": "198.51.100.12",
      "x-forwarded-for": "203.0.113.1, 203.0.113.2"
    },
    socket: { remoteAddress: "127.0.0.1" }
  };
  assert.equal(getTrustedClientIp(req1), "198.51.100.11");

  const req2 = {
    headers: {
      "true-client-ip": "198.51.100.12",
      "x-forwarded-for": "203.0.113.1, 203.0.113.2"
    },
    socket: { remoteAddress: "127.0.0.1" }
  };
  assert.equal(getTrustedClientIp(req2), "198.51.100.12");

  const req3 = {
    headers: {
      "x-forwarded-for": "203.0.113.1, 203.0.113.2"
    },
    socket: { remoteAddress: "127.0.0.1" }
  };
  assert.equal(getTrustedClientIp(req3), "203.0.113.2");

  const req4 = {
    headers: {},
    socket: { remoteAddress: "127.0.0.1" }
  };
  assert.equal(getTrustedClientIp(req4), "127.0.0.1");

  setEnv({ RENDER: "true", INU_SSO_SECRET: "abc" });
  const signed = signClientIp("198.51.100.99", Date.now());
  const reqSigned = {
    headers: { [CLIENT_IP_HEADER]: signed },
    socket: { remoteAddress: "127.0.0.1" }
  };
  // Render không dùng signed header mà lấy socket address nếu không có forwarded
  assert.equal(getTrustedClientIp(reqSigned), "127.0.0.1");
});

// 7. End to end test giữa A (Render standby) và B (VPS)
await test("End-to-end proxy HTTP và WebSocket giữa Standby và VPS", async () => {
  const records = [];

  // Tạo server B (VPS)
  const serverB = http.createServer((req, res) => {
    req.headers["x-forwarded-for"] = "74.220.52.251";
    records.push({
      ip: getTrustedClientIp(req),
      header: req.headers[CLIENT_IP_HEADER]
    });
    let body = "";
    req.on("data", chunk => { body += chunk; });
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(body);
    });
  });

  serverB.on("upgrade", (req, socket, head) => {
    req.headers["x-forwarded-for"] = "74.220.52.251";
    records.push({
      ip: getTrustedClientIp(req),
      header: req.headers[CLIENT_IP_HEADER]
    });
    const wsKey = req.headers["sec-websocket-key"];
    const acceptVal = crypto.createHash("sha1").update(wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\n` +
      `Upgrade: websocket\r\n` +
      `Connection: Upgrade\r\n` +
      `Sec-WebSocket-Accept: ${acceptVal}\r\n\r\n`
    );
    socket.on("data", () => {});
    socket.on("error", () => {});
    socket.on("end", () => socket.end());
  });

  await new Promise(resolve => serverB.listen(0, "127.0.0.1", resolve));
  const portB = serverB.address().port;
  const targetBaseB = `http://127.0.0.1:${portB}`;

  // Tạo server A (Render standby)
  const serverA = http.createServer((req, res) => {
    process.env.RENDER = "true";
    try {
      proxyHttp(req, res, targetBaseB);
    } finally {
      delete process.env.RENDER;
    }
  });

  serverA.on("upgrade", (req, socket, head) => {
    process.env.RENDER = "true";
    try {
      proxyUpgrade(req, socket, head, targetBaseB);
    } finally {
      delete process.env.RENDER;
    }
  });

  await new Promise(resolve => serverA.listen(0, "127.0.0.1", resolve));
  const portA = serverA.address().port;

  const makeClientRequest = (path, headers, method = "GET", body = "") => {
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: "127.0.0.1",
        port: portA,
        path,
        method,
        headers
      }, res => {
        let data = "";
        res.on("data", chunk => { data += chunk; });
        res.on("end", () => resolve({ status: res.statusCode, data }));
      });
      req.on("error", reject);
      if (body) req.write(body);
      req.end();
    });
  };

  const makeWsClientRequest = () => {
    return new Promise((resolve, reject) => {
      const wsKey = crypto.randomBytes(16).toString("base64");
      const req = http.request({
        hostname: "127.0.0.1",
        port: portA,
        path: "/",
        method: "GET",
        headers: {
          "Connection": "Upgrade",
          "Upgrade": "websocket",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": wsKey,
          "cf-connecting-ip": "198.51.100.77",
          [CLIENT_IP_HEADER]: "v1;1;9.9.9.9;gia-mao"
        }
      });
      req.on("upgrade", (res, socket, head) => {
        resolve({ status: res.statusCode, socket });
      });
      req.on("response", res => {
        resolve({ status: res.statusCode, socket: null });
      });
      req.on("error", reject);
      req.end();
    });
  };

  // 1. POST with secret
  setEnv({ INU_SSO_SECRET: "my-secret" });
  const res1 = await makeClientRequest("/", {
    "cf-connecting-ip": "198.51.100.77",
    [CLIENT_IP_HEADER]: "v1;1;9.9.9.9;gia-mao"
  }, "POST", "ping-body");
  assert.equal(res1.status, 200);
  assert.equal(res1.data, "ping-body");

  // 2. WebSocket with secret
  setEnv({ INU_SSO_SECRET: "my-secret" });
  const wsRes1 = await makeWsClientRequest();
  assert.equal(wsRes1.status, 101);
  if (wsRes1.socket) wsRes1.socket.destroy();

  // 3. POST without secret
  setEnv({});
  const res2 = await makeClientRequest("/", {
    "cf-connecting-ip": "198.51.100.77",
    [CLIENT_IP_HEADER]: "v1;1;9.9.9.9;gia-mao"
  }, "POST", "ping-no-secret");
  assert.equal(res2.status, 200);
  assert.equal(res2.data, "ping-no-secret");

  // 4. WebSocket without secret
  setEnv({});
  const wsRes2 = await makeWsClientRequest();
  assert.equal(wsRes2.status, 101);
  if (wsRes2.socket) wsRes2.socket.destroy();

  // Kiểm tra records ghi nhận ở B
  assert.equal(records.length, 4);

  // Run 1 (POST with secret): ip 198.51.100.77, header starts with "v1;" and no client text
  assert.equal(records[0].ip, "198.51.100.77");
  assert.ok(records[0].header.startsWith("v1;"));
  assert.equal(records[0].header.includes("9.9.9.9"), false);

  // Run 2 (WS with secret): ip 198.51.100.77, header starts with "v1;" and no client text
  assert.equal(records[1].ip, "198.51.100.77");
  assert.ok(records[1].header.startsWith("v1;"));
  assert.equal(records[1].header.includes("9.9.9.9"), false);

  // Run 3 (POST without secret): ip 74.220.52.251, header undefined
  assert.equal(records[2].ip, "74.220.52.251");
  assert.equal(records[2].header, undefined);

  // Run 4 (WS without secret): ip 74.220.52.251, header undefined
  assert.equal(records[3].ip, "74.220.52.251");
  assert.equal(records[3].header, undefined);

  serverA.closeAllConnections();
  serverB.closeAllConnections();
  await new Promise(resolve => serverA.close(resolve));
  await new Promise(resolve => serverB.close(resolve));
});

// Thoát hẳn, vì ca cuối hỏng giữa chừng thì hai máy chủ còn mở
process.exit();
