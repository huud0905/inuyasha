// Tính chấm đỏ cho từng trang sự kiện có thời hạn dựa trên đúng điều kiện nhận thưởng hiện tại (chỉ đọc, không ghi DB).
import { rewardTable } from "./event_rewards.js";
import {
  tierVnd,
  singlePaidAmountsVnd,
  singlePaidAmountsVndInWindow,
  paidTotalVnd,
  paidTotalVndInWindow,
} from "./first_charge.js";
import * as admin_engine from "./admin_engine.js";

const _STRICT_CHARGE_CUTOFF = 1797094800;

const SINGLE_MODS = [4401, 6302, 6402];
const TOTAL_MODS = [4402, 6301, 6401];
const USE_MODS = [4403, 6309, 6409];
const DAYS_MODS = [4405, 6305, 6405];
const LOGIN_MODS = [4427, 6308, 6408];
const GIFT_MODS = [4429, 6314, 6414];

const TCG_TIER_OPT_IDS = {
  6: [601, 602, 603],
  30: [3001, 3002, 3003],
  98: [9801, 9802, 9803],
  198: [19801, 19802, 19803],
  328: [32801, 32802, 32803],
  648: [64801, 64802, 64803],
};

function isOpen(activeOpen, mod) {
  return Boolean(activeOpen && Array.isArray(activeOpen[mod]) && activeOpen[mod].length > 0);
}

function moduleWindow(activeOpen, mod) {
  const arr = activeOpen?.[mod];
  if (!Array.isArray(arr)) return { start: 0, end: 0 };
  const item = arr.find((e) => Number(e?.EndDate) > 0);
  return {
    start: Number(item?.StartDate || 0),
    end: Number(item?.EndDate || 0),
  };
}

function isEpochReset(ep, group, start) {
  if (!ep || typeof ep !== "object") return false;
  const prev = ep[group];
  const prevEnd = Number(ep[`${group}#end`]);
  return prev !== undefined && prev !== start && Boolean(prevEnd) && start >= prevEnd;
}

export function timedActivityRedDots(conn, { activeOpen, getFeatState, loginTotalDays, nowSec }) {
  const out = {};
  if (!activeOpen || typeof activeOpen !== "object") return out;

  let tcCache;
  let epCache;
  let claimEpCache;
  let chargeEventsCache;
  const getTc = () => (tcCache ??= getFeatState("timed_charge") || {});
  const getEp = () => (epCache ??= getFeatState("event_epochs") || {});
  const getClaimEp = () => (claimEpCache ??= admin_engine.getEventClaimEpochs(conn));
  const getChargeEvents = () => (chargeEventsCache ??= getFeatState("player_charge_events") || {});

  const openSingle = SINGLE_MODS.filter((m) => isOpen(activeOpen, m));
  if (openSingle.length > 0) {
    const tc = getTc();
    const claimEp = getClaimEp();
    const chargeEvents = getChargeEvents();
    const singleTiers = rewardTable(conn, "charge.single", {});
    const tiers = Array.isArray(singleTiers) ? singleTiers : [];
    const adminReset = claimEp.single > (Number(tc.ClaimResetAt_single) || 0);
    const baseClaimed = adminReset
      ? new Set()
      : new Set(Array.isArray(tc.SingleClaimedIds) ? tc.SingleClaimedIds : []);
    let nonStrictAmounts = null;

    for (const mod of openSingle) {
      const { start, end } = moduleWindow(activeOpen, mod);
      if (end > 0 && nowSec >= end) {
        out[String(mod)] = 0;
        continue;
      }
      const strict = start >= _STRICT_CHARGE_CUTOFF;
      const claimed = strict && tc.SingleEventStart !== start ? new Set() : baseClaimed;
      const amounts = strict
        ? singlePaidAmountsVndInWindow(chargeEvents, start, end)
        : (nonStrictAmounts ??= singlePaidAmountsVnd(chargeEvents));
      const amtSet = new Set(amounts);
      out[String(mod)] = tiers.some((t) => amtSet.has(tierVnd(t.Id)) && !claimed.has(t.Id)) ? 1 : 0;
    }
  }

  const openTotal = TOTAL_MODS.filter((m) => isOpen(activeOpen, m));
  if (openTotal.length > 0) {
    const tc = getTc();
    const claimEp = getClaimEp();
    const chargeEvents = getChargeEvents();
    const totalTiers = rewardTable(conn, "charge.total", {});
    const tiers = Array.isArray(totalTiers) ? totalTiers : [];
    const adminReset = claimEp.total > (Number(tc.ClaimResetAt_total) || 0);
    const baseClaimed = adminReset
      ? new Set()
      : new Set(Array.isArray(tc.TotalClaimed) ? tc.TotalClaimed : []);
    let nonStrictTotal = null;

    for (const mod of openTotal) {
      const { start, end } = moduleWindow(activeOpen, mod);
      if (end > 0 && nowSec >= end) {
        out[String(mod)] = 0;
        continue;
      }
      const strict = start >= _STRICT_CHARGE_CUTOFF;
      const claimed = strict && tc.TotalEventStart !== start ? new Set() : baseClaimed;
      const totalPaid = strict
        ? paidTotalVndInWindow(chargeEvents, start, end)
        : (nonStrictTotal ??= paidTotalVnd(chargeEvents));
      out[String(mod)] = tiers.some((t) => totalPaid >= tierVnd(t.Id) && !claimed.has(t.Id)) ? 1 : 0;
    }
  }

  const openUse = USE_MODS.filter((m) => isOpen(activeOpen, m));
  if (openUse.length > 0) {
    const tc = getTc();
    const claimEp = getClaimEp();
    const firstWin = moduleWindow(activeOpen, openUse[0]);
    const epochReset = isEpochReset(getEp(), "use", firstWin.start);
    const adminReset = claimEp.use > (Number(tc.ClaimResetAt_use) || 0);
    const useNum = epochReset ? 0 : Math.trunc(Number(tc.UseNum) || 0);
    const claimed = (epochReset || adminReset)
      ? new Set()
      : new Set(Array.isArray(tc.UseClaimed) ? tc.UseClaimed : []);
    const useTiers = rewardTable(conn, "charge.use", {});
    const tiers = Array.isArray(useTiers) ? useTiers : [];
    const canClaim = tiers.some((t) => useNum >= t.Id && !claimed.has(t.Id));

    for (const mod of openUse) {
      const { end } = moduleWindow(activeOpen, mod);
      out[String(mod)] = (end > 0 && nowSec >= end) ? 0 : (canClaim ? 1 : 0);
    }
  }

  const openDays = DAYS_MODS.filter((m) => isOpen(activeOpen, m));
  if (openDays.length > 0) {
    const tc = getTc();
    const chargeDays = Math.trunc(Number(tc.ChargeDays) || 0);
    const claimed = new Set(Array.isArray(tc.DaysClaimed) ? tc.DaysClaimed.map(Number) : []);
    const dayTiers = rewardTable(conn, "charge.days", { dailyNeedNum: 6 });
    const tiers = Array.isArray(dayTiers) ? dayTiers : [];
    const canClaim = tiers.some((t) => chargeDays >= t.Id && !claimed.has(Number(t.Id)));

    for (const mod of openDays) {
      const { end } = moduleWindow(activeOpen, mod);
      out[String(mod)] = (end > 0 && nowSec >= end) ? 0 : (canClaim ? 1 : 0);
    }
  }

  const openLogin = LOGIN_MODS.filter((m) => isOpen(activeOpen, m));
  if (openLogin.length > 0) {
    const tc = getTc();
    const loginDays = Math.max(
      1,
      Math.trunc(Number(tc.AccumDays) || 0),
      Math.trunc(Number(loginTotalDays) || 0),
    );
    const claimed = new Set(Array.isArray(tc.AccumClaimed) ? tc.AccumClaimed.map(Number) : []);
    const accumTbl = rewardTable(conn, "charge.accumdays", { _reward_entry: () => ({}) });
    const tierDays = accumTbl && typeof accumTbl === "object"
      ? Object.keys(accumTbl).map(Number)
      : [];
    const canClaim = tierDays.some((d) => Number.isFinite(d) && d <= loginDays && !claimed.has(d));

    for (const mod of openLogin) {
      const { end } = moduleWindow(activeOpen, mod);
      out[String(mod)] = (end > 0 && nowSec >= end) ? 0 : (canClaim ? 1 : 0);
    }
  }

  const openGift = GIFT_MODS.filter((m) => isOpen(activeOpen, m));
  if (openGift.length > 0) {
    const firstWin = moduleWindow(activeOpen, openGift[0]);
    const epochReset = isEpochReset(getEp(), "timed_charge_gift", firstWin.start);
    let hasTcgClaim = false;
    if (!epochReset) {
      const tcgState = getFeatState("timed_charge_gift");
      if (tcgState && tcgState.QualCounts && typeof tcgState.QualCounts === "object") {
        const tcgTodayVn = Math.floor((nowSec + 25200) / 86400);
        if (Number(tcgState.LastResetDay ?? -1) === tcgTodayVn) {
          const claimedIds = new Set(Array.isArray(tcgState.ClaimedIds) ? tcgState.ClaimedIds.map(Number) : []);
          for (const [tierStr, optIds] of Object.entries(TCG_TIER_OPT_IDS)) {
            const qual = Math.max(0, Number(tcgState.QualCounts[tierStr] ?? 0));
            const claimedCnt = optIds.filter((oid) => claimedIds.has(oid)).length;
            if (qual > claimedCnt && claimedCnt < optIds.length) {
              hasTcgClaim = true;
              break;
            }
          }
        }
      }
    }

    for (const mod of openGift) {
      const { end } = moduleWindow(activeOpen, mod);
      out[String(mod)] = (end > 0 && nowSec >= end) ? 0 : (hasTcgClaim ? 1 : 0);
    }
  }

  return out;
}
