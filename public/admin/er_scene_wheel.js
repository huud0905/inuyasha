// Plugin Scene: Vòng Quay Bảo Khố (1919x1009)
(function () {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  var activeTab = "normal";

  // Thứ tự 16 ô theo chiều kim đồng hồ khớp SlotMachine.lua (width=6, height=4, reverse=false, total=16)
  var ringCoords = [
    [619, 518], [763, 518], [906, 518], [1049, 518], [1192, 518], [1336, 518],
    [1336, 652], [1336, 786],
    [1336, 918], [1192, 918], [1049, 918], [906, 918], [763, 918], [619, 918],
    [619, 786], [619, 652]
  ];

  var tabConfigs = {
    normal: { key: "wheel.normal", title: "Kho Thường", cost: 1, points: 1, x: 646 },
    senior: { key: "wheel.senior", title: "Kho Báu", cost: 5, points: 5, x: 900 }
  };

  function element(parent, tag, className, value) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (value != null) el.textContent = value;
    if (parent) parent.appendChild(el);
    return el;
  }

  function installStyles() {
    if (document.getElementById("er-scene-wheel-style")) return;
    var style = element(document.head, "style");
    style.id = "er-scene-wheel-style";
    style.textContent = `
      .er-wheel-progress {
        position: absolute; left: 590px; top: 268px; transform: translateY(-50%);
        display: flex; align-items: center; gap: 4px; font-size: 28px; color: #ffd84a;
        white-space: nowrap; z-index: 6; pointer-events: none;
      }
      .er-wheel-progress img { width: 34px; height: 34px; object-fit: contain; }
      .er-wheel-green { color: #58f058; }
      .er-wheel-tab {
        position: absolute; transform: translate(-50%, -50%); width: 232px; height: 96px;
        display: flex; align-items: center; justify-content: center; cursor: pointer;
        border: none; background: transparent; padding: 0; z-index: 5;
        font-family: 'InuPangwa', sans-serif;
      }
      .er-wheel-tab img {
        position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none;
      }
      .er-wheel-tab span {
        position: relative; z-index: 1; font-size: 32px; color: #e8dfc8; pointer-events: none;
      }
      .er-wheel-tab.active span { color: #fff2a8; }
      .er-wheel-tab:hover { filter: brightness(1.1); }
      .er-wheel-ticket {
        position: absolute; left: 1165px; top: 375px; transform: translate(-50%, -50%);
        display: flex; align-items: center; gap: 8px; font-size: 34px; color: #fff;
        white-space: nowrap; z-index: 6; pointer-events: none;
      }
      .er-wheel-ticket img { width: 48px; height: 48px; object-fit: contain; }
      .er-wheel-cost {
        position: absolute; left: 960px; top: 782px; transform: translate(-50%, -50%);
        display: flex; align-items: center; gap: 4px; font-size: 28px; color: #24170c;
        white-space: nowrap; z-index: 6; pointer-events: none;
      }
      .er-wheel-cost img { width: 34px; height: 34px; object-fit: contain; }
      .er-wheel-points {
        position: absolute; left: 960px; top: 822px; transform: translate(-50%, -50%);
        font-size: 28px; color: #24170c; white-space: nowrap; z-index: 6; pointer-events: none;
      }
      .er-wheel-red { color: #8a0604; }
      .er-wheel-rank-row {
        position: absolute; left: 1672.5px; top: 510px; transform: translate(-50%, -50%);
        width: 344px; display: flex; align-items: center; gap: 10px; font-size: 26px;
        z-index: 6; pointer-events: none;
      }
      .er-wheel-rank-num { color: #ffd84a; flex: 0 0 auto; }
      .er-wheel-rank-name { color: #fff; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .er-wheel-rank-score { color: #fff; flex: 0 0 auto; }
      .er-wheel-below-note { margin: 0 0 8px; font-size: 12px; color: #9ea7b6; }
      .er-wheel-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .er-wheel-table th, .er-wheel-table td {
        padding: 6px 8px; border-bottom: 1px solid #252b35; text-align: left; vertical-align: middle;
      }
      .er-wheel-table th { color: #b7c0ce; font-weight: 600; font-size: 12px; }
      .er-wheel-table tr:hover td { background: rgba(255, 255, 255, .03); }
      .er-wheel-cell-item { display: flex; align-items: center; gap: 10px; }
      .er-wheel-item-label { color: #eef2f7; }
      .er-wheel-pct { font-weight: 700; color: #9ee089; }
      .er-wheel-input {
        width: 96px; box-sizing: border-box; background: #101318; border: 1px solid #394354;
        border-radius: 4px; color: #eef2f7; font-size: 12px; text-align: center;
        padding: 4px 6px; appearance: textfield;
      }
      .er-wheel-input:focus { border-color: #ffd84a; outline: none; }
      .er-wheel-input::-webkit-inner-spin-button,
      .er-wheel-input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
      .er-wheel-uniform { color: #9ea7b6; font-size: 12px; }
    `;
  }

  function has(obj, key) {
    return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function parseEntry(entry) {
    if (typeof entry === "string") {
      var first = entry.split("||")[0] || "";
      var parts = first.split(",");
      return {
        ResourceTypeSub: Number(parts[0]) || 1111,
        ModelId: Number(parts[1]) || 0,
        Count: Number(parts[2]) || 1,
        weightKey: null,
        weight: 1
      };
    }
    if (entry && typeof entry === "object") {
      var wKey = has(entry, "weight") ? "weight" : has(entry, "Weight") ? "Weight" : null;
      var wVal = wKey ? Math.max(0, Number(entry[wKey]) || 0) : 1;
      if (typeof entry.OutResource === "string") {
        var parsed = parseEntry(entry.OutResource);
        parsed.weightKey = wKey;
        parsed.weight = wVal;
        return parsed;
      }
      if (has(entry, "type")) {
        return {
          ResourceTypeSub: Number(entry.type) || 1111,
          ModelId: Number(entry.modelId) || 0,
          Count: Number(entry.count) || 1,
          weightKey: wKey,
          weight: wVal
        };
      }
      return {
        ResourceTypeSub: Number(entry.ResourceTypeSub) || 1111,
        ModelId: Number(entry.ModelId) || 0,
        Count: Number(entry.Count != null ? entry.Count : entry.Num) || 1,
        weightKey: wKey,
        weight: wVal
      };
    }
    return { ResourceTypeSub: 1111, ModelId: 0, Count: 1, weightKey: null, weight: 1 };
  }

  function writeEntry(list, index, reward, count) {
    var current = list[index];
    var qty = Math.max(1, Math.trunc(Number(count) || 1));
    var rts = Number(reward.ResourceTypeSub) || 1111;
    var mid = Number(reward.ModelId) || 0;
    if (typeof current === "string" || current == null) {
      list[index] = [rts, mid, qty].join(",");
      return;
    }
    if (typeof current.OutResource === "string") {
      current.OutResource = [rts, mid, qty].join(",");
      return;
    }
    if (has(current, "type")) {
      current.type = rts;
      current.modelId = mid;
      current.count = qty;
      return;
    }
    current.ResourceTypeSub = typeof current.ResourceTypeSub === "string" ? String(rts) : rts;
    current.ModelId = typeof current.ModelId === "string" ? String(mid) : mid;
    if (has(current, "Count") || !has(current, "Num")) {
      current.Count = typeof current.Count === "string" ? String(qty) : qty;
    }
    if (has(current, "Num")) {
      current.Num = typeof current.Num === "string" ? String(qty) : qty;
    }
  }

  function itemLabel(ctx, reward) {
    var name = ctx.name && ctx.name(reward);
    if (name && !/#|\b\d{4,}\b/.test(name)) return name;
    if (reward.ResourceTypeSub === 1111) return "Kim Cương";
    if (reward.ResourceTypeSub === 1112) return "Vàng";
    return "Vật phẩm";
  }

  function editSlot(ctx, list, tableKey, index) {
    var parsed = parseEntry(list[index]);
    var odds = parsed.weightKey ? {
      value: parsed.weight,
      apply: function (value) {
        var next = Math.max(1, Number(value) || 1);
        list[index][parsed.weightKey] = typeof list[index][parsed.weightKey] === "string"
          ? String(next) : next;
      }
    } : null;

    ctx.openItem({
      reward: { ResourceTypeSub: parsed.ResourceTypeSub, ModelId: parsed.ModelId },
      count: parsed.Count,
      odds: odds,
      apply: function (picked, count) {
        writeEntry(list, index, picked, count);
        ctx.values[tableKey] = list;
        ctx.changed();
      },
      remove: null
    });
  }

  function drawHeader(kit, stage, ctx) {
    // Dòng đếm ngược sự kiện
    kit.img(stage, ctx, "jchd_4.png", 562, 196, 28, 28).style.zIndex = "6";
    kit.text(stage, "Còn:", 640, 196, { size: 34, color: "#ffd84a" }).style.zIndex = "6";
    var cdBg = kit.img(stage, ctx, "jchd_5.png", 1040, 196, 380, 52);
    cdBg.style.objectFit = "fill";
    cdBg.style.zIndex = "5";
    kit.text(stage, "28 ngày 05:51:02", 1040, 196, { size: 30, color: "#5ae6e6" }).style.zIndex = "6";

    // Dòng tiến độ nạp nhận vé
    kit.img(stage, ctx, "jchd_4.png", 562, 268, 28, 28).style.zIndex = "6";
    var progress = element(stage, "div", "er-wheel-progress er-kit-outline");
    element(progress, "span", "", "Nạp ");
    element(progress, "span", "er-wheel-green", "20k (6đ)");
    element(progress, "span", "", " nhận ");
    var flag = element(progress, "img");
    flag.src = ctx.asset("/public/res/ui/xshd_36.png");
    flag.alt = "";
    element(progress, "span", "er-wheel-green", "x1");
    element(progress, "span", "", "  Đã nạp ");
    element(progress, "span", "er-wheel-green", "160/6");

    // Nút Nạp Ngay, Xem Quà, Quy tắc
    var btnRecharge = kit.img(stage, ctx, "c_77.png", 1675, 180, 240, 86);
    btnRecharge.style.objectFit = "fill";
    btnRecharge.style.zIndex = "6";
    kit.text(stage, "Nạp Ngay", 1675, 180, { size: 34 }).style.zIndex = "7";

    kit.img(stage, ctx, "c_50050.png", 1590, 300, 140, 112).style.zIndex = "6";
    kit.img(stage, ctx, "zh_4.png", 1760, 300, 96, 96).style.zIndex = "6";
  }

  function drawTabs(stage, container, ctx) {
    ["normal", "senior"].forEach(function (id) {
      var cfg = tabConfigs[id];
      var isSelected = activeTab === id;
      var btn = element(stage, "button", "er-wheel-tab" + (isSelected ? " active" : ""));
      btn.type = "button";
      btn.style.left = cfg.x + "px";
      btn.style.top = "372px";
      btn.title = "Chuyển sang " + cfg.title;

      var bg = element(btn, "img");
      bg.src = ctx.asset("/public/res/ui/" + (isSelected ? "c_9.png" : "c_10.png"));
      bg.alt = "";
      element(btn, "span", "er-kit-outline", cfg.title);

      btn.onclick = function () {
        if (activeTab === id) return;
        activeTab = id;
        render(container, ctx);
      };
    });

    var ticket = element(stage, "div", "er-wheel-ticket er-kit-outline");
    var icon = element(ticket, "img");
    icon.src = ctx.asset("/public/res/ui/xshd_36.png");
    icon.alt = "";
    element(ticket, "span", "", "0");
  }

  function drawMainBoard(kit, stage, ctx, list, cfg) {
    // Khung kem chính (xshd_34.png: x 530..1428, y 420..1010)
    var panel = kit.img(stage, ctx, "xshd_34.png", 979, 715, 898, 590);
    panel.style.objectFit = "fill";
    panel.style.zIndex = "4";

    // 16 ô phần thưởng xếp vòng theo đúng thứ tự SlotMachine.lua
    ringCoords.forEach(function (pos, index) {
      var entry = list[index];
      var parsed = parseEntry(entry);
      var reward = entry != null ? { ResourceTypeSub: parsed.ResourceTypeSub, ModelId: parsed.ModelId } : null;
      kit.itemCard(
        stage,
        ctx,
        reward,
        entry != null ? parsed.Count : 0,
        pos[0],
        pos[1],
        118,
        function () { editSlot(ctx, list, cfg.key, index); },
        { tooltip: "Ô " + (index + 1) + " — Nhấp để sửa" }
      );
    });

    // Khung con trỏ vàng ở ô 1 khớp TimedSlotLayer.lua (c_34.png)
    var cursor = kit.img(stage, ctx, "c_34.png", ringCoords[0][0], ringCoords[0][1], 130, 130);
    cursor.style.objectFit = "fill";
    cursor.style.zIndex = "9";

    // Hai nút xanh giữa vòng quay (c_8.png)
    [[852, "Rút thưởng"], [1096, "Rút 10 Lần"]].forEach(function (pair) {
      var btnBg = kit.img(stage, ctx, "c_8.png", pair[0], 710, 208, 82);
      btnBg.style.objectFit = "fill";
      btnBg.style.zIndex = "6";
      kit.text(stage, pair[1], pair[0], 710, { size: 30 }).style.zIndex = "7";
    });

    // Dòng tiêu hao và điểm nhận
    var costLine = element(stage, "div", "er-wheel-cost");
    element(costLine, "span", "", "Mỗi lần tiêu hao: ");
    var flag = element(costLine, "img");
    flag.src = ctx.asset("/public/res/ui/xshd_36.png");
    flag.alt = "";
    element(costLine, "span", "er-wheel-red", "x" + cfg.cost);

    var ptsLine = element(stage, "div", "er-wheel-points");
    element(ptsLine, "span", "", "Nhận điểm: ");
    element(ptsLine, "span", "er-wheel-red", String(cfg.points));
  }

  function drawRankPanel(kit, stage, ctx) {
    // Khung bảng xếp hạng bên phải (xshd_33.png: x 1445..1900, y 385..1010)
    var panel = kit.img(stage, ctx, "xshd_33.png", 1672.5, 697.5, 455, 625);
    panel.style.objectFit = "fill";
    panel.style.zIndex = "4";

    kit.text(stage, "XH Điểm Rút Thưởng", 1672.5, 434, { size: 32, color: "#ffd84a" }).style.zIndex = "6";

    var row = element(stage, "div", "er-wheel-rank-row er-kit-outline");
    element(row, "span", "er-wheel-rank-num", "1.");
    element(row, "span", "er-wheel-rank-name", "Người Chơi");
    element(row, "span", "er-wheel-rank-score", "0");

    kit.text(stage, "Điểm:0", 1672.5, 966, { size: 30, color: "#ffd84a" }).style.zIndex = "6";
  }

  function drawBelow(kit, wrapper, ctx, list, cfg) {
    var section = kit.below(wrapper, "Danh sách ô thưởng — " + cfg.title);
    var parsedRows = list.map(parseEntry);
    var hasWeights = parsedRows.some(function (row) { return Boolean(row.weightKey); });
    var totalWeight = parsedRows.reduce(function (sum, row) {
      return sum + (hasWeights ? row.weight : 1);
    }, 0);

    element(
      section,
      "p",
      "er-wheel-below-note",
      hasWeights
        ? "Nhấp vật phẩm để đổi quà hoặc chỉnh trọng số từng ô để thay đổi tỉ lệ trúng."
        : "Các ô hiện quay đều nhau (" + (list.length ? (100 / list.length).toFixed(2) : "0.00") + "% mỗi ô). Nhấp vào ô trên vòng quay hoặc trong bảng để đổi vật phẩm và số lượng."
    );

    var table = element(section, "table", "er-wheel-table");
    var thead = element(table, "thead");
    var headRow = element(thead, "tr");
    ["Ô", "Vật phẩm", "Số lượng", "Trọng số", "Tỉ lệ"].forEach(function (label) {
      element(headRow, "th", "", label);
    });

    var tbody = element(table, "tbody");
    list.forEach(function (entry, index) {
      var parsed = parsedRows[index];
      var reward = { ResourceTypeSub: parsed.ResourceTypeSub, ModelId: parsed.ModelId };
      var tr = element(tbody, "tr");

      element(tr, "td", "", "Ô " + (index + 1));

      var itemTd = element(tr, "td");
      var itemWrap = element(itemTd, "div", "er-wheel-cell-item");
      kit.itemCard(itemWrap, ctx, reward, parsed.Count, null, null, 48, function () {
        editSlot(ctx, list, cfg.key, index);
      });
      element(itemWrap, "span", "er-wheel-item-label", itemLabel(ctx, reward));

      var countTd = element(tr, "td");
      var countInput = element(countTd, "input", "er-wheel-input");
      countInput.type = "number";
      countInput.min = "1";
      countInput.title = "Số lượng";
      countInput.value = parsed.Count;
      countInput.onchange = function () {
        var next = Math.max(1, parseInt(countInput.value, 10) || 1);
        writeEntry(list, index, reward, next);
        ctx.values[cfg.key] = list;
        ctx.changed();
      };

      var weightTd = element(tr, "td");
      if (parsed.weightKey) {
        var wInput = element(weightTd, "input", "er-wheel-input");
        wInput.type = "number";
        wInput.min = "1";
        wInput.title = "Trọng số";
        wInput.value = parsed.weight;
        wInput.onchange = function () {
          var nextW = Math.max(1, parseInt(wInput.value, 10) || 1);
          entry[parsed.weightKey] = typeof entry[parsed.weightKey] === "string" ? String(nextW) : nextW;
          ctx.values[cfg.key] = list;
          ctx.changed();
        };
      } else {
        element(weightTd, "span", "er-wheel-uniform", "1 (đều)");
      }

      var pct = totalWeight > 0 ? ((hasWeights ? parsed.weight : 1) / totalWeight * 100).toFixed(2) : "0.00";
      element(tr, "td", "er-wheel-pct", pct + "%");
    });
  }

  function render(container, ctx) {
    var kit = window.ErKit;
    installStyles();

    var cfg = tabConfigs[activeTab] || tabConfigs.normal;
    var list = ctx.values[cfg.key];
    if (!Array.isArray(list)) list = ctx.values[cfg.key] = [];

    var scene = kit.stage(container, ctx, {
      background: "xshd_28.jpg",
      title: "Vòng Quay Bảo Khố",
      selected: "wheel"
    });

    drawHeader(kit, scene.el, ctx);
    drawTabs(scene.el, container, ctx);
    drawMainBoard(kit, scene.el, ctx, list, cfg);
    drawRankPanel(kit, scene.el, ctx);
    drawBelow(kit, scene.wrapper, ctx, list, cfg);
  }

  window.ErScenes.push({
    id: "wheel",
    title: "Vòng Quay Bảo Khố",
    keys: ["wheel.normal", "wheel.senior"],
    render: render
  });
})();
