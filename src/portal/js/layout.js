/* ==========================================================================
   InuYasha Official Portal — Shared Shell (src/portal/js/layout.js)
   Facebook-Style App Top Bar (centered tabs + right-corner Account Popover),
   Mobile Drawer, Flush Mobile Bottom Bar, Notice Modal, and Web SW.
   ========================================================================== */
(function (global) {
  "use strict";

  const ICON_SPRITE = `
  <svg xmlns="http://www.w3.org/2000/svg" style="display:none" aria-hidden="true">
    <symbol id="i-home" viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></symbol>
    <symbol id="i-user" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></symbol>
    <symbol id="i-shield" viewBox="0 0 24 24"><path d="M12 3 4 6v6c0 5 3.4 8.4 8 9.8 4.6-1.4 8-4.8 8-9.8V6l-8-3Z"/><path d="m9 12 2 2 4-4"/></symbol>
    <symbol id="i-gift" viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M5 12v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8"/><path d="M12 8H8.5a2.5 2.5 0 1 1 0-5C11 3 12 8 12 8Z"/><path d="M12 8h3.5a2.5 2.5 0 1 0 0-5C13 3 12 8 12 8Z"/></symbol>
    <symbol id="i-play" viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20" fill="currentColor" stroke="none"/></symbol>
    <symbol id="i-gem" viewBox="0 0 24 24"><polygon points="6,3 18,3 22,9 12,21 2,9"/><path d="M2 9h20"/><path d="M12 21 8 9l4-6 4 6-4 12Z"/></symbol>
    <symbol id="i-trophy" viewBox="0 0 24 24"><path d="M6 9H4a2 2 0 0 1-2-2V5h4"/><path d="M18 9h2a2 2 0 0 0 2-2V5h-4"/><path d="M6 4h12v6a6 6 0 0 1-12 0V4Z"/><path d="M12 16v4"/><path d="M8 20h8"/></symbol>
    <symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M3 10h18"/></symbol>
    <symbol id="i-download" viewBox="0 0 24 24"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/></symbol>
    <symbol id="i-server" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><circle cx="7" cy="7" r="1" fill="currentColor"/><circle cx="7" cy="17" r="1" fill="currentColor"/></symbol>
    <symbol id="i-history" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></symbol>
    <symbol id="i-swords" viewBox="0 0 24 24"><path d="m14.5 17.5 3 3 3-3-3-3"/><path d="M3 21 15 9"/><path d="M14 4h6v6"/><path d="M20 4 9 15"/><path d="m6.5 14.5 3 3"/></symbol>
    <symbol id="i-menu" viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/></symbol>
    <symbol id="i-globe" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z"/></symbol>
    <symbol id="i-laptop" viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/></symbol>
    <symbol id="i-phone" viewBox="0 0 24 24"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></symbol>
    <symbol id="i-refresh" viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0 2 5.3"/><path d="M20 4v7h-7"/></symbol>
    <symbol id="i-logout" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></symbol>
    <symbol id="i-bell" viewBox="0 0 24 24"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></symbol>
    <symbol id="i-chat" viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.6 9.6 0 0 1-3.6-.7L3 21l1.6-4.4A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z"/></symbol>
    <symbol id="i-settings" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></symbol>
  </svg>`;

  // Center FB-style tabs (Account Management lives cleanly in its own right-corner menu & /tai-khoan page)
  const NAV_ITEMS = [
    { key: "trang-chu", href: "/trang-chu", icon: "i-home", label: "Trang Chủ" },
    { key: "su-kien", href: "/su-kien", icon: "i-calendar", label: "Sự Kiện" },
    { key: "bang-xep-hang", href: "/bang-xep-hang", icon: "i-trophy", label: "Xếp Hạng" },
    { key: "dua-top", href: "/dua-top", icon: "i-trophy", label: "Đua Top SV" },
    { key: "huong-dan", href: "/huong-dan", icon: "i-shield", label: "Hướng Dẫn" },
    { key: "nap", href: "/nap.html", icon: "i-gem", label: "Nạp VietQR" },
    { key: "tai-game", href: "/tai-game", icon: "i-download", label: "Tải Game" },
  ];

  const DRAWER_ITEMS = [
    { key: "trang-chu", href: "/trang-chu", icon: "i-home", label: "Trang Chủ" },
    { key: "su-kien", href: "/su-kien", icon: "i-calendar", label: "Sự Kiện & Thông Báo" },
    { key: "bang-xep-hang", href: "/bang-xep-hang", icon: "i-trophy", label: "Bảng Xếp Hạng" },
    { key: "dua-top", href: "/dua-top", icon: "i-trophy", label: "Đua Top Server" },
    { key: "huong-dan", href: "/huong-dan", icon: "i-shield", label: "Hướng Dẫn & Bách Khoa" },
    { key: "nap", href: "/nap.html", icon: "i-gem", label: "Nạp Kim Cương VietQR" },
    { key: "tai-game", href: "/tai-game", icon: "i-download", label: "Tải Game (PC / Mobile)" },
    { key: "dieu-khoan", href: "/dieu-khoan", icon: "i-shield", label: "Điều Khoản Trò Chơi" },
  ];

  function updateAccountPill() {
    const sess = global.InuPortal?.readSession?.();
    const pill = document.getElementById("nav-account-btn");
    const lbl = document.getElementById("nav-account-label");
    const initEl = document.getElementById("nav-avatar-initial");
    const menuAvatar = document.getElementById("acc-menu-avatar");
    const menuName = document.getElementById("acc-menu-name");
    const menuSub = document.getElementById("acc-menu-sub");
    const logoutBtn = document.getElementById("acc-menu-logout");

    const loggedIn = Boolean(sess && sess.payToken);
    const accName = loggedIn ? sess.account || "Tài Khoản" : "Đăng Nhập";
    const initial = loggedIn ? accName.trim().charAt(0).toUpperCase() : "?";

    if (pill) pill.classList.toggle("logged-in", loggedIn);
    if (lbl) lbl.textContent = accName;
    if (initEl) initEl.textContent = initial;
    if (menuAvatar) menuAvatar.textContent = initial;
    if (menuName) menuName.textContent = loggedIn ? accName : "Chưa đăng nhập";
    if (menuSub) {
      menuSub.textContent = loggedIn
        ? `${(sess.characters || []).length} nhân vật • Mở trang quản lý`
        : "Đăng nhập hoặc tạo tài khoản mới";
    }
    if (logoutBtn) logoutBtn.classList.toggle("hidden", !loggedIn);

    // Ví: tổng Kim Cương + nhân vật mạnh nhất (số liệu lưu lúc đăng nhập)
    const wallet = document.getElementById("acc-menu-wallet");
    if (wallet) {
      wallet.classList.toggle("hidden", !loggedIn);
      if (loggedIn) {
        const chars = sess.characters || [];
        const diamond = chars.reduce((t, c) => t + Number(c.diamond || 0), 0);
        const top = chars.slice().sort((x, y) => Number(y.fap || 0) - Number(x.fap || 0))[0];
        const dEl = document.getElementById("amw-diamond"), cEl = document.getElementById("amw-chars"), tEl = document.getElementById("amw-top");
        if (dEl) dEl.textContent = diamond.toLocaleString("vi-VN");
        if (cEl) cEl.textContent = String(chars.length);
        if (tEl) {
          const nm = top ? top.playerName || top.name || "" : "";
          tEl.textContent = top ? `Mạnh nhất: ${nm || "Nhân vật"}${top.serverId ? ` · S${top.serverId}` : ""}${top.lv ? ` · Lv.${top.lv}` : ""}` : "";
        }
      }
    }
  }

  function openNoticeModal(notice) {
    let modal = document.getElementById("notice-modal");
    if (!modal) {
      document.body.insertAdjacentHTML(
        "beforeend",
        `<div id="notice-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="notice-modal-title">
          <div class="modal-box">
            <div class="modal-head">
              <div>
                <span id="notice-modal-tag" class="badge badge-new" style="margin-bottom:8px;">Thông Báo</span>
                <h3 id="notice-modal-title">---</h3>
              </div>
              <button id="notice-modal-close" class="modal-close" type="button" aria-label="Đóng">✕</button>
            </div>
            <div id="notice-modal-body" class="modal-body"></div>
          </div>
        </div>`
      );
      modal = document.getElementById("notice-modal");
      document.getElementById("notice-modal-close")?.addEventListener("click", () => modal.classList.add("hidden"));
      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.add("hidden");
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") modal.classList.add("hidden");
      });
    }
    document.getElementById("notice-modal-tag").textContent = notice.tag || "Thông Báo";
    document.getElementById("notice-modal-title").textContent = notice.title || "Thông Báo Hệ Thống";
    document.getElementById("notice-modal-body").textContent = notice.content || "(Không có nội dung)";
    modal.classList.remove("hidden");
  }

  function mountShell() {
    const activePage = document.body.dataset.page || "trang-chu";

    // 1. Inject SVG Sprite once
    document.body.insertAdjacentHTML("afterbegin", ICON_SPRITE);

    // 2. Render FB-Style Sticky Top App Bar + Account Popover + Mobile Drawer
    const headerHost = document.getElementById("portal-header");
    if (headerHost) {
      const linksHtml = NAV_ITEMS.map(
        (it) =>
          `<a href="${it.href}" class="${it.key === activePage ? "active" : ""}" title="${it.label}" aria-label="${it.label}"><svg class="ico"><use href="#${it.icon}"/></svg><span>${it.label}</span></a>`
      ).join("");

      const drawerLinks = DRAWER_ITEMS.map(
        (it) =>
          `<a href="${it.href}" class="${it.key === activePage ? "active" : ""}"><svg class="ico"><use href="#${it.icon}"/></svg>${it.label}</a>`
      ).join("");

      headerHost.innerHTML = `
        <header class="site-header">
          <div class="nav-inner">
            <a class="brand" href="/trang-chu">
              <img class="brand-icon" src="https://inuyasha-web.huud09052009.workers.dev/public/res/ui/icon.png" alt="InuYasha" width="38" height="38">
              <span class="brand-text">
                <span class="brand-title">INUYASHA</span>
                <span class="brand-sub">Khuyển Dạ Xoa</span>
              </span>
            </a>

            <nav class="nav-links" aria-label="Điều hướng chính">${linksHtml}</nav>

            <div class="nav-actions">
              <a class="btn btn-crimson btn-sm hide-sm" href="/play.html"><svg class="ico"><use href="#i-play"/></svg>Chơi Ngay</a>
              <a class="nav-circle-btn hide-sm" href="/su-kien" title="Thông báo & Sự kiện" aria-label="Thông báo và Sự kiện">
                <svg class="ico"><use href="#i-bell"/></svg>
              </a>

              <div class="nav-account-wrap">
                <button id="nav-account-btn" type="button" class="nav-account-pill ${activePage === "tai-khoan" ? "active" : ""}" aria-haspopup="true" aria-expanded="false" aria-controls="nav-account-menu">
                  <span class="nav-avatar-badge">
                    <span id="nav-avatar-initial">?</span>
                    <span class="nav-account-dot"></span>
                  </span>
                  <span id="nav-account-label">Đăng Nhập</span>
                </button>

                <div id="nav-account-menu" class="account-menu hidden" role="menu">
                  <a class="account-menu-profile" href="/tai-khoan">
                    <span id="acc-menu-avatar" class="account-menu-avatar">?</span>
                    <div style="min-width:0;">
                      <div id="acc-menu-name" class="account-menu-name">Chưa đăng nhập</div>
                      <div id="acc-menu-sub" class="account-menu-sub">Mở trang quản lý tài khoản</div>
                    </div>
                  </a>
                  <div id="acc-menu-wallet" class="account-menu-wallet hidden">
                    <div class="amw-stats">
                      <div><small>Kim Cương (lúc đăng nhập)</small><strong id="amw-diamond">0</strong></div>
                      <div><small>Nhân vật</small><strong id="amw-chars">0</strong></div>
                    </div>
                    <div id="amw-top" class="amw-top"></div>
                    <div class="amw-actions">
                      <a class="amw-play" href="/play.html">Chơi ngay</a>
                      <a class="amw-nap" href="/nap.html">Nạp VietQR</a>
                    </div>
                  </div>
                  <div class="account-menu-sep"></div>
                  <a class="account-menu-item" href="/tai-khoan?tab=overview" role="menuitem">
                    <span class="account-menu-item-left"><span class="account-menu-ico"><svg class="ico"><use href="#i-settings"/></svg></span>Quản lý tài khoản</span>
                    <span class="account-menu-chevron">›</span>
                  </a>
                  <a class="account-menu-item" href="/tai-khoan?tab=chars" role="menuitem">
                    <span class="account-menu-item-left"><span class="account-menu-ico"><svg class="ico"><use href="#i-swords"/></svg></span>Nhân vật S1 / S2 / S3</span>
                    <span class="account-menu-chevron">›</span>
                  </a>
                  <a class="account-menu-item" href="/tai-khoan?tab=giftcode" role="menuitem">
                    <span class="account-menu-item-left"><span class="account-menu-ico"><svg class="ico"><use href="#i-gift"/></svg></span>Nhập Giftcode</span>
                    <span class="account-menu-chevron">›</span>
                  </a>
                  <a class="account-menu-item" href="/tai-khoan?tab=security" role="menuitem">
                    <span class="account-menu-item-left"><span class="account-menu-ico"><svg class="ico"><use href="#i-shield"/></svg></span>Bảo mật &amp; Đổi mật khẩu</span>
                    <span class="account-menu-chevron">›</span>
                  </a>
                  <a class="account-menu-item" href="/tai-khoan?tab=history" role="menuitem">
                    <span class="account-menu-item-left"><span class="account-menu-ico"><svg class="ico"><use href="#i-history"/></svg></span>Lịch sử nạp VietQR</span>
                    <span class="account-menu-chevron">›</span>
                  </a>
                  <div class="account-menu-sep"></div>
                  <button id="acc-menu-logout" type="button" class="account-menu-item hidden" role="menuitem">
                    <span class="account-menu-item-left"><span class="account-menu-ico"><svg class="ico"><use href="#i-logout"/></svg></span>Đăng xuất</span>
                  </button>
                </div>
              </div>

              <button id="btn-mobile-menu" class="nav-burger" type="button" aria-label="Mở menu" aria-expanded="false">
                <svg class="ico"><use href="#i-menu"/></svg>
              </button>
            </div>
          </div>
        </header>
        <div id="mobile-drawer" class="mobile-drawer" aria-hidden="true">
          <div class="mobile-drawer-label">Khám phá</div>
          ${drawerLinks}
          <div class="mobile-drawer-label">Tài khoản riêng</div>
          <a href="/tai-khoan" class="${activePage === "tai-khoan" ? "active" : ""}"><svg class="ico"><use href="#i-settings"/></svg>Quản Lý Tài Khoản</a>
          <a href="/tai-khoan?tab=giftcode"><svg class="ico"><use href="#i-gift"/></svg>Nhập Giftcode</a>
          <a href="/tai-khoan?tab=security"><svg class="ico"><use href="#i-shield"/></svg>Bảo mật &amp; Đổi mật khẩu</a>
          <a href="/play.html" style="margin-top:8px;background:linear-gradient(135deg,#e12636,#99131f);color:#fff;justify-content:center;font-weight:700;"><svg class="ico"><use href="#i-play"/></svg>Vào Chơi Game Ngay</a>
        </div>`;

      // Account dropdown popover toggle
      const accBtn = document.getElementById("nav-account-btn");
      const accMenu = document.getElementById("nav-account-menu");
      const closeAccMenu = () => {
        if (!accBtn || !accMenu) return;
        accMenu.classList.add("hidden");
        accBtn.setAttribute("aria-expanded", "false");
      };
      if (accBtn && accMenu) {
        accBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const willOpen = accMenu.classList.contains("hidden");
          accMenu.classList.toggle("hidden", !willOpen);
          accBtn.setAttribute("aria-expanded", String(willOpen));
        });
        document.addEventListener("click", (e) => {
          if (!accMenu.classList.contains("hidden") && !accMenu.contains(e.target) && !accBtn.contains(e.target)) {
            closeAccMenu();
          }
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape") closeAccMenu();
        });
      }

      document.getElementById("acc-menu-logout")?.addEventListener("click", () => {
        global.InuPortal?.clearSession?.();
        closeAccMenu();
        global.InuPortal?.toast?.("Đã đăng xuất tài khoản.", "ok");
        if (activePage === "tai-khoan") {
          location.reload();
        }
      });

      const burger = document.getElementById("btn-mobile-menu");
      const drawer = document.getElementById("mobile-drawer");
      if (burger && drawer) {
        const setOpen = (open) => {
          drawer.classList.toggle("open", open);
          burger.setAttribute("aria-expanded", String(open));
          drawer.setAttribute("aria-hidden", String(!open));
          document.body.style.overflow = open ? "hidden" : "";
          if (open) closeAccMenu();
        };
        burger.addEventListener("click", () => setOpen(!drawer.classList.contains("open")));
        drawer.addEventListener("click", (e) => {
          if (e.target === drawer || e.target.closest("a")) setOpen(false);
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && drawer.classList.contains("open")) setOpen(false);
        });
      }
    }

    // 3. Render Footer (hidden on 3-col desktop homepage where footer sits in left sidebar) + Mobile Bottom Nav
    const footerHost = document.getElementById("portal-footer");
    if (footerHost) {
      const hideFooterDesktop = activePage === "trang-chu" || activePage === "tai-khoan";
      footerHost.innerHTML = `
        <footer class="site-footer ${hideFooterDesktop ? "footer-compact-only" : ""}">
          <div class="container footer-inner">
            <div>
              <strong style="color:var(--gold-soft);">InuYasha — Khuyển Dạ Xoa</strong>
              <span id="footer-version" style="margin-left:8px;opacity:0.75;">v.r433</span>
              <div style="margin-top:4px;font-size:12px;color:var(--text-dim);">
                Cổng Game Chính Thức • Web / PC / Android / iOS • Chơi game điều độ, bảo vệ sức khỏe.
              </div>
            </div>
            <div class="footer-links">
              <a href="/trang-chu">Trang Chủ</a>
              <a href="/su-kien">Sự Kiện</a>
              <a href="/bang-xep-hang">Xếp Hạng</a>
              <a href="/tai-game">Tải Game</a>
              <a href="https://zalo.me/g/mq5ek9bxnriu93rtkwpp" target="_blank" rel="noopener noreferrer">Nhóm Zalo</a>
              <a href="/nap.html">Nạp VietQR</a>
              <a href="/tai-khoan">Quản Lý Tài Khoản</a>
              <a href="/dieu-khoan">Điều Khoản</a>
            </div>
          </div>
        </footer>
        <nav class="mobile-bottom-nav" aria-label="Điều hướng nhanh trên điện thoại">
          <a class="mbn-item ${activePage === "trang-chu" ? "active" : ""}" href="/trang-chu">
            <svg class="ico"><use href="#i-home"/></svg><span>Trang Chủ</span>
          </a>
          <a class="mbn-item ${activePage === "su-kien" ? "active" : ""}" href="/su-kien">
            <svg class="ico"><use href="#i-calendar"/></svg><span>Sự Kiện</span>
          </a>
          <a class="mbn-item mbn-play" href="/play.html">
            <svg class="ico"><use href="#i-play"/></svg><span>Chơi</span>
          </a>
          <a class="mbn-item ${activePage === "nap" ? "active" : ""}" href="/nap.html">
            <svg class="ico"><use href="#i-gem"/></svg><span>Nạp QR</span>
          </a>
          <a class="mbn-item ${activePage === "tai-khoan" ? "active" : ""}" href="/tai-khoan">
            <svg class="ico"><use href="#i-user"/></svg><span>Tài Khoản</span>
          </a>
        </nav>`;
    }

    updateAccountPill();
    global.addEventListener("inu:session-change", updateAccountPill);

    // Register SW on web only (never inside Electron/Capacitor native shells)
    if ("serviceWorker" in navigator) {
      const isNative = Boolean(
        global.__INU_NATIVE_APP__ ||
        global.__INU_ELECTRON__ ||
        global.Capacitor?.isNativePlatform?.() ||
        /^(capacitor|app):$/.test(location.protocol)
      );
      if (!isNative) {
        navigator.serviceWorker.register("/sw.js").catch(() => {});
      }
    }
  }

  global.InuLayout = {
    mountShell,
    updateAccountPill,
    openNoticeModal,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountShell);
  } else {
    mountShell();
  }
})(window);
