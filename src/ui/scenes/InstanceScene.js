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

const CHAPTERS = [
  {
    id: 1,
    name: "Chương 1: Khuyển Dạ Xoa Xuất Thế",
    nodes: [
      { id: "1-1", name: "Ải 1-1: Rừng Thiêng Bị Phong Ấn", enemies: ["Yêu Sói", "Yêu Hổ", "Yêu Gấu"], recommendedPower: 500, rewards: ["Bạc 500", "EXP 200", "Mảnh Vũ Khí ★1"], stamina: 5, stars: 0, unlocked: true },
      { id: "1-2", name: "Ải 1-2: Trăm Mắt Yêu Quái", enemies: ["Quái Trăm Mắt", "Yêu Sói"], recommendedPower: 800, rewards: ["Bạc 800", "EXP 350", "Mảnh Áo Giáp ★1"], stamina: 5, stars: 0, unlocked: false },
      { id: "1-3", name: "Ải 1-3: Hang Yêu Hồ Ly", enemies: ["Hồ Ly Tinh", "Yêu Hồ"], recommendedPower: 1200, rewards: ["Bạc 1200", "EXP 500", "Đan EXP Nhỏ"], stamina: 5, stars: 0, unlocked: false },
      { id: "1-4", name: "Ải 1-4: Cổng Địa Ngục", enemies: ["Quỷ Nhỏ", "Quỷ Trung Cấp"], recommendedPower: 1800, rewards: ["Bạc 1800", "EXP 800", "Mảnh Trang Sức ★1"], stamina: 5, stars: 0, unlocked: false },
      { id: "1-5", name: "Ải 1-5: Boss Trăm Chân Ma Nữ", enemies: ["Trăm Chân Ma Nữ (Boss)", "Hồn Ma"], recommendedPower: 2500, rewards: ["Bạc 3000", "EXP 1500", "Mảnh Vũ Khí ★2", "Rương Bí Mật"], stamina: 5, stars: 0, unlocked: false, isBoss: true },
    ],
  },
  {
    id: 2,
    name: "Chương 2: Làng Của Kikyo & Ngọc Tứ Hồn",
    nodes: [
      { id: "2-1", name: "Ải 2-1: Làng Kikyo Bị Đe Dọa", enemies: ["Yêu Xà", "Yêu Nhện"], recommendedPower: 3500, rewards: ["Bạc 4000", "EXP 2000", "Mảnh Áo Giáp ★2"], stamina: 6, stars: 0, unlocked: false },
      { id: "2-2", name: "Ải 2-2: Ngọn Lửa Thiêng", enemies: ["Thần Lửa", "Yêu Hỏa"], recommendedPower: 4200, rewards: ["Bạc 5000", "EXP 2500", "Đan EXP Trung"], stamina: 6, stars: 0, unlocked: false },
      { id: "2-3", name: "Ải 2-3: Mảnh Ngọc Tứ Hồn", enemies: ["Bảo Vệ Ngọc", "Yêu Ma"], recommendedPower: 5000, rewards: ["Bạc 6000", "EXP 3000", "Mảnh Trang Sức ★2"], stamina: 6, stars: 0, unlocked: false },
      { id: "2-4", name: "Ải 2-4: Kẻ Cướp Ngọc", enemies: ["Kẻ Cướp Ngọc (Boss)", "Tay Sai"], recommendedPower: 6000, rewards: ["Bạc 8000", "EXP 4000", "Mảnh Vũ Khí ★3", "Rương Cao Cấp"], stamina: 6, stars: 0, unlocked: false, isBoss: true },
    ],
  },
  {
    id: 3,
    name: "Chương 3: Naraku & Lời Nguyền Gió",
    nodes: [
      { id: "3-1", name: "Ải 3-1: Lâu Đài Naraku", enemies: ["Phân Thân Naraku", "Yêu Quái"], recommendedPower: 8000, rewards: ["Bạc 10000", "EXP 5000", "Mảnh Áo Giáp ★3"], stamina: 8, stars: 0, unlocked: false },
      { id: "3-2", name: "Ải 3-2: Gió Nguyền", enemies: ["Quái Gió", "Hồn Đau Khổ"], recommendedPower: 9500, rewards: ["Bạc 12000", "EXP 6000", "Đan EXP Lớn"], stamina: 8, stars: 0, unlocked: false },
      { id: "3-3", name: "Ải 3-3: Tim Naraku", enemies: ["Tim Naraku", "Bảo Vệ"], recommendedPower: 11000, rewards: ["Bạc 15000", "EXP 8000", "Mảnh Trang Sức ★3"], stamina: 8, stars: 0, unlocked: false },
      { id: "3-4", name: "Ải 3-4: Chết Chóc Cuối Cùng", enemies: ["Naraku Thực Thể (Boss)", "Phân Thân"], recommendedPower: 13000, rewards: ["Bạc 20000", "EXP 10000", "Mảnh Vũ Khí ★4", "Rương Huyền Thoại"], stamina: 8, stars: 0, unlocked: false, isBoss: true },
      { id: "3-5", name: "Ải 3-5: Bình Yên Trở Lại", enemies: ["Hàn Băng", "Ánh Sáng"], recommendedPower: 15000, rewards: ["Bạc 25000", "EXP 15000", "Vũ Khí Huyền Thoại", "Áo Giáp Huyền Thoại"], stamina: 8, stars: 0, unlocked: false, isBoss: true },
    ],
  },
];

export class InstanceScene {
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
    onStartBattle,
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
      onStartBattle,
    });
    this.destroyed = false;
    this.root = null;
    this.currentChapterIndex = 0;
    this.chapterTabs = null;
    this.nodesContainer = null;
    this.staminaEl = null;
    this.modal = null;
  }

  async init() {
    const player = this.userData.player || {};

    this.root = element("section", null, "inu-instance");
    this.root.innerHTML = `
      <style>
        .inu-instance {
          position:absolute; inset:0; overflow:auto; color:#f8ecd6;
          background:radial-gradient(ellipse at 50% 45%,#66503b 0,#29202a 48%,#100f18 100%);
          display:flex; flex-direction:column; font-family:Arial,sans-serif;
        }
        .inu-instance * { box-sizing:border-box; }
        .inu-instance-top {
          display:flex; align-items:center; gap:12px; flex-wrap:wrap;
          padding:12px 16px;
          background:linear-gradient(#17121ee8,#251d25cf);
          border-bottom:1px solid #b08a4d;
        }
        .inu-instance-title { font-size:20px; font-weight:bold; color:#ffe0a0; }
        .inu-stamina {
          margin-left:auto; padding:6px 12px; background:#100d13a8; border:1px solid #765b41;
          border-radius:7px; font-weight:bold; color:#2ecc71; white-space:nowrap;
        }
        .inu-chapter-bar {
          display:flex; gap:8px; padding:10px 16px; overflow-x:auto;
          background:#1a151f; border-bottom:1px solid #987340;
          scrollbar-width:thin; scrollbar-color:#d4af37 #1a151f;
        }
        .inu-chapter-bar::-webkit-scrollbar { height:6px; }
        .inu-chapter-bar::-webkit-scrollbar-track { background:#1a151f; }
        .inu-chapter-bar::-webkit-scrollbar-thumb { background:#d4af37; border-radius:3px; }
        .inu-chapter-tab {
          flex:0 0 auto; padding:8px 16px; border:1px solid #715840; border-radius:6px;
          background:#160f19; color:#c9b79d; cursor:pointer; white-space:nowrap;
          transition:all 0.15s; font-size:13px;
        }
        .inu-chapter-tab:hover { border-color:#d4af37; color:#fff1ce; }
        .inu-chapter-tab.active { border-color:#d4af37; background:linear-gradient(#2a2028,#1a151f); color:#ffe0a0; font-weight:bold; }
        .inu-nodes-area { flex:1; padding:16px; overflow-y:auto; }
        .inu-node-card {
          display:flex; align-items:center; gap:16px; padding:14px;
          border:1px solid #715840; border-radius:10px;
          background:#160f19; margin-bottom:12px; cursor:pointer;
          transition:transform 0.15s, border-color 0.15s, box-shadow 0.15s;
        }
        .inu-node-card:hover { transform:translateX(4px); border-color:#d4af37; box-shadow:0 4px 16px rgba(0,0,0,0.4); }
        .inu-node-card.locked { opacity:0.5; cursor:not-allowed; pointer-events:none; }
        .inu-node-card.locked:hover { transform:none; border-color:#715840; box-shadow:none; }
        .inu-node-card.boss { border-color:#e67e22; background:linear-gradient(90deg,#160f19,#2a1a10); }
        .inu-node-card.boss:hover { border-color:#e74c3c; box-shadow:0 4px 16px rgba(230,126,34,0.3); }
        .inu-node-icon {
          flex:0 0 60px; width:60px; height:60px; border-radius:8px;
          background:linear-gradient(135deg,#2a2028,#1a151f); border:1px solid #5a4a3a;
          display:flex; align-items:center; justify-content:center; font-size:20px;
        }
        .inu-node-card.boss .inu-node-icon { background:linear-gradient(135deg,#3a2010,#1a151f); border-color:#e67e22; }
        .inu-node-info { flex:1; min-width:0; }
        .inu-node-name { font-weight:bold; font-size:15px; color:#fff1ce; margin-bottom:4px; }
        .inu-node-meta { display:flex; gap:16px; flex-wrap:wrap; font-size:12px; color:#c9b79d; }
        .inu-node-meta span { display:flex; align-items:center; gap:4px; }
        .inu-node-stars { display:flex; gap:2px; margin-top:6px; }
        .inu-star { width:16px; height:16px; background:url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23888"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14l-5-4.87 6.26-1.01L12 2z"/></svg>') center/contain no-repeat; }
        .inu-star.filled { background-image:url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23ffd36c"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14l-5-4.87 6.26-1.01L12 2z"/></svg>'); }
        .inu-node-lock { flex:0 0 40px; text-align:center; color:#888; font-size:20px; }
        .inu-node-arrow { flex:0 0 30px; text-align:center; color:#d4af37; font-size:18px; }
        .inu-node-card.locked .inu-node-arrow { display:none; }
        .inu-modal-overlay {
          position:fixed; inset:0; display:flex; align-items:center; justify-content:center;
          padding:16px; background:#000c; z-index:1000;
        }
        .inu-node-dialog {
          width:min(560px,100%); max-height:85vh; overflow:auto; padding:24px;
          background:#251d25; border:1px solid #c39a5b; border-radius:12px;
          box-shadow:0 16px 50px #000d; color:#f8ecd6;
        }
        .inu-node-dialog h2 { margin:0 0 16px; color:#ffe0a0; font-size:20px; }
        .inu-dialog-section { margin-bottom:16px; padding-bottom:16px; border-bottom:1px solid #3a3038; }
        .inu-dialog-section:last-of-type { border-bottom:none; margin-bottom:0; padding-bottom:0; }
        .inu-dialog-section h3 { margin:0 0 8px; font-size:14px; color:#d4af37; text-transform:uppercase; letter-spacing:0.5px; }
        .inu-enemy-list { display:flex; flex-wrap:wrap; gap:8px; }
        .inu-enemy-tag { padding:4px 10px; background:#1a151f; border:1px solid #5a4a3a; border-radius:12px; font-size:12px; color:#c9b79d; }
        .inu-reward-list { display:flex; flex-wrap:wrap; gap:8px; }
        .inu-reward-tag { padding:4px 10px; background:linear-gradient(#1a151f,#251d25); border:1px solid #d4af37; border-radius:12px; font-size:12px; color:#ffe0a0; }
        .inu-dialog-actions { display:flex; justify-content:flex-end; gap:10px; margin-top:16px; }
        .inu-button {
          border:1px solid #b98b4d; border-radius:7px; padding:10px 20px;
          color:#fff1d4; cursor:pointer;
          background:linear-gradient(#68503a,#34252a);
          font:inherit; font-weight:bold;
        }
        .inu-button:hover { filter:brightness(1.2); }
        .inu-button:disabled { opacity:.5; cursor:not-allowed; }
        .inu-button.primary { background:linear-gradient(#d4af37,#b8860b); border-color:#d4af37; color:#1a1018; }
        .inu-button.danger { background:linear-gradient(#c0392b,#8b2518); border-color:#e74c3c; }
        @media(max-width:600px) {
          .inu-instance-top { gap:8px; padding:10px; }
          .inu-node-card { flex-direction:column; align-items:flex-start; gap:10px; }
          .inu-node-icon { width:100%; height:80px; border-radius:8px 8px 0 0; }
          .inu-node-arrow { display:none; }
          .inu-chapter-tab { padding:6px 12px; font-size:12px; }
        }
      </style>
    `;

    // Top bar
    const top = element("div", null, "inu-instance-top");
    top.append(
      button("← Quay lại", () => this.onNavigate("home"), "inu-button"),
      element("div", "Phụ Bản Cốt Truyện", "inu-instance-title"),
      element("div", `Thể lực: <span id="stamina">${format(player.stamina)}/${format(player.maxStamina)}</span>`, "inu-stamina"),
    );
    this.staminaEl = top.querySelector("#stamina");

    // Chapter tabs
    const chapterBar = element("div", null, "inu-chapter-bar");
    this.chapterTabs = chapterBar;
    this.renderChapterTabs();

    // Nodes area
    const nodesArea = element("div", null, "inu-nodes-area");
    this.nodesContainer = nodesArea;
    this.renderNodes();

    this.root.append(top, chapterBar, nodesArea);
    this.uiLayer.appendChild(this.root);
  }

  renderChapterTabs() {
    this.chapterTabs.innerHTML = "";
    CHAPTERS.forEach((chapter, index) => {
      const tab = element("button", chapter.name, "inu-chapter-tab");
      tab.type = "button";
      if (index === this.currentChapterIndex) tab.classList.add("active");
      tab.addEventListener("click", () => this.switchChapter(index));
      this.chapterTabs.appendChild(tab);
    });
  }

  switchChapter(index) {
    this.currentChapterIndex = index;
    this.renderChapterTabs();
    this.renderNodes();
  }

  renderNodes() {
    const chapter = CHAPTERS[this.currentChapterIndex];
    this.nodesContainer.innerHTML = "";

    if (!chapter) return;

    chapter.nodes.forEach((node, nodeIndex) => {
      const card = element("div", null, `inu-node-card ${node.locked ? "locked" : ""} ${node.isBoss ? "boss" : ""}`);
      if (node.locked) card.style.pointerEvents = "none";

      // Icon
      const icon = element("div", node.isBoss ? "👑" : `${nodeIndex + 1}`, "inu-node-icon");

      // Info
      const info = element("div", null, "inu-node-info");
      const name = element("div", node.name, "inu-node-name");
      
      const meta = element("div", null, "inu-node-meta");
      meta.append(
        element("span", `⚔ ${format(node.recommendedPower)}`),
        element("span", `⚡ ${node.stamina}`),
      );

      // Stars
      const stars = element("div", null, "inu-node-stars");
      for (let i = 0; i < 3; i++) {
        stars.appendChild(element("div", null, `inu-star ${i < node.stars ? "filled" : ""}`));
      }

      info.append(name, meta, stars);

      // Lock icon or arrow
      const lockOrArrow = node.locked
        ? element("div", "🔒", "inu-node-lock")
        : element("div", "▶", "inu-node-arrow");

      card.append(icon, info, lockOrArrow);

      if (!node.locked) {
        card.addEventListener("click", () => this.showNodeDialog(node));
      }

      this.nodesContainer.appendChild(card);
    });
  }

  showNodeDialog(node) {
    this.closeModal();
    
    const overlay = element("div", null, "inu-modal-overlay");
    const dialog = element("section", null, "inu-node-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", node.name);

    // Enemies
    const enemiesSection = element("div", null, "inu-dialog-section");
    enemiesSection.append(
      element("h3", "Kẻ Địch"),
      element("div", null, "inu-enemy-list", ...node.enemies.map(e => element("span", e, "inu-enemy-tag"))),
    );

    // Recommended power
    const powerSection = element("div", null, "inu-dialog-section");
    powerSection.append(
      element("h3", "Lực Chiến Đề Xuất"),
      element("div", format(node.recommendedPower), { style: "font-size:20px; font-weight:bold; color:#ffd36c;" }),
    );

    // Rewards
    const rewardsSection = element("div", null, "inu-dialog-section");
    rewardsSection.append(
      element("h3", "Phần Thưởng"),
      element("div", null, "inu-reward-list", ...node.rewards.map(r => element("span", r, "inu-reward-tag"))),
    );

    // Actions
    const actions = element("div", null, "inu-dialog-actions");
    actions.append(
      button("Đóng", () => this.closeModal(), "inu-button"),
      button("Khiêu Chiến", () => this.startBattle(node), "inu-button primary"),
    );

    dialog.append(enemiesSection, powerSection, rewardsSection, actions);
    overlay.appendChild(dialog);
    
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) this.closeModal();
    });

    this.modalLayer.appendChild(overlay);
    this.modal = overlay;
  }

  async startBattle(node) {
    const player = this.userData.player || {};
    if ((player.stamina || 0) < node.stamina) {
      this.showToast("Không đủ thể lực!", "error");
      return;
    }

    const btn = this.modal.querySelector(".inu-button.primary");
    UIHelper.setButtonLoading(btn, true, "Đang vào trận...");

    try {
      const result = await this.mockServer.send("Instance.StartBattle", { nodeId: node.id });
      
      if (result.success) {
        this.closeModal();
        // Deduct stamina locally for immediate feedback
        if (this.userData.player) {
          this.userData.player.stamina = Math.max(0, (this.userData.player.stamina || 0) - node.stamina);
          if (this.staminaEl) {
            this.staminaEl.innerHTML = `Thể lực: <span>${format(this.userData.player.stamina)}/${format(this.userData.player.maxStamina)}</span>`;
          }
        }
        // Trigger battle scene transition
        if (this.onStartBattle) {
          this.onStartBattle(result.battleData || { nodeId: node.id, enemies: node.enemies });
        }
      } else {
        this.showToast(result.message || "Không thể bắt đầu chiến đấu", "error");
      }
    } catch (error) {
      this.showToast(error.message || "Lỗi kết nối", "error");
    } finally {
      UIHelper.setButtonLoading(btn, false, "Khiêu Chiến");
    }
  }

  closeModal() {
    this.modal?.remove();
    this.modal = null;
  }

  destroy() {
    this.destroyed = true;
    this.closeModal();
    this.root?.remove();
    this.root = null;
    this.chapterTabs = null;
    this.nodesContainer = null;
    this.staminaEl = null;
  }
}

export default InstanceScene;
