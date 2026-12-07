/* ==========================================================================
   InuYasha Official Web Portal Controller (src/portal_app.js — r380)
   Multi-cluster S1/S2/S3 discovery, unified SSO with nap.html (inu_pay_session),
   Full Account Management Hub (Overview, Security Meter, Characters, Giftcode,
   Profile, Password, Recharge History), Live Events, Notices, Leaderboard,
   and Mobile Bottom Nav / Scroll-Spy.
   ========================================================================== */
(function () {
  "use strict";

  const SESSION_KEY = "inu_pay_session";
  const DEFAULT_PRIMARY_API =
    (window.__INU_API_BASE__ && String(window.__INU_API_BASE__).trim()) ||
    (/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)
      ? location.origin
      : "https://inuyasha-server.onrender.com");

  const FALLBACK_CLUSTERS = [
    { id: 1, name: "S1 - Thiết Toái Nha", apiUrl: "https://inuyasha-server.onrender.com" },
    { id: 2, name: "S2 - Thiên Sinh Nha", apiUrl: "https://inuyasha-server-2.onrender.com" },
    { id: 3, name: "S3 - Tùng Vân Nha", apiUrl: "https://inuyasha-server-s3.onrender.com" },
  ];

  const state = {
    clusters: [],
    servers: [],
    events: [],
    notices: [],
    leaderboard: { fap: [], lv: [] },
    lbServerFilter: "all",
    lbKind: "fap",
    // Auth / SSO state (exact shape shared with nap.html)
    payToken: "",
    clusterTokens: {},
    account: "",
    accountId: "",
    profile: { email: "", phone: "", createdAt: 0, lastLoginAt: 0 },
    characters: [],
    selectedPlayerId: "",
    config: null,
  };

  const $ = (id) => document.getElementById(id);

  function normApi(url) {
    return String(url || "")
      .trim()
      .replace(/\/+$/, "");
  }

  function escHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtNum(n) {
    const num = Number(n || 0);
    if (!Number.isFinite(num)) return "0";
    return Math.trunc(num).toLocaleString("vi-VN");
  }

  function fmtVnd(n) {
    return fmtNum(n) + " đ";
  }

  function fmtTs(sec) {
    const s = Number(sec || 0);
    if (!s) return "--";
    try {
      const d = new Date(s > 1e12 ? s : s * 1000);
      return d.toLocaleString("vi-VN", {
        hour12: false,
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "--";
    }
  }

  function toast(msg, kind = "info") {
    const box = $("toast-container");
    if (!box) return;
    const el = document.createElement("div");
    el.className = "toast" + (kind === "ok" ? " toast-ok" : kind === "err" ? " toast-err" : "");
    el.textContent = String(msg || "");
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 3600);
  }

  async function fetchJson(baseUrl, path, opts = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || 10000);
    try {
      const headers = Object.assign({ Accept: "application/json" }, opts.headers || {});
      let body = opts.body;
      if (body && typeof body === "object" && !(body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify(body);
      }
      const res = await fetch(normApi(baseUrl) + path, {
        method: opts.method || "GET",
        headers,
        body,
        signal: ctrl.signal,
      });
      const text = await res.text();
      let data = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { ok: false, error: `HTTP ${res.status}` };
      }
      return { ok: res.ok && data.ok !== false, status: res.status, data };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        data: {
          ok: false,
          error: err?.name === "AbortError" ? "Máy chủ phản hồi chậm, vui lòng thử lại." : String(err?.message || err),
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------- Cluster Discovery (S1/S2/S3) ---------- */
  async function discoverClusters() {
    const primary = normApi(DEFAULT_PRIMARY_API);
    const map = new Map();
    const addCluster = (apiUrl, id, name) => {
      const clean = normApi(apiUrl);
      if (!clean || !/^https?:\/\//i.test(clean)) return;
      if (!map.has(clean)) {
        map.set(clean, { apiUrl: clean, serverIds: new Set(), name: name || "" });
      }
      const entry = map.get(clean);
      if (id) entry.serverIds.add(Number(id));
      if (name && !entry.name) entry.name = name;
    };

    addCluster(primary, 1, "S1");

    try {
      const r = await fetchJson(primary, "/api/serverlist", { timeoutMs: 7000 });
      const rawList =
        r.data?.ServerList ||
        r.data?.Value?.ServerList ||
        r.data?.servers ||
        (Array.isArray(r.data) ? r.data : []);
      if (Array.isArray(rawList)) {
        for (const s of rawList) {
          const url = s.ApiUrl || s.apiUrl || s.ServerUrl || s.url || primary;
          const sid = Number(s.ServerId || s.Id || s.id || 0);
          const sname = String(s.ServerName || s.Name || s.name || "");
          addCluster(url, sid, sname);
        }
      }
    } catch {}

    if (!/^(localhost|127\.0\.0\.1)$/i.test(location.hostname)) {
      for (const fb of FALLBACK_CLUSTERS) {
        addCluster(fb.apiUrl, fb.id, fb.name);
      }
    }

    state.clusters = Array.from(map.values()).map((c) => ({
      apiUrl: c.apiUrl,
      name: c.name,
      serverIds: Array.from(c.serverIds).sort((a, b) => a - b),
    }));
  }

  /* ---------- Live Portal Overview ---------- */
  async function loadPortalOverview() {
    const results = await Promise.all(
      state.clusters.map(async (cl) => {
        const res = await fetchJson(cl.apiUrl, "/api/portal/overview?limit=15", { timeoutMs: 9000 });
        return { cluster: cl, res };
      })
    );

    const primaryHit = results.find((x) => x.res.ok && x.res.data?.ok);
    const syncBadge = $("hero-sync-badge");
    if (!primaryHit) {
      if (syncBadge) {
        syncBadge.textContent = "Đang đánh thức máy chủ...";
        syncBadge.className = "badge badge-warn";
      }
      renderEmptyOverview();
      return;
    }

    if (syncBadge) {
      syncBadge.textContent = "Trực tuyến 24/7";
      syncBadge.className = "badge badge-ok";
    }

    if (primaryHit.res.data.version && $("footer-version")) {
      $("footer-version").textContent = "v." + primaryHit.res.data.version;
    }

    const serverMap = new Map();
    const baseServers = Array.isArray(primaryHit.res.data.servers) ? primaryHit.res.data.servers : [];
    for (const s of baseServers) {
      serverMap.set(Number(s.id), Object.assign({ online: true }, s));
    }

    let totalPlayers = 0;
    let totalOnline = 0;
    const fapRows = [];
    const lvRows = [];
    const seenPid = new Set();

    for (const hit of results) {
      if (!hit.res.ok || !hit.res.data?.ok) continue;
      const d = hit.res.data;
      totalPlayers += Number(d.stats?.totalPlayers || 0);
      totalOnline += Number(d.stats?.activeRecent || 0);

      for (const s of Array.isArray(d.servers) ? d.servers : []) {
        if (!serverMap.has(Number(s.id))) {
          serverMap.set(Number(s.id), Object.assign({ online: true }, s));
        }
      }

      const mergeLb = (arr, target, keyPrefix) => {
        for (const row of Array.isArray(arr) ? arr : []) {
          const uniq = `${keyPrefix}:${row.playerId}:${row.serverId}`;
          if (seenPid.has(uniq)) continue;
          seenPid.add(uniq);
          target.push(row);
        }
      };
      mergeLb(d.leaderboard?.fap, fapRows, "fap");
      mergeLb(d.leaderboard?.lv, lvRows, "lv");
    }

    state.servers = Array.from(serverMap.values()).sort((a, b) => a.id - b.id);
    state.events = Array.isArray(primaryHit.res.data.events) ? primaryHit.res.data.events : [];
    state.notices = Array.isArray(primaryHit.res.data.notices) ? primaryHit.res.data.notices : [];
    state.leaderboard = {
      fap: fapRows.sort((a, b) => (b.fap - a.fap) || (b.lv - a.lv)),
      lv: lvRows.sort((a, b) => (b.lv - a.lv) || (b.fap - a.fap)),
    };

    if ($("stat-total-players")) $("stat-total-players").textContent = fmtNum(totalPlayers);
    if ($("stat-online-now")) $("stat-online-now").textContent = fmtNum(Math.max(totalOnline, state.servers.length));
    if ($("stat-total-servers")) $("stat-total-servers").textContent = String(state.servers.length || 3);

    renderHeroServers();
    renderEvents();
    renderNotices();
    renderLeaderboardFilters();
    renderLeaderboard();
  }

  function renderEmptyOverview() {
    if ($("hero-servers-strip")) {
      $("hero-servers-strip").innerHTML =
        '<div class="empty-state">Máy chủ đang khởi động lại, vui lòng tải lại sau vài giây.</div>';
    }
    if ($("events-list")) $("events-list").innerHTML = '<div class="empty-state">Chưa tải được danh sách sự kiện.</div>';
    if ($("notices-list")) $("notices-list").innerHTML = '<div class="empty-state">Chưa tải được thông báo mới.</div>';
  }

  function renderHeroServers() {
    const el = $("hero-servers-strip");
    if (!el) return;
    if (!state.servers.length) {
      el.innerHTML = '<div class="empty-state">Chưa có dữ liệu máy chủ.</div>';
      return;
    }
    el.innerHTML = state.servers
      .map((s) => {
        let bCls = "badge-ok";
        if (s.maintenance || s.status === 0) bCls = "badge-warn";
        else if (s.isNew) bCls = "badge-new";
        else if (s.isHot) bCls = "badge-hot";
        return `
          <div class="server-item">
            <div>
              <div class="server-name">${escHtml(s.name)}</div>
              <div class="server-sub">${s.maintenance ? escHtml(s.maintenanceMsg || "Đang bảo trì") : "Sẵn sàng chiến đấu • Web / PC / Mobile"}</div>
            </div>
            <span class="badge ${bCls}">${escHtml(s.statusLabel || "Hoạt Động")}</span>
          </div>`;
      })
      .join("");
  }

  function renderEvents() {
    const el = $("events-list");
    if (!el) return;
    if (!state.events.length) {
      el.innerHTML = '<div class="empty-state">Hiện chưa có sự kiện giới hạn nào đang mở.</div>';
      return;
    }
    el.innerHTML = state.events
      .map((ev) => {
        const badge =
          ev.status === "upcoming"
            ? '<span class="badge badge-warn">Sắp Mở</span>'
            : '<span class="badge badge-ok">Đang Diễn Ra</span>';
        const timeStr = ev.permanent
          ? "Mở thường trực"
          : `${escHtml(ev.startDate || "")} → ${escHtml(ev.endDate || "")}`;
        return `
          <div class="event-row">
            <div>
              <div class="event-name">${escHtml(ev.name)}</div>
              <div class="event-dates">${timeStr}</div>
            </div>
            ${badge}
          </div>`;
      })
      .join("");
  }

  function renderNotices() {
    const el = $("notices-list");
    if (!el) return;
    if (!state.notices.length) {
      el.innerHTML = '<div class="empty-state">Chưa có thông báo mới từ Ban Quản Trị.</div>';
      return;
    }
    el.innerHTML = state.notices
      .map((n, idx) => {
        const plainPreview = String(n.content || "").replace(/\s+/g, " ").trim().slice(0, 110);
        return `
          <button type="button" class="notice-row" data-notice-idx="${idx}">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:3px;">
                <span class="badge badge-new">${escHtml(n.tag || "Thông Báo")}</span>
                <span class="notice-title">${escHtml(n.title)}</span>
              </div>
              <div class="notice-preview">${escHtml(plainPreview)}</div>
            </div>
            <span style="color:var(--gold);font-weight:700;font-size:13px;flex-shrink:0;">Xem →</span>
          </button>`;
      })
      .join("");

    el.querySelectorAll("[data-notice-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = state.notices[Number(btn.dataset.noticeIdx)];
        if (item) openNoticeModal(item);
      });
    });
  }

  function openNoticeModal(notice) {
    const modal = $("notice-modal");
    if (!modal) return;
    $("notice-modal-tag").textContent = notice.tag || "Thông Báo";
    $("notice-modal-title").textContent = notice.title || "Thông Báo Hệ Thống";
    $("notice-modal-body").textContent = notice.content || "(Không có nội dung)";
    modal.classList.remove("hidden");
  }

  function closeNoticeModal() {
    const modal = $("notice-modal");
    if (modal) modal.classList.add("hidden");
  }

  function renderLeaderboardFilters() {
    const group = $("lb-server-pills");
    if (!group) return;
    const pills = [
      '<button type="button" class="pill-btn' +
        (state.lbServerFilter === "all" ? " active" : "") +
        '" data-lb-server="all">Tất Cả Cụm</button>',
    ];
    for (const s of state.servers) {
      const sid = String(s.id);
      const active = state.lbServerFilter === sid ? " active" : "";
      pills.push(`<button type="button" class="pill-btn${active}" data-lb-server="${escHtml(sid)}">S${escHtml(sid)}</button>`);
    }
    group.innerHTML = pills.join("");
    group.querySelectorAll("[data-lb-server]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lbServerFilter = btn.dataset.lbServer || "all";
        group.querySelectorAll(".pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderLeaderboard();
      });
    });
  }

  function renderLeaderboard() {
    const tbody = $("leaderboard-tbody");
    if (!tbody) return;
    const list = (state.lbKind === "lv" ? state.leaderboard.lv : state.leaderboard.fap) || [];
    const filtered =
      state.lbServerFilter === "all"
        ? list
        : list.filter((p) => String(p.serverId) === String(state.lbServerFilter));
    const top10 = filtered.slice(0, 10);

    if (!top10.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:22px;">Chưa có dữ liệu bảng xếp hạng cho máy chủ này.</td></tr>';
      return;
    }

    tbody.innerHTML = top10
      .map((p, idx) => {
        const rank = idx + 1;
        const medalCls = rank === 1 ? "rank-1" : rank === 2 ? "rank-2" : rank === 3 ? "rank-3" : "";
        return `
          <tr>
            <td><span class="rank-medal ${medalCls}">${rank}</span></td>
            <td style="font-weight:700;color:#fff;">${escHtml(p.playerName)}</td>
            <td><span class="badge badge-shikon">${escHtml(p.serverName || "S" + p.serverId)}</span></td>
            <td>Lv.${fmtNum(p.lv)}</td>
            <td><span class="badge badge-new">VIP ${fmtNum(p.vip)}</span></td>
            <td style="text-align:right;font-weight:800;color:var(--gold-soft);">${fmtNum(p.fap)}</td>
          </tr>`;
      })
      .join("");
  }

  /* ---------- Unified Account SSO (inu_pay_session) ---------- */
  function saveSession() {
    if (!state.payToken) {
      sessionStorage.removeItem(SESSION_KEY);
      return;
    }
    sessionStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        payToken: state.payToken,
        clusterTokens: state.clusterTokens,
        account: state.account,
        accountId: state.accountId,
        profile: state.profile,
        characters: state.characters,
        selectedPlayerId: state.selectedPlayerId || state.characters[0]?.playerId || "",
        config: state.config,
      })
    );
  }

  function clearSession() {
    state.payToken = "";
    state.clusterTokens = {};
    state.account = "";
    state.accountId = "";
    state.profile = { email: "", phone: "", createdAt: 0, lastLoginAt: 0 };
    state.characters = [];
    state.selectedPlayerId = "";
    state.config = null;
    sessionStorage.removeItem(SESSION_KEY);
    renderAuthUI();
  }

  function restoreSessionFromStorage() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      if (saved && saved.payToken) {
        state.payToken = saved.payToken;
        state.clusterTokens = saved.clusterTokens || {};
        state.account = saved.account || "";
        state.accountId = saved.accountId || "";
        state.profile = Object.assign({ email: "", phone: "", createdAt: 0, lastLoginAt: 0 }, saved.profile || {});
        state.characters = Array.isArray(saved.characters) ? saved.characters : [];
        state.selectedPlayerId = saved.selectedPlayerId || state.characters[0]?.playerId || "";
        state.config = saved.config || null;
        return true;
      }
    } catch {}
    return false;
  }

  function renderAccountOverview() {
    const chars = state.characters || [];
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

    // Security score calculation (25% account + 25% character + 25% email + 25% phone)
    const hasChar = chars.length > 0;
    const hasEmail = Boolean(state.profile?.email);
    const hasPhone = Boolean(state.profile?.phone);
    const score = 25 + (hasChar ? 25 : 0) + (hasEmail ? 25 : 0) + (hasPhone ? 25 : 0);

    if ($("ov-kpi-sec-pct")) $("ov-kpi-sec-pct").textContent = score + "%";
    if ($("ov-sec-fill")) $("ov-sec-fill").style.width = score + "%";
    const secLabel = score >= 100 ? "An Toàn Tối Đa" : score >= 75 ? "Khá Tốt" : "Nên liên kết Email & SĐT";
    if ($("ov-kpi-sec-label")) $("ov-kpi-sec-label").textContent = secLabel;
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

    if ($("sec-info-account")) $("sec-info-account").textContent = state.account || "---";
    if ($("sec-info-id")) $("sec-info-id").textContent = state.accountId || state.profile?.accountId || "---";
    if ($("sec-info-login")) {
      $("sec-info-login").textContent = state.profile?.lastLoginAt ? fmtTs(state.profile.lastLoginAt) : "Vừa đăng nhập";
    }
  }

  function renderAuthUI() {
    const guest = $("acc-guest-view");
    const dash = $("acc-dashboard-view");
    const navPill = $("nav-account-btn");
    const navLbl = $("nav-account-label");

    if (!state.payToken) {
      guest?.classList.remove("hidden");
      dash?.classList.add("hidden");
      navPill?.classList.remove("logged-in");
      if (navLbl) navLbl.textContent = "Đăng Nhập";
      return;
    }

    guest?.classList.add("hidden");
    dash?.classList.remove("hidden");
    navPill?.classList.add("logged-in");
    if (navLbl) navLbl.textContent = state.account || "Tài Khoản";

    const initial = (state.account || "I").trim().charAt(0).toUpperCase();
    if ($("dash-avatar")) $("dash-avatar").textContent = initial;
    if ($("dash-username")) $("dash-username").textContent = state.account || "Chiến Binh";
    if ($("dash-char-count")) $("dash-char-count").textContent = `${state.characters.length} nhân vật`;

    const parts = [];
    if (state.profile?.email) parts.push("Email: " + state.profile.email);
    if (state.profile?.phone) parts.push("SĐT: " + state.profile.phone);
    if ($("dash-email-phone")) {
      $("dash-email-phone").textContent = parts.length ? parts.join(" • ") : "Chưa liên kết Email / SĐT";
    }

    if ($("prof-email")) $("prof-email").value = state.profile?.email || "";
    if ($("prof-phone")) $("prof-phone").value = state.profile?.phone || "";

    renderAccountOverview();
    renderCharactersGrid();
    populateCharSelects();
  }

  function renderCharactersGrid() {
    const grid = $("dash-chars-grid");
    if (!grid) return;
    if (!state.characters.length) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          Tài khoản <strong>${escHtml(state.account)}</strong> chưa tạo nhân vật trên cụm S1/S2/S3.<br>
          <a class="btn btn-crimson btn-sm" href="./play.html" style="margin-top:12px;">Vào Game Tạo Nhân Vật Ngay</a>
        </div>`;
      return;
    }

    grid.innerHTML = state.characters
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
        state.selectedPlayerId = btn.dataset.charTopup || "";
        saveSession();
        location.href = "./nap.html";
      });
    });

    grid.querySelectorAll("[data-char-gc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.charGc || "";
        state.selectedPlayerId = pid;
        if ($("gc-char-select")) $("gc-char-select").value = pid;
        switchDashTab("giftcode");
        $("gc-code-input")?.focus();
      });
    });
  }

  function populateCharSelects() {
    const opts = state.characters.length
      ? state.characters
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
      if (state.selectedPlayerId && state.characters.some((c) => c.playerId === state.selectedPlayerId)) {
        sel.value = state.selectedPlayerId;
      }
    }
  }

  function findCharById(pid) {
    return state.characters.find((c) => String(c.playerId) === String(pid)) || null;
  }

  function getTokenForApi(apiUrl) {
    const clean = normApi(apiUrl);
    return state.clusterTokens[clean] || state.payToken || "";
  }

  /* ---------- Auth Actions: Login / Register / Refresh Me ---------- */
  async function handleLoginSubmit(ev) {
    ev.preventDefault();
    const acc = ($("login-account")?.value || "").trim();
    const pwd = ($("login-password")?.value || "").trim();
    if (!acc || !pwd) {
      toast("Vui lòng nhập đầy đủ tài khoản và mật khẩu!", "err");
      return;
    }

    const btn = $("btn-login-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang xác thực trên S1 / S2 / S3...";
    }

    try {
      const hits = await Promise.all(
        state.clusters.map(async (cl) => {
          const res = await fetchJson(cl.apiUrl, "/api/portal/login", {
            method: "POST",
            body: { account: acc, password: pwd },
            timeoutMs: 12000,
          });
          return { cluster: cl, res };
        })
      );

      const okHits = hits.filter((h) => h.res.ok && h.res.data?.ok && h.res.data?.payToken);
      if (!okHits.length) {
        const firstErr =
          hits.find((h) => h.res.status === 401)?.res.data?.error ||
          hits.find((h) => h.res.data?.error)?.res.data?.error ||
          "Sai tài khoản hoặc mật khẩu!";
        toast(firstErr, "err");
        return;
      }

      const clusterTokens = {};
      const mergedChars = [];
      const seenKey = new Set();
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
        if (pf.createdAt && (!mergedProfile.createdAt || pf.createdAt < mergedProfile.createdAt)) {
          mergedProfile.createdAt = pf.createdAt;
        }
        if (pf.lastLoginAt && pf.lastLoginAt > mergedProfile.lastLoginAt) {
          mergedProfile.lastLoginAt = pf.lastLoginAt;
        }

        for (const ch of Array.isArray(h.res.data.characters) ? h.res.data.characters : []) {
          const k = `${ch.serverId}:${ch.playerId}`;
          if (seenKey.has(k)) continue;
          seenKey.add(k);
          mergedChars.push(Object.assign({}, ch, { apiUrl: api }));
        }
      }

      mergedChars.sort((a, b) => (a.serverId - b.serverId) || (b.lv - a.lv));
      state.clusterTokens = clusterTokens;
      state.payToken = okHits[0].res.data.payToken;
      state.account = okHits[0].res.data.account || acc;
      state.accountId = okHits[0].res.data.accountId || "";
      state.profile = mergedProfile;
      state.characters = mergedChars;
      state.selectedPlayerId = mergedChars[0]?.playerId || "";
      state.config = pickedCfg || okHits[0].res.data.config || null;

      saveSession();
      renderAuthUI();
      $("login-password").value = "";
      toast(`Đăng nhập thành công! Tìm thấy ${mergedChars.length} nhân vật.`, "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Đăng Nhập Quản Lý Tài Khoản";
      }
    }
  }

  async function handleRegisterSubmit(ev) {
    ev.preventDefault();
    const acc = ($("reg-account")?.value || "").trim().toLowerCase();
    const pwd = ($("reg-password")?.value || "").trim();
    const pwd2 = ($("reg-password2")?.value || "").trim();
    const email = ($("reg-email")?.value || "").trim();
    const phone = ($("reg-phone")?.value || "").trim();

    if (pwd !== pwd2) {
      toast("Mật khẩu xác nhận không khớp!", "err");
      return;
    }

    const btn = $("btn-reg-submit");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Đang tạo tài khoản...";
    }

    try {
      const primary = state.clusters[0]?.apiUrl || DEFAULT_PRIMARY_API;
      const res = await fetchJson(primary, "/api/portal/register", {
        method: "POST",
        body: { account: acc, password: pwd, email, phone },
        timeoutMs: 12000,
      });
      if (!res.ok || !res.data?.ok) {
        toast(res.data?.error || "Đăng ký thất bại!", "err");
        return;
      }

      const api = normApi(primary);
      state.payToken = res.data.payToken;
      state.clusterTokens = { [api]: res.data.payToken };
      state.account = res.data.account || acc;
      state.accountId = res.data.accountId || "";
      state.profile = Object.assign({ email, phone, createdAt: 0, lastLoginAt: 0 }, res.data.profile || {});
      state.characters = [];
      state.selectedPlayerId = "";
      state.config = res.data.config || null;

      saveSession();
      renderAuthUI();
      $("form-register")?.reset();
      toast("Tạo tài khoản thành công! Nhấn 'Vào Game' để tạo nhân vật.", "ok");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Tạo Tài Khoản & Vào Cổng";
      }
    }
  }

  async function refreshSessionMe(silent = false) {
    const entries = Object.entries(state.clusterTokens || {});
    if (!entries.length && state.payToken) {
      entries.push([normApi(state.clusters[0]?.apiUrl || DEFAULT_PRIMARY_API), state.payToken]);
    }
    if (!entries.length) return;

    const hits = await Promise.all(
      entries.map(async ([api, tok]) => {
        const res = await fetchJson(api, "/api/portal/me", {
          headers: { Authorization: "Bearer " + tok },
          timeoutMs: 9000,
        });
        return { api, tok, res };
      })
    );

    const okHits = hits.filter((h) => h.res.ok && h.res.data?.ok);
    if (!okHits.length) {
      if (hits.some((h) => h.res.status === 401)) {
        clearSession();
        if (!silent) toast("Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.", "err");
      }
      return;
    }

    const mergedChars = [];
    const seen = new Set();
    let mergedProfile = Object.assign({ email: "", phone: "", createdAt: 0, lastLoginAt: 0 }, state.profile);
    for (const h of okHits) {
      if (!state.accountId && h.res.data.accountId) state.accountId = h.res.data.accountId;
      const pf = h.res.data.profile || {};
      if (pf.email) mergedProfile.email = pf.email;
      if (pf.phone) mergedProfile.phone = pf.phone;
      if (pf.lastLoginAt && pf.lastLoginAt > (mergedProfile.lastLoginAt || 0)) {
        mergedProfile.lastLoginAt = pf.lastLoginAt;
      }
      for (const ch of Array.isArray(h.res.data.characters) ? h.res.data.characters : []) {
        const k = `${ch.serverId}:${ch.playerId}`;
        if (seen.has(k)) continue;
        seen.add(k);
        mergedChars.push(Object.assign({}, ch, { apiUrl: h.api }));
      }
    }
    mergedChars.sort((a, b) => (a.serverId - b.serverId) || (b.lv - a.lv));
    state.profile = mergedProfile;
    state.characters = mergedChars;
    if (!mergedChars.some((c) => c.playerId === state.selectedPlayerId)) {
      state.selectedPlayerId = mergedChars[0]?.playerId || "";
    }
    saveSession();
    renderAuthUI();
    if (!silent) toast("Đã cập nhật dữ liệu tài khoản mới nhất!", "ok");
  }

  /* ---------- Giftcode, Profile, Password, Recharge History ---------- */
  async function handleGiftcodeSubmit(ev) {
    ev.preventDefault();
    const pid = $("gc-char-select")?.value || "";
    const code = ($("gc-code-input")?.value || "").trim().toUpperCase();
    const ch = findCharById(pid);
    if (!ch) {
      toast("Vui lòng chọn nhân vật hợp lệ (hãy vào game tạo nhân vật trước)!", "err");
      return;
    }
    if (!code) {
      toast("Vui lòng nhập mã Giftcode!", "err");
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
      const api = ch.apiUrl || state.clusters[0]?.apiUrl || DEFAULT_PRIMARY_API;
      const res = await fetchJson(api, "/api/portal/redeem-giftcode", {
        method: "POST",
        headers: { Authorization: "Bearer " + getTokenForApi(api) },
        body: { playerId: pid, code },
        timeoutMs: 12000,
      });

      if (!res.ok || !res.data?.ok) {
        toast(res.data?.error || "Không thể đổi mã Giftcode này!", "err");
        return;
      }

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
    const entries = Object.entries(state.clusterTokens || {});
    if (!entries.length) {
      toast("Vui lòng đăng nhập lại!", "err");
      return;
    }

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
      if (!okHit) {
        toast(hits[0]?.data?.error || "Lưu hồ sơ thất bại!", "err");
        return;
      }
      state.profile = Object.assign(state.profile, okHit.data.profile || { email, phone });
      saveSession();
      renderAuthUI();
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
    if (newPassword !== newPassword2) {
      toast("Mật khẩu mới xác nhận không khớp!", "err");
      return;
    }

    const entries = Object.entries(state.clusterTokens || {});
    if (!entries.length) {
      toast("Vui lòng đăng nhập lại!", "err");
      return;
    }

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
      if (!okCount) {
        toast(hits[0]?.data?.error || "Đổi mật khẩu thất bại!", "err");
        return;
      }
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

    const api = ch.apiUrl || state.clusters[0]?.apiUrl || DEFAULT_PRIMARY_API;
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
    for (const o of list) {
      const st = String(o.Status || "").toLowerCase();
      if (st === "paid" || st === "completed" || st === "fulfilled") {
        paidCount += 1;
        paidTotal += Number(o.AmountVnd || 0);
      }
    }
    if (badge) {
      badge.textContent = `${paidCount} đơn thành công • ${fmtVnd(paidTotal)}`;
    }

    if (!list.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:22px;">Nhân vật này chưa có giao dịch nạp nào.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map((o) => {
        const st = String(o.Status || "").toLowerCase();
        let stBadge = '<span class="badge badge-warn">Chờ CK</span>';
        if (st === "paid" || st === "completed" || st === "fulfilled") {
          stBadge = '<span class="badge badge-ok">Thành Công</span>';
        } else if (st === "expired" || st === "cancelled") {
          stBadge = '<span class="badge badge-hot">Hết Hạn</span>';
        }
        const payCode = o.PayCode || o.OrderId || "";
        return `
          <tr>
            <td style="font-weight:700;color:var(--gold-soft);">${escHtml(payCode)}</td>
            <td>${escHtml(o.ProductName || o.ProductId || "Gói Nạp")}</td>
            <td style="font-weight:700;">${fmtVnd(o.AmountVnd || 0)}</td>
            <td>${stBadge}</td>
            <td>${fmtTs(o.CreatedAt || o.PaidAt)}</td>
            <td><a class="btn btn-ghost btn-sm" href="./nap.html?order=${encodeURIComponent(payCode)}">Chi Tiết</a></td>
          </tr>`;
      })
      .join("");
  }

  /* ---------- UI Helpers: Tabs, Pw Strength, Scroll-Spy ---------- */
  function switchDashTab(tabName) {
    document.querySelectorAll("[data-dash-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.dashTab === tabName);
    });
    for (const p of ["overview", "chars", "giftcode", "security", "history"]) {
      const el = $("dash-panel-" + p);
      if (el) el.classList.toggle("hidden", p !== tabName);
    }
    if (tabName === "history") {
      loadRechargeHistory();
    }
  }

  function updatePwStrength(pw) {
    const fill = $("pw-strength-fill");
    const txt = $("pw-strength-text");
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

  function initScrollSpy() {
    const sections = ["trang-chu", "tai-khoan", "su-kien", "bang-xep-hang", "tai-game"]
      .map((id) => $(id))
      .filter(Boolean);
    if (!sections.length || !("IntersectionObserver" in window)) return;

    const setActive = (id) => {
      document.querySelectorAll("[data-nav-sec]").forEach((a) => {
        a.classList.toggle("active", a.dataset.navSec === id);
      });
      document.querySelectorAll("[data-mbn]").forEach((a) => {
        a.classList.toggle("active", a.dataset.mbn === id);
      });
    };

    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible?.target?.id) setActive(visible.target.id);
      },
      { rootMargin: "-25% 0px -55% 0px", threshold: [0.1, 0.35] }
    );
    sections.forEach((s) => obs.observe(s));
  }

  function wireEvents() {
    // Mobile menu
    const burger = $("btn-mobile-menu");
    const drawer = $("mobile-drawer");
    if (burger && drawer) {
      burger.addEventListener("click", () => {
        const open = drawer.classList.toggle("open");
        burger.setAttribute("aria-expanded", String(open));
        drawer.setAttribute("aria-hidden", String(!open));
      });
      drawer.querySelectorAll("a").forEach((a) => {
        a.addEventListener("click", () => {
          drawer.classList.remove("open");
          burger.setAttribute("aria-expanded", "false");
          drawer.setAttribute("aria-hidden", "true");
        });
      });
    }

    // Auth Login/Register tabs
    document.querySelectorAll("[data-auth-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.authTab;
        document.querySelectorAll("[data-auth-tab]").forEach((b) => {
          const isAct = b === btn;
          b.classList.toggle("active", isAct);
          b.setAttribute("aria-selected", String(isAct));
        });
        $("form-login")?.classList.toggle("hidden", tab !== "login");
        $("form-register")?.classList.toggle("hidden", tab !== "register");
      });
    });

    // Dashboard sub-tabs & Quick-Action tiles
    document.querySelectorAll("[data-dash-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchDashTab(btn.dataset.dashTab));
    });
    document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchDashTab(btn.dataset.jumpTab));
    });

    // Show/Hide password toggles
    document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = $(btn.dataset.togglePw);
        if (!inp) return;
        const showing = inp.type === "text";
        inp.type = showing ? "password" : "text";
        btn.textContent = showing ? "Hiện" : "Ẩn";
      });
    });

    // Password strength meter
    $("pw-new")?.addEventListener("input", (e) => updatePwStrength(e.target.value));

    // Giftcode Paste button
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

    // Leaderboard kind tabs
    document.querySelectorAll("[data-lb-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lbKind = btn.dataset.lbKind || "fap";
        document.querySelectorAll("[data-lb-kind]").forEach((b) => b.classList.toggle("active", b === btn));
        renderLeaderboard();
      });
    });

    // Forms & buttons
    $("form-login")?.addEventListener("submit", handleLoginSubmit);
    $("form-register")?.addEventListener("submit", handleRegisterSubmit);
    $("form-giftcode")?.addEventListener("submit", handleGiftcodeSubmit);
    $("form-profile")?.addEventListener("submit", handleProfileSubmit);
    $("form-change-pw")?.addEventListener("submit", handleChangePwSubmit);
    $("hist-char-select")?.addEventListener("change", loadRechargeHistory);
    $("btn-refresh-me")?.addEventListener("click", () => refreshSessionMe(false));
    $("btn-logout")?.addEventListener("click", () => {
      clearSession();
      toast("Đã đăng xuất khỏi tài khoản.");
    });

    // Notice modal close
    $("notice-modal-close")?.addEventListener("click", closeNoticeModal);
    $("notice-modal")?.addEventListener("click", (e) => {
      if (e.target === $("notice-modal")) closeNoticeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeNoticeModal();
    });
  }

  function registerServiceWorkerWebOnly() {
    if (!("serviceWorker" in navigator)) return;
    const isNative = Boolean(
      window.__INU_NATIVE_APP__ ||
      window.__INU_ELECTRON__ ||
      window.Capacitor?.isNativePlatform?.() ||
      /^(capacitor|app):$/.test(location.protocol)
    );
    if (isNative) return;
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  async function boot() {
    wireEvents();
    initScrollSpy();
    registerServiceWorkerWebOnly();
    const hadSession = restoreSessionFromStorage();
    renderAuthUI();
    await discoverClusters();
    await Promise.all([
      loadPortalOverview(),
      hadSession ? refreshSessionMe(true) : Promise.resolve(),
    ]);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
