/**
 * Asset URLs in the manifest are resolved relative to baseUrl.
 *
 * If resources are served directly from public/res, either serve public as the
 * web root or construct with { resourcePrefix: "./public/res/" }.
 */
export class AssetManager {
  constructor({
    manifestUrl = "./src/data/asset_manifest.json",
    resourcePrefix = "./res/",
    baseUrl = document.baseURI,
  } = {}) {
    this.manifestUrl = manifestUrl;
    this.resourcePrefix = resourcePrefix;
    this.baseUrl = baseUrl;
    this.manifest = null;
    this.cache = new Map();
    this.pending = new Map();
  }

  async init() {
    const response = await fetch(new URL(this.manifestUrl, this.baseUrl));
    if (!response.ok) {
      throw new Error(`Không tải được manifest: HTTP ${response.status}`);
    }

    const manifest = await response.json();
    if (!manifest || typeof manifest.assets !== "object" || !manifest.assets) {
      throw new Error("Manifest không có trường assets hợp lệ.");
    }

    this.manifest = manifest;
    return manifest;
  }

  resolveUrl(path) {
    if (typeof path !== "string" || !path) {
      throw new TypeError("Đường dẫn tài nguyên phải là chuỗi không rỗng.");
    }

    const logicalPath = path.replace(/\\/g, "/");
    const entry = this.manifest?.assets?.[logicalPath];
    const entryUrl = typeof entry === "string" ? entry : entry?.url;

    if (entryUrl) {
      // A manifest base of "/" describes a root deployment. For portability
      // under a subpath, the caller may override baseUrl in the constructor.
      const manifestBase = this.manifest?.baseUrl;
      const base =
        manifestBase && manifestBase !== "/"
          ? new URL(manifestBase, this.baseUrl)
          : this.baseUrl;
      return new URL(entryUrl, base).href;
    }

    if (logicalPath.startsWith("res/")) {
      const prefix = this.resourcePrefix.endsWith("/")
        ? this.resourcePrefix
        : `${this.resourcePrefix}/`;
      return new URL(logicalPath.slice(4), new URL(prefix, this.baseUrl)).href;
    }

    return new URL(logicalPath, this.baseUrl).href;
  }

  get(path) {
    if (!this.cache.has(path)) return undefined;
    const val = this.cache.get(path);
    this.cache.delete(path);
    this.cache.set(path, val);
    return val;
  }

  pruneImages(maxImages = 120) {
    let imageCount = 0;
    for (const val of this.cache.values()) {
      if (typeof HTMLImageElement !== "undefined" && val instanceof HTMLImageElement) {
        imageCount++;
      }
    }
    if (imageCount <= maxImages) return 0;
    let removed = 0;
    for (const [key, val] of this.cache.entries()) {
      if (imageCount - removed <= maxImages) break;
      if (typeof HTMLImageElement !== "undefined" && val instanceof HTMLImageElement) {
        this.cache.delete(key);
        removed++;
      }
    }
    return removed;
  }

  async _load(path, loader, kind = "raw") {
    const cacheKey = `${kind}:${path}`;
    if (this.cache.has(cacheKey)) {
      const val = this.cache.get(cacheKey);
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, val);
      return val;
    }
    if (this.pending.has(cacheKey)) return this.pending.get(cacheKey);

    const promise = Promise.resolve()
      .then(() => loader(this.resolveUrl(path)))
      .then((value) => {
        this.cache.set(cacheKey, value);
        return value;
      })
      .finally(() => this.pending.delete(cacheKey));

    this.pending.set(cacheKey, promise);
    return promise;
  }

  loadImage(path) {
    return this._load(
      path,
      (url) =>
        new Promise((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error(`Không tải được ảnh: ${url}`));
          image.src = url;
        }),
      "img",
    );
  }

  async _fetch(path, method) {
    return this._load(path, async (url) => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`Không tải được ${url}: HTTP ${response.status}`);
      }
      return response[method]();
    }, method);
  }

  loadJSON(path) {
    return this._fetch(path, "json");
  }

  loadText(path) {
    return this._fetch(path, "text");
  }

  loadArrayBuffer(path) {
    return this._fetch(path, "arrayBuffer");
  }

  async preload(assetList, onProgress = () => {}) {
    const total = assetList.length;
    let completed = 0;

    const results = await Promise.allSettled(
      assetList.map(async (item) => {
        const path = typeof item === "string" ? item : item.path;
        const type =
          (typeof item === "object" && item.type) ||
          this.manifest?.assets?.[path]?.type ||
          path.split(".").pop().toLowerCase();

        try {
          if (["image", "png", "jpg", "jpeg", "webp", "gif"].includes(type)) {
            return await this.loadImage(path);
          }
          if (["json"].includes(type)) return await this.loadJSON(path);
          if (["spine-binary", "skel", "binary", "arraybuffer"].includes(type)) {
            return await this.loadArrayBuffer(path);
          }
          return await this.loadText(path);
        } finally {
          completed += 1;
          onProgress(completed, total, total ? (completed / total) * 100 : 100);
        }
      }),
    );

    const failures = results
      .map((result, index) => ({ result, item: assetList[index] }))
      .filter(({ result }) => result.status === "rejected");

    if (failures.length) {
      throw new AggregateError(
        failures.map(({ result }) => result.reason),
        `Không tải được ${failures.length}/${total} tài nguyên.`,
      );
    }
    return results.map((result) => result.value);
  }
}

export default AssetManager;
