#!/usr/bin/env node
/**
 * Prepares the pure C++ Axmol/Cocos2d-x runtime Content/ directory for InuYasha Native C++
 * (Windows .exe, Android .apk, iOS .ipa — NO WebView, NO Web JSON bundles).
 *
 * Copies into <out> (default: native_cpp/Content):
 *   1. public/src/**\/*.lua   -> <out>/src/**\/*.lua  (raw Lua only; excludes web JSON bundles & chunks/)
 *   2. public/res/**\/*       -> <out>/res/**\/*      (textures, Spine .skel/.atlas/.png, fonts, audio)
 *   3. public/app_manifest.json -> <out>/app_manifest.json (baseline SHA-256 manifest for C++ OTA)
 *   4. native_cpp/Content/src_override/**\/*.lua -> preserved in-place or copied to <out>/src_override/
 *
 * Options:
 *   --out <dir>           Destination Content folder (default: native_cpp/Content)
 *   --hydrate-remote      Download missing public/res/* and public/src/*.lua listed in
 *                         app_manifest.json from Cloudflare Workers (for GitHub Actions CI
 *                         where public/res/ is gitignored)
 *   --remote-base <url>   Remote asset origin (default: https://inuyasha-web.huud09052009.workers.dev)
 *   --concurrency <n>     Concurrent download workers for --hydrate-remote (default: 16)
 *   --clean               Remove existing <out>/src and <out>/res before copying
 *                         (NEVER deletes native_cpp/Content/src_override/)
 *   --strict              Exit non-zero if any remote asset fails to download
 *   --dry-run             Print planned actions without writing files
 *   --help                Show usage
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NATIVE_CPP_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(NATIVE_CPP_ROOT, "..");
const DEFAULT_OUT = path.join(NATIVE_CPP_ROOT, "Content");
const OVERRIDE_SRC_DIR = path.join(NATIVE_CPP_ROOT, "Content", "src_override");
const DEFAULT_REMOTE_BASE = "https://inuyasha-web.huud09052009.workers.dev";
const MANIFEST_API_BASE = "https://inuyasha-server.onrender.com";
const CODE_HOST_BASE = "https://inuyasha.onrender.com";

function printHelp() {
  console.log(
    [
      "Usage: node native_cpp/scripts/prepare_cpp_assets.mjs [options]",
      "",
      "Options:",
      "  --out <dir>           Destination Content dir (default: native_cpp/Content)",
      "  --hydrate-remote      Fetch missing public/res/* and public/src/*.lua from remote server",
      `  --remote-base <url>   Base URL (default: ${DEFAULT_REMOTE_BASE})`,
      "  --concurrency <n>     Parallel download count (default: 16)",
      "  --clean               Clean <out>/src and <out>/res before copy (preserves src_override/)",
      "  --strict              Exit with code 1 if any remote download fails",
      "  --dry-run             Report planned file counts without copying or downloading",
      "  --help                Print this help message",
    ].join("\n")
  );
}

function parseArgs(argv) {
  let outDir = DEFAULT_OUT;
  let hydrateRemote = false;
  let remoteBase = DEFAULT_REMOTE_BASE;
  let concurrency = 16;
  let clean = false;
  let strict = false;
  let dryRun = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else if (arg === "--out" && argv[i + 1]) {
      const raw = argv[++i];
      outDir = path.isAbsolute(raw) ? raw : path.resolve(REPO_ROOT, raw);
    } else if (arg === "--hydrate-remote") {
      hydrateRemote = true;
    } else if (arg === "--remote-base" && argv[i + 1]) {
      remoteBase = argv[++i].replace(/\/+$/, "");
    } else if (arg === "--concurrency" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= 64) {
        concurrency = parsed;
      }
    } else if (arg === "--clean") {
      clean = true;
    } else if (arg === "--strict") {
      strict = true;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else {
      console.error(`[prepare_cpp_assets] Unknown argument: ${arg}`);
      printHelp();
      process.exit(1);
    }
  }

  return { outDir, hydrateRemote, remoteBase, concurrency, clean, strict, dryRun };
}

function isSamePath(a, b) {
  const pa = path.resolve(a);
  const pb = path.resolve(b);
  return process.platform === "win32"
    ? pa.toLowerCase() === pb.toLowerCase()
    : pa === pb;
}

/**
 * Returns true if a relative path under public/src/ should be copied for the pure C++ runtime.
 * Explicitly excludes Web-only JSON bundles (chunks/, lua_boot_bundle.json, lua_manifest.json, *.json).
 */
function isRawLuaSource(relPosix) {
  const lower = relPosix.toLowerCase();
  if (lower.startsWith("chunks/") || lower.includes("/chunks/")) return false;
  if (lower.endsWith(".json")) return false;
  return lower.endsWith(".lua");
}

/**
 * Maps a manifest key (from public/app_manifest.json) to a destination path relative to Content/,
 * or returns null for Web-only assets that the C++ runtime does not need.
 */
function mapManifestKeyToContentRel(manifestKey) {
  const normalized = String(manifestKey || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized.startsWith("public/res/")) {
    const sub = normalized.slice("public/res/".length);
    if (!sub || sub.startsWith(".") || sub.includes("/.")) return null;
    return `res/${sub}`;
  }
  if (normalized.startsWith("public/src/")) {
    const sub = normalized.slice("public/src/".length);
    if (!sub || !isRawLuaSource(sub)) return null;
    return `src/${sub}`;
  }
  return null;
}

function copyFilteredTree(srcRoot, dstRoot, filterFn, dryRun) {
  if (!fs.existsSync(srcRoot)) return { copied: 0, skipped: 0 };
  let copied = 0;
  let skipped = 0;

  function walk(curSrc, relPrefix) {
    const entries = fs.readdirSync(curSrc, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name.startsWith(".")) continue;
      const relPosix = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      const absSrc = path.join(curSrc, ent.name);
      if (ent.isDirectory()) {
        if (filterFn && filterFn(relPosix, true) === false) {
          skipped++;
          continue;
        }
        walk(absSrc, relPosix);
      } else if (ent.isFile()) {
        if (filterFn && !filterFn(relPosix, false)) {
          skipped++;
          continue;
        }
        if (!dryRun) {
          const absDst = path.join(dstRoot, ...relPosix.split("/"));
          fs.mkdirSync(path.dirname(absDst), { recursive: true });
          fs.copyFileSync(absSrc, absDst);
        }
        copied++;
      }
    }
  }

  walk(srcRoot, "");
  return { copied, skipped };
}

function countLuaFiles(dir) {
  if (!fs.existsSync(dir)) return 0;
  let count = 0;
  function walk(cur) {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name.startsWith(".")) continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.toLowerCase().endsWith(".lua")) count++;
    }
  }
  walk(dir);
  return count;
}

async function fetchManifest(outDir, remoteBase, dryRun) {
  const localManifest = path.join(REPO_ROOT, "public", "app_manifest.json");
  const outManifest = path.join(outDir, "app_manifest.json");

  if (fs.existsSync(localManifest)) {
    const raw = fs.readFileSync(localManifest, "utf8");
    const parsed = JSON.parse(raw);
    if (!dryRun) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(outManifest, raw, "utf8");
    }
    return { manifest: parsed, source: "local" };
  }

  if (fs.existsSync(outManifest)) {
    const parsed = JSON.parse(fs.readFileSync(outManifest, "utf8"));
    return { manifest: parsed, source: "existing-out" };
  }

  const manifestOrigin = remoteBase.includes(".workers.dev") ? MANIFEST_API_BASE : remoteBase;
  console.log(`[prepare_cpp_assets] Fetching remote app_manifest.json from ${manifestOrigin}...`);
  const res = await fetch(`${manifestOrigin}/public/app_manifest.json?t=${Date.now()}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch remote app_manifest.json: HTTP ${res.status}`);
  }
  const text = await res.text();
  const parsed = JSON.parse(text);
  if (!dryRun) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(outManifest, text, "utf8");
  }
  return { manifest: parsed, source: "remote" };
}

async function hydrateMissingFromRemote(outDir, remoteBase, concurrency, dryRun) {
  const { manifest, source } = await fetchManifest(outDir, remoteBase, dryRun);
  const files = manifest?.files || {};
  const missing = [];

  for (const manifestKey of Object.keys(files)) {
    const contentRel = mapManifestKeyToContentRel(manifestKey);
    if (!contentRel) continue;
    const dst = path.join(outDir, ...contentRel.split("/"));
    if (!fs.existsSync(dst)) {
      missing.push({ manifestKey, contentRel, dst });
    }
  }

  if (missing.length === 0) {
    console.log(
      `[prepare_cpp_assets] Manifest (${source}, version=${manifest?.version || "unknown"}): all native assets present locally.`
    );
    return { hydrated: 0, failed: 0 };
  }

  if (dryRun) {
    console.log(
      `[prepare_cpp_assets] [dry-run] Would hydrate ${missing.length} missing native assets from ${remoteBase}`
    );
    return { hydrated: missing.length, failed: 0 };
  }

  console.log(
    `[prepare_cpp_assets] Hydrating ${missing.length} missing native assets from ${remoteBase} (concurrency=${concurrency})...`
  );

  let done = 0;
  let hydrated = 0;
  let failed = 0;
  let nextIndex = 0;
  const failedSample = [];

  async function worker() {
    while (nextIndex < missing.length) {
      const item = missing[nextIndex++];
      const fileOrigin = (!item.manifestKey.startsWith("public/res/") && remoteBase.includes(".workers.dev"))
        ? CODE_HOST_BASE
        : remoteBase;
      const encodedUrl = `${fileOrigin}/${item.manifestKey
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`;
      let ok = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch(encodedUrl);
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            fs.mkdirSync(path.dirname(item.dst), { recursive: true });
            fs.writeFileSync(item.dst, buf);
            ok = true;
            break;
          }
        } catch {
          // retry with backoff
        }
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
      if (ok) {
        hydrated++;
      } else {
        failed++;
        if (failedSample.length < 10) failedSample.push(item.manifestKey);
      }
      done++;
      if (done % 500 === 0 || done === missing.length) {
        console.log(
          `[prepare_cpp_assets] Hydrated ${done}/${missing.length} (ok=${hydrated}, failed=${failed})`
        );
      }
    }
  }

  const workerCount = Math.min(concurrency, missing.length);
  await Promise.all(Array.from({ length: workerCount }, worker));

  if (failed > 0) {
    console.warn(
      `[prepare_cpp_assets] Warning: ${failed} assets failed to download. Sample: ${failedSample.join(", ")}`
    );
  }
  return { hydrated, failed };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { outDir, hydrateRemote, remoteBase, concurrency, clean, strict, dryRun } = opts;

  const outSrcDir = path.join(outDir, "src");
  const outResDir = path.join(outDir, "res");
  const outOverrideDir = path.join(outDir, "src_override");

  if (!dryRun) {
    fs.mkdirSync(outDir, { recursive: true });
    if (clean) {
      // Never delete src_override/ — it holds tracked native C++ boot compatibility shims.
      fs.rmSync(outSrcDir, { recursive: true, force: true });
      fs.rmSync(outResDir, { recursive: true, force: true });
    }
  }

  // 1. Copy raw Lua source files from public/src/ (excluding web JSON bundles & chunks/)
  const publicSrcDir = path.join(REPO_ROOT, "public", "src");
  const luaStats = copyFilteredTree(
    publicSrcDir,
    outSrcDir,
    (relPosix, isDir) => {
      if (isDir) {
        const lower = relPosix.toLowerCase();
        return lower !== "chunks" && !lower.endsWith("/chunks");
      }
      return isRawLuaSource(relPosix);
    },
    dryRun
  );

  // 2. Copy game resources from public/res/ (when available locally)
  const publicResDir = path.join(REPO_ROOT, "public", "res");
  const resStats = copyFilteredTree(publicResDir, outResDir, null, dryRun);

  // 3. Copy public/app_manifest.json into <out>/app_manifest.json
  const localManifest = path.join(REPO_ROOT, "public", "app_manifest.json");
  let manifestCopied = false;
  if (fs.existsSync(localManifest)) {
    if (!dryRun) {
      fs.copyFileSync(localManifest, path.join(outDir, "app_manifest.json"));
    }
    manifestCopied = true;
  }

  // 4. Handle native_cpp/Content/src_override/*.lua
  let overrideCount = 0;
  if (isSamePath(OVERRIDE_SRC_DIR, outOverrideDir)) {
    overrideCount = countLuaFiles(OVERRIDE_SRC_DIR);
  } else if (fs.existsSync(OVERRIDE_SRC_DIR)) {
    const ov = copyFilteredTree(
      OVERRIDE_SRC_DIR,
      outOverrideDir,
      (relPosix, isDir) => isDir || relPosix.toLowerCase().endsWith(".lua"),
      dryRun
    );
    overrideCount = ov.copied;
  }

  console.log(
    `[prepare_cpp_assets] ${dryRun ? "[dry-run] " : ""}Target: ${outDir} | ` +
      `raw Lua: ${luaStats.copied} (skipped web bundles: ${luaStats.skipped}) | ` +
      `local res: ${resStats.copied} | ` +
      `src_override Lua: ${overrideCount} | ` +
      `app_manifest.json: ${manifestCopied ? "copied" : hydrateRemote ? "will fetch remote" : "missing"}`
  );

  // 5. Optionally hydrate missing public/res/* and public/src/*.lua from Cloudflare Workers
  let hydrateResult = { hydrated: 0, failed: 0 };
  if (hydrateRemote) {
    hydrateResult = await hydrateMissingFromRemote(outDir, remoteBase, concurrency, dryRun);
    if (strict && hydrateResult.failed > 0) {
      console.error(`[prepare_cpp_assets] Failing due to --strict (${hydrateResult.failed} downloads failed).`);
      process.exit(1);
    }
  }
}

main().catch((err) => {
  console.error("[prepare_cpp_assets] Fatal error:", err);
  process.exit(1);
});
