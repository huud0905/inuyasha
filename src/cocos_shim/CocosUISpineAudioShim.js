/**
 * CocosUISpineAudioShim.js
 * Cầu nối UI (ccui), Scale9Sprite, SimpleAudioEngine và Spine (sp) cho Cocos2d-x giả lập,
 * sử dụng hoàn toàn chuẩn ES6 class kế thừa từ cc.Node.
 */

(function() {
    'use strict';

    // Đảm bảo namespace tồn tại
    window.ccui = window.ccui || {};
    window.sp = window.sp || {};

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

    // ==========================================
    // 1. ccui.Widget (Kế thừa cc.Node)
    // ==========================================
    ccui.TouchEventType = {
        began: 0,
        moved: 1,
        ended: 2,
        canceled: 3
    };

    ccui.Widget = class extends cc.Node {
        constructor() {
            super();
            this._touchEnabled = false;
            this._touchEventListener = null;
            this._positionPercent = { x: 0, y: 0 };
            this._sizePercent = { x: 0, y: 0 };
            this._bright = true;
            this._brightStyle = 0;
            this._highlighted = false;

            // Bật tương tác cơ bản trên Pixi Container cho Widget
            this.container.interactive = false;
            this.container.buttonMode = false;
        }

        setTouchEnabled(enabled) {
            this._touchEnabled = !!enabled;
            this.container.interactive = this._touchEnabled;
            this.container.buttonMode = this._touchEnabled;

            if (this._touchEnabled && !this._hasTouchEventsBound) {
                this._hasTouchEventsBound = true;

                this.container.on('pointerdown', (e) => {
                    this._highlighted = true;
                    if (this._touchEventListener) {
                        this._touchEventListener(this, ccui.TouchEventType.began);
                    }
                });

                this.container.on('pointerup', (e) => {
                    let wasHighlighted = this._highlighted;
                    this._highlighted = false;
                    if (this._touchEventListener) {
                        this._touchEventListener(this, wasHighlighted ? ccui.TouchEventType.ended : ccui.TouchEventType.canceled);
                    }
                });

                this.container.on('pointerupoutside', (e) => {
                    this._highlighted = false;
                    if (this._touchEventListener) {
                        this._touchEventListener(this, ccui.TouchEventType.canceled);
                    }
                });

                this.container.on('pointerover', (e) => {
                    // Hover event nếu cần
                });

                this.container.on('pointerout', (e) => {
                    if (this._highlighted) {
                        this._highlighted = false;
                        if (this._touchEventListener) {
                            this._touchEventListener(this, ccui.TouchEventType.canceled);
                        }
                    }
                });
            }
        }

        isTouchEnabled() {
            return this._touchEnabled;
        }

        addTouchEventListener(callback) {
            this._touchEventListener = callback;
            if (callback && !this.isTouchEnabled()) {
                this.setTouchEnabled(true);
            }
        }

        setPositionPercent(percent) {
            if (typeof percent === 'object' && percent !== null) {
                this._positionPercent = { x: percent.x || 0, y: percent.y || 0 };
            }
        }

        getPositionPercent() {
            return { x: this._positionPercent.x, y: this._positionPercent.y };
        }

        setSizePercent(percent) {
            if (typeof percent === 'object' && percent !== null) {
                this._sizePercent = { x: percent.x || 0, y: percent.y || 0 };
            }
        }

        getSizePercent() {
            return { x: this._sizePercent.x, y: this._sizePercent.y };
        }

        setBright(bright) {
            this._bright = !!bright;
            this.setOpacity(this._bright ? 255 : 128);
        }

        setBrightStyle(style) {
            this._brightStyle = style;
        }

        setHighlighted(highlighted) {
            this._highlighted = !!highlighted;
        }
    };
    ccui.Widget.POSITION_PERCENT = 1;
    ccui.Widget.SIZE_PERCENT = 1;


    // ==========================================
    // 2. ccui.Button (Kế thừa ccui.Widget)
    // ==========================================
    ccui.Button = class extends ccui.Widget {
        constructor(normalImg, selectedImg, disabledImg, texType) {
            super();
            this._pixiSprite = new PIXI.Sprite(getFallbackTexture());
            this.container.addChild(this._pixiSprite);

            this._titleText = null;
            this._pressedActionEnabled = false;

            if (normalImg) {
                this.loadTextures(normalImg, selectedImg, disabledImg, texType);
            } else {
                this.setContentSize(100, 40);
            }
            this.setTouchEnabled(true);
        }

        static create(normalImg, selectedImg, disabledImg, texType) {
            return new ccui.Button(normalImg, selectedImg, disabledImg, texType);
        }

        loadTextures(normal, selected, disabled, texType) {
            try {
                let tex = normal ? PIXI.Texture.from(normal) : getFallbackTexture();
                this._pixiSprite.texture = tex;
                if (tex && tex.width > 0) {
                    this.setContentSize(tex.width, tex.height);
                } else {
                    this.setContentSize(100, 40);
                }
            } catch (e) {
                this._pixiSprite.texture = getFallbackTexture();
                this.setContentSize(100, 40);
            }
        }

        setTitleText(str) {
            if (!this._titleText) {
                this._titleText = new PIXI.Text(str || '', {
                    fontFamily: 'Arial',
                    fontSize: 18,
                    fill: '#ffffff',
                    align: 'center'
                });
                this._titleText.anchor.set(0.5, 0.5);
                this.container.addChild(this._titleText);
                this._updateTitlePosition();
            } else {
                this._titleText.text = str || '';
            }
        }

        getTitleText() {
            return this._titleText ? this._titleText.text : '';
        }

        setTitleFontSize(size) {
            if (this._titleText) {
                this._titleText.style.fontSize = size;
                this._updateTitlePosition();
            }
        }

        setTitleFontName(font) {
            if (this._titleText) {
                this._titleText.style.fontFamily = font;
                this._updateTitlePosition();
            }
        }

        setTitleColor(c3b) {
            if (this._titleText) {
                let hexStr = '#' + ((1 << 24) + (c3b.r << 16) + (c3b.g << 8) + c3b.b).toString(16).slice(1);
                this._titleText.style.fill = hexStr;
            }
        }

        _updateTitlePosition() {
            if (this._titleText) {
                this._titleText.position.set(this._contentSize.width / 2, this._contentSize.height / 2);
            }
        }

        setPressedActionEnabled(bool) {
            this._pressedActionEnabled = !!bool;
        }

        setContentSize(w, h) {
            super.setContentSize(w, h);
            this._updateTitlePosition();
        }
    };


    // ==========================================
    // 3. ccui.EditBox (Kế thừa ccui.Widget)
    // ==========================================
    ccui.EditBox = class extends ccui.Widget {
        constructor(size, normal9SpriteBg) {
            super();
            this._text = '';
            this._placeholder = '';
            this._maxLength = 64;
            this._callback = null;

            let w = size ? size.width : 200;
            let h = size ? size.height : 40;
            this.setContentSize(w, h);

            // Tạo input ẩn hoặc hiển thị text giả lập trên PIXI
            this._graphics = new PIXI.Graphics();
            this._graphics.beginFill(0x222222, 0.8);
            this._graphics.lineStyle(1, 0x666666);
            this._graphics.drawRoundedRect(0, 0, w, h, 6);
            this._graphics.endFill();
            this.container.addChild(this._graphics);

            let style = new PIXI.TextStyle({ fontFamily: 'Arial', fontSize: 16, fill: '#ffffff' });
            this._pixiText = new PIXI.Text('', style);
            this._pixiText.position.set(10, (h - 16) / 2);
            this.container.addChild(this._pixiText);

            this.setTouchEnabled(true);
            this.container.on('pointertap', () => {
                let input = prompt(this._placeholder || 'Enter text:', this._text);
                if (input !== null) {
                    this.setText(input);
                    if (this._callback) {
                        this._callback(this, 0); // ccui.EDITBOX_EVENT_RETURN
                    }
                }
            });
        }

        static create(size, normal9SpriteBg) {
            return new ccui.EditBox(size, normal9SpriteBg);
        }

        setText(text) {
            this._text = text !== undefined ? String(text) : '';
            if (this._maxLength && this._text.length > this._maxLength) {
                this._text = this._text.substring(0, this._maxLength);
            }
            this._pixiText.text = this._text || this._placeholder;
            this._pixiText.style.fill = !this._text && this._placeholder
                ? '#888888'
                : (this._fontColor || '#ffffff');
        }

        getText() {
            return this._text;
        }

        setPlaceholderText(str) {
            this._placeholder = str || '';
            if (!this._text) {
                this.setText('');
            }
        }

        setFontColor(c3b) {
            let hexStr = '#' + ((1 << 24) + (c3b.r << 16) + (c3b.g << 8) + c3b.b).toString(16).slice(1);
            this._fontColor = hexStr;
            if (this._text || !this._placeholder) {
                this._pixiText.style.fill = hexStr;
            }
        }

        setMaxLength(n) {
            this._maxLength = n;
        }

        setInputMode(m) {}
        setInputFlag(f) {}

        registerScriptEditBoxHandler(callback) {
            this._callback = callback;
        }
    };


    // ==========================================
    // 4. ccui.ScrollView & ccui.ListView
    // ==========================================
    ccui.ScrollView = class extends ccui.Widget {
        constructor() {
            super();
            this._innerContainer = new ccui.Widget();
            this._innerContainer.setContentSize(1136, 640);
            this.addChild(this._innerContainer);

            this._direction = 1; // vertical
            this._bounceEnabled = true;
        }

        static create() {
            return new ccui.ScrollView();
        }

        setDirection(dir) {
            this._direction = dir;
        }

        setInnerContainerSize(size) {
            this._innerContainer.setContentSize(size);
        }

        getInnerContainerSize() {
            return this._innerContainer.getContentSize();
        }

        getInnerContainer() {
            return this._innerContainer;
        }

        jumpToTop() {
            this._innerContainer.setPositionY(0);
        }

        jumpToBottom() {
            let maxH = Math.max(0, this._innerContainer.getContentSize().height - this._contentSize.height);
            this._innerContainer.setPositionY(maxH);
        }

        jumpToPercentVertical(percent) {
            let maxH = Math.max(0, this._innerContainer.getContentSize().height - this._contentSize.height);
            this._innerContainer.setPositionY(maxH * (percent / 100));
        }

        setBounceEnabled(bool) {
            this._bounceEnabled = !!bool;
        }
    };

    ccui.ListView = class extends ccui.ScrollView {
        constructor() {
            super();
            this._items = [];
        }

        static create() {
            return new ccui.ListView();
        }

        pushBackCustomItem(item) {
            if (!item) return;
            this._items.push(item);
            this._innerContainer.addChild(item);
            this._repositionItems();
        }

        insertCustomItem(item, idx) {
            if (!item) return;
            this._items.splice(idx, 0, item);
            this._innerContainer.addChild(item);
            this._repositionItems();
        }

        removeItem(idx) {
            if (idx >= 0 && idx < this._items.length) {
                let item = this._items.splice(idx, 1)[0];
                item.removeFromParent(true);
                this._repositionItems();
            }
        }

        removeAllItems() {
            for (let item of this._items) {
                item.removeFromParent(true);
            }
            this._items = [];
            this._repositionItems();
        }

        getItems() {
            return this._items;
        }

        getItem(idx) {
            return this._items[idx];
        }

        _repositionItems() {
            let offsetY = 0;
            let totalHeight = 0;
            for (let item of this._items) {
                let sz = item.getContentSize();
                item.setPosition(0, offsetY);
                offsetY += sz.height + 5; // spacing giả lập
                totalHeight = Math.max(totalHeight, offsetY);
            }
            this._innerContainer.setContentSize(this._contentSize.width, Math.max(this._contentSize.height, totalHeight));
        }
    };


    // ==========================================
    // 5. cc.Scale9Sprite (Kế thừa cc.Node)
    // ==========================================
    cc.Scale9Sprite = class extends cc.Node {
        constructor(file, capInsets) {
            super();
            this._pixiPlane = null;
            if (file) {
                this.initWithFile(file, capInsets);
            } else {
                this._pixiPlane = new PIXI.Sprite(getFallbackTexture());
                this.container.addChild(this._pixiPlane);
                this.setContentSize(100, 100);
            }
        }

        static create(file, capInsets) {
            return new cc.Scale9Sprite(file, capInsets);
        }

        static createWithSpriteFrameName(name, capInsets) {
            let sprite = new cc.Scale9Sprite();
            try {
                let frame = cc.SpriteFrameCache.getInstance().getSpriteFrameByName(name);
                sprite._pixiPlane = new PIXI.Sprite(frame);
                sprite.container.addChild(sprite._pixiPlane);
                if (frame && frame.width) sprite.setContentSize(frame.width, frame.height);
            } catch (e) {
                sprite._pixiPlane = new PIXI.Sprite(getFallbackTexture());
                sprite.container.addChild(sprite._pixiPlane);
                sprite.setContentSize(100, 100);
            }
            return sprite;
        }

        initWithFile(file, capInsets) {
            try {
                let texture = PIXI.Texture.from(file);
                // Sử dụng NineSlicePlane nếu PIXI hỗ trợ, fallback về Sprite
                if (PIXI.NineSlicePlane && capInsets) {
                    this._pixiPlane = new PIXI.NineSlicePlane(texture, capInsets.x, capInsets.y, capInsets.width, capInsets.height);
                } else {
                    this._pixiPlane = new PIXI.Sprite(texture);
                }
                this.container.addChild(this._pixiPlane);
                if (texture.width > 0) {
                    this.setContentSize(texture.width, texture.height);
                } else {
                    this.setContentSize(100, 100);
                }
            } catch (e) {
                this._pixiPlane = new PIXI.Sprite(getFallbackTexture());
                this.container.addChild(this._pixiPlane);
                this.setContentSize(100, 100);
            }
        }

        setContentSize(w, h) {
            super.setContentSize(w, h);
            if (this._pixiPlane) {
                if (typeof this._pixiPlane.width === 'number' && typeof this._pixiPlane.height === 'number') {
                    this._pixiPlane.width = this._contentSize.width;
                    this._pixiPlane.height = this._contentSize.height;
                }
            }
        }

        setCapInsets(rect) {
            // Cấu hình capInsets nếu cần
        }
    };


    // ==========================================
    // 6. SimpleAudioEngine (Singleton)
    // ==========================================
    class SimpleAudioEngine {
        constructor() {
            this._musicVolume = 1.0;
            this._effectsVolume = 1.0;
            this._currentMusic = null;
            this._musicPath = '';
            this._activeEffects = new Set();
            this._maxEffects = (typeof navigator !== 'undefined' && /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')) ? 8 : 14;
        }

        static getInstance() {
            if (!SimpleAudioEngine._instance) {
                SimpleAudioEngine._instance = new SimpleAudioEngine();
            }
            return SimpleAudioEngine._instance;
        }

        _releaseAudioEl(el) {
            if (!el) return;
            this._activeEffects.delete(el);
            if (el._cleanupTimer) {
                clearTimeout(el._cleanupTimer);
                el._cleanupTimer = null;
            }
            try {
                el.onended = null;
                el.onerror = null;
                el.pause();
                el.currentTime = 0;
                el.removeAttribute?.('src');
                el.src = '';
                el.load?.();
            } catch (e) {}
        }

        playMusic(path, loop) {
            this.stopMusic();
            this._musicPath = path;
            try {
                this._currentMusic = new Audio(path);
                this._currentMusic.loop = !!loop;
                this._currentMusic.volume = this._musicVolume;
                this._currentMusic.play().catch(e => {
                    // Bỏ qua lỗi auto-play policy trình duyệt
                });
            } catch (e) {
                // Không bao giờ crash khi thiếu file mp3
            }
        }

        stopMusic() {
            if (this._currentMusic) {
                const cur = this._currentMusic;
                this._currentMusic = null;
                this._releaseAudioEl(cur);
            }
        }

        pauseMusic() {
            if (this._currentMusic) {
                try { this._currentMusic.pause(); } catch (e) {}
            }
        }

        resumeMusic() {
            if (this._currentMusic) {
                try { this._currentMusic.play().catch(e => {}); } catch (e) {}
            }
        }

        isMusicPlaying() {
            return this._currentMusic && !this._currentMusic.paused;
        }

        setMusicVolume(v) {
            this._musicVolume = cc.clampf(v, 0, 1);
            if (this._currentMusic) {
                this._currentMusic.volume = this._musicVolume;
            }
        }

        getMusicVolume() {
            return this._musicVolume;
        }

        playEffect(path, loop) {
            try {
                while (this._activeEffects.size >= this._maxEffects) {
                    let evicted = null;
                    for (const item of this._activeEffects) {
                        if (!item.loop) { evicted = item; break; }
                    }
                    if (!evicted) evicted = this._activeEffects.values().next().value;
                    if (!evicted) break;
                    this._releaseAudioEl(evicted);
                }
                let fx = new Audio(path);
                fx.loop = !!loop;
                fx.volume = this._effectsVolume;
                this._activeEffects.add(fx);
                const cleanup = () => this._releaseAudioEl(fx);
                if (!fx.loop) {
                    fx.onended = cleanup;
                    fx.onerror = cleanup;
                    fx._cleanupTimer = setTimeout(cleanup, 15000);
                } else {
                    fx.onerror = cleanup;
                }
                const p = fx.play();
                if (p && typeof p.catch === 'function') {
                    p.catch(() => cleanup());
                }
                return fx;
            } catch (e) {
                return null;
            }
        }

        stopEffect(id) {
            if (id && typeof id.pause === 'function') {
                this._releaseAudioEl(id);
            }
        }

        stopAllEffects() {
            for (const fx of [...this._activeEffects]) {
                this._releaseAudioEl(fx);
            }
        }

        setEffectsVolume(v) {
            this._effectsVolume = cc.clampf(v, 0, 1);
        }

        getEffectsVolume() {
            return this._effectsVolume;
        }
    }
    window.SimpleAudioEngine = SimpleAudioEngine;


    // ==========================================
    // 7. sp.SkeletonAnimation (Kế thừa cc.Node)
    // ==========================================
    sp.SkeletonAnimation = class extends cc.Node {
        constructor(skelPath, atlasPath, scale) {
            super();
            this._pixiSprite = new PIXI.Sprite(getFallbackTexture());
            this.container.addChild(this._pixiSprite);
            this.setContentSize(150, 150);

            // Placeholder hiển thị trực quan nếu thiếu file spine
            this._graphics = new PIXI.Graphics();
            this._graphics.lineStyle(2, 0x00ffcc, 0.8);
            this._graphics.drawRect(-50, -100, 100, 200);
            this.container.addChild(this._graphics);
        }

        static createWithFile(skelPath, atlasPath, scale) {
            return new sp.SkeletonAnimation(skelPath, atlasPath, scale);
        }

        // --- RÀNG BUỘC SỐNG CÒN: TRẢ VỀ TRACK ENTRY CHUẨN ---
        setAnimation(trackIndex, animName, loop) {
            return {
                trackIndex: trackIndex || 0,
                animation: { name: animName || 'default' }
            };
        }

        addAnimation(trackIndex, animName, loop, delay) {
            return {
                trackIndex: trackIndex || 0,
                animation: { name: animName || 'default' }
            };
        }

        setSkin(skinName) {}

        setTimeScale(scale) {}

        registerSpineEventHandler(handler, eventType) {}

        update(dt) {}
    };

    sp.SkeletonAnimation.create = sp.SkeletonAnimation.createWithFile;

})();
