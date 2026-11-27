import UIHelper from "../utils/UIHelper.js";

const format = (value) => Number(value || 0).toLocaleString("vi-VN");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, action, className = "inu-button") {
  const node = element("button", text, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

const QUALITY_COLORS = {
  1: "#888888", // Trắng
  2: "#2ecc71", // Xanh lá
  3: "#3498db", // Xanh dương
  4: "#e67e22", // Cam
  5: "#e74c3c", // Đỏ
  6: "#9b59b6", // Tím
};

const QUALITY_NAMES = {
  1: "Trắng",
  2: "Xanh",
  3: "Lam",
  4: "Cam",
  5: "Đỏ",
  6: "Tím",
};

export class FormationScene {
  constructor({
    uiLayer,
    modalLayer,
    userData,
    assetManager,
    audioManager,
    spineManager,
    mockServer,
    onNavigate,
    showToast,
  }) {
    Object.assign(this, {
      uiLayer,
      modalLayer,
      userData,
      assetManager,
      audioManager,
      spineManager,
      mockServer,
      onNavigate,
      showToast,
    });
    this.destroyed = false;
    this.root = null;
    this.selectedSlotIndex = null;
    this.heroSelector = null;
    this.totalPowerEl = null;
  }

  async init() {
    const player = this.userData.player || {};
    const lineup = this.userData.lineup || [];
    const heroes = this.userData.heroes || [];

    this.root = element("section", null, "inu-formation");
    this.root.innerHTML = `
      <style>
        .inu-formation {
          position:absolute; inset:0; overflow:auto; color:#f8ecd6;
          background:radial-gradient(ellipse at 50% 45%,#66503b 0,#29202a 48%,#100f18 100%);
          display:flex; flex-direction:column; font-family:Arial,sans-serif;
        }
        .inu-formation * { box-sizing:border-box; }
        .inu-formation-top {
          display:flex; align-items:center; gap:12px;
          padding:12px 16px;
          background:linear-gradient(#17121ee8,#251d25cf);
          border-bottom:1px solid #b08a4d;
          flex-wrap:wrap;
        }
        .inu-formation-title { font-size:20px; font-weight:bold; color:#ffe0a0; }
        .inu-total-power {
          margin-left:auto; font-size:24px; font-weight:bold; color:#ffd36c;
          text-shadow:0 0 8px #ffd36c, 0 0 16px #e67e22;
        }
        .inu-formation-grid {
          flex:1; display:flex; flex-direction:column; gap:16px;
          padding:20px; align-items:center; justify-content:center;
        }
        .inu-row-label {
          font-size:14px; color:#d4af37; font-weight:bold; text-transform:uppercase;
          letter-spacing:1px; text-shadow:0 1px 2px #000;
        }
        .inu-formation-row {
          display:flex; gap:16px; justify-content:center; flex-wrap:wrap;
        }
        .inu-slot {
          position:relative; width:140px; height:180px;
          border:2px solid #715840; border-radius:10px;
          background:#160f19; cursor:pointer;
          transition:transform 0.15s, box-shadow 0.15s, border-color 0.15s;
          display:flex; flex-direction:column; align-items:center;
        }
        .inu-slot:hover { transform:translateY(-4px); box-shadow:0 8px 24px rgba(0,0,0,0.5); }
        .inu-slot.has-hero { border-color:#d4af37; }
        .inu-slot.selected { border-color:#2ecc71; box-shadow:0 0 0 2px #2ecc71, 0 8px 24px rgba(0,0,0,0.5); }
        .inu-slot.empty { border-style:dashed; border-color:#5a4a3a; opacity:0.7; }
        .inu-slot.empty:hover { opacity:1; border-color:#d4af37; }
        .inu-slot-portrait { width:100%; height:120px; object-fit:cover; border-radius:8px 8px 0 0; }
        .inu-slot-info { padding:6px 8px; text-align:center; width:100%; }
        .inu-slot-name { font-weight:bold; font-size:13px; color:#fff1ce; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .inu-slot-meta { font-size:11px; color:#c9b79d; margin-top:2px; }
        .inu-slot-power { font-size:12px; color:#ffd36c; font-weight:bold; margin-top:2px; }
        .inu-slot-empty { display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:#8a7a6a; }
        .inu-slot-empty .plus { font-size:36px; font-weight:bold; color:#d4af37; line-height:1; }
        .inu-slot-empty .text { font-size:12px; margin-top:4px; }
        .inu-slot-remove {
          position:absolute; top:4px; right:4px; width:24px; height:24px;
          border-radius:50%; background:rgba(0,0,0,0.7); border:1px solid #e74c3c;
          color:#e74c3c; font-size:16px; line-height:22px; text-align:center;
          cursor:pointer; display:none; opacity:0; transition:opacity 0.15s;
        }
        .inu-slot.has-hero:hover .inu-slot-remove { display:block; opacity:1; }
        .inu-slot-remove:hover { background:#e74c3c; color:#fff; }
        .inu-quality-frame { position:absolute; inset:0; border-radius:10px; pointer-events:none; box-shadow:inset 0 0 0 2px currentColor; }
        .inu-hero-selector {
          padding:0 16px 16px; border-top:1px solid #987340;
          background:linear-gradient(#100f18,#1a151f);
        }
        .inu-selector-label { font-size:13px; color:#d4af37; margin-bottom:8px; font-weight:bold; }
        .inu-selector-list {
          display:flex; gap:10px; overflow-x:auto; padding-bottom:8px;
          scrollbar-width:thin; scrollbar-color:#d4af37 #1a151f;
        }
        .inu-selector-list::-webkit-scrollbar { height:6px; }
        .inu-selector-list::-webkit-scrollbar-track { background:#1a151f; }
        .inu-selector-list::-webkit-scrollbar-thumb { background:#d4af37; border-radius:3px; }
        .inu-hero-card {
          flex:0 0 auto; width:90px; height:130px;
          border:2px solid #715840; border-radius:8px;
          background:#160f19; cursor:pointer;
          transition:transform 0.15s, border-color 0.15s;
          display:flex; flex-direction:column; align-items:center;
        }
        .inu-hero-card:hover { transform:translateY(-3px); border-color:#d4af37; }
        .inu-hero-card.selected { border-color:#2ecc71; box-shadow:0 0 0 2px #2ecc71; }
        .inu-hero-card-portrait { width:100%; height:90px; object-fit:cover; border-radius:6px 6px 0 0; }
        .inu-hero-card-name { font-size:11px; font-weight:bold; color:#fff1ce; text-align:center; padding:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; width:100%; }
        .inu-hero-card-meta { font-size:10px; color:#c9b79d; text-align:center; width:100%; }
        .inu-formation-actions { display:flex; justify-content:center; gap:12px; padding:16px; border-top:1px solid #987340; background:#17121edc; }
        .inu-button {
          border:1px solid #b98b4d; border-radius:7px; padding:10px 20px;
          color:#fff1d4; cursor:pointer;
          background:linear-gradient(#68503a,#34252a);
          font:inherit; font-weight:bold;
        }
        .inu-button:hover { filter:brightness(1.2); }
        .inu-button:disabled { opacity:.5; cursor:not-allowed; }
        .inu-button.primary { background:linear-gradient(#d4af37,#b8860b); border-color:#d4af37; color:#1a1018; }
        @media(max-width:600px) {
          .inu-slot { width:110px; height:150px; }
          .inu-hero-card { width:75px; height:110px; }
          .inu-formation-top { gap:8px; padding:10px; }
          .inu-total-power { font-size:18px; }
        }
      </style>
    `;

    // Top bar
    const top = element("div", null, "inu-formation-top");
    top.append(
      button("← Quay lại", () => this.onNavigate("home"), "inu-button"),
      element("div", "Trận Pháp Đội Hình", "inu-formation-title"),
      element("div", `Tổng Lực Chiến: <span id="total-power">${format(this.calculateTotalPower(lineup, heroes))}</span>`, "inu-total-power"),
    );
    this.totalPowerEl = top.querySelector("#total-power");

    // Formation grid
    const grid = element("div", null, "inu-formation-grid");
    
    // Front row (positions 0,1,2)
    const frontRow = element("div", null, "inu-formation-row");
    frontRow.prepend(element("div", "Hàng Trước (Tiền Quân)", "inu-row-label"));
    for (let i = 0; i < 3; i++) {
      frontRow.appendChild(this.createSlot(i, lineup, heroes));
    }
    
    // Back row (positions 3,4,5)
    const backRow = element("div", null, "inu-formation-row");
    backRow.prepend(element("div", "Hàng Sau (Hậu Quân)", "inu-row-label"));
    for (let i = 3; i < 6; i++) {
      backRow.appendChild(this.createSlot(i, lineup, heroes));
    }
    
    grid.append(frontRow, backRow);

    // Hero selector
    const selector = element("div", null, "inu-hero-selector");
    selector.appendChild(element("div", "Danh Sách Tướng Chưa Xuất Trận", "inu-selector-label"));
    const list = element("div", null, "inu-selector-list");
    this.heroSelector = list;
    this.renderHeroSelector(list, lineup, heroes);
    selector.appendChild(list);

    // Actions
    const actions = element("div", null, "inu-formation-actions");
    actions.append(
      button("Lưu Đội Hình", () => this.saveFormation(lineup, heroes), "inu-button primary"),
    );

    this.root.append(top, grid, selector, actions);
    this.uiLayer.appendChild(this.root);
  }

  calculateTotalPower(lineup, heroes) {
    let total = 0;
    for (const slot of lineup) {
      const hero = heroes.find(h => h.id === slot.heroId);
      if (hero) total += Number(hero.power || 0);
    }
    return total;
  }

  createSlot(slotIndex, lineup, heroes) {
    const slotData = lineup.find(item => Number(item.slot) === slotIndex);
    const hero = slotData ? heroes.find(h => h.id === slotData.heroId) : null;
    const isFront = slotIndex < 3;
    const rowLabel = isFront ? "Tiền" : "Hậu";
    const posLabel = (slotIndex % 3) + 1;

    const slot = element("div", null, `inu-slot ${hero ? "has-hero" : "empty"}`);
    slot.dataset.slotIndex = slotIndex;

    if (hero) {
      const portraitPath = this.findImage(`xy_s_${hero.avatarId || "1004"}`);
      const portrait = element("img", null, "inu-slot-portrait");
      if (portraitPath) portrait.src = this.assetManager.resolveUrl(portraitPath);
      portrait.alt = hero.name;

      const qualityColor = QUALITY_COLORS[hero.quality] || "#d4af37";
      const qualityFrame = element("div", null, "inu-quality-frame");
      qualityFrame.style.color = qualityColor;

      const info = element("div", null, "inu-slot-info");
      info.append(
        element("div", hero.name, "inu-slot-name"),
        element("div", `Cấp ${hero.level || 1} · ${QUALITY_NAMES[hero.quality] || "Trắng"}`, "inu-slot-meta"),
        element("div", `Lực chiến: ${format(hero.power)}`, "inu-slot-power"),
      );

      const removeBtn = element("button", "×", "inu-slot-remove");
      removeBtn.type = "button";
      removeBtn.setAttribute("aria-label", `Tháo ${hero.name}`);
      removeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.removeHeroFromSlot(slotIndex, lineup, heroes);
      });

      slot.append(portrait, qualityFrame, info, removeBtn);
    } else {
      const empty = element("div", null, "inu-slot-empty");
      empty.append(
        element("span", "+", "plus"),
        element("span", `Trống (${rowLabel} ${posLabel})`, "text"),
      );
      slot.appendChild(empty);
    }

    slot.addEventListener("click", () => this.selectSlot(slotIndex, lineup, heroes));
    return slot;
  }

  selectSlot(slotIndex, lineup, heroes) {
    // Update visual selection
    this.root.querySelectorAll(".inu-slot").forEach(s => s.classList.remove("selected"));
    const slotEl = this.root.querySelector(`.inu-slot[data-slot-index="${slotIndex}"]`);
    if (slotEl) slotEl.classList.add("selected");
    this.selectedSlotIndex = slotIndex;

    // Update hero selector highlight
    this.renderHeroSelector(this.heroSelector, lineup, heroes);
  }

  renderHeroSelector(list, lineup, heroes) {
    const usedHeroIds = new Set(lineup.map(s => s.heroId).filter(Boolean));
    const availableHeroes = heroes.filter(h => !usedHeroIds.has(h.id));
    
    list.innerHTML = "";
    
    if (availableHeroes.length === 0) {
      list.appendChild(element("div", "Không có tướng nào khả dụng", { style: "color:#8a7a6a; padding:10px; width:100%; text-align:center;" }));
      return;
    }

    for (const hero of availableHeroes) {
      const isSelected = this.selectedSlotIndex !== null;
      const card = element("div", null, `inu-hero-card ${isSelected ? "" : ""}`);
      card.dataset.heroId = hero.id;

      const portraitPath = this.findImage(`xy_s_${hero.avatarId || "1004"}`);
      const portrait = element("img", null, "inu-hero-card-portrait");
      if (portraitPath) portrait.src = this.assetManager.resolveUrl(portraitPath);
      portrait.alt = hero.name;

      const qualityColor = QUALITY_COLORS[hero.quality] || "#d4af37";
      portrait.style.boxShadow = `inset 0 0 0 2px ${qualityColor}`;

      card.append(
        portrait,
        element("div", hero.name, "inu-hero-card-name"),
        element("div", `Lv.${hero.level || 1} · ${format(hero.power)}`, "inu-hero-card-meta"),
      );

      card.addEventListener("click", () => this.assignHeroToSlot(hero.id, lineup, heroes));
      list.appendChild(card);
    }
  }

  assignHeroToSlot(heroId, lineup, heroes) {
    if (this.selectedSlotIndex === null) {
      this.showToast("Vui lòng chọn một vị trí trận hình trước!", "warn");
      return;
    }

    const slotIndex = this.selectedSlotIndex;
    let slotData = lineup.find(item => Number(item.slot) === slotIndex);
    
    if (!slotData) {
      slotData = { slot: slotIndex, heroId };
      lineup.push(slotData);
    } else {
      slotData.heroId = heroId;
    }

    // Re-render
    this.refreshFormation(lineup, heroes);
    this.showToast(`Đã đặt ${heroes.find(h => h.id === heroId)?.name || "tướng"} vào vị trí ${slotIndex + 1}`, "success");
  }

  removeHeroFromSlot(slotIndex, lineup, heroes) {
    const slotData = lineup.find(item => Number(item.slot) === slotIndex);
    if (slotData) {
      const heroName = heroes.find(h => h.id === slotData.heroId)?.name || "tướng";
      slotData.heroId = null;
      this.refreshFormation(lineup, heroes);
      this.showToast(`Đã tháo ${heroName} khỏi vị trí ${slotIndex + 1}`, "info");
    }
  }

  refreshFormation(lineup, heroes) {
    // Re-render slots
    const grid = this.root.querySelector(".inu-formation-grid");
    const frontRow = grid.querySelector(".inu-formation-row");
    const backRow = grid.querySelectorAll(".inu-formation-row")[1];
    
    // Clear and rebuild front row (keep label)
    const frontLabel = frontRow.querySelector(".inu-row-label");
    frontRow.innerHTML = "";
    frontRow.appendChild(frontLabel);
    for (let i = 0; i < 3; i++) {
      frontRow.appendChild(this.createSlot(i, lineup, heroes));
    }
    
    // Clear and rebuild back row (keep label)
    const backLabel = backRow.querySelector(".inu-row-label");
    backRow.innerHTML = "";
    backRow.appendChild(backLabel);
    for (let i = 3; i < 6; i++) {
      backRow.appendChild(this.createSlot(i, lineup, heroes));
    }

    // Update total power
    const totalPower = this.calculateTotalPower(lineup, heroes);
    if (this.totalPowerEl) {
      this.totalPowerEl.textContent = format(totalPower);
    }

    // Re-render hero selector
    this.renderHeroSelector(this.heroSelector, lineup, heroes);
    
    // Clear selection
    this.selectedSlotIndex = null;
  }

  async saveFormation(lineup, heroes) {
    const btn = this.root.querySelector(".inu-button.primary");
    UIHelper.setButtonLoading(btn, true, "Đang lưu...");
    
    try {
      // Prepare lineup data for server
      const saveLineup = lineup
        .filter(s => s.heroId)
        .map(s => ({ slot: s.slot, heroId: s.heroId }));
      
      const result = await this.mockServer.send("Formation.Save", { lineup: saveLineup });
      
      if (result.success) {
        // Update userData
        this.userData.lineup = lineup;
        const totalPower = this.calculateTotalPower(lineup, heroes);
        if (this.userData.player) {
          this.userData.player.power = totalPower;
        }
        
        this.showToast("Lưu đội hình thành công!", "success");
        
        // Update total power display
        if (this.totalPowerEl) {
          this.totalPowerEl.textContent = format(totalPower);
        }
      } else {
        this.showToast(result.message || "Lưu thất bại", "error");
      }
    } catch (error) {
      this.showToast(error.message || "Lỗi kết nối", "error");
    } finally {
      UIHelper.setButtonLoading(btn, false, "Lưu Đội Hình");
    }
  }

  findImage(name) {
    return Object.keys(this.assetManager.manifest?.assets || {}).find((path) =>
      new RegExp(`^res/ui/${name}\\.(?:png|webp|jpe?g)$`, "i").test(path),
    );
  }

  destroy() {
    this.destroyed = true;
    this.root?.remove();
    this.root = null;
    this.heroSelector = null;
    this.totalPowerEl = null;
  }
}

export default FormationScene;
