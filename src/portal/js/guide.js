(function () {
  "use strict";

  const esc = (window.InuPortal && window.InuPortal.escHtml) || ((s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]));
  const tabsEl = document.getElementById("guide-tabs");
  const bodyEl = document.getElementById("guide-body");
  const badge = document.getElementById("guide-badge");
  let data = null;

  const TABS = [
    ["bat-dau", "Bắt Đầu"],
    ["nang-cap", "Nâng Cấp"],
    ["tuong", "Tướng & Mảnh"],
    ["trang-bi", "Trang Bị & Bộ"],
    ["tim-do", "Tìm Đồ"],
    ["vat-pham", "Tra Vật Phẩm"],
  ];

  const imgUrl = (f) => (data && f ? data.imgBase + f : "");
  // Ảnh game; ẩn nếu lỗi tải để không vỡ bố cục.
  const pic = (f, size, cls) => f ? `<img class="g-img ${cls || ""}" src="${esc(imgUrl(f))}" width="${size}" height="${size}" loading="lazy" alt="" onerror="this.style.visibility='hidden'">` : `<span class="g-img-ph" style="width:${size}px;height:${size}px"></span>`;
  const fmt = (n) => Number(n).toLocaleString("vi-VN");
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");

  // ---------- Nội dung viết tay ----------
  const SECTIONS = {
    "bat-dau": () => `
      <div class="card">
        <div class="card-head"><h2>Chơi InuYasha như thế nào?</h2></div>
        <p>InuYasha là game nhập vai chiến thuật xếp đội hình: bạn sưu tầm <b>tướng</b>, mặc <b>trang bị</b>, nâng cấp để đẩy <b>lực chiến</b> rồi đi ải, đấu trường, boss và các sự kiện.</p>
        <h3>Bắt đầu</h3>
        <ol>
          <li>Đăng ký/đăng nhập tài khoản trên cổng này (bằng Email hoặc số điện thoại), vào mục <a href="/tai-khoan">Tài khoản</a> để chọn máy chủ và nhân vật.</li>
          <li>Bấm <b>Chơi Ngay</b> để chơi trên trình duyệt, hoặc vào <a href="/tai-game">Tải Game</a> để cài bản PC / Android / iOS.</li>
          <li>Làm theo nhiệm vụ dẫn dắt trong game: các tính năng mở dần theo cấp nhân vật.</li>
        </ol>
        <h3>Vòng chơi hằng ngày gợi ý</h3>
        <ul>
          <li>Nhận quà điểm danh và nhiệm vụ ngày.</li>
          <li>Dùng hết <b>Hoạt Lực</b> (thể lực) để đánh ải, tránh để đầy lãng phí.</li>
          <li>Đánh đủ lượt ở Đấu Trường, Võ Đấu, Boss — các lượt này tự hồi theo thời gian.</li>
          <li>Ghé các cửa hàng bằng tiền tệ riêng của từng chế độ để đổi mảnh tướng và Đá Đột Phá (xem mục <a href="#tim-do">Tìm Đồ</a>).</li>
          <li>Xem tab <a href="/su-kien">Sự Kiện</a> để không bỏ lỡ sự kiện giới hạn thời gian.</li>
        </ul>
        <h3>Các tiền tệ chính</h3>
        <ul>
          <li><b>Vàng</b>: tiêu cho cường hóa, đột phá, nâng màu.</li>
          <li><b>Kim Cương</b>: tiền cao cấp, mua lượt, triệu hồi, làm mới shop.</li>
          <li>Mỗi chế độ (Đấu Trường, Võ Đấu, Thần Vực, Công Hội…) có tiền tệ riêng để đổi đồ trong cửa hàng của chế độ đó.</li>
        </ul>
        <div class="guide-note">Mẹo: dùng ô tìm kiếm ở tab <b>Tra Vật Phẩm</b> để biết một món dùng để làm gì và bán ở cửa hàng nào.</div>
      </div>`,

    "nang-cap": () => `
      <div class="card">
        <div class="card-head"><h2>Cách nâng cấp</h2></div>
        <h3>Tướng</h3>
        <ul>
          <li><b>Lên cấp</b>: tăng cấp tướng bằng kinh nghiệm tướng; chỉ số cơ bản tăng theo cấp.</li>
          <li><b>Đột phá (bậc)</b>: mỗi bậc yêu cầu cấp tướng tối thiểu, tốn <b>Đá Đột Phá</b>, vàng và từ các bậc cao hơn cần thêm bảo vật hoặc thẻ/mảnh cùng tên. Mỗi bậc cộng thêm một phần chỉ số gốc và tốc độ (tiên thủ).</li>
          <li><b>Tái sinh</b>: đưa tướng về trạng thái đầu và hoàn lại tài nguyên đã đầu tư.</li>
        </ul>
        <h3>Trang bị</h3>
        <ul>
          <li><b>Cường hóa (cấp)</b>: tốn vàng, tăng chỉ số theo cấp trang bị.</li>
          <li><b>Tinh luyện (bậc)</b>: cần trang bị <b>cùng loại và cùng màu</b> chưa tinh luyện làm nguyên liệu, kèm vàng; cấp trang bị phải đạt mốc yêu cầu của bậc đó.</li>
          <li><b>Nâng màu</b> (trang bị chính của nhân vật): dùng 1 trang bị cùng loại, cùng màu làm nguyên liệu. Phí vàng theo màu hiện tại:
            <table class="guide-table"><tr><th>Từ màu</th><th>Lên màu</th><th>Vàng</th></tr>
            <tr><td>Trắng</td><td>Lục</td><td>1.000</td></tr>
            <tr><td>Lục</td><td>Lam</td><td>5.000</td></tr>
            <tr><td>Lam</td><td>Tím</td><td>10.000</td></tr>
            <tr><td>Tím</td><td>Cam</td><td>100.000</td></tr>
            <tr><td>Cam</td><td>Đỏ 6★</td><td>500.000</td></tr>
            <tr><td>Đỏ 6★</td><td>Đỏ 7★</td><td>5.000.000</td></tr>
            <tr><td>Đỏ 7★</td><td>Đỏ 8★</td><td>10.000.000</td></tr>
            <tr><td>Đỏ 8★</td><td colspan="2">Tối đa</td></tr></table>
          </li>
          <li><b>Bộ trang bị</b>: mặc đủ 2/3/4 món cùng bộ để nhận thêm chỉ số — xem tab <a href="#trang-bi">Trang Bị &amp; Bộ</a>.</li>
          <li><b>Tái sinh trang bị</b>: hoàn lại vàng và nguyên liệu đã dùng để cường hóa / tinh luyện.</li>
        </ul>
        <h3>Bảo vật &amp; Thần Khí</h3>
        <ul>
          <li><b>Bảo vật</b>: tăng cấp bằng bảo vật nguyên liệu; tăng bậc bằng thẻ trùng và vàng.</li>
          <li><b>Thần Khí</b>: tăng cấp để cộng thêm % Công/Máu/Thủ. Phẩm Thần Khí tăng theo cấp: Lục từ cấp 10, Lam từ cấp 20, Tím từ cấp 30, Cam từ cấp 40, rồi lên 6★ từ cấp 56, 7★ từ cấp 71, 8★ từ cấp 86. Lên phẩm là cộng thêm chỉ số, không bao giờ giảm.</li>
        </ul>
        <h3>Sủng vật</h3>
        <ul>
          <li>Tăng cấp sủng vật bằng nguyên liệu sủng vật; <b>Thiên Phú</b> kích hoạt bằng <b>Nội Đan</b> và vàng. Có thể đặt lại thiên phú để nhận lại tài nguyên đã dùng.</li>
        </ul>
        <h3>Đấu Trường &amp; Võ Đấu</h3>
        <ul>
          <li>Võ Đấu có tối đa <b>10 lượt</b>, tự hồi <b>1 lượt mỗi giờ</b>; mỗi trận tốn Hoạt Lực. Có thể bật <b>Đánh Nhanh</b> để đánh liên tiếp.</li>
        </ul>
        <div class="guide-note">Nguyên tắc chung: dồn tài nguyên cho đội hình chính trước, ưu tiên trang bị và bộ trang bị cho tướng bạn dùng nhiều nhất.</div>
      </div>`,
  };

  // ---------- Tướng ----------
  function heroesView() {
    const roles = { 0: "Tất cả", 1: "Công", 2: "Thủ", 3: "Hỗ trợ" };
    bodyEl.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Tướng &amp; mảnh tướng</h2><span class="badge badge-ok">${fmt(data.heroes.length)} tướng</span></div>
        <p>Gom đủ số mảnh để đổi ra tướng. Cột "Nơi bán mảnh" liệt kê các cửa hàng có bán mảnh đó trong dữ liệu game; ngoài ra mảnh còn rơi từ rương, sự kiện và quà chọn mảnh (xem tab Tra Vật Phẩm).</p>
        <div class="guide-toolbar">
          <input id="g-h-q" type="search" placeholder="Tìm tên tướng..." autocomplete="off">
          <select id="g-h-role">${Object.entries(roles).map(([k, v]) => `<option value="${k}">Vai trò: ${v}</option>`).join("")}</select>
          <select id="g-h-color"><option value="0">Mọi màu</option>${[8, 7, 6, 5, 4, 3, 2].map((c) => `<option value="${c}">${esc(colorName(c))}</option>`).join("")}</select>
        </div>
        <div id="g-h-list" class="guide-grid"></div>
        <div id="g-h-more" class="guide-more"></div>
      </div>`;
    const q = document.getElementById("g-h-q"), role = document.getElementById("g-h-role"), color = document.getElementById("g-h-color");
    let shown = 60, last = [];
    function render() {
      const key = norm(q.value);
      last = data.heroes.filter((h) => (!key || norm(h.name).includes(key)) && (role.value === "0" || h.role === Number(role.value)) && (color.value === "0" || h.color === Number(color.value)));
      const slice = last.slice(0, shown);
      document.getElementById("g-h-list").innerHTML = slice.map(heroCard).join("") || '<div class="empty-state">Không có tướng phù hợp.</div>';
      document.getElementById("g-h-more").innerHTML = last.length > shown ? `<button class="btn btn-sm btn-ghost" id="g-h-more-btn">Xem thêm (${last.length - shown})</button>` : "";
      const more = document.getElementById("g-h-more-btn");
      if (more) more.onclick = () => { shown += 60; render(); };
    }
    [q, role, color].forEach((el) => el.addEventListener("input", () => { shown = 60; render(); }));
    render();
  }

  function colorName(c) { return ({ 1: "Trắng", 2: "Lục", 3: "Lam", 4: "Tím", 5: "Cam", 6: "Đỏ 6★", 7: "Đỏ 7★", 8: "Đỏ 8★" })[c] || String(c); }

  function topSetsFor(role) {
    const k = role === 1 ? "scoreAtk" : role === 2 ? "scoreDef" : "scoreSup";
    // Mỗi nhóm phẩm (Tím / Cam / Đỏ) chọn bộ mạnh nhất theo vai trò để gợi ý theo giai đoạn.
    return [[4, 4], [5, 5], [6, 8]].map(([lo, hi]) => data.sets.filter((s) => !s.leadOnly && s.color >= lo && s.color <= hi).sort((x, y) => y[k] - x[k])[0]).filter(Boolean);
  }

const ROLE_KEYS = { 1: ["AP","CRI","CRID","HIT","BOG","DAMADD"], 2: ["HP","DEF","BLO","TEND","DAMCUT","TEN"], 3: ["FSP","RP","DOD","HP"] };
function statScore(stats, role) { const keys = ROLE_KEYS[role] || ROLE_KEYS[1]; return (stats || []).filter((x) => keys.includes(x.k)).reduce((s, x) => s + (String(x.k).endsWith("R") ? x.v : x.v / 10), 0); }
function treasuresFor(h) { return (data.treasures || []).filter((t) => (t.heroes || []).includes(h.id)); }
function setsFor(h, n) { const k = h.role === 1 ? "scoreAtk" : h.role === 2 ? "scoreDef" : "scoreSup"; return [[4, 4], [5, 5], [6, 8]].map(([lo, hi]) => data.sets.filter((s) => !s.leadOnly && s.color >= lo && s.color <= hi).sort((x, y) => y[k] - x[k]).slice(0, n)); }
function singlesFor(h) { return ["Vũ khí", "Mũ", "Áo", "Trang sức"].map((sl) => [sl, (data.singles || []).filter((x) => x.slot === sl && x.stats.length).sort((x, y) => statScore(y.stats, h.role) - statScore(x.stats, h.role) || y.color - x.color).slice(0, 2)]); }
function treasureCard(t) { return `<div class="guide-card guide-card-img">
      ${pic(t.img, 52, "g-item g-q" + t.color)}
      <div class="guide-card-main">
        <h4 class="gc-${t.color}">${esc(t.name)}</h4>
        <span class="guide-chip gc-${t.color}">${esc(colorName(t.color))}</span><span class="guide-chip">${esc(t.type)}</span>
        <div><small>${(t.stats || []).map((x) => esc(x.label) + " +" + fmt(x.v)).join(", ")}</small></div>
        ${t.intro ? `<div><small class="guide-muted">${esc(t.intro)}</small></div>` : ""}
      </div>
    </div>`; }
function heroDetail(h) { h = Object.assign({}, h, { role: h.role || 1 }); const roleName = h.roleName || "Công"; const trs = treasuresFor(h); const sets = setsFor(h, 2); const singles = singlesFor(h); return `<div class="guide-card guide-card-img">
      ${pic(h.img, 72, "g-hero g-q" + h.color)}
      <div class="guide-card-main">
        <h4 class="gc-${h.color}">${esc(h.name)}</h4>
        <span class="guide-chip gc-${h.color}">${esc(h.colorName)} · ${h.star}★</span><span class="guide-chip">${esc(roleName)}</span>
      </div>
    </div>
    <h3>Bảo vật hợp tướng <small>(dữ liệu game)</small></h3>
    ${trs.length ? `<div class="guide-grid">${trs.map(treasureCard).join("")}</div>` : '<div class="empty-state">Tướng này không có bảo vật dành riêng.</div>'}
    <h3>Bộ trang bị gợi ý <small>(tính theo chỉ số, tham khảo)</small></h3>
    ${sets.map((group, i) => `<div class="g-tier"><h5>${["Tím", "Cam", "Đỏ"][i]}</h5><div class="guide-grid">${group.map(setCard).join("")}</div></div>`).join("")}
    <h3>Trang bị lẻ gợi ý</h3>
    ${singles.filter(([, l]) => l.length).map(([sl, l]) => `<div class="g-tier-slot"><h5>${esc(sl)}</h5><div class="guide-grid">${l.map(singleCard).join("")}</div></div>`).join("")}
    <div class="guide-note">Bảo vật hợp tướng là dữ liệu chính xác của game; bộ/trang bị gợi ý do hệ thống tính từ chỉ số theo vai trò (${roleName}), chỉ mang tính tham khảo vì game không gắn trang bị cho từng tướng; bộ Naohi chỉ dành cho nhân vật chính.</div>`; }
function bindHeroFinder() { const q = document.getElementById("g-fd-q"), pick = document.getElementById("g-fd-pick"), res = document.getElementById("g-fd-res"); function renderPick() { const key = norm(q.value); pick.innerHTML = ""; res.innerHTML = ""; if (!key) { pick.innerHTML = '<div class="empty-state">Nhập tên tướng để tìm.</div>'; return; } const all = data.heroes.filter((h) => norm(h.name).includes(key)); all.sort((a, b) => (norm(b.name) === key) - (norm(a.name) === key)); const top = all.slice(0, 8); pick.innerHTML = top.map((h) => `<button type="button" class="pill-btn" data-id="${h.id}">${esc(h.name)}</button>`).join("") || '<div class="empty-state">Không tìm thấy tướng này.</div>'; if (top.length) { res.innerHTML = heroDetail(top[0]); const first = pick.querySelector("button"); if (first) first.classList.add("active"); } } q.addEventListener("input", renderPick); pick.addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (!b) return; pick.querySelectorAll("button").forEach((x) => x.classList.remove("active")); b.classList.add("active"); const h = data.heroes.find((x) => x.id === Number(b.dataset.id)); res.innerHTML = h ? heroDetail(h) : ""; }); renderPick(); }
  function heroCard(h) {
    const fSrc = h.frag && (h.frag.src && h.frag.src.length ? h.frag.src : h.frag.shops);
    const frag = h.frag
      ? `<div><small>Mảnh: <b>${esc(h.frag.name)}</b> — đủ ${fmt(h.frag.need)} mảnh đổi tướng</small></div>` +
        `<div><small>Cách nhận mảnh: ${fSrc.length ? esc(fSrc.join(" · ")) : "chưa thấy bán trong cửa hàng nào; thử Quà Chọn Mảnh hoặc sự kiện"}</small></div>`
      : `<div><small class="guide-muted">Không đổi bằng mảnh thường.</small></div>`;
    return `<div class="guide-card guide-card-img">
      ${pic(h.img, 72, "g-hero g-q" + h.color)}
      <div class="guide-card-main">
      <h4 class="gc-${h.color}">${esc(h.name)}</h4>
      <span class="guide-chip gc-${h.color}">${esc(h.colorName)} · ${h.star}★</span><span class="guide-chip">${esc(h.roleName || "—")}</span>
      <div><small class="guide-muted">${esc(h.intro)}</small></div>
      ${frag}
      ${h.role ? `<div><small>Bộ trang bị gợi ý: ${topSetsFor(h.role).map((s) => esc(s.name)).join(", ")}</small></div>` : ""}
      ${treasuresFor(h).length ? `<div><small>Bảo vật hợp: ${treasuresFor(h).map((t) => esc(t.name)).join(", ")}</small></div>` : ""}
      </div>
    </div>`;
  }

  // ---------- Trang bị ----------
  function equipView() {
    const role = [["Công", 1, "scoreAtk"], ["Thủ", 2, "scoreDef"], ["Hỗ trợ", 3, "scoreSup"]];
    bodyEl.innerHTML = `
      <div class="card"><div class="card-head"><h2>Tìm trang bị theo tướng</h2></div><p>Gõ tên tướng để xem bảo vật hợp tướng và trang bị gợi ý.</p><div class="guide-toolbar"><input id="g-fd-q" type="search" placeholder="Gõ tên tướng, ví dụ: Sesshomaru..." autocomplete="off"></div><div id="g-fd-pick" class="guide-pick"></div><div id="g-fd-res"></div></div>
      <div class="card">
        <div class="card-head"><h2>Trang bị mạnh theo vai trò</h2></div>
        <p>Gợi ý do hệ thống tính từ chỉ số cộng thêm của từng bộ: tướng <b>Công</b> ưu tiên bộ nhiều Công/Công%/Bạo kích; tướng <b>Thủ</b> ưu tiên Máu/Thủ/Chặn/Thủ hộ; tướng <b>Hỗ trợ</b> ưu tiên Tốc độ/Nộ/Né. Đây là gợi ý tham khảo, không phải bảng xếp hạng chính thức.</p>
        <table class="guide-table"><tr><th>Vai trò</th><th>Bộ gợi ý (Tím → Cam → Đỏ)</th></tr>
        ${role.map(([name, r]) => `<tr><td>${name}</td><td>${topSetsFor(r).map((s) => `<span class="gc-${s.color}">${esc(s.name)} (${esc(s.colorName)})</span>`).join(", ")}</td></tr>`).join("")}</table>
      </div>
      <div class="card">
        <div class="card-head"><h2>Toàn bộ bộ trang bị</h2><span class="badge badge-ok">${data.sets.length} bộ</span></div>
        <div class="guide-grid">${data.sets.map(setCard).join("")}</div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Trang bị lẻ (không thuộc bộ)</h2><span class="badge badge-ok">${fmt((data.singles || []).length)} món</span></div>
        <p>Các món không nằm trong bộ nào nên không có thưởng bộ, chỉ có chỉ số gốc (ví dụ <b>Thiết Toái Nha</b>). Chỉ số hiển thị là ở cấp gốc, chưa cường hóa.</p>
        <div class="guide-toolbar">
          <input id="g-s-q" type="search" placeholder="Tìm tên trang bị..." autocomplete="off">
          <select id="g-s-slot"><option value="">Mọi loại</option>${["Vũ khí", "Mũ", "Áo", "Trang sức"].map((v) => `<option value="${v}">${v}</option>`).join("")}</select>
          <select id="g-s-color"><option value="0">Mọi màu</option>${[8, 7, 6, 5, 4, 3, 2, 1].map((c) => `<option value="${c}">${esc(colorName(c))}</option>`).join("")}</select>
        </div>
        <div id="g-s-list"></div>
      </div>`;
    bindHeroFinder();
    const sq = document.getElementById("g-s-q"), ss = document.getElementById("g-s-slot"), sc = document.getElementById("g-s-color");
    function renderSingles() {
      const key = norm(sq.value);
      const list = (data.singles || []).filter((x) => (!key || norm(x.name).includes(key)) && (!ss.value || x.slot === ss.value) && (sc.value === "0" || x.color === Number(sc.value)));
      // Gom theo màu (Đỏ 8★ → Trắng), trong mỗi màu chia theo loại trang bị.
      const slots = ["Vũ khí", "Mũ", "Áo", "Trang sức"];
      document.getElementById("g-s-list").innerHTML = [8, 7, 6, 5, 4, 3, 2, 1].map((c) => {
        const inColor = list.filter((x) => x.color === c);
        if (!inColor.length) return "";
        const bySlot = slots.map((sl) => [sl, inColor.filter((x) => x.slot === sl)]).filter(([, l]) => l.length);
        return `<div class="g-tier"><h3 class="g-tier-h gc-${c}">${esc(colorName(c))} <small>(${inColor.length} món)</small></h3>` +
          bySlot.map(([sl, l]) => `<div class="g-tier-slot"><h5>${esc(sl)}</h5><div class="guide-grid">${l.map(singleCard).join("")}</div></div>`).join("") + `</div>`;
      }).join("") || '<div class="empty-state">Không có trang bị phù hợp.</div>';
    }
    [sq, ss, sc].forEach((el) => el.addEventListener("input", renderSingles));
    renderSingles();
  }

  function singleCard(x) {
    return `<div class="guide-card guide-card-img">
      ${pic(x.img, 52)}
      <div class="guide-card-main">
        <h4 class="gc-${x.color}">${esc(x.name)}</h4>
        <span class="guide-chip gc-${x.color}">${esc(x.colorName)}</span><span class="guide-chip">${esc(x.slot)}</span>
        <div><small>${x.stats.map((t) => esc(t.label) + " +" + fmt(t.v)).join(", ") || "—"}</small></div>
        ${x.intro ? `<div><small class="guide-muted">${esc(x.intro)}</small></div>` : ""}
      </div>
    </div>`;
  }

  function setCard(s) {
    return `<div class="guide-card">
      <h4 class="gc-${s.color}">${esc(s.name)} <small>(${esc(s.colorName)})</small></h4>
      <div class="g-pieces">${s.pieces.map((p) => `<span class="g-piece">${pic(p.img, 52)}<small>${esc(p.slot)}</small></span>`).join("")}</div>
      <div><small>${s.pieces.map((p) => esc(p.name)).join(" · ")}</small></div>
      ${s.bonus.map((b) => `<div><b>${b.need} món:</b> <small>${b.stats.map((x) => esc(x.label) + " +" + fmt(x.v)).join(", ")}</small></div>`).join("")}
    </div>`;
  }

  // ---------- Tìm đồ ----------
  function findView() {
    bodyEl.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Tìm đồ ở đâu?</h2></div>
        <p>Danh sách hàng bán thật trong từng cửa hàng chế độ (theo dữ liệu game). Mỗi cửa hàng dùng tiền tệ riêng của chế độ đó.</p>
        <div class="guide-toolbar"><input id="g-f-q" type="search" placeholder="Gõ tên vật phẩm để biết bán ở đâu..." autocomplete="off"></div>
        <div id="g-f-res"></div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Các cửa hàng</h2></div>
        <div class="guide-grid">${data.shopStock.filter((s) => s.items.length).map((s) => `<div class="guide-card"><h4>${esc(s.name)}</h4><div class="g-shop-items">${s.items.map((it) => `<span class="g-shop-item" title="${esc(it[0])}">${pic(it[1], 40)}<small>${esc(it[0])}</small></span>`).join("")}</div></div>`).join("")}</div>
      </div>
      <div class="card">
        <div class="card-head"><h2>Nguồn khác</h2></div>
        <ul>
          <li><b>Đá Đột Phá</b>: nhận từ rương ải, mạo hiểm; đổi ở Shop Bí Ẩn, Đấu Võ (theo mô tả vật phẩm), cùng Cửa hàng Đấu Trường và Cửa hàng Công Hội.</li>
          <li><b>Mảnh tướng</b>: đổi ở các cửa hàng bên trên, hoặc từ <b>Quà Chọn Mảnh</b> và rương sự kiện.</li>
          <li><b>Linh Khí</b>: đổi vật phẩm cao cấp ở Cửa hàng Bí Cảnh.</li>
          <li><b>Mảnh Yêu Hồn</b>: đổi ở Cửa hàng Phó Bản Công Hội.</li>
        </ul>
      </div>`;
    const q = document.getElementById("g-f-q"), out = document.getElementById("g-f-res");
    q.addEventListener("input", () => {
      const k = norm(q.value);
      if (!k) { out.innerHTML = ""; return; }
      const hits = [];
      for (const s of data.shopStock) for (const [n, im] of s.items) if (norm(n).includes(k)) hits.push([n, s.name, im]);
      const by = new Map(), imgs = new Map();
      for (const [n, s, im] of hits) { by.set(n, (by.get(n) || []).concat(s)); imgs.set(n, im); }
      out.innerHTML = by.size
        ? `<table class="guide-table"><tr><th>Vật phẩm</th><th>Nơi bán</th></tr>${[...by].slice(0, 40).map(([n, s]) => `<tr><td class="g-cell-item"><div class="g-cell-in">${pic(imgs.get(n), 36)}<span>${esc(n)}</span></div></td><td>${esc([...new Set(s)].join(", "))}</td></tr>`).join("")}</table>`
        : '<div class="empty-state">Không thấy vật phẩm này trong cửa hàng nào; có thể rơi từ rương, ải hoặc sự kiện.</div>';
    });
  }

  // ---------- Tra vật phẩm ----------
  function itemsView() {
    bodyEl.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>Tra cứu vật phẩm</h2><span class="badge badge-ok">${fmt(data.items.reduce((n, c) => n + c.list.length, 0))} vật phẩm</span></div>
        <div class="guide-toolbar">
          <input id="g-i-q" type="search" placeholder="Tìm theo tên hoặc công dụng..." autocomplete="off">
          <select id="g-i-cat"><option value="">Mọi loại</option>${data.items.map((c, i) => `<option value="${i}">${esc(c.name)} (${c.list.length})</option>`).join("")}</select>
        </div>
        <div id="g-i-list"></div><div id="g-i-more" class="guide-more"></div>
      </div>`;
    const q = document.getElementById("g-i-q"), cat = document.getElementById("g-i-cat");
    let shown = 80;
    function render() {
      const key = norm(q.value);
      const rows = [];
      data.items.forEach((c, i) => {
        if (cat.value !== "" && Number(cat.value) !== i) return;
        for (const it of c.list) if (!key || norm(it[0]).includes(key) || norm(it[1]).includes(key) || (Array.isArray(it[2]) && norm(it[2].join(" ")).includes(key))) rows.push([c.name, it]);
      });
      document.getElementById("g-i-list").innerHTML = rows.length
        ? `<table class="guide-table"><tr><th>Vật phẩm</th><th>Công dụng</th><th>Cách nhận</th></tr>${rows.slice(0, shown).map(([c, it]) => `<tr><td class="g-cell-item"><div class="g-cell-in">${pic(it[3], 44)}<span><b>${esc(it[0])}</b><br><small class="guide-muted">${esc(c)}</small></span></div></td><td>${esc(it[1])}</td><td>${(it[2] && it[2].length ? it[2] : ["Sự kiện, Nạp & Giftcode"]).map((s) => esc(s)).join("<br>")}</td></tr>`).join("")}</table>`
        : '<div class="empty-state">Không có vật phẩm phù hợp.</div>';
      document.getElementById("g-i-more").innerHTML = rows.length > shown ? `<button class="btn btn-sm btn-ghost" id="g-i-more-btn">Xem thêm (${rows.length - shown})</button>` : "";
      const more = document.getElementById("g-i-more-btn");
      if (more) more.onclick = () => { shown += 120; render(); };
    }
    [q, cat].forEach((el) => el.addEventListener("input", () => { shown = 80; render(); }));
    render();
  }

  const DYNAMIC = { tuong: heroesView, "trang-bi": equipView, "tim-do": findView, "vat-pham": itemsView };

  function currentTab() {
    const h = (location.hash || "").replace("#", "");
    return TABS.some((t) => t[0] === h) ? h : "bat-dau";
  }

  function show() {
    const cur = currentTab();
    tabsEl.innerHTML = TABS.map(([k, l]) => `<button type="button" class="pill-btn${k === cur ? " active" : ""}" data-tab="${k}">${esc(l)}</button>`).join("");
    tabsEl.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { location.hash = b.dataset.tab; }));
    if (SECTIONS[cur]) bodyEl.innerHTML = SECTIONS[cur]();
    else if (data) DYNAMIC[cur]();
    else bodyEl.innerHTML = '<div class="skeleton"></div>';
  }

  // ---------- Trợ lý AI (bong bóng chat nổi, không chiếm chỗ trang) ----------
  (function aiChat() {
    const base = ((window.InuPortal && window.InuPortal.DEFAULT_PRIMARY_API) || "").replace(/\/+$/, "");
    const SUGGEST = ["Tướng nào mạnh cho người mới?", "Mảnh Kagome lấy ở đâu?", "Thiết Toái Nha là gì, ai dùng hợp?", "Bộ trang bị nào hợp tướng Thủ?", "Thiếu vàng thì làm gì?"];
    const root = document.createElement("div");
    root.className = "g-chat";
    root.innerHTML = `
      <button type="button" class="g-chat-fab" aria-label="Hỏi trợ lý AI" aria-expanded="false"><span class="g-chat-fab-ico">💬</span><span class="g-chat-fab-txt">Hỏi AI</span></button>
      <section class="g-chat-panel" hidden role="dialog" aria-label="Trợ lý AI">
        <header class="g-chat-head"><div><b>Trợ lý AI</b> <span class="badge badge-new">Beta</span><div class="g-chat-sub">Trả lời từ dữ liệu game, có thể chưa chính xác</div></div><button type="button" class="g-chat-x" aria-label="Đóng">×</button></header>
        <div class="g-chat-log" aria-live="polite"></div>
        <form class="g-chat-form" autocomplete="off"><input type="text" maxlength="300" placeholder="Hỏi về tướng, trang bị, vật phẩm..."><button type="submit" class="btn btn-sm">Gửi</button></form>
      </section>`;
    document.body.appendChild(root);
    const fab = root.querySelector(".g-chat-fab"), panel = root.querySelector(".g-chat-panel"), log = root.querySelector(".g-chat-log");
    const input = root.querySelector("input"), sendBtn = root.querySelector(".g-chat-form button");
    const fmtReply = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>");
    let busy = false, started = false;
    const bubble = (cls, html) => { const d = document.createElement("div"); d.className = "g-msg " + cls; d.innerHTML = html; log.appendChild(d); log.scrollTop = log.scrollHeight; return d; };
    function greet() {
      bubble("bot", "Chào bạn! Mình trả lời dựa trên dữ liệu tướng, trang bị và vật phẩm trong game. Bạn muốn hỏi gì?");
      const chips = document.createElement("div");
      chips.className = "g-chat-chips";
      chips.innerHTML = SUGGEST.map((q) => `<button type="button" class="g-chat-chip">${esc(q)}</button>`).join("");
      chips.addEventListener("click", (e) => { const b = e.target.closest(".g-chat-chip"); if (b) { chips.remove(); ask(b.textContent); } });
      log.appendChild(chips);
    }
    function toggle(open) {
      panel.hidden = !open;
      root.classList.toggle("open", open);
      fab.setAttribute("aria-expanded", String(open));
      if (open) { if (!started) { started = true; greet(); } setTimeout(() => input.focus(), 50); }
    }
    // Hiệu ứng "gõ chữ": hiện dần từng ký tự (bấm vào câu trả lời để hiện hết ngay).
    const REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function typeInto(el, raw, done) {
      const segs = [];
      let last = 0, m;
      const re = /\*\*(.+?)\*\*/g;
      while ((m = re.exec(raw))) { if (m.index > last) segs.push({ t: raw.slice(last, m.index), b: false }); segs.push({ t: m[1], b: true }); last = re.lastIndex; }
      if (last < raw.length) segs.push({ t: raw.slice(last), b: false });
      const total = segs.reduce((n, x) => n + x.t.length, 0);
      const html = (n, caret) => {
        let left = n, out = "";
        for (const x of segs) {
          if (left <= 0) break;
          const part = esc(x.t.slice(0, left)).replace(/\n/g, "<br>");
          left -= x.t.length;
          out += x.b ? "<b>" + part + "</b>" : part;
        }
        return out + (caret ? '<span class="g-caret"></span>' : "");
      };
      if (REDUCED || total < 2) { el.innerHTML = html(total, false); done(); return; }
      let n = 0, finished = false;
      const step = Math.max(2, Math.ceil(total / 280));
      const finish = () => { if (finished) return; finished = true; clearInterval(timer); el.innerHTML = html(total, false); el.removeEventListener("click", finish); log.scrollTop = log.scrollHeight; done(); };
      const timer = setInterval(() => { n = Math.min(total, n + step); el.innerHTML = html(n, true); log.scrollTop = log.scrollHeight; if (n >= total) finish(); }, 24);
      el.addEventListener("click", finish);
    }
    async function ask(q) {
      q = String(q || "").trim();
      if (!q || busy) return;
      busy = true; sendBtn.disabled = true; input.value = "";
      log.querySelectorAll(".g-chat-chips").forEach((c) => c.remove());
      bubble("me", esc(q));
      const wait = bubble("bot g-think", 'Thinking<span class="g-dots"><i></i><i></i><i></i></span>');
      let reply = "", err = "";
      try {
        const r = await fetch(base + "/api/portal/guide-ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: q }) });
        const j = await r.json().catch(() => null);
        if (j && j.ok && j.reply) reply = String(j.reply);
        else err = (j && j.error) || "Không kết nối được trợ lý, bạn thử lại nhé.";
      } catch { err = "Không kết nối được trợ lý, bạn thử lại nhé."; }
      const finish = () => { busy = false; sendBtn.disabled = false; input.focus(); };
      if (err) {
        wait.className = "g-msg bot err"; wait.textContent = err; log.scrollTop = log.scrollHeight; finish();
      } else {
        wait.className = "g-msg bot";
        typeInto(wait, reply, finish);
      }
    }
    fab.addEventListener("click", () => toggle(panel.hidden));
    root.querySelector(".g-chat-x").addEventListener("click", () => toggle(false));
    root.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) toggle(false); });
  })();

  window.addEventListener("hashchange", () => { show(); window.scrollTo({ top: 0 }); });
  show();
  fetch("/src/portal/data/guide.json?v=20261221r782")
    .then((r) => r.json())
    .then((d) => { data = d; badge.textContent = "Cập nhật " + d.generated; show(); })
    .catch(() => { badge.textContent = "Lỗi tải dữ liệu"; if (!SECTIONS[currentTab()]) bodyEl.innerHTML = '<div class="empty-state">Không tải được dữ liệu bách khoa. Hãy thử tải lại trang.</div>'; });
})();
