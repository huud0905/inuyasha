(() => {
  "use strict";

  window.ErScenes = window.ErScenes || [];

  const labels = {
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
    grant: "Quà thực nhận", GetResource: "Quà nhận", OutResource: "Quà nhận",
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
  const titleText = (text) => text.replace(/\s*\(uses _resource\(\)\)\s*$/, "");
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
      .er-visual,.er-modal{color:var(--text,#f2e1c4);color-scheme:dark}
      .er-visual .er-bar,.er-modal .er-bar{display:flex;align-items:center;flex-wrap:wrap;gap:.55rem}
      .er-visual .er-bar h2,.er-visual .er-bar h3,.er-modal h3{margin:0}
      .er-visual .er-bar h2,.er-visual .er-bar h3{flex:1;min-width:min(100%,12rem)}
      .er-visual .er-board{display:grid;gap:.75rem;margin-top:.85rem}
      .er-visual .er-card{
        min-width:0;padding:.85rem;border:1px solid #715334;border-radius:10px;
        background:radial-gradient(ellipse at 14% 0%,#513524 0%,transparent 68%),
          linear-gradient(145deg,#352519,#211915 78%);
        box-shadow:inset 0 0 0 2px #241910,0 2px 7px #0005
      }
      .er-visual .er-card h3,.er-modal h3{color:var(--gold,#edc577)}
      .er-visual .er-page{display:grid;gap:.65rem}
      .er-visual .er-items,.er-modal .er-items{display:flex;flex-wrap:wrap;align-items:flex-start;gap:.6rem}
      .er-visual .er-items{margin-top:.55rem}
      .er-visual .er-fields{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.5rem}
      .er-visual .er-section{display:block;margin-top:.7rem;color:#e7ca99}
      .er-visual .er-tile,.er-modal .er-tile{
        display:inline-flex;flex-direction:column;align-items:center;gap:.25rem;width:5.1rem;
        padding:.2rem;border:1px solid transparent;border-radius:7px;background:transparent;
        color:inherit;text-align:center;font:inherit;vertical-align:top
      }
      button.er-tile,button.er-field,.er-add{cursor:pointer}
      button.er-tile:hover .er-slot,button.er-tile:focus-visible .er-slot{filter:brightness(1.25)}
      .er-tile .er-slot{
        width:3.6rem;height:3.6rem;box-sizing:border-box;position:relative;display:grid;place-items:center;
        border:2px solid var(--er-quality,#bfb8ad);border-radius:8px;
        background:radial-gradient(#5d4b34,#211a17);box-shadow:inset 0 0 8px #0009,0 2px 4px #0008
      }
      .er-slot.q-gold{--er-quality:#ffd66b}.er-slot.q-red{--er-quality:#ed6065}
      .er-slot.q-orange{--er-quality:#f3a64c}.er-slot.q-purple{--er-quality:#c681f6}
      .er-slot.q-blue{--er-quality:#69bafa}.er-slot.q-green{--er-quality:#78ca64}
      .er-slot img{width:88%;height:88%;object-fit:contain}
      .er-count{position:absolute;right:1px;bottom:1px;max-width:100%;padding:0 .18rem;
        border-radius:3px;background:#17100ed9;color:#fff;font-size:.72rem;font-weight:700}
      .er-item-name{font-size:.78rem;line-height:1.2;overflow-wrap:anywhere}
      .er-visual .er-add{width:3.6rem;height:3.6rem;margin:.2rem 0;
        border:1px dashed #bd955b;border-radius:8px;background:#251d19;color:#edc577;font-size:1.65rem}
      .er-visual .er-field{padding:.2rem .4rem;border:1px solid #84633d;border-radius:5px;
        background:var(--bg-chip,#32261c);color:inherit;font:inherit}
      .er-before{display:block;color:#ffd391;font-size:.75rem;font-weight:400;overflow-wrap:anywhere}
      .er-visual .er-edited,.er-modal .er-edited{border-color:#ffc56e;background:#70472255}
      .er-visual .er-danger,.er-modal .er-danger{color:#ffc2ba;background:var(--danger-soft,#542d29)}
      dialog.er-modal{box-sizing:border-box;width:min(37rem,calc(100% - 1.5rem));max-height:85vh;
        overflow:auto;padding:1rem;border:1px solid var(--border,#715334);border-radius:12px;
        background:var(--bg-modal,#2c221b)}
      dialog.er-modal::backdrop{background:#0009}
      .er-modal form,.er-modal .er-summary{display:grid;gap:.65rem;margin:.65rem 0}
      .er-modal label{display:grid;gap:.25rem}
      .er-modal input{box-sizing:border-box;width:100%;padding:.5rem;border:1px solid var(--border,#715334);
        border-radius:6px;background:var(--bg-chip,#32261c);color:inherit}
      .er-modal .er-large{align-items:center;margin:.7rem 0}
      .er-modal .er-large .er-tile{width:8rem}
      .er-modal .er-large .er-slot{width:6rem;height:6rem}
      .er-modal .er-change{padding:.55rem;border-bottom:1px solid var(--border,#715334)}
      .er-modal .er-change strong{display:block;margin-bottom:.35rem}
      .er-modal .er-arrow{color:var(--gold,#edc577)}
    `, null).id = "er-visual-style";
  }

  window.initEventRewardEditor = function initEventRewardEditor(deps) {
    const {
      api, toast, withBusyButton, createVisualGiftPicker, loadCatalogItemsByKind,
      getVisualCurrencies, resolveRewardVisual, rewardDisplayName, resolveAssetUrl,
      qualityBorderClass, listEl: list, editorEl: editor, dialogEl: pickerDialog, pickerEl,
    } = deps;
    const drafts = new Map();
    const origins = new WeakMap();
    const catalog = new Map();
    const catalogItems = new Map();
    let tables;
    let selectedKey;
    let loading = false;
    let saving = false;
    let modal;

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

    async function load() {
      if (tables || loading) return;
      loading = true;
      list.textContent = "Đang tải quà sự kiện…";
      try {
        const result = await api("events/rewards");
        tables = result.tables;
        selectedKey = tables[0]?.key;
        installStyles();
        editor.classList.add("er-visual");
        render();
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

    function tile(reward, count, onClick) {
      const el = element(null, onClick ? "button" : "div", null, "er-tile");
      if (onClick) {
        el.type = "button";
        el.addEventListener("click", onClick);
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
      const el = tile(item.reward, item.count, () => openItem({ ...item, ...popup, odds }));
      if (odds) element(el, "span", `Tỉ lệ ${odds.percent}%`, "er-item-name");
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
          const tiles = element(parent, "div", null, "er-items");
          value.forEach((row, i) => {
            itemTile(tiles, entry(row), entry(origins.get(row)), {
              apply: (reward, count) => writeEntry(row, reward, count),
              remove: () => value.splice(i, 1),
            });
          });
          addTile(tiles, () => pickItem((item) => {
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
              el.prepend(tile(cost.reward, null));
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
        if (!keys.length && !map && fallback?.[0] !== undefined) {
          button(parent, "+ Thêm bậc", () => {
            rows.push(structuredClone(fallback[0]));
            render();
          });
        }
        for (const key of keys) {
          const row = rows[key];
          if (hidden(key)) continue;
          const previous = object(row) ? origins.get(row) : map ? before?.[key] : oldRows.get(Number(key));
          const canDelete = !map && !isPool(row);
          const remove = canDelete ? () => rows.splice(Number(key), 1) : null;
          const card = element(parent, "article", null, "er-card");
          const header = element(card, "div", null, "er-bar");
          const page = Array.isArray(row) && !isItemList(row, key, fallback?.[key], tableKey);
          const [title, ...titleKeys] = page ? [`Trang ${Number(key) + 1}`] : heading(tableKey, row, key, map);
          const h3 = element(header, "h3");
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
          if (!map) {
            button(header, "Thêm bậc", () => {
              rows.splice(Number(key) + 1, 0, structuredClone(row));
              render();
            });
            if (remove && !(typeof row === "string" && wheel(tableKey))) {
              button(header, "Xóa bậc", () => {
                remove();
                render();
              }, "er-danger");
            }
          }
          const content = page ? element(card, "div", null, "er-page") : card;
          showValue(content, rows, key, previous, fallback?.[key] ?? (!map ? fallback?.[0] : undefined), {
            skip: titleKeys,
            remove,
            odds: oddsFor(row, previous, total),
            mapRow: map,
          });
        }
      }

      if (Array.isArray(root.value) && !isItemList(root.value, "value", table.defaultValue, tableKey)) {
        showRows(board, root.value, table.value, table.defaultValue, false);
      } else if (object(root.value) && !Array.isArray(root.value) && !isEntry(root.value) &&
          !isPool(root.value) && Object.keys(root.value).some((key) => /^\d+(?::\d+)?$/.test(key))) {
        showRows(board, root.value, table.value, table.defaultValue, true);
      } else {
        showValue(element(board, "article", null, "er-card"), root, "value", table.value, table.defaultValue);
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

      visit(before, after, titleText(table.label), "value");
      if (!result.length && !equal(before, after)) {
        append(titleText(table.label), "Trước khi sửa", "Đã thay đổi");
      }
      return result;
    }

    function confirmChanges(entries, reset) {
      const pending = entries.filter((table) => reset
        ? table.overridden || !equal(table.value, table.defaultValue)
        : !equal(table.value, drafts.get(table.key).value));
      if (!pending.length && !reset) return;
      const dialog = openDialog(reset ? "Về mặc định?" : "Xác nhận lưu");
      if (reset) element(dialog, "p", "Quà sẽ trở về mặc định trên tất cả cụm. Các thay đổi chưa lưu trong mục này sẽ bị bỏ.");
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
      const actions = element(dialog, "div", null, "er-bar");
      const confirm = button(actions, reset ? "Xác nhận về mặc định" : "Xác nhận lưu", () => {
        if (saving) return;
        if (!pending.length) {
          entries.forEach((table) => drafts.delete(table.key));
          dialog.close();
          render();
          return;
        }

        saving = true;
        dialog.addEventListener("cancel", preventCancel);
        withBusyButton(confirm, reset ? "Đang khôi phục…" : "Đang lưu…", async () => {
          const errors = [];
          for (const table of pending) {
            try {
              const body = reset ? { key: table.key, reset: true } :
                { key: table.key, value: drafts.get(table.key).value };
              const result = await api("events/rewards", { method: "POST", body });
              if (!result.table) throw new Error("Chưa nhận được bảng quà.");
              tables[tables.findIndex((entry) => entry.key === table.key)] = result.table;
              drafts.delete(table.key);
              if (result._syncedClusters < result._totalClusters) {
                errors.push(`${titleText(table.label)} đã đồng bộ ${result._syncedClusters}/${result._totalClusters} cụm.`);
              }
            } catch (error) {
              errors.push(`${titleText(table.label)}: ${error.message}`);
            }
          }
          if (reset) entries.filter((table) => !pending.includes(table)).forEach((table) => drafts.delete(table.key));
          saving = false;
          dialog.removeEventListener("cancel", preventCancel);
          dialog.close();
          render();
          if (errors.length) errors.forEach((message) => toast(message, "err"));
          else toast(reset ? "Đã khôi phục quà mặc định." : "Đã lưu quà sự kiện.");
        });
      }, "btn-primary");
      button(actions, "Đóng", () => { if (!saving) dialog.close(); });

      function preventCancel(event) {
        event.preventDefault();
      }

      dialog.showModal();
    }

    function render() {
      list.replaceChildren();
      editor.replaceChildren();
      const sections = [];
      const seen = new Set();
      for (const table of tables) {
        const scene = window.ErScenes.find((entry) => entry.keys.includes(table.key));
        if (scene && seen.has(scene)) continue;
        if (scene) seen.add(scene);
        sections.push({
          title: scene?.title ?? window.ErLabels?.tables?.[table.key]?.title ?? titleText(table.label),
          help: scene ? undefined : window.ErLabels?.tables?.[table.key]?.help,
          group: table.group,
          scene,
          entries: scene ? scene.keys.map((key) => tables.find((entry) => entry.key === key)).filter(Boolean) : [table],
        });
      }
      const section = sections.find(({ entries }) => entries.some((table) => table.key === selectedKey));
      if (!section) {
        editor.textContent = "Chưa có bảng quà sự kiện.";
        return;
      }
      const groups = new Map();
      for (const item of sections) {
        if (!groups.has(item.group)) groups.set(item.group, []);
        groups.get(item.group).push(item);
      }
      for (const [group, items] of groups) {
        element(list, "h3", group, "er-group");
        for (const item of items) {
          const tab = button(list, item.title, () => {
            selectedKey = item.entries[0].key;
            render();
          });
          tab.className = `nav-btn${item === section ? " active" : ""}`;
          tab.setAttribute("aria-pressed", String(item === section));
          if (item.help) tab.title = item.help;
          const dirty = item.entries.some((table) => drafts.has(table.key) &&
            !equal(drafts.get(table.key).value, table.value));
          if (dirty || item.entries.some((table) => table.overridden)) {
            element(tab, "span", dirty ? "Chưa lưu" : "Đã sửa", "badge warn");
          }
        }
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
      const header = element(editor, "div", null, "er-bar");
      element(header, "h2", title);
      button(header, "Lưu", () => confirmChanges(entries, false), "btn-primary").disabled = !dirty;
      button(header, "Hoàn tác", () => {
        entries.forEach((table) => drafts.delete(table.key));
        render();
      }).disabled = !dirty;
      button(header, "Về mặc định", () => confirmChanges(entries, true));
      if (section.help) element(editor, "p", section.help);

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
          asset: (p) => resolveAssetUrl(p),
          visual: (reward) => resolveRewardVisual(sceneReward(reward)),
          name: (reward) => rewardDisplayName(sceneReward(reward)),
          changed: () => queueMicrotask(() => {
            if (board.isConnected) render();
          }),
        });
      } else {
        renderTable(editor, entries[0]);
      }
    }

    return { load };
  };
})();
