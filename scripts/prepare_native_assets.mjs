#!/usr/bin/env node
/**
 * Prepares a clean, self-contained bundle of all InuYasha Web client assets
 * (index.html, manifest.json, src/, public/libs/, public/src/, public/res/, public/app_manifest.json)
 * into a target directory (e.g., native_apps/electron/app_assets or native_apps/capacitor/www).
 *
 * Options:
 *   --out <dir>        Destination folder (required)
 *   --hydrate-remote   If public/res/ is missing (e.g., on GitHub Actions where public/res/ is gitignored),
 *                      download all missing files listed in public/app_manifest.json from Cloudflare Workers.
 *   --remote-base <u..> Base URL for remote hydration (default: https://inuyasha-web.huud09052009.workers.dev)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function parseArgs() {
  const args = process.argv.slice(2);
  let outDir = "";
  let hydrateRemote = false;
  let remoteBase = "https://inuyasha-web.huud09052009.workers.dev";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) outDir = args[++i];
    else if (args[i] === "--hydrate-remote") hydrateRemote = true;
    else if (args[i] === "--remote-base" && args[i + 1]) remoteBase = args[++i].replace(/\/+$/, "");
  }
  if (!outDir) {
    console.error("Usage: node scripts/prepare_native_assets.mjs --out <dir> [--hydrate-remote]");
    process.exit(1);
  }
  return { outDir: path.resolve(ROOT, outDir), hydrateRemote, remoteBase };
}

function copyRecursive(src, dst) {
  if (!fs.existsSync(src)) return 0;
  const st = fs.statSync(src);
  if (st.isFile()) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return 1;
  }
  let count = 0;
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name.startsWith(".")) continue;
    count += copyRecursive(path.join(src, ent.name), path.join(dst, ent.name));
  }
  return count;
}

const MANIFEST_API_BASE = "https://inuyasha-server.onrender.com";
const CODE_HOST_BASE = "https://inuyasha.onrender.com";

async function hydrateMissingFromRemote(outDir, remoteBase) {
  let manifestPath = path.join(outDir, "public", "app_manifest.json");
  let manifest = null;
  if (fs.existsSync(manifestPath)) {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } else {
    const manifestOrigin = remoteBase.includes(".workers.dev") ? MANIFEST_API_BASE : remoteBase;
    console.log(`[prepare_native_assets] Fetching remote app_manifest.json from ${manifestOrigin}...`);
    const res = await fetch(`${manifestOrigin}/public/app_manifest.json?t=${Date.now()}`);
    if (!res.ok) throw new Error(`Failed to fetch remote app_manifest.json: HTTP ${res.status}`);
    manifest = await res.json();
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");
  }

  const missing = [];
  for (const rel of Object.keys(manifest.files || {})) {
    const abs = path.join(outDir, rel);
    if (!fs.existsSync(abs)) {
      missing.push(rel);
    }
  }
  if (missing.length === 0) {
    console.log("[prepare_native_assets] All manifest files already present locally.");
    return;
  }

  console.log(`[prepare_native_assets] Downloading ${missing.length} missing assets from ${remoteBase}...`);
  let done = 0;
  let failed = 0;
  let idx = 0;
  const concurrency = 16;

  async function worker() {
    while (idx < missing.length) {
      const rel = missing[idx++];
      const dst = path.join(outDir, rel);
      let ok = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const fileBase = (!rel.startsWith("public/res/") && remoteBase.includes(".workers.dev"))
            ? CODE_HOST_BASE
            : remoteBase;
          const url = `${fileBase}/${rel.split("/").map(encodeURIComponent).join("/")}`;
          const res = await fetch(url);
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            fs.mkdirSync(path.dirname(dst), { recursive: true });
            fs.writeFileSync(dst, buf);
            ok = true;
            break;
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
      }
      if (!ok) failed++;
      done++;
      if (done % 500 === 0 || done === missing.length) {
        console.log(`[prepare_native_assets] Hydrated ${done}/${missing.length} (failed=${failed})`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, missing.length) }, worker));
  if (failed > 0) {
    console.warn(`[prepare_native_assets] Warning: ${failed} files failed to download.`);
  }
}

async function main() {
  const { outDir, hydrateRemote, remoteBase } = parseArgs();
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  let copied = 0;
  for (const single of ["index.html", "play.html", "nap.html", "manifest.json", "sw.js"]) {
    copied += copyRecursive(path.join(ROOT, single), path.join(outDir, single));
  }
  for (const dir of ["src", "public/libs", "public/src", "public/res"]) {
    copied += copyRecursive(path.join(ROOT, dir), path.join(outDir, dir));
  }
  if (fs.existsSync(path.join(ROOT, "public", "app_manifest.json"))) {
    copied += copyRecursive(
      path.join(ROOT, "public", "app_manifest.json"),
      path.join(outDir, "public", "app_manifest.json")
    );
  }

  console.log(`[prepare_native_assets] Copied ${copied} local files into ${outDir}`);
  if (hydrateRemote) {
    await hydrateMissingFromRemote(outDir, remoteBase);
  }
}

main().catch((err) => {
  console.error("[prepare_native_assets] Error:", err);
  process.exit(1);
});
