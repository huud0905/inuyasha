// Round 28f host patch SHA-256 41aeb715dfebbf3345b1133fdf40d832b031eaeb9ae0d86880a36cec69efc0de
// Round 28d host patch SHA-256 add4764065569570a876f0c1f20afbfb81b2a6944194a65342c35ebd913ed570
// round25 font renderer and scrolling
export function installHostExtensions(vm) {
  if (!vm?.L || !vm?.f) throw new Error('installHostExtensions requires a LuaVMHost');

  vm.resIndex = vm.resIndex || { byName: {}, sizes: {} };

  const { lua, to_luastring, to_jsstring } = vm.f;
  const L = vm.L;
  const str = (value) => to_luastring(String(value));
  let tickErrorLogged = false;

  const pushGlobalCall = (name, args, results = 0) => {
    const top = lua.lua_gettop(L);
    try {
      lua.lua_getglobal(L, str(name));
      if (!lua.lua_isfunction(L, -1)) return null;
      for (const arg of args) {
        if (typeof arg === 'number') lua.lua_pushnumber(L, arg);
        else if (arg === null || arg === undefined) lua.lua_pushnil(L);
        else lua.lua_pushstring(L, str(arg));
      }
      const status = lua.lua_pcall(L, args.length, results, 0);
      if (status !== lua.LUA_OK) {
        const message = lua.lua_tostring(L, -1);
        throw new Error(message ? to_jsstring(message) : `${name} failed`);
      }
      if (!results) return true;
      const raw = lua.lua_tostring(L, -1);
      return raw ? to_jsstring(raw) : null;
    } finally {
      lua.lua_settop(L, top);
    }
  };

  vm.setResIndex = (idx) => { vm.resIndex = idx || { byName: {}, sizes: {} }; };
  vm.tick = (dt) => {
    try { pushGlobalCall('__host_tick', [Number(dt) || 0], 0); }
    catch (error) {
      if (!tickErrorLogged) { tickErrorLogged = true; console.warn('[LuaHostExtensions] tick failed:', error); globalThis.__INU_REPORT_ERROR__?.('tick', error); }
    }
  };
  vm.dispatchTouch = (nodeId, phase, cocosX, cocosY) => {
    const phases = { began: 0, moved: 1, ended: 2, canceled: 3 };
    const phaseNum = Number.isInteger(phase) ? phase : phases[phase];
    if (phaseNum === undefined) return false;
    const top = lua.lua_gettop(L);
    try {
      pushGlobalCall('__host_dispatch_touch', [Number(nodeId) || 0, phaseNum, Number(cocosX) || 0, Number(cocosY) || 0], 1);
      return !!lua.lua_toboolean(L, -1);
    } catch (error) {
      console.warn('[LuaHostExtensions] touch dispatch failed:', error);
      return false;
    } finally {
      lua.lua_settop(L, top);
    }
  };
  vm.dispatchPointer = (pointerId, phase, cocosX, cocosY) => {
    const phases = { began: 0, moved: 1, ended: 2, canceled: 3 };
    const phaseNum = Number.isInteger(phase) ? phase : phases[phase];
    if (phaseNum === undefined) return false;
    const top = lua.lua_gettop(L);
    try {
      pushGlobalCall('__host_dispatch_pointer', [Number(pointerId) || 0, phaseNum, Number(cocosX) || 0, Number(cocosY) || 0], 1);
      return !!lua.lua_toboolean(L, -1);
    } catch (error) {
      console.warn('[LuaHostExtensions] pointer dispatch failed:', error);
      return false;
    } finally {
      lua.lua_settop(L, top);
    }
  };
  const scrollCall = (name, args) => {
    try {
      const raw = pushGlobalCall(name, args, 1);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      console.warn('[Scroll]', error);
      return null;
    }
  };
  vm.scrollBy = (nodeId, dx, dy) =>
    scrollCall('__host_scroll_by', [nodeId, dx, dy]);
  vm.sliderRelease = (nodeId) =>
    scrollCall('__host_slider_release', [nodeId]);
  vm.pageviewStep = (nodeId, delta) =>
    scrollCall('__host_pageview_step', [nodeId, delta]);
  vm.setEditBoxText = (nodeId, text, phase) => {
    try {
      const args = phase
        ? [Number(nodeId) || 0, String(text ?? ''), String(phase)]
        : [Number(nodeId) || 0, String(text ?? '')];
      pushGlobalCall('__host_set_editbox_text', args, 0);
    }
    catch (error) { console.warn('[LuaHostExtensions] edit box update failed:', error); }
  };
  const slowGetSceneGraph = () => {
    try {
      const jsonText = pushGlobalCall('__host_get_scene_graph_json', [], 1);
      return JSON.parse(jsonText || '{}');
    } catch (error) {
      console.warn('[LuaHostExtensions] scene graph read failed:', error);
      return {};
    }
  };

  // Cache Lua strings: allocating and encoding these for every node is costly.
  const K = {};
  for (const key of [
    '__host_running_scene', '__host_round27_occluded_children', '_nodeId', '_dirtyRev', '__cname', '_className', '_x', '_y',
    '_w', '_h', '_sx', '_sy', '_r', '_o', '_v', '_z', '_orderOfArrival', '_ax', '_ay',
    '_ignoreAnchor', '_c', 'r', 'g', 'b', 'a', '_texture', '_bgImage',
    '_flipX', '_flipY', '_percent', '_text', '_titleText', '_fontSize',
    '_dimW', '_dimH', '_hAlign', '_fontColor',
    '_skelPath', '_atlasPath', '_curAnim', '_interactive', '_hasTouchListener',
    '_touchFn', '_tapFn', '_clickFn', '_isEditBox', '_placeholder', '_inputFlag',
    '_stencil', '_alphaThreshold', '_parallaxRatio', '_parallaxOffset',
    'x', 'y', '_children', '_progressType', '_reverseDirection',
    '_barChangeRate', '_midpoint', '_loop', '_fontName', '_outlineColor',
    '_outlineSize', '_shadowColor', '_shadowOffset', '_shadowBlur',
    '_tableContainer', '_innerContainer', '_tableDirection', '_direction',
    '_touchEnabled', '_pages', 'mContainerNode', 'mIsVertical', 'mTouchEnabled',
    'mItemInfos', 'mItemCount', 'mSelItemOnMiddle', 'pos',
    '_clipping', '_clippingEnabled', '_clipRect', 'width', 'height',
    '_skin', '_spineRevision', '_animTime', '_isGray', '_shaderMode', '_blendMode', '_spineSetupPoseRev', '_spineSetupPoseMode',
    '_richRuns', '_richSummary', 'mTitleLabel',
    '_rendererScaleX', '_rendererScaleY', '_rendererOpacity',
    '_rotSkewY', '_timeScale', '_inverted', '_eventListeners', 'swallow',
    '_cascadeOpacity', '_charMapFile', '_charMapW', '_charMapH', '_charMapStart', '_attachmentTextures',
    '_mixes', '_capInsets', '_textureRect', '__host_default_camera',
    '_drawOps', '_drawRev', 'kind', 'x1', 'y1', 'x2', 'y2', 'w', 'rgb', 'rad', 'pts', 'closed',
    'fc', 'fa', 'bw', 'bc', 'ba', 'ang', 'lineToCenter', 'sx', 'sy', 'solid',
    '_isParticle', '_particleRev', '_particlePlist', '_particlePreset', '_particleTex',
    '_particleActive', '_particleResetCount', '_totalParticles', '_emissionRate', '_duration',
    '_emitterMode', '_positionType', '_autoRemoveOnFinish', '_sourcePos', '_posVar', '_gravity',
    '_speed', '_speedVar', '_radialAccel', '_radialAccelVar', '_tangentialAccel', '_tangentialAccelVar',
    '_angle', '_angleVar', '_startSpin', '_startSpinVar', '_endSpin', '_endSpinVar',
    '_life', '_lifeVar', '_startSize', '_startSizeVar', '_endSize', '_endSizeVar',
    '_startColor', '_startColorVar', '_endColor', '_endColorVar',
    '_startRadius', '_startRadiusVar', '_endRadius', '_endRadiusVar',
    '_rotatePerSecond', '_rotatePerSecondVar', '_blendAdditive'
  ]) K[key] = str(key);

  const KRef = {};
  const lauxlib = vm.f?.lauxlib;
  const registryIndex = lua.LUA_REGISTRYINDEX;
  const useKeyRefs = typeof lauxlib?.luaL_ref === 'function' && registryIndex !== undefined;
  if (useKeyRefs) {
    const top = lua.lua_gettop(L);
    try {
      if (!lua.lua_checkstack(L, 1)) throw new Error('Lua stack exhausted');
      for (const key of Object.keys(K)) {
        lua.lua_pushstring(L, K[key]);
        KRef[key] = lauxlib.luaL_ref(L, registryIndex);
      }
      if (lua.lua_gettop(L) !== top) throw new Error('Unbalanced graph key references');
    } finally {
      lua.lua_settop(L, top);
    }
  }

  // Round 23c: gate optional scene fields and reuse Lua tick snapshots.
  const graphRawGet = (index, key) => {
    if (useKeyRefs) {
      lua.lua_rawgeti(L, registryIndex, KRef[key]);
    } else {
      lua.lua_pushstring(L, K[key]);
    }
    return lua.lua_rawget(L, index);
  };
  const graphPop = () => lua.lua_pop(L, 1);
  const graphNumber = (index, fallback) => {
    // Fengari returns false on failed conversion, including nil and booleans.
    const value = lua.lua_tonumberx(L, index);
    if (value === false) return fallback;
    return Number.isFinite(value) ? value : 0;
  };
  const graphTruthy = (index, type) => type !== lua.LUA_TNIL &&
    !(type === lua.LUA_TBOOLEAN && !lua.lua_toboolean(L, index));
  const graphString = (index, type) => {
    if (type === lua.LUA_TSTRING) return to_jsstring(lua.lua_tostring(L, index));
    if (type === lua.LUA_TNUMBER) {
      const value = lua.lua_isinteger(L, index)
        ? lua.lua_tointeger(L, index) : lua.lua_tonumber(L, index);
      return String(value);
    }
    if (type === lua.LUA_TBOOLEAN) return lua.lua_toboolean(L, index) ? 'true' : 'false';
    // Avoid throwing and triggering catastrophic slowGetSceneGraph() JSON fallback on rare non-primitive values.
    return '';
  };
  const graphClassFlags = new Map();
  const graphSubtreeCache = new Map();
  let cachedRootSceneId = 0;
  const graphReadNode = (index, depth, parallaxParentPos, omitted = false, dynamicFlagOut = null) => {
    if (depth > 32 || lua.lua_type(L, index) !== lua.LUA_TTABLE) return null;
    if (!lua.lua_checkstack(L, 16)) throw new Error('Lua stack exhausted');
    const node = lua.lua_absindex(L, index);
    const numberField = (key, fallback) => {
      graphRawGet(node, key);
      const value = graphNumber(-1, fallback);
      graphPop();
      return value;
    };
    const trueField = (key) => {
      const type = graphRawGet(node, key);
      const value = type === lua.LUA_TBOOLEAN && !!lua.lua_toboolean(L, -1);
      graphPop();
      return value;
    };
    const nonNilField = (key) => {
      const type = graphRawGet(node, key);
      graphPop();
      return type !== lua.LUA_TNIL;
    };
    const optionalString = (item, property, key) => {
      const type = graphRawGet(node, key);
      if (graphTruthy(-1, type)) item[property] = graphString(-1, type);
      graphPop();
    };
    const optionalNumber = (item, property, key) => {
      const type = graphRawGet(node, key);
      if (type === lua.LUA_TNUMBER || type === lua.LUA_TSTRING) {
        const value = graphNumber(-1, null);
        if (value !== null) item[property] = value;
      }
      graphPop();
    };

    const nodeId = numberField('_nodeId', 0);
    const dirtyRev = numberField('_dirtyRev', 0);
    const visibilityType = graphRawGet(node, '_v');
    const visible = !(visibilityType === lua.LUA_TBOOLEAN && !lua.lua_toboolean(L, -1));
    graphPop();

    // Fast-path subtree cache check BEFORE reading string fields (_className / __cname) across Wasm FFI
    if (!omitted && depth >= 1 && parallaxParentPos === null && dirtyRev > 0 && nodeId > 0) {
      const cached = graphSubtreeCache.get(nodeId);
      if (cached && cached.rev === dirtyRev && cached.visible === visible && cached.omitted === false) {
        return cached.item;
      }
    }

    const baseType = graphRawGet(node, '_className');
    const baseClass = graphTruthy(-1, baseType) ? graphString(-1, baseType) : 'Node';
    graphPop();
    const nameType = graphRawGet(node, '__cname');
    const className = graphTruthy(-1, nameType) ? graphString(-1, nameType) : baseClass;
    graphPop();

    const isDynamicNode =
      baseClass === 'cc.ParallaxNode' ||
      parallaxParentPos !== null;
    if (isDynamicNode && dynamicFlagOut) dynamicFlagOut.dynamic = true;

    const zOrder = numberField('_z', 0);
    const orderOfArrival = numberField('_orderOfArrival', 0);
    if (!visible || omitted) {
      const stub = { nodeId, className, baseClass, zOrder, localZOrder: zOrder,
        orderOfArrival, visible: false, subtreeOmitted: true, children: [] };
      optionalString(stub, 'skelPath', '_skelPath');
      if (!omitted && depth >= 1 && !isDynamicNode && dirtyRev > 0 && nodeId > 0) {
        graphSubtreeCache.set(nodeId, { rev: dirtyRev, visible, omitted: false, item: stub });
      }
      return stub;
    }

    const hasTouchListener = trueField('_hasTouchListener');
    const hasButtonCallback = nonNilField('_touchFn') || nonNilField('_tapFn') || nonNilField('_clickFn');
    let swallowsTouches = false;
    if (hasTouchListener) {
      graphRawGet(node, '_eventListeners');
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const lst = lua.lua_absindex(L, -1);
        for (let i = 1; ; i++) {
          lua.lua_rawgeti(L, lst, i);
          if (lua.lua_type(L, -1) === lua.LUA_TNIL) {
            graphPop();
            break;
          }
          if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
            const elemIdx = lua.lua_absindex(L, -1);
            graphRawGet(elemIdx, 'swallow');
            if (lua.lua_toboolean(L, -1)) swallowsTouches = true;
            graphPop();
          }
          graphPop();
          if (swallowsTouches) break;
        }
      }
      graphPop();
    }

    const item = {
      nodeId,
      className, baseClass,
      x: numberField('_x', 0), y: numberField('_y', 0),
      w: numberField('_w', 0), h: numberField('_h', 0),
      scaleX: numberField('_sx', 1), scaleY: numberField('_sy', 1),
      rotation: numberField('_r', 0), opacity: numberField('_o', 255),
      rotationSkewY: numberField('_rotSkewY', 0),
      timeScale: numberField('_timeScale', 1),
      inverted: trueField('_inverted'),
      cascadeOpacity: trueField('_cascadeOpacity'),
      hasTouchListener,
      hasButtonCallback,
      swallowsTouches,
      visible, zOrder, localZOrder: zOrder, orderOfArrival,
      anchorX: numberField('_ax', 0.5), anchorY: numberField('_ay', 0.5),
      ignoreAnchor: trueField('_ignoreAnchor'),
      flipX: trueField('_flipX'), flipY: trueField('_flipY'),
      interactive: trueField('_interactive') || hasTouchListener || hasButtonCallback,
      isEditBox: trueField('_isEditBox'),
      clipping: baseClass === 'ccui.ListView'
        ? !nonNilField('_clipping') || trueField('_clipping')
        : trueField('_clipping') || trueField('_clippingEnabled'),
      gray: trueField('_isGray'),
      children: []
    };

    optionalString(item, 'shaderMode', '_shaderMode');
    if (item.shaderMode === 'gray') item.gray = true;
    optionalString(item, 'blendMode', '_blendMode');

    graphRawGet(node, '_c');
    if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
      const color = lua.lua_absindex(L, -1);
      item.color = {};
      for (const channel of ['r', 'g', 'b', 'a']) {
        graphRawGet(color, channel);
        item.color[channel] = graphNumber(-1, 255);
        graphPop();
      }
    }
    graphPop();

    let flags = graphClassFlags.get(baseClass);
    if (!flags) {
      flags = {
        progress: /progresstimer|loadingbar|slider/i.test(baseClass),
        clipping: /clipping|layout|scrollview|listview|pageview|tableview/i.test(baseClass),
      };
      graphClassFlags.set(baseClass, flags);
    }

    optionalString(item, 'texture', '_texture');
    optionalString(item, 'bgImage', '_bgImage');
    if (baseClass === 'ccui.RichText' && nonNilField('_richRuns')) {
      optionalString(item, 'richSummary', '_richSummary');
    } else {
      optionalString(item, 'text', '_text');
      if (!nonNilField('mTitleLabel')) optionalString(item, 'titleText', '_titleText');
    }
    optionalNumber(item, 'rendererScaleX', '_rendererScaleX');
    optionalNumber(item, 'rendererScaleY', '_rendererScaleY');
    optionalNumber(item, 'rendererOpacity', '_rendererOpacity');
    graphRawGet(node, '_capInsets');
    if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
      const ciIdx = lua.lua_absindex(L, -1);
      graphRawGet(ciIdx, 'x'); const ciX = graphNumber(-1, 0); graphPop();
      graphRawGet(ciIdx, 'y'); const ciY = graphNumber(-1, 0); graphPop();
      graphRawGet(ciIdx, 'width'); const ciW = graphNumber(-1, 0); graphPop();
      graphRawGet(ciIdx, 'height'); const ciH = graphNumber(-1, 0); graphPop();
      if (ciW > 0 && ciH > 0) {
        item.capInsets = { x: ciX, y: ciY, width: ciW, height: ciH };
      }
    }
    graphPop();
    graphRawGet(node, '_textureRect');
    if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
      const trIdx = lua.lua_absindex(L, -1);
      graphRawGet(trIdx, 'x'); const trX = graphNumber(-1, 0); graphPop();
      graphRawGet(trIdx, 'y'); const trY = graphNumber(-1, 0); graphPop();
      graphRawGet(trIdx, 'width'); const trW = graphNumber(-1, 0); graphPop();
      graphRawGet(trIdx, 'height'); const trH = graphNumber(-1, 0); graphPop();
      // Xuất cả khi width/height = 0 để renderer ẩn sprite
      item.textureRect = { x: trX, y: trY, width: trW, height: trH };
    }
    graphPop();
    optionalString(item, 'skelPath', '_skelPath');
    if (item.skelPath || baseClass === 'sp.SkeletonAnimation') {
      optionalString(item, 'atlasPath', '_atlasPath');
      optionalString(item, 'anim', '_curAnim');
      optionalString(item, 'skin', '_skin');
      optionalNumber(item, 'spineRevision', '_spineRevision');
      optionalNumber(item, 'animTime', '_animTime');
      optionalNumber(item, 'setupPoseRev', '_spineSetupPoseRev');
      optionalString(item, 'setupPoseMode', '_spineSetupPoseMode');
      item.loop = trueField('_loop');
      graphRawGet(node, '_attachmentTextures');
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const attIdx = lua.lua_absindex(L, -1);
        const attMap = {};
        let hasAtt = false;
        lua.lua_pushnil(L);
        while (lua.lua_next(L, attIdx) !== 0) {
          if (lua.lua_type(L, -2) === lua.LUA_TSTRING && lua.lua_type(L, -1) === lua.LUA_TSTRING) {
            attMap[to_jsstring(lua.lua_tostring(L, -2))] = to_jsstring(lua.lua_tostring(L, -1));
            hasAtt = true;
          }
          graphPop();
        }
        if (hasAtt) item.attachmentTextures = attMap;
      }
      graphPop();
      graphRawGet(node, '_mixes');
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const mixIdx = lua.lua_absindex(L, -1);
        const mixMap = {};
        let hasMix = false;
        lua.lua_pushnil(L);
        while (lua.lua_next(L, mixIdx) !== 0) {
          if (lua.lua_type(L, -2) === lua.LUA_TSTRING && lua.lua_type(L, -1) === lua.LUA_TNUMBER) {
            mixMap[to_jsstring(lua.lua_tostring(L, -2))] = lua.lua_tonumber(L, -1);
            hasMix = true;
          }
          graphPop();
        }
        if (hasMix) item.mixes = mixMap;
      }
      graphPop();
    }
    if (baseClass === 'cc.DrawNode' || nonNilField('_drawOps')) {
      item.drawRev = numberField('_drawRev', 0);
      graphRawGet(node, '_drawOps');
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const opsIdx = lua.lua_absindex(L, -1);
        const ops = [];
        const readOpNum = (tblIdx, key, def) => {
          graphRawGet(tblIdx, key);
          const v = graphNumber(-1, def);
          graphPop();
          return v;
        };
        const readOpBool = (tblIdx, key) => {
          const t = graphRawGet(tblIdx, key);
          const v = t === lua.LUA_TBOOLEAN && !!lua.lua_toboolean(L, -1);
          graphPop();
          return v;
        };
        for (let i = 1; ; i++) {
          lua.lua_rawgeti(L, opsIdx, i);
          if (lua.lua_type(L, -1) === lua.LUA_TNIL) {
            graphPop();
            break;
          }
          if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
            const opIdx = lua.lua_absindex(L, -1);
            const kType = graphRawGet(opIdx, 'kind');
            const kind = graphTruthy(-1, kType) ? graphString(-1, kType) : '';
            graphPop();
            if (kind === 'line' || kind === 'segment' || kind === 'rect' || kind === 'solidRect') {
              ops.push({
                kind,
                x1: readOpNum(opIdx, 'x1', 0),
                y1: readOpNum(opIdx, 'y1', 0),
                x2: readOpNum(opIdx, 'x2', 0),
                y2: readOpNum(opIdx, 'y2', 0),
                w: readOpNum(opIdx, 'w', 2),
                rgb: readOpNum(opIdx, 'rgb', 0xffffff),
                a: readOpNum(opIdx, 'a', 1),
              });
            } else if (kind === 'dot') {
              ops.push({
                kind,
                x: readOpNum(opIdx, 'x', 0),
                y: readOpNum(opIdx, 'y', 0),
                rad: readOpNum(opIdx, 'rad', 2),
                rgb: readOpNum(opIdx, 'rgb', 0xffffff),
                a: readOpNum(opIdx, 'a', 1),
              });
            } else if (kind === 'circle') {
              ops.push({
                kind,
                x: readOpNum(opIdx, 'x', 0),
                y: readOpNum(opIdx, 'y', 0),
                rad: readOpNum(opIdx, 'rad', 4),
                ang: readOpNum(opIdx, 'ang', 0),
                lineToCenter: readOpBool(opIdx, 'lineToCenter'),
                sx: readOpNum(opIdx, 'sx', 1),
                sy: readOpNum(opIdx, 'sy', 1),
                w: readOpNum(opIdx, 'w', 2),
                rgb: readOpNum(opIdx, 'rgb', 0xffffff),
                a: readOpNum(opIdx, 'a', 1),
                solid: readOpBool(opIdx, 'solid'),
              });
            } else if (kind === 'poly') {
              const pts = [];
              graphRawGet(opIdx, 'pts');
              if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
                const ptsIdx = lua.lua_absindex(L, -1);
                for (let j = 1; ; j++) {
                  lua.lua_rawgeti(L, ptsIdx, j);
                  if (lua.lua_type(L, -1) === lua.LUA_TNIL) {
                    graphPop();
                    break;
                  }
                  pts.push(graphNumber(-1, 0));
                  graphPop();
                }
              }
              graphPop();
              ops.push({
                kind,
                pts,
                closed: readOpBool(opIdx, 'closed'),
                fc: readOpNum(opIdx, 'fc', 0),
                fa: readOpNum(opIdx, 'fa', 0),
                bw: readOpNum(opIdx, 'bw', 0),
                bc: readOpNum(opIdx, 'bc', 0),
                ba: readOpNum(opIdx, 'ba', 0),
              });
            }
          }
          graphPop();
        }
        item.drawOps = ops;
      }
      graphPop();
    }
    if (trueField('_isParticle')) {
      item.isParticle = true;
      item.particleRev = numberField('_particleRev', 0);
      const p = {
        active: !nonNilField('_particleActive') || trueField('_particleActive'),
        resetCount: numberField('_particleResetCount', 0),
      };
      optionalString(p, 'plist', '_particlePlist');
      optionalString(p, 'preset', '_particlePreset');
      optionalString(p, 'texture', '_particleTex');
      if (nonNilField('_blendAdditive')) p.blendAdditive = trueField('_blendAdditive');
      if (nonNilField('_autoRemoveOnFinish')) p.autoRemoveOnFinish = trueField('_autoRemoveOnFinish');
      for (const [prop, key] of [
        ['totalParticles', '_totalParticles'],
        ['emissionRate', '_emissionRate'],
        ['duration', '_duration'],
        ['emitterMode', '_emitterMode'],
        ['positionType', '_positionType'],
        ['speed', '_speed'],
        ['speedVar', '_speedVar'],
        ['radialAccel', '_radialAccel'],
        ['radialAccelVar', '_radialAccelVar'],
        ['tangentialAccel', '_tangentialAccel'],
        ['tangentialAccelVar', '_tangentialAccelVar'],
        ['angle', '_angle'],
        ['angleVar', '_angleVar'],
        ['startSpin', '_startSpin'],
        ['startSpinVar', '_startSpinVar'],
        ['endSpin', '_endSpin'],
        ['endSpinVar', '_endSpinVar'],
        ['life', '_life'],
        ['lifeVar', '_lifeVar'],
        ['startSize', '_startSize'],
        ['startSizeVar', '_startSizeVar'],
        ['endSize', '_endSize'],
        ['endSizeVar', '_endSizeVar'],
        ['startRadius', '_startRadius'],
        ['startRadiusVar', '_startRadiusVar'],
        ['endRadius', '_endRadius'],
        ['endRadiusVar', '_endRadiusVar'],
        ['rotatePerSecond', '_rotatePerSecond'],
        ['rotatePerSecondVar', '_rotatePerSecondVar'],
      ]) {
        optionalNumber(p, prop, key);
      }
      for (const [prop, key] of [['sourcePos', '_sourcePos'], ['posVar', '_posVar'], ['gravity', '_gravity']]) {
        graphRawGet(node, key);
        if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
          const ptIdx = lua.lua_absindex(L, -1);
          graphRawGet(ptIdx, 'x'); const px = graphNumber(-1, 0); graphPop();
          graphRawGet(ptIdx, 'y'); const py = graphNumber(-1, 0); graphPop();
          p[prop] = { x: px, y: py };
        }
        graphPop();
      }
      for (const [prop, key] of [
        ['startColor', '_startColor'], ['startColorVar', '_startColorVar'],
        ['endColor', '_endColor'], ['endColorVar', '_endColorVar'],
      ]) {
        graphRawGet(node, key);
        if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
          const cIdx = lua.lua_absindex(L, -1);
          const col = {};
          for (const ch of ['r', 'g', 'b', 'a']) {
            graphRawGet(cIdx, ch);
            col[ch] = graphNumber(-1, ch === 'a' ? 1 : 0);
            graphPop();
          }
          p[prop] = col;
        }
        graphPop();
      }
      item.particle = p;
    }
    optionalString(item, 'charMapFile', '_charMapFile');
    if (item.charMapFile) {
      optionalNumber(item, 'charMapW', '_charMapW');
      optionalNumber(item, 'charMapH', '_charMapH');
      optionalNumber(item, 'charMapStart', '_charMapStart');
    }
    if (item.text !== undefined || item.titleText !== undefined || item.isEditBox) {
      optionalString(item, 'fontName', '_fontName');
      optionalNumber(item, 'outlineSize', '_outlineSize');
      optionalNumber(item, 'shadowBlur', '_shadowBlur');
      for (const [property, key, channels, defaults] of [
        ['outlineColor', '_outlineColor', ['r', 'g', 'b', 'a'], [0, 0, 0, 255]],
        ['shadowColor', '_shadowColor', ['r', 'g', 'b', 'a'], [0, 0, 0, 255]],
        ['shadowOffset', '_shadowOffset', ['x', 'y'], [2, -2]],
      ]) {
        graphRawGet(node, key);
        if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
          const record = lua.lua_absindex(L, -1);
          item[property] = {};
          for (let i = 0; i < channels.length; i++) {
            graphRawGet(record, channels[i]);
            item[property][channels[i]] = graphNumber(-1, defaults[i]);
            graphPop();
          }
        }
        graphPop();
      }
      optionalNumber(item, 'fontSize', '_fontSize');
      optionalNumber(item, 'dimW', '_dimW');
      optionalNumber(item, 'dimH', '_dimH');
      optionalNumber(item, 'hAlign', '_hAlign');
    }
    if (item.isEditBox) {
      optionalString(item, 'placeholder', '_placeholder');
      optionalNumber(item, 'inputFlag', '_inputFlag');
      optionalNumber(item, 'inputMode', '_inputMode');
      optionalNumber(item, 'maxLength', '_maxLength');
    }
    if (item.isEditBox) {
      graphRawGet(node, '_fontColor');
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const color = lua.lua_absindex(L, -1);
        item.fontColor = {};
        for (const channel of ['r', 'g', 'b']) {
          graphRawGet(color, channel);
          const value = graphNumber(-1, null);
          if (value !== null) item.fontColor[channel] = value;
          graphPop();
        }
      }
      graphPop();
    }

    if (item.clipping && baseClass === 'ccui.PageView') {
      item.scrollKind = 'pageview';
      item.scrollContainerId = item.nodeId;
      item.scrollAxisMask = nonNilField('_touchEnabled') && !trueField('_touchEnabled') ? 0 : 2;
      graphRawGet(node, '_pages');
      item.scrollOverflow = lua.lua_type(L, -1) === lua.LUA_TTABLE && lua.lua_rawlen(L, -1) > 1;
      graphPop();
    }
    if (item.clipping && /scrollview|listview|tableview/i.test(baseClass)) {
      const isTable = baseClass === 'cc.TableView';
      let containerKey = isTable ? '_tableContainer' : '_innerContainer';
      let slider = false;
      if (!isTable) {
        slider = nonNilField('mContainerNode') && className === 'SliderTableView';
        if (slider) containerKey = 'mContainerNode';
      }
      graphRawGet(node, containerKey);
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const container = lua.lua_absindex(L, -1);
        graphRawGet(container, '_nodeId');
        item.scrollContainerId = graphNumber(-1, 0);
        graphPop();
        item.scrollKind = slider ? 'slider' : isTable ? 'table' :
          baseClass === 'ccui.ListView' ? 'list' : 'scroll';
        if (slider) {
          item.scrollAxisMask = trueField('mIsVertical') ? 1 : 2;
          if (trueField('mSelItemOnMiddle')) item.scrollOverflow = numberField('mItemCount', 0) > 1;
          else {
            graphRawGet(node, 'mItemInfos');
            if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
              const infos = lua.lua_absindex(L, -1);
              lua.lua_rawgeti(L, infos, lua.lua_rawlen(L, infos));
              if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
                const last = lua.lua_absindex(L, -1);
                const vertical = item.scrollAxisMask === 1;
                graphRawGet(last, vertical ? 'height' : 'width');
                const extent = graphNumber(-1, 0);
                graphPop();
                graphRawGet(last, 'pos');
                if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
                  graphRawGet(lua.lua_absindex(L, -1), vertical ? 'y' : 'x');
                  item.scrollOverflow = Math.abs(graphNumber(-1, 0)) +
                    (vertical ? 0 : extent) > (vertical ? item.h : item.w);
                  graphPop();
                }
                graphPop();
              }
              graphPop();
            }
            graphPop();
          }
        } else {
          graphRawGet(node, isTable ? '_tableDirection' : '_direction');
          const dir = graphNumber(-1, null);
          const name = lua.lua_type(L, -1) === lua.LUA_TSTRING
            ? to_jsstring(lua.lua_tostring(L, -1)) : '';
          graphPop();
          item.scrollAxisMask = isTable ? ({0: 2, 1: 1, 2: 3}[dir] || 0) :
            (dir ?? ({none: 0, vertical: 1, horizontal: 2, both: 3}[name] ?? 1));
        }
        const touchKey = slider ? 'mTouchEnabled' : '_touchEnabled';
        const touchType = graphRawGet(node, touchKey);
        if (touchType === lua.LUA_TBOOLEAN && !lua.lua_toboolean(L, -1)) {
          item.scrollAxisMask = 0;
        }
        graphPop();
      }
      graphPop();
    }

    item.reverseDirection = false;
    if (flags.progress) {
      optionalNumber(item, 'percent', '_percent');
      optionalNumber(item, 'progressType', '_progressType');
      item.reverseDirection = trueField('_reverseDirection');
      for (const [key, xName, yName] of [
        ['_barChangeRate', 'barChangeRateX', 'barChangeRateY'],
        ['_midpoint', 'midpointX', 'midpointY']
      ]) {
        graphRawGet(node, key);
        if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
          const point = lua.lua_absindex(L, -1);
          for (const [axis, property] of [['x', xName], ['y', yName]]) {
            graphRawGet(point, axis);
            const value = graphNumber(-1, null);
            if (value !== null) item[property] = value;
            graphPop();
          }
        }
        graphPop();
      }
    }

    const subtreeState = { dynamic: false };
    if (item.clipping || flags.clipping) {
      graphRawGet(node, '_clipRect');
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const rect = lua.lua_absindex(L, -1);
        item.clipRect = {};
        for (const key of ['x', 'y', 'width', 'height']) {
          graphRawGet(rect, key);
          item.clipRect[key] = graphNumber(-1, 0);
          graphPop();
        }
      }
      graphPop();
      graphRawGet(node, '_stencil');
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE && !lua.lua_rawequal(L, node, -1)) {
        const stencil = graphReadNode(-1, depth + 1, null, false, subtreeState);
        if (stencil !== null) item.stencil = stencil;
        const threshold = numberField('_alphaThreshold', null);
        if (threshold !== null) item.alphaThreshold = threshold;
      }
      graphPop();
    }

    if (parallaxParentPos) {
      graphRawGet(node, '_parallaxRatio');
      graphRawGet(node, '_parallaxOffset');
      if (lua.lua_type(L, -2) === lua.LUA_TTABLE &&
          lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const ratio = lua.lua_absindex(L, -2);
        const offset = lua.lua_absindex(L, -1);
        for (const axis of ['x', 'y']) {
          graphRawGet(offset, axis);
          const offsetValue = graphNumber(-1, 0);
          graphPop();
          graphRawGet(ratio, axis);
          const ratioValue = graphNumber(-1, 1);
          graphPop();
          item[axis] = offsetValue - parallaxParentPos[axis] * (1 - ratioValue);
          if (!Number.isFinite(item[axis])) item[axis] = 0;
        }
      }
      lua.lua_pop(L, 2);
    }

    const childParallaxPos = baseClass === 'cc.ParallaxNode'
      ? { x: item.x, y: item.y } : null;
    const appendChildren = (key) => {
      graphRawGet(node, key);
      if (lua.lua_type(L, -1) === lua.LUA_TTABLE) {
        const children = lua.lua_absindex(L, -1);
        let omissions = 0;
        if (depth === 0 && className === 'HomeScene' && key === '_children') {
          lua.lua_getglobal(L, K.__host_round27_occluded_children);
          if (lua.lua_isfunction(L, -1)) {
            lua.lua_pushvalue(L, node);
            const status = lua.lua_pcall(L, 1, 1, 0);
            if (status === lua.LUA_OK && lua.lua_type(L, -1) === lua.LUA_TTABLE) {
              omissions = lua.lua_absindex(L, -1);
            } else {
              graphPop();
            }
          } else {
            graphPop();
          }
        }
        for (let i = 1; ; i++) {
          lua.lua_rawgeti(L, children, i);
          if (lua.lua_type(L, -1) === lua.LUA_TNIL) {
            graphPop();
            break;
          }
          let omitChild = false;
          if (omissions) {
            lua.lua_rawgeti(L, omissions, i);
            omitChild = !!lua.lua_toboolean(L, -1);
            graphPop();
          }
          const child = graphReadNode(-1, depth + 1, childParallaxPos, omitChild, subtreeState);
          if (child !== null) item.children.push(child);
          graphPop();
        }
        if (omissions) graphPop();
      }
      graphPop();
    };
    appendChildren('_children');
    if (baseClass === 'ccui.RichText') appendChildren('_richRuns');
    const anyDynamic = isDynamicNode || subtreeState.dynamic;
    if (anyDynamic && dynamicFlagOut) dynamicFlagOut.dynamic = true;
    if (!omitted && depth >= 1 && !anyDynamic && dirtyRev > 0 && nodeId > 0) {
      graphSubtreeCache.set(nodeId, { rev: dirtyRev, visible, omitted: false, item });
    }
    return item;
  };

  let cachedRootDirtyRev = -1;
  let cachedRootDynamic = true;
  let cachedRootItem = null;

  vm.getSceneGraph = () => {
    const top = lua.lua_gettop(L);
    try {
      pushGlobalCall('__flush_dirty_richtexts', []);
      if (!lua.lua_checkstack(L, 16)) throw new Error('Lua stack exhausted');
      lua.lua_getglobal(L, K.__host_running_scene);
      if (lua.lua_type(L, -1) !== lua.LUA_TTABLE) return {};
      const sceneIdx = lua.lua_absindex(L, -1);
      graphRawGet(sceneIdx, '_nodeId');
      const rootId = graphNumber(-1, 0);
      graphPop();
      graphRawGet(sceneIdx, '_dirtyRev');
      const rootDirtyRev = graphNumber(-1, 0);
      graphPop();
      if (rootId === cachedRootSceneId && rootDirtyRev > 0 && rootDirtyRev === cachedRootDirtyRev &&
          !cachedRootDynamic && cachedRootItem) {
        return cachedRootItem;
      }
      if (rootId !== cachedRootSceneId || graphSubtreeCache.size > 4096) {
        graphSubtreeCache.clear();
        cachedRootSceneId = rootId;
        cachedRootDirtyRev = -1;
        cachedRootItem = null;
      }
      const rootDyn = { dynamic: false };
      const tree = graphReadNode(sceneIdx, 0, null, false, rootDyn);
      cachedRootDirtyRev = rootDirtyRev;
      cachedRootDynamic = rootDyn.dynamic;
      cachedRootItem = tree;
      return tree;
    } catch (error) {
      // Restore the stack before invoking the Lua serializer.
      lua.lua_settop(L, top);
      if (window.__INU_PERF__) {
        window.__INU_PERF__.slowGraphFallbacks = (window.__INU_PERF__.slowGraphFallbacks || 0) + 1;
        window.__INU_PERF__.lastGraphErr = String(error?.message || error);
      }
      return slowGetSceneGraph();
    } finally {
      lua.lua_settop(L, top);
    }
  };

  vm.getCameraOffset = () => {
    const top = lua.lua_gettop(L);
    try {
      lua.lua_getglobal(L, K.__host_default_camera);
      if (lua.lua_type(L, -1) !== lua.LUA_TTABLE) return { x: 0, y: 0 };
      const cam = lua.lua_absindex(L, -1);
      graphRawGet(cam, '_x');
      const x = graphNumber(-1, 0);
      graphPop();
      graphRawGet(cam, '_y');
      const y = graphNumber(-1, 0);
      graphPop();
      return {
        x: Number.isFinite(x) ? x : 0,
        y: Number.isFinite(y) ? y : 0,
      };
    } catch {
      return { x: 0, y: 0 };
    } finally {
      lua.lua_settop(L, top);
    }
  };

  const pushString = (state, value) => lua.lua_pushstring(state, str(value));
  const normalize = (value) => String(value ?? '').trim().replace(/\\/g, '/')
    .replace(/^#/, '').replace(/^\/+/, '').replace(/^public\/res\//i, '')
    .replace(/^res\//i, '').replace(/^\/+/, '');
  const lookup = (table, keys) => {
    if (!table || typeof table !== 'object') return undefined;
    for (const key of keys) {
      if (key == null) continue;
      if (table[key] !== undefined) return table[key];
      if (table[String(key).toLowerCase()] !== undefined) return table[String(key).toLowerCase()];
    }
  };
  const resolve = (path) => {
    const raw = String(path ?? '');
    const clean = normalize(raw);
    const base = clean.split('/').pop();
    return lookup(vm.resIndex?.byName, [clean, base]) || raw;
  };
  const sizeOf = (path) => {
    const raw = String(path ?? '');
    const clean = normalize(raw);
    const resolved = resolve(raw);
    const base = clean.split('/').pop();
    const keys = [raw, clean, resolved, normalize(resolved), base, `#${base}`];
    const indexed = lookup(vm.resIndex?.sizes, keys);
    if (Array.isArray(indexed) && indexed.length >= 2) return indexed;
    const plistSize = lookup(window.__plistFrameSizes, keys);
    if (Array.isArray(plistSize) && plistSize.length >= 2) return plistSize;
    const frames = window.cc?.SpriteFrameCache?.getInstance?.()?._frames;
    const frame = lookup(frames, keys);
    const size = frame?.orig || frame?.frame || frame;
    const width = Number(size?.width);
    const height = Number(size?.height);
    if (width > 0 && height > 0) return [width, height];
    return undefined;
  };

  const register = (name, fn) => {
    lua.lua_pushcfunction(L, fn);
    lua.lua_setglobal(L, str(name));
  };

  register('__host_start_lua_chunks', (state) => {
    const promise = globalThis.__startLuaChunks?.();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {});
    }
    lua.lua_pushboolean(state, true);
    return 1;
  });

  register('__host_start_update_check', (state) => {
    const promise = globalThis.__INU_START_UPDATE_CHECK__?.();
    if (promise && typeof promise.catch === 'function') {
      promise.catch(() => {});
    }
    lua.lua_pushboolean(state, Boolean(promise));
    return 1;
  });

  // Tỉ lệ màn hình đang bị kéo ngang so với khung 1136x640 (web phủ kín cửa sổ), để màn hồ sơ giữ dáng tướng.
  register('__host_view_stretch', (state) => {
    const c = globalThis.document?.querySelector?.('canvas');
    const w = Number(c?.clientWidth) || 0;
    const h = Number(c?.clientHeight) || 0;
    lua.lua_pushnumber(state, w > 0 && h > 0 ? (w / 1136) / (h / 640) : 1);
    return 1;
  });

  register('__host_get_update_check_progress', (state) => {
    const st = typeof globalThis.__INU_GET_UPDATE_CHECK_PROGRESS__ === 'function'
      ? globalThis.__INU_GET_UPDATE_CHECK_PROGRESS__()
      : null;
    if (!st) {
      lua.lua_pushinteger(state, 100);
      lua.lua_pushboolean(state, true);
      lua.lua_pushboolean(state, false);
      lua.lua_pushstring(state, str('up_to_date'));
      lua.lua_pushstring(state, str(''));
      return 5;
    }
    lua.lua_pushinteger(state, Math.max(0, Math.min(100, Math.round(Number(st.percent) || 0))));
    lua.lua_pushboolean(state, Boolean(st.completed));
    lua.lua_pushboolean(state, Boolean(st.reloading));
    lua.lua_pushstring(state, str(st.phase || 'checking'));
    lua.lua_pushstring(state, str(st.message || ''));
    return 5;
  });

  register('__host_preload_spine', (state) => {
    const rawSkel = lua.lua_tostring(state, 1);
    const rawAtlas = lua.lua_tostring(state, 2);
    const skelPath = rawSkel ? to_jsstring(rawSkel) : '';
    const atlasPath = rawAtlas ? to_jsstring(rawAtlas) : '';
    if (skelPath && typeof globalThis.__preloadSpine === 'function') {
      Promise.resolve(globalThis.__preloadSpine(skelPath, atlasPath)).catch(() => {});
    }
    lua.lua_pushboolean(state, true);
    return 1;
  });
  register('__host_purge_cached_data', (state) => {
    try { globalThis.__INU_FORCE_PURGE_CACHE__?.(); } catch {}
    lua.lua_pushboolean(state, true);
    return 1;
  });
  register('__host_get_lua_chunk_progress', (state) => {
    const progress = vm._chunkState || {};
    const cacheSync = typeof window !== 'undefined' ? window.__INU_CACHE_SYNC__ : null;
    if (cacheSync && !cacheSync.finished && typeof window.__INU_START_OFFLINE_SYNC__ === 'function' && !cacheSync.started) {
      window.__INU_START_OFFLINE_SYNC__();
    }
    const chunkDone = progress.doneFiles || 0;
    const chunkTotal = progress.totalFiles || 0;
    const chunkCompleted = Boolean(progress.completed);
    if (cacheSync && !cacheSync.finished && cacheSync.supported) {
      const assetDone = cacheSync.done || 0;
      const assetTotal = Math.max(1, cacheSync.total || 6800);
      lua.lua_pushinteger(state, chunkDone + assetDone);
      lua.lua_pushinteger(state, Math.max(1, chunkTotal + assetTotal));
      lua.lua_pushboolean(state, false);
    } else {
      lua.lua_pushinteger(state, chunkDone);
      lua.lua_pushinteger(state, chunkTotal);
      lua.lua_pushboolean(state, chunkCompleted);
    }
    if (progress.error == null) lua.lua_pushnil(state);
    else lua.lua_pushstring(state, str(progress.error));
    return 4;
  });
  register('__host_now_ms', (state) => {
    lua.lua_pushnumber(state, performance.now());
    return 1;
  });

  register('__host_resolve_res', (state) => {
    const input = lua.lua_tostring(state, 1);
    const path = input ? to_jsstring(input) : '';
    pushString(state, resolve(path));
    return 1;
  });
  const md5Hex = (input) => {
    const str = String(input ?? '');
    const utf8 = new TextEncoder().encode(str);
    const l = utf8.length;
    const n = ((l + 8) >> 6) + 1;
    const w = new Uint32Array(n * 16);
    for (let i = 0; i < l; i++) {
      w[i >> 2] |= utf8[i] << ((i & 3) * 8);
    }
    w[l >> 2] |= 0x80 << ((l & 3) * 8);
    w[n * 16 - 2] = (l * 8) >>> 0;
    w[n * 16 - 1] = Math.floor(l / 0x20000000) >>> 0;

    const S = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const T = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    for (let i = 0; i < w.length; i += 16) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let j = 0; j < 64; j++) {
        let F, g;
        if (j < 16) {
          F = (B & C) | ((~B) & D);
          g = j;
        } else if (j < 32) {
          F = (D & B) | ((~D) & C);
          g = (5 * j + 1) & 15;
        } else if (j < 48) {
          F = B ^ C ^ D;
          g = (3 * j + 5) & 15;
        } else {
          F = C ^ (B | (~D));
          g = (7 * j) & 15;
        }
        const sum = (A + F + T[j] + w[i + g]) >>> 0;
        const s = S[j];
        const rot = ((sum << s) | (sum >>> (32 - s))) >>> 0;
        A = D;
        D = C;
        C = B;
        B = (B + rot) >>> 0;
      }
      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }

    const toHex = (v) => {
      let out = '';
      for (let i = 0; i < 4; i++) {
        out += ((v >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
      }
      return out;
    };
    return toHex(a0) + toHex(b0) + toHex(c0) + toHex(d0);
  };

  register('__host_md5', (state) => {
    const input = lua.lua_tostring(state, 1);
    const strVal = input ? to_jsstring(input) : '';
    pushString(state, md5Hex(strVal));
    return 1;
  });
  register('__host_b64_encode', (state) => {
    const input = lua.lua_tostring(state, 1);
    const raw = input ? to_jsstring(input) : '';
    try {
      const bytes = new TextEncoder().encode(raw);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      pushString(state, btoa(bin));
    } catch {
      pushString(state, '');
    }
    return 1;
  });
  register('__host_b64_decode', (state) => {
    const input = lua.lua_tostring(state, 1);
    const raw = input ? to_jsstring(input) : '';
    const trimmed = raw.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      pushString(state, raw);
      return 1;
    }
    try {
      const bin = atob(raw);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const decoded = new TextDecoder().decode(bytes);
      pushString(state, decoded);
    } catch {
      pushString(state, raw);
    }
    return 1;
  });
  register('__host_storage_get', (state) => {
    const input = lua.lua_tostring(state, 1);
    const key = input ? to_jsstring(input) : '';
    try {
      const val = globalThis.localStorage?.getItem('inu_ud_' + key);
      if (val !== null && val !== undefined) {
        pushString(state, val);
        return 1;
      }
    } catch {}
    lua.lua_pushnil(state);
    return 1;
  });
  register('__host_storage_set', (state) => {
    const kStr = lua.lua_tostring(state, 1);
    const vStr = lua.lua_tostring(state, 2);
    const key = kStr ? to_jsstring(kStr) : '';
    const val = vStr ? to_jsstring(vStr) : '';
    try {
      globalThis.localStorage?.setItem('inu_ud_' + key, val);
    } catch {}
    return 0;
  });

  // Only accept ready, full-image textures for the audited opaque JPEGs.
  register('__host_round27_ready_background', (state) => {
    const raw = lua.lua_tostring(state, 1);
    const name = raw ? to_jsstring(raw).trim() : '';
    const clean = name.replace(/^#/, '').replace(/^\/+/, '')
      .replace(/^public\/res\//i, '').replace(/^res\//i, '');
    const base = clean.split('/').pop();
    const { byName, sizes } = vm.resIndex || {};
    const resolved = clean.includes('/') && sizes?.[clean] ? clean
      : byName?.[clean] || byName?.[base] ||
        byName?.[clean.toLowerCase()] || byName?.[base?.toLowerCase()];
    let ready = false;
    if (resolved === 'ui/c_25.jpg' || resolved === 'ui/sy_59.jpg') {
      const browser = globalThis.window;
      const frames = browser?.cc?.SpriteFrameCache?.getInstance?.()?._frames;
      const frameOverride = [name, name.replace(/^#/, ''), clean, base,
        `#${clean}`, `#${base}`].some((key) => frames?.[key]);
      const texture = browser?.PIXI?.utils?.TextureCache?.[`public/res/${resolved}`];
      const backing = texture?.baseTexture;
      const frame = texture?.frame;
      ready = !frameOverride && !!texture?.valid && !!backing?.valid &&
        !texture.trim && !texture.rotate && frame?.x === 0 && frame?.y === 0 &&
        frame.width > 0 && frame.height > 0 &&
        frame.width === backing.width && frame.height === backing.height;
    }
    lua.lua_pushboolean(state, ready);
    return 1;
  });

  register('__host_get_image_size', (state) => {
    const input = lua.lua_tostring(state, 1);
    const size = sizeOf(input ? to_jsstring(input) : '');
    if (Array.isArray(size) && size.length >= 2) {
      lua.lua_pushnumber(state, Number(size[0]) || 0);
      lua.lua_pushnumber(state, Number(size[1]) || 0);
    } else {
      lua.lua_pushnil(state);
      lua.lua_pushnil(state);
    }
    return 2;
  });
  // Lỗi Lua của game chỉ đi qua __host_log (print bị tắt ở bản phát hành) nên phải báo về nhật ký lỗi từ đây.
  const HOST_ERROR_RE = /^\[[^\]]*error\]|\berror:|attempt to (?:index|call|compare|perform|concatenate)/i;
  register('__host_log', (state) => {
    const top = lua.lua_gettop(state);
    const parts = [];
    for (let i = 1; i <= top; i++) {
      const strPtr = lua.lua_tostring(state, i);
      if (strPtr) {
        parts.push(to_jsstring(strPtr));
      } else {
        const type = lua.lua_type(state, i);
        if (type === lua.LUA_TNIL) parts.push('nil');
        else if (type === lua.LUA_TBOOLEAN) parts.push(lua.lua_toboolean(state, i) ? 'true' : 'false');
        else if (type === lua.LUA_TNUMBER) parts.push(String(lua.lua_tonumber(state, i)));
        else parts.push(`[${to_jsstring(lua.lua_typename(state, type))}]`);
      }
    }
    console.log(...parts);
    try {
      const line = parts.join(' ');
      if (HOST_ERROR_RE.test(line) && !line.startsWith('[HttpClient')) globalThis.__INU_REPORT_ERROR__?.('lua', line);
    } catch {}
    return 0;
  });

  const pushJsToLua = function(state, val, depth = 0) {
    if (depth > 24) {
      lua.lua_pushnil(state);
      return;
    }
    lua.lua_checkstack(state, 8);
    if (val === null || val === undefined) {
      lua.lua_pushnil(state);
    } else if (typeof val === 'boolean') {
      lua.lua_pushboolean(state, val);
    } else if (typeof val === 'number') {
      const number = Number.isFinite(val) ? val : 0;
      if (Number.isInteger(number) && number >= -2147483648 && number <= 2147483647) {
        lua.lua_pushinteger(state, number);
      } else {
        lua.lua_pushnumber(state, number);
      }
    } else if (typeof val === 'string') {
      lua.lua_pushstring(state, str(val));
    } else if (Array.isArray(val)) {
      lua.lua_createtable(state, val.length, 0);
      for (let i = 0; i < val.length; i++) {
        pushJsToLua(state, val[i], depth + 1);
        lua.lua_rawseti(state, -2, i + 1);
      }
    } else if (typeof val === 'object') {
      lua.lua_newtable(state);
      for (const [k, v] of Object.entries(val)) {
        if (v === undefined) continue;
        lua.lua_pushstring(state, str(k));
        pushJsToLua(state, v, depth + 1);
        lua.lua_settable(state, -3);
      }
    } else {
      lua.lua_pushnil(state);
    }
  };

  const spineEventCache = new Map();
  const hasResource = (table, key) => Object.prototype.hasOwnProperty.call(table || {}, key);

  function spineResource(path, extension) {
    const clean = normalize(path);
    if (!clean) return null;
    const candidate = clean.replace(/\.(?:skel|json|event)$/i, '') + extension;
    const base = candidate.split('/').pop();
    const { byName, sizes } = vm.resIndex || {};
    const indexed = [candidate, candidate.toLowerCase(), base, base.toLowerCase()]
      .filter((key) => hasResource(byName, key))
      .map((key) => byName[key]);
    if (hasResource(sizes, candidate)) indexed.unshift(candidate);
    return indexed.find((value) => {
      if (typeof value !== 'string' || !value.endsWith(extension)) return false;
      if (value.split('/').pop().toLowerCase() !== base.toLowerCase()) return false;
      if (candidate.includes('/') && value.toLowerCase() !== candidate.toLowerCase()) return false;
      return value.split('/').every((part) => part && part !== '.' && part !== '..' && !part.includes('\\'));
    }) || null;
  }

  function spineTimelineDuration(timeline) {
    if (!timeline || typeof timeline !== 'object') return 0;
    let duration = Number.isFinite(timeline.time) ? timeline.time : 0;
    for (const value of Object.values(timeline)) {
      duration = Math.max(duration, spineTimelineDuration(value));
    }
    return duration;
  }

  function spineEvent(time, name, intValue = 0, floatValue = 0, stringValue = '') {
    return { time, name, intValue, floatValue, stringValue };
  }

  const spineSetupCache = new Map();
  let spineMetaSkelLower = null;
  let spineMetaEventLower = null;
  let spineMetaRef = null;

  function ensureSpineMetaLookups() {
    const meta = globalThis.__INU_SPINE_META__;
    if (!meta || typeof meta !== 'object') return null;
    if (meta !== spineMetaRef) {
      spineMetaRef = meta;
      spineMetaSkelLower = new Map();
      spineMetaEventLower = new Map();
      if (meta.skels && typeof meta.skels === 'object') {
        for (const [k, v] of Object.entries(meta.skels)) {
          spineMetaSkelLower.set(k.toLowerCase(), v);
        }
      }
      if (meta.events && typeof meta.events === 'object') {
        for (const [k, v] of Object.entries(meta.events)) {
          spineMetaEventLower.set(k.toLowerCase(), v);
        }
      }
    }
    return meta;
  }

  function unpackMetaBone(arr) {
    if (!Array.isArray(arr) || !arr.length) return { name: '' };
    const bone = { name: arr[0] || '' };
    if (arr[1]) bone.parent = arr[1];
    if (arr[2]) bone.x = arr[2];
    if (arr[3]) bone.y = arr[3];
    if (arr[4]) bone.rotation = arr[4];
    if (arr[5] !== undefined && arr[5] !== 1) bone.scaleX = arr[5];
    if (arr[6] !== undefined && arr[6] !== 1) bone.scaleY = arr[6];
    if (arr[7]) bone.shearX = arr[7];
    if (arr[8]) bone.shearY = arr[8];
    if (arr[9] === 1) bone.transform = 'onlyTranslation';
    return bone;
  }

  function hydrateSpineFromMeta(path, entry) {
    const animations = new Map();
    const rawAnims = entry.a || {};
    for (const [animName, spec] of Object.entries(rawAnims)) {
      if (typeof spec === 'number') {
        animations.set(animName, { events: [], duration: Math.max(0.05, spec) });
      } else if (Array.isArray(spec)) {
        const dur = Number.isFinite(spec[0]) ? Math.max(0.05, spec[0]) : 0.45;
        const rawEvs = Array.isArray(spec[1]) ? spec[1] : [];
        const events = rawEvs.map((ev) => spineEvent(
          Number(ev[0]) || 0,
          String(ev[1] || ''),
          Number(ev[2]) || 0,
          Number(ev[3]) || 0,
          String(ev[4] || ''),
        ));
        animations.set(animName, { events, duration: dur });
      }
    }
    const bones = Array.isArray(entry.b) ? entry.b.map(unpackMetaBone) : [];
    const slots = Array.isArray(entry.s)
      ? entry.s.map((s) => ({ name: s[0] || '', bone: s[1] || '' }))
      : [];
    spineSetupCache.set(path, { bones, slots });
    spineEventCache.set(path, animations);
    return animations;
  }

  function readSpineAnimations(path) {
    if (spineEventCache.has(path)) return spineEventCache.get(path);
    const meta = ensureSpineMetaLookups();
    if (meta) {
      const hit = meta.skels?.[path] || spineMetaSkelLower?.get(String(path || '').toLowerCase());
      if (hit) {
        return hydrateSpineFromMeta(path, hit);
      }
      // Pre-indexed metadata is loaded: never block the UI thread with synchronous XHR
      // for missing/.json fallback paths; warm cache asynchronously if needed.
      const animations = new Map();
      spineEventCache.set(path, animations);
      return animations;
    }
    const animations = new Map();
    spineEventCache.set(path, animations);
    try {
      const isBinary = /\.skel$/i.test(path);
      const xhr = new XMLHttpRequest();
      xhr.open('GET', `public/res/${path.split('/').map(encodeURIComponent).join('/')}`, false);
      if (isBinary && xhr.overrideMimeType) {
        xhr.overrideMimeType('text/plain; charset=x-user-defined');
      }
      xhr.send();
      if (xhr.status !== 200) return animations;
      let data;
      if (isBinary) {
        const text = xhr.responseText || '';
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
        const spineGlobal = (typeof window !== 'undefined' && (window.spine || window.Spine21?.spine)) || null;
        data = spineGlobal?.parseSpine21Binary?.(bytes);
        if (!data) return animations;
      } else {
        data = JSON.parse(xhr.responseText);
      }
      spineSetupCache.set(path, {
        bones: Array.isArray(data.bones) ? data.bones : [],
        slots: Array.isArray(data.slots) ? data.slots : [],
      });
      for (const [name, timeline] of Object.entries(data.animations || {})) {
        const events = [];
        for (const event of Array.isArray(timeline?.events) ? timeline.events : []) {
          if (!event || typeof event.name !== 'string') continue;
          const defaults = data.events?.[event.name];
          const time = Number.isFinite(event.time) ? Math.max(0, event.time) : 0;
          events.push(spineEvent(
            time, event.name,
            event.int ?? defaults?.int ?? 0,
            event.float ?? defaults?.float ?? 0,
            event.string ?? defaults?.string ?? '',
          ));
        }
        events.sort((a, b) => a.time - b.time);
        animations.set(name, {
          events,
          duration: Math.max(0.05, spineTimelineDuration(timeline)),
        });
      }
    } catch (error) {
      console.warn('[Spine event data]', path, error);
    }
    return animations;
  }

  const spineEventFileCache = new Map();
  const utf8Decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

  function parseSpineEventBinary(bytes) {
    if (!bytes || bytes.length < 12) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const strTableOffset = view.getUint32(0, false);
    if (strTableOffset < 8 || strTableOffset + 4 > bytes.length) return null;

    const strCount = view.getUint32(strTableOffset, false);
    const strings = [];
    let sp = strTableOffset + 4;
    for (let i = 0; i < strCount; i++) {
      if (sp + 2 > bytes.length) return null;
      const len = view.getUint16(sp, false);
      sp += 2;
      if (sp + len > bytes.length) return null;
      const slice = bytes.subarray(sp, sp + len);
      let s;
      if (utf8Decoder) {
        s = utf8Decoder.decode(slice);
      } else {
        s = String.fromCharCode(...slice);
      }
      strings.push(s);
      sp += len + 1;
    }

    let pos = 4;
    const eventDefCount = view.getUint32(pos, false);
    pos += 4;
    const eventDefs = [];
    for (let i = 0; i < eventDefCount; i++) {
      if (pos + 2 > strTableOffset) return null;
      const idx = view.getUint16(pos, false);
      pos += 2;
      eventDefs.push(strings[idx] || '');
    }

    if (pos + 4 > strTableOffset) return null;
    const animCount = view.getUint32(pos, false);
    pos += 4;
    const map = new Map();
    for (let i = 0; i < animCount; i++) {
      if (pos + 6 > strTableOffset) return null;
      const animIdx = view.getUint16(pos, false);
      pos += 2;
      const evCount = view.getUint32(pos, false);
      pos += 4;
      const animName = strings[animIdx] || '';
      const list = [];
      for (let j = 0; j < evCount; j++) {
        if (pos + 18 > strTableOffset) return null;
        const evDefIdx = view.getUint32(pos, false);
        pos += 4;
        const normTime = view.getFloat32(pos, false);
        pos += 4;
        const intVal = view.getInt32(pos, false);
        pos += 4;
        const floatVal = view.getFloat32(pos, false);
        pos += 4;
        const strIdx = view.getUint16(pos, false);
        pos += 2;
        list.push({
          normalizedTime: Number.isFinite(normTime) ? Math.max(0, Math.min(1, normTime)) : 0,
          name: eventDefs[evDefIdx] || '',
          intValue: intVal,
          floatValue: Number.isFinite(floatVal) ? floatVal : 0,
          stringValue: strings[strIdx] || '',
        });
      }
      if (animName) map.set(animName, list);
    }
    return map;
  }

  function readSpineEventFile(eventPath) {
    const resolved = spineResource(eventPath, '.event');
    if (!resolved) return null;
    if (spineEventFileCache.has(resolved)) return spineEventFileCache.get(resolved);
    const meta = ensureSpineMetaLookups();
    if (meta) {
      const raw = meta.events?.[resolved] || spineMetaEventLower?.get(resolved.toLowerCase());
      let parsed = null;
      if (raw && typeof raw === 'object') {
        parsed = new Map();
        for (const [animName, evList] of Object.entries(raw)) {
          if (!Array.isArray(evList)) continue;
          parsed.set(animName, evList.map((ev) => ({
            normalizedTime: Number(ev[0]) || 0,
            name: String(ev[1] || ''),
            intValue: Number(ev[2]) || 0,
            floatValue: Number(ev[3]) || 0,
            stringValue: String(ev[4] || ''),
          })));
        }
      }
      spineEventFileCache.set(resolved, parsed);
      return parsed;
    }
    let parsed = null;
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', `public/res/${resolved.split('/').map(encodeURIComponent).join('/')}`, false);
      if (xhr.overrideMimeType) {
        xhr.overrideMimeType('text/plain; charset=x-user-defined');
      }
      xhr.send();
      if (xhr.status === 200) {
        const text = xhr.responseText || '';
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
        parsed = parseSpineEventBinary(bytes);
      }
    } catch (error) {
      console.warn('[Spine .event file]', resolved, error);
    }
    spineEventFileCache.set(resolved, parsed);
    return parsed;
  }

  register('__host_get_spine_setup', (state) => {
    const rawPath = lua.lua_tostring(state, 1);
    const inputPath = rawPath ? to_jsstring(rawPath) : '';
    const dataPath = spineResource(inputPath, '.json') || spineResource(inputPath, '.skel');
    if (dataPath) readSpineAnimations(dataPath);
    pushJsToLua(state, spineSetupCache.get(dataPath) || { bones: [], slots: [] });
    return 1;
  });

  register('__host_get_spine_events', (state) => {
    const rawPath = lua.lua_tostring(state, 1);
    const rawName = lua.lua_tostring(state, 2);
    const rawEventPath = lua.lua_tostring(state, 3);
    const eventCleared = Boolean(lua.lua_toboolean(state, 4));
    const path = rawPath ? to_jsstring(rawPath) : '';
    const name = rawName ? to_jsstring(rawName) : '';
    const eventPath = rawEventPath ? to_jsstring(rawEventPath) : '';
    const jsonPath = spineResource(path, '.json');
    const skelPath = spineResource(path, '.skel');
    const animation = (skelPath && /\.skel$/i.test(path) && readSpineAnimations(skelPath).get(name))
      || (jsonPath && readSpineAnimations(jsonPath).get(name))
      || (skelPath && readSpineAnimations(skelPath).get(name));
    const baseDuration = animation?.duration ?? 0.45;
    let events = null;
    if (eventPath) {
      const eventMap = readSpineEventFile(eventPath);
      if (eventMap) {
        events = (eventMap.get(name) || []).map((ev) => spineEvent(
          Math.min(baseDuration, Math.max(0, ev.normalizedTime * baseDuration)),
          ev.name,
          ev.intValue,
          ev.floatValue,
          ev.stringValue,
        ));
        events.sort((a, b) => a.time - b.time);
        const isMultiPartSubAnim = (name === 'a' || name === 'b');
        if (!isMultiPartSubAnim) {
          const dajiEvents = events.filter((ev) => typeof ev.stringValue === 'string' && ev.stringValue.startsWith('daji'));
          const isIndexedDaji = dajiEvents.some((ev) => /^daji[1-9]\d*$/.test(ev.stringValue));
          if (dajiEvents.length > 0 && !isIndexedDaji) {
            const sum = dajiEvents.reduce((acc, ev) => {
              const v = ev.stringValue === 'daji' ? 1 : parseFloat(ev.stringValue.slice(4));
              return acc + (Number.isFinite(v) ? v : 0);
            }, 0);
            if (sum > 0 && Math.abs(sum - 1) > 1e-4) {
              for (const ev of dajiEvents) {
                const v = ev.stringValue === 'daji' ? 1 : parseFloat(ev.stringValue.slice(4));
                const norm = Number.isFinite(v) ? (v / sum) : (1 / dajiEvents.length);
                ev.stringValue = norm === 1 ? 'daji' : `daji${Number(norm.toFixed(6))}`;
              }
            }
          }
        }
      }
    }
    if (!events) {
      events = eventCleared ? [] : (animation?.events || []);
    }
    const duration = Math.max(baseDuration, events[events.length - 1]?.time ?? 0);
    pushJsToLua(state, events);
    lua.lua_pushnumber(state, duration);
    return 2;
  });

  register('__host_get_plist_value_map', (state) => {
    const input = lua.lua_tostring(state, 1);
    const raw = input ? to_jsstring(input) : '';
    const clean = normalize(raw);
    const base = clean.split('/').pop();
    const names = lookup(window.__plistFramesMap, [raw, clean, base]);
    if (!Array.isArray(names)) {
      pushJsToLua(state, {});
    } else {
      const frames = Object.create(null);
      for (const name of names) frames[name] = {};
      pushJsToLua(state, { frames, metadata: {} });
    }
    return 1;
  });

  register('__host_json_decode', (state) => {
    if (lua.lua_isnoneornil(state, 1)) {
      lua.lua_pushnil(state);
      return 1;
    }
    const strPtr = lua.lua_tostring(state, 1);
    const text = strPtr ? to_jsstring(strPtr) : '';
    if (!text || text.trim() === '') {
      lua.lua_pushnil(state);
      return 1;
    }
    try {
      const parsed = JSON.parse(text);
      pushJsToLua(state, parsed);
      return 1;
    } catch (err) {
      console.warn('[cjson.decode] parse error:', err, text.slice(0, 120));
      lua.lua_pushnil(state);
      return 1;
    }
  });

  const readLuaString = (state, index) => {
    const value = lua.lua_tostring(state, index);
    return value ? to_jsstring(value) : '';
  };

  const measureStyles = new Map();

  function measureGameText(text, fontSize, wrapWidth, strokeThickness = 0) {
    const stroke = Math.max(0, Number(strokeThickness) || 0);
    const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 22;
    const width = Number.isFinite(wrapWidth) && wrapWidth > 0 ? wrapWidth : 0;
    const pixi = globalThis.window?.PIXI;
    if (pixi?.TextMetrics?.measureText && pixi.TextStyle) {
      try {
        const key = `${size}:${width}:${stroke}`;
        let style = measureStyles.get(key);
        if (!style) {
          style = new pixi.TextStyle({
            fontFamily: "'UTMCAFETA', Arial, sans-serif",
            fontSize: size,
            stroke: 0x000000,
            strokeThickness: stroke,
            ...(width > 0 ? {
              wordWrap: true,
              wordWrapWidth: Math.max(1, Math.floor(width)),
              breakWords: true,
            } : {}),
          });
          if (measureStyles.size >= 256) {
            measureStyles.delete(measureStyles.keys().next().value);
          }
          measureStyles.set(key, style);
        }
        const metrics = pixi.TextMetrics.measureText(text, style);
        if (Number.isFinite(metrics.width) && Number.isFinite(metrics.height)) {
          return [metrics.width, metrics.height];
        }
      } catch {
        // A canvas may be unavailable during host startup.
      }
    }

    let maxWidth = 0;
    let lineCount = 0;
    const advance = size * 0.56;
    const limit = width > 0 ? Math.max(1, width) : Infinity;
    const charsPerLine = Math.max(1, Math.floor(limit / advance));
    for (const line of text.split(/\r\n|\r|\n/)) {
      const chars = Array.from(line).length;
      maxWidth = Math.max(maxWidth, Math.min(limit, Math.min(chars, charsPerLine) * advance));
      lineCount += Math.max(1, Math.ceil(chars / charsPerLine));
    }
    return [maxWidth + stroke, lineCount * size * 1.25 + stroke];
  }

  register('__host_measure_text', (state) => {
    const [width, height] = measureGameText(
      readLuaString(state, 1), lua.lua_tonumber(state, 2), lua.lua_tonumber(state, 3), lua.lua_tonumber(state, 4)
    );
    lua.lua_pushnumber(state, width);
    lua.lua_pushnumber(state, height);
    return 2;
  });

  const audioBufferCache = new Map();
  const effectSources = new Map();
  const lastEffectPlayMs = new Map();
  const isMusicEffectUrl = (url) => /(?:^|\/)music_[^/]+\.(?:mp3|ogg|wav)$/i.test(String(url || ''));
  let ctx;
  let musicGain;
  let effectsGain;
  let activeMusicSource = null;
  let userGestureSeen = false;
  let musicVolume = 1;
  let effectsVolume = 1;
  let musicToken = 0;
  let nextEffectHandle = 0;
  let pendingMusic = null;
  let musicPaused = false;

  function resolveAudioURL(path) {
    const clean = normalize(path);
    if (!clean) return null;
    const basename = clean.split('/').pop();
    const { sizes, byName } = vm.resIndex || {};
    if (!basename) return null;
    const hasOwn = (table, key) => table != null && Object.prototype.hasOwnProperty.call(table, key);
    const indexed = hasOwn(byName, basename) || hasOwn(byName, basename.toLowerCase())
      ? lookup(byName, [basename])
      : undefined;
    const candidates = [clean, `music/${clean}`, indexed, `music/${basename}`];
    for (const resolved of candidates) {
      if (typeof resolved !== 'string') continue;
      const indexedMusic = typeof indexed === 'string' && resolved === indexed
        && /^music\/.*\.mp3$/i.test(resolved);
      if (!hasOwn(sizes, resolved) && !indexedMusic) continue;
      const segments = resolved.split('/');
      if (segments.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))) {
        continue;
      }
      return `public/res/${segments.map(encodeURIComponent).join('/')}`;
    }
    return null;
  }

  function getAudioContext(allowCreate = false) {
    if (ctx) return ctx;
    if (!allowCreate && !userGestureSeen) return null;
    const browser = globalThis.window;
    const AudioContext = browser?.AudioContext || browser?.webkitAudioContext;
    if (!AudioContext) return null;
    try {
      ctx = new AudioContext();
      musicGain = ctx.createGain();
      effectsGain = ctx.createGain();
      musicGain.gain.value = musicVolume;
      effectsGain.gain.value = effectsVolume;
      musicGain.connect(ctx.destination);
      effectsGain.connect(ctx.destination);
      return ctx;
    } catch {
      return null;
    }
  }

  function loadAudioBuffer(url) {
    const context = getAudioContext();
    if (!url || !context) return Promise.resolve(null);
    const cached = audioBufferCache.get(url);
    if (cached) return cached;

    const loading = Promise.resolve()
      .then(() => fetch(url))
      .then(async (response) => response.ok
        ? context.decodeAudioData(await response.arrayBuffer())
        : null)
      .catch(() => null)
      .then((buffer) => {
        if (!buffer && audioBufferCache.get(url) === loading) audioBufferCache.delete(url);
        return buffer;
      });
    audioBufferCache.set(url, loading);
    return loading;
  }

  function canStart(voice) {
    if (voice.token !== undefined) {
      return voice.token === musicToken && voice === pendingMusic && !musicPaused;
    }
    return effectSources.get(voice.handle) === voice && !voice.paused;
  }

  function finishVoice(voice) {
    if (voice.token !== undefined) {
      if (pendingMusic === voice) {
        pendingMusic = null;
        musicPaused = false;
      }
    } else {
      effectSources.delete(voice.handle);
    }
  }

  async function startVoice(voice, gain) {
    if (!voice || !canStart(voice) || voice.source || voice.loading || ctx?.state !== 'running') {
      return;
    }
    voice.loading = true;
    const buffer = voice.buffer || await loadAudioBuffer(voice.url);
    voice.loading = false;
    if (!canStart(voice)) return;
    if (!buffer?.duration) {
      finishVoice(voice);
      return;
    }
    if (voice.token === undefined && !voice.loop && voice.requestedAt) {
      const delaySec = Math.max(0, (performance.now() - voice.requestedAt) / 1000);
      if (delaySec > 0.45 || delaySec >= buffer.duration - 0.04) {
        finishVoice(voice);
        return;
      }
      if (delaySec > 0.04) {
        voice.offset = Math.max(voice.offset, delaySec);
      }
    }
    voice.buffer = buffer;
    if (ctx.state !== 'running') return;

    let source;
    try {
      if (voice.token !== undefined && activeMusicSource) {
        try { activeMusicSource.onended = null; activeMusicSource.stop(); } catch { /* already ended */ }
        try { activeMusicSource.disconnect(); } catch { /* ignore */ }
        activeMusicSource = null;
      }
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = voice.loop;
      source.connect(gain);
      const offset = voice.loop
        ? voice.offset % buffer.duration
        : Math.min(voice.offset, buffer.duration);
      source.onended = () => {
        if (activeMusicSource === source) activeMusicSource = null;
        if (voice.source !== source) return;
        voice.source = null;
        source.disconnect();
        finishVoice(voice);
      };
      voice.source = source;
      if (voice.token !== undefined) activeMusicSource = source;
      voice.startedAt = ctx.currentTime - offset;
      source.start(0, offset);
    } catch {
      if (activeMusicSource === source) activeMusicSource = null;
      voice.source = null;
      source?.disconnect();
      finishVoice(voice);
    }
  }

  function stopVoice(voice, preserveOffset = false) {
    const source = voice?.source;
    if (!source) return;
    if (activeMusicSource === source) activeMusicSource = null;
    if (preserveOffset && ctx) voice.offset = Math.max(0, ctx.currentTime - voice.startedAt);
    voice.source = null;
    source.onended = null;
    try { source.stop(); } catch { /* already ended */ }
    source.disconnect();
  }

  function stopMusicEffects() {
    for (const [handle, voice] of [...effectSources.entries()]) {
      if (isMusicEffectUrl(voice.url)) {
        effectSources.delete(handle);
        stopVoice(voice);
      }
    }
  }

  function stopMusic(releaseData = false) {
    stopMusicEffects();
    const previous = pendingMusic;
    musicToken += 1;
    pendingMusic = null;
    musicPaused = false;
    stopVoice(previous);
    if (activeMusicSource) {
      try { activeMusicSource.onended = null; activeMusicSource.stop(); } catch { /* already ended */ }
      try { activeMusicSource.disconnect(); } catch { /* ignore */ }
      activeMusicSource = null;
    }
    if (releaseData && previous) audioBufferCache.delete(previous.url);
  }

  function playMusic(path, loop) {
    const url = resolveAudioURL(path);
    if (!url) return;
    stopMusic();
    pendingMusic = { url, loop, token: musicToken, offset: 0 };
    if (getAudioContext()) {
      void startVoice(pendingMusic, musicGain);
    }
  }

  function playEffect(path, loop) {
    const url = resolveAudioURL(path);
    if (!url) return 0;
    const isMusicJingle = isMusicEffectUrl(url);
    if (isMusicJingle) {
      stopMusicEffects();
    }
    if (!getAudioContext()) return 0;
    const nowMs = performance.now();
    if (!loop && !isMusicJingle) {
      const lastMs = lastEffectPlayMs.get(url) || 0;
      if (nowMs - lastMs < 35) return 0;
      lastEffectPlayMs.set(url, nowMs);
    }
    const handle = ++nextEffectHandle;
    const voice = { url, loop, handle, offset: 0, requestedAt: nowMs };
    effectSources.set(handle, voice);
    void startVoice(voice, effectsGain);
    return handle;
  }

  function stopEffect(handle) {
    const voice = effectSources.get(handle);
    effectSources.delete(handle);
    stopVoice(voice);
  }

  const unlockEvents = ['click', 'touchend', 'keydown'];
  async function unlockAudio() {
    const ua = globalThis.navigator?.userActivation;
    if (ua && !ua.hasBeenActive && !ua.isActive) return;
    userGestureSeen = true;
    const context = getAudioContext(true);
    if (!context) return;
    try {
      if (context.state !== 'running') await context.resume();
    } catch {
      return;
    }
    if (context.state === 'running') {
      for (const ev of unlockEvents) {
        globalThis.window?.removeEventListener(ev, unlockAudio, { capture: true });
      }
    }
    if (pendingMusic && !musicPaused) {
      void startVoice(pendingMusic, musicGain);
    }
    const nowMs = performance.now();
    for (const [handle, voice] of [...effectSources.entries()]) {
      if (!voice.loop && voice.requestedAt && (nowMs - voice.requestedAt > 400)) {
        effectSources.delete(handle);
        continue;
      }
      void startVoice(voice, effectsGain);
    }
  }

  for (const event of unlockEvents) {
    globalThis.window?.addEventListener(event, unlockAudio, { capture: true, passive: true });
  }

  const clampVolume = (value) => Math.max(0, Math.min(1, Number.isNaN(value) ? 0 : value));
  const audioBindings = {
    play_music: (state) => playMusic(readLuaString(state, 1), lua.lua_toboolean(state, 2)),
    stop_music: (state) => stopMusic(lua.lua_toboolean(state, 1)),
    pause_music: () => {
      if (!pendingMusic) return;
      musicPaused = true;
      stopVoice(pendingMusic, true);
    },
    resume_music: () => {
      stopMusicEffects();
      musicPaused = false;
      if (getAudioContext()) {
        void startVoice(pendingMusic, musicGain);
      }
    },
    is_music_playing: () => Boolean(pendingMusic?.source && !musicPaused && ctx?.state === 'running'),
    set_music_volume: (state) => {
      musicVolume = clampVolume(lua.lua_tonumber(state, 1));
      if (musicGain) musicGain.gain.value = musicVolume;
    },
    get_music_volume: () => musicVolume,
    play_effect: (state) => playEffect(readLuaString(state, 1), lua.lua_toboolean(state, 2)),
    stop_effect: (state) => stopEffect(lua.lua_tonumber(state, 1)),
    stop_all_effects: () => {
      for (const handle of [...effectSources.keys()]) stopEffect(handle);
    },
    set_effects_volume: (state) => {
      effectsVolume = clampVolume(lua.lua_tonumber(state, 1));
      if (effectsGain) effectsGain.gain.value = effectsVolume;
    },
    get_effects_volume: () => effectsVolume,
    preload_effect: (state) => {
      void loadAudioBuffer(resolveAudioURL(readLuaString(state, 1)));
    },
    unload_effect: (state) => {
      const url = resolveAudioURL(readLuaString(state, 1));
      if (url) audioBufferCache.delete(url);
    },
    pause_all_effects: () => {
      for (const voice of effectSources.values()) {
        voice.paused = true;
        stopVoice(voice, true);
      }
    },
    resume_all_effects: () => {
      for (const voice of effectSources.values()) {
        voice.paused = false;
        void startVoice(voice, effectsGain);
      }
    },
  };

  register('__host_preload_spine', (state) => {
    const skel = readLuaString(state, 1);
    const atlas = lua.lua_isnoneornil(state, 2) ? '' : readLuaString(state, 2);
    if (skel) globalThis.__INU_PRELOAD_SPINE__?.(skel, atlas);
    return 0;
  });

  register('__host_spine_pending', (state) => {
    lua.lua_pushnumber(state, Number(globalThis.__INU_SPINE_PENDING__?.() || 0));
    return 1;
  });

  register('__host_set_sched_time_scale', (state) => {
    const scale = Number(lua.lua_tonumber(state, 1));
    globalThis.__INU_SCHED_TIME_SCALE__ = Number.isFinite(scale) && scale >= 0 ? scale : 1;
    return 0;
  });

  register('__host_get_graphics_quality', (state) => {
    const q = typeof globalThis.__INU_GET_GRAPHICS__ === 'function'
      ? String(globalThis.__INU_GET_GRAPHICS__() || 'high')
      : String(globalThis.localStorage?.getItem('inu_graphics_quality') || 'high');
    pushString(state, q);
    return 1;
  });

  register('__host_set_graphics_quality', (state) => {
    const raw = readLuaString(state, 1).toLowerCase().trim();
    const applied = typeof globalThis.__INU_SET_GRAPHICS__ === 'function'
      ? String(globalThis.__INU_SET_GRAPHICS__(raw) || raw)
      : raw;
    pushString(state, applied);
    return 1;
  });

  register('__host_get_vfx_level', (state) => {
    const v = String(globalThis.__INU_VFX_MODE__ || globalThis.localStorage?.getItem('inu_vfx_mode') || 'full');
    pushString(state, v);
    return 1;
  });

  register('__host_set_vfx_level', (state) => {
    const raw = readLuaString(state, 1).toLowerCase().trim();
    const applied = typeof globalThis.__INU_SET_VFX__ === 'function'
      ? String(globalThis.__INU_SET_VFX__(raw, true) || raw)
      : raw;
    pushString(state, applied);
    return 1;
  });

  register('__host_get_display_resolution', (state) => {
    const v = typeof globalThis.__INU_GET_DISPLAY_RES__ === 'function'
      ? String(globalThis.__INU_GET_DISPLAY_RES__() || 'auto')
      : String(globalThis.localStorage?.getItem('inu_display_res') || 'auto');
    pushString(state, v);
    return 1;
  });

  register('__host_set_display_resolution', (state) => {
    const raw = readLuaString(state, 1).toLowerCase().trim();
    const applied = typeof globalThis.__INU_SET_DISPLAY_RES__ === 'function'
      ? String(globalThis.__INU_SET_DISPLAY_RES__(raw) || raw)
      : raw;
    pushString(state, applied);
    return 1;
  });

  register('__host_get_screen_scale', (state) => {
    const v = typeof globalThis.__INU_GET_SCREEN_SCALE__ === 'function'
      ? String(globalThis.__INU_GET_SCREEN_SCALE__() || '100')
      : String(globalThis.localStorage?.getItem('inu_screen_scale') || '100');
    pushString(state, v);
    return 1;
  });

  register('__host_set_screen_scale', (state) => {
    const raw = readLuaString(state, 1).trim();
    const applied = typeof globalThis.__INU_SET_SCREEN_SCALE__ === 'function'
      ? String(globalThis.__INU_SET_SCREEN_SCALE__(raw) || raw)
      : raw;
    pushString(state, applied);
    return 1;
  });

  register('__host_is_fullscreen', (state) => {
    const fs = typeof globalThis.__INU_IS_FULLSCREEN__ === 'function' ? Boolean(globalThis.__INU_IS_FULLSCREEN__()) : false;
    lua.lua_pushboolean(state, fs ? 1 : 0);
    return 1;
  });

  register('__host_toggle_fullscreen', (state) => {
    const fs = typeof globalThis.__INU_TOGGLE_FULLSCREEN__ === 'function' ? Boolean(globalThis.__INU_TOGGLE_FULLSCREEN__()) : false;
    lua.lua_pushboolean(state, fs ? 1 : 0);
    return 1;
  });

  register('__host_get_app_version', (state) => {
    const ver = String(globalThis.__INU_APP_VERSION__ || 'r196');
    pushString(state, ver);
    return 1;
  });

  register('__host_get_platform_name', (state) => {
    const p = String(globalThis.__INU_PLATFORM__ || '').toLowerCase();
    const label = p === 'windows' ? 'Windows' : p === 'android' ? 'Android' : p === 'ios' ? 'iOS' : 'Web';
    pushString(state, label);
    return 1;
  });

  register('__host_check_update_now', (state) => {
    const cur = typeof globalThis.__INU_CHECK_UPDATE_NOW__ === 'function'
      ? String(globalThis.__INU_CHECK_UPDATE_NOW__() || '')
      : String(globalThis.__INU_APP_VERSION__ || '');
    pushString(state, cur);
    return 1;
  });

  register('__host_clear_cache_now', (state) => {
    const ok = typeof globalThis.__INU_CLEAR_CACHE_NOW__ === 'function' ? Boolean(globalThis.__INU_CLEAR_CACHE_NOW__()) : false;
    lua.lua_pushboolean(state, ok ? 1 : 0);
    return 1;
  });

  register('__host_trigger_pwa_install', (state) => {
    const platform = readLuaString(state, 1).toLowerCase().trim() || 'auto';
    try {
      if (globalThis.__INU_PWA_INSTALL__ && typeof globalThis.__INU_PWA_INSTALL__.trigger === 'function') {
        globalThis.__INU_PWA_INSTALL__.trigger(platform);
      }
    } catch { /* ignore */ }
    return 0;
  });

  // Real-time WebSocket bridge for ChatMng.lua (SocketManager / SocketListener)
  const chatSockets = new Map();
  let nextChatSockId = 1;
  let lastLiveSyncSig = '';

  function resolveLiveSyncUrl() {
    const pid = String(globalThis.__INU_ACTIVE_PLAYER_ID__ || '').trim();
    const qs = pid ? `?pid=${encodeURIComponent(pid)}` : '';
    const apiBase = String(globalThis.__INU_ACTIVE_API_BASE__ || globalThis.__INU_API_BASE__ || '').trim();
    if (apiBase) {
      try {
        const u = new URL(apiBase, globalThis.location?.href || 'https://localhost');
        return `${u.protocol}//${u.host}/api/live-sync${qs}`;
      } catch {}
    }
    if (globalThis.location?.origin) return `${globalThis.location.origin}/api/live-sync${qs}`;
    return `/api/live-sync${qs}`;
  }

  function dispatchLiveSync(data, fromPush = false) {
    if (!data || typeof data !== 'object') return;
    let sig = '';
    try {
      sig = JSON.stringify({
        t: data.TimedActivityOpenInfo || null,
        m: data.ModulesInfo || null,
        s: data.SystemConfig || null,
      });
    } catch {
      sig = String(Date.now());
    }
    const forceReason = fromPush && (data.Reason === 'reward' || data.Reason === 'email' || data.Reason === 'notices');
    if (!forceReason && sig === lastLiveSyncSig) return;
    const isInitialBaseline = lastLiveSyncSig === '' && !fromPush;
    lastLiveSyncSig = sig;
    if (isInitialBaseline) return;
    try {
      pushGlobalCall('__host_on_live_sync', [JSON.stringify(data)], 0);
    } catch (err) {
      console.warn('[LuaHostExtensions] live sync callback failed:', err);
    }
  }

  if (typeof globalThis.setInterval === 'function' && typeof globalThis.fetch === 'function') {
    if (globalThis.__inuLiveSyncTimer) {
      try { clearInterval(globalThis.__inuLiveSyncTimer); } catch {}
    }
    const hasLiveWsOpen = () => {
      for (const s of chatSockets.values()) {
        if (s && s.open && s.ws && s.ws.readyState === 1) return true;
      }
      return false;
    };
    const pollLiveSync = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (hasLiveWsOpen()) return;
      try {
        const res = await fetch(resolveLiveSyncUrl(), { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        if (json && json.ok) dispatchLiveSync(json, false);
      } catch {
        // ignore transient network errors
      }
    };
    setTimeout(pollLiveSync, 10000);
    globalThis.__inuLiveSyncTimer = setInterval(pollLiveSync, 45000);
  }

  function resolveChatWsUrl(host, port, channel = 'chat') {
    const cleanHost = String(host || '').trim();
    const numPort = Number(port || 0);
    const ch = String(channel || 'chat').trim().toLowerCase() || 'chat';

    // If caller supplied a full ws:// or wss:// URL, honor it directly.
    if (/^wss?:\/\//i.test(cleanHost)) {
      try {
        const direct = new URL(cleanHost);
        if (!direct.searchParams.has('channel')) direct.searchParams.set('channel', ch);
        return direct.toString();
      } catch {}
    }

    // Determine target path: keep custom /api/... path if embedded in host, else /api/goddomain or /api/chat
    let customPath = '';
    let hostPart = cleanHost;
    const slashIdx = hostPart.indexOf('/');
    if (slashIdx >= 0) {
      customPath = hostPart.slice(slashIdx);
      hostPart = hostPart.slice(0, slashIdx);
    }
    const defaultPath = ch === 'goddomain' ? '/api/goddomain' : '/api/chat';
    const wsPath = customPath && customPath.startsWith('/api/') ? customPath : defaultPath;
    const qs = `?channel=${encodeURIComponent(ch)}`;

    const apiBase = String(globalThis.__INU_ACTIVE_API_BASE__ || globalThis.__INU_API_BASE__ || '').trim();
    if (apiBase) {
      try {
        const u = new URL(apiBase, globalThis.location?.href || 'https://localhost');
        const proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
        return `${proto}//${u.host}${wsPath}${qs}`;
      } catch {
        // fall through
      }
    }
    // On browser pages served by Worker or localhost, route through page origin when
    // host is missing or a legacy IP/localhost so Chat & GodDomain share the Worker safely.
    const pageHost = globalThis.location?.host || '';
    const isPrivateOrLegacy = !hostPart || hostPart === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(hostPart);
    if (pageHost && isPrivateOrLegacy) {
      const proto = globalThis.location?.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${pageHost}${wsPath}${qs}`;
    }
    const finalHost = hostPart || globalThis.location?.hostname || '127.0.0.1';
    const isHttps = numPort === 443 || globalThis.location?.protocol === 'https:';
    const proto = isHttps ? 'wss:' : 'ws:';
    const portSuffix = numPort && numPort !== 80 && numPort !== 443 && !finalHost.includes(':') ? `:${numPort}` : '';
    return `${proto}//${finalHost}${portSuffix}${wsPath}${qs}`;
  }

  function openChatSocket(entry, isReconnect) {
    if (typeof globalThis.WebSocket !== 'function') {
      entry.events.push([3, 0, 'WebSocket unavailable']);
      return false;
    }
    try {
      if (entry.ws) {
        try { entry.ws.close(); } catch {}
      }
      const ws = new globalThis.WebSocket(entry.url);
      entry.ws = ws;
      ws.onopen = () => {
        entry.open = true;
        entry.events.push([isReconnect ? 6 : 1, 0, '']);
        while (entry.sendQueue.length > 0 && ws.readyState === 1) {
          const msg = entry.sendQueue.shift();
          try { ws.send(msg); } catch {}
        }
      };
      ws.onmessage = (ev) => {
        const text = typeof ev.data === 'string' ? ev.data : '';
        if (!text) return;
        let pkt = null;
        try {
          pkt = JSON.parse(text);
        } catch {}

        if (pkt && typeof pkt === 'object') {
          if (pkt.CommandType === 99 && pkt.Data && typeof pkt.Data === 'object') {
            dispatchLiveSync(pkt.Data, true);
            return;
          }
          const isChatFrame = pkt.CommandType !== undefined && pkt.ModuleName === undefined && pkt.InfoName === undefined;
          const isRpcFrame = pkt.ModuleName !== undefined || pkt.MethodName !== undefined || pkt.Status !== undefined || pkt.InfoName !== undefined || (pkt.Data && pkt.Data.InfoName !== undefined);

          if (entry.isExt) {
            // Dedicated SocketMng / GodDomain channel: ignore Chat broadcasts so they never collide.
            if (isChatFrame) return;
            const reqId = Number(pkt.Id ?? pkt.Tag ?? 0) || 0;
            let normalizedText = text;
            if (pkt.Code === undefined && pkt.Status !== undefined) {
              const normalized = {
                ...pkt,
                Code: Number(pkt.Status) || 0,
                Data: pkt.Data !== undefined ? pkt.Data : (pkt.Value !== undefined ? pkt.Value : {}),
              };
              try { normalizedText = JSON.stringify(normalized); } catch {}
            }
            entry.events.push([2, reqId, normalizedText]);
            return;
          } else {
            // Chat channel: ignore GodDomain / SocketMng RPC responses.
            if (isRpcFrame && !isChatFrame) return;
            if (pkt.CommandType === 3 && pkt.Data && typeof pkt.Data === 'object') {
              const d = pkt.Data;
              const key = String(
                d.MsgId ||
                `${d.ChannelType ?? ''}|${d.FromId ?? d.From?.Id ?? ''}|${d.Time ?? ''}|${String(d.Message ?? '').slice(0, 64)}`
              );
              if (!entry.seenMsgIds) entry.seenMsgIds = new Set();
              if (entry.seenMsgIds.has(key)) return;
              entry.seenMsgIds.add(key);
              if (entry.seenMsgIds.size > 200) {
                const first = entry.seenMsgIds.values().next().value;
                if (first !== undefined) entry.seenMsgIds.delete(first);
              }
            }
          }
        }
        entry.events.push([2, 0, text]);
      };
      ws.onerror = () => {
        entry.events.push([isReconnect ? 7 : 3, 0, 'socket error']);
      };
      ws.onclose = () => {
        entry.open = false;
        if (!entry.destroyed) entry.events.push([4, 0, '']);
      };
      return true;
    } catch (err) {
      entry.events.push([3, 0, String(err?.message || err)]);
      return false;
    }
  }

  register('__host_ws_connect', (state) => {
    const host = readLuaString(state, 1);
    const port = lua.lua_isnoneornil(state, 2) ? 0 : Number(lua.lua_tonumber(state, 2));
    const channel = lua.lua_isnoneornil(state, 3) ? 'chat' : (readLuaString(state, 3) || 'chat');
    const isExt = channel !== 'chat';
    const id = nextChatSockId++;
    const entry = {
      id,
      channel,
      isExt,
      url: resolveChatWsUrl(host, port, channel),
      ws: null,
      open: false,
      destroyed: false,
      sendQueue: [],
      events: [],
    };
    chatSockets.set(id, entry);
    const ok = openChatSocket(entry, false);
    lua.lua_pushnumber(state, ok ? id : 0);
    return 1;
  });

  register('__host_ws_reconnect', (state) => {
    const id = Number(lua.lua_tonumber(state, 1));
    const entry = chatSockets.get(id);
    if (!entry || entry.destroyed) {
      lua.lua_pushboolean(state, false);
      return 1;
    }
    const ok = openChatSocket(entry, true);
    lua.lua_pushboolean(state, ok);
    return 1;
  });

  register('__host_ws_send', (state) => {
    const id = Number(lua.lua_tonumber(state, 1));
    const msg = readLuaString(state, 2);
    const entry = chatSockets.get(id);
    if (!entry || entry.destroyed) return 0;
    if (entry.ws && entry.ws.readyState === 1) {
      try { entry.ws.send(msg); } catch {}
    } else if (entry.sendQueue.length < 64) {
      entry.sendQueue.push(msg);
    }
    return 0;
  });

  register('__host_ws_close', (state) => {
    const id = Number(lua.lua_tonumber(state, 1));
    const entry = chatSockets.get(id);
    if (entry) {
      entry.destroyed = true;
      entry.events.length = 0;
      entry.sendQueue.length = 0;
      try { entry.ws?.close(); } catch {}
      chatSockets.delete(id);
    }
    return 0;
  });

  register('__host_ws_poll', (state) => {
    const id = Number(lua.lua_tonumber(state, 1));
    const entry = chatSockets.get(id);
    if (!entry || entry.events.length === 0) return 0;
    const item = entry.events.shift();
    const evCode = item[0];
    const msgId = item.length >= 3 ? item[1] : 0;
    const payload = item.length >= 3 ? item[2] : item[1];
    lua.lua_pushnumber(state, evCode);
    lua.lua_pushstring(state, to_luastring(String(payload ?? '')));
    lua.lua_pushnumber(state, Number(msgId) || 0);
    return 3;
  });

  // Web IPlatform SDK bridge (Recharge confirmation modal, openUrl, copyWords, sdkModuleOpt, share)
  const pendingPlatformCallbacks = [];
  let webToastTimer = null;

  function showWebToast(message) {
    if (typeof document === 'undefined') return;
    const text = String(message || '').trim();
    if (!text) return;
    let el = document.getElementById('pwa-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pwa-toast';
      el.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:1000005;padding:10px 18px;border-radius:999px;background:rgba(18,12,28,0.95);border:1px solid rgba(245,197,66,0.6);color:#f8ead6;font:700 13px system-ui,sans-serif;pointer-events:none;transition:opacity 0.2s;';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList?.add('show');
    el.style.opacity = '1';
    clearTimeout(webToastTimer);
    webToastTimer = setTimeout(() => {
      el.classList?.remove('show');
      if (!el.classList || !el.classList.contains('show')) el.style.opacity = '';
    }, 3000);
  }

  function showWebRechargeDialog(infoObj, cbId) {
    if (typeof document === 'undefined' || !document.body) {
      pendingPlatformCallbacks.push([cbId, 'confirm']);
      return;
    }
    const existing = document.getElementById('inu-web-recharge-modal');
    if (existing) existing.remove();

    const isMonthCard = Number(infoObj.MothCard || infoObj.MonthCard || 0) === 1;
    const productName = String(infoObj.ProductName || (isMonthCard ? 'Thẻ Tháng' : 'Kim Cương'));
    const buyNum = Number(infoObj.BuyNum || 0);
    const presentNum = Number(infoObj.PresentNum || 0);
    const price = Number(infoObj.Price || 0);
    const orderId = String(infoObj.OrderID || infoObj.OrderId || '');

    const overlay = document.createElement('div');
    overlay.id = 'inu-web-recharge-modal';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1000002;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(6,4,12,0.8);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8ead6;';

    const card = document.createElement('div');
    card.style.cssText = 'width:100%;max-width:390px;border-radius:16px;padding:18px 20px;background:linear-gradient(165deg,#241730 0%,#140d1e 100%);border:1.5px solid rgba(245,197,66,0.52);box-shadow:0 22px 60px rgba(0,0,0,0.75);';

    const title = document.createElement('h3');
    title.textContent = isMonthCard ? 'Xác nhận kích hoạt Thẻ Tháng' : 'Xác nhận Nạp Kim Cương (Web)';
    title.style.cssText = 'margin:0 0 10px;font-size:16px;font-weight:800;color:#f5c542;';
    card.appendChild(title);

    const details = document.createElement('div');
    details.style.cssText = 'display:flex;flex-direction:column;gap:6px;padding:12px;border-radius:10px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.09);font-size:13px;line-height:1.45;margin-bottom:14px;';

    const addRow = (label, value, highlight = false) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;gap:10px;';
      const l = document.createElement('span');
      l.textContent = label;
      l.style.color = '#bfb2ce';
      const v = document.createElement('b');
      v.textContent = value;
      v.style.color = highlight ? '#f5c542' : '#f8ead6';
      v.style.textAlign = 'right';
      row.appendChild(l);
      row.appendChild(v);
      details.appendChild(row);
    };
    addRow('Gói sản phẩm:', productName, true);
    if (!isMonthCard && buyNum > 0) {
      addRow('Kim Cương nhận:', `${buyNum.toLocaleString('vi-VN')}${presentNum > 0 ? ` (+${presentNum.toLocaleString('vi-VN')} tặng)` : ''}`, true);
    }
    if (price > 0) {
      addRow('Mệnh giá gói:', `${price.toLocaleString('vi-VN')}`);
    }
    if (orderId) {
      addRow('Mã đơn:', orderId.length > 22 ? `${orderId.slice(0, 20)}…` : orderId);
    }
    card.appendChild(details);

    const note = document.createElement('p');
    note.textContent = 'Hệ thống Web sẽ xác nhận đơn trực tiếp và cộng Kim Cương / VIP vào tài khoản của bạn ngay lập tức.';
    note.style.cssText = 'margin:0 0 14px;font-size:12px;color:#c9bdd8;line-height:1.4;';
    card.appendChild(note);

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;justify-content:flex-end;gap:10px;';

    let settled = false;
    const settle = (status) => {
      if (settled) return;
      settled = true;
      overlay.remove();
      pendingPlatformCallbacks.push([cbId, status]);
    };

    const btnCancel = document.createElement('button');
    btnCancel.type = 'button';
    btnCancel.textContent = 'Hủy';
    btnCancel.style.cssText = 'padding:9px 16px;border-radius:10px;border:1px solid rgba(255,255,255,0.18);background:transparent;color:#d6cbe4;font-size:13px;font-weight:700;cursor:pointer;';
    btnCancel.addEventListener('click', () => settle('cancel'));

    const btnConfirm = document.createElement('button');
    btnConfirm.type = 'button';
    btnConfirm.textContent = 'Xác nhận nạp';
    btnConfirm.style.cssText = 'padding:9px 18px;border-radius:10px;border:none;background:linear-gradient(135deg,#f5c542 0%,#e08e24 100%);color:#1a0f08;font-size:13px;font-weight:800;cursor:pointer;';
    btnConfirm.addEventListener('click', () => settle('confirm'));

    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay) settle('cancel');
    });

    actions.appendChild(btnCancel);
    actions.appendChild(btnConfirm);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
  }

  register('__host_iplatform_recharge', (state) => {
    const rawInfo = readLuaString(state, 1);
    const cbId = Number(lua.lua_tonumber(state, 2)) || 0;
    let infoObj = {};
    try { infoObj = JSON.parse(rawInfo || '{}') || {}; } catch {}
    showWebRechargeDialog(infoObj, cbId);
    return 0;
  });

  register('__host_iplatform_open_url', (state) => {
    const rawUrl = readLuaString(state, 1).trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      showWebToast('Liên kết hiện không khả dụng trên bản Web.');
      lua.lua_pushboolean(state, false);
      return 1;
    }
    try {
      const win = globalThis.open?.(rawUrl, '_blank', 'noopener,noreferrer');
      if (!win) {
        showWebToast('Trình duyệt đã chặn cửa sổ bật lên.');
      }
      lua.lua_pushboolean(state, true);
    } catch {
      showWebToast('Không thể mở liên kết.');
      lua.lua_pushboolean(state, false);
    }
    return 1;
  });

  register('__host_iplatform_copy_words', (state) => {
    const text = readLuaString(state, 1);
    let copied = false;
    try {
      const legacyCopy = () => {
        if (typeof document === 'undefined' || !document.body) return false;
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        document.body.appendChild(ta);
        try {
          ta.focus();
          ta.select();
          ta.setSelectionRange(0, text.length);
          return document.execCommand('copy');
        } catch {
          return false;
        } finally {
          ta.remove();
        }
      };

      if (globalThis.navigator?.clipboard?.writeText) {
        globalThis.navigator.clipboard.writeText(text).then(() => {
          showWebToast('Đã sao chép vào bộ nhớ tạm!');
        }).catch(() => {
          if (legacyCopy()) {
            showWebToast('Đã sao chép vào bộ nhớ tạm!');
          } else {
            showWebToast('Trình duyệt chặn sao chép, hãy ghi lại: ' + text);
          }
        });
        copied = true;
      } else {
        copied = legacyCopy();
        if (copied) {
          showWebToast('Đã sao chép vào bộ nhớ tạm!');
        }
      }
    } catch { /* ignore */ }
    lua.lua_pushboolean(state, copied);
    return 1;
  });

  register('__host_iplatform_sdk_module', (state) => {
    const modName = readLuaString(state, 1).trim();
    const labelMap = {
      GameForum: 'Diễn đàn game',
      UserCenter: 'Trung tâm tài khoản',
      UserFeedback: 'Phản hồi người chơi',
      OfficialWebsite: 'Trang chủ',
      FanZone: 'Cộng đồng người chơi',
    };
    const label = labelMap[modName] || modName || 'SDK';
    showWebToast(`${label} đang hoạt động ở chế độ Web.`);
    return 0;
  });

  register('__host_iplatform_share', (state) => {
    const rawInfo = readLuaString(state, 1);
    const cbId = Number(lua.lua_tonumber(state, 2)) || 0;
    let infoObj = {};
    try { infoObj = JSON.parse(rawInfo || '{}') || {}; } catch {}
    const shareTitle = String(infoObj.Title || 'InuYasha — Khuyển Dạ Xoa');
    const shareText = String(infoObj.Text || 'Cùng chiến đấu trong thế giới InuYasha Web!');
    const shareUrl = String(infoObj.Url || globalThis.location?.href || '');
    const finish = () => {
      showWebToast('Đã chia sẻ thành công!');
      if (cbId > 0) pendingPlatformCallbacks.push([cbId, '{"result":"success","message":0}']);
    };
    try {
      if (globalThis.navigator?.share) {
        globalThis.navigator.share({ title: shareTitle, text: shareText, url: shareUrl })
          .then(finish)
          .catch(() => {
            if (cbId > 0) pendingPlatformCallbacks.push([cbId, '{"result":"success","message":0}']);
          });
      } else {
        if (globalThis.navigator?.clipboard?.writeText && shareUrl) {
          globalThis.navigator.clipboard.writeText(`${shareText} ${shareUrl}`).catch(() => {});
        }
        finish();
      }
    } catch {
      finish();
    }
    return 0;
  });

  register('__host_iplatform_poll_cb', (state) => {
    if (pendingPlatformCallbacks.length === 0) return 0;
    const [cbId, payload] = pendingPlatformCallbacks.shift();
    lua.lua_pushnumber(state, Number(cbId) || 0);
    lua.lua_pushstring(state, to_luastring(String(payload ?? '')));
    return 2;
  });

  for (const [name, invoke] of Object.entries(audioBindings)) {
    register(`__host_audio_${name}`, (state) => {
      const result = invoke(state);
      if (typeof result === 'boolean') lua.lua_pushboolean(state, result);
      else if (typeof result === 'number') lua.lua_pushnumber(state, result);
      else return 0;
      return 1;
    });
  }

  vm.execute(EXTENSIONS_LUA, 'LuaHostExtensions');
  return vm;
}

const EXTENSIONS_LUA = String.raw`
-- Round 24: connect the LuaBridge audio stubs to WebAudio.
do
  local engine = SimpleAudioEngine
  local stub_index = engine.__index
  local methods = {}
  local bindings = {
    playMusic = __host_audio_play_music,
    stopMusic = __host_audio_stop_music,
    pauseMusic = __host_audio_pause_music,
    resumeMusic = __host_audio_resume_music,
    isMusicPlaying = __host_audio_is_music_playing,
    setMusicVolume = __host_audio_set_music_volume,
    getMusicVolume = __host_audio_get_music_volume,
    playEffect = __host_audio_play_effect,
    stopEffect = __host_audio_stop_effect,
    stopAllEffects = __host_audio_stop_all_effects,
    setEffectsVolume = __host_audio_set_effects_volume,
    getEffectsVolume = __host_audio_get_effects_volume,
    preloadMusic = __host_audio_preload_effect,
    preloadEffect = __host_audio_preload_effect,
    unloadEffect = __host_audio_unload_effect,
    pauseAllEffects = __host_audio_pause_all_effects,
    resumeAllEffects = __host_audio_resume_all_effects,
  }
  for name, binding in pairs(bindings) do
    local invoke = binding
    methods[name] = function(_, ...) return invoke(...) end
    audio[name] = invoke
  end
  engine.__index = function(self, key)
    return methods[key] or stub_index(self, key)
  end
  cc.SimpleAudioEngine = engine
  audio.playSound = audio.playEffect
  audio.stopSound = audio.stopEffect
  audio.preloadSound = audio.preloadEffect
end

local __host_log = __host_log or function(...) print(...) end

-- Standard Cocos2d-x tolua global table definitions
tolua = tolua or {}
function tolua.isnull(obj)
  if type(obj) ~= "table" then return true end
  return rawget(obj, "_destroyed") == true or rawget(obj, "_isDestroyed") == true
end
function tolua.cast(obj, typeName)
  return obj
end
function tolua.type(obj)
  if type(obj) == "table" then
    return rawget(obj, "__cname") or rawget(obj, "_className") or "table"
  end
  return type(obj)
end
function tolua.getpeer(obj)
  if type(obj) ~= "table" then return nil end
  return rawget(obj, "_peer")
end

function tolua.setpeer(obj, peer)
  if type(obj) ~= "table" then return end

  rawset(obj, "_peer", peer)
  if rawget(obj, "_peerLookupInstalled") then return end

  local oldmt = getmetatable(obj)
  local oldindex = oldmt and oldmt.__index
  local newmt = {}
  if oldmt then
    for k, v in pairs(oldmt) do newmt[k] = v end
  end
  newmt.__index = function(target, key)
    local currentPeer = rawget(target, "_peer")
    if currentPeer then
      local value = currentPeer[key]
      if value ~= nil then return value end
    end
    if type(oldindex) == "function" then
      return oldindex(target, key)
    elseif type(oldindex) == "table" then
      return oldindex[key]
    end
    return nil
  end
  setmetatable(obj, newmt)
  rawset(obj, "_peerLookupInstalled", true)
end
function tolua.inherits(obj, className)
  if type(obj) ~= "table" then return false end
  local cur = obj
  local depth = 0
  while type(cur) == "table" and depth < 12 do
    if rawget(cur, "__cname") == className or rawget(cur, "_className") == className then return true end
    local mt = getmetatable(cur)
    cur = mt and mt.__index or nil
    depth = depth + 1
  end
  return false
end

-- Safe RFC 8259 JSON encoder to prevent bad escaped character syntax errors
local safe_json_encode

local function escape_json_string(s)
  s = tostring(s or "")
  return '"' .. string.gsub(s, '[%z\1-\31\\"]', function(c)
    if c == '"' then return '\\"'
    elseif c == '\\' then return '\\\\'
    elseif c == '\n' then return '\\n'
    elseif c == '\r' then return '\\r'
    elseif c == '\t' then return '\\t'
    elseif c == '\b' then return '\\b'
    elseif c == '\f' then return '\\f'
    else
      return string.format("\\u%04x", string.byte(c))
    end
  end) .. '"'
end

safe_json_encode = function(val, depth, seen, maxDepth)
  depth = depth or 0
  maxDepth = maxDepth or 20
  if depth > maxDepth then return "null" end
  local t = type(val)
  if t == "nil" then
    return "null"
  elseif t == "boolean" then
    return val and "true" or "false"
  elseif t == "number" then
    if val ~= val or val == math.huge or val == -math.huge then
      return "0"
    end
    return tostring(val)
  elseif t == "string" then
    return escape_json_string(val)
  elseif t == "table" then
    seen = seen or {}
    if seen[val] then return "null" end
    seen[val] = true

    local is_array = rawget(val, "_isArray") == true or val._isArray == true
    if not is_array then
      if val[1] ~= nil or #val > 0 then
        is_array = true
      end
    end

    if is_array then
      local parts = {}
      local len = #val
      for i = 1, len do
        local v = val[i]
        local vt = type(v)
        if vt == "function" or vt == "userdata" or vt == "thread" then
          table.insert(parts, "null")
        else
          table.insert(parts, safe_json_encode(v, depth + 1, seen, maxDepth))
        end
      end
      seen[val] = nil
      return "[" .. table.concat(parts, ",") .. "]"
    else
      local parts = {}
      for k, v in pairs(val) do
        local kt = type(k)
        local vt = type(v)
        if (kt == "string" or kt == "number") and vt ~= "function" and vt ~= "userdata" and vt ~= "thread" then
          local key_str = escape_json_string(tostring(k))
          local val_str = safe_json_encode(v, depth + 1, seen, maxDepth)
          table.insert(parts, key_str .. ":" .. val_str)
        end
      end
      seen[val] = nil
      return "{" .. table.concat(parts, ",") .. "}"
    end
  else
    return "null"
  end
end

json = json or {}
json.encode = safe_json_encode
json.decode = __host_json_decode
cjson = cjson or {}
cjson.encode = safe_json_encode
cjson.decode = __host_json_decode
_G.__host_json_encode = safe_json_encode
_G.__host_json_decode = __host_json_decode
_G.cjson = cjson
_G.json = json
package.loaded["cjson"] = cjson
package.preload["cjson"] = function() return cjson end
package.loaded["json"] = json
package.loaded["cocos.cocos2d.json"] = json
do
  local function integer_value(v)
    v = tonumber(v)
    if v == nil or v ~= v or v == math.huge or v == -math.huge or v % 1 ~= 0 then
      return nil
    end
    return v
  end

  local function to_u32(v)
    v = integer_value(v)
    if v == nil then return nil end
    local m = math.fmod(v, 4294967296.0)
    if m < 0 then m = m + 4294967296.0 end
    return m + 0.0
  end

  local function to_i32(v)
    local m = to_u32(v)
    if m == nil then return nil end
    return (m >= 2147483648.0) and math.floor(m - 4294967296.0) or math.floor(m)
  end

  local function u32_from_i32(i)
    return (i < 0) and (i + 4294967296.0) or (i + 0.0)
  end

  local Bit32Mod = {}

  function Bit32Mod:_number2Bit32(number)
    local m = to_u32(number)
    if m == nil then return nil end
    return math.floor(m) + 0.0
  end

  function Bit32Mod:_xor(a, b)
    local x, y = to_i32(a), to_i32(b)
    if x == nil or y == nil then return nil end
    return u32_from_i32(x ~ y)
  end

  local function fold_bits(op, acc, ...)
    for index = 1, select("#", ...) do
      local value = to_i32(select(index, ...))
      if value == nil then return nil end
      acc = op(acc, value)
    end
    return u32_from_i32(acc)
  end

  local function xor_bits(a, b) return a ~ b end
  local function and_bits(a, b) return a & b end
  local function or_bits(a, b) return a | b end

  function Bit32Mod.bxor(...)
    if select("#", ...) < 2 then return nil end
    return fold_bits(xor_bits, 0, ...)
  end

  function Bit32Mod.band(...)
    return fold_bits(and_bits, -1, ...)
  end

  function Bit32Mod.bor(...)
    return fold_bits(or_bits, 0, ...)
  end

  function Bit32Mod.btest(...)
    local result = Bit32Mod.band(...)
    if result == nil then return nil end
    return result ~= 0
  end

  function Bit32Mod.bnot(x)
    local i = to_i32(x)
    if i == nil then return nil end
    return u32_from_i32(~i)
  end

  local function rotate(x, disp, right)
    local i, d = to_i32(x), integer_value(disp)
    if i == nil or d == nil then return nil end
    local n = math.floor(d % 32)
    if n == 0 then return u32_from_i32(i) end
    if right then n = 32 - n end
    return u32_from_i32((i << n) | (i >> (32 - n)))
  end

  function Bit32Mod.lrotate(x, disp)
    return rotate(x, disp, false)
  end

  function Bit32Mod.rrotate(x, disp)
    return rotate(x, disp, true)
  end

  local function logical_shift(x, disp, right)
    local i, d = to_i32(x), integer_value(disp)
    if i == nil or d == nil then return nil end
    if d <= -32 or d >= 32 then return 0.0 end
    local n = math.floor(d)
    if right then n = -n end
    return u32_from_i32(i << n)
  end

  function Bit32Mod.lshift(x, disp)
    return logical_shift(x, disp, false)
  end

  function Bit32Mod.rshift(x, disp)
    return logical_shift(x, disp, true)
  end

  function Bit32Mod.arshift(x, disp)
    local i, d = to_i32(x), integer_value(disp)
    if i == nil or d == nil then return nil end
    if d <= -32 then return 0.0 end
    if d <= 0 then return u32_from_i32(i << math.floor(-d)) end
    if d >= 32 then return u32_from_i32(i < 0 and -1 or 0) end
    local n = math.floor(d)
    local result = i >> n
    if i < 0 then result = result | (-1 << (32 - n)) end
    return u32_from_i32(result)
  end

  local function field_mask(field, width)
    local f = integer_value(field)
    local w = width == nil and 1 or integer_value(width)
    if f == nil or w == nil or f < 0 or f >= 32 or w < 1 or w > 32 - f then
      return nil
    end
    return math.floor(f), -1 >> (32 - math.floor(w))
  end

  function Bit32Mod.extract(n, field, width)
    local i = to_i32(n)
    local f, mask = field_mask(field, width)
    if i == nil or f == nil then return nil end
    return u32_from_i32((i >> f) & mask)
  end

  function Bit32Mod.replace(n, v, field, width)
    local i, j = to_i32(n), to_i32(v)
    local f, mask = field_mask(field, width)
    if i == nil or j == nil or f == nil then return nil end
    return u32_from_i32((i & ~(mask << f)) | ((j & mask) << f))
  end

  -- The boot cache searcher precedes preload. require checks loaded first.
  _G.bit32 = Bit32Mod
  package.loaded["bit32"] = Bit32Mod
  package.preload["bit32"] = function() return Bit32Mod end
  package.loaded["CSCommon.LMMath.Bit32"] = Bit32Mod
  package.preload["CSCommon.LMMath.Bit32"] = function() return Bit32Mod end

  -- CreateRandom passes unsigned results through AryConversion with %08x.
  -- Format two integer halves when a word exceeds Fengari's signed range.
  -- Also match Lua 5.1 behavior for integer specifiers (%d/%i/%u/%o/%x/%X/%c):
  -- truncate floats/numeric strings and handle values exceeding Fengari's 32-bit integer range.
  local original_format = string.format
  string.format = function(fmt, ...)
    if fmt == "%08x" and select("#", ...) == 1 then
      local value = ...
      if type(value) == "number" and value >= 2147483648.0
          and value < 4294967296.0 and value % 1 == 0 then
        local high = math.floor(value / 65536.0)
        local low = math.floor(value - high * 65536.0)
        return original_format("%04x%04x", high, low)
      end
    end
    local ok, res = pcall(original_format, fmt, ...)
    if ok then
      return res
    end
    if type(fmt) == "string" and tostring(res):find("no integer representation", 1, true) then
      local n = select("#", ...)
      local args = { ... }
      local out = {}
      local pos = 1
      local len = #fmt
      local idx = 0
      while pos <= len do
        local p = fmt:find("%", pos, true)
        if not p then
          out[#out + 1] = fmt:sub(pos)
          break
        end
        if p > pos then
          out[#out + 1] = fmt:sub(pos, p - 1)
        end
        if fmt:sub(p + 1, p + 1) == "%" then
          out[#out + 1] = "%%"
          pos = p + 2
        else
          local s, e, spec = fmt:find("^%%[-+#0 ]*%d*%.?%d*[lhjztL]*([a-zA-Z])", p)
          if s then
            local token = fmt:sub(s, e)
            idx = idx + 1
            if idx <= n and (spec == "d" or spec == "i" or spec == "u" or spec == "o" or spec == "x" or spec == "X" or spec == "c") then
              local raw = args[idx]
              local num = type(raw) == "number" and raw or (type(raw) == "string" and tonumber(raw) or nil)
              if num ~= nil then
                local iv = (num ~= num or num == math.huge or num == -math.huge)
                  and 0
                  or (num >= 0 and math.floor(num) or math.ceil(num))
                local ti = math.tointeger(iv)
                if ti ~= nil then
                  args[idx] = ti
                  out[#out + 1] = token
                elseif spec == "d" or spec == "i" or spec == "u" then
                  args[idx] = iv
                  out[#out + 1] = "%.0f"
                elseif spec == "x" or spec == "X" then
                  local hi = math.floor(math.abs(iv) / 65536.0)
                  local lo = math.floor(math.abs(iv) - hi * 65536.0)
                  local hx = original_format(spec == "X" and "%X%04X" or "%x%04x", math.tointeger(hi) or 0, math.tointeger(lo) or 0)
                  args[idx] = iv < 0 and ("-" .. hx) or hx
                  out[#out + 1] = "%s"
                else
                  args[idx] = 0
                  out[#out + 1] = token
                end
              else
                out[#out + 1] = token
              end
            else
              out[#out + 1] = token
            end
            pos = e + 1
          else
            out[#out + 1] = "%"
            pos = p + 1
          end
        end
      end
      local fixedFmt = table.concat(out)
      local ok2, res2 = pcall(original_format, fixedFmt, table.unpack(args, 1, n))
      if ok2 then
        return res2
      end
      error(res2, 2)
    end
    error(res, 2)
  end
end
if not _G.__inuSafeTablePolyfills then
  _G.__inuSafeTablePolyfills = true
  table.getn = function(t) return type(t) == "table" and #t or 0 end
  function table.maxn(t)
    if type(t) ~= "table" then return 0 end
    local m = #t
    for k in pairs(t) do
      if type(k) == "number" and k > m then m = k end
    end
    return m
  end
  table.max = table.maxn
end
table.foreach = table.foreach or function(t, f) if type(t) ~= "table" or type(f) ~= "function" then return nil end for k, v in pairs(t) do local r = f(k, v) if r ~= nil then return r end end return nil end
table.foreachi = table.foreachi or function(t, f) if type(t) ~= "table" or type(f) ~= "function" then return nil end for i = 1, #t do local r = f(i, t[i]) if r ~= nil then return r end end return nil end
if not _G.__r47_safe_table_remove then
  _G.__r47_safe_table_remove = true
  local _orig_table_remove = table.remove
  table.remove = function(list, pos)
    if type(list) ~= "table" then return nil end
    local n = #list
    if pos == nil then
      if n == 0 then return nil end
      return _orig_table_remove(list)
    end
    pos = math.floor(tonumber(pos) or 0)
    if not (pos >= 1 and pos <= n) then
      return nil
    end
    return _orig_table_remove(list, pos)
  end
end
math.log10 = math.log10 or function(x) return math.log(x, 10) end
math.ldexp = math.ldexp or function(x, exp) return x * (2 ^ exp) end
math.frexp = math.frexp or function(x) if x == 0 then return 0, 0 end local e = math.floor(math.log(math.abs(x)) / math.log(2)) + 1; local m = x / (2 ^ e); if math.abs(m) >= 1 then m = m / 2; e = e + 1 elseif math.abs(m) < 0.5 then m = m * 2; e = e - 1 end; return m, e end
math.cosh = math.cosh or function(x) return (math.exp(x) + math.exp(-x)) * 0.5 end
math.sinh = math.sinh or function(x) return (math.exp(x) - math.exp(-x)) * 0.5 end
math.tanh = math.tanh or function(x) local e2 = math.exp(2 * x); if e2 == math.huge then return 1 end; return (e2 - 1) / (e2 + 1) end
local function trunc_int_51(v)
  if type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge then
    return (v >= 0) and math.floor(v) or math.ceil(v)
  end
  return v
end
do
  local orig_random = math.random
  math.random = function(...)
    local argc = select("#", ...)
    if argc == 0 then return orig_random() end
    if argc == 1 then return orig_random(trunc_int_51((...))) end
    if argc == 2 then
      local m, n = ...
      m, n = trunc_int_51(m), trunc_int_51(n)
      -- Collapse an inverted interval to its lower bound.
      if type(m) == "number" and type(n) == "number" and m > n then
        return m
      end
      return orig_random(m, n)
    end
    return orig_random(...)
  end
end
do
  local orig_date, orig_sub, orig_rep = os.date, string.sub, string.rep
  os.date = function(fmt, t)
    if t ~= nil then return orig_date(fmt, trunc_int_51(t)) end
    if fmt ~= nil then return orig_date(fmt) end
    return orig_date()
  end
  string.sub = function(s, i, ...)
    if select("#", ...) == 0 then return orig_sub(s, trunc_int_51(i)) end
    return orig_sub(s, trunc_int_51(i), trunc_int_51((...)))
  end
  string.rep = function(s, n, ...)
    if select("#", ...) == 0 then return orig_rep(s, trunc_int_51(n)) end
    return orig_rep(s, trunc_int_51(n), ...)
  end
end
do
  local old_format = string.format
  local int_specs = { d = true, i = true, u = true, x = true, X = true, o = true }
  string.format = function(fmt, ...)
    if type(fmt) ~= "string" then return old_format(fmt, ...) end
    -- NumberToBigUnit in CommonFunc.lua passes "%.<d> M" (missing "f") when gold/diamond >= 1e6.
    fmt = string.gsub(fmt, "(%%%.%d+) (%u)", "%1f %2")
    local n = select("#", ...)
    if n == 0 then return old_format(fmt) end
    local args = { ... }
    local arg_idx = 1
    local i = 1
    local len = #fmt
    while i <= len and arg_idx <= n do
      local s = string.find(fmt, "%", i, true)
      if not s then break end
      if string.sub(fmt, s + 1, s + 1) == "%" then
        i = s + 2
      else
        local _, e, spec = string.find(fmt, "^%%[%+%- 0#]*%d*%.?%d*([cdiouxXaAeEfFgGqs])", s)
        if spec then
          if int_specs[spec] then
            local v = args[arg_idx]
            if type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge then
              args[arg_idx] = (v >= 0) and math.floor(v) or math.ceil(v)
            end
          end
          arg_idx = arg_idx + 1
          i = e + 1
        else
          i = s + 1
        end
      end
    end
    return old_format(fmt, table.unpack(args, 1, n))
  end
end

local NodeMethods = NodeMethods or {}

-- Lua 5.1 prints integral floating-point values without a trailing ".0".
-- Preserve the original behavior for every other value, including tables.
do
  local original_tostring = tostring
  tostring = function(value)
    if type(value) == "number" and value == value
        and value ~= math.huge and value ~= -math.huge
        and value == math.floor(value) then
      local result = original_tostring(value)
      return (string.gsub(result, "%.0$", ""))
    end
    return original_tostring(value)
  end
end

local function noop_stub(self, ...) return self end
function NodeMethods:retain() return self end
function NodeMethods:release() return self end
function NodeMethods:autorelease() return self end

local function strip_self(first, ...)
  if first == NodeMethods then return ... end
  return first, ...
end
local function image_size(path)
  if __host_get_image_size then
    local ok, w, h = pcall(__host_get_image_size, path)
    if ok then return w, h end
  end
  return nil, nil
end
local function get_path(path)
  if __host_resolve_res then
    local ok, resolved = pcall(__host_resolve_res, path)
    if ok and resolved then return resolved end
  end
  return path
end
local function extract_tex(value)
  if type(value) == "string" then return value end
  if type(value) == "table" then return rawget(value, "_texture") end
  return nil
end
local function size_table(w, h)
  return { width = tonumber(w) or 64, height = tonumber(h) or 64 }
end
local function texture_obj(path)
  local w, h = image_size(path)
  return {
    _texture = tostring(path or ""), _w = w or 64, _h = h or 64,
    getContentSize = function(self) return size_table(self._w, self._h) end,
    getContentSizeInPixels = function(self) return size_table(self._w, self._h) end,
    getPixelsWide = function(self) return self._w end,
    getPixelsHigh = function(self) return self._h end,
    retain = function(self) return self end,
    release = function(self) return self end,
    autorelease = function(self) return self end,
  }
end
local function frame_obj(name)
  local t = texture_obj(name)
  return {
    _texture = t._texture, _w = t._w, _h = t._h,
    getOriginalSize = function(self) return size_table(self._w, self._h) end,
    getOriginalSizeInPixels = function(self) return size_table(self._w, self._h) end,
    getRect = function(self) return { x = 0, y = 0, width = self._w, height = self._h } end,
    getRectInPixels = function(self) return { x = 0, y = 0, width = self._w, height = self._h } end,
    getContentSize = function(self) return size_table(self._w, self._h) end,
    getContentSizeInPixels = function(self) return size_table(self._w, self._h) end,
    getTexture = function(self) return texture_obj(name) end,
    retain = function(self) return self end,
    release = function(self) return self end,
    autorelease = function(self) return self end,
  }
end

__next_node_id = 0
__node_registry = setmetatable({}, { __mode = "v" })
local __graph_rev = 1

local function mark_node_dirty(node)
  if type(node) ~= "table" then return node end
  __graph_rev = __graph_rev + 1
  local cur = node
  local depth = 0
  while type(cur) == "table" and depth < 64 do
    rawset(cur, "_dirtyRev", __graph_rev)
    local host = rawget(cur, "_stencilHost")
    if type(host) == "table" then
      local hcur = host
      local hdepth = 0
      while type(hcur) == "table" and hdepth < 32 do
        rawset(hcur, "_dirtyRev", __graph_rev)
        hcur = rawget(hcur, "_parent")
        hdepth = hdepth + 1
      end
    end
    cur = rawget(cur, "_parent")
    depth = depth + 1
  end
  return node
end
_G.__host_mark_node_dirty = mark_node_dirty

local function register_node(inst)
  if type(inst) ~= "table" then return inst end
  if not rawget(inst, "_nodeId") then
    __next_node_id = __next_node_id + 1
    rawset(inst, "_nodeId", __next_node_id)
  end
  if not rawget(inst, "_dirtyRev") then
    __graph_rev = __graph_rev + 1
    rawset(inst, "_dirtyRev", __graph_rev)
  end
  __node_registry[rawget(inst, "_nodeId")] = inst
  return inst
end

local function register_node_tree(node, depth)
  depth = depth or 0
  if type(node) ~= "table" or depth > 128 then return end
  rawset(node, "_isCleanedUp", false)
  register_node(node)
  local stencil = rawget(node, "_stencil")
  if type(stencil) == "table" then
    register_node_tree(stencil, depth + 1)
  end
  local kids = rawget(node, "_children")
  if type(kids) == "table" then
    for i = 1, #kids do register_node_tree(kids[i], depth + 1) end
  end
end

local function unregister_node_tree(node, depth)
  depth = depth or 0
  if type(node) ~= "table" or depth > 128 then return end
  local nid = rawget(node, "_nodeId")
  if nid and __node_registry[nid] == node then
    __node_registry[nid] = nil
  end
  local stencil = rawget(node, "_stencil")
  if type(stencil) == "table" then
    unregister_node_tree(stencil, depth + 1)
  end
  local kids = rawget(node, "_children")
  if type(kids) == "table" then
    for i = 1, #kids do unregister_node_tree(kids[i], depth + 1) end
  end
end

local optional_data_fields = {
  figure = true, mFigureNode = true, mTitleLabel = true,
  -- APK LightenStarScene lazily creates these fields on native-backed nodes.
  attributePanel = true, heroAni = true, t = true,
  goldIcon = true, battleStarIcon = true, costGoldIcon = true, costStarIcon = true,
  curStarAddInfo = true, totalSlotInfoLable = true,
  breakInfoLabel = true, slotInfoLabel = true,
  bg = true, bar = true, mainString = true, spriteTable = true,
  curBt = true, curBtnRoadBox = true, mListView1 = true, mListView2 = true, updateButtonFunc = true,
  showNodeView = true, awardShowNode = true, awardListBg = true, noneTipSprite = true,
  refreshPlayerInfo = true, updateProgress = true, reddotCheck1 = true, reddotCheck2 = true,
  redDot = true, liubianNode = true, beginPos = true,
  callBack = true, timeCheckFlag = true, addUIFuncVec = true,
  model = true, markLabel = true, propNode = true, ifLead = true, equipIdFinally = true,
  needEquipColor = true, callFunc = true, guideCallback = true, popup = true, plusSprite = true,
  onEnter = true, onExit = true,
  onEnterTransitionFinish = true, onExitTransitionStart = true,
  -- Native-backed Lua classes copy methods onto instances before ctor.
  -- Peer methods also resolve before the host's optional-field fallback.
  loadRes = true, loadAudio = true,
  head = true,
  shadow = true,
  zhuansheng = true,
  followNode = true,
  rageEffect = true,
  progressBar = true,
  bossBar = true,
  shakeNodePos = true,
  ptr_action = true,
  justOneFlag = true,
  uiLayer = true,
  bossHpNode = true,
  plant = true,
  touchLayer = true,
  maskLayer = true,
  viewHeaderList = true,
  guider_effectList = true,
  delayNode = true,
  farground = true,
  background = true,
  foreground = true,
  header = true,
  fly = true,
  action = true,
  figuresprite = true,
  spriteFigure = true,
  actionHandle = true,
  secondString = true,
  hpLabel = true,
  cornLabel = true,
  nameLabel = true,
  viewState = true,
  isInit = true,
  stateList = true,
  btnSort = true, pageView = true,
  firstEnter = true, getHintPosCb = true, effect1 = true, effect2 = true,
  animationName = true, typeSpecialId = true,
  flash = true, curStarBoxBtVec = true, starBoxBtVec = true,
  debugUserId = true, debugName = true, debugPid = true,
  btnSkip = true, skipping = true, heroes = true, curPtr = true,
  pickBtnList_ = true, isActive = true, ifOpen = true,
  nextStepCb = true, aniObj = true, onFinishBattle = true,
  rand_action = true, hurtLabel = true, rageEffect2 = true,
  originalScale = true, config = true, index = true, orig = true,
  refreshRoadBoxTip = true, executeGuideAg_ = true, curBtnRoadBox = true,
  showEvetnButton = true, chapterRoadBoxList = true,
  boxShadow = true, canDraw = true, boxData = true, box = true,
  onCloseCallback = true, parent = true, leftArrowBt = true,
  rightArrowBt = true, stateCheck = true, mbtnDuanZao = true, guideLayer = true,
  scheduleHandle = true, refreshHandle = true, timerHandle = true, flag = true,
  needCredit = true, myCredit = true, drawStatus = true, isShowReward = true,
  rewardDesc = true, rewardBtn = true, rewardEffect = true, scheID = true,
  -- Audit #41 / static scan: unwhitelisted lowercase self.<field> on Cocos-backed classes
  schelTime = true, infoItem = true, rankInfo = true, program = true,
  heroAniVec = true, danmuNode = true, turnCount = true,
  activityEnumId = true, activityId = true, anchorPos = true, angelUINode = true,
  attribut = true, bgLayer = true, bgSize = true, btnAutoFight = true,
  canCompose = true, clippingSize = true, closeCallback = true, controlWrappers = true,
  curtainNode = true, data = true, debrisList = true, freeHeroNode = true,
  getGoodmodelID = true, getReward = true, hasLiuxingCreated = true, heroChoiceList = true,
  imageElementScale = true, isProtect = true, isRichText = true, jumpBt = true,
  kStartAngle = true, kTotalDisplayCardNum = true, lastRecruitType = true, listview = true,
  max = true, mbattleHeroList = true, mexchangeBubble = true, min = true,
  mkuangSprite = true, node = true, nodeBtVec = true, nodeModelData = true,
  onClickCallback = true, onItemClecked = true, onLongClickCallBack = true, onLongOverCallBack = true,
  onReplaceCallback = true, onTakeOffCallback = true, onTouchBegin = true, onTouchEnd = true,
  params = true, rebirthNeedDiamondLabel = true, returnCallback = true, rewardList = true,
  selectIndex = true, sender = true, shenHongBtn = true, slotID = true,
  spriteList = true, starLVBefore = true, targetPlayerData = true, time = true,
  titleLable = true, titleLayout = true, top = true, vipOpen = true,
  zhenJueSlotID = true, lastSeasonlistView = true, thisSeasonlistView = true,
  mchatListView = true, mleftTimeLabel = true, btUpdateFunc = true, callback = true,
  onCallback = true, textLabel = true, battleFlag = true, addCall = true,
  needFlash = true, lastChatTime = true, socketSheduler = true, heartbeatSheduler = true,
  heartSheduler = true, socketMgr = true, myTeamName = true, selfInfoIdx = true,
  enterResInfo = true, aerocraftNodeList = true, footholdNodeList = true, monthCardInfo = true,
  errMsgBox = true, bgSprite = true, listView = true, richNode = true,
  expBar = true, progress = true, current = true, total = true,
  mcCloseBtn = true, messageBox = true, mintegralLable = true, ownPropsLabel = true,
  pointCountLabel = true, rankBubble = true, revengeBubble = true, exchangeBubble = true,
  winLayer = true, wrapperNode = true, clippingNode = true, clippNode = true,
  baseNode = true, textNode = true, typerNode = true, vitLable = true,
  tipLable = true, usedTTF = true, integral = true,
}

local function make_ext_class(name, extra)
  extra = extra or {}
  local cls = { _className = name }
  cls.__index = function(tbl, key)
    if extra[key] ~= nil then return extra[key] end
    if NodeMethods[key] ~= nil then return NodeMethods[key] end
    local skey = tostring(key)
    if optional_data_fields[skey] or string.sub(skey, 1, 1) == "_" or string.sub(skey, -1) == "_" or string.sub(skey, 1, 4) == "act_" or string.sub(skey, -6) == "Handle" or (type(key) == "string" and string.match(skey, "^m[A-Z]")) then
      return nil
    end
    return noop_stub
  end

  cls.create = function(...)
    local inst = {
      _className = name,
      _children = {},
      _x = 0, _y = 0, _w = 0, _h = 0, _sx = 1, _sy = 1, _r = 0, _o = 255, _v = true
    }
    setmetatable(inst, cls)
    if extra._init then extra._init(inst, ...) end
    register_node(inst)
    return inst
  end
  cls.new = cls.create
  cls.new_local = cls.create
  cls.getInstance = function()
    local inst = rawget(cls, "_instance")
    if not inst then
      inst = cls.create()
      rawset(cls, "_instance", inst)
    end
    return inst
  end

  setmetatable(cls, {
    __index = function(tbl, key)
      local skey = tostring(key)
      if optional_data_fields[skey] or string.sub(skey, 1, 1) == "_" or string.sub(skey, -6) == "Handle" or (type(key) == "string" and string.match(skey, "^m[A-Z]")) then
        return nil
      end
      if extra[key] ~= nil then return extra[key] end
      if NodeMethods[key] ~= nil then return NodeMethods[key] end
      return function(...) return cls end
    end
  })

  return cls
end

-- Global & Namespace constants needed by Ui.lua, StartGameScene and HomeScene
cc = cc or {}
ccui = ccui or {}
sp = sp or {}
ccs = ccs or {}
ccexp = ccexp or {}
TR = TR or function(str) return str end

cc.KeyboardReturnType = cc.KeyboardReturnType or { DEFAULT = 0, DONE = 1, SEND = 2, SEARCH = 3, GO = 4 }
cc.KEYBOARD_RETURNTYPE_DEFAULT = 0
cc.KEYBOARD_RETURNTYPE_DONE = 1
cc.KEYBOARD_RETURNTYPE_SEND = 2
cc.KEYBOARD_RETURNTYPE_SEARCH = 3
cc.KEYBOARD_RETURNTYPE_GO = 4

cc.EDITBOX_INPUT_FLAG_PASSWORD = 0
cc.EDITBOX_INPUT_FLAG_SENSITIVE = 1
cc.EDITBOX_INPUT_FLAG_INITIAL_CAPS_WORD = 2
cc.EDITBOX_INPUT_FLAG_INITIAL_CAPS_SENTENCE = 3
cc.EDITBOX_INPUT_FLAG_INITIAL_CAPS_ALL_CHARACTERS = 4

cc.EDITBOX_INPUT_MODE_ANY = 0
cc.EDITBOX_INPUT_MODE_EMAILADDR = 1
cc.EDITBOX_INPUT_MODE_NUMERIC = 2
cc.EDITBOX_INPUT_MODE_PHONENUMBER = 3
cc.EDITBOX_INPUT_MODE_URL = 4
cc.EDITBOX_INPUT_MODE_DECIMAL = 5
cc.EDITBOX_INPUT_MODE_SINGLELINE = 6

cc.TEXT_ALIGNMENT_LEFT = 0
cc.TEXT_ALIGNMENT_CENTER = 1
cc.TEXT_ALIGNMENT_RIGHT = 2
cc.VERTICAL_TEXT_ALIGNMENT_TOP = 0
cc.VERTICAL_TEXT_ALIGNMENT_CENTER = 1
cc.VERTICAL_TEXT_ALIGNMENT_BOTTOM = 2

ccui.TextureResType = ccui.TextureResType or { localType = 0, plistType = 1 }
ccui.TextureResType.localType = 0
ccui.TextureResType.plistType = 1

cc.XMLHTTPREQUEST_RESPONSE_STRING = 0
cc.XMLHTTPREQUEST_RESPONSE_DOCUMENT = 1

-- WebSocket & Network Native Stubs and Constants
cc.WEBSOCKET_OPEN = 0
cc.WEBSOCKET_MESSAGE = 1
cc.WEBSOCKET_CLOSE = 2
cc.WEBSOCKET_ERROR = 3

cc.WEBSOCKET_STATE_CONNECTING = 0
cc.WEBSOCKET_STATE_OPEN = 1
cc.WEBSOCKET_STATE_CLOSING = 2
cc.WEBSOCKET_STATE_CLOSED = 3

cc.Handler = cc.Handler or {}
cc.Handler.NODE = cc.Handler.NODE or 0
cc.Handler.EVENT_TOUCH_BEGAN = cc.Handler.EVENT_TOUCH_BEGAN or 40
cc.Handler.EVENT_TOUCH_MOVED = cc.Handler.EVENT_TOUCH_MOVED or 41
cc.Handler.EVENT_TOUCH_ENDED = cc.Handler.EVENT_TOUCH_ENDED or 42
cc.Handler.EVENT_TOUCH_CANCELLED = cc.Handler.EVENT_TOUCH_CANCELLED or 43

cc.Handler.WEBSOCKET_OPEN = cc.Handler.WEBSOCKET_OPEN or 0
cc.Handler.WEBSOCKET_MESSAGE = cc.Handler.WEBSOCKET_MESSAGE or 1
cc.Handler.WEBSOCKET_CLOSE = cc.Handler.WEBSOCKET_CLOSE or 2
cc.Handler.WEBSOCKET_ERROR = cc.Handler.WEBSOCKET_ERROR or 3

cc.WebSocket = cc.WebSocket or make_ext_class("cc.WebSocket")
WebSocket = cc.WebSocket

__active_chat_sockets = __active_chat_sockets or {}
SocketListener = {}
SocketListener.__index = SocketListener
function SocketListener:new()
  return setmetatable({ _func = nil, _extFunc = nil }, self)
end
function SocketListener:setFuncID(fn)
  self._func = fn
end
function SocketListener:setExtFuncID(fn)
  self._extFunc = fn
end

SocketManager = {}
SocketManager.__index = SocketManager
function SocketManager:create()
  return setmetatable({ _wsId = 0, _listener = nil, _isExt = false }, self)
end
function SocketManager:init(ip, port, extra, listener)
  self._listener = listener
  local isExt = type(listener) == "table" and type(listener._extFunc) == "function"
  self._isExt = isExt
  if type(__host_ws_connect) ~= "function" then return false end
  local channel = isExt and "goddomain" or "chat"
  local id = __host_ws_connect(tostring(ip or ""), tonumber(port) or 0, channel)
  if id and id > 0 then
    self._wsId = id
    __active_chat_sockets[id] = self
    return true
  end
  return false
end
function SocketManager:addMessageToSendQueue(msg)
  if self._wsId and self._wsId > 0 and type(__host_ws_send) == "function" then
    __host_ws_send(self._wsId, tostring(msg or ""))
  end
end
function SocketManager:addIdMessageToSendQueue(reqId, msg)
  if not (self._wsId and self._wsId > 0 and type(__host_ws_send) == "function") then return end
  local raw = tostring(msg or "")
  local numId = tonumber(reqId) or reqId
  local payload = raw
  local dec = (cjson and cjson.decode) or (json and json.decode)
  local enc = (cjson and cjson.encode) or (json and json.encode)
  if type(dec) == "function" and type(enc) == "function" then
    local okD, tbl = pcall(dec, raw)
    if okD and type(tbl) == "table" then
      tbl.Id = numId
      if type(NetworkResData) == "table" and type(NetworkResData.getPlayerInfo) == "function" then
        local okP, pInfo = pcall(function() return NetworkResData:getPlayerInfo() end)
        if okP and type(pInfo) == "table" then
          if not tbl.PlayerId and pInfo.PlayerId and pInfo.PlayerId ~= "" then
            tbl.PlayerId = pInfo.PlayerId
          end
          if not tbl.Session and pInfo.Session and pInfo.Session ~= "" then
            tbl.Session = pInfo.Session
          end
        end
      end
      local okE, out = pcall(enc, tbl)
      if okE and type(out) == "string" then payload = out end
    end
  end
  __host_ws_send(self._wsId, payload)
end
function SocketManager:reconnect()
  if self._wsId and self._wsId > 0 and type(__host_ws_reconnect) == "function" then
    __host_ws_reconnect(self._wsId)
  end
end
function SocketManager:destroy()
  if self._wsId and self._wsId > 0 then
    __active_chat_sockets[self._wsId] = nil
    if type(__host_ws_close) == "function" then
      __host_ws_close(self._wsId)
    end
    self._wsId = 0
  end
  self._listener = nil
  self._isExt = false
end

__iplatform_pending_cbs = __iplatform_pending_cbs or {}
__iplatform_next_cb_id = __iplatform_next_cb_id or 0

local function _pump_iplatform_callbacks()
  if type(__host_iplatform_poll_cb) ~= "function" then return end
  for _ = 1, 8 do
    local cbId, payload = __host_iplatform_poll_cb()
    if not cbId then break end
    local entry = __iplatform_pending_cbs[cbId]
    __iplatform_pending_cbs[cbId] = nil
    if type(entry) == "function" then
      local ok, err = pcall(entry, payload)
      if not ok then __host_log("[IPlatform Callback Error]", tostring(err)) end
    end
  end
end

if type(IPlatform) == "table" then
  function IPlatform:recharge(infoJson, callback)
    local raw = tostring(infoJson or "{}")
    local parsed = {}
    local dec = (cjson and cjson.decode) or (json and json.decode)
    if type(dec) == "function" then
      local okD, t = pcall(dec, raw)
      if okD and type(t) == "table" then parsed = t end
    end
    local function finishPurchase(resultStr)
      if type(callback) == "function" then
        local okC, errC = pcall(callback, resultStr)
        if not okC then __host_log("[IPlatform:recharge callback error]", tostring(errC)) end
      end
    end
    local function confirmOnServer()
      local orderId = parsed.OrderID or parsed.OrderId or ""
      local productId = parsed.ProductID or parsed.ProductId or ""
      local price = tonumber(parsed.Price) or 0
      local buyNum = tonumber(parsed.BuyNum) or 0
      local presentNum = tonumber(parsed.PresentNum) or 0
      local isMonthCard = tonumber(parsed.MothCard or parsed.MonthCard) or 0
      if type(HttpRequest) == "function" then
        local okH = pcall(HttpRequest, "PlayerCharge", "ConfirmOrder", {
          orderId, productId, price, buyNum, presentNum, isMonthCard
        }, function(resp)
          if type(resp) == "table" and (resp.Status == 0 or resp.Status == nil) then
            finishPurchase("0")
          else
            finishPurchase("Failed")
          end
        end)
        if okH then return end
      end
      finishPurchase("0")
    end
    if type(__host_iplatform_recharge) == "function" then
      __iplatform_next_cb_id = __iplatform_next_cb_id + 1
      local cbId = __iplatform_next_cb_id
      __iplatform_pending_cbs[cbId] = function(action)
        if action == "confirm" then
          confirmOnServer()
        else
          finishPurchase("Failed")
        end
      end
      __host_iplatform_recharge(raw, cbId)
    else
      confirmOnServer()
    end
  end
  function IPlatform:openUrl(url)
    if type(__host_iplatform_open_url) == "function" then
      return __host_iplatform_open_url(tostring(url or ""))
    end
    return false
  end
  function IPlatform:copyWords(text)
    if type(__host_iplatform_copy_words) == "function" then
      return __host_iplatform_copy_words(tostring(text or ""))
    end
    return false
  end
  function IPlatform:sdkModuleOpt(modName)
    if type(__host_iplatform_sdk_module) == "function" then
      __host_iplatform_sdk_module(tostring(modName or ""))
    end
  end
  function IPlatform:share(contentJson, callback)
    if type(__host_iplatform_share) == "function" then
      local cbId = 0
      if type(callback) == "function" then
        __iplatform_next_cb_id = __iplatform_next_cb_id + 1
        cbId = __iplatform_next_cb_id
        __iplatform_pending_cbs[cbId] = callback
      end
      __host_iplatform_share(tostring(contentJson or "{}"), cbId)
    elseif type(callback) == "function" then
      pcall(callback, '{"result":"success","message":0}')
    end
  end
end

local function _pump_chat_sockets()
  _pump_iplatform_callbacks()
  if type(__host_ws_poll) ~= "function" or not next(__active_chat_sockets) then return end
  for id, mgr in pairs(__active_chat_sockets) do
    local listener = mgr and mgr._listener
    local extFn = listener and listener._extFunc
    local fn = listener and listener._func
    if type(extFn) == "function" or type(fn) == "function" then
      for _ = 1, 16 do
        local ev, payload, msgId = __host_ws_poll(id)
        if not ev then break end
        if type(extFn) == "function" then
          local ok, err = pcall(extFn, ev, msgId or 0, payload)
          if not ok then
            __host_log("[ExtSocket Error]", tostring(err))
          end
        elseif type(fn) == "function" then
          local ok, err = pcall(fn, ev, payload)
          if not ok then
            __host_log("[ChatSocket Error]", tostring(err))
          end
        end
      end
    end
  end
end
CZlibCompress = CZlibCompress or make_ext_class("CZlibCompress", {
  compressFileAndBase64 = function(...) return "" end
})

launchStepInfo = launchStepInfo or function(...) end
Random = Random or function(min, max) return math.random(min or 0, max or 100) end
ByteToViewStr = ByteToViewStr or function(bytes) return tostring(bytes or 0) .. " B" end
MD5 = {
  sumhexa = function(str)
    if type(str) ~= "string" then str = tostring(str or "") end
    if __host_md5 then
      local ok, res = pcall(__host_md5, str)
      if ok and res then return res end
    end
    return str
  end
}
md5Core = md5Core or {
  sum = function(str)
    local hex = MD5.sumhexa(str)
    return (string.gsub(hex, "..", function(pair)
      return string.char(tonumber(pair, 16) or 0)
    end))
  end,
  sumhexa = function(str)
    return MD5.sumhexa(str)
  end,
}

CommunicationDataEncodeClass = CommunicationDataEncodeClass or {}
CommunicationDataEncodeClass.__index = CommunicationDataEncodeClass
function CommunicationDataEncodeClass:new()
  return setmetatable({ _key = "" }, self)
end
function CommunicationDataEncodeClass:SetKey(key)
  self._key = tostring(key or "")
end
function CommunicationDataEncodeClass:EncryptDataAndBase64(str, len)
  local s = tostring(str or "")
  if len and len > 0 then s = string.sub(s, 1, len) end
  if __host_b64_encode then
    local ok, res = pcall(__host_b64_encode, s)
    if ok and res then return res end
  end
  return s
end
function CommunicationDataEncodeClass:DecryptDataWithBase64(str)
  local s = tostring(str or "")
  if __host_b64_decode then
    local ok, res = pcall(__host_b64_decode, s)
    if ok and res then return res end
  end
  return s
end

-- Scene Transition Wrappers
local function make_transition_class(className)
  local cls = {}
  cls.create = function(...)
    local args = { ... }
    local targetScene = nil
    for _, arg in ipairs(args) do
      if type(arg) == "table" then
        if rawget(arg, "_children") ~= nil or rawget(arg, "_className") ~= nil or rawget(arg, "__cname") ~= nil or arg.onEnter ~= nil or arg._isEntered ~= nil then
          targetScene = arg
          break
        end
      end
    end
    if not targetScene and #args > 0 and type(args[#args]) == "table" then
      targetScene = args[#args]
    end
    if targetScene then
      rawset(targetScene, "_targetScene", targetScene)
      return targetScene
    end
    return { _targetScene = nil, _className = className }
  end
  return cls
end

local transition_names = {
  "TransitionCrossFade", "TransitionFade", "TransitionFadeBL", "TransitionFadeDown",
  "TransitionFadeTR", "TransitionFadeUp", "TransitionFlipAngular", "TransitionFlipX",
  "TransitionFlipY", "TransitionJumpZoom", "TransitionMoveInB", "TransitionMoveInL",
  "TransitionMoveInR", "TransitionMoveInT", "TransitionPageTurn", "TransitionProgressHorizontal",
  "TransitionProgressInOut", "TransitionProgressOutIn", "TransitionProgressRadialCCW",
  "TransitionProgressVertical", "TransitionRotoZoom", "TransitionScene", "TransitionShrinkGrow",
  "TransitionSlideInB", "TransitionSlideInL", "TransitionSlideInR", "TransitionSlideInT",
  "TransitionSplitCols", "TransitionSplitRows", "TransitionTurnOffTiles",
  "TransitionZoomFlipAngular", "TransitionZoomFlipX", "TransitionZoomFlipY"
}
for _, tname in ipairs(transition_names) do
  local tcls = make_transition_class("cc." .. tname)
  cc[tname] = tcls
  _G["CC" .. tname] = tcls
end
CCtransitionCrossFade = cc.TransitionCrossFade

local function resolve_scene_name(scene)
  if type(scene) ~= "table" then return tostring(scene) end
  local cn = rawget(scene, "__cname") or rawget(scene, "_className")
  if cn and cn ~= "" and cn ~= "Node" and cn ~= "cc.Scene" then
    return tostring(cn)
  end
  local mt = getmetatable(scene)
  if mt then
    local mt_cn = rawget(mt, "__cname") or rawget(mt, "_className")
    if mt_cn and mt_cn ~= "" then return tostring(mt_cn) end
    local idx = rawget(mt, "__index")
    if type(idx) == "table" then
      local idx_cn = rawget(idx, "__cname") or rawget(idx, "_className")
      if idx_cn and idx_cn ~= "" then return tostring(idx_cn) end
    end
  end
  return cn or "Scene"
end

-- Director & Scene Manager Shims
local running_scene = nil
_G.__host_running_scene = nil
local director_inst = cc.Director:getInstance()
-- The web canvas uses the logical window size as its backing pixel size.
function director_inst:getWinSizeInPixels() return self:getWinSize() end
function director_inst:getRunningScene() return running_scene end
local function enter_tree(node, depth)
  depth = depth or 0
  if type(node) ~= "table" or depth > 24 then return end
  if not rawget(node, "_isEntered") then
    rawset(node, "_isEntered", true)
    local sh = rawget(node, "_scriptHandler")
    if type(sh) == "function" then
      local ok1, err1 = pcall(sh, "enter")
      if not ok1 then __host_log("[SCENE] scriptHandler enter error: " .. tostring(err1)) end
    elseif type(node.onEnter) == "function" then
      local ok, err = pcall(node.onEnter, node)
      if not ok then __host_log("[SCENE] onEnter error: " .. tostring(err)) end
    end
    local sh2 = rawget(node, "_scriptHandler")
    if type(sh2) == "function" then
      local ok2, err2 = pcall(sh2, "enterTransitionFinish")
      if not ok2 then __host_log("[SCENE] scriptHandler enterTransitionFinish error: " .. tostring(err2)) end
    elseif type(node.onEnterTransitionFinish) == "function" then
      local ok, err = pcall(node.onEnterTransitionFinish, node)
      if not ok then __host_log("[SCENE] onEnterTransitionFinish error: " .. tostring(err)) end
    end
  end
  local kids = rawget(node, "_children")
  if type(kids) == "table" then
    local snap = {}
    for i = 1, #kids do snap[i] = kids[i] end
    for i = 1, #snap do enter_tree(snap[i], depth + 1) end
  end
end

local __cleanup_actions_sched_hook = nil
local __cleanup_spine_hook = nil
local __cleanup_dispatcher_hook = nil

local function exit_tree(node, depth)
  depth = depth or 0
  if type(node) ~= "table" or depth > 24 then return end
  local kids = rawget(node, "_children")
  if type(kids) == "table" then
    local snap = {}
    for i = 1, #kids do snap[i] = kids[i] end
    for i = 1, #snap do exit_tree(snap[i], depth + 1) end
  end
  if rawget(node, "_isEntered") then
    rawset(node, "_isEntered", false)
    local sh = rawget(node, "_scriptHandler")
    if type(sh) == "function" then
      pcall(sh, "exitTransitionStart")
      pcall(sh, "exit")
    else
      if type(node.onExitTransitionStart) == "function" then
        pcall(node.onExitTransitionStart, node)
      end
      if type(node.onExit) == "function" then
        pcall(node.onExit, node)
      end
    end
  end
end

local function cleanup_node_tree(node, depth)
  depth = depth or 0
  if type(node) ~= "table" or depth > 128 then return end
  local kids = rawget(node, "_children")
  if type(kids) == "table" then
    local snap = {}
    for i = 1, #kids do snap[i] = kids[i] end
    for i = 1, #snap do cleanup_node_tree(snap[i], depth + 1) end
  end
  local stencil = rawget(node, "_stencil")
  if type(stencil) == "table" then
    rawset(stencil, "_stencilHost", nil)
    cleanup_node_tree(stencil, depth + 1)
  end
  local reuse = rawget(node, "_tableReuse")
  if type(reuse) == "table" then
    for i = 1, #reuse do
      cleanup_node_tree(reuse[i], depth + 1)
    end
  end
  local progSprite = rawget(node, "_sprite")
  if type(progSprite) == "table" and progSprite ~= node then
    cleanup_node_tree(progSprite, depth + 1)
  end
  if rawget(node, "_isCleanedUp") then
    local nid = rawget(node, "_nodeId")
    if nid and __node_registry[nid] == node then
      __node_registry[nid] = nil
    end
    return
  end
  rawset(node, "_isCleanedUp", true)
  rawset(node, "_isEntered", false)

  -- Stop actions & scheduled update / callbacks bound to this node
  if type(__cleanup_actions_sched_hook) == "function" then
    pcall(__cleanup_actions_sched_hook, node)
  else
    if type(node.stopAllActions) == "function" then pcall(node.stopAllActions, node) end
    if type(node.unscheduleUpdate) == "function" then pcall(node.unscheduleUpdate, node) end
  end
  rawset(node, "_updateFn", nil)

  -- Stop Spine animation tracks & listeners on this node
  if type(__cleanup_spine_hook) == "function" then
    pcall(__cleanup_spine_hook, node)
  end

  -- Remove scene-graph, fixed-priority, and custom event listeners targeting this node
  if type(__cleanup_dispatcher_hook) == "function" then
    pcall(__cleanup_dispatcher_hook, node)
  end
  rawset(node, "_eventListeners", nil)
  rawset(node, "_hasTouchListener", false)
  rawset(node, "_claimedTouchListeners", nil)

  -- Dispatch Cocos "cleanup" lifecycle event BEFORE clearing script handlers
  local sh = rawget(node, "_scriptHandler")
  if type(sh) == "function" then
    pcall(sh, "cleanup")
  elseif type(node.onCleanup) == "function" then
    pcall(node.onCleanup, node)
  end

  -- Break Lua <-> Host cross-references (widget callbacks, script handlers, registry)
  rawset(node, "_scriptHandler", nil)
  rawset(node, "_scriptHandlersByType", nil)
  rawset(node, "_touchFn", nil)
  rawset(node, "_clickFn", nil)
  rawset(node, "_tapFn", nil)
  rawset(node, "_scriptTouchFn", nil)
  rawset(node, "_scrollFn", nil)
  rawset(node, "_pageViewFn", nil)
  rawset(node, "_textFieldFn", nil)
  rawset(node, "_editBoxFn", nil)
  rawset(node, "_sliderFn", nil)
  rawset(node, "_eventFn", nil)
  rawset(node, "_scrollHandlers", nil)
  rawset(node, "_tableHandlers", nil)
  rawset(node, "_tableDelegate", nil)
  rawset(node, "_tableDataSource", nil)
  rawset(node, "_tableReuse", nil)
  rawset(node, "_tableCells", nil)
  rawset(node, "_sprite", nil)
  rawset(node, "_stencil", nil)
  rawset(node, "_stencilHost", nil)
  local nid = rawget(node, "_nodeId")
  if nid and __node_registry[nid] == node then
    __node_registry[nid] = nil
  end
end

local _sceneStack = {}
local round27_transition_depth = 0

local function unwrap_scene(scene)
  if type(scene) == "table" and rawget(scene, "_targetScene") then
    return rawget(scene, "_targetScene")
  end
  return scene
end

local function activate_scene(self, scene)
  scene = unwrap_scene(scene)
  local old_scene = running_scene
  if old_scene and old_scene ~= scene then
    exit_tree(old_scene, 0)
    local in_stack = false
    if type(self._sceneStack) == "table" then
      for _, s in ipairs(self._sceneStack) do
        if s == old_scene then in_stack = true break end
      end
    end
    if not in_stack then
      for _, s in ipairs(_sceneStack) do
        if s == old_scene then in_stack = true break end
      end
    end
    if not in_stack then
      cleanup_node_tree(old_scene, 0)
      if type(collectgarbage) == "function" then
        collectgarbage("step", 240)
      end
    end
  end
  if type(scene) == "table" then
    rawset(scene, "_isCleanedUp", false)
    local sid = rawget(scene, "_nodeId")
    if not sid or __node_registry[sid] ~= scene then
      register_node_tree(scene, 0)
    end
  end

  running_scene = scene
  self._runningScene = scene
  cc._runningScene = scene
  _G.__host_running_scene = scene
  if type(_G.__host_default_camera) == "table" then
    _G.__host_default_camera:stopAllActions()
    _G.__host_default_camera:setPosition3D(0, 0, 0)
    _G.__host_default_camera.shakeNodePos = nil
  end

  local name = resolve_scene_name(scene)
  if type(scene) == "table" then
    rawset(scene, "_className", name)
  end

  __host_log("[SCENE] Transition to: " .. tostring(name))
  enter_tree(scene, 0)
  return scene
end

local function replace_scene(self, scene)
  scene = unwrap_scene(scene)
  if scene ~= nil then
    local topIdx = math.max(1, #_sceneStack)
    _sceneStack[topIdx] = scene
  end
  return activate_scene(self, scene)
end

function director_inst:replaceScene(scene)
  round27_transition_depth = round27_transition_depth + 1
  local ok, result = pcall(replace_scene, self, scene)
  round27_transition_depth = round27_transition_depth - 1
  if not ok then error(result, 0) end
  return result
end

function director_inst:runWithScene(scene)
  scene = unwrap_scene(scene)
  _sceneStack = scene ~= nil and { scene } or {}
  round27_transition_depth = round27_transition_depth + 1
  local ok, result = pcall(activate_scene, self, scene)
  round27_transition_depth = round27_transition_depth - 1
  if not ok then error(result, 0) end
  return result
end

function director_inst:purgeCachedData()
  if type(collectgarbage) == "function" then
    collectgarbage("step", 240)
  end
  if type(_G.__host_purge_cached_data) == "function" then
    pcall(_G.__host_purge_cached_data)
  end
end

function director_inst:pushScene(scene)
  scene = unwrap_scene(scene)
  if scene == nil then return running_scene end
  if #_sceneStack == 0 and running_scene ~= nil then
    _sceneStack[1] = running_scene
  end
  _sceneStack[#_sceneStack + 1] = scene
  round27_transition_depth = round27_transition_depth + 1
  local ok, result = pcall(activate_scene, self, scene)
  round27_transition_depth = round27_transition_depth - 1
  if not ok then error(result, 0) end
  return result
end

function director_inst:popScene()
  if #_sceneStack <= 1 then return self end
  table.remove(_sceneStack)
  local target = _sceneStack[#_sceneStack]
  round27_transition_depth = round27_transition_depth + 1
  local ok, result = pcall(activate_scene, self, target)
  round27_transition_depth = round27_transition_depth - 1
  if not ok then error(result, 0) end
  return result or self
end

function director_inst:popToRootScene()
  if #_sceneStack <= 1 then return self end
  local root = _sceneStack[1]
  local popped = {}
  for i = 2, #_sceneStack do
    if _sceneStack[i] and _sceneStack[i] ~= running_scene and _sceneStack[i] ~= root then
      popped[#popped + 1] = _sceneStack[i]
    end
  end
  _sceneStack = { root }
  for i = 1, #popped do
    exit_tree(popped[i], 0)
    cleanup_node_tree(popped[i], 0)
  end
  round27_transition_depth = round27_transition_depth + 1
  local ok, result = pcall(activate_scene, self, root)
  round27_transition_depth = round27_transition_depth - 1
  if not ok then error(result, 0) end
  return result or self
end
function director_inst:getSceneStackCount()
  return #_sceneStack > 0 and #_sceneStack or (running_scene ~= nil and 1 or 0)
end
function director_inst:getNotificationNode() return self._notificationNode end
function director_inst:setNotificationNode(node) self._notificationNode = node; return self end
function director_inst:pause() self._paused = true end
function director_inst:resume() self._paused = false end
function director_inst:setDisplayStats(...) end
function director_inst:endToLua() end

-- Node Methods for spatial positioning & hierarchy tracking
function NodeMethods:setPosition(x, y)
  if type(x) == "table" then
    self._x, self._y = tonumber(x.x) or 0, tonumber(x.y) or 0
  else
    self._x, self._y = tonumber(x) or 0, tonumber(y) or 0
  end
  return mark_node_dirty(self)
end
function NodeMethods:setPositionX(x) self._x = tonumber(x) or 0; return mark_node_dirty(self) end
function NodeMethods:setPositionY(y) self._y = tonumber(y) or 0; return mark_node_dirty(self) end
function NodeMethods:getPosition() return self._x or 0, self._y or 0 end
function NodeMethods:getPositionX() return self._x or 0 end
function NodeMethods:getPositionY() return self._y or 0 end

function NodeMethods:setScale(sx, sy)
  if sy == nil then sy = sx end
  self._sx, self._sy = tonumber(sx) or 1, tonumber(sy) or 1
  return mark_node_dirty(self)
end
function NodeMethods:setScaleX(sx) self._sx = tonumber(sx) or 1; return mark_node_dirty(self) end
function NodeMethods:setScaleY(sy) self._sy = tonumber(sy) or 1; return mark_node_dirty(self) end
function NodeMethods:getScale() return self._sx or 1 end
function NodeMethods:getScaleX() return self._sx or 1 end
function NodeMethods:getScaleY() return self._sy or 1 end

function NodeMethods:setAnchorPoint(x, y)
  if type(x) == "table" then
    self._ax, self._ay = (x.x ~= nil and tonumber(x.x)) or 0.5, (x.y ~= nil and tonumber(x.y)) or 0.5
  else
    self._ax, self._ay = tonumber(x) or 0.5, tonumber(y) or 0.5
  end
  return mark_node_dirty(self)
end
function NodeMethods:getAnchorPoint()
  return { x = (self._ax ~= nil) and self._ax or 0.5, y = (self._ay ~= nil) and self._ay or 0.5 }
end

function NodeMethods:setRotation(r) self._r = tonumber(r) or 0; return mark_node_dirty(self) end
function NodeMethods:getRotation() return self._r or 0 end

function NodeMethods:setOpacity(o) self._o = tonumber(o) or 255; return mark_node_dirty(self) end
function NodeMethods:getOpacity() return self._o or 255 end

function ccui.ImageView:getVirtualRenderer()
  local owner = self
  if not owner._imageRenderer then
    owner._imageRenderer = {
      setScale = function(renderer, x, y)
        owner._rendererScaleX = tonumber(x) or 1
        owner._rendererScaleY = tonumber(y == nil and x or y) or 1
        mark_node_dirty(owner)
        return renderer
      end,
      setOpacity = function(renderer, opacity)
        owner._rendererOpacity = tonumber(opacity) or 255
        mark_node_dirty(owner)
        return renderer
      end,
    }
  end
  return owner._imageRenderer
end

function NodeMethods:setVisible(v) self._v = (v ~= false and v ~= 0); return mark_node_dirty(self) end
function NodeMethods:isVisible() return self._v ~= false end

local __host_order_of_arrival = 0
local function next_order_of_arrival()
  __host_order_of_arrival = __host_order_of_arrival + 1
  return __host_order_of_arrival
end

function NodeMethods:getOrderOfArrival()
  return tonumber(rawget(self, "_orderOfArrival")) or 0
end
function NodeMethods:setOrderOfArrival(order)
  self._orderOfArrival = tonumber(order) or 0
  return mark_node_dirty(self)
end
function NodeMethods:reorderChild(child, zOrder)
  if type(child) ~= "table" then return self end
  child._z = tonumber(zOrder) or 0
  child._orderOfArrival = next_order_of_arrival()
  local list = self._children
  if type(list) == "table" then
    for i, c in ipairs(list) do
      if c == child then
        table.remove(list, i)
        table.insert(list, child)
        break
      end
    end
  end
  mark_node_dirty(child)
  return mark_node_dirty(self)
end
function NodeMethods:setLocalZOrder(z)
  local newZ = tonumber(z) or 0
  local oldZ = tonumber(rawget(self, "_z")) or 0
  self._z = newZ
  if newZ ~= oldZ and type(self._parent) == "table" then
    NodeMethods.reorderChild(self._parent, self, newZ)
  end
  return mark_node_dirty(self)
end
function NodeMethods:getLocalZOrder() return self._z or 0 end
function NodeMethods:setZOrder(z) return NodeMethods.setLocalZOrder(self, z) end
function NodeMethods:getZOrder() return self._z or 0 end

function NodeMethods:addChild(child, zOrder, tag, offset)
  -- A ProgressTimer draws its fill itself. The source sprite is a texture
  -- and geometry reference and must never also render as a scene child.
  if child ~= nil and rawget(self, "_className") == "cc.ProgressTimer"
      and child == rawget(self, "_sprite") then return self end
  if type(child) == "table" then
    register_node(child)
    child._parent = self
    if rawget(child, "_className") == "ccui.ListView" and rawget(child, "_y") == 90
        and rawget(child, "_h") == 416 then
      local background = rawget(self, "_parent")
      local bag = background and rawget(background, "_parent")
      if bag and rawget(bag, "mGoodsInfoList") == child then
        -- Keep the list top fixed and clear the option buttons (65 + 57 / 2).
        local bottomInset = 6
        child:setPositionY(90 + bottomInset)
        child:setContentSize(child._w, 416 - bottomInset)
      end
    end
    if type(zOrder) == "number" then child._z = zOrder end
    if self._className == "cc.ParallaxNode" then
      child._parallaxRatio = tag
      child._parallaxOffset = offset
    elseif tag then
      child._tag = tag
    end
    if type(offset) == "table" and (offset.x ~= nil or offset.y ~= nil) then child:setPosition(offset.x or 0, offset.y or 0) end
    child._orderOfArrival = next_order_of_arrival()
    self._children = self._children or {}
    table.insert(self._children, child)
  end
  rawset(child, "_isCleanedUp", false)
  local cid = rawget(child, "_nodeId")
  if not cid or __node_registry[cid] ~= child then
    register_node_tree(child, 0)
  end
  if rawget(self, "_isEntered") then enter_tree(child, 0) end
  mark_node_dirty(child)
  return mark_node_dirty(self)
end

function NodeMethods:cleanup()
  cleanup_node_tree(self, 0)
  return self
end

function NodeMethods:removeFromParent(cleanup)
  local parent = self._parent
  if parent and parent._children then
    for i, c in ipairs(parent._children) do
      if c == self then
        table.remove(parent._children, i)
        break
      end
    end
    self._parent = nil
    mark_node_dirty(parent)
    exit_tree(self, 0)
    if cleanup ~= false then
      cleanup_node_tree(self, 0)
    else
      unregister_node_tree(self, 0)
    end
  elseif cleanup ~= false then
    cleanup_node_tree(self, 0)
  end
  return self
end

function NodeMethods:removeAllChildren(cleanup)
  local removed = self._children
  if removed then
    self._children = {}
    for _, c in ipairs(removed) do c._parent = nil end
    for _, c in ipairs(removed) do
      if rawget(c, "_parent") == nil then
        exit_tree(c, 0)
        if cleanup ~= false then
          cleanup_node_tree(c, 0)
        else
          unregister_node_tree(c, 0)
        end
      end
    end
  end
  return mark_node_dirty(self)
end

function NodeMethods:removeFromParentAndCleanup(cleanup)
  return self:removeFromParent(cleanup)
end

function NodeMethods:removeAllChildrenWithCleanup(cleanup)
  return self:removeAllChildren(cleanup)
end

function NodeMethods:getChildByTag(tag)
  for _, c in ipairs(self._children or {}) do
    if c._tag == tag then return c end
  end
  return nil
end

function NodeMethods:removeChild(child, cleanup)
  if not child or not self._children then return self end
  for i, c in ipairs(self._children) do
    if c == child then
      table.remove(self._children, i)
      child._parent = nil
      exit_tree(child, 0)
      if cleanup ~= false then
        cleanup_node_tree(child, 0)
      else
        unregister_node_tree(child, 0)
      end
      break
    end
  end
  return mark_node_dirty(self)
end

function NodeMethods:removeChildByTag(tag, cleanup)
  if tag == nil or not self._children then return self end
  local child = self:getChildByTag(tag)
  if child then self:removeChild(child, cleanup) end
  return self
end

function NodeMethods:getChildByName(name)
  for _, c in ipairs(self._children or {}) do
    if c._name == name then return c end
  end
  return nil
end

function NodeMethods:removeChildByName(name, cleanup)
  if name == nil or not self._children then return self end
  local child = self:getChildByName(name)
  if child then self:removeChild(child, cleanup) end
  return self
end

function NodeMethods:setContentSize(w, h)
  if type(w) == "table" then self._w, self._h = tonumber(w.width) or 0, tonumber(w.height) or 0
  else self._w, self._h = tonumber(w) or 0, tonumber(h) or 0 end
  for _, key in ipairs({ "_extendNode1", "_extendNode2" }) do
    local ext = rawget(self, key)
    if ext and ext.setPosition then ext:setPosition((self._w or 0) / 2, (self._h or 0) / 2) end
  end
  return mark_node_dirty(self)
end

function NodeMethods:getContentSize()
  return size_table(self._w or 0, self._h or 0)
end

function NodeMethods:getExtendNode2()
  local ext = rawget(self, "_extendNode2")
  if not ext then
    ext = cc.Node.create()
    rawset(self, "_extendNode2", ext)
  end
  if rawget(ext, "_parent") ~= self then
    ext:setPosition((self._w or 0) / 2, (self._h or 0) / 2)
    NodeMethods.addChild(self, ext, 10)
  end
  return ext
end
function NodeMethods:getExtendNode()
  local ext = rawget(self, "_extendNode1")
  if not ext then
    ext = cc.Node.create()
    rawset(self, "_extendNode1", ext)
    ext:setPosition((self._w or 0) / 2, (self._h or 0) / 2)
    self:addChild(ext, 10)
  end
  return ext
end

function NodeMethods:ignoreAnchorPointForPosition(value)
  if value ~= nil then self._ignoreAnchor = value == true end
  return mark_node_dirty(self)
end
function NodeMethods:isIgnoreAnchorPointForPosition() return self._ignoreAnchor == true end
function NodeMethods:getTexture()
  local path = self._texture or self._batchTexture
  local w, h = image_size(path)
  return {
    _texture = path, _w = w or self._w or 64, _h = h or self._h or 64,
    getContentSize = function(t) return size_table(t._w, t._h) end,
    getContentSizeInPixels = function(t) return size_table(t._w, t._h) end,
    getPixelsWide = function(t) return t._w end,
    getPixelsHigh = function(t) return t._h end,
  }
end

-- Texture and Property Accessor Methods for NodeMethods
local function update_texture_size(self, refresh)
  if (refresh or ((self._w or 0) == 0 and (self._h or 0) == 0))
      and self._texture and self._texture ~= "" then
    local w, h = image_size(self._texture)
    if refresh then
      if w and h and w > 0 and h > 0 then NodeMethods.setContentSize(self, w, h) end
    elseif w then
      self._w, self._h = w, h
      mark_node_dirty(self)
    end
  end
end
function NodeMethods:getTextureRect()
  local tr = rawget(self, "_textureRect")
  if type(tr) == "table" then
    return { x = tr.x or 0, y = tr.y or 0, width = tr.width or 0, height = tr.height or 0 }
  end
  if (self._w or 0) == 0 and (self._h or 0) == 0 and self._texture then
    update_texture_size(self)
  end
  return { x = 0, y = 0, width = self._w or 0, height = self._h or 0 }
end
function NodeMethods:setTextureRect(rect, rotated, untrimmedSize)
  if type(rect) == "table" then
    local rx = tonumber(rect.x) or 0
    local ry = tonumber(rect.y) or 0
    local rw = math.max(0, tonumber(rect.width) or 0)
    local rh = math.max(0, tonumber(rect.height) or 0)
    self._textureRect = { x = rx, y = ry, width = rw, height = rh }
    local cw = (type(untrimmedSize) == "table" and tonumber(untrimmedSize.width)) or rw
    local ch = (type(untrimmedSize) == "table" and tonumber(untrimmedSize.height)) or rh
    NodeMethods.setContentSize(self, cw, ch)
  else
    self._textureRect = nil
  end
  return mark_node_dirty(self)
end
function NodeMethods:setTexture(tex)
  local path = extract_tex(tex)
  if path and path ~= "" then
    local refresh = rawget(self, "_className") == "cc.Sprite" and path ~= self._texture
    self._texture = path
    self._textureRect = nil
    update_texture_size(self, refresh)
  end
  return mark_node_dirty(self)
end
NodeMethods.setSpriteFrame = NodeMethods.setTexture
NodeMethods.setDisplayFrame = NodeMethods.setTexture
function NodeMethods:initWithFile(path) self._texture = extract_tex(path); update_texture_size(self); return mark_node_dirty(self) end
function NodeMethods:initWithTexture(tex) self._texture = extract_tex(tex); update_texture_size(self); return mark_node_dirty(self) end
function NodeMethods:initWithSpriteFrame(frame) self._texture = extract_tex(frame); update_texture_size(self); return mark_node_dirty(self) end
function NodeMethods:initWithSpriteFrameName(name) self._texture = extract_tex(name); update_texture_size(self); return mark_node_dirty(self) end
function NodeMethods:loadTextureNormal(tex) self._texture = extract_tex(tex); update_texture_size(self); return mark_node_dirty(self) end
function NodeMethods:setNormalImage(tex) self._texture = extract_tex(tex); return mark_node_dirty(self) end
function NodeMethods:getParent() return self._parent end
function NodeMethods:getChildren() return self._children or {} end
function NodeMethods:getChildrenCount()
  return #(self._children or {})
end
function NodeMethods:setTag(tag) self._tag = tag; return self end
function NodeMethods:getTag() return self._tag or 0 end
function NodeMethods:setName(name) self._name = name; return mark_node_dirty(self) end
function NodeMethods:getName() return self._name or "" end
function NodeMethods:setColor(color) if type(color) == "table" then self._c = color end; return mark_node_dirty(self) end
function NodeMethods:getColor() return self._c or { r = 255, g = 255, b = 255 } end
function NodeMethods:setPosVar(point)
  if type(point) == "table" then
    self._posVar = { x = tonumber(point.x) or 0, y = tonumber(point.y) or 0 }
  end
  return mark_node_dirty(self)
end
function NodeMethods:setGravity(point)
  if type(point) == "table" then
    self._gravity = { x = tonumber(point.x) or 0, y = tonumber(point.y) or 0 }
  end
  return mark_node_dirty(self)
end
function NodeMethods:setStartSize(size)
  self._startSize = tonumber(size) or 0
  return mark_node_dirty(self)
end
function NodeMethods:setEndSize(size)
  self._endSize = tonumber(size) or 0
  return mark_node_dirty(self)
end
local function update_label_size(self)
  if rawget(self, "_charMapFile") then
    local s = tostring(rawget(self, "_text") or "")
    local cw = tonumber(rawget(self, "_charMapW")) or 30
    local ch = tonumber(rawget(self, "_charMapH")) or 30
    local spaceW = math.max(4, math.floor(cw * 0.45 + 0.5))
    local totalW = 0
    for i = 1, #s do
      if string.byte(s, i) == 32 then
        totalW = totalW + spaceW
      else
        totalW = totalW + cw
      end
    end
    self._w = math.max(1, totalW)
    self._h = ch
    return
  end
  local width = tonumber(rawget(self, "_dimW")) or 0
  local height = tonumber(rawget(self, "_dimH")) or 0
  if rawget(self, "_hasExplicitDim") and width <= 0 and height <= 0 then return end
  local fontSize = tonumber(rawget(self, "_fontSize")) or 22
  if type(__host_measure_text) == "function" then
    local mw, mh = __host_measure_text(rawget(self, "_text") or "", fontSize, width, rawget(self, "_outlineSize"))
    self._w = width > 0 and width or math.max(1, math.ceil(mw))
    self._h = height > 0 and height or math.max(1, math.ceil(mh))
    return
  end
  local maxChars, lines = 0, 0
  for line in ((rawget(self, "_text") or "") .. string.char(10)):gmatch(
      "(.-)" .. string.char(10)) do
    local chars = utf8.len(line) or #line
    maxChars = math.max(maxChars, chars)
    if width > 0 then
      lines = lines + math.max(1, math.ceil(chars * fontSize * 0.56 / width))
    else
      lines = lines + 1
    end
  end
  self._w = width > 0 and width or math.max(1, math.ceil(maxChars * fontSize * 0.56))
  self._h = height > 0 and height or math.ceil(lines * fontSize * 1.25)
end

function NodeMethods:setString(text)
  local s = tostring(text or "")
  if type(_G.__host_sanitize_vn_text) == "function" then
    s = _G.__host_sanitize_vn_text(s)
  end
  self._text = s
  if rawget(self, "_isLabelNode") then update_label_size(self) end
  return mark_node_dirty(self)
end
function NodeMethods:setDimensions(w, h)
  if type(w) == "table" then w, h = w.width, w.height end
  self._dimW, self._dimH = tonumber(w) or 0, tonumber(h) or 0
  self._hasExplicitDim = self._dimW > 0 or self._dimH > 0
  if rawget(self, "_isLabelNode") then
    update_label_size(self)
  else
    self:setContentSize(self._dimW, self._dimH)
  end
  return mark_node_dirty(self)
end
function NodeMethods:getDimensions()
  return size_table(rawget(self, "_dimW") or 0, rawget(self, "_dimH") or 0)
end
function NodeMethods:setWidth(w)
  if rawget(self, "_isLabelNode") then
    return NodeMethods.setDimensions(self, w, rawget(self, "_dimH"))
  end
  return self:setContentSize(tonumber(w) or 0, self._h or 0)
end
function NodeMethods:setHeight(h)
  if rawget(self, "_isLabelNode") then
    return NodeMethods.setDimensions(self, rawget(self, "_dimW"), h)
  end
  return self:setContentSize(self._w or 0, tonumber(h) or 0)
end
function NodeMethods:setMaxLineWidth(w)
  self._dimW = tonumber(w) or 0
  self._hasExplicitDim = true
  if rawget(self, "_text") ~= nil then
    if self._dimW <= 0 and (tonumber(rawget(self, "_dimH")) or 0) <= 0 then
      self._hasExplicitDim = false
      update_label_size(self)
      self._hasExplicitDim = true
    else
      update_label_size(self)
    end
  end
  return self
end
function NodeMethods:setHorizontalAlignment(a) self._hAlign = tonumber(a); return mark_node_dirty(self) end
function NodeMethods:setVerticalAlignment(a) self._vAlign = tonumber(a); return mark_node_dirty(self) end
function NodeMethods:setAlignment(h, v)
  if h ~= nil then self._hAlign = tonumber(h) end
  if v ~= nil then self._vAlign = tonumber(v) end
  return mark_node_dirty(self)
end
function NodeMethods:setCascadeOpacityEnabled(b)
  self._cascadeOpacity = not not b
  return mark_node_dirty(self)
end
function NodeMethods:isCascadeOpacityEnabled()
  return rawget(self, "_cascadeOpacity") == true
end
function NodeMethods:setSystemFontSize(sz)
  self._fontSize = tonumber(sz) or 22
  if rawget(self, "_isLabelNode") then update_label_size(self) end
  return mark_node_dirty(self)
end
function NodeMethods:getSystemFontSize() return rawget(self, "_fontSize") or 22 end
function NodeMethods:setLineBreakWithoutSpace(b) self._lineBreakWithoutSpace = not not b; return self end

function NodeMethods:getPosition3D()
  return { x = self._x or 0, y = self._y or 0, z = rawget(self, "_z3d") or 0 }
end
function NodeMethods:setPosition3D(x, y, z)
  if type(x) == "table" then x, y, z = x.x, x.y, x.z end
  self._x, self._y, self._z3d = tonumber(x) or 0, tonumber(y) or 0, tonumber(z) or 0
  return mark_node_dirty(self)
end
function NodeMethods:getString() return self._text or "" end
function NodeMethods:setTitleText(text)
  local s = tostring(text or "")
  if type(_G.__host_sanitize_vn_text) == "function" then
    s = _G.__host_sanitize_vn_text(s)
  end
  local caption = rawget(self, "mTitleLabel")
  if caption then
    caption:setString(s)
    self._titleText = nil
  else
    self._titleText = s
  end
  return mark_node_dirty(self)
end
function NodeMethods:getTitleText() return self._titleText or "" end

function NodeMethods:registerScriptHandler(fn)
  self._scriptHandler = fn
  if self._isEntered and fn then
    local ok1, err1 = pcall(fn, "enter")
    if not ok1 then __host_log("[scriptHandler error]", tostring(err1)) end
    local ok2, err2 = pcall(fn, "enterTransitionFinish")
    if not ok2 then __host_log("[scriptHandler error]", tostring(err2)) end
  end
  return self
end
function NodeMethods:unregisterScriptHandler()
  self._scriptHandler = nil
end

function NodeMethods:setGray(b) self._isGray = (b == true); return mark_node_dirty(self) end
function NodeMethods:setEnabled(b) self._enabled = (b ~= false); return self end
function NodeMethods:isEnabled() return self._enabled ~= false end
function NodeMethods:setBright(b) self._bright = (b ~= false); return self end

ScriptHandlerMgr = ScriptHandlerMgr or {}
local script_handler_mgr_inst = {}
function ScriptHandlerMgr:getInstance()
  return script_handler_mgr_inst
end
function script_handler_mgr_inst:registerScriptHandler(node, handler, handlerType)
  if type(node) ~= "table" then return end
  local htype = tonumber(handlerType) or 0
  local hmap = rawget(node, "_scriptHandlersByType")
  if type(hmap) ~= "table" then
    hmap = {}
    rawset(node, "_scriptHandlersByType", hmap)
  end
  hmap[htype] = handler
  if htype == 0 then
    if type(node.registerScriptHandler) == "function" then
      node:registerScriptHandler(handler)
    else
      rawset(node, "_scriptHandler", handler)
    end
  end
end
function script_handler_mgr_inst:unregisterScriptHandler(node, handlerType)
  if type(node) ~= "table" then return end
  local htype = tonumber(handlerType) or 0
  local hmap = rawget(node, "_scriptHandlersByType")
  if type(hmap) == "table" then hmap[htype] = nil end
  if htype == 0 then
    if type(node.unregisterScriptHandler) == "function" then
      node:unregisterScriptHandler()
    else
      rawset(node, "_scriptHandler", nil)
    end
  end
end
function script_handler_mgr_inst:getScriptHandler(node, handlerType)
  if type(node) ~= "table" then return nil end
  local htype = tonumber(handlerType) or 0
  local hmap = rawget(node, "_scriptHandlersByType")
  if type(hmap) == "table" and hmap[htype] ~= nil then return hmap[htype] end
  if htype == 0 then return rawget(node, "_scriptHandler") end
  return nil
end
function script_handler_mgr_inst:removeScriptHandler(node, handlerType)
  self:unregisterScriptHandler(node, handlerType)
end
function script_handler_mgr_inst:removeObjectAllHandlers(node)
  if type(node) ~= "table" then return end
  rawset(node, "_scriptHandlersByType", nil)
  if type(node.unregisterScriptHandler) == "function" then
    node:unregisterScriptHandler()
  else
    rawset(node, "_scriptHandler", nil)
  end
end

local function point(x, y) return { x = tonumber(x) or 0, y = tonumber(y) or 0 } end
function NodeMethods:getTouchBeganPosition() return self._touchBegan or point(0, 0) end
function NodeMethods:getTouchMovePosition() return self._touchMove or point(0, 0) end
function NodeMethods:getTouchEndPosition() return self._touchEnd or point(0, 0) end
do
  local function anchor_offset(node)
    local anchor, size = node:getAnchorPoint(), node:getContentSize()
    return anchor.x * size.width, anchor.y * size.height
  end

  local function transform(node, x, y, inverse)
    local ax, ay = anchor_offset(node)
    local tx, ty = node:getPosition()
    local parent = rawget(node, "_parent")
    if parent and rawget(parent, "_className") == "cc.ParallaxNode" then
      local ratio = rawget(node, "_parallaxRatio")
      local offset = rawget(node, "_parallaxOffset")
      if type(ratio) == "table" and type(offset) == "table" then
        local px, py = parent:getPosition()
        tx = (tonumber(offset.x) or 0) - px * (1 - (tonumber(ratio.x) or 1))
        ty = (tonumber(offset.y) or 0) - py * (1 - (tonumber(ratio.y) or 1))
      end
    end
    if node:isIgnoreAnchorPointForPosition() then tx, ty = tx + ax, ty + ay end
    local sx, sy = node:getScaleX(), node:getScaleY()
    local angle = math.rad(-node:getRotation())
    local c, s = math.cos(angle), math.sin(angle)
    if inverse then
      x, y = x - tx, y - ty
      return ax + (sx ~= 0 and (c * x + s * y) / sx or 0),
             ay + (sy ~= 0 and (-s * x + c * y) / sy or 0)
    end
    x, y = (x - ax) * sx, (y - ay) * sy
    return tx + c * x - s * y, ty + s * x + c * y
  end

  function NodeMethods:convertToWorldSpace(pt)
    local p = point(pt and pt.x, pt and pt.y)
    local node = self
    while node do
      p.x, p.y = transform(node, p.x, p.y, false)
      node = rawget(node, "_parent")
    end
    return p
  end

  function NodeMethods:convertToNodeSpace(pt)
    local p = point(pt and pt.x, pt and pt.y)
    local parent = rawget(self, "_parent")
    if parent then p = parent:convertToNodeSpace(p) end
    return point(transform(self, p.x, p.y, true))
  end

  function NodeMethods:convertToWorldSpaceAR(pt)
    local p = point(pt and pt.x, pt and pt.y)
    local ax, ay = anchor_offset(self)
    return self:convertToWorldSpace(point(p.x + ax, p.y + ay))
  end

  function NodeMethods:convertToNodeSpaceAR(pt)
    local p = self:convertToNodeSpace(pt)
    local ax, ay = anchor_offset(self)
    return point(p.x - ax, p.y - ay)
  end

  function NodeMethods:getWorldPosition()
    return self:convertToWorldSpaceAR(point(0, 0))
  end

  function NodeMethods:getLeftBoundary()
    local b = self:getBoundingBox()
    return b.x
  end

  function NodeMethods:getBottomBoundary()
    local b = self:getBoundingBox()
    return b.y
  end

  function NodeMethods:getRightBoundary()
    local b = self:getBoundingBox()
    return b.x + b.width
  end

  function NodeMethods:getTopBoundary()
    local b = self:getBoundingBox()
    return b.y + b.height
  end

  local function bounds(node, convert)
    local size = node:getContentSize()
    local p1 = convert(node, 0, 0)
    local p2 = convert(node, size.width, 0)
    local p3 = convert(node, 0, size.height)
    local p4 = convert(node, size.width, size.height)
    local left, bottom = math.min(p1.x, p2.x, p3.x, p4.x), math.min(p1.y, p2.y, p3.y, p4.y)
    return {
      x = left, y = bottom,
      width = math.max(p1.x, p2.x, p3.x, p4.x) - left,
      height = math.max(p1.y, p2.y, p3.y, p4.y) - bottom,
    }
  end

  function NodeMethods:getBoundingBox()
    return bounds(self, function(node, x, y) return point(transform(node, x, y, false)) end)
  end

  function NodeMethods:getBoundingBoxToWorld()
    return bounds(self, function(node, x, y) return node:convertToWorldSpace(point(x, y)) end)
  end
end

function NodeMethods:setRotation3D(value)
  local xy = point(value and value.x, value and value.y)
  self._rotation3DX, self._rotation3DY = xy.x, xy.y
  self._flipX = math.cos(math.rad(xy.y)) < 0
  self._flipY = math.cos(math.rad(xy.x)) < 0
  return self:setRotation(value and value.z)
end

function NodeMethods:getRotation3D()
  return { x = self._rotation3DX or 0, y = self._rotation3DY or 0, z = self:getRotation() }
end

function NodeMethods:addTouchEventListener(fn)
  self._touchFn = fn
  if rawget(self, "_touchEnabled") ~= false then self._interactive = true end
  mark_node_dirty(self)
end
function NodeMethods:addClickEventListener(fn) self._clickFn = fn; self._interactive = true; mark_node_dirty(self) end
function NodeMethods:registerScriptTapHandler(fn) self._tapFn = fn; self._interactive = true; mark_node_dirty(self) end
function NodeMethods:registerScriptTouchHandler(fn, isMultiTouches, priority, swallowsTouches)
  self._scriptTouchFn = fn
  self._scriptTouchSwallow = (swallowsTouches == true)
  self._interactive = true
  mark_node_dirty(self)
end
function NodeMethods:unregisterScriptTouchHandler()
  self._scriptTouchFn = nil
  self._scriptTouchSwallow = nil
  mark_node_dirty(self)
end

-- UI & Layout Component Shims
function NodeMethods:setBackGroundColorType(t) return self end
function NodeMethods:setBackGroundColor(c) self._bgColor = c; return mark_node_dirty(self) end
function NodeMethods:setBackGroundColorOpacity(o) self._bgOpacity = o; return mark_node_dirty(self) end
function NodeMethods:setClippingEnabled(b) self._clipping = (b ~= false); return mark_node_dirty(self) end
function NodeMethods:setLayoutType(t) self._layoutType = t; return self end
function NodeMethods:setBounceEnabled(b) return self end
function NodeMethods:setDirection(d) self._direction = d; return mark_node_dirty(self) end
function NodeMethods:setTouchEnabled(b)
  local enabled = (b ~= false and b ~= nil)
  self._touchEnabled = enabled
  self._interactive = enabled
  return mark_node_dirty(self)
end
function NodeMethods:setBackGroundImage(img) self._bgImage = img; return mark_node_dirty(self) end
function NodeMethods:setBackGroundImageScale9Enabled(b) return self end
function NodeMethods:setItemModel(model) self._itemModel = model; return self end
function NodeMethods:setItemsMargin(m) self._itemsMargin = m; return self end
function NodeMethods:getItemsMargin() return tonumber(rawget(self, "_itemsMargin")) or 0 end
function NodeMethods:pushBackDefaultItem()
  local item = ccui.Layout:create()
  self:addChild(item)
  return item
end
function NodeMethods:pushBackCustomItem(item)
  self:addChild(item)
  return item
end
function NodeMethods:getItems() return self._children or {} end
function NodeMethods:removeItem(idx)
  if self._children and self._children[idx + 1] then
    local child = table.remove(self._children, idx + 1)
    if type(child) == "table" then
      child._parent = nil
      exit_tree(child, 0)
      cleanup_node_tree(child, 0)
    end
  end
end
function NodeMethods:getCurSelectedIndex() return tonumber(rawget(self, "_curSelectedIndex")) or 0 end
function NodeMethods:forceDoLayout() end
function NodeMethods:doLayout() end
function NodeMethods:requestDoLayout() end
function NodeMethods:addScrollViewEventListener(fn) self._scrollFn = fn end
function NodeMethods:addEventListener(fn) self._eventFn = fn; self._interactive = true; return self end
function NodeMethods:getInnerContainer() return self end
function NodeMethods:getInnerContainerSize() return self:getContentSize() end
function NodeMethods:jumpToLeft() end
function NodeMethods:jumpToTop() end
function NodeMethods:jumpToPercentBothDirection(pt) end
function NodeMethods:setPressedActionEnabled(b) return self end
function NodeMethods:loadTexture(tex) self._texture = extract_tex(tex); update_texture_size(self); return mark_node_dirty(self) end
function NodeMethods:loadTextures(n, s, d, cn, cd) self._texture = extract_tex(n); update_texture_size(self); return mark_node_dirty(self) end
function NodeMethods:setScale9Enabled(b) return self end
function NodeMethods:setAlphaThreshold(a) self._alphaThreshold = a; return mark_node_dirty(self) end
function NodeMethods:setStencil(s)
  self._stencil = s
  if type(s) == "table" then rawset(s, "_stencilHost", self) end
  return mark_node_dirty(self)
end
function NodeMethods:setFlippedX(f) self._flipX = f; return mark_node_dirty(self) end
function NodeMethods:setFlippedY(f) self._flipY = f; return mark_node_dirty(self) end
function NodeMethods:setBlendFunc(src, dst)
  local s, d = src, dst
  if type(src) == "table" then
    s = src.src or src[1]
    d = src.dst or src[2]
  end
  s = tonumber(s) or 1
  d = tonumber(d) or 0x0303
  self._blendFunc = { src = s, dst = d }
  if d == 1 then
    self._blendMode = "add"
    self._blendAdditive = true
  elseif s == 0x0306 then
    self._blendMode = "multiply"
    self._blendAdditive = false
  elseif (s == 1 and d == 0x0301) or s == 0x0307 then
    self._blendMode = "screen"
    self._blendAdditive = false
  else
    self._blendMode = nil
    self._blendAdditive = false
  end
  return mark_node_dirty(self)
end
function NodeMethods:getBlendFunc()
  return rawget(self, "_blendFunc") or { src = 1, dst = 0x0303 }
end
function NodeMethods:setPercent(p)
  p = tonumber(p) or 0
  if p ~= p then p = 0 end
  self._percent = math.max(0, math.min(100, p))
  return mark_node_dirty(self)
end
NodeMethods.setPercentage = NodeMethods.setPercent
function NodeMethods:getPercentage() return self:getPercent() end
function NodeMethods:getPercent() return self._percent or 0 end

ccui.TouchEventType = { began = 0, moved = 1, ended = 2, canceled = 3 }
ccui.ListViewEventType = ccui.ListViewEventType or { ONSELECTEDITEM_START = 0, ONSELECTEDITEM_END = 1 }

-- EditBox Methods & Class Definitions
local editbox_extra = {
  _init = function(self, ...)
    local args = { ... }
    if type(args[1]) == "table" and (args[1]._className == "ccui.EditBox" or args[1] == ccui.EditBox or args[1] == cc.EditBox) then
      table.remove(args, 1)
    end
    local size, bgNormal, bgPressed, bgDisabled = args[1], args[2], args[3], args[4]
    if type(size) == "table" then
      self._w = tonumber(size.width) or 200
      self._h = tonumber(size.height) or 50
    else
      self._w = tonumber(size) or 200
      self._h = 50
    end
    self._isEditBox = true
    self._text = ""
    self._placeholder = ""
    self._inputFlag = -1
    self._inputMode = 0
    self._texture = extract_tex(bgNormal)
  end,
  setText = function(self, value) self._text = tostring(value or ""); return mark_node_dirty(self) end,
  getText = function(self) return self._text or "" end,
  setPlaceHolder = function(self, value) self._placeholder = tostring(value or ""); return mark_node_dirty(self) end,
  setPlaceholderText = function(self, value) self._placeholder = tostring(value or ""); return mark_node_dirty(self) end,
  getPlaceHolder = function(self) return self._placeholder or "" end,
  setInputFlag = function(self, value) self._inputFlag = value; return mark_node_dirty(self) end,
  setInputMode = function(self, value) self._inputMode = value; return mark_node_dirty(self) end,
  setFont = function(self, name, size) self._fontName = name; self._fontSize = size; return mark_node_dirty(self) end,
  setPlaceholderFont = function(self, name, size) self._placeholderFontName = name; self._placeholderFontSize = size; return self end,
  setFontName = function(self, name) self._fontName = name; return mark_node_dirty(self) end,
  setFontSize = function(self, size) self._fontSize = size; return mark_node_dirty(self) end,
  setFontColor = function(self, color) self._fontColor = color; return mark_node_dirty(self) end,
  setPlaceholderFontName = function(self, name) self._placeholderFontName = name; return self end,
  setPlaceholderFontSize = function(self, size) self._placeholderFontSize = size; return self end,
  setPlaceholderFontColor = function(self, color) self._placeholderFontColor = color; return self end,
  setMaxLength = function(self, len) self._maxLength = len; return self end,
  setReturnType = function(self, t) self._returnType = t; return self end,
  setTextHorizontalAlignment = function(self, align) self._hAlign = align; return self end,
  getTextHorizontalAlignment = function(self) return self._hAlign or 0 end,
  registerScriptEditBoxHandler = function(self, fn) self._editBoxFn = fn; return self end,
  unregisterScriptEditBoxHandler = function(self) self._editBoxFn = nil end,
  getInactiveLabel = function(self) return nil end,
  richText = false,
}

for k, v in pairs(editbox_extra) do
  if k ~= "_init" then NodeMethods[k] = v end
end

local EditBoxClass = make_ext_class("ccui.EditBox", editbox_extra)
rawset(ccui, "EditBox", EditBoxClass)
rawset(cc, "EditBox", EditBoxClass)

local function round25_color(color)
  if type(color) ~= "table" then return nil end
  return { r = tonumber(color.r) or 0, g = tonumber(color.g) or 0,
    b = tonumber(color.b) or 0, a = tonumber(color.a) or 255 }
end

function NodeMethods:enableOutline(color, size)
  self._outlineColor = round25_color(color)
  self._outlineSize = self._outlineColor and math.max(0, tonumber(size) or 1) or 0
  if rawget(self, "_isLabelNode") then update_label_size(self) end
  return mark_node_dirty(self)
end

function NodeMethods:enableShadow(color, offset, blur)
  self._shadowColor = round25_color(color)
  offset = type(offset) == "table" and offset or {}
  self._shadowOffset = { x = tonumber(offset.x or offset.width) or 2,
    y = tonumber(offset.y or offset.height) or -2 }
  self._shadowBlur = math.max(0, tonumber(blur) or 0)
  return mark_node_dirty(self)
end

function NodeMethods:getSprite() return self end
function NodeMethods:getRendererNormal() return self end
function NodeMethods:getRendererClicked() return self end
function NodeMethods:getRendererDisabled() return self end
function NodeMethods:getProtectedChildByTag(tag)
  local child = self:getChildByTag(tag)
  if child then return child end
  if rawget(self, "_className") == "ccui.Button" then return self end
  return nil
end

-- RichText & RichElement Support
local dirty_richtexts = setmetatable({}, { __mode = "k" })

local function mark_rich_dirty(self)
  self._richDirty = true
  dirty_richtexts[self] = true
  mark_node_dirty(self)
end

function __flush_dirty_richtexts()
  if not next(dirty_richtexts) then return end
  local snapshot = {}
  for rt in pairs(dirty_richtexts) do snapshot[#snapshot + 1] = rt end
  for _, rt in ipairs(snapshot) do dirty_richtexts[rt] = nil end
  for _, rt in ipairs(snapshot) do
    if rt._richDirty and not tolua.isnull(rt) then
      rt:formatText()
      mark_node_dirty(rt)
    end
  end
end

local function set_rich_outline(self, color, size)
  NodeMethods.enableOutline(self, color, size)
  mark_rich_dirty(self)
  return self
end

local richtext_extra = {
  _init = function(self)
    self._text = ""
    self._fontSize = 22
    self._c = { r = 255, g = 255, b = 255 }
    self._elements = {}
    mark_rich_dirty(self)
  end,
  pushBackElement = function(self, elem)
    if type(elem) == "table" then
      table.insert(self._elements, elem)
      mark_rich_dirty(self)
    end
    return self
  end,
  insertElement = function(self, elem, idx)
    if type(elem) == "table" then
      idx = math.floor(tonumber(idx) or #self._elements)
      table.insert(self._elements, math.max(1, math.min(#self._elements + 1, idx + 1)), elem)
      mark_rich_dirty(self)
    end
    return self
  end,
  removeElement = function(self, elem_or_idx)
    local index = tonumber(elem_or_idx)
    if not index then
      for i, elem in ipairs(self._elements) do
        if elem == elem_or_idx then index = i - 1; break end
      end
    end
    if index and index % 1 == 0 and index >= 0 and index < #self._elements then
      table.remove(self._elements, index + 1)
      mark_rich_dirty(self)
    end
    return self
  end,
  setLabelOutline = set_rich_outline,
  enableOutline = set_rich_outline,
  enableShadow = function(self, ...)
    NodeMethods.enableShadow(self, ...)
    mark_rich_dirty(self)
    return self
  end,
  setAlignment = function(self, align, valign)
    self._hAlign = tonumber(align)
    self._richVAlign = tonumber(valign)
    mark_rich_dirty(self)
    return self
  end,
  setTextArrange = function(self, arrange)
    self._arrange = arrange
    mark_rich_dirty(self)
    return self
  end,
  ignoreContentAdaptWithSize = function(self, ignore)
    self._ignoreAdapt = ignore
    mark_rich_dirty(self)
    return self
  end,
  setImageElementScale = function(self, scale)
    self._imageElementScale = tonumber(scale) or 1
    mark_rich_dirty(self)
    return self
  end,
  formatText = function(self)
    local stroke = tonumber(rawget(self, "_outlineSize")) or 0
    local outline = rawget(self, "_outlineColor")
    if not self._richDirty and self._richStroke == stroke and self._richOutline == outline then
      return self
    end
    self._richDirty, self._richStroke, self._richOutline = false, stroke, outline

    local elements = self._elements
    local adapt = self._ignoreAdapt ~= false
    local width = adapt and 0 or math.max(0, self._richBoxW or 0)
    local height = adapt and 0 or math.max(0, self._richBoxH or 0)
    self._dimW, self._dimH = width > 0 and width or nil, height > 0 and height or nil
    self._richRuns, self._richSummary = nil, nil

    local single = #elements == 1 and rawget(elements[1], "_text") ~= nil
    local singleOpacity = single and rawget(elements[1], "_o") or 255
    local narrowOutline = width > 0 and width <= 100 and stroke > 0
    if not narrowOutline and (#elements == 0 or (single and singleOpacity == 255 and height == 0)) then
      local elem = single and elements[1] or nil
      if elem then
        self._c, self._fontName, self._fontSize = elem._c, elem._fontName, elem._fontSize
      end
      local text = elem and elem._text or (self._richString or "")
      local w, h = __host_measure_text(text, self._fontSize, width, stroke)
      self._text = text
      self._w = width > 0 and width or math.ceil(w)
      self._h = height > 0 and height or (text == "" and 0 or math.ceil(h))
      return self
    end

    if #elements == 0 then
      local text = self._richString or ""
      if text == "" then
        self._text, self._w, self._h = text, width, height
        return self
      end
      elements = {{ _text = text, _fontSize = self._fontSize, _fontName = self._fontName,
        _c = self._c, _o = 255 }}
    end

    -- Lay out text and images together in content coordinates. Each output
    -- child already belongs to a line, so Pixi does not wrap it again.
    self._text = nil
    local lines, runs, summary = {}, {}, {}
    local line = { w = 0, h = 0, pieces = {} }
    local _, defaultHeight = __host_measure_text("M", self._fontSize, 0, stroke)
    local totalHeight, maxWidth, pending = 0, 0, nil
    local function finish_line()
      line.h = line.h > 0 and line.h or defaultHeight
      lines[#lines + 1] = line
      totalHeight = totalHeight + line.h
      maxWidth = math.max(maxWidth, line.w)
      line = { w = 0, h = 0, pieces = {} }
      pending = nil
    end
    local function same_style(a, b)
      if a == b then return true end
      local ac, bc = a._c, b._c
      return a._fontName == b._fontName and a._fontSize == b._fontSize
        and a._o == b._o and ac.r == bc.r and ac.g == bc.g
        and ac.b == bc.b and ac.a == bc.a
    end
    local function add_piece(elem, text, texture, w, h)
      local pieces = line.pieces
      local previous = pieces[#pieces]
      if text and previous and previous.text and same_style(previous.elem, elem) then
        previous.text = previous.text .. text
        local mergedW, mergedH = __host_measure_text(previous.text, elem._fontSize, 0, stroke)
        line.w = previous.x + mergedW
        previous.w, previous.h = mergedW, mergedH
        line.h = math.max(line.h, mergedH)
      else
        pieces[#pieces + 1] = { elem = elem, text = text, texture = texture,
          x = line.w, w = w, h = h }
        line.w, line.h = line.w + w, math.max(line.h, h)
      end
    end
    local function queue_spaces(elem, text)
      if text == "" then return end
      local w, h = __host_measure_text(text, elem._fontSize, 0, 0)
      pending = pending or {}
      pending[#pending + 1] = { elem = elem, text = text, w = w, h = h }
    end

    local function projected_width(elem, text, w)
      local endX = line.w
      local previous = line.pieces[#line.pieces]
      local prevElem, prevText, startX
      if previous and previous.text then
        prevElem, prevText, startX = previous.elem, previous.text, previous.x
      end
      if pending then
        for _, gap in ipairs(pending) do
          if prevText and same_style(prevElem, gap.elem) then
            prevText = prevText .. gap.text
            endX = startX + __host_measure_text(prevText, gap.elem._fontSize, 0, stroke)
          else
            prevElem, prevText, startX = gap.elem, gap.text, endX
            endX = endX + gap.w
          end
        end
      end
      if text and prevText and same_style(prevElem, elem) then
        return startX + __host_measure_text(prevText .. text, elem._fontSize, 0, stroke)
      end
      return endX + w
    end

    local function put(elem, text, texture, w, h)
      if width > 0 and projected_width(elem, text, w) > width then
        if #line.pieces > 0 then
          finish_line()
        else
          -- Drop leading whitespace when it would force an empty wrapped line.
          pending = nil
        end
      end
      if pending then
        for _, gap in ipairs(pending) do
          add_piece(gap.elem, gap.text, nil, gap.w, gap.h)
        end
        pending = nil
      end
      add_piece(elem, text, texture, w, h)
    end

    for _, elem in ipairs(elements) do
      local text, texture = rawget(elem, "_text"), rawget(elem, "_texture")
      if texture then
        summary[#summary + 1] = "{" .. texture .. "}"
        local w, h = image_size(texture)
        local scale = self._imageElementScale or 1
        put(elem, nil, texture, (w or 0) * scale, (h or 0) * scale)
      elseif text and text ~= "" then
        summary[#summary + 1] = text
        local size = elem._fontSize
        local normalized = text:gsub("\r\n", "\n"):gsub("\r", "\n")
        local cursor = 0
        for row in (normalized .. "\n"):gmatch("([^\n]*)\n") do
          -- Carry spaces across element boundaries until the next piece or wrap.
          for spaces, word in row:gmatch("([ \t]*)([^ \t]+)") do
            queue_spaces(elem, spaces)
            local ww, wh = __host_measure_text(word, size, 0, stroke)
            if width > 0 and ww > width then
              local part, pw, ph = "", 0, 0
              for _, code in utf8.codes(word) do
                local glyph = utf8.char(code)
                local joined = part .. glyph
                local jw, jh = __host_measure_text(joined, size, 0, stroke)
                if part ~= "" and projected_width(elem, joined, jw) > width then
                  put(elem, part, nil, pw, ph)
                  finish_line()
                  part = glyph
                  pw, ph = __host_measure_text(glyph, size, 0, stroke)
                else
                  part, pw, ph = joined, jw, jh
                end
              end
              if part ~= "" then put(elem, part, nil, pw, ph) end
            else
              put(elem, word, nil, ww, wh)
            end
          end
          queue_spaces(elem, row:match("[ \t]+$") or "")
          cursor = cursor + #row + 1
          -- The extra delimiter only terminates iteration.
          if cursor <= #normalized then finish_line() end
        end
      end
    end
    finish_line()

    self._w = width > 0 and width or math.ceil(maxWidth)
    self._h = height > 0 and height or math.ceil(totalHeight)
    local hAlign = self._hAlign == 1 and 0.5 or self._hAlign == 2 and 1 or 0
    local vAlign = self._richVAlign == 2 and 1 or self._richVAlign == 1 and 0.5 or 0
    local y = self._h - math.max(0, self._h - totalHeight) * vAlign
    for _, row in ipairs(lines) do
      local x = (self._w - row.w) * hAlign
      for _, piece in ipairs(row.pieces) do
        if piece.texture or piece.text:find("%S") then
          local elem = piece.elem
          __next_node_id = __next_node_id + 1
          runs[#runs + 1] = {
            _nodeId = __next_node_id, _className = "RichTextRun",
            _text = piece.text, _texture = piece.texture,
            _x = x + piece.x, _y = y - row.h / 2,
            _w = piece.w, _h = piece.h, _ax = 0, _ay = 0.5,
            _fontName = rawget(elem, "_fontName"), _fontSize = rawget(elem, "_fontSize"),
            _c = elem._c, _o = elem._o,
            _outlineColor = outline, _outlineSize = stroke,
            _shadowColor = self._shadowColor, _shadowOffset = self._shadowOffset,
            _shadowBlur = self._shadowBlur,
          }
        end
      end
      y = y - row.h
    end
    self._richRuns, self._richSummary = runs, table.concat(summary)
    return self
  end,
  setContentSize = function(self, w, h)
    if type(w) == "table" then w, h = w.width, w.height end
    self._richBoxW, self._richBoxH = tonumber(w) or 0, tonumber(h) or 0
    mark_rich_dirty(self)
    return self
  end,
}

local RichTextClass = make_ext_class("ccui.RichText", richtext_extra)
-- wrap_class prefers raw class methods to the shared NodeMethods table.
for name, method in pairs(richtext_extra) do
  if name ~= "_init" then RichTextClass[name] = method end
end
function RichTextClass:getContentSize()
  self:formatText()
  return NodeMethods.getContentSize(self)
end
function RichTextClass:setDimensions(w, h)
  self:setContentSize(w, h)
  self:ignoreContentAdaptWithSize(false)
  return self:formatText()
end
function RichTextClass:setMaxLineWidth(width) return self:setDimensions(width, 0) end
function RichTextClass:setString(text)
  local value = tostring(text or "")
  if not self._richDirty and #self._elements == 0 and self._richString == value then
    return self
  end
  self._elements = {}
  self._richString = value
  mark_rich_dirty(self)
  return self:formatText()
end
function RichTextClass:setSystemFontSize(size)
  self._fontSize = tonumber(size) or 22
  for _, elem in ipairs(self._elements) do
    if rawget(elem, "_text") ~= nil then elem._fontSize = self._fontSize end
  end
  mark_rich_dirty(self)
  return self:formatText()
end
RichTextClass.setFontSize = RichTextClass.setSystemFontSize

rawset(ccui, "RichText", RichTextClass)

local RichElementTextClass = make_ext_class("ccui.RichElementText")
RichElementTextClass.create = function(...)
  local args = { ... }
  if type(args[1]) == "table" and (args[1]._className == "ccui.RichElementText" or args[1] == RichElementTextClass or args[1] == ccui.RichElementText) then
    table.remove(args, 1)
  end
  local tag, color, opacity, text, fontName, fontSize = args[1], args[2], args[3], args[4], args[5], args[6]
  local textStr = tostring(text or "")
  if type(_G.__host_sanitize_vn_text) == "function" then
    textStr = _G.__host_sanitize_vn_text(textStr)
  end
  local inst = {
    _className = "ccui.RichElementText",
    _tag = tag,
    _c = type(color) == "table" and color or { r = 255, g = 255, b = 255 },
    _o = opacity or 255,
    _text = textStr,
    _fontName = fontName,
    _fontSize = tonumber(fontSize) or 22
  }
  setmetatable(inst, RichElementTextClass)
  register_node(inst)
  return inst
end
rawset(ccui, "RichElementText", RichElementTextClass)

local RichElementImageClass = make_ext_class("ccui.RichElementImage")
RichElementImageClass.create = function(...)
  local args = { ... }
  if type(args[1]) == "table" and (args[1]._className == "ccui.RichElementImage" or args[1] == RichElementImageClass or args[1] == ccui.RichElementImage) then
    table.remove(args, 1)
  end
  local tag, color, opacity, filePath = args[1], args[2], args[3], args[4]
  local inst = {
    _className = "ccui.RichElementImage",
    _tag = tag,
    _c = type(color) == "table" and color or { r = 255, g = 255, b = 255 },
    _o = opacity or 255,
    _texture = filePath
  }
  setmetatable(inst, RichElementImageClass)
  register_node(inst)
  return inst
end
rawset(ccui, "RichElementImage", RichElementImageClass)

local scale9_extra = {
  _init = function(self, ...)
    local args = { ... }
    if args[1] == self or args[1] == rawget(ccui, "Scale9Sprite")
        or args[1] == rawget(cc, "Scale9Sprite") then
      table.remove(args, 1)
    end
    local texture, rect
    for _, arg in ipairs(args) do
      local tex = extract_tex(arg)
      if tex and not texture then texture = tex end
      if type(arg) == "table" and arg.x ~= nil and arg.y ~= nil
          and arg.width ~= nil and arg.height ~= nil then
        rect = { x = arg.x, y = arg.y, width = arg.width, height = arg.height }
      end
    end
    self._texture = texture
    if texture then
      update_texture_size(self)
    elseif rect then
      self._w, self._h = tonumber(rect.width) or 0, tonumber(rect.height) or 0
    end
    if rect then self._capInsets = rect end
  end,
  setPreferredSize = function(self, w, h) self:setContentSize(w, h); return self end,
  getPreferredSize = function(self) return self:getContentSize() end,
  setCapInsets = function(self, rect) self._capInsets = rect; return mark_node_dirty(self) end,
  setBackGroundImageCapInsets = function(self, rect) self._capInsets = rect; return mark_node_dirty(self) end,
  getCapInsets = function(self) return self._capInsets or { x = 0, y = 0, width = 0, height = 0 } end,
  setInsetLeft = function(self, value) self._insetLeft = tonumber(value) or 0; return self end,
  setInsetRight = function(self, value) self._insetRight = tonumber(value) or 0; return self end,
  setInsetTop = function(self, value) self._insetTop = tonumber(value) or 0; return self end,
  setInsetBottom = function(self, value) self._insetBottom = tonumber(value) or 0; return self end,
  getInsetLeft = function(self) return self._insetLeft or 0 end,
  getInsetRight = function(self) return self._insetRight or 0 end,
  getInsetTop = function(self) return self._insetTop or 0 end,
  getInsetBottom = function(self) return self._insetBottom or 0 end,
}
for k, v in pairs(scale9_extra) do
  if k ~= "_init" then NodeMethods[k] = v end
end
local Scale9SpriteClass = make_ext_class("ccui.Scale9Sprite", scale9_extra)
Scale9SpriteClass.createWithSpriteFrame = Scale9SpriteClass.create
Scale9SpriteClass.createWithSpriteFrameName = Scale9SpriteClass.create
Scale9SpriteClass.initWithFile = function(self, ...)
  scale9_extra._init(self, ...)
  return mark_node_dirty(self)
end
Scale9SpriteClass.initWithSpriteFrame = Scale9SpriteClass.initWithFile
Scale9SpriteClass.initWithSpriteFrameName = Scale9SpriteClass.initWithFile
rawset(ccui, "Scale9Sprite", Scale9SpriteClass)
rawset(cc, "Scale9Sprite", Scale9SpriteClass)

cc.PROGRESS_TIMER_TYPE_RADIAL = 0
cc.PROGRESS_TIMER_TYPE_BAR = 1
local progress_extra = {
  _init = function(self, ...)
    local args = { ... }
    if args[1] == self or args[1] == rawget(cc, "ProgressTimer") then
      table.remove(args, 1)
    end
    local sprite = type(args[1]) == "table" and args[1] or nil
    self:setSprite(sprite)
    self._c = sprite and rawget(sprite, "_c") or nil
    self._percent = 0
    self._progressType = 0
    self._midpoint = { x = 0.5, y = 0.5 }
    self._barChangeRate = { x = 1, y = 0 }
    self._reverseDirection = false
  end,
  setPercentage = NodeMethods.setPercent,
  getPercentage = function(self) return tonumber(self._percent) or 0 end,
  setSprite = function(self, sp)
    if type(sp) ~= "table" then sp = nil end
    if sp and rawget(sp, "_parent") == self then sp:removeFromParent() end
    self._sprite = sp
    self._texture = sp and extract_tex(sp) or nil
    self._w = sp and tonumber(rawget(sp, "_w")) or 0
    self._h = sp and tonumber(rawget(sp, "_h")) or 0
    update_texture_size(self)
    return self
  end,
  getSprite = function(self) return self._sprite or self end,
  setType = function(self, t) self._progressType = tonumber(t) or 0; return self end,
  getType = function(self) return self._progressType or 0 end,
  setMidpoint = function(self, pt)
    pt = type(pt) == "table" and pt or {}
    self._midpoint = { x = tonumber(pt.x) or 0, y = tonumber(pt.y) or 0 }
    return self
  end,
  setBarChangeRate = function(self, pt)
    pt = type(pt) == "table" and pt or {}
    self._barChangeRate = { x = tonumber(pt.x) or 0, y = tonumber(pt.y) or 0 }
    return self
  end,
  setReverseDirection = function(self, rev) self._reverseDirection = (rev == true); return self end,
}
for k, v in pairs(progress_extra) do
  if k ~= "_init" then NodeMethods[k] = v end
end
local ProgressTimerClass = make_ext_class("cc.ProgressTimer", progress_extra)
rawset(cc, "ProgressTimer", ProgressTimerClass)

local function install_ns_fallback(ns_name, ns_tbl)
  if type(ns_tbl) ~= "table" then return end
  local mt = getmetatable(ns_tbl) or {}
  mt.__index = function(tbl, key)
    local full_name = ns_name .. "." .. tostring(key)
    local cls = make_ext_class(full_name)
    rawset(tbl, key, cls)
    return cls
  end
  setmetatable(ns_tbl, mt)
end

install_ns_fallback("cc", cc)
install_ns_fallback("ccui", ccui)
install_ns_fallback("sp", sp)
install_ns_fallback("ccs", ccs)
install_ns_fallback("ccexp", ccexp)

local function install_fileutils()
  local old = cc.FileUtils.getInstance
  local singleton
  cc.FileUtils.getInstance = function(...)
    if not singleton then singleton = old(...) end
    return singleton
  end
  local fu = cc.FileUtils:getInstance()
  function fu:fullPathForFilename(path) return get_path(path) end
  function fu:isFileExist(path)
    local w = image_size(path)
    return (w ~= nil) or get_path(path) ~= path
  end
  function fu:getWritablePath() return "/tmp/" end
  function fu:isDirectoryExist(path) return true end
  function fu:createDirectory(path) return true end
  function fu:removeDirectory(path) return true end
  function fu:removeFile(path) return true end
  function fu:getStringFromFile(path)
    local resolved = get_path(path)
    return ""
  end
  function fu:addSearchPath(path) end
  function fu:getValueMapFromFile(path)
    if __host_get_plist_value_map then
      local ok, value = pcall(__host_get_plist_value_map, path)
      if ok and type(value) == "table" then return value end
    end
    return {}
  end
end
install_fileutils()

local function install_textures()
  local safe_cache_index = function(t, k)
    if type(k) == "string" and (string.sub(k, 1, 1) == "_" or string.sub(k, -6) == "Handle" or string.match(k, "^m[A-Z]")) then
      return nil
    end
    return function(self, ...) return self end
  end

  local tc = cc.TextureCache:getInstance()
  setmetatable(tc, { __index = safe_cache_index })
  tc.addImage = function(self, path, ...) return texture_obj(path) end
  tc.getTextureForKey = function(self, path) return texture_obj(path) end
  tc.addImageAsync = function(self, path, cb) local t = texture_obj(path); if type(cb) == "function" then pcall(cb, t) end; return t end
  tc.reloadTexture = function(self, key) return true end
  cc.TextureCache.getInstance = function() return tc end
  cc.TextureCache.sharedTextureCache = function() return tc end
  _G.CCTextureCache = cc.TextureCache
  director_inst.getTextureCache = function() return tc end

  local sfc = cc.SpriteFrameCache:getInstance()
  setmetatable(sfc, { __index = safe_cache_index })
  sfc.getSpriteFrame = function(self, name) return frame_obj(name) end
  sfc.getSpriteFrameByName = sfc.getSpriteFrame
  sfc.spriteFrameByName = sfc.getSpriteFrame
  sfc.addSpriteFrames = function(self, plist, png) end
  sfc.addSpriteFramesWithFile = sfc.addSpriteFrames
  cc.SpriteFrameCache.getInstance = function() return sfc end
  cc.SpriteFrameCache.getSpriteFrame = function(self, name) return frame_obj(name) end
  cc.SpriteFrameCache.getSpriteFrameByName = cc.SpriteFrameCache.getSpriteFrame
end
install_textures()

-- Class Wrapping & NodeMethods Injection
local wrapped_funcs = setmetatable({}, { __mode = "k" })
local wrapped_index = setmetatable({}, { __mode = "k" })

local function round25_finite(value)
  return type(value) == "number" and value == value and math.abs(value) < math.huge
end

local function round25_bounds(view, inner)
  return math.min(0, (view._w or 0) - (inner._w or 0)),
    math.min(0, (view._h or 0) - (inner._h or 0))
end

local function round25_clamp(value, low, high)
  value = tonumber(value)
  if not round25_finite(value) then value = 0 end
  return math.max(low, math.min(high, value))
end

do
  local constants = {
    TABLECELL_TOUCHED = 5,
    TABLECELL_SIZE_FOR_INDEX = 6,
    TABLECELL_SIZE_AT_INDEX = 7,
    NUMBER_OF_CELLS_IN_TABLEVIEW = 8,
    SCROLLVIEW_SCRIPT_SCROLL = 0,
    SCROLLVIEW_SCRIPT_ZOOM = 1,
    SCROLLVIEW_DIRECTION_NONE = -1,
    SCROLLVIEW_DIRECTION_HORIZONTAL = 0,
    SCROLLVIEW_DIRECTION_VERTICAL = 1,
    SCROLLVIEW_DIRECTION_BOTH = 2,
    TABLEVIEW_FILL_TOPDOWN = 0,
    TABLEVIEW_FILL_BOTTOMUP = 1,
  }
  cc.Handler = rawget(cc, "Handler") or {}
  for key, default in pairs(constants) do
    local value = rawget(cc, key) or default
    cc[key] = value
    cc.Handler[key] = rawget(cc.Handler, key) or value
  end
  ccui.CheckBoxEventType = { selected = 0, unselected = 1 }
  ccui.PageViewEventType = ccui.PageViewEventType or { turning = 0 }

  function NodeMethods:addEventListenerCheckBox(fn)
    self:addEventListener(fn)
    return self
  end
  function NodeMethods:setSelectedState(selected)
    self._selected = not not selected
    return self
  end
  function NodeMethods:getSelectedState() return self._selected == true end
  function NodeMethods:scrollToPage(index)
    self._currentPageIndex = tonumber(index) or 0
    return self
  end
  function NodeMethods:getCurPageIndex() return self._currentPageIndex or 0 end
  function NodeMethods:reloadData() return self end

  local function widget_class(name, methods)
    local cls = make_ext_class(name, methods)
    -- Wrapped lookup checks class members before the shared NodeMethods.
    for key, method in pairs(methods) do
      if key ~= "_init" then rawset(cls, key, method) end
    end
    return cls
  end

  local function load_widget_texture(self, texture)
    self._texture = extract_tex(texture)
    update_texture_size(self)
    return self
  end

  local function sync_checkbox_visual(self)
    local crossTex = rawget(self, "_frontCrossTexture")
    local cross = rawget(self, "_crossSprite")
    if crossTex and crossTex ~= "" then
      if type(cross) ~= "table" then
        cross = cc.Sprite:create(crossTex)
        rawset(self, "_crossSprite", cross)
        NodeMethods.addChild(self, cross, 5)
      else
        cross:setTexture(crossTex)
      end
      local w = self._w or 0
      local h = self._h or 0
      if w == 0 or h == 0 then
        local iw, ih = image_size(self._texture or crossTex)
        w, h = iw or 48, ih or 48
      end
      cross:setPosition(w * 0.5, h * 0.5)
      cross:setVisible(self._selected == true)
    elseif type(cross) == "table" then
      cross:setVisible(false)
    end
  end

  local function set_checkbox_selected(self, selected)
    self._selected = not not selected
    sync_checkbox_visual(self)
    return self
  end

  local CheckBoxClass = widget_class("ccui.CheckBox", {
    _init = function(self, normal, selectedBg, frontCross, ...)
      self._selected = false
      self._interactive = true
      if normal == rawget(ccui, "CheckBox") then normal, selectedBg, frontCross = selectedBg, frontCross, ... end
      if normal ~= nil then load_widget_texture(self, normal) end
      if frontCross ~= nil then
        self._frontCrossTexture = extract_tex(frontCross)
        sync_checkbox_visual(self)
      end
    end,
    loadTextures = function(self, normal, selectedBg, frontCross)
      if normal ~= nil then load_widget_texture(self, normal) end
      if frontCross ~= nil then self._frontCrossTexture = extract_tex(frontCross) end
      sync_checkbox_visual(self)
      return self
    end,
    loadTextureBackGround = function(self, texture)
      load_widget_texture(self, texture)
      sync_checkbox_visual(self)
      return self
    end,
    loadTextureBackGroundSelected = function(self, texture)
      self._bgSelectedTexture = extract_tex(texture)
      return self
    end,
    loadTextureBackGroundDisabled = function(self, texture)
      self._bgDisabledTexture = extract_tex(texture)
      return self
    end,
    loadTextureFrontCross = function(self, texture)
      self._frontCrossTexture = extract_tex(texture)
      sync_checkbox_visual(self)
      return self
    end,
    loadTextureFrontCrossDisabled = function(self, texture)
      self._frontCrossDisabledTexture = extract_tex(texture)
      return self
    end,
    setSelected = set_checkbox_selected,
    setSelectedState = set_checkbox_selected,
    isSelected = NodeMethods.getSelectedState,
    getSelectedState = NodeMethods.getSelectedState,
    addEventListener = NodeMethods.addEventListener,
    addEventListenerCheckBox = NodeMethods.addEventListenerCheckBox,
  })
  rawset(ccui, "CheckBox", CheckBoxClass)

  local function sync_slider_visual(self)
    local pct = self._maxPercent > 0 and ((self._percent or 0) * 100 / self._maxPercent) or 0
    local w = self._w or 0
    local h = self._h or 0
    if (w == 0 or h == 0) and self._texture then
      local iw, ih = image_size(self._texture)
      w, h = iw or 0, ih or 0
    end
    local progTex = rawget(self, "_sliderProgressTexture")
    if progTex and progTex ~= "" then
      local bar = rawget(self, "_sliderProgressNode")
      if type(bar) ~= "table" then
        bar = ccui.LoadingBar:create(progTex)
        rawset(self, "_sliderProgressNode", bar)
        NodeMethods.addChild(self, bar, 2)
      end
      if bar._texture ~= progTex then
        bar:loadTexture(progTex)
      end
      local pw, ph = image_size(progTex)
      local bw = (w > 0) and w or (pw or 0)
      local bh = (h > 0) and h or (ph or 0)
      if bw > 0 and bh > 0 then
        bar:setContentSize(bw, bh)
        bar:setAnchorPoint(0.5, 0.5)
        bar:setPosition(bw * 0.5, bh * 0.5)
      end
      bar:setPercent(pct)
    end
    local ballTex = rawget(self, "_sliderBallTexture")
    if ballTex and ballTex ~= "" then
      local ball = rawget(self, "_sliderBallNode")
      if type(ball) ~= "table" then
        ball = cc.Sprite:create(ballTex)
        rawset(self, "_sliderBallNode", ball)
        NodeMethods.addChild(self, ball, 4)
      end
      if w > 0 then
        ball:setPosition(w * (pct / 100), h * 0.5)
      end
    end
  end

  local function set_slider_percent(self, percent)
    self._percent = math.max(0, math.min(self._maxPercent, tonumber(percent) or 0))
    sync_slider_visual(self)
    return self
  end

  local function load_slider_progress(self, texture)
    self._sliderProgressTexture = extract_tex(texture)
    sync_slider_visual(self)
    return self
  end

  local SliderClass = widget_class("ccui.Slider", {
    _init = function(self, bar, ball, ...)
      if bar == rawget(ccui, "Slider") then bar, ball = ball, ... end
      self._percent, self._maxPercent = 0, 100
      if type(ball) == "string" then self._sliderBallTexture = extract_tex(ball) end
      if bar ~= nil then load_widget_texture(self, bar) end
      sync_slider_visual(self)
    end,
    loadBarTexture = function(self, texture)
      load_widget_texture(self, texture)
      sync_slider_visual(self)
      return self
    end,
    loadProgressBarTexture = load_slider_progress,
    loadProgressBarTextures = load_slider_progress,
    loadSlidBallTextures = function(self, normal, pressed, disabled)
      self._sliderBallTexture = extract_tex(normal)
      self._sliderBallPressedTexture = extract_tex(pressed)
      self._sliderBallDisabledTexture = extract_tex(disabled)
      sync_slider_visual(self)
      return self
    end,
    setPercent = set_slider_percent,
    getPercent = function(self) return self._percent end,
    setMaxPercent = function(self, maximum)
      self._maxPercent = math.max(0, tonumber(maximum) or 100)
      return set_slider_percent(self, self._percent)
    end,
    addEventListener = NodeMethods.addEventListener,
    addEventListenerSlider = NodeMethods.addEventListener,
  })
  rawset(ccui, "Slider", SliderClass)

  -- Show the selected page in the viewport shared by the page layouts.
  local function update_page_visibility(self)
    for i, page in ipairs(self._pages) do
      page:setVisible(i - 1 == self._currentPageIndex)
    end
  end

  local function insert_page(self, page, index)
    local pages = self._pages
    index = tonumber(index)
    if type(page) ~= "table" or not index or index % 1 ~= 0 or index < 0 or index > #pages then
      return self
    end
    for _, existing in ipairs(pages) do
      if existing == page then return self end
    end
    table.insert(pages, index + 1, page)
    update_page_visibility(self)
    self:addChild(page)
    return self
  end

  local function remove_page_at(self, index)
    local pages = self._pages
    index = tonumber(index)
    if not index or index % 1 ~= 0 or index < 0 or index >= #pages then return self end
    local page = table.remove(pages, index + 1)
    self._currentPageIndex = math.min(self._currentPageIndex, math.max(0, #pages - 1))
    update_page_visibility(self)
    if rawget(page, "_parent") == self then page:removeFromParent() end
    return self
  end

  local PageViewClass = widget_class("ccui.PageView", {
    _init = function(self)
      self._pages, self._currentPageIndex = {}, 0
      self._touchEnabled = true
      self._clipping = true
    end,
    addPage = function(self, page) return insert_page(self, page, #self._pages) end,
    insertPage = insert_page,
    removePage = function(self, page)
      for i, existing in ipairs(self._pages) do
        if existing == page then return remove_page_at(self, i - 1) end
      end
      return self
    end,
    removePageAtIndex = remove_page_at,
    removeAllPages = function(self)
      local removed = self._pages
      self._pages, self._currentPageIndex = {}, 0
      for _, page in ipairs(removed) do
        if rawget(page, "_parent") == self then page:removeFromParent() end
      end
      return self
    end,
    getPage = function(self, index)
      index = tonumber(index)
      return index and self._pages[index + 1]
    end,
    getPages = function(self)
      local pages = {}
      for i, page in ipairs(self._pages) do pages[i] = page end
      return pages
    end,
    getCurrentPageIndex = NodeMethods.getCurPageIndex,
    getCurPageIndex = NodeMethods.getCurPageIndex,
    scrollToPage = function(self, index, animated)
      index = tonumber(index)
      if index and index % 1 == 0 and index >= 0 and index < #self._pages then
        self._currentPageIndex = index
        update_page_visibility(self)
      end
      local event_fn = self._eventFn
      if type(event_fn) == "function" then
        do local ok, err = pcall(event_fn, self, ccui.PageViewEventType.turning)
        if not ok then __host_log("[PAGEVIEW] turning error: " .. tostring(err)) end
      end
      end
      return self
    end,
    addEventListener = NodeMethods.addEventListener,
    addEventListenerPageView = NodeMethods.addEventListener,
  })
  rawset(ccui, "PageView", PageViewClass)

  local TableViewCellClass = widget_class("cc.TableViewCell", {
    _init = function(self) self._tableIndex = -1 end,
    getIdx = function(self) return self._tableIndex end,
    setIdx = function(self, index) self._tableIndex = index; return self end,
    reset = function(self) self._tableIndex = -1; return self end,
  })
  rawset(cc, "TableViewCell", TableViewCellClass)
  _G.CCTableViewCell = TableViewCellClass

  local function query_table_handler(self, keys, ...)
    for _, key in ipairs(keys) do
      local fn = self._tableHandlers[key]
      if type(fn) == "function" then
        local ok, first, second = pcall(fn, self, ...)
        if ok then return first, second end
        __host_log("[TABLEVIEW] handler error: " .. tostring(first))
        return nil
      end
    end
  end

  local function layout_table_cells(self)
    local inner = self._tableContainer
    local horizontal = self._tableDirection == cc.SCROLLVIEW_DIRECTION_HORIZONTAL
    local viewportW, viewportH = self._w or 0, self._h or 0
    local width, height = 0, 0
    for index = 0, self._tableCount - 1 do
      local cell = self._tableCells[index]
      local h, w = query_table_handler(self, {
        27, 6, cc.Handler.TABLECELL_SIZE_FOR_INDEX,
      }, index)
      if type(h) == "table" then h, w = h.height, h.width end
      w = math.max(0, tonumber(w) or (cell and cell._w) or 0)
      h = math.max(0, tonumber(h) or (cell and cell._h) or 0)
      self._tableSizes[index] = { w = w, h = h }
      if horizontal then width, height = width + w, math.max(height, h)
      else width, height = math.max(width, w), height + h end
    end
    width, height = math.max(viewportW, width), math.max(viewportH, height)
    inner:setContentSize(width, height)
    local cursor = 0
    for index = 0, self._tableCount - 1 do
      local cell, size = self._tableCells[index], self._tableSizes[index]
      if cell then
        cell:setAnchorPoint(0, 0)
        cell:setContentSize(size.w, size.h)
        if horizontal then cell:setPosition(cursor, 0)
        elseif self._tableFillOrder == cc.TABLEVIEW_FILL_TOPDOWN then
          cell:setPosition(0, height - cursor - size.h)
        else cell:setPosition(0, cursor) end
      end
      cursor = cursor + (horizontal and size.w or size.h)
    end
    self:setContentOffset(self:getContentOffset())
  end

  local function update_table_cell(self, index)
    index = tonumber(index)
    if not index or index % 1 ~= 0 or index < 0 then return self end
    local cell = query_table_handler(self, {
      28, 7, rawget(cc.Handler, "TABLECELL_AT_INDEX") or 28,
      cc.TABLECELL_SIZE_AT_INDEX,
      cc.Handler.TABLECELL_SIZE_AT_INDEX,
    }, index)
    if type(cell) ~= "table" then return self end

    local old = self._tableCells[index]
    if old and old ~= cell then
      self._tableCells[index] = nil
      old:removeFromParent()
      table.insert(self._tableReuse, old)
    end
    self._tableCells[index] = cell
    rawset(cell, "_tableIndex", index)
    local inner = self._tableContainer
    if rawget(cell, "_parent") ~= inner then inner:addChild(cell) end
    if not self._tableReloading then layout_table_cells(self) end
    return self
  end

  local TableViewClass = widget_class("cc.TableView", {
    _init = function(self, dataSource, size, ...)
      if dataSource == rawget(cc, "TableView") then dataSource, size = size, ... end
      if size == nil and type(dataSource) == "table" and dataSource.width ~= nil then
        size, dataSource = dataSource, nil
      end
      size = type(size) == "table" and size or {}
      self._w, self._h = tonumber(size.width) or 0, tonumber(size.height) or 0
      self._tableDataSource = dataSource
      self._tableDirection = cc.SCROLLVIEW_DIRECTION_VERTICAL
      self._tableFillOrder = cc.TABLEVIEW_FILL_BOTTOMUP
      self._clipping = true
      self._tableCount, self._tableSizes = 0, {}
      local inner = ccui.Layout:create()
      inner:setAnchorPoint(0, 0)
      inner:setPosition(0, 0)
      inner:setContentSize(self._w, self._h)
      self._tableContainer = inner
      NodeMethods.addChild(self, inner)
      self._tableHandlers, self._tableCells, self._tableReuse = {}, {}, {}
    end,
    setDirection = function(self, direction) self._tableDirection = direction; return self end,
    setVerticalFillOrder = function(self, order) self._tableFillOrder = order; return self end,
    setDelegate = function(self, delegate) self._tableDelegate = delegate; return self end,
    setDataSource = function(self, dataSource) self._tableDataSource = dataSource; return self end,
    registerScriptHandler = function(self, fn, handlerType)
      if handlerType ~= nil then self._tableHandlers[handlerType] = fn end
      return self
    end,
    reloadData = function(self)
      local previous = self._tableCells
      self._tableCells = {}
      self._tableContainer:removeAllChildren(false)
      for _, cell in pairs(previous) do
        if rawget(cell, "_parent") == nil then table.insert(self._tableReuse, cell) end
      end

      local count = tonumber(query_table_handler(self, {
        29, 8, cc.NUMBER_OF_CELLS_IN_TABLEVIEW,
        cc.Handler.NUMBER_OF_CELLS_IN_TABLEVIEW,
        rawget(cc.Handler, "TABLEVIEW_NUMS_OF_CELLS") or 29,
      }))
      self._tableCount = round25_finite(count) and math.max(0, math.floor(count)) or 0
      self._tableSizes = {}
      self._tableReloading = true
      for index = 0, self._tableCount - 1 do update_table_cell(self, index) end
      self._tableReloading = nil
      layout_table_cells(self)
      local min = self:minContainerOffset()
      local top = self._tableDirection ~= cc.SCROLLVIEW_DIRECTION_HORIZONTAL
        and self._tableFillOrder == cc.TABLEVIEW_FILL_TOPDOWN
      self:setContentOffset({ x = 0, y = top and min.y or 0 })
      return self
    end,
    dequeueCell = function(self) return table.remove(self._tableReuse) end,
    cellAtIndex = function(self, index) return self._tableCells[tonumber(index)] end,
    updateCellAtIndex = update_table_cell,
    minContainerOffset = function(self)
      local x, y = round25_bounds(self, self._tableContainer)
      return { x = x, y = y }
    end,
    maxContainerOffset = function(self) return { x = 0, y = 0 } end,
    getContentOffset = function(self)
      local x, y = self._tableContainer:getPosition()
      return { x = x, y = y }
    end,
    setContentOffset = function(self, offset)
      if type(offset) == "table" then
        local x, y = round25_bounds(self, self._tableContainer)
        self._tableContainer:setPosition(round25_clamp(offset.x, x, 0), round25_clamp(offset.y, y, 0))
      end
      return self
    end,
    getContainer = function(self) return self._tableContainer end,
  })
  rawset(cc, "TableView", TableViewClass)
  _G.CCTableView = TableViewClass

  local ExtScrollViewClass = widget_class("cc.ScrollView", {
    _init = function(self, viewSize, container, ...)
      if viewSize == rawget(cc, "ScrollView") then
        viewSize, container = container, ...
      end
      local sz = type(viewSize) == "table" and viewSize or {}
      self._w = tonumber(sz.width) or 0
      self._h = tonumber(sz.height) or 0
      self._clipping = true
      self._touchEnabled = true
      self._scrollDirection = cc.SCROLLVIEW_DIRECTION_BOTH
      self._direction = 3
      self._bounceable = true
      self._scrollHandlers = {}
      if type(container) == "table" then
        self._innerContainer = container
      else
        local inner = cc.Node:create()
        inner:setAnchorPoint(0, 0)
        inner:setPosition(0, 0)
        inner:setContentSize(self._w, self._h)
        self._innerContainer = inner
      end
      if rawget(self._innerContainer, "_parent") ~= self then
        NodeMethods.addChild(self, self._innerContainer)
      end
    end,
    addChild = function(self, child, z, tag)
      if child == self._innerContainer or self._innerContainer == nil then
        return NodeMethods.addChild(self, child, z, tag)
      end
      return self._innerContainer:addChild(child, z, tag)
    end,
    getContainer = function(self) return self._innerContainer end,
    setContainer = function(self, container)
      if type(container) ~= "table" or container == self._innerContainer then
        return self
      end
      if self._innerContainer and rawget(self._innerContainer, "_parent") == self then
        self._innerContainer:removeFromParent()
      end
      self._innerContainer = container
      if rawget(container, "_parent") ~= self then
        NodeMethods.addChild(self, container)
      end
      return self
    end,
    getViewSize = function(self)
      return { width = self._w or 0, height = self._h or 0 }
    end,
    setViewSize = function(self, sz, h)
      if type(sz) == "table" then
        self._w = tonumber(sz.width) or self._w or 0
        self._h = tonumber(sz.height) or self._h or 0
      else
        self._w = tonumber(sz) or self._w or 0
        self._h = tonumber(h) or self._h or 0
      end
      return self
    end,
    setContentSize = function(self, sz, h)
      if self._innerContainer then
        self._innerContainer:setContentSize(sz, h)
      end
      return self
    end,
    getContentSize = function(self)
      if self._innerContainer then
        return self._innerContainer:getContentSize()
      end
      return { width = self._w or 0, height = self._h or 0 }
    end,
    setDirection = function(self, dir)
      self._scrollDirection = tonumber(dir) or cc.SCROLLVIEW_DIRECTION_VERTICAL
      self._direction = ({ [-1] = 0, [0] = 2, [1] = 1, [2] = 3 })[self._scrollDirection] or 1
      return mark_node_dirty(self)
    end,
    getDirection = function(self) return self._scrollDirection end,
    getContentOffset = function(self)
      local c = self._innerContainer
      if not c then return { x = 0, y = 0 } end
      local x, y = c:getPosition()
      return { x = x, y = y }
    end,
    setContentOffset = function(self, pos, _animated)
      if self._innerContainer and type(pos) == "table" then
        self._innerContainer:setPosition(tonumber(pos.x) or 0, tonumber(pos.y) or 0)
      end
      return self
    end,
    minContainerOffset = function(self)
      local c = self._innerContainer or {}
      return {
        x = math.min(0, (self._w or 0) - (c._w or 0)),
        y = math.min(0, (self._h or 0) - (c._h or 0)),
      }
    end,
    maxContainerOffset = function(self) return { x = 0, y = 0 } end,
    setBounceable = function(self, b) self._bounceable = b ~= false; return self end,
    isBounceable = function(self) return self._bounceable ~= false end,
    setTouchEnabled = function(self, e) self._touchEnabled = e ~= false; return self end,
    isTouchEnabled = function(self) return self._touchEnabled ~= false end,
    setDelegate = function(self, d) self._delegate = d; return self end,
    registerScriptHandler = function(self, fn, kind)
      self._scrollHandlers[kind or 0] = fn
      return self
    end,
    unregisterScriptHandler = function(self, kind)
      self._scrollHandlers[kind or 0] = nil
      return self
    end,
  })
  rawset(cc, "ScrollView", ExtScrollViewClass)
  _G.CCScrollView = ExtScrollViewClass

  local ClippingRectangleNodeClass = widget_class("cc.ClippingRectangleNode", {
    _init = function(self, rect, ...)
      if rect == rawget(cc, "ClippingRectangleNode") then rect = ... end
      self._clipRect = rect
      self._clippingEnabled = true
    end,
    setClippingRegion = function(self, rect) self._clipRect = rect; return mark_node_dirty(self) end,
    getClippingRegion = function(self) return self._clipRect end,
    setClippingEnabled = function(self, enabled) self._clippingEnabled = not not enabled; return mark_node_dirty(self) end,
  })
  rawset(cc, "ClippingRectangleNode", ClippingRectangleNodeClass)
end

do
  ccui.ScrollViewDir = rawget(ccui, "ScrollViewDir")
    or { none = 0, vertical = 1, horizontal = 2, both = 3 }

  local scroll_methods = {}

  function scroll_methods:getInnerContainer()
    return rawget(self, "_innerContainer") or self
  end

  function scroll_methods:setInnerContainerSize(w, h)
    if type(w) == "table" then w, h = w.width, w.height end
    local inner = scroll_methods.getInnerContainer(self)
    local view_w, view_h = self._w or 0, self._h or 0
    inner._w = math.max(view_w, tonumber(w) or 0)
    inner._h = math.max(view_h, tonumber(h) or 0)
    local minX, minY = round25_bounds(self, inner)
    inner._x, inner._y = round25_clamp(inner._x, minX, 0), minY
    mark_node_dirty(inner)
    return mark_node_dirty(self)
  end

  function scroll_methods:getInnerContainerSize()
    local inner = scroll_methods.getInnerContainer(self)
    return size_table(inner._w or self._w or 0, inner._h or self._h or 0)
  end

  function scroll_methods:setInnerContainerPosition(x, y)
    scroll_methods.getInnerContainer(self):setPosition(x, y)
    return self
  end

  function scroll_methods:getInnerContainerPosition()
    local inner = scroll_methods.getInnerContainer(self)
    return { x = inner._x or 0, y = inner._y or 0 }
  end

  local function round25_percent(value)
    return round25_clamp(value, 0, 100) / 100
  end

  function scroll_methods:jumpToPercentBothDirection(pt)
    local inner = scroll_methods.getInnerContainer(self)
    local minX, minY = round25_bounds(self, inner)
    pt = type(pt) == "table" and pt or {}
    inner:setPosition(minX * round25_percent(pt.x), minY * (1 - round25_percent(pt.y)))
    return self
  end

  function scroll_methods:jumpToPercentVertical(percent)
    local inner = scroll_methods.getInnerContainer(self)
    local _, minY = round25_bounds(self, inner)
    inner:setPositionY(minY * (1 - round25_percent(percent)))
    return self
  end

  function scroll_methods:jumpToPercentHorizontal(percent)
    local inner = scroll_methods.getInnerContainer(self)
    local minX = round25_bounds(self, inner)
    inner:setPositionX(minX * round25_percent(percent))
    return self
  end

  function scroll_methods:jumpToBottom() return self:jumpToPercentVertical(100) end
  function scroll_methods:jumpToTop() return self:jumpToPercentVertical(0) end
  function scroll_methods:jumpToRight() return self:jumpToPercentHorizontal(100) end
  function scroll_methods:jumpToLeft() return self:jumpToPercentHorizontal(0) end

  function scroll_methods:setContentSize(w, h)
    local old_w, old_h = self._w or 0, self._h or 0
    NodeMethods.setContentSize(self, w, h)
    local inner = rawget(self, "_innerContainer")
    if inner then
      if inner._w == old_w then inner._w = self._w or 0 end
      if inner._h == old_h then inner._h = self._h or 0 end
      inner._w = math.max(self._w or 0, inner._w)
      inner._h = math.max(self._h or 0, inner._h)
      local minX, minY = round25_bounds(self, inner)
      inner._x = round25_clamp(inner._x, minX, 0)
      inner._y = round25_clamp(inner._y, minY, 0)
      mark_node_dirty(inner)
    end
    return mark_node_dirty(self)
  end

  function scroll_methods:addChild(child, ...)
    local inner = rawget(self, "_innerContainer")
    if inner and child ~= inner then
      inner:addChild(child, ...)
    elseif not inner or rawget(inner, "_parent") ~= self then
      NodeMethods.addChild(self, child, ...)
    end
    return self
  end

  function scroll_methods:removeAllChildren(cleanup)
    local inner = rawget(self, "_innerContainer")
    if inner then
      inner:removeAllChildren(cleanup)
    else
      NodeMethods.removeAllChildren(self, cleanup)
    end
    return self
  end

  function scroll_methods:getChildren()
    return NodeMethods.getChildren(scroll_methods.getInnerContainer(self))
  end

  function scroll_methods:getChildrenCount()
    return #scroll_methods.getChildren(self)
  end

  function scroll_methods:getChildByTag(tag)
    return NodeMethods.getChildByTag(scroll_methods.getInnerContainer(self), tag)
  end

  function scroll_methods:removeChild(child, cleanup)
    local inner = scroll_methods.getInnerContainer(self)
    if inner and rawget(child, "_parent") == inner then
      return NodeMethods.removeChild(inner, child, cleanup)
    end
    return NodeMethods.removeChild(self, child, cleanup)
  end

  function scroll_methods:removeChildByTag(tag, cleanup)
    local inner = scroll_methods.getInnerContainer(self)
    local child = inner and NodeMethods.getChildByTag(inner, tag)
    if child then
      return NodeMethods.removeChild(inner, child, cleanup)
    end
    return NodeMethods.removeChildByTag(self, tag, cleanup)
  end

  local function init_scroll(self)
    self._clipping = true
    local inner = ccui.Layout:create()
    inner._ax, inner._ay, inner._x, inner._y = 0, 0, 0, 0
    inner._clipping = false
    inner:setContentSize(self._w or 0, self._h or 0)
    self._innerContainer = inner
    NodeMethods.addChild(self, inner)
  end

  local function listview_is_horizontal(self)
    local direction = rawget(self, '_direction')
    return tonumber(direction) == ccui.ScrollViewDir.horizontal or direction == 'horizontal'
  end

  local function relayout_listview(self)
    local inner = scroll_methods.getInnerContainer(self)
    local items = self._listItems
    for index = #items, 1, -1 do
      if rawget(items[index], "_parent") ~= inner then table.remove(items, index) end
    end
    local margin = tonumber(self._itemsMargin) or 0
    local view_w, view_h = tonumber(self._w) or 0, tonumber(self._h) or 0
    local horizontal = listview_is_horizontal(self)
    local oldX, oldY = inner:getPosition()
    local _, oldTop = round25_bounds(self, inner)
    local extent = margin * math.max(0, #items - 1)
    for _, item in ipairs(items) do
      extent = extent + (tonumber(horizontal and item._w or (not horizontal and item._h)) or 0)
    end

    if horizontal then
      inner:setContentSize(math.max(view_w, extent), view_h)
      inner:setPosition(round25_clamp(oldX, math.min(0, view_w - extent), 0), 0)
      local cursor_x = 0
      for _, item in ipairs(items) do
        local iw, ih = tonumber(item._w) or 0, tonumber(item._h) or 0
        local iax = (item._ax ~= nil and tonumber(item._ax)) or 0.5
        local iay = (item._ay ~= nil and tonumber(item._ay)) or 0.5
        item:setPosition(cursor_x + iax * iw, (view_h - ih) * 0.5 + iay * ih)
        cursor_x = cursor_x + iw + margin
      end
    else
      local inner_h = math.max(view_h, extent)
      inner:setContentSize(view_w, inner_h)
      local top = view_h - inner_h
      inner:setPosition(0, round25_clamp(top + oldY - oldTop, top, 0))
      local cursor_y = inner_h
      for _, item in ipairs(items) do
        local iw, ih = tonumber(item._w) or 0, tonumber(item._h) or 0
        local iax = (item._ax ~= nil and tonumber(item._ax)) or 0.5
        local iay = (item._ay ~= nil and tonumber(item._ay)) or 0.5
        item:setPosition(iax * iw, cursor_y - (1 - iay) * ih)
        cursor_y = cursor_y - ih - margin
      end
    end
    return self
  end

  do
    local set_content_size = NodeMethods.setContentSize
    function NodeMethods:setContentSize(w, h)
      local old_w, old_h = rawget(self, '_w'), rawget(self, '_h')
      local result = set_content_size(self, w, h)
      if old_w ~= rawget(self, '_w') or old_h ~= rawget(self, '_h') then
        local inner = rawget(self, '_parent')
        local list = inner and rawget(inner, '_parent')
        local items = list and rawget(list, '_listItems')
        if items and rawget(list, '_innerContainer') == inner
            and listview_is_horizontal(list) then
          for _, item in ipairs(items) do
            if item == self then
              relayout_listview(list)
              break
            end
          end
        end
      end
      return result
    end
  end

  local list_methods = {}

  function list_methods:addChild(child, ...)
    local inner = scroll_methods.getInnerContainer(self)
    if not listview_is_horizontal(self) or type(child) ~= "table" or child == inner then
      return scroll_methods.addChild(self, child, ...)
    end
    if rawget(child, "_parent") == inner then return self end
    scroll_methods.addChild(self, child, ...)
    table.insert(self._listItems, child)
    return relayout_listview(self)
  end

  function list_methods:insertCustomItem(item, index)
    local items = self._listItems
    index = tonumber(index)
    if type(item) ~= "table" or item == self._innerContainer
      or not index or index % 1 ~= 0 or index < 0 or index > #items then
      return
    end
    for _, existing in ipairs(items) do
      if existing == item then return item end
    end
    table.insert(items, index + 1, item)
    if rawget(item, "_parent") ~= self._innerContainer then
      scroll_methods.addChild(self, item)
    end
    relayout_listview(self)
    return item
  end

  function list_methods:pushBackCustomItem(item)
    return list_methods.insertCustomItem(self, item, #self._listItems)
  end

  local item_model_fields = {
    "_w", "_h", "_ax", "_ay", "_ignoreAnchor", "_touchEnabled",
    "_interactive", "_c", "_bgColor", "_bgOpacity", "_texture",
    "_clipping", "_clippingEnabled", "_cascadeOpacity",
  }

  function list_methods:pushBackDefaultItem()
    local item = ccui.Layout:create()
    local model = self._itemModel
    if type(model) == "table" then
      for _, field in ipairs(item_model_fields) do
        local value = rawget(model, field)
        if value ~= nil then item[field] = value end
      end
    end
    return list_methods.pushBackCustomItem(self, item)
  end

  function list_methods:getItems()
    local items = {}
    for i, item in ipairs(rawget(self, "_listItems") or scroll_methods.getChildren(self)) do
      items[i] = item
    end
    return items
  end

  function list_methods:getItem(index)
    local items = rawget(self, "_listItems") or scroll_methods.getChildren(self)
    return items[(tonumber(index) or 0) + 1]
  end

  function list_methods:getIndex(item)
    local items = rawget(self, "_listItems") or scroll_methods.getChildren(self)
    for i, existing in ipairs(items) do
      if existing == item then return i - 1 end
    end
    return -1
  end

  function list_methods:removeItem(index)
    index = tonumber(index)
    local items = self._listItems
    if not index or index % 1 ~= 0 or index < 0 or index >= #items then return end
    local item = table.remove(items, index + 1)
    if rawget(item, "_parent") == self._innerContainer then item:removeFromParent() end
    relayout_listview(self)
  end

  function list_methods:removeAllChildren(cleanup)
    self._listItems = {}
    scroll_methods.removeAllChildren(self, cleanup)
    return relayout_listview(self)
  end

  list_methods.removeAllItems = list_methods.removeAllChildren
  list_methods.forceDoLayout = relayout_listview
  list_methods.doLayout = relayout_listview
  list_methods.requestDoLayout = relayout_listview

  function list_methods:setContentSize(w, h)
    NodeMethods.setContentSize(self, w, h)
    return relayout_listview(self)
  end

  function list_methods:setItemsMargin(margin)
    NodeMethods.setItemsMargin(self, margin)
    return relayout_listview(self)
  end
  function list_methods:getItemsMargin()
    return NodeMethods.getItemsMargin(self)
  end

  function list_methods:setDirection(direction)
    NodeMethods.setDirection(self, direction)
    return relayout_listview(self)
  end
  function list_methods:getCurSelectedIndex()
    return tonumber(rawget(self, "_curSelectedIndex")) or 0
  end
  function list_methods:addEventListener(fn)
    self._eventFn = fn
    self._interactive = true
    return self
  end

  local ScrollViewClass = make_ext_class("ccui.ScrollView", { _init = init_scroll })
  local ListViewClass = make_ext_class("ccui.ListView", {
    _init = function(self)
      self._listItems = {}
      init_scroll(self)
    end,
  })
  for name, method in pairs(scroll_methods) do
    rawset(ScrollViewClass, name, method)
    rawset(ListViewClass, name, method)
  end
  for name, method in pairs(list_methods) do rawset(ListViewClass, name, method) end
  rawset(ccui, "ScrollView", ScrollViewClass)
  rawset(ccui, "ListView", ListViewClass)
end

do
  local SpriteBatchNodeClass = make_ext_class("cc.SpriteBatchNode", {
    _init = function(self, first, second)
      local arg = (first == rawget(cc, "SpriteBatchNode")) and second or first
      local tex = extract_tex(arg)
      if tex and tex ~= "" then
        rawset(self, "_batchTexture", tex)
      end
    end,
  })
  SpriteBatchNodeClass.createWithTexture = SpriteBatchNodeClass.create
  rawset(cc, "SpriteBatchNode", SpriteBatchNodeClass)
end

if not rawget(cc, "Control") then
  local ControlClass = {
    __cname = "cc.Control",
    setEnabled = function(self, v) rawset(self, "_enabled", v ~= false) end,
    isEnabled = function(self) return rawget(self, "_enabled") ~= false end,
    setSelected = function(self, v) rawset(self, "_selected", v == true) end,
    isSelected = function(self) return rawget(self, "_selected") == true end,
    setHighlighted = function(self, v) rawset(self, "_highlighted", v == true) end,
    isHighlighted = function(self) return rawget(self, "_highlighted") == true end,
  }
  ControlClass.__index = ControlClass
  setmetatable(ControlClass, { __index = ccui and ccui.Widget or cc.Node })
  ControlClass.create = function(cls)
    local inst = setmetatable({
      _className = "cc.Control",
      _baseClass = "cc.Node",
      _enabled = true,
      _selected = false,
      _highlighted = false,
      _touchEnabled = true,
    }, ControlClass)
    return inst
  end
  rawset(cc, "Control", ControlClass)
end

local class_list = {
  cc and cc.Node, cc and cc.Scene, cc and cc.Layer, cc and cc.LayerColor, cc and cc.LayerGradient,
  cc and cc.Sprite, cc and cc.SpriteBatchNode, cc and cc.Scale9Sprite, cc and cc.Label, cc and cc.LabelTTF, cc and cc.LabelBMFont,
  cc and cc.Menu, cc and cc.MenuItem, cc and cc.MenuItemImage, cc and cc.MenuItemLabel, cc and cc.MenuItemSprite,
  cc and cc.Control, cc and cc.DrawNode, cc and cc.ClippingNode, cc and cc.ParallaxNode, cc and cc.ProgressTimer,
  cc and cc.ParticleSystem, cc and cc.ParticleSystemQuad,
  cc and cc.ParticleFire, cc and cc.ParticleFireworks, cc and cc.ParticleSun,
  cc and cc.ParticleGalaxy, cc and cc.ParticleFlower, cc and cc.ParticleMeteor,
  cc and cc.ParticleSpiral, cc and cc.ParticleExplosion, cc and cc.ParticleSmoke,
  cc and cc.ParticleSnow, cc and cc.ParticleRain, cc and cc.ParticleBatchNode,
  ccui and ccui.Widget, ccui and ccui.Button, ccui and ccui.ImageView, ccui and ccui.Text,
  ccui and ccui.Layout, ccui and ccui.ScrollView, ccui and ccui.ListView, ccui and ccui.LoadingBar,
  ccui and ccui.EditBox, cc and cc.EditBox, ccui and ccui.RichText, ccui and ccui.Scale9Sprite,
  ccui and ccui.CheckBox, ccui and ccui.Slider, ccui and ccui.PageView,
  cc and cc.TableView, cc and cc.TableViewCell, cc and cc.ScrollView, cc and cc.ClippingRectangleNode,
  ScrollSprite, sp and sp.SkeletonAnimation
}

local zero_anchor_classes = {
  [cc.Node] = true,
  [ccui.Layout] = true,
  [ccui.ScrollView] = true,
  [ccui.ListView] = true,
  [ccui.PageView] = true,
  [cc.ClippingNode] = true,
  [cc.ClippingRectangleNode] = true,
  [cc.TableView] = true,
  [cc.TableViewCell] = true,
  [cc.ScrollView] = true,
  [cc.DrawNode] = true,
  [cc.ParallaxNode] = true,
  [sp.SkeletonAnimation] = true,
}

local function wrap_class(cls)
  if type(cls) ~= "table" then return end

  if not wrapped_index[cls] then
    wrapped_index[cls] = true
    local old_index = rawget(cls, "__index")
    cls.__index = function(tbl, key)
      if rawget(cls, key) ~= nil then
        return rawget(cls, key)
      end
      if NodeMethods[key] ~= nil then
        return NodeMethods[key]
      end
      local skey = tostring(key)
      if optional_data_fields[skey] or string.sub(skey, 1, 1) == "_" or string.sub(skey, -1) == "_" or string.sub(skey, 1, 4) == "act_" or string.sub(skey, -6) == "Handle" or string.match(skey, "^m[A-Z]") then
        return nil
      end
      if type(old_index) == "function" then
        return old_index(tbl, key)
      elseif type(old_index) == "table" then
        return old_index[key]
      end
      return nil
    end
  end

  for _, method in ipairs({ "create", "new", "createWithTexture", "createWithSpriteFrame",
    "createWithSpriteFrameName", "createWithFile", "createWithTTF", "createWithSystemFont" }) do
    local original = rawget(cls, method)
    if type(original) == "function" and not wrapped_funcs[original] then
      local wrapper = function(...)
        local inst = original(...)
        if type(inst) == "table" then
          register_node(inst)
          local cn = rawget(inst, "_className") or rawget(cls, "_className") or ""
          if string.find(cn, "Sprite") or string.find(cn, "Button") or string.find(cn, "ImageView")
            or string.find(cn, "Scale9") or string.find(cn, "MenuItem") or string.find(cn, "LoadingBar") then
            local tex = rawget(inst, "_texture")
            if tex and (inst._w or 0) == 0 and (inst._h or 0) == 0 then
              local w, h = image_size(tex)
              if w then inst._w, inst._h = w, h end
            end
          end
          if cls == cc.Scene then
            inst._ignoreAnchor, inst._ax, inst._ay = true, 0, 0
            if (inst._w or 0) == 0 and (inst._h or 0) == 0 then
              inst._w, inst._h = 1136, 640
            end
          elseif cls == cc.Layer or cls == cc.LayerColor or cls == cc.LayerGradient then
            inst._ignoreAnchor, inst._ax, inst._ay = true, 0.5, 0.5
            if (inst._w or 0) == 0 and (inst._h or 0) == 0 then
              inst._w, inst._h = 1136, 640
            end
          elseif zero_anchor_classes[cls] then
            inst._ignoreAnchor = false
            if rawget(inst, "_ax") == nil and rawget(inst, "_ay") == nil then
              inst._ax, inst._ay = 0, 0
            end
          end
          if cls == cc.LayerColor then
            local args = { ... }
            local idx = 1
            if args[1] == cls then idx = 2 end
            local c, w, h = args[idx], args[idx + 1], args[idx + 2]
            if type(c) == "table" then
              inst._c = c
              inst._o = 255
            end
            inst._w, inst._h = w or 1136, h or 640
          elseif cls == cc.ClippingNode then
            local args = { ... }
            local idx = (args[1] == cls) and 2 or 1
            if type(args[idx]) == "table" then
              inst._stencil = args[idx]
            end
          end
        end
        return inst
      end
      wrapped_funcs[original] = true
      wrapped_funcs[wrapper] = true
      cls[method] = wrapper
    end
  end
end
for _, cls in ipairs(class_list) do if cls then wrap_class(cls) end end

-- ScrollSprite accepts speed, direction and then the image.
do
  local original = ScrollSprite.create
  ScrollSprite.create = function(...)
    local args = { ... }
    if args[1] == ScrollSprite then table.remove(args, 1) end
    local image = extract_tex(args[3])
    local inst = original(...)
    if type(inst) == "table" and image then
      inst._texture = image
      local w, h = image_size(image)
      if w and h then inst._w, inst._h = w, h end
    end
    return inst
  end
  ScrollSprite.new = ScrollSprite.create
end

-- Keep the animation state and return usable track entries.
do
  local spine = sp.SkeletonAnimation
  local function construct_spine(original, skel, atlas, ...)
    local inst = original(skel, atlas, ...)
    if type(inst) == "table" then
      if type(skel) == "string" then inst._skelPath = skel end
      if type(atlas) == "string" then inst._atlasPath = atlas end
      inst._ignoreAnchor, inst._ax, inst._ay = false, 0, 0
    end
    return inst
  end
  for _, name in ipairs({ "create", "createWithFile" }) do
    local original = rawget(spine, name)
    spine[name] = function(first, ...)
      if first == spine then return construct_spine(original, ...) end
      return construct_spine(original, first, ...)
    end
  end
  local function entry(track, anim, loop, delay)
    local e = {
      trackIndex = tonumber(track) or 0,
      animation = { name = tostring(anim or "") },
      loop = loop == true, delay = tonumber(delay) or 0,
      timeScale = 1, trackTime = 0, animationEnd = 0
    }
    function e:setTimeScale(value) self.timeScale = tonumber(value) or 1; return self end
    function e:setMixDuration(value) self.mixDuration = tonumber(value) or 0; return self end
    function e:setTrackTime(value) self.trackTime = tonumber(value) or 0; return self end
    function e:getTrackTime() return self.trackTime end
    function e:getAnimation() return self.animation end
    return e
  end
  function spine:setToSetupPose()
    self._combatSetupPose = nil
    self._spineSetupPoseMode = "all"
    self._spineSetupPoseRev = (tonumber(rawget(self, "_spineSetupPoseRev")) or 0) + 1
    self._spineRevision = (tonumber(rawget(self, "_spineRevision")) or 0) + 1
    return self
  end
  function spine:setSlotsToSetupPose()
    self._spineSetupPoseMode = "slots"
    self._spineSetupPoseRev = (tonumber(rawget(self, "_spineSetupPoseRev")) or 0) + 1
    self._spineRevision = (tonumber(rawget(self, "_spineRevision")) or 0) + 1
    return self
  end
  function spine:setBonesToSetupPose()
    self._combatSetupPose = nil
    self._spineSetupPoseMode = "bones"
    self._spineSetupPoseRev = (tonumber(rawget(self, "_spineSetupPoseRev")) or 0) + 1
    self._spineRevision = (tonumber(rawget(self, "_spineRevision")) or 0) + 1
    return self
  end
  function spine:clearTracks() self._tracks = {}; self._curAnim = nil; return self end
  function spine:clearTrack(track)
    if self._tracks then self._tracks[tonumber(track) or 0] = nil end
    return self
  end
  function spine:setTimeScale(value) self._timeScale = tonumber(value) or 1; return mark_node_dirty(self) end
  function spine:getTimeScale() return tonumber(rawget(self, "_timeScale")) or 1 end
  function spine:setPause(b) self._paused = (b == true); return self end
  function spine:isPaused() return rawget(self, "_paused") == true end
  function spine:setAttachmentTexture(slotName, texturePath)
    if type(slotName) ~= "string" or slotName == "" then return self end
    local resolved = tostring(texturePath or "")
    local fu = cc and cc.FileUtils and cc.FileUtils:getInstance()
    local exists = resolved ~= "" and not string.match(resolved, "[/\\\\]%.png$") and resolved ~= ".png" and fu and type(fu.isFileExist) == "function" and fu:isFileExist(resolved)
    if not exists then
      local stem = string.match(resolved, "([^/\\\\]+)%.png$")
      local vnName = nil
      if stem and stem ~= "" and type(AttackModel) == "table" and type(AttackModel.items) == "table" then
        for _, item in pairs(AttackModel.items) do
          if type(item) == "table" and item.attackPic == stem and type(item.name) == "string" and item.name ~= "" then
            vnName = item.name
            break
          end
        end
      end
      if not vnName and type(BattleData) == "table" and type(BattleData.findNodeByPos) == "function" then
        local skel = tostring(rawget(self, "_skelPath") or "")
        local idx = tonumber(string.match(skel, "effect_zitiqieping_ziti(%d+)"))
        if idx then
          local targetMod = idx - 1
          for _, pos in ipairs({ targetMod, targetMod + 6, targetMod + 12 }) do
            if pos > 0 then
              local okN, bNode = pcall(BattleData.findNodeByPos, BattleData, pos)
              if okN and type(bNode) == "table" and type(bNode.config) == "table" then
                local sid = bNode.config.skillId
                if type(sid) == "table" then sid = sid[1] end
                local atk = sid and type(AttackModel) == "table" and type(AttackModel.items) == "table" and AttackModel.items[sid]
                if type(atk) == "table" and type(atk.name) == "string" and atk.name ~= "" then
                  vnName = atk.name
                  break
                end
              end
            end
          end
        end
      end
      if vnName and vnName ~= "" then
        resolved = "__vn_text__:" .. vnName
      else
        resolved = "__hide__"
      end
    end
    self._attachmentTextures = rawget(self, "_attachmentTextures") or {}
    self._attachmentTextures[slotName] = resolved
    self._spineRevision = (tonumber(rawget(self, "_spineRevision")) or 0) + 1
    return mark_node_dirty(self)
  end
  local function setup_pose(node)
    local path = rawget(node, "_skelPath")
    local cached = rawget(node, "_combatSetupPose")
    if cached and cached.path == path then return cached end
    local data = __host_get_spine_setup(path)
    local pose = { path = path, bones = {}, slots = {} }
    local definitions = {}
    for _, bone in ipairs(data.bones) do definitions[bone.name] = bone end

    local function resolve(name, visiting)
      if pose.bones[name] then return pose.bones[name] end
      local bone = definitions[name]
      if not bone or visiting[name] then return nil end
      visiting[name] = true
      local parent = bone.parent and resolve(bone.parent, visiting)
      visiting[name] = nil

      local rotation = tonumber(bone.rotation) or 0
      local rx = math.rad(rotation + (tonumber(bone.shearX) or 0))
      local ry = math.rad(rotation + 90 + (tonumber(bone.shearY) or 0))
      local sx, sy = tonumber(bone.scaleX) or 1, tonumber(bone.scaleY) or 1
      local a, b = math.cos(rx) * sx, math.cos(ry) * sy
      local c, d = math.sin(rx) * sx, math.sin(ry) * sy
      local x, y = tonumber(bone.x) or 0, tonumber(bone.y) or 0
      local worldX, worldY = x, y
      if parent then
        worldX = parent.worldX + parent.a * x + parent.b * y
        worldY = parent.worldY + parent.c * x + parent.d * y
        if bone.transform ~= "onlyTranslation" then
          a, b, c, d = parent.a * a + parent.b * c, parent.a * b + parent.b * d,
                       parent.c * a + parent.d * c, parent.c * b + parent.d * d
        end
      end
      local result = {
        name = name, x = x, y = y, worldX = worldX, worldY = worldY,
        a = a, b = b, c = c, d = d, data = bone,
      }
      pose.bones[name] = result
      return result
    end

    for name in pairs(definitions) do resolve(name, {}) end
    for _, slot in ipairs(data.slots) do pose.slots[slot.name] = pose.bones[slot.bone] end
    node._combatSetupPose = pose
    return pose
  end

  function spine:findBone(name) return setup_pose(self).bones[name] end
  function spine:getBoneData(name)
    local bone = self:findBone(name)
    return bone and bone.data
  end
  function spine:getBonePosition(name)
    local bone = self:findBone(name)
    if bone then return point(bone.worldX, bone.worldY) end
    if name == "root_head" then
      local height = tonumber(rawget(self, "_h")) or 0
      return point(0, height > 0 and height * 0.85 or 140)
    end
    return point(0, 0)
  end
  function spine:getPositionInSkeleton(name)
    return self:getBonePosition(name)
  end
  function spine:getSlotWorldPosition(name)
    local bone = setup_pose(self).slots[name]
    local localPosition = bone and point(bone.worldX, bone.worldY) or self:getBonePosition(name)
    return self:convertToWorldSpaceAR(localPosition)
  end
  function spine:setDebugBBoxEnabled(enabled)
    self._debugBBoxEnabled = enabled == true
    return self
  end
  function spine:setMix(from, to, duration)
    self._mixes = self._mixes or {}
    self._mixes[tostring(from) .. ":" .. tostring(to)] = tonumber(duration) or 0
    return mark_node_dirty(self)
  end
  function spine:setSkin(skin) self._skin = skin; return mark_node_dirty(self) end
  function spine:setAnimation(track, anim, loop)
    local e = entry(track, anim, loop)
    self._tracks = self._tracks or {}
    self._tracks[e.trackIndex] = e
    self._curAnim = anim
    return e
  end
  function spine:addAnimation(track, anim, loop, delay)
    local e = entry(track, anim, loop, delay)
    self._animationQueue = self._animationQueue or {}
    table.insert(self._animationQueue, e)
    return e
  end
  function spine:getCurrent(track)
    return self._tracks and self._tracks[tonumber(track) or 0] or nil
  end
  for _, name in ipairs({
    "registerSpineEventHandler", "unregisterSpineEventHandler",
    "setStartListener", "setInterruptListener", "setEndListener",
    "setDisposeListener", "setCompleteListener", "setEventListener",
    "setTrackStartListener", "setTrackInterruptListener", "setTrackEndListener",
    "setTrackDisposeListener", "setTrackCompleteListener", "setTrackEventListener"
  }) do
    spine[name] = function(self, ...) return self end
  end
end

-- IPlatform Stub (with Web announcement text renderer for AnnouncementLayer)
IPlatform = IPlatform or {}
function IPlatform:getInstance() return self end
local _webViewNodes = {}
local _nextWebViewId = 1
function IPlatform:openWebView(x, y, w, h, content)
  local id = _nextWebViewId
  _nextWebViewId = _nextWebViewId + 1
  local text = tostring(content or "")
  if text ~= "" and not string.match(text, "^https?://") and cc and cc.Director then
    pcall(function()
      local scene = cc.Director:getInstance():getRunningScene()
      if scene and type(ui) == "table" and type(ui.newLabel) == "function" then
        local lbl = ui.newLabel({
          text = text,
          size = 24,
          color = cc.c3b(65, 35, 15),
          dimensions = cc.size(560, 0),
          align = cc.TEXT_ALIGNMENT_LEFT,
        })
        if lbl then
          local winSize = cc.Director:getInstance():getWinSize()
          lbl:setAnchorPoint(cc.p(0, 1))
          lbl:setPosition(cc.p(winSize.width * 0.5 - 155, winSize.height * 0.5 + 165))
          scene:addChild(lbl, 9999)
          _webViewNodes[id] = lbl
        end
      end
    end)
  end
  return id
end
function IPlatform:closeWebView(id)
  if id and _webViewNodes[id] then
    pcall(function() _webViewNodes[id]:removeFromParent() end)
    _webViewNodes[id] = nil
  end
end
for _, cls in ipairs({ cc and cc.Layer, cc and cc.LayerColor, cc and cc.Node }) do
  if type(cls) == "table" and type(cls.__index) == "function" then
    local origIdx = cls.__index
    cls.__index = function(tbl, key)
      local raw = rawget(cls, key)
      if raw ~= nil then return raw end
      return origIdx(tbl, key)
    end
    rawset(cls, "jumpBt", false)
  end
end
function IPlatform:advertise(...) end
function IPlatform:getConfigItem(key)
  local values = {
    Channel = "mqkk", Debug = "0", PartnerID = "1", Version = "1", ProjectName = "Inuyasha",
    ManageCenter = "http://loginsvrtest.ynqyc.moqikaka.com/API/ServerList_Client.ashx"
  }
  return values[key] or ""
end
function IPlatform:getConfigItems(s) end
function IPlatform:setConfigItems(s) end
function IPlatform:onEnter() end
function IPlatform:login() end
function IPlatform:cpInfo(info) end
function IPlatform:getOSType() return "web" end
function IPlatform:getOSVersion() return "1.0" end

-- Additional Shims for Game Engine Helpers
cc.UserDefault = cc.UserDefault or {}
local user_default_data = {}
local function storage_get(key)
  if __host_storage_get then
    local ok, res = pcall(__host_storage_get, tostring(key or ""))
    if ok and res ~= nil then return res end
  end
  return nil
end
local function storage_set(key, val)
  if __host_storage_set then
    pcall(__host_storage_set, tostring(key or ""), tostring(val or ""))
  end
end
local user_default_inst = {
  getStringForKey = function(self, key, def)
    if user_default_data[key] ~= nil then return user_default_data[key] end
    local s = storage_get(key)
    if s and string.sub(s, 1, 2) == "s:" then
      local val = string.sub(s, 3)
      user_default_data[key] = val
      return val
    end
    return def or ""
  end,
  setStringForKey = function(self, key, val)
    local v = tostring(val or "")
    user_default_data[key] = v
    storage_set(key, "s:" .. v)
  end,
  getIntegerForKey = function(self, key, def)
    if user_default_data[key] ~= nil then return tonumber(user_default_data[key]) or def or 0 end
    local s = storage_get(key)
    if s and string.sub(s, 1, 2) == "n:" then
      local val = tonumber(string.sub(s, 3)) or def or 0
      user_default_data[key] = val
      return val
    end
    return def or 0
  end,
  setIntegerForKey = function(self, key, val)
    local v = tonumber(val) or 0
    user_default_data[key] = v
    storage_set(key, "n:" .. tostring(v))
  end,
  getBoolForKey = function(self, key, def)
    if user_default_data[key] ~= nil then return user_default_data[key] == true end
    local s = storage_get(key)
    if s and string.sub(s, 1, 2) == "b:" then
      local val = (string.sub(s, 3) == "1")
      user_default_data[key] = val
      return val
    end
    return def or false
  end,
  setBoolForKey = function(self, key, val)
    local v = (val == true)
    user_default_data[key] = v
    storage_set(key, "b:" .. (v and "1" or "0"))
  end,
  flush = function(self) end,
}
cc.UserDefault.getInstance = function() return user_default_inst end

cc.Application = cc.Application or {}
local app_inst = {
  getTargetPlatform = function() return 0 end,
  openURL = function() end,
}
cc.Application.getInstance = function() return app_inst end

skeletonCache_insert = function(skelPath, atlasPath)
  if type(__host_preload_spine) == "function" and type(skelPath) == "string" and skelPath ~= "" then
    pcall(__host_preload_spine, skelPath, type(atlasPath) == "string" and atlasPath or "")
  end
  return true
end
skeletonCache_delete = skeletonCache_delete or function(...) end
skeletonCache_clear = skeletonCache_clear or function(...) end
UnzipFile = UnzipFile or {}
UnzipFile.__index = UnzipFile
function UnzipFile:new(listener)
  local inst = setmetatable({ _listener = listener }, self)
  register_node(inst)
  return inst
end
function UnzipFile:unzip(src, dst)
  if self._listener then pcall(self._listener, "unzipSuccess", 100, 100) end
end

LoadingWait = LoadingWait or {}
function LoadingWait:begin(...) end
function LoadingWait:ends(...) end

function performWithDelay(node, callback, delay)
  if type(node) == "function" then
    delay = callback
    callback = node
    node = cc.Director:getInstance():getRunningScene()
  end
  if not node or type(node) ~= "table" then
    node = cc.Director:getInstance():getRunningScene()
  end
  if node and type(callback) == "function" then
    local act = cc.Sequence:create({
      cc.DelayTime:create(tonumber(delay) or 0),
      cc.CallFunc:create(callback)
    })
    if node.runAction then return node:runAction(act) end
  end
  return 0
end

function schedule(node, callback, interval)
  if type(callback) == "function" and node and node.runAction then
    local act = cc.RepeatForever:create(cc.Sequence:create({
      cc.CallFunc:create(callback),
      cc.DelayTime:create(tonumber(interval) or 0)
    }))
    return node:runAction(act)
  end
  return 0
end

-- round22g combat and label helpers
do
  -- Preserve shim object identity as native clone does for userdata.
  local function safe_clone(object)
    local lookup_table = {}
    local function _copy(obj)
      if type(obj) ~= "table" then return obj end
      if rawget(obj, "_nodeId") ~= nil
          or type(rawget(obj, "_className")) == "string"
          or wrapped_index[obj] == true then
        return obj
      end

      local metatable = getmetatable(obj)
      if wrapped_index[metatable] == true then return obj end
      if lookup_table[obj] then return lookup_table[obj] end

      local new_table = {}
      lookup_table[obj] = new_table
      for key, value in pairs(obj) do
        new_table[_copy(key)] = _copy(value)
      end
      return setmetatable(new_table, metatable)
    end
    return _copy(object)
  end

  local function sync_clone()
    if _G.clone ~= safe_clone then _G.clone = safe_clone end
  end
  sync_clone()

  -- Silence and stun queries can precede the first buff on a combat node.
  local original_require = require
  local wrapped = setmetatable({}, { __mode = "k" })
  local function initialize_battle_nodes(module)
    if type(module) ~= "table" or wrapped[module] then return end
    local create_node = module.createNode
    if type(create_node) ~= "function" then return end
    wrapped[module] = true
    function module:createNode(...)
      local node = create_node(self, ...)
      if node and rawget(node, "stateList") == nil then node.stateList = {} end
      return node
    end
  end
  local function patch_formation_guide_module(name, mod)
    if type(mod) ~= "table" or wrapped[mod] then return end
    if name == "Guide.GuideMng" and type(mod.correctMainGuideOrdinal) == "function" then
      wrapped[mod] = true
      local orig = mod.correctMainGuideOrdinal
      function mod:correctMainGuideOrdinal(...)
        local eventId = self:getGuideEventID(self.mainGuideId)
        if eventId == 104 or eventId == 105 or eventId == 1051 or eventId == 1052 or eventId == 106 then
          local heroCount = #(NetworkResData:getHeroList() or {})
          local formationCount = NetworkResData:getInFormationHeroCount(true)
          local newEventId = formationCount >= 2 and 111 or (heroCount > 1 and 107 or 103)
          if newEventId ~= eventId then
            self:setGuideOrdinalByEventId(self.mainGuideId, newEventId)
          end
          return
        end
        return orig(self, ...)
      end
    elseif name == "Home.HomeScene" and type(mod.correctGuideEventId) == "function" then
      wrapped[mod] = true
      local orig = mod.correctGuideEventId
      function mod:correctGuideEventId(...)
        local heroCount = #(NetworkResData:getHeroList() or {})
        local formationHeroCount = NetworkResData:getInFormationHeroCount(true)
        local guideId = GuideMng.mainGuideId
        local eventId = GuideMng:getGuideEventID(guideId)
        local newEventId = eventId
        if eventId == 104 or eventId == 105 or eventId == 1051 or eventId == 1052 or eventId == 106 then
          newEventId = formationHeroCount >= 2 and 111 or (heroCount > 1 and 107 or 103)
        elseif eventId == 107 or eventId == 1071 or eventId == 109 or eventId == 1091 or eventId == 1092 or eventId == 110 or eventId == 111 then
          if formationHeroCount >= 2 then
            newEventId = 111
          elseif eventId ~= 107 and eventId ~= 1071 then
            newEventId = 107
          end
        else
          return orig(self, ...)
        end
        if newEventId ~= eventId then
          GuideMng:setGuideOrdinalByEventId(guideId, newEventId)
        end
      end
    elseif name == "Store.RecruitScene" and type(mod.correctGuideEventId) == "function" then
      wrapped[mod] = true
      local orig = mod.correctGuideEventId
      function mod:correctGuideEventId(...)
        local heroCount = #(NetworkResData:getHeroList() or {})
        local eventId = GuideMng:getGuideEventID(GuideMng.mainGuideId)
        local newEventId = eventId
        if eventId == 104 or eventId == 105 or eventId == 1051 or eventId == 1052 or eventId == 106 then
          if heroCount < 2 then
            newEventId = 1051
          elseif eventId == 104 or eventId == 105 or eventId == 1051 then
            newEventId = 106
          end
        else
          return orig(self, ...)
        end
        if newEventId ~= eventId then
          GuideMng:setGuideOrdinalByEventId(GuideMng.mainGuideId, newEventId)
        end
      end
    end
  end

  local function register_combattle_row_effect(mod_name, effect_name, audio_name, anim_name)
    if package.preload[mod_name] ~= nil then return end
    package.preload[mod_name] = function()
      local skill = {
        res = { effect_name },
        audio = audio_name and { audio_name } or {},
        excute = function(params)
          local nodeParent = BattleData and BattleData.battle and BattleData.battle.layer and BattleData.battle.layer.plant
          if not nodeParent or not bd or not bd.addEffect then
            if params and params.attackCallback then params.attackCallback(1) end
            return
          end
          local col2, col3
          if params and params.to and next(params.to) and bd.rowPosition then
            local _, _, _, _, c2, c3 = bd.rowPosition(params.to)
            col2, col3 = c2, c3
          end
          local firstTarget = params and params.to and params.to[1] and params.to[1].toPos
          local fallbackPosId = firstTarget or ((params and params.from and params.from <= 6) and 8 or 2)
          local atkPos = bd.getBattlePos(col2 or fallbackPosId)
          local zorderPos = col3 and bd.getBattlePos(col3) or atkPos
          local zorder = -(zorderPos and zorderPos.y or 0) + 1
          local sum_val = 0
          local atkEffect = bd.addEffect({
            parent = nodeParent,
            effectName = effect_name,
            animation = anim_name or "animation",
            scale = bd.MinScale,
            position3D = atkPos,
            rotationY = ((params and params.from and params.from > 6) and 180 or nil),
            eventListener = function(p)
              local val = p and p.event and bd.checkActionType_daji and bd.checkActionType_daji(p.event.stringValue)
              if val and params and params.attackCallback then
                sum_val = sum_val + (tonumber(val) or 0)
                params.attackCallback(val)
              end
            end,
            endListener = function()
              if sum_val < 0.9999 and params and params.attackCallback then
                local rem = 1 - sum_val
                sum_val = 1
                params.attackCallback(rem)
              end
            end,
          })
          if atkEffect and atkEffect.setLocalZOrder then
            atkEffect:setLocalZOrder(zorder)
          end
          if audio_name and bd.audio_playEffect then
            bd.audio_playEffect(audio_name)
          end
        end,
      }
      return skill
    end
  end

  local function register_combattle_alias(mod_name, target_mod_name)
    if package.preload[mod_name] ~= nil then return end
    package.preload[mod_name] = function()
      return require(target_mod_name)
    end
  end

  -- APK AttackModel/ComBattle references 12 hero/fashion configs & 2 default fallbacks omitted from ComBattle/Config/.
  register_combattle_row_effect("ComBattle.Config.hero_sidoushen_nuji", "effect_sidoushen_nuji", "effect_s_shenjiuye.mp3", "animation")
  register_combattle_row_effect("ComBattle.Config.hero_nanzhuyuandan_nuji", "effect_yuandanshizhuang_nuji", "hero_nanzhuyuandan_nuji.mp3", "animation")
  register_combattle_row_effect("ComBattle.Config.hero_yuandanshizhuang_nuji", "effect_yuandanshizhuangnv_nuji", "effect_s_shenjiuye.mp3", "animation")
  register_combattle_row_effect("ComBattle.Config.hero_nanzhujxinnianzhuang_nuji", "effect_xinniannanzhu_nuji", "effect_s_shenjiuye.mp3", "animation")
  register_combattle_row_effect("ComBattle.Config.hero_nvzhuxinnianzhuang_nuji", "effect_xinniannvzhu_nuji", "effect_s_shenjiuye.mp3", "baodian")

  register_combattle_alias("ComBattle.Config.hero_sidoushen_pugong", "ComBattle.Config.common_daoguang_04")
  register_combattle_alias("ComBattle.Config.hero_yuandanshizhuang_pugong", "ComBattle.Config.common_yuancheng_nengliang1")
  register_combattle_alias("ComBattle.Config.hero_nanzhujxinnianzhuang_pugong", "ComBattle.Config.common_daoguang_03")
  register_combattle_alias("ComBattle.Config.hero_qingmingbo_pugong", "ComBattle.Config.common_pugong01")
  register_combattle_alias("ComBattle.Config.hero_qingmingboy_nuji", "ComBattle.Config.skill_jinzhan_zhixian_b_nuji")
  register_combattle_alias("ComBattle.Config.hero_niexiaoqian_pugong", "ComBattle.Config.common_yuancheng_nengliang1")
  register_combattle_alias("ComBattle.Config.hero_niexiaoqian_nuji", "ComBattle.Config.skill_yuandi_zhixian_a_nuji")
  register_combattle_alias("ComBattle.Config.config_jinzhan_danti_a", "ComBattle.Config.common_pugong01")
  register_combattle_alias("ComBattle.Config.config_yuandi_qianpai_a", "ComBattle.Config.skill_yuandi_qianpai_a_nuji")

  -- Infinite Story Chapters (Ch 71+ / ChapterModelId >= 81) — preserves Ch 1..70 verbatim (including APK story Ch 1..7)
  do
    local synth_ch_cache = {}
    local synth_node_cache = {}
    local synth_box_cache = {}
    local synth_road_cache = {}
    local synth_bg_cache = {}

    local function tpl_ch_id(chId)
      return 31 + ((chId - 81) % 50)
    end
    local function reward_tpl_ch_id(chId)
      return 71 + ((chId - 81) % 10)
    end
    local function shallow_copy(src)
      local dst = {}
      if type(src) == "table" then
        for k, v in pairs(src) do dst[k] = v end
      end
      return dst
    end

    local function patch_infinite_story_tables()
      if BattleChapterModel and BattleChapterModel.items and not BattleChapterModel.__inf_patched then
        BattleChapterModel.__inf_patched = true
        BattleChapterModel.items_count = 999999
        local items = BattleChapterModel.items
        setmetatable(items, {
          __index = function(t, key)
            local chId = tonumber(key)
            if not chId or chId < 81 or math.floor(chId) ~= chId then return nil end
            if synth_ch_cache[chId] then return synth_ch_cache[chId] end
            local tpl = rawget(t, tpl_ch_id(chId)) or rawget(t, 80)
            if not tpl then return nil end
            local row = shallow_copy(tpl)
            row.ID = chId
            row.name = "Chương " .. tostring(chId - 10)
            row.starCount = 30
            row.boxNum = 3
            row.boxAID = chId * 10 + 1
            row.boxANeedStar = 10
            row.boxBID = chId * 10 + 2
            row.boxBNeedStar = 20
            row.boxCID = chId * 10 + 3
            row.boxCNeedStar = 30
            row.needLV = 80
            row.roadBoxAID = chId * 10 + 1
            row.roadBoxBID = chId * 10 + 2
            row.roadBoxCID = chId * 10 + 3
            synth_ch_cache[chId] = row
            return row
          end
        })
      end

      if BattleNodeModel and BattleNodeModel.items and not BattleNodeModel.__inf_patched then
        BattleNodeModel.__inf_patched = true
        local items = BattleNodeModel.items
        setmetatable(items, {
          __index = function(t, key)
            local nid = tonumber(key)
            if not nid or nid < 8111 or math.floor(nid) ~= nid then return nil end
            local chId = math.floor(nid / 100)
            local ord = nid % 100
            if chId < 81 or ord < 11 or ord > 20 then return nil end
            if synth_node_cache[nid] then return synth_node_cache[nid] end
            local tpl = rawget(t, tpl_ch_id(chId) * 100 + ord) or rawget(t, 8000 + ord)
            if not tpl then return nil end
            local row = shallow_copy(tpl)
            local scale = 1 + math.min(5.0, (chId - 80) * 0.03)
            row.ID = nid
            row.name = tostring(chId - 10) .. "-" .. tostring(ord - 10)
            row.chapterModelID = chId
            row.starCount = 3
            row.dropGold = math.floor((tonumber(tpl.dropGold) or 465) * scale)
            row.dropHeroExp = math.floor((tonumber(tpl.dropHeroExp) or 235) * scale)
            row.guideType = 0
            synth_node_cache[nid] = row
            return row
          end
        })
      end

      if BattleChapterBoxRelation and BattleChapterBoxRelation.items and not BattleChapterBoxRelation.__inf_patched then
        BattleChapterBoxRelation.__inf_patched = true
        local items = BattleChapterBoxRelation.items
        setmetatable(items, {
          __index = function(t, key)
            local bid = tonumber(key)
            if not bid or bid < 811 or math.floor(bid) ~= bid then return nil end
            local chId = math.floor(bid / 10)
            local slot = bid % 10
            if chId < 81 or slot < 1 or slot > 3 then return nil end
            if synth_box_cache[bid] then return synth_box_cache[bid] end
            local tpl = rawget(t, reward_tpl_ch_id(chId) * 10 + slot) or rawget(t, 800 + slot)
            if not tpl then return nil end
            local row = shallow_copy(tpl)
            row.boxID = bid
            synth_box_cache[bid] = row
            return row
          end
        })
      end

      if BattleRoadBoxRelation and BattleRoadBoxRelation.items and not BattleRoadBoxRelation.__inf_patched then
        BattleRoadBoxRelation.__inf_patched = true
        local items = BattleRoadBoxRelation.items
        setmetatable(items, {
          __index = function(t, key)
            local bid = tonumber(key)
            if not bid or bid < 811 or math.floor(bid) ~= bid then return nil end
            local chId = math.floor(bid / 10)
            local slot = bid % 10
            if chId < 81 or slot < 1 or slot > 3 then return nil end
            if synth_road_cache[bid] then return synth_road_cache[bid] end
            local layoutTpl = rawget(t, tpl_ch_id(chId) * 10 + slot) or rawget(t, 800 + slot)
            local rewardTpl = rawget(t, reward_tpl_ch_id(chId) * 10 + slot) or layoutTpl
            if not layoutTpl then return nil end
            local row = shallow_copy(rewardTpl)
            row.roadBoxID = bid
            local needOrd = (tonumber(layoutTpl.needNodeModelID) or (8010 + slot * 3)) % 100
            row.needNodeModelID = chId * 100 + needOrd
            synth_road_cache[bid] = row
            return row
          end
        })
      end

      if BattleNodeBgRelation and BattleNodeBgRelation.items and not BattleNodeBgRelation.__inf_patched then
        BattleNodeBgRelation.__inf_patched = true
        local items = BattleNodeBgRelation.items
        setmetatable(items, {
          __index = function(t, key)
            local nid = tonumber(key)
            if not nid or nid < 8111 or math.floor(nid) ~= nid then return nil end
            local chId = math.floor(nid / 100)
            local ord = nid % 100
            if chId < 81 or ord < 11 or ord > 20 then return nil end
            if synth_bg_cache[nid] then return synth_bg_cache[nid] end
            local tpl = rawget(t, tpl_ch_id(chId) * 100 + ord) or rawget(t, 8000 + ord)
            synth_bg_cache[nid] = tpl
            return tpl
          end
        })
      end
    end

    local orig_req = _G.require
    if type(orig_req) == "function" then
      _G.require = function(modname, ...)
        local r1, r2 = orig_req(modname, ...)
        if type(modname) == "string" and (
          modname:find("BattleChapterModel", 1, true)
          or modname:find("BattleNodeModel", 1, true)
          or modname:find("BattleChapterBoxRelation", 1, true)
          or modname:find("BattleRoadBoxRelation", 1, true)
          or modname:find("BattleNodeBgRelation", 1, true)
          or modname:find("RequireAllConfig", 1, true)
        ) then
          patch_infinite_story_tables()
        end
        return r1, r2
      end
    end
    patch_infinite_story_tables()
  end

  do
    local synth_nm_ch_cache = {}
    local synth_nm_node_cache = {}
    local synth_nm_box_cache = {}
    local synth_el_node_cache = {}

    local function shallow_copy(src)
      local dst = {}
      if type(src) == "table" then
        for k, v in pairs(src) do dst[k] = v end
      end
      return dst
    end

    local function scale_res_str(resStr, scale)
      if type(resStr) ~= "string" or resStr == "" then return resStr end
      local res = {}
      for part in string.gmatch(resStr, "[^%|]+") do
        local f = {}
        for item in string.gmatch(part, "[^,]+") do
          table.insert(f, item)
        end
        if #f >= 3 then
          local t = string.gsub(f[1] or "", "%s+", "")
          if t ~= "1111" then
            local n = tonumber(f[3]) or 0
            local scaled = math.min(9e15, math.floor(n * scale))
            f[3] = string.format("%.0f", scaled)
            table.insert(res, table.concat(f, ","))
          end
        else
          table.insert(res, part)
        end
      end
      return table.concat(res, "||")
    end

    _G.NightmareVirtualDropRows = function(nodeId)
      local nid = tonumber(nodeId)
      if not nid or nid <= 7520 or math.floor(nid) ~= nid then return {} end
      local chId = math.floor(nid / 100)
      local ord = nid % 100
      if chId < 76 or chId > 100010 or ord < 11 or ord > 20 then return {} end
      local rewardTpl = 66 + ((chId - 76) % 10)
      local rewardNodeId = rewardTpl * 100 + ord
      local k = chId - 75
      local scale = 1 + math.min(50, k * 0.02)
      local res = {}
      if NightmareNodeDropModel and NightmareNodeDropModel.items then
        for _, v in pairs(NightmareNodeDropModel.items) do
          if v.nodeModelID == rewardNodeId then
            local row = shallow_copy(v)
            row.nodeModelID = nid
            local num = tonumber(v.num) or 0
            row.num = math.max(1, math.floor(num * scale))
            table.insert(res, row)
          end
        end
      end
      return res
    end

    _G.EliteVirtualDropRows = function(nodeId)
      local nid = tonumber(nodeId)
      if not nid or nid <= 46 or math.floor(nid) ~= nid then return {} end
      if nid > 100046 then return {} end
      local k = nid - 46
      local scale = 1 + math.min(50, k * 0.03)
      local res = {}
      if ElitebattleNodeDropRelation and ElitebattleNodeDropRelation.items then
        for _, v in pairs(ElitebattleNodeDropRelation.items) do
          if v.nodeModelID == 46 and tonumber(v.typeID) ~= 1111 then
            local row = shallow_copy(v)
            row.nodeModelID = nid
            local num = tonumber(v.num) or 0
            row.num = math.max(1, math.floor(num * scale))
            table.insert(res, row)
          end
        end
      end
      return res
    end

    local function patch_infinite_nightmare_elite_tables()
      if NightmareChapterModel and NightmareChapterModel.items and not NightmareChapterModel.__inf_patched then
        NightmareChapterModel.__inf_patched = true
        NightmareChapterModel.items_count = 100000
        local items = NightmareChapterModel.items
        setmetatable(items, {
          __index = function(t, key)
            local chId = tonumber(key)
            if not chId or chId < 76 or chId > 100010 or math.floor(chId) ~= chId then return nil end
            if synth_nm_ch_cache[chId] then return synth_nm_ch_cache[chId] end
            local layoutTpl = 11 + ((chId - 76) % 65)
            local tpl = rawget(t, layoutTpl) or rawget(t, 75)
            if not tpl then return nil end
            local row = shallow_copy(tpl)
            row.ID = chId
            row.name = "Chương " .. tostring(chId - 10)
            row.needLV = 80
            row.starCount = 60
            row.boxNum = 3
            row.boxAID = chId * 10 + 1
            row.boxANeedStar = 20
            row.boxBID = chId * 10 + 2
            row.boxBNeedStar = 40
            row.boxCID = chId * 10 + 3
            row.boxCNeedStar = 60
            synth_nm_ch_cache[chId] = row
            return row
          end
        })
      end

      if NightmareNodeModel and NightmareNodeModel.items and not NightmareNodeModel.__inf_patched then
        NightmareNodeModel.__inf_patched = true
        local items = NightmareNodeModel.items
        setmetatable(items, {
          __index = function(t, key)
            local nid = tonumber(key)
            if not nid or nid < 7611 or math.floor(nid) ~= nid then return nil end
            local chId = math.floor(nid / 100)
            local ord = nid % 100
            if chId < 76 or chId > 100010 or ord < 11 or ord > 20 then return nil end
            if synth_nm_node_cache[nid] then return synth_nm_node_cache[nid] end
            local layoutTpl = 11 + ((chId - 76) % 65)
            local rewardTpl = 66 + ((chId - 76) % 10)
            local tpl = rawget(t, layoutTpl * 100 + ord) or rawget(t, 7500 + ord)
            if not tpl then return nil end
            local rewardNode = rawget(t, rewardTpl * 100 + ord) or tpl
            local k = chId - 75
            local scale = 1 + math.min(50, k * 0.02)
            local row = shallow_copy(tpl)
            row.ID = nid
            row.chapterModelID = chId
            row.name = tostring(chId - 10) .. "-" .. tostring(ord - 10)
            row.dropGold = math.floor((tonumber(rewardNode.dropGold) or 0) * scale)
            row.dropHeroExp = math.floor((tonumber(rewardNode.dropHeroExp) or 0) * scale)
            synth_nm_node_cache[nid] = row
            return row
          end
        })
      end

      if NightmareChapterBoxRelation and NightmareChapterBoxRelation.items and not NightmareChapterBoxRelation.__inf_patched then
        NightmareChapterBoxRelation.__inf_patched = true
        local items = NightmareChapterBoxRelation.items
        setmetatable(items, {
          __index = function(t, key)
            local bid = tonumber(key)
            if not bid or bid < 761 or math.floor(bid) ~= bid then return nil end
            local chId = math.floor(bid / 10)
            local slot = bid % 10
            if chId < 76 or chId > 100010 or slot < 1 or slot > 3 then return nil end
            if synth_nm_box_cache[bid] then return synth_nm_box_cache[bid] end
            local rewardTpl = 66 + ((chId - 76) % 10)
            local tpl = rawget(t, rewardTpl * 10 + slot) or rawget(t, 750 + slot)
            if not tpl then return nil end
            local k = chId - 75
            local scale = 1 + math.min(50, k * 0.02)
            local row = shallow_copy(tpl)
            row.boxID = bid
            if row.outputResource then
              row.outputResource = scale_res_str(row.outputResource, scale)
            end
            synth_nm_box_cache[bid] = row
            return row
          end
        })
      end

      if ElitebattleNodeModel and ElitebattleNodeModel.items and not ElitebattleNodeModel.__inf_patched then
        ElitebattleNodeModel.__inf_patched = true
        ElitebattleNodeModel.items_count = 100036
        local items = ElitebattleNodeModel.items
        setmetatable(items, {
          __index = function(t, key)
            local nid = tonumber(key)
            if not nid or nid < 47 or nid > 100046 or math.floor(nid) ~= nid then return nil end
            if synth_el_node_cache[nid] then return synth_el_node_cache[nid] end
            local row46 = rawget(t, 46)
            if not row46 then return nil end
            local picTplId = 11 + ((nid - 47) % 36)
            local picRow = rawget(t, picTplId) or row46
            local k = nid - 46
            local scale = 1 + math.min(50, k * 0.03)
            local row = shallow_copy(row46)
            row.ID = nid
            row.pic = picRow.pic
            row.name = "Chương " .. tostring(nid - 10)
            row.needLV = 11
            row.dropGold = math.floor((tonumber(row46.dropGold) or 0) * scale)
            row.dropHeroExp = math.floor((tonumber(row46.dropHeroExp) or 0) * scale)
            if row.firstReward then
              local scaled = scale_res_str(row.firstReward, scale)
              local raw_entry = string.match(row46.firstReward or "", "1111,[0-9]+,[0-9]+")
              -- KC giữ nguyên 500 mỗi chương, không nhân
              if raw_entry then
                row.firstReward = raw_entry .. "||" .. scaled
              else
                row.firstReward = scaled
              end
            end
            row.needBattleNodeModelID = (nid + 19) * 100 + 20
            row.proposeFAP = string.format("%.0f", 120000 * (1.03 ^ math.min(k, 400))) .. "K"
            synth_el_node_cache[nid] = row
            return row
          end
        })
      end
    end

    local orig_req = _G.require
    if type(orig_req) == "function" then
      _G.require = function(modname, ...)
        local r1, r2 = orig_req(modname, ...)
        if type(modname) == "string" and (
          modname:find("NightmareChapterModel", 1, true)
          or modname:find("NightmareNodeModel", 1, true)
          or modname:find("NightmareChapterBoxRelation", 1, true)
          or modname:find("NightmareNodeDropModel", 1, true)
          or modname:find("ElitebattleNodeModel", 1, true)
          or modname:find("ElitebattleNodeDropRelation", 1, true)
          or modname:find("RequireAllConfig", 1, true)
        ) then
          patch_infinite_nightmare_elite_tables()
        end
        return r1, r2
      end
    end
    patch_infinite_nightmare_elite_tables()
    _G.__INU_PATCH_NM_EL = patch_infinite_nightmare_elite_tables
  end

  local __vn_exact = {
    ["我的"] = "Của Tôi",
    ["已经登录"] = "Đã đăng nhập",
    ["已到最高"] = "Đã đạt tối đa",
    ["生命"] = "HP",
    ["攻擊"] = "Công",
    ["攻击"] = "Công",
    ["防禦"] = "Thủ",
    ["防御"] = "Thủ",
    ["公会副本"] = "Phó Bản Bang",
    ["发奖中..."] = "Đang phát thưởng...",
    ["刷新冷却中..."] = "Đang hồi làm mới...",
    ["奖励发放中..."] = "Đang phát thưởng...",
    ["请点击输入..."] = "Nhấn để nhập...",
    ["{00ecff}匹配中.."] = "{00ecff}Đang ghép..",
    ["{00ecff}匹配中..."] = "{00ecff}Đang ghép...",
    ["{00ecff}匹配中...."] = "{00ecff}Đang ghép....",
    ["点击任意位置关闭..."] = "Nhấn bất kỳ để đóng...",
    ["怒气满时，点击头像，即可施放人物技能！"] = "Khi đầy Nộ, nhấn vào ảnh đại diện để tung kỹ năng tướng!",
    ["普攻时，增加10%伤害加成；回复时，增加10%治疗量"] = "Khi đánh thường tăng 10% sát thương; khi hồi phục tăng 10% lượng hồi máu",
    ["限时Boss1"] = "Boss Hạn Giờ 1",
    ["限时Boss2"] = "Boss Hạn Giờ 2",
    ["限时Boss3"] = "Boss Hạn Giờ 3",
    ["限时Boss4"] = "Boss Hạn Giờ 4",
    ["限时Boss5"] = "Boss Hạn Giờ 5",
    ["限时Boss6"] = "Boss Hạn Giờ 6",
    ["姬玄变身"] = "Yêu Vương Biến Thân",
    ["姬玄变身后"] = "Yêu Vương Biến Thân",
    ["万妖之王*A"] = "Vạn Yêu Chi Vương A",
    ["万妖之王*B"] = "Vạn Yêu Chi Vương B",
    ["万妖之王*C"] = "Vạn Yêu Chi Vương C",
    ["妖·龙骨精"] = "Yêu · Long Cốt Tinh",
    ["妖·桔梗"] = "Yêu · Kikyo",
    ["妖·杀生丸"] = "Yêu · Sesshomaru",
    ["4主角男橙13"] = "Nhân Vật Nam Cam 13",
    ["5主角男橙15"] = "Nhân Vật Nam Cam 15",
    ["1主角女初始"] = "Nhân Vật Nữ Khởi Đầu",
    ["4主角女橙13"] = "Nhân Vật Nữ Cam 13",
    ["5主角女橙15"] = "Nhân Vật Nữ Cam 15",
    ["3主角男紫10"] = "Nhân Vật Nam Tím 10",
    ["3主角女紫10"] = "Nhân Vật Nữ Tím 10",
    ["2主角男突破+1"] = "Nhân Vật Nam Đột Phá +1",
    ["2主角女突破+1"] = "Nhân Vật Nữ Đột Phá +1",
    ["掉蓝宝物经验"] = "Rơi EXP Bảo Vật Lam",
    ["掉紫宝物经验"] = "Rơi EXP Bảo Vật Tím",
    ["掉蓝宝物经验碎片"] = "Rơi Mảnh EXP Bảo Vật Lam",
    ["掉紫宝物经验碎片"] = "Rơi Mảnh EXP Bảo Vật Tím",
    ["掉紫宝物碎片"] = "Rơi Mảnh Bảo Vật Tím",
    ["突破石宝藏"] = "Kho Báu Đá Đột Phá",
    ["金币宝藏"] = "Kho Báu Vàng",
    ["魂晶宝藏"] = "Kho Báu Hồn Tinh",
    ["勾玉宝藏"] = "Kho Báu Câu Ngọc",
    ["中级炼体石宝藏"] = "Kho Báu Đá Luyện Thể Trung",
    ["刷新令宝藏"] = "Kho Báu Lệnh Làm Mới",
    ["1.人物重生返还培养人物的全部资源，请放心培养你的人物。"] = "1. Tái sinh tướng hoàn trả toàn bộ tài nguyên bồi dưỡng, hãy yên tâm nâng cấp.",
    ["正在检查更新 %d%%"] = "Đang kiểm tra cập nhật %d%%",
    ["逻辑错误，存在未解析的数据！%d"] = "Lỗi logic dữ liệu chưa phân giải! %d",
    ["获取形象/头像/角色名失败！heroId:%d"] = "Không tải được hình tượng/ảnh đại diện tướng! heroId:%d",
    ["{fbfe00}%s{ffffff}后免费"] = "Miễn phí sau {fbfe00}%s{ffffff}",
    ["角色等级达到%d级解锁"] = "Nhân vật đạt Lv.%d mở khóa",
    ["请完成%d星单次挑战"] = "Hãy hoàn thành khiêu chiến đơn %d sao",
    ["耐力上限+%d"] = "Hoạt Lực Tối Đa +%d",
  }

  local __vn_patterns = {
    { "限时Boss(%d+)", "Boss Hạn Giờ %1" },
    { "百战域boss(%d+)", "Boss Bách Chiến %1" },
    { "万妖之王%*([ABC])", "Vạn Yêu Chi Vương %1" },
    { "角色等级达到(%d+)级解锁", "Nhân vật đạt Lv.%1 mở khóa" },
    { "请完成(%d+)星单次挑战", "Hãy hoàn thành khiêu chiến đơn %1 sao" },
    { "耐力上限%+(%d+)", "Hoạt Lực Tối Đa +%1" },
    { "战力：", "Lực chiến: " },
    { "耐力：", "Hoạt lực: " },
    { "寻宝消耗：", "Tiêu hao tầm bảo: " },
    { "【一星】", "[1 Sao] " },
    { "【二星】", "[2 Sao] " },
    { "【三星】", "[3 Sao] " },
    { "【四星】", "[4 Sao] " },
    { "【五星】", "[5 Sao] " },
    { "普攻", "Đánh thường" },
    { "攻击", "Công" },
    { "攻擊", "Công" },
    { "防御", "Thủ" },
    { "防禦", "Thủ" },
    { "血量", "HP" },
    { "生命", "HP" },
    { "伤害", "Sát thương" },
    { "傷害", "Sát thương" },
    { "治疗", "Hồi máu" },
    { "治療", "Hồi máu" },
    { "暴击", "Bạo kích" },
    { "暴擊", "Bạo kích" },
    { "闪避", "Né tránh" },
    { "閃避", "Né tránh" },
    { "命中", "Chính xác" },
    { "抗暴", "Kháng bạo" },
    { "格挡", "Đỡ đòn" },
    { "破击", "Phá kích" },
    { "速度", "Tốc độ" },
    { "先手", "Tiên công" },
    { "靈珠", "Linh Châu" },
    { "灵珠", "Linh Châu" },
    { "結界", "Kết Giới" },
    { "结界", "Kết Giới" },
    { "寵物", "Linh Thú" },
    { "宠物", "Linh Thú" },
    { "神兵", "Thần Binh" },
    { "寶物", "Bảo Vật" },
    { "宝物", "Bảo Vật" },
    { "碎片", "Mảnh" },
    { "经验", "EXP" },
    { "經驗", "EXP" },
    { "金幣", "Vàng" },
    { "金币", "Vàng" },
    { "鑽石", "Kim Cương" },
    { "钻石", "Kim Cương" },
    { "主角", "Nhân Vật Chính" },
    { "村民", "Dân Làng" },
    { "麻痹", "Tê liệt" },
    { "減傷", "Giảm sát thương" },
    { "增傷", "Tăng sát thương" },
    { "％", "%%" },
    { "，", ", " },
    { "。", "." },
    { "：", ": " },
    { "！", "!" },
    { "？", "?" },
  }

  local function is_cjk_cp(cp)
    return (cp >= 0x3400 and cp <= 0x4DBF)
      or (cp >= 0x4E00 and cp <= 0x9FFF)
      or (cp >= 0xF900 and cp <= 0xFAFF)
  end

  local function strip_residual_cjk(str)
    if not (utf8 and utf8.codes and utf8.char) then return str end
    local out = {}
    local changed = false
    for _, cp in utf8.codes(str) do
      if is_cjk_cp(cp) then
        changed = true
      else
        out[#out + 1] = utf8.char(cp)
      end
    end
    if not changed then return str end
    local joined = table.concat(out)
    joined = joined:gsub("^%s+", ""):gsub("%s+$", ""):gsub("  +", " ")
    if joined == "" then return "Khuyển Dạ Xoa" end
    return joined
  end

  local __vn_cache = setmetatable({}, { __mode = "kv" })
  local function sanitize_vn_text(raw)
    if type(raw) ~= "string" or raw == "" then return raw end
    local cached = __vn_cache[raw]
    if cached ~= nil then return cached end
    if not string.find(raw, "[\227-\239]") then
      return raw
    end
    local exact = __vn_exact[raw]
    if exact ~= nil then
      __vn_cache[raw] = exact
      return exact
    end
    if type(_G.Language) == "table" and type(_G.Language[raw]) == "string" then
      local tr = _G.Language[raw]
      __vn_cache[raw] = tr
      return tr
    end
    local s = raw
    for _, rule in ipairs(__vn_patterns) do
      s = s:gsub(rule[1], rule[2])
    end
    if string.find(s, "[\227-\239]") then
      s = strip_residual_cjk(s)
    end
    __vn_cache[raw] = s
    return s
  end
  _G.__host_sanitize_vn_text = sanitize_vn_text

  local __tr_wrapped = setmetatable({}, { __mode = "k" })
  local function install_tr_wrapper()
    local cur_tr = rawget(_G, "TR")
    if cur_tr and __tr_wrapped[cur_tr] then return end
    local base_tr = cur_tr
    local function wrapped_tr(srcStr, ...)
      local out = srcStr
      if type(_G.Language) == "table" and srcStr ~= nil and _G.Language[srcStr] ~= nil then
        out = _G.Language[srcStr]
      elseif type(base_tr) == "function" then
        local ok, res = pcall(base_tr, srcStr)
        if ok and res ~= nil then out = res end
      end
      if type(out) == "string" then
        out = sanitize_vn_text(out)
        if select("#", ...) > 0 then
          local okFmt, formatted = pcall(string.format, out, ...)
          if okFmt and type(formatted) == "string" then
            out = sanitize_vn_text(formatted)
          end
        end
      end
      return out
    end
    __tr_wrapped[wrapped_tr] = true
    _G.TR = wrapped_tr
  end
  install_tr_wrapper()

  local __sanitized_configs = setmetatable({}, { __mode = "k" })
  local __config_text_fields = {
    "name", "intro", "des", "petDes", "warfareDes", "desShe", "desAttack",
    "heroName", "giftBoxName", "giftBoxResourceName", "specialText", "outputText", "inputText",
  }
  local function sanitize_config_table(tbl)
    if type(tbl) ~= "table" or __sanitized_configs[tbl] then return end
    __sanitized_configs[tbl] = true
    for _, row in pairs(tbl) do
      if type(row) == "table" then
        for _, field in ipairs(__config_text_fields) do
          local v = row[field]
          if type(v) == "string" and string.find(v, "[\227-\239]") then
            row[field] = sanitize_vn_text(v)
          end
        end
      end
    end
  end

  local __flash_slots = {}
  local function wrap_ui_flashview(ui_mod)
    if type(ui_mod) ~= "table" or rawget(ui_mod, "__r51_flash_wrapped") then return end
    if type(ui_mod.showFlashView) ~= "function" then return end
    rawset(ui_mod, "__r51_flash_wrapped", true)
    local orig_flash = ui_mod.showFlashView
    ui_mod.showFlashView = function(params, ...)
      if type(params) == "table" then
        if type(params.text) == "string" then
          params.text = sanitize_vn_text(params.text)
        end
        local now = os.clock and os.clock() or 0
        if type(params.beginPos) == "table" then
          local bx = tonumber(params.beginPos.x) or 0
          local by = tonumber(params.beginPos.y) or 0
          local active = 0
          for i = #__flash_slots, 1, -1 do
            local slot = __flash_slots[i]
            if now - slot.t > 1.4 then
              table.remove(__flash_slots, i)
            elseif math.abs(slot.x - bx) < 40 and math.abs(slot.y - by) < 30 then
              active = active + 1
            end
          end
          __flash_slots[#__flash_slots + 1] = { t = now, x = bx, y = by }
          if active > 0 then
            params.beginPos = { x = bx, y = by - (active % 4) * 34 }
          end
        end
      end
      return orig_flash(params, ...)
    end
  end

  require = function(name, ...)
    local module, loader_data
    if type(name) == "string" and name:match("^ComBattle%.Config%.") then
      local ok, mod_or_err, ld = pcall(original_require, name, ...)
      if ok then
        module, loader_data = mod_or_err, ld
      else
        print("[ComBattle Fallback] Missing module '" .. name .. "', using attack_empty")
        module = original_require("ComBattle.Config.attack_empty")
        package.loaded[name] = module
      end
    else
      module, loader_data = original_require(name, ...)
    end
    -- extern.lua can redefine clone after the host shim is installed.
    sync_clone()
    install_tr_wrapper()
    if type(name) == "string" and name:match("^Config%.") then
      if type(_G.__INU_PATCH_NM_EL) == "function" then _G.__INU_PATCH_NM_EL() end
      local gname = name:sub(8)
      local gtbl = rawget(_G, gname)
      if type(gtbl) == "table" and type(gtbl.items) == "table" then
        sanitize_config_table(gtbl.items)
      end
      if type(module) == "table" and type(module.items) == "table" then
        sanitize_config_table(module.items)
      end
    elseif name == "Common.Ui" then
      wrap_ui_flashview(type(module) == "table" and module or _G.ui)
    elseif name == "Language" and type(_G.Language) == "table" then
      install_tr_wrapper()
    end
    if type(bd) == "table" and type(bd.getSmallByHeroId) == "function" and not rawget(bd, "__r48_small_patched") then
      rawset(bd, "__r48_small_patched", true)
      local orig_get_small = bd.getSmallByHeroId
      bd.getSmallByHeroId = function(heroId, tupo)
        local hm = HeroModel and HeroModel.items and heroId and HeroModel.items[heroId]
        if hm and hm.specialType ~= 255 and type(hm.smallPic) == "string" and cc and cc.FileUtils and cc.FileUtils:getInstance() then
          if not cc.FileUtils:getInstance():isFileExist(hm.smallPic .. ".png") then
            if tupo and HeroStepImageRelation and HeroStepImageRelation.items and HeroStepImageRelation.items[heroId] then
              local rel = HeroStepImageRelation.items[heroId]
              if rel.step <= tupo and Utility and Utility.isFileExist and Utility.isFileExist(rel.smallPic .. ".png") then
                return rel.smallPic
              end
            end
            return "xy_s_1043"
          end
        end
        return orig_get_small(heroId, tupo)
      end
    end
    if name == "ComBattle.BattleData" then
      initialize_battle_nodes(type(module) == "table" and module or _G.BattleData)
    elseif name == "Guide.GuideMng" or name == "Home.HomeScene" or name == "Store.RecruitScene" then
      patch_formation_guide_module(name, type(module) == "table" and module or (name == "Guide.GuideMng" and _G.GuideMng))
    end
    return module, loader_data
  end
  local loaded = package.loaded["ComBattle.BattleData"]
  initialize_battle_nodes(type(loaded) == "table" and loaded or _G.BattleData)
  for _, modName in ipairs({ "Guide.GuideMng", "Home.HomeScene", "Store.RecruitScene" }) do
    local pre = package.loaded[modName]
    patch_formation_guide_module(modName, type(pre) == "table" and pre or (modName == "Guide.GuideMng" and _G.GuideMng))
  end

  function NodeMethods:setRotationSkewX(angle)
    self._rotSkewX = tonumber(angle) or 0
    local flip = math.abs((self._rotSkewX % 360) - 180) < 1
    self._sx = math.abs(self._sx or 1) * (flip and -1 or 1)
    return mark_node_dirty(self)
  end
  function NodeMethods:getRotationSkewX()
    local v = rawget(self, "_rotSkewX")
    if v ~= nil then return v end
    return rawget(self, "_flipX") == true and 180 or 0
  end
  function NodeMethods:setRotationSkewY(angle)
    self._rotSkewY = tonumber(angle) or 0
    local flip = math.abs((self._rotSkewY % 360) - 180) < 1
    self._sx = math.abs(self._sx or 1) * (flip and -1 or 1)
    return mark_node_dirty(self)
  end
  function NodeMethods:getRotationSkewY()
    local v = rawget(self, "_rotSkewY")
    if v ~= nil then return v end
    return rawget(self, "_flipY") == true and 180 or 0
  end
  function NodeMethods:setInverted(b) self._inverted = (b == true); return mark_node_dirty(self) end
  function NodeMethods:isInverted() return self._inverted == true end
  function NodeMethods:setTextColor(c) self._c = c; return mark_node_dirty(self) end

  cc.rect = cc.rect or function(x, y, w, h) return { x = tonumber(x) or 0, y = tonumber(y) or 0, width = tonumber(w) or 0, height = tonumber(h) or 0 } end
  cc.rectGetMinX = cc.rectGetMinX or function(r) return r and r.x or 0 end
  cc.rectGetMidX = cc.rectGetMidX or function(r) return r and (r.x + (r.width or 0) / 2) or 0 end
  cc.rectGetMaxX = cc.rectGetMaxX or function(r) return r and (r.x + (r.width or 0)) or 0 end
  cc.rectGetMinY = cc.rectGetMinY or function(r) return r and r.y or 0 end
  cc.rectGetMidY = cc.rectGetMidY or function(r) return r and (r.y + (r.height or 0) / 2) or 0 end
  cc.rectGetMaxY = cc.rectGetMaxY or function(r) return r and (r.y + (r.height or 0)) or 0 end
  cc.rectContainsPoint = cc.rectContainsPoint or function(r, pt)
    if not r or not pt then return false end
    local x, y = tonumber(pt.x) or 0, tonumber(pt.y) or 0
    local minX, maxX = r.x or 0, (r.x or 0) + (r.width or 0)
    local minY, maxY = r.y or 0, (r.y or 0) + (r.height or 0)
    if minX > maxX then minX, maxX = maxX, minX end
    if minY > maxY then minY, maxY = maxY, minY end
    return x >= minX and x <= maxX and y >= minY and y <= maxY
  end
  cc.rectIntersectsRect = cc.rectIntersectsRect or function(rect1, rect2)
    if not rect1 or not rect2 then return false end
    local r1x, r1y = tonumber(rect1.x) or 0, tonumber(rect1.y) or 0
    local r1w, r1h = tonumber(rect1.width) or 0, tonumber(rect1.height) or 0
    local r2x, r2y = tonumber(rect2.x) or 0, tonumber(rect2.y) or 0
    local r2w, r2h = tonumber(rect2.width) or 0, tonumber(rect2.height) or 0
    return not (r1x > r2x + r2w or r1x + r1w < r2x or r1y > r2y + r2h or r1y + r1h < r2y)
  end
  cc.c3b = cc.c3b or function(r, g, b) return { r = r, g = g, b = b } end
  cc.c4b = cc.c4b or function(r, g, b, a) return { r = r, g = g, b = b, a = a } end

  function NodeMethods:getBindingNode(name, zorder)
    local bindings = rawget(self, "_bindingNodes")
    local binding = bindings and bindings[name]
    if binding then return binding end
    if type(name) ~= "string" or name == "" or
        (rawget(self, "_skelPath") == nil and rawget(self, "_className") ~= "sp.SkeletonAnimation") then
      return rawget(self, "_bindingNode")
    end
    if not bindings then
      bindings = {}
      rawset(self, "_bindingNodes", bindings)
    end
    binding = cc.Node:create()
    local bonePosition = sp.SkeletonAnimation.getBonePosition(self, name)
    binding:setPosition(bonePosition)
    bindings[name] = binding
    self:addChild(binding, tonumber(zorder) or 0)
    return binding
  end
  function NodeMethods:loadEvent(path)
    self._eventPath = type(path) == "string" and path ~= "" and path or nil
    if self._eventPath then self._eventCleared = false end
    return self._eventPath ~= nil
  end
  function NodeMethods:clearEvent()
    self._eventPath = nil
    self._eventCleared = true
  end
  function NodeMethods:eventLoaded() return rawget(self, "_eventPath") ~= nil end

  cc.Camera = cc.Camera or {}
  local camera
  function cc.Camera.getDefaultCamera()
    if not camera then
      camera = cc.Node:create()
      camera:setPosition3D(0, 0, 0)
      function camera:project(pos)
        return point(pos and pos.x, pos and pos.y)
      end
      function camera:projectGL(pos)
        return self:project(pos)
      end
      _G.__host_default_camera = camera
    end
    return camera
  end

  gl = gl or {}
  if type(rawget(gl, "getError")) ~= "function" then
    rawset(gl, "getError", function() return 0 end)
  end
  local gl_consts = {
    ZERO = 0,
    ONE = 1,
    SRC_COLOR = 0x0300,
    ONE_MINUS_SRC_COLOR = 0x0301,
    SRC_ALPHA = 0x0302,
    ONE_MINUS_SRC_ALPHA = 0x0303,
    DST_ALPHA = 0x0304,
    ONE_MINUS_DST_ALPHA = 0x0305,
    DST_COLOR = 0x0306,
    ONE_MINUS_DST_COLOR = 0x0307,
  }
  for k, v in pairs(gl_consts) do
    if type(rawget(gl, k)) ~= "number" then rawset(gl, k, v) end
  end
  if type(rawget(cc, "blendFunc")) ~= "function" then
    rawset(cc, "blendFunc", function(src, dst)
      return { src = tonumber(src) or 1, dst = tonumber(dst) or 0x0303 }
    end)
  end

  cc.GLProgram = cc.GLProgram or {}
  local function detect_shader_kind(a, b, nameHint)
    local combined = string.lower(tostring(a or "") .. "\n" .. tostring(b or "") .. "\n" .. tostring(nameHint or ""))
    if string.find(combined, "mqkk_black", 1, true)
        or string.find(combined, "vec4(0, 0, 0,", 1, true)
        or string.find(combined, "vec4(0.0, 0.0, 0.0,", 1, true)
        or string.find(combined, "vec4(0,0,0,", 1, true) then
      return "black"
    end
    if string.find(combined, "grey", 1, true)
        or string.find(combined, "gray", 1, true)
        or (string.find(combined, "0.299", 1, true) and string.find(combined, "0.587", 1, true)) then
      return "gray"
    end
    return "default"
  end

  local program_methods = {
    initWithByteArrays = function(self, v, f)
      self.vertex = v
      self.fragment = f
      self._kind = detect_shader_kind(v, f, self._name)
      return true
    end,
    initWithFilenames = function(self, vFile, fFile)
      self.vertexFile = vFile
      self.fragmentFile = fFile
      self._kind = detect_shader_kind(vFile, fFile, self._name)
      return true
    end,
    bindAttribLocation = function(self) return self end,
    addAttribute = function(self) return self end,
    link = function() return true end,
    use = function() end,
    updateUniforms = function() end,
    getUniformLocation = function() return -1 end,
    getUniformLocationForName = function() return -1 end,
    setUniformLocationWith1i = function() end,
    setUniformLocationWith1f = function() end,
    setUniformLocationWith2f = function() end,
    setUniformLocationWith3f = function() end,
    setUniformLocationWith4f = function() end,
    retain = function(self) return self end,
    release = function(self) return self end,
    autorelease = function(self) return self end,
  }
  local program_mt = { __index = program_methods }
  local function make_gl_program(fields)
    local p = fields or {}
    p._kind = p._kind or detect_shader_kind(p.vertex or p.vertexFile, p.fragment or p.fragmentFile, p._name)
    return setmetatable(p, program_mt)
  end
  local DEFAULT_GL_PROGRAM = make_gl_program({ _name = "ShaderPositionTextureColor_noMVP", _kind = "default" })

  function cc.GLProgram.create(vertex, fragment, colon_fragment)
    if vertex == cc.GLProgram then vertex, fragment = fragment, colon_fragment end
    return make_gl_program({ vertexFile = vertex, fragmentFile = fragment })
  end
  function cc.GLProgram.createWithByteArrays(vertex, fragment, colon_fragment)
    if vertex == cc.GLProgram then vertex, fragment = fragment, colon_fragment end
    return make_gl_program({ vertex = vertex, fragment = fragment })
  end
  function cc.GLProgram.createWithFilenames(vFile, fFile, colon_fFile)
    if vFile == cc.GLProgram then vFile, fFile = fFile, colon_fFile end
    return make_gl_program({ vertexFile = vFile, fragmentFile = fFile })
  end

  cc.GLProgramCache = cc.GLProgramCache or {}
  local programs = {
    ShaderPositionTextureColor_noMVP = DEFAULT_GL_PROGRAM,
    ShaderPositionTextureColor = DEFAULT_GL_PROGRAM,
    ShaderPositionColor = DEFAULT_GL_PROGRAM,
    ShaderPosition_uColor = DEFAULT_GL_PROGRAM,
    ShaderPositionTexture = DEFAULT_GL_PROGRAM,
    ShaderPositionTexture_uColor = DEFAULT_GL_PROGRAM,
  }
  local program_cache = {
    getGLProgram = function(_, key) return programs[key] end,
    getProgram = function(_, key) return programs[key] end,
    addGLProgram = function(_, program, key)
      if type(program) == "table" and key ~= nil then
        program._name = tostring(key)
        if program._kind == nil or program._kind == "default" then
          program._kind = detect_shader_kind(program.vertex or program.vertexFile, program.fragment or program.fragmentFile, key)
        end
      end
      programs[key] = program
    end,
  }
  function cc.GLProgramCache.getInstance() return program_cache end
  function NodeMethods:getGLProgram() return rawget(self, "_glProgram") or DEFAULT_GL_PROGRAM end
  function NodeMethods:setGLProgram(program)
    if type(program) == "table" then
      self._glProgram = program
      local kind = rawget(program, "_kind")
      self._shaderMode = (kind == "gray" or kind == "black") and kind or nil
    else
      self._glProgram = DEFAULT_GL_PROGRAM
      self._shaderMode = nil
    end
    return mark_node_dirty(self)
  end
  function NodeMethods:setGLProgramState(state)
    if type(state) == "table" and type(state.getGLProgram) == "function" then
      return self:setGLProgram(state:getGLProgram())
    end
    return self
  end

  NodeMethods.setTextAreaSize = NodeMethods.setDimensions
end

local scheduler = { _items = {}, _next = 0 }
local __scheduled_nodes = setmetatable({}, { __mode = "k" })
local __next_action_id = 0
local actions = {}

local function scheduler_add(fn, interval, paused)
  scheduler._next = scheduler._next + 1
  scheduler._items[scheduler._next] = {
    fn = fn,
    interval = math.max(0, tonumber(interval) or 0),
    elapsed = 0,
    paused = (paused == true)
  }
  return scheduler._next
end
local function scheduler_remove(id) scheduler._items[id] = nil end
local function director_scheduler()
  local d = cc.Director:getInstance()
  local function set_time_scale(self, value)
    local number = tonumber(value)
    self._timeScale = number and number >= 0 and number < math.huge and number or 1
    if self == scheduler and __host_set_sched_time_scale then
      __host_set_sched_time_scale(self._timeScale)
    end
    return self
  end
  local function get_time_scale(self) return self._timeScale or 1 end

  scheduler.scheduleScriptFunc = function(_, fn, interval, paused)
    return scheduler_add(fn, interval, paused)
  end
  scheduler.unscheduleScriptEntry = function(_, id) scheduler_remove(id) end
  scheduler.unscheduleAll = function() scheduler._items = {} end
  scheduler.setTimeScale = set_time_scale
  scheduler.getTimeScale = get_time_scale

  local manager = { setTimeScale = set_time_scale, getTimeScale = get_time_scale }
  function manager:addAction(act, target, paused)
    local ran = target:runAction(act)
    local id = type(ran) == "table" and rawget(ran, "_actionId")
    if id and actions[id] then actions[id].paused = paused == true end
  end
  function manager:removeAction(act)
    for id, entry in pairs(actions) do
      if entry.action == act then actions[id] = nil end
    end
  end
  function manager:removeAllActionsFromTarget(target) target:stopAllActions() end
  function manager:removeAllActions()
    for id in pairs(actions) do actions[id] = nil end
  end
  function manager:pauseTarget(target)
    for _, entry in pairs(actions) do
      if entry.node == target then entry.paused = true end
    end
  end
  function manager:resumeTarget(target)
    for _, entry in pairs(actions) do
      if entry.node == target then entry.paused = false end
    end
  end
  function d:getScheduler() return scheduler end
  function d:getActionManager() return manager end
end
director_scheduler()

function NodeMethods:scheduleUpdate()
  self._updateFn = function(dt) if self.update then self:update(dt) end end
  __scheduled_nodes[self] = true
end
function NodeMethods:scheduleUpdateWithPriorityLua(fn)
  self._updateFn = fn
  __scheduled_nodes[self] = true
end
function NodeMethods:unscheduleUpdate()
  self._updateFn = nil
  __scheduled_nodes[self] = nil
end

function NodeMethods:runAction(act)
  if type(act) ~= "table" then return nil end
  __next_action_id = __next_action_id + 1
  local id = __next_action_id
  actions[id] = { node = self, action = act, state = {} }
  rawset(act, "_actionId", id)
  rawset(act, "_target", self)
  return act
end
function NodeMethods:stopAction(actionOrId)
  if type(actionOrId) == "number" then
    local entry = actions[actionOrId]
    if entry and entry.node == self then actions[actionOrId] = nil end
  elseif type(actionOrId) == "table" then
    for id, entry in pairs(actions) do
      if entry.node == self and entry.action == actionOrId then actions[id] = nil end
    end
  end
end
function NodeMethods:stopAllActions()
  for id, entry in pairs(actions) do
    if entry.node == self then
      if type(entry.action) == "table" then
        rawset(entry.action, "_target", nil)
        rawset(entry.action, "_actionId", nil)
      end
      actions[id] = nil
    end
  end
end
__cleanup_actions_sched_hook = function(node)
  NodeMethods.stopAllActions(node)
  NodeMethods.unscheduleUpdate(node)
end
function NodeMethods:stopActionByTag(tag)
  if tag == nil then return end
  for id, entry in pairs(actions) do
    if entry.node == self and rawget(entry.action, "_tag") == tag then
      actions[id] = nil
    end
  end
end

local action_methods = {}
function action_methods:setTag(tag)
  self._tag = tag
  return self
end
function action_methods:getTag()
  return rawget(self, "_tag") or -1
end
function action_methods:clone()
  return self
end
function action_methods:isDone()
  local id = rawget(self, "_actionId")
  return id == nil or actions[id] == nil
end
function action_methods:getTarget()
  return rawget(self, "_target")
end
function action_methods:getOriginalTarget()
  return rawget(self, "_target")
end
local action_mt = { __index = action_methods }

local function action(name, args)
  return setmetatable({ _actionName = name, args = args or {} }, action_mt)
end

function action_methods:reverse()
  local name = rawget(self, "_actionName")
  local rawArgs = rawget(self, "args")
  local args = type(rawArgs) == "table" and rawArgs or {}
  if name == "Animate" then
    local anim = args[1]
    if type(anim) == "table" then
      local frames = type(anim.frames) == "table" and anim.frames or {}
      local revFrames = {}
      for i = #frames, 1, -1 do
        revFrames[#revFrames + 1] = frames[i]
      end
      local revAnim = {
        frames = revFrames,
        delay = anim.delay or 0,
        _restoreOriginalFrame = anim._restoreOriginalFrame,
        _loops = anim._loops,
      }
      local mt = getmetatable(anim)
      if mt then setmetatable(revAnim, mt) end
      return action("Animate", { revAnim })
    end
    return self
  elseif name == "Sequence" then
    local revArgs = {}
    for i = #args, 1, -1 do
      local ch = args[i]
      if type(ch) == "table" and type(ch.reverse) == "function" then
        revArgs[#revArgs + 1] = ch:reverse()
      else
        revArgs[#revArgs + 1] = ch
      end
    end
    return action("Sequence", revArgs)
  elseif name == "Spawn" then
    local revArgs = {}
    for i = 1, #args do
      local ch = args[i]
      if type(ch) == "table" and type(ch.reverse) == "function" then
        revArgs[#revArgs + 1] = ch:reverse()
      else
        revArgs[#revArgs + 1] = ch
      end
    end
    return action("Spawn", revArgs)
  elseif name == "FadeIn" then
    return action("FadeOut", { args[1] })
  elseif name == "FadeOut" then
    return action("FadeIn", { args[1] })
  elseif name == "Show" then
    return action("Hide", {})
  elseif name == "Hide" then
    return action("Show", {})
  elseif name == "MoveBy" then
    if type(args[2]) == "table" then
      return action("MoveBy", { args[1], { x = -(tonumber(args[2].x) or 0), y = -(tonumber(args[2].y) or 0) } })
    end
    return action("MoveBy", { args[1], -(tonumber(args[2]) or 0), -(tonumber(args[3]) or 0) })
  elseif name == "RotateBy" then
    return action("RotateBy", { args[1], -(tonumber(args[2]) or 0) })
  elseif name == "ScaleBy" then
    local sx = tonumber(args[2]) or 1
    local invX = sx ~= 0 and (1 / sx) or 1
    if args[3] ~= nil then
      local sy = tonumber(args[3]) or sx
      local invY = sy ~= 0 and (1 / sy) or 1
      return action("ScaleBy", { args[1], invX, invY })
    end
    return action("ScaleBy", { args[1], invX })
  elseif name == "TintBy" then
    if type(args[2]) == "table" then
      return action("TintBy", { args[1], {
        r = -(tonumber(args[2].r) or 0),
        g = -(tonumber(args[2].g) or 0),
        b = -(tonumber(args[2].b) or 0),
      } })
    end
    return action("TintBy", { args[1], -(tonumber(args[2]) or 0), -(tonumber(args[3]) or 0), -(tonumber(args[4]) or 0) })
  elseif name == "Repeat" then
    local inner = args[1]
    if type(inner) == "table" and type(inner.reverse) == "function" then
      inner = inner:reverse()
    end
    return action("Repeat", { inner, args[2] })
  elseif name == "Speed" then
    local inner = args[1]
    if type(inner) == "table" and type(inner.reverse) == "function" then
      inner = inner:reverse()
    end
    return cc.Speed:create(inner, self:getSpeed())
  elseif type(name) == "string" and string.sub(name, 1, 4) == "Ease" then
    local inner = args[1]
    if type(inner) == "table" and type(inner.reverse) == "function" then
      inner = inner:reverse()
    end
    return action(name, { inner, args[2] })
  end
  return self
end
for _, name in ipairs({ "DelayTime", "CallFunc", "Sequence", "Spawn", "Repeat", "RepeatForever",
  "MoveTo", "MoveBy", "FadeIn", "FadeOut", "FadeTo", "ScaleTo", "ScaleBy", "RotateTo", "RotateBy", "RemoveSelf", "Show", "Hide", "Blink", "TintTo", "TintBy", "OrbitCamera", "ProgressTo", "ProgressFromTo",
  "JumpTo", "BezierTo", "Animate", "EaseBackIn", "EaseBackOut", "EaseBounceOut", "EaseExponentialIn", "EaseExponentialOut", "EaseIn", "EaseOut", "EaseInOut", "EaseSineInOut", "EaseSineOut", "EaseSineIn",
  "EaseQuadraticActionIn", "EaseQuadraticActionOut", "EaseQuadraticActionInOut",
  "EaseCubicActionIn", "EaseCubicActionOut", "EaseCubicActionInOut",
  "EaseQuarticActionIn", "EaseQuarticActionOut", "EaseQuarticActionInOut",
  "EaseQuinticActionIn", "EaseQuinticActionOut", "EaseQuinticActionInOut" }) do
  if type(cc[name]) ~= "table" then cc[name] = {} end
  local cls_tbl = cc[name]
  if type(cls_tbl) == "table" then
    cls_tbl.create = function(...)
      local args = { ... }
      if args[1] == cls_tbl then
        table.remove(args, 1)
      end
      if (name == "Sequence" or name == "Spawn") and #args == 1 and type(args[1]) == "table" and args[1][1] ~= nil then
        args = args[1]
      end
      return action(name, args)
    end
  end
end

if cc.Sequence then
  cc.Sequence.createWithTwoActions = function(self, action1, action2)
    local args = { self, action1, action2 }
    if args[1] == cc.Sequence then
      table.remove(args, 1)
    end
    return action("Sequence", { args[1], args[2] })
  end
end

if cc.Spawn then
  cc.Spawn.createWithTwoActions = function(self, action1, action2)
    local args = { self, action1, action2 }
    if args[1] == cc.Spawn then
      table.remove(args, 1)
    end
    return action("Spawn", { args[1], args[2] })
  end
end

-- round22g action constructors
cc.Animation = rawget(cc, "Animation") or {}
do
  local anim_methods = {}
  function anim_methods:addSpriteFrameWithFile(filename)
    if type(filename) == "string" and filename ~= "" then
      self.frames[#self.frames + 1] = filename
    end
    return self
  end
  anim_methods.addSpriteFrameWithFileName = anim_methods.addSpriteFrameWithFile
  function anim_methods:addSpriteFrame(frame)
    if frame ~= nil then
      self.frames[#self.frames + 1] = frame
    end
    return self
  end
  function anim_methods:setDelayPerUnit(delay)
    self.delay = math.max(0, tonumber(delay) or 0)
    return self
  end
  function anim_methods:getDelayPerUnit()
    return self.delay or 0
  end
  function anim_methods:getFrames()
    return self.frames
  end
  function anim_methods:setRestoreOriginalFrame(flag)
    self._restoreOriginalFrame = not not flag
    return self
  end
  function anim_methods:getRestoreOriginalFrame()
    return self._restoreOriginalFrame == true
  end
  function anim_methods:setLoops(loops)
    self._loops = tonumber(loops) or 1
    return self
  end
  function anim_methods:getLoops()
    return self._loops or 1
  end
  function anim_methods:clone()
    local copyFrames = {}
    for i, f in ipairs(self.frames) do copyFrames[i] = f end
    return setmetatable({
      frames = copyFrames,
      delay = self.delay or 0,
      _restoreOriginalFrame = self._restoreOriginalFrame,
      _loops = self._loops,
    }, getmetatable(self))
  end
  local anim_mt = { __index = anim_methods }
  local function create_animation(frames, delay, colon_delay)
    if frames == cc.Animation then frames, delay = delay, colon_delay end
    local obj = {
      frames = type(frames) == "table" and frames or {},
      delay = math.max(0, tonumber(delay) or 0),
      _loops = 1,
    }
    return setmetatable(obj, anim_mt)
  end
  rawset(cc.Animation, "createWithSpriteFrames", create_animation)
  rawset(cc.Animation, "create", create_animation)

  mq = mq or {}
  for _, kind in ipairs({ "TrackAction", "TrackAction2", "BezierAction" }) do
    local class = mq[kind] or {}
    mq[kind] = class
    if type(class) == "table" and type(rawget(class, "create")) ~= "function" then
      function class.create(...)
        local args = { ... }
        if args[1] == class then table.remove(args, 1) end
        local duration, point = args[1], args[2]
        local callback = args[#args]
        local move
        if type(duration) == "number" and type(point) == "table" then
          if kind == "BezierAction" and type(point[3]) == "table" then
            move = cc.BezierTo:create(duration, point)
          elseif type(rawget(point, "x")) == "number" and type(rawget(point, "y")) == "number" then
            move = cc.MoveTo:create(duration, point)
          elseif type(rawget(point, "getPosition")) == "function" or rawget(point, "_x") ~= nil then
            if kind == "TrackAction2" then
              move = action("TrackAction2", { duration, point })
            else
              move = cc.MoveTo:create(duration, cc.p(point:getPositionX(), point:getPositionY()))
            end
          end
        end
        if type(callback) == "function" then
          local call = cc.CallFunc:create(callback)
          if move then return cc.Sequence:create(move, call) end
          return call
        end
        return move or cc.DelayTime:create(type(duration) == "number" and duration or 0)
      end
    end
  end
  mq.ImageWave = mq.ImageWave or {}
  if type(rawget(mq.ImageWave, "create")) ~= "function" then
    function mq.ImageWave.create(...)
      local args = { ... }
      if args[1] == mq.ImageWave then table.remove(args, 1) end
      local img = args[1]
      local spNode = (type(img) == "string" and img ~= "") and cc.Sprite:create(img) or cc.Sprite:create()
      if type(spNode) == "table" and type(args[2]) == "string" then
        rawset(spNode, "_waveMask", args[2])
      end
      return spNode
    end
    mq.ImageWave.new = mq.ImageWave.create
  end
end

do
  cc.Speed = cc.Speed or {}
  local speed_methods = setmetatable({}, { __index = action_methods })
  function speed_methods:getSpeed() return self._speed end
  function speed_methods:setSpeed(value)
    self._speed = math.max(0, tonumber(value) or 1)
    return self
  end
  function speed_methods:getInnerAction() return self.args[1] end
  function cc.Speed.create(inner, speed, colonSpeed)
    if inner == cc.Speed then inner, speed = speed, colonSpeed end
    local wrapper = action("Speed", { inner })
    return setmetatable(wrapper, { __index = speed_methods }):setSpeed(speed)
  end
end

local round22g_easing = {
  EaseBackIn = function(t) return t * t * (2.70158 * t - 1.70158) end,
  EaseBackOut = function(t)
    local u = t - 1
    return 1 + u * u * (2.70158 * u + 1.70158)
  end,
  EaseBounceOut = function(t)
    if t < 1 / 2.75 then return 7.5625 * t * t end
    if t < 2 / 2.75 then
      t = t - 1.5 / 2.75
      return 7.5625 * t * t + 0.75
    end
    if t < 2.5 / 2.75 then
      t = t - 2.25 / 2.75
      return 7.5625 * t * t + 0.9375
    end
    t = t - 2.625 / 2.75
    return 7.5625 * t * t + 0.984375
  end,
  EaseExponentialIn = function(t) return t == 0 and 0 or 2 ^ (10 * (t - 1)) end,
  EaseExponentialOut = function(t) return 1 - 2 ^ (-10 * t) end,
  EaseIn = function(t, rate) return t ^ rate end,
  EaseOut = function(t, rate) return t ^ (1 / rate) end,
  EaseInOut = function(t, rate)
    if t < 0.5 then return (2 * t) ^ rate / 2 end
    return 1 - (2 - 2 * t) ^ rate / 2
  end,
  EaseSineInOut = function(t) return (1 - math.cos(math.pi * t)) / 2 end,
  EaseSineOut = function(t) return math.sin(math.pi * t / 2) end,
  EaseSineIn = function(t) return 1 - math.cos(math.pi * t / 2) end,
  EaseQuadraticActionIn = function(t) return t * t end,
  EaseQuadraticActionOut = function(t) return -t * (t - 2) end,
  EaseQuadraticActionInOut = function(t)
    local u = t * 2
    if u < 1 then return 0.5 * u * u end
    u = u - 1
    return -0.5 * (u * (u - 2) - 1)
  end,
  EaseCubicActionIn = function(t) return t * t * t end,
  EaseCubicActionOut = function(t) local u = t - 1; return u * u * u + 1 end,
  EaseCubicActionInOut = function(t)
    local u = t * 2
    if u < 1 then return 0.5 * u * u * u end
    u = u - 2
    return 0.5 * (u * u * u + 2)
  end,
  EaseQuarticActionIn = function(t) return t * t * t * t end,
  EaseQuarticActionOut = function(t) local u = t - 1; return 1 - u * u * u * u end,
  EaseQuarticActionInOut = function(t)
    local u = t * 2
    if u < 1 then return 0.5 * u * u * u * u end
    u = u - 2
    return -0.5 * (u * u * u * u - 2)
  end,
  EaseQuinticActionIn = function(t) return t * t * t * t * t end,
  EaseQuinticActionOut = function(t) local u = t - 1; return u * u * u * u * u + 1 end,
  EaseQuinticActionInOut = function(t)
    local u = t * 2
    if u < 1 then return 0.5 * u * u * u * u * u end
    u = u - 2
    return 0.5 * (u * u * u * u * u + 2)
  end,
}

local function round22g_action_duration(act)
  if type(act) ~= "table" then return 0 end
  local name = rawget(act, "_actionName")
  local rawArgs = rawget(act, "args")
  local args = type(rawArgs) == "table" and rawArgs or {}
  if round22g_easing[name] then return round22g_action_duration(args[1]) end
  if name == "Speed" then
    local speed = act:getSpeed()
    return speed > 0 and round22g_action_duration(args[1]) / speed or math.huge
  end
  if name == "Sequence" or name == "Spawn" then
    local duration = 0
    for _, child in ipairs(args) do
      local child_duration = round22g_action_duration(child)
      if name == "Sequence" then duration = duration + child_duration
      else duration = math.max(duration, child_duration) end
    end
    return duration
  end
  if name == "Repeat" then
    return round22g_action_duration(args[1]) * math.max(0, tonumber(args[2]) or 0)
  end
  if name == "Animate" then
    local animation = type(args[1]) == "table" and args[1] or {}
    local frames = type(animation.frames) == "table" and animation.frames or {}
    return #frames * (tonumber(animation.delay) or 0)
  end
  return math.max(0, tonumber(args[1]) or 0)
end

local function round22g_sample_interval(name, args, state, node, t)
  if name == "MoveTo" or name == "MoveBy" or name == "JumpTo" or name == "BezierTo" then
    if state.start_x == nil then
      state.start_x, state.start_y = node._x or 0, node._y or 0
    end
    local sx, sy = state.start_x, state.start_y
    local point = args[2]
    if name == "BezierTo" then
      local points = type(point) == "table" and point or {}
      local first, second, last = points[1] or {}, points[2] or {}, points[3] or {}
      local u = 1 - t
      local a, b, c, d = u^3, 3 * u^2 * t, 3 * u * t^2, t^3
      node:setPosition(a * sx + b * (first.x or sx) + c * (second.x or sx) + d * (last.x or sx),
                       a * sy + b * (first.y or sy) + c * (second.y or sy) + d * (last.y or sy))
    else
      local x, y
      if type(point) == "table" then x, y = point.x or 0, point.y or 0
      else x, y = tonumber(point) or 0, tonumber(args[3]) or 0 end
      if name == "MoveBy" then x, y = sx + x, sy + y end
      local lift = 0
      if name == "JumpTo" then
        local height_arg = type(point) == "table" and 3 or 4
        local jumps = math.max(1, math.floor(tonumber(args[height_arg + 1]) or 1))
        local phase = (math.max(0, math.min(1, t)) * jumps) % 1
        lift = 4 * (tonumber(args[height_arg]) or 0) * phase * (1 - phase)
      end
      node:setPosition(sx + (x - sx) * t, sy + (y - sy) * t + lift)
    end
  elseif name == "ScaleTo" or name == "ScaleBy" then
    if state.start_sx == nil then
      state.start_sx, state.start_sy = node._sx or 1, node._sy or 1
    end
    local x = tonumber(args[2]) or 1
    local y = tonumber(args[3]) or x
    if name == "ScaleBy" then x, y = x * state.start_sx, y * state.start_sy end
    node:setScale(state.start_sx + (x - state.start_sx) * t,
                  state.start_sy + (y - state.start_sy) * t)
  elseif name == "FadeTo" or name == "FadeIn" or name == "FadeOut" then
    if state.start_o == nil then state.start_o = node._o or (name == "FadeIn" and 0 or 255) end
    local target = name == "FadeIn" and 255 or (tonumber(args[2]) or 0)
    local opacity = state.start_o + (target - state.start_o) * t
    node:setOpacity(math.floor(math.max(0, math.min(255, opacity))))
  elseif name == "RotateBy" or name == "RotateTo" then
    if state.start_rotation == nil then
      state.start_rotation = tonumber(node:getRotation()) or 0
    end
    local angle = tonumber(args[2]) or 0
    local delta = angle
    if name == "RotateTo" then delta = angle - state.start_rotation end
    node:setRotation(state.start_rotation + delta * t)
  elseif name == "ProgressFromTo" or name == "ProgressTo" then
    if state.start_pct == nil then
      if name == "ProgressFromTo" then
        state.start_pct = tonumber(args[2]) or 0
      else
        state.start_pct = tonumber(node:getPercentage()) or 0
      end
    end
    local target = tonumber(args[name == "ProgressFromTo" and 3 or 2]) or 0
    local p = state.start_pct + (target - state.start_pct) * t
    node:setPercentage(p)
  elseif name == "Blink" then
    local blinks = math.max(1, tonumber(args[2]) or 1)
    if t >= 1 then
      node:setVisible(true)
    else
      local slice = 1 / blinks
      local phase = (t % slice) / slice
      node:setVisible(phase > 0.5)
    end
  elseif name == "TintTo" or name == "TintBy" then
    if state.start_c == nil then
      local cur = node:getColor() or { r = 255, g = 255, b = 255 }
      state.start_c = { r = tonumber(cur.r) or 255, g = tonumber(cur.g) or 255, b = tonumber(cur.b) or 255 }
    end
    local tr, tg, tb
    if type(args[2]) == "table" then
      tr, tg, tb = tonumber(args[2].r) or 0, tonumber(args[2].g) or 0, tonumber(args[2].b) or 0
    else
      tr, tg, tb = tonumber(args[2]) or 0, tonumber(args[3]) or 0, tonumber(args[4]) or 0
    end
    if name == "TintBy" then
      tr, tg, tb = state.start_c.r + tr, state.start_c.g + tg, state.start_c.b + tb
    end
    node:setColor({
      r = math.floor(math.max(0, math.min(255, state.start_c.r + (tr - state.start_c.r) * t))),
      g = math.floor(math.max(0, math.min(255, state.start_c.g + (tg - state.start_c.g) * t))),
      b = math.floor(math.max(0, math.min(255, state.start_c.b + (tb - state.start_c.b) * t))),
    })
  elseif name == "OrbitCamera" then
    if state.start_sx == nil then
      local base = tonumber(node._orbitBaseSx)
      if not base or math.abs(base) < 0.01 then
        base = tonumber(node._sx) or 1
        if math.abs(base) < 0.01 then base = 1 end
        node._orbitBaseSx = base
      end
      state.start_sx = base
    end
    local angleZ = (tonumber(args[4]) or 0) + (tonumber(args[5]) or 0) * t
    local c = math.cos(math.rad(angleZ))
    if math.abs(c) < 0.001 then c = (c < 0) and -0.001 or 0.001 end
    node:setScaleX(state.start_sx * c)
  elseif name == "Animate" then
    local anim = type(args[1]) == "table" and args[1] or {}
    local frames = type(anim.frames) == "table" and anim.frames or {}
    if #frames > 0 then
      local index = math.min(#frames, math.max(1, math.floor(t * #frames) + 1))
      if frames[index] and state.frame ~= index then
        state.frame = index
        node:setSpriteFrame(frames[index])
      end
    end
  else
    return false
  end
  return true
end

local round22g_finite_intervals = {
  MoveTo = true, MoveBy = true, JumpTo = true, BezierTo = true,
  ScaleTo = true, ScaleBy = true, FadeTo = true, FadeIn = true, FadeOut = true,
  ProgressFromTo = true, ProgressTo = true,
  RotateBy = true, RotateTo = true, Animate = true,
  Blink = true, TintTo = true, TintBy = true, OrbitCamera = true,
}

local function update_action(act, state, node, dt, sampled_progress)
  if not act or type(act) ~= "table" then return true end
  local name = rawget(act, "_actionName")
  local rawArgs = rawget(act, "args")
  local args = type(rawArgs) == "table" and rawArgs or {}

  if name == "Speed" then
    local speed = act:getSpeed()
    if speed == 0 then return false end
    state.wrapped = state.wrapped or {}
    return update_action(args[1], state.wrapped, node, dt * speed, sampled_progress)
  end

  if name == "TrackAction2" then
    local target = args[2]
    local position = target:convertToWorldSpaceAR(point(0, 0))
    local parent = rawget(node, "_parent")
    if parent then position = parent:convertToNodeSpace(position) end
    node:setPosition(position)
    state.elapsed = (state.elapsed or 0) + dt
    return state.elapsed >= args[1]
  end

  local ease = round22g_easing[name]
  if ease then
    -- Easing wrappers need the wrapped timeline to compute the elapsed delta.
    state._duration = state._duration or round22g_action_duration(args[1])
    local duration = state._duration
    local progress
    if sampled_progress ~= nil then
      progress = sampled_progress
    else
      state.elapsed = (state.elapsed or 0) + dt
      progress = duration > 0 and math.min(1, state.elapsed / duration) or 1
    end
    local rate = tonumber(args[2]) or 2
    if rate <= 0 then rate = 2 end
    local eased = progress
    if progress > 0 and progress < 1 then eased = ease(progress, rate) end
    state.wrapped = state.wrapped or {}
    local eased_time = eased * duration
    local eased_dt = eased_time - (state.eased_time or 0)
    state.eased_time = eased_time
    update_action(args[1], state.wrapped, node, eased_dt, eased)
    return progress >= 1
  end

  -- Sample finite intervals directly so easing can overshoot or reverse.
  if round22g_finite_intervals[name] then
    state._duration = state._duration or round22g_action_duration(act)
    local duration = state._duration
    local elapsed = (state.elapsed or 0) + dt
    local progress = sampled_progress
    if progress == nil then progress = duration > 0 and math.min(1, elapsed / duration) or 1 end
    round22g_sample_interval(name, args, state, node, progress)
    state.elapsed = elapsed
    return progress >= 1
  end

  if name == "DelayTime" then
    local dur = tonumber(args[1]) or 0
    state.elapsed = (state.elapsed or 0) + dt
    return state.elapsed >= dur

  elseif name == "CallFunc" then
    if not state.done then
      state.done = true
      local fn = args[1]
      if type(fn) == "function" then
        local ok, err = pcall(fn, node)
        if not ok then
          __host_log("[CallFunc Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
        end
      end
    end
    return true

  elseif name == "Sequence" then
    state.step = state.step or 1
    state.child_states = state.child_states or {}
    while state.step <= #args do
      local child_act = args[state.step]
      state.child_states[state.step] = state.child_states[state.step] or {}
      local child_done = update_action(child_act, state.child_states[state.step], node, dt)
      if child_done then
        state.step = state.step + 1
        dt = 0
      else
        return false
      end
    end
    return true

  elseif name == "Spawn" then
    state.child_states = state.child_states or {}
    local all_done = true
    for i, child_act in ipairs(args) do
      state.child_states[i] = state.child_states[i] or {}
      if not state.child_states[i]._finished then
        local child_done = update_action(child_act, state.child_states[i], node, dt)
        if child_done then
          state.child_states[i]._finished = true
        else
          all_done = false
        end
      end
    end
    return all_done

  -- round22g finite intervals are sampled above

  elseif name == "RemoveSelf" then
    if not state.done then
      state.done = true
      if type(node.removeFromParent) == "function" then
        node:removeFromParent()
      end
    end
    return true

  elseif name == "Show" then
    if type(node.setVisible) == "function" then node:setVisible(true) else node._v = true end
    return true

  elseif name == "Hide" then
    if type(node.setVisible) == "function" then node:setVisible(false) else node._v = false end
    return true

  elseif name == "Repeat" then
    local child_act = args[1]
    local total_times = tonumber(args[2]) or 1
    state.count = state.count or 0
    state.child_state = state.child_state or {}
    if state.count < total_times then
      local child_done = update_action(child_act, state.child_state, node, dt)
      if child_done then
        state.count = state.count + 1
        state.child_state = {}
      end
    end
    return state.count >= total_times

  elseif name == "RepeatForever" then
    local child_act = args[1]
    if state.zero_duration == nil then
      state.zero_duration = round22g_action_duration(child_act) <= 0
    end
    if state.zero_duration then
      local interval = 1 / 30
      state.zero_elapsed = (state.zero_elapsed or 0) + dt
      if state.zero_elapsed + 1e-9 < interval then return false end
      state.zero_elapsed = math.max(0, state.zero_elapsed - interval) % interval
    end
    state.child_state = state.child_state or {}
    local child_done = update_action(child_act, state.child_state, node, dt)
    if child_done then
      state.child_state = {}
    end
    return false
  end

  return true
end

local function round23c_clear_snapshot(buffer)
  for index = #buffer, 1, -1 do buffer[index] = nil end
end

local function round23c_snapshot(source, buffer)
  round23c_clear_snapshot(buffer)
  local count = 0
  for key in pairs(source) do
    count = count + 1
    buffer[count] = key
  end
  return buffer
end

local round22_tick_spines
do
  local function wrap_factory(class, method, configure)
    local original = rawget(class, method) or class[method]
    if type(original) ~= "function" then return end
    class[method] = function(...)
      local node = original(...)
      if type(node) == "table" then
        if select(1, ...) == class then configure(node, select(2, ...))
        else configure(node, ...) end
      end
      return node
    end
  end

  local function label_factory(class, method, bitmap)
    wrap_factory(class, method, function(node, text, font, size, dimensions, hAlign, vAlign)
      node._isLabelNode = true
      if type(font) == "string" then node._fontName = font end
      if bitmap then
        local alignment, maxWidth = size, dimensions
        size, dimensions, hAlign, vAlign = nil, nil, alignment, nil
        if tonumber(maxWidth) then dimensions = { width = maxWidth, height = 0 } end
      end
      if tonumber(size) then node._fontSize = tonumber(size) end
      if type(dimensions) == "table" then
        NodeMethods.setDimensions(node, dimensions)
      end
      if hAlign ~= nil then NodeMethods.setHorizontalAlignment(node, hAlign) end
      if vAlign ~= nil then NodeMethods.setVerticalAlignment(node, vAlign) end
      local txt = rawget(node, "_text")
      if txt == nil then txt = tostring(text or "") else txt = tostring(txt) end
      if type(_G.__host_sanitize_vn_text) == "function" then
        txt = _G.__host_sanitize_vn_text(txt)
      end
      node._text = txt
      update_label_size(node)
    end)
  end

  label_factory(cc.Label, "create")
  label_factory(cc.Label, "createWithTTF")
  label_factory(cc.Label, "createWithSystemFont")

  -- BattleFigureLabel adds these damage labels under the battle plant.
  -- LuaBridge's missing class-method fallback returns cc.Label itself.
  -- That class table has no instance getChildren method, so the camera
  -- walk fails when it reaches the attached label during a hit.
  function cc.Label.createWithCharMap(first, ...)
    local file, itemW, itemH, startChar
    if first == cc.Label then
      file, itemW, itemH, startChar = ...
    else
      file, itemW, itemH, startChar = first, ...
    end
    local w, h = tonumber(itemW) or 0, tonumber(itemH) or 0
    local label = cc.Label:create("", nil, h > 0 and h or 30)
    if type(file) == "string" and file ~= "" and w > 0 and h > 0 then
      label._charMapFile = file
      label._charMapW = w
      label._charMapH = h
      if type(startChar) == "string" and #startChar > 0 then
        label._charMapStart = string.byte(startChar, 1)
      else
        label._charMapStart = tonumber(startChar) or 48
      end
      update_label_size(label)
    end
    return label
  end
  local function create_label_atlas(cls, first, ...)
    local text, file, itemW, itemH, startChar
    if first == cls then
      text, file, itemW, itemH, startChar = ...
    else
      text, file, itemW, itemH, startChar = first, ...
    end
    local label = cc.Label:createWithCharMap(file, itemW, itemH, startChar)
    if text ~= nil then label:setString(tostring(text)) end
    return label
  end
  cc.LabelAtlas = cc.LabelAtlas or {}
  cc.LabelAtlas.create = function(first, ...) return create_label_atlas(cc.LabelAtlas, first, ...) end
  cc.LabelAtlas._create = cc.LabelAtlas.create
  CCLabelAtlas = CCLabelAtlas or cc.LabelAtlas
  label_factory(cc.LabelTTF, "create")
  label_factory(cc.LabelBMFont, "create", true)
  label_factory(ccui.Text, "create")

  local editBox = ccui.EditBox
  wrap_factory(editBox, "create", function(node)
    local original = node.setFontColor
    node.setFontColor = function(self, color)
      if type(original) == "function" then original(self, color) end
      self._fontColor = color
      return mark_node_dirty(self)
    end
  end)

  if rawget(_G, "BattleLogicCalc") == nil then
    BattleLogicCalc = { getInstance = function() return nil end }
  end

  local __active_spines = setmetatable({}, { __mode = "k" })
  local methods = {}
  local eventKinds = {
    start = { "ANIMATION_START", 0 },
    stop = { "ANIMATION_END", 1 },
    complete = { "ANIMATION_COMPLETE", 2 },
    event = { "ANIMATION_EVENT", 3 },
    dispose = { "ANIMATION_DISPOSE", 4 },
  }

  local function invoke(fn, ...)
    if type(fn) == "function" then
      local ok, err = pcall(fn, ...)
      if not ok then __host_log("[Spine listener error]", tostring(err)) end
    end
  end

  local function dispatch(node, entry, kind, field, ...)
    local trackField = "_track" .. field:sub(2, 2):upper() .. field:sub(3)
    local trackListener = rawget(entry, trackField)
    if kind == "event" then
      local data = ...
      -- Both setters take one table. Keep the flat fields for older listeners.
      local function eventPayload()
        return {
          trackIndex = entry.trackIndex,
          animation = entry.animationName,
          animationName = entry.animationName,
          name = data.name,
          intValue = data.intValue,
          floatValue = data.floatValue,
          stringValue = data.stringValue,
          event = data,
          eventData = data,
        }
      end
      if type(trackListener) == "function" then invoke(trackListener, eventPayload()) end
      local listener = rawget(node, field)
      if type(listener) == "function" then invoke(listener, eventPayload()) end
    else
      invoke(trackListener, ...)
      invoke(rawget(node, field), ...)
    end
    local handlers = rawget(node, "_spineHandlers")
    local spec = eventKinds[kind]
    local eventType = rawget(sp, spec[1])
    if eventType == nil then eventType = spec[2] end
    if handlers and eventType ~= nil then
      local payload = {
        type = kind == "stop" and "end" or kind,
        trackIndex = entry.trackIndex,
        animation = entry.animationName,
        animationName = entry.animationName,
      }
      if kind == "event" then
        payload.event = select(1, ...)
        payload.eventData = payload.event
      end
      if kind == "complete" then
        payload.loopCount = select(2, ...)
      end
      invoke(handlers[eventType], payload)
    end
  end

  for _, kind in ipairs({ "Start", "End", "Complete", "Event", "Dispose" }) do
    local field = "_" .. kind:sub(1, 1):lower() .. kind:sub(2) .. "Listener"
    local trackField = "_track" .. kind .. "Listener"
    methods["set" .. kind .. "Listener"] = function(self, listener)
      self[field] = listener
      if listener ~= nil then self._hasSpineListeners = true end
    end
    methods["setTrack" .. kind .. "Listener"] = function(self, entry, listener)
      if type(entry) == "table" then
        entry[trackField] = listener
        if listener ~= nil then entry._hasSpineListeners = true end
      end
    end
  end

  function methods:registerSpineEventHandler(listener, eventType)
    if eventType == nil then return end
    self._spineHandlers = rawget(self, "_spineHandlers") or {}
    self._spineHandlers[eventType] = listener
    if listener ~= nil then self._hasSpineListeners = true end
  end
  function methods:unregisterSpineEventHandler(eventType)
    local handlers = rawget(self, "_spineHandlers")
    if eventType == nil then self._spineHandlers = nil
    elseif handlers then handlers[eventType] = nil end
  end

  local function tracks(node)
    local value = rawget(node, "_round22Tracks")
    if not value then
      value = {}
      node._round22Tracks = value
    end
    return value
  end

  local function begin(node, entry)
    entry._started = true
    node._curAnim = entry.animationName
    node._loop = entry.loop
    if entry.trackIndex == 0 then
      node._animTime = 0
    end
    node._spineRevision = (rawget(node, "_spineRevision") or 0) + 1
    mark_node_dirty(node)
    dispatch(node, entry, "start", "_startListener", entry.trackIndex)
  end

  local function end_entry(node, entry)
    if entry._started then
      dispatch(node, entry, "stop", "_endListener", entry.trackIndex)
    end
    dispatch(node, entry, "dispose", "_disposeListener", entry.trackIndex)
  end

  function methods:setAnimation(index, name, loop)
    index = tonumber(index) or 0
    local byIndex = tracks(self)
    local old = byIndex[index]
    local entry = { trackIndex = index, animationName = name, loop = not not loop }
    local track = { current = entry, queue = {} }
    byIndex[index] = track
    __active_spines[self] = true
    if old then
      end_entry(self, old.current)
      for _, queued in ipairs(old.queue) do end_entry(self, queued) end
    end
    if byIndex[index] == track then begin(self, entry) end
    return entry
  end

  function methods:addAnimation(index, name, loop, delay)
    index = tonumber(index) or 0
    local byIndex = tracks(self)
    local track = byIndex[index]
    local entry = {
      trackIndex = index, animationName = name, loop = not not loop,
      _delay = math.max(0, tonumber(delay) or 0),
    }
    if track then
      table.insert(track.queue, entry)
    else
      byIndex[index] = { current = entry, queue = {} }
    end
    __active_spines[self] = true
    return entry
  end

  function methods:getCurrent(index)
    local track = tracks(self)[tonumber(index) or 0]
    return track and track.current
  end

  function methods:clearTrack(index)
    index = tonumber(index) or 0
    local byIndex = tracks(self)
    local old = byIndex[index]
    byIndex[index] = nil
    mark_node_dirty(self)
    if old then
      end_entry(self, old.current)
      for _, queued in ipairs(old.queue) do end_entry(self, queued) end
    end
  end

  function methods:clearTracks()
    local indexes = {}
    for index in pairs(tracks(self)) do indexes[#indexes + 1] = index end
    for _, index in ipairs(indexes) do methods.clearTrack(self, index) end
    __active_spines[self] = nil
  end
  __cleanup_spine_hook = function(node)
    if rawget(node, "_round22Tracks") ~= nil then
      rawset(node, "_round22Tracks", nil)
    end
    __active_spines[node] = nil
    rawset(node, "_hasSpineListeners", nil)
    rawset(node, "_spineHandlers", nil)
    rawset(node, "_startListener", nil)
    rawset(node, "_endListener", nil)
    rawset(node, "_completeListener", nil)
    rawset(node, "_eventListener", nil)
    rawset(node, "_disposeListener", nil)
  end

  function methods:setToSetupPose()
    self._combatSetupPose = nil
    self._spineSetupPoseMode = "all"
    self._spineSetupPoseRev = (tonumber(rawget(self, "_spineSetupPoseRev")) or 0) + 1
    self._spineRevision = (tonumber(rawget(self, "_spineRevision")) or 0) + 1
    return mark_node_dirty(self)
  end
  function methods:setSlotsToSetupPose()
    self._spineSetupPoseMode = "slots"
    self._spineSetupPoseRev = (tonumber(rawget(self, "_spineSetupPoseRev")) or 0) + 1
    self._spineRevision = (tonumber(rawget(self, "_spineRevision")) or 0) + 1
    return mark_node_dirty(self)
  end
  function methods:setBonesToSetupPose()
    self._combatSetupPose = nil
    self._spineSetupPoseMode = "bones"
    self._spineSetupPoseRev = (tonumber(rawget(self, "_spineSetupPoseRev")) or 0) + 1
    self._spineRevision = (tonumber(rawget(self, "_spineRevision")) or 0) + 1
    return mark_node_dirty(self)
  end

  function methods:getBoundingBox()
    local size = self:getContentSize()
    if size and (size.width or 0) > 0 and (size.height or 0) > 0 then
      return NodeMethods.getBoundingBox(self)
    end
    return { x = -190, y = -20, width = 380, height = 380 }
  end

  local spine = sp.SkeletonAnimation
  for name, method in pairs(methods) do spine[name] = method end
  for _, factory in ipairs({
    "create", "createWithFile", "createWithJsonFile", "createWithBinaryFile",
    "createWithJson", "createWithBinary", "new",
  }) do
    wrap_factory(spine, factory, function(node)
      for name, method in pairs(methods) do node[name] = method end
      local skel = rawget(node, "_skelPath")
      if type(skel) == "string" and skel ~= "" and __host_preload_spine then
        __host_preload_spine(skel, rawget(node, "_atlasPath") or "")
      end
    end)
  end

  local fallbackSpineCues = {
    pugong = "effect", nuji = "effect", skill = "effect", attack = "effect",
    jian = "daji", baodian = "daji",
  }

  local function advance(node, byIndex, index, track, dt)
    local entry = track.current
    if rawget(entry, "_paused") or rawget(entry, "paused") then return end
    if not entry._started then
      local delay = entry._delay or 0
      if dt < delay then entry._delay = delay - dt; return end
      dt = dt - delay
      begin(node, entry)
      if byIndex[index] ~= track or track.current ~= entry then return end
    end
    if not entry._events then
      local eventPath = rawget(node, "_eventPath")
      local eventCleared = rawget(node, "_eventCleared") == true
      entry._events, entry._duration = __host_get_spine_events(
        node._skelPath, entry.animationName, eventPath, eventCleared
      )
      local cue = fallbackSpineCues[entry.animationName]
      if not entry.loop and cue and not eventPath and not eventCleared then
        local hasCue = false
        for i = 1, #entry._events do
          local ev = entry._events[i]
          if ev and (ev.stringValue == cue or ev.name == cue) then
            hasCue = true
            break
          end
        end
        if not hasCue then
          local copy = {}
          for i = 1, #entry._events do copy[i] = entry._events[i] end
          copy[#copy + 1] = { time = math.min(0.18, (entry._duration or 0.45) * 0.4), name = "hit", stringValue = cue }
          table.sort(copy, function(a, b) return (a.time or 0) < (b.time or 0) end)
          entry._events = copy
        end
      end
      entry._nextEvent = 1
    end

    local duration = entry._duration
    if not duration or duration <= 0 then return end
    entry._elapsed = (entry._elapsed or 0) + dt
    if index == 0 then node._animTime = entry._elapsed end
    while true do
      local elapsed = math.min(entry._elapsed, duration)
      local event = entry._events[entry._nextEvent]
      -- The cursor includes time-zero events and consumes each cue once per
      -- cycle. Clamping to duration still includes its final keyframe.
      while event and event.time <= elapsed do
        entry._nextEvent = entry._nextEvent + 1
        dispatch(node, entry, "event", "_eventListener", {
          name = event.name, intValue = event.intValue or 0,
          floatValue = event.floatValue or 0, stringValue = event.stringValue or "",
        })
        if byIndex[index] ~= track or track.current ~= entry then return end
        event = entry._events[entry._nextEvent]
      end
      if entry._elapsed < duration then return end
      if not entry.loop or #track.queue > 0 then break end
      entry._elapsed = entry._elapsed - duration
      if index == 0 then node._animTime = entry._elapsed end
      entry._nextEvent = 1
      if entry._elapsed == 0 then return end
    end
    if not entry.loop then
      dispatch(node, entry, "complete", "_completeListener", entry.trackIndex, 1)
      if byIndex[index] ~= track or track.current ~= entry then return end
    end
    local remaining = entry._elapsed - duration
    local nextEntry = table.remove(track.queue, 1)
    if nextEntry then
      track.current = nextEntry
    else
      byIndex[index] = nil
      local path = rawget(node, "_skelPath")
      if index == 0 and type(path) == "string" and path:match("effect_ui_dengjikaifang%.skel$") then
        node._curAnim = nil
        node._spineRevision = (rawget(node, "_spineRevision") or 0) + 1
      end
      mark_node_dirty(node)
    end
    end_entry(node, entry)
    if nextEntry and byIndex[index] == track and track.current == nextEntry then
      nextEntry._delay = math.max(0, (nextEntry._delay or 0) - remaining)
      if nextEntry._delay == 0 then begin(node, nextEntry) end
    end
  end

  function round22_tick_spines(dt, scratch)
    if dt <= 0 or not next(__active_spines) then return end
    local active = round23c_snapshot(__active_spines, scratch.spines)
    for _, node in ipairs(active) do
      local byIndex = tracks(node)
      if rawget(node, "_destroyed") or rawget(node, "_isDestroyed") == true or not next(byIndex) then
        __active_spines[node] = nil
      elseif rawget(node, "_isEntered") ~= false and not rawget(node, "_paused") then
        local delta = dt * (tonumber(rawget(node, "_timeScale")) or 1)
        if delta > 0 then
          local indexes = round23c_snapshot(byIndex, scratch.tracks)
          for _, index in ipairs(indexes) do
            local track = byIndex[index]
            if track then
              local entry = track.current
              local decorativeLoop = entry._started and entry.loop and #track.queue == 0
                and not rawget(node, "_hasSpineListeners")
                and not rawget(entry, "_hasSpineListeners")
              if not decorativeLoop then
                local ok_sp, err_sp = pcall(advance, node, byIndex, index, track, delta)
                if not ok_sp then
                  __host_log("[Host spine error]", tostring(err_sp))
                  byIndex[index] = nil
                end
              end
            end
          end
        end
      end
    end
  end
end

local round23c_gc_accum = 0
local function round23c_host_tick(dt, scratch)
  dt = (tonumber(dt) or 0) * scheduler:getTimeScale()
  if scheduler:getTimeScale() == 0 then return end
  round23c_gc_accum = round23c_gc_accum + dt
  if round23c_gc_accum >= 4.0 then
    round23c_gc_accum = 0
    if type(collectgarbage) == "function" then
      collectgarbage("step", 40)
    end
  end
  local count = 0
  local ok_spines, err_spines = pcall(round22_tick_spines, dt, scratch)
  if not ok_spines then __host_log("[Host spines tick error]", tostring(err_spines)) end

  local sched_ids = round23c_snapshot(scheduler._items, scratch.scheduler)
  for _, id in ipairs(sched_ids) do
    local item = scheduler._items[id]
    if item and not item.paused then
      item.elapsed = item.elapsed + dt
      local interval = item.interval or 0
      if item.elapsed >= interval then
        -- A script callback receives time since its last dispatch. The
        -- NetworkResData clock integrates this argument at 0.5 s intervals.
        local elapsed = item.elapsed
        item.elapsed = 0
        count = count + 1
        local ok, err = pcall(item.fn, elapsed)
        if not ok then __host_log("[Host tick error]", tostring(err)) end
      end
    end
  end

  local actionScale = cc.Director:getInstance():getActionManager():getTimeScale()
  local act_ids = round23c_snapshot(actions, scratch.actions)
  for _, id in ipairs(act_ids) do
    local entry = actions[id]
    if entry then
      local node = entry.node
      -- Nil _isEntered is valid for actions started before the first enter.
      if not node
          or rawget(node, "_destroyed") == true
          or rawget(node, "_isDestroyed") == true
          or rawget(node, "_isEntered") == false then
        actions[id] = nil
      elseif not entry.paused and actionScale > 0 then
        local ok, done = pcall(update_action, entry.action, entry.state, node, dt * actionScale)
        if not ok then
          __host_log("[Host action error]", tostring(done))
          actions[id] = nil
        elseif done then
          actions[id] = nil
        end
      end
    end
  end

  if count < 50 and next(__scheduled_nodes) then
    -- A callback may add or remove entries while this snapshot is in use.
    local scheduled = round23c_snapshot(__scheduled_nodes, scratch.scheduled)
    for _, node in ipairs(scheduled) do
      if count >= 50 then break end
      local fn = rawget(node, "_updateFn")
      if __scheduled_nodes[node] and type(fn) == "function"
          and rawget(node, "_isEntered") ~= false and rawget(node, "_destroyed") ~= true then
        count = count + 1
        local ok, err = pcall(fn, dt)
        if not ok then
          __host_log("[UpdateFn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
        end
      end
    end
  end
end

local round23c_tick_depth = 0
local round23c_tick_buffers = {}

function __host_tick(dt)
  _pump_chat_sockets()
  local depth = round23c_tick_depth + 1
  local scratch = round23c_tick_buffers[depth]
  if not scratch then
    scratch = { spines = {}, tracks = {}, scheduler = {}, actions = {}, scheduled = {} }
    round23c_tick_buffers[depth] = scratch
  end
  round23c_tick_depth = depth
  local ok, err = pcall(round23c_host_tick, dt, scratch)
  round23c_tick_depth = depth - 1
  round23c_clear_snapshot(scratch.spines)
  round23c_clear_snapshot(scratch.tracks)
  round23c_clear_snapshot(scratch.scheduler)
  round23c_clear_snapshot(scratch.actions)
  round23c_clear_snapshot(scratch.scheduled)
  if not ok then error(err, 0) end
end

cc.EventListenerTouchOneByOne = cc.EventListenerTouchOneByOne or make_ext_class("cc.EventListenerTouchOneByOne")
cc.EventListenerTouchOneByOne.create = function()
  return {
    setSwallowTouches = function(self, b) self.swallow = b end,
    isSwallowTouches = function(self) return self.swallow == true end,
    setEnabled = function(self, b) self._enabled = (b ~= false) end,
    isEnabled = function(self) return self._enabled ~= false end,
    registerScriptHandler = function(self, fn, eventType)
      if type(self) == "table" then self[eventType] = fn end
    end
  }
end

-- ==========================================
-- EventDispatcher & AssetsManagerEx Implementation
-- ==========================================

local function clear_node_listeners(target, recursive)
  if type(target) ~= "table" then return end
  target._eventListeners = nil
  target._hasTouchListener = false
  target._claimedTouchListeners = nil
  mark_node_dirty(target)
  if recursive and type(target._children) == "table" then
    for _, child in ipairs(target._children) do
      clear_node_listeners(child, true)
    end
  end
end

local EventDispatcher = {}
EventDispatcher.__index = EventDispatcher

function EventDispatcher:addEventListenerWithFixedPriority(listener, priority)
  if type(listener) == "table" then
    listener._priority = priority or 0
  end
  self._listeners = self._listeners or {}
  table.insert(self._listeners, listener)
  return listener
end

function EventDispatcher:addEventListenerWithSceneGraphPriority(listener, node)
  if type(node) == "table" then
    if type(listener) == "table" then listener._target = node end
    node._eventListeners = node._eventListeners or {}
    table.insert(node._eventListeners, listener)
    node._hasTouchListener = true
    node._interactive = true
    mark_node_dirty(node)
  end
  return listener
end

function EventDispatcher:removeEventListener(listener)
  if not listener then return end
  if self._listeners then
    for i, l in ipairs(self._listeners) do
      if l == listener then
        table.remove(self._listeners, i)
        break
      end
    end
  end
  if type(listener) == "table" and listener._target then
    local target = listener._target
    if target._eventListeners then
      for i, l in ipairs(target._eventListeners) do
        if l == listener then
          table.remove(target._eventListeners, i)
          break
        end
      end
      if #target._eventListeners == 0 then
        target._hasTouchListener = false
      end
      mark_node_dirty(target)
    end
  end
end

function EventDispatcher:removeEventListenersForTarget(target, recursive)
  if type(target) ~= "table" then return end
  clear_node_listeners(target, recursive == true)
  if self._listeners then
    for i = #self._listeners, 1, -1 do
      if self._listeners[i]._target == target then
        table.remove(self._listeners, i)
      end
    end
  end
end

function EventDispatcher:removeCustomEventListeners(name)
  if not self._listeners then return end
  for i = #self._listeners, 1, -1 do
    if self._listeners[i]._eventName == name then
      table.remove(self._listeners, i)
    end
  end
end

local function set_node_listeners_paused(target, paused, recursive)
  if type(target) ~= "table" then return end
  target._listenersPaused = paused == true
  if recursive and type(target._children) == "table" then
    for _, child in ipairs(target._children) do
      set_node_listeners_paused(child, paused, true)
    end
  end
end

function EventDispatcher:addCustomEventListener(name, cb)
  local listener = {
    _eventName = tostring(name or ""),
    _cb = cb,
    _enabled = true,
    setEnabled = function(s, b) s._enabled = (b ~= false) end,
    isEnabled = function(s) return s._enabled ~= false end,
  }
  self:addEventListenerWithFixedPriority(listener, 1)
  return listener
end

function EventDispatcher:pauseEventListenersForTarget(target, recursive)
  set_node_listeners_paused(target, true, recursive == true)
end
function EventDispatcher:resumeEventListenersForTarget(target, recursive)
  set_node_listeners_paused(target, false, recursive == true)
end
function EventDispatcher:dispatchEvent(event)
  if type(event) ~= "table" or not self._listeners then return end
  local name = (type(event.getEventName) == "function" and event:getEventName()) or event._eventName or event.name
  if not name then return end
  local snap = {}
  for i = 1, #self._listeners do snap[i] = self._listeners[i] end
  for _, l in ipairs(snap) do
    if type(l) == "table" and l._enabled ~= false and l._eventName == name and type(l._cb) == "function" then
      local ok, err = pcall(l._cb, event)
      if not ok then __host_log("[CustomEvent Error]", tostring(err)) end
    end
  end
end
function EventDispatcher:dispatchCustomEvent(name, data)
  local ev = {
    _eventName = tostring(name or ""),
    _userData = data,
    getEventName = function(s) return s._eventName end,
    getUserData = function(s) return s._userData end,
  }
  self:dispatchEvent(ev)
end
function EventDispatcher:setEnabled(b) self._enabled = (b ~= false) end
function EventDispatcher:isEnabled() return self._enabled ~= false end

director_inst.getEventDispatcher = function(self)
  if not self._eventDispatcher then
    self._eventDispatcher = setmetatable({}, EventDispatcher)
  end
  return self._eventDispatcher
end

-- AssetsManagerEx Constants & Event Objects
cc.EventAssetsManagerEx = cc.EventAssetsManagerEx or {}
cc.EventAssetsManagerEx.EventCode = {
  ERROR_NO_LOCAL_MANIFEST = 0,
  ERROR_DOWNLOAD_MANIFEST = 1,
  ERROR_PARSE_MANIFEST = 2,
  NEW_VERSION_FOUND = 3,
  ALREADY_UP_TO_DATE = 4,
  UPDATE_PROGRESSION = 5,
  ASSET_UPDATED = 6,
  ERROR_UPDATING = 7,
  UPDATE_FINISHED = 8,
  UPDATE_FAILED = 9,
  ERROR_DECOMPRESS = 10,
}
cc.EventAssetsManagerExEventCode = cc.EventAssetsManagerEx.EventCode

cc.AssetsManagerExStatic = cc.AssetsManagerExStatic or {
  VERSION_ID = 0,
  MANIFEST_ID = 1,
}

local ManifestClass = {
  isLoaded = function(self) return true end,
  getVersion = function(self) return "1.0.0" end,
  getPackageUrl = function(self) return "" end,
  getManifestFileUrl = function(self) return "" end,
  getVersionFileUrl = function(self) return "" end,
  getSearchPaths = function(self) return {} end,
  getManifestRoot = function(self) return "" end,
}
ManifestClass.__index = ManifestClass

local function trigger_assets_manager_callback(am)
  if not am or not am._listeners then return end
  for _, listener in ipairs(am._listeners) do
    if listener._cb then
      local event = {
        getEventCode = function() return cc.EventAssetsManagerEx.EventCode.ALREADY_UP_TO_DATE end,
        getAssetsManagerEx = function() return am end,
        getMessage = function() return "" end,
        getAssetId = function() return "" end,
        getPercent = function() return 100 end,
        getPercentByFile = function() return 100 end,
        getCURLECode = function() return 0 end,
        getHttpCode = function() return 200 end,
      }
      __host_log("[AssetsMgr] firing ALREADY_UP_TO_DATE")
      local ok, err = pcall(listener._cb, event)
      if not ok then
        __host_log("[AssetsMgr Callback Error]", tostring(err))
      end
    end
  end
end

local AssetsManagerExClass = {}
AssetsManagerExClass.__index = AssetsManagerExClass

function AssetsManagerExClass.create(...)
  local args = { ... }
  if args[1] == AssetsManagerExClass or (type(args[1]) == "table" and args[1]._className == "cc.AssetsManagerEx") then
    table.remove(args, 1)
  end
  local manifestUrl, storagePath, maxThread = args[1], args[2], args[3]
  local inst = setmetatable({
    _className = "cc.AssetsManagerEx",
    _manifestUrl = manifestUrl,
    _storagePath = storagePath,
    _maxThread = maxThread,
    _listeners = {}
  }, AssetsManagerExClass)
  return inst
end
AssetsManagerExClass.new = AssetsManagerExClass.create
cc.AssetsManager = AssetsManagerExClass

function AssetsManagerExClass:retain() return self end
function AssetsManagerExClass:release() return self end
function AssetsManagerExClass:getLocalManifest() return setmetatable({}, ManifestClass) end
function AssetsManagerExClass:getState() return 0 end
function AssetsManagerExClass:downloadFailedAssets() return self end
function AssetsManagerExClass:setPackageUrl(url) self._packageUrl = url; return self end
function AssetsManagerExClass:preDownloadManifest() return self:checkUpdate() end

function AssetsManagerExClass:checkUpdate()
  local sched_id
  sched_id = scheduler_add(function()
    scheduler_remove(sched_id)
    trigger_assets_manager_callback(self)
  end, 0, false)
  return self
end

function AssetsManagerExClass:update()
  local sched_id
  sched_id = scheduler_add(function()
    scheduler_remove(sched_id)
    trigger_assets_manager_callback(self)
  end, 0, false)
  return self
end

cc.AssetsManagerEx = AssetsManagerExClass

local EventListenerAssetsManagerExClass = {}
EventListenerAssetsManagerExClass.__index = EventListenerAssetsManagerExClass

function EventListenerAssetsManagerExClass.create(...)
  local args = { ... }
  if args[1] == EventListenerAssetsManagerExClass or (type(args[1]) == "table" and (args[1]._className == "cc.EventListenerAssetsManagerEx" or args[1] == EventListenerAssetsManagerExClass)) then
    table.remove(args, 1)
  end
  local am_or_cls, maybe_am, maybe_cb = args[1], args[2], args[3]
  local am, cb
  if type(am_or_cls) == "table" and (am_or_cls._manifestUrl ~= nil or am_or_cls._storagePath ~= nil or am_or_cls._listeners ~= nil) then
    am = am_or_cls
    cb = maybe_am
  else
    am = maybe_am
    cb = maybe_cb
  end

  local inst = setmetatable({
    _className = "cc.EventListenerAssetsManagerEx",
    _am = am,
    _cb = cb
  }, EventListenerAssetsManagerExClass)

  if am and am._listeners then
    table.insert(am._listeners, inst)
  end

  return inst
end

cc.EventListenerAssetsManagerEx = EventListenerAssetsManagerExClass
cc.EventListenerAssetsManagerEx.create = EventListenerAssetsManagerExClass.create

function EventListenerAssetsManagerExClass:retain() return self end
function EventListenerAssetsManagerExClass:release() return self end
function EventListenerAssetsManagerExClass:clone() return self end
function EventListenerAssetsManagerExClass:checkAvailable() return true end
function EventListenerAssetsManagerExClass:isEnabled() return true end
function EventListenerAssetsManagerExClass:setEnabled(b) end

local EventDispatcher = {}
EventDispatcher.__index = EventDispatcher

function EventDispatcher:addEventListenerWithFixedPriority(listener, priority)
  if type(listener) == "table" then
    listener._priority = priority or 0
  end
  self._listeners = self._listeners or {}
  table.insert(self._listeners, listener)
  return listener
end

function EventDispatcher:addEventListenerWithSceneGraphPriority(listener, node)
  if type(node) == "table" then
    if type(listener) == "table" then listener._target = node end
    node._eventListeners = node._eventListeners or {}
    table.insert(node._eventListeners, listener)
    node._hasTouchListener = true
    node._interactive = true
    mark_node_dirty(node)
  end
  return listener
end

function EventDispatcher:removeEventListener(listener)
  if not listener then return end
  if self._listeners then
    for i, l in ipairs(self._listeners) do
      if l == listener then
        table.remove(self._listeners, i)
        break
      end
    end
  end
  if type(listener) == "table" and listener._target then
    local target = listener._target
    if target._eventListeners then
      for i, l in ipairs(target._eventListeners) do
        if l == listener then
          table.remove(target._eventListeners, i)
          break
        end
      end
      if #target._eventListeners == 0 then
        target._hasTouchListener = false
      end
      mark_node_dirty(target)
    end
  end
end

function EventDispatcher:removeEventListenersForTarget(target, recursive)
  if type(target) ~= "table" then return end
  clear_node_listeners(target, recursive == true)
  if self._listeners then
    for i = #self._listeners, 1, -1 do
      if self._listeners[i]._target == target then
        table.remove(self._listeners, i)
      end
    end
  end
end

function EventDispatcher:removeCustomEventListeners(name)
  if not self._listeners then return end
  for i = #self._listeners, 1, -1 do
    if self._listeners[i]._eventName == name then
      table.remove(self._listeners, i)
    end
  end
end

local function set_listeners_paused(target, paused, recursive)
  if type(target) ~= "table" then return end
  rawset(target, "_listenersPaused", paused)
  if recursive and type(target._children) == "table" then
    for _, child in ipairs(target._children) do
      set_listeners_paused(child, paused, true)
    end
  end
end
function EventDispatcher:addCustomEventListener(name, cb)
  local listener = {
    _eventName = tostring(name or ""),
    _cb = cb,
    _enabled = true,
    setEnabled = function(s, b) s._enabled = (b ~= false) end,
    isEnabled = function(s) return s._enabled ~= false end,
  }
  self:addEventListenerWithFixedPriority(listener, 1)
  return listener
end
function EventDispatcher:pauseEventListenersForTarget(target, recursive)
  set_listeners_paused(target, true, recursive == true)
end
function EventDispatcher:resumeEventListenersForTarget(target, recursive)
  set_listeners_paused(target, false, recursive == true)
end
function EventDispatcher:dispatchEvent(event)
  if type(event) ~= "table" or not self._listeners or self._enabled == false then return end
  local name = (type(event.getEventName) == "function" and event:getEventName()) or event._eventName or event.name
  if not name then return end
  local snap = {}
  for i = 1, #self._listeners do snap[i] = self._listeners[i] end
  for _, l in ipairs(snap) do
    if type(l) == "table" and l._enabled ~= false and l._eventName == name and type(l._cb) == "function" then
      local ok, err = pcall(l._cb, event)
      if not ok then __host_log("[CustomEvent Error]", tostring(err)) end
    end
  end
end
function EventDispatcher:dispatchCustomEvent(name, data)
  local ev = {
    _eventName = tostring(name or ""),
    _userData = data,
    getEventName = function(s) return s._eventName end,
    getUserData = function(s) return s._userData end,
  }
  self:dispatchEvent(ev)
end
function EventDispatcher:setEnabled(b) self._enabled = (b ~= false) end
function EventDispatcher:isEnabled() return self._enabled ~= false end

local __singleton_event_dispatcher = setmetatable({}, EventDispatcher)
__cleanup_dispatcher_hook = function(node)
  __singleton_event_dispatcher:removeEventListenersForTarget(node, false)
  local prev = director_inst._eventDispatcher
  if prev and prev ~= __singleton_event_dispatcher and type(prev.removeEventListenersForTarget) == "function" then
    prev:removeEventListenersForTarget(node, false)
  end
end
local function get_singleton_dispatcher(self)
  local d = type(self) == "table" and rawget(self, "_eventDispatcher") or nil
  if not d then
    d = __singleton_event_dispatcher
    if type(self) == "table" then rawset(self, "_eventDispatcher", d) end
  end
  return d
end
director_inst.getEventDispatcher = get_singleton_dispatcher
if cc.Director then cc.Director.getEventDispatcher = get_singleton_dispatcher end
NodeMethods.getEventDispatcher = get_singleton_dispatcher
cc.EventDispatcher = EventDispatcher


local function round25_scroll_info(node)
  if not node or not (rawget(node, "_clipping") or rawget(node, "_clippingEnabled")) then return end
  local base = rawget(node, "_className")
  if base == "ccui.PageView" then
    local mask = (rawget(node, "_touchEnabled") == false) and 0 or 2
    return node, "pageview", mask
  end
  if base == "cc.TableView" then
    local mask = ({ [0] = 2, [1] = 1, [2] = 3 })[node._tableDirection] or 0
    if rawget(node, "_touchEnabled") == false then mask = 0 end
    return node._tableContainer, "table", mask
  end
  if base == "cc.ScrollView" then
    local mask = ({ [0] = 2, [1] = 1, [2] = 3 })[node._scrollDirection] or 1
    if rawget(node, "_touchEnabled") == false then mask = 0 end
    return node._innerContainer, "extscroll", mask
  end
  if base ~= "ccui.ScrollView" and base ~= "ccui.ListView" then return end
  local slider = rawget(node, "mContainerNode")
  if slider and (rawget(node, "__cname") == "SliderTableView" or
      (type(node.checkNewPos) == "function" and type(node.setContainerPos) == "function")) then
    local mask = node.mIsVertical and 1 or 2
    if not node.mTouchEnabled then mask = 0 end
    return slider, "slider", mask
  end
  local dir = rawget(node, "_direction")
  local mask = tonumber(dir) or ({ none = 0, vertical = 1, horizontal = 2, both = 3 })[dir] or 1
  if rawget(node, "_touchEnabled") == false then mask = 0 end
  return node._innerContainer, base == "ccui.ListView" and "list" or "scroll", mask
end

local function round25_slider_overflow(node)
  local items = node.mItemInfos or {}
  if node.mSelItemOnMiddle then return #items > 1 end
  local last = items[#items]
  if not last then return false end
  if node.mIsVertical then return -last.pos.y > node.mHeight end
  return last.pos.x + last.width > node.mWidth
end

local function round25_scroll_node(id)
  local node = __node_registry[tonumber(id)]
  local ancestor = node
  while ancestor do
    if rawget(ancestor, "_v") == false or rawget(ancestor, "_o") == 0 then return end
    if ancestor == running_scene then return node end
    ancestor = rawget(ancestor, "_parent")
  end
end

local function round25_position_result(inner, beforeX, beforeY)
  local x, y = inner:getPosition()
  if x ~= beforeX or y ~= beforeY then
    return safe_json_encode({ id = inner._nodeId, x = x, y = y })
  end
end

function __host_scroll_by(id, dx, dy)
  if not round25_finite(dx) or not round25_finite(dy) then return end
  local node = round25_scroll_node(id)
  local inner, kind, mask = round25_scroll_info(node)
  if not inner or mask == 0 then return end
  local x, y = inner:getPosition()
  if mask == 1 then dx = 0 elseif mask == 2 then dy = 0 end
  if kind == "pageview" then
    local pages = rawget(node, "_pages") or {}
    if #pages <= 1 then return end
    local curZero = tonumber(rawget(node, "_currentPageIndex")) or 0
    local curPage = pages[curZero + 1]
    if not curPage then return end
    local px, py = curPage:getPosition()
    local w = tonumber(rawget(node, "_w")) or 400
    local drag = round25_clamp((node._round46PageDragX or 0) + dx, -w * 0.65, w * 0.65)
    node._round46PageDragX = drag
    if curPage._pvBaseX == nil then curPage._pvBaseX = px end
    local newX = curPage._pvBaseX + drag
    curPage:setPosition(newX, py)
    return safe_json_encode({ id = curPage._nodeId, x = newX, y = py })
  elseif kind == "slider" then
    if not round25_slider_overflow(node) then return end
    if node.mSelItemOnMiddle then
      local first = node.mItemInfos[1]
      local last = node.mItemInfos[#node.mItemInfos]
      if node.mIsVertical then
        local center = node.mHeight / 2
        local low = math.abs(first.pos.y) - first.height / 2 + center
        local high = math.abs(last.pos.y) - last.height / 2 + center
        dy = round25_clamp(y + dy, low, high) - y
      else
        local center = node.mWidth / 2
        local low = -last.pos.x + center - last.width / 2
        local high = -first.pos.x + center - first.width / 2
        dx = round25_clamp(x + dx, low, high) - x
      end
      node:setContainerPos({ x = x + dx, y = y + dy }, false, false)
      local newX, newY = inner:getPosition()
      node._round25SliderX = (node._round25SliderX or 0) + newX - x
      node._round25SliderY = (node._round25SliderY or 0) + newY - y
    else
      node:setContainerPos({ x = x + dx, y = y + dy }, false, true)
    end
  elseif kind == "extscroll" then
    local minX, minY = round25_bounds(node, inner)
    local nx = (mask >= 2 and minX < 0) and round25_clamp(x + dx, minX, 0) or x
    local ny = (mask % 2 == 1 and minY < 0) and round25_clamp(y + dy, minY, 0) or y
    inner:setPosition(nx, ny)
  else
    local minX, minY = round25_bounds(node, inner)
    inner:setPosition(mask >= 2 and round25_clamp(x + dx, minX, 0) or x,
      mask % 2 == 1 and round25_clamp(y + dy, minY, 0) or y)
  end
  return round25_position_result(inner, x, y)
end

function __host_slider_release(id)
  local node = round25_scroll_node(id)
  local inner, kind, mask = round25_scroll_info(node)
  if not inner or (kind ~= "slider" and kind ~= "pageview") then return end
  if kind == "pageview" then
    local pages = rawget(node, "_pages") or {}
    local curZero = tonumber(rawget(node, "_currentPageIndex")) or 0
    local curPage = pages[curZero + 1]
    local drag = node._round46PageDragX or 0
    local shifted
    if curPage and curPage._pvBaseX ~= nil then
      local baseX, py = curPage._pvBaseX, select(2, curPage:getPosition())
      curPage:setPosition(baseX, py)
      curPage._pvBaseX = nil
      shifted = { id = curPage._nodeId, x = baseX, y = py }
    end
    node._round46PageDragX = nil
    local threshold = math.min(50, (tonumber(rawget(node, "_w")) or 400) * 0.12)
    if drag <= -threshold and curZero + 1 < #pages then node:scrollToPage(curZero + 1, true)
    elseif drag >= threshold and curZero > 0 then node:scrollToPage(curZero - 1, true) end
    if shifted then return safe_json_encode(shifted) end
    return
  end
  node.mTouchEnd = true
  local dx, dy = node._round25SliderX or 0, node._round25SliderY or 0
  node._round25SliderX, node._round25SliderY = nil, nil
  if mask == 0 or not node.mSelItemOnMiddle or not round25_slider_overflow(node) then return end
  local x, y = inner:getPosition()
  node:calculateSelectIndex(dx, dy)
  node:setContainerPos({ x = x, y = y }, false, true)
  return round25_position_result(inner, x, y)
end

function __host_pageview_step(id, delta)
  local node = round25_scroll_node(id)
  local _, kind, mask = round25_scroll_info(node)
  if not node or kind ~= "pageview" then return end
  local pages = rawget(node, "_pages") or {}
  local curZero = tonumber(rawget(node, "_currentPageIndex")) or 0
  local step = tonumber(delta) or 0
  if #pages > 1 and mask ~= 0 and step ~= 0 then
    local target = math.max(0, math.min(#pages - 1, curZero + (step > 0 and 1 or -1)))
    if target ~= curZero then node:scrollToPage(target, true); return safe_json_encode({ page = target }) end
  end
end

function __host_dispatch_touch(nodeId, phaseNum, x, y)
  local node = __node_registry[tonumber(nodeId)]
  if not node then return false end
  phaseNum = tonumber(phaseNum) or 0
  if phaseNum == 2 and not rawget(node, "_hasActiveTouchBegan") then
    __host_dispatch_touch(nodeId, 0, x, y)
  end
  if phaseNum == 0 then rawset(node, "_hasActiveTouchBegan", true) end

  local pt = point(x, y)
  local prevPt = (phaseNum == 0) and pt or (node._touchMove or node._touchBegan or pt)
  if phaseNum == 0 then
    node._touchBegan = pt
    node._touchMove = pt
  elseif phaseNum == 1 then
    node._touchMove = pt
  elseif phaseNum == 2 then
    node._touchEnd = pt
  end

  local touch = {
    getLocation = function() return point(x, y) end,
    getStartLocation = function() return node._touchBegan or point(x, y) end,
    getPreviousLocation = function() return point(prevPt.x, prevPt.y) end,
    getDelta = function() return point(x - prevPt.x, y - prevPt.y) end,
    getId = function() return 0 end,
  }
  local event = {
    getCurrentTarget = function() return node end
  }

  local handler_key = nil
  if phaseNum == 0 then handler_key = cc.Handler.EVENT_TOUCH_BEGAN
  elseif phaseNum == 1 then handler_key = cc.Handler.EVENT_TOUCH_MOVED
  elseif phaseNum == 2 then handler_key = cc.Handler.EVENT_TOUCH_ENDED
  elseif phaseNum == 3 then handler_key = cc.Handler.EVENT_TOUCH_CANCELLED
  end

  local swallowed = false
  local handled = false

  if phaseNum == 0 then
    node._claimedTouchListeners = {}
    if rawget(node, "_eventListeners") then
      for _, listener in ipairs(node._eventListeners) do
        if type(listener) == "table" then
          local cb = (handler_key and listener[handler_key]) or listener[phaseNum]
          local res = false
          if type(cb) == "function" then
            local ok, ret = pcall(cb, touch, event)
            if not ok then
              __host_log("[Touch Listener Error]", tostring(ret), debug and debug.traceback and debug.traceback() or "")
            elseif ret then
              res = true
            end
          end
          if res then
            table.insert(node._claimedTouchListeners, listener)
            handled = true
            if listener.swallow == true then swallowed = true end
          end
        end
      end
    end
    local fn = node._touchFn
    if fn then
      handled = true
      swallowed = true
      local ok, err = pcall(fn, node, 0)
      if not ok then
        __host_log("[Touch Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
      end
    end
    if node._clickFn or node._tapFn then
      handled = true
      swallowed = true
    end
    return swallowed
  else
    local listeners = node._claimedTouchListeners
    if (not listeners or #listeners == 0) and phaseNum == 2 then
      listeners = node._eventListeners
    end
    if listeners then
      for _, listener in ipairs(listeners) do
        if type(listener) == "table" then
          local cb = (handler_key and listener[handler_key]) or listener[phaseNum]
          if type(cb) == "function" then
            handled = true
            local ok, err = pcall(cb, touch, event)
            if not ok then
              __host_log("[Touch Listener Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
            end
          end
        end
      end
    end
    local fn = node._touchFn
    if fn then
      handled = true
      local ok, err = pcall(fn, node, phaseNum)
      if not ok then
        __host_log("[Touch Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
      end
    end

    if phaseNum == 2 then
      if node._interactive or node._touchFn or node._clickFn or node._tapFn then
        __host_log("[Touch Dispatched]", rawget(node, "_nodeId"), rawget(node, "_className"), rawget(node, "_texture"))
      end
      if node._clickFn then
        handled = true
        local ok, err = pcall(node._clickFn, node)
        if not ok then
          __host_log("[Click Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
        end
      end
      if node._tapFn then
        handled = true
        local ok, err = pcall(node._tapFn, node)
        if not ok then
          __host_log("[Tap Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
        end
      end
    end
    if phaseNum == 2 or phaseNum == 3 then
      node._claimedTouchListeners = nil
      rawset(node, "_hasActiveTouchBegan", false)
    end
    return handled
  end
end

local __active_pointer_sessions = {}

local function pointer_node_order(node)
  local cname = rawget(node, "__cname") or rawget(node, "_className") or ""
  if cname == "BattleDropLayer" then return 9007199254740991 end
  local path = rawget(node, "_skelPath")
  if type(path) == "string" and path:lower():match("[^/\\]+$") == "effect_ui_dengjikaifang.skel" then
    return -1
  end
  return tonumber(rawget(node, "_z")) or 0
end

local function pointer_sorted_children(node)
  local raw = rawget(node, "_children")
  if type(raw) ~= "table" or #raw == 0 then return nil end
  local list = {}
  for i = 1, #raw do
    local c = raw[i]
    if type(c) == "table" then
      list[#list + 1] = { node = c, z = pointer_node_order(c), idx = i }
    end
  end
  table.sort(list, function(a, b)
    if a.z ~= b.z then return a.z < b.z end
    return a.idx < b.idx
  end)
  return list
end

local function pointer_point_in_widget(node, x, y)
  if rawget(node, "_touchEnabled") == false or rawget(node, "_enabled") == false then
    return false
  end
  local cur = node
  while type(cur) == "table" do
    if rawget(cur, "_v") == false or rawget(cur, "_o") == 0 then
      return false
    end
    local sx = tonumber(rawget(cur, "_sx"))
    local sy = tonumber(rawget(cur, "_sy"))
    if (sx ~= nil and math.abs(sx) < 1e-6) or (sy ~= nil and math.abs(sy) < 1e-6) then
      return false
    end
    cur = rawget(cur, "_parent")
  end
  local size = node:getContentSize()
  local w = tonumber(size and size.width) or 0
  local h = tonumber(size and size.height) or 0
  if w <= 0 or h <= 0 then
    local tex = rawget(node, "_texture")
    if tex then
      local tw, th = image_size(tex)
      if tw and th then
        if w <= 0 then w = tw end
        if h <= 0 then h = th end
      end
    end
  end
  if w <= 0 then w = tonumber(rawget(node, "_dimW")) or 60 end
  if h <= 0 then h = tonumber(rawget(node, "_dimH")) or 40 end
  local lp = node:convertToNodeSpace(point(x, y))
  return lp.x >= 0 and lp.x <= w and lp.y >= 0 and lp.y <= h
end

local function pointer_clipped_by_ancestor(node, x, y)
  local cur = rawget(node, "_parent")
  while cur do
    if rawget(cur, "_clipping") or rawget(cur, "_clippingEnabled") then
      local rect = rawget(cur, "_clipRect")
      local size = cur:getContentSize()
      local cw = tonumber(rect and rect.width) or tonumber(size and size.width) or 0
      local ch = tonumber(rect and rect.height) or tonumber(size and size.height) or 0
      local cx = tonumber(rect and rect.x) or 0
      local cy = tonumber(rect and rect.y) or 0
      if cw > 0 and ch > 0 then
        local lp = cur:convertToNodeSpace(point(x, y))
        if lp.x < cx or lp.x > cx + cw or lp.y < cy or lp.y > cy + ch then
          return true
        end
      end
    elseif rawget(cur, "_className") == "cc.ClippingNode" and rawget(cur, "_inverted") ~= true then
      local stencil = rawget(cur, "_stencil")
      if type(stencil) == "table" then
        local ssx = tonumber(rawget(stencil, "_sx"))
        local ssy = tonumber(rawget(stencil, "_sy"))
        if (ssx ~= nil and math.abs(ssx) < 1e-6) or (ssy ~= nil and math.abs(ssy) < 1e-6) then
          return true
        end
        local size = stencil:getContentSize()
        local sw = tonumber(size and size.width) or 0
        local sh = tonumber(size and size.height) or 0
        if sw > 0 and sh > 0 then
          local lp = stencil:convertToNodeSpace(point(x, y))
          if lp.x < 0 or lp.x > sw or lp.y < 0 or lp.y > sh then
            return true
          end
        end
      end
    end
    cur = rawget(cur, "_parent")
  end
  return false
end

local function make_pointer_touch(pointerId, curPt, startPt, prevPt)
  return {
    getLocation = function() return point(curPt.x, curPt.y) end,
    getStartLocation = function() return point(startPt.x, startPt.y) end,
    getPreviousLocation = function() return point(prevPt.x, prevPt.y) end,
    getDelta = function() return point(curPt.x - prevPt.x, curPt.y - prevPt.y) end,
    getId = function() return pointerId end,
  }
end

function __host_dispatch_pointer(pointerId, phaseNum, x, y)
  pointerId = tonumber(pointerId) or 0
  phaseNum = tonumber(phaseNum) or 0
  x = tonumber(x) or 0
  y = tonumber(y) or 0
  local curPt = point(x, y)

  local handler_key = nil
  local script_phase = "began"
  if phaseNum == 0 then handler_key = cc.Handler.EVENT_TOUCH_BEGAN; script_phase = "began"
  elseif phaseNum == 1 then handler_key = cc.Handler.EVENT_TOUCH_MOVED; script_phase = "moved"
  elseif phaseNum == 2 then handler_key = cc.Handler.EVENT_TOUCH_ENDED; script_phase = "ended"
  elseif phaseNum == 3 then handler_key = cc.Handler.EVENT_TOUCH_CANCELLED; script_phase = "canceled"
  end

  if phaseNum == 0 then
    if not running_scene then return false end
    local session = {
      id = pointerId,
      start = curPt,
      prev = curPt,
      cur = curPt,
      claimed = {},
    }
    __active_pointer_sessions[pointerId] = session
    local touch = make_pointer_touch(pointerId, curPt, curPt, curPt)

    local function visit(node)
      if type(node) ~= "table" then return false end
      if rawget(node, "_destroyed") or rawget(node, "_isDestroyed") == true or rawget(node, "_isCleanedUp") == true then return false end
      if rawget(node, "_v") == false or rawget(node, "_o") == 0 then return false end

      local children = pointer_sorted_children(node)
      if children then
        for i = #children, 1, -1 do
          if children[i].z >= 0 then
            if visit(children[i].node) then return true end
          end
        end
      end

      if rawget(node, "_listenersPaused") ~= true then
        local listeners = rawget(node, "_eventListeners")
        if type(listeners) == "table" and #listeners > 0 then
          local snapshot = {}
          for i = 1, #listeners do snapshot[i] = listeners[i] end
          for i = #snapshot, 1, -1 do
            local listener = snapshot[i]
            if type(listener) == "table" and listener._enabled ~= false then
              local cb = (handler_key and listener[handler_key]) or listener[0]
              if type(cb) == "function" then
                local stopped = false
                local event = {
                  getCurrentTarget = function() return node end,
                  stopPropagation = function() stopped = true end,
                }
                local ok, ret = pcall(cb, touch, event)
                if not ok then
                  __host_log("[Touch Listener Error]", tostring(ret), debug and debug.traceback and debug.traceback() or "")
                elseif ret then
                  session.claimed[#session.claimed + 1] = {
                    kind = "listener", node = node, listener = listener,
                  }
                  if listener.swallow == true or stopped then
                    return true
                  end
                end
              end
            end
          end
        end

        local scriptFn = rawget(node, "_scriptTouchFn")
        if type(scriptFn) == "function" and rawget(node, "_touchEnabled") ~= false then
          local ok, ret = pcall(scriptFn, "began", x, y)
          if not ok then
            __host_log("[Script Touch Error]", tostring(ret), debug and debug.traceback and debug.traceback() or "")
          elseif ret then
            session.claimed[#session.claimed + 1] = {
              kind = "script", node = node, fn = scriptFn,
            }
            if rawget(node, "_scriptTouchSwallow") == true then
              return true
            end
          end
        end

        local hasWidgetCb = rawget(node, "_touchFn") or rawget(node, "_clickFn") or rawget(node, "_tapFn")
          or (rawget(node, "_className") == "ccui.CheckBox" and rawget(node, "_eventFn"))
        if hasWidgetCb and not pointer_clipped_by_ancestor(node, x, y) and pointer_point_in_widget(node, x, y) then
          node._touchBegan = curPt
          node._touchMove = curPt
          session.claimed[#session.claimed + 1] = {
            kind = "widget", node = node,
          }
          local fn = rawget(node, "_touchFn")
          if type(fn) == "function" then
            local ok, err = pcall(fn, node, 0)
            if not ok then
              __host_log("[Touch Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
            end
          end
          return true
        end

        local listFn = rawget(node, "_eventFn")
        if rawget(node, "_className") == "ccui.ListView" and type(listFn) == "function"
            and rawget(node, "_touchEnabled") ~= false
            and not pointer_clipped_by_ancestor(node, x, y)
            and pointer_point_in_widget(node, x, y) then
          local items = node:getItems()
          local hitIdx0 = nil
          for idx, item in ipairs(items) do
            if type(item) == "table" and rawget(item, "_v") ~= false and rawget(item, "_o") ~= 0 then
              local origTouch = rawget(item, "_touchEnabled")
              local origEnabled = rawget(item, "_enabled")
              rawset(item, "_touchEnabled", true)
              rawset(item, "_enabled", true)
              local inside = pointer_point_in_widget(item, x, y)
              rawset(item, "_touchEnabled", origTouch)
              rawset(item, "_enabled", origEnabled)
              if inside then
                hitIdx0 = idx - 1
                break
              end
            end
          end
          if hitIdx0 ~= nil then
            node._curSelectedIndex = hitIdx0
            session.claimed[#session.claimed + 1] = {
              kind = "listview", node = node, itemIndex = hitIdx0,
            }
            local evStart = (ccui and ccui.ListViewEventType and ccui.ListViewEventType.ONSELECTEDITEM_START) or 0
            local ok, err = pcall(listFn, node, evStart)
            if not ok then
              __host_log("[ListView Event Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
            end
            return true
          end
        end
      end

      if children then
        for i = #children, 1, -1 do
          if children[i].z < 0 then
            if visit(children[i].node) then return true end
          end
        end
      end
      return false
    end

    visit(running_scene)
    if #session.claimed == 0 then
      __active_pointer_sessions[pointerId] = nil
      return false
    end
    return true
  else
    local session = __active_pointer_sessions[pointerId]
    if not session then return false end
    local prevPt = session.cur
    session.prev = prevPt
    session.cur = curPt
    if phaseNum == 2 or phaseNum == 3 then
      __active_pointer_sessions[pointerId] = nil
    end

    local touch = make_pointer_touch(pointerId, curPt, session.start, prevPt)
    local handled = false
    for i = 1, #session.claimed do
      local entry = session.claimed[i]
      local node = entry.node
      if type(node) == "table" and not rawget(node, "_destroyed") and rawget(node, "_isDestroyed") ~= true and rawget(node, "_isCleanedUp") ~= true then
        if entry.kind == "listener" then
          local listener = entry.listener
          local cb = (handler_key and listener[handler_key]) or listener[phaseNum]
          if type(cb) ~= "function" and phaseNum == 3 then
            cb = listener[cc.Handler.EVENT_TOUCH_ENDED]
            script_phase = "ended"
          end
          if type(cb) == "function" then
            handled = true
            local event = { getCurrentTarget = function() return node end }
            local ok, err = pcall(cb, touch, event)
            if not ok then
              __host_log("[Touch Listener Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
            end
          end
        elseif entry.kind == "script" then
          handled = true
          local ok, err = pcall(entry.fn, script_phase, x, y)
          if not ok then
            __host_log("[Script Touch Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
          end
        elseif entry.kind == "widget" then
          if phaseNum == 1 then
            node._touchMove = curPt
          elseif phaseNum == 2 then
            node._touchEnd = curPt
          end
          local fn = rawget(node, "_touchFn")
          if type(fn) == "function" then
            handled = true
            local ok, err = pcall(fn, node, phaseNum)
            if not ok then
              __host_log("[Touch Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
            end
          end
          if phaseNum == 2 then
            local dx = curPt.x - session.start.x
            local dy = curPt.y - session.start.y
            local closeEnough = (dx * dx + dy * dy) < (40 * 40) or pointer_point_in_widget(node, x, y)
            if closeEnough then
              local clickFn = rawget(node, "_clickFn")
              if type(clickFn) == "function" then
                handled = true
                local ok, err = pcall(clickFn, node)
                if not ok then
                  __host_log("[Click Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
                end
              end
              local tapFn = rawget(node, "_tapFn")
              if type(tapFn) == "function" then
                handled = true
                local ok, err = pcall(tapFn, node)
                if not ok then
                  __host_log("[Tap Fn Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
                end
              end
              if rawget(node, "_className") == "ccui.CheckBox" then
                local nextSel = not (node._selected == true)
                node:setSelected(nextSel)
                local cbFn = rawget(node, "_eventFn")
                if type(cbFn) == "function" then
                  handled = true
                  local evType = nextSel and 0 or 1
                  local ok, err = pcall(cbFn, node, evType)
                  if not ok then
                    __host_log("[CheckBox Event Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
                  end
                end
              end
            end
          end
        elseif entry.kind == "listview" then
          if phaseNum == 2 then
            local dx = curPt.x - session.start.x
            local dy = curPt.y - session.start.y
            if (dx * dx + dy * dy) < (40 * 40) then
              node._curSelectedIndex = entry.itemIndex or 0
              local listFn = rawget(node, "_eventFn")
              if type(listFn) == "function" then
                handled = true
                local evEnd = (ccui and ccui.ListViewEventType and ccui.ListViewEventType.ONSELECTEDITEM_END) or 1
                local ok, err = pcall(listFn, node, evEnd)
                if not ok then
                  __host_log("[ListView Event Error]", tostring(err), debug and debug.traceback and debug.traceback() or "")
                end
              end
            end
          end
        end
      end
    end
    return handled
  end
end

function __host_set_editbox_text(nodeId, text, phase)
  local node = __node_registry[tonumber(nodeId)]
  if node and node._isEditBox then
    local nextText = tostring(text or "")
    local changed = (node._text ~= nextText)
    node._text = nextText
    if changed then
      mark_node_dirty(node)
    end
    if node._editBoxFn then
      local events
      if phase == "began" then
        events = {"began"}
      elseif phase == "input" then
        events = {"changed"}
      elseif phase == "commit" then
        events = {"ended", "return"}
      else
        events = {"began", "changed", "ended", "return"}
      end
      for _, eventName in ipairs(events) do
        local ok, err = pcall(node._editBoxFn, eventName, node)
        if not ok then
          __host_log("[EditBox Event Error]", eventName, tostring(err))
        end
      end
    end
  end
end

-- Use the same coverage and ordering rules in both scene graph readers.
local round27_occluded_children
do
  local function class_of(node)
    return rawget(node, "__cname") or rawget(node, "_className") or "Node"
  end

  local function order_of(node)
    if class_of(node) == "BattleDropLayer" then return 9007199254740991 end
    local path = rawget(node, "_skelPath")
    if type(path) == "string" then
      local file = path:lower():match("[^/\\]+$")
      if file == "effect_ui_dengjikaifang.skel" then return -1 end
    end
    local z = tonumber(rawget(node, "_z")) or 0
    return round25_finite(z) and z or 0
  end

  local function number(node, key, default)
    local value = rawget(node, key)
    if value == nil then return default end
    value = tonumber(value)
    return round25_finite(value) and value or nil
  end

  local function geometry(node, parent)
    if rawget(node, "_v") == false or rawget(node, "_isEntered") == false
        or rawget(node, "_destroyed") or rawget(node, "_isDestroyed")
        or rawget(node, "_clipping") or rawget(node, "_clippingEnabled")
        or rawget(node, "_clipRect") or rawget(node, "_stencil")
        or rawget(node, "_mask") or rawget(node, "maskLayer")
        or rawget(node, "_filters") or rawget(node, "_blendFunc")
        or rawget(node, "_isGray") or rawget(node, "_shaderMode") or rawget(node, "_flipX") or rawget(node, "_flipY")
        or rawget(node, "_parallaxRatio") or rawget(node, "_skelPath") or rawget(node, "_drawOps") or rawget(node, "_isParticle")
        or rawget(node, "_text") or rawget(node, "_titleText")
        or number(node, "_r", 0) ~= 0 or number(node, "_rotSkewY", 0) ~= 0
        or number(node, "_rotation3DX", 0) ~= 0 or number(node, "_rotation3DY", 0) ~= 0
        or number(node, "_rendererScaleX", 1) ~= 1
        or number(node, "_rendererScaleY", 1) ~= 1
        or (number(node, "_rendererOpacity", 255) or 0) < 255
        or (((number(node, "_o", 255) or 0) < 255)
            and (rawget(node, "_className") ~= "cc.LayerColor" or rawget(node, "_cascadeOpacity") == true)) then return nil end

    local x, y = number(node, "_x", 0), number(node, "_y", 0)
    local w, h = number(node, "_w", 0), number(node, "_h", 0)
    local ax, ay = number(node, "_ax", 0.5), number(node, "_ay", 0.5)
    local sx, sy = number(node, "_sx", 1), number(node, "_sy", 1)
    if not (x and y and w and h and ax and ay and sx and sy)
        or sx <= 0 or sy <= 0 or w < 0 or h < 0 then return nil end
    if rawget(node, "_ignoreAnchor") == true then ax, ay = 0, 0 end
    if parent then
      x, y = parent.x + (x - parent.childX) * parent.sx,
             parent.y + (y - parent.childY) * parent.sy
      sx, sy = parent.sx * sx, parent.sy * sy
    end
    if not (round25_finite(x) and round25_finite(y)
        and round25_finite(sx) and round25_finite(sy)) then return nil end
    return {
      x = x, y = y, w = w, h = h, ax = ax, ay = ay, sx = sx, sy = sy,
      childX = w > 0 and h > 0 and ax * w or 0,
      childY = w > 0 and h > 0 and ay * h or 0,
    }
  end

  local function is_full_background(node, box)
    local base = rawget(node, "_className")
    local w, h = box.w, box.h
    local color = rawget(node, "_c")
    local alpha = type(color) == "table" and number(color, "a", 255) or
      (color == nil and 255 or nil)
    if not alpha or alpha < 255 then return false end

    local texture = rawget(node, "_texture")
    if base == "cc.LayerColor" or class_of(node) == "cc.LayerColor" then
      w, h = w > 0 and w or 1136, h > 0 and h or 640
    elseif base == "cc.Sprite" or base == "ccui.Scale9Sprite" or base == "cc.Scale9Sprite" then
      if w <= 0 or h <= 0 or type(texture) ~= "string" then return false end
    else
      return false
    end

    local left = box.x - box.ax * w * box.sx
    local bottom = box.y - box.ay * h * box.sy
    if not (left <= 0 and bottom <= 0 and
        left + w * box.sx >= 1136 and bottom + h * box.sy >= 640) then
      return false
    end
    if base == "cc.LayerColor" or class_of(node) == "cc.LayerColor" then return true end
    return __host_round27_ready_background(texture)
  end

  local function has_background(node, parent, moving, depth)
    if moving[node] then return false end
    local box = geometry(node, parent)
    if not box then return false end
    if is_full_background(node, box) then return true end

    -- CommonBgLayer can insert one plain node around its background sprite.
    local base, name = rawget(node, "_className"), class_of(node)
    if depth >= 3 or (depth > 0 and name ~= "CommonBgLayer"
        and base ~= "cc.LayerColor" and base ~= "cc.Layer" and base ~= "cc.Node") then
      return false
    end
    local kids = rawget(node, "_children")
    if type(kids) == "table" then
      for _, kid in ipairs(kids) do
        if type(kid) == "table" and has_background(kid, box, moving, depth + 1) then
          return true
        end
      end
    end
    return false
  end

  local last_occluded_scene = nil
  local last_occluded_rev = -1
  local last_occluded_result = nil

  function round27_occluded_children(scene)
    if class_of(scene) ~= "HomeScene" or round27_transition_depth ~= 0
        or rawget(scene, "_parent") then return nil end
    local current_rev = rawget(scene, "_dirtyRev") or 0
    if last_occluded_scene == scene and last_occluded_rev == current_rev and last_occluded_result ~= nil then
      return last_occluded_result
    end
    local kids = rawget(scene, "_children")
    if type(kids) ~= "table" then return nil end
    local root, moving, occluderIndex, occluderZ
    for index, child in ipairs(kids) do
      if type(child) ~= "table" then return nil end
      local name = class_of(child)
      if rawget(child, "_v") ~= false and
          (name == "MyFormationLayer" or name == "PlayerFormationLayer") then
        local z = order_of(child)
        if not occluderZ or z >= occluderZ then
          if not moving then
            root = geometry(scene)
            if not root then return nil end
            moving = {}
            for _, entry in pairs(actions) do
              -- A paused transition may resume before the next snapshot.
              if entry.node then moving[entry.node] = true end
            end
            if moving[scene] then return nil end
          end
          if has_background(child, root, moving, 0) then
            occluderIndex, occluderZ = index, z
          end
        end
      end
    end
    if not occluderIndex then
      last_occluded_scene = scene
      last_occluded_rev = current_rev
      last_occluded_result = nil
      return nil
    end

    local omitted = {}
    for index, child in ipairs(kids) do
      local z = order_of(child)
      if z < occluderZ or (z == occluderZ and index < occluderIndex) then
        omitted[index] = true
      end
    end
    last_occluded_scene = scene
    last_occluded_rev = current_rev
    last_occluded_result = omitted
    return omitted
  end
end
_G.__host_round27_occluded_children = round27_occluded_children

-- round22 serialize text fields
local serialize
local function round22_serialize_node(node, depth, parallaxParentPos, omitted)
  depth = depth or 0
  if type(node) ~= "table" or depth > 32 then return nil end
  if omitted or rawget(node, "_v") == false then
    local baseClass = rawget(node, "_className") or "Node"
    local zOrder = tonumber(rawget(node, "_z")) or 0
    local orderOfArrival = tonumber(rawget(node, "_orderOfArrival")) or 0
    return {
      nodeId = tonumber(rawget(node, "_nodeId")) or 0,
      className = tostring(rawget(node, "__cname") or baseClass),
      baseClass = tostring(baseClass),
      zOrder = zOrder, localZOrder = zOrder,
      orderOfArrival = orderOfArrival,
      skelPath = rawget(node, "_skelPath") and tostring(rawget(node, "_skelPath")) or nil,
      visible = false, subtreeOmitted = true,
      children = { _isArray = true },
    }
  end
  local c = rawget(node, "_c")
  local color_obj = nil
  if type(c) == "table" then
    color_obj = {
      r = tonumber(c.r) or 255,
      g = tonumber(c.g) or 255,
      b = tonumber(c.b) or 255,
      a = tonumber(c.a) or 255
    }
  end

  local has_touch_listener = rawget(node, "_hasTouchListener") == true
  local is_interactive = rawget(node, "_interactive") == true
    or has_touch_listener
    or rawget(node, "_touchFn") ~= nil
    or rawget(node, "_tapFn") ~= nil
    or rawget(node, "_clickFn") ~= nil

  local children = {}
  rawset(children, "_isArray", true)

  local swallows_touches = false
  local ev_listeners = rawget(node, "_eventListeners")
  if type(ev_listeners) == "table" then
    for _, l in ipairs(ev_listeners) do
      if type(l) == "table" and l.swallow == true then
        swallows_touches = true
        break
      end
    end
  end

  local item = {
    nodeId = tonumber(rawget(node, "_nodeId")) or 0,
    className = tostring(rawget(node, "__cname") or rawget(node, "_className") or "Node"),
    baseClass = tostring(rawget(node, "_className") or "Node"),
    x = tonumber(rawget(node, "_x")) or 0,
    y = tonumber(rawget(node, "_y")) or 0,
    w = tonumber(rawget(node, "_w")) or 0,
    h = tonumber(rawget(node, "_h")) or 0,
    scaleX = tonumber(rawget(node, "_sx")) or 1,
    scaleY = tonumber(rawget(node, "_sy")) or 1,
    rotation = tonumber(rawget(node, "_r")) or 0,
    opacity = tonumber(rawget(node, "_o")) or 255,
    rotationSkewY = tonumber(rawget(node, "_rotSkewY")) or 0,
    timeScale = tonumber(rawget(node, "_timeScale")) or 1,
    inverted = rawget(node, "_inverted") == true,
    cascadeOpacity = rawget(node, "_cascadeOpacity") == true,
    hasTouchListener = has_touch_listener,
    hasButtonCallback = rawget(node, "_touchFn") ~= nil or rawget(node, "_tapFn") ~= nil or rawget(node, "_clickFn") ~= nil,
    swallowsTouches = swallows_touches,
    visible = rawget(node, "_v") ~= false,
    zOrder = tonumber(rawget(node, "_z")) or 0,
    localZOrder = tonumber(rawget(node, "_z")) or 0,
    orderOfArrival = tonumber(rawget(node, "_orderOfArrival")) or 0,
    anchorX = tonumber(rawget(node, "_ax")) or 0.5,
    anchorY = tonumber(rawget(node, "_ay")) or 0.5,
    ignoreAnchor = rawget(node, "_ignoreAnchor") == true,
    clipping = rawget(node, "_clipping") == true or rawget(node, "_clippingEnabled") == true,
    gray = rawget(node, "_isGray") == true or rawget(node, "_shaderMode") == "gray",
    shaderMode = rawget(node, "_shaderMode"),
    blendMode = rawget(node, "_blendMode"),
    color = color_obj,
    texture = rawget(node, "_texture") and tostring(rawget(node, "_texture")) or nil,
    bgImage = rawget(node, "_bgImage") and tostring(rawget(node, "_bgImage")) or nil,
    flipX = rawget(node, "_flipX") == true,
    flipY = rawget(node, "_flipY") == true,
    percent = rawget(node, "_percent") and tonumber(rawget(node, "_percent")) or nil,
    progressType = rawget(node, "_progressType") and tonumber(rawget(node, "_progressType")) or nil,
    reverseDirection = rawget(node, "_reverseDirection") == true,
    text = rawget(node, "_text") and tostring(rawget(node, "_text")) or nil,
    titleText = rawget(node, "_titleText") and tostring(rawget(node, "_titleText")) or nil,
    fontSize = rawget(node, "_fontSize") and tonumber(rawget(node, "_fontSize")) or nil,
    skelPath = rawget(node, "_skelPath") and tostring(rawget(node, "_skelPath")) or nil,
    atlasPath = rawget(node, "_atlasPath") and tostring(rawget(node, "_atlasPath")) or nil,
    anim = rawget(node, "_curAnim") and tostring(rawget(node, "_curAnim")) or nil,
    interactive = is_interactive,
    isEditBox = rawget(node, "_isEditBox") == true,
    placeholder = rawget(node, "_placeholder") and tostring(rawget(node, "_placeholder")) or nil,
    inputFlag = rawget(node, "_inputFlag") and tonumber(rawget(node, "_inputFlag")) or nil,
    inputMode = rawget(node, "_inputMode") and tonumber(rawget(node, "_inputMode")) or nil,
    maxLength = rawget(node, "_maxLength") and tonumber(rawget(node, "_maxLength")) or nil,
    hAlign = rawget(node, "_hAlign") and tonumber(rawget(node, "_hAlign")) or nil,
    children = children
  }

  if item.baseClass == "ccui.ListView" then
    item.clipping = rawget(node, "_clipping") ~= false
  end
  if rawget(node, "mTitleLabel") then item.titleText = nil end
  if item.baseClass == "ccui.RichText" and rawget(node, "_richRuns") then
    item.richSummary = rawget(node, "_richSummary")
    item.text, item.titleText, item.string = nil, nil, nil
  end
  item.rendererScaleX = tonumber(rawget(node, "_rendererScaleX"))
  item.rendererScaleY = tonumber(rawget(node, "_rendererScaleY"))
  item.rendererOpacity = tonumber(rawget(node, "_rendererOpacity"))
  local capInsets = rawget(node, "_capInsets")
  if type(capInsets) == "table" and (tonumber(capInsets.width) or 0) > 0 and (tonumber(capInsets.height) or 0) > 0 then
    item.capInsets = {
      x = tonumber(capInsets.x) or 0,
      y = tonumber(capInsets.y) or 0,
      width = tonumber(capInsets.width) or 0,
      height = tonumber(capInsets.height) or 0,
    }
  end
  local texRect = rawget(node, "_textureRect")
  if type(texRect) == "table" then
    item.textureRect = {
      x = tonumber(texRect.x) or 0,
      y = tonumber(texRect.y) or 0,
      width = tonumber(texRect.width) or 0,
      height = tonumber(texRect.height) or 0,
    }
  end
  if item.skelPath or item.baseClass == "sp.SkeletonAnimation" then
    item.loop = rawget(node, "_loop") == true
    item.skin = rawget(node, "_skin")
    item.spineRevision = rawget(node, "_spineRevision")
    item.animTime = rawget(node, "_animTime")
    item.setupPoseRev = rawget(node, "_spineSetupPoseRev")
    item.setupPoseMode = rawget(node, "_spineSetupPoseMode")
    local attTex = rawget(node, "_attachmentTextures")
    if type(attTex) == "table" and next(attTex) ~= nil then
      local copy = {}
      for k, v in pairs(attTex) do copy[tostring(k)] = tostring(v) end
      item.attachmentTextures = copy
    end
    local mixes = rawget(node, "_mixes")
    if type(mixes) == "table" and next(mixes) ~= nil then
      local copy = {}
      for k, v in pairs(mixes) do copy[tostring(k)] = tonumber(v) or 0 end
      item.mixes = copy
    end
  end
  item.fontName = rawget(node, "_fontName")
  item.outlineColor = round25_color(rawget(node, "_outlineColor"))
  item.outlineSize = tonumber(rawget(node, "_outlineSize"))
  item.shadowColor = round25_color(rawget(node, "_shadowColor"))
  item.shadowOffset = rawget(node, "_shadowOffset")
  item.shadowBlur = tonumber(rawget(node, "_shadowBlur"))
  local drawOps = rawget(node, "_drawOps")
  if type(drawOps) == "table" then
    item.drawRev = tonumber(rawget(node, "_drawRev")) or 0
    item.drawOps = drawOps
  end
  if rawget(node, "_isParticle") == true then
    item.isParticle = true
    item.particleRev = tonumber(rawget(node, "_particleRev")) or 0
    item.particle = {
      active = rawget(node, "_particleActive") ~= false,
      resetCount = tonumber(rawget(node, "_particleResetCount")) or 0,
      plist = rawget(node, "_particlePlist"),
      preset = rawget(node, "_particlePreset"),
      texture = rawget(node, "_particleTex"),
      blendAdditive = rawget(node, "_blendAdditive"),
      autoRemoveOnFinish = rawget(node, "_autoRemoveOnFinish"),
      totalParticles = rawget(node, "_totalParticles"),
      emissionRate = rawget(node, "_emissionRate"),
      duration = rawget(node, "_duration"),
      emitterMode = rawget(node, "_emitterMode"),
      positionType = rawget(node, "_positionType"),
      sourcePos = rawget(node, "_sourcePos"),
      posVar = rawget(node, "_posVar"),
      gravity = rawget(node, "_gravity"),
      speed = rawget(node, "_speed"),
      speedVar = rawget(node, "_speedVar"),
      radialAccel = rawget(node, "_radialAccel"),
      radialAccelVar = rawget(node, "_radialAccelVar"),
      tangentialAccel = rawget(node, "_tangentialAccel"),
      tangentialAccelVar = rawget(node, "_tangentialAccelVar"),
      angle = rawget(node, "_angle"),
      angleVar = rawget(node, "_angleVar"),
      startSpin = rawget(node, "_startSpin"),
      startSpinVar = rawget(node, "_startSpinVar"),
      endSpin = rawget(node, "_endSpin"),
      endSpinVar = rawget(node, "_endSpinVar"),
      life = rawget(node, "_life"),
      lifeVar = rawget(node, "_lifeVar"),
      startSize = rawget(node, "_startSize"),
      startSizeVar = rawget(node, "_startSizeVar"),
      endSize = rawget(node, "_endSize"),
      endSizeVar = rawget(node, "_endSizeVar"),
      startColor = rawget(node, "_startColor"),
      startColorVar = rawget(node, "_startColorVar"),
      endColor = rawget(node, "_endColor"),
      endColorVar = rawget(node, "_endColorVar"),
      startRadius = rawget(node, "_startRadius"),
      startRadiusVar = rawget(node, "_startRadiusVar"),
      endRadius = rawget(node, "_endRadius"),
      endRadiusVar = rawget(node, "_endRadiusVar"),
      rotatePerSecond = rawget(node, "_rotatePerSecond"),
      rotatePerSecondVar = rawget(node, "_rotatePerSecondVar"),
    }
  end
  local cmf = rawget(node, "_charMapFile")
  if type(cmf) == "string" and cmf ~= "" then
    item.charMapFile = cmf
    item.charMapW = tonumber(rawget(node, "_charMapW"))
    item.charMapH = tonumber(rawget(node, "_charMapH"))
    item.charMapStart = tonumber(rawget(node, "_charMapStart")) or 48
  end
  local inner, kind, mask = round25_scroll_info(node)
  if inner then
    item.scrollKind, item.scrollAxisMask, item.scrollContainerId = kind, mask, inner._nodeId
    if kind == "slider" then item.scrollOverflow = round25_slider_overflow(node)
  elseif kind == "pageview" then item.scrollOverflow = #(rawget(node, "_pages") or {}) > 1 end
  end

  local barChangeRate = rawget(node, "_barChangeRate")
  if type(barChangeRate) == "table" then
    item.barChangeRateX = tonumber(rawget(barChangeRate, "x"))
    item.barChangeRateY = tonumber(rawget(barChangeRate, "y"))
  end
  local midpoint = rawget(node, "_midpoint")
  if type(midpoint) == "table" then
    item.midpointX = tonumber(rawget(midpoint, "x"))
    item.midpointY = tonumber(rawget(midpoint, "y"))
  end

  local clipRect = rawget(node, "_clipRect")
  if type(clipRect) == "table" then
    item.clipRect = {
      x = tonumber(rawget(clipRect, "x")) or 0,
      y = tonumber(rawget(clipRect, "y")) or 0,
      width = tonumber(rawget(clipRect, "width")) or 0,
      height = tonumber(rawget(clipRect, "height")) or 0,
    }
  end
  local stencil = rawget(node, "_stencil")
  if type(stencil) == "table" and stencil ~= node then
    item.stencil = serialize(stencil, depth + 1)
    item.alphaThreshold = tonumber(rawget(node, "_alphaThreshold"))
  end

  local ratio = rawget(node, "_parallaxRatio")
  local offset = rawget(node, "_parallaxOffset")
  if parallaxParentPos and type(ratio) == "table" and type(offset) == "table" then
    item.x = (tonumber(offset.x) or 0) - parallaxParentPos.x * (1 - (tonumber(ratio.x) or 1))
    item.y = (tonumber(offset.y) or 0) - parallaxParentPos.y * (1 - (tonumber(ratio.y) or 1))
  end

  local childParallaxPos = nil
  if rawget(node, "_className") == "cc.ParallaxNode" then
    childParallaxPos = { x = item.x, y = item.y }
  end
  local omissions
  if depth == 0 and item.className == "HomeScene" then
    local ok, result = pcall(round27_occluded_children, node)
    if ok then omissions = result end
  end
  local function append_children(list, omitted_children)
    for index, child in ipairs(list or {}) do
      local encoded = serialize(child, depth + 1, childParallaxPos,
        omitted_children and omitted_children[index])
      if encoded then table.insert(item.children, encoded) end
    end
  end
  append_children(rawget(node, "_children"), omissions)
  append_children(rawget(node, "_richRuns"))
  return item
end
function serialize(node, depth, parallaxParentPos, omitted)
  if not depth or depth == 0 then __flush_dirty_richtexts() end
  local result = round22_serialize_node(node, depth, parallaxParentPos, omitted)
  if result == nil or (type(result) == "table" and result.subtreeOmitted) then return result end
  local fields = {}
  for _, name in ipairs({ "dimW", "dimH", "hAlign" }) do
    local value = tonumber(rawget(node, "_" .. name))
    if value and value == value and math.abs(value) < math.huge then fields[name] = value end
  end
  local fontColor = rawget(node, "_fontColor")
  if type(fontColor) == "table" then
    fields.fontColor = {}
    for _, channel in ipairs({ "r", "g", "b" }) do
      local value = tonumber(rawget(fontColor, channel))
      if value and value == value and math.abs(value) < math.huge then
        fields.fontColor[channel] = value
      end
    end
  end
  if type(result) == "table" then
    for name, value in pairs(fields) do result[name] = value end
  elseif type(result) == "string" then
    local function json_fields(values)
      local parts = {}
      for name, value in pairs(values) do
        local encoded = type(value) == "table" and json_fields(value) or tostring(value)
        parts[#parts + 1] = '"' .. name .. '":' .. encoded
      end
      return "{" .. table.concat(parts, ",") .. "}"
    end
    local opening, body, closing = result:match("^(%s*{)(.*)(}%s*)$")
    if opening and next(fields) then
      local extra = json_fields(fields):sub(2, -2)
      result = opening .. body .. (body:match("%S") and "," or "") .. extra .. closing
    end
  end
  return result
end

function __host_on_live_sync(jsonStr)
  if type(jsonStr) ~= "string" or jsonStr == "" then return end
  local okDec, data = pcall(function()
    local dec = (cjson and cjson.decode) or (json and json.decode)
    if dec then return dec(jsonStr) end
    return nil
  end)
  if not okDec or type(data) ~= "table" then return end
  if NetworkResData then
    if type(data.TimedActivityOpenInfo) == "table" and NetworkResData.updateTimedActivityOpenInfo then
      pcall(function() NetworkResData:updateTimedActivityOpenInfo(data.TimedActivityOpenInfo) end)
    end
    if type(data.ModulesInfo) == "table" and NetworkResData.updateModuleInfo then
      pcall(function() NetworkResData:updateModuleInfo(data.ModulesInfo) end)
    end
    if (data.Reason == "reward" or data.Reason == "email") and NetworkResData.setRedDotInfo then
      pcall(function()
        if data.Reason == "reward" and ModuleSub and ModuleSub.eRewardCenter then
          NetworkResData:setRedDotInfo({ [tostring(ModuleSub.eRewardCenter)] = 1 })
        elseif data.Reason == "email" and ModuleSub and ModuleSub.eEmail then
          NetworkResData:setRedDotInfo({ [tostring(ModuleSub.eEmail)] = 1 })
        end
      end)
    end
  end
  if Notification and Notification.postNotification then
    pcall(function() Notification:postNotification("EVENT_LIVE_ADMIN_SYNC", data) end)
  end
  if data.Reason and data.Reason ~= "poll" and ui and ui.showFlashView then
    pcall(function()
      if data.Reason == "events" then
        ui.showFlashView("Sự kiện mới vừa được cập nhật!")
      elseif data.Reason == "modules" then
        ui.showFlashView("Tính năng hệ thống vừa được cập nhật!")
      elseif data.Reason == "reward" then
        ui.showFlashView("Bạn vừa nhận được thư phần thưởng mới!")
      elseif data.Reason == "email" then
        ui.showFlashView("Bạn có thư hệ thống mới!")
      end
    end)
  end
end

function __host_get_scene_graph_json()
  local scene = cc.Director:getInstance():getRunningScene()
  if not scene then return "{}" end
  -- Each scene level adds a node table and a children array.
  local ok, result = pcall(safe_json_encode, serialize(scene), 0, nil, 72)
  if ok and type(result) == "string" then return result end
  return "{}"
end
`;

export default installHostExtensions;
