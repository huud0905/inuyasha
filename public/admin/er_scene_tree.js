// Plugin Scene: Cây Tiền (bản dựng sát màn hình game 1919x1009)
(function () {
  window.ErScenes = window.ErScenes || [];

  var STAGE_W = 1919;
  var STAGE_H = 1009;
  var activePage = 0;

  var COLOR_LV_FRAMES = {
    1: "c_1.png",
    2: "c_2.png",
    3: "c_3.png",
    4: "c_4.png",
    5: "c_5.png",
    6: "c_6.png",
    7: "c_175.png",
    8: "c_251.png"
  };

  var LEFT_CARDS = [
    { y: 190, label: "Tích Nạp", selected: false, icon: "xshd_39.png" },
    { y: 319, label: "Nạp Đơn", selected: false, icon: "xshd_39.png" },
    { y: 516, label: "Vòng Quay Bảo Khố", selected: false, icon: "xshd_43.png" },
    { y: 713, label: "Cây Tiền", selected: true, icon: "xshd_41.png" },
    { y: 910, label: "Đập Trứng Vàng", selected: false, icon: "xshd_38.png" }
  ];

  var PREVIEW_COORDS = [
    { x: 894, y: 300 },
    { x: 1147, y: 347 },
    { x: 750, y: 457 },
    { x: 1418, y: 440 },
    { x: 995, y: 535 }
  ];

  var MILESTONE_Y = [855, 695, 535, 375];

  function qualityToColorLv(q) {
    var n = Number(q) || 1;
    if (n >= 40) return 8;
    if (n >= 30) return 7;
    if (n >= 20) return 6;
    if (n >= 13) return 5;
    if (n >= 8) return 4;
    if (n >= 4) return 3;
    if (n >= 2) return 2;
    return 1;
  }

  function frameForQuality(q) {
    return COLOR_LV_FRAMES[qualityToColorLv(q)] || "c_1.png";
  }

  function formatCount(n) {
    var num = Number(n);
    if (!isFinite(num) || num <= 0) return "";
    if (num >= 1e9) {
      var b = num / 1e9;
      return (b >= 100 || b % 1 === 0 ? Math.round(b) : Number(b.toFixed(1))) + "B";
    }
    if (num >= 1e6) {
      var m = num / 1e6;
      return (m >= 100 || m % 1 === 0 ? Math.round(m) : Number(m.toFixed(1))) + "M";
    }
    if (num >= 1e5) {
      var k = num / 1e3;
      return (k >= 100 || k % 1 === 0 ? Math.round(k) : Number(k.toFixed(1))) + "K";
    }
    return String(Math.floor(num));
  }

  function injectStyles(ctx) {
    if (document.getElementById("er-scene-tree-style")) return;
    var fontUrl = ctx.asset("/public/res/UTMCAFETA.ttf");
    var st = document.createElement("style");
    st.id = "er-scene-tree-style";
    st.textContent = [
      "@font-face {",
      "  font-family: 'InuPangwa';",
      "  src: url('" + fontUrl + "') format('truetype');",
      "  font-display: swap;",
      "}",
      ".er-tree-root {",
      "  width: 100%;",
      "  user-select: none;",
      "}",
      ".er-tree-stage-outer {",
      "  position: relative;",
      "  width: 100%;",
      "  overflow: hidden;",
      "  background: #000;",
      "}",
      ".er-tree-stage {",
      "  position: absolute;",
      "  left: 0;",
      "  top: 0;",
      "  width: 1919px;",
      "  height: 1009px;",
      "  transform-origin: top left;",
      "  overflow: hidden;",
      "  font-family: 'InuPangwa', sans-serif;",
      "  color: #fff;",
      "}",
      ".er-tree-outline {",
      "  text-shadow:",
      "    -2px -2px 0 #160a03, 2px -2px 0 #160a03,",
      "    -2px 2px 0 #160a03, 2px 2px 0 #160a03,",
      "    0 -2px 0 #160a03, 0 2px 0 #160a03,",
      "    -2px 0 0 #160a03, 2px 0 0 #160a03,",
      "    0 3px 4px rgba(0, 0, 0, 0.75);",
      "}",
      ".er-tree-bg {",
      "  position: absolute;",
      "  left: 0;",
      "  top: 0;",
      "  width: 1919px;",
      "  height: 1009px;",
      "  object-fit: cover;",
      "  pointer-events: none;",
      "}",
      ".er-tree-topbar {",
      "  position: absolute;",
      "  left: 360px;",
      "  top: 8px;",
      "  width: 1559px;",
      "  height: 94px;",
      "  background: linear-gradient(90deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.62) 10%, rgba(0,0,0,0.62) 92%, rgba(0,0,0,0.45) 100%);",
      "  z-index: 10;",
      "  pointer-events: none;",
      "}",
      ".er-tree-top-title {",
      "  position: absolute;",
      "  left: 864px;",
      "  top: 59px;",
      "  transform: translate(-50%, -50%);",
      "  font-size: 40px;",
      "  color: #ffd84a;",
      "  white-space: nowrap;",
      "  z-index: 11;",
      "  pointer-events: none;",
      "}",
      ".er-tree-currency {",
      "  position: absolute;",
      "  transform: translate(-50%, -50%);",
      "  display: flex;",
      "  align-items: center;",
      "  gap: 8px;",
      "  font-size: 32px;",
      "  color: #fff6d2;",
      "  white-space: nowrap;",
      "  z-index: 11;",
      "  pointer-events: none;",
      "}",
      ".er-tree-currency img {",
      "  width: 48px;",
      "  height: 48px;",
      "  object-fit: contain;",
      "}",
      ".er-tree-close {",
      "  position: absolute;",
      "  left: 1834px;",
      "  top: 78px;",
      "  width: 110px;",
      "  height: 110px;",
      "  object-fit: contain;",
      "  transform: translate(-50%, -50%);",
      "  z-index: 12;",
      "  pointer-events: none;",
      "}",
      ".er-tree-left-card {",
      "  position: absolute;",
      "  left: 261px;",
      "  width: 450px;",
      "  height: 158px;",
      "  transform: translate(-50%, -50%);",
      "  display: flex;",
      "  align-items: center;",
      "  box-sizing: border-box;",
      "  padding: 0 22px 0 24px;",
      "  gap: 14px;",
      "  z-index: 4;",
      "  pointer-events: none;",
      "}",
      ".er-tree-left-card-bg {",
      "  position: absolute;",
      "  left: 0;",
      "  top: 0;",
      "  width: 450px;",
      "  height: 158px;",
      "  object-fit: fill;",
      "  z-index: 0;",
      "}",
      ".er-tree-left-card.selected .er-tree-left-card-bg {",
      "  filter: sepia(0.45) saturate(2.1) hue-rotate(-8deg) brightness(1.12);",
      "}",
      ".er-tree-left-card-icon {",
      "  position: relative;",
      "  z-index: 1;",
      "  width: 86px;",
      "  height: 86px;",
      "  object-fit: contain;",
      "  flex: 0 0 auto;",
      "}",
      ".er-tree-left-card-text {",
      "  position: relative;",
      "  z-index: 1;",
      "  font-size: 34px;",
      "  line-height: 1.15;",
      "  color: #ffffff;",
      "  flex: 1 1 auto;",
      "}",
      ".er-tree-left-card.selected .er-tree-left-card-text {",
      "  color: #fff2a8;",
      "}",
      ".er-tree-desc-strip {",
      "  position: absolute;",
      "  left: 650px;",
      "  top: 168px;",
      "  width: 740px;",
      "  height: 46px;",
      "  background: linear-gradient(90deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.62) 8%, rgba(0,0,0,0.62) 92%, rgba(0,0,0,0.08) 100%);",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  z-index: 6;",
      "  pointer-events: none;",
      "}",
      ".er-tree-desc-text {",
      "  font-size: 32px;",
      "  color: #b6e83d;",
      "  white-space: nowrap;",
      "}",
      ".er-tree-rule-btn {",
      "  position: absolute;",
      "  left: 1508px;",
      "  top: 285px;",
      "  transform: translate(-50%, -50%) scale(1.4);",
      "  z-index: 7;",
      "  pointer-events: none;",
      "}",
      ".er-tree-cd-head {",
      "  position: absolute;",
      "  left: 1604px;",
      "  top: 168px;",
      "  display: flex;",
      "  align-items: center;",
      "  gap: 8px;",
      "  font-size: 32px;",
      "  color: #ffd84a;",
      "  white-space: nowrap;",
      "  z-index: 7;",
      "  pointer-events: none;",
      "}",
      ".er-tree-cd-head img {",
      "  height: 24px;",
      "  width: auto;",
      "}",
      ".er-tree-cd-box {",
      "  position: absolute;",
      "  left: 1740px;",
      "  top: 238px;",
      "  width: 300px;",
      "  height: 56px;",
      "  transform: translate(-50%, -50%);",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  z-index: 7;",
      "  pointer-events: none;",
      "}",
      ".er-tree-cd-box img {",
      "  position: absolute;",
      "  left: 0;",
      "  top: 0;",
      "  width: 300px;",
      "  height: 56px;",
      "  object-fit: fill;",
      "}",
      ".er-tree-cd-text {",
      "  position: relative;",
      "  z-index: 1;",
      "  font-size: 28px;",
      "  color: #4ee8ff;",
      "  white-space: nowrap;",
      "}",
      ".er-tree-sprite {",
      "  position: absolute;",
      "  left: 1075px;",
      "  top: 590px;",
      "  width: 930px;",
      "  height: 771px;",
      "  transform: translate(-50%, -50%);",
      "  object-fit: contain;",
      "  z-index: 3;",
      "  pointer-events: none;",
      "}",
      ".er-tree-game-btn {",
      "  position: absolute;",
      "  transform: translate(-50%, -50%);",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  z-index: 6;",
      "  pointer-events: none;",
      "}",
      ".er-tree-game-btn img {",
      "  position: absolute;",
      "  left: 0;",
      "  top: 0;",
      "  width: 100%;",
      "  height: 100%;",
      "  object-fit: fill;",
      "}",
      ".er-tree-game-btn span {",
      "  position: relative;",
      "  z-index: 1;",
      "  font-size: 34px;",
      "  color: #ffffff;",
      "  white-space: nowrap;",
      "}",
      ".er-tree-progress-bar {",
      "  position: absolute;",
      "  left: 1862px;",
      "  top: 660px;",
      "  width: 700px;",
      "  height: 60px;",
      "  transform: translate(-50%, -50%) rotate(-90deg);",
      "  object-fit: fill;",
      "  z-index: 6;",
      "  pointer-events: none;",
      "}",
      ".er-tree-progress-text {",
      "  position: absolute;",
      "  left: 1862px;",
      "  top: 663px;",
      "  transform: translate(-50%, -50%);",
      "  font-size: 26px;",
      "  color: #ffffff;",
      "  white-space: nowrap;",
      "  z-index: 7;",
      "  pointer-events: none;",
      "}",
      ".er-tree-item-card {",
      "  position: relative;",
      "  display: inline-flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  box-sizing: border-box;",
      "  cursor: pointer;",
      "  flex: 0 0 auto;",
      "  border-radius: 6px;",
      "}",
      ".er-tree-item-card:hover {",
      "  outline: 3px solid #ffe46b;",
      "  outline-offset: 2px;",
      "  box-shadow: 0 0 14px rgba(255, 228, 107, 0.75);",
      "  z-index: 20;",
      "}",
      ".er-tree-item-stage {",
      "  position: absolute;",
      "  transform: translate(-50%, -50%);",
      "  z-index: 8;",
      "}",
      ".er-tree-item-frame {",
      "  position: absolute;",
      "  left: 0;",
      "  top: 0;",
      "  width: 100%;",
      "  height: 100%;",
      "  object-fit: fill;",
      "  pointer-events: none;",
      "  z-index: 1;",
      "}",
      ".er-tree-item-icon {",
      "  position: relative;",
      "  width: 90%;",
      "  height: 90%;",
      "  object-fit: contain;",
      "  pointer-events: none;",
      "  z-index: 2;",
      "}",
      ".er-tree-item-count {",
      "  position: absolute;",
      "  left: 4%;",
      "  right: 4%;",
      "  bottom: 4%;",
      "  background: rgba(0, 0, 0, 0.72);",
      "  color: #ffffff;",
      "  font-family: 'InuPangwa', sans-serif;",
      "  line-height: 1.15;",
      "  text-align: center;",
      "  padding: 1px 3px;",
      "  border-radius: 2px;",
      "  pointer-events: none;",
      "  z-index: 3;",
      "  white-space: nowrap;",
      "  overflow: hidden;",
      "  text-overflow: ellipsis;",
      "}",
      ".er-tree-mile-label {",
      "  position: absolute;",
      "  transform: translate(-50%, -50%);",
      "  font-size: 28px;",
      "  color: #ffffff;",
      "  white-space: nowrap;",
      "  cursor: pointer;",
      "  z-index: 9;",
      "  padding: 0 4px;",
      "  border-radius: 4px;",
      "}",
      ".er-tree-mile-label:hover {",
      "  outline: 2px solid rgba(255, 228, 107, 0.85);",
      "  background: rgba(0, 0, 0, 0.35);",
      "}",
      ".er-tree-mile-num {",
      "  color: #ff3b30;",
      "}",
      ".er-tree-mile-input {",
      "  width: 82px;",
      "  font-family: 'InuPangwa', sans-serif;",
      "  font-size: 26px;",
      "  color: #ff5c52;",
      "  background: rgba(12, 10, 8, 0.92);",
      "  border: 2px solid #ffe46b;",
      "  border-radius: 4px;",
      "  text-align: center;",
      "  outline: none;",
      "  padding: 0 4px;",
      "  appearance: textfield;",
      "}",
      ".er-tree-mile-input::-webkit-inner-spin-button,",
      ".er-tree-mile-input::-webkit-outer-spin-button {",
      "  -webkit-appearance: none;",
      "  margin: 0;",
      "}",
      ".er-tree-mile-plus {",
      "  position: absolute;",
      "  transform: translate(-50%, -50%);",
      "  width: 34px;",
      "  height: 34px;",
      "  border-radius: 50%;",
      "  border: 2px solid rgba(255, 228, 107, 0.65);",
      "  background: rgba(0, 0, 0, 0.55);",
      "  color: #ffe46b;",
      "  font-family: sans-serif;",
      "  font-size: 24px;",
      "  font-weight: bold;",
      "  line-height: 1;",
      "  display: flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  cursor: pointer;",
      "  opacity: 0.65;",
      "  z-index: 9;",
      "  padding: 0;",
      "}",
      ".er-tree-mile-plus:hover {",
      "  opacity: 1;",
      "  border-color: #ffe46b;",
      "  background: rgba(0, 0, 0, 0.85);",
      "}",
      ".er-tree-bar {",
      "  background: #14171d;",
      "  border: 1px solid #2b313c;",
      "  border-top: none;",
      "  padding: 10px 14px 12px;",
      "  color: #e4e7ec;",
      "  font-family: sans-serif;",
      "}",
      ".er-tree-bar-row {",
      "  display: flex;",
      "  align-items: center;",
      "  flex-wrap: wrap;",
      "  gap: 8px;",
      "  padding-bottom: 10px;",
      "  margin-bottom: 10px;",
      "  border-bottom: 1px solid #252b35;",
      "  font-size: 13px;",
      "}",
      ".er-tree-bar-label {",
      "  color: #b7c0ce;",
      "  font-weight: 600;",
      "}",
      ".er-tree-page-sep {",
      "  color: #5d6675;",
      "}",
      ".er-tree-page-link {",
      "  background: transparent;",
      "  border: 1px solid #343c4a;",
      "  color: #c8d0dc;",
      "  border-radius: 4px;",
      "  padding: 2px 9px;",
      "  font-size: 13px;",
      "  cursor: pointer;",
      "}",
      ".er-tree-page-link:hover {",
      "  border-color: #ffd84a;",
      "  color: #fff;",
      "}",
      ".er-tree-page-link.active {",
      "  background: #8a6518;",
      "  border-color: #ffd84a;",
      "  color: #fff;",
      "  font-weight: 700;",
      "}",
      ".er-tree-pool-head {",
      "  display: flex;",
      "  align-items: center;",
      "  gap: 10px;",
      "  margin-bottom: 8px;",
      "}",
      ".er-tree-pool-title {",
      "  font-size: 13px;",
      "  font-weight: 700;",
      "  color: #ffd84a;",
      "}",
      ".er-tree-pool-add {",
      "  background: #232a36;",
      "  border: 1px solid #445066;",
      "  color: #ffe46b;",
      "  border-radius: 4px;",
      "  width: 26px;",
      "  height: 24px;",
      "  font-size: 16px;",
      "  font-weight: bold;",
      "  line-height: 1;",
      "  cursor: pointer;",
      "  display: inline-flex;",
      "  align-items: center;",
      "  justify-content: center;",
      "  padding: 0;",
      "}",
      ".er-tree-pool-add:hover {",
      "  background: #303a4a;",
      "  border-color: #ffd84a;",
      "}",
      ".er-tree-pool-list {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  gap: 10px;",
      "}",
      ".er-tree-pool-item {",
      "  background: #1b2028;",
      "  border: 1px solid #2b3340;",
      "  border-radius: 6px;",
      "  padding: 6px;",
      "  display: flex;",
      "  flex-direction: column;",
      "  align-items: center;",
      "  gap: 4px;",
      "}",
      ".er-tree-pool-pct {",
      "  font-size: 11px;",
      "  font-weight: 700;",
      "  color: #9ee089;",
      "}",
      ".er-tree-pool-w {",
      "  width: 62px;",
      "  box-sizing: border-box;",
      "  background: #101318;",
      "  border: 1px solid #394354;",
      "  border-radius: 3px;",
      "  color: #eef2f7;",
      "  font-size: 11px;",
      "  text-align: center;",
      "  padding: 2px 4px;",
      "  appearance: textfield;",
      "}",
      ".er-tree-pool-w::-webkit-inner-spin-button,",
      ".er-tree-pool-w::-webkit-outer-spin-button {",
      "  -webkit-appearance: none;",
      "  margin: 0;",
      "}"
    ].join("\n");
    document.head.appendChild(st);
  }

  function uiImg(ctx, file) {
    return ctx.asset("/public/res/ui/" + file);
  }

  function makeItemCard(ctx, reward, count, size, onClick, extraTooltip) {
    var safeReward = reward || { ResourceTypeSub: 1111, ModelId: 0 };
    var vis = (ctx.visual && reward) ? (ctx.visual(safeReward) || {}) : {};
    var itemName = (ctx.name && reward) ? ctx.name(safeReward) : "";

    var card = document.createElement("div");
    card.className = "er-tree-item-card";
    card.style.width = size + "px";
    card.style.height = size + "px";

    var tipParts = [];
    if (itemName) tipParts.push(itemName);
    if (extraTooltip) tipParts.push(extraTooltip);
    if (tipParts.length) card.title = tipParts.join(" — ");

    var frame = document.createElement("img");
    frame.className = "er-tree-item-frame";
    frame.src = uiImg(ctx, frameForQuality(vis.quality));
    frame.alt = "";
    card.appendChild(frame);

    if (vis.iconUrl) {
      var icon = document.createElement("img");
      icon.className = "er-tree-item-icon";
      icon.src = vis.iconUrl;
      icon.alt = itemName || "";
      card.appendChild(icon);
    }

    var countText = formatCount(count);
    if (countText) {
      var strip = document.createElement("div");
      strip.className = "er-tree-item-count";
      strip.style.fontSize = Math.max(12, Math.round(size * 0.21)) + "px";
      strip.textContent = countText;
      card.appendChild(strip);
    }

    if (typeof onClick === "function") {
      card.onclick = function (e) {
        e.stopPropagation();
        onClick();
      };
    }

    return card;
  }

  function makeGameButton(ctx, imgFile, w, h, x, y, label) {
    var btn = document.createElement("div");
    btn.className = "er-tree-game-btn";
    btn.style.left = x + "px";
    btn.style.top = y + "px";
    btn.style.width = w + "px";
    btn.style.height = h + "px";

    var bg = document.createElement("img");
    bg.src = uiImg(ctx, imgFile);
    bg.alt = "";
    btn.appendChild(bg);

    var txt = document.createElement("span");
    txt.className = "er-tree-outline";
    txt.textContent = label;
    btn.appendChild(txt);

    return btn;
  }

  function render(container, ctx) {
    injectStyles(ctx);

    if (container._erTreeRO) {
      container._erTreeRO.disconnect();
      container._erTreeRO = null;
    }

    var showList = ctx.values["tree.show"];
    var milePages = ctx.values["tree.milestones"];
    var poolList = ctx.values["tree.pool"];

    if (!Array.isArray(showList)) {
      showList = [];
      ctx.values["tree.show"] = showList;
    }
    if (!Array.isArray(milePages)) {
      milePages = [];
      ctx.values["tree.milestones"] = milePages;
    }
    if (!Array.isArray(poolList)) {
      poolList = [];
      ctx.values["tree.pool"] = poolList;
    }
    if (milePages.length === 0) {
      milePages.push([]);
      ctx.values["tree.milestones"] = milePages;
    }
    if (activePage >= milePages.length) {
      activePage = 0;
    }

    var root = document.createElement("div");
    root.className = "er-tree-root";

    // Fixed 1919x1009 stage scaled to container width
    var stageOuter = document.createElement("div");
    stageOuter.className = "er-tree-stage-outer";

    var stage = document.createElement("div");
    stage.className = "er-tree-stage";

    // Background
    var bgImg = document.createElement("img");
    bgImg.className = "er-tree-bg";
    bgImg.src = uiImg(ctx, "xshd_111.jpg");
    bgImg.alt = "";
    stage.appendChild(bgImg);

    // Top bar
    var topBar = document.createElement("div");
    topBar.className = "er-tree-topbar";
    stage.appendChild(topBar);

    var topTitle = document.createElement("div");
    topTitle.className = "er-tree-top-title er-tree-outline";
    topTitle.textContent = "Sự Kiện Chung - Cây Tiền";
    stage.appendChild(topTitle);

    // Decorative currencies: Diamonds (1111) & Gold (1112)
    var currencies = [
      { x: 1250, y: 58, text: "999M", reward: { ResourceTypeSub: 1111, ModelId: 0 } },
      { x: 1520, y: 58, text: "26.3B", reward: { ResourceTypeSub: 1112, ModelId: 0 } }
    ];
    currencies.forEach(function (cur) {
      var el = document.createElement("div");
      el.className = "er-tree-currency er-tree-outline";
      el.style.left = cur.x + "px";
      el.style.top = cur.y + "px";
      var vis = ctx.visual ? (ctx.visual(cur.reward) || {}) : {};
      if (vis.iconUrl) {
        var ic = document.createElement("img");
        ic.src = vis.iconUrl;
        ic.alt = "";
        el.appendChild(ic);
      }
      var sp = document.createElement("span");
      sp.textContent = cur.text;
      el.appendChild(sp);
      stage.appendChild(el);
    });

    // Close button
    var closeImg = document.createElement("img");
    closeImg.className = "er-tree-close";
    closeImg.src = uiImg(ctx, "c_15.png");
    closeImg.alt = "";
    stage.appendChild(closeImg);

    // Left event list (5 cards)
    LEFT_CARDS.forEach(function (item) {
      var card = document.createElement("div");
      card.className = "er-tree-left-card" + (item.selected ? " selected" : "");
      card.style.top = item.y + "px";

      var cbg = document.createElement("img");
      cbg.className = "er-tree-left-card-bg";
      cbg.src = uiImg(ctx, "xshd_2.png");
      cbg.alt = "";
      card.appendChild(cbg);

      var cic = document.createElement("img");
      cic.className = "er-tree-left-card-icon";
      cic.src = uiImg(ctx, item.icon);
      cic.alt = "";
      card.appendChild(cic);

      var ctxt = document.createElement("div");
      ctxt.className = "er-tree-left-card-text er-tree-outline";
      ctxt.textContent = "Sự Kiện Chung - " + item.label;
      card.appendChild(ctxt);

      stage.appendChild(card);
    });

    // Description strip
    var descStrip = document.createElement("div");
    descStrip.className = "er-tree-desc-strip";
    var descText = document.createElement("div");
    descText.className = "er-tree-desc-text er-tree-outline";
    descText.textContent = "Chiêu Tài: Nhận ngẫu nhiên Vàng, Kim Cương, vật phẩm...";
    descStrip.appendChild(descText);
    stage.appendChild(descStrip);

    // Rule icon
    var ruleImg = document.createElement("img");
    ruleImg.className = "er-tree-rule-btn";
    ruleImg.src = uiImg(ctx, "zh_4.png");
    ruleImg.alt = "";
    stage.appendChild(ruleImg);

    // Countdown heading & box
    var cdHead = document.createElement("div");
    cdHead.className = "er-tree-cd-head er-tree-outline";
    var cdSpot = document.createElement("img");
    cdSpot.src = uiImg(ctx, "jchd_4.png");
    cdSpot.alt = "";
    cdHead.appendChild(cdSpot);
    var cdTitle = document.createElement("span");
    cdTitle.textContent = "Đếm ngược sự kiện";
    cdHead.appendChild(cdTitle);
    stage.appendChild(cdHead);

    var cdBox = document.createElement("div");
    cdBox.className = "er-tree-cd-box";
    var cdBg = document.createElement("img");
    cdBg.src = uiImg(ctx, "jchd_5.png");
    cdBg.alt = "";
    cdBox.appendChild(cdBg);
    var cdVal = document.createElement("div");
    cdVal.className = "er-tree-cd-text er-tree-outline";
    cdVal.textContent = "28 ngày 05:51:02";
    cdBox.appendChild(cdVal);
    stage.appendChild(cdBox);

    // Money Tree sprite
    var treeImg = document.createElement("img");
    treeImg.className = "er-tree-sprite";
    treeImg.src = uiImg(ctx, "xshd_110.png");
    treeImg.alt = "";
    stage.appendChild(treeImg);

    // 5 preview items on the tree
    PREVIEW_COORDS.forEach(function (pos, idx) {
      var entry = showList[idx];
      var rew = entry && Array.isArray(entry.Reward) && entry.Reward[0] ? entry.Reward[0] : null;
      var card = makeItemCard(
        ctx,
        rew,
        rew ? (rew.Count || 1) : 0,
        118,
        function () {
          ctx.openItem({
            reward: rew ? { ResourceTypeSub: rew.ResourceTypeSub, ModelId: rew.ModelId } : { ResourceTypeSub: 1111, ModelId: 0 },
            count: rew ? (rew.Count || 1) : 1,
            apply: function (newRew, newCount) {
              if (!showList[idx]) showList[idx] = { Reward: [{}] };
              if (!Array.isArray(showList[idx].Reward)) showList[idx].Reward = [{}];
              showList[idx].Reward[0] = {
                ResourceTypeSub: newRew.ResourceTypeSub,
                ModelId: newRew.ModelId,
                Count: newCount
              };
              ctx.values["tree.show"] = showList;
              ctx.changed();
            },
            remove: null
          });
        }
      );
      card.classList.add("er-tree-item-stage");
      card.style.left = pos.x + "px";
      card.style.top = pos.y + "px";
      stage.appendChild(card);
    });

    // Bottom action buttons
    stage.appendChild(makeGameButton(ctx, "c_78.png", 190, 90, 724, 933, "Nạp Ngay"));
    stage.appendChild(makeGameButton(ctx, "c_76.png", 204, 86, 1074, 933, "Chiêu Tài"));
    stage.appendChild(makeGameButton(ctx, "c_76.png", 204, 86, 1422, 933, "Rút X10"));

    // Right column: milestone cards (current page)
    var currentPageItems = Array.isArray(milePages[activePage]) ? milePages[activePage] : [];
    var extraHint = "Game chỉ hiển thị quà đầu tiên của mốc";

    currentPageItems.forEach(function (row, rowIdx) {
      var y = rowIdx < MILESTONE_Y.length ? MILESTONE_Y[rowIdx] : (855 - rowIdx * 160);
      var rewards = Array.isArray(row.Reward) ? row.Reward : [];
      var firstRew = rewards[0] || null;

      var mainCard = makeItemCard(
        ctx,
        firstRew,
        firstRew ? (firstRew.Count || 1) : 0,
        118,
        function () {
          ctx.openItem({
            reward: firstRew ? { ResourceTypeSub: firstRew.ResourceTypeSub, ModelId: firstRew.ModelId } : { ResourceTypeSub: 1111, ModelId: 0 },
            count: firstRew ? (firstRew.Count || 1) : 1,
            apply: function (nr, nc) {
              if (!Array.isArray(row.Reward)) row.Reward = [];
              if (!row.Reward[0]) {
                row.Reward[0] = { ResourceTypeSub: nr.ResourceTypeSub, ModelId: nr.ModelId, Count: nc };
              } else {
                row.Reward[0].ResourceTypeSub = nr.ResourceTypeSub;
                row.Reward[0].ModelId = nr.ModelId;
                row.Reward[0].Count = nc;
              }
              ctx.changed();
            },
            remove: rewards.length > 1 ? function () {
              rewards.splice(0, 1);
              ctx.changed();
            } : null
          });
        }
      );
      mainCard.classList.add("er-tree-item-stage");
      mainCard.style.left = "1691px";
      mainCard.style.top = y + "px";
      if (rowIdx === 3) {
        mainCard.style.transform = "translate(-50%, -50%) scale(1.12)";
      }
      stage.appendChild(mainCard);

      // Extra rewards (2nd and further) to the LEFT at x = 1691 - 110 * k
      for (var k = 1; k < rewards.length; k++) {
        (function (rIdx) {
          var r = rewards[rIdx];
          var extraCard = makeItemCard(
            ctx,
            r,
            r.Count || 1,
            84,
            function () {
              ctx.openItem({
                reward: { ResourceTypeSub: r.ResourceTypeSub, ModelId: r.ModelId },
                count: r.Count || 1,
                apply: function (nr, nc) {
                  r.ResourceTypeSub = nr.ResourceTypeSub;
                  r.ModelId = nr.ModelId;
                  r.Count = nc;
                  ctx.changed();
                },
                remove: rewards.length > 1 ? function () {
                  rewards.splice(rIdx, 1);
                  ctx.changed();
                } : null
              });
            },
            extraHint
          );
          extraCard.classList.add("er-tree-item-stage");
          extraCard.style.left = (1691 - 110 * rIdx) + "px";
          extraCard.style.top = y + "px";
          stage.appendChild(extraCard);
        })(k);
      }

      // Small "+" button to the left of the milestone's rewards
      var plusBtn = document.createElement("button");
      plusBtn.type = "button";
      plusBtn.className = "er-tree-mile-plus";
      plusBtn.textContent = "+";
      plusBtn.title = "Thêm quà mốc (" + extraHint + ")";
      var plusX = rewards.length > 1
        ? (1691 - 110 * (rewards.length - 1) - 68)
        : (rowIdx === 3 ? 1594 : 1600);
      plusBtn.style.left = plusX + "px";
      plusBtn.style.top = y + "px";
      plusBtn.onclick = function (e) {
        e.stopPropagation();
        ctx.pickItem(function (picked) {
          if (!Array.isArray(row.Reward)) row.Reward = [];
          row.Reward.push({
            ResourceTypeSub: picked.ResourceTypeSub,
            ModelId: picked.ModelId,
            Count: picked.Count || 1
          });
          ctx.changed();
        });
      };
      stage.appendChild(plusBtn);

      // "Đạt N lần" inline-editable label under the milestone card
      var mileLabel = document.createElement("div");
      mileLabel.className = "er-tree-mile-label er-tree-outline";
      mileLabel.style.left = "1691px";
      mileLabel.style.top = (y + (rowIdx === 3 ? 82 : 76)) + "px";
      mileLabel.title = "Nhấp để sửa số lần mốc";

      function renderMileLabelText() {
        mileLabel.innerHTML = "";
        mileLabel.appendChild(document.createTextNode("Đạt "));
        var numSpan = document.createElement("span");
        numSpan.className = "er-tree-mile-num";
        numSpan.textContent = String(row.Num != null ? row.Num : 0);
        mileLabel.appendChild(numSpan);
        mileLabel.appendChild(document.createTextNode(" lần"));
      }
      renderMileLabelText();

      mileLabel.onclick = function (e) {
        e.stopPropagation();
        if (mileLabel.querySelector("input")) return;
        var done = false;
        mileLabel.innerHTML = "";
        mileLabel.appendChild(document.createTextNode("Đạt "));
        var inp = document.createElement("input");
        inp.type = "number";
        inp.className = "er-tree-mile-input";
        inp.style.width = "90px";
        inp.style.boxSizing = "border-box";
        inp.style.padding = "0 4px";
        inp.style.textAlign = "center";
        inp.value = row.Num != null ? row.Num : 0;
        inp.onclick = function (ev) { ev.stopPropagation(); };
        function commit() {
          if (done) return;
          done = true;
          var parsed = parseInt(inp.value, 10);
          row.Num = isNaN(parsed) ? 0 : Math.max(0, parsed);
          ctx.changed();
        }
        inp.onkeydown = function (ev) {
          if (ev.key === "Enter") {
            ev.preventDefault();
            commit();
          } else if (ev.key === "Escape") {
            done = true;
            renderMileLabelText();
          }
        };
        inp.onblur = commit;
        mileLabel.appendChild(inp);
        mileLabel.appendChild(document.createTextNode(" lần"));
        inp.focus();
        inp.select();
      };
      stage.appendChild(mileLabel);
    });

    // Vertical progress bar (brush stroke rotated -90) and "0 lần"
    var progImg = document.createElement("img");
    progImg.className = "er-tree-progress-bar";
    progImg.src = uiImg(ctx, "xyzy_16.png");
    progImg.alt = "";
    stage.appendChild(progImg);

    var progText = document.createElement("div");
    progText.className = "er-tree-progress-text er-tree-outline";
    progText.textContent = "0 lần";
    stage.appendChild(progText);

    stageOuter.appendChild(stage);
    root.appendChild(stageOuter);

    // Compact dark bar OUTSIDE and below the stage
    var bar = document.createElement("div");
    bar.className = "er-tree-bar";

    // Page switcher: Mốc trang 1 / 2 / 3
    var pageRow = document.createElement("div");
    pageRow.className = "er-tree-bar-row";
    var pageLabel = document.createElement("span");
    pageLabel.className = "er-tree-bar-label";
    pageLabel.textContent = "Mốc trang";
    pageRow.appendChild(pageLabel);

    milePages.forEach(function (_, pIdx) {
      if (pIdx > 0) {
        var sep = document.createElement("span");
        sep.className = "er-tree-page-sep";
        sep.textContent = "/";
        pageRow.appendChild(sep);
      }
      var pBtn = document.createElement("button");
      pBtn.type = "button";
      pBtn.className = "er-tree-page-link" + (activePage === pIdx ? " active" : "");
      pBtn.textContent = String(pIdx + 1);
      pBtn.onclick = function () {
        activePage = pIdx;
        render(container, ctx);
      };
      pageRow.appendChild(pBtn);
    });
    bar.appendChild(pageRow);

    // Section: Rung cây có thể ra (tree.pool)
    var poolHead = document.createElement("div");
    poolHead.className = "er-tree-pool-head";
    var poolTitle = document.createElement("span");
    poolTitle.className = "er-tree-pool-title";
    poolTitle.textContent = "Rung cây có thể ra";
    poolHead.appendChild(poolTitle);

    var addPoolBtn = document.createElement("button");
    addPoolBtn.type = "button";
    addPoolBtn.className = "er-tree-pool-add";
    addPoolBtn.textContent = "+";
    addPoolBtn.title = "Thêm vật phẩm rung cây";
    addPoolBtn.onclick = function () {
      ctx.pickItem(function (picked) {
        poolList.push({
          type: picked.ResourceTypeSub,
          modelId: picked.ModelId,
          count: picked.Count || 1,
          weight: 10
        });
        ctx.values["tree.pool"] = poolList;
        ctx.changed();
      });
    };
    poolHead.appendChild(addPoolBtn);
    bar.appendChild(poolHead);

    var totalWeight = poolList.reduce(function (acc, it) {
      return acc + (Number(it.weight) || 0);
    }, 0);

    var poolGrid = document.createElement("div");
    poolGrid.className = "er-tree-pool-list";

    poolList.forEach(function (pItem, pIdx) {
      var wrap = document.createElement("div");
      wrap.className = "er-tree-pool-item";

      var card = makeItemCard(
        ctx,
        { ResourceTypeSub: pItem.type, ModelId: pItem.modelId },
        pItem.count || 1,
        82,
        function () {
          ctx.openItem({
            reward: { ResourceTypeSub: pItem.type, ModelId: pItem.modelId },
            count: pItem.count || 1,
            apply: function (nr, nc) {
              pItem.type = nr.ResourceTypeSub;
              pItem.modelId = nr.ModelId;
              pItem.count = nc;
              ctx.changed();
            },
            remove: function () {
              poolList.splice(pIdx, 1);
              ctx.values["tree.pool"] = poolList;
              ctx.changed();
            }
          });
        }
      );
      wrap.appendChild(card);

      var w = Number(pItem.weight) || 0;
      var pct = totalWeight > 0 ? ((w / totalWeight) * 100).toFixed(1) : "0.0";
      var pctEl = document.createElement("div");
      pctEl.className = "er-tree-pool-pct";
      pctEl.textContent = pct + "%";
      wrap.appendChild(pctEl);

      var wInput = document.createElement("input");
      wInput.type = "number";
      wInput.className = "er-tree-pool-w";
      wInput.title = "Tỉ trọng";
      wInput.value = w;
      wInput.onchange = function () {
        pItem.weight = Math.max(1, parseInt(wInput.value, 10) || 1);
        ctx.changed();
      };
      wrap.appendChild(wInput);

      poolGrid.appendChild(wrap);
    });

    bar.appendChild(poolGrid);
    root.appendChild(bar);

    container.innerHTML = "";
    container.appendChild(root);

    function applyScale() {
      var w = stageOuter.clientWidth || container.clientWidth || 0;
      if (w <= 0) return;
      var scale = w / STAGE_W;
      stage.style.transform = "scale(" + scale + ")";
      stageOuter.style.height = (STAGE_H * scale) + "px";
    }
    applyScale();

    if (typeof ResizeObserver !== "undefined") {
      var ro = new ResizeObserver(applyScale);
      ro.observe(stageOuter);
      container._erTreeRO = ro;
    }
  }

  window.ErScenes.push({
    id: "tree",
    title: "Cây Tiền",
    keys: ["tree.show", "tree.milestones", "tree.pool"],
    render: render
  });
})();
