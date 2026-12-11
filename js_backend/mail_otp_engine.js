/**
 * InuYasha Unified Email & Registration OTP Engine (Zero external npm packages)
 * Compatible with BOTH Node.js (Render) AND Cloudflare Workers (`nodejs_compat`).
 *
 * Supports 4 delivery paths:
 *   1. Brevo API (`https://api.brevo.com/v3/smtp/email`)
 *   2. Resend API (`https://api.resend.com/emails`)
 *   3. Gmail SMTP App Password via lazy `node:tls` (Node.js / Render)
 *   4. Cloudflare Pages / Worker Env Relay (`functions/api/mail-relay.js`) — lets Render
 *      reuse `BREVO_API_KEY` / `RESEND_API_KEY` already stored in Cloudflare Env!
 *
 * Config priority: Admin DB (`mail_otp_config`) -> Local Env vars (Render / Cloudflare) -> Cloudflare Relay.
 */

import crypto from "node:crypto";
import { getEnvVar, nowTs } from "./runtime_env.js";
import * as mp from "./multiplayer_store.js";

const MAIL_CONFIG_KEY = "mail_otp_config";
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_COOLDOWN_MS = 60 * 1000; // 60 seconds
const OTP_MAX_PER_HOUR = 6;
const OTP_MAX_ATTEMPTS = 5;

const REGISTER_OTP_STORE = new Map();

function cleanStr(v, maxLen = 200) {
  return String(v ?? "")
    .replace(/[\u0000-\u001F\u007F\u00A0\u200B\uFEFF]/g, "")
    .trim()
    .slice(0, maxLen);
}

function firstEnv(names, fallback = "") {
  for (const n of names) {
    const v = cleanStr(getEnvVar(n, ""), 240);
    if (v) return v;
  }
  return fallback;
}

function extractEmailAddr(raw) {
  const s = cleanStr(raw, 200);
  const angle = /<([^>\s]+@[^>\s]+)>/.exec(s);
  return (angle ? angle[1] : s).trim().toLowerCase();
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
  return s ? "****" : "";
}

function signRelayPayload(secret, ts, bodyStr) {
  return crypto.createHmac("sha256", String(secret)).update(`${ts}.${bodyStr}`).digest("hex");
}

function defaultMailConfig() {
  return {
    provider: "auto", // auto | brevo | resend | gmail | cloudflare
    senderName: "InuYasha — Khuyển Dạ Xoa",
    senderEmail: "",
    brevoApiKey: "",
    resendApiKey: "",
    gmailUser: "",
    gmailAppPassword: "",
    cloudflareRelayUrl: "",
    cloudflareRelaySecret: "",
    cfApiToken: "",
    cfAccountId: "",
    cfPagesProject: "",
    autoSyncCloudflare: true,
    lastCfSyncAt: 0,
    lastCfSyncStatus: "",
    requireRegisterOtp: true,
    updatedAt: 0,
  };
}

function inferPagesProjectFromUrl(urlStr) {
  try {
    const m = /^https?:\/\/([a-z0-9-]+)\.pages\.dev/i.exec(String(urlStr || "").trim());
    if (m && m[1]) return m[1].toLowerCase();
  } catch {}
  return "";
}

function isHttpsRelayUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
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
  const provider = ["auto", "brevo", "resend", "gmail", "cloudflare"].includes(providerRaw) ? providerRaw : "auto";

  const envBrevo = firstEnv(["BREVO_API_KEY", "SENDINBLUE_API_KEY", "BREVO_KEY"]);
  const envResend = firstEnv(["RESEND_API_KEY", "RESEND_KEY"]);
  const envSenderEmail = extractEmailAddr(
    firstEnv(["BREVO_FROM_EMAIL", "BREVO_SENDER_EMAIL", "MAIL_FROM_EMAIL", "SENDER_EMAIL", "EMAIL_FROM", "MAIL_FROM"])
  );
  const envSenderName = firstEnv(["BREVO_FROM_NAME", "BREVO_SENDER_NAME", "MAIL_FROM_NAME", "SENDER_NAME"]);
  const envGmailUser = normalizeEmail(firstEnv(["GMAIL_USER", "SMTP_USER"]));
  const envGmailPass = firstEnv(["GMAIL_APP_PASSWORD", "SMTP_PASS", "SMTP_PASSWORD"]).replace(/\s+/g, "");
  const envRelayUrl = firstEnv(["CLOUDFLARE_MAIL_RELAY_URL", "MAIL_RELAY_URL"]);
  const envRelaySecret = firstEnv(["MAIL_RELAY_SECRET", "ADMIN_SECRET", "ADMIN_KEY"]);
  const envCfApiToken = firstEnv(["CF_API_TOKEN", "CLOUDFLARE_API_TOKEN"]);
  const envCfAccountId = firstEnv(["CF_ACCOUNT_ID", "CLOUDFLARE_ACCOUNT_ID"]);
  const envCfProject = firstEnv(["CF_PAGES_PROJECT", "CLOUDFLARE_PAGES_PROJECT"]);

  const dbBrevo = cleanStr(saved.brevoApiKey, 200);
  const dbResend = cleanStr(saved.resendApiKey, 200);
  const dbGmailUser = normalizeEmail(saved.gmailUser);
  const dbGmailPass = cleanStr(saved.gmailAppPassword, 64).replace(/\s+/g, "");
  const dbRelayUrl = cleanStr(saved.cloudflareRelayUrl, 240);
  const dbRelaySecret = cleanStr(saved.cloudflareRelaySecret, 200);
  const dbCfApiToken = cleanStr(saved.cfApiToken, 240);
  const dbCfAccountId = cleanStr(saved.cfAccountId, 80);
  const dbCfProject = cleanStr(saved.cfPagesProject, 80);

  const effectiveRelayUrl = dbRelayUrl || envRelayUrl || "https://inuyasha-game.pages.dev/api/mail-relay";
  const effectiveCfProject = dbCfProject || envCfProject || inferPagesProjectFromUrl(effectiveRelayUrl) || "inuyasha-game";

  return {
    provider,
    senderName: cleanStr(saved.senderName || envSenderName || base.senderName, 80) || base.senderName,
    senderEmail: normalizeEmail(saved.senderEmail || envSenderEmail),
    brevoApiKey: dbBrevo || envBrevo,
    resendApiKey: dbResend || envResend,
    gmailUser: dbGmailUser || envGmailUser,
    gmailAppPassword: dbGmailPass || envGmailPass,
    cloudflareRelayUrl: effectiveRelayUrl,
    cloudflareRelaySecret: dbRelaySecret || envRelaySecret,
    cfApiToken: dbCfApiToken || envCfApiToken,
    cfAccountId: dbCfAccountId || envCfAccountId,
    cfPagesProject: effectiveCfProject,
    autoSyncCloudflare: saved.autoSyncCloudflare !== undefined ? Boolean(saved.autoSyncCloudflare) : true,
    lastCfSyncAt: mp.safeInt(saved.lastCfSyncAt, 0),
    lastCfSyncStatus: cleanStr(saved.lastCfSyncStatus, 240),
    requireRegisterOtp: saved.requireRegisterOtp !== undefined ? Boolean(saved.requireRegisterOtp) : true,
    updatedAt: mp.safeInt(saved.updatedAt, 0),
    _sources: {
      brevo: dbBrevo ? "admin" : envBrevo ? "env" : "",
      resend: dbResend ? "admin" : envResend ? "env" : "",
      gmail: dbGmailPass ? "admin" : envGmailPass ? "env" : "",
      relay: dbRelayUrl ? "admin" : envRelayUrl ? "env" : "auto",
      cfApi: dbCfApiToken ? "admin" : envCfApiToken ? "env" : "",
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
    cloudflareRelayUrl: cfg.cloudflareRelayUrl,
    cloudflareRelayConfigured: Boolean(isHttpsRelayUrl(cfg.cloudflareRelayUrl) && cfg.cloudflareRelaySecret),
    cloudflareRelaySecretMasked: maskSecret(cfg.cloudflareRelaySecret),
    cfApiConfigured: Boolean(cfg.cfApiToken),
    cfApiTokenMasked: maskSecret(cfg.cfApiToken),
    cfAccountId: cfg.cfAccountId,
    cfPagesProject: cfg.cfPagesProject,
    autoSyncCloudflare: cfg.autoSyncCloudflare,
    lastCfSyncAt: cfg.lastCfSyncAt,
    lastCfSyncStatus: cfg.lastCfSyncStatus,
    requireRegisterOtp: cfg.requireRegisterOtp,
    brevoConfigured: Boolean(cfg.brevoApiKey),
    brevoApiKeyMasked: maskSecret(cfg.brevoApiKey),
    resendConfigured: Boolean(cfg.resendApiKey),
    resendApiKeyMasked: maskSecret(cfg.resendApiKey),
    gmailConfigured: Boolean(cfg.gmailUser && cfg.gmailAppPassword),
    gmailAppPasswordMasked: maskSecret(cfg.gmailAppPassword),
    sources: cfg._sources,
    readyProviders,
    ready: cfg.provider === "auto" ? readyProviders.length > 0 : readyProviders.includes(cfg.provider),
    updatedAt: cfg.updatedAt,
  };
}

let _cfProbeCache = { key: "", ts: 0, data: null };

export function clearCloudflareProbeCache() {
  _cfProbeCache = { key: "", ts: 0, data: null };
}

export async function probeCloudflareMailRelay(cfg, { forceFresh = false } = {}) {
  const relayUrl = cleanStr(cfg?.cloudflareRelayUrl, 240);
  const relaySecret = cleanStr(cfg?.cloudflareRelaySecret, 200);
  if (!isHttpsRelayUrl(relayUrl) || !relaySecret) {
    return { ok: false, ready: false, error: "Chưa có URL hoặc Relay Secret." };
  }
  const cacheKey = signRelayPayload(relaySecret, "probe-cache", relayUrl);
  if (!forceFresh && _cfProbeCache.key === cacheKey && Date.now() - _cfProbeCache.ts < 25_000 && _cfProbeCache.data) {
    return _cfProbeCache.data;
  }

  const candidates = [relayUrl];
  if (relayUrl.includes("inuyasha-game.pages.dev")) {
    candidates.push("https://inuyasha.pages.dev/api/mail-relay");
  }
  let lastErr = "";
  for (const url of candidates) {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signRelayPayload(relaySecret, ts, "status");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
      const r = await fetch(url, {
        method: "GET",
        redirect: "error",
        headers: { "X-Inu-Relay-Ts": ts, "X-Inu-Relay-Sig": sig },
        signal: ctrl.signal,
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) {
        const resObj = { ok: true, url, ...j };
        _cfProbeCache = { key: cacheKey, ts: Date.now(), data: resObj };
        return resObj;
      }
      lastErr = j.error || `HTTP ${r.status}`;
    } catch (e) {
      lastErr = e?.message || String(e);
    } finally {
      clearTimeout(timer);
    }
  }
  const failObj = { ok: false, ready: false, error: lastErr || "Không kết nối được Cloudflare Relay" };
  _cfProbeCache = { key: cacheKey, ts: Date.now(), data: failObj };
  return failObj;
}

async function cfApiFetchJson(token, apiPath, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), options.timeoutMs || 12000);
  try {
    const resp = await fetch(`https://api.cloudflare.com/client/v4${apiPath}`, {
      method: options.method || "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: ctrl.signal,
    });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok || j.success === false) {
      const msg = (j.errors || []).map((e) => e?.message).filter(Boolean).join("; ") || `Cloudflare API HTTP ${resp.status}`;
      const err = new Error(msg);
      err.status = resp.status;
      throw err;
    }
    return j.result;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveCloudflareAccountId(token, hintAccountId = "") {
  const cleanHint = cleanStr(hintAccountId, 80);
  if (cleanHint) {
    if (!/^[a-f0-9]{32}$/i.test(cleanHint)) throw new Error("Cloudflare Account ID không hợp lệ.");
    return cleanHint;
  }
  const accounts = await cfApiFetchJson(token, "/accounts?per_page=10", { timeoutMs: 8000 });
  const accountId = Array.isArray(accounts) ? String(accounts[0]?.id || "").trim() : "";
  if (/^[a-f0-9]{32}$/i.test(accountId)) {
    return accountId;
  }
  throw new Error("Không tìm thấy Cloudflare Account ID từ API Token. Hãy nhập thủ công Account ID!");
}

export async function inspectCloudflarePagesEnvViaApi(cfg) {
  const token = cleanStr(cfg?.cfApiToken, 240);
  const project = cleanStr(cfg?.cfPagesProject, 80) || "inuyasha-game";
  if (!token) return null;
  try {
    const accountId = await resolveCloudflareAccountId(token, cfg?.cfAccountId);
    const proj = await cfApiFetchJson(token, `/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}`, { timeoutMs: 8000 });
    const envVars = proj?.deployment_configs?.production?.env_vars || {};
    const names = Object.keys(envVars);
    const getPlain = (keys) => {
      for (const k of keys) {
        if (envVars[k] && envVars[k].type === "plain_text" && envVars[k].value) {
          return cleanStr(envVars[k].value, 200);
        }
      }
      return "";
    };
    const hasAny = (keys) => keys.some((k) => Boolean(envVars[k]));
    return {
      ok: true,
      accountId,
      project,
      envVarNames: names,
      brevoConfigured: hasAny(["BREVO_API_KEY", "SENDINBLUE_API_KEY", "BREVO_KEY"]),
      resendConfigured: hasAny(["RESEND_API_KEY", "RESEND_KEY"]),
      relaySecretConfigured: hasAny(["MAIL_RELAY_SECRET", "ADMIN_SECRET", "ADMIN_KEY"]),
      senderEmail: extractEmailAddr(getPlain(["BREVO_FROM_EMAIL", "BREVO_SENDER_EMAIL", "MAIL_FROM_EMAIL", "SENDER_EMAIL", "EMAIL_FROM", "MAIL_FROM"])),
      senderName: getPlain(["BREVO_FROM_NAME", "BREVO_SENDER_NAME", "MAIL_FROM_NAME", "SENDER_NAME"]),
    };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}

export async function syncMailConfigToCloudflarePages(conn, { triggerRedeploy = true } = {}) {
  const cfg = getMailOtpConfig(conn);
  const token = cleanStr(cfg.cfApiToken, 240);
  const project = cleanStr(cfg.cfPagesProject, 80) || "inuyasha-game";
  if (!token) {
    return { ok: false, skipped: true, error: "Chưa nhập Cloudflare API Token (quyền Cloudflare Pages: Edit)." };
  }

  let accountId = "";
  try {
    accountId = await resolveCloudflareAccountId(token, cfg.cfAccountId);
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }

  const envPatch = {};
  const syncedVars = [];
  const putSecret = (name, val) => {
    const v = cleanStr(val, 240);
    if (!v) return;
    envPatch[name] = { type: "secret_text", value: v };
    syncedVars.push(name);
  };
  const putPlain = (name, val) => {
    const v = cleanStr(val, 240);
    if (!v) return;
    envPatch[name] = { type: "plain_text", value: v };
    syncedVars.push(name);
  };

  putSecret("BREVO_API_KEY", cfg.brevoApiKey);
  putSecret("RESEND_API_KEY", cfg.resendApiKey);
  putPlain("BREVO_FROM_EMAIL", cfg.senderEmail);
  putPlain("BREVO_SENDER_EMAIL", cfg.senderEmail);
  putSecret("MAIL_RELAY_SECRET", cfg.cloudflareRelaySecret);
  if (syncedVars.length > 0 || cfg.senderName !== defaultMailConfig().senderName) {
    putPlain("BREVO_FROM_NAME", cfg.senderName);
  }

  if (syncedVars.length === 0) {
    return { ok: false, error: "Không có biến cấu hình nào (Brevo/Resend/Sender/Relay Secret) để đẩy lên Cloudflare Pages." };
  }

  try {
    await cfApiFetchJson(token, `/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}`, {
      method: "PATCH",
      body: {
        deployment_configs: {
          production: {
            env_vars: envPatch,
          },
        },
      },
      timeoutMs: 12000,
    });
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }

  let redeployed = false;
  let deploymentId = "";
  let redeployNote = "";
  if (triggerRedeploy) {
    try {
      const deps = await cfApiFetchJson(
        token,
        `/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}/deployments?env=production&per_page=1`,
        { timeoutMs: 8000 }
      );
      const latestId = Array.isArray(deps) && deps[0]?.id ? String(deps[0].id) : "";
      if (latestId) {
        const retried = await cfApiFetchJson(
          token,
          `/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}/deployments/${encodeURIComponent(latestId)}/retry`,
          { method: "POST", body: {}, timeoutMs: 10000 }
        );
        redeployed = true;
        deploymentId = String(retried?.id || latestId);
        redeployNote = "Đã kích hoạt redeploy Production (~20s có hiệu lực)";
      } else {
        redeployNote = "Đã lưu biến (chưa có deployment cũ để tự retry)";
      }
    } catch (e) {
      redeployNote = `Đã lưu biến nhưng retry deploy lỗi: ${String(e?.message || e).slice(0, 80)}`;
    }
  }

  clearCloudflareProbeCache();

  const statusText = `OK (${syncedVars.length} biến -> ${project}${redeployed ? ", đang redeploy" : ""})`;
  if (conn) {
    try {
      const prev = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, MAIL_CONFIG_KEY, () => defaultMailConfig()) || defaultMailConfig();
      mp.saveSharedState(conn, mp.GLOBAL_SCOPE, MAIL_CONFIG_KEY, {
        ...prev,
        cfAccountId: accountId,
        lastCfSyncAt: nowTs(),
        lastCfSyncStatus: statusText,
      });
      conn.commit();
    } catch {}
  }

  return {
    ok: true,
    accountId,
    project,
    syncedVars,
    redeployed,
    deploymentId,
    message: `Đã đồng bộ ${syncedVars.length} biến (${syncedVars.join(", ")}) lên Cloudflare Pages [${project}]! ${redeployNote}`.trim(),
  };
}

export async function getAdminMailOtpConfigAsync(conn, { forceFresh = false } = {}) {
  const base = getAdminMailOtpConfig(conn);
  const cfg = getMailOtpConfig(conn);
  const [cfStatus, cfApiInfo] = await Promise.all([
    probeCloudflareMailRelay(cfg, { forceFresh }),
    cfg.cfApiToken ? inspectCloudflarePagesEnvViaApi(cfg) : Promise.resolve(null),
  ]);
  const readyProviders = [...base.readyProviders];
  const sources = { ...(base.sources || {}) };

  let brevoConfigured = base.brevoConfigured;
  let resendConfigured = base.resendConfigured;
  let senderEmail = base.senderEmail;
  let senderName = base.senderName;
  let cfAccountId = base.cfAccountId;

  if (cfApiInfo && cfApiInfo.ok) {
    if (!cfAccountId && cfApiInfo.accountId) cfAccountId = cfApiInfo.accountId;
    if (!senderEmail && cfApiInfo.senderEmail) senderEmail = cfApiInfo.senderEmail;
    if ((!senderName || senderName === "InuYasha — Khuyển Dạ Xoa") && cfApiInfo.senderName) senderName = cfApiInfo.senderName;
    if (cfApiInfo.brevoConfigured && !brevoConfigured) {
      brevoConfigured = true;
      sources.brevo = "cloudflare";
    }
    if (cfApiInfo.resendConfigured && !resendConfigured) {
      resendConfigured = true;
      sources.resend = "cloudflare";
    }
  }

  if (cfStatus && cfStatus.ok) {
    if (cfStatus.brevoConfigured && !brevoConfigured) {
      brevoConfigured = true;
      sources.brevo = "cloudflare";
    }
    if (cfStatus.resendConfigured && !resendConfigured) {
      resendConfigured = true;
      sources.resend = "cloudflare";
    }
    if (!senderEmail && cfStatus.senderEmail) senderEmail = cfStatus.senderEmail;
    if ((!senderName || senderName === "InuYasha — Khuyển Dạ Xoa") && cfStatus.senderName) senderName = cfStatus.senderName;
    if (cfStatus.ready) {
      for (const p of cfStatus.providers || []) {
        const tag = `cloudflare:${p}`;
        if (!readyProviders.includes(tag)) readyProviders.push(tag);
      }
    }
  }

  return {
    ...base,
    cfAccountId,
    senderEmail,
    senderName,
    brevoConfigured,
    resendConfigured,
    sources,
    cloudflareStatus: cfStatus,
    cloudflareApiStatus: cfApiInfo,
    readyProviders,
    ready: cfg.provider === "cloudflare"
      ? Boolean(cfStatus?.ok && cfStatus.ready)
      : base.ready || (cfg.provider === "auto" && Boolean(cfStatus?.ok && cfStatus.ready)),
  };
}

export function saveMailOtpConfig(conn, body = {}) {
  const prev = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, MAIL_CONFIG_KEY, () => defaultMailConfig()) || defaultMailConfig();
  const providerRaw = cleanStr(body.provider ?? prev.provider, 20).toLowerCase();
  const provider = ["auto", "brevo", "resend", "gmail", "cloudflare"].includes(providerRaw) ? providerRaw : "auto";
  const clearLocal = Boolean(body.clearLocalKeys);

  const next = {
    provider,
    senderName: cleanStr(body.senderName ?? prev.senderName, 80) || "InuYasha — Khuyển Dạ Xoa",
    senderEmail: body.senderEmail !== undefined ? normalizeEmail(body.senderEmail) : normalizeEmail(prev.senderEmail),
    brevoApiKey: clearLocal || body.clearBrevoKey ? "" : (cleanStr(body.brevoApiKey, 200) || cleanStr(prev.brevoApiKey, 200)),
    resendApiKey: clearLocal || body.clearResendKey ? "" : (cleanStr(body.resendApiKey, 200) || cleanStr(prev.resendApiKey, 200)),
    gmailUser: clearLocal ? "" : (body.gmailUser !== undefined ? normalizeEmail(body.gmailUser) : normalizeEmail(prev.gmailUser)),
    gmailAppPassword:
      clearLocal || body.clearGmailPass
        ? ""
        : (cleanStr(body.gmailAppPassword, 64).replace(/\s+/g, "") || cleanStr(prev.gmailAppPassword, 64).replace(/\s+/g, "")),
    cloudflareRelayUrl:
      body.cloudflareRelayUrl !== undefined ? cleanStr(body.cloudflareRelayUrl, 240) : cleanStr(prev.cloudflareRelayUrl, 240),
    cloudflareRelaySecret: body.clearRelaySecret
      ? ""
      : (cleanStr(body.cloudflareRelaySecret, 200) || cleanStr(prev.cloudflareRelaySecret, 200)),
    cfApiToken: body.clearCfApiToken ? "" : (cleanStr(body.cfApiToken, 240) || cleanStr(prev.cfApiToken, 240)),
    cfAccountId: body.cfAccountId !== undefined ? cleanStr(body.cfAccountId, 80) : cleanStr(prev.cfAccountId, 80),
    cfPagesProject:
      body.cfPagesProject !== undefined
        ? cleanStr(body.cfPagesProject, 80)
        : cleanStr(prev.cfPagesProject, 80),
    autoSyncCloudflare:
      body.autoSyncCloudflare !== undefined ? Boolean(body.autoSyncCloudflare) : prev.autoSyncCloudflare !== false,
    lastCfSyncAt: mp.safeInt(prev.lastCfSyncAt, 0),
    lastCfSyncStatus: cleanStr(prev.lastCfSyncStatus, 240),
    requireRegisterOtp: body.requireRegisterOtp !== undefined ? Boolean(body.requireRegisterOtp) : prev.requireRegisterOtp !== false,
    updatedAt: nowTs(),
  };

  if (body.cloudflareRelayUrl !== undefined && next.cloudflareRelayUrl && !isHttpsRelayUrl(next.cloudflareRelayUrl)) {
    throw new Error("Cloudflare Relay URL phải dùng HTTPS và không được chứa thông tin đăng nhập.");
  }
  if (body.cfAccountId !== undefined && next.cfAccountId && !/^[a-f0-9]{32}$/i.test(next.cfAccountId)) {
    throw new Error("Cloudflare Account ID không hợp lệ.");
  }

  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, MAIL_CONFIG_KEY, next);
  conn.commit();
  clearCloudflareProbeCache();
  return getAdminMailOtpConfig(conn);
}

// ---------------------------------------------------------------------------
// Low-level Transport Senders (Brevo / Resend / Lazy Gmail SMTPS / CF Relay)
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

async function sendViaCloudflareRelay({ relayUrl, relaySecret, senderName, senderEmail, toEmail, subject, html }) {
  if (!isHttpsRelayUrl(relayUrl)) {
    throw new Error("Thiếu Cloudflare Relay URL hợp lệ.");
  }
  if (!relaySecret) {
    throw new Error("Thiếu mã bảo mật Relay (ADMIN_SECRET hoặc MAIL_RELAY_SECRET).");
  }
  const ts = String(Math.floor(Date.now() / 1000));
  const bodyStr = JSON.stringify({ toEmail, subject, html, senderName, senderEmail });
  const sig = signRelayPayload(relaySecret, ts, bodyStr);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 14000);
  try {
    const resp = await fetch(relayUrl, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "X-Inu-Relay-Ts": ts,
        "X-Inu-Relay-Sig": sig,
      },
      body: bodyStr,
      signal: ctrl.signal,
    });
    const j = await resp.json().catch(() => ({}));
    if (!resp.ok || j.ok !== true) {
      throw new Error(j.error || `Cloudflare Mail Relay lỗi HTTP ${resp.status}`);
    }
    return { ok: true, provider: `cloudflare:${j.provider || "env"}` };
  } finally {
    clearTimeout(timer);
  }
}

function encodeMimeHeaderUtf8(str) {
  const b64 = Buffer.from(String(str || ""), "utf8").toString("base64");
  return `=?UTF-8?B?${b64}?=`;
}

async function sendViaGmailSmtps({ gmailUser, gmailAppPassword, senderName, toEmail, subject, html }) {
  let tlsMod;
  try {
    tlsMod = await import("node:tls");
  } catch {
    throw new Error("Môi trường hiện tại không hỗ trợ Gmail SMTP trực tiếp (hãy dùng Brevo / Resend).");
  }
  const tlsConnect = tlsMod.connect || tlsMod.default?.connect;
  if (typeof tlsConnect !== "function") {
    throw new Error("Môi trường hiện tại không hỗ trợ node:tls.connect (hãy dùng Brevo / Resend).");
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };

    const socket = tlsConnect(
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

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildOtpHtml({ toEmail, otpCode, purpose, account }) {
  const safeEmail = escapeHtml(toEmail);
  const safeAccount = escapeHtml(account);
  const safeOtp = escapeHtml(otpCode);
  const isRegister = purpose === "register";
  const isTest = purpose === "test";
  const isChangeEmail = purpose === "change_email";
  const isChangeEmailOld = purpose === "change_email_old";
  const isDeleteAccount = purpose === "delete_account";
  const title = isTest
    ? "InuYasha — Kiểm Tra Kết Nối Email OTP"
    : isRegister
    ? "InuYasha — Xác Thực Đăng Ký Tài Khoản"
    : isChangeEmail || isChangeEmailOld
    ? "InuYasha — Xác Thực Đổi Email Tài Khoản"
    : isDeleteAccount
    ? "InuYasha — Xác Thực Xóa Tài Khoản"
    : "InuYasha — Khôi Phục Mật Khẩu";
  const lead = isTest
    ? `Đây là email kiểm tra từ Bảng Quản Trị hệ thống gửi tới <strong>${safeEmail}</strong>.`
    : isRegister
    ? `Bạn vừa yêu cầu tạo tài khoản <strong>${safeAccount || safeEmail}</strong>. Vui lòng nhập mã xác thực OTP bên dưới để hoàn tất đăng ký:`
    : isChangeEmail
    ? `Bạn vừa yêu cầu đổi Email tài khoản <strong>${safeAccount || ""}</strong> sang <strong>${safeEmail}</strong>. Vui lòng nhập mã xác thực OTP bên dưới để hoàn tất:`
    : isChangeEmailOld
    ? `Có người đang yêu cầu đổi Email tài khoản <strong>${safeAccount || safeEmail}</strong>. Nếu bạn không yêu cầu, hãy bỏ qua thư này và đổi mật khẩu ngay.`
    : isDeleteAccount
    ? `Có yêu cầu xóa tài khoản <strong>${safeAccount || safeEmail}</strong>. <strong>Sau khi xác nhận, toàn bộ nhân vật của tài khoản sẽ bị xóa vĩnh viễn và không thể khôi phục.</strong>`
    : `Bạn vừa yêu cầu đặt lại mật khẩu cho tài khoản <strong>${safeAccount || safeEmail}</strong>. Mã xác thực OTP của bạn là:`;

  return `
    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;background:#12090d;color:#f8f1eb;border-radius:14px;border:1px solid #d4941f;">
      <h2 style="margin:0 0 12px;color:#fde68a;text-align:center;">${title}</h2>
      <p style="font-size:14px;line-height:1.6;color:#eadbdd;">Xin chào chiến binh,</p>
      <p style="font-size:14px;line-height:1.6;color:#eadbdd;">${lead}</p>
      <div style="margin:20px 0;padding:16px;text-align:center;background:#241118;border-radius:10px;border:1px dashed #f5c85b;">
        <span style="font-size:34px;font-weight:800;letter-spacing:9px;color:#fde68a;">${safeOtp}</span>
      </div>
      <p style="font-size:13px;color:#c2adb1;">Mã có hiệu lực trong <strong>5 phút</strong> và chỉ sử dụng 1 lần. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.</p>
    </div>`.trim();
}

export async function sendOtpEmail(conn, { toEmail, otpCode, purpose = "register", account = "" }) {
  if (!/^\d{4,8}$/.test(String(otpCode))) {
    throw new Error("Mã OTP không hợp lệ!");
  }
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
      : purpose === "change_email"
      ? `[InuYasha] Mã OTP đổi Email tài khoản: ${otpCode}`
      : purpose === "change_email_old"
      ? `[InuYasha] Mã OTP xác nhận từ Email hiện tại: ${otpCode}`
      : purpose === "delete_account"
      ? `[InuYasha] Mã OTP xóa tài khoản: ${otpCode}`
      : `[InuYasha] Mã OTP đặt lại mật khẩu: ${otpCode}`;
  const html = buildOtpHtml({ toEmail: cleanTo, otpCode, purpose, account });

  const order = [];
  if (cfg.provider === "brevo") order.push("brevo");
  else if (cfg.provider === "resend") order.push("resend");
  else if (cfg.provider === "gmail") order.push("gmail");
  else if (cfg.provider === "cloudflare") order.push("cloudflare");
  else order.push("brevo", "resend", "gmail", "cloudflare");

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
    } else if (p === "cloudflare" && cfg.cloudflareRelayUrl && cfg.cloudflareRelaySecret) {
      // Try configured relay URL (and mirror inuyasha.pages.dev if default)
      const candidates = [cfg.cloudflareRelayUrl];
      if (cfg.cloudflareRelayUrl.includes("inuyasha-game.pages.dev")) {
        candidates.push("https://inuyasha.pages.dev/api/mail-relay");
      }
      for (const rUrl of candidates) {
        try {
          return await sendViaCloudflareRelay({
            relayUrl: rUrl,
            relaySecret: cfg.cloudflareRelaySecret,
            senderName: cfg.senderName,
            senderEmail: cfg.senderEmail,
            toEmail: cleanTo,
            subject,
            html,
          });
        } catch (e) {
          errors.push(e.message);
        }
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(errors[0]);
  }
  throw new Error(
    "Hệ thống chưa cấu hình gửi Email OTP (Brevo / Resend / Gmail / Cloudflare Relay). Vui lòng kiểm tra Admin -> Cấu Hình Hệ Thống!"
  );
}

export async function sendTestOtpEmail(conn, toEmail) {
  const code = String(crypto.randomInt(100000, 1000000));
  const res = await sendOtpEmail(conn, { toEmail, otpCode: code, purpose: "test" });
  return { ok: true, provider: res.provider, testCode: code, toEmail: normalizeEmail(toEmail) };
}

export async function sendRawHtmlDirectFromEnv({ toEmail, subject, html, senderName, senderEmail }) {
  const cfg = getMailOtpConfig(null);
  const useSenderName = cleanStr(senderName || cfg.senderName, 80) || "InuYasha — Khuyển Dạ Xoa";
  const useSenderEmail = normalizeEmail(senderEmail || cfg.senderEmail || cfg.gmailUser);
  if (cfg.brevoApiKey && useSenderEmail) {
    try {
      return await sendViaBrevo({ apiKey: cfg.brevoApiKey, senderName: useSenderName, senderEmail: useSenderEmail, toEmail, subject, html });
    } catch (e) {
      if (!cfg.resendApiKey) throw e;
    }
  }
  if (cfg.resendApiKey && useSenderEmail) {
    return sendViaResend({ apiKey: cfg.resendApiKey, senderName: useSenderName, senderEmail: useSenderEmail, toEmail, subject, html });
  }
  throw new Error("Chưa tìm thấy biến BREVO_API_KEY hoặc RESEND_API_KEY (+ Email người gửi) trong biến môi trường!");
}

export function verifyRelaySignature(secret, ts, bodyStr, sig) {
  const sec = String(secret || "").trim();
  const timestamp = String(ts ?? "");
  const signature = String(sig ?? "");
  if (!sec || !/^[0-9]{1,16}$/.test(timestamp) || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  const tsNum = Number(timestamp);
  if (!Number.isSafeInteger(tsNum) || Math.abs(nowSec - tsNum) > 300) return false;
  const expected = signRelayPayload(sec, timestamp, String(bodyStr || ""));
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
// Registration OTP Issue & Verify (RAM + SQLite/Turso Shared State)
// ---------------------------------------------------------------------------

let nextRegisterOtpSweepAt = 0;

function loadRegisterOtpRecord(conn, normEmail) {
  const nowMs = Date.now();
  if (nowMs >= nextRegisterOtpSweepAt) {
    nextRegisterOtpSweepAt = nowMs + OTP_COOLDOWN_MS;
    for (const [key, record] of REGISTER_OTP_STORE) {
      const retainUntil = Math.max(
        Number(record.expiresAt || 0),
        Number(record.lastSentAt || 0) + OTP_TTL_MS,
        Number(record.hourWindowStart || 0) + 3600_000,
      );
      if (nowMs > retainUntil) REGISTER_OTP_STORE.delete(key);
    }
  }
  const mem = REGISTER_OTP_STORE.get(normEmail);
  if (conn) {
    try {
      const dbRec = mp.loadSharedState(conn, `reg_otp:${emailKeyHash(normEmail)}`, "otp", () => null);
      if (dbRec && (dbRec.hash || dbRec.lastSentAt || dbRec.hourWindowStart)) {
        const dbSent = Number(dbRec.lastSentAt || 0);
        const memSent = Number(mem?.lastSentAt || 0);
        if (!mem || dbSent > memSent) {
          REGISTER_OTP_STORE.set(normEmail, dbRec);
          return dbRec;
        }
      }
    } catch {}
  }
  return mem || null;
}

const REGISTER_OTP_INFLIGHT = new Set();

function saveRegisterOtpRecord(conn, normEmail, record) {
  if (!record) {
    const prev = REGISTER_OTP_STORE.get(normEmail) || null;
    const cleared = {
      used: true,
      hash: "",
      salt: "",
      expiresAt: 0,
      clearedAt: nowTs(),
      lastSentAt: Number(prev?.lastSentAt || 0),
      hourWindowStart: Number(prev?.hourWindowStart || 0),
      hourCount: Number(prev?.hourCount || 0),
    };
    REGISTER_OTP_STORE.set(normEmail, cleared);
    if (conn) {
      try {
        mp.saveSharedState(conn, `reg_otp:${emailKeyHash(normEmail)}`, "otp", cleared);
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
  const normAccount = cleanStr(account || normEmail, 120).toLowerCase();

  if (!isValidEmail(normEmail)) {
    return { ok: false, state: -1110008, status: 400, error: "Vui lòng nhập đúng địa chỉ Email hợp lệ để nhận mã OTP!" };
  }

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
  const at = normEmail.lastIndexOf("@");
  const domain = normEmail.slice(at + 1);
  const mailbox = domain === "gmail.com" || domain === "googlemail.com"
    ? `${normEmail.slice(0, at).split("+")[0].replace(/\./g, "")}@gmail.com`
    : normEmail;
  const rateKey = `@rate:${mailbox}`;
  const prev = loadRegisterOtpRecord(conn, rateKey) || loadRegisterOtpRecord(conn, normEmail);
  if (prev) {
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

  if (REGISTER_OTP_INFLIGHT.has(rateKey)) {
    return {
      ok: false,
      state: -1110013,
      status: 429,
      error: "Mã OTP đang được gửi, vui lòng đợi vài giây!",
    };
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(12).toString("hex");
  const sameHour = prev && nowMs - Number(prev.hourWindowStart || 0) < 3600_000;
  const rateRecord = {
    lastSentAt: nowMs,
    hourWindowStart: sameHour ? prev.hourWindowStart : nowMs,
    hourCount: sameHour ? Math.min(Number(prev.hourCount || 0) + 1, Number.MAX_SAFE_INTEGER) : 1,
  };
  REGISTER_OTP_INFLIGHT.add(rateKey);

  let mailRes;
  try {
    mailRes = await sendOtpEmail(conn, {
      toEmail: normEmail,
      otpCode,
      purpose: "register",
      account: normAccount,
    });
  } catch {
    rateRecord.lastSentAt = Date.now();
    saveRegisterOtpRecord(conn, rateKey, rateRecord);
    if (conn) conn.commit();
    return {
      ok: false,
      state: -1110015,
      status: 500,
      mutated: true,
      error: "Không thể gửi email OTP lúc này, vui lòng thử lại sau!",
    };
  } finally {
    REGISTER_OTP_INFLIGHT.delete(rateKey);
  }

  const sentNowMs = Date.now();
  const rec = {
    hash: hashOtpCode(salt, otpCode),
    salt,
    email: normEmail,
    expiresAt: sentNowMs + OTP_TTL_MS,
    lastSentAt: sentNowMs,
    attempts: 0,
    used: false,
    hourWindowStart: rateRecord.hourWindowStart,
    hourCount: rateRecord.hourCount,
  };
  saveRegisterOtpRecord(conn, rateKey, { ...rateRecord, lastSentAt: sentNowMs });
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
    const mutated = Boolean(entry && !entry.used);
    if (mutated) {
      saveRegisterOtpRecord(conn, normEmail, null);
      if (conn) conn.commit();
    }
    return {
      ok: false,
      state: -1110010,
      status: 400,
      ...(mutated ? { mutated: true } : {}),
      error: "Mã OTP không tồn tại hoặc đã hết hạn (5 phút). Vui lòng bấm Gửi OTP để nhận mã mới!",
    };
  }
  if (Number(entry.attempts || 0) >= OTP_MAX_ATTEMPTS) {
    saveRegisterOtpRecord(conn, normEmail, null);
    if (conn) conn.commit();
    return {
      ok: false,
      state: -1110011,
      status: 400,
      mutated: true,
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

  saveRegisterOtpRecord(conn, normEmail, null);
  if (conn) conn.commit();
  return { ok: true, email: normEmail, mutated: true };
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
