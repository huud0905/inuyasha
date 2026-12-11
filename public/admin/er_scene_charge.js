(function () {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  var tiers = {
    6: "20k", 30: "50k", 98: "100k", 148: "150k", 198: "200k",
    260: "300k", 328: "500k", 488: "700k", 648: "1Tr", 976: "1.5Tr", 1296: "2Tr"
  };
  var previews = new WeakMap();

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
    var value = threshold(row);
    var price = scene.selected === "use" ? "" : tiers[value];

    kit.text(cell, scene.rowLabel, 130, 50, { size: 38, color: "#ffd45f" });
    var label = kit.numberLabel(stage, 130, 106, {
      prefix: price ? price + " (" : "",
      suffix: price ? "đ)" : "đ",
      size: 32,
      get: function () { return threshold(row); },
      set: function (next) {
        var key = row.NeedNum == null ? "Id" : "NeedNum";
        row[key] = typeof row[key] === "string" ? String(next) : next;
      }
    });
    label.title = "Sửa ngưỡng mốc";
    label.style.color = "#ff3b30";
    cell.appendChild(label);

    var rewards = Array.isArray(row.res) ? row.res : [];
    var cards = kit.box(cell, 683, 77, 744, 154, {
      overflowX: rewards.length > 4 ? "auto" : "hidden",
      overflowY: "hidden",
      scrollbarWidth: "none"
    });
    var cardSize = rewards.length > 4 ? 116 : 128;
    rewards.forEach(function (reward, rewardIndex) {
      var card = kit.itemCard(cards, ctx, reward, reward.Count, 93 + rewardIndex * 186, 67,
        cardSize, function () {
          kit.editReward(ctx, reward, function () {
            rewards.splice(rewardIndex, 1);
          });
        }, { name: true });
      card.style.fontSize = "28px";
    });

    gameButton(kit, cell, ctx, "Nạp", 1183, 75, 164, 86, 34);
    sprite(kit, cell, ctx, "c_19.png", 671.5, 184, 1293, 12);
  }

  function render(container, ctx, config) {
    var rows = ctx.values[config.id];
    if (!Array.isArray(rows)) rows = ctx.values[config.id] = [];

    var preview = previews.get(rows);
    if (!preview) {
      preview = { points: 50, scrollTop: 0 };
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
    var points = kit.numberLabel(stage, 913, 236, {
      suffix: " điểm",
      size: 36,
      get: function () { return preview.points; },
      set: function (value) { preview.points = value; }
    });
    points.title = "Sửa số điểm xem trước";
    points.style.color = "#5ae6e6";
    points.style.textShadow = "none";
    points.querySelector(".er-kit-number-value").style.color = "inherit";

    gameButton(kit, stage, ctx, "Nạp Ngay", 1708, 205, 270, 90, 38);
    sprite(kit, stage, ctx, "xshd_3.png", 1213.5, 656.5, 1343, 697);
    var list = kit.box(stage, 1213.5, 656.5, 1343, 697, {
      overflowX: "hidden",
      overflowY: "auto",
      scrollbarWidth: "none"
    });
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
