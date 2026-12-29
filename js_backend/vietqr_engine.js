import crypto from "crypto";
import os from "os";
import * as mp from "./multiplayer_store.js";
import { markDoubleUsed, paidTotalVnd, restoreFirstDoubleUsed, syncFirstChargeGifts, trimFirstChargeOrderHistory, usedDoubleProducts, VIP_VND, vipFromVnd, vipProgressVnd } from "./first_charge.js";
import { recordHistory } from "./player_history.js";
import { markAvatarDirty } from "./avatar_sync_queue.js";
import { doublePhaseStart, firstDoubleBonus } from "./event_rewards.js";
import { battlePassPremiumStatus, activateBattlePassPremium } from "./battle_pass.js";

// ============================================================================
// 1. Vietnam Bank Directory (NAPAS 6-digit BINs) & Pricing Presets (Khung A / B)
// ============================================================================

export const VIETNAM_BANKS = [
  { code: "MB", bin: "970422", name: "MB Bank (Quân Đội)" },
  { code: "VCB", bin: "970436", name: "Vietcombank" },
  { code: "TCB", bin: "970407", name: "Techcombank" },
  { code: "BIDV", bin: "970418", name: "BIDV" },
  { code: "ICB", bin: "970415", name: "VietinBank" },
  { code: "ACB", bin: "970416", name: "ACB (Á Châu)" },
  { code: "TPB", bin: "970423", name: "TPBank" },
  { code: "VPB", bin: "970432", name: "VPBank" },
  { code: "VIB", bin: "970441", name: "VIB" },
  { code: "SHB", bin: "970443", name: "SHB" },
  { code: "HDB", bin: "970437", name: "HDBank" },
  { code: "OCB", bin: "970448", name: "OCB" },
  { code: "MSB", bin: "970426", name: "MSB" },
  { code: "STB", bin: "970403", name: "Sacombank" },
  { code: "EIB", bin: "970431", name: "Eximbank" },
  { code: "LPB", bin: "970449", name: "LPBank" },
  { code: "NAB", bin: "970428", name: "Nam A Bank" },
  { code: "KLB", bin: "970452", name: "KienLongBank" },
  { code: "CAKE", bin: "546034", name: "CAKE by VPBank" },
  { code: "TIMO", bin: "963388", name: "Timo by BVBank" },
  { code: "VCCB", bin: "970454", name: "BVBank (Bản Việt)" },
  { code: "SEAB", bin: "970440", name: "SeABank" },
  { code: "ABB", bin: "970425", name: "ABBANK" },
  { code: "BAB", bin: "970409", name: "Bac A Bank" },
];

export const PRICING_REVISION = 2;

export const CHARGE_PRODUCTS_BASE = [
  { ProductId: "com.inuyasha.tier3", ChargePoint: 3, GamePoint: 340, GiveGamePoint: 51, FirstRatio: 2, Label: "Gói 340 Kim Cương", PriceVndA: 10000, PriceVndB: 10000 },
  { ProductId: "com.inuyasha.tier6", ChargePoint: 6, GamePoint: 700, GiveGamePoint: 105, FirstRatio: 2, Label: "Gói 700 Kim Cương", PriceVndA: 20000, PriceVndB: 10000 },
  { ProductId: "com.inuyasha.tier30", ChargePoint: 30, GamePoint: 1800, GiveGamePoint: 270, FirstRatio: 2, Label: "Gói 1.800 Kim Cương", PriceVndA: 50000, PriceVndB: 30000 },
  { ProductId: "com.inuyasha.tier98", ChargePoint: 98, GamePoint: 4000, GiveGamePoint: 600, FirstRatio: 2, Label: "Gói 4.000 Kim Cương", PriceVndA: 100000, PriceVndB: 60000 },
  { ProductId: "com.inuyasha.tier198", ChargePoint: 198, GamePoint: 9000, GiveGamePoint: 1350, FirstRatio: 2, Label: "Gói 9.000 Kim Cương", PriceVndA: 200000, PriceVndB: 120000 },
  { ProductId: "com.inuyasha.tier328", ChargePoint: 328, GamePoint: 25000, GiveGamePoint: 3750, FirstRatio: 2, Label: "Gói 25.000 Kim Cương", PriceVndA: 500000, PriceVndB: 300000 },
  { ProductId: "com.inuyasha.tier648", ChargePoint: 648, GamePoint: 60000, GiveGamePoint: 9000, FirstRatio: 2, Label: "Gói 60.000 Kim Cương", PriceVndA: 1000000, PriceVndB: 500000 },
  { ProductId: "com.inuyasha.tier1296", ChargePoint: 1296, GamePoint: 140000, GiveGamePoint: 21000, FirstRatio: 2, Label: "Gói 140.000 Kim Cương", PriceVndA: 2000000, PriceVndB: 1000000 },
  { ProductId: "com.inuyasha.tier3240", ChargePoint: 3240, GamePoint: 400000, GiveGamePoint: 60000, FirstRatio: 2, Label: "Gói 400.000 Kim Cương", PriceVndA: 5000000, PriceVndB: 2500000 },
];

export const CARD_MODELS_BASE = {
  1: {
    CardId: 1,
    ProductId: "com.inuyasha.monthcard1",
    Price: 30,
    ContinueDays: 30,
    BuyDiamond: 3000,
    DailyDiamond: 500,
    DailyGold: 500000,
    DailyGoodsId: 16050001,
    DailyGoodsNum: 150,
    Label: "Thẻ Tháng Thường (30 ngày)",
    PriceVndA: 50000,
    PriceVndB: 30000,
  },
  2: {
    CardId: 2,
    ProductId: "com.inuyasha.monthcard2",
    Price: 50,
    ContinueDays: 30,
    BuyDiamond: 6000,
    DailyDiamond: 1000,
    DailyGold: 1000000,
    DailyGoodsId: 16050065,
    DailyGoodsNum: 150,
    Label: "Thẻ Tháng Chí Tôn (30 ngày)",
    PriceVndA: 100000,
    PriceVndB: 60000,
  },
};

// Hàng Cao Cấp của Chiến Lệnh. FallbackDiamond: số KC trả thay khi tiền vào mà không mở được (đã mở rồi, hết mùa)
export const BATTLE_PASS_PRODUCT = { ProductId: "com.inuyasha.battlepass", Label: "Chiến Lệnh Cao Cấp", ChargePoint: 50, PriceVnd: 100000, FallbackDiamond: 4600 };

const DEFAULT_PRICES_VND = Object.fromEntries([
  ...CHARGE_PRODUCTS_BASE.map((p) => [p.ProductId, p.PriceVndA]),
  ...Object.values(CARD_MODELS_BASE).map((c) => [c.ProductId, c.PriceVndA]),
  [BATTLE_PASS_PRODUCT.ProductId, BATTLE_PASS_PRODUCT.PriceVnd],
]);

const PRESET_B_PRICES_VND = Object.fromEntries([
  ...CHARGE_PRODUCTS_BASE.map((p) => [p.ProductId, p.PriceVndB]),
  ...Object.values(CARD_MODELS_BASE).map((c) => [c.ProductId, c.PriceVndB]),
  [BATTLE_PASS_PRODUCT.ProductId, BATTLE_PASS_PRODUCT.PriceVnd],
]);

export function getPricePreset(presetName) {
  return String(presetName || "A").toUpperCase() === "B"
    ? { ...PRESET_B_PRICES_VND }
    : { ...DEFAULT_PRICES_VND };
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function safeInt(v, def = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

function findBankInfo(codeOrBin) {
  const needle = String(codeOrBin || "").trim().toUpperCase();
  if (!needle) return VIETNAM_BANKS[0];
  return (
    VIETNAM_BANKS.find((b) => b.code === needle || b.bin === needle) ||
    VIETNAM_BANKS.find((b) => b.name.toUpperCase().includes(needle)) || {
      code: needle,
      bin: /^\d{6}$/.test(needle) ? needle : "970422",
      name: needle,
    }
  );
}

function maskSecret(str) {
  const s = String(str || "").trim();
  if (!s) return "";
  if (s.length <= 6) return "******";
  return `${s.slice(0, 3)}${"*".repeat(Math.min(10, s.length - 6))}${s.slice(-3)}`;
}

function timingSafeStrEq(a, b) {
  const ba = Buffer.from(String(a || ""), "utf8");
  const bb = Buffer.from(String(b || ""), "utf8");
  if (ba.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// ============================================================================
// 2. Payment Configuration (Persisted in Turso/SQLite + ENV Overrides)
// ============================================================================

const CONFIG_FEATURE = "admin_payment_config";
const LEDGER_FEATURE = "admin_charge_orders";
const SEPAY_MONTH_LIMIT = 45;
let sepayMonthCache;

function defaultConfig() {
  return {
    enabled: true,
    provider: "both", // "sepay" | "payos" | "both"
    bankCode: "MB",
    bankBin: "970422",
    bankName: "MB Bank (Quân Đội)",
    accountNo: "",
    accountName: "",
    sepayApiKey: "",
    sepayApiToken: "",
    payosClientId: "",
    payosApiKey: "",
    payosChecksumKey: "",
    orderPrefix: "INU",
    expireMinutes: 15,
    frontendBaseUrl: "https://inuyasha.pages.dev",
    apiBaseUrl: "https://inuyasha-server.onrender.com",
    bonusPercent: 0, // Optional server-wide promo bonus % on top of base diamond
    pricingRevision: PRICING_REVISION,
    pricesVnd: { ...DEFAULT_PRICES_VND },
    updatedAt: 0,
  };
}

export function getPaymentConfig(conn) {
  const saved = conn ? mp.loadSharedState(conn, mp.GLOBAL_SCOPE, CONFIG_FEATURE, () => defaultConfig()) : defaultConfig();
  const savedRev = saved && typeof saved === "object" ? safeInt(saved.pricingRevision, 1) : PRICING_REVISION;
  const base = { ...defaultConfig(), ...(saved && typeof saved === "object" ? saved : {}) };

  // ENV overrides (secrets recommended in Render ENV, but Admin config also works)
  const envProvider = String(process.env.VIETQR_PROVIDER || "").trim().toLowerCase();
  if (envProvider === "sepay" || envProvider === "payos" || envProvider === "both") {
    base.provider = envProvider;
  }
  const envBank = String(process.env.VIETQR_BANK_CODE || "").trim();
  if (envBank) {
    const envBankInfo = findBankInfo(envBank.toUpperCase());
    base.bankCode = envBankInfo.code;
    base.bankBin = envBankInfo.bin;
    base.bankName = envBankInfo.name;
  }
  const envAcc = String(process.env.VIETQR_ACCOUNT_NO || "").trim();
  if (envAcc) base.accountNo = envAcc;
  const envName = String(process.env.VIETQR_ACCOUNT_NAME || "").trim();
  if (envName) base.accountName = envName;

  const bank = findBankInfo(base.bankCode || base.bankBin);
  base.bankCode = bank.code;
  base.bankBin = String(envBank ? bank.bin : (base.bankBin || bank.bin || "970422")).trim();
  base.bankName = bank.name;

  base.sepayApiKey = String(process.env.SEPAY_API_KEY || base.sepayApiKey || "").trim();
  base.sepayApiToken = String(process.env.SEPAY_API_TOKEN || base.sepayApiToken || "").trim();
  base.payosClientId = String(process.env.PAYOS_CLIENT_ID || base.payosClientId || "").trim();
  base.payosApiKey = String(process.env.PAYOS_API_KEY || base.payosApiKey || "").trim();
  base.payosChecksumKey = String(process.env.PAYOS_CHECKSUM_KEY || base.payosChecksumKey || "").trim();

  base.orderPrefix = String(base.orderPrefix || "INU").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "INU";
  base.expireMinutes = Math.max(5, Math.min(60, safeInt(base.expireMinutes, 15)));
  base.bonusPercent = Math.max(0, Math.min(300, safeInt(base.bonusPercent, 0)));

  const mergedPrices = { ...DEFAULT_PRICES_VND };
  if (savedRev >= PRICING_REVISION && base.pricesVnd && typeof base.pricesVnd === "object") {
    for (const [k, v] of Object.entries(base.pricesVnd)) {
      const iv = safeInt(v, 0);
      if (iv >= 1000) mergedPrices[k] = iv;
    }
  }
  base.pricingRevision = PRICING_REVISION;
  base.pricesVnd = mergedPrices;
  return base;
}

export function getAdminPaymentConfig(conn) {
  const cfg = getPaymentConfig(conn);
  const sepayMonthStats = getSepayMonthStats(conn);
  return {
    enabled: Boolean(cfg.enabled),
    provider: cfg.provider,
    sepayMonthCount: sepayMonthStats.count,
    sepayMonthLimit: sepayMonthStats.limit,
    sepayAutoSwitched: isSepayExhausted(conn, cfg),
    bankCode: cfg.bankCode,
    bankBin: cfg.bankBin,
    bankName: cfg.bankName,
    accountNo: cfg.accountNo,
    accountName: cfg.accountName,
    orderPrefix: cfg.orderPrefix,
    expireMinutes: cfg.expireMinutes,
    bonusPercent: cfg.bonusPercent,
    frontendBaseUrl: cfg.frontendBaseUrl,
    apiBaseUrl: cfg.apiBaseUrl,
    pricesVnd: cfg.pricesVnd,
    updatedAt: cfg.updatedAt,
    bankConfigured: Boolean(cfg.accountNo && cfg.bankBin),
    sepayConfigured: Boolean(cfg.sepayApiKey),
    sepayApiKeyMasked: maskSecret(cfg.sepayApiKey),
    sepayTokenConfigured: Boolean(cfg.sepayApiToken),
    sepayApiTokenMasked: maskSecret(cfg.sepayApiToken),
    sepayEnvManaged: Boolean(process.env.SEPAY_API_KEY),
    payosConfigured: Boolean(cfg.payosClientId && cfg.payosApiKey && cfg.payosChecksumKey),
    payosClientIdMasked: maskSecret(cfg.payosClientId),
    payosApiKeyMasked: maskSecret(cfg.payosApiKey),
    payosChecksumKeyMasked: maskSecret(cfg.payosChecksumKey),
    payosEnvManaged: Boolean(process.env.PAYOS_CHECKSUM_KEY),
    sepayWebhookUrl: `${cfg.apiBaseUrl.replace(/\/+$/, "")}/api/pay/sepay-webhook`,
    payosWebhookUrl: `${cfg.apiBaseUrl.replace(/\/+$/, "")}/api/pay/payos-webhook`,
    webTopupUrl: `${cfg.frontendBaseUrl.replace(/\/+$/, "")}/nap.html`,
    banks: VIETNAM_BANKS,
    products: getCatalogWithVnd(cfg),
    presets: {
      A: DEFAULT_PRICES_VND,
      B: PRESET_B_PRICES_VND,
    },
  };
}

export function getPublicPaymentConfig(conn) {
  const cfg = getPaymentConfig(conn);
  return {
    enabled: Boolean(cfg.enabled),
    provider: cfg.provider,
    bankConfigured: Boolean(cfg.accountNo && cfg.bankBin),
    bankCode: cfg.bankCode,
    bankName: cfg.bankName,
    accountNo: cfg.accountNo,
    accountName: cfg.accountName,
    orderPrefix: cfg.orderPrefix,
    expireMinutes: cfg.expireMinutes,
    bonusPercent: cfg.bonusPercent,
    webTopupUrl: `${cfg.frontendBaseUrl.replace(/\/+$/, "")}/nap.html`,
    products: getCatalogWithVnd(cfg),
    vipThresholds: VIP_VND,
  };
}

export function getCatalogWithVnd(cfg) {
  const prices = cfg?.pricesVnd || DEFAULT_PRICES_VND;
  const diamonds = CHARGE_PRODUCTS_BASE.map((p) => ({
    ProductId: p.ProductId,
    Label: p.Label,
    ChargePoint: p.ChargePoint,
    GamePoint: p.GamePoint,
    GiveGamePoint: p.GiveGamePoint,
    FirstRatio: p.FirstRatio,
    IsMonthCard: false,
    CardId: 0,
    PriceVnd: safeInt(prices[p.ProductId], p.PriceVndA),
  }));
  const cards = Object.values(CARD_MODELS_BASE).map((c) => ({
    ProductId: c.ProductId,
    Label: c.Label,
    ChargePoint: c.Price,
    GamePoint: c.BuyDiamond,
    GiveGamePoint: 0,
    DailyDiamond: c.DailyDiamond,
    ContinueDays: c.ContinueDays,
    FirstRatio: 1,
    IsMonthCard: true,
    CardId: c.CardId,
    PriceVnd: safeInt(prices[c.ProductId], c.PriceVndA),
  }));
  return { diamonds, cards, passes: [{ ProductId: BATTLE_PASS_PRODUCT.ProductId, Label: BATTLE_PASS_PRODUCT.Label, ChargePoint: BATTLE_PASS_PRODUCT.ChargePoint, GamePoint: 0, GiveGamePoint: 0, FirstRatio: 1, IsMonthCard: false, IsBattlePass: true, CardId: 0, PriceVnd: safeInt(prices[BATTLE_PASS_PRODUCT.ProductId], BATTLE_PASS_PRODUCT.PriceVnd) }] };
}

export function savePaymentConfig(conn, patch = {}) {
  const prev = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, CONFIG_FEATURE, () => defaultConfig());
  const next = { ...defaultConfig(), ...(prev && typeof prev === "object" ? prev : {}) };

  if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
  if (patch.provider !== undefined) {
    const pv = String(patch.provider || "both").trim().toLowerCase();
    if (pv === "sepay" || pv === "payos" || pv === "both") next.provider = pv;
  }
  if (patch.bankCode !== undefined || patch.bankBin !== undefined) {
    const bank = findBankInfo(patch.bankCode || patch.bankBin);
    next.bankCode = bank.code;
    next.bankBin = String(patch.bankBin || bank.bin).trim();
    next.bankName = bank.name;
  }
  if (patch.accountNo !== undefined) {
    next.accountNo = String(patch.accountNo || "").replace(/\s+/g, "").slice(0, 32);
  }
  if (patch.accountName !== undefined) {
    next.accountName = String(patch.accountName || "").trim().toUpperCase().slice(0, 80);
  }
  if (patch.orderPrefix !== undefined) {
    next.orderPrefix = String(patch.orderPrefix || "INU").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "INU";
  }
  if (patch.expireMinutes !== undefined) {
    next.expireMinutes = Math.max(5, Math.min(60, safeInt(patch.expireMinutes, 15)));
  }
  if (patch.bonusPercent !== undefined) {
    next.bonusPercent = Math.max(0, Math.min(300, safeInt(patch.bonusPercent, 0)));
  }
  if (patch.sepayApiKey !== undefined && String(patch.sepayApiKey).trim() !== "" && !String(patch.sepayApiKey).includes("****")) {
    next.sepayApiKey = String(patch.sepayApiKey).trim();
  }
  if (patch.clearSepayApiKey) next.sepayApiKey = "";
  if (patch.sepayApiToken !== undefined && String(patch.sepayApiToken).trim() !== "" && !String(patch.sepayApiToken).includes("****")) {
    next.sepayApiToken = String(patch.sepayApiToken).trim();
  }
  if (patch.clearSepayApiToken) next.sepayApiToken = "";
  if (patch.payosClientId !== undefined && String(patch.payosClientId).trim() !== "" && !String(patch.payosClientId).includes("****")) {
    next.payosClientId = String(patch.payosClientId).trim();
  }
  if (patch.payosApiKey !== undefined && String(patch.payosApiKey).trim() !== "" && !String(patch.payosApiKey).includes("****")) {
    next.payosApiKey = String(patch.payosApiKey).trim();
  }
  if (patch.payosChecksumKey !== undefined && String(patch.payosChecksumKey).trim() !== "" && !String(patch.payosChecksumKey).includes("****")) {
    next.payosChecksumKey = String(patch.payosChecksumKey).trim();
  }
  if (patch.clearPayosKeys) {
    next.payosClientId = "";
    next.payosApiKey = "";
    next.payosChecksumKey = "";
  }
  if (patch.pricesVnd && typeof patch.pricesVnd === "object") {
    const basePrices = safeInt(prev?.pricingRevision, 1) >= PRICING_REVISION ? (next.pricesVnd || {}) : {};
    const merged = { ...DEFAULT_PRICES_VND, ...basePrices };
    for (const [k, v] of Object.entries(patch.pricesVnd)) {
      const iv = safeInt(v, 0);
      if (iv >= 1000) merged[k] = iv;
    }
    next.pricesVnd = merged;
  } else if (safeInt(prev?.pricingRevision, 1) < PRICING_REVISION) {
    next.pricesVnd = { ...DEFAULT_PRICES_VND };
  }
  next.pricingRevision = PRICING_REVISION;
  next.updatedAt = nowSec();
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, CONFIG_FEATURE, next);
  return getAdminPaymentConfig(conn);
}

// ============================================================================
// 3. VietQR EMVCo NAPAS 247 Payload Builder (CRC-16/CCITT-FALSE)
// ============================================================================

function tlv(id, val) {
  const s = String(val ?? "");
  const len = Buffer.byteLength(s, "utf8");
  return `${id}${String(len).padStart(2, "0")}${s}`;
}

export function crc16CcittFalse(str) {
  const buf = Buffer.from(String(str), "utf8");
  let crc = 0xffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i] << 8;
    for (let j = 0; j < 8; j += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function stripDiacriticsAscii(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, (ch) => (ch === "đ" ? "d" : "D"))
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
}

export function buildVietQRPayload({ bankBin, accountNo, amountVnd, description }) {
  const bin = String(bankBin || "").replace(/\D/g, "");
  const acc = String(accountNo || "").replace(/\s+/g, "");
  if (!bin || !acc) return "";
  const amt = Math.max(0, safeInt(amountVnd, 0));
  const memo = stripDiacriticsAscii(description).slice(0, 50);

  // Tag 38: Merchant Account Information (NAPAS 247 IBFT to Account)
  const beneficiary = tlv("00", bin) + tlv("01", acc);
  const merchantInfo = tlv("00", "A000000727") + tlv("01", beneficiary) + tlv("02", "QRIBFTTA");

  let body = "";
  body += tlv("00", "01"); // Payload Format Indicator
  body += tlv("01", amt > 0 ? "12" : "11"); // 12 = Dynamic QR
  body += tlv("38", merchantInfo);
  body += tlv("53", "704"); // VND currency
  if (amt > 0) body += tlv("54", String(amt));
  body += tlv("58", "VN");
  if (memo) {
    body += tlv("62", tlv("08", memo));
  }
  body += "6304";
  return body + crc16CcittFalse(body);
}

export function buildQrImageUrls({ bankCode, bankBin, accountNo, accountName, amountVnd, description }) {
  const acc = encodeURIComponent(String(accountNo || "").trim());
  const bank = encodeURIComponent(String(bankCode || bankBin || "MB").trim());
  const amt = Math.max(0, safeInt(amountVnd, 0));
  const des = encodeURIComponent(stripDiacriticsAscii(description));
  const name = encodeURIComponent(stripDiacriticsAscii(accountName));
  return {
    vietqrIoUrl: `https://img.vietqr.io/image/${bank}-${acc}-compact2.png?amount=${amt}&addInfo=${des}&accountName=${name}`,
    sepayQrUrl: `https://qr.sepay.vn/img?acc=${acc}&bank=${bank}&amount=${amt}&des=${des}&template=compact`,
  };
}

// ============================================================================
// 4. Pure-JS ISO/IEC 18004 QR Code Matrix Encoder (Byte Mode, EC Level L, V1-10)
//    Zero dependencies — renders identically in Lua cc.DrawNode & Web Canvas!
// ============================================================================

const QR_VERSION_SPEC_L = {
  // version: [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCenters]
  1: [26, 7, 1, 19, 0, 0, []],
  2: [44, 10, 1, 34, 0, 0, [6, 18]],
  3: [70, 15, 1, 55, 0, 0, [6, 22]],
  4: [100, 20, 1, 80, 0, 0, [6, 26]],
  5: [134, 26, 1, 108, 0, 0, [6, 30]],
  6: [172, 18, 2, 68, 0, 0, [6, 34]],
  7: [196, 20, 2, 78, 0, 0, [6, 22, 38]],
  8: [242, 24, 2, 97, 0, 0, [6, 24, 42]],
  9: [292, 30, 2, 116, 0, 0, [6, 26, 46]],
  10: [346, 18, 2, 68, 2, 69, [6, 28, 50]],
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < ecCount - 1; j += 1) res[j] = res[j + 1];
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function qrFormatBits(ecBits, maskPattern) {
  const data = (ecBits << 3) | maskPattern;
  let rem = data;
  for (let i = 0; i < 10; i += 1) {
    rem = (rem << 1) ^ ((rem >> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function qrVersionBits(version) {
  let rem = version;
  for (let i = 0; i < 12; i += 1) {
    rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
  }
  return (version << 12) | rem;
}

function evalQrPenalty(grid, size) {
  let pen = 0;
  // Rule 1: 5+ consecutive same color in rows/cols
  for (let y = 0; y < size; y += 1) {
    let runColor = grid[y][0];
    let runLen = 1;
    for (let x = 1; x < size; x += 1) {
      if (grid[y][x] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) pen += 3 + (runLen - 5);
        runColor = grid[y][x];
        runLen = 1;
      }
    }
    if (runLen >= 5) pen += 3 + (runLen - 5);
  }
  for (let x = 0; x < size; x += 1) {
    let runColor = grid[0][x];
    let runLen = 1;
    for (let y = 1; y < size; y += 1) {
      if (grid[y][x] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) pen += 3 + (runLen - 5);
        runColor = grid[y][x];
        runLen = 1;
      }
    }
    if (runLen >= 5) pen += 3 + (runLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let y = 0; y < size - 1; y += 1) {
    for (let x = 0; x < size - 1; x += 1) {
      const c = grid[y][x];
      if (c === grid[y][x + 1] && c === grid[y + 1][x] && c === grid[y + 1][x + 1]) pen += 3;
    }
  }
  // Rule 4: Balance dark vs light
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (grid[y][x]) dark += 1;
    }
  }
  const pct = (dark * 100) / (size * size);
  pen += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return pen;
}

export function encodeQrMatrix(text) {
  const bytes = Buffer.from(String(text || ""), "utf8");
  if (bytes.length === 0) return null;

  let version = 0;
  for (let v = 1; v <= 10; v += 1) {
    const [, , g1b, g1d, g2b, g2d] = QR_VERSION_SPEC_L[v];
    const dataCap = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + bytes.length * 8 + 4 + 7;
    if (neededBits <= dataCap * 8) {
      version = v;
      break;
    }
  }
  if (!version) return null;

  const [, ecPerBlock, g1b, g1d, g2b, g2d, aligns] = QR_VERSION_SPEC_L[version];
  const dataCap = g1b * g1d + g2b * g2d;
  const countBits = version <= 9 ? 8 : 16;

  // 1. Build bit stream: Byte mode (0100) + length + payload + terminator + padding
  const bits = [];
  const pushBits = (val, n) => {
    for (let i = n - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, countBits);
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);
  const maxBits = dataCap * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    dataCw.push(b);
  }
  let padToggle = 0;
  while (dataCw.length < dataCap) {
    dataCw.push(padToggle === 0 ? 0xec : 0x11);
    padToggle ^= 1;
  }

  // 2. Split into RS blocks & interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < g1b; i += 1) {
    const blk = dataCw.slice(offset, offset + g1d);
    offset += g1d;
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecPerBlock));
  }
  for (let i = 0; i < g2b; i += 1) {
    const blk = dataCw.slice(offset, offset + g2d);
    offset += g2d;
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecPerBlock));
  }

  const finalCw = [];
  const maxDataLen = Math.max(g1d, g2d);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) finalCw.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i += 1) {
    for (const ec of ecBlocks) finalCw.push(ec[i]);
  }

  // 3. Allocate matrix & place function patterns
  const size = version * 4 + 17;
  const base = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    base[y][x] = dark ? 1 : 0;
    isFunc[y][x] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const dark = d !== 2 && d !== 4;
        setFunc(cx + dx, cy + dy, dark);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(i, 6, i % 2 === 0);
    setFunc(6, i, i % 2 === 0);
  }

  // Alignment patterns
  for (let i = 0; i < aligns.length; i += 1) {
    for (let j = 0; j < aligns.length; j += 1) {
      const cx = aligns[i];
      const cy = aligns[j];
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          setFunc(cx + dx, cy + dy, d !== 1);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(size - 1 - i, 8, false);
    if (i < 7) setFunc(8, size - 1 - i, false);
  }
  setFunc(8, size - 8, true); // Dark module

  // Version info (V7+)
  if (version >= 7) {
    const vBits = qrVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // 4. Place data bits zig-zag
  const bitStream = [];
  for (const cw of finalCw) {
    for (let i = 7; i >= 0; i -= 1) bitStream.push((cw >> i) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const y = upward ? size - 1 - step : step;
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        if (!isFunc[y][x]) {
          base[y][x] = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  // 5. Evaluate all 8 masks & pick lowest penalty
  const maskPred = (m, x, y) => {
    switch (m) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
      case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
      case 7: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      default: return false;
    }
  };

  let bestGrid = null;
  let bestPen = Infinity;

  for (let mask = 0; mask < 8; mask += 1) {
    const g = base.map((row) => new Uint8Array(row));
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (!isFunc[y][x] && maskPred(mask, x, y)) {
          g[y][x] ^= 1;
        }
      }
    }
    // Write format info (EC level L = 01)
    const fmt = qrFormatBits(0b01, mask);
    for (let i = 0; i <= 5; i += 1) g[8][i] = (fmt >> (14 - i)) & 1;
    g[8][7] = (fmt >> 8) & 1;
    g[8][8] = (fmt >> 7) & 1;
    g[7][8] = (fmt >> 6) & 1;
    for (let i = 9; i < 15; i += 1) g[14 - i][8] = (fmt >> (14 - i)) & 1;

    for (let i = 0; i < 8; i += 1) g[8][size - 1 - i] = (fmt >> i) & 1;
    for (let i = 8; i < 15; i += 1) g[size - 15 + i][8] = (fmt >> i) & 1;
    g[size - 8][8] = 1;

    const pen = evalQrPenalty(g, size);
    if (pen < bestPen) {
      bestPen = pen;
      bestGrid = g;
    }
  }

  const rows = bestGrid.map((row) => {
    let s = "";
    for (let x = 0; x < size; x += 1) s += row[x] ? "1" : "0";
    return s;
  });

  return { version, size, rows };
}

// ============================================================================
// 5. Signed Web Top-up Auth Token (HMAC-SHA256, 2-hour TTL)
// ============================================================================

let _ephemeralPayTokenSecret = "";

const defaultPayTokenOrigin = crypto.createHash("sha256").update(`local:${os.hostname()}`).digest("hex").slice(0, 12);
let payTokenOrigin = defaultPayTokenOrigin;

export function setPayTokenOrigin(dbUrl) {
  payTokenOrigin = dbUrl
    ? crypto.createHash("sha256").update(dbUrl).digest("hex").slice(0, 12)
    : defaultPayTokenOrigin;
}

function getPayTokenSecret() {
  const configured = String(
    process.env.PAY_TOKEN_SECRET ||
    process.env.ADMIN_TOKEN ||
    process.env.INU_SSO_SECRET ||
    process.env.ADMIN_KEY ||
    process.env.TURSO_AUTH_TOKEN ||
    ""
  ).trim();
  if (configured) return configured;
  if (!_ephemeralPayTokenSecret) {
    _ephemeralPayTokenSecret = crypto.randomBytes(32).toString("hex");
    console.warn("[VietQR] WARNING: Missing PAY_TOKEN_SECRET ENV. Using ephemeral 32-byte secret for this process.");
  }
  return _ephemeralPayTokenSecret;
}

function getPayTokenVerifySecrets() {
  const configured = [
    process.env.PAY_TOKEN_SECRET,
    process.env.ADMIN_TOKEN,
    process.env.INU_SSO_SECRET,
    process.env.ADMIN_KEY,
    process.env.TURSO_AUTH_TOKEN,
  ]
    .map((s) => String(s || "").trim())
    .filter(Boolean);
  if (configured.length > 0) {
    return [...new Set([getPayTokenSecret(), ...configured])];
  }
  return [getPayTokenSecret()];
}

export function signScopedToken(kind, payloadObj, ttlSec = 180) {
  const k = String(kind || "scoped").trim();
  const payload = { ...payloadObj, kind: k, exp: nowSec() + Math.max(30, safeInt(ttlSec, 180)) };
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getPayTokenSecret()).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyScopedToken(kind, token) {
  const k = String(kind || "scoped").trim();
  const raw = String(token || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  let validSig = false;
  for (const secret of getPayTokenVerifySecrets()) {
    const expected = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
    if (timingSafeStrEq(sig, expected)) {
      validSig = true;
      break;
    }
  }
  if (!validSig) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (!parsed || parsed.kind !== k || !Number.isSafeInteger(parsed.exp) || parsed.exp <= nowSec()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function signPayToken(payloadObj) {
  const payload = { ...payloadObj, iss: payTokenOrigin, exp: nowSec() + 7200 };
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getPayTokenSecret()).update(b64).digest("base64url");
  return `${b64}.${sig}`;
}

export function verifyPayToken(token) {
  const raw = String(token || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [b64, sig] = parts;
  let validSig = false;
  for (const secret of getPayTokenVerifySecrets()) {
    const expected = crypto.createHmac("sha256", secret).update(b64).digest("base64url");
    if (timingSafeStrEq(sig, expected)) {
      validSig = true;
      break;
    }
  }
  if (!validSig) return null;
  try {
    const parsed = JSON.parse(Buffer.from(b64, "base64url").toString("utf8"));
    if (!parsed || (parsed.kind && parsed.kind !== "pay") || !Number.isSafeInteger(parsed.exp) || parsed.exp <= nowSec()) return null;
    if (typeof parsed.iss !== "string" || !/^[a-f0-9]{12}$/.test(parsed.iss)) return null;
    if (parsed.iss !== payTokenOrigin) {
      parsed.accountId = `ext:${parsed.iss}:${parsed.accountId}`;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ============================================================================
// 6. PayOS Official Payment Link Helper (Optional when PayOS keys configured)
// ============================================================================

function signPayOSData(dataObj, checksumKey) {
  const keys = Object.keys(dataObj || {}).sort();
  const parts = keys.map((k) => {
    let v = dataObj[k];
    if (v === null || v === undefined || v === "null" || v === "undefined") v = "";
    if (typeof v === "object") v = JSON.stringify(v);
    return `${k}=${v}`;
  });
  return crypto.createHmac("sha256", String(checksumKey || "")).update(parts.join("&")).digest("hex");
}

async function createPayOSLinkIfConfigured(cfg, order) {
  if (!(cfg.provider === "payos" || cfg.provider === "both" || order.SepayBlocked)) return null;
  if (!cfg.payosClientId || !cfg.payosApiKey || !cfg.payosChecksumKey) return null;
  try {
    const returnUrl = `${cfg.frontendBaseUrl.replace(/\/+$/, "")}/nap.html?order=${encodeURIComponent(order.PayCode)}&paid=1`;
    const cancelUrl = `${cfg.frontendBaseUrl.replace(/\/+$/, "")}/nap.html?order=${encodeURIComponent(order.PayCode)}`;
    const description = order.PayCode.slice(0, 25);
    const sigPayload = {
      amount: order.AmountVnd,
      cancelUrl,
      description,
      orderCode: order.PayOSOrderCode,
      returnUrl,
    };
    const signature = signPayOSData(sigPayload, cfg.payosChecksumKey);
    const body = {
      ...sigPayload,
      expiredAt: order.ExpireAt,
      items: [{ name: order.ProductLabel.slice(0, 60), quantity: 1, price: order.AmountVnd }],
      signature,
    };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${process.env.INU_PAYOS_API_BASE || "https://api-merchant.payos.vn"}/v2/payment-requests`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-client-id": cfg.payosClientId,
        "x-api-key": cfg.payosApiKey,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.code === "00" && json?.data) {
      return {
        checkoutUrl: String(json.data.checkoutUrl || ""),
        qrCode: String(json.data.qrCode || ""),
        paymentLinkId: String(json.data.paymentLinkId || ""),
        accountNumber: String(json.data.accountNumber || ""),
        accountName: String(json.data.accountName || ""),
        bin: String(json.data.bin || ""),
      };
    }
    return null;
  } catch (err) {
    console.warn("[VietQR/PayOS] create link warning:", err?.message || err);
    return null;
  }
}

// ============================================================================
// 7. Order Creation, Lookup & Atomic Fulfillment (Shared across Web, Game, Webhooks, Admin)
// ============================================================================

function generatePayCode(prefix = "INU") {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i += 1) suffix += alphabet[bytes[i] % alphabet.length];
  return `${prefix}${suffix}`;
}

function generatePayOSOrderCode(conn) {
  const usedCodes = new Set(loadGlobalLedger(conn).orders.map((o) => safeInt(o?.PayOSOrderCode, 0)));
  let candidate = Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Date.now() * 100 + crypto.randomInt(10, 100)));
  while (usedCodes.has(candidate)) {
    candidate = candidate === Number.MAX_SAFE_INTEGER ? 1 : candidate + 1;
  }
  return candidate;
}

function loadGlobalLedger(conn) {
  const ledger = mp.loadSharedState(conn, mp.GLOBAL_SCOPE, LEDGER_FEATURE, () => ({ orders: [], processedTxIds: {} }));
  if (!Array.isArray(ledger.orders)) ledger.orders = [];
  if (!ledger.processedTxIds || typeof ledger.processedTxIds !== "object") ledger.processedTxIds = {};
  return ledger;
}

export function getSepayMonthStats(conn) {
  const now = nowSec();
  const current = new Date((now + 7 * 3600) * 1000);
  const year = current.getUTCFullYear();
  const monthIndex = current.getUTCMonth();
  const month = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  const stats = { count: 0, limit: SEPAY_MONTH_LIMIT, month };

  try {
    if (sepayMonthCache?.month === month && now < sepayMonthCache.expiresAt) {
      stats.count = sepayMonthCache.count;
      return stats;
    }

    stats.count = loadGlobalLedger(conn).orders.filter((o) => {
      if (!o || o.RevokedAt || String(o.Provider || "").toLowerCase() !== "sepay") return false;
      if (o.Status !== 1 && o.ProductId !== "unmatched") return false;
      const t = safeInt(o.ConfirmedAt) || safeInt(o.CreatedAt);
      const date = new Date((t + 7 * 3600) * 1000);
      return date.getUTCFullYear() === year && date.getUTCMonth() === monthIndex;
    }).length;
    sepayMonthCache = { month, count: stats.count, expiresAt: now + 20 };
  } catch {
    stats.count = 0;
  }

  return stats;
}

function isSepayExhausted(conn, cfg) {
  return cfg.provider !== "payos" &&
    Boolean(cfg.payosClientId && cfg.payosApiKey && cfg.payosChecksumKey) &&
    getSepayMonthStats(conn).count >= SEPAY_MONTH_LIMIT;
}

export function listMonthCardOrders(conn) {
  const ledgers = [loadGlobalLedger(conn)];
  if (LEDGER_FEATURE !== "admin_charge_orders") {
    ledgers.push(mp.loadSharedState(conn, mp.GLOBAL_SCOPE, "admin_charge_orders"));
  }

  const revokedIds = new Set();
  const orders = new Map();
  for (const ledger of ledgers) {
    for (const id of Array.isArray(ledger.deletedOrderIds) ? ledger.deletedOrderIds : []) {
      revokedIds.add(String(id));
    }
    for (const order of Array.isArray(ledger.orders) ? ledger.orders : []) {
      const id = String(order?.OrderId || "");
      if (!id) continue;
      if (order.RevokedAt) revokedIds.add(id);
      if (order.Status === 1 && order.IsMonthCard === true && !orders.has(id)) {
        orders.set(id, order);
      }
    }
  }
  for (const id of revokedIds) orders.delete(id);
  return [...orders.values()];
}

const LATE_PAYMENT_GRACE_SEC = 7 * 86400;

function isPendingWithinGrace(order, now) {
  const expireAt = safeInt(order?.ExpireAt, 0);
  return Boolean(order) && safeInt(order.Status, 0) === 0 && (expireAt === 0 || now <= expireAt + LATE_PAYMENT_GRACE_SEC);
}

function saveGlobalLedger(conn, ledger) {
  const allOrders = Array.isArray(ledger.orders) ? ledger.orders : [];
  let keptOrders = allOrders;
  if (allOrders.length > 600) {
    const now = nowSec();
    const protectedOrders = [];
    const rest = [];
    for (const o of allOrders) {
      const playerId = String(o?.PlayerId || "").trim();
      if (isPendingWithinGrace(o, now) && playerId && playerId !== "unmatched" && String(o.ProductId || "") !== "unmatched") {
        protectedOrders.push(o);
      } else {
        rest.push(o);
      }
    }
    const newestFirst = (a, b) => safeInt(b?.CreatedAt, 0) - safeInt(a?.CreatedAt, 0);
    protectedOrders.sort(newestFirst);
    rest.sort((a, b) =>
      Number(safeInt(b?.Status, -1) === 0) - Number(safeInt(a?.Status, -1) === 0) || newestFirst(a, b)
    );
    const maxRest = Math.max(0, 600 - protectedOrders.length);
    keptOrders = [...protectedOrders.slice(0, 3000), ...rest.slice(0, maxRest)];
  }
  const trimmed = {
    orders: keptOrders,
    processedTxIds: ledger.processedTxIds || {},
    deletedOrderIds: ledger.deletedOrderIds || [],
  };
  // Keep processedTxIds bounded to latest 1500 entries
  const txKeys = Object.keys(trimmed.processedTxIds);
  if (txKeys.length > 1500) {
    const drop = txKeys.length - 1500;
    for (let i = 0; i < drop; i += 1) delete trimmed.processedTxIds[txKeys[i]];
  }
  mp.saveSharedState(conn, mp.GLOBAL_SCOPE, LEDGER_FEATURE, trimmed);
}

export function upsertGlobalOrder(conn, orderEntry) {
  const ledger = loadGlobalLedger(conn);
  const idx = ledger.orders.findIndex(
    (o) =>
      String(o?.OrderId || "") === String(orderEntry.OrderId) ||
      (orderEntry.PayCode && String(o?.PayCode || "") === String(orderEntry.PayCode))
  );
  if (idx >= 0) {
    ledger.orders[idx] = { ...ledger.orders[idx], ...orderEntry };
  } else {
    ledger.orders.unshift(orderEntry);
  }
  saveGlobalLedger(conn, ledger);
}

export function resolveProductSpec(cfg, { productId, cardId, chargePoint }) {
  const prices = cfg?.pricesVnd || DEFAULT_PRICES_VND;
  const pidStr = String(productId || "").trim();
  const cid = safeInt(cardId, 0);

  if (pidStr === BATTLE_PASS_PRODUCT.ProductId) {
    return {
      ProductId: BATTLE_PASS_PRODUCT.ProductId,
      Label: BATTLE_PASS_PRODUCT.Label,
      IsMonthCard: false,
      IsBattlePass: true,
      CardId: 0,
      ChargePoint: BATTLE_PASS_PRODUCT.ChargePoint,
      BaseDiamond: 0,
      GiveGamePoint: 0,
      PriceVnd: safeInt(prices[BATTLE_PASS_PRODUCT.ProductId], BATTLE_PASS_PRODUCT.PriceVnd),
    };
  }

  if (cid === 1 || cid === 2 || pidStr === "com.inuyasha.monthcard1" || pidStr === "com.inuyasha.monthcard2") {
    const resolvedCid = cid === 2 || pidStr === "com.inuyasha.monthcard2" ? 2 : 1;
    const c = CARD_MODELS_BASE[resolvedCid];
    return {
      ProductId: c.ProductId,
      Label: c.Label,
      IsMonthCard: true,
      CardId: c.CardId,
      ChargePoint: c.Price,
      BaseDiamond: c.Price * 10,
      BuyDiamond: c.BuyDiamond,
      GiveGamePoint: 0,
      PriceVnd: safeInt(prices[c.ProductId], c.PriceVndA),
    };
  }

  let prod = CHARGE_PRODUCTS_BASE.find((p) => p.ProductId === pidStr);
  if (!prod && safeInt(chargePoint, 0) > 0) {
    prod = CHARGE_PRODUCTS_BASE.find((p) => p.ChargePoint === safeInt(chargePoint, 0));
  }
  if (!prod && /^\d+$/.test(pidStr)) {
    prod = CHARGE_PRODUCTS_BASE.find((p) => p.ChargePoint === Number(pidStr));
  }
  if (!prod) prod = CHARGE_PRODUCTS_BASE.find((p) => p.ProductId === "com.inuyasha.tier6");

  return {
    ProductId: prod.ProductId,
    Label: prod.Label,
    IsMonthCard: false,
    CardId: 0,
    ChargePoint: prod.ChargePoint,
    BaseDiamond: prod.GamePoint,
    GiveGamePoint: prod.GiveGamePoint,
    PriceVnd: safeInt(prices[prod.ProductId], prod.PriceVndA),
  };
}

export function createVietQROrderSync(conn, { playerId, productId, cardId, chargePoint, source = "ingame" }) {
  const cfg = getPaymentConfig(conn);
  if (!cfg.enabled) {
    throw new Error("Hệ thống nạp VietQR đang tạm bảo trì. Vui lòng thử lại sau!");
  }
  const sepayBlocked = isSepayExhausted(conn, cfg);
  const pid = String(playerId || "").trim();
  if (!pid) throw new Error("Thiếu thông tin nhân vật!");
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) throw new Error("Không tìm thấy nhân vật!");

  const spec = resolveProductSpec(cfg, { productId, cardId, chargePoint });
  const now = nowSec();

  let passSeason = 0;
  if (spec.IsBattlePass) {
    const status = battlePassPremiumStatus(conn, pid, now);
    if (status.season === 0) throw new Error("Chiến Lệnh chưa mở mùa!");
    if (status.premium) throw new Error("Bạn đã mở Chiến Lệnh Cao Cấp mùa này rồi!");
    passSeason = status.season;
  }
  const payCode = generatePayCode(cfg.orderPrefix);
  const orderId = `VQR-${payCode}-${now}`;
  const payosOrderCode = generatePayOSOrderCode(conn);
  const expireAt = now + cfg.expireMinutes * 60;

  const chargeState = mp.loadSharedState(conn, pid, "player_charge_events", () => ({
    Orders: [],
    PendingOrders: {},
    OrderHistory: [],
    FirstUsedProducts: [],
    VipEXP: 0,
    TotalChargePoint: 0,
  }));
  if (!chargeState.PendingOrders || typeof chargeState.PendingOrders !== "object") {
    chargeState.PendingOrders = {};
  }
  restoreFirstDoubleUsed(chargeState);
  const doublePhase = doublePhaseStart(conn, now);
  const usedFirst = usedDoubleProducts(chargeState, doublePhase);
  const isFirstDouble = !spec.IsMonthCard && !spec.IsBattlePass && !usedFirst.has(spec.ProductId);
  const promoBonus = spec.IsBattlePass || cfg.bonusPercent <= 0 ? 0 : Math.floor((spec.BaseDiamond * cfg.bonusPercent) / 100);
  const previewBonus = spec.IsMonthCard
    ? Math.max(0, spec.BuyDiamond - spec.BaseDiamond)
    : (spec.IsBattlePass ? 0 : (isFirstDouble ? firstDoubleBonus(conn, spec.ChargePoint, spec.BaseDiamond, mp.getPlayerServerId(conn, pid)) : spec.GiveGamePoint) + promoBonus);
  const previewTotalDiamond = spec.BaseDiamond + previewBonus;

  const bankBin = cfg.bankBin;
  const bankCode = cfg.bankCode;
  const bankName = cfg.bankName;
  const accountNo = cfg.accountNo;
  const accountName = cfg.accountName;
  let qrPayload = bankBin && accountNo
    ? buildVietQRPayload({
        bankBin,
        accountNo,
        amountVnd: spec.PriceVnd,
        description: payCode,
      })
    : "";

  let imgUrls = accountNo
    ? buildQrImageUrls({
        bankCode,
        bankBin,
        accountNo,
        accountName,
        amountVnd: spec.PriceVnd,
        description: payCode,
      })
    : { vietqrIoUrl: "", sepayQrUrl: "" };

  const fallbackBank = sepayBlocked
    ? {
        AccountNo: accountNo,
        AccountName: accountName,
        BankBin: bankBin,
        BankCode: bankCode,
        BankName: bankName,
        QrPayload: qrPayload,
        QrImageUrl: imgUrls.vietqrIoUrl,
        SepayQrUrl: imgUrls.sepayQrUrl,
      }
    : null;
  if (sepayBlocked) {
    qrPayload = "";
    imgUrls = { vietqrIoUrl: "", sepayQrUrl: "" };
  }
  const qrMatrix = qrPayload ? encodeQrMatrix(qrPayload) : null;

  const webPayUrl = `${cfg.frontendBaseUrl.replace(/\/+$/, "")}/nap.html?order=${encodeURIComponent(payCode)}`;

  const pendingRecord = {
    OrderId: orderId,
    PayCode: payCode,
    PayOSOrderCode: payosOrderCode,
    PlayerId: pid,
    PlayerName: String(pRow.player_name || "Chiến Binh"),
    ServerId: safeInt(pRow.server_id, 1),
    ProductId: spec.ProductId,
    ProductLabel: spec.IsBattlePass ? `${spec.Label} (mùa ${passSeason})` : spec.Label,
    IsMonthCard: spec.IsMonthCard,
    CardId: spec.CardId,
    ChargePoint: spec.ChargePoint,
    AmountVnd: spec.PriceVnd,
    ...(spec.IsBattlePass ? { IsBattlePass: true, BattlePassSeason: passSeason } : {}),
    PaidVnd: 0,
    BaseDiamond: spec.BaseDiamond,
    BonusDiamond: previewBonus,
    TotalDiamond: previewTotalDiamond,
    PromoBonus: spec.IsMonthCard ? 0 : promoBonus,
    IsFirstDouble: isFirstDouble,
    ...(isFirstDouble && doublePhase > 0 ? { DoublePhase: doublePhase } : {}),
    Provider: sepayBlocked ? "payos" : cfg.provider,
    Source: source,
    Status: 0,
    CreatedAt: now,
    ExpireAt: expireAt,
    BankCode: bankCode,
    BankBin: bankBin,
    BankName: bankName,
    AccountNo: sepayBlocked ? "" : accountNo,
    AccountName: sepayBlocked ? "" : accountName,
    QrPayload: qrPayload,
    QrImageUrl: imgUrls.vietqrIoUrl,
    SepayQrUrl: imgUrls.sepayQrUrl,
    ...(sepayBlocked ? { SepayBlocked: true, SepayFallback: fallbackBank } : {}),
    CheckoutUrl: "",
    WebPayUrl: webPayUrl,
  };

  const pKeys = Object.keys(chargeState.PendingOrders);
  const trimCount = pKeys.length + 1 - 25;
  if (trimCount > 0) {
    pKeys.sort((a, b) => safeInt(chargeState.PendingOrders[a]?.CreatedAt, 0) - safeInt(chargeState.PendingOrders[b]?.CreatedAt, 0));
    const staleKeys = pKeys.filter((k) => {
      const pending = chargeState.PendingOrders[k];
      return safeInt(pending?.Status, -1) !== 0 || safeInt(pending?.ExpireAt, 0) < now;
    });
    const trimKeys = new Set(staleKeys.slice(0, trimCount));
    for (const k of pKeys) {
      if (trimKeys.size >= trimCount) break;
      trimKeys.add(k);
    }
    for (const k of trimKeys) delete chargeState.PendingOrders[k];
  }
  chargeState.PendingOrders[orderId] = pendingRecord;
  mp.saveSharedState(conn, pid, "player_charge_events", chargeState);
  upsertGlobalOrder(conn, pendingRecord);

  const { SepayFallback, ...created } = pendingRecord;
  return {
    ...created,
    BankConfigured: Boolean(created.AccountNo && created.BankBin),
    QrMatrix: qrMatrix,
  };
}

export async function attachPayOSLinkToOrder(conn, orderId) {
  const cfg = getPaymentConfig(conn);
  if (!cfg.payosClientId || !cfg.payosApiKey || !cfg.payosChecksumKey) return null;

  const order = findOrderByCodeOrId(conn, { orderId });
  if (!order || safeInt(order.Status, 0) !== 0) return null;
  if (!(cfg.provider === "payos" || cfg.provider === "both" || order.SepayBlocked)) return null;

  const payosRes = await createPayOSLinkIfConfigured(cfg, order);
  if (!payosRes && !(order.SepayBlocked && order.SepayFallback)) return null;

  // Re-read fresh order after async PayOS call so a fast webhook confirmation is never reverted to pending
  const freshOrder = findOrderByCodeOrId(conn, { orderId });
  if (!freshOrder || safeInt(freshOrder.Status, 0) !== 0) {
    if (!freshOrder || !payosRes) return null;
    const { SepayFallback, ...confirmed } = freshOrder;
    return {
      ...confirmed,
      BankConfigured: Boolean(confirmed.AccountNo && confirmed.BankBin),
      QrMatrix: null,
    };
  }

  const next = { ...freshOrder };
  if (!payosRes) {
    if (!next.SepayBlocked || !next.SepayFallback || next.CheckoutUrl) return null;
    Object.assign(next, next.SepayFallback, { SepayBlocked: false });
  } else {
    if (payosRes.checkoutUrl) next.CheckoutUrl = payosRes.checkoutUrl;
    if (payosRes.qrCode) next.QrPayload = payosRes.qrCode;
    if (payosRes.accountNumber) next.AccountNo = payosRes.accountNumber;
    if (payosRes.accountName) next.AccountName = payosRes.accountName;
    if (payosRes.bin) {
      next.BankBin = payosRes.bin;
      const b = findBankInfo(payosRes.bin);
      next.BankCode = b.code;
      next.BankName = b.name;
    }
    if (!next.SepayBlocked && next.AccountNo) {
      const imgUrls = buildQrImageUrls({
        bankCode: next.BankCode,
        bankBin: next.BankBin,
        accountNo: next.AccountNo,
        accountName: next.AccountName,
        amountVnd: next.AmountVnd,
        description: next.PayCode,
      });
      next.QrImageUrl = imgUrls.vietqrIoUrl;
      next.SepayQrUrl = imgUrls.sepayQrUrl;
    }
  }

  const pid = String(next.PlayerId || "").trim();
  if (pid) {
    const cs = mp.loadSharedState(conn, pid, "player_charge_events", () => ({ PendingOrders: {} }));
    if (cs.PendingOrders && cs.PendingOrders[next.OrderId]) {
      cs.PendingOrders[next.OrderId] = next;
      mp.saveSharedState(conn, pid, "player_charge_events", cs);
    }
  }
  upsertGlobalOrder(conn, next);

  const { SepayFallback, ...result } = next;
  return {
    ...result,
    BankConfigured: Boolean(result.AccountNo && result.BankBin),
    QrMatrix: result.QrPayload ? encodeQrMatrix(result.QrPayload) : null,
  };
}

export async function createVietQROrder(conn, opts) {
  const created = createVietQROrderSync(conn, opts);
  const enriched = await attachPayOSLinkToOrder(conn, created.OrderId);
  return enriched || created;
}

export function listPollableOrders(conn) {
  const ledger = loadGlobalLedger(conn);
  return ledger.orders.filter(
    (o) =>
      o &&
      safeInt(o.Status, 0) === 0 &&
      String(o.PlayerId || "").trim() !== "" &&
      String(o.ProductId || "") !== "unmatched" &&
      !o.RevokedAt
  );
}

export function findOrderByCodeOrId(conn, { orderId, payCode, payosOrderCode, payableOnly = false }) {
  const oid = String(orderId || "").trim();
  const code = String(payCode || "").trim().toUpperCase();
  const pCode = safeInt(payosOrderCode, 0);
  if (!oid && !code && !pCode) return null;

  const ledger = loadGlobalLedger(conn);
  const isPayable = (o) =>
    !payableOnly ||
    (String(o?.PlayerId || "").trim() !== "" && String(o?.ProductId || "") !== "unmatched");

  if (oid) {
    const byId = ledger.orders.find((o) => o && isPayable(o) && String(o.OrderId || "") === oid);
    if (byId) return byId;
  }
  if (pCode > 0) {
    const matches = ledger.orders.filter(
      (o) => o && isPayable(o) && safeInt(o.PayOSOrderCode, 0) === pCode
    );
    if (code) return matches.find((o) => String(o.PayCode || "").trim().toUpperCase() === code) || null;
    return matches.length === 1 ? matches[0] : null;
  }
  if (code) {
    const byCode = ledger.orders.find((o) => o && isPayable(o) && String(o.PayCode || "").toUpperCase() === code);
    if (byCode) return byCode;
  }
  return null;
}

export function getPublicOrderStatus(conn, codeOrId, opts = {}) {
  const raw = String(codeOrId || "").trim();
  if (!raw) return null;
  const order = findOrderByCodeOrId(conn, { orderId: raw, payCode: raw.toUpperCase() });
  if (!order || (opts?.playerId && String(order.PlayerId) !== String(opts.playerId))) return null;

  const now = nowSec();
  let status = safeInt(order.Status, 0);
  if (status === 0 && safeInt(order.ExpireAt, 0) > 0 && now > safeInt(order.ExpireAt, 0)) {
    status = -2; // Expired
  }

  const includePrivate = Boolean(opts && opts.includePrivate);
  const qrMatrix = status === 0 && order.QrPayload ? encodeQrMatrix(order.QrPayload) : null;
  const pRow = includePrivate && order.PlayerId ? mp.getPlayerRow(conn, order.PlayerId) : null;
  const out = {
    OrderId: order.OrderId,
    PayCode: order.PayCode || "",
    PlayerName: order.PlayerName || "",
    ServerId: safeInt(order.ServerId, 1),
    ProductId: order.ProductId || "",
    ProductLabel: order.ProductLabel || (order.IsMonthCard ? `Thẻ Tháng #${order.CardId || 1}` : `Gói ${order.ChargePoint} CP`),
    IsMonthCard: Boolean(order.IsMonthCard),
    IsBattlePass: Boolean(order.IsBattlePass),
    BattlePassFallback: Boolean(order.BattlePassFallback),
    CardId: safeInt(order.CardId, 0),
    ChargePoint: safeInt(order.ChargePoint, 0),
    AmountVnd: safeInt(order.AmountVnd, 0),
    PaidVnd: safeInt(order.PaidVnd, 0),
    BaseDiamond: safeInt(order.BaseDiamond, 0),
    BonusDiamond: safeInt(order.BonusDiamond, 0),
    TotalDiamond: safeInt(order.TotalDiamond, 0),
    IsFirstDouble: Boolean(order.IsFirstDouble),
    Status: status, // 0 = pending, 1 = confirmed, -1 = rejected, -2 = expired
    CreatedAt: safeInt(order.CreatedAt, 0),
    ExpireAt: safeInt(order.ExpireAt, 0),
    ConfirmedAt: safeInt(order.ConfirmedAt, 0),
    BankCode: order.BankCode || "",
    BankName: order.BankName || "",
    AccountNo: order.AccountNo || "",
    AccountName: order.AccountName || "",
    QrPayload: status === 0 ? (order.QrPayload || "") : "",
    QrMatrix: qrMatrix,
    QrImageUrl: order.QrImageUrl || "",
    SepayQrUrl: order.SepayQrUrl || "",
    CheckoutUrl: order.CheckoutUrl || "",
    WebPayUrl: order.WebPayUrl || "",
    Provider: order.Provider || "",
    ReconcileNote: order.ReconcileNote || "",
    VipAfter: safeInt(order.VipAfter, 0),
  };
  if (includePrivate) {
    out.PlayerId = order.PlayerId || "";
    out.CurrentDiamond = pRow ? safeInt(pRow.diamond, 0) : 0;
    out.CurrentVip = pRow ? safeInt(pRow.vip, 0) : safeInt(order.VipAfter, 0);
    const chargeState = order.PlayerId
      ? mp.loadSharedState(conn, order.PlayerId, "player_charge_events", () => ({}))
      : {};
    out.VipEXP = vipProgressVnd(chargeState, out.CurrentVip);
  }
  return out;
}

export function fulfillChargeOrder(conn, options) {
  const runInSavepoint = () => {
    conn.execute("SAVEPOINT fulfill_charge_order");
    try {
      const res = fulfillChargeOrderInSavepoint(conn, options);
      if (res.order?.PlayerId) {
        const pid = res.order.PlayerId;
        const pRow = mp.getPlayerRow(conn, pid);
        const chargeState = mp.loadSharedState(conn, pid, "player_charge_events", () => ({}));
        const vipExp = vipProgressVnd(chargeState, pRow?.vip ?? res.order.VipAfter);
        res.vipExp = vipExp;
        res.order = { ...res.order, VipEXP: vipExp };
      }
      conn.execute("RELEASE SAVEPOINT fulfill_charge_order");
      // Ghi lịch sử khi đơn nạp mới được cộng thành công
      if (
        res?.ok &&
        !res.alreadyConfirmed &&
        !res.duplicateTx &&
        !res.rejectedOrder &&
        !res.underpaid &&
        res.order?.PlayerId
      ) {
        const o = res.order;
        markAvatarDirty(String(o.PlayerId));
        recordHistory(String(o.PlayerId), {
          c: "nap",
          s: "nap",
          n: {
            don: o.OrderId || res.orderId || "",
            goi: o.ProductId || o.Label || o.ProductLabel || "",
            vnd: o.PaidVnd ?? o.AmountVnd ?? options?.paidVnd ?? 0,
            kc: o.TotalDiamond ?? res.totalDiamond ?? 0,
            qua: o.Provider || options?.provider || "vietqr",
          },
        });
      }
      return res;
    } catch (err) {
      try {
        conn.execute("ROLLBACK TO SAVEPOINT fulfill_charge_order");
        conn.execute("RELEASE SAVEPOINT fulfill_charge_order");
      } catch {}
      throw err;
    }
  };
  return typeof conn.withWriteCheckpoint === "function" ? conn.withWriteCheckpoint(runInSavepoint) : runInSavepoint();
}

function fulfillChargeOrderInSavepoint(
  conn,
  { orderId, payCode, payosOrderCode, paidVnd = 0, gatewayTxId = "", provider = "vietqr", note = "", manualByAdmin = false }
) {
  const ledger = loadGlobalLedger(conn);
  const txKey = gatewayTxId ? `${provider}:${gatewayTxId}` : "";
  if (txKey && ledger.processedTxIds[txKey]) {
    return {
      ok: true,
      duplicateTx: true,
      orderId: ledger.processedTxIds[txKey],
      message: "Giao dịch đã được xử lý trước đó",
    };
  }

  const order = findOrderByCodeOrId(conn, { orderId, payCode, payosOrderCode, payableOnly: true });
  if (!order) {
    return { ok: false, notFound: true, message: "Không tìm thấy đơn nạp tương ứng" };
  }

  const resolvedOrderId = String(order.OrderId);
  const curOrderStatus = safeInt(order.Status, 0);
  if (order.RevokedAt) {
    return {
      ok: !manualByAdmin,
      rejectedOrder: true,
      orderId: resolvedOrderId,
      message: "Đơn nạp đã được admin thu hồi",
    };
  }
  if (curOrderStatus === 1) {
    if (txKey) {
      ledger.processedTxIds[txKey] = resolvedOrderId;
      saveGlobalLedger(conn, ledger);
    }
    return {
      ok: true,
      alreadyConfirmed: true,
      orderId: resolvedOrderId,
      order,
    };
  }
  if (!manualByAdmin && curOrderStatus !== 0) {
    const rejNote = `Webhook nhận tiền cho đơn đã bị từ chối/đóng (status=${curOrderStatus}) — cần Admin kiểm tra thủ công`;
    upsertGlobalOrder(conn, {
      ...order,
      PaidVnd: safeInt(paidVnd, 0) || safeInt(order.PaidVnd, 0),
      GatewayTxId: gatewayTxId || order.GatewayTxId || "",
      Provider: provider || order.Provider || "",
      ReconcileNote: rejNote,
    });
    return {
      ok: true,
      rejectedOrder: true,
      orderId: resolvedOrderId,
      message: rejNote,
    };
  }

  const requiredVnd = safeInt(order.AmountVnd, 0);
  const receivedVnd = safeInt(paidVnd, 0);
  if (!manualByAdmin && (requiredVnd <= 0 || receivedVnd <= 0 || receivedVnd < requiredVnd)) {
    const warnNote = `Chuyển thiếu tiền: nhận ${receivedVnd.toLocaleString("vi-VN")}đ / cần ${requiredVnd.toLocaleString("vi-VN")}đ (${provider}${gatewayTxId ? ` #${gatewayTxId}` : ""})`;
    upsertGlobalOrder(conn, {
      ...order,
      PaidVnd: receivedVnd,
      GatewayTxId: gatewayTxId || order.GatewayTxId || "",
      Provider: provider || order.Provider || "",
      ReconcileNote: warnNote,
    });
    return {
      ok: true,
      underpaid: true,
      orderId: resolvedOrderId,
      requiredVnd,
      receivedVnd,
      message: warnNote,
    };
  }

  const pid = String(order.PlayerId || "").trim();
  const pRow = mp.getPlayerRow(conn, pid);
  if (!pRow) {
    throw new Error(`Không tìm thấy nhân vật ${pid} để cộng thưởng đơn ${resolvedOrderId}`);
  }

  // Atomic PRIMARY KEY claim guard (rolls back automatically with SAVEPOINT on error)
  const claimFeature = `vietqr_claim:${resolvedOrderId}`;
  const claimCur = conn.execute(
    "INSERT OR IGNORE INTO player_feature_state (player_id, feature, data_json) VALUES (?, ?, ?)",
    [mp.GLOBAL_SCOPE, claimFeature, JSON.stringify({ orderId: resolvedOrderId, txKey, at: nowSec() })]
  );
  if (claimCur && typeof claimCur.rowcount === "number" && claimCur.rowcount === 0) {
    return {
      ok: true,
      alreadyConfirmed: true,
      orderId: resolvedOrderId,
      order,
    };
  }
  if (claimCur && typeof claimCur.changes === "number" && claimCur.changes === 0) {
    return {
      ok: true,
      alreadyConfirmed: true,
      orderId: resolvedOrderId,
      order,
    };
  }

  const now = nowSec();
  const cfg = getPaymentConfig(conn);
  const chargeState = mp.loadSharedState(conn, pid, "player_charge_events", () => ({
    Orders: [],
    PendingOrders: {},
    OrderHistory: [],
    FirstUsedProducts: [],
    VipEXP: 0,
    TotalChargePoint: 0,
  }));
  if (!Array.isArray(chargeState.Orders)) chargeState.Orders = [];
  if (!chargeState.PendingOrders || typeof chargeState.PendingOrders !== "object") chargeState.PendingOrders = {};
  if (!Array.isArray(chargeState.OrderHistory)) chargeState.OrderHistory = [];
  if (!Array.isArray(chargeState.FirstUsedProducts)) chargeState.FirstUsedProducts = [];
  restoreFirstDoubleUsed(chargeState);

  // Second idempotency check on player's own history
  const histDone = chargeState.OrderHistory.find((h) => String(h?.OrderId || "") === resolvedOrderId && safeInt(h?.Status, 0) === 1);
  if (histDone) {
    if (txKey) {
      ledger.processedTxIds[txKey] = resolvedOrderId;
      saveGlobalLedger(conn, ledger);
    }
    return { ok: true, alreadyConfirmed: true, orderId: resolvedOrderId, order: histDone };
  }

  const isMonthCard = Boolean(order.IsMonthCard);
  const isBattlePass = Boolean(order.IsBattlePass);
  const cardId = safeInt(order.CardId, 0);
  const spec = resolveProductSpec(cfg, {
    productId: order.ProductId,
    cardId,
    chargePoint: order.ChargePoint,
  });
  const chargePoint = Math.max(1, safeInt(order.ChargePoint, spec.ChargePoint));

  let baseDiamond = 0;
  let bonusDiamond = 0;
  let isFirstDouble = false;
  let passResult = null;

  if (isBattlePass) {
    // Mở Cao Cấp của mùa đang chạy; không mở được (đã mở, hết mùa) thì trả bằng Kim Cương để không mất tiền
    passResult = activateBattlePassPremium(conn, pid, now);
    if (!passResult.ok) {
      baseDiamond = Math.max(1, Math.floor(((receivedVnd > 0 ? receivedVnd : requiredVnd) / BATTLE_PASS_PRODUCT.PriceVnd) * BATTLE_PASS_PRODUCT.FallbackDiamond));
    }
  } else if (isMonthCard) {
    const cSpec = CARD_MODELS_BASE[cardId === 2 ? 2 : 1];
    baseDiamond = cSpec.Price * 10;
    bonusDiamond = Math.max(0, cSpec.BuyDiamond - baseDiamond);
    const cardState = mp.loadSharedState(conn, pid, "event_card", () => ({
      Cards: {
        "1": { CardId: 1, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
        "2": { CardId: 2, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 },
      },
    }));
    if (!cardState.Cards || typeof cardState.Cards !== "object") cardState.Cards = {};
    const ck = String(cSpec.CardId);
    const curCard = cardState.Cards[ck] || { CardId: cSpec.CardId, ExpireTime: 0, BuyClaimed: false, DailyDay: -1, WeeklyWeek: -1, ContinuousDays: 0 };
    curCard.ExpireTime = Math.max(safeInt(curCard.ExpireTime, 0), now) + cSpec.ContinueDays * 86400;
    // Purchase diamonds (3,000 / 6,000) are already credited immediately below — mark BuyClaimed=true to prevent double-claim
    curCard.BuyClaimed = true;
    cardState.Cards[ck] = curCard;
    const expected = curCard.ExpireTime;
    mp.saveSharedState(conn, pid, "event_card", cardState);
    let actual = safeInt(mp.loadSharedState(conn, pid, "event_card").Cards?.[ck]?.ExpireTime, 0);
    if (actual <= now || actual < expected) {
      mp.saveSharedState(conn, pid, "event_card", cardState);
      actual = safeInt(mp.loadSharedState(conn, pid, "event_card").Cards?.[ck]?.ExpireTime, 0);
      if (actual <= now || actual < expected) {
        throw new Error(`Month card ${ck} was not saved for order ${resolvedOrderId} (player ${pid}, expected ${expected}, actual ${actual})`);
      }
    }
  } else {
    baseDiamond = spec.BaseDiamond || chargePoint * 10;
    const promoBonus = Number.isFinite(order.PromoBonus)
      ? Math.max(0, safeInt(order.PromoBonus, 0))
      : (cfg.bonusPercent > 0 ? Math.floor((baseDiamond * cfg.bonusPercent) / 100) : 0);
    // Đơn tạo trong đợt x2 mà tiền về sau khi hết đợt vẫn được x2
    const doublePhase = Math.max(doublePhaseStart(conn, now), safeInt(order.DoublePhase, 0));
    if (!usedDoubleProducts(chargeState, doublePhase).has(String(spec.ProductId))) {
      isFirstDouble = true;
      bonusDiamond = firstDoubleBonus(conn, chargePoint, baseDiamond, mp.getPlayerServerId(conn, pid)) + promoBonus;
      markDoubleUsed(chargeState, spec.ProductId, now);
    } else {
      bonusDiamond = (spec.GiveGamePoint || 0) + promoBonus;
    }
  }

  const totalDiamond = isBattlePass ? (baseDiamond + bonusDiamond) : Math.max(10, baseDiamond + bonusDiamond);
  const vipExpGain = Math.max(10, chargePoint * 10);

  // 1. Update players.diamond & players.vip
  const curDiamond = safeInt(pRow.diamond, 0);
  const curVip = safeInt(pRow.vip, 0);
  const nextDiamond = curDiamond + totalDiamond;
  const nextVipExp = safeInt(chargeState.VipEXP, 0) + vipExpGain;
  const orderPaidVnd = receivedVnd > 0 ? receivedVnd : requiredVnd || spec.PriceVnd;
  const nextVip = Math.max(curVip, vipFromVnd(paidTotalVnd(chargeState) + orderPaidVnd));
  conn.execute("UPDATE players SET diamond = ?, vip = ? WHERE player_id = ?", [nextDiamond, nextVip, pid]);

  // 2. FirstRecharge (player_charge)
  const fc = mp.loadSharedState(conn, pid, "player_charge", () => ({ ChargeNum: 0, DrawNums: [] }));
  fc.ChargeNum = safeInt(fc.ChargeNum, 0) + chargePoint;
  mp.saveSharedState(conn, pid, "player_charge", fc);

  // 3. TimedCharge (Single / Total / Days / DoubleDiamond) — Vietnam timezone (UTC+7)
  const todayVn = Math.floor((now + 7 * 3600) / 86400);
  const timedCharge = mp.loadSharedState(conn, pid, "timed_charge", () => ({
    ChargeDays: 0, ChargeNum: 0, MaxSingle: 0, LastChargeDay: -1, DailyCharge: 0, DailyCountedDay: -1,
    DaysClaimed: [], SingleClaimedIds: [], TotalClaimed: [],
  }));
  timedCharge.ChargeNum = safeInt(timedCharge.ChargeNum, 0) + chargePoint;
  timedCharge.MaxSingle = Math.max(safeInt(timedCharge.MaxSingle, 0), chargePoint);
  if (safeInt(timedCharge.LastChargeDay, -1) !== todayVn) {
    timedCharge.LastChargeDay = todayVn;
    timedCharge.DailyCharge = chargePoint;
  } else {
    timedCharge.DailyCharge = safeInt(timedCharge.DailyCharge, 0) + chargePoint;
  }
  if (timedCharge.DailyCharge >= 6 && safeInt(timedCharge.DailyCountedDay, -1) !== todayVn) {
    timedCharge.DailyCountedDay = todayVn;
    timedCharge.ChargeDays = safeInt(timedCharge.ChargeDays, 0) + 1;
  }
  mp.saveSharedState(conn, pid, "timed_charge", timedCharge);

  // 4. TimedChargeGift (daily reset in VN timezone)
  const giftState = mp.loadSharedState(conn, pid, "timed_charge_gift", () => ({ QualCounts: {}, ClaimedIds: [], LastResetDay: todayVn }));
  if (safeInt(giftState.LastResetDay, -1) !== todayVn) {
    giftState.QualCounts = {};
    giftState.ClaimedIds = [];
    giftState.LastResetDay = todayVn;
  }
  if (!giftState.QualCounts || typeof giftState.QualCounts !== "object") giftState.QualCounts = {};
  for (const tierAmt of [6, 30, 98, 198, 328, 648]) {
    if (chargePoint >= tierAmt) {
      giftState.QualCounts[String(tierAmt)] = safeInt(giftState.QualCounts[String(tierAmt)], 0) + 1;
    }
  }
  mp.saveSharedState(conn, pid, "timed_charge_gift", giftState);

  // 4b. Millionaire (Đại Phú Ông): 1 Dice per 6 CP; Golden Hammer (16050061) & LuckDraw Ticket (16050027) strictly 1 each per 20,000 credited VND
  const milState = mp.loadSharedState(conn, pid, "v600_millionaire", () => ({
    Info: { ActivityId: 1, LatticeNum: 1, CircleNum: 0, DiceNum: 0, Reward: "", RewardIdStr: "", EndDate: now + 7 * 86400 },
    ChargeMoney: 0,
    DiceCarryCp: 0,
    ItemCarryVnd: 0,
  }));
  milState.ChargeMoney = safeInt(milState.ChargeMoney, 0) + chargePoint;
  const totalMilCp = safeInt(milState.DiceCarryCp, 0) + chargePoint;
  const diceToGrant = Math.floor(totalMilCp / 6);
  milState.DiceCarryCp = totalMilCp % 6;

  const itemUnitVnd = 20000;
  const creditedVnd = Math.max(0, receivedVnd > 0 ? receivedVnd : safeInt(order.PriceVnd, 0) || requiredVnd || safeInt(spec?.PriceVnd, 0));
  const prevCarryVnd = Math.max(0, safeInt(milState.ItemCarryVnd, 0)) % itemUnitVnd;
  const totalItemVnd = prevCarryVnd + creditedVnd;
  const itemsToGrant = Math.floor(totalItemVnd / itemUnitVnd);
  milState.ItemCarryVnd = totalItemVnd % itemUnitVnd;
  mp.saveSharedState(conn, pid, "v600_millionaire", milState);

  for (const [mid, tag, grantQty] of [
    [16050103, "dice", diceToGrant],
    [16050061, "hammer", itemsToGrant],
    [16050027, "ticket", itemsToGrant],
  ]) {
    if (grantQty <= 0) continue;
    const existingProp = conn.execute(
      "SELECT id, num FROM player_goods WHERE player_id = ? AND category = 'props' AND goods_model_id = ? LIMIT 1",
      [pid, mid]
    ).fetchone();
    if (existingProp) {
      conn.execute(
        "UPDATE player_goods SET num = ? WHERE player_id = ? AND id = ?",
        [Math.min(Number.MAX_SAFE_INTEGER, safeInt(existingProp.num, 0) + grantQty), pid, existingProp.id]
      );
    } else {
      conn.execute(
        "INSERT INTO player_goods (player_id, id, category, goods_model_id, num) VALUES (?, ?, 'props', ?, ?)",
        [pid, `${tag}_${now}_${Math.floor(Math.random() * 1e6)}`, mid, grantQty]
      );
    }
  }

  // 5. TimedChargeScore & Leaderboard (track cumulative EarnedScore so spending in shop never drops rank!)
  const scoreState = mp.loadSharedState(conn, pid, "timed_charge_score", () => ({ Score: 0, EarnedScore: 0, RankScore: 0, Bought: {}, RankRewardClaimed: false }));
  scoreState.Score = safeInt(scoreState.Score, 0) + vipExpGain;
  scoreState.EarnedScore = Math.max(safeInt(scoreState.EarnedScore, 0), safeInt(scoreState.RankScore, 0)) + vipExpGain;
  scoreState.RankScore = scoreState.EarnedScore;
  mp.saveSharedState(conn, pid, "timed_charge_score", scoreState);

  const sid = mp.getPlayerServerId(conn, pid);
  const rankShared = mp.loadSharedState(conn, mp.serverScope(sid), "shared_timed_score_rank", () => ({ scores: {} }));
  if (!rankShared.scores || typeof rankShared.scores !== "object") rankShared.scores = {};
  rankShared.scores[pid] = {
    PlayerId: pid,
    PlayerName: String(pRow.player_name || order.PlayerName || "Chiến Binh"),
    Score: scoreState.EarnedScore,
    UpdatedAt: now,
  };
  mp.saveSharedState(conn, mp.serverScope(sid), "shared_timed_score_rank", rankShared);

  // 6. Save completed order record
  chargeState.VipEXP = nextVipExp;
  chargeState.TotalChargePoint = safeInt(chargeState.TotalChargePoint, 0) + chargePoint;
  if (!chargeState.Orders.includes(resolvedOrderId)) chargeState.Orders.push(resolvedOrderId);
  delete chargeState.PendingOrders[resolvedOrderId];

  const finalRecord = {
    ...order,
    OrderId: resolvedOrderId,
    PlayerId: pid,
    PlayerName: String(pRow.player_name || order.PlayerName || "Chiến Binh"),
    ServerId: sid,
    ProductId: spec.ProductId,
    ProductLabel: isBattlePass ? (passResult.ok ? `${spec.Label} (mùa ${passResult.season})` : `${spec.Label} (đổi thành Kim Cương)`) : spec.Label,
    IsMonthCard: isMonthCard,
    CardId: cardId,
    ChargePoint: chargePoint,
    AmountVnd: requiredVnd || spec.PriceVnd,
    PaidVnd: orderPaidVnd,
    BaseDiamond: baseDiamond,
    BonusDiamond: bonusDiamond,
    TotalDiamond: totalDiamond,
    ...(isBattlePass ? { IsBattlePass: true, BattlePassSeason: passResult.ok ? passResult.season : 0, BattlePassFallback: !passResult.ok } : {}),
    IsFirstDouble: isFirstDouble,
    VipBefore: curVip,
    VipAfter: nextVip,
    VipEXP: nextVipExp,
    Status: 1,
    Reconciled: true,
    ReconciledAt: now,
    Provider: provider || order.Provider || "vietqr",
    GatewayTxId: gatewayTxId || order.GatewayTxId || "",
    ReconcileNote: note || (manualByAdmin ? "Admin xác nhận đơn VietQR" : `Tự động xác nhận qua ${String(provider || "VietQR").toUpperCase()}`),
    ConfirmedAt: now,
  };

  chargeState.OrderHistory.unshift(finalRecord);
  trimFirstChargeOrderHistory(chargeState);
  mp.saveSharedState(conn, pid, "player_charge_events", chargeState);

  const latestLedger = loadGlobalLedger(conn);
  if (txKey) latestLedger.processedTxIds[txKey] = resolvedOrderId;
  const idx = latestLedger.orders.findIndex((o) => String(o?.OrderId || "") === resolvedOrderId);
  if (idx >= 0) latestLedger.orders[idx] = { ...latestLedger.orders[idx], ...finalRecord };
  else latestLedger.orders.unshift(finalRecord);
  saveGlobalLedger(conn, latestLedger);
  syncFirstChargeGifts(conn, pid, chargeState, getPaymentConfig(conn).pricesVnd);

  return {
    ok: true,
    orderId: resolvedOrderId,
    playerId: pid,
    playerName: finalRecord.PlayerName,
    totalDiamond,
    nextDiamond,
    vipBefore: curVip,
    vipAfter: nextVip,
    isFirstDouble,
    isMonthCard,
    order: finalRecord,
  };
}

// ============================================================================
// 8. Webhook Processors: SePay & PayOS
// ============================================================================

function extractPayCodeFromText(prefix, ...texts) {
  const esc = String(prefix || "INU").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match exact 6-char order code suffix first (avoids absorbing trailing transfer memo chars), then fallback 5-8
  const exactRe = new RegExp(`(?<![A-Z0-9])(${esc}[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6})(?![A-Z0-9])`, "i");
  const looseRe = new RegExp(`(${esc}[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6})`, "i");
  const fallbackRe = new RegExp(`(${esc}[A-Z0-9]{5,8})`, "i");
  for (const re of [exactRe, looseRe, fallbackRe]) {
    for (const t of texts) {
      const m = String(t || "").toUpperCase().match(re);
      if (m && m[1]) return m[1].toUpperCase();
    }
  }
  return "";
}

function matchPersistedPayCode(conn, prefix, codeField, content = codeField) {
  const explicitCode = String(codeField || "").trim().toUpperCase();
  const memo = String(content || "").toUpperCase();
  if (conn && (explicitCode || memo)) {
    const ledger = loadGlobalLedger(conn);
    let bestCode = "";
    let bestPendingAt = -Infinity;
    for (const o of ledger.orders) {
      const pc = String(o?.PayCode || "").trim().toUpperCase();
      if (pc && pc === explicitCode) return pc;
      if (pc.length < 6 || !memo.includes(pc)) continue;
      const pendingAt = safeInt(o.Status, 0) === 0
        ? safeInt(o.CreatedAt, 0)
        : -Infinity;
      if (pc.length > bestCode.length || (pc.length === bestCode.length && pendingAt > bestPendingAt)) {
        bestCode = pc;
        bestPendingAt = pendingAt;
      }
    }
    if (bestCode) return bestCode;
  }
  return extractPayCodeFromText(prefix, codeField, content);
}

export function peekWebhookPlayerId(conn, { provider = "sepay", body = {} } = {}) {
  try {
    const cfg = getPaymentConfig(conn);
    if (provider === "payos") {
      const d = body?.data && typeof body.data === "object" ? body.data : {};
      const payosOrderCode = safeInt(d.orderCode, 0);
      const desc = String(d.description || "").trim();
      const payCode = matchPersistedPayCode(conn, cfg.orderPrefix, desc);
      const order = findOrderByCodeOrId(conn, { payosOrderCode, payCode, payableOnly: true });
      return String(order?.PlayerId || "").trim();
    }
    const content = String(body.content ?? body.description ?? "").trim();
    const codeField = String(body.code ?? "").trim();
    const payCode = matchPersistedPayCode(conn, cfg.orderPrefix, codeField, content);
    if (!payCode) return "";
    const order = findOrderByCodeOrId(conn, { payCode, payableOnly: true });
    return String(order?.PlayerId || "").trim();
  } catch {
    return "";
  }
}

export function logOrphanSePayTransfer(conn, { body = {}, payCode = "" }) {
  const amount = safeInt(body.transferAmount ?? body.amount ?? 0, 0);
  const txId = String(body.id ?? body.referenceCode ?? body.reference_code ?? "").trim();
  const content = String(body.content ?? body.description ?? "").trim();
  if (amount <= 0) return;
  const now = nowSec();
  if (payCode) {
    upsertGlobalOrder(conn, {
      OrderId: `ORPHAN-SEPAY-${txId || payCode}`,
      PayCode: payCode,
      PlayerId: "",
      PlayerName: "(Mã đơn không tồn tại)",
      ServerId: 0,
      ProductId: "unmatched",
      ProductLabel: `Mã ${payCode} (${amount.toLocaleString("vi-VN")}đ)`,
      ChargePoint: 0,
      AmountVnd: amount,
      PaidVnd: amount,
      Provider: "sepay",
      GatewayTxId: txId,
      Status: 0,
      Reconciled: false,
      ReconcileNote: `SePay nhận ${amount.toLocaleString("vi-VN")}đ — mã ${payCode} không khớp đơn chờ`,
      CreatedAt: now,
    });
  } else if (txId) {
    upsertGlobalOrder(conn, {
      OrderId: `UNMATCHED-SEPAY-${txId}`,
      PayCode: "",
      PlayerId: "",
      PlayerName: "(Chưa khớp mã đơn)",
      ServerId: 0,
      ProductId: "unmatched",
      ProductLabel: `CK không rõ mã (${amount.toLocaleString("vi-VN")}đ)`,
      ChargePoint: 0,
      AmountVnd: amount,
      PaidVnd: amount,
      Provider: "sepay",
      GatewayTxId: txId,
      Status: 0,
      Reconciled: false,
      ReconcileNote: `SePay nhận ${amount.toLocaleString("vi-VN")}đ — ND: ${content.slice(0, 120)}`,
      CreatedAt: now,
    });
  }
}

export function handleSePayWebhook(conn, { headers = {}, body = {}, skipAuth = false, skipOrphanLog = false }) {
  const cfg = getPaymentConfig(conn);
  if (!skipAuth) {
    if (!cfg.sepayApiKey) {
      return { status: 401, data: { success: false, message: "SePay API Key chưa được cấu hình" } };
    }
    const authHeader = String(headers.authorization || headers.Authorization || "").trim();
    const xApiKey = String(headers["x-api-key"] || headers["X-Api-Key"] || "").trim();
    let incomingKey = xApiKey;
    if (!incomingKey && authHeader) {
      const m = authHeader.match(/^(?:Apikey|Bearer)\s+(.+)$/i);
      incomingKey = m ? m[1].trim() : authHeader;
    }
    if (!timingSafeStrEq(incomingKey, cfg.sepayApiKey)) {
      return { status: 401, data: { success: false, message: "Invalid SePay API Key" } };
    }
  }

  const transferType = String(body.transferType || body.transfer_type || "in").toLowerCase();
  if (transferType !== "in") {
    return { status: 200, data: { success: true, ignored: true, reason: "outgoing_transfer" } };
  }

  const amount = safeInt(body.transferAmount ?? body.amount ?? 0, 0);
  const txId = String(body.id ?? body.referenceCode ?? body.reference_code ?? "").trim();
  const content = String(body.content ?? body.description ?? "").trim();
  const codeField = String(body.code ?? "").trim();
  const payCode = matchPersistedPayCode(conn, cfg.orderPrefix, codeField, content);

  if (!payCode) {
    if (!skipOrphanLog) logOrphanSePayTransfer(conn, { body, payCode: "" });
    return { status: 200, data: { success: true, matched: false, payCode: "", message: "No PayCode found in transfer content" } };
  }

  const result = fulfillChargeOrder(conn, {
    payCode,
    paidVnd: amount,
    gatewayTxId: txId || `memo:${crypto.createHash("sha256")
      .update(JSON.stringify([codeField.toUpperCase(), content.toUpperCase(), amount]))
      .digest("hex")}`,
    provider: "sepay",
    note: `SePay #${txId || "auto"} · ${amount.toLocaleString("vi-VN")}đ`,
  });

  if (result.notFound) {
    if (!skipOrphanLog) logOrphanSePayTransfer(conn, { body, payCode });
    return { status: 200, data: { success: true, matched: false, notFound: true, payCode } };
  }

  return { status: 200, data: { success: true, matched: true, ...result } };
}

export function handlePayOSWebhook(conn, { body = {}, skipAuth = false }) {
  const cfg = getPaymentConfig(conn);
  const data = body?.data && typeof body.data === "object" ? body.data : null;

  // PayOS sends a verification webhook ping with dummy orderCode=123 when saving webhook URL
  if (!data || safeInt(data.orderCode, 0) === 123) {
    return { status: 200, data: { success: true, verified: true } };
  }

  if (!skipAuth) {
    if (!cfg.payosChecksumKey) {
      return { status: 401, data: { success: false, message: "PayOS Checksum Key chưa được cấu hình" } };
    }
    const incomingSig = String(body.signature || "").trim();
    const expectedSig = signPayOSData(data, cfg.payosChecksumKey);
    if (!timingSafeStrEq(incomingSig, expectedSig)) {
      return { status: 401, data: { success: false, message: "Invalid PayOS signature" } };
    }
  }

  // Strictly require HMAC-signed data.code === "00" (never fall back to unsigned outer body.code)
  const signedCode = data.code !== undefined && data.code !== null ? String(data.code).trim() : "";
  if (signedCode !== "00") {
    return { status: 200, data: { success: true, ignored: true, code: signedCode || "missing" } };
  }

  const amount = safeInt(data.amount, 0);
  const payosOrderCode = safeInt(data.orderCode, 0);
  const txId = String(data.reference || data.paymentLinkId || payosOrderCode || "").trim();
  const desc = String(data.description || "").trim();
  const payCode = matchPersistedPayCode(conn, cfg.orderPrefix, desc);

  const result = fulfillChargeOrder(conn, {
    payCode,
    payosOrderCode,
    paidVnd: amount,
    gatewayTxId: txId,
    provider: "payos",
    note: `PayOS #${txId} · ${amount.toLocaleString("vi-VN")}đ`,
  });

  return { status: 200, data: { success: true, matched: !result.notFound, ...result } };
}

export function recordPayOSOrphanTransfer(conn, body = {}) {
  const cfg = getPaymentConfig(conn);
  const data = body?.data && typeof body.data === "object" ? body.data : null;
  if (!data) return false;
  const amount = safeInt(data.amount, 0);
  const payosOrderCode = safeInt(data.orderCode, 0);
  const txId = String(data.reference || data.paymentLinkId || payosOrderCode || "").trim();
  const desc = String(data.description || "").trim();
  const payCode = extractPayCodeFromText(cfg.orderPrefix, desc);
  const ledger = loadGlobalLedger(conn);
  const orphanKey = txId || crypto.createHash("sha256")
    .update(JSON.stringify([data.orderCode, data.amount, data.description, data.transactionDateTime]))
    .digest("hex");
  const orphanId = `ORPHAN-PAYOS-${orphanKey}`;
  if (!ledger.orders.some((entry) => entry?.OrderId === orphanId)) {
    ledger.orders.unshift({
      OrderId: orphanId,
      PlayerId: "",
      ProductId: "unmatched",
      ProductLabel: "PayOS chưa khớp đơn",
      Provider: "payos",
      GatewayTxId: txId,
      ReportedPayCode: payCode,
      ReportedPayOSOrderCode: payosOrderCode,
      AmountVnd: amount,
      PaidVnd: amount,
      Status: 0,
      Reconciled: false,
      ReconcileNote: desc.slice(0, 120),
      CreatedAt: nowSec(),
    });
    saveGlobalLedger(conn, ledger);
    return true;
  }
  return false;
}

export function getPlayerChargeHistory(conn, playerId, limit = 30) {
  const pid = String(playerId || "").trim();
  if (!pid) return [];
  const state = mp.loadSharedState(conn, pid, "player_charge_events", () => ({
    PendingOrders: {},
    OrderHistory: [],
  }));
  const ledger = loadGlobalLedger(conn);
  const hiddenIds = new Set(Array.isArray(ledger.deletedOrderIds) ? ledger.deletedOrderIds : []);
  for (const order of ledger.orders) {
    if (order?.OrderId && order.RevokedAt) hiddenIds.add(String(order.OrderId));
  }
  const now = nowSec();
  const items = [];
  for (const h of Array.isArray(state.OrderHistory) ? state.OrderHistory : []) {
    if (h?.OrderId && !hiddenIds.has(String(h.OrderId))) items.push(h);
  }
  if (state.PendingOrders && typeof state.PendingOrders === "object") {
    for (const p of Object.values(state.PendingOrders)) {
      if (!p?.OrderId || hiddenIds.has(String(p.OrderId))) continue;
      const expired = safeInt(p.ExpireAt, 0) > 0 && now > safeInt(p.ExpireAt, 0);
      items.push({ ...p, Status: expired ? -2 : 0 });
    }
  }
  items.sort((a, b) => (safeInt(b.ConfirmedAt, 0) || safeInt(b.CreatedAt, 0)) - (safeInt(a.ConfirmedAt, 0) || safeInt(a.CreatedAt, 0)));
  return items.slice(0, limit).map((o) => ({
    OrderId: o.OrderId,
    PayCode: o.PayCode || "",
    ProductId: o.ProductId || "",
    ProductLabel: o.ProductLabel || (o.IsMonthCard ? `Thẻ Tháng #${o.CardId || 1}` : `Gói ${o.ChargePoint} CP`),
    ChargePoint: safeInt(o.ChargePoint, 0),
    AmountVnd: safeInt(o.AmountVnd, 0),
    TotalDiamond: safeInt(o.TotalDiamond, 0),
    IsFirstDouble: Boolean(o.IsFirstDouble),
    IsMonthCard: Boolean(o.IsMonthCard),
    Status: safeInt(o.Status, 0),
    Provider: o.Provider || "",
    CreatedAt: safeInt(o.CreatedAt, 0),
    ConfirmedAt: safeInt(o.ConfirmedAt, 0),
  }));
}
