(function () {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  var STAGE_W = 1919;
  var STAGE_H = 1009;
  var DESIGN_W = 1217;
  var DESIGN_H = 640;
  var SCALE = STAGE_W / DESIGN_W;

  // Hướng đi 28 ô bàn cờ theo DafuWengScene:createCellMap (lưới 10x5, ô 1 ở (0,0))
  var BOARD_DIRS = [
    3, 3, 3, 2, 3, 3, 3, 3, 3, 3, 3, 2, 2, 2,
    1, 1, 4, 1, 1, 1, 1, 2, 1, 1, 1, 4, 4, 4
  ];
  // Ánh xạ 27 ô thưởng (ô 2..28) tới loại ô 1..5 (Xám/Lục/Lam/Tím/Cam)
  var CELL_TIERS = [
    1, 2, 1, 3, 2, 1, 4, 2, 3,
    1, 2, 5, 1, 3, 2, 4, 1, 2,
    3, 1, 4, 2, 1, 3, 4, 2, 5
  ];
  var TIER_COLORS = ["#b8bec9", "#74e34a", "#54c7ff", "#ca8cff", "#ffac48"];
  var TIER_NAMES = ["Xám", "Lục", "Lam", "Tím", "Cam"];
  var DICE_SPRITES = ["dfw_3.png", "dfw_4.png", "dfw_5.png", "dfw_6.png", "dfw_7.png", "dfw_8.png"];

  var states = new WeakMap();

  function luaY(y) {
    return (DESIGN_H - y) * SCALE;
  }

  function sprite(kit, parent, ctx, file, x, y, w, h) {
    var image = kit.img(parent, ctx, file, x, y, w, h);
    image.style.objectFit = "fill";
    return image;
  }

  function getState(values) {
    var state = states.get(values);
    if (!state) {
      state = {
        activeCell: 1,
        diceFace: 0,
        circleScroll: 0,
        previewCircles: 0,
        previewDices: 0,
        previewCharge: 0,
        previewTokens: 10,
        modal: null
      };
      states.set(values, state);
    }
    return state;
  }

  function setTyped(obj, key, num) {
    obj[key] = typeof obj[key] === "string" ? String(num) : num;
  }

  function makeRewardProxy(ctx, row, list) {
    return {
      asset: ctx.asset,
      visual: ctx.visual,
      name: ctx.name,
      openItem: ctx.openItem,
      pickItem: ctx.pickItem,
      changed: function () {
        row.Reward = list.commit();
        ctx.changed();
      }
    };
  }

  function commitRewardList(row, list) {
    row.Reward = list.commit();
  }

  function buildBoardCoords() {
    var col = -1;
    var row = 0;
    var coords = [];
    for (var i = 0; i < BOARD_DIRS.length; i++) {
      var dir = BOARD_DIRS[i];
      if (dir === 3) col += 1;
      else if (dir === 1) col -= 1;
      else if (dir === 2) row += 1;
      else if (dir === 4) row -= 1;
      coords.push({ id: i + 1, col: col, row: row });
    }
    return coords;
  }

  var BOARD_COORDS = buildBoardCoords();

  function circleChestSprite(circleNum) {
    var n = Number(circleNum) || 0;
    if (n < 5) return "c_258.png";
    if (n < 20) return "c_260.png";
    return "c_262.png";
  }

  function findLatticeRow(latticeRows, tierId) {
    for (var i = 0; i < latticeRows.length; i++) {
      var r = latticeRows[i];
      var id = Number(r.ID != null ? r.ID : (r.Id != null ? r.Id : r.LatticeNum));
      if (id === tierId) return { row: r, index: i };
    }
    if (latticeRows.length > 0) {
      var idx = (tierId - 1) % latticeRows.length;
      return { row: latticeRows[idx], index: idx };
    }
    return null;
  }

  function openEditReward(kit, ctx, row, list, itemIndex) {
    var item = list.items[itemIndex];
    if (!item) return;
    var proxy = makeRewardProxy(ctx, row, list);
    kit.editReward(proxy, item, function () {
      list.remove(itemIndex);
      commitRewardList(row, list);
    });
  }

  function openAddReward(kit, ctx, row, list) {
    var proxy = makeRewardProxy(ctx, row, list);
    kit.addReward(proxy, function (picked) {
      list.add(picked);
      commitRewardList(row, list);
    });
  }

  function renderModal(kit, stage, ctx, state, latticeRows, circleRows) {
    if (!state.modal) return;
    var isLattice = state.modal.type === "lattice";
    var rows = isLattice ? latticeRows : circleRows;
    var row = rows[state.modal.index];
    if (!row) {
      state.modal = null;
      return;
    }

    var list = kit.rewardList(row.Reward == null ? "" : row.Reward);
    var backdrop = kit.box(stage, STAGE_W / 2, STAGE_H / 2, STAGE_W, STAGE_H, {
      background: "rgba(0, 0, 0, 0.62)",
      zIndex: "60"
    });
    backdrop.onclick = function () {
      state.modal = null;
      ctx.changed();
    };

    var panel = kit.box(backdrop, STAGE_W / 2, STAGE_H / 2, 1020, 640, {
      zIndex: "61"
    });
    panel.onclick = function (e) { e.stopPropagation(); };

    sprite(kit, panel, ctx, "c_43.png", 510, 320, 1020, 640);

    var tierId = Number(row.ID != null ? row.ID : (row.Id != null ? row.Id : state.modal.index + 1));
    var titleStr = isLattice
      ? ("Xác Suất Nhận - Loại Ô " + tierId)
      : ("Quà Hoàn Thành " + (row.CircleNum ?? 0) + " Vòng");
    kit.text(panel, titleStr, 510, 56, { size: 38, color: "#ffd84a" });

    var sub = kit.text(panel, isLattice ? "Nhấn vật phẩm để sửa hoặc xóa:" : "Hòm quà gồm các vật phẩm sau:", 510, 152, {
      size: 28,
      color: "#2b1b0e"
    });
    sub.style.textShadow = "none";

    var cardsArea = kit.box(panel, 510, 345, 860, 290, {
      display: "flex",
      alignItems: "center",
      justifyContent: list.items.length > 5 ? "flex-start" : "center",
      gap: "28px",
      overflowX: "auto",
      overflowY: "hidden",
      padding: "10px 20px",
      boxSizing: "border-box"
    });

    list.items.forEach(function (item, idx) {
      var card = kit.itemCard(cardsArea, ctx, item, item.Count, null, null, 118, function () {
        openEditReward(kit, ctx, row, list, idx);
      }, { name: true, tooltip: "Nhấn để sửa hoặc xóa" });
      card.style.fontSize = "24px";
    });

    var addSlot = document.createElement("button");
    addSlot.type = "button";
    addSlot.textContent = "+ Thêm Quà";
    Object.assign(addSlot.style, {
      flex: "0 0 auto",
      width: "118px",
      height: "118px",
      borderRadius: "8px",
      border: "3px dashed #8a5a2b",
      background: "rgba(255, 245, 220, 0.72)",
      color: "#4a2a0a",
      fontFamily: "'InuPangwa', sans-serif",
      fontSize: "24px",
      cursor: "pointer"
    });
    addSlot.onclick = function (e) {
      e.stopPropagation();
      openAddReward(kit, ctx, row, list);
    };
    cardsArea.appendChild(addSlot);

    var closeBtn = kit.box(panel, 510, 548, 220, 76, { cursor: "pointer" });
    sprite(kit, closeBtn, ctx, "c_76.png", 110, 38, 220, 76);
    kit.text(closeBtn, "Đóng", 110, 38, { size: 32, color: "#fff" });
    closeBtn.onclick = function (e) {
      e.stopPropagation();
      state.modal = null;
      ctx.changed();
    };
  }

  function renderCircleList(kit, stage, ctx, state, circleRows) {
    // Lua: listSize = cc.size(210, 510), pos = (20, 50)
    var listW = 210 * SCALE;
    var listH = 510 * SCALE;
    var listCenterX = (20 + 105) * SCALE;
    var listCenterY = luaY(50 + 255);

    var listBox = kit.box(stage, listCenterX, listCenterY, listW, listH, {
      overflowX: "hidden",
      overflowY: "auto",
      zIndex: "6"
    });
    kit.scrollable(listBox, "y");

    var rowH = 90 * SCALE;
    var content = document.createElement("div");
    content.style.position = "relative";
    content.style.width = listW + "px";
    content.style.height = Math.max(listH, circleRows.length * rowH) + "px";
    listBox.appendChild(content);

    circleRows.forEach(function (row, idx) {
      var rowBox = kit.box(content, listW / 2, rowH / 2 + idx * rowH, listW, rowH, {
        cursor: "pointer"
      });
      sprite(kit, rowBox, ctx, "xshd_2.png", listW / 2, rowH * 0.52, listW - 8, rowH - 12);

      var chest = sprite(kit, rowBox, ctx, circleChestSprite(row.CircleNum), listW * 0.25, rowH * 0.48, 86, 86);
      chest.style.objectFit = "contain";

      var numLabel = kit.numberLabel(stage, listW * 0.69, rowH * 0.40, {
        suffix: " vòng",
        size: 32,
        get: function () { return row.CircleNum; },
        set: function (val) { setTyped(row, "CircleNum", val); }
      });
      numLabel.title = "Sửa số vòng yêu cầu";
      rowBox.appendChild(numLabel);

      var rewardCount = kit.rewardList(row.Reward == null ? "" : row.Reward).items.length;
      kit.text(rowBox, rewardCount + " món quà", listW * 0.69, rowH * 0.72, {
        size: 20,
        color: "#ffd84a"
      });

      rowBox.onclick = function () {
        state.modal = { type: "circle", index: idx };
        ctx.changed();
      };
    });

    listBox.scrollTop = state.circleScroll;
    listBox.onscroll = function () {
      state.circleScroll = listBox.scrollTop;
    };
  }

  function renderBoard(kit, stage, ctx, state, latticeRows) {
    // Lua: rightBgSize = cc.size(880, 440), pos = (W - 880/2 - 18, 440/2 + 50)
    var rightW = 880 * SCALE;
    var rightH = 440 * SCALE;
    var boardCenterX = (DESIGN_W - 880 / 2 - 18) * SCALE;
    var boardCenterY = luaY(440 / 2 + 50);

    var rightBg = sprite(kit, stage, ctx, "bb_3.png", boardCenterX, boardCenterY, rightW, rightH);
    rightBg.style.opacity = "0.39";
    rightBg.style.zIndex = "3";

    // Gợi ý nạp & 2 nút tung xúc xắc (ở vùng trống hàng trên của bàn cờ)
    kit.text(stage, "Mỗi lần nạp nhận phiếu tung xúc xắc", boardCenterX - 95, boardCenterY - rightH * 0.40, {
      size: 30,
      color: "#ffd84a"
    }).style.zIndex = "8";

    function stepBoard(steps) {
      state.activeCell = ((state.activeCell - 1 + steps) % BOARD_COORDS.length) + 1;
      state.diceFace = (state.diceFace + 1) % DICE_SPRITES.length;
      ctx.changed();
    }

    var roll1Btn = kit.box(stage, boardCenterX + rightW * 0.28, boardCenterY - rightH * 0.41, 130, 102, {
      cursor: "pointer",
      zIndex: "9"
    });
    kit.img(roll1Btn, ctx, "dfw_2.png", 65, 51, 130, 102);
    roll1Btn.title = "Tung thử 1 lần";
    roll1Btn.onclick = function () { stepBoard(1); };

    var roll10Btn = kit.box(stage, boardCenterX + rightW * 0.43, boardCenterY - rightH * 0.41, 130, 102, {
      cursor: "pointer",
      zIndex: "9"
    });
    kit.img(roll10Btn, ctx, "dfw_10.png", 65, 51, 130, 102);
    roll10Btn.title = "Tung thử 10 lần";
    roll10Btn.onclick = function () { stepBoard(10); };

    // Lưới 10x5 (scale 0.95 theo Lua)
    var step = 90 * 0.95 * SCALE;
    var cellSize = 122;
    var activePos = null;

    BOARD_COORDS.forEach(function (coord, i) {
      var cx = boardCenterX + (coord.col - 4.5) * step;
      var cy = boardCenterY + (coord.row - 2) * step;
      var isStart = coord.id === 1;

      if (coord.id === state.activeCell) {
        activePos = { x: cx, y: cy };
      }

      var cell = kit.box(stage, cx, cy, cellSize, cellSize, {
        zIndex: "7",
        borderRadius: "10px",
        cursor: isStart ? "default" : "pointer",
        boxSizing: "border-box"
      });
      sprite(kit, cell, ctx, "xshd_2.png", cellSize / 2, cellSize / 2, cellSize, cellSize);

      if (isStart) {
        cell.style.border = "3px solid #ffe46b";
        kit.img(cell, ctx, DICE_SPRITES[state.diceFace], cellSize / 2, cellSize * 0.43, 62, 62);
        kit.text(cell, "Bắt Đầu", cellSize / 2, cellSize * 0.82, { size: 22, color: "#ffe46b" });
        return;
      }

      var tierId = CELL_TIERS[i - 1];
      var match = findLatticeRow(latticeRows, tierId);
      var color = TIER_COLORS[(tierId - 1) % TIER_COLORS.length];
      cell.style.border = "3px solid " + color;
      cell.title = "Ô #" + coord.id + " (Loại " + tierId + " - " + TIER_NAMES[(tierId - 1) % TIER_NAMES.length] + ")";

      kit.text(cell, "#" + coord.id, 22, 16, { size: 18, color: color });
      kit.text(cell, "Ô" + tierId, cellSize - 22, 16, { size: 18, color: color });

      if (match) {
        var list = kit.rewardList(match.row.Reward == null ? "" : match.row.Reward);
        if (list.items.length > 0) {
          var first = list.items[0];
          var card = kit.itemCard(cell, ctx, first, first.Count, cellSize / 2, cellSize * 0.56, 74, function () {
            state.activeCell = coord.id;
            openEditReward(kit, ctx, match.row, list, 0);
          }, { tooltip: "Ô #" + coord.id + " - Nhấn để sửa vật phẩm" });
          card.style.zIndex = "9";
        } else {
          kit.text(cell, "Trống", cellSize / 2, cellSize * 0.56, { size: 20, color: "#ddd" });
        }

        if (list.items.length > 1) {
          var more = kit.text(cell, "+" + (list.items.length - 1), cellSize - 20, cellSize - 16, {
            size: 20,
            color: "#ffd84a"
          });
          more.style.zIndex = "10";
        }

        cell.onclick = function () {
          state.activeCell = coord.id;
          state.modal = { type: "lattice", index: match.index };
          ctx.changed();
        };
      }
    });

    if (activePos) {
      var marker = kit.img(stage, ctx, "c_34.png", activePos.x, activePos.y, cellSize + 18, cellSize + 18);
      marker.style.zIndex = "11";
    }
  }

  function renderBelow(kit, wrapper, ctx, state, latticeRows, circleRows) {
    var below = kit.below(wrapper, "Chỉnh Sửa Quà Bàn Cờ & Quà Vòng (Triệu Phú)");
    Object.assign(below.style, {
      background: "var(--bg-card)",
      color: "var(--text)",
      border: "1px solid var(--border)",
      borderTop: "none"
    });
    var heading = below.querySelector(".er-kit-below-title");
    if (heading) heading.style.color = "var(--text)";

    function styledBtn(label, onClick) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      Object.assign(btn.style, {
        background: "var(--bg-card)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: "4px",
        padding: "4px 10px",
        cursor: "pointer"
      });
      btn.onclick = onClick;
      return btn;
    }

    function styledSection(titleText, addLabel, onAdd) {
      var sec = document.createElement("div");
      Object.assign(sec.style, {
        marginTop: "10px",
        padding: "10px",
        border: "1px solid var(--border)",
        borderRadius: "6px",
        background: "var(--bg-card)",
        color: "var(--text)"
      });

      var head = document.createElement("div");
      Object.assign(head.style, {
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: "8px",
        gap: "8px"
      });
      var h = document.createElement("strong");
      h.textContent = titleText;
      head.appendChild(h);
      head.appendChild(styledBtn(addLabel, onAdd));
      sec.appendChild(head);
      below.appendChild(sec);
      return sec;
    }

    function numberInput(value, onCommit) {
      var input = document.createElement("input");
      input.type = "number";
      input.value = value ?? 0;
      Object.assign(input.style, {
        width: "68px",
        padding: "2px 6px",
        background: "var(--bg-card)",
        color: "var(--text)",
        border: "1px solid var(--border)",
        borderRadius: "4px",
        textAlign: "center"
      });
      input.onchange = function () {
        var next = Math.max(0, parseInt(input.value, 10) || 0);
        onCommit(next);
        ctx.changed();
      };
      input.onkeydown = function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          input.blur();
        } else if (e.key === "Escape") {
          input.value = value ?? 0;
        }
      };
      return input;
    }

    function renderRowCards(sec, rows, row, idx, typeLabel, isLattice) {
      var line = document.createElement("div");
      Object.assign(line.style, {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "8px",
        padding: "8px",
        marginTop: "6px",
        border: "1px solid var(--border)",
        borderRadius: "6px",
        background: "var(--bg-card)",
        color: "var(--text)"
      });

      var info = document.createElement("span");
      info.textContent = typeLabel;
      line.appendChild(info);

      if (isLattice) {
        var tierId = Number(row.ID != null ? row.ID : (row.Id != null ? row.Id : idx + 1));
        var tierColor = TIER_NAMES[(tierId - 1) % TIER_NAMES.length];
        var numKey = row.LatticeNum != null ? "LatticeNum" : "ID";
        line.appendChild(numberInput(row[numKey], function (next) {
          setTyped(row, numKey, next);
          if (row.ID != null && numKey !== "ID") setTyped(row, "ID", next);
          if (row.Id != null && numKey !== "Id") setTyped(row, "Id", next);
        }));
        var tag = document.createElement("span");
        tag.textContent = "(" + tierColor + ")";
        tag.style.opacity = "0.85";
        line.appendChild(tag);
      } else {
        line.appendChild(numberInput(row.CircleNum, function (next) {
          setTyped(row, "CircleNum", next);
        }));
        var unit = document.createElement("span");
        unit.textContent = "vòng";
        line.appendChild(unit);
      }

      var list = kit.rewardList(row.Reward == null ? "" : row.Reward);
      var cardsWrap = document.createElement("div");
      Object.assign(cardsWrap.style, {
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "6px",
        flex: "1 1 auto"
      });
      list.items.forEach(function (item, itemIdx) {
        kit.itemCard(cardsWrap, ctx, item, item.Count, null, null, 52, function () {
          openEditReward(kit, ctx, row, list, itemIdx);
        }, { tooltip: "Nhấn để sửa hoặc xóa" });
      });
      line.appendChild(cardsWrap);

      line.appendChild(styledBtn("+ Quà", function () {
        openAddReward(kit, ctx, row, list);
      }));
      line.appendChild(styledBtn(isLattice ? "Mở ô" : "Mở hòm", function () {
        state.modal = { type: isLattice ? "lattice" : "circle", index: idx };
        ctx.changed();
      }));
      line.appendChild(styledBtn("✕ Xóa", function () {
        rows.splice(idx, 1);
        if (state.modal && state.modal.index === idx) state.modal = null;
        ctx.changed();
      }));

      sec.appendChild(line);
    }

    var latticeSec = styledSection("Quà ô bàn cờ", "+ Thêm loại ô", function () {
      var sample = latticeRows[0] || {};
      var next = latticeRows.reduce(function (m, r) {
        return Math.max(m, Number(r.ID != null ? r.ID : r.Id) || 0);
      }, 0) + 1;
      var newRow = {
        ID: typeof sample.ID === "string" ? String(next) : next,
        Id: typeof sample.Id === "string" ? String(next) : next,
        LatticeNum: typeof sample.LatticeNum === "string" ? String(next) : next,
        Reward: ""
      };
      latticeRows.push(newRow);
      ctx.changed();
    });
    latticeRows.forEach(function (row, idx) {
      renderRowCards(latticeSec, latticeRows, row, idx, "Loại ô #", true);
    });

    var circleSec = styledSection("Quà hoàn thành vòng", "+ Thêm mốc vòng", function () {
      var sample = circleRows[0] || {};
      var nextId = circleRows.reduce(function (m, r) {
        return Math.max(m, Number(r.Id != null ? r.Id : r.ID) || 0);
      }, 0) + 1;
      var nextCircle = circleRows.reduce(function (m, r) {
        return Math.max(m, Number(r.CircleNum) || 0);
      }, 0) + 5;
      var newRow = {
        Id: typeof sample.Id === "string" ? String(nextId) : nextId,
        ID: typeof sample.ID === "string" ? String(nextId) : nextId,
        CircleNum: typeof sample.CircleNum === "string" ? String(nextCircle) : nextCircle,
        Reward: ""
      };
      circleRows.push(newRow);
      ctx.changed();
    });
    circleRows.forEach(function (row, idx) {
      renderRowCards(circleSec, circleRows, row, idx, "Mốc:", false);
    });
  }

  function render(container, ctx) {
    var latticeRows = Array.isArray(ctx.values["millionaire.lattice"])
      ? ctx.values["millionaire.lattice"]
      : (ctx.values["millionaire.lattice"] = []);
    var circleRows = Array.isArray(ctx.values["millionaire.circle"])
      ? ctx.values["millionaire.circle"]
      : (ctx.values["millionaire.circle"] = []);

    var state = getState(ctx.values);
    var kit = window.ErKit;
    var scene = kit.stage(container, ctx, {
      background: "xshd_37.jpg",
      title: "Triệu Phú",
      selected: null
    });
    var stage = scene.el;

    // Ẩn thanh sự kiện bên trái và thanh topbar mặc định vì màn hình Triệu Phú dùng toàn chiều ngang
    stage.querySelectorAll(".er-kit-event").forEach(function (node) {
      node.style.display = "none";
    });
    var defaultTopbar = stage.querySelector(".er-kit-topbar");
    if (defaultTopbar) defaultTopbar.style.display = "none";
    var defaultTitle = stage.querySelector(".er-kit-text");
    if (defaultTitle) defaultTitle.style.display = "none";

    // Thanh tiêu đề trên cùng: xshd_35.png toàn chiều ngang
    var topBar = sprite(kit, stage, ctx, "xshd_35.png", STAGE_W / 2, luaY(DESIGN_H * 0.95), STAGE_W, 60 * SCALE);
    topBar.style.zIndex = "10";
    kit.text(stage, "Triệu Phú", STAGE_W / 2, luaY(DESIGN_H * 0.95), {
      size: 44,
      color: "#ffd84a"
    }).style.zIndex = "11";

    // Thời gian sự kiện & nút Nạp / Hướng dẫn theo DafuWengScene
    kit.img(stage, ctx, "7rdj_20.png", 440, luaY(DESIGN_H * 0.84 + 15), 34, 34).style.zIndex = "7";
    kit.text(stage, "Thời gian: 01/05 - 07/05", 645, luaY(DESIGN_H * 0.84 + 15), {
      size: 30,
      color: "#00ff00"
    }).style.zIndex = "7";

    kit.img(stage, ctx, "7rdj_20.png", 440, luaY(DESIGN_H * 0.84 - 20), 34, 34).style.zIndex = "7";
    kit.text(stage, "Còn lại: 06 ngày 23:59:59", 665, luaY(DESIGN_H * 0.84 - 20), {
      size: 30,
      color: "#00ff00"
    }).style.zIndex = "7";

    kit.img(stage, ctx, "sy_99.png", DESIGN_W * 0.75 * SCALE, luaY(DESIGN_H * 0.84), 108, 108).style.zIndex = "7";
    kit.img(stage, ctx, "zh_4.png", DESIGN_W * 0.85 * SCALE, luaY(DESIGN_H * 0.84), 92, 92).style.zIndex = "7";

    // Thanh trạng thái dưới cùng: xshd_35.png
    var bottomY = luaY(DESIGN_H * 0.03);
    sprite(kit, stage, ctx, "xshd_35.png", STAGE_W / 2, bottomY, STAGE_W, 40 * SCALE).style.zIndex = "9";

    var cLbl = kit.numberLabel(stage, DESIGN_W * 0.15 * SCALE, bottomY, {
      prefix: "Đã xong: ",
      suffix: " vòng",
      size: 30,
      get: function () { return state.previewCircles; },
      set: function (v) { state.previewCircles = v; }
    });
    cLbl.style.zIndex = "10";

    var dLbl = kit.numberLabel(stage, DESIGN_W * 0.35 * SCALE, bottomY, {
      prefix: "Đã tung: ",
      suffix: " lần",
      size: 30,
      get: function () { return state.previewDices; },
      set: function (v) { state.previewDices = v; }
    });
    dLbl.style.zIndex = "10";

    var mLbl = kit.numberLabel(stage, DESIGN_W * 0.55 * SCALE, bottomY, {
      prefix: "Đã nạp: ",
      suffix: " đ",
      size: 30,
      get: function () { return state.previewCharge; },
      set: function (v) { state.previewCharge = v; }
    });
    mLbl.style.zIndex = "10";

    var tLbl = kit.numberLabel(stage, DESIGN_W * 0.78 * SCALE, bottomY, {
      prefix: "Sở hữu Xúc Xắc: ",
      size: 30,
      get: function () { return state.previewTokens; },
      set: function (v) { state.previewTokens = v; }
    });
    tLbl.style.zIndex = "10";

    renderCircleList(kit, stage, ctx, state, circleRows);
    renderBoard(kit, stage, ctx, state, latticeRows);
    renderModal(kit, stage, ctx, state, latticeRows, circleRows);
    renderBelow(kit, scene.wrapper, ctx, state, latticeRows, circleRows);
  }

  window.ErScenes.push({
    id: "millionaire",
    keys: ["millionaire.lattice", "millionaire.circle"],
    title: "Triệu Phú",
    render: render
  });
})();
