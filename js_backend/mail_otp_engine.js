/**
 * InuYasha Unified Email & Registration OTP Engine (Zero external npm packages)
 * Supports:
 *   1. Brevo Transactional Email API (https://api.brevo.com/v3/smtp/email)
 *   2. Resend Email API (https://api.resend.com/emails)
 *   3. Gmail SMTP via App Password using Node.js built-in `node:tls` (smtp.gmail.com:465)
 *
 * Config priority: Admin DB (`mail_otp_config` in global shared state) -> Env vars
 * (BREVO_API_KEY / BREVO_SENDER_EMAIL / RESEND_API_KEY / GMAIL_USER / GMAIL_APP_PASSWORD).
 */

import crypto from "node:crypto";
import tls from "node:tls";
import { getEnvVar, nowTs } from "./runtime_env.js";
import * as mp from "./multiplayer_store.js";

const MAIL_CONFIG_KEY = "mail_otp_config";
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_COOLDOWN_MS = 60 * 1000; // 60 seconds
const OTP_MAX_PER_HOUR = 6;
const OTP_MAX_ATTEMPTS = 5;

const REGISTER_OTP_STORE = new Map(); // normEmail -> { hash, salt, expiresAt, lastSentAt, attempts, hourWindowStart, hourCount }

function cleanStr(v, maxLen = 200) {
  return String(v ?? "")
    .replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "")
    .trim()
    .slice(0, maxLen);
}

export function normalizeEmail(email) {
  return cleanStr(email, 160).toLowerCase();
}

export function isValidEmail(email) {
  const s = normalizeEmail(email);
  return Boolean(s && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s));
}

function hashOtpCode(salt, code) {
  return crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

function emailKeyHash(normEmail) {
  return crypto.createHash("sha256").update(`reg_otp:${normEmail}`).digest("hex").slice(0, 24);
}

function maskSecret(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (s.length <= 8) return "****";
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function defaultMailConfig() {
  return {
    provider: "auto", // auto | brevo | resend | gmail
    senderName: "InuYasha — Khuyển Dạ Xoa",
    senderEmail: "",
    brevoApiKey: "",
    resendApiKey: "",
    gmailUser: "",
    gmailAppPassword: "",
    requireRegisterOtp: true,
    updatedAt: 0,
  };
}

export function getMailOtpConfig(conn) {
  const base = defaultMailConfig();
  let saved = {};
  if (conn) {
    try {
      saved = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, MAIL_CONFIG_KEY, () => ({})) || {};
    } catch {
      saved = {};
    }
  }
  const providerRaw = cleanStr(saved.provider || base.provider, 20).toLowerCase();
  const provider = ["auto", "brevo", "resend", "gmail"].includes(providerRaw) ? providerRaw : "auto";
  return {
    provider,
    senderName: cleanStr(saved.senderName || getEnvVar("BREVO_SENDER_NAME", "") || base.senderName, 80) || base.senderName,
    senderEmail: normalizeEmail(saved.senderEmail || getEnvVar("BREVO_SENDER_EMAIL", "") || getEnvVar("MAIL_FROM_EMAIL", "")),
    brevoApiKey: cleanStr(saved.brevoApiKey || getEnvVar("BREVO_API_KEY", ""), 200),
    resendApiKey: cleanStr(saved.resendApiKey || getEnvVar("RESEND_API_KEY", ""), 200),
    gmailUser: normalizeEmail(saved.gmailUser || getEnvVar("GMAIL_USER", "")),
    gmailAppPassword: cleanStr(saved.gmailAppPassword || getEnvVar("GMAIL_APP_PASSWORD", ""), 64).replace(/\s+/g, ""),
    requireRegisterOtp: saved.requireRegisterOtp !== undefined ? Boolean(saved.requireRegisterOtp) : true,
    updatedAt: mp.safeInt(saved.updatedAt, 0),
    _sources: {
      brevoFromEnv: Boolean(!saved.brevoApiKey && getEnvVar("BREVO_API_KEY", "")),
      resendFromEnv: Boolean(!saved.resendApiKey && getEnvVar("RESEND_API_KEY", "")),
      gmailFromEnv: Boolean(!saved.gmailAppPassword && getEnvVar("GMAIL_APP_PASSWORD", "")),
    },
  };
}

export function getAdminMailOtpConfig(conn) {
  const cfg = getMailOtpConfig(conn);
  const readyProviders = [];
  if (cfg.brevoApiKey && (cfg.senderEmail || cfg.gmailUser)) readyProviders.push("brevo");
  if (cfg.resendApiKey && (cfg.senderEmail || cfg.gmailUser)) readyProviders.push("resend");
  if (cfg.gmailUser && cfg.gmailAppPassword) readyProviders.push("gmail");
  return {
    provider: cfg.provider,
    senderName: cfg.senderName,
    senderEmail: cfg.senderEmail,
    gmailUser: cfg.gmailUser,
    requireRegisterOtp: cfg.requireRegisterOtp,
    brevoConfigured: Boolean(cfg.brevoApiKey),
    brevoApiKeyMasked: maskSecret(cfg.brevoApiKey),
    resendConfigured: Boolean(cfg.resendApiKey),
    resendApiKeyMasked: maskSecret(cfg.resendApiKey),
    gmailConfigured: Boolean(cfg.gmailUser && cfg.gmailAppPassword),
    gmailAppPasswordMasked: maskSecret(cfg.gmailAppPassword),
    readyProviders,
    ready: readyProviders.length > 0,
    updatedAt: cfg.updatedAt,
  };
}

export function saveMailOtpConfig(conn, body = {}) {
  const prev = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, MAIL_CONFIG_KEY, () => defaultMailConfig()) || defaultMailConfig();
  const providerRaw = cleanStr(body.provider ?? prev.provider, 20).toLowerCase();
  const provider = ["auto", "brevo", "resend", "gmail"].includes(providerRaw) ? providerRaw : "auto";

  const next = {
    provider,
    senderName: cleanStr(body.senderName ?? prev.senderName, 80) || "InuYasha — Khuyển Dạ Xoa",
    senderEmail: body.senderEmail !== undefined ? normalizeEmail(body.senderEmail) : normalizeEmail(prev.senderEmail),
    brevoApiKey:
      body.clearBrevoKey
        ? ""
        : (cleanStr(body.brevoApiKey, 200) || cleanStr(prev.brevoApiKey, 200)),
    resendApiKey:
      body.clearResendKey
        ? ""
        : (cleanStr(body.resendApiKey, 200) || cleanStr(prev.resendApiKey, 200)),
    gmailUser: body.gmailUser !== undefined ? normalizeEmail(body.gmailUser) : normalizeEmail(prev.gmailUser),
    gmailAppPassword:
      body.clearGmailPass
        ? ""
        : (cleanStr(body.gmailAppPassword, 64).replace(/\s+/g, "") || cleanStr(prev.gmailAppPassword, 64).replace(/\s+/g, "")),
    requireRegisterOtp: body.requireRegisterOtp !== undefined ? Boolean(body.requireRegisterOtp) : prev.requireRegisterOtp !== false,
    updatedAt: nowTs(),
  };

  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, MAIL_CONFIG_KEY, next);
  conn.commit();
  return getAdminMailOtpConfig(conn);
}

// ---------------------------------------------------------------------------
// Low-level Transport Senders (Brevo / Resend / Pure-Node Gmail SMTPS)
// ---------------------------------------------------------------------------

async function sendViaBrevo({ apiKey, senderName, senderEmail, toEmail, subject, html }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail }],
        subject,
        htmlContent: html,
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Brevo API lỗi HTTP ${resp.status}: ${errText.slice(0, 160)}`);
    }
    return { ok: true, provider: "brevo" };
  } finally {
    clearTimeout(timer);
  }
}

async function sendViaResend({ apiKey, senderName, senderEmail, toEmail, subject, html }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const fromHeader = senderName ? `${senderName} <${senderEmail}>` : senderEmail;
    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromHeader,
        to: [toEmail],
        subject,
        html,
      }),
      signal: ctrl.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(`Resend API lỗi HTTP ${resp.status}: ${errText.slice(0, 160)}`);
    }
    return { ok: true, provider: "resend" };
  } finally {
    clearTimeout(timer);
  }
}

function encodeMimeHeaderUtf8(str) {
  const b64 = Buffer.from(String(str || ""), "utf8").toString("base64");
  return `=?UTF-8?B?${b64}?=`;
}

function sendViaGmailSmtps({ gmailUser, gmailAppPassword, senderName, toEmail, subject, html }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };

    const socket = tls.connect(
      { host: "smtp.gmail.com", port: 465, servername: "smtp.gmail.com", timeout: 12000 },
      () => {}
    );

    let buf = "";
    let step = 0;

    const b64Body = Buffer.from(html, "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n");
    const mimeMsg = [
      `From: ${encodeMimeHeaderUtf8(senderName)} <${gmailUser}>`,
      `To: <${toEmail}>`,
      `Subject: ${encodeMimeHeaderUtf8(subject)}`,
      "MIME-Version: 1.0",
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      b64Body,
      ".",
    ].join("\r\n");

    const commands = [
      () => `EHLO inuyasha.local\r\n`,
      () => `AUTH LOGIN\r\n`,
      () => `${Buffer.from(gmailUser, "utf8").toString("base64")}\r\n`,
      () => `${Buffer.from(gmailAppPassword, "utf8").toString("base64")}\r\n`,
      () => `MAIL FROM:<${gmailUser}>\r\n`,
      () => `RCPT TO:<${toEmail}>\r\n`,
      () => `DATA\r\n`,
      () => `${mimeMsg}\r\n`,
      () => `QUIT\r\n`,
    ];

    socket.on("timeout", () => finish(new Error("Gmail SMTP quá thời gian chờ (timeout 12s).")));
    socket.on("error", (err) => finish(new Error(`Lỗi kết nối Gmail SMTP: ${err.message}`)));
    socket.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() || "";
      for (const line of lines) {
        if (!line) continue;
        // Wait for final line of multi-line SMTP response (code followed by space, not hyphen)
        if (/^\d{3}-/.test(line)) continue;
        const code = parseInt(line.slice(0, 3), 10);
        if (!Number.isFinite(code)) continue;
        if (code >= 400) {
          return finish(new Error(`Gmail SMTP từ chối (${code}): ${line.slice(4, 160)}`));
        }
        if (step < commands.length) {
          socket.write(commands[step]());
          step += 1;
        } else {
          return finish(null, { ok: true, provider: "gmail" });
        }
      }
    });
    socket.on("end", () => {
      if (!settled && step >= commands.length) {
        finish(null, { ok: true, provider: "gmail" });
      } else if (!settled) {
        finish(new Error("Gmail SMTP đóng kết nối sớm trước khi hoàn tất."));
      }
    });
  });
}

function buildOtpHtml({ toEmail, otpCode, purpose, account }) {
  const isRegister = purpose === "register";
  const isTest = purpose === "test";
  const title = isTest
    ? "InuYasha — Kiểm Tra Kết Nối Email OTP"
    : isRegister
    ? "InuYasha — Xác Thực Đăng Ký Tài Khoản"
    : "InuYasha — Khôi Phục Mật Khẩu";
  const lead = isTest
    ? `Đây là email kiểm tra từ Bảng Quản Trị hệ thống gửi tới <strong>${toEmail}</strong>.`
    : isRegister
    ? `Bạn vừa yêu cầu tạo tài khoản <strong>${account || toEmail}</strong>. Vui lòng nhập mã xác thực OTP bên dưới để hoàn tất đăng ký:`
    : `Bạn vừa yêu cầu đặt lại mật khẩu cho tài khoản <strong>${account || toEmail}</strong>. Mã xác thực OTP của bạn là:`;

  return `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#12090d;color:#f8f1eb;border-radius:14px;border:1px solid #d4941f;">
      <h2 style="margin:0 0 12px;color:#fde68a;text-align:center;">${title}</h2>
      <p style="font-size:14px;line-height:1.6;color:#eadbdd;">Xin chào chiến binh,</p>
      <p style="font-size:14px;line-height:1.6;color:#eadbdd;">${lead}</p>
      <div style="margin:20px 0;padding:16px;text-align:center;background:#241118;border-radius:10px;border:1px dashed #f5c85b;">
        <span style="font-size:34px;font-weight:800;letter-spacing:9px;color:#fde68a;">${otpCode}</span>
      </div>
      <p style="font-size:13px;color:#c2adb1;">Mã có hiệu lực trong <strong>5 phút</strong> và chỉ sử dụng 1 lần. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.</p>
    </div>`.trim();
}

export async function sendOtpEmail(conn, { toEmail, otpCode, purpose = "register", account = "" }) {
  const cleanTo = normalizeEmail(toEmail);
  if (!isValidEmail(cleanTo)) {
    throw new Error("Địa chỉ email nhận OTP không hợp lệ!");
  }
  const cfg = getMailOtpConfig(conn);
  const subject =
    purpose === "test"
      ? `[InuYasha] Kiểm tra cấu hình Email OTP thành công (${otpCode})`
      : purpose === "register"
      ? `[InuYasha] Mã OTP đăng ký tài khoản: ${otpCode}`
      : `[InuYasha] Mã OTP đặt lại mật khẩu: ${otpCode}`;
  const html = buildOtpHtml({ toEmail: cleanTo, otpCode, purpose, account });

  const order = [];
  if (cfg.provider === "brevo") order.push("brevo");
  else if (cfg.provider === "resend") order.push("resend");
  else if (cfg.provider === "gmail") order.push("gmail");
  else order.push("brevo", "resend", "gmail");

  const errors = [];
  for (const p of order) {
    if (p === "brevo" && cfg.brevoApiKey && (cfg.senderEmail || cfg.gmailUser)) {
      try {
        return await sendViaBrevo({
          apiKey: cfg.brevoApiKey,
          senderName: cfg.senderName,
          senderEmail: cfg.senderEmail || cfg.gmailUser,
          toEmail: cleanTo,
          subject,
          html,
        });
      } catch (e) {
        errors.push(e.message);
      }
    } else if (p === "resend" && cfg.resendApiKey && (cfg.senderEmail || cfg.gmailUser)) {
      try {
        return await sendViaResend({
          apiKey: cfg.resendApiKey,
          senderName: cfg.senderName,
          senderEmail: cfg.senderEmail || cfg.gmailUser,
          toEmail: cleanTo,
          subject,
          html,
        });
      } catch (e) {
        errors.push(e.message);
      }
    } else if (p === "gmail" && cfg.gmailUser && cfg.gmailAppPassword) {
      try {
        return await sendViaGmailSmtps({
          gmailUser: cfg.gmailUser,
          gmailAppPassword: cfg.gmailAppPassword,
          senderName: cfg.senderName,
          toEmail: cleanTo,
          subject,
          html,
        });
      } catch (e) {
        errors.push(e.message);
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(errors[0]);
  }
  throw new Error(
    "Hệ thống chưa cấu hình gửi Email OTP (Brevo / Resend / Gmail App Password). Vui lòng cấu hình trong trang Admin -> Cấu Hình Hệ Thống!"
  );
}

export async function sendTestOtpEmail(conn, toEmail) {
  const code = String(crypto.randomInt(100000, 1000000));
  const res = await sendOtpEmail(conn, { toEmail, otpCode: code, purpose: "test" });
  return { ok: true, provider: res.provider, testCode: code, toEmail: normalizeEmail(toEmail) };
}

// ---------------------------------------------------------------------------
// Registration OTP Issue & Verify (RAM + SQLite/Turso Shared State)
// ---------------------------------------------------------------------------

function loadRegisterOtpRecord(conn, normEmail) {
  const mem = REGISTER_OTP_STORE.get(normEmail);
  if (mem) return mem;
  if (!conn) return null;
  try {
    const dbRec = mp.loadSharedState(conn, `reg_otp:${emailKeyHash(normEmail)}`, "otp", () => null);
    if (dbRec && dbRec.hash) {
      REGISTER_OTP_STORE.set(normEmail, dbRec);
      return dbRec;
    }
  } catch {}
  return null;
}

function saveRegisterOtpRecord(conn, normEmail, record) {
  if (!record) {
    REGISTER_OTP_STORE.delete(normEmail);
    if (conn) {
      try {
        mp.saveSharedState(conn, `reg_otp:${emailKeyHash(normEmail)}`, "otp", { used: true, clearedAt: nowTs() });
      } catch {}
    }
    return;
  }
  REGISTER_OTP_STORE.set(normEmail, record);
  if (conn) {
    try {
      mp.saveSharedState(conn, `reg_otp:${emailKeyHash(normEmail)}`, "otp", record);
    } catch {}
  }
}

export function isRegisterOtpRequired(conn) {
  return getMailOtpConfig(conn).requireRegisterOtp !== false;
}

export async function sendRegisterOtp(conn, { email, account = "" }) {
  const normEmail = normalizeEmail(email);
  const normAccount = cleanStr(account || normEmail, 48).toLowerCase();

  if (!isValidEmail(normEmail)) {
    return { ok: false, state: -1110008, status: 400, error: "Vui lòng nhập đúng địa chỉ Email hợp lệ để nhận mã OTP!" };
  }

  // Check if account or email already exists in accounts table
  if (conn) {
    const dupAcc = conn
      .execute("SELECT account_id FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1", [normAccount])
      .fetchone();
    if (dupAcc) {
      return { ok: false, state: -1110006, status: 400, error: "Tài khoản này đã được đăng ký! Vui lòng đăng nhập hoặc chọn tên khác." };
    }
    if (normEmail !== normAccount) {
      const dupEmailAcc = conn
        .execute("SELECT account_id FROM accounts WHERE LOWER(account_key) = LOWER(?) LIMIT 1", [normEmail])
        .fetchone();
      if (dupEmailAcc) {
        return { ok: false, state: -1110006, status: 400, error: "Email này đã được sử dụng cho một tài khoản khác!" };
      }
    }
  }

  const nowMs = Date.now();
  const prev = loadRegisterOtpRecord(conn, normEmail);
  if (prev && !prev.used) {
    const waitMs = OTP_COOLDOWN_MS - (nowMs - Number(prev.lastSentAt || 0));
    if (waitMs > 0) {
      const waitSec = Math.ceil(waitMs / 1000);
      return {
        ok: false,
        state: -1110013,
        status: 429,
        error: `Vui lòng đợi ${waitSec} giây trước khi gửi lại mã OTP!`,
      };
    }
    const sameHour = nowMs - Number(prev.hourWindowStart || 0) < 3600_000;
    if (sameHour && Number(prev.hourCount || 0) >= OTP_MAX_PER_HOUR) {
      return {
        ok: false,
        state: -1110014,
        status: 429,
        error: "Bạn đã gửi OTP quá nhiều lần trong 1 giờ. Vui lòng thử lại sau!",
      };
    }
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(12).toString("hex");

  let mailRes;
  try {
    mailRes = await sendOtpEmail(conn, {
      toEmail: normEmail,
      otpCode,
      purpose: "register",
      account: normAccount,
    });
  } catch (err) {
    return {
      ok: false,
      state: -1110015,
      status: 500,
      error: String(err?.message || "Không thể gửi email OTP lúc này, vui lòng thử lại sau!"),
    };
  }

  const sameHour = prev && nowMs - Number(prev.hourWindowStart || 0) < 3600_000;
  const rec = {
    hash: hashOtpCode(salt, otpCode),
    salt,
    email: normEmail,
    expiresAt: nowMs + OTP_TTL_MS,
    lastSentAt: nowMs,
    attempts: 0,
    used: false,
    hourWindowStart: sameHour ? prev.hourWindowStart : nowMs,
    hourCount: sameHour ? Number(prev.hourCount || 0) + 1 : 1,
  };
  saveRegisterOtpRecord(conn, normEmail, rec);
  if (conn) conn.commit();

  return {
    ok: true,
    state: 1,
    status: 200,
    mutated: true,
    provider: mailRes.provider,
    expiresInSec: 300,
    cooldownSec: 60,
    message: "Đã gửi mã OTP 6 số về email! Vui lòng kiểm tra Hộp thư đến (hoặc Spam).",
  };
}

export function verifyAndConsumeRegisterOtp(conn, { email, otp }) {
  const normEmail = normalizeEmail(email);
  const otpInput = String(otp || "").replace(/\D+/g, "").trim();

  if (!isValidEmail(normEmail)) {
    return { ok: false, state: -1110008, status: 400, error: "Địa chỉ Email không hợp lệ!" };
  }
  if (otpInput.length !== 6) {
    return { ok: false, state: -1110010, status: 400, error: "Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số đã gửi về Email!" };
  }

  const entry = loadRegisterOtpRecord(conn, normEmail);
  const nowMs = Date.now();
  if (!entry || entry.used || !entry.hash || nowMs > Number(entry.expiresAt || 0)) {
    if (entry && !entry.used) saveRegisterOtpRecord(conn, normEmail, null);
    return {
      ok: false,
      state: -1110010,
      status: 400,
      error: "Mã OTP không tồn tại hoặc đã hết hạn (5 phút). Vui lòng bấm Gửi OTP để nhận mã mới!",
    };
  }
  if (Number(entry.attempts || 0) >= OTP_MAX_ATTEMPTS) {
    saveRegisterOtpRecord(conn, normEmail, null);
    return {
      ok: false,
      state: -1110011,
      status: 400,
      error: "Bạn đã nhập sai mã OTP quá 5 lần. Vui lòng bấm Gửi OTP để nhận mã mới!",
    };
  }

  const expectedBuf = Buffer.from(entry.hash, "hex");
  const actualBuf = Buffer.from(hashOtpCode(entry.salt, otpInput), "hex");
  const matched = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  if (!matched) {
    entry.attempts = Number(entry.attempts || 0) + 1;
    const left = Math.max(0, OTP_MAX_ATTEMPTS - entry.attempts);
    saveRegisterOtpRecord(conn, normEmail, left > 0 ? entry : null);
    if (conn) conn.commit();
    return {
      ok: false,
      state: -1110012,
      status: 400,
      mutated: true,
      error: left > 0 ? `Mã OTP không đúng! (Còn ${left} lần thử)` : "Mã OTP không đúng! Vui lòng yêu cầu mã mới.",
    };
  }

  // Consume OTP so it cannot be reused
  saveRegisterOtpRecord(conn, normEmail, null);
  if (conn) conn.commit();
  return { ok: true, email: normEmail };
}

export function _setRegisterOtpForTestOnly(conn, email, otpCode) {
  const normEmail = normalizeEmail(email);
  const salt = crypto.randomBytes(12).toString("hex");
  const nowMs = Date.now();
  saveRegisterOtpRecord(conn, normEmail, {
    hash: hashOtpCode(salt, otpCode),
    salt,
    email: normEmail,
    expiresAt: nowMs + OTP_TTL_MS,
    lastSentAt: nowMs - OTP_COOLDOWN_MS - 1000,
    attempts: 0,
    used: false,
    hourWindowStart: nowMs,
    hourCount: 1,
  });
}
