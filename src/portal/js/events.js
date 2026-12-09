/* ==========================================================================
   InuYasha Portal — Events & Notices Controller (src/portal/js/events.js)
   Powers /su-kien: Live filterable in-game events + official notices modal
   ========================================================================== */
(function () {
  "use strict";

  const { $, escHtml, loadMergedOverview } = window.InuPortal;
  let allEvents = [];
  let allNotices = [];
  let filterStatus = "all";

  function renderEvents() {
    const el = $("events-list");
    if (!el) return;
    const list =
      filterStatus === "all" ? allEvents : allEvents.filter((ev) => ev.status === filterStatus);

    if (!list.length) {
      el.innerHTML = '<div class="empty-state">Không có sự kiện nào phù hợp với bộ lọc này.</div>';
      return;
    }

    el.innerHTML = list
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
    if (!allNotices.length) {
      el.innerHTML = '<div class="empty-state">Chưa có thông báo mới từ Ban Quản Trị.</div>';
      return;
    }

    el.innerHTML = allNotices
      .map((n, idx) => {
        const preview = String(n.content || "").replace(/\s+/g, " ").trim().slice(0, 120);
        return `
          <button type="button" class="notice-row" data-notice-idx="${idx}">
            <div style="min-width:0;flex:1;">
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:3px;">
                <span class="badge badge-new">${escHtml(n.tag || "Thông Báo")}</span>
                <span class="notice-title">${escHtml(n.title)}</span>
              </div>
              <div class="notice-preview">${escHtml(preview)}</div>
            </div>
            <span style="color:var(--gold);font-weight:700;font-size:13px;flex-shrink:0;">Đọc →</span>
          </button>`;
      })
      .join("");

    el.querySelectorAll("[data-notice-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = allNotices[Number(btn.dataset.noticeIdx)];
        if (item) window.InuLayout?.openNoticeModal?.(item);
      });
    });
  }

  async function loadAndRender(force = false) {
    const ov = await loadMergedOverview({ force });
    if (!ov.ok) {
      const errHtml =
        '<div class="empty-state">Không thể kết nối máy chủ để tải dữ liệu.<br><button type="button" class="btn btn-ghost btn-sm" data-retry-events style="margin-top:10px;">Thử Lại</button></div>';
      if ($("events-list")) $("events-list").innerHTML = errHtml;
      if ($("notices-list")) $("notices-list").innerHTML = errHtml;
      document.querySelectorAll("[data-retry-events]").forEach((btn) => {
        btn.addEventListener("click", () => loadAndRender(true));
      });
      return;
    }
    allEvents = ov.events || [];
    allNotices = ov.notices || [];
    if ($("ev-count-badge")) $("ev-count-badge").textContent = `${allEvents.length} sự kiện`;
    if (ov.version && $("footer-version")) $("footer-version").textContent = "v." + ov.version;
    renderEvents();
    renderNotices();
  }

  async function initEvents() {
    document.querySelectorAll("[data-ev-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        filterStatus = btn.dataset.evFilter || "all";
        document.querySelectorAll("[data-ev-filter]").forEach((b) => b.classList.toggle("active", b === btn));
        renderEvents();
      });
    });

    await loadAndRender(false);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initEvents);
  } else {
    initEvents();
  }
})();
