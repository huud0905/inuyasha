// Plugin Scene: Cây Tiền
(function () {
  window.ErScenes = window.ErScenes || [];

  function injectStyles() {
    if (document.getElementById("er-scene-tree-style")) return;
    var st = document.createElement("style");
    st.id = "er-scene-tree-style";
    st.textContent = `
      .tree-scene-wrap {
        width: 100%;
        max-width: 1136px;
        margin: 0 auto;
        background: linear-gradient(180deg, #122119 0%, #0d1712 100%);
        border: 1px solid #2e4a36;
        border-radius: 8px;
        color: #e6f0e8;
        font-family: inherit;
        box-shadow: 0 8px 24px rgba(0,0,0,0.5);
        overflow: hidden;
        user-select: none;
      }
      .tree-header-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 18px;
        background: linear-gradient(90deg, #1b3524 0%, #22432d 50%, #1b3524 100%);
        border-bottom: 2px solid #3d6a49;
      }
      .tree-title {
        font-size: 20px;
        font-weight: bold;
        color: #ffd452;
        text-shadow: 0 2px 4px rgba(0,0,0,0.8);
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .tree-subtitle {
        font-size: 13px;
        color: #a4ceb0;
      }
      .tree-main-stage {
        position: relative;
        display: flex;
        min-height: 440px;
        border-bottom: 2px solid #243c2c;
        background: radial-gradient(circle at 35% 55%, #193824 0%, #0c1811 75%);
      }
      .tree-left-area {
        position: relative;
        flex: 1 1 58%;
        min-width: 0;
        overflow: hidden;
      }
      .tree-svg-canvas {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }
      .tree-preview-layer {
        position: absolute;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
      }
      .tree-node-item {
        position: absolute;
        transform: translate(-50%, -50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        cursor: pointer;
        transition: transform 0.15s ease;
      }
      .tree-node-item:hover {
        transform: translate(-50%, -50%) scale(1.08);
        z-index: 5;
      }
      .tree-node-tag {
        margin-top: 2px;
        font-size: 11px;
        background: rgba(0,0,0,0.75);
        color: #ffe682;
        padding: 1px 6px;
        border-radius: 8px;
        border: 1px solid #7d6b2c;
        white-space: nowrap;
      }
      .tree-right-col {
        flex: 0 0 380px;
        background: rgba(10, 20, 14, 0.85);
        border-left: 2px solid #2a4632;
        display: flex;
        flex-direction: column;
        padding: 10px 14px;
      }
      .tree-milestone-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
      }
      .tree-milestone-title {
        font-weight: bold;
        font-size: 14px;
        color: #e0d09a;
      }
      .tree-page-tabs {
        display: flex;
        gap: 4px;
      }
      .tree-page-btn {
        background: #1e3325;
        border: 1px solid #365b40;
        color: #b7d6be;
        font-size: 12px;
        padding: 3px 8px;
        border-radius: 4px;
        cursor: pointer;
      }
      .tree-page-btn.active {
        background: #9d751e;
        border-color: #ffd452;
        color: #ffffff;
        font-weight: bold;
      }
      .tree-milestone-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        overflow-y: auto;
        max-height: 380px;
        padding-right: 4px;
      }
      .tree-milestone-card {
        background: #142319;
        border: 1px solid #2d4c35;
        border-radius: 6px;
        padding: 6px 10px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }
      .tree-milestone-req {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 13px;
        color: #c9e2ce;
      }
      .tree-num-input {
        width: 60px;
        background: #0d1711;
        border: 1px solid #486f50;
        border-radius: 4px;
        color: #ffd452;
        font-weight: bold;
        text-align: center;
        padding: 3px;
      }
      .tree-milestone-rewards {
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .tree-pool-section {
        padding: 14px 18px;
        background: #0f1c13;
      }
      .tree-pool-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 10px;
      }
      .tree-pool-title {
        font-size: 15px;
        font-weight: bold;
        color: #ffd452;
      }
      .tree-pool-sub {
        font-size: 12px;
        color: #8dae94;
      }
      .tree-pool-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
      }
      .tree-pool-card {
        background: #15271b;
        border: 1px solid #2d4e36;
        border-radius: 6px;
        padding: 6px 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        width: 90px;
      }
      .tree-pool-rate {
        font-size: 11px;
        color: #a4e69b;
        font-weight: bold;
      }
      .tree-weight-row {
        display: flex;
        align-items: center;
        gap: 3px;
        font-size: 11px;
        color: #92b199;
      }
      input.tree-weight-input {
        width: 56px;
        box-sizing: border-box;
        background: #0c1811;
        border: 1px solid #3c6544;
        border-radius: 3px;
        color: #fff;
        font-size: 11px;
        text-align: center;
        padding: 2px 4px;
        appearance: textfield;
      }
      input.tree-weight-input::-webkit-inner-spin-button,
      input.tree-weight-input::-webkit-outer-spin-button {
        -webkit-appearance: none;
        margin: 0;
      }
      .tree-add-btn {
        background: #254d31;
        border: 1px solid #477b55;
        color: #c9f5d3;
        font-size: 12px;
        padding: 3px 8px;
        border-radius: 4px;
        cursor: pointer;
      }
      .tree-add-btn:hover {
        background: #326441;
      }
    `;
    document.head.appendChild(st);
  }

  var activePage = 0;

  function render(container, ctx) {
    injectStyles();

    var showList = ctx.values["tree.show"] || [];
    var milePages = ctx.values["tree.milestones"] || [];
    var poolList = ctx.values["tree.pool"] || [];

    if (!Array.isArray(showList)) showList = [];
    if (!Array.isArray(milePages)) milePages = [];
    if (!Array.isArray(poolList)) poolList = [];

    var root = document.createElement("div");
    root.className = "tree-scene-wrap";

    // Header
    var header = document.createElement("div");
    header.className = "tree-header-bar";
    header.innerHTML = `
      <div class="tree-title">
        <span>🌳 Cây Tiền</span>
        <span class="tree-subtitle">Rung cây phát tài - Nhận ngàn châu báu</span>
      </div>
      <div class="tree-subtitle">Nhấp vào ô để thay quà &amp; số lượng</div>
    `;
    root.appendChild(header);

    // Main Stage
    var stage = document.createElement("div");
    stage.className = "tree-main-stage";

    // Left Area: SVG Money Tree & Preview items
    var leftArea = document.createElement("div");
    leftArea.className = "tree-left-area";

    leftArea.innerHTML = `
      <svg class="tree-svg-canvas" viewBox="0 0 700 440" preserveAspectRatio="xMidYMid meet">
        <defs>
          <radialGradient id="foliageGrad1" cx="40%" cy="30%" r="65%">
            <stop offset="0%" stop-color="#3ed96e"/>
            <stop offset="60%" stop-color="#197a38"/>
            <stop offset="100%" stop-color="#0e431d"/>
          </radialGradient>
          <radialGradient id="foliageGrad2" cx="30%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#5ff28d"/>
            <stop offset="65%" stop-color="#1f8b41"/>
            <stop offset="100%" stop-color="#0a3917"/>
          </radialGradient>
          <linearGradient id="trunkGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#3d210b"/>
            <stop offset="45%" stop-color="#693b16"/>
            <stop offset="70%" stop-color="#552f11"/>
            <stop offset="100%" stop-color="#281405"/>
          </linearGradient>
          <radialGradient id="coinGrad" cx="35%" cy="35%" r="60%">
            <stop offset="0%" stop-color="#fff194"/>
            <stop offset="60%" stop-color="#f5af19"/>
            <stop offset="100%" stop-color="#b07004"/>
          </radialGradient>
        </defs>
        <!-- Gốc cây & Đất -->
        <ellipse cx="350" cy="420" rx="260" ry="25" fill="#132717" opacity="0.8"/>
        <path d="M 310,430 C 330,370 330,300 290,240 C 320,250 350,230 380,240 C 340,300 360,370 390,430 Z" fill="url(#trunkGrad)" />
        <path d="M 335,270 Q 250,220 200,210 Q 240,240 325,295 Z" fill="url(#trunkGrad)" opacity="0.9"/>
        <path d="M 345,260 Q 430,210 490,195 Q 440,230 355,285 Z" fill="url(#trunkGrad)" opacity="0.9"/>

        <!-- Tán lá cây xanh biếc -->
        <circle cx="230" cy="210" r="85" fill="url(#foliageGrad1)" opacity="0.95"/>
        <circle cx="470" cy="205" r="85" fill="url(#foliageGrad1)" opacity="0.95"/>
        <circle cx="280" cy="140" r="95" fill="url(#foliageGrad2)" opacity="0.95"/>
        <circle cx="420" cy="135" r="95" fill="url(#foliageGrad2)" opacity="0.95"/>
        <circle cx="350" cy="90" r="80" fill="url(#foliageGrad1)" opacity="0.97"/>

        <!-- Đồng tiền vàng trang trí phát tài -->
        <g fill="url(#coinGrad)" stroke="#ffd700" stroke-width="1.5">
          <circle cx="260" cy="100" r="14" /><circle cx="440" cy="100" r="14" />
          <circle cx="170" cy="200" r="13" /><circle cx="530" cy="190" r="13" />
          <circle cx="350" cy="180" r="16" /><circle cx="300" cy="220" r="12" />
          <circle cx="400" cy="220" r="12" /><circle cx="350" cy="40" r="15" />
        </g>
      </svg>
    `;

    var previewLayer = document.createElement("div");
    previewLayer.className = "tree-preview-layer";

    // Tọa độ 5 vị trí quả treo trên cành (theo %)
    var previewPositions = [
      { left: "50%", top: "22%" },
      { left: "32%", top: "33%" },
      { left: "68%", top: "32%" },
      { left: "24%", top: "52%" },
      { left: "76%", top: "50%" }
    ];

    previewPositions.forEach(function (pos, idx) {
      var itemWrap = document.createElement("div");
      itemWrap.className = "tree-node-item";
      itemWrap.style.left = pos.left;
      itemWrap.style.top = pos.top;

      var entry = showList[idx];
      var rew = entry && entry.Reward && entry.Reward[0] ? entry.Reward[0] : null;

      var tileEl = ctx.tile(rew || { ResourceTypeSub: 1111, ModelId: 0 }, rew ? (rew.Count || 1) : 0, function () {
        ctx.openItem({
          reward: rew ? { ResourceTypeSub: rew.ResourceTypeSub, ModelId: rew.ModelId } : { ResourceTypeSub: 1111, ModelId: 0 },
          count: rew ? (rew.Count || 1) : 1,
          apply: function (newRew, newCount) {
            if (!showList[idx]) showList[idx] = { Reward: [{}] };
            if (!showList[idx].Reward) showList[idx].Reward = [{}];
            showList[idx].Reward[0] = {
              ResourceTypeSub: newRew.ResourceTypeSub,
              ModelId: newRew.ModelId,
              Count: newCount
            };
            ctx.values["tree.show"] = showList;
            ctx.changed();
          }
        });
      });

      itemWrap.appendChild(tileEl);
      var tag = document.createElement("div");
      tag.className = "tree-node-tag";
      tag.textContent = "Quả quý " + (idx + 1);
      itemWrap.appendChild(tag);
      previewLayer.appendChild(itemWrap);
    });

    leftArea.appendChild(previewLayer);
    stage.appendChild(leftArea);

    // Right Column: Milestones (Mốc quà rung cây)
    var rightCol = document.createElement("div");
    rightCol.className = "tree-right-col";

    var mileHead = document.createElement("div");
    mileHead.className = "tree-milestone-head";

    var mileTitle = document.createElement("div");
    mileTitle.className = "tree-milestone-title";
    mileTitle.textContent = "Mốc Rung Cây";
    mileHead.appendChild(mileTitle);

    var tabsWrap = document.createElement("div");
    tabsWrap.className = "tree-page-tabs";

    if (milePages.length === 0) {
      milePages.push([]);
      ctx.values["tree.milestones"] = milePages;
    }
    if (activePage >= milePages.length) {
      activePage = 0;
    }

    milePages.forEach(function (_, pIdx) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tree-page-btn" + (activePage === pIdx ? " active" : "");
      btn.textContent = "Trang " + (pIdx + 1);
      btn.onclick = function () {
        activePage = pIdx;
        render(container, ctx);
      };
      tabsWrap.appendChild(btn);
    });

    mileHead.appendChild(tabsWrap);
    rightCol.appendChild(mileHead);

    var mileList = document.createElement("div");
    mileList.className = "tree-milestone-list";

    var currentPageItems = milePages[activePage] || [];
    currentPageItems.forEach(function (row, rowIdx) {
      var card = document.createElement("div");
      card.className = "tree-milestone-card";

      var reqDiv = document.createElement("div");
      reqDiv.className = "tree-milestone-req";
      reqDiv.innerHTML = "<span>Đạt</span>";

      var numInput = document.createElement("input");
      numInput.type = "number";
      numInput.className = "tree-num-input";
      numInput.value = row.Num != null ? row.Num : 0;
      numInput.onchange = function () {
        row.Num = parseInt(numInput.value, 10) || 0;
        ctx.changed();
      };
      reqDiv.appendChild(numInput);

      var unitSpan = document.createElement("span");
      unitSpan.textContent = "lần";
      reqDiv.appendChild(unitSpan);

      card.appendChild(reqDiv);

      var rewBox = document.createElement("div");
      rewBox.className = "tree-milestone-rewards";

      var rewards = Array.isArray(row.Reward) ? row.Reward : [];
      rewards.forEach(function (r, rIdx) {
        var t = ctx.tile({ ResourceTypeSub: r.ResourceTypeSub, ModelId: r.ModelId }, r.Count || 1, function () {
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
        });
        rewBox.appendChild(t);
      });

      // Nút thêm quà vào mốc
      var addRewBtn = document.createElement("button");
      addRewBtn.type = "button";
      addRewBtn.className = "tree-add-btn";
      addRewBtn.textContent = "+";
      addRewBtn.title = "Thêm phần thưởng mốc";
      addRewBtn.onclick = function () {
        ctx.pickItem(function (picked) {
          if (!row.Reward) row.Reward = [];
          row.Reward.push({
            ResourceTypeSub: picked.ResourceTypeSub,
            ModelId: picked.ModelId,
            Count: picked.Count || 1
          });
          ctx.changed();
        });
      };
      rewBox.appendChild(addRewBtn);

      card.appendChild(rewBox);
      mileList.appendChild(card);
    });

    rightCol.appendChild(mileList);
    stage.appendChild(rightCol);
    root.appendChild(stage);

    // Bottom Section: Rung cây ra gì (tree.pool)
    var poolSec = document.createElement("div");
    poolSec.className = "tree-pool-section";

    var totalWeight = poolList.reduce(function (acc, it) {
      return acc + (Number(it.weight) || 0);
    }, 0);

    var poolHead = document.createElement("div");
    poolHead.className = "tree-pool-head";
    poolHead.innerHTML = `
      <div>
        <span class="tree-pool-title">🎁 Rung cây ra gì</span>
        <span class="tree-pool-sub"> (Danh sách vật phẩm ngẫu nhiên khi rung cây)</span>
      </div>
    `;

    var addPoolBtn = document.createElement("button");
    addPoolBtn.type = "button";
    addPoolBtn.className = "tree-add-btn";
    addPoolBtn.textContent = "+ Thêm quà rung";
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
    poolSec.appendChild(poolHead);

    var poolGrid = document.createElement("div");
    poolGrid.className = "tree-pool-grid";

    poolList.forEach(function (pItem, pIdx) {
      var card = document.createElement("div");
      card.className = "tree-pool-card";

      var w = Number(pItem.weight) || 0;
      var pct = totalWeight > 0 ? ((w / totalWeight) * 100).toFixed(1) : "0.0";

      var tile = ctx.tile({ ResourceTypeSub: pItem.type, ModelId: pItem.modelId }, pItem.count || 1, function () {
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
      });
      card.appendChild(tile);

      var rateLabel = document.createElement("div");
      rateLabel.className = "tree-pool-rate";
      rateLabel.textContent = pct + "%";
      card.appendChild(rateLabel);

      var wRow = document.createElement("div");
      wRow.className = "tree-weight-row";
      wRow.innerHTML = "<span>Tỉ trọng:</span>";

      var wInput = document.createElement("input");
      wInput.type = "number";
      wInput.className = "tree-weight-input";
      wInput.value = w;
      wInput.onchange = function () {
        pItem.weight = Math.max(1, parseInt(wInput.value, 10) || 1);
        ctx.changed();
      };
      wRow.appendChild(wInput);
      card.appendChild(wRow);

      poolGrid.appendChild(card);
    });

    poolSec.appendChild(poolGrid);
    root.appendChild(poolSec);

    container.innerHTML = "";
    container.appendChild(root);
  }

  window.ErScenes.push({
    id: "tree",
    title: "Cây Tiền",
    keys: ["tree.show", "tree.milestones", "tree.pool"],
    render: render
  });
})();