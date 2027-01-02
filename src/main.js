// Round 28 renderer patch SHA-256 314eb4c4521ccb4384a351f613a7e4f6b97b9aa9a5cb207c7d57cdfdb5c21e45
// round25 font renderer and scrolling
import { LuaVMHost } from './cocos_shim/LuaVMHost.js?v=20261222r798';
import { installHostExtensions } from './cocos_shim/LuaHostExtensions.js?v=20261225r821';
import { initFengariWasm } from './cocos_shim/FengariWasmAdapter.js?v=20261222r796';
import './cocos_shim/CocosCoreShim.js?v=20261210r460';
import './cocos_shim/CocosUISpineAudioShim.js?v=20261210r460';
import { NetworkHook } from './cocos_shim/NetworkHook.js?v=20261210r460';
import {
  collectCachedSpineBaseTextures,
  getOrCreateSpineNode,
  getSpineBatchStats,
  invalidateSpineVfxState,
  loadDecodedBaseTexture,
  preloadCommonBattleVfx,
  preloadSpine,
  preloadUiAndHeroSpines,
  pruneSpineCaches,
  setGpuPrewarmHandler,
  setResIndex as setSpineResIndex,
  syncActiveSpines,
  tickActiveSpines,
} from './cocos_shim/SpineRenderer.js?v=20261208r396';

globalThis.__INU_REPORT_ERROR__ = (() => {
  if (typeof window === 'undefined') return () => {};
  let sentCount = 0;
  const seen = new Set();
  const queue = [];
  let timer = null;

  const flush = () => {
    if (queue.length === 0) return;
    const errors = queue.splice(0, 5);
    // Gửi lỗi về đúng máy chủ người chơi đang vào, để nhật ký lỗi của máy đó thấy được.
    const apiBase = String(globalThis.__INU_ACTIVE_API_BASE__ || window.__INU_API_BASE__ || "").replace(/\/+$/, "");
    const version = window.__INU_APP_VERSION__ || "";
    const playerId = String(globalThis.__INU_ACTIVE_PLAYER_ID__ || "");
    fetch(`${apiBase}/api/client-error`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerId, version, errors }),
      keepalive: true
    }).catch(() => {});
    if (queue.length > 0 && !timer) {
      timer = setTimeout(() => { timer = null; flush(); }, 3000);
    }
  };

  return (kind, err) => {
    try {
      if (sentCount >= 20) return;
      const msg = err?.stack || String(err || '');
      let text = `[${kind}] `;
      if (err?.stack) {
        const lines = err.stack.split('\n');
        text += (lines[0] || msg) + '\n' + lines.slice(1, 4).join('\n');
      } else {
        text += msg;
      }
      text = text.slice(0, 600);
      if (!text.trim()) return;
      if (/Failed to fetch|NetworkError|Load failed|AbortError|ResizeObserver|Script error\.?$/i.test(text)) return;

      const key = text.slice(0, 160);
      if (seen.has(key)) return;
      seen.add(key);

      sentCount++;
      queue.push(text);
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          flush();
        }, 3000);
      }
    } catch {}
  };
})();

const IS_IOS_WEBKIT =
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
    (navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1));

// Disable GPU mipmap generation for 2D UI/Spine textures: saves ~33% VRAM
// and eliminates WebGL texture-upload frame spikes on mobile & desktop.
try {
  if (globalThis.PIXI?.settings && globalThis.PIXI?.MIPMAP_MODES) {
    globalThis.PIXI.settings.MIPMAP_TEXTURES = globalThis.PIXI.MIPMAP_MODES.OFF;
  }
} catch { /* ignore */ }

const WIDTH = 1136;
const HEIGHT = 640;

const PLISTS = [
  'resManual/ui_renwuqianghua.plist',
  'resManual/tupo_start.plist',
  'resManual/skill_particle_snow2.plist',
  'resManual/skill_particle_snow.plist',
  'resManual/skill_particle_flower.plist',
  'resManual/skill_background.plist',
  'resManual/effect_ui_zhangjie_smoke.plist',
  'resManual/effect_ui_zhangjie_lizi.plist',
  'resManual/effect_ui_skill_display.plist',
  'resManual/effect_ui_particle_rain.plist',
  'resManual/effect_particle_yinghua1.plist',
  'resManual/duobao.plist',
  'ui/home_main_btn_night.plist',
  'ui/home_main_btn_newyear.plist',
  'ui/home_main_btn_day.plist',
  'ui/home_main_btn_christmas.plist',
  'ui/home_main_btn_christmas_day_v2.plist',
  'ui/home_plist_christmas_day.plist',
  'ui/homeNaviBtn.plist',
  'ui/home_plist_day.plist',
  'ui/home_plist_christmas.plist',
  'ui/home_plist_newyear.plist',
  'ui/home_plist_newyear_day.plist',
  'ui/home_plist_night.plist',
];

const errorBox = document.getElementById('error-message');
let gameBooted = false;

let resIndex = { byName: {}, sizes: {} };

function countNodes(node) {
  if (!node || typeof node !== 'object') return 0;
  let count = 1;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      count += countNodes(child);
    }
  }
  return count;
}

function collectVisualItems(node, items = []) {
  if (!node || typeof node !== 'object') return items;
  if (node.texture || node.text || node.titleText || node.skelPath) {
    items.push({
      class: node.className || node.baseClass,
      tex: node.texture,
      text: node.text || node.titleText,
      skel: node.skelPath,
      x: node.x,
      y: node.y,
    });
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectVisualItems(child, items);
    }
  }
  return items;
}

function showError(error) {
  console.error('[Khởi động]', error);
  if (!gameBooted) {
    errorBox.hidden = false;
    errorBox.textContent =
      'Không thể khởi động trò chơi. Vui lòng kiểm tra tài nguyên và mở bảng console để xem chi tiết.';
  }
}

function plistValue(element) {
  if (!element) return null;

  if (element.tagName === 'dict') {
    const result = {};
    const children = Array.from(element.children);
    for (let i = 0; i < children.length; i += 2) {
      if (children[i]?.tagName === 'key' && children[i + 1]) {
        result[children[i].textContent] = plistValue(children[i + 1]);
      }
    }
    return result;
  }

  if (element.tagName === 'array') {
    return Array.from(element.children, plistValue);
  }

  if (element.tagName === 'true') return true;
  if (element.tagName === 'false') return false;
  if (element.tagName === 'integer' || element.tagName === 'real') {
    return Number(element.textContent);
  }
  return element.textContent;
}

function numbers(value) {
  return String(value || '').match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
}

const particlePlistCache = new Map();
const particlePlistPending = new Set();
const activeParticleSystems = new Set();
let fallbackParticleTexture = null;
let sharedGrayFilter = null;
let sharedBlackFilter = null;

function getSharedGrayFilter() {
  if (!sharedGrayFilter && PIXI?.ColorMatrixFilter) {
    const f = new PIXI.ColorMatrixFilter();
    f.matrix = [
      0.299, 0.587, 0.114, 0, 0,
      0.299, 0.587, 0.114, 0, 0,
      0.299, 0.587, 0.114, 0, 0,
      0,     0,     0,     1, 0,
    ];
    sharedGrayFilter = f;
  }
  return sharedGrayFilter;
}

function getSharedBlackFilter() {
  if (!sharedBlackFilter && PIXI?.ColorMatrixFilter) {
    const f = new PIXI.ColorMatrixFilter();
    f.matrix = [
      0, 0, 0, 0, 0,
      0, 0, 0, 0, 0,
      0, 0, 0, 0, 0,
      0, 0, 0, 1, 0,
    ];
    sharedBlackFilter = f;
  }
  return sharedBlackFilter;
}

function applyNodeShaderFilter(display, node) {
  if (!display || display.destroyed || !node) return;
  const target = display._simpleSprite || display._nineSlicePlane ||
    display._progressSprite || display._sceneSpine || display;
  if (!target || target.destroyed) return;
  const mode = node.shaderMode === 'black'
    ? 'black'
    : ((node.gray || node.shaderMode === 'gray') ? 'gray' : null);
  if (target._appliedShaderMode === mode) return;
  target._appliedShaderMode = mode;

  const grayF = sharedGrayFilter;
  const blackF = sharedBlackFilter;
  const current = Array.isArray(target.filters)
    ? target.filters.filter((f) => f && f !== grayF && f !== blackF)
    : [];
  const nextFilter = mode === 'black'
    ? getSharedBlackFilter()
    : (mode === 'gray' ? getSharedGrayFilter() : null);
  if (nextFilter) current.push(nextFilter);
  target.filters = current.length > 0 ? current : null;
}

function resolvePixiBlendMode(blendMode) {
  if (blendMode === 'add') return PIXI.BLEND_MODES.ADD;
  if (blendMode === 'multiply') return PIXI.BLEND_MODES.MULTIPLY;
  if (blendMode === 'screen') return PIXI.BLEND_MODES.SCREEN;
  return PIXI.BLEND_MODES.NORMAL;
}

function applyNodeBlendMode(display, node) {
  if (!display || display.destroyed || !node) return;
  const target = display._simpleSprite || display._nineSlicePlane || display._progressSprite;
  if (!target || target.destroyed) return;
  const pixiBlend = resolvePixiBlendMode(node.blendMode);
  if (target.blendMode !== pixiBlend) {
    target.blendMode = pixiBlend;
  }
}

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n >= 1 ? 1 : n;
}

function renderDrawNodeGraphics(gfx, node) {
  if (!gfx || gfx.destroyed) return;
  gfx.clear();
  const ops = Array.isArray(node?.drawOps) ? node.drawOps : [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    if (!op || !op.kind) continue;
    const kind = op.kind;
    if (kind === 'line' || kind === 'segment') {
      const w = Math.max(1, Number(op.w) || 2);
      const rgb = Number(op.rgb) || 0;
      const a = clamp01(op.a ?? 1);
      gfx.lineStyle({
        width: w,
        color: rgb,
        alpha: a,
        cap: PIXI.LINE_CAP ? PIXI.LINE_CAP.ROUND : 'round',
        join: PIXI.LINE_JOIN ? PIXI.LINE_JOIN.ROUND : 'round',
      });
      gfx.moveTo(Number(op.x1) || 0, -(Number(op.y1) || 0));
      gfx.lineTo(Number(op.x2) || 0, -(Number(op.y2) || 0));
    } else if (kind === 'dot') {
      gfx.lineStyle(0);
      gfx.beginFill(Number(op.rgb) || 0xffffff, clamp01(op.a ?? 1));
      gfx.drawCircle(Number(op.x) || 0, -(Number(op.y) || 0), Math.max(0.5, Number(op.rad) || 2));
      gfx.endFill();
    } else if (kind === 'rect' || kind === 'solidRect') {
      const x1 = Number(op.x1) || 0;
      const y1 = -(Number(op.y1) || 0);
      const x2 = Number(op.x2) || 0;
      const y2 = -(Number(op.y2) || 0);
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.abs(x2 - x1);
      const rh = Math.abs(y2 - y1);
      const rgb = Number(op.rgb) || 0;
      const a = clamp01(op.a ?? 1);
      if (kind === 'solidRect') {
        gfx.lineStyle(0);
        gfx.beginFill(rgb, a);
        gfx.drawRect(rx, ry, rw, rh);
        gfx.endFill();
      } else {
        gfx.lineStyle(Math.max(1, Number(op.w) || 2), rgb, a);
        gfx.drawRect(rx, ry, rw, rh);
      }
    } else if (kind === 'poly') {
      const pts = Array.isArray(op.pts) ? op.pts : [];
      if (pts.length < 4) continue;
      const flipped = new Array(pts.length);
      for (let j = 0; j < pts.length; j += 2) {
        flipped[j] = Number(pts[j]) || 0;
        flipped[j + 1] = -(Number(pts[j + 1]) || 0);
      }
      const fa = clamp01(op.fa ?? 0);
      const bw = Number(op.bw) || 0;
      const ba = clamp01(op.ba ?? 0);
      if (bw > 0 && ba > 0) {
        gfx.lineStyle(bw, Number(op.bc) || 0, ba);
      } else {
        gfx.lineStyle(0);
      }
      if (fa > 0) {
        gfx.beginFill(Number(op.fc) || 0, fa);
      }
      if (op.closed || fa > 0) {
        gfx.drawPolygon(flipped);
      } else {
        gfx.moveTo(flipped[0], flipped[1]);
        for (let j = 2; j < flipped.length; j += 2) {
          gfx.lineTo(flipped[j], flipped[j + 1]);
        }
      }
      if (fa > 0) {
        gfx.endFill();
      }
    } else if (kind === 'circle') {
      const cx = Number(op.x) || 0;
      const cy = -(Number(op.y) || 0);
      const rad = Math.max(0.5, Number(op.rad) || 4);
      const rx = rad * Math.abs(Number(op.sx) || 1);
      const ry = rad * Math.abs(Number(op.sy) || 1);
      const rgb = Number(op.rgb) || 0xffffff;
      const a = clamp01(op.a ?? 1);
      if (op.solid) {
        gfx.lineStyle(0);
        gfx.beginFill(rgb, a);
        gfx.drawEllipse(cx, cy, rx, ry);
        gfx.endFill();
      } else {
        gfx.lineStyle(Math.max(1, Number(op.w) || 2), rgb, a);
        gfx.drawEllipse(cx, cy, rx, ry);
        if (op.lineToCenter) {
          const ang = Number(op.ang) || 0;
          gfx.moveTo(cx, cy);
          gfx.lineTo(cx + Math.cos(ang) * rx, cy - Math.sin(ang) * ry);
        }
      }
    }
  }
}

function isLiveParticleTexture(tex) {
  return Boolean(tex && !tex.destroyed && tex.baseTexture && !tex.baseTexture.destroyed);
}

function getFallbackParticleTexture() {
  if (isLiveParticleTexture(fallbackParticleTexture)) return fallbackParticleTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.75)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
  }
  fallbackParticleTexture = PIXI.Texture.from(canvas);
  return fallbackParticleTexture;
}

function normalizeParticlePlistKey(rawPath) {
  return String(rawPath || '').trim().replace(/\\/g, '/')
    .replace(/^\/+/, '').replace(/^public\/res\//i, '').replace(/^res\//i, '');
}

function parseParticlePlistDict(data) {
  const num = (k, def = 0) => {
    const v = Number(data[k]);
    return Number.isFinite(v) ? v : def;
  };
  return {
    emitterMode: num('emitterType', 0),
    totalParticles: Math.max(1, Math.round(num('maxParticles', 30))),
    duration: num('duration', -1),
    life: Math.max(0.05, num('particleLifespan', 1.2)),
    lifeVar: Math.max(0, num('particleLifespanVariance', 0)),
    angle: num('angle', 90),
    angleVar: num('angleVariance', 0),
    speed: num('speed', 0),
    speedVar: num('speedVariance', 0),
    gravity: { x: num('gravityx', 0), y: num('gravityy', 0) },
    radialAccel: num('radialAcceleration', 0),
    radialAccelVar: num('radialAccelVariance', 0),
    tangentialAccel: num('tangentialAcceleration', 0),
    tangentialAccelVar: num('tangentialAccelVariance', 0),
    posVar: { x: num('sourcePositionVariancex', 0), y: num('sourcePositionVariancey', 0) },
    startSize: num('startParticleSize', 20),
    startSizeVar: num('startParticleSizeVariance', 0),
    endSize: num('finishParticleSize', -1),
    endSizeVar: num('finishParticleSizeVariance', 0),
    startSpin: num('rotationStart', 0),
    startSpinVar: num('rotationStartVariance', 0),
    endSpin: num('rotationEnd', 0),
    endSpinVar: num('rotationEndVariance', 0),
    startRadius: num('maxRadius', 0),
    startRadiusVar: num('maxRadiusVariance', 0),
    endRadius: num('minRadius', 0),
    endRadiusVar: num('minRadiusVariance', 0),
    rotatePerSecond: num('rotatePerSecond', 0),
    rotatePerSecondVar: num('rotatePerSecondVariance', 0),
    startColor: {
      r: clamp01(num('startColorRed', 1)),
      g: clamp01(num('startColorGreen', 1)),
      b: clamp01(num('startColorBlue', 1)),
      a: clamp01(num('startColorAlpha', 1)),
    },
    startColorVar: {
      r: clamp01(num('startColorVarianceRed', 0)),
      g: clamp01(num('startColorVarianceGreen', 0)),
      b: clamp01(num('startColorVarianceBlue', 0)),
      a: clamp01(num('startColorVarianceAlpha', 0)),
    },
    endColor: {
      r: clamp01(num('finishColorRed', 1)),
      g: clamp01(num('finishColorGreen', 1)),
      b: clamp01(num('finishColorBlue', 1)),
      a: clamp01(num('finishColorAlpha', 0)),
    },
    endColorVar: {
      r: clamp01(num('finishColorVarianceRed', 0)),
      g: clamp01(num('finishColorVarianceGreen', 0)),
      b: clamp01(num('finishColorVarianceBlue', 0)),
      a: clamp01(num('finishColorVarianceAlpha', 0)),
    },
    blendAdditive: num('blendFuncDestination', 771) === 1,
    texture: String(data.textureFileName || '').trim(),
  };
}

function lookupParticlePlist(rawPath) {
  if (!rawPath) return null;
  const clean = normalizeParticlePlistKey(rawPath);
  const base = clean.split('/').pop();
  return particlePlistCache.get(clean) ||
    particlePlistCache.get(base) ||
    particlePlistCache.get(clean.toLowerCase()) ||
    particlePlistCache.get(base.toLowerCase()) ||
    null;
}

function ensureParticlePlistLoaded(rawPath) {
  if (!rawPath) return;
  if (lookupParticlePlist(rawPath)) return;
  const clean = normalizeParticlePlistKey(rawPath);
  const base = clean.split('/').pop();
  const resolved = resIndex?.sizes?.[clean] ? clean :
    (resIndex?.byName?.[clean] || resIndex?.byName?.[base] ||
     resIndex?.byName?.[clean.toLowerCase()] || resIndex?.byName?.[base.toLowerCase()] ||
     (clean.includes('/') ? clean : `resManual/${clean}`));
  if (!resolved || particlePlistPending.has(resolved)) return;
  particlePlistPending.add(resolved);
  void loadPlist(resolved).finally(() => {
    particlePlistPending.delete(resolved);
  });
}

function buildEffectiveParticleConfig(pNode) {
  const plistCfg = pNode?.plist ? lookupParticlePlist(pNode.plist) : null;
  if (pNode?.plist && !plistCfg) ensureParticlePlistLoaded(pNode.plist);
  const base = plistCfg || {
    emitterMode: 0,
    totalParticles: 36,
    duration: -1,
    life: 1.4,
    lifeVar: 0.3,
    angle: 90,
    angleVar: 25,
    speed: 65,
    speedVar: 20,
    gravity: { x: 0, y: 0 },
    radialAccel: 0,
    radialAccelVar: 0,
    tangentialAccel: 0,
    tangentialAccelVar: 0,
    posVar: { x: 10, y: 10 },
    startSize: 22,
    startSizeVar: 6,
    endSize: -1,
    endSizeVar: 0,
    startSpin: 0,
    startSpinVar: 0,
    endSpin: 0,
    endSpinVar: 0,
    startRadius: 0,
    startRadiusVar: 0,
    endRadius: 0,
    endRadiusVar: 0,
    rotatePerSecond: 0,
    rotatePerSecondVar: 0,
    startColor: { r: 1, g: 1, b: 1, a: 1 },
    startColorVar: { r: 0, g: 0, b: 0, a: 0 },
    endColor: { r: 1, g: 1, b: 1, a: 0 },
    endColorVar: { r: 0, g: 0, b: 0, a: 0 },
    blendAdditive: true,
    texture: '',
  };
  const cfg = {
    ...base,
    sourcePos: pNode?.sourcePos ? { x: Number(pNode.sourcePos.x) || 0, y: Number(pNode.sourcePos.y) || 0 } : { x: 0, y: 0 },
    posVar: pNode?.posVar ? { x: Number(pNode.posVar.x) || 0, y: Number(pNode.posVar.y) || 0 } : { ...base.posVar },
    gravity: pNode?.gravity ? { x: Number(pNode.gravity.x) || 0, y: Number(pNode.gravity.y) || 0 } : { ...base.gravity },
    startColor: pNode?.startColor ? { ...pNode.startColor } : { ...base.startColor },
    startColorVar: pNode?.startColorVar ? { ...pNode.startColorVar } : { ...base.startColorVar },
    endColor: pNode?.endColor ? { ...pNode.endColor } : { ...base.endColor },
    endColorVar: pNode?.endColorVar ? { ...pNode.endColorVar } : { ...base.endColorVar },
  };
  for (const key of [
    'emitterMode', 'totalParticles', 'emissionRate', 'duration', 'life', 'lifeVar',
    'angle', 'angleVar', 'speed', 'speedVar', 'radialAccel', 'radialAccelVar',
    'tangentialAccel', 'tangentialAccelVar', 'startSize', 'startSizeVar', 'endSize', 'endSizeVar',
    'startSpin', 'startSpinVar', 'endSpin', 'endSpinVar',
    'startRadius', 'startRadiusVar', 'endRadius', 'endRadiusVar',
    'rotatePerSecond', 'rotatePerSecondVar', 'blendAdditive',
  ]) {
    if (pNode?.[key] !== undefined) cfg[key] = pNode[key];
  }
  if (pNode?.texture) cfg.texture = pNode.texture;
  cfg.maxParticles = Math.min(120, Math.max(1, Math.round(Number(cfg.totalParticles) || 30)));
  const avgLife = Math.max(0.15, (Number(cfg.life) || 0) + (Number(cfg.lifeVar) || 0) * 0.5);
  cfg.emissionRate = Number(cfg.emissionRate) > 0
    ? Math.min(120, Number(cfg.emissionRate))
    : Math.min(120, cfg.maxParticles / avgLife);
  cfg.active = pNode?.active !== false;
  cfg.resetCount = Number(pNode?.resetCount) || 0;
  cfg.plistReady = !pNode?.plist || Boolean(plistCfg);
  return cfg;
}

const VFX_MODES = new Set(['full', 'lite', 'off']);
const VFX_MODE_LABELS = { full: 'Đủ', lite: 'Nhẹ', off: 'Tắt' };
function normalizeVfxMode(mode) {
  const m = String(mode || '').toLowerCase();
  return VFX_MODES.has(m) ? m : 'full';
}
let hasSavedVfxPreference = false;
if (typeof globalThis.__INU_VFX_MODE__ !== 'string' || !VFX_MODES.has(globalThis.__INU_VFX_MODE__)) {
  let savedVfx = 'full';
  try {
    const rawSaved = localStorage.getItem('inu_vfx_mode');
    if (rawSaved && VFX_MODES.has(String(rawSaved).toLowerCase())) {
      savedVfx = normalizeVfxMode(rawSaved);
      hasSavedVfxPreference = true;
    }
  } catch { /* ignore */ }
  globalThis.__INU_VFX_MODE__ = savedVfx;
}
function syncVfxPillUi() {
  try {
    const btn = document.getElementById('battle-vfx-pill');
    if (!btn) return;
    const mode = normalizeVfxMode(globalThis.__INU_VFX_MODE__);
    btn.textContent = `VFX: ${VFX_MODE_LABELS[mode] || 'Đủ'}`;
    btn.dataset.vfxMode = mode;
  } catch { /* ignore */ }
}
globalThis.__INU_GET_VFX__ = () => normalizeVfxMode(globalThis.__INU_VFX_MODE__);
globalThis.__INU_SET_VFX__ = (mode, persist = true) => {
  const next = normalizeVfxMode(mode);
  globalThis.__INU_VFX_MODE__ = next;
  if (persist) {
    hasSavedVfxPreference = true;
    try { localStorage.setItem('inu_vfx_mode', next); } catch { /* ignore */ }
  }
  invalidateSpineVfxState();
  syncVfxPillUi();
  if (window.__INU_PERF__) window.__INU_PERF__.vfx = next;
  return next;
};

// Incremental GPU texture pre-warm queue (uploads at most 2 textures/frame via renderer.texture.bind)
const gpuPrewarmQueue = [];
const gpuPrewarmSeen = new WeakSet();
function enqueueGpuPrewarm(bt) {
  if (!bt || bt.destroyed || !bt.valid || gpuPrewarmSeen.has(bt)) return;
  gpuPrewarmSeen.add(bt);
  gpuPrewarmQueue.push(bt);
}
function drainGpuPrewarmQueue(renderer, maxPerFrame = 2) {
  if (!renderer?.texture || gpuPrewarmQueue.length === 0) return;
  let uploaded = 0;
  while (gpuPrewarmQueue.length > 0 && uploaded < maxPerFrame) {
    const bt = gpuPrewarmQueue.shift();
    if (!bt || bt.destroyed || !bt.valid) continue;
    try {
      renderer.texture.bind(bt);
      uploaded++;
    } catch { /* ignore */ }
  }
}
setGpuPrewarmHandler(enqueueGpuPrewarm);

function createParticleLayer(maxSize = 256) {
  if (typeof PIXI.ParticleContainer === 'function') {
    try {
      const batch = new PIXI.ParticleContainer(Math.max(64, Math.min(2048, maxSize)), {
        scale: true,
        position: true,
        rotation: true,
        uvs: true,
        tint: true,
        alpha: true,
      });
      batch._isParticleBatch = true;
      return batch;
    } catch { /* fallback to Container */ }
  }
  return new PIXI.Container();
}

// Ảnh hạt có thể đã bị giải phóng khi dọn bộ nhớ: lấy lại ảnh còn sống rồi gán cho mọi hạt đang có.
function ensureLiveParticleTexture(state) {
  if (isLiveParticleTexture(state.texture)) return state.texture;
  const resolved = state.textureName ? resolveCocosTexture(state.textureName) : null;
  const next = resolved && resolved !== PIXI.Texture.EMPTY && isLiveParticleTexture(resolved)
    ? resolved
    : getFallbackParticleTexture();
  state.texture = next;
  for (const p of state.particles) if (p.sprite && !p.sprite.destroyed) p.sprite.texture = next;
  for (const sp of state.pool) if (sp && !sp.destroyed) sp.texture = next;
  return next;
}

function syncParticleNode(display, node) {
  let state = display._particleState;
  const pNode = node.particle || {};
  if (!state) {
    const layer = createParticleLayer(Number(pNode.maxParticles) || 256);
    display.addChild(layer);
    state = {
      display,
      layer,
      particles: [],
      pool: [],
      elapsed: 0,
      emitAccum: 0,
      lastResetCount: -1,
      lastRev: -1,
      textureName: '',
      texture: null,
      cfg: null,
    };
    display._particleState = state;
    activeParticleSystems.add(state);
  }
  const needsRebuildCfg = !state.cfg || state.lastRev !== (node.particleRev ?? 0) ||
    (!state.cfg.plistReady && Boolean(pNode.plist && lookupParticlePlist(pNode.plist)));
  if (needsRebuildCfg) {
    state.cfg = buildEffectiveParticleConfig(pNode);
    state.lastRev = node.particleRev ?? 0;
    state.layer.blendMode = state.cfg.blendAdditive ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
    const texName = state.cfg.texture || '';
    if (texName !== state.textureName || !state.texture) {
      state.textureName = texName;
      const resolved = texName ? resolveCocosTexture(texName) : null;
      state.texture = (resolved && resolved !== PIXI.Texture.EMPTY) ? resolved : getFallbackParticleTexture();
      for (const p of state.particles) p.sprite.texture = state.texture;
      for (const sp of state.pool) sp.texture = state.texture;
    }
    if (state.lastResetCount !== state.cfg.resetCount) {
      state.lastResetCount = state.cfg.resetCount;
      state.elapsed = 0;
      state.emitAccum = 0;
    }
  }
}

function spawnOneParticle(state, cfg) {
  const randVar = (v) => (v ? (Math.random() * 2 - 1) * v : 0);
  const life = Math.max(0.12, (Number(cfg.life) || 0) + randVar(Number(cfg.lifeVar) || 0));
  const sx = (cfg.sourcePos?.x || 0) + randVar(cfg.posVar?.x || 0);
  const sy = -((cfg.sourcePos?.y || 0) + randVar(cfg.posVar?.y || 0));
  const angDeg = (Number(cfg.angle) || 0) + randVar(Number(cfg.angleVar) || 0);
  const angRad = (angDeg * Math.PI) / 180;
  const spd = Math.max(0, (Number(cfg.speed) || 0) + randVar(Number(cfg.speedVar) || 0));

  const startSize = Math.max(2, (Number(cfg.startSize) || 18) + randVar(Number(cfg.startSizeVar) || 0));
  const rawEndSize = Number(cfg.endSize);
  const endSize = rawEndSize < 0 ? startSize : Math.max(0, rawEndSize + randVar(Number(cfg.endSizeVar) || 0));

  const startSpin = (Number(cfg.startSpin) || 0) + randVar(Number(cfg.startSpinVar) || 0);
  const endSpin = (Number(cfg.endSpin) || 0) + randVar(Number(cfg.endSpinVar) || 0);

  const sc = cfg.startColor || { r: 1, g: 1, b: 1, a: 1 };
  const scv = cfg.startColorVar || { r: 0, g: 0, b: 0, a: 0 };
  const ec = cfg.endColor || { r: 1, g: 1, b: 1, a: 0 };
  const ecv = cfg.endColorVar || { r: 0, g: 0, b: 0, a: 0 };

  const sr = clamp01(sc.r + randVar(scv.r));
  const sg = clamp01(sc.g + randVar(scv.g));
  const sb = clamp01(sc.b + randVar(scv.b));
  const sa = clamp01(sc.a + randVar(scv.a));
  const er = clamp01(ec.r + randVar(ecv.r));
  const eg = clamp01(ec.g + randVar(ecv.g));
  const eb = clamp01(ec.b + randVar(ecv.b));
  const ea = clamp01(ec.a + randVar(ecv.a));

  const liveTexture = ensureLiveParticleTexture(state);
  let sprite = state.pool.pop();
  if (!sprite || sprite.destroyed) {
    sprite = new PIXI.Sprite(liveTexture);
    sprite.anchor.set(0.5, 0.5);
  } else {
    sprite.texture = liveTexture;
  }
  sprite.blendMode = cfg.blendAdditive ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
  sprite.visible = true;
  sprite.alpha = 1;
  if (sprite.parent !== state.layer) state.layer.addChild(sprite);

  const p = {
    sprite,
    age: 0,
    life,
    x: sx,
    y: sy,
    ox: cfg.sourcePos?.x || 0,
    oy: -(cfg.sourcePos?.y || 0),
    vx: Math.cos(angRad) * spd,
    vy: -Math.sin(angRad) * spd,
    radialAccel: (Number(cfg.radialAccel) || 0) + randVar(Number(cfg.radialAccelVar) || 0),
    tangentialAccel: (Number(cfg.tangentialAccel) || 0) + randVar(Number(cfg.tangentialAccelVar) || 0),
    radius: Math.max(0, (Number(cfg.startRadius) || 0) + randVar(Number(cfg.startRadiusVar) || 0)),
    endRadius: Math.max(0, (Number(cfg.endRadius) || 0) + randVar(Number(cfg.endRadiusVar) || 0)),
    orbitAngle: angRad,
    rotPerSec: ((Number(cfg.rotatePerSecond) || 0) + randVar(Number(cfg.rotatePerSecondVar) || 0)) * Math.PI / 180,
    startSize,
    endSize,
    startSpin,
    endSpin,
    sr, sg, sb, sa,
    er, eg, eb, ea,
  };
  state.particles.push(p);
}

function tickActiveParticles(dt, stage) {
  try {
    tickActiveParticlesUnsafe(dt, stage);
  } catch (err) {
    for (const state of activeParticleSystems) {
      try {
        const disp = state.display;
        const lay = state.layer;
        const tex = state.texture;
        const baseTex = tex?.baseTexture;
        const deadDisp = !disp || disp.destroyed;
        const deadLay = !lay || lay.destroyed;
        const deadTex = !tex || tex.destroyed || !baseTex || baseTex.destroyed;
        let deadSprite = false;
        if (state.particles) {
          for (const p of state.particles) {
            const spr = p?.sprite;
            if (spr && (spr.destroyed || !spr.transform)) {
              deadSprite = true;
              break;
            }
          }
        }
        if (deadDisp || deadLay || deadTex || deadSprite) {
          activeParticleSystems.delete(state);
        }
      } catch {
        activeParticleSystems.delete(state);
      }
    }
    globalThis.__INU_REPORT_ERROR__?.("particle", err);
  }
}

function tickActiveParticlesUnsafe(dt, stage) {
  if (!dt || dt <= 0 || activeParticleSystems.size === 0) return;
  const safeDt = Math.min(0.05, dt);
  const vfxMode = globalThis.__INU_VFX_MODE__ || 'full';
  const heavyFrame = Boolean(globalThis.__INU_HEAVY_FRAME__);
  const battleVfxActive = Boolean(globalThis.__INU_IN_BATTLE__) && (globalThis.__INU_VISIBLE_BATTLE_VFX__ || 0) > 0;
  const rateScale = vfxMode === 'off'
    ? 0
    : (vfxMode === 'lite'
      ? (battleVfxActive ? 0 : 0.35)
      : (battleVfxActive ? 0.2 : (heavyFrame ? 0.5 : 1)));
  const maxSpawnPerTick = vfxMode === 'lite'
    ? (battleVfxActive ? 0 : 4)
    : (battleVfxActive ? 2 : (heavyFrame ? 5 : 12));

  for (const state of activeParticleSystems) {
    const display = state.display;
    if (!display || display.destroyed || !state.layer || state.layer.destroyed) {
      activeParticleSystems.delete(state);
      continue;
    }
    if (vfxMode === 'off') {
      if (state.particles.length > 0) {
        for (let i = state.particles.length - 1; i >= 0; i--) {
          const sp = state.particles[i].sprite;
          sp.visible = false;
          sp.alpha = 0;
          sp.scale.set(0);
          state.pool.push(sp);
        }
        state.particles.length = 0;
      }
      if (state.layer.visible) state.layer.visible = false;
      continue;
    }
    if (!state.layer.visible) state.layer.visible = true;
    if (!isDisplayEffectivelyVisible(display, stage)) continue;
    const cfg = state.cfg;
    if (!cfg) continue;
    ensureLiveParticleTexture(state);

    // Emit new particles while active and within duration
    const effectiveMaxParticles = Math.max(4, Math.floor(cfg.maxParticles * rateScale));
    const canEmit = cfg.active && (cfg.duration < 0 || state.elapsed < cfg.duration);
    if (canEmit) {
      state.elapsed += safeDt;
      state.emitAccum += cfg.emissionRate * rateScale * safeDt;
      let spawned = 0;
      while (state.emitAccum >= 1 && state.particles.length < effectiveMaxParticles && spawned < maxSpawnPerTick) {
        state.emitAccum -= 1;
        spawnOneParticle(state, cfg);
        spawned++;
      }
      if (state.emitAccum > 4) state.emitAccum = 4;
    }

    const gx = Number(cfg.gravity?.x) || 0;
    const gy = -(Number(cfg.gravity?.y) || 0);
    const isRadiusMode = Number(cfg.emitterMode) === 1;
    const texW = Math.max(1, state.texture?.orig?.width || state.texture?.baseTexture?.width || 32);

    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.age += safeDt;
      if (p.age >= p.life) {
        p.sprite.visible = false;
        p.sprite.alpha = 0;
        p.sprite.scale.set(0);
        const last = state.particles.pop();
        if (i < state.particles.length) state.particles[i] = last;
        state.pool.push(p.sprite);
        continue;
      }
      const t = p.age / p.life;
      if (isRadiusMode) {
        p.orbitAngle += p.rotPerSec * safeDt;
        const r = p.radius + (p.endRadius - p.radius) * t;
        p.x = p.ox + Math.cos(p.orbitAngle) * r;
        p.y = p.oy - Math.sin(p.orbitAngle) * r;
      } else {
        let ax = gx;
        let ay = gy;
        if (p.radialAccel !== 0 || p.tangentialAccel !== 0) {
          const dx = p.x - p.ox;
          const dy = p.y - p.oy;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            ax += nx * p.radialAccel - ny * p.tangentialAccel;
            ay += ny * p.radialAccel + nx * p.tangentialAccel;
          }
        }
        p.vx += ax * safeDt;
        p.vy += ay * safeDt;
        p.x += p.vx * safeDt;
        p.y += p.vy * safeDt;
      }
      const size = Math.max(1, p.startSize + (p.endSize - p.startSize) * t);
      const scale = size / texW;
      const r = Math.round(clamp01(p.sr + (p.er - p.sr) * t) * 255);
      const g = Math.round(clamp01(p.sg + (p.eg - p.sg) * t) * 255);
      const b = Math.round(clamp01(p.sb + (p.eb - p.sb) * t) * 255);
      const a = clamp01(p.sa + (p.ea - p.sa) * t);

      p.sprite.position.set(p.x, p.y);
      p.sprite.scale.set(scale, scale);
      p.sprite.angle = p.startSpin + (p.endSpin - p.startSpin) * t;
      p.sprite.tint = (r << 16) | (g << 8) | b;
      p.sprite.alpha = a;
    }
  }
}

async function loadPlist(relativePath) {
  try {
    const plistUrl = new URL(`public/res/${relativePath}`, document.baseURI);
    const response = await fetch(plistUrl);
    if (!response.ok) throw new Error(`${plistUrl}: HTTP ${response.status}`);

    const xml = new DOMParser().parseFromString(await response.text(), 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error(`Plist không hợp lệ: ${plistUrl}`);

    const data = plistValue(xml.documentElement.firstElementChild);
    if (!data) return;

    if (!data.frames && !data.metadata) {
      if (data.maxParticles !== undefined || data.particleLifespan !== undefined || data.emitterType !== undefined) {
        const cleanKey = normalizeParticlePlistKey(relativePath);
        const baseKey = cleanKey.split('/').pop();
        const parsed = parseParticlePlistDict(data);
        for (const k of [cleanKey, baseKey, cleanKey.toLowerCase(), baseKey.toLowerCase()]) {
          if (k) particlePlistCache.set(k, parsed);
        }
      }
      return;
    }

    const plistKey = String(relativePath).trim().replace(/\\/g, '/')
      .replace(/^\/+/, '').replace(/^public\/res\//i, '').replace(/^res\//i, '');
    const plistBase = plistKey.split('/').pop();
    const frameNames = Object.keys(data.frames || {});
    window.__plistFramesMap = window.__plistFramesMap || {};
    window.__plistFramesMap[plistKey] = frameNames;
    window.__plistFramesMap[plistBase] = frameNames;
    window.__plistFrameSizes = window.__plistFrameSizes || {};

    const metadata = data.metadata || {};
    const textureName =
      metadata.realTextureFileName ||
      metadata.textureFileName ||
      relativePath.split('/').pop().replace(/\.plist$/i, '.png');
    const textureKey = String(textureName).trim().replace(/\\/g, '/')
      .replace(/^\/+/, '').replace(/^public\/res\//i, '').replace(/^res\//i, '');
    const textureBase = textureKey.split('/').pop();
    const localKey = new URL(textureKey, new URL(plistKey, 'https://res.invalid/'))
      .pathname.replace(/^\/+/, '');
    const indexedTexture = resIndex?.sizes?.[localKey] ? localKey :
      (resIndex?.byName?.[textureKey] || resIndex?.byName?.[textureBase] ||
       resIndex?.byName?.[textureKey.toLowerCase()] ||
       resIndex?.byName?.[textureBase.toLowerCase()]);
    const textureUrl = indexedTexture
      ? new URL(`public/res/${indexedTexture}`, document.baseURI).href
      : new URL(textureName, plistUrl).href;

    let baseTexture;
    let isFallback = false;
    try {
      try {
        baseTexture = await loadDecodedBaseTexture(textureUrl);
        if (!baseTexture || baseTexture.destroyed || !baseTexture.valid) {
          throw new Error('Invalid decoded baseTexture');
        }
      } catch {
        await new Promise((r) => setTimeout(r, 300));
        baseTexture = await loadDecodedBaseTexture(textureUrl);
        if (!baseTexture || baseTexture.destroyed || !baseTexture.valid) {
          throw new Error('Invalid decoded baseTexture after retry');
        }
      }
      baseTexture._isPlistBaseTexture = true;
      baseTexture._lastUsedMs = performance.now();
    } catch (err) {
      console.warn(`[LoadPlist] Không thể tải texture: ${textureUrl}, sử dụng fallback WHITE.`, err);
      baseTexture = PIXI.Texture.WHITE.baseTexture;
      isFallback = true;
    }

    const cache = window.cc.SpriteFrameCache.getInstance();
    for (const [name, info] of Object.entries(data.frames || {})) {
      const rect = numbers(info.frame || info.textureRect);
      if (rect.length < 4) continue;

      const rotated = Boolean(info.rotated || info.textureRotated);
      const source = numbers(info.sourceSize || info.spriteSourceSize);
      const offset = numbers(info.offset || info.spriteOffset);
      const width = rect[2];
      const height = rect[3];
      const sourceWidth = source[0] || width;
      const sourceHeight = source[1] || height;
      const cleanName = String(name).trim().replace(/\\/g, '/')
        .replace(/^#/, '').replace(/^\/+/, '').replace(/^public\/res\//i, '')
        .replace(/^res\//i, '');
      const baseName = cleanName.split('/').pop();
      for (const key of [name, cleanName, baseName]) {
        if (key) {
          window.__plistFrameSizes[key] = [sourceWidth, sourceHeight];
          window.__plistFrameSizes[key.toLowerCase()] = [sourceWidth, sourceHeight];
        }
      }
      const xOffset = offset[0] || 0;
      const yOffset = offset[1] || 0;

      const frameW = rotated ? height : width;
      const frameH = rotated ? width : height;

      if (
        isFallback === true ||
        rect[0] + frameW > baseTexture.width ||
        rect[1] + frameH > baseTexture.height
      ) {
        cache._frames[name] = PIXI.Texture.EMPTY;
        if (PIXI.utils?.TextureCache) PIXI.utils.TextureCache[name] = PIXI.Texture.EMPTY;
        continue;
      }

      const frame = new PIXI.Rectangle(rect[0], rect[1], frameW, frameH);
      const orig = new PIXI.Rectangle(0, 0, sourceWidth, sourceHeight);
      const trim = new PIXI.Rectangle(
        (sourceWidth - width) / 2 + xOffset,
        (sourceHeight - height) / 2 - yOffset,
        width,
        height
      );

      const texture = new PIXI.Texture(baseTexture, frame, orig, trim, rotated ? 2 : 0);

      cache._frames[name] = texture;
      if (PIXI.utils?.TextureCache) PIXI.utils.TextureCache[name] = texture;
    }
    retryMissingPlistTextures();
  } catch (err) {
    console.warn(`[LoadPlist] Bỏ qua file plist lỗi ${relativePath}:`, err);
  }
}

const pendingMissingTextureDisplays = new Set();
let plistRebuildPending = false;

function retryMissingPlistTextures() {
  if (pendingMissingTextureDisplays.size === 0) return;
  let anyResolved = false;
  for (const d of [...pendingMissingTextureDisplays]) {
    if (!d || d.destroyed || !d.parent || !d._missingRawTexture) {
      pendingMissingTextureDisplays.delete(d);
      continue;
    }
    const tex = resolveCocosTexture(d._missingRawTexture);
    if (tex && tex !== PIXI.Texture.EMPTY) {
      d._needsPlistRebuild = true;
      for (let anc = d.parent; anc; anc = anc.parent) {
        anc._childNeedsPlistRebuild = true;
      }
      pendingMissingTextureDisplays.delete(d);
      anyResolved = true;
    }
  }
  if (anyResolved) {
    plistRebuildPending = true;
  }
}

function getOrCreateTextureFromUrl(assetUrl) {
  const nowMs = performance.now();
  const texCache = PIXI.utils?.TextureCache || {};
  const existingTex = texCache[assetUrl];
  if (existingTex) {
    if (!existingTex.destroyed && existingTex.baseTexture && !existingTex.baseTexture.destroyed) {
      existingTex.baseTexture._lastUsedMs = nowMs;
      return existingTex;
    }
    delete texCache[assetUrl];
  }
  const btCache = PIXI.utils?.BaseTextureCache || {};
  const absUrl = typeof document !== 'undefined' ? new URL(assetUrl, document.baseURI).href : assetUrl;
  let cachedBt = btCache[assetUrl] || btCache[absUrl];
  if (cachedBt && cachedBt.destroyed) {
    if (btCache[assetUrl] === cachedBt) delete btCache[assetUrl];
    if (btCache[absUrl] === cachedBt) delete btCache[absUrl];
    cachedBt = null;
  }
  if (cachedBt) {
    cachedBt._lastUsedMs = nowMs;
    const tex = new PIXI.Texture(cachedBt);
    texCache[assetUrl] = tex;
    return tex;
  }
  try {
    // Wait for HTMLImageElement.decode() before setting BaseTexture.valid = true:
    // Calling PIXI.Texture.from() with img.decoding = 'async' lets onload fire before iOS WebKit
    // commits decoded pixels, causing gl.texImage2D to upload solid-black (0,0,0,255) textures.
    if (typeof PIXI.ImageResource === 'function') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.decoding = 'async';
      const resource = new PIXI.ImageResource(img, { autoLoad: false });
      resource.url = absUrl;
      const bt = new PIXI.BaseTexture(resource, {
        alphaMode: PIXI.ALPHA_MODES?.PREMULTIPLY_ON_UPLOAD,
      });
      bt._lastUsedMs = nowMs;
      if (typeof PIXI.BaseTexture?.addToCache === 'function') {
        PIXI.BaseTexture.addToCache(bt, assetUrl);
        if (absUrl !== assetUrl) PIXI.BaseTexture.addToCache(bt, absUrl);
      } else {
        btCache[assetUrl] = bt;
        if (absUrl !== assetUrl) btCache[absUrl] = bt;
      }
      const tex = new PIXI.Texture(bt);
      if (typeof PIXI.Texture?.addToCache === 'function') {
        PIXI.Texture.addToCache(tex, assetUrl);
      } else {
        texCache[assetUrl] = tex;
      }

      let finalized = false;
      const startDecodeAndCommit = () => {
        if (finalized || bt.destroyed || resource.destroyed) return;
        const commit = () => {
          if (finalized || bt.destroyed || resource.destroyed) return;
          finalized = true;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            resource.update();
          } else {
            bt.onError(new Error(`Zero-dimension image: ${assetUrl}`));
          }
        };
        if (typeof img.decode === 'function') {
          img.decode().then(commit, () => {
            if (img.complete && img.naturalWidth > 0) commit();
            else if (!finalized && !bt.destroyed) {
              finalized = true;
              bt.onError(new Error(`Failed to decode image: ${assetUrl}`));
            }
          });
        } else {
          commit();
        }
      };

      img.onerror = (err) => {
        img.onload = null;
        img.onerror = null;
        if (!bt.destroyed) bt.onError(err || new Error(`Could not load image ${assetUrl}`));
      };
      img.onload = () => {
        img.onload = null;
        startDecodeAndCommit();
      };
      img.src = absUrl;
      if (img.complete && img.naturalWidth > 0) {
        img.onload = null;
        startDecodeAndCommit();
      }
      return tex;
    }

    return PIXI.Texture.from(assetUrl);
  } catch {
    return null;
  }
}

function resolveCocosTexture(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;

  const trimmed = rawName.trim();
  if (!trimmed) return null;

  const noHash = trimmed.replace(/^#/, '');
  const clean = noHash.replace(/^\/+/, '').replace(/^public\/res\//i, '').replace(/^res\//i, '');
  const base = clean.split('/').pop();

  // Bước 1: Kiểm tra SpriteFrameCache._frames (các frame từ atlas .plist)
  const frames = window.cc?.SpriteFrameCache?.getInstance?.()?._frames || {};
  const frameCandidates = [trimmed, noHash, clean, base, `#${clean}`, `#${base}`];
  for (const key of frameCandidates) {
    const frame = key ? frames[key] : null;
    if (frame && !frame.destroyed && frame.baseTexture && !frame.baseTexture.destroyed) {
      return frame;
    }
  }

  // Bước 2: Tra đường dẫn thật qua resIndex
  let resolvedPath = null;
  if (clean.includes('/') && resIndex?.sizes?.[clean]) {
    resolvedPath = clean;
  } else if (resIndex?.byName?.[clean]) {
    resolvedPath = resIndex.byName[clean];
  } else if (resIndex?.byName?.[base]) {
    resolvedPath = resIndex.byName[base];
  } else if (resIndex?.byName?.[clean.toLowerCase()]) {
    resolvedPath = resIndex.byName[clean.toLowerCase()];
  } else if (resIndex?.byName?.[base.toLowerCase()]) {
    resolvedPath = resIndex.byName[base.toLowerCase()];
  }

  // Bước 3: Chỉ sau khi đã ghép assetUrl mới kiểm tra texCache/BaseTextureCache và PIXI.Texture.from
  if (resolvedPath) {
    const bust = (resolvedPath === 'ui/xshd_115.png' || resolvedPath === 'ui/xshd_118.png')
      ? '?v=20261129d'
      : (/(?:^|\/)zj_(?:29\d{2}|90\d{2})\.png$/i.test(resolvedPath) ? '?v=20261205r270' : '');
    return getOrCreateTextureFromUrl(`public/res/${resolvedPath}${bust}`);
  }

  const hasIndexData =
    resIndex &&
    ((resIndex.byName && Object.keys(resIndex.byName).length > 0) ||
      (resIndex.sizes && Object.keys(resIndex.sizes).length > 0));

  if (hasIndexData) {
    return null;
  }

  return getOrCreateTextureFromUrl(`public/res/${clean}`);
}

function parseNodeColor(color, fallback = 0xffffff) {
  if (typeof color === 'number' && Number.isFinite(color)) return color;
  if (color && typeof color === 'object') {
    const r = Math.max(0, Math.min(255, Math.round(Number(color.r ?? 255))));
    const g = Math.max(0, Math.min(255, Math.round(Number(color.g ?? 255))));
    const b = Math.max(0, Math.min(255, Math.round(Number(color.b ?? 255))));
    return (r << 16) | (g << 8) | b;
  }
  return fallback;
}

function trackPendingBtListener(bt, eventName, fn, display) {
  if (!bt || typeof bt.once !== 'function' || !fn || !display) return;
  bt.once(eventName, fn);
  if (!display._pendingBtListeners) display._pendingBtListeners = [];
  display._pendingBtListeners.push([bt, eventName, fn]);
}

function destroySpriteAlphaMask(display) {
  if (!display || !display._spriteAlphaMaskData) return;
  const md = display._spriteAlphaMaskData;
  if (display.mask === md) display.mask = null;
  try { md.filter?.destroy?.(); } catch { /* ignore */ }
  try { md.destroy?.(); } catch { /* ignore */ }
  display._spriteAlphaMaskData = null;
}

function destroyOldDisplayTree(node) {
  if (!node) return;
  pendingMissingTextureDisplays.delete(node);
  cleanupRtMask(node);
  destroySpriteAlphaMask(node);
  if (Array.isArray(node._pendingBtListeners)) {
    for (const [bt, ev, fn] of node._pendingBtListeners) {
      try { bt?.off?.(ev, fn); } catch { /* ignore */ }
    }
    node._pendingBtListeners = null;
  }
  if (node._particleState) {
    const ps = node._particleState;
    activeParticleSystems.delete(ps);
    if (Array.isArray(ps.pool)) ps.pool.length = 0;
    if (Array.isArray(ps.active)) ps.active.length = 0;
    ps.texture = null;
    ps.layer = null;
    node._particleState = null;
  }
  if (node._cocosNodeId && displayById.get(node._cocosNodeId) === node) {
    displayById.delete(node._cocosNodeId);
  }
  if (node.parent) {
    if (node.parent.mask === node) node.parent.mask = null;
    node.parent.removeChild(node);
  }
  // The Spine renderer owns this cache entry and its mesh children.
  if (node._isSpineContainer) return;
  if (node.mask) node.mask = null;
  if (Array.isArray(node.children)) {
    while (node.children.length > 0) {
      destroyOldDisplayTree(node.children[node.children.length - 1]);
    }
  }
  const isTextOrGraphic =
    (PIXI.Text && node instanceof PIXI.Text) ||
    (PIXI.Graphics && node instanceof PIXI.Graphics);
  const auxGraphics = [
    node._drawGraphics,
    node._progressMask,
    node._opacityFill,
    node._rootBackdrop,
    node._invertedCutout,
  ];
  node._sceneNode = null;
  node._omittedStub = null;
  node._cocosChildren = null;
  node._ownVisuals = null;
  node._nativeTextLabel = null;
  node._simpleSprite = null;
  node._nineSlicePlane = null;
  node._cocosStencil = null;
  node._progressSprite = null;
  node._progressMask = null;
  node._progressNode = null;
  node._drawGraphics = null;
  node._sceneSpine = null;
  node._alphaMaskSprite = null;
  node._tintTarget = null;
  node._opacityFill = null;
  node._invertedCutout = null;
  node._buildParent = null;
  node._charMapHolder = null;
  node.hitArea = null;
  if (PIXI.Text && node instanceof PIXI.Text && releasePooledText(node)) {
    return;
  }
  try {
    node.destroy({
      children: false,
      texture: isTextOrGraphic,
      baseTexture: isTextOrGraphic,
    });
  } catch {
    // Bỏ qua nếu đối tượng đã được giải phóng
  }
  for (let i = 0; i < auxGraphics.length; i++) {
    const gfx = auxGraphics[i];
    if (gfx && gfx !== node && !gfx.destroyed) {
      try {
        if (gfx.parent) gfx.parent.removeChild(gfx);
        gfx.destroy({ children: false, texture: true, baseTexture: true });
      } catch {
        // ignore detached graphics already freed
      }
    }
  }
}

function getOrCreateEditBoxOverlayContainer() {
  const container = document.getElementById('game-container');
  if (!container) return null;
  let overlay = document.getElementById('editbox-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'editbox-overlay';
    overlay.style.position = 'absolute';
    overlay.style.inset = '0';
    overlay.style.pointerEvents = 'none';
    overlay.style.zIndex = '10';
    container.appendChild(overlay);
  }
  return overlay;
}

function resolveAlign(hAlign) {
  return hAlign === 1 ? 'center' : hAlign === 2 ? 'right' : 'left';
}

function resolveTextLayout(node) {
  const width = Number(node.dimW);
  if (width > 0) {
    return {
      wordWrap: true,
      wordWrapWidth: Math.max(1, Math.floor(width)),
      breakWords: true,
      align: resolveAlign(node.hAlign),
    };
  }
  return node.hAlign === undefined ? {} : { align: resolveAlign(node.hAlign) };
}

function textStyleColor(color) {
  const rgb = parseNodeColor(color, 0);
  const alpha = Math.max(0, Math.min(1, Number(color?.a ?? 255) / 255));
  return alpha === 1 ? rgb :
    `rgba(${(rgb >> 16) & 255},${(rgb >> 8) & 255},${rgb & 255},${alpha})`;
}

function gameTextStyle(node, title) {
  const native = /(?:^|[/\\])UTMCAFETA(?:\.ttf)?$/i.test(node.fontName || '');
  const family = native || !node.fontName || /\.(?:ttf|otf|fnt)$/i.test(node.fontName)
    ? "'UTMCAFETA', Arial, sans-serif"
    : [node.fontName, 'UTMCAFETA', 'Arial', 'sans-serif'];
  const thickness = Number(node.outlineSize);
  const style = {
    fontFamily: family,
    fontSize: Number(node.fontSize) || 20,
    fill: parseNodeColor((title ? node.titleColor : null) ?? node.color, 0xffffff),
    stroke: textStyleColor(node.outlineColor),
    strokeThickness: thickness > 0 ? thickness || 1 : 0,
    ...resolveTextLayout(node),
  };
  if (node.shadowColor) {
    const dx = Number(node.shadowOffset?.x ?? 2);
    const dy = Number(node.shadowOffset?.y ?? -2);
    Object.assign(style, {
      dropShadow: true,
      dropShadowColor: parseNodeColor(node.shadowColor, 0),
      dropShadowAlpha: Math.max(0, Math.min(1, Number(node.shadowColor.a ?? 255) / 255)),
      dropShadowBlur: Number(node.shadowBlur) || 0,
      dropShadowAngle: Math.atan2(-dy, dx),
      dropShadowDistance: Math.hypot(dx, dy),
    });
  }
  return style;
}

function textureName(path) {
  return String(path || '').split(/[/\\#]/).pop().toLowerCase();
}

const disassembleCaptions = new Map(
  ['Chuyển Hóa', 'Đặt Ngay', 'Sắp xếp'].map((text) => [text.replace(/\s+/gu, ''), text])
);

function fitSingleLine(text, style, available) {
  style.wordWrap = false;
  style.breakWords = false;
  const measured = new PIXI.TextStyle(style);
  while (measured.fontSize > 10 && PIXI.TextMetrics.measureText(text, measured).width > available) {
    measured.fontSize -= 0.5;
  }
  style.fontSize = measured.fontSize;
}

function fittedButtonCaption(text, button, scene) {
  if (!button || !scene) return null;
  const texture = textureName(button.texture);
  const compact = text.replace(/\s+/gu, '');
  if (scene === 'BattleDropLayer' && (texture === 'c_186.png' || texture === 'c_189.png')) {
    const challenge = compact.match(/^KhiêuChiến(.+)$/u);
    if (challenge) return { text: `Khiêu Chiến ${challenge[1]}`, width: Number(button.w) - 18 };
  }
  if (scene === 'DisassembleNewScene' && texture === 'c_7.png') {
    const caption = disassembleCaptions.get(compact);
    if (caption) return { text: caption, width: Number(button.w) - 18 };
  }
  return null;
}

function applyRound27ChildLayout(display, node, parentMeta) {
  const texture = textureName(node.texture);
  // Locked rim-2 stages add a gray copy of the base in the button's title
  // extension. That opaque copy otherwise paints over the portrait and rim.
  if (node.gray && texture === 'guanqia_30.png' &&
      textureName(parentMeta?.parent?.node.texture) === texture) {
    display.visible = false;
  }

  const banner = parentMeta?.node;
  const x = Number(node.x);
  if (Math.abs(Number(node.y) - 25) <= 4 &&
      ((node.className === 'ImageLabel' && Math.abs(x - 120) <= 4) ||
       ((node.baseClass === 'ccui.Button' || node.className === 'ccui.Button') &&
        x >= 146 && textureName(node.texture) === 'null.png')) &&
      textureName(banner?.texture) === 'sy_42.png') {
    for (let ancestor = parentMeta.parent; ancestor; ancestor = ancestor.parent) {
      if (ancestor.node.className === 'HomeScene') {
        display.x += 18;
        break;
      }
    }
  }

  const card = parentMeta?.node;
  if ((texture !== 'sy_57.png' && texture !== 'sy_58.png') || card?.className !== 'CardNode') return;
  for (let ancestor = parentMeta.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.node.className !== 'BattleDropLayer') continue;
    const width = Math.abs(Number(node.w) * (Number(node.scaleX) || 1));
    const height = Math.abs(Number(node.h) * (Number(node.scaleY) || 1));
    const ax = Number(node.anchorX ?? 0.5);
    const ay = Number(node.anchorY ?? 0.5);
    const parentAX = parentMeta.ignoreAnchor ? 0 : parentMeta.ax;
    const parentAY = parentMeta.ignoreAnchor ? 0 : parentMeta.ay;
    display.position.set(
      4 + width * ax - parentMeta.w * parentAX,
      -parentMeta.h * (1 - parentAY) + 4 + height * (1 - ay)
    );
    break;
  }
}

const registrationTexture = /(?:^|[/\\#])c_7\.png$/i;
const captionButtonClass = /button/i;

function isRegistrationButton(node) {
  return Boolean(node && registrationTexture.test(node.texture || '') &&
    Number(node.w) === 140 && Number(node.h) === 60);
}

const cjkRenderCharRe = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const renderCnExactMap = new Map([
  ['我的', 'Của Tôi'],
  ['已经登录', 'Đã đăng nhập'],
  ['已到最高', 'Đã đạt tối đa'],
  ['生命', 'HP'],
  ['攻擊', 'Công'],
  ['攻击', 'Công'],
  ['防禦', 'Thủ'],
  ['防御', 'Thủ'],
  ['公会副本', 'Phó Bản Bang'],
  ['点击任意位置关闭...', 'Nhấn bất kỳ để đóng...'],
  ['请点击输入...', 'Nhấn để nhập...'],
  ['发奖中...', 'Đang phát thưởng...'],
  ['刷新冷却中...', 'Đang hồi làm mới...'],
  ['奖励发放中...', 'Đang phát thưởng...'],
]);

const utmNonAsciiRe = /[^\x00-\x7F]/;
const utmFullwidthReplaceMap = {
  '\uFF0C': ', ', '\uFF1B': '; ', '\uFF1A': ': ', '\u3002': '.', '\u3001': ', ',
  '\uFF01': '!', '\uFF1F': '?', '\uFF08': '(', '\uFF09': ')', '\uFF5E': '~',
  '\uFF0B': '+', '\uFF0D': '-', '\uFF1D': '=', '\uFF05': '%', '\uFF0F': '/',
  '\uFF06': '&', '\uFF03': '#', '\uFF04': '$', '\uFF0E': '.', '\uFF3B': '[',
  '\uFF3D': ']', '\u300A': '"', '\u300B': '"', '\u00AB': '"', '\u00BB': '"',
  '\u3010': '[', '\u3011': ']', '\u300C': '"', '\u300D': '"', '\u2022': '*',
  '\u25CF': '*', '\u2013': '-', '\u2014': '-', '\u00D7': 'x', '\u00B7': '.',
  '\u30FB': '.', '\u00A0': ' ', '\u3000': ' ', '\u200B': '', '\uFEFF': '',
  '\u2160': 'I', '\u2161': 'II', '\u2162': 'III', '\u2163': 'IV', '\u2164': 'V',
  '\u2165': 'VI', '\u2166': 'VII', '\u2167': 'VIII', '\u2168': 'IX', '\u2169': 'X',
  '\u2170': 'i', '\u2171': 'ii', '\u2172': 'iii', '\u2173': 'iv', '\u2174': 'v',
  '\u014D': 'o', '\u014C': 'O', '\u016B': 'u', '\u016A': 'U', '\u0101': 'a',
  '\u0100': 'A', '\u0113': 'e', '\u0112': 'E', '\u012B': 'i', '\u012A': 'I',
  '\uFF10': '0', '\uFF11': '1', '\uFF12': '2', '\uFF13': '3', '\uFF14': '4',
  '\uFF15': '5', '\uFF16': '6', '\uFF17': '7', '\uFF18': '8', '\uFF19': '9',
};
const utmFullwidthRe = /[\uFF01-\uFF5E\u3000-\u3011\u30FB\u00AB\u00BB\u00A0\u00B7\u00D7\u200B\u2013\u2014\u2022\u25CF\u2160-\u2174\u0100\u0101\u0112\u0113\u012A\u012B\u014C\u014D\u016A\u016B\uFEFF]/g;

function sanitizeRenderText(raw) {
  let s = String(raw);
  if (!utmNonAsciiRe.test(s)) return s;
  if (cjkRenderCharRe.test(s)) {
    if (renderCnExactMap.has(s)) return renderCnExactMap.get(s);
    s = s
      .replace(/限时\s*Boss\s*(\d+)/gi, 'Boss Hạn Giờ $1')
      .replace(/百战域\s*boss\s*(\d+)/gi, 'Boss Bách Chiến $1')
      .replace(/万妖之王\*?([ABC])?/g, (_, tier) => tier ? `Vạn Yêu Chi Vương ${tier}` : 'Vạn Yêu Chi Vương')
      .replace(/角色等级达到(\d+)级解锁/g, 'Nhân vật đạt Lv.$1 mở khóa')
      .replace(/请完成(\d+)星单次挑战/g, 'Hãy hoàn thành khiêu chiến đơn $1 sao')
      .replace(/耐力上限\+(\d+|%d)/g, 'Hoạt Lực Tối Đa +$1')
      .replace(/战力[：:]\s*/g, 'Lực chiến: ')
      .replace(/耐力[：:]\s*/g, 'Hoạt lực: ')
      .replace(/寻宝消耗[：:]\s*/g, 'Tiêu hao tầm bảo: ')
      .replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    if (!s) return 'Vật Phẩm';
  }
  if (utmFullwidthRe.test(s)) {
    utmFullwidthRe.lastIndex = 0;
    s = s.replace(utmFullwidthRe, (ch) => utmFullwidthReplaceMap[ch] ?? '');
  }
  return s;
}

function updateGameText(label, node, rawText, title, parent) {
  let text = sanitizeRenderText(rawText);
  const checkRegistration = text === 'Đăng\nKý';
  let registration = checkRegistration && title && isRegistrationButton(node);
  let fitScene;
  let fitButton = title ? node : null;
  for (let ancestor = parent; ancestor; ancestor = ancestor.parent || ancestor._buildParent) {
    const graph = ancestor._sceneNode;
    if (!graph) continue;
    if (checkRegistration && !registration) registration = isRegistrationButton(graph);
    if (!fitScene) {
      if (!fitButton && captionButtonClass.test(graph.baseClass || '')) fitButton = graph;
      if (graph.className === 'BattleDropLayer' || graph.className === 'DisassembleNewScene') {
        fitScene = graph.className;
      }
    }
    if (fitScene && (!checkRegistration || registration)) break;
  }
  if (!fitScene) fitButton = null;

  const sig = label._textSig;
  if (sig &&
      Object.is(sig.rawText, rawText) &&
      Object.is(sig.title, title) &&
      Object.is(sig.fontName, node.fontName) &&
      Object.is(sig.fontSize, node.fontSize) &&
      Object.is(sig.dimW, node.dimW) &&
      Object.is(sig.hAlign, node.hAlign) &&
      Object.is(sig.outlineSize, node.outlineSize) &&
      Object.is(sig.shadowX, node.shadowOffset?.x) &&
      Object.is(sig.shadowY, node.shadowOffset?.y) &&
      Object.is(sig.shadowBlur, node.shadowBlur) &&
      Object.is(sig.fitScene, fitScene) &&
      Object.is(sig.fitTexture, fitButton?.texture) &&
      Object.is(sig.fitWidth, fitButton?.w) &&
      Object.is(sig.registration, registration) &&
      Object.is(sig.color, typeof node.color === 'object' ? null : node.color) &&
      Object.is(sig.color_r, node.color?.r) &&
      Object.is(sig.color_g, node.color?.g) &&
      Object.is(sig.color_b, node.color?.b) &&
      Object.is(sig.color_a, node.color?.a) &&
      Object.is(sig.titleColor, typeof node.titleColor === 'object' ? null : node.titleColor) &&
      Object.is(sig.titleColor_r, node.titleColor?.r) &&
      Object.is(sig.titleColor_g, node.titleColor?.g) &&
      Object.is(sig.titleColor_b, node.titleColor?.b) &&
      Object.is(sig.titleColor_a, node.titleColor?.a) &&
      Object.is(sig.outlineColor, typeof node.outlineColor === 'object' ? null : node.outlineColor) &&
      Object.is(sig.outlineColor_r, node.outlineColor?.r) &&
      Object.is(sig.outlineColor_g, node.outlineColor?.g) &&
      Object.is(sig.outlineColor_b, node.outlineColor?.b) &&
      Object.is(sig.outlineColor_a, node.outlineColor?.a) &&
      Object.is(sig.shadowColor, typeof node.shadowColor === 'object' ? null : node.shadowColor) &&
      Object.is(sig.shadowColor_r, node.shadowColor?.r) &&
      Object.is(sig.shadowColor_g, node.shadowColor?.g) &&
      Object.is(sig.shadowColor_b, node.shadowColor?.b) &&
      Object.is(sig.shadowColor_a, node.shadowColor?.a)) return;
  const nextSig = {
    rawText: rawText,
    title: title,
    fontName: node.fontName,
    fontSize: node.fontSize,
    dimW: node.dimW,
    hAlign: node.hAlign,
    outlineSize: node.outlineSize,
    shadowX: node.shadowOffset?.x,
    shadowY: node.shadowOffset?.y,
    shadowBlur: node.shadowBlur,
    fitScene: fitScene,
    fitTexture: fitButton?.texture,
    fitWidth: fitButton?.w,
    registration: registration,
    color: typeof node.color === 'object' ? null : node.color,
    color_r: node.color?.r,
    color_g: node.color?.g,
    color_b: node.color?.b,
    color_a: node.color?.a,
    titleColor: typeof node.titleColor === 'object' ? null : node.titleColor,
    titleColor_r: node.titleColor?.r,
    titleColor_g: node.titleColor?.g,
    titleColor_b: node.titleColor?.b,
    titleColor_a: node.titleColor?.a,
    outlineColor: typeof node.outlineColor === 'object' ? null : node.outlineColor,
    outlineColor_r: node.outlineColor?.r,
    outlineColor_g: node.outlineColor?.g,
    outlineColor_b: node.outlineColor?.b,
    outlineColor_a: node.outlineColor?.a,
    shadowColor: typeof node.shadowColor === 'object' ? null : node.shadowColor,
    shadowColor_r: node.shadowColor?.r,
    shadowColor_g: node.shadowColor?.g,
    shadowColor_b: node.shadowColor?.b,
    shadowColor_a: node.shadowColor?.a,
  };
  const style = gameTextStyle(node, title);
  const locked = Number(node.dimW) === 90 && text.endsWith('\nMở') &&
    text.split('\n').length === 2;
  if (registration || locked) {
    if (registration) {
      text = 'Đăng Ký';
      style.fontSize = 23;
    } else {
      style.fontSize = Math.min(18, style.fontSize);
    }
    const line = text.split('\n')[0];
    const available = registration ? 124 : 90;
    style.wordWrap = false;
    const measured = new PIXI.TextStyle(style);
    while (measured.fontSize > 10 && PIXI.TextMetrics.measureText(line, measured).width > available) {
      measured.fontSize -= 0.5;
    }
    style.fontSize = measured.fontSize;
  }
  const fitted = fittedButtonCaption(text, fitButton, fitScene);
  if (fitted && fitted.width > 0) {
    text = fitted.text;
    fitSingleLine(text, style, fitted.width);
  }
  const key = JSON.stringify(style);
  if (label._round25Style !== key) {
    label.style = getSharedPixiTextStyle(key, style);
    label._round25Style = key;
  }
  if (label.text !== text) label.text = text;
  label._textSig = nextSig;
}

const sharedTextStyleCache = new Map();
function getSharedPixiTextStyle(key, style) {
  let cached = sharedTextStyleCache.get(key);
  if (!cached) {
    if (sharedTextStyleCache.size >= 256) {
      const oldest = sharedTextStyleCache.keys().next().value;
      if (oldest !== undefined) sharedTextStyleCache.delete(oldest);
    }
    cached = new PIXI.TextStyle(style);
    sharedTextStyleCache.set(key, cached);
  }
  return cached;
}

const textObjectPool = [];
const MAX_TEXT_POOL_SIZE = IS_IOS_WEBKIT ? 28 : 96;
const textPoolByKey = new Map(); // Map<styleKey + "\0" + text, PIXI.Text[]> for zero-redraw reuse
const MAX_TEXT_KEY_POOL = IS_IOS_WEBKIT ? 48 : 160;
let textKeyPoolCount = 0;

function trimTextPools(targetPool = MAX_TEXT_POOL_SIZE, targetKeyPool = MAX_TEXT_KEY_POOL) {
  while (textObjectPool.length > targetPool) {
    const lbl = textObjectPool.shift();
    if (lbl && !lbl.destroyed) {
      try { lbl.destroy({ texture: true, baseTexture: true }); } catch { /* ignore */ }
    }
  }
  while (textKeyPoolCount > targetKeyPool && textPoolByKey.size > 0) {
    const oldestKey = textPoolByKey.keys().next().value;
    if (oldestKey === undefined) break;
    const bucket = textPoolByKey.get(oldestKey);
    const evicted = bucket?.shift();
    if (evicted) {
      textKeyPoolCount = Math.max(0, textKeyPoolCount - 1);
      if (bucket.length === 0) textPoolByKey.delete(oldestKey);
      if (!evicted.destroyed) {
        try { evicted.destroy({ texture: true, baseTexture: true }); } catch { /* ignore */ }
      }
    } else {
      textPoolByKey.delete(oldestKey);
    }
  }
}

function resetPooledLabelProps(label) {
  label._round25AccountShift = 0;
  label._liveTextSize = false;
  label._isPureText = false;
  label._nativeTextLabel = null;
  label._sceneNode = null;
  label._cocosNodeId = null;
  label.visible = true;
  label.renderable = true;
  label.alpha = 1;
  label.tint = 0xffffff;
  label.angle = 0;
  label.filters = null;
  label.mask = null;
  label.eventMode = 'passive';
  label.interactive = false;
  label.hitArea = null;
  label.cursor = null;
  label.anchor.set(0, 0);
  label.pivot.set(0, 0);
  label.position.set(0, 0);
  label.scale.set(1, 1);
}

function isLivePooledText(label) {
  return Boolean(
    label && !label.destroyed && label.texture && !label.texture.destroyed &&
    label.texture.baseTexture && !label.texture.baseTexture.destroyed
  );
}

function acquirePooledText(text = '', style) {
  let label = textObjectPool.pop();
  while (label && !isLivePooledText(label)) {
    label = textObjectPool.pop();
  }
  if (!label) {
    return style ? new PIXI.Text(text, style) : new PIXI.Text(text);
  }
  label._textSig = null;
  label._round25Style = null;
  resetPooledLabelProps(label);
  if (style) label.style = style;
  const nextStr = String(text ?? '');
  if (label.text !== nextStr) label.text = nextStr;
  return label;
}

function popKeyedPooledText(cacheKey) {
  const bucket = textPoolByKey.get(cacheKey);
  if (!bucket || bucket.length === 0) return null;
  while (bucket.length > 0) {
    const label = bucket.pop();
    textKeyPoolCount = Math.max(0, textKeyPoolCount - 1);
    if (bucket.length === 0) textPoolByKey.delete(cacheKey);
    if (isLivePooledText(label)) {
      resetPooledLabelProps(label);
      return label;
    }
  }
  return null;
}

function releasePooledText(label) {
  if (!isLivePooledText(label)) return false;
  if (label.children && label.children.length > 0) return false;
  try { label.removeAllListeners?.(); } catch { /* ignore */ }
  label.filters = null;
  label.mask = null;
  label.hitArea = null;
  label.visible = false;
  label._round25AccountShift = 0;
  label._liveTextSize = false;
  label._isPureText = false;
  label._nativeTextLabel = null;
  label._sceneNode = null;
  label._cocosNodeId = null;

  // Keep already-rendered Canvas2D/GPU texture intact in key pool so switching heroes/tabs
  // reuses identical labels ("Công", "Thủ", "HP", button captions, stat lines) with 0 redraws.
  const styleKey = label._round25Style;
  const str = label.text;
  if (styleKey && typeof str === 'string' && str.length > 0 && str.length <= 96) {
    const cacheKey = `${styleKey}\0${str}`;
    if (textKeyPoolCount >= MAX_TEXT_KEY_POOL) {
      const oldestKey = textPoolByKey.keys().next().value;
      if (oldestKey !== undefined) {
        const oldBucket = textPoolByKey.get(oldestKey);
        const evicted = oldBucket?.shift();
        if (evicted) {
          textKeyPoolCount = Math.max(0, textKeyPoolCount - 1);
          if (oldBucket.length === 0) textPoolByKey.delete(oldestKey);
          evicted._textSig = null;
          evicted._round25Style = null;
          if (textObjectPool.length < MAX_TEXT_POOL_SIZE) {
            textObjectPool.push(evicted);
          } else {
            try { evicted.destroy({ texture: true, baseTexture: true }); } catch { /* ignore */ }
          }
        }
      }
    }
    let bucket = textPoolByKey.get(cacheKey);
    if (!bucket) {
      bucket = [];
      textPoolByKey.set(cacheKey, bucket);
    }
    if (bucket.length < 4) {
      bucket.push(label);
      textKeyPoolCount++;
      return true;
    }
  }

  if (textObjectPool.length >= MAX_TEXT_POOL_SIZE) return false;
  label._textSig = null;
  label._round25Style = null;
  textObjectPool.push(label);
  return true;
}

function createGameText(node, rawText, title, parent) {
  if (textKeyPoolCount > 0) {
    const sanitized = sanitizeRenderText(rawText);
    if (sanitized.length > 0 && sanitized.length <= 96 && sanitized !== 'Đăng\nKý' &&
        !(Number(node.dimW) === 90 && sanitized.endsWith('\nMở'))) {
      const style = gameTextStyle(node, title);
      const styleKey = JSON.stringify(style);
      const hit = popKeyedPooledText(`${styleKey}\0${sanitized}`);
      if (hit) {
        updateGameText(hit, node, rawText, title, parent);
        return hit;
      }
    }
  }
  const label = acquirePooledText('');
  updateGameText(label, node, rawText, title, parent);
  return label;
}

function syncLoginAccountClearance(sceneGraph, editBox, bounds) {
  if (Number(editBox.w) !== 350 || Number(editBox.h) !== 55) return;
  const visit = (node) => {
    if (node.text === 'Tài khoản:') {
      const label = displayById.get(node.nodeId);
      if (!label?.worldVisible || !label.parent) return;
      label.x -= label._round25AccountShift || 0;
      label._round25AccountShift = 0;
      const box = label.getBounds();
      if (Math.abs(box.y + box.height / 2 - bounds.y - bounds.height / 2) > bounds.height / 3) return;
      const overlap = box.x + box.width + 10 - bounds.x;
      if (overlap > 0) {
        const a = label.parent.toLocal(new PIXI.Point(bounds.x, bounds.y));
        const b = label.parent.toLocal(new PIXI.Point(bounds.x - overlap, bounds.y));
        label._round25AccountShift = b.x - a.x;
        label.x += label._round25AccountShift;
      }
      return;
    }
    for (const child of node.children || []) visit(child);
  };
  visit(sceneGraph);
}

const charMapGlyphCache = new Map();

function canTintSceneTexture(node) {
  const nodeType = `${node.className || ''} ${node.baseClass || ''} ${node.type || ''}`;
  const rawText = node.text ?? node.titleText;
  return !node.isEditBox &&
    !(/button|menuitem/i.test(nodeType) && rawText != null && String(rawText) !== '');
}

function renderCharMapLabel(display, node) {
  const holder = display._charMapHolder;
  if (!holder) return;
  const text = String(node.text ?? node.titleText ?? '');
  const cw = Number(node.charMapW) || 30;
  const ch = Number(node.charMapH) || 30;
  const start = Number(node.charMapStart ?? 48);
  const ax = Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
  const ay = Number(node.anchorY ?? node.anchorPoint?.y ?? 0.5);
  const ignoreAnchor = Boolean(node.ignoreAnchor || node.isIgnoreAnchorPointForPosition);
  const sheetTex = resolveCocosTexture(node.charMapFile);

  if (!sheetTex || sheetTex === PIXI.Texture.EMPTY) {
    holder.removeChildren();
    display._charMapRenderedKey = null;
    return;
  }
  if (!sheetTex.valid) {
    const bt = sheetTex.baseTexture;
    if (bt && display._charMapLoadBound !== bt) {
      display._charMapLoadBound = bt;
      bt.once('loaded', () => {
        if (display.destroyed || display._charMapLoadBound !== bt) return;
        display._charMapLoadBound = null;
        renderCharMapLabel(display, display._sceneNode || node);
      });
    }
    return;
  }

  const tint = parseNodeColor(node.color, 0xffffff);
  const bt = sheetTex.baseTexture;
  const baseW = bt.realWidth || bt.width || 0;
  const baseH = bt.realHeight || bt.height || 0;
  const renderedKey = `${node.charMapFile}|${text}|${cw}|${ch}|${start}|${ax}|${ay}|${tint}|${ignoreAnchor}|${bt.uid}|${baseW}|${baseH}`;
  if (display._charMapRenderedKey === renderedKey) return;

  const cols = Math.max(1, Math.floor(baseW / cw));
  const spaceW = Math.max(4, Math.round(cw * 0.45));
  const glyphs = [];
  let cursorX = 0;
  if (cw > 0 && ch > 0 && Number.isFinite(start)) {
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) === 32) {
        cursorX += spaceW;
        continue;
      }
      const idx = text.charCodeAt(i) - start;
      if (idx < 0) continue;
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      if ((col + 1) * cw > baseW || (row + 1) * ch > baseH) continue;
      const key = `${bt.uid}:${col}:${row}:${cw}:${ch}`;
      let glyph = charMapGlyphCache.get(key);
      if (glyph && (glyph.destroyed || glyph.baseTexture?.destroyed)) {
        charMapGlyphCache.delete(key);
        glyph = null;
      }
      if (!glyph) {
        if (charMapGlyphCache.size >= 256) {
          const oldest = charMapGlyphCache.keys().next().value;
          if (oldest !== undefined) charMapGlyphCache.delete(oldest);
        }
        glyph = new PIXI.Texture(bt, new PIXI.Rectangle(col * cw, row * ch, cw, ch));
        charMapGlyphCache.set(key, glyph);
      }
      glyphs.push({ tex: glyph, x: cursorX });
      cursorX += cw;
    }
  }

  const totalW = cursorX;
  const originX = ignoreAnchor ? 0 : -totalW * ax;
  const originY = ignoreAnchor ? -ch : -ch * (1 - ay);
  for (let i = 0; i < glyphs.length; i++) {
    let sprite = holder.children[i];
    if (!sprite || sprite.destroyed || !(sprite instanceof PIXI.Sprite)) {
      sprite = new PIXI.Sprite(glyphs[i].tex);
      sprite.anchor.set(0, 0);
      holder.addChild(sprite);
    } else {
      if (sprite.texture !== glyphs[i].tex) sprite.texture = glyphs[i].tex;
      sprite.visible = true;
    }
    sprite.position.set(originX + glyphs[i].x, originY);
    sprite.tint = tint;
  }
  for (let i = glyphs.length; i < holder.children.length; i++) {
    holder.children[i].visible = false;
    holder.children[i].texture = PIXI.Texture.EMPTY;
  }
  while (holder.children.length > Math.max(12, glyphs.length)) {
    const extra = holder.removeChildAt(holder.children.length - 1);
    try { extra?.destroy?.({ children: false, texture: false, baseTexture: false }); } catch { /* ignore */ }
  }
  display._charMapRenderedKey = renderedKey;
}

function resolveTextBoxAnchorAndOffset(node) {
  const ax = Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
  const width = Number(node.dimW);
  if (!(width > 0)) return { textAnchorX: ax, boxOffsetX: 0, boxOffsetY: 0 };
  const alignFrac = node.hAlign === 1 ? 0.5 : node.hAlign === 2 ? 1 : 0;
  const rawSx = node.scaleX !== undefined ? Number(node.scaleX) : Number(node.scale ?? 1);
  const sx = Number.isFinite(rawSx) ? rawSx : 1;
  const localDx = width * (alignFrac - ax) * sx;
  const rot = Number(node.rotation) || 0;
  if (rot === 0) return { textAnchorX: alignFrac, boxOffsetX: localDx, boxOffsetY: 0 };
  const rad = (rot * Math.PI) / 180;
  return {
    textAnchorX: alignFrac,
    boxOffsetX: localDx * Math.cos(rad),
    boxOffsetY: localDx * Math.sin(rad),
  };
}

const activeEditBoxInputs = new Map();

function collectEditBoxNodes(node, editBoxes = [], path = []) {
  if (!node || typeof node !== 'object' || node.visible === false ||
      node.subtreeOmitted === true) return editBoxes;
  const nextPath = path.concat([node]);
  if (node.isEditBox === true && node.nodeId) {
    editBoxes.push({ node, path: nextPath });
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectEditBoxNodes(child, editBoxes, nextPath);
    }
  }
  return editBoxes;
}

function filterTopmostEditBoxes(entries) {
  if (entries.length <= 1) return entries.map((e) => e.node);
  // If multiple EditBox-bearing modals are open as sibling subtrees (e.g. RegisterLayer over AccoutLoginLayer),
  // hide underlying modal EditBoxes so they never render above the topmost modal.
  let top = entries[entries.length - 1];
  return entries
    .filter((entry) => {
      if (entry === top) return true;
      // Find lowest common ancestor with topmost EditBox
      const minLen = Math.min(entry.path.length, top.path.length);
      let lcaIdx = 0;
      while (lcaIdx < minLen && entry.path[lcaIdx] === top.path[lcaIdx]) lcaIdx++;
      const parentA = entry.path[lcaIdx];
      const parentB = top.path[lcaIdx];
      // If both diverge directly at the EditBox nodes themselves (same modal), keep both!
      if (parentA === entry.node && parentB === top.node) return true;
      // If they diverge at sibling container layers where parentB has a higher child/z order (modal on top of modal),
      // hide the lower modal's EditBox!
      const lca = entry.path[lcaIdx - 1];
      if (lca && Array.isArray(lca.children) && parentA && parentB) {
        const idxA = lca.children.indexOf(parentA);
        const idxB = lca.children.indexOf(parentB);
        const zA = Number(parentA.zOrder || 0);
        const zB = Number(parentB.zOrder || 0);
        const bAboveA = zB > zA || (zB === zA && idxB > idxA);
        if (bAboveA && parentB !== top.node && Array.isArray(parentB.children) && parentB.children.length > 0) {
          return false;
        }
      }
      return true;
    })
    .map((e) => e.node);
}

function syncEditBoxOverlay(sceneGraph, vmHost) {
  const overlay = getOrCreateEditBoxOverlayContainer();
  if (!overlay) return;

  const rawEntries = collectEditBoxNodes(sceneGraph);
  const currentEditBoxes = filterTopmostEditBoxes(rawEntries);
  if (currentEditBoxes.length === 0 && activeEditBoxInputs.size === 0) return;
  if (currentEditBoxes.length > 0) calculateWorldPos(sceneGraph);
  const currentIds = new Set(currentEditBoxes.map((n) => n.nodeId));

  for (const [nodeId, input] of activeEditBoxInputs.entries()) {
    if (!currentIds.has(nodeId)) {
      input.remove();
      activeEditBoxInputs.delete(nodeId);
    }
  }

  for (const node of currentEditBoxes) {
    const nodeId = node.nodeId;
    if (node.visible === false) {
      if (activeEditBoxInputs.has(nodeId)) {
        activeEditBoxInputs.get(nodeId).style.display = 'none';
      }
      continue;
    }

    let input = activeEditBoxInputs.get(nodeId);
    if (!input) {
      input = document.createElement('input');
      input.style.position = 'absolute';
      input.style.pointerEvents = 'auto';
      input.style.background = 'transparent';
      input.style.border = 'none';
      input.style.outline = 'none';
      input.style.boxSizing = 'border-box';
      input.style.padding = '0 8px';
      input.style.fontFamily = "'UTMCAFETA', Arial, sans-serif";

      const syncInputToVm = (phase) => {
        let nextVal = String(input.value || '');
        if (input._isNumericMode) {
          const digits = nextVal.replace(/[^0-9]/g, '');
          if (digits !== nextVal) {
            input.value = digits;
            nextVal = digits;
          }
        }
        if (vmHost && typeof vmHost.setEditBoxText === 'function') {
          vmHost.setEditBoxText(nodeId, nextVal, phase);
        }
      };

      input.addEventListener('input', () => syncInputToVm('input'));
      input.addEventListener('change', () => syncInputToVm('input'));
      input.addEventListener('compositionend', () => syncInputToVm('input'));
      input.addEventListener('focus', () => {
        if (input._isNumericMode) {
          try { input.select(); } catch (_) {}
        }
        if (vmHost && typeof vmHost.setEditBoxText === 'function') {
          vmHost.setEditBoxText(nodeId, String(input.value || ''), 'began');
        }
      });
      input.addEventListener('keydown', (e) => {
        if (input._isNumericMode && e.key === 'Enter') {
          e.preventDefault();
          input.blur();
        }
      });
      input.addEventListener('blur', () => syncInputToVm('commit'));
      overlay.appendChild(input);
      activeEditBoxInputs.set(nodeId, input);
    }

    const isNumericMode = node.inputMode === 2 || node.inputMode === 3 || node.inputMode === 5;
    input._isNumericMode = isNumericMode;
    input.style.display = 'block';
    input.type = node.inputFlag === 0 ? 'password' : 'text';
    input.inputMode = isNumericMode ? 'numeric' : 'text';
    if (isNumericMode) {
      input.setAttribute('pattern', '[0-9]*');
      input.autocomplete = 'off';
    } else {
      input.removeAttribute('pattern');
    }
    if (node.maxLength > 0) {
      input.maxLength = node.maxLength;
    } else {
      input.removeAttribute('maxlength');
    }
    input.placeholder = node.placeholder || '';

    const fontColor = node.fontColor;
    const hasFontColor = fontColor && typeof fontColor === 'object';
    const inputColor = hasFontColor
      ? `rgb(${fontColor.r},${fontColor.g},${fontColor.b})`
      : '#1e293b';
    input.style.color = inputColor;
    const isDark = !hasFontColor
      || 0.2126 * fontColor.r + 0.7152 * fontColor.g + 0.0722 * fontColor.b < 128;
    input.classList.toggle('editbox-dark', isDark);
    const isCentered = node.hAlign === 1 || isNumericMode;
    input.style.textAlign = isCentered ? 'center' : (node.hAlign === 2 ? 'right' : 'left');
    input.style.fontWeight = isCentered ? '700' : '';
    input.style.textShadow = !isDark && isCentered ? '0 1px 2px rgba(0, 0, 0, 0.85)' : '';

    const w = Number(node.w || node.width || 350);
    const h = Number(node.h || node.height || 55);
    const ax = Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
    const ay = Number(node.anchorY ?? node.anchorPoint?.y ?? 0.5);

    const worldX = Number(node._worldX ?? node.x ?? 0);
    const worldY = Number(node._worldY ?? node.y ?? 0);

    const editDisplay = displayById.get(nodeId);
    const candidate = editDisplay?.worldVisible ? editDisplay.getBounds() : null;
    const bounds = candidate && candidate.width > 0 && candidate.height > 0 ? candidate : null;
    const leftPx = bounds?.x ?? worldX - ax * w;
    const topPx = bounds?.y ?? (HEIGHT - worldY) - (1 - ay) * h;
    if (bounds && input.type !== 'password') syncLoginAccountClearance(sceneGraph, node, bounds);

    const boxW = bounds?.width ?? w;
    const boxH = bounds?.height ?? h;
    const overlayScale = overlay.clientHeight > 0 ? overlay.clientHeight / HEIGHT : 1;
    const renderedBoxH = boxH * overlayScale;
    const padX = isCentered ? Math.max(2, Math.round(3 * overlayScale)) : Math.max(3, Math.round(8 * overlayScale));

    input.style.left = `${(leftPx / WIDTH) * 100}%`;
    input.style.top = `${(topPx / HEIGHT) * 100}%`;
    input.style.width = `${(boxW / WIDTH) * 100}%`;
    input.style.height = `${(boxH / HEIGHT) * 100}%`;
    input.style.padding = `0 ${padX}px`;
    input.style.fontSize = `${Math.max(8, Math.round(renderedBoxH * (isCentered ? 0.52 : 0.45)))}px`;

    const luaText = String(node.text || '');
    if (document.activeElement !== input) {
      if (input._lastSyncedLuaText === undefined || luaText !== input._lastSyncedLuaText) {
        input.value = luaText;
        input._lastSyncedLuaText = luaText;
      }
    } else {
      input._lastSyncedLuaText = luaText;
    }
  }
}

function calculateWorldPos(node, parentWorld = { x: 0, y: 0, w: WIDTH, h: HEIGHT, ax: 0, ay: 0, ignoreAnchor: true }) {
  const rawX = Number(node.x) || 0;
  const rawY = Number(node.y) || 0;
  const nodeW = Number(node.w ?? node.width ?? 0);
  const nodeH = Number(node.h ?? node.height ?? 0);
  const ax = Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
  const ay = Number(node.anchorY ?? node.anchorPoint?.y ?? 0.5);
  const ignoreAnchor = Boolean(node.ignoreAnchor || node.isIgnoreAnchorPointForPosition);

  let worldX = rawX;
  let worldY = rawY;

  if (parentWorld) {
    if (!parentWorld.ignoreAnchor && parentWorld.w > 0 && parentWorld.h > 0) {
      worldX = parentWorld.x + (rawX - parentWorld.ax * parentWorld.w);
      worldY = parentWorld.y + (rawY - parentWorld.ay * parentWorld.h);
    } else {
      worldX = parentWorld.x + rawX;
      worldY = parentWorld.y + rawY;
    }
  }

  node._worldX = worldX;
  node._worldY = worldY;

  const currentWorld = {
    x: worldX,
    y: worldY,
    w: nodeW,
    h: nodeH,
    ax,
    ay,
    ignoreAnchor,
  };

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      calculateWorldPos(child, currentWorld);
    }
  }
}

// Objects are indexed only for the currently installed display tree.
const displayById = new Map();

const scrollPresses = new Map();
const wheelRelease = new Map();
const passThroughMap = new Map();
const activePointers = new Map();

function isDisplayEffectivelyVisible(display, stage) {
  for (let ancestor = display; ancestor; ancestor = ancestor.parent) {
    if (ancestor.destroyed || ancestor.visible === false || ancestor.alpha <= 0 ||
        ancestor._isOmittedSubtree || ancestor._sceneNode?.visible === false ||
        ancestor._sceneNode?.subtreeOmitted === true) return false;
    if (ancestor === stage) return true;
  }
  return false;
}

function findInteractiveDisplayUnder(stage, globalPos, excludeDisplay) {
  if (!stage) return [];
  const results = [];
  function isDescendantOf(d, ancestorTarget) {
    for (let cur = d; cur; cur = cur.parent) {
      if (cur === ancestorTarget) return true;
    }
    return false;
  }
  function walk(d) {
    if (!d || d.destroyed || !d.visible || d.renderable === false || d === excludeDisplay) return;
    if (isDescendantOf(d, excludeDisplay)) return;
    if (!isDisplayEffectivelyVisible(d, stage)) return;

    const children = d.children || [];
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (child === d._cocosStencil) continue;
      walk(child);
    }

    if (d.eventMode === 'static' && d._sceneNode && d._sceneNode.nodeId) {
      const local = d.toLocal(globalPos);
      let hit = false;
      if (d.hitArea && typeof d.hitArea.contains === 'function') {
        hit = d.hitArea.contains(local.x, local.y);
      } else {
        const n = d._sceneNode;
        const w = Number(n.w ?? n.width ?? d.width ?? 0);
        const h = Number(n.h ?? n.height ?? d.height ?? 0);
        const ax = Number(n.anchorX ?? n.anchorPoint?.x ?? 0.5);
        const ay = Number(n.anchorY ?? n.anchorPoint?.y ?? 0.5);
        const ignoreAnchor = Boolean(n.ignoreAnchor || n.isIgnoreAnchorPointForPosition);
        const minX = ignoreAnchor ? 0 : -w * ax;
        const minY = ignoreAnchor ? -h : -h * (1 - ay);
        hit = local.x >= minX && local.x <= minX + w && local.y >= minY && local.y <= minY + h;
      }
      if (hit) {
        results.push(d);
      }
    }
  }
  const stageChildren = stage.children || [];
  for (let i = stageChildren.length - 1; i >= 0; i--) {
    walk(stageChildren[i]);
  }
  return results;
}

function updateInvertedCutout(display, stencilNode) {
  if (!stencilNode) return;
  const stencilDisp = display._cocosStencil;
  const hw = Math.abs(Number(stencilNode.w ?? stencilNode.width ?? 0) * Number(stencilNode.scaleX ?? 1));
  const hh = Math.abs(Number(stencilNode.h ?? stencilNode.height ?? 0) * Number(stencilNode.scaleY ?? 1));
  const sax = Number(stencilNode.anchorX ?? stencilNode.anchorPoint?.x ?? 0.5);
  const say = Number(stencilNode.anchorY ?? stencilNode.anchorPoint?.y ?? 0.5);
  const signore = Boolean(stencilNode.ignoreAnchor || stencilNode.isIgnoreAnchorPointForPosition);
  const hx = (stencilDisp?.x ?? 0) - (signore ? 0 : hw * sax);
  const hy = (stencilDisp?.y ?? 0) - (signore ? hh : hh * (1 - say));

  let dimAlpha = 0.58;
  if (Array.isArray(display.children)) {
    for (const child of display.children) {
      const sn = child._sceneNode;
      if (sn && /(?:^|\.)LayerColor$/i.test(sn.baseClass || sn.className || '')) {
        const colorA = sn.color?.a !== undefined ? Number(sn.color.a) : 255;
        const opA = sn.opacity !== undefined ? Number(sn.opacity) : 255;
        dimAlpha = ((colorA / 255) * (opA / 255));
        child.renderable = false;
      }
    }
  }

  const boxKey = `${hx},${hy},${hw},${hh},${dimAlpha}`;
  if (display._invertedCutout && display._cutoutBoxKey === boxKey && !display._invertedCutout.destroyed) {
    if (display._cocosStencil) display._cocosStencil.renderable = false;
    return;
  }

  if (!display._invertedCutout || display._invertedCutout.destroyed) {
    display._invertedCutout = new PIXI.Graphics();
    const stencilIndex = display._cocosStencil ? display.getChildIndex(display._cocosStencil) : -1;
    if (stencilIndex >= 0) {
      display.addChildAt(display._invertedCutout, stencilIndex + 1);
    } else {
      display.addChild(display._invertedCutout);
    }
  }

  const cutout = display._invertedCutout;
  cutout.clear();
  cutout.beginFill(0x000000, dimAlpha);
  cutout.drawRect(-200, -200, 1536, 1040);
  cutout.beginHole();
  cutout.drawRoundedRect(hx, hy, hw, hh, 10);
  cutout.endHole();
  cutout.endFill();
  display._cutoutBoxKey = boxKey;
  if (display._cocosStencil) display._cocosStencil.renderable = false;
}

function clearWheelReleaseFor(id) {
  const timer = wheelRelease.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    wheelRelease.delete(id);
  }
}

function cancelScrollPress(vm, press, point) {
  if (press.finished) return;
  if (press.owner != null) clearWheelReleaseFor(press.owner);
  press.owner = null;
  press.suppressed = true;
  press.finished = true;
  if (press.pointerId != null) {
    const ap = activePointers.get(press.pointerId);
    if (ap && !ap.canceledByScroll) {
      ap.canceledByScroll = true;
      if (typeof vm.dispatchPointer === 'function') {
        vm.dispatchPointer(press.pointerId, 'canceled', point.x, HEIGHT - point.y);
      }
    }
  }
  for (const id of press.recipients) {
    vm.dispatchTouch(id, 'canceled', point.x, HEIGHT - point.y);
  }
  press.recipients.clear();
}

function cancelHiddenScrollPresses(vm, stage) {
  for (const id of wheelRelease.keys()) {
    if (!isDisplayEffectivelyVisible(displayById.get(id), stage)) clearWheelReleaseFor(id);
  }
  for (const press of scrollPresses.values()) {
    if (press.finished) continue;
    if (press.owner != null && !isDisplayEffectivelyVisible(displayById.get(press.owner), stage)) {
      cancelScrollPress(vm, press, press.last);
      continue;
    }
    for (const id of press.recipients) {
      if (!isDisplayEffectivelyVisible(displayById.get(id), stage)) {
        cancelScrollPress(vm, press, press.last);
        break;
      }
    }
  }
}

function viewportRectangle(node, w, h) {
  const ignore = Boolean(node.ignoreAnchor || node.isIgnoreAnchorPointForPosition);
  const ax = ignore ? 0 : Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
  const ay = ignore ? 0 : Number(node.anchorY ?? node.anchorPoint?.y ?? 0.5);
  const rect = node.clipRect;
  const explicit = Number(rect?.width) > 0 && Number(rect?.height) > 0;
  const width = explicit ? Number(rect.width) : w;
  const height = explicit ? Number(rect.height) : h;
  const x = explicit ? Number(rect.x) || 0 : 0;
  const y = explicit ? Number(rect.y) || 0 : 0;
  // Keep the exact viewport edges, including the Arena list's content-size clip.
  return new PIXI.Rectangle(x - w * ax, h * ay - y - height, width, height);
}

function syncLiveRectClip(display, node, w, h) {
  const rect = viewportRectangle(node, w, h);
  if (!sameGraphRecord(display._round25Clip, rect, rectFields)) {
    display._round25Clip = rect;
    display._liveRectClip.clear()
      .beginFill(0xffffff)
      .drawRect(rect.x, rect.y, rect.width, rect.height)
      .endFill();
  }
  if (rect.width <= 0 || rect.height <= 0) display.visible = false;
}

function localViewport(display) {
  const node = display._sceneNode;
  return display._round25Clip ||
    viewportRectangle(node, Number(node.w) || 0, Number(node.h) || 0);
}

function scrollAxes(display) {
  const node = display._sceneNode;
  const content = displayById.get(node.scrollContainerId)?._sceneNode;
  if (!node.clipping || !content || (Number(node.h) || 0) <= 0 || (Number(node.w) || 0) <= 0) return 0;
  const mask = node.scrollAxisMask || 0;
  if (node.scrollKind === 'slider' || node.scrollKind === 'pageview') return node.scrollOverflow ? mask : 0;
  return ((content.h > node.h ? 1 : 0) | (content.w > node.w ? 2 : 0)) & mask;
}

function scrollPath(stage, point) {
  if (!isDisplayEffectivelyVisible(stage, stage) || !stage.renderable) return [];
  function walk(display, chain) {
    const node = display._sceneNode;
    if (!node || display.destroyed || !display.visible || !display.renderable ||
        display.alpha <= 0 || display._isOmittedSubtree || node.visible === false ||
        node.subtreeOmitted === true) {
      return null;
    }
    const local = display.toLocal(point);
    const viewport = localViewport(display);
    const inside = viewport.contains(local.x, local.y);
    if (node.clipping && !inside) return null;
    if (display._cocosStencil && !display._sceneNode?.inverted) {
      const stencil = display._cocosStencil;
      const p = stencil.toLocal(point);
      if (!localViewport(stencil).contains(p.x, p.y)) return null;
    }
    const candidates = inside && scrollAxes(display) ? [display, ...chain] : chain;
    const children = display.children;
    for (let i = children.length - 1; i >= 0; i--) {
      if (children[i] === display._cocosStencil || !children[i]._sceneNode) continue;
      const hit = walk(children[i], candidates);
      if (hit) return hit;
    }
    const modal = /modalcolorlayer|layercolor|layergradient/i.test(
      `${node.className || ''} ${node.baseClass || ''}`);
    const interactive = display.eventMode === 'static' &&
      (node.hasButtonCallback || node.swallowsTouches) &&
      (inside || display.hitArea?.contains(local.x, local.y));
    if (interactive || (modal && (inside || !viewport.width || !viewport.height)) ||
        (inside && node.scrollKind)) return candidates;
    return null;
  }
  for (let i = (stage?.children.length || 0) - 1; i >= 0; i--) {
    const hit = walk(stage.children[i], []);
    if (hit) return hit;
  }
  return [];
}

function scrollOwner(path, point, endpoint, forcedAxis = 0) {
  for (const display of path) {
    const axes = scrollAxes(display);
    if (!axes) continue;
    const a = display.toLocal(point);
    const b = display.toLocal(endpoint);
    const axis = forcedAxis || (Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? 2 : 1);
    if (axes & axis) return display;
  }
  return null;
}

function syncScrollPosition(result) {
  const display = result && displayById.get(result.id);
  const parent = display?.parent?._sceneNode;
  if (!parent || display.destroyed) return;
  const anchored = !parent.ignoreAnchor && parent.w > 0 && parent.h > 0;
  const ax = anchored ? Number(parent.anchorX ?? 0.5) * parent.w : 0;
  const ay = anchored ? Number(parent.anchorY ?? 0.5) * parent.h : 0;
  display.position.set(result.x - ax, ay - result.y);
}

function installScrollInput(canvas, director, getVm) {
  const resolveVm = () => (typeof getVm === 'function' ? getVm() : getVm);
  canvas.style.touchAction = 'none';
  // Prevent iOS Safari / Web Clip native touch gesture recognizers from firing
  // spurious pointercancel on quick taps or near-edge buttons (e.g. Gem equip).
  const preventCanvasTouch = (event) => {
    if (event.target === canvas && event.cancelable) event.preventDefault();
  };
  canvas.addEventListener('touchstart', preventCanvasTouch, { passive: false });
  canvas.addEventListener('touchmove', preventCanvasTouch, { passive: false });
  const stage = () => director._app?.stage;
  const root = () => stage()?.children.find(child => child._sceneNode)?._cocosNodeId;
  const pointAt = (x, y) => {
    const rect = canvas.getBoundingClientRect();
    return new PIXI.Point((x - rect.left) * WIDTH / (rect.width || 1),
      (y - rect.top) * HEIGHT / (rect.height || 1));
  };

  function move(display, a, b, wheel, remap = false, pages = false) {
    const vm = resolveVm();
    if (!vm) return;
    const first = display.toLocal(a);
    const last = display.toLocal(b);
    let dx = last.x - first.x;
    let dy = last.y - first.y;
    if (remap) [dx, dy] = [Math.hypot(dx, dy) * Math.sign(b.y - a.y), 0];
    if (pages) {
      const viewport = localViewport(display);
      dx = Math.sign(dx) * viewport.width;
      dy = Math.sign(dy) * viewport.height;
    }
    syncScrollPosition(vm.scrollBy(display._cocosNodeId, wheel ? -dx : dx, wheel ? dy : -dy));
  }

  const lastPageWheelAt = new Map();
  canvas.addEventListener('wheel', (event) => {
    const vm = resolveVm();
    if (!vm) return;
    if (!event.deltaX && !event.deltaY) return;
    const point = pointAt(event.clientX, event.clientY);
    const path = scrollPath(stage(), point);
    const unit = event.deltaMode === 1 ? 16 : 1;
    const end = pointAt(event.clientX + event.deltaX * unit, event.clientY + event.deltaY * unit);
    let owner = scrollOwner(path, point, end);
    let remap = false;
    if (!owner && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      owner = scrollOwner(path, point, end, 2);
      remap = Boolean(owner);
    }
    if (!owner) return;
    event.preventDefault();
    if (owner._sceneNode.scrollKind === 'pageview') {
      const id = owner._cocosNodeId;
      const now = Date.now();
      if (now - (lastPageWheelAt.get(id) || 0) >= 160) {
        lastPageWheelAt.set(id, now);
        const axisDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        const step = axisDelta > 0 ? 1 : -1;
        vm.pageviewStep(id, step);
      }
      return;
    }
    move(owner, point, end, true, remap, event.deltaMode === 2);
    if (owner._sceneNode.scrollKind === 'slider') {
      const id = owner._cocosNodeId;
      clearWheelReleaseFor(id);
      wheelRelease.set(id, setTimeout(() => {
        wheelRelease.delete(id);
        if (displayById.get(id) === owner && isDisplayEffectivelyVisible(owner, stage())) {
          syncScrollPosition(vm.sliderRelease(id));
        }
      }, 100));
    }
  }, { passive: false });

  window.addEventListener('pointerdown', (event) => {
    if (event.target !== canvas) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const vm = resolveVm();
    if (!vm) return;
    if (document.activeElement && document.activeElement !== canvas &&
        typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (event.cancelable) event.preventDefault();
    const point = pointAt(event.clientX, event.clientY);
    const path = scrollPath(stage(), point);
    scrollPresses.delete(event.pointerId);
    if (path.length) {
      scrollPresses.set(event.pointerId, {
        pointerId: event.pointerId,
        root: root(), path: path.map(display => display._cocosNodeId),
        x: event.clientX, y: event.clientY, startPoint: point, last: point,
        recipients: new Set(), owner: null, suppressed: false,
      });
    }
    activePointers.set(event.pointerId, {
      x: event.clientX, y: event.clientY, last: point, canceledByScroll: false,
    });
    if (event.pointerType !== 'touch' && canvas.setPointerCapture) {
      try { canvas.setPointerCapture(event.pointerId); } catch {}
    }
    if (typeof vm.dispatchPointer === 'function') {
      vm.dispatchPointer(event.pointerId, 'began', point.x, HEIGHT - point.y);
    }
  }, true);

  function cancelRecipients(press, point) {
    const vm = resolveVm();
    if (!vm) return;
    if (press.pointerId != null) {
      const ap = activePointers.get(press.pointerId);
      if (ap && !ap.canceledByScroll) {
        ap.canceledByScroll = true;
        if (typeof vm.dispatchPointer === 'function') {
          vm.dispatchPointer(press.pointerId, 'canceled', point.x, HEIGHT - point.y);
        }
      }
    }
    for (const id of press.recipients) vm.dispatchTouch(id, 'canceled', point.x, HEIGHT - point.y);
    press.recipients.clear();
  }

  function advance(event, press, capture) {
    const vm = resolveVm();
    if (!vm) return;
    const currentStage = stage();
    cancelHiddenScrollPresses(vm, currentStage);
    if (press.finished) return;
    const point = pointAt(event.clientX, event.clientY);
    if (press.root !== root()) {
      cancelScrollPress(vm, press, point);
      return;
    }
    const isTouch = event.pointerType === 'touch';
    const topScrollDisplay = press.path.length ? displayById.get(press.path[0]) : null;
    const isPageViewTop = topScrollDisplay?._sceneNode?.scrollKind === 'pageview';
    const dragThreshold = isTouch ? (isPageViewTop ? 28 : 22) : 6;
    if (!press.suppressed && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= dragThreshold) {
      const path = press.path.map(id => displayById.get(id))
        .filter(display => isDisplayEffectivelyVisible(display, currentStage));
      const owner = scrollOwner(path, press.startPoint || press.last, point);
      if (owner) {
        press.owner = owner._cocosNodeId;
        press.suppressed = true;
        cancelRecipients(press, point);
        if (capture && !isTouch && canvas.setPointerCapture) {
          try { canvas.setPointerCapture(event.pointerId); } catch {}
        }
      }
    }
    const owner = displayById.get(press.owner);
    if (owner && (press.last.x !== point.x || press.last.y !== point.y)) {
      move(owner, press.last, point, false);
    }
    press.last = point;
  }

  function finish(event, canceled) {
    const vm = resolveVm();
    if (!vm) return;
    const press = scrollPresses.get(event.pointerId);
    if (press) {
      cancelHiddenScrollPresses(vm, stage());
      if (!press.finished) {
        if (!canceled && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
          advance(event, press, false);
        } else if (canceled) {
          press.suppressed = true;
          cancelRecipients(press, press.last);
        }
        const owner = displayById.get(press.owner);
        if ((owner?._sceneNode?.scrollKind === 'slider' || owner?._sceneNode?.scrollKind === 'pageview') &&
            isDisplayEffectivelyVisible(owner, stage())) {
          clearWheelReleaseFor(press.owner);
          syncScrollPosition(vm.sliderRelease(press.owner));
        }
        press.finished = true;
      }
      setTimeout(() => {
        if (scrollPresses.get(event.pointerId) === press) scrollPresses.delete(event.pointerId);
      }, 0);
    }
    const ap = activePointers.get(event.pointerId);
    if (ap) {
      activePointers.delete(event.pointerId);
      if (!ap.canceledByScroll && typeof vm.dispatchPointer === 'function') {
        const point = (typeof event.clientX === 'number' && typeof event.clientY === 'number')
          ? pointAt(event.clientX, event.clientY)
          : ap.last;
        vm.dispatchPointer(event.pointerId, canceled ? 'canceled' : 'ended', point.x, HEIGHT - point.y);
      }
    }
  }

  window.addEventListener('pointermove', (event) => {
    const press = scrollPresses.get(event.pointerId);
    if (press && !press.finished) advance(event, press, true);
    const ap = activePointers.get(event.pointerId);
    if (ap && !ap.canceledByScroll) {
      const vm = resolveVm();
      if (vm && typeof vm.dispatchPointer === 'function') {
        const point = pointAt(event.clientX, event.clientY);
        ap.last = point;
        vm.dispatchPointer(event.pointerId, 'moved', point.x, HEIGHT - point.y);
      }
    }
  }, true);
  window.addEventListener('pointerup', (event) => finish(event, false), true);
  window.addEventListener('pointercancel', (event) => finish(event, true), true);
  canvas.addEventListener('lostpointercapture', (event) => finish(event, true), true);
  window.addEventListener('blur', () => {
    const vm = resolveVm();
    if (!vm) return;
    const ids = new Set([...scrollPresses.keys(), ...activePointers.keys()]);
    for (const pointerId of ids) finish({ pointerId }, true);
  });
}



function applyProgressMask(display, node, texture) {
  const sprite = display._progressSprite;
  const mask = display._progressMask;
  if (!sprite || !mask || sprite.destroyed || mask.destroyed) return;
  const w = Math.abs(sprite.width) || Number(node.w) || texture.width || 0;
  const h = Math.abs(sprite.height) || Number(node.h) || texture.height || 0;
  const ignore = Boolean(node.ignoreAnchor || node.isIgnoreAnchorPointForPosition);
  const ax = ignore ? 0 : Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
  const ay = ignore ? 0 : Number(node.anchorY ?? node.anchorPoint?.y ?? 0.5);
  const initialPercent = /progresstimer/i.test(`${node.className || ''} ${node.baseClass || ''}`) ? 0 : 100;
  const percent = Number(node.percent ?? initialPercent);
  const fraction = Math.max(0, Math.min(1, (Number.isFinite(percent) ? percent : initialPercent) / 100));
  const reverse = Boolean(node.reverseDirection);
  const left = -w * ax;
  const top = -h * (1 - ay);
  mask.clear();
  mask.beginFill(0xffffff);
  if (/loadingbar/i.test(`${node.className || ''} ${node.baseClass || ''}`)) {
    const fill = w * fraction;
    mask.drawRect(reverse ? left + w - fill : left, top, fill, h);
  } else {
    const unit = (value) => Math.max(0, Math.min(1, value));
    const interval = (mid, rate) => {
      const length = 1 - unit(rate) * (1 - fraction);
      const start = Math.min(1 - length, Math.max(0, unit(mid) - length / 2));
      return [start, start + length];
    };
    const [x0, x1] = interval(Number(node.midpointX ?? 0.5), Number(node.barChangeRateX ?? 1));
    const [y0, y1] = interval(Number(node.midpointY ?? 0.5), Number(node.barChangeRateY ?? 0));
    const x = left + x0 * w;
    const y = top + (1 - y1) * h;
    const fillW = (x1 - x0) * w;
    const fillH = (y1 - y0) * h;
    if (reverse) {
      mask.drawRect(left, top, x - left, h);
      mask.drawRect(x + fillW, top, left + w - x - fillW, h);
      mask.drawRect(x, top, fillW, y - top);
      mask.drawRect(x, y + fillH, fillW, top + h - y - fillH);
    } else {
      mask.drawRect(x, y, fillW, fillH);
    }
  }
  mask.endFill();
  sprite.visible = reverse ? fraction < 1 : fraction > 0;
}

function sizeSpriteVisual(sprite, node, width, height) {
  // Resizing the texture must not affect the Cocos node's child coordinates.
  const canSize = width > 0 && height > 0 && sprite.texture !== PIXI.Texture.WHITE;
  const hasRendererScale = node.rendererScaleX !== undefined || node.rendererScaleY !== undefined;
  if (!canSize && !hasRendererScale && !node.flipX && !node.flipY) return;
  const scaleX = node.rendererScaleX ?? 1;
  const scaleY = node.rendererScaleY ?? 1;
  if (canSize) {
    sprite.width = width * Math.abs(scaleX);
    sprite.height = height * Math.abs(scaleY);
  } else if (hasRendererScale) {
    sprite.scale.set(Math.abs(scaleX), Math.abs(scaleY));
  }
  const flipX = Boolean(node.flipX) !== (scaleX < 0);
  const flipY = Boolean(node.flipY) !== (scaleY < 0);
  sprite.scale.set(
    (flipX ? -1 : 1) * Math.abs(sprite.scale.x),
    (flipY ? -1 : 1) * Math.abs(sprite.scale.y)
  );
}

function buildPixiNode(node, depth = 0, parentMeta = null, vmHost = null) {
  if (!node || typeof node !== 'object') return null;

  if (node.subtreeOmitted === true) {
    const placeholder = new PIXI.Container();
    placeholder._cocosNodeId = node.nodeId;
    placeholder._sceneNode = node;
    placeholder._omittedStub = node;
    placeholder._omittedPlaceholder = true;
    placeholder._isOmittedSubtree = true;
    placeholder.visible = false;
    if (node.nodeId) displayById.set(node.nodeId, placeholder);
    return placeholder;
  }

  const className = String(node.className || '');
  const baseClass = String(node.baseClass || '');
  const nodeType = `${className} ${baseClass} ${node.type || ''}`.toLowerCase();

  const formationSidebar = /(?:^|[/\\#])c_26\.png$/i.test(node.texture || '') &&
    Number(node.w) === 68 && Number(node.h) === 69 &&
    Number(node.x) === 71.5 && Number(node.y) === 290.5;
  const nodeW = formationSidebar ? 133 : Number(node.w ?? node.width ?? 0);
  const nodeH = formationSidebar ? 571 : Number(node.h ?? node.height ?? 0);
  const ax = Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
  const ay = Number(node.anchorY ?? node.anchorPoint?.y ?? 0.5);
  const ignoreAnchor = Boolean(node.ignoreAnchor || node.isIgnoreAnchorPointForPosition);

  const currentMeta = {
    node,
    parent: parentMeta,
    w: nodeW,
    h: nodeH,
    ax,
    ay,
    ignoreAnchor,
  };

  let display;

  const rawTex = node.texture;
  const rawText = node.text ?? node.titleText;
  const rawSkel = node.skelPath;

  const isLayer = /layercolor|layergradient|modalcolorlayer/i.test(nodeType);
  const liveTexture = isLiveSpriteTexture(node, nodeType);

  if (isLayer) {
    const layerContainer = new PIXI.Container();
    const graphics = new PIXI.Graphics();
    const lw = nodeW > 0 ? nodeW : WIDTH;
    const lh = nodeH > 0 ? nodeH : HEIGHT;
    const color = parseNodeColor(node.color, 0x000000);
    const op = node.opacity !== undefined ? Number(node.opacity) : 255;
    const alpha = Math.max(0, Math.min(1, (op > 0 && op < 1) ? op : op / 255));
    const bgAlpha = node.color?.a !== undefined
      ? Math.max(0, Math.min(1, Number(node.color.a) / 255))
      : 1;
    layerContainer._opacityFill = graphics;
    graphics.alpha = alpha;

    graphics.beginFill(color, bgAlpha);
    if (ignoreAnchor) {
      graphics.drawRect(0, -lh, lw, lh);
    } else {
      graphics.drawRect(-lw * ax, -lh * (1 - ay), lw, lh);
    }
    graphics.endFill();
    layerContainer.addChild(graphics);
    display = layerContainer;
  } else if (rawTex && /(?:^|[\\/])null\.png$/i.test(String(rawTex))) {
    // The game uses null.png for invisible touch targets, including the
    // button next to FAP. Keep its children and hit area without a placeholder.
    display = new PIXI.Container();
  } else if (textureName(rawTex) === 'zh_2.png' && nodeW > 0 && nodeH > 0) {
    const text = 'CHUYỂN HÓA';
    const style = gameTextStyle({ fontSize: 32, outlineSize: 2 }, false);
    fitSingleLine(text, style, nodeW - 8);
    const title = acquirePooledText(text, getSharedPixiTextStyle(JSON.stringify(style), style));
    title.anchor.set(0.5);
    title.position.set(nodeW * (0.5 - (ignoreAnchor ? 0 : ax)),
      nodeH * ((ignoreAnchor ? 0 : ay) - 0.5));
    display = new PIXI.Container();
    display.addChild(title);
    display._nativeTextLabel = title;
  } else if (rawTex) {
    const texture = resolveCocosTexture(rawTex);
    if (texture && texture !== PIXI.Texture.EMPTY) {
      const isProgress = /loadingbar|progresstimer/i.test(nodeType);
      const isScale9 = (/scale9/i.test(nodeType) || Boolean(node.isEditBox) || Boolean(node.capInsets)) && nodeW > 0 && nodeH > 0;
      const canSlice = isScale9 && !isProgress && !texture.rotate;
      if (canSlice) {
        display = new PIXI.Container();
        const mountNineSlice = () => {
          if (display.destroyed || !texture.valid) return;
          const texW = texture.width || 0;
          const texH = texture.height || 0;
          if (texW < 4 || texH < 4) return;

          let left, top, right, bottom;
          const ci = node.capInsets;
          if (ci && Number(ci.width) > 0 && Number(ci.height) > 0) {
            left = Math.max(0, Math.round(Number(ci.x) || 0));
            top = Math.max(0, Math.round(Number(ci.y) || 0));
            right = Math.max(0, Math.round(texW - ((Number(ci.x) || 0) + Number(ci.width))));
            bottom = Math.max(0, Math.round(texH - ((Number(ci.y) || 0) + Number(ci.height))));
            const maxX = Math.max(0, Math.min(texW - 1, Math.floor(nodeW)));
            const maxY = Math.max(0, Math.min(texH - 1, Math.floor(nodeH)));
            if (left + right > maxX && left + right > 0) {
              const s = maxX / (left + right);
              left = Math.floor(left * s);
              right = Math.floor(right * s);
            }
            if (top + bottom > maxY && top + bottom > 0) {
              const s = maxY / (top + bottom);
              top = Math.floor(top * s);
              bottom = Math.floor(bottom * s);
            }
          } else {
            const inset = Math.min(12, Math.max(2, Math.floor(Math.min(texW, texH) / 3)));
            left = right = Math.min(inset, Math.floor(nodeW / 2));
            top = bottom = Math.min(inset, Math.floor(nodeH / 2));
          }

          if (display._nineSlicePlane && !display._nineSlicePlane.destroyed) {
            if (Array.isArray(display._ownVisuals)) {
              const oldIdx = display._ownVisuals.indexOf(display._nineSlicePlane);
              if (oldIdx >= 0) display._ownVisuals.splice(oldIdx, 1);
            }
            display.removeChild(display._nineSlicePlane);
            display._nineSlicePlane.destroy();
          }
          const plane = new PIXI.NineSlicePlane(texture, left, top, right, bottom);
          plane.x = ignoreAnchor ? 0 : -nodeW * ax;
          plane.y = ignoreAnchor ? -nodeH : -nodeH * (1 - ay);
          plane.width = nodeW;
          plane.height = nodeH;
          if (node.color != null && canTintSceneTexture(node)) {
            plane.tint = parseNodeColor(node.color, 0xffffff);
          }
          const backdropOffset =
            display._rootBackdrop && display._rootBackdrop.parent === display ? 1 : 0;
          const ownCount = Array.isArray(display._ownVisuals) ? display._ownVisuals.length : 0;
          const insertIdx = Number.isFinite(display._cocosChildStart)
            ? Math.max(backdropOffset, display._cocosChildStart - ownCount)
            : backdropOffset;
          display.addChildAt(plane, Math.min(insertIdx, display.children.length));
          if (Array.isArray(display._ownVisuals) && !display._ownVisuals.includes(plane)) {
            display._ownVisuals.unshift(plane);
            if (Number.isFinite(display._cocosChildStart)) {
              display._cocosChildStart++;
            }
          }
          display._nineSlicePlane = plane;
          display._tintTarget = plane;
          if (display._sceneNode) {
            applyNodeShaderFilter(display, display._sceneNode);
            applyNodeBlendMode(display, display._sceneNode);
          }
        };
        if (texture.valid) {
          mountNineSlice();
        } else {
          trackPendingBtListener(texture.baseTexture, 'loaded', mountNineSlice, display);
        }
      } else {
        const sprite = new PIXI.Sprite(texture);
        const rendererFlipX = Boolean(node.flipX) !== ((node.rendererScaleX ?? 1) < 0);
        const rendererFlipY = Boolean(node.flipY) !== ((node.rendererScaleY ?? 1) < 0);
        sprite.anchor.set(
          ignoreAnchor ? 0 : rendererFlipX ? 1 - ax : ax,
          ignoreAnchor ? 1 : rendererFlipY ? ay : 1 - ay
        );
        sprite.alpha = Math.max(0, Math.min(1, (node.rendererOpacity ?? 255) / 255));
        if (node.color != null && canTintSceneTexture(node)) {
          sprite.tint = parseNodeColor(node.color, 0xffffff);
        }
        const applyTextureRectCrop = () => {
          const tr = node.textureRect;
          if (!tr || !texture.valid || !texture.baseTexture || texture.baseTexture.destroyed) return true;
          const bt = texture.baseTexture;
          const baseX = texture.frame ? texture.frame.x : 0;
          const baseY = texture.frame ? texture.frame.y : 0;
          const maxW = texture.frame ? texture.frame.width : (bt.realWidth || bt.width || 0);
          const maxH = texture.frame ? texture.frame.height : (bt.realHeight || bt.height || 0);
          const rx = Math.max(0, Math.min(maxW, Math.round(Number(tr.x) || 0)));
          const ry = Math.max(0, Math.min(maxH, Math.round(Number(tr.y) || 0)));
          const rw = Math.max(0, Math.min(maxW - rx, Math.round(Number(tr.width) || 0)));
          const rh = Math.max(0, Math.min(maxH - ry, Math.round(Number(tr.height) || 0)));
          if (rw <= 0 || rh <= 0) {
            sprite.texture = PIXI.Texture.EMPTY;
            sprite.visible = false;
            return false;
          }
          const fx = baseX + rx;
          const fy = baseY + ry;
          const cacheKey = `${bt.uid}:${fx},${fy},${rw},${rh}`;
          const cache = (globalThis.__INU_TEX_RECT_CACHE__ ||= new Map());
          let cropped = cache.get(cacheKey);
          if (!cropped || cropped.destroyed || cropped.baseTexture !== bt || cropped.baseTexture?.destroyed) {
            if (cache.size >= 2048) {
              // Chỉ xoá mục cũ khỏi map, không huỷ texture đang có thể được sprite dùng
              const oldestKey = cache.keys().next().value;
              cache.delete(oldestKey);
            }
            cropped = new PIXI.Texture(bt, new PIXI.Rectangle(fx, fy, rw, rh));
            cache.set(cacheKey, cropped);
          }
          sprite.texture = cropped;
          sprite.visible = true;
          return true;
        };
        const applyDimensions = () => {
          if (sprite.destroyed) return;
          if (node.textureRect && !applyTextureRectCrop()) return;
          sizeSpriteVisual(sprite, node, nodeW, nodeH);
          if (isProgress && display && !display.destroyed) {
            applyProgressMask(display, display._progressNode || node, sprite.texture);
          }
        };

        const needsContainer = isProgress || node.flipX || node.flipY ||
          node.rendererScaleX !== undefined || node.rendererScaleY !== undefined ||
          node.rendererOpacity !== undefined || (nodeW > 0 && nodeH > 0) ||
          (!node.isEditBox && rawText !== undefined && rawText !== null && String(rawText) !== '');
        if (needsContainer) {
          const container = new PIXI.Container();
          container.addChild(sprite);
          if (isProgress) {
            const progressMask = new PIXI.Graphics();
            container.addChild(progressMask);
            sprite.mask = progressMask;
            container._progressSprite = sprite;
            container._progressMask = progressMask;
            container._progressNode = node;
          }
          if (!node.isEditBox && rawText !== undefined && rawText !== null && String(rawText) !== '') {
            const textObj = createGameText(node, rawText, true, parentMeta?.display);
            textObj.anchor.set(0.5, 0.5);
            container.addChild(textObj);
            container._nativeTextLabel = textObj;
          }
          display = container;
        } else {
          display = sprite;
        }
        display._tintTarget = sprite;
        if (!isProgress) {
          display._simpleSprite = sprite;
          display._rawTexture = String(rawTex);
          if (nodeW > 0 && nodeH > 0) {
            display._targetW = nodeW;
            display._targetH = nodeH;
          }
        }
        if (texture.valid) applyDimensions();
        else {
          if (isProgress) applyProgressMask(display, node, texture);
          if (texture.baseTexture) trackPendingBtListener(texture.baseTexture, 'loaded', applyDimensions, display);
        }
      }
    } else {
      const container = new PIXI.Container();
      const w = nodeW > 0 ? nodeW : 60;
      const h = nodeH > 0 ? nodeH : 60;
      const bg = new PIXI.Graphics();
      bg.beginFill(0x334455, 0.4);
      bg.lineStyle(1, 0x667788, 0.6);
      if (ignoreAnchor) {
        bg.drawRect(0, -h, w, h);
      } else {
        bg.drawRect(-w * ax, -h * (1 - ay), w, h);
      }
      bg.endFill();
      container.addChild(bg);

      if (!node.isEditBox && rawText !== undefined && rawText !== null && String(rawText) !== '') {
        const textObj = createGameText(node, rawText, true, parentMeta?.display);
        textObj.anchor.set(0.5, 0.5);
        container.addChild(textObj);
        container._nativeTextLabel = textObj;
      }
      display = container;
      if (liveTexture) {
        display._missingRawTexture = String(rawTex);
        pendingMissingTextureDisplays.add(display);
      }
    }
  } else if (node.bgImage && /layout|scrollview/i.test(nodeType)) {
    const container = new PIXI.Container();
    const texture = resolveCocosTexture(node.bgImage);
    if (texture && texture !== PIXI.Texture.EMPTY) {
      const sprite = new PIXI.Sprite(texture);
      sprite.anchor.set(ignoreAnchor ? 0 : ax, ignoreAnchor ? 1 : 1 - ay);
      const applyDimensions = () => {
        if (!sprite.destroyed && nodeW > 0 && nodeH > 0) {
          sprite.width = nodeW;
          sprite.height = nodeH;
        }
      };
      if (texture.valid) applyDimensions();
      else if (texture.baseTexture) trackPendingBtListener(texture.baseTexture, 'loaded', applyDimensions, container);
      container.addChild(sprite);
    }
    display = container;
  } else if (node.charMapFile && Number(node.charMapW) > 0 && Number(node.charMapH) > 0) {
    display = new PIXI.Container();
    const holder = new PIXI.Container();
    display.addChild(holder);
    display._isCharMapLabel = true;
    display._charMapHolder = holder;
    renderCharMapLabel(display, node);
  } else if (!node.isEditBox && rawText !== undefined && rawText !== null && String(rawText) !== '') {
    const textObj = createGameText(node, rawText, false, parentMeta?.display);
    display = textObj;
    display._isPureText = !rawTex && !rawSkel;
    display._nativeTextLabel = textObj;
    const textAnchorX = display._isPureText
      ? resolveTextBoxAnchorAndOffset(node).textAnchorX
      : ax;
    textObj.anchor.set(textAnchorX, 1 - ay);
  } else if (rawSkel) {
    display = new PIXI.Container();
    display._sceneSpine = getOrCreateSpineNode(node);
    display._sceneSpine.scale.set(node.flipX ? -1 : 1, node.flipY ? -1 : 1);
    display.addChild(display._sceneSpine);
  } else if (baseClass === 'cc.DrawNode' || Array.isArray(node.drawOps)) {
    display = new PIXI.Container();
    const gfx = new PIXI.Graphics();
    display.addChild(gfx);
    display._drawGraphics = gfx;
    renderDrawNodeGraphics(gfx, node);
  } else if (node.isParticle || /particlesystem|particlefire|particlesnow|particlerain|particlesmoke/i.test(nodeType)) {
    display = new PIXI.Container();
    syncParticleNode(display, node);
  } else if (/button|menuitem/i.test(nodeType)) {
    const container = new PIXI.Container();
    const w = nodeW > 0 ? nodeW : 120;
    const h = nodeH > 0 ? nodeH : 44;
    const bg = new PIXI.Graphics();
    bg.beginFill(0x2a3b55, 0.85);
    bg.lineStyle(1, 0x89b4fa, 0.9);
    if (ignoreAnchor) {
      bg.drawRoundedRect(0, -h, w, h, 6);
    } else {
      bg.drawRoundedRect(-w * ax, -h * (1 - ay), w, h, 6);
    }
    bg.endFill();
    container.addChild(bg);
    display = container;
  } else {
    display = new PIXI.Container();
  }

  currentMeta.display = display;
  display._cocosNodeId = node.nodeId;
  display._sceneNode = node;
  display._liveTextSize = liveTextSize(node);
  if (node.nodeId) displayById.set(node.nodeId, display);

  if (depth === 0) {
    const hasBgChild = display.children && display.children.some((c) => c instanceof PIXI.Sprite);
    if (!hasBgChild && !(display instanceof PIXI.Sprite)) {
      const bg = new PIXI.Graphics();
      bg.beginFill(0x0f172a);
      bg.drawRect(0, -HEIGHT, WIDTH, HEIGHT);
      bg.endFill();
      bg._isRootBackdrop = true;
      display._rootBackdrop = bg;
      display.addChildAt(bg, 0);
    }
  }

  const rawX = Number(node.x) || 0;
  const rawY = Number(node.y) || 0;

  if (depth === 0) {
    display.x = rawX;
    display.y = HEIGHT - rawY;
  } else {
    if (parentMeta && !parentMeta.ignoreAnchor) {
      const dx = rawX - parentMeta.ax * parentMeta.w;
      const dy = rawY - parentMeta.ay * parentMeta.h;
      display.x = dx;
      display.y = -dy;
    } else {
      display.x = rawX;
      display.y = -rawY;
    }
  }

  if (display._isPureText) {
    const tb = resolveTextBoxAnchorAndOffset(node);
    display.x += tb.boxOffsetX;
    display.y += tb.boxOffsetY;
  }

  const useIgnoreAnchorPivot = ignoreAnchor && !display._isPureText &&
    !(display instanceof PIXI.Sprite) && nodeW > 0 && nodeH > 0 &&
    (ax !== 0 || ay !== 0);
  const pivotX = useIgnoreAnchorPivot ? nodeW * ax : 0;
  const pivotY = useIgnoreAnchorPivot ? -nodeH * ay : 0;
  display.pivot.set(pivotX, pivotY);
  display.x += pivotX;
  display.y += pivotY;

  const scaleX = node.scaleX !== undefined ? Number(node.scaleX) : Number(node.scale ?? 1);
  const scaleY = node.scaleY !== undefined ? Number(node.scaleY) : Number(node.scale ?? 1);
  if (Number.isFinite(scaleX) && Number.isFinite(scaleY)) {
    display.scale.set(scaleX, scaleY);
  }

  // Progress fill is represented by the sprite mask created above.

  if (node.rotation !== undefined && Number.isFinite(Number(node.rotation))) {
    display.angle = Number(node.rotation);
  }

  if (node.opacity !== undefined && Number.isFinite(Number(node.opacity))) {
    const op = Number(node.opacity);
    const alpha = Math.max(0, Math.min(1, (op > 0 && op < 1) ? op : op / 255));
    if (display._opacityFill && !node.cascadeOpacity) {
      display.alpha = 1;
      display._opacityFill.alpha = alpha;
    } else {
      display.alpha = alpha;
      if (display._opacityFill) display._opacityFill.alpha = 1;
    }
  }

  if (node.visible === false) {
    display.visible = false;
  }

  applyNodeShaderFilter(display, node);
  applyNodeBlendMode(display, node);

  const isInteractive = node.interactive || /button|menuitem/i.test(nodeType);
  if (isInteractive) {
    display.eventMode = 'static';
    display.cursor = 'pointer';
    display.interactive = true;
    display.buttonMode = true;

    const textBoxWidth = display._isPureText ? Number(node.dimW) : 0;
    const hw = textBoxWidth > 0 ? textBoxWidth : nodeW > 0 ? nodeW : display.width || 60;
    const hh = nodeH > 0 ? nodeH : display.height || 60;
    if (display._isPureText) {
      const { textAnchorX } = resolveTextBoxAnchorAndOffset(node);
      display.hitArea = new PIXI.Rectangle(-hw * textAnchorX, -hh * (1 - ay), hw, hh);
    } else if (ignoreAnchor) {
      display.hitArea = new PIXI.Rectangle(0, -hh, hw, hh);
    } else {
      display.hitArea = new PIXI.Rectangle(-hw * ax, -hh * (1 - ay), hw, hh);
    }
  }

  applyRound27ChildLayout(display, node, parentMeta);
  display._buildParent = parentMeta?.display ?? null;
  display._ownVisuals = display.children.filter((v) => !v._isRootBackdrop);
  const backdropOffset =
    display._rootBackdrop && display._rootBackdrop.parent === display ? 1 : 0;
  display._cocosChildStart = display.children.length;
  display._cocosChildren = null;
  if (Array.isArray(node.children) && node.children.length > 0) {
    display._cocosChildren = new Map();
    const sorted = [...node.children].sort(compareSceneZ);
    let behindIdx = backdropOffset;
    for (const child of sorted) {
      const childDisplay = buildPixiNode(child, depth + 1, currentMeta, vmHost);
      if (childDisplay) {
        if (renderSceneZ(child) < 0) {
          display.addChildAt(childDisplay, behindIdx++);
        } else {
          display.addChild(childDisplay);
        }
        display._cocosChildren.set(child.nodeId, childDisplay);
      }
    }
    display._cocosChildStart = behindIdx + display._ownVisuals.length;
  }

  if (usesSceneStencil(node)) {
    const stencil = buildPixiNode(node.stencil, depth + 1, currentMeta, vmHost);
    if (stencil) {
      display._cocosStencil = stencil;
      display.addChild(stencil);
      if (node.inverted === true) {
        cleanupRtMask(display);
        display.mask = null;
        stencil.renderable = false;
        updateInvertedCutout(display, node.stencil);
      } else {
        applyNonInvertedStencilMask(display, stencil, node);
      }
    }
  }

  if (depth > 0 && node.clipping && !node.stencil && !node.clipRect &&
      (className === 'ccui.Layout' || baseClass === 'ccui.Layout') &&
      !isInteractive && display.constructor === PIXI.Container &&
      display._ownVisuals.length === 0) {
    const clipMask = new PIXI.Graphics();
    display._liveRectClip = clipMask;
    display.addChild(clipMask);
    display.mask = clipMask;
    syncLiveRectClip(display, node, nodeW, nodeH);
  } else if (node.clipping && !node.stencil) {
    const rect = viewportRectangle(node, nodeW, nodeH);
    if (rect.width > 0 && rect.height > 0) {
      display._round25Clip = rect;
      const clipMask = new PIXI.Graphics();
      clipMask.beginFill(0xffffff);
      clipMask.drawRect(rect.x, rect.y, rect.width, rect.height);
      clipMask.endFill();
      display.addChild(clipMask);
      display.mask = clipMask;
    }
  }

  display._buildParent = null;
  return display;
}

window.cc = window.cc || {};
window.cc.renderSceneGraph = function renderSceneGraph(sceneTree, stage, vmHost) {
  if (!stage || !sceneTree) return;

  displayById.clear();
  const previous = stage.removeChildren();
  for (const oldChild of previous) {
    destroyOldDisplayTree(oldChild);
  }

  const roots = Array.isArray(sceneTree) ? sceneTree : [sceneTree];
  for (const rootNode of roots) {
    const pixiRoot = buildPixiNode(rootNode, 0, null, vmHost);
    if (pixiRoot) {
      stage.addChild(pixiRoot);
    }
  }
};

function isLiveSpriteTexture(node, nodeType) {
  return typeof node.texture === 'string' && node.texture !== '' &&
    !node.isEditBox && !/(?:^|[\\/])null\.png$/i.test(node.texture) &&
    !/scale9|loadingbar|progresstimer|layercolor|layergradient|modalcolorlayer/i.test(nodeType);
}

// Round 23c: reconcile Cocos children independently of Pixi visuals.
const ownSceneFields = [
  'nodeId', 'className', 'baseClass', 'type', 'skelPath', 'atlasPath',
  'bgImage', 'anchorX', 'anchorY', 'ignoreAnchor',
  'isIgnoreAnchorPointForPosition', 'flipX', 'flipY', 'clipping',
  'dimW', 'dimH', 'hAlign', 'fontSize', 'interactive', 'isEditBox',
  'placeholder', 'inputFlag', 'alphaThreshold',
  'rendererScaleX', 'rendererScaleY', 'rendererOpacity',
  'rotationSkewY', 'inverted', 'swallowsTouches',
  'hasTouchListener', 'hasButtonCallback',
  'charMapFile', 'charMapW', 'charMapH', 'charMapStart', 'cascadeOpacity',
  'isParticle',
];

function sameGraphRecord(a, b, fields) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  for (const field of fields) {
    if (a[field] !== b[field]) return false;
  }
  return true;
}

const colorFields = ['r', 'g', 'b', 'a'];
const rectFields = ['x', 'y', 'width', 'height'];
const positionFields = ['x', 'y'];

function hasSceneText(node) {
  const text = node.text ?? node.titleText;
  return text != null && String(text) !== '';
}

function liveTextSize(node) {
  const type = `${node.className || ''} ${node.baseClass || ''} ${node.type || ''}`;
  return !node.texture && !node.bgImage && !node.skelPath &&
    !node.clipping && !node.isEditBox && hasSceneText(node) &&
    !/layer|scrollview|button|menuitem|editbox|loadingbar|progresstimer/i.test(type);
}

function sameDisplayStructure(display, node) {
  if (display._omittedPlaceholder || display._needsPlistRebuild) return false;
  if (display._simpleSprite?.texture?.baseTexture?.destroyed) return false;
  if (display._nineSlicePlane?.texture?.baseTexture?.destroyed) return false;
  const previous = display._sceneNode;
  if (!previous) return false;
  for (const field of ownSceneFields) {
    if (previous[field] !== node[field]) return false;
  }
  if ((!node.charMapFile && hasSceneText(previous) !== hasSceneText(node)) ||
      Boolean(previous.stencil) !== Boolean(node.stencil) ||
      Boolean(Array.isArray(previous.drawOps)) !== Boolean(Array.isArray(node.drawOps))) return false;
  if (!display._liveTextSize && !display._isCharMapLabel &&
      (previous.w !== node.w || previous.width !== node.width ||
       (!display._liveRectClip &&
        (previous.h !== node.h || previous.height !== node.height)))) return false;
  return (display._isCharMapLabel ||
    (display._tintTarget && canTintSceneTexture(node)) ||
    sameGraphRecord(previous.color, node.color, colorFields)) &&
    sameGraphRecord(previous.fontColor, node.fontColor, colorFields) &&
    sameGraphRecord(previous.titleColor, node.titleColor, colorFields) &&
    sameGraphRecord(previous.clipRect, node.clipRect, rectFields) &&
    sameGraphRecord(previous.capInsets, node.capInsets, rectFields) &&
    sameGraphRecord(previous.textureRect, node.textureRect, rectFields) &&
    sameGraphRecord(previous.anchorPoint, node.anchorPoint, positionFields);
}

const noSceneChildren = [];
const sceneZOrder = (node) => Number(node.zOrder ?? node.localZOrder ?? 0) || 0;
function renderSceneZ(node) {
  // The drop overlay must cover markers from sibling map nodes. In the
  // unlock strip, draw the two effects behind the caption.
  if (node.className === 'BattleDropLayer') return Number.MAX_SAFE_INTEGER;
  if (/(?:^|[/\\])effect_ui_dengjikaifang\.skel$/i.test(node.skelPath || '')) return -1;
  return sceneZOrder(node);
}
const compareSceneZ = (a, b) =>
  (renderSceneZ(a) - renderSceneZ(b)) ||
  ((Number(a.orderOfArrival) || 0) - (Number(b.orderOfArrival) || 0));
const usesSceneStencil = (node) => Boolean(node.stencil) &&
  /clippingnode/i.test(`${node.className || ''} ${node.baseClass || ''} ${node.type || ''}`);
const isStencilReady = (stencilDisplay) =>
  !(stencilDisplay?._sceneSpine && !stencilDisplay._sceneSpine._spineData);

// Nhãn phiên bản: trước 0h 1/1/2027 (giờ VN, GMT+7) vẫn theo số rN, từ mốc đó là v2.0.K.
const APP_LABEL_V2_FROM_MS = Date.UTC(2026, 11, 31, 17, 0, 0);
function appVersionLabel(rev) {
  if (Date.now() >= APP_LABEL_V2_FROM_MS) {
    return `v2.0.${Math.max(0, Number(rev) - 900)}`;
  }
  return `v1.0.${Math.max(0, Number(rev) - 498)}`;
}
const activeRtMasks = new Set();
const RT_MASK_RESOLUTION = 0.5;
const EMPTY_RT_CLEAR_CONTAINER = new PIXI.Container();
const ALPHA_CHANNEL_SPRITE_MASK_FRAG = `
  varying vec2 vMaskCoord;
  varying vec2 vTextureCoord;

  uniform sampler2D uSampler;
  uniform sampler2D mask;
  uniform float alpha;
  uniform float npmAlpha;
  uniform vec4 maskClamp;
  uniform float uCutoff;

  void main(void)
  {
      float clip = step(3.5,
          step(maskClamp.x, vMaskCoord.x) +
          step(maskClamp.y, vMaskCoord.y) +
          step(vMaskCoord.x, maskClamp.z) +
          step(vMaskCoord.y, maskClamp.w));

      vec4 original = texture2D(uSampler, vTextureCoord);
      vec4 masky = texture2D(mask, vMaskCoord);
      float m = step(uCutoff, masky.a);

      original *= (m * alpha * clip);

      gl_FragColor = original;
  }
`;

function createAlphaChannelMaskData(maskSprite, cutoff) {
  if (typeof PIXI.MaskData === 'function' && typeof PIXI.SpriteMaskFilter === 'function') {
    const filter = new PIXI.SpriteMaskFilter(undefined, ALPHA_CHANNEL_SPRITE_MASK_FRAG, {
      uCutoff: cutoff,
    });
    const maskData = new PIXI.MaskData(maskSprite);
    maskData.filter = filter;
    return maskData;
  }
  return maskSprite;
}

function updateAncestorTransforms(node, stage) {
  const chain = [];
  let cur = node;
  let guard = 0;
  while (cur && guard < 64) {
    chain.push(cur);
    if (cur === stage) break;
    cur = cur.parent;
    guard++;
  }
  const tmpParent = stage ? stage.enableTempParent() : null;
  try {
    for (let i = chain.length - 1; i >= 0; i--) {
      const n = chain[i];
      if (!n || n.destroyed) continue;
      if (n.parent) {
        n.transform.updateTransform(n.parent.transform);
      } else {
        n.transform.updateTransform(PIXI.Transform.IDENTITY);
      }
      n.worldAlpha = n.alpha * (n.parent ? n.parent.worldAlpha : 1);
    }
    if (node && !node.destroyed && Array.isArray(node.children) && node.children.length > 0) {
      for (let c = 0; c < node.children.length; c++) {
        const child = node.children[c];
        if (child && !child.destroyed) child.updateTransform();
      }
    }
  } finally {
    if (stage && tmpParent !== null) stage.disableTempParent(tmpParent);
  }
}

function cleanupRtMask(display) {
  if (!display) return;
  activeRtMasks.delete(display);
  const maskSprite = display._rtMaskSprite;
  if (display._rtMaskData) {
    if (display.mask === display._rtMaskData) {
      display.mask = null;
    }
    try { display._rtMaskData.filter?.destroy?.(); } catch { /* ignore */ }
    try { display._rtMaskData.destroy?.(); } catch { /* ignore */ }
    display._rtMaskData = null;
  }
  if (maskSprite) {
    if (display.mask === maskSprite) display.mask = null;
    if (maskSprite.parent) maskSprite.parent.removeChild(maskSprite);
    if (!maskSprite.destroyed) {
      try {
        maskSprite.destroy({ children: false, texture: false, baseTexture: false });
      } catch {
        // Bỏ qua nếu đã hủy
      }
    }
    display._rtMaskSprite = null;
  }
  if (display._rtMask) {
    try {
      display._rtMask.destroy(true);
    } catch {
      // Bỏ qua nếu đã hủy
    }
    display._rtMask = null;
  }
  display._rtMaskRenderedOnce = false;
  display._rtMaskClearedOnce = false;
  display._lastRtKey = null;
}

function updateActiveRtMasks(renderer, stage, forceStaticCheck = true) {
  if (!renderer || !stage || activeRtMasks.size === 0) return;
  const vfxMode = globalThis.__INU_VFX_MODE__ || 'full';
  const bypassBattleSpineMasks =
    (vfxMode === 'off') || (vfxMode === 'lite' && Boolean(globalThis.__INU_IN_BATTLE__));

  if (!forceStaticCheck && !bypassBattleSpineMasks) {
    let anyNeedsWork = false;
    for (const display of activeRtMasks) {
      const stencil = display._cocosStencil;
      if (!display || display.destroyed || !display.parent || !stencil || stencil.destroyed || !display._rtMask || !display._rtMaskSprite || display._rtMaskSprite.destroyed) {
        anyNeedsWork = true;
        break;
      }
      if (!display._rtMaskRenderedOnce || !display._rtMaskClearedOnce) {
        anyNeedsWork = true;
        break;
      }
      if (stencil._sceneSpine || (Array.isArray(stencil.children) && stencil.children.some((c) => Boolean(c?._sceneSpine)))) {
        anyNeedsWork = true;
        break;
      }
    }
    if (!anyNeedsWork) return;
  }

  const stageKey = `${stage.x.toFixed(1)},${stage.y.toFixed(1)}`;
  for (const display of [...activeRtMasks]) {
    const stencil = display._cocosStencil;
    const rt = display._rtMask;
    const maskSprite = display._rtMaskSprite;
    if (display.destroyed || !display.parent || !stencil || stencil.destroyed || !rt || !maskSprite || maskSprite.destroyed) {
      cleanupRtMask(display);
      continue;
    }
    const isAnimatedSpineStencil = Boolean(
      stencil._sceneSpine ||
      (Array.isArray(stencil.children) && stencil.children.some((c) => Boolean(c?._sceneSpine)))
    );
    // In VFX off (or lite during active battle), bypass heavy animated Spine RT cut-in masks completely
    if (isAnimatedSpineStencil && bypassBattleSpineMasks) {
      if (display.mask === display._rtMaskData || display.mask === maskSprite) {
        display.mask = null;
      }
      continue;
    }
    const desiredMask = display._rtMaskData || maskSprite;
    if (display.mask !== desiredMask) {
      display.mask = desiredMask;
    }
    if (maskSprite.parent !== stage) stage.addChild(maskSprite);
    maskSprite.position.set(-stage.x, -stage.y);
    updateAncestorTransforms(stencil, stage);
    updateAncestorTransforms(maskSprite, stage);

    if (!display.worldVisible) continue;
    if (!isStencilReady(stencil)) {
      if (!display._rtMaskClearedOnce) {
        display._rtMaskClearedOnce = true;
        renderer.render(EMPTY_RT_CLEAR_CONTAINER, {
          renderTexture: rt,
          clear: true,
        });
      }
      continue;
    }

    const wt = stencil.worldTransform;
    const threshold = display._rtMaskThreshold ?? 0.1;
    const rtKey = `${wt.a.toFixed(3)},${wt.b.toFixed(3)},${wt.c.toFixed(3)},${wt.d.toFixed(3)},${wt.tx.toFixed(1)},${wt.ty.toFixed(1)},${(stencil.worldAlpha ?? 1).toFixed(2)},${threshold},${stageKey},${stencil.children?.length ?? 0}`;
    if (!isAnimatedSpineStencil && display._rtMaskRenderedOnce && display._lastRtKey === rtKey) continue;
    display._lastRtKey = rtKey;
    display._rtMaskRenderedOnce = true;
    display._rtMaskClearedOnce = true;

    if (display._rtMaskData?.filter?.uniforms) {
      display._rtMaskData.filter.uniforms.uCutoff = threshold;
    }
    const prevRenderable = stencil.renderable;
    try {
      stencil.renderable = true;
      // Render directly into half-res (568x320) RT with NO full-screen Filter FBO!
      // Alpha-threshold cutoff is performed directly in AlphaChannelSpriteMaskFilter.
      renderer.render(stencil, {
        renderTexture: rt,
        clear: true,
        skipUpdateTransform: true,
      });
    } finally {
      stencil.renderable = prevRenderable;
    }
  }
}

function applyNonInvertedStencilMask(display, stencil, node) {
  if (!stencil) {
    cleanupRtMask(display);
    destroySpriteAlphaMask(display);
    if (display.mask !== null) display.mask = null;
    display._stencilPending = false;
    return;
  }
  const threshold = Number(node?.alphaThreshold);
  const useCutoff = Number.isFinite(threshold) && threshold > 0 && threshold < 1;
  const srcSprite = stencil._simpleSprite || (stencil instanceof PIXI.Sprite ? stencil : null);
  const isSpineOrComposite = Boolean(
    stencil._sceneSpine ||
    (Array.isArray(stencil.children) && stencil.children.length > 0 && !srcSprite)
  );
  if (useCutoff && srcSprite && srcSprite.texture && srcSprite.texture !== PIXI.Texture.EMPTY) {
    display._stencilPending = false;
    cleanupRtMask(display);
    if (srcSprite.texture.valid) {
      // Zero-CPU GPU alpha-threshold mask directly on srcSprite (eliminates canvas getImageData stutter!)
      srcSprite.visible = true;
      srcSprite.renderable = false;
      if (!display._spriteAlphaMaskData || display._spriteAlphaMaskData.maskObject !== srcSprite) {
        destroySpriteAlphaMask(display);
        display._spriteAlphaMaskData = createAlphaChannelMaskData(srcSprite, threshold);
      } else if (display._spriteAlphaMaskData.filter?.uniforms) {
        display._spriteAlphaMaskData.filter.uniforms.uCutoff = threshold;
      }
      if (display.mask !== display._spriteAlphaMaskData) {
        display.mask = display._spriteAlphaMaskData;
      }
      return;
    } else {
      if (display.mask !== null) display.mask = null;
      if (!stencil._alphaMaskListening && srcSprite.texture.baseTexture) {
        stencil._alphaMaskListening = true;
        const cb = () => {
          stencil._alphaMaskListening = false;
          if (!display.destroyed && !stencil.destroyed) {
            applyNonInvertedStencilMask(display, stencil, node);
          }
        };
        srcSprite.texture.baseTexture.once('loaded', cb);
        srcSprite.texture.baseTexture.once('update', cb);
      }
      return;
    }
  } else if (useCutoff && isSpineOrComposite) {
    const stage = window.cc?.Director?.getInstance?.()?._app?.stage;
    if (stage) {
      display._stencilPending = false;
      destroySpriteAlphaMask(display);
      if (!display._rtMask || display._rtMask.destroyed) {
        display._rtMask = PIXI.RenderTexture.create({
          width: WIDTH,
          height: HEIGHT,
          resolution: RT_MASK_RESOLUTION,
        });
        display._rtMaskClearedOnce = false;
        display._rtMaskRenderedOnce = false;
      }
      if (!display._rtMaskSprite || display._rtMaskSprite.destroyed) {
        display._rtMaskSprite = new PIXI.Sprite(display._rtMask);
        display._rtMaskSprite.visible = true;
        display._rtMaskSprite.renderable = false;
        display._rtMaskSprite.interactive = false;
        display._rtMaskSprite.eventMode = 'none';
      }
      if (!display._rtMaskData || display._rtMaskData.maskObject !== display._rtMaskSprite) {
        display._rtMaskData = createAlphaChannelMaskData(display._rtMaskSprite, threshold);
      } else if (display._rtMaskData.filter?.uniforms) {
        display._rtMaskData.filter.uniforms.uCutoff = threshold;
      }
      if (display._rtMaskSprite.parent !== stage) {
        stage.addChild(display._rtMaskSprite);
      }
      display._rtMaskThreshold = threshold;
      stencil.renderable = false;
      const desiredMask = display._rtMaskData || display._rtMaskSprite;
      if (display.mask !== desiredMask) display.mask = desiredMask;
      activeRtMasks.add(display);
      return;
    }
  }
  if (!isStencilReady(stencil)) {
    cleanupRtMask(display);
    if (display.mask !== null) display.mask = null;
    display._stencilPending = true;
    return;
  }
  display._stencilPending = false;
  display._spriteAlphaMaskData = null;
  cleanupRtMask(display);
  if (display.mask !== stencil) display.mask = stencil;
}

function sameChildOrder(previous, next, current) {
  if (previous.length !== next.length) return false;
  for (let i = 0; i < next.length; i++) {
    const child = next[i];
    const installed = current?.get(child.nodeId);
    const prevNode = installed?._omittedStub ?? previous[i];
    if (previous[i].nodeId !== child.nodeId ||
        renderSceneZ(prevNode) !== renderSceneZ(child) ||
        (Number(prevNode.orderOfArrival) || 0) !== (Number(child.orderOfArrival) || 0)) return false;
  }
  return true;
}

const nextChildIdScratch = new Set();
function reconcileSceneChildren(display, previousNode, node, depth, meta, state, parentLayoutDirty = false) {
  const previous = previousNode.children || noSceneChildren;
  const next = node.children || noSceneChildren;
  const current = display._cocosChildren;

  if (sameChildOrder(previous, next, current)) {
    for (const child of next) {
      const existing = current?.get(child.nodeId);
      current.set(child.nodeId, updatePixiTree(child, depth, meta, display, existing, state, parentLayoutDirty));
    }
    return;
  }

  const nextIds = nextChildIdScratch;
  nextIds.clear();
  for (const child of next) {
    if (!child.nodeId || nextIds.has(child.nodeId)) {
      throw new Error('Missing or duplicate Cocos child ID');
    }
    nextIds.add(child.nodeId);
  }
  if (current) {
    for (const [id, existing] of current) {
      if (!nextIds.has(id)) {
        destroyOldDisplayTree(existing);
        state.spinesDirty = true;
      }
    }
  }

  if (next.length === 0) {
    display._cocosChildren = null;
    return;
  }

  const children = new Map();
  const sorted = [...next].sort(compareSceneZ);
  const behind = [];
  const front = [];
  for (const child of sorted) {
    if (renderSceneZ(child) < 0) behind.push(child);
    else front.push(child);
  }
  const ownVisuals = Array.isArray(display._ownVisuals)
    ? display._ownVisuals.filter((v) => v && !v.destroyed && v.parent === display)
    : [];
  if (display._nineSlicePlane && !display._nineSlicePlane.destroyed &&
      display._nineSlicePlane.parent === display && !ownVisuals.includes(display._nineSlicePlane)) {
    ownVisuals.unshift(display._nineSlicePlane);
  }
  const mountGroup = (group, startIdx) => {
    let idx = startIdx;
    for (const child of group) {
      let existing = current?.get(child.nodeId);
      if (existing) {
        existing = updatePixiTree(child, depth, meta, display, existing, state, parentLayoutDirty);
        if (display.children[idx] !== existing) {
          display.setChildIndex(existing, Math.min(idx, Math.max(0, display.children.length - 1)));
        }
      } else {
        existing = buildPixiNode(child, depth, meta, state.vm);
        display.addChildAt(existing, Math.min(idx, display.children.length));
        state.spinesDirty = true;
      }
      children.set(child.nodeId, existing);
      idx++;
    }
    return idx;
  };
  const backdrop =
    display._rootBackdrop && !display._rootBackdrop.destroyed && display._rootBackdrop.parent === display
      ? display._rootBackdrop
      : null;
  let index = 0;
  if (backdrop) {
    if (display.children[0] !== backdrop) {
      display.setChildIndex(backdrop, 0);
    }
    index = 1;
  }
  index = mountGroup(behind, index);
  for (const own of ownVisuals) {
    if (display.children[index] !== own) {
      display.setChildIndex(own, Math.min(index, Math.max(0, display.children.length - 1)));
    }
    index++;
  }
  display._cocosChildStart = index;
  mountGroup(front, index);
  display._cocosChildren = children;
}

function syncSceneTexture(display, node) {
  if (display._sceneNode.texture === node.texture) return true;
  const type = `${node.className || ''} ${node.baseClass || ''} ${node.type || ''}`;
  if (!display._simpleSprite || !isLiveSpriteTexture(node, type)) return false;
  const nextTex = resolveCocosTexture(node.texture);
  if (!nextTex || nextTex === PIXI.Texture.EMPTY) return false;
  const rawTexture = String(node.texture);
  const sprite = display._simpleSprite;
  sprite.texture = nextTex;
  display._rawTexture = rawTexture;
  if (display._targetW > 0 && display._targetH > 0) {
    const applySize = () => {
      if (sprite.destroyed || sprite.texture !== nextTex) return;
      sizeSpriteVisual(sprite, node, display._targetW, display._targetH);
    };
    if (nextTex.valid) applySize();
    else trackPendingBtListener(nextTex.baseTexture, 'loaded', applySize, display);
  }
  return true;
}

function collectInstalledSpineKeys(display, keys = []) {
  if (display.destroyed) return keys;
  const spine = display._sceneSpine;
  if (spine && !spine.destroyed && spine.parent === display) keys.push(spine._spineKey);
  for (const child of display.children || noSceneChildren) {
    collectInstalledSpineKeys(child, keys);
  }
  return keys;
}

function invalidateRetainedSpineMeshes(display) {
  const spine = display._sceneSpine;
  if (spine && !spine.destroyed) {
    spine._meshAccum = 0;
    spine._needsMeshSync = true;
  }
  for (const child of display.children || noSceneChildren) {
    if (!child._isSpineContainer) invalidateRetainedSpineMeshes(child);
  }
}

function diagnoseStructureMismatch(display, node) {
  if (display._omittedPlaceholder) return 'omittedPlaceholder';
  if (display._simpleSprite?.texture?.baseTexture?.destroyed) return 'simpleSpriteBtDestroyed';
  if (display._nineSlicePlane?.texture?.baseTexture?.destroyed) return 'nineSliceBtDestroyed';
  const previous = display._sceneNode;
  if (!previous) return 'noPrev';
  for (const field of ownSceneFields) {
    if (previous[field] !== node[field]) return `field:${field}(${previous[field]}->${node[field]})`;
  }
  if (!node.charMapFile && hasSceneText(previous) !== hasSceneText(node)) return 'hasSceneText';
  if (Boolean(previous.stencil) !== Boolean(node.stencil)) return 'stencil';
  if (!display._liveTextSize && !display._isCharMapLabel &&
      (previous.w !== node.w || previous.h !== node.h ||
       previous.width !== node.width || previous.height !== node.height)) {
    return `size(${previous.w}x${previous.h}->${node.w}x${node.h})`;
  }
  if (!(display._isCharMapLabel || (display._tintTarget && canTintSceneTexture(node)) || sameGraphRecord(previous.color, node.color, colorFields))) return 'color';
  if (!sameGraphRecord(previous.fontColor, node.fontColor, colorFields)) return 'fontColor';
  if (!sameGraphRecord(previous.titleColor, node.titleColor, colorFields)) return 'titleColor';
  if (!sameGraphRecord(previous.clipRect, node.clipRect, rectFields)) return 'clipRect';
  if (!sameGraphRecord(previous.capInsets, node.capInsets, rectFields)) return 'capInsets';
  if (!sameGraphRecord(previous.textureRect, node.textureRect, rectFields)) return 'textureRect';
  if (!sameGraphRecord(previous.anchorPoint, node.anchorPoint, positionFields)) return 'anchorPoint';
  if (previous.texture !== node.texture) return `texture(${previous.texture}->${node.texture})`;
  return 'unknown';
}

function updatePixiTree(node, depth, parentMeta, parent, display, state, parentLayoutDirty = false) {
  if (!display || display.destroyed || display.parent !== parent) {
    throw new Error('Pixi display tree is out of sync');
  }
  if (!parentLayoutDirty && !node.subtreeOmitted && !display._isOmittedSubtree && !display._stencilPending &&
      !display._needsPlistRebuild && !display._childNeedsPlistRebuild &&
      display._sceneNode === node) {
    return display;
  }
  display._childNeedsPlistRebuild = false;
  if (node.subtreeOmitted === true) {
    if (!display._isOmittedSubtree) invalidateRetainedSpineMeshes(display);
    display.visible = false;
    display._isOmittedSubtree = true;
    display._omittedStub = node;
    return display;
  }
  if (!sameDisplayStructure(display, node) || !syncSceneTexture(display, node)) {
    if (depth === 0 && !display._omittedPlaceholder) {
      throw new Error('Root display structure changed');
    }
    state.subtreeRebuilds = (state.subtreeRebuilds || 0) + 1;
    state.lastRebuildNode = `${node.className || node.baseClass || 'Node'}#${node.nodeId}:${diagnoseStructureMismatch(display, node)}`;
    const index = parent.getChildIndex(display);
    destroyOldDisplayTree(display);
    const replacement = buildPixiNode(node, depth, parentMeta, state.vm);
    parent.addChildAt(replacement, index);
    state.spinesDirty = true;
    return replacement;
  }

  display._isOmittedSubtree = false;
  display._omittedStub = null;
  const previous = display._sceneNode;
  if (display._sceneSpine &&
      (node.anim !== previous.anim || node.loop !== previous.loop ||
       node.skin !== previous.skin || node.spineRevision !== previous.spineRevision ||
       node.setupPoseRev !== previous.setupPoseRev ||
       node.blendMode !== previous.blendMode ||
       node.visible !== previous.visible || node.timeScale !== previous.timeScale ||
       node.attachmentTextures !== previous.attachmentTextures ||
       node.mixes !== previous.mixes)) {
    getOrCreateSpineNode(node);
  }
  if (display._drawGraphics &&
      (node.drawRev !== previous.drawRev ||
       (node.drawOps?.length || 0) !== (previous.drawOps?.length || 0))) {
    renderDrawNodeGraphics(display._drawGraphics, node);
  }
  if (display._particleState) {
    syncParticleNode(display, node);
  }
  if (display._sceneSpine) {
    display._sceneSpine.scale.set(node.flipX ? -1 : 1, node.flipY ? -1 : 1);
  }

  const nodeW = Number(node.w ?? node.width ?? 0);
  const nodeH = Number(node.h ?? node.height ?? 0);
  const ax = Number(node.anchorX ?? node.anchorPoint?.x ?? 0.5);
  const ay = Number(node.anchorY ?? node.anchorPoint?.y ?? 0.5);
  const ignoreAnchor = Boolean(node.ignoreAnchor || node.isIgnoreAnchorPointForPosition);

  const textBox = display._isPureText ? resolveTextBoxAnchorAndOffset(node) : null;
  const rawX = Number(node.x) || 0;
  const rawY = Number(node.y) || 0;
  if (depth === 0) {
    display.position.set(rawX, HEIGHT - rawY);
  } else if (parentMeta && !parentMeta.ignoreAnchor) {
    display.position.set(
      rawX - parentMeta.ax * parentMeta.w,
      -(rawY - parentMeta.ay * parentMeta.h)
    );
  } else {
    display.position.set(rawX, -rawY);
  }
  if (textBox) {
    display.x += textBox.boxOffsetX;
    display.y += textBox.boxOffsetY;
  }

  const useIgnoreAnchorPivot = ignoreAnchor && !display._isPureText &&
    !(display instanceof PIXI.Sprite) && nodeW > 0 && nodeH > 0 &&
    (ax !== 0 || ay !== 0);
  const pivotX = useIgnoreAnchorPivot ? nodeW * ax : 0;
  const pivotY = useIgnoreAnchorPivot ? -nodeH * ay : 0;
  display.pivot.set(pivotX, pivotY);
  display.x += pivotX;
  display.y += pivotY;

  const sx = node.scaleX !== undefined ? Number(node.scaleX) : Number(node.scale ?? 1);
  const sy = node.scaleY !== undefined ? Number(node.scaleY) : Number(node.scale ?? 1);
  if (Number.isFinite(sx) && Number.isFinite(sy)) display.scale.set(sx, sy);

  if (display._progressSprite && display._progressMask) {
    display._progressNode = node;
    if (node.percent !== previous.percent ||
        node.reverseDirection !== previous.reverseDirection ||
        node.barChangeRateX !== previous.barChangeRateX ||
        node.barChangeRateY !== previous.barChangeRateY ||
        node.midpointX !== previous.midpointX || node.midpointY !== previous.midpointY) {
      applyProgressMask(display, node, display._progressSprite.texture);
    }
  }

  display.angle = Number.isFinite(Number(node.rotation)) ? Number(node.rotation) : 0;
  const opacity = node.opacity === undefined ? 255 : Number(node.opacity);
  const alpha = Number.isFinite(opacity)
    ? Math.max(0, Math.min(1, (opacity > 0 && opacity < 1) ? opacity : opacity / 255))
    : 1;
  if (display._opacityFill && !node.cascadeOpacity) {
    display.alpha = 1;
    display._opacityFill.alpha = alpha;
  } else {
    display.alpha = alpha;
    if (display._opacityFill) display._opacityFill.alpha = 1;
  }
  display.visible = node.visible !== false;
  if (display._liveRectClip) {
    if (node.clipping) {
      syncLiveRectClip(display, node, nodeW, nodeH);
    } else {
      if (display.mask === display._liveRectClip) display.mask = null;
      if (!display._liveRectClip.destroyed) display._liveRectClip.destroy();
      display._liveRectClip = null;
      display._round25Clip = null;
    }
  }
  applyNodeShaderFilter(display, node);
  applyNodeBlendMode(display, node);
  if (display._tintTarget) {
    display._tintTarget.tint = node.color != null && canTintSceneTexture(node)
      ? parseNodeColor(node.color, 0xffffff)
      : 0xffffff;
  }
  if (display._isCharMapLabel) {
    renderCharMapLabel(display, node);
  }

  const rawText = node.text ?? node.titleText;
  if (!node.isEditBox && rawText != null && String(rawText) !== '') {
    const label = display._nativeTextLabel;
    if (label) updateGameText(label, node, rawText, label !== display, parent);
/* The Lua ImageLabel caption is reconciled below as an ordinary child.
   A native title overlay is only created when the graph has no Lua title. */
    if (display._round25AccountShift) display._round25AccountShift = 0;
  }

  const meta = {
    node,
    parent: parentMeta,
    display,
    w: nodeW,
    h: nodeH,
    ax,
    ay,
    ignoreAnchor,
  };
  if (textBox) {
    display.anchor.set(textBox.textAnchorX, 1 - meta.ay);
    if (display.hitArea) {
      const boxWidth = Number(node.dimW);
      const width = boxWidth > 0 ? boxWidth : meta.w > 0 ? meta.w : display.width || 60;
      const height = meta.h > 0 ? meta.h : display.height || 60;
      display.hitArea.x = -width * textBox.textAnchorX;
      display.hitArea.y = -height * (1 - meta.ay);
      display.hitArea.width = width;
      display.hitArea.height = height;
    }
  }
  const childLayoutDirty = parentLayoutDirty ||
    previous.w !== node.w || previous.h !== node.h ||
    previous.width !== node.width || previous.height !== node.height ||
    previous.anchorX !== node.anchorX || previous.anchorY !== node.anchorY ||
    previous.ignoreAnchor !== node.ignoreAnchor ||
    previous.className !== node.className || previous.baseClass !== node.baseClass ||
    !sameGraphRecord(previous.anchorPoint, node.anchorPoint, positionFields);
  applyRound27ChildLayout(display, node, parentMeta);
  display._sceneNode = node;
  reconcileSceneChildren(display, previous, node, depth + 1, meta, state, childLayoutDirty);
  if (usesSceneStencil(node)) {
    const oldStencil = display._cocosStencil;
    if (!oldStencil || oldStencil._cocosNodeId !== node.stencil.nodeId) {
      const index = oldStencil ? display.getChildIndex(oldStencil) : display.children.length;
      destroyOldDisplayTree(oldStencil);
      display._cocosStencil = buildPixiNode(node.stencil, depth + 1, meta, state.vm);
      display.addChildAt(display._cocosStencil, index);
      state.spinesDirty = true;
    } else {
      display._cocosStencil = updatePixiTree(
        node.stencil, depth + 1, meta, display, oldStencil, state
      );
    }
    if (node.inverted === true) {
      display.mask = null;
      if (display._cocosStencil) display._cocosStencil.renderable = false;
      updateInvertedCutout(display, node.stencil);
    } else {
      if (display._invertedCutout) {
        if (display._invertedCutout.parent) {
          display._invertedCutout.parent.removeChild(display._invertedCutout);
        }
        if (!display._invertedCutout.destroyed) {
          display._invertedCutout.destroy();
        }
        display._invertedCutout = null;
        display._cutoutBoxKey = null;
      }
      applyNonInvertedStencilMask(display, display._cocosStencil, node);
    }
  }
  return display;
}

async function loadResIndex(verTag = '20261210r509') {
  try {
    const res = await fetch(`public/res/res_index.json?v=${encodeURIComponent(verTag)}`);
    if (res.ok) {
      resIndex = await res.json();
      // Vài mục ghi thừa "public/res/" ở đầu; nơi dùng sẽ tự thêm phần này.
      const trim = (s) => String(s).replace(/^public\/res\//, '');
      for (const [name, file] of Object.entries(resIndex.byName || {})) resIndex.byName[name] = trim(file);
      for (const key of Object.keys(resIndex.sizes || {})) {
        if (trim(key) !== key) resIndex.sizes[trim(key)] = resIndex.sizes[key];
      }
      console.log(
        '[Boot] res_index.json loaded with',
        resIndex.totalFiles || Object.keys(resIndex.byName || {}).length,
        'entries.'
      );
    } else {
      console.warn('[Boot] Failed to fetch res_index.json, using fallback.');
      resIndex = { byName: {}, sizes: {} };
    }
  } catch (err) {
    console.warn('[Boot] Error loading res_index.json:', err);
    resIndex = { byName: {}, sizes: {} };
  }
}

function findChildText(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.text !== undefined && node.text !== null && String(node.text).trim() !== '') {
    return String(node.text).trim();
  }
  if (node.titleText !== undefined && node.titleText !== null && String(node.titleText).trim() !== '') {
    return String(node.titleText).trim();
  }
  if (node.string !== undefined && node.string !== null && String(node.string).trim() !== '') {
    return String(node.string).trim();
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const t = findChildText(child);
      if (t) return t;
    }
  }
  return null;
}

function collectInteractiveNodes(node, canvas, list = []) {
  if (!node || typeof node !== 'object' || node.visible === false ||
      node.subtreeOmitted === true) return list;

  const isInteractive = node.interactive || /button|menuitem/i.test(`${node.className || ''} ${node.baseClass || ''}`);
  if ((isInteractive || node.isEditBox) && node.nodeId) {
    const worldX = Number(node._worldX ?? node.x ?? 0);
    const worldY = Number(node._worldY ?? node.y ?? 0);
    const w = Number(node.w || node.width || 0);
    const h = Number(node.h || node.height || 0);

    let clientX = 0;
    let clientY = 0;
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width / WIDTH;
      const scaleY = rect.height / HEIGHT;
      clientX = rect.left + worldX * scaleX;
      clientY = rect.top + (HEIGHT - worldY) * scaleY;
    }

    const nodeText = node.text || node.titleText || findChildText(node) || null;

    list.push({
      nodeId: node.nodeId,
      className: node.className || node.baseClass || '',
      texture: node.texture || null,
      text: nodeText,
      titleText: node.titleText || null,
      isEditBox: Boolean(node.isEditBox),
      placeholder: node.placeholder || null,
      inputFlag: node.inputFlag ?? null,
      worldX,
      worldY,
      w,
      h,
      clientX,
      clientY,
    });
  }

  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      collectInteractiveNodes(child, canvas, list);
    }
  }

  return list;
}

function findNodeById(node, nodeId, requireVisible = false) {
  if (!node || typeof node !== 'object') return null;
  if (requireVisible && (node.visible === false || node.subtreeOmitted === true)) return null;
  if (node.nodeId === nodeId) return node;
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findNodeById(child, nodeId, requireVisible);
      if (found) return found;
    }
  }
  return null;
}

async function start() {
  if (!window.PIXI) throw new Error('Thiếu public/libs/pixi.min.js');

  // Prefer Lua 5.4 WebAssembly (wasmoon) for ~5-25x faster Lua execution & zero JS-VM GC pauses.
  // Supports ?vm=fengari or localStorage.inu_lua_vm="fengari" to opt out, with lazy-loaded Fengari fallback
  // (avoids downloading & parsing 214KB fengari-web.js on 99.9% of modern browsers + iOS Safari).
  async function ensureFengariLoaded() {
    if (window.fengari) return window.fengari;
    const base = (typeof window !== 'undefined' && window.__INU_CODE_CDN_BASE__)
      ? String(window.__INU_CODE_CDN_BASE__).replace(/\/+$/, '') + '/'
      : './';
    const urls = [`${base}public/libs/fengari-web.js?v=20261222r796`];
    if (base !== './') urls.push('./public/libs/fengari-web.js?v=20261222r796');
    for (const srcUrl of urls) {
      try {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = srcUrl;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error(`Failed to load ${srcUrl}`));
          document.head.appendChild(s);
        });
        if (window.fengari) return window.fengari;
      } catch { /* try next fallback */ }
    }
    return window.fengari || null;
  }

  // Báo về nhật ký lỗi khi máy người chơi phải dùng bộ Lua dự phòng (chờ vào game để có mã người chơi).
  function reportFallbackVm(reason) {
    const why = String(reason?.message || reason || '').replace(/Failed to fetch|NetworkError|Load failed|AbortError/gi, 'không tải được tệp').slice(0, 160);
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      if (!globalThis.__INU_ACTIVE_PLAYER_ID__ && tries < 120) return;
      clearInterval(timer);
      globalThis.__INU_REPORT_ERROR__?.('LuaVM', `Máy này chạy bộ Lua dự phòng (chậm hơn): ${why} | ${String(navigator.userAgent || '').slice(0, 150)}`);
    }, 5000);
  }

  let wantFengari = false;
  try {
    wantFengari = /(?:[?&])vm=fengari(?:&|$)/i.test(location.search || '') ||
      localStorage.getItem('inu_lua_vm') === 'fengari';
  } catch { /* ignore */ }
  if (!wantFengari && typeof WebAssembly === 'object' && window.wasmoon) {
    const wasmUrl = new URL('public/libs/lua54.wasm?v=20261202r172', document.baseURI).href;
    let wasmAdapter = null;
    let wasmErr = null;
    // Mạng chập chờn một nhịp không được đẩy người chơi sang bộ Lua dự phòng: thử lại tới 3 lần.
    for (let attempt = 0; attempt < 3 && !wasmAdapter; attempt++) {
      try {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        wasmAdapter = await initFengariWasm(attempt === 0 ? wasmUrl : `${wasmUrl}&retry=${attempt}`);
      } catch (err) {
        wasmErr = err;
      }
    }
    if (wasmAdapter) {
      window.__fengariFallback = window.fengari;
      window.fengari = wasmAdapter;
      globalThis.__INU_LUA_VM__ = 'wasm-lua5.4';
      console.log('[LuaVM] Active engine: Lua 5.4 WebAssembly (wasmoon)');
    } else {
      globalThis.__INU_LUA_VM__ = 'fengari-fallback';
      console.warn('[LuaVM] WASM init failed, falling back to lazy Fengari JS:', wasmErr);
      reportFallbackVm(wasmErr);
      await ensureFengariLoaded();
    }
  } else {
    globalThis.__INU_LUA_VM__ = 'fengari';
    if (!wantFengari) reportFallbackVm('trình duyệt không có WebAssembly');
    await ensureFengariLoaded();
  }

  if (!window.fengari) throw new Error('Thiếu Lua VM (wasmoon.js / fengari-web.js)');

  const canvas = document.getElementById('game-canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;

  const director = window.cc.Director.getInstance();
  let vm = null;
  installScrollInput(canvas, director, () => vm);
  director.initGLView('game-canvas');
  const originalInit = director.initGLView;
  director.initGLView = function () {
    if (this._app) return;
    return originalInit.apply(this, arguments);
  };

  function fitCanvas() {
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
  }
  director._setupResolutionPolicy = fitCanvas;
  fitCanvas();

  const BUILT_CLIENT_VERSION = 'r906';
  try {
    const verBadge = document.getElementById('app-version-badge');
    if (verBadge) verBadge.textContent = appVersionLabel(BUILT_CLIENT_VERSION.slice(1));
    window.__INU_APP_VERSION__ = BUILT_CLIENT_VERSION;
  } catch { /* ignore */ }

  try {
    const faces = await Promise.race([
      document.fonts.load('30px "UTMCAFETA"', 'Tài khoản: Đăng Ký'),
      new Promise((resolve) => setTimeout(() => resolve([]), 1500)),
    ]);
    if (!faces || faces.length === 0) {
      console.warn('[Font] UTMCAFETA font face did not report loaded faces');
    }
  } catch (fontErr) {
    console.warn('[Font] Could not preload UTMCAFETA:', fontErr);
  }

  globalThis.__INU_PRELOAD_SPINE__ = (skel, atlas) => {
    void preloadSpine(skel, atlas || '');
  };
  vm = new LuaVMHost();
  installHostExtensions(vm);

  const loginPlists = PLISTS.filter(path =>
    path === 'resManual/effect_ui_skill_display.plist'
  );
  const remainingPlists = PLISTS.filter(path => !loginPlists.includes(path));
  const clientBuildVer = BUILT_CLIENT_VERSION;
  try { sessionStorage.removeItem('inu_target_ver'); } catch { /* ignore */ }
  const codeCdnBase = (typeof window !== 'undefined' && window.__INU_CODE_CDN_BASE__) ? String(window.__INU_CODE_CDN_BASE__).replace(/\/+$/, '') : '';
  const codePrefix = codeCdnBase ? `${codeCdnBase}/` : '';
  const assetVerTag = `20261208${encodeURIComponent(clientBuildVer)}`;
  const resIndexPromise = loadResIndex(assetVerTag);
  const bundlePromise = vm.loadLuaBundle(`${codePrefix}public/src/lua_boot_bundle.json?v=${assetVerTag}`);
  const spineMetaPromise = fetch(`${codePrefix}public/src/spine_meta_index.json?v=20261208r395`)
    .then((r) => (r.ok ? r.json() : null))
    .then((meta) => {
      if (meta && meta.skels) {
        globalThis.__INU_SPINE_META__ = meta;
        console.log(`[Boot] spine_meta_index.json loaded (${Object.keys(meta.skels).length} skels, ${Object.keys(meta.events || {}).length} events)`);
      }
    })
    .catch(() => null);
  await Promise.all([resIndexPromise, bundlePromise, spineMetaPromise]);
  setSpineResIndex(resIndex);
  window.__preloadSpine = preloadSpine;
  vm.setResIndex(resIndex);

  const essentialPngs = [
    'ui/c_71.png', 'ui/c_84.png', 'ui/dl_18.png', 'ui/dl_19.png',
    'ui/sy_44.png', 'ui/sy_29.png', 'ui/sy_50.png', 'ui/sy_51.png',
  ];
  const essentialPngLoads = essentialPngs.map((p) =>
    loadDecodedBaseTexture('public/res/' + p)
      .then((bt) => {
        if (bt) bt._isEssentialBoot = true;
        return bt;
      })
      .catch((err) => {
        throw new Error(`Could not preload ${p}: ${err?.message || err}`);
      })
  );
  const loginPlistsPromise = Promise.allSettled([...loginPlists.map(loadPlist), ...essentialPngLoads]);
  const remainingPlistsPromise = Promise.allSettled(remainingPlists.map(loadPlist));
  await loginPlistsPromise;

  window.__startLuaChunks = () =>
    vm.startRemainingLuaChunks(`${codePrefix}public/src/chunks/chunks_manifest.json?v=${assetVerTag}`);
  window.__ensureAllLuaLoaded = async () => {
    await window.__startLuaChunks();
    await remainingPlistsPromise;
  };
  const updateCheckState = {
    started: false,
    completed: false,
    reloading: false,
    phase: 'checking',
    percent: 0,
    message: 'Đang kiểm tra phiên bản mới nhất...',
    localVersion: clientBuildVer,
    remoteVersion: '',
    promise: null,
  };
  globalThis.__INU_GET_UPDATE_CHECK_PROGRESS__ = () => updateCheckState;
  globalThis.__INU_START_UPDATE_CHECK__ = () => {
    if (updateCheckState.promise) return updateCheckState.promise;
    updateCheckState.started = true;
    updateCheckState.completed = false;
    updateCheckState.reloading = false;
    updateCheckState.phase = 'checking';
    updateCheckState.percent = 12;
    updateCheckState.message = 'Đang kiểm tra phiên bản mới nhất...';

    const tryClaimReloadGuard = (key) => {
      try {
        if (sessionStorage.getItem(key) === '1') return false;
        sessionStorage.setItem(key, '1');
        return sessionStorage.getItem(key) === '1';
      } catch {
        // Storage unavailable (e.g. strict privacy mode): refuse auto-reload to prevent infinite reload loop
        return false;
      }
    };

    const runCheck = async () => {
      try {
        const isCapacitorOta =
          Boolean(window.__INU_NATIVE_APP__) &&
          window.__INU_PLATFORM__ !== 'windows' &&
          typeof window.__INU_RUN_OTA_CHECK__ === 'function';

        const apiBase = String(window.__INU_API_BASE__ || '').replace(/\/+$/, '');
        const healthUrl = `${apiBase}/api/health?t=${Date.now()}`;

        if (isCapacitorOta) {
          if (window.__INU_OTA_READY__) {
            try { await window.__INU_OTA_READY__; } catch { /* ignore */ }
          }
          let healthVer = '';
          try {
            const hr = await fetch(healthUrl, { cache: 'no-store' });
            if (hr.ok) {
              const hj = await hr.json().catch(() => null);
              if (hj?.version) healthVer = String(hj.version).trim();
            }
          } catch { /* ignore */ }
          const res = await window.__INU_RUN_OTA_CHECK__((p) => {
            if (!p) return;
            updateCheckState.phase = p.phase || 'checking';
            updateCheckState.percent = Math.max(5, Math.min(99, Number(p.percent) || 15));
            if (p.message) updateCheckState.message = p.message;
            if (p.remoteVersion) updateCheckState.remoteVersion = String(p.remoteVersion);
          }, healthVer);
          const rVer = String(res?.remoteVersion || updateCheckState.remoteVersion || clientBuildVer);
          updateCheckState.remoteVersion = rVer;
          if (res && res.updatedCount > 0 && Number(res.failedCount || 0) === 0) {
            const guardKey = `inu_upd_reloaded_${rVer}`;
            if (tryClaimReloadGuard(guardKey)) {
              window.__INU_UPDATE_RELOAD_OWNED__ = true;
              updateCheckState.phase = 'reloading';
              updateCheckState.reloading = true;
              updateCheckState.percent = 100;
              updateCheckState.message = `Cập nhật hoàn tất (${rVer}), đang nạp lại game...`;
              setTimeout(() => { try { location.reload(); } catch { /* ignore */ } }, 250);
              return updateCheckState;
            }
          }
          updateCheckState.percent = 100;
          updateCheckState.completed = true;
          updateCheckState.phase = res?.offline ? 'offline' : (res?.updatedCount > 0 ? 'updated' : 'up_to_date');
          updateCheckState.message = res?.offline
            ? `Không kiểm tra được mạng (${clientBuildVer}), đang tải tài nguyên...`
            : (res?.updatedCount > 0
              ? `Cập nhật hoàn tất (${rVer}) - Đang chuẩn bị tải tài nguyên...`
              : `Đã là phiên bản mới nhất (${rVer})`);
          return updateCheckState;
        }

        // Web / iOS PWA / Android Browser / Electron EXE update check
        const ac = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ac ? setTimeout(() => ac.abort(), 5000) : null;

        let remoteVersion = '';
        let swReg = null;
        let swHasUpdate = false;

        try {
          const swPromise = (!window.__INU_NATIVE_APP__ && 'serviceWorker' in navigator)
            ? navigator.serviceWorker.getRegistration().then(async (reg) => {
                swReg = reg || null;
                if (reg) {
                  if (reg.waiting || reg.installing) swHasUpdate = true;
                  if (typeof reg.update === 'function') {
                    await Promise.race([
                      reg.update().catch(() => {}),
                      new Promise((r) => setTimeout(r, 2500)),
                    ]);
                    if (reg.waiting || reg.installing) swHasUpdate = true;
                  }
                }
              }).catch(() => {})
            : Promise.resolve();

          const healthPromise = fetch(healthUrl, {
            cache: 'no-store',
            ...(ac ? { signal: ac.signal } : {}),
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => { if (j?.version) remoteVersion = String(j.version).trim(); })
            .catch(() => {});

          updateCheckState.percent = 35;
          await Promise.all([healthPromise, swPromise]);
        } finally {
          if (timer) clearTimeout(timer);
        }

        // Máy dự phòng có thể còn chạy bản cũ hơn bản web (ví dụ Render hết phút build). Bản cũ hơn không phải bản cập nhật:
        // nếu không chặn ở đây, mỗi lần mở game sẽ tự xoá mã đã lưu và tải lại trang hai lần.
        const revOf = (v) => Number((String(v || '').match(/r(\d+)/i) || [])[1] || 0);
        if (revOf(remoteVersion) > 0 && revOf(remoteVersion) < revOf(clientBuildVer)) remoteVersion = clientBuildVer;

        updateCheckState.remoteVersion = remoteVersion;
        const versionDiffers = Boolean(
          remoteVersion &&
          clientBuildVer &&
          remoteVersion.toLowerCase() !== clientBuildVer.toLowerCase()
        );

        if (versionDiffers || swHasUpdate) {
          const targetVer = remoteVersion || 'mới';
          updateCheckState.phase = 'updating';
          updateCheckState.percent = 55;
          updateCheckState.message = `Phát hiện bản cập nhật ${targetVer}, đang cập nhật...`;

          // Purge stale code caches (never touch inu-assets-* offline asset cache)
          try {
            if (typeof caches !== 'undefined') {
              const keys = await caches.keys();
              await Promise.all(
                keys
                  .filter((k) => k && !String(k).startsWith('inu-assets-'))
                  .map((k) => caches.delete(k).catch(() => {}))
              );
            }
          } catch { /* ignore */ }

          // Electron Windows EXE: trigger in-process local OTA overlay sync then reload window
          if (window.__INU_NATIVE_APP__ && window.__INU_PLATFORM__ === 'windows' && versionDiffers) {
            try {
              const syncRes = await fetch(`/__electron_ota_sync?target=${encodeURIComponent(targetVer)}`, { method: 'POST', cache: 'no-store' });
              if (syncRes.ok) {
                const syncJson = await syncRes.json().catch(() => null);
                const guardKey = `inu_upd_reloaded_${targetVer}`;
                const syncClean = Boolean(syncJson?.ok && Number(syncJson.failed || 0) === 0);
                if (syncClean && (Number(syncJson.updated) > 0 || (syncJson.version && syncJson.version !== clientBuildVer)) && tryClaimReloadGuard(guardKey)) {
                  window.__INU_UPDATE_RELOAD_OWNED__ = true;
                  updateCheckState.phase = 'reloading';
                  updateCheckState.reloading = true;
                  updateCheckState.percent = 100;
                  updateCheckState.message = `Cập nhật hoàn tất (${syncJson.version || targetVer}), đang tự khởi động lại...`;
                  setTimeout(() => { try { location.reload(); } catch { /* ignore */ } }, 250);
                  return updateCheckState;
                }
              }
            } catch { /* ignore */ }
          }

          const parseVersionRev = (v) => {
            const m = String(v || '').match(/r(\d+)/i);
            return m ? Number(m[1]) : 0;
          };
          const clientRev = parseVersionRev(clientBuildVer);
          const isNewerThanClient = (v) => {
            const s = String(v || '').trim();
            if (!s) return false;
            const rv = parseVersionRev(s);
            if (rv > 0 && clientRev > 0) return rv > clientRev;
            return s.toLowerCase() !== String(clientBuildVer || '').toLowerCase();
          };

          let canReloadToNewVersion = false;
          let resolvedTargetVer = targetVer;
          const checkManifestHasNewerVer = async (manifestUrl) => {
            try {
              const r = await fetch(`${manifestUrl}?t=${Date.now()}`, { cache: 'no-store' });
              if (!r.ok) return false;
              const j = await r.json().catch(() => null);
              const v = String(j?.version || '').trim();
              if (v && isNewerThanClient(v)) {
                resolvedTargetVer = v;
                return true;
              }
              return false;
            } catch {
              return false;
            }
          };

          // Check if live play.html OR manifest already serves a newer version than clientBuildVer
          if (versionDiffers && !window.__INU_NATIVE_APP__) {
            try {
              const htmlRes = await fetch(`./play.html?v=${encodeURIComponent(targetVer)}&t=${Date.now()}`, {
                cache: 'no-store',
              });
              if (htmlRes.ok) {
                const htmlTxt = await htmlRes.text();
                const dm = htmlTxt.match(/const\s+defaultVer\s*=\s*["'](r\d+[a-z0-9_-]*)["']/i);
                if (dm && isNewerThanClient(dm[1])) {
                  resolvedTargetVer = dm[1];
                  canReloadToNewVersion = true;
                } else if (htmlTxt.includes(`"${targetVer}"`) || htmlTxt.includes(targetVer)) {
                  canReloadToNewVersion = true;
                }
              }
            } catch { /* ignore */ }
            if (!canReloadToNewVersion) {
              canReloadToNewVersion = await checkManifestHasNewerVer('./public/app_manifest.json');
            }
            if (!canReloadToNewVersion && codeCdnBase) {
              canReloadToNewVersion = await checkManifestHasNewerVer(`${codeCdnBase}/public/app_manifest.json`);
            }
            if (!canReloadToNewVersion && codeCdnBase !== 'https://inuyasha.pages.dev') {
              const mirrorOk = await checkManifestHasNewerVer('https://inuyasha.pages.dev/public/app_manifest.json');
              if (mirrorOk) {
                try { sessionStorage.setItem('inu_code_cdn_override', 'https://inuyasha.pages.dev'); } catch { /* ignore */ }
                canReloadToNewVersion = true;
              }
            }
          }

          // Activate any waiting/installing Service Worker cleanly & wait briefly for controllerchange
          if (swReg) {
            const installing = swReg.installing;
            if (installing) {
              updateCheckState.percent = 75;
              await Promise.race([
                new Promise((resolve) => {
                  installing.addEventListener('statechange', () => {
                    if (installing.state === 'installed' || installing.state === 'activated' || installing.state === 'redundant') {
                      resolve();
                    }
                  });
                }),
                new Promise((resolve) => setTimeout(resolve, 3500)),
              ]);
            }
            if (swReg.waiting) {
              canReloadToNewVersion = true;
              window.__INU_UPDATE_RELOAD_OWNED__ = true;
              const ctrlPromise = ('serviceWorker' in navigator)
                ? new Promise((resolve) => {
                    navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
                  })
                : Promise.resolve();
              try { swReg.waiting.postMessage({ type: 'SKIP_WAITING' }); } catch { /* ignore */ }
              await Promise.race([ctrlPromise, new Promise((resolve) => setTimeout(resolve, 1500))]);
            }
          }

          const reloadVer = resolvedTargetVer || remoteVersion || 'sw';
          const guardKey = `inu_upd_reloaded_${reloadVer}`;
          const hardGuardKey = `inu_upd_hard_${reloadVer}`;

          const navigateFresh = () => {
            try {
              const nextUrl = new URL(location.href);
              nextUrl.searchParams.set('_upd', reloadVer);
              nextUrl.searchParams.set('_t', String(Date.now()));
              location.replace(nextUrl.toString());
            } catch {
              try { location.reload(); } catch { /* ignore */ }
            }
          };

          if (canReloadToNewVersion && !window.__INU_NATIVE_APP__ && tryClaimReloadGuard(guardKey)) {
            window.__INU_UPDATE_RELOAD_OWNED__ = true;
            try {
              if (reloadVer && /^r\d+/i.test(reloadVer)) {
                sessionStorage.setItem('inu_target_ver', reloadVer);
              }
            } catch { /* ignore */ }
            updateCheckState.phase = 'reloading';
            updateCheckState.reloading = true;
            updateCheckState.percent = 100;
            updateCheckState.message = `Cập nhật hoàn tất (${reloadVer}), đang tự khởi động lại...`;
            setTimeout(navigateFresh, 250);
            return updateCheckState;
          }

          // Fallback: if 1st soft reload still landed on stale version (stuck SW or HTTP cache),
          // unregister stuck Service Workers once and do one final cache-busted navigation.
          if (canReloadToNewVersion && !window.__INU_NATIVE_APP__ && tryClaimReloadGuard(hardGuardKey)) {
            window.__INU_UPDATE_RELOAD_OWNED__ = true;
            try {
              if (reloadVer && /^r\d+/i.test(reloadVer)) {
                sessionStorage.setItem('inu_target_ver', reloadVer);
              }
            } catch { /* ignore */ }
            try {
              if ('serviceWorker' in navigator) {
                const regs = await navigator.serviceWorker.getRegistrations();
                await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
              }
            } catch { /* ignore */ }
            updateCheckState.phase = 'reloading';
            updateCheckState.reloading = true;
            updateCheckState.percent = 100;
            updateCheckState.message = `Đang làm mới bản ${reloadVer}...`;
            setTimeout(navigateFresh, 250);
            return updateCheckState;
          }
        }

        updateCheckState.percent = 100;
        updateCheckState.completed = true;
        if (!remoteVersion && !swHasUpdate) {
          updateCheckState.phase = 'offline';
          updateCheckState.message = `Đã kiểm tra (${clientBuildVer}), đang tải tài nguyên...`;
        } else if (versionDiffers) {
          updateCheckState.phase = 'outdated_continue';
          updateCheckState.message = `Có bản cập nhật ${remoteVersion} (hiện tại ${clientBuildVer}), đang tải tài nguyên...`;
        } else {
          const activeVer = remoteVersion || clientBuildVer;
          updateCheckState.phase = 'up_to_date';
          updateCheckState.message = `Đã là phiên bản mới nhất (${activeVer})`;
        }
        return updateCheckState;
      } catch {
        updateCheckState.percent = 100;
        updateCheckState.completed = true;
        updateCheckState.phase = 'offline';
        updateCheckState.message = `Đã kiểm tra (${clientBuildVer}), đang tải tài nguyên...`;
        return updateCheckState;
      }
    };

    updateCheckState.promise = runCheck();
    return updateCheckState.promise;
  };

  // Single unified Manual "Cập Nhật" handler for SettingLayer (Web / PWA / Capacitor / Electron):
  // Forces a fresh remote check, updates `updateCheckState` for SettingLayer live polling,
  // and reloads cleanly in-app when a verified newer release is committed.
  globalThis.__INU_CHECK_UPDATE_NOW__ = () => {
    try {
      if (typeof window.__INU_FORCE_OTA_RECHECK__ === 'function' && window.__INU_NATIVE_APP__ && window.__INU_PLATFORM__ !== 'windows') {
        updateCheckState.started = true;
        updateCheckState.completed = false;
        updateCheckState.reloading = false;
        updateCheckState.phase = 'checking';
        updateCheckState.percent = 15;
        updateCheckState.message = 'Đang kiểm tra bản cập nhật mới nhất...';
        void window.__INU_FORCE_OTA_RECHECK__((p) => {
          if (!p) return;
          updateCheckState.phase = p.phase || 'checking';
          updateCheckState.percent = Math.max(5, Math.min(99, Number(p.percent) || 15));
          if (p.message) updateCheckState.message = p.message;
          if (p.remoteVersion) updateCheckState.remoteVersion = String(p.remoteVersion);
        }, '').then((res) => {
          const rVer = String(res?.remoteVersion || updateCheckState.remoteVersion || clientBuildVer);
          if (res && res.updatedCount > 0 && Number(res.failedCount || 0) === 0) {
            try { if (rVer) sessionStorage.removeItem(`inu_upd_reloaded_${rVer}`); } catch { /* ignore */ }
            updateCheckState.phase = 'reloading';
            updateCheckState.reloading = true;
            updateCheckState.percent = 100;
            updateCheckState.message = `Đã tải xong ${rVer}, đang nạp lại game...`;
            setTimeout(() => { try { location.reload(); } catch { /* ignore */ } }, 350);
          } else {
            updateCheckState.percent = 100;
            updateCheckState.completed = true;
            updateCheckState.phase = res?.offline ? 'offline' : 'up_to_date';
            updateCheckState.message = res?.offline
              ? 'Chưa kiểm tra được bản mới, vui lòng thử lại sau.'
              : `Đã là phiên bản mới nhất (${rVer})`;
          }
        }).catch(() => {
          updateCheckState.percent = 100;
          updateCheckState.completed = true;
          updateCheckState.phase = 'offline';
          updateCheckState.message = 'Chưa kiểm tra được bản mới, vui lòng thử lại sau.';
        });
      } else {
        updateCheckState.promise = null;
        try {
          if (updateCheckState.remoteVersion) {
            sessionStorage.removeItem(`inu_upd_reloaded_${updateCheckState.remoteVersion}`);
            sessionStorage.removeItem(`inu_upd_hard_${updateCheckState.remoteVersion}`);
          }
        } catch { /* ignore */ }
        void globalThis.__INU_START_UPDATE_CHECK__?.();
      }
    } catch { /* ignore */ }
    return String(globalThis.__INU_APP_VERSION__ || clientBuildVer || '');
  };

  const network = new NetworkHook({
    onError: (err) => {
      console.error('[NetworkHook]', err);
      globalThis.__INU_REPORT_ERROR__?.('network-callback', err);
    },
  });
  network.install(vm);

  window.inuRuntime = {
    vm,
    network,
    director,
    app: director._app,
    getCurrentScene: () => vm.getSceneGraph(),
    getInteractiveNodes: () => {
      const sceneGraph = vm.getSceneGraph();
      if (sceneGraph) calculateWorldPos(sceneGraph);
      return collectInteractiveNodes(sceneGraph, canvas);
    },
    clickNode: (nodeId) => {
      const sceneGraph = vm.getSceneGraph();
      if (!sceneGraph) return false;
      calculateWorldPos(sceneGraph);
      const target = findNodeById(sceneGraph, nodeId, true);
      if (!target) return false;
      const cx = Number(target._worldX ?? target.x ?? 0);
      const cy = Number(target._worldY ?? target.y ?? 0);
      vm.dispatchTouch(nodeId, 'began', cx, cy);
      vm.dispatchTouch(nodeId, 'ended', cx, cy);
      return true;
    },
    setEditBoxText: (nodeId, text) => {
      vm.setEditBoxText(nodeId, text);
      const input = activeEditBoxInputs.get(nodeId);
      if (input) {
        input.value = text;
      }
    },
    getVisualReadiness: () => {
      let pendingSprites = 0;
      let pendingSpines = 0;
      let hasWaitingLayer = false;
      const walkPixi = (d) => {
        if (!d || d.destroyed || !d.visible) return;
        if (d._isSpineContainer) {
          if (!d._spineData && !d._spineFailed) pendingSpines++;
          return;
        }
        if (d instanceof PIXI.Sprite && d.texture && d.texture !== PIXI.Texture.EMPTY && !d.texture.valid) {
          pendingSprites++;
        }
        if (Array.isArray(d.children)) {
          for (const c of d.children) walkPixi(c);
        }
      };
      const walkGraph = (n) => {
        if (!n || n.visible === false) return;
        if (n.className === 'WaitingLayer' ||
            String(n.texture || '').toLowerCase().endsWith('c_141.png') ||
            String(n.skelPath || '').toLowerCase().includes('effect_ui_loading')) {
          hasWaitingLayer = true;
          return;
        }
        if (Array.isArray(n.children)) {
          for (const c of n.children) walkGraph(c);
        }
      };
      if (director._app?.stage) walkPixi(director._app.stage);
      const sg = typeof vm.getSceneGraph === 'function' ? vm.getSceneGraph() : null;
      if (sg) walkGraph(sg);
      return { hasWaitingLayer, pendingSprites, pendingSpines };
    },
  };

  vm.execute('require("main")', 'browser-entry');
  gameBooted = true;

  if (director._app && typeof vm.getSceneGraph === 'function') {
    let loggedRenderError = false;
    let lastGraphSync = -Infinity;
    // [Round 38] Background Web Worker tick driver
    let lastTickPerfMs = performance.now();
    let lastRafPerfMs = lastTickPerfMs;
    let isTicking = false;
    const MAX_STEP_DT = 0.05;
    const MAX_BG_CATCHUP_SEC = 1.0;
    const RAF_STALL_MS = 120;
    const bgStats = (window.__INU_BG_TICK__ = {
      bgTicks: 0,
      fgTicks: 0,
      bgLuaTime: 0,
      fgLuaTime: 0,
      workerActive: false,
      fallbackTimerActive: false,
      lastBgTickMs: 0,
      lastFgTickMs: 0,
    });
    // Graphics Quality presets selectable in Hệ Thống -> Cài Đặt -> Đồ Họa:
    //   low: 30 FPS (1.0x res, 30Hz Spine, eco mobile)
    //   medium: 45 FPS (1.05x res, 45Hz Spine)
    //   high: 60 FPS (1.25x res, 60Hz Spine)
    const isMobileDevice =
      Boolean(window.matchMedia?.('(pointer: coarse)')?.matches) ||
      /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    // Default to 60 FPS on both web and Capacitor APK while keeping mobile resolution capped at 1.0x
    const defaultGraphicsQuality = 'high';
    const GRAPHICS_PRESETS = {
      low: { fps: 30, maxRes: 0.9, activeSyncHz: 30, idleSyncHz: 20, spineHz: 30, ecoBg: true },
      medium: { fps: 45, maxRes: 1.0, activeSyncHz: 45, idleSyncHz: 30, spineHz: 45, ecoBg: isMobileDevice },
      high: { fps: 60, maxRes: 1.0, activeSyncHz: 60, idleSyncHz: 60, spineHz: 60, ecoBg: false },
      ultra: { fps: 120, maxRes: 1.0, activeSyncHz: 120, idleSyncHz: 120, spineHz: 120, ecoBg: false },
    };
    let currentGraphicsQuality = defaultGraphicsQuality;
    try {
      const savedQ = localStorage.getItem('inu_graphics_quality');
      if (savedQ && GRAPHICS_PRESETS[savedQ]) currentGraphicsQuality = savedQ;
    } catch { /* ignore */ }

    let isEcoMobile = false;
    let targetFps = 60;
    let activeGraphSyncMs = 1000 / 30;
    let idleGraphSyncMs = 1000 / 30;
    const graphSyncTickBudgetMs = 10;
    let lastInteractionMs = performance.now();
    let inActiveBattle = false;
    let deferredGraphSync = false;
    const syncState = { vm, spinesDirty: false };
    const ticker = PIXI.Ticker.shared || PIXI.Ticker.system;
    let lastSceneNodeId = null;

    const liveBaseTextureScratch = new Set();
    function collectLiveBaseTextures(node, out = liveBaseTextureScratch, stampMs = performance.now()) {
      if (out === liveBaseTextureScratch) out.clear();
      if (!node || node.destroyed) return out;
      const trackBt = (bt) => {
        if (bt && !bt.destroyed) {
          bt._lastUsedMs = stampMs;
          out.add(bt);
        }
      };
      const stack = [node];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur || cur.destroyed) continue;
        trackBt(cur.texture?.baseTexture);
        trackBt(cur._texture?.baseTexture);
        trackBt(cur._nineSlicePlane?.texture?.baseTexture);
        trackBt(cur._simpleSprite?.texture?.baseTexture);
        trackBt(cur._progressSprite?.texture?.baseTexture);
        trackBt(cur.shader?.texture?.baseTexture);
        trackBt(cur.shader?.uniforms?.uSampler?.baseTexture);
        trackBt(cur._alphaMaskSprite?.texture?.baseTexture);
        trackBt(cur._rtMask?.baseTexture);
        trackBt(cur.mask?.texture?.baseTexture);
        trackBt(cur.mask?.maskObject?.texture?.baseTexture);
        if (cur._cocosStencil && !cur._cocosStencil.destroyed && cur._cocosStencil.parent !== cur) {
          stack.push(cur._cocosStencil);
        }
        if (Array.isArray(cur.children)) {
          for (let i = 0; i < cur.children.length; i++) stack.push(cur.children[i]);
        }
      }
      return out;
    }

    const isIOSDevice = IS_IOS_WEBKIT;
    let lastGpuPruneMs = 0;
    let lastPrunedBtCount = 0;
    function pruneUnusedGpuMemory(stage, forceGc = false, isBackground = false) {
      const nowMs = performance.now();
      lastGpuPruneMs = nowMs;
      const renderer = director._app?.renderer;
      const maxBts = isIOSDevice
        ? (isBackground ? 36 : (forceGc ? 60 : 78))
        : (isMobileDevice ? (isBackground ? 64 : 130) : 260);
      const btCache = PIXI.utils?.BaseTextureCache;
      const btKeys = btCache ? Object.keys(btCache) : [];
      const periodicPressure = !forceGc && btKeys.length > Math.trunc(maxBts * 1.15);
      if (forceGc || isBackground || periodicPressure) {
        try {
          pruneSpineCaches(collectInstalledSpineKeys(stage), Boolean(forceGc || isBackground));
        } catch { /* ignore */ }
        try {
          if (isBackground) {
            trimTextPools(0, 0);
          } else if (forceGc) {
            trimTextPools(isIOSDevice ? 16 : 48, isIOSDevice ? 32 : 80);
          } else {
            trimTextPools(MAX_TEXT_POOL_SIZE, MAX_TEXT_KEY_POOL);
          }
        } catch { /* ignore */ }
      }
      if (forceGc || isBackground || periodicPressure) {
        try {
          const texCache = PIXI.utils?.TextureCache;
          if (btCache && btKeys.length > 0) {
            const liveBts = collectLiveBaseTextures(stage, liveBaseTextureScratch, nowMs);
            collectCachedSpineBaseTextures(liveBts);
            for (const lbl of textObjectPool) {
              const bt = lbl?.texture?.baseTexture;
              if (bt && !bt.destroyed) liveBts.add(bt);
            }
            for (const bucket of textPoolByKey.values()) {
              for (const lbl of bucket) {
                const bt = lbl?.texture?.baseTexture;
                if (bt && !bt.destroyed) liveBts.add(bt);
              }
            }
            if (fallbackParticleTexture?.baseTexture) {
              liveBts.add(fallbackParticleTexture.baseTexture);
            }
            if (PIXI.Texture?.WHITE?.baseTexture) liveBts.add(PIXI.Texture.WHITE.baseTexture);
            if (PIXI.Texture?.EMPTY?.baseTexture) liveBts.add(PIXI.Texture.EMPTY.baseTexture);

            const uniqueBts = new Set();
            const candidates = [];
            for (const btKey of btKeys) {
              const bt = btCache[btKey];
              if (!bt || bt.destroyed) {
                delete btCache[btKey];
                continue;
              }
              if (uniqueBts.has(bt)) continue;
              uniqueBts.add(bt);
              if (liveBts.has(bt)) continue;
              if (!bt.valid || bt.isRenderTexture || bt._isEssentialBoot || bt._isPlistBaseTexture) continue;
              if (typeof btKey === 'string' && (/\.plist/i.test(btKey) || /^data:/i.test(btKey))) continue;
              candidates.push(bt);
            }

            const evictedBts = new Set();
            let remaining = uniqueBts.size;
            if (remaining > maxBts && candidates.length > 0) {
              candidates.sort((a, b) => (a._lastUsedMs || 0) - (b._lastUsedMs || 0));
              for (const bt of candidates) {
                if (remaining <= maxBts) break;
                evictedBts.add(bt);
                remaining--;
                try { bt.destroy(); } catch { /* ignore */ }
              }
            }
            if (evictedBts.size > 0) {
              for (const btKey of Object.keys(btCache)) {
                const bt = btCache[btKey];
                if (!bt || bt.destroyed || evictedBts.has(bt)) {
                  delete btCache[btKey];
                }
              }
            }
            if (texCache && (evictedBts.size > 0 || Object.keys(texCache).length > maxBts * 2)) {
              for (const tk of Object.keys(texCache)) {
                const t = texCache[tk];
                if (!t || t.destroyed || t.baseTexture?.destroyed || evictedBts.has(t.baseTexture)) {
                  delete texCache[tk];
                  try { if (t && !t.destroyed) t.destroy(false); } catch { /* ignore */ }
                }
              }
            }
            const frames = window.cc?.SpriteFrameCache?.getInstance?.()?._frames;
            if (frames && evictedBts.size > 0) {
              for (const fk of Object.keys(frames)) {
                const f = frames[fk];
                if (!f || f.destroyed || f.baseTexture?.destroyed || evictedBts.has(f.baseTexture)) {
                  delete frames[fk];
                }
              }
            }
            const ccTexMap = window.cc?.TextureCache?.getInstance?.()?._textures;
            if (ccTexMap && evictedBts.size > 0) {
              for (const ck of Object.keys(ccTexMap)) {
                const pTex = ccTexMap[ck]?._pixiTexture;
                if (pTex && (pTex.destroyed || pTex.baseTexture?.destroyed || evictedBts.has(pTex.baseTexture))) {
                  delete ccTexMap[ck];
                }
              }
            }
          }
          lastPrunedBtCount = Object.keys(btCache || {}).length;
        } catch { /* ignore */ }
        // iOS WebKit purges decoded backing stores of off-DOM HTMLImageElements;
        // running PIXI's textureGC unload causes WebKit texImage2D re-uploads to render solid black.
        if ((forceGc || isBackground) && !isIOSDevice) {
          try {
            if (renderer?.textureGC && typeof renderer.textureGC.run === 'function') {
              renderer.textureGC.run();
            }
          } catch { /* ignore */ }
        }
      }
      lastPrunedBtCount = Object.keys(btCache || {}).length;
    }
    globalThis.__INU_FORCE_PURGE_CACHE__ = () => pruneUnusedGpuMemory(director._app?.stage, true, false);

    let isWebglContextLost = false;
    try {
      const renderer = director._app?.renderer;
      if (renderer?.textureGC && PIXI?.GC_MODES) {
        renderer.textureGC.mode = isIOSDevice ? PIXI.GC_MODES.MANUAL : PIXI.GC_MODES.AUTO;
        renderer.textureGC.maxIdle = isMobileDevice ? 60 * 12 : 60 * 20;
        renderer.textureGC.checkCountMax = 60 * 5;
      }
      const view = director._app?.view;
      if (view && typeof view.addEventListener === 'function') {
        view.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          isWebglContextLost = true;
          try { if (director._app?.stop) director._app.stop(); } catch { /* ignore */ }
        }, false);
        view.addEventListener('webglcontextrestored', () => {
          isWebglContextLost = false;
          try {
            if (renderer?.texture?.boundTextures) {
              renderer.texture.boundTextures.fill(null);
            }
          } catch { /* ignore */ }
          lastGraphSync = -Infinity;
          syncState.spinesDirty = true;
          try { if (director._app?.start) director._app.start(); } catch { /* ignore */ }
        }, false);
      }
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          pruneUnusedGpuMemory(director._app?.stage, true, true);
        } else {
          try {
            if (renderer?.texture?.boundTextures) {
              renderer.texture.boundTextures.fill(null);
            }
          } catch { /* ignore */ }
          lastGraphSync = -Infinity;
        }
      });
      window.addEventListener('pagehide', () => {
        pruneUnusedGpuMemory(director._app?.stage, true, true);
      });
    } catch { /* ignore */ }

    let baseTargetResolution = 1.0;
    let currentDrsScale = 1.0;
    let lastDrsChangeMs = 0;
    let drsRecoverGoodFrames = 0;
    const DRS_COOLDOWN_MS = 900;

    function detectSoftwareWebGL(renderer) {
      try {
        const gl = renderer?.gl;
        if (!gl) return { software: false, rendererName: '' };
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const raw = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
        const lower = raw.toLowerCase();
        const software = /swiftshader|llvmpipe|softpipe|software|microsoft basic render driver|angle.*warp/.test(lower);
        return { software, rendererName: raw };
      } catch {
        return { software: false, rendererName: '' };
      }
    }

    let customDisplayResMode = 'auto';
    try {
      const savedRes = String(localStorage.getItem('inu_display_res') || 'auto').toLowerCase();
      if (['auto', '0.75', '1.0', '1.25', '1.5'].includes(savedRes)) customDisplayResMode = savedRes;
    } catch { /* ignore */ }

    let currentScreenScaleMode = '100';
    try {
      const savedScale = String(localStorage.getItem('inu_screen_scale') || '100');
      if (['90', '95', '100'].includes(savedScale)) currentScreenScaleMode = savedScale;
    } catch { /* ignore */ }

    let ambientCanvas = null;
    let ambientCtx = null;
    let ambientChain = null;
    let ambientTickFn = null;
    let ambientLastMs = 0;

    function setAmbientFill(enabled) {
      if (!enabled) {
        if (ambientTickFn) {
          try {
            if (typeof director !== 'undefined' && director._app && director._app.ticker) {
              director._app.ticker.remove(ambientTickFn);
            }
          } catch { /* ignore */ }
        }
        if (ambientCanvas) {
          ambientCanvas.remove();
        }
        ambientCanvas = null;
        ambientCtx = null;
        ambientChain = null;
        ambientTickFn = null;
        ambientLastMs = 0;
        return;
      }

      if (ambientCanvas) return;

      ambientCanvas = document.createElement('canvas');
      ambientCanvas.width = 320;
      ambientCanvas.height = 180;
      ambientCanvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:0;pointer-events:none;image-rendering:auto;';
      ambientCanvas.setAttribute('aria-hidden', 'true');
      document.body.insertBefore(ambientCanvas, document.body.firstChild);

      const container = document.getElementById('game-container');
      if (container) {
        if (!container.style.position) container.style.position = 'relative';
        if (!container.style.zIndex) container.style.zIndex = '1';
      }

      ambientCtx = ambientCanvas.getContext('2d');
      ambientChain = [[320, 180], [160, 90], [80, 45], [40, 23]].map(([w, h], idx) => {
        const canvas = idx === 0 ? ambientCanvas : document.createElement('canvas');
        if (idx !== 0) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = idx === 0 ? ambientCtx : canvas.getContext('2d');
        try {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
        } catch { /* ignore */ }
        return { canvas, ctx };
      });
      ambientLastMs = 0;

      ambientTickFn = () => {
        if (document.hidden) return;
        const now = performance.now();
        if (now - ambientLastMs < 250) return;
        ambientLastMs = now;
        try {
          if (ambientCtx && typeof director !== 'undefined' && director._app && director._app.view) {
            // Thu nhỏ/phóng to từng nấc 2x để làm mờ mượt,
            // tránh CSS filter nặng trên iOS.
            const base = ambientChain[0];
            base.ctx.drawImage(director._app.view, 0, 0, base.canvas.width, base.canvas.height);
            for (let i = 1; i < ambientChain.length; i++) {
              const dst = ambientChain[i];
              dst.ctx.drawImage(ambientChain[i - 1].canvas, 0, 0, dst.canvas.width, dst.canvas.height);
            }
            for (let i = ambientChain.length - 2; i >= 0; i--) {
              const dst = ambientChain[i];
              dst.ctx.clearRect(0, 0, dst.canvas.width, dst.canvas.height);
              dst.ctx.drawImage(ambientChain[i + 1].canvas, 0, 0, dst.canvas.width, dst.canvas.height);
            }
            base.ctx.fillStyle = 'rgba(0,0,0,0.45)';
            base.ctx.fillRect(0, 0, base.canvas.width, base.canvas.height);
          }
        } catch { /* ignore */ }
      };

      const attachTicker = () => {
        if (!ambientCanvas || !ambientTickFn) return;
        if (typeof director !== 'undefined' && director._app && director._app.ticker) {
          director._app.ticker.add(ambientTickFn, undefined, -50);
        } else {
          setTimeout(() => {
            if (ambientCanvas && ambientTickFn && typeof director !== 'undefined' && director._app && director._app.ticker) {
              director._app.ticker.add(ambientTickFn, undefined, -50);
            }
          }, 500);
        }
      };
      attachTicker();
    }

    function applyScreenScale(rawMode, persist = true) {
      const mode = ['90', '95', '100'].includes(String(rawMode || '')) ? String(rawMode) : '100';
      currentScreenScaleMode = mode;
      try {
        const container = document.getElementById('game-container');
        if (container) {
          const s = Number(mode) / 100;
          container.style.transformOrigin = 'center center';
          // không thu nhỏ khung bằng CSS; nền luôn tràn màn hình, HUD được thu nhỏ trong Lua (LocalData:getEffectiveUiScale)
          container.style.transform = '';
          setAmbientFill(false);
          window.__INU_SCREEN_SCALE__ = s;
          if (typeof window.__INU_SYNC_WEB_SAFE_AREA__ === 'function') window.__INU_SYNC_WEB_SAFE_AREA__();
        }
        if (persist) localStorage.setItem('inu_screen_scale', mode);
      } catch { /* ignore */ }
      return mode;
    }

    function applyRendererResolution(nextRes) {
      const renderer = director._app?.renderer;
      if (!renderer) return;
      const clamped = Math.max(0.65, Math.min(2.0, Number(nextRes) || 1));
      if (Math.abs((renderer.resolution || 1) - clamped) > 0.015) {
        renderer.resolution = clamped;
        try {
          renderer.resize(WIDTH, HEIGHT);
          if (typeof fitCanvas === 'function') fitCanvas(director._app.view);
        } catch { /* ignore */ }
      }
    }

    function computeBaseResolutionForCfg(cfg) {
      if (customDisplayResMode !== 'auto') {
        const num = Number(customDisplayResMode);
        if (Number.isFinite(num) && num >= 0.65 && num <= 2.0) return num;
      }
      return Math.min(window.devicePixelRatio || 1, cfg.maxRes);
    }

    function applyDisplayResolution(rawMode, persist = true) {
      const mode = ['auto', '0.75', '1.0', '1.25', '1.5'].includes(String(rawMode || '').toLowerCase())
        ? String(rawMode).toLowerCase()
        : 'auto';
      customDisplayResMode = mode;
      const cfg = GRAPHICS_PRESETS[currentGraphicsQuality] || GRAPHICS_PRESETS[defaultGraphicsQuality];
      baseTargetResolution = computeBaseResolutionForCfg(cfg);
      currentDrsScale = 1.0;
      applyRendererResolution(baseTargetResolution);
      if (persist) {
        try { localStorage.setItem('inu_display_res', mode); } catch { /* ignore */ }
      }
      if (window.__INU_PERF__) {
        window.__INU_PERF__.resolution = director._app.renderer?.resolution ?? baseTargetResolution;
        window.__INU_PERF__.displayResMode = mode;
      }
      lastGraphSync = -Infinity;
      return mode;
    }

    function applyGraphicsQuality(rawPreset, persist = true) {
      const key = (rawPreset === 'default' || !GRAPHICS_PRESETS[rawPreset])
        ? defaultGraphicsQuality
        : rawPreset;
      const cfg = GRAPHICS_PRESETS[key];
      currentGraphicsQuality = key;
      targetFps = cfg.fps;
      activeGraphSyncMs = 1000 / cfg.activeSyncHz;
      idleGraphSyncMs = 1000 / cfg.idleSyncHz;
      isEcoMobile = Boolean(cfg.ecoBg);
      globalThis.__INU_SPINE_INTERVAL__ = 1 / cfg.spineHz;

      ticker.maxFPS = targetFps;
      if (director._app.ticker) director._app.ticker.maxFPS = targetFps;

      baseTargetResolution = computeBaseResolutionForCfg(cfg);
      currentDrsScale = 1.0;
      applyRendererResolution(baseTargetResolution);
      if (persist) {
        try { localStorage.setItem('inu_graphics_quality', key); } catch { /* ignore */ }
      }
      window.__INU_PERF__ = {
        vm: globalThis.__INU_LUA_VM__ || 'fengari',
        vfx: globalThis.__INU_VFX_MODE__ || 'full',
        quality: key,
        displayResMode: customDisplayResMode,
        screenScale: currentScreenScaleMode,
        isMobileDevice,
        isEcoMobile,
        targetFps,
        spineHz: cfg.spineHz,
        resolution: director._app.renderer?.resolution ?? 1,
        drsScale: currentDrsScale,
        softwareWebGL: Boolean(swGlInfo?.software),
        gpuRenderer: swGlInfo?.rendererName || '',
        getSpineBatchStats,
        getMemStats: () => ({
          btCount: Object.keys(PIXI.utils?.BaseTextureCache || {}).length,
          texCount: Object.keys(PIXI.utils?.TextureCache || {}).length,
          textPool: textObjectPool.length,
          textKeyPool: textKeyPoolCount,
          managedTextures: director._app?.renderer?.texture?.managedTextures?.length || 0,
          ...getSpineBatchStats(),
        }),
      };
      lastGraphSync = -Infinity;
      return key;
    }

    const swGlInfo = detectSoftwareWebGL(director._app?.renderer);
    if ((swGlInfo.software || isMobileDevice) && !hasSavedVfxPreference) {
      globalThis.__INU_SET_VFX__('lite', false);
    }
    if (swGlInfo.software) {
      try {
        const swBanner = document.getElementById('sw-webgl-banner');
        if (swBanner) {
          swBanner.hidden = false;
          const closeBtn = swBanner.querySelector('button');
          if (closeBtn) closeBtn.addEventListener('click', () => { swBanner.hidden = true; });
        }
      } catch { /* ignore */ }
    }

    try {
      const vfxBtn = document.getElementById('battle-vfx-pill');
      if (vfxBtn) {
        const order = ['full', 'lite', 'off'];
        syncVfxPillUi();
        vfxBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const cur = normalizeVfxMode(globalThis.__INU_VFX_MODE__);
          const next = order[(order.indexOf(cur) + 1) % order.length];
          globalThis.__INU_SET_VFX__(next, true);
        });
      }
    } catch { /* ignore */ }

    globalThis.__INU_GET_GRAPHICS__ = () => currentGraphicsQuality;
    globalThis.__INU_SET_GRAPHICS__ = (preset) => applyGraphicsQuality(String(preset || '').toLowerCase(), true);
    globalThis.__INU_GET_DISPLAY_RES__ = () => customDisplayResMode;
    globalThis.__INU_SET_DISPLAY_RES__ = (mode) => applyDisplayResolution(mode, true);
    globalThis.__INU_GET_SCREEN_SCALE__ = () => currentScreenScaleMode;
    globalThis.__INU_SET_SCREEN_SCALE__ = (mode) => applyScreenScale(mode, true);
    globalThis.__INU_IS_FULLSCREEN__ = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    globalThis.__INU_TOGGLE_FULLSCREEN__ = () => {
      try {
        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
          const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
          if (exitFn) exitFn.call(document).catch?.(() => {});
          return false;
        }
        const root = document.documentElement;
        const reqFn = root.requestFullscreen || root.webkitRequestFullscreen;
        if (reqFn) {
          reqFn.call(root).catch?.(() => {});
          return true;
        }
      } catch { /* ignore */ }
      return false;
    };
    globalThis.__INU_CLEAR_CACHE_NOW__ = () => {
      (async () => {
        try {
          if ('caches' in window) {
            const keys = await caches.keys();
            await Promise.all(keys.filter((k) => k.startsWith('inu-code-') || k.startsWith('inu-static-')).map((k) => caches.delete(k)));
          }
          if (navigator.serviceWorker) {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.update().catch(() => {})));
          }
        } catch { /* ignore */ }
        try { location.reload(); } catch { /* ignore */ }
      })();
      return true;
    };
    // NOTE: globalThis.__INU_CHECK_UPDATE_NOW__ is registered once above (unified Web/PWA/Capacitor/Electron updater);
    // do NOT overwrite it here!
    applyGraphicsQuality(currentGraphicsQuality, false);
    applyScreenScale(currentScreenScaleMode, false);

    const wakeGraphSync = () => {
      lastInteractionMs = performance.now();
      lastGraphSync = -Infinity;
    };
    globalThis.__INU_FORCE_GRAPH_SYNC__ = wakeGraphSync;
    let lastFormationPreloadMs = 0;
    globalThis.__INU_PRELOAD_FORMATION_HEROES__ = () => {
      const nowMs = performance.now();
      if ((nowMs - lastFormationPreloadMs) < 4000) return;
      lastFormationPreloadMs = nowMs;
      setTimeout(() => {
        try {
          const names = [];
          if (vm?.L && vm?.f) {
            const { lua, lauxlib, to_luastring, to_jsstring } = vm.f;
            const L = vm.L;
            const probe = `
              local out = {}
              if NetworkResData and NetworkResData.getSlotInfo then
                pcall(require, "Config.HeroModel")
                local slots = NetworkResData:getSlotInfo()
                if type(slots) == "table" and HeroModel and HeroModel.items then
                  for _, s in pairs(slots) do
                    local hid = type(s) == "table" and s.HeroId or nil
                    local h = hid and NetworkResData.getHeroItemById and NetworkResData:getHeroItemById(hid) or nil
                    local mid = (h and h.HeroModelId) or (type(s) == "table" and s.HeroModelId) or nil
                    local m = mid and HeroModel.items[tonumber(mid)] or nil
                    if m and m.positivePic and m.positivePic ~= "" then
                      out[#out + 1] = tostring(m.positivePic)
                    end
                  end
                end
              end
              return table.concat(out, ",")
            `;
            const top = lua.lua_gettop(L);
            if (lauxlib.luaL_loadbuffer(L, to_luastring(probe), null, to_luastring('@preload_heroes')) === lua.LUA_OK &&
                lua.lua_pcall(L, 0, 1, 0) === lua.LUA_OK) {
              const raw = lua.lua_tostring(L, -1);
              const joined = raw ? to_jsstring(raw) : '';
              if (joined) {
                for (const item of joined.split(',')) {
                  if (item) names.push(item);
                }
              }
            }
            lua.lua_settop(L, top);
          }
          preloadUiAndHeroSpines(names);
        } catch { /* ignore */ }
      }, 250);
    };
    window.addEventListener('pointerdown', wakeGraphSync, { passive: true, capture: true });
    window.addEventListener('pointerup', wakeGraphSync, { passive: true, capture: true });
    window.addEventListener('touchstart', wakeGraphSync, { passive: true, capture: true });
    window.addEventListener('touchend', wakeGraphSync, { passive: true, capture: true });
    window.addEventListener('pointermove', () => { lastInteractionMs = performance.now(); }, { passive: true, capture: true });

    function stepLuaSimulation(totalDtSec, isBackground) {
      if (isTicking || typeof vm.tick !== 'function' ||
          !Number.isFinite(totalDtSec) || totalDtSec <= 0) return;
      isTicking = true;
      try {
        let remaining = totalDtSec;
        while (remaining > 0) {
          const step = Math.min(MAX_STEP_DT, remaining);
          vm.tick(step);
          remaining -= step;
        }
        if (isBackground) {
          bgStats.bgTicks++;
          bgStats.bgLuaTime += totalDtSec;
          bgStats.lastBgTickMs = performance.now();
        } else {
          bgStats.fgTicks++;
          bgStats.fgLuaTime += totalDtSec;
          bgStats.lastFgTickMs = performance.now();
        }
      } catch (e) {
        if (!loggedRenderError) {
          loggedRenderError = true;
          globalThis.__INU_REPORT_ERROR__?.("render", e);
          console.warn('[RenderSceneGraph]', e);
        }
      } finally {
        isTicking = false;
      }
    }

    let lastBgPruneMs = 0;
    function runBackgroundTick() {
      if (!document.hidden) return;
      const now = performance.now();
      const elapsedSec = Math.min(
        MAX_BG_CATCHUP_SEC,
        Math.max(0, (now - lastTickPerfMs) / 1000)
      );
      if (elapsedSec <= 0.001) return;
      lastTickPerfMs = now;
      stepLuaSimulation(elapsedSec, true);
      // Periodically trim unused textures/text pools while hidden so long laptop AFK tabs never OOM
      if ((now - lastBgPruneMs) >= 45000) {
        lastBgPruneMs = now;
        try { pruneUnusedGpuMemory(director._app?.stage, false, true); } catch { /* ignore */ }
      }
    }

    let bgWorker = null;
    let bgWorkerUrl = null;
    let fallbackTimer = null;

    function syncBackgroundRunner() {
      // On mobile, let the device cool down completely when backgrounded instead of ticking Lua in a Web Worker.
      if (isEcoMobile) {
        if (bgWorker) bgWorker.postMessage('stop');
        if (fallbackTimer !== null) {
          window.clearInterval(fallbackTimer);
          fallbackTimer = null;
          bgStats.fallbackTimerActive = false;
        }
        return;
      }
      if (bgWorker) {
        bgWorker.postMessage(document.hidden ? 'start' : 'stop');
      } else if (fallbackTimer !== null && !document.hidden) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
        bgStats.fallbackTimerActive = false;
      } else if (document.hidden && !bgStats.workerActive) {
        startFallbackTimer();
      }
    }

    function syncPauseAndBackground() {
      const portraitLocked = Boolean(window.__INU_PORTRAIT_LOCKED__);
      const shouldStopApp = portraitLocked || (document.hidden && isEcoMobile);
      if (shouldStopApp) {
        if (director._app?.stop) {
          try { director._app.stop(); } catch { /* ignore */ }
        }
      } else {
        if (director._app?.start) {
          try { director._app.start(); } catch { /* ignore */ }
        }
        lastTickPerfMs = performance.now();
        lastInteractionMs = lastTickPerfMs;
        lastGraphSync = -Infinity;
      }
      syncBackgroundRunner();
    }

    document.addEventListener('visibilitychange', syncPauseAndBackground);
    window.addEventListener('inu-orientation-lock', (ev) => {
      syncPauseAndBackground();
      if (!ev?.detail?.locked && typeof fitCanvas === 'function' && director._app?.view) {
        try { fitCanvas(director._app.view); } catch { /* ignore */ }
      }
    });
    if (window.__INU_PORTRAIT_LOCKED__) {
      syncPauseAndBackground();
    }
    window.addEventListener('focus', () => {
      lastGraphSync = -Infinity;
    });

    function startFallbackTimer() {
      if (fallbackTimer !== null || !document.hidden) return;
      bgStats.fallbackTimerActive = true;
      fallbackTimer = window.setInterval(runBackgroundTick, 125);
    }

    if (!isEcoMobile) try {
      bgWorkerUrl = URL.createObjectURL(new Blob(
        [
          'var tid=null;onmessage=function(e){' +
          'if(e.data==="start"){if(!tid)tid=setInterval(function(){postMessage(0);},125);}' +
          'else if(e.data==="stop"){if(tid){clearInterval(tid);tid=null;}}' +
          '};',
        ],
        { type: 'application/javascript' }
      ));
      bgWorker = new Worker(bgWorkerUrl);
      bgWorker.onmessage = () => {
        runBackgroundTick();
      };
      bgWorker.onerror = () => {
        if (bgWorker) {
          bgWorker.terminate();
          bgWorker = null;
        }
        bgStats.workerActive = false;
        syncBackgroundRunner();
      };
      bgStats.workerActive = true;
      syncBackgroundRunner();
    } catch (e) {
      if (bgWorker) {
        bgWorker.terminate();
        bgWorker = null;
      }
      if (bgWorkerUrl) {
        URL.revokeObjectURL(bgWorkerUrl);
        bgWorkerUrl = null;
      }
      bgStats.workerActive = false;
      syncBackgroundRunner();
    }

    window.addEventListener('beforeunload', () => {
      if (bgWorker) {
        bgWorker.terminate();
        bgWorker = null;
      }
      if (bgWorkerUrl) {
        URL.revokeObjectURL(bgWorkerUrl);
        bgWorkerUrl = null;
      }
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
      bgStats.workerActive = false;
      bgStats.fallbackTimerActive = false;
    });

    let emaFrameMs = isMobileDevice ? 30 : 16.6;
    let emaLuaMs = 0;
    let emaSyncMs = 0;
    let emaSpineMs = 0;
    let emaParticleMs = 0;
    let perfHudEl = null;
    let lastPerfHudUpdateMs = 0;
    try {
      if (new URLSearchParams(window.location.search).get('perf') === '1') {
        perfHudEl = document.createElement('div');
        perfHudEl.style.cssText =
          'position:fixed;left:6px;bottom:6px;z-index:99999;pointer-events:none;' +
          'background:rgba(0,0,0,0.72);color:#7CFC00;font:11px/1.35 monospace;' +
          'padding:4px 7px;border-radius:4px;white-space:pre;';
        document.body.appendChild(perfHudEl);
      }
    } catch { /* ignore */ }
    let spineStepScale = 1;
    let lastAppliedSceneGraph = null;

    ticker.add(() => {
      if (isWebglContextLost) return;
      try {
        const frameStart = performance.now();
        const rawFrameGapMs = Math.max(4, frameStart - lastRafPerfMs);
        const frameGapMs = Math.min(120, rawFrameGapMs);
        emaFrameMs = emaFrameMs * 0.88 + rawFrameGapMs * 0.12;
        const frameBudgetMs = 1000 / Math.max(15, targetFps);
        const spineHeavyThresholdMs = Math.max(22, frameBudgetMs * 1.25);
        const severeHeavyThresholdMs = Math.max(32, frameBudgetMs * 1.85);
        if (emaFrameMs > spineHeavyThresholdMs) {
          spineStepScale = Math.min(1.75, spineStepScale + 0.06);
        } else if (emaFrameMs < spineHeavyThresholdMs * 0.9) {
          spineStepScale = Math.max(1, spineStepScale - 0.04);
        }
        const isHeavyFrame = emaFrameMs > severeHeavyThresholdMs;
        globalThis.__INU_HEAVY_FRAME__ = isHeavyFrame;
        globalThis.__INU_SPINE_STEP_SCALE__ = spineStepScale;
        globalThis.__INU_IN_BATTLE__ = inActiveBattle;
        lastRafPerfMs = frameStart;

        // 2-tier Dynamic Resolution Scaling (DRS) during active battle (0.8 -> 0.68) with 0.9s cooldown
        if (frameStart - lastDrsChangeMs >= DRS_COOLDOWN_MS) {
          const severeDrsThreshold = Math.max(30, frameBudgetMs * 1.75);
          const mildDrsThreshold = Math.max(22, frameBudgetMs * 1.3);
          if (inActiveBattle && emaFrameMs > severeDrsThreshold && currentDrsScale > 0.68) {
            currentDrsScale = 0.68;
            drsRecoverGoodFrames = 0;
            lastDrsChangeMs = frameStart;
            applyRendererResolution(baseTargetResolution * currentDrsScale);
            if (window.__INU_PERF__) {
              window.__INU_PERF__.drsScale = currentDrsScale;
              window.__INU_PERF__.resolution = director._app.renderer?.resolution ?? baseTargetResolution;
            }
          } else if (inActiveBattle && emaFrameMs > mildDrsThreshold && currentDrsScale > 0.8) {
            currentDrsScale = 0.8;
            drsRecoverGoodFrames = 0;
            lastDrsChangeMs = frameStart;
            applyRendererResolution(baseTargetResolution * currentDrsScale);
            if (window.__INU_PERF__) {
              window.__INU_PERF__.drsScale = currentDrsScale;
              window.__INU_PERF__.resolution = director._app.renderer?.resolution ?? baseTargetResolution;
            }
          } else if (currentDrsScale < 1.0 && (!inActiveBattle || emaFrameMs < Math.max(17.5, frameBudgetMs * 1.06))) {
            drsRecoverGoodFrames++;
            if (!inActiveBattle || drsRecoverGoodFrames >= 45) {
              currentDrsScale = 1.0;
              drsRecoverGoodFrames = 0;
              lastDrsChangeMs = frameStart;
              applyRendererResolution(baseTargetResolution);
              if (window.__INU_PERF__) {
                window.__INU_PERF__.drsScale = currentDrsScale;
                window.__INU_PERF__.resolution = director._app.renderer?.resolution ?? baseTargetResolution;
              }
            }
          } else {
            drsRecoverGoodFrames = 0;
          }
        }

        // Smoothly pre-warm recently decoded Spine textures onto GPU (max 2/frame)
        if (!isHeavyFrame && gpuPrewarmQueue.length > 0) {
          drainGpuPrewarmQueue(director._app.renderer, 2);
        }

        const rawDt = Math.max(0, (frameStart - lastTickPerfMs) / 1000);
        const stepDt = Math.min(MAX_STEP_DT, rawDt);
        const luaStart = performance.now();
        if (rawDt > 0.0001) {
          lastTickPerfMs = frameStart;
          stepLuaSimulation(stepDt, false);
        }
        emaLuaMs = emaLuaMs * 0.9 + (performance.now() - luaStart) * 0.1;

        const shakeStage = director._app.stage;
        const camOff = typeof vm.getCameraOffset === 'function' ? vm.getCameraOffset() : null;
        if (camOff && (camOff.x !== 0 || camOff.y !== 0)) {
          shakeStage.position.set(
            Math.max(-80, Math.min(80, -camOff.x)),
            Math.max(-80, Math.min(80, camOff.y))
          );
        } else if (shakeStage.x !== 0 || shakeStage.y !== 0) {
          shakeStage.position.set(0, 0);
        }

        const now = performance.now();
        const baseSyncMs =
          inActiveBattle || (now - lastInteractionMs) < 1500
            ? activeGraphSyncMs
            : idleGraphSyncMs;
        const graphSyncIntervalMs = isHeavyFrame ? baseSyncMs * 1.25 : Math.max(0, baseSyncMs - 2.0);
        const dueForSync = (now - lastGraphSync) >= graphSyncIntervalMs;
        const withinBudget = (now - frameStart) < graphSyncTickBudgetMs || deferredGraphSync;
        let didSyncGraph = false;
        if (dueForSync && withinBudget) {
          deferredGraphSync = false;
          lastGraphSync = now;
          didSyncGraph = true;

          const tGraph0 = performance.now();
          const sceneGraph = vm.getSceneGraph();
          const tGraph1 = performance.now();
          let tTreeMs = 0;
          let tSpineSyncMs = 0;
          let tEditBoxMs = 0;
          let tPruneMs = 0;
          syncState.subtreeRebuilds = 0;
          if (sceneGraph && sceneGraph.nodeId) {
            const sceneName = String(sceneGraph.name || sceneGraph.className || '');
            if (sceneName && !/BootLoading|GameBoot|StartGame|GameLogin/i.test(sceneName)) {
              window.__INU_GAME_ENTERED__ = true;
            }
            const prevInBattle = inActiveBattle;
            inActiveBattle = /battle|fight/i.test(sceneName);
            globalThis.__INU_IN_BATTLE__ = inActiveBattle;
            if (prevInBattle !== inActiveBattle) {
              invalidateSpineVfxState();
              if (inActiveBattle) {
                preloadCommonBattleVfx();
              }
            }
            const stage = director._app.stage;
            let sceneChanged = false;
            if (lastSceneNodeId !== sceneGraph.nodeId) {
              sceneChanged = lastSceneNodeId !== null;
              lastSceneNodeId = sceneGraph.nodeId;
              lastAppliedSceneGraph = null;
            }
            const root = displayById.get(sceneGraph.nodeId);
            const forcePlistResync = plistRebuildPending;
            if (forcePlistResync) plistRebuildPending = false;
            if (forcePlistResync || sceneGraph !== lastAppliedSceneGraph || !root || root.destroyed || root.parent !== stage) {
              const tTree0 = performance.now();
              syncState.spinesDirty = false;
              if (!root || root.destroyed || root.parent !== stage ||
                  (sceneGraph.subtreeOmitted !== true && !root._omittedPlaceholder &&
                   !sameDisplayStructure(root, sceneGraph))) {
                window.cc.renderSceneGraph(sceneGraph, stage, vm);
                syncState.spinesDirty = true;
                syncState.fullRebuilds = (syncState.fullRebuilds || 0) + 1;
              } else {
                try {
                  updatePixiTree(sceneGraph, 0, null, stage, root, syncState);
                } catch (error) {
                  window.cc.renderSceneGraph(sceneGraph, stage, vm);
                  syncState.spinesDirty = true;
                  syncState.errorRebuilds = (syncState.errorRebuilds || 0) + 1;
                  syncState.lastRebuildError = String(error?.message || error);
                  if (!loggedRenderError) {
                    loggedRenderError = true;
                    console.warn('[RenderSceneGraph] Recovered display tree:', error);
                  }
                }
              }
              const tTree1 = performance.now();
              tTreeMs = tTree1 - tTree0;
              lastAppliedSceneGraph = sceneGraph;
              if (syncState.spinesDirty) syncActiveSpines(collectInstalledSpineKeys(stage));
              const tSp1 = performance.now();
              tSpineSyncMs = tSp1 - tTree1;
              syncEditBoxOverlay(sceneGraph, vm);
              tEditBoxMs = performance.now() - tSp1;
            }
            const tPr0 = performance.now();
            if (sceneChanged) {
              pruneUnusedGpuMemory(stage, true, false);
            } else {
              const curBtCount = PIXI.utils?.BaseTextureCache ? Object.keys(PIXI.utils.BaseTextureCache).length : 0;
              const btJump = curBtCount - lastPrunedBtCount;
              const pruneIntervalMs = isIOSDevice ? 10000 : 20000;
              if (btJump >= (isIOSDevice ? 22 : 45) || (now - lastGpuPruneMs) >= pruneIntervalMs) {
                pruneUnusedGpuMemory(stage, btJump >= (isIOSDevice ? 30 : 60), false);
              }
            }
            tPruneMs = performance.now() - tPr0;
            if (window.__INU_PERF__) {
              window.__INU_PERF__.getGraphMs = +(tGraph1 - tGraph0).toFixed(2);
              window.__INU_PERF__.updateTreeMs = +tTreeMs.toFixed(2);
              window.__INU_PERF__.spineSyncMs = +tSpineSyncMs.toFixed(2);
              window.__INU_PERF__.editBoxMs = +tEditBoxMs.toFixed(2);
              window.__INU_PERF__.pruneMs = +tPruneMs.toFixed(2);
              window.__INU_PERF__.subtreeRebuilds = syncState.subtreeRebuilds || 0;
              window.__INU_PERF__.displayCount = displayById.size;
              if (syncState.lastRebuildNode) window.__INU_PERF__.lastRebuildNode = syncState.lastRebuildNode;
            }
            if (scrollPresses.size > 0 || wheelRelease.size > 0) {
              cancelHiddenScrollPresses(vm, stage);
            }
          }
        } else if (dueForSync) {
          deferredGraphSync = true;
        }

        const spineStart = performance.now();
        tickActiveSpines(
          stepDt,
          director._app.stage,
          Number(globalThis.__INU_SCHED_TIME_SCALE__ ?? 1)
        );
        const particleStart = performance.now();
        emaSpineMs = emaSpineMs * 0.9 + (particleStart - spineStart) * 0.1;
        tickActiveParticles(
          stepDt * Number(globalThis.__INU_SCHED_TIME_SCALE__ ?? 1),
          director._app.stage
        );
        const afterParticles = performance.now();
        emaParticleMs = emaParticleMs * 0.9 + (afterParticles - particleStart) * 0.1;
        if (didSyncGraph) {
          emaSyncMs = emaSyncMs * 0.9 + (spineStart - now) * 0.1;
        }
        if (activeRtMasks.size > 0) {
          if (didSyncGraph || !globalThis.__INU_HEAVY_FRAME__ || ((director._rtMaskTick = (director._rtMaskTick || 0) + 1) & 1) === 0) {
            updateActiveRtMasks(director._app.renderer, director._app.stage, didSyncGraph);
          }
        }
        if (window.__INU_PERF__) {
          window.__INU_PERF__.fps = Math.round(1000 / Math.max(1, emaFrameMs));
          window.__INU_PERF__.luaMs = +emaLuaMs.toFixed(2);
          window.__INU_PERF__.syncMs = +emaSyncMs.toFixed(2);
          window.__INU_PERF__.spineMs = +emaSpineMs.toFixed(2);
          window.__INU_PERF__.particleMs = +emaParticleMs.toFixed(2);
          window.__INU_PERF__.fullRebuilds = syncState.fullRebuilds || 0;
          window.__INU_PERF__.errorRebuilds = syncState.errorRebuilds || 0;
          if (syncState.lastRebuildError) window.__INU_PERF__.lastRebuildError = syncState.lastRebuildError;
        }
        if (perfHudEl && (afterParticles - lastPerfHudUpdateMs) >= 350) {
          lastPerfHudUpdateMs = afterParticles;
          const s = getSpineBatchStats();
          perfHudEl.textContent =
            `FPS:${Math.round(1000 / Math.max(1, emaFrameMs))} VM:${globalThis.__INU_LUA_VM__ || 'js'} VFX:${globalThis.__INU_VFX_MODE__} DRS:${currentDrsScale}\n` +
            `lua:${emaLuaMs.toFixed(1)}ms sync:${emaSyncMs.toFixed(1)}ms spine:${emaSpineMs.toFixed(1)}ms pt:${emaParticleMs.toFixed(1)}ms\n` +
            `batches:${s.batches} slots:${s.slots} pool:${s.poolHits}/${s.poolSize} webp:${s.vfxWebpHits} skipUV:${s.skippedUvUploads}`;
        }
      } catch (e) {
        if (!loggedRenderError) {
          loggedRenderError = true;
          globalThis.__INU_REPORT_ERROR__?.("render", e);
          console.warn('[RenderSceneGraph]', e);
        }
      }
    });
  }

}

window.addEventListener('error', (event) => {
  globalThis.__INU_REPORT_ERROR__?.("error", event.error || event.message);
  if (!gameBooted) {
    showError(event.error);
  } else {
    console.error('[RuntimeError]', event.error);
  }
});

window.addEventListener('unhandledrejection', (event) => {
  globalThis.__INU_REPORT_ERROR__?.("rejection", event.reason || event.message);
  event.preventDefault();
  if (!gameBooted) {
    showError(event.reason);
  } else {
    console.error('[RuntimeError]', event.reason);
  }
});

start().catch(showError);
