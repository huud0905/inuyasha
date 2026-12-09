/* ==========================================================================
   InuYasha Portal — Homepage Controller (src/portal/js/home.js)
   Powers /trang-chu: Live Server Status, Stats, Preview Events & Top 5 FAP
   ========================================================================== */
(function () {
  "use strict";

  const { $, escHtml, fmtNum, loadMergedOverview } = window.InuPortal;

  async function initHome(force = false) {
    const ov = await loadMergedOverview({ force });
    const syncBadge = $("hero-sync-badge");

    if (!ov.ok) {
      if (syncBadge) {
        syncBadge.textContent = "Đang đánh thức máy chủ...";
        syncBadge.className = "badge badge-warn";
      }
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
      syncBadge.textContent = "Trực tuyến 24/7";
      syncBadge.className = "badge badge-ok";
    }
    if (ov.version && $("footer-version")) {
      $("footer-version").textContent = "v." + ov.version;
    }

    if ($("stat-total-players")) $("stat-total-players").textContent = fmtNum(ov.stats.totalPlayers);
    if ($("stat-online-now")) $("stat-online-now").textContent = fmtNum(ov.stats.totalOnline);
    if ($("stat-total-servers")) $("stat-total-servers").textContent = String(ov.stats.totalServers);

    // Server status cards
    const strip = $("hero-servers-strip");
    if (strip) {
      strip.innerHTML = ov.servers.length
        ? ov.servers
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
            .join("")
        : '<div class="empty-state">Chưa có dữ liệu máy chủ.</div>';
    }

    // Mini Preview: Top 4 Events
    const evHost = $("home-events-preview");
    if (evHost) {
      const topEv = (ov.events || []).slice(0, 4);
      evHost.innerHTML = topEv.length
        ? topEv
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
            .join("")
        : '<div class="empty-state">Hiện chưa có sự kiện nào đang mở.</div>';
    }

    // Mini Preview: Top 5 Leaderboard
    const lbHost = $("home-lb-preview");
    if (lbHost) {
      const top5 = (ov.leaderboard?.fap || []).slice(0, 5);
      lbHost.innerHTML = top5.length
        ? top5
            .map((p, idx) => {
              const r = idx + 1;
              const cls = r === 1 ? "rank-1" : r === 2 ? "rank-2" : r === 3 ? "rank-3" : "";
              return `
                <div class="server-item">
                  <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                    <span class="rank-medal ${cls}">${r}</span>
                    <div style="min-width:0;">
                      <div class="server-name">${escHtml(p.playerName)}</div>
                      <div class="server-sub">${escHtml(p.serverName || "S" + p.serverId)} • Lv.${fmtNum(p.lv)} • VIP ${fmtNum(p.vip)}</div>
                    </div>
                  </div>
                  <strong style="color:var(--gold-soft);font-size:14px;white-space:nowrap;">${fmtNum(p.fap)}</strong>
                </div>`;
            })
            .join("")
        : '<div class="empty-state">Chưa có dữ liệu bảng xếp hạng.</div>';
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initHome);
  } else {
    initHome();
  }
})();
