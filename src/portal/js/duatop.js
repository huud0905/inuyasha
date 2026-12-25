(function () {
  "use strict";

  const { discoverClusters, escHtml, fetchJson, fmtNum, normApi, readSession } = window.InuPortal;
  const status = document.getElementById("duatop-status");
  const content = document.getElementById("duatop-content");
  const clusterPills = document.getElementById("duatop-clusters");
  const kindPills = document.getElementById("duatop-kinds");
  const loginCard = document.getElementById("duatop-login");
  const standings = document.getElementById("duatop-standings");
  const tierList = document.getElementById("duatop-tiers");
  const campaignTitle = document.getElementById("duatop-campaign");
  const dates = document.getElementById("duatop-dates");
  const countdown = document.getElementById("duatop-countdown");

  const vnDate = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const medals = { 1: "rank-1", 2: "rank-2", 3: "rank-3" };
  let campaigns = [];
  let selectedApi = "";
  let kind = "level";
  let refreshId = 0;

  function formatDate(seconds) {
    const parts = Object.fromEntries(vnDate.formatToParts(seconds * 1000).map(({ type, value }) => [type, value]));
    return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`;
  }

  function renderCountdown() {
    const campaign = campaigns.find((entry) => entry.apiUrl === selectedApi)?.campaign;
    if (!campaign) return;

    const now = Date.now() / 1000;
    const upcoming = now < campaign.startSec;
    const remaining = Math.ceil((upcoming ? campaign.startSec : campaign.endSec) - now);
    if (remaining <= 0) {
      countdown.textContent = "Đã đến giờ chốt hạng";
      return;
    }

    const days = Math.floor(remaining / 86400);
    const hours = Math.floor(remaining / 3600) % 24;
    const minutes = Math.floor(remaining / 60) % 60;
    const seconds = remaining % 60;
    const label = upcoming ? "Bắt đầu sau" : "Chốt hạng sau";
    const duration = `${fmtNum(days)} ngày ${fmtNum(hours)} giờ ${fmtNum(minutes)} phút ${fmtNum(seconds)} giây`;
    countdown.innerHTML = escHtml(`${label} ${duration}`);
  }

  function rewardParts(tier) {
    const parts = [];
    if (tier.kc > 0) parts.push(`${fmtNum(tier.kc)} KC`);
    return parts.concat(tier.extra || []);
  }

  function tierForRank(tiers, rank) {
    return tiers.find(({ from, to }) => from <= rank && rank <= to);
  }

  function getEffectiveTier(tiers, entry) {
    if (!entry) return null;
    const rank = entry.giftRank ?? entry.rank;
    return {
      tier: tierForRank(tiers, rank),
      giftRank: entry.giftRank,
      rank: entry.rank
    };
  }

  function formatValue(value, personal = false, vnd) {
    if (kind === "level") return `Lv ${fmtNum(value)}`;
    if (kind === "charge") {
      return `${fmtNum(value)} KC`;
    }
    return fmtNum(value);
  }

  // Không còn khung "Vị trí của bạn": hạng của bạn được tô nổi bật ngay trong bảng
  function renderMine(signedIn) {
    loginCard.hidden = signedIn;
  }

  function renderRowRewards(tierInfo, emptyHtml) {
    const tier = tierInfo?.tier;
    const giftRank = tierInfo?.giftRank;
    const rank = tierInfo?.rank;

    let extraHtml = "";
    if (giftRank !== undefined && giftRank !== null) {
      if (giftRank > 0 && giftRank !== rank) {
        extraHtml = `<small class="duatop-extra">Nhận quà hạng ${escHtml(fmtNum(giftRank))} vì tổng nạp chưa đủ mức hạng này</small>`;
      } else if (giftRank === 0) {
        extraHtml = `<small class="duatop-extra">Chưa đủ mức nạp tối thiểu</small>`;
      }
    }

    if (!tier) return extraHtml || emptyHtml;
    if (Array.isArray(tier.items) && tier.items.length) {
      const tiles = `<div class="duatop-row-tiles">${tier.items.map((item) => `
        <div class="duatop-row-tile" title="${escHtml(item.name)} ×${escHtml(fmtNum(item.count))}">
          <img src="${escHtml(ASSET_BASE + item.iconUrl)}" alt="${escHtml(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${ASSET_BASE}/public/res/ui/dj_50001.png'">
          <span class="duatop-tile-qty">${escHtml(shortCount(item.count))}</span>
        </div>`).join("")}</div>`;
      return `${tiles}${extraHtml}`;
    }
    const kc = tier.kc > 0 ? `<span class="duatop-kc">+${escHtml(fmtNum(tier.kc))} KC</span>` : "";
    const tierExtra = tier.extra?.length
      ? `<small class="duatop-extra">${escHtml(tier.extra.join(" · "))}</small>`
      : "";
    const combinedExtra = [tierExtra, extraHtml].filter(Boolean).join("<br>");
    return `${kc}${combinedExtra || (kc ? "" : emptyHtml)}`;
  }

  function renderStandings(rows, tiers, mine) {
    const names = new Set(mine.map(({ name }) => name).filter(Boolean));
    standings.innerHTML = rows.length ? rows.map((row) => {
      const tierInfo = getEffectiveTier(tiers, row);
      return `<tr${names.has(row.name) ? ' class="duatop-own"' : ""}>
        <td><span class="rank-medal ${medals[row.rank] || ""}">${escHtml(fmtNum(row.rank))}</span></td>
        <td>${escHtml(row.name)}</td>
        <td>${escHtml(formatValue(row.value, false, row.vnd))}</td>
        <td>${renderRowRewards(tierInfo, "—")}</td>
      </tr>`;
    }).join("") : '<tr><td colspan="4">Chưa có chiến binh trong bảng này.</td></tr>';

    // Nhân vật của người chơi nằm ngoài top hiển thị: thêm dòng riêng dưới bảng
    const outside = mine
      .map((character) => ({ character, entry: character[kind] }))
      .filter(({ entry }) => entry && entry.rank > rows.length)
      .sort((x, y) => x.entry.rank - y.entry.rank);
    if (outside.length) {
      standings.innerHTML += '<tr class="duatop-gap"><td colspan="4" style="text-align:center;opacity:.6;">⋯</td></tr>' +
        outside.map(({ character, entry }) => {
          const tierInfo = getEffectiveTier(tiers, entry);
          return `<tr class="duatop-own">
            <td><span class="rank-medal">${escHtml(fmtNum(entry.rank))}</span></td>
            <td>${escHtml(character.name || "Nhân vật")} <small class="duatop-extra">(bạn)</small></td>
            <td>${escHtml(formatValue(entry.value, true, entry.vnd))}</td>
            <td>${renderRowRewards(tierInfo, '<small class="duatop-extra">Chưa đạt mốc nhận quà</small>')}</td>
          </tr>`;
        }).join("");
    }
  }

  const ASSET_BASE = "https://inuyasha-web.huud09052009.workers.dev";

  function shortCount(n) {
    if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
    if (n >= 1e4) return `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
    return fmtNum(n);
  }

  function renderItemTiles(tier) {
    if (!Array.isArray(tier.items) || !tier.items.length) {
      return `<div>${escHtml(rewardParts(tier).join(" + "))}</div>`;
    }
    return `<div class="duatop-tiles">${tier.items.map((item) => `
      <div class="duatop-tile" title="${escHtml(item.name)} ×${escHtml(fmtNum(item.count))}">
        <div class="duatop-tile-box">
          <img src="${escHtml(ASSET_BASE + item.iconUrl)}" alt="${escHtml(item.name)}" loading="lazy" onerror="this.onerror=null;this.src='${ASSET_BASE}/public/res/ui/dj_50001.png'">
          <span class="duatop-tile-qty">${escHtml(shortCount(item.count))}</span>
        </div>
        <div class="duatop-tile-name">${escHtml(item.name)}</div>
      </div>`).join("")}</div>`;
  }

  function renderTiers(tiers) {
    tierList.innerHTML = tiers.length ? `<ul class="duatop-tier-list">${tiers.map((tier) => {
      const rank = tier.from === tier.to ? fmtNum(tier.from) : `${fmtNum(tier.from)}–${fmtNum(tier.to)}`;
      const minVndDiv = kind === "charge" && Number(tier.minVnd) > 0 
        ? `<div class="duatop-extra">Nạp từ ${escHtml(fmtNum(tier.minVnd))} đ trong tuần</div>` 
        : "";
      return `<li><strong>Hạng ${escHtml(rank)}</strong>${minVndDiv}${renderItemTiles(tier)}</li>`;
    }).join("")}</ul>` : '<p class="duatop-muted">Chưa có mốc quà cho bảng này.</p>';
  }

  function renderSelection() {
    const selected = campaigns.find((entry) => entry.apiUrl === selectedApi);
    if (!selected) return;

    for (const button of clusterPills.querySelectorAll("button")) {
      const active = button.dataset.duatopCluster === selectedApi;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    for (const button of kindPills.querySelectorAll("button")) {
      const active = button.dataset.duatopKind === kind;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    }

    const { campaign } = selected;
    const tiers = campaign.tiers?.[kind] || [];
    const session = readSession();
    const token = session?.clusterTokens?.[selectedApi];
    const mine = token && token === selected.token ? selected.mine : [];

    campaignTitle.innerHTML = escHtml(campaign.name);
    dates.innerHTML = escHtml(`${formatDate(campaign.startSec)} → ${formatDate(campaign.endSec)} (giờ VN)`);
    renderCountdown();
    renderMine(Boolean(session));
    renderStandings(campaign.standings?.[kind] || [], tiers, mine);
    renderTiers(tiers);
  }

  async function refresh() {
    const id = ++refreshId;
    const session = readSession();
    const clusters = await discoverClusters();
    const results = await Promise.all(clusters.map(async (cl, index) => {
      const apiUrl = normApi(cl.apiUrl);
      const token = session?.clusterTokens?.[apiUrl];
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const result = await fetchJson(cl.apiUrl, "/api/portal/toprank", { timeoutMs: 9000, headers });
      if (!result.ok || !result.data.campaign) return null;
      return {
        apiUrl,
        token,
        name: cl.name || `Máy chủ ${fmtNum(index + 1)}`,
        campaign: result.data.campaign,
        mine: result.data.mine || [],
      };
    }));
    if (id !== refreshId) return;

    campaigns = results.filter(Boolean);
    content.hidden = campaigns.length === 0;
    status.hidden = campaigns.length > 0;
    if (!campaigns.length) {
      status.textContent = "Chưa có chiến dịch Đua Top đang diễn ra";
      return;
    }

    if (!campaigns.some((entry) => entry.apiUrl === selectedApi)) {
      selectedApi = campaigns[0].apiUrl;
    }
    const pills = campaigns.map(({ apiUrl, name }) =>
      `<button type="button" class="pill-btn" data-duatop-cluster="${escHtml(apiUrl)}">${escHtml(name)}</button>`
    ).join("");
    if (clusterPills.dataset.renderedPills !== pills) {
      clusterPills.innerHTML = pills;
      clusterPills.dataset.renderedPills = pills;
    }
    renderSelection();
  }

  clusterPills.addEventListener("click", (event) => {
    const button = event.target.closest("[data-duatop-cluster]");
    if (!button) return;
    selectedApi = button.dataset.duatopCluster;
    renderSelection();
  });

  kindPills.addEventListener("click", (event) => {
    const button = event.target.closest("[data-duatop-kind]");
    if (!button) return;
    kind = button.dataset.duatopKind;
    renderSelection();
  });

  window.addEventListener("inu:session-change", () => {
    renderSelection();
    void refresh();
  });

  void refresh();
  window.setInterval(refresh, 60000);
  window.setInterval(renderCountdown, 1000);
})();