// Round 28 renderer patch SHA-256 82f52b98a121b7bdb593c719615fe14a151e36cc9ce9cc02e549384070de9ef7
const dataCache = new Map();
const instanceCache = new Map();
const failedPaths = new Set();
const activeSpineContainers = new Set();

let resIndex = null;
let tickerAdded = false;

export function setResIndex(idx) {
  resIndex = idx || null;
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

function ensureTicker() {
  if (tickerAdded) return;
  tickerAdded = true;
  const ticker = window.PIXI && (PIXI.Ticker.shared || PIXI.Ticker.system);
  if (ticker) {
    ticker.add((deltaFrames) => {
      const elapsed = (ticker.deltaMS ?? deltaFrames * 16.66) / 1000;
      const dt = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
      const stage = window.cc?.Director?.getInstance?.()?._app?.stage;
      for (const container of activeSpineContainers) {
        if (!container.destroyed) updateSpineContainer(container, dt, stage);
      }
    });
  }
}

const REGION_INDICES = new Uint16Array([0, 1, 2, 0, 2, 3]);
const FULL_REGION_UVS = new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]);
const isUnlockEffect = (path) => /(?:^|[/\\])effect_ui_dengjikaifang\.skel$/i.test(path);
const isSkillTitleEffect = (path) => /(?:^|[/\\])effect_zitiqieping_ziti\d*\.skel$/i.test(String(path || ''));
const overrideTextureCache = new Map();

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
  return PIXI.Texture.from(canvas);
}

function getAttachmentOverrideTexture(spec, container) {
  if (!spec || spec === '__hide__') return { hidden: true };
  if (spec.startsWith('__vn_text__:')) {
    let tex = overrideTextureCache.get(spec);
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
  if (!tex) {
    const url = `public/res/${resolved}`;
    const bt = PIXI.utils?.BaseTextureCache?.[url] || PIXI.BaseTexture.from(url, {
      alphaMode: PIXI.ALPHA_MODES.PREMULTIPLY_ON_UPLOAD,
    });
    tex = new PIXI.Texture(bt);
    overrideTextureCache.set(resolved, tex);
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
    return dataCache.get(dataKey);
  }

  const promise = (async () => {
    const pageUrls = new Map();
    try {
      const spine = window.spine || window.Spine21?.spine;
      if (!spine) {
        throw new Error('window.spine is not defined (spine21.js missing)');
      }

      const skelUrl = `public/res/${resolvedSkel}`;
      const skelRes = await fetch(skelUrl);
      if (!skelRes.ok) throw new Error(`HTTP ${skelRes.status} fetching ${skelUrl}`);
      const arrayBuffer = await skelRes.arrayBuffer();

      const atlasUrl = `public/res/${resolvedAtlas}`;
      const atlasRes = await fetch(atlasUrl);
      if (!atlasRes.ok) throw new Error(`HTTP ${atlasRes.status} fetching ${atlasUrl}`);
      const atlasText = await atlasRes.text();

      const dir = resolvedAtlas.includes('/')
        ? resolvedAtlas.substring(0, resolvedAtlas.lastIndexOf('/') + 1)
        : '';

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
          const textureUrl = `public/res/${resolvedPage}`;
          pageUrls.set(page, textureUrl);
          page.rendererObject = PIXI.utils?.BaseTextureCache?.[textureUrl] || PIXI.BaseTexture.from(textureUrl, {
            alphaMode: PIXI.ALPHA_MODES.PREMULTIPLY_ON_UPLOAD,
          });
        },
        unload: function () {},
      });

      for (const page of atlas.pages) {
        const bt = page.rendererObject;
        if (bt && !bt.valid) {
          await new Promise((resolve, reject) => {
            const loaded = () => {
              bt.off('error', failed);
              resolve();
            };
            const failed = () => {
              bt.off('loaded', loaded);
              reject(new Error(`Could not load atlas page ${pageUrls.get(page)}`));
            };
            bt.once('loaded', loaded);
            bt.once('error', failed);
          });
        }
        if (!bt?.valid) throw new Error(`Invalid atlas page ${pageUrls.get(page)}`);
        page.width = bt.realWidth || bt.width || page.width;
        page.height = bt.realHeight || bt.height || page.height;
        atlas.updateUVs(page);
      }

      const attachmentLoader = new spine.AtlasAttachmentLoader(atlas);
      const binaryReader = new spine.SkeletonBinary(attachmentLoader);
      const skeletonData = binaryReader.readSkeletonData(arrayBuffer, resolvedSkel);

      const result = { skeletonData, atlas };
      dataCache.set(dataKey, result);
      return result;
    } catch (err) {
      if (!failedPaths.has(dataKey)) {
        failedPaths.add(dataKey);
        console.warn('[Spine] Asset load failed', {
          skeleton: resolvedSkel, atlas: resolvedAtlas, pages: [...pageUrls.values()],
        }, err);
      }
      dataCache.set(dataKey, null);
      return null;
    }
  })();

  dataCache.set(dataKey, promise);
  return promise;
}

export function preloadSpine(skelPath, atlasPathRaw = '') {
  if (!skelPath) return Promise.resolve(null);
  return loadSpineData(skelPath, atlasPathRaw);
}

const SPINE_MESH_INTERVAL = 1 / 60;

function isSpineEffectivelyVisible(container, stage) {
  if (!stage || container.worldVisible === false) return false;
  for (let ancestor = container; ancestor; ancestor = ancestor.parent) {
    if (ancestor.destroyed || ancestor.visible === false || !(ancestor.alpha > 0)) return false;
    if (ancestor === stage) return true;
  }
  return false;
}

function updateSpineContainer(container, dt, stage) {
  if (!isSpineEffectivelyVisible(container, stage)) {
    container._meshAccum = 0;
    container._needsMeshSync = true;
    return;
  }
  const data = container._spineData;
  if (!data || !data.skeleton || !data.state) return;

  const scaledDt = dt * (container._timeScale ?? 1);
  const { skeleton, state } = data;
  state.update(scaledDt);
  state.apply(skeleton);

  const elapsed = container._meshAccum + dt;
  if (!container._needsMeshSync && elapsed < SPINE_MESH_INTERVAL) {
    container._meshAccum = elapsed;
    return;
  }

  skeleton.updateWorldTransform();
  updateSpineMeshes(container, data);
  container._meshAccum = elapsed % SPINE_MESH_INTERVAL;
  container._needsMeshSync = false;
}

function updateSpineMeshes(container, data) {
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
      numVertices = (uvs.length / 2) | 0;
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
      meshContainer.addChild(mesh);
    } else {
      if (mesh.texture !== activeTexture) mesh.texture = activeTexture;

      const posBuffer = mesh.geometry.getBuffer('aVertexPosition');
      if (posBuffer.data.length !== worldVertices.length) {
        posBuffer.data = new Float32Array(worldVertices);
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
    mesh.tint = (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255);
    const additive = slot.data.additiveBlending && !isUnlockEffect(container._spinePath);
    mesh.blendMode = additive ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
    mesh.visible = true;

    activeMeshCount++;
  }

  for (let j = activeMeshCount; j < meshContainer.children.length; j++) {
    meshContainer.children[j].visible = false;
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
  const loop = node.loop == null ? true : Boolean(node.loop);
  const timeScale = Number(node.timeScale ?? 1);
  const attachmentTextures = node.attachmentTextures || null;
  const mixes = node.mixes || null;
  const existing = instanceCache.get(key);
  if (existing && !existing.destroyed &&
      existing._spinePath === skelPath && existing._spineAtlas === atlasPath) {
    existing._timeScale = Number.isFinite(timeScale) ? timeScale : 1;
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
    if (existing._requestedSkin !== skin || existing._requestedAnim !== anim ||
        existing._requestedLoop !== loop || existing._requestedRevision !== revision) {
      existing._requestedSkin = skin;
      existing._requestedAnim = anim;
      existing._requestedLoop = loop;
      existing._requestedRevision = revision;
      existing._needsMeshSync = true;
      applyRequestedAnimation(existing);
    }
    activeSpineContainers.add(existing);
    return existing;
  }
  if (existing) destroySpineInstance(key, existing);

  const container = new PIXI.Container();
  container._spineKey = key;
  container._isSpineContainer = true;
  container._spinePath = skelPath;
  container._spineAtlas = atlasPath;
  container._timeScale = Number.isFinite(timeScale) ? timeScale : 1;
  container._attachmentTextures = attachmentTextures ? { ...attachmentTextures } : null;
  container._mixes = mixes ? { ...mixes } : null;
  container._requestedSkin = skin;
  container._requestedRevision = revision;
  container._requestedAnim = anim;
  container._requestedLoop = loop;
  container._meshAccum = 0;
  container._needsMeshSync = true;
  container.visible = node.visible !== false;
  instanceCache.set(key, container);
  activeSpineContainers.add(container);

  loadSpineData(skelPath, atlasPath).then((spineData) => {
    if (!spineData || !spineData.skeletonData) {
      if (!container.destroyed && instanceCache.get(key) === container) {
        container._spineFailed = true;
      }
      return;
    }
    if (container.destroyed || instanceCache.get(key) !== container) {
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
      currentAnim: null,
      currentLoop: null,
    };

    applySpineMixes(container);
    applyRequestedAnimation(container);
    container._needsMeshSync = true;
    console.log(`[Spine] loaded ${skelPath} anim=${container._spineData.currentAnim}`);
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
    state.setAnimationByName(0, anim, loop);
    data.currentAnim = anim;
    data.currentLoop = loop;
    data.currentRevision = revision;
  }
}

function destroySpineInstance(key, container) {
  instanceCache.delete(key);
  activeSpineContainers.delete(container);
  if (!container.destroyed) container.destroy({ children: true });
}

export function syncActiveSpines(activeIds) {
  const activeSet = new Set(activeIds || []);
  const prune = instanceCache.size > 48;
  for (const [key, container] of instanceCache) {
    if (!activeSet.has(key)) {
      if (prune) {
        destroySpineInstance(key, container);
      } else {
        container.visible = false;
        activeSpineContainers.delete(container);
      }
    }
  }
}

export function mountLoadingSpine(canvasEl) {
  if (!canvasEl || !window.PIXI) return null;
  const spine = window.spine || window.Spine21?.spine;
  if (!spine) return null;

  let destroyed = false;
  let app = null;
  const localTextures = [];

  try {
    app = new PIXI.Application({
      view: canvasEl,
      width: 340,
      height: 190,
      backgroundAlpha: 0,
      antialias: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
    });
  } catch {
    return null;
  }

  (async () => {
    try {
      const [skelRes, atlasRes] = await Promise.all([
        fetch('public/res/animation/effect_ui_loading.skel'),
        fetch('public/res/animation/effect_ui_loading.atlas'),
      ]);
      if (!skelRes.ok || !atlasRes.ok || destroyed) return;
      const [arrayBuffer, atlasText] = await Promise.all([
        skelRes.arrayBuffer(),
        atlasRes.text(),
      ]);
      if (destroyed) return;

      const atlas = new spine.Atlas(atlasText, {
        load(page, line) {
          const pageName = line.trim().replace(/\\/g, '/');
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = `public/res/animation/${pageName}`;
          const bt = new PIXI.BaseTexture(img, {
            alphaMode: PIXI.ALPHA_MODES.PREMULTIPLY_ON_UPLOAD,
          });
          localTextures.push(bt);
          page.rendererObject = bt;
        },
        unload() {},
      });

      for (const page of atlas.pages) {
        const bt = page.rendererObject;
        if (bt && !bt.valid) {
          await new Promise((resolve, reject) => {
            bt.once('loaded', resolve);
            bt.once('error', reject);
          });
        }
        if (destroyed) return;
        page.width = bt.realWidth || bt.width || page.width;
        page.height = bt.realHeight || bt.height || page.height;
        atlas.updateUVs(page);
      }

      const attachmentLoader = new spine.AtlasAttachmentLoader(atlas);
      const binaryReader = new spine.SkeletonBinary(attachmentLoader);
      const skeletonData = binaryReader.readSkeletonData(arrayBuffer, 'animation/effect_ui_loading.skel');
      if (destroyed) return;

      const skeleton = new spine.Skeleton(skeletonData);
      const stateData = new spine.AnimationStateData(skeletonData);
      const state = new spine.AnimationState(stateData);
      const container = new PIXI.Container();
      const meshContainer = new PIXI.Container();
      meshContainer.scale.set(1, -1);
      container.addChild(meshContainer);
      container.position.set(170, 128);
      app.stage.addChild(container);

      container._spinePath = 'animation/effect_ui_loading.skel';
      container._timeScale = 1;
      container._meshAccum = 0;
      container._needsMeshSync = true;
      container._spineData = { skeleton, state, meshContainer, skeletonData };

      const anim = skeletonData.animations?.[0]?.name;
      if (anim) state.setAnimationByName(0, anim, true);

      app.ticker.add(() => {
        if (destroyed) return;
        const dt = Math.min(0.05, (app.ticker.deltaMS || 16.66) / 1000);
        updateSpineContainer(container, dt, app.stage);
      });
    } catch {
      // ignore fallback
    }
  })();

  return () => {
    destroyed = true;
    for (const bt of localTextures) {
      try { bt.destroy(); } catch {}
    }
    try {
      app?.destroy(false, { children: true, texture: true, baseTexture: true });
    } catch {}
  };
}

if (typeof window !== 'undefined') {
  window.__INU_MOUNT_LOADING_SPINE__ = mountLoadingSpine;
}
