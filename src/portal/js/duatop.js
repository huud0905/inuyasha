(function () {
  "use strict";

  const { discoverClusters, escHtml, fetchJson, fmtNum, normApi, readSession } = window.InuPortal;
  const status = document.getElementById("duatop-status");
  const content = document.getElementById("duatop-content");
  const clusterPills = document.getElementById("duatop-clusters");
  const kindPills = document.getElementById("duatop-kinds");
  const mineCard = document.getElementById("duatop-mine");
  const loginCard = document.getElementById("duatop-login");
  const characters = document.getElementById("duatop-characters");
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

  function formatValue(value, personal = false) {
    if (kind === "charge" && !personal) return "—";
    if (kind === "level") return `Lv ${fmtNum(value)}`;
    if (kind === "charge") return `${fmtNum(value)} ₫`;
    return fmtNum(value);
  }

  function renderMine(mine, tiers, signedIn) {
    mineCard.hidden = !signedIn;
    loginCard.hidden = signedIn;
    if (!signedIn) {
      characters.replaceChildren();
      return;
    }
    if (!mine.length) {
      characters.innerHTML = '<p class="duatop-muted">Chưa có vị trí nhân vật để hiển thị trên cụm này.</p>';
      return;
    }

    // Mốc dễ đạt nhất là mốc có giới hạn hạng lớn nhất.
    const lastTier = tiers.reduce((last, tier) => (!last || tier.to > last.to ? tier : last), null);
    characters.innerHTML = `<ul>${mine.map((character) => {
      const entry = character[kind];
      const tier = entry ? tierForRank(tiers, entry.rank) : null;
      const position = entry ? `Hạng ${fmtNum(entry.rank)} · ${formatValue(entry.value, true)}` : "Chưa vào bảng";
      let reward = "Chưa đạt mốc nhận quà";
      if (tier) {
        reward = rewardParts(tier).join(" + ");
      } else if (!entry && lastTier) {
        reward = `Cần vào Top ${fmtNum(lastTier.to)} để nhận ${rewardParts(lastTier).join(" + ")}`;
      }
      return `<li><strong>${escHtml(character.name || "Nhân vật")}</strong> · ${escHtml(position)}
        <small class="duatop-extra">${escHtml(reward)}</small></li>`;
    }).join("")}</ul>`;
  }

  function renderStandings(rows, tiers, mine) {
    const names = new Set(mine.map(({ name }) => name).filter(Boolean));
    standings.innerHTML = rows.length ? rows.map((row) => {
      const tier = tierForRank(tiers, row.rank);
      const kc = tier?.kc > 0 ? `<span class="duatop-kc">+${escHtml(fmtNum(tier.kc))} KC</span>` : "";
      const extra = tier?.extra?.length
        ? `<small class="duatop-extra">${escHtml(tier.extra.join(" · "))}</small>`
        : "";
      return `<tr${names.has(row.name) ? ' class="duatop-own"' : ""}>
        <td><span class="rank-medal ${medals[row.rank] || ""}">${escHtml(fmtNum(row.rank))}</span></td>
        <td>${escHtml(row.name)}</td>
        <td>${escHtml(formatValue(row.value))}</td>
        <td>${kc}${extra || (kc ? "" : "—")}</td>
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
          const tier = tierForRank(tiers, entry.rank);
          const kc = tier?.kc > 0 ? `<span class="duatop-kc">+${escHtml(fmtNum(tier.kc))} KC</span>` : "";
          const extra = tier?.extra?.length
            ? `<small class="duatop-extra">${escHtml(tier.extra.join(" · "))}</small>`
            : "";
          return `<tr class="duatop-own">
            <td><span class="rank-medal">${escHtml(fmtNum(entry.rank))}</span></td>
            <td>${escHtml(character.name || "Nhân vật")} <small class="duatop-extra">(bạn)</small></td>
            <td>${escHtml(formatValue(entry.value, true))}</td>
            <td>${kc}${extra || (kc ? "" : '<small class="duatop-extra">Chưa đạt mốc nhận quà</small>')}</td>
          </tr>`;
        }).join("");
    }
  }

  function renderTiers(tiers) {
    tierList.innerHTML = tiers.length ? `<ul>${tiers.map((tier) => {
      const rank = tier.from === tier.to ? fmtNum(tier.from) : `${fmtNum(tier.from)}–${fmtNum(tier.to)}`;
      return `<li><strong>Hạng ${escHtml(rank)}</strong>: ${escHtml(rewardParts(tier).join(" + "))}</li>`;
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
    renderMine(mine, tiers, Boolean(session));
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