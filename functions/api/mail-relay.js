/**
 * Cloudflare Pages Function — Authenticated Email OTP Relay (/api/mail-relay)
 * Reuses BREVO_API_KEY / BREVO_SENDER_EMAIL / RESEND_API_KEY configured directly
 * in Cloudflare Pages Environment Variables so Render backends can send OTP emails
 * without re-entering API keys!
 */

function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function pickEnv(env, names) {
  for (const n of names) {
    const v = String(env?.[n] ?? "").trim();
    if (v) return v;
  }
  return "";
}

function extractEmail(raw) {
  const s = String(raw || "").trim();
  const m = /<([^>\s]+@[^>\s]+)>/.exec(s);
  return (m ? m[1] : s).trim().toLowerCase();
}

async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function safeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verifyRequest(request, env, bodyStr) {
  const secret = pickEnv(env, ["MAIL_RELAY_SECRET", "ADMIN_SECRET", "ADMIN_KEY", "TURSO_AUTH_TOKEN"]);
  if (!secret) return { ok: false, status: 503, error: "Cloudflare Pages chưa đặt biến MAIL_RELAY_SECRET / ADMIN_SECRET / ADMIN_KEY." };
  const ts = String(request.headers.get("X-Inu-Relay-Ts") || "").trim();
  const sig = String(request.headers.get("X-Inu-Relay-Sig") || "").trim().toLowerCase();
  const tsNum = parseInt(ts, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!ts || !sig || !Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > 300) {
    return { ok: false, status: 401, error: "Chữ ký relay không hợp lệ hoặc đã hết hạn." };
  }
  const expected = await hmacHex(secret, `${ts}.${bodyStr}`);
  if (!safeEqual(expected, sig)) {
    return { ok: false, status: 403, error: "Sai chữ ký xác thực Mail Relay." };
  }
  return { ok: true };
}

export async function onRequestPost(context) {
  const { request, env } = context;
  const bodyStr = await request.text();
  const auth = await verifyRequest(request, env, bodyStr);
  if (!auth.ok) return jsonRes({ ok: false, error: auth.error }, auth.status);

  let payload = {};
  try {
    payload = bodyStr ? JSON.parse(bodyStr) : {};
  } catch {
    return jsonRes({ ok: false, error: "JSON không hợp lệ" }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonRes({ ok: false, error: "JSON payload phải là object" }, 400);
  }

  const toEmail = String(payload.toEmail || "").trim().toLowerCase();
  const subject = String(payload.subject || "").trim();
  const html = String(payload.html || "").trim();
  if (!toEmail || !subject || !html) {
    return jsonRes({ ok: false, error: "Thiếu toEmail, subject hoặc html." }, 400);
  }

  const brevoKey = pickEnv(env, ["BREVO_API_KEY", "SENDINBLUE_API_KEY", "BREVO_KEY"]);
  const resendKey = pickEnv(env, ["RESEND_API_KEY", "RESEND_KEY"]);
  const senderName =
    String(payload.senderName || "").trim() ||
    pickEnv(env, ["BREVO_FROM_NAME", "BREVO_SENDER_NAME", "MAIL_FROM_NAME", "SENDER_NAME"]) ||
    "InuYasha — Khuyển Dạ Xoa";
  const senderEmail =
    extractEmail(payload.senderEmail) ||
    extractEmail(pickEnv(env, ["BREVO_FROM_EMAIL", "BREVO_SENDER_EMAIL", "MAIL_FROM_EMAIL", "SENDER_EMAIL", "EMAIL_FROM", "MAIL_FROM"]));

  const errors = [];
  const fetchWithTimeout = async (url, init, timeoutMs = 10000) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  if (brevoKey && senderEmail) {
    try {
      const r = await fetchWithTimeout("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "api-key": brevoKey,
        },
        body: JSON.stringify({
          sender: { name: senderName, email: senderEmail },
          to: [{ email: toEmail }],
          subject,
          htmlContent: html,
        }),
      });
      if (r.ok) {
        return jsonRes({ ok: true, provider: "brevo" }, 200);
      }
      const errText = await r.text().catch(() => "");
      errors.push(`Brevo HTTP ${r.status}: ${errText.slice(0, 140)}`);
    } catch (e) {
      errors.push(`Brevo network: ${String(e?.message || e).slice(0, 140)}`);
    }
  }

  if (resendKey && senderEmail) {
    try {
      const r = await fetchWithTimeout("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${senderName} <${senderEmail}>`,
          to: [toEmail],
          subject,
          html,
        }),
      });
      if (r.ok) {
        return jsonRes({ ok: true, provider: "resend" }, 200);
      }
      const errText = await r.text().catch(() => "");
      errors.push(`Resend HTTP ${r.status}: ${errText.slice(0, 140)}`);
    } catch (e) {
      errors.push(`Resend network: ${String(e?.message || e).slice(0, 140)}`);
    }
  }

  if (errors.length > 0) {
    return jsonRes({ ok: false, error: `Cloudflare Mail Relay lỗi: ${errors.join(" | ")}` }, 502);
  }

  return jsonRes(
    {
      ok: false,
      error: "Cloudflare Pages chưa có biến BREVO_API_KEY / RESEND_API_KEY và BREVO_FROM_EMAIL (hoặc BREVO_SENDER_EMAIL).",
    },
    503
  );
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const auth = await verifyRequest(request, env, "status");
  if (!auth.ok) return jsonRes({ ok: false, error: auth.error }, auth.status);

  const brevoKey = pickEnv(env, ["BREVO_API_KEY", "SENDINBLUE_API_KEY", "BREVO_KEY"]);
  const resendKey = pickEnv(env, ["RESEND_API_KEY", "RESEND_KEY"]);
  const senderName = pickEnv(env, ["BREVO_FROM_NAME", "BREVO_SENDER_NAME", "MAIL_FROM_NAME", "SENDER_NAME"]);
  const senderEmail = extractEmail(
    pickEnv(env, ["BREVO_FROM_EMAIL", "BREVO_SENDER_EMAIL", "MAIL_FROM_EMAIL", "SENDER_EMAIL", "EMAIL_FROM", "MAIL_FROM"])
  );
  const providers = [];
  if (brevoKey && senderEmail) providers.push("brevo");
  if (resendKey && senderEmail) providers.push("resend");

  return jsonRes(
    {
      ok: true,
      ready: providers.length > 0,
      providers,
      brevoConfigured: Boolean(brevoKey),
      resendConfigured: Boolean(resendKey),
      senderEmail,
      senderName,
    },
    200
  );
}
