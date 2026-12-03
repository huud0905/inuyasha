/**
 * Cross-platform runtime helpers for Node.js (local) and Cloudflare Workers.
 * Avoids hard static imports of node:* modules so the bundle loads cleanly in Workers.
 */

import { CONFIG_BUNDLE } from "./config_bundle.js";

const _nodeFs =
  typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? process.getBuiltinModule("node:fs")
    : null;
const _nodePath =
  typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? process.getBuiltinModule("node:path")
    : null;
const _nodeCrypto =
  typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? process.getBuiltinModule("node:crypto")
    : null;
const _nodeUrl =
  typeof process !== "undefined" && typeof process.getBuiltinModule === "function"
    ? process.getBuiltinModule("node:url")
    : null;

let _webRoot = null;
function getWebRoot() {
  if (_webRoot !== null) return _webRoot;
  if (_nodePath && _nodeUrl && typeof import.meta?.url === "string") {
    const here = _nodePath.dirname(_nodeUrl.fileURLToPath(import.meta.url));
    _webRoot = _nodePath.resolve(here, "..");
  } else {
    _webRoot = "";
  }
  return _webRoot;
}

let _runtimeEnvOverrides = {};
export function setRuntimeEnv(envObj) {
  _runtimeEnvOverrides = envObj && typeof envObj === "object" ? envObj : {};
}

export function getEnvVar(name, fallback = undefined) {
  if (_runtimeEnvOverrides && _runtimeEnvOverrides[name] !== undefined) {
    return String(_runtimeEnvOverrides[name]);
  }
  if (typeof process !== "undefined" && process.env && process.env[name] !== undefined) {
    return String(process.env[name]);
  }
  return fallback;
}

export function uuid4() {
  return globalThis.crypto.randomUUID();
}

export function nowTs() {
  return Math.floor(Date.now() / 1000);
}

const _utf8Encoder = new TextEncoder();

export function utf8Bytes(str) {
  return _utf8Encoder.encode(String(str));
}

export function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  const out = new Uint8Array(clean.length >> 1);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pure-JS MD5 + SHA-256 + HMAC-SHA256 + PBKDF2-HMAC-SHA256 (synchronous)
// ---------------------------------------------------------------------------

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = new Uint32Array(64);
for (let i = 0; i < 64; i++) {
  MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
}

export function md5Hex(input) {
  if (_nodeCrypto) {
    return _nodeCrypto.createHash("md5").update(String(input), "utf8").digest("hex");
  }
  const msg = utf8Bytes(input);
  const bitLen = msg.length * 8;
  const padLen = ((56 - ((msg.length + 1) % 64)) + 64) % 64;
  const buf = new Uint8Array(msg.length + 1 + padLen + 8);
  buf.set(msg, 0);
  buf[msg.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(buf.length - 8, bitLen >>> 0, true);
  view.setUint32(buf.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < buf.length; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const sum = (A + F + MD5_K[i] + M[g]) >>> 0;
      const s = MD5_S[i];
      const rot = ((sum << s) | (sum >>> (32 - s))) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rot) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, a0, true);
  ov.setUint32(4, b0, true);
  ov.setUint32(8, c0, true);
  ov.setUint32(12, d0, true);
  return bytesToHex(out);
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(msgBytes) {
  const bitLen = msgBytes.length * 8;
  const padLen = ((56 - ((msgBytes.length + 1) % 64)) + 64) % 64;
  const buf = new Uint8Array(msgBytes.length + 1 + padLen + 8);
  buf.set(msgBytes, 0);
  buf[msgBytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(buf.length - 4, bitLen >>> 0, false);
  view.setUint32(buf.length - 8, Math.floor(bitLen / 0x100000000) >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < buf.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, h0, false); ov.setUint32(4, h1, false); ov.setUint32(8, h2, false); ov.setUint32(12, h3, false);
  ov.setUint32(16, h4, false); ov.setUint32(20, h5, false); ov.setUint32(24, h6, false); ov.setUint32(28, h7, false);
  return out;
}

function hmacSha256(keyBytes, msgBytes) {
  const k = keyBytes.length > 64 ? sha256Bytes(keyBytes) : keyBytes;
  const inner = new Uint8Array(64 + msgBytes.length);
  const outer = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    const b = i < k.length ? k[i] : 0;
    inner[i] = b ^ 0x36;
    outer[i] = b ^ 0x5c;
  }
  inner.set(msgBytes, 64);
  outer.set(sha256Bytes(inner), 64);
  return sha256Bytes(outer);
}

function pbkdf2Sha256Sync(passwordBytes, saltBytes, iterations = 100000, keyLen = 32) {
  if (_nodeCrypto) {
    return new Uint8Array(
      _nodeCrypto.pbkdf2Sync(Buffer.from(passwordBytes), Buffer.from(saltBytes), iterations, keyLen, "sha256")
    );
  }
  const dk = new Uint8Array(keyLen);
  const blockCount = Math.ceil(keyLen / 32);
  let pos = 0;
  for (let blockIdx = 1; blockIdx <= blockCount; blockIdx++) {
    const initSalt = new Uint8Array(saltBytes.length + 4);
    initSalt.set(saltBytes, 0);
    new DataView(initSalt.buffer).setUint32(saltBytes.length, blockIdx, false);
    let u = hmacSha256(passwordBytes, initSalt);
    const t = new Uint8Array(u);
    for (let iter = 1; iter < iterations; iter++) {
      u = hmacSha256(passwordBytes, u);
      for (let j = 0; j < 32; j++) t[j] ^= u[j];
    }
    const copyLen = Math.min(32, keyLen - pos);
    dk.set(t.subarray(0, copyLen), pos);
    pos += copyLen;
  }
  return dk;
}

const _verifiedPwCache = new Map();
const _failedPwCache = new Map();
const _MD5_HEX_RE = /^[0-9a-f]{32}$/i;

function _safeCacheDigest(saltHex, stored, pwdStr) {
  return bytesToHex(sha256Bytes(utf8Bytes(`${saltHex}:${stored}:${pwdStr}`)));
}

export async function hashPwAsync(password, saltHex = null, iterations = 100000) {
  let saltBytes;
  let actualSaltHex = saltHex;
  if (actualSaltHex === null || actualSaltHex === undefined) {
    saltBytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(saltBytes);
    actualSaltHex = bytesToHex(saltBytes);
  } else {
    saltBytes = hexToBytes(actualSaltHex);
  }
  const passBytes = utf8Bytes(password);
  if (globalThis.crypto?.subtle) {
    const key = await globalThis.crypto.subtle.importKey(
      "raw",
      passBytes,
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await globalThis.crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations },
      key,
      256
    );
    return [actualSaltHex, bytesToHex(new Uint8Array(bits))];
  }
  if (_nodeCrypto?.pbkdf2) {
    const buf = await new Promise((resolve, reject) => {
      _nodeCrypto.pbkdf2(Buffer.from(passBytes), Buffer.from(saltBytes), iterations, 32, "sha256", (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      });
    });
    return [actualSaltHex, buf.toString("hex")];
  }
  const dk = pbkdf2Sha256Sync(passBytes, saltBytes, iterations, 32);
  return [actualSaltHex, bytesToHex(dk)];
}

export async function hashPwFastAsync(password, saltHex = null) {
  const pwdStr = String(password ?? "");
  const canonical = _MD5_HEX_RE.test(pwdStr) ? pwdStr.toLowerCase() : md5Hex(pwdStr);
  const [salt, hex] = await hashPwAsync(canonical, saltHex, 10000);
  return [salt, `v2m:${hex}`];
}

export async function verifyPwAsync(inputPwd, saltHex, storedHash) {
  const pwdStr = String(inputPwd ?? "");
  const stored = String(storedHash ?? "");
  const cacheKey = _safeCacheDigest(saltHex, stored, pwdStr);
  if (_verifiedPwCache.has(cacheKey)) return true;
  const failExp = _failedPwCache.get(cacheKey);
  if (failExp && Date.now() < failExp) return false;

  const isV2m = stored.startsWith("v2m:");
  const isV2 = stored.startsWith("v2:");
  const targetHex = isV2m ? stored.slice(4) : isV2 ? stored.slice(3) : stored;
  const iterations = isV2m || isV2 ? 10000 : 100000;

  const isMd5 = _MD5_HEX_RE.test(pwdStr);
  const firstCandidate = isV2m ? (isMd5 ? pwdStr.toLowerCase() : md5Hex(pwdStr)) : pwdStr;
  const [, calc] = await hashPwAsync(firstCandidate, saltHex, iterations);
  if (calc === targetHex) {
    if (_verifiedPwCache.size >= 1024) {
      const oldest = _verifiedPwCache.keys().next().value;
      if (oldest !== undefined) _verifiedPwCache.delete(oldest);
    }
    _verifiedPwCache.set(cacheKey, true);
    _failedPwCache.delete(cacheKey);
    return true;
  }
  // For v2m (canonical MD5) or when client already sent a 32-char MD5 hex, no 2nd PBKDF2 needed
  if (isV2m || isMd5) {
    if (_failedPwCache.size >= 1024) _failedPwCache.clear();
    _failedPwCache.set(cacheKey, Date.now() + 10_000);
    return false;
  }

  const md5Input = md5Hex(pwdStr);
  const [, md5Calc] = await hashPwAsync(md5Input, saltHex, iterations);
  if (md5Calc === targetHex) {
    if (_verifiedPwCache.size >= 1024) {
      const oldest = _verifiedPwCache.keys().next().value;
      if (oldest !== undefined) _verifiedPwCache.delete(oldest);
    }
    _verifiedPwCache.set(cacheKey, true);
    _failedPwCache.delete(cacheKey);
    return true;
  }
  if (_failedPwCache.size >= 1024) _failedPwCache.clear();
  _failedPwCache.set(cacheKey, Date.now() + 10_000);
  return false;
}

export function hashPw(password, saltHex = null, iterations = 100000) {
  let saltBytes;
  let actualSaltHex = saltHex;
  if (actualSaltHex === null || actualSaltHex === undefined) {
    saltBytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(saltBytes);
    actualSaltHex = bytesToHex(saltBytes);
  } else {
    saltBytes = hexToBytes(actualSaltHex);
  }
  const passBytes = utf8Bytes(password);
  if (_nodeCrypto?.pbkdf2Sync) {
    const buf = _nodeCrypto.pbkdf2Sync(Buffer.from(passBytes), Buffer.from(saltBytes), iterations, 32, "sha256");
    return [actualSaltHex, buf.toString("hex")];
  }
  const dk = pbkdf2Sha256Sync(passBytes, saltBytes, iterations, 32);
  return [actualSaltHex, bytesToHex(dk)];
}

export function verifyPw(inputPwd, saltHex, storedHash) {
  const pwdStr = String(inputPwd ?? "");
  const stored = String(storedHash ?? "");
  const isV2m = stored.startsWith("v2m:");
  const isV2 = stored.startsWith("v2:");
  const targetHex = isV2m ? stored.slice(4) : isV2 ? stored.slice(3) : stored;
  const iterations = isV2m || isV2 ? 10000 : 100000;
  const isMd5 = _MD5_HEX_RE.test(pwdStr);
  const firstCandidate = isV2m ? (isMd5 ? pwdStr.toLowerCase() : md5Hex(pwdStr)) : pwdStr;
  const [, calc] = hashPw(firstCandidate, saltHex, iterations);
  if (calc === targetHex) return true;
  if (isV2m || isMd5) return false;
  const md5Input = md5Hex(pwdStr);
  const [, md5Calc] = hashPw(md5Input, saltHex, iterations);
  return md5Calc === targetHex;
}

// ---------------------------------------------------------------------------
// Config / Lua Table Loaders (Local fs OR Worker CONFIG_BUNDLE)
// ---------------------------------------------------------------------------

export function parseLuaItemsTable(text) {
  if (!text) return {};
  const marker = "items = {";
  const idx = text.indexOf(marker);
  if (idx < 0) return {};
  const body = text.slice(idx + marker.length);
  const items = {};
  const blockRe = /^([ \t]*)\[(\d+)\]\s*=\s*\{\r?\n([\s\S]*?)^\1\},?/gm;
  const strRe = /^([A-Za-z0-9_]+)\s*=\s*"((?:[^"\\]|\\.)*)",?$/;
  const numRe = /^([A-Za-z0-9_]+)\s*=\s*(-?\d+(?:\.\d+)?),?$/;

  let m;
  while ((m = blockRe.exec(body)) !== null) {
    const itemId = parseInt(m[2], 10);
    const rec = { ID: itemId };
    const lines = m[3].split(/\r?\n/);
    for (const line of lines) {
      const s = line.trim();
      const sm = strRe.exec(s);
      if (sm) {
        rec[sm[1]] = sm[2].replace(/\\"/g, '"');
        continue;
      }
      const nm = numRe.exec(s);
      if (nm) {
        const valS = nm[2];
        rec[nm[1]] = valS.includes(".") ? parseFloat(valS) : parseInt(valS, 10);
      }
    }
    items[itemId] = rec;
  }
  return items;
}

const _CFG_CACHE = new Map();

function readLocalText(relParts) {
  if (!_nodeFs || !_nodePath) return null;
  const root = getWebRoot();
  if (!root) return null;
  const full = _nodePath.join(root, ...relParts);
  if (!_nodeFs.existsSync(full)) return null;
  let txt = _nodeFs.readFileSync(full, "utf8");
  if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1);
  return txt;
}

function _parseLuaValue(src, pos) {
  const len = src.length;
  const skipWs = () => {
    while (pos < len) {
      const ch = src[pos];
      if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
        pos += 1;
        continue;
      }
      if (ch === "-" && src[pos + 1] === "-") {
        if (src[pos + 2] === "[" && src[pos + 3] === "[") {
          const end = src.indexOf("]]", pos + 4);
          pos = end >= 0 ? end + 2 : len;
        } else {
          while (pos < len && src[pos] !== "\n") pos += 1;
        }
        continue;
      }
      break;
    }
  };

  skipWs();
  if (pos >= len) return [null, pos];
  const ch = src[pos];

  if (ch === "{") {
    pos += 1;
    const obj = {};
    const arr = [];
    let isArray = true;
    while (pos < len) {
      skipWs();
      if (pos >= len || src[pos] === "}") {
        if (src[pos] === "}") pos += 1;
        break;
      }
      let key = null;
      if (src[pos] === "[") {
        pos += 1;
        let kVal;
        [kVal, pos] = _parseLuaValue(src, pos);
        skipWs();
        if (src[pos] === "]") pos += 1;
        skipWs();
        if (src[pos] === "=") pos += 1;
        key = String(kVal);
        isArray = false;
      } else {
        const savePos = pos;
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(src.slice(pos, pos + 80));
        if (m) {
          key = m[1];
          pos = savePos + m[0].length;
          isArray = false;
        }
      }
      let val;
      [val, pos] = _parseLuaValue(src, pos);
      if (key !== null) {
        obj[key] = val;
      } else {
        arr.push(val);
        obj[String(arr.length)] = val;
      }
      skipWs();
      if (src[pos] === "," || src[pos] === ";") pos += 1;
    }
    return [isArray && arr.length > 0 ? arr : obj, pos];
  }

  if (ch === "[" && src[pos + 1] === "[") {
    const end = src.indexOf("]]", pos + 2);
    if (end >= 0) return [src.slice(pos + 2, end), end + 2];
    return [src.slice(pos + 2), len];
  }

  if (ch === '"' || ch === "'") {
    const quote = ch;
    pos += 1;
    let out = "";
    while (pos < len && src[pos] !== quote) {
      if (src[pos] === "\\" && pos + 1 < len) {
        const nxt = src[pos + 1];
        if (nxt === "n") out += "\n";
        else if (nxt === "r") out += "\r";
        else if (nxt === "t") out += "\t";
        else out += nxt;
        pos += 2;
      } else {
        out += src[pos];
        pos += 1;
      }
    }
    if (src[pos] === quote) pos += 1;
    return [out, pos];
  }

  if (src.startsWith("true", pos) && !/[A-Za-z0-9_]/.test(src[pos + 4] || "")) return [true, pos + 4];
  if (src.startsWith("false", pos) && !/[A-Za-z0-9_]/.test(src[pos + 5] || "")) return [false, pos + 5];
  if (src.startsWith("nil", pos) && !/[A-Za-z0-9_]/.test(src[pos + 3] || "")) return [null, pos + 3];

  const nm = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(src.slice(pos, pos + 40));
  if (nm) {
    pos += nm[0].length;
    return [nm[0].includes(".") || nm[0].includes("e") || nm[0].includes("E") ? parseFloat(nm[0]) : parseInt(nm[0], 10), pos];
  }

  const idm = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(pos, pos + 80));
  if (idm) {
    pos += idm[0].length;
    return [idm[0], pos];
  }

  return [null, pos + 1];
}

export function parseLuaConfigTable(text) {
  if (!text || typeof text !== "string") return null;
  const m = /(?:^|\r?\n)\s*(?:local\s+)?[A-Za-z0-9_]+\s*=\s*\{/.exec(text);
  const startBrace = m ? m.index + m[0].length - 1 : text.indexOf("{");
  if (startBrace < 0) return null;
  const [tbl] = _parseLuaValue(text, startBrace);
  return tbl && typeof tbl === "object" ? tbl : null;
}

export function loadCfg(filename) {
  if (_CFG_CACHE.has(filename)) return _CFG_CACHE.get(filename);

  let parsed = null;
  if (Object.prototype.hasOwnProperty.call(CONFIG_BUNDLE, filename)) {
    parsed = CONFIG_BUNDLE[filename];
  } else if (String(filename).endsWith(".lua")) {
    const luaTxt =
      readLocalText(["public", "src", "Config", filename]) ??
      readLocalText(["src", "data", "Config", filename]) ??
      readLocalText(["data", filename]);
    if (luaTxt !== null) {
      parsed = luaTxt;
    }
  } else {
    const txt =
      readLocalText(["src", "data", "Config", filename]) ??
      readLocalText(["data", filename]);
    if (txt !== null) {
      parsed = JSON.parse(txt);
    } else if (String(filename).endsWith(".json")) {
      // Production fallback (Render does not deploy untracked src/data/*.json;
      // public/src/Config/*.lua IS tracked in git and parsed recursively here)
      const luaName = String(filename).slice(0, -5) + ".lua";
      const luaTxt =
        readLocalText(["public", "src", "Config", luaName]) ??
        readLocalText(["src", "data", "Config", luaName]) ??
        readLocalText(["data", luaName]);
      if (luaTxt !== null) {
        parsed = parseLuaConfigTable(luaTxt);
      }
    }
  }
  if (parsed === null) {
    throw new Error(`Missing config file: ${filename}`);
  }
  _CFG_CACHE.set(filename, parsed);
  return parsed;
}

export function loadItems(filename) {
  const data = loadCfg(filename);
  if (data && typeof data === "object" && !Array.isArray(data) && "items" in data) {
    return data.items;
  }
  return data;
}

export function getR25Config() {
  return loadCfg("r25_config.json");
}

export function resolveHeroRebornClassId(hmCfg) {
  if (!hmCfg || typeof hmCfg !== "object") return 13;
  const rawRb = Math.trunc(Number(hmCfg.rebornClassID ?? 0));
  if (rawRb > 0) return rawRb;
  const mid = Math.trunc(Number(hmCfg.ID ?? 0));
  const sp = Math.trunc(Number(hmCfg.specialType ?? hmCfg.SpecialType ?? 0));
  const stepCls = Math.trunc(Number(hmCfg.stepUpClassID ?? 0));
  if (sp === 255 || stepCls === 255 || mid === 12010018 || mid === 12010019) return 255;
  const quality = Math.trunc(Number(hmCfg.quality ?? 0));
  const valueLv = Math.trunc(Number(hmCfg.valueLv ?? 0));
  if (quality >= 18 || valueLv >= 16) return 16;
  if (quality >= 15 || valueLv >= 15) return 15;
  return 13;
}

export function normalizeHeroRebornId(hmCfg, rawRebornId) {
  const expectedCls = resolveHeroRebornClassId(hmCfg);
  const baseId = expectedCls * 1000;
  const curId = Math.trunc(Number(rawRebornId ?? 0));
  if (!Number.isFinite(curId) || curId < 1000) return baseId;
  const curCls = Math.floor(curId / 1000);
  const offset = curId % 1000;
  // Auto-migrate heroes previously placed on fallback class 13 (max 5.9) onto their true class track (15/16/255)
  if (curCls === 13 && expectedCls > 13 && offset >= 0 && offset <= 99) {
    return expectedCls * 1000 + offset;
  }
  return curId;
}

let _HERO_MODELS_CACHE = null;
function _normalizeRedProtagonistHeroModels(tbl) {
  if (!tbl || typeof tbl !== "object") return tbl;
  for (const row of Object.values(tbl)) {
    if (row && typeof row === "object" && !Number(row.rebornClassID)) {
      const resolved = resolveHeroRebornClassId(row);
      if (resolved > 0) row.rebornClassID = resolved;
    }
  }
  return tbl;
}
export function getHeroModels() {
  if (_HERO_MODELS_CACHE) return _HERO_MODELS_CACHE;
  const luaKey = "HeroModel.lua";
  if (CONFIG_BUNDLE[luaKey]) {
    _HERO_MODELS_CACHE = _normalizeRedProtagonistHeroModels(parseLuaItemsTable(CONFIG_BUNDLE[luaKey]));
    return _HERO_MODELS_CACHE;
  }
  const luaTxt = readLocalText(["public", "src", "Config", "HeroModel.lua"]);
  if (luaTxt) {
    _HERO_MODELS_CACHE = _normalizeRedProtagonistHeroModels(parseLuaItemsTable(luaTxt));
    return _HERO_MODELS_CACHE;
  }
  const jsonItems = loadItems("HeroModel.json") || {};
  const out = {};
  if (Array.isArray(jsonItems)) {
    for (const row of jsonItems) {
      if (row && row.ID !== undefined) out[Number(row.ID)] = row;
    }
  } else {
    for (const [k, v] of Object.entries(jsonItems)) {
      out[Number(k)] = v;
    }
  }
  _HERO_MODELS_CACHE = _normalizeRedProtagonistHeroModels(out);
  return _HERO_MODELS_CACHE;
}

let _EQUIP_MODELS_CACHE = null;
export function getEquipModels() {
  if (_EQUIP_MODELS_CACHE) return _EQUIP_MODELS_CACHE;
  const luaKey = "EquipModel.lua";
  if (CONFIG_BUNDLE[luaKey]) {
    _EQUIP_MODELS_CACHE = parseLuaItemsTable(CONFIG_BUNDLE[luaKey]);
    return _EQUIP_MODELS_CACHE;
  }
  const luaTxt = readLocalText(["public", "src", "Config", "EquipModel.lua"]);
  if (luaTxt) {
    _EQUIP_MODELS_CACHE = parseLuaItemsTable(luaTxt);
    return _EQUIP_MODELS_CACHE;
  }
  const jsonItems = loadItems("EquipModel.json") || {};
  const out = {};
  if (Array.isArray(jsonItems)) {
    for (const row of jsonItems) {
      if (row && row.ID !== undefined) out[Number(row.ID)] = row;
    }
  } else {
    for (const [k, v] of Object.entries(jsonItems)) {
      out[Number(k)] = v;
    }
  }
  _EQUIP_MODELS_CACHE = out;
  return _EQUIP_MODELS_CACHE;
}

export const HERO_MODELS = getHeroModels();
export const EQUIP_MODELS = getEquipModels();
