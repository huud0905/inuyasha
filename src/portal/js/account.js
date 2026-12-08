/* ==========================================================================
   InuYasha Portal — Account Center Controller (src/portal/js/account.js)
   Powers /tai-khoan: Login, Register, Overview KPIs, Security Meter,
   Characters (S1/S2/S3), Giftcode Redeem, Profile/Password, Recharge History
   ========================================================================== */
(function () {
  "use strict";

  const P = window.InuPortal;
  const { $, normApi, escHtml, fmtNum, fmtVnd, fmtTs, toast, fetchJson } = P;

  const state = {
    clusters: [],
    sess: null,
    forgotHits: [], // [{ apiUrl, account, mode, resetToken }]
    regOtpTimer: null,
    regOtpLeft: 0,
  };

  function getTokenForApi(apiUrl) {
    const clean = normApi(apiUrl);
    return state.sess?.clusterTokens?.[clean] || state.sess?.payToken || "";
  }

  function findCharById(pid) {
    return (state.sess?.characters || []).find((c) => String(c.playerId) === String(pid)) || null;
  }

  function persistSess() {
    P.writeSession(state.sess);
  }

  function renderAccountOverview() {
    const sess = state.sess;
    if (!sess) return;
    const chars = sess.characters || [];
    const totalFap = chars.reduce((s, c) => s + Number(c.fap || 0), 0);
    const totalDiamond = chars.reduce((s, c) => s + Number(c.diamond || 0), 0);
    const maxVip = chars.reduce((m, c) => Math.max(m, Number(c.vip || 0)), 0);
    const serverSet = new Set(chars.map((c) => `S${c.serverId}`));

    if ($("tab-char-badge")) $("tab-char-badge").textContent = String(chars.length);
    if ($("ov-kpi-chars")) $("ov-kpi-chars").textContent = String(chars.length);
    if ($("ov-kpi-servers")) {
      $("ov-kpi-servers").textContent = serverSet.size
        ? "Đang chơi tại " + Array.from(serverSet).join(", ")
        : "Chưa tạo nhân vật";
    }
    if ($("ov-kpi-fap")) $("ov-kpi-fap").textContent = fmtNum(totalFap);
    if ($("ov-kpi-diamond")) $("ov-kpi-diamond").textContent = fmtNum(totalDiamond);
    if ($("ov-kpi-vip")) $("ov-kpi-vip").textContent = `VIP cao nhất: VIP ${maxVip}`;

    const hasChar = chars.length > 0;
    const hasEmail = Boolean(sess.profile?.email);
    const hasPhone = Boolean(sess.profile?.phone);
    const score = 25 + (hasChar ? 25 : 0) + (hasEmail ? 25 : 0) + (hasPhone ? 25 : 0);

    if ($("ov-kpi-sec-pct")) $("ov-kpi-sec-pct").textContent = score + "%";
    if ($("ov-sec-fill")) $("ov-sec-fill").style.width = score + "%";
    if ($("ov-kpi-sec-label")) {
      $("ov-kpi-sec-label").textContent = score >= 100 ? "An Toàn Tối Đa" : score >= 75 ? "Khá Tốt" : "Nên liên kết Email & SĐT";
    }
    if ($("ov-sec-badge")) {
      $("ov-sec-badge").textContent = score >= 100 ? "Tối Đa" : score >= 75 ? "Tốt" : "Cơ Bản";
      $("ov-sec-badge").className = "badge " + (score >= 100 ? "badge-ok" : score >= 75 ? "badge-new" : "badge-warn");
    }

    const setCheck = (id, ok, yesText, noText) => {
      const el = $(id);
      if (!el) return;
      el.textContent = ok ? yesText : noText;
      el.className = "badge " + (ok ? "badge-ok" : "badge-warn");
    };
    setCheck("chk-char", hasChar, `${chars.length} NV`, "Chưa có");
    setCheck("chk-email", hasEmail, "Đã gắn", "Chưa gắn");
    setCheck("chk-phone", hasPhone, "Đã gắn", "Chưa gắn");

    if ($("sec-info-account")) $("sec-info-account").textContent = sess.account || "---";
    if ($("sec-info-id")) $("sec-info-id").textContent = sess.accountId || sess.profile?.accountId || "---";
    if ($("sec-info-login")) {
      $("sec-info-login").textContent = sess.profile?.lastLoginAt ? fmtTs(sess.profile.lastLoginAt) : "Vừa đăng nhập";
    }
  }

  function renderCharactersGrid() {
    const grid = $("dash-chars-grid");
    if (!grid || !state.sess) return;
    const chars = state.sess.characters || [];
    if (!chars.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          Tài khoản <strong>${escHtml(state.sess.account)}</strong> chưa tạo nhân vật trên cụm S1/S2/S3.<br>
          <a class="btn btn-crimson btn-sm" href="/play.html" style="margin-top:12px;">Vào Game Tạo Nhân Vật Ngay</a>
        </div>`;
      return;
    }

    grid.innerHTML = chars
      .map((c) => {
        const sLabel = c.serverName || `S${c.serverId}`;
        return `
          <article class="char-card">
            <div class="char-top">
              <div>
                <div class="char-name">${escHtml(c.playerName)}</div>
                <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">ID: ${escHtml(c.playerId)}</div>
              </div>
              <span class="badge badge-shikon">${escHtml(sLabel)}</span>
            </div>
            <div class="char-stats">
              <div class="char-stat">Cấp Độ / VIP<strong>Lv.${fmtNum(c.lv)} • VIP ${fmtNum(c.vip)}</strong></div>
              <div class="char-stat">Lực Chiến<strong>${fmtNum(c.fap)}</strong></div>
              <div class="char-stat">Kim Cương<strong>${fmtNum(c.diamond)}</strong></div>
              <div class="char-stat">Bạc (Gold)<strong>${fmtNum(c.gold)}</strong></div>
            </div>
            <div class="char-actions">
              <button type="button" class="btn btn-gold btn-sm" data-char-topup="${escHtml(c.playerId)}">Nạp VietQR</button>
              <button type="button" class="btn btn-ghost btn-sm" data-char-gc="${escHtml(c.playerId)}">Nhập Code</button>
            </div>
          </article>`;
      })
      .join("");

    grid.querySelectorAll("[data-char-topup]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sess.selectedPlayerId = btn.dataset.charTopup || "";
        persistSess();
        location.href = "/nap.html";
      });
    });

    grid.querySelectorAll("[data-char-gc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.charGc || "";
        state.sess.selectedPlayerId = pid;
        if ($("gc-char-select")) $("gc-char-select").value = pid;
        switchDashTab("giftcode");
        $("gc-code-input")?.focus();
      });
    });
  }

  function populateCharSelects() {
    const chars = state.sess?.characters || [];
    const opts = chars.length
      ? chars
          .map(
            (c) =>
              `<option value="${escHtml(c.playerId)}">[${escHtml(c.serverName || "S" + c.serverId)}] ${escHtml(
                c.playerName
              )} — Lv.${fmtNum(c.lv)} (VIP ${fmtNum(c.vip)})</option>`
          )
          .join("")
      : '<option value="">(Chưa có nhân vật)</option>';

    for (const id of ["gc-char-select", "hist-char-select"]) {
      const sel = $(id);
      if (!sel) continue;
      sel.innerHTML = opts;
      if (state.sess?.selectedPlayerId && chars.some((c) => c.playerId === state.sess.selectedPlayerId)) {
        sel.value = state.sess.selectedPlayerId;
      }
    }
  }

  function renderUI() {
    const guest = $("acc-guest-view");
    const dash = $("acc-dashboard-view");
    const sess = state.sess;

    if (!sess || !sess.payToken) {
      guest?.classList.remove("hidden");
      dash?.classList.add("hidden");
      return;
    }

    guest?.classList.add("hidden");
    dash?.classList.remove("hidden");

    const initial = (sess.account || "I").trim().charAt(0).toUpperCase();
    if ($("dash-avatar")) $("dash-avatar").textContent = initial;
    if ($("dash-username")) $("dash-username").textContent = sess.account || "Chiến Binh";
    if ($("dash-char-count")) $("dash-char-count").textContent = `${(sess.characters || []).length} nhân vật`;

    const parts = [];
    if (sess.profile?.email) parts.push("Email: " + sess.profile.email);
    if (sess.profile?.phone) parts.push("SĐT: " + sess.profile.phone);
    if ($("dash-email-phone")) {
      $("dash-email-phone").textContent = parts.length ? parts.join(" • ") : "Chưa liên kết Email / SĐT";
    }

    if ($("prof-email")) $("prof-email").value = sess.profile?.email || "";
    if ($("prof-phone")) $("prof-phone").value = sess.profile?.phone || "";

    renderAccountOverview();
    renderCharactersGrid();
    populateCharSelects();
  }

  function switchDashTab(tabName) {
    const valid = ["overview", "chars", "giftcode", "security", "history"].includes(tabName) ? tabName : "overview";
    document.querySelectorAll("[data-dash-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.dashTab === valid);
    });
    for (const p of ["overview", "chars", "giftcode", "security", "history"]) {
      const el = $("dash-panel-" + p);
      if (el) el.classList.toggle("hidden", p !== valid);
    }
    if (valid === "history") loadRechargeHistory();
  }

  async function handleLoginSubmit(ev) {
    ev.preventDefault();
    const acc = ($("login-account")?.value || "").trim();
    const pwd = ($("login-password")?.value || "").trim();
    if (!acc || !pwd) return toast("Vui lòng nhập đầy đủ tài khoản và mật khẩu!", "err");

    const btn = $("btn-login-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang xác thực trên S1 / S2 / S3...";
    }

    try {
      const clusters = state.clusters.length ? state.clusters : await P.discoverClusters();
      state.clusters = clusters;
      const hits = await Promise.all(
        clusters.map(async (cl) => ({
          cluster: cl,
          res: await fetchJson(cl.apiUrl, "/api/portal/login", {
            method: "POST",
            body: { account: acc, password: pwd },
            timeoutMs: 12000,
          }),
        }))
      );

      const okHits = hits.filter((h) => h.res.ok && h.res.data?.ok && h.res.data?.payToken);
      if (!okHits.length) {
        const firstErr =
          hits.find((h) => h.res.status === 401)?.res.data?.error ||
          hits.find((h) => h.res.data?.error)?.res.data?.error ||
          "Sai tài khoản hoặc mật khẩu!";
        return toast(firstErr, "err");
      }

      const clusterTokens = {};
      const mergedChars = [];
      const seen = new Set();
      let pickedCfg = null;
      let mergedProfile = { email: "", phone: "", createdAt: 0, lastLoginAt: 0 };

      for (const h of okHits) {
        const api = normApi(h.cluster.apiUrl);
        clusterTokens[api] = h.res.data.payToken;
        if (!pickedCfg || (h.res.data.config?.accountNo && !pickedCfg.accountNo)) {
          pickedCfg = h.res.data.config || pickedCfg;
        }
        const pf = h.res.data.profile || {};
        if (pf.email && !mergedProfile.email) mergedProfile.email = pf.email;
        if (pf.phone && !mergedProfile.phone) mergedProfile.phone = pf.phone;
        if (pf.createdAt && (!mergedProfile.createdAt || pf.createdAt < mergedProfile.createdAt)) mergedProfile.createdAt = pf.createdAt;
        if (pf.lastLoginAt && pf.lastLoginAt > mergedProfile.lastLoginAt) mergedProfile.lastLoginAt = pf.lastLoginAt;
        for (const ch of Array.isArray(h.res.data.characters) ? h.res.data.characters : []) {
          const k = `${ch.serverId}:${ch.playerId}`;
          if (seen.has(k)) continue;
          seen.add(k);
          mergedChars.push(Object.assign({}, ch, { apiUrl: api }));
        }
      }

      mergedChars.sort((a, b) => (a.serverId - b.serverId) || (b.lv - a.lv));
      state.sess = {
        payToken: okHits[0].res.data.payToken,
        clusterTokens,
        account: okHits[0].res.data.account || acc,
        accountId: okHits[0].res.data.accountId || "",
        profile: mergedProfile,
        characters: mergedChars,
        selectedPlayerId: mergedChars[0]?.playerId || "",
        config: pickedCfg || okHits[0].res.data.config || null,
      };
      persistSess();
      renderUI();
      $("login-password").value = "";
      toast(`Đăng nhập thành công! Tìm thấy ${mergedChars.length} nhân vật.`, "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Đăng Nhập Quản Lý Tài Khoản";
      }
    }
  }

  function startRegOtpCooldown(seconds = 60) {
    if (state.regOtpTimer) clearInterval(state.regOtpTimer);
    state.regOtpLeft = Math.max(1, Number(seconds) || 60);
    const btn = $("btn-reg-send-otp");
    const tick = () => {
      if (!btn) return;
      if (state.regOtpLeft > 0) {
        btn.disabled = true;
        btn.textContent = `Gửi lại (${state.regOtpLeft}s)`;
      } else {
        btn.disabled = false;
        btn.textContent = "Gửi Mã OTP";
        clearInterval(state.regOtpTimer);
        state.regOtpTimer = null;
      }
    };
    tick();
    state.regOtpTimer = setInterval(() => {
      state.regOtpLeft = Math.max(0, state.regOtpLeft - 1);
      tick();
    }, 1000);
  }

  async function handleRegSendOtp() {
    if (state.regOtpLeft > 0) return;
    const acc = ($("reg-account")?.value || "").trim().toLowerCase();
    const email = ($("reg-email")?.value || "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return toast("Vui lòng nhập đúng địa chỉ Email để nhận mã OTP!", "err");
    }
    const btn = $("btn-reg-send-otp");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang gửi...";
    }
    try {
      const clusters = state.clusters.length ? state.clusters : await P.discoverClusters();
      state.clusters = clusters;
      const primary = clusters[0]?.apiUrl || P.DEFAULT_PRIMARY_API;
      const res = await fetchJson(primary, "/api/portal/register/send-otp", {
        method: "POST",
        body: { account: acc || email, email },
        timeoutMs: 15000,
      });
      if (!res.ok || !res.data?.ok) {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Gửi Mã OTP";
        }
        return toast(res.data?.error || "Không thể gửi mã OTP lúc này!", "err");
      }
      if ($("reg-otp-hint")) {
        $("reg-otp-hint").innerHTML = `<span style="color:#86efac;">✓ ${escHtml(res.data.message || "Đã gửi mã OTP 6 số về Email!")}</span>`;
      }
      startRegOtpCooldown(res.data.cooldown || 60);
      $("reg-otp")?.focus();
      toast(res.data.message || "Đã gửi mã OTP 6 số về Email!", "ok");
    } catch {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Gửi Mã OTP";
      }
    }
  }

  async function handleRegisterSubmit(ev) {
    ev.preventDefault();
    const acc = ($("reg-account")?.value || "").trim().toLowerCase();
    const pwd = ($("reg-password")?.value || "").trim();
    const pwd2 = ($("reg-password2")?.value || "").trim();
    const email = ($("reg-email")?.value || "").trim().toLowerCase();
    const otp = ($("reg-otp")?.value || "").replace(/\D+/g, "").trim();
    const phone = ($("reg-phone")?.value || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return toast("Vui lòng nhập đúng địa chỉ Email xác thực!", "err");
    }
    if (otp.length !== 6) {
      return toast("Vui lòng bấm Gửi Mã OTP và nhập đủ 6 chữ số!", "err");
    }
    if (pwd !== pwd2) return toast("Mật khẩu xác nhận không khớp!", "err");

    const btn = $("btn-reg-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang xác thực OTP & tạo tài khoản...";
    }

    try {
      const clusters = state.clusters.length ? state.clusters : await P.discoverClusters();
      state.clusters = clusters;
      const primary = clusters[0]?.apiUrl || P.DEFAULT_PRIMARY_API;
      const res = await fetchJson(primary, "/api/portal/register", {
        method: "POST",
        body: { account: acc, password: pwd, email, otp, phone },
        timeoutMs: 12000,
      });
      if (!res.ok || !res.data?.ok) return toast(res.data?.error || "Đăng ký thất bại!", "err");

      const api = normApi(primary);
      state.sess = {
        payToken: res.data.payToken,
        clusterTokens: { [api]: res.data.payToken },
        account: res.data.account || acc,
        accountId: res.data.accountId || "",
        profile: Object.assign({ email, phone, createdAt: 0, lastLoginAt: 0 }, res.data.profile || {}),
        characters: [],
        selectedPlayerId: "",
        config: res.data.config || null,
      };
      persistSess();
      renderUI();
      $("form-register")?.reset();
      toast("Tạo tài khoản thành công! Nhấn 'Vào Game' để tạo nhân vật.", "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Xác Thực OTP & Tạo Tài Khoản";
      }
    }
  }

  async function refreshSessionMe(silent = false) {
    const initSess = state.sess;
    if (!initSess) return;
    const clusters = state.clusters.length ? state.clusters : await P.discoverClusters();
    if (state.sess !== initSess) return;
    state.clusters = clusters;
    const tokMap = Object.assign({}, initSess.clusterTokens || {});
    const entryMap = new Map();
    for (const [api, tok] of Object.entries(tokMap)) {
      if (api && tok) entryMap.set(normApi(api), tok);
    }
    if (initSess.payToken) {
      for (const cl of clusters) {
        const cleanApi = normApi(cl.apiUrl);
        if (cleanApi && !entryMap.has(cleanApi)) {
          entryMap.set(cleanApi, initSess.payToken);
        }
      }
      if (!entryMap.size) {
        entryMap.set(normApi(clusters[0]?.apiUrl || P.DEFAULT_PRIMARY_API), initSess.payToken);
      }
    }
    const entries = Array.from(entryMap.entries());
    if (!entries.length) return;

    const hits = await Promise.all(
      entries.map(async ([api, tok]) => ({
        api,
        tok,
        res: await fetchJson(api, "/api/portal/me", {
          headers: { Authorization: "Bearer " + tok },
          timeoutMs: 9000,
        }),
      }))
    );

    // Discard stale refresh if user logged out or switched account during await
    if (state.sess !== initSess) return;

    const okHits = hits.filter((h) => h.res.ok && h.res.data?.ok);
    if (!okHits.length) {
      const allAuthRejected = hits.length > 0 && hits.every((h) => h.res.status === 401);
      if (allAuthRejected) {
        state.sess = null;
        P.clearSession();
        renderUI();
        if (!silent) toast("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.", "err");
      }
      return;
    }

    const mergedChars = [];
    const seen = new Set();
    let mergedProfile = Object.assign({ email: "", phone: "", createdAt: 0, lastLoginAt: 0 }, initSess.profile);
    if (!initSess.clusterTokens) initSess.clusterTokens = {};
    for (const h of okHits) {
      if (!initSess.clusterTokens[h.api] && h.tok) {
        initSess.clusterTokens[h.api] = h.tok;
      }
      if (!initSess.accountId && h.res.data.accountId) initSess.accountId = h.res.data.accountId;
      const pf = h.res.data.profile || {};
      if (pf.email) mergedProfile.email = pf.email;
      if (pf.phone) mergedProfile.phone = pf.phone;
      if (pf.lastLoginAt && pf.lastLoginAt > (mergedProfile.lastLoginAt || 0)) mergedProfile.lastLoginAt = pf.lastLoginAt;
      for (const ch of Array.isArray(h.res.data.characters) ? h.res.data.characters : []) {
        const k = `${h.api}:${ch.serverId}:${ch.playerId}`;
        if (seen.has(k)) continue;
        seen.add(k);
        mergedChars.push(Object.assign({}, ch, { apiUrl: h.api }));
      }
    }
    mergedChars.sort((a, b) => (a.serverId - b.serverId) || (b.lv - a.lv));
    initSess.profile = mergedProfile;
    initSess.characters = mergedChars;
    if (!mergedChars.some((c) => c.playerId === initSess.selectedPlayerId)) {
      initSess.selectedPlayerId = mergedChars[0]?.playerId || "";
    }
    persistSess();
    renderUI();
    if (!silent) toast("Đã cập nhật dữ liệu tài khoản mới nhất!", "ok");
  }

  async function handleGiftcodeSubmit(ev) {
    ev.preventDefault();
    const pid = $("gc-char-select")?.value || "";
    const code = ($("gc-code-input")?.value || "").trim().toUpperCase();
    const ch = findCharById(pid);
    if (!ch) return toast("Vui lòng chọn nhân vật hợp lệ (hãy vào game tạo nhân vật trước)!", "err");
    if (!code) return toast("Vui lòng nhập mã Giftcode!", "err");

    const btn = $("btn-gc-submit");
    const box = $("gc-result-box");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang đổi Giftcode...";
    }
    box?.classList.add("hidden");

    try {
      const api = ch.apiUrl || state.clusters[0]?.apiUrl || P.DEFAULT_PRIMARY_API;
      const res = await fetchJson(api, "/api/portal/redeem-giftcode", {
        method: "POST",
        headers: { Authorization: "Bearer " + getTokenForApi(api) },
        body: { playerId: pid, code },
        timeoutMs: 12000,
      });
      if (!res.ok || !res.data?.ok) return toast(res.data?.error || "Không thể đổi mã Giftcode này!", "err");

      toast(res.data.message || "Đổi Giftcode thành công!", "ok");
      $("gc-code-input").value = "";
      if (box) {
        const chips = (Array.isArray(res.data.rewards) ? res.data.rewards : [])
          .map((r) => `<span class="reward-chip">${escHtml(r.name || "Quà")} × ${fmtNum(r.num)}</span>`)
          .join("");
        box.innerHTML = `
          <div style="font-weight:800;color:#86efac;">✓ ${escHtml(res.data.message)}</div>
          <div class="reward-chips">${chips || '<span class="reward-chip">Đã nhận quà thành công</span>'}</div>`;
        box.classList.remove("hidden");
      }
      refreshSessionMe(true);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<svg class="ico"><use href="#i-gift"/></svg>Đổi Giftcode Ngay';
      }
    }
  }

  async function handleProfileSubmit(ev) {
    ev.preventDefault();
    const email = ($("prof-email")?.value || "").trim();
    const phone = ($("prof-phone")?.value || "").trim();
    const entries = Object.entries(state.sess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");

    const btn = $("btn-prof-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang lưu...";
    }
    try {
      const hits = await Promise.all(
        entries.map(([api, tok]) =>
          fetchJson(api, "/api/portal/profile", {
            method: "POST",
            headers: { Authorization: "Bearer " + tok },
            body: { email, phone },
            timeoutMs: 10000,
          })
        )
      );
      const okHit = hits.find((h) => h.ok && h.data?.ok);
      if (!okHit) return toast(hits[0]?.data?.error || "Lưu hồ sơ thất bại!", "err");
      state.sess.profile = Object.assign(state.sess.profile, okHit.data.profile || { email, phone });
      persistSess();
      renderUI();
      toast("Cập nhật Email & SĐT thành công!", "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Lưu Hồ Sơ Bảo Mật";
      }
    }
  }

  async function handleChangePwSubmit(ev) {
    ev.preventDefault();
    const oldPassword = ($("pw-old")?.value || "").trim();
    const newPassword = ($("pw-new")?.value || "").trim();
    const newPassword2 = ($("pw-new2")?.value || "").trim();
    if (newPassword !== newPassword2) return toast("Mật khẩu mới xác nhận không khớp!", "err");
    const entries = Object.entries(state.sess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");

    const btn = $("btn-pw-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang đổi mật khẩu...";
    }
    try {
      const hits = await Promise.all(
        entries.map(([api, tok]) =>
          fetchJson(api, "/api/portal/change-password", {
            method: "POST",
            headers: { Authorization: "Bearer " + tok },
            body: { oldPassword, newPassword },
            timeoutMs: 12000,
          })
        )
      );
      const okCount = hits.filter((h) => h.ok && h.data?.ok).length;
      if (!okCount) return toast(hits[0]?.data?.error || "Đổi mật khẩu thất bại!", "err");
      $("form-change-pw")?.reset();
      updatePwStrength("");
      toast(`Đổi mật khẩu thành công trên ${okCount} cụm máy chủ!`, "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Cập Nhật Mật Khẩu";
      }
    }
  }

  async function loadRechargeHistory() {
    const tbody = $("dash-history-tbody");
    const badge = $("hist-summary-badge");
    const pid = $("hist-char-select")?.value || "";
    const ch = findCharById(pid);
    if (!tbody) return;
    if (!ch) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Tài khoản chưa có nhân vật nào.</td></tr>';
      if (badge) badge.textContent = "0 đơn thành công";
      return;
    }

    tbody.innerHTML =
      '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Đang tải lịch sử nạp...</td></tr>';

    const api = ch.apiUrl || state.clusters[0]?.apiUrl || P.DEFAULT_PRIMARY_API;
    const res = await fetchJson(api, `/api/pay/history?playerId=${encodeURIComponent(pid)}`, {
      headers: { Authorization: "Bearer " + getTokenForApi(api) },
      timeoutMs: 10000,
    });
    if (!res.ok || !res.data?.ok) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#fca5a5;padding:20px;">${escHtml(
        res.data?.error || "Không thể tải lịch sử nạp."
      )}</td></tr>`;
      return;
    }

    const list = Array.isArray(res.data.history) ? res.data.history : [];
    let paidCount = 0;
    let paidTotal = 0;
    const isOrderPaid = (o) => {
      if (o.Status === 1) return true;
      const st = String(o.Status ?? "").toLowerCase();
      return st === "paid" || st === "completed" || st === "fulfilled";
    };
    for (const o of list) {
      if (isOrderPaid(o)) {
        paidCount += 1;
        paidTotal += Number(o.AmountVnd || 0);
      }
    }
    if (badge) badge.textContent = `${paidCount} đơn thành công • ${fmtVnd(paidTotal)}`;

    if (!list.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:22px;">Nhân vật này chưa có giao dịch nạp nào.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((o) => {
        const stNum = Number(o.Status);
        const stStr = String(o.Status ?? "").toLowerCase();
        let stBadge = '<span class="badge badge-warn">Chờ CK</span>';
        if (isOrderPaid(o)) stBadge = '<span class="badge badge-ok">Thành Công</span>';
        else if (stNum === -1 || stStr === "cancelled") stBadge = '<span class="badge badge-hot">Đã Hủy</span>';
        else if (stNum === -2 || stStr === "expired") stBadge = '<span class="badge badge-hot">Hết Hạn</span>';
        const payCode = o.PayCode || o.OrderId || "";
        return `
          <tr>
            <td style="font-weight:700;color:var(--gold-soft);">${escHtml(payCode)}</td>
            <td>${escHtml(o.ProductLabel || o.ProductName || o.ProductId || "Gói Nạp")}</td>
            <td style="font-weight:700;">${fmtVnd(o.AmountVnd || 0)}</td>
            <td>${stBadge}</td>
            <td>${fmtTs(o.CreatedAt || o.PaidAt)}</td>
            <td><a class="btn btn-ghost btn-sm" href="/nap.html?order=${encodeURIComponent(payCode)}">Chi Tiết</a></td>
          </tr>`;
      })
      .join("");
  }

  function updatePwStrength(pw, fillId = "pw-strength-fill", txtId = "pw-strength-text") {
    const fill = $(fillId);
    const txt = $(txtId);
    if (!fill || !txt) return;
    if (!pw) {
      fill.style.width = "0%";
      txt.textContent = "Nên kết hợp chữ hoa, chữ thường và số.";
      return;
    }
    let pts = 0;
    if (pw.length >= 6) pts += 1;
    if (pw.length >= 10) pts += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) pts += 1;
    if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) pts += 1;
    const pct = [25, 50, 75, 100][Math.max(0, pts - 1)] || 25;
    const colors = ["#ef4444", "#f59e0b", "#eab308", "#22c55e"];
    const labels = ["Yếu", "Trung bình", "Khá mạnh", "Rất mạnh"];
    fill.style.width = pct + "%";
    fill.style.background = colors[Math.max(0, pts - 1)];
    txt.textContent = "Độ mạnh mật khẩu: " + labels[Math.max(0, pts - 1)];
  }

  function switchAuthTab(tab) {
    const valid = ["login", "register", "forgot"].includes(tab) ? tab : "login";
    document.querySelectorAll("[data-auth-tab]").forEach((b) => {
      const act = b.dataset.authTab === valid;
      b.classList.toggle("active", act);
      b.setAttribute("aria-selected", String(act));
    });
    $("form-login")?.classList.toggle("hidden", valid !== "login");
    $("form-register")?.classList.toggle("hidden", valid !== "register");
    $("panel-forgot")?.classList.toggle("hidden", valid !== "forgot");
  }

  async function handleForgotReqSubmit(ev) {
    ev.preventDefault();
    const account = ($("fg-account")?.value || "").trim().toLowerCase();
    const contact = ($("fg-contact")?.value || "").trim();
    const playerName = ($("fg-player")?.value || "").trim();
    if (!account || !contact) return toast("Vui lòng nhập đầy đủ Tên tài khoản và Email/SĐT!", "err");

    const btn = $("btn-fg-req-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang xác minh trên S1 / S2 / S3...";
    }
    try {
      const clusters = state.clusters.length ? state.clusters : await P.discoverClusters();
      state.clusters = clusters;
      const hits = await Promise.all(
        clusters.map(async (cl) => ({
          apiUrl: normApi(cl.apiUrl),
          res: await fetchJson(cl.apiUrl, "/api/portal/forgot-password/request", {
            method: "POST",
            body: { account, contact, playerName },
            timeoutMs: 12000,
          }),
        }))
      );

      const okHits = hits.filter((h) => h.res.ok && h.res.data?.ok);
      if (!okHits.length) {
        const bestErr =
          hits.find((h) => h.res.status === 429)?.res.data?.error ||
          hits.find((h) => h.res.status === 400 && h.res.data?.requirePlayerName)?.res.data?.error ||
          hits.find((h) => h.res.status === 400)?.res.data?.error ||
          hits.find((h) => h.res.data?.error)?.res.data?.error ||
          "Không thể xác minh thông tin tài khoản!";
        return toast(bestErr, "err");
      }

      state.forgotHits = okHits.map((h) => ({
        apiUrl: h.apiUrl,
        account: h.res.data.account || account,
        mode: h.res.data.mode || "verified_token",
        resetToken: h.res.data.resetToken || "",
      }));

      const needsOtp = state.forgotHits.some((h) => h.mode === "email_otp");
      $("fg-otp-field")?.classList.toggle("hidden", !needsOtp);
      if ($("fg-otp")) $("fg-otp").required = needsOtp;
      if ($("fg-verified-banner")) {
        $("fg-verified-banner").textContent =
          okHits[0].res.data.message || "✓ Xác minh thành công! Hãy đặt mật khẩu mới bên dưới.";
      }
      $("form-forgot-req")?.classList.add("hidden");
      $("form-forgot-confirm")?.classList.remove("hidden");
      toast(okHits[0].res.data.message || "Xác minh thành công!", "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Xác Minh & Khôi Phục Mật Khẩu";
      }
    }
  }

  async function handleForgotConfirmSubmit(ev) {
    ev.preventDefault();
    if (!state.forgotHits.length) return toast("Vui lòng xác minh lại từ Bước 1!", "err");
    const code = ($("fg-otp")?.value || "").trim();
    const newPassword = ($("fg-new-pw")?.value || "").trim();
    const newPassword2 = ($("fg-new-pw2")?.value || "").trim();
    if (newPassword !== newPassword2) return toast("Mật khẩu mới xác nhận không khớp!", "err");

    const btn = $("btn-fg-confirm-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang đặt lại mật khẩu...";
    }
    try {
      const hits = await Promise.all(
        state.forgotHits.map((h) =>
          fetchJson(h.apiUrl, "/api/portal/forgot-password/confirm", {
            method: "POST",
            body: {
              account: h.account,
              code: h.mode === "email_otp" ? code : "",
              resetToken: h.resetToken || "",
              newPassword,
            },
            timeoutMs: 12000,
          })
        )
      );
      const okCount = hits.filter((r) => r.ok && r.data?.ok).length;
      if (!okCount) {
        return toast(hits[0]?.data?.error || "Đặt lại mật khẩu thất bại!", "err");
      }

      const accRecovered = state.forgotHits[0].account;
      state.forgotHits = [];
      $("form-forgot-req")?.reset();
      $("form-forgot-confirm")?.reset();
      $("form-forgot-confirm")?.classList.add("hidden");
      $("form-forgot-req")?.classList.remove("hidden");
      updatePwStrength("", "fg-pw-fill", "fg-pw-text");
      if ($("login-account")) $("login-account").value = accRecovered;
      switchAuthTab("login");
      $("login-password")?.focus();
      toast(`Đặt lại mật khẩu thành công trên ${okCount} cụm máy chủ! Hãy đăng nhập ngay.`, "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Đặt Lại Mật Khẩu Ngay";
      }
    }
  }

  function wire() {
    document.querySelectorAll("[data-auth-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchAuthTab(btn.dataset.authTab));
    });
    $("btn-goto-forgot")?.addEventListener("click", () => {
      const curAcc = ($("login-account")?.value || "").trim();
      if (curAcc && $("fg-account")) $("fg-account").value = curAcc;
      switchAuthTab("forgot");
    });
    $("btn-fg-back")?.addEventListener("click", () => {
      state.forgotHits = [];
      $("form-forgot-confirm")?.classList.add("hidden");
      $("form-forgot-req")?.classList.remove("hidden");
    });

    document.querySelectorAll("[data-dash-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchDashTab(btn.dataset.dashTab));
    });
    document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchDashTab(btn.dataset.jumpTab));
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

    $("pw-new")?.addEventListener("input", (e) => updatePwStrength(e.target.value, "pw-strength-fill", "pw-strength-text"));
    $("fg-new-pw")?.addEventListener("input", (e) => updatePwStrength(e.target.value, "fg-pw-fill", "fg-pw-text"));

    $("btn-gc-paste")?.addEventListener("click", async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (txt && $("gc-code-input")) {
          $("gc-code-input").value = txt.trim().toUpperCase();
          toast("Đã dán mã Giftcode!", "ok");
        }
      } catch {
        toast("Trình duyệt không cho phép đọc clipboard, hãy dán thủ công.", "err");
      }
    });

    $("form-login")?.addEventListener("submit", handleLoginSubmit);
    $("btn-reg-send-otp")?.addEventListener("click", handleRegSendOtp);
    $("form-register")?.addEventListener("submit", handleRegisterSubmit);
    $("form-forgot-req")?.addEventListener("submit", handleForgotReqSubmit);
    $("form-forgot-confirm")?.addEventListener("submit", handleForgotConfirmSubmit);
    $("form-giftcode")?.addEventListener("submit", handleGiftcodeSubmit);
    $("form-profile")?.addEventListener("submit", handleProfileSubmit);
    $("form-change-pw")?.addEventListener("submit", handleChangePwSubmit);
    $("hist-char-select")?.addEventListener("change", loadRechargeHistory);
    $("btn-refresh-me")?.addEventListener("click", () => refreshSessionMe(false));
    $("btn-logout")?.addEventListener("click", () => {
      state.sess = null;
      P.clearSession();
      renderUI();
      toast("Đã đăng xuất khỏi tài khoản.");
    });
  }

  async function initAccount() {
    wire();
    state.sess = P.readSession();
    renderUI();

    const qs = new URLSearchParams(location.search);
    const qsTab = qs.get("tab") || qs.get("auth") || "";
    if (!state.sess && ["login", "register", "forgot"].includes(qsTab)) {
      switchAuthTab(qsTab);
    } else if (qsTab && state.sess) {
      switchDashTab(qsTab);
    }

    state.clusters = await P.discoverClusters();
    if (state.sess) {
      await refreshSessionMe(true);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAccount);
  } else {
    initAccount();
  }
})();
