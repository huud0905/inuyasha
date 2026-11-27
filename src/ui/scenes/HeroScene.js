const number = (value) => Number(value || 0).toLocaleString("vi-VN");

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function makeButton(text, handler) {
  const node = el("button", text, "hero-button");
  node.type = "button";
  node.addEventListener("click", handler);
  return node;
}

export class HeroScene {
  constructor({
    uiLayer,
    userData,
    assetManager,
    spineManager,
    mockServer,
    onBack,
    showToast,
  }) {
    Object.assign(this, {
      uiLayer,
      userData,
      assetManager,
      spineManager,
      mockServer,
      onBack,
      showToast,
    });
    this.tab = "owned";
    this.selected = null;
    this.view = null;
    this.destroyed = false;
    this.selectionVersion = 0;
    this.upgrading = false;
    this.models = [];
  }

  async init() {
    this.root = el("section", null, "hero-scene");
    this.root.innerHTML = `
      <style>
        .hero-scene {
          position:absolute; inset:0; display:flex; flex-direction:column;
          overflow:hidden; color:#f7ead3; font-family:Arial,sans-serif;
          background:radial-gradient(ellipse at 60% 35%,#55443d,#191520 70%);
        }
        .hero-scene * { box-sizing:border-box; }
        .hero-header {
          display:flex; align-items:center; gap:14px; padding:10px 65px 10px 12px;
          border-bottom:1px solid #967440; background:#18121dd9;
        }
        .hero-header h1 { font-size:20px; color:#f5d597; margin:0; }
        .hero-header .hero-currency { margin-left:auto; color:#f5d597; }
        .hero-body { display:flex; flex:1; min-height:0; }
        .hero-sidebar {
          width:30%; min-width:200px; max-width:310px; display:flex;
          flex-direction:column; border-right:1px solid #80613e; background:#120f18b8;
        }
        .hero-tabs { display:flex; padding:8px; gap:5px; }
        .hero-tabs .hero-button { flex:1; padding:8px 4px; font-size:12px; }
        .hero-tabs .active { border-color:#ffcf72; background:#765332; }
        .hero-list { flex:1; overflow:auto; padding:8px; display:grid;
          grid-template-columns:repeat(auto-fill,minmax(90px,1fr));
          gap:8px; align-content:start;
        }
        .hero-card {
          color:#f8ead3; background:#211923; border:2px solid var(--quality);
          border-radius:7px; padding:5px; text-align:center; cursor:pointer;
          min-width:0; font:inherit;
        }
        .hero-card.selected { box-shadow:0 0 0 2px #ffe09b; }
        .hero-card img {
          display:block; width:100%; height:66px; object-fit:contain;
          background:#130f17; border-radius:4px;
        }
        .hero-card-name {
          display:block; overflow:hidden; text-overflow:ellipsis;
          white-space:nowrap; margin:4px 0; font-size:12px;
        }
        .hero-card-meta { color:#f5cc72; font-size:11px; }
        .hero-detail { flex:1; display:flex; min-width:0; overflow:auto; }
        .hero-stage {
          flex:1; min-width:180px; display:flex; flex-direction:column;
          align-items:center; justify-content:center; padding:10px;
        }
        .hero-stage h2 { color:#ffe1a4; margin:4px; text-align:center; }
        .hero-stage canvas {
          width:min(100%,330px); height:min(48vh,380px); object-fit:contain;
        }
        .hero-controls { display:flex; flex-wrap:wrap; justify-content:center; gap:5px; }
        .hero-button {
          color:#fff0d5; border:1px solid #ad8248; border-radius:6px;
          background:linear-gradient(#694d36,#33232a); padding:8px 10px;
          cursor:pointer; font:inherit;
        }
        .hero-button:hover { filter:brightness(1.2); }
        .hero-button:disabled { opacity:.5; cursor:not-allowed; }
        .hero-info {
          width:260px; padding:14px; background:#160f19b8;
          border-left:1px solid #765a3d; overflow:auto;
        }
        .hero-info h3 { color:#e8c37d; margin:12px 0 8px; }
        .hero-stat { display:flex; justify-content:space-between; padding:4px 0; }
        .hero-skill { margin:8px 0; font-size:13px; line-height:1.4; }
        .hero-skill strong { color:#f6d895; }
        .hero-note { color:#c9b79d; font-size:12px; }
        @media(max-width:700px) {
          .hero-sidebar { min-width:115px; width:30%; }
          .hero-list { grid-template-columns:1fr; }
          .hero-detail { flex-direction:column; }
          .hero-stage { min-height:220px; }
          .hero-stage canvas { height:190px; }
          .hero-info { width:100%; border-left:0; border-top:1px solid #765a3d; }
          .hero-header h1 { font-size:16px; }
        }
      </style>
    `;

    const header = el("header", null, "hero-header");
    this.coinLabel = el("span", "", "hero-currency");
    header.append(
      makeButton("← Quay lại", () => this.onBack()),
      el("h1", "Tướng"),
      this.coinLabel,
    );

    const body = el("div", null, "hero-body");
    const sidebar = el("aside", null, "hero-sidebar");
    const tabs = el("div", null, "hero-tabs");
    this.ownedTab = makeButton("Tướng Đang Có", () => this.setTab("owned"));
    this.allTab = makeButton("Tất Cả Tướng", () => this.setTab("all"));
    tabs.append(this.ownedTab, this.allTab);
    this.list = el("div", null, "hero-list");
    sidebar.append(tabs, this.list);

    const detail = el("main", null, "hero-detail");
    const stage = el("div", null, "hero-stage");
    this.nameLabel = el("h2", "Chọn một tướng");
    this.canvasHost = el("div");
    this.canvasHost.style.cssText = "width:100%;text-align:center";
    const controls = el("div", null, "hero-controls");
    for (const [label, animation, loop] of [
      ["Nghỉ", "idle", true],
      ["Tấn công", "attack", false],
      ["Nộ khí", "skill", false],
      ["Chiến thắng", "win", false],
    ]) {
      controls.appendChild(
        makeButton(label, () => this.view?.playAnimation(animation, loop)),
      );
    }
    stage.append(this.nameLabel, this.canvasHost, controls);
    this.info = el("aside", null, "hero-info");
    detail.append(stage, this.info);
    body.append(sidebar, detail);
    this.root.append(header, body);
    this.uiLayer.appendChild(this.root);

    this.renderCurrency();
    try {
      const raw = await this.assetManager.loadJSON("src/data/Config/HeroModel.json");
      if (this.destroyed) return;
      const items = raw?.items ?? raw;
      this.models = (Array.isArray(items) ? items : Object.values(items || {}))
        .filter((model) => model && typeof model === "object" && model.ID);
    } catch (error) {
      if (!this.destroyed) {
        this.showToast("Không tải được danh mục tướng.", "error");
      }
      console.error(error);
    }

    if (this.destroyed) return;
    this.renderList();
    const first = this.getOwned()[0];
    if (first) this.selectHero({ kind: "owned", hero: first });
    else this.renderInfo();
  }

  getOwned() {
    return Array.isArray(this.userData.heroes) ? this.userData.heroes : [];
  }

  modelForHero(hero) {
    return this.models.find((model) => Number(model.ID) === Number(hero.modelId))
      || this.models.find(
        (model) =>
          model.largePic &&
          model.largePic.toLowerCase() === String(hero.spineKey || "").toLowerCase(),
      );
  }

  getEntries() {
    if (this.tab === "owned") {
      return this.getOwned().map((hero) => ({
        kind: "owned",
        hero,
        model: this.modelForHero(hero),
      }));
    }
    return this.models.map((model) => {
      const hero = this.getOwned().find(
        (item) => Number(item.modelId) === Number(model.ID),
      );
      return { kind: hero ? "owned" : "catalog", hero, model };
    });
  }

  entryKey(entry) {
    return entry.kind === "owned"
      ? `owned:${entry.hero.id}`
      : `catalog:${entry.model.ID}`;
  }

  setTab(tab) {
    this.tab = tab;
    this.renderList();
  }

  findImage(name) {
    if (!name) return null;
    const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`^res/ui/${escaped}\\.(?:png|webp|jpe?g)$`, "i");
    return Object.keys(this.assetManager.manifest?.assets || {}).find((path) =>
      pattern.test(path),
    );
  }

  portraitFor(entry) {
    const model = entry.model || (entry.hero && this.modelForHero(entry.hero));
    return this.findImage(model?.smallPic)
      || (entry.hero?.spineKey === "hero_quanyecha" ? this.findImage("xy_s_1004") : null);
  }

  qualityColor(entry) {
    const tier = entry.hero?.qualityTier;
    if (tier === "UR") return "#ed5353";
    if (tier === "SSR") return "#f39c39";
    if (tier === "SR") return "#bf72e8";
    const quality = Number(entry.model?.quality || 0);
    if (quality >= 18) return "#ed5353";
    if (quality >= 15) return "#f39c39";
    if (quality >= 12) return "#bf72e8";
    return "#63a8e9";
  }

  renderList() {
    this.ownedTab.classList.toggle("active", this.tab === "owned");
    this.allTab.classList.toggle("active", this.tab === "all");
    this.list.replaceChildren();
    const entries = this.getEntries();
    if (!entries.length) {
      this.list.appendChild(el("p", "Không có tướng trong danh sách.", "hero-note"));
      return;
    }

    for (const entry of entries) {
      const hero = entry.hero;
      const model = entry.model;
      const name = hero?.name || model?.name || "Tướng";
      const card = el("button", null, "hero-card");
      card.type = "button";
      card.style.setProperty("--quality", this.qualityColor(entry));
      card.classList.toggle(
        "selected",
        Boolean(this.selected && this.entryKey(this.selected) === this.entryKey(entry)),
      );
      const img = el("img");
      img.alt = name;
      img.loading = "lazy";
      const portrait = this.portraitFor(entry);
      if (portrait) img.src = this.assetManager.resolveUrl(portrait);
      img.addEventListener("error", () => img.removeAttribute("src"));
      card.append(
        img,
        el("span", name, "hero-card-name"),
        el(
          "span",
          `${hero ? `Cấp ${hero.level} · ` : "Chưa sở hữu · "}${"★".repeat(
            Math.max(0, Math.min(10, Number(hero?.star ?? model?.starNum ?? 0))),
          )}`,
          "hero-card-meta",
        ),
      );
      card.addEventListener("click", () => this.selectHero(entry));
      this.list.appendChild(card);
    }
  }

  async selectHero(entry) {
    this.selected = entry;
    const version = ++this.selectionVersion;
    this.view?.destroy();
    this.view = null;
    this.canvasHost.replaceChildren();
    this.nameLabel.textContent = entry.hero?.name || entry.model?.name || "Tướng";
    this.renderList();
    this.renderInfo();

    const canvas = el("canvas");
    this.canvasHost.appendChild(canvas);
    const model = entry.model || (entry.hero && this.modelForHero(entry.hero));
    const key = entry.hero?.spineKey || model?.largePic;
    if (!key) {
      this.canvasHost.appendChild(el("p", "Không có tài nguyên nhân vật.", "hero-note"));
      return;
    }

    const view = this.spineManager.createView({
      canvas,
      width: 400,
      height: 480,
      portraitPath: this.portraitFor(entry),
    });
    this.view = view;
    await view.loadSpine(`res/animation/${key}.skel`, `res/animation/${key}.atlas`);
    if (this.destroyed || version !== this.selectionVersion) {
      view.destroy();
      return;
    }
    view.playAnimation("idle", true);
  }

  renderCurrency() {
    this.coinLabel.textContent = `Bạc: ${number(this.userData.player?.coin)}`;
  }

  renderInfo() {
    this.info.replaceChildren();
    if (!this.selected) {
      this.info.appendChild(el("p", "Chọn một tướng để xem thông tin."));
      return;
    }
    const { hero, model } = this.selected;
    const data = model || (hero && this.modelForHero(hero)) || {};
    const level = hero?.level || 1;
    const stat = (base, growth) =>
      Math.round(Number(base || 0) + (level - 1) * Number(growth || 0));
    const rows = [
      ["Công kích", hero?.atk ?? stat(data.APBase, data.APUp)],
      ["Phòng thủ", hero?.def ?? stat(data.DEFBase, data.DEFUp)],
      ["Sinh lực", hero?.hp ?? stat(data.HPBase, data.HPUp)],
      ["Tốc độ", hero?.speed ?? data.FSP ?? 0],
    ];

    this.info.appendChild(el("h3", "Chỉ số cơ bản"));
    for (const [label, value] of rows) {
      const row = el("div", null, "hero-stat");
      row.append(el("span", label), el("strong", number(value)));
      this.info.appendChild(row);
    }
    if (hero) {
      this.info.appendChild(el("p", `Lực chiến: ${number(hero.power)}`, "hero-note"));
      const cost = 500 + level * 250;
      const upgrade = makeButton(
        level >= 80 ? "Đã đạt cấp tối đa" : `Nâng Cấp · ${number(cost)} bạc`,
        () => this.upgradeHero(),
      );
      upgrade.disabled = this.upgrading || level >= 80;
      this.info.appendChild(upgrade);
    } else {
      this.info.appendChild(el("p", "Tướng chưa sở hữu.", "hero-note"));
    }

    this.info.appendChild(el("h3", "Kỹ năng"));
    const skills = Array.isArray(hero?.skills) ? hero.skills : [];
    if (skills.length) {
      for (const skill of skills) {
        const row = el("div", null, "hero-skill");
        row.appendChild(el("strong", skill.name || `Kỹ năng ${skill.id}`));
        const description = skill.description || skill.desc || (
          Number.isFinite(Number(skill.multiplier))
            ? `Hệ số hiệu ứng: ${number(Number(skill.multiplier) * 100)}%.`
            : "Chưa có mô tả hiệu ứng."
        );
        row.appendChild(el("div", description));
        this.info.appendChild(row);
      }
    } else {
      const ids = [
        ["Đòn thường", data.NAID],
        ["Nộ khí", data.RAID],
        ["Tuyệt kỹ", data.UAID],
      ].filter(([, id]) => Number(id) > 0);
      if (!ids.length) {
        this.info.appendChild(el("p", "Chưa có thông tin kỹ năng.", "hero-note"));
      } else {
        for (const [label, id] of ids) {
          this.info.appendChild(
            el("p", `${label} #${id}: Chưa có mô tả hiệu ứng.`, "hero-skill"),
          );
        }
      }
    }
  }

  async upgradeHero() {
    const hero = this.selected?.hero;
    if (!hero || this.upgrading) return;
    this.upgrading = true;
    this.renderInfo();
    try {
      const response = await this.mockServer.send("Hero.UpgradeLevel", {
        heroId: hero.id,
        addLevels: 1,
      });
      if (response.code !== 0) {
        const message = response.code === 201
          ? "Không đủ bạc để nâng cấp."
          : response.code === 202
            ? "Tướng đã đạt cấp tối đa."
            : response.msg || "Không thể nâng cấp.";
        throw new Error(message);
      }
      const updated = response.data.hero;
      const index = this.userData.heroes.findIndex((item) => item.id === updated.id);
      if (index >= 0) this.userData.heroes[index] = updated;
      this.userData.player = response.data.player;
      if (this.selected?.hero?.id === updated.id) this.selected.hero = updated;
      if (!this.destroyed) {
        this.renderCurrency();
        this.renderList();
        this.showToast(`Đã nâng ${updated.name} lên cấp ${updated.level}.`);
      }
    } catch (error) {
      if (!this.destroyed) this.showToast(error.message, "error");
    } finally {
      this.upgrading = false;
      if (!this.destroyed) this.renderInfo();
    }
  }

  destroy() {
    this.destroyed = true;
    this.selectionVersion += 1;
    this.view?.destroy();
    this.view = null;
    this.root?.remove();
  }
}

export default HeroScene;
