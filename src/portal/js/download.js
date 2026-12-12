/* ==========================================================================
   InuYasha Portal — Download Page Controller (src/portal/js/download.js)
   Powers /tai-game: Auto-detects visitor's OS & highlights recommended build
   ========================================================================== */
(function () {
  "use strict";

  function initDownload() {
    const ua = navigator.userAgent || "";
    const isIpadDesktop = /Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1;
    let rec = "web";
    if (/iPhone|iPad|iPod/i.test(ua) || isIpadDesktop) rec = "ios";
    else if (/Android/i.test(ua)) rec = "android";
    else if (/Windows/i.test(ua)) rec = "windows";

    const card = document.querySelector(`[data-platform="${rec}"]`);
    if (card) {
      card.style.borderColor = "rgba(245, 200, 91, 0.72)";
      card.style.boxShadow = "0 18px 46px rgba(245, 200, 91, 0.16)";
      const badge = card.querySelector("[data-rec-badge]");
      if (badge) badge.classList.remove("hidden");
    }
  }

  function syncReleaseLinks() {
    const allowedPrefix = "https://github.com/huud0905/inuyasha/releases/download/";
    const base = (window.InuPortal && window.InuPortal.API_BASE) || "https://inuyasha-server.onrender.com";
    try {
      if (typeof fetch !== "function") return;
      fetch(base + "/public/native_release.json", { cache: "no-cache" })
        .then(function (res) {
          return res && res.ok ? res.json() : null;
        })
        .then(function (data) {
          if (!data || typeof data !== "object") return;
          const urlMap = {
            windows: data.win32 && data.win32.setupUrl,
            "windows-portable": data.win32 && data.win32.portableUrl,
            android: data.android && data.android.apkUrl,
            ios: data.ios && data.ios.ipaUrl,
          };
          document.querySelectorAll("[data-dl]").forEach(function (el) {
            const key = el.getAttribute("data-dl");
            const url = urlMap[key];
            if (typeof url === "string" && url.indexOf(allowedPrefix) === 0) {
              el.href = url;
            }
          });
          const verMap = {
            windows: data.win32,
            android: data.android,
            ios: data.ios,
          };
          document.querySelectorAll("[data-dl-ver]").forEach(function (el) {
            const key = el.getAttribute("data-dl-ver");
            const info = verMap[key];
            if (info && typeof info === "object" && info.displayVersion && info.serverVersion) {
              el.textContent = "v" + info.displayVersion + " • " + info.serverVersion;
            }
          });
        })
        .catch(function () {});
    } catch (e) {}
  }

  function boot() {
    initDownload();
    syncReleaseLinks();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
