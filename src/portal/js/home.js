/* ==========================================================================
   InuYasha Portal — Facebook-Style Homepage Controller (src/portal/js/home.js)
   3-Column Feed Shell: Left Shortcuts, Center Launch + Stories + Post Feed,
   Right Live Server Status & Top 5 Leaderboard (Account stays separate).
   ========================================================================== */
(function () {
  "use strict";

  const { $, escHtml, fmtNum, loadMergedOverview } = window.InuPortal;

  let _overview = null;
  let _feedTab = "all";
  let _lbTab = "fap";

  function applySmartOsLabel() {
    const ua = navigator.userAgent || "";
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const isWin = /Windows/i.test(ua);
    const shortLbl = isIOS ? "Cài iOS" : isAndroid ? "Tải APK" : isWin ? "Tải PC" : "Tải App";
    const railLbl = isIOS ? "Cài Bản iOS" : isAndroid ? "Tải APK Android" : isWin ? "Tải Bản Windows" : "Tải Game (PC / Mobile)";
    if ($("home-dl-cta-label")) $("home-dl-cta-label").textContent = shortLbl;
    if ($("rail-dl-label")) $("rail-dl-label").textContent = railLbl;
  }

  function renderStoryReel() {
    const host = $("home-story-reel");
    if (!host || !_overview || !_overview.ok) return;

    const cards = [];
    // Card 1: Play Web Highlight
    cards.push(`
      <a class="fb-story-card is-crimson" href="/play.html">
        <span class="fb-story-badge">Trực tiếp</span>
        <div class="fb-story-bottom">
          <strong>Vào Game Ngay</strong>
          <small>${fmtNum(_overview.stats.totalOnline)} đang trực tuyến</small>
        </div>
      </a>`);

    // Active events (up to 3)
    const activeEvs = (_overview.events || []).slice(0, 3);
    const themes = ["is-gold", "is-shikon", "is-emerald"];
    activeEvs.forEach((ev, idx) => {
      const label = ev.status === "upcoming" ? "Sắp mở" : "Đang diễn ra";
      const timeText = ev.permanent ? "Mở thường trực" : `${ev.startDate || ""} → ${ev.endDate || ""}`;
      cards.push(`
        <a class="fb-story-card ${themes[idx % themes.length]}" href="/su-kien">
          <span class="fb-story-badge">${escHtml(label)}</span>
          <div class="fb-story-bottom">
            <strong>${escHtml(ev.name || ev.title || "Sự kiện")}</strong>
            <small>${escHtml(timeText)}</small>
          </div>
        </a>`);
    });

    // Latest notice highlight if space
    if (cards.length < 5 && (_overview.notices || []).length) {
      const nt = _overview.notices[0];
      cards.push(`
        <button type="button" class="fb-story-card is-sky" data-story-notice="0">
          <span class="fb-story-badge">${escHtml(nt.tag || "Thông báo")}</span>
          <div class="fb-story-bottom">
            <strong>${escHtml(nt.title || "Thông báo mới")}</strong>
            <small>Nhấn để đọc ngay</small>
          </div>
        </button>`);
    }

    host.innerHTML = cards.join("");
    host.querySelectorAll("[data-story-notice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nt = _overview.notices?.[Number(btn.dataset.storyNotice)];
        if (nt && window.InuLayout?.openNoticeModal) window.InuLayout.openNoticeModal(nt);
      });
    });
  }

  function renderServersHtml(list) {
    if (!list.length) return '<div class="empty-state">Chưa có dữ liệu máy chủ.</div>';
    return list
      .map((s) => {
        const isMaint = Boolean(s.maintenance || s.status === 0);
        const dotCls = isMaint ? "is-warn" : s.isNew ? "is-new" : "is-ok";
        const tag = isMaint ? "Bảo trì" : s.isNew ? "Mới" : s.isHot ? "Đông" : "Mượt";
        return `
          <a class="fb-srv-row" href="/play.html" title="${escHtml(s.name)}">
            <span class="fb-srv-left">
              <span class="home-srv-dot ${dotCls}"></span>
              <span class="fb-srv-name">${escHtml(s.name)}</span>
            </span>
            <span class="fb-srv-btn">${escHtml(tag)}</span>
          </a>`;
      })
      .join("");
  }

  function renderLeaderboardHtml(list, mode) {
    if (!list.length) return '<div class="empty-state">Chưa có dữ liệu bảng xếp hạng.</div>';
    return list
      .map((p, idx) => {
        const r = idx + 1;
        const cls = r === 1 ? "rank-1" : r === 2 ? "rank-2" : r === 3 ? "rank-3" : "";
        const val = mode === "lv" ? `Lv.${fmtNum(p.lv)}` : fmtNum(p.fap);
        const sub = mode === "lv" ? `LC ${fmtNum(p.fap)}` : `Lv.${fmtNum(p.lv)}`;
        return `
          <div class="fb-lb-row">
            <div class="fb-lb-left">
              <span class="rank-medal ${cls}">${r}</span>
              <div style="min-width:0;">
                <div class="fb-lb-name">${escHtml(p.playerName)}</div>
                <div class="fb-lb-sub">${escHtml(p.serverName || "S" + p.serverId)} • ${sub}</div>
              </div>
            </div>
            <strong class="fb-lb-val">${val}</strong>
          </div>`;
      })
      .join("");
  }

  function renderFeed() {
    const host = $("home-feed-list");
    if (!host || !_overview || !_overview.ok) return;

    // Compact-screen mobile tabs for Servers & Leaderboard
    if (_feedTab === "servers") {
      host.innerHTML = `
        <div class="fb-card">
          <div class="fb-side-head" style="margin-bottom:10px;">
            <span>Danh sách cụm máy chủ</span>
            <span class="fb-side-meta">${fmtNum(_overview.stats.totalPlayers)} chiến binh</span>
          </div>
          <div class="fb-side-list">${renderServersHtml(_overview.servers || [])}</div>
        </div>`;
      return;
    }

    if (_feedTab === "leaderboard") {
      const list = ((_lbTab === "lv" ? _overview.leaderboard?.lv : _overview.leaderboard?.fap) || []).slice(0, 10);
      host.innerHTML = `
        <div class="fb-card">
          <div class="fb-side-head" style="margin-bottom:10px;">
            <span>Bảng Xếp Hạng Liên Cụm</span>
            <div class="fb-side-tabs">
              <button type="button" class="fb-side-tab ${_lbTab === "fap" ? "active" : ""}" data-feed-lb="fap">Lực Chiến</button>
              <button type="button" class="fb-side-tab ${_lbTab === "lv" ? "active" : ""}" data-feed-lb="lv">Cấp Độ</button>
            </div>
          </div>
          <div class="fb-side-list">${renderLeaderboardHtml(list, _lbTab)}</div>
          <a class="fb-side-more" href="/bang-xep-hang">Xem bảng xếp hạng đầy đủ →</a>
        </div>`;
      host.querySelectorAll("[data-feed-lb]").forEach((btn) => {
        btn.addEventListener("click", () => {
          _lbTab = btn.dataset.feedLb || "fap";
          syncLbTabs();
          renderFeed();
          renderRightLeaderboard();
        });
      });
      return;
    }

    const items = [];
    if (_feedTab === "all" || _feedTab === "notices") {
      if (_overview.giftcodes?.length > 0) {
        items.push({ kind: "giftcodes", data: _overview.giftcodes });
      }
      (_overview.notices || []).slice(0, _feedTab === "notices" ? 10 : 4).forEach((nt, idx) => {
        items.push({ kind: "notice", idx, data: nt });
      });
    }
    if (_feedTab === "all" || _feedTab === "events") {
      (_overview.events || []).slice(0, _feedTab === "events" ? 10 : 5).forEach((ev) => {
        items.push({ kind: "event", data: ev });
      });
    }

    if (!items.length) {
      host.innerHTML = '<div class="fb-card"><div class="empty-state">Hiện chưa có bài viết nào trong mục này.</div></div>';
      return;
    }

    host.innerHTML = items
      .map((item) => {
        if (item.kind === "giftcodes") {
          return `
            <div class="fb-card fb-post">
              <h3 class="fb-post-title">🎁 Giftcode</h3>
              <ul>
                ${item.data.map((g) => `
                  <li>
                    <strong>${escHtml(g.code)}</strong> · ${escHtml(g.name)}
                    <button type="button" class="fb-post-btn" data-copy-gc="${escHtml(g.code)}">Sao chép</button>
                    <div>Hạn dùng: ${escHtml(g.endDate)} (UTC+7)${g.remaining >= 0 ? ` · Còn ${fmtNum(g.remaining)} lượt` : ""}</div>
                    <div>${g.rewards.map((r) => `${escHtml(r.name || (r.ResourceTypeSub + ":" + r.ModelId))} ×${fmtNum(r.Num)}`).join(", ")}</div>
                  </li>`).join("")}
              </ul>
            </div>`;
        }
        if (item.kind === "notice") {
          const nt = item.data;
          const body = String(nt.content || "").trim();
          const snippet = body.length > 210 ? body.slice(0, 210) + "..." : body;
          return `
            <article class="fb-card fb-post">
              <div class="fb-post-head">
                <img class="fb-post-avatar" src="https://inuyasha-web.huud09052009.workers.dev/public/res/ui/icon.png" alt="InuYasha" width="38" height="38">
                <div class="fb-post-meta">
                  <strong>InuYasha Official</strong>
                  <span>Thông báo hệ thống</span>
                </div>
                <span class="badge badge-new">${escHtml(nt.tag || "Thông báo")}</span>
              </div>
              <h3 class="fb-post-title">${escHtml(nt.title || "Thông báo mới")}</h3>
              ${snippet ? `<p class="fb-post-body">${escHtml(snippet)}</p>` : ""}
              <div class="fb-post-foot">
                <button type="button" class="fb-post-btn" data-open-notice="${item.idx}">Đọc toàn bộ thông báo</button>
                <a class="fb-post-btn" href="/su-kien">Trang Tin Tức →</a>
              </div>
            </article>`;
        }
        const ev = item.data;
        const badge =
          ev.status === "upcoming"
            ? '<span class="badge badge-warn">Sắp mở</span>'
            : '<span class="badge badge-ok">Đang diễn ra</span>';
        const timeStr = ev.permanent
          ? "Mở thường trực trên toàn cụm"
          : `Thời gian: ${escHtml(ev.startDate || "")} → ${escHtml(ev.endDate || "")}`;
        return `
          <article class="fb-card fb-post">
            <div class="fb-post-head">
              <img class="fb-post-avatar" src="https://inuyasha-web.huud09052009.workers.dev/public/res/ui/icon.png" alt="InuYasha" width="38" height="38">
              <div class="fb-post-meta">
                <strong>Sự Kiện Trong Game</strong>
                <span>${timeStr}</span>
              </div>
              ${badge}
            </div>
            <h3 class="fb-post-title">${escHtml(ev.name || ev.title || "Sự kiện đặc biệt")}</h3>
            <div class="fb-post-foot">
              <a class="fb-post-btn is-accent" href="/play.html"><svg class="ico"><use href="#i-play"/></svg>Tham gia ngay</a>
              <a class="fb-post-btn" href="/su-kien">Chi tiết sự kiện →</a>
            </div>
          </article>`;
      })
      .join("");

    host.querySelectorAll("[data-copy-gc]").forEach((btn) => {
      let resetTimer;
      btn.addEventListener("click", async () => {
        const code = btn.dataset.copyGc;
        try {
          await navigator.clipboard.writeText(code);
        } catch {
          const textarea = document.createElement("textarea");
          textarea.value = code;
          textarea.readOnly = true;
          textarea.style.position = "fixed";
          textarea.style.opacity = "0";
          document.body.appendChild(textarea);
          try {
            textarea.select();
            if (!document.execCommand("copy")) return;
          } catch {
            return;
          } finally {
            textarea.remove();
            btn.focus();
          }
        }
        btn.textContent = "Đã chép";
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => { btn.textContent = "Sao chép"; }, 1500);
      });
    });

    host.querySelectorAll("[data-open-notice]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nt = _overview.notices?.[Number(btn.dataset.openNotice)];
        if (nt && window.InuLayout?.openNoticeModal) window.InuLayout.openNoticeModal(nt);
      });
    });
  }

  function renderRightLeaderboard() {
    const host = $("home-lb-preview");
    if (!host || !_overview || !_overview.ok) return;
    const list = ((_lbTab === "lv" ? _overview.leaderboard?.lv : _overview.leaderboard?.fap) || []).slice(0, 5);
    host.innerHTML = renderLeaderboardHtml(list, _lbTab);
  }

  async function loadTopRank() {
    const block = $("home-toprank-block");
    if (!block?.hidden) return;

    const { discoverClusters, fetchJson } = window.InuPortal;
    const clusters = await discoverClusters();
    const results = await Promise.allSettled(clusters.map(async (cl, index) => {
      const { data } = await fetchJson(cl.apiUrl, "/api/portal/toprank", { timeoutMs: 9000 });
      return data?.ok && data.campaign
        ? { name: cl.name || `Máy chủ ${index + 1}`, campaign: data.campaign }
        : null;
    }));
    const entries = results.flatMap((result) =>
      result.status === "fulfilled" && result.value ? [result.value] : []
    );
    if (!entries.length || !block.hidden) return;

    const select = $("home-toprank-select");
    const server = $("home-toprank-server");
    const list = $("home-toprank-list");
    const countdown = $("home-toprank-countdown");
    const tabs = block.querySelectorAll("[data-tr-tab]");
    let selected = entries[0];
    let tab = "level";

    function updateCountdown() {
      const remaining = selected.campaign.endSec * 1000 - Date.now();
      const hours = Math.floor(remaining / 3600000);
      countdown.textContent = remaining <= 0
        ? "Đã hết giờ · chờ trao quà"
        : `Còn ${Math.floor(hours / 24)}d ${hours % 24}h`;
    }

    function renderList() {
      const { standings, tiers } = selected.campaign;
      const rows = (standings?.[tab] || []).slice(0, 10);
      const rewards = tiers?.[tab] || [];
      list.innerHTML = rows.map(({ rank, name, value }) => {
        const cls = rank === 1 ? "rank-1" : rank === 2 ? "rank-2" : rank === 3 ? "rank-3" : "";
        const val = tab === "level" ? `Lv ${fmtNum(value)}` : tab === "fap" ? fmtNum(value) : "";
        const tier = rewards.find(({ from, to }) => from <= rank && rank <= to);
        return `
          <div class="fb-lb-row">
            <div class="fb-lb-left">
              <span class="rank-medal ${cls}">#${escHtml(rank)}</span>
              <div style="min-width:0;">
                <div class="fb-lb-name">${escHtml(name)}</div>
                ${val ? `<div class="fb-lb-sub">${escHtml(val)}</div>` : ""}
                ${tier?.extra?.length ? `<div class="fb-lb-sub">+ ${escHtml(tier.extra.join(" · "))}</div>` : ""}
              </div>
            </div>
            ${tier && tier.kc > 0 ? `<strong class="fb-lb-val" style="padding:2px 6px;border-radius:8px;background:var(--bg-card);">+${escHtml(fmtNum(tier.kc))} KC</strong>` : ""}
          </div>`;
      }).join("") || '<div class="empty-state">Chưa có dữ liệu</div>';
    }

    select.innerHTML = entries.map(({ name }) => `<option>${escHtml(name)}</option>`).join("");
    select.hidden = entries.length === 1;
    server.hidden = entries.length > 1;
    server.textContent = selected.name;
    select.addEventListener("change", () => {
      selected = entries[select.selectedIndex];
      renderList();
      updateCountdown();
    });

    tabs.forEach((button) => {
      button.addEventListener("click", () => {
        tab = button.dataset.trTab;
        tabs.forEach((item) => {
          const active = item === button;
          item.classList.toggle("active", active);
          item.setAttribute("aria-pressed", String(active));
        });
        renderList();
      });
    });

    renderList();
    updateCountdown();
    setInterval(updateCountdown, 60000);
    block.previousElementSibling.hidden = false;
    block.style.removeProperty("display");
    block.hidden = false;
  }

  function syncLbTabs() {
    document.querySelectorAll("[data-lb-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.lbTab === _lbTab);
    });
  }

  function wireControls() {
    document.querySelectorAll("[data-feed-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        _feedTab = btn.dataset.feedTab || "all";
        document.querySelectorAll("[data-feed-tab]").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("active", on);
          b.setAttribute("aria-selected", String(on));
        });
        renderFeed();
      });
    });

    document.querySelectorAll("[data-lb-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        _lbTab = btn.dataset.lbTab || "fap";
        syncLbTabs();
        renderRightLeaderboard();
      });
    });
  }

  async function initHome(force = false) {
    const ov = await loadMergedOverview({ force });
    _overview = ov;

    const syncBadge = $("hero-sync-badge");
    const compactStats = $("home-compact-stats");

    if (!ov.ok) {
      if (syncBadge) syncBadge.textContent = "Máy chủ đang khởi động lại...";
      if (compactStats) compactStats.textContent = "Đang kết nối";
      const errCard =
        '<div class="fb-card"><div class="empty-state">Máy chủ đang đánh thức, vui lòng thử lại sau vài giây.<br><button type="button" class="btn btn-ghost btn-sm" data-retry-overview style="margin-top:10px;">Thử Lại</button></div></div>';
      if ($("home-feed-list")) $("home-feed-list").innerHTML = errCard;
      if ($("home-story-reel")) $("home-story-reel").innerHTML = "";
      if ($("hero-servers-strip")) $("hero-servers-strip").innerHTML = '<div class="empty-state">Đang chờ máy chủ...</div>';
      if ($("left-server-shortcuts")) $("left-server-shortcuts").innerHTML = "";
      if ($("home-lb-preview")) $("home-lb-preview").innerHTML = '<div class="empty-state">Đang tải...</div>';
      document.querySelectorAll("[data-retry-overview]").forEach((b) => b.addEventListener("click", () => initHome(true)));
      return;
    }

    if (syncBadge) {
      syncBadge.textContent = `Trực tuyến • ${fmtNum(ov.stats.totalOnline)} đang chơi • ${ov.stats.totalServers} cụm máy chủ`;
    }
    if (compactStats) {
      compactStats.textContent = `${fmtNum(ov.stats.totalPlayers)} chiến binh`;
    }
    if (ov.version) {
      if ($("footer-version")) $("footer-version").textContent = "v." + ov.version;
      if ($("rail-version")) $("rail-version").textContent = "v." + ov.version;
    }

    const leftSrv = $("left-server-shortcuts");
    if (leftSrv) {
      leftSrv.innerHTML = (ov.servers || [])
        .map((s) => {
          const dotCls = s.maintenance || s.status === 0 ? "is-warn" : s.isNew ? "is-new" : "is-ok";
          return `
            <a class="fb-rail-item" href="/play.html">
              <span class="fb-rail-srv-badge"><span class="home-srv-dot ${dotCls}"></span></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(s.name)}</span>
            </a>`;
        })
        .join("");
    }

    if ($("hero-servers-strip")) {
      $("hero-servers-strip").innerHTML = renderServersHtml(ov.servers || []);
    }

    renderStoryReel();
    renderFeed();
    renderRightLeaderboard();

    try {
      await loadTopRank();
    } catch {
      // Giữ khối Đua Top ẩn nếu tải lỗi.
    }
  }

  function boot() {
    applySmartOsLabel();
    wireControls();
    initHome();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
