import SaveStore from "../../mock_server/SaveStore.js";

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

export class HomeScene {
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
    this.view = null;
    this.modal = null;
  }

  async init() {
    const player = this.userData.player || {};
    this.root = element("section", null, "inu-home");
    this.root.innerHTML = `
      <style>
        .inu-home {
          position:absolute; inset:0; overflow:auto; color:#f8ecd6;
          background:radial-gradient(ellipse at 50% 45%,#66503b 0,#29202a 48%,#100f18 100%);
          display:flex; flex-direction:column; font-family:Arial,sans-serif;
        }
        .inu-home * { box-sizing:border-box; }
        .inu-home-top {
          display:flex; flex-wrap:wrap; align-items:center; gap:10px;
          padding:12px; padding-right:65px;
          background:linear-gradient(#17121ee8,#251d25cf);
          border-bottom:1px solid #b08a4d;
        }
        .inu-player-avatar {
          width:56px; height:56px; border:2px solid #d5a54e;
          border-radius:50%; object-fit:cover; background:#463b3b;
        }
        .inu-player-name { font-weight:bold; color:#fff1ce; }
        .inu-muted { color:#c9b79d; font-size:13px; }
        .inu-power { color:#ffd36c; font-size:20px; font-weight:bold; }
        .inu-resource {
          padding:7px 10px; background:#100d13a8; border:1px solid #765b41;
          border-radius:7px; white-space:nowrap;
        }
        .inu-button {
          border:1px solid #b98b4d; border-radius:7px; padding:9px 14px;
          color:#fff1d4; cursor:pointer;
          background:linear-gradient(#68503a,#34252a);
          font:inherit;
        }
        .inu-button:hover { filter:brightness(1.2); }
        .inu-button:disabled { opacity:.5; cursor:not-allowed; }
        .inu-stage {
          flex:1; min-height:220px; display:flex; flex-direction:column;
          align-items:center; justify-content:flex-end;
        }
        .inu-stage canvas {
          width:min(42vw,310px); height:min(48vh,360px);
          object-fit:contain; cursor:pointer;
        }
        .inu-stage-label { color:#ffe3a0; text-shadow:0 2px 4px #000; }
        .inu-home-nav {
          display:flex; justify-content:center; flex-wrap:wrap; gap:8px;
          padding:12px; background:#17121edc; border-top:1px solid #987340;
        }
        .inu-overlay {
          position:absolute; inset:0; display:flex; align-items:center;
          justify-content:center; padding:16px; background:#000b;
        }
        .inu-dialog {
          width:min(520px,100%); max-height:85%; overflow:auto; padding:20px;
          background:#251d25; border:1px solid #c39a5b; border-radius:10px;
          box-shadow:0 12px 45px #000b; color:#f8ecd6;
          font-family:Arial,sans-serif;
        }
        .inu-dialog h2 { margin:0 0 16px; color:#ffe0a0; }
        .inu-dialog .inu-button { margin:6px 6px 0 0; }
        .inu-lineup {
          display:grid; grid-template-columns:repeat(3,1fr); gap:8px;
        }
        .inu-slot, .inu-bag-item {
          padding:12px; border:1px solid #715840; border-radius:6px;
          background:#160f19; margin-bottom:8px;
        }
        @media(max-width:600px) {
          .inu-home-top { gap:5px; font-size:12px; }
          .inu-resource { padding:5px; }
          .inu-stage canvas { width:55vw; height:34vh; }
          .inu-home-nav { gap:4px; padding:7px; }
          .inu-home-nav .inu-button { padding:7px; font-size:12px; }
        }
      </style>
    `;

    const top = element("div", null, "inu-home-top");
    const avatar = element("img", null, "inu-player-avatar");
    avatar.alt = "Ảnh đại diện";
    const avatarPath = this.findImage("xy_s_1004");
    if (avatarPath) avatar.src = this.assetManager.resolveUrl(avatarPath);
    avatar.addEventListener("error", () => avatar.removeAttribute("src"));

    const identity = element("div");
    identity.append(
      element("div", player.name || "Người chơi", "inu-player-name"),
      element(
        "div",
        `Cấp ${player.level || 1} · VIP ${player.vip || 0}`,
        "inu-muted",
      ),
      element("div", `Lực chiến ${format(player.power)}`, "inu-power"),
    );

    top.append(
      avatar,
      identity,
      element(
        "div",
        `Thể lực ${format(player.stamina)}/${format(player.maxStamina)}`,
        "inu-resource",
      ),
      element("div", `Bạc ${format(player.coin)}`, "inu-resource"),
      element("div", `KNB ${format(player.gold)}`, "inu-resource"),
      button("Cài đặt", () => this.showSettings()),
    );

    const stage = element("div", null, "inu-stage");
    const canvas = element("canvas");
    canvas.setAttribute("aria-label", "Tương tác với Inuyasha");
    canvas.setAttribute("role", "button");
    canvas.tabIndex = 0;
    const interact = () => {
      this.view?.playAnimation("attack", false);
    };
    canvas.addEventListener("click", interact);
    canvas.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        interact();
      }
    });
    stage.append(canvas, element("div", "Inuyasha", "inu-stage-label"));

    const nav = element("nav", null, "inu-home-nav");
    nav.setAttribute("aria-label", "Chức năng chính");
    nav.append(
      button("Tướng", () => this.onNavigate("hero")),
      button("Đội hình", () => this.onNavigate("formation")),
      button("Túi đồ", () => this.onNavigate("bag")),
      button("Phụ bản", () => this.onNavigate("instance")),
      button("Chiêu mộ", () => this.onNavigate("recruit")),
    );

    this.root.append(top, stage, nav);
    this.uiLayer.appendChild(this.root);

    const music = this.findPath(/^res\/music\/101\.mp3$/i);
    if (music) this.audioManager.playBGM(music);

    const hero = (this.userData.heroes || []).find(
      (item) => item.spineKey === "hero_quanyecha",
    );
    const key = hero?.spineKey || "hero_quanyecha";
    const portrait = this.findImage("xy_s_1004");
    this.view = this.spineManager.createView({
      canvas,
      width: 400,
      height: 480,
      portraitPath: portrait,
    });
    await this.view.loadSpine(
      `res/animation/${key}.skel`,
      `res/animation/${key}.atlas`,
    );
    if (!this.destroyed) this.view.playAnimation("idle", true);
  }

  findPath(pattern) {
    return Object.keys(this.assetManager.manifest?.assets || {}).find((path) =>
      pattern.test(path),
    );
  }

  findImage(name) {
    return this.findPath(
      new RegExp(`^res/ui/${name}\\.(?:png|webp|jpe?g)$`, "i"),
    );
  }

  openModal(title) {
    this.closeModal();
    const overlay = element("div", null, "inu-overlay");
    const dialog = element("section", null, "inu-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", title);
    dialog.appendChild(element("h2", title));
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) this.closeModal();
    });
    overlay.appendChild(dialog);
    this.modalLayer.appendChild(overlay);
    this.modal = overlay;
    return dialog;
  }

  closeModal() {
    this.modal?.remove();
    this.modal = null;
  }

  showSettings() {
    const dialog = this.openModal("Cài đặt");
    dialog.append(
      button("Export Save JSON", () => {
        try {
          if (SaveStore.exportJSON()) {
            this.showToast("Đã xuất dữ liệu lưu.");
          } else {
            this.showToast("Không có dữ liệu để xuất.", "error");
          }
        } catch (error) {
          this.showToast(error.message, "error");
        }
      }),
      button("Reset Save Data", () => {
        if (!window.confirm("Xóa dữ liệu lưu và bắt đầu lại?")) return;
        try {
          SaveStore.reset();
          this.closeModal();
          this.onNavigate("boot");
        } catch (error) {
          this.showToast(error.message, "error");
        }
      }),
      button("Đóng", () => this.closeModal()),
    );
  }

  showLineup() {
    const dialog = this.openModal("Đội hình");
    const grid = element("div", null, "inu-lineup");
    const lineup = this.userData.lineup || [];
    const heroes = this.userData.heroes || [];

    for (let index = 0; index < 6; index += 1) {
      const slot = lineup.find((item) => Number(item.slot) === index);
      const hero = heroes.find((item) => item.id === slot?.heroId);
      const label = index < 3 ? "Hàng trước" : "Hàng sau";
      grid.appendChild(
        element("div", `${label} ${index % 3 + 1}\n${hero?.name || "Trống"}`, "inu-slot"),
      );
    }
    grid.style.whiteSpace = "pre-line";
    dialog.append(grid, button("Đóng", () => this.closeModal()));
  }

  showBag() {
    const dialog = this.openModal("Túi đồ");
    const bag = this.userData.bag || [];
    if (!bag.length) dialog.appendChild(element("p", "Túi đồ đang trống."));
    for (const item of bag) {
      dialog.appendChild(
        element("div", `${item.name || `Vật phẩm ${item.itemId}`} × ${format(item.count)}`, "inu-bag-item"),
      );
    }
    dialog.appendChild(button("Đóng", () => this.closeModal()));
  }

  destroy() {
    this.destroyed = true;
    this.view?.destroy();
    this.view = null;
    this.closeModal();
    this.root?.remove();
  }
}

export default HomeScene;
