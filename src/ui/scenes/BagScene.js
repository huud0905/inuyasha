import { UIHelper } from "../utils/UIHelper.js";

const format = (value) => Number(value || 0).toLocaleString("vi-VN");

export class BagScene {
  constructor({
    uiLayer,
    modalLayer,
    userData,
    assetManager,
    audioManager,
    mockServer,
    onNavigate,
    onBack,
    showToast,
  }) {
    Object.assign(this, {
      uiLayer,
      modalLayer,
      userData,
      assetManager,
      audioManager,
      mockServer,
      onNavigate,
      onBack,
      showToast,
    });
    this.destroyed = false;
    this.root = null;
    this.currentTab = "all"; // 'all' | 'consume' | 'equip'
    this.selectedItem = null;
    this.items = [];
    this.equips = [];
  }

  async init() {
    await this.fetchBagData();
    this.render();
    const bgmPath = Object.keys(this.assetManager.manifest?.assets || {}).find((p) =>
      /res\/music\/101\.mp3$/i.test(p)
    );
    if (bgmPath) this.audioManager.playBGM(bgmPath);
  }

  async fetchBagData() {
    try {
      const res = await this.mockServer.send("Bag.GetList");
      if (res.code === 0) {
        this.items = res.data.items || [];
        this.equips = res.data.equips || [];
      } else {
        this.showToast(res.msg || "Không tải được túi đồ", "error");
      }
    } catch (e) {
      this.showToast("Lỗi kết nối khi tải túi đồ", "error");
    }
  }

  render() {
    if (this.destroyed) return;
    if (this.root) this.root.remove();

    this.root = UIHelper.createElement("section", { class: "inu-bag-scene" });
    this.root.innerHTML = `
      <style>
        .inu-bag-scene {
          position: absolute; inset: 0; color: #f8ecd6;
          background: radial-gradient(ellipse at 50% 45%, #584230 0, #221a22 50%, #0d0c12 100%);
          display: flex; flex-direction: column; font-family: Arial, sans-serif;
          user-select: none; box-sizing: border-box;
        }
        .inu-bag-scene * { box-sizing: border-box; }
        .inu-bag-header {
          display: flex; align-items: center; justify-content: space-between;
          padding: 14px 20px; background: linear-gradient(#17121ee8, #201820dd);
          border-bottom: 1px solid #b08a4d;
        }
        .inu-bag-title { font-size: 20px; font-weight: bold; color: #ffe0a0; text-shadow: 0 2px 4px #000; }
        .inu-res-bar { display: flex; gap: 15px; font-size: 14px; }
        .inu-res-item { background: #100d13a8; border: 1px solid #765b41; padding: 5px 10px; border-radius: 6px; }
        
        .inu-bag-body {
          flex: 1; display: flex; overflow: hidden; padding: 15px; gap: 15px;
        }
        .inu-bag-left {
          flex: 2; display: flex; flex-direction: column; background: rgba(18, 14, 22, 0.75);
          border: 1px solid #7c5e42; border-radius: 10px; overflow: hidden;
        }
        .inu-bag-tabs {
          display: flex; border-bottom: 1px solid #7c5e42; background: #16111a;
        }
        .inu-tab-btn {
          flex: 1; padding: 12px; background: none; border: none; color: #caa980;
          font-weight: bold; cursor: pointer; text-align: center; font-size: 14px;
        }
        .inu-tab-btn.active { color: #fff; background: #322524; border-bottom: 3px solid #e2b15c; }
        
        .inu-bag-grid {
          flex: 1; overflow-y: auto; padding: 12px;
          display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 10px; align-content: start;
        }
        .inu-grid-slot {
          aspect-ratio: 1; background: #100c14; border: 2px solid #5d4632; border-radius: 8px;
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          position: relative; cursor: pointer; transition: all 0.15s;
        }
        .inu-grid-slot:hover { border-color: #dca353; transform: scale(1.03); }
        .inu-grid-slot.selected { border-color: #ffd700; background: #2c2120; box-shadow: 0 0 8px rgba(255,215,0,0.4); }
        .inu-slot-count {
          position: absolute; bottom: 2px; right: 4px; font-size: 11px;
          color: #fff; background: rgba(0,0,0,0.7); padding: 1px 4px; border-radius: 4px;
        }
        .inu-slot-icon { font-size: 26px; }

        .inu-bag-right {
          flex: 1; background: rgba(18, 14, 22, 0.85); border: 1px solid #7c5e42;
          border-radius: 10px; padding: 20px; display: flex; flex-direction: column; justify-content: space-between;
        }
        .inu-detail-info h3 { margin: 0 0 10px 0; color: #ffd700; font-size: 18px; }
        .inu-detail-desc { color: #c9b79d; font-size: 14px; margin-bottom: 15px; line-height: 1.4; }
        .inu-detail-stats { background: #120d16; padding: 10px; border-radius: 6px; border: 1px solid #4a3828; margin-bottom: 15px; font-size: 13px; }
        
        .inu-button {
          border: 1px solid #b98b4d; border-radius: 7px; padding: 10px 16px;
          color: #fff1d4; cursor: pointer; background: linear-gradient(#68503a, #34252a);
          font: inherit; font-weight: bold; text-align: center;
        }
        .inu-button:hover { filter: brightness(1.2); }
      </style>
    `;

    const player = this.userData.player || {};

    // Header
    const header = UIHelper.createElement("div", { class: "inu-bag-header" }, [
      UIHelper.createElement("button", { class: "inu-button", onclick: () => this.onBack() }, "Quay Lại"),
      UIHelper.createElement("div", { class: "inu-bag-title" }, "Kho Đồ & Trang Bị"),
      UIHelper.createElement("div", { class: "inu-res-bar" }, [
        UIHelper.createElement("div", { class: "inu-res-item" }, `Bạc: ${format(player.coin)}`),
        UIHelper.createElement("div", { class: "inu-res-item" }, `KNB: ${format(player.gold)}`),
      ]),
    ]);

    // Body
    const body = UIHelper.createElement("div", { class: "inu-bag-body" });

    // Left Panel (Tabs & Grid)
    const leftPanel = UIHelper.createElement("div", { class: "inu-bag-left" });
    const tabsContainer = UIHelper.createElement("div", { class: "inu-bag-tabs" }, [
      this.createTabButton("Tất Cả", "all"),
      this.createTabButton("Vật Phẩm Tiêu Hao", "consume"),
      this.createTabButton("Trang Bị", "equip"),
    ]);

    const gridContainer = UIHelper.createElement("div", { class: "inu-bag-grid", id: "bag-grid" });
    leftPanel.append(tabsContainer, gridContainer);

    // Right Panel (Detail)
    const rightPanel = UIHelper.createElement("div", { class: "inu-bag-right", id: "bag-detail" });
    this.renderDetailPanel(rightPanel);

    body.append(leftPanel, rightPanel);
    this.root.append(header, body);
    this.uiLayer.appendChild(this.root);

    this.renderGridItems();
  }

  createTabButton(label, tabKey) {
    const btn = UIHelper.createElement("button", {
      class: `inu-tab-btn ${this.currentTab === tabKey ? "active" : ""}`,
      onclick: () => {
        this.currentTab = tabKey;
        this.selectedItem = null;
        this.render();
      },
    }, label);
    return btn;
  }

  renderGridItems() {
    const grid = this.root.querySelector("#bag-grid");
    if (!grid) return;
    grid.innerHTML = "";

    let displayList = [];
    if (this.currentTab === "all") {
      displayList = [...this.items, ...this.equips];
    } else if (this.currentTab === "consume") {
      displayList = [...this.items];
    } else if (this.currentTab === "equip") {
      displayList = [...this.equips];
    }

    if (displayList.length === 0) {
      grid.appendChild(UIHelper.createElement("div", { style: "grid-column: 1/-1; text-align:center; color:#888; padding: 20px;" }, "Túi đồ trống"));
      return;
    }

    displayList.forEach((item) => {
      const isSelected = this.selectedItem === item;
      const slot = UIHelper.createElement("div", {
        class: `inu-grid-slot ${isSelected ? "selected" : ""}`,
        onclick: () => {
          this.selectedItem = item;
          this.renderGridItems();
          this.renderDetailPanel(this.root.querySelector("#bag-detail"));
        },
      });

      const iconSpan = UIHelper.createElement("span", { class: "inu-slot-icon" }, item.type === "equip" ? "⚔️" : "📦");
      slot.appendChild(iconSpan);

      if (item.count && item.count > 1) {
        slot.appendChild(UIHelper.createElement("span", { class: "inu-slot-count" }, `x${item.count}`));
      }
      grid.appendChild(slot);
    });
  }

  renderDetailPanel(container) {
    if (!container) return;
    container.innerHTML = "";

    if (!this.selectedItem) {
      container.innerHTML = `<div style="text-align:center; color:#888; margin-top: auto; margin-bottom: auto;">Chọn một vật phẩm để xem chi tiết</div>`;
      return;
    }

    const item = this.selectedItem;
    const infoDiv = UIHelper.createElement("div", { class: "inu-detail-info" }, [
      UIHelper.createElement("h3", {}, item.name || "Vật phẩm"),
      UIHelper.createElement("div", { class: "inu-detail-desc" }, item.desc || "Không có mô tả."),
    ]);

    const statsDiv = UIHelper.createElement("div", { class: "inu-detail-stats" });
    if (item.type === "equip" && item.stats) {
      statsDiv.innerHTML = `
        <div><b>Chỉ số trang bị:</b></div>
        <div>Tấn Công: +${item.stats.atk || 0}</div>
        <div>Phòng Thủ: +${item.stats.def || 0}</div>
        <div>Sinh Mệnh: +${item.stats.hp || 0}</div>
        <div>Lực Chiến: +${item.stats.power || 0}</div>
      `;
    } else {
      statsDiv.innerHTML = `<div>Loại: Vật phẩm tiêu hao</div><div>Số lượng sở hữu: ${item.count}</div>`;
    }
    infoDiv.appendChild(statsDiv);

    const actionBtnContainer = UIHelper.createElement("div");
    if (item.type === "consume") {
      const useBtn = UIHelper.createElement("button", {
        class: "inu-button",
        style: "width: 100%;",
        onclick: () => this.useItem(item),
      }, "Sử Dụng");
      actionBtnContainer.appendChild(useBtn);
    } else if (item.type === "equip") {
      const equipBtn = UIHelper.createElement("button", {
        class: "inu-button",
        style: "width: 100%;",
        onclick: () => this.showEquipModal(item),
      }, "Mặc Vào");
      actionBtnContainer.appendChild(equipBtn);
    }

    container.append(infoDiv, actionBtnContainer);
  }

  async useItem(item) {
    try {
      const res = await this.mockServer.send("Bag.UseItem", { itemId: item.itemId, count: 1 });
      if (res.code === 0) {
        this.showToast(res.data.msg || "Sử dụng thành công", "success");
        this.userData.player = res.data.player;
        this.userData.heroes = res.data.heroes;
        await this.fetchBagData();
        this.selectedItem = null;
        this.render();
      } else {
        this.showToast(res.msg || "Sử dụng thất bại", "error");
      }
    } catch (e) {
      this.showToast("Lỗi kết nối", "error");
    }
  }

  showEquipModal(equipItem) {
    const overlay = UIHelper.createElement("div", { class: "inu-overlay" });
    const dialog = UIHelper.createElement("div", { class: "inu-dialog" });
    dialog.innerHTML = `<h2>Chọn tướng trang bị ${equipItem.name}</h2>`;

    const heroesList = UIHelper.createElement("div", { style: "display: flex; flex-direction: column; gap: 10px; max-height: 300px; overflow-y: auto;" });
    const heroes = this.userData.heroes || [];

    if (heroes.length === 0) {
      heroesList.appendChild(UIHelper.createElement("div", {}, "Không có tướng nào."));
    }

    heroes.forEach((hero) => {
      const row = UIHelper.createElement("div", {
        style: "display: flex; justify-content: space-between; align-items: center; background: #160f19; padding: 10px; border-radius: 6px; border: 1px solid #715840;"
      }, [
        UIHelper.createElement("span", {}, `${hero.name} (Cấp ${hero.level})`),
        UIHelper.createElement("button", {
          class: "inu-button",
          onclick: async () => {
            overlay.remove();
            await this.executeEquip(hero.id, equipItem.itemId);
          }
        }, "Trang Bị")
      ]);
      heroesList.appendChild(row);
    });

    const closeBtn = UIHelper.createElement("button", {
      class: "inu-button",
      style: "margin-top: 15px; width: 100%;",
      onclick: () => overlay.remove(),
    }, "Đóng");

    dialog.append(heroesList, closeBtn);
    overlay.appendChild(dialog);
    this.modalLayer.appendChild(overlay);
  }

  async executeEquip(heroId, equipId) {
    try {
      const res = await this.mockServer.send("Equipment.Equip", { heroId, equipId });
      if (res.code === 0) {
        this.showToast("Trang bị thành công", "success");
        this.userData.player = res.data.player;
        await this.fetchBagData();
        this.selectedItem = null;
        this.render();
      } else {
        this.showToast(res.msg || "Trang bị thất bại", "error");
      }
    } catch (e) {
      this.showToast("Lỗi kết nối", "error");
    }
  }

  destroy() {
    this.destroyed = true;
    this.root?.remove();
    this.modalLayer.replaceChildren();
  }
}
