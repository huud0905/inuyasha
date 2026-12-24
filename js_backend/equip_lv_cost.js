export function equipLvMaxKey(tbl) {
  if (!tbl || typeof tbl !== "object") return 0;
  let maxK = 0;
  for (const k of Object.keys(tbl)) {
    const n = Number(k);
    if (Number.isFinite(n) && n > maxK) maxK = n;
  }
  return maxK;
}

export function equipLvCost(tbl, lv) {
  if (!tbl || typeof tbl !== "object") return 0;
  const M = equipLvMaxKey(tbl);
  if (lv <= M) {
    const row = tbl[String(lv)] || {};
    return Math.max(0, Number(row.lvUpUseNum || 0));
  } else {
    const rowM = tbl[String(M)] || {};
    const costM = Math.max(0, Number(rowM.lvUpUseNum || 0));
    const rowM1 = tbl[String(M - 1)] || {};
    const costM1 = Math.max(0, Number(rowM1.lvUpUseNum || 0));
    const step = Math.max(0, costM - costM1);
    return costM + (lv - M) * step;
  }
}

export function equipLvCostSum(tbl, from, to) {
  if (!tbl || typeof tbl !== "object" || from >= to) return 0;
  const M = equipLvMaxKey(tbl);
  const rowM = tbl[String(M)] || {};
  const costM = Math.max(0, Number(rowM.lvUpUseNum || 0));
  const rowM1 = tbl[String(M - 1)] || {};
  const costM1 = Math.max(0, Number(rowM1.lvUpUseNum || 0));
  const step = Math.max(0, costM - costM1);

  let sum = 0;
  const limit = Math.min(to, M + 1);
  for (let l = from; l < limit; l++) {
    const row = tbl[String(l)] || {};
    sum += Math.max(0, Number(row.lvUpUseNum || 0));
  }

  if (to > M + 1) {
    const start_l = Math.max(from, M + 1);
    const count = to - start_l;
    const first_term = costM + (start_l - M) * step;
    const last_term = costM + (to - 1 - M) * step;
    sum += Math.floor((count * (first_term + last_term)) / 2);
  }

  return sum;
}

export function equipLvUpTo(tbl, from, target, gold) {
  if (!tbl || typeof tbl !== "object" || target <= from) {
    return { lv: from, spent: 0 };
  }
  const M = equipLvMaxKey(tbl);
  let cur_lv = from;
  let spent = 0;
  let current_gold = gold;

  const limit = Math.min(target, M + 1);
  while (cur_lv < limit) {
    const cost = equipLvCost(tbl, cur_lv);
    if (current_gold < cost) break;
    current_gold -= cost;
    spent += cost;
    cur_lv++;
  }

  if (cur_lv < target && cur_lv > M) {
    const rowM = tbl[String(M)] || {};
    const costM = Math.max(0, Number(rowM.lvUpUseNum || 0));
    const rowM1 = tbl[String(M - 1)] || {};
    const costM1 = Math.max(0, Number(rowM1.lvUpUseNum || 0));
    const step = Math.max(0, costM - costM1);

    let low = cur_lv;
    let high = target;
    let best_lv = cur_lv;
    let best_spent = 0;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const total_cost = equipLvCostSum(tbl, cur_lv, mid);
      if (total_cost <= current_gold) {
        best_lv = mid;
        best_spent = total_cost;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }

    if (best_lv > cur_lv) {
      current_gold -= best_spent;
      spent += best_spent;
      cur_lv = best_lv;
    }
  }

  return {
    lv: cur_lv,
    spent: Math.min(Number.MAX_SAFE_INTEGER, spent),
  };
}
