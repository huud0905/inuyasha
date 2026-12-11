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
    ceOtpTimer: null,
    ceOtpLeft: 0,
    ceOtpApi: "",
    ceNeedsOldOtp: null,
    delOtpTimer: null,
    delOtpLeft: 0,
    delOtpApi: "",
    historyReqSeq: 0,
  };

  function charKey(c) {
    if (!c) return "";
    return `${normApi(c.apiUrl || "")}|${Number(c.serverId || 0)}|${String(c.playerId || "")}`;
  }

  function resolveApiForChar(ch) {
    if (!ch) return "";
    if (ch.apiUrl && P.isTrustedApiOrigin(ch.apiUrl, state.clusters)) {
      return normApi(ch.apiUrl);
    }
    const sid = Number(ch.serverId || 0);
    if (sid > 0) {
      const matched = (state.clusters || []).filter((cl) => Number(cl.serverId || cl.id || 0) === sid);
      if (matched.length === 1 && matched[0].apiUrl) return normApi(matched[0].apiUrl);
    }
    return "";
  }

  function getTokenForApi(apiUrl) {
    const clean = normApi(apiUrl);
    return state.sess?.clusterTokens?.[clean] || state.sess?.payToken || "";
  }

  function findCharByKeyOrId(keyOrPid) {
    const chars = state.sess?.characters || [];
    const val = String(keyOrPid || "");
    if (!val) return null;
    const byKey = chars.find((c) => charKey(c) === val);
    if (byKey) return byKey;
    const matches = chars.filter((c) => String(c.playerId) === val);
    return matches.length ? matches[0] : null;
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
              <button type="button" class="btn btn-gold btn-sm" data-char-topup="${escHtml(charKey(c))}" data-char-pid="${escHtml(c.playerId)}">Nạp VietQR</button>
              <button type="button" class="btn btn-ghost btn-sm" data-char-gc="${escHtml(charKey(c))}" data-char-pid="${escHtml(c.playerId)}">Nhập Code</button>
            </div>
          </article>`;
      })
      .join("");

    grid.querySelectorAll("[data-char-topup]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.sess.selectedCharKey = btn.dataset.charTopup || "";
        state.sess.selectedPlayerId = btn.dataset.charPid || "";
        persistSess();
        location.href = "/nap.html";
      });
    });

    grid.querySelectorAll("[data-char-gc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.charGc || "";
        state.sess.selectedCharKey = key;
        state.sess.selectedPlayerId = btn.dataset.charPid || "";
        if ($("gc-char-select")) $("gc-char-select").value = key;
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
              `<option value="${escHtml(charKey(c))}">[${escHtml(c.serverName || "S" + c.serverId)}] ${escHtml(
                c.playerName
              )} — Lv.${fmtNum(c.lv)} (VIP ${fmtNum(c.vip)})</option>`
          )
          .join("")
      : '<option value="">(Chưa có nhân vật)</option>';

    const selChar = findCharByKeyOrId(state.sess?.selectedCharKey || state.sess?.selectedPlayerId);
    const selVal = selChar ? charKey(selChar) : "";
    for (const id of ["gc-char-select", "hist-char-select"]) {
      const sel = $(id);
      if (!sel) continue;
      sel.innerHTML = opts;
      if (selVal) {
        sel.value = selVal;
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
    if (state.ceNeedsOldOtp === null) {
      const hasCurEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((sess.profile?.email || "").trim());
      $("ce-old-otp-field")?.classList.toggle("hidden", !hasCurEmail);
      if ($("ce-old-otp")) $("ce-old-otp").required = hasCurEmail;
    }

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
        body: { account: email, email },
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
    const pwd = ($("reg-password")?.value || "").trim();
    const pwd2 = ($("reg-password2")?.value || "").trim();
    const email = ($("reg-email")?.value || "").trim().toLowerCase();
    const acc = email;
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
    const issuedApis = new Set(Object.keys(initSess.clusterTokens || {}).map((a) => normApi(a)).filter(Boolean));
    for (const h of hits) {
      if (h.res.status === 401 && initSess.clusterTokens && initSess.clusterTokens[h.api]) {
        delete initSess.clusterTokens[h.api];
      }
    }
    if (!okHits.length) {
      const issuedHits = hits.filter((h) => issuedApis.has(h.api));
      const allIssuedRejected =
        (issuedHits.length > 0 && issuedHits.every((h) => h.res.status === 401)) ||
        (issuedHits.length === 0 && hits.length > 0 && hits.every((h) => h.res.status === 401));
      if (allIssuedRejected) {
        state.sess = null;
        P.clearSession();
        renderUI();
        if (!silent) toast("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.", "err");
      } else if (!silent) {
        toast("Không thể kết nối máy chủ để làm mới, giữ nguyên dữ liệu cũ.", "err");
      }
      return;
    }

    const okApiSet = new Set(okHits.map((h) => h.api));
    const failedApis = hits.filter((h) => !okApiSet.has(h.api) && h.res.status !== 401).map((h) => h.api);
    const mergedChars = [];
    const seen = new Set();
    let mergedProfile = Object.assign({ email: "", phone: "", createdAt: 0, lastLoginAt: 0, updatedAt: 0 }, initSess.profile);
    if (!initSess.clusterTokens) initSess.clusterTokens = {};
    if (!initSess.configsByApi) initSess.configsByApi = {};
    // Preserve last-known characters for clusters that transiently timed out
    for (const oldCh of Array.isArray(initSess.characters) ? initSess.characters : []) {
      const oldApi = normApi(oldCh.apiUrl || "");
      if (oldApi && failedApis.includes(oldApi)) {
        const k = charKey(oldCh);
        if (!seen.has(k)) {
          seen.add(k);
          mergedChars.push(oldCh);
        }
      }
    }
    for (const h of okHits) {
      if (h.res.data.accountExists === false) {
        if (initSess.clusterTokens[h.api]) delete initSess.clusterTokens[h.api];
      } else if (!initSess.clusterTokens[h.api] && h.tok) {
        initSess.clusterTokens[h.api] = h.tok;
      }
      if (h.res.data.config) {
        initSess.configsByApi[h.api] = h.res.data.config;
      }
      if (!initSess.accountId && h.res.data.accountId) initSess.accountId = h.res.data.accountId;
      const pf = h.res.data.profile || {};
      const pfUpdated = Number(pf.updatedAt || 0);
      if (pfUpdated > Number(mergedProfile.updatedAt || 0)) {
        mergedProfile.updatedAt = pfUpdated;
        if (pf.email !== undefined) mergedProfile.email = pf.email || "";
        if (pf.phone !== undefined) mergedProfile.phone = pf.phone || "";
      } else {
        if (!mergedProfile.email && pf.email) mergedProfile.email = pf.email;
        if (!mergedProfile.phone && pf.phone) mergedProfile.phone = pf.phone;
      }
      if (pf.lastLoginAt && pf.lastLoginAt > (mergedProfile.lastLoginAt || 0)) mergedProfile.lastLoginAt = pf.lastLoginAt;
      for (const ch of Array.isArray(h.res.data.characters) ? h.res.data.characters : []) {
        const item = Object.assign({}, ch, { apiUrl: h.api });
        const k = charKey(item);
        if (seen.has(k)) continue;
        seen.add(k);
        mergedChars.push(item);
      }
    }
    mergedChars.sort((a, b) => (a.serverId - b.serverId) || (b.lv - a.lv));
    initSess.profile = mergedProfile;
    initSess.characters = mergedChars;
    const stillValid = findCharByKeyOrId(initSess.selectedCharKey || initSess.selectedPlayerId);
    if (!stillValid) {
      initSess.selectedPlayerId = mergedChars[0]?.playerId || "";
      initSess.selectedCharKey = mergedChars[0] ? charKey(mergedChars[0]) : "";
    }
    persistSess();
    renderUI();
    if (!silent) {
      toast(
        failedApis.length
          ? `Đã cập nhật (${okHits.length}/${hits.length} cụm phản hồi, giữ nguyên NV cụm tạm chậm).`
          : "Đã cập nhật dữ liệu tài khoản mới nhất!",
        "ok"
      );
    }
  }

  async function handleGiftcodeSubmit(ev) {
    ev.preventDefault();
    const submittingSess = state.sess;
    const selVal = $("gc-char-select")?.value || "";
    const code = ($("gc-code-input")?.value || "").trim().toUpperCase();
    const ch = findCharByKeyOrId(selVal);
    if (!ch) return toast("Vui lòng chọn nhân vật hợp lệ (hãy vào game tạo nhân vật trước)!", "err");
    if (!code) return toast("Vui lòng nhập mã Giftcode!", "err");
    const api = resolveApiForChar(ch);
    if (!api) {
      toast("Không xác định được máy chủ của nhân vật, đang làm mới danh sách...", "err");
      refreshSessionMe(true);
      return;
    }

    const btn = $("btn-gc-submit");
    const box = $("gc-result-box");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang đổi Giftcode...";
    }
    box?.classList.add("hidden");

    try {
      const res = await fetchJson(api, "/api/portal/redeem-giftcode", {
        method: "POST",
        headers: { Authorization: "Bearer " + getTokenForApi(api) },
        body: { playerId: ch.playerId, code },
        timeoutMs: 12000,
      });
      if (state.sess !== submittingSess) return;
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
    const submittingSess = state.sess;
    const phone = ($("prof-phone")?.value || "").trim();
    const entries = Object.entries(submittingSess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");

    const btn = $("btn-prof-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang lưu...";
    }
    try {
      const hits = await Promise.all(
        entries.map(async ([api, tok]) => ({
          api: normApi(api),
          res: await fetchJson(api, "/api/portal/profile", {
            method: "POST",
            headers: { Authorization: "Bearer " + tok },
            body: { phone },
            timeoutMs: 10000,
          }),
        }))
      );
      if (state.sess !== submittingSess) return;
      const isClusterMissing = (h) =>
        h.res.status === 404 || h.res.data?.notFound === true || h.res.data?.code === "ACCOUNT_NOT_ON_CLUSTER";
      const okHits = hits.filter((h) => h.res.ok && h.res.data?.ok);
      const missingHits = hits.filter((h) => !h.res.ok && isClusterMissing(h));
      const failedHits = hits.filter((h) => !(h.res.ok && h.res.data?.ok) && !isClusterMissing(h));
      for (const mh of missingHits) {
        if (state.sess.clusterTokens && state.sess.clusterTokens[mh.api]) {
          delete state.sess.clusterTokens[mh.api];
        }
      }
      if (!okHits.length) {
        return toast(
          failedHits[0]?.res?.data?.error || hits[0]?.res?.data?.error || "Lưu số điện thoại thất bại!",
          "err"
        );
      }
      const okHit = okHits[0];
      state.sess.profile = Object.assign(state.sess.profile, okHit.res.data.profile || { phone }, { updatedAt: Math.floor(Date.now() / 1000) });
      persistSess();
      renderUI();
      if (failedHits.length > 0) {
        const reason = failedHits.map((f) => f.res?.data?.error).filter(Boolean)[0];
        const totalApplicable = okHits.length + failedHits.length;
        toast(
          reason
            ? `Đã lưu trên ${okHits.length}/${totalApplicable} cụm máy chủ (${reason}).`
            : `Đã lưu trên ${okHits.length}/${totalApplicable} cụm máy chủ (vui lòng thử lại để đồng bộ cụm còn lại).`,
          "err"
        );
      } else {
        toast("Cập nhật số điện thoại thành công!", "ok");
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Lưu Số Điện Thoại";
      }
    }
  }

  function syncCeOldOtpField(needsOldOtp) {
    state.ceNeedsOldOtp = Boolean(needsOldOtp);
    $("ce-old-otp-field")?.classList.toggle("hidden", !state.ceNeedsOldOtp);
    const inp = $("ce-old-otp");
    if (inp) {
      inp.required = state.ceNeedsOldOtp;
      if (!state.ceNeedsOldOtp) inp.value = "";
    }
  }

  function startCeOtpCooldown(seconds = 60) {
    if (state.ceOtpTimer) clearInterval(state.ceOtpTimer);
    state.ceOtpLeft = Math.max(1, Number(seconds) || 60);
    const btn = $("btn-ce-send-otp");
    const tick = () => {
      if (!btn) return;
      if (state.ceOtpLeft > 0) {
        btn.disabled = true;
        btn.textContent = `Gửi lại (${state.ceOtpLeft}s)`;
      } else {
        btn.disabled = false;
        btn.textContent = "Gửi Mã OTP";
        clearInterval(state.ceOtpTimer);
        state.ceOtpTimer = null;
      }
    };
    tick();
    state.ceOtpTimer = setInterval(() => {
      state.ceOtpLeft = Math.max(0, state.ceOtpLeft - 1);
      tick();
    }, 1000);
  }

  async function handleChangeEmailSendOtp() {
    if (state.ceOtpLeft > 0) return;
    const submittingSess = state.sess;
    const entries = Object.entries(submittingSess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");
    const newEmail = ($("ce-new-email")?.value || "").trim().toLowerCase();
    if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(newEmail)) {
      return toast("Vui lòng nhập đúng địa chỉ Email mới để nhận mã OTP!", "err");
    }

    const btn = $("btn-ce-send-otp");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang gửi...";
    }
    try {
      let sent = null;
      let lastErr = "";
      for (const [api, tok] of entries) {
        const cleanApi = normApi(api);
        const res = await fetchJson(cleanApi, "/api/portal/change-email/send-otp", {
          method: "POST",
          headers: { Authorization: "Bearer " + tok },
          body: { newEmail },
          timeoutMs: 15000,
        });
        if (state.sess !== submittingSess) return;
        if (res.ok && res.data?.ok) {
          sent = { api: cleanApi, data: res.data };
          break;
        }
        if (res.status === 404 || res.data?.notFound || res.data?.code === "ACCOUNT_NOT_ON_CLUSTER") {
          continue;
        }
        lastErr = res.data?.error || lastErr;
        if (res.status === 400 || res.status === 429) break;
      }
      if (!sent) {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Gửi Mã OTP";
        }
        return toast(lastErr || "Không thể gửi mã OTP lúc này, vui lòng thử lại!", "err");
      }
      state.ceOtpApi = sent.api;
      const needsOldOtp = sent.data.needsOldOtp !== false;
      syncCeOldOtpField(needsOldOtp);
      startCeOtpCooldown(sent.data.cooldown || 60);
      toast(
        sent.data.message ||
          (needsOldOtp
            ? "Đã gửi 2 mã OTP 6 số về Email hiện tại và Email mới!"
            : "Đã gửi mã OTP 6 số về Email mới!"),
        "ok"
      );
      $("ce-otp")?.focus();
    } catch {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Gửi Mã OTP";
      }
      toast("Không thể kết nối máy chủ gửi OTP!", "err");
    }
  }

  async function handleChangeEmailSubmit(ev) {
    ev.preventDefault();
    const submittingSess = state.sess;
    const entries = Object.entries(submittingSess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");

    const newEmail = ($("ce-new-email")?.value || "").trim().toLowerCase();
    const otp = ($("ce-otp")?.value || "").replace(/\D+/g, "").trim();
    const oldOtp = ($("ce-old-otp")?.value || "").replace(/\D+/g, "").trim();
    const password = ($("ce-password")?.value || "").trim();
    const needsOldOtp =
      state.ceNeedsOldOtp !== null
        ? state.ceNeedsOldOtp
        : !$("ce-old-otp-field")?.classList.contains("hidden");
    if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(newEmail)) {
      return toast("Vui lòng nhập đúng địa chỉ Email mới!", "err");
    }
    if (otp.length !== 6) {
      return toast("Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số đã gửi về Email mới!", "err");
    }
    if (needsOldOtp && oldOtp.length !== 6) {
      return toast("Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số đã gửi về Email hiện tại!", "err");
    }
    if (!password) {
      return toast("Vui lòng nhập mật khẩu hiện tại để xác nhận!", "err");
    }

    const btn = $("btn-ce-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang xác thực & đồng bộ...";
    }
    try {
      const normalizedEntries = entries.map(([api, tok]) => [normApi(api), tok]);
      const primaryEntry =
        normalizedEntries.find(([api]) => state.ceOtpApi && api === normApi(state.ceOtpApi)) ||
        normalizedEntries[0];
      const [primaryApi, primaryTok] = primaryEntry;

      const primaryRes = await fetchJson(primaryApi, "/api/portal/change-email/confirm", {
        method: "POST",
        headers: { Authorization: "Bearer " + primaryTok },
        body: { newEmail, otp, oldOtp: needsOldOtp ? oldOtp : "", password },
        timeoutMs: 15000,
      });
      if (state.sess !== submittingSess) return;
      if (!primaryRes.ok || !primaryRes.data?.ok) {
        return toast(primaryRes.data?.error || "Xác thực đổi Email thất bại!", "err");
      }

      const proof = primaryRes.data.emailChangeProof || "";
      const nextPrimaryTok = primaryRes.data.payToken || primaryTok;
      state.sess.account = primaryRes.data.account || newEmail;
      state.sess.payToken = nextPrimaryTok;
      state.sess.clusterTokens[primaryApi] = nextPrimaryTok;
      state.sess.profile = Object.assign(
        state.sess.profile || {},
        primaryRes.data.profile || { email: newEmail },
        { email: newEmail, updatedAt: Math.floor(Date.now() / 1000) }
      );

      // Sync other clusters using the signed OTP-verified emailChangeProof (no extra OTP emails!)
      const peerEntries = normalizedEntries.filter(([api]) => api !== primaryApi);
      const isClusterMissing = (r) =>
        r.status === 404 || r.data?.notFound === true || r.data?.code === "ACCOUNT_NOT_ON_CLUSTER";
      let peerOk = 0;
      const peerFailed = [];
      if (peerEntries.length && proof) {
        const peerHits = await Promise.all(
          peerEntries.map(async ([api, tok]) => ({
            api,
            res: await fetchJson(api, "/api/portal/change-email/confirm", {
              method: "POST",
              headers: { Authorization: "Bearer " + tok },
              body: { newEmail, password, emailChangeProof: proof },
              timeoutMs: 12000,
            }),
          }))
        );
        if (state.sess !== submittingSess) return;
        for (const ph of peerHits) {
          if (ph.res.ok && ph.res.data?.ok) {
            peerOk += 1;
            if (ph.res.data.payToken) state.sess.clusterTokens[ph.api] = ph.res.data.payToken;
          } else if (isClusterMissing(ph.res)) {
            delete state.sess.clusterTokens[ph.api];
          } else {
            peerFailed.push(ph);
          }
        }
      }

      state.ceOtpApi = "";
      state.ceNeedsOldOtp = null;
      persistSess();
      renderUI();
      $("form-change-email")?.reset();
      if (peerFailed.length > 0) {
        const reason = peerFailed.map((f) => f.res?.data?.error).filter(Boolean)[0];
        const total = 1 + peerOk + peerFailed.length;
        toast(
          reason
            ? `Đã đổi Email trên ${1 + peerOk}/${total} cụm máy chủ (${reason}).`
            : `Đã đổi Email trên ${1 + peerOk}/${total} cụm máy chủ — cụm còn lại bị lỗi mạng, vui lòng liên hệ Admin nếu cần đồng bộ.`,
          "err"
        );
      } else {
        toast(`Đổi Email tài khoản sang ${newEmail} thành công! Email cũ đã được giải phóng.`, "ok");
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Xác Nhận Đổi Email";
      }
    }
  }

  async function handleChangePwSubmit(ev) {
    ev.preventDefault();
    const submittingSess = state.sess;
    const oldPassword = ($("pw-old")?.value || "").trim();
    const newPassword = ($("pw-new")?.value || "").trim();
    const newPassword2 = ($("pw-new2")?.value || "").trim();
    if (newPassword !== newPassword2) return toast("Mật khẩu mới xác nhận không khớp!", "err");
    const entries = Object.entries(submittingSess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");

    const btn = $("btn-pw-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang đổi mật khẩu...";
    }
    try {
      const hits = await Promise.all(
        entries.map(async ([api, tok]) => ({
          api: normApi(api),
          res: await fetchJson(api, "/api/portal/change-password", {
            method: "POST",
            headers: { Authorization: "Bearer " + tok },
            body: { oldPassword, newPassword },
            timeoutMs: 12000,
          }),
        }))
      );
      if (state.sess !== submittingSess) return;
      const isClusterMissing = (h) =>
        h.res.status === 404 || h.res.data?.notFound === true || h.res.data?.code === "ACCOUNT_NOT_ON_CLUSTER";
      const okHits = hits.filter((h) => h.res.ok && h.res.data?.ok);
      const missingHits = hits.filter((h) => !h.res.ok && isClusterMissing(h));
      const failedHits = hits.filter((h) => !(h.res.ok && h.res.data?.ok) && !isClusterMissing(h));
      for (const mh of missingHits) {
        if (state.sess.clusterTokens && state.sess.clusterTokens[mh.api]) {
          delete state.sess.clusterTokens[mh.api];
        }
      }
      if (missingHits.length) persistSess();
      if (!okHits.length) {
        return toast(
          failedHits[0]?.res?.data?.error || hits[0]?.res?.data?.error || "Đổi mật khẩu thất bại!",
          "err"
        );
      }
      if (!failedHits.length) {
        $("form-change-pw")?.reset();
        updatePwStrength("");
        toast(`Đổi mật khẩu thành công trên ${okHits.length} cụm máy chủ!`, "ok");
      } else {
        const reason = failedHits.map((f) => f.res?.data?.error).filter(Boolean)[0];
        const totalApplicable = okHits.length + failedHits.length;
        toast(
          reason
            ? `Đổi mật khẩu thành công trên ${okHits.length}/${totalApplicable} cụm (${reason}).`
            : `Đổi mật khẩu thành công trên ${okHits.length}/${totalApplicable} cụm — cụm còn lại bị lỗi, vui lòng thử lại!`,
          "err"
        );
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Cập Nhật Mật Khẩu";
      }
    }
  }

  function startDelOtpCooldown(seconds = 60) {
    if (state.delOtpTimer) clearInterval(state.delOtpTimer);
    state.delOtpLeft = Math.max(1, Number(seconds) || 60);
    const btn = $("btn-del-send-otp");
    const tick = () => {
      if (!btn) return;
      if (state.delOtpLeft > 0) {
        btn.disabled = true;
        btn.textContent = `Gửi lại (${state.delOtpLeft}s)`;
      } else {
        btn.disabled = false;
        btn.textContent = "Gửi Mã OTP";
        clearInterval(state.delOtpTimer);
        state.delOtpTimer = null;
      }
    };
    tick();
    state.delOtpTimer = setInterval(() => {
      state.delOtpLeft = Math.max(0, state.delOtpLeft - 1);
      tick();
    }, 1000);
  }

  async function handleDeleteAccountSendOtp() {
    if (state.delOtpLeft > 0) return;
    const submittingSess = state.sess;
    const entries = Object.entries(submittingSess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");

    const btn = $("btn-del-send-otp");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang gửi...";
    }
    try {
      let sent = null;
      let lastErr = "";
      for (const [api, tok] of entries) {
        const cleanApi = normApi(api);
        const res = await fetchJson(cleanApi, "/api/portal/delete-account/send-otp", {
          method: "POST",
          headers: { Authorization: "Bearer " + tok },
          body: {},
          timeoutMs: 15000,
        });
        if (state.sess !== submittingSess) return;
        if (res.ok && res.data?.ok) {
          sent = { api: cleanApi, data: res.data };
          break;
        }
        if (res.status === 404 || res.data?.notFound || res.data?.code === "ACCOUNT_NOT_ON_CLUSTER") {
          continue;
        }
        lastErr = res.data?.error || lastErr;
        if (res.status === 400 || res.status === 429) break;
      }
      if (!sent) {
        if (btn) {
          btn.disabled = false;
          btn.textContent = "Gửi Mã OTP";
        }
        return toast(lastErr || "Không thể gửi mã OTP xoá tài khoản lúc này, vui lòng thử lại!", "err");
      }
      state.delOtpApi = sent.api;
      startDelOtpCooldown(sent.data.cooldown || 60);
      toast(sent.data.message || "Đã gửi mã OTP 6 số về Email hiện tại!", "ok");
      $("del-otp")?.focus();
    } catch {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Gửi Mã OTP";
      }
      toast("Không thể kết nối máy chủ gửi OTP!", "err");
    }
  }

  async function handleDeleteAccountSubmit(ev) {
    ev.preventDefault();
    const submittingSess = state.sess;
    const entries = Object.entries(submittingSess?.clusterTokens || {});
    if (!entries.length) return toast("Vui lòng đăng nhập lại!", "err");

    const otp = ($("del-otp")?.value || "").replace(/\D+/g, "").trim();
    const password = ($("del-password")?.value || "").trim();
    const confirmText = ($("del-confirm-text")?.value || "").trim();
    if (otp.length !== 6) {
      return toast("Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số đã gửi về Email hiện tại!", "err");
    }
    if (!password) {
      return toast("Vui lòng nhập mật khẩu hiện tại để xác nhận!", "err");
    }
    if (confirmText !== "XOA") {
      return toast("Vui lòng nhập chính xác chữ XOA để xác nhận xoá tài khoản!", "err");
    }
    if (
      !window.confirm(
        `Bạn chắc chắn muốn XOÁ VĨNH VIỄN tài khoản "${submittingSess.account || ""}"?\nToàn bộ nhân vật, vật phẩm và dữ liệu nạp trên tất cả máy chủ sẽ bị mất vĩnh viễn và không thể khôi phục!`
      )
    ) {
      return;
    }

    const btn = $("btn-del-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang xoá tài khoản...";
    }
    try {
      const normalizedEntries = entries.map(([api, tok]) => [normApi(api), tok]);
      const primaryEntry =
        normalizedEntries.find(([api]) => state.delOtpApi && api === normApi(state.delOtpApi)) ||
        normalizedEntries[0];
      const [primaryApi, primaryTok] = primaryEntry;

      const primaryRes = await fetchJson(primaryApi, "/api/portal/delete-account/confirm", {
        method: "POST",
        headers: { Authorization: "Bearer " + primaryTok },
        body: { otp, password, confirmText: "XOA" },
        timeoutMs: 15000,
      });
      if (state.sess !== submittingSess) return;
      if (!primaryRes.ok || !primaryRes.data?.ok) {
        return toast(primaryRes.data?.error || "Xác thực xoá tài khoản thất bại!", "err");
      }

      const proof = primaryRes.data.deleteProof || "";
      let deletedChars = Number(primaryRes.data.deletedCharacters || 0);
      delete state.sess.clusterTokens[primaryApi];

      const peerEntries = normalizedEntries.filter(([api]) => api !== primaryApi);
      const isClusterMissing = (r) =>
        r.status === 404 || r.data?.notFound === true || r.data?.code === "ACCOUNT_NOT_ON_CLUSTER";
      let peerOk = 0;
      const peerFailed = [];
      if (peerEntries.length) {
        if (!proof) {
          for (const [api] of peerEntries) {
            peerFailed.push({ api, res: { data: { error: "Thiếu mã xác nhận đồng bộ xoá cụm." } } });
          }
        } else {
          const peerHits = await Promise.all(
            peerEntries.map(async ([api, tok]) => ({
              api,
              res: await fetchJson(api, "/api/portal/delete-account/confirm", {
                method: "POST",
                headers: { Authorization: "Bearer " + tok },
                body: { password, confirmText: "XOA", deleteProof: proof },
                timeoutMs: 15000,
              }),
            }))
          );
          if (state.sess !== submittingSess) return;
          for (const ph of peerHits) {
            if (ph.res.ok && ph.res.data?.ok) {
              peerOk += 1;
              deletedChars += Number(ph.res.data.deletedCharacters || 0);
              delete state.sess.clusterTokens[ph.api];
            } else if (isClusterMissing(ph.res)) {
              delete state.sess.clusterTokens[ph.api];
            } else {
              peerFailed.push(ph);
            }
          }
        }
      }

      state.delOtpApi = "";
      if (peerFailed.length > 0) {
        const failedApiSet = new Set(peerFailed.map((f) => f.api));
        const remainingEntries = Object.entries(state.sess.clusterTokens || {});
        state.sess.payToken = remainingEntries[0]?.[1] || "";
        state.sess.characters = (state.sess.characters || []).filter((c) => failedApiSet.has(normApi(c.apiUrl || "")));
        state.sess.selectedPlayerId = state.sess.characters[0]?.playerId || "";
        state.sess.selectedCharKey = state.sess.characters[0] ? charKey(state.sess.characters[0]) : "";
        const labelForApi = (api) => {
          const cl = (state.clusters || []).find((c) => normApi(c.apiUrl) === api);
          const sid = Number(cl?.serverId || cl?.id || 0);
          return sid > 0 ? `S${sid}` : api;
        };
        const failedLabels = peerFailed.map((f) => labelForApi(f.api)).join(", ");
        const reason = peerFailed.map((f) => f.res?.data?.error).filter(Boolean)[0];
        const total = 1 + peerOk + peerFailed.length;
        persistSess();
        renderUI();
        $("form-delete-account")?.reset();
        toast(
          reason
            ? `Đã xoá trên ${1 + peerOk}/${total} cụm. Cụm lỗi (${failedLabels}): ${reason}. Vui lòng thử lại cho cụm còn lại.`
            : `Đã xoá trên ${1 + peerOk}/${total} cụm. Cụm chưa xoá được: ${failedLabels}. Vui lòng thử lại.`,
          "err"
        );
        return;
      }

      state.sess = null;
      state.ceOtpApi = "";
      state.ceNeedsOldOtp = null;
      if (state.ceOtpTimer) {
        clearInterval(state.ceOtpTimer);
        state.ceOtpTimer = null;
      }
      state.ceOtpLeft = 0;
      if (state.delOtpTimer) {
        clearInterval(state.delOtpTimer);
        state.delOtpTimer = null;
      }
      state.delOtpLeft = 0;
      if ($("btn-del-send-otp")) {
        $("btn-del-send-otp").disabled = false;
        $("btn-del-send-otp").textContent = "Gửi Mã OTP";
      }
      state.historyReqSeq += 1;
      $("form-delete-account")?.reset();
      $("gc-result-box")?.classList.add("hidden");
      if ($("dash-history-tbody")) $("dash-history-tbody").innerHTML = "";
      P.clearSession();
      renderUI();
      toast(
        primaryRes.data.message || `Đã xoá vĩnh viễn tài khoản thành công (${deletedChars} nhân vật đã xoá).`,
        "ok"
      );
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Xoá Vĩnh Viễn Tài Khoản";
      }
    }
  }

  async function loadRechargeHistory() {
    const tbody = $("dash-history-tbody");
    const badge = $("hist-summary-badge");
    const submittingSess = state.sess;
    const reqId = ++state.historyReqSeq;
    const selVal = $("hist-char-select")?.value || "";
    const ch = findCharByKeyOrId(selVal);
    if (!tbody) return;
    if (!ch) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Tài khoản chưa có nhân vật nào.</td></tr>';
      if (badge) badge.textContent = "0 đơn thành công";
      return;
    }

    const api = resolveApiForChar(ch);
    if (!api) {
      if (badge) badge.textContent = "Chưa rõ cụm máy chủ";
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#fca5a5;padding:20px;">Không xác định được cụm máy chủ của nhân vật. Hãy bấm Làm Mới.</td></tr>';
      return;
    }

    if (badge) badge.textContent = "Đang tải...";
    tbody.innerHTML =
      '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Đang tải lịch sử nạp...</td></tr>';

    const res = await fetchJson(api, `/api/pay/history?playerId=${encodeURIComponent(ch.playerId)}`, {
      headers: { Authorization: "Bearer " + getTokenForApi(api) },
      timeoutMs: 10000,
    });
    if (reqId !== state.historyReqSeq || state.sess !== submittingSess) return;
    if (!res.ok || !res.data?.ok) {
      if (badge) badge.textContent = "Lỗi tải dữ liệu";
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
    if (!account || !contact) return toast("Vui lòng nhập đầy đủ Tên tài khoản và Email đã liên kết!", "err");

    const btn = $("btn-fg-req-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang gửi mã OTP xác minh...";
    }
    try {
      const clusters = state.clusters.length ? state.clusters : await P.discoverClusters();
      state.clusters = clusters;
      // Query sequentially and stop after the first cluster issues an Email OTP (prevents 3 conflicting OTP emails for 1 input box)
      const hits = [];
      let matchedHit = null;
      for (const cl of clusters) {
        const apiUrl = normApi(cl.apiUrl);
        const res = await fetchJson(apiUrl, "/api/portal/forgot-password/request", {
          method: "POST",
          body: { account, contact },
          timeoutMs: 12000,
        });
        const entry = { apiUrl, res };
        hits.push(entry);
        if (res.ok && res.data?.ok) {
          matchedHit = entry;
          break;
        }
      }

      if (!matchedHit) {
        const bestErr =
          hits.find((h) => h.res.status === 429)?.res.data?.error ||
          hits.find((h) => h.res.status === 400)?.res.data?.error ||
          hits.find((h) => h.res.data?.error)?.res.data?.error ||
          "Không thể xác minh thông tin tài khoản!";
        return toast(bestErr, "err");
      }

      state.forgotHits = [{
        apiUrl: matchedHit.apiUrl,
        account: matchedHit.res.data.account || account,
        mode: matchedHit.res.data.mode || "email_otp",
      }];

      $("fg-otp-field")?.classList.remove("hidden");
      if ($("fg-otp")) $("fg-otp").required = true;
      if ($("fg-verified-banner")) {
        $("fg-verified-banner").textContent =
          matchedHit.res.data.message || "✓ Đã gửi mã OTP 6 số về Email! Hãy nhập mã OTP và mật khẩu mới bên dưới.";
      }
      $("form-forgot-req")?.classList.add("hidden");
      $("form-forgot-confirm")?.classList.remove("hidden");
      toast(matchedHit.res.data.message || "Đã gửi mã OTP qua Email!", "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Xác Minh & Khôi Phục Mật Khẩu";
      }
    }
  }

  async function handleForgotConfirmSubmit(ev) {
    ev.preventDefault();
    const challengeSnapshot = state.forgotHits.slice();
    if (!challengeSnapshot.length) return toast("Vui lòng xác minh lại từ Bước 1!", "err");
    const code = ($("fg-otp")?.value || "").trim();
    const newPassword = ($("fg-new-pw")?.value || "").trim();
    const newPassword2 = ($("fg-new-pw2")?.value || "").trim();
    if (newPassword !== newPassword2) return toast("Mật khẩu mới xác nhận không khớp!", "err");

    const btn = $("btn-fg-confirm-submit");
    const backBtn = $("btn-fg-back");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang đặt lại mật khẩu...";
    }
    if (backBtn) backBtn.disabled = true;
    try {
      const hits = await Promise.all(
        challengeSnapshot.map((h) =>
          fetchJson(h.apiUrl, "/api/portal/forgot-password/confirm", {
            method: "POST",
            body: {
              account: h.account,
              code,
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

      const accRecovered = challengeSnapshot[0].account;
      state.forgotHits = [];
      $("form-forgot-req")?.reset();
      $("form-forgot-confirm")?.reset();
      $("form-forgot-confirm")?.classList.add("hidden");
      $("form-forgot-req")?.classList.remove("hidden");
      updatePwStrength("", "fg-pw-fill", "fg-pw-text");
      if ($("login-account")) $("login-account").value = accRecovered;
      switchAuthTab("login");
      $("login-password")?.focus();
      toast("Đặt lại mật khẩu thành công! Hãy đăng nhập ngay.", "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Đặt Lại Mật Khẩu Ngay";
      }
      if (backBtn) backBtn.disabled = false;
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
    $("btn-ce-send-otp")?.addEventListener("click", handleChangeEmailSendOtp);
    $("form-change-email")?.addEventListener("submit", handleChangeEmailSubmit);
    $("form-change-pw")?.addEventListener("submit", handleChangePwSubmit);
    $("btn-del-send-otp")?.addEventListener("click", handleDeleteAccountSendOtp);
    $("form-delete-account")?.addEventListener("submit", handleDeleteAccountSubmit);
    $("hist-char-select")?.addEventListener("change", loadRechargeHistory);
    $("btn-refresh-me")?.addEventListener("click", () => refreshSessionMe(false));
    $("btn-logout")?.addEventListener("click", () => {
      state.sess = null;
      state.ceOtpApi = "";
      state.ceNeedsOldOtp = null;
      if (state.ceOtpTimer) {
        clearInterval(state.ceOtpTimer);
        state.ceOtpTimer = null;
      }
      state.ceOtpLeft = 0;
      state.delOtpApi = "";
      if (state.delOtpTimer) {
        clearInterval(state.delOtpTimer);
        state.delOtpTimer = null;
      }
      state.delOtpLeft = 0;
      if ($("btn-del-send-otp")) {
        $("btn-del-send-otp").disabled = false;
        $("btn-del-send-otp").textContent = "Gửi Mã OTP";
      }
      state.historyReqSeq += 1;
      $("gc-result-box")?.classList.add("hidden");
      if ($("dash-history-tbody")) $("dash-history-tbody").innerHTML = "";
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
