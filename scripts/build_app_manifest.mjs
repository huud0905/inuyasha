#!/usr/bin/env node
/**
 * Generates public/app_manifest.json containing SHA-256 (12-hex) hashes for all
 * game client assets (index.html, src/, public/libs/, public/src/, public/res/).
 * Used by:
 *   1. Electron (.exe) OTA updater
 *   2. Capacitor (.apk / .ipa) OTA updater
 *   3. GitHub Actions asset hydration when building .apk / .ipa / .exe
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function readAppVersion() {
  for (const fname of ["server.js", "worker.js"]) {
    try {
      const src = fs.readFileSync(path.join(ROOT, fname), "utf8");
      const m = /const\s+APP_VERSION\s*=\s*["']([^"']+)["']/.exec(src);
      if (m) return m[1];
    } catch {
      // fallback
    }
  }
  return "r127";
}

const TEXT_EXT_RE = /\.(lua|js|mjs|cjs|json|html|htm|css|txt|md|atlas|plist|xml|fsh|vsh|frag|vert|mobileconfig)$/i;

function hashFile(absPath) {
  let buf = fs.readFileSync(absPath);
  // Git index & Render Linux serve text files with LF (\n). Normalizing CRLF -> LF here
  // guarantees Windows-generated app_manifest.json SHA-256 hashes match Render Linux 100%
  // so native OtaUpdater never rejects valid Lua updates due to CRLF/LF mismatch.
  if (TEXT_EXT_RE.test(absPath) && buf.includes(0x0d)) {
    buf = Buffer.from(buf.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
  }
  const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 12);
  return { hash, size: buf.length };
}

function walkDir(relDir, out) {
  const absDir = path.join(ROOT, relDir);
  if (!fs.existsSync(absDir)) return;
  const entries = fs.readdirSync(absDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue;
    const rel = path.posix.join(relDir.replace(/\\/g, "/"), ent.name);
    const abs = path.join(absDir, ent.name);
    if (ent.isDirectory()) {
      // Web-only half-res WebP VFX assets live on Cloudflare CDN; keep native OTA manifest lean
      if (rel === "public/res/vfx_webp") continue;
      walkDir(rel, out);
    } else if (ent.isFile()) {
      out.push({ rel, abs });
    }
  }
}

function main() {
  const version = readAppVersion();
  const candidates = [];

  for (const single of ["index.html", "play.html", "nap.html", "manifest.json", "sw.js"]) {
    const abs = path.join(ROOT, single);
    if (fs.existsSync(abs)) candidates.push({ rel: single, abs });
  }

  for (const dir of ["src", "public/libs", "public/src", "public/res", "native_cpp/Content/src_override"]) {
    walkDir(dir, candidates);
  }

  const files = {};
  let totalBytes = 0;
  for (const item of candidates) {
    if (item.rel === "public/app_manifest.json") continue;
    const { hash, size } = hashFile(item.abs);
    files[item.rel] = hash;
    totalBytes += size;
  }

  const manifest = {
    version,
    generatedAt: new Date().toISOString(),
    fileCount: Object.keys(files).length,
    totalBytes,
    files,
  };

  const outPath = path.join(ROOT, "public", "app_manifest.json");
  fs.writeFileSync(outPath, JSON.stringify(manifest), "utf8");
  console.log(
    `[build_app_manifest] Wrote ${outPath} (version=${version}, files=${manifest.fileCount}, total=${(totalBytes / 1048576).toFixed(2)} MB)`
  );
}

main();
