/* ==========================================================================
   InuYasha Official Portal — Shared Shell (src/portal/js/layout.js)
   Renders SVG Sprite, Sticky Navbar (auto active route), Mobile Drawer,
   Clean Footer (no group links), Fixed Mobile Bottom Bar, Notice Modal,
   and Web-only Service Worker registration.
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
  </svg>`;

  const NAV_ITEMS = [
    { key: "trang-chu", href: "/trang-chu", icon: "i-home", label: "Trang Chủ" },
    { key: "su-kien", href: "/su-kien", icon: "i-calendar", label: "Sự Kiện" },
    { key: "bang-xep-hang", href: "/bang-xep-hang", icon: "i-trophy", label: "Xếp Hạng" },
    { key: "nap", href: "/nap.html", icon: "i-gem", label: "Nạp VietQR" },
    { key: "tai-game", href: "/tai-game", icon: "i-download", label: "Tải Game" },
  ];

  const DRAWER_ITEMS = [
    { key: "trang-chu", href: "/trang-chu", icon: "i-home", label: "Trang Chủ" },
    { key: "tai-khoan", href: "/tai-khoan", icon: "i-user", label: "Tài Khoản & Giftcode" },
    { key: "nap", href: "/nap.html", icon: "i-gem", label: "Nạp Kim Cương VietQR" },
    { key: "su-kien", href: "/su-kien", icon: "i-calendar", label: "Sự Kiện & Thông Báo" },
    { key: "bang-xep-hang", href: "/bang-xep-hang", icon: "i-trophy", label: "Bảng Xếp Hạng" },
    { key: "tai-game", href: "/tai-game", icon: "i-download", label: "Tải Game (PC / Android / iOS)" },
  ];

  function updateAccountPill() {
    const sess = global.InuPortal?.readSession?.();
    const pill = document.getElementById("nav-account-btn");
    const lbl = document.getElementById("nav-account-label");
    if (!pill || !lbl) return;
    if (sess && sess.payToken) {
      pill.classList.add("logged-in");
      lbl.textContent = sess.account || "Tài Khoản";
    } else {
      pill.classList.remove("logged-in");
      lbl.textContent = "Đăng Nhập";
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

    // 2. Render Sticky Header + Mobile Drawer
    const headerHost = document.getElementById("portal-header");
    if (headerHost) {
      const linksHtml = NAV_ITEMS.map(
        (it) =>
          `<a href="${it.href}" class="${it.key === activePage ? "active" : ""}"><svg class="ico"><use href="#${it.icon}"/></svg>${it.label}</a>`
      ).join("");

      const drawerLinks = DRAWER_ITEMS.map(
        (it) =>
          `<a href="${it.href}" class="${it.key === activePage ? "active" : ""}"><svg class="ico"><use href="#${it.icon}"/></svg>${it.label}</a>`
      ).join("");

      headerHost.innerHTML = `
        <header class="site-header">
          <div class="container nav-inner">
            <a class="brand" href="/trang-chu">
              <img class="brand-icon" src="https://inuyasha-web.huud09052009.workers.dev/public/res/ui/icon.png" alt="InuYasha" width="36" height="36">
              <span class="brand-text">
                <span class="brand-title">INUYASHA</span>
                <span class="brand-sub">Khuyển Dạ Xoa</span>
              </span>
            </a>
            <nav class="nav-links" aria-label="Điều hướng chính">${linksHtml}</nav>
            <div class="nav-actions">
              <a id="nav-account-btn" class="nav-account-pill ${activePage === "tai-khoan" ? "active" : ""}" href="/tai-khoan">
                <span class="nav-account-dot"></span>
                <span id="nav-account-label">Đăng Nhập</span>
              </a>
              <a class="btn btn-crimson btn-sm hide-sm" href="/play.html"><svg class="ico"><use href="#i-play"/></svg>Chơi Ngay</a>
              <button id="btn-mobile-menu" class="nav-burger" type="button" aria-label="Mở menu" aria-expanded="false">
                <svg class="ico ico-lg"><use href="#i-menu"/></svg>
              </button>
            </div>
          </div>
        </header>
        <div id="mobile-drawer" class="mobile-drawer" aria-hidden="true">
          <div class="mobile-drawer-label">Chuyên mục</div>
          ${drawerLinks}
          <a href="/play.html" style="margin-top:6px;background:linear-gradient(135deg,#e12636,#99131f);border-color:rgba(255,205,145,0.35);color:#fff;justify-content:center;font-weight:700;"><svg class="ico"><use href="#i-play"/></svg>Vào Chơi Game Ngay</a>
        </div>`;

      const burger = document.getElementById("btn-mobile-menu");
      const drawer = document.getElementById("mobile-drawer");
      if (burger && drawer) {
        const setOpen = (open) => {
          drawer.classList.toggle("open", open);
          burger.setAttribute("aria-expanded", String(open));
          drawer.setAttribute("aria-hidden", String(!open));
          document.body.style.overflow = open ? "hidden" : "";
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

    // 3. Render Clean Footer (No Community Group Links) + Mobile Bottom Nav
    const footerHost = document.getElementById("portal-footer");
    if (footerHost) {
      footerHost.innerHTML = `
        <footer class="site-footer">
          <div class="container footer-inner">
            <div>
              <strong style="color:var(--gold-soft);">InuYasha — Khuyển Dạ Xoa</strong>
              <span id="footer-version" style="margin-left:8px;opacity:0.75;">v.r432</span>
              <div style="margin-top:4px;font-size:12px;color:var(--text-dim);">
                Cổng Game Chính Thức • Web / PC / Android / iOS • Chơi game điều độ, bảo vệ sức khỏe.
              </div>
            </div>
            <div class="footer-links">
              <a href="/trang-chu">Trang Chủ</a>
              <a href="/tai-khoan">Tài Khoản</a>
              <a href="/su-kien">Sự Kiện</a>
              <a href="/bang-xep-hang">Xếp Hạng</a>
              <a href="/tai-game">Tải Game</a>
              <a href="/nap.html">Nạp VietQR</a>
              <a href="/play.html">Chơi Game</a>
            </div>
          </div>
        </footer>
        <nav class="mobile-bottom-nav" aria-label="Điều hướng nhanh trên điện thoại">
          <a class="mbn-item ${activePage === "trang-chu" ? "active" : ""}" href="/trang-chu">
            <svg class="ico"><use href="#i-home"/></svg><span>Trang Chủ</span>
          </a>
          <a class="mbn-item ${activePage === "nap" ? "active" : ""}" href="/nap.html">
            <svg class="ico"><use href="#i-gem"/></svg><span>Nạp QR</span>
          </a>
          <a class="mbn-item mbn-play" href="/play.html">
            <svg class="ico"><use href="#i-play"/></svg><span>Chơi</span>
          </a>
          <a class="mbn-item ${activePage === "tai-khoan" ? "active" : ""}" href="/tai-khoan">
            <svg class="ico"><use href="#i-user"/></svg><span>Tài Khoản</span>
          </a>
          <a class="mbn-item ${activePage === "tai-game" ? "active" : ""}" href="/tai-game">
            <svg class="ico"><use href="#i-download"/></svg><span>Tải Game</span>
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
