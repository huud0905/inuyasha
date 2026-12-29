/* ==========================================================================
   InuYasha Portal — Facebook-Style Homepage Controller (src/portal/js/home.js)
   3-Column Feed Shell: Left Shortcuts, Center Launch + Stories + Post Feed,
   Right Live Server Status & Top 5 Leaderboard (Account stays separate).
   ========================================================================== */
(function () {
  "use strict";

  const { $, escHtml, fmtNum, fetchJson, discoverClusters, readSession, loadMergedOverview } = window.InuPortal;

  let _overview = null;
  let _feedTab = "all";
  let _lbTab = "fap";

  function parseUtc7Date(str) {
    if (!str || typeof str !== "string") return null;
    const trimmed = str.trim();
    if (!trimmed) return null;
    const iso = trimmed.replace(" ", "T") + (/[Z+-]\d{2}:?\d{2}$/.test(trimmed) ? "" : "+07:00");
    const ms = Date.parse(iso);
    return isNaN(ms) ? null : ms;
  }

  function formatEventDates(ev, isStory = false) {
    if (ev.permanent) {
      return isStory ? "Mở thường trực" : "Mở thường trực trên toàn cụm";
    }
    const startMs = parseUtc7Date(ev.startDate);
    const endMs = parseUtc7Date(ev.endDate);

    if (!startMs && !endMs) {
      const raw = [ev.startDate, ev.endDate].filter(Boolean).join(" – ");
      return raw ? escHtml(raw) : "";
    }

    const nowMs = Date.now();
    const currentYearUtc7 = new Date(nowMs + 7 * 3600 * 1000).getUTCFullYear();

    function getDateInfo(ms) {
      if (!ms) return null;
      const d = new Date(ms + 7 * 3600 * 1000);
      return {
        day: String(d.getUTCDate()).padStart(2, "0"),
        month: String(d.getUTCMonth() + 1).padStart(2, "0"),
        year: d.getUTCFullYear()
      };
    }

    const sInfo = getDateInfo(startMs);
    const eInfo = getDateInfo(endMs);

    let rangeStr = "";
    if (sInfo && eInfo) {
      const needYear = (sInfo.year !== eInfo.year) || (eInfo.year !== currentYearUtc7);
      if (needYear) {
        rangeStr = `${sInfo.day}/${sInfo.month}/${sInfo.year} – ${eInfo.day}/${eInfo.month}/${eInfo.year}`;
      } else {
        rangeStr = `${sInfo.day}/${sInfo.month} – ${eInfo.day}/${eInfo.month}`;
      }
    } else if (sInfo) {
      rangeStr = sInfo.year !== currentYearUtc7 ? `${sInfo.day}/${sInfo.month}/${sInfo.year}` : `${sInfo.day}/${sInfo.month}`;
    } else if (eInfo) {
      rangeStr = eInfo.year !== currentYearUtc7 ? `${eInfo.day}/${eInfo.month}/${eInfo.year}` : `${eInfo.day}/${eInfo.month}`;
    }

    let relStr = "";
    if (startMs && nowMs < startMs) {
      const diffMs = startMs - nowMs;
      if (diffMs >= 86400000) {
        relStr = `mở sau ${Math.floor(diffMs / 86400000)} ngày`;
      } else if (diffMs >= 3600000) {
        relStr = `mở sau ${Math.floor(diffMs / 3600000)} giờ`;
      } else {
        relStr = `mở sau ${Math.max(1, Math.floor(diffMs / 60000))} phút`;
      }
    } else if (endMs && nowMs > endMs) {
      relStr = "đã kết thúc";
    } else if (endMs) {
      const diffMs = endMs - nowMs;
      if (diffMs >= 86400000) {
        relStr = `còn ${Math.floor(diffMs / 86400000)} ngày`;
      } else if (diffMs >= 3600000) {
        relStr = `còn ${Math.floor(diffMs / 3600000)} giờ`;
      } else {
        relStr = `còn ${Math.max(1, Math.floor(diffMs / 60000))} phút`;
      }
    }

    if (isStory) {
      if (rangeStr && relStr) return `${escHtml(rangeStr)}<br>${escHtml(relStr)}`;
      return escHtml(rangeStr || relStr);
    } else {
      if (rangeStr && relStr) return `${escHtml(rangeStr)} · ${escHtml(relStr)}`;
      return escHtml(rangeStr || relStr);
    }
  }

  function formatGcExpiry(endDateStr) {
    if (!endDateStr) return "";
    const endMs = parseUtc7Date(endDateStr);
    if (!endMs) return endDateStr;
    const d = new Date(endMs + 7 * 3600 * 1000);
    const day = String(d.getUTCDate()).padStart(2, "0");
    const month = String(d.getUTCMonth() + 1).padStart(2, "0");
    const year = d.getUTCFullYear();
    const nowMs = Date.now();
    const currentYearUtc7 = new Date(nowMs + 7 * 3600 * 1000).getUTCFullYear();
    return year === currentYearUtc7 ? `${day}/${month}` : `${day}/${month}/${year}`;
  }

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
      const timeHtml = formatEventDates(ev, true);
      cards.push(`
        <a class="fb-story-card ${themes[idx % themes.length]}" href="/su-kien">
          <span class="fb-story-badge">${escHtml(label)}</span>
          <div class="fb-story-bottom">
            <strong>${escHtml(ev.name || ev.title || "Sự kiện")}</strong>
            <small>${timeHtml}</small>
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
        const sCode = p.serverName ? p.serverName.split(" - ")[0] : "S" + p.serverId;
        const sFull = p.serverName || "S" + p.serverId;
        return `
          <div class="fb-lb-row" title="${escHtml(sFull)}">
            <div class="fb-lb-left">
              <span class="rank-medal ${cls}">${r}</span>
              <div style="min-width:0;">
                <div class="fb-lb-name">${escHtml(p.playerName)}</div>
                <div class="fb-lb-sub">${escHtml(sCode)} • ${sub}</div>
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
              <div class="gc-grid">
                ${item.data.map((g) => {
                  const codeStr = String(g.code || "").trim();
                  const nameStr = String(g.name || "").trim();
                  const showName = nameStr && (!codeStr || !nameStr.toLowerCase().includes(codeStr.toLowerCase()));
                  const expFormatted = formatGcExpiry(g.endDate);
                  const expText = expFormatted ? `Hạn dùng đến ${escHtml(expFormatted)}` : "";
                  const remText = g.remaining >= 0 ? `còn ${fmtNum(g.remaining)} lượt` : "";
                  const vipText = g.minVip > 0 ? `VIP ${escHtml(g.minVip)} trở lên` : "";
                  const mutedText = [vipText, expText, remText].filter(Boolean).join(" · ");
                  const rewardsHtml = (g.rewards || []).map((r) => {
                    const rName = r.name || (r.ResourceTypeSub + ":" + r.ModelId);
                    return `<span class="gc-chip">${escHtml(rName)} ×${fmtNum(r.Num)}</span>`;
                  }).join("");

                  return `
                    <div class="gc-card">
                      <div class="gc-head">
                        <span class="gc-code">${escHtml(g.code)}</span>
                        <button type="button" class="fb-post-btn gc-copy-btn" data-copy-gc="${escHtml(g.code)}">Sao chép</button>
                      </div>
                      ${showName ? `<div class="gc-name">${escHtml(nameStr)}</div>` : ""}
                      ${rewardsHtml ? `<div class="gc-rewards">${rewardsHtml}</div>` : ""}
                      ${mutedText ? `<div class="gc-expiry">${mutedText}</div>` : ""}
                    </div>`;
                }).join("")}
              </div>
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
        const timeStr = formatEventDates(ev, false);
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
      if (remaining <= 0) {
        countdown.textContent = "Đã hết giờ · chờ trao quà";
        return;
      }
      const hours = Math.floor(remaining / 3600000);
      const days = Math.floor(hours / 24);
      if (days >= 1) {
        const remHours = hours % 24;
        countdown.textContent = remHours > 0
          ? `Còn ${days} ngày ${remHours} giờ`
          : `Còn ${days} ngày`;
      } else if (hours >= 1) {
        countdown.textContent = `Còn ${hours} giờ`;
      } else {
        const minutes = Math.max(1, Math.floor(remaining / 60000));
        countdown.textContent = `Còn ${minutes} phút`;
      }
    }

    function renderList() {
      const { standings, tiers } = selected.campaign;
      const rows = (standings?.[tab] || []).slice(0, 5);
      const rewards = tiers?.[tab] || [];
      list.innerHTML = rows.map(({ rank, giftRank, name, value }) => {
        const cls = rank === 1 ? "rank-1" : rank === 2 ? "rank-2" : rank === 3 ? "rank-3" : "";
        const val = tab === "level" ? `Lv ${fmtNum(value)}` : tab === "fap" ? fmtNum(value) : "";
        const gift = giftRank ?? rank; // Top Nạp: hạng quà thật sau khi xét mức nạp tối thiểu
        const tier = rewards.find(({ from, to }) => from <= gift && gift <= to);
        const titleAttr = tier?.extra?.length ? ` title="${escHtml(tier.extra.join(" · "))}"` : "";
        return `
          <div class="fb-lb-row"${titleAttr}>
            <div class="fb-lb-left">
              <span class="rank-medal ${cls}">#${escHtml(rank)}</span>
              <div style="min-width:0;">
                <div class="fb-lb-name">${escHtml(name)}</div>
                ${val ? `<div class="fb-lb-sub">${escHtml(val)}</div>` : ""}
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

  /* ---------- Thẻ Tiến Độ Người Chơi ---------- */
  const HP_SVG_NS = "http://www.w3.org/2000/svg";
  const HP_VIEW_W = 640;
  const HP_VIEW_H = 220;
  const HP_PAD = { left: 48, right: 12, top: 12, bottom: 26 };

  let _hpMetric = "lv";
  let _hpSelectedPid = "";
  let _hpChars = [];
  let _hpReqId = 0;
  let _hpBound = false;

  function hpAllSettled(tasks) {
    if (typeof Promise.allSettled === "function") {
      return Promise.allSettled(tasks);
    }
    return Promise.all(
      tasks.map(function (p) {
        return Promise.resolve(p).then(
          function (value) { return { status: "fulfilled", value: value }; },
          function (reason) { return { status: "rejected", reason: reason }; }
        );
      })
    );
  }

  function hpNormApi(url) {
    return String(url || "").replace(/\/+$/, "").toLowerCase();
  }

  function hpClear(el) {
    if (!el) return;
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function hpFmtCompact(n) {
    const val = Number(n) || 0;
    const abs = Math.abs(val);
    const sign = val < 0 ? "-" : "";
    if (abs >= 1e9) {
      return sign + (abs / 1e9).toFixed(1).replace(/\.0$/, "").replace(".", ",") + " Tỷ";
    }
    if (abs >= 1e6) {
      return sign + (abs / 1e6).toFixed(1).replace(/\.0$/, "").replace(".", ",") + " Tr";
    }
    return fmtNum(Math.round(val));
  }

  function hpParseDay(day) {
    const s = String(day == null ? "" : day);
    if (s.length !== 8) return null;
    const y = Number(s.slice(0, 4));
    const m = Number(s.slice(4, 6));
    const d = Number(s.slice(6, 8));
    if (!y || !m || !d) return null;
    const dd = s.slice(6, 8);
    const mm = s.slice(4, 6);
    const yyyy = s.slice(0, 4);
    return {
      short: dd + "/" + mm,
      full: dd + "/" + mm + "/" + yyyy,
      ts: Date.UTC(y, m - 1, d),
    };
  }

  function hpSvgEl(tag, attrs) {
    const el = document.createElementNS(HP_SVG_NS, tag);
    if (attrs) {
      const keys = Object.keys(attrs);
      for (let i = 0; i < keys.length; i++) {
        el.setAttribute(keys[i], String(attrs[keys[i]]));
      }
    }
    return el;
  }

  function hpShowTip(tipEl, wrapEl, text, xPx, yPx) {
    if (!tipEl || !wrapEl) return;
    tipEl.textContent = text;
    tipEl.hidden = false;
    const w = wrapEl.clientWidth || 0;
    const h = wrapEl.clientHeight || 0;
    const tw = tipEl.offsetWidth || 0;
    const th = tipEl.offsetHeight || 0;
    let left = xPx + 12;
    if (w > 0 && left + tw > w - 4) left = xPx - tw - 12;
    if (left < 4) left = 4;
    let top = yPx - th - 10;
    if (top < 4) top = yPx + 12;
    if (h > 0 && top + th > h - 4) top = Math.max(4, h - th - 4);
    tipEl.style.left = left + "px";
    tipEl.style.top = top + "px";
  }

  function hpHideTip(tipEl) {
    if (tipEl) tipEl.hidden = true;
  }

  function hpBuildTable(container, headers, rows, numCols) {
    if (!container) return;
    hpClear(container);
    if (!rows.length) return;
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    const htr = document.createElement("tr");
    for (let i = 0; i < headers.length; i++) {
      const th = document.createElement("th");
      th.textContent = headers[i];
      if (numCols && numCols[i]) th.className = "num";
      htr.appendChild(th);
    }
    thead.appendChild(htr);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    for (let r = 0; r < rows.length; r++) {
      const tr = document.createElement("tr");
      const row = rows[r];
      for (let c = 0; c < row.length; c++) {
        const td = document.createElement("td");
        td.textContent = row[c];
        if (numCols && numCols[c]) td.className = "num";
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    container.appendChild(table);
  }

  function hpRenderError() {
    const chartEl = $("hp-chart");
    const controlsEl = $("hp-controls");
    const summaryEl = $("hp-summary");
    const tableEl = $("hp-table");
    const noteEl = $("hp-note");
    hpHideTip($("hp-tip"));
    if (controlsEl) hpClear(controlsEl);
    if (summaryEl) hpClear(summaryEl);
    if (tableEl) hpClear(tableEl);
    if (noteEl) noteEl.textContent = "";
    if (chartEl) {
      chartEl.innerHTML = '<div class="empty-state">Chưa tải được dữ liệu, thử lại sau.</div>';
    }
  }

  function renderProgressPlayerView() {
    const chartEl = $("hp-chart");
    const controlsEl = $("hp-controls");
    const summaryEl = $("hp-summary");
    const tableEl = $("hp-table");
    const noteEl = $("hp-note");
    const tipEl = $("hp-tip");
    const wrapEl = $("hp-chart-wrap");
    if (!chartEl) return;

    hpHideTip(tipEl);

    let activeChar = null;
    for (let i = 0; i < _hpChars.length; i++) {
      if (_hpChars[i].playerId === _hpSelectedPid) {
        activeChar = _hpChars[i];
        break;
      }
    }
    if (!activeChar && _hpChars.length) {
      activeChar = _hpChars[0];
      _hpSelectedPid = activeChar.playerId;
    }
    if (!activeChar) {
      hpRenderError();
      return;
    }

    // Bộ chọn nhân vật và chỉ số
    if (controlsEl) {
      hpClear(controlsEl);
      if (_hpChars.length > 1) {
        const sel = document.createElement("select");
        sel.className = "hp-select";
        sel.setAttribute("aria-label", "Chọn nhân vật");
        for (let i = 0; i < _hpChars.length; i++) {
          const ch = _hpChars[i];
          const opt = document.createElement("option");
          opt.value = ch.playerId;
          opt.textContent = ch.playerName + " · " + ch.clusterName;
          if (ch.playerId === activeChar.playerId) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener("change", function () {
          _hpSelectedPid = sel.value;
          renderProgressPlayerView();
        });
        controlsEl.appendChild(sel);
      }

      const pills = [
        { key: "lv", label: "Cấp" },
        { key: "fap", label: "Lực Chiến" },
      ];
      for (let i = 0; i < pills.length; i++) {
        (function (p) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "hp-pill" + (_hpMetric === p.key ? " active" : "");
          btn.textContent = p.label;
          btn.setAttribute("aria-pressed", _hpMetric === p.key ? "true" : "false");
          btn.addEventListener("click", function () {
            if (_hpMetric === p.key) return;
            _hpMetric = p.key;
            renderProgressPlayerView();
          });
          controlsEl.appendChild(btn);
        })(pills[i]);
      }
    }

    const series = activeChar.series || [];
    const metric = _hpMetric;
    const isFap = metric === "fap";

    // Tóm tắt giá trị hiện tại và chênh lệch 7 ngày
    if (summaryEl) {
      hpClear(summaryEl);
      const lastPt = series.length ? series[series.length - 1] : null;
      const curVal = lastPt ? (Number(lastPt[metric]) || 0) : (Number(activeChar[metric]) || 0);
      const valSpan = document.createElement("span");
      valSpan.className = "hp-val";
      valSpan.textContent = fmtNum(curVal);
      summaryEl.appendChild(valSpan);

      const deltaSpan = document.createElement("span");
      deltaSpan.className = "hp-delta";
      if (series.length >= 2) {
        const lastInfo = hpParseDay(lastPt.day);
        let basePt = series[0];
        if (lastInfo) {
          const targetTs = lastInfo.ts - 7 * 86400000;
          for (let i = series.length - 2; i >= 0; i--) {
            const pInfo = hpParseDay(series[i].day);
            if (pInfo && pInfo.ts <= targetTs) {
              basePt = series[i];
              break;
            }
          }
        } else if (series.length >= 8) {
          basePt = series[series.length - 8];
        }
        const baseInfo = hpParseDay(basePt.day);
        const diffDays = lastInfo && baseInfo
          ? Math.max(1, Math.round((lastInfo.ts - baseInfo.ts) / 86400000))
          : Math.max(1, series.length - 1);
        const delta = curVal - (Number(basePt[metric]) || 0);
        const sign = delta > 0 ? "+" : delta < 0 ? "-" : "";
        const absD = Math.abs(delta);
        if (isFap) {
          deltaSpan.textContent = sign + hpFmtCompact(absD) + " lực chiến trong " + diffDays + " ngày";
        } else {
          deltaSpan.textContent = sign + fmtNum(absD) + " cấp trong " + diffDays + " ngày";
        }
      } else {
        deltaSpan.textContent = "—";
      }
      summaryEl.appendChild(deltaSpan);
    }

    // Vẽ biểu đồ đường SVG
    hpClear(chartEl);
    const plotW = HP_VIEW_W - HP_PAD.left - HP_PAD.right;
    const plotH = HP_VIEW_H - HP_PAD.top - HP_PAD.bottom;

    if (!series.length) {
      chartEl.innerHTML = '<div class="empty-state">Chưa có dữ liệu tiến độ.</div>';
    } else {
      const vals = series.map(function (pt) { return Number(pt[metric]) || 0; });
      const rawMin = Math.min.apply(null, vals);
      const rawMax = Math.max.apply(null, vals);
      let yMin = rawMin;
      let yMax = rawMax;
      if (yMin === yMax) {
        yMin -= 1;
        yMax += 1;
      } else {
        const pad = (yMax - yMin) * 0.05;
        yMin -= pad;
        yMax += pad;
      }
      if (rawMin >= 0 && yMin < 0) yMin = 0;

      const xAt = function (idx) {
        if (series.length === 1) return HP_PAD.left + plotW / 2;
        return HP_PAD.left + (idx / (series.length - 1)) * plotW;
      };
      const yAt = function (v) {
        return HP_PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
      };

      const svg = hpSvgEl("svg", {
        viewBox: "0 0 " + HP_VIEW_W + " " + HP_VIEW_H,
        tabindex: "0",
        "aria-label": isFap ? "Biểu đồ lực chiến" : "Biểu đồ cấp độ",
      });

      // 3 đường lưới ngang
      const ticks = [0, 0.5, 1];
      for (let i = 0; i < ticks.length; i++) {
        const t = ticks[i];
        const v = yMin + (yMax - yMin) * t;
        const y = yAt(v);
        svg.appendChild(hpSvgEl("line", {
          x1: HP_PAD.left,
          x2: HP_PAD.left + plotW,
          y1: y,
          y2: y,
          class: "hp-grid",
        }));
        const lbl = hpSvgEl("text", {
          x: HP_PAD.left - 6,
          y: y + 4,
          "text-anchor": "end",
          class: "hp-axis",
        });
        lbl.textContent = isFap ? hpFmtCompact(v) : fmtNum(Math.round(v));
        svg.appendChild(lbl);
      }

      // Nhãn ngày đầu và ngày cuối
      const firstInfo = hpParseDay(series[0].day);
      const lastInfo = hpParseDay(series[series.length - 1].day);
      if (series.length === 1) {
        if (firstInfo) {
          const lx = hpSvgEl("text", {
            x: xAt(0),
            y: HP_VIEW_H - 8,
            "text-anchor": "middle",
            class: "hp-axis",
          });
          lx.textContent = firstInfo.short;
          svg.appendChild(lx);
        }
      } else {
        if (firstInfo) {
          const l1 = hpSvgEl("text", {
            x: HP_PAD.left,
            y: HP_VIEW_H - 8,
            "text-anchor": "start",
            class: "hp-axis",
          });
          l1.textContent = firstInfo.short;
          svg.appendChild(l1);
        }
        if (lastInfo) {
          const l2 = hpSvgEl("text", {
            x: HP_PAD.left + plotW,
            y: HP_VIEW_H - 8,
            "text-anchor": "end",
            class: "hp-axis",
          });
          l2.textContent = lastInfo.short;
          svg.appendChild(l2);
        }
      }

      // Đường dữ liệu chính
      if (series.length > 1) {
        let d = "";
        for (let i = 0; i < series.length; i++) {
          d += (i === 0 ? "M" : "L") + xAt(i).toFixed(2) + "," + yAt(vals[i]).toFixed(2) + " ";
        }
        svg.appendChild(hpSvgEl("path", {
          d: d.trim(),
          fill: "none",
          stroke: "#c98a1a",
          "stroke-width": "2",
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        }));
      }

      // Điểm đánh dấu cho ngày mới nhất
      const lastIdx = series.length - 1;
      svg.appendChild(hpSvgEl("circle", {
        cx: xAt(lastIdx),
        cy: yAt(vals[lastIdx]),
        r: "4",
        fill: "#c98a1a",
        stroke: "#1e1e22",
        "stroke-width": "2",
      }));

      // Lớp tương tác hover và bàn phím
      const hairline = hpSvgEl("line", {
        x1: 0,
        x2: 0,
        y1: HP_PAD.top,
        y2: HP_PAD.top + plotH,
        stroke: "rgba(255,255,255,.25)",
        "stroke-width": "1",
        visibility: "hidden",
      });
      svg.appendChild(hairline);

      const focusDot = hpSvgEl("circle", {
        cx: 0,
        cy: 0,
        r: "3.5",
        fill: "#c98a1a",
        stroke: "#1e1e22",
        "stroke-width": "1.5",
        visibility: "hidden",
      });
      svg.appendChild(focusDot);

      const hit = hpSvgEl("rect", {
        x: HP_PAD.left,
        y: HP_PAD.top,
        width: plotW,
        height: plotH,
        fill: "transparent",
      });
      svg.appendChild(hit);

      let activeIdx = lastIdx;
      const showAt = function (idx) {
        if (idx < 0 || idx >= series.length) return;
        activeIdx = idx;
        const cx = xAt(idx);
        const cy = yAt(vals[idx]);
        hairline.setAttribute("x1", String(cx));
        hairline.setAttribute("x2", String(cx));
        hairline.setAttribute("visibility", "visible");
        focusDot.setAttribute("cx", String(cx));
        focusDot.setAttribute("cy", String(cy));
        focusDot.setAttribute("visibility", "visible");

        const rect = svg.getBoundingClientRect();
        const wrapRect = wrapEl ? wrapEl.getBoundingClientRect() : rect;
        const sx = rect.width ? rect.width / HP_VIEW_W : 1;
        const sy = rect.height ? rect.height / HP_VIEW_H : 1;
        const xPx = rect.left - wrapRect.left + cx * sx;
        const yPx = rect.top - wrapRect.top + cy * sy;
        const dInfo = hpParseDay(series[idx].day);
        const dateStr = dInfo ? dInfo.full : String(series[idx].day || "");
        const label = isFap
          ? dateStr + " · Lực Chiến " + fmtNum(vals[idx])
          : dateStr + " · Cấp " + fmtNum(vals[idx]);
        hpShowTip(tipEl, wrapEl, label, xPx, yPx);
      };

      const hideReadout = function () {
        hairline.setAttribute("visibility", "hidden");
        focusDot.setAttribute("visibility", "hidden");
        hpHideTip(tipEl);
      };

      hit.addEventListener("pointermove", function (ev) {
        const rect = svg.getBoundingClientRect();
        if (!rect.width) return;
        const svgX = ((ev.clientX - rect.left) / rect.width) * HP_VIEW_W;
        let idx = 0;
        if (series.length > 1) {
          const ratio = (svgX - HP_PAD.left) / plotW;
          idx = Math.round(ratio * (series.length - 1));
          if (idx < 0) idx = 0;
          if (idx >= series.length) idx = series.length - 1;
        }
        showAt(idx);
      });
      hit.addEventListener("pointerleave", hideReadout);

      svg.addEventListener("keydown", function (ev) {
        if (ev.key === "ArrowLeft") {
          ev.preventDefault();
          showAt(Math.max(0, activeIdx - 1));
        } else if (ev.key === "ArrowRight") {
          ev.preventDefault();
          showAt(Math.min(series.length - 1, activeIdx + 1));
        }
      });
      svg.addEventListener("blur", hideReadout);

      chartEl.appendChild(svg);
    }

    // Bảng 30 ngày gần nhất (mới nhất lên trên)
    const tableRows = series
      .slice(-30)
      .reverse()
      .map(function (pt) {
        const dInfo = hpParseDay(pt.day);
        return [
          dInfo ? dInfo.full : String(pt.day || ""),
          fmtNum(Number(pt.lv) || 0),
          fmtNum(Number(pt.fap) || 0),
          fmtNum(Number(pt.vip) || 0),
        ];
      });
    hpBuildTable(tableEl, ["Ngày", "Cấp", "Lực Chiến", "VIP"], tableRows, [false, true, true, true]);

    // Ghi chú chân thẻ
    if (noteEl) {
      const baseNote = "Ghi nhận mỗi ngày khi nhân vật online. Dữ liệu bắt đầu từ 20/12/2026.";
      noteEl.textContent = series.length === 1
        ? "Biểu đồ sẽ dày dần mỗi ngày bạn vào game. " + baseNote
        : baseNote;
    }
  }

  async function renderProgressPublic(clusters, reqId, prefixNote) {
    const chartEl = $("hp-chart");
    const controlsEl = $("hp-controls");
    const summaryEl = $("hp-summary");
    const tableEl = $("hp-table");
    const noteEl = $("hp-note");
    const tipEl = $("hp-tip");
    const wrapEl = $("hp-chart-wrap");
    if (!chartEl) return;

    hpHideTip(tipEl);
    if (controlsEl) hpClear(controlsEl);
    if (summaryEl) {
      hpClear(summaryEl);
      const tSpan = document.createElement("span");
      tSpan.className = "hp-val-title";
      tSpan.textContent = "Phân bố cấp độ người chơi";
      summaryEl.appendChild(tSpan);
    }

    if (!clusters || !clusters.length) {
      hpRenderError();
      return;
    }

    const reqs = clusters.map(function (c) {
      return fetchJson(c.apiUrl, "/api/portal/level-distribution", { timeoutMs: 9000 });
    });
    const results = await hpAllSettled(reqs);
    if (reqId !== _hpReqId) return;

    let anyOk = false;
    let total = 0;
    const buckets = [];
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status !== "fulfilled" || !r.value || !r.value.ok || !r.value.data || !r.value.data.ok) continue;
      const list = r.value.data.buckets;
      if (!Array.isArray(list)) continue;
      anyOk = true;
      for (let j = 0; j < list.length; j++) {
        const b = list[j];
        if (!b) continue;
        const cnt = Number(b.count) || 0;
        if (!buckets[j]) {
          buckets[j] = {
            label: String(b.label || ""),
            count: 0,
          };
        }
        buckets[j].count += cnt;
        total += cnt;
      }
    }

    if (!anyOk || !buckets.length) {
      chartEl.innerHTML = '<div class="empty-state">Chưa tải được dữ liệu, thử lại sau.</div>';
      if (tableEl) hpClear(tableEl);
      if (noteEl) {
        if (prefixNote) {
          noteEl.textContent = prefixNote;
        } else {
          noteEl.innerHTML = '<a href="/tai-khoan">Đăng nhập</a> để xem tiến độ nhân vật của bạn.';
        }
      }
      return;
    }

    if (summaryEl) {
      const dSpan = document.createElement("span");
      dSpan.className = "hp-delta";
      dSpan.textContent = fmtNum(total) + " người chơi";
      summaryEl.appendChild(dSpan);
    }

    // Vẽ biểu đồ cột dọc SVG
    hpClear(chartEl);
    const plotW = HP_VIEW_W - HP_PAD.left - HP_PAD.right;
    const plotH = HP_VIEW_H - HP_PAD.top - HP_PAD.bottom;
    const maxCount = Math.max(1, Math.max.apply(null, buckets.map(function (b) { return b.count; })));
    const baselineY = HP_PAD.top + plotH;

    const svg = hpSvgEl("svg", {
      viewBox: "0 0 " + HP_VIEW_W + " " + HP_VIEW_H,
      "aria-label": "Biểu đồ phân bố cấp độ người chơi",
    });

    const ticks = [0, 0.5, 1];
    for (let i = 0; i < ticks.length; i++) {
      const v = maxCount * ticks[i];
      const y = baselineY - ticks[i] * plotH;
      svg.appendChild(hpSvgEl("line", {
        x1: HP_PAD.left,
        x2: HP_PAD.left + plotW,
        y1: y,
        y2: y,
        class: "hp-grid",
      }));
      const lbl = hpSvgEl("text", {
        x: HP_PAD.left - 6,
        y: y + 4,
        "text-anchor": "end",
        class: "hp-axis",
      });
      lbl.textContent = fmtNum(Math.round(v));
      svg.appendChild(lbl);
    }

    const n = buckets.length;
    const gap = 2;
    const barW = Math.max(4, (plotW - gap * (n - 1)) / n);

    for (let i = 0; i < n; i++) {
      (function (b, idx) {
        const bx = HP_PAD.left + idx * (barW + gap);
        const bh = maxCount > 0 ? (b.count / maxCount) * plotH : 0;
        const by = baselineY - bh;

        if (bh > 0.5) {
          const r = Math.min(4, bh / 2, barW / 2);
          const pathD =
            "M" + bx.toFixed(2) + "," + baselineY.toFixed(2) +
            " L" + bx.toFixed(2) + "," + (by + r).toFixed(2) +
            " Q" + bx.toFixed(2) + "," + by.toFixed(2) + " " + (bx + r).toFixed(2) + "," + by.toFixed(2) +
            " L" + (bx + barW - r).toFixed(2) + "," + by.toFixed(2) +
            " Q" + (bx + barW).toFixed(2) + "," + by.toFixed(2) + " " + (bx + barW).toFixed(2) + "," + (by + r).toFixed(2) +
            " L" + (bx + barW).toFixed(2) + "," + baselineY.toFixed(2) + " Z";
          svg.appendChild(hpSvgEl("path", {
            d: pathD,
            fill: "#c98a1a",
          }));
        }

        const xLbl = hpSvgEl("text", {
          x: bx + barW / 2,
          y: HP_VIEW_H - 8,
          "text-anchor": "middle",
          class: "hp-axis",
        });
        xLbl.textContent = b.label;
        svg.appendChild(xLbl);

        const tipText = b.label + ": " + fmtNum(b.count) + " người";
        const hit = hpSvgEl("rect", {
          x: bx,
          y: HP_PAD.top,
          width: barW,
          height: plotH,
          fill: "transparent",
          tabindex: "0",
          "aria-label": tipText,
        });

        const showBarTip = function () {
          const rect = svg.getBoundingClientRect();
          const wrapRect = wrapEl ? wrapEl.getBoundingClientRect() : rect;
          const sx = rect.width ? rect.width / HP_VIEW_W : 1;
          const sy = rect.height ? rect.height / HP_VIEW_H : 1;
          const xPx = rect.left - wrapRect.left + (bx + barW / 2) * sx;
          const yPx = rect.top - wrapRect.top + by * sy;
          hpShowTip(tipEl, wrapEl, tipText, xPx, yPx);
        };

        hit.addEventListener("pointerenter", showBarTip);
        hit.addEventListener("pointermove", showBarTip);
        hit.addEventListener("pointerleave", function () { hpHideTip(tipEl); });
        hit.addEventListener("focus", showBarTip);
        hit.addEventListener("blur", function () { hpHideTip(tipEl); });
        svg.appendChild(hit);
      })(buckets[i], i);
    }

    chartEl.appendChild(svg);

    hpBuildTable(
      tableEl,
      ["Nhóm cấp", "Số người"],
      buckets.map(function (b) { return [b.label, fmtNum(b.count)]; }),
      [false, true]
    );

    if (noteEl) {
      if (prefixNote) {
        noteEl.textContent = prefixNote;
      } else {
        noteEl.innerHTML = '<a href="/tai-khoan">Đăng nhập</a> để xem tiến độ nhân vật của bạn.';
      }
    }
  }

  async function renderProgressCard() {
    if (!$("hp-chart")) return;
    const reqId = ++_hpReqId;
    const sess = typeof readSession === "function" ? readSession() : null;

    let clusters = [];
    try {
      clusters = await discoverClusters();
    } catch (_e) {
      clusters = [];
    }
    if (reqId !== _hpReqId) return;

    if (!Array.isArray(clusters)) clusters = [];

    if (sess && sess.payToken) {
      const ct = sess.clusterTokens && typeof sess.clusterTokens === "object" ? sess.clusterTokens : {};
      let entries = Object.keys(ct)
        .filter(function (k) { return k && ct[k]; })
        .map(function (k) { return [k, ct[k]]; });
      if (!entries.length && clusters.length && clusters[0].apiUrl) {
        entries = [[clusters[0].apiUrl, sess.payToken]];
      }

      if (!entries.length) {
        await renderProgressPublic(clusters, reqId, null);
        return;
      }

      const clusterNameByApi = {};
      for (let i = 0; i < clusters.length; i++) {
        if (clusters[i] && clusters[i].apiUrl) {
          clusterNameByApi[hpNormApi(clusters[i].apiUrl)] = clusters[i].name || "";
        }
      }

      const reqs = entries.map(function (pair) {
        return fetchJson(pair[0], "/api/portal/progress?days=60", {
          headers: { Authorization: "Bearer " + pair[1] },
          timeoutMs: 9000,
        });
      });
      const results = await hpAllSettled(reqs);
      if (reqId !== _hpReqId) return;

      let anyOk = false;
      let all401 = true;
      const seen = {};
      const merged = [];

      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.status !== "fulfilled" || !r.value) {
          all401 = false;
          continue;
        }
        const res = r.value;
        if (res.status === 401) continue;
        all401 = false;
        if (res.ok && res.data && res.data.ok && Array.isArray(res.data.characters)) {
          anyOk = true;
          const cName = clusterNameByApi[hpNormApi(entries[i][0])] || "";
          for (let j = 0; j < res.data.characters.length; j++) {
            const ch = res.data.characters[j];
            if (!ch || ch.playerId == null) continue;
            const pid = String(ch.playerId);
            if (seen[pid]) continue;
            seen[pid] = true;
            const rawSeries = Array.isArray(ch.series) ? ch.series.slice() : [];
            rawSeries.sort(function (a, b) {
              return (Number(a.day) || 0) - (Number(b.day) || 0);
            });
            merged.push({
              playerId: pid,
              playerName: ch.playerName || ("Player " + pid),
              serverId: ch.serverId,
              clusterName: cName || ("S" + (ch.serverId != null ? ch.serverId : "?")),
              lv: Number(ch.lv) || 0,
              fap: Number(ch.fap) || 0,
              vip: Number(ch.vip) || 0,
              series: rawSeries,
            });
          }
        }
      }

      if (all401) {
        await renderProgressPublic(clusters, reqId, null);
        return;
      }
      if (!anyOk) {
        hpRenderError();
        return;
      }
      if (!merged.length) {
        await renderProgressPublic(clusters, reqId, "Chưa có nhân vật để theo dõi.");
        return;
      }

      _hpChars = merged;
      let found = false;
      for (let i = 0; i < merged.length; i++) {
        if (merged[i].playerId === _hpSelectedPid) {
          found = true;
          break;
        }
      }
      if (!found) _hpSelectedPid = merged[0].playerId;
      renderProgressPlayerView();
      return;
    }

    await renderProgressPublic(clusters, reqId, null);
  }

  function initProgress() {
    if (!$("home-progress") && !$("hp-chart")) return;
    if (!_hpBound) {
      _hpBound = true;
      window.addEventListener("inu:session-change", function () {
        renderProgressCard();
      });
    }
    renderProgressCard();
  }

  function boot() {
    applySmartOsLabel();
    wireControls();
    initHome();
    initProgress();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
