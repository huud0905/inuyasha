function parseValue(element) {
  if (!element) throw new Error("Giá trị plist bị thiếu.");

  switch (element.tagName) {
    case "dict": {
      const children = Array.from(element.children);
      const result = {};
      for (let i = 0; i < children.length; i += 2) {
        if (children[i]?.tagName !== "key" || !children[i + 1]) {
          throw new Error("Cấu trúc dict trong plist không hợp lệ.");
        }
        result[children[i].textContent] = parseValue(children[i + 1]);
      }
      return result;
    }
    case "array":
      return Array.from(element.children, parseValue);
    case "true":
      return true;
    case "false":
      return false;
    case "integer":
    case "real":
      return Number(element.textContent);
    case "string":
    case "key":
      return element.textContent;
    default:
      throw new Error(`Kiểu plist chưa được hỗ trợ: ${element.tagName}`);
  }
}

function numbers(value, count, label) {
  const result = String(value ?? "").match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (result.length !== count || result.some((n) => !Number.isFinite(n))) {
    throw new Error(`${label} không hợp lệ: ${value}`);
  }
  return result;
}

function siblingPath(path, file) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(file)) return file;
  const parts = `${path.slice(0, path.lastIndexOf("/") + 1)}${file}`.split("/");
  const normalized = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") normalized.pop();
    else normalized.push(part);
  }
  return normalized.join("/");
}

export class PlistLoader {
  constructor(assetManager) {
    this.assets = assetManager;
    this.plists = new Map();
    this.pending = new Map();
  }

  async loadPlist(plistPath) {
    if (this.plists.has(plistPath)) return this.plists.get(plistPath);
    if (this.pending.has(plistPath)) return this.pending.get(plistPath);

    const promise = (async () => {
      const xml = await this.assets.loadText(plistPath);
      const documentNode = new DOMParser().parseFromString(xml, "application/xml");
      if (documentNode.querySelector("parsererror")) {
        throw new Error(`XML plist không hợp lệ: ${plistPath}`);
      }

      const root = documentNode.documentElement;
      const dict = root.tagName === "plist" ? root.firstElementChild : root;
      const data = parseValue(dict);
      if (!data.frames || typeof data.frames !== "object" || !data.metadata) {
        throw new Error(`Plist không phải spritesheet: ${plistPath}`);
      }

      const textureName =
        data.metadata.realTextureFileName || data.metadata.textureFileName;
      if (!textureName) {
        throw new Error(`Plist không khai báo texture: ${plistPath}`);
      }

      const texturePath = siblingPath(plistPath, textureName);
      const texture = await this.assets.loadImage(texturePath);
      const result = { ...data, texturePath, texture };
      this.plists.set(plistPath, result);
      return result;
    })().finally(() => this.pending.delete(plistPath));

    this.pending.set(plistPath, promise);
    return promise;
  }

  hasFrame(plistPath, frameName) {
    const frames = this.plists.get(plistPath)?.frames;
    return !!frames && Object.prototype.hasOwnProperty.call(frames, frameName);
  }

  getFrameCanvas(plistPath, frameName) {
    const plist = this.plists.get(plistPath);
    if (!plist || !this.hasFrame(plistPath, frameName)) {
      throw new Error(`Không tìm thấy frame ${frameName} trong ${plistPath}.`);
    }

    const frame = plist.frames[frameName];
    const [x, y, width, height] = numbers(frame.frame, 4, "frame");
    const [sourceWidth, sourceHeight] = numbers(frame.sourceSize, 2, "sourceSize");
    const [rectX, rectY, rectWidth, rectHeight] = numbers(
      frame.sourceColorRect,
      4,
      "sourceColorRect",
    );
    // Parse and retain the offset even though sourceColorRect already supplies
    // the placement in the untrimmed image.
    numbers(frame.offset ?? "{0,0}", 2, "offset");

    if (width <= 0 || height <= 0 || sourceWidth <= 0 || sourceHeight <= 0) {
      throw new Error(`Kích thước frame không hợp lệ: ${frameName}`);
    }

    const canvas = document.createElement("canvas");
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Không tạo được canvas 2D.");

    if (frame.rotated === true) {
      // Stored pixels are rotated 90° counter-clockwise. Rotate clockwise to
      // reconstruct the source. The stored rectangle has swapped dimensions.
      ctx.save();
      ctx.translate(rectX + rectWidth, rectY);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(
        plist.texture,
        x,
        y,
        height,
        width,
        0,
        0,
        rectHeight,
        rectWidth,
      );
      ctx.restore();
    } else {
      ctx.drawImage(
        plist.texture,
        x,
        y,
        width,
        height,
        rectX,
        rectY,
        rectWidth,
        rectHeight,
      );
    }
    return canvas;
  }

  getFrameDataUrl(plistPath, frameName) {
    return this.getFrameCanvas(plistPath, frameName).toDataURL("image/png");
  }
}

export default PlistLoader;
