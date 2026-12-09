/* ==========================================================================
   InuYasha Portal — Leaderboard Controller (src/portal/js/leaderboard.js)
   Powers /bang-xep-hang: Top 3 Podium + Cross-server S1/S2/S3 Ranking Table
   ========================================================================== */
(function () {
  "use strict";

  const { $, escHtml, fmtNum, loadMergedOverview } = window.InuPortal;
  let servers = [];
  let lbData = { fap: [], lv: [] };
  let serverFilter = "all";
  let kind = "fap";

  function getFilteredList() {
    const base = (kind === "lv" ? lbData.lv : lbData.fap) || [];
    return serverFilter === "all"
      ? base
      : base.filter((p) => String(p.serverId) === String(serverFilter));
  }

  function renderPodium(list) {
    const host = $("lb-podium");
    if (!host) return;
    const top3 = list.slice(0, 3);
    if (!top3.length) {
      host.innerHTML = "";
      return;
    }

    host.innerHTML = top3
      .map((p, idx) => {
        const rank = idx + 1;
        const medal = `rank-${rank}`;
        const primaryMetric = kind === "lv" ? `Lv.${fmtNum(p.lv)}` : fmtNum(p.fap);
        const metricLabel = kind === "lv" ? "Cấp Độ Hiện Tại" : "Lực Chiến";
        return `
          <article class="podium-card podium-${rank}">
            <div class="podium-crown ${medal}">#${rank}</div>
            <div style="font-size:18px;font-weight:800;color:#fff;">${escHtml(p.playerName)}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">
              <span class="badge badge-shikon">${escHtml(p.serverName || "S" + p.serverId)}</span>
              <span class="badge badge-new">VIP ${fmtNum(p.vip)}</span>
            </div>
            <div style="margin-top:6px;font-size:12px;color:var(--text-muted);">${metricLabel}</div>
            <div style="font-size:22px;font-weight:800;color:var(--gold-soft);">${primaryMetric}</div>
          </article>`;
      })
      .join("");
  }

  function renderTable() {
    const list = getFilteredList().slice(0, 20);
    renderPodium(list);

    const tbody = $("leaderboard-tbody");
    if (!tbody) return;
    if (!list.length) {
      tbody.innerHTML =
        '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:24px;">Chưa có dữ liệu bảng xếp hạng cho cụm này.</td></tr>';
      return;
    }

    tbody.innerHTML = list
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

  function renderFilters() {
    const group = $("lb-server-pills");
    if (!group) return;
    const pills = [
      '<button type="button" class="pill-btn active" data-lb-server="all">Tất Cả Cụm</button>',
      ...servers.map(
        (s) => `<button type="button" class="pill-btn" data-lb-server="${escHtml(s.id)}">${escHtml(s.name)}</button>`
      ),
    ];
    group.innerHTML = pills.join("");
    group.querySelectorAll("[data-lb-server]").forEach((btn) => {
      btn.addEventListener("click", () => {
        serverFilter = btn.dataset.lbServer || "all";
        group.querySelectorAll(".pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
        renderTable();
      });
    });
  }

  async function loadAndRenderLb(force = false) {
    const ov = await loadMergedOverview({ force });
    if (!ov.ok) {
      if ($("lb-podium")) $("lb-podium").innerHTML = "";
      if ($("leaderboard-tbody")) {
        $("leaderboard-tbody").innerHTML =
          '<tr><td colspan="6" style="text-align:center;color:#fca5a5;padding:24px;">Không thể kết nối máy chủ để tải bảng xếp hạng. <button type="button" class="btn btn-ghost btn-sm" id="btn-retry-lb" style="margin-left:8px;">Thử Lại</button></td></tr>';
        $("btn-retry-lb")?.addEventListener("click", () => loadAndRenderLb(true));
      }
      return;
    }
    servers = ov.servers || [];
    lbData = ov.leaderboard || { fap: [], lv: [] };
    if (ov.version && $("footer-version")) $("footer-version").textContent = "v." + ov.version;
    renderFilters();
    renderTable();
  }

  async function initLeaderboard() {
    document.querySelectorAll("[data-lb-kind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        kind = btn.dataset.lbKind || "fap";
        document.querySelectorAll("[data-lb-kind]").forEach((b) => b.classList.toggle("active", b === btn));
        renderTable();
      });
    });

    await loadAndRenderLb(false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initLeaderboard);
  } else {
    initLeaderboard();
  }
})();
