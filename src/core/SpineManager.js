/**
 * Adapter contract:
 * {
 *   version: "2.1",
 *   async createView({ canvas, skeleton, atlas, atlasPath, assetManager })
 *     => { playAnimation(name, loop), setSkin(name), destroy() }
 * }
 *
 * The adapter owns runtime-specific binary parsing, atlas pages and rendering.
 * Only use an adapter verified against Spine 2.1 binary data.
 */
export class SpineView {
  constructor(assetManager, {
    canvas = document.createElement("canvas"),
    adapter = (typeof window !== "undefined" && window.Spine21) || null,
    portraitPath = null,
    width = 256,
    height = 256,
  } = {}) {
    this.assets = assetManager;
    this.canvas = canvas;
    this.canvas.width = width;
    this.canvas.height = height;
    this.adapter = adapter;
    this.portraitPath = portraitPath;
    this.runtimeView = null;
    this.mode = "idle";
    this.frameId = null;
    this.generation = 0;
    this.destroyed = false;
  }

  async loadSpine(skelPath, atlasPath) {
    const generation = ++this.generation;
    this.destroyed = false;
    this._stopRendering();

    try {
      const [skeleton, atlas] = await Promise.all([
        this.assets.loadArrayBuffer(skelPath),
        this.assets.loadText(atlasPath),
      ]);
      if (generation !== this.generation) return this;

      if (
        !this.adapter ||
        !/^2\.1(?:\.|$)/.test(String(this.adapter.version)) ||
        typeof this.adapter.createView !== "function"
      ) {
        throw new Error("Không có adapter Spine binary 2.1 tương thích.");
      }

      const view = await this.adapter.createView({
        canvas: this.canvas,
        skeleton,
        atlas,
        atlasPath,
        assetManager: this.assets,
      });

      if (generation !== this.generation) {
        try {
          view?.destroy?.();
        } catch (_) {
          // Cleanup must not break the screen.
        }
        return this;
      }
      if (!view) throw new Error("Adapter không tạo được Spine view.");

      this.runtimeView = view;
      this.mode = "spine";
      return this;
    } catch (error) {
      if (generation !== this.generation) return this;
      console.warn("Spine không khả dụng; dùng ảnh dự phòng.", error);
      try {
        await this._startFallback(skelPath, atlasPath, generation);
      } catch (fallbackError) {
        // Even a missing canvas context or broken image must not escape here.
        console.warn("Không thể hiển thị ảnh dự phòng.", fallbackError);
        this.mode = "fallback";
      }
      return this;
    }
  }

  async _findPortrait(skelPath, atlasPath) {
    const assets = this.assets.manifest?.assets || {};
    const name = skelPath.split("/").pop().replace(/\.skel$/i, "");
    const tokens = [name, name.replace(/^[a-z]+_/i, "")]
      .filter((value) => value.length >= 2)
      .map((value) => value.toLowerCase());

    const candidates = Object.keys(assets)
      .filter((path) => /^res\/(?:card|hero)\//i.test(path))
      .filter((path) => /\.(?:png|jpe?g|webp)$/i.test(path))
      .map((path) => {
        const lower = path.toLowerCase();
        const filename = lower.split("/").pop().replace(/\.[^.]+$/, "");
        const score = Math.max(
          0,
          ...tokens.map((token) => (
            filename === token ? 100 : filename.includes(token) ? 50 : 0
          )),
        );
        return { path, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
      .map((item) => item.path);

    if (this.portraitPath) candidates.unshift(this.portraitPath);

    // Atlas page is a last resort: it may be a spritesheet, not a portrait.
    const pages = assets[atlasPath]?.pages;
    if (Array.isArray(pages)) candidates.push(...pages);

    for (const path of [...new Set(candidates)]) {
      try {
        return await this.assets.loadImage(path);
      } catch (_) {
        // Try the next candidate.
      }
    }
    return null;
  }

  async _startFallback(skelPath, atlasPath, generation) {
    this.mode = "fallback";
    const image = await this._findPortrait(skelPath, atlasPath);
    if (generation !== this.generation) return;

    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const start = performance.now();

    const draw = (now) => {
      if (this.destroyed || generation !== this.generation) return;
      try {
        const { width, height } = this.canvas;
        ctx.clearRect(0, 0, width, height);

        if (image) {
          const scale = Math.min(width / image.width, height / image.height) * 0.88;
          const breathing = 1 + 0.015 * Math.sin((now - start) / 700);
          const w = image.width * scale * breathing;
          const h = image.height * scale * breathing;
          const y = (height - h) / 2 + 3 * Math.sin((now - start) / 1000);
          ctx.drawImage(image, (width - w) / 2, y, w, h);
        } else {
          ctx.fillStyle = "#554b4b";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.font = "14px sans-serif";
          ctx.fillText("Không có ảnh nhân vật", width / 2, height / 2);
        }
        this.frameId = requestAnimationFrame(draw);
      } catch (error) {
        console.warn("Không thể vẽ ảnh dự phòng.", error);
      }
    };
    this.frameId = requestAnimationFrame(draw);
  }

  playAnimation(name, loop = true) {
    try {
      this.runtimeView?.playAnimation?.(name, loop);
    } catch (error) {
      console.warn(`Không phát được animation ${name}.`, error);
    }
  }

  setSkin(skinName) {
    try {
      this.runtimeView?.setSkin?.(skinName);
    } catch (error) {
      console.warn(`Không đặt được skin ${skinName}.`, error);
    }
  }

  _stopRendering() {
    if (this.frameId !== null) cancelAnimationFrame(this.frameId);
    this.frameId = null;
    try {
      this.runtimeView?.destroy?.();
    } catch (error) {
      console.warn("Không dọn dẹp được Spine view.", error);
    }
    this.runtimeView = null;
  }

  destroy() {
    this.destroyed = true;
    this.generation += 1;
    this._stopRendering();
    this.mode = "destroyed";
    try {
      this.canvas.getContext("2d")?.clearRect(
        0,
        0,
        this.canvas.width,
        this.canvas.height,
      );
    } catch (_) {
      // A canvas already owned by WebGL may not expose a 2D context.
    }
  }
}

export class SpineManager {
  constructor(assetManager, options = {}) {
    this.assets = assetManager;
    this.options = options;
  }

  createView(options = {}) {
    return new SpineView(this.assets, { ...this.options, ...options });
  }
}

export default SpineManager;
