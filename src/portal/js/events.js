/* ==========================================================================
   InuYasha Portal — Events & Notices Controller (src/portal/js/events.js)
   Powers /su-kien: Live filterable in-game events (Gantt) + official notices
   ========================================================================== */
(function () {
  "use strict";

  const { $, escHtml, loadMergedOverview } = window.InuPortal;
  const MS_PER_DAY = 86400000;
  const VN_TZ_OFFSET_MS = 7 * 3600 * 1000;
  const MAX_GANTT_DAYS = 21;
  const DEFAULT_PERMANENT_DAYS = 7;
  const DOW_LABELS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

  let allEvents = [];
  let allNotices = [];
  let filterStatus = "all";

  function parseVnDateDay(str) {
    if (typeof str !== "string") return null;
    const m = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[\sT]|$)/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const utcMs = Date.UTC(year, month - 1, day);
    const check = new Date(utcMs);
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return null;
    }
    return utcMs;
  }

  function getTodayVnUtcMs() {
    const vnNow = new Date(Date.now() + VN_TZ_OFFSET_MS);
    return Date.UTC(vnNow.getUTCFullYear(), vnNow.getUTCMonth(), vnNow.getUTCDate());
  }

  function diffDaysUtc(fromUtcMs, toUtcMs) {
    return Math.round((toUtcMs - fromUtcMs) / MS_PER_DAY);
  }

  function fmtShortDateUtc(utcMs) {
    const d = new Date(utcMs);
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}`;
  }

  function fmtFullDateUtc(utcMs) {
    const d = new Date(utcMs);
    const dd = String(d.getUTCDate()).padStart(2, "0");
    const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${d.getUTCFullYear()}`;
  }

  function getDowLabelUtc(utcMs) {
    return DOW_LABELS[new Date(utcMs).getUTCDay()] || "";
  }

  function renderEvents() {
    const el = $("events-list");
    if (!el) return;
    const list =
      filterStatus === "all" ? allEvents : allEvents.filter((ev) => ev.status === filterStatus);

    if (!list.length) {
      el.innerHTML = '<div class="empty-state">Không có sự kiện nào phù hợp với bộ lọc này.</div>';
      return;
    }

    const todayMs = getTodayVnUtcMs();
    const items = list.map((ev) => {
      const startMs = ev.permanent ? null : parseVnDateDay(ev.startDate);
      const endMs = ev.permanent ? null : parseVnDateDay(ev.endDate);
      const isPermanent =
        Boolean(ev.permanent) || startMs === null || endMs === null || endMs < startMs;
      const status = ev.status === "upcoming" ? "upcoming" : "live";
      return {
        ev,
        name: String(ev.name || "Sự kiện"),
        status,
        isPermanent,
        startMs: isPermanent ? null : startMs,
        endMs: isPermanent ? null : endMs,
      };
    });

    const timedItems = items.filter((item) => !item.isPermanent);
    let rangeStartMs;
    let rangeEndMs;
    let isWindowClamped = false;

    if (!timedItems.length) {
      rangeStartMs = todayMs;
      rangeEndMs = todayMs + (DEFAULT_PERMANENT_DAYS - 1) * MS_PER_DAY;
    } else {
      let minStartMs = todayMs;
      let maxEndMs = todayMs;
      for (const item of timedItems) {
        if (item.startMs < minStartMs) minStartMs = item.startMs;
        if (item.endMs > maxEndMs) maxEndMs = item.endMs;
      }
      rangeStartMs = minStartMs;
      rangeEndMs = maxEndMs;

      const rawDays = diffDaysUtc(rangeStartMs, rangeEndMs) + 1;
      if (rawDays > MAX_GANTT_DAYS) {
        isWindowClamped = true;
        const daysAfterToday = diffDaysUtc(todayMs, rangeEndMs);
        if (daysAfterToday <= MAX_GANTT_DAYS - 1) {
          rangeStartMs = rangeEndMs - (MAX_GANTT_DAYS - 1) * MS_PER_DAY;
        } else {
          const daysBeforeToday = diffDaysUtc(rangeStartMs, todayMs);
          if (daysBeforeToday > 3) {
            rangeStartMs = todayMs - 3 * MS_PER_DAY;
          }
          rangeEndMs = rangeStartMs + (MAX_GANTT_DAYS - 1) * MS_PER_DAY;
        }
      }
    }

    const totalDays = diffDaysUtc(rangeStartMs, rangeEndMs) + 1;
    const rowEndLine = items.length + 2;
    const days = [];
    let todayIdx = -1;

    for (let i = 0; i < totalDays; i++) {
      const dayMs = rangeStartMs + i * MS_PER_DAY;
      const isToday = dayMs === todayMs;
      if (isToday) todayIdx = i;
      days.push({
        idx: i,
        isToday,
        shortLabel: fmtShortDateUtc(dayMs),
        fullLabel: fmtFullDateUtc(dayMs),
        dow: getDowLabelUtc(dayMs),
      });
    }

    const dayHeadersHtml = days
      .map((d) => {
        const title = d.isToday ? `Hôm nay (${d.fullLabel})` : `${d.dow}, ${d.fullLabel}`;
        return `
          <div class="gantt-day-head${d.isToday ? " is-today" : ""}" style="grid-column:${d.idx + 2};grid-row:1;" title="${escHtml(title)}">
            <span class="gantt-day-num">${escHtml(d.shortLabel)}</span>
            <span class="gantt-day-dow">${escHtml(d.isToday ? "Nay" : d.dow)}</span>
          </div>`;
      })
      .join("");

    const colLinesHtml = days
      .map(
        (d) =>
          `<div class="gantt-col-line${d.isToday ? " is-today" : ""}" style="grid-column:${d.idx + 2};grid-row:2 / ${rowEndLine};" aria-hidden="true"></div>`
      )
      .join("");

    const todayLineHtml =
      todayIdx >= 0
        ? `<div class="gantt-today-line" style="grid-column:${todayIdx + 2};grid-row:2 / ${rowEndLine};" aria-hidden="true"></div>`
        : "";

    const rowsHtml = items
      .map((item, idx) => {
        const rowNum = idx + 2;
        const altClass = idx % 2 === 1 ? " is-alt" : "";
        const kindClass = item.isPermanent
          ? "permanent"
          : item.status === "upcoming"
            ? "upcoming"
            : "live";

        let colSpec;
        let barExtraClass = "";
        let barLabel = "";
        let tooltip;

        if (item.isPermanent) {
          colSpec = "2 / -1";
          barLabel = "Thường trực";
          tooltip = `${item.name} — Mở thường trực`;
        } else {
          const statusText = item.status === "upcoming" ? "Sắp mở" : "Đang diễn ra";
          const rawStart = String(item.ev.startDate || "").trim();
          const rawEnd = String(item.ev.endDate || "").trim();
          const shortStart = fmtShortDateUtc(item.startMs);
          const shortEnd = fmtShortDateUtc(item.endMs);
          const shortRange = `${shortStart} → ${shortEnd}`;
          tooltip = `${item.name} (${statusText}): ${rawStart} → ${rawEnd}`;

          const outRight = item.startMs > rangeEndMs;
          const outLeft = item.endMs < rangeStartMs;
          let visStartIdx;
          let visEndIdx;

          if (outRight) {
            visStartIdx = totalDays - 1;
            visEndIdx = totalDays - 1;
            barExtraClass = " is-clip-right is-out-range";
            barLabel = `→ ${shortStart}`;
          } else if (outLeft) {
            visStartIdx = 0;
            visEndIdx = 0;
            barExtraClass = " is-clip-left is-out-range";
            barLabel = `← ${shortEnd}`;
          } else {
            visStartIdx = Math.max(0, diffDaysUtc(rangeStartMs, item.startMs));
            visEndIdx = Math.min(totalDays - 1, diffDaysUtc(rangeStartMs, item.endMs));
            if (item.startMs < rangeStartMs) barExtraClass += " is-clip-left";
            if (item.endMs > rangeEndMs) barExtraClass += " is-clip-right";
            const spanDays = visEndIdx - visStartIdx + 1;
            barLabel = spanDays >= 2 || totalDays <= 7 ? shortRange : shortStart;
          }

          colSpec = `${visStartIdx + 2} / ${visEndIdx + 3}`;
        }

        const safeName = escHtml(item.name);
        const safeTooltip = escHtml(tooltip);
        const safeBarLabel = escHtml(barLabel);

        return `
          <div class="gantt-row-bg${altClass}" style="grid-column:2 / -1;grid-row:${rowNum};" aria-hidden="true"></div>
          <div class="gantt-name-cell${altClass}" style="grid-column:1;grid-row:${rowNum};" title="${safeTooltip}">
            <span class="gantt-dot gantt-dot-${kindClass}" aria-hidden="true"></span>
            <span class="gantt-name-text">${safeName}</span>
          </div>
          <div class="gantt-bar gantt-bar-${kindClass}${barExtraClass}" style="grid-column:${colSpec};grid-row:${rowNum};" title="${safeTooltip}">
            <span class="gantt-bar-label">${safeBarLabel}</span>
          </div>`;
      })
      .join("");

    const rangeMeta = `${fmtShortDateUtc(rangeStartMs)} – ${fmtShortDateUtc(rangeEndMs)} (${totalDays} ngày${isWindowClamped ? ", giới hạn 21 ngày" : ""})`;

    el.innerHTML = `
      <div class="gantt-wrap">
        <div class="gantt-legend">
          <div class="gantt-legend-items">
            <span class="gantt-legend-item"><span class="gantt-dot gantt-dot-live"></span>Đang diễn ra</span>
            <span class="gantt-legend-item"><span class="gantt-dot gantt-dot-upcoming"></span>Sắp mở</span>
            <span class="gantt-legend-item"><span class="gantt-dot gantt-dot-permanent"></span>Thường trực</span>
            <span class="gantt-legend-item"><span class="gantt-legend-today"></span>Hôm nay (${escHtml(fmtShortDateUtc(todayMs))})</span>
          </div>
          <span class="gantt-range-meta">${escHtml(rangeMeta)}</span>
        </div>
        <div class="gantt-scroll" role="region" aria-label="Lịch sự kiện trong game">
          <div class="gantt-grid" style="--gantt-days:${totalDays};">
            <div class="gantt-corner" style="grid-column:1;grid-row:1;">Sự Kiện</div>
            ${dayHeadersHtml}
            ${colLinesHtml}
            ${rowsHtml}
            ${todayLineHtml}
          </div>
        </div>
      </div>`;

    const scroller = el.querySelector(".gantt-scroll");
    const todayHead = el.querySelector(".gantt-day-head.is-today");
    if (scroller && todayHead && scroller.scrollWidth > scroller.clientWidth) {
      const labelW = el.querySelector(".gantt-corner")?.offsetWidth || 0;
      const visibleTrackW = scroller.clientWidth - labelW;
      const targetLeft = todayHead.offsetLeft - labelW - visibleTrackW / 3;
      scroller.scrollLeft = Math.max(0, Math.round(targetLeft));
    }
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
