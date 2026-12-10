/**
 * CocosCoreShim.js
 * Cầu nối hiển thị đồ họa giữa Cocos2d-x Scene Graph và PixiJS WebGL Renderer.
 * Thiết kế gốc: 1136 x 640.
 */

(function() {
    'use strict';

    // --- CẤU HÌNH GỐC & CONSTANTS ---
    const CONFIG_SCREEN_WIDTH = 1136;
    const CONFIG_SCREEN_HEIGHT = 640;

    // --- TIỆN ÍCH TOÁN HỌC & HÀM KHỞI TẠO (Math & Utility) ---
    window.cc = window.cc || {};

    cc.p = function(x, y) { return { x: x || 0, y: y || 0 }; };
    cc.size = function(w, h) { return { width: w || 0, height: h || 0 }; };
    cc.rect = function(x, y, w, h) { return { x: x || 0, y: y || 0, width: w || 0, height: h || 0 }; };

    cc.c3b = function(r, g, b) {
        return {
            r: r !== undefined ? r : 255,
            g: g !== undefined ? g : 255,
            b: b !== undefined ? b : 255
        };
    };
    cc.c4b = function(r, g, b, a) {
        return {
            r: r !== undefined ? r : 255,
            g: g !== undefined ? g : 255,
            b: b !== undefined ? b : 255,
            a: a !== undefined ? a : 255
        };
    };
    cc.c4f = function(r, g, b, a) {
        return {
            r: r !== undefined ? r : 1,
            g: g !== undefined ? g : 1,
            b: b !== undefined ? b : 1,
            a: a !== undefined ? a : 1
        };
    };

    cc.clampf = function(val, min, max) {
        return Math.max(min, Math.min(val, max));
    };

    cc.pAdd = function(v1, v2) { return { x: v1.x + v2.x, y: v1.y + v2.y }; };
    cc.pSub = function(v1, v2) { return { x: v1.x - v2.x, y: v1.y - v2.y }; };
    cc.pMult = function(v, s) { return { x: v.x * s, y: v.y * s }; };
    cc.pDistanceSQ = function(v1, v2) {
        var dx = v1.x - v2.x;
        var dy = v1.y - v2.y;
        return dx * dx + dy * dy;
    };
    cc.pDot = function(v1, v2) { return v1.x * v2.x + v1.y * v2.y; };
    cc.pCross = function(v1, v2) { return v1.x * v2.y - v1.y * v2.x; };

    // --- FALLBACK TEXTURE (1x1 Transparent) ---
    let _fallbackTexture = null;
    function getFallbackTexture() {
        if (!_fallbackTexture) {
            const canvas = document.createElement('canvas');
            canvas.width = 1;
            canvas.height = 1;
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, 1, 1);
            _fallbackTexture = PIXI.Texture.from(canvas);
        }
        return _fallbackTexture;
    }

    // --- LAZY & NON-BLOCKING TEXTURE / SPRITE FRAME CACHE SHIM ---
    class Texture2D {
        constructor(urlOrCanvas) {
            this._url = urlOrCanvas;
            this._width = 64;
            this._height = 64;
            this._pixiTexture = getFallbackTexture();
            
            // Non-blocking asynchronous texture loading via PixiJS
            if (typeof urlOrCanvas === 'string' && urlOrCanvas.length > 0) {
                try {
                    const tex = PIXI.Texture.from(urlOrCanvas);
                    this._pixiTexture = tex;
                    if (tex.baseTexture && tex.baseTexture.valid) {
                        this._width = tex.width || 64;
                        this._height = tex.height || 64;
                    } else {
                        tex.on('update', () => {
                            this._width = tex.width || 64;
                            this._height = tex.height || 64;
                        });
                    }
                } catch (e) {
                    // Fallback handled safely
                }
            }
        }
        getContentSize() { return { width: this._width, height: this._height }; }
        getPixelsWide() { return this._width; }
        getPixelsHigh() { return this._height; }
        getName() { return String(this._url || ''); }
        setAliasTexParameters() {}
        getTexture() { return this._pixiTexture; }
    }
    cc.Texture2D = Texture2D;

    class TextureCache {
        constructor() {
            this._textures = {};
        }
        static getInstance() {
            if (!TextureCache._instance) {
                TextureCache._instance = new TextureCache();
            }
            return TextureCache._instance;
        }
        addImage(path) {
            if (!path) return new Texture2D();
            if (!this._textures[path]) {
                this._textures[path] = new Texture2D(path);
            }
            return this._textures[path];
        }
        addImageAsync(path, callback) {
            let tex = this.addImage(path);
            if (callback) callback(tex);
            return tex;
        }
        getTextureForKey(path) {
            return this._textures[path] || null;
        }
        removeAllTextures() {
            this._textures = {};
        }
    }
    cc.TextureCache = TextureCache;

    class SpriteFrameCache {
        constructor() {
            this._frames = {};
        }
        static getInstance() {
            if (!SpriteFrameCache._instance) {
                SpriteFrameCache._instance = new SpriteFrameCache();
            }
            return SpriteFrameCache._instance;
        }
        addSpriteFrames(plistPath, texturePath) {
            // Lazy/Non-blocking dummy load to avoid blocking Lua VM on thousands of texture/sprite frames
        }
        addSpriteFramesWithFile(plistPath, texturePath) {
            this.addSpriteFrames(plistPath, texturePath);
        }
        getSpriteFrameByName(frameName) {
            if (!frameName) return getFallbackTexture();
            if (this._frames[frameName]) {
                return this._frames[frameName];
            }
            // Return valid Pixi texture dynamically wrapped as frame representation
            let tex = PIXI.Texture.WHITE;
            try {
                tex = PIXI.Texture.from(frameName);
            } catch (e) {
                tex = getFallbackTexture();
            }
            this._frames[frameName] = tex;
            return tex;
        }
        getSpriteFrame(frameName) {
            return this.getSpriteFrameByName(frameName);
        }
        addSpriteFrame(spriteFrame, frameName) {
            if (frameName) {
                this._frames[frameName] = spriteFrame;
            }
        }
    }
    cc.SpriteFrameCache = SpriteFrameCache;

    // --- SCHEDULER & ACTION MANAGER ---
    class ActionManager {
        constructor() {
            this._actions = [];
        }
        addAction(action, target) {
            if (!action || !target) return;
            action.target = target;
            action.elapsed = 0;
            action.isDone = false;
            if (action.startWithTarget) {
                action.startWithTarget(target);
            }
            this._actions.push(action);
        }
        removeAllActionsFromTarget(target) {
            for (const a of this._actions) {
                if (a && a.target === target) a.isDone = true;
            }
            this._actions = this._actions.filter(a => a && a.target !== target);
        }
        update(dt) {
            const snapshot = this._actions.slice();
            for (let i = snapshot.length - 1; i >= 0; i--) {
                const action = snapshot[i];
                if (!action || action.isDone) {
                    const idx = this._actions.indexOf(action);
                    if (idx >= 0) this._actions.splice(idx, 1);
                    continue;
                }
                action.elapsed += dt;
                let t = action.duration > 0 ? cc.clampf(action.elapsed / action.duration, 0, 1) : 1;
                if (action.update) {
                    action.update(t);
                }
                if (!action.isDone && action.elapsed >= action.duration) {
                    if (action.stop) action.stop();
                    action.isDone = true;
                }
                if (action.isDone) {
                    const idx = this._actions.indexOf(action);
                    if (idx >= 0) this._actions.splice(idx, 1);
                }
            }
        }
    }

    class Scheduler {
        constructor() {
            this._callbacks = [];
        }
        scheduleUpdate(target, priority, paused) {
            if (!target._updateScheduled) {
                target._updateScheduled = true;
                this._callbacks.push({ target: target, func: target.update });
            }
        }
        unscheduleUpdate(target) {
            if (target) target._updateScheduled = false;
            this._callbacks = this._callbacks.filter(c => c.target !== target);
        }
        schedule(callback, target, interval, repeat, delay, paused) {
            this._callbacks.push({ target: target, func: callback, interval: interval || 0, elapsed: 0 });
        }
        unschedule(callback, target) {
            this._callbacks = this._callbacks.filter(c => c.target !== target || c.func !== callback);
        }
        scheduleScriptFunc(handler, interval, paused) {
            return handler;
        }
        unscheduleScriptEntry(entryID) {
            // No-op safeguard
        }
        update(dt) {
            for (let i = 0; i < this._callbacks.length; i++) {
                const cb = this._callbacks[i];
                if (cb.func && cb.target) {
                    cb.func.call(cb.target, dt);
                }
            }
        }
    }

    // --- HỆ THỐNG ACTIONS ---
    class FiniteTimeAction {
        constructor(duration) {
            this.duration = duration || 0;
            this.elapsed = 0;
            this.isDone = false;
            this.target = null;
        }
        startWithTarget(target) {
            this.target = target;
            this.elapsed = 0;
            this.isDone = false;
        }
        update(t) {}
    }

    cc.ActionInterval = class extends FiniteTimeAction {
        constructor(d) { super(d); }
    };

    cc.MoveTo = class extends cc.ActionInterval {
        constructor(duration, position) {
            super(duration);
            this._endPos = position;
            this._startPos = { x: 0, y: 0 };
            this._delta = { x: 0, y: 0 };
        }
        startWithTarget(target) {
            this._startPos = target.getPosition();
            this._delta = { x: this._endPos.x - this._startPos.x, y: this._endPos.y - this._startPos.y };
        }
        update(t) {
            if (this.target) {
                this.target.setPosition(
                    this._startPos.x + this._delta.x * t,
                    this._startPos.y + this._delta.y * t
                );
            }
        }
    };
    cc.moveTo = (d, p) => new cc.MoveTo(d, p);

    cc.MoveBy = class extends cc.ActionInterval {
        constructor(duration, position) {
            super(duration);
            this._delta = position;
            this._startPos = { x: 0, y: 0 };
        }
        startWithTarget(target) {
            this._startPos = target.getPosition();
        }
        update(t) {
            if (this.target) {
                this.target.setPosition(
                    this._startPos.x + this._delta.x * t,
                    this._startPos.y + this._delta.y * t
                );
            }
        }
    };
    cc.moveBy = (d, p) => new cc.MoveBy(d, p);

    cc.ScaleTo = class extends cc.ActionInterval {
        constructor(duration, sx, sy) {
            super(duration);
            this._endScaleX = sx;
            this._endScaleY = sy !== undefined ? sy : sx;
            this._startScaleX = 1;
            this._startScaleY = 1;
        }
        startWithTarget(target) {
            this._startScaleX = target.getScaleX();
            this._startScaleY = target.getScaleY();
            this._deltaX = this._endScaleX - this._startScaleX;
            this._deltaY = this._endScaleY - this._startScaleY;
        }
        update(t) {
            if (this.target) {
                this.target.setScaleX(this._startScaleX + this._deltaX * t);
                this.target.setScaleY(this._startScaleY + this._deltaY * t);
            }
        }
    };
    cc.scaleTo = (d, sx, sy) => new cc.ScaleTo(d, sx, sy);

    cc.ScaleBy = class extends cc.ActionInterval {
        constructor(duration, sx, sy) {
            super(duration);
            this._factorX = sx;
            this._factorY = sy !== undefined ? sy : sx;
        }
        startWithTarget(target) {
            this._startScaleX = target.getScaleX();
            this._startScaleY = target.getScaleY();
        }
        update(t) {
            if (this.target) {
                this.target.setScaleX(this._startScaleX * (1 + (this._factorX - 1) * t));
                this.target.setScaleY(this._startScaleY * (1 + (this._factorY - 1) * t));
            }
        }
    };
    cc.scaleBy = (d, sx, sy) => new cc.ScaleBy(d, sx, sy);

    cc.FadeTo = class extends cc.ActionInterval {
        constructor(duration, opacity) {
            super(duration);
            this._toOpacity = opacity;
            this._fromOpacity = 255;
        }
        startWithTarget(target) {
            super.startWithTarget(target);
            this._fromOpacity = target.getOpacity();
        }
        update(t) {
            if (this.target) {
                let op = this._fromOpacity + (this._toOpacity - this._fromOpacity) * t;
                this.target.setOpacity(op);
            }
        }
    };
    cc.fadeTo = (d, o) => new cc.FadeTo(d, o);

    cc.FadeIn = class extends cc.FadeTo {
        constructor(duration) { super(duration, 255); }
    };
    cc.fadeIn = (d) => new cc.FadeIn(d);

    cc.FadeOut = class extends cc.FadeTo {
        constructor(duration) { super(duration, 0); }
    };
    cc.fadeOut = (d) => new cc.FadeOut(d);

    cc.RotateTo = class extends cc.ActionInterval {
        constructor(duration, angle) {
            super(duration);
            this._toAngle = angle;
            this._fromAngle = 0;
        }
        startWithTarget(target) {
            this._fromAngle = target.getRotation();
        }
        update(t) {
            if (this.target) {
                this.target.setRotation(this._fromAngle + (this._toAngle - this._fromAngle) * t);
            }
        }
    };
    cc.rotateTo = (d, a) => new cc.RotateTo(d, a);

    cc.RotateBy = class extends cc.ActionInterval {
        constructor(duration, angle) {
            super(duration);
            this._angle = angle;
            this._fromAngle = 0;
        }
        startWithTarget(target) {
            this._fromAngle = target.getRotation();
        }
        update(t) {
            if (this.target) {
                this.target.setRotation(this._fromAngle + this._angle * t);
            }
        }
    };
    cc.rotateBy = (d, a) => new cc.RotateBy(d, a);

    cc.TintTo = class extends cc.ActionInterval {
        constructor(duration, r, g, b) {
            super(duration);
            this._toColor = { r: r, g: g, b: b };
            this._fromColor = { r: 255, g: 255, b: 255 };
        }
        startWithTarget(target) {
            this._fromColor = target.getColor();
        }
        update(t) {
            if (this.target) {
                let r = this._fromColor.r + (this._toColor.r - this._fromColor.r) * t;
                let g = this._fromColor.g + (this._toColor.g - this._fromColor.g) * t;
                let b = this._fromColor.b + (this._toColor.b - this._fromColor.b) * t;
                this.target.setColor({ r: r, g: g, b: b });
            }
        }
    };
    cc.tintTo = (d, r, g, b) => new cc.TintTo(d, r, g, b);

    cc.DelayTime = class extends cc.ActionInterval {
        constructor(duration) { super(duration); }
        update(t) {}
    };
    cc.delayTime = (d) => new cc.DelayTime(d);

    cc.CallFunc = class extends FiniteTimeAction {
        constructor(selector, selectorTarget, data) {
            super(0);
            this._selector = selector;
            this._selectorTarget = selectorTarget;
            this._data = data;
        }
        startWithTarget(target) {
            if (this._selector) {
                this._selector.call(this._selectorTarget || target, target, this._data);
            }
            this.isDone = true;
        }
    };
    cc.callFunc = (s, t, d) => new cc.CallFunc(s, t, d);

    cc.Sequence = class extends cc.ActionInterval {
        constructor(...actions) {
            let filtered = actions.flat().filter(a => !!a);
            let duration = filtered.reduce((acc, a) => acc + (a.duration || 0), 0);
            super(duration);
            this._actions = filtered;
            this._last = 0;
        }
        startWithTarget(target) {
            super.startWithTarget(target);
            this._last = 0;
            if (this._actions.length > 0) {
                this._actions[0].startWithTarget(target);
            }
        }
        update(t) {
            if (this._actions.length === 0) return;
            let accum = 0;
            for (let i = 0; i < this._actions.length; i++) {
                let act = this._actions[i];
                accum += act.duration / this.duration;
                if (t <= accum || i === this._actions.length - 1) {
                    if (this._last !== i) {
                        this._actions[this._last].isDone = true;
                        this._last = i;
                        act.startWithTarget(this.target);
                    }
                    let subT = act.duration > 0 ? cc.clampf((t - (accum - act.duration / this.duration)) / (act.duration / this.duration), 0, 1) : 1;
                    act.update(subT);
                    break;
                }
            }
        }
    };
    cc.sequence = (...args) => new cc.Sequence(...args);

    cc.Spawn = class extends cc.ActionInterval {
        constructor(...actions) {
            let filtered = actions.flat().filter(a => !!a);
            let duration = Math.max(...filtered.map(a => a.duration || 0));
            super(duration);
            this._actions = filtered;
        }
        startWithTarget(target) {
            super.startWithTarget(target);
            for (let act of this._actions) {
                act.startWithTarget(target);
            }
        }
        update(t) {
            for (let act of this._actions) {
                let subT = act.duration > 0 ? cc.clampf(this.elapsed / act.duration, 0, 1) : 1;
                act.update(subT);
            }
        }
    };
    cc.spawn = (...args) => new cc.Spawn(...args);

    cc.Repeat = class extends cc.ActionInterval {
        constructor(action, times) {
            super((action.duration || 0) * times);
            this._innerAction = action;
            this._times = times;
            this._total = 0;
        }
        startWithTarget(target) {
            super.startWithTarget(target);
            this._total = 0;
            this._innerAction.startWithTarget(target);
        }
        update(t) {
            let t2 = t * this._times;
            let currentTimes = Math.floor(t2);
            if (currentTimes >= this._times) currentTimes = this._times - 1;
            let subT = t2 - currentTimes;
            if (currentTimes > this._total) {
                this._innerAction.update(1);
                this._innerAction.startWithTarget(this.target);
                this._total = currentTimes;
            }
            this._innerAction.update(subT);
        }
    };
    cc.repeat = (a, t) => new cc.Repeat(a, t);

    cc.RepeatForever = class extends cc.ActionInterval {
        constructor(action) {
            super(action.duration || 1);
            this._innerAction = action;
        }
        startWithTarget(target) {
            super.startWithTarget(target);
            this._innerAction.startWithTarget(target);
        }
        update(t) {
            this._innerAction.update(t);
            if (t >= 1) {
                this.elapsed = 0;
                this._innerAction.startWithTarget(this.target);
            }
        }
    };
    cc.repeatForever = (a) => new cc.RepeatForever(a);


    // --- cc.Node & PIXI.Container SHIM ---
    cc.Node = class {
        constructor() {
            this.container = new PIXI.Container();
            this.container._shimNode = this;
            this._contentSize = { width: 0, height: 0 };
            this._anchorPoint = { x: 0, y: 0 };
            this._localZOrder = 0;
            this._tag = 0;
            this._cascadeOpacity = true;
            this._cascadeColor = true;
            this._opacity = 255;
            this._color = { r: 255, g: 255, b: 255 };
            this.container.interactiveChildren = true;
        }

        addChild(child, zOrder, tag) {
            if (!child) return;
            if (zOrder !== undefined) child.setLocalZOrder(zOrder);
            if (tag !== undefined) child.setTag(tag);
            child._parent = this;
            this.container.addChild(child.container);
            // Sắp xếp lại theo zOrder
            this.container.children.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
        }

        removeChild(child, cleanup) {
            if (!child) return;
            if (child.container.parent === this.container) {
                this.container.removeChild(child.container);
                child._parent = null;
                if (cleanup !== false) {
                    child.stopAllActions();
                    child.unscheduleUpdate();
                }
            }
        }

        removeFromParent(cleanup) {
            if (this._parent) {
                this._parent.removeChild(this, cleanup);
            }
        }

        removeAllChildren(cleanup) {
            while (this.container.children.length > 0) {
                let cContainer = this.container.children[0];
                if (cContainer._shimNode && cleanup !== false) {
                    cContainer._shimNode.stopAllActions();
                    cContainer._shimNode.unscheduleUpdate();
                }
                this.container.removeChild(cContainer);
            }
        }

        getChildren() {
            return this.container.children.map(c => c._shimNode).filter(n => !!n);
        }

        setPosition(x, y) {
            if (typeof x === 'object' && x !== null) {
                this.container.position.x = x.x;
                this.container.position.y = CONFIG_SCREEN_HEIGHT - x.y;
            } else {
                this.container.position.x = x || 0;
                this.container.position.y = CONFIG_SCREEN_HEIGHT - (y || 0);
            }
        }

        setPositionX(x) { this.container.position.x = x; }
        setPositionY(y) { this.container.position.y = CONFIG_SCREEN_HEIGHT - y; }

        getPosition() {
            return { x: this.container.position.x, y: CONFIG_SCREEN_HEIGHT - this.container.position.y };
        }
        getPositionX() { return this.container.position.x; }
        getPositionY() { return CONFIG_SCREEN_HEIGHT - this.container.position.y; }

        setScale(s) {
            this.container.scale.set(s, s);
        }
        setScaleX(sx) { this.container.scale.x = sx; }
        setScaleY(sy) { this.container.scale.y = sy; }
        getScaleX() { return this.container.scale.x; }
        getScaleY() { return this.container.scale.y; }

        setRotation(r) { this.container.rotation = (r * Math.PI) / 180; }
        getRotation() { return (this.container.rotation * 180) / Math.PI; }

        setAnchorPoint(x, y) {
            if (typeof x === 'object') {
                this._anchorPoint = { x: x.x, y: x.y };
            } else {
                this._anchorPoint = { x: x || 0, y: y || 0 };
            }
            this.container.pivot.set(this._anchorPoint.x * this._contentSize.width, (1 - this._anchorPoint.y) * this._contentSize.height);
        }
        getAnchorPoint() { return { x: this._anchorPoint.x, y: this._anchorPoint.y }; }

        setContentSize(w, h) {
            if (typeof w === 'object') {
                this._contentSize = { width: w.width, height: w.height };
            } else {
                this._contentSize = { width: w || 0, height: h || 0 };
            }
            this.setAnchorPoint(this._anchorPoint);
        }
        getContentSize() { return { width: this._contentSize.width, height: this._contentSize.height }; }

        getBoundingBox() {
            let pos = this.getPosition();
            return {
                x: pos.x - this._anchorPoint.x * this._contentSize.width,
                y: pos.y - (1 - this._anchorPoint.y) * this._contentSize.height,
                width: this._contentSize.width,
                height: this._contentSize.height
            };
        }

        convertToWorldSpace(point) {
            let pt = this.container.toGlobal(new PIXI.Point(point.x, CONFIG_SCREEN_HEIGHT - point.y));
            return { x: pt.x, y: CONFIG_SCREEN_HEIGHT - pt.y };
        }

        convertToNodeSpace(point) {
            let pt = this.container.toLocal(new PIXI.Point(point.x, CONFIG_SCREEN_HEIGHT - point.y));
            return { x: pt.x, y: CONFIG_SCREEN_HEIGHT - pt.y };
        }

        setVisible(bool) { this.container.visible = bool; }
        isVisible() { return this.container.visible; }

        setOpacity(alpha) {
            this._opacity = alpha;
            this.container.alpha = alpha / 255;
        }
        getOpacity() { return this._opacity; }

        setColor(c3b) {
            this._color = c3b;
            let hex = (c3b.r << 16) + (c3b.g << 8) + c3b.b;
            this.container.tint = hex;
        }
        getColor() { return this._color; }

        setCascadeOpacityEnabled(enabled) { this._cascadeOpacity = enabled; }
        setCascadeColorEnabled(enabled) { this._cascadeColor = enabled; }

        setLocalZOrder(z) {
            this._localZOrder = z;
            this.container._zIndex = z;
            if (this._parent) {
                this._parent.container.children.sort((a, b) => (a._zIndex || 0) - (b._zIndex || 0));
            }
        }
        setTag(tag) { this._tag = tag; }
        getTag() { return this._tag; }

        runAction(action) {
            if (cc.Director.getInstance().getActionManager()) {
                cc.Director.getInstance().getActionManager().addAction(action, this);
            }
            return action;
        }
        stopAction(action) {
            // Đơn giản hóa qua ActionManager
        }
        stopAllActions() {
            if (cc.Director.getInstance().getActionManager()) {
                cc.Director.getInstance().getActionManager().removeAllActionsFromTarget(this);
            }
        }

        scheduleUpdate() {
            cc.Director.getInstance().getScheduler().scheduleUpdate(this, 0, false);
        }
        unscheduleUpdate() {
            cc.Director.getInstance().getScheduler().unscheduleUpdate(this);
        }
        schedule(func, interval, repeat, delay) {
            cc.Director.getInstance().getScheduler().schedule(func, this, interval, repeat, delay, false);
        }
        unschedule(func) {
            cc.Director.getInstance().getScheduler().unschedule(func, this);
        }
    };
    cc.Node.create = () => new cc.Node();


    // --- cc.Scene, cc.LayerColor & ModalColorLayer ---
    cc.Scene = class extends cc.Node {
        constructor() {
            super();
            this.setContentSize(CONFIG_SCREEN_WIDTH, CONFIG_SCREEN_HEIGHT);
        }
    };
    cc.Scene.create = () => new cc.Scene();

    cc.LayerColor = class extends cc.Node {
        constructor(color, width, height) {
            super();
            this._graphics = new PIXI.Graphics();
            this.container.addChild(this._graphics);
            let col = color || cc.c4b(0, 0, 0, 255);
            let w = width !== undefined ? width : CONFIG_SCREEN_WIDTH;
            let h = height !== undefined ? height : CONFIG_SCREEN_HEIGHT;
            this.setContentSize(w, h);
            this.updateColor(col);
        }
        updateColor(col) {
            this._graphics.clear();
            let hex = (col.r << 16) + (col.g << 8) + col.b;
            let alpha = (col.a !== undefined ? col.a : 255) / 255;
            this._graphics.beginFill(hex, alpha);
            this._graphics.drawRect(0, 0, this._contentSize.width, this._contentSize.height);
            this._graphics.endFill();
        }
        setOpacity(alpha) {
            super.setOpacity(alpha);
            this._graphics.alpha = alpha / 255;
        }
    };
    cc.LayerColor.create = (color, w, h) => new cc.LayerColor(color, w, h);

    // ModalColorLayer chặn sự kiện touch bên dưới
    window.ModalColorLayer = class extends cc.LayerColor {
        constructor(color, w, h) {
            super(color, w, h);
            this.container.interactive = true;
            this.container.on('pointerdown', (e) => e.stopPropagation());
        }
    };


    // --- cc.Sprite ---
    cc.Sprite = class extends cc.Node {
        constructor(textureOrPath) {
            super();
            this._pixiSprite = new PIXI.Sprite(getFallbackTexture());
            this.container.addChild(this._pixiSprite);

            if (typeof textureOrPath === 'string') {
                this.setTexture(textureOrPath);
            } else if (textureOrPath instanceof PIXI.Texture) {
                this._pixiSprite.texture = textureOrPath;
                this.setContentSize(textureOrPath.width || 64, textureOrPath.height || 64);
            } else if (textureOrPath instanceof Texture2D) {
                this._pixiSprite.texture = textureOrPath.getTexture();
                let sz = textureOrPath.getContentSize();
                this.setContentSize(sz.width, sz.height);
            }
        }

        static create(path) {
            return new cc.Sprite(path);
        }

        static createWithSpriteFrameName(frameName) {
            let frame = cc.SpriteFrameCache.getInstance().getSpriteFrameByName(frameName);
            let sprite = new cc.Sprite(frame);
            return sprite;
        }

        static createWithSpriteFrame(frame) {
            return new cc.Sprite(frame);
        }

        setTexture(path) {
            if (path instanceof Texture2D) {
                this._pixiSprite.texture = path.getTexture();
                let sz = path.getContentSize();
                this.setContentSize(sz.width, sz.height);
                return;
            }
            try {
                let texture = PIXI.Texture.from(path);
                this._pixiSprite.texture = texture;
                if (texture.width > 0) {
                    this.setContentSize(texture.width, texture.height);
                } else {
                    this.setContentSize(64, 64);
                }
            } catch (e) {
                this._pixiSprite.texture = getFallbackTexture();
                this.setContentSize(64, 64);
            }
        }

        setSpriteFrame(frameName) {
            let frame = cc.SpriteFrameCache.getInstance().getSpriteFrameByName(frameName);
            this._pixiSprite.texture = frame;
            if (frame && frame.width) {
                this.setContentSize(frame.width, frame.height);
            }
        }

        setFlippedX(bool) {
            this._pixiSprite.scale.x = bool ? -Math.abs(this._pixiSprite.scale.x) : Math.abs(this._pixiSprite.scale.x);
        }

        setFlippedY(bool) {
            this._pixiSprite.scale.y = bool ? -Math.abs(this._pixiSprite.scale.y) : Math.abs(this._pixiSprite.scale.y);
        }
    };


    // --- cc.Label / cc.LabelTTF / cc.LabelBMFont ---
    cc.Label = class extends cc.Node {
        constructor(text, fontName, fontSize) {
            super();
            let style = new PIXI.TextStyle({
                fontFamily: fontName || 'UTMCAFETA, Arial, sans-serif',
                fontSize: fontSize || 20,
                fill: '#ffffff'
            });
            this._pixiText = new PIXI.Text(text || '', style);
            this.container.addChild(this._pixiText);
            this.setContentSize(this._pixiText.width, this._pixiText.height);
        }

        static createWithTTF(text, fontName, fontSize) {
            return new cc.Label(text, fontName, fontSize);
        }

        setString(text) {
            this._pixiText.text = text !== undefined ? String(text) : '';
            this.setContentSize(this._pixiText.width, this._pixiText.height);
        }

        getString() {
            return this._pixiText.text;
        }

        setColor(c3b) {
            super.setColor(c3b);
            let hexStr = '#' + ((1 << 24) + (c3b.r << 16) + (c3b.g << 8) + c3b.b).toString(16).slice(1);
            this._pixiText.style.fill = hexStr;
        }

        setFontSize(size) {
            this._pixiText.style.fontSize = size;
            this.setContentSize(this._pixiText.width, this._pixiText.height);
        }

        setHorizontalAlignment(align) {
            // align: PIXI.TEXT_ALIGNMENT
        }

        setVerticalAlignment(align) {}
    };
    cc.LabelTTF = cc.Label;
    cc.LabelBMFont = cc.Label;


    // --- cc.Director (Singleton & Main Game Loop) ---
    class Director {
        constructor() {
            this._runningScene = null;
            this._nextScene = null;
            this._sceneStack = [];
            this._actionManager = new ActionManager();
            this._scheduler = new Scheduler();
            this._app = null;
            this._winSize = { width: CONFIG_SCREEN_WIDTH, height: CONFIG_SCREEN_HEIGHT };
        }

        static getInstance() {
            if (!Director._instance) {
                Director._instance = new Director();
            }
            return Director._instance;
        }

        initGLView(canvasId) {
            let canvas = document.getElementById(canvasId) || document.createElement('canvas');
            if (!canvas.id) canvas.id = 'gameCanvas';
            if (!document.body.contains(canvas)) {
                document.body.appendChild(canvas);
            }

            const isMobile = typeof window !== 'undefined' && (
                Boolean(window.matchMedia?.('(pointer: coarse)')?.matches) ||
                /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
            );
            const savedQuality = (typeof localStorage !== 'undefined' && localStorage.getItem('inu_graphics_quality')) || '';
            const initialQuality = ['low', 'medium', 'high'].includes(savedQuality)
                ? savedQuality
                : 'high';
            const maxRes = isMobile ? 1.0 : (initialQuality === 'low' ? 1.0 : (initialQuality === 'medium' ? 1.05 : 1.25));
            const cappedResolution = Math.min(window.devicePixelRatio || 1, maxRes);

            if (PIXI?.settings) {
                if (PIXI.MIPMAP_TEXTURES !== undefined) {
                    PIXI.settings.MIPMAP_TEXTURES = PIXI.MIPMAP_TEXTURES.OFF;
                }
                PIXI.settings.ROUND_PIXELS = true;
            }

            this._app = new PIXI.Application({
                view: canvas,
                width: CONFIG_SCREEN_WIDTH,
                height: CONFIG_SCREEN_HEIGHT,
                backgroundColor: 0x000000,
                autoDensity: true,
                antialias: false,
                powerPreference: 'high-performance',
                resolution: cappedResolution
            });

            this._setupResolutionPolicy(canvas);
            window.addEventListener('resize', () => this._setupResolutionPolicy(canvas));

            // Dùng chung PIXI ticker thay vì tạo vòng lặp rAF thứ 2 chạy ngầm
            this._app.ticker.add(() => {
                const hasWork =
                    (this._scheduler?._callbacks?.length > 0) ||
                    (this._actionManager?._actions?.length > 0);
                if (!hasWork) return;
                const rawDt = (this._app.ticker.deltaMS || 16.66) / 1000;
                const dt = Math.min(0.05, rawDt > 0 ? rawDt : 0);
                this.update(dt);
            });
        }

        _setupResolutionPolicy(canvas) {
            let w = window.innerWidth;
            let h = window.innerHeight;
            let scale = Math.min(w / CONFIG_SCREEN_WIDTH, h / CONFIG_SCREEN_HEIGHT);

            canvas.style.width = (CONFIG_SCREEN_WIDTH * scale) + 'px';
            canvas.style.height = (CONFIG_SCREEN_HEIGHT * scale) + 'px';
            canvas.style.position = 'absolute';
            canvas.style.left = ((w - CONFIG_SCREEN_WIDTH * scale) / 2) + 'px';
            canvas.style.top = ((h - CONFIG_SCREEN_HEIGHT * scale) / 2) + 'px';
        }

        update(dt) {
            this._scheduler.update(dt);
            this._actionManager.update(dt);
        }

        runWithScene(scene) {
            this.pushScene(scene);
        }

        replaceScene(scene, _fromStackOp = false) {
            if (!_fromStackOp) {
                if (this._sceneStack.length > 0) {
                    this._sceneStack[this._sceneStack.length - 1] = scene;
                } else if (scene) {
                    this._sceneStack.push(scene);
                }
            }
            if (this._runningScene && this._runningScene !== scene) {
                const oldScene = this._runningScene;
                const oldContainer = oldScene.container;
                if (typeof oldScene.stopAllActions === 'function') oldScene.stopAllActions();
                if (typeof oldScene.unscheduleUpdate === 'function') oldScene.unscheduleUpdate();
                if (oldContainer) {
                    this._app?.stage?.removeChild(oldContainer);
                    if (!this._sceneStack.includes(oldScene) && !oldContainer.destroyed) {
                        try {
                            oldContainer.destroy({ children: true, texture: false, baseTexture: false });
                        } catch { /* ignore */ }
                    }
                }
            }
            this._runningScene = scene;
            if (scene?.container && this._app?.stage) {
                this._app.stage.addChild(scene.container);
            }
        }

        pushScene(scene) {
            this._sceneStack.push(scene);
            this.replaceScene(scene, true);
        }

        popScene() {
            if (this._sceneStack.length > 1) {
                this._sceneStack.pop();
                let prevScene = this._sceneStack[this._sceneStack.length - 1];
                this.replaceScene(prevScene, true);
            }
        }

        getRunningScene() { return this._runningScene; }
        getWinSize() { return { width: CONFIG_SCREEN_WIDTH, height: CONFIG_SCREEN_HEIGHT }; }
        getVisibleSize() { return { width: CONFIG_SCREEN_WIDTH, height: CONFIG_SCREEN_HEIGHT }; }
        getVisibleOrigin() { return { x: 0, y: 0 }; }

        getActionManager() { return this._actionManager; }
        getScheduler() { return this._scheduler; }
        getTextureCache() { return TextureCache.getInstance(); }
    }
    cc.Director = Director;

    // Tự động khởi tạo Director khi tải xong DOM
    window.addEventListener('DOMContentLoaded', () => {
        cc.Director.getInstance().initGLView('gameCanvas');
    });

})();
