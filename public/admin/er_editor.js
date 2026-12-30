(() => {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  const labels = {
    Host: "Người mời nhận", Guest: "Bạn mới nhận", Lv: "Cấp",
    Online: "Thời gian online", Days: "Ngày", day: "Ngày", Num: "Mốc",
    Count: "Số lượng", count: "Số lượng", NeedNum: "Mức yêu cầu",
    ChargeMoney: "Số tiền nạp", NeedCharge: "Mức nạp",
    NeedSpend: "Mức tiêu", BuyNum: "Giá", Rank: "Hạng",
    RankMin: "Hạng từ", RankMax: "Hạng đến", Credit: "Điểm",
    NeedIntegral: "Điểm yêu cầu", LatticeNum: "Số ô", CircleNum: "Số vòng",
    Diamond: "Kim cương", Multiple: "Hệ số", seq: "Lượt",
    need: "Giá", Price: "Giá", price: "Giá", Cost: "Chi phí", cost: "Chi phí",
    singleMax: "Giới hạn mỗi người", serverMax: "Giới hạn máy chủ",
    needVip: "VIP", needLv: "Cấp yêu cầu", weight: "Trọng số", Weight: "Trọng số",
    Reward: "Quà", Resource: "Quà", res: "Quà", ResourceList: "Quà hiển thị",
    Tier: "Bậc", grant: "Quà thực nhận", GetResource: "Quà nhận", OutResource: "Quà nhận",
    CreditReward: "Quà mốc điểm", RankReward: "Quà xếp hạng",
    ...window.ErLabels?.field,
  };

  const rewardFields = /^(reward|resource|res|resourcelist|grant|getresource|outresource|creditreward|rankreward)$/i;
  const costFields = /^(need|price|cost)$/i;
  const rewardString = /^\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:\|\|\s*\d+\s*,\s*\d+\s*,\s*\d+\s*)*$/;
  const diamond = { ResourceTypeSub: 1111, ModelId: 0 };
  const weekdays = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
  const number = new Intl.NumberFormat("vi-VN");

  const has = (value, key) => value != null && Object.hasOwn(value, key);
  const object = (value) => value !== null && typeof value === "object";
  const typed = (previous, value) => typeof previous === "string" ? String(value) : value;
  const format = (value) => value == null ? "—" :
    typeof value === "number" || /^\d+$/.test(String(value)) ? number.format(value) : String(value);
  const isEntry = (row) => has(row, "ResourceTypeSub") && has(row, "ModelId") &&
    (has(row, "Count") || has(row, "Num"));
  const isPool = (row) => ["type", "modelId", "count", "weight"].every((key) => has(row, key));
  const weightKey = (row) => has(row, "weight") ? "weight" : has(row, "Weight") ? "Weight" : null;
  const weight = (row) => Math.max(0, Number(row?.[weightKey(row)]) || 0);
  const hidden = (key) => /^(EndDate|IsReceive)$/.test(key);
  const internal = (key) => /^(Id|ID|ActivityId|BufId)$/.test(key);
  const titleText = (text) => String(text ?? "").replace(/\s*\(uses _resource\(\)\)\s*$/, "").trim();
  const isTechKey = (text) => /^[a-z][a-z0-9_-]*\.[a-z0-9_.-]+$/i.test(String(text ?? "").trim());
  const isAdvMode = () => document.body.classList.contains("adv-mode");
  const normalizeSearch = (text) => String(text ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
  function tableDisplayName(table) {
    if (!table) return "";
    const key = typeof table === "string" ? table : table.key;
    const label = typeof table === "object" ? table.label : undefined;
    const vi = window.ErLabels?.tables?.[key]?.title;
    if (vi) return vi;
    const clean = titleText(label);
    if (clean && !isTechKey(clean)) return clean;
    return isAdvMode() ? (key || clean) : "Bảng quà sự kiện";
  }
  function formatPhaseDate(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(str ?? "").trim());
    if (!m) return String(str || "—");
    return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
  }
  const dayMap = (table) => table === "trial.diamonds" || table === "charge.accumdays";
  const diamondMap = (table) => table === "trial.diamonds" || table === "lvplan.diamonds";
  const wheel = (table) => table === "wheel.normal" || table === "wheel.senior";
  const itemMap = (table) => table === "charge.accumdays" || table === "playercharge.tiers";

  function equal(a, b) {
    if (a === b) return true;
    if (!object(a) || !object(b) || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
      keys.every((key) => has(b, key) && equal(a[key], b[key]));
  }

  function entry(row) {
    if (!isEntry(row) && !isPool(row)) return null;
    const pool = isPool(row);
    return {
      reward: {
        ResourceTypeSub: Number(pool ? row.type : row.ResourceTypeSub),
        ModelId: Number(pool ? row.modelId : row.ModelId),
      },
      count: pool ? row.count : has(row, "Count") ? row.Count : row.Num,
    };
  }

  function splitRewards(value) {
    return rewardString.test(value ?? "") ? value.split("||").map((part) => {
      const [type, model, count] = part.split(",");
      return { reward: { ResourceTypeSub: Number(type), ModelId: Number(model) }, count: count.trim() };
    }) : [];
  }

  function sameItem(a, b) {
    return a && b && a.reward.ResourceTypeSub === b.reward.ResourceTypeSub &&
      a.reward.ModelId === b.reward.ModelId;
  }

  function mirrorKey(type) {
    if (type === 1201) return "HeroModelId";
    if (type >= 1301 && type <= 1304) return "EquipModelId";
    if (type >= 1401 && type <= 1402) return "TreasureModelId";
    if (type >= 1500) return "GoodsModelId";
    return null;
  }

  function writeEntry(row, reward, count) {
    const pool = isPool(row);
    const typeKey = pool ? "type" : "ResourceTypeSub";
    const modelKey = pool ? "modelId" : "ModelId";
    const previous = entry(row).reward;
    if (previous.ResourceTypeSub !== reward.ResourceTypeSub || previous.ModelId !== reward.ModelId) {
      row[typeKey] = typed(row[typeKey], reward.ResourceTypeSub);
      row[modelKey] = typed(row[modelKey], reward.ModelId);
      if (!pool) {
        const oldMirror = mirrorKey(previous.ResourceTypeSub);
        const nextMirror = mirrorKey(reward.ResourceTypeSub);
        const sample = row[nextMirror] ?? row[oldMirror] ?? row.ModelId;
        const usesMirror = has(row, "Num") || has(row, oldMirror);
        if (oldMirror && oldMirror !== nextMirror) delete row[oldMirror];
        if (nextMirror && (usesMirror || has(row, nextMirror))) {
          row[nextMirror] = typed(sample, reward.ModelId);
        }
      }
    }
    for (const key of pool ? ["count"] : ["Count", "Num"]) {
      if (has(row, key) && Number(row[key]) !== count) row[key] = typed(row[key], count);
    }
  }

  function newEntry(item, sample, useNum) {
    const row = {
      ResourceTypeSub: typed(sample?.ResourceTypeSub, Number(item.ResourceTypeSub)),
      ModelId: typed(sample?.ModelId, Number(item.ModelId)),
    };
    const count = Number(item.Count);
    if (!useNum || has(sample, "Count")) row.Count = typed(sample?.Count, count);
    if (useNum) row.Num = typed(sample?.Num, count);
    const mirror = mirrorKey(Number(item.ResourceTypeSub));
    if (mirror && (useNum || has(sample, mirror))) row[mirror] = typed(sample?.[mirror], Number(item.ModelId));
    return row;
  }

  function element(parent, tag, text, className) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (className) el.className = className;
    if (parent) parent.append(el);
    return el;
  }

  function button(parent, text, action, style = "") {
    const el = element(parent, "button", text, `btn btn-sm ${style}`);
    el.type = "button";
    el.addEventListener("click", action);
    return el;
  }

  function installStyles() {
    if (document.getElementById("er-visual-style")) return;
    element(document.head, "style", `
      .er-visual,.er-modal,.er-editor-list{color:var(--text)}
      .er-visual .er-bar,.er-modal .er-bar{display:flex;align-items:center;flex-wrap:wrap;gap:.5rem}
      .er-visual .er-bar h2,.er-visual .er-bar h3,.er-modal h3{margin:0}
      .er-visual .er-bar h2,.er-visual .er-bar h3{flex:1;min-width:min(100%,12rem)}
      #tab-eventrewards .er-layout{grid-template-columns:minmax(0,1fr);gap:.65rem;min-width:0;max-width:100%}
      #er-table-list.er-editor-list{
        position:sticky;top:var(--er-topbar-height,59px);z-index:20;
        display:grid;gap:.35rem;margin:0;padding:.5rem .65rem;min-width:0;max-width:100%;
        background:var(--bg-modal)
      }
      #er-table-list .er-picker-top{display:flex;flex-direction:column;gap:8px;min-width:0}
      #er-table-list .er-picker-line{min-width:0;width:100%}
      #er-table-list .er-picker-row{
        display:flex;flex-wrap:wrap;align-items:center;gap:.4rem;min-width:0;padding:.2rem
      }
      #er-table-list .er-picker-search{
        box-sizing:border-box;display:block;width:100%;max-width:100%;
        padding:.45rem .8rem;
        border:1px solid var(--border-chip);border-radius:999px;background:var(--bg-input);
        color:var(--text);font:inherit
      }
      #er-table-list .er-picker-hint{margin-top:4px;font-size:12px;color:var(--muted)}
      #er-editor.er-visual{padding:clamp(.5rem,2vw,1rem);overflow:visible;min-width:0;max-width:100%}
      .er-visual .er-header{
        position:sticky;
        top:calc(var(--er-topbar-height,59px) + var(--er-picker-height,0px) + var(--er-phase-banner-height,0px));
        z-index:10;padding:.55rem .7rem;
        background:var(--bg-modal);border:1px solid var(--border);border-radius:var(--radius)
      }
      .er-visual .er-phase-banner{
        position:sticky;top:calc(var(--er-topbar-height,59px) + var(--er-picker-height,0px));
        z-index:15;flex-direction:column;align-items:stretch;gap:.5rem;margin-bottom:.75rem;
        background:linear-gradient(0deg,var(--gold-soft),var(--gold-soft)),var(--bg-modal);
        color:var(--text);box-shadow:var(--shadow)
      }
      .er-visual .er-phase-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:.5rem}
      .er-visual .er-phase-title{font-weight:700;color:var(--gold);overflow-wrap:anywhere}
      .er-visual .er-phase-note{margin:0;font-size:.82rem;color:var(--muted)}
      .er-visual .er-copy-card{
        display:flex;flex-direction:column;gap:.4rem;
        margin-bottom:.75rem;padding:10px 12px;
        background:var(--bg-sub);border:1px solid var(--border);border-radius:10px
      }
      .er-visual .er-copy-title{font-weight:700;font-size:13px;color:var(--gold)}
      .er-visual .er-copy-desc{font-size:12px;color:var(--muted);line-height:1.35}
      .er-visual .er-copy-bar{
        display:flex;flex-wrap:wrap;align-items:center;gap:.45rem .65rem;
        margin-top:.15rem
      }
      .er-visual .er-copy-label{font-weight:700;font-size:.85rem;color:var(--gold)}
      .er-visual .er-copy-select{
        width:auto;min-width:0;max-width:100%;padding:.35rem .6rem;
        background:var(--bg-input);color:var(--text);border:1px solid var(--border);border-radius:8px
      }
      .er-visual .er-copy-targets{display:flex;flex-wrap:wrap;align-items:center;gap:.35rem .65rem}
      .er-visual .er-copy-check{
        display:inline-flex;align-items:center;gap:.3rem;font-size:.85rem;cursor:pointer;
        padding:.22rem .5rem;border:1px solid var(--border-subtle);border-radius:999px;
        background:var(--bg-chip);color:var(--text)
      }
      .er-visual .er-copy-check input{width:auto;margin:0}
      .er-visual .er-copy-check.is-disabled{opacity:.45;cursor:not-allowed}
      .er-visual .er-empty-phase{
        display:grid;justify-items:start;gap:.65rem;padding:1rem;
        border:1px solid var(--border);border-radius:var(--radius);background:var(--bg-sub)
      }
      .er-visual .er-sticky-actions{
        position:sticky;bottom:var(--er-bottom-nav-height,0px);z-index:18;
        display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:.5rem;
        margin-top:.85rem;padding:.65rem .75rem;
        background:var(--bg-card);border-top:1px solid var(--border);
        border-radius:0 0 var(--radius) var(--radius)
      }
      .er-tech-key{
        display:none;font-size:.75rem;font-family:monospace;padding:.1rem .4rem;border-radius:5px;
        background:var(--inline-code-bg);color:var(--inline-code-text);overflow-wrap:anywhere
      }
      body.adv-mode .er-tech-key{display:inline-block}
      .er-visual .er-header h2{font-size:1.1rem;overflow-wrap:anywhere}
      .er-visual .er-header .btn,#er-table-list .nav-btn,.er-visual .er-overview .btn{
        padding:.4rem .65rem;border:1px solid var(--border-chip);border-radius:8px;
        background:var(--bg-chip);color:var(--text);box-shadow:none
      }
      .er-visual .er-header .btn-primary{
        background:var(--gold-soft);border-color:var(--gold);color:var(--gold);font-weight:700
      }
      .er-visual .er-header .btn:enabled:hover,#er-table-list .nav-btn:hover,
      .er-visual .er-overview .btn:hover{border-color:var(--gold)}
      #er-table-list .nav-btn{
        flex:none;display:flex;align-items:center;gap:.4rem;
        width:auto;border-radius:999px;white-space:nowrap;transform:none
      }
      #er-table-list .nav-btn.active{
        background:var(--nav-active-bg);border-color:var(--gold);color:var(--gold);font-weight:700
      }
      #er-table-list .er-event-art{width:20px;height:20px;object-fit:contain}
      .er-visual .er-overview > h2{margin:0 0 .75rem}
      .er-overview .er-group{margin:0 0 .55rem;color:var(--gold);font-size:1rem}
      .er-overview .er-card + .er-card{margin-top:.75rem}
      .er-visual .er-overview-grid{
        display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:.65rem
      }
      .er-visual .er-overview .btn{
        display:grid;align-content:start;justify-items:start;gap:.4rem;
        min-width:0;width:100%;padding:.55rem;text-align:left;white-space:normal;overflow-wrap:anywhere
      }
      .er-overview .er-event-art{width:56px;height:56px;object-fit:contain}
      .er-overview .er-event-help{color:var(--muted);line-height:1.35}
      .er-visual .er-game,.er-visual .er-kit-wrapper,.er-visual .er-kit-below{
        box-sizing:border-box;width:100%;max-width:1200px;margin-inline:auto
      }
      .er-visual .er-game,.er-visual .er-kit-outer{
        border-radius:var(--radius);box-shadow:var(--shadow)
      }
      .er-visual .er-kit-below{margin-block-start:.85rem;padding:.85rem}
      .er-visual .er-board{display:grid;gap:.75rem;margin-top:.75rem}
      .er-visual .er-card{
        min-width:0;padding:.75rem;border:1px solid var(--border);border-radius:var(--radius);
        background:var(--bg-card)
      }
      .er-visual .er-card h3,.er-modal h3{color:var(--gold)}
      .er-visual .er-page{display:grid;gap:.65rem}
      .er-visual .er-items,.er-modal .er-items{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.6rem}
      .er-visual .er-items{margin-top:.55rem}
      .er-visual .er-fields{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.5rem}
      .er-visual .er-section{display:block;margin-top:.7rem;color:var(--gold)}
      .er-visual .er-tile,.er-modal .er-tile{
        display:inline-flex;flex-direction:column;align-items:center;gap:.25rem;width:5.1rem;
        padding:.2rem;border:1px solid transparent;border-radius:7px;background:transparent;
        color:inherit;text-align:center;font:inherit;vertical-align:top
      }
      button.er-tile,button.er-field,.er-add{cursor:pointer}
      button.er-tile:hover .er-slot,button.er-tile:focus-visible .er-slot{filter:brightness(1.25)}
      .er-tile .er-slot{
        width:3.6rem;height:3.6rem;box-sizing:border-box;position:relative;display:grid;place-items:center;
        border:2px solid var(--er-quality,var(--border-chip));border-radius:8px;
        background:var(--bg-chip)
      }
      .er-slot.q-gold{--er-quality:#ffd66b}.er-slot.q-red{--er-quality:#ed6065}
      .er-slot.q-orange{--er-quality:#f3a64c}.er-slot.q-purple{--er-quality:#c681f6}
      .er-slot.q-blue{--er-quality:#69bafa}.er-slot.q-green{--er-quality:#78ca64}
      .er-slot img{width:88%;height:88%;object-fit:contain}
      .er-count{position:absolute;right:1px;bottom:1px;max-width:100%;padding:0 .18rem;
        border-radius:3px;background:var(--bg-modal);color:var(--text);font-size:.72rem;font-weight:700}
      .er-item-name{font-size:.78rem;line-height:1.2;overflow-wrap:anywhere}
      .er-visual .er-add{width:3.6rem;height:3.6rem;margin:.2rem 0;
        border:1px dashed var(--border-strong);border-radius:8px;background:var(--bg-chip);color:var(--gold);font-size:1.65rem}
      .er-visual .er-field{padding:.2rem .4rem;border:1px solid var(--border-chip);border-radius:8px;
        background:var(--bg-chip);color:inherit;font:inherit}
      .er-before{display:block;color:var(--muted);font-size:.75rem;font-weight:400;overflow-wrap:anywhere}
      .er-visual .er-edited,.er-modal .er-edited{border-color:var(--border-strong);background:var(--gold-soft)}
      .er-visual .er-danger,.er-modal .er-danger{
        color:var(--danger-btn-text);background:var(--danger-btn-bg);border-color:var(--danger-btn-border)
      }
      dialog.er-modal{box-sizing:border-box;width:min(37rem,calc(100% - 1.5rem));max-height:85vh;
        overflow:auto;padding:1rem;border:1px solid var(--border);border-radius:var(--radius);
        background:var(--bg-modal)}
      dialog.er-modal::backdrop{background:#0009}
      .er-modal form,.er-modal .er-summary{display:grid;gap:.65rem;margin:.65rem 0}
      .er-modal label{display:grid;gap:.25rem}
      .er-modal input{box-sizing:border-box;width:100%;padding:.5rem;border:1px solid var(--border);
        border-radius:8px;background:var(--bg-input);color:inherit}
      .er-modal .er-large{align-items:center;margin:.7rem 0}
      .er-modal .er-large .er-tile{width:8rem}
      .er-modal .er-large .er-slot{width:6rem;height:6rem}
      .er-modal .er-change{padding:.55rem;border-bottom:1px solid var(--border,#715334)}
      .er-modal .er-change strong{display:block;margin-bottom:.35rem}
      .er-modal .er-arrow{color:var(--gold,#edc577)}
      .er-visual .er-game{
        min-width:0;margin-top:.75rem;padding:clamp(.4rem,2vw,1rem);
        background:#302116 var(--er-game-bg) center/cover no-repeat;
        color:#fff6d2;font-family:InuPangwa,sans-serif;overflow-wrap:anywhere
      }
      .er-game .er-game-title,.er-game .er-game-row-title,.er-game .er-section,
      .er-game .er-field,.er-game .btn{
        text-shadow:-1px -1px #160a03,1px -1px #160a03,-1px 1px #160a03,1px 1px #160a03
      }
      .er-game .er-game-bar{
        display:flex;align-items:center;justify-content:space-between;gap:.5rem;
        padding:.35rem .6rem;background:linear-gradient(90deg,#140d09cc,#050302eb)
      }
      .er-game .er-game-title{margin:0;min-width:0;color:#ffd84a;font:inherit;font-size:clamp(1.2rem,3vw,2rem)}
      .er-visual .er-game .er-game-close{
        flex:0 0 2.75rem;width:2.75rem;height:2.75rem;padding:0;border:0;
        background:transparent var(--er-game-close) center/contain no-repeat;cursor:pointer
      }
      .er-game .er-game-help{margin:.5rem 0;color:#fff6d2}
      .er-visual .er-game .er-board{
        min-width:0;gap:0;padding:clamp(.4rem,2vw,1rem);
        background:#f5e4bf var(--er-game-panel) center/100% 100% no-repeat
      }
      .er-game .er-game-row{
        display:flex;flex-wrap:wrap;align-items:flex-start;gap:.5rem 1rem;
        min-width:0;padding:.7rem .3rem
      }
      .er-game .er-game-row + .er-game-row{
        background:var(--er-game-line) top center/100% .35rem no-repeat
      }
      .er-game .er-game-row-head{flex:1 1 9rem;min-width:0;max-width:12rem}
      .er-game .er-game-row-title{margin:0;color:#ffd45f;font-size:1.25rem}
      .er-game .er-game-rewards{flex:4 1 15rem;min-width:0}
      .er-game .er-game-actions{display:flex;flex-wrap:wrap;gap:.3rem;margin-top:.35rem}
      .er-game .er-section{color:#ffe29a}
      .er-visual .er-game .er-field{
        max-width:100%;border-color:#8d5b2d;background:#53351fe6;color:#fff1c2;white-space:normal
      }
      .er-visual .er-game .er-game-row-title .er-field{color:inherit;font-size:inherit}
      .er-visual .er-game .er-game-button,.er-visual .er-game .er-add{
        min-height:2.25rem;padding:.3rem .7rem;border:0;background:transparent var(--er-game-button) center/100% 100% no-repeat;
        color:#fff6d2;font-family:inherit;white-space:normal;cursor:pointer
      }
      .er-visual .er-game .er-game-button:active,.er-visual .er-game .er-add:active{
        background-image:var(--er-game-button-active)
      }
      .er-game .er-kit-item-name{
        position:static;display:block;width:100%;transform:none;white-space:normal;
        font-size:.9rem;line-height:1.15
      }
      .er-game .er-kit-item-count{font-weight:400}
      .er-game .er-before{color:#53351f;text-shadow:none}
      .er-game .er-field .er-before{color:#ffe0a6}
      .er-visual .er-game .er-edited{box-shadow:inset 0 0 0 1px #a96722}
      .er-game .er-tile.er-edited{background:#fff0bd}
      .er-game .er-danger{font-family:inherit;white-space:normal}
      @media (max-width:760px){
        #er-table-list.er-editor-list{position:static;padding:.45rem .5rem}
        #er-table-list .er-picker-row{flex-wrap:wrap;overflow-x:visible}
        #er-table-list .nav-btn{white-space:normal;text-align:left;max-width:100%}
        .er-visual .er-phase-banner{top:var(--er-topbar-height,59px)}
        .er-visual .er-header{position:static}
        .er-visual .er-header .btn{display:none}
        .er-visual .er-copy-bar .er-copy-select{flex:1 1 100%;width:100%}
        .er-visual .er-copy-bar .er-copy-targets{flex:1 1 100%;width:100%}
        .er-visual .er-copy-bar button,.er-visual .er-copy-bar .btn{flex:1 1 100%;width:100%}
        .er-visual .er-sticky-actions{justify-content:stretch}
        .er-visual .er-sticky-actions .btn{flex:1 1 auto;white-space:normal}
        .er-visual .er-phase-banner .btn{white-space:normal}
      }
      @media (max-width:32rem){
        .er-game .er-game-row-head{flex-basis:100%;max-width:none}
      }
    `, null).id = "er-visual-style";
  }

  window.initEventRewardEditor = function initEventRewardEditor(deps) {
    const {
      api, toast, withBusyButton, createVisualGiftPicker, loadCatalogItemsByKind,
      getVisualCurrencies, resolveRewardVisual, rewardDisplayName, resolveAssetUrl,
      qualityBorderClass, getServerList,
      listEl: list, editorEl: editor, dialogEl: pickerDialog, pickerEl,
    } = deps;
    const drafts = new Map();
    const origins = new WeakMap();
    const catalog = new Map();
    const catalogItems = new Map();
    const copyTargets = new Set();
    let copyFromServerId = null;
    let tables;
    let schedules = [];
    let selectedKey;
    let selectedGroup;
    let searchText = "";
    let loading = false;
    let pendingReload = false;
    let saving = false;
    let modal;
    let loadedServerId = 0;
    let loadedPhaseId = null;
    let syncStickyOffsets = () => {};

    function cloneDraft(value) {
      const copy = structuredClone(value);
      function remember(original, draft) {
        if (!object(draft)) return;
        origins.set(draft, original);
        for (const key of Object.keys(draft)) remember(original[key], draft[key]);
      }
      remember(value, copy);
      return copy;
    }

    function scheduleTime(at) {
      return new Date(at * 1000).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    }

    function erSrv() {
      return typeof window.__erCurrentServerId === "function" ? Math.max(0, Number(window.__erCurrentServerId()) || 0) : 0;
    }

    function getPhaseContext() {
      const ctx = window.ER_PHASE_CONTEXT;
      return ctx && typeof ctx === "object" && ctx.eventId ? ctx : null;
    }

    function phaseServerId(phase) {
      if (phase && phase.serverId !== undefined && phase.serverId !== null && phase.serverId !== "") {
        const sid = Number(phase.serverId);
        if (Number.isFinite(sid) && sid >= 0) return Math.floor(sid);
      }
      return erSrv();
    }

    function getServerOptions() {
      const raw = typeof getServerList === "function" ? getServerList() : null;
      const servers = [];
      const seen = new Set();
      if (Array.isArray(raw) && raw.length) {
        for (const item of raw) {
          const id = typeof item === "object" && item !== null
            ? Number(item.id ?? item.serverId)
            : Number(item);
          if (!Number.isInteger(id) || id < 1 || seen.has(id)) continue;
          seen.add(id);
          const name = typeof item === "object" && item !== null && (item.name || item.label)
            ? String(item.name || item.label)
            : `Máy chủ ${id}`;
          servers.push({ id, name, short: `S${id}` });
        }
      }
      if (!servers.length) {
        for (const id of [1, 2, 3]) servers.push({ id, name: `Máy chủ ${id}`, short: `S${id}` });
      }
      return servers;
    }

    function serverDisplayName(id, servers = getServerOptions()) {
      if (Number(id) === 0) return "Bảng chung mọi máy chủ";
      const found = servers.find((sv) => sv.id === Number(id));
      return found ? found.name : `Máy chủ ${id}`;
    }

    function hasUnsavedDrafts() {
      if (!Array.isArray(tables)) return false;
      return tables.some((table) => drafts.has(table.key) && !equal(table.value, drafts.get(table.key).value));
    }

    async function fetchRewardData(phase, serverId) {
      if (phase) {
        const qs = `eventId=${encodeURIComponent(phase.eventId)}&serverId=${encodeURIComponent(serverId)}`;
        return api(`events/phase-rewards?${qs}`);
      }
      return api("events/rewards" + (serverId ? "?serverId=" + serverId : ""));
    }

    async function exitPhaseMode() {
      if (saving) return;
      if (hasUnsavedDrafts() && !confirm("Bạn có thay đổi chưa lưu. Vẫn thoát về quà chung?")) return;
      window.ER_PHASE_CONTEXT = null;
      drafts.clear();
      selectedKey = undefined;
      selectedGroup = undefined;
      searchText = "";
      await reload();
    }

    async function reloadSchedules() {
      if (getPhaseContext()) {
        schedules = [];
        return;
      }
      const result = await api("events/rewards" + (erSrv() ? "?serverId=" + erSrv() : ""));
      schedules = result.schedules ?? [];
    }

    async function load() {
      if (tables || loading) return;
      loading = true;
      list.textContent = "Đang tải quà sự kiện…";
      try {
        const phase = getPhaseContext();
        loadedPhaseId = phase?.eventId ?? null;
        loadedServerId = phase ? phaseServerId(phase) : erSrv();
        const result = await fetchRewardData(phase, loadedServerId);
        tables = Array.isArray(result?.tables) ? result.tables : [];
        schedules = phase ? [] : (result?.schedules ?? []);
        if (phase && tables.length) selectedKey = tables[0].key;
        installStyles();
        list.classList.add("er-editor-list");
        editor.classList.add("er-visual");
        const layout = list.parentElement;
        const topbar = document.querySelector(".topbar");
        const mobileNav = document.querySelector(".mobile-bottom-nav");
        syncStickyOffsets = () => {
          const banner = editor.querySelector(".er-phase-banner");
          const navVisible = mobileNav && getComputedStyle(mobileNav).display !== "none";
          layout.style.setProperty("--er-topbar-height", `${topbar?.offsetHeight ?? 0}px`);
          layout.style.setProperty("--er-picker-height", `${list.offsetHeight}px`);
          layout.style.setProperty("--er-phase-banner-height", `${banner?.offsetHeight ?? 0}px`);
          layout.style.setProperty("--er-bottom-nav-height", `${navVisible ? mobileNav.offsetHeight : 0}px`);
        };
        render();
        syncStickyOffsets();
        if (typeof ResizeObserver !== "undefined") {
          const observer = new ResizeObserver(syncStickyOffsets);
          observer.observe(list);
          if (topbar) observer.observe(topbar);
          if (mobileNav) observer.observe(mobileNav);
        }
        const curPhaseId = getPhaseContext()?.eventId ?? null;
        if (pendingReload || loadedPhaseId !== curPhaseId || (!curPhaseId && loadedServerId !== erSrv())) {
          pendingReload = false;
          await reload();
        }
      } catch (error) {
        tables = undefined;
        list.replaceChildren();
        element(list, "p", "Không tải được quà sự kiện.");
        button(list, "Thử lại", load);
        toast(error.message, "err");
      } finally {
        loading = false;
      }
    }

    function lookupCatalogItem(type, model, key) {
      if (!catalog.has(key)) {
        const lookup = Promise.resolve().then(() => model
          ? Promise.resolve(loadCatalogItemsByKind("all", String(model))).then((items) =>
            items.find((item) => Number(item.id) === model && Number(item.rts) === type) ||
            items.find((item) => Number(item.id) === model))
          : getVisualCurrencies().find((item) => Number(item.rts) === type))
          .catch(() => undefined)
          .then((item) => {
            if (catalog.get(key) !== lookup) return catalogItems.get(key);
            if (item) catalogItems.set(key, item);
            return item;
          });
        catalog.set(key, lookup);
      }
      return catalog.get(key);
    }

    function cachePickedItem(type, model, item) {
      const key = `${Number(type)}:${Number(model)}`;
      catalogItems.set(key, item);
      catalog.set(key, Promise.resolve(item));
    }

    function tile(reward, count, onClick, game = false) {
      const el = element(null, onClick ? "button" : "div", null, "er-tile");
      if (onClick) {
        el.type = "button";
        el.addEventListener("click", onClick);
      }
      if (game) {
        const type = Number(reward.ResourceTypeSub);
        const model = Number(reward.ModelId);
        const key = `${type}:${model}`;
        function draw(item) {
          const display = { ...reward, ...item };
          const visual = resolveRewardVisual(display);
          const label = rewardDisplayName(display);
          const name = label && !/#|\b\d{4,}\b/.test(label) ? label :
            type === 1111 ? "Kim cương" : "Vật phẩm";
          const content = element(null, "span");
          const card = window.ErKit.itemCard(content, {
            asset: resolveAssetUrl,
            visual: () => ({
              ...visual,
              iconUrl: visual.iconUrl || resolveAssetUrl("/public/res/ui/dj_50001.png"),
            }),
            name: () => name,
          }, reward, count, null, null, 58, null, { inline: true });
          element(content, "span", name, "er-kit-item-name er-kit-outline").style.color =
            card.style.color;
          el.firstElementChild?.remove();
          el.prepend(content);
          el.setAttribute("aria-label", `${name}${count == null ? "" : `, ${format(count)}`}`);
        }
        const item = catalogItems.get(key);
        draw(item);
        if (!item) lookupCatalogItem(type, model, key).then((resolved) => {
          if (resolved) draw(resolved);
        });
        return el;
      }
      const slot = element(el, "span", null, "er-slot");
      const img = element(slot, "img");
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => {
        img.src = resolveAssetUrl("/public/res/ui/dj_50001.png");
      }, { once: true });
      if (count != null) element(slot, "span", format(count), "er-count");
      const name = element(el, "span", null, "er-item-name");
      const type = Number(reward.ResourceTypeSub);
      const model = Number(reward.ModelId);
      const key = `${type}:${model}`;

      function show(item) {
        const display = { ...reward, ...item };
        const visual = resolveRewardVisual(display);
        const label = rewardDisplayName(display);
        slot.className = `er-slot ${qualityBorderClass(visual.quality)}`;
        img.src = visual.iconUrl || resolveAssetUrl("/public/res/ui/dj_50001.png");
        name.textContent = label && !/#|\b\d{4,}\b/.test(label) ? label :
          type === 1111 ? "Kim cương" : "Vật phẩm";
        el.setAttribute("aria-label", `${name.textContent}${count == null ? "" : `, ${format(count)}`}`);
      }

      const item = catalogItems.get(key);
      show(item);
      if (!item) {
        lookupCatalogItem(type, model, key).then((resolved) => {
          if (resolved) show(resolved);
        });
      }
      return el;
    }

    function addTile(parent, action) {
      const add = button(parent, "+", action, "er-add");
      add.title = "Thêm vật phẩm";
      add.setAttribute("aria-label", add.title);
    }

    function openDialog(title) {
      if (modal?.open) modal.close();
      const dialog = element(document.body, "dialog", null, "er-modal");
      modal = dialog;
      const heading = element(dialog, "h3", title);
      heading.id = "er-visual-dialog-title";
      dialog.setAttribute("aria-labelledby", heading.id);
      dialog.addEventListener("close", () => {
        dialog.remove();
        if (modal === dialog) modal = undefined;
      }, { once: true });
      return dialog;
    }

    function pickItem(apply) {
      createVisualGiftPicker(pickerEl, {
        addBtnLabel: "Chọn vật phẩm",
        onAdd(item) {
          const count = Number(item.Count);
          if (!Number.isSafeInteger(count) || count < 1) {
            toast("Số lượng phải là số nguyên lớn hơn 0.", "err");
            return;
          }
          cachePickedItem(item.ResourceTypeSub, item.ModelId, item);
          pickerDialog.close();
          apply(item);
          render();
        },
      });
      pickerDialog.showModal();
    }

    function numberInput(parent, label, value, min = 0, step = "1") {
      const wrapper = element(parent, "label", label);
      const input = element(wrapper, "input");
      input.type = "number";
      input.required = true;
      input.min = String(min);
      input.max = String(Number.MAX_SAFE_INTEGER);
      input.step = step;
      input.value = value;
      return input;
    }

    function mark(el, previous) {
      el.classList.add("er-edited");
      element(el, "span", previous == null ? "Mới" : `trước: ${format(previous)}`, "er-before");
    }

    function openItem({ reward, count, apply, remove, replace = true, odds }) {
      const dialog = openDialog("Vật phẩm");
      element(dialog, "div", null, "er-items er-large").append(tile(reward, count));
      const form = element(dialog, "form");
      const quantity = numberInput(form, "Số lượng", count);
      const shortcuts = element(form, "div", null, "er-bar");
      for (const [label, value] of [["100", 100], ["1K", 1000], ["10K", 10000], ["1M", 1000000]]) {
        button(shortcuts, label, () => { quantity.value = value; });
      }
      button(shortcuts, "×2", () => {
        if (quantity.reportValidity()) quantity.value = Math.min(quantity.valueAsNumber * 2, Number.MAX_SAFE_INTEGER);
      });
      button(shortcuts, "÷2", () => {
        if (quantity.reportValidity()) quantity.value = Math.floor(quantity.valueAsNumber / 2);
      });
      const chance = odds ? numberInput(form, "Trọng số", odds.value, 0, "any") : null;
      let nextReward = reward;

      function commit(event) {
        event.preventDefault();
        if (!form.reportValidity()) return;
        apply(nextReward, quantity.valueAsNumber);
        if (chance) odds.apply(chance.valueAsNumber);
        dialog.close();
        render();
      }

      form.addEventListener("submit", commit);
      const actions = element(form, "div", null, "er-bar");
      const submit = button(actions, "Áp dụng", () => {}, "btn-primary");
      submit.type = "submit";
      if (replace) button(actions, "Đổi vật phẩm", () => {
        createVisualGiftPicker(pickerEl, {
          addBtnLabel: "Chọn vật phẩm",
          onAdd(item) {
            nextReward = {
              ResourceTypeSub: Number(item.ResourceTypeSub),
              ModelId: Number(item.ModelId),
            };
            cachePickedItem(nextReward.ResourceTypeSub, nextReward.ModelId, item);
            dialog.querySelector(".er-large").replaceChildren(tile(nextReward, quantity.value));
            pickerDialog.close();
          },
        });
        pickerDialog.showModal();
      });
      if (remove) button(actions, "Xóa", () => {
        remove();
        dialog.close();
        render();
      }, "er-danger");
      button(actions, "Đóng", () => dialog.close());
      dialog.showModal();
    }

    function editNumbers(title, fields, apply) {
      const dialog = openDialog(title);
      const form = element(dialog, "form");
      const inputs = fields.map(([label, value, step]) => numberInput(form, label, value, 0, step));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (apply(inputs.map((input) => input.valueAsNumber)) === false) return;
        dialog.close();
        render();
      });
      const actions = element(form, "div", null, "er-bar");
      button(actions, "Áp dụng", () => {}, "btn-primary").type = "submit";
      button(actions, "Đóng", () => dialog.close());
      dialog.showModal();
    }

    function field(parent, text, previous, changed, action) {
      const el = button(parent, text, action, "er-field");
      if (changed) mark(el, previous);
      return el;
    }

    function heading(table, row, key, mapRow) {
      if (mapRow && table === "startwork.week") return [weekdays[Number(key) - 1] || "Quà theo thứ"];
      if (mapRow && dayMap(table)) return [`Ngày ${key}`];
      if (mapRow && table === "lvplan.diamonds") return [`Cấp ${key}`];
      if (mapRow && table === "playercharge.tiers") return [`Nạp ${key}`];
      if (table === "skinspin.price") return [`Quay ${row.Times} lần`];
      if (has(row, "RankMin") && has(row, "RankMax")) {
        return [`Hạng ${row.RankMin}${String(row.RankMin) === String(row.RankMax) ? "" : ` – ${row.RankMax}`}`,
          "RankMin", "RankMax"];
      }
      const candidates = [
        ["Online", (v) => `Online ${v} phút`],
        ["Days", (v) => `Ngày ${v}`], ["day", (v) => `Ngày ${v}`],
        ["ChargeMoney", (v) => `Nạp ${v}`], ["NeedCharge", (v) => `Nạp ${v}`],
        ["Rank", (v) => `Hạng ${v}`], ["Credit", (v) => `Mốc ${format(v)} điểm`],
        ["NeedIntegral", (v) => `Mốc ${format(v)} điểm`],
        ["CircleNum", (v) => `Mốc ${v} vòng`], ["LatticeNum", (v) => `Ô ${v}`],
      ];
      if (table !== "success.tasks" && !isEntry(row) && !isPool(row)) {
        candidates.push(["Num", (v) => `Mốc ${format(v)} ${table === "score.box" ? "điểm" : "lần"}`]);
      }
      if (/^charge\.(single|total|use|days)$/.test(table) || table === "wechat.sign") {
        candidates.push(["Id", (v) => table === "charge.use" ? `Tiêu ${format(v)}` :
          table === "charge.days" || table === "wechat.sign" ? `Ngày ${v}` : `Nạp ${v}`]);
      }
      for (const [fieldKey, text] of candidates) {
        if (has(row, fieldKey) && Number.isFinite(Number(row[fieldKey]))) return [text(row[fieldKey]), fieldKey];
      }
      if (has(row, "NeedNum")) return [`Mốc ${format(row.NeedNum)} lần`, "NeedNum"];
      if (mapRow && !/^\d+$/.test(key)) return ["Phần thưởng"];
      return [`${wheel(table) ? "Ô" : table === "egg.pool" ? "Trứng" : "Phần thưởng"} ${Number(key) + (mapRow ? 0 : 1)}`];
    }

    function isRewardText(value, key, fallback) {
      return typeof value === "string" && !costFields.test(String(key)) &&
        (rewardString.test(value) || (!value && (rewardFields.test(String(key)) ||
          (typeof fallback === "string" && rewardString.test(fallback)))));
    }

    function isItemList(value, key, fallback, table) {
      if (!Array.isArray(value)) return false;
      const sample = value[0] ?? fallback?.[0];
      return (isEntry(sample) && value.every(isEntry)) ||
        (!value.length && (rewardFields.test(String(key)) || itemMap(table)));
    }

    function aligned(before, after, matches = equal) {
      const n = before.length;
      const m = after.length;
      const lengths = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          lengths[i][j] = matches(before[i], after[j]) ? 1 + lengths[i + 1][j + 1] :
            Math.max(lengths[i + 1][j], lengths[i][j + 1]);
        }
      }
      const pairs = [];
      let i = 0;
      let j = 0;
      let startI = 0;
      let startJ = 0;
      function gap() {
        while (startI < i || startJ < j) {
          pairs.push([startI < i ? startI++ : -1, startJ < j ? startJ++ : -1]);
        }
      }
      while (i < n && j < m) {
        if (matches(before[i], after[j])) {
          gap();
          pairs.push([i++, j++]);
          startI = i;
          startJ = j;
        } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
          i++;
        } else {
          j++;
        }
      }
      i = n;
      j = m;
      gap();
      return pairs;
    }

    function previousRows(before, after, matches) {
      const source = Array.isArray(before) ? before : [];
      return new Map(aligned(source, after, matches)
        .filter(([, next]) => next >= 0)
        .map(([old, next]) => [next, old >= 0 ? source[old] : undefined]));
    }

    function itemTile(parent, item, previous, popup, odds) {
      const edit = () => openItem({ ...item, ...popup, odds });
      const el = tile(item.reward, item.count, edit, true);
      if (odds) {
        element(el, "span", `Tỉ lệ ${odds.percent}%`, "er-item-name");
        odds.gridItem ??= { ...item, edit, weight: odds.value, min: 0, step: "any", setWeight: odds.apply };
      }
      if (!previous) mark(el, undefined);
      else if (!sameItem(item, previous)) {
        const old = tile(previous.reward, previous.count);
        const note = element(el, "span", "trước: ", "er-before");
        const name = old.querySelector(".er-item-name");
        const sync = () => { note.textContent = `trước: ${name.textContent} × ${format(previous.count)}`; };
        sync();
        const promise = catalog.get(`${previous.reward.ResourceTypeSub}:${previous.reward.ModelId}`);
        promise?.then(sync);
        el.classList.add("er-edited");
      } else if (item.count !== previous.count) mark(el, previous.count);
      if (odds && odds.value !== odds.previous) {
        el.classList.add("er-edited");
        if (odds.previous != null) element(el, "span", `Trọng số trước: ${format(odds.previous)}`, "er-before");
      }
      parent.append(el);
    }

    function renderTable(parent, table) {
      const board = element(parent, "div", null, "er-board");
      const root = { value: drafts.get(table.key).value };
      const tableKey = table.key;
      const weightGroups = [];

      function oddsFor(row, previous, total) {
        const key = weightKey(row);
        if (!key) return null;
        return {
          percent: (total > 0 ? 100 * weight(row) / total : 0).toFixed(2),
          value: row[key],
          previous: previous?.[key],
          apply(value) {
            if (Number(row[key]) !== value) row[key] = typed(row[key], value);
          },
        };
      }

      function showEntry(parent, row, previous, remove, odds) {
        const tiles = element(parent, "div", null, "er-items");
        itemTile(tiles, entry(row), entry(previous), {
          apply: (reward, count) => writeEntry(row, reward, count),
          remove,
        }, odds);
      }

      function showValue(parent, owner, key, before, fallback, options = {}) {
        const value = owner[key];
        const { label, remove, odds, skip = [], mapRow = false } = options;
        const section = () => { if (label) element(parent, "strong", label, "er-section"); };

        if (isRewardText(value, key, fallback)) {
          section();
          const parts = value ? value.split("||") : [];
          const items = splitRewards(value);
          const previous = previousRows(splitRewards(before), items);
          const single = wheel(tableKey) || (tableKey === "egg.pool" && key === "OutResource");
          const tiles = element(parent, "div", null, "er-items");
          items.forEach((item, i) => {
            itemTile(tiles, item, previous.get(i), {
              apply(reward, count) {
                const fields = parts[i].split(",");
                const next = [reward.ResourceTypeSub, reward.ModelId, count];
                parts[i] = fields.map((part, index) => Number(part) === next[index] ? part :
                  part.replace(/\d+/, String(next[index]))).join(",");
                owner[key] = parts.join("||");
              },
              remove: single ? remove : () => {
                parts.splice(i, 1);
                owner[key] = parts.join("||");
              },
            }, odds);
          });
          if (!single || !parts.length) addTile(tiles, () => pickItem((item) => {
            const part = `${item.ResourceTypeSub},${item.ModelId},${item.Count}`;
            owner[key] = single ? part : [...parts, part].join("||");
          }));
          return;
        }

        if (isItemList(value, key, fallback, tableKey)) {
          section();
          const sample = value[0] ?? fallback?.[0];
          const rootList = parent === board;
          const tiles = rootList ? null : element(parent, "div", null, "er-items");
          value.forEach((row, i) => {
            let rowTiles = tiles;
            if (rootList) {
              const line = element(parent, "article", null, "er-game-row");
              const head = element(line, "div", null, "er-game-row-head");
              element(head, "h3", heading(tableKey, row, String(i), false)[0], "er-game-row-title");
              rowTiles = element(line, "div", null, "er-items er-game-rewards");
            }
            itemTile(rowTiles, entry(row), entry(origins.get(row)), {
              apply: (reward, count) => writeEntry(row, reward, count),
              remove: () => value.splice(i, 1),
            });
          });
          addTile(tiles ?? element(parent, "div", null, "er-items"), () => pickItem((item) => {
            const useNum = sample ? has(sample, "Num") : key === "grant" || tableKey === "charge.accumdays";
            value.push(newEntry(item, sample, useNum));
          }));
          return;
        }

        if (Array.isArray(value)) {
          section();
          showRows(parent, value, before, fallback, false);
          return;
        }

        if (isPool(value) || isEntry(value)) {
          section();
          showEntry(parent, value, before, remove, odds);
          return;
        }

        if (object(value)) {
          section();
          const fields = element(parent, "div", null, "er-fields");
          for (const child of Object.keys(value)) {
            if (hidden(child) || internal(child) || skip.includes(child)) continue;
            if (tableKey === "success.tasks" && !isEntry(value) && /^(Num|Status)$/.test(child)) continue;
            if (odds && child === weightKey(value)) continue;
            const childLabel = labels[child] ?? (rewardFields.test(child) ? "Quà" : undefined);
            const childValue = value[child];
            if (childLabel && costFields.test(child) && rewardString.test(childValue)) {
              const [cost] = splitRewards(childValue);
              const [old] = splitRewards(before?.[child]);
              const el = field(fields, `${childLabel} ${format(cost.count)}`, old?.count,
                childValue !== before?.[child], () => openItem({
                  ...cost, replace: false, remove: null,
                  apply(_, count) {
                    const parts = childValue.split("||");
                    const fields = parts[0].split(",");
                    if (Number(fields[2]) === count) return;
                    fields[2] = fields[2].replace(/\d+/, String(count));
                    parts[0] = fields.join(",");
                    value[child] = parts.join("||");
                  },
                }));
              el.prepend(tile(cost.reward, null, null, true));
            } else if (childLabel && typeof childValue !== "object" &&
                !isRewardText(childValue, child, fallback?.[child])) {
              showValue(fields, value, child, before?.[child], fallback?.[child], { label: childLabel });
            } else if (object(childValue) || isRewardText(childValue, child, fallback?.[child])) {
              showValue(parent, value, child, before?.[child], fallback?.[child], {
                label: childLabel,
                remove,
                odds,
              });
            }
          }
          if (!fields.childElementCount) fields.remove();
          return;
        }

        if (mapRow && diamondMap(tableKey) && (typeof value === "number" || typeof value === "string")) {
          const tiles = element(parent, "div", null, "er-items");
          itemTile(tiles, { reward: diamond, count: value },
            before == null ? null : { reward: diamond, count: before }, {
              replace: false,
              apply(_, count) {
                if (Number(value) !== count) owner[key] = typed(value, count);
              },
            });
        } else if (label && (typeof value === "number" ||
            (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value)))) {
          field(parent, `${label} ${format(value)}`, before, before !== value, () =>
            editNumbers(label, [[label, value, "any"]], ([next]) => {
              if (Number(value) !== next) owner[key] = typed(value, next);
            }));
        }
      }

      function showRows(parent, rows, before, fallback, map) {
        const keys = Object.keys(rows);
        const oldRows = map ? null : previousRows(before, rows, (old, next) =>
          object(next) ? origins.get(next) === old : equal(old, next));
        const total = keys.reduce((sum, key) => sum + weight(rows[key]), 0);
        const weighted = [];
        weightGroups.push(weighted);
        if (!keys.length && !map && fallback?.[0] !== undefined) {
          button(element(parent, "div"), "Thêm mốc", () => {
            rows.push(structuredClone(fallback[0]));
            render();
          }, "er-game-button");
        }
        for (const key of keys) {
          const row = rows[key];
          if (hidden(key)) continue;
          const previous = object(row) ? origins.get(row) : map ? before?.[key] : oldRows.get(Number(key));
          const canDelete = !map && !isPool(row);
          const remove = canDelete ? () => rows.splice(Number(key), 1) : null;
          const card = element(parent, "article", null, "er-game-row");
          const header = element(card, "div", null, "er-game-row-head");
          const page = Array.isArray(row) && !isItemList(row, key, fallback?.[key], tableKey);
          const [title, ...titleKeys] = page ? [`Trang ${Number(key) + 1}`] :
            map && !/^\d+(?::\d+)?$/.test(key)
              ? [labels[key] ?? (isAdvMode() ? key : "Phần thưởng")]
              : heading(tableKey, row, key, map);
          const h3 = element(header, "h3", null, "er-game-row-title");
          const titleValues = (source) => titleKeys.map((fieldKey) => source?.[fieldKey]);
          if (titleKeys.length) {
            field(h3, title, previous == null ? undefined : heading(tableKey, previous, key, map)[0],
              !equal(titleValues(previous), titleValues(row)), () => {
                editNumbers(title, titleKeys.map((fieldKey) =>
                  [labels[fieldKey] ?? title.split(" ")[0], row[fieldKey], "any"]), (values) => {
                  if (titleKeys.length === 2 && values[0] > values[1]) {
                    toast("Hạng bắt đầu phải nhỏ hơn hoặc bằng hạng kết thúc.", "err");
                    return false;
                  }
                  titleKeys.forEach((fieldKey, index) => {
                    if (Number(row[fieldKey]) !== values[index]) row[fieldKey] = typed(row[fieldKey], values[index]);
                  });
                });
              });
          } else {
            h3.textContent = title;
          }
          if (map && diamondMap(tableKey) && !object(row)) {
            h3.append(` → ${format(row)} kim cương`);
          }
          if (map && tableKey === "charge.accumdays" && key === keys[keys.length - 1]) {
            const actions = element(header, "div", null, "er-game-actions");
            if (Number(key) < 31) {
              button(actions, "Thêm ngày", () => { rows[String(Number(key) + 1)] = structuredClone(row); render(); }, "er-game-button");
            }
            if (keys.length > 1) {
              button(actions, "Bỏ ngày này", () => { delete rows[key]; render(); }, "er-danger");
            }
          }
          if (!map) {
            const actions = element(header, "div", null, "er-game-actions");
            button(actions, "Thêm mốc", () => {
              rows.splice(Number(key) + 1, 0, structuredClone(row));
              render();
            }, "er-game-button");
            if (remove && !(typeof row === "string" && wheel(tableKey))) {
              button(actions, "Xóa bậc", () => {
                remove();
                render();
              }, "er-danger");
            }
          }
          const content = element(card, "div", null, page ? "er-game-rewards er-page" : "er-game-rewards");
          const odds = oddsFor(row, previous, total);
          showValue(content, rows, key, previous, fallback?.[key] ?? (!map ? fallback?.[0] : undefined), {
            skip: titleKeys,
            remove,
            odds,
            mapRow: map,
          });
          if (odds?.gridItem) weighted.push(odds.gridItem);
        }
      }

      const rootItems = isItemList(root.value, "value", table.defaultValue, tableKey);
      const keys = object(root.value) && !Array.isArray(root.value) ? Object.keys(root.value) : [];
      const namedRewards = keys.length && keys.every((key) =>
        isItemList(root.value[key], key, table.defaultValue?.[key], tableKey) ||
        isRewardText(root.value[key], key, table.defaultValue?.[key]));
      if (Array.isArray(root.value) && !rootItems) {
        showRows(board, root.value, table.value, table.defaultValue, false);
      } else if (!isEntry(root.value) && !isPool(root.value) &&
          (namedRewards || keys.some((key) => /^\d+(?::\d+)?$/.test(key)))) {
        showRows(board, root.value, table.value, table.defaultValue, true);
      } else {
        const content = rootItems ? board :
          element(element(board, "article", null, "er-game-row"), "div", null, "er-game-rewards");
        showValue(content, root, "value", table.value, table.defaultValue);
      }

      for (const items of weightGroups) {
        if (!items.length) continue;
        const section = element(parent.parentElement, "div", null, "er-kit-below");
        element(section, "h3", "Trọng số", "er-kit-below-title");
        const pending = items.map(({ reward }) => {
          const { ResourceTypeSub: type, ModelId: model } = reward;
          return lookupCatalogItem(type, model, `${type}:${model}`);
        });
        Promise.all(pending).then((resolved) => {
          if (!section.isConnected) return;
          const display = new Map(items.map(({ reward }, i) => [reward, { ...reward, ...resolved[i] }]));
          window.ErKit.weightGrid(section, items, {
            asset: resolveAssetUrl,
            visual: (reward) => resolveRewardVisual(display.get(reward)),
            name: (reward) => rewardDisplayName(display.get(reward)),
            changed: render,
          });
        });
      }
    }

    function changes(table, before, after) {
      const result = [];
      const append = (label, old, next) => result.push({ label, old, next });

      function visit(old, next, path, key, mapEntry = false) {
        if (equal(old, next) || hidden(key)) return;
        if (mapEntry && diamondMap(table.key) && !object(old) && !object(next)) {
          append(path, old == null ? undefined : { reward: diamond, count: old },
            next == null ? undefined : { reward: diamond, count: next });
          return;
        }
        if (isRewardText(old, key, next) || isRewardText(next, key, old) ||
            (costFields.test(String(key)) && rewardString.test(old ?? next ?? ""))) {
          const a = splitRewards(old);
          const b = splitRewards(next);
          for (const [i, j] of aligned(a, b)) {
            if (!equal(a[i], b[j])) append(path, a[i], b[j]);
          }
          if (a.length === 0 && b.length === 0) append(path, old, next);
          return;
        }
        if (isEntry(old) || isEntry(next) || isPool(old) || isPool(next)) {
          const a = entry(old);
          const b = entry(next);
          if (!equal(a, b)) append(path, a, b);
          const components = /^(ResourceTypeSub|ModelId|Count|Num|type|modelId|count|HeroModelId|EquipModelId|TreasureModelId|GoodsModelId)$/;
          for (const child of new Set([...Object.keys(old ?? {}), ...Object.keys(next ?? {})])) {
            if (!components.test(child)) visit(old?.[child], next?.[child], `${path} · ${labels[child] ?? "Chi tiết"}`, child);
          }
          if (equal(a, b) && result.length === 0) append(path, "Trước khi sửa", "Đã thay đổi");
          return;
        }
        if (Array.isArray(old) || Array.isArray(next)) {
          const a = Array.isArray(old) ? old : [];
          const b = Array.isArray(next) ? next : [];
          const items = isItemList(a, key, b, table.key) || isItemList(b, key, a, table.key);
          for (const [i, j] of aligned(a, b)) {
            const index = j >= 0 ? j : i;
            const row = b[j] ?? a[i];
            const title = Array.isArray(row) && !isItemList(row, index, undefined, table.key) ?
              `Trang ${index + 1}` : heading(table.key, row, index, false)[0];
            const rowPath = items ? path : `${path} · ${title}`;
            if (!items && (i < 0 || j < 0)) {
              append(rowPath, i < 0 ? undefined : "Có bậc quà", j < 0 ? undefined : "Có bậc quà");
            }
            visit(a[i], b[j], rowPath, index);
          }
          return;
        }
        if (object(old) || object(next)) {
          for (const child of new Set([...Object.keys(old ?? {}), ...Object.keys(next ?? {})])) {
            const row = next?.[child] ?? old?.[child];
            const mapRow = key === "value" && /^\d+(?::\d+)?$/.test(child);
            const title = mapRow ? heading(table.key, row, child, true)[0] : labels[child] ??
              (child === "Id" && /^(charge\.|wechat\.sign)/.test(table.key) ? "Mốc" : "Chi tiết");
            visit(old?.[child], next?.[child], `${path} · ${title}`, child, mapRow);
          }
          return;
        }
        if (!internal(key) || (key === "Id" && /^(charge\.|wechat\.sign)/.test(table.key))) {
          const visible = (value) => value == null || typeof value === "number" || typeof value === "boolean" ||
            (typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value));
          append(path, visible(old) ? old : "Giá trị cũ", visible(next) ? next : "Giá trị mới");
        }
      }

      visit(before, after, tableDisplayName(table), "value");
      if (!result.length && !equal(before, after)) {
        append(tableDisplayName(table), "Trước khi sửa", "Đã thay đổi");
      }
      return result;
    }

    function confirmChanges(entries, reset) {
      const phase = getPhaseContext();
      const pending = entries.filter((table) => reset
        ? table.overridden || !equal(table.value, table.defaultValue)
        : !equal(table.value, drafts.get(table.key)?.value ?? table.value));
      if (!pending.length && !reset) return;
      const dialog = openDialog(phase
        ? (reset ? "Đặt lại quà đợt về bảng chung?" : "Xác nhận lưu quà đợt")
        : (reset ? "Về mặc định?" : "Xác nhận lưu"));
      if (reset) {
        element(dialog, "p", phase
          ? "Quà riêng của mục này trong đợt sẽ bị xóa và quay về dùng bảng quà chung. Các thay đổi chưa lưu trong mục này sẽ bị bỏ."
          : "Quà sẽ trở về mặc định trên tất cả cụm. Các thay đổi chưa lưu trong mục này sẽ bị bỏ.");
      }
      const summary = element(dialog, "div", null, "er-summary");

      function side(parent, value) {
        if (value?.reward) parent.append(tile(value.reward, value.count));
        else element(parent, "span", typeof value === "boolean" ? value ? "Có" : "Không" :
          value == null ? "—" : format(value));
      }

      for (const table of pending) {
        for (const change of changes(table, table.value, reset ? table.defaultValue : drafts.get(table.key).value)) {
          const line = element(summary, "div", null, "er-change");
          element(line, "strong", change.label);
          const pair = element(line, "div", null, "er-bar");
          side(pair, change.old);
          element(pair, "span", "→", "er-arrow");
          side(pair, change.next);
        }
      }
      let scheduleInput = null;
      if (!phase) {
        const scheduleLabel = element(dialog, "label", "Hẹn giờ áp dụng (giờ VN, để trống = áp dụng ngay)");
        scheduleInput = element(scheduleLabel, "input");
        scheduleInput.type = "datetime-local";
      }
      const actions = element(dialog, "div", null, "er-bar");
      const confirmBtn = button(actions, reset
        ? (phase ? "Xác nhận đặt lại" : "Xác nhận về mặc định")
        : "Xác nhận lưu", () => {
        if (saving) return;
        if (phase) {
          if (loadedPhaseId !== phase.eventId || getPhaseContext()?.eventId !== phase.eventId) {
            toast("Ngữ cảnh đợt đã thay đổi, vui lòng tải lại.", "err");
            return;
          }
        } else if (loadedServerId !== erSrv()) {
          toast("Bảng quà của server đã chọn chưa tải xong.", "err");
          return;
        }
        const at = scheduleInput?.value ? Date.parse(scheduleInput.value + ":00+07:00") / 1000 : undefined;
        if (at !== undefined && !Number.isInteger(at)) {
          toast("Thời điểm áp dụng không hợp lệ.", "err");
          return;
        }
        const targets = reset && at !== undefined ? entries : pending;
        if (!targets.length) {
          entries.forEach((table) => drafts.delete(table.key));
          dialog.close();
          render();
          return;
        }

        saving = true;
        dialog.addEventListener("cancel", preventCancel);
        withBusyButton(confirmBtn, at !== undefined ? "Đang hẹn giờ…" : reset ? "Đang khôi phục…" : "Đang lưu…", async () => {
          const errors = [];
          let scheduled = false;
          for (const table of targets) {
            try {
              const endpoint = phase ? "events/phase-rewards" : "events/rewards";
              // không gửi số máy chủ: bảng quà dùng chung, kèm số thì chế độ "Tất cả máy chủ" chỉ lưu vào một máy
              const body = phase
                ? (reset
                  ? { eventId: phase.eventId, key: table.key, reset: true }
                  : { eventId: phase.eventId, key: table.key, value: drafts.get(table.key).value })
                : (reset
                  ? { key: table.key, reset: true }
                  : { key: table.key, value: drafts.get(table.key).value });
              if (!phase && at !== undefined) body.at = at;
              const result = await api(endpoint, { method: "POST", body });
              if (at !== undefined) {
                if (!result.scheduled) throw new Error("Chưa nhận được lịch áp dụng.");
                scheduled = true;
              } else {
                if (!result.table) throw new Error("Chưa nhận được bảng quà.");
                const idx = tables.findIndex((entry) => entry.key === table.key);
                if (idx >= 0) tables[idx] = { ...tables[idx], ...result.table };
              }
              drafts.delete(table.key);
              if (result._syncedClusters < result._totalClusters) {
                errors.push(`${tableDisplayName(table)} đã đồng bộ ${result._syncedClusters}/${result._totalClusters} cụm.`);
              }
            } catch (error) {
              errors.push(`${tableDisplayName(table)}: ${error.message}`);
            }
          }
          if (reset) entries.filter((table) => !targets.includes(table)).forEach((table) => drafts.delete(table.key));
          if (scheduled) {
            try {
              await reloadSchedules();
            } catch (error) {
              errors.push(`Không tải lại được lịch áp dụng: ${error.message}`);
            }
          }
          saving = false;
          dialog.removeEventListener("cancel", preventCancel);
          dialog.close();
          render();
          if (scheduled) toast(`Đã hẹn giờ áp dụng lúc ${scheduleTime(at)} (giờ VN).`);
          if (errors.length) errors.forEach((message) => toast(message, "err"));
          else if (at === undefined) {
            toast(phase
              ? (reset ? "Đã đặt lại quà đợt về bảng chung." : "Đã lưu quà riêng của đợt.")
              : (reset ? "Đã khôi phục quà mặc định." : "Đã lưu quà sự kiện."));
          }
        });
      }, "btn-primary");
      button(actions, "Đóng", () => { if (!saving) dialog.close(); });

      function preventCancel(event) {
        event.preventDefault();
      }

      dialog.showModal();
    }

    function renderPhaseBanner(phase) {
      const banner = element(editor, "div", null, "callout callout-gold er-phase-banner");
      const head = element(banner, "div", null, "er-phase-head");
      const title = `Đang sửa quà riêng của: ${phase.eventName || "Sự kiện"} — ${phase.phaseLabel || "Đợt"} (${formatPhaseDate(phase.startDate)} → ${formatPhaseDate(phase.endDate)})`;
      element(head, "div", title, "er-phase-title");
      const actions = element(head, "div", null, "er-bar");
      button(actions, "Thoát về quà chung", exitPhaseMode);
      if (tables.length) {
        const copyCommonBtn = button(actions, "Chép từ quà chung", () => {
          if (saving) return;
          if (!confirm(`Chép toàn bộ giá trị từ bảng quà chung vào "${phase.eventName || "Sự kiện"} — ${phase.phaseLabel || "Đợt"}"?\n\nQuà riêng hiện tại của đợt này sẽ bị ghi đè.`)) return;
          saving = true;
          withBusyButton(copyCommonBtn, "Đang chép…", async () => {
            try {
              const sid = phaseServerId(phase);
              const common = await api("events/rewards" + (sid ? "?serverId=" + sid : ""));
              const commonMap = new Map((common?.tables || []).map((t) => [t.key, t]));
              let copied = 0;
              for (const table of tables) {
                const src = commonMap.get(table.key);
                if (!src) continue;
                await api("events/phase-rewards", {
                  method: "POST",
                  body: { eventId: phase.eventId, key: table.key, value: src.value },
                });
                copied++;
              }
              drafts.clear();
              toast(`Đã chép ${copied} bảng từ quà chung vào đợt này.`);
              await reload();
            } catch (error) {
              toast(error.message, "err");
            } finally {
              saving = false;
            }
          });
        }, "btn-gold");
        const clearPhaseBtn = button(actions, "Xóa quà riêng của đợt này", () => {
          if (saving) return;
          if (!confirm(`Xóa toàn bộ quà riêng của "${phase.eventName || "Sự kiện"} — ${phase.phaseLabel || "Đợt"}" để quay về dùng bảng quà chung?`)) return;
          saving = true;
          withBusyButton(clearPhaseBtn, "Đang xóa…", async () => {
            try {
              await api("events/phase-rewards", {
                method: "POST",
                body: { eventId: phase.eventId, clear: true },
              });
              drafts.clear();
              toast("Đã xóa quà riêng của đợt này.");
              await reload();
            } catch (error) {
              toast(error.message, "err");
            } finally {
              saving = false;
            }
          });
        }, "btn-danger");
      }
      element(banner, "p", "Quà riêng chỉ áp dụng trong khung thời gian của đợt này; hết đợt server tự quay về bộ quà của đợt kế tiếp và tiến độ người chơi về 0.", "er-phase-note");
    }

    function renderServerCopyBar() {
      return; // quà dùng chung cho mọi máy chủ, không cần sao chép giữa máy chủ
      const servers = getServerOptions();
      const sourceOptions = [{ id: 0, name: "Bảng chung mọi máy chủ", short: "Chung" }, ...servers];
      if (copyFromServerId === null || !sourceOptions.some((s) => s.id === copyFromServerId)) {
        const cur = erSrv();
        copyFromServerId = sourceOptions.some((s) => s.id === cur) ? cur : servers[0].id;
      }
      copyTargets.delete(copyFromServerId);

      const copyCard = element(editor, "div", null, "er-copy-card");
      element(copyCard, "div", "📋 Sao chép quà giữa các máy chủ", "er-copy-title");
      element(copyCard, "div", "Chép toàn bộ bảng quà đang dùng của một máy chủ sang các máy chủ khác.", "er-copy-desc");
      const bar = element(copyCard, "div", null, "er-copy-bar");
      element(bar, "span", "từ");
      const fromSelect = element(bar, "select", null, "er-copy-select");
      fromSelect.setAttribute("aria-label", "Máy chủ nguồn");
      for (const opt of sourceOptions) {
        const o = element(fromSelect, "option", opt.name);
        o.value = String(opt.id);
        if (opt.id === copyFromServerId) o.selected = true;
      }
      element(bar, "span", "→");
      const targetWrap = element(bar, "div", null, "er-copy-targets");
      const targetInputs = new Map();

      function syncDisabledTarget() {
        for (const [id, { label, input }] of targetInputs) {
          const same = id === copyFromServerId;
          input.disabled = same;
          if (same) {
            input.checked = false;
            copyTargets.delete(id);
          }
          label.classList.toggle("is-disabled", same);
        }
      }

      for (const sv of servers) {
        const label = element(targetWrap, "label", null, "er-copy-check");
        label.title = sv.name;
        const input = element(label, "input");
        input.type = "checkbox";
        input.value = String(sv.id);
        input.checked = copyTargets.has(sv.id) && sv.id !== copyFromServerId;
        input.addEventListener("change", () => {
          if (input.checked) copyTargets.add(sv.id);
          else copyTargets.delete(sv.id);
        });
        element(label, "span", sv.short);
        targetInputs.set(sv.id, { label, input });
      }
      syncDisabledTarget();

      fromSelect.addEventListener("change", () => {
        copyFromServerId = Number(fromSelect.value);
        syncDisabledTarget();
      });

      const copyBtn = button(bar, "Sao chép", () => {
        if (saving) return;
        const fromId = Number(fromSelect.value);
        const toIds = [...copyTargets].filter((id) => id !== fromId);
        if (!toIds.length) {
          toast("Hãy chọn ít nhất 1 máy chủ đích để sao chép.", "err");
          return;
        }
        const fromName = serverDisplayName(fromId, servers);
        const toNames = toIds.map((id) => serverDisplayName(id, servers)).join(", ");
        if (!confirm(`Sao chép toàn bộ bảng quà từ "${fromName}" sang: ${toNames}?\n\nCảnh báo: Bảng quà hiện tại của máy chủ đích sẽ bị GHI ĐÈ hoàn toàn bằng bảng quà của máy chủ nguồn.`)) return;
        saving = true;
        withBusyButton(copyBtn, "Đang sao chép…", async () => {
          try {
            const res = await api("events/rewards/copy", {
              method: "POST",
              body: { fromServerId: fromId, toServerIds: toIds },
            });
            const copied = Number(res?.copied ?? 0);
            const doneServers = (Array.isArray(res?.servers) && res.servers.length ? res.servers : toIds)
              .map((id) => serverDisplayName(id, servers))
              .join(", ");
            copyTargets.clear();
            toast(`Đã sao chép ${copied} bảng quà sang ${doneServers}`);
            await reload();
          } catch (error) {
            toast(error.message, "err");
          } finally {
            saving = false;
          }
        });
      }, "btn-gold");
    }

    function render() {
      const phase = getPhaseContext();
      list.replaceChildren();
      editor.replaceChildren();
      list.style.display = "";
      if (phase) {
        renderPhaseBanner(phase);
      } else {
        renderServerCopyBar();
      }
      if (!phase && schedules.length) {
        const panel = element(editor, "section");
        element(panel, "h3", "Lịch áp dụng đang chờ");
        for (const entry of [...schedules].sort((a, b) => a.at - b.at)) {
          const table = tables.find((item) => item.key === entry.key);
          const row = element(panel, "div", null, "er-bar");
          const label = table ? tableDisplayName(table) : tableDisplayName(entry.key);
          element(row, "span", `${label} · ${entry.reset ? "Về mặc định" : "Cập nhật"} · ${scheduleTime(entry.at)} (giờ VN)`);
          button(row, "Hủy hẹn", async () => {
            if (saving) return;
            saving = true;
            try {
              await api("events/rewards", { method: "POST", body: { cancelSchedule: entry.id } });
              await reloadSchedules();
              render();
            } catch (error) {
              toast(error.message, "err");
            } finally {
              saving = false;
            }
          });
        }
      }
      if (!phase && Array.isArray(window.ErLabels?.noTable) && window.ErLabels.noTable.length) {
        const info = element(editor, "details", null, "er-notable");
        element(info, "summary", `Sự kiện không có bảng quà riêng hoặc dùng chung (${window.ErLabels.noTable.length})`);
        for (const item of window.ErLabels.noTable) {
          const row = element(info, "div", null, "er-bar");
          element(row, "strong", item.title);
          element(row, "span", ` — ${item.note}`);
        }
      }
      const sections = [];
      const seen = new Set();
      for (const table of tables) {
        const scene = window.ErScenes.find((entry) => entry.keys.includes(table.key));
        if (scene && seen.has(scene)) continue;
        if (scene) seen.add(scene);
        sections.push({
          title: scene?.title ?? tableDisplayName(table),
          help: scene ? undefined : window.ErLabels?.tables?.[table.key]?.help,
          group: table.group,
          scene,
          entries: scene ? scene.keys.map((key) => tables.find((entry) => entry.key === key)).filter(Boolean) : [table],
        });
      }
      const section = sections.find(({ entries }) => entries.some((table) => table.key === selectedKey));
      if (!sections.length) {
        if (phase) {
          list.style.display = "none";
          const empty = element(editor, "div", null, "er-empty-phase");
          element(empty, "p", "Sự kiện này không có bảng quà riêng để cấu hình.");
          button(empty, "Thoát về quà chung", exitPhaseMode, "btn-primary");
        } else {
          element(editor, "p", "Chưa có bảng quà sự kiện.");
        }
        syncStickyOffsets();
        return;
      }
      const groups = new Map();
      for (const item of sections) {
        if (!groups.has(item.group)) groups.set(item.group, []);
        groups.get(item.group).push(item);
      }

      if (!groups.has(selectedGroup)) selectedGroup = groups.keys().next().value;

      const groupIcons = new Map();
      const fallbackIcon = resolveAssetUrl("/public/res/ui/dj_50001.png");

      function eventIcons(group) {
        if (groupIcons.has(group)) return groupIcons.get(group);
        const candidates = new Map();
        const rewards = new Map();
        const urls = new Map();
        const images = new Map();
        const icons = { urls, images };
        groupIcons.set(group, icons);

        const currencies = new Set(getVisualCurrencies().map((item) => Number(item.rts)));
        for (const item of groups.get(group)) {
          const keys = new Set();
          candidates.set(item, keys);

          function add(reward) {
            const { ResourceTypeSub: type, ModelId: model } = reward;
            const key = `${type}:${model}`;
            keys.add(key);
            rewards.set(key, reward);
          }

          function scan(value, numericDiamonds, key) {
            if (costFields.test(key)) return;
            if (object(value)) {
              const row = entry(value);
              if (row) add(row.reward);
              for (const [child, next] of Object.entries(value)) {
                scan(next, numericDiamonds && /^\d+$/.test(child), child);
              }
              return;
            }
            if ((numericDiamonds || key === "Diamond") &&
                (typeof value === "number" || (typeof value === "string" && /^\s*\d+\s*$/.test(value)))) {
              add(diamond);
            }
            if (typeof value === "string") {
              for (const row of splitRewards(value.replace(/\|\|\s*$/, ""))) add(row.reward);
            }
          }

          for (const table of item.entries) {
            const value = drafts.has(table.key) ? drafts.get(table.key).value : table.value;
            scan(value, diamondMap(table.key), "value");
          }
        }

        function refresh() {
          const visuals = new Map();
          for (const [key, reward] of rewards) {
            const type = reward.ResourceTypeSub;
            const visual = resolveRewardVisual({ ...reward, ...catalogItems.get(key) });
            const priority = type === 1111 ? 2 : type === 1112 ? 1 :
              reward.ModelId !== 0 || !currencies.has(type) ? 3 : 0;
            visuals.set(key, { ...visual, priority });
          }

          const options = new Map();
          for (const [item, keys] of candidates) {
            const ranked = [...keys].map((key) => visuals.get(key))
              .sort((a, b) => b.priority - a.priority || Number(b.quality) - Number(a.quality));
            options.set(item, [...new Set(ranked.map((visual) => visual.iconUrl).filter(Boolean))]);
          }

          const owners = new Map();
          function assign(item, visited) {
            const choices = options.get(item);
            const url = choices.find((choice) => !owners.has(choice)) ??
              choices.find((choice) => {
                if (visited.has(choice)) return false;
                visited.add(choice);
                return assign(owners.get(choice), visited);
              });
            if (!url) return false;
            owners.set(url, item);
            urls.set(item, url);
            return true;
          }

          for (const [item, choices] of options) {
            if (!assign(item, new Set())) urls.set(item, choices[0] ?? fallbackIcon);
          }
          for (const [item, slots] of images) {
            const url = urls.get(item);
            for (const img of slots) {
              if (img && img.getAttribute("src") !== url) img.src = url;
            }
          }
        }

        refresh();
        let refreshQueued = false;
        for (const [key, reward] of rewards) {
          if (catalogItems.has(key)) continue;
          lookupCatalogItem(reward.ResourceTypeSub, reward.ModelId, key).then((resolved) => {
            if (!resolved || refreshQueued) return;
            refreshQueued = true;
            queueMicrotask(() => {
              refreshQueued = false;
              refresh();
            });
          });
        }
        return icons;
      }

      function sectionButton(parent, item, inList) {
        const tab = button(parent, null, () => {
          selectedKey = item.entries[0].key;
          selectedGroup = item.group;
          searchText = "";
          render();
        });
        if (inList) {
          tab.className = `nav-btn${item === section ? " active" : ""}`;
          tab.setAttribute("aria-pressed", String(item === section));
        }
        const { urls, images } = eventIcons(item.group);
        const img = element(tab, "img", null, "er-event-art");
        img.alt = "";
        img.src = urls.get(item);
        if (!images.has(item)) images.set(item, []);
        images.get(item)[inList ? 0 : 1] = img;
        const help = item.entries.map((table) => window.ErLabels?.tables?.[table.key]?.help).find(Boolean);
        element(tab, "strong", item.title);
        if (!inList) {
          element(tab, "code", item.entries.map((table) => table.key).join(", "), "er-tech-key");
        }
        if (inList && help) tab.title = help;
        if (!inList && help) element(tab, "span", help, "er-event-help");
        const dirty = item.entries.some((table) => drafts.has(table.key) &&
          !equal(drafts.get(table.key).value, table.value));
        if (dirty || item.entries.some((table) => table.overridden)) {
          element(tab, "span", dirty ? "Chưa lưu" : (phase ? "Có quà riêng" : "Đã sửa"), "badge warn");
        }
      }

      const pickerTop = element(list, "div", null, "er-picker-top");
      const searchLine = element(pickerTop, "div", null, "er-picker-line");
      const search = element(searchLine, "input", null, "er-picker-search");
      search.type = "search";
      search.placeholder = "Tìm bảng quà (vd: tích nạp, cây tiền, vòng quay)…";
      search.setAttribute("aria-label", "Tìm bảng quà");
      search.value = searchText;
      element(searchLine, "div", "Gõ tên sự kiện để tìm nhanh, ví dụ: tich nap, cay tien, vong quay (không cần dấu).", "er-picker-hint");
      const groupLine = element(pickerTop, "div", null, "er-picker-line");
      const groupRow = element(groupLine, "div", null, "er-picker-row");
      const eventRow = element(list, "div", null, "er-picker-row");
      const groupButtons = new Map();

      function renderPickerEvents() {
        const query = normalizeSearch(searchText.trim());
        for (const [group, pill] of groupButtons) {
          const active = !query && group === selectedGroup;
          pill.classList.toggle("active", active);
          pill.setAttribute("aria-pressed", String(active));
        }
        const items = query ? sections.filter((item) =>
          [item.title, item.group, ...item.entries.flatMap((table) => {
            const label = window.ErLabels?.tables?.[table.key];
            return [
              tableDisplayName(table),
              titleText(table.label),
              label?.title,
              label?.help,
              isAdvMode() ? table.key : "",
            ];
          })].some((text) => normalizeSearch(text).includes(query))) : groups.get(selectedGroup);
        eventRow.replaceChildren();
        eventRow.scrollLeft = 0;
        for (const item of items) sectionButton(eventRow, item, true);
        if (!items.length) element(eventRow, "span", "Không tìm thấy bảng quà phù hợp.");
      }

      for (const group of groups.keys()) {
        const pill = button(groupRow, group, () => {
          selectedGroup = group;
          search.value = searchText = "";
          renderPickerEvents();
        });
        pill.className = "nav-btn";
        groupButtons.set(group, pill);
      }
      search.addEventListener("input", () => {
        searchText = search.value;
        renderPickerEvents();
      });
      renderPickerEvents();

      if (!section) {
        const overview = element(editor, "div", null, "er-overview");
        element(overview, "h2", phase ? `Bảng quà của ${phase.eventName || "sự kiện"}` : "Quà Sự Kiện").tabIndex = -1;
        for (const [group, items] of groups) {
          const overviewGroup = element(overview, "section", null, "er-card");
          element(overviewGroup, "h3", group, "er-group");
          const grid = element(overviewGroup, "div", null, "er-overview-grid");
          for (const item of items) sectionButton(grid, item, false);
        }
        syncStickyOffsets();
        return;
      }

      function close() {
        selectedKey = undefined;
        render();
        editor.querySelector(".er-overview h2")?.focus();
      }

      const { entries, scene, title } = section;
      const values = Object.create(null);
      for (const table of entries) {
        if (!drafts.has(table.key)) drafts.set(table.key, { value: cloneDraft(table.value) });
        Object.defineProperty(values, table.key, {
          enumerable: true,
          get: () => drafts.get(table.key)?.value,
          set: (value) => { drafts.get(table.key).value = value; },
        });
      }
      const dirty = entries.some((table) => !equal(table.value, values[table.key]));
      const header = element(editor, "div", null, "er-bar er-header");
      element(header, "h2", title);
      element(header, "code", entries.map((table) => table.key).join(", "), "er-tech-key");
      button(header, "Lưu", () => confirmChanges(entries, false), "btn-primary").disabled = !dirty;
      button(header, "Hoàn tác", () => {
        entries.forEach((table) => drafts.delete(table.key));
        render();
      }).disabled = !dirty;
      button(header, phase ? "Đặt lại bảng này" : "Về mặc định", () => confirmChanges(entries, true));

      if (scene) {
        const board = element(editor, "div", null, "er-board");
        const requested = new Set();
        let refreshQueued = false;

        function refreshScene() {
          if (!board.isConnected) return;
          const active = document.activeElement;
          if (modal?.open || pickerDialog.open || document.querySelector("dialog[open]") ||
              (board.contains(active) && active?.matches("input, textarea, select, [contenteditable]:not([contenteditable='false'])"))) {
            setTimeout(refreshScene, 100);
            return;
          }
          render();
        }

        function sceneReward(reward) {
          const type = Number(reward.ResourceTypeSub);
          const model = Number(reward.ModelId);
          const key = `${type}:${model}`;
          const item = catalogItems.get(key);
          if (item) return { ...reward, ...item };
          if (!requested.has(key)) {
            requested.add(key);
            lookupCatalogItem(type, model, key).then((resolved) => {
              if (!resolved || refreshQueued || !board.isConnected) return;
              refreshQueued = true;
              setTimeout(refreshScene, 0);
            });
          }
          return reward;
        }

        scene.render(board, {
          values,
          tile,
          openItem,
          pickItem,
          close,
          asset: (p) => resolveAssetUrl(p),
          visual: (reward) => resolveRewardVisual(sceneReward(reward)),
          name: (reward) => rewardDisplayName(sceneReward(reward)),
          changed: () => queueMicrotask(() => {
            if (board.isConnected) render();
          }),
        });
      } else {
        window.ErKit.installStyles({ asset: resolveAssetUrl });
        const game = element(editor, "section", null, "er-game");
        const background = section.group === "Đăng nhập" ? "xshd_28.jpg" :
          section.group === "Quay thưởng" ? "xshd_111.jpg" : "xshd_37.jpg";
        for (const [name, file] of [
          ["bg", background], ["panel", "xshd_3.png"], ["line", "c_19.png"],
          ["close", "c_15.png"], ["button", "c_78.png"], ["button-active", "c_76.png"],
        ]) {
          game.style.setProperty(`--er-game-${name}`, `url("${resolveAssetUrl(`/public/res/ui/${file}`)}")`);
        }
        const bar = element(game, "div", null, "er-game-bar");
        element(bar, "h2", `${phase ? (phase.phaseLabel || "Quà Đợt") : "Sự Kiện Chung"} - ${title}`, "er-game-title");
        button(bar, null, close, "er-game-close").setAttribute("aria-label", "Đóng và về tổng quan");
        if (section.help) element(game, "p", section.help, "er-game-help er-kit-outline");
        renderTable(game, entries[0]);
      }

      const stickyActions = element(editor, "div", null, "er-sticky-actions");
      button(stickyActions, "Lưu", () => confirmChanges(entries, false), "btn-primary").disabled = !dirty;
      button(stickyActions, "Hoàn tác", () => {
        entries.forEach((table) => drafts.delete(table.key));
        render();
      }).disabled = !dirty;
      button(stickyActions, phase ? "Đặt lại bảng này" : "Về mặc định", () => confirmChanges(entries, true));
      button(stickyActions, phase ? "Thoát về quà chung" : "Thoát", phase ? exitPhaseMode : close);
      syncStickyOffsets();
    }

    async function reload() {
      if (!tables) {
        if (loading) {
          pendingReload = true;
          return;
        }
        return load();
      }
      try {
        const phase = getPhaseContext();
        const phaseId = phase?.eventId ?? null;
        const serverId = phase ? phaseServerId(phase) : erSrv();
        const result = await fetchRewardData(phase, serverId);
        const curPhaseId = getPhaseContext()?.eventId ?? null;
        if (curPhaseId !== phaseId) return;
        if (!phase && serverId !== erSrv()) return;
        const contextChanged = phaseId !== loadedPhaseId || serverId !== loadedServerId;
        if (contextChanged) {
          drafts.clear();
          loadedServerId = serverId;
          loadedPhaseId = phaseId;
          selectedKey = undefined;
          selectedGroup = undefined;
          searchText = "";
        }
        const nextTables = Array.isArray(result?.tables) ? result.tables : [];
        if (!contextChanged) {
          for (const table of tables) {
            const draft = drafts.get(table.key);
            if (!draft) continue;
            if (equal(draft.value, table.value)) {
              drafts.delete(table.key);
            } else {
              const fresh = nextTables.find((entry) => entry.key === table.key);
              if (fresh && equal(fresh.value, table.value)) fresh.value = table.value;
            }
          }
        }
        tables = nextTables;
        schedules = phase ? [] : (result?.schedules ?? []);
        if (phase && tables.length && !tables.some((entry) => entry.key === selectedKey)) {
          selectedKey = tables[0].key;
        }
        render();
      } catch (error) {
        toast(error.message, "err");
      }
    }

    return { load, reload };
  };
})();
