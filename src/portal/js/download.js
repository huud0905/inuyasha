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

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDownload);
  } else {
    initDownload();
  }
})();
