// Plugin Scene: Cây Tiền (1919x1009)
(function () {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  var activePage = 0;
  var previewCoords = [[894, 300], [1147, 347], [750, 457], [1418, 440], [995, 535]];
  var extraHint = "Game chỉ hiển thị quà đầu tiên của mốc";

  function element(parent, tag, className, value) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (value != null) el.textContent = value;
    parent.appendChild(el);
    return el;
  }

  function installStyles() {
    if (document.getElementById("er-scene-tree-style")) return;
    var style = element(document.head, "style");
    style.id = "er-scene-tree-style";
    style.textContent = `
      .er-tree-desc-strip {
        display: flex; align-items: center; justify-content: center; z-index: 6; pointer-events: none;
        background: linear-gradient(90deg, rgba(0,0,0,.08) 0%, rgba(0,0,0,.62) 8%, rgba(0,0,0,.62) 92%, rgba(0,0,0,.08) 100%);
        font-size: 32px; color: #b6e83d; white-space: nowrap;
      }
      .er-tree-cd-head {
        position: absolute; left: 1604px; top: 168px; display: flex; align-items: center;
        gap: 8px; font-size: 32px; color: #ffd84a; white-space: nowrap; z-index: 7; pointer-events: none;
      }
      .er-tree-cd-head img { width: auto; height: 24px; }
      .er-tree-mile-plus {
        position: absolute; transform: translate(-50%, -50%); width: 34px; height: 34px;
        border-radius: 50%; border: 2px solid rgba(255,228,107,.65); background: rgba(0,0,0,.55);
        color: #ffe46b; font-family: sans-serif; font-size: 24px; font-weight: bold; line-height: 1;
        display: flex; align-items: center; justify-content: center; cursor: pointer; opacity: .65;
        z-index: 9; padding: 0;
      }
      .er-tree-mile-plus:hover { opacity: 1; border-color: #ffe46b; background: rgba(0,0,0,.85); }
      .er-tree-bar-row {
        display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding-bottom: 8px;
        margin-bottom: 8px; border-bottom: 1px solid var(--border); font-size: 13px;
      }
      .er-tree-bar-label,.er-tree-page-sep { color: var(--muted); }
      .er-tree-bar-label { font-weight: 600; }
      .er-tree-page-link,.er-tree-pool-add {
        background: var(--bg-chip); border: 1px solid var(--border-chip);
        color: var(--text); border-radius: 8px; padding: 3px 9px;
        font-size: 13px; cursor: pointer;
      }
      .er-tree-page-link:hover,.er-tree-pool-add:hover { border-color: var(--gold); }
      .er-tree-page-link.active {
        background: var(--gold-soft); border-color: var(--gold); color: var(--gold); font-weight: 700;
      }
      .er-tree-pool-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
      .er-tree-pool-title,.er-tree-pool-add { font-weight: 700; color: var(--gold); }
      .er-tree-pool-title { font-size: 13px; }
    `;
  }

  function button(parent, className, label, action) {
    var el = element(parent, "button", className, label);
    el.type = "button";
    el.onclick = action;
    return el;
  }

  function drawDecorations(kit, stage, ctx) {
    var desc = kit.box(stage, 1020, 191, 740, 46);
    desc.className = "er-tree-desc-strip er-kit-outline";
    desc.textContent = "Chiêu Tài: Nhận ngẫu nhiên Vàng, Kim Cương, vật phẩm...";

    var cdHead = element(stage, "div", "er-tree-cd-head er-kit-outline");
    var spot = element(cdHead, "img");
    spot.src = ctx.asset("/public/res/ui/jchd_4.png");
    spot.alt = "";
    element(cdHead, "span", "", "Đếm ngược sự kiện");

    var cdBg = kit.img(stage, ctx, "jchd_5.png", 1740, 238, 300, 56);
    cdBg.style.objectFit = "fill";
    cdBg.style.zIndex = "7";
    kit.text(stage, "28 ngày 05:51:02", 1740, 238, { size: 28, color: "#4ee8ff" }).style.zIndex = "7";
    kit.img(stage, ctx, "xshd_110.png", 1075, 590, 930, 771).style.zIndex = "3";
  }

  function gameButton(kit, stage, ctx, file, width, height, x, label) {
    var bg = kit.img(stage, ctx, file, x, 933, width, height);
    bg.style.objectFit = "fill";
    bg.style.zIndex = "6";
    kit.text(stage, label, x, 933, { size: 34 }).style.zIndex = "6";
  }

  function drawMilestones(kit, stage, ctx, rows) {
    rows.forEach(function (row, rowIdx) {
      var y = 855 - rowIdx * 160;
      var rewards = Array.isArray(row.Reward) ? row.Reward : [];
      var first = rewards[0] || null;

      var main = kit.itemCard(stage, ctx, first, first ? (first.Count || 1) : 0, 1691, y, 118, function () {
        if (first) {
          kit.editReward(ctx, first, rewards.length > 1 ? function () {
            rewards.splice(0, 1);
          } : null);
          return;
        }
        ctx.openItem({
          reward: { ResourceTypeSub: 1111, ModelId: 0 },
          count: 1,
          apply: function (reward, count) {
            if (!Array.isArray(row.Reward)) row.Reward = [];
            row.Reward[0] = { ResourceTypeSub: reward.ResourceTypeSub, ModelId: reward.ModelId, Count: count };
            ctx.changed();
          },
          remove: null
        });
      });
      if (rowIdx === 3) main.style.transform = "translate(-50%, -50%) scale(1.12)";

      rewards.forEach(function (reward, index) {
        if (index === 0) return;
        kit.itemCard(stage, ctx, reward, reward.Count || 1, 1691 - 110 * index, y, 84, function () {
          kit.editReward(ctx, reward, function () { rewards.splice(index, 1); });
        }, { tooltip: extraHint });
      });

      var plus = button(stage, "er-tree-mile-plus", "+", function (event) {
        event.stopPropagation();
        kit.addReward(ctx, function (reward) {
          if (!Array.isArray(row.Reward)) row.Reward = [];
          row.Reward.push(reward);
        });
      });
      var plusX = rewards.length > 1 ? 1691 - 110 * (rewards.length - 1) - 68 : (rowIdx === 3 ? 1594 : 1600);
      plus.style.left = plusX + "px";
      plus.style.top = y + "px";
      plus.title = "Thêm quà mốc (" + extraHint + ")";

      kit.numberLabel(stage, 1691, y + (rowIdx === 3 ? 82 : 76), {
        prefix: "Đạt ",
        suffix: " lần",
        get: function () { return row.Num; },
        set: function (value) { row.Num = value; },
        size: 28
      }).title = "Nhấp để sửa số lần mốc";
    });
  }

  function drawBelow(kit, wrapper, container, ctx, milePages, poolList) {
    var bar = kit.below(wrapper);
    var pages = element(bar, "div", "er-tree-bar-row");
    element(pages, "span", "er-tree-bar-label", "Mốc trang");
    milePages.forEach(function (_, index) {
      if (index > 0) element(pages, "span", "er-tree-page-sep", "/");
      button(pages, "er-tree-page-link" + (index === activePage ? " active" : ""), String(index + 1), function () {
        activePage = index;
        render(container, ctx);
      });
    });
    button(pages, "er-tree-page-link", "+", function () {
      var lastNum = (milePages[milePages.length - 1] || []).reduce(function (max, row) {
        return Math.max(max, Number(row.Num) || 0);
      }, 0);
      var nums = lastNum ? [lastNum + 100, lastNum + 200, lastNum + 300, lastNum + 400] : [50, 100, 200, 300];
      milePages.push(nums.map(function (num) {
        return { Num: num, Reward: [{ ResourceTypeSub: 1111, ModelId: 0, Count: 100 }] };
      }));
      activePage = milePages.length - 1;
      ctx.values["tree.milestones"] = milePages;
      ctx.changed();
      render(container, ctx);
    }).title = "Thêm trang mốc mới";
    if (milePages.length > 1) {
      button(pages, "er-tree-page-link", "−", function () {
        milePages.pop();
        activePage = Math.min(activePage, milePages.length - 1);
        ctx.values["tree.milestones"] = milePages;
        ctx.changed();
        render(container, ctx);
      }).title = "Xóa trang cuối";
    }

    var head = element(bar, "div", "er-tree-pool-head");
    element(head, "span", "er-tree-pool-title", "Rung cây có thể ra");
    button(head, "er-tree-pool-add", "+", function () {
      kit.addReward(ctx, function (reward) {
        poolList.push({ type: reward.ResourceTypeSub, modelId: reward.ModelId, count: reward.Count, weight: 10 });
        ctx.values["tree.pool"] = poolList;
      });
    }).title = "Thêm vật phẩm rung cây";

    kit.weightGrid(bar, poolList.map(function (item, index) {
      var initial = { ResourceTypeSub: item.type, ModelId: item.modelId };
      return {
        reward: initial,
        count: item.count || 1,
        weight: Number(item.weight) || 0,
        min: 1,
        edit: function () {
          ctx.openItem({
            reward: initial,
            count: item.count || 1,
            apply: function (reward, count) {
              item.type = reward.ResourceTypeSub;
              item.modelId = reward.ModelId;
              item.count = count;
              ctx.changed();
            },
            remove: function () {
              poolList.splice(index, 1);
              ctx.values["tree.pool"] = poolList;
              ctx.changed();
            }
          });
        },
        setWeight: function (value) {
          item.weight = value;
        }
      };
    }));
  }

  function render(container, ctx) {
    var kit = window.ErKit;
    installStyles();

    var showList = ctx.values["tree.show"];
    var milePages = ctx.values["tree.milestones"];
    var poolList = ctx.values["tree.pool"];
    if (!Array.isArray(showList)) showList = ctx.values["tree.show"] = [];
    if (!Array.isArray(milePages)) milePages = ctx.values["tree.milestones"] = [];
    if (!Array.isArray(poolList)) poolList = ctx.values["tree.pool"] = [];
    if (!milePages.length) milePages.push([]);
    if (activePage >= milePages.length) activePage = 0;

    var scene = kit.stage(container, ctx, {
      background: "xshd_111.jpg",
      title: "Cây Tiền",
      selected: "tree",
      rightButton: true
    });
    var stage = scene.el;
    drawDecorations(kit, stage, ctx);

    previewCoords.forEach(function (pos, index) {
      var entry = showList[index];
      var reward = entry && Array.isArray(entry.Reward) ? entry.Reward[0] : null;
      kit.itemCard(stage, ctx, reward, reward ? (reward.Count || 1) : 0, pos[0], pos[1], 118, function () {
        ctx.openItem({
          reward: reward
            ? { ResourceTypeSub: reward.ResourceTypeSub, ModelId: reward.ModelId }
            : { ResourceTypeSub: 1111, ModelId: 0 },
          count: reward ? (reward.Count || 1) : 1,
          apply: function (picked, count) {
            if (!showList[index]) showList[index] = { Reward: [{}] };
            if (!Array.isArray(showList[index].Reward)) showList[index].Reward = [{}];
            showList[index].Reward[0] = {
              ResourceTypeSub: picked.ResourceTypeSub,
              ModelId: picked.ModelId,
              Count: count
            };
            ctx.values["tree.show"] = showList;
            ctx.changed();
          },
          remove: null
        });
      });
    });

    gameButton(kit, stage, ctx, "c_78.png", 190, 90, 724, "Nạp Ngay");
    gameButton(kit, stage, ctx, "c_76.png", 204, 86, 1074, "Chiêu Tài");
    gameButton(kit, stage, ctx, "c_76.png", 204, 86, 1422, "Rút X10");

    drawMilestones(kit, stage, ctx, Array.isArray(milePages[activePage]) ? milePages[activePage] : []);

    var progress = kit.img(stage, ctx, "xyzy_16.png", 1862, 660, 700, 60);
    Object.assign(progress.style, {
      objectFit: "fill",
      transform: "translate(-50%, -50%) rotate(-90deg)",
      zIndex: "6"
    });
    kit.text(stage, "0 lần", 1862, 663, { size: 26 }).style.zIndex = "7";

    drawBelow(kit, scene.wrapper, container, ctx, milePages, poolList);
  }

  window.ErScenes.push({
    id: "tree",
    title: "Cây Tiền",
    keys: ["tree.show", "tree.milestones", "tree.pool"],
    render: render
  });
})();
