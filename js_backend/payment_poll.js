// Tự hỏi lại cổng thanh toán về đơn còn chờ, phòng khi webhook SePay/PayOS không tới.
// Chỉ cộng cho đơn đang chờ trong sổ; việc chống cộng hai lần nằm ở fulfillChargeOrder.
const safeInt = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
};

function formatUtc7Date(sec) {
  const d = new Date((sec + 7 * 3600) * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  const mm = pad(d.getUTCMonth() + 1);
  const dd = pad(d.getUTCDate());
  const hh = pad(d.getUTCHours());
  const min = pad(d.getUTCMinutes());
  const ss = pad(d.getUTCSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function checkBackoff(order, nowSec, state, gateway) {
  const createdAt = safeInt(order?.CreatedAt, 0);
  const age = nowSec - createdAt;
  if (age < 90 || age >= 604800) return false;

  const st = state.get(`${gateway}:${order.OrderId}`);
  if (st?.done) return false;

  const lastChecked = safeInt(st?.lastChecked, 0);
  const elapsed = nowSec - lastChecked;

  if (age < 1800) {
    if (elapsed < 60) return false;
  } else if (age < 86400) {
    if (elapsed < 900) return false;
  } else if (age < 604800) {
    if (elapsed < 21600) return false;
  }
  return true;
}

export async function pollPendingPayments({
  conn,
  cfg,
  listPending,
  fulfill,
  preparePlayer,
  fetchImpl = fetch,
  now = Math.floor(Date.now() / 1000),
  state,
}) {
  let checked = 0;
  let credited = 0;
  let errors = 0;

  if (!state || !(state instanceof Map)) {
    state = new Map();
  }

  const pendingList = typeof listPending === "function" ? listPending() : [];
  const activeIds = new Set(pendingList.map((o) => String(o.OrderId)));

  for (const id of state.keys()) {
    if (!activeIds.has(id.slice(id.indexOf(":") + 1))) {
      state.delete(id);
    }
  }

  const processedOrders = new Set();

  const isCreditSuccess = (res) =>
    Boolean(
      res &&
        res.ok &&
        !res.alreadyConfirmed &&
        !res.duplicateTx &&
        !res.rejectedOrder &&
        !res.underpaid
    );

  // PayOS part
  if (cfg?.payosClientId && cfg?.payosApiKey) {
    const payosCandidates = pendingList
      .filter((o) => o && o.PayOSOrderCode && o.CheckoutUrl && checkBackoff(o, now, state, "payos"))
      .sort((a, b) => safeInt(b.CreatedAt, 0) - safeInt(a.CreatedAt, 0))
      .slice(0, 5);

    const payosBase = process.env.INU_PAYOS_API_BASE || "https://api-merchant.payos.vn";

    for (const order of payosCandidates) {
      const orderIdStr = String(order.OrderId);
      state.set(`payos:${orderIdStr}`, { lastChecked: now, done: false });
      checked += 1;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        let res;
        try {
          res = await fetchImpl(`${payosBase}/v2/payment-requests/${order.PayOSOrderCode}`, {
            method: "GET",
            headers: {
              "x-client-id": cfg.payosClientId,
              "x-api-key": cfg.payosApiKey,
            },
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        if (res.status === 429) {
          break;
        }

        if (!res.ok) continue;

        const json = await res.json();
        if (json?.code === "00" && json?.data && Number(json.data.orderCode) === Number(order.PayOSOrderCode)) {
          const data = json.data;
          const amountPaid = safeInt(data.amountPaid ?? data.amount_paid, 0);
          const status = String(data.status || "").toUpperCase();
          const txs = Array.isArray(data.transactions) ? data.transactions : [];

          if (amountPaid > 0 && amountPaid !== safeInt(order.PaidVnd, 0)) {
            const pid = String(order.PlayerId || "");
            const prepOk = await preparePlayer(pid);
            if (prepOk === false) continue;

            const txId = txs[0]?.reference || data.id || "";
            const note = `Tự dò PayOS · ${amountPaid.toLocaleString("vi-VN")}đ`;
            const fulfillRes = await fulfill({
              payCode: order.PayCode,
              payosOrderCode: order.PayOSOrderCode,
              paidVnd: amountPaid,
              gatewayTxId: String(txId),
              provider: "payos",
              note,
            });

            if (isCreditSuccess(fulfillRes)) {
              credited += 1;
            }
            state.set(`payos:${orderIdStr}`, { lastChecked: now, done: !fulfillRes?.underpaid });
            processedOrders.add(orderIdStr);
          } else if ((status === "CANCELLED" || status === "EXPIRED") && amountPaid === 0) {
            state.set(`payos:${orderIdStr}`, { lastChecked: now, done: true });
          }
        }
      } catch (err) {
        errors += 1;
        console.warn("[PaymentPoll] PayOS poll warn:", err?.message || err);
      }
    }
  }

  // SePay part
  if (cfg?.sepayApiToken) {
    const sepayCandidates = pendingList.filter(
      (o) => o && !processedOrders.has(String(o.OrderId)) && checkBackoff(o, now, state, "sepay")
    );

    if (sepayCandidates.length > 0) {
      let oldestSec = Infinity;
      for (const o of sepayCandidates) {
        const c = safeInt(o.CreatedAt, 0);
        if (c < oldestSec) oldestSec = c;
      }

      const sepayBase = process.env.INU_SEPAY_API_BASE || "https://userapi.sepay.vn";
      const formattedDate = formatUtc7Date(oldestSec - 86400);
      const url = `${sepayBase}/v2/transactions?transfer_type=in&per_page=100&transaction_date_sort=desc&transaction_date_from=${encodeURIComponent(formattedDate)}`;

      checked += 1;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        let res;
        try {
          res = await fetchImpl(url, {
            method: "GET",
            headers: {
              Authorization: `Bearer ${cfg.sepayApiToken}`,
            },
            signal: ctrl.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        if (res.ok) {
          const json = await res.json();
          if (json?.status === "success" && Array.isArray(json?.data)) {
            const txs = json.data;
            for (const order of sepayCandidates) {
              const orderIdStr = String(order.OrderId);
              if (processedOrders.has(orderIdStr)) continue;
              state.set(`sepay:${orderIdStr}`, { lastChecked: now, done: false });

              const payCode = String(order.PayCode || "").trim().toUpperCase();
              if (!payCode) continue;

              const matchedTx = txs.find((tx) => {
                const code = String(tx.code || "").trim().toUpperCase();
                const content = String(tx.transaction_content || tx.content || "").toUpperCase();
                return code === payCode || (payCode.length >= 6 && content.includes(payCode));
              });

              if (matchedTx) {
                const amountIn = safeInt(matchedTx.amount_in ?? matchedTx.amount, 0);
                if (amountIn === safeInt(order.PaidVnd, 0)) continue;

                const pid = String(order.PlayerId || "");
                const prepOk = await preparePlayer(pid);
                if (prepOk === false) continue;

                const note = `Tự dò SePay · ${amountIn.toLocaleString("vi-VN")}đ`;
                const fulfillRes = await fulfill({
                  payCode: order.PayCode,
                  paidVnd: amountIn,
                  gatewayTxId: String(matchedTx.id || ""),
                  provider: "sepay",
                  note,
                });

                if (isCreditSuccess(fulfillRes)) {
                  credited += 1;
                }
                state.set(`sepay:${orderIdStr}`, { lastChecked: now, done: !fulfillRes?.underpaid });
                processedOrders.add(orderIdStr);
              }
            }
          }
        }
      } catch (err) {
        errors += 1;
        console.warn("[PaymentPoll] SePay poll warn:", err?.message || err);
      }
    }
  }

  return { checked, credited, errors };
}
