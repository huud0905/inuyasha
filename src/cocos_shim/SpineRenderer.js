// Round 28 renderer patch SHA-256 82f52b98a121b7bdb593c719615fe14a151e36cc9ce9cc02e549384070de9ef7
const isIOSRuntime =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1));
const isMobileRuntime =
  typeof navigator !== 'undefined' &&
  (isIOSRuntime || /Mobi|Android/i.test(navigator.userAgent || ''));

const dataCache = new Map();
const instanceCache = new Map();
const failedPaths = new Set();
const activeSpineContainers = new Set();
const spinePool = new Map(); // key = `${skelPath}|${atlasPath}` -> Array<PIXI.Container>
let spinePoolTotal = 0;
const MAX_POOL_PER_KEY = isIOSRuntime ? 2 : 4;
const MAX_POOL_TOTAL = isIOSRuntime ? 12 : 36;

// Web-only half-res WebP VFX manifest (leaves original PNGs 100% untouched for Native Win/APK/IPA)
let vfxWebpManifest = null;
let vfxWebpManifestPromise = null;
const supportsWebP = (() => {
  try {
    if (typeof document === 'undefined') return false;
    const c = document.createElement('canvas');
    if (!c || typeof c.toDataURL !== 'function') return false;
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
})();

export function initVfxWebpManifest() {
  if (!supportsWebP || vfxWebpManifest !== null) return Promise.resolve(vfxWebpManifest);
  if (vfxWebpManifestPromise) return vfxWebpManifestPromise;
  vfxWebpManifestPromise = fetch('public/res/vfx_webp/manifest.json?v=20261208r396')
    .then((r) => (r.ok ? r.json() : null))
    .then((json) => {
      vfxWebpManifest = (json && typeof json === 'object') ? json : {};
      return vfxWebpManifest;
    })
    .catch(() => {
      vfxWebpManifest = {};
      return vfxWebpManifest;
    });
  return vfxWebpManifestPromise;
}

// Throttled background battle VFX preloader (max 3 concurrent)
const preloadQueue = [];
const preloadedBattleKeys = new Set();
let preloadInFlight = 0;
const MAX_PRELOAD_CONCURRENCY = 3;
let commonBattleVfxQueued = false;

function pumpPreloadQueue() {
  while (preloadInFlight < MAX_PRELOAD_CONCURRENCY && preloadQueue.length > 0) {
    const next = preloadQueue.shift();
    if (!next) continue;
    preloadInFlight++;
    Promise.resolve(loadSpineData(next.skel, next.atlas || ''))
      .catch(() => {})
      .finally(() => {
        preloadInFlight = Math.max(0, preloadInFlight - 1);
        if (preloadQueue.length > 0) {
          setTimeout(pumpPreloadQueue, 0);
        }
      });
  }
}

function enqueueSpinePreload(skelPath, atlasPath = '') {
  if (!skelPath) return;
  if (isIOSRuntime && dataCache.size >= 14) return;
  const clean = resolveResPath(skelPath);
  if (!clean || preloadedBattleKeys.has(clean)) return;
  preloadedBattleKeys.add(clean);
  preloadQueue.push({ skel: clean, atlas: atlasPath });
  pumpPreloadQueue();
}

export function preloadBattleVfxForHero(heroSkelPath) {
  if (!resIndex?.byName || !heroSkelPath) return;
  const base = String(heroSkelPath).split('/').pop().toLowerCase();
  const m = base.match(/^hero_(.+)\.skel$/);
  if (!m) return;
  const stem = m[1];
  if (!stem || stem.length < 2) return;
  const byName = resIndex.byName;
  const prefixA = `effect_${stem}_`;
  const prefixB = `effcet_${stem}_`;
  const exactA = `effect_${stem}.skel`;
  for (const name of Object.keys(byName)) {
    if (!name.endsWith('.skel')) continue;
    const low = name.toLowerCase();
    if (low === exactA || low.startsWith(prefixA) || low.startsWith(prefixB)) {
      enqueueSpinePreload(byName[name]);
    }
  }
}

export function preloadUiAndHeroSpines(names = []) {
  if (!resIndex?.byName) return;
  const list = [
    'effect_ui_renwuqianghua.skel',
    'effect_ui_renwutupo.skel',
    'effect_ui_zhuangbeiqianghua.skel',
    'effect_ui_baowuqianghua.skel',
    ...(Array.isArray(names) ? names : []),
  ];
  for (const raw of list) {
    if (!raw) continue;
    const base = String(raw).trim();
    const withExt = /\.skel$/i.test(base) ? base : `${base}.skel`;
    const resolved = resIndex.byName[withExt] || resIndex.byName[withExt.toLowerCase()];
    if (resolved) enqueueSpinePreload(resolved);
  }
}

export function preloadCommonBattleVfx() {
  if (isIOSRuntime) return;
  if (commonBattleVfxQueued || !resIndex?.byName) return;
  commonBattleVfxQueued = true;
  const commonNames = [
    'effect_buff_tongyinujichufa.skel',
    'effect_buff_tongyichufa.skel',
    'effect_tongyi_qitiaoyanchen.skel',
    'effect_tongyi_yanchen.skel',
    'effect_tongyi_zhandouchuxian.skel',
    'effect_tongyisiwang.skel',
    'effect_ui_shifang.skel',
    'effect_flashCamera.skel',
  ];
  for (const name of commonNames) {
    const resolved = resIndex.byName[name] || resIndex.byName[name.toLowerCase()];
    if (resolved) enqueueSpinePreload(resolved);
  }
}

let resIndex = null;
let tickerAdded = false;
let externalClockActive = false;
let gpuPrewarmHandler = null;
const MAX_SPINE_DT = 0.08;

export function setResIndex(idx) {
  resIndex = idx || null;
  if (supportsWebP) void initVfxWebpManifest();
}

export function setGpuPrewarmHandler(fn) {
  gpuPrewarmHandler = typeof fn === 'function' ? fn : null;
}

// Per-frame Spine batch telemetry exposed via window.__INU_PERF__
const spineBatchStats = {
  slots: 0,
  batches: 0,
  culledVfx: 0,
  visibleBattleVfx: 0,
  poolHits: 0,
  poolSize: 0,
  vfxWebpHits: 0,
  skippedUvUploads: 0,
};
export function getSpineBatchStats() {
  return { ...spineBatchStats, poolSize: spinePoolTotal };
}

export function invalidateSpineVfxState() {
  for (const container of activeSpineContainers) {
    if (!container || container.destroyed) {
      activeSpineContainers.delete(container);
      continue;
    }
    container._needsMeshSync = true;
    container._meshAccum = 0;
  }
}

const pendingDecodedBaseTextures = new Map();

export async function loadDecodedBaseTexture(url, options = {}) {
  const rawUrl = String(url || '');
  if (!rawUrl) throw new Error('Empty texture URL');
  const absUrl = typeof document !== 'undefined' ? new URL(rawUrl, document.baseURI).href : rawUrl;
  const btCache = PIXI.utils?.BaseTextureCache || {};

  let cachedBt = btCache[rawUrl] || btCache[absUrl];
  if (cachedBt && (cachedBt.destroyed || cachedBt.resource?.error)) {
    if (btCache[rawUrl] === cachedBt) delete btCache[rawUrl];
    if (btCache[absUrl] === cachedBt) delete btCache[absUrl];
    if (typeof PIXI.BaseTexture?.removeFromCache === 'function') {
      try { PIXI.BaseTexture.removeFromCache(cachedBt); } catch { /* ignore */ }
    }
    cachedBt = null;
  }
  if (cachedBt) {
    if (!cachedBt.valid) {
      await new Promise((resolve, reject) => {
        const onLoaded = () => {
          cachedBt.off('error', onError);
          resolve();
        };
        const onError = () => {
          cachedBt.off('loaded', onLoaded);
          if (btCache[rawUrl] === cachedBt) delete btCache[rawUrl];
          if (btCache[absUrl] === cachedBt) delete btCache[absUrl];
          if (typeof PIXI.BaseTexture?.removeFromCache === 'function') {
            try { PIXI.BaseTexture.removeFromCache(cachedBt); } catch { /* ignore */ }
          }
          reject(new Error(`Could not load texture ${rawUrl}`));
        };
        cachedBt.once('loaded', onLoaded);
        cachedBt.once('error', onError);
      });
    }
    if (!cachedBt.destroyed && cachedBt.valid) return cachedBt;
  }

  const inflight = pendingDecodedBaseTextures.get(absUrl);
  if (inflight) {
    const shared = await inflight;
    if (shared && !shared.destroyed && shared.valid) {
      if (typeof PIXI.BaseTexture?.addToCache === 'function') {
        if (!btCache[rawUrl]) PIXI.BaseTexture.addToCache(shared, rawUrl);
        if (!btCache[absUrl]) PIXI.BaseTexture.addToCache(shared, absUrl);
      } else {
        btCache[rawUrl] = shared;
        btCache[absUrl] = shared;
      }
      return shared;
    }
  }

  const task = (async () => {
    try {
      const img = new Image();
      img.crossOrigin = options.crossOrigin || 'anonymous';
      img.decoding = 'async';
      img.src = absUrl;

      if (typeof img.decode === 'function') {
        await img.decode();
      } else {
        await new Promise((resolve, reject) => {
          if (img.complete && img.naturalWidth > 0) return resolve();
          img.onload = () => resolve();
          img.onerror = () => reject(new Error(`Could not load image ${rawUrl}`));
        });
      }
      if (!(img.naturalWidth > 0)) {
        throw new Error(`Decoded image has zero dimensions: ${rawUrl}`);
      }

      const bt = new PIXI.BaseTexture(img, {
        alphaMode: PIXI.ALPHA_MODES?.PREMULTIPLY_ON_UPLOAD,
        ...options,
      });
      if (bt.resource && !bt.resource.url) bt.resource.url = absUrl;
      if (typeof PIXI.BaseTexture?.addToCache === 'function') {
        PIXI.BaseTexture.addToCache(bt, rawUrl);
        if (absUrl !== rawUrl) PIXI.BaseTexture.addToCache(bt, absUrl);
      } else {
        btCache[rawUrl] = bt;
        btCache[absUrl] = bt;
      }
      return bt;
    } catch {
      const fallbackBt = PIXI.BaseTexture.from(rawUrl, {
        alphaMode: PIXI.ALPHA_MODES?.PREMULTIPLY_ON_UPLOAD,
        ...options,
      });
      const evictFailedFallback = () => {
        if (btCache[rawUrl] === fallbackBt) delete btCache[rawUrl];
        if (btCache[absUrl] === fallbackBt) delete btCache[absUrl];
        if (typeof PIXI.BaseTexture?.removeFromCache === 'function') {
          try { PIXI.BaseTexture.removeFromCache(fallbackBt); } catch { /* ignore */ }
        }
        try {
          if (!fallbackBt.destroyed) fallbackBt.destroy();
        } catch { /* ignore */ }
      };
      if (!fallbackBt.valid) {
        if (fallbackBt.resource?.error || fallbackBt.destroyed) {
          evictFailedFallback();
          throw new Error(`Could not load fallback texture ${rawUrl}`);
        }
        await new Promise((resolve, reject) => {
          const onLoaded = () => {
            fallbackBt.off('error', onError);
            resolve();
          };
          const onError = () => {
            fallbackBt.off('loaded', onLoaded);
            evictFailedFallback();
            reject(new Error(`Could not load fallback texture ${rawUrl}`));
          };
          fallbackBt.once('loaded', onLoaded);
          fallbackBt.once('error', onError);
        });
      }
      return fallbackBt;
    } finally {
      pendingDecodedBaseTextures.delete(absUrl);
    }
  })();

  pendingDecodedBaseTextures.set(absUrl, task);
  return task;
}

export function resolveResPath(rawPath) {
  if (!rawPath) return '';
  const clean = String(rawPath)
    .replace(/^\/+/, '')
    .replace(/^public\/res\//i, '')
    .replace(/^res\//i, '');
  if (!clean) return '';

  if (resIndex?.sizes?.[clean]) return clean;
  if (resIndex?.byName?.[clean]) return resIndex.byName[clean];

  const basename = clean.split('/').pop();
  if (resIndex?.byName?.[basename]) return resIndex.byName[basename];

  return clean;
}

export function tickActiveSpines(dt, stage, schedulerTimeScale = 1) {
  externalClockActive = true;
  const safeDt = Math.min(MAX_SPINE_DT, Math.max(0, Number.isFinite(dt) ? dt : 0));
  const scale = Number.isFinite(schedulerTimeScale) && schedulerTimeScale >= 0 ? schedulerTimeScale : 1;
  const effectiveDt = safeDt * scale;
  const targetStage = stage || window.cc?.Director?.getInstance?.()?._app?.stage;
  if (targetStage && !targetStage.destroyed && activeSpineContainers.size > 0) {
    try { targetStage.updateTransform(); } catch {}
  }
  spineBatchStats.culledVfx = 0;
  let visibleBattleVfxCount = 0;
  const visibleBattlePositions = [];
  let totalSlots = 0;
  let totalBatches = 0;
  for (const container of activeSpineContainers) {
    if (container.destroyed) {
      activeSpineContainers.delete(container);
      continue;
    }
    visibleBattleVfxCount = updateSpineContainer(
      container,
      effectiveDt,
      targetStage,
      visibleBattleVfxCount,
      visibleBattlePositions
    );
    if (container._spineData && container._spineData.meshContainer?.visible) {
      totalSlots += container._lastSlotCount || 0;
      totalBatches += container._lastBatchCount || 0;
    }
  }
  spineBatchStats.slots = totalSlots;
  spineBatchStats.batches = totalBatches;
  spineBatchStats.visibleBattleVfx = visibleBattleVfxCount;
  globalThis.__INU_VISIBLE_BATTLE_VFX__ = visibleBattleVfxCount;
}

function ensureTicker() {
  if (tickerAdded || externalClockActive) return;
  tickerAdded = true;
  const ticker = window.PIXI && (PIXI.Ticker.shared || PIXI.Ticker.system);
  if (ticker) {
    ticker.add((deltaFrames) => {
      if (externalClockActive) return;
      const elapsed = (ticker.deltaMS ?? deltaFrames * 16.66) / 1000;
      const dt = Math.min(MAX_SPINE_DT, Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0);
      const stage = window.cc?.Director?.getInstance?.()?._app?.stage;
      const scale = Number(globalThis.__INU_SCHED_TIME_SCALE__ ?? 1);
      const effectiveDt = dt * (Number.isFinite(scale) && scale >= 0 ? scale : 1);
      for (const container of activeSpineContainers) {
        if (!container || container.destroyed) {
          activeSpineContainers.delete(container);
          continue;
        }
        updateSpineContainer(container, effectiveDt, stage);
      }
    });
  }
}

const REGION_INDICES = new Uint16Array([0, 1, 2, 0, 2, 3]);
const FULL_REGION_UVS = new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]);
const isUnlockEffect = (path) => /(?:^|[/\\])effect_ui_dengjikaifang\.skel$/i.test(path);
const isSkillTitleEffect = (path) => /(?:^|[/\\])effect_zitiqieping_ziti\d*\.skel$/i.test(String(path || ''));
const overrideTextureCache = new Map();
const overrideTextureWaiters = new Map();

// Fix spine21.js binary additive-blending bug:
// parseSpine21Binary() sets boolean `slot.additive = true`, whereas SkeletonJson.readSkeletonData()
// checks `slotMap["additive"] == "true"` (in JS, `true == "true"` is false!), silently stripping
// additive blending from 238/504 .skel files (868 VFX slots) and causing opaque black boxes in battle.
export function ensureSpine21BlendPatch(spine) {
  const proto = spine?.SkeletonJson?.prototype;
  if (!proto || proto._inuBlendPatched || typeof proto.readSkeletonData !== 'function') return;
  const origReadSkeletonData = proto.readSkeletonData;
  proto.readSkeletonData = function (root, name) {
    const slotBlends = [];
    if (root && Array.isArray(root.slots)) {
      for (let i = 0; i < root.slots.length; i++) {
        const s = root.slots[i];
        if (!s || typeof s !== 'object') continue;
        const rawBlend = typeof s.blend === 'string' ? s.blend.toLowerCase() : '';
        if (s.additive === true || s.additive === 'true' || s.additive === 1 || rawBlend === 'additive') {
          s.additive = 'true';
        }
        if (rawBlend === 'multiply' || rawBlend === 'screen') {
          slotBlends.push([i, rawBlend]);
        }
      }
    }
    const skeletonData = origReadSkeletonData.call(this, root, name);
    if (skeletonData && Array.isArray(skeletonData.slots)) {
      for (let i = 0; i < slotBlends.length; i++) {
        const [idx, mode] = slotBlends[i];
        if (skeletonData.slots[idx]) skeletonData.slots[idx].blendMode = mode;
      }
    }
    return skeletonData;
  };
  proto._inuBlendPatched = true;
}

function resolveSpineSlotBlendMode(slot, container) {
  const nodeMode = container?._nodeBlendMode || null;
  if (nodeMode === 'add') return PIXI.BLEND_MODES.ADD;
  if (nodeMode === 'multiply') return PIXI.BLEND_MODES.MULTIPLY;
  if (nodeMode === 'screen') return PIXI.BLEND_MODES.SCREEN;
  if (slot?.data?.additiveBlending && !isUnlockEffect(container?._spinePath)) {
    return PIXI.BLEND_MODES.ADD;
  }
  if (slot?.data?.blendMode === 'multiply') return PIXI.BLEND_MODES.MULTIPLY;
  if (slot?.data?.blendMode === 'screen') return PIXI.BLEND_MODES.SCREEN;
  return PIXI.BLEND_MODES.NORMAL;
}

function createVietnameseSkillTexture(rawText) {
  const canvas = document.createElement('canvas');
  canvas.width = 984;
  canvas.height = 195;
  const ctx = canvas.getContext('2d');
  const label = String(rawText || '').trim().toLocaleUpperCase('vi-VN');
  let fontSize = 112;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  while (fontSize > 48) {
    ctx.font = `900 ${fontSize}px UTMCAFETA, "Arial Black", Arial, sans-serif`;
    if (ctx.measureText(label).width <= 900) break;
    fontSize -= 6;
  }
  const grad = ctx.createLinearGradient(0, 28, 0, 168);
  grad.addColorStop(0, '#FFF8B0');
  grad.addColorStop(0.45, '#FFD800');
  grad.addColorStop(1, '#FF9600');
  ctx.lineJoin = 'round';
  ctx.lineWidth = 16;
  ctx.strokeStyle = '#2B0D00';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.7)';
  ctx.shadowBlur = 8;
  ctx.strokeText(label, 492, 100);
  ctx.shadowBlur = 0;
  ctx.fillStyle = grad;
  ctx.fillText(label, 492, 100);
  const tex = PIXI.Texture.from(canvas);
  tex._isOwnedCanvasTex = true;
  return tex;
}

function getAttachmentOverrideTexture(spec, container) {
  if (!spec || spec === '__hide__') return { hidden: true };
  if (spec.startsWith('__vn_text__:')) {
    let tex = overrideTextureCache.get(spec);
    if (tex && (tex.destroyed || tex.baseTexture?.destroyed)) {
      overrideTextureCache.delete(spec);
      tex = null;
    } else if (tex) {
      overrideTextureCache.delete(spec);
      overrideTextureCache.set(spec, tex);
    }
    if (!tex) {
      tex = createVietnameseSkillTexture(spec.slice(12));
      overrideTextureCache.set(spec, tex);
    }
    return { texture: tex };
  }
  const resolved = resolveResPath(spec);
  if (!resolved) return { hidden: true };
  if (resIndex) {
    const basename = resolved.split('/').pop();
    const known = Boolean(resIndex.sizes?.[resolved] || resIndex.byName?.[resolved] || resIndex.byName?.[basename]);
    if (!known) return { hidden: true };
  }
  let tex = overrideTextureCache.get(resolved);
  if (tex && (tex.destroyed || tex.baseTexture?.destroyed)) {
    overrideTextureCache.delete(resolved);
    tex = null;
  } else if (tex) {
    overrideTextureCache.delete(resolved);
    overrideTextureCache.set(resolved, tex);
  }
  if (!tex) {
    const bust = /(?:^|\/)zj_(?:29\d{2}|90\d{2})\.png$/i.test(resolved) ? '?v=20261205r270' : '';
    const url = `public/res/${resolved}${bust}`;
    const absUrl = typeof document !== 'undefined' ? new URL(url, document.baseURI).href : url;
    const cachedBt = PIXI.utils?.BaseTextureCache?.[url] || PIXI.utils?.BaseTextureCache?.[absUrl];
    if (cachedBt && !cachedBt.destroyed && cachedBt.valid) {
      tex = new PIXI.Texture(cachedBt);
      overrideTextureCache.set(resolved, tex);
    } else {
      let waiters = overrideTextureWaiters.get(resolved);
      if (!waiters) {
        waiters = new Set();
        overrideTextureWaiters.set(resolved, waiters);
        loadDecodedBaseTexture(url, {
          alphaMode: PIXI.ALPHA_MODES?.PREMULTIPLY_ON_UPLOAD,
        })
          .then((bt) => {
            if (bt && !bt.destroyed && bt.valid) {
              overrideTextureCache.set(resolved, new PIXI.Texture(bt));
            }
          })
          .catch(() => {})
          .finally(() => {
            const pending = overrideTextureWaiters.get(resolved);
            overrideTextureWaiters.delete(resolved);
            if (pending) {
              for (const c of pending) {
                if (c && !c.destroyed) c._needsMeshSync = true;
              }
            }
          });
      }
      if (container && !container.destroyed) waiters.add(container);
      return { pending: true };
    }
  }
  if (!tex.baseTexture?.valid) {
    if (!container._pendingOverrideBts) container._pendingOverrideBts = new WeakSet();
    if (tex.baseTexture && !container._pendingOverrideBts.has(tex.baseTexture)) {
      container._pendingOverrideBts.add(tex.baseTexture);
      tex.baseTexture.once('loaded', () => {
        if (!container.destroyed) container._needsMeshSync = true;
      });
    }
    return { pending: true };
  }
  return { texture: tex };
}

function sameAttachmentTextures(a, b) {
  const keysA = a ? Object.keys(a) : [];
  const keysB = b ? Object.keys(b) : [];
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

async function loadSpineData(skelPath, atlasPathRaw) {
  const cleanSkel = skelPath
    .replace(/^\/+/, '')
    .replace(/^public\/res\//i, '')
    .replace(/^res\//i, '');
  const resolvedSkel = resolveResPath(cleanSkel);

  const atlasClean = atlasPathRaw
    ? atlasPathRaw
        .replace(/^\/+/, '')
        .replace(/^public\/res\//i, '')
        .replace(/^res\//i, '')
    : cleanSkel.replace(/\.(skel|json)$/i, '.atlas');
  const resolvedAtlas = resolveResPath(atlasClean);
  const dataKey = JSON.stringify([resolvedSkel, resolvedAtlas]);

  if (dataCache.has(dataKey)) {
    const cached = dataCache.get(dataKey);
    if (cached && typeof cached.then === 'function') {
      return cached;
    }
    const pages = cached?.atlas?.pages;
    const allPagesAlive = Array.isArray(pages) && pages.length > 0 &&
      pages.every((p) => p?.rendererObject && !p.rendererObject.destroyed);
    if (allPagesAlive) {
      dataCache.delete(dataKey);
      dataCache.set(dataKey, cached);
      return cached;
    }
    dataCache.delete(dataKey);
  }

  const promise = (async () => {
    const pageUrls = new Map();
    try {
      const spine = window.spine || window.Spine21?.spine;
      if (!spine) {
        throw new Error('window.spine is not defined (spine21.js missing)');
      }
      ensureSpine21BlendPatch(spine);

      const skelCacheBust = /(?:^|\/)(?:hero_quanyecha_kc|hero_shashengwan_btn)\.skel$/i.test(resolvedSkel) ? '?v=20261206r332' : '';
      const skelUrl = `public/res/${resolvedSkel}${skelCacheBust}`;
      const atlasUrl = `public/res/${resolvedAtlas}`;
      // Fetch .skel, .atlas, and WebP manifest in parallel to eliminate sequential network RTTs
      const [skelRes, atlasRes, webpMap] = await Promise.all([
        fetch(skelUrl),
        fetch(atlasUrl),
        supportsWebP ? initVfxWebpManifest() : Promise.resolve(null),
      ]);
      if (!skelRes.ok) throw new Error(`HTTP ${skelRes.status} fetching ${skelUrl}`);
      if (!atlasRes.ok) throw new Error(`HTTP ${atlasRes.status} fetching ${atlasUrl}`);
      const [arrayBuffer, atlasText] = await Promise.all([
        skelRes.arrayBuffer(),
        atlasRes.text(),
      ]);

      const dir = resolvedAtlas.includes('/')
        ? resolvedAtlas.substring(0, resolvedAtlas.lastIndexOf('/') + 1)
        : '';

      const pageOrigDims = new Map();
      const pageFallbackUrls = new Map();
      const atlas = new spine.Atlas(atlasText, {
        load: function (page, line) {
          const pageName = line.trim().replace(/\\/g, '/');
          const path = `${dir}${pageName}`.split('/').reduce((parts, part) => {
            if (part === '..') parts.pop();
            else if (part && part !== '.') parts.push(part);
            return parts;
          }, []).join('/');
          // Directory-qualified atlas pages take precedence over basename
          // aliases, which may identify a page belonging to another atlas.
          const resolvedPage = resIndex?.sizes?.[path] ? path : resolveResPath(path);
          const vfxCacheBust = /(?:^|\/)hero_quanyecha_kc\.png$/i.test(resolvedPage)
            ? '?v=20261206r332'
            : (/(?:^|\/)(?:effect_|effcet_)[^/]+\.png$/i.test(resolvedPage) ? '?v=20261130r124' : '');
          const pngUrl = `public/res/${resolvedPage}${vfxCacheBust}`;
          const webpMeta = (webpMap && resolvedPage) ? (webpMap[resolvedPage] || webpMap[resolvedPage.toLowerCase()]) : null;
          let textureUrl = pngUrl;
          if (webpMeta && Array.isArray(webpMeta) && webpMeta.length >= 2) {
            const webpRel = resolvedPage.replace(/\.png$/i, '.webp');
            textureUrl = `public/res/vfx_webp/${webpRel}?v=20261208r396`;
            pageOrigDims.set(page, webpMeta);
            pageFallbackUrls.set(page, pngUrl);
            spineBatchStats.vfxWebpHits++;
          }
          pageUrls.set(page, textureUrl);
          const cachedBt = PIXI.utils?.BaseTextureCache?.[textureUrl];
          if (cachedBt && !cachedBt.destroyed && cachedBt.valid) {
            page.rendererObject = cachedBt;
          }
        },
        unload: function () {},
      });

      await Promise.all(atlas.pages.map(async (page) => {
        let textureUrl = pageUrls.get(page);
        let bt = page.rendererObject;
        let usedWebp = pageOrigDims.has(page);
        if (!bt || bt.destroyed || !bt.valid) {
          try {
            bt = await loadDecodedBaseTexture(textureUrl, {
              alphaMode: PIXI.ALPHA_MODES.PREMULTIPLY_ON_UPLOAD,
            });
          } catch (webpErr) {
            const fallbackUrl = pageFallbackUrls.get(page);
            if (fallbackUrl && fallbackUrl !== textureUrl) {
              usedWebp = false;
              textureUrl = fallbackUrl;
              bt = await loadDecodedBaseTexture(fallbackUrl, {
                alphaMode: PIXI.ALPHA_MODES.PREMULTIPLY_ON_UPLOAD,
              });
            } else {
              throw webpErr;
            }
          }
          page.rendererObject = bt;
        }
        if (!bt?.valid) throw new Error(`Invalid atlas page ${textureUrl}`);
        if (gpuPrewarmHandler) gpuPrewarmHandler(bt);
        // CRITICAL: For downscaled WebP VFX textures, keep original atlas pixel dimensions
        // so Spine's atlas.updateUVs(page) produces exact normalized [0..1] UVs.
        const origDims = usedWebp ? pageOrigDims.get(page) : null;
        if (origDims && origDims[0] > 0 && origDims[1] > 0) {
          page.width = origDims[0];
          page.height = origDims[1];
        } else {
          page.width = bt.realWidth || bt.width || page.width;
          page.height = bt.realHeight || bt.height || page.height;
        }
        atlas.updateUVs(page);
      }));

      const attachmentLoader = new spine.AtlasAttachmentLoader(atlas);
      const binaryReader = new spine.SkeletonBinary(attachmentLoader);
      const skeletonData = binaryReader.readSkeletonData(arrayBuffer, resolvedSkel);

      const result = { skeletonData, atlas };
      if (dataCache.get(dataKey) === promise) {
        dataCache.set(dataKey, result);
      }
      return result;
    } catch (err) {
      if (!failedPaths.has(dataKey)) {
        failedPaths.add(dataKey);
        console.warn('[Spine] Asset load failed', {
          skeleton: resolvedSkel, atlas: resolvedAtlas, pages: [...pageUrls.values()],
        }, err);
      }
      if (dataCache.get(dataKey) === promise) {
        dataCache.set(dataKey, null);
      }
      return null;
    }
  })();

  dataCache.set(dataKey, promise);
  return promise;
}

let spinePreloadPending = 0;
export function getSpinePreloadPending() { return spinePreloadPending; }
export function preloadSpine(skelPath, atlasPathRaw = '') {
  if (!skelPath) return Promise.resolve(null);
  const p = Promise.resolve(loadSpineData(skelPath, atlasPathRaw));
  spinePreloadPending += 1;
  const done = () => { spinePreloadPending = Math.max(0, spinePreloadPending - 1); };
  p.then(done, done);
  return p;
}
globalThis.__INU_SPINE_PENDING__ = getSpinePreloadPending;

const isMobileDevice =
  typeof window !== 'undefined' &&
  (Boolean(window.matchMedia?.('(pointer: coarse)')?.matches) ||
    /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ''));
const DEFAULT_SPINE_MESH_INTERVAL = isMobileDevice ? (1 / 30) : (1 / 60);
const MAX_LITE_BATTLE_VFX = 16;
const MAX_FULL_BATTLE_VFX = 48;
const DUP_VFX_RADIUS_PX = 48;
let nextAttachmentUid = 1;

function classifySpineVfx(container) {
  if (!container) return null;
  if (container._vfxKind === undefined) {
    const p = String(container._spinePath || '').toLowerCase();
    const isLoading = p.includes('effect_ui_loading');
    const isBgOrUi = !isLoading && /effect_(?:ui_|beijing|title)/.test(p);
    const isEffect = !isLoading && /(?:^|[/\\])(?:effect_|effcet_)/.test(p);
    container._vfxKind = {
      isLoading,
      isBgOrUi,
      isEffect,
      isBattleEffect: isEffect && !isBgOrUi,
    };
  }
  return container._vfxKind;
}

const isBgOrUiSpine = (container) => Boolean(classifySpineVfx(container)?.isBgOrUi);

const getSpineMeshInterval = (container) => {
  const v = Number(globalThis.__INU_SPINE_INTERVAL__);
  let base = Number.isFinite(v) && v > 0 ? v : DEFAULT_SPINE_MESH_INTERVAL;
  const kind = classifySpineVfx(container);
  const vfxMode = globalThis.__INU_VFX_MODE__ || 'full';

  // Keep hero/character skeletons smooth at full configured FPS even in lite/off modes
  if (!kind?.isEffect) {
    const scale = Number(globalThis.__INU_SPINE_STEP_SCALE__);
    if (Number.isFinite(scale) && scale > 1.25 && globalThis.__INU_HEAVY_FRAME__) {
      return Math.min(1 / 30, base * scale);
    }
    return base;
  }

  if (kind.isBgOrUi) {
    if (vfxMode === 'lite' || globalThis.__INU_HEAVY_FRAME__) {
      return Math.max(base * 2, 1 / 20);
    }
  } else if (vfxMode === 'lite') {
    return Math.max(base, 1 / 30);
  } else {
    const scale = Number(globalThis.__INU_SPINE_STEP_SCALE__);
    if (Number.isFinite(scale) && scale > 1.05) {
      return Math.min(1 / 24, base * scale);
    }
  }
  return base;
};

// Shared PIXI v7.3.2 WebGL shader for merged Spine batch meshes
const SPINE_BATCH_VERT = `
  attribute vec2 aVertexPosition;
  attribute vec2 aTextureCoord;
  attribute vec4 aVertexColor;

  uniform mat3 translationMatrix;
  uniform mat3 projectionMatrix;

  varying vec2 vTextureCoord;
  varying vec4 vColor;

  void main(void) {
    vTextureCoord = aTextureCoord;
    vColor = aVertexColor;
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
  }
`;

const SPINE_BATCH_FRAG = `
  precision mediump float;

  varying vec2 vTextureCoord;
  varying vec4 vColor;

  uniform sampler2D uSampler;
  uniform float uAlpha;
  uniform float uPremultiply;

  void main(void) {
    vec4 tex = texture2D(uSampler, vTextureCoord);
    float a = vColor.a * uAlpha;
    float rgbMul = a * mix(tex.a, 1.0, uPremultiply);
    gl_FragColor = vec4(tex.rgb * vColor.rgb * rgbMul, tex.a * a);
  }
`;

let sharedSpineBatchProgram = null;
function getSpineBatchProgram() {
  if (!sharedSpineBatchProgram && typeof PIXI !== 'undefined' && PIXI.Program) {
    sharedSpineBatchProgram = PIXI.Program.from(SPINE_BATCH_VERT, SPINE_BATCH_FRAG);
  }
  return sharedSpineBatchProgram;
}

function createSpineBatchMesh(initialTexture, blendMode) {
  const initVerts = 64;
  const initIndices = 96;
  const posArr = new Float32Array(initVerts * 2);
  const uvArr = new Float32Array(initVerts * 2);
  const colArr = new Uint8Array(initVerts * 4);
  const idxArr = new Uint16Array(initIndices);

  const posBuf = new PIXI.Buffer(posArr, false, false);
  const uvBuf = new PIXI.Buffer(uvArr, false, false);
  const colBuf = new PIXI.Buffer(colArr, false, false);
  const idxBuf = new PIXI.Buffer(idxArr, false, true);

  const geometry = new PIXI.Geometry()
    .addAttribute('aVertexPosition', posBuf, 2, false, PIXI.TYPES.FLOAT)
    .addAttribute('aTextureCoord', uvBuf, 2, false, PIXI.TYPES.FLOAT)
    .addAttribute('aVertexColor', colBuf, 4, true, PIXI.TYPES.UNSIGNED_BYTE)
    .addIndex(idxBuf);

  const program = getSpineBatchProgram();
  const uniforms = {
    uSampler: initialTexture || PIXI.Texture.EMPTY,
    uAlpha: 1.0,
    uPremultiply: initialTexture?.baseTexture?.alphaMode ? 1.0 : 0.0,
  };
  const shader = new PIXI.Shader(program, uniforms);
  shader.alpha = 1.0;
  shader.texture = uniforms.uSampler;
  shader.update = function updateSpineBatchUniforms() {
    this.uniforms.uAlpha = this.alpha;
  };

  const state = PIXI.State.for2d();
  state.blendMode = blendMode ?? PIXI.BLEND_MODES.NORMAL;

  const mesh = new PIXI.Mesh(geometry, shader, state, PIXI.DRAW_MODES.TRIANGLES);
  mesh.start = 0;
  mesh.size = 0;
  mesh._isSpineBatchMesh = true;
  mesh._posBuf = posBuf;
  mesh._uvBuf = uvBuf;
  mesh._colBuf = colBuf;
  mesh._idxBuf = idxBuf;
  mesh._vertCap = initVerts;
  mesh._idxCap = initIndices;
  mesh._lastTexture = uniforms.uSampler;
  mesh._lastBlend = state.blendMode;
  return mesh;
}

function ensureBatchMeshCapacity(mesh, neededVerts, neededIndices) {
  if (neededVerts > mesh._vertCap) {
    let nextCap = mesh._vertCap;
    while (nextCap < neededVerts) nextCap *= 2;
    const nextPos = new Float32Array(nextCap * 2);
    nextPos.set(mesh._posBuf.data);
    mesh._posBuf.data = nextPos;

    const nextUv = new Float32Array(nextCap * 2);
    nextUv.set(mesh._uvBuf.data);
    mesh._uvBuf.data = nextUv;

    const nextCol = new Uint8Array(nextCap * 4);
    nextCol.set(mesh._colBuf.data);
    mesh._colBuf.data = nextCol;

    mesh._vertCap = nextCap;
  }
  if (neededIndices > mesh._idxCap) {
    let nextCap = mesh._idxCap;
    while (nextCap < neededIndices) nextCap *= 2;
    const nextIdx = new Uint16Array(nextCap);
    nextIdx.set(mesh._idxBuf.data);
    mesh._idxBuf.data = nextIdx;
    mesh._idxCap = nextCap;
  }
}

const CULL_MARGIN = 420;
const STAGE_W = 1136;
const STAGE_H = 640;

function isSpineEffectivelyVisible(container, stage) {
  if (!stage || container.worldVisible === false) return false;
  for (let ancestor = container; ancestor; ancestor = ancestor.parent) {
    if (ancestor.destroyed || ancestor.visible === false || !(ancestor.alpha > 0)) return false;
    if (ancestor === stage) return true;
  }
  return false;
}

function isSpineInViewport(container) {
  const wt = container.worldTransform;
  if (!wt) return true;
  const tx = wt.tx;
  const ty = wt.ty;
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return true;
  return (
    tx >= -CULL_MARGIN &&
    tx <= STAGE_W + CULL_MARGIN &&
    ty >= -CULL_MARGIN &&
    ty <= STAGE_H + CULL_MARGIN
  );
}

function updateSpineContainer(container, dt, stage, visibleBattleVfxCount = 0, visibleBattlePositions = null) {
  const data = container._spineData;
  if (!isSpineEffectivelyVisible(container, stage)) {
    container._meshAccum = 0;
    container._stateAccum = 0;
    container._needsMeshSync = true;
    return visibleBattleVfxCount;
  }
  if (!data || !data.skeleton || !data.state) return visibleBattleVfxCount;

  // Check viewport first so off-screen battle VFX never consume the visible VFX budget
  const inView = isSpineInViewport(container);
  if (!inView) {
    if (data.meshContainer) data.meshContainer.visible = false;
    // Still advance lightweight state time slowly so off-screen timers/completions don't freeze
    container._stateAccum = (container._stateAccum || 0) + dt * (container._timeScale ?? 1);
    if (container._stateAccum >= 0.25) {
      data.state.update(container._stateAccum);
      container._stateAccum = 0;
    }
    container._needsMeshSync = true;
    return visibleBattleVfxCount;
  }

  const vfxMode = globalThis.__INU_VFX_MODE__ || 'full';
  const kind = classifySpineVfx(container);
  const inBattle = Boolean(globalThis.__INU_IN_BATTLE__);
  let cullForVfxMode = false;
  if (kind?.isEffect) {
    if (vfxMode === 'off') {
      cullForVfxMode = true;
    } else if (vfxMode === 'lite') {
      if (kind.isBgOrUi && inBattle) {
        cullForVfxMode = true;
      } else if (kind.isBattleEffect) {
        if (visibleBattleVfxCount >= MAX_LITE_BATTLE_VFX) {
          cullForVfxMode = true;
        }
      }
    } else if (kind.isBattleEffect) {
      if (visibleBattleVfxCount >= MAX_FULL_BATTLE_VFX) {
        cullForVfxMode = true;
      }
    }

    // Deduplicate overlapping identical battle VFX within 48px when multiple effects stack
    if (!cullForVfxMode && kind.isBattleEffect) {
      const wt = container.worldTransform;
      const tx = wt ? wt.tx : 0;
      const ty = wt ? wt.ty : 0;
      if (visibleBattlePositions && visibleBattleVfxCount >= 24) {
        const sp = container._spinePath;
        for (let p = 0; p < visibleBattlePositions.length; p++) {
          const other = visibleBattlePositions[p];
          if (other.path === sp && Math.abs(other.tx - tx) < DUP_VFX_RADIUS_PX && Math.abs(other.ty - ty) < DUP_VFX_RADIUS_PX) {
            cullForVfxMode = true;
            break;
          }
        }
      }
      if (!cullForVfxMode) {
        visibleBattleVfxCount++;
        if (visibleBattlePositions) {
          visibleBattlePositions.push({ path: container._spinePath, tx, ty });
        }
      }
    }
  }

  if (cullForVfxMode) {
    spineBatchStats.culledVfx++;
    if (data.meshContainer && data.meshContainer.visible) {
      data.meshContainer.visible = false;
    }
    // Keep lightweight animation state progressing so battle timelines/timers never stall
    container._stateAccum = (container._stateAccum || 0) + dt * (container._timeScale ?? 1);
    if (container._stateAccum >= 0.15) {
      data.state.update(container._stateAccum);
      container._stateAccum = 0;
    }
    container._needsMeshSync = true;
    return visibleBattleVfxCount;
  }

  if (data.meshContainer && !data.meshContainer.visible) {
    data.meshContainer.visible = true;
    container._needsMeshSync = true;
  }

  const meshInterval = getSpineMeshInterval(container);
  const scaledDt = dt * (container._timeScale ?? 1);
  const elapsed = (container._meshAccum || 0) + dt;
  const pendingStateDt = (container._stateAccum || 0) + scaledDt;
  if (!container._needsMeshSync && elapsed < meshInterval * 0.85) {
    container._meshAccum = elapsed;
    container._stateAccum = pendingStateDt;
    return visibleBattleVfxCount;
  }

  const { skeleton, state } = data;
  state.update(pendingStateDt);
  state.apply(skeleton);
  skeleton.updateWorldTransform();
  updateSpineMeshes(container, data);
  container._meshAccum = elapsed >= meshInterval ? (elapsed % meshInterval) : 0;
  container._stateAccum = 0;
  container._needsMeshSync = false;
  return visibleBattleVfxCount;
}

function updateSpineMeshes(container, data) {
  const { skeleton, meshContainer } = data;
  const drawOrder = skeleton.drawOrder;
  const skeletonR = skeleton.r !== undefined ? skeleton.r : 1;
  const skeletonG = skeleton.g !== undefined ? skeleton.g : 1;
  const skeletonB = skeleton.b !== undefined ? skeleton.b : 1;
  const skeletonA = skeleton.a !== undefined ? skeleton.a : 1;

  const overrides = container._attachmentTextures;
  const isSkillBanner = isSkillTitleEffect(container._spinePath);
  const canUseMergedBatch = Boolean(
    typeof PIXI !== 'undefined' &&
    PIXI.Mesh && PIXI.Geometry && PIXI.Buffer && PIXI.Shader && PIXI.State && getSpineBatchProgram()
  );

  if (!canUseMergedBatch) {
    updateSpineMeshesLegacy(container, data);
    return;
  }

  let activeBatchCount = 0;
  let activeSlotCount = 0;
  let curMesh = null;
  let curBaseTex = null;
  let curBlend = -1;
  let curVertCount = 0;
  let curIdxCount = 0;
  let curTopoHash = 2166136261;
  let curColHash = 2166136261;
  let curResized = false;

  const flushBatch = () => {
    if (!curMesh) return;
    if (curIdxCount > 0) {
      curMesh.size = curIdxCount;
      curMesh._posBuf.update();
      // Skip GPU re-upload of UV & Index buffers when slot topology is unchanged (~95% of frames)
      const topoKey = (curTopoHash ^ (curVertCount << 16) ^ curIdxCount) | 0;
      if (curResized || curMesh._lastTopoKey !== topoKey || curMesh._lastVertCount !== curVertCount || curMesh._lastIdxCount !== curIdxCount) {
        curMesh._uvBuf.update();
        curMesh._idxBuf.update();
        curMesh._lastTopoKey = topoKey;
        curMesh._lastVertCount = curVertCount;
        curMesh._lastIdxCount = curIdxCount;
      } else {
        spineBatchStats.skippedUvUploads++;
      }
      // Skip GPU re-upload of Color buffer when slot colors/alphas are unchanged
      const colKey = (curColHash ^ curVertCount) | 0;
      if (curResized || curMesh._lastColKey !== colKey) {
        curMesh._colBuf.update();
        curMesh._lastColKey = colKey;
      }
      if (!curMesh.visible) curMesh.visible = true;
      activeBatchCount++;
    } else if (curMesh.visible) {
      curMesh.visible = false;
    }
    curMesh = null;
    curBaseTex = null;
    curBlend = -1;
    curVertCount = 0;
    curIdxCount = 0;
    curTopoHash = 2166136261;
    curColHash = 2166136261;
    curResized = false;
  };

  for (let i = 0; i < drawOrder.length; i++) {
    const slot = drawOrder[i];
    const attachment = slot.attachment;
    if (!attachment) continue;
    if (slot.a <= 0 || skeletonA <= 0) continue;

    const type = attachment.type;
    if (type !== 0 && type !== 2 && type !== 3) continue;

    const region = attachment.rendererObject;
    if (!region || !region.page) continue;

    const baseTexture = region.page.rendererObject;
    if (!baseTexture || baseTexture.destroyed) continue;

    if (!region.page._pixiTexture) {
      region.page._pixiTexture = new PIXI.Texture(baseTexture);
    }
    let activeTexture = region.page._pixiTexture;
    let useFullUvs = false;

    const slotName = slot.data?.name;
    const overrideSpec = overrides ? (overrides[slotName] ?? overrides[attachment.name]) : undefined;
    if (overrideSpec !== undefined) {
      const ov = getAttachmentOverrideTexture(overrideSpec, container);
      if (ov.hidden || ov.pending || !ov.texture) continue;
      activeTexture = ov.texture;
      useFullUvs = (type === 0);
    } else if (isSkillBanner && (slotName === 'ziti' || attachment.name === 'ziti')) {
      continue;
    }

    let uvs;
    let indices;
    let numVertices;
    if (type === 0) {
      uvs = attachment.uvs;
      indices = REGION_INDICES;
      numVertices = 4;
    } else {
      uvs = attachment.uvs;
      indices = attachment.triangles;
      numVertices = uvs && uvs.length ? ((uvs.length / 2) | 0) : 0;
    }
    if (!uvs || !indices || numVertices === 0) continue;

    if (!slot._worldVertices || slot._worldVertices.length !== numVertices * 2) {
      slot._worldVertices = new Float32Array(numVertices * 2);
    }
    const worldVertices = slot._worldVertices;
    if (type === 0) {
      attachment.computeVertices(0, 0, slot.bone, worldVertices);
    } else {
      attachment.computeWorldVertices(0, 0, slot, worldVertices);
    }

    if (!attachment._cachedUvs) {
      attachment._cachedUvs = uvs instanceof Float32Array ? uvs : new Float32Array(uvs);
    }
    if (!attachment._cachedIndices) {
      attachment._cachedIndices = indices instanceof Uint16Array ? indices : new Uint16Array(indices);
    }
    const activeUvs = useFullUvs ? FULL_REGION_UVS : attachment._cachedUvs;
    const activeIndices = attachment._cachedIndices;
    const numIndices = activeIndices.length;

    const nextBlend = resolveSpineSlotBlendMode(slot, container);
    const activeBt = activeTexture.baseTexture || baseTexture;
    // Start a new batch mesh when texture or blend mode changes, or when 16-bit vertex index cap would overflow
    if (!curMesh || curBaseTex !== activeBt || curBlend !== nextBlend || (curVertCount + numVertices) > 65000) {
      flushBatch();
      let mesh = meshContainer.children[activeBatchCount];
      if (!mesh || !mesh._isSpineBatchMesh) {
        if (mesh) {
          meshContainer.removeChildAt(activeBatchCount);
          disposeSpineMesh(mesh);
        }
        mesh = createSpineBatchMesh(activeTexture, nextBlend);
        meshContainer.addChildAt(mesh, activeBatchCount);
      } else {
        if (mesh._lastTexture !== activeTexture) {
          mesh.shader.uniforms.uSampler = activeTexture;
          mesh.shader.texture = activeTexture;
          mesh.shader.uniforms.uPremultiply = activeBt?.alphaMode ? 1.0 : 0.0;
          mesh._lastTexture = activeTexture;
        }
        if (mesh._lastBlend !== nextBlend) {
          mesh.state.blendMode = nextBlend;
          mesh._lastBlend = nextBlend;
        }
      }
      curMesh = mesh;
      curBaseTex = activeBt;
      curBlend = nextBlend;
      curVertCount = 0;
      curIdxCount = 0;
    }

    const prevVertCap = curMesh._vertCap;
    const prevIdxCap = curMesh._idxCap;
    ensureBatchMeshCapacity(curMesh, curVertCount + numVertices, curIdxCount + numIndices);
    if (curMesh._vertCap !== prevVertCap || curMesh._idxCap !== prevIdxCap) {
      curResized = true;
    }

    if (!attachment._inuUid) attachment._inuUid = nextAttachmentUid++;
    curTopoHash = Math.imul(curTopoHash ^ ((attachment._inuUid << 1) | (useFullUvs ? 1 : 0)), 16777619) | 0;

    const posData = curMesh._posBuf.data;
    const uvData = curMesh._uvBuf.data;
    const colData = curMesh._colBuf.data;
    const idxData = curMesh._idxBuf.data;

    posData.set(worldVertices, curVertCount * 2);
    uvData.set(activeUvs, curVertCount * 2);

    const r = Math.max(0, Math.min(255, Math.round(slot.r * skeletonR * (attachment.r !== undefined ? attachment.r : 1) * 255)));
    const g = Math.max(0, Math.min(255, Math.round(slot.g * skeletonG * (attachment.g !== undefined ? attachment.g : 1) * 255)));
    const b = Math.max(0, Math.min(255, Math.round(slot.b * skeletonB * (attachment.b !== undefined ? attachment.b : 1) * 255)));
    const a = Math.max(0, Math.min(255, Math.round(slot.a * skeletonA * (attachment.a !== undefined ? attachment.a : 1) * 255)));
    const packedRgba = (r | (g << 8) | (b << 16) | (a << 24)) | 0;
    curColHash = Math.imul(curColHash ^ packedRgba, 16777619) | 0;
    let colOff = curVertCount * 4;
    for (let v = 0; v < numVertices; v++) {
      colData[colOff] = r;
      colData[colOff + 1] = g;
      colData[colOff + 2] = b;
      colData[colOff + 3] = a;
      colOff += 4;
    }

    const baseVertex = curVertCount;
    for (let k = 0; k < numIndices; k++) {
      idxData[curIdxCount + k] = activeIndices[k] + baseVertex;
    }

    curVertCount += numVertices;
    curIdxCount += numIndices;
    activeSlotCount++;
  }

  flushBatch();

  container._lastSlotCount = activeSlotCount;
  container._lastBatchCount = activeBatchCount;

  for (let j = activeBatchCount; j < meshContainer.children.length; j++) {
    const child = meshContainer.children[j];
    if (child.visible) child.visible = false;
  }
}

function updateSpineMeshesLegacy(container, data) {
  const { skeleton, meshContainer } = data;

  const drawOrder = skeleton.drawOrder;
  const skeletonR = skeleton.r !== undefined ? skeleton.r : 1;
  const skeletonG = skeleton.g !== undefined ? skeleton.g : 1;
  const skeletonB = skeleton.b !== undefined ? skeleton.b : 1;
  const skeletonA = skeleton.a !== undefined ? skeleton.a : 1;

  let activeMeshCount = 0;
  const overrides = container._attachmentTextures;
  const isSkillBanner = isSkillTitleEffect(container._spinePath);

  for (let i = 0; i < drawOrder.length; i++) {
    const slot = drawOrder[i];
    const attachment = slot.attachment;
    if (!attachment) continue;
    if (slot.a <= 0 || skeletonA <= 0) continue;

    const type = attachment.type;
    if (type !== 0 && type !== 2 && type !== 3) continue;

    const region = attachment.rendererObject;
    if (!region || !region.page) continue;

    const baseTexture = region.page.rendererObject;
    if (!baseTexture) continue;

    if (!region.page._pixiTexture) {
      region.page._pixiTexture = new PIXI.Texture(baseTexture);
    }
    let activeTexture = region.page._pixiTexture;
    let useFullUvs = false;

    const slotName = slot.data?.name;
    const overrideSpec = overrides ? (overrides[slotName] ?? overrides[attachment.name]) : undefined;
    if (overrideSpec !== undefined) {
      const ov = getAttachmentOverrideTexture(overrideSpec, container);
      if (ov.hidden || ov.pending || !ov.texture) continue;
      activeTexture = ov.texture;
      useFullUvs = (type === 0);
    } else if (isSkillBanner && (slotName === 'ziti' || attachment.name === 'ziti')) {
      continue;
    }

    let uvs;
    let indices;
    let numVertices;

    if (type === 0) {
      uvs = attachment.uvs;
      indices = REGION_INDICES;
      numVertices = 4;
    } else {
      uvs = attachment.uvs;
      indices = attachment.triangles;
      numVertices = uvs && uvs.length ? ((uvs.length / 2) | 0) : 0;
    }

    if (!uvs || !indices || numVertices === 0) continue;

    if (!slot._worldVertices || slot._worldVertices.length !== numVertices * 2) {
      slot._worldVertices = new Float32Array(numVertices * 2);
    }
    const worldVertices = slot._worldVertices;

    if (type === 0) {
      attachment.computeVertices(0, 0, slot.bone, worldVertices);
    } else {
      attachment.computeWorldVertices(0, 0, slot, worldVertices);
    }

    if (!attachment._cachedUvs) {
      attachment._cachedUvs = uvs instanceof Float32Array ? uvs : new Float32Array(uvs);
    }
    if (!attachment._cachedIndices) {
      attachment._cachedIndices = indices instanceof Uint16Array ? indices : new Uint16Array(indices);
    }
    const activeUvs = useFullUvs ? FULL_REGION_UVS : attachment._cachedUvs;

    let mesh = meshContainer.children[activeMeshCount];
    if (!mesh) {
      const SimpleMeshClass = PIXI.SimpleMesh || PIXI.mesh?.SimpleMesh;
      if (!SimpleMeshClass) break;
      mesh = new SimpleMeshClass(
        activeTexture,
        new Float32Array(worldVertices),
        activeUvs,
        attachment._cachedIndices
      );
      mesh.autoUpdate = false;
      mesh._lastAttachment = attachment;
      mesh._lastUvs = activeUvs;
      mesh._posDataCache = new Map([[worldVertices.length, mesh.geometry.getBuffer('aVertexPosition').data]]);
      meshContainer.addChild(mesh);
    } else {
      if (mesh.texture !== activeTexture) mesh.texture = activeTexture;

      const posBuffer = mesh.geometry.getBuffer('aVertexPosition');
      if (posBuffer.data.length !== worldVertices.length) {
        let cached = mesh._posDataCache?.get(worldVertices.length);
        if (!cached) {
          cached = new Float32Array(worldVertices.length);
          if (!mesh._posDataCache) mesh._posDataCache = new Map();
          mesh._posDataCache.set(worldVertices.length, cached);
        }
        cached.set(worldVertices);
        posBuffer.data = cached;
      } else {
        posBuffer.data.set(worldVertices);
      }
      posBuffer.update();

      if (mesh._lastAttachment !== attachment || mesh._lastUvs !== activeUvs) {
        const uvsBuffer = mesh.geometry.getBuffer('aTextureCoord');
        uvsBuffer.data = activeUvs;
        uvsBuffer.update();
        mesh._lastUvs = activeUvs;
      }
      if (mesh._lastAttachment !== attachment) {
        const indexBuffer = mesh.geometry.getIndex();
        indexBuffer.data = attachment._cachedIndices;
        indexBuffer.update();

        mesh._lastAttachment = attachment;
      }
    }

    const r = Math.max(0, Math.min(1, slot.r * skeletonR * (attachment.r !== undefined ? attachment.r : 1)));
    const g = Math.max(0, Math.min(1, slot.g * skeletonG * (attachment.g !== undefined ? attachment.g : 1)));
    const b = Math.max(0, Math.min(1, slot.b * skeletonB * (attachment.b !== undefined ? attachment.b : 1)));
    const a = Math.max(0, Math.min(1, slot.a * skeletonA * (attachment.a !== undefined ? attachment.a : 1)));

    mesh.alpha = a;
    const nextTint = (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
    if (mesh._lastTint !== nextTint) {
      mesh.tint = nextTint;
      mesh._lastTint = nextTint;
    }
    const nextBlend = resolveSpineSlotBlendMode(slot, container);
    if (mesh._lastBlend !== nextBlend) {
      mesh.blendMode = nextBlend;
      mesh._lastBlend = nextBlend;
    }
    if (!mesh.visible) mesh.visible = true;

    activeMeshCount++;
  }

  for (let j = activeMeshCount; j < meshContainer.children.length; j++) {
    const child = meshContainer.children[j];
    if (child.visible) child.visible = false;
  }
}

export function getOrCreateSpineNode(node) {
  ensureTicker();

  const skelPath = node.skelPath;
  if (!skelPath) return new PIXI.Container();

  const key = String(node.nodeId || node.name || node.tag || `${skelPath}_${node.x || 0}_${node.y || 0}`);

  const atlasPath = node.atlasPath || '';
  const anim = node.anim || null;
  const skin = node.skin || null;
  const revision = node.spineRevision ?? 0;
  const setupPoseRev = node.setupPoseRev ?? 0;
  const setupPoseMode = node.setupPoseMode || null;
  const animTime = Number(node.animTime);
  const requestedAnimTime = Number.isFinite(animTime) && animTime >= 0 ? animTime : 0;
  const loop = node.loop == null ? true : Boolean(node.loop);
  const timeScale = Number(node.timeScale ?? 1);
  const attachmentTextures = node.attachmentTextures || null;
  const mixes = node.mixes || null;
  const nodeBlendMode = node.blendMode || null;
  const existing = instanceCache.get(key);
  if (existing && !existing.destroyed &&
      existing._spinePath === skelPath && existing._spineAtlas === atlasPath) {
    existing._timeScale = Number.isFinite(timeScale) ? timeScale : 1;
    existing._requestedAnimTime = requestedAnimTime;
    if (existing._nodeBlendMode !== nodeBlendMode) {
      existing._nodeBlendMode = nodeBlendMode;
      existing._needsMeshSync = true;
    }
    const visible = node.visible !== false;
    if (existing.visible !== visible || !activeSpineContainers.has(existing)) {
      existing._meshAccum = 0;
      existing._needsMeshSync = true;
    }
    existing.visible = visible;
    if (!sameAttachmentTextures(existing._attachmentTextures, attachmentTextures)) {
      existing._attachmentTextures = attachmentTextures ? { ...attachmentTextures } : null;
      existing._needsMeshSync = true;
    }
    if (mixes && !sameAttachmentTextures(existing._mixes, mixes)) {
      existing._mixes = { ...mixes };
      applySpineMixes(existing);
    }
    if (existing._requestedSetupPoseRev !== setupPoseRev) {
      existing._requestedSetupPoseRev = setupPoseRev;
      existing._requestedSetupPoseMode = setupPoseMode;
      if (existing._spineData?.skeleton) {
        const sk = existing._spineData.skeleton;
        if (setupPoseMode === 'slots' && typeof sk.setSlotsToSetupPose === 'function') {
          sk.setSlotsToSetupPose();
        } else if (setupPoseMode === 'bones' && typeof sk.setBonesToSetupPose === 'function') {
          sk.setBonesToSetupPose();
        } else if (typeof sk.setToSetupPose === 'function') {
          sk.setToSetupPose();
        }
        sk.updateWorldTransform();
        existing._needsMeshSync = true;
      }
    }
    if (existing._requestedSkin !== skin || existing._requestedAnim !== anim ||
        existing._requestedLoop !== loop || existing._requestedRevision !== revision) {
      existing._requestedSkin = skin;
      existing._requestedAnim = anim;
      existing._requestedLoop = loop;
      existing._requestedRevision = revision;
      existing._needsMeshSync = true;
      applyRequestedAnimation(existing);
    } else if (!loop && requestedAnimTime > 0 && existing._spineData?.state) {
      const entry = existing._spineData.state.getCurrent?.(0);
      if (entry && Math.abs((entry.time || 0) - requestedAnimTime) > 0.14) {
        entry.time = entry.endTime > 0 ? Math.min(requestedAnimTime, entry.endTime) : requestedAnimTime;
        existing._needsMeshSync = true;
      }
    }
    activeSpineContainers.add(existing);
    return existing;
  }
  if (existing) releaseOrDestroySpineInstance(key, existing, false);

  // Auto-preload matching skill VFX when a hero spawns during battle
  if (globalThis.__INU_IN_BATTLE__ && /hero_/i.test(skelPath)) {
    preloadBattleVfxForHero(skelPath);
  }

  const poolKey = `${skelPath}|${atlasPath}`;
  const pooled = acquirePooledSpine(poolKey);
  if (pooled) {
    pooled._spineKey = key;
    pooled._timeScale = Number.isFinite(timeScale) ? timeScale : 1;
    pooled._requestedAnimTime = requestedAnimTime;
    pooled._attachmentTextures = attachmentTextures ? { ...attachmentTextures } : null;
    pooled._mixes = mixes ? { ...mixes } : null;
    pooled._nodeBlendMode = nodeBlendMode;
    pooled._requestedSkin = skin;
    pooled._requestedRevision = revision;
    pooled._requestedSetupPoseRev = setupPoseRev;
    pooled._requestedSetupPoseMode = setupPoseMode;
    pooled._requestedAnim = anim;
    pooled._requestedLoop = loop;
    pooled._meshAccum = 0;
    pooled._stateAccum = 0;
    pooled._needsMeshSync = true;
    pooled._hasTransformedOnce = false;
    pooled.position.set(0, 0);
    pooled.scale.set(1, 1);
    pooled.rotation = 0;
    pooled.alpha = 1;
    pooled.filters = null;
    pooled.visible = node.visible !== false;
    if (pooled._spineData) {
      pooled._spineData.currentAnim = null;
      pooled._spineData.currentLoop = null;
      pooled._spineData.currentRevision = -1;
      try { pooled._spineData.state?.clearTracks?.(); } catch { /* ignore */ }
      try { pooled._spineData.skeleton?.setToSetupPose?.(); } catch { /* ignore */ }
    }
    instanceCache.set(key, pooled);
    activeSpineContainers.add(pooled);
    applySpineMixes(pooled);
    applyRequestedAnimation(pooled);
    spineBatchStats.poolHits++;
    return pooled;
  }

  const container = new PIXI.Container();
  container._spineKey = key;
  container._isSpineContainer = true;
  container._spinePath = skelPath;
  container._spineAtlas = atlasPath;
  container._timeScale = Number.isFinite(timeScale) ? timeScale : 1;
  container._requestedAnimTime = requestedAnimTime;
  container._attachmentTextures = attachmentTextures ? { ...attachmentTextures } : null;
  container._mixes = mixes ? { ...mixes } : null;
  container._nodeBlendMode = nodeBlendMode;
  container._requestedSkin = skin;
  container._requestedRevision = revision;
  container._requestedSetupPoseRev = setupPoseRev;
  container._requestedSetupPoseMode = setupPoseMode;
  container._requestedAnim = anim;
  container._requestedLoop = loop;
  container._meshAccum = 0;
  container._needsMeshSync = true;
  container.visible = node.visible !== false;
  instanceCache.set(key, container);
  activeSpineContainers.add(container);

  loadSpineData(skelPath, atlasPath).then((spineData) => {
    if (!spineData || !spineData.skeletonData) {
      if (container.destroyed) {
        activeSpineContainers.delete(container);
        if (instanceCache.get(key) === container) instanceCache.delete(key);
      } else if (instanceCache.get(key) === container) {
        container._spineFailed = true;
      }
      return;
    }
    if (container.destroyed || instanceCache.get(key) !== container) {
      activeSpineContainers.delete(container);
      if (container.destroyed && instanceCache.get(key) === container) {
        instanceCache.delete(key);
      }
      return;
    }

    const spine = window.spine || window.Spine21?.spine;
    const skeletonData = spineData.skeletonData;
    const skeleton = new spine.Skeleton(skeletonData);

    const stateData = new spine.AnimationStateData(skeletonData);
    const state = new spine.AnimationState(stateData);

    const meshContainer = new PIXI.Container();
    meshContainer.scale.set(1, -1);
    container.addChild(meshContainer);

    container._spineData = {
      skeleton,
      state,
      meshContainer,
      skeletonData,
      atlas: spineData.atlas,
      currentAnim: null,
      currentLoop: null,
    };

    applySpineMixes(container);
    applyRequestedAnimation(container);
    container._needsMeshSync = true;
    if (activeSpineContainers.has(container)) {
      const stage = window.cc?.Director?.getInstance?.()?._app?.stage;
      updateSpineContainer(container, 0, stage);
    }
  });

  return container;
}

function applySpineMixes(container) {
  const data = container._spineData;
  const mixes = container._mixes;
  if (!data || !mixes) return;
  const { skeletonData, state } = data;
  if (!state?.data?.setMixByName) return;
  for (const [pair, dur] of Object.entries(mixes)) {
    const idx = pair.indexOf(':');
    if (idx <= 0) continue;
    const from = pair.slice(0, idx);
    const to = pair.slice(idx + 1);
    if (skeletonData.findAnimation(from) && skeletonData.findAnimation(to)) {
      state.data.setMixByName(from, to, Number(dur) || 0);
    }
  }
}

function applyRequestedAnimation(container) {
  const data = container._spineData;
  if (!data) return;
  const { skeleton, skeletonData, state, meshContainer } = data;
  const requestedSkin = container._requestedSkin;
  if (data.currentSkin !== requestedSkin) {
    const candidates = requestedSkin === 'skin_01'
      ? ['skin_01', 'skin_02', 'default']
      : [requestedSkin, 'default'];
    const skin = candidates.filter(Boolean).map((name) => skeletonData.findSkin(name)).find(Boolean);
    skeleton.setSkin(skin || skeletonData.defaultSkin || null);
    skeleton.setToSetupPose();
    data.currentSkin = requestedSkin;
  }

  const requested = container._requestedAnim;
  const loop = container._requestedLoop;
  const revision = container._requestedRevision;
  if (!requested && isUnlockEffect(container._spinePath)) {
    state.clearTrack(0);
    data.currentAnim = null;
    meshContainer.visible = false;
    return;
  }
  meshContainer.visible = true;
  const anim = requested && skeletonData.findAnimation(requested)
    ? requested
    : skeletonData.animations?.[0]?.name;
  if (anim && (data.currentAnim !== anim || data.currentLoop !== loop ||
      data.currentRevision !== revision)) {
    skeleton.setSlotsToSetupPose();
    const trackEntry = state.setAnimationByName(0, anim, loop);
    if (trackEntry && container._requestedAnimTime > 0.02) {
      const dur = trackEntry.endTime || 0;
      const targetTime = loop && dur > 0
        ? container._requestedAnimTime % dur
        : Math.min(container._requestedAnimTime, dur || container._requestedAnimTime);
      trackEntry.time = targetTime;
      state.apply(skeleton);
    }
    data.currentAnim = anim;
    data.currentLoop = loop;
    data.currentRevision = revision;
  }
}

function disposeSpineMesh(mesh) {
  if (!mesh) return;
  try {
    mesh._posDataCache = null;
    const geom = mesh.geometry;
    if (geom) {
      if (typeof geom.destroy === 'function') geom.destroy();
      else if (typeof geom.dispose === 'function') geom.dispose();
    }
    if (!mesh.destroyed) mesh.destroy({ children: false });
  } catch {
    // ignore cleanup errors on already-disposed meshes
  }
}

function disposeContainerMeshes(container) {
  const data = container?._spineData;
  if (!data) return;
  const mc = data.meshContainer;
  if (mc && !mc.destroyed && Array.isArray(mc.children)) {
    while (mc.children.length > 0) {
      const child = mc.children[mc.children.length - 1];
      mc.removeChild(child);
      disposeSpineMesh(child);
    }
  }
  if (Array.isArray(data.meshes)) {
    for (let i = 0; i < data.meshes.length; i++) {
      if (data.meshes[i]) data.meshes[i]._posDataCache = null;
    }
  }
}

function destroySpineContainerInternal(container) {
  if (!container) return;
  activeSpineContainers.delete(container);
  disposeContainerMeshes(container);
  container._spineData = null;
  container._attachmentTextures = null;
  container._mixes = null;
  container._pendingOverrideBts = null;
  if (!container.destroyed) {
    try {
      container.filters = null;
      container.mask = null;
      container.destroy({ children: true });
    } catch {
      // ignore
    }
  }
}

function evictOldestPooledSpine() {
  for (const [poolKey, bucket] of spinePool) {
    if (!Array.isArray(bucket) || bucket.length === 0) {
      spinePool.delete(poolKey);
      continue;
    }
    const c = bucket.shift();
    spinePoolTotal = Math.max(0, spinePoolTotal - 1);
    if (bucket.length === 0) spinePool.delete(poolKey);
    destroySpineContainerInternal(c);
    return true;
  }
  return false;
}

function acquirePooledSpine(poolKey) {
  const bucket = spinePool.get(poolKey);
  if (!bucket || bucket.length === 0) {
    if (bucket) spinePool.delete(poolKey);
    return null;
  }
  while (bucket.length > 0) {
    const c = bucket.pop();
    spinePoolTotal = Math.max(0, spinePoolTotal - 1);
    if (!c || c.destroyed || !c._spineData?.skeleton || !c._spineData?.state) {
      if (c) destroySpineContainerInternal(c);
      continue;
    }
    const pages = c._spineData.atlas?.pages;
    if (Array.isArray(pages) && pages.some((p) => p?.rendererObject?.destroyed)) {
      destroySpineContainerInternal(c);
      continue;
    }
    // Refresh bucket LRU position when remaining items exist; remove empty bucket
    spinePool.delete(poolKey);
    if (bucket.length > 0) spinePool.set(poolKey, bucket);
    return c;
  }
  spinePool.delete(poolKey);
  return null;
}

function destroySpineInstance(key, container) {
  instanceCache.delete(key);
  destroySpineContainerInternal(container);
}

function releaseOrDestroySpineInstance(key, container, forceDestroy = false) {
  instanceCache.delete(key);
  activeSpineContainers.delete(container);
  if (!container || container.destroyed) return;
  const canPool =
    !forceDestroy &&
    Boolean(container._spineData?.skeleton && container._spineData?.state) &&
    !container._attachmentTextures;
  if (canPool) {
    const poolKey = `${container._spinePath || ''}|${container._spineAtlas || ''}`;
    let bucket = spinePool.get(poolKey);
    const bucketLen = bucket ? bucket.length : 0;
    if (bucketLen < MAX_POOL_PER_KEY) {
      while (spinePoolTotal >= MAX_POOL_TOTAL && evictOldestPooledSpine()) {
        // Evict oldest pooled Spine to honor MAX_POOL_TOTAL without dropping newer ones
      }
      if (spinePoolTotal < MAX_POOL_TOTAL) {
        // Re-fetch bucket in case eviction removed it
        bucket = spinePool.get(poolKey);
        if (!bucket) bucket = [];
        container.visible = false;
        container.filters = null;
        container.mask = null;
        if (container.parent) container.parent.removeChild(container);
        try { container._spineData.state.clearTracks(); } catch { /* ignore */ }
        container._pendingOverrideBts = null;
        bucket.push(container);
        // Move poolKey to most-recent position for LRU eviction
        spinePool.delete(poolKey);
        spinePool.set(poolKey, bucket);
        spinePoolTotal++;
        return;
      }
    }
  }
  destroySpineContainerInternal(container);
}

export function syncActiveSpines(activeIds, forcePrune = false) {
  const activeSet = new Set(activeIds || []);
  const maxActive = isIOSRuntime ? 14 : 24;
  const prune = forcePrune || instanceCache.size > maxActive;
  for (const [key, container] of instanceCache) {
    if (!container || container.destroyed) {
      destroySpineInstance(key, container);
      continue;
    }
    if (!activeSet.has(key)) {
      if (prune) {
        releaseOrDestroySpineInstance(key, container, forcePrune);
      } else {
        container.visible = false;
        activeSpineContainers.delete(container);
      }
    }
  }
}

export function collectCachedSpineBaseTextures(out = new Set()) {
  for (const entry of dataCache.values()) {
    if (!entry || typeof entry.then === 'function') continue;
    const pages = entry.atlas?.pages;
    if (!Array.isArray(pages)) continue;
    for (const page of pages) {
      const bt = page?.rendererObject;
      if (bt && !bt.destroyed) out.add(bt);
    }
  }
  for (const tex of overrideTextureCache.values()) {
    if (tex && !tex.destroyed && tex.baseTexture && !tex.baseTexture.destroyed) {
      out.add(tex.baseTexture);
    }
  }
  for (const container of activeSpineContainers) {
    if (!container || container.destroyed) {
      activeSpineContainers.delete(container);
      continue;
    }
    const pages = container._spineData?.atlas?.pages;
    if (Array.isArray(pages)) {
      for (const page of pages) {
        const bt = page?.rendererObject;
        if (bt && !bt.destroyed) out.add(bt);
      }
    }
  }
  return out;
}

export function pruneSpineCaches(activeIds, aggressive = false) {
  syncActiveSpines(activeIds, true);
  // First purge any destroyed or invalidated-atlas pooled containers and recount spinePoolTotal accurately
  let livePoolTotal = 0;
  for (const [poolKey, bucket] of spinePool) {
    if (!Array.isArray(bucket) || bucket.length === 0) {
      spinePool.delete(poolKey);
      continue;
    }
    let writeIdx = 0;
    for (let i = 0; i < bucket.length; i++) {
      const c = bucket[i];
      const pages = c?._spineData?.atlas?.pages;
      const dead =
        !c ||
        c.destroyed ||
        !c._spineData?.skeleton ||
        !c._spineData?.state ||
        (Array.isArray(pages) && pages.some((p) => p?.rendererObject?.destroyed));
      if (dead) {
        destroySpineContainerInternal(c);
      } else {
        bucket[writeIdx++] = c;
      }
    }
    bucket.length = writeIdx;
    if (writeIdx === 0) {
      spinePool.delete(poolKey);
    } else {
      livePoolTotal += writeIdx;
    }
  }
  spinePoolTotal = livePoolTotal;
  // Trim pooled spines so VRAM can be reclaimed between scenes
  const maxPool = isIOSRuntime ? (aggressive ? 0 : 8) : (aggressive ? 12 : 24);
  while (spinePoolTotal > maxPool && evictOldestPooledSpine()) {
    // Evict oldest pooled Spines down to maxPool
  }
  // Collect textures and atlases currently referenced by active or pooled containers
  const liveOverrideTextures = new Set();
  const liveAtlases = new Set();
  const collectContainerRefs = (c) => {
    if (!c || c.destroyed) return;
    const atlas = c._spineData?.atlas;
    if (atlas) liveAtlases.add(atlas);
    const meshes = c._spineData?.meshContainer?.children;
    if (Array.isArray(meshes)) {
      for (let i = 0; i < meshes.length; i++) {
        const m = meshes[i];
        if (!m) continue;
        if (m._lastTexture) liveOverrideTextures.add(m._lastTexture);
        if (m.texture) liveOverrideTextures.add(m.texture);
        if (m.shader?.texture) liveOverrideTextures.add(m.shader.texture);
      }
    }
  };
  for (const c of activeSpineContainers) collectContainerRefs(c);
  for (const bucket of spinePool.values()) {
    if (!Array.isArray(bucket)) continue;
    for (let i = 0; i < bucket.length; i++) collectContainerRefs(bucket[i]);
  }

  const maxOverride = isIOSRuntime ? (aggressive ? 6 : 12) : 24;
  if (overrideTextureCache.size > maxOverride) {
    for (const [key, tex] of overrideTextureCache) {
      const dead = !tex || tex.destroyed || tex.baseTexture?.destroyed;
      if (dead) {
        overrideTextureCache.delete(key);
        continue;
      }
      if (overrideTextureCache.size <= maxOverride) break;
      if (liveOverrideTextures.has(tex)) continue;
      overrideTextureCache.delete(key);
      try {
        tex.destroy(Boolean(tex._isOwnedCanvasTex));
      } catch { /* ignore */ }
    }
  }
  const maxData = isIOSRuntime ? (aggressive ? 10 : 16) : (isMobileRuntime ? (aggressive ? 24 : 40) : 80);
  if (dataCache.size > maxData) {
    for (const [key, entry] of dataCache) {
      if (dataCache.size <= maxData) break;
      // Never evict in-flight load promises or atlases still bound to live/pooled Spines
      if (entry && typeof entry.then === 'function') continue;
      if (entry?.atlas && liveAtlases.has(entry.atlas)) continue;
      dataCache.delete(key);
      const pages = entry?.atlas?.pages;
      if (Array.isArray(pages)) {
        for (let i = 0; i < pages.length; i++) {
          const p = pages[i];
          if (p?._pixiTexture) {
            try {
              if (!p._pixiTexture.destroyed) p._pixiTexture.destroy(false);
            } catch { /* ignore */ }
            p._pixiTexture = null;
          }
        }
      }
    }
  }
  if (preloadedBattleKeys.size > 160) {
    preloadedBattleKeys.clear();
  }
  if (failedPaths.size > 120) {
    failedPaths.clear();
  }
}
