(function () {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  var hammerPreviews = new WeakMap();
  var scrollPositions = new WeakMap();

  function sprite(kit, stage, ctx, file, x, y, width, height) {
    var image = kit.img(stage, ctx, file, x, y, width, height);
    image.style.objectFit = "fill";
    return image;
  }

  function drawGame(kit, stage, ctx) {
    sprite(kit, stage, ctx, "xshd_74.png", 966.5, 682.5, 903, 635);
    sprite(kit, stage, ctx, "xshd_33.png", 1674, 682.5, 452, 635);

    kit.img(stage, ctx, "jchd_4.png", 578, 196, 35, 34);
    kit.text(stage, "Còn:", 640, 196, { size: 40, color: "#ffd84a" });
    sprite(kit, stage, ctx, "jchd_5.png", 1050, 196, 350, 58);
    kit.text(stage, "28Ngày05:36:00", 1050, 196, { size: 40, color: "#5ae6e6" });

    sprite(kit, stage, ctx, "c_77.png", 1708, 190, 268, 96);
    kit.text(stage, "Nạp Ngay", 1708, 190, { size: 38 });

    sprite(kit, stage, ctx, "xshd_73.png", 650, 495, 200, 74);
    kit.text(stage, "Đập 1 lần", 686, 501, { size: 32 });
    sprite(kit, stage, ctx, "xshd_72.png", 650, 605, 200, 74);
    kit.text(stage, "Đập 10 lần", 686, 611, { size: 32 });
    kit.img(stage, ctx, "xshd_76.png", 990, 590, 360, 300);

    kit.text(stage, "Tỷ lệ rơi", 645, 773, { size: 32 });
    kit.text(stage, "Lịch sử", 1674, 412, { size: 44, color: "#ffd84a" });
    kit.img(stage, ctx, "c_29.png", 1674, 882, 72, 101).style.transform =
      "translate(-50%, -50%) rotate(90deg)";
  }

  function drawHammer(kit, scene, container, ctx) {
    var preview = hammerPreviews.get(container);
    if (!preview) {
      preview = { ResourceTypeSub: 1605, ModelId: 16050061, Count: 0 };
      hammerPreviews.set(container, preview);
    }

    kit.itemCard(scene.el, ctx, preview, 0, 1340, 698, 112, function () {
      ctx.openItem({
        reward: { ResourceTypeSub: preview.ResourceTypeSub, ModelId: preview.ModelId },
        count: preview.Count,
        apply: function (reward, count) {
          preview.ResourceTypeSub = reward.ResourceTypeSub;
          preview.ModelId = reward.ModelId;
          preview.Count = count;
          render(container, ctx);
        },
        remove: null
      });
    });

    var number = kit.numberLabel(scene.el, 1340, 733, {
      get: function () { return preview.Count; },
      set: function (value) { preview.Count = value; },
      size: 24
    });
    number.style.background = "rgba(0,0,0,.72)";
    number.style.width = "96px";
    number.style.textAlign = "center";
    number.title = "Sửa số búa xem trước";
    number.firstElementChild.style.color = "#fff";

    // Số búa thuộc bản xem trước, nên lưu trực tiếp khi nhập xong.
    number.addEventListener("focusout", function () {
      if (number.firstElementChild) number.firstElementChild.style.color = "#fff";
    });
  }

  function editDrop(ctx, rows, row, list) {
    var item = list.items[0];
    ctx.openItem({
      reward: { ResourceTypeSub: item.ResourceTypeSub, ModelId: item.ModelId },
      count: item.Count,
      apply: function (reward, count) {
        item.ResourceTypeSub = reward.ResourceTypeSub;
        item.ModelId = reward.ModelId;
        item.Count = count;
        row.OutResource = list.commit();
        ctx.changed();
      },
      remove: function () {
        rows.splice(rows.indexOf(row), 1);
        ctx.changed();
      }
    });
  }

  function drawDrops(kit, stage, container, ctx, rows) {
    var strip = kit.box(stage, 966.5, 877.5, 863, 175);
    Object.assign(strip.style, {
      display: "flex",
      alignItems: "flex-start",
      boxSizing: "border-box",
      padding: "0 41px",
      gap: "54px",
      overflowX: "auto",
      overflowY: "hidden",
      scrollbarWidth: "none",
      zIndex: "8"
    });
    strip.tabIndex = 0;
    strip.setAttribute("aria-label", "Danh sách vật phẩm có thể rơi");

    rows.forEach(function (row) {
      var list = kit.rewardList(row.OutResource || "");
      var item = list.items[0];
      if (!item) return;

      var card = kit.itemCard(strip, ctx, item, item.Count, null, null, 128, function () {
        editDrop(ctx, rows, row, list);
      }, { name: true });
      card.style.marginTop = "-4px";
      var name = card.querySelector(".er-kit-item-name");
      if (name) {
        name.style.top = "138px";
        name.style.fontSize = "28px";
      }
    });

    var add = document.createElement("button");
    add.type = "button";
    add.textContent = "+";
    add.setAttribute("aria-label", "Thêm vật phẩm");
    Object.assign(add.style, {
      flex: "0 0 128px",
      height: "128px",
      padding: "0",
      border: "0",
      background: "none",
      color: "#ffe46b",
      font: "inherit",
      fontSize: "54px",
      cursor: "pointer"
    });
    add.className = "er-kit-outline";
    add.onclick = function () {
      kit.addReward(ctx, function (reward) {
        var id = rows.reduce(function (max, row) {
          return Math.max(max, Number(row.Id) || 0);
        }, 0) + 1;
        var list = kit.rewardList("");
        list.add(reward);
        rows.push({ Id: id, OutResource: list.commit(), weight: 10 });
        ctx.values["egg.pool"] = rows;
        scrollPositions.set(container, Infinity);
      });
    };
    strip.appendChild(add);

    var position = scrollPositions.get(container) || 0;
    strip.scrollLeft = position === Infinity ? strip.scrollWidth : position;
    strip.onscroll = function () {
      scrollPositions.set(container, strip.scrollLeft);
    };
    strip.addEventListener("wheel", function (event) {
      var previous = strip.scrollLeft;
      if (!event.deltaX) strip.scrollLeft += event.deltaY;
      if (strip.scrollLeft !== previous) event.preventDefault();
    }, { passive: false });
  }

  function drawWeights(kit, wrapper, ctx, rows) {
    var section = kit.below(wrapper, "Tỷ lệ rơi và trọng số");
    var total = rows.reduce(function (sum, row) {
      return sum + (Number(row.weight) || 0);
    }, 0);

    rows.forEach(function (row) {
      var item = kit.rewardList(row.OutResource || "").items[0];
      var weight = Number(row.weight) || 0;
      var percent = (total > 0 ? weight / total * 100 : 0).toFixed(1);
      var label = document.createElement("label");
      label.style.display = "block";
      var name = item && ctx.name && ctx.name(item);
      label.textContent = (name || "Vật phẩm") + " · " + percent + "% · Trọng số ";
      section.appendChild(label);

      var input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.step = "1";
      input.value = weight;
      input.style.width = "6em";
      input.onchange = function () {
        if (input.value === "" || !input.validity.valid) {
          input.value = weight;
          return;
        }
        row.weight = typeof row.weight === "string" ? input.value : input.valueAsNumber;
        ctx.changed();
      };
      label.appendChild(input);
    });
  }

  function render(container, ctx) {
    var kit = window.ErKit;
    var rows = ctx.values["egg.pool"];
    if (!Array.isArray(rows)) rows = [];

    var scene = kit.stage(container, ctx, {
      background: "xshd_28.jpg",
      selected: "egg",
      title: "Đập Trứng Vàng"
    });

    drawGame(kit, scene.el, ctx);
    drawHammer(kit, scene, container, ctx);
    drawDrops(kit, scene.el, container, ctx, rows);
    drawWeights(kit, scene.wrapper, ctx, rows);
  }

  window.ErScenes.push({
    id: "egg",
    title: "Đập Trứng Vàng",
    keys: ["egg.pool"],
    render: render
  });
})();
