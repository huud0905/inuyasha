(function () {
  "use strict";

  var WIDTH = 1919;
  var HEIGHT = 1009;
  var stages = new WeakMap();
  var stageContexts = new WeakMap();
  var frames = ["c_1.png", "c_2.png", "c_3.png", "c_4.png", "c_5.png", "c_6.png", "c_175.png", "c_251.png"];
  var qualityColors = ["#ffffff", "#74e34a", "#54c7ff", "#ca8cff", "#ffac48", "#ff6159", "#ff76c8", "#ffe46b"];
  var events = [
    ["total", "Tích Nạp", "xshd_39.png", 190],
    ["single", "Nạp Đơn", "xshd_39.png", 319],
    ["wheel", "Vòng Quay Bảo Khố", "xshd_43.png", 516],
    ["tree", "Cây Tiền", "xshd_41.png", 713],
    ["egg", "Đập Trứng Vàng", "xshd_38.png", 910]
  ];
  var mirrors = ["HeroModelId", "EquipModelId", "TreasureModelId", "GoodsModelId"];

  function element(parent, tag, className, value) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (value != null) el.textContent = value;
    if (parent) parent.appendChild(el);
    return el;
  }

  function uiAsset(ctx, file) {
    return ctx.asset("/public/res/ui/" + file);
  }

  function image(parent, src, className) {
    var el = element(parent, "img", className);
    el.src = src;
    el.alt = "";
    return el;
  }

  function center(el, x, y, w, h) {
    Object.assign(el.style, {
      position: "absolute",
      left: x + "px",
      top: y + "px",
      transform: "translate(-50%, -50%)"
    });
    if (w != null) el.style.width = w + "px";
    if (h != null) el.style.height = h + "px";
    return el;
  }

  function installStyles(ctx) {
    if (document.getElementById("er-kit-style")) return;
    var style = element(document.head, "style");
    style.id = "er-kit-style";
    style.textContent = `
      @font-face {
        font-family: 'InuPangwa';
        src: url('${ctx.asset("/public/res/UTMCAFETA.ttf")}') format('truetype');
        font-display: swap;
      }
      .er-kit-wrapper { width: 100%; user-select: none; }
      .er-kit-outer { position: relative; width: 100%; overflow: hidden; background: #000; }
      .er-kit-stage {
        position: absolute; left: 0; top: 0; width: 1919px; height: 1009px;
        transform-origin: top left; overflow: hidden; font-family: 'InuPangwa', sans-serif; color: #fff;
      }
      .er-kit-outline {
        text-shadow: -2px -2px 0 #160a03, 2px -2px 0 #160a03, -2px 2px 0 #160a03,
          2px 2px 0 #160a03, 0 -2px 0 #160a03, 0 2px 0 #160a03,
          -2px 0 0 #160a03, 2px 0 0 #160a03, 0 3px 4px rgba(0,0,0,.75);
      }
      .er-kit-img { object-fit: contain; pointer-events: none; }
      .er-kit-text { white-space: nowrap; pointer-events: none; }
      .er-kit-topbar {
        background: linear-gradient(90deg, rgba(0,0,0,.35) 0%, rgba(0,0,0,.62) 10%, rgba(0,0,0,.62) 92%, rgba(0,0,0,.45) 100%);
        z-index: 10; pointer-events: none;
      }
      .er-kit-currency {
        display: flex; align-items: center; gap: 8px; font-size: 32px;
        color: #fff6d2; white-space: nowrap; z-index: 11; pointer-events: none;
      }
      .er-kit-currency img { width: 48px; height: 48px; object-fit: contain; }
      .er-kit-event {
        display: flex; align-items: center; box-sizing: border-box; padding: 0 22px 0 24px;
        gap: 14px; z-index: 4; pointer-events: none;
      }
      .er-kit-event-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; z-index: 0; }
      .er-kit-event.selected .er-kit-event-bg { filter: sepia(.45) saturate(2.1) hue-rotate(-8deg) brightness(1.12); }
      .er-kit-event-icon { position: relative; z-index: 1; width: 86px; height: 86px; object-fit: contain; flex: 0 0 auto; }
      .er-kit-event-label { position: relative; z-index: 1; font-size: 34px; line-height: 1.15; color: #fff; flex: 1 1 auto; }
      .er-kit-event.selected .er-kit-event-label { color: #fff2a8; }
      .er-kit-item {
        position: relative; display: inline-flex; align-items: center; justify-content: center;
        box-sizing: border-box; cursor: pointer; flex: 0 0 auto; border-radius: 6px;
      }
      .er-kit-item:hover { outline: 3px solid #ffe46b; outline-offset: 2px; box-shadow: 0 0 14px rgba(255,228,107,.75); z-index: 20; }
      .er-kit-item-frame { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; z-index: 1; }
      .er-kit-item-icon { position: relative; width: 90%; height: 90%; object-fit: contain; pointer-events: none; z-index: 2; }
      .er-kit-item-count {
        position: absolute; left: 4%; right: 4%; bottom: 4%; background: rgba(0,0,0,.72);
        color: #fff; font-family: 'InuPangwa', sans-serif; line-height: 1.15; text-align: center;
        padding: 1px 3px; border-radius: 2px; pointer-events: none; z-index: 3;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .er-kit-item-name {
        position: absolute; top: 100%; left: 50%; transform: translateX(-50%);
        white-space: nowrap; pointer-events: none;
      }
      .er-kit-number { white-space: nowrap; cursor: pointer; z-index: 9; padding: 0 4px; border-radius: 4px; }
      .er-kit-number:hover { outline: 2px solid rgba(255,228,107,.85); background: rgba(0,0,0,.35); }
      .er-kit-number-value { color: #ff3b30; }
      .er-kit-number-input {
        width: 90px; box-sizing: border-box; font-family: 'InuPangwa', sans-serif;
        color: #ff5c52; background: rgba(12,10,8,.92); border: 2px solid #ffe46b;
        border-radius: 4px; text-align: center; outline: none; padding: 0 4px; appearance: textfield;
      }
      .er-kit-scroll { scrollbar-width: thin; scrollbar-color: rgba(255,214,102,.75) rgba(0,0,0,.35); }
      .er-kit-scroll::-webkit-scrollbar { width: 10px; height: 10px; }
      .er-kit-scroll::-webkit-scrollbar-track { background: rgba(0,0,0,.35); border-radius: 6px; }
      .er-kit-scroll::-webkit-scrollbar-thumb { background: rgba(255,214,102,.75); border-radius: 6px; }
      .er-kit-scroll::-webkit-scrollbar-thumb:hover { background: #ffd666; }
      .er-kit-scroll-x { scroll-behavior: smooth; }
      .er-kit-number-input::-webkit-inner-spin-button,
      .er-kit-number-input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
      .er-kit-stage .er-kit-stage-button {
        display: grid; place-items: center; padding: 0; border: 0;
        background: transparent; color: inherit; font: inherit; cursor: pointer;
      }
      .er-kit-stage .er-kit-stage-button img { width: 100%; height: 100%; }
      .er-kit-below {
        margin-top: 8px; padding: 10px 12px; background: var(--bg-card);
        border: 1px solid var(--border); border-radius: var(--radius); color: var(--text);
      }
      .er-kit-below-title { margin: 0 0 8px; font-size: 13px; font-weight: 700; color: var(--gold); }
      .er-kit-charge-controls,.er-kit-charge-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .er-kit-charge-row {
        padding: 3px 6px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--bg-chip); font-size: 13px;
      }
      .er-kit-charge-controls button {
        padding: 3px 8px; border: 1px solid var(--border-chip); border-radius: 8px;
        background: var(--bg-modal); color: var(--text); cursor: pointer;
      }
      .er-kit-charge-controls button:hover { border-color: var(--gold); }
      .er-kit-charge-controls .er-kit-charge-remove {
        background: var(--danger-btn-bg); color: var(--danger-btn-text); border-color: var(--danger-btn-border);
      }
      .er-kit-weight-grid {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 8px;
      }
      .er-kit-weight-card {
        display: grid; grid-template-columns: 44px minmax(0, 1fr); align-items: center;
        gap: 6px 8px; padding: 8px; border: 1px solid var(--border); border-radius: 8px;
        background: var(--bg-chip); color: var(--text); font-size: 13px;
      }
      .er-kit-weight-name { font-weight: 600; overflow-wrap: anywhere; }
      .er-kit-weight-count,.er-kit-weight-fixed { color: var(--muted); font-size: 12px; }
      .er-kit-weight-card .er-kit-item-count { display: none; }
      .er-kit-weight-card .er-kit-item:hover,
      .er-kit-weight-card .er-kit-item:focus-visible {
        outline: 2px solid var(--gold); outline-offset: 2px; box-shadow: none;
      }
      .er-kit-weight-controls {
        grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 6px 8px;
        justify-content: space-between; align-items: center;
      }
      .er-kit-weight-controls label { display: flex; align-items: center; gap: 6px; }
      .er-kit-weight-card input.er-kit-weight-input {
        width: 72px; max-width: 100%; padding: 4px 6px; border-radius: 6px;
        border: 1px solid var(--border-chip); background: var(--bg-input); color: var(--text);
      }
      .er-kit-weight-card input.er-kit-weight-input:focus {
        border-color: var(--gold); background: var(--bg-input-focus);
      }
      .er-kit-weight-pct { color: var(--green-text); font-weight: 700; }
      .er-kit-weight-track {
        grid-column: 1 / -1; height: 4px; border-radius: 99px;
        overflow: hidden; background: var(--slider-track);
      }
      .er-kit-weight-fill { height: 100%; background: var(--green); }
    `;
  }

  function img(parent, ctx, file, x, y, w, h) {
    return center(image(parent, uiAsset(ctx, file), "er-kit-img"), x, y, w, h);
  }

  function text(parent, str, x, y, options) {
    options = options || {};
    var el = center(element(parent, "div", "er-kit-text er-kit-outline", str), x, y);
    el.style.fontSize = (options.size || 32) + "px";
    el.style.color = options.color || "#fff";
    el.style.textAlign = options.align || "center";
    return el;
  }

  function box(parent, x, y, w, h, style) {
    var el = center(element(parent, "div"), x, y, w, h);
    if (style) Object.assign(el.style, style);
    return el;
  }

  function scrollable(el, axis) {
    if (!el || el.dataset.erScrollable === "1") return el;
    el.dataset.erScrollable = "1";
    el.classList.add("er-kit-scroll");
    if (axis === "x") {
      el.classList.add("er-kit-scroll-x");
      el.addEventListener("wheel", function (e) {
        if (e.ctrlKey) return;
        var dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (!dx) return;
        var before = el.scrollLeft;
        el.scrollLeft += dx;
        if (el.scrollLeft !== before) e.preventDefault();
      }, { passive: false });
    }
    return el;
  }

  function stage(container, ctx, options) {
    installStyles(ctx);
    var previous = stages.get(container);
    if (previous) previous();

    container.textContent = "";
    var wrapper = element(container, "div", "er-kit-wrapper");
    var outer = element(wrapper, "div", "er-kit-outer");
    var el = element(outer, "div", "er-kit-stage");
    stageContexts.set(el, ctx);

    img(el, ctx, options.background, WIDTH / 2, HEIGHT / 2, WIDTH, HEIGHT).style.objectFit = "cover";
    box(el, 1139.5, 55, 1559, 94).className = "er-kit-topbar";
    text(el, "Sự Kiện Chung - " + options.title, 864, 59, {
      size: 40, color: "#ffd84a"
    }).style.zIndex = "11";

    [[1250, "999M", 1111], [1520, "26.3B", 1112]].forEach(function (currency) {
      var label = box(el, currency[0], 58);
      label.className = "er-kit-currency er-kit-outline";
      var visual = ctx.visual && ctx.visual({ ResourceTypeSub: currency[2], ModelId: 0 });
      if (visual && visual.iconUrl) image(label, visual.iconUrl);
      element(label, "span", "", currency[1]);
    });

    var close = center(element(el, "button", "er-kit-stage-button"), 1834, 78, 110, 110);
    close.type = "button";
    close.style.zIndex = "12";
    close.setAttribute("aria-label", "Đóng và về tổng quan");
    image(close, uiAsset(ctx, "c_15.png"), "er-kit-img");
    close.onclick = ctx.close;
    events.forEach(function (entry) {
      var id = entry[0];
      var label = entry[1];
      if (id === "total" && options.selected === "use") {
        id = "use";
        label = "Tích Tiêu";
      }
      var card = box(el, 261, entry[3], 450, 158);
      card.className = "er-kit-event" + (id === options.selected ? " selected" : "");
      image(card, uiAsset(ctx, "xshd_2.png"), "er-kit-event-bg");
      image(card, uiAsset(ctx, entry[2]), "er-kit-event-icon");
      element(card, "div", "er-kit-event-label er-kit-outline", "Sự Kiện Chung - " + label);
    });

    if (options.rightButton) {
      Object.assign(img(el, ctx, "zh_4.png", 1508, 285).style, {
        transform: "translate(-50%, -50%) scale(1.4)",
        zIndex: "7"
      });
    }

    var lastWidth = -1;
    var pending = null;
    var observer;
    function scale() {
      var width = outer.clientWidth || container.clientWidth;
      if (!width || width === lastWidth) return;
      lastWidth = width;
      el.style.transform = "scale(" + width / WIDTH + ")";
      outer.style.height = HEIGHT * width / WIDTH + "px";
    }
    scale();

    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(function () {
        if (pending != null) return;
        pending = requestAnimationFrame(function () {
          pending = null;
          scale();
        });
      });
      observer.observe(outer);
    }

    stages.set(container, function () {
      if (observer) observer.disconnect();
      if (pending != null) cancelAnimationFrame(pending);
    });
    return { el: el, wrapper: wrapper };
  }

  function qualityIndex(quality) {
    var thresholds = [2, 4, 8, 13, 20, 30, 40];
    return thresholds.filter(function (threshold) { return quality >= threshold; }).length;
  }

  function formatCount(count) {
    var n = Number(count);
    if (!isFinite(n) || n <= 0) return "";
    if (n < 10000) return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    var unit = n >= 1e9 ? [1e9, "B"] : n >= 1e6 ? [1e6, "M"] : [1e3, "K"];
    var value = n / unit[0];
    return (value >= 100 ? Math.round(value) : Number(value.toFixed(1))) + unit[1];
  }

  function itemCard(parent, ctx, reward, count, x, y, size, onClick, options) {
    options = options || {};
    var visual = (reward && ctx.visual && ctx.visual(reward)) || {};
    var name = reward && ctx.name && ctx.name(reward);
    var quality = qualityIndex(visual.quality);
    if (reward) {
      if (Number(reward.ResourceTypeSub) === 1111) quality = 4;
      else if (Number(reward.ResourceTypeSub) === 1112) quality = 3;
    }
    var tag = options.inline ? "span" : "div";
    var card = element(parent, tag, "er-kit-item");
    if (x != null && y != null) {
      center(card, x, y);
      card.style.zIndex = "8";
    }
    card.style.width = size + "px";
    card.style.height = size + "px";
    if (options.inline) card.style.color = qualityColors[quality];

    var title = [name, options.tooltip].filter(Boolean).join(" — ");
    if (title) card.title = title;
    image(card, uiAsset(ctx, frames[quality]), "er-kit-item-frame");
    if (visual.iconUrl) image(card, visual.iconUrl, "er-kit-item-icon").alt = name || "";

    var countText = formatCount(count);
    if (countText) {
      element(card, tag, "er-kit-item-count", countText).style.fontSize =
        Math.max(12, Math.round(size * 0.21)) + "px";
    }
    if (options.name && name) {
      element(card, tag, "er-kit-item-name er-kit-outline", name).style.color = qualityColors[quality];
    }
    if (onClick) {
      card.onclick = function (event) {
        event.stopPropagation();
        onClick();
      };
    }
    return card;
  }

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function typed(previous, value) {
    return typeof previous === "string" ? String(value) : value;
  }

  function mirrorKey(type) {
    type = Number(type);
    if (type === 1201) return "HeroModelId";
    if (type >= 1301 && type <= 1304) return "EquipModelId";
    if (type >= 1401 && type <= 1402) return "TreasureModelId";
    if (type >= 1500) return "GoodsModelId";
    return null;
  }

  function normalized(row) {
    return {
      ResourceTypeSub: Number(row.ResourceTypeSub),
      ModelId: Number(row.ModelId),
      Count: Number(row.Count == null ? row.Num : row.Count)
    };
  }

  function writeReward(row, item) {
    var nextMirror = mirrorKey(item.ResourceTypeSub);
    var previousMirror = mirrorKey(row.ResourceTypeSub);
    var sample = nextMirror && row[nextMirror];
    var usesNum = has(row, "Num");
    var usesMirror = usesNum || mirrors.some(function (key) {
      if (!has(row, key)) return false;
      if (sample == null) sample = row[key];
      return false;
    });
    // Keep the original scalar types and count keys.
    row.ResourceTypeSub = typed(row.ResourceTypeSub, item.ResourceTypeSub);
    row.ModelId = typed(row.ModelId, item.ModelId);
    if (has(row, "Count") || !usesNum) row.Count = typed(row.Count, item.Count);
    if (usesNum) row.Num = typed(row.Num, item.Count);

    var hadMirror = mirrors.some(function (key) { return has(row, key); });
    mirrors.forEach(function (key) {
      if (key !== nextMirror) delete row[key];
    });
    if (nextMirror && (usesMirror || hadMirror)) {
      if (sample == null && previousMirror === nextMirror) sample = row.ModelId;
      row[nextMirror] = typed(sample == null ? row.ModelId : sample, item.ModelId);
    }
    return row;
  }

  function editReward(ctx, rewardObj, remove) {
    var item = normalized(rewardObj);
    ctx.openItem({
      reward: { ResourceTypeSub: item.ResourceTypeSub, ModelId: item.ModelId },
      count: item.Count || 1,
      apply: function (reward, count) {
        writeReward(rewardObj, {
          ResourceTypeSub: reward.ResourceTypeSub,
          ModelId: reward.ModelId,
          Count: count
        });
        ctx.changed();
      },
      remove: remove ? function () {
        remove();
        ctx.changed();
      } : null
    });
  }

  function addReward(ctx, cb) {
    ctx.pickItem(function (picked) {
      cb({
        ResourceTypeSub: picked.ResourceTypeSub,
        ModelId: picked.ModelId,
        Count: picked.Count || 1
      });
      ctx.changed();
    });
  }

  function rewardList(value) {
    var isText = typeof value === "string";
    var rows = Array.isArray(value) ? value : [];
    var originals = new WeakMap();
    var sample = rows[0] || {};
    var items = isText ? value.split("||").filter(function (part) {
      return part.trim() !== "";
    }).map(function (part) {
      var fields = part.split(",");
      return normalized({ ResourceTypeSub: fields[0], ModelId: fields[1], Count: fields[2] });
    }) : rows.map(function (row) {
      var item = normalized(row);
      originals.set(item, row);
      return item;
    });

    function newRow(item) {
      var row = {
        ResourceTypeSub: typed(sample.ResourceTypeSub, item.ResourceTypeSub),
        ModelId: typed(sample.ModelId, item.ModelId)
      };
      if (has(sample, "Count")) row.Count = typed(sample.Count, item.Count);
      if (has(sample, "Num")) row.Num = typed(sample.Num, item.Count);
      var mirror = mirrorKey(item.ResourceTypeSub);
      if (mirror && mirrors.some(function (key) { return has(sample, key); })) {
        row[mirror] = typed(sample[mirror] == null ? sample.ModelId : sample[mirror], item.ModelId);
      }
      return row;
    }

    return {
      items: items,
      add: function (reward) {
        var item = normalized(reward);
        items.push(item);
        return item;
      },
      remove: function (index) {
        if (index >= 0 && index < items.length) items.splice(index, 1);
      },
      commit: function () {
        if (isText) {
          return items.map(function (item) {
            return [item.ResourceTypeSub, item.ModelId, item.Count].join(",");
          }).join("||");
        }
        var next = items.map(function (item) {
          var row = originals.get(item) || newRow(item);
          originals.set(item, row);
          return writeReward(row, item);
        });
        rows.length = 0;
        next.forEach(function (row) { rows.push(row); });
        return rows;
      }
    };
  }

  function numberLabel(parent, x, y, options) {
    var ctx = stageContexts.get(parent);
    var label = center(element(parent, "div", "er-kit-number er-kit-outline"), x, y);
    var prefix = options.prefix || "";
    var suffix = options.suffix || "";
    var size = options.size || 28;
    label.style.fontSize = size + "px";

    function draw(tag, className, value) {
      label.textContent = prefix;
      var middle = element(label, tag, className, value);
      label.appendChild(document.createTextNode(suffix));
      return middle;
    }

    function display() {
      var value = options.get() ?? 0;
      draw("span", "er-kit-number-value", options.format ? options.format(value) : value);
    }

    display();
    label.onclick = function (event) {
      event.stopPropagation();
      if (label.querySelector("input")) return;
      var done = false;
      var input = draw("input", "er-kit-number-input");
      input.type = "number";
      input.value = options.get() ?? 0;
      input.style.fontSize = (size - 2) + "px";
      input.onclick = function (e) { e.stopPropagation(); };

      function commit() {
        if (done) return;
        done = true;
        options.set(Math.max(0, parseInt(input.value, 10) || 0));
        display();
        ctx.changed();
      }

      input.onblur = commit;
      input.onkeydown = function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          done = true;
          display();
        }
      };
      input.focus();
      input.select();
    };
    return label;
  }

  function below(wrapper, title) {
    var section = element(wrapper, "div", "er-kit-below");
    if (title) element(section, "h3", "er-kit-below-title", title);
    stageContexts.set(section, stageContexts.get(wrapper.querySelector(".er-kit-stage")));
    return section;
  }

  function weightGrid(section, items, ctx = stageContexts.get(section)) {
    installStyles(ctx);
    var grid = element(section, "div", "er-kit-weight-grid");
    var total = items.reduce(function (sum, item) {
      return sum + Math.max(0, Number(item.weight) || 0);
    }, 0);
    items.forEach(function (item) {
      var card = element(grid, "div", "er-kit-weight-card");
      var name = item.name || (item.reward && ctx.name && ctx.name(item.reward)) || "Vật phẩm";
      var icon = itemCard(card, ctx, item.reward, item.count, null, null, 44, item.edit);
      if (item.edit) {
        icon.tabIndex = 0;
        icon.setAttribute("role", "button");
        icon.setAttribute("aria-label", "Sửa " + name);
        icon.onkeydown = function (event) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            icon.click();
          }
        };
      }
      var info = element(card, "div");
      element(info, "div", "er-kit-weight-name", name);
      element(info, "div", "er-kit-weight-count", "Số lượng " + (item.count == null ? "—" : item.count));

      var controls = element(card, "div", "er-kit-weight-controls");
      if (item.setWeight) {
        var label = element(controls, "label", "", "Trọng số");
        var input = element(label, "input", "er-kit-weight-input");
        input.type = "number";
        input.required = true;
        input.min = String(item.min);
        input.step = item.step || "1";
        input.value = item.weight;
        input.setAttribute("aria-label", "Trọng số " + name);
        input.onchange = function () {
          if (!input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
            input.value = item.weight;
            return;
          }
          if (input.valueAsNumber === Number(item.weight)) return;
          item.setWeight(input.valueAsNumber);
          ctx.changed();
        };
      } else {
        element(controls, "span", "er-kit-weight-fixed", "Trọng số " + item.weight + " (cố định)");
      }

      var percent = total > 0 ? Math.max(0, Number(item.weight) || 0) / total * 100 : 0;
      element(controls, "span", "er-kit-weight-pct", percent.toFixed(2) + "%");
      var track = element(card, "div", "er-kit-weight-track");
      track.setAttribute("aria-hidden", "true");
      element(track, "div", "er-kit-weight-fill").style.width = percent + "%";
    });
  }

  window.ErKit = {
    installStyles: installStyles,
    stage: stage,
    img: img,
    text: text,
    box: box,
    scrollable: scrollable,
    itemCard: itemCard,
    editReward: editReward,
    addReward: addReward,
    rewardList: rewardList,
    numberLabel: numberLabel,
    below: below,
    weightGrid: weightGrid
  };
})();
