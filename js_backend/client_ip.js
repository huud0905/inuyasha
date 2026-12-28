import crypto from "node:crypto";
import { isIP } from "node:net";

export const CLIENT_IP_HEADER = "x-inu-client-ip";
const MAX_SKEW_SEC = 120;
const stats = { signed: 0, unsigned: 0, badSig: 0 };
// Giữ nguyên 1 IP cho mỗi request để tránh đếm trùng thống kê khi gọi nhiều lần
const known = new WeakMap();

function clusterKey() {
  // Không đặt giá trị mặc định: thiếu bí mật dùng chung thì từ chối ký và xác thực
  return String(process.env.INU_SSO_SECRET || process.env.ADMIN_KEY || "").trim();
}

function mac(key, ts, ip) {
  return crypto.createHmac("sha256", key).update(`client-ip:v1:${ts}:${ip}`).digest("hex");
}

function plainIp(value) {
  // Chuẩn hóa IPv4-mapped IPv6 từ socket Node để kiểm tra loopback chính xác
  const s = String(value ?? "").trim().replace(/^::ffff:/i, "");
  return isIP(s) ? s : "";
}

function lastForwarded(req) {
  // Lấy phần tử cuối do proxy đáng tin cậy gắn thêm vào cuối X-Forwarded-For
  const raw = String(req?.headers?.["x-forwarded-for"] || "");
  if (!raw) return "";
  const last = raw.split(",").pop().trim();
  return isIP(last) ? last : "";
}

export function signClientIp(ip, nowMs = Date.now()) {
  const key = clusterKey();
  if (!key || typeof ip !== "string" || !isIP(ip)) return "";
  const ts = Math.floor(nowMs / 1000);
  return `v1;${ts};${ip};${mac(key, ts, ip)}`;
}

function verifyClientIp(raw, nowMs = Date.now()) {
  const key = clusterKey();
  if (!key) return "";
  const parts = String(raw).split(";");
  if (parts.length !== 4) return "";

  const [ver, tsStr, ip, sig] = parts;
  if (ver !== "v1" || !/^\d{1,12}$/.test(tsStr)) return "";

  const ts = Number(tsStr);
  const now = Math.floor(nowMs / 1000);
  // Giới hạn lệch đồng hồ để chặn dùng lại chữ ký cũ
  if (Math.abs(now - ts) > MAX_SKEW_SEC) return "";
  if (!isIP(ip) || !/^[0-9a-f]{64}$/.test(sig)) return "";

  const expected = mac(key, ts, ip);
  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  // So sánh hằng thời gian để tránh lộ chữ ký qua timing attack
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return "";
  return ip;
}

function readClientIp(req) {
  // Trên Render, Cloudflare luôn ghi đè header gốc nên có thể tin trực tiếp
  if (process.env.RENDER) {
    for (const header of ["cf-connecting-ip", "true-client-ip"]) {
      const val = String(req?.headers?.[header] || "").trim();
      if (isIP(val)) return val;
    }
    return lastForwarded(req) || req?.socket?.remoteAddress || "127.0.0.1";
  }

  // Trên VPS/PC, chỉ tin IP chuyển tiếp từ standby khi có chữ ký hợp lệ của cụm
  const signed = req?.headers?.[CLIENT_IP_HEADER];
  if (signed) {
    const ip = verifyClientIp(signed);
    if (ip) {
      stats.signed += 1;
      return ip;
    }
    stats.badSig += 1;
  } else if (req?.headers?.["x-inu-proxied-by"]) {
    // Standby đời cũ chưa ký: chỉ ghi nhận thống kê, vẫn dùng địa chỉ Caddy thấy
    stats.unsigned += 1;
  }

  const peer = plainIp(req?.socket?.remoteAddress);
  // Chỉ tin X-Forwarded-For khi kết nối đi qua reverse proxy nội bộ (loopback)
  if (!peer || peer === "::1" || peer.startsWith("127.")) {
    return lastForwarded(req) || peer || "127.0.0.1";
  }
  // Kết nối trực tiếp thì X-Forwarded-For có thể bị client tự bịa
  return peer;
}

export function getTrustedClientIp(req) {
  if (!req || typeof req !== "object") return "127.0.0.1";
  if (known.has(req)) return known.get(req);
  const ip = readClientIp(req);
  known.set(req, ip);
  return ip;
}

export function clientIpStats() {
  return {
    mode: process.env.RENDER ? "cloudflare" : "proxy",
    canSign: Boolean(clusterKey()),
    ...stats,
  };
}
