/* ==========================================================================
   InuYasha Official Portal — VietQR Top-up Controller (src/portal/js/nap.js)
   Unified with core.js & layout.js • Multi-cluster S1/S2/S3 • SSO inu_pay_session
   ========================================================================== */
(function () {
  "use strict";

  const P = window.InuPortal;
  const { $, normApi, escHtml, fmtNum, fmtVnd, toast } = P;
  const qs = new URLSearchParams(location.search);
  // Security: never allow untrusted ?api= query param to steal bearer payToken
  const PRIMARY_API = normApi(P.DEFAULT_PRIMARY_API);

  const state = {
    clusters: [{ serverId: 1, name: "S1", apiUrl: PRIMARY_API }],
    payToken: "",
    clusterTokens: {},
    account: "",
    accountId: "",
    profile: { email: "", phone: "" },
    characters: [],
    selectedPlayerId: "",
    selectedCharKey: "",
    config: null,
    configsByApi: {},
    currentOrder: null,
    currentOrderApi: PRIMARY_API,
    checkoutSeq: 0,
    pollTimer: null,
    tickTimer: null,
  };

  function charKey(c) {
    if (!c) return "";
    return `${normApi(c.apiUrl || "")}|${Number(c.serverId || 0)}|${String(c.playerId || "")}`;
  }

  // Khóa để khử trùng nhân vật theo serverId + playerId (bỏ qua apiUrl)
  function charDedupeKey(c) {
    if (!c) return "";
    return `${Number(c.serverId || 0)}|${String(c.playerId || "")}`;
  }

  async function apiFetchAt(baseUrl, path, opts = {}) {
    const cleanBase = normApi(baseUrl || PRIMARY_API);
    if (!P.isTrustedApiOrigin(cleanBase, state.clusters)) {
      throw new Error("Địa chỉ máy chủ thanh toán không hợp lệ!");
    }
    const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (!opts.public) {
      const tok = opts.token || state.clusterTokens[cleanBase] || state.payToken;
      if (tok) headers["Authorization"] = "Bearer " + tok;
    }
    const ac = !opts.signal && typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = ac ? setTimeout(() => ac.abort(), Number(opts.timeoutMs || 12000)) : null;
    let res;
    try {
      res = await fetch(cleanBase + path, {
        method: opts.method || "GET",
        headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal || (ac ? ac.signal : undefined),
      });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || data.message || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function getSelectedChar() {
    if (state.selectedCharKey) {
      const byKey = state.characters.find((c) => charKey(c) === state.selectedCharKey);
      if (byKey) return byKey;
    }
    return state.characters.find((c) => c.playerId === state.selectedPlayerId) || state.characters[0] || null;
  }

  function getActiveApiBase() {
    const cur = getSelectedChar();
    if (cur && cur.apiUrl && P.isTrustedApiOrigin(cur.apiUrl, state.clusters)) {
      return normApi(cur.apiUrl);
    }
    const sid = Number(cur?.serverId || 0);
    if (sid > 0) {
      const cl = state.clusters.find((x) => Number(x.serverId || x.id || 0) === sid);
      if (cl?.apiUrl) return normApi(cl.apiUrl);
    }
    return PRIMARY_API;
  }

  function getActiveConfig() {
    const api = getActiveApiBase();
    return state.configsByApi[api] || state.config || null;
  }

  async function ensureActiveClusterConfig() {
    const api = getActiveApiBase();
    if (state.configsByApi[api]) return state.configsByApi[api];
    try {
      const cfgRes = await apiFetchAt(api, "/api/pay/config", { public: true });
      if (cfgRes?.config) {
        state.configsByApi[api] = cfgRes.config;
        if (!state.config) state.config = cfgRes.config;
        syncSessionStorage();
        return cfgRes.config;
      }
    } catch {}
    return getActiveConfig();
  }

  function apiFetch(path, opts = {}) {
    return apiFetchAt(opts.baseUrl || getActiveApiBase(), path, opts);
  }

  function syncSessionStorage() {
    if (!state.payToken) {
      P.clearSession();
      return;
    }
    const cur = getSelectedChar();
    P.writeSession({
      payToken: state.payToken,
      clusterTokens: state.clusterTokens,
      account: state.account,
      accountId: state.accountId,
      profile: state.profile,
      characters: state.characters,
      selectedPlayerId: cur?.playerId || state.selectedPlayerId,
      selectedCharKey: cur ? charKey(cur) : state.selectedCharKey,
      config: getActiveConfig(),
      configsByApi: state.configsByApi,
    });
  }

  function stopTimers() {
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
    if (state.tickTimer) { clearInterval(state.tickTimer); state.tickTimer = null; }
  }

  function showView(name) {
    $("view-login")?.classList.toggle("hidden", name !== "login");
    $("view-shop")?.classList.toggle("hidden", name !== "shop");
    $("view-checkout")?.classList.toggle("hidden", name !== "checkout");
    $("btn-nap-logout")?.classList.toggle("hidden", !state.payToken);
  }

  function renderCharBar() {
    const sel = $("sel-char");
    if (!sel) return;
    sel.innerHTML = "";
    if (!state.characters.length) {
      sel.innerHTML = '<option value="">Tài khoản chưa tạo nhân vật trong game!</option>';
      if ($("char-stats")) $("char-stats").innerHTML = "";
      if ($("lbl-account")) $("lbl-account").textContent = state.account || "---";
      return;
    }
    const cur = getSelectedChar();
    const curKey = cur ? charKey(cur) : "";
    for (const c of state.characters) {
      const opt = document.createElement("option");
      const ck = charKey(c);
      opt.value = ck;
      opt.textContent = `[S${c.serverId}] ${c.playerName} — Lv.${c.lv}`;
      if (ck === curKey) opt.selected = true;
      sel.appendChild(opt);
    }
    if (!cur) return;
    if ($("lbl-account")) $("lbl-account").textContent = state.account || "---";
    if ($("char-stats")) {
      $("char-stats").innerHTML = `
        <span class="badge badge-new">VIP ${fmtNum(cur.vip)}</span>
        <span class="badge badge-shikon">${fmtNum(cur.diamond)} Kim Cương</span>
        <span class="badge badge-ok">Server S${fmtNum(cur.serverId)}</span>
      `;
    }
  }

  function renderPublicPricing(config) {
    const { diamonds, cards } = config.products;
    const thresholds = config.vipThresholds;
    $("nap-pricing-diamonds").innerHTML = diamonds.map((p) => {
      const vip = thresholds.reduce((level, threshold, index) => Number(p.PriceVnd) >= Number(threshold) ? index : level, 0);
      return `
        <tr>
          <td>${escHtml(p.Label)}</td>
          <td>${fmtVnd(p.PriceVnd)}</td>
          <td>${fmtNum(p.GamePoint * p.FirstRatio)}</td>
          <td>${fmtNum(p.GamePoint + p.GiveGamePoint)}</td>
          <td>VIP ${fmtNum(vip)}</td>
        </tr>`;
    }).join("");

    $("nap-pricing-cards").innerHTML = cards.map((c) => `
      <tr>
        <td>${escHtml(c.Label)}</td>
        <td>${fmtVnd(c.PriceVnd)}</td>
        <td>${fmtNum(c.GamePoint)}</td>
        <td>${fmtNum(c.DailyDiamond)}</td>
        <td>${fmtNum(c.GamePoint + c.DailyDiamond * c.ContinueDays)} (${fmtNum(c.ContinueDays)} ngày)</td>
      </tr>`).join("");

    $("nap-vip-thresholds").innerHTML = thresholds.map((amount, index) => `
      <tr>
        <td>VIP ${fmtNum(index)}</td>
        <td>${fmtNum(amount)}đ</td>
      </tr>`).join("");

    $("nap-pricing-tables").classList.remove("hidden");
    $("nap-pricing-status").classList.add("hidden");
  }

  function renderPackages() {
    const cfg = getActiveConfig() || {};
    const cur = getSelectedChar();
    const usedFirst = new Set((cur?.firstUsedProducts || []).map(String));
    const bonusPct = Number(cfg.bonusPercent || 0);
    const promoEl = $("badge-promo");
    if (promoEl) {
      if (bonusPct > 0) {
        promoEl.classList.remove("hidden");
        promoEl.textContent = `Khuyến mãi +${bonusPct}% KC`;
      } else {
        promoEl.classList.add("hidden");
      }
    }

    const diamonds = cfg.products?.diamonds || [];
    const gridDia = $("grid-diamonds");
    if (gridDia) {
      gridDia.innerHTML = diamonds.length
        ? diamonds
            .map((p) => {
              const isFirst = !usedFirst.has(p.ProductId);
              const promo = bonusPct > 0 ? Math.floor((p.GamePoint * bonusPct) / 100) : 0;
              const bonus = (isFirst ? p.GamePoint : p.GiveGamePoint) + promo;
              const total = p.GamePoint + bonus;
              return `
                <article class="pack-card">
                  ${isFirst ? '<span class="badge badge-hot pack-ribbon">x2 LẦN ĐẦU</span>' : ""}
                  <div>
                    <div class="pack-name">${escHtml(p.Label)}</div>
                    <div class="pack-dia">+${fmtNum(total)} KC</div>
                    <div class="pack-bonus">${
                      isFirst || bonus > 0
                        ? `Gốc ${fmtNum(p.GamePoint)} + Tặng ${fmtNum(bonus)} KC`
                        : "Gói khởi đầu Nạp Đầu"
                    }</div>
                  </div>
                  <div>
                    <div class="pack-price">${fmtVnd(p.PriceVnd)}</div>
                    <button type="button" class="btn btn-crimson" style="width:100%;" data-buy-prod="${escHtml(p.ProductId)}">
                      Tạo Mã VietQR
                    </button>
                  </div>
                </article>`;
            })
            .join("")
        : '<div class="empty-state" style="grid-column:1/-1;">Chưa tải được danh sách gói Kim Cương.</div>';
    }

    const cards = cfg.products?.cards || [];
    const now = Math.floor(Date.now() / 1000);
    const gridCards = $("grid-cards");
    if (gridCards) {
      gridCards.innerHTML = cards.length
        ? cards
            .map((c) => {
              const mcState = cur?.monthCards?.[String(c.CardId)];
              const leftDays = mcState && mcState.ExpireTime > now ? Math.ceil((mcState.ExpireTime - now) / 86400) : 0;
              const cardPerk =
                Number(c.CardId) === 1
                  ? "Đặc quyền: +25% Vàng khi đánh ải, càn quét, thám hiểm"
                  : Number(c.CardId) === 2
                    ? "Đặc quyền: +10% EXP khi đánh ải, càn quét, thám hiểm"
                    : "";
              return `
                <article class="pack-card">
                  ${
                    leftDays > 0
                      ? `<span class="badge badge-ok pack-ribbon">Còn ${leftDays} ngày</span>`
                      : '<span class="badge badge-new pack-ribbon">30 NGÀY</span>'
                  }
                  <div>
                    <div class="pack-name">${escHtml(c.Label)}</div>
                    <div class="pack-dia">Ngay +${fmtNum(c.GamePoint)} KC</div>
                    <div class="pack-bonus">Mỗi ngày nhận thêm +${fmtNum(c.DailyDiamond)} KC suốt 30 ngày</div>
                    ${cardPerk ? `<div class="pack-bonus">${cardPerk}</div>` : ""}
                    <div class="pack-bonus">Nhận Rương Nhỏ 6 ngày liên tục: mở thêm Rương Lớn</div>
                    <div class="pack-vip">Tính mốc Nạp Đầu</div>
                  </div>
                  <div>
                    <div class="pack-price">${fmtVnd(c.PriceVnd)}</div>
                    <button type="button" class="btn btn-gold" style="width:100%;" data-buy-card="${escHtml(c.CardId)}">
                      ${leftDays > 0 ? "Gia Hạn VietQR" : "Mua Thẻ Tháng QR"}
                    </button>
                  </div>
                </article>`;
            })
            .join("")
        : '<div class="empty-state" style="grid-column:1/-1;">Chưa có dữ liệu Thẻ Tháng.</div>';
    }
  }

  async function loadHistory() {
    const cur = getSelectedChar();
    const reqPid = cur ? cur.playerId : "";
    const reqApi = cur ? getActiveApiBase() : "";
    const reqKey = cur ? charKey(cur) : "";
    const tb = $("history-tbody");
    if (!cur || !state.payToken) return false;
    if (tb) {
      tb.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:22px;">Đang tải lịch sử nạp...</td></tr>';
    }
    try {
      const res = await apiFetchAt(reqApi, `/api/pay/history?playerId=${encodeURIComponent(reqPid)}`);
      const nowCur = getSelectedChar();
      if (!nowCur || charKey(nowCur) !== reqKey) return false;
      if (res.character) {
        nowCur.diamond = res.character.diamond;
        nowCur.vip = res.character.vip;
        nowCur.firstUsedProducts = res.character.firstUsedProducts || nowCur.firstUsedProducts;
        syncSessionStorage();
        renderCharBar();
        renderPackages();
      }
      const rows = res.history || [];
      if (!tb) return true;
      if (!rows.length) {
        tb.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:22px;">Chưa có giao dịch nạp nào.</td></tr>';
        return true;
      }
      tb.innerHTML = rows
        .map((r) => {
          let st = '<span class="badge badge-warn">Chờ CK</span>';
          if (r.Status === 1) st = '<span class="badge badge-ok">Thành công</span>';
          else if (r.Status === -1) st = '<span class="badge badge-hot">Đã hủy</span>';
          else if (r.Status === -2) st = '<span class="badge badge-hot">Hết hạn</span>';
          const act =
            r.Status === 0 && r.PayCode
              ? `<button type="button" class="btn btn-gold btn-sm" data-open-order="${escHtml(r.PayCode)}" data-order-api="${escHtml(reqApi)}" data-order-key="${escHtml(reqKey)}">Mở QR</button>`
              : `<span style="color:var(--text-muted);font-size:12px;">${escHtml(r.Provider ? r.Provider.toUpperCase() : "—")}</span>`;
          return `
            <tr>
              <td><strong style="font-family:monospace;color:var(--gold-soft);">${escHtml(r.PayCode || r.OrderId)}</strong></td>
              <td>${escHtml(r.ProductLabel || "Gói Nạp")}</td>
              <td style="font-weight:700;">${fmtVnd(r.AmountVnd)}</td>
              <td style="color:#7dd3fc;font-weight:700;">${Number(r.TotalDiamond) > 0 ? `+${fmtNum(r.TotalDiamond)} KC` : "—"}</td>
              <td>${st}</td>
              <td>${act}</td>
            </tr>`;
        })
        .join("");
      return true;
    } catch (e) {
      const nowCur = getSelectedChar();
      if (!nowCur || charKey(nowCur) !== reqKey) return false;
      if (tb) {
        tb.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#fca5a5;padding:22px;">${escHtml(e.message || "Lỗi tải lịch sử")}</td></tr>`;
      }
      toast("Lỗi tải lịch sử: " + e.message, "err");
      return false;
    }
  }

  function drawQrCanvas(canvas, qrMatrix) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    if (!qrMatrix || !Array.isArray(qrMatrix.rows) || !qrMatrix.rows.length) return false;
    const n = qrMatrix.size || qrMatrix.rows.length;
    const quiet = 3;
    const cell = Math.floor(Math.min(W, H) / (n + quiet * 2));
    const totalPx = cell * (n + quiet * 2);
    const ox = Math.floor((W - totalPx) / 2) + quiet * cell;
    const oy = Math.floor((H - totalPx) / 2) + quiet * cell;
    ctx.fillStyle = "#111111";
    for (let r = 0; r < n; r++) {
      const row = qrMatrix.rows[r];
      for (let c = 0; c < n; c++) {
        if (row[c] === "1") ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
      }
    }
    return true;
  }

  function updateCheckoutStatusUi(order) {
    const banner = $("ck-status");
    if (!banner) return;
    banner.classList.remove("paid", "err");
    if (order.Status === 1) {
      banner.classList.add("paid");
      if (order.IsBattlePass && !order.BattlePassFallback) banner.innerHTML = `✓ <span>THÀNH CÔNG! Đã mở <strong>${escHtml(order.ProductLabel || "Chiến Lệnh Cao Cấp")}</strong> cho nhân vật ${escHtml(order.PlayerName || "")}!</span>`;
      else banner.innerHTML = `✓ <span>NẠP THÀNH CÔNG! Đã cộng <strong>+${fmtNum(order.TotalDiamond)} Kim Cương</strong> (VIP ${fmtNum(
        order.CurrentVip ?? order.VipAfter ?? 0
      )}) vào nhân vật ${escHtml(order.PlayerName || "")}!</span>`;
      if ($("qr-timer")) $("qr-timer").textContent = "GIAO DỊCH HOÀN TẤT";
      stopTimers();
    } else if (order.Status === -1) {
      banner.classList.add("err");
      banner.innerHTML = `✕ <span>Đơn nạp đã bị hủy. ${escHtml(order.ReconcileNote || "")}</span>`;
      stopTimers();
    } else if (order.Status === -2) {
      banner.classList.add("err");
      banner.innerHTML = "⏱ <span>Đơn đã hết hạn. Vui lòng tạo đơn mới!</span>";
      if ($("qr-timer")) $("qr-timer").textContent = "ĐƠN ĐÃ HẾT HẠN";
      stopTimers();
    } else if (order.ReconcileNote) {
      banner.classList.add("err");
      banner.innerHTML = `⚠ <span>${escHtml(order.ReconcileNote)}</span>`;
    } else {
      banner.innerHTML = "⏳ <span>Đang chờ bạn chuyển khoản VietQR... Tự động cộng KC sau 2–5 giây!</span>";
    }
  }

  function renderOrderCheckout(order) {
    stopTimers();
    state.checkoutSeq += 1;
    state.currentOrder = order;
    showView("checkout");

    if ($("qr-order-title")) $("qr-order-title").textContent = `Thanh Toán Đơn ${order.PayCode || order.OrderId}`;
    if ($("ck-player")) $("ck-player").textContent = `${order.PlayerName || "---"} (S${order.ServerId || 1})`;
    if ($("ck-pack")) {
      if (order.IsBattlePass) $("ck-pack").textContent = order.ProductLabel || "Chiến Lệnh Cao Cấp";
      else $("ck-pack").textContent = `${order.ProductLabel || "Gói nạp"} (+${fmtNum(order.TotalDiamond)} KC${
        order.IsFirstDouble ? " · x2" : ""
      })`;
    }
    if ($("ck-bank")) $("ck-bank").textContent = order.BankName || order.BankCode || "Chưa cấu hình";
    if ($("ck-acc")) $("ck-acc").textContent = order.AccountNo || "---";
    if ($("ck-owner")) $("ck-owner").textContent = order.AccountName || "---";
    if ($("ck-amount")) {
      $("ck-amount").textContent = fmtVnd(order.AmountVnd);
      $("ck-amount").dataset.raw = String(order.AmountVnd || 0);
    }
    if ($("ck-memo")) $("ck-memo").textContent = order.PayCode || order.OrderId;

    const hasQr = order.QrMatrix && Array.isArray(order.QrMatrix.rows) && order.QrMatrix.rows.length > 0;
    const canvas = $("qr-canvas");
    if (hasQr && canvas) {
      canvas.classList.remove("hidden");
      $("qr-missing-msg")?.classList.add("hidden");
      drawQrCanvas(canvas, order.QrMatrix);
      if ($("btn-save-qr")) $("btn-save-qr").disabled = false;
    } else {
      canvas?.classList.add("hidden");
      if ($("qr-missing-msg")) {
        $("qr-missing-msg").classList.remove("hidden");
        $("qr-missing-msg").textContent = "Admin chưa cấu hình Số Tài Khoản ngân hàng nhận VietQR trong trang quản trị.";
      }
      if ($("btn-save-qr")) $("btn-save-qr").disabled = true;
    }

    const payosBtn = $("btn-payos-link");
    if (payosBtn) {
      if (order.CheckoutUrl) {
        payosBtn.href = order.CheckoutUrl;
        payosBtn.classList.remove("hidden");
      } else {
        payosBtn.classList.add("hidden");
      }
    }

    $("btn-back-shop")?.classList.toggle("hidden", !state.payToken);
    updateCheckoutStatusUi(order);

    if (order.Status === 0) {
      const expireAt = Number(order.ExpireAt || 0);
      const updateClock = () => {
        const left = Math.max(0, expireAt - Math.floor(Date.now() / 1000));
        const mm = String(Math.floor(left / 60)).padStart(2, "0");
        const ss = String(left % 60).padStart(2, "0");
        if ($("qr-timer")) {
          $("qr-timer").textContent = left > 0 ? `Hiệu lực: ${mm}:${ss}` : "Đang xác minh trạng thái...";
        }
        // Never synthesize Status=-2 purely from device clock — keep polling until server returns terminal status
      };
      updateClock();
      state.tickTimer = setInterval(updateClock, 1000);
      state.pollTimer = setInterval(() => pollOrderStatus(false), 3000);
    }
  }

  let _pollInFlight = false;
  let _pollAbortCtrl = null;
  let _pollSeq = 0;
  async function pollOrderStatus(isManual) {
    const ord = state.currentOrder;
    if (!ord) return;
    const reqOrderId = ord.OrderId;
    const reqSeq = state.checkoutSeq;
    if (_pollInFlight && _pollSeq === reqSeq) {
      if (isManual) toast("Đang kiểm tra giao dịch, vui lòng đợi giây lát...");
      return;
    }
    if (_pollAbortCtrl) {
      try { _pollAbortCtrl.abort(); } catch {}
      _pollAbortCtrl = null;
    }
    const code = ord.PayCode || ord.OrderId;
    if (!code) return;
    const reqApi = state.currentOrderApi || getActiveApiBase();
    const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), 12000) : null;
    _pollAbortCtrl = ac;
    _pollInFlight = true;
    _pollSeq = reqSeq;
    try {
      const res = await apiFetchAt(reqApi, `/api/pay/order/${encodeURIComponent(code)}`, {
        public: true,
        ...(ac ? { signal: ac.signal } : {}),
      });
      if (state.checkoutSeq !== reqSeq || !state.currentOrder || state.currentOrder.OrderId !== reqOrderId) return;
      if (res.order) {
        // Never allow a stale pending response to regress an already confirmed order
        if (state.currentOrder.Status === 1 && res.order.Status !== 1) return;
        state.currentOrder = Object.assign({}, state.currentOrder, res.order, { QrMatrix: res.order.QrMatrix || state.currentOrder.QrMatrix });
        updateCheckoutStatusUi(state.currentOrder);
        if (res.order.Status === 1) {
          toast(res.order.IsBattlePass && !res.order.BattlePassFallback ? "Đã mở Chiến Lệnh Cao Cấp!" : `Nạp thành công +${fmtNum(res.order.TotalDiamond)} Kim Cương!`, "ok");
          if (state.payToken) loadHistory();
        } else if (isManual) {
          toast(res.order.ReconcileNote || "Chưa nhận được giao dịch — hệ thống tự kiểm tra mỗi 3 giây!");
        }
      }
    } catch (e) {
      if (state.checkoutSeq === reqSeq && isManual && e?.name !== "AbortError") {
        toast("Lỗi kiểm tra: " + e.message, "err");
      }
    } finally {
      if (timer) clearTimeout(timer);
      if (_pollAbortCtrl === ac) _pollAbortCtrl = null;
      if (_pollSeq === reqSeq) _pollInFlight = false;
    }
  }

  function wire() {
    $("login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("btn-login");
      if (btn) {
        btn.disabled = true;
        btn.textContent = "Đang đăng nhập tất cả máy chủ...";
      }
      try {
        state.clusters = await P.discoverClusters();
        const acc = ($("inp-acc")?.value || "").trim();
        const pwd = $("inp-pwd")?.value || "";
        const settled = await Promise.allSettled(
          state.clusters.map(async (cl) => ({
            cl,
            res: await apiFetchAt(cl.apiUrl, "/api/pay/login", { method: "POST", body: { account: acc, password: pwd } }),
          }))
        );
        const okHits = settled.filter((s) => s.status === "fulfilled").map((s) => s.value);
        if (!okHits.length) {
          const firstErr = settled.find((s) => s.status === "rejected")?.reason?.message || "Sai tài khoản hoặc mật khẩu!";
          throw new Error(firstErr);
        }
        const mergedChars = [];
        const seenDedupe = new Set();
        const clusterTokens = {};
        const configsByApi = {};
        let pickedCfg = null;
        for (const { cl, res } of okHits) {
          const cleanApi = normApi(cl.apiUrl);
          clusterTokens[cleanApi] = res.payToken;
          if (res.config) {
            configsByApi[cleanApi] = res.config;
            if (!pickedCfg || (res.config.bankConfigured && !pickedCfg.bankConfigured)) pickedCfg = res.config;
          }
          for (const ch of res.characters || []) {
            const item = Object.assign({}, ch, { apiUrl: cleanApi, clusterName: cl.name });
            const key = charDedupeKey(item);
            if (seenDedupe.has(key)) continue;
            seenDedupe.add(key);
            mergedChars.push(item);
          }
        }
        mergedChars.sort((a, b) => (a.serverId - b.serverId) || (b.lv - a.lv));
        state.clusterTokens = clusterTokens;
        state.configsByApi = configsByApi;
        state.payToken = okHits[0].res.payToken;
        state.account = okHits[0].res.account || acc;
        state.accountId = okHits[0].res.accountId || "";
        state.characters = mergedChars;
        state.selectedPlayerId = mergedChars[0]?.playerId || "";
        state.selectedCharKey = mergedChars[0] ? charKey(mergedChars[0]) : "";
        state.config = pickedCfg || okHits[0].res.config;
        syncSessionStorage();
        renderCharBar();
        renderPackages();
        showView("shop");
        loadHistory();
        toast(`Đăng nhập thành công! Tìm thấy ${mergedChars.length} nhân vật.`, "ok");
      } catch (err) {
        toast(err.message, "err");
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Đăng Nhập & Chọn Gói Nạp";
        }
      }
    });

    document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = $(btn.dataset.togglePw);
        if (!inp) return;
        const showing = inp.type === "text";
        inp.type = showing ? "password" : "text";
        btn.textContent = showing ? "Hiện" : "Ẩn";
      });
    });

    $("btn-nap-logout")?.addEventListener("click", () => {
      stopTimers();
      state.checkoutSeq += 1;
      state.payToken = "";
      state.clusterTokens = {};
      state.configsByApi = {};
      state.account = "";
      state.characters = [];
      state.selectedPlayerId = "";
      state.selectedCharKey = "";
      state.currentOrder = null;
      syncSessionStorage();
      showView("login");
      toast("Đã đăng xuất tài khoản.");
    });

    $("sel-char")?.addEventListener("change", async () => {
      state.selectedCharKey = $("sel-char").value;
      const cur = getSelectedChar();
      state.selectedPlayerId = cur?.playerId || "";
      syncSessionStorage();
      renderCharBar();
      await ensureActiveClusterConfig();
      renderPackages();
      loadHistory();
    });

    $("btn-refresh-char")?.addEventListener("click", async () => {
      const ok = await loadHistory();
      if (ok) toast("Đã cập nhật số dư nhân vật!", "ok");
    });

    $("btn-reload-history")?.addEventListener("click", () => loadHistory());

    document.querySelectorAll("[data-nap-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        document.querySelectorAll("[data-nap-tab]").forEach((x) => x.classList.toggle("active", x === b));
        const tab = b.dataset.napTab;
        $("pane-diamonds")?.classList.toggle("hidden", tab !== "diamonds");
        $("pane-cards")?.classList.toggle("hidden", tab !== "cards");
        $("pane-history")?.classList.toggle("hidden", tab !== "history");
        if (tab === "history") loadHistory();
      });
    });

    document.addEventListener("click", async (e) => {
      const buyProd = e.target.closest("[data-buy-prod]");
      const buyCard = e.target.closest("[data-buy-card]");
      const openOrder = e.target.closest("[data-open-order]");
      const copyBtn = e.target.closest("[data-copy]");

      if (copyBtn) {
        const targetId = copyBtn.dataset.copy;
        const val = targetId === "ck-amount-raw" ? ($("ck-amount")?.dataset.raw || "") : ($(targetId)?.textContent || "");
        if (val) {
          try {
            await navigator.clipboard.writeText(val);
            toast("Đã sao chép: " + val, "ok");
          } catch {
            toast("Nội dung: " + val);
          }
        }
        return;
      }

      if (openOrder) {
        const code = openOrder.dataset.openOrder;
        const rowApi = normApi(openOrder.dataset.orderApi || getActiveApiBase());
        const rowKey = openOrder.dataset.orderKey || "";
        const curBefore = getSelectedChar();
        const curKeyBefore = curBefore ? charKey(curBefore) : "";
        if (rowKey && curKeyBefore && rowKey !== curKeyBefore) return;
        try {
          const res = await apiFetchAt(rowApi, `/api/pay/order/${encodeURIComponent(code)}`, { public: true });
          const curAfter = getSelectedChar();
          if (rowKey && curAfter && charKey(curAfter) !== rowKey) return;
          state.currentOrderApi = rowApi;
          renderOrderCheckout(res.order);
        } catch (err) {
          toast(err.message, "err");
        }
        return;
      }

      if (buyProd || buyCard) {
        const cur = getSelectedChar();
        if (!cur) return toast("Tài khoản chưa có nhân vật! Vào game tạo nhân vật trước nhé.", "err");
        const orderApi = getActiveApiBase();
        const btn = buyProd || buyCard;
        const oldTxt = btn.textContent;
        btn.disabled = true;
        btn.textContent = "Đang tạo QR...";
        try {
          const body = buyProd
            ? { playerId: cur.playerId, productId: buyProd.dataset.buyProd }
            : { playerId: cur.playerId, cardId: Number(buyCard.dataset.buyCard) };
          const res = await apiFetchAt(orderApi, "/api/pay/create-order", { method: "POST", body });
          state.currentOrderApi = orderApi;
          renderOrderCheckout(res.order);
        } catch (err) {
          toast(err.message, "err");
        } finally {
          btn.disabled = false;
          btn.textContent = oldTxt;
        }
      }
    });

    $("btn-back-shop")?.addEventListener("click", () => {
      stopTimers();
      state.checkoutSeq += 1;
      state.currentOrder = null;
      showView("shop");
      loadHistory();
    });

    $("btn-check-now")?.addEventListener("click", () => pollOrderStatus(true));

    $("btn-save-qr")?.addEventListener("click", () => {
      const ord = state.currentOrder;
      if (!ord) return;
      const canvas = $("qr-canvas");
      try {
        const a = document.createElement("a");
        a.href = canvas.toDataURL("image/png");
        a.download = `VietQR_${ord.PayCode || "InuYasha"}.png`;
        a.click();
        toast("Đã tải ảnh mã VietQR về máy!", "ok");
      } catch {
        if (ord.QrImageUrl) window.open(ord.QrImageUrl, "_blank");
      }
    });
  }

  async function boot() {
    wire();
    apiFetchAt(PRIMARY_API, "/api/pay/config", { public: true })
      .then(({ config }) => renderPublicPricing(config))
      .catch(() => {
        $("nap-pricing-status").textContent = "Chưa tải được bảng giá và mốc VIP. Vui lòng tải lại trang.";
      });

    state.clusters = await P.discoverClusters();
    const deepOrder = (qs.get("order") || "").trim();

    const saved = P.readSession();
    if (saved && saved.payToken) {
      state.payToken = saved.payToken;
      state.clusterTokens = saved.clusterTokens || {};
      state.configsByApi = saved.configsByApi || {};
      state.account = saved.account || "";
      state.accountId = saved.accountId || "";
      state.profile = saved.profile || { email: "", phone: "" };
      state.characters = saved.characters || [];
      state.selectedPlayerId = saved.selectedPlayerId || state.characters[0]?.playerId || "";
      state.selectedCharKey = saved.selectedCharKey || (state.characters[0] ? charKey(state.characters[0]) : "");
      state.config = saved.config || null;
    }

    if (deepOrder) {
      let found = null;
      let foundApi = PRIMARY_API;
      for (const cl of state.clusters) {
        try {
          const res = await apiFetchAt(cl.apiUrl, `/api/pay/order/${encodeURIComponent(deepOrder)}`, { public: true });
          if (res?.order) {
            found = res.order;
            foundApi = normApi(cl.apiUrl);
            break;
          }
        } catch {}
      }
      if (found) {
        state.currentOrderApi = foundApi;
        renderOrderCheckout(found);
        return;
      }
      toast("Không tìm thấy đơn " + deepOrder, "err");
    }

    if (state.payToken) {
      const issuedApis = new Set(Object.keys(state.clusterTokens || {}).map((a) => normApi(a)).filter(Boolean));
      const meHits = await Promise.all(
        state.clusters.map(async (cl) => {
          const cleanApi = normApi(cl.apiUrl);
          const tok = state.clusterTokens[cleanApi] || state.payToken;
          if (!tok) return null;
          const r = await P.fetchJson(cleanApi, "/api/portal/me", {
            headers: { Authorization: "Bearer " + tok },
            timeoutMs: 8000,
          });
          return { cleanApi, tok, cl, r };
        })
      );
      const validHits = meHits.filter(Boolean);
      const okMe = validHits.filter((h) => h.r.ok && h.r.data?.ok);
      for (const h of validHits) {
        if (h.r.status === 401 && state.clusterTokens[h.cleanApi]) {
          delete state.clusterTokens[h.cleanApi];
        }
      }
      if (!okMe.length) {
        const issuedChecks = validHits.filter((h) => issuedApis.has(h.cleanApi));
        const allRejected =
          (issuedChecks.length > 0 && issuedChecks.every((h) => h.r.status === 401)) ||
          (issuedChecks.length === 0 && validHits.length > 0 && validHits.every((h) => h.r.status === 401));
        if (allRejected) {
          state.payToken = "";
          state.clusterTokens = {};
          state.characters = [];
          syncSessionStorage();
          showView("login");
          toast("Phiên đăng nhập nạp tiền đã hết hạn, vui lòng đăng nhập lại!", "err");
          return;
        }
      } else {
        const okApiSet = new Set(okMe.map((h) => h.cleanApi));
        const failedApis = validHits.filter((h) => !okApiSet.has(h.cleanApi) && h.r.status !== 401).map((h) => h.cleanApi);
        const mergedChars = [];
        const seenDedupe = new Set();

        // 1) Thêm nhân vật mới (fresh) từ các API thành công TRƯỚC
        for (const h of okMe) {
          if (h.r.data.accountExists === false) {
            if (state.clusterTokens[h.cleanApi]) delete state.clusterTokens[h.cleanApi];
          } else if (!state.clusterTokens[h.cleanApi]) {
            state.clusterTokens[h.cleanApi] = h.tok;
          }
          if (h.r.data.config) {
            state.configsByApi[h.cleanApi] = h.r.data.config;
            if (!state.config || (h.r.data.config.bankConfigured && !state.config.bankConfigured)) {
              state.config = h.r.data.config;
            }
          }
          for (const ch of Array.isArray(h.r.data.characters) ? h.r.data.characters : []) {
            const item = Object.assign({}, ch, { apiUrl: h.cleanApi, clusterName: h.cl.name });
            const key = charDedupeKey(item);
            if (seenDedupe.has(key)) continue;
            seenDedupe.add(key);
            mergedChars.push(item);
          }
        }

        // 2) Sau đó mới thêm nhân vật cũ (stale) từ các API thất bại
        for (const oldCh of state.characters || []) {
          const oldApi = normApi(oldCh.apiUrl || "");
          if (oldApi && failedApis.includes(oldApi)) {
            const key = charDedupeKey(oldCh);
            if (!seenDedupe.has(key)) {
              seenDedupe.add(key);
              mergedChars.push(oldCh);
            }
          }
        }

        mergedChars.sort((a, b) => (a.serverId - b.serverId) || (b.lv - a.lv));
        state.characters = mergedChars;

        // Giữ đúng nhân vật đang chọn (serverId + playerId) dù địa chỉ máy chủ của dòng đó đã bị gộp
        const [, prevSid, prevPid] = String(state.selectedCharKey || "").split("|");
        const curSel =
          state.characters.find((c) => charKey(c) === state.selectedCharKey) ||
          state.characters.find((c) => charDedupeKey(c) === `${Number(prevSid || 0)}|${prevPid || ""}`) ||
          getSelectedChar();
        state.selectedPlayerId = curSel?.playerId || "";
        state.selectedCharKey = curSel ? charKey(curSel) : "";
        syncSessionStorage();
      }
      await ensureActiveClusterConfig();
      renderCharBar();
      renderPackages();
      showView("shop");
      loadHistory();
    } else {
      showView("login");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
