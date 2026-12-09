/* ==========================================================================
   InuYasha Portal — Homepage Controller (src/portal/js/home.js)
   Powers /trang-chu: Smart OS Download CTA, 1-Tap Quick Hub, Clickable
   Server Pills, Events/Notices Switcher (with Notice Modal), & Top 5 FAP/Lv
   ========================================================================== */
(function () {
  "use strict";

  const { $, escHtml, fmtNum, loadMergedOverview, readSession } = window.InuPortal;

  let _overview = null;
  let _newsTab = "events";
  let _lbTab = "fap";

  function applySmartOsCta() {
    const lbl = $("home-dl-cta-label");
    if (!lbl) return;
    const ua = navigator.userAgent || "";
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isWin = /Windows/i.test(ua);
    if (isIOS) lbl.textContent = "Cài Bản iOS";
    else if (isAndroid) lbl.textContent = "Tải APK Android";
    else if (isWin) lbl.textContent = "Tải Bản Windows PC";
    else lbl.textContent = "Tải App (PC / Mobile)";
  }

  function syncAccountTile() {
    const titleEl = $("home-tile-acc-title");
    const subEl = $("home-tile-acc-sub");
    if (!titleEl || !subEl) return;
    const sess = readSession?.();
    if (sess && sess.payToken && sess.account) {
      titleEl.textContent = sess.account;
      subEl.textContent = "Đã đăng nhập";
    } else {
      titleEl.textContent = "Tài Khoản";
      subEl.textContent = "Giftcode • Bảo mật";
    }
  }

  function renderNewsList() {
    const host = $("home-events-preview");
    if (!host || !_overview || !_overview.ok) return;

    if (_newsTab === "notices") {
      const notices = (_overview.notices || []).slice(0, 5);
      if (!notices.length) {
        host.innerHTML = '<div class="empty-state">Chưa có thông báo mới.</div>';
        return;
      }
      host.innerHTML = notices
        .map((nt, idx) => {
          const preview = String(nt.content || "").replace(/\s+/g, " ").trim();
          return `
            <button type="button" class="home-row-item is-clickable" data-notice-idx="${idx}">
              <div class="home-row-main">
                <div class="home-row-title">${escHtml(nt.title || "Thông báo hệ thống")}</div>
                <div class="home-row-sub">${escHtml(preview || "Nhấn để xem chi tiết thông báo")}</div>
              </div>
              <span class="badge badge-new">${escHtml(nt.tag || "Tin mới")}</span>
            </button>`;
        })
        .join("");

      host.querySelectorAll("[data-notice-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const nt = notices[Number(btn.dataset.noticeIdx)];
          if (nt && window.InuLayout?.openNoticeModal) {
            window.InuLayout.openNoticeModal(nt);
          }
        });
      });
      return;
    }

    const topEv = (_overview.events || []).slice(0, 5);
    if (!topEv.length) {
      host.innerHTML = '<div class="empty-state">Hiện chưa có sự kiện nào đang mở.</div>';
      return;
    }
    host.innerHTML = topEv
      .map((ev) => {
        const badge =
          ev.status === "upcoming"
            ? '<span class="badge badge-warn">Sắp mở</span>'
            : '<span class="badge badge-ok">Đang mở</span>';
        const timeStr = ev.permanent
          ? "Mở thường trực"
          : `${escHtml(ev.startDate || "")} → ${escHtml(ev.endDate || "")}`;
        return `
          <a class="home-row-item is-clickable" href="/su-kien">
            <div class="home-row-main">
              <div class="home-row-title">${escHtml(ev.name || ev.title || "Sự kiện")}</div>
              <div class="home-row-sub">${timeStr}</div>
            </div>
            ${badge}
          </a>`;
      })
      .join("");
  }

  function renderLeaderboardList() {
    const host = $("home-lb-preview");
    if (!host || !_overview || !_overview.ok) return;

    const list = (_lbTab === "lv" ? _overview.leaderboard?.lv : _overview.leaderboard?.fap) || [];
    const top5 = list.slice(0, 5);
    if (!top5.length) {
      host.innerHTML = '<div class="empty-state">Chưa có dữ liệu bảng xếp hạng.</div>';
      return;
    }
    host.innerHTML = top5
      .map((p, idx) => {
        const r = idx + 1;
        const cls = r === 1 ? "rank-1" : r === 2 ? "rank-2" : r === 3 ? "rank-3" : "";
        const metric = _lbTab === "lv" ? `Lv.${fmtNum(p.lv)}` : fmtNum(p.fap);
        const subMetric = _lbTab === "lv" ? `LC ${fmtNum(p.fap)}` : `Lv.${fmtNum(p.lv)}`;
        return `
          <div class="home-row-item">
            <div class="home-rank-left">
              <span class="rank-medal ${cls}">${r}</span>
              <div class="home-row-main">
                <div class="home-row-title">${escHtml(p.playerName)}</div>
                <div class="home-row-sub">${escHtml(p.serverName || "S" + p.serverId)} • ${subMetric} • VIP ${fmtNum(p.vip)}</div>
              </div>
            </div>
            <strong class="home-rank-val">${metric}</strong>
          </div>`;
      })
      .join("");
  }

  function wireTabs() {
    document.querySelectorAll("[data-news-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        _newsTab = btn.dataset.newsTab || "events";
        document.querySelectorAll("[data-news-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        renderNewsList();
      });
    });

    document.querySelectorAll("[data-lb-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        _lbTab = btn.dataset.lbTab || "fap";
        document.querySelectorAll("[data-lb-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        renderLeaderboardList();
      });
    });

    document.querySelectorAll("[data-mobile-pane]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.mobilePane;
        document.querySelectorAll("[data-mobile-pane]").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
        });
        document.querySelectorAll(".home-panel[data-pane]").forEach((panel) => {
          panel.classList.toggle("active", panel.dataset.pane === target);
        });
      });
    });
  }

  async function initHome(force = false) {
    const ov = await loadMergedOverview({ force });
    _overview = ov;

    const syncBadge = $("hero-sync-badge");
    const compactStats = $("home-compact-stats");

    if (!ov.ok) {
      if (syncBadge) syncBadge.textContent = "Đang đánh thức máy chủ...";
      if (compactStats) compactStats.textContent = "Đang kết nối lại";
      const errBox =
        '<div class="empty-state">Máy chủ đang khởi động lại, vui lòng thử lại sau vài giây.<br><button type="button" class="btn btn-ghost btn-sm" data-retry-overview style="margin-top:10px;">Thử Lại</button></div>';
      if ($("hero-servers-strip")) $("hero-servers-strip").innerHTML = errBox;
      if ($("home-events-preview")) $("home-events-preview").innerHTML = errBox;
      if ($("home-lb-preview")) $("home-lb-preview").innerHTML = errBox;
      document.querySelectorAll("[data-retry-overview]").forEach((btn) => {
        btn.addEventListener("click", () => initHome(true));
      });
      return;
    }

    if (syncBadge) {
      syncBadge.textContent = `Trực tuyến • ${fmtNum(ov.stats.totalOnline)} đang chơi`;
    }
    if (compactStats) {
      compactStats.textContent = `${fmtNum(ov.stats.totalPlayers)} chiến binh • ${ov.stats.totalServers} cụm`;
    }
    if (ov.version && $("footer-version")) {
      $("footer-version").textContent = "v." + ov.version;
    }

    const evCount = (ov.events || []).filter((e) => e.status !== "upcoming").length;
    const evSub = $("home-tile-events-sub");
    if (evSub && evCount > 0) {
      evSub.textContent = `${evCount} đang mở`;
    }

    // Compact clickable server pills
    const strip = $("hero-servers-strip");
    if (strip) {
      strip.innerHTML = ov.servers.length
        ? ov.servers
            .map((s) => {
              const isMaint = Boolean(s.maintenance || s.status === 0);
              const dotCls = isMaint ? "is-warn" : s.isNew ? "is-new" : "is-ok";
              const tag = isMaint ? "Bảo trì" : s.isNew ? "Mới" : s.isHot ? "Đông" : "Mượt";
              return `
                <a class="home-server-pill" href="/play.html" title="${escHtml(s.name)}">
                  <span class="home-srv-left">
                    <span class="home-srv-dot ${dotCls}"></span>
                    <span class="home-srv-name">${escHtml(s.name)}</span>
                  </span>
                  <span class="home-srv-tag ${dotCls}">${escHtml(tag)}</span>
                </a>`;
            })
            .join("")
        : '<div class="empty-state">Chưa có dữ liệu máy chủ.</div>';
    }

    renderNewsList();
    renderLeaderboardList();
  }

  function boot() {
    applySmartOsCta();
    syncAccountTile();
    wireTabs();
    window.addEventListener("inu:session-change", syncAccountTile);
    initHome();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
