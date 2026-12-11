(function () {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  var STAGE_W = 1919;
  var STAGE_H = 1009;
  var SCALE = STAGE_W / 1217;

  var spikeStates = new WeakMap();
  var palaceStates = new WeakMap();

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function typed(previous, value) {
    return typeof previous === "string" ? String(value) : value;
  }

  function installStyles() {
    if (document.getElementById("er-shop-style")) return;
    var style = document.createElement("style");
    style.id = "er-shop-style";
    style.textContent = [
      ".er-shop-num-gold .er-kit-number-value { color: #ffd84a; }",
      ".er-shop-num-white .er-kit-number-value { color: #ffffff; }",
      ".er-shop-num-green .er-kit-number-value { color: #4cff4c; }",
      ".er-shop-below {",
      "  background: var(--bg-card);",
      "  color: var(--text);",
      "  border: 1px solid var(--border);",
      "  border-top: none;",
      "  padding: 12px 14px;",
      "  font-family: inherit;",
      "  font-size: 13px;",
      "}",
      ".er-shop-below .er-kit-below-title {",
      "  color: var(--text);",
      "  margin: 0 0 10px;",
      "  font-size: 14px;",
      "  font-weight: 700;",
      "}",
      ".er-shop-bar {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 8px;",
      "  margin-bottom: 8px;",
      "}",
      ".er-shop-row {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 8px;",
      "  padding: 8px 10px;",
      "  margin-top: 6px;",
      "  border: 1px solid var(--border);",
      "  border-radius: 6px;",
      "  background: var(--bg-card);",
      "  color: var(--text);",
      "}",
      ".er-shop-btn {",
      "  background: var(--bg-card);",
      "  color: var(--text);",
      "  border: 1px solid var(--border);",
      "  border-radius: 6px;",
      "  padding: 5px 10px;",
      "  font-size: 13px;",
      "  cursor: pointer;",
      "}",
      ".er-shop-btn.active {",
      "  font-weight: 700;",
      "  outline: 2px solid var(--text);",
      "  outline-offset: -1px;",
      "}",
      ".er-shop-field {",
      "  display: inline-flex;",
      "  align-items: center;",
      "  gap: 4px;",
      "  color: var(--text);",
      "}",
      ".er-shop-input, .er-shop-select {",
      "  background: var(--bg-card);",
      "  color: var(--text);",
      "  border: 1px solid var(--border);",
      "  border-radius: 4px;",
      "  padding: 3px 6px;",
      "  font-size: 13px;",
      "}",
      ".er-shop-input { width: 76px; }",
      ".er-shop-hint { opacity: 0.8; font-size: 12px; }"
    ].join("\n");
    document.head.appendChild(style);
  }

  function placeLua(el, luaX, luaY, anchorX, anchorY) {
    var ax = anchorX == null ? 0.5 : anchorX;
    var ay = anchorY == null ? 0.5 : anchorY;
    el.style.position = "absolute";
    el.style.left = Math.round(luaX * SCALE) + "px";
    el.style.top = "";
    el.style.bottom = Math.round(luaY * SCALE) + "px";
    el.style.transform = "translate(" + (-ax * 100) + "%, " + (ay * 100) + "%)";
    return el;
  }

  function placePercentLua(el, pctX, luaY, anchorX, anchorY) {
    var ax = anchorX == null ? 0.5 : anchorX;
    var ay = anchorY == null ? 0.5 : anchorY;
    el.style.position = "absolute";
    el.style.left = pctX + "%";
    el.style.top = "";
    el.style.bottom = Math.round(luaY * SCALE) + "px";
    el.style.transform = "translate(" + (-ax * 100) + "%, " + (ay * 100) + "%)";
    return el;
  }

  function scaledSprite(parent, ctx, file, luaX, luaY, fallbackW, fallbackH, extraScale, anchorX, anchorY) {
    var mult = SCALE * (extraScale == null ? 1 : extraScale);
    var el = document.createElement("img");
    el.src = ctx.asset("/public/res/ui/" + file);
    el.alt = "";
    el.className = "er-kit-img";
    el.style.objectFit = "fill";
    if (fallbackW) el.style.width = Math.round(fallbackW * mult) + "px";
    if (fallbackH) el.style.height = Math.round(fallbackH * mult) + "px";

    function fit() {
      if (el.naturalWidth && el.naturalHeight) {
        el.style.width = Math.round(el.naturalWidth * mult) + "px";
        el.style.height = Math.round(el.naturalHeight * mult) + "px";
      }
    }

    el.onload = fit;
    if (luaX != null && luaY != null) {
      placeLua(el, luaX, luaY, anchorX, anchorY);
    }
    parent.appendChild(el);
    if (el.complete) fit();
    return el;
  }

  function luaText(parent, str, luaX, luaY, options) {
    options = options || {};
    var el = document.createElement("div");
    el.className = "er-kit-text er-kit-outline";
    el.textContent = str;
    el.style.fontSize = Math.round((options.size || 22) * SCALE) + "px";
    el.style.color = options.color || "#ffffff";
    el.style.textAlign = options.align || "center";
    if (options.pctX != null) {
      placePercentLua(el, options.pctX, luaY, options.anchorX, options.anchorY);
    } else {
      placeLua(el, luaX, luaY, options.anchorX, options.anchorY);
    }
    parent.appendChild(el);
    return el;
  }

  function luaButton(parent, ctx, file, label, luaX, luaY, fallbackW, fallbackH, fontSize, extraScale) {
    var scale = extraScale == null ? 1 : extraScale;
    var wrap = document.createElement("div");
    wrap.style.pointerEvents = "none";
    wrap.style.zIndex = "6";
    placeLua(wrap, luaX, luaY, 0.5, 0.5);

    var img = scaledSprite(wrap, ctx, file, null, null, fallbackW, fallbackH, scale);
    img.style.display = "block";

    var caption = document.createElement("div");
    caption.className = "er-kit-text er-kit-outline";
    caption.textContent = label;
    caption.style.position = "absolute";
    caption.style.left = "50%";
    caption.style.top = "50%";
    caption.style.transform = "translate(-50%, -50%)";
    caption.style.fontSize = Math.round(fontSize * SCALE * scale) + "px";
    caption.style.color = "#ffffff";
    wrap.appendChild(caption);

    parent.appendChild(wrap);
    return wrap;
  }

  function createModalStage(container, ctx, bgFile, title, defaultW, defaultH) {
    installStyles();
    var kit = window.ErKit;
    var scene = kit.stage(container, ctx, {
      background: bgFile,
      title: title,
      selected: null
    });
    var stage = scene.el;
    // ModalColorLayer is a full-width popup without the left event list or topbar.
    Array.prototype.forEach.call(stage.children, function (child) {
      child.style.display = "none";
    });
    stage.style.background = "rgba(0, 0, 0, 0.72)";

    var panel = document.createElement("div");
    panel.style.position = "absolute";
    panel.style.left = "50%";
    panel.style.top = "50%";
    panel.style.width = Math.round(defaultW * SCALE) + "px";
    panel.style.height = Math.round(defaultH * SCALE) + "px";
    panel.style.transform = "translate(-50%, -50%)";
    stage.appendChild(panel);

    var bg = document.createElement("img");
    bg.src = ctx.asset("/public/res/ui/" + bgFile);
    bg.alt = "";
    bg.className = "er-kit-img";
    bg.style.position = "absolute";
    bg.style.inset = "0";
    bg.style.width = "100%";
    bg.style.height = "100%";
    bg.style.objectFit = "fill";
    bg.style.zIndex = "0";
    panel.appendChild(bg);

    function fitPanel() {
      if (!bg.naturalWidth || !bg.naturalHeight) return;
      var w = Math.round(bg.naturalWidth * SCALE);
      var h = Math.round(bg.naturalHeight * SCALE);
      panel.style.width = w + "px";
      panel.style.height = h + "px";
      var fit = Math.min(1, (STAGE_W - 40) / w, (STAGE_H - 30) / h);
      panel.style.transform = fit < 1
        ? "translate(-50%, -50%) scale(" + fit + ")"
        : "translate(-50%, -50%)";
    }

    bg.onload = fitPanel;
    if (bg.complete) fitPanel();

    return { kit: kit, stage: stage, wrapper: scene.wrapper, panel: panel };
  }

  function commitCtx(ctx, onCommit) {
    return {
      values: ctx.values,
      asset: ctx.asset,
      visual: ctx.visual,
      name: ctx.name,
      openItem: function (opts) { return ctx.openItem(opts); },
      pickItem: function (cb) { return ctx.pickItem(cb); },
      changed: function () {
        onCommit();
        ctx.changed();
      }
    };
  }

  function serializeRewards(items) {
    return items.map(function (item) {
      return [item.ResourceTypeSub, item.ModelId, item.Count].join(",");
    }).join("||");
  }

  function rowRewardSource(row) {
    if (row.GetResource != null) return row.GetResource;
    if (row.Reward != null) return row.Reward;
    return "";
  }

  function syncRowRewards(row, list, syncRewardField) {
    var committed = list.commit();
    row.GetResource = committed;
    if (syncRewardField && has(row, "Reward")) {
      if (typeof row.Reward === "string") {
        row.Reward = typeof committed === "string" ? committed : serializeRewards(list.items);
      } else if (Array.isArray(row.Reward)) {
        var mirrorList = window.ErKit.rewardList(row.Reward);
        mirrorList.items.length = 0;
        list.items.forEach(function (it) { mirrorList.add(it); });
        row.Reward = mirrorList.commit();
      } else {
        row.Reward = committed;
      }
    }
  }

  function makeInlineNumber(kit, stage, options, colorClass) {
    var label = kit.numberLabel(stage, 0, 0, options);
    if (colorClass) label.classList.add(colorClass);
    return label;
  }

  function makeDiamondPrice(kit, stage, ctx, row, fontSize, colorClass) {
    var wrap = document.createElement("div");
    wrap.style.display = "inline-flex";
    wrap.style.alignItems = "center";
    wrap.style.gap = "6px";
    wrap.style.zIndex = "9";

    var visual = ctx.visual && ctx.visual({ ResourceTypeSub: 1111, ModelId: 0 });
    if (visual && visual.iconUrl) {
      var icon = document.createElement("img");
      icon.src = visual.iconUrl;
      icon.alt = "";
      icon.style.width = Math.round(fontSize * SCALE * 1.15) + "px";
      icon.style.height = Math.round(fontSize * SCALE * 1.15) + "px";
      icon.style.objectFit = "contain";
      icon.style.pointerEvents = "none";
      wrap.appendChild(icon);
    }

    var num = makeInlineNumber(kit, stage, {
      size: Math.round(fontSize * SCALE),
      get: function () { return Number(row.BuyNum) || 0; },
      set: function (next) { row.BuyNum = typed(row.BuyNum, next); }
    }, colorClass);
    num.title = "Sửa giá Kim Cương";
    num.style.position = "static";
    num.style.left = "";
    num.style.top = "";
    num.style.transform = "none";
    wrap.appendChild(num);

    return wrap;
  }

  function makeButton(parent, label, title, onClick, isActive) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "er-shop-btn" + (isActive ? " active" : "");
    btn.textContent = label;
    if (title) {
      btn.title = title;
      btn.setAttribute("aria-label", title);
    }
    btn.onclick = onClick;
    parent.appendChild(btn);
    return btn;
  }

  function makeNumberField(parent, caption, value, onChange) {
    var label = document.createElement("label");
    label.className = "er-shop-field";
    label.textContent = caption + " ";
    var input = document.createElement("input");
    input.type = "number";
    input.className = "er-shop-input";
    input.value = value == null ? 0 : value;
    input.onchange = function () {
      onChange(Math.max(0, parseInt(input.value, 10) || 0));
    };
    label.appendChild(input);
    parent.appendChild(label);
    return input;
  }

  function formatCountdown(endDate) {
    var remain = Number(endDate) - Math.floor(Date.now() / 1000);
    if (!isFinite(remain) || remain <= 0) return "23:59:59";
    var days = Math.floor(remain / 86400);
    var h = Math.floor((remain % 86400) / 3600);
    var m = Math.floor((remain % 3600) / 60);
    var s = Math.floor(remain % 60);
    var pad = function (n) { return n < 10 ? "0" + n : String(n); };
    var clock = pad(h) + ":" + pad(m) + ":" + pad(s);
    return days > 0 ? days + " ngày " + clock : clock;
  }

  function nextIdOf(rows) {
    return rows.reduce(function (max, row) {
      return Math.max(max, Number(row.Id) || 0);
    }, 0) + 1;
  }

  // Scene 1: spike.shop — TimeSpikeLayer ("Giờ vàng giá sốc")
  function renderSpike(container, ctx) {
    var rows = ctx.values["spike.shop"];
    if (!Array.isArray(rows)) rows = ctx.values["spike.shop"] = [];

    var state = spikeStates.get(rows);
    if (!state) {
      state = { selectedIndex: 0 };
      spikeStates.set(rows, state);
    }
    if (state.selectedIndex >= rows.length) state.selectedIndex = Math.max(0, rows.length - 1);

    var ui = createModalStage(container, ctx, "xshd_78.png", "Giờ vàng giá sốc", 950, 460);
    var kit = ui.kit;
    var stage = ui.stage;
    var panel = ui.panel;

    scaledSprite(panel, ctx, "c_15.png", 890, 400, 70, 70, 1, 0.5, 0.5).style.zIndex = "12";

    var row = rows[state.selectedIndex];
    if (row) {
      var rewardList = kit.rewardList(rowRewardSource(row));
      var rewardCtx = commitCtx(ctx, function () {
        syncRowRewards(row, rewardList, false);
      });

      // Top recharge banner: xshd_93.png + ChargeMoney + xshd_94.png at (310, 350) anchor (0, 0.5)
      var banner = document.createElement("div");
      banner.style.display = "inline-flex";
      banner.style.alignItems = "center";
      banner.style.gap = Math.round(5 * SCALE) + "px";
      banner.style.zIndex = "8";
      placeLua(banner, 310, 350, 0, 0.5);
      panel.appendChild(banner);

      scaledSprite(banner, ctx, "xshd_93.png", null, null, 110, 40, 1);

      var chargeNum = makeInlineNumber(kit, stage, {
        size: Math.round(38 * SCALE),
        get: function () { return Number(row.ChargeMoney) || 0; },
        set: function (next) { row.ChargeMoney = typed(row.ChargeMoney, next); }
      }, "er-shop-num-gold");
      chargeNum.title = "Sửa mốc nạp";
      chargeNum.style.position = "static";
      chargeNum.style.left = "";
      chargeNum.style.top = "";
      chargeNum.style.transform = "none";
      banner.appendChild(chargeNum);

      scaledSprite(banner, ctx, "xshd_94.png", null, null, 110, 40, 1);

      // Remaining time label at (540, 310)
      var timeEl = luaText(panel, "", 540, 310, { size: 22, color: "#ffd84a" });
      timeEl.style.zIndex = "7";
      timeEl.appendChild(document.createTextNode("Thời gian còn: "));
      var timeVal = document.createElement("span");
      timeVal.style.color = "#4cff4c";
      timeVal.textContent = "23:59:59";
      timeEl.appendChild(timeVal);

      // Horizontal goods scroll view at (560, 210), Lua size 490x140
      var scrollW = Math.round(490 * SCALE);
      var scrollH = Math.round(156 * SCALE);
      var scroll = document.createElement("div");
      scroll.style.width = scrollW + "px";
      scroll.style.height = scrollH + "px";
      scroll.style.overflowX = "auto";
      scroll.style.overflowY = "hidden";
      scroll.style.scrollbarWidth = "none";
      scroll.style.zIndex = "8";
      placeLua(scroll, 560, 208, 0.5, 0.5);
      panel.appendChild(scroll);

      var slotW = Math.round(140 * SCALE);
      var cardSize = Math.round(92 * SCALE);
      var inner = document.createElement("div");
      inner.style.position = "relative";
      inner.style.width = Math.max(scrollW, rewardList.items.length * slotW) + "px";
      inner.style.height = scrollH + "px";
      scroll.appendChild(inner);

      rewardList.items.forEach(function (item, idx) {
        var cx = Math.round(slotW * idx + slotW / 2);
        var cy = Math.round(64 * SCALE);
        var card = kit.itemCard(inner, ctx, item, item.Count, cx, cy, cardSize, function () {
          kit.editReward(rewardCtx, item, function () {
            rewardList.remove(idx);
          });
        }, { name: true });
        card.style.fontSize = Math.round(16 * SCALE) + "px";
      });

      // Recharge and Buy buttons at (430, 80) and (680, 80)
      luaButton(panel, ctx, "c_77.png", "Nạp Ngay", 430, 80, 165, 58, 25, 1);
      luaButton(panel, ctx, "c_7.png", "Mua", 680, 80, 150, 58, 25, 1);

      // Diamond cost at (810, 85)
      var diamondPrice = makeDiamondPrice(kit, stage, ctx, row, 22, "er-shop-num-white");
      placeLua(diamondPrice, 810, 85, 0.5, 0.5);
      panel.appendChild(diamondPrice);

      // Bottom recharge hint at (550, 30)
      var hintEl = luaText(panel, "", 550, 30, { size: 20, color: "#ffd84a" });
      hintEl.style.zIndex = "7";
      hintEl.appendChild(document.createTextNode("Hiện đã nạp "));
      var curSpan = document.createElement("span");
      curSpan.style.color = "#4cff4c";
      curSpan.textContent = "0";
      hintEl.appendChild(curSpan);
      hintEl.appendChild(document.createTextNode(", nạp thêm "));
      var needSpan = document.createElement("span");
      needSpan.style.color = "#4cff4c";
      needSpan.textContent = String(Number(row.ChargeMoney) || 0);
      hintEl.appendChild(needSpan);
      hintEl.appendChild(document.createTextNode(" để mua"));
    } else {
      luaText(panel, "Chưa có gói nào. Nhấn \"+ Thêm gói\" bên dưới để tạo.", 560, 220, {
        size: 22, color: "#ffd84a"
      }).style.zIndex = "8";
    }

    // Below-stage package switcher and list controls
    var controls = kit.below(ui.wrapper, "Danh sách gói Giờ vàng giá sốc");
    controls.classList.add("er-shop-below");

    var tabsBar = document.createElement("div");
    tabsBar.className = "er-shop-bar";
    controls.appendChild(tabsBar);

    rows.forEach(function (entry, idx) {
      var label = "Gói #" + (idx + 1) + " (Nạp " + (entry.ChargeMoney || 0) + " / " + (entry.BuyNum || 0) + " KC)";
      makeButton(tabsBar, label, "Chọn " + label, function () {
        state.selectedIndex = idx;
        renderSpike(container, ctx);
      }, idx === state.selectedIndex);
    });

    makeButton(tabsBar, "+ Thêm gói", "Thêm gói mới", function () {
      var sample = rows[rows.length - 1] || rows[0] || {};
      rows.push({
        Id: typed(sample.Id, nextIdOf(rows)),
        ActivityId: typed(sample.ActivityId, Number(sample.ActivityId) || 1),
        ChargeMoney: typed(sample.ChargeMoney, 6),
        BuyNum: typed(sample.BuyNum, 299),
        GetResource: Array.isArray(sample.GetResource) ? [] : ""
      });
      state.selectedIndex = rows.length - 1;
      ctx.changed();
    });

    if (row) {
      var activeBar = document.createElement("div");
      activeBar.className = "er-shop-row";
      controls.appendChild(activeBar);

      var activeTitle = document.createElement("strong");
      activeTitle.textContent = "Đang sửa gói " + (state.selectedIndex + 1);
      activeBar.appendChild(activeTitle);

      makeButton(activeBar, "+ Thêm vật phẩm", "Thêm vật phẩm vào gói đang chọn", function () {
        var list = kit.rewardList(rowRewardSource(row));
        var rCtx = commitCtx(ctx, function () {
          syncRowRewards(row, list, false);
        });
        kit.addReward(rCtx, function (picked) {
          list.add(picked);
        });
      });

      makeButton(activeBar, "✕ Xóa gói", "Xóa gói đang chọn", function () {
        rows.splice(state.selectedIndex, 1);
        state.selectedIndex = Math.max(0, Math.min(state.selectedIndex, rows.length - 1));
        ctx.changed();
      });
    }
  }

  // Scene 2: palace.shop — ShaDianBaoZangLayer ("Kho báu cung điện")
  function renderPalace(container, ctx) {
    var rows = ctx.values["palace.shop"];
    if (!Array.isArray(rows)) rows = ctx.values["palace.shop"] = [];

    var state = palaceStates.get(rows);
    if (!state) {
      state = { scrollTop: 0 };
      palaceStates.set(rows, state);
    }

    var ui = createModalStage(container, ctx, "sdbz_1.png", "Kho báu cung điện", 920, 460);
    var kit = ui.kit;
    var stage = ui.stage;
    var panel = ui.panel;

    scaledSprite(panel, ctx, "c_15.png", 850, 400, 70, 70, 1, 0.5, 0.5).style.zIndex = "12";

    // Subtitle at (mBgSize.width / 2, 360)
    luaText(panel, "Tích lũy nạp đạt mức nhất định có thể mua gói quà siêu giá trị", 0, 360, {
      pctX: 50, size: 20, color: "#6be0ff"
    }).style.zIndex = "7";

    // Countdown at (mBgSize.width / 2, 330)
    var countdownText = formatCountdown(rows[0] && rows[0].EndDate);
    var countEl = luaText(panel, "", 0, 330, { pctX: 50, size: 20, color: "#ffd84a" });
    countEl.style.zIndex = "7";
    countEl.appendChild(document.createTextNode("Đếm ngược: "));
    var countSpan = document.createElement("span");
    countSpan.style.color = "#00ff00";
    countSpan.textContent = countdownText;
    countEl.appendChild(countSpan);

    // Accumulated recharge at (mBgSize.width * 0.75, 330), anchor (1, 0.5)
    var chargeEl = luaText(panel, "", 0, 330, {
      pctX: 75, anchorX: 1, anchorY: 0.5, size: 20, color: "#ffd84a", align: "right"
    });
    chargeEl.style.zIndex = "7";
    chargeEl.appendChild(document.createTextNode("Đã nạp: "));
    var chargeSpan = document.createElement("span");
    chargeSpan.style.color = "#00ff00";
    chargeSpan.textContent = "0";
    chargeEl.appendChild(chargeSpan);

    // Vertical ListView at (280, 15), Lua size 560x300, cell size 560x120
    var listW = Math.round(560 * SCALE);
    var listH = Math.round(300 * SCALE);
    var cellH = Math.round(120 * SCALE);

    var listView = document.createElement("div");
    listView.style.width = listW + "px";
    listView.style.height = listH + "px";
    listView.style.overflowX = "hidden";
    listView.style.overflowY = "auto";
    listView.style.scrollbarWidth = "none";
    listView.style.zIndex = "8";
    placeLua(listView, 280, 15, 0, 0);
    panel.appendChild(listView);

    rows.forEach(function (row) {
      var cell = document.createElement("div");
      cell.style.position = "relative";
      cell.style.width = listW + "px";
      cell.style.height = cellH + "px";
      listView.appendChild(cell);

      var rewardList = kit.rewardList(rowRewardSource(row));
      var rewardCtx = commitCtx(ctx, function () {
        syncRowRewards(row, rewardList, true);
      });

      // Horizontal reward list: width 560 * 0.7 = 392, height 120
      var itemListW = Math.round(560 * 0.7 * SCALE);
      var itemScroll = document.createElement("div");
      itemScroll.style.position = "absolute";
      itemScroll.style.left = "0";
      itemScroll.style.bottom = "0";
      itemScroll.style.width = itemListW + "px";
      itemScroll.style.height = cellH + "px";
      itemScroll.style.overflowX = "auto";
      itemScroll.style.overflowY = "hidden";
      itemScroll.style.scrollbarWidth = "none";
      cell.appendChild(itemScroll);

      var itemSlotW = Math.round(100 * SCALE);
      var cardSize = Math.round(80 * SCALE);
      var itemInner = document.createElement("div");
      itemInner.style.position = "relative";
      itemInner.style.width = Math.max(itemListW, rewardList.items.length * itemSlotW) + "px";
      itemInner.style.height = cellH + "px";
      itemScroll.appendChild(itemInner);

      rewardList.items.forEach(function (item, idx) {
        var cx = Math.round(idx * itemSlotW + 56 * SCALE);
        var cy = Math.round(48 * SCALE);
        var card = kit.itemCard(itemInner, ctx, item, item.Count, cx, cy, cardSize, function () {
          kit.editReward(rewardCtx, item, function () {
            rewardList.remove(idx);
          });
        }, { name: true });
        card.style.fontSize = Math.round(14 * SCALE) + "px";
      });

      // "Nạp" label at (392 + 10, 120 * 0.7 = 84) anchor (0, 0.5)
      luaText(cell, "Nạp", 402, 84, {
        size: 20, color: "#ffffff", anchorX: 0, anchorY: 0.5, align: "left"
      });

      // Inline ChargeMoney at (402, 120 * 0.4 = 48) anchor (0, 0.5)
      var chargeLabel = makeInlineNumber(kit, stage, {
        size: Math.round(20 * SCALE),
        get: function () {
          return Number(row.ChargeMoney != null ? row.ChargeMoney : row.NeedCharge) || 0;
        },
        set: function (next) {
          row.ChargeMoney = typed(row.ChargeMoney, next);
          if (has(row, "NeedCharge")) {
            row.NeedCharge = typed(row.NeedCharge, next);
          }
        }
      }, "er-shop-num-green");
      chargeLabel.title = "Sửa mốc nạp";
      placeLua(chargeLabel, 402, 48, 0, 0.5);
      cell.appendChild(chargeLabel);

      // Action button at (560 * 0.9 = 504, 60)
      var receiveState = Number(row.IsReceive) || 0;
      if (receiveState === 1) {
        luaButton(cell, ctx, "c_76.png", "Mua", 504, 52, 145, 58, 26, 0.7);
      } else if (receiveState === 2) {
        luaButton(cell, ctx, "c_76.png", "Đã mua", 504, 52, 145, 58, 24, 0.7);
      } else {
        luaButton(cell, ctx, "c_78.png", "Nạp", 504, 52, 138, 56, 24, 0.8);
      }

      // Diamond cost above the button at (504, 96)
      var priceNode = makeDiamondPrice(kit, stage, ctx, row, 18, "er-shop-num-green");
      if (receiveState === 2) priceNode.style.opacity = "0.75";
      placeLua(priceNode, 504, 96, 0.5, 0.5);
      cell.appendChild(priceNode);
    });

    listView.scrollTop = state.scrollTop;
    listView.onscroll = function () { state.scrollTop = listView.scrollTop; };

    // Below-stage list controls
    var controls = kit.below(ui.wrapper, "Quản lý gói Kho báu cung điện");
    controls.classList.add("er-shop-below");

    var topBar = document.createElement("div");
    topBar.className = "er-shop-bar";
    controls.appendChild(topBar);

    makeButton(topBar, "+ Thêm gói", "Thêm gói Kho báu cung điện", function () {
      var sample = rows[rows.length - 1] || rows[0] || {};
      var defaultEnd = Math.floor(Date.now() / 1000) + 7 * 86400;
      rows.push({
        ActivityId: typed(sample.ActivityId, Number(sample.ActivityId) || 1),
        Id: typed(sample.Id, nextIdOf(rows)),
        NeedCharge: typed(sample.NeedCharge, 6),
        ChargeMoney: typed(sample.ChargeMoney, 6),
        BuyNum: typed(sample.BuyNum, 150),
        EndDate: typed(sample.EndDate, Number(sample.EndDate) || defaultEnd),
        IsReceive: typed(sample.IsReceive, 0),
        Reward: Array.isArray(sample.Reward) ? [] : "",
        GetResource: Array.isArray(sample.GetResource) ? [] : ""
      });
      state.scrollTop = rows.length * cellH;
      ctx.changed();
    });

    rows.forEach(function (row, idx) {
      var rowBar = document.createElement("div");
      rowBar.className = "er-shop-row";
      controls.appendChild(rowBar);

      var heading = document.createElement("strong");
      heading.textContent = "Gói " + (idx + 1);
      rowBar.appendChild(heading);

      var statusWrap = document.createElement("label");
      statusWrap.className = "er-shop-field";
      statusWrap.textContent = "Trạng thái: ";
      var select = document.createElement("select");
      select.className = "er-shop-select";
      [
        [0, "Chưa nạp"],
        [1, "Có thể mua"],
        [2, "Đã mua"]
      ].forEach(function (opt) {
        var o = document.createElement("option");
        o.value = String(opt[0]);
        o.textContent = opt[1];
        if ((Number(row.IsReceive) || 0) === opt[0]) o.selected = true;
        select.appendChild(o);
      });
      select.onchange = function () {
        row.IsReceive = typed(row.IsReceive, parseInt(select.value, 10) || 0);
        ctx.changed();
      };
      statusWrap.appendChild(select);
      rowBar.appendChild(statusWrap);

      makeButton(rowBar, "+ Vật phẩm", "Thêm vật phẩm vào gói thứ " + (idx + 1), function () {
        var list = kit.rewardList(rowRewardSource(row));
        var rCtx = commitCtx(ctx, function () {
          syncRowRewards(row, list, true);
        });
        kit.addReward(rCtx, function (picked) {
          list.add(picked);
        });
      });

      makeButton(rowBar, "✕ Xóa", "Xóa gói thứ " + (idx + 1), function () {
        rows.splice(idx, 1);
        ctx.changed();
      });
    });
  }

  window.ErScenes.push(
    {
      id: "spike.shop",
      keys: ["spike.shop"],
      title: "Giờ vàng giá sốc",
      render: renderSpike
    },
    {
      id: "palace.shop",
      keys: ["palace.shop"],
      title: "Kho báu cung điện",
      render: renderPalace
    }
  );
})();
