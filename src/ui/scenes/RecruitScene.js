import { UIHelper } from "../utils/UIHelper.js";

const format = (value) => Number(value || 0).toLocaleString("vi-VN");

export class RecruitScene {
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
  }

  async init() {
    this.render();
    const bgmPath = Object.keys(this.assetManager.manifest?.assets || {}).find((p) =>
      /res\/music\/101\.mp3$/i.test(p)
    );
    if (bgmPath) this.audioManager.playBGM(bgmPath);
  }

  render() {
    if (this.destroyed) return;
    if (this.root) this.root.remove();

    this.root = UIHelper.createElement("section", { class: "inu-recruit-scene" });
    this.root.innerHTML = `
      <style>
        .inu-recruit-scene {
          position: absolute; inset: 0; color: #f8ecd6;
          background: radial-gradient(ellipse at 50% 45%, #604030 0, #1c151e 50%, #0a0810 100%);
          display: flex; flex-direction: column; font-family: Arial, sans-serif;
          user-select: none; box-sizing: border-box;
        }
        .inu-recruit-scene * { box-sizing: border-box; }
        .inu-recruit-header {
          display: flex; align-items: center; justify-content: space-between;
          padding: 14px 20px; background: linear-gradient(#17121ee8, #201820dd);
          border-bottom: 1px solid #b08a4d;
        }
        .inu-recruit-title { font-size: 20px; font-weight: bold; color: #ffe0a0; text-shadow: 0 2px 4px #000; }
        .inu-res-bar { display: flex; gap: 15px; font-size: 14px; }
        .inu-res-item { background: #100d13a8; border: 1px solid #765b41; padding: 5px 10px; border-radius: 6px; }

        .inu-recruit-body {
          flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
          padding: 20px; gap: 30px;
        }
        .inu-altar-banner {
          width: min(600px, 90%); height: 240px; background: linear-gradient(135deg, #2b1f1a, #161118);
          border: 2px solid #b89050; border-radius: 12px; display: flex; flex-direction: column;
          align-items: center; justify-content: center; box-shadow: 0 10px 30px rgba(0,0,0,0.7);
          text-align: center; position: relative; overflow: hidden;
        }
        .inu-altar-banner h2 { margin: 0 0 10px 0; color: #ffd700; font-size: 24px; text-shadow: 0 2px 4px #000; }
        .inu-altar-banner p { color: #d0be9e; font-size: 14px; margin: 0; }

        .inu-recruit-actions {
          display: flex; gap: 20px; width: min(500px, 90%);
        }
        .inu-recruit-btn {
          flex: 1; padding: 15px; border-radius: 8px; font-weight: bold; font-size: 16px;
          cursor: pointer; border: 1px solid #dca353; background: linear-gradient(#7a5d3f, #3b2826);
          color: #fff1d4; text-shadow: 0 1px 2px #000; transition: transform 0.1s;
          display: flex; flex-direction: column; align-items: center; gap: 5px;
        }
        .inu-recruit-btn:hover { filter: brightness(1.15); transform: translateY(-2px); }
        .inu-recruit-btn span { font-size: 12px; color: #ffd36c; font-weight: normal; }

        .inu-button {
          border: 1px solid #b98b4d; border-radius: 7px; padding: 10px 16px;
          color: #fff1d4; cursor: pointer; background: linear-gradient(#68503a, #34252a);
          font: inherit; font-weight: bold; text-align: center;
        }
        .inu-button:hover { filter: brightness(1.2); }

        .inu-overlay {
          position: absolute; inset: 0; display: flex; align-items: center;
          justify-content: center; padding: 16px; background: rgba(0,0,0,0.85); z-index: 100;
        }
        .inu-dialog {
          width: min(600px, 100%); max-height: 90%; overflow-y: auto; padding: 25px;
          background: #251d25; border: 1px solid #c39a5b; border-radius: 12px;
          box-shadow: 0 12px 45px #000b; color: #f8ecd6; text-align: center;
        }
        .inu-result-grid {
          display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 12px; margin: 20px 0;
        }
        .inu-result-card {
          background: #150f19; border: 2px solid #7c5e42; border-radius: 8px; padding: 12px;
          display: flex; flex-direction: column; align-items: center; justify-content: center; position: relative;
        }
        .inu-result-card.ur, .inu-result-card.ssr { border-color: #ffd700; box-shadow: 0 0 10px rgba(255,215,0,0.3); }
        .inu-result-card.sr { border-color: #a353dc; }
        .inu-new-tag {
          position: absolute; top: 4px; right: 4px; background: #ff4500; color: #fff;
          font-size: 10px; padding: 2px 5px; border-radius: 4px; font-weight: bold;
          animation: pulse 1s infinite alternate;
        }
        @keyframes pulse { 0% { transform: scale(1); } 100% { transform: scale(1.1); } }
      </style>
    `;

    const player = this.userData.player || {};
    const ticketCount = (this.userData.bag || []).find((b) => b.subType === "ticket" || b.itemId === 16050005)?.count || 0;

    const header = UIHelper.createElement("div", { class: "inu-recruit-header" }, [
      UIHelper.createElement("button", { class: "inu-button", onclick: () => this.onBack() }, "Quay Lại"),
      UIHelper.createElement("div", { class: "inu-recruit-title" }, "Chiêu Mộ Hiền Tài"),
      UIHelper.createElement("div", { class: "inu-res-bar" }, [
        UIHelper.createElement("div", { class: "inu-res-item" }, `Vé: ${format(ticketCount)}`),
        UIHelper.createElement("div", { class: "inu-res-item" }, `KNB: ${format(player.gold)}`),
      ]),
    ]);

    const body = UIHelper.createElement("div", { class: "inu-recruit-body" });

    const banner = UIHelper.createElement("div", { class: "inu-altar-banner" }, [
      UIHelper.createElement("h2", {}, "Đài Tế Cổ Trang"),
      UIHelper.createElement("p", {}, "Triệu hồi các chiến thần mạnh mẽ: Inuyasha, Sesshomaru, Kikyo..."),
    ]);

    const actions = UIHelper.createElement("div", { class: "inu-recruit-actions" }, [
      UIHelper.createElement("button", {
        class: "inu-recruit-btn",
        onclick: () => this.summon(1),
      }, [
        "Chiêu Mộ x1",
        UIHelper.createElement("span", {}, "200 KNB hoặc 1 Vé"),
      ]),
      UIHelper.createElement("button", {
        class: "inu-recruit-btn",
        onclick: () => this.summon(10),
      }, [
        "Chiêu Mộ x10",
        UIHelper.createElement("span", {}, "1.800 KNB (Tiết kiệm 10%)"),
      ]),
    ]);

    body.append(banner, actions);
    this.root.append(header, body);
    this.uiLayer.appendChild(this.root);
  }

  async summon(count) {
    try {
      const res = await this.mockServer.send("Recruit.Summon", { count, costType: "gold" });
      if (res.code === 0) {
        this.userData.player = res.data.player;
        this.showResultModal(res.data.results);
        this.render(); // Refresh header numbers
      } else {
        this.showToast(res.msg || "Chiêu mộ thất bại", "error");
      }
    } catch (e) {
      this.showToast("Lỗi kết nối", "error");
    }
  }

  showResultModal(results) {
    const overlay = UIHelper.createElement("div", { class: "inu-overlay" });
    const dialog = UIHelper.createElement("div", { class: "inu-dialog" });
    dialog.innerHTML = `<h2>Kết Quả Chiêu Mộ</h2>`;

    const grid = UIHelper.createElement("div", { class: "inu-result-grid" });

    results.forEach((item) => {
      const isHero = item.type === "hero";
      const qualityTier = isHero ? item.hero.qualityTier : "SR";
      const tierClass = qualityTier === "UR" ? "ur" : qualityTier === "SSR" ? "ssr" : "sr";

      const card = UIHelper.createElement("div", { class: `inu-result-card ${tierClass}` });

      if (isHero) {
        card.innerHTML = `
          <div style="font-size: 28px; margin-bottom: 5px;">🎴</div>
          <div style="font-weight: bold; color: #ffd700; font-size: 14px;">${item.hero.name}</div>
          <div style="font-size: 11px; color: #aaa;">${qualityTier}</div>
          <div class="inu-new-tag">MỚI!</div>
        `;
      } else {
        card.innerHTML = `
          <div style="font-size: 28px; margin-bottom: 5px;">📦</div>
          <div style="font-weight: bold; color: #ccc; font-size: 13px;">Mảnh ${item.name}</div>
          <div style="font-size: 11px; color: #ffae42; margin-top: 4px;">Đã sở hữu → +${item.count} Mảnh</div>
        `;
      }
      grid.appendChild(card);
    });

    const btnContainer = UIHelper.createElement("div", { style: "display: flex; gap: 10px; margin-top: 15px;" }, [
      UIHelper.createElement("button", {
        class: "inu-button",
        style: "flex: 1;",
        onclick: () => {
          overlay.remove();
          this.summon(10);
        }
      }, "Chiêu Mộ Tiếp (x10)"),
      UIHelper.createElement("button", {
        class: "inu-button",
        style: "flex: 1;",
        onclick: () => overlay.remove(),
      }, "Xác Nhận"),
    ]);

    dialog.append(grid, btnContainer);
    overlay.appendChild(dialog);
    this.modalLayer.appendChild(overlay);
  }

  destroy() {
    this.destroyed = true;
    this.root?.remove();
    this.modalLayer.replaceChildren();
  }
}
