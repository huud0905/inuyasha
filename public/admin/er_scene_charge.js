(function () {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  var tiers = {
    6: 20000, 30: 50000, 98: 100000, 148: 150000, 198: 200000,
    260: 300000, 328: 500000, 488: 700000, 648: 1000000, 976: 1500000, 1296: 2000000
  };
  var previews = new WeakMap();

  function formatVnd(value) {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "đ";
  }

  function tierVnd(value) {
    var id = Number(value) || 0;
    return id >= 10000 ? id : (tiers[id] || id * 2000);
  }

  function sprite(kit, parent, ctx, file, x, y, width, height) {
    var image = kit.img(parent, ctx, file, x, y, width, height);
    image.style.objectFit = "fill";
    return image;
  }

  function gameButton(kit, parent, ctx, label, x, y, width, height, size) {
    sprite(kit, parent, ctx, "c_78.png", x, y, width, height);
    kit.text(parent, label, x, y, { size: size });
  }

  function editButton(parent, label, description, action) {
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-label", description);
    button.title = description;
    button.onclick = action;
    parent.appendChild(button);
    return button;
  }

  function threshold(row) {
    return row.NeedNum == null ? row.Id : row.NeedNum;
  }

  function drawRow(kit, stage, list, ctx, scene, row, index) {
    var cell = kit.box(list, 671.5, 95 + 190 * index, 1343, 190);
    var isUse = scene.selected === "use";

    kit.text(cell, scene.rowLabel, 130, 50, { size: 38, color: "#ffd45f" });
    var label = kit.numberLabel(stage, 130, 106, {
      suffix: isUse ? " KC" : "",
      format: isUse ? null : function (value) { return formatVnd(tierVnd(value)); },
      size: 32,
      get: function () { return threshold(row); },
      set: function (next) {
        var key = row.NeedNum == null ? "Id" : "NeedNum";
        row[key] = typeof row[key] === "string" ? String(next) : next;
      }
    });
    label.title = isUse ? "Sửa ngưỡng mốc" : "Sửa mã mốc nạp";
    label.style.color = "#ff3b30";
    cell.appendChild(label);

    var rewards = Array.isArray(row.res) ? row.res : [];
    var BOX_W = 744;
    var PAD = 16;
    var count = rewards.length;
    var pitch = 186;
    var cardSize = 128;
    if (count > 4) {
      pitch = Math.min(186, Math.floor((BOX_W - PAD * 2) / count));
      cardSize = Math.max(56, Math.min(128, Math.floor(pitch * 0.72)));
    }
    var contentW = Math.max(BOX_W, PAD * 2 + pitch * count);
    var needScroll = contentW > BOX_W + 1;
    var cards = kit.box(cell, 683, 77, BOX_W, 154, {
      overflowX: needScroll ? "auto" : "hidden",
      overflowY: "hidden"
    });
    if (needScroll && kit.scrollable) kit.scrollable(cards, "x");
    rewards.forEach(function (reward, rewardIndex) {
      var cx = PAD + pitch / 2 + rewardIndex * pitch;
      var card = kit.itemCard(cards, ctx, reward, reward.Count, cx, 67,
        cardSize, function () {
          kit.editReward(ctx, reward, function () {
            rewards.splice(rewardIndex, 1);
          });
        }, { name: true });
      card.style.fontSize = Math.max(18, Math.round(cardSize * 0.22)) + "px";
    });

    gameButton(kit, cell, ctx, scene.selected === "use" ? "Chưa đạt" : "Nạp", 1183, 75, 164, 86, 34);
    sprite(kit, cell, ctx, "c_19.png", 671.5, 184, 1293, 12);
  }

  function render(container, ctx, config) {
    var rows = ctx.values[config.id];
    if (!Array.isArray(rows)) rows = ctx.values[config.id] = [];

    var isUse = config.selected === "use";
    var preview = previews.get(rows);
    if (!preview) {
      preview = { value: isUse ? 50 : 100000, scrollTop: 0 };
      previews.set(rows, preview);
    }

    var kit = window.ErKit;
    var scene = kit.stage(container, ctx, {
      background: "xshd_37.jpg",
      title: config.title,
      selected: config.selected
    });
    var stage = scene.el;
    var selected = stage.querySelector(".er-kit-event.selected");
    if (selected) {
      var tab = selected.querySelector(".er-kit-event-bg");
      tab.src = ctx.asset("/public/res/ui/xshd_1.png");
      tab.style.filter = "none";
      if (config.selected === "use") {
        selected.querySelector(".er-kit-event-icon").src = ctx.asset("/public/res/ui/xshd_40.png");
      }
    }

    sprite(kit, stage, ctx, "jchd_4.png", 545, 165, 24, 24);
    kit.text(stage, "Còn:", 590, 165, { size: 40, color: "#ffd45f" });
    sprite(kit, stage, ctx, "jchd_5.png", 809, 165, 344, 58);
    kit.text(stage, "28 ngày 05:36:19", 809, 165, { size: 36, color: "#5ae6e6" })
      .style.textShadow = "none";

    sprite(kit, stage, ctx, "jchd_4.png", 545, 236, 24, 24);
    kit.text(stage, config.heading, 640, 236, { size: 36, color: "#ffd45f" });
    sprite(kit, stage, ctx, "jchd_5.png", 913, 236, 320, 58);
    var amount = kit.numberLabel(stage, 913, 236, {
      suffix: isUse ? " KC" : "",
      format: isUse ? null : formatVnd,
      size: 36,
      get: function () { return preview.value; },
      set: function (value) { preview.value = value; }
    });
    amount.title = isUse ? "Sửa số KC xem trước" : "Sửa số tiền xem trước";
    amount.style.color = "#5ae6e6";
    amount.style.textShadow = "none";
    amount.querySelector(".er-kit-number-value").style.color = "inherit";

    gameButton(kit, stage, ctx, "Nạp Ngay", 1708, 205, 270, 90, 38);
    sprite(kit, stage, ctx, "xshd_3.png", 1213.5, 656.5, 1343, 697);
    var list = kit.box(stage, 1213.5, 656.5, 1343, 697, {
      overflowX: "hidden",
      overflowY: "auto"
    });
    kit.scrollable(list, "y");
    var content = document.createElement("div");
    content.style.position = "relative";
    content.style.height = rows.length * 190 + "px";
    list.appendChild(content);
    rows.forEach(function (row, index) {
      drawRow(kit, stage, content, ctx, config, row, index);
    });
    list.scrollTop = preview.scrollTop;
    list.onscroll = function () { preview.scrollTop = list.scrollTop; };

    var controls = kit.below(scene.wrapper);
    controls.classList.add("er-kit-charge-controls");
    editButton(controls, "Thêm mốc", "Thêm mốc", function () {
      var next = rows.reduce(function (max, row) {
        return Math.max(max, Number(row.Id) || 0);
      }, 0) + 1;
      rows.push({ Id: next, res: [] });
      preview.scrollTop = rows.length * 190;
      ctx.changed();
    });
    rows.forEach(function (row, index) {
      var group = document.createElement("div");
      group.className = "er-kit-charge-row";
      var description = "mốc thứ " + (index + 1);
      group.textContent = "Mốc thứ " + (index + 1) + " ";
      controls.appendChild(group);
      editButton(group, "+", "Thêm vật phẩm vào " + description, function () {
        kit.addReward(ctx, function (reward) {
          if (!Array.isArray(row.res)) row.res = [];
          row.res.push(reward);
        });
      });
      editButton(group, "✕", "Xóa " + description, function () {
        rows.splice(index, 1);
        ctx.changed();
      }).className = "er-kit-charge-remove";
    });
  }

  [
    { id: "charge.total", selected: "total", title: "Tích Nạp", heading: "Hiện tại đã nạp:", rowLabel: "Nạp Tích Lũy" },
    { id: "charge.single", selected: "single", title: "Nạp Đơn", heading: "Nạp cao nhất:", rowLabel: "Nạp" },
    { id: "charge.use", selected: "use", title: "Tích Tiêu", heading: "Hiện tại đã tiêu:", rowLabel: "Tiêu Tích Lũy" }
  ].forEach(function (config) {
    window.ErScenes.push({
      id: config.id,
      keys: [config.id],
      title: config.title,
      render: function (container, ctx) {
        render(container, ctx, config);
      }
    });
  });
})();
